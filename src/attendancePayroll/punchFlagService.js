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

function getClient() {
  return apStore.getClient();
}
function isSpoofReason(reason) {
  return SPOOF_REASONS.has(reason);
}

async function getBlock(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(BLOCK_PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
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
  return record;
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

// HR-facing "Flagged" list - merges two independently-logged sources into
// one feed HR reviews in one place: (1) a READ of the SAME rejection audit
// trail punchService.js's own logRejection() already writes every
// rejection to (REJECTION_AUDIT_GROUP), filtered to genuine spoof signals
// only, and (2) deviceBindingService's own blocked-login-attempt log
// (FINAL DEVICE RULE, 2026-12 - a login from an unrecognized/already-claimed
// device). Neither source is a second, parallel log of its own - this
// function only reads and merges what each already writes.
async function listFlaggedPunches(limit) {
  const lim = limit || 200;
  const [rejectionEntries, deviceEntries] = await Promise.all([
    settingsAuditLog.listSettingsAudit(REJECTION_AUDIT_GROUP, lim),
    deviceBindingService.listBlockedLoginAttempts(lim)
  ]);
  const spoof = rejectionEntries.filter((e) => e && e.after && isSpoofReason(e.after.reason)).map((e) => Object.assign({ kind: 'spoof' }, e));
  const device = deviceEntries.map((e) => Object.assign({ kind: 'device' }, e));
  return spoof.concat(device).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, lim);
}

// "Clear" - HR has reviewed a flagged entry and dismissed it as fine
// (a false positive), WITHOUT blocking. The underlying rejection log
// itself is shared/append-only and never mutated in place - this just
// records the review decision in its own audit trail.
async function clearFlag(empCode, by) {
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, { action: 'cleared', before: null, after: { empCode }, source: by || null });
  return { ok: true };
}

module.exports = {
  isBlocked, getBlock, blockEmployee, unblockEmployee, recordSpoofRejection,
  listFlaggedPunches, clearFlag, isSpoofReason, spoofBlockThreshold
};
