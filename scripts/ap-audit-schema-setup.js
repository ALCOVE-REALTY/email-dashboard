// Attendance & Payroll - audit-to-SQL mirror schema setup (2026-12,
// direct instruction: "sob attendance-payroll audit event SQL-e jak,
// pilot_ap_ ar production ap_ dutotei, pilot-gate na").
//
// Creates 2 tables, byte-identical to docs/attendance-payroll/sql/
// 001_schema.sql's own section 19 design (`audit`) plus a new
// `audit_outbox` (this round's durable-retry queue, not previously
// designed anywhere - see apAuditOutboxService.js's own header):
//   - `audit`        - ap_audit's own real table (found live, 2026-12:
//                      this was DESIGNED in 001_schema.sql but NEVER
//                      actually provisioned by any runnable script, on
//                      test_ap_ OR pilot_ap_/ap_ - a real, pre-existing
//                      gap, not introduced tonight. apAuditSqlService.js
//                      and coLedgerService.js's earlier comp-off mirror
//                      (commit dba0168) could never have actually
//                      written a row anywhere until this script runs.
//   - `audit_outbox` - this round's own durable-retry table.
//
// Unlike scripts/ap-new-sql-schema-setup.js (deliberately LOCKED to
// test_ap_ only, by an earlier, separate decision about 3 DIFFERENT,
// already-operational tables with real pilot data at risk), this script
// is prefix-GENERIC from the start and safe to run against ANY of
// test_ap_/pilot_ap_/ap_: both tables here are BRAND NEW (never created
// anywhere before, by the gap above), so a CREATE TABLE IF NOT EXISTS
// against them carries no data-loss risk even in production - there is
// no existing table or row either statement could ever touch. Idempotent
// and additive only (CREATE TABLE IF NOT EXISTS) - safe to re-run.
//
// PILOT NOTE (2026-12-17): scripts/ap-pilot-full-schema-setup.js (the
// single pilot_ap_-only script covering every genuinely-wired table, per
// direct instruction) ALSO creates these same 2 tables, byte-identical -
// for the pilot specifically, run THAT script instead (it's the one real
// command the pilot go-live checklist uses). This script remains the
// right one for test_ap_ (already used this round) and, later, the real
// production ap_ migration (ROADMAP B8) - running both against the same
// prefix is harmless either way (idempotent, identical definitions).
//
// Run (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   test:       $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; node scripts/ap-audit-schema-setup.js
//   production: $env:AP_DB_TABLE_PREFIX='ap_'; node scripts/ap-audit-schema-setup.js   (run with NODE_ENV=production, matching every other production SQL step in this app)
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP audit-to-SQL schema setup - `audit` + `audit_outbox` tables, prefix-generic');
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

  const auditTable = apSqlClient.tableName('audit');
  const outboxTable = apSqlClient.tableName('audit_outbox');

  const statements = [
    {
      label: auditTable + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${auditTable}\` (
        id            BIGINT AUTO_INCREMENT,
        \`at\`           DATETIME(3)  NOT NULL,
        \`group\`        VARCHAR(60)  NOT NULL,
        action        VARCHAR(60)  NOT NULL,
        source        VARCHAR(190) NULL,
        emp_code      VARCHAR(20)  NULL,
        before_json   JSON         NULL,
        after_json    JSON         NULL,
        extra_json    JSON         NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_audit_group_at (\`group\`, \`at\`),
        KEY idx_audit_emp_code (emp_code),
        KEY idx_audit_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: outboxTable + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${outboxTable}\` (
        id              BIGINT AUTO_INCREMENT,
        \`group\`          VARCHAR(60)  NOT NULL,
        action          VARCHAR(60)  NULL,
        source          VARCHAR(190) NULL,
        before_json     JSON         NULL,
        after_json      JSON         NULL,
        status          ENUM('pending','failed') NOT NULL DEFAULT 'pending',
        attempt_count   SMALLINT     NOT NULL DEFAULT 0,
        created_at      DATETIME(3)  NOT NULL,
        last_attempt_at DATETIME(3)  NULL,
        last_error      VARCHAR(500) NULL,
        check_source    VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_audit_outbox_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    }
  ];

  let anyFailed = false;
  for (const stmt of statements) {
    try {
      await pool.query(stmt.sql);
      console.log('[ok] ' + stmt.label + ' ready');
    } catch (err) {
      console.error('[FAIL] ' + stmt.label + ': ' + (err && err.message || err));
      anyFailed = true;
    }
  }

  if (anyFailed) { process.exitCode = 1; return; }
  console.log('='.repeat(70));
  console.log('Done - both tables ready under prefix "' + prefix + '". Safe to re-run any time.');
}

// Never exited on its own after success - mysql2's connection pool keeps
// an open TCP handle alive indefinitely (no pool.end() call), so Node's
// event loop never drains and the process hangs forever after printing
// "Done" until killed by hand (same gap found and fixed in
// ap-push-sql-setup.js, 2026-12). Fixed unconditionally regardless of
// success/failure.
main()
  .catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; })
  .finally(() => process.exit(process.exitCode || 0));
