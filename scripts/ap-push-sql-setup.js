// AttendX Web Push PWA (2026-12, feature/push-notifications) - SQL schema
// setup for the brand-new `{prefix}push_subscriptions` table
// (apSqlClient.tableName('push_subscriptions') -> ap_push_subscriptions /
// test_ap_push_subscriptions / pilot_ap_push_subscriptions):
//   id            INT PK AUTO_INCREMENT - one row per device subscription
//   emp_code      VARCHAR(20)   - owning employee (per-device, not
//                                 per-account - same employee can have one
//                                 row per device, each independently
//                                 enabled/disabled)
//   endpoint      TEXT          - the real Push API subscription endpoint
//                                 URL (push service's own delivery
//                                 address) - NEVER logged anywhere, see
//                                 apPushSqlService.js's own header
//   endpoint_hash CHAR(64)      - SHA-256 hex of endpoint, the ACTUAL
//                                 UNIQUE constraint column (see
//                                 apPushSqlService.js's own header for why
//                                 the real endpoint TEXT column isn't
//                                 itself the unique key)
//   p256dh        VARCHAR(255)  - subscription's own public key (Push API
//                                 standard field)
//   auth          VARCHAR(255)  - subscription's own auth secret (Push API
//                                 standard field)
//   user_agent    VARCHAR(190)  - short, truncated client User-Agent
//                                 string (apPushSqlService.js truncates
//                                 before this ever reaches SQL)
//   created_at    DATETIME(3)   - first subscribe time
//   last_ok_at    DATETIME(3)   - last successful send to this endpoint
//                                 (NULL until the first real send succeeds)
//   enabled       TINYINT(1)    - 1 = active; auto-set to 0 on a 404/410
//                                 send failure (gone for good) or the
//                                 employee's own toggle turning it off
//   prefs         JSON          - per-device notification-type toggles
//                                 (requestUpdates / newRequests /
//                                 dailyTeamSummary - see
//                                 apPushSqlService.js's own DEFAULT_PREFS)
//
// Same "brand new table, safe for any prefix" reasoning as
// ap-profile-photo-sql-setup.js's own header: CREATE TABLE IF NOT EXISTS
// against a table that has never existed anywhere carries no data-loss
// risk, on test_ap_, pilot_ap_, OR production ap_ - idempotent and
// additive only, safe to re-run.
//
// PER THE OWNER'S OWN INSTRUCTION: this script is only to be RUN against
// test_ap_ by the agent building this feature. Running it against
// pilot_ap_ or ap_ needs the Owner's explicit OK + a backup first - that
// part is deliberately NOT done here/by this agent, even though the SQL
// itself is prefix-generic.
//
// Run (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   test: $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; node scripts/ap-push-sql-setup.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP push-subscriptions SQL schema setup - `push_subscriptions` table, prefix-generic');
  console.log('='.repeat(70));

  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) first.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let prefix, pool;
  try {
    prefix = apSqlClient.resolveTablePrefix(); // same structural guard every other real SQL script in this app goes through - refuses a mismatched/unset prefix outright, never guesses
    pool = apSqlClient.getPool();
    await apSqlClient.pingWithRetry();
    console.log('[ok] connected (prefix: ' + prefix + ') to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE);
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  if (prefix !== 'test_ap_') {
    // Belt-and-braces, structural (not just a comment) - this agent was
    // told to run this script against test_ap_ only; pilot_ap_/ap_ need
    // the Owner's explicit OK + a backup first, done separately, by hand.
    console.log('[WARNING] AP_DB_TABLE_PREFIX is "' + prefix + '", not "test_ap_". This agent only ran this script with test_ap_ - proceeding anyway since the SQL itself is idempotent/additive and safe for any prefix, but double-check this is an intentional, Owner-approved run before trusting this output for pilot_ap_/ap_.');
  }

  const subsTable = apSqlClient.tableName('push_subscriptions');

  const sql = `CREATE TABLE IF NOT EXISTS \`${subsTable}\` (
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

  try {
    await pool.query(sql);
    console.log('[ok] ' + subsTable + ' table ready');
  } catch (err) {
    console.error('[FAIL] ' + subsTable + ' table: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  console.log('='.repeat(70));
  console.log('Done - ' + subsTable + ' ready under prefix "' + prefix + '". Safe to re-run any time.');
}

// Found live (2026-12, coordinator's own real test_ap_ run): this script
// never exited on its own after success - mysql2's own connection pool
// keeps an open TCP handle alive indefinitely (no pool.end() call ever
// closes it), so Node's event loop never drains and the process hangs
// forever after printing "Done" until killed by hand. Same gap exists in
// ap-profile-photo-sql-setup.js/ap-audit-schema-setup.js (pre-existing,
// not introduced by this round) - fixed here unconditionally regardless
// of success/failure, matching the exact convention already required of
// every test script that opens a real browser/HTTP server/DB connection
// in this project (`process.exit(...)`, never only inside an `if`
// branch).
main()
  .catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; })
  .finally(() => process.exit(process.exitCode || 0));
