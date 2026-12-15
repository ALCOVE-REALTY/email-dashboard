// Attendance & Payroll - MySQL-source-of-truth round: test suite for
// src/attendancePayroll/sql/apDailyAttendanceSqlService.js.
//
// HARD RULE, enforced structurally below: only ever runs against
// test_ap_daily_attendance - refuses outright (exit 1) unless
// AP_DB_TABLE_PREFIX=test_ap_ AND AP_SQL_TEST_MODE=1; SKIPS cleanly
// (exit 0) with no real AP_SQL_* credentials configured. Same convention
// as check-attendance-payroll-sql-punches.js.
//
// Every row is tagged check_source=CHECK_SOURCE and cleaned up by that
// exact tag at start+end - never a TRUNCATE (this table may also hold
// real check data from another suite's own fixture dates).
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

// check_source is VARCHAR(20) in the real schema - kept under that limit
// deliberately (same live finding as check-attendance-payroll-sql-punches.js:
// an over-length value raises ER_DATA_TOO_LONG under this service's plain
// strict-mode INSERT ... ON DUPLICATE KEY UPDATE).
const CHECK_SOURCE = 'agt-sql-daily-tst';
const EMP = 'SQLCHKDAILY1';
const D1 = '2099-04-10';
const D2 = '2099-04-11';

async function main() {
  console.log('='.repeat(70));
  console.log('AP daily-attendance SQL service - test_ap_daily_attendance ONLY');
  console.log('='.repeat(70));

  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_daily_attendance connection configured - skipped, not failed.');
    skip('real test_ap_daily_attendance integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }
  const svc = require('../src/attendancePayroll/sql/apDailyAttendanceSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('daily_attendance') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('daily_attendance') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('minToTime / timeToMin - Workbench-readable TIME round-trip');
    console.log('-'.repeat(70));
    check('minToTime(555) -> "09:15:00" (9h15m from midnight)', svc.minToTime(555) === '09:15:00');
    check('minToTime(1800) -> "30:00:00" (overnight OUT, past 24:00, not wrapped)', svc.minToTime(1800) === '30:00:00');
    check('minToTime(null) -> null', svc.minToTime(null) === null);
    check('timeToMin("09:15:00") -> 555', svc.timeToMin('09:15:00') === 555);
    check('timeToMin("30:00:00") -> 1800 (reverses the overnight case exactly)', svc.timeToMin('30:00:00') === 1800);

    console.log('-'.repeat(70));
    console.log('fromEvalDayResult - maps an evalDay() result object to this table\'s row shape');
    console.log('-'.repeat(70));
    const evalResult = {
      status: 'P', shiftCode: 'HO1', inM: 540, outM: 1110, reqOut: 1050, work: 8.6,
      late: false, grace: false, lateMin: 0, ot: 0.5, co: 0.5, coWhy: 'OT 0.5h after required completion',
      lt: null, site: 'HO', ruleVersionId: 'rv123'
    };
    const mapped = svc.fromEvalDayResult(EMP, D1, evalResult);
    check('fromEvalDayResult maps status/shiftCode/site/ruleVersionId through unchanged', mapped.status === 'P' && mapped.shiftCode === 'HO1' && mapped.site === 'HO' && mapped.ruleVersionId === 'rv123');
    check('fromEvalDayResult maps work/ot/co to workedHours/otHours/compOffDays', mapped.workedHours === 8.6 && mapped.otHours === 0.5 && mapped.compOffDays === 0.5);
    check('fromEvalDayResult derives halfDay from status (false for a Full-day "P")', mapped.halfDay === false);

    console.log('-'.repeat(70));
    console.log('upsertRecord / getRecord - UPSERT round-trip (not insert-only, unlike other AP SQL tables)');
    console.log('-'.repeat(70));
    await checkAsync('upserts a full day-1 row from a mapped evalDay result', async () => {
      await svc.upsertRecord(mapped, CHECK_SOURCE);
      return true;
    });
    await checkAsync('getRecord reconstructs the row with real TIME-string fields', async () => {
      const rec = await svc.getRecord(EMP, D1);
      return rec && rec.empCode === EMP && rec.date === D1 && rec.status === 'P' && rec.shiftCode === 'HO1' &&
        rec.firstIn === '09:00:00' && rec.lastOut === '18:30:00' && rec.requiredOut === '17:30:00' &&
        rec.workedHours === 8.6 && rec.otHours === 0.5 && rec.compOffDays === 0.5 && rec.site === 'HO' && rec.ruleVersionId === 'rv123';
    });
    await checkAsync('re-upserting the SAME (empCode, date) with a changed result OVERWRITES, never duplicates (derived-cache recompute)', async () => {
      const recomputed = svc.fromEvalDayResult(EMP, D1, Object.assign({}, evalResult, { status: 'HD', work: 6.0, ot: 0, co: 0 }));
      await svc.upsertRecord(recomputed, CHECK_SOURCE);
      const rec = await svc.getRecord(EMP, D1);
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM ' + apSqlClient.tableName('daily_attendance') + ' WHERE emp_code = :empCode AND `date` = :date', { empCode: EMP, date: D1 });
      return rec.status === 'HD' && rec.workedHours === 6.0 && rec.otHours === null && rows[0].n === 1;
    });
    await checkAsync('getRecord for an unknown (empCode, date) returns null, never throws', async () => {
      return (await svc.getRecord('NO-SUCH-EMP', D1)) === null;
    });

    console.log('-'.repeat(70));
    console.log('listForEmployeeInRange / listInRange');
    console.log('-'.repeat(70));
    await checkAsync('seed a second day for the range queries', async () => {
      const m2 = svc.fromEvalDayResult(EMP, D2, Object.assign({}, evalResult, { status: 'A', work: 0, ot: 0, co: 0, inM: null, outM: null, reqOut: null }));
      await svc.upsertRecord(m2, CHECK_SOURCE);
      return true;
    });
    await checkAsync('listForEmployeeInRange returns both days, ascending', async () => {
      const list = await svc.listForEmployeeInRange(EMP, D1, D2);
      return list.length === 2 && list[0].date === D1 && list[1].date === D2;
    });
    await checkAsync('listForEmployeeInRange excludes a day outside the range', async () => {
      const list = await svc.listForEmployeeInRange(EMP, D1, D1);
      return list.length === 1 && list[0].date === D1;
    });
    await checkAsync('listInRange (company-wide) finds this employee\'s rows too', async () => {
      const list = await svc.listInRange(D1, D2);
      return list.filter((r) => r.empCode === EMP).length === 2;
    });

    console.log('-'.repeat(70));
    console.log('deleteRecord');
    console.log('-'.repeat(70));
    await checkAsync('deleteRecord removes exactly that (empCode, date) row', async () => {
      await svc.deleteRecord(EMP, D2);
      const rec = await svc.getRecord(EMP, D2);
      const stillHasD1 = await svc.getRecord(EMP, D1);
      return rec === null && stillHasD1 !== null;
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('daily_attendance') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
