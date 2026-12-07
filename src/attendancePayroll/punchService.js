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
const punchFlagService = require('./punchFlagService');

const PREFIX = 'ap-punch:';
const IDS_KEY = 'ap-punch-ids';
const REJECTION_AUDIT_GROUP = 'attendance-payroll-punch-rejections';

// FACE PUNCH UX SIMPLIFY (2026-12, direct instruction): every face/liveness
// identity reject the EMPLOYEE can see is this one message, regardless of
// the real reason (wrong person, too close to another employee's template,
// spoof, or a technical capture problem) - the real reason stays distinct
// in the audit log (logRejection's own `reason`) for Part C's future
// "Flagged punches" HR review, never shown to the employee. Reasons that
// are actionable/operational rather than an identity verdict (not
// registered, no GPS, outside location, the 10-fail lockout, an expired
// 'ai_strict' challenge token) keep their own specific message, unchanged.
const UNAUTHORIZED_FACE_MESSAGE = 'Unauthorized face found. Please check & try again.';
// A borderline passive anti-spoof score in the default 'ai' policy mode no
// longer issues an active challenge (see the liveness block below) - the
// client silently captures a few MORE frames and resubmits the COMBINED
// set for one fresh re-score, max once. This is stateless by design (no
// new token/store): the very first attempt always sends exactly the
// minimum 3 frames, so `antiSpoofFrames.length` alone tells the server
// whether this is the initial submission or the already-retried one.
const BORDERLINE_RETRY_FRAME_COUNT = 5;

// MULTIPLE PUNCH rule (2026-12, direct instruction - ported from the
// demo's own sessionsFrom()/fiLo(), see Alcove_AttendX_Employee_App.html
// line ~883's comment: "Multiple punches allowed in a day. Attendance
// always uses the FIRST IN and the LAST OUT of the shift date"). There is
// no more "day done"/"already punched in" locked state and no more
// per-policy `multi` gate - every employee, on every policy, can punch
// IN/OUT as many times as they like in a day; attendanceEngine.js's own
// fiLo() collapse is what turns that into one first-IN/last-OUT session
// for every calculation (late/HD/hours/OT/Comp-off). `ap_punches` stays
// fully insert-only and append-only - there is no more separate
// "open IN" record to maintain; the current state is always derived
// fresh from the real punch rows themselves.
const SPAM_WINDOW_MS = 60 * 1000; // point 6 - ignore a same-type punch within 1 minute (debounce/double-tap/retry)

// CRITICAL SECURITY FIX (2026-12 - see PROGRESS_REPORT.md "Round 12"), rate
// limit per the direct instruction's SECOND (superseding) number - "Normal
// face mismatch-e retry allowed. 10 bar fail → 5 min cooldown" - never the
// first message's "5 bar → 10 min" figure, which was explicitly revised.
const FACE_FAIL_PREFIX = 'ap-punch-face-fail:';
const FACE_LOCK_PREFIX = 'ap-punch-face-lock:';
const FACE_FAIL_WINDOW_SECONDS = 600;
const FACE_FAIL_MAX = 10;
const FACE_LOCK_MS = 5 * 60 * 1000;
// Direct-enumeration companion to FACE_LOCK_PREFIX (2026-12, same "live
// bug" family as punchFlagService's BLOCKED_SET_KEY - a currently-
// cooldown-locked employee must be directly visible to HR, not just
// inferable from a capped rejection-audit log entry that can rotate out).
const FACE_LOCK_SET_KEY = 'ap-punch-face-lock-empcodes';

// Returns full lock info ({empCode, until, remainingMs}) or null if not
// currently locked - the one place that reads/self-heals/cleans up
// FACE_LOCK_PREFIX + FACE_LOCK_SET_KEY together, so getFaceLockRemainingMs
// and listCurrentlyLocked can never disagree about lock state.
async function getFaceLockInfo(empCode) {
  const redis = getClient();
  if (!redis) return null;
  const raw = await redis.get(FACE_LOCK_PREFIX + empCode);
  if (!raw) return null;
  const until = Number(raw);
  if (!until || until <= Date.now()) {
    await redis.del(FACE_LOCK_PREFIX + empCode);
    await redis.srem(FACE_LOCK_SET_KEY, empCode);
    return null;
  }
  // Self-heal: a lock set before FACE_LOCK_SET_KEY existed still becomes
  // enumerable the next time anything checks it (e.g. the employee's own
  // next punch attempt).
  await redis.sadd(FACE_LOCK_SET_KEY, empCode);
  return { empCode, until, remainingMs: until - Date.now() };
}
async function getFaceLockRemainingMs(empCode) {
  const info = await getFaceLockInfo(empCode);
  return info ? info.remainingMs : 0;
}
// "X minute(s)" from a remaining-ms figure, rounded UP so the employee is
// never told a shorter wait than the real one (e.g. 61s still reads "2
// minutes", never "1 minute" when 1m01s genuinely remain).
function formatLockMinutes(remainingMs) {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
  return minutes + (minutes === 1 ? ' minute' : ' minutes');
}
// Direct enumeration of every employee CURRENTLY in a face-fail cooldown,
// read straight from the live lock record - never from the capped,
// shared rejection-audit log (same "current record theke sorasori
// dekhabe" requirement as punchFlagService.listCurrentlyBlocked).
async function listCurrentlyLocked() {
  const redis = getClient();
  if (!redis) return [];
  const empCodes = await redis.smembers(FACE_LOCK_SET_KEY);
  const records = await Promise.all(empCodes.map((empCode) => getFaceLockInfo(empCode)));
  return records.filter(Boolean);
}
// HR override - lets a cooldown-locked employee punch again immediately
// (e.g. a genuine bad-lighting streak), rather than waiting out the full
// 5 minutes. Also clears the running fail-counter so clearing the lock
// doesn't instantly re-trip it on the very next mismatch.
async function clearFaceLock(empCode, by) {
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store not available.' };
  const info = await getFaceLockInfo(empCode);
  if (!info) return { ok: false, error: 'This employee is not currently in a cooldown.' };
  await redis.del(FACE_LOCK_PREFIX + empCode);
  await redis.del(FACE_FAIL_PREFIX + empCode);
  await redis.srem(FACE_LOCK_SET_KEY, empCode);
  await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rate-limit-cleared', before: info, after: null, source: by || null }).catch(() => {});
  return { ok: true };
}
async function recordFaceMismatch(empCode) {
  const redis = getClient();
  if (!redis) return;
  const key = FACE_FAIL_PREFIX + empCode;
  const n = await redis.incr(key);
  if (n === 1 && typeof redis.expire === 'function') await redis.expire(key, FACE_FAIL_WINDOW_SECONDS);
  if (n >= FACE_FAIL_MAX) {
    await redis.set(FACE_LOCK_PREFIX + empCode, String(Date.now() + FACE_LOCK_MS));
    await redis.sadd(FACE_LOCK_SET_KEY, empCode);
    await redis.del(key);
    await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rate_limited', before: null, after: { empCode, fails: n }, source: empCode }).catch(() => {});
  }
}
async function clearFaceMismatches(empCode) {
  const redis = getClient();
  if (redis) await redis.del(FACE_FAIL_PREFIX + empCode);
}

// FACE PUNCH BUG FIX (2026-12, direct instruction) - DEBUG PANEL data.
// Real per-attempt numbers (best face distance per frame, nearest-OTHER-
// employee distance, anti-spoof scores, which check actually rejected)
// so a real failing attempt can be diagnosed from real webcam data,
// instead of guessing - but NEVER in production, and NEVER unless this
// machine is genuinely a local/dev store (same gate devLogin.js/
// apHolidaysService's migration/apBridgeService's demoMode already use -
// AP_LOCAL_STORE=1 AND not NODE_ENV==='production'). A production punch
// response never carries this field at all, not even an empty one.
function debugPunchEnabled() {
  return apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
}
function buildDebugPayload({ faceResult, liveness } = {}) {
  if (!debugPunchEnabled()) return undefined;
  const out = {};
  if (faceResult && Array.isArray(faceResult.frames)) {
    out.faceFrames = faceResult.frames.map((f) => ({
      distance: Number(f.distance.toFixed(3)),
      nearestOtherDistance: f.nearestOtherDistance != null ? Number(f.nearestOtherDistance.toFixed(3)) : null,
      matched: f.matched
    }));
    out.faceBestDistance = faceResult.bestDistance != null ? Number(faceResult.bestDistance.toFixed(3)) : null;
  } else if (faceResult && faceResult.error) {
    out.faceError = faceResult.error;
  }
  if (liveness) {
    out.antiSpoofAvgScore = Number(liveness.avgScore.toFixed(3));
    out.antiSpoofMinScore = liveness.minScore != null ? Number(liveness.minScore.toFixed(3)) : null;
    out.antiSpoofPerFrame = (liveness.perFrame || []).map((s) => Number(s.toFixed(3)));
  }
  return out;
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

function t2mLocal(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}
// Same formula attendanceEngine.js already uses inline for overnight
// hour-calculation (end <= start means the shift wraps past midnight) -
// duplicated here (not imported) to avoid a circular require with
// attendanceEngine.js, which itself requires this file.
function isOvernightShift(shift) {
  return Boolean(shift && !shift.off && t2mLocal(shift.e) <= t2mLocal(shift.s));
}

// The real, derived "today state" for one employee's punches on a given
// shiftDate - first IN overall, and the LAST OUT overall after that first
// IN (sessionsFrom()'s own exact rule - an accidental early OUT is simply
// overridden by a later real OUT). Nothing is cached/mutated - always
// freshly derived from the real insert-only punch rows.
async function sessionStateForDate(empCode, shiftDate) {
  const rows = (await listForEmployee(empCode)).filter((r) => r.shiftDate === shiftDate).sort((a, b) => a.serverTs - b.serverTs);
  const firstIn = rows.find((r) => r.type === 'IN') || null;
  const lastOut = firstIn ? [...rows].reverse().find((r) => r.type === 'OUT' && r.serverTs > firstIn.serverTs) || null : null;
  return { firstIn, lastOut, count: rows.length };
}

// An overnight shift (IN yesterday, no OUT recorded since) stays on
// yesterday's shift date for every NEW punch (IN or OUT) - ported from
// the demo's own todayState()'s `yOpen` check.
async function resolveShiftDateForNewPunch(empCode, now) {
  const todayYmd = payCycleService.ymd(new Date(now));
  const yesterdayYmd = payCycleService.ymd(new Date(now - 24 * 60 * 60 * 1000));
  const yState = await sessionStateForDate(empCode, yesterdayYmd);
  if (yState.firstIn && !yState.lastOut) {
    const yShift = await ruleVersionEngine.shiftOf(empCode, yesterdayYmd);
    if (isOvernightShift(yShift)) return yesterdayYmd;
  }
  return todayYmd;
}

// point 6 - a same-type punch within SPAM_WINDOW_MS of the previous
// same-type punch is treated as a duplicate tap/retry, never a second
// real punch - the existing record is returned as-is, nothing new saved.
async function findSpamDuplicate(empCode, shiftDate, type, now) {
  const rows = (await listForEmployee(empCode)).filter((r) => r.shiftDate === shiftDate && r.type === type);
  if (!rows.length) return null;
  const latest = rows.reduce((a, b) => (b.serverTs > a.serverTs ? b : a));
  return (now - latest.serverTs < SPAM_WINDOW_MS) ? latest : null;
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
// active left/right head-turn challenge ('ai_strict' policy only).
//
// FACE PUNCH UX SIMPLIFY (2026-12, direct instruction): the default 'ai'
// policy mode never asks for that active challenge - a borderline passive
// anti-spoof score instead returns `requiresMoreFrames: true`, and the
// client silently (no user-facing prompt) captures a few more frames and
// resubmits the SAME call with the combined, longer `antiSpoofFrames`/
// `faceDescriptors` arrays for one fresh re-score (see
// BORDERLINE_RETRY_FRAME_COUNT above).
async function recordPunch({ empCode, type, lat, lng, accuracyM, faceDescriptors, antiSpoofFrames, challengeToken, challengeYaws, clientTimestamp }) {
  if (type !== 'IN' && type !== 'OUT') return { ok: false, error: 'Invalid punch type.' };
  if (lat == null || lng == null) { await logRejection(empCode, 'no_gps'); return { ok: false, error: 'Location is required to punch.' }; }

  // 3-spoof-per-day auto-block (Part C) - checked before any other work,
  // same as the face-lock check below: a blocked employee's punch is
  // rejected outright until an Owner/Full-access HR user unblocks them.
  if (await punchFlagService.isBlocked(empCode)) {
    await logRejection(empCode, 'blocked');
    return { ok: false, error: 'Punching blocked. Please contact HR.' };
  }

  const now = Date.now();
  const todayYmd = payCycleService.ymd(new Date(now));
  const shiftDate = await resolveShiftDateForNewPunch(empCode, now);

  // point 6 - a same-type punch within 1 minute is a duplicate tap/retry,
  // never a second real punch. Checked BEFORE the (slower) face/anti-spoof
  // work, and returns the already-recorded punch as-is.
  const spamDuplicate = await findSpamDuplicate(empCode, shiftDate, type, now);
  if (spamDuplicate) return { ok: true, record: spamDuplicate, merged: true };

  const lockRemainingMs = await getFaceLockRemainingMs(empCode);
  if (lockRemainingMs > 0) {
    await logRejection(empCode, 'rate_limited');
    return { ok: false, error: 'Too many attempts. Please try again in ' + formatLockMinutes(lockRemainingMs) + '.', lockRemainingMs };
  }

  // Multiple IN/OUT is always allowed (no more "already punched in"/
  // "already completed today" locked state) - only an OUT with no IN yet
  // recorded for this shift date is rejected.
  if (type === 'OUT') {
    const state = await sessionStateForDate(empCode, shiftDate);
    if (!state.firstIn) { await logRejection(empCode, 'no_open_in'); return { ok: false, error: 'Punch IN first.' }; }
  }

  const faceMeta = await faceTemplateService.getMeta(empCode);
  if (!faceMeta) { await logRejection(empCode, 'not_registered'); return { ok: false, error: 'Face not registered. Ask HR to register your face in Attendance & Payroll → Face Registration.' }; }

  const policy = await policyService.getPolicy();

  // BEST-OF-N IDENTITY (FACE PUNCH BUG FIX, 2026-12 - see faceTemplateService.
  // verifyMatchBestOfN's own comment): the punch is accepted as soon as ANY
  // ONE of the >= 3 separately-captured frames clears the threshold against
  // the employee's own best-matching stored template, and isn't a closer
  // match to another employee on that same frame. Replaces the earlier
  // "every frame must independently match" rule.
  const faceResult = await faceTemplateService.verifyMatchBestOfN(empCode, faceDescriptors, policy.faceThreshold);
  if (!faceResult.ok) { await logRejection(empCode, 'face_error', { error: faceResult.error }); return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult }) }; }
  if (!faceResult.matched) {
    await logRejection(empCode, 'face_no_match', { frames: faceResult.frames });
    await recordFaceMismatch(empCode);
    return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult }) };
  }

  // AI ANTI-SPOOF (passive liveness) - a real MiniFASNet score per
  // submitted frame, averaged (antiSpoofService.assessLiveness). A
  // confidently-fake score rejects outright regardless of mode.
  const liveness = await antiSpoofService.assessLiveness(antiSpoofFrames);
  if (!liveness.ok) { await logRejection(empCode, 'liveness_error', { error: liveness.error }); return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult }) }; }

  if (liveness.avgScore < policy.livenessChallengeScore) {
    await logRejection(empCode, 'spoof_detected', { avgScore: liveness.avgScore });
    await punchFlagService.recordSpoofRejection(empCode, 'spoof_detected');
    return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
  }

  // 'ai_strict' (explicit opt-in, HR site-wise) always runs the active
  // head-turn challenge, regardless of score. The default 'ai' mode never
  // does - see BORDERLINE_RETRY_FRAME_COUNT's own comment above.
  let challengeResult = null;
  if (policy.livenessMode === 'ai_strict') {
    if (!challengeToken) {
      const challenge = await challengeTokenService.issueChallenge(empCode);
      return { ok: false, requiresChallenge: true, challenge };
    }
    const consumed = await challengeTokenService.consumeChallenge(challengeToken, empCode);
    if (!consumed) {
      await logRejection(empCode, 'challenge_expired');
      return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    const passed = challengeTokenService.yawSwingMatchesDirection(consumed.direction, challengeYaws);
    if (!passed) {
      await logRejection(empCode, 'challenge_failed', { direction: consumed.direction });
      return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    challengeResult = { direction: consumed.direction, passed: true };
  } else if (liveness.avgScore < policy.livenessPassScore) {
    if (antiSpoofFrames.length < BORDERLINE_RETRY_FRAME_COUNT) {
      return { ok: false, requiresMoreFrames: true, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    await logRejection(empCode, 'spoof_borderline_after_retry', { avgScore: liveness.avgScore });
    await punchFlagService.recordSpoofRejection(empCode, 'spoof_borderline_after_retry');
    return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
  }

  // resolveMode's WFH/outdoor-access lookups are for TODAY (the real
  // calendar day this punch is physically happening), independent of
  // `shiftDate` (which can be YESTERDAY for an overnight carry-forward).
  const modeResult = await resolveMode(empCode, lat, lng, accuracyM, todayYmd);
  if (!modeResult.mode) { await logRejection(empCode, 'outside_location'); return { ok: false, error: 'You are not in a registered office location, and no WFH/outdoor access applies today.' }; }

  const record = {
    id: newId(), empCode, type, serverTs: now, shiftDate,
    lat: Number(lat), lng: Number(lng), accuracyM: Math.round(Number(accuracyM) || 0),
    mode: modeResult.mode, officeId: modeResult.officeId || null,
    distanceM: modeResult.distanceM != null ? modeResult.distanceM : null,
    outdoorAccessId: modeResult.outdoorAccessId || null, duty: modeResult.duty || null, site: modeResult.site || null,
    face: {
      score: faceResult.bestDistance != null ? Math.max(0, Math.round((1 - faceResult.bestDistance / 1.2) * 100)) : null,
      dist: faceResult.bestDistance != null ? Number(faceResult.bestDistance.toFixed(3)) : null,
      liveScore: Number(liveness.avgScore.toFixed(3)),
      livenessMode: policy.livenessMode,
      challenge: challengeResult
      // Never a photo/descriptor/pixel crop - only these summary numbers.
    },
    clientTimestamp: clientTimestamp || null
  };
  await saveRecord(record);
  await clearFaceMismatches(empCode);
  return { ok: true, record, debug: buildDebugPayload({ faceResult, liveness }) };
}

// MULTIPLE PUNCH rule - the button state machine (point 3): no IN yet
// today (or yesterday's still-open overnight shift) -> "Punch IN";
// afterwards, always "Punch OUT" (every OUT just updates the LAST out).
// Also carries firstIn/lastOut/punchCount for the Home screen's
// "First IN hh:mm" / "Last OUT hh:mm" / "N punches ›" chips (point 4).
async function todayState(empCode) {
  const now = Date.now();
  const shiftDate = await resolveShiftDateForNewPunch(empCode, now);
  const state = await sessionStateForDate(empCode, shiftDate);
  return {
    open: Boolean(state.firstIn) && !state.lastOut,
    next: state.firstIn ? 'OUT' : 'IN',
    openSince: state.firstIn ? state.firstIn.serverTs : null,
    shiftDate,
    firstInTs: state.firstIn ? state.firstIn.serverTs : null,
    lastOutTs: state.lastOut ? state.lastOut.serverTs : null,
    punchCount: state.count
  };
}

// ANTI-SPOOF CALIBRATION MODE (2026-12, direct instruction, live incident -
// AR000356's own genuine face got auto-blocked by 3 false spoof_detected
// rejections). Local-store-ONLY (apStore.isLocalStoreEnabled(), hard
// 400 otherwise - same structural gate as faceTemplateService's own
// registerFace route, never trusted to a route-layer check alone) -
// never touches a real punch record, never calls recordFaceMismatch/
// punchFlagService.recordSpoofRejection, so repeated calibration
// attempts can never trip the real cooldown/auto-block this is meant to
// help FIX. Runs the exact same real verifyMatchBestOfN/assessLiveness
// calls recordPunch itself uses - never a second, drifting copy of the
// match/liveness logic - and appends ONE numbers-only row (no photo, no
// descriptor, no pixel crop) to a local CSV for Subhodeep to review.
const fs = require('fs');
const path = require('path');
const CALIBRATION_CSV_PATH = path.join(__dirname, '..', '..', '.local-store', 'attendance-test', 'calibration.csv');
const CALIBRATION_LABELS = new Set(['own_face', 'own_photo', 'other_photo']);
const CALIBRATION_CSV_HEADER = 'timestamp,empCode,label,condition,frameCount,faceMatched,faceBestDistance,livenessAvgScore,livenessMinScore,livenessPerFrame\n';

function appendCalibrationRow(row) {
  const dir = path.dirname(CALIBRATION_CSV_PATH);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(CALIBRATION_CSV_PATH)) fs.writeFileSync(CALIBRATION_CSV_PATH, CALIBRATION_CSV_HEADER);
  const csvEscape = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const line = [
    row.timestamp, row.empCode, row.label, row.condition, row.frameCount,
    row.faceMatched, row.faceBestDistance, row.livenessAvgScore, row.livenessMinScore, row.livenessPerFrame
  ].map(csvEscape).join(',');
  fs.appendFileSync(CALIBRATION_CSV_PATH, line + '\n');
}

async function recordCalibrationAttempt({ empCode, faceDescriptors, antiSpoofFrames, label, condition }) {
  if (!apStore.isLocalStoreEnabled()) return { ok: false, error: 'Calibration mode is only available on a local test store (AP_LOCAL_STORE=1).' };
  if (!CALIBRATION_LABELS.has(label)) return { ok: false, error: 'label must be one of: ' + Array.from(CALIBRATION_LABELS).join(', ') + '.' };
  if (!Array.isArray(faceDescriptors) || !faceDescriptors.length) return { ok: false, error: 'At least one captured frame is required.' };

  const policy = await policyService.getPolicy();
  const faceResult = await faceTemplateService.verifyMatchBestOfN(empCode, faceDescriptors, policy.faceThreshold);
  const liveness = await antiSpoofService.assessLiveness(antiSpoofFrames);

  const row = {
    timestamp: new Date().toISOString(), empCode, label, condition: condition || '',
    frameCount: faceDescriptors.length,
    faceMatched: faceResult.ok ? faceResult.matched : null,
    faceBestDistance: faceResult.ok && faceResult.bestDistance != null ? Number(faceResult.bestDistance.toFixed(3)) : null,
    livenessAvgScore: liveness.ok ? Number(liveness.avgScore.toFixed(3)) : null,
    livenessMinScore: liveness.ok && liveness.minScore != null ? Number(liveness.minScore.toFixed(3)) : null,
    livenessPerFrame: liveness.ok ? (liveness.perFrame || []).map((s) => Number(s.toFixed(3))).join(';') : ''
  };
  appendCalibrationRow(row);
  return { ok: true, row, debug: buildDebugPayload({ faceResult, liveness }) };
}

module.exports = {
  listRecords, listForEmployee, recordPunch, recordCalibrationAttempt, todayState, resolveMode,
  getFaceLockRemainingMs, listCurrentlyLocked, clearFaceLock, FACE_FAIL_MAX, FACE_LOCK_MS,
  UNAUTHORIZED_FACE_MESSAGE, BORDERLINE_RETRY_FRAME_COUNT, debugPunchEnabled
};
