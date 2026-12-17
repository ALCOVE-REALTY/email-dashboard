// Attendance & Payroll (WI) - Part C: "AttendX Device" binding (your own
// direct instruction - "ONNO SAFEGUARD": one employee = one device,
// buddy-punching block). employeeAuthService.js already carries a
// `deviceId` through every login (OTP + HR one-time-code) and issues a
// device-bound session - but until now nothing ever COMPARED that
// deviceId against anything: any device could log in freely. This file
// is the actual binding: the FIRST device an employee ever logs in from
// is auto-bound (no HR step needed for day-one onboarding).
//
// FINAL DEVICE RULE (your own direct instruction, 2026-12, REPLACES the
// earlier "pending device-change-request + HR approve/reject" design):
// a login from any OTHER device is blocked outright - no request is ever
// created, no "request device change" action exists anywhere for the
// employee. The attempt is just flagged for HR review
// (listBlockedLoginAttempts, surfaced in the HR console's "Flagged"
// list). The device NEVER changes silently or automatically - the only
// way to let a new device in is HR proactively using the existing
// "Reset device" action (resetBinding, unchanged), which clears the
// binding AND revokes the old device's session right away, so the old
// phone's very next request is logged out. The device is also never
// shared the OTHER way - the same deviceId can't bind to a second
// employee either (deviceOwner reverse index below).
//
// KNOWN EDGE CASE (flagged, not solved here): getDeviceId() in
// public/js/attendx.js falls back to a fresh id ('no-storage-' + Date.now())
// whenever localStorage is unavailable (e.g. private/incognito browsing)
// - on a device like that, EVERY login looks like a brand-new device,
// which would perpetually be blocked. Acceptable for a company-mandated
// attendance app used from a normal phone browser/PWA; a real fix (e.g.
// a server-remembered fallback) is a follow-up, not blocking.
const apStore = require('./apStore');
const employeeService = require('./../employeeService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const BINDING_PREFIX = 'ap-device-binding:';
const DEVICE_OWNER_PREFIX = 'ap-device-owner:'; // deviceId -> empCode (reverse index, rule: one device = one employee too)
const AUDIT_GROUP = 'attendance-payroll-device-binding';
const BLOCKED_LOGIN_ACTIONS = new Set(['login-blocked-new-device', 'login-blocked-device-in-use']);

function getClient() {
  return apStore.getClient();
}

// Local-only test escape hatch (your own direct instruction, 2026-12) - lets
// ONE physical test device log in as several different employees without
// the one-device-one-employee rule blocking it, so a single phone/browser
// can be used to manually test multiple employee accounts. Gated on
// apStore.isLocalStoreEnabled() (never true in production - AP_LOCAL_STORE
// is never set there) AND an explicit second opt-in flag, so merely running
// locally never silently disables the real rule.
function sharedDeviceTestModeEnabled() {
  return apStore.isLocalStoreEnabled() && process.env.AP_ALLOW_SHARED_DEVICE_TEST === '1';
}

async function getBinding(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(BINDING_PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function getDeviceOwner(deviceId) {
  const redis = getClient();
  if (!redis) return null;
  try {
    return (await redis.get(DEVICE_OWNER_PREFIX + deviceId)) || null;
  } catch (err) { return null; }
}

// Device Management table's "Device (model/OS)" column (2026-12, direct
// instruction) - a small, honest, regex-based label, never a new npm
// dependency for this. Unrecognized/missing user-agent strings fall back
// to the raw string (truncated) rather than a guessed label.
function deviceLabelFromUserAgent(ua) {
  const s = String(ua || '').trim();
  if (!s) return null;
  const android = s.match(/Android\s+([\d.]+)/i);
  if (android) {
    const model = s.match(/Android\s+[\d.]+;\s*([^)]+)\)/i);
    return `Android ${android[1]}${model ? ' - ' + model[1].split(';').pop().trim() : ''}`;
  }
  const ios = s.match(/(iPhone|iPad).*OS\s+([\d_]+)/i);
  if (ios) return `${ios[1]} iOS ${ios[2].replace(/_/g, '.')}`;
  const win = s.match(/Windows NT\s+([\d.]+)/i);
  if (win) return `Windows (NT ${win[1]})`;
  const mac = s.match(/Mac OS X\s+([\d_.]+)/i);
  if (mac) return `macOS ${mac[1].replace(/_/g, '.')}`;
  return s.length > 60 ? s.slice(0, 60) + '…' : s;
}

async function saveBinding(empCode, deviceId, by, userAgent) {
  const redis = getClient();
  if (!redis) return null;
  const now = Date.now();
  const record = { empCode, deviceId, boundAt: now, lastLoginAt: now, by: by || null, userAgent: userAgent || null };
  await redis.set(BINDING_PREFIX + empCode, JSON.stringify(record));
  await redis.set(DEVICE_OWNER_PREFIX + deviceId, empCode);
  return record;
}

// Refreshes lastLoginAt/userAgent on an ALREADY-bound, matching-device
// login (saveBinding above only ever runs on first-bind) - never touches
// boundAt/deviceId, so Bind-kokhon in the Device Management table still
// shows the real original bind time, not today's date on every login.
async function touchLastLogin(empCode, userAgent) {
  const redis = getClient();
  if (!redis) return null;
  const existing = await getBinding(empCode);
  if (!existing) return null;
  const record = { ...existing, lastLoginAt: Date.now(), userAgent: userAgent || existing.userAgent || null };
  await redis.set(BINDING_PREFIX + empCode, JSON.stringify(record));
  return record;
}

// Store-level compare-and-set (2026-12, direct instruction - replaces an
// earlier in-process promise-chain mutex here, which only serializes
// calls within ONE Node process and would NOT protect against two
// different server instances/processes racing the same claim; this one
// is correct regardless of how many instances are running, since the
// atomicity lives in the Redis store itself, not in this process's
// memory). SET ... NX only succeeds if the key doesn't already exist -
// when two concurrent first-logins from two different employees both
// try to claim the same brand-new deviceId, Redis itself guarantees
// only one SET NX call can ever win; the loser reads back the real
// winner below instead of ever having written anything.
async function claimDeviceOwner(deviceId, empCode) {
  const redis = getClient();
  if (!redis) return false;
  const result = await redis.set(DEVICE_OWNER_PREFIX + deviceId, empCode, { nx: true });
  return result === 'OK';
}

// Device Management spec's reason dropdown (2026-12, direct instruction) -
// the fixed, valid reason set; "Other" additionally needs its own note.
// Mandatory-ness is enforced by the ROUTE (same established convention
// as every other access-control check in this file), not here - reason/
// note stay OPTIONAL params on the function itself so every pre-existing
// caller/test (resetBinding(empCode, by) with no reason) keeps working
// unchanged.
const RESET_REASONS = ['Phone change', 'Phone lost', 'Phone repair', 'Other'];

// Owner/Full-access-only action (enforced by the ROUTE, not here, same
// convention as every other service file in this feature) - clears the
// binding entirely so the NEXT login from any device auto-binds, and
// revokes every existing session so the old device can't keep punching
// on a stale token while waiting for the employee to log in fresh.
async function resetBinding(empCode, by, reason, note) {
  const emp = await employeeService.getEmployeeData().then((d) => (d.employees || []).find((e) => e.employeeId === empCode)).catch(() => null);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  const redis = getClient();
  const before = await getBinding(empCode);
  if (redis) {
    await redis.del(BINDING_PREFIX + empCode);
    if (before && before.deviceId) await redis.del(DEVICE_OWNER_PREFIX + before.deviceId);
  }
  const employeeAuthService = require('./employeeAuthService');
  // 'device-reset' reason (LOGIN FLOW redesign, 2026-12) - lets the OLD
  // phone's next request show "This device has been signed out by HR."
  await employeeAuthService.revokeEmployeeSessions(empCode, by, 'device-reset');
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'reset', before, after: null, source: by || null, reason: reason || null, note: note || null });
  return { ok: true };
}

// Bulk reset (Device Management spec, 2026-12) - loops resetBinding ONE
// AT A TIME, per direct instruction ("prottek-ta alada audit entry, never
// one combined entry for the whole batch") - reuses the exact same
// single-reset function/audit call, never a second copy of that logic.
// A failure on one empCode (unknown code) never aborts the rest of the
// batch - every result is reported back individually.
async function bulkResetBinding(empCodes, by, reason, note) {
  const list = Array.isArray(empCodes) ? empCodes : [];
  const results = [];
  for (const empCode of list) {
    const r = await resetBinding(empCode, by, reason, note);
    results.push({ empCode, ok: r.ok, error: r.ok ? null : r.error });
  }
  return { ok: true, results };
}

// The core login-time hook - called from attendxRoutes.js right after a
// successful OTP/one-time-code verify, BEFORE issueSession. Never issues
// a session itself - just reports whether the caller may proceed.
//
// checkDeviceAndMaybeBind is a check-then-act sequence (read "is this
// device/employee already bound", decide, THEN bind) - two first-logins
// racing (two different employees both claiming the same brand-new
// deviceId) could otherwise both pass the "not yet claimed" check before
// either write lands, letting both bind and defeating the one-device-
// one-employee anti-buddy-punching rule entirely. Found live during the
// group-6 policy-race audit (2026-12). Fixed with a STORE-LEVEL atomic
// claim (claimDeviceOwner, SET...NX) rather than an in-process mutex -
// correct regardless of how many server instances/processes are
// running, not just within one (see ROADMAP.md's own note on the
// current single-container deployment vs. this guarantee - this fix
// does not depend on that confirmation at all).
async function checkDeviceAndMaybeBind(empCode, deviceId, userAgent) {
  const normalizedDeviceId = String(deviceId || '').trim();
  if (!normalizedDeviceId) return { ok: true, bound: true }; // no deviceId sent at all - nothing to bind against, fail open (never block a login over a missing client-side value)
  if (sharedDeviceTestModeEnabled()) {
    // Test mode: record this employee's own binding (so getBinding/Reset
    // still behave sensibly) but never block or enforce the reverse
    // device-owner index - this is the whole point of the flag.
    await saveBinding(empCode, normalizedDeviceId, 'shared-device-test', userAgent);
    return { ok: true, bound: true, sharedDeviceTest: true };
  }
  const existing = await getBinding(empCode);
  if (existing) {
    if (existing.deviceId === normalizedDeviceId) {
      // Same device as already bound - a genuine ongoing login, not a
      // first-bind. Device Management's own "Last login" column (2026-12)
      // needs this refreshed on every successful login, not just the
      // original bind.
      await touchLastLogin(empCode, userAgent);
      return { ok: true, bound: true };
    }
    // Different device than this employee's own bound one - blocked
    // outright, never silently re-bound and never turned into a
    // request. HR must proactively use "Reset device" once satisfied
    // this is genuine. Read-only against `existing` - no write race here.
    await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'login-blocked-new-device', before: existing, after: { empCode, deviceId: normalizedDeviceId }, source: 'auto' });
    return { ok: false, error: 'This account is logged in on another device. Kindly contact HR to reset your device.' };
  }

  // First-ever login for this employee: atomically claim the device-owner
  // reverse index before writing anything else. Only one concurrent
  // caller can ever win this claim for a given deviceId - Redis itself
  // guarantees it, not this process.
  const won = await claimDeviceOwner(normalizedDeviceId, empCode);
  if (won) {
    await saveBinding(empCode, normalizedDeviceId, 'auto-first-login', userAgent);
    await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'first-bind', before: null, after: { empCode, deviceId: normalizedDeviceId }, source: 'auto' });
    return { ok: true, bound: true, firstBind: true };
  }

  // Lost the claim - someone already holds this deviceId. Re-read who:
  // a genuinely concurrent duplicate call from THIS SAME empCode (e.g.
  // two tabs/retries) is harmless and still a successful first-bind;
  // any OTHER owner is the real buddy-punching case this rule exists
  // to stop.
  const ownerOfDevice = await getDeviceOwner(normalizedDeviceId);
  if (ownerOfDevice === empCode) {
    await saveBinding(empCode, normalizedDeviceId, 'auto-first-login', userAgent);
    return { ok: true, bound: true, firstBind: true };
  }
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'login-blocked-device-in-use', before: null, after: { empCode, deviceId: normalizedDeviceId, ownerOfDevice }, source: 'auto' });
  return { ok: false, error: 'This device is already linked to another employee’s account. Kindly contact HR.' };
}

// HR-facing "Flagged" list feed - every blocked login attempt (a new
// device, or a device already claimed by someone else), read-only, never
// mutated in place (the underlying audit trail is append-only).
async function listBlockedLoginAttempts(limit) {
  const entries = await settingsAuditLog.listSettingsAudit(AUDIT_GROUP, limit || 200);
  return entries.filter((e) => e && BLOCKED_LOGIN_ACTIONS.has(e.action) && e.after && e.after.empCode);
}

// Device Management spec's own wording ("another-device" /
// "device-claimed-by <emp code>") - the ONE place this derivation lives;
// listDeviceRows' recent-block lookup and the display feed below both
// call this rather than each re-deriving it their own way.
function reasonForBlockedEntry(entry) {
  return entry.action === 'login-blocked-device-in-use'
    ? `device-claimed-by ${(entry.after && entry.after.ownerOfDevice) || 'unknown'}`
    : 'another-device';
}

// Display-shaped feed for the Device Management "Blocked attempts" tab
// (2026-12) - listBlockedLoginAttempts itself stays a raw audit-entry
// list (listDeviceRows' own recent-block lookup still uses it as-is), this
// wraps it with the flat empCode/empName/reason fields the HR-facing table
// actually needs, so the UI never has to reach into `after`/derive the
// reason text itself.
async function listBlockedAttemptsForDisplay(limit) {
  const entries = await listBlockedLoginAttempts(limit);
  const data = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const nameByCode = new Map((data.employees || []).map((e) => [e.employeeId, e.name]));
  return entries.map((e) => ({
    at: e.at,
    empCode: e.after.empCode,
    empName: nameByCode.get(e.after.empCode) || null,
    reason: reasonForBlockedEntry(e)
  }));
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Device Management table's row source (2026-12, direct instruction) -
// one row per real ACTIVE employee (never a demo name - same
// e.status === 'ACTIVE' convention every other AP view already uses),
// enriched with this employee's own binding + whether they have a
// blocked login attempt in the last 7 days. Status priority: a recent
// blocked attempt is shown even for an otherwise-bound employee (most
// actionable fact for HR - someone just tried the wrong device), then
// Active (bound), then Not bound.
async function listDeviceRows() {
  const data = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const employees = (data.employees || []).filter((e) => e.status === 'ACTIVE');
  const blocked = await listBlockedLoginAttempts(500);
  const recentBlockedByEmp = new Map();
  const now = Date.now();
  for (const entry of blocked) {
    const empCode = entry.after && entry.after.empCode;
    if (!empCode) continue;
    const ts = entry.at ? new Date(entry.at).getTime() : 0;
    if (!ts || now - ts > SEVEN_DAYS_MS) continue;
    const reason = reasonForBlockedEntry(entry);
    const existingForEmp = recentBlockedByEmp.get(empCode);
    if (!existingForEmp || ts > existingForEmp.ts) {
      recentBlockedByEmp.set(empCode, { ts, reason });
    }
  }

  const rows = [];
  for (const emp of employees) {
    const binding = await getBinding(emp.employeeId);
    const recentBlock = recentBlockedByEmp.get(emp.employeeId);
    let status = 'Not bound';
    if (recentBlock) status = 'Blocked attempt';
    else if (binding) status = 'Active';
    rows.push({
      empCode: emp.employeeId,
      name: emp.name,
      department: emp.department,
      device: binding ? deviceLabelFromUserAgent(binding.userAgent) : null,
      boundAt: binding ? binding.boundAt : null,
      lastLoginAt: binding ? (binding.lastLoginAt || binding.boundAt) : null,
      status
    });
  }
  return rows;
}

module.exports = {
  getBinding, getDeviceOwner, saveBinding, resetBinding, bulkResetBinding, checkDeviceAndMaybeBind,
  listBlockedLoginAttempts, listBlockedAttemptsForDisplay, listDeviceRows, deviceLabelFromUserAgent, sharedDeviceTestModeEnabled,
  RESET_REASONS
};
