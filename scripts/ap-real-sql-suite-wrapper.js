// Attendance & Payroll - real-SQL suite wrapper (2026-12, pilot-readiness
// round). Runs ONE existing check-attendance-payroll-*.js suite file
// (named in argv[2]) against REAL MySQL test_ap_* tables instead of the
// usual fake in-memory Upstash store, with NO EDITS to testBootstrap.js
// (the shared, safety-critical file every test in this whole app relies
// on) and NO EDITS to the target suite file itself.
//
// Why this works: testBootstrap.js unconditionally deletes
// process.env.AP_LOCAL_STORE at its own MODULE TOP LEVEL (runs once,
// the very first time it's require()'d in this process) - this is
// deliberate, structural safety (see that file's own comment). Every
// target suite's own `require('./testBootstrap')` line normally triggers
// that wipe itself. Here, THIS wrapper requires testBootstrap FIRST
// (triggering the one-time wipe immediately, before anything else has a
// chance to depend on AP_LOCAL_STORE), THEN re-sets AP_LOCAL_STORE=1
// itself - exactly the same technique scripts/check-attendance-payroll-
// local-store.js already uses for its own, narrower purpose (see that
// file's "process.env.AP_LOCAL_STORE = '1'" line). Node's require()
// cache means the target suite's OWN later `require('./testBootstrap')`
// line returns the cached module without re-running the wipe - so
// AP_LOCAL_STORE survives into its real work. setupTestEnvironment()
// itself never touches AP_LOCAL_STORE (confirmed by reading it) - only
// the one-time top-level code does.
//
// Everything else testBootstrap.js protects (the real Upstash/Redis
// path, the looksLikeLiveStore() refusal, the fake-Upstash-server
// isolation for every OTHER ap_* store that doesn't go through
// AP_KV_SQL_ENABLED) is completely UNTOUCHED by this - this wrapper only
// ever affects whether apSqlClient.js's own resolveTablePrefix() guard
// accepts "test_ap_" as a valid prefix (it requires AP_LOCAL_STORE=1),
// and apSqlClient.js's own guard logic independently still refuses
// anything other than exactly "test_ap_" here (see its own
// resolveTablePrefix comment) - this wrapper cannot be used to reach
// pilot_ap_* or ap_* (production) by accident.
//
// Usage: node scripts/ap-real-sql-suite-wrapper.js <suite-file-name>
// Requires AP_DB_TABLE_PREFIX=test_ap_ and AP_KV_SQL_ENABLED=1 already
// set in this process's own environment (by the driver script that
// spawns this), plus the real AP_SQL_* credentials from .env.local.
const path = require('path');

const prefix = process.env.AP_DB_TABLE_PREFIX;
if (prefix !== 'test_ap_') {
  console.error('REFUSING: AP_DB_TABLE_PREFIX must be exactly "test_ap_" to use this wrapper - got: ' + prefix);
  process.exit(1);
}
if (process.env.AP_KV_SQL_ENABLED !== '1') {
  console.error('REFUSING: AP_KV_SQL_ENABLED must be "1" to use this wrapper.');
  process.exit(1);
}

const suiteName = process.argv[2];
if (!suiteName) {
  console.error('Usage: node scripts/ap-real-sql-suite-wrapper.js <suite-file-name>');
  process.exit(1);
}

// Triggers testBootstrap's one-time top-level wipe NOW, before anything
// else runs - then immediately undoes just the one line this wrapper
// needs, in THIS process's env, same technique check-attendance-payroll-
// local-store.js already uses.
require('./testBootstrap');
process.env.AP_LOCAL_STORE = '1';

// The target suite's own file ends with `process.exit(...)` in a
// `.finally()` - requiring it runs its whole body, including that exit,
// exactly as if it had been invoked directly via `node <file>`.
require(path.join(__dirname, suiteName));
