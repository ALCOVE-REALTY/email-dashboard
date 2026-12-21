// Attendance & Payroll - static regression guard (2026-12-15, direct
// instruction, after a real incident): every script in scripts/ that can
// open a real MySQL connection via apSqlClient must gate that connection
// on apSqlClient.isSqlTestModeEnabled() (AP_SQL_TEST_MODE=1), NEVER on
// AP_LOCAL_STORE==='1' alone - AP_LOCAL_STORE is ambiently true in normal
// local dev (persisted in .env.local for everyday work), so using it as a
// real-SQL opt-in means an ordinary local gate run can silently connect to
// the real shared MySQL server. This is exactly what happened: 5 new SQL
// suites (comp-off/daily-attendance-recompute/device-bindings/face-
// registrations/views) plus 8 pre-existing ones used the stale pattern;
// fixed in the same round this guard was added, so this suite should stay
// green from here on - if it ever goes red, a new/edited script
// reintroduced the stale pattern and must be fixed the same way (move the
// apSqlClient require up, gate on isSqlTestModeEnabled() instead).
//
// Deliberately a pure text/AST-free static scan (no real connection, no
// credentials needed, instant) - this is a lint-shaped guard, not an
// integration test.
const fs = require('fs');
const path = require('path');

const SCRIPTS_DIR = path.join(__dirname);
const SELF = path.basename(__filename);

// Files that legitimately reference both AP_LOCAL_STORE and AP_SQL_HOST
// without the anti-pattern - each with its own one-line reason, so a
// reviewer can see why it's exempt rather than just trusting a bare list.
const KNOWN_SAFE = {
  'ap-pilot-sql-setup.js': 'requires AP_LOCAL_STORE to be OFF (refuses if it is "1") - the opposite of using it as an opt-in; pilot is a third, distinct context from local/test, per apSqlClient.js\'s own comments.',
  'ap-pilot-full-schema-setup.js': 'same shape as ap-pilot-sql-setup.js above - requires AP_PILOT_MODE=1 AND AP_LOCAL_STORE OFF, hard-locked to refuse any AP_DB_TABLE_PREFIX other than pilot_ap_ (never production ap_, per direct instruction) - idempotent CREATE TABLE IF NOT EXISTS / CREATE OR REPLACE VIEW only, never drops/truncates/overwrites existing data.',
  'ap-real-sql-suite-runner.js': 'orchestrator - sets AP_SQL_TEST_MODE for its spawned children and gates its OWN run on AP_KV_SQL_ENABLED, never consumes AP_LOCAL_STORE as an opt-in itself.',
  'ap-cleanup-test-sql.js': 'same orchestrator shape as ap-real-sql-suite-runner.js - gates on AP_KV_SQL_ENABLED, never AP_LOCAL_STORE.',
  'ap-migrate-holidays-to-sql.js': 'SUPERSEDED/not on the real migration path (own header notice) - one-time reference script with its own AP_MIGRATE_PRODUCTION_CONFIRM safety convention, not the test-mode-gating convention this guard checks.',
  'ap-audit-schema-setup.js': 'deliberately prefix-generic (test_ap_/pilot_ap_/ap_ all safe) - same shape as ap-pilot-sql-setup.js above: relies on apSqlClient.resolveTablePrefix()\'s own structural guard (refuses any invalid/mismatched prefix) instead of a test-mode-only gate, because both tables it creates are brand new (never existed anywhere before), so a CREATE TABLE IF NOT EXISTS against them carries zero data-loss risk even in production - there is no existing table or row either statement could ever touch.',
  'ap-pilot-punches-diag.js': 'same shape as ap-pilot-sql-connectivity-check.js directly above - requires AP_PILOT_MODE=1 AND AP_LOCAL_STORE OFF, hard-locked to pilot_ap_ only, and every SQL statement in the file is a SELECT (information_schema + counts + latest rows/key NAMES) - zero INSERT/UPDATE/DELETE/DDL, no credentials or KV values printed, so there is no destructive action it could take against any prefix even if the guard were bypassed.',
  'ap-pilot-sql-connectivity-check.js': 'same shape as ap-pilot-sql-setup.js/ap-pilot-full-schema-setup.js above - requires AP_PILOT_MODE=1 AND AP_LOCAL_STORE OFF, hard-locked to pilot_ap_ only - AND, independent of that guard, every single SQL statement in this file is a SELECT (information_schema existence checks + row counts) - zero INSERT/UPDATE/DELETE/DDL anywhere, so there is no destructive action this script could take against any prefix even if the guard were somehow bypassed.',
  'ap-profile-photo-sql-setup.js': 'same shape as ap-audit-schema-setup.js above - deliberately prefix-generic (test_ap_/pilot_ap_/ap_ all safe), relies on apSqlClient.resolveTablePrefix()\'s own structural guard instead of a test-mode-only gate, because the single table it creates ({prefix}profile_photos) is brand new (never existed anywhere before) - its one statement is CREATE TABLE IF NOT EXISTS, zero INSERT/UPDATE/DELETE/DDL against any existing table or row.',
  'ap-push-sql-setup.js': 'same shape as ap-profile-photo-sql-setup.js above (2026-12, feature/push-notifications) - deliberately prefix-generic (test_ap_/pilot_ap_/ap_ all safe), relies on apSqlClient.resolveTablePrefix()\'s own structural guard instead of a test-mode-only gate, because the single table it creates ({prefix}push_subscriptions) is brand new (never existed anywhere before) - its one statement is CREATE TABLE IF NOT EXISTS, zero INSERT/UPDATE/DELETE/DDL against any existing table or row. Per the Owner\'s own instruction this agent only ever ran it against test_ap_ - pilot_ap_/ap_ need the Owner\'s explicit sign-off + a backup first, done separately.'
};

let fail = 0;
const failures = [];

function scan() {
  const files = fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith('.js') && f !== SELF);
  for (const file of files) {
    if (KNOWN_SAFE[file]) continue;
    const full = path.join(SCRIPTS_DIR, file);
    const src = fs.readFileSync(full, 'utf8');

    const usesApSqlClient = /attendancePayroll\/sql\/apSqlClient/.test(src);
    if (!usesApSqlClient) continue; // doesn't touch real SQL at all - out of scope

    const usesStaleGate = /AP_LOCAL_STORE\s*===\s*['"]1['"]/.test(src);
    const touchesRealHost = /AP_SQL_HOST/.test(src);
    const callsIsSqlTestModeEnabled = /isSqlTestModeEnabled\s*\(/.test(src);

    if (usesStaleGate && touchesRealHost) {
      fail++;
      failures.push(file + ' - uses "AP_LOCAL_STORE === \'1\'" alongside AP_SQL_HOST (looks like a real-SQL opt-in gate). AP_LOCAL_STORE is ambiently true in normal local dev - use apSqlClient.isSqlTestModeEnabled() (AP_SQL_TEST_MODE=1) instead.');
      continue;
    }
    if (touchesRealHost && !callsIsSqlTestModeEnabled) {
      fail++;
      failures.push(file + ' - references AP_SQL_HOST (looks like it conditionally attempts a real connection) but never calls apSqlClient.isSqlTestModeEnabled() anywhere - add that check before attempting a real connection, or add this file to KNOWN_SAFE in this guard with a one-line reason if it is genuinely exempt.');
    }
  }
}

scan();

console.log('='.repeat(70));
console.log('AP SQL test-mode gating guard - scripts/ scan');
console.log('='.repeat(70));
if (fail === 0) {
  console.log('[ok] every scripts/*.js file that touches apSqlClient gates its real connection on isSqlTestModeEnabled(), never on AP_LOCAL_STORE alone');
} else {
  for (const f of failures) console.log('[FAIL]', f);
}
console.log((fail === 0 ? 1 : 0) + '/1 passed, 0 skipped');
process.exitCode = fail === 0 ? 0 : 1;
