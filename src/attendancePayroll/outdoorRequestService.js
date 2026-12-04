// Attendance & Payroll (WI) - Phase 4: ap_outdoor_requests (handover §5/
// §10). An employee's own request for outdoor-duty punch access;
// approving one calls outdoorAccessService.grantAccess with the
// approved (possibly narrowed/different, with a remark) date range -
// HR can also grant access directly without a prior request (that path
// is outdoorAccessService.grantAccess called on its own).
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');
const outdoorAccessService = require('./outdoorAccessService');

const PREFIX = 'ap-outdoor-request:';
const IDS_KEY = 'ap-outdoor-request-ids';
const AUDIT_GROUP = 'attendance-payroll-outdoor-requests';

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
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
      .sort((a, b) => b.reqOn - a.reqOn);
  } catch (err) { return []; }
}

async function createRequest({ empCode, from, to, duty, place, reason, by }) {
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  const record = {
    id: newId(), empCode, empName: emp.name, from, to, duty: duty || '', place: place || '', reason: reason || '',
    status: 'Pending', reqOn: Date.now(), apFrom: null, apTo: null, by: null, on: null, remark: null, odaId: null
  };
  await saveRecord(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'requested', before: null, after: record, source: by || empCode });
  return { ok: true, record };
}

// decision: 'Approved' | 'Rejected'. On Approved, `approvedFrom`/
// `approvedTo` (defaulting to the request's own range) may narrow or
// differ, with `remark` explaining why (handover - "Edit: approve a
// narrower or different range, with a remark").
async function decideRequest(id, decision, { approvedFrom, approvedTo, remark, by } = {}) {
  if (decision !== 'Approved' && decision !== 'Rejected') return { ok: false, error: 'Invalid decision.' };
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'That request has already been decided.' };
  const apFrom = approvedFrom || record.from;
  const apTo = approvedTo || record.to;
  let odaId = null;
  if (decision === 'Approved') {
    const grant = await outdoorAccessService.grantAccess({ empCode: record.empCode, from: apFrom, to: apTo, duty: record.duty, place: record.place, ref: remark || '', by, requestId: record.id });
    if (!grant.ok) return grant;
    odaId = grant.record.id;
  }
  const updated = Object.assign({}, record, { status: decision, apFrom, apTo, by: by || null, on: Date.now(), remark: remark || null, odaId });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'decided', before: record, after: updated, source: by || null });
  return { ok: true, record: updated };
}

module.exports = { PREFIX, IDS_KEY, listRecords, getRecord, createRequest, decideRequest };
