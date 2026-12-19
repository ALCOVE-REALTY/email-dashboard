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
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const payCycleService = require('./payCycleService');

const PREFIX = 'ap-holiday:';
const DATES_KEY = 'ap-holiday-dates';
const AUDIT_GROUP = 'attendance-payroll-holidays';
const TYPES = ['National', 'Festival', 'Company'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getClient() {
  return apStore.getClient();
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

// PERF FIX (2026-12, manager-panel build) - optional 2nd `cachedDates`
// param, additive/backward-compatible (every existing caller that omits
// it gets byte-identical behavior, one live `getRecord` call per date as
// before). A caller evaluating MANY dates/employees in one request (the
// manager bootstrap's today+cycle-replay evaluation for a 100+ person
// team) can instead pass a single already-fetched Set of every known
// holiday date string (build one from `listHolidays()`, called ONCE) so
// this never becomes an unbounded per-day store round trip - this was
// measured as the dominant remaining cost (several THOUSAND individual
// `redis.get` calls for a 120-member team's cycle-replay) after every
// other prefetch fix in attendanceEngine.js/coLedgerService.js had
// already been applied for that same build.
async function isHoliday(dateStr, cachedDates) {
  if (!isValidDateString(dateStr)) return false;
  const d = new Date(dateStr + 'T00:00:00');
  if (d.getDay() === 0) return true; // Sunday - always off, same as the existing holidaysService convention
  if (cachedDates) return cachedDates.has(dateStr);
  return Boolean(await getRecord(dateStr));
}

// §6b cutover, step 1 ONLY (copy the data in) - your own direct
// instruction limits this to AP_LOCAL_STORE testing, never live/production
// data; steps 2/3 (pointing holidaysService.isHoliday()/listHolidayDates()
// at this store, making the old SUBH Settings page read-only) are NOT done
// here - those touch src/aiAssistant/holidaysService.js and its real
// consumers (automationService.js/workflowService.js/whatsappAssistant.js),
// which stays untouched per "don't touch WI/SUBH's old files" - deferred
// to a later, separately-approved step.
//
// Hard-refuses outside AP_LOCAL_STORE (never trusts the caller to only
// invoke this safely - same structural-guard convention as devLogin.js/
// employeeAuthService's own devModeEnabled()). Idempotent: a second call
// is a safe no-op once ap_holidays already has ANY record. Never deletes
// or touches the OLD 'subh-holidays' key at all - this is a copy, not a
// cutover, so there is nothing to clean up or expire yet.
//
// Writes the Redis record directly (not via upsertHoliday) because
// upsertHoliday's own closed-pay-cycle guard exists to stop an OWNER
// EDIT to an already-locked payroll period - it would silently reject
// most of a real holiday list (which spans past dates by design) if used
// here. A bulk historical import is not an edit, so that guard does not
// apply to it.
async function migrateFromSubhHolidays(by) {
  if (!apStore.isLocalStoreEnabled()) {
    return { ok: false, error: 'This migration only runs with AP_LOCAL_STORE=1 (local testing) - never against the real/production store. Running it against live data needs your explicit "ok" and a backup first, per the handover\'s own rule.' };
  }
  const existing = await listHolidays();
  if (existing.length) return { ok: true, migrated: 0, alreadyDone: true };
  const holidaysService = require('../aiAssistant/holidaysService'); // lazy require - avoids any load-time coupling to this older module
  const oldList = await holidaysService.listHolidayDates(); // [{date, label}]
  if (!oldList.length) return { ok: true, migrated: 0, nothingToMigrate: true };
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  let migrated = 0;
  const skipped = [];
  for (const item of oldList) {
    const date = String((item && item.date) || '').trim();
    if (!isValidDateString(date)) { skipped.push(date || '(blank)'); continue; }
    // The old store never recorded a type (National/Festival/Company) -
    // 'National' is a reasonable default, not a guess at a specific
    // holiday's real nature; the owner can correct any individual one
    // from the real Holidays page once this is actually promoted.
    const record = {
      date, name: String((item && item.label) || '').trim(), type: 'National',
      createdBy: by || 'migration', createdAt: Date.now(), updatedBy: by || 'migration', updatedAt: Date.now()
    };
    await redis.set(PREFIX + date, JSON.stringify(record));
    await redis.sadd(DATES_KEY, date);
    migrated++;
  }
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'migrated-from-subh-holidays', before: null, after: { migrated, skipped }, source: by || 'migration' });
  return { ok: true, migrated, skipped };
}

// Test-only (never reads/respects the closed-cycle lock, unlike
// deleteHoliday) - lets a test reset a record the migration test above
// deliberately created in a closed cycle, which the real deleteHoliday
// would otherwise correctly refuse to remove.
async function __deleteForTestIgnoringClosedCycle(date) {
  const redis = getClient();
  if (!redis) return;
  await redis.del(PREFIX + date);
  await redis.srem(DATES_KEY, date);
}

module.exports = {
  TYPES, isValidDateString,
  listHolidays, getRecord, upsertHoliday, deleteHoliday, isHoliday,
  migrateFromSubhHolidays, __deleteForTestIgnoringClosedCycle
};
