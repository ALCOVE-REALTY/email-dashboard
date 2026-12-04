// Attendance & Payroll (WI) - Phase 2: the NEW ap_holidays store
// (handover §5/§6b - "the single master"). This file is deliberately
// named apHolidaysService (not holidaysService) to avoid any collision
// with the existing src/aiAssistant/holidaysService.js, which this phase
// does NOT touch yet - the cutover (copying its data in here, pointing
// its isHoliday()/listHolidayDates() reads at this store, and making the
// old SUBH Settings -> Holidays page read-only) is a separate, explicitly
// gated step per the user's own rule ("existing data migration needs an
// 'ok' first") - this store starts empty and stands alone until that
// step is approved and run.
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const payCycleService = require('./payCycleService');

const PREFIX = 'ap-holiday:';
const DATES_KEY = 'ap-holiday-dates';
const AUDIT_GROUP = 'attendance-payroll-holidays';
const TYPES = ['National', 'Festival', 'Company'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

// Validated against LOCAL wall-clock fields, never toISOString() (which
// converts to UTC - in any positive-offset timezone like IST, that
// silently shifts a valid local date back a day and rejects it). Still
// correctly rejects a calendar-impossible date like Feb 30 (it rolls
// over to a different day whose local fields won't match `s`).
function isValidDateString(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return false;
  const rebuilt = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return rebuilt === s;
}

async function getRecord(date) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + date);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}

async function listHolidays() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const dates = (await redis.smembers(DATES_KEY)) || [];
    if (!dates.length) return [];
    const raws = await redis.mget(...dates.map((d) => PREFIX + d));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } })
      .filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  } catch (err) { return []; }
}

async function upsertHoliday({ date, name, type, by }) {
  if (!isValidDateString(date)) return { ok: false, error: 'Enter a valid date.' };
  if (!TYPES.includes(type)) return { ok: false, error: 'Type must be National, Festival, or Company.' };
  const before = await getRecord(date);
  // §6b - "A date inside a closed pay cycle (after its 24th) cannot be
  // added, edited or removed - payroll already used it." Checked for
  // BOTH a brand-new date and an edit to an existing one.
  if (payCycleService.isDateInClosedCycle(date)) {
    return { ok: false, error: 'That date is in a closed pay cycle (its 24th cutoff has passed) and can no longer be changed.' };
  }
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  const record = {
    date, name: String(name || '').trim(), type,
    createdBy: (before && before.createdBy) || by || null,
    createdAt: (before && before.createdAt) || Date.now(),
    updatedBy: by || null, updatedAt: Date.now()
  };
  await redis.set(PREFIX + date, JSON.stringify(record));
  await redis.sadd(DATES_KEY, date);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after: record, source: by || null });
  return { ok: true, record };
}

async function deleteHoliday(date, by) {
  const before = await getRecord(date);
  if (!before) return { ok: false, error: 'That holiday was not found.' };
  if (payCycleService.isDateInClosedCycle(date)) {
    return { ok: false, error: 'That date is in a closed pay cycle (its 24th cutoff has passed) and can no longer be removed.' };
  }
  const redis = getClient();
  await redis.del(PREFIX + date);
  await redis.srem(DATES_KEY, date);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'deleted', before, after: null, source: by || null });
  return { ok: true };
}

async function isHoliday(dateStr) {
  if (!isValidDateString(dateStr)) return false;
  const d = new Date(dateStr + 'T00:00:00');
  if (d.getDay() === 0) return true; // Sunday - always off, same as the existing holidaysService convention
  return Boolean(await getRecord(dateStr));
}

module.exports = {
  TYPES, isValidDateString,
  listHolidays, getRecord, upsertHoliday, deleteHoliday, isHoliday
};
