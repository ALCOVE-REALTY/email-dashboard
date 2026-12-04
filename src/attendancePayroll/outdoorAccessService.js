// Attendance & Payroll (WI) - ap_outdoor_access (handover §5/§10). The
// Phase 3 read query (is there active outdoor access covering this
// employee today?) plus, from Phase 4, granting it - either directly or
// via outdoorRequestService's own approval, which calls grantAccess
// below. Access auto-expires purely by date comparison (from/to), no
// cron needed, same as the demo's own odaStatus.
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const PREFIX = 'ap-outdoor-access:';
const IDS_KEY = 'ap-outdoor-access-ids';
const AUDIT_GROUP = 'attendance-payroll-outdoor-access';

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
      .sort((a, b) => b.on - a.on);
  } catch (err) { return []; }
}

// The active (non-revoked, date-covering) grant for empCode on dateStr,
// or null - access auto-expires simply because `to` no longer covers
// today, with no action needed on the 00:00 boundary.
async function activeAccessToday(empCode, dateStr) {
  const all = await listRecords();
  return all.find((a) => a.empCode === empCode && !a.revoked && a.from <= dateStr && dateStr <= a.to) || null;
}

async function grantAccess({ empCode, from, to, duty, place, ref, by, requestId }) {
  if (!empCode || !from || !to || from > to) return { ok: false, error: 'Enter a valid employee and date range.' };
  const record = { id: newId(), empCode, from, to, duty: duty || '', place: place || '', ref: ref || '', by: by || null, on: Date.now(), revoked: null, requestId: requestId || null };
  await saveRecord(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'granted', before: null, after: record, source: by || null });
  return { ok: true, record };
}

async function revokeAccess(id, by) {
  const before = await getRecord(id);
  if (!before) return { ok: false, error: 'That access grant no longer exists.' };
  const updated = Object.assign({}, before, { revoked: { at: Date.now(), by: by || null } });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'revoked', before, after: updated, source: by || null });
  return { ok: true };
}

module.exports = { PREFIX, IDS_KEY, listRecords, activeAccessToday, grantAccess, revokeAccess };
