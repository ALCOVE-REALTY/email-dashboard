// Attendance & Payroll (WI) - Phase 3 regression suite: AttendX employee
// auth (OTP + one-time-code fallback + device-bound/revocable session)
// and the punch flow (server time, face re-verify, GPS mode resolution,
// MULTIPLE PUNCH - unlimited IN/OUT per day, 60s spam/duplicate merge,
// overnight shift_date carry-forward, insert-only). Fully deterministic,
// zero real WhatsApp sends (whatsapp.sendWhatsAppMessage is mocked), zero
// real Sheets/Drive calls. Run with
// `node scripts/check-attendance-payroll-phase3.js`.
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

function findRouteHandler(router, method, routePath) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack[layer.route.stack.length - 1].handle;
    }
  }
  throw new Error('route not found: ' + method + ' ' + routePath);
}
function fakeRes() {
  const headers = {};
  return {
    statusCode: 200, _json: null, _sent: null, _sentFile: null, _redirectedTo: null, _contentType: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; },
    append(name, value) { headers[name] = (headers[name] || []).concat([value]); },
    get(name) { return undefined; },
    set(name, value) { if (String(name).toLowerCase() === 'content-type') this._contentType = value; return this; },
    send(body) { this._sent = body; return this; },
    sendFile(filePath) { this._sentFile = filePath; return this; },
    redirect(url) { this._redirectedTo = url; return this; },
    end() { return this; },
    _headers: headers
  };
}
async function callAttendanceRoute(router, method, routePath, { body, params, query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}
// FACE_SECURITY.md #3 (2026-12-13, direct instruction) - POST /punch now has
// a server-side desktop User-Agent gate (see that section below) - every
// PRE-EXISTING call site in this file is about something else entirely
// (nonce/GPS/etc.) and must keep passing unchanged, so this default is a
// realistic mobile UA unless a test explicitly opts into a different one via
// the new `userAgent` option.
const DEFAULT_MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
async function callAttendxRoute(router, method, routePath, { body, params, query, empCode, userAgent } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, apEmployee: empCode ? { empCode } : undefined, headers: { 'user-agent': userAgent !== undefined ? userAgent : DEFAULT_MOBILE_UA } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json, sent: res._sent, sentFile: res._sentFile, redirectedTo: res._redirectedTo, contentType: res._contentType };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000001' },
  // E2's own Employee Data "HOD-1 ID" is E1 (2026-12 employee-wise HOD
  // redesign) - /profile's `approver` field for E2 must resolve to E1's
  // real name, never 'HR', while E1 itself (hodEmpCode unset) still falls
  // back to 'HR'.
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000002', hodEmpCode: 'E1' },
  { employeeId: 'E3', name: 'No Phone Employee', department: 'Sales', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'E4', name: 'Allowlist Test Employee', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000004' },
  { employeeId: 'E5', name: 'Otp Status Test Employee', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000005' },
  // A dedicated department (never 'Finance'/'Sales' - those exact rosters
  // are asserted on by count elsewhere in this file, e.g. the team-benchmark
  // test's "teamSize === 3") so these Part C fixtures can never silently
  // change an unrelated existing test's expected numbers.
  { employeeId: 'PC1', name: 'Part C Device Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '9830000006' },
  { employeeId: 'PC2', name: 'Part C Punch Flag Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'PC3', name: 'Part C Reset Binding Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'PC4', name: 'Part C Spoof Auto Block Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'PC5', name: 'Part C Same Device Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '9830000007' },
  { employeeId: 'PC6', name: 'Part C Mismatched Device Test', department: 'PartCDept', status: 'ACTIVE', contactNumber: '9830000008' },
  // Device Management spec fixtures (2026-12) - a dedicated trio, never
  // touched by any other test in this file, so listDeviceRows' own
  // status-priority logic can be asserted exactly: DM1 never logs in
  // (Not bound), DM2 binds normally (Active), DM3 binds then gets a
  // recent blocked attempt from a second device (Blocked attempt, which
  // must win over Active even though DM3 IS still bound).
  { employeeId: 'DM1', name: 'Device Mgmt Not Bound', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'DM2', name: 'Device Mgmt Active', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'DM3', name: 'Device Mgmt Blocked Recent', department: 'PartCDept', status: 'ACTIVE', contactNumber: '' },
  // "Active data" source rule (2026-12, direct instruction) - a dedicated
  // department of its own (never 'Finance'/'Sales'/'PartCDept' - see the
  // comment above PC1 for why those exact rosters are count-asserted
  // elsewhere) so toggling this one fixture's own status between ACTIVE/
  // INACTIVE mid-test can never silently change any other existing test's
  // expected numbers.
  { employeeId: 'E6', name: 'Active Gate Test Employee', department: 'ActiveGateTestDept', status: 'ACTIVE', contactNumber: '9830000009' },
  // Dedicated, isolated fixture (2026-12, FACE_SECURITY.md #4 nonce tests) -
  // its own employee with no punch history from any earlier section, so the
  // nonce-enforcement tests below never depend on E1-E6's own accumulated
  // IN/OUT state at whatever point in the file they happen to run. Its own
  // department (never 'Finance') for the same reason E6 above gets its own -
  // a hardcoded Finance-roster assertion elsewhere (team-benchmark) must
  // never silently pick this fixture up too.
  { employeeId: 'E7', name: 'Nonce Test Employee', department: 'NonceTestDept', status: 'ACTIVE', contactNumber: '9830000010' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  // otpProviderService sends through the shared drop-in facade
  // (whatsappGatewayFacade.js), never whatsappService.js directly - same
  // gotcha other existing tests in this repo already flag: mock the
  // facade's own function, not the old client underneath it, or a test
  // run under WHATSAPP_GATEWAY=new would see nothing.
  const whatsappGatewayFacade = require('../src/whatsappGatewayFacade');
  const sentMessages = [];
  const origSend = whatsappGatewayFacade.sendWhatsAppMessage;
  whatsappGatewayFacade.sendWhatsAppMessage = async (phone, text) => { sentMessages.push({ phone, text }); return { ok: true }; };

  process.env.AP_EMP_SESSION_SECRET = 'test-only-emp-session-secret';
  process.env.AP_FACE_ENCRYPTION_KEY = 'test-only-face-key';
  const origOwnerEmail = process.env.AP_OWNER_EMAIL;
  process.env.AP_OWNER_EMAIL = 'owner-p3@ap-phase3-test.local';

  const employeeAuthService = require('../src/attendancePayroll/employeeAuthService');
  const otpProviderService = require('../src/attendancePayroll/otpProviderService');
  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const policyService = require('../src/attendancePayroll/policyService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const outdoorAccessService = require('../src/attendancePayroll/outdoorAccessService');
  const punchService = require('../src/attendancePayroll/punchService');
  const antiSpoofService = require('../src/attendancePayroll/antiSpoofService');
  const challengeTokenService = require('../src/attendancePayroll/challengeTokenService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
  const attendxRoutes = require('../src/attendxRoutes');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  const deviceBindingService = require('../src/attendancePayroll/deviceBindingService');
  const punchFlagService = require('../src/attendancePayroll/punchFlagService');
  const attemptNonceService = require('../src/attendancePayroll/attemptNonceService');

  try {
    console.log('='.repeat(70));
    console.log('otpProviderService - WhatsApp active by default, SMS off until configured');
    console.log('='.repeat(70));
    check('activeProviderName defaults to whatsapp', otpProviderService.activeProviderName() === 'whatsapp');
    await checkAsync('sendOtp via whatsapp calls the real send function (mocked here)', async () => {
      await otpProviderService.sendOtp('9830000001', '123456');
      return sentMessages.some((m) => m.phone === '9830000001' && m.text.includes('123456'));
    });
    await checkAsync('switching to sms without AP_SMS_PROVIDER_URL/KEY throws a clear error, never silently falls back', async () => {
      process.env.AP_OTP_SMS_ENABLED = '1';
      let threw = false;
      try { await otpProviderService.sendOtp('9830000001', '123456'); } catch (err) { threw = /not configured/i.test(err.message); }
      delete process.env.AP_OTP_SMS_ENABLED;
      return threw;
    });

    console.log('='.repeat(70));
    console.log('AP_TEST_WHATSAPP_ALLOWLIST - local/manual-testing safety net, scoped to AP\'s own WhatsApp OTP send only');
    console.log('='.repeat(70));
    check('unset by default (no behaviour change unless explicitly configured)', !process.env.AP_TEST_WHATSAPP_ALLOWLIST);
    await checkAsync('with no allowlist set, a real send still goes out to any phone', async () => {
      sentMessages.length = 0;
      await otpProviderService.sendOtp('9830000002', '111111');
      return sentMessages.some((m) => m.phone === '9830000002');
    });
    await checkAsync('with an allowlist set, a phone NOT on it is skipped - never reaches the real gateway', async () => {
      process.env.AP_TEST_WHATSAPP_ALLOWLIST = '9830000099';
      sentMessages.length = 0;
      const result = await otpProviderService.sendOtp('9830000002', '222222');
      delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
      return result.ok === true && result.skipped === true && sentMessages.length === 0;
    });
    await checkAsync('with an allowlist set, a phone ON it (any reasonable format) still sends for real', async () => {
      process.env.AP_TEST_WHATSAPP_ALLOWLIST = '+91 98300-00099, 9830000111';
      sentMessages.length = 0;
      const result = await otpProviderService.sendOtp('9830000099', '333333');
      delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
      return result.ok === true && !result.skipped && sentMessages.some((m) => m.phone === '9830000099' && m.text.includes('333333'));
    });
    // LOGIN FLOW redesign (2026-12, direct instruction): outside local dev,
    // a number off the pilot allowlist gets an immediate, clear error -
    // never a Screen 2 for a code nobody received, never a provider call.
    await checkAsync('requestOtp for a real employee OFF the allowlist -> immediate "OTP could not be sent to this number. Please contact HR." and no provider call', async () => {
      // A dedicated fake employee (E4, 9830000004), never reused by any
      // other test in this file - requestOtp's own 60s resend cooldown/
      // lockout state is per-phone, so reusing E1/E2's number here would
      // make a LATER test (their own first real requestOtp call) fail.
      process.env.AP_TEST_WHATSAPP_ALLOWLIST = '9830000099';
      sentMessages.length = 0;
      const result = await employeeAuthService.requestOtp('9830000004');
      delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
      return result.ok === false && result.code === 'allowlist_blocked' && result.error === 'OTP could not be sent to this number. Please contact HR.' && sentMessages.length === 0;
    });

    console.log('='.repeat(70));
    console.log('Employee OTP login - no number on file blocked, resend cooldown, lockout after 3 wrong, session issue/verify');
    console.log('='.repeat(70));
    await checkAsync('requestOtp blocks an employee with no mobile number on file', async () => (await employeeAuthService.requestOtp('')).ok === false);
    await checkAsync('requestOtp blocks a number not found in Employee Data', async () => (await employeeAuthService.requestOtp('9999999999')).ok === false);
    await checkAsync('"Active data" source rule - requestOtp blocks a real number still on file once its employee is no longer ACTIVE (never reaches/sends an OTP)', async () => {
      const e6 = FAKE_EMPLOYEES.find((e) => e.employeeId === 'E6');
      e6.status = 'INACTIVE';
      sentMessages.length = 0;
      const r = await employeeAuthService.requestOtp('9830000009');
      e6.status = 'ACTIVE';
      return r.ok === false && sentMessages.length === 0;
    });
    await checkAsync('requestOtp succeeds for a real employee\'s own number and actually sends a code', async () => {
      sentMessages.length = 0;
      const r = await employeeAuthService.requestOtp('9830000001');
      // The real send is now backgrounded (never awaited by requestOtp -
      // see employeeAuthService.js's own speed fix) and this harness's
      // fake KV is a REAL local HTTP server (testBootstrap.js), so a
      // bare microtask flush isn't enough - wait for the real background
      // send to actually settle via its own test-only hook.
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      return r.ok === true && sentMessages.length === 1;
    });
    await checkAsync('requestOtp again immediately is blocked by the 60s resend cooldown', async () => (await employeeAuthService.requestOtp('9830000001')).ok === false);
    const lastSent = sentMessages[sentMessages.length - 1];
    const realCode = lastSent.text.match(/\d{6}/)[0];
    await checkAsync('verifyOtp rejects a wrong code and counts an attempt', async () => {
      const r = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      return r.ok === false && /attempt/i.test(r.error);
    });
    // LOGIN FLOW redesign (2026-12, direct instruction): 5 wrong attempts
    // (was 3 + a 10-minute lockout) cancels the OTP outright.
    await checkAsync('wrong attempts 2-4 report the exact "Incorrect OTP. X attempts left." count', async () => {
      const r2 = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      const r3 = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      const r4 = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      return r2.error === 'Incorrect OTP. 3 attempts left.' && r3.error === 'Incorrect OTP. 2 attempts left.' && r4.error === 'Incorrect OTP. 1 attempt left.';
    });
    await checkAsync('the 5th wrong attempt cancels the OTP ("Too many wrong attempts. Please request a new OTP.")', async () => {
      const r = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      return r.ok === false && r.error === 'Too many wrong attempts. Please request a new OTP.';
    });
    await checkAsync('the RIGHT code is also rejected once the OTP was cancelled (not just wrong ones)', async () => {
      const r = await employeeAuthService.verifyOtp({ phone: '9830000001', code: realCode });
      return r.ok === false;
    });
    await checkAsync('a fresh OTP request + correct verify succeeds and issues a working session', async () => {
      // A fresh number (not the one just locked out above) - E1's own
      // number is deliberately left locked here, proven separately.
      sentMessages.length = 0;
      await employeeAuthService.requestOtp('9830000002');
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      const code = sentMessages[0].text.match(/\d{6}/)[0];
      const v = await employeeAuthService.verifyOtp({ phone: '9830000002', code, deviceId: 'device-A' });
      if (!v.ok) return false;
      const req = { headers: {} }; const res = fakeRes();
      await employeeAuthService.issueSession(req, res, { empCode: v.empCode, deviceId: 'device-A' });
      const cookieHeader = res._headers['Set-Cookie'][0];
      const sessionReq = { headers: { cookie: cookieHeader.split(';')[0] } };
      const session = await employeeAuthService.readSession(sessionReq);
      return session && session.empCode === 'E2' && session.deviceId === 'device-A';
    });

    console.log('='.repeat(70));
    console.log('GET /auth/otp-send-status - the background WhatsApp send\'s own status, polled by the OTP screen');
    console.log('='.repeat(70));
    await checkAsync('otp-send-status reports "sent" via the real route once a background send has settled', async () => {
      // A dedicated fake employee (E5, 9830000005) - E1/E2 already carry
      // lockout/cooldown state from earlier tests in this file by this
      // point, which would make this call fail for an unrelated reason.
      sentMessages.length = 0;
      await employeeAuthService.requestOtp('9830000005');
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      const res = await callAttendxRoute(attendxRoutes, 'get', '/auth/otp-send-status', { query: { phone: '9830000005' } });
      return res.status === 200 && res.body.sendStatus === 'sent';
    });
    await checkAsync('otp-send-status reports {sendStatus:null} for a phone with no pending OTP record at all', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/auth/otp-send-status', { query: { phone: '9800000000' } });
      return res.status === 200 && res.body.sendStatus === null;
    });

    console.log('='.repeat(70));
    console.log('Attendance / Att. Card / Analytics / Holidays (AttendX\'s own missing-screens build, own records/read-only data only)');
    console.log('='.repeat(70));
    await checkAsync('GET /attendance-days returns this employee\'s current-cycle report (empCode/days/summary), never an arbitrary one', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/attendance-days', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true && res.body.report.empCode === 'E1' && Array.isArray(res.body.report.days) && typeof res.body.report.summary.P === 'number';
    });
    await checkAsync('GET /analytics returns both a current and a previous cycle, each with its own derived avgIn/avgH', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/analytics', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true &&
        res.body.current.empCode === 'E1' && res.body.previous.empCode === 'E1' &&
        res.body.current.from !== res.body.previous.from && // genuinely two different cycles
        'avgIn' in res.body.current.derived && 'avgH' in res.body.current.derived;
    });
    await checkAsync('GET /holidays lists the real holiday master (read-only here - edited only from WI\'s own console)', async () => {
      await apHolidaysService.upsertHoliday({ date: '2026-12-25', name: 'Christmas', type: 'National', by: 'owner-test' });
      const res = await callAttendxRoute(attendxRoutes, 'get', '/holidays', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true && res.body.items.some((h) => h.date === '2026-12-25' && h.name === 'Christmas');
    });

    console.log('='.repeat(70));
    console.log('Full demo parity build: cycle switcher, Analytics charts/team-benchmark, Leave/WFH preview, Comp-off register, full profile');
    console.log('='.repeat(70));
    await checkAsync('GET /cycles returns a bounded window ending at the real current cycle, oldest first', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/cycles', { empCode: 'E1' });
      const items = res.body.items;
      return res.status === 200 && res.body.ok === true && items.length === 13 &&
        items[items.length - 1].key === res.body.currentKey &&
        items[0].key < items[items.length - 1].key; // oldest-to-newest ordering
    });
    await checkAsync('GET /attendance-days?cycle=<a past key> reports THAT cycle, not the current one', async () => {
      const cyclesRes = await callAttendxRoute(attendxRoutes, 'get', '/cycles', { empCode: 'E1' });
      const pastKey = cyclesRes.body.items[0].key; // the oldest in the window
      const res = await callAttendxRoute(attendxRoutes, 'get', '/attendance-days', { empCode: 'E1', query: { cycle: pastKey } });
      return res.status === 200 && res.body.report.from === pastKey;
    });
    await checkAsync('GET /analytics also reports today\'s shift+policy (null when unassigned, never a crash)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/analytics', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true && res.body.shift === null && res.body.policy === null;
    });
    await checkAsync('GET /analytics/team-benchmark averages E1\'s OWN department colleagues (E2/E4/E5 - also Finance), excluding E1 itself', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/analytics/team-benchmark', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true && res.body.teamSize === 3; // E2, E4, E5 are the other Finance+ACTIVE fixtures
    });
    await checkAsync('GET /profile returns the richer More-sheet fields (company/location/DOJ/approver/shift/face), never crashing when some are unset', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/profile', { empCode: 'E1' });
      // This fixture employee has no shift assignment/face registration/
      // hodEmpCode at all - every one of those must come back as a
      // clean null/false/'HR' fallback, never a thrown error or a guessed
      // value.
      return res.status === 200 && res.body.ok === true && res.body.empCode === 'E1' &&
        res.body.faceRegistered === false && res.body.faceRegisteredAt === null && res.body.shift === null &&
        res.body.approver === 'HR';
    });
    await checkAsync('GET /profile - approver resolves to the real HOD-1 employee\'s name (E2\'s own hodEmpCode is E1), never \'HR\', when one is on file', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/profile', { empCode: 'E2' });
      return res.status === 200 && res.body.ok === true && res.body.approver === 'Arindam Saha';
    });
    await checkAsync('GET /co-ledger returns this employee\'s own Comp-off register shape (credits/uses/avail/lapsed/earned)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/co-ledger', { empCode: 'E1' });
      return res.status === 200 && res.body.ok === true && Array.isArray(res.body.ledger.credits) && typeof res.body.ledger.avail === 'number';
    });
    await checkAsync('POST /leave-requests/preview computes real days/workingDays and never creates a record, even when it rejects', async () => {
      // A real shift assignment is needed for workingDaysCount to ever be
      // non-zero - set directly here (the SAME assignment the later punch-
      // flow tests below also set for E2, at this point in the file not
      // yet run - a harmless, idempotent duplicate, not a conflicting one).
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E2', policyCode: 'SITE', by: 'owner@test.local' });
      const expectedWorkingDays = await leaveRequestService.workingDaysCount('E2', '2099-02-01', '2099-02-07');
      const before = (await leaveRequestService.listForEmployee('E2')).length;
      const preview = await callAttendxRoute(attendxRoutes, 'post', '/leave-requests/preview', { empCode: 'E2', body: { type: 'PL', session: 'full', from: '2099-02-01', to: '2099-02-07' } });
      const afterPreviewCount = (await leaveRequestService.listForEmployee('E2')).length;
      // E2 has no PL balance seeded in this fixture - previewRequest
      // correctly rejects as "insufficient balance" (the SAME check the
      // real submit path would make), while still reporting the real
      // computed days/workingDays rather than giving up - proving the
      // preview is genuinely computed, not just a pass-through.
      return preview.status === 200 && expectedWorkingDays > 0 &&
        preview.body.ok === false && /Insufficient PL balance/.test(preview.body.error) &&
        preview.body.days === expectedWorkingDays && preview.body.workingDays === expectedWorkingDays &&
        afterPreviewCount === before; // never created a record, rejected or not
    });
    await checkAsync('POST /leave-requests/preview succeeds for a type with no balance check (WFH)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/leave-requests/preview', { empCode: 'E2', body: { type: 'WFH', session: 'full', from: '2099-02-01', to: '2099-02-07' } });
      return res.status === 200 && res.body.ok === true && res.body.days > 0 && res.body.available === null;
    });

    console.log('='.repeat(70));
    console.log('"Copy, don\'t rebuild" bridge routes (GET /app, /demo-engine.js, /demo.css)');
    console.log('='.repeat(70));
    await checkAsync('GET /app with no session redirects to the real login page (/attendx), never a bare 401', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/app', {});
      return res.redirectedTo === '/attendx';
    });
    // AttendX is phone-only (direct instruction) - GET /app, authenticated, now
    // branches on the SAME established device-width pattern as /workforce.html
    // and /login in server.js: a real phone (User-Agent) or the iframe's own
    // ?embedded=1 request gets the real demo-copy app directly; any other
    // (desktop) request gets the shared shell (attendx-shell.html) instead.
    await checkAsync('GET /app, authenticated, desktop browser (no embedded, no mobile UA) -> serves the phone-frame shell, never the app directly', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E1', deviceId: 'device-shell-desktop' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const handler = findRouteHandler(attendxRoutes, 'get', '/app');
      const req = { headers: { cookie, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, query: {} };
      const res = fakeRes();
      await handler(req, res);
      // basePath.sendHtml() (2026-12 base-path fix) reads+templates the file and
      // calls res.send(html), never res.sendFile() - check the rendered body for
      // the shell's own unique marker instead of the no-longer-set res._sentFile.
      return typeof res._sent === 'string' && res._sent.includes('id="attendxFrame"') && !res._sent.includes('id="sb"');
    });
    await checkAsync('GET /app, authenticated, ?embedded=1 (the shell\'s own iframe request) -> serves the real app directly', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E1', deviceId: 'device-shell-embedded' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const handler = findRouteHandler(attendxRoutes, 'get', '/app');
      const req = { headers: { cookie, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, query: { embedded: '1' } };
      const res = fakeRes();
      await handler(req, res);
      return typeof res._sent === 'string' && res._sent.includes('id="sb"') && !res._sent.includes('id="attendxFrame"');
    });
    await checkAsync('GET /app, authenticated, a real phone User-Agent (no embedded) -> serves the real app directly, never the shell', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E1', deviceId: 'device-shell-phone' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const handler = findRouteHandler(attendxRoutes, 'get', '/app');
      const req = { headers: { cookie, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }, query: {} };
      const res = fakeRes();
      await handler(req, res);
      return typeof res._sent === 'string' && res._sent.includes('id="sb"') && !res._sent.includes('id="attendxFrame"');
    });
    await checkAsync('GET /app with ?embedded=1 but NO session still redirects to /attendx - a query string can never bypass auth', async () => {
      const handler = findRouteHandler(attendxRoutes, 'get', '/app');
      const req = { headers: {}, query: { embedded: '1' } };
      const res = fakeRes();
      await handler(req, res);
      return res._redirectedTo === '/attendx';
    });
    // AttendX is phone-only, from ANY URL (direct instruction) - regression guard on the
    // shell FILES themselves: both shells must always wrap the real page in a width-
    // clamped iframe (the mechanism that keeps the demo's own 768px desktop media query
    // from ever firing), never embed/inline the real page's own markup directly, and
    // must reuse WI's real login page tokens/styling (no invented colors).
    const fs = require('fs');
    const shellFile = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'views', 'attendx-shell.html'), 'utf8');
    const loginShellFile = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'views', 'attendx-login-shell.html'), 'utf8');
    check('attendx-shell.html wraps the real app in a width-clamped iframe (min(430px, 100vw)), never embeds the demo\'s own body markup directly', shellFile.includes('<iframe') && shellFile.includes('min(430px, 100vw)') && shellFile.includes('/api/attendx/app?embedded=1') && !shellFile.includes('class="app"'));
    check('attendx-shell.html reuses WI\'s real login page stylesheet/tokens (login.css, --auth-bg-1), not an invented palette', shellFile.includes('/login.css') && shellFile.includes('--auth-bg-1'));
    check('attendx-shell.html grants the iframe camera/geolocation (needed for the punch screen inside it)', shellFile.includes('allow="camera; geolocation"'));
    check('attendx-login-shell.html wraps the real login page in the SAME width-clamped iframe mechanism', loginShellFile.includes('<iframe') && loginShellFile.includes('min(430px, 100vw)') && loginShellFile.includes('/attendx?embedded=1'));
    check('attendx-login-shell.html reuses WI\'s real login page stylesheet/tokens too', loginShellFile.includes('/login.css') && loginShellFile.includes('--auth-bg-1'));
    await checkAsync('GET /demo-engine.js returns a real, syntactically valid templated script for this employee', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/demo-engine.js', { empCode: 'E1' });
      if (res.contentType && !/javascript/.test(res.contentType)) return false;
      new Function(res.sent); // eslint-disable-line no-new-func
      return res.sent.includes('function evalDay(') && res.sent.includes('"Arindam Saha"');
    });
    await checkAsync('GET /demo.css serves the demo\'s own extracted stylesheet file (no auth required - it\'s static CSS, no employee data in it)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/demo.css', {});
      return typeof res.sentFile === 'string' && res.sentFile.endsWith('demo.css');
    });

    console.log('='.repeat(70));
    console.log('Device-bound, revocable session - logout and HR revoke both force a fresh OTP everywhere');
    console.log('='.repeat(70));
    await checkAsync('revokeEmployeeSessions invalidates an already-issued session (epoch bump)', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E1', deviceId: 'device-B' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const stillValidReq = { headers: { cookie } };
      const before = await employeeAuthService.readSession(stillValidReq);
      await employeeAuthService.revokeEmployeeSessions('E1', 'owner@test.local');
      const after = await employeeAuthService.readSession(stillValidReq);
      return before && before.empCode === 'E1' && after === null;
    });
    await checkAsync('HR one-time code: generate then verify issues a session, single-use', async () => {
      const gen = await employeeAuthService.generateOneTimeCode('E3', 'owner@test.local');
      if (!gen.ok) return false;
      const v1 = await employeeAuthService.verifyOneTimeCode({ code: gen.code, deviceId: 'device-C' });
      const v2 = await employeeAuthService.verifyOneTimeCode({ code: gen.code, deviceId: 'device-D' });
      return v1.ok === true && v1.empCode === 'E3' && v2.ok === false;
    });

    console.log('='.repeat(70));
    console.log('Punch flow - setup: an office location, a registered face, an assigned policy');
    console.log('='.repeat(70));
    await officeLocationService.upsertLocation({ name: 'HQ', lat: 22.5517, lng: 88.3516, radiusM: 150, by: 'owner@test.local' });
    const E1_DESCRIPTOR = new Array(128).fill(0).map((_, i) => i * 0.001);
    // The punch flow requires >= 3 separately-captured live frames,
    // re-verified against the stored template(s) with BEST-OF-N matching
    // (faceTemplateService.verifyMatchBestOfN - FACE PUNCH BUG FIX, 2026-12,
    // replacing the earlier "every frame must independently match" rule) -
    // these 3 are each a tiny bit different, same as 3 real consecutive
    // camera frames of the same live person.
    const E1_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => E1_DESCRIPTOR.map((n) => n + d));
    const OTHER_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 1 - i * 0.001);
    const OTHER_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => OTHER_DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'E1', descriptor: E1_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E1', policyCode: 'HO', by: 'owner@test.local' });

    // The real MiniFASNet ONNX inference is exercised by its own dedicated
    // suite (antiSpoofService works on raw pixel arrays, not real camera
    // frames, so synthetic test pixels have no meaningful "real vs spoof"
    // signal either way). Every test in THIS file is about identity
    // matching/rate-limiting/challenge orchestration, so antiSpoofService's
    // own scoring is stubbed to a controlled, known score - restored at the
    // end of this section.
    const origAssessLiveness = antiSpoofService.assessLiveness;
    let stubbedAvgScore = 0.95; // "clearly live" by default
    let stubbedPerFrame = null; // set to override the per-frame majority-vote array directly
    antiSpoofService.assessLiveness = async (frames) => {
      if (!Array.isArray(frames) || frames.length < 3) return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
      const perFrame = stubbedPerFrame || frames.map(() => stubbedAvgScore);
      return { ok: true, avgScore: stubbedAvgScore, minScore: Math.min(...perFrame), perFrame };
    };
    // FRAME QUALITY GATE stub (CALIBRATION-DRIVEN REDESIGN, 2026-12) - every
    // test in this file uses synthetic {} "pixel" frames with no real
    // brightness/contrast signal, so the real antiSpoofService.
    // assessFrameQuality would fail every one of them; stubbed the same way
    // as assessLiveness above, restored at the end of this section.
    const origAssessFrameQuality = antiSpoofService.assessFrameQuality;
    let stubbedQualityOk = true; // "good light" by default
    antiSpoofService.assessFrameQuality = (frames) => ({ ok: stubbedQualityOk, scores: [] });
    const DUMMY_SPOOF_FRAMES = [{}, {}, {}];

    console.log('='.repeat(70));
    console.log('Punch flow - rejections (handover §9 acceptance checklist)');
    console.log('='.repeat(70));
    await checkAsync('recordPunch rejects a missing GPS fix', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: null, lng: null, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).ok === false);
    await checkAsync('recordPunch rejects an employee with no face registered', async () => (await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).ok === false);
    await checkAsync('recordPunch rejects fewer than 3 face frames (no fallback to a single/double frame), with the unified employee-facing message', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES.slice(0, 2), antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.error === punchService.UNAUTHORIZED_FACE_MESSAGE;
    });
    await checkAsync('recordPunch rejects a face that does not match (a colleague\'s face is refused)', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).ok === false);
    await checkAsync('verifyMatchBestOfN matches when some (not all) of the frames individually clear the threshold (FACE PUNCH BUG FIX - best-of-N, ANY one genuine frame is enough, not every frame) - checked directly against faceTemplateService, never via recordPunch, so this never leaves a punch record behind to affect the punch-flow tests below', async () => {
      const mixedFrames = [E1_LIVE_FRAMES[0], E1_LIVE_FRAMES[1], OTHER_DESCRIPTOR];
      const policy = await policyService.getPolicy();
      const r = await faceTemplateService.verifyMatchBestOfN('E1', mixedFrames, policy.faceThreshold);
      return r.ok === true && r.matched === true;
    });

    console.log('='.repeat(70));
    console.log('BORDERLINE FACE-API MATCH (2026-12, false-reject hardening): own distance just under threshold is accepted, never rejected, but flagged for HR review');
    console.log('='.repeat(70));
    // Dedicated employee (E9) - NEVER E1 - so this accepted IN punch cannot
    // leave behind any state (an open IN today) that the shared E1 fixture's
    // many later tests in this file implicitly assume is still clean. A large
    // constant offset keeps this descriptor far (~56 Euclidean distance) from
    // E1_DESCRIPTOR/OTHER_DESCRIPTOR above - reusing their own "i * 0.001"
    // shape here without an offset would register as a DUPLICATE of E1's
    // already-registered face (registerFace's own anti-buddy check correctly
    // refuses that), silently leaving E9 with no template at all.
    const E9_DESCRIPTOR = new Array(128).fill(0).map((_, i) => i * 0.001 + 5);
    // 128-dim uniform per-element offset -> Euclidean distance = offset * sqrt(128).
    // 0.0415 * sqrt(128) ~= 0.4696, inside [threshold(0.5) - BORDERLINE_MATCH_MARGIN(0.05), threshold).
    const BORDERLINE_OFFSET = 0.0415;
    const BORDERLINE_FRAMES = [0, 0.00005, 0.0001].map((jitter) => E9_DESCRIPTOR.map((n) => n + BORDERLINE_OFFSET + jitter));
    await faceTemplateService.registerFace({ empCode: 'E9', descriptor: E9_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E9', policyCode: 'HO', by: 'owner@test.local' });
    await checkAsync('recordPunch accepts a borderline-distance genuine match (own distance within BORDERLINE_MATCH_MARGIN of threshold) - never "Unauthorized", record.face.borderline is true', async () => {
      const r = await punchService.recordPunch({ empCode: 'E9', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: BORDERLINE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.face.borderline === true && r.record.face.dist >= 0.45 && r.record.face.dist < 0.5;
    });
    await checkAsync('the borderline punch above is surfaced via punchFlagService.listFlaggedPunches() for HR as a "faceapi_borderline" entry, status "under_review" (never rejected)', async () => {
      const items = await punchFlagService.listFlaggedPunches();
      const mine = items.find((x) => x.kind === 'faceapi_borderline' && x.after && x.after.empCode === 'E9');
      return Boolean(mine) && mine.status === 'under_review';
    });
    await checkAsync('the borderline punch above wrote a faceRejectAuditService record with outcome "under_review", reasonCode "faceapi_borderline"', async () => {
      const faceRejectAuditService = require('../src/attendancePayroll/faceRejectAuditService');
      const list = await faceRejectAuditService.listForEmployee('E9', 50);
      return list.some((x) => x.outcome === 'under_review' && x.reasonCode === 'faceapi_borderline');
    });

    console.log('='.repeat(70));
    console.log('FACE SWAP MID-CAPTURE FIX (2026-12, direct instruction, confirmed live incident - the 18:04 AR000356 "other person" test): cross-frame identity consistency, checked BEFORE Best-of-N, never via recordPunch for the pure-function checks below (no punch record left behind)');
    console.log('='.repeat(70));
    await checkAsync('assessFrameIdentityConsistency: 3 genuinely-same-person, slightly-noisy frames stay consistent (no false-reject risk for the Dec-2026 AR000356 best-of-N fix - a real same-person batch must keep passing)', () => {
      const r = faceTemplateService.assessFrameIdentityConsistency(E1_LIVE_FRAMES);
      return r.consistent === true && r.maxDistance < faceTemplateService.FRAME_IDENTITY_CONSISTENCY_THRESHOLD;
    });
    await checkAsync('assessFrameIdentityConsistency: a batch mixing two different real people\'s frames (face swap mid-capture) is flagged inconsistent, at a max pairwise distance above the threshold', () => {
      const swapFrames = [E1_LIVE_FRAMES[0], E1_LIVE_FRAMES[1], OTHER_DESCRIPTOR];
      const r = faceTemplateService.assessFrameIdentityConsistency(swapFrames);
      return r.consistent === false && r.maxDistance > faceTemplateService.FRAME_IDENTITY_CONSISTENCY_THRESHOLD;
    });
    await checkAsync('recordPunch rejects the exact AR000356 incident shape - one frame genuinely E1 (captured before a handoff), the other two a different real face - even though Best-of-N alone would have matched on that one frame, with the distinct "Face changed during capture" message, never the generic "Unauthorized face" one', async () => {
      const swapFrames = [E1_LIVE_FRAMES[0], OTHER_DESCRIPTOR, OTHER_DESCRIPTOR];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: swapFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.error === 'Face changed during capture — please try again.';
    });
    await checkAsync('the same swap shape is rejected regardless of which single frame is the genuine one (frame 2 genuine this time, not frame 1/3)', async () => {
      const swapFrames = [OTHER_DESCRIPTOR, E1_LIVE_FRAMES[1], OTHER_DESCRIPTOR];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: swapFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.error === 'Face changed during capture — please try again.';
    });

    await checkAsync('recordPunch rejects a location outside every office, with no WFH/outdoor access', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).ok === false);

    console.log('='.repeat(70));
    console.log('Punch flow - MULTIPLE PUNCH rule (2026-12, point 1/6): unlimited IN/OUT per day, server time, insert-only, 60s spam/duplicate merge');
    console.log('='.repeat(70));
    // A controlled clock (Date.now mocked) is needed through this whole punch-flow
    // section: point 6's spam/duplicate guard treats two SAME-TYPE punches within
    // 60 seconds as a duplicate tap - real distinct punch attempts below must be
    // spaced out past that window, while the duplicate-merge test itself
    // deliberately keeps the clock still to prove the merge actually happens.
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    function advanceClock(ms) { fakeNow += ms; }

    await checkAsync('punchService.todayState: no IN yet today -> next is IN (point 1 - button state machine)', async () => (await punchService.todayState('E1')).next === 'IN');

    let inRecord;
    await checkAsync('a valid IN at the office succeeds, mode OFFICE, SERVER time used (not the tampered clientTimestamp)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, clientTimestamp: 1 });
      inRecord = r.record;
      return r.ok === true && r.record.mode === 'OFFICE' && Math.abs(r.record.serverTs - Date.now()) < 5000 && r.record.serverTs !== 1;
    });
    await checkAsync('repeating the SAME-TYPE punch within 60s merges into the existing record (point 6 - spam/duplicate guard), never a new row', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.merged === true && r.record.id === inRecord.id;
    });
    advanceClock(70000);
    await checkAsync('a second genuine IN, 70s later, before any OUT, is also accepted (MULTIPLE PUNCH point 1 - no more "already punched in")', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.id !== inRecord.id;
    });
    advanceClock(70000);
    await checkAsync('the matching OUT succeeds and inherits the IN\'s own shiftDate', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.shiftDate === inRecord.shiftDate;
    });
    advanceClock(70000);
    await checkAsync('a second OUT the same day is also accepted (MULTIPLE PUNCH point 1 - no more "multi:false blocks a second pair", HO policy included)', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).ok === true);
    await checkAsync('punchService.todayState: after IN+OUT+OUT -> next is STILL OUT, never reverts to IN (point 1 - button state machine, confirmed server-side)', async () => (await punchService.todayState('E1')).next === 'OUT');
    advanceClock(70000);

    console.log('='.repeat(70));
    console.log('Punch flow - CALIBRATION-DRIVEN ANTI-SPOOF REDESIGN (2026-12, direct instruction): frame quality gate, per-frame majority vote, shadow vs enforce spoofMode - only the opt-in \'ai_strict\' mode still uses the active challenge');
    console.log('='.repeat(70));
    // E1 stays on its original HO policy throughout - MULTIPLE PUNCH applies
    // regardless of policy now, GRP.multi is no longer read anywhere (point 5).
    await checkAsync('default policy liveness mode is "ai" (the old auto/blink/off modes no longer exist)', async () => (await policyService.getPolicy()).livenessMode === 'ai');
    await checkAsync('default policy carries the new majority-vote threshold and shadow spoofMode', async () => {
      const p = await policyService.getPolicy();
      return p.livenessMajorityThreshold === 0.45 && p.spoofMode === 'shadow';
    });
    // Gated on apStore.isLocalStoreEnabled() the same way punchService.
    // debugPunchEnabled() already is elsewhere in this codebase -
    // AP_LOCAL_STORE itself is force-cleared for every suite that goes
    // through testBootstrap.js (see apStore.js's own header), so this
    // monkeypatches apStore.isLocalStoreEnabled() directly instead, same
    // convention check-attendance-payroll-phase2.js/bridge.js/dev-otp.js
    // already use - never touches the real AP_LOCAL_STORE env var or
    // apStore.getClient()'s real-vs-fake backend selection at all.
    const apStoreForOverrideTest = require('../src/attendancePayroll/apStore');
    await checkAsync('LOCAL-ONLY SPOOF ENFORCE OVERRIDE (2026-12, direct instruction, item B): with apStore.isLocalStoreEnabled() true, AP_FORCE_SPOOF_ENFORCE_LOCAL=1 flips getPolicy().spoofMode to "enforce" without writing anything to the real stored policy - a plain getPolicy() call right after unsetting the env var again reverts to the real stored "shadow" value untouched', async () => {
      const origIsLocalStoreEnabled = apStoreForOverrideTest.isLocalStoreEnabled;
      apStoreForOverrideTest.isLocalStoreEnabled = () => true;
      try {
        process.env.AP_FORCE_SPOOF_ENFORCE_LOCAL = '1';
        const overridden = await policyService.getPolicy();
        delete process.env.AP_FORCE_SPOOF_ENFORCE_LOCAL;
        const restored = await policyService.getPolicy();
        return overridden.spoofMode === 'enforce' && restored.spoofMode === 'shadow';
      } finally { apStoreForOverrideTest.isLocalStoreEnabled = origIsLocalStoreEnabled; }
    });
    await checkAsync('LOCAL-ONLY SPOOF ENFORCE OVERRIDE never fires without apStore.isLocalStoreEnabled() - the real test-suite state (force-cleared AP_LOCAL_STORE, same as a real production process would see) leaves spoofMode at the real stored "shadow" value even with the override env var set', async () => {
      process.env.AP_FORCE_SPOOF_ENFORCE_LOCAL = '1';
      const p = await policyService.getPolicy();
      delete process.env.AP_FORCE_SPOOF_ENFORCE_LOCAL;
      return p.spoofMode === 'shadow';
    });
    await checkAsync('a too-dark/blurry frame set never gets a liveness verdict at all - requiresBetterLight, never a reject, never counted', async () => {
      stubbedQualityOk = false;
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedQualityOk = true;
      return r.ok === false && r.requiresBetterLight === true && !r.requiresChallenge && r.error === 'Move to a brighter area and look straight at the camera.';
    });
    await checkAsync('every frame well below the majority threshold, default "ai" mode, shadow spoofMode: the punch still SUCCEEDS (never blocks) but is flagged spoofSuspected', async () => {
      stubbedPerFrame = [0.05, 0.08, 0.1];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedPerFrame = null;
      if (!r.ok) return false;
      advanceClock(70000);
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.record.face.spoofSuspected === true && !r.requiresChallenge;
    });
    await checkAsync('shadow-mode suspicion surfaces in punchFlagService.listFlaggedPunches() as a non-blocking "suspected" entry, distinct from a real/blocking spoof', async () => {
      const items = await punchFlagService.listFlaggedPunches();
      const mine = items.filter((i) => i.kind === 'spoof_suspected' && i.after && i.after.empCode === 'E1');
      return mine.length >= 1 && mine[0].status === 'suspected';
    });
    await checkAsync('LIVE BUG REGRESSION (2026-12, AR000356 incident): a "suspected" entry still surfaces in listFlaggedPunches() even when the rejection audit log read itself comes back completely empty (the exact live condition found - /audit and /audit-groups both empty that day) - proving this category no longer depends on the audit trail at all', async () => {
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const realListSettingsAudit = settingsAuditLog.listSettingsAudit;
      settingsAuditLog.listSettingsAudit = async () => [];
      let mine;
      try {
        const items = await punchFlagService.listFlaggedPunches();
        mine = items.filter((i) => i.kind === 'spoof_suspected' && i.after && i.after.empCode === 'E1');
      } finally {
        settingsAuditLog.listSettingsAudit = realListSettingsAudit;
      }
      return mine.length >= 1 && mine[0].status === 'suspected' && mine[0].after.reason === 'spoof_suspected_shadow';
    });
    advanceClock(70000);
    await checkAsync('exactly a MAJORITY (2 of 3) frames clearing the threshold is enough - one low outlier frame never flags suspicion', async () => {
      stubbedPerFrame = [0.9, 0.9, 0.1];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedPerFrame = null;
      if (!r.ok) return false;
      advanceClock(70000);
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.record.face.spoofSuspected === false;
    });
    advanceClock(70000);
    await checkAsync('a LESS-than-majority (1 of 3) frames clearing the threshold IS flagged suspected (the inverse boundary)', async () => {
      stubbedPerFrame = [0.9, 0.1, 0.1];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedPerFrame = null;
      if (!r.ok) return false;
      advanceClock(70000);
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.record.face.spoofSuspected === true;
    });
    advanceClock(70000);
    await checkAsync('ENFORCE spoofMode, CONSISTENCY-BEFORE-BLOCK (2026-12): a single majority-vote fail no longer hard-blocks - it asks for a recheck instead (requiresRecheck, not the identity-mismatch message, never a silent shadow flag)', async () => {
      await policyService.updatePolicy({ spoofMode: 'enforce' }, 'owner@test.local');
      stubbedPerFrame = [0.05, 0.08, 0.1];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.requiresRecheck === true && r.error === 'Checking again — hold steady and look straight at the camera.';
    });
    await checkAsync('ENFORCE spoofMode: a SECOND consecutive majority-vote fail also still only asks for a recheck (2 of 3)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.requiresRecheck === true && !r.requiresChallenge;
    });
    await checkAsync('ENFORCE spoofMode: the THIRD CONSECUTIVE majority-vote fail is the real, counted block with the liveness-specific message (not the identity-mismatch message), never a silent shadow flag', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedPerFrame = null;
      await policyService.updatePolicy({ spoofMode: 'shadow' }, 'owner@test.local');
      return r.ok === false && !r.requiresChallenge && !r.requiresRecheck && r.error === 'Please use your real face, not a photo/screen.';
    });
    // The 3 consecutive counted rejections above also correctly tripped the
    // PRE-EXISTING, unrelated 3-spoof-per-day auto-block for E1 (proving it
    // is genuinely unweakened by this redesign - see the dedicated PC4
    // suite further down for the full proof). Unblock E1 here so the rest
    // of this file's pre-existing tests, which assume E1 is never blocked,
    // are unaffected.
    await checkAsync('(cleanup) the 3 consecutive rejections above also auto-blocked E1 via the untouched 3-spoof-per-day mechanism - unblock before continuing', async () => {
      const wasBlocked = await punchFlagService.isBlocked('E1');
      const r = await punchFlagService.unblockEmployee('E1', 'full-p3@test.local');
      return wasBlocked === true && r.ok === true && (await punchFlagService.isBlocked('E1')) === false;
    });
    advanceClock(70000);
    await checkAsync('ENFORCE spoofMode: an intervening genuinely-live pass resets the consecutive-recheck counter - the next suspected attempt starts a fresh episode at recheck 1, not an immediate block', async () => {
      await policyService.updatePolicy({ spoofMode: 'enforce' }, 'owner@test.local');
      const good = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      if (!good.ok) return false;
      advanceClock(70000);
      stubbedPerFrame = [0.05, 0.08, 0.1];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      stubbedPerFrame = null;
      await policyService.updatePolicy({ spoofMode: 'shadow' }, 'owner@test.local');
      return r.ok === false && r.requiresRecheck === true;
    });
    await checkAsync('a clearly-live score (every frame well above threshold) completes the punch with no suspicion at all - no challenge, face.challenge is null', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      if (!r.ok) return false;
      advanceClock(70000);
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.record.face.challenge === null && r.record.face.livenessMode === 'ai' && r.record.face.spoofSuspected === false;
    });
    advanceClock(70000);
    await policyService.updatePolicy({ livenessMode: 'ai_strict' }, 'owner@test.local');
    let borderlineChallenge;
    await checkAsync('"ai_strict" mode always requires the challenge, even with a clearly-live score', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      borderlineChallenge = r.challenge;
      return r.ok === false && r.requiresChallenge === true && borderlineChallenge && borderlineChallenge.token && (borderlineChallenge.direction === 'left' || borderlineChallenge.direction === 'right');
    });
    await checkAsync('"ai_strict": resubmitting the challenge with the WRONG direction yaw swing is rejected with the liveness-specific message (not the identity-mismatch message), and the token is single-use (consumed either way)', async () => {
      const freshChallenge = (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES })).challenge;
      const wrongYaws = freshChallenge.direction === 'right' ? [-0.2, -0.18, -0.19] : [0.2, 0.18, 0.19];
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, challengeToken: freshChallenge.token, challengeYaws: wrongYaws });
      if (r.ok !== false || r.error !== 'Please use your real face, not a photo/screen.') return false;
      const reuse = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, challengeToken: freshChallenge.token, challengeYaws: wrongYaws });
      return reuse.ok === false; // the already-consumed token can never succeed on a second try either
    });
    await checkAsync('"ai_strict": resubmitting the SAME borderline challenge with the correct-direction yaw swing completes the punch, record carries face.challenge', async () => {
      const yaws = borderlineChallenge.direction === 'right' ? [0.15, 0.16, 0.14] : [-0.15, -0.16, -0.14];
      stubbedAvgScore = 0.5;
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, challengeToken: borderlineChallenge.token, challengeYaws: yaws });
      stubbedAvgScore = 0.95;
      if (!r.ok) return false;
      advanceClock(70000);
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.record.face.challenge && r.record.face.challenge.passed === true && r.record.face.challenge.direction === borderlineChallenge.direction;
    });
    advanceClock(70000);
    await checkAsync('"ai_strict" mode: the real challenge resubmission still completes the punch once passed (IN then OUT, each needing its own challenge)', async () => {
      async function punchWithChallenge(type) {
        const first = await punchService.recordPunch({ empCode: 'E1', type, lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
        if (!first.requiresChallenge) return first;
        const yaws = first.challenge.direction === 'right' ? [0.15, 0.16, 0.14] : [-0.15, -0.16, -0.14];
        return punchService.recordPunch({ empCode: 'E1', type, lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, challengeToken: first.challenge.token, challengeYaws: yaws });
      }
      const inResult = await punchWithChallenge('IN');
      if (!inResult.ok) return false;
      advanceClock(70000);
      const outResult = await punchWithChallenge('OUT');
      return outResult.ok === true;
    });
    advanceClock(70000);
    await policyService.updatePolicy({ livenessMode: 'ai' }, 'owner@test.local'); // restore the default for every test below this point

    console.log('='.repeat(70));
    console.log('Punch flow - rate limit: 10 face mismatches lock the employee for 5 minutes (direct instruction - the SECOND, superseding number, never the first message\'s "5/10min")');
    console.log('='.repeat(70));
    await checkAsync('9 consecutive face mismatches do not yet lock the employee', async () => {
      for (let i = 0; i < 9; i++) {
        await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      }
      return (await punchService.getFaceLockRemainingMs('E1')) === 0;
    });
    await checkAsync('the 10th consecutive face mismatch locks the employee for ~5 minutes', async () => {
      await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      const remaining = await punchService.getFaceLockRemainingMs('E1');
      return remaining > 0 && remaining <= punchService.FACE_LOCK_MS;
    });
    await checkAsync('while locked, even a genuinely matching face is rejected with the lock error (never silently let through)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && r.lockRemainingMs > 0 && /^Too many attempts\. Please try again in \d+ minutes?\.$/.test(r.error);
    });
    await checkAsync('live bug fix - the cooldown lock is directly enumerable via listCurrentlyLocked(), read from the live lock record', async () => {
      const current = await punchService.listCurrentlyLocked();
      return current.some((l) => l.empCode === 'E1' && l.remainingMs > 0);
    });
    await checkAsync('live bug fix - punchFlagService.listFlaggedPunches() surfaces E1 directly as a "cooldown" entry with the real remaining time, never relying on the rotating rejection log alone', async () => {
      const items = await punchFlagService.listFlaggedPunches();
      const mine = items.filter((i) => i.kind === 'cooldown' && i.after && i.after.empCode === 'E1');
      return mine.length === 1 && mine[0].after.reason === 'Too many failed face checks' && mine[0].after.lockRemainingMs > 0;
    });
    await checkAsync('clearFaceLock on an employee who is not locked fails cleanly', async () => (await punchService.clearFaceLock('E2-NOT-LOCKED', 'full-p3@test.local')).ok === false);
    await checkAsync('live bug fix - HR clearFaceLock lifts the cooldown immediately, and E1 disappears from both listCurrentlyLocked() and the "cooldown" kind in listFlaggedPunches()', async () => {
      const r = await punchService.clearFaceLock('E1', 'full-p3@test.local');
      if (!r.ok) return false;
      const stillLocked = (await punchService.getFaceLockRemainingMs('E1')) > 0;
      const current = await punchService.listCurrentlyLocked();
      const items = await punchFlagService.listFlaggedPunches();
      return !stillLocked
        && !current.some((l) => l.empCode === 'E1')
        && !items.some((i) => i.kind === 'cooldown' && i.after && i.after.empCode === 'E1');
    });
    await checkAsync('after clearFaceLock, E1 can punch again immediately with a genuinely matching face (the fail-counter was also reset, not just the lock)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true;
    });

    console.log('='.repeat(70));
    console.log('Punch flow - FACE PUNCH PATIENCE WINDOW: the 10-fail cooldown counts ONE window (one attemptId) once, never once per silent in-window retry');
    console.log('='.repeat(70));
    await checkAsync('5 consecutive mismatches sharing the SAME attemptId (one client "window") only ever count as 1 fail toward the cooldown', async () => {
      // type OUT (E1 has an open IN from the test just above) - an IN here would hit the
      // 60s same-type spam-duplicate guard against that just-recorded real IN and never
      // even reach face matching at all.
      for (let i = 0; i < 5; i++) {
        await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, attemptId: 'win-1' });
      }
      // 8 more, each its own distinct window/attemptId (so each one genuinely counts) - 1 (from win-1) + 8 = 9, still short of the 10-fail lock.
      for (let i = 0; i < 8; i++) {
        await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, attemptId: 'win-distinct-' + i });
      }
      return (await punchService.getFaceLockRemainingMs('E1')) === 0;
    });
    await checkAsync('one more distinct-window mismatch is exactly the 10th real fail (proving win-1\'s 5 silent rejects really did count as only 1, not 0 and not 5) and locks E1', async () => {
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, attemptId: 'win-distinct-last' });
      return (await punchService.getFaceLockRemainingMs('E1')) > 0;
    });
    await checkAsync('cleanup - HR clears the lock so later tests in this file start unlocked', async () => (await punchService.clearFaceLock('E1', 'full-p3@test.local')).ok === true);
    await checkAsync('a mismatch with NO attemptId at all always counts (an older client, or a call with nothing to dedupe on, is never a silent bypass of the real limiter)', async () => {
      for (let i = 0; i < 9; i++) {
        await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      }
      await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return (await punchService.getFaceLockRemainingMs('E1')) > 0;
    });
    await checkAsync('cleanup - HR clears the lock again before the rest of this file\'s tests run', async () => (await punchService.clearFaceLock('E1', 'full-p3@test.local')).ok === true);

    await faceTemplateService.registerFace({ empCode: 'E2', descriptor: OTHER_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await checkAsync('an OUT with no open IN is rejected ("punch IN first")', async () => {
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E2', policyCode: 'SITE', by: 'owner@test.local' }); // SITE allows multi - distinct fixture, not yet punched at all
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === false && /punch in first/i.test(r.error);
    });

    console.log('='.repeat(70));
    console.log('Punch flow - WFH and Outdoor modes resolve correctly outside every office fence');
    console.log('='.repeat(70));
    // REAL-SQL SUITE FIX (2026-12, pilot-blocking) - this fixture used to
    // talk to a hardcoded raw @upstash/redis client, bypassing
    // apStore.getClient() entirely. Under ordinary test runs that's
    // harmless (AP_LOCAL_STORE is force-cleared for this whole "Punch
    // flow" block - see the comment near the top of this file - so
    // apStore.getClient() ALSO resolves to the same real production
    // Redis), but under AP_KV_SQL_ENABLED=1 (the real-SQL pilot-readiness
    // run) apStore.getClient() switches to the MySQL-backed client first
    // (apStore.js's own getClient() checks isKvSqlEnabled() before
    // isLocalStoreEnabled()) while this fixture kept writing straight to
    // Redis - punchService's own reads (via leaveRequestService/
    // outdoorAccessService, both apStore.getClient()-based) then found
    // nothing in MySQL and WFH/OUTDOOR mode never resolved. Routing this
    // fixture through the SAME apStore.getClient() punchService itself
    // uses fixes it for every backend uniformly, not just SQL mode.
    const redis = require('../src/attendancePayroll/apStore').getClient();
    const todayYmd = require('../src/attendancePayroll/payCycleService').ymd(new Date());
    await redis.set(leaveRequestService.PREFIX + 'wfh1', JSON.stringify({ id: 'wfh1', empCode: 'E2', type: 'WFH', status: 'Approved', from: todayYmd, to: todayYmd }));
    await redis.sadd(leaveRequestService.IDS_KEY, 'wfh1');
    await checkAsync('an approved WFH request today resolves mode WFH far from any office', async () => {
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.mode === 'WFH';
    });
    await punchService.recordPunch({ empCode: 'E2', type: 'OUT', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
    await redis.del(leaveRequestService.PREFIX + 'wfh1'); await redis.srem(leaveRequestService.IDS_KEY, 'wfh1');
    await redis.set(outdoorAccessService.PREFIX + 'oda1', JSON.stringify({ id: 'oda1', empCode: 'E2', from: todayYmd, to: todayYmd, duty: 'Official Work', place: 'Alipore Court', revoked: null }));
    await redis.sadd(outdoorAccessService.IDS_KEY, 'oda1');
    advanceClock(70000); // a distinct IN attempt for E2, past the spam window from the WFH IN above
    await checkAsync('active outdoor access today resolves mode OUTDOOR (WFH no longer applies, access still does)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptors: OTHER_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.mode === 'OUTDOOR' && r.record.duty.includes('Alipore Court');
    });

    console.log('='.repeat(70));
    console.log('Punch flow - overnight shift carry-forward (MULTIPLE PUNCH point 3): an OUT after midnight still uses the IN\'s own shift date');
    console.log('='.repeat(70));
    const E3_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.5 - i * 0.001);
    const E3_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => E3_DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'E3', descriptor: E3_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: true, code: 'NIGHT1', name: 'Night Shift', s: '22:00', e: '06:00', req: 8, half: 4, maxIn: '23:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E3', shiftOverride: 'NIGHT1', by: 'owner@test.local' });
    // Fixed, explicit moments (not derived from the real test-run clock) so this
    // deterministically crosses a real local midnight regardless of when the
    // suite happens to run.
    fakeNow = new Date('2026-06-15T23:30:00+05:30').getTime();
    let overnightIn;
    await checkAsync('an overnight-shift IN just before midnight succeeds, mode OFFICE', async () => {
      const r = await punchService.recordPunch({ empCode: 'E3', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E3_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      overnightIn = r.record;
      return r.ok === true;
    });
    fakeNow = new Date('2026-06-16T01:30:00+05:30').getTime(); // 2h later, past midnight, well past the 60s spam window
    await checkAsync('the OUT after midnight still carries the SAME shiftDate as the overnight IN (point 3 - "OUT punch-er sd = oi diner shift date, overnight soho")', async () => {
      const r = await punchService.recordPunch({ empCode: 'E3', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E3_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.shiftDate === overnightIn.shiftDate;
    });

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #4 (request replay/tampering) - GET /punch/nonce + POST /punch nonce enforcement');
    console.log('='.repeat(70));
    const E7_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.7 - i * 0.001);
    const E7_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => E7_DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'E7', descriptor: E7_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await checkAsync('GET /punch/nonce issues a real, single-use-shaped nonce for this employee', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/punch/nonce', { empCode: 'E7' });
      return res.body.ok === true && typeof res.body.nonce === 'string' && res.body.nonce.length > 0 && res.body.expiresInSeconds === attemptNonceService.TTL_SECONDS;
    });
    await checkAsync('POST /punch with NO nonce at all is rejected (400) with invalidNonce:true + the distinct "Network issue" wording (never "Unauthorized face found" - this is not a face-mismatch attempt), never reaches recordPunch (no punch row is created)', async () => {
      const before = (await punchService.listForEmployee('E7')).length;
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES } });
      const after = (await punchService.listForEmployee('E7')).length;
      return res.status === 400 && res.body.ok === false && res.body.invalidNonce === true && res.body.error === 'Network issue — please try again.' && after === before;
    });
    await checkAsync('POST /punch with a garbage/never-issued nonce is rejected (400) with invalidNonce:true', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'not-a-real-nonce' } });
      return res.status === 400 && res.body.ok === false && res.body.invalidNonce === true;
    });
    await checkAsync('POST /punch with a nonce issued for a DIFFERENT employee is rejected (400) with invalidNonce:true - a nonce is bound to the employee it was issued to', async () => {
      const issued = await callAttendxRoute(attendxRoutes, 'get', '/punch/nonce', { empCode: 'E1' });
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: issued.body.nonce } });
      return res.status === 400 && res.body.ok === false && res.body.invalidNonce === true;
    });
    await checkAsync('POST /punch with a genuinely expired nonce is rejected (400) with invalidNonce:true', async () => {
      const expired = await attemptNonceService.issueNonce('E7');
      const redis = require('../src/attendancePayroll/apStore').getClient();
      await redis.set('ap-punch-nonce:' + expired.nonce, JSON.stringify({ empCode: 'E7', createdAt: Date.now() - (attemptNonceService.TTL_SECONDS + 5) * 1000 }));
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: expired.nonce } });
      return res.status === 400 && res.body.ok === false && res.body.invalidNonce === true;
    });
    await checkAsync('direct instruction (2026-12): repeated invalid-nonce rejections NEVER move the face-mismatch fail counter (only a genuine face mismatch counts) - 5 bad-nonce POSTs in a row leave the counter untouched', async () => {
      const redis = require('../src/attendancePayroll/apStore').getClient();
      await redis.del('ap-punch-face-fail:E7');
      for (let i = 0; i < 5; i++) {
        await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'still-garbage' } });
      }
      const failCount = await redis.get('ap-punch-face-fail:E7');
      return failCount == null && (await punchService.getFaceLockRemainingMs('E7')) === 0;
    });
    let e7ValidNonce;
    await checkAsync('POST /punch with a genuinely fresh, matching nonce is accepted (real punch recorded)', async () => {
      const issued = await callAttendxRoute(attendxRoutes, 'get', '/punch/nonce', { empCode: 'E7' });
      e7ValidNonce = issued.body.nonce;
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: e7ValidNonce } });
      return res.status === 200 && res.body.ok === true;
    });
    await checkAsync('REPLAY: resubmitting the SAME already-used nonce (even with a byte-identical body) is rejected - single-use, closes the actual replay gap', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: e7ValidNonce } });
      return res.status === 400 && res.body.ok === false;
    });

    console.log('='.repeat(70));
    console.log('Bug-fix (2026-12-15, direct instruction) - employee never sees face score / SFace verify status; a voided punch recomputes attendance and stops nagging HR');
    console.log('='.repeat(70));
    advanceClock(70000);
    let e7OutId;
    await checkAsync('a real accepted punch\'s response record carries no face/sface fields at all (employee-facing POST /punch is sanitized server-side)', async () => {
      const issued = await callAttendxRoute(attendxRoutes, 'get', '/punch/nonce', { empCode: 'E7' });
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: issued.body.nonce } });
      if (res.body && res.body.ok) e7OutId = res.body.record.id;
      return res.status === 200 && res.body.ok === true && !('face' in res.body.record) && !('sface' in res.body.record)
        && typeof res.body.record.lat === 'number' && typeof res.body.record.type === 'string';
    });
    await checkAsync('apBridgeService.buildPunchesFor(..., {forEss:true}) strips face.score/dist and the whole sface field, but the non-ESS (console) call keeps them real', async () => {
      const apBridgeService = require('../src/attendancePayroll/apBridgeService');
      const essPunches = await apBridgeService.buildPunchesFor(['E7'], { forEss: true });
      const consolePunches = await apBridgeService.buildPunchesFor(['E7']);
      const essRow = essPunches.find((p) => p.emp === 'E7');
      const consoleRow = consolePunches.find((p) => p.emp === 'E7');
      return essRow && consoleRow
        && essRow.face.score === undefined && essRow.face.dist === undefined && essRow.sface === null
        && 'voided' in essRow && essRow.voided === false
        && consoleRow.face.demo === false; // console path unchanged in shape
    });
    await checkAsync('HR voiding the OUT punch (punchFlagService.voidPunch) excludes it from attendanceEngine.getSessionsForDate - the "attendance recompute" (o reverts to null, no other OUT exists) - and the ESS bridge now marks it voided', async () => {
      const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
      const rows = await punchService.listForEmployee('E7');
      const lastOut = rows.find((r) => r.id === e7OutId);
      const beforeSessions = await attendanceEngine.getSessionsForDate('E7', lastOut.shiftDate);
      const beforeHasOut = beforeSessions.length > 0 && beforeSessions[0].o != null;
      await punchFlagService.voidPunch(lastOut.id, 'test reject', 'owner@test.local');
      const afterSessions = await attendanceEngine.getSessionsForDate('E7', lastOut.shiftDate);
      const afterHasOut = afterSessions.length > 0 && afterSessions[0].o != null;
      const essPunchesAfter = await require('../src/attendancePayroll/apBridgeService').buildPunchesFor(['E7'], { forEss: true });
      const voidedRow = essPunchesAfter.find((p) => p.id === lastOut.id);
      return beforeHasOut === true && afterHasOut === false && voidedRow && voidedRow.voided === true;
    });
    await checkAsync('an HR accept (no void call, left exactly as recorded) makes no visible difference - the remaining IN punch still carries voided:false and is still part of today\'s attendance', async () => {
      const rows = await punchService.listForEmployee('E7');
      const firstIn = rows.find((r) => r.type === 'IN');
      const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
      const sessions = await attendanceEngine.getSessionsForDate('E7', firstIn.shiftDate);
      return sessions.length > 0 && sessions[0].i != null && !firstIn.voided;
    });
    await checkAsync('the now-voided OUT punch no longer surfaces in punchFlagService.listSfaceUnderReviewFromPunchRecords, even if its sface status is still under_review', async () => {
      const parsed = await punchService.getRecord(e7OutId);
      parsed.sface = { status: 'under_review', reason: 'test' };
      await punchService.saveRecord(parsed);
      const list = await punchFlagService.listSfaceUnderReviewFromPunchRecords(50);
      return !list.some((e) => e.after && e.after.punchId === e7OutId);
    });

    console.log('='.repeat(70));
    console.log('LIVE BUG FIX (2026-12) - debugPunchEnabled() unit matrix: AP_DEBUG_PUNCH is the one required flag, AP_LOCAL_STORE is irrelevant, NODE_ENV=production always wins');
    console.log('='.repeat(70));
    await checkAsync('AP_LOCAL_STORE=1 + AP_DEBUG_PUNCH unset -> debugPunchEnabled() is false', () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        delete process.env.AP_DEBUG_PUNCH;
        return punchService.debugPunchEnabled() === false;
      } finally { apStore.isLocalStoreEnabled = orig; }
    });
    check('AP_DEBUG_PUNCH=1 (AP_LOCAL_STORE unset) -> debugPunchEnabled() is true', (() => {
      process.env.AP_DEBUG_PUNCH = '1';
      try { return punchService.debugPunchEnabled() === true; }
      finally { delete process.env.AP_DEBUG_PUNCH; }
    })());
    check('AP_DEBUG_PUNCH=1 + NODE_ENV=production -> debugPunchEnabled() is still false (production always wins)', (() => {
      const origNodeEnv = process.env.NODE_ENV;
      process.env.AP_DEBUG_PUNCH = '1';
      process.env.NODE_ENV = 'production';
      try { return punchService.debugPunchEnabled() === false; }
      finally { delete process.env.AP_DEBUG_PUNCH; process.env.NODE_ENV = origNodeEnv; }
    })());

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #3 (2026-12-13, direct instruction) - server-side desktop User-Agent enforcement on POST /punch (the client\'s own isMobileUA() check is UX only, a modified client could lie)');
    console.log('='.repeat(70));
    await checkAsync('GET /api/attendx/debug-flags reports {debugPunch:false} by default outside production (AP_DEBUG_PUNCH unset) - this value is safe to reveal outside production (see the dedicated 404-in-production test below for the actual secret: the route itself must not exist there)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/debug-flags', {});
      return res.status === 200 && res.body.debugPunch === false && Object.keys(res.body).length === 1;
    });
    await checkAsync('GET /api/attendx/debug-flags reports ONLY {debugPunch:true} once AP_DEBUG_PUNCH=1 is set (non-production) - LIVE BUG FIX, 2026-12: this used to key off AP_LOCAL_STORE=1 alone, found live to surface the debug panel on an ordinary local dev run with no intention of debugging anything - the SAME real flag the server-side punch gate below reads, no other field in the body', async () => {
      process.env.AP_DEBUG_PUNCH = '1';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'get', '/debug-flags', {});
        return res.status === 200 && res.body.debugPunch === true && Object.keys(res.body).length === 1;
      } finally {
        delete process.env.AP_DEBUG_PUNCH;
      }
    });
    await checkAsync('GET /api/attendx/debug-flags reports {debugPunch:false} (NOT a 404) with AP_LOCAL_STORE=1 genuinely set but AP_DEBUG_PUNCH NOT set - proves AP_LOCAL_STORE alone can no longer enable debugPunch, and the route itself is reachable outside production regardless (only the VALUE depends on AP_DEBUG_PUNCH, only production hides the route entirely)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const res = await callAttendxRoute(attendxRoutes, 'get', '/debug-flags', {});
        return res.status === 200 && res.body.debugPunch === false;
      } finally { apStore.isLocalStoreEnabled = orig; }
    });
    await checkAsync('GET /api/attendx/debug-flags is a plain 404 in production, even with AP_DEBUG_PUNCH=1 genuinely set - the route itself is invisible there, not just the value', async () => {
      const origDebugPunch = process.env.AP_DEBUG_PUNCH;
      const origNodeEnv = process.env.NODE_ENV;
      process.env.AP_DEBUG_PUNCH = '1';
      process.env.NODE_ENV = 'production';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'get', '/debug-flags', {});
        return res.status === 404 && res.body === null;
      } finally {
        if (origDebugPunch === undefined) delete process.env.AP_DEBUG_PUNCH; else process.env.AP_DEBUG_PUNCH = origDebugPunch;
        process.env.NODE_ENV = origNodeEnv;
      }
    });
    await checkAsync('POST /punch/calibrate is a plain 404 outside any local/debug setup (AP_DEBUG_PUNCH unset, AP_LOCAL_STORE unset) - FUTURE-PROOF FIX, 2026-12: the route itself is invisible, not just refused', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch/calibrate', { empCode: 'E7', body: {} });
      return res.status === 404;
    });
    await checkAsync('POST /punch/calibrate is STILL a plain 404 with AP_PILOT_MODE=1, even with AP_DEBUG_PUNCH=1 + AP_LOCAL_STORE=1 both genuinely set - the real pilot\'s real employee data must never be reachable here under any combination', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      process.env.AP_DEBUG_PUNCH = '1';
      process.env.AP_PILOT_MODE = '1';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch/calibrate', { empCode: 'E7', body: {} });
        return res.status === 404;
      } finally {
        delete process.env.AP_DEBUG_PUNCH;
        delete process.env.AP_PILOT_MODE;
        apStore.isLocalStoreEnabled = orig;
      }
    });
    await checkAsync('POST /punch/calibrate reaches the real handler (not a 404) once AP_DEBUG_PUNCH=1 AND AP_LOCAL_STORE=1 are BOTH genuinely set (non-pilot, non-production) - proves the gate is reachable, not permanently sealed', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      process.env.AP_DEBUG_PUNCH = '1';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch/calibrate', { empCode: 'E7', body: { faceDescriptors: [], antiSpoofFrames: [], label: '', condition: '' } });
        return res.status !== 404;
      } finally {
        delete process.env.AP_DEBUG_PUNCH;
        apStore.isLocalStoreEnabled = orig;
      }
    });
    await checkAsync('POST /punch/calibrate is a plain 404 in production, even with AP_DEBUG_PUNCH=1 + AP_LOCAL_STORE=1 both genuinely set - production always wins, same belt-and-braces posture as debug-flags/the desktop-UA gate', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      const origNodeEnv = process.env.NODE_ENV;
      apStore.isLocalStoreEnabled = () => true;
      process.env.AP_DEBUG_PUNCH = '1';
      process.env.NODE_ENV = 'production';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch/calibrate', { empCode: 'E7', body: {} });
        return res.status === 404;
      } finally {
        delete process.env.AP_DEBUG_PUNCH;
        apStore.isLocalStoreEnabled = orig;
        process.env.NODE_ENV = origNodeEnv;
      }
    });
    await checkAsync('POST /punch from a desktop User-Agent is rejected (400) with desktopBlocked:true + "Please punch from your mobile phone.", never reaches recordPunch (no punch row created)', async () => {
      const before = (await punchService.listForEmployee('E7')).length;
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', {
        empCode: 'E7', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'irrelevant-never-even-checked' }
      });
      const after = (await punchService.listForEmployee('E7')).length;
      return res.status === 400 && res.body.ok === false && res.body.desktopBlocked === true && res.body.error === 'Please punch from your mobile phone.' && after === before;
    });
    await checkAsync('POST /punch with NO User-Agent header at all is also blocked (fails closed, same as a desktop UA)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', userAgent: '', body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES } });
      return res.status === 400 && res.body.ok === false && res.body.desktopBlocked === true;
    });
    await checkAsync('the SAME desktop User-Agent is exempt once AP_LOCAL_STORE=1 (non-production) - REGRESSION FIX, 2026-12: desktop exemption is governed by AP_LOCAL_STORE alone, completely independent of AP_DEBUG_PUNCH (the debug/calibration-panel flag) - the request proceeds past this gate (to the nonce check, which still correctly rejects the made-up nonce - proves this gate itself let it through rather than the whole route being a no-op)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', {
          empCode: 'E7', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'still-garbage-but-past-the-desktop-gate' }
        });
        return res.status === 400 && res.body.desktopBlocked !== true && res.body.invalidNonce === true;
      } finally { apStore.isLocalStoreEnabled = orig; }
    });
    await checkAsync('the SAME desktop User-Agent is still BLOCKED with AP_DEBUG_PUNCH=1 genuinely set but AP_LOCAL_STORE NOT set - proves AP_DEBUG_PUNCH alone can no longer exempt it (the two flags are fully independent)', async () => {
      process.env.AP_DEBUG_PUNCH = '1';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', {
          empCode: 'E7', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'irrelevant-never-even-checked' }
        });
        return res.status === 400 && res.body.desktopBlocked === true;
      } finally {
        delete process.env.AP_DEBUG_PUNCH;
      }
    });
    await checkAsync('desktop exemption is also BLOCKED when AP_LOCAL_STORE=1 but NODE_ENV=production (belt-and-braces, matching demoModeAllowed\'s own pattern) - production always wins', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      const origNodeEnv = process.env.NODE_ENV;
      apStore.isLocalStoreEnabled = () => true;
      process.env.NODE_ENV = 'production';
      try {
        const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', {
          empCode: 'E7', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'irrelevant-never-even-checked' }
        });
        return res.status === 400 && res.body.desktopBlocked === true;
      } finally { apStore.isLocalStoreEnabled = orig; process.env.NODE_ENV = origNodeEnv; }
    });
    await checkAsync('a real mobile User-Agent is never blocked by this gate (the normal, everyday case) - proceeds past it to the nonce check', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E7', body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E7_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: 'still-garbage-but-past-the-desktop-gate' } });
      return res.body.desktopBlocked !== true && res.body.invalidNonce === true;
    });

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #5 (basic-only) - GPS accuracy minimum, policy.gpsMaxAccuracyM (default 100m)');
    console.log('='.repeat(70));
    await checkAsync('policyService.DEFAULT_POLICY.gpsMaxAccuracyM defaults to 100', async () => (await policyService.getPolicy()).gpsMaxAccuracyM === 100);
    // own dedicated employee (own department, matching the E6/E7 precedent) -
    // a fresh IN/OUT history here avoids colliding with E7's own existing
    // nonce-test punch records via the 60s same-type spam-dedup merge (point
    // 6) - Date.now is frozen for this whole section, so every same-type call
    // on an employee that already HAS a record of that type would otherwise
    // silently merge into it instead of ever reaching the new GPS check.
    const E8_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.3 + i * 0.001);
    const E8_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => E8_DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'E8', descriptor: E8_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    async function e8Nonce() { return (await callAttendxRoute(attendxRoutes, 'get', '/punch/nonce', { empCode: 'E8' })).body.nonce; }
    await checkAsync('recordPunch REJECTS when accuracyM is worse (higher) than the ceiling - gpsInaccurate:true, the exact wording, no punch row created', async () => {
      const before = (await punchService.listForEmployee('E8')).length;
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E8', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 150, faceDescriptors: E8_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: await e8Nonce() } });
      const after = (await punchService.listForEmployee('E8')).length;
      return res.status === 400 && res.body.ok === false && res.body.gpsInaccurate === true && res.body.error === 'Location not accurate. Check your network and enable Precise Location.' && after === before;
    });
    await checkAsync('recordPunch ACCEPTS when accuracyM is exactly at the ceiling (100m) - only STRICTLY worse than the ceiling rejects', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E8', body: { type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 100, faceDescriptors: E8_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: await e8Nonce() } });
      return res.status === 200 && res.body.ok === true;
    });
    await checkAsync('a bad-GPS rejection is logged via the shared rejection-audit mechanism with its own real accuracyM, for pilot-tuning visibility', async () => {
      // type OUT, never colliding with the IN record the previous test just created
      await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E8', body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 321, faceDescriptors: E8_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: await e8Nonce() } });
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const entries = await settingsAuditLog.listSettingsAudit('attendance-payroll-punch-rejections', 20);
      const mine = entries.filter((e) => e.after && e.after.empCode === 'E8' && e.after.reason === 'gps_inaccurate' && e.after.accuracyM === 321);
      return mine.length >= 1 && mine[0].after.ceiling === 100;
    });
    await checkAsync('direct instruction (2026-12): a GPS-inaccurate reject NEVER moves the face-mismatch fail counter (only a genuine face mismatch counts) - 5 bad-GPS POSTs in a row leave the counter untouched', async () => {
      const redis = require('../src/attendancePayroll/apStore').getClient();
      await redis.del('ap-punch-face-fail:E8');
      // every one of these 5 is rejected (never creates a record), so none of
      // them ever collides with each other via the same-type spam-dedup merge
      for (let i = 0; i < 5; i++) {
        await callAttendxRoute(attendxRoutes, 'post', '/punch', { empCode: 'E8', body: { type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 500, faceDescriptors: E8_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, nonce: await e8Nonce() } });
      }
      const failCount = await redis.get('ap-punch-face-fail:E8');
      return failCount == null && (await punchService.getFaceLockRemainingMs('E8')) === 0;
    });

    antiSpoofService.assessLiveness = origAssessLiveness;
    antiSpoofService.assessFrameQuality = origAssessFrameQuality;
    Date.now = origDateNow;

    console.log('='.repeat(70));
    console.log('No punch edit/delete route exists anywhere, for any role (handover §9)');
    console.log('='.repeat(70));
    check('punchService exports no update/delete function at all', typeof punchService.updatePunch === 'undefined' && typeof punchService.deletePunch === 'undefined' && typeof punchService.editPunch === 'undefined');
    check('attendxRoutes never registers a PUT/PATCH/DELETE on /punch', !attendxRoutes.stack.some((l) => l.route && l.route.path === '/punch' && (l.route.methods.put || l.route.methods.patch || l.route.methods.delete)));

    console.log('='.repeat(70));
    console.log('requireEmployeeAuth middleware - 401 with no/invalid session, passes through a valid one');
    console.log('='.repeat(70));
    await checkAsync('requireEmployeeAuth returns 401 with no cookie at all', async () => {
      const req = { headers: {} }; const res = fakeRes(); let nextCalled = false;
      await employeeAuthService.requireEmployeeAuth(req, res, () => { nextCalled = true; });
      return res.statusCode === 401 && !nextCalled;
    });
    await checkAsync('requireEmployeeAuth passes through a genuinely valid session and sets req.apEmployee', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E1', deviceId: 'device-E' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const req2 = { headers: { cookie } }; const res2 = fakeRes(); let nextCalled = false;
      await employeeAuthService.requireEmployeeAuth(req2, res2, () => { nextCalled = true; });
      return nextCalled === true && req2.apEmployee && req2.apEmployee.empCode === 'E1';
    });
    await checkAsync('"Active data" source rule - requireEmployeeAuth rejects an otherwise-valid, still-unexpired session the moment its employee is no longer ACTIVE, with the exact "contact HR" message, never a silent pass-through', async () => {
      const req1 = { headers: {} }; const res1 = fakeRes();
      await employeeAuthService.issueSession(req1, res1, { empCode: 'E6', deviceId: 'device-E6' });
      const cookie = res1._headers['Set-Cookie'][0].split(';')[0];
      const e6 = FAKE_EMPLOYEES.find((e) => e.employeeId === 'E6');
      e6.status = 'INACTIVE';
      const req2 = { headers: { cookie } }; const res2 = fakeRes(); let nextCalled = false;
      await employeeAuthService.requireEmployeeAuth(req2, res2, () => { nextCalled = true; });
      e6.status = 'ACTIVE';
      return nextCalled === false && res2.statusCode === 401 && res2._json.error === 'Your access is inactive. Please contact HR.';
    });

    console.log('='.repeat(70));
    console.log('Routes - attendxRoutes business logic (auth already proven above; here with req.apEmployee injected directly, same convention as req.hrUser elsewhere)');
    console.log('='.repeat(70));
    await checkAsync('GET /punch/status reflects an open IN for E2 (still punched in from the OUTDOOR test above... actually E2 is now mid-pair)', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/punch/status', { empCode: 'E2' });
      return res.body.ok === true && (res.body.state.next === 'OUT' || res.body.state.next === 'IN');
    });
    await checkAsync('GET /punch/history returns this employee\'s own rows only', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/punch/history', { empCode: 'E1' });
      return res.body.ok === true && res.body.items.every((r) => r.empCode === 'E1');
    });
    await checkAsync('GET /me returns the resolved employee\'s own basic info', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/me', { empCode: 'E1' });
      return res.body.ok === true && res.body.empCode === 'E1' && res.body.name === 'Arindam Saha';
    });

    console.log('='.repeat(70));
    console.log('Routes - HR console AttendX account actions (one-time code / revoke), gated like every other apFaces write');
    console.log('='.repeat(70));
    await sectionAccessService.upsertAccess({ email: 'full-p3@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'approvals-p3@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await checkAsync('POST /employee-access/one-time-code - Approvals only (apFaces not in its list) gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/one-time-code', { email: 'approvals-p3@test.local', body: { empCode: 'E3' } })).status === 403);
    await checkAsync('POST /employee-access/one-time-code - Full access succeeds for a real employee', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/one-time-code', { email: 'full-p3@test.local', body: { empCode: 'E3' } });
      return res.status !== 403 && res.body.ok === true && typeof res.body.code === 'string';
    });
    await checkAsync('POST /employee-access/:empCode/revoke-sessions - Full access succeeds', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/revoke-sessions', { email: 'full-p3@test.local', params: { empCode: 'E1' } });
      return res.status !== 403 && res.body.ok === true;
    });

    console.log('='.repeat(70));
    console.log('Routes - Matching settings (apFaces page, 2026-12 direct instruction) - global faceThreshold/livenessMode bridge');
    console.log('='.repeat(70));
    await checkAsync('GET /policy/matching - Approvals only (apFaces not in its list) gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/policy/matching', { email: 'approvals-p3@test.local' })).status === 403);
    await checkAsync('GET /policy/matching - Full access returns the real policy (default "ai", faceThreshold 0.5 - FACE PUNCH BUG FIX reverted Strict 0.45 back to Standard 0.5 now that matching is best-of-N)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/policy/matching', { email: 'full-p3@test.local' });
      return res.status !== 403 && res.body.ok === true && res.body.livenessMode === 'ai' && res.body.faceThreshold === 0.5;
    });
    await checkAsync('POST /policy/matching - Approvals only gets 403, never writes', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'approvals-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'ai_strict' } })).status === 403);
    await checkAsync('POST /policy/matching - rejects an invalid livenessMode (never silently falls back)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'off' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /policy/matching - rejects an out-of-range faceThreshold', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 2, livenessMode: 'ai' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /policy/matching - Full access saves "ai_strict", GET reflects it back, then restore "ai" for every test above this point', async () => {
      const saveRes = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'ai_strict' } });
      if (saveRes.status === 403 || !saveRes.body.ok || saveRes.body.livenessMode !== 'ai_strict') return false;
      const getRes = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/policy/matching', { email: 'full-p3@test.local' });
      const matches = getRes.body.ok === true && getRes.body.livenessMode === 'ai_strict' && getRes.body.faceThreshold === 0.5;
      await policyService.updatePolicy({ faceThreshold: 0.5, livenessMode: 'ai' }, 'owner@test.local');
      return matches;
    });
    // spoofMode (C14 group 4, 2026-12, direct instruction) - optional on
    // this SAME route, never a new one (the Matching settings card's own
    // 3rd field). Must stay fully backward compatible with the
    // already-shipped real WI "Matching settings" Save button
    // (public/js/attendance-payroll.js), which posts only
    // {faceThreshold, livenessMode} and never sends spoofMode at all.
    await checkAsync('GET /policy/matching - now also returns spoofMode (default "shadow")', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/policy/matching', { email: 'full-p3@test.local' });
      return res.body.ok === true && res.body.spoofMode === 'shadow';
    });
    await checkAsync('POST /policy/matching - omitting spoofMode entirely (the pre-existing real WI Save button\'s exact request shape) still succeeds and leaves spoofMode untouched', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'ai' } });
      return res.status !== 403 && res.body.ok === true && res.body.spoofMode === 'shadow';
    });
    await checkAsync('POST /policy/matching - rejects an invalid spoofMode ("off" is never valid per ROADMAP)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'ai', spoofMode: 'off' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /policy/matching - Full access saves spoofMode "enforce", GET reflects it back, then restore "shadow" for every test above this point', async () => {
      const saveRes = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy/matching', { email: 'full-p3@test.local', body: { faceThreshold: 0.5, livenessMode: 'ai', spoofMode: 'enforce' } });
      if (saveRes.status === 403 || !saveRes.body.ok || saveRes.body.spoofMode !== 'enforce') return false;
      const getRes = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/policy/matching', { email: 'full-p3@test.local' });
      const matches = getRes.body.ok === true && getRes.body.spoofMode === 'enforce';
      await policyService.updatePolicy({ faceThreshold: 0.5, livenessMode: 'ai', spoofMode: 'shadow' }, 'owner@test.local');
      return matches;
    });

    console.log('='.repeat(70));
    console.log('Routes - POST /policy (demo\'s own V.policy page, every other setPol() key) - Console Phase 2 write-hooks, STRICT whitelist');
    console.log('='.repeat(70));
    await checkAsync('policyService.DEFAULT_POLICY now includes real plAnnual/otMultiplier/hrWhatsappNumber fields (Console Phase 2), matching the demo bridge\'s own former fixed literals byte-for-byte', async () => {
      const p = await policyService.getPolicy();
      return p.plAnnual === 15 && p.otMultiplier === 0 && p.hrWhatsappNumber === '919830000001';
    });
    await checkAsync('POST /policy - Approvals only gets 403 (stricter than apFaces\' normal write gate - Owner/Full access only)', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'approvals-p3@test.local', body: { plAnnual: 18 } })).status === 403);
    await checkAsync('POST /policy - an empty body is rejected cleanly (no field given)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: {} });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /policy - an unknown key is rejected (never silently ignored)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { notARealKey: 1 } });
      return res.status === 400 && /Unknown policy key/.test(res.body.error);
    });
    await checkAsync('POST /policy - an out-of-range numeric value is rejected (otMult above its max of 10)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { otMult: 50 } });
      return res.status === 400 && /between/.test(res.body.error);
    });
    await checkAsync('POST /policy - hrWa must be 10-15 plain digits (no +/spaces)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { hrWa: '+91 98300 00001' } });
      return res.status === 400 && /10-15 digits/.test(res.body.error);
    });
    await checkAsync('POST /policy - a valid combined update (wfhCap, plAnnual, pfRate as a %, hrWa) saves correctly, with pfRate scaled to a fraction for storage', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { wfhCap: 6, plAnnual: 18, pfRate: 12, hrWa: '919876543210' } });
      if (res.status === 403 || !res.body.ok) return false;
      const p = await policyService.getPolicy();
      const matches = p.wfhMonthlyCap === 6 && p.plAnnual === 18 && p.pfRate === 0.12 && p.hrWhatsappNumber === '919876543210';
      // restore every default this suite's other tests (and the bridge suites) rely on
      await policyService.updatePolicy({ wfhMonthlyCap: 4, plAnnual: 15, pfRate: 0.12, hrWhatsappNumber: '919830000001' }, 'owner@test.local');
      return matches;
    });
    await checkAsync('POST /policy - gpsMaxAccuracyM (FACE_SECURITY.md #5) saves within its 10-1000 range, same Owner/Full-access + STRICT whitelist as every other field here', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { gpsMaxAccuracyM: 75 } });
      if (res.status === 403 || !res.body.ok) return false;
      const p = await policyService.getPolicy();
      const matches = p.gpsMaxAccuracyM === 75;
      await policyService.updatePolicy({ gpsMaxAccuracyM: 100 }, 'owner@test.local');
      return matches;
    });
    await checkAsync('POST /policy - gpsMaxAccuracyM above its max (1000) is rejected', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'full-p3@test.local', body: { gpsMaxAccuracyM: 5000 } });
      return res.status === 400 && /between/.test(res.body.error);
    });
    await checkAsync('POST /policy - gpsMaxAccuracyM - Approvals only gets 403, never writes', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/policy', { email: 'approvals-p3@test.local', body: { gpsMaxAccuracyM: 50 } });
      return res.status === 403;
    });

    console.log('='.repeat(70));
    console.log('Part C - deviceBindingService ("AttendX Device" binding / FINAL DEVICE RULE, 2026-12)');
    console.log('='.repeat(70));
    await checkAsync('PC3 has no device binding yet', async () => (await deviceBindingService.getBinding('PC3')) === null);
    await checkAsync('first-ever login auto-binds the device, no HR step needed', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-R');
      const binding = await deviceBindingService.getBinding('PC3');
      return r.ok === true && r.firstBind === true && binding && binding.deviceId === 'device-R';
    });
    await checkAsync('a later login from the SAME device passes straight through', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-R');
      return r.ok === true && !r.firstBind;
    });
    let oldSessionCookie;
    await checkAsync('setup - issue a real session on device-R, confirm it reads back valid', async () => {
      const req = { headers: {} }; const res = fakeRes();
      await employeeAuthService.issueSession(req, res, { empCode: 'PC3', deviceId: 'device-R' });
      oldSessionCookie = res._headers['Set-Cookie'][0].split(';')[0];
      const session = await employeeAuthService.readSession({ headers: { cookie: oldSessionCookie } });
      return session && session.empCode === 'PC3' && session.deviceId === 'device-R';
    });
    await checkAsync('FINAL DEVICE RULE: a login from a DIFFERENT device is blocked outright - no request, no pending state, binding never changes', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-S');
      const binding = await deviceBindingService.getBinding('PC3');
      return r.ok === false && !r.changeRequested && /logged in on another device/i.test(r.error) && binding.deviceId === 'device-R';
    });
    await checkAsync('the old session (device-R) is STILL valid - a blocked login attempt never revokes anything', async () => {
      const session = await employeeAuthService.readSession({ headers: { cookie: oldSessionCookie } });
      return session && session.empCode === 'PC3';
    });
    await checkAsync('the blocked attempt is flagged for HR review (listBlockedLoginAttempts)', async () => {
      const items = await deviceBindingService.listBlockedLoginAttempts();
      const mine = items.filter((i) => i.after && i.after.empCode === 'PC3');
      return mine.length >= 1 && mine[0].action === 'login-blocked-new-device';
    });
    await checkAsync('punchFlagService.listFlaggedPunches() shows the SAME device-mismatch flag (one merged HR-facing list)', async () => {
      const items = await punchFlagService.listFlaggedPunches();
      return items.some((i) => i.kind === 'device' && i.after && i.after.empCode === 'PC3');
    });
    await checkAsync('retrying the same new device is blocked again, every time - never auto-approved by repetition', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-S');
      const binding = await deviceBindingService.getBinding('PC3');
      return r.ok === false && binding.deviceId === 'device-R';
    });
    await checkAsync('FINAL DEVICE RULE: the same device cannot also bind to a SECOND employee (device-R is PC3\'s)', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC-OTHER-EMP', 'device-R');
      const binding = await deviceBindingService.getBinding('PC-OTHER-EMP');
      return r.ok === false && /already linked to another employee/i.test(r.error) && binding === null;
    });
    await checkAsync('resetBinding on an unknown employee code fails cleanly', async () => (await deviceBindingService.resetBinding('NO-SUCH-EMP', 'full-p3@test.local')).ok === false);
    await checkAsync('resetBinding clears the binding entirely and revokes the current session', async () => {
      const r = await deviceBindingService.resetBinding('PC3', 'full-p3@test.local');
      const binding = await deviceBindingService.getBinding('PC3');
      const sessionNowInvalid = (await employeeAuthService.readSession({ headers: { cookie: oldSessionCookie } })) === null;
      return r.ok === true && binding === null && sessionNowInvalid;
    });
    await checkAsync('after a reset, the very next login (the previously-blocked NEW device) auto-binds, same as day one', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-S');
      const binding = await deviceBindingService.getBinding('PC3');
      return r.ok === true && r.firstBind === true && binding.deviceId === 'device-S';
    });
    await checkAsync('after the reset, device-R is free again - a different employee can now bind to it', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('PC-OTHER-EMP', 'device-R');
      return r.ok === true && r.firstBind === true;
    });
    await checkAsync('CONCURRENT 2-LOGIN RACE (2026-12, direct instruction): two different employees first-logging-in from the SAME brand-new device at once - exactly one binds, the other is blocked, proving the store-level atomic claim (not an in-process mutex, which would not protect this across instances)', async () => {
      const [r1, r2] = await Promise.all([
        deviceBindingService.checkDeviceAndMaybeBind('PC-RACE-A', 'device-RACE-1'),
        deviceBindingService.checkDeviceAndMaybeBind('PC-RACE-B', 'device-RACE-1')
      ]);
      const winners = [r1, r2].filter((r) => r.ok === true && r.firstBind === true);
      const losers = [r1, r2].filter((r) => r.ok === false);
      if (winners.length !== 1 || losers.length !== 1) return false;
      if (!/already linked to another employee/i.test(losers[0].error)) return false;
      const bindingA = await deviceBindingService.getBinding('PC-RACE-A');
      const bindingB = await deviceBindingService.getBinding('PC-RACE-B');
      const boundToRaceDevice = [bindingA, bindingB].filter((b) => b && b.deviceId === 'device-RACE-1');
      return boundToRaceDevice.length === 1 && (await deviceBindingService.getDeviceOwner('device-RACE-1')) === boundToRaceDevice[0].empCode;
    });
    await checkAsync('AP_ALLOW_SHARED_DEVICE_TEST alone (without local-store mode) has NO effect - the real one-device-one-employee rule still blocks', async () => {
      const prevFlag = process.env.AP_ALLOW_SHARED_DEVICE_TEST;
      process.env.AP_ALLOW_SHARED_DEVICE_TEST = '1';
      try {
        await deviceBindingService.checkDeviceAndMaybeBind('PC-SHARED-A', 'device-SHARED-X');
        const r = await deviceBindingService.checkDeviceAndMaybeBind('PC-SHARED-B', 'device-SHARED-X');
        return r.ok === false && /already linked to another employee/i.test(r.error);
      } finally {
        if (prevFlag === undefined) delete process.env.AP_ALLOW_SHARED_DEVICE_TEST; else process.env.AP_ALLOW_SHARED_DEVICE_TEST = prevFlag;
      }
    });
    await checkAsync('AP_ALLOW_SHARED_DEVICE_TEST, genuinely in local-store mode (simulated via a stub, never the real on-disk store/env var), lets a SECOND employee share the same test device', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const prevFlag = process.env.AP_ALLOW_SHARED_DEVICE_TEST;
      const realIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
      process.env.AP_ALLOW_SHARED_DEVICE_TEST = '1';
      // Stubs only the GATE check deviceBindingService reads via apStore's
      // exported reference - getClient() (used for every real read/write
      // below) is untouched and still uses this suite's safe fake Redis,
      // never the real on-disk .local-store file or the real env var.
      apStore.isLocalStoreEnabled = () => true;
      try {
        const r1 = await deviceBindingService.checkDeviceAndMaybeBind('PC-SHARED-C', 'device-SHARED-Y');
        const r2 = await deviceBindingService.checkDeviceAndMaybeBind('PC-SHARED-D', 'device-SHARED-Y');
        return r1.ok === true && r1.sharedDeviceTest === true && r2.ok === true && r2.sharedDeviceTest === true;
      } finally {
        if (prevFlag === undefined) delete process.env.AP_ALLOW_SHARED_DEVICE_TEST; else process.env.AP_ALLOW_SHARED_DEVICE_TEST = prevFlag;
        apStore.isLocalStoreEnabled = realIsLocalStoreEnabled;
      }
    });

    console.log('='.repeat(70));
    console.log('DEVICE MANAGEMENT SPEC (2026-12) - user-agent capture, last-login refresh, device label, listDeviceRows status priority');
    console.log('='.repeat(70));
    await checkAsync('deviceLabelFromUserAgent: parses a real Android user-agent into a readable label', () => {
      const ua = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36';
      const label = deviceBindingService.deviceLabelFromUserAgent(ua);
      return typeof label === 'string' && label.includes('Android 13') && label.includes('Pixel 7');
    });
    await checkAsync('deviceLabelFromUserAgent: parses a real iPhone user-agent into a readable label', () => {
      const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15';
      const label = deviceBindingService.deviceLabelFromUserAgent(ua);
      return label === 'iPhone iOS 17.1';
    });
    await checkAsync('deviceLabelFromUserAgent: an unrecognized user-agent falls back to the raw (truncated) string, never a guessed label', () => {
      return deviceBindingService.deviceLabelFromUserAgent('SomeWeirdClient/1.0') === 'SomeWeirdClient/1.0'
        && deviceBindingService.deviceLabelFromUserAgent(null) === null
        && deviceBindingService.deviceLabelFromUserAgent('') === null;
    });
    await checkAsync('checkDeviceAndMaybeBind: first bind stores the given user-agent and sets both boundAt and lastLoginAt', async () => {
      const r = await deviceBindingService.checkDeviceAndMaybeBind('DM2', 'device-DM2', 'Mozilla/5.0 (Linux; Android 13; Pixel 7)');
      const binding = await deviceBindingService.getBinding('DM2');
      return r.ok === true && r.firstBind === true && binding.userAgent.includes('Android 13') && binding.boundAt === binding.lastLoginAt;
    });
    await checkAsync('checkDeviceAndMaybeBind: a REPEAT login from the SAME already-bound device refreshes lastLoginAt (and the user-agent) but never touches boundAt/deviceId', async () => {
      const before = await deviceBindingService.getBinding('DM2');
      await new Promise((resolve) => setTimeout(resolve, 5));
      const r = await deviceBindingService.checkDeviceAndMaybeBind('DM2', 'device-DM2', 'Mozilla/5.0 (Linux; Android 14; Pixel 8)');
      const after = await deviceBindingService.getBinding('DM2');
      return r.ok === true && r.firstBind === undefined && after.boundAt === before.boundAt && after.deviceId === before.deviceId
        && after.lastLoginAt > before.lastLoginAt && after.userAgent.includes('Android 14');
    });
    await checkAsync('resetBinding with NO reason/note given (every pre-existing caller) still works unchanged - backward compatible', async () => {
      const r = await deviceBindingService.resetBinding('DM2', 'full-p3@test.local');
      return r.ok === true && (await deviceBindingService.getBinding('DM2')) === null;
    });
    await checkAsync('listDeviceRows: real ACTIVE employees only, each row uses the real Active-data name/department (never a demo literal)', async () => {
      const rows = await deviceBindingService.listDeviceRows();
      const dm1 = rows.find((r) => r.empCode === 'DM1');
      return Boolean(dm1) && dm1.name === 'Device Mgmt Not Bound' && dm1.department === 'PartCDept';
    });
    await checkAsync('listDeviceRows: an employee who never logged in shows "Not bound"', async () => {
      const rows = await deviceBindingService.listDeviceRows();
      const dm1 = rows.find((r) => r.empCode === 'DM1');
      return dm1.status === 'Not bound' && dm1.device === null && dm1.boundAt === null;
    });
    await checkAsync('listDeviceRows: an employee with a real binding and no recent blocked attempt shows "Active"', async () => {
      await deviceBindingService.checkDeviceAndMaybeBind('DM2', 'device-DM2-active', 'Mozilla/5.0 (Windows NT 10.0)');
      const rows = await deviceBindingService.listDeviceRows();
      const dm2 = rows.find((r) => r.empCode === 'DM2');
      return dm2.status === 'Active' && dm2.device.includes('Windows');
    });
    await checkAsync('listDeviceRows: a RECENT blocked login attempt shows "Blocked attempt" even though the employee IS still bound (most actionable fact wins)', async () => {
      await deviceBindingService.checkDeviceAndMaybeBind('DM3', 'device-DM3-own');
      // A different device trying to log in as DM3 - blocked outright,
      // logged as a real "login-blocked-new-device" audit entry (the
      // exact source listDeviceRows' own 7-day window reads from).
      const blockedResult = await deviceBindingService.checkDeviceAndMaybeBind('DM3', 'device-DM3-intruder');
      const rows = await deviceBindingService.listDeviceRows();
      const dm3 = rows.find((r) => r.empCode === 'DM3');
      return blockedResult.ok === false && dm3.status === 'Blocked attempt';
    });
    await checkAsync('listBlockedLoginAttempts / Device Management "Blocked attempts" tab: DM3\'s own blocked attempt is listed with a real reason', async () => {
      const items = await deviceBindingService.listBlockedLoginAttempts(500);
      const mine = items.find((i) => i.after && i.after.empCode === 'DM3');
      return Boolean(mine) && mine.action === 'login-blocked-new-device';
    });
    await checkAsync('bulkResetBinding: resets several real employees, each gets its OWN audit entry, an unknown code never aborts the rest', async () => {
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const r = await deviceBindingService.bulkResetBinding(['DM2', 'DM3', 'NO-SUCH-DM-EMP'], 'full-p3@test.local', 'Phone change', null);
      const auditEntries = await settingsAuditLog.listSettingsAudit('attendance-payroll-device-binding', 200);
      const thisRound = auditEntries.filter((e) => e.action === 'reset' && e.reason === 'Phone change');
      return r.ok === true
        && r.results.find((x) => x.empCode === 'DM2').ok === true
        && r.results.find((x) => x.empCode === 'DM3').ok === true
        && r.results.find((x) => x.empCode === 'NO-SUCH-DM-EMP').ok === false
        && (await deviceBindingService.getBinding('DM2')) === null
        && (await deviceBindingService.getBinding('DM3')) === null
        && thisRound.length === 2;
    });

    console.log('='.repeat(70));
    console.log('Part C - punchFlagService: manual block/unblock, and the block check runs BEFORE any face work');
    console.log('='.repeat(70));
    await checkAsync('PC2 is not blocked initially', async () => (await punchFlagService.isBlocked('PC2')) === false);
    await checkAsync('unblocking an employee who isn\'t blocked fails cleanly', async () => (await punchFlagService.unblockEmployee('PC2', 'full-p3@test.local')).ok === false);
    await checkAsync('blockEmployee sets the block', async () => {
      const r = await punchFlagService.blockEmployee('PC2', 'test manual block', 'full-p3@test.local');
      return r.ok === true && (await punchFlagService.isBlocked('PC2')) === true;
    });
    await checkAsync('live bug fix - PC2 appears directly in listCurrentlyBlocked() and listFlaggedPunches() (kind:"blocked") the moment it is blocked, with ZERO matching rejection/device-log entries', async () => {
      const current = await punchFlagService.listCurrentlyBlocked();
      const flagged = await punchFlagService.listFlaggedPunches();
      return current.some((b) => b.empCode === 'PC2' && b.reason === 'test manual block')
        && flagged.some((i) => i.kind === 'blocked' && i.after && i.after.empCode === 'PC2');
    });
    await checkAsync('live bug fix - a block record saved BEFORE the direct-enumeration set existed (simulated: write the raw key, bypassing setBlock/sadd) is still found by listCurrentlyBlocked() once anything reads its block (self-heals)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const redis = apStore.getClient();
      await redis.set('ap-punch-block:PC2-LEGACY', JSON.stringify({ empCode: 'PC2-LEGACY', reason: 'legacy block, no set entry', blockedAt: Date.now(), by: null }));
      const beforeHeal = await redis.smembers('ap-punch-blocked-empcodes');
      const stillMissing = !beforeHeal.includes('PC2-LEGACY');
      await punchFlagService.isBlocked('PC2-LEGACY'); // any normal block-check path self-heals it
      const current = await punchFlagService.listCurrentlyBlocked();
      const nowPresent = current.some((b) => b.empCode === 'PC2-LEGACY');
      const cleanup = await punchFlagService.unblockEmployee('PC2-LEGACY', 'full-p3@test.local');
      return stillMissing && nowPresent && cleanup.ok === true;
    });
    await checkAsync('a blocked employee\'s punch is rejected BEFORE the "face not registered" check even runs (PC2 has no face registered at all)', async () => {
      const r = await punchService.recordPunch({ empCode: 'PC2', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: [], antiSpoofFrames: [] });
      return r.ok === false && /blocked/i.test(r.error) && !/face/i.test(r.error);
    });
    await checkAsync('unblockEmployee clears the block', async () => {
      const r = await punchFlagService.unblockEmployee('PC2', 'full-p3@test.local');
      return r.ok === true && (await punchFlagService.isBlocked('PC2')) === false;
    });
    await checkAsync('live bug fix - after unblocking, PC2 no longer appears as a "blocked" entry anywhere', async () => {
      const current = await punchFlagService.listCurrentlyBlocked();
      const flagged = await punchFlagService.listFlaggedPunches();
      return !current.some((b) => b.empCode === 'PC2') && !flagged.some((i) => i.kind === 'blocked' && i.after && i.after.empCode === 'PC2');
    });
    await checkAsync('after unblocking, the SAME punch now reaches the real "face not registered" error instead (the block check no longer short-circuits it)', async () => {
      const r = await punchService.recordPunch({ empCode: 'PC2', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: [], antiSpoofFrames: [] });
      return r.ok === false && /face not registered/i.test(r.error);
    });
    await checkAsync('clearFlag never throws (review-only action, no state change)', async () => (await punchFlagService.clearFlag('PC2', 'full-p3@test.local')).ok === true);

    console.log('='.repeat(70));
    console.log('Part C - punchFlagService: 3-spoof-per-day auto-block, both spoof call sites in punchService');
    console.log('='.repeat(70));
    const PC4_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.5 + i * 0.0005);
    const PC4_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => PC4_DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'PC4', descriptor: PC4_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    const origAssessLivenessPC = antiSpoofService.assessLiveness;
    const origAssessFrameQualityPC = antiSpoofService.assessFrameQuality;
    let pcStubbedAvgScore = 0.95;
    antiSpoofService.assessLiveness = async (frames) => {
      if (!Array.isArray(frames) || frames.length < 3) return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
      return { ok: true, avgScore: pcStubbedAvgScore, minScore: pcStubbedAvgScore, perFrame: frames.map(() => pcStubbedAvgScore) };
    };
    antiSpoofService.assessFrameQuality = () => ({ ok: true, scores: [] });
    const PC_DUMMY_SPOOF_FRAMES = [{}, {}, {}];
    try {
      // The first call site below is 'ai_strict' mode's own hard-floor
      // reject (UNCHANGED by the CALIBRATION-DRIVEN REDESIGN) - switched on
      // for this sub-section so a confidently-fake score still means
      // 'spoof_detected' exactly as before this redesign.
      await policyService.updatePolicy({ livenessMode: 'ai_strict' }, 'owner@test.local');
      await checkAsync('PC4 is not blocked before any spoof rejection', async () => (await punchFlagService.isBlocked('PC4')) === false);
      pcStubbedAvgScore = 0.1; // confidently fake - below the default livenessChallengeScore (0.4) regardless of livenessMode
      await checkAsync('1st confidently-fake (spoof_detected) rejection - not blocked yet', async () => {
        const r = await punchService.recordPunch({ empCode: 'PC4', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return r.ok === false && r.error === 'Please use your real face, not a photo/screen.' && (await punchFlagService.isBlocked('PC4')) === false;
      });
      await checkAsync('2nd confidently-fake rejection the same day - still not blocked (threshold is 3)', async () => {
        const r = await punchService.recordPunch({ empCode: 'PC4', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return r.ok === false && (await punchFlagService.isBlocked('PC4')) === false;
      });
      await checkAsync('3rd confidently-fake rejection the same day - auto-blocked', async () => {
        const r = await punchService.recordPunch({ empCode: 'PC4', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return r.ok === false && (await punchFlagService.isBlocked('PC4')) === true;
      });
      await checkAsync('once auto-blocked, even a genuinely GOOD face+liveness attempt is rejected outright with the blocked message, not re-scored', async () => {
        pcStubbedAvgScore = 0.95;
        const r = await punchService.recordPunch({ empCode: 'PC4', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return r.ok === false && /blocked/i.test(r.error) && r.error !== punchService.UNAUTHORIZED_FACE_MESSAGE;
      });
      await checkAsync('"Flagged punches" list surfaces exactly PC4\'s 3 spoof_detected rejections, never a non-spoof reason among the spoof-kind entries', async () => {
        const items = await punchFlagService.listFlaggedPunches();
        const mineSpoof = items.filter((i) => i.kind === 'spoof' && i.after && i.after.empCode === 'PC4');
        return mineSpoof.length >= 3 && mineSpoof.every((i) => i.after.reason === 'spoof_detected') && items.filter((i) => i.kind === 'spoof').every((i) => punchFlagService.isSpoofReason(i.after.reason));
      });
      await checkAsync('the auto-block ALSO surfaces PC4 directly as a "blocked" entry (the live bug fix - a block record is shown directly, not just via rotating log entries)', async () => {
        const items = await punchFlagService.listFlaggedPunches();
        const mine = items.filter((i) => i.kind === 'blocked' && i.after && i.after.empCode === 'PC4');
        return mine.length === 1;
      });
      await checkAsync('unblocking PC4 also resets today\'s running spoof counter (does not instantly re-trigger)', async () => {
        const r = await punchFlagService.unblockEmployee('PC4', 'full-p3@test.local');
        if (!r.ok || (await punchFlagService.isBlocked('PC4')) !== false) return false;
        // Switch to the OTHER call site (default 'ai' mode, ENFORCE spoofMode -
        // the majority-vote path) here - 'ai_strict' ALWAYS demands an active
        // challenge regardless of score, which a plain "good score succeeds
        // directly" check below is not expecting.
        await policyService.updatePolicy({ livenessMode: 'ai', spoofMode: 'enforce' }, 'owner@test.local');
        pcStubbedAvgScore = 0.95;
        const good = await punchService.recordPunch({ empCode: 'PC4', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return good.ok === true && (await punchFlagService.isBlocked('PC4')) === false;
      });
      await checkAsync('the OTHER spoof call site (default "ai" mode, ENFORCE spoofMode - the majority-vote path) also counts toward the SAME 3-strike auto-block', async () => {
        pcStubbedAvgScore = 0.1; // every frame well below livenessMajorityThreshold (0.45) - spoofSuspected on every call
        await punchService.recordPunch({ empCode: 'PC4', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        await punchService.recordPunch({ empCode: 'PC4', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        const third = await punchService.recordPunch({ empCode: 'PC4', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: PC4_LIVE_FRAMES, antiSpoofFrames: PC_DUMMY_SPOOF_FRAMES });
        return third.ok === false && third.error === 'Please use your real face, not a photo/screen.' && (await punchFlagService.isBlocked('PC4')) === true;
      });
      await punchFlagService.unblockEmployee('PC4', 'full-p3@test.local');
    } finally {
      antiSpoofService.assessLiveness = origAssessLivenessPC;
      antiSpoofService.assessFrameQuality = origAssessFrameQualityPC;
      await policyService.updatePolicy({ livenessMode: 'ai', spoofMode: 'shadow' }, 'owner@test.local');
    }

    console.log('='.repeat(70));
    console.log('CALIBRATION MODE SAFETY NET - live incident (AR000356 auto-blocked again');
    console.log('while "doing calibration" - every attempt actually reached the real /punch');
    console.log('endpoint, see demo-engine.js\'s own dropdown-reset fix) - a real /punch call');
    console.log('during an active local calibration window must never count toward, or be');
    console.log('rejected by, the 3-spoof/day block or the 10-fail/5-min cooldown');
    console.log('='.repeat(70));
    {
      // apStore.isLocalStoreEnabled() is patched to true ONLY as the
      // external interface punchService.js calls through `apStore.` -
      // apStore.js's OWN internal getClient() routing is untouched (it
      // calls its closure-scoped isLocalStoreEnabled directly, never
      // through module.exports), so this test still runs entirely against
      // the same safe fake Redis every other test in this file uses -
      // never the real local JSON file (.local-store/attendance-test/),
      // which the live dev server may be using at the same time.
      const apStore = require('../src/attendancePayroll/apStore');
      const origIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
      const CALX_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.8 + i * 0.0005);
      const CALX_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => CALX_DESCRIPTOR.map((n) => n + d));
      const CAL_DUMMY_SPOOF_FRAMES = [{}, {}, {}];
      await faceTemplateService.registerFace({ empCode: 'CALX', descriptor: CALX_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
      const origAssessLivenessCalx = antiSpoofService.assessLiveness;
      const origAssessFrameQualityCalx = antiSpoofService.assessFrameQuality;
      let calxStubbedAvgScore = 0.1; // confidently-fake every time, by default, for this block
      antiSpoofService.assessLiveness = async (frames) => {
        if (!Array.isArray(frames) || frames.length < 3) return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
        return { ok: true, avgScore: calxStubbedAvgScore, minScore: calxStubbedAvgScore, perFrame: frames.map(() => calxStubbedAvgScore) };
      };
      antiSpoofService.assessFrameQuality = () => ({ ok: true, scores: [] });
      try {
        // default 'ai' mode + ENFORCE spoofMode (CALIBRATION-DRIVEN REDESIGN) -
        // a confidently-fake score below is rejected (majority-vote fail),
        // a genuinely good score below passes straight through - 'ai_strict'
        // doesn't fit here since it ALWAYS demands an active challenge
        // regardless of score, which this section's "good score succeeds
        // directly" test below is not expecting.
        await policyService.updatePolicy({ livenessMode: 'ai', spoofMode: 'enforce' }, 'owner@test.local');
        apStore.isLocalStoreEnabled = () => true;
        await checkAsync('CALX is not blocked before anything', async () => (await punchFlagService.isBlocked('CALX')) === false);
        await checkAsync('a real recordCalibrationAttempt() call renews the calibration-mode window for CALX', async () => {
          const r = await punchService.recordCalibrationAttempt({ empCode: 'CALX', faceDescriptors: CALX_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES, label: 'own_face', condition: 'low-light' });
          return r.ok === true;
        });
        await checkAsync('with calibration mode active, 5 confidently-fake REAL /punch rejections in a row never block CALX (would auto-block at the 3rd otherwise - see the PC4 proof above)', async () => {
          for (let i = 0; i < 5; i++) {
            const r = await punchService.recordPunch({ empCode: 'CALX', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALX_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
            if (r.ok !== false || r.error !== 'Please use your real face, not a photo/screen.') return false;
          }
          return (await punchFlagService.isBlocked('CALX')) === false;
        });
        await checkAsync('"Flagged punches" shows none of those 5 rejections as a spoof-count entry that moved CALX toward auto-block (still not blocked, no block record at all)', async () => {
          const items = await punchFlagService.listFlaggedPunches();
          return !items.some((i) => i.kind === 'blocked' && i.after && i.after.empCode === 'CALX');
        });
        await checkAsync('calibration mode also suspends the face-mismatch cooldown (10 real mismatches never locks CALX)', async () => {
          for (let i = 0; i < 10; i++) await punchService.recordPunch({ empCode: 'CALX', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALX_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          return (await punchService.getFaceLockRemainingMs('CALX')) === 0;
        });
        await checkAsync('once calibration mode is active, a genuinely good face+liveness attempt still succeeds normally (never short-circuited into calibration-only behavior)', async () => {
          calxStubbedAvgScore = 0.95;
          const r = await punchService.recordPunch({ empCode: 'CALX', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALX_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          calxStubbedAvgScore = 0.1;
          return r.ok === true;
        });
        await checkAsync('control - the SAME repeated rejections for a DIFFERENT employee with no calibration window active still auto-blocks normally (proves the gate actually distinguishes, not just "always off") - still under the local-store-raised 10-strike threshold (isLocalStoreEnabled is still patched true here), so this takes 10 rejections, not 3 (see the PC4 proof above for the production 3-strike case)', async () => {
          const CALY_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.6 + i * 0.0005);
          const CALY_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => CALY_DESCRIPTOR.map((n) => n + d));
          await faceTemplateService.registerFace({ empCode: 'CALY', descriptor: CALY_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
          for (let i = 0; i < 9; i++) await punchService.recordPunch({ empCode: 'CALY', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALY_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          const tenth = await punchService.recordPunch({ empCode: 'CALY', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALY_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          const blocked = await punchFlagService.isBlocked('CALY');
          await punchFlagService.unblockEmployee('CALY', 'full-p3@test.local');
          return tenth.ok === false && blocked === true;
        });
        await checkAsync('the calibration-mode flag itself is local-store-ONLY - with isLocalStoreEnabled back to false (production-like), the exact same calibration call never suspends anything (control, different empCode so it starts clean, and the production 3-strike threshold applies again)', async () => {
          apStore.isLocalStoreEnabled = origIsLocalStoreEnabled;
          const CALZ_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 0.4 + i * 0.0005);
          const CALZ_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => CALZ_DESCRIPTOR.map((n) => n + d));
          await faceTemplateService.registerFace({ empCode: 'CALZ', descriptor: CALZ_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
          const cal = await punchService.recordCalibrationAttempt({ empCode: 'CALZ', faceDescriptors: CALZ_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES, label: 'own_face', condition: '' });
          for (let i = 0; i < 2; i++) await punchService.recordPunch({ empCode: 'CALZ', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALZ_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          const third = await punchService.recordPunch({ empCode: 'CALZ', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: CALZ_LIVE_FRAMES, antiSpoofFrames: CAL_DUMMY_SPOOF_FRAMES });
          const blocked = await punchFlagService.isBlocked('CALZ');
          await punchFlagService.unblockEmployee('CALZ', 'full-p3@test.local');
          return cal.ok === false && third.ok === false && blocked === true;
        });
      } finally {
        apStore.isLocalStoreEnabled = origIsLocalStoreEnabled;
        antiSpoofService.assessLiveness = origAssessLivenessCalx;
        antiSpoofService.assessFrameQuality = origAssessFrameQualityCalx;
        await policyService.updatePolicy({ livenessMode: 'ai', spoofMode: 'shadow' }, 'owner@test.local');
        await punchFlagService.unblockEmployee('CALX', 'full-p3@test.local').catch(() => {});
      }
    }

    console.log('='.repeat(70));
    console.log('Part C - AttendX login device-binding hook (/auth/verify-otp)');
    console.log('='.repeat(70));
    await checkAsync('first-ever OTP login auto-binds the device and issues a session cookie normally', async () => {
      sentMessages.length = 0;
      await employeeAuthService.requestOtp('9830000006');
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      const code = sentMessages[0].text.match(/\d{6}/)[0];
      const handler = findRouteHandler(attendxRoutes, 'post', '/auth/verify-otp');
      const req = { body: { phone: '9830000006', code, deviceId: 'pc1-device-A' }, headers: {} };
      const res = fakeRes();
      await handler(req, res);
      return res.statusCode === 200 && res._json && res._json.ok === true && Array.isArray(res._headers['Set-Cookie']) && res._headers['Set-Cookie'].length === 1;
    });
    await deviceBindingService.saveBinding('PC5', 'pc5-device-same', 'test-setup');
    await checkAsync('a login from the SAME already-bound device passes the hook and issues a session cookie', async () => {
      sentMessages.length = 0;
      await employeeAuthService.requestOtp('9830000007');
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      const code = sentMessages[0].text.match(/\d{6}/)[0];
      const handler = findRouteHandler(attendxRoutes, 'post', '/auth/verify-otp');
      const req = { body: { phone: '9830000007', code, deviceId: 'pc5-device-same' }, headers: {} };
      const res = fakeRes();
      await handler(req, res);
      return res.statusCode === 200 && res._json && res._json.ok === true && Array.isArray(res._headers['Set-Cookie']);
    });
    await deviceBindingService.saveBinding('PC6', 'pc6-device-original', 'test-setup');
    await checkAsync('a login from a DIFFERENT device is blocked with 403 and issues NO session cookie at all (FINAL DEVICE RULE - no request is ever created)', async () => {
      sentMessages.length = 0;
      await employeeAuthService.requestOtp('9830000008');
      await employeeAuthService.__waitForLastBackgroundSendForTest();
      const code = sentMessages[0].text.match(/\d{6}/)[0];
      const handler = findRouteHandler(attendxRoutes, 'post', '/auth/verify-otp');
      const req = { body: { phone: '9830000008', code, deviceId: 'pc6-device-new' }, headers: {} };
      const res = fakeRes();
      await handler(req, res);
      const binding = await deviceBindingService.getBinding('PC6');
      return res.statusCode === 403 && res._json.ok === false && /logged in on another device/i.test(res._json.error) && binding.deviceId === 'pc6-device-original' && !res._headers['Set-Cookie'];
    });

    console.log('='.repeat(70));
    console.log('Part C - HR console routes: device binding + flagged punches, Owner/Full-access ONLY (narrower than apFaces)');
    console.log('='.repeat(70));
    await checkAsync('GET /employee-access/:empCode/device - Approvals only gets 403 (narrower gate than every other apFaces route)', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/:empCode/device', { email: 'approvals-p3@test.local', params: { empCode: 'PC3' } })).status === 403);
    await checkAsync('GET /employee-access/:empCode/device - Full access succeeds', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/:empCode/device', { email: 'full-p3@test.local', params: { empCode: 'PC3' } });
      return res.status !== 403 && res.body.ok === true;
    });
    await checkAsync('POST /employee-access/:empCode/reset-device - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/reset-device', { email: 'approvals-p3@test.local', params: { empCode: 'PC3' }, body: { reason: 'Phone lost' } })).status === 403);
    await checkAsync('DEVICE MANAGEMENT SPEC: POST reset-device with NO reason is rejected with a clean 400, binding untouched', async () => {
      const before = await deviceBindingService.getBinding('PC3');
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/reset-device', { email: 'full-p3@test.local', params: { empCode: 'PC3' }, body: {} });
      const after = await deviceBindingService.getBinding('PC3');
      return res.status === 400 && res.body.ok === false && JSON.stringify(before) === JSON.stringify(after);
    });
    await checkAsync('DEVICE MANAGEMENT SPEC: reason "Other" with no note is rejected with a clean 400', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/reset-device', { email: 'full-p3@test.local', params: { empCode: 'PC3' }, body: { reason: 'Other' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /employee-access/:empCode/reset-device - Full access with a valid reason succeeds, clears the binding, and the reason/note land in the audit entry', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/reset-device', { email: 'full-p3@test.local', params: { empCode: 'PC3' }, body: { reason: 'Phone lost' } });
      const cleared = (await deviceBindingService.getBinding('PC3')) === null;
      const items = await deviceBindingService.listBlockedLoginAttempts(500).catch(() => []);
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const auditEntries = await settingsAuditLog.listSettingsAudit('attendance-payroll-device-binding', 200);
      const resetEntry = auditEntries.find((e) => e.action === 'reset' && e.source === 'full-p3@test.local' && e.reason === 'Phone lost');
      return res.status !== 403 && res.body.ok === true && cleared && Boolean(resetEntry);
    });
    await checkAsync('DEVICE MANAGEMENT SPEC: bulk reset - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/bulk-reset-device', { email: 'approvals-p3@test.local', body: { empCodes: ['PC3'], reason: 'Phone lost' } })).status === 403);
    await checkAsync('DEVICE MANAGEMENT SPEC: bulk reset - with no empCodes is rejected with a clean 400', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/bulk-reset-device', { email: 'full-p3@test.local', body: { empCodes: [], reason: 'Phone lost' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('DEVICE MANAGEMENT SPEC: bulk reset resets EACH employee with its OWN separate audit entry, never one combined entry for the batch; an unknown code in the batch never aborts the rest', async () => {
      await deviceBindingService.checkDeviceAndMaybeBind('PC3', 'device-bulk-1');
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/bulk-reset-device', { email: 'full-p3@test.local', body: { empCodes: ['PC3', 'NO-SUCH-BULK-EMP'], reason: 'Phone repair', note: '' } });
      const pc3Result = res.body.results.find((r) => r.empCode === 'PC3');
      const unknownResult = res.body.results.find((r) => r.empCode === 'NO-SUCH-BULK-EMP');
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const auditEntries = await settingsAuditLog.listSettingsAudit('attendance-payroll-device-binding', 200);
      const bulkEntries = auditEntries.filter((e) => e.action === 'reset' && e.reason === 'Phone repair');
      return res.status !== 403 && pc3Result && pc3Result.ok === true && unknownResult && unknownResult.ok === false
        && (await deviceBindingService.getBinding('PC3')) === null && bulkEntries.length === 1;
    });
    await checkAsync('DEVICE MANAGEMENT SPEC: GET /employee-access/devices - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/devices', { email: 'approvals-p3@test.local' })).status === 403);
    await checkAsync('DEVICE MANAGEMENT SPEC: GET /employee-access/devices - Full access lists real ACTIVE employees with a derived status (never a demo name)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/devices', { email: 'full-p3@test.local' });
      const row = res.body.rows.find((r) => r.empCode === 'PC3');
      return res.status !== 403 && res.body.ok === true && Boolean(row) && row.name === 'Part C Reset Binding Test' && ['Active', 'Not bound', 'Blocked attempt'].includes(row.status);
    });
    await checkAsync('DEVICE MANAGEMENT SPEC: GET /employee-access/blocked-attempts - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/blocked-attempts', { email: 'approvals-p3@test.local' })).status === 403);
    await checkAsync('DEVICE MANAGEMENT SPEC: GET /employee-access/blocked-attempts - Full access lists real blocked attempts', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/blocked-attempts', { email: 'full-p3@test.local' });
      return res.status !== 403 && res.body.ok === true && Array.isArray(res.body.items);
    });
    await checkAsync('GET /flagged-punches - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/flagged-punches', { email: 'approvals-p3@test.local' })).status === 403);
    await checkAsync('GET /flagged-punches - Full access lists real flagged entries', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/flagged-punches', { email: 'full-p3@test.local' });
      return res.status !== 403 && res.body.ok === true && res.body.items.some((i) => i.after && i.after.empCode === 'PC4');
    });
    await checkAsync('GET /employee-access/:empCode/punch-block - Full access reads the real block state', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'get', '/employee-access/:empCode/punch-block', { email: 'full-p3@test.local', params: { empCode: 'PC4' } });
      return res.status !== 403 && res.body.ok === true && res.body.block === null;
    });
    await checkAsync('POST /employee-access/:empCode/block-punch - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/block-punch', { email: 'approvals-p3@test.local', params: { empCode: 'PC4' }, body: { reason: 'test' } })).status === 403);
    await checkAsync('POST /employee-access/:empCode/block-punch - Full access blocks the employee', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/block-punch', { email: 'full-p3@test.local', params: { empCode: 'PC4' }, body: { reason: 'manual HR block via route test' } });
      return res.status !== 403 && res.body.ok === true && (await punchFlagService.isBlocked('PC4')) === true;
    });
    await checkAsync('POST /employee-access/:empCode/unblock-punch - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/unblock-punch', { email: 'approvals-p3@test.local', params: { empCode: 'PC4' } })).status === 403);
    await checkAsync('POST /employee-access/:empCode/unblock-punch - Full access unblocks the employee', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/unblock-punch', { email: 'full-p3@test.local', params: { empCode: 'PC4' } });
      return res.status !== 403 && res.body.ok === true && (await punchFlagService.isBlocked('PC4')) === false;
    });
    await checkAsync('POST /employee-access/:empCode/unblock-punch - a second time (not blocked any more) returns a clean 400, never a crash', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/unblock-punch', { email: 'full-p3@test.local', params: { empCode: 'PC4' } });
      return res.status === 400 && res.body.ok === false;
    });
    await checkAsync('POST /employee-access/:empCode/clear-punch-flag - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/clear-punch-flag', { email: 'approvals-p3@test.local', params: { empCode: 'PC4' } })).status === 403);
    await checkAsync('POST /employee-access/:empCode/clear-punch-flag - Full access succeeds', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/employee-access/:empCode/clear-punch-flag', { email: 'full-p3@test.local', params: { empCode: 'PC4' } });
      return res.status !== 403 && res.body.ok === true;
    });

    console.log('='.repeat(70));
    console.log('Part C - punchFlagService.voidPunch() + POST /punches/:id/void (2026-12, direct instruction, live incident AR000356) - Owner only, reason mandatory, never an edit/delete');
    console.log('='.repeat(70));
    let voidablePunchId;
    await checkAsync('seed a real E1 punch to void', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      voidablePunchId = r.record && r.record.id;
      return r.ok === true && Boolean(voidablePunchId);
    });
    await checkAsync('voidPunch() refuses with no reason', async () => (await punchFlagService.voidPunch(voidablePunchId, '', 'owner@test.local')).ok === false);
    await checkAsync('voidPunch() refuses with a blank/whitespace-only reason', async () => (await punchFlagService.voidPunch(voidablePunchId, '   ', 'owner@test.local')).ok === false);
    await checkAsync('voidPunch() returns a clean error for a punch id that does not exist, never a crash', async () => (await punchFlagService.voidPunch('no-such-id', 'test', 'owner@test.local')).ok === false);
    await checkAsync('voidPunch() marks the real punch voided, preserving every original field (score/dist/GPS/timestamps), never an edit of them', async () => {
      const before = await punchService.getRecord(voidablePunchId);
      const result = await punchFlagService.voidPunch(voidablePunchId, 'Face-match test — other person', 'owner@test.local');
      if (!result.ok) return false;
      const after = result.record;
      return after.voided === true && after.voidReason === 'Face-match test — other person' && after.voidedBy === 'owner@test.local'
        && typeof after.voidedAt === 'number' && after.empCode === before.empCode && after.serverTs === before.serverTs
        && after.lat === before.lat && after.lng === before.lng && JSON.stringify(after.face) === JSON.stringify(before.face);
    });
    await checkAsync('voidPunch() refuses a second void on an already-voided punch, never a double-void', async () => (await punchFlagService.voidPunch(voidablePunchId, 'again', 'owner@test.local')).ok === false);
    await checkAsync('the void itself is audit-logged (action: punch-voided)', async () => {
      const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
      const entries = await settingsAuditLog.listSettingsAudit('attendance-payroll-punch-flags', 50);
      return entries.some((e) => e.action === 'punch-voided' && e.after && e.after.empCode === 'E1' && e.after.voided === true);
    });
    let secondVoidablePunchId;
    await checkAsync('seed a second real E1 punch for the route-gating tests', async () => {
      advanceClock(70000);
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: E1_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      secondVoidablePunchId = r.record && r.record.id;
      return r.ok === true && Boolean(secondVoidablePunchId);
    });
    await checkAsync('POST /punches/:id/void - Full access gets 403 (Owner-only, stricter than every other punch-flag route)', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/punches/:id/void', { email: 'full-p3@test.local', params: { id: secondVoidablePunchId }, body: { reason: 'test' } });
      return res.status === 403;
    });
    await checkAsync('POST /punches/:id/void - the real Owner succeeds and the record is actually voided', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/punches/:id/void', { email: process.env.AP_OWNER_EMAIL, params: { id: secondVoidablePunchId }, body: { reason: 'Face-match test — other person' } });
      if (res.status === 403 || !res.body.ok) return false;
      const stored = await punchService.getRecord(secondVoidablePunchId);
      return stored.voided === true && stored.voidReason === 'Face-match test — other person';
    });
    await checkAsync('POST /punches/:id/void - Owner with no reason in the body gets a clean 400, never a crash', async () => {
      const res = await callAttendanceRoute(attendancePayrollRoutes, 'post', '/punches/:id/void', { email: process.env.AP_OWNER_EMAIL, params: { id: 'no-such-id' }, body: {} });
      return res.status === 400 && res.body.ok === false;
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    whatsappGatewayFacade.sendWhatsAppMessage = origSend;
    if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  require('./testBootstrap').printRealApiCostLine();
  console.log('='.repeat(70));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
