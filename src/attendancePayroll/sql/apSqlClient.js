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

function isLocalOrTestContext() {
  return apStore.isLocalStoreEnabled();
}

// Pure, synchronous, no network/DB access - safe to call from a
// deterministic test with zero real connection ever made.
function resolveTablePrefix() {
  const configured = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  if (!configured) {
    throw new Error('AP_DB_TABLE_PREFIX is not configured - set it to "' + TEST_PREFIX + '" for local/test or "' + PRODUCTION_PREFIX + '" for production.');
  }
  if (configured !== PRODUCTION_PREFIX && configured !== TEST_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX must be exactly "' + PRODUCTION_PREFIX + '" or "' + TEST_PREFIX + '" - got: ' + configured);
  }
  const localOrTest = isLocalOrTestContext();
  if (localOrTest && configured === PRODUCTION_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX="' + PRODUCTION_PREFIX + '" (production) while AP_LOCAL_STORE=1 (local/test mode) - refusing to connect. Use "' + TEST_PREFIX + '" locally.');
  }
  if (!localOrTest && configured === TEST_PREFIX) {
    throw new Error('AP_DB_TABLE_PREFIX="' + TEST_PREFIX + '" (test) while NOT in local/test mode - refusing to connect in what looks like production. Use "' + PRODUCTION_PREFIX + '" in production.');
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
  }
  return poolSingleton;
}

// Test-only reset so a suite can re-exercise the lazy-singleton/guard
// logic across multiple scenarios without process restarts.
function resetForTests() {
  poolSingleton = null;
}

module.exports = {
  resolveTablePrefix, tableName, getPool, resetForTests,
  PRODUCTION_PREFIX, TEST_PREFIX
};
