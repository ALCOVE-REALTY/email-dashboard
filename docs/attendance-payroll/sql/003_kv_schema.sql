-- Attendance & Payroll - GENERIC KV ADAPTER schema (2026-12, strategy
-- pivot - "SQL sub-agent-ke generic KV-adapter strategy-te redirect koro
-- (ap_kv + version/transaction; punches/leave/outdoor/audit normalized).
-- Holidays-er kaj ja hoyeche reuse."). Replaces the "one bespoke SQL
-- table per ap_*Service.js" plan (the 001_schema.sql tables for the 14
-- genuinely config-shaped stores - shift rules, holidays, office
-- locations, face templates, departments, device-binding, employee-auth,
-- policy, punch-flags, salary, section-access - are NOT dropped by this
-- file, but are now superseded: those stores migrate onto these two
-- generic tables via apStore.js's own get/set/del/mget/incr/sadd/srem/
-- smembers interface instead of a per-store table + per-store SQL
-- service file). Only 4 genuinely high-volume/report-heavy stores
-- (punches, leave_requests, outdoor_requests, audit) still get their own
-- real normalized tables - those already exist in 001_schema.sql and are
-- untouched here.
--
-- Two tables, mirroring src/attendancePayroll/apStore.js's own
-- makeLocalClient() reference semantics exactly (read directly from that
-- function while designing this - see this round's final report for the
-- exact behaviors matched, including its documented quirks):
--
--   ap_kv   - one row per apStore `get`/`set`/`del`/`mget`/`incr` key.
--             `value` is LONGTEXT, not JSON - apStore treats every value
--             as an opaque string (every real caller does its own
--             JSON.stringify/parse around apStore.get/set; incr() stores
--             a plain numeric string) - a JSON column would reject a
--             non-JSON string value and gains nothing here, since no
--             SQL-side JSON query/index is ever needed.
--             `version` increments on every successful write (plain set,
--             a won nx-claim, or incr) - not consumed by apStore's own
--             8-method interface today, but kept as a ready, generic
--             optimistic-concurrency/audit column per direct instruction
--             ("ap_kv + version/transaction") for any future caller that
--             needs it, and useful for forensics without one.
--             `expires_at` implements `ex` (seconds-to-live) - compared
--             against the DATABASE's own NOW(3), never a value computed
--             app-side and sent in, so two app servers with clocks a few
--             seconds apart can never disagree about whether a key is
--             expired.
--   ap_sets - one row per (set, member) pair, replacing apStore's
--             `sadd`/`srem`/`smembers`. `added_at` gives smembers() a
--             stable, deterministic order (insertion order) - the real
--             Upstash client and the local file-store client both
--             naturally return members in insertion order; a bare SQL
--             scan with no ORDER BY would otherwise return them in
--             primary-key (set_key, member) order instead, which is
--             alphabetical by member, not insertion order. (For
--             ap-holiday-dates specifically this happens to look
--             identical, since 'YYYY-MM-DD' alphabetical order already
--             IS chronological order and apHolidaysService.js re-sorts
--             by date regardless - but a different, future KV consumer
--             might not re-sort, so this is matched properly here rather
--             than relying on that coincidence.)
--
-- Conventions match 001_schema.sql: utf8mb4, InnoDB, a `check_source`
-- column (NULL for real production data, a reserved tag for test rows),
-- reserved words backtick-quoted (`key` here, same as `date`/`from`/
-- `to`/`by`/`at`/`group` elsewhere in this schema).
SET NAMES utf8mb4;

-- =====================================================================
-- 20. Generic KV adapter - ap_kv (apStore.js get/set/del/mget/incr)
-- =====================================================================
CREATE TABLE ap_kv (
  `key`         VARCHAR(255) NOT NULL,
  `value`       LONGTEXT     NULL,
  `version`     INT UNSIGNED NOT NULL DEFAULT 1,
  `expires_at`  DATETIME(3)  NULL,
  `updated_at`  DATETIME(3)  NOT NULL,
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (`key`),
  KEY idx_kv_expires_at (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =====================================================================
-- 21. Generic KV adapter - ap_sets (apStore.js sadd/srem/smembers)
-- =====================================================================
CREATE TABLE ap_sets (
  set_key       VARCHAR(255) NOT NULL,
  member        VARCHAR(500) NOT NULL,
  added_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  check_source  VARCHAR(20)  NULL,
  PRIMARY KEY (set_key, member)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
