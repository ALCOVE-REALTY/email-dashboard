// Attendance & Payroll - test_ap_* data cleanup (2026-12, pilot-readiness
// round). Run after scripts/ap-real-sql-suite-runner.js to clear out
// every row the real-SQL suite run left behind.
//
// 2026-12-15 fix: this used to hardcode just test_ap_kv/test_ap_sets (the
// 2 original generic-KV-adapter tables) - every later-added normalized
// table (punches, leave_requests, outdoor_requests, comp_off,
// face_registrations, daily_attendance, device_bindings, audit,
// holidays, ...) was silently NEVER cleaned, so leftover rows from one
// real-SQL run could collide with the NEXT run's fixed test fixtures -
// same class of bug as the earlier WFH/outdoor-access test-fixture
// finding this round. Fixed by discovering every test_ap_* table from
// information_schema.TABLES at run time instead of a hand-maintained
// list, so a future new table is covered automatically, with no second
// place to remember to update.
//
// DELETE FROM only (never DROP TABLE / TRUNCATE) - the tables themselves
// stay, only their rows are cleared. Refuses outright unless
// AP_DB_TABLE_PREFIX=test_ap_, AP_KV_SQL_ENABLED=1, and real AP_SQL_*
// credentials are present - the exact same guard every other real-SQL
// script in this app uses, so this can never reach pilot_ap_* or ap_*
// (production) even by a copy-paste mistake; the information_schema
// discovery itself is also hard-filtered to TABLE_NAME LIKE 'test\_ap\_%'
// as a second, independent backstop.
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

  // Discover every test_ap_* table live (never a hand-maintained list - see
  // the 2026-12-15 fix note above). The LIKE pattern is a second,
  // independent backstop beyond the AP_DB_TABLE_PREFIX guard above: even if
  // that guard were somehow bypassed, this query itself can never name a
  // pilot_ap_*/ap_* (production) table.
  //
  // 2026-12-15 fix: this used to have no TABLE_TYPE filter, so it also
  // discovered this feature's own test_v_* SQL VIEWS (test_v_daily_attendance,
  // test_v_monthly_muster, test_v_leave_summary, test_v_audit_readable -
  // docs/attendance-payroll/sql/, scripts/ap-new-sql-schema-setup.js) and then
  // attempted DELETE FROM on them below, which MySQL refuses for a
  // non-trivial view (ER_NON_UPDATEABLE_TABLE or similar). AND TABLE_TYPE =
  // 'BASE TABLE' restricts discovery to real tables only - a view's own
  // rows live in its underlying base table(s), which are cleaned directly,
  // so no cleanup coverage is lost by skipping the view itself.
  let tables;
  try {
    const [rows] = await pool.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'test\\_ap\\_%' AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME"
    );
    tables = rows.map((r) => r.name);
  } catch (err) {
    console.error('[FAIL] could not list test_ap_* tables: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  if (!tables.length) {
    console.log('[ok] no test_ap_* tables found - nothing to clean');
  } else {
    // FOREIGN_KEY_CHECKS=0 for the duration only - several test_ap_* tables
    // have real FK constraints between each other (e.g. shifts/policies/
    // assignments -> rule_versions) with no ON DELETE CASCADE, so deleting
    // in an arbitrary table order would otherwise fail on whichever table
    // is referenced by another. Scoped to this session only (reset to 1
    // in the finally block below, even on error) - never a lasting change
    // to the connection pool's other sessions.
    try {
      await pool.query('SET FOREIGN_KEY_CHECKS=0');
      for (const table of tables) {
        try {
          const [result] = await pool.query('DELETE FROM `' + table + '`');
          console.log('[ok] DELETE FROM ' + table + ' - ' + result.affectedRows + ' row(s) removed');
        } catch (err) {
          console.error('[FAIL] cleaning ' + table + ' failed: ' + (err && err.message || err));
          process.exitCode = 1;
        }
      }
    } finally {
      await pool.query('SET FOREIGN_KEY_CHECKS=1').catch(() => {});
    }
  }

  console.log('='.repeat(70));
  console.log(process.exitCode ? 'CLEANUP: FAILED - see [FAIL] lines above' : 'CLEANUP: OK - all ' + tables.length + ' test_ap_* table(s) are now empty');
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('Script crashed:', err); process.exit(1); });
