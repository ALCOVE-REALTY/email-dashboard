// Attendance & Payroll (WI) - Setup status card (2026-12, pilot-blocking
// task 3). Fully deterministic, zero Claude API calls, zero real
// Sheets/Drive calls. Run with `node scripts/check-attendance-payroll-setup-status.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

// Self-provide a test-only key (2026-12, root-caused after this suite flaked
// in the full gate - see scripts/flaky-tests.md's entry for this file,
// 2026-12-16T07:20:02.042Z) - a git worktree does not inherit untracked
// files like .env.local from the main checkout, so AP_FACE_ENCRYPTION_KEY
// can be missing here even though this suite's own faces/2-of-2 assertions
// call the real faceTemplateService.registerFace (which needs it for
// AES-256-GCM template encryption). Matches the same ||= convention already
// used by check-attendance-payroll-phase2.js, check-attendance-payroll-
// phase3.js, check-attendance-payroll-sface-verify.js, check-attendance-
// payroll-console-write-bridge.js and check-attendance-payroll-bridge.js.
process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-setup-status-suite';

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
  return {
    statusCode: 200, _json: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; }
  };
}
async function callRoute(router, method, routePath, { query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'SS1', name: 'Setup Status Tester One', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'SS2', name: 'Setup Status Tester Two', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  // Deliberately INACTIVE - must never inflate totalActive, faces.registered,
  // or shiftAssignments.assigned even if a face/assignment exists for them
  // (an exited employee's old data isn't "pilot readiness" signal).
  { employeeId: 'SSINACTIVE', name: 'Setup Status Exited Tester', department: 'Finance', status: 'INACTIVE', contactNumber: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const leaveService = require('../src/attendancePayroll/leaveService');
  const setupStatusService = require('../src/attendancePayroll/setupStatusService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  try {
    const EFF = payCycleService.currentCycleStartYmd();

    console.log('='.repeat(70));
    console.log('setupStatusService.todayStatus - starts at zero, never fabricates leave-opening-balance');
    console.log('='.repeat(70));
    await checkAsync('with nothing set up yet: 0 locations (not ok), 0/2 faces, 0/2 assignments, 0/2 leave opening balance', async () => {
      const s = await setupStatusService.todayStatus();
      return s.officeLocations.count === 0 && s.officeLocations.ok === false &&
        s.faces.registered === 0 && s.faces.totalActive === 2 &&
        s.shiftAssignments.assigned === 0 && s.shiftAssignments.totalActive === 2 &&
        s.leaveOpeningBalance.tracked === true && s.leaveOpeningBalance.set === 0 && s.leaveOpeningBalance.totalActive === 2;
    });

    await officeLocationService.upsertLocation({ name: 'HO', lat: 22.5, lng: 88.3, radiusM: 100, by: 'owner@test.local' });
    await checkAsync('one office location added -> officeLocations.count=1, ok=true', async () => {
      const s = await setupStatusService.todayStatus();
      return s.officeLocations.count === 1 && s.officeLocations.ok === true;
    });

    const DESC_SS1 = new Array(128).fill(0).map((_, i) => i * 0.001);
    const DESC_SSINACTIVE = new Array(128).fill(0).map((_, i) => 1 - i * 0.001);
    await faceTemplateService.registerFace({ empCode: 'SS1', descriptor: DESC_SS1, quality: 90, consent: true, registeredBy: 'owner@test.local', source: 'test' });
    await faceTemplateService.registerFace({ empCode: 'SSINACTIVE', descriptor: DESC_SSINACTIVE, quality: 90, consent: true, registeredBy: 'owner@test.local', source: 'test' });
    await checkAsync('SS1 (active) face registered counts; SSINACTIVE\'s own face never inflates the active count', async () => {
      const s = await setupStatusService.todayStatus();
      return s.faces.registered === 1 && s.faces.totalActive === 2;
    });

    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SS1', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SSINACTIVE', policyCode: 'HO', by: 'owner@test.local' });
    await checkAsync('SS1 (active) assignment counts; SSINACTIVE\'s own assignment never inflates the active count', async () => {
      const s = await setupStatusService.todayStatus();
      return s.shiftAssignments.assigned === 1 && s.shiftAssignments.totalActive === 2;
    });

    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SS2', policyCode: 'HO', by: 'owner@test.local' });
    await checkAsync('both active employees assigned -> assigned=2 of totalActive=2', async () => {
      const s = await setupStatusService.todayStatus();
      return s.shiftAssignments.assigned === 2 && s.shiftAssignments.totalActive === 2;
    });

    await leaveService.creditLedger({ empCode: 'SS1', type: 'PL', days: 15, remark: 'test', by: 'owner@test.local' });
    await leaveService.creditLedger({ empCode: 'SSINACTIVE', type: 'PL', days: 15, remark: 'test', by: 'owner@test.local' });
    await checkAsync('leaveOpeningBalance: SS1 (active) ledger entry counts; SSINACTIVE\'s own entry never inflates the active count', async () => {
      const s = await setupStatusService.todayStatus();
      return s.leaveOpeningBalance.tracked === true && s.leaveOpeningBalance.set === 1 && s.leaveOpeningBalance.totalActive === 2;
    });

    console.log('='.repeat(70));
    console.log('Route - GET /setup-status gating (apSetup: Owner/Full access only, same posture as apHods/apShifts/apLocations)');
    console.log('='.repeat(70));
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-ss@ap-setup-status-test.local';
    await sectionAccessService.upsertAccess({ email: 'full-ss@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'viewonly-ss@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'approvals-ss@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'payroll-ss@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });
    try {
      await checkAsync('GET /setup-status - Owner gets through with a real status payload', async () => {
        const res = await callRoute(attendancePayrollRoutes, 'get', '/setup-status', { email: process.env.AP_OWNER_EMAIL });
        return res.status !== 403 && res.body.ok === true && typeof res.body.status.officeLocations.count === 'number';
      });
      await checkAsync('GET /setup-status - Full access gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/setup-status', { email: 'full-ss@test.local' })).status !== 403);
      await checkAsync('GET /setup-status - View only gets 403 (apSetup not in its view list)', async () => (await callRoute(attendancePayrollRoutes, 'get', '/setup-status', { email: 'viewonly-ss@test.local' })).status === 403);
      await checkAsync('GET /setup-status - Approvals only gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/setup-status', { email: 'approvals-ss@test.local' })).status === 403);
      await checkAsync('GET /setup-status - Payroll only gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/setup-status', { email: 'payroll-ss@test.local' })).status === 403);
    } finally {
      if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
    }
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
  }

  console.log('='.repeat(70));
  console.log('RESULT:', pass, 'passed,', fail, 'failed');
  if (failures.length) { console.log('Failures:', failures.join(' | ')); process.exitCode = 1; }
}

main().catch((err) => { console.error('Fatal error:', err); process.exitCode = 1; })
  .finally(() => process.exit(fail ? 1 : 0));
