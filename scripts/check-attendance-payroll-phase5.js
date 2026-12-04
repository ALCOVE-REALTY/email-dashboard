// Attendance & Payroll (WI) - Phase 5 regression suite: Overview,
// Reports, and the combined Audit Trail. Fully deterministic, zero
// Claude API calls, zero real Sheets/Drive calls.
// Run with `node scripts/check-attendance-payroll-phase5.js`.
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
  return { statusCode: 200, _json: null, status(code) { this.statusCode = code; return this; }, json(obj) { this._json = obj; return this; } };
}
async function callRoute(router, method, routePath, { query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'OV1', name: 'Overview Tester One', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'OV2', name: 'Overview Tester Two', department: 'Finance', status: 'ACTIVE', contactNumber: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const overviewService = require('../src/attendancePayroll/overviewService');
  const reportsService = require('../src/attendancePayroll/reportsService');
  const auditTrailService = require('../src/attendancePayroll/auditTrailService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  try {
    const EFF = payCycleService.currentCycleStartYmd();
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'OV1', policyCode: 'HO', by: 'owner@test.local' });
    // OV2 deliberately left unassigned - overviewService must never
    // guess a status for them (handover's own "no default policy" rule).

    console.log('='.repeat(70));
    console.log('Overview - today\'s summary counts only ASSIGNED employees, pending request counts');
    console.log('='.repeat(70));
    await checkAsync('todaySummary includes OV1 (assigned) but not OV2 (unassigned)', async () => {
      const s = await overviewService.todaySummary();
      return s.totalAssigned === 1 && s.rows.some((r) => r.empCode === 'OV1') && !s.rows.some((r) => r.empCode === 'OV2');
    });
    await checkAsync('pending leave/WFH/outdoor counts reflect real Pending requests', async () => {
      await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'OV2', policyCode: 'HO', by: 'owner@test.local' });
      const leaveService = require('../src/attendancePayroll/leaveService');
      await leaveService.creditLedger({ empCode: 'OV2', type: 'PL', days: 5, by: 'owner@test.local' });
      await leaveRequestService.createRequest({ empCode: 'OV2', type: 'PL', from: EFF, to: EFF, reason: 'x' });
      await outdoorRequestService.createRequest({ empCode: 'OV2', from: EFF, to: EFF, duty: 'Official', place: 'Court', reason: 'x' });
      const s = await overviewService.todaySummary();
      return s.pendingLeave === 1 && s.pendingOutdoor === 1;
    });

    console.log('='.repeat(70));
    console.log('Reports - employeeAttendanceReport wraps evalRange + summ correctly');
    console.log('='.repeat(70));
    await checkAsync('a report over a short range returns one day row per date plus a summary', async () => {
      const to = EFF;
      const from = payCycleService.ymd(new Date(new Date(EFF + 'T00:00:00').getTime() - 2 * 86400000));
      const r = await reportsService.employeeAttendanceReport('OV1', from, to);
      return r.empName === 'Overview Tester One' && r.days.length === 3 && typeof r.summary.payable === 'number';
    });

    console.log('='.repeat(70));
    console.log('Audit Trail - aggregates every attendance-payroll-* group, newest first');
    console.log('='.repeat(70));
    await checkAsync('listGroups only returns attendance-payroll-* groups', async () => {
      const groups = await auditTrailService.listGroups();
      return groups.length > 0 && groups.every((g) => g.startsWith('attendance-payroll-'));
    });
    await checkAsync('listCombinedAudit returns entries from more than one real group (departments + leave requests at least)', async () => {
      const items = await auditTrailService.listCombinedAudit({ limit: 500 });
      const groupsSeen = new Set(items.map((e) => e.group));
      return groupsSeen.size >= 2;
    });
    await checkAsync('listCombinedAudit is sorted newest first', async () => {
      const items = await auditTrailService.listCombinedAudit({ limit: 50 });
      for (let i = 1; i < items.length; i++) {
        if (new Date(items[i - 1].at).getTime() < new Date(items[i].at).getTime()) return false;
      }
      return true;
    });
    await checkAsync('listCombinedAudit({group}) filters to exactly that one group', async () => {
      const items = await auditTrailService.listCombinedAudit({ group: 'attendance-payroll-leave-requests', limit: 50 });
      return items.length > 0 && items.every((e) => e.group === 'attendance-payroll-leave-requests');
    });

    console.log('='.repeat(70));
    console.log('Routes - Overview/Reports/Audit gating (handover §2)');
    console.log('='.repeat(70));
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-p5@ap-phase5-test.local';
    await sectionAccessService.upsertAccess({ email: 'viewonly-p5@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'approvals-p5@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await checkAsync('GET /overview - View only (has apOverview) gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/overview', { email: 'viewonly-p5@test.local' })).status !== 403);
    await checkAsync('GET /reports/attendance - Approvals only (has apReports) gets through', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/attendance', { email: 'approvals-p5@test.local', query: { empCode: 'OV1', from: EFF, to: EFF } });
      return res.status !== 403;
    });
    await checkAsync('GET /reports/attendance - missing params returns 400, not a crash', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/attendance', { email: 'viewonly-p5@test.local', query: {} });
      return res.status === 400;
    });
    await checkAsync('GET /audit - View only (has apAudit) gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/audit', { email: 'viewonly-p5@test.local' })).status !== 403);
    await checkAsync('GET /audit - Approvals only (no apAudit in its list) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/audit', { email: 'approvals-p5@test.local' })).status === 403);
    if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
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
