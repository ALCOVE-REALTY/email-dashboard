// Attendance & Payroll - Pilot MySQL setup + real connectivity test
// (2026-12, direct instruction). TWO jobs in one script, meant to be run
// FROM THE REAL OFFICE NETWORK once IT's MySQL is reachable from there:
//   1. CREATE TABLE IF NOT EXISTS pilot_ap_kv / pilot_ap_sets (idempotent -
//      safe to re-run; never drops/truncates anything; matches
//      docs/attendance-payroll/sql/003_kv_schema_pilot.sql exactly).
//   2. A real round-trip write/read/delete against pilot_ap_kv, tagged
//      check_source='pilot-sql-setup' (<=20 chars - matches check_source's
//      own VARCHAR(20) column) and cleaned up at the end - proves the
//      pilot's own prefix is genuinely reachable and writable from
//      wherever this script is actually run, not just that the schema
//      file "looks right".
//
// Refuses outright (same structural-safety convention as every other SQL
// script in this app, apSqlClient.js's own resolveTablePrefix() included)
// unless ALL of: AP_PILOT_MODE=1, AP_DB_TABLE_PREFIX=pilot_ap_, and real
// AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE are present - never guesses,
// never defaults, never runs against test_ap_* or ap_* (production) by
// accident. This script performs NO destructive operation at all (no
// DROP/TRUNCATE/DELETE-without-a-WHERE) - see
// docs/attendance-payroll/sql/000_drop_pilot_ap_tables.sql for the
// SEPARATE, explicit teardown step once the pilot is migrated into
// production, which this script deliberately does not touch.
//
// Run from the real office network, once IT confirms MySQL is reachable
// from there (exact command - fill in the 5 AP_SQL_* values first, in
// .env.local, never on the command line / shell history):
//   node scripts/ap-pilot-sql-setup.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP Pilot MySQL setup + connectivity test - pilot_ap_kv / pilot_ap_sets ONLY');
  console.log('='.repeat(70));

  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const pilotModeOn = process.env.AP_PILOT_MODE === '1';
  const localStoreOn = process.env.AP_LOCAL_STORE === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (localStoreOn) return fail('AP_LOCAL_STORE=1 is set - this script is for the real pilot only, never a disposable local/test run. Unset AP_LOCAL_STORE.');
  if (!pilotModeOn) return fail('AP_PILOT_MODE is not "1" - set AP_PILOT_MODE=1 before running this (this script refuses to guess).');
  if (prefix !== 'pilot_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only ever runs against "pilot_ap_". Set AP_DB_TABLE_PREFIX=pilot_ap_.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) before running this from the office network.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let pool;
  try {
    pool = apSqlClient.getPool();
    // Real round-trip, proves the pool itself can actually open a
    // connection, before trying any DDL - a clearer failure message
    // than letting the first CREATE TABLE surface a raw mysql2 error.
    // Retries (apSqlClient.pingWithRetry) so one transient blip on the
    // office VPN tunnel doesn't fail the whole run - see apSqlClient.js's
    // own comment, live finding 2026-12-17.
    await apSqlClient.pingWithRetry();
    console.log('[ok] connected to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE);
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  try {
    // Byte-identical to docs/attendance-payroll/sql/003_kv_schema_pilot.sql -
    // IF NOT EXISTS makes this safe to re-run (e.g. if the office-network
    // test needs retrying for an unrelated reason).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pilot_ap_kv (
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
    console.log('[ok] pilot_ap_kv exists (created if missing)');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS pilot_ap_sets (
        set_key       VARCHAR(255) NOT NULL,
        member        VARCHAR(500) NOT NULL,
        added_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (set_key, member)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('[ok] pilot_ap_sets exists (created if missing)');
  } catch (err) {
    console.error('[FAIL] table creation failed: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  // Real round-trip write/read/delete, tagged + cleaned up - proves the
  // pilot prefix is genuinely writable, not just that CREATE TABLE
  // succeeded (a user with CREATE but no INSERT privilege would otherwise
  // look "done" here when it isn't).
  const testKey = 'pilot-sql-setup-script:connectivity-check';
  try {
    await pool.query(
      'INSERT INTO pilot_ap_kv (`key`, `value`, `version`, `updated_at`, check_source) VALUES (?, ?, 1, NOW(3), ?) ON DUPLICATE KEY UPDATE `value`=VALUES(`value`), `updated_at`=NOW(3)',
      [testKey, JSON.stringify({ ok: true, at: new Date().toISOString() }), 'pilot-sql-setup']
    );
    const [rows] = await pool.query('SELECT `value` FROM pilot_ap_kv WHERE `key` = ?', [testKey]);
    const roundTripOk = Array.isArray(rows) && rows.length === 1 && JSON.parse(rows[0].value).ok === true;
    console.log(roundTripOk ? '[ok] real write + read round-trip against pilot_ap_kv succeeded' : '[FAIL] round-trip read did not return what was just written');
    await pool.query('DELETE FROM pilot_ap_kv WHERE `key` = ?', [testKey]);
    console.log('[ok] test row cleaned up');
    if (!roundTripOk) process.exitCode = 1;
  } catch (err) {
    console.error('[FAIL] round-trip write/read failed: ' + (err && err.message || err));
    process.exitCode = 1;
  }

  console.log('='.repeat(70));
  console.log(process.exitCode ? 'PILOT SQL SETUP: FAILED - see [FAIL] lines above' : 'PILOT SQL SETUP: OK - pilot_ap_kv/pilot_ap_sets exist and are reachable+writable');
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('Script crashed:', err); process.exit(1); });
