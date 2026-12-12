// Attendance & Payroll (WI) - ap_outdoor_access (handover §5/§10). The
// Phase 3 read query (is there active outdoor access covering this
// employee today?) plus, from Phase 4, granting it - either directly or
// via outdoorRequestService's own approval, which calls grantAccess
// below. Access auto-expires purely by date comparison (from/to), no
// cron needed, same as the demo's own odaStatus.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const PREFIX = 'ap-outdoor-access:';
const IDS_KEY = 'ap-outdoor-access-ids';
const AUDIT_GROUP = 'attendance-payroll-outdoor-access';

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

// Any non-revoked grant for this employee whose [from,to] window overlaps
// the given range - a general-purpose version of the demo's own client-side
// odaPrev()/odaGrant() overlap check (a.from<=t&&a.to>=f), re-derived here
// so bulkGrantAccess below can enforce it against the REAL current data,
// never a stale client-side ODA array.
async function hasOverlap(empCode, from, to) {
  const all = await listRecords();
  return all.some((a) => a.empCode === empCode && !a.revoked && a.from <= to && a.to >= from);
}

// Outdoor Access Bulk Assign (2026-12, direct instruction) - one shared
// from/to/duty/place/ref applied to every selected employee, each via the
// SAME grantAccess() above (so a single-employee grant and a bulk grant are
// never two different code paths) - an employee who already has an
// overlapping grant is skipped with its own clear error, never blocking
// the rest of the batch.
async function bulkGrantAccess({ empCodes, from, to, duty, place, ref, by }) {
  const results = [];
  for (const empCode of empCodes || []) {
    if (await hasOverlap(empCode, from, to)) {
      results.push({ empCode, ok: false, error: 'Overlaps an existing access grant for this employee.' });
      continue;
    }
    results.push(Object.assign({ empCode }, await grantAccess({ empCode, from, to, duty, place, ref, by })));
  }
  return results;
}

async function revokeAccess(id, by) {
  const before = await getRecord(id);
  if (!before) return { ok: false, error: 'That access grant no longer exists.' };
  const updated = Object.assign({}, before, { revoked: { at: Date.now(), by: by || null } });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'revoked', before, after: updated, source: by || null });
  return { ok: true };
}

module.exports = { PREFIX, IDS_KEY, listRecords, activeAccessToday, grantAccess, bulkGrantAccess, hasOverlap, revokeAccess };
