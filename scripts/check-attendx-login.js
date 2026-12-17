// AttendX LOGIN FLOW (professional) - deterministic regression suite
// (2026-12, direct instruction). Locks every server-side rule of the
// redesigned sign-in:
//   Screen 1: unregistered -> exact error; inactive -> the SAME error;
//     duplicate number -> error + HR alert (once/day); non-pilot ACTIVE
//     employee -> "selected employees only"; allowlist-blocked -> immediate
//     "could not be sent"; provider fail / timeout -> "couldn't send";
//     accepted -> masked "+91 98XXX XX123".
//   Rate limits: 30s resend cooldown, 5 OTPs/number/hour, 10 attempts per
//     IP / per device per 15 min (unregistered numbers count too),
//     HR-editable policy with range validation.
//   Screen 2: 5 wrong attempts cancel the OTP, exact "X attempts left"
//     texts, expired OTP.
//   Session: no time-based expiry (still valid 3 years later), rolling
//     re-issue, ends ONLY on sign-out / mobile change / INACTIVE / HR device
//     reset (old device 401 with the device message, new device can sign
//     in) - and a login from another device is refused by device binding.
//   Audit: login events logged with the mobile number masked.
// Zero real sends (whatsappGatewayFacade mocked), zero real Sheets calls
// (employeeService mocked), fake in-memory KV via testBootstrap. Run with
// `node scripts/check-attendx-login.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

// A fake "phone": keeps the cookies the server sets, sends them back.
function makePhone(deviceId, ip) {
  return { deviceId, ip, cookies: {} };
}
function reqFor(phone, extra) {
  const cookie = Object.entries(phone ? phone.cookies : {}).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('; ');
  return Object.assign({ headers: { cookie, 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Mobile', 'x-forwarded-for': phone ? phone.ip : '' }, body: {}, query: {}, params: {} }, extra || {});
}
function resFor(phone) {
  const res = {
    statusCode: 200, _json: null, _redirect: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this._json = b; return this; },
    redirect(u) { this._redirect = u; return this; },
    set() { return this; }, sendFile() { return this; },
    append(name, value) {
      if (String(name).toLowerCase() !== 'set-cookie' || !phone) return;
      const [pair] = String(value).split(';');
      const idx = pair.indexOf('=');
      const k = pair.slice(0, idx), v = decodeURIComponent(pair.slice(idx + 1));
      if (/Max-Age=0/.test(value)) delete phone.cookies[k]; else phone.cookies[k] = v;
    }
  };
  return res;
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.AP_EMP_SESSION_SECRET = 'test-only-attendx-login-secret';
  delete process.env.AP_PILOT_MODE; delete process.env.AP_PILOT_EMPLOYEES; delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.NODE_ENV = 'test';

  let EMPLOYEES = [
    { employeeId: 'L1', name: 'Login Tester', status: 'ACTIVE', contactNumber: '9830001001' },
    { employeeId: 'L2', name: 'Inactive Tester', status: 'INACTIVE', contactNumber: '9830001002' },
    { employeeId: 'L3', name: 'Dup One', status: 'ACTIVE', contactNumber: '9830001003' },
    { employeeId: 'L4', name: 'Dup Two', status: 'ACTIVE', contactNumber: '+91 98300-01003' },
    { employeeId: 'L5', name: 'Pilot Outsider', status: 'ACTIVE', contactNumber: '9830001005' },
    { employeeId: 'L6', name: 'Session Tester', status: 'ACTIVE', contactNumber: '9830001006' },
    { employeeId: 'L7', name: 'Rate Tester', status: 'ACTIVE', contactNumber: '9830001007' },
    { employeeId: 'L8', name: 'Wrong Otp Tester', status: 'ACTIVE', contactNumber: '9830001008' },
    { employeeId: 'L9', name: 'Device Tester', status: 'ACTIVE', contactNumber: '9830001009' },
    { employeeId: 'L10', name: 'Secret Missing Tester', status: 'ACTIVE', contactNumber: '9830001010' }
  ];
  // A fresh array per edit (exactly what employeeService does on refresh),
  // never in-place mutation.
  function editEmployee(empCode, patch) {
    EMPLOYEES = EMPLOYEES.map((e) => (e.employeeId === empCode ? Object.assign({}, e, patch) : e));
  }
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: EMPLOYEES });

  const sent = [];
  let sendMode = 'ok';
  const facade = require('../src/whatsappGatewayFacade');
  facade.sendWhatsAppMessage = async (phone, text) => {
    if (sendMode === 'fail') return { ok: false, error: 'simulated rejection', httpStatus: 500 };
    if (sendMode === 'hang') return new Promise(() => {});
    sent.push({ phone, text });
    return { ok: true, gatewayMessageId: 'g-' + sent.length };
  };
  const apStore = require('../src/attendancePayroll/apStore');
  apStore.isLocalStoreEnabled = () => false; // production-like: no dev code, no dev fallback

  const auth = require('../src/attendancePayroll/employeeAuthService');
  const deviceBindingService = require('../src/attendancePayroll/deviceBindingService');
  const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
  const attendxRoutes = require('../src/attendxRoutes');
  function handlerFor(method, routePath) {
    const layer = attendxRoutes.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
    return layer.route.stack.map((s) => s.handle);
  }
  async function callRoute(method, routePath, phone, body) {
    const handlers = handlerFor(method, routePath);
    const req = reqFor(phone, { body: body || {} });
    const res = resFor(phone);
    for (const h of handlers) {
      let nextCalled = false;
      await h(req, res, () => { nextCalled = true; });
      if (!nextCalled) break;
    }
    return { status: res.statusCode, body: res._json || {}, redirect: res._redirect };
  }
  const lastCode = () => (sent[sent.length - 1].text.match(/\d{6}/) || [])[0];
  async function signIn(phone, number) {
    const r1 = await callRoute('post', '/auth/request-otp', phone, { phone: number, deviceId: phone.deviceId });
    if (r1.status !== 200) return { r1 };
    const r2 = await callRoute('post', '/auth/verify-otp', phone, { phone: number, code: lastCode(), deviceId: phone.deviceId });
    return { r1, r2 };
  }
  const me = (phone) => callRoute('get', '/me', phone);
  let ipSeq = 0;
  const freshPhone = (tag) => makePhone('dev-' + tag + '-' + (++ipSeq), '10.9.0.' + ipSeq);

  try {
    console.log('--- Screen 1: number checks ---');
    await checkAsync('invalid number (9 digits) -> exact "valid 10-digit" error, 400', async () => {
      const r = await callRoute('post', '/auth/request-otp', freshPhone('inv'), { phone: '98300' });
      return r.status === 400 && r.body.error === 'Please enter a valid 10-digit mobile number.';
    });
    await checkAsync('unregistered number -> exact "not registered" error, no send', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('unreg'), { phone: '9830009999' });
      return r.status === 404 && r.body.error === 'This mobile number is not registered in our HR records. Please contact HR.' && sent.length === 0;
    });
    await checkAsync('INACTIVE employee\'s number -> the SAME "not registered" error (never a different message), no send', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('inact'), { phone: '9830001002' });
      return r.body.error === 'This mobile number is not registered in our HR records. Please contact HR.' && sent.length === 0;
    });
    await checkAsync('number on 2 ACTIVE employees (any spelling) -> exact duplicate error, no send', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('dup'), { phone: '98300 01003' });
      return r.status === 409 && r.body.error === 'This number is linked to more than one employee. Please contact HR.' && sent.length === 0;
    });
    await checkAsync('duplicate number raises exactly ONE HR alert per day (listLoginAlerts), with both employees and a masked number', async () => {
      await callRoute('post', '/auth/request-otp', freshPhone('dup2'), { phone: '9830001003' });
      const alerts = (await auth.listLoginAlerts()).filter((a) => a.empCodes.includes('L3'));
      return alerts.length === 1 && alerts[0].empCodes.join(',') === 'L3,L4' && alerts[0].phone === '+91 98XXX XX003';
    });
    await checkAsync('AP_PILOT_MODE=1 + ACTIVE employee not in AP_PILOT_EMPLOYEES -> exact "selected employees only" message', async () => {
      process.env.AP_PILOT_MODE = '1'; process.env.AP_PILOT_EMPLOYEES = 'L1,L6,L7,L8,L9';
      try {
        const r = await callRoute('post', '/auth/request-otp', freshPhone('pilot'), { phone: '9830001005' });
        return r.status === 403 && r.body.error === 'AttendX is currently available to selected employees only. Please continue with your current attendance method.';
      } finally { delete process.env.AP_PILOT_MODE; delete process.env.AP_PILOT_EMPLOYEES; }
    });
    await checkAsync('pilot mode OFF -> that same employee is not pilot-checked at all (gets an OTP)', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('nopilot'), { phone: '9830001005' });
      return r.status === 200 && sent.length === 1;
    });
    await checkAsync('number off AP_TEST_WHATSAPP_ALLOWLIST -> immediate "OTP could not be sent to this number. Please contact HR.", provider never called', async () => {
      process.env.AP_TEST_WHATSAPP_ALLOWLIST = '9830000000';
      sent.length = 0;
      try {
        const r = await callRoute('post', '/auth/request-otp', freshPhone('allow'), { phone: '9830001001' });
        return r.status === 403 && r.body.error === 'OTP could not be sent to this number. Please contact HR.' && sent.length === 0;
      } finally { delete process.env.AP_TEST_WHATSAPP_ALLOWLIST; }
    });
    await checkAsync('provider rejects -> exact "We couldn\'t send the OTP right now. Please try again." (502)', async () => {
      sendMode = 'fail';
      try {
        const r = await callRoute('post', '/auth/request-otp', freshPhone('pfail'), { phone: '9830001001' });
        return r.status === 502 && r.body.error === "We couldn't send the OTP right now. Please try again.";
      } finally { sendMode = 'ok'; }
    });
    await checkAsync('provider never answers -> the same "couldn\'t send" error once the policy timeout passes', async () => {
      await auth.saveLoginPolicy({ providerTimeoutSec: 3 }, 'test');
      sendMode = 'hang';
      try {
        const r = await callRoute('post', '/auth/request-otp', freshPhone('hang'), { phone: '9830001001' });
        return r.status === 502 && r.body.code === 'send_failed';
      } finally { sendMode = 'ok'; await auth.saveLoginPolicy({ providerTimeoutSec: 10 }, 'test'); }
    });
    await checkAsync('accepted send -> 200 with masked "+91 98XXX XX001", 30s resend, NO devCode in a production-like run', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('ok'), { phone: '+91 98300-01001' });
      return r.status === 200 && r.body.maskedPhone === '+91 98XXX XX001' && r.body.resendInSec === 30 && r.body.devCode === undefined && sent.length === 1;
    });

    console.log('--- Rate limits ---');
    await checkAsync('resend within 30s -> refused with "Please wait N seconds", no second send', async () => {
      sent.length = 0;
      const r = await callRoute('post', '/auth/request-otp', freshPhone('cool'), { phone: '9830001001' });
      return r.status === 429 && /^Please wait \d+ seconds before requesting another OTP\.$/.test(r.body.error) && sent.length === 0;
    });
    await checkAsync('per number: the 6th OTP within an hour -> "Too many attempts. Please try again in X minutes."', async () => {
      await auth.saveLoginPolicy({ resendCooldownSec: 10 }, 'test');
      const client = apStore.getClient();
      const results = [];
      for (let i = 0; i < 6; i++) {
        await client.del('ap-otp:919830001007'); // skip the cooldown between sends - this test is about the hourly cap
        results.push(await callRoute('post', '/auth/request-otp', freshPhone('num' + i), { phone: '9830001007' }));
      }
      await auth.saveLoginPolicy({ resendCooldownSec: 30 }, 'test');
      return results.slice(0, 5).every((r) => r.status === 200) && results[5].status === 429 && /^Too many attempts\. Please try again in \d+ minutes?\.$/.test(results[5].body.error);
    });
    await checkAsync('per IP: the 11th number attempt in 15 min (unregistered numbers count too) -> "Too many attempts"', async () => {
      const phone = makePhone('dev-ip-shared-a', '10.77.0.1');
      const results = [];
      for (let i = 0; i < 11; i++) {
        phone.deviceId = 'dev-ip-shared-' + i; // different devices, SAME IP
        results.push(await callRoute('post', '/auth/request-otp', phone, { phone: '983000' + String(9000 + i), deviceId: phone.deviceId }));
      }
      return results.slice(0, 10).every((r) => r.status === 404) && results[10].status === 429 && /^Too many attempts/.test(results[10].body.error);
    });
    await checkAsync('per device: the 11th attempt from one device (different IPs) -> "Too many attempts"', async () => {
      const results = [];
      for (let i = 0; i < 11; i++) results.push(await callRoute('post', '/auth/request-otp', makePhone('dev-one-device', '10.88.0.' + i), { phone: '983000' + String(8000 + i), deviceId: 'dev-one-device' }));
      return results[9].status === 404 && results[10].status === 429;
    });
    await checkAsync('login policy: defaults are 30s / 5 per hour / 10 per 15 min / 5 wrong / 5 min / 10s', async () => {
      const p = await auth.getLoginPolicy();
      return p.resendCooldownSec === 30 && p.otpPerNumberPerHour === 5 && p.attemptsPerIpPer15Min === 10 && p.otpMaxWrongAttempts === 5 && p.otpValidityMin === 5 && p.providerTimeoutSec === 10;
    });
    await checkAsync('login policy: an out-of-range or unknown value is rejected, nothing saved', async () => {
      const a = await auth.saveLoginPolicy({ otpPerNumberPerHour: 0 }, 'test');
      const b = await auth.saveLoginPolicy({ madeUp: 3 }, 'test');
      return a.ok === false && b.ok === false && (await auth.getLoginPolicy()).otpPerNumberPerHour === 5;
    });

    console.log('--- Screen 2: OTP ---');
    const wrongPhone = freshPhone('wrong');
    await callRoute('post', '/auth/request-otp', wrongPhone, { phone: '9830001008' });
    const goodCode = lastCode();
    const badCode = goodCode === '111111' ? '222222' : '111111';
    await checkAsync('wrong OTP x4 -> exact "Incorrect OTP. 4/3/2/1 attempt(s) left."', async () => {
      const msgs = [];
      for (let i = 0; i < 4; i++) msgs.push((await callRoute('post', '/auth/verify-otp', wrongPhone, { phone: '9830001008', code: badCode, deviceId: wrongPhone.deviceId })).body.error);
      return msgs.join('|') === 'Incorrect OTP. 4 attempts left.|Incorrect OTP. 3 attempts left.|Incorrect OTP. 2 attempts left.|Incorrect OTP. 1 attempt left.';
    });
    await checkAsync('5th wrong OTP -> "Too many wrong attempts. Please request a new OTP." and even the RIGHT code no longer works', async () => {
      const r5 = await callRoute('post', '/auth/verify-otp', wrongPhone, { phone: '9830001008', code: badCode, deviceId: wrongPhone.deviceId });
      const r6 = await callRoute('post', '/auth/verify-otp', wrongPhone, { phone: '9830001008', code: goodCode, deviceId: wrongPhone.deviceId });
      return r5.body.error === 'Too many wrong attempts. Please request a new OTP.' && r6.status === 400;
    });
    await checkAsync('an expired OTP -> "This OTP has expired. Please request a new OTP."', async () => {
      const client = apStore.getClient();
      await client.set('ap-otp:919830001008', JSON.stringify({ code: '123123', empCode: 'L8', expiresAt: Date.now() - 1000, attempts: 0, lastSentAt: Date.now() - 400000 }));
      const r = await callRoute('post', '/auth/verify-otp', wrongPhone, { phone: '9830001008', code: '123123', deviceId: wrongPhone.deviceId });
      return r.body.error === 'This OTP has expired. Please request a new OTP.';
    });
    await checkAsync('live-incident regression (2026-12): a CORRECT OTP, with AP_EMP_SESSION_SECRET missing (issueSession throws), returns a clean 500 JSON error instead of the route throwing/hanging', async () => {
      const savedSecret = process.env.AP_EMP_SESSION_SECRET;
      delete process.env.AP_EMP_SESSION_SECRET;
      try {
        // L10 is dedicated to this one test and used nowhere else in the
        // suite - checkDeviceAndMaybeBind still runs (and binds the
        // device) before issueSession's own throw, so reusing any other
        // employee here would leave a stray device-binding behind that
        // could break a LATER test expecting a sign-in from a different
        // device for that same employee.
        const crashPhone = freshPhone('secretMissing');
        await callRoute('post', '/auth/request-otp', crashPhone, { phone: '9830001010', deviceId: crashPhone.deviceId });
        const r = await callRoute('post', '/auth/verify-otp', crashPhone, { phone: '9830001010', code: lastCode(), deviceId: crashPhone.deviceId });
        return r.status === 500 && r.body.ok === false && r.body.error === "We couldn't verify the OTP right now. Please try again.";
      } finally {
        process.env.AP_EMP_SESSION_SECRET = savedSecret;
      }
    });

    console.log('--- Session (lifetime + auto-logout rules) ---');
    const phoneA = freshPhone('A');
    await checkAsync('correct OTP -> 200 + session cookie; GET /me works', async () => {
      const { r2 } = await signIn(phoneA, '9830001006');
      return r2.status === 200 && Boolean(phoneA.cookies.ap_emp_session) && (await me(phoneA)).status === 200;
    });
    await checkAsync('rolling session: a request after 8 days quietly re-issues the cookie', async () => {
      const before = phoneA.cookies.ap_emp_session;
      const realNow = Date.now;
      Date.now = () => realNow() + 8 * 24 * 60 * 60 * 1000;
      try { await me(phoneA); } finally { Date.now = realNow; }
      return phoneA.cookies.ap_emp_session && phoneA.cookies.ap_emp_session !== before && (await me(phoneA)).status === 200;
    });
    await checkAsync('session has NO time-based expiry: still valid 3 years later (app restarts never sign out)', async () => {
      const realNow = Date.now;
      Date.now = () => realNow() + 3 * 365 * 24 * 60 * 60 * 1000;
      try { return (await me(phoneA)).status === 200; } finally { Date.now = realNow; }
    });
    await checkAsync('mobile number changed in HR data -> next request 401 with "Your registered mobile number has changed. Please sign in again."', async () => {
      editEmployee('L6', { contactNumber: '9830001066' });
      const r = await me(phoneA);
      return r.status === 401 && r.body.reason === 'mobile-changed' && r.body.message === 'Your registered mobile number has changed. Please sign in again.';
    });
    await checkAsync('... and the employee signs in again with the NEW number fine', async () => {
      const { r2 } = await signIn(phoneA, '9830001066');
      return r2 && r2.status === 200 && (await me(phoneA)).status === 200;
    });
    await checkAsync('employee goes INACTIVE -> next request 401 immediately (no data)', async () => {
      editEmployee('L6', { status: 'INACTIVE' });
      const r = await me(phoneA);
      editEmployee('L6', { status: 'ACTIVE' });
      return r.status === 401 && r.body.reason === 'inactive' && !r.body.empCode;
    });
    await checkAsync('the employee\'s own Sign out -> 401 afterwards, cookie cleared', async () => {
      const r = await callRoute('post', '/auth/logout', phoneA);
      return r.status === 200 && !phoneA.cookies.ap_emp_session && (await me(phoneA)).status === 401;
    });

    console.log('--- Device binding / HR device reset ---');
    const oldPhone = freshPhone('old');
    const newPhone = freshPhone('new');
    await checkAsync('setup: L9 signs in on the old phone (first bind)', async () => {
      const { r2 } = await signIn(oldPhone, '9830001009');
      return r2.status === 200;
    });
    await checkAsync('sign-in from ANOTHER phone without a reset -> refused by the existing device-binding rule', async () => {
      const client = apStore.getClient();
      await client.del('ap-otp:919830001009');
      const { r2 } = await signIn(newPhone, '9830001009');
      return r2.status === 403 && /another device/i.test(r2.body.error) && (await me(oldPhone)).status === 200;
    });
    await checkAsync('HR resets the device -> OLD phone\'s next request 401 with "This device has been signed out by HR. Please sign in again."', async () => {
      await deviceBindingService.resetBinding('L9', 'hr@test', 'lost-phone', null);
      const r = await me(oldPhone);
      return r.status === 401 && r.body.reason === 'device-reset' && r.body.message === 'This device has been signed out by HR. Please sign in again.';
    });
    await checkAsync('... and the NEW phone can now sign in (already-existing behaviour kept)', async () => {
      const client = apStore.getClient();
      await client.del('ap-otp:919830001009');
      const { r2 } = await signIn(newPhone, '9830001009');
      return r2.status === 200 && (await me(newPhone)).status === 200;
    });
    await checkAsync('... the OLD phone stays signed out (device message) even after the new phone binds', async () => {
      const r = await me(oldPhone);
      return r.status === 401 && r.body.reason === 'device-reset';
    });
    await checkAsync('GET /app with a signed-out session redirects to the sign-in page', async () => {
      const r = await callRoute('get', '/app', oldPhone);
      return r.redirect === '/attendx';
    });

    console.log('--- Audit (masked) ---');
    await checkAsync('audit trail has otp-sent, otp-send-failed, login-success, login-failed, sign-out, auto-logout - and never a full mobile number', async () => {
      const entries = await settingsAuditLog.listSettingsAudit('attendance-payroll-employee-auth', 500);
      const actions = new Set(entries.map((e) => e.action));
      const need = ['otp-sent', 'otp-send-failed', 'login-success', 'login-failed', 'sign-out', 'auto-logout', 'otp-request-refused'];
      const raw = JSON.stringify(entries);
      return need.every((a) => actions.has(a)) && !/98300010\d\d/.test(raw);
    });
    await checkAsync('device reset is audited with who + reason', async () => {
      const entries = await settingsAuditLog.listSettingsAudit('attendance-payroll-device-binding', 100);
      return entries.some((e) => e.action === 'reset' && e.source === 'hr@test' && e.reason === 'lost-phone');
    });
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().finally(() => process.exit(fail ? 1 : 0));
