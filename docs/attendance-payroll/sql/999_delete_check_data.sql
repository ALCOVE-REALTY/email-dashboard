-- Attendance & Payroll (AttendX) - deletes ONLY the check-data rows
-- loaded by 002_check_data.sql (check_source = 'local-test'), leaving
-- every table itself in place (schema stays, only the test rows go).
-- Safe to run any time, any number of times - a table with no matching
-- rows is simply a no-op DELETE. Order matters only because of foreign
-- keys (child rows first).
DELETE FROM ap_shift_assignments WHERE check_source = 'local-test';
DELETE FROM ap_shift_policies WHERE check_source = 'local-test';
DELETE FROM ap_shifts WHERE check_source = 'local-test';
DELETE FROM ap_rule_versions WHERE check_source = 'local-test';

DELETE FROM ap_policy WHERE check_source = 'local-test';
DELETE FROM ap_office_locations WHERE check_source = 'local-test';
DELETE FROM ap_punches WHERE check_source = 'local-test';
DELETE FROM ap_leave_ledger WHERE check_source = 'local-test';

-- Included for completeness even though this pass loaded no rows into
-- them (harmless no-ops today; here so a LATER check-data pass that does
-- populate these can still be cleaned with this same single script):
DELETE FROM ap_holidays WHERE check_source = 'local-test';
DELETE FROM ap_audit WHERE check_source = 'local-test';
DELETE FROM ap_face_template_entries WHERE check_source = 'local-test';
DELETE FROM ap_face_templates WHERE check_source = 'local-test';
DELETE FROM ap_salary_revisions WHERE check_source = 'local-test';
DELETE FROM ap_otp_codes WHERE check_source = 'local-test';
DELETE FROM ap_onetime_codes WHERE check_source = 'local-test';
DELETE FROM ap_emp_session_epochs WHERE check_source = 'local-test';
DELETE FROM ap_device_owners WHERE check_source = 'local-test';
DELETE FROM ap_device_bindings WHERE check_source = 'local-test';
DELETE FROM ap_co_approvals WHERE check_source = 'local-test';
DELETE FROM ap_outdoor_access WHERE check_source = 'local-test';
DELETE FROM ap_outdoor_requests WHERE check_source = 'local-test';
DELETE FROM ap_leave_request_trail WHERE check_source = 'local-test';
DELETE FROM ap_leave_requests WHERE check_source = 'local-test';
DELETE FROM ap_leave_types WHERE check_source = 'local-test';
DELETE FROM ap_department_overlays_legacy WHERE check_source = 'local-test';
DELETE FROM ap_section_access WHERE check_source = 'local-test';
DELETE FROM ap_punch_blocks WHERE check_source = 'local-test';
DELETE FROM ap_punch_face_locks WHERE check_source = 'local-test';
DELETE FROM ap_payroll_variance WHERE check_source = 'local-test';
DELETE FROM ap_payroll_employee_results WHERE check_source = 'local-test';
DELETE FROM ap_payroll_exceptions WHERE check_source = 'local-test';
DELETE FROM ap_payroll_approvals WHERE check_source = 'local-test';
DELETE FROM ap_payroll_steps WHERE check_source = 'local-test';
DELETE FROM ap_payroll_runs WHERE check_source = 'local-test';
