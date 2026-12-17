// Attendance & Payroll (WI) - AttendX employee authentication.
// Regular employees have no WI/HR login at all, so this is a separate
// auth system.
//
// LOGIN FLOW (professional) redesign (2026-12, direct instruction) - the
// rules this file now implements, in one place:
//   Screen 1 (mobile number):
//     - Number looked up in Employee Data via an in-memory phone index
//       (built once per employeeService cache generation, never a full
//       scan per request).
//     - No ACTIVE match (unknown OR inactive) -> the SAME "not registered"
//       message - an inactive employee is never told anything different.
//     - The same number on 2+ ACTIVE employees -> "linked to more than one
//       employee" + an HR alert (listLoginAlerts).
//     - AP_PILOT_MODE=1 and an ACTIVE employee not in AP_PILOT_EMPLOYEES
//       -> the "selected employees only" message (they ARE registered).
//     - Otherwise an OTP is generated and the provider is called; the
//       response waits for the provider's own accepted/failed answer
//       (bounded by providerTimeoutSec, default 10s) - Screen 2 only ever
//       opens once the code really went out.
//     - A pilot-allowlisted deployment (AP_TEST_WHATSAPP_ALLOWLIST) never
//       calls the provider for a number off the list - outside local dev
//       that is an immediate, clear "could not be sent" error (never a
//       spinner waiting on a send that will never happen, never a Screen 2
//       for a code nobody received). Local dev still gets Screen 2 + the
//       on-screen dev code.
//   Rate limits (getLoginPolicy - stored defaults, HR-editable via
//   saveLoginPolicy): resend cooldown 30s; 5 OTPs per number per hour;
//   10 number attempts per IP and per device per 15 minutes (unregistered
//   numbers count too).
//   Screen 2 (OTP): 5-minute validity; 5 wrong attempts -> the OTP is
//   cancelled ("Too many wrong attempts. Please request a new OTP.").
//   Session: "lifetime" - no time-based expiry. The cookie is re-issued
//   (rolling) so it never ages out in the browser; it ends ONLY on:
//     a) the employee's own Sign out
//     b) the registered mobile number changing in Employee Data
//     c) the employee becoming INACTIVE / leaving
//     d) HR resetting the device (deviceBindingService.resetBinding)
//     e) (login elsewhere is refused at login time by device binding)
//   Every protected request re-checks a-d from cached data (one epoch read
//   + one binding read, employee data from the shared 2-minute cache).
//   Audit (AUDIT_GROUP, mobile numbers always masked): otp-sent,
//   otp-send-failed, otp-request-refused, login-success, login-failed,
//   sign-out, auto-logout, login-duplicate-number, login-policy-changed.
//
// HR fallback (no-WhatsApp employees): a one-time login code HR generates
// from the console, audit-logged, single-use - unchanged.
const crypto = require('crypto');
const apStore = require('./apStore');
const employeeService = require('../employeeService');
const whatsapp = require('../whatsappService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const otpProviderService = require('./otpProviderService');
const signedCookie = require('./signedCookie');

const COOKIE_NAME = 'ap_emp_session';
// Browsers cap a cookie's own Max-Age at ~400 days; the session itself has
// no expiry - the cookie is simply re-issued well before this runs out.
const COOKIE_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const SESSION_ROLL_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const ONE_TIME_CODE_TTL_MS = 15 * 60 * 1000;
const AUDIT_GROUP = 'attendance-payroll-employee-auth';

const OTP_PREFIX = 'ap-otp:';
const EPOCH_PREFIX = 'ap-emp-session-epoch:';
const REVOKE_REASON_PREFIX = 'ap-emp-session-revoke:';
const ONE_TIME_CODE_PREFIX = 'ap-onetime-code:';
const RATE_NUMBER_PREFIX = 'ap-login-rate-num:';
const RATE_IP_PREFIX = 'ap-login-rate-ip:';
const RATE_DEVICE_PREFIX = 'ap-login-rate-dev:';
const DUP_ALERT_PREFIX = 'ap-login-dup-alert:';
const AUTO_LOGOUT_LOGGED_PREFIX = 'ap-login-autologout-logged:';
const LOGIN_POLICY_KEY = 'ap-login-policy';

// Exact user-facing texts (direct instruction - kept here, once).
const MSG = {
  invalidNumber: 'Please enter a valid 10-digit mobile number.',
  notRegistered: 'This mobile number is not registered in our HR records. Please contact HR.',
  duplicate: 'This number is linked to more than one employee. Please contact HR.',
  notInPilot: 'AttendX is currently available to selected employees only. Please continue with your current attendance method.',
  sendFailed: "We couldn't send the OTP right now. Please try again.",
  allowlistBlocked: 'OTP could not be sent to this number. Please contact HR.',
  tooManyWrong: 'Too many wrong attempts. Please request a new OTP.',
  otpExpired: 'This OTP has expired. Please request a new OTP.',
  mobileChanged: 'Your registered mobile number has changed. Please sign in again.',
  deviceSignedOut: 'This device has been signed out by HR. Please sign in again.',
  inactive: 'Your access is inactive. Please contact HR.',
  signedOut: 'You have been signed out. Please sign in again.'
};
function tooManyAttemptsMsg(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  return 'Too many attempts. Please try again in ' + min + ' minute' + (min === 1 ? '' : 's') + '.';
}
function incorrectOtpMsg(left) {
  return 'Incorrect OTP. ' + left + ' attempt' + (left === 1 ? '' : 's') + ' left.';
}

function getClient() {
  return apStore.getClient();
}
function requireSecret() {
  const secret = process.env.AP_EMP_SESSION_SECRET;
  if (!secret) throw new Error('AP_EMP_SESSION_SECRET is not configured');
  return secret;
}
async function getJson(key) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function setJson(key, value, ttlMs) {
  const redis = getClient();
  if (!redis) return;
  const opts = ttlMs ? { ex: Math.max(1, Math.ceil(ttlMs / 1000)) } : undefined;
  await redis.set(key, JSON.stringify(value), opts);
}
// Fire-and-forget audit - never adds latency to the login path itself.
function audit(entry) {
  settingsAuditLog.logSettingsAudit(AUDIT_GROUP, entry).catch(() => {});
}

// ---------------- Login policy (rate limits) ----------------
const DEFAULT_LOGIN_POLICY = Object.freeze({
  resendCooldownSec: 30,
  otpPerNumberPerHour: 5,
  attemptsPerIpPer15Min: 10,
  otpMaxWrongAttempts: 5,
  otpValidityMin: 5,
  providerTimeoutSec: 10
});
// Each field's allowed range - saveLoginPolicy rejects anything outside.
const LOGIN_POLICY_LIMITS = Object.freeze({
  resendCooldownSec: [10, 300],
  otpPerNumberPerHour: [1, 50],
  attemptsPerIpPer15Min: [1, 200],
  otpMaxWrongAttempts: [1, 10],
  otpValidityMin: [1, 30],
  providerTimeoutSec: [3, 30]
});
const POLICY_CACHE_MS = 30 * 1000;
let policyCache = null;
async function getLoginPolicy() {
  if (policyCache && Date.now() - policyCache.at < POLICY_CACHE_MS) return policyCache.value;
  const stored = await getJson(LOGIN_POLICY_KEY);
  const value = Object.assign({}, DEFAULT_LOGIN_POLICY);
  if (stored && typeof stored === 'object') {
    Object.keys(DEFAULT_LOGIN_POLICY).forEach((k) => {
      const n = Number(stored[k]);
      const [lo, hi] = LOGIN_POLICY_LIMITS[k];
      if (Number.isFinite(n) && n >= lo && n <= hi) value[k] = Math.round(n);
    });
  }
  policyCache = { at: Date.now(), value };
  return value;
}
async function saveLoginPolicy(patch, by) {
  const before = await getLoginPolicy();
  const next = Object.assign({}, before);
  for (const k of Object.keys(patch || {})) {
    if (!(k in DEFAULT_LOGIN_POLICY)) return { ok: false, error: 'Unknown setting: ' + k };
    const n = Number(patch[k]);
    const [lo, hi] = LOGIN_POLICY_LIMITS[k];
    if (!Number.isFinite(n) || n < lo || n > hi) return { ok: false, error: k + ' must be between ' + lo + ' and ' + hi + '.' };
    next[k] = Math.round(n);
  }
  if (!getClient()) return { ok: false, error: 'Store unavailable.' };
  await setJson(LOGIN_POLICY_KEY, next);
  policyCache = null;
  audit({ action: 'login-policy-changed', before, after: next, source: by || null });
  return { ok: true, policy: next };
}

// ---------------- Employee lookup (indexed) ----------------
// Built once per employeeService cache generation: getEmployeeData()
// returns the SAME array reference while its own 2-minute cache is warm,
// so a WeakMap keyed on that array rebuilds the index only when the
// underlying data actually changed - never a full scan per request.
const indexCache = new WeakMap();
function indexFor(employees) {
  let idx = indexCache.get(employees);
  if (idx) return idx;
  const byPhone = new Map();
  const byCode = new Map();
  for (const e of employees) {
    if (e.employeeId) byCode.set(e.employeeId, e);
    const p = e.contactNumber ? whatsapp.normalizePhone(e.contactNumber) : '';
    if (!p) continue;
    if (!byPhone.has(p)) byPhone.set(p, []);
    byPhone.get(p).push(e);
  }
  idx = { byPhone, byCode };
  indexCache.set(employees, idx);
  return idx;
}
async function loadIndex() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return indexFor(Array.isArray(employees) ? employees : []);
}
async function activeEmployeesByPhone(phone) {
  const idx = await loadIndex();
  return (idx.byPhone.get(whatsapp.normalizePhone(phone)) || []).filter((e) => e.status === 'ACTIVE');
}
async function findEmployeeByPhone(phone) {
  const matches = await activeEmployeesByPhone(phone);
  return matches.length === 1 ? matches[0] : (matches[0] || null);
}
async function findEmployeeByCode(empCode) {
  const idx = await loadIndex();
  return idx.byCode.get(empCode) || null;
}

// PILOT EMPLOYEE GATE - while AP_PILOT_MODE=1, ONLY the named pilot
// employees (AP_PILOT_EMPLOYEES) can log in at all.
function isPilotModeEnabled() {
  return process.env.AP_PILOT_MODE === '1';
}
function pilotAllowlist() {
  return String(process.env.AP_PILOT_EMPLOYEES || '').split(',').map((s) => s.trim()).filter(Boolean);
}
function isEmployeeInPilot(empCode) {
  if (!isPilotModeEnabled()) return true;
  return pilotAllowlist().includes(empCode);
}

// "+91 98XXX XX123" (direct instruction - same shape as the design ref).
function maskPhone(phone) {
  const d = whatsapp.normalizePhone(phone);
  const local = d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
  if (local.length !== 10) return local.length > 4 ? '•'.repeat(local.length - 4) + local.slice(-4) : local;
  return '+91 ' + local.slice(0, 2) + 'XXX XX' + local.slice(7);
}
// 10-digit Indian mobile (starts 6-9), after +91 / 0 / spaces / dashes.
function normalizeIndianMobile(input) {
  const d = whatsapp.normalizePhone(String(input || '').replace(/[^\d+]/g, ''));
  return /^91[6-9]\d{9}$/.test(d) ? d : null;
}
function phoneFingerprint(phone) {
  return crypto.createHmac('sha256', requireSecret()).update('phone:' + whatsapp.normalizePhone(phone)).digest('hex').slice(0, 20);
}
function randomOtp() {
  return String(crypto.randomInt(100000, 1000000));
}
function randomOneTimeCode() {
  return crypto.randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

// Local dev-only diagnostics (same gate as devLogin.js): never in
// production, never without AP_LOCAL_STORE=1.
function devModeEnabled() {
  return apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
}

// ---------------- Fixed-window rate counters ----------------
async function rateState(key) {
  const rec = await getJson(key);
  const now = Date.now();
  if (!rec || !rec.resetAt || now >= rec.resetAt) return { count: 0, resetAt: null };
  return rec;
}
async function rateBump(key, windowMs, state) {
  const now = Date.now();
  const resetAt = state && state.resetAt ? state.resetAt : now + windowMs;
  await setJson(key, { count: ((state && state.count) || 0) + 1, resetAt }, resetAt - now);
}

function refused(status, code, error, extra) {
  return Object.assign({ ok: false, status, code, error }, extra || {});
}

// The OTP send, bounded by the policy timeout. Resolves to
// {ok, skipped?, timedOut?, error?} - never throws.
async function sendWithTimeout(phone, code, timeoutSec) {
  let timer = null;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: false, timedOut: true, error: 'timeout' }), timeoutSec * 1000); });
  try {
    const sent = otpProviderService.sendOtp(phone, code)
      .then((r) => (r && r.ok !== false ? Object.assign({ ok: true }, r) : { ok: false, error: (r && r.error) || 'rejected', httpStatus: r && r.httpStatus }))
      .catch((err) => ({ ok: false, error: err.message }));
    return await Promise.race([sent, timeout]);
  } finally { clearTimeout(timer); }
}

async function requestOtp(phoneInput, ctx) {
  const { ip = null, deviceId = null } = ctx || {};
  const policy = await getLoginPolicy();
  const devMode = devModeEnabled();
  const normalized = normalizeIndianMobile(phoneInput);
  if (!normalized) return refused(400, 'invalid_number', MSG.invalidNumber);
  const masked = maskPhone(normalized);

  // Per-IP and per-device attempt limit - counts EVERY number attempt,
  // registered or not (stops number-probing).
  const windowMs = 15 * 60 * 1000;
  const ipKey = ip ? RATE_IP_PREFIX + ip : null;
  const devKey = deviceId ? RATE_DEVICE_PREFIX + String(deviceId).slice(0, 80) : null;
  const [ipState, devState] = await Promise.all([ipKey ? rateState(ipKey) : null, devKey ? rateState(devKey) : null]);
  for (const st of [ipState, devState]) {
    if (st && st.count >= policy.attemptsPerIpPer15Min) {
      audit({ action: 'otp-request-refused', after: { phone: masked, reason: 'ip-device-rate-limit' }, source: 'auto' });
      return refused(429, 'rate_limited', tooManyAttemptsMsg(st.resetAt - Date.now()));
    }
  }
  await Promise.all([ipKey ? rateBump(ipKey, windowMs, ipState) : null, devKey ? rateBump(devKey, windowMs, devState) : null]);

  const matches = await activeEmployeesByPhone(normalized);
  if (matches.length === 0) {
    if (devMode) console.log('[AttendX OTP][dev] no ACTIVE employee matched ' + normalized + '.');
    audit({ action: 'otp-request-refused', after: { phone: masked, reason: 'not-registered' }, source: 'auto' });
    return refused(404, 'not_registered', MSG.notRegistered);
  }
  if (matches.length > 1) {
    await raiseDuplicateNumberAlert(normalized, matches);
    return refused(409, 'duplicate_number', MSG.duplicate);
  }
  const emp = matches[0];
  if (!isEmployeeInPilot(emp.employeeId)) {
    audit({ action: 'otp-request-refused', after: { empCode: emp.employeeId, phone: masked, reason: 'not-in-pilot' }, source: 'auto' });
    return refused(403, 'not_in_pilot', MSG.notInPilot);
  }

  const now = Date.now();
  const [existing, numState] = await Promise.all([getJson(OTP_PREFIX + normalized), rateState(RATE_NUMBER_PREFIX + normalized)]);
  const cooldownMs = policy.resendCooldownSec * 1000;
  if (existing && existing.lastSentAt && now - existing.lastSentAt < cooldownMs) {
    const sec = Math.ceil((cooldownMs - (now - existing.lastSentAt)) / 1000);
    return refused(429, 'cooldown', 'Please wait ' + sec + ' seconds before requesting another OTP.', { retryAfterSec: sec });
  }
  if (numState.count >= policy.otpPerNumberPerHour) {
    audit({ action: 'otp-request-refused', after: { empCode: emp.employeeId, phone: masked, reason: 'number-rate-limit' }, source: 'auto' });
    return refused(429, 'rate_limited', tooManyAttemptsMsg(numState.resetAt - now));
  }

  const allowlistBlocked = otpProviderService.isBlockedByAllowlist(normalized);
  if (allowlistBlocked && !devMode) {
    console.log('[AttendX OTP] AP_TEST_WHATSAPP_ALLOWLIST set - no OTP sent to employee ' + emp.employeeId + ' (not on the allowlist)');
    audit({ action: 'otp-request-refused', after: { empCode: emp.employeeId, phone: masked, reason: 'not-on-send-allowlist' }, source: 'auto' });
    return refused(403, 'allowlist_blocked', MSG.allowlistBlocked);
  }

  const code = randomOtp();
  const record = { code, empCode: emp.employeeId, expiresAt: now + policy.otpValidityMin * 60000, attempts: 0, lastSentAt: now, sendStatus: 'pending' };
  if (devMode) console.log('DEV OTP for ' + normalized + ': ' + code);
  // Save and send in parallel - the record must exist the moment Screen 2
  // could possibly submit, and saving never needs to wait for the send.
  const [, sendResult] = await Promise.all([
    setJson(OTP_PREFIX + normalized, record, policy.otpValidityMin * 60000 + cooldownMs),
    allowlistBlocked ? Promise.resolve({ ok: true, skipped: true }) : sendWithTimeout(normalized, code, policy.providerTimeoutSec)
  ]);
  if (!sendResult.ok) {
    console.log('[AttendX OTP] send FAILED for employee ' + emp.employeeId + ': ' + (sendResult.timedOut ? 'timeout after ' + policy.providerTimeoutSec + 's' : sendResult.error) +
      (sendResult.httpStatus ? ' (HTTP ' + sendResult.httpStatus + ')' : ''));
  }
  // Local dev only (never production): local testing must never depend on
  // WhatsApp actually delivering - the on-screen dev code is the fallback.
  if (!sendResult.ok && !devMode) {
    const redis = getClient();
    if (redis) await redis.del(OTP_PREFIX + normalized).catch(() => {});
    audit({ action: 'otp-send-failed', after: { empCode: emp.employeeId, phone: masked, reason: sendResult.timedOut ? 'timeout' : 'provider-error', provider: otpProviderService.activeProviderName() }, source: 'auto' });
    return refused(502, 'send_failed', MSG.sendFailed);
  }
  // Bookkeeping (one parallel write pair) - awaited so the per-number count
  // is persisted before the client can possibly send its next request.
  await Promise.all([
    rateBump(RATE_NUMBER_PREFIX + normalized, 60 * 60 * 1000, numState),
    setJson(OTP_PREFIX + normalized, Object.assign({}, record, { sendStatus: !sendResult.ok ? 'failed' : sendResult.skipped ? 'skipped' : 'sent' }), policy.otpValidityMin * 60000 + cooldownMs)
  ]).catch(() => {});
  audit({ action: 'otp-sent', after: { empCode: emp.employeeId, phone: masked, provider: otpProviderService.activeProviderName(), skipped: Boolean(sendResult.skipped) }, source: 'auto' });
  const result = { ok: true, maskedPhone: masked, resendInSec: policy.resendCooldownSec, expiresInSec: policy.otpValidityMin * 60 };
  if (devMode) result.devCode = code; // never set outside devMode
  return result;
}

async function raiseDuplicateNumberAlert(phone, matches) {
  const masked = maskPhone(phone);
  const empCodes = matches.map((e) => e.employeeId);
  console.log('[AttendX OTP] number ' + masked + ' is on more than one ACTIVE employee: ' + empCodes.join(', '));
  // One HR alert per number per day - repeated taps never flood the list.
  const redis = getClient();
  let first = true;
  if (redis) {
    try { first = Boolean(await redis.set(DUP_ALERT_PREFIX + phone, '1', { nx: true, ex: 24 * 60 * 60 })); } catch (err) { first = true; }
  }
  if (first) audit({ action: 'login-duplicate-number', after: { phone: masked, empCodes, names: matches.map((e) => e.name || null) }, source: 'auto' });
}

// HR console feed (duplicate-number alerts). Shape documented for the main
// session: [{at, kind:'duplicate-number', phone (masked), empCodes, names}].
async function listLoginAlerts(limit) {
  const entries = await settingsAuditLog.listSettingsAudit(AUDIT_GROUP, limit || 300).catch(() => []);
  return (entries || [])
    .filter((e) => e && e.action === 'login-duplicate-number' && e.after)
    .map((e) => ({ at: e.at, kind: 'duplicate-number', phone: e.after.phone, empCodes: e.after.empCodes || [], names: e.after.names || [] }));
}

// Kept for the older polling client/tests - the new login waits for the
// provider instead, so this now only ever reports a settled state.
async function getOtpSendStatus(phoneInput) {
  const normalized = whatsapp.normalizePhone(phoneInput);
  if (!normalized) return { sendStatus: null };
  const record = await getJson(OTP_PREFIX + normalized);
  return { sendStatus: record ? record.sendStatus || null : null };
}

async function verifyOtp({ phone, code, deviceId }) {
  const policy = await getLoginPolicy();
  const normalized = normalizeIndianMobile(phone) || whatsapp.normalizePhone(phone);
  const masked = maskPhone(normalized);
  const record = await getJson(OTP_PREFIX + normalized);
  const now = Date.now();
  if (!record || now > record.expiresAt) {
    audit({ action: 'login-failed', after: { phone: masked, reason: 'otp-expired' }, source: 'auto' });
    return refused(400, 'otp_expired', MSG.otpExpired, { attemptsLeft: 0 });
  }
  const max = policy.otpMaxWrongAttempts;
  if ((record.attempts || 0) >= max) return refused(400, 'too_many_wrong', MSG.tooManyWrong, { attemptsLeft: 0 });
  const given = String(code || '').trim();
  const ok = given.length === record.code.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(record.code));
  if (!ok) {
    const attempts = (record.attempts || 0) + 1;
    const left = Math.max(0, max - attempts);
    const redis = getClient();
    if (left === 0) {
      if (redis) await redis.del(OTP_PREFIX + normalized).catch(() => {});
      audit({ action: 'login-failed', after: { empCode: record.empCode, phone: masked, reason: 'too-many-wrong-otp' }, source: 'auto' });
      return refused(400, 'too_many_wrong', MSG.tooManyWrong, { attemptsLeft: 0 });
    }
    await setJson(OTP_PREFIX + normalized, Object.assign({}, record, { attempts }), Math.max(1000, record.expiresAt - now) + policy.resendCooldownSec * 1000);
    audit({ action: 'login-failed', after: { empCode: record.empCode, phone: masked, reason: 'wrong-otp', attemptsLeft: left }, source: 'auto' });
    return refused(400, 'wrong_otp', incorrectOtpMsg(left), { attemptsLeft: left });
  }
  const redis = getClient();
  if (redis) await redis.del(OTP_PREFIX + normalized);
  return { ok: true, empCode: record.empCode, deviceId: deviceId || null, phone: normalized };
}

// ---------------- Session ----------------
async function currentEpoch(empCode) {
  const redis = getClient();
  if (!redis) return 0;
  try {
    const raw = await redis.get(EPOCH_PREFIX + empCode);
    return raw ? Number(raw) : 0;
  } catch (err) { return 0; }
}
// Bumps the epoch (invalidating every session issued before) and records
// WHY, so the old device's next request can show the right message.
async function bumpEpoch(empCode, reason) {
  const redis = getClient();
  if (!redis) return;
  const epoch = await redis.incr(EPOCH_PREFIX + empCode);
  await setJson(REVOKE_REASON_PREFIX + empCode, { epoch: Number(epoch), reason: reason || 'revoked', at: Date.now() });
}

async function issueSession(req, res, { empCode, deviceId, phone }) {
  const emp = phone ? null : await findEmployeeByCode(empCode);
  const ph = phone || (emp && emp.contactNumber) || null;
  const epoch = await currentEpoch(empCode);
  const payload = { empCode, deviceId: deviceId || null, epoch, iat: Date.now(), ph: ph ? phoneFingerprint(ph) : null };
  signedCookie.setCookie(req, res, COOKIE_NAME, signedCookie.signedCookieValue(requireSecret(), payload), COOKIE_MAX_AGE_MS);
  audit({ action: 'login-success', after: { empCode, phone: ph ? maskPhone(ph) : null, deviceId: deviceId || null }, source: 'auto' });
}

// Full session check (rules a-d). Returns {session, payload} or
// {reason, empCode?} - reason is one of: none, signed-out, device-reset,
// revoked, inactive, mobile-changed.
async function checkSession(req) {
  const cookies = signedCookie.parseCookies(req);
  const payload = signedCookie.readSignedCookie(requireSecret(), cookies[COOKIE_NAME]);
  if (!payload || !payload.empCode) return { reason: 'none' };
  // Pre-redesign tokens carried a 90-day exp; honour it until the first
  // rolling re-issue drops it (new tokens never carry one).
  if (payload.exp && Date.now() > payload.exp) return { reason: 'none' };
  const deviceBindingService = require('./deviceBindingService');
  const [epoch, emp, binding] = await Promise.all([
    currentEpoch(payload.empCode),
    findEmployeeByCode(payload.empCode),
    payload.deviceId ? deviceBindingService.getBinding(payload.empCode).catch(() => null) : null
  ]);
  if (payload.epoch !== epoch) {
    const rec = await getJson(REVOKE_REASON_PREFIX + payload.empCode);
    const reason = rec && rec.reason === 'device-reset' ? 'device-reset' : rec && rec.reason === 'signed-out' ? 'signed-out' : 'revoked';
    return { reason, empCode: payload.empCode };
  }
  if (!emp || emp.status !== 'ACTIVE') return { reason: 'inactive', empCode: payload.empCode };
  if (payload.ph && phoneFingerprint(emp.contactNumber || '') !== payload.ph) return { reason: 'mobile-changed', empCode: payload.empCode };
  // A different device now bound to this employee (HR reset, then a new
  // phone logged in) - this device is signed out.
  if (binding && binding.deviceId && binding.deviceId !== payload.deviceId) return { reason: 'device-reset', empCode: payload.empCode };
  return { session: { empCode: payload.empCode, deviceId: payload.deviceId || null }, payload, emp };
}

async function readSession(req) {
  const result = await checkSession(req);
  return result.session || null;
}

function reasonMessage(reason) {
  return { 'mobile-changed': MSG.mobileChanged, 'device-reset': MSG.deviceSignedOut, inactive: MSG.inactive, revoked: MSG.signedOut }[reason] || null;
}

// One audit line per (employee, reason, token) - a stale cookie hitting
// many APIs never floods the trail.
async function logAutoLogoutOnce(result, payloadIat) {
  if (!result.empCode || result.reason === 'none' || result.reason === 'signed-out') return;
  const redis = getClient();
  let first = true;
  if (redis) {
    try { first = Boolean(await redis.set(AUTO_LOGOUT_LOGGED_PREFIX + result.empCode + ':' + result.reason + ':' + (payloadIat || 0), '1', { nx: true, ex: 30 * 24 * 60 * 60 })); } catch (err) { first = true; }
  }
  if (first) audit({ action: 'auto-logout', after: { empCode: result.empCode, reason: result.reason }, source: 'auto' });
}

function destroySession(req, res) {
  signedCookie.clearCookie(req, res, COOKIE_NAME);
}

async function logout(req, res) {
  const session = await readSession(req);
  if (session) {
    await bumpEpoch(session.empCode, 'signed-out');
    audit({ action: 'sign-out', after: { empCode: session.empCode, deviceId: session.deviceId }, source: 'employee' });
  }
  destroySession(req, res);
  return { ok: true };
}

async function revokeEmployeeSessions(empCode, by, reason) {
  const emp = await findEmployeeByCode(empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  await bumpEpoch(empCode, reason || 'revoked');
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'sessions-revoked', before: null, after: { empCode, reason: reason || 'revoked' }, source: by || null });
  return { ok: true };
}

// HR fallback for an employee with no WhatsApp number on file.
async function generateOneTimeCode(empCode, by) {
  const emp = await findEmployeeByCode(empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  if (!isEmployeeInPilot(empCode)) return { ok: false, error: 'This employee is not part of the active pilot group (AP_PILOT_EMPLOYEES).' };
  const code = randomOneTimeCode();
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  await redis.set(ONE_TIME_CODE_PREFIX + code, JSON.stringify({ empCode, used: false, generatedBy: by || null, generatedAt: Date.now() }), { ex: Math.ceil(ONE_TIME_CODE_TTL_MS / 1000) });
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'one-time-code-generated', before: null, after: { empCode, expiresInMin: ONE_TIME_CODE_TTL_MS / 60000 }, source: by || null });
  return { ok: true, code, expiresInMin: ONE_TIME_CODE_TTL_MS / 60000 };
}

async function verifyOneTimeCode({ code, deviceId }) {
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  const key = ONE_TIME_CODE_PREFIX + String(code || '').trim().toUpperCase();
  const raw = await redis.get(key);
  const record = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
  if (!record || record.used) return { ok: false, error: 'That code is invalid or has already been used.' };
  await redis.set(key, JSON.stringify(Object.assign({}, record, { used: true })), { ex: 3600 });
  return { ok: true, empCode: record.empCode, deviceId: deviceId || null };
}

// Every protected request: session valid + employee ACTIVE + mobile
// unchanged + device still this employee's bound one (all from cached
// data). A refused session answers 401 with {reason, message} so the login
// screen can say exactly why.
async function requireEmployeeAuth(req, res, next) {
  if (!process.env.AP_EMP_SESSION_SECRET) return res.status(500).json({ error: 'Missing configuration: AP_EMP_SESSION_SECRET.' });
  const result = await checkSession(req);
  if (!result.session) {
    logAutoLogoutOnce(result, null).catch(() => {});
    const message = reasonMessage(result.reason);
    return res.status(401).json({ error: message || 'Not logged in', reason: result.reason, message });
  }
  // Rolling "lifetime" session: re-issue quietly once a week (and once for
  // any pre-redesign token still carrying an exp / no phone fingerprint).
  const p = result.payload;
  if (!p.iat || p.exp || !('ph' in p) || Date.now() - p.iat > SESSION_ROLL_AFTER_MS) {
    const value = signedCookie.signedCookieValue(requireSecret(), {
      empCode: p.empCode, deviceId: p.deviceId || null, epoch: p.epoch, iat: Date.now(),
      ph: p.ph || (result.emp && result.emp.contactNumber ? phoneFingerprint(result.emp.contactNumber) : null)
    });
    signedCookie.setCookie(req, res, COOKIE_NAME, value, COOKIE_MAX_AGE_MS);
  }
  req.apEmployee = result.session;
  next();
}

module.exports = {
  MSG, DEFAULT_LOGIN_POLICY, LOGIN_POLICY_LIMITS,
  findEmployeeByPhone, findEmployeeByCode, maskPhone, normalizeIndianMobile,
  getLoginPolicy, saveLoginPolicy, listLoginAlerts,
  requestOtp, getOtpSendStatus, verifyOtp, issueSession, readSession, checkSession, reasonMessage, destroySession, logout,
  revokeEmployeeSessions, generateOneTimeCode, verifyOneTimeCode,
  requireEmployeeAuth,
  // Kept as a harmless no-op: requestOtp now awaits the send itself.
  __waitForLastBackgroundSendForTest: async () => {}
};
