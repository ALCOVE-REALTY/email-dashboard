// Attendance & Payroll (WI) - Part C: "AttendX Device" binding (your own
// direct instruction - "ONNO SAFEGUARD": one employee = one device,
// buddy-punching block). employeeAuthService.js already carries a
// `deviceId` through every login (OTP + HR one-time-code) and issues a
// device-bound session - but until now nothing ever COMPARED that
// deviceId against anything: any device could log in freely. This file
// is the actual binding: the FIRST device an employee ever logs in from
// is auto-bound (no HR step needed for day-one onboarding); every LATER
// login from a DIFFERENT device is held as a pending "device change
// request" - no session is issued for it - until Owner/Full access
// approves it (binding the new device AND revoking the old device's
// session via employeeAuthService.revokeEmployeeSessions, so the old,
// possibly-compromised device can't keep punching) or rejects it
// (binding stays exactly as it was, nothing changes for the old device).
//
// KNOWN EDGE CASE (flagged, not solved here): getDeviceId() in
// public/js/attendx.js falls back to a fresh id ('no-storage-' + Date.now())
// whenever localStorage is unavailable (e.g. private/incognito browsing)
// - on a device like that, EVERY login looks like a brand-new device,
// which would perpetually require HR approval. Acceptable for a company-
// mandated attendance app used from a normal phone browser/PWA; a real
// fix (e.g. a server-remembered fallback) is a follow-up, not blocking.
const apStore = require('./apStore');
const employeeService = require('./../employeeService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const BINDING_PREFIX = 'ap-device-binding:';
const REQUEST_PREFIX = 'ap-device-change-request:';
const REQUEST_IDS_KEY = 'ap-device-change-request-ids';
const AUDIT_GROUP = 'attendance-payroll-device-binding';

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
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

async function saveBinding(empCode, deviceId, by) {
  const redis = getClient();
  if (!redis) return null;
  const record = { empCode, deviceId, boundAt: Date.now(), by: by || null };
  await redis.set(BINDING_PREFIX + empCode, JSON.stringify(record));
  return record;
}

// Owner/Full-access-only action (enforced by the ROUTE, not here, same
// convention as every other service file in this feature) - clears the
// binding entirely so the NEXT login from any device auto-binds, and
// revokes every existing session so the old device can't keep punching
// on a stale token while waiting for the employee to log in fresh.
async function resetBinding(empCode, by) {
  const emp = await employeeService.getEmployeeData().then((d) => (d.employees || []).find((e) => e.employeeId === empCode)).catch(() => null);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  const redis = getClient();
  const before = await getBinding(empCode);
  if (redis) await redis.del(BINDING_PREFIX + empCode);
  const employeeAuthService = require('./employeeAuthService');
  await employeeAuthService.revokeEmployeeSessions(empCode, by);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'reset', before, after: null, source: by || null });
  return { ok: true };
}

async function saveRequest(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(REQUEST_PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(REQUEST_IDS_KEY, record.id);
  return record;
}
async function getRequest(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(REQUEST_PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function listChangeRequests({ status } = {}) {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(REQUEST_IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => REQUEST_PREFIX + id));
    const all = raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
    const filtered = status ? all.filter((r) => r.status === status) : all;
    return filtered.sort((a, b) => b.requestedAt - a.requestedAt);
  } catch (err) { return []; }
}

// The core login-time hook - called from attendxRoutes.js right after a
// successful OTP/one-time-code verify, BEFORE issueSession. Never issues
// or blocks a session itself - just reports what the caller should do.
async function checkDeviceAndMaybeBind(empCode, deviceId) {
  const normalizedDeviceId = String(deviceId || '').trim();
  if (!normalizedDeviceId) return { ok: true, bound: true }; // no deviceId sent at all - nothing to bind against, fail open (never block a login over a missing client-side value)
  const existing = await getBinding(empCode);
  if (!existing) {
    await saveBinding(empCode, normalizedDeviceId, 'auto-first-login');
    await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'first-bind', before: null, after: { empCode, deviceId: normalizedDeviceId }, source: 'auto' });
    return { ok: true, bound: true, firstBind: true };
  }
  if (existing.deviceId === normalizedDeviceId) return { ok: true, bound: true };

  // Different device - never silently re-bind. Reuse an already-pending
  // request for this EXACT new device (never spam a fresh request every
  // time the same new device retries login while still waiting).
  const pending = await listChangeRequests({ status: 'pending' });
  const already = pending.find((r) => r.empCode === empCode && r.newDeviceId === normalizedDeviceId);
  if (already) return { ok: false, changeRequested: true, requestId: already.id };

  const record = {
    id: newId(), empCode, oldDeviceId: existing.deviceId, newDeviceId: normalizedDeviceId,
    requestedAt: Date.now(), status: 'pending', decidedBy: null, decidedAt: null
  };
  await saveRequest(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'change-requested', before: existing, after: record, source: 'auto' });
  return { ok: false, changeRequested: true, requestId: record.id };
}

async function decideChangeRequest(requestId, decision, by) {
  const request = await getRequest(requestId);
  if (!request) return { ok: false, error: 'That device change request no longer exists.' };
  if (request.status !== 'pending') return { ok: false, error: 'That request has already been decided.' };
  if (decision !== 'approved' && decision !== 'rejected') return { ok: false, error: 'Unknown decision.' };

  const updated = Object.assign({}, request, { status: decision, decidedBy: by || null, decidedAt: Date.now() });
  await saveRequest(updated);

  if (decision === 'approved') {
    await saveBinding(request.empCode, request.newDeviceId, by || null);
    const employeeAuthService = require('./employeeAuthService');
    await employeeAuthService.revokeEmployeeSessions(request.empCode, by || null);
  }
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'change-decided', before: request, after: updated, source: by || null });
  return { ok: true, request: updated };
}

module.exports = {
  getBinding, saveBinding, resetBinding, checkDeviceAndMaybeBind,
  listChangeRequests, decideChangeRequest
};
