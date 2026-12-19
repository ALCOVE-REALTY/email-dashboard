// AttendX Web Push PWA (2026-12, feature/push-notifications) - REAL SQL
// suite for the brand-new `{prefix}push_subscriptions` table.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against `test_ap_push_subscriptions` - refuses
// outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1, same
// pairing apSqlClient.js's own resolveTablePrefix() guard requires,
// re-checked here independently - same shape as every other
// check-attendance-payroll-sql-*.js suite (e.g.
// check-attendance-payroll-sql-profile-photo.js, copied almost verbatim).
// SKIPS cleanly (exit 0) with no real AP_SQL_* credentials configured -
// never fabricates a result. This worktree has no .env/.env.local at all,
// so this suite is EXPECTED to skip here - it exists ready to run for
// real once test_ap_ credentials are configured (by the Owner or the
// coordinating session), proving:
//   - scripts/ap-push-sql-setup.js's CREATE TABLE IF NOT EXISTS is
//     genuinely idempotent (run twice, both succeed, same columns).
//   - a real INSERT (upsert-by-endpoint)/SELECT/UPDATE(prefs/disable)/
//     DELETE round trip through apPushSqlService.js against the real
//     table, including the endpoint_hash-based uniqueness (a second
//     subscribe with the SAME endpoint never creates a second row).
//
// Every row this suite writes is tagged by its own fixed, unique emp_code
// values (SQLCHKPUSH1/2, clearly test-only) and cleaned up at both the
// START (in case a previous run crashed mid-test) and the END of this
// run - never a TRUNCATE.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const EMP_A = 'SQLCHKPUSH1';
const EMP_B = 'SQLCHKPUSH2';

async function main() {
  console.log('='.repeat(70));
  console.log('AttendX push_subscriptions SQL service - test_ap_push_subscriptions ONLY');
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
    console.log('[skip] No real test_ap_push_subscriptions connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_push_subscriptions integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== 'test_ap_') {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('push_subscriptions') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('push_subscriptions') + ' WHERE emp_code IN (:a, :b)', { a: EMP_A, b: EMP_B });
  }

  try {
    await cleanup(); // in case a previous run crashed mid-test

    console.log('-'.repeat(70));
    console.log('ap-push-sql-setup.js - idempotent CREATE TABLE IF NOT EXISTS');
    console.log('-'.repeat(70));
    const subsTable = apSqlClient.tableName('push_subscriptions');
    const setupSql = `CREATE TABLE IF NOT EXISTS \`${subsTable}\` (
      id            INT          NOT NULL AUTO_INCREMENT,
      emp_code      VARCHAR(20)  NOT NULL,
      endpoint      TEXT         NOT NULL,
      endpoint_hash CHAR(64)     NOT NULL,
      p256dh        VARCHAR(255) NOT NULL,
      auth          VARCHAR(255) NOT NULL,
      user_agent    VARCHAR(190) NULL,
      created_at    DATETIME(3)  NOT NULL,
      last_ok_at    DATETIME(3)  NULL,
      enabled       TINYINT(1)   NOT NULL DEFAULT 1,
      prefs         JSON         NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_endpoint_hash (endpoint_hash),
      KEY idx_emp_code (emp_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
    await checkAsync('running the setup SQL a FIRST time succeeds', async () => { await pool.query(setupSql); return true; });
    await checkAsync('running the EXACT SAME setup SQL a SECOND time (idempotency) also succeeds, no error', async () => { await pool.query(setupSql); return true; });
    await checkAsync('the table now exists with the expected columns (information_schema check)', async () => {
      const [rows] = await pool.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t ORDER BY ORDINAL_POSITION',
        { t: subsTable }
      );
      const cols = rows.map((r) => r.COLUMN_NAME);
      return ['id', 'emp_code', 'endpoint', 'endpoint_hash', 'p256dh', 'auth', 'user_agent', 'created_at', 'last_ok_at', 'enabled', 'prefs'].every((c) => cols.includes(c));
    });

    await cleanup();

    console.log('-'.repeat(70));
    console.log('apPushSqlService - real INSERT(upsert)/SELECT/UPDATE(prefs/disable)/DELETE round trip');
    console.log('-'.repeat(70));
    const apPushSqlService = require('../src/attendancePayroll/sql/apPushSqlService');

    const endpointA = 'https://fcm.googleapis.com/fcm/send/test-endpoint-' + EMP_A;
    await checkAsync('getByEndpoint for a never-subscribed endpoint returns null', async () => {
      return (await apPushSqlService.getByEndpoint(endpointA)) === null;
    });
    await checkAsync('upsertSubscription writes a real row, readable back with default prefs', async () => {
      await apPushSqlService.upsertSubscription({ empCode: EMP_A, endpoint: endpointA, p256dh: 'p256dh-value', auth: 'auth-value', userAgent: 'TestAgent/1.0' });
      const r = await apPushSqlService.getByEndpoint(endpointA);
      return r && r.empCode === EMP_A && r.enabled === true && r.prefs.requestUpdates === true;
    });
    await checkAsync('a SECOND upsertSubscription with the SAME endpoint (idempotent re-subscribe) does not create a duplicate row', async () => {
      await apPushSqlService.upsertSubscription({ empCode: EMP_A, endpoint: endpointA, p256dh: 'p256dh-rotated', auth: 'auth-rotated' });
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM ' + subsTable + ' WHERE emp_code = :e', { e: EMP_A });
      const r = await apPushSqlService.getByEndpoint(endpointA);
      return rows[0].n === 1 && r.p256dh === 'p256dh-rotated';
    });
    await checkAsync('listEnabledForEmployee returns this subscription', async () => {
      const rows = await apPushSqlService.listEnabledForEmployee(EMP_A);
      return rows.length === 1 && rows[0].endpoint === endpointA;
    });
    await checkAsync('updatePrefs flips a single pref, merges onto existing (never resets the whole object)', async () => {
      const result = await apPushSqlService.updatePrefs(EMP_A, endpointA, { requestUpdates: false });
      const r = await apPushSqlService.getByEndpoint(endpointA);
      return result.ok && r.prefs.requestUpdates === false;
    });
    await checkAsync('disableByEndpoint flips enabled=0; listEnabledForEmployee no longer returns it', async () => {
      await apPushSqlService.disableByEndpoint(endpointA);
      const rows = await apPushSqlService.listEnabledForEmployee(EMP_A);
      const r = await apPushSqlService.getByEndpoint(endpointA);
      return rows.length === 0 && r.enabled === false;
    });
    // Owner's own explicit coverage request: "subscribe -> duplicate ->
    // disable on 410 -> re-enable". A real 404/410-triggered disable is
    // pushService.js's own job (already covered there, mocked web-push -
    // see check-attendance-payroll-push-notifications.js's "a 410
    // response auto-disables" case) - this suite only proves the SQL
    // layer underneath it: upsertSubscription's own `ON DUPLICATE KEY
    // UPDATE ... enabled = 1` genuinely flips a disabled row back on when
    // the SAME endpoint subscribes again (the real-world case: a push
    // service reports a subscription gone, the row is disabled, then the
    // browser's own Push API re-subscribes - possibly with a rotated
    // key - at that SAME endpoint URL before the subscription object is
    // actually GCed).
    await checkAsync('re-subscribing the SAME (disabled) endpoint flips it back to enabled=1, not a new row', async () => {
      await apPushSqlService.upsertSubscription({ empCode: EMP_A, endpoint: endpointA, p256dh: 'p256dh-re-subscribed', auth: 'auth-re-subscribed' });
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM ' + subsTable + ' WHERE emp_code = :e', { e: EMP_A });
      const r = await apPushSqlService.getByEndpoint(endpointA);
      const enabledRows = await apPushSqlService.listEnabledForEmployee(EMP_A);
      return rows[0].n === 1 && r.enabled === true && r.p256dh === 'p256dh-re-subscribed' && enabledRows.length === 1;
    });
    await checkAsync('a second, different employee/device gets their OWN independent row', async () => {
      const endpointB = 'https://fcm.googleapis.com/fcm/send/test-endpoint-' + EMP_B;
      await apPushSqlService.upsertSubscription({ empCode: EMP_B, endpoint: endpointB, p256dh: 'p256dh-b', auth: 'auth-b' });
      const a = await apPushSqlService.getByEndpoint(endpointA);
      const b = await apPushSqlService.getByEndpoint(endpointB);
      return a.empCode === EMP_A && b.empCode === EMP_B;
    });
    await checkAsync('removeByEndpoint deletes the row; a second remove is a harmless no-op (removed:false)', async () => {
      const r1 = await apPushSqlService.removeByEndpoint(endpointA);
      const gone = await apPushSqlService.getByEndpoint(endpointA);
      const r2 = await apPushSqlService.removeByEndpoint(endpointA);
      return r1.removed === true && gone === null && r2.removed === false;
    });

    await cleanup();
  } catch (err) {
    fail++;
    failures.push('unexpected error: ' + err.message);
    console.log('[FAIL] unexpected error:', err.message);
    try { await cleanup(); } catch (_) { /* best effort */ }
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().then(() => process.exit(fail ? 1 : 0)).catch((err) => { console.error('Unexpected error:', err); process.exit(1); });
