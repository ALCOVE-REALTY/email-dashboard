// Attendance & Payroll (WI) - Late/Grace/OT Phase 5 (ROADMAP C23): the
// new report tabs (Late & Grace / Overtime / Working hours) -
// reportsService.js's 3 new functions + their CSV builders + the 6 new
// server routes (view + export each), server-route-backed exactly like
// the existing Attendance Report (never client-computed). Fully
// deterministic - attendanceEngine.evalRange and ruleVersionEngine.policyOf
// are stubbed for controlled day fixtures, same convention as
// check-attendance-payroll-phase4.js's own comp-off gap-fix block (a real
// punch is server-timestamped to the actual current moment, so testing
// report row-shaping/scoping logic needs a controlled fake day list
// instead of real punches).
// Run with `node scripts/check-attendance-payroll-late-grace-ot-reports.js`.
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
      return layer.route.stack[0].handle;
    }
  }
  throw new Error('Route not found: ' + method.toUpperCase() + ' ' + routePath);
}
function fakeRes() {
  const res = {
    statusCode: 200, _json: null, _raw: null, _contentType: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this._json = body; return this; },
    send(body) { this._raw = body; return this; },
    setHeader(name, value) { if (name === 'Content-Type') this._contentType = value; return this; }
  };
  return res;
}
async function callRoute(router, method, routePath, { query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json, _raw: res._raw, _contentType: res._contentType };
}

const DEPT_A = 'LGReportDeptA';
const DEPT_B = 'LGReportDeptB';
const FAKE_EMPLOYEES = [
  { employeeId: 'LG1', name: 'Late Grace Tester One', department: DEPT_A, status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'LG2', name: 'Late Grace Tester Two', department: DEPT_B, status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'LGHOD', name: 'Late Grace Hod Tester', department: DEPT_A, status: 'ACTIVE', email: 'lghod@lg-report-test.local', emailPersonal: '' }
];
const D1 = '2031-02-03';
const D2 = '2031-02-04';
const D3 = '2031-02-05';

// LG1: a late day (D1, lateMark+grace-window attempt), an OT+comp-off day
// (D2). LG2: a plain on-time, no-OT day (D3) - should never appear in the
// Late & Grace or Overtime reports, only in Working hours.
const FAKE_DAYS = {
  LG1: [
    { date: D1, status: 'P', work: 9, late: true, lateMin: 12, grace: false, lateMark: true, graceAttempts: 1, veryLate: false, ot: 0, co: 0, coWhy: '', shiftCode: 'S1', inM: 492, outM: 1032, reqOut: 1020 },
    { date: D2, status: 'P', work: 10, late: false, lateMin: 0, grace: true, lateMark: false, graceAttempts: 2, veryLate: false, ot: 1.5, co: 0.5, coWhy: 'OT after required completion: 1.5h', shiftCode: 'HO1', inM: 560, outM: 1230, reqOut: 1070 }
  ],
  LG2: [
    { date: D3, status: 'P', work: 8, late: false, lateMin: 0, grace: false, lateMark: false, graceAttempts: 0, veryLate: false, ot: 0, co: 0, coWhy: '', shiftCode: 'HO1', inM: 540, outM: 1020, reqOut: 1020 }
  ]
};
const FAKE_POLICY = { latePer: 3, pxLop: 1 };

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const punchService = require('../src/attendancePayroll/punchService');
  const reportsService = require('../src/attendancePayroll/reportsService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  const origEvalRange = attendanceEngine.evalRange;
  const origPolicyOf = ruleVersionEngine.policyOf;
  const origListVersions = ruleVersionEngine.listVersions;
  const origLeaveListRecords = leaveRequestService.listRecords;
  const origPunchListRecords = punchService.listRecords;

  attendanceEngine.evalRange = async (empCode) => (FAKE_DAYS[empCode] || []).map((d) => Object.assign({}, d));
  ruleVersionEngine.policyOf = async () => Object.assign({}, FAKE_POLICY);
  ruleVersionEngine.listVersions = async () => [];
  leaveRequestService.listRecords = async () => [];
  punchService.listRecords = async () => [];

  try {
    await sectionAccessService.upsertAccess({ email: 'lgfull@lg-report-test.local', permission: 'Full access', active: true, by: 'owner@test.local' });
    await sectionAccessService.upsertAccess({ email: 'lghod@lg-report-test.local', permission: 'Approvals only', active: true, by: 'owner@test.local' });
    const FULL = { fullAccess: true, hrEmail: 'lgfull@lg-report-test.local' };
    const HOD_DEPT_A = { fullAccess: false, hrEmail: 'lghod@lg-report-test.local' };
    const filtersBoth = { from: D1, to: D3 };

    console.log('='.repeat(70));
    console.log('Late/Grace/OT Phase 5 (ROADMAP C23) - reportsService.lateGraceReportData/overtimeReportData/workingHoursReportData');
    console.log('='.repeat(70));

    await checkAsync('lateGraceReportData: only late/grace/veryLate days appear, on-time days (LG2) never do', async () => {
      const data = await reportsService.lateGraceReportData(filtersBoth, FULL);
      const codes = data.dailyRows.map((r) => r.empCode + '|' + r.date);
      return data.dailyRows.length === 2 && codes.includes('LG1|' + D1) && codes.includes('LG1|' + D2) && !codes.includes('LG2|' + D3);
    });
    await checkAsync('lateGraceReportData: the late row carries lateMin/lateMark, the grace row carries grace + graceAttempts=2 (cumulative, not re-derived)', async () => {
      const data = await reportsService.lateGraceReportData(filtersBoth, FULL);
      const lateRow = data.dailyRows.find((r) => r.date === D1);
      const graceRow = data.dailyRows.find((r) => r.date === D2);
      return lateRow.lateMin === 12 && lateRow.lateMark === true && lateRow.grace === false
        && graceRow.grace === true && graceRow.graceAttempts === 2 && graceRow.lateMark === false;
    });
    await checkAsync('lateGraceReportData: per-employee summary exposes lateDed (the newly-added summ() field) alongside lateMarks/graceUsed', async () => {
      const data = await reportsService.lateGraceReportData(filtersBoth, FULL);
      const lg1 = data.employees.find((e) => e.empCode === 'LG1');
      return lg1 && lg1.lateMarks === 1 && lg1.graceUsed === 1 && typeof lg1.lateDed === 'number';
    });
    await checkAsync('lateGraceReportData: a department-scoped HOD (DEPT_A) sees LG1 but never LG2 (a different department)', async () => {
      const data = await reportsService.lateGraceReportData(filtersBoth, HOD_DEPT_A);
      return data.employees.some((e) => e.empCode === 'LG1') && !data.employees.some((e) => e.empCode === 'LG2');
    });
    await checkAsync('lateGraceReportCsv: header + one row per daily entry', async () => {
      const data = await reportsService.lateGraceReportData(filtersBoth, FULL);
      const csv = reportsService.lateGraceReportCsv(data.dailyRows);
      const lines = csv.split('\n');
      return lines[0].includes('Grace attempts') && lines.length === data.dailyRows.length + 1;
    });

    await checkAsync('overtimeReportData: only the OT day (D2) appears, D1 (ot=0) does not', async () => {
      const data = await reportsService.overtimeReportData(filtersBoth, FULL);
      return data.dailyRows.length === 1 && data.dailyRows[0].date === D2 && data.dailyRows[0].otHrs === 1.5 && data.dailyRows[0].coEarned === 0.5;
    });
    await checkAsync('overtimeReportData: per-employee summary totals OT hours and comp-off earned', async () => {
      const data = await reportsService.overtimeReportData(filtersBoth, FULL);
      const lg1 = data.employees.find((e) => e.empCode === 'LG1');
      return lg1.totalOtHrs === 1.5 && lg1.totalCoEarned === 0.5;
    });
    await checkAsync('overtimeReportCsv: header + one row per daily entry', async () => {
      const data = await reportsService.overtimeReportData(filtersBoth, FULL);
      const csv = reportsService.overtimeReportCsv(data.dailyRows);
      return csv.split('\n').length === data.dailyRows.length + 1;
    });

    await checkAsync('workingHoursReportData: every worked day (all 3 fixture days, including LG2\'s on-time day) appears with requiredOut/status/metRequired', async () => {
      const data = await reportsService.workingHoursReportData(filtersBoth, FULL);
      const lg2Row = data.dailyRows.find((r) => r.empCode === 'LG2' && r.date === D3);
      return data.dailyRows.length === 3 && Boolean(lg2Row) && lg2Row.workedHrs === 8 && lg2Row.metRequired === true && lg2Row.requiredOut === '17:00';
    });
    await checkAsync('workingHoursReportData: per-employee summary totals worked hours across both of LG1\'s days (9 + 10 = 19)', async () => {
      const data = await reportsService.workingHoursReportData(filtersBoth, FULL);
      const lg1 = data.employees.find((e) => e.empCode === 'LG1');
      return lg1.totalWorkedHrs === 19;
    });
    await checkAsync('workingHoursReportCsv: header + one row per daily entry', async () => {
      const data = await reportsService.workingHoursReportData(filtersBoth, FULL);
      const csv = reportsService.workingHoursReportCsv(data.dailyRows);
      return csv.split('\n').length === data.dailyRows.length + 1;
    });

    console.log('='.repeat(70));
    console.log('Late/Grace/OT Phase 5 (ROADMAP C23) - the 6 new routes (view + export x3), gated on apReports, same filter/scope plumbing as Attendance Report');
    console.log('='.repeat(70));

    await checkAsync('GET /reports/late-grace - missing from/to returns 400, not a crash', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/late-grace', { email: 'lgfull@lg-report-test.local', query: {} });
      return res.status === 400;
    });
    await checkAsync('GET /reports/late-grace - Full access sees both employees\' late/grace rows', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/late-grace', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res.body.ok === true && res.body.dailyRows.length === 2;
    });
    await checkAsync('GET /reports/late-grace - a department-scoped HOD never sees LG2 (a different department) even if asked for', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/late-grace', { email: 'lghod@lg-report-test.local', query: { from: D1, to: D3, empCodes: 'LG1,LG2' } });
      return res.status === 200 && !res.body.dailyRows.some((r) => r.empCode === 'LG2');
    });
    await checkAsync('GET /reports/late-grace/export - real CSV, Content-Type text/csv', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/late-grace/export', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res._contentType === 'text/csv' && typeof res._raw === 'string' && res._raw.includes('Grace attempts');
    });

    await checkAsync('GET /reports/overtime - Full access sees the one OT day', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/overtime', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res.body.dailyRows.length === 1 && res.body.dailyRows[0].otHrs === 1.5;
    });
    await checkAsync('GET /reports/overtime/export - real CSV, Content-Type text/csv', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/overtime/export', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res._contentType === 'text/csv' && res._raw.includes('OT hours');
    });

    await checkAsync('GET /reports/working-hours - Full access sees all 3 worked days', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/working-hours', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res.body.dailyRows.length === 3;
    });
    await checkAsync('GET /reports/working-hours/export - real CSV, Content-Type text/csv', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/reports/working-hours/export', { email: 'lgfull@lg-report-test.local', query: { from: D1, to: D3 } });
      return res.status === 200 && res._contentType === 'text/csv' && res._raw.includes('Required OUT');
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    attendanceEngine.evalRange = origEvalRange;
    ruleVersionEngine.policyOf = origPolicyOf;
    ruleVersionEngine.listVersions = origListVersions;
    leaveRequestService.listRecords = origLeaveListRecords;
    punchService.listRecords = origPunchListRecords;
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
