// Attendance & Payroll (WI) - Phase 3: AttendX employee authentication.
// Regular employees have no WI/HR login at all, so this is a NEW,
// separate auth system (your own direct instructions):
//   - Primary: WhatsApp OTP to the mobile number already on file in
//     Employee Data (otpProviderService.js). No number on file -> login
//     blocked, told to contact HR - nothing guessed.
//   - OTP: 6 digits, 5-minute validity, 3 wrong attempts -> 10-minute
//     lockout, 60-second resend cooldown.
//   - Session: one verified OTP issues a 90-day, DEVICE-BOUND
//     ap_emp_session cookie (signedCookie.js - a fresh, independent copy
//     of hrAuth.js's technique, never importing from that existing
//     file). "Device-bound" + revocable without a server-side session
//     table: each token carries the CURRENT per-employee epoch number at
//     issue time; logout or an HR revoke bumps that epoch, which
//     invalidates every token (every device) issued before the bump -
//     a new phone, a logout, or an HR revoke all require a fresh OTP.
//   - HR fallback (no-WhatsApp employees): a one-time login code HR
//     generates from the console, audit-logged, single-use.
const crypto = require('crypto');
const apStore = require('./apStore');
const employeeService = require('../employeeService');
const whatsapp = require('../whatsappService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const otpProviderService = require('./otpProviderService');
const signedCookie = require('./signedCookie');

const COOKIE_NAME = 'ap_emp_session';
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 3;
const OTP_LOCKOUT_MS = 10 * 60 * 1000;
const ONE_TIME_CODE_TTL_MS = 15 * 60 * 1000;
const AUDIT_GROUP = 'attendance-payroll-employee-auth';

const OTP_PREFIX = 'ap-otp:';
const EPOCH_PREFIX = 'ap-emp-session-epoch:';
const ONE_TIME_CODE_PREFIX = 'ap-onetime-code:';

function getClient() {
  return apStore.getClient();
}
function requireSecret() {
  const secret = process.env.AP_EMP_SESSION_SECRET;
  if (!secret) throw new Error('AP_EMP_SESSION_SECRET is not configured');
  return secret;
}

// "Active data" source rule (2026-12, direct instruction) - the SAME
// Employee Data status field every other AP picker already reads
// (employees-lite, reportableEmployees, hodService's activeEmployees -
// never a second/separate "active" concept of its own). A number still
// on file for a no-longer-ACTIVE employee must never be able to request
// a login OTP in the first place.
async function findEmployeeByPhone(phone) {
  const normalized = whatsapp.normalizePhone(phone);
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).find((e) => e.status === 'ACTIVE' && e.contactNumber && whatsapp.normalizePhone(e.contactNumber) === normalized) || null;
}
async function findEmployeeByCode(empCode) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).find((e) => e.employeeId === empCode) || null;
}

// PILOT EMPLOYEE GATE (2026-12, direct instruction) - while AP_PILOT_MODE=1,
// ONLY the named pilot employees (AP_PILOT_EMPLOYEES, comma-separated
// employee codes) can log in at all - every other real employee's WhatsApp
// OTP request / HR-generated one-time code is refused, even though their
// Employee Data record is perfectly real and active. Structural, not a
// prompt/convention - reusing apSqlClient.js's own isPilotModeEnabled()
// env-var convention, since both must agree on when "pilot mode" is on.
function isPilotModeEnabled() {
  return process.env.AP_PILOT_MODE === '1';
}
function pilotAllowlist() {
  return String(process.env.AP_PILOT_EMPLOYEES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
function isEmployeeInPilot(empCode) {
  if (!isPilotModeEnabled()) return true; // gate is a no-op outside pilot mode
  return pilotAllowlist().includes(empCode);
}

function maskPhone(phone) {
  const s = String(phone || '');
  return s.length > 4 ? '•'.repeat(Math.max(0, s.length - 4)) + s.slice(-4) : s;
}
function randomOtp() {
  return String(crypto.randomInt(100000, 1000000));
}
function randomOneTimeCode() {
  return crypto.randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

async function getOtpRecord(phone) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(OTP_PREFIX + phone);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function saveOtpRecord(phone, record) {
  const redis = getClient();
  if (!redis) return;
  // TTL generous enough to cover the lockout window too, so a locked-out
  // record doesn't vanish mid-lockout.
  await redis.set(OTP_PREFIX + phone, JSON.stringify(record), { ex: Math.ceil((OTP_TTL_MS + OTP_LOCKOUT_MS) / 1000) });
}

// Local dev-only diagnostics + bypass (your own direct instruction) -
// gated identically to devLogin.js's own devLoginEnabled(), so this never
// activates anywhere but a developer's own machine: never in production
// (NODE_ENV==='production' always wins, regardless of AP_LOCAL_STORE),
// and never when AP_LOCAL_STORE isn't explicitly '1'.
function devModeEnabled() {
  return apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
}

// Test-only hook (never read by production code) - lets a test
// deterministically wait for the LAST requestOtp() call's own background
// send to actually settle, instead of guessing with a fixed delay. Races
// against a bounded timeout rather than awaiting the raw promise forever -
// a test that deliberately mocks a send that never resolves (proving
// requestOtp itself doesn't block on it - see check-attendance-payroll-
// dev-otp.js's own "hangs forever" scenario) must never leave a LATER,
// unrelated call to this same hook stuck waiting on that same stale
// promise for the rest of the suite.
let lastBackgroundSendPromise = null;
async function __waitForLastBackgroundSendForTest() {
  if (!lastBackgroundSendPromise) return;
  await Promise.race([
    lastBackgroundSendPromise.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 3000))
  ]);
}

async function requestOtp(phoneInput) {
  const devMode = devModeEnabled();
  const normalized = whatsapp.normalizePhone(phoneInput);
  if (!normalized) return { ok: false, error: 'Enter a valid mobile number.' };
  const emp = await findEmployeeByPhone(normalized);
  if (!emp) {
    if (devMode) {
      const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
      console.log('[AttendX OTP][dev] no employee matched ' + normalized + ' among ' + (employees || []).length + ' employees loaded from Employee Data.');
      // Dev-only, detailed message (your own instruction) - production
      // uses a generic message instead (below) so a wrong/guessed number
      // can never be used to learn whether it exists in Employee Data.
      return { ok: false, error: 'Number not found in Employee Data — contact HR' };
    }
    return { ok: false, error: 'If this number is registered with HR, you will receive a login code shortly.' };
  }
  if (!isEmployeeInPilot(emp.employeeId)) {
    // SAME generic message as the not-found branch above, deliberately -
    // a real (but not-yet-in-pilot) employee's number must be
    // indistinguishable from an unregistered one during the pilot, for
    // the same reason the not-found branch already hides that detail.
    if (devMode) {
      console.log('[AttendX OTP][dev] ' + normalized + ' matched employee ' + emp.employeeId + ' but AP_PILOT_MODE=1 and they are not in AP_PILOT_EMPLOYEES - refusing.');
      return { ok: false, error: 'Number not found in Employee Data — contact HR' };
    }
    return { ok: false, error: 'If this number is registered with HR, you will receive a login code shortly.' };
  }
  const now = Date.now();
  const existing = await getOtpRecord(normalized);
  if (existing && existing.lockedUntil && now < existing.lockedUntil) {
    return { ok: false, error: 'Too many wrong attempts. Try again in ' + Math.ceil((existing.lockedUntil - now) / 60000) + ' minute(s).' };
  }
  if (existing && existing.lastSentAt && now - existing.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    return { ok: false, error: 'Please wait a few seconds before requesting another code.' };
  }
  const code = randomOtp();
  await saveOtpRecord(normalized, { code, empCode: emp.employeeId, expiresAt: now + OTP_TTL_MS, attempts: 0, lockedUntil: null, lastSentAt: now, sendStatus: 'pending' });
  if (devMode) {
    // Printed immediately, never waiting on the real WhatsApp send below
    // (your own instruction) - local testing must never depend on, or
    // wait on, WhatsApp actually being deliverable. NEVER printed/
    // returned when devMode is false - see check-attendance-payroll-dev-
    // otp.js's own proof.
    console.log('DEV OTP for ' + normalized + ': ' + code);
  }
  // The real WhatsApp send now happens in the BACKGROUND, never blocking
  // this response (your own instruction - "sathe sathe OTP page,
  // WhatsApp send background-e") - previously this function awaited the
  // real gateway call before ever responding, so a slow/hanging gateway
  // left the Send-code button looking frozen for however long that call
  // took (the exact live bug reported: "click korle mone hoy kichu
  // hoyni... kichukkhon por hotath porer page khule"). The OTP page now
  // shows right away; sendOtpInBackground updates this SAME record's
  // sendStatus so a genuine failure still reaches the employee (surfaced
  // via GET .../auth/otp-send-status as the "tap Resend" message),
  // without ever holding up this response.
  // Captured (never awaited here) purely so tests can deterministically
  // wait for this fire-and-forget background work to actually settle,
  // via __waitForLastBackgroundSendForTest below - this app's own test
  // harness runs a REAL local HTTP fake-Upstash server (see testBootstrap.js),
  // so the background chain involves genuine async I/O, not just
  // microtask hops a bare setImmediate flush could wait out.
  lastBackgroundSendPromise = sendOtpInBackground(normalized, code, now, emp.employeeId);
  const result = { ok: true, maskedPhone: maskPhone(normalized) };
  if (devMode) result.devCode = code; // never set outside devMode - see devModeEnabled()'s own production guard
  return result;
}

// Fire-and-forget (deliberately never awaited by requestOtp above) -
// updates the SAME OTP record's sendStatus once the real send settles,
// correlated by lastSentAt so a later Resend's own fresh record can never
// be overwritten by a stale earlier attempt's result landing late.
async function sendOtpInBackground(phone, code, sentAt, empCode) {
  let sendResult = null;
  let sendError = null;
  try {
    sendResult = await otpProviderService.sendOtp(phone, code);
    if (!sendResult || sendResult.ok === false) {
      // Never logs the OTP itself - only the gateway's own error/status,
      // so this is safe to print in every environment, not just dev.
      console.log('[AttendX OTP] WhatsApp send FAILED for employee ' + empCode + ': ' +
        (sendResult && sendResult.error) + (sendResult && sendResult.httpStatus ? ' (HTTP ' + sendResult.httpStatus + ')' : ''));
    } else {
      console.log('[AttendX OTP] WhatsApp send ok for employee ' + empCode + (sendResult.gatewayMessageId ? ' (id ' + sendResult.gatewayMessageId + ')' : '') + (sendResult.skipped ? ' (skipped - AP_TEST_WHATSAPP_ALLOWLIST)' : ''));
    }
  } catch (err) {
    sendError = err;
    console.log('[AttendX OTP] WhatsApp send threw for employee ' + empCode + ': ' + err.message);
  }
  const failed = Boolean(sendError) || !sendResult || sendResult.ok === false;
  try {
    const record = await getOtpRecord(phone);
    if (!record || record.lastSentAt !== sentAt) return; // superseded by a newer resend already - never clobber it
    await saveOtpRecord(phone, Object.assign({}, record, { sendStatus: failed ? 'failed' : 'sent' }));
  } catch (err) { /* best-effort status update only - the OTP itself is already saved and still usable either way */ }
}

// Polled by the OTP screen (GET .../auth/otp-send-status) so a background
// send failure can still show "Code could not be sent - tap Resend"
// without ever blocking the initial request-otp response above.
async function getOtpSendStatus(phoneInput) {
  const normalized = whatsapp.normalizePhone(phoneInput);
  if (!normalized) return { sendStatus: null };
  const record = await getOtpRecord(normalized);
  if (!record) return { sendStatus: null };
  return { sendStatus: record.sendStatus || null };
}

async function currentEpoch(empCode) {
  const redis = getClient();
  if (!redis) return 0;
  try {
    const raw = await redis.get(EPOCH_PREFIX + empCode);
    return raw ? Number(raw) : 0;
  } catch (err) { return 0; }
}
async function bumpEpoch(empCode) {
  const redis = getClient();
  if (!redis) return;
  await redis.incr(EPOCH_PREFIX + empCode);
}

async function issueSession(req, res, { empCode, deviceId }) {
  const epoch = await currentEpoch(empCode);
  const value = signedCookie.signedCookieValue(requireSecret(), { empCode, deviceId: deviceId || null, epoch, exp: Date.now() + SESSION_MAX_AGE_MS });
  signedCookie.setCookie(req, res, COOKIE_NAME, value, SESSION_MAX_AGE_MS);
}

async function readSession(req) {
  const cookies = signedCookie.parseCookies(req);
  const payload = signedCookie.readSignedCookie(requireSecret(), cookies[COOKIE_NAME]);
  if (!payload || !payload.empCode || !payload.exp) return null;
  if (Date.now() > payload.exp) return null;
  const epoch = await currentEpoch(payload.empCode);
  if (payload.epoch !== epoch) return null; // revoked (logout / HR revoke bumped the epoch since this token was issued)
  return { empCode: payload.empCode, deviceId: payload.deviceId || null };
}

function destroySession(req, res) {
  signedCookie.clearCookie(req, res, COOKIE_NAME);
}

async function verifyOtp({ phone, code, deviceId }) {
  const normalized = whatsapp.normalizePhone(phone);
  const record = await getOtpRecord(normalized);
  if (!record) return { ok: false, error: 'No code was requested for this number, or it has expired. Request a new one.' };
  const now = Date.now();
  if (record.lockedUntil && now < record.lockedUntil) {
    return { ok: false, error: 'Too many wrong attempts. Try again in ' + Math.ceil((record.lockedUntil - now) / 60000) + ' minute(s).' };
  }
  if (now > record.expiresAt) return { ok: false, error: 'That code has expired. Request a new one.' };
  if (String(code || '').trim() !== record.code) {
    const attempts = (record.attempts || 0) + 1;
    const lockedUntil = attempts >= OTP_MAX_ATTEMPTS ? now + OTP_LOCKOUT_MS : null;
    await saveOtpRecord(normalized, Object.assign({}, record, { attempts, lockedUntil }));
    if (lockedUntil) return { ok: false, error: 'Too many wrong attempts. Try again in 10 minutes.' };
    return { ok: false, error: 'Incorrect code. ' + (OTP_MAX_ATTEMPTS - attempts) + ' attempt(s) left.' };
  }
  const redis = getClient();
  if (redis) await redis.del(OTP_PREFIX + normalized);
  return { ok: true, empCode: record.empCode, deviceId: deviceId || null };
}

async function logout(req, res) {
  const session = await readSession(req);
  if (session) await bumpEpoch(session.empCode);
  destroySession(req, res);
  return { ok: true };
}

async function revokeEmployeeSessions(empCode, by) {
  const emp = await findEmployeeByCode(empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  await bumpEpoch(empCode);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'sessions-revoked', before: null, after: { empCode }, source: by || null });
  return { ok: true };
}

// HR fallback for an employee with no WhatsApp number on file.
async function generateOneTimeCode(empCode, by) {
  const emp = await findEmployeeByCode(empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  // PILOT EMPLOYEE GATE - HR already knows exactly who they're generating
  // a code for here, so (unlike requestOtp's generic message above) a
  // direct, clear reason is the right answer, not an obscured one.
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
  const raw = await redis.get(ONE_TIME_CODE_PREFIX + String(code || '').trim().toUpperCase());
  const record = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
  if (!record || record.used) return { ok: false, error: 'That code is invalid or has already been used.' };
  await redis.set(ONE_TIME_CODE_PREFIX + String(code).trim().toUpperCase(), JSON.stringify(Object.assign({}, record, { used: true })), { ex: 3600 });
  return { ok: true, empCode: record.empCode, deviceId: deviceId || null };
}

// "Active data" source rule (2026-12, direct instruction) - an employee
// who goes INACTIVE must lose AttendX access without HR having to
// remember a manual revokeEmployeeSessions call, but never at the cost
// of a live sheet read on every single request: this reads the SAME
// employeeService.getEmployeeData() every other AP picker already uses,
// which is already backed by its own shared, app-wide 2-minute cache
// (src/employeeService.js's own CACHE_TTL_MS) - well inside a 10-minute
// budget, and never a second/separate cache built just for this.
async function requireEmployeeAuth(req, res, next) {
  if (!process.env.AP_EMP_SESSION_SECRET) return res.status(500).json({ error: 'Missing configuration: AP_EMP_SESSION_SECRET.' });
  const session = await readSession(req);
  if (!session) return res.status(401).json({ error: 'Not logged in' });
  const emp = await findEmployeeByCode(session.empCode);
  if (!emp || emp.status !== 'ACTIVE') {
    return res.status(401).json({ error: 'Your access is inactive. Please contact HR.' });
  }
  req.apEmployee = session;
  next();
}

module.exports = {
  findEmployeeByPhone, findEmployeeByCode,
  requestOtp, getOtpSendStatus, verifyOtp, issueSession, readSession, destroySession, logout,
  revokeEmployeeSessions, generateOneTimeCode, verifyOneTimeCode,
  requireEmployeeAuth, __waitForLastBackgroundSendForTest
};
