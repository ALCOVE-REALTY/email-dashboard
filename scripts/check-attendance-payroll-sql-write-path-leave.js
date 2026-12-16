// Attendance & Payroll (WI) - SQL write-path wiring, leave/WFH requests
// (2026-12, pilot source-of-truth round). Covers
// leaveRequestService.js's new ap_leave_requests/pilot_ap_leave_requests
// mirror writes (createRequest/decideRequest/cancelRequest/
// resubmitRequest) and the daily-attendance recompute trigger fired only
// on decideRequest: strictly AP_PILOT_MODE-gated (zero behavior change
// when unset), the SQL mirror row carries the SAME id as the real
// (KV-backed) record via apLeaveRequestsSqlService's new idOverride
// parameter, a SQL failure fails the WHOLE write (no silent loss - same
// rule as the punch-save wiring), and a recompute failure never fails the
// decision itself (fire-and-forget, logged). Fully deterministic -
// apLeaveRequestsSqlService and apDailyAttendanceRecomputeService are
// both stubbed here (same convention as
// check-attendance-payroll-sql-write-path-punch.js stubs
// apPunchesSqlService/apDailyAttendanceRecomputeService) - this suite is
// about the WIRING, not a real MySQL round trip (that's
// check-attendance-payroll-sql-leave-requests.js, real-SQL-only,
// separate). Run with
// `node scripts/check-attendance-payroll-sql-write-path-leave.js`.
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
  { employeeId: 'WL1', name: 'Write Path Leave Test Employee', department: 'WLDept', status: 'ACTIVE', contactNumber: '9830003001' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const origPilotMode = process.env.AP_PILOT_MODE;
  delete process.env.AP_PILOT_MODE;

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const apLeaveRequestsSqlService = require('../src/attendancePayroll/sql/apLeaveRequestsSqlService');
  const apDailyAttendanceRecomputeService = require('../src/attendancePayroll/sql/apDailyAttendanceRecomputeService');

  const origSqlCreate = apLeaveRequestsSqlService.createRequest;
  const origSqlDecide = apLeaveRequestsSqlService.decideRequest;
  const origSqlCancel = apLeaveRequestsSqlService.cancelRequest;
  const origSqlResubmit = apLeaveRequestsSqlService.resubmitRequest;
  const origOnLeaveOrOutdoorDecided = apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided;

  let createCalls = [];
  let decideCalls = [];
  let cancelCalls = [];
  let resubmitCalls = [];
  let recomputeCalls = [];
  let createShouldThrow = false;
  let decideShouldThrow = false;
  let cancelShouldThrow = false;
  let resubmitShouldThrow = false;
  let recomputeShouldThrow = false;

  apLeaveRequestsSqlService.createRequest = async (opts, checkSource) => {
    createCalls.push({ opts, checkSource });
    if (createShouldThrow) throw new Error('simulated SQL failure (create)');
    return { ok: true, record: null };
  };
  apLeaveRequestsSqlService.decideRequest = async (id, decision, by) => {
    decideCalls.push({ id, decision, by });
    if (decideShouldThrow) throw new Error('simulated SQL failure (decide)');
    return { ok: true, record: null };
  };
  apLeaveRequestsSqlService.cancelRequest = async (id, by) => {
    cancelCalls.push({ id, by });
    if (cancelShouldThrow) throw new Error('simulated SQL failure (cancel)');
    return { ok: true, record: null };
  };
  apLeaveRequestsSqlService.resubmitRequest = async (id, by) => {
    resubmitCalls.push({ id, by });
    if (resubmitShouldThrow) throw new Error('simulated SQL failure (resubmit)');
    return { ok: true, record: null };
  };
  apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided = async (record, checkSource) => {
    recomputeCalls.push({ record, checkSource });
    if (recomputeShouldThrow) throw new Error('simulated recompute failure');
    return [];
  };

  function resetCalls() {
    createCalls = []; decideCalls = []; cancelCalls = []; resubmitCalls = []; recomputeCalls = [];
    createShouldThrow = false; decideShouldThrow = false; cancelShouldThrow = false; resubmitShouldThrow = false; recomputeShouldThrow = false;
  }

  const origConsoleError = console.error;
  let loggedErrors = [];
  console.error = (...args) => { loggedErrors.push(args.map(String).join(' ')); };

  try {
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'WL1', policyCode: 'HO', by: 'owner@test.local' });

    // WFH deliberately used throughout (not PL/ML/BL/CO) - it is NOT in
    // leaveRequestService's BALANCE_CHECKED_TYPES, so no leave-balance
    // fixture/accrual setup is needed to exercise the wiring itself.
    function nextDateForWeekday(weekday, afterYmd) {
      let d = new Date(afterYmd + 'T00:00:00');
      while (d.getDay() !== weekday) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      return payCycleService.ymd(d);
    }
    const ANCHOR = '2031-01-01'; // far future - never in a closed pay cycle during this test run
    const MON = nextDateForWeekday(1, ANCHOR); // a Monday, a real working day for HO1
    function addDays(ymd, n) {
      const d = new Date(ymd + 'T00:00:00');
      return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
    }

    console.log('='.repeat(70));
    console.log('SQL write-path wiring - leave/WFH requests (AP_PILOT_MODE gated)');
    console.log('='.repeat(70));

    let pendingId;
    await checkAsync('AP_PILOT_MODE unset (default) - createRequest succeeds and NEVER calls the SQL mirror write (zero behavior change)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: MON, to: MON, workPlan: 'Remote work', by: 'WL1' });
      return r.ok === true && createCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - createRequest succeeds AND mirrors into the SQL service with the SAME id as the real record', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: MON, to: MON, workPlan: 'Remote work', by: 'WL1' });
      pendingId = r.record && r.record.id;
      return r.ok === true && createCalls.length === 1
        && createCalls[0].opts.idOverride === pendingId
        && createCalls[0].opts.empCode === 'WL1'
        && createCalls[0].checkSource === 'leave-request';
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL mirror-write failure on create fails the WHOLE request (no silent loss)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      createShouldThrow = true;
      const r = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: addDays(MON, 1), to: addDays(MON, 1), workPlan: 'Remote work 2', by: 'WL1' });
      return r.ok === false && /try again/i.test(r.error);
    });

    await checkAsync('AP_PILOT_MODE=1 - decideRequest(Approved) mirrors the decision AND triggers a daily-attendance recompute for that date range', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await leaveRequestService.decideRequest(pendingId, 'Approved', 'hr@test.local');
      return r.ok === true
        && decideCalls.length === 1 && decideCalls[0].id === pendingId && decideCalls[0].decision === 'Approved'
        && recomputeCalls.length === 1 && recomputeCalls[0].record.empCode === 'WL1' && recomputeCalls[0].checkSource === 'leave-decide';
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL mirror-write failure on decide fails the WHOLE decision and never reaches recompute', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r0 = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: addDays(MON, 2), to: addDays(MON, 2), workPlan: 'Remote work 3', by: 'WL1' });
      resetCalls();
      decideShouldThrow = true;
      const r = await leaveRequestService.decideRequest(r0.record.id, 'Approved', 'hr@test.local');
      return r.ok === false && /try again/i.test(r.error) && recomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - a recompute failure after decide does NOT fail the decision itself (fire-and-forget, logged)', async () => {
      process.env.AP_PILOT_MODE = '1';
      const r0 = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: addDays(MON, 3), to: addDays(MON, 3), workPlan: 'Remote work 4', by: 'WL1' });
      resetCalls();
      recomputeShouldThrow = true;
      loggedErrors = [];
      const r = await leaveRequestService.decideRequest(r0.record.id, 'Approved', 'hr@test.local');
      await new Promise((res) => setTimeout(res, 20));
      return r.ok === true && loggedErrors.some((l) => /recompute failed/i.test(l));
    });

    await checkAsync('AP_PILOT_MODE=1 - cancelRequest mirrors the cancellation (no recompute - a Pending request never affected attendance)', async () => {
      process.env.AP_PILOT_MODE = '1';
      const r0 = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: addDays(MON, 4), to: addDays(MON, 4), workPlan: 'Remote work 5', by: 'WL1' });
      resetCalls();
      const r = await leaveRequestService.cancelRequest(r0.record.id, 'WL1');
      return r.ok === true && cancelCalls.length === 1 && cancelCalls[0].id === r0.record.id && recomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - resubmitRequest mirrors back to Pending', async () => {
      process.env.AP_PILOT_MODE = '1';
      const r0 = await leaveRequestService.createRequest({ empCode: 'WL1', type: 'WFH', from: addDays(MON, 7), to: addDays(MON, 7), workPlan: 'Remote work 6', by: 'WL1' });
      await leaveRequestService.decideRequest(r0.record.id, 'Rejected', 'hr@test.local');
      resetCalls();
      const r = await leaveRequestService.resubmitRequest(r0.record.id, 'WL1');
      return r.ok === true && resubmitCalls.length === 1 && resubmitCalls[0].id === r0.record.id;
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    apLeaveRequestsSqlService.createRequest = origSqlCreate;
    apLeaveRequestsSqlService.decideRequest = origSqlDecide;
    apLeaveRequestsSqlService.cancelRequest = origSqlCancel;
    apLeaveRequestsSqlService.resubmitRequest = origSqlResubmit;
    apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided = origOnLeaveOrOutdoorDecided;
    console.error = origConsoleError;
    if (origPilotMode === undefined) delete process.env.AP_PILOT_MODE; else process.env.AP_PILOT_MODE = origPilotMode;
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
