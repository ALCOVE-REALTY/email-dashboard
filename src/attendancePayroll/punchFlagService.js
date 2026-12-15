// Attendance & Payroll (WI) - Part C: "Flagged punches" + 3-spoof-per-day
// auto-block (your own direct instruction, "ONNO SAFEGUARD"). This is a
// SEPARATE safeguard from the existing FACE_FAIL_MAX/FACE_LOCK_MS cooldown
// already in punchService.js (a normal face-MISMATCH retry limiter, left
// completely untouched) - this one specifically tracks ANTI-SPOOF
// rejections (a fake/replayed face attempt, not just a mismatch) and, once
// an employee hits 3 of them on the SAME real calendar day, blocks every
// future punch attempt outright until an Owner/Full-access HR user
// explicitly reviews and unblocks - never an automatic reset at midnight,
// since a real spoofing attempt is a security incident HR should see, not
// something that quietly goes away on its own.
const apStore = require('./apStore');
const payCycleService = require('./payCycleService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const deviceBindingService = require('./deviceBindingService');

// Same group name punchService.js's own logRejection() already writes
// every punch rejection to - read here, never written under a second name.
const REJECTION_AUDIT_GROUP = 'attendance-payroll-punch-rejections';
const FLAG_AUDIT_GROUP = 'attendance-payroll-punch-flags';
const SPOOF_COUNT_PREFIX = 'ap-punch-spoof-count:'; // + empCode + ':' + ymd
const SPOOF_COUNT_TTL_SECONDS = 2 * 24 * 60 * 60; // generous - a count, not a lock
const BLOCK_PREFIX = 'ap-punch-block:';
// Direct-enumeration companion to BLOCK_PREFIX (2026-12, live bug - a
// genuinely blocked employee with no recent matching rejection-log/
// device-log entry simply never appeared in listFlaggedPunches(), since
// that function only ever read two CAPPED, shared, append-only audit
// logs - never the durable block record itself. apStore has no SCAN/KEYS
// primitive (confirmed by reading it directly), so a directly-enumerable
// Redis SET of currently-blocked empCodes is kept in sync here instead,
// using the sadd/srem/smembers surface apStore already exposes. getBlock()
// self-heals (re-adds to this set) any block record it finds that predates
// this change, so an already-blocked employee becomes visible the next
// time anything checks their block (e.g. their own next punch attempt),
// with no manual backfill needed.
const BLOCKED_SET_KEY = 'ap-punch-blocked-empcodes';
// ANTI-SPOOF CALIBRATION MODE (2026-12, direct instruction, live incident -
// AR000356's own genuine face auto-blocked by 3 false spoof_detected
// rejections before calibration data existed to retune antiSpoofService's
// own thresholds). Raised to 10 on a LOCAL test store ONLY so a real
// tester isn't auto-blocked mid-session while that calibration work is
// still in progress - production stays at 3, unchanged, always. Computed
// per-call (never cached at module load) so a test that flips
// AP_LOCAL_STORE mid-run sees the right value immediately.
function spoofBlockThreshold() {
  return apStore.isLocalStoreEnabled() ? 10 : 3;
}
const SPOOF_REASONS = new Set(['spoof_detected', 'spoof_borderline_after_retry']);
// Shadow mode (2026-12, direct instruction, pilot rollout) - a majority-
// vote liveness fail in policy.spoofMode='shadow' (the default) never
// blocks the punch, just flags it for HR review - kept in its OWN set
// (never merged into SPOOF_REASONS) so listFlaggedPunches can tag it
// "suspected" rather than a definite spoof/block, same distinction the
// user asked for.
const SUSPECTED_SPOOF_REASONS = new Set(['spoof_suspected_shadow']);

function getClient() {
  return apStore.getClient();
}
function isSpoofReason(reason) {
  return SPOOF_REASONS.has(reason);
}
function isSuspectedSpoofReason(reason) {
  return SUSPECTED_SPOOF_REASONS.has(reason);
}

async function getBlock(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(BLOCK_PREFIX + empCode);
    if (!raw) return null;
    const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // Self-heal: a block record saved before BLOCKED_SET_KEY existed (or
    // one a direct Redis edit created outside setBlock()) still needs to
    // show up in listCurrentlyBlocked() - this is the one place every
    // block-check code path (isBlocked, the single-employee /punch-block
    // route, listCurrentlyBlocked itself) already passes through.
    await redis.sadd(BLOCKED_SET_KEY, empCode);
    return record;
  } catch (err) { return null; }
}
async function isBlocked(empCode) {
  return Boolean(await getBlock(empCode));
}
async function setBlock(empCode, reason, by) {
  const redis = getClient();
  if (!redis) return null;
  const record = { empCode, reason: reason || 'Blocked by HR', blockedAt: Date.now(), by: by || null };
  await redis.set(BLOCK_PREFIX + empCode, JSON.stringify(record));
  await redis.sadd(BLOCKED_SET_KEY, empCode);
  return record;
}

// Direct enumeration of every CURRENTLY blocked employee, read straight
// from the durable block record (never from a capped/rotating log) - the
// user's own explicit requirement: "current block record theke sorasori
// dekhabe" (show directly from the current block record).
async function listCurrentlyBlocked() {
  const redis = getClient();
  if (!redis) return [];
  const empCodes = await redis.smembers(BLOCKED_SET_KEY);
  const records = await Promise.all(empCodes.map((empCode) => getBlock(empCode)));
  return records.filter(Boolean);
}

// Owner/Full-access-only action (enforced by the ROUTE, same convention as
// every other service file in this feature, e.g. deviceBindingService.js).
async function blockEmployee(empCode, reason, by) {
  const before = await getBlock(empCode);
  const record = await setBlock(empCode, reason, by || null);
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'blocked', before, after: record, source: by || null });
  return { ok: true, block: record };
}
async function unblockEmployee(empCode, by) {
  const before = await getBlock(empCode);
  if (!before) return { ok: false, error: 'This employee is not currently blocked.' };
  const redis = getClient();
  if (redis) {
    await redis.del(BLOCK_PREFIX + empCode);
    await redis.srem(BLOCKED_SET_KEY, empCode);
    // Clear today's running spoof counter too, so an unblock doesn't
    // instantly re-trigger auto-block on the very next rejection just
    // because today's earlier count is still sitting at/over threshold.
    await redis.del(SPOOF_COUNT_PREFIX + empCode + ':' + payCycleService.ymd(new Date()));
  }
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'unblocked', before, after: null, source: by || null });
  return { ok: true };
}

// Called from punchService.recordPunch whenever a spoof-reason rejection
// JUST happened - increments TODAY's real-calendar-day counter and
// auto-blocks on the Nth one. Never called for a plain face MISMATCH
// ('face_no_match') - that's the existing, separate FACE_FAIL_MAX/
// FACE_LOCK_MS cooldown's own job, untouched by this file.
async function recordSpoofRejection(empCode, reason) {
  const redis = getClient();
  if (!redis) return { count: 0, blocked: false };
  const key = SPOOF_COUNT_PREFIX + empCode + ':' + payCycleService.ymd(new Date());
  const n = await redis.incr(key);
  if (n === 1 && typeof redis.expire === 'function') await redis.expire(key, SPOOF_COUNT_TTL_SECONDS);
  if (n >= spoofBlockThreshold()) {
    const already = await isBlocked(empCode);
    if (!already) {
      await setBlock(empCode, `Auto-blocked: ${n} spoof-detected punch attempts today`, 'auto');
      await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'auto-blocked', before: null, after: { empCode, reason, count: n }, source: 'auto' });
      return { count: n, blocked: true, justBlocked: true };
    }
    return { count: n, blocked: true, justBlocked: false };
  }
  return { count: n, blocked: false };
}

// Direct enumeration of shadow-mode-suspected punches (2026-12, direct
// instruction, live incident AR000356 - this category used to come ONLY
// from a READ of the rejection audit trail (REJECTION_AUDIT_GROUP), via the
// SAME settingsAuditLog.logRejection() write every OTHER rejection also
// used - but on the live server that audit write was silently producing
// zero visible entries (confirmed: /audit and /audit-groups both came back
// completely empty despite a real shadow-mode incident that same day), and
// a shadow-mode "suspected" punch, unlike a hard-blocked rejection, IS
// still saved to ap_punches with its own spoofSuspected:true field already
// on the record - so this never needs the audit trail to be visible at
// all. Reads punchService's own already-existing, already-exported
// listRecords() (never punchService's face-matching logic itself - this
// file stays out of that per the standing "face-related file" hold).
async function listSuspectedFromPunchRecords(lim) {
  const punchService = require('./punchService');
  const all = await punchService.listRecords();
  const suspected = all.filter((r) => r && r.face && r.face.spoofSuspected === true);
  return suspected.slice(0, lim).map((r) => ({
    kind: 'spoof_suspected',
    status: 'suspected',
    at: new Date(r.serverTs).toISOString(),
    after: { empCode: r.empCode, reason: 'spoof_suspected_shadow', punchId: r.id, type: r.type, dist: r.face.dist, liveScore: r.face.liveScore }
  }));
}

// BORDERLINE FACE-API MATCH (2026-12, false-reject hardening, direct
// instruction) - same read-from-the-punch-record-itself convention as
// listSuspectedFromPunchRecords above, never a second parallel log. A
// borderline-but-genuine accept (faceTemplateService.verifyMatchBestOfN's
// own `borderline`, see BORDERLINE_MATCH_MARGIN) is NEVER rejected, but is
// surfaced here for HR the same way an SFace disagreement is - this is a
// DIFFERENT signal from sface_under_review (that one is a background
// SECOND embedding space disagreeing; this one is "the PRIMARY match
// itself was close to the line") - a punch can appear under either, both,
// or neither.
async function listFaceApiBorderlineFromPunchRecords(lim) {
  const punchService = require('./punchService');
  const all = await punchService.listRecords();
  const borderline = all.filter((r) => r && r.face && r.face.borderline === true);
  return borderline.slice(0, lim).map((r) => ({
    kind: 'faceapi_borderline',
    status: 'under_review',
    at: new Date(r.serverTs).toISOString(),
    after: { empCode: r.empCode, reason: 'faceapi_borderline', punchId: r.id, type: r.type, dist: r.face.dist != null ? r.face.dist : null }
  }));
}

// Face B - async SFace verify queue (2026-12, direct instruction). Reads
// punchService's own already-existing listRecords() the exact same way
// listSuspectedFromPunchRecords (shadow-mode) already does - never a
// second, parallel log of its own. "Under review" here NEVER means the
// punch was rejected/voided - only that the background SFace re-check
// disagreed with the original face-api accept, surfaced for HR to look at
// (the existing Owner-only voidPunch action stays the only way a punch
// itself is ever marked invalid).
async function listSfaceUnderReviewFromPunchRecords(lim) {
  const punchService = require('./punchService');
  const all = await punchService.listRecords();
  // Bug-fix (2026-12-15, direct instruction): once HR rejects a punch
  // (voidPunch), it must stop surfacing here as still-needing-review.
  const underReview = all.filter((r) => r && r.sface && r.sface.status === 'under_review' && !r.voided);
  return underReview.slice(0, lim).map((r) => ({
    kind: 'sface_under_review',
    status: 'under_review',
    at: new Date(r.serverTs).toISOString(),
    after: { empCode: r.empCode, reason: r.sface.reason || null, punchId: r.id, type: r.type, dist: r.sface.dist != null ? r.sface.dist : null }
  }));
}

// Console "N under review" red badge (direct instruction) - a plain live
// count, same scope as listSfaceUnderReviewFromPunchRecords above (no
// separate "cleared" state exists for an SFace flag any more than for the
// pre-existing spoof-suspected/device-blocked flags below - HR reviews via
// the Flagged Punches list itself, same as those).
async function countSfaceUnderReview() {
  const punchService = require('./punchService');
  const all = await punchService.listRecords();
  return all.filter((r) => r && r.sface && r.sface.status === 'under_review' && !r.voided).length;
}

// HR-facing "Flagged" list - merges independently-sourced feeds into one
// view HR reviews in one place: (1) a READ of the SAME rejection audit
// trail punchService.js's own logRejection() already writes every HARD
// rejection to (REJECTION_AUDIT_GROUP, genuine spoof signals only - a hard
// rejection never creates a punch record at all, so the audit trail is the
// only place it can ever be read from), (2) shadow-mode SUSPECTED punches,
// read directly off the real punch records themselves (see
// listSuspectedFromPunchRecords above - never the audit trail), (3)
// deviceBindingService's own blocked-login-attempt log (FINAL DEVICE RULE,
// 2026-12 - a login from an unrecognized/already-claimed device), and (4)
// Face B's own SFace "under review" punches (listSfaceUnderReviewFromPunchRecords
// above). No source here is a second, parallel log of its own - this
// function only reads and merges what each already writes/stores.
async function listFlaggedPunches(limit) {
  const lim = limit || 200;
  // Lazy require (not a top-level one) - punchService.js already requires
  // THIS file at module-load time, so a top-level require here would be
  // circular; by the time this function actually RUNS both modules are
  // already fully loaded, so this is always safe.
  const punchService = require('./punchService');
  const [rejectionEntries, suspected, sfaceUnderReview, faceApiBorderline, deviceEntries, blockedRecords, lockedRecords] = await Promise.all([
    settingsAuditLog.listSettingsAudit(REJECTION_AUDIT_GROUP, lim),
    listSuspectedFromPunchRecords(lim),
    listSfaceUnderReviewFromPunchRecords(lim),
    listFaceApiBorderlineFromPunchRecords(lim),
    deviceBindingService.listBlockedLoginAttempts(lim),
    listCurrentlyBlocked(),
    punchService.listCurrentlyLocked()
  ]);
  const spoof = rejectionEntries.filter((e) => e && e.after && isSpoofReason(e.after.reason)).map((e) => Object.assign({ kind: 'spoof' }, e));
  const device = deviceEntries.map((e) => Object.assign({ kind: 'device' }, e));
  const historical = spoof.concat(suspected).concat(sfaceUnderReview).concat(faceApiBorderline).concat(device).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, lim);
  // Every currently-blocked/currently-cooldown-locked employee is ALWAYS
  // included, never subject to the historical-log cap above - a block or
  // an active cooldown is a durable/live state, not a log entry that
  // should be able to rotate out of view ("current record theke sorasori
  // dekhabe").
  const blocked = blockedRecords.map((b) => ({ kind: 'blocked', at: new Date(b.blockedAt).toISOString(), action: 'currently-blocked', after: b }));
  const cooldown = lockedRecords.map((l) => ({
    kind: 'cooldown',
    at: new Date(l.until - punchService.FACE_LOCK_MS).toISOString(),
    action: 'currently-in-cooldown',
    after: { empCode: l.empCode, reason: 'Too many failed face checks', lockRemainingMs: l.remainingMs }
  }));
  return blocked.concat(cooldown).concat(historical).sort((a, b) => new Date(b.at) - new Date(a.at));
}

// "Clear" - HR has reviewed a flagged entry and dismissed it as fine
// (a false positive), WITHOUT blocking. The underlying rejection log
// itself is shared/append-only and never mutated in place - this just
// records the review decision in its own audit trail.
async function clearFlag(empCode, by) {
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'cleared', before: null, after: { empCode }, source: by || null });
  return { ok: true };
}

// Owner-only "void" (2026-12, direct instruction, live incident AR000356 -
// the 18:04:21 punch another person's face matched into). ap_punches is
// otherwise insert-only/append-only by design (no edit/delete route exists
// for any role) - this is a deliberate, explicit, reason-mandatory
// EXCEPTION to that, never a general edit: it only ever adds a
// voided/voidReason/voidedBy/voidedAt marker on top of the original record
// (every original field - score, dist, GPS, timestamps - stays exactly as
// it was), is audit-logged the same way every other owner action here is,
// and the route gate (see attendancePayrollRoutes.js) requires the real
// Owner specifically, stricter than every other punch-flag action above.
async function voidPunch(punchId, reason, by) {
  const cleanReason = reason && String(reason).trim();
  if (!cleanReason) return { ok: false, error: 'A reason is required to void a punch.' };
  const punchService = require('./punchService');
  const record = await punchService.getRecord(punchId);
  if (!record) return { ok: false, error: 'Punch record not found.' };
  if (record.voided) return { ok: false, error: 'This punch is already voided.' };
  const before = Object.assign({}, record);
  const after = Object.assign({}, record, {
    voided: true, voidReason: cleanReason, voidedBy: by || null, voidedAt: Date.now()
  });
  await punchService.saveRecord(after);
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'punch-voided', before, after, source: by || null });
  return { ok: true, record: after };
}

module.exports = {
  isBlocked, getBlock, blockEmployee, unblockEmployee, recordSpoofRejection,
  listFlaggedPunches, listCurrentlyBlocked, clearFlag, isSpoofReason, isSuspectedSpoofReason, spoofBlockThreshold,
  voidPunch, countSfaceUnderReview, listSfaceUnderReviewFromPunchRecords
};
