// Attendance & Payroll - MySQL source-of-truth round (A7 item 4): test
// suite for src/attendancePayroll/sql/apDailyAttendanceRecomputeService.js.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_daily_attendance` table -
// refuses outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1 (never
// AP_LOCAL_STORE - that flag is ambiently true in normal local dev and
// must never gate a real-SQL opt-in), same pairing apSqlClient.js's own
// isSqlTestModeEnabled()/resolveTablePrefix() guard requires,
// re-checked here independently (same convention as every other
// check-attendance-payroll-sql-*.js suite). SKIPS cleanly (exit 0) with
// no real AP_SQL_* credentials configured - never fabricates a result.
//
// attendanceEngine.evalRange/employeeService.getEmployeeData are
// monkey-patched for this run (same "stub the shared module object"
// convention already used elsewhere in this codebase, e.g.
// check-drive-templates.js stubbing sheetsAuth.getDriveClient) rather
// than seeding a real shift/rule-version/leave-request fixture in the
// (separate, Redis-backed, untouched) apStore this round deliberately
// never migrates - this suite is purely about the RECOMPUTE+PERSIST
// orchestration (cycle-boundary math, which cycle(s) a trigger touches,
// upserting exactly what the engine returned), not a second copy of
// attendanceEngine's own already-tested rule logic. Both are restored to
// their real implementations in a `finally` block, even on failure.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE and
// cleaned up by that exact tag at both the START (in case a previous run
// crashed mid-test) and the END of this run - never a TRUNCATE.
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

const CHECK_SOURCE = 'agent-recomp-test'; // 17 chars, under VARCHAR(20) - counted with .length, not guessed (see MEMORY: a prior check_source value in this codebase silently overflowed VARCHAR(20))
const EMP_A = 'SQLCHKRECOMP1';

function fakeDay(ds, status) {
  return { date: ds, status: status || 'P', work: 8, late: false, lateMin: 0, grace: false, ot: 0, co: 0, coWhy: '', reqOut: null, why: [], inM: 540, outM: 1080, shiftCode: 'GEN', site: null, ruleVersionId: 'rv-test' };
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP daily-attendance recompute orchestration - test_ap_daily_attendance ONLY');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_daily_attendance connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_daily_attendance integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apDailyAttendanceSqlService = require('../src/attendancePayroll/sql/apDailyAttendanceSqlService');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
  const employeeService = require('../src/employeeService');
  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const recompute = require('../src/attendancePayroll/sql/apDailyAttendanceRecomputeService');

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

  const realEvalRange = attendanceEngine.evalRange;
  const realGetEmployeeData = employeeService.getEmployeeData;
  let evalRangeCalls = [];
  attendanceEngine.evalRange = async (empCode, from, to) => {
    evalRangeCalls.push({ empCode, from, to });
    return attendanceEngine.dateRange(from, to).map((ds) => fakeDay(ds));
  };

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('recomputeEmployeeRange - persists exactly what the engine returned');
    console.log('-'.repeat(70));
    await checkAsync('every day in the range is upserted into test_ap_daily_attendance', async () => {
      const recs = await recompute.recomputeEmployeeRange(EMP_A, '2026-12-01', '2026-12-03', CHECK_SOURCE);
      const stored = await apDailyAttendanceSqlService.listForEmployeeInRange(EMP_A, '2026-12-01', '2026-12-03');
      return recs.length === 3 && stored.length === 3 && stored.every((r) => r.status === 'P');
    });
    await checkAsync('re-running the same range UPSERTS (overwrites), never duplicates rows', async () => {
      attendanceEngine.evalRange = async (empCode, from, to) =>
        attendanceEngine.dateRange(from, to).map((ds) => fakeDay(ds, 'A'));
      await recompute.recomputeEmployeeRange(EMP_A, '2026-12-01', '2026-12-03', CHECK_SOURCE);
      const stored = await apDailyAttendanceSqlService.listForEmployeeInRange(EMP_A, '2026-12-01', '2026-12-03');
      return stored.length === 3 && stored.every((r) => r.status === 'A');
    });

    console.log('-'.repeat(70));
    console.log('recomputeCycleContaining - recomputes the WHOLE pay cycle, not just one day');
    console.log('-'.repeat(70));
    await checkAsync('the engine is called with the full cycle start/end for a mid-cycle date', async () => {
      evalRangeCalls = [];
      attendanceEngine.evalRange = async (empCode, from, to) => {
        evalRangeCalls.push({ empCode, from, to });
        return attendanceEngine.dateRange(from, to).map((ds) => fakeDay(ds));
      };
      await recompute.recomputeCycleContaining(EMP_A, '2026-12-10', CHECK_SOURCE);
      const expectedFrom = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-10'));
      const expectedTo = payCycleService.ymd(payCycleService.cycleEndForDate('2026-12-10'));
      return evalRangeCalls.length === 1 && evalRangeCalls[0].from === expectedFrom && evalRangeCalls[0].to === expectedTo;
    });

    console.log('-'.repeat(70));
    console.log('Trigger shape 1 - onPunchRecorded');
    console.log('-'.repeat(70));
    await checkAsync('a punch record recomputes the cycle containing its shiftDate', async () => {
      evalRangeCalls = [];
      await recompute.onPunchRecorded({ empCode: EMP_A, shiftDate: '2026-12-15' }, CHECK_SOURCE);
      const expectedFrom = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-15'));
      return evalRangeCalls.length === 1 && evalRangeCalls[0].from === expectedFrom;
    });
    await checkAsync('a malformed punch record (no shiftDate) is a harmless no-op', async () => {
      evalRangeCalls = [];
      await recompute.onPunchRecorded({ empCode: EMP_A }, CHECK_SOURCE);
      return evalRangeCalls.length === 0;
    });

    console.log('-'.repeat(70));
    console.log('Trigger shape 2 - onLeaveOrOutdoorDecided (including a cycle-boundary-spanning request)');
    console.log('-'.repeat(70));
    await checkAsync('a leave request entirely within one cycle triggers exactly one recompute', async () => {
      evalRangeCalls = [];
      await recompute.onLeaveOrOutdoorDecided({ empCode: EMP_A, from: '2026-12-05', to: '2026-12-07' }, CHECK_SOURCE);
      return evalRangeCalls.length === 1;
    });
    await checkAsync('a request spanning a pay-cycle boundary (25th) triggers recompute of BOTH cycles, never just the first', async () => {
      evalRangeCalls = [];
      await recompute.onLeaveOrOutdoorDecided({ empCode: EMP_A, from: '2026-12-23', to: '2026-12-27' }, CHECK_SOURCE);
      const cycleA = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-23'));
      const cycleB = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-27'));
      const froms = evalRangeCalls.map((c) => c.from);
      return evalRangeCalls.length === 2 && froms.includes(cycleA) && froms.includes(cycleB) && cycleA !== cycleB;
    });
    await checkAsync('an outdoor request prefers approvedFrom/approvedTo over the originally-requested from/to', async () => {
      evalRangeCalls = [];
      await recompute.onLeaveOrOutdoorDecided({ empCode: EMP_A, from: '2026-11-01', to: '2026-11-05', approvedFrom: '2026-12-01', approvedTo: '2026-12-02' }, CHECK_SOURCE);
      const expectedFrom = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-01'));
      return evalRangeCalls.length === 1 && evalRangeCalls[0].from === expectedFrom;
    });
    await checkAsync('a record with no empCode is a harmless no-op', async () => {
      evalRangeCalls = [];
      await recompute.onLeaveOrOutdoorDecided({ from: '2026-12-01', to: '2026-12-02' }, CHECK_SOURCE);
      return evalRangeCalls.length === 0;
    });

    console.log('-'.repeat(70));
    console.log('Trigger shape 3 - onCompOffDecided');
    console.log('-'.repeat(70));
    await checkAsync('a comp-off decision recomputes the cycle containing the earned date', async () => {
      evalRangeCalls = [];
      await recompute.onCompOffDecided(EMP_A, '2026-12-20', CHECK_SOURCE);
      const expectedFrom = payCycleService.ymd(payCycleService.cycleStartForDate('2026-12-20'));
      return evalRangeCalls.length === 1 && evalRangeCalls[0].from === expectedFrom;
    });

    console.log('-'.repeat(70));
    console.log('Trigger shape 4 - onRuleVersionChanged');
    console.log('-'.repeat(70));
    await checkAsync('every named employee is recomputed from effectiveFrom through today', async () => {
      evalRangeCalls = [];
      await recompute.onRuleVersionChanged('2026-12-01', [EMP_A, 'SQLCHKRECOMP2'], CHECK_SOURCE);
      return evalRangeCalls.length === 2 && evalRangeCalls.every((c) => c.from === '2026-12-01');
    });
    await checkAsync('an empty employee list is a harmless no-op', async () => {
      evalRangeCalls = [];
      await recompute.onRuleVersionChanged('2026-12-01', [], CHECK_SOURCE);
      return evalRangeCalls.length === 0;
    });

    console.log('-'.repeat(70));
    console.log('nightlyFullRecompute - every ACTIVE employee, current cycle only, one failure never aborts the sweep');
    console.log('-'.repeat(70));
    employeeService.getEmployeeData = async () => ({
      employees: [
        { employeeId: EMP_A, status: 'ACTIVE' },
        { employeeId: 'SQLCHKRECOMP-INACTIVE', status: 'INACTIVE' },
        { employeeId: 'SQLCHKRECOMP-FAILS', status: 'ACTIVE' }
      ]
    });
    await checkAsync('only ACTIVE employees are swept, bounded to the current pay cycle', async () => {
      evalRangeCalls = [];
      attendanceEngine.evalRange = async (empCode, from, to) => {
        evalRangeCalls.push({ empCode, from, to });
        if (empCode === 'SQLCHKRECOMP-FAILS') throw new Error('synthetic engine failure');
        return attendanceEngine.dateRange(from, to).map((ds) => fakeDay(ds));
      };
      const now = new Date('2026-12-10T00:00:00');
      const result = await recompute.nightlyFullRecompute(now, CHECK_SOURCE);
      const empCodes = evalRangeCalls.map((c) => c.empCode);
      return empCodes.includes(EMP_A) && empCodes.includes('SQLCHKRECOMP-FAILS') &&
        !empCodes.includes('SQLCHKRECOMP-INACTIVE') &&
        result.employeesProcessed === 1 && result.errors.length === 1 && result.errors[0].empCode === 'SQLCHKRECOMP-FAILS';
    });
    await checkAsync('the current cycle bound is used (every call shares the same from/to)', async () => {
      const froms = new Set(evalRangeCalls.map((c) => c.from));
      const tos = new Set(evalRangeCalls.map((c) => c.to));
      return froms.size === 1 && tos.size === 1;
    });

    console.log('-'.repeat(70));
    console.log('checkNightlyRecompute - no-op with no Upstash configured (this environment)');
    console.log('-'.repeat(70));
    await checkAsync('checkNightlyRecompute never throws even with no Upstash env vars set in this process', async () => {
      await recompute.checkNightlyRecompute(new Date());
      return true;
    });
  } finally {
    attendanceEngine.evalRange = realEvalRange;
    employeeService.getEmployeeData = realGetEmployeeData;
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
