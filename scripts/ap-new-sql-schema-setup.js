// Attendance & Payroll - A7 MySQL source-of-truth round (2026-12-15,
// direct instruction): one-time setup for the tables/views this round's
// SQL-agent work ADDED to docs/attendance-payroll/sql/001_schema_test.sql
// (test_ap_comp_off, test_ap_face_registrations, 2 new columns on
// test_ap_device_bindings, and the 4 reporting views) but never actually
// applied to a real database - every new SQL suite assumed the schema
// already existed and failed with ER_NO_SUCH_TABLE the first time it hit
// real MySQL (same incident this round's sql-test-mode-gating guard was
// built for).
//
// Idempotent, additive only (CREATE TABLE IF NOT EXISTS / CREATE OR
// REPLACE VIEW / ADD COLUMN IF NOT EXISTS) - safe to re-run; never drops
// or truncates anything; same shape as ap-pilot-sql-setup.js.
//
// LOCKED TO test_ap_/test_v_* ONLY FOR NOW (2026-12-15, direct
// instruction) - this script is written prefix-generic so the exact same
// logic can run against pilot_ap_/ap_ later, but that is explicitly a
// SEPARATE, future, explicit-OK step (needs a prior backup first, per
// standing Owner-data-safety rules) - the guard below refuses any other
// prefix outright, not a soft default.
//
// Gated the same way every other real-SQL script in this app is post the
// 2026-12-15 incident (apSqlClient.isSqlTestModeEnabled(), never
// AP_LOCAL_STORE - see check-attendance-payroll-sql-test-mode-gating.js).
//
// Run from the real office network, once IT confirms MySQL is reachable
// (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; node scripts/ap-new-sql-schema-setup.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

// Every statement below is written against the LITERAL test_ap_/test_v_
// names from 001_schema_test.sql - this script only ever runs with that
// exact prefix (see the ALLOWED_PREFIXES guard), so there is no runtime
// string-substitution of table names (which would risk a typo silently
// targeting the wrong table) - prefix-generic only in the sense that the
// SAME SOURCE FILE can be copied/extended for pilot_ap_/ap_ later, with
// its own literal statements and its own explicit sign-off, not by
// parameterizing this one.
const ALLOWED_PREFIXES = ['test_ap_']; // pilot_ap_/ap_ added later, explicit OK + backup first

// 2026-12-15 real-run finding: "ADD COLUMN IF NOT EXISTS" is NOT supported
// by every MySQL server this app targets (added only in MySQL 8.0.29+;
// rejected as a syntax error on older real MySQL/MariaDB) - it silently
// failed the real office-network run (ER_BAD_FIELD_ERROR downstream, since
// the columns were never actually added). Fixed by checking
// information_schema.COLUMNS first and only issuing a plain ALTER TABLE
// ADD COLUMN when the column doesn't already exist - portable to any
// MySQL-compatible server, same idempotent guarantee.
const COLUMN_ADDS = [
  { table: 'test_ap_device_bindings', column: 'last_login_at', ddl: 'DATETIME(3) NULL' },
  { table: 'test_ap_device_bindings', column: 'user_agent', ddl: 'VARCHAR(500) NULL' }
];

const STATEMENTS = [
  {
    label: 'test_ap_comp_off table',
    sql: `CREATE TABLE IF NOT EXISTS test_ap_comp_off (
      emp_code          VARCHAR(20)  NOT NULL,
      \`date\`            DATE         NOT NULL,
      days              DECIMAL(3,1) NOT NULL,
      why               VARCHAR(200) NULL,
      generated_at      DATETIME(3)  NOT NULL,
      status            ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
      decided_by        VARCHAR(190) NULL,
      decided_on        DATE         NULL,
      expires_at        DATE         NULL,
      auto              TINYINT(1)   NOT NULL DEFAULT 0,
      co_wfh_request_id VARCHAR(20)  NULL,
      check_source      VARCHAR(20)  NULL,
      PRIMARY KEY (emp_code, \`date\`),
      KEY idx_comp_off_status (status),
      KEY idx_comp_off_expires_at (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  },
  {
    label: 'test_ap_face_registrations table',
    sql: `CREATE TABLE IF NOT EXISTS test_ap_face_registrations (
      emp_code             VARCHAR(20)  NOT NULL,
      registered_at        DATETIME(3)  NULL,
      registered_by        VARCHAR(190) NULL,
      consent_by           VARCHAR(190) NULL,
      consent_at           DATETIME(3)  NULL,
      template_count       SMALLINT     NOT NULL DEFAULT 0,
      sface_template_count SMALLINT     NOT NULL DEFAULT 0,
      last_reset_at        DATETIME(3)  NULL,
      last_reset_by        VARCHAR(190) NULL,
      check_source         VARCHAR(20)  NULL,
      PRIMARY KEY (emp_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  },
  {
    label: 'test_ap_daily_attendance table (A7 earlier round - included here too in case it was never applied)',
    sql: `CREATE TABLE IF NOT EXISTS test_ap_daily_attendance (
      emp_code        VARCHAR(20)  NOT NULL,
      \`date\`          DATE         NOT NULL,
      shift_code      VARCHAR(20)  NULL,
      first_in        TIME         NULL,
      last_out        TIME         NULL,
      required_out    TIME         NULL,
      worked_hours    DECIMAL(5,2) NULL,
      status          VARCHAR(5)   NOT NULL,
      late            TINYINT(1)   NOT NULL DEFAULT 0,
      grace           TINYINT(1)   NOT NULL DEFAULT 0,
      half_day        TINYINT(1)   NOT NULL DEFAULT 0,
      late_min        SMALLINT     NULL,
      ot_hours        DECIMAL(5,2) NULL,
      comp_off_days   DECIMAL(3,1) NULL,
      comp_off_why    VARCHAR(200) NULL,
      leave_type      VARCHAR(10)  NULL,
      site            VARCHAR(150) NULL,
      rule_version_id VARCHAR(20)  NULL,
      computed_at     DATETIME(3)  NOT NULL,
      check_source    VARCHAR(20)  NULL,
      PRIMARY KEY (emp_code, \`date\`),
      KEY idx_daily_attendance_date (\`date\`),
      KEY idx_daily_attendance_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
  },
  {
    label: 'test_v_daily_attendance view',
    sql: `CREATE OR REPLACE VIEW test_v_daily_attendance AS
    SELECT
      d.emp_code, d.\`date\`, d.shift_code, d.first_in, d.last_out, d.required_out,
      d.worked_hours, d.status, d.late, d.grace, d.half_day, d.late_min, d.ot_hours,
      d.comp_off_days, d.comp_off_why, d.leave_type, d.site, d.rule_version_id,
      d.computed_at,
      (SELECT COUNT(*) FROM test_ap_punches p WHERE p.emp_code = d.emp_code AND p.shift_date = d.\`date\`) AS punch_count
    FROM test_ap_daily_attendance d`
  },
  {
    label: 'test_v_monthly_muster view',
    sql: `CREATE OR REPLACE VIEW test_v_monthly_muster AS
    SELECT
      emp_code,
      YEAR(\`date\`) AS \`year\`, MONTH(\`date\`) AS \`month\`,
      COUNT(*) AS days_recorded,
      SUM(status = 'P') AS present_days,
      SUM(status = 'HD') AS half_days,
      SUM(status = 'A') AS absent_days,
      SUM(status = 'MP') AS single_punch_days,
      SUM(status = 'WO') AS week_off_days,
      SUM(status = 'H') AS holiday_days,
      SUM(status = 'L') AS leave_days,
      SUM(status = 'WFH') AS wfh_days,
      SUM(late) AS late_count,
      SUM(grace) AS grace_count,
      ROUND(SUM(worked_hours), 2) AS total_worked_hours,
      ROUND(SUM(ot_hours), 2) AS total_ot_hours,
      ROUND(SUM(comp_off_days), 2) AS total_comp_off_earned
    FROM test_ap_daily_attendance
    GROUP BY emp_code, YEAR(\`date\`), MONTH(\`date\`)`
  },
  {
    label: 'test_v_leave_summary view',
    sql: `CREATE OR REPLACE VIEW test_v_leave_summary AS
    SELECT
      emp_code, type,
      SUM(CASE WHEN status = 'Approved' THEN days ELSE 0 END) AS approved_days,
      SUM(CASE WHEN status = 'Pending' THEN days ELSE 0 END) AS pending_days,
      SUM(CASE WHEN status = 'Rejected' THEN days ELSE 0 END) AS rejected_days,
      SUM(CASE WHEN status = 'Cancelled' THEN days ELSE 0 END) AS cancelled_days,
      COUNT(*) AS request_count,
      MAX(applied_at) AS last_applied_at
    FROM test_ap_leave_requests
    GROUP BY emp_code, type`
  },
  {
    label: 'test_v_audit_readable view',
    sql: `CREATE OR REPLACE VIEW test_v_audit_readable AS
    SELECT
      id, \`at\`, \`group\`, action, source, emp_code,
      JSON_PRETTY(before_json) AS before_readable,
      JSON_PRETTY(after_json) AS after_readable,
      JSON_PRETTY(extra_json) AS extra_readable,
      check_source
    FROM test_ap_audit
    ORDER BY \`at\` DESC`
  }
];

async function main() {
  console.log('='.repeat(70));
  console.log('AP new-SQL-schema setup - test_ap_* ONLY (comp_off/face_registrations/device_bindings columns/4 views)');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (!ALLOWED_PREFIXES.includes(prefix)) return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only ever runs against ' + ALLOWED_PREFIXES.join('/') + ' right now. Set AP_DB_TABLE_PREFIX=test_ap_. (pilot_ap_/ap_ support is a separate, future, explicit-OK step - needs a prior backup first.)');
  if (!sqlTestModeOn) return fail('AP_SQL_TEST_MODE is not "1" - set AP_SQL_TEST_MODE=1 before running this (never AP_LOCAL_STORE - that flag is ambiently true in normal local dev).');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) before running this from the office network.');

  let pool;
  try {
    pool = apSqlClient.getPool();
    await apSqlClient.pingWithRetry();
  } catch (err) { return fail('could not open the pool: ' + err.message); }

  let okCount = 0;
  let failCount = 0;
  const totalCount = COLUMN_ADDS.length + STATEMENTS.length;

  for (const col of COLUMN_ADDS) {
    const label = col.table + '.' + col.column + ' column';
    try {
      const [rows] = await pool.query(
        'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t AND COLUMN_NAME = :c',
        { t: col.table, c: col.column }
      );
      if (rows[0].n > 0) {
        console.log('[ok]', label, '(already exists)');
        okCount++;
      } else {
        await pool.query('ALTER TABLE ' + col.table + ' ADD COLUMN ' + col.column + ' ' + col.ddl);
        console.log('[ok]', label, '(added)');
        okCount++;
      }
    } catch (err) {
      console.log('[FAIL]', label, '-', err.code || '', err.message);
      failCount++;
    }
  }

  for (const stmt of STATEMENTS) {
    try {
      await pool.query(stmt.sql);
      console.log('[ok]', stmt.label);
      okCount++;
    } catch (err) {
      console.log('[FAIL]', stmt.label, '-', err.code || '', err.message);
      failCount++;
    }
  }

  console.log('='.repeat(70));
  console.log(okCount + '/' + totalCount + ' statements applied (idempotent - safe to re-run), ' + failCount + ' failed');
  console.log('='.repeat(70));
  process.exitCode = failCount === 0 ? 0 : 1;
  try { await pool.end(); } catch (_) { /* best-effort */ }
}

main().catch((err) => { console.error('UNEXPECTED ERROR:', err); process.exitCode = 1; });
