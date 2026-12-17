// Attendance & Payroll - audit-to-SQL mirror hook (2026-12, direct
// instruction: "sob attendance-payroll audit event SQL-e jabe, pilot-gate
// na"). settingsAuditLog.js (src/aiAssistant/) is a SHARED file used by
// ~10 other, non-AP owner-settings stores too (see apAuditSqlService.js's
// own header) - it is explicitly out of scope to edit that file itself to
// add AP-specific SQL-mirroring behavior. Instead this module WRAPS the
// exported settingsAuditLog.logSettingsAudit reference from the outside,
// exactly the same "wrap the outer reference, never the shared file's own
// body" convention public/attendx-demo/apBridgeWrite.js already uses for
// demo-engine.js's persist()/saveOdr() - just applied server-side, once,
// at boot, instead of client-side per page load.
//
// Only attendance-payroll-* groups are ever mirrored (every one of the
// ~22 real AP call sites, confirmed by grep, already uses this prefix -
// see auditTrailService.js's own GROUP_PREFIX) - every other group (the
// ~10 non-AP owner-settings stores) passes through to the real,
// unmodified settingsAuditLog.logSettingsAudit completely untouched, with
// zero added latency (the prefix check is the very first thing the
// wrapper does, before anything else).
//
// The mirror itself is fire-and-forget from the real caller's own point
// of view - awaited here only up to the point of handing off to
// apAuditOutboxService.enqueueAndDeliver, which itself never throws and
// is never awaited by the ORIGINAL settingsAuditLog.logSettingsAudit
// caller (this wrapper returns the original call's own result immediately
// once ITS OWN await resolves - the mirror attempt runs after, not
// blocking the return). A slow or completely down SQL server can only
// ever add a short, SQL-timeout-bounded delay to the Upstash write's own
// caller's return in the worst case, never fail it outright and never
// skip the real (Upstash) write.
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const apAuditOutboxService = require('./sql/apAuditOutboxService');

const GROUP_PREFIX = 'attendance-payroll-';
const RETRY_TICK_INTERVAL_MS = 2 * 60 * 1000; // every 2 minutes - frequent enough that a transient SQL blip clears quickly, infrequent enough to never meaningfully load the database

let installed = false;
function install() {
  if (installed) return; // idempotent - safe to call from more than one boot path without double-wrapping
  installed = true;
  const origLog = settingsAuditLog.logSettingsAudit;
  settingsAuditLog.logSettingsAudit = async function (group, entry) {
    const result = await origLog.apply(this, arguments);
    if (typeof group === 'string' && group.startsWith(GROUP_PREFIX)) {
      // Fire-and-forget (not awaited) - the real caller already has its
      // own result above; this mirror attempt must never add to, or be
      // able to fail, that caller's own await chain. The try/catch here
      // (not just a trailing .catch()) is deliberate - a SYNCHRONOUS
      // throw from enqueueAndDeliver (found live while testing this,
      // not just a rejected promise) would otherwise propagate straight
      // out of this wrapper before .catch() is ever reached, failing the
      // real caller's own await on settingsAuditLog.logSettingsAudit.
      try {
        Promise.resolve(apAuditOutboxService.enqueueAndDeliver(group, entry)).catch(() => {});
      } catch (err) { /* best-effort - never lets a mirror failure reach the real caller */ }
    }
    return result;
  };
}

let tickerHandle = null;
let tickInFlight = false;
function startRetryTicker({ setIntervalFn = setInterval, intervalMs = RETRY_TICK_INTERVAL_MS } = {}) {
  if (tickerHandle) return tickerHandle; // idempotent - a second call never starts a second overlapping ticker
  tickerHandle = setIntervalFn(() => {
    if (tickInFlight) return; // overlap guard - a slow tick (large backlog, slow SQL) is never run twice at once
    tickInFlight = true;
    apAuditOutboxService.retryPendingOnce()
      .catch((err) => console.error('apAuditMirrorHook retry tick failed (best-effort, not rethrown):', err && err.message))
      .finally(() => { tickInFlight = false; });
  }, intervalMs);
  if (tickerHandle.unref) tickerHandle.unref(); // never keeps the process alive on its own (matches every other interval-based job in this app)
  return tickerHandle;
}

function stopRetryTicker() {
  if (tickerHandle) { clearInterval(tickerHandle); tickerHandle = null; }
}

// Test-only reset so a suite can re-install/re-wrap across multiple
// scenarios without process restarts (same convention as
// apSqlClient.resetForTests()).
function resetForTests() {
  installed = false;
  stopRetryTicker();
}

module.exports = { install, startRetryTicker, stopRetryTicker, resetForTests, GROUP_PREFIX };
