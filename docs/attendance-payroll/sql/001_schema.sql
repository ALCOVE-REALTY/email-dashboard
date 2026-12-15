-- Attendance & Payroll (AttendX) - full MySQL schema (2026-12)
-- Applied to alcove_attendance (IT-provisioned database, Subhodeep's own
-- user, scoped to this one database only). Source of truth for every
-- table below: the real Redis record shapes in src/attendancePayroll/*.js,
-- read directly from the code while designing this file. One table (or
-- small table group) per ap_*Service.js store; see the per-table comment
-- for which service/function it replaces.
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
-- query per table - see 002_check_data.sql and the matching
-- 999_delete_check_data.sql.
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
CREATE TABLE ap_rule_versions (
  id              VARCHAR(20)  NOT NULL,
  effective_from  DATE         NOT NULL,
  changed_by      VARCHAR(190) NULL,
  changed_at      DATETIME(3)  NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  check_source    VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_rule_versions_effective_from (effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_shifts (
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
  CONSTRAINT fk_shifts_version FOREIGN KEY (version_id) REFERENCES ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_shift_policies (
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
  CONSTRAINT fk_policies_version FOREIGN KEY (version_id) REFERENCES ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_shift_assignments (
  version_id      VARCHAR(20) NOT NULL,
  emp_code        VARCHAR(20) NOT NULL,
  policy_code     VARCHAR(12) NULL,
  shift_override  VARCHAR(10) NULL,
  check_source    VARCHAR(20) NULL,
  PRIMARY KEY (version_id, emp_code),
  KEY idx_assignments_emp_code (emp_code),
  CONSTRAINT fk_assignments_version FOREIGN KEY (version_id) REFERENCES ap_rule_versions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 2. apHolidaysService.js (attendance-payroll-holidays)
-- =====================================================================
CREATE TABLE ap_holidays (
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
CREATE TABLE ap_department_overlays_legacy (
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
CREATE TABLE ap_office_locations (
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
CREATE TABLE ap_face_templates (
  emp_code       VARCHAR(20)  NOT NULL,
  consent_by     VARCHAR(190) NULL,
  consent_at     DATETIME(3)  NULL,
  registered_by  VARCHAR(190) NULL,
  registered_at  DATETIME(3)  NULL,
  check_source   VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_face_template_entries (
  id                  VARCHAR(20)  NOT NULL,
  emp_code            VARCHAR(20)  NOT NULL,
  template_encrypted  TEXT         NOT NULL,
  quality             DECIMAL(5,2) NULL,
  source              VARCHAR(20)  NOT NULL,
  added_at            DATETIME(3)  NOT NULL,
  check_source        VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_face_entries_emp_code (emp_code),
  CONSTRAINT fk_face_entries_emp FOREIGN KEY (emp_code) REFERENCES ap_face_templates(emp_code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 6. leaveRequestService.js (attendance-payroll-leave-requests)
-- =====================================================================
CREATE TABLE ap_leave_requests (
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

CREATE TABLE ap_leave_request_trail (
  request_id    VARCHAR(20)  NOT NULL,
  seq           SMALLINT     NOT NULL,
  step          VARCHAR(20)  NOT NULL,
  `at`            DATETIME(3)  NOT NULL,
  `by`            VARCHAR(190) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (request_id, seq),
  CONSTRAINT fk_leave_trail_request FOREIGN KEY (request_id) REFERENCES ap_leave_requests(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 7. leaveService.js (attendance-payroll-leave-ledger)
-- =====================================================================
CREATE TABLE ap_leave_types (
  code          VARCHAR(10)  NOT NULL,
  name          VARCHAR(100) NOT NULL,
  category      VARCHAR(5)   NOT NULL,
  half_day      TINYINT(1)   NOT NULL DEFAULT 0,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_leave_ledger (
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
CREATE TABLE ap_outdoor_requests (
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
CREATE TABLE ap_outdoor_access (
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
  CONSTRAINT fk_outdoor_access_request FOREIGN KEY (request_id) REFERENCES ap_outdoor_requests(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 10. coLedgerService.js (attendance-payroll-co-approval) - only the HOD
--     approval DECISION per (employee, earned date) is persisted; the
--     Comp-off ledger itself is always recomputed live from
--     attendanceEngine.evalRange + leaveRequestService.
-- =====================================================================
CREATE TABLE ap_co_approvals (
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
--     round, A7 item 2) - this table was originally schema-only (no
--     service, no data ever loaded, confirmed against 002_check_data.sql/
--     999_delete_check_data.sql - neither ever references this table),
--     so completing its column set here is safe: every real field
--     saveBinding/touchLastLogin actually store (empCode, deviceId,
--     boundAt, lastLoginAt, by, userAgent) was missing its last two.
-- =====================================================================
CREATE TABLE ap_device_bindings (
  emp_code      VARCHAR(20)  NOT NULL,
  device_id     VARCHAR(150) NOT NULL,
  bound_at      DATETIME(3)  NOT NULL,
  last_login_at DATETIME(3)  NULL,
  `by`            VARCHAR(190) NULL,
  user_agent    VARCHAR(500) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_device_owners (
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
CREATE TABLE ap_emp_session_epochs (
  emp_code      VARCHAR(20) NOT NULL,
  epoch         INT         NOT NULL DEFAULT 0,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_otp_codes (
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

CREATE TABLE ap_onetime_codes (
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
-- token) is NOT one of the 18 audited ap_*Service stores and is pure
-- short-TTL security state - left out of this schema entirely.

-- =====================================================================
-- 13. payrollService.js (attendance-payroll-payroll-runs)
-- =====================================================================
CREATE TABLE ap_payroll_runs (
  cycle         DATE NOT NULL,
  status        ENUM('draft','frozen','locked','disbursed') NOT NULL DEFAULT 'draft',
  created_at    DATETIME(3) NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (cycle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_payroll_steps (
  cycle         DATE        NOT NULL,
  step          VARCHAR(20) NOT NULL,
  done          TINYINT(1)  NOT NULL DEFAULT 0,
  `by`            VARCHAR(190) NULL,
  `at`            DATETIME(3)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (cycle, step),
  CONSTRAINT fk_payroll_steps_run FOREIGN KEY (cycle) REFERENCES ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_payroll_approvals (
  cycle         DATE        NOT NULL,
  tier          ENUM('hr','hrHead','md') NOT NULL,
  `by`            VARCHAR(190) NULL,
  `at`            DATETIME(3)  NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (cycle, tier),
  CONSTRAINT fk_payroll_approvals_run FOREIGN KEY (cycle) REFERENCES ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_payroll_exceptions (
  id            BIGINT AUTO_INCREMENT,
  cycle         DATE        NOT NULL,
  emp_code      VARCHAR(20) NOT NULL,
  kind          VARCHAR(30) NOT NULL,
  dates         JSON        NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (id),
  KEY idx_payroll_exceptions_cycle (cycle),
  CONSTRAINT fk_payroll_exceptions_run FOREIGN KEY (cycle) REFERENCES ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_payroll_employee_results (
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
  CONSTRAINT fk_payroll_results_run FOREIGN KEY (cycle) REFERENCES ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_payroll_variance (
  cycle          DATE NOT NULL,
  current_total  DECIMAL(14,2) NOT NULL,
  prev_total     DECIMAL(14,2) NULL,
  delta          DECIMAL(14,2) NULL,
  check_source   VARCHAR(20)  NULL,
  PRIMARY KEY (cycle),
  CONSTRAINT fk_payroll_variance_run FOREIGN KEY (cycle) REFERENCES ap_payroll_runs(cycle) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 14. policyService.js (attendance-payroll-policy) - one singleton row.
-- =====================================================================
CREATE TABLE ap_policy (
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
  CONSTRAINT chk_policy_singleton CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 15. punchFlagService.js (attendance-payroll-punch-flags) - only the
--     durable BLOCK state is a real table; the rejection/flag/clear LOG
--     itself is ap_audit rows.
-- =====================================================================
CREATE TABLE ap_punch_blocks (
  emp_code      VARCHAR(20)  NOT NULL,
  reason        VARCHAR(500) NOT NULL,
  blocked_at    DATETIME(3)  NOT NULL,
  `by`            VARCHAR(190) NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 16. punchService.js (attendance-payroll-punch-rejections) - ap_punches
--     is INSERT-ONLY, no update/delete, by design (handover §9).
-- =====================================================================
CREATE TABLE ap_punches (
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
  -- genuinely missing: recordPunch()'s own saved record always carries
  -- face.frameConsistencyMax (the real per-punch frame-identity-
  -- consistency shadow data, see punchService.js's own "FACE SWAP
  -- MID-CAPTURE FIX" comment) and this column was absent from the
  -- original schema - found while writing apPunchesSqlService.js's
  -- rowToRecord() against the real Redis record shape. Applied via
  -- ALTER TABLE on test_ap_punches directly (this round); the matching
  -- ALTER on the real production `ap_punches` table is NOT done here
  -- (test_ap_* only, per this round's isolation rules) - listed back to
  -- the main session in the final report as the one pending production
  -- DDL change.
  frame_consistency_max DECIMAL(6,3) NULL,
  client_timestamp    DATETIME(3)  NULL,
  check_source        VARCHAR(20)  NULL,
  PRIMARY KEY (id),
  KEY idx_punches_emp_shiftdate (emp_code, shift_date),
  KEY idx_punches_server_ts (server_ts)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ap_punch_face_locks (
  emp_code      VARCHAR(20) NOT NULL,
  locked_until  DATETIME(3) NOT NULL,
  check_source  VARCHAR(20) NULL,
  PRIMARY KEY (emp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 17. salaryService.js (attendance-payroll-salary) - SCHEMA ONLY in this
--     pass, no check data (direct instruction, 2026-12).
-- =====================================================================
CREATE TABLE ap_salary_revisions (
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
CREATE TABLE ap_section_access (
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
-- 19. ap_audit - dedicated, NO-CAP replacement for every
--     attendance-payroll-* group currently in settingsAuditLog.js's
--     shared Redis capped list. ONE table for all 18 groups' entries.
-- =====================================================================
CREATE TABLE ap_audit (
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
--     nightly full recompute as a catch-all - unlike ap_punches/ap_audit,
--     this table is deliberately NOT insert-only.
-- =====================================================================
CREATE TABLE ap_daily_attendance (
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
-- 21. coLedgerService.js (attendance-payroll-co-approval) - pilot's own
--     comp-off-approval design (2026-12, MySQL source-of-truth round,
--     A7): unlike ap_co_approvals above (table #10, which only ever
--     persisted the bare HOD decision - status/by/decided_on - for a
--     Comp-off credit that was itself always recomputed live, never
--     stored), this table persists the CREDIT ITSELF - one row per
--     (emp_code, date earned), nightly-GENERATED as Pending (the days/why
--     evalDay's own `co`/`coWhy` fields already decided, see
--     coLedgerService.buildLedger's own `credits` array this mirrors),
--     then HOD/HR decide it: Approved carries a 30-day validity window
--     FROM THE GENERATION DATE (expires_at, fixed at generation time -
--     the pilot's own simplified rule, not ruleVersionEngine's
--     per-policy coValid month/cycle/custom-days variants, which stay
--     the live `coExpiryFor` calculation's own concern for anything
--     beyond this table), Rejected credits nothing (no usable days,
--     ever - a rejected row simply never counts toward any balance).
--     `auto` mirrors coLedgerService's own 4-day-no-decision
--     auto-approve flag; `co_wfh_request_id` mirrors a WFH-sourced
--     credit's own link back to ap_leave_requests. ap_co_approvals
--     itself is left untouched (still schema-only, no data, no service) -
--     not removed, not migrated, purely superseded going forward by this
--     richer design; a future cleanup decision is Subhodeep's call, not
--     made here.
-- =====================================================================
CREATE TABLE ap_comp_off (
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
--     METADATA ONLY (2026-12, MySQL source-of-truth round, A7 item 3) -
--     CRITICAL CONSTRAINT: never store the face descriptor or any photo
--     here. The actual AES-256-GCM-encrypted descriptors (both the
--     face-api `templates` array and the SFace `sfaceTemplates` array)
--     stay exactly where they are today (the Redis-backed
--     ap-face-template:<empCode> record) - untouched by this table.
--     This is a SEPARATE table from ap_face_templates/
--     ap_face_template_entries above (table group #5, still schema-only,
--     no service) - that pair already mirrors the real descriptor-
--     bearing record shape (never loaded with data, per direct
--     instruction) and is left as-is; this table instead exists purely
--     so HR/IT can see WHO is registered, WHEN, by WHOM, how many
--     templates they have on file, and the last reset - in plain
--     Workbench SELECT *, with zero biometric data ever touching SQL.
--     template_count mirrors registerFace's own `templates.length`
--     (face-api descriptors); sface_template_count mirrors
--     `sfaceTemplates.length` (the separate SFace embedding space) -
--     both are just counts, never the templates themselves.
--     last_reset_at/by is new relative to the Redis record (removeFace
--     simply deletes the whole Redis key, so the Redis version itself
--     has no memory of a past reset) - this row persists across a
--     reset/re-register cycle specifically so that history survives.
-- =====================================================================
CREATE TABLE ap_face_registrations (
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
-- Reporting VIEWS (2026-12, MySQL source-of-truth round, A7 item 5) -
-- plain `CREATE VIEW` statements so HR/IT can literally
-- `SELECT * FROM v_daily_attendance` (etc.) in Workbench/phpMyAdmin,
-- with no app code involved. PRODUCTION ONLY in this file - the
-- test-prefixed twins (test_v_*, against the test_ap_* tables) live in
-- 001_schema_test.sql, same mirroring convention as every table above.
--
-- NO employee-master JOIN (direct instruction's own "+ employee info"
-- wording is honored as far as this schema CAN honor it): this schema's
-- own, repeatedly-stated rule (see this file's header "Conventions" -
-- "emp_code is never a foreign key to an employees table - this schema
-- holds ONLY Attendance & Payroll's own data; the real employee master
-- stays the Google Sheet") means there is no `employees` table in this
-- database to join against - every view below exposes `emp_code` (and
-- whatever AP-local fields already exist, e.g. `site`) only, never a
-- name/designation/department that would require duplicating the HR
-- sheet into SQL. Flagged back to Subhodeep in this round's own final
-- report as the one place this item's literal wording and this
-- codebase's own established architecture don't fully line up.
--
-- NO PILOT-PREFIXED TWIN (same flagged item): a pilot_ap_* mirror would
-- need to JOIN pilot-prefixed versions of ap_punches/ap_leave_requests/
-- ap_audit/ap_comp_off/etc., none of which exist anywhere in this
-- codebase today - the pilot currently only has the generic KV adapter
-- (pilot_ap_kv/pilot_ap_sets, see 003_kv_schema_pilot.sql), not these
-- normalized tables (same gap A7 item 6's own exportPilotTables()
-- extension hits - see that function's own comment). Creating these
-- views against pilot_ap_* table names today would fail outright at
-- CREATE VIEW time (MySQL validates the referenced tables/columns
-- exist) - building a full pilot-prefixed mirror of every normalized
-- table is a materially larger, unapproved scope expansion, not
-- something inferable from this round's own brief, so it is not done
-- here either.
-- =====================================================================

-- v_daily_attendance - ap_daily_attendance's own already-Workbench-
-- readable columns, plus a real punch_count (ap_punches rows for that
-- employee/shift-date) so a reader can see at a glance whether a day's
-- computed status is backed by any raw punches at all.
CREATE VIEW v_daily_attendance AS
SELECT
  d.emp_code, d.`date`, d.shift_code, d.first_in, d.last_out, d.required_out,
  d.worked_hours, d.status, d.late, d.grace, d.half_day, d.late_min, d.ot_hours,
  d.comp_off_days, d.comp_off_why, d.leave_type, d.site, d.rule_version_id,
  d.computed_at,
  (SELECT COUNT(*) FROM ap_punches p WHERE p.emp_code = d.emp_code AND p.shift_date = d.`date`) AS punch_count
FROM ap_daily_attendance d;

-- v_monthly_muster - the classic monthly muster roll: one row per
-- employee per calendar month, aggregated straight from
-- ap_daily_attendance (never re-deriving any attendance rule - every
-- number here is a plain SUM/COUNT of what the engine already decided).
CREATE VIEW v_monthly_muster AS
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
FROM ap_daily_attendance
GROUP BY emp_code, YEAR(`date`), MONTH(`date`);

-- v_leave_summary - per employee, per leave type: a balance-style
-- summary straight from ap_leave_requests (Approved/Pending/Rejected/
-- Cancelled day totals + the most recent application), never
-- recomputing leaveRequestService's own balance/cap math.
CREATE VIEW v_leave_summary AS
SELECT
  emp_code, type,
  SUM(CASE WHEN status = 'Approved' THEN days ELSE 0 END) AS approved_days,
  SUM(CASE WHEN status = 'Pending' THEN days ELSE 0 END) AS pending_days,
  SUM(CASE WHEN status = 'Rejected' THEN days ELSE 0 END) AS rejected_days,
  SUM(CASE WHEN status = 'Cancelled' THEN days ELSE 0 END) AS cancelled_days,
  COUNT(*) AS request_count,
  MAX(applied_at) AS last_applied_at
FROM ap_leave_requests
GROUP BY emp_code, type;

-- v_audit_readable - ap_audit's own JSON columns rendered as indented,
-- human-readable text (JSON_PRETTY) instead of the raw single-line JSON
-- Workbench would otherwise show, newest entry first.
CREATE VIEW v_audit_readable AS
SELECT
  id, `at`, `group`, action, source, emp_code,
  JSON_PRETTY(before_json) AS before_readable,
  JSON_PRETTY(after_json) AS after_readable,
  JSON_PRETTY(extra_json) AS extra_readable,
  check_source
FROM ap_audit
ORDER BY `at` DESC;
