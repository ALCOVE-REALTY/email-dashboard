// Attendance & Payroll - pilot_ap_* FULL schema setup (2026-12-17, direct
// instruction): one script, one command, that creates every pilot_ap_*
// table + view the REAL app code actually writes to today, plus the new
// audit_outbox table - so the pilot's normalized SQL mirror (punches,
// leave/WFH/OD, daily attendance, audit trail) genuinely has real data
// from day one, and the existing apPilotSqlBackupService.js's daily
// backup (which already defensively checks for all 11 "normalized"
// table names, see its own NORMALIZED_TABLES comment) starts actually
// capturing them with ZERO further code change needed there.
//
// SCOPE, deliberately narrow (direct instruction, 2026-12-17): only the
// 6 tables genuinely wired into live app code, confirmed by reading every
// real require() site, not guessed:
//   - punches              (punchService.js)
//   - leave_requests       (leaveRequestService.js)
//   - leave_request_trail  (leaveRequestService.js, FK child of leave_requests)
//   - outdoor_requests     (outdoorRequestService.js)
//   - daily_attendance     (apDailyAttendanceRecomputeService.js, wired into
//                            coLedgerService/leaveRequestService/
//                            outdoorRequestService/punchService/ruleVersionEngine)
//   - audit                (apAuditMirrorHook.js, 2026-12-16)
//   - audit_outbox         (apAuditOutboxService.js, 2026-12-16, this round's own new table)
// plus their 4 reporting views (v_daily_attendance/v_monthly_muster/
// v_leave_summary/v_audit_readable - now buildable for the first time,
// since 001_schema.sql's own "NO PILOT-PREFIXED TWIN" note explained this
// was previously blocked on the normalized pilot_ap_* tables not existing
// at all - that blocker is what this script resolves).
//
// EXPLICITLY NOT created here (confirmed, by reading every real
// require() site, to have ZERO live callers today - see docs/
// attendance-payroll/ROADMAP.md's new "SQL wiring before go-live" section
// for the authoritative, itemized status of each): comp_off, device_
// bindings (+ device_owners), face_registrations, holidays, rule_
// versions, shifts, shift_policies, shift_assignments, office_locations,
// section_access, payroll_* (6 tables), otp_codes, onetime_codes, emp_
// session_epochs, punch_blocks, punch_face_locks, salary_revisions,
// leave_types, leave_ledger, co_approvals, department_overlays_legacy -
// all either explicitly deferred (comp_off is ROADMAP C24) or pure
// design-only with no real write path yet. Creating them today would
// just be empty tables nothing writes to - adding each one is a single,
// mechanical follow-up to this same script once (and only once) its own
// SQL service is actually wired into real app code, never before.
//
// HARD-LOCKED to pilot_ap_ ONLY (direct instruction: "ap_ production-e
// kokhono na") - refuses outright for any other prefix, including
// production ap_. Idempotent, additive only (CREATE TABLE IF NOT EXISTS /
// CREATE OR REPLACE VIEW) - NEVER drops, truncates, or overwrites a
// single existing row; safe to re-run any number of times. Every
// constraint name is pilot_ap_-prefixed (not the bare "fk_..." name
// 001_schema_test.sql's own test_ap_ tables already use in this SAME
// shared alcove_attendance database) to avoid any name collision.
//
// Run from the real office network, once IT confirms MySQL is reachable
// from there (fill in the 5 AP_SQL_* values first, in .env.local, never
// on the command line / shell history):
//   $env:AP_PILOT_MODE='1'; $env:AP_DB_TABLE_PREFIX='pilot_ap_'; node scripts/ap-pilot-full-schema-setup.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP pilot full schema setup - pilot_ap_* ONLY (punches/leave/outdoor/daily_attendance/audit/audit_outbox + 4 views)');
  console.log('='.repeat(70));

  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const pilotModeOn = process.env.AP_PILOT_MODE === '1';
  const localStoreOn = process.env.AP_LOCAL_STORE === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (localStoreOn) return fail('AP_LOCAL_STORE=1 is set - this script is for the real pilot only, never a disposable local/test run. Unset AP_LOCAL_STORE.');
  if (!pilotModeOn) return fail('AP_PILOT_MODE is not "1" - set AP_PILOT_MODE=1 before running this (this script refuses to guess).');
  if (prefix !== 'pilot_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this script only EVER runs against "pilot_ap_" (never production "ap_", per direct instruction). Set AP_DB_TABLE_PREFIX=pilot_ap_.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) first.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let pool;
  try {
    const resolved = apSqlClient.resolveTablePrefix(); // same structural guard every other real SQL script in this app goes through
    if (resolved !== 'pilot_ap_') return fail('resolveTablePrefix() returned "' + resolved + '", not "pilot_ap_" - aborting before any DDL.');
    pool = apSqlClient.getPool();
    await apSqlClient.pingWithRetry();
    console.log('[ok] connected to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE + ' (prefix: pilot_ap_)');
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  const T = (base) => apSqlClient.tableName(base); // -> 'pilot_ap_' + base
  const V = (base) => 'pilot_v_' + base; // view naming mirrors test_v_*'s own "v_ prefix, not ap_v_" convention

  const TABLE_STATEMENTS = [
    {
      label: T('punches') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('punches')}\` (
        id                     VARCHAR(20)  NOT NULL,
        emp_code               VARCHAR(20)  NOT NULL,
        type                   ENUM('IN','OUT') NOT NULL,
        server_ts              DATETIME(3)  NOT NULL,
        shift_date             DATE         NOT NULL,
        lat                    DECIMAL(9,6) NOT NULL,
        lng                    DECIMAL(9,6) NOT NULL,
        accuracy_m             SMALLINT     NULL,
        mode                   VARCHAR(10)  NOT NULL,
        office_id              VARCHAR(20)  NULL,
        distance_m             SMALLINT     NULL,
        outdoor_access_id      VARCHAR(20)  NULL,
        duty                   VARCHAR(200) NULL,
        site                   VARCHAR(150) NULL,
        face_score             SMALLINT     NULL,
        face_dist              DECIMAL(6,3) NULL,
        live_score             DECIMAL(5,3) NULL,
        liveness_mode          VARCHAR(12)  NULL,
        challenge_direction    VARCHAR(5)   NULL,
        challenge_passed       TINYINT(1)   NULL,
        spoof_suspected        TINYINT(1)   NOT NULL DEFAULT 0,
        frame_consistency_max  DECIMAL(6,3) NULL,
        client_timestamp       DATETIME(3)  NULL,
        check_source           VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_${T('punches')}_emp_shiftdate (emp_code, shift_date),
        KEY idx_${T('punches')}_server_ts (server_ts)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('leave_requests') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('leave_requests')}\` (
        id            VARCHAR(20)  NOT NULL,
        emp_code      VARCHAR(20)  NOT NULL,
        emp_name      VARCHAR(150) NULL,
        type          ENUM('PL','ML','BL','CO','WFH') NOT NULL,
        session       VARCHAR(10)  NOT NULL DEFAULT 'full',
        \`from\`        DATE         NOT NULL,
        \`to\`          DATE         NOT NULL,
        days          DECIMAL(4,1) NOT NULL,
        wdays         DECIMAL(4,1) NULL,
        odays         DECIMAL(4,1) NULL,
        cap_flag      JSON         NULL,
        reason        TEXT         NULL,
        work_plan     TEXT         NULL,
        status        ENUM('Pending','Approved','Rejected','Review','Cancelled') NOT NULL,
        applied_at    DATETIME(3)  NOT NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_${T('leave_requests')}_emp (emp_code),
        KEY idx_${T('leave_requests')}_type_status (type, status),
        KEY idx_${T('leave_requests')}_dates (\`from\`, \`to\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('leave_request_trail') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('leave_request_trail')}\` (
        request_id    VARCHAR(20)  NOT NULL,
        seq           SMALLINT     NOT NULL,
        step          VARCHAR(20)  NOT NULL,
        \`at\`           DATETIME(3)  NOT NULL,
        \`by\`           VARCHAR(190) NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (request_id, seq),
        CONSTRAINT fk_${T('leave_trail_request')} FOREIGN KEY (request_id) REFERENCES \`${T('leave_requests')}\`(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('outdoor_requests') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('outdoor_requests')}\` (
        id            VARCHAR(20)  NOT NULL,
        emp_code      VARCHAR(20)  NOT NULL,
        emp_name      VARCHAR(150) NULL,
        \`from\`        DATE         NOT NULL,
        \`to\`          DATE         NOT NULL,
        duty          VARCHAR(200) NULL,
        place         VARCHAR(200) NULL,
        reason        TEXT         NULL,
        status        ENUM('Pending','Approved','Rejected') NOT NULL,
        req_on        DATETIME(3)  NOT NULL,
        approved_from DATE         NULL,
        approved_to   DATE         NULL,
        decided_by    VARCHAR(190) NULL,
        decided_on    DATETIME(3)  NULL,
        remark        VARCHAR(500) NULL,
        oda_id        VARCHAR(20)  NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_${T('outdoor_requests')}_emp (emp_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('audit') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('audit')}\` (
        id            BIGINT AUTO_INCREMENT,
        \`at\`           DATETIME(3)  NOT NULL,
        \`group\`       VARCHAR(60)  NOT NULL,
        action        VARCHAR(60)  NOT NULL,
        source        VARCHAR(190) NULL,
        emp_code      VARCHAR(20)  NULL,
        before_json   JSON         NULL,
        after_json    JSON         NULL,
        extra_json    JSON         NULL,
        check_source  VARCHAR(20)  NULL,
        PRIMARY KEY (id),
        KEY idx_${T('audit')}_group_at (\`group\`, \`at\`),
        KEY idx_${T('audit')}_emp_code (emp_code),
        KEY idx_${T('audit')}_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('audit_outbox') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('audit_outbox')}\` (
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
        KEY idx_${T('audit_outbox')}_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    },
    {
      label: T('daily_attendance') + ' table',
      sql: `CREATE TABLE IF NOT EXISTS \`${T('daily_attendance')}\` (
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
        KEY idx_${T('daily_attendance')}_date (\`date\`),
        KEY idx_${T('daily_attendance')}_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    }
  ];

  const VIEW_STATEMENTS = [
    {
      label: V('daily_attendance') + ' view',
      sql: `CREATE OR REPLACE VIEW \`${V('daily_attendance')}\` AS
SELECT
  d.emp_code, d.\`date\`, d.shift_code, d.first_in, d.last_out, d.required_out,
  d.worked_hours, d.status, d.late, d.grace, d.half_day, d.late_min, d.ot_hours,
  d.comp_off_days, d.comp_off_why, d.leave_type, d.site, d.rule_version_id,
  d.computed_at,
  (SELECT COUNT(*) FROM \`${T('punches')}\` p WHERE p.emp_code = d.emp_code AND p.shift_date = d.\`date\`) AS punch_count
FROM \`${T('daily_attendance')}\` d`
    },
    {
      label: V('monthly_muster') + ' view',
      sql: `CREATE OR REPLACE VIEW \`${V('monthly_muster')}\` AS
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
FROM \`${T('daily_attendance')}\`
GROUP BY emp_code, YEAR(\`date\`), MONTH(\`date\`)`
    },
    {
      label: V('leave_summary') + ' view',
      sql: `CREATE OR REPLACE VIEW \`${V('leave_summary')}\` AS
SELECT
  emp_code, type,
  SUM(CASE WHEN status = 'Approved' THEN days ELSE 0 END) AS approved_days,
  SUM(CASE WHEN status = 'Pending' THEN days ELSE 0 END) AS pending_days,
  SUM(CASE WHEN status = 'Rejected' THEN days ELSE 0 END) AS rejected_days,
  SUM(CASE WHEN status = 'Cancelled' THEN days ELSE 0 END) AS cancelled_days,
  COUNT(*) AS request_count,
  MAX(applied_at) AS last_applied_at
FROM \`${T('leave_requests')}\`
GROUP BY emp_code, type`
    },
    {
      label: V('audit_readable') + ' view',
      sql: `CREATE OR REPLACE VIEW \`${V('audit_readable')}\` AS
SELECT
  id, \`at\`, \`group\`, action, source, emp_code,
  JSON_PRETTY(before_json) AS before_readable,
  JSON_PRETTY(after_json) AS after_readable,
  JSON_PRETTY(extra_json) AS extra_readable,
  check_source
FROM \`${T('audit')}\`
ORDER BY \`at\` DESC`
    }
  ];

  let anyFailed = false;
  console.log('-'.repeat(70));
  console.log('Tables (CREATE TABLE IF NOT EXISTS - never drops/truncates/overwrites existing data)');
  console.log('-'.repeat(70));
  for (const stmt of TABLE_STATEMENTS) {
    try {
      await pool.query(stmt.sql);
      console.log('[ok] ' + stmt.label + ' ready');
    } catch (err) {
      console.error('[FAIL] ' + stmt.label + ': ' + (err && err.message || err));
      anyFailed = true;
    }
  }

  console.log('-'.repeat(70));
  console.log('Views (CREATE OR REPLACE VIEW - a view has no data of its own to lose; this only ever redefines the query)');
  console.log('-'.repeat(70));
  for (const stmt of VIEW_STATEMENTS) {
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
  console.log('Done - 6 tables + 4 views ready under pilot_ap_/pilot_v_. Safe to re-run any time.');
  console.log('The existing daily pilot_ap_* backup (apPilotSqlBackupService.js) will now');
  console.log('automatically start including real rows from these tables - no further change needed there.');
}

main().catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; });
