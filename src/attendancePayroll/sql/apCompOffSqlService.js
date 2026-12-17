// Attendance & Payroll - ap_comp_off / test_ap_comp_off SQL-backed
// service (2026-12, MySQL source-of-truth round, A7 item 1).
//
// This is NOT a mirror of coLedgerService.js's own live-recomputed
// buildLedger() surface (that function stays exactly as it is - the
// engine-driven, 90-day-lookback FIFO ledger computation is untouched,
// out of this module's scope, and remains the only surface the real app
// reads from). This instead persists the pilot's own comp-off-APPROVAL
// design as real, human-readable rows, per direct instruction:
//   - A credit is GENERATED (one row per emp_code + earned date) as
//     'Pending' by the nightly sweep in
//     apCompOffNightlyGenerateService.js (reads the previous day's
//     evalDay `co`/`coWhy` fields for every active employee) - wired
//     into coLedgerService.decideCoCredit too, as an idempotent
//     generate-then-decide safety net for a same-day decision made
//     before that night's sweep has run.
//   - HOD/HR then DECIDE it (coLedgerService.decideCoCredit, wired
//     2026-12 - ROADMAP C22+C24): Approved carries a 30-day validity
//     window FROM THE GENERATION DATE (fixed, the pilot's own
//     simplified rule - see 001_schema.sql's own section 21 comment for
//     why this deliberately does not consult ruleVersionEngine's
//     per-policy coValid month/cycle/custom-days variants); Rejected
//     credits nothing, ever (no usable days - a rejected row simply
//     never counts toward any balance query).
// `auto` stays unused by that wiring (the live 4-day-no-decision
// auto-approve fallback it used to mirror was removed in Phase 4, see
// coLedgerService.resolveCoApproval's own comment) - the column itself
// stays in the schema (always 0 going forward) rather than a disruptive
// migration for a pilot-stage table. `co_wfh_request_id` mirrors a
// WFH-sourced credit's own link back to a leave request
// (ap_leave_requests.id); that case is auto-decided 'Approved' by the
// nightly sweep immediately after generation, never left Pending.
const apSqlClient = require('./apSqlClient');

const TABLE = 'comp_off'; // -> apSqlClient.tableName('comp_off') = 'ap_comp_off' or 'test_ap_comp_off'
const VALIDITY_DAYS = 30;
const STATUSES = ['Pending', 'Approved', 'Rejected'];

function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00');
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return out.getFullYear() + '-' + String(out.getMonth() + 1).padStart(2, '0') + '-' + String(out.getDate()).padStart(2, '0');
}
function dateColumnToYmd(value) {
  if (value == null) return null;
  if (value instanceof Date) {
    return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  }
  return String(value).slice(0, 10);
}
function toMs(v) {
  if (v == null) return null;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}

function rowToRecord(row) {
  if (!row) return null;
  return {
    empCode: row.emp_code,
    date: dateColumnToYmd(row.date),
    days: Number(row.days),
    why: row.why || null,
    generatedAt: toMs(row.generated_at),
    status: row.status,
    decidedBy: row.decided_by || null,
    decidedOn: dateColumnToYmd(row.decided_on),
    expiresAt: dateColumnToYmd(row.expires_at),
    auto: Boolean(row.auto),
    coWfhRequestId: row.co_wfh_request_id || null,
    checkSource: row.check_source || null
  };
}

// Idempotent generation - a nightly job re-running for the same
// (empCode, date) never clobbers an already-decided row: every VALUES()
// field is applied ONLY while the existing row is still 'Pending' (the
// `IF(status = 'Pending', VALUES(x), x)` pattern below), so a credit
// already Approved/Rejected keeps its decision untouched even if the
// generator is accidentally re-run for the same day. expires_at is fixed
// at generation time (VALIDITY_DAYS from the earned date), per the
// pilot's own simplified rule (see this file's own header comment).
async function generateCredit({ empCode, date, days, why, coWfhRequestId }, checkSource) {
  if (!empCode || !date) return { ok: false, error: 'empCode and date are required.' };
  if (!(Number(days) > 0)) return { ok: false, error: 'days must be a positive number.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const generatedAt = new Date();
  const expiresAt = addDays(date, VALIDITY_DAYS);
  await pool.query(
    'INSERT INTO ' + table + ' (emp_code, `date`, days, why, generated_at, status, expires_at, auto, co_wfh_request_id, check_source) ' +
    'VALUES (:empCode, :date, :days, :why, :generatedAt, \'Pending\', :expiresAt, 0, :coWfhRequestId, :checkSource) ' +
    'ON DUPLICATE KEY UPDATE ' +
    'days = IF(status = \'Pending\', VALUES(days), days), ' +
    'why = IF(status = \'Pending\', VALUES(why), why), ' +
    'expires_at = IF(status = \'Pending\', VALUES(expires_at), expires_at), ' +
    'co_wfh_request_id = IF(status = \'Pending\', VALUES(co_wfh_request_id), co_wfh_request_id)',
    {
      empCode, date, days: Number(days), why: why || null,
      generatedAt, expiresAt, coWfhRequestId: coWfhRequestId || null,
      checkSource: checkSource || null
    }
  );
  return { ok: true, record: await getCredit(empCode, date) };
}

// The one explicit HOD/HR action on a credit - mirrors
// coLedgerService.decideCoCredit's own "always overwrites, no
// already-decided lock" posture is DELIBERATELY NOT reused here: unlike
// that live, recomputed-every-time decision key, a persisted generated
// row is a real workflow step (generate -> decide), so re-deciding an
// already-Approved/Rejected row is refused, same convention as
// leaveRequestService.decideRequest's own "already been decided" guard.
async function decideCredit(empCode, date, decision, by) {
  if (!STATUSES.includes(decision) || decision === 'Pending') return { ok: false, error: 'Invalid decision.' };
  const existing = await getCredit(empCode, date);
  if (!existing) return { ok: false, error: 'No comp-off credit found for that employee/date.' };
  if (existing.status !== 'Pending') return { ok: false, error: 'That credit has already been decided.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const decidedOn = new Date();
  await pool.query(
    'UPDATE ' + table + ' SET status = :status, decided_by = :by, decided_on = :decidedOn WHERE emp_code = :empCode AND `date` = :date',
    { status: decision, by: by || null, decidedOn, empCode, date }
  );
  return { ok: true, record: await getCredit(empCode, date) };
}

async function getCredit(empCode, date) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND `date` = :date', { empCode, date });
  return rows.length ? rowToRecord(rows[0]) : null;
}

async function listForEmployee(empCode, { status, limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 2000, 20000));
  const params = { empCode };
  let sql = 'SELECT * FROM ' + table + ' WHERE emp_code = :empCode';
  if (status) { sql += ' AND status = :status'; params.status = status; }
  sql += ' ORDER BY `date` DESC LIMIT ' + n;
  const [rows] = await pool.query(sql, params);
  return rows.map(rowToRecord);
}

// HOD/HR approval-queue shape - every currently Pending credit, oldest
// generated first (same "oldest first" convention as a plain approval
// inbox elsewhere in this app).
async function listPending({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 2000, 20000));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE status = \'Pending\' ORDER BY generated_at ASC LIMIT ' + n);
  return rows.map(rowToRecord);
}

async function listInDateRange(from, to) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE `date` BETWEEN :from AND :to ORDER BY `date` ASC, emp_code ASC',
    { from, to }
  );
  return rows.map(rowToRecord);
}

module.exports = {
  VALIDITY_DAYS, STATUSES,
  generateCredit, decideCredit, getCredit, listForEmployee, listPending, listInDateRange
};
