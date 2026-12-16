// Attendance & Payroll - ap_leave_requests / ap_leave_request_trail
// (test_ap_* equivalents) SQL-backed service (2026-12, SQL driver/
// migration round, normalized-stores pass).
//
// Mirrors leaveRequestService.js's own public surface exactly (same
// function names/argument/return shapes) per
// docs/attendance-payroll/sql/004_normalized_stores_DESIGN_ONLY.md
// section 2 - this is the round's own flagged "genuinely hard part":
// workingDaysCount/offDaysCount/committedDaysExcluding/wfhMonthlyUsed/
// wfhCapFlagFor/availableBalanceFor are balance/cap math, not plain CRUD,
// and getting a date boundary or status set subtly wrong here means
// silently wrong leave-balance numbers. Built and verified for real
// against the real test_ap_leave_requests table (see this round's final
// report for the adversarial test results).
//
// SCOPE NOTE (read before assuming this reimplements everything):
// workingDaysCount/offDaysCount depend on ruleVersionEngine.shiftOf
// (the employee's own shift roster) and availableBalanceFor depends on
// coLedgerService/leaveService (Comp-off ledger / leave balances) - NONE
// of those are leave-REQUEST storage, they are separate stores this
// round's brief does not cover migrating. This module requires those
// EXISTING, unchanged services directly (never duplicates their logic -
// same "don't reinvent a second copy of the same business rule"
// convention this codebase already follows) so the exact same roster/
// balance rules apply regardless of which store backs the requests
// themselves. Only the 4 functions that actually read/write
// ap_leave_requests's own rows (committedDaysExcluding, wfhMonthlyUsed,
// isWfhApprovedToday, wfhApprovedRecordFor, approvedHalfLeaveFor, plus
// every CRUD function) are reimplemented here as real SQL.
//
// leaveRequestService.js itself is NOT one of this round's 5 forbidden
// shared files, but is still left completely untouched here, same
// isolation convention as every other store this round - this module is
// a new, parallel file, not wired into any route yet. Only reachable
// today via scripts/check-attendance-payroll-sql-leave-requests.js.
const apSqlClient = require('./apSqlClient');
const ruleVersionEngine = require('../ruleVersionEngine');
const payCycleService = require('../payCycleService');

const TABLE = 'leave_requests'; // -> 'ap_leave_requests' / 'test_ap_leave_requests'
const TRAIL_TABLE = 'leave_request_trail'; // -> 'ap_leave_request_trail' / 'test_ap_leave_request_trail'
const REQUEST_TYPES = ['PL', 'ML', 'BL', 'CO', 'WFH'];
const BALANCE_CHECKED_TYPES = ['PL', 'ML', 'BL', 'CO'];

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
function jsonColumnToValue(v) {
  if (v == null) return null;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch (err) { return v; } }
  return v;
}

async function trailFor(requestId) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TRAIL_TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE request_id = :requestId ORDER BY seq ASC', { requestId });
  return rows.map((r) => ({ s: r.step, at: toMs(r.at), by: r.by || null }));
}
// Batched trail fetch for list queries - avoids one extra query per row.
async function trailsForMany(requestIds) {
  if (!requestIds.length) return new Map();
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TRAIL_TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE request_id IN (' + requestIds.map(() => '?').join(',') + ') ORDER BY request_id ASC, seq ASC',
    requestIds
  );
  const map = new Map();
  rows.forEach((r) => {
    if (!map.has(r.request_id)) map.set(r.request_id, []);
    map.get(r.request_id).push({ s: r.step, at: toMs(r.at), by: r.by || null });
  });
  return map;
}
async function appendTrail(conn, requestId, step, at, by) {
  const table = apSqlClient.tableName(TRAIL_TABLE);
  const [[{ nextSeq }]] = await conn.query(
    'SELECT COALESCE(MAX(seq), 0) + 1 AS nextSeq FROM ' + table + ' WHERE request_id = ?',
    [requestId]
  );
  await conn.query(
    'INSERT INTO ' + table + ' (request_id, seq, step, `at`, `by`) VALUES (?, ?, ?, ?, ?)',
    [requestId, nextSeq, step, new Date(at), by || null]
  );
}

function rowToRecord(row, trail) {
  if (!row) return null;
  const rec = {
    id: row.id, empCode: row.emp_code, empName: row.emp_name || null,
    type: row.type, session: row.session, from: dateColumnToYmd(row.from), to: dateColumnToYmd(row.to),
    days: Number(row.days),
    reason: row.reason || '', workPlan: row.work_plan || '',
    status: row.status, trail: trail || [], appliedAt: toMs(row.applied_at),
    checkSource: row.check_source || null
  };
  if (row.wdays != null) rec.wdays = Number(row.wdays);
  if (row.odays != null) rec.odays = Number(row.odays);
  const capFlag = jsonColumnToValue(row.cap_flag);
  if (capFlag) rec.capFlag = capFlag;
  return rec;
}

async function getRecord(id) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE id = :id', { id });
  if (!rows.length) return null;
  const trail = await trailFor(id);
  return rowToRecord(rows[0], trail);
}

async function listRecords({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 5000, 20000));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY applied_at DESC LIMIT ' + n);
  const trails = await trailsForMany(rows.map((r) => r.id));
  return rows.map((r) => rowToRecord(r, trails.get(r.id) || []));
}

async function listForEmployee(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode ORDER BY applied_at DESC', { empCode });
  const trails = await trailsForMany(rows.map((r) => r.id));
  return rows.map((r) => rowToRecord(r, trails.get(r.id) || []));
}

// Real indexed query - WHERE emp_code = ? AND type = 'WFH' AND status =
// 'Approved' AND `from` <= ? AND `to` >= ? (inclusive boundary, exactly
// the Redis version's `r.from <= dateStr && dateStr <= r.to` test).
async function isWfhApprovedToday(empCode, dateStr) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT 1 FROM ' + table + ' WHERE emp_code = :empCode AND type = \'WFH\' AND status = \'Approved\' AND `from` <= :d AND `to` >= :d LIMIT 1',
    { empCode, d: dateStr }
  );
  return rows.length > 0;
}
async function wfhApprovedRecordFor(empCode, dateStr) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND type = \'WFH\' AND status = \'Approved\' AND `from` <= :d AND `to` >= :d LIMIT 1',
    { empCode, d: dateStr }
  );
  if (!rows.length) return null;
  return rowToRecord(rows[0], await trailFor(rows[0].id));
}
async function approvedHalfLeaveFor(empCode, dateStr) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND type <> \'WFH\' AND status = \'Approved\' AND session <> \'full\' AND `from` = :d AND `to` = :d LIMIT 1',
    { empCode, d: dateStr }
  );
  if (!rows.length) return null;
  return rowToRecord(rows[0], await trailFor(rows[0].id));
}

// Working/off days still delegate to ruleVersionEngine.shiftOf - see
// this file's own top SCOPE NOTE for why (the employee roster is a
// separate store, out of this round's scope). Logic ported byte-for-byte
// from leaveRequestService.js's own workingDaysCount/offDaysCount.
async function workingDaysCount(empCode, from, to) {
  let count = 0;
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    const ds = payCycleService.ymd(d);
    const shift = await ruleVersionEngine.shiftOf(empCode, ds);
    if (shift && !shift.off) count++;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return count;
}
async function offDaysCount(empCode, from, to) {
  let count = 0;
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    const ds = payCycleService.ymd(d);
    const shift = await ruleVersionEngine.shiftOf(empCode, ds);
    if (shift && shift.off) count++;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return count;
}

// THE genuinely hard query, done for real: committed days of `type` for
// `empCode`, status Approved/Pending, EXCLUDING `excludeId` (an
// edit-in-place re-check never double-counts the request being edited).
// Boundary note: `id != :excludeId` is correct (never excludes anything)
// when excludeId is null/undefined, since SQL's `<>` against NULL/a
// placeholder bound to null would actually be unknown/false for every
// row - handled explicitly below by only adding the clause when an
// excludeId is actually given, exactly as the Redis version's
// `r.id !== excludeId` is simply always true when excludeId is null.
async function committedDaysExcluding(empCode, type, excludeId) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const params = { empCode, type };
  let sql = 'SELECT COALESCE(SUM(days), 0) AS total FROM ' + table +
    ' WHERE emp_code = :empCode AND type = :type AND status IN (\'Approved\', \'Pending\')';
  if (excludeId) { sql += ' AND id <> :excludeId'; params.excludeId = excludeId; }
  const [[row]] = await pool.query(sql, params);
  return Number(row.total);
}

// WFH monthly cap usage - WORKING days only (COALESCE(wdays, days), same
// "never odays" rule as the Redis version's `r.wdays != null ? r.wdays :
// r.days`), for requests whose `from` falls in month `ym` ('YYYY-MM').
// Uses a half-open date range on `from` (>= first day of ym, < first day
// of the FOLLOWING month) rather than a string-prefix/DATE_FORMAT
// comparison, so the index on `from` can actually be used and there is
// no month-rollover edge case (e.g. ym='2026-12' needs an explicit
// 2027-01-01 upper bound, computed below, never a fragile string
// increment on "12").
function firstDayOfMonth(ym) {
  return ym + '-01';
}
function firstDayOfNextMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return nextY + '-' + String(nextM).padStart(2, '0') + '-01';
}
async function wfhMonthlyUsed(empCode, ym, excludeId) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const params = { empCode, from: firstDayOfMonth(ym), to: firstDayOfNextMonth(ym) };
  let sql = 'SELECT COALESCE(SUM(COALESCE(wdays, days)), 0) AS total FROM ' + table +
    ' WHERE emp_code = :empCode AND type = \'WFH\' AND status IN (\'Approved\', \'Pending\') AND `from` >= :from AND `from` < :to';
  if (excludeId) { sql += ' AND id <> :excludeId'; params.excludeId = excludeId; }
  const [[row]] = await pool.query(sql, params);
  return Number(row.total);
}

// Never rejects - a POLICY FLAG only, exact port of
// leaveRequestService.wfhCapFlagFor (policyService itself is unchanged,
// still Redis-backed - out of this round's scope, same SCOPE NOTE as
// above).
async function wfhCapFlagFor(empCode, from, wdays, excludeId) {
  if (!wdays) return null;
  const policyService = require('../policyService');
  const policy = await policyService.getPolicy();
  const cap = Number(policy.wfhMonthlyCap) || 0;
  const ym = from.slice(0, 7);
  const used = await wfhMonthlyUsed(empCode, ym, excludeId);
  const left = cap - used;
  if (wdays <= left) return null;
  return { cap, used, requestedWorkingDays: wdays, exceededBy: Math.round((wdays - left) * 100) / 100 };
}

// availableBalanceFor delegates to coLedgerService/leaveService (both
// out of this round's scope - see top SCOPE NOTE) for the raw balance,
// minus this module's own real SQL committedDaysExcluding.
async function availableBalanceFor(empCode, type, excludeId) {
  const committed = await committedDaysExcluding(empCode, type, excludeId);
  if (type === 'CO') {
    const coLedgerService = require('../coLedgerService');
    return (await coLedgerService.availableBalance(empCode)) - committed;
  }
  const leaveService = require('../leaveService');
  const balances = await leaveService.balancesFor(empCode);
  return (balances[type] || 0) - committed;
}

function anyDateInClosedCycle(from, to) {
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    if (payCycleService.isDateInClosedCycle(payCycleService.ymd(d))) return true;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return false;
}

// Dry-run - byte-for-byte port of leaveRequestService.previewRequest's
// own validation/day-count math, against this module's own SQL-backed
// committedDaysExcluding/wfhMonthlyUsed instead of the Redis version's
// in-memory filter. Writes nothing, ever.
async function previewRequest({ empCode, type, session, from, to }) {
  if (!REQUEST_TYPES.includes(type)) return { ok: false, error: 'Unknown leave type.' };
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const sess = session || 'full';
  if (sess !== 'full' && from !== to) return { ok: false, error: 'A half-day session is only valid for a single date.' };
  if (anyDateInClosedCycle(from, to)) return { ok: false, error: 'One or more of these dates are in a closed pay cycle and can no longer be applied for.' };
  const workingDays = await workingDaysCount(empCode, from, to);
  let wdays = null; let odays = null; let days;
  if (type === 'WFH') {
    if (sess === 'full') {
      wdays = workingDays;
      odays = await offDaysCount(empCode, from, to);
    } else {
      const isOff = workingDays === 0;
      wdays = isOff ? 0 : 0.5;
      odays = isOff ? 0.5 : 0;
    }
    days = wdays + odays;
    if (days <= 0) return { ok: false, error: 'No day falls in this date range.' };
  } else {
    days = sess === 'full' ? workingDays : 0.5;
    if (days <= 0) return { ok: false, error: 'No working day falls in this date range.' };
  }
  let available = null;
  if (BALANCE_CHECKED_TYPES.includes(type)) {
    available = await availableBalanceFor(empCode, type, null);
    if (days > available) {
      return { ok: false, error: type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + type + ' balance for this request.', days, workingDays, available };
    }
  }
  const capFlag = type === 'WFH' ? await wfhCapFlagFor(empCode, from, wdays, null) : null;
  return { ok: true, days, workingDays, available, wdays, odays, capFlag };
}

// Mirrors leaveRequestService.createRequest - note the real service also
// looks up `emp` via employeeService.getEmployeeData() and rejects an
// unknown empCode before ever constructing a record; this SQL module
// takes `empName` as a plain input instead (same "never duplicate
// Employee Data" reasoning as apOutdoorRequestsSqlService.createRequest)
// - that lookup stays the caller's responsibility.
// idOverride (2026-12, write-path wiring round) - when leaveRequestService.js
// mirrors an already-created real (KV-backed) request into this SQL table,
// the SQL row MUST carry the exact same id as the real record (decideRequest/
// cancelRequest/resubmitRequest below all look a row up BY id) - this
// module's own newId() would otherwise mint an unrelated id, silently
// orphaning the mirror. Omitted (undefined), this generates its own id
// exactly as before - a purely additive, backward-compatible parameter.
async function createRequest({ empCode, empName, type, session, from, to, reason, workPlan, by, idOverride }, checkSource) {
  if (!REQUEST_TYPES.includes(type)) return { ok: false, error: 'Unknown leave type.' };
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const sess = session || 'full';
  if (sess !== 'full' && from !== to) return { ok: false, error: 'A half-day session is only valid for a single date.' };
  if (anyDateInClosedCycle(from, to)) return { ok: false, error: 'One or more of these dates are in a closed pay cycle and can no longer be applied for.' };
  if (type === 'WFH' && !workPlan) return { ok: false, error: 'A work plan is required for WFH.' };

  const workingDays = await workingDaysCount(empCode, from, to);
  let wdays = null; let odays = null; let days;
  if (type === 'WFH') {
    if (sess === 'full') {
      wdays = workingDays;
      odays = await offDaysCount(empCode, from, to);
    } else {
      const isOff = workingDays === 0;
      wdays = isOff ? 0 : 0.5;
      odays = isOff ? 0.5 : 0;
    }
    days = wdays + odays;
    if (days <= 0) return { ok: false, error: 'No day falls in this date range.' };
  } else {
    days = sess === 'full' ? workingDays : 0.5;
    if (days <= 0) return { ok: false, error: 'No working day falls in this date range.' };
  }

  if (BALANCE_CHECKED_TYPES.includes(type)) {
    const available = await availableBalanceFor(empCode, type, null);
    if (days > available) {
      return { ok: false, error: type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + type + ' balance for this request.' };
    }
  }

  const capFlag = type === 'WFH' ? await wfhCapFlagFor(empCode, from, wdays, null) : null;
  const id = idOverride || newId();
  const appliedAt = Date.now();
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT INTO ' + table + ' (id, emp_code, emp_name, type, session, `from`, `to`, days, wdays, odays, cap_flag, reason, work_plan, status, applied_at, check_source) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, empCode, empName || null, type, sess, from, to, days,
        type === 'WFH' ? wdays : null, type === 'WFH' ? odays : null,
        capFlag ? JSON.stringify(capFlag) : null,
        reason || '', workPlan || '', 'Pending', new Date(appliedAt), checkSource || null]
    );
    await appendTrail(conn, id, 'Applied', appliedAt, by || empCode);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { ok: true, record: await getRecord(id) };
}

async function decideRequest(id, decision, by) {
  if (decision !== 'Approved' && decision !== 'Rejected' && decision !== 'Review') return { ok: false, error: 'Invalid decision.' };
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'That request has already been decided.' };
  if (anyDateInClosedCycle(record.from, record.to)) return { ok: false, error: 'This request\'s dates are now in a closed pay cycle and can no longer be decided.' };
  if (decision === 'Approved' && BALANCE_CHECKED_TYPES.includes(record.type)) {
    const available = await availableBalanceFor(record.empCode, record.type, record.id);
    if (record.days > available) {
      return { ok: false, error: record.type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + record.type + ' balance to approve this.' };
    }
  }
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const conn = await pool.getConnection();
  const at = Date.now();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE ' + table + ' SET status = ? WHERE id = ?', [decision, id]);
    await appendTrail(conn, id, decision, at, by || null);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { ok: true, record: await getRecord(id) };
}

async function cancelRequest(id, by) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'Only a Pending request can be cancelled.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const conn = await pool.getConnection();
  const at = Date.now();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE ' + table + ' SET status = \'Cancelled\' WHERE id = ?', [id]);
    await appendTrail(conn, id, 'Cancelled', at, by || null);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { ok: true, record: await getRecord(id) };
}

async function resubmitRequest(id, by) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Rejected' && record.status !== 'Review') return { ok: false, error: 'Only a Rejected or sent-back-for-review request can be resubmitted.' };
  if (anyDateInClosedCycle(record.from, record.to)) return { ok: false, error: 'This request\'s dates are now in a closed pay cycle and can no longer be resubmitted.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const conn = await pool.getConnection();
  const at = Date.now();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE ' + table + ' SET status = \'Pending\' WHERE id = ?', [id]);
    await appendTrail(conn, id, 'Resubmitted', at, by || null);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { ok: true, record: await getRecord(id) };
}

module.exports = {
  REQUEST_TYPES,
  listRecords, listForEmployee, getRecord, isWfhApprovedToday,
  wfhApprovedRecordFor, approvedHalfLeaveFor,
  workingDaysCount, offDaysCount, availableBalanceFor, createRequest, decideRequest, previewRequest,
  wfhMonthlyUsed, wfhCapFlagFor, cancelRequest, resubmitRequest,
  committedDaysExcluding
};
