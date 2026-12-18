// AttendX Web Push PWA (2026-12, feature/push-notifications, parallel
// branch - base pilot-candidate-6) - subscription storage. A brand-new,
// standalone table (`{prefix}push_subscriptions` -> ap_push_subscriptions /
// test_ap_push_subscriptions / pilot_ap_push_subscriptions, see
// scripts/ap-push-sql-setup.js for the exact schema) - never an ALTER on
// anything existing, same "new table, prefix-generic, safe at any prefix"
// reasoning as apProfilePhotoSqlService.js's own header (copied here almost
// verbatim, same shape, same author intent).
//
// One subscription ROW is one browser/device's own Push API subscription
// (per-device, not per-account - the same employee signed in on their phone
// AND their laptop gets two independent rows, each enabled/disabled on its
// own, exactly per the Owner's own "per device" instruction).
//
// Feature flag (direct instruction, same shape as
// apProfilePhotoSqlService.isProfilePhotoFeatureEnabled()): the push
// feature is considered "on" only once all 3 VAPID env vars
// (AP_VAPID_PUBLIC_KEY / AP_VAPID_PRIVATE_KEY / AP_VAPID_SUBJECT) are set -
// isPushFeatureEnabled() is the ONE place this is read; every other push
// code path (pushService.js, the subscribe/unsubscribe routes, the
// scheduler, push-client.js's own server-side gate via the public
// /api/attendx/push/vapid-public-key route) goes through this function or
// pushService.getVapidPublicKey(), never process.env directly. Never
// forced off by NODE_ENV (unlike demoModeAllowed/debugPunchAllowed - this
// is a real feature meant to go live in production too), only by its own
// default (any key missing => disabled everywhere, until the Owner sets
// all 3 real values on the deploy platform).
//
// Endpoint values are the single most sensitive thing this table holds (a
// real push endpoint URL can be used by anyone who has it to push a
// notification to that device) - NEVER logged anywhere in this file, not
// even truncated/partial. The actual unique-constraint column is
// endpoint_hash (a plain SHA-256 hex digest of the endpoint, computed here,
// never trusted from the client) rather than a UNIQUE index directly on the
// endpoint TEXT column itself - a real push endpoint URL length varies by
// browser/push service and can comfortably exceed MySQL's own safe
// unique-index key-length ceiling (especially under an older
// row_format/no innodb_large_prefix config this app can't assume every
// deploy target has) - hashing sidesteps that entirely rather than betting
// on a column-length cap that might truncate (and silently collide) a real
// endpoint some day.
const crypto = require('crypto');
const apSqlClient = require('./apSqlClient');

const TABLE = 'push_subscriptions'; // -> ap_push_subscriptions / test_ap_push_subscriptions / pilot_ap_push_subscriptions
const USER_AGENT_MAX = 190;

function isPushFeatureEnabled() {
  return Boolean(
    process.env.AP_VAPID_PUBLIC_KEY &&
    process.env.AP_VAPID_PRIVATE_KEY &&
    process.env.AP_VAPID_SUBJECT
  );
}

function endpointHash(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint)).digest('hex');
}

function rowToSubscription(row) {
  if (!row) return null;
  let prefs = {};
  if (row.prefs) {
    try { prefs = typeof row.prefs === 'string' ? JSON.parse(row.prefs) : row.prefs; } catch (err) { prefs = {}; }
  }
  return {
    id: row.id,
    empCode: row.emp_code,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    userAgent: row.user_agent,
    createdAt: row.created_at,
    lastOkAt: row.last_ok_at,
    enabled: Boolean(row.enabled),
    prefs
  };
}

// Server-side defaults (never trust a client-supplied prefs object wholesale -
// subscribe() below merges a client-supplied partial prefs object onto
// these, key-by-key, never replacing the whole thing with arbitrary
// client JSON).
const DEFAULT_PREFS = Object.freeze({
  // Employee-facing toggle.
  requestUpdates: true,
  // Manager-facing toggles (harmless/unused for an employee-only
  // subscription - a role switch within the SAME app, same device, is
  // exactly why these live beside each other on one row rather than
  // needing a second subscription per role).
  newRequests: true,
  dailyTeamSummary: true
});

function sanitizePrefs(input) {
  const out = Object.assign({}, DEFAULT_PREFS);
  if (input && typeof input === 'object') {
    for (const key of Object.keys(DEFAULT_PREFS)) {
      if (key in input) out[key] = Boolean(input[key]);
    }
  }
  return out;
}

// Upsert-by-endpoint (idempotent re-subscribe - the browser may call this
// again with the SAME endpoint, e.g. after a permission re-check; never a
// duplicate row). prefs is merged onto the existing row's own prefs (if
// any) rather than reset to defaults, so flipping "New requests" off and
// then the browser silently re-subscribing (a real Push API behavior on
// key rotation) never silently re-enables it.
async function upsertSubscription({ empCode, endpoint, p256dh, auth, userAgent, prefs }) {
  if (!empCode) throw new Error('empCode is required');
  if (!endpoint) throw new Error('endpoint is required');
  if (!p256dh || !auth) throw new Error('p256dh and auth are required');
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const hash = endpointHash(endpoint);
  const now = new Date();
  const ua = String(userAgent || '').slice(0, USER_AGENT_MAX);

  const existing = await getByEndpoint(endpoint);
  const mergedPrefs = sanitizePrefs(Object.assign({}, existing ? existing.prefs : {}, prefs || {}));

  await pool.query(
    'INSERT INTO ' + table + ' (emp_code, endpoint, endpoint_hash, p256dh, auth, user_agent, created_at, last_ok_at, enabled, prefs) ' +
    'VALUES (:empCode, :endpoint, :hash, :p256dh, :auth, :ua, :now, NULL, 1, :prefs) ' +
    'ON DUPLICATE KEY UPDATE emp_code = VALUES(emp_code), p256dh = VALUES(p256dh), auth = VALUES(auth), ' +
    'user_agent = VALUES(user_agent), enabled = 1, prefs = VALUES(prefs)',
    { empCode, endpoint, hash, p256dh, auth, ua, now, prefs: JSON.stringify(mergedPrefs) }
  );
  return getByEndpoint(endpoint);
}

async function getByEndpoint(endpoint) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const hash = endpointHash(endpoint);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE endpoint_hash = :hash', { hash });
  return rows.length ? rowToSubscription(rows[0]) : null;
}

async function removeByEndpoint(endpoint) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const hash = endpointHash(endpoint);
  const [result] = await pool.query('DELETE FROM ' + table + ' WHERE endpoint_hash = :hash', { hash });
  return { ok: true, removed: result.affectedRows > 0 };
}

// Every ENABLED subscription row for this employee (every device) - the
// real fan-out list for a per-employee send (request decided, comp-off
// credited). Disabled rows (auto-disabled after a 404/410, or the
// employee's own toggle turned off) are never returned here.
async function listEnabledForEmployee(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND enabled = 1', { empCode });
  return rows.map(rowToSubscription);
}

async function updatePrefs(empCode, endpoint, prefs) {
  const existing = await getByEndpoint(endpoint);
  if (!existing || existing.empCode !== empCode) return { ok: false, error: 'Subscription not found for this device.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const merged = sanitizePrefs(Object.assign({}, existing.prefs, prefs || {}));
  await pool.query('UPDATE ' + table + ' SET prefs = :prefs WHERE endpoint_hash = :hash', { prefs: JSON.stringify(merged), hash: endpointHash(endpoint) });
  return { ok: true, prefs: merged };
}

// RELIABILITY (direct instruction) - a 404/410 from the real push service
// means the subscription is gone for good (the browser un-subscribed, the
// device was reset, etc.) - auto-disabled here, never retried, never
// deleted outright (kept as a disabled row so a future duplicate
// subscribe-by-endpoint from the SAME now-dead endpoint, which shouldn't
// happen but costs nothing to handle gracefully, still upserts cleanly
// rather than fighting a stale unique-key row).
async function disableByEndpoint(endpoint) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query('UPDATE ' + table + ' SET enabled = 0 WHERE endpoint_hash = :hash', { hash: endpointHash(endpoint) });
}

async function markSendOk(endpoint) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query('UPDATE ' + table + ' SET last_ok_at = :now WHERE endpoint_hash = :hash', { now: new Date(), hash: endpointHash(endpoint) });
}

module.exports = {
  isPushFeatureEnabled,
  upsertSubscription, getByEndpoint, removeByEndpoint, listEnabledForEmployee,
  updatePrefs, disableByEndpoint, markSendOk,
  endpointHash, DEFAULT_PREFS, TABLE
};
