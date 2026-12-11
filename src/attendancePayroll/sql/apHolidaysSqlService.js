// SUPERSEDED (2026-12, strategy-pivot round, owner-approved) - this
// bespoke per-store table/service was the FIRST reference migration,
// but the approved strategy is now a generic KV adapter
// (src/attendancePayroll/sql/apKvSqlClient.js + ap_kv/ap_sets) that every
// config-shaped store (holidays included) rides through via apStore.js
// with ZERO store-specific SQL code - see
// scripts/check-attendance-payroll-kv-holidays-parity.js for the proof
// that apHolidaysService.js's own exact call sequence behaves
// identically against that generic adapter. This file, its migration
// script, and its own check script are kept as-is (not deleted) - an
// extra, already-working, already-tested reference/validation case for
// "what a bespoke per-store SQL service looks like", and because
// deleting someone else's already-reviewed, committed work without a
// correctness reason seemed like the wrong call to make unilaterally.
// They are simply no longer the plan - do not build the other 13
// config-shaped stores this way; see this round's final report.
//
// Attendance & Payroll - ap_holidays / test_ap_holidays SQL-backed service
// (2026-12, SQL driver/migration round - the first reference migration,
// chosen as the simplest ap_*Service for this exact reason: one small
// table, a trivial primary key (`date`), no joins, no derived math).
//
// Deliberately mirrors src/attendancePayroll/apHolidaysService.js's own
// PUBLIC SURFACE exactly - same function names, same argument shapes, same
// return shapes ({ok, error}/{ok, record}), the same closed-pay-cycle
// guard (payCycleService.isDateInClosedCycle), the same settingsAuditLog
// group ('attendance-payroll-holidays') - so that switching
// apHolidaysService.js's own consumers over to this module, once approved,
// is a pure require()-swap at the call sites, never a rewrite of this
// service's own callers. See this round's final report for the EXACT
// 1-line change apHolidaysService.js itself would need - that file is a
// pre-existing shared file and is intentionally NOT touched here (see
// this project's "Parallel rules - SQL driver/migration ONLY" / isolation
// rules: a shared-file change is listed back to the main session, never
// made directly by this agent).
//
// NOT wired into any route or consumer yet. Only reachable today via:
//   - scripts/ap-migrate-holidays-to-sql.js (the one-time Redis -> SQL copy)
//   - scripts/check-attendance-payroll-sql-holidays.js (this file's own test)
// Exactly like apSqlClient.js itself, this module opens no connection and
// has zero effect until one of those two deliberately requires it.
const apSqlClient = require('./apSqlClient');
const payCycleService = require('../payCycleService');
const settingsAuditLog = require('../../aiAssistant/settingsAuditLog');

const AUDIT_GROUP = 'attendance-payroll-holidays'; // SAME group apHolidaysService.js already writes to - one combined audit trail across the eventual cutover, never a second parallel log
const TYPES = ['National', 'Festival', 'Company'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TABLE = 'holidays'; // -> apSqlClient.tableName('holidays') = 'ap_holidays' or 'test_ap_holidays'

// Same validation as apHolidaysService.js's own isValidDateString - kept
// byte-identical on purpose (local wall-clock fields, never
// toISOString(), so a valid IST calendar date is never shifted a day by a
// UTC conversion; still correctly rejects a calendar-impossible date like
// Feb 30, which rolls over to a different day whose fields won't match).
function isValidDateString(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return false;
  const rebuilt = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return rebuilt === s;
}

// mysql2 returns a DATE column as a JS Date (local-tz midnight, with
// `dateStrings` not set here) - normalized back to a plain 'YYYY-MM-DD'
// string using LOCAL fields (never toISOString(), same UTC-shift pitfall
// isValidDateString's own comment already explains) so a round-tripped
// record's `date` field is byte-identical to what was written.
function dateColumnToYmd(value) {
  if (value instanceof Date) {
    return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  }
  return String(value).slice(0, 10);
}

function rowToRecord(row) {
  if (!row) return null;
  return {
    date: dateColumnToYmd(row.date),
    name: row.name,
    type: row.type,
    createdBy: row.created_by || null,
    createdAt: row.created_at ? new Date(row.created_at).getTime() : null,
    updatedBy: row.updated_by || null,
    updatedAt: row.updated_at ? new Date(row.updated_at).getTime() : null,
    checkSource: row.check_source || null
  };
}

async function getRecord(date) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE `date` = :date', { date });
  return rows.length ? rowToRecord(rows[0]) : null;
}

async function listHolidays() {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY `date` ASC');
  return rows.map(rowToRecord);
}

async function upsertHoliday({ date, name, type, by }) {
  if (!isValidDateString(date)) return { ok: false, error: 'Enter a valid date.' };
  if (!TYPES.includes(type)) return { ok: false, error: 'Type must be National, Festival, or Company.' };
  const before = await getRecord(date);
  // Same §6b rule apHolidaysService.js enforces: a date inside a closed
  // pay cycle (past its 24th cutoff) cannot be added, edited or removed -
  // payroll already used it. Checked for both a brand-new date and an
  // edit to an existing one, identically to the Redis-backed version.
  if (payCycleService.isDateInClosedCycle(date)) {
    return { ok: false, error: 'That date is in a closed pay cycle (its 24th cutoff has passed) and can no longer be changed.' };
  }
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const nowIso = new Date();
  const record = {
    date, name: String(name || '').trim(), type,
    createdBy: (before && before.createdBy) || by || null,
    createdAt: (before && before.createdAt) || nowIso,
    updatedBy: by || null, updatedAt: nowIso
  };
  await pool.query(
    'INSERT INTO ' + table + ' (`date`, name, type, created_by, created_at, updated_by, updated_at) ' +
    'VALUES (:date, :name, :type, :createdBy, :createdAt, :updatedBy, :updatedAt) ' +
    'ON DUPLICATE KEY UPDATE name = VALUES(name), type = VALUES(type), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)',
    {
      date: record.date, name: record.name, type: record.type,
      createdBy: record.createdBy,
      createdAt: before ? new Date(before.createdAt) : record.createdAt,
      updatedBy: record.updatedBy, updatedAt: record.updatedAt
    }
  );
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after: record, source: by || null });
  return { ok: true, record };
}

async function deleteHoliday(date, by) {
  const before = await getRecord(date);
  if (!before) return { ok: false, error: 'That holiday was not found.' };
  if (payCycleService.isDateInClosedCycle(date)) {
    return { ok: false, error: 'That date is in a closed pay cycle (its 24th cutoff has passed) and can no longer be removed.' };
  }
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query('DELETE FROM ' + table + ' WHERE `date` = :date', { date });
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'deleted', before, after: null, source: by || null });
  return { ok: true };
}

async function isHoliday(dateStr) {
  if (!isValidDateString(dateStr)) return false;
  const d = new Date(dateStr + 'T00:00:00');
  if (d.getDay() === 0) return true; // Sunday - always off, same convention as apHolidaysService.js
  return Boolean(await getRecord(dateStr));
}

// Bulk-insert helper used ONLY by scripts/ap-migrate-holidays-to-sql.js -
// a single multi-row INSERT IGNORE (the `date` PK makes this naturally
// idempotent: a date already present in the table is silently skipped,
// never double-inserted, never thrown on) wrapped in one transaction so a
// partial failure never leaves a half-migrated table. Returns how many
// rows the statement actually affected (MySQL's own affectedRows for
// INSERT IGNORE - a skipped duplicate does not count). Never touches
// Redis/audit log - the caller (the migration script) is responsible for
// its own single summary audit entry, exactly like
// apHolidaysService.migrateFromSubhHolidays already does for its own
// batch migration.
async function bulkInsertForMigration(records, checkSource) {
  if (!records.length) return { inserted: 0 };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const placeholders = records.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = [];
    for (const r of records) {
      values.push(r.date, r.name, r.type, r.createdBy || null,
        r.createdAt ? new Date(r.createdAt) : new Date(),
        r.updatedBy || null,
        r.updatedAt ? new Date(r.updatedAt) : new Date(),
        checkSource || null);
    }
    const [result] = await conn.query(
      'INSERT IGNORE INTO ' + table + ' (`date`, name, type, created_by, created_at, updated_by, updated_at, check_source) VALUES ' + placeholders,
      values
    );
    await conn.commit();
    return { inserted: result.affectedRows || 0 };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  TYPES, isValidDateString,
  listHolidays, getRecord, upsertHoliday, deleteHoliday, isHoliday,
  bulkInsertForMigration
};
