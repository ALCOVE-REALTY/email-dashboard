-- Attendance & Payroll - GENERIC KV ADAPTER schema, TEST-PREFIXED twin of
-- 003_kv_schema.sql. Byte-identical structure, table names prefixed
-- test_ap_ instead of ap_ - same alcove_attendance (production) database,
-- IT confirmed no separate test database will be provisioned. No
-- FOREIGN KEY/CHECK constraints exist on either table here, so (unlike
-- 001_schema_test.sql) there is no constraint-name collision risk to
-- rename - KEY/index names are scoped per-table in MySQL, not per-
-- database, so idx_kv_expires_at is safe to reuse as-is on test_ap_kv.
-- Loaded by AP_DB_TABLE_PREFIX=test_ap_ for local/test use; production
-- uses the real ap_* tables (003_kv_schema.sql), never this file.
SET NAMES utf8mb4;

CREATE TABLE test_ap_kv (
  `key`         VARCHAR(255) NOT NULL,
  `value`       LONGTEXT     NULL,
  `version`     INT UNSIGNED NOT NULL DEFAULT 1,
  `expires_at`  DATETIME(3)  NULL,
  `updated_at`  DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (`key`),
  KEY idx_kv_expires_at (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE test_ap_sets (
  set_key       VARCHAR(255) NOT NULL,
  member        VARCHAR(500) NOT NULL,
  added_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (set_key, member)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
