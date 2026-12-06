// Attendance & Payroll (WI) - Phase 3: the punch flow itself (handover
// §6d/§10). Server time only (the client's own clock is never trusted -
// a tampered client timestamp is logged for reference but never used for
// `serverTs`), live face match re-verified server-side, GPS mode
// resolved server-side in the handover's own priority order (OFFICE >
// WFH > OUTDOOR > blocked). ap_punches is INSERT-ONLY - there is no
// update or delete function here, for any role, by design (handover
// §6d/§9 acceptance checklist), and no image or raw face descriptor is
// ever stored - only the match result.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const officeLocationService = require('./officeLocationService');
const faceTemplateService = require('./faceTemplateService');
const antiSpoofService = require('./antiSpoofService');
const challengeTokenService = require('./challengeTokenService');
const policyService = require('./policyService');
const ruleVersionEngine = require('./ruleVersionEngine');
const leaveRequestService = require('./leaveRequestService');
const outdoorAccessService = require('./outdoorAccessService');
const payCycleService = require('./payCycleService');

const PREFIX = 'ap-punch:';
const IDS_KEY = 'ap-punch-ids';
const OPEN_IN_PREFIX = 'ap-punch-open-in:'; // empCode -> the punch record currently awaiting its OUT
const REJECTION_AUDIT_GROUP = 'attendance-payroll-punch-rejections';

// CRITICAL SECURITY FIX (2026-12 - see PROGRESS_REPORT.md "Round 12"), rate
// limit per the direct instruction's SECOND (superseding) number - "Normal
// face mismatch-e retry allowed. 10 bar fail → 5 min cooldown" - never the
// first message's "5 bar → 10 min" figure, which was explicitly revised.
const FACE_FAIL_PREFIX = 'ap-punch-face-fail:';
const FACE_LOCK_PREFIX = 'ap-punch-face-lock:';
const FACE_FAIL_WINDOW_SECONDS = 600;
const FACE_FAIL_MAX = 10;
const FACE_LOCK_MS = 5 * 60 * 1000;

async function getFaceLockRemainingMs(empCode) {
  const redis = getClient();
  if (!redis) return 0;
  const raw = await redis.get(FACE_LOCK_PREFIX + empCode);
  if (!raw) return 0;
  const until = Number(raw);
  if (!until || until <= Date.now()) { await redis.del(FACE_LOCK_PREFIX + empCode); return 0; }
  return until - Date.now();
}
async function recordFaceMismatch(empCode) {
  const redis = getClient();
  if (!redis) return;
  const key = FACE_FAIL_PREFIX + empCode;
  const n = await redis.incr(key);
  if (n === 1 && typeof redis.expire === 'function') await redis.expire(key, FACE_FAIL_WINDOW_SECONDS);
  if (n >= FACE_FAIL_MAX) {
    await redis.set(FACE_LOCK_PREFIX + empCode, String(Date.now() + FACE_LOCK_MS));
    await redis.del(key);
    await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rate_limited', before: null, after: { empCode, fails: n }, source: empCode }).catch(() => {});
  }
}
async function clearFaceMismatches(empCode) {
  const redis = getClient();
  if (redis) await redis.del(FACE_FAIL_PREFIX + empCode);
}

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function saveRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(IDS_KEY, record.id);
  return record;
}
async function getRecord(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function listRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => b.serverTs - a.serverTs);
  } catch (err) { return []; }
}
async function listForEmployee(empCode, { limit } = {}) {
  const all = (await listRecords()).filter((r) => r.empCode === empCode);
  return limit ? all.slice(0, limit) : all;
}

async function getOpenIn(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(OPEN_IN_PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function setOpenIn(empCode, record) {
  const redis = getClient();
  if (redis) await redis.set(OPEN_IN_PREFIX + empCode, JSON.stringify(record));
}
async function clearOpenIn(empCode) {
  const redis = getClient();
  if (redis) await redis.del(OPEN_IN_PREFIX + empCode);
}

async function countCompletedPairsForDate(empCode, shiftDate) {
  const rows = await listForEmployee(empCode);
  return rows.filter((r) => r.shiftDate === shiftDate && r.type === 'OUT').length;
}

async function logRejection(empCode, reason, extra) {
  await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rejected', before: null, after: Object.assign({ empCode, reason }, extra || {}), source: empCode }).catch(() => {});
}

// Priority order per handover §10: inside an office geofence -> approved
// WFH today -> active outdoor access today -> reject.
async function resolveMode(empCode, lat, lng, accuracyM, todayYmd) {
  const nearest = await officeLocationService.nearestLocation(lat, lng, accuracyM);
  if (nearest && nearest.inside) return { mode: 'OFFICE', site: nearest.name, distanceM: nearest.distanceM, officeId: nearest.id };
  if (await leaveRequestService.isWfhApprovedToday(empCode, todayYmd)) return { mode: 'WFH', site: 'Home (WFH)' };
  const outdoor = await outdoorAccessService.activeAccessToday(empCode, todayYmd);
  if (outdoor) return { mode: 'OUTDOOR', site: 'Outdoor duty', duty: (outdoor.duty || '') + (outdoor.place ? ' - ' + outdoor.place : ''), outdoorAccessId: outdoor.id };
  return { mode: null, nearest };
}

// The one entry point AttendX's punch screen calls. `clientTimestamp` is
// recorded for reference only (tamper detection) - `serverTs` below,
// stamped from this process's own clock, is the only timestamp the
// engine (a later phase) will ever read.
//
// CRITICAL SECURITY REWRITE (2026-12 - see PROGRESS_REPORT.md "Round 12"):
// `faceDescriptor`/`faceDescriptor2`/`livenessPassed` are GONE - a single
// client-reported boolean and a single/double descriptor pair are exactly
// what let a static photo/screen-replay through before. The punch screen
// now always captures >= 3 separate live frames and sends, for EACH one:
// the face-api.js descriptor (faceDescriptors[i]) AND the two anti-spoof
// crops (antiSpoofFrames[i].scale2p7Pixels/scale4p0Pixels, raw 80x80 RGBA
// pixel arrays from <canvas>). `challengeToken`/`challengeYaws` are only
// present on a SECOND call, resubmitted after the server asked for an
// active left/right head-turn challenge.
async function recordPunch({ empCode, type, lat, lng, accuracyM, faceDescriptors, antiSpoofFrames, challengeToken, challengeYaws, clientTimestamp }) {
  if (type !== 'IN' && type !== 'OUT') return { ok: false, error: 'Invalid punch type.' };
  if (lat == null || lng == null) { await logRejection(empCode, 'no_gps'); return { ok: false, error: 'Location is required to punch.' }; }

  const lockRemainingMs = await getFaceLockRemainingMs(empCode);
  if (lockRemainingMs > 0) {
    await logRejection(empCode, 'rate_limited');
    return { ok: false, error: 'Too many failed face checks. Please try again in a few minutes.', lockRemainingMs };
  }

  const faceMeta = await faceTemplateService.getMeta(empCode);
  if (!faceMeta) { await logRejection(empCode, 'not_registered'); return { ok: false, error: 'Face not registered. Ask HR to register your face in Attendance & Payroll → Face Registration.' }; }

  const policy = await policyService.getPolicy();

  // 1:1 IDENTITY - every one of >= 3 separately-captured frames must
  // INDEPENDENTLY clear the strict threshold and the nearest-other check
  // (faceTemplateService.verifyMatchStrict - no averaging/majority vote).
  const faceResult = await faceTemplateService.verifyMatchStrict(empCode, faceDescriptors, policy.faceThreshold);
  if (!faceResult.ok) { await logRejection(empCode, 'face_error', { error: faceResult.error }); return { ok: false, error: faceResult.error || 'Face check failed.' }; }
  if (!faceResult.matched) {
    await logRejection(empCode, 'face_no_match', { frames: faceResult.frames });
    await recordFaceMismatch(empCode);
    return { ok: false, error: 'Face does not match the registered employee. Please try again.' };
  }

  // AI ANTI-SPOOF (passive liveness) - a real MiniFASNet score per
  // submitted frame, averaged (antiSpoofService.assessLiveness). A
  // confidently-fake score rejects outright regardless of mode; a
  // borderline score (or 'ai_strict' policy, which always requires this)
  // needs one active challenge before the punch is accepted.
  const liveness = await antiSpoofService.assessLiveness(antiSpoofFrames);
  if (!liveness.ok) { await logRejection(empCode, 'liveness_error', { error: liveness.error }); return { ok: false, error: liveness.error || 'Live face not detected — please try again in good light.' }; }

  if (liveness.avgScore < policy.livenessChallengeScore) {
    await logRejection(empCode, 'spoof_detected', { avgScore: liveness.avgScore });
    return { ok: false, error: 'Live face not detected — please try again in good light.' };
  }

  const needsChallenge = policy.livenessMode === 'ai_strict' || liveness.avgScore < policy.livenessPassScore;
  let challengeResult = null;
  if (needsChallenge) {
    if (!challengeToken) {
      const challenge = await challengeTokenService.issueChallenge(empCode);
      return { ok: false, requiresChallenge: true, challenge };
    }
    const consumed = await challengeTokenService.consumeChallenge(challengeToken, empCode);
    if (!consumed) {
      await logRejection(empCode, 'challenge_expired');
      return { ok: false, error: 'The liveness challenge expired. Please try again.' };
    }
    const passed = challengeTokenService.yawSwingMatchesDirection(consumed.direction, challengeYaws);
    if (!passed) {
      await logRejection(empCode, 'challenge_failed', { direction: consumed.direction });
      return { ok: false, error: `Please turn your head ${consumed.direction} and try again.` };
    }
    challengeResult = { direction: consumed.direction, passed: true };
  }

  const now = Date.now();
  const todayYmd = payCycleService.ymd(new Date(now));
  const modeResult = await resolveMode(empCode, lat, lng, accuracyM, todayYmd);
  if (!modeResult.mode) { await logRejection(empCode, 'outside_location'); return { ok: false, error: 'You are not in a registered office location, and no WFH/outdoor access applies today.' }; }

  const openIn = await getOpenIn(empCode);
  let shiftDate;
  if (type === 'IN') {
    if (openIn) { await logRejection(empCode, 'already_in'); return { ok: false, error: "You're already punched in - punch OUT first." }; }
    shiftDate = todayYmd;
    const empPolicy = await ruleVersionEngine.policyOf(empCode, shiftDate);
    if (empPolicy && !empPolicy.multi) {
      const pairsToday = await countCompletedPairsForDate(empCode, shiftDate);
      if (pairsToday > 0) { await logRejection(empCode, 'already_completed_today'); return { ok: false, error: 'Already punched IN and OUT today.' }; }
    }
  } else {
    if (!openIn) { await logRejection(empCode, 'no_open_in'); return { ok: false, error: 'Punch IN first.' }; }
    shiftDate = openIn.shiftDate; // §10 shift_date logic - an OUT always belongs to the IN it closes, correctly handling overnight shifts
  }

  const record = {
    id: newId(), empCode, type, serverTs: now, shiftDate,
    lat: Number(lat), lng: Number(lng), accuracyM: Math.round(Number(accuracyM) || 0),
    mode: modeResult.mode, officeId: modeResult.officeId || null,
    distanceM: modeResult.distanceM != null ? modeResult.distanceM : null,
    outdoorAccessId: modeResult.outdoorAccessId || null, duty: modeResult.duty || null, site: modeResult.site || null,
    face: {
      score: faceResult.maxDistance != null ? Math.max(0, Math.round((1 - faceResult.maxDistance / 1.2) * 100)) : null,
      dist: faceResult.maxDistance != null ? Number(faceResult.maxDistance.toFixed(3)) : null,
      liveScore: Number(liveness.avgScore.toFixed(3)),
      livenessMode: policy.livenessMode,
      challenge: challengeResult
      // Never a photo/descriptor/pixel crop - only these summary numbers.
    },
    clientTimestamp: clientTimestamp || null
  };
  await saveRecord(record);
  await clearFaceMismatches(empCode);
  if (type === 'IN') await setOpenIn(empCode, record);
  else await clearOpenIn(empCode);
  return { ok: true, record };
}

async function todayState(empCode) {
  const openIn = await getOpenIn(empCode);
  return { open: Boolean(openIn), next: openIn ? 'OUT' : 'IN', openSince: openIn ? openIn.serverTs : null };
}

module.exports = {
  listRecords, listForEmployee, recordPunch, todayState, resolveMode,
  getFaceLockRemainingMs, FACE_FAIL_MAX, FACE_LOCK_MS
};
