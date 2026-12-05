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

function captureConsole(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...args) => { lines.push(args.join(' ')); };
  return Promise.resolve(fn()).finally(() => { console.log = orig; }).then(() => lines);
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
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> requestOtp reports ok:false with the generic message', result.ok === false && /try again/i.test(result.error));
    check('AP_LOCAL_STORE unset + WhatsApp send fails -> no "DEV OTP for" line printed', !lines.some((l) => l.includes('DEV OTP for')));
    check('AP_LOCAL_STORE unset -> the real gateway error is logged server-side (for diagnosis) without ever logging the OTP code itself', lines.some((l) => l.includes('simulated gateway rejection')) && !lines.some((l) => /DEV OTP/.test(l)));

    const unknownResult = await employeeAuthService.requestOtp('9999999999');
    check('AP_LOCAL_STORE unset -> unknown number gets the GENERIC message (never reveals a match/no-match)', unknownResult.ok === false && !/not found in Employee Data/i.test(unknownResult.error));

    // ---- devMode should stay OFF in production even with AP_LOCAL_STORE=1 ----
    simulateLocalStoreFlag = true;
    process.env.NODE_ENV = 'production';
    sendShouldFail = false;
    await resetOtpRecord();
    lines = await captureConsole(() => employeeAuthService.requestOtp(PHONE));
    check('NODE_ENV=production + AP_LOCAL_STORE=1 -> dev mode still OFF, no "DEV OTP for" line (defense in depth)', !lines.some((l) => l.includes('DEV OTP for')));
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

    sendShouldFail = true;
    await resetOtpRecord();
    lines = await captureConsole(async () => { devResult = await employeeAuthService.requestOtp(PHONE); });
    check('dev mode + WhatsApp send FAILS -> "DEV OTP for ..." is still printed (your own instruction: regardless of WhatsApp outcome)', lines.some((l) => devOtpLinePattern.test(l)));
    check('dev mode + WhatsApp send FAILS -> requestOtp still reports ok:true (console OTP is the fallback)', devResult.ok === true);
    check('dev mode + WhatsApp send FAILS -> the real gateway error is still logged for diagnosis', lines.some((l) => l.includes('simulated gateway rejection')));

    lines = await captureConsole(() => employeeAuthService.requestOtp('9999999999'));
    const devUnknownResult = await employeeAuthService.requestOtp('9999999999');
    check('dev mode -> unknown number gets the specific dev message ("Number not found in Employee Data — contact HR")', /Number not found in Employee Data/.test(devUnknownResult.error));
    check('dev mode -> an unmatched-number lookup also logs the employees-loaded count (diagnostic for "is Sheets even connected")', lines.some((l) => /no employee matched .* among \d+ employees loaded/.test(l)));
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
