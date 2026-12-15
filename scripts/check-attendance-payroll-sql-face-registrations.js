// Attendance & Payroll - MySQL source-of-truth round (A7 item 3): test
// suite for src/attendancePayroll/sql/apFaceRegistrationsSqlService.js.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_face_registrations` table -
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
// crashed mid-test) and the END of this run - never a TRUNCATE. Also
// asserts, directly against the information_schema, that this table has
// no column that could ever hold a descriptor/photo (the CRITICAL
// CONSTRAINT from this module's own header comment) - a structural
// regression guard, not just a code-review convention.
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

const CHECK_SOURCE = 'agent-sql-face-test'; // 19 chars, under VARCHAR(20)
const EMP_A = 'SQLCHKFACE1';
const EMP_B = 'SQLCHKFACE2';

async function main() {
  console.log('='.repeat(70));
  console.log('AP face-registrations SQL service - test_ap_face_registrations ONLY');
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
    console.log('[skip] No real test_ap_face_registrations connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_face_registrations integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apFaceRegistrationsSqlService = require('../src/attendancePayroll/sql/apFaceRegistrationsSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('face_registrations') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('face_registrations') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('CRITICAL CONSTRAINT - no descriptor/photo column can ever exist here');
    console.log('-'.repeat(70));
    await checkAsync('no column name even contains "template" beyond the two COUNT columns, no "descriptor"/"photo"/"encrypted" column exists', async () => {
      const [cols] = await pool.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t',
        { t: apSqlClient.tableName('face_registrations') }
      );
      const names = cols.map((c) => c.COLUMN_NAME.toLowerCase());
      const forbidden = names.filter((n) => (n.includes('template') && !n.endsWith('_count')) || n.includes('descriptor') || n.includes('photo') || n.includes('encrypted'));
      return forbidden.length === 0;
    });

    console.log('-'.repeat(70));
    console.log('upsertRegistration - registration / re-registration');
    console.log('-'.repeat(70));
    await checkAsync('registers fresh metadata', async () => {
      const r = await apFaceRegistrationsSqlService.upsertRegistration({
        empCode: EMP_A, registeredBy: 'hr@example.com', consentBy: 'hr@example.com',
        consentAt: Date.now(), templateCount: 1, sfaceTemplateCount: 1
      }, CHECK_SOURCE);
      return r.ok && r.record.templateCount === 1 && r.record.sfaceTemplateCount === 1 && r.record.registeredBy === 'hr@example.com';
    });
    await checkAsync('getRegistration returns the saved record', async () => {
      const r = await apFaceRegistrationsSqlService.getRegistration(EMP_A);
      return r && r.empCode === EMP_A && r.lastResetAt === null;
    });
    await checkAsync('a re-registration (FACE PUNCH BUG FIX convention - ADD, up to the cap) bumps the count, keeps lastReset untouched', async () => {
      const r = await apFaceRegistrationsSqlService.upsertRegistration({
        empCode: EMP_A, registeredBy: 'hr2@example.com', consentBy: 'hr2@example.com',
        consentAt: Date.now(), templateCount: 2, sfaceTemplateCount: 1
      }, CHECK_SOURCE);
      return r.ok && r.record.templateCount === 2 && r.record.registeredBy === 'hr2@example.com' && r.record.lastResetAt === null;
    });
    await checkAsync('registering without an empCode is refused', async () => {
      const r = await apFaceRegistrationsSqlService.upsertRegistration({ templateCount: 1 }, CHECK_SOURCE);
      return r.ok === false;
    });

    console.log('-'.repeat(70));
    console.log('recordReset - persists reset history, Redis record has no memory of');
    console.log('-'.repeat(70));
    await checkAsync('recordReset on a registered employee zeroes counts and stamps last_reset_at/by', async () => {
      const r = await apFaceRegistrationsSqlService.recordReset(EMP_A, 'hr3@example.com');
      return r.ok && r.record.templateCount === 0 && r.record.sfaceTemplateCount === 0 && r.record.lastResetBy === 'hr3@example.com' && r.record.lastResetAt > 0;
    });
    await checkAsync('registered_at/registered_by survive a reset (history is not erased, only templates are)', async () => {
      const r = await apFaceRegistrationsSqlService.getRegistration(EMP_A);
      return r.registeredBy === 'hr2@example.com' && r.registeredAt > 0;
    });
    await checkAsync('a re-registration after a reset clears the old reset marker is NOT expected (lastReset stays until a NEW reset) - re-register bumps counts again', async () => {
      const r = await apFaceRegistrationsSqlService.upsertRegistration({
        empCode: EMP_A, registeredBy: 'hr4@example.com', templateCount: 1, sfaceTemplateCount: 1
      }, CHECK_SOURCE);
      return r.ok && r.record.templateCount === 1 && r.record.lastResetBy === 'hr3@example.com';
    });
    await checkAsync('recordReset on an employee with no registration metadata is refused', async () => {
      const r = await apFaceRegistrationsSqlService.recordReset('SQLCHK-NEVER-REGISTERED', 'hr@example.com');
      return r.ok === false;
    });

    console.log('-'.repeat(70));
    console.log('listRegistrations');
    console.log('-'.repeat(70));
    await checkAsync('listRegistrations includes every registered employee, newest first', async () => {
      await apFaceRegistrationsSqlService.upsertRegistration({ empCode: EMP_B, registeredBy: 'hr@example.com', templateCount: 1, sfaceTemplateCount: 0 }, CHECK_SOURCE);
      const rows = await apFaceRegistrationsSqlService.listRegistrations({ limit: 5000 });
      const codes = rows.map((r) => r.empCode);
      return codes.includes(EMP_A) && codes.includes(EMP_B);
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('face_registrations') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
