// Attendance & Payroll - pilot_ap_* MySQL daily backup (2026-12, direct
// instruction, pilot-blocking task 2). "pilot_ap_* MySQL backup (daily
// JSON export to Google Drive, reusing the existing backup pattern)."
//
// Reuses the SAME mechanism as aiAssistant/fullStoreBackupService.js
// (JSON export -> Drive upload into the one shared "Backup" folder ->
// manifest -> 30-day retention prune -> a 02:00-05:00 IST daily window,
// checked on whatsappPollScheduler.js's existing 30s tick, same as that
// service's own checkDailyBackup) - not a second, parallel backup
// system. What differs is the SOURCE: this reads the real pilot_ap_kv /
// pilot_ap_sets MySQL tables (a plain SELECT * each - small pilot
// headcount, no SCAN/pipelining complexity needed, unlike the generic
// Redis-key export this is modeled on) instead of scanning Redis keys.
//
// Structural guard (same "Structural safety over prompts" convention as
// apSqlClient.js's own resolveTablePrefix): refuses to export unless
// AP_PILOT_MODE=1 AND the resolved table prefix is genuinely
// apSqlClient.PILOT_PREFIX - a plain env misconfiguration (or this
// module accidentally called while pointed at production) must fail
// loudly, never silently back up (or worse, think it backed up) the
// wrong table set.
const apSqlClient = require('./sql/apSqlClient');
const { Readable } = require('stream');
const subhDriveAuth = require('../subhDriveAuth');
const subhDriveGuard = require('../subhDriveGuard');
const fullStoreBackupService = require('../aiAssistant/fullStoreBackupService');

function assertPilotContext() {
  if (!apSqlClient.isPilotModeEnabled()) throw new Error('AP_PILOT_MODE is not "1" - refusing to run the pilot MySQL backup outside pilot mode.');
  const prefix = apSqlClient.resolveTablePrefix(); // throws its own clear error on any other misconfiguration
  if (prefix !== apSqlClient.PILOT_PREFIX) throw new Error('AP_DB_TABLE_PREFIX resolved to "' + prefix + '", not "' + apSqlClient.PILOT_PREFIX + '" - refusing to run the pilot MySQL backup against the wrong tables.');
}

// Every normalized table that now exists (2026-12, MySQL source-of-truth
// round, A7 item 6) - the 5 pre-existing ones (punches, leave_requests +
// its own trail child table, outdoor_requests, holidays, audit) plus
// this round's own 4 new ones (daily_attendance, comp_off,
// device_bindings + its own device_owners reverse-index child table,
// face_registrations).
//
// NONE OF THESE HAVE A pilot_ap_* TABLE TODAY (flagged explicitly, same
// gap v_daily_attendance's own "no pilot twin" comment calls out) - the
// pilot currently only has the generic KV adapter (pilot_ap_kv/
// pilot_ap_sets), never a normalized pilot_ap_punches/pilot_ap_comp_off/
// etc. Creating those tables is a materially larger, unapproved scope
// expansion (mirroring 8 more tables under a third prefix), not
// something this item's own brief asks for or that's inferable from it -
// so rather than either (a) silently doing that extra work, or (b)
// crashing this already-working daily backup the moment it's deployed,
// each table below is queried defensively: a genuinely missing
// pilot-prefixed table (MySQL errno 1146, ER_NO_SUCH_TABLE) is reported
// as `{ rows: [], tableMissing: true }` rather than thrown - the pilot
// kv/sets export (today's real, working backup) is NEVER put at risk by
// this extension, and the moment a normalized pilot_ap_* table is ever
// actually created (a separate, later, explicitly-approved step), this
// same code starts including its real rows automatically, with no
// further change needed here.
const NORMALIZED_TABLES = [
  'punches', 'leave_requests', 'leave_request_trail', 'outdoor_requests',
  'holidays', 'audit', 'daily_attendance', 'comp_off',
  'device_bindings', 'device_owners', 'face_registrations',
  // Owner-approved additions (2026-12, ess-one-app + push-notifications
  // merge) - same defensive tableMissing handling above applies: each
  // starts out missing in pilot_ap_ until its own setup script is run
  // there (a separate, explicitly-approved step), and is picked up
  // automatically the moment it's created, with no further change here.
  'profile_photos', 'push_subscriptions'
];

async function selectAllOrMissing(pool, baseName) {
  const table = apSqlClient.tableName(baseName);
  try {
    const [rows] = await pool.query('SELECT * FROM ' + table);
    return { rows, tableMissing: false };
  } catch (err) {
    if (err && (err.code === 'ER_NO_SUCH_TABLE' || err.errno === 1146)) {
      return { rows: [], tableMissing: true };
    }
    throw err;
  }
}

async function exportPilotTables() {
  assertPilotContext();
  const pool = apSqlClient.getPool();
  const [kvRows] = await pool.query('SELECT * FROM ' + apSqlClient.tableName('kv'));
  const [setRows] = await pool.query('SELECT * FROM ' + apSqlClient.tableName('sets'));

  const normalized = {};
  const normalizedSummary = {};
  for (const baseName of NORMALIZED_TABLES) {
    const { rows, tableMissing } = await selectAllOrMissing(pool, baseName);
    normalized[baseName] = rows;
    normalizedSummary[baseName] = { count: rows.length, tableMissing };
  }

  return {
    exportedAt: new Date().toISOString(),
    summary: Object.assign({ kvCount: kvRows.length, setsCount: setRows.length }, normalizedSummary),
    kv: kvRows,
    sets: setRows,
    normalized
  };
}

// Same shared "Backup" Drive folder as fullStoreBackupService (direct
// instruction's own "reusing the existing backup pattern") - the
// `ap-pilot-` filename prefix is what keeps these distinguishable from
// the general SUBH store backups sitting in the same folder, not a
// second folder.
async function uploadBackupToDrive(backup, filename) {
  if (!subhDriveAuth.isAuthenticated()) throw new Error('SUBH Drive is not connected yet - visit /subh-drive-auth to complete the one-time consent before a backup can be uploaded.');
  const drive = subhDriveAuth.getDriveClient();
  const backupFolderId = await fullStoreBackupService.getBackupFolderId(drive);
  const buffer = Buffer.from(JSON.stringify(backup), 'utf8');
  const file = await subhDriveGuard.guardedUploadFile(drive, backupFolderId, filename, 'application/json', Readable.from(buffer));
  return { fileId: file.data.id, url: file.data.webViewLink || ('https://drive.google.com/file/d/' + file.data.id + '/view') };
}

// Durable manifest + 30-day retention prune, same shape as
// fullStoreBackupService's own (a SEPARATE Redis list key, so pruning
// one backup type can never evict/miscount the other's entries).
const MANIFEST_KEY = 'ap-pilot-sql-backup-manifest';
const MANIFEST_MAX = 60; // daily cadence, well above a 30-day retention window
const RETENTION_DAYS = 30;

async function recordManifestEntry(entry) {
  // Manifest storage reuses the exact same Upstash client construction
  // fullStoreBackupService.js uses internally (KV_REST_API_URL/TOKEN or
  // UPSTASH_REDIS_REST_URL/TOKEN) - this backup's own manifest is
  // deliberately independent of apStore's pilot MySQL KV adapter (the
  // manifest describing a MySQL backup must not itself live inside that
  // same MySQL, in case the backup is needed BECAUSE MySQL is unreachable).
  const { Redis } = require('@upstash/redis');
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  if (!url || !token) return;
  const redis = new Redis({ url, token });
  try {
    await redis.lpush(MANIFEST_KEY, JSON.stringify(entry));
    await redis.ltrim(MANIFEST_KEY, 0, MANIFEST_MAX - 1);
  } catch (err) { /* best effort - a manifest-write failure must never undo a backup that already succeeded */ }
}
async function listManifest(limit) {
  const { Redis } = require('@upstash/redis');
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  if (!url || !token) return [];
  const redis = new Redis({ url, token });
  try {
    const raw = await redis.lrange(MANIFEST_KEY, 0, (limit || MANIFEST_MAX) - 1);
    return (raw || []).map((r) => { if (r && typeof r === 'object') return r; try { return JSON.parse(r); } catch (err) { return null; } }).filter(Boolean);
  } catch (err) { return []; }
}

async function runBackupNow() {
  const backup = await exportPilotTables();
  const filename = 'ap-pilot-' + backup.exportedAt.replace(/[:.]/g, '-') + '.json';
  const drive = await uploadBackupToDrive(backup, filename);
  const result = { exportedAt: backup.exportedAt, kvCount: backup.summary.kvCount, setsCount: backup.summary.setsCount, driveFileId: drive.fileId, driveLink: drive.url, filename };
  await recordManifestEntry(Object.assign({ fileId: drive.fileId, filename, driveLink: drive.url, createdAt: result.exportedAt }, backup.summary));
  return result;
}

// Daily 02:00-05:00 IST window, same gate shape as
// fullStoreBackupService.checkDailyBackup (istNow/window/retry-budget),
// kept under its OWN state/lock keys so the two backups' schedules never
// interfere with each other - a MySQL-side failure must never mark the
// general store backup "done" for the day, or vice versa.
const DAILY_STATE_KEY = 'ap-pilot-sql-backup-daily-state';
const DAILY_WINDOW_START_HOUR = 2;
const DAILY_WINDOW_END_HOUR = 5;
const DAILY_MAX_ATTEMPTS = 3;
const DAILY_RETRY_GAP_MS = 30 * 60 * 1000;
const DAILY_RUN_LOCK_KEY = 'ap-pilot-sql-backup-daily-run-lock';
const DAILY_RUN_LOCK_TTL_SECONDS = 10 * 60;

function istNow(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: get('year') + '-' + get('month') + '-' + get('day'), hour: Number(get('hour')), minute: Number(get('minute')) };
}
function freshDailyState(date) { return { date, status: 'pending', attempts: [], result: null }; }

function getStateRedisParams() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  return { url, token };
}
async function getDailyState() {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return null;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const raw = await redis.get(DAILY_STATE_KEY);
  if (!raw) return null;
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; }
}
async function saveDailyState(state) {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  await redis.set(DAILY_STATE_KEY, JSON.stringify(state));
}

async function runDailyAttempt(state, now) {
  const attemptAt = now.toISOString();
  try {
    const result = await runBackupNow();
    state.status = 'done';
    state.result = result;
    state.attempts.push({ at: attemptAt, ok: true, error: null });
    await pruneOldBackups().catch((err) => console.error('[ap-pilot-sql-backup] prune after daily backup failed: ' + err.message));
  } catch (err) {
    state.attempts.push({ at: attemptAt, ok: false, error: err.message });
  }
}

// Only ever does real work (even the cheap pilot-context check) once
// AP_PILOT_MODE=1 - outside pilot mode this is an instant no-op, exactly
// like fullStoreBackupService.checkDailyBackup is a no-op with no store
// configured, so wiring this into the scheduler is always safe even
// before pilot actually goes live.
async function checkDailyBackup(now = new Date()) {
  if (!apSqlClient.isPilotModeEnabled()) return;
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { date, hour } = istNow(now);
  let state = await getDailyState();
  const isNewDay = !state || state.date !== date;
  if (isNewDay) state = freshDailyState(date);

  const inWindow = hour >= DAILY_WINDOW_START_HOUR && hour < DAILY_WINDOW_END_HOUR;

  if (state.status === 'pending' && hour >= DAILY_WINDOW_END_HOUR) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  if (isNewDay) await saveDailyState(state);
  if (state.status !== 'pending' || !inWindow) return;

  if (state.attempts.length >= DAILY_MAX_ATTEMPTS) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  const lastAttempt = state.attempts[state.attempts.length - 1];
  if (lastAttempt && (now.getTime() - new Date(lastAttempt.at).getTime()) < DAILY_RETRY_GAP_MS) return;

  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const gotLock = await redis.set(DAILY_RUN_LOCK_KEY, '1', { nx: true, ex: DAILY_RUN_LOCK_TTL_SECONDS }).catch(() => null);
  if (!(gotLock === 'OK' || gotLock === true)) return;
  try {
    let fresh = await getDailyState();
    if (!fresh || fresh.date !== date) fresh = freshDailyState(date);
    if (fresh.status !== 'pending') return;
    if (fresh.attempts.length >= DAILY_MAX_ATTEMPTS) { fresh.status = 'failed_final'; await saveDailyState(fresh); return; }
    const freshLast = fresh.attempts[fresh.attempts.length - 1];
    if (freshLast && (now.getTime() - new Date(freshLast.at).getTime()) < DAILY_RETRY_GAP_MS) return;
    await runDailyAttempt(fresh, now);
    await saveDailyState(fresh);
  } finally {
    await redis.del(DAILY_RUN_LOCK_KEY).catch(() => {});
  }
}

async function pruneOldBackups() {
  const manifest = await listManifest(MANIFEST_MAX);
  const cutoffMs = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const stillGood = [];
  const toDelete = [];
  for (const entry of manifest) {
    if (new Date(entry.createdAt).getTime() < cutoffMs) toDelete.push(entry);
    else stillGood.push(entry);
  }
  if (toDelete.length === 0) return { deleted: 0, errors: [] };
  if (!subhDriveAuth.isAuthenticated()) return { deleted: 0, errors: toDelete.map((e) => ({ fileId: e.fileId, error: 'SUBH Drive is not connected' })) };
  const drive = subhDriveAuth.getDriveClient();
  const backupFolderId = await fullStoreBackupService.getBackupFolderId(drive);
  const errors = [];
  const keepAfterFailure = [];
  let deleted = 0;
  for (const entry of toDelete) {
    try {
      await subhDriveGuard.guardedDeleteManifestFile(drive, entry.fileId, backupFolderId);
      deleted++;
    } catch (err) {
      errors.push({ fileId: entry.fileId, filename: entry.filename, error: err.message });
      keepAfterFailure.push(entry);
    }
  }
  const { url, token } = getStateRedisParams();
  if (url && token) {
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url, token });
    const newManifest = stillGood.concat(keepAfterFailure);
    try {
      await redis.del(MANIFEST_KEY);
      for (let i = newManifest.length - 1; i >= 0; i--) await redis.lpush(MANIFEST_KEY, JSON.stringify(newManifest[i]));
    } catch (err) { /* best effort - the manifest can self-heal on the next cycle */ }
  }
  return { deleted, errors };
}

// HR console "N audit entries failed to sync"-style alert for THIS
// backup specifically (2026-12-17, direct instruction - the pilot SQL
// backup's own failure has never had a visible alert; only
// fullStoreBackupService's general Upstash backup does, via the exact
// same shape this mirrors: getDailyBackupState -> getBackupActionNeededItem
// -> workforceRoutes.js's merged /hr-assistant/action-needed list).
// Deliberately a SEPARATE card/kind from fullStoreBackupService's own -
// a MySQL-side failure must never be confused with (or silently hide)
// a general Upstash backup failure, or vice versa; the two backups
// already run under entirely separate state/lock keys for the same
// reason.
async function getBackupActionNeededItem() {
  const state = await getDailyState();
  if (!state || state.status !== 'failed_final' || state.cardDismissedAt) return null;
  const lastAttempt = (state.attempts && state.attempts[state.attempts.length - 1]) || null;
  const ts = new Date(lastAttempt ? lastAttempt.at : (state.date + 'T05:00:00+05:30')).getTime() || Date.now();
  return {
    kind: 'ap_pilot_sql_backup_failed',
    category: 'automations',
    chatId: null,
    name: 'Nightly pilot SQL backup',
    ts,
    ageMs: Math.max(0, Date.now() - ts),
    data: { date: state.date, attempts: state.attempts ? state.attempts.length : 0, lastError: lastAttempt ? lastAttempt.error : null }
  };
}
async function dismissBackupActionNeeded() {
  const state = await getDailyState();
  if (!state) return { ok: false, error: 'No backup state found.' };
  state.cardDismissedAt = new Date().toISOString();
  await saveDailyState(state);
  return { ok: true };
}

module.exports = {
  exportPilotTables, runBackupNow, checkDailyBackup, getDailyState, listManifest, pruneOldBackups,
  getBackupActionNeededItem, dismissBackupActionNeeded,
  // Exposed for tests only, same convention as apSqlClient.js's own
  // resetForTests - never called from production code.
  assertPilotContext
};
