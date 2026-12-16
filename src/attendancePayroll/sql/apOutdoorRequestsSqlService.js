// Attendance & Payroll - ap_outdoor_requests / test_ap_outdoor_requests
// SQL-backed service (2026-12, SQL driver/migration round, normalized-
// stores pass).
//
// Mirrors outdoorRequestService.js's own public surface - same function
// names/argument/return shapes ({ok,error}/{ok,record}) - per
// docs/attendance-payroll/sql/004_normalized_stores_DESIGN_ONLY.md
// section 3, "the simplest of the 3 request-flow stores (no balance/cap
// math at all)". `createRequest`/`decideRequest` map directly onto the
// already-existing `ap_outdoor_requests` columns in 001_schema.sql - no
// schema change was needed for this store (confirmed by comparing every
// field outdoorRequestService.js's own record literal sets against
// SHOW COLUMNS on the real test_ap_outdoor_requests table).
//
// outdoorAccessService.js's own `ap_outdoor_access` grant/revoke table is
// OUT OF SCOPE here, same as the design doc's own note - this module
// never calls it; `decideRequest`'s `odaId`/approved range fields are
// accepted as plain inputs (the caller - eventually outdoorRequestService
// itself - is responsible for actually granting access via
// outdoorAccessService, exactly as outdoorRequestService.decideRequest
// does today).
//
// Audit logging (settingsAuditLog.logSettingsAudit, group
// 'attendance-payroll-outdoor-requests') is intentionally NOT called
// from this module - that would mean writing to the real production
// Upstash Redis from inside a test-only SQL service, which this round's
// isolation rules (test_ap_* / MySQL only) do not permit verifying
// safely. Once this module is actually wired into
// outdoorRequestService.js (a later, separate, explicitly-approved
// step), that cutover is exactly where the existing
// settingsAuditLog.logSettingsAudit call already in
// outdoorRequestService.js keeps running unchanged around this module's
// create/decide calls.
//
// NOT wired into outdoorRequestService.js or any route yet - only
// reachable today via
// scripts/check-attendance-payroll-sql-outdoor-requests.js.
const apSqlClient = require('./apSqlClient');

const TABLE = 'outdoor_requests'; // -> 'ap_outdoor_requests' or 'test_ap_outdoor_requests'

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function toMs(v) {
  if (v == null) return null;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}
function dateColumnToYmd(value) {
  if (value == null) return null;
  if (value instanceof Date) {
    return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  }
  return String(value).slice(0, 10);
}

function rowToRecord(row) {
  if (!row) return null;
  return {
    id: row.id, empCode: row.emp_code, empName: row.emp_name || null,
    from: dateColumnToYmd(row.from), to: dateColumnToYmd(row.to),
    duty: row.duty || '', place: row.place || '', reason: row.reason || '',
    status: row.status, reqOn: toMs(row.req_on),
    apFrom: dateColumnToYmd(row.approved_from), apTo: dateColumnToYmd(row.approved_to),
    by: row.decided_by || null, on: toMs(row.decided_on),
    remark: row.remark || null, odaId: row.oda_id || null,
    checkSource: row.check_source || null
  };
}

async function getRecord(id) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE id = :id', { id });
  return rows.length ? rowToRecord(rows[0]) : null;
}

async function listRecords({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 5000, 20000));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY req_on DESC LIMIT ' + n);
  return rows.map(rowToRecord);
}

async function listForEmployee(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode ORDER BY req_on DESC', { empCode });
  return rows.map(rowToRecord);
}

// Mirrors outdoorRequestService.createRequest - note the real service
// also validates empCode against employeeService.getEmployeeData() and
// rejects an unknown code before ever constructing a record; this SQL
// module takes `empName` as a plain input instead (it has no access to -
// and must never duplicate - the real Employee Data lookup, same
// "ap_*Service never duplicates Employee Data" convention 001_schema.sql
// itself documents) - that lookup/validation stays the CALLER's
// responsibility, exactly as it will once this is wired into the real
// outdoorRequestService.js.
// idOverride (2026-12, write-path wiring round) - lets a caller mirroring
// an already-created real KV record (outdoorRequestService.createRequest)
// pass the SAME id instead of a second, unrelated one, so a later
// decideRequest(id, ...) call (which UPDATEs by id, not an upsert) finds
// the right row. Purely additive, backward-compatible parameter - the
// standalone-suite callers below never pass it and keep generating their
// own id exactly as before.
async function createRequest({ empCode, empName, from, to, duty, place, reason, idOverride }, checkSource) {
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const record = {
    id: idOverride || newId(), empCode, empName: empName || null, from, to,
    duty: duty || '', place: place || '', reason: reason || '',
    status: 'Pending', reqOn: Date.now(), apFrom: null, apTo: null, by: null, on: null, remark: null, odaId: null
  };
  await pool.query(
    'INSERT INTO ' + table + ' (id, emp_code, emp_name, `from`, `to`, duty, place, reason, status, req_on, check_source) ' +
    'VALUES (:id, :empCode, :empName, :from, :to, :duty, :place, :reason, :status, :reqOn, :checkSource)',
    {
      id: record.id, empCode: record.empCode, empName: record.empName,
      from: record.from, to: record.to, duty: record.duty, place: record.place, reason: record.reason,
      status: record.status, reqOn: new Date(record.reqOn), checkSource: checkSource || null
    }
  );
  return { ok: true, record };
}

// Mirrors outdoorRequestService.decideRequest - note `odaId` is accepted
// as a plain input here (the real outdoorAccessService.grantAccess call
// is out of scope, see this file's own top comment) rather than computed.
async function decideRequest(id, decision, { approvedFrom, approvedTo, remark, by, odaId } = {}) {
  if (decision !== 'Approved' && decision !== 'Rejected') return { ok: false, error: 'Invalid decision.' };
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'That request has already been decided.' };
  const apFrom = approvedFrom || record.from;
  const apTo = approvedTo || record.to;
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const decidedOn = Date.now();
  await pool.query(
    'UPDATE ' + table + ' SET status = :status, approved_from = :apFrom, approved_to = :apTo, decided_by = :by, ' +
    'decided_on = :decidedOn, remark = :remark, oda_id = :odaId WHERE id = :id',
    {
      status: decision, apFrom: decision === 'Approved' ? apFrom : null, apTo: decision === 'Approved' ? apTo : null,
      by: by || null, decidedOn: new Date(decidedOn), remark: remark || null,
      odaId: decision === 'Approved' ? (odaId || null) : null, id
    }
  );
  return { ok: true, record: await getRecord(id) };
}

module.exports = { getRecord, listRecords, listForEmployee, createRequest, decideRequest };
