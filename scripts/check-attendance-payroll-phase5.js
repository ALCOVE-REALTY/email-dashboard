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

const RP_DEPT = 'ReportsPhase5Dept';
const RP_OTHER_DEPT = 'ReportsPhase5OtherDept';
const RP_TEAM_IDS = Array.from({ length: 12 }, (_, i) => 'RP' + (i + 1));
const FAKE_EMPLOYEES = [
  { employeeId: 'OV1', name: 'Overview Tester One', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'OV2', name: 'Overview Tester Two', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'RPHOD', name: 'Reports Hod Tester', department: RP_DEPT, status: 'ACTIVE', email: 'rphod@ap-phase5-test.local', emailPersonal: '', hodEmpCode: '' },
  // hodEmpCode (2026-12 employee-wise HOD redesign) - each team member's own
  // Employee Data "HOD-1 ID" is RPHOD; this is a per-EMPLOYEE fact, never a
  // whole-department one (RPX shares no hodEmpCode with RPHOD despite being
  // in a different department anyway, kept that way so a stray department-
  // name-based scope check would fail loudly instead of silently passing).
  ...RP_TEAM_IDS.map((id, i) => ({ employeeId: id, name: 'Reports Team Member ' + (i + 1), department: RP_DEPT, status: 'ACTIVE', email: '', emailPersonal: '', hodEmpCode: 'RPHOD' })),
  { employeeId: 'RPX', name: 'Reports Outsider', department: RP_OTHER_DEPT, status: 'ACTIVE', email: '', emailPersonal: '', hodEmpCode: '' },
  // "Active data" source rule (2026-12, direct instruction) - an exited
  // employee whose OWN past request must still show in the report (tagged
  // Inactive, never deleted) but must NEVER appear in any picker.
  { employeeId: 'RPINACTIVE', name: 'Reports Exited Tester', department: RP_OTHER_DEPT, status: 'INACTIVE', email: '', emailPersonal: '', hodEmpCode: '' }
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
    await checkAsync('GET /audit - View only (apAudit removed, 2026-12, Owner/Full only now) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/audit', { email: 'viewonly-p5@test.local' })).status === 403);
    await checkAsync('GET /audit - Approvals only (no apAudit in its list) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/audit', { email: 'approvals-p5@test.local' })).status === 403);

    console.log('='.repeat(70));
    console.log('Reports - Request Report (2026-12): ODR type, multi-select, CSV export, HOD team-only scoping');
    console.log('='.repeat(70));
    for (const id of RP_TEAM_IDS.concat(['RPX'])) {
      await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: id, policyCode: 'HO', by: 'owner@test.local' });
    }
    const leaveService = require('../src/attendancePayroll/leaveService');
    await leaveService.creditLedger({ empCode: 'RP1', type: 'PL', days: 5, by: 'owner@test.local' });
    await leaveService.creditLedger({ empCode: 'RP2', type: 'PL', days: 5, by: 'owner@test.local' });
    await leaveService.creditLedger({ empCode: 'RPX', type: 'PL', days: 5, by: 'owner@test.local' });
    const rp1Req = await leaveRequestService.createRequest({ empCode: 'RP1', type: 'PL', from: EFF, to: EFF, reason: 'RP1 leave' });
    if (!rp1Req.ok) throw new Error('fixture setup failed (RP1 leave): ' + rp1Req.error);
    const rp2Req = await leaveRequestService.createRequest({ empCode: 'RP2', type: 'PL', from: EFF, to: EFF, reason: 'RP2 leave' });
    if (!rp2Req.ok) throw new Error('fixture setup failed (RP2 leave): ' + rp2Req.error);
    await leaveRequestService.decideRequest(rp2Req.record.id, 'Approved', 'owner@test.local');
    const rp3Req = await leaveRequestService.createRequest({ empCode: 'RP3', type: 'WFH', from: EFF, to: EFF, reason: 'RP3 wfh', workPlan: 'x' });
    if (!rp3Req.ok) throw new Error('fixture setup failed (RP3 wfh): ' + rp3Req.error);
    const rp4Req = await outdoorRequestService.createRequest({ empCode: 'RP4', from: EFF, to: EFF, duty: 'Official', place: 'Court', reason: 'RP4 od' });
    if (!rp4Req.ok) throw new Error('fixture setup failed (RP4 od): ' + rp4Req.error);
    const rp5Req = await outdoorRequestService.createRequest({ empCode: 'RP5', from: EFF, to: EFF, duty: 'Official', place: 'Bank', reason: 'RP5 od' });
    if (!rp5Req.ok) throw new Error('fixture setup failed (RP5 od): ' + rp5Req.error);
    const rpxReq = await leaveRequestService.createRequest({ empCode: 'RPX', type: 'PL', from: EFF, to: EFF, reason: 'RPX leave (outsider)' });
    if (!rpxReq.ok) throw new Error('fixture setup failed (RPX leave): ' + rpxReq.error);
    // RPINACTIVE's request was made while they were still active - the
    // record itself never changes, only their CURRENT status (read fresh
    // from Employee Data at report time) should ever show as Inactive.
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'RPINACTIVE', policyCode: 'HO', by: 'owner@test.local' });
    await leaveService.creditLedger({ empCode: 'RPINACTIVE', type: 'PL', days: 5, by: 'owner@test.local' });
    const rpInactiveReq = await leaveRequestService.createRequest({ empCode: 'RPINACTIVE', type: 'PL', from: EFF, to: EFF, reason: 'RPINACTIVE leave (now exited)' });
    if (!rpInactiveReq.ok) throw new Error('fixture setup failed (RPINACTIVE leave): ' + rpInactiveReq.error);
    await sectionAccessService.upsertAccess({ email: 'rphod@ap-phase5-test.local', permission: 'Approvals only', active: true, by: 'owner@test.local' });
    await sectionAccessService.upsertAccess({ email: 'repfull-p5@test.local', permission: 'Full access', active: true, by: 'owner@test.local' });

    await checkAsync('resolveHodTeamEmpCodes(rphod) resolves exactly the 12 RP team members, excluding RPHOD itself and the outsider RPX', async () => {
      const team = await reportsService.resolveHodTeamEmpCodes('rphod@ap-phase5-test.local');
      return team.length === 12 && RP_TEAM_IDS.every((id) => team.includes(id)) && !team.includes('RPHOD') && !team.includes('RPX');
    });
    await checkAsync('GET /reports/requests - ODApply type filter returns exactly the 2 outdoor-duty records (RP4/RP5), never a leave/WFH row', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'repfull-p5@test.local', query: { type: 'ODApply', status: 'All', empCodes: RP_TEAM_IDS.join(',') } });
      return res.body.ok && res.body.items.length === 2 && res.body.items.every((r) => r.type === 'ODApply') &&
        res.body.items.some((r) => r.empCode === 'RP4') && res.body.items.some((r) => r.empCode === 'RP5');
    });
    await checkAsync('GET /reports/requests - multi-select with all 12 RP team members selected returns exactly their 5 real records (RP1/RP2/RP3/RP4/RP5), nothing from RPX', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'repfull-p5@test.local', query: { type: 'All', status: 'All', empCodes: RP_TEAM_IDS.join(',') } });
      return res.body.ok && res.body.items.length === 5 && res.body.items.every((r) => RP_TEAM_IDS.includes(r.empCode));
    });
    await checkAsync('GET /reports/requests/export - CSV export respects the exact same active filters as the JSON listing (same row count, one CSV line per row plus a header)', async () => {
      const jsonRes = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'repfull-p5@test.local', query: { type: 'All', status: 'All', empCodes: RP_TEAM_IDS.join(',') } });
      const rows = await reportsService.listRequestReport({ type: 'All', status: 'All', empCodes: RP_TEAM_IDS }, { fullAccess: true });
      const csv = reportsService.requestReportCsv(rows);
      const lines = csv.split('\n');
      return jsonRes.body.items.length === 5 && lines.length === 5 + 1 && lines[0] === 'Type,Employee Code,Employee Name,Employee Status,From,To,Days,Status,Reason,Applied On';
    });
    await checkAsync('GET /reports/requests - RPINACTIVE\'s own past request still appears (never deleted), tagged empStatus=INACTIVE (their CURRENT real status, not a snapshot)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'repfull-p5@test.local', query: { type: 'All', status: 'All', empCodes: 'RPINACTIVE' } });
      return res.body.ok && res.body.items.length === 1 && res.body.items[0].empCode === 'RPINACTIVE' && res.body.items[0].empStatus === 'INACTIVE';
    });
    await checkAsync('requestReportCsv includes the Employee Status column value for RPINACTIVE\'s row', async () => {
      const rows = await reportsService.listRequestReport({ type: 'All', status: 'All', empCodes: ['RPINACTIVE'] }, { fullAccess: true });
      const csv = reportsService.requestReportCsv(rows);
      return csv.split('\n')[1].includes(',INACTIVE,');
    });
    await checkAsync('"Active data" source rule - GET /employees-lite never includes an INACTIVE employee (RPINACTIVE excluded from every AP picker)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/employees-lite', { email: 'repfull-p5@test.local' });
      const ids = res.body.items.map((e) => e.employeeId);
      return res.body.ok && !ids.includes('RPINACTIVE') && ids.includes('RPHOD');
    });
    await checkAsync('"Active data" source rule - GET /reports/requests/employees (the Reports page\'s own picker) also never includes RPINACTIVE', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests/employees', { email: 'repfull-p5@test.local' });
      const ids = res.body.employees.map((e) => e.employeeId);
      return res.body.ok && !ids.includes('RPINACTIVE');
    });
    await checkAsync('GET /reports/requests - a HOD (Approvals only, resolves via hodService - employee-wise HOD-1 ID) sees ONLY their own team\'s records, never the outsider RPX\'s, even when RPX is explicitly included in empCodes', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'rphod@ap-phase5-test.local', query: { type: 'All', status: 'All', empCodes: RP_TEAM_IDS.concat(['RPX']).join(',') } });
      return res.body.ok && res.body.items.length === 5 && !res.body.items.some((r) => r.empCode === 'RPX');
    });
    await checkAsync('GET /reports/requests - a Full access caller sees RPX\'s record too (never team-restricted)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests', { email: 'repfull-p5@test.local', query: { type: 'All', status: 'All' } });
      return res.body.ok && res.body.items.some((r) => r.empCode === 'RPX');
    });
    await checkAsync('GET /reports/requests/employees - a HOD only sees their own 12 team members in the picker list, never RPX or themselves', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests/employees', { email: 'rphod@ap-phase5-test.local' });
      const ids = res.body.employees.map((e) => e.employeeId);
      return res.body.ok && res.body.fullAccess === false && ids.length === 12 && RP_TEAM_IDS.every((id) => ids.includes(id)) && !ids.includes('RPHOD') && !ids.includes('RPX');
    });
    await checkAsync('GET /reports/requests/employees - a Full access caller sees every active employee, including RPX and RPHOD', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/requests/employees', { email: 'repfull-p5@test.local' });
      const ids = res.body.employees.map((e) => e.employeeId);
      return res.body.ok && res.body.fullAccess === true && ids.includes('RPX') && ids.includes('RPHOD');
    });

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
