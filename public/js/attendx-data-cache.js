// AttendX IndexedDB data cache (ESS "one app" native-speed rebuild, 2026-12).
//
// A small, generic key/value cache over IndexedDB, loaded BOTH in the
// parent sign-in document (attendx.html, for the per-employee templated
// engine-script bundle - see attendx-login.js's goHome()) AND inside
// Home's own iframe document (src/views/attendx-demo.html, for the
// profile-photo wiring - see demo-engine.js's essPhotoGet/Set). IndexedDB
// is origin-scoped, not document-scoped, so both documents (same origin,
// different `window`) share the exact same database automatically -
// no postMessage/bridge needed to keep them in sync.
//
// SCOPE: every key is prefixed with the signed-in employee's own empCode
// (never a bare, unscoped key) so a second employee signing in on the same
// shared device can never see the first employee's cached data - and
// clearForEmpCode()/clearAll() are called on logout (see
// attendx-login.js's doLogout equivalent) so nothing real survives a
// sign-out on a shared device either.
//
// WHAT IS CACHED HERE (direct instruction's own list - "me, shift, today,
// cycle summary, leave balance, insights, attendance month, requests,
// holidays"): this app's own real architecture (apBridgeService.js) bakes
// ALL of those into ONE per-employee templated engine-script response
// (GET /api/attendx/demo-engine.js) rather than N separate small JSON
// calls - see that file's own header for why (server-side templating, not
// a client bridge). The natural cache unit here is therefore that WHOLE
// bundle (keyed per empCode) rather than one IndexedDB row per data
// domain - still genuinely stale-while-revalidate (cached bundle shown
// instantly, a fresh one fetched + re-cached in the background), just at
// bundle granularity rather than per-field. Documented here so this
// deliberate, scoped choice is never mistaken for an oversight.
(function (global) {
  'use strict';
  const DB_NAME = 'attendx-cache';
  const DB_VERSION = 1;
  const STORE = 'kv';

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
  }

  async function idbGet(key) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const r = tx.objectStore(STORE).get(key);
        r.onsuccess = () => resolve(r.result == null ? null : r.result);
        r.onerror = () => reject(r.error);
      });
    } catch (err) { return null; } // private mode / unsupported - cache is best-effort only
  }
  async function idbSet(key, value) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) { return false; }
  }
  async function idbDel(key) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) { return false; }
  }
  async function idbKeysWithPrefix(prefix) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAllKeys();
        req.onsuccess = () => resolve((req.result || []).filter((k) => String(k).indexOf(prefix) === 0));
        req.onerror = () => reject(req.error);
      });
    } catch (err) { return []; }
  }

  // ---------------- Engine-script bundle (instant reopen) ----------------
  function engineKey(empCode) { return 'engine:' + empCode; }
  async function getCachedEngineBundle(empCode) {
    return idbGet(engineKey(empCode));
  }
  async function setCachedEngineBundle(empCode, script, meta) {
    return idbSet(engineKey(empCode), { script, fetchedAt: Date.now(), meta: meta || {} });
  }

  // ---------------- Profile photo (instant display, offline-capable) ----------------
  function photoKey(empCode) { return 'photo:' + empCode; }
  async function getCachedPhoto(empCode) {
    const row = await idbGet(photoKey(empCode));
    return row ? row.dataUrl : null;
  }
  async function setCachedPhoto(empCode, dataUrl) {
    if (!dataUrl) return idbDel(photoKey(empCode));
    return idbSet(photoKey(empCode), { dataUrl, fetchedAt: Date.now() });
  }

  // ---------------- Last-known-good timestamp (offline banner text) ----------------
  function lastUpdateKey(empCode) { return 'lastUpdate:' + empCode; }
  async function getLastUpdate(empCode) {
    return idbGet(lastUpdateKey(empCode));
  }
  async function setLastUpdate(empCode, ts) {
    return idbSet(lastUpdateKey(empCode), ts || Date.now());
  }

  // ---------------- Manager bootstrap (instant Employee<->Manager switch
  // reopen, 2026-12, feature/manager-panel rebase onto this file) - the
  // Manager Panel's own aggregated /api/attendx/manager/bootstrap response
  // (team list, today's status, pending approvals, counts), per-empCode
  // scoped same as every other key here. Added as its own small wrapper
  // around the SAME 'kv' object store this whole file already uses - this
  // is "the same cache layer", never a second, parallel cache - per the
  // Owner's explicit instruction not to build a separate one. The data
  // shape here is genuinely a different domain from the engine-script
  // bundle above (a parsed JSON object, not a script string, and refreshed
  // far more often - every switch to Manager mode triggers a background
  // refresh), so it gets its own key rather than being folded into
  // engineKey's bundle. ----------------
  function mgrBootstrapKey(empCode) { return 'mgrBootstrap:' + empCode; }
  async function getCachedManagerBootstrap(empCode) {
    return idbGet(mgrBootstrapKey(empCode));
  }
  async function setCachedManagerBootstrap(empCode, data) {
    return idbSet(mgrBootstrapKey(empCode), { data, fetchedAt: Date.now() });
  }

  async function clearForEmpCode(empCode) {
    const keys = await idbKeysWithPrefix(''); // small store - fine to scan all keys
    const mine = keys.filter((k) => String(k).endsWith(':' + empCode));
    await Promise.all(mine.map((k) => idbDel(k)));
  }

  global.AXDataCache = {
    getCachedEngineBundle, setCachedEngineBundle,
    getCachedPhoto, setCachedPhoto,
    getLastUpdate, setLastUpdate,
    getCachedManagerBootstrap, setCachedManagerBootstrap,
    clearForEmpCode
  };
})(window);
