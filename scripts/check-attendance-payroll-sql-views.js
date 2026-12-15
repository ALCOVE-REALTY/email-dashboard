// Attendance & Payroll - MySQL source-of-truth round (A7 item 5): test
// suite for the 4 reporting VIEWS (docs/attendance-payroll/sql/
// 001_schema_test.sql's own test_v_daily_attendance / test_v_monthly_muster /
// test_v_leave_summary / test_v_audit_readable - plain-English twins of
// production's v_daily_attendance/v_monthly_muster/v_leave_summary/
// v_audit_readable). These are real `CREATE VIEW` statements, not app
// code - this suite seeds a small, deliberately simple fixture directly
// into the underlying normalized tables (never through a service's own
// business-rule layer, which would pull in unrelated dependencies like
// holiday calendars/shift assignments/leave-balance caps that have
// nothing to do with whether a VIEW's own row shape is correct) and
// asserts each view's row shape directly, matching exactly what HR would
// see running a plain `SELECT * FROM v_daily_attendance` (etc.) in
// Workbench/phpMyAdmin.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_*`/`test_v_*` tables/views -
// refuses outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1 (never
// AP_LOCAL_STORE - that flag is ambiently true in normal local dev and
// must never gate a real-SQL opt-in), same pairing apSqlClient.js's own
// isSqlTestModeEnabled()/resolveTablePrefix() guard requires,
// re-checked here independently (same convention as every other
// check-attendance-payroll-sql-*.js suite). SKIPS cleanly (exit 0) with
// no real AP_SQL_* credentials configured - never fabricates a result.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE and
// cleaned up by that exact tag at both the START (in case a previous run
// crashed mid-test) and the END of this run - never a TRUNCATE. The
// views themselves are never created/dropped here - they already exist
// as part of 001_schema_test.sql, applied once, same as every table.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
function describeError(err) {
  if (err && err.name === 'AggregateError' && Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => (e && (e.code || e.message)) || String(e)).join('; ');
  }
  return (err && (err.code ? err.code + ' - ' : '') + (err.message || String(err))) || 'unknown error';
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + describeError(err) + ')'); console.log('[FAIL]', label, '- threw:', describeError(err)); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const CHECK_SOURCE = 'agent-sql-views-tst'; // 19 chars, under VARCHAR(20)
const EMP_A = 'SQLCHKVIEW1';

async function main() {
  console.log('='.repeat(70));
  console.log('AP reporting views - test_v_daily_attendance/test_v_monthly_muster/test_v_leave_summary/test_v_audit_readable ONLY');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_"/"test_v_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_*/test_v_* connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real reporting-view integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }


  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against test_v_* views.');

  const pool = apSqlClient.getPool();
  const dailyAttTable = apSqlClient.tableName('daily_attendance');
  const punchesTable = apSqlClient.tableName('punches');
  const leaveTable = apSqlClient.tableName('leave_requests');
  const auditTable = apSqlClient.tableName('audit');

  async function cleanup() {
    await pool.query('DELETE FROM ' + dailyAttTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
    await pool.query('DELETE FROM ' + punchesTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
    await pool.query('DELETE FROM ' + leaveTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
    await pool.query('DELETE FROM ' + auditTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('Seed fixture - directly into the normalized tables (no service/business-rule layer)');
    console.log('-'.repeat(70));
    // 3 days in December for EMP_A: a Present day (with 2 punches), a
    // Half-day, and an Absent day - enough variety to exercise
    // v_monthly_muster's own per-status SUM() columns meaningfully.
    await pool.query(
      'INSERT INTO ' + dailyAttTable + ' (emp_code, `date`, shift_code, first_in, last_out, required_out, worked_hours, status, late, grace, half_day, late_min, ot_hours, comp_off_days, comp_off_why, leave_type, site, rule_version_id, computed_at, check_source) VALUES ' +
      '(:empCode, :d1, \'GEN\', \'09:05:00\', \'18:10:00\', \'18:00:00\', 8.5, \'P\', 1, 1, 0, 5, 0.5, NULL, NULL, NULL, \'HQ\', \'rv-view-test\', NOW(3), :cs), ' +
      '(:empCode, :d2, \'GEN\', \'09:00:00\', \'13:00:00\', \'18:00:00\', 4.0, \'HD\', 0, 0, 1, NULL, NULL, NULL, NULL, NULL, \'HQ\', \'rv-view-test\', NOW(3), :cs), ' +
      '(:empCode, :d3, \'GEN\', NULL, NULL, \'18:00:00\', NULL, \'A\', 0, 0, 0, NULL, NULL, NULL, NULL, NULL, \'HQ\', \'rv-view-test\', NOW(3), :cs)',
      { empCode: EMP_A, d1: '2026-12-01', d2: '2026-12-02', d3: '2026-12-03', cs: CHECK_SOURCE }
    );
    await pool.query(
      'INSERT INTO ' + punchesTable + ' (id, emp_code, type, server_ts, shift_date, lat, lng, mode, spoof_suspected, check_source) VALUES ' +
      '(:id1, :empCode, \'IN\', :ts1, :d1, 22.57, 88.36, \'geo\', 0, :cs), ' +
      '(:id2, :empCode, \'OUT\', :ts2, :d1, 22.57, 88.36, \'geo\', 0, :cs)',
      { id1: 'sqlchk-view-p1', id2: 'sqlchk-view-p2', empCode: EMP_A, ts1: '2026-12-01 09:05:00', ts2: '2026-12-01 18:10:00', d1: '2026-12-01', cs: CHECK_SOURCE }
    );
    await pool.query(
      'INSERT INTO ' + leaveTable + ' (id, emp_code, emp_name, type, session, `from`, `to`, days, applied_at, status, check_source) VALUES ' +
      '(:id1, :empCode, \'View Test Employee\', \'PL\', \'full\', \'2026-11-10\', \'2026-11-11\', 2, NOW(3), \'Approved\', :cs), ' +
      '(:id2, :empCode, \'View Test Employee\', \'PL\', \'full\', \'2026-11-20\', \'2026-11-20\', 1, NOW(3), \'Pending\', :cs), ' +
      '(:id3, :empCode, \'View Test Employee\', \'ML\', \'full\', \'2026-11-25\', \'2026-11-25\', 1, NOW(3), \'Rejected\', :cs)',
      { id1: 'sqlchk-view-l1', id2: 'sqlchk-view-l2', id3: 'sqlchk-view-l3', empCode: EMP_A, cs: CHECK_SOURCE }
    );
    await pool.query(
      'INSERT INTO ' + auditTable + ' (`at`, `group`, action, source, emp_code, before_json, after_json, extra_json, check_source) VALUES ' +
      '(NOW(3), \'attendance-payroll-leave\', \'decide\', \'hr@example.com\', :empCode, JSON_OBJECT(\'status\', \'Pending\'), JSON_OBJECT(\'status\', \'Approved\'), JSON_OBJECT(\'note\', \'view test\'), :cs)',
      { empCode: EMP_A, cs: CHECK_SOURCE }
    );

    console.log('-'.repeat(70));
    console.log('test_v_daily_attendance - plain join with a real punch_count');
    console.log('-'.repeat(70));
    await checkAsync('one row per (emp_code, date), punch_count reflects the real punches table', async () => {
      const [rows] = await pool.query('SELECT * FROM test_v_daily_attendance WHERE emp_code = :e ORDER BY `date` ASC', { e: EMP_A });
      if (rows.length !== 3) return false;
      const [p, hd, a] = rows;
      return p.status === 'P' && Number(p.punch_count) === 2 && p.shift_code === 'GEN' &&
        hd.status === 'HD' && Number(hd.punch_count) === 0 &&
        a.status === 'A' && Number(a.punch_count) === 0 &&
        p.worked_hours != null && p.late === 1 && p.grace === 1;
    });

    console.log('-'.repeat(70));
    console.log('test_v_monthly_muster - per-employee, per-month aggregate straight from daily_attendance');
    console.log('-'.repeat(70));
    await checkAsync('December 2026 row aggregates all 3 seeded days correctly', async () => {
      const [rows] = await pool.query(
        'SELECT * FROM test_v_monthly_muster WHERE emp_code = :e AND `year` = 2026 AND `month` = 12', { e: EMP_A }
      );
      if (rows.length !== 1) return false;
      const r = rows[0];
      return Number(r.days_recorded) === 3 && Number(r.present_days) === 1 && Number(r.half_days) === 1 &&
        Number(r.absent_days) === 1 && Number(r.late_count) === 1 && Number(r.grace_count) === 1 &&
        Number(r.total_worked_hours) === 12.5; // 8.5 (P) + 4.0 (HD), A has no worked_hours
    });

    console.log('-'.repeat(70));
    console.log('test_v_leave_summary - per employee, per type day totals by status');
    console.log('-'.repeat(70));
    await checkAsync('PL row sums Approved(2)+Pending(1), ML row isolates its own Rejected(1)', async () => {
      const [rows] = await pool.query('SELECT * FROM test_v_leave_summary WHERE emp_code = :e ORDER BY type ASC', { e: EMP_A });
      const pl = rows.find((r) => r.type === 'PL');
      const ml = rows.find((r) => r.type === 'ML');
      return pl && ml &&
        Number(pl.approved_days) === 2 && Number(pl.pending_days) === 1 && Number(pl.rejected_days) === 0 && Number(pl.request_count) === 2 &&
        Number(ml.approved_days) === 0 && Number(ml.rejected_days) === 1 && Number(ml.request_count) === 1;
    });

    console.log('-'.repeat(70));
    console.log('test_v_audit_readable - JSON_PRETTY columns are real, human-readable text, newest first');
    console.log('-'.repeat(70));
    await checkAsync('before/after/extra render as indented JSON text, not a raw single-line blob', async () => {
      const [rows] = await pool.query('SELECT * FROM test_v_audit_readable WHERE check_source = :cs', { cs: CHECK_SOURCE });
      if (rows.length !== 1) return false;
      const r = rows[0];
      return r.group === 'attendance-payroll-leave' && r.action === 'decide' && r.emp_code === EMP_A &&
        typeof r.before_readable === 'string' && r.before_readable.includes('\n') && r.before_readable.includes('"status": "Pending"') &&
        typeof r.after_readable === 'string' && r.after_readable.includes('"status": "Approved"') &&
        typeof r.extra_readable === 'string' && r.extra_readable.includes('"note": "view test"');
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + dailyAttTable + '/' + punchesTable + '/' + leaveTable + '/' + auditTable + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

// A real mysql2 pool's open sockets otherwise keep the process alive
// forever after main() resolves - same explicit-exit fix every other
// check-attendance-payroll-sql-*.js suite already applies.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
