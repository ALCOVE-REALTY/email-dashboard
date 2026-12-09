-- Attendance & Payroll (AttendX) - TEST-PREFIXED CHECK DATA (2026-12,
-- direct instruction). Same real rows as 002_check_data.sql, loaded into
-- the test_ap_* tables (001_schema_test.sql) instead of the real ap_*
-- production tables - production ap_* tables carry NO check data (see
-- 999_delete_check_data.sql, already run against production).
-- Every row below is copied from Subhodeep's own REAL local-store records
-- (.local-store/attendance-test/store.json) - no demo/sample names, no
-- fabricated rows. Every row is tagged check_source = 'local-test' so it
-- can be removed with one DELETE per table later (see
-- 999_delete_check_data_test.sql).
--
-- Deliberately NOT loaded (direct instruction, item 3): face templates,
-- salary revisions, OTP/session/one-time-code records - those tables
-- exist (001_schema.sql) but stay empty in this pass.
--
-- Also NOT loaded (no real record exists to copy, not a choice made
-- here):
--   - test_ap_holidays: the real local store has no holiday record at all yet
--     (never created via the real Holidays page) - nothing to copy.
--   - test_ap_audit: this local dev checkout's .env has no KV_REST_API_URL/
--     KV_REST_API_TOKEN configured (confirmed by grep - 0 matches), so
--     settingsAuditLog.js (which always targets the REAL production
--     Upstash, independent of AP_LOCAL_STORE) has been a silent no-op
--     for every action taken this session, including the device-binding
--     reset just run - there is no real audit entry sitting anywhere
--     accessible from here to copy. This is very likely configured in
--     the actual Alcove Deploy production environment; it simply isn't
--     present in this local checkout, which is arguably a good thing
--     (a local dev run can never accidentally write to the real
--     production audit trail).
--
-- test_ap_shift_assignments note: the one real rule-version record below
-- (changed_by = subhodeep@alcoverealty.in, his own genuine edit) still
-- carries 3 old test-fixture employee codes (SAL1/E1/E2) alongside the
-- one real employee (AR000209) in its own assignments object - that is
-- what is really stored today; not fabricated by this file.

-- ---------------------------------------------------------------------
-- 1. Shift rules/policy - one real rule version (Subhodeep's own edit,
--    2026-11-25 effective date)
-- ---------------------------------------------------------------------
INSERT INTO test_ap_rule_versions (id, effective_from, changed_by, changed_at, check_source) VALUES
('mx8z21prlb663y', '2026-11-25', 'subhodeep@alcoverealty.in', FROM_UNIXTIME(1796484371.739), 'local-test');

INSERT INTO test_ap_shifts (version_id, code, name, is_off, start_time, end_time, required_hours, half_day_hours, max_in_time, grace_minutes, grace_days, late_action, check_source) VALUES
('mx8z21prlb663y', 'HO1', 'General Shift', 0, '09:00', '18:30', 8.5, 4.5, '10:00', 10, 5, 'HD', 'local-test'),
('mx8z21prlb663y', 'HO2', 'Saturday Shift', 0, '09:00', '16:30', 6.5, 3.5, '10:00', 10, 5, 'HD', 'local-test'),
('mx8z21prlb663y', 'HO3', 'Weekly Off / Comp Off Shift', 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'local-test'),
('mx8z21prlb663y', 'SALES1', 'General Shift', 0, '09:30', '19:00', 8.5, 4.5, '10:30', 0, 0, 'HD', 'local-test'),
('mx8z21prlb663y', 'SALES2', 'Weekly Off / Comp Off Shift', 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'local-test'),
('mx8z21prlb663y', 'S1', 'General Day Shift', 0, '08:00', '18:00', 10, 5, NULL, 10, 0, 'MARK', 'local-test'),
('mx8z21prlb663y', 'S2', 'Night Shift', 0, '20:00', '06:00', 10, 5, NULL, 0, 0, 'NONE', 'local-test'),
('mx8z21prlb663y', 'WO', 'Weekly Off', 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'local-test');

INSERT INTO test_ap_shift_policies (version_id, code, name, days, px_lop, late_per, multi, ot_co, ot_half, ot_full, off_half, off_full, co_valid, co_auto_adj, check_source) VALUES
('mx8z21prlb663y', 'HO', 'Head Office', JSON_ARRAY('HO3','HO1','HO1','HO1','HO1','HO1','HO2'), 1, 0, 0, 0, 5, 10, 4.5, 8.5, 'month', 0, 'local-test'),
('mx8z21prlb663y', 'SALES', 'Site - Sales & Marketing', JSON_ARRAY('SALES2','SALES1','SALES1','SALES1','SALES1','SALES1','SALES1'), 1, 0, 0, 0, 5, 10, 4.5, 8.5, 'month', 0, 'local-test'),
('mx8z21prlb663y', 'SITE', 'Site', JSON_ARRAY('WO','S1','S1','S1','S1','S1','S1'), 1, 3, 1, 1, 5, 10, 5, 10, '30', 1, 'local-test');

INSERT INTO test_ap_shift_assignments (version_id, emp_code, policy_code, shift_override, check_source) VALUES
('mx8z21prlb663y', 'SAL1', 'HO', NULL, 'local-test'),
('mx8z21prlb663y', 'E1', 'HO', NULL, 'local-test'),
('mx8z21prlb663y', 'E2', 'SITE', NULL, 'local-test'),
('mx8z21prlb663y', 'AR000209', 'HO', NULL, 'local-test');

-- ---------------------------------------------------------------------
-- 2. Policy (current stored config, merged with the app's own defaults
--    for any field not yet saved - exactly what policyService.getPolicy()
--    would hand back at runtime; livenessMode 'blink' normalized to 'ai'
--    per normalizeLivenessMode, since 'blink' is a retired legacy value)
-- ---------------------------------------------------------------------
INSERT INTO test_ap_policy (id, face_threshold, liveness_mode, liveness_pass_score, liveness_challenge_score, liveness_majority_threshold, spoof_mode, pf_rate, pf_ceiling, esic_limit, esic_ee_rate, esic_er_rate, wfh_monthly_cap, pl_annual, ot_multiplier, hr_whatsapp_number, updated_by, updated_at, check_source) VALUES
(1, 0.50, 'ai', 0.70, 0.40, 0.45, 'shadow', 0.12, 15000, 21000, 0.0075, 0.0325, 4, 15, 0, '919830000001', NULL, NULL, 'local-test');

-- ---------------------------------------------------------------------
-- 3. Office locations (both real, saved by Subhodeep)
-- ---------------------------------------------------------------------
INSERT INTO test_ap_office_locations (id, name, lat, lng, radius_m, updated_by, updated_at, check_source) VALUES
('mxbme1613lkkmj', 'Home Test', 22.685799, 88.342678, 1000, 'subhodeep@alcoverealty.in', FROM_UNIXTIME(1796548161.385), 'local-test'),
('mxcue9xkoxot28', 'Head Office', 22.531929, 88.343425, 999, 'subhodeep@alcoverealty.in', FROM_UNIXTIME(1796622075.848), 'local-test');

-- ---------------------------------------------------------------------
-- 4. AR000356's real punches (IN/OUT, 2026-12-06, "Home Test" location) -
--    legacy face-result shape in the source record ({score,dist,live})
--    predates the current {score,dist,liveScore,livenessMode,challenge}
--    shape - live_score/liveness_mode/challenge_* left NULL since the
--    real stored record genuinely has no value for them.
-- ---------------------------------------------------------------------
INSERT INTO test_ap_punches (id, emp_code, type, server_ts, shift_date, lat, lng, accuracy_m, mode, office_id, distance_m, outdoor_access_id, duty, site, face_score, face_dist, live_score, liveness_mode, challenge_direction, challenge_passed, spoof_suspected, client_timestamp, check_source) VALUES
('mxbmeghq921e91', 'AR000356', 'IN', FROM_UNIXTIME(1796548181.244), '2026-12-06', 22.685719068807924, 88.34263442490555, 131, 'OFFICE', 'mxbme1613lkkmj', 10, NULL, NULL, 'Home Test', 70, 0.355, NULL, NULL, NULL, NULL, 0, '2026-12-06 09:09:41.225', 'local-test'),
('mxbmesmvmh7u7l', 'AR000356', 'OUT', FROM_UNIXTIME(1796548196.983), '2026-12-06', 22.685799148922264, 88.34267753089114, 125, 'OFFICE', 'mxbme1613lkkmj', 0, NULL, NULL, 'Home Test', 68, 0.383, NULL, NULL, NULL, NULL, 0, '2026-12-06 09:09:56.977', 'local-test');

-- ---------------------------------------------------------------------
-- 5. Leave/WFH substitute - NO real test_ap_leave_request record exists yet
--    in the local store (never applied for one). The one real,
--    genuinely-HR-credited leave-ledger row that DOES exist (AR000209,
--    Bereavement Leave, Subhodeep's own real credit) is loaded instead,
--    into its own real table (test_ap_leave_ledger) - flagged here as a
--    substitution, not a fabricated leave REQUEST.
-- ---------------------------------------------------------------------
INSERT INTO test_ap_leave_ledger (id, emp_code, emp_name, type, days, remark, `by`, `at`, check_source) VALUES
('mxar3a2p644ezk', 'AR000209', 'Suman Kotal', 'BL', 4, 'Live bridge verification credit', 'subhodeep@alcoverealty.in', FROM_UNIXTIME(1796495591.617), 'local-test');
