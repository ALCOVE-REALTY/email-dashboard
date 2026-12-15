// Attendance & Payroll - REAL MySQL connectivity test against test_ap_*
// ONLY (2026-12, direct instruction). A cautious first step BEFORE
// scripts/ap-pilot-sql-setup.js (pilot_ap_*) - proves the office-network
// MySQL path itself is reachable/writable using the disposable test
// prefix, never touching pilot_ap_* or ap_* (production).
//
// TWO jobs, same shape as ap-pilot-sql-setup.js:
//   1. CREATE TABLE IF NOT EXISTS test_ap_kv / test_ap_sets (idempotent,
//      never drops/truncates anything; matches
//      docs/attendance-payroll/sql/003_kv_schema_test.sql exactly).
//   2. A real round-trip write/read/delete against test_ap_kv, tagged
//      check_source='sql-conn-test' (<=20 chars - matches check_source's
//      own VARCHAR(20) column, same as every other ap_*/pilot_ap_*/
//      test_ap_* table) and cleaned up at the end.
//
// Refuses outright unless AP_SQL_TEST_MODE=1, AP_DB_TABLE_PREFIX=test_ap_,
// and real AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE are present (same
// apSqlClient.js resolveTablePrefix()/isSqlTestModeEnabled() guard every
// other SQL script in this app goes through) - never guesses, never runs
// against pilot_ap_* or ap_* by accident. Deliberately NOT gated on
// AP_LOCAL_STORE - that flag is ambiently true in normal local dev
// (persisted in .env.local for everyday work) and must never by itself
// unlock a real SQL connection; AP_SQL_TEST_MODE is never set by
// default, so it stays a genuine, deliberate opt-in. No destructive
// operation (no DROP/TRUNCATE/DELETE-without-a-WHERE). Never prints any
// credential VALUE - only host/port/database (non-secret) and pass/fail.
//
// Run from the real office network, once IT confirms MySQL is reachable
// (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; node scripts/ap-test-sql-connectivity.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP real SQL connectivity test - test_ap_kv / test_ap_sets ONLY');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  const pilotModeOn = process.env.AP_PILOT_MODE === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (pilotModeOn) return fail('AP_PILOT_MODE=1 is set - this script is for the disposable test_ap_ prefix only, never the real pilot. Unset AP_PILOT_MODE.');
  if (!sqlTestModeOn) return fail('AP_SQL_TEST_MODE is not "1" - set AP_SQL_TEST_MODE=1 before running this (this script refuses to guess; AP_LOCAL_STORE is not accepted here since it is ambiently on in normal local dev).');
  if (prefix !== 'test_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only ever runs against "test_ap_". Set AP_DB_TABLE_PREFIX=test_ap_.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) before running this from the office network.');

  let pool;
  try {
    pool = apSqlClient.getPool();
    // Real round-trip, proves the pool itself can actually open a
    // connection, before trying any DDL - a clearer failure message
    // than letting the first CREATE TABLE surface a raw mysql2 error.
    // A connection failure here (ETIMEDOUT/ECONNREFUSED) means the
    // office network cannot reach the DB host/port at all; an auth
    // failure (ER_ACCESS_DENIED_ERROR / "Access denied") means the
    // network path is fine but the DB user/password/grant is wrong -
    // these two are reported with distinct, unambiguous labels below so
    // the next step is never a guess.
    await pool.query('SELECT 1');
    console.log('[ok] connected to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE);
  } catch (err) {
    const code = err && err.code;
    const isNetwork = code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENOTFOUND';
    const isAuth = code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_DBACCESS_DENIED_ERROR';
    const label = isNetwork ? 'NETWORK (host/port unreachable from here - likely a firewall/VPN block)'
      : isAuth ? 'LOGIN (host reachable, but the DB user/password/grant is wrong)'
      : 'UNKNOWN (neither a recognized network nor auth error code)';
    console.error('[FAIL] could not connect - classified as: ' + label);
    console.error('[FAIL] error code: ' + (code || '(none)') + ' - message: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  try {
    // Byte-identical to docs/attendance-payroll/sql/003_kv_schema_test.sql -
    // IF NOT EXISTS makes this safe to re-run.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS test_ap_kv (
        \`key\`         VARCHAR(255) NOT NULL,
        \`value\`       LONGTEXT     NULL,
        \`version\`     INT UNSIGNED NOT NULL DEFAULT 1,
        \`expires_at\`  DATETIME(3)  NULL,
        \`updated_at\`  DATETIME(3)  NOT NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (\`key\`),
        KEY idx_kv_expires_at (\`expires_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('[ok] test_ap_kv exists (created if missing)');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS test_ap_sets (
        set_key       VARCHAR(255) NOT NULL,
        member        VARCHAR(500) NOT NULL,
        added_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (set_key, member)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('[ok] test_ap_sets exists (created if missing)');
  } catch (err) {
    console.error('[FAIL] table creation failed: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  // Real DESCRIBE, always printed (not just on failure) - CREATE TABLE IF
  // NOT EXISTS silently no-ops against a table that already existed
  // (e.g. provisioned ahead of time by IT), which can have a different
  // schema than the one this script just asked for above. This is the
  // actual, authoritative column shape, not an assumption.
  try {
    const [kvCols] = await pool.query('DESCRIBE test_ap_kv');
    console.log('[info] test_ap_kv actual schema:');
    console.table(kvCols.map((c) => ({ Field: c.Field, Type: c.Type, Null: c.Null, Key: c.Key })));
  } catch (err) {
    console.error('[FAIL] DESCRIBE test_ap_kv failed: ' + (err && err.message || err));
  }

  // Real round-trip write/read/delete, tagged + cleaned up - proves the
  // test prefix is genuinely writable, not just that CREATE TABLE
  // succeeded (a user with CREATE but no INSERT privilege would
  // otherwise look "done" here when it isn't).
  const testKey = 'test-sql-connectivity-script:connectivity-check';
  try {
    await pool.query(
      'INSERT INTO test_ap_kv (`key`, `value`, `version`, `updated_at`, check_source) VALUES (?, ?, 1, NOW(3), ?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`), `updated_at`=NOW(3)',
      [testKey, JSON.stringify({ ok: true, at: new Date().toISOString() }), 'sql-conn-test']
    );
    const [rows] = await pool.query('SELECT `value` FROM test_ap_kv WHERE `key` = ?', [testKey]);
    const roundTripOk = Array.isArray(rows) && rows.length === 1 && JSON.parse(rows[0].value).ok === true;
    console.log(roundTripOk ? '[ok] real write + read round-trip against test_ap_kv succeeded' : '[FAIL] round-trip read did not return what was just written');
    await pool.query('DELETE FROM test_ap_kv WHERE `key` = ?', [testKey]);
    console.log('[ok] test row cleaned up');
    if (!roundTripOk) process.exitCode = 1;
  } catch (err) {
    console.error('[FAIL] round-trip write/read failed: ' + (err && err.message || err));
    process.exitCode = 1;
  }

  console.log('='.repeat(70));
  console.log(process.exitCode ? 'SQL CONNECTIVITY TEST: FAILED - see [FAIL] lines above' : 'SQL CONNECTIVITY TEST: OK - test_ap_kv/test_ap_sets exist and are reachable+writable from here');
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('Script crashed:', err); process.exit(1); });
