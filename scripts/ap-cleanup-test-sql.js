// Attendance & Payroll - test_ap_* data cleanup (2026-12, pilot-readiness
// round). Run after scripts/ap-real-sql-suite-runner.js to clear out
// every row the real-SQL suite run left behind.
//
// DELETE FROM only (never DROP TABLE / TRUNCATE) - the tables themselves
// stay, only their rows are cleared, two statements total. Refuses
// outright unless AP_DB_TABLE_PREFIX=test_ap_, AP_KV_SQL_ENABLED=1, and
// real AP_SQL_* credentials are present - the exact same guard every
// other real-SQL script in this app uses, so this can never reach
// pilot_ap_* or ap_* (production) even by a copy-paste mistake.
//
// Run from the real office network:
//   $env:AP_KV_SQL_ENABLED='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
//   node scripts/ap-cleanup-test-sql.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP test_ap_* cleanup - DELETE FROM only, never DROP/TRUNCATE');
  console.log('='.repeat(70));

  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const kvSqlOn = process.env.AP_KV_SQL_ENABLED === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (prefix !== 'test_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only ever cleans "test_ap_" tables. Set AP_DB_TABLE_PREFIX=test_ap_.');
  if (!kvSqlOn) return fail('AP_KV_SQL_ENABLED is not "1" - set AP_KV_SQL_ENABLED=1.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let pool;
  try {
    pool = apSqlClient.getPool();
    await pool.query('SELECT 1');
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  for (const table of ['test_ap_kv', 'test_ap_sets']) {
    try {
      const [result] = await pool.query('DELETE FROM ' + table);
      console.log('[ok] DELETE FROM ' + table + ' - ' + result.affectedRows + ' row(s) removed');
    } catch (err) {
      console.error('[FAIL] cleaning ' + table + ' failed: ' + (err && err.message || err));
      process.exitCode = 1;
    }
  }

  console.log('='.repeat(70));
  console.log(process.exitCode ? 'CLEANUP: FAILED - see [FAIL] lines above' : 'CLEANUP: OK - test_ap_kv/test_ap_sets are now empty');
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('Script crashed:', err); process.exit(1); });
