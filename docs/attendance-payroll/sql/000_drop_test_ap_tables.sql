-- Attendance & Payroll (AttendX) - reverse of 001_schema_test.sql.
-- Drops ONLY the test_ap_* tables this feature created - never touches
-- the real ap_* production tables, nor any other table in
-- alcove_attendance. Run this before go-live (see ROADMAP.md's Go-live
-- checklist). FOREIGN_KEY_CHECKS is disabled only for the duration of
-- these drops so table order doesn't matter, then restored immediately
-- after.
SET FOREIGN_KEY_CHECKS = 0;

-- Reporting views (A7 item 5) - dropped first, same order as
-- 000_drop_ap_tables.sql.
DROP VIEW IF EXISTS test_v_audit_readable;
DROP VIEW IF EXISTS test_v_leave_summary;
DROP VIEW IF EXISTS test_v_monthly_muster;
DROP VIEW IF EXISTS test_v_daily_attendance;

DROP TABLE IF EXISTS test_ap_audit;
DROP TABLE IF EXISTS test_ap_face_registrations;
DROP TABLE IF EXISTS test_ap_comp_off;
DROP TABLE IF EXISTS test_ap_section_access;
DROP TABLE IF EXISTS test_ap_salary_revisions;
DROP TABLE IF EXISTS test_ap_punch_face_locks;
DROP TABLE IF EXISTS test_ap_punches;
DROP TABLE IF EXISTS test_ap_punch_blocks;
DROP TABLE IF EXISTS test_ap_policy;
DROP TABLE IF EXISTS test_ap_payroll_variance;
DROP TABLE IF EXISTS test_ap_payroll_employee_results;
DROP TABLE IF EXISTS test_ap_payroll_exceptions;
DROP TABLE IF EXISTS test_ap_payroll_approvals;
DROP TABLE IF EXISTS test_ap_payroll_steps;
DROP TABLE IF EXISTS test_ap_payroll_runs;
DROP TABLE IF EXISTS test_ap_onetime_codes;
DROP TABLE IF EXISTS test_ap_otp_codes;
DROP TABLE IF EXISTS test_ap_emp_session_epochs;
DROP TABLE IF EXISTS test_ap_device_owners;
DROP TABLE IF EXISTS test_ap_device_bindings;
DROP TABLE IF EXISTS test_ap_co_approvals;
DROP TABLE IF EXISTS test_ap_outdoor_access;
DROP TABLE IF EXISTS test_ap_outdoor_requests;
DROP TABLE IF EXISTS test_ap_leave_ledger;
DROP TABLE IF EXISTS test_ap_leave_types;
DROP TABLE IF EXISTS test_ap_leave_request_trail;
DROP TABLE IF EXISTS test_ap_leave_requests;
DROP TABLE IF EXISTS test_ap_face_template_entries;
DROP TABLE IF EXISTS test_ap_face_templates;
DROP TABLE IF EXISTS test_ap_office_locations;
DROP TABLE IF EXISTS test_ap_department_overlays_legacy;
DROP TABLE IF EXISTS test_ap_holidays;
DROP TABLE IF EXISTS test_ap_shift_assignments;
DROP TABLE IF EXISTS test_ap_shift_policies;
DROP TABLE IF EXISTS test_ap_shifts;
DROP TABLE IF EXISTS test_ap_rule_versions;
DROP TABLE IF EXISTS test_ap_daily_attendance;

-- 003_kv_schema_test.sql - generic KV adapter (2026-12 strategy pivot)
DROP TABLE IF EXISTS test_ap_sets;
DROP TABLE IF EXISTS test_ap_kv;

SET FOREIGN_KEY_CHECKS = 1;
