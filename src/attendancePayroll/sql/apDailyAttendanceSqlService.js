// Attendance & Payroll - ap_daily_attendance / test_ap_daily_attendance
// SQL-backed service (2026-12, MySQL-source-of-truth round).
//
// Unlike every other per-domain SQL service in this folder (ap_punches,
// ap_leave_requests, ap_outdoor_requests, ap_audit, ap_holidays - all
// INSERT-ONLY), this table is a DERIVED CACHE of attendanceEngine.evalDay's
// own output, recomputed on punch/approval/rule-version change and
// nightly - so it is UPSERT, not insert-only, by design. The attendance
// ENGINE remains the one and only source of attendance-rule logic (direct
// instruction, 2026-12); this module never recomputes or re-derives
// anything, it only persists whatever evalDay already decided, in a
// Workbench-readable shape (TIME columns, not raw minute-of-day ints).
//
// NOT wired into any recompute/orchestration path yet - only reachable
// today via scripts/check-attendance-payroll-sql-daily-attendance.js,
// same "built, tested, not yet wired" stage as this round's other new
// per-domain modules before their own wiring phase.
const apSqlClient = require('./apSqlClient');

const TABLE = 'daily_attendance'; // -> apSqlClient.tableName('daily_attendance') = 'ap_daily_attendance' or 'test_ap_daily_attendance'

// evalDay's minute-of-day ints (0 = 00:00 of the shift date, can exceed
// 1440 for an overnight OUT) -> a real Workbench-readable TIME string.
// MySQL's TIME type itself supports beyond 24:00:00 (up to 838:59:59), so
// an overnight OUT like 1800 minutes renders as "30:00:00" - still a
// valid, directly-readable value, not wrapped back to "06:00:00".
function minToTime(min) {
  if (min == null) return null;
  const sign = min < 0 ? '-' : '';
  const abs = Math.abs(Math.round(min));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return sign + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':00';
}

// Reverses minToTime for the rare caller that wants the minute-of-day int
// back (e.g. a future report reusing evalDay-shaped comparisons). Not
// used by this module's own functions below - offered for parity.
function timeToMin(value) {
  if (value == null) return null;
  const s = String(value);
  const neg = s.startsWith('-');
  const [h, m] = (neg ? s.slice(1) : s).split(':').map(Number);
  const total = h * 60 + (m || 0);
  return neg ? -total : total;
}

function rowToRecord(row) {
  if (!row) return null;
  return {
    empCode: row.emp_code,
    date: row.date instanceof Date
      ? row.date.getFullYear() + '-' + String(row.date.getMonth() + 1).padStart(2, '0') + '-' + String(row.date.getDate()).padStart(2, '0')
      : String(row.date).slice(0, 10),
    shiftCode: row.shift_code || null,
    firstIn: row.first_in == null ? null : String(row.first_in),
    lastOut: row.last_out == null ? null : String(row.last_out),
    requiredOut: row.required_out == null ? null : String(row.required_out),
    workedHours: row.worked_hours == null ? null : Number(row.worked_hours),
    status: row.status,
    late: Boolean(row.late),
    grace: Boolean(row.grace),
    halfDay: Boolean(row.half_day),
    lateMin: row.late_min == null ? null : Number(row.late_min),
    otHours: row.ot_hours == null ? null : Number(row.ot_hours),
    compOffDays: row.comp_off_days == null ? null : Number(row.comp_off_days),
    compOffWhy: row.comp_off_why || null,
    leaveType: row.leave_type || null,
    site: row.site || null,
    ruleVersionId: row.rule_version_id || null,
    computedAt: row.computed_at instanceof Date ? row.computed_at.getTime() : new Date(row.computed_at).getTime(),
    checkSource: row.check_source || null
  };
}

// Builds the exact row this table stores from an evalDay() result object
// (the `r` this function's own module - attendanceEngine.js - returns)
// plus the two identifying keys evalDay itself doesn't carry (empCode,
// the shift-date string). Exported so a caller (the future recompute
// orchestration module) can see precisely which evalDay fields map to
// which column, without duplicating the mapping itself.
function fromEvalDayResult(empCode, ds, r) {
  return {
    empCode, date: ds,
    shiftCode: r.shiftCode || null,
    firstInMin: r.inM != null ? r.inM : null,
    lastOutMin: r.outM != null ? r.outM : null,
    requiredOutMin: r.reqOut != null ? r.reqOut : null,
    workedHours: r.work != null ? r.work : null,
    status: r.status,
    late: Boolean(r.late),
    grace: Boolean(r.grace),
    halfDay: r.status === 'HD',
    lateMin: r.lateMin || null,
    otHours: r.ot || null,
    compOffDays: r.co || null,
    compOffWhy: r.coWhy || null,
    leaveType: r.lt || null,
    site: r.site || null,
    ruleVersionId: r.ruleVersionId || null
  };
}

// UPSERT (not insert-only) - re-running this for the same (empCode, date)
// on a recompute overwrites the prior cached row entirely, which is the
// correct behavior for a derived cache (never a second source of truth).
async function upsertRecord(record, checkSource) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query(
    'INSERT INTO ' + table + ' (emp_code, `date`, shift_code, first_in, last_out, required_out, worked_hours, status, ' +
    'late, grace, half_day, late_min, ot_hours, comp_off_days, comp_off_why, leave_type, site, rule_version_id, computed_at, check_source) VALUES ' +
    '(:empCode, :date, :shiftCode, :firstIn, :lastOut, :requiredOut, :workedHours, :status, :late, :grace, :halfDay, :lateMin, ' +
    ':otHours, :compOffDays, :compOffWhy, :leaveType, :site, :ruleVersionId, :computedAt, :checkSource) ' +
    'ON DUPLICATE KEY UPDATE shift_code=VALUES(shift_code), first_in=VALUES(first_in), last_out=VALUES(last_out), ' +
    'required_out=VALUES(required_out), worked_hours=VALUES(worked_hours), status=VALUES(status), late=VALUES(late), ' +
    'grace=VALUES(grace), half_day=VALUES(half_day), late_min=VALUES(late_min), ot_hours=VALUES(ot_hours), ' +
    'comp_off_days=VALUES(comp_off_days), comp_off_why=VALUES(comp_off_why), leave_type=VALUES(leave_type), ' +
    'site=VALUES(site), rule_version_id=VALUES(rule_version_id), computed_at=VALUES(computed_at), check_source=VALUES(check_source)',
    {
      empCode: record.empCode, date: record.date,
      shiftCode: record.shiftCode || null,
      firstIn: minToTime(record.firstInMin), lastOut: minToTime(record.lastOutMin), requiredOut: minToTime(record.requiredOutMin),
      workedHours: record.workedHours != null ? record.workedHours : null,
      status: record.status,
      late: record.late ? 1 : 0, grace: record.grace ? 1 : 0, halfDay: record.halfDay ? 1 : 0,
      lateMin: record.lateMin != null ? record.lateMin : null,
      otHours: record.otHours != null ? record.otHours : null,
      compOffDays: record.compOffDays != null ? record.compOffDays : null,
      compOffWhy: record.compOffWhy || null,
      leaveType: record.leaveType || null,
      site: record.site || null,
      ruleVersionId: record.ruleVersionId || null,
      computedAt: new Date(),
      checkSource: checkSource || null
    }
  );
  return record;
}

async function getRecord(empCode, date) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND `date` = :date', { empCode, date });
  return rows.length ? rowToRecord(rows[0]) : null;
}

// Inclusive date range, one employee - the shape a calendar/Attendance
// Card screen would want.
async function listForEmployeeInRange(empCode, from, to) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND `date` BETWEEN :from AND :to ORDER BY `date` ASC',
    { empCode, from, to }
  );
  return rows.map(rowToRecord);
}

// Inclusive date range, every employee - the shape a company-wide report
// (v_daily_attendance's own base table) would want.
async function listInRange(from, to) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE `date` BETWEEN :from AND :to ORDER BY `date` ASC, emp_code ASC', { from, to });
  return rows.map(rowToRecord);
}

async function deleteRecord(empCode, date) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query('DELETE FROM ' + table + ' WHERE emp_code = :empCode AND `date` = :date', { empCode, date });
}

module.exports = {
  minToTime, timeToMin, fromEvalDayResult,
  upsertRecord, getRecord, listForEmployeeInRange, listInRange, deleteRecord
};
