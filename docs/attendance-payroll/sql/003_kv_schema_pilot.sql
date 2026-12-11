-- Attendance & Payroll - GENERIC KV ADAPTER schema, PILOT-PREFIXED twin
-- of 003_kv_schema.sql (2026-12, direct instruction - "Pilot SQL KV
-- adapter-e alada prefix: pilot_ap_kv / pilot_ap_sets - Redis/Upstash/
-- subh-store na"). Byte-identical structure, table names prefixed
-- pilot_ap_ instead of ap_ - same alcove_attendance (production)
-- database, IT confirmed no separate database will be provisioned. No
-- FOREIGN KEY/CHECK constraints exist on either table here, so (unlike
-- 001_schema.sql) there is no constraint-name collision risk to rename -
-- KEY/index names are scoped per-table in MySQL, not per-database, so
-- idx_kv_expires_at is safe to reuse as-is on pilot_ap_kv.
-- Loaded by AP_DB_TABLE_PREFIX=pilot_ap_ + AP_PILOT_MODE=1 for the real
-- pilot (5-7 employees) - never the local/test tables (test_ap_*,
-- 003_kv_schema_test.sql) and never the real production tables (ap_*,
-- 003_kv_schema.sql). Pilot data is real usage, meant to survive a
-- restart - not wiped by any test run, and not mixed with production
-- rows.
SET NAMES utf8mb4;

CREATE TABLE pilot_ap_kv (
  `key`         VARCHAR(255) NOT NULL,
  `value`       LONGTEXT     NULL,
  `version`     INT UNSIGNED NOT NULL DEFAULT 1,
  `expires_at`  DATETIME(3)  NULL,
  `updated_at`  DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (`key`),
  KEY idx_kv_expires_at (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE pilot_ap_sets (
  set_key       VARCHAR(255) NOT NULL,
  member        VARCHAR(500) NOT NULL,
  added_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (set_key, member)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
