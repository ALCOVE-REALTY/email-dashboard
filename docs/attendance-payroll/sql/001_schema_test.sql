-- Attendance & Payroll (AttendX) - TEST-PREFIXED MySQL schema (2026-12)
-- Byte-identical structure to 001_schema.sql, every table AND foreign-key/
-- check constraint name prefixed test_ap_/test_ instead of ap_/plain -
-- same alcove_attendance (production) database, IT confirmed no separate
-- test database will be provisioned, so constraint names must also not
-- collide with the real ap_* tables' own constraint names. Loaded by
-- AP_DB_TABLE_PREFIX=test_ap_ for local/test use; production uses the
-- real ap_* tables (001_schema.sql), never this file.
--
-- Source of truth for every table below: the real Redis record shapes in
-- src/attendancePayroll/*.js, read directly from the code while designing
-- 001_schema.sql. One table (or small table group) per ap_*Service.js
-- store; see the per-table comment for which service/function it replaces.
--
-- THIS STEP ONLY CREATES TABLES + loads real CHECK DATA (direct
-- instruction, 2026-12) - the app itself keeps running on Upstash/local
-- store. No ap_*Service.js file is wired to this database yet; that is a
-- separate, later, explicitly-approved step (see
-- docs/attendance-payroll/ROADMAP.md "SQL driver" section).
--
-- Every table carries a `check_source` column (NULL for real production
-- data; set to 'local-test' for this check-data pass) so the one-off
-- verification rows loaded in this pass can be deleted with a single
-- query per table - see 002_check_data_test.sql and the matching
-- 999_delete_check_data_test.sql.
--
-- Conventions:
--   - Every id that was a Redis-generated string (Date.now().toString(36)
--     + random suffix) stays VARCHAR(20) here - no reason to replace an
--     already-unique, already-sortable-by-creation-time id with a new
--     auto-increment scheme.
--   - `emp_code` is never a foreign key to an `employees` table - this
--     schema holds ONLY Attendance & Payroll's own data; the real
--     employee master stays the Google Sheet (employeeService.js),
--     unchanged, same "never duplicate Employee Data" rule the Redis
--     version already follows.
--   - Every *_by / *_source column is the acting user's email (or
--     'auto'/'migration'/null), matching the existing audit convention.
--   - All historical JSON blob fields (trail arrays, nested day-summary
--     objects) that are written once and only ever read back whole are
--     kept as JSON columns rather than over-normalized into many more
--     tables - only data that is genuinely queried/filtered independently
--     (e.g. a leave request's own trail entries, a face template's
--     individual encrypted descriptors) gets its own child table.
--   - utf8mb4 throughout (names, remarks, reasons can contain any script).

SET NAMES utf8mb4;

-- =====================================================================
-- 1. ruleVersionEngine.js (AUDIT_GROUP attendance-payroll-shift-rules)
--    One version = one full snapshot of every shift/policy/assignment in
--    force from its own effective date onward (a closed pay cycle's
--    figures never change after a later edit).
-- =====================================================================
CREATE TABLE test_ap_rule_versions (
  id              VARCHAR(20)  NOT NULL,
  effective_from  DATE         NOT NULL,
  changed_by      VARCHAR(190) NULL,
  changed_at      DATETIME(3)  NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  check_source    VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_rule_versions_effective_from (effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_shifts (
  version_id    VARCHAR(20)  NOT NULL,
  code          VARCHAR(10)  NOT NULL,
  name          VARCHAR(100) NOT NULL,
  is_off        TINYINT(1)   NOT NULL DEFAULT 0,
  start_time    VARCHAR(5)   NULL,
  end_time      VARCHAR(5)   NULL,
  required_hours   DECIMAL(4,2) NULL,
  half_day_hours   DECIMAL(4,2) NULL,
  max_in_time      VARCHAR(5)   NULL,
  grace_minutes    SMALLINT     NULL,
  grace_days       SMALLINT     NULL,
  late_action      VARCHAR(10)  NULL,
  check_source     VARCHAR(20)  NULL,
  PRIMARY KEY (version_id, code),
  CONSTRAINT test_fk_shifts_version FOREIGN KEY (version_id) REFERENCES test_ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_shift_policies (
  version_id   VARCHAR(20)  NOT NULL,
  code         VARCHAR(12)  NOT NULL,
  name         VARCHAR(100) NOT NULL,
  days         JSON         NOT NULL,
  px_lop       DECIMAL(3,2) NOT NULL DEFAULT 1,
  late_per     SMALLINT     NOT NULL DEFAULT 0,
  multi        TINYINT(1)   NOT NULL DEFAULT 0,
  ot_co        TINYINT(1)   NOT NULL DEFAULT 0,
  ot_half      DECIMAL(4,2) NOT NULL,
  ot_full      DECIMAL(4,2) NOT NULL,
  off_half     DECIMAL(4,2) NOT NULL,
  off_full     DECIMAL(4,2) NOT NULL,
  co_valid     VARCHAR(10)  NOT NULL,
  co_auto_adj  TINYINT(1)   NOT NULL DEFAULT 0,
  check_source VARCHAR(20)  NULL,
  PRIMARY KEY (version_id, code),
  CONSTRAINT test_fk_policies_version FOREIGN KEY (version_id) REFERENCES test_ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_shift_assignments (
  version_id      VARCHAR(20) NOT NULL,
  emp_code        VARCHAR(20) NOT NULL,
  policy_code     VARCHAR(12) NULL,
  shift_override  VARCHAR(10) NULL,
  check_source    VARCHAR(20) NULL,
  PRIMARY KEY (version_id, emp_code),
  KEY idx_assignments_emp_code (emp_code),
  CONSTRAINT test_fk_assignments_version FOREIGN KEY (version_id) REFERENCES test_ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 2. apHolidaysService.js (attendance-payroll-holidays)
-- =====================================================================
CREATE TABLE test_ap_holidays (
  `date`        DATE         NOT NULL,
  name          VARCHAR(200) NOT NULL,
  type          ENUM('National','Festival','Company') NOT NULL,
  created_by    VARCHAR(190) NULL,
  created_at    DATETIME(3)  NOT NULL,
  updated_by    VARCHAR(190) NULL,
  updated_at    DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 3. departmentService.js (attendance-payroll-departments) - LEGACY, no
--    longer written in production (superseded by hodService.js's live
--    Employee-Data-derived HOD). Kept only so an existing overlay stays
--    readable.
-- =====================================================================
CREATE TABLE test_ap_department_overlays_legacy (
  name            VARCHAR(150) NOT NULL,
  hod_emp_code    VARCHAR(20)  NULL,
  manager_access  TINYINT(1)   NOT NULL DEFAULT 0,
  updated_by      VARCHAR(190) NULL,
  updated_at      DATETIME(3)  NOT NULL,
  check_source    VARCHAR(20)  NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 4. officeLocationService.js (attendance-payroll-office-locations)
-- =====================================================================
CREATE TABLE test_ap_office_locations (
  id            VARCHAR(20)   NOT NULL,
  name          VARCHAR(150)  NOT NULL,
  lat           DECIMAL(9,6)  NOT NULL,
  lng           DECIMAL(9,6)  NOT NULL,
  radius_m      SMALLINT      NOT NULL,
  updated_by    VARCHAR(190)  NULL,
  updated_at    DATETIME(3)   NOT NULL,
  check_source  VARCHAR(20)   NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 5. faceTemplateService.js (attendance-payroll-face-templates) -
--    SCHEMA ONLY in this pass - no real/check data loaded into these two
--    tables (direct instruction, 2026-12).
-- =====================================================================
CREATE TABLE test_ap_face_templates (
  emp_code       VARCHAR(20)  NOT NULL,
  consent_by     VARCHAR(190) NULL,
  consent_at     DATETIME(3)  NULL,
  registered_by  VARCHAR(190) NULL,
  registered_at  DATETIME(3)  NULL,
  check_source   VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_face_template_entries (
  id                  VARCHAR(20)  NOT NULL,
  emp_code            VARCHAR(20)  NOT NULL,
  template_encrypted  TEXT         NOT NULL,
  quality             DECIMAL(5,2) NULL,
  source              VARCHAR(20)  NOT NULL,
  added_at            DATETIME(3)  NOT NULL,
  check_source        VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_face_entries_emp_code (emp_code),
  CONSTRAINT test_fk_face_entries_emp FOREIGN KEY (emp_code) REFERENCES test_ap_face_templates(emp_code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 6. leaveRequestService.js (attendance-payroll-leave-requests)
-- =====================================================================
CREATE TABLE test_ap_leave_requests (
  id            VARCHAR(20)  NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  emp_name      VARCHAR(150) NULL,
  type          ENUM('PL','ML','BL','CO','WFH') NOT NULL,
  session       VARCHAR(10)  NOT NULL DEFAULT 'full',
  `from`        DATE         NOT NULL,
  `to`          DATE         NOT NULL,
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
  KEY idx_leave_requests_emp (emp_code),
  KEY idx_leave_requests_type_status (type, status),
  KEY idx_leave_requests_dates (`from`, `to`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_leave_request_trail (
  request_id    VARCHAR(20)  NOT NULL,
  seq           SMALLINT     NOT NULL,
  step          VARCHAR(20)  NOT NULL,
  `at`            DATETIME(3)  NOT NULL,
  `by`            VARCHAR(190) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (request_id, seq),
  CONSTRAINT test_fk_leave_trail_request FOREIGN KEY (request_id) REFERENCES test_ap_leave_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 7. leaveService.js (attendance-payroll-leave-ledger)
-- =====================================================================
CREATE TABLE test_ap_leave_types (
  code          VARCHAR(10)  NOT NULL,
  name          VARCHAR(100) NOT NULL,
  category      VARCHAR(5)   NOT NULL,
  half_day      TINYINT(1)   NOT NULL DEFAULT 0,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_leave_ledger (
  id            VARCHAR(20)  NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  emp_name      VARCHAR(150) NULL,
  type          ENUM('PL','ML','BL') NOT NULL,
  days          DECIMAL(4,1) NOT NULL,
  remark        VARCHAR(500) NULL,
  `by`            VARCHAR(190) NULL,
  `at`            DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_leave_ledger_emp (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 8. outdoorRequestService.js (attendance-payroll-outdoor-requests)
-- =====================================================================
CREATE TABLE test_ap_outdoor_requests (
  id            VARCHAR(20)  NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  emp_name      VARCHAR(150) NULL,
  `from`        DATE         NOT NULL,
  `to`          DATE         NOT NULL,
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
  KEY idx_outdoor_requests_emp (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 9. outdoorAccessService.js (attendance-payroll-outdoor-access)
-- =====================================================================
CREATE TABLE test_ap_outdoor_access (
  id            VARCHAR(20)  NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  `from`        DATE         NOT NULL,
  `to`          DATE         NOT NULL,
  duty          VARCHAR(200) NULL,
  place         VARCHAR(200) NULL,
  ref           VARCHAR(500) NULL,
  `by`            VARCHAR(190) NULL,
  granted_on    DATETIME(3)  NOT NULL,
  revoked_at    DATETIME(3)  NULL,
  revoked_by    VARCHAR(190) NULL,
  request_id    VARCHAR(20)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_outdoor_access_emp_dates (emp_code, `from`, `to`),
  CONSTRAINT test_fk_outdoor_access_request FOREIGN KEY (request_id) REFERENCES test_ap_outdoor_requests(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 10. coLedgerService.js (attendance-payroll-co-approval) - only the HOD
--     approval DECISION per (employee, earned date) is persisted; the
--     Comp-off ledger itself is always recomputed live from
--     attendanceEngine.evalRange + leaveRequestService.
-- =====================================================================
CREATE TABLE test_ap_co_approvals (
  emp_code          VARCHAR(20) NOT NULL,
  `date`            DATE        NOT NULL,
  status            ENUM('Approved','Rejected','Pending') NOT NULL,
  `by`                VARCHAR(190) NULL,
  decided_on        DATE NULL,
  auto              TINYINT(1)  NOT NULL DEFAULT 0,
  co_wfh_request_id VARCHAR(20) NULL,
  check_source      VARCHAR(20) NULL,
  PRIMARY KEY (emp_code, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 11. deviceBindingService.js (attendance-payroll-device-binding) -
--     last_login_at/user_agent added (2026-12, MySQL source-of-truth
--     round, A7 item 2) - see 001_schema.sql's own section 11 comment.
-- =====================================================================
CREATE TABLE test_ap_device_bindings (
  emp_code      VARCHAR(20)  NOT NULL,
  device_id     VARCHAR(150) NOT NULL,
  bound_at      DATETIME(3)  NOT NULL,
  last_login_at DATETIME(3)  NULL,
  `by`            VARCHAR(190) NULL,
  user_agent    VARCHAR(500) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_device_owners (
  device_id     VARCHAR(150) NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (device_id),
  KEY idx_device_owners_emp (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 12. employeeAuthService.js (attendance-payroll-employee-auth) -
--     SCHEMA ONLY in this pass - OTP/one-time-code/session tables get no
--     check data loaded (direct instruction, 2026-12). See this file's
--     own design-flag note in the earlier draft: OTP/one-time-code state
--     is short-TTL/high-churn and may be better left in Redis even after
--     a real migration - not decided yet, flagged for Subhodeep.
-- =====================================================================
CREATE TABLE test_ap_emp_session_epochs (
  emp_code      VARCHAR(20) NOT NULL,
  epoch         INT         NOT NULL DEFAULT 0,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_otp_codes (
  phone         VARCHAR(20)  NOT NULL,
  code          VARCHAR(6)   NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  expires_at    DATETIME(3)  NOT NULL,
  attempts      SMALLINT     NOT NULL DEFAULT 0,
  locked_until  DATETIME(3)  NULL,
  last_sent_at  DATETIME(3)  NOT NULL,
  send_status   VARCHAR(10)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_onetime_codes (
  code          VARCHAR(10)  NOT NULL,
  emp_code      VARCHAR(20)  NOT NULL,
  used          TINYINT(1)   NOT NULL DEFAULT 0,
  generated_by  VARCHAR(190) NULL,
  generated_at  DATETIME(3)  NOT NULL,
  expires_at    DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- NOTE: challengeTokenService.js (30-second active-liveness challenge
-- token) is NOT one of the 18 audited test_ap_*Service stores and is pure
-- short-TTL security state - left out of this schema entirely.

-- =====================================================================
-- 13. payrollService.js (attendance-payroll-payroll-runs)
-- =====================================================================
CREATE TABLE test_ap_payroll_runs (
  cycle         DATE NOT NULL,
  status        ENUM('draft','frozen','locked','disbursed') NOT NULL DEFAULT 'draft',
  created_at    DATETIME(3) NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (cycle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_payroll_steps (
  cycle         DATE        NOT NULL,
  step          VARCHAR(20) NOT NULL,
  done          TINYINT(1)  NOT NULL DEFAULT 0,
  `by`            VARCHAR(190) NULL,
  `at`            DATETIME(3)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (cycle, step),
  CONSTRAINT test_fk_payroll_steps_run FOREIGN KEY (cycle) REFERENCES test_ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_payroll_approvals (
  cycle         DATE        NOT NULL,
  tier          ENUM('hr','hrHead','md') NOT NULL,
  `by`            VARCHAR(190) NULL,
  `at`            DATETIME(3)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (cycle, tier),
  CONSTRAINT test_fk_payroll_approvals_run FOREIGN KEY (cycle) REFERENCES test_ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_payroll_exceptions (
  id            BIGINT AUTO_INCREMENT,
  cycle         DATE        NOT NULL,
  emp_code      VARCHAR(20) NOT NULL,
  kind          VARCHAR(30) NOT NULL,
  dates         JSON        NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_payroll_exceptions_cycle (cycle),
  CONSTRAINT test_fk_payroll_exceptions_run FOREIGN KEY (cycle) REFERENCES test_ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_payroll_employee_results (
  cycle          DATE         NOT NULL,
  emp_code       VARCHAR(20)  NOT NULL,
  emp_name       VARCHAR(150) NULL,
  gross          DECIMAL(12,2) NOT NULL,
  earned_basic   DECIMAL(12,2) NOT NULL,
  earned_flexi   DECIMAL(12,2) NOT NULL,
  earned_gross   DECIMAL(12,2) NOT NULL,
  pf             DECIMAL(12,2) NOT NULL,
  esic_ee        DECIMAL(12,2) NOT NULL,
  esic_er        DECIMAL(12,2) NOT NULL,
  pt             DECIMAL(12,2) NOT NULL,
  tds            DECIMAL(12,2) NOT NULL DEFAULT 0,
  net_pay        DECIMAL(12,2) NOT NULL,
  summary        JSON         NOT NULL,
  check_source   VARCHAR(20)  NULL,
  PRIMARY KEY (cycle, emp_code),
  CONSTRAINT test_fk_payroll_results_run FOREIGN KEY (cycle) REFERENCES test_ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_payroll_variance (
  cycle          DATE NOT NULL,
  current_total  DECIMAL(14,2) NOT NULL,
  prev_total     DECIMAL(14,2) NULL,
  delta          DECIMAL(14,2) NULL,
  check_source   VARCHAR(20)  NULL,
  PRIMARY KEY (cycle),
  CONSTRAINT test_fk_payroll_variance_run FOREIGN KEY (cycle) REFERENCES test_ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 14. policyService.js (attendance-payroll-policy) - one singleton row.
-- =====================================================================
CREATE TABLE test_ap_policy (
  id                           TINYINT NOT NULL DEFAULT 1,
  face_threshold               DECIMAL(3,2)  NOT NULL,
  liveness_mode                VARCHAR(12)   NOT NULL,
  liveness_pass_score          DECIMAL(3,2)  NOT NULL,
  liveness_challenge_score     DECIMAL(3,2)  NOT NULL,
  liveness_majority_threshold  DECIMAL(3,2)  NOT NULL,
  spoof_mode                   VARCHAR(10)   NOT NULL,
  pf_rate                      DECIMAL(5,4)  NOT NULL,
  pf_ceiling                   DECIMAL(10,2) NOT NULL,
  esic_limit                   DECIMAL(10,2) NOT NULL,
  esic_ee_rate                 DECIMAL(6,4)  NOT NULL,
  esic_er_rate                 DECIMAL(6,4)  NOT NULL,
  wfh_monthly_cap              SMALLINT     NOT NULL,
  pl_annual                    SMALLINT     NOT NULL,
  ot_multiplier                DECIMAL(4,2) NOT NULL,
  hr_whatsapp_number           VARCHAR(20)  NOT NULL,
  updated_by                   VARCHAR(190) NULL,
  updated_at                   DATETIME(3)  NULL,
  check_source                 VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  CONSTRAINT test_chk_policy_singleton CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 15. punchFlagService.js (attendance-payroll-punch-flags) - only the
--     durable BLOCK state is a real table; the rejection/flag/clear LOG
--     itself is test_ap_audit rows.
-- =====================================================================
CREATE TABLE test_ap_punch_blocks (
  emp_code      VARCHAR(20)  NOT NULL,
  reason        VARCHAR(500) NOT NULL,
  blocked_at    DATETIME(3)  NOT NULL,
  `by`            VARCHAR(190) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 16. punchService.js (attendance-payroll-punch-rejections) - test_ap_punches
--     is INSERT-ONLY, no update/delete, by design (handover §9).
-- =====================================================================
CREATE TABLE test_ap_punches (
  id                  VARCHAR(20)  NOT NULL,
  emp_code            VARCHAR(20)  NOT NULL,
  type                ENUM('IN','OUT') NOT NULL,
  server_ts           DATETIME(3)  NOT NULL,
  shift_date          DATE         NOT NULL,
  lat                 DECIMAL(9,6) NOT NULL,
  lng                 DECIMAL(9,6) NOT NULL,
  accuracy_m          SMALLINT     NULL,
  mode                VARCHAR(10)  NOT NULL,
  office_id           VARCHAR(20)  NULL,
  distance_m          SMALLINT     NULL,
  outdoor_access_id   VARCHAR(20)  NULL,
  duty                VARCHAR(200) NULL,
  site                VARCHAR(150) NULL,
  face_score          SMALLINT     NULL,
  face_dist           DECIMAL(6,3) NULL,
  live_score          DECIMAL(5,3) NULL,
  liveness_mode       VARCHAR(12)  NULL,
  challenge_direction VARCHAR(5)   NULL,
  challenge_passed    TINYINT(1)   NULL,
  spoof_suspected     TINYINT(1)   NOT NULL DEFAULT 0,
  -- Added 2026-12 (SQL driver/migration round, normalized-stores pass) -
  -- see the matching comment on `ap_punches` in 001_schema.sql. Already
  -- applied for real via `ALTER TABLE test_ap_punches ADD COLUMN
  -- frame_consistency_max DECIMAL(6,3) NULL AFTER spoof_suspected` against
  -- the real test_ap_punches table this round (confirmed via SHOW COLUMNS)
  -- - this CREATE TABLE statement is kept in sync for anyone re-running
  -- this file from scratch later.
  frame_consistency_max DECIMAL(6,3) NULL,
  client_timestamp    DATETIME(3)  NULL,
  check_source        VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_punches_emp_shiftdate (emp_code, shift_date),
  KEY idx_punches_server_ts (server_ts)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_punch_face_locks (
  emp_code      VARCHAR(20) NOT NULL,
  locked_until  DATETIME(3) NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 17. salaryService.js (attendance-payroll-salary) - SCHEMA ONLY in this
--     pass, no check data (direct instruction, 2026-12).
-- =====================================================================
CREATE TABLE test_ap_salary_revisions (
  id                VARCHAR(20)  NOT NULL,
  emp_code          VARCHAR(20)  NOT NULL,
  effective_from    DATE         NOT NULL,
  gross_encrypted   TEXT         NOT NULL,
  changed_by        VARCHAR(190) NULL,
  changed_at        DATETIME(3)  NOT NULL,
  reason            VARCHAR(500) NULL,
  source            VARCHAR(20)  NOT NULL,
  import_file_name  VARCHAR(200) NULL,
  check_source      VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_salary_revisions_emp_effective (emp_code, effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 18. sectionAccessService.js (attendance-payroll-section-access)
-- =====================================================================
CREATE TABLE test_ap_section_access (
  email         VARCHAR(190) NOT NULL,
  name          VARCHAR(150) NULL,
  permission    VARCHAR(20)  NOT NULL,
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  updated_by    VARCHAR(190) NULL,
  updated_at    DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 19. test_ap_audit - dedicated, NO-CAP replacement for every
--     attendance-payroll-* group currently in settingsAuditLog.js's
--     shared Redis capped list. ONE table for all 18 groups' entries.
-- =====================================================================
CREATE TABLE test_ap_audit (
  id            BIGINT AUTO_INCREMENT,
  `at`            DATETIME(3)  NOT NULL,
  `group`       VARCHAR(60)  NOT NULL,
  action        VARCHAR(60)  NOT NULL,
  source        VARCHAR(190) NULL,
  emp_code      VARCHAR(20)  NULL,
  before_json   JSON         NULL,
  after_json    JSON         NULL,
  extra_json    JSON         NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_audit_group_at (`group`, `at`),
  KEY idx_audit_emp_code (emp_code),
  KEY idx_audit_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 20. attendanceEngine.js's own evalDay() output (2026-12, direct
--     instruction) - a DERIVED CACHE, never a second source of truth:
--     the engine stays the ONLY place attendance status/late/grace/OT
--     logic ever lives. This table stores exactly what evalDay() already
--     computes, so the data is genuinely human-readable in MySQL
--     Workbench/phpMyAdmin without re-implementing any business rule in
--     SQL (no attendance rule is ever written twice). One row per
--     (emp_code, date), recomputed and overwritten (UPSERT) on every
--     punch/approval/rule-version change affecting that day, plus a
--     nightly full recompute as a catch-all - unlike test_ap_punches/
--     test_ap_audit, this table is deliberately NOT insert-only.
-- =====================================================================
CREATE TABLE test_ap_daily_attendance (
  emp_code        VARCHAR(20)  NOT NULL,
  `date`          DATE         NOT NULL,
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
  PRIMARY KEY (emp_code, `date`),
  KEY idx_daily_attendance_date (`date`),
  KEY idx_daily_attendance_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 21. coLedgerService.js (attendance-payroll-co-approval) - test-prefixed
--     twin of ap_comp_off (see 001_schema.sql's own section 21 comment for
--     the full design reasoning - the pilot's own comp-off-approval
--     design: nightly-generated Pending credits, HOD/HR approve with a
--     30-day validity from the generation date, reject credits nothing).
-- =====================================================================
CREATE TABLE test_ap_comp_off (
  emp_code          VARCHAR(20)  NOT NULL,
  `date`            DATE         NOT NULL,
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
  PRIMARY KEY (emp_code, `date`),
  KEY idx_comp_off_status (status),
  KEY idx_comp_off_expires_at (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 22. faceTemplateService.js (attendance-payroll-face-templates) -
--     test-prefixed twin of ap_face_registrations - METADATA ONLY, see
--     001_schema.sql's own section 22 comment for the full CRITICAL
--     CONSTRAINT reasoning (never the face descriptor or any photo).
-- =====================================================================
CREATE TABLE test_ap_face_registrations (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- Reporting VIEWS - test-prefixed twins of 001_schema.sql's own 4 views
-- (A7 item 5) - see that file's own comment for the full reasoning,
-- including why there is no employee-master JOIN and no pilot-prefixed
-- twin. Named test_v_* (not test_ap_v_*) - same "test_" prefix-on-the-
-- identifier convention this file already uses for its own constraint
-- names (e.g. test_fk_face_entries_emp), since a view name must be
-- globally unique within this shared database and "v_daily_attendance"
-- is already taken by 001_schema.sql's own production view.
-- =====================================================================
CREATE VIEW test_v_daily_attendance AS
SELECT
  d.emp_code, d.`date`, d.shift_code, d.first_in, d.last_out, d.required_out,
  d.worked_hours, d.status, d.late, d.grace, d.half_day, d.late_min, d.ot_hours,
  d.comp_off_days, d.comp_off_why, d.leave_type, d.site, d.rule_version_id,
  d.computed_at,
  (SELECT COUNT(*) FROM test_ap_punches p WHERE p.emp_code = d.emp_code AND p.shift_date = d.`date`) AS punch_count
FROM test_ap_daily_attendance d;

CREATE VIEW test_v_monthly_muster AS
SELECT
  emp_code,
  YEAR(`date`) AS `year`, MONTH(`date`) AS `month`,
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
GROUP BY emp_code, YEAR(`date`), MONTH(`date`);

CREATE VIEW test_v_leave_summary AS
SELECT
  emp_code, type,
  SUM(CASE WHEN status = 'Approved' THEN days ELSE 0 END) AS approved_days,
  SUM(CASE WHEN status = 'Pending' THEN days ELSE 0 END) AS pending_days,
  SUM(CASE WHEN status = 'Rejected' THEN days ELSE 0 END) AS rejected_days,
  SUM(CASE WHEN status = 'Cancelled' THEN days ELSE 0 END) AS cancelled_days,
  COUNT(*) AS request_count,
  MAX(applied_at) AS last_applied_at
FROM test_ap_leave_requests
GROUP BY emp_code, type;

CREATE VIEW test_v_audit_readable AS
SELECT
  id, `at`, `group`, action, source, emp_code,
  JSON_PRETTY(before_json) AS before_readable,
  JSON_PRETTY(after_json) AS after_readable,
  JSON_PRETTY(extra_json) AS extra_readable,
  check_source
FROM test_ap_audit
ORDER BY `at` DESC;
