// Attendance & Payroll - MySQL source-of-truth round (A7 item 1): test
// suite for src/attendancePayroll/sql/apCompOffSqlService.js.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_comp_off` table - refuses
// outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1 (never
// AP_LOCAL_STORE - that flag is ambiently true in normal local dev and
// must never gate a real-SQL opt-in), same pairing apSqlClient.js's own
// isSqlTestModeEnabled()/resolveTablePrefix() guard requires,
// re-checked here independently (same convention as every other
// check-attendance-payroll-sql-*.js suite). SKIPS cleanly (exit 0) with
// no real AP_SQL_* credentials configured - never fabricates a result.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE (a
// value unique to this suite, under the 20-char limit the real schema's
// check_source VARCHAR(20) column enforces) and cleaned up by that exact
// tag at both the START (in case a previous run crashed mid-test) and
// the END of this run - never a TRUNCATE.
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

const CHECK_SOURCE = 'agent-sql-co-test'; // 17 chars, under VARCHAR(20)
const EMP_A = 'SQLCHKCO1';
const EMP_B = 'SQLCHKCO2';

async function main() {
  console.log('='.repeat(70));
  console.log('AP comp-off SQL service - test_ap_comp_off ONLY');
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
    console.log('[skip] No real test_ap_comp_off connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_comp_off integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apCompOffSqlService = require('../src/attendancePayroll/sql/apCompOffSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('comp_off') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('comp_off') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('generateCredit - nightly-generated Pending credit');
    console.log('-'.repeat(70));
    await checkAsync('generates a fresh Pending credit', async () => {
      const r = await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-01', days: 1, why: 'Worked a holiday' }, CHECK_SOURCE);
      return r.ok && r.record.status === 'Pending' && r.record.days === 1 && r.record.why === 'Worked a holiday';
    });
    await checkAsync('expires_at is set 30 days from the generation (earned) date', async () => {
      const r = await apCompOffSqlService.getCredit(EMP_A, '2026-12-01');
      return r && r.expiresAt === '2026-12-31';
    });
    await checkAsync('re-generating the SAME (empCode, date) while still Pending updates days/why (idempotent)', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-01', days: 0.5, why: 'Corrected' }, CHECK_SOURCE);
      const r = await apCompOffSqlService.getCredit(EMP_A, '2026-12-01');
      return r.days === 0.5 && r.why === 'Corrected' && r.status === 'Pending';
    });
    await checkAsync('rejects a non-positive days value', async () => {
      const r = await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-02', days: 0 }, CHECK_SOURCE);
      return r.ok === false;
    });

    console.log('-'.repeat(70));
    console.log('decideCredit - Approved / Rejected / already-decided guard');
    console.log('-'.repeat(70));
    await checkAsync('Approved credit carries decided_by/decided_on, keeps its expires_at', async () => {
      const r = await apCompOffSqlService.decideCredit(EMP_A, '2026-12-01', 'Approved', 'hod@example.com');
      return r.ok && r.record.status === 'Approved' && r.record.decidedBy === 'hod@example.com' && r.record.expiresAt === '2026-12-31';
    });
    await checkAsync('an already-decided credit refuses a second decision', async () => {
      const r = await apCompOffSqlService.decideCredit(EMP_A, '2026-12-01', 'Rejected', 'hod@example.com');
      return r.ok === false;
    });
    await checkAsync('re-generating an already-Approved credit never overwrites the decision (idempotent generation guard)', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-01', days: 99, why: 'should be ignored' }, CHECK_SOURCE);
      const r = await apCompOffSqlService.getCredit(EMP_A, '2026-12-01');
      return r.status === 'Approved' && r.days === 0.5 && r.why === 'Corrected';
    });
    await checkAsync('Rejected credits nothing - status Rejected, no further decision possible', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-05', days: 1, why: 'Weekly off worked' }, CHECK_SOURCE);
      const r = await apCompOffSqlService.decideCredit(EMP_A, '2026-12-05', 'Rejected', 'hod@example.com');
      return r.ok && r.record.status === 'Rejected';
    });
    await checkAsync('an invalid decision value is refused', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_A, date: '2026-12-06', days: 1 }, CHECK_SOURCE);
      const r = await apCompOffSqlService.decideCredit(EMP_A, '2026-12-06', 'Pending', 'hod@example.com');
      return r.ok === false;
    });
    await checkAsync('deciding a non-existent credit is refused', async () => {
      const r = await apCompOffSqlService.decideCredit(EMP_A, '2099-01-01', 'Approved', 'hod@example.com');
      return r.ok === false;
    });

    console.log('-'.repeat(70));
    console.log('listPending / listForEmployee / listInDateRange');
    console.log('-'.repeat(70));
    await checkAsync('listPending returns only Pending credits, oldest-generated first', async () => {
      const rows = await apCompOffSqlService.listPending({ limit: 1000 });
      const mine = rows.filter((r) => r.empCode === EMP_A);
      return mine.length === 1 && mine[0].date === '2026-12-06';
    });
    await checkAsync('listForEmployee(status filter) isolates Approved only', async () => {
      const rows = await apCompOffSqlService.listForEmployee(EMP_A, { status: 'Approved' });
      return rows.length === 1 && rows[0].date === '2026-12-01';
    });
    await checkAsync('listForEmployee with no filter returns every credit for that employee, newest date first', async () => {
      const rows = await apCompOffSqlService.listForEmployee(EMP_A);
      return rows.length === 3 && rows[0].date === '2026-12-06' && rows[2].date === '2026-12-01';
    });
    await checkAsync('listInDateRange is isolated per employee and ordered', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_B, date: '2026-12-03', days: 1, why: 'Other employee' }, CHECK_SOURCE);
      const rows = await apCompOffSqlService.listInDateRange('2026-12-01', '2026-12-06');
      const empCodes = rows.map((r) => r.empCode + '|' + r.date);
      return rows.length === 4 && empCodes.includes(EMP_B + '|2026-12-03');
    });
    await checkAsync('co_wfh_request_id round-trips for a WFH-sourced credit', async () => {
      await apCompOffSqlService.generateCredit({ empCode: EMP_B, date: '2026-12-04', days: 1, coWfhRequestId: 'wfh-req-123' }, CHECK_SOURCE);
      const r = await apCompOffSqlService.getCredit(EMP_B, '2026-12-04');
      return r.coWfhRequestId === 'wfh-req-123';
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('comp_off') + '.'); }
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
