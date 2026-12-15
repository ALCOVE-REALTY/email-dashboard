// Attendance & Payroll - SQL driver/migration round, normalized-stores
// pass: test suite for src/attendancePayroll/sql/apAuditSqlService.js.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_audit` table - refuses
// outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1, same
// pairing apSqlClient.js's own resolveTablePrefix() guard requires,
// re-checked here independently (same convention as
// check-attendance-payroll-sql-holidays.js). SKIPS cleanly (exit 0) with
// no real AP_SQL_* credentials configured - never fabricates a result.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE (a
// value unique to this suite) and cleaned up by that exact tag at both
// the START (in case a previous run crashed mid-test) and the END of
// this run - never a TRUNCATE.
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

const CHECK_SOURCE = 'agent-sql-audit-test';
const GROUP_A = 'attendance-payroll-agent-sql-check-a';
const GROUP_B = 'attendance-payroll-agent-sql-check-b';

async function main() {
  console.log('='.repeat(70));
  console.log('AP audit SQL service - test_ap_audit ONLY');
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
    console.log('[skip] No real test_ap_audit connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_audit integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apAuditSqlService = require('../src/attendancePayroll/sql/apAuditSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('audit') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('audit') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('Write-time AP-group guard');
    console.log('-'.repeat(70));
    await checkAsync('a non-AP group is refused (no row written), never throws', async () => {
      const before = (await pool.query('SELECT COUNT(*) AS n FROM ' + apSqlClient.tableName('audit')))[0][0].n;
      await apAuditSqlService.logSettingsAudit('company-details', { action: 'saved', before: null, after: { x: 1 }, source: 'test' }, CHECK_SOURCE);
      const after = (await pool.query('SELECT COUNT(*) AS n FROM ' + apSqlClient.tableName('audit')))[0][0].n;
      return before === after;
    });
    await checkAsync('listSettingsAudit on a non-AP group returns [] without querying anything odd', async () => {
      const rows = await apAuditSqlService.listSettingsAudit('company-details', 10);
      return Array.isArray(rows) && rows.length === 0;
    });

    console.log('-'.repeat(70));
    console.log('logSettingsAudit / listSettingsAudit - real round trip');
    console.log('-'.repeat(70));
    await checkAsync('writes a create entry for group A', async () => {
      await apAuditSqlService.logSettingsAudit(GROUP_A, { action: 'saved', before: null, after: { empCode: 'SQLCHKEMP1', name: 'Test' }, source: 'agent-test' }, CHECK_SOURCE);
      return true;
    });
    await checkAsync('writes an update entry for group A (newer)', async () => {
      await new Promise((r) => setTimeout(r, 10)); // ensure a distinct `at` ordering
      await apAuditSqlService.logSettingsAudit(GROUP_A, { action: 'updated', before: { empCode: 'SQLCHKEMP1', name: 'Test' }, after: { empCode: 'SQLCHKEMP1', name: 'Test2' }, source: 'agent-test' }, CHECK_SOURCE);
      return true;
    });
    await checkAsync('writes one entry for group B', async () => {
      await apAuditSqlService.logSettingsAudit(GROUP_B, { action: 'deleted', before: { empCode: 'SQLCHKEMP2' }, after: null, source: 'agent-test' }, CHECK_SOURCE);
      return true;
    });
    await checkAsync('listSettingsAudit(GROUP_A) returns exactly 2 entries, newest first', async () => {
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_A, 10);
      return rows.length === 2 && rows[0].action === 'updated' && rows[1].action === 'saved';
    });
    await checkAsync('before/after JSON round-trips as real objects, not strings', async () => {
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_A, 10);
      const saved = rows.find((r) => r.action === 'saved');
      return saved && typeof saved.after === 'object' && saved.after.name === 'Test' && saved.before === null;
    });
    await checkAsync('emp_code is auto-derived from after/before for indexed lookup', async () => {
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_A, 10);
      return rows.every((r) => r.empCode === 'SQLCHKEMP1');
    });
    await checkAsync('listSettingsAudit(GROUP_B) is isolated from GROUP_A', async () => {
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_B, 10);
      return rows.length === 1 && rows[0].action === 'deleted' && rows[0].empCode === 'SQLCHKEMP2';
    });
    await checkAsync('listSettingsAuditGroups includes both A and B', async () => {
      const groups = await apAuditSqlService.listSettingsAuditGroups();
      return groups.includes(GROUP_A) && groups.includes(GROUP_B);
    });
    await checkAsync('a limit narrower than the real count is honored', async () => {
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_A, 1);
      return rows.length === 1 && rows[0].action === 'updated';
    });

    console.log('-'.repeat(70));
    console.log('NO CAP (unlike settingsAuditLog.js\'s own 10000-per-group Redis ltrim)');
    console.log('-'.repeat(70));
    await checkAsync('writing beyond a small batch never drops older entries (no cap enforced at write time)', async () => {
      const GROUP_C = 'attendance-payroll-agent-sql-check-c';
      for (let i = 0; i < 25; i++) {
        await apAuditSqlService.logSettingsAudit(GROUP_C, { action: 'tick-' + i, before: null, after: null, source: 'agent-test' }, CHECK_SOURCE);
      }
      const rows = await apAuditSqlService.listSettingsAudit(GROUP_C, 10000);
      const ok = rows.length === 25;
      await pool.query('DELETE FROM ' + apSqlClient.tableName('audit') + ' WHERE `group` = :g', { g: GROUP_C });
      return ok;
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('audit') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

// A real mysql2 pool's open sockets otherwise keep the process alive
// forever after main() resolves (found live, this round, running this
// suite for real for the first time against a genuine DB connection -
// the pre-existing check-attendance-payroll-sql-holidays.js/
// check-attendance-payroll-sql-kv.js have the exact same gap, never
// caught before since neither had actually been run against a real
// connection until this round - see this round's final report). An
// explicit exit after main() settles is the fix, not a workaround - the
// suite's own pass/fail result is already fully decided and printed by
// the time either branch below runs.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
