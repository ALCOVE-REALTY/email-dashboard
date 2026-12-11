// Attendance & Payroll - ap_audit / test_ap_audit SQL-backed audit store
// (2026-12, SQL driver/migration round, normalized-stores pass).
//
// WHAT THIS ACTUALLY REPLACES (read this before assuming it's a drop-in
// for settingsAuditLog.js as a whole - it is deliberately NOT that):
// every ap_*Service.js file in this app writes its own audit trail by
// calling the SHARED `src/aiAssistant/settingsAuditLog.js`
// (`logSettingsAudit(group, entry)` / `listSettingsAudit(group, limit)`)
// with a group name starting with 'attendance-payroll-'. That shared file
// is used by ~10 OTHER, non-AP owner-settings stores too (company
// details, letter settings, site/department aliases, reply templates...),
// always against the real production Upstash Redis - it is explicitly
// OUT OF SCOPE to move that whole shared file onto SQL (it would also
// move every non-AP store's audit log, which this round has no mandate
// or test coverage for).
//
// This module therefore mirrors settingsAuditLog.js's own
// logSettingsAudit/listSettingsAudit/listSettingsAuditGroups function
// signatures EXACTLY (so wiring an AP ap_*Service.js call site over to
// this module, once approved, is a pure require()-swap - identical
// "mirrors the real file's own public surface" convention
// apHolidaysSqlService.js already established), but is hard-scoped: it
// only ever accepts a group starting with 'attendance-payroll-' - a
// defensive guard (best-effort no-op + a console.error, never a thrown
// exception, matching the original's own "a write failure here must
// never block the real save/delete it's recording" posture) so this
// module can never accidentally become the SQL backing for a non-AP
// settings store, however it's wired up later.
//
// `ap_audit` (001_schema.sql's own table #19) is already designed to
// combine every AP group's entries in ONE table, with NO per-group cap
// (unlike settingsAuditLog's own AP_AUDIT_MAX=10000 Redis list) - full
// history is the whole point of moving this one to SQL, per
// docs/attendance-payroll/sql/004_normalized_stores_DESIGN_ONLY.md's own
// section 4.
//
// NOT wired into any ap_*Service.js or route yet - only reachable today
// via scripts/check-attendance-payroll-sql-audit.js.
const apSqlClient = require('./apSqlClient');

const TABLE = 'audit'; // -> apSqlClient.tableName('audit') = 'ap_audit' or 'test_ap_audit'
const AP_GROUP_PREFIX = 'attendance-payroll-';
const DEFAULT_LIST_LIMIT = 10000; // matches settingsAuditLog.js's own AP_AUDIT_MAX today - a caller that asks for "no limit" still gets a bounded, sane result, never a truly unbounded SELECT
const MAX_LIST_LIMIT = 50000; // hard ceiling regardless of what a caller passes - this table has no cap, so a careless huge `limit` argument must still never pull an unbounded result set over the wire

function isApGroup(group) {
  return typeof group === 'string' && group.startsWith(AP_GROUP_PREFIX);
}

// Same generic "which employee does this entry concern" heuristic
// auditTrailService.js's own entryEmpCode() already uses when reading
// FROM settingsAuditLog - duplicated here (not imported, to avoid a
// require() cycle risk and because it's a 4-line pure function) so a
// write-time emp_code is populated for indexed lookups
// (idx_audit_emp_code), without requiring every one of the ~18 AP
// call sites to pass an explicit empCode field that doesn't exist today.
function entryEmpCode(entry) {
  const b = entry && entry.before, a = entry && entry.after;
  return (a && (a.empCode || a.emp)) || (b && (b.empCode || b.emp)) || (entry && entry.empCode) || null;
}

// Any entry key beyond the 4 every real AP call site actually sends
// (action/before/after/source) is preserved as extra_json rather than
// silently dropped - future-proofing only; every current AP call site
// (confirmed by reading punchService.js/leaveRequestService.js/
// outdoorRequestService.js/etc.) sends exactly these 4, so extra_json is
// NULL for every row written by today's real callers.
const KNOWN_ENTRY_KEYS = new Set(['action', 'before', 'after', 'source', 'at', 'empCode']);
function extraFieldsOf(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const extra = {};
  let any = false;
  Object.keys(entry).forEach((k) => {
    if (!KNOWN_ENTRY_KEYS.has(k)) { extra[k] = entry[k]; any = true; }
  });
  return any ? extra : null;
}

function jsonColumnToValue(v) {
  if (v == null) return null;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch (err) { return v; } }
  return v; // mysql2 already decodes a JSON-typed column to a JS value for us in the normal case
}

function rowToEntry(row) {
  return {
    at: row.at instanceof Date ? row.at.toISOString() : new Date(row.at).toISOString(),
    group: row.group,
    action: row.action,
    source: row.source || null,
    empCode: row.emp_code || null,
    before: jsonColumnToValue(row.before_json),
    after: jsonColumnToValue(row.after_json),
    extra: jsonColumnToValue(row.extra_json),
    checkSource: row.check_source || null
  };
}

// Mirrors settingsAuditLog.logSettingsAudit(group, entry) - best-effort,
// NEVER throws (a write failure here must never block the real save/
// delete it's recording, same as the original). Silently (well, loudly
// to stderr, never to the caller) refuses any group that isn't a real AP
// group - this guard is what keeps this module from ever being usable as
// the SQL backing for a non-AP settings store by accident.
async function logSettingsAudit(group, entry, checkSource) {
  if (!isApGroup(group)) {
    console.error('apAuditSqlService.logSettingsAudit: refusing non-AP group "' + group + '" - this module only ever backs attendance-payroll-* groups. No row written.');
    return;
  }
  try {
    const pool = apSqlClient.getPool();
    const table = apSqlClient.tableName(TABLE);
    const e = entry || {};
    await pool.query(
      'INSERT INTO ' + table + ' (`at`, `group`, action, source, emp_code, before_json, after_json, extra_json, check_source) ' +
      'VALUES (NOW(3), :group, :action, :source, :empCode, :before, :after, :extra, :checkSource)',
      {
        group,
        action: e.action || null,
        source: e.source || null,
        empCode: entryEmpCode(e),
        before: e.before === undefined ? null : JSON.stringify(e.before),
        after: e.after === undefined ? null : JSON.stringify(e.after),
        extra: JSON.stringify(extraFieldsOf(e)),
        checkSource: checkSource || null
      }
    );
  } catch (err) {
    console.error('apAuditSqlService.logSettingsAudit failed (best-effort, not rethrown):', err && err.message);
  }
}

// Mirrors settingsAuditLog.listSettingsAudit(group, limit) - newest first,
// same as the Redis lrange(0, limit-1) version (lpush = newest at index 0).
async function listSettingsAudit(group, limit) {
  if (!isApGroup(group)) return [];
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT));
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE `group` = :group ORDER BY `at` DESC, id DESC LIMIT ' + n,
    { group }
  );
  return rows.map(rowToEntry);
}

// Mirrors settingsAuditLog.listSettingsAuditGroups() - every distinct
// group with at least one entry. Unlike the Redis version (which must
// SCAN every owner-settings key), this is always AP-only by construction
// (ap_audit never holds a non-AP row, by the write-time guard above), so
// no prefix filter is needed on read.
async function listSettingsAuditGroups() {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT DISTINCT `group` FROM ' + table + ' ORDER BY `group` ASC');
  return rows.map((r) => r.group);
}

module.exports = { AP_GROUP_PREFIX, isApGroup, logSettingsAudit, listSettingsAudit, listSettingsAuditGroups };
