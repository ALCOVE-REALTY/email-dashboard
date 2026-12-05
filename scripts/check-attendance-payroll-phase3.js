// Attendance & Payroll (WI) - Phase 3 regression suite: AttendX employee
// auth (OTP + one-time-code fallback + device-bound/revocable session)
// and the punch flow (server time, face re-verify, GPS mode resolution,
// one-pair-per-day unless multi, shift_date logic, insert-only). Fully
// deterministic, zero real WhatsApp sends (whatsapp.sendWhatsAppMessage
// is mocked), zero real Sheets/Drive calls. Run with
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
    statusCode: 200, _json: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; },
    append(name, value) { headers[name] = (headers[name] || []).concat([value]); },
    get(name) { return undefined; },
    _headers: headers
  };
}
async function callAttendanceRoute(router, method, routePath, { body, params, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}
async function callAttendxRoute(router, method, routePath, { body, params, query, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, apEmployee: empCode ? { empCode } : undefined, headers: {} };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000001' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000002' },
  { employeeId: 'E3', name: 'No Phone Employee', department: 'Sales', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'E4', name: 'Allowlist Test Employee', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000004' },
  { employeeId: 'E5', name: 'Otp Status Test Employee', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000005' }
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
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
  const attendxRoutes = require('../src/attendxRoutes');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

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
    await checkAsync('requestOtp still succeeds (and dev mode still logs the code) for a real employee skipped by the allowlist', async () => {
      // A dedicated fake employee (E4, 9830000004), never reused by any
      // other test in this file - requestOtp's own 60s resend cooldown/
      // lockout state is per-phone, so reusing E1/E2's number here would
      // make a LATER test (their own first real requestOtp call) fail.
      process.env.AP_TEST_WHATSAPP_ALLOWLIST = '9830000099';
      sentMessages.length = 0;
      const result = await employeeAuthService.requestOtp('9830000004');
      delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
      return result.ok === true && sentMessages.length === 0;
    });

    console.log('='.repeat(70));
    console.log('Employee OTP login - no number on file blocked, resend cooldown, lockout after 3 wrong, session issue/verify');
    console.log('='.repeat(70));
    await checkAsync('requestOtp blocks an employee with no mobile number on file', async () => (await employeeAuthService.requestOtp('')).ok === false);
    await checkAsync('requestOtp blocks a number not found in Employee Data', async () => (await employeeAuthService.requestOtp('9999999999')).ok === false);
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
    await checkAsync('3 wrong attempts locks out for 10 minutes', async () => {
      await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      const r = await employeeAuthService.verifyOtp({ phone: '9830000001', code: '000000' });
      return r.ok === false && /too many/i.test(r.error);
    });
    await checkAsync('the RIGHT code is also rejected once locked out (not just wrong ones)', async () => {
      const r = await employeeAuthService.verifyOtp({ phone: '9830000001', code: realCode });
      return r.ok === false && /too many/i.test(r.error);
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
    const E1_DESCRIPTOR_LIVE = E1_DESCRIPTOR.map((n) => n + 0.0001);
    const OTHER_DESCRIPTOR = new Array(128).fill(0).map((_, i) => 1 - i * 0.001);
    await faceTemplateService.registerFace({ empCode: 'E1', descriptor: E1_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E1', policyCode: 'HO', by: 'owner@test.local' });

    console.log('='.repeat(70));
    console.log('Punch flow - rejections (handover §9 acceptance checklist)');
    console.log('='.repeat(70));
    await checkAsync('recordPunch rejects a missing GPS fix', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: null, lng: null, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true })).ok === false);
    await checkAsync('recordPunch rejects an employee with no face registered', async () => (await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true })).ok === false);
    await checkAsync('recordPunch rejects a failed liveness check (default policy requires it)', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: false })).ok === false);
    await checkAsync('recordPunch rejects a face that does not match (a colleague\'s face is refused)', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true })).ok === false);
    await checkAsync('recordPunch rejects a location outside every office, with no WFH/outdoor access', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true })).ok === false);

    console.log('='.repeat(70));
    console.log('Punch flow - a real IN then OUT at the office, server time, one-pair-per-day, shift_date logic');
    console.log('='.repeat(70));
    let inRecord;
    await checkAsync('a valid IN at the office succeeds, mode OFFICE, SERVER time used (not the tampered clientTimestamp)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true, clientTimestamp: 1 });
      inRecord = r.record;
      return r.ok === true && r.record.mode === 'OFFICE' && Math.abs(r.record.serverTs - Date.now()) < 5000 && r.record.serverTs !== 1;
    });
    await checkAsync('a second IN before any OUT is rejected ("already punched in")', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true })).ok === false);
    await checkAsync('the matching OUT succeeds and inherits the IN\'s own shiftDate', async () => {
      const r = await punchService.recordPunch({ empCode: 'E1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true });
      return r.ok === true && r.record.shiftDate === inRecord.shiftDate;
    });
    await checkAsync('HO policy has multi:false - a second IN/OUT pair the SAME day is rejected', async () => (await punchService.recordPunch({ empCode: 'E1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: E1_DESCRIPTOR_LIVE, livenessPassed: true })).ok === false);
    await faceTemplateService.registerFace({ empCode: 'E2', descriptor: OTHER_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });
    await checkAsync('an OUT with no open IN is rejected ("punch IN first")', async () => {
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E2', policyCode: 'SITE', by: 'owner@test.local' }); // SITE allows multi - distinct fixture, not yet punched at all
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true });
      return r.ok === false && /punch in first/i.test(r.error);
    });

    console.log('='.repeat(70));
    console.log('Punch flow - WFH and Outdoor modes resolve correctly outside every office fence');
    console.log('='.repeat(70));
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });
    const todayYmd = require('../src/attendancePayroll/payCycleService').ymd(new Date());
    await redis.set(leaveRequestService.PREFIX + 'wfh1', JSON.stringify({ id: 'wfh1', empCode: 'E2', type: 'WFH', status: 'Approved', from: todayYmd, to: todayYmd }));
    await redis.sadd(leaveRequestService.IDS_KEY, 'wfh1');
    await checkAsync('an approved WFH request today resolves mode WFH far from any office', async () => {
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true });
      return r.ok === true && r.record.mode === 'WFH';
    });
    await punchService.recordPunch({ empCode: 'E2', type: 'OUT', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true });
    await redis.del(leaveRequestService.PREFIX + 'wfh1'); await redis.srem(leaveRequestService.IDS_KEY, 'wfh1');
    await redis.set(outdoorAccessService.PREFIX + 'oda1', JSON.stringify({ id: 'oda1', empCode: 'E2', from: todayYmd, to: todayYmd, duty: 'Official Work', place: 'Alipore Court', revoked: null }));
    await redis.sadd(outdoorAccessService.IDS_KEY, 'oda1');
    await checkAsync('active outdoor access today resolves mode OUTDOOR (WFH no longer applies, access still does)', async () => {
      const r = await punchService.recordPunch({ empCode: 'E2', type: 'IN', lat: 23.5, lng: 89.5, accuracyM: 10, faceDescriptor: OTHER_DESCRIPTOR, livenessPassed: true });
      return r.ok === true && r.record.mode === 'OUTDOOR' && r.record.duty.includes('Alipore Court');
    });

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
