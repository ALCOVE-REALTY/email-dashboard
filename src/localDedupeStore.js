// Local (in-process + on-disk) fallback for WhatsApp send-dedup state -
// LIVE INCIDENT (2026-11-28), direct instruction. Root cause: the
// "already handled"/"already sent" bookkeeping lived ONLY in Upstash
// Redis (KV), and every write to it was wrapped in a bare
// `catch (err) { /* best effort */ }` - a KV write failure (confirmed
// that night: "KV p95 2205ms", "Data store unreachable: fetch failed")
// silently did nothing instead of blocking anything, so the SAME
// incoming messages/reminders kept looking "not yet handled" on every
// later poll tick and got re-sent 10-15x over.
//
// This module is the FIRST fallback, not the last resort - direct
// instruction: "fail closed must not freeze SUBH during short KV
// slowness: use the local fallback first, and only hold + alert when
// neither KV nor the fallback can record it." KV remains the PRIMARY,
// durable, cross-process source of truth (this module never replaces it
// as the thing other processes/instances can read) - this just keeps the
// SAME guarantees available for the lifetime of THIS process even while
// KV is slow/down, which is what actually matters for the much more
// common case (a KV blip lasting seconds-to-minutes within one process's
// uptime, not a full outage).
//
// On-disk persistence (STORE_FILE) is a genuine best-effort extra on top
// of the in-process Map - it survives a restart of THIS process, but
// whether it survives a full container recreate depends on whether the
// deploy actually mounts a persistent volume for the app's working
// directory (confirm this with whoever manages Alcove Deploy). Even if
// it doesn't, the in-process layer alone already closes the much more
// common failure mode this incident actually showed (KV flaky for
// minutes while the SAME process keeps polling), so this degrades
// gracefully rather than being load-bearing on an assumption we can't
// verify from here.
const fs = require('fs');
const path = require('path');

// WA_LOCAL_DEDUPE_STORE_PATH is a test-only override seam (scripts/testBootstrap.js
// sets a unique per-process path) - without it every parallel test process shared
// this one fixed file and one suite's _resetForTest()/write clobbered another's
// mid-test (the recurring check-duplicate-send-incident 'survives a RESTART' flake).
// Unset in production, so the real path is unchanged.
const STORE_FILE = process.env.WA_LOCAL_DEDUPE_STORE_PATH
  || path.join(__dirname, '..', 'data', 'wa-local-dedupe-store.json');
const SAVE_DEBOUNCE_MS = 300;

let store = new Map(); // key -> { value: any, expiresAt: number|null }
let saveTimer = null;
let loaded = false;
let pendingFlushResolvers = []; // test-only - see _flushForTest

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      const now = Date.now();
      for (const [k, v] of Object.entries(raw)) {
        if (v && (!v.expiresAt || v.expiresAt > now)) store.set(k, v);
      }
    }
  } catch (err) { /* a corrupt/missing local file never blocks startup - just starts empty */ }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const dir = path.dirname(STORE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const obj = {};
      for (const [k, v] of store) obj[k] = v;
      fs.writeFileSync(STORE_FILE, JSON.stringify(obj));
    } catch (err) {
      // Disk genuinely unwritable - the caller's own KV-then-local
      // fallback chain is what decides whether to hold+alert; this
      // module itself never throws out of a write, it just means this
      // particular write didn't reach disk (the in-process Map above
      // already has it either way, which is what setLocal's own
      // immediate return value reflects).
    } finally {
      const resolvers = pendingFlushResolvers;
      pendingFlushResolvers = [];
      resolvers.forEach((resolve) => resolve());
    }
  }, SAVE_DEBOUNCE_MS);
  if (saveTimer.unref) saveTimer.unref();
}

// Test-only - resolves once the current debounced save has actually reached
// disk (or immediately if nothing is pending), so a test can wait for a real
// state instead of a fixed sleep racing SAVE_DEBOUNCE_MS under CPU load.
function _flushForTest() {
  if (!saveTimer) return Promise.resolve();
  return new Promise((resolve) => { pendingFlushResolvers.push(resolve); });
}

function pruneExpired(key) {
  const entry = store.get(key);
  if (entry && entry.expiresAt && entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry;
}

function setLocal(key, value, ttlMs) {
  ensureLoaded();
  store.set(key, { value, expiresAt: ttlMs ? Date.now() + ttlMs : null });
  scheduleSave();
}

function getLocal(key) {
  ensureLoaded();
  const entry = pruneExpired(key);
  return entry ? entry.value : undefined;
}

// ---------------- Handled-message dedup (id-based and content-based) ----------------
const HANDLED_ID_TTL_MS = 30 * 24 * 60 * 60 * 1000; // matches HANDLED_IDS_TTL_SECONDS
function handledIdLocalKey(contactId) { return 'handled-id:' + contactId; }
function isHandled(contactId, id) {
  const set = getLocal(handledIdLocalKey(contactId));
  return Array.isArray(set) && set.includes(String(id));
}
function markHandled(contactId, id) {
  const key = handledIdLocalKey(contactId);
  const existing = getLocal(key) || [];
  const set = new Set(existing);
  set.add(String(id));
  setLocal(key, Array.from(set), HANDLED_ID_TTL_MS);
}
// LIVE INCIDENT (2026-12), direct instruction - isHandled (read) then
// markHandled (write), as two separate calls, left a real race window: a
// concurrent caller (catchUpAfterGap running alongside the ongoing
// pollOnce tick loop, with no lock between them) could call isHandled
// BEFORE the first caller's own markHandled had run, see "not yet
// handled" too, and reply AGAIN - the exact mechanism behind messages
// answered 2-3x after a reconnect. This collapses check+mark into ONE
// call - this file's own store never awaits anything in between, so for
// concurrent callers within this one process (the only place a race is
// even possible - a separate process would need KV's own equivalent,
// see whatsappAssistant.js's claimMessageHandled) this is naturally
// atomic: whichever call runs first wins the claim, every later one for
// the same id sees it already taken.
function claimHandled(contactId, id) {
  const key = handledIdLocalKey(contactId);
  const existing = getLocal(key) || [];
  const set = new Set(existing);
  const strId = String(id);
  if (set.has(strId)) return false;
  set.add(strId);
  setLocal(key, Array.from(set), HANDLED_ID_TTL_MS);
  return true;
}
function handledContentLocalKey(contactId) { return 'handled-content:' + contactId; }
function isHandledByContent(contactId, contentKey) {
  const set = getLocal(handledContentLocalKey(contactId));
  return Array.isArray(set) && set.includes(contentKey);
}
function markHandledByContent(contactId, contentKey) {
  const key = handledContentLocalKey(contactId);
  const existing = getLocal(key) || [];
  const set = new Set(existing);
  set.add(contentKey);
  setLocal(key, Array.from(set), HANDLED_ID_TTL_MS);
}

// ---------------- Per-recipient "same content, don't resend within N hours" ----------------
function sentContentLocalKey(phone) { return 'sent-content:' + phone; }
function wasContentSentRecently(phone, contentHash, windowMs) {
  const entries = getLocal(sentContentLocalKey(phone)) || [];
  const cutoff = Date.now() - windowMs;
  return entries.some((e) => e.hash === contentHash && e.ts >= cutoff);
}
function recordContentSent(phone, contentHash, windowMs) {
  const key = sentContentLocalKey(phone);
  const cutoff = Date.now() - windowMs;
  const entries = (getLocal(key) || []).filter((e) => e.ts >= cutoff);
  entries.push({ hash: contentHash, ts: Date.now() });
  setLocal(key, entries, windowMs);
}

// ---------------- Last-seen message id per chat (KV-then-local-fallback) ----------------
// LIVE INCIDENT (2026-11-28), direct instruction - getLastSeenId had NO
// try/catch at all (unlike almost every other read in this codebase) - a
// bare KV read failure threw straight out of it, aborting this contact's
// ENTIRE processing for the tick (never just the mark-handled step),
// which is exactly the "must not freeze during short KV slowness" case
// the local fallback exists to prevent. 30-day TTL, same as the handled-
// id sets (a lastSeenId this stale is already long past useful anyway).
const LAST_SEEN_ID_TTL_MS = 30 * 24 * 60 * 60 * 1000;
function lastSeenIdLocalKey(contactId) { return 'last-seen-id:' + contactId; }
function getLastSeenIdLocal(contactId) {
  const v = getLocal(lastSeenIdLocalKey(contactId));
  return typeof v === 'number' ? v : null; // null = "never cached here", distinct from 0 (a real, legitimate cursor value)
}
function setLastSeenIdLocal(contactId, id) {
  setLocal(lastSeenIdLocalKey(contactId), Number(id) || 0, LAST_SEEN_ID_TTL_MS);
}

// ---------------- Per-recipient send-frequency circuit breaker ----------------
function sendTimestampsLocalKey(phone) { return 'send-ts:' + phone; }
function recentSendCount(phone, windowMs) {
  const cutoff = Date.now() - windowMs;
  const entries = (getLocal(sendTimestampsLocalKey(phone)) || []).filter((ts) => ts >= cutoff);
  return entries.length;
}
function recordSend(phone, windowMs) {
  const key = sendTimestampsLocalKey(phone);
  const cutoff = Date.now() - windowMs;
  const entries = (getLocal(key) || []).filter((ts) => ts >= cutoff);
  entries.push(Date.now());
  setLocal(key, entries, windowMs);
}

function _resetForTest() {
  store = new Map();
  loaded = false;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  pendingFlushResolvers.forEach((resolve) => resolve());
  pendingFlushResolvers = [];
  try { if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE); } catch (err) { /* best effort */ }
}

module.exports = {
  setLocal, getLocal,
  isHandled, markHandled, claimHandled, isHandledByContent, markHandledByContent,
  wasContentSentRecently, recordContentSent,
  recentSendCount, recordSend,
  getLastSeenIdLocal, setLastSeenIdLocal,
  _resetForTest, _flushForTest, STORE_FILE
};
