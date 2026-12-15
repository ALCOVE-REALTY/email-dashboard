-- Attendance & Payroll (AttendX) - reverse of 001_schema.sql.
-- Drops ONLY the ap_* tables this feature created - never touches any
-- other table in alcove_attendance. FOREIGN_KEY_CHECKS is disabled only
-- for the duration of these drops so table order doesn't matter, then
-- restored immediately after.
SET FOREIGN_KEY_CHECKS = 0;

-- Reporting views (A7 item 5) - dropped first, before any table they
-- reference (MySQL doesn't enforce a view-table dependency at DROP TABLE
-- time, but dropping the view first keeps this script's own order
-- cleanly "views, then tables", same as how 001_schema.sql creates
-- tables before views).
DROP VIEW IF EXISTS v_audit_readable;
DROP VIEW IF EXISTS v_leave_summary;
DROP VIEW IF EXISTS v_monthly_muster;
DROP VIEW IF EXISTS v_daily_attendance;

DROP TABLE IF EXISTS ap_audit;
DROP TABLE IF EXISTS ap_face_registrations;
DROP TABLE IF EXISTS ap_comp_off;
DROP TABLE IF EXISTS ap_section_access;
DROP TABLE IF EXISTS ap_salary_revisions;
DROP TABLE IF EXISTS ap_punch_face_locks;
DROP TABLE IF EXISTS ap_punches;
DROP TABLE IF EXISTS ap_punch_blocks;
DROP TABLE IF EXISTS ap_policy;
DROP TABLE IF EXISTS ap_payroll_variance;
DROP TABLE IF EXISTS ap_payroll_employee_results;
DROP TABLE IF EXISTS ap_payroll_exceptions;
DROP TABLE IF EXISTS ap_payroll_approvals;
DROP TABLE IF EXISTS ap_payroll_steps;
DROP TABLE IF EXISTS ap_payroll_runs;
DROP TABLE IF EXISTS ap_onetime_codes;
DROP TABLE IF EXISTS ap_otp_codes;
DROP TABLE IF EXISTS ap_emp_session_epochs;
DROP TABLE IF EXISTS ap_device_owners;
DROP TABLE IF EXISTS ap_device_bindings;
DROP TABLE IF EXISTS ap_co_approvals;
DROP TABLE IF EXISTS ap_outdoor_access;
DROP TABLE IF EXISTS ap_outdoor_requests;
DROP TABLE IF EXISTS ap_leave_ledger;
DROP TABLE IF EXISTS ap_leave_types;
DROP TABLE IF EXISTS ap_leave_request_trail;
DROP TABLE IF EXISTS ap_leave_requests;
DROP TABLE IF EXISTS ap_face_template_entries;
DROP TABLE IF EXISTS ap_face_templates;
DROP TABLE IF EXISTS ap_office_locations;
DROP TABLE IF EXISTS ap_department_overlays_legacy;
DROP TABLE IF EXISTS ap_holidays;
DROP TABLE IF EXISTS ap_shift_assignments;
DROP TABLE IF EXISTS ap_shift_policies;
DROP TABLE IF EXISTS ap_shifts;
DROP TABLE IF EXISTS ap_rule_versions;
DROP TABLE IF EXISTS ap_daily_attendance;

-- 003_kv_schema.sql - generic KV adapter (2026-12 strategy pivot)
DROP TABLE IF EXISTS ap_sets;
DROP TABLE IF EXISTS ap_kv;

SET FOREIGN_KEY_CHECKS = 1;
