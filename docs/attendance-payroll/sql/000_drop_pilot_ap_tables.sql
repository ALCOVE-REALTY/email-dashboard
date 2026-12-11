-- Attendance & Payroll (AttendX) - reverse of 003_kv_schema_pilot.sql.
-- Drops ONLY the pilot_ap_* tables the pilot created - never touches the
-- real production ap_* tables, the test_ap_* tables, nor any other table
-- in alcove_attendance. Run this ONCE, before full go-live, after the
-- pilot's own real employees have been (separately, deliberately)
-- migrated/re-registered into the production ap_* tables - this script
-- does not do that migration itself, it only wipes the now-redundant
-- pilot tables afterward. See ROADMAP.md's Go-live checklist for the
-- exact order.
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS pilot_ap_sets;
DROP TABLE IF EXISTS pilot_ap_kv;

SET FOREIGN_KEY_CHECKS = 1;
