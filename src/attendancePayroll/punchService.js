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
const sfaceVerifyQueueService = require('./sfaceVerifyQueueService');
const faceRejectAuditService = require('./faceRejectAuditService');
const apSqlClient = require('./sql/apSqlClient');
const apPunchesSqlService = require('./sql/apPunchesSqlService');
const punchTimingSummaryService = require('./punchTimingSummaryService');
const punchAttemptAuditMirror = require('./punchAttemptAuditMirror');
// apDailyAttendanceRecomputeService is required LAZILY (inside recordPunch,
// at the actual call site below), NOT here at module top - it requires
// attendanceEngine.js, which itself requires THIS file (punchService.js),
// a real circular require. Requiring it eagerly here hands
// attendanceEngine.js this module's still-INCOMPLETE module.exports (this
// file hasn't finished executing yet), which left punchService.listForEmployee
// undefined for every caller of attendanceEngine.js for the rest of the
// process's life (found via the phase3 suite regressing from 258/258 to
// 255/258 the moment this require was added at the top level - fixed by
// moving it below, after every export this file defines already exists).

const PREFIX = 'ap-punch:';
const IDS_KEY = 'ap-punch-ids';
const REJECTION_AUDIT_GROUP = 'attendance-payroll-punch-rejections';

// FACE PUNCH UX SIMPLIFY (2026-12, direct instruction) - the employee only
// ever sees one of 3 distinct messages for a face/liveness reject, split by
// what they should actually DO about it (direct instruction, false-reject
// hardening, 2026-12):
//  - an identity mismatch (wrong person, or too close to another
//    employee's template) -> UNAUTHORIZED_FACE_MESSAGE ("check and try
//    again" - no specific guidance, since there's nothing actionable to
//    tell a genuine mismatch to fix)
//  - a liveness/anti-spoof failure (photo/screen/replay suspected, or a
//    failed active challenge) -> LIVENESS_FAIL_MESSAGE
//  - a dark/blurry/partial frame -> its own distinct, non-"Unauthorized"
//    message (see the Frame Quality Gate below) - a lighting/angle problem
//    must NEVER be told "Unauthorized", since it isn't an identity verdict
//    at all and is silently retried, not counted as a real attempt.
// The real reason always stays distinct in the audit log (logRejection's
// own `reason`, plus faceRejectAuditService's structured numeric record)
// for Part C's "Flagged punches" HR review - never exposed to the
// employee beyond which of these 3 buckets it falls into. Reasons that are
// actionable/operational rather than an identity/liveness verdict (not
// registered, no GPS, outside location, the 10-fail lockout, an expired
// 'ai_strict' challenge token's OWN "no token present" case) keep their own
// specific message, unchanged.
const UNAUTHORIZED_FACE_MESSAGE = 'Unauthorized face found. Please check & try again.';
const LIVENESS_FAIL_MESSAGE = 'Please use your real face, not a photo/screen.';
const FRAME_QUALITY_MESSAGE = 'Move to a brighter area and look straight at the camera.';
// CONSISTENCY-BEFORE-BLOCK (2026-12, direct instruction, false-reject
// hardening) - a SINGLE passive-liveness majority-vote fail in spoofMode
// 'enforce' no longer shows the scary identity-adjacent message immediately:
// real calibration showed a genuinely live face can score low on one attempt
// (camera angle, motion blur the frame-quality gate's brightness/contrast
// check doesn't catch, a brief glare) without being an actual spoof. The
// first SPOOF_RECHECK_LIMIT-1 consecutive suspected attempts ask for a fresh
// recapture (requiresRecheck) instead - only CONSISTENT suspicion across
// that many CONSECUTIVE attempts in a row returns the real LIVENESS_FAIL_
// MESSAGE. This ONLY changes which message/flag the client sees: every
// suspected attempt (recheck or final) is still counted/audited exactly as
// before this redesign - the pre-existing 3-spoof-per-day auto-block, the
// calibration-mode safety net, and the local-store-raised threshold are
// UNCHANGED, never weakened (see check-attendance-payroll-phase3.js's
// "3-spoof-per-day auto-block" section, which this redesign must keep
// passing unmodified). Calibration mode (AP_LOCAL_STORE-only diagnostic
// flow) deliberately bypasses the recheck softening entirely and always
// gets the real verdict's message - it's a controlled test of the raw
// algorithm, not a real employee's punch, and recordCalibrationAttempt's
// own window already prevents it from ever actually counting toward a
// block. Any non-suspected (or shadow-mode) outcome resets the counter.
// Scope: ONLY the default 'ai' mode's passive majority vote - 'ai_strict'
// already has its own, different mitigation (an active head-turn challenge)
// and is deliberately untouched (see its own comment above). spoofMode
// stays 'shadow' (never blocks at all) in real production by default - this
// entire branch only ever runs when spoofMode is explicitly 'enforce'
// (today, only via AP_FORCE_SPOOF_ENFORCE_LOCAL=1 locally, or a future
// deliberate HR Shift Rules save).
const SPOOF_RECHECK_MESSAGE = 'Checking again — hold steady and look straight at the camera.';
const SPOOF_RECHECK_PREFIX = 'ap-spoof-recheck:';
const SPOOF_RECHECK_LIMIT = 3; // Nth CONSECUTIVE suspected attempt is the real block
const SPOOF_RECHECK_TTL_SECONDS = 180; // only an immediate retry sequence counts as "the same episode"

// Face B - async SFace verify queue (2026-12, direct instruction). The
// client sends 3 full JPEG frames from the SAME capture moment as the
// face-api descriptors above (640px long side, q0.8) - purely in-memory on
// the server, never stored - used ONLY for the background SFace re-check.
// This NEVER affects the accept/reject decision above (already made on
// face-api's own verdict). CORRECTION (2026-12, direct instruction): a
// missing/short (0/1/2 frames)/corrupt-JPEG sfaceFrames submission is NEVER
// a silent skip, including an older client that sends no sfaceFrames at
// all - it flags the punch "Under review" (reason sface_frames_missing)
// exactly like a real background mismatch, so HR sees it the same way via
// Flagged Punches/the "N under review" badge. No client-side path can skip
// SFace entirely.
const SFACE_FRAME_COUNT = 3;
// PUNCH SPEED FIX (item C3, 2026-12, direct instruction) - found live: this
// was 3000ms, meaning the punch response itself could sit blocked for a
// full 3 seconds waiting on the background SFace check before ever
// replying - directly matching the user-reported "Verifying…" taking
// 3-4s. Cut to 500ms: a genuinely fast SFace run still gets its verdict
// in the SAME response (no behavior change for that case); anything
// slower now correctly falls back to "pending" much sooner, with the
// SAME background verify still running to completion and updating the
// record exactly as before - no security check is skipped, weakened, or
// made optional by this change, only how long the HTTP response is
// willing to wait for it. The right steady-state number depends on real
// SFace per-frame timing on actual pilot hardware (ROADMAP B12's Xeon
// benchmark, not yet run) - 500ms is a deliberately conservative interim
// value, not a measured one.
const SFACE_ADAPTIVE_WAIT_MS = 500;
// Test-only seam (never called in production code): the wait above is a REAL
// wall-clock race, so a suite asserting "the verdict comes back inline" is
// at the mercy of CPU load (a busy gate machine pushes the verify past
// 500ms -> 'pending' instead of 'match' - the recurring sface-verify flake).
// A test that needs a deterministic inline verdict raises it; production
// behaviour and the exported default stay exactly as they were.
let sfaceAdaptiveWaitMs = SFACE_ADAPTIVE_WAIT_MS;
function setSfaceAdaptiveWaitMsForTest(ms) { sfaceAdaptiveWaitMs = (typeof ms === 'number' && ms >= 0) ? ms : SFACE_ADAPTIVE_WAIT_MS; }
function decodeSfaceFrames(sfaceFrames) {
  if (!Array.isArray(sfaceFrames) || sfaceFrames.length !== SFACE_FRAME_COUNT) return null;
  const buffers = sfaceFrames.map((f) => faceTemplateService.dataUrlToBuffer(f));
  if (buffers.some((b) => !b)) return null;
  return buffers;
}
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

// FACE PUNCH PATIENCE WINDOW (2026-12, direct instruction): the client now
// silently retries within one ~2-3s "window" (one `attemptId`, see
// demo-engine.js's CAM.attemptId) before ever showing the employee an
// error - up to 2 real submissions per window (the existing borderline-
// liveness retry, or one fresh retry on a first-try face mismatch). The
// 10-fail/5-min cooldown and 3-spoof/day auto-block must count ONE window
// as ONE attempt, never one per silent in-window retry, or a single
// genuine employee's brief bad-lighting window could trip a real lockout
// on its own. Enforced server-side (never just trusting the client to
// behave) via a short-lived per-(empCode, attemptId) dedup key - the FIRST
// rejection seen for a given attemptId is the one that counts; every
// later reject sharing the same attemptId is still logged (logRejection,
// for audit) but never double-counted. A call with no attemptId (an
// older client, or the local-only calibration path) always counts, same
// as before this change - never a silent bypass of the real limiter.
const ATTEMPT_DEDUP_PREFIX = 'ap-punch-attempt-counted:';
const ATTEMPT_DEDUP_TTL_SECONDS = 10;
async function shouldCountRejectionForAttempt(empCode, attemptId) {
  if (!attemptId) return true;
  const redis = getClient();
  if (!redis) return true;
  try {
    const got = await redis.set(ATTEMPT_DEDUP_PREFIX + empCode + ':' + attemptId, '1', { nx: true, ex: ATTEMPT_DEDUP_TTL_SECONDS });
    return got === 'OK' || got === true;
  } catch (err) { return true; }
}

// CONSISTENCY-BEFORE-BLOCK counter (see SPOOF_RECHECK_LIMIT's own comment
// above) - returns the new CONSECUTIVE suspected-spoof count after this
// attempt. No store available -> fails toward the existing, already-tested
// safer behavior (treat as already at the limit, so the real block still
// happens) rather than granting an unbounded free pass.
async function trackSpoofRecheck(empCode) {
  const redis = getClient();
  if (!redis) return SPOOF_RECHECK_LIMIT;
  try {
    const key = SPOOF_RECHECK_PREFIX + empCode;
    const n = await redis.incr(key);
    if (n === 1 && typeof redis.expire === 'function') await redis.expire(key, SPOOF_RECHECK_TTL_SECONDS);
    return n;
  } catch (err) { return SPOOF_RECHECK_LIMIT; }
}
async function clearSpoofRecheck(empCode) {
  const redis = getClient();
  if (!redis) return;
  try { await redis.del(SPOOF_RECHECK_PREFIX + empCode); } catch (err) { /* best-effort - a stale counter just means one extra recheck next time, never a missed block */ }
}

// CALIBRATION MODE SAFETY NET (2026-12, direct instruction, live incident -
// AR000356 got auto-blocked AGAIN while "doing calibration", because every
// one of those attempts actually reached the real /punch endpoint (the
// client's own calibration dropdown silently resets to "Normal punch" on
// every punch-screen reopen - fixed separately in demo-engine.js) and real
// spoof rejections piled up exactly like a genuine mismatch would. This is
// a local-store-ONLY, auto-managed belt-and-braces flag, never a manual
// toggle an employee/tester has to remember to flip: every successful
// recordCalibrationAttempt() call renews a short sliding-window flag for
// that empCode; while it's active, a REAL /punch call for that same
// empCode never checks or counts toward the 10-fail cooldown or the
// 3-spoof-per-day auto-block - so even if a request leaks to the real
// endpoint during an active calibration session (dropdown bug, human
// error, anything), it can never trip either safeguard. Hard-gated to
// apStore.isLocalStoreEnabled() in BOTH functions, same as every other
// local-only mechanism in this file - this can never exist in production,
// regardless of what the flag's own value happens to be.
const CALIBRATION_MODE_PREFIX = 'ap-calibration-mode-active:';
const CALIBRATION_MODE_TTL_SECONDS = 15 * 60;
async function markCalibrationModeActive(empCode) {
  if (!apStore.isLocalStoreEnabled()) return;
  const redis = getClient();
  if (!redis) return;
  await redis.set(CALIBRATION_MODE_PREFIX + empCode, '1', { ex: CALIBRATION_MODE_TTL_SECONDS });
}
async function isCalibrationModeActive(empCode) {
  if (!apStore.isLocalStoreEnabled()) return false;
  const redis = getClient();
  if (!redis) return false;
  return Boolean(await redis.get(CALIBRATION_MODE_PREFIX + empCode));
}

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
// is explicitly opted into.
//
// AP_DEBUG_PUNCH (2026-12, direct instruction after a live incident -
// this used to auto-enable on AP_LOCAL_STORE=1 alone, same gate as
// devLogin.js/apHolidaysService's migration/apBridgeService's demoMode -
// found live to surface the calibration dropdown + debug panel on an
// ordinary local dev run that had AP_LOCAL_STORE=1 set for completely
// unrelated reasons, with no intention of calibrating anything).
// AP_LOCAL_STORE is no longer part of this gate at all - a developer
// must now explicitly set AP_DEBUG_PUNCH=1 to see this UI locally, and
// NODE_ENV!=='production' stays as an independent, override-proof
// second guard (same belt-and-braces convention used elsewhere) so this
// can never show in production even if AP_DEBUG_PUNCH were mistakenly
// set there. A production punch response never carries this field at
// all, not even an empty one.
function debugPunchEnabled() {
  return process.env.AP_DEBUG_PUNCH === '1' && process.env.NODE_ENV !== 'production';
}
function buildDebugPayload({ faceResult, liveness, consistency } = {}) {
  if (!debugPunchEnabled()) return undefined;
  const out = {};
  if (consistency) {
    out.frameConsistencyMax = Number(consistency.maxDistance.toFixed(3));
    out.frameConsistencyPairs = consistency.pairs;
  }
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

// Bug-fix (2026-12-15, direct instruction, pilot-blocking privacy gap) - the
// full `record` recordPunch() returns carries forensic-only fields (face
// match score/distance, liveness score, spoof-suspected flag, frame
// consistency, the live async SFace verify status) meant for HR/audit
// use only. The real punch route (attendxRoutes.js POST /punch) used to
// send this WHOLE object straight to the employee's own browser - an
// employee must never see a score/percentage or any verify/under-review
// status, ever. This strips it down to exactly what the ESS client
// legitimately needs to render its own punch confirmation (no face/sface
// data at all) - HR-facing routes (Flagged Punches, reports, console)
// are untouched and keep reading the full real record directly.
function sanitizeRecordForEmployee(record) {
  return {
    id: record.id, empCode: record.empCode, type: record.type, serverTs: record.serverTs, shiftDate: record.shiftDate,
    lat: record.lat, lng: record.lng, accuracyM: record.accuracyM,
    mode: record.mode, officeId: record.officeId, distanceM: record.distanceM,
    outdoorAccessId: record.outdoorAccessId, duty: record.duty, site: record.site
  };
}

// Local-only server console log (2026-12, direct instruction after the
// AR000356 live incident) - prints every real punch attempt's own
// best-match distance, each captured frame's nearest-OTHER-employee
// (empCode + distance), the policy threshold in force, and the final
// matched/fail verdict, to stdout only (never written anywhere
// persistent - the real audit trail is the separate, pre-existing
// settingsAuditLog-based logRejection() path). Gated the same way as
// debugPunchEnabled()'s second guard, but WITHOUT requiring
// AP_DEBUG_PUNCH=1 - this is a plain server console print, not a
// client-facing field, so it is safe to always show on a non-production
// server (and strictly never on one, regardless of any other flag).
function logFaceMatchLocal(empCode, faceResult, threshold) {
  if (process.env.NODE_ENV === 'production') return;
  if (!faceResult) return;
  if (!faceResult.ok) { console.log(`[face-match] ${empCode}: ERROR - ${faceResult.error}`); return; }
  const frameLines = (faceResult.frames || []).map((f, i) =>
    `frame ${i}: ownDistance=${f.distance.toFixed(4)} nearestOther=${f.nearestOtherEmpCode || 'none'}(${f.nearestOtherDistance != null ? f.nearestOtherDistance.toFixed(4) : 'n/a'}) matched=${f.matched}`
  ).join(' | ');
  console.log(`[face-match] ${empCode}: threshold=${threshold} bestDistance=${faceResult.bestDistance.toFixed(4)} matched=${faceResult.matched} - ${frameLines}`);
}

// Local-only server console log for the passive-liveness/anti-spoof path
// (2026-12, direct instruction, false-reject hardening) - prints every
// per-frame MiniFASNet score vs. livenessMajorityThreshold, the frame-
// quality brightness/contrast scores, the CONSECUTIVE suspected-spoof
// recheck count (see SPOOF_RECHECK_LIMIT), and the final verdict. Gated
// behind AP_DEBUG_PUNCH=1 (debugPunchEnabled(), NOT logFaceMatchLocal's
// always-on-local behavior) - matches this round's own explicit ask,
// never shown without that flag, never in production either way.
function logLivenessLocal(empCode, { liveness, quality, policy, recheckCount, verdict }) {
  if (!debugPunchEnabled()) return;
  const perFrame = (liveness && liveness.perFrame) || [];
  const passCount = perFrame.filter((s) => s >= policy.livenessMajorityThreshold).length;
  const majorityNeeded = Math.ceil(perFrame.length / 2);
  const frameScores = perFrame.map((s, i) => `f${i}=${s.toFixed(3)}`).join(' ');
  const qualityScores = (quality && quality.scores || []).map((q, i) => `f${i}(b=${q.brightness.toFixed(1)},c=${q.contrast.toFixed(1)})`).join(' ');
  console.log(`[liveness] ${empCode}: mode=${policy.livenessMode} threshold=${policy.livenessMajorityThreshold} passCount=${passCount}/${perFrame.length} needed=${majorityNeeded} avgScore=${liveness && liveness.avgScore != null ? liveness.avgScore.toFixed(3) : 'n/a'} scores=[${frameScores}] quality=[${qualityScores}] spoofMode=${policy.spoofMode} recheckCount=${recheckCount != null ? recheckCount : 'n/a'}/${SPOOF_RECHECK_LIMIT} verdict=${verdict}`);
}

// PUNCH SPEED, server side (2026-12, direct instruction, item 2e) - a plain
// server console breakdown of where recordPunch's own time goes on a
// successful punch, so a slow stage (face match, liveness, the SFace
// adaptive-wait race, etc.) can be spotted without guessing. Same
// non-production-only gate as logFaceMatchLocal above - never on, and
// never printed, in production. Intentionally only covers the success
// path (the one the client's own tap->verified budget is measured
// against) - a reject's timing isn't budget-relevant the same way.
function logPunchTimingLocal(empCode, t) {
  if (process.env.NODE_ENV === 'production') return;
  if (!t || !t.t0) return;
  const d = (a, b) => (t[a] != null && t[b] != null ? (t[b] - t[a]) + 'ms' : '-');
  console.log(`[punch-timing] ${empCode}: total=${d('t0', 'tDone')} preFace=${d('t0', 'tFaceStart')} faceMatch=${d('tFaceStart', 'tFaceDone')} liveness=${d('tFaceDone', 'tLivenessDone')} save=${d('tLivenessDone', 'tSaveDone')} sfaceWait=${d('tSaveDone', 'tSfaceDone')} evalToday=${d('tSfaceDone', 'tDone')}`);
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
// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - optional
// `cachedRows` (the exact shape listForEmployee(empCode) returns, i.e.
// already scoped to this ONE employee), used instead of a fresh
// listForEmployee() call when supplied. recordPunch/todayState below
// each fetch listForEmployee(empCode) ONCE and thread it through every
// one of these 3 functions, instead of each independently re-fetching
// the same employee's whole punch history (was 3 full scans per punch).
// Every other existing caller (unchanged - omits it) gets the exact
// same live fetch as before, byte-identical behavior.
async function sessionStateForDate(empCode, shiftDate, cachedRows) {
  const all = cachedRows || await listForEmployee(empCode);
  const rows = all.filter((r) => r.shiftDate === shiftDate).sort((a, b) => a.serverTs - b.serverTs);
  const firstIn = rows.find((r) => r.type === 'IN') || null;
  const lastOut = firstIn ? [...rows].reverse().find((r) => r.type === 'OUT' && r.serverTs > firstIn.serverTs) || null : null;
  return { firstIn, lastOut, count: rows.length };
}

// An overnight shift (IN yesterday, no OUT recorded since) stays on
// yesterday's shift date for every NEW punch (IN or OUT) - ported from
// the demo's own todayState()'s `yOpen` check.
async function resolveShiftDateForNewPunch(empCode, now, cachedRows) {
  const todayYmd = payCycleService.ymd(new Date(now));
  const yesterdayYmd = payCycleService.ymd(new Date(now - 24 * 60 * 60 * 1000));
  const yState = await sessionStateForDate(empCode, yesterdayYmd, cachedRows);
  if (yState.firstIn && !yState.lastOut) {
    const yShift = await ruleVersionEngine.shiftOf(empCode, yesterdayYmd);
    if (isOvernightShift(yShift)) return yesterdayYmd;
  }
  return todayYmd;
}

// point 6 - a same-type punch within SPAM_WINDOW_MS of the previous
// same-type punch is treated as a duplicate tap/retry, never a second
// real punch - the existing record is returned as-is, nothing new saved.
async function findSpamDuplicate(empCode, shiftDate, type, now, cachedRows) {
  const all = cachedRows || await listForEmployee(empCode);
  const rows = all.filter((r) => r.shiftDate === shiftDate && r.type === type);
  if (!rows.length) return null;
  const latest = rows.reduce((a, b) => (b.serverTs > a.serverTs ? b : a));
  return (now - latest.serverTs < SPAM_WINDOW_MS) ? latest : null;
}

async function logRejection(empCode, reason, extra) {
  await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rejected', before: null, after: Object.assign({ empCode, reason }, extra || {}), source: empCode }).catch(() => {});
  // Pilot-only, not awaited, allowlisted fields only - see punchAttemptAuditMirror.js.
  punchAttemptAuditMirror.mirrorRejection(empCode, reason, extra);
}

// STRUCTURED FACE/LIVENESS AUDIT (2026-12, direct instruction, false-reject
// hardening after the AR000356 incident) - the numbers-only companion to
// logRejection() above, for every face-matching or liveness outcome that
// isn't a clean confident accept (a hard reject, OR a borderline accept
// flagged "Under review" - see faceTemplateService.verifyMatchBestOfN's
// `borderline`). Routed through faceRejectAuditService (apStore-backed,
// works in local/SQL/pilot/production alike), NOT settingsAuditLog, which
// has been found to silently no-op outside a real-Redis-configured
// environment. Never called for the non-face reasons (no_gps, blocked,
// no_open_in, not_registered, outside_location, rate_limited) - those have
// no face/liveness numbers to report anyway.
async function auditFaceOutcome(empCode, outcome, reasonCode, { faceResult, liveness, threshold, frameQualityOk } = {}) {
  let nearestOtherEmpCode = null;
  let nearestOtherDistance = null;
  if (faceResult && Array.isArray(faceResult.frames) && faceResult.frames.length) {
    const closest = faceResult.frames.reduce((best, f) => (
      f.nearestOtherDistance != null && (!best || f.nearestOtherDistance < best.nearestOtherDistance) ? f : best
    ), null);
    if (closest) { nearestOtherEmpCode = closest.nearestOtherEmpCode; nearestOtherDistance = closest.nearestOtherDistance; }
  }
  await faceRejectAuditService.record({
    empCode, outcome, reasonCode, threshold,
    ownDistance: faceResult && faceResult.bestDistance != null ? faceResult.bestDistance : null,
    nearestOtherEmpCode, nearestOtherDistance,
    livenessAvgScore: liveness ? liveness.avgScore : null,
    livenessMinScore: liveness ? liveness.minScore : null,
    frameQualityOk: frameQualityOk == null ? null : frameQualityOk
  }).catch(() => {});
  punchAttemptAuditMirror.mirrorFaceOutcome(empCode, outcome, reasonCode, {
    threshold,
    ownDistance: faceResult && faceResult.bestDistance != null ? faceResult.bestDistance : null,
    livenessAvgScore: liveness ? liveness.avgScore : null,
    livenessMinScore: liveness ? liveness.minScore : null,
    frameQualityOk: frameQualityOk == null ? null : frameQualityOk
  });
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
// policy mode never asks for that active challenge - see the liveness
// block below (CALIBRATION-DRIVEN REDESIGN) for its own majority-vote
// decision instead. A too-dark/blurry frame (either mode) instead returns
// `requiresBetterLight: true`, and the client silently (no counter, no
// user-facing reject) recaptures and resubmits.
async function recordPunch({ empCode, type, lat, lng, accuracyM, faceDescriptors, antiSpoofFrames, challengeToken, challengeYaws, clientTimestamp, attemptId, sfaceFrames }) {
  const timing = { t0: Date.now() };
  if (type !== 'IN' && type !== 'OUT') return { ok: false, error: 'Invalid punch type.' };
  if (lat == null || lng == null) { await logRejection(empCode, 'no_gps'); return { ok: false, error: 'Location is required to punch.' }; }

  // CALIBRATION MODE SAFETY NET - see its own comment above. Computed once;
  // every block/cooldown/counter gate below is skipped while this is true.
  const calibrationModeActive = await isCalibrationModeActive(empCode);

  // 3-spoof-per-day auto-block (Part C) - checked before any other work,
  // same as the face-lock check below: a blocked employee's punch is
  // rejected outright until an Owner/Full-access HR user unblocks them.
  if (!calibrationModeActive && await punchFlagService.isBlocked(empCode)) {
    await logRejection(empCode, 'blocked');
    return { ok: false, error: 'Punching blocked. Please contact HR.' };
  }

  const now = Date.now();
  const todayYmd = payCycleService.ymd(new Date(now));
  // N+1 FIX (2026-12, pilot-blocking) - ONE listForEmployee() fetch for
  // this whole recordPunch call, threaded through every lookup below
  // (was: resolveShiftDateForNewPunch/findSpamDuplicate/sessionStateForDate
  // each independently re-fetching this employee's entire punch history).
  const empPunches = await listForEmployee(empCode);
  const shiftDate = await resolveShiftDateForNewPunch(empCode, now, empPunches);

  // point 6 - a same-type punch within 1 minute is a duplicate tap/retry,
  // never a second real punch. Checked BEFORE the (slower) face/anti-spoof
  // work, and returns the already-recorded punch as-is.
  const spamDuplicate = await findSpamDuplicate(empCode, shiftDate, type, now, empPunches);
  if (spamDuplicate) return { ok: true, record: spamDuplicate, merged: true };

  const lockRemainingMs = calibrationModeActive ? 0 : await getFaceLockRemainingMs(empCode);
  if (lockRemainingMs > 0) {
    await logRejection(empCode, 'rate_limited');
    return { ok: false, error: 'Too many attempts. Please try again in ' + formatLockMinutes(lockRemainingMs) + '.', lockRemainingMs };
  }

  // Multiple IN/OUT is always allowed (no more "already punched in"/
  // "already completed today" locked state) - only an OUT with no IN yet
  // recorded for this shift date is rejected.
  if (type === 'OUT') {
    const state = await sessionStateForDate(empCode, shiftDate, empPunches);
    if (!state.firstIn) { await logRejection(empCode, 'no_open_in'); return { ok: false, error: 'Punch IN first.' }; }
  }

  const faceMeta = await faceTemplateService.getMeta(empCode);
  if (!faceMeta) { await logRejection(empCode, 'not_registered'); return { ok: false, error: 'Face not registered. Ask HR to register your face in Attendance & Payroll → Face Registration.' }; }

  const policy = await policyService.getPolicy();

  // FACE SWAP MID-CAPTURE FIX (2026-12, direct instruction, confirmed live
  // incident - see faceTemplateService.assessFrameIdentityConsistency's own
  // comment) - checked BEFORE identity matching, so a batch that shows two
  // different faces is never even handed to Best-of-N. ENFORCED (not
  // shadow): this genuinely never fires on a real same-person attempt at
  // the chosen threshold, so there is no "softer" rollout needed the way
  // spoofMode's shadow period was for anti-spoof scoring. Shadow DATA (the
  // real maxDistance, for every accepted punch too) is kept in the punch
  // record's own face.frameConsistencyMax field below, so the threshold can
  // still be re-tightened later from real traffic without a separate log.
  const consistency = faceTemplateService.assessFrameIdentityConsistency(faceDescriptors);
  if (!consistency.consistent) {
    await logRejection(empCode, 'face_changed_during_capture', { maxPairwiseDistance: Number(consistency.maxDistance.toFixed(3)), pairs: consistency.pairs });
    if (!calibrationModeActive && await shouldCountRejectionForAttempt(empCode, attemptId)) await recordFaceMismatch(empCode);
    return { ok: false, error: 'Face changed during capture — please try again.', debug: buildDebugPayload({ consistency }) };
  }

  // BEST-OF-N IDENTITY (FACE PUNCH BUG FIX, 2026-12 - see faceTemplateService.
  // verifyMatchBestOfN's own comment): the punch is accepted as soon as ANY
  // ONE of the >= 3 separately-captured frames clears the threshold against
  // the employee's own best-matching stored template, and isn't a closer
  // match to another employee on that same frame. Replaces the earlier
  // "every frame must independently match" rule.
  timing.tFaceStart = Date.now();
  const faceResult = await faceTemplateService.verifyMatchBestOfN(empCode, faceDescriptors, policy.faceThreshold);
  timing.tFaceDone = Date.now();
  logFaceMatchLocal(empCode, faceResult, policy.faceThreshold);
  if (!faceResult.ok) {
    await logRejection(empCode, 'face_error', { error: faceResult.error });
    await auditFaceOutcome(empCode, 'rejected', 'face_error', { faceResult, threshold: policy.faceThreshold });
    return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult }) };
  }
  if (!faceResult.matched) {
    await logRejection(empCode, 'face_no_match', { frames: faceResult.frames });
    await auditFaceOutcome(empCode, 'rejected', 'face_no_match', { faceResult, threshold: policy.faceThreshold });
    if (!calibrationModeActive && await shouldCountRejectionForAttempt(empCode, attemptId)) await recordFaceMismatch(empCode);
    return { ok: false, error: UNAUTHORIZED_FACE_MESSAGE, debug: buildDebugPayload({ faceResult }) };
  }

  // FRAME QUALITY GATE (2026-12, direct instruction after reviewing real
  // calibration data) - checked BEFORE any liveness verdict, for both
  // policy modes: a dark/washed-out frame can't be trusted for a pass OR
  // a fail, so the employee is asked to improve lighting and silently
  // retry - never counted as a real attempt (no fail/spoof counter, no
  // sticky-reject state) - but still fully audited (faceRejectAuditService)
  // so HR forensics has the real numbers, same as every other outcome.
  // The employee-facing message is deliberately never "Unauthorized" - a
  // lighting/angle problem is not an identity verdict.
  const quality = antiSpoofService.assessFrameQuality(antiSpoofFrames);
  if (!quality.ok) {
    await auditFaceOutcome(empCode, 'rejected', 'frame_quality', { faceResult, threshold: policy.faceThreshold, frameQualityOk: false });
    return { ok: false, requiresBetterLight: true, error: FRAME_QUALITY_MESSAGE, debug: buildDebugPayload({ faceResult }) };
  }

  // AI ANTI-SPOOF (passive liveness) - a real MiniFASNet score per
  // submitted frame (antiSpoofService.assessLiveness).
  const liveness = await antiSpoofService.assessLiveness(antiSpoofFrames);
  if (!liveness.ok) {
    await logRejection(empCode, 'liveness_error', { error: liveness.error });
    await auditFaceOutcome(empCode, 'rejected', 'liveness_error', { faceResult, threshold: policy.faceThreshold });
    return { ok: false, error: LIVENESS_FAIL_MESSAGE, debug: buildDebugPayload({ faceResult }) };
  }

  // 'ai_strict' (explicit opt-in, HR site-wise) always runs the active
  // head-turn challenge, regardless of score - UNCHANGED. A confidently-
  // fake score still rejects outright even in 'ai_strict', before any
  // challenge is ever issued.
  let challengeResult = null;
  let spoofSuspected = false;
  if (policy.livenessMode === 'ai_strict') {
    if (liveness.avgScore < policy.livenessChallengeScore) {
      await logRejection(empCode, 'spoof_detected', { avgScore: liveness.avgScore });
      await auditFaceOutcome(empCode, 'rejected', 'spoof_detected', { faceResult, liveness, threshold: policy.faceThreshold });
      if (!calibrationModeActive && await shouldCountRejectionForAttempt(empCode, attemptId)) await punchFlagService.recordSpoofRejection(empCode, 'spoof_detected');
      return { ok: false, error: LIVENESS_FAIL_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    if (!challengeToken) {
      const challenge = await challengeTokenService.issueChallenge(empCode);
      return { ok: false, requiresChallenge: true, challenge };
    }
    const consumed = await challengeTokenService.consumeChallenge(challengeToken, empCode);
    if (!consumed) {
      await logRejection(empCode, 'challenge_expired');
      await auditFaceOutcome(empCode, 'rejected', 'challenge_expired', { faceResult, liveness, threshold: policy.faceThreshold });
      return { ok: false, error: LIVENESS_FAIL_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    const passed = challengeTokenService.yawSwingMatchesDirection(consumed.direction, challengeYaws);
    if (!passed) {
      await logRejection(empCode, 'challenge_failed', { direction: consumed.direction });
      await auditFaceOutcome(empCode, 'rejected', 'challenge_failed', { faceResult, liveness, threshold: policy.faceThreshold });
      return { ok: false, error: LIVENESS_FAIL_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
    }
    challengeResult = { direction: consumed.direction, passed: true };
  } else {
    // CALIBRATION-DRIVEN REDESIGN (2026-12, direct instruction) - replaces
    // the old single avg-score band + stateless frame-count retry (real
    // calibration data showed a genuinely live face in low light and a
    // held-up photo occupying badly overlapping avg-score ranges - no
    // single number could separate them). A MAJORITY of the submitted
    // frames must independently score >= livenessMajorityThreshold for
    // the attempt to count as live - one high or low outlier frame never
    // decides it alone.
    const perFrame = liveness.perFrame || [];
    const passCount = perFrame.filter((s) => s >= policy.livenessMajorityThreshold).length;
    const majorityNeeded = Math.ceil(perFrame.length / 2);
    spoofSuspected = passCount < majorityNeeded;
    if (spoofSuspected) {
      await logRejection(empCode, 'spoof_suspected_shadow', { avgScore: liveness.avgScore, passCount, frameCount: perFrame.length });
      if (policy.spoofMode === 'enforce') {
        // Calibration mode always gets the real verdict's message (no
        // recheck softening) - it's a controlled diagnostic of the raw
        // algorithm, and recordCalibrationAttempt's own window already
        // keeps it from ever counting toward the daily block below.
        const recheckCount = calibrationModeActive ? SPOOF_RECHECK_LIMIT : await trackSpoofRecheck(empCode);
        const isFinalInEpisode = recheckCount >= SPOOF_RECHECK_LIMIT;
        // Reset the counter once an episode resolves (consistent or not) so
        // the next attempt starts fresh, never stuck permanently at the limit.
        if (isFinalInEpisode && !calibrationModeActive) await clearSpoofRecheck(empCode);
        logLivenessLocal(empCode, { liveness, quality, policy, recheckCount, verdict: isFinalInEpisode ? 'blocked' : 'recheck' });
        // Every suspected attempt is still counted/audited exactly as
        // before this redesign - SPOOF_RECHECK_LIMIT only governs which
        // MESSAGE the client sees, never whether the attempt counts toward
        // the pre-existing 3-spoof-per-day auto-block.
        await auditFaceOutcome(empCode, isFinalInEpisode ? 'rejected' : 'recheck', isFinalInEpisode ? 'spoof_suspected_shadow' : 'spoof_suspected_recheck', { faceResult, liveness, threshold: policy.faceThreshold });
        if (!calibrationModeActive && await shouldCountRejectionForAttempt(empCode, attemptId)) await punchFlagService.recordSpoofRejection(empCode, 'spoof_suspected_shadow');
        if (!isFinalInEpisode) {
          return { ok: false, requiresRecheck: true, error: SPOOF_RECHECK_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
        }
        return { ok: false, error: LIVENESS_FAIL_MESSAGE, debug: buildDebugPayload({ faceResult, liveness }) };
      }
      logLivenessLocal(empCode, { liveness, quality, policy, recheckCount: null, verdict: 'shadow_suspected' });
      // SHADOW MODE (default, 'shadow') - never blocks: face match +
      // location are still enforced normally below: only the suspicion
      // itself is non-blocking. The punch record is flagged further down,
      // once it's actually built.
    } else {
      logLivenessLocal(empCode, { liveness, quality, policy, recheckCount: null, verdict: 'pass' });
      if (policy.spoofMode === 'enforce') await clearSpoofRecheck(empCode);
    }
  }

  timing.tLivenessDone = Date.now();
  // FACE_SECURITY.md #5 (basic-only, GPS accuracy minimum, 2026-12, direct
  // instruction) - reject outright (friendly retry, never counted as a real
  // attempt, same shape as the frame-quality gate above) when the reported
  // accuracyM is worse than policy.gpsMaxAccuracyM, BEFORE any geofence
  // distance check runs - the existing Math.min(accuracyM, 50) slack in
  // officeLocationService.nearestLocation otherwise silently papers over a
  // wildly bad fix instead of rejecting it. Every attempt's accuracyM is
  // logged here (pass or fail - an accepted punch already stores its own
  // accuracyM on the record below) so the real per-site distribution can be
  // reviewed during the pilot and the ceiling tuned from that data.
  const accuracyMNum = Math.round(Number(accuracyM) || 0);
  if (accuracyMNum > policy.gpsMaxAccuracyM) {
    await logRejection(empCode, 'gps_inaccurate', { accuracyM: accuracyMNum, ceiling: policy.gpsMaxAccuracyM });
    return { ok: false, gpsInaccurate: true, error: 'Location not accurate. Check your network and enable Precise Location.' };
  }

  // resolveMode's WFH/outdoor-access lookups are for TODAY (the real
  // calendar day this punch is physically happening), independent of
  // `shiftDate` (which can be YESTERDAY for an overnight carry-forward).
  const modeResult = await resolveMode(empCode, lat, lng, accuracyM, todayYmd);
  // Message kept byte-identical to the client's own pre-flight copy
  // (demo-engine.js's "You are outside the office location." text, shown
  // before a punch is even submitted) - direct instruction, 2026-12, so an
  // employee never sees two different wordings for the same real rejection.
  if (!modeResult.mode) { await logRejection(empCode, 'outside_location'); return { ok: false, error: 'You are outside the office location.' }; }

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
      challenge: challengeResult,
      // Shadow mode (2026-12) - a non-blocking "suspected" marker, never
      // shown to the employee, surfaced to HR via Flagged punches instead.
      spoofSuspected: spoofSuspected || false,
      // FACE SWAP MID-CAPTURE FIX (2026-12) - real shadow data for every
      // ACCEPTED punch too (not just rejections, via logRejection above),
      // so the 0.55 threshold can be re-tightened later from real traffic.
      frameConsistencyMax: Number(consistency.maxDistance.toFixed(3)),
      // BORDERLINE MATCH (2026-12, false-reject hardening) - a genuine
      // accept whose own distance was within BORDERLINE_MATCH_MARGIN of
      // the threshold NEVER gets hard-rejected, but IS flagged for HR
      // (punchFlagService.listFlaggedPunches, same list the SFace
      // background check already flags into) - a real match on a weaker
      // frame deserves a second look, not a false reject.
      borderline: faceResult.borderline || false
      // Never a photo/descriptor/pixel crop - only these summary numbers.
    },
    clientTimestamp: clientTimestamp || null
  };
  if (faceResult.borderline) {
    await auditFaceOutcome(empCode, 'under_review', 'faceapi_borderline', { faceResult, liveness, threshold: policy.faceThreshold });
  }
  await saveRecord(record);
  // SQL write-path wiring (2026-12, pilot source-of-truth) - a ONE-TIME,
  // audit-grade mirror of the punch's core facts into ap_punches/
  // pilot_ap_punches, taken right here (before the SFace async flow below
  // ever starts mutating record.sface) - NOT a live-updating mirror of
  // SFace review state, which stays purely in the Redis/KV record above,
  // untouched by this. Strictly pilot-mode-gated (AP_PILOT_MODE=1) - zero
  // behavior change anywhere else. Direct instruction: MySQL commit first,
  // then respond; a SQL failure here fails the WHOLE punch (no silent
  // loss) rather than accepting a punch MySQL never actually recorded.
  if (apSqlClient.isPilotModeEnabled()) {
    try {
      await apPunchesSqlService.saveRecord(record, 'punch');
    } catch (err) {
      console.error('[attendance-payroll] SQL mirror write failed for punch', record.id, err);
      return { ok: false, error: "Couldn't save your punch — please try again." };
    }
    require('./sql/apDailyAttendanceRecomputeService').onPunchRecorded(record, 'punch').catch((err) => {
      console.error('[attendance-payroll] daily-attendance recompute failed after punch', record.id, err);
    });
  }
  await clearFaceMismatches(empCode);
  timing.tSaveDone = Date.now();

  // Face B - async SFace verify queue (2026-12). Runs strictly AFTER the
  // punch is already saved/accepted - a Face B failure/slowness/crash can
  // never affect whether the punch itself was recorded. Adaptive wait: if
  // the background SFace check finishes within SFACE_ADAPTIVE_WAIT_MS, the
  // SAME response already carries the final verdict (feels instant for the
  // common case); otherwise the response goes out immediately as "pending"
  // and the already-started verify keeps running in the background,
  // updating the punch record itself once it resolves - see
  // sfaceVerifyQueueService.js for the durable-queue/crash-recovery side.
  const sfaceFrameBuffers = decodeSfaceFrames(sfaceFrames);
  if (sfaceFrameBuffers) {
    const job = await sfaceVerifyQueueService.enqueue({ punchId: record.id, empCode, frameBuffers: sfaceFrameBuffers });
    if (job) {
      const verifyPromise = sfaceVerifyQueueService.processJobNow(job);
      verifyPromise.catch(() => {}); // keeps running regardless of which side of the race below wins
      const raced = await Promise.race([
        verifyPromise.then((result) => ({ done: true, result })),
        delay(sfaceAdaptiveWaitMs).then(() => ({ done: false }))
      ]);
      if (raced.done) {
        record.sface = raced.result;
      } else {
        record.sface = { status: 'pending' };
        await saveRecord(Object.assign({}, record)); // persist the pending marker immediately - a reader (console/employee app) must never see no sface field at all while the background verify is still running
      }
    } else {
      // enqueue() never throws (by design) but can return null on a
      // genuine store error - never a silent skip either, same "no
      // client-side (or server-side) path can skip SFace" rule.
      record.sface = await sfaceVerifyQueueService.flagMissingFrames(record.id, empCode, 'sface_enqueue_failed');
      await saveRecord(Object.assign({}, record));
    }
  } else {
    // Direct instruction (2026-12): missing (0/1/2 frames) or corrupt-JPEG
    // sfaceFrames - including an older client sending none at all - is
    // NEVER a silent skip. Flags "Under review" exactly like a real
    // background mismatch so HR sees it the same way.
    record.sface = await sfaceVerifyQueueService.flagMissingFrames(record.id, empCode);
    await saveRecord(Object.assign({}, record));
  }

  timing.tSfaceDone = Date.now();

  // Late/Grace/OT plan, Phase 2 - lazy require, see todayState's own
  // comment on why (circular with attendanceEngine.js at the top level).
  const attendanceEngine = require('./attendanceEngine');
  const evalToday = await attendanceEngine.evalToday(empCode, shiftDate).catch(() => null);
  timing.tDone = Date.now();
  logPunchTimingLocal(empCode, timing);
  // ROADMAP C25 - production-safe counterpart of the non-prod breakdown
  // above: just the total tap->verified ms, aggregated into a daily
  // p50/p90/max summary (see punchTimingSummaryService.js). Fire-and-
  // forget - telemetry must never delay or fail a real punch.
  if (timing.t0 != null) punchTimingSummaryService.recordSample(timing.tDone - timing.t0).catch(() => {});
  return { ok: true, record, evalToday, debug: buildDebugPayload({ faceResult, liveness }) };
}

// MULTIPLE PUNCH rule - the button state machine (point 3): no IN yet
// today (or yesterday's still-open overnight shift) -> "Punch IN";
// afterwards, always "Punch OUT" (every OUT just updates the LAST out).
// Also carries firstIn/lastOut/punchCount for the Home screen's
// "First IN hh:mm" / "Last OUT hh:mm" / "N punches ›" chips (point 4).
async function todayState(empCode) {
  const now = Date.now();
  // N+1 FIX (2026-12, pilot-blocking) - same single-fetch pattern as
  // recordPunch above (was 2 separate full-history re-fetches here).
  const empPunches = await listForEmployee(empCode);
  const shiftDate = await resolveShiftDateForNewPunch(empCode, now, empPunches);
  const state = await sessionStateForDate(empCode, shiftDate, empPunches);
  // Late/Grace/OT plan, Phase 2 - lazy require (not top-level): attendanceEngine.js
  // itself requires THIS file at module-load time, so a top-level
  // require here would be circular (same convention already used by
  // punchFlagService.js for its own circular pair with this file) - by
  // the time this function actually RUNS both modules are fully loaded.
  const attendanceEngine = require('./attendanceEngine');
  const evalToday = state.firstIn ? await attendanceEngine.evalToday(empCode, shiftDate).catch(() => null) : null;
  return {
    open: Boolean(state.firstIn) && !state.lastOut,
    next: state.firstIn ? 'OUT' : 'IN',
    openSince: state.firstIn ? state.firstIn.serverTs : null,
    shiftDate,
    firstInTs: state.firstIn ? state.firstIn.serverTs : null,
    lastOutTs: state.lastOut ? state.lastOut.serverTs : null,
    punchCount: state.count,
    evalToday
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
// TEST ISOLATION FIX (2026-12, direct instruction after a live incident -
// a test run's own synthetic CALX/CALY/CALZ calibration rows ended up
// mixed into the REAL dev-server's calibration.csv, since this path was
// previously hardcoded with no store-aware override at all, unlike every
// Redis-backed store in this app (which routes through apStore.js's own
// test/live switch). scripts/testBootstrap.js's setupTestEnvironment()
// now sets AP_CALIBRATION_CSV_PATH to a fresh os.tmpdir() file for every
// test process - a real local dev run (AP_LOCAL_STORE=1, no override set)
// is completely unaffected and keeps writing to the same real file.
const CALIBRATION_CSV_PATH = process.env.AP_CALIBRATION_CSV_PATH
  || path.join(__dirname, '..', '..', '.local-store', 'attendance-test', 'calibration.csv');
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
  await markCalibrationModeActive(empCode);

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
  UNAUTHORIZED_FACE_MESSAGE, LIVENESS_FAIL_MESSAGE, FRAME_QUALITY_MESSAGE, debugPunchEnabled,
  SFACE_ADAPTIVE_WAIT_MS, setSfaceAdaptiveWaitMsForTest,
  // Record-level read/write (2026-12, direct instruction - Owner-only void
  // route, punchFlagService.js's own voidPunch()) - plain CRUD, never the
  // face-matching logic itself, which stays untouched by this export.
  getRecord, saveRecord,
  // FACE_SECURITY.md #4 (2026-12) - the route-layer nonce check (attendxRoutes.js)
  // logs its own reject reason through this SAME reason-code mechanism every
  // other rejection already uses, so item 17's eventual weekly report sees it
  // too - exported, not duplicated, since it was already purely internal before.
  logRejection,
  sanitizeRecordForEmployee
};
