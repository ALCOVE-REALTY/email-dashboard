// Attendance & Payroll - pilot_ap_* READ-ONLY connectivity check
// (2026-12-17, direct instruction, safety-critical correction).
//
// WHY THIS EXISTS: an earlier draft checklist suggested re-running
// scripts/ap-real-sql-suite-runner.js against pilot_ap_ "to confirm
// connectivity" once the pilot's post-deploy checks need it. That is
// DANGEROUS and must NEVER be done - that runner's suites genuinely
// INSERT/UPDATE/DELETE real test data (by design, that's what a test
// suite does) and would corrupt/destroy real pilot employee data. The
// runner itself already hard-refuses any prefix other than "test_ap_"
// (scripts/ap-real-sql-suite-runner.js main(), confirmed: `if (prefix
// !== 'test_ap_') return fail(...)`, the very first thing it does,
// before any suite spawns or any cleanup runs) - that guard already
// existed and was re-verified, not newly added here.
//
// What was actually missing: a genuinely separate, read-only way to
// prove pilot_ap_ connectivity post-deploy. This script does exactly
// that and NOTHING else:
//   - SELECT 1 (proves the connection + credentials work at all)
//   - for each of the 6 genuinely-wired tables + 4 reporting views +
//     pilot_ap_kv/pilot_ap_sets (the KV adapter's own 2 tables): confirm
//     it exists (information_schema.TABLES/VIEWS), report a row count
//   - that's it. ZERO INSERT/UPDATE/DELETE/CREATE/ALTER/DROP statements
//     exist anywhere in this file - every single SQL statement below is
//     a SELECT. A table reported "missing" is informational only (e.g.
//     before ap-pilot-full-schema-setup.js has been run yet) - this
//     script never tries to create/fix anything itself.
//
// Hard-locked to pilot_ap_ only (same structural guard as every other
// real SQL script in this app) - but this script's own safety does NOT
// depend on that guard alone: even pointed at test_ap_/ap_ by a future
// bug, every statement here is still a read-only SELECT, so there is no
// destructive action this script could ever take against any prefix.
//
// Run (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   $env:AP_PILOT_MODE='1'; $env:AP_DB_TABLE_PREFIX='pilot_ap_'; node scripts/ap-pilot-sql-connectivity-check.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

// The 6 originally-wired tables (see ap-pilot-full-schema-setup.js's own
// header for the full "confirmed by reading every real require() site"
// audit trail), plus 2026-12's real additions once each got its own real
// client wiring - profile_photos (ess-one-app, /api/attendx/photo) and
// push_subscriptions (feature/push-notifications) - plus the KV adapter's
// own 2 tables (created by ap-pilot-sql-setup.js, a separate, earlier
// script). NOT the ~20 remaining design-only tables with no live caller
// yet (ROADMAP's "SQL wiring before go-live" section).
const NORMALIZED_TABLES = ['punches', 'leave_requests', 'leave_request_trail', 'outdoor_requests', 'daily_attendance', 'audit', 'audit_outbox', 'profile_photos', 'push_subscriptions'];
const KV_TABLES = ['kv', 'sets']; // -> pilot_ap_kv / pilot_ap_sets
// BUG FIX (2026-12-17, direct instruction): this array used to hold the BARE
// base names ('v_daily_attendance' etc.) and pass them straight through as
// the real table name to query - but ap-pilot-full-schema-setup.js's own
// V() helper actually creates 'pilot_v_daily_attendance' (its comment said
// "already prefixed" while the literal strings here never were), so every
// view always reported [missing] even once correctly created. Each entry is
// now {label, real} - the bare label for the printed line, the real
// pilot_v_-prefixed name (matching V()'s own output exactly, hardcoded here
// for the same reason ap-pilot-full-schema-setup.js's V() and
// ap-new-sql-schema-setup.js's 'test_v_*' literals are both hardcoded: this
// script is hard-locked to pilot_ap_ only, so there is exactly one real
// prefix to target, never derived from AP_DB_TABLE_PREFIX generically).
const VIEWS = [
  { label: 'v_daily_attendance', real: 'pilot_v_daily_attendance' },
  { label: 'v_monthly_muster', real: 'pilot_v_monthly_muster' },
  { label: 'v_leave_summary', real: 'pilot_v_leave_summary' },
  { label: 'v_audit_readable', real: 'pilot_v_audit_readable' },
];

async function main() {
  console.log('='.repeat(70));
  console.log('AP pilot_ap_ READ-ONLY connectivity check - SELECT-only, zero writes, zero DDL');
  console.log('='.repeat(70));

  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const pilotModeOn = process.env.AP_PILOT_MODE === '1';
  const localStoreOn = process.env.AP_LOCAL_STORE === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (localStoreOn) return fail('AP_LOCAL_STORE=1 is set - this script is for the real pilot only. Unset AP_LOCAL_STORE.');
  if (!pilotModeOn) return fail('AP_PILOT_MODE is not "1" - set AP_PILOT_MODE=1 before running this.');
  if (prefix !== 'pilot_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only ever targets "pilot_ap_". Set AP_DB_TABLE_PREFIX=pilot_ap_.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local first.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let pool;
  try {
    const resolved = apSqlClient.resolveTablePrefix();
    if (resolved !== 'pilot_ap_') return fail('resolveTablePrefix() returned "' + resolved + '", not "pilot_ap_" - aborting.');
    pool = apSqlClient.getPool();
    await apSqlClient.pingWithRetry();
    console.log('[ok] SELECT 1 succeeded - connected to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE + ' (prefix: pilot_ap_)');
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  async function reportTable(label, realName) {
    try {
      const [existsRows] = await pool.query(
        'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t',
        { t: realName }
      );
      if (!existsRows[0].n) { console.log('[missing] ' + label + ' (`' + realName + '`) - not created yet'); return; }
      const [countRows] = await pool.query('SELECT COUNT(*) AS n FROM `' + realName + '`');
      console.log('[ok] ' + label + ' (`' + realName + '`) - ' + countRows[0].n + ' row(s)');
    } catch (err) {
      console.log('[FAIL] ' + label + ' (`' + realName + '`) - ' + (err && err.message || err));
    }
  }

  async function reportView(label, realName) {
    try {
      const [existsRows] = await pool.query(
        'SELECT COUNT(*) AS n FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t',
        { t: realName }
      );
      if (!existsRows[0].n) { console.log('[missing] ' + label + ' (`' + realName + '`) - not created yet'); return; }
      const [countRows] = await pool.query('SELECT COUNT(*) AS n FROM `' + realName + '`');
      console.log('[ok] ' + label + ' (`' + realName + '`) - ' + countRows[0].n + ' row(s)');
    } catch (err) {
      console.log('[FAIL] ' + label + ' (`' + realName + '`) - ' + (err && err.message || err));
    }
  }

  console.log('-'.repeat(70));
  console.log('Normalized tables (from ap-pilot-full-schema-setup.js):');
  for (const base of NORMALIZED_TABLES) await reportTable(base, apSqlClient.tableName(base));

  console.log('-'.repeat(70));
  console.log('KV adapter tables (from ap-pilot-sql-setup.js):');
  for (const base of KV_TABLES) await reportTable('pilot_ap_' + base, apSqlClient.tableName(base));

  console.log('-'.repeat(70));
  console.log('Reporting views (from ap-pilot-full-schema-setup.js):');
  for (const v of VIEWS) await reportView(v.label, v.real);

  console.log('='.repeat(70));
  console.log('Done - read-only, zero writes made. A "missing" line just means that table/view has not been created yet (run the relevant setup script); it is NOT a connectivity failure.');
}

main().catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; });
