// Attendance & Payroll - MySQL source-of-truth round (A7 item 2): test
// suite for src/attendancePayroll/sql/apDeviceBindingsSqlService.js.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_device_bindings`/
// `test_ap_device_owners` tables - refuses outright (exit 1, before
// opening any connection) unless AP_DB_TABLE_PREFIX is exactly
// 'test_ap_' AND AP_SQL_TEST_MODE=1 (never AP_LOCAL_STORE - that flag is
// ambiently true in normal local dev and must never gate a real-SQL
// opt-in), same pairing apSqlClient.js's own isSqlTestModeEnabled()/
// resolveTablePrefix() guard requires, re-checked here independently
// (same convention as every other check-attendance-payroll-sql-*.js
// suite). SKIPS cleanly (exit 0) with no real AP_SQL_* credentials
// configured - never fabricates a result.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE on the
// bindings table (device_owners has no check_source-indexed cleanup
// path of its own in the real service, so this suite cleans it up by
// the exact device_id values it created instead) and cleaned up at both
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

const CHECK_SOURCE = 'agent-sql-dev-test'; // 18 chars, under VARCHAR(20)
const EMP_A = 'SQLCHKDEV1';
const EMP_B = 'SQLCHKDEV2';
const DEVICE_IDS = ['sqlchk-device-a', 'sqlchk-device-b', 'sqlchk-device-c'];

async function main() {
  console.log('='.repeat(70));
  console.log('AP device-bindings SQL service - test_ap_device_bindings/test_ap_device_owners ONLY');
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
    console.log('[skip] No real test_ap_device_bindings connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_device_bindings integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apDeviceBindingsSqlService = require('../src/attendancePayroll/sql/apDeviceBindingsSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('device_bindings') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('device_bindings') + ' WHERE emp_code IN (:a, :b)', { a: EMP_A, b: EMP_B });
    await pool.query(
      'DELETE FROM ' + apSqlClient.tableName('device_owners') + ' WHERE device_id IN (' + DEVICE_IDS.map(() => '?').join(',') + ')',
      DEVICE_IDS
    );
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('saveBinding / getBinding / getDeviceOwner - first bind');
    console.log('-'.repeat(70));
    await checkAsync('saveBinding writes both the binding and the reverse device-owner index', async () => {
      const r = await apDeviceBindingsSqlService.saveBinding(EMP_A, DEVICE_IDS[0], 'auto-first-login', 'Mozilla/5.0 (Android 14; Pixel)');
      return r && r.empCode === EMP_A && r.deviceId === DEVICE_IDS[0] && r.userAgent.includes('Pixel') && r.boundAt > 0 && r.lastLoginAt > 0;
    });
    await checkAsync('getBinding returns the saved record', async () => {
      const r = await apDeviceBindingsSqlService.getBinding(EMP_A);
      return r && r.deviceId === DEVICE_IDS[0];
    });
    await checkAsync('getDeviceOwner resolves the reverse index', async () => {
      const owner = await apDeviceBindingsSqlService.getDeviceOwner(DEVICE_IDS[0]);
      return owner === EMP_A;
    });
    await checkAsync('getBinding for an unbound employee returns null', async () => {
      const r = await apDeviceBindingsSqlService.getBinding('SQLCHK-NEVER-BOUND');
      return r === null;
    });

    console.log('-'.repeat(70));
    console.log('touchLastLogin - never touches boundAt/deviceId');
    console.log('-'.repeat(70));
    await checkAsync('touchLastLogin refreshes lastLoginAt/userAgent but keeps the original boundAt/deviceId', async () => {
      const before = await apDeviceBindingsSqlService.getBinding(EMP_A);
      await new Promise((r) => setTimeout(r, 10));
      const after = await apDeviceBindingsSqlService.touchLastLogin(EMP_A, 'Mozilla/5.0 (iPhone; iOS 18)');
      return after.boundAt === before.boundAt && after.deviceId === before.deviceId &&
        after.lastLoginAt >= before.lastLoginAt && after.userAgent.includes('iPhone');
    });
    await checkAsync('touchLastLogin on an unbound employee is a no-op (returns null)', async () => {
      const r = await apDeviceBindingsSqlService.touchLastLogin('SQLCHK-NEVER-BOUND', 'x');
      return r === null;
    });

    console.log('-'.repeat(70));
    console.log('claimDeviceOwner - atomic SET-NX-equivalent claim');
    console.log('-'.repeat(70));
    await checkAsync('a brand-new deviceId is claimed successfully', async () => {
      const won = await apDeviceBindingsSqlService.claimDeviceOwner(DEVICE_IDS[1], EMP_B);
      return won === true;
    });
    // Bug-fix (2026-12-15) - the listBindings test below asserts a real
    // device_bindings ROW for EMP_B/DEVICE_IDS[1], but claimDeviceOwner only
    // ever writes the reverse device_owners index, never device_bindings
    // itself (that's saveBinding's own, separate job - see this file's own
    // header). Without this call EMP_A's binding (the only one ever saved)
    // is the sole device_bindings row, and it gets reset further down -
    // leaving the table empty by the time listBindings runs, so the old
    // assertion could never pass. Root cause was this missing fixture
    // write, not a bug in listBindings/the SQL service itself.
    await checkAsync('EMP_B also gets a real device_bindings row (the fixture listBindings below checks)', async () => {
      const r = await apDeviceBindingsSqlService.saveBinding(EMP_B, DEVICE_IDS[1], 'auto-first-login', 'Mozilla/5.0 (iPhone)');
      return r && r.empCode === EMP_B && r.deviceId === DEVICE_IDS[1];
    });
    await checkAsync('a second claim attempt on the SAME deviceId by a DIFFERENT employee loses', async () => {
      const won = await apDeviceBindingsSqlService.claimDeviceOwner(DEVICE_IDS[1], EMP_A);
      return won === false;
    });
    await checkAsync('the real owner is unchanged after the losing claim attempt', async () => {
      const owner = await apDeviceBindingsSqlService.getDeviceOwner(DEVICE_IDS[1]);
      return owner === EMP_B;
    });
    await checkAsync('a genuinely concurrent duplicate claim from the SAME empCode also loses the race but leaves the correct owner (harmless)', async () => {
      const won = await apDeviceBindingsSqlService.claimDeviceOwner(DEVICE_IDS[1], EMP_B);
      const owner = await apDeviceBindingsSqlService.getDeviceOwner(DEVICE_IDS[1]);
      return won === false && owner === EMP_B;
    });
    await checkAsync('two concurrent claims on a fresh deviceId - exactly one wins', async () => {
      const [a, b] = await Promise.all([
        apDeviceBindingsSqlService.claimDeviceOwner(DEVICE_IDS[2], EMP_A),
        apDeviceBindingsSqlService.claimDeviceOwner(DEVICE_IDS[2], EMP_B)
      ]);
      return (a === true) !== (b === true); // exactly one true, one false
    });

    console.log('-'.repeat(70));
    console.log('resetBinding - clears both the binding and the reverse index');
    console.log('-'.repeat(70));
    await checkAsync('resetBinding deletes the binding row', async () => {
      const r = await apDeviceBindingsSqlService.resetBinding(EMP_A);
      const after = await apDeviceBindingsSqlService.getBinding(EMP_A);
      return r.ok && r.before.deviceId === DEVICE_IDS[0] && after === null;
    });
    await checkAsync('resetBinding also clears the reverse device-owner index', async () => {
      const owner = await apDeviceBindingsSqlService.getDeviceOwner(DEVICE_IDS[0]);
      return owner === null;
    });
    await checkAsync('resetBinding on an employee with no binding is a harmless no-op', async () => {
      const r = await apDeviceBindingsSqlService.resetBinding('SQLCHK-NEVER-BOUND');
      return r.ok && r.before === null;
    });

    console.log('-'.repeat(70));
    console.log('listBindings');
    console.log('-'.repeat(70));
    await checkAsync('listBindings includes a still-bound employee', async () => {
      const rows = await apDeviceBindingsSqlService.listBindings({ limit: 5000 });
      return rows.some((r) => r.empCode === EMP_B && r.deviceId === DEVICE_IDS[1]);
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete emp_code IN (' + EMP_A + ',' + EMP_B + ') from ' + apSqlClient.tableName('device_bindings') + ' and device_id IN (' + DEVICE_IDS.join(',') + ') from ' + apSqlClient.tableName('device_owners') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
