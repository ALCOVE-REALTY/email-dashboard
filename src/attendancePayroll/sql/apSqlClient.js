// Attendance & Payroll - MySQL driver (2026-12, direct instruction).
// NOT wired into any ap_*Service.js yet - this module only exists so the
// connection + table-prefix-guard logic is ready for a LATER, explicitly
// approved step (see docs/attendance-payroll/ROADMAP.md "SQL driver"
// section). The app itself keeps running on Upstash/local store
// (apStore.js) until that separate step happens.
//
// Same database (alcove_attendance) serves BOTH production (table prefix
// `ap_`) and local/test work (table prefix `test_ap_`) - IT confirmed no
// separate database will be provisioned. AP_DB_TABLE_PREFIX must be set
// explicitly in each environment's own env file; this module never
// silently guesses or defaults it. The hard guard below (structural, not
// just a comment) refuses to resolve a mismatched prefix for the running
// context - exactly the "Structural safety over prompts" convention
// already used elsewhere in this app (e.g. testBootstrap.js's
// looksLikeLiveStore, devLogin.js's own gate).
const apStore = require('../apStore');

const PRODUCTION_PREFIX = 'ap_';
const TEST_PREFIX = 'test_ap_';
// PILOT_PREFIX (2026-12, direct instruction - "Pilot SQL KV adapter-e
// alada prefix: pilot_ap_kv / pilot_ap_sets - Redis/Upstash/subh-store
// na"). A THIRD, distinct context from both local/test (AP_LOCAL_STORE=1,
// a disposable dev/CI run against test_ap_*) and production (ap_*) - the
// real pilot's 5-7 employees, against the SAME alcove_attendance
// database as production, in their own pilot_ap_* tables so pilot data
// never mixes with either the real production rows or a throwaway test
// run. Never combined with AP_LOCAL_STORE - pilot is real usage that
// must survive a restart, not a disposable test run.
const PILOT_PREFIX = 'pilot_ap_';

function isLocalOrTestContext() {
  return apStore.isLocalStoreEnabled();
}

function isPilotModeEnabled() {
  return process.env.AP_PILOT_MODE === '1';
}

// AP_SQL_TEST_MODE (2026-12, real-SQL pilot-readiness suite run) - a
// narrow, test-harness-only escape hatch. Many existing check-*.js
// suites legitimately flip AP_LOCAL_STORE true/false mid-run to test
// THEIR OWN local-vs-production behavior (e.g. "refuses outside
// AP_LOCAL_STORE") - forcing AP_LOCAL_STORE on for an entire suite run
// (an earlier approach, found live to break exactly those tests) is
// incompatible with that. This flag instead lets the test_ap_ prefix
// validate independent of AP_LOCAL_STORE's ambient value, ONLY when the
// configured prefix is exactly "test_ap_" (see resolveTablePrefix below)
// - every existing suite's own AP_LOCAL_STORE-flipping test keeps
// working exactly as before, and this can never widen what pilot_ap_/
// ap_ (production) will accept.
function isSqlTestModeEnabled() {
  return process.env.AP_SQL_TEST_MODE === '1';
}

// Pure, synchronous, no network/DB access - safe to call from a
// deterministic test with zero real connection ever made.
function resolveTablePrefix() {
  const configured = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  if (!configured) {
    throw new Error('AP_DB_TABLE_PREFIX is not configured - set it to "' + TEST_PREFIX + '" for local/test, "' + PILOT_PREFIX + '" for the pilot, or "' + PRODUCTION_PREFIX + '" for production.');
  }
  if (configured !== PRODUCTION_PREFIX && configured !== TEST_PREFIX && configured !== PILOT_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX must be exactly "' + PRODUCTION_PREFIX + '", "' + TEST_PREFIX + '", or "' + PILOT_PREFIX + '" - got: ' + configured);
  }
  const localOrTest = isLocalOrTestContext() || (isSqlTestModeEnabled() && configured === TEST_PREFIX);
  const pilot = isPilotModeEnabled();
  if (localOrTest && pilot) {
    throw new Error('AP_LOCAL_STORE=1 (local/test) and AP_PILOT_MODE=1 (pilot) cannot both be set - pilot is real usage that must survive a restart, never a disposable test run.');
  }
  if (localOrTest && configured !== TEST_PREFIX) {
    const label = configured === PRODUCTION_PREFIX ? ' (production)' : '';
    throw new Error('AP_DB_TABLE_PREFIX="' + configured + '"' + label + ' while AP_LOCAL_STORE=1 (local/test mode) - refusing to connect. Use "' + TEST_PREFIX + '" locally.');
  }
  if (pilot && configured !== PILOT_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX="' + configured + '" while AP_PILOT_MODE=1 (pilot mode) - refusing to connect. Use "' + PILOT_PREFIX + '" for the pilot.');
  }
  if (!localOrTest && !pilot && configured !== PRODUCTION_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX="' + configured + '" while NOT in local/test or pilot mode (production-like) - refusing to connect in what looks like production. Use "' + PRODUCTION_PREFIX + '" in production.');
  }
  return configured;
}

// e.g. tableName('punches') -> 'ap_punches' or 'test_ap_punches',
// depending on AP_DB_TABLE_PREFIX - never hand-build a table name
// elsewhere, so the guard above can never be bypassed by a typo'd
// literal string.
function tableName(baseName) {
  return resolveTablePrefix() + baseName;
}

let poolSingleton = null;
// Lazy singleton, matching apStore.js's own convention - no connection is
// ever opened at require() time, and the guard above always runs first,
// even if a caller only ever calls getPool() directly.
function getPool() {
  resolveTablePrefix();
  if (!poolSingleton) {
    const mysql = require('mysql2/promise');
    poolSingleton = mysql.createPool({
      host: process.env.AP_SQL_HOST,
      port: Number(process.env.AP_SQL_PORT || 3306),
      user: process.env.AP_SQL_USER,
      password: process.env.AP_SQL_PASSWORD,
      database: process.env.AP_SQL_DATABASE,
      waitForConnections: true,
      // Bumped 5 -> 20 (2026-12, SQL driver/migration round) per
      // docs/attendance-payroll/ROADMAP.md's own "SQL driver" note: 5 was a
      // never-load-tested placeholder, 20 is the recommended size for the
      // real 2-core/1GB-RAM production container, given punch writes must
      // never hold a connection across an async face-verify wait.
      connectionLimit: 20,
      namedPlaceholders: true,
      // Explicit (2026-12-17, live bug: ap-audit-schema-setup.js got
      // ETIMEDOUT twice over the office VPN tunnel while
      // ap-real-sql-suite-runner.js's 16 separate child-process
      // connections - same getPool()/mysql2 path, confirmed by reading
      // both, not guessed - all succeeded moments apart). mysql2's own
      // undocumented default varies by version; pinning it removes that
      // ambiguity and gives one attempt more room on a slow/congested
      // tunnel. Not a security control - purely how long a single TCP+
      // handshake attempt waits before giving up.
      connectTimeout: 20000,
      // Found live, 2026-12, strategy-pivot/generic-KV-adapter round, while
      // writing + empirically load-testing apKvSqlClient.js's set()'s own
      // nx-claim logic (see that file's own comment): mysql2 enables the
      // CLIENT_FOUND_ROWS protocol flag BY DEFAULT (confirmed by reading
      // mysql2's own lib/commands/client_handshake.js) - under that flag,
      // MySQL's own affectedRows for an `INSERT ... ON DUPLICATE KEY
      // UPDATE` reports 1 for BOTH a fresh insert AND a no-op update
      // (every assigned column evaluates back to its own current value),
      // never the documented 0-for-no-change - which silently made EVERY
      // simultaneous nx claim on an already-held key look like a "win".
      // `-FOUND_ROWS` restores the plain, documented affectedRows
      // semantics (0 no-op / 1 inserted / 2 updated) this driver's own
      // nx-claim and any other "did my write actually change anything"
      // check needs to be correct - confirmed empirically (not just read
      // about) against a real, disposable local MySQL instance; see this
      // round's final report. `INSERT IGNORE`/`DELETE`'s own affectedRows
      // (used elsewhere in this driver, e.g. sadd/srem/
      // bulkInsertForMigration) are unaffected either way - verified
      // alongside this same fix, not assumed.
      flags: '-FOUND_ROWS'
    });
    // AP_SQL_LOG_LATENCY=1 (2026-12-15, real-SQL pilot-readiness round -
    // fixes the 5 new normalized-table services showing "0 SQL calls" in
    // ap-real-sql-suite-runner.js's own count, since they call
    // pool.query() directly and never went through apKvSqlClient.js's own
    // per-method wrapper). Centralized here at the single lowest layer
    // every SQL service shares, so it covers every caller, present and
    // future, with exactly one log line per real round trip - no
    // double-counting (apKvSqlClient.js's own former per-method wrapper
    // was removed in the same change, since it wrapped the same
    // underlying pool.query() calls this now covers). Zero effect, zero
    // overhead shape-wise when unset - the pool's own query method is
    // left completely untouched.
    if (process.env.AP_SQL_LOG_LATENCY === '1') {
      const rawQuery = poolSingleton.query.bind(poolSingleton);
      poolSingleton.query = async function (...args) {
        const startedAt = process.hrtime.bigint();
        try {
          return await rawQuery(...args);
        } finally {
          const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
          const sqlText = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].sql) || '';
          console.log('[ap-sql-latency] query(' + JSON.stringify(String(sqlText).slice(0, 60)) + ') ' + ms.toFixed(1) + 'ms');
        }
      };
    }
  }
  return poolSingleton;
}

// Test-only reset so a suite can re-exercise the lazy-singleton/guard
// logic across multiple scenarios without process restarts.
function resetForTests() {
  poolSingleton = null;
}

// Shared "prove the connection actually works" check for every one-off
// setup script (ap-audit-schema-setup.js, ap-pilot-sql-setup.js,
// ap-pilot-full-schema-setup.js, ap-new-sql-schema-setup.js) - all 4
// already called getPool() directly (confirmed by reading each; there
// was never a second/different connection path, despite how a single
// transient ETIMEDOUT on an otherwise-working tunnel can look from the
// outside). What was actually missing is retry: ap-real-sql-suite-runner.js
// gets 16-17 independent fresh connection attempts (one per spawned
// child process) and only needs ANY of them to land; a lone setup
// script gets exactly one attempt, so a single bad moment on the office
// VPN tunnel fails the whole run. sleepFn is injectable so tests never
// actually wait real seconds.
// queryFn is test-only injection (default calls the real pool) - keeps
// this file's own dedicated test suite's documented "zero real DB
// calls" guarantee intact, since getPool() is then never reached at all.
async function pingWithRetry({ attempts = 3, delayMs = 3000, sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)), queryFn } = {}) {
  const runQuery = queryFn || (() => getPool().query('SELECT 1'));
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      await runQuery();
      return;
    } catch (err) {
      lastErr = err;
      if (i < attempts) await sleepFn(delayMs);
    }
  }
  throw lastErr;
}

module.exports = {
  resolveTablePrefix, tableName, getPool, pingWithRetry, resetForTests, isPilotModeEnabled, isSqlTestModeEnabled,
  PRODUCTION_PREFIX, TEST_PREFIX, PILOT_PREFIX
};
