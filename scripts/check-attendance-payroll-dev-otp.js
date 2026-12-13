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
  }

  try {
    // ---- devMode OFF (AP_LOCAL_STORE "unset") ----
    simulateLocalStoreFlag = false;
    process.env.NODE_ENV = 'test';
    sendShouldFail = false;
    await resetOtpRecord();
    let lines = await captureConsole(() => employeeAuthService.requestOtp(PHONE));
    check('AP_LOCAL_STORE unset -> no "DEV OTP for" line printed on a successful send', !lines.some((l) => l.includes('DEV OTP for')));

    sendShouldFail = true;
    await resetOtpRecord();
    let result;
    lines = await captureConsole(async () => { result = await employeeAuthService.requestOtp(PHONE); });
    // Speed fix (your own direct instruction): the real WhatsApp send now
    // happens in the BACKGROUND, never awaited by requestOtp - so a send
    // failure no longer turns requestOtp itself into ok:false. The OTP
    // page still shows (code+record are already saved); the failure
    // instead surfaces via getOtpSendStatus (tested below) so the OTP
    // screen can show "Code could not be sent - tap Resend" without ever
    // blocking on the real gateway call first.
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> requestOtp STILL reports ok:true (send is backgrounded, never blocks this response)', result.ok === true);
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> no devCode field present outside dev mode', result.devCode === undefined);
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> no "DEV OTP for" line printed', !lines.some((l) => l.includes('DEV OTP for')));
    check('AP_LOCAL_STORE unset -> the real gateway error is logged server-side (for diagnosis) without ever logging the OTP code itself', lines.some((l) => l.includes('simulated gateway rejection')) && !lines.some((l) => /DEV OTP/.test(l)));
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> getOtpSendStatus reports "failed" once the background send has settled', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === 'failed');

    sendShouldFail = false;
    await resetOtpRecord();
    await captureConsole(() => employeeAuthService.requestOtp(PHONE));
    check('AP_LOCAL_STORE unset + WhatsApp send succeeds -> getOtpSendStatus reports "sent" once the background send has settled', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === 'sent');

    const unknownResult = await employeeAuthService.requestOtp('9999999999');
    check('AP_LOCAL_STORE unset -> unknown number gets the GENERIC message (never reveals a match/no-match)', unknownResult.ok === false && !/not found in Employee Data/i.test(unknownResult.error));

    // ---- devMode should stay OFF in production even with AP_LOCAL_STORE=1 ----
    simulateLocalStoreFlag = true;
    process.env.NODE_ENV = 'production';
    sendShouldFail = false;
    await resetOtpRecord();
    let prodResult;
    lines = await captureConsole(async () => { prodResult = await employeeAuthService.requestOtp(PHONE); });
    check('NODE_ENV=production + AP_LOCAL_STORE=1 -> dev mode still OFF, no "DEV OTP for" line (defense in depth)', !lines.some((l) => l.includes('DEV OTP for')));
    check('NODE_ENV=production + AP_LOCAL_STORE=1 -> no devCode field present either (defense in depth matches the console-log guard)', prodResult.devCode === undefined);
    const prodUnknownResult = await employeeAuthService.requestOtp('9999999999');
    check('NODE_ENV=production -> unknown number still gets the generic message, even with AP_LOCAL_STORE=1', !/not found in Employee Data/i.test(prodUnknownResult.error));

    // ---- devMode ON (AP_LOCAL_STORE=1, non-production) ----
    simulateLocalStoreFlag = true;
    process.env.NODE_ENV = 'test';
    sendShouldFail = false;
    await resetOtpRecord();
    let devResult;
    lines = await captureConsole(async () => { devResult = await employeeAuthService.requestOtp(PHONE); });
    check('dev mode + WhatsApp send succeeds -> "DEV OTP for 919830000099: <6 digits>" is printed', lines.some((l) => devOtpLinePattern.test(l)));
    check('dev mode + WhatsApp send succeeds -> requestOtp still reports ok:true', devResult.ok === true);
    check('dev mode -> response carries a devCode (so the OTP screen can show it in a dev-only box) matching the printed console line', /^\d{6}$/.test(devResult.devCode) && devOtpLinePattern.test('DEV OTP for ' + NORMALIZED_PHONE + ': ' + devResult.devCode));

    sendShouldFail = true;
    await resetOtpRecord();
    lines = await captureConsole(async () => { devResult = await employeeAuthService.requestOtp(PHONE); });
    check('dev mode + WhatsApp send FAILS -> "DEV OTP for ..." is still printed (your own instruction: regardless of WhatsApp outcome)', lines.some((l) => devOtpLinePattern.test(l)));
    check('dev mode + WhatsApp send FAILS -> requestOtp still reports ok:true (console OTP is the fallback)', devResult.ok === true);
    check('dev mode + WhatsApp send FAILS -> devCode is still present (the dev box must show it regardless of delivery outcome)', /^\d{6}$/.test(devResult.devCode));
    check('dev mode + WhatsApp send FAILS -> the real gateway error is still logged for diagnosis', lines.some((l) => l.includes('simulated gateway rejection')));
    check('dev mode + WhatsApp send FAILS -> getOtpSendStatus reports "failed" here too (the dev console fallback never hides a real delivery failure from otp-send-status)', (await employeeAuthService.getOtpSendStatus(PHONE)).sendStatus === 'failed');

    // The core speed fix itself (your own instruction - "button hang,
    // kichukkhon por hotath porer page khule"): requestOtp must resolve
    // promptly even if the real WhatsApp send never settles at all -
    // proven directly, not inferred, by making the mock hang forever and
    // racing requestOtp against a short timeout.
    sendShouldFail = false;
    await resetOtpRecord();
    const origSendForHangTest = whatsappGatewayFacade.sendWhatsAppMessage;
    whatsappGatewayFacade.sendWhatsAppMessage = () => new Promise(() => {}); // never resolves/rejects
    try {
      const fastResult = await Promise.race([
        employeeAuthService.requestOtp(PHONE),
        new Promise((_, reject) => setTimeout(() => reject(new Error('requestOtp did not resolve within 200ms - it is still blocking on the WhatsApp send')), 200))
      ]);
      check('requestOtp resolves promptly even when the real WhatsApp send hangs forever (the exact live bug this fixes)', fastResult.ok === true);
    } finally { whatsappGatewayFacade.sendWhatsAppMessage = origSendForHangTest; }

    lines = await captureConsole(() => employeeAuthService.requestOtp('9999999999'));
    const devUnknownResult = await employeeAuthService.requestOtp('9999999999');
    check('dev mode -> unknown number gets the specific dev message ("Number not found in Employee Data — contact HR")', /Number not found in Employee Data/.test(devUnknownResult.error));
    check('dev mode -> an unmatched-number lookup also logs the employees-loaded count (diagnostic for "is Sheets even connected")', lines.some((l) => /no employee matched .* among \d+ employees loaded/.test(l)));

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
      check('AP_PILOT_MODE=1 + employee NOT in AP_PILOT_EMPLOYEES -> refused with the SAME generic message as an unmatched number (never reveals they exist but are not yet in pilot)', notPilotResult.ok === false && !/not found in Employee Data/i.test(notPilotResult.error));

      simulateLocalStoreFlag = true;
      await resetOtpRecord();
      const devNotPilotResult = await employeeAuthService.requestOtp(PHONE);
      check('AP_PILOT_MODE=1 + dev mode + employee NOT in AP_PILOT_EMPLOYEES -> dev mode gets the SAME "Number not found" message as a genuinely unmatched number (not a different, pilot-specific one) - still never reveals the real/pilot distinction', /Number not found in Employee Data/.test(devNotPilotResult.error));
      simulateLocalStoreFlag = false;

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
