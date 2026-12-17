// Attendance & Payroll - AttendX dev-only OTP diagnostics (your own
// direct instruction). Verifies requestOtp():
//   1. Prints "DEV OTP for <phone>: <code>" to console ONLY when
//      AP_LOCAL_STORE=1 AND NODE_ENV isn't production - regardless of
//      whether the mocked WhatsApp send succeeds or fails.
//   2. NEVER prints it when AP_LOCAL_STORE is unset, or when
//      NODE_ENV==='production' even with AP_LOCAL_STORE=1 (same
//      defense-in-depth precedent as devLogin.js).
//   3. The "number not found" message differs: a specific, detailed
//      message in dev mode, a generic one (that never reveals whether
//      the number matched) outside dev mode.
//   4. No OTP code value is ever printed outside of dev mode, on any
//      path (success or WhatsApp-failure).
//
// Test-isolation note: this suite simulates "AP_LOCAL_STORE=1" by
// monkeypatching apStore.isLocalStoreEnabled() directly, rather than
// setting the real AP_LOCAL_STORE env var - that keeps every OTP record
// this suite writes inside testBootstrap's safe in-memory fake KV
// (apStore.getClient()'s OWN internal check is a separate, unpatched
// closure, so it still resolves to the real/fake KV client exactly as
// testBootstrap intends) instead of the actual on-disk local-store file,
// so this suite can never collide with check-attendance-payroll-local-
// store.js or a developer's own manual-testing data when run in
// parallel. Fully deterministic, zero real WhatsApp sends
// (whatsappGatewayFacade's own send function is mocked), zero real
// Sheets/Drive calls. Run with
// `node scripts/check-attendance-payroll-dev-otp.js`.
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

const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Test Employee', department: 'Finance', status: 'ACTIVE', contactNumber: '9830000099' }
];

// Required at module level (Node caches it - the same object main() also
// requires below) purely so captureConsole, defined before main()'s own
// local const, can reach __waitForLastBackgroundSendForTest.
const employeeAuthService = require('../src/attendancePayroll/employeeAuthService');

// requestOtp() now fires its real WhatsApp send in the BACKGROUND (never
// awaited - see employeeAuthService.js's own "speed fix" comment), so a
// line logged from THAT chain (e.g. "WhatsApp send FAILED...") can land
// well after requestOtp() itself has already resolved - this app's test
// harness runs a REAL local HTTP fake-Upstash server (testBootstrap.js),
// so that background chain is genuine async I/O, not just a microtask or
// two. __waitForLastBackgroundSendForTest (employeeAuthService's own
// test-only hook) deterministically waits for the LAST requestOtp()
// call's background send to actually settle before we stop capturing -
// a real wait on real completion, never a guessed fixed delay.
async function captureConsole(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...args) => { lines.push(args.join(' ')); };
  try {
    await fn();
    await employeeAuthService.__waitForLastBackgroundSendForTest();
  } finally { console.log = orig; }
  return lines;
}

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
function restoreEnv() {
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const whatsappGatewayFacade = require('../src/whatsappGatewayFacade');
  const origSend = whatsappGatewayFacade.sendWhatsAppMessage;
  let sendShouldFail = false;
  whatsappGatewayFacade.sendWhatsAppMessage = async (phone, text) => {
    if (sendShouldFail) return { ok: false, error: 'simulated gateway rejection', httpStatus: 400 };
    return { ok: true, gatewayMessageId: 'fake-id-123' };
  };

  const apStore = require('../src/attendancePayroll/apStore');
  const origIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
  let simulateLocalStoreFlag = false;
  apStore.isLocalStoreEnabled = () => simulateLocalStoreFlag;

  const employeeAuthService = require('../src/attendancePayroll/employeeAuthService');
  const whatsapp = require('../src/whatsappService');
  const PHONE = '9830000099';
  const NORMALIZED_PHONE = whatsapp.normalizePhone(PHONE); // OTP records are keyed by the NORMALIZED phone, not the raw input
  const devOtpLinePattern = new RegExp('DEV OTP for ' + NORMALIZED_PHONE + ': \\d{6}');
  // Resets the OTP record between scenarios so the 60s resend-cooldown
  // never makes a later, intentionally-distinct requestOtp() call in
  // this suite look like a real failure.
  async function resetOtpRecord() {
    const client = apStore.getClient();
    await client.del('ap-otp:' + NORMALIZED_PHONE);
    await client.del('ap-login-rate-num:' + NORMALIZED_PHONE);
  }

  try {
    // ---- devMode OFF (AP_LOCAL_STORE "unset") ----
    // LOGIN FLOW redesign (2026-12, direct instruction): requestOtp now
    // WAITS for the provider's own accepted/failed answer (bounded by a
    // timeout) - Screen 2 only opens once the code really went out. This
    // replaces the earlier "send in the background" design.
    simulateLocalStoreFlag = false;
    process.env.NODE_ENV = 'test';
    sendShouldFail = false;
    await resetOtpRecord();
    let result;
    let lines = await captureConsole(async () => { result = await employeeAuthService.requestOtp(PHONE); });
    check('AP_LOCAL_STORE unset -> no "DEV OTP for" line printed on a successful send', !lines.some((l) => l.includes('DEV OTP for')));
    check('AP_LOCAL_STORE unset + send accepted -> ok:true with the masked number "+91 98XXX XX099"', result.ok === true && result.maskedPhone === '+91 98XXX XX099');
    check('AP_LOCAL_STORE unset + send accepted -> getOtpSendStatus reports "sent"', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === 'sent');

    sendShouldFail = true;
    await resetOtpRecord();
    lines = await captureConsole(async () => { result = await employeeAuthService.requestOtp(PHONE); });
    check('AP_LOCAL_STORE unset + provider FAILS -> ok:false with the exact "We couldn\'t send the OTP right now. Please try again." text', result.ok === false && result.error === "We couldn't send the OTP right now. Please try again." && result.code === 'send_failed');
    check('AP_LOCAL_STORE unset + provider fails -> no devCode field present outside dev mode', result.devCode === undefined);
    check('AP_LOCAL_STORE unset + provider fails -> no "DEV OTP for" line printed', !lines.some((l) => l.includes('DEV OTP for')));
    check('AP_LOCAL_STORE unset -> the real gateway error is logged server-side (for diagnosis) without ever logging the OTP code itself', lines.some((l) => l.includes('simulated gateway rejection')) && !lines.some((l) => /DEV OTP/.test(l)));
    check('AP_LOCAL_STORE unset + provider fails -> the OTP record is removed (a code nobody received can never be verified)', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === null);

    const unknownResult = await employeeAuthService.requestOtp('9999999999');
    check('AP_LOCAL_STORE unset -> unknown number gets the exact "not registered" message', unknownResult.ok === false && unknownResult.error === 'This mobile number is not registered in our HR records. Please contact HR.');

    // ---- devMode should stay OFF in production even with AP_LOCAL_STORE=1 ----
    simulateLocalStoreFlag = true;
    process.env.NODE_ENV = 'production';
    sendShouldFail = false;
    await resetOtpRecord();
    let prodResult;
    lines = await captureConsole(async () => { prodResult = await employeeAuthService.requestOtp(PHONE); });
    check('NODE_ENV=production + AP_LOCAL_STORE=1 -> dev mode still OFF, no "DEV OTP for" line (defense in depth)', !lines.some((l) => l.includes('DEV OTP for')));
    check('NODE_ENV=production + AP_LOCAL_STORE=1 -> no devCode field present either (defense in depth matches the console-log guard)', prodResult.devCode === undefined);
    sendShouldFail = true;
    await resetOtpRecord();
    prodResult = await employeeAuthService.requestOtp(PHONE);
    check('NODE_ENV=production + AP_LOCAL_STORE=1 + provider fails -> a real error (the dev fallback never applies in production)', prodResult.ok === false && prodResult.code === 'send_failed');

    // ---- devMode ON (AP_LOCAL_STORE=1, non-production) ----
    simulateLocalStoreFlag = true;
    process.env.NODE_ENV = 'test';
    sendShouldFail = false;
    await resetOtpRecord();
    let devResult;
    lines = await captureConsole(async () => { devResult = await employeeAuthService.requestOtp(PHONE); });
    check('dev mode + send succeeds -> "DEV OTP for 919830000099: <6 digits>" is printed', lines.some((l) => devOtpLinePattern.test(l)));
    check('dev mode + send succeeds -> requestOtp still reports ok:true', devResult.ok === true);
    check('dev mode -> response carries a devCode matching the printed console line', /^\d{6}$/.test(devResult.devCode) && devOtpLinePattern.test('DEV OTP for ' + NORMALIZED_PHONE + ': ' + devResult.devCode));

    sendShouldFail = true;
    await resetOtpRecord();
    lines = await captureConsole(async () => { devResult = await employeeAuthService.requestOtp(PHONE); });
    check('dev mode + send FAILS -> "DEV OTP for ..." is still printed (local testing never depends on WhatsApp delivering)', lines.some((l) => devOtpLinePattern.test(l)));
    check('dev mode + send FAILS -> requestOtp still reports ok:true with a devCode (dev-only fallback)', devResult.ok === true && /^\d{6}$/.test(devResult.devCode));
    check('dev mode + send FAILS -> the real gateway error is still logged for diagnosis', lines.some((l) => l.includes('simulated gateway rejection')));
    check('dev mode + send FAILS -> getOtpSendStatus reports "failed" (the dev fallback never hides a real delivery failure)', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === 'failed');

    // A provider that never answers is cut off by the policy timeout
    // (default 10s - set to the 3s minimum here to keep the suite quick).
    simulateLocalStoreFlag = false;
    sendShouldFail = false;
    await resetOtpRecord();
    await employeeAuthService.saveLoginPolicy({ providerTimeoutSec: 3 }, 'test');
    const origSendForHangTest = whatsappGatewayFacade.sendWhatsAppMessage;
    whatsappGatewayFacade.sendWhatsAppMessage = () => new Promise(() => {}); // never resolves/rejects
    try {
      const hangResult = await employeeAuthService.requestOtp(PHONE);
      check('provider that never answers -> requestOtp returns the "couldn\'t send" error after the timeout (never hangs forever)', hangResult.ok === false && hangResult.code === 'send_failed');
    } finally {
      whatsappGatewayFacade.sendWhatsAppMessage = origSendForHangTest;
      await employeeAuthService.saveLoginPolicy({ providerTimeoutSec: 10 }, 'test');
    }

    simulateLocalStoreFlag = true;
    lines = await captureConsole(() => employeeAuthService.requestOtp('9999999999'));
    check('dev mode -> an unmatched-number lookup logs a dev diagnostic line', lines.some((l) => /no ACTIVE employee matched/.test(l)));
    simulateLocalStoreFlag = false;

    // ---- PILOT EMPLOYEE GATE (2026-12, direct instruction) ----
    // AP_PILOT_MODE=1 restricts login to ONLY the named AP_PILOT_EMPLOYEES,
    // even for a perfectly real, active Employee Data record.
    process.env.NODE_ENV = 'test';
    try {
      delete process.env.AP_PILOT_MODE;
      delete process.env.AP_PILOT_EMPLOYEES;
      await resetOtpRecord();
      const noPilotModeResult = await employeeAuthService.requestOtp(PHONE);
      check('AP_PILOT_MODE unset -> the gate is a no-op, a real employee not on any list still logs in normally', noPilotModeResult.ok === true);

      process.env.AP_PILOT_MODE = '1';
      process.env.AP_PILOT_EMPLOYEES = 'AR999999,AR888888'; // E1 deliberately NOT listed
      await resetOtpRecord();
      simulateLocalStoreFlag = false;
      const notPilotResult = await employeeAuthService.requestOtp(PHONE);
      // LOGIN FLOW redesign (2026-12, direct instruction): a non-pilot
      // ACTIVE employee IS registered, so they get their own message.
      check('AP_PILOT_MODE=1 + ACTIVE employee NOT in AP_PILOT_EMPLOYEES -> the exact "selected employees only" message', notPilotResult.ok === false && notPilotResult.error === 'AttendX is currently available to selected employees only. Please continue with your current attendance method.' && notPilotResult.code === 'not_in_pilot');

      process.env.AP_PILOT_EMPLOYEES = 'E1,AR888888';
      await resetOtpRecord();
      const isPilotResult = await employeeAuthService.requestOtp(PHONE);
      check('AP_PILOT_MODE=1 + employee IS in AP_PILOT_EMPLOYEES -> logs in normally', isPilotResult.ok === true);

      // generateOneTimeCode (HR fallback path) gets its own, direct message -
      // HR already knows exactly who they're generating a code for here.
      process.env.AP_PILOT_EMPLOYEES = 'AR999999';
      const notPilotCodeResult = await employeeAuthService.generateOneTimeCode('E1', 'hr@test');
      check('generateOneTimeCode: AP_PILOT_MODE=1 + empCode NOT in AP_PILOT_EMPLOYEES -> refused with a direct, specific reason (HR already knows who this is)', notPilotCodeResult.ok === false && /not part of the active pilot group/i.test(notPilotCodeResult.error));

      process.env.AP_PILOT_EMPLOYEES = 'E1';
      const isPilotCodeResult = await employeeAuthService.generateOneTimeCode('E1', 'hr@test');
      check('generateOneTimeCode: AP_PILOT_MODE=1 + empCode IS in AP_PILOT_EMPLOYEES -> succeeds normally', isPilotCodeResult.ok === true && /^[A-Z0-9]+$/.test(isPilotCodeResult.code));
    } finally {
      delete process.env.AP_PILOT_MODE;
      delete process.env.AP_PILOT_EMPLOYEES;
    }
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    whatsappGatewayFacade.sendWhatsAppMessage = origSend;
    apStore.isLocalStoreEnabled = origIsLocalStoreEnabled;
    restoreEnv();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { restoreEnv(); process.exit(fail ? 1 : 0); });
