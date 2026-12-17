// Attendance & Payroll - common storage adapter (your own direct
// instruction: "ek-i interface jate code-er baki ongsho kichu bujhte na
// pare kon store cholche"). Every ap_*Service.js in this folder gets its
// Redis-like client from here instead of building its own `new Redis(...)`
// inline, so this is the ONE place that decides real vs. local-test store.
//
// Normally (AP_LOCAL_STORE unset) getClient() does EXACTLY what every
// ap_*Service.js used to do inline: read KV_REST_API_URL/TOKEN (or the
// UPSTASH_REDIS_REST_* aliases) and return a real @upstash/redis client,
// or null if unconfigured. Production/live behavior is byte-identical to
// before this file existed - see check-attendance-payroll-local-store.js.
//
// Set AP_LOCAL_STORE=1 (local dev .env only - never set in production)
// to swap in a JSON-file-backed store under .local-store/attendance-test/
// (gitignored) implementing the same get/set/del/sadd/srem/smembers/
// mget/incr surface this feature's services actually call. This is
// SEPARATE from, and does not touch, "subh-store" (the real production
// KV backend - see src/kvInstrumentation.js) or any pre-existing
// SUBH/WI file - every other feature (SUBH, Employee Data, Mediclaim,
// Doer Management, Interview Panel, holidaysService, etc.) keeps using
// its own independent real-Redis getClient() exactly as before.
const fs = require('fs');
const path = require('path');

const LOCAL_STORE_DIR = path.join(__dirname, '..', '..', '.local-store', 'attendance-test');
const LOCAL_STORE_FILE = path.join(LOCAL_STORE_DIR, 'store.json');

function isLocalStoreEnabled() {
  return process.env.AP_LOCAL_STORE === '1';
}

// AP_KV_SQL_ENABLED (2026-12, SQL driver/migration round, strategy pivot to
// a generic KV adapter) - default OFF, byte-identical behavior until set.
// With AP_LOCAL_STORE=1 alongside it, routes through the generic SQL KV
// adapter against test_ap_kv/test_ap_sets instead of the local JSON file;
// without AP_LOCAL_STORE, routes production through the real ap_kv/ap_sets
// tables instead of Redis. See src/attendancePayroll/sql/apKvSqlClient.js.
function isKvSqlEnabled() {
  return process.env.AP_KV_SQL_ENABLED === '1';
}
let kvSqlClientSingleton = null;
function getKvSqlClient() {
  if (!kvSqlClientSingleton) kvSqlClientSingleton = require('./sql/apKvSqlClient');
  return kvSqlClientSingleton;
}

// AP_LOCAL_STORE_PATH override (2026-12, direct instruction - same
// convention as punchService.js's own AP_CALIBRATION_CSV_PATH) - a
// developer's real manual-testing data lives in LOCAL_STORE_FILE, on
// disk, forever (there's no process-isolation the way testBootstrap's
// fake-Upstash HTTP server gives every OTHER ap_* store). An automated
// suite that genuinely needs to exercise AP_LOCAL_STORE=1 for real
// (check-attendance-payroll-local-store.js - everything else only ever
// monkeypatches apStore.isLocalStoreEnabled() itself, never touching
// this file at all, see that suite's own header) must redirect to its
// own throwaway file instead, every time, never the shared real one.
// AP_LOCAL_STORE_TEST_GUARD=1 (set alongside AP_LOCAL_STORE_PATH by
// testBootstrap.js, and by check-attendance-payroll-local-store.js
// itself) is the structural safety net for this: a context that
// declares itself a test run but somehow has NO path override refuses
// outright rather than silently falling back to the real file - this
// can only ever fire for a future suite that forgets to carry the
// override through (a child process, a new direct-dotenv script), not
// for the live dev server, which never sets either of these two vars.
function getLocalStorePath() {
  if (process.env.AP_LOCAL_STORE_PATH) return process.env.AP_LOCAL_STORE_PATH;
  if (process.env.AP_LOCAL_STORE_TEST_GUARD === '1') {
    throw new Error(
      'apStore: refusing to use the real .local-store/attendance-test/store.json ' +
      'file - AP_LOCAL_STORE_TEST_GUARD=1 is set but AP_LOCAL_STORE_PATH is not. ' +
      'Set AP_LOCAL_STORE_PATH to a throwaway file before enabling AP_LOCAL_STORE in a test run.'
    );
  }
  return LOCAL_STORE_FILE;
}

if (isLocalStoreEnabled()) {
  // Printed once at module load (required transitively by every ap_*
  // service as soon as server.js mounts attendancePayrollRoutes.js /
  // attendxRoutes.js), i.e. at server start, per your explicit request.
  console.log('Attendance & Payroll: LOCAL TEST STORE in use');
}

function loadLocalData(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { values: {}, sets: {} };
  }
}
function saveLocalData(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
}

let localClientSingleton = null;
function makeLocalClient() {
  // Resolved ONCE, outside loadLocalData's own try/catch, so the guard's
  // thrown error (above) is never silently swallowed as "no file yet".
  const file = getLocalStorePath();
  const data = loadLocalData(file);
  const values = data.values || {}; // key -> { v: string, exp: epochMs|null }
  const sets = data.sets || {};     // key -> string[]
  function isExpired(entry) { return Boolean(entry && entry.exp && Date.now() > entry.exp); }
  // Active expiry sweep (2026-12, direct instruction) - the local file
  // store has no background TTL eviction the way real Redis does (the
  // real @upstash/redis client expires a key server-side on its own,
  // whether or not anything ever reads it again); this file's own
  // isExpired() check above only ever fires lazily, on a .get() of that
  // EXACT key - an ap-otp:*/ap-onetime-code:* entry nobody ever reads
  // again (an unredeemed OTP, a one-time code that was never used)
  // would otherwise sit on disk forever. Swept on every write (cheap -
  // just a filter over whatever's already in memory), so the local
  // store never accumulates stale expired entries the way manual
  // testing already left behind once (see scripts/dev/ap-local-cleanup.js's
  // one-time fix for that backlog). No-op for the real Redis client -
  // this function only exists inside the local file-store client.
  function sweepExpired() {
    for (const k of Object.keys(values)) { if (isExpired(values[k])) delete values[k]; }
  }
  function persist() { sweepExpired(); saveLocalData(file, { values, sets }); }

  return {
    async get(key) {
      const entry = values[key];
      if (!entry) return null;
      if (isExpired(entry)) { delete values[key]; persist(); return null; }
      return entry.v;
    },
    async set(key, value, opts) {
      // nx (2026-12, direct instruction) - mirrors the real @upstash/redis
      // client's SET...NX: set only if the key doesn't already exist (or
      // has expired), atomically from the CALLER's point of view (this
      // whole function body runs synchronously, no await before the
      // existence check and the write - never a window for another call
      // to interleave). Used for store-level compare-and-set locking
      // (deviceBindingService's device-owner claim) that must also be
      // correct for the real multi-instance Redis client, not just this
      // single-process local-file stand-in.
      if (opts && opts.nx) {
        const existing = values[key];
        if (existing && !isExpired(existing)) return null;
      }
      const ex = opts && opts.ex ? Date.now() + opts.ex * 1000 : null;
      values[key] = { v: value, exp: ex };
      persist();
      return 'OK';
    },
    async del(key) {
      // Real Redis DEL removes a key regardless of its type (string or
      // set) - this must match that, or any sadd()+later-del() pattern
      // (e.g. punchTimingSummaryService's per-day sample set) silently
      // leaves the set behind forever under the local-file store.
      const existedValue = Object.prototype.hasOwnProperty.call(values, key);
      const existedSet = Object.prototype.hasOwnProperty.call(sets, key);
      delete values[key];
      delete sets[key];
      persist();
      return (existedValue || existedSet) ? 1 : 0;
    },
    async mget(...keys) {
      return keys.map((k) => {
        const entry = values[k];
        if (!entry || isExpired(entry)) return null;
        return entry.v;
      });
    },
    async incr(key) {
      const entry = values[key];
      const current = entry && !isExpired(entry) ? (parseInt(entry.v, 10) || 0) : 0;
      const next = current + 1;
      values[key] = { v: String(next), exp: entry ? entry.exp : null };
      persist();
      return next;
    },
    async sadd(key, ...members) {
      const arr = sets[key] || [];
      let added = 0;
      for (const m of members) { if (!arr.includes(m)) { arr.push(m); added++; } }
      sets[key] = arr;
      persist();
      return added;
    },
    async srem(key, ...members) {
      const arr = sets[key] || [];
      let removed = 0;
      for (const m of members) { const idx = arr.indexOf(m); if (idx !== -1) { arr.splice(idx, 1); removed++; } }
      sets[key] = arr;
      persist();
      return removed;
    },
    async smembers(key) {
      return (sets[key] || []).slice();
    }
  };
}

function getRealClient() {
  const { Redis } = require('@upstash/redis');
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

function getClient() {
  if (isKvSqlEnabled()) {
    return getKvSqlClient();
  }
  if (isLocalStoreEnabled()) {
    if (!localClientSingleton) localClientSingleton = makeLocalClient();
    return localClientSingleton;
  }
  return getRealClient();
}

module.exports = { getClient, isLocalStoreEnabled, isKvSqlEnabled, getLocalStorePath, DEFAULT_LOCAL_STORE_FILE: LOCAL_STORE_FILE };
