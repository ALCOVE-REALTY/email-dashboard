// Attendance & Payroll (WI) - SQL write-path wiring, the remaining 3
// call sites from the retag's own handoff list (2026-12, pilot
// source-of-truth round): outdoorRequestService.js's new mirror writes
// (createRequest/decideRequest) + recompute trigger, coLedgerService's
// decideCoCredit recompute trigger PLUS (Late/Grace/OT Phase 4 + ROADMAP
// C24, built together, 2026-12) its own comp-off SQL DATA mirror
// (generateCredit-then-decideCredit safety net against
// apCompOffSqlService.js) and its separate SQL AUDIT mirror (every
// comp-off decision must be auditable via v_audit_readable), and ruleVersionEngine.js's
// new recompute trigger on saveShift/savePolicy/setAssignment (bulkAssign
// is covered for free - it only ever calls setAssignment in a loop). Fully
// deterministic - every SQL/recompute function is stubbed here, same
// convention as check-attendance-payroll-sql-write-path-punch.js/-leave.js.
// Run with `node scripts/check-attendance-payroll-sql-write-path-remainder.js`.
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
  { employeeId: 'WR1', name: 'Write Path Remainder Test Employee 1', department: 'WRDept', status: 'ACTIVE', contactNumber: '9830004001' },
  { employeeId: 'WR2', name: 'Write Path Remainder Test Employee 2', department: 'WRDept', status: 'ACTIVE', contactNumber: '9830004002' },
  { employeeId: 'WR3', name: 'Write Path Remainder Test Employee 3', department: 'WRDept', status: 'ACTIVE', contactNumber: '9830004003' }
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
  const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
  const coLedgerService = require('../src/attendancePayroll/coLedgerService');
  const apOutdoorRequestsSqlService = require('../src/attendancePayroll/sql/apOutdoorRequestsSqlService');
  const apDailyAttendanceRecomputeService = require('../src/attendancePayroll/sql/apDailyAttendanceRecomputeService');
  const apCompOffSqlService = require('../src/attendancePayroll/sql/apCompOffSqlService');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');

  const origOutdoorCreate = apOutdoorRequestsSqlService.createRequest;
  const origOutdoorDecide = apOutdoorRequestsSqlService.decideRequest;
  const origOnLeaveOrOutdoorDecided = apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided;
  const origOnCompOffDecided = apDailyAttendanceRecomputeService.onCompOffDecided;
  const origOnRuleVersionChanged = apDailyAttendanceRecomputeService.onRuleVersionChanged;
  const origCoGenerateCredit = apCompOffSqlService.generateCredit;
  const origCoDecideCredit = apCompOffSqlService.decideCredit;
  const origEvalRange = attendanceEngine.evalRange;

  let outdoorCreateCalls = [];
  let outdoorDecideCalls = [];
  let outdoorRecomputeCalls = [];
  let coRecomputeCalls = [];
  let coMirrorGenerateCalls = [];
  let coMirrorDecideCalls = [];
  let ruleVersionRecomputeCalls = [];
  let outdoorCreateShouldThrow = false;
  let outdoorDecideShouldThrow = false;

  apOutdoorRequestsSqlService.createRequest = async (opts, checkSource) => {
    outdoorCreateCalls.push({ opts, checkSource });
    if (outdoorCreateShouldThrow) throw new Error('simulated SQL failure (outdoor create)');
    return { ok: true, record: null };
  };
  apOutdoorRequestsSqlService.decideRequest = async (id, decision, opts) => {
    outdoorDecideCalls.push({ id, decision, opts });
    if (outdoorDecideShouldThrow) throw new Error('simulated SQL failure (outdoor decide)');
    return { ok: true, record: null };
  };
  apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided = async (record, checkSource) => {
    outdoorRecomputeCalls.push({ record, checkSource });
    return [];
  };
  apDailyAttendanceRecomputeService.onCompOffDecided = async (empCode, date, checkSource) => {
    coRecomputeCalls.push({ empCode, date, checkSource });
    return [];
  };
  apDailyAttendanceRecomputeService.onRuleVersionChanged = async (effectiveFrom, empCodes, checkSource) => {
    ruleVersionRecomputeCalls.push({ effectiveFrom, empCodes: empCodes.slice(), checkSource });
    return [];
  };
  apCompOffSqlService.generateCredit = async (opts, checkSource) => {
    coMirrorGenerateCalls.push({ opts, checkSource });
    return { ok: true, record: null };
  };
  apCompOffSqlService.decideCredit = async (empCode, date, decision, by) => {
    coMirrorDecideCalls.push({ empCode, date, decision, by });
    return { ok: true, record: null };
  };
  function resetCalls() {
    outdoorCreateCalls = []; outdoorDecideCalls = []; outdoorRecomputeCalls = [];
    coRecomputeCalls = []; ruleVersionRecomputeCalls = [];
    coMirrorGenerateCalls = []; coMirrorDecideCalls = [];
    outdoorCreateShouldThrow = false; outdoorDecideShouldThrow = false;
  }
  function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

  try {
    function nextDateForWeekday(weekday, afterYmd) {
      let d = new Date(afterYmd + 'T00:00:00');
      while (d.getDay() !== weekday) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      return payCycleService.ymd(d);
    }
    const ANCHOR = '2031-03-01'; // far future - distinct from the leave write-path suite's own anchor, never in a closed pay cycle
    const MON = nextDateForWeekday(1, ANCHOR);
    function addDays(ymd, n) {
      const d = new Date(ymd + 'T00:00:00');
      return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
    }
    const RV_FROM = '2031-04-01'; // a dedicated, far-future rule-version effective date for this suite alone

    console.log('='.repeat(70));
    console.log('SQL write-path wiring - outdoor requests (AP_PILOT_MODE gated)');
    console.log('='.repeat(70));

    let pendingId;
    await checkAsync('AP_PILOT_MODE unset (default) - createRequest succeeds and NEVER calls the SQL mirror write (zero behavior change)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await outdoorRequestService.createRequest({ empCode: 'WR1', from: MON, to: MON, duty: 'Site visit', place: 'Client site', reason: 'Routine', by: 'WR1' });
      return r.ok === true && outdoorCreateCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - createRequest succeeds AND mirrors into the SQL service with the SAME id as the real record', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await outdoorRequestService.createRequest({ empCode: 'WR1', from: MON, to: MON, duty: 'Site visit', place: 'Client site', reason: 'Routine', by: 'WR1' });
      pendingId = r.record && r.record.id;
      return r.ok === true && outdoorCreateCalls.length === 1
        && outdoorCreateCalls[0].opts.idOverride === pendingId
        && outdoorCreateCalls[0].opts.empCode === 'WR1'
        && outdoorCreateCalls[0].checkSource === 'outdoor-request';
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL mirror-write failure on create fails the WHOLE request (no silent loss)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      outdoorCreateShouldThrow = true;
      const r = await outdoorRequestService.createRequest({ empCode: 'WR1', from: addDays(MON, 1), to: addDays(MON, 1), duty: 'Site visit', place: 'Client site', reason: 'Routine 2', by: 'WR1' });
      return r.ok === false && /try again/i.test(r.error);
    });

    await checkAsync('AP_PILOT_MODE=1 - decideRequest(Approved) mirrors apFrom/apTo as approvedFrom/approvedTo AND triggers recompute with the remapped field names', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await outdoorRequestService.decideRequest(pendingId, 'Approved', { by: 'hr@test.local' });
      return r.ok === true
        && outdoorDecideCalls.length === 1 && outdoorDecideCalls[0].id === pendingId && outdoorDecideCalls[0].decision === 'Approved'
        && outdoorDecideCalls[0].opts.approvedFrom === MON && outdoorDecideCalls[0].opts.approvedTo === MON
        && outdoorRecomputeCalls.length === 1 && outdoorRecomputeCalls[0].record.empCode === 'WR1'
        && outdoorRecomputeCalls[0].record.approvedFrom === MON && outdoorRecomputeCalls[0].record.approvedTo === MON
        && outdoorRecomputeCalls[0].checkSource === 'outdoor-decide';
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL mirror-write failure on decide fails the WHOLE decision and never reaches recompute (never calls grantAccess-dependent code past that point)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r0 = await outdoorRequestService.createRequest({ empCode: 'WR1', from: addDays(MON, 2), to: addDays(MON, 2), duty: 'Site visit', place: 'Client site', reason: 'Routine 3', by: 'WR1' });
      resetCalls();
      outdoorDecideShouldThrow = true;
      const r = await outdoorRequestService.decideRequest(r0.record.id, 'Approved', { by: 'hr@test.local' });
      return r.ok === false && /try again/i.test(r.error) && outdoorRecomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - decideRequest(Rejected) also triggers recompute (a day that was pending and is now rejected still needs re-evaluating)', async () => {
      process.env.AP_PILOT_MODE = '1';
      const r0 = await outdoorRequestService.createRequest({ empCode: 'WR1', from: addDays(MON, 3), to: addDays(MON, 3), duty: 'Site visit', place: 'Client site', reason: 'Routine 4', by: 'WR1' });
      resetCalls();
      const r = await outdoorRequestService.decideRequest(r0.record.id, 'Rejected', { by: 'hr@test.local' });
      return r.ok === true && outdoorRecomputeCalls.length === 1 && outdoorRecomputeCalls[0].record.empCode === 'WR1';
    });

    console.log('='.repeat(70));
    console.log('SQL write-path wiring - comp-off decision (recompute trigger)');
    console.log('='.repeat(70));

    await checkAsync('AP_PILOT_MODE unset (default) - decideCoCredit succeeds and NEVER calls the recompute trigger (zero behavior change)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 4), 'Approved', 'hr@test.local');
      return r.ok === true && coRecomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit(Approved) succeeds AND triggers a daily-attendance recompute for that one date', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 5), 'Approved', 'hr@test.local');
      return r.ok === true && coRecomputeCalls.length === 1 && coRecomputeCalls[0].empCode === 'WR1'
        && coRecomputeCalls[0].date === addDays(MON, 5) && coRecomputeCalls[0].checkSource === 'co-decide';
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit(Rejected) also triggers recompute', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 6), 'Rejected', 'hr@test.local');
      return r.ok === true && coRecomputeCalls.length === 1 && coRecomputeCalls[0].empCode === 'WR1';
    });

    console.log('='.repeat(70));
    console.log('SQL write-path wiring - comp-off decision (ROADMAP C24 data mirror: generateCredit-then-decideCredit safety net)');
    console.log('='.repeat(70));

    const CO_MIRROR_DAY = addDays(MON, 7);
    const CO_MIRROR_NO_CREDIT_DAY = addDays(MON, 8);
    const CO_MIRROR_WFH_DAY = addDays(MON, 9);
    attendanceEngine.evalRange = async (empCode, from, to) => {
      if (from === CO_MIRROR_DAY) return [{ date: from, co: 1, coWhy: 'Worked hours on a holiday' }];
      if (from === CO_MIRROR_WFH_DAY) return [{ date: from, co: 0.5, coWhy: 'WFH on weekly off', coWfh: 'leave-req-999' }];
      return [{ date: from, co: 0 }];
    };

    await checkAsync('AP_PILOT_MODE unset (default) - decideCoCredit NEVER touches the SQL comp-off mirror (zero behavior change)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', CO_MIRROR_DAY, 'Approved', 'hr@test.local');
      await wait(30);
      return r.ok === true && coMirrorGenerateCalls.length === 0 && coMirrorDecideCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit(Approved) on a day WITH a comp-off credit generates then decides it in SQL (safety net for a same-day decision before the nightly sweep runs)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', CO_MIRROR_DAY, 'Approved', 'hr@test.local');
      await wait(30);
      return r.ok === true
        && coMirrorGenerateCalls.length === 1 && coMirrorGenerateCalls[0].opts.empCode === 'WR1'
        && coMirrorGenerateCalls[0].opts.date === CO_MIRROR_DAY && coMirrorGenerateCalls[0].opts.days === 1
        && coMirrorGenerateCalls[0].checkSource === 'co-decide'
        && coMirrorDecideCalls.length === 1 && coMirrorDecideCalls[0].empCode === 'WR1'
        && coMirrorDecideCalls[0].date === CO_MIRROR_DAY && coMirrorDecideCalls[0].decision === 'Approved'
        && coMirrorDecideCalls[0].by === 'hr@test.local';
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit on a day with NO comp-off credit (d.co === 0) never calls the SQL mirror (nothing to generate)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', CO_MIRROR_NO_CREDIT_DAY, 'Rejected', 'hr@test.local');
      await wait(30);
      return r.ok === true && coMirrorGenerateCalls.length === 0 && coMirrorDecideCalls.length === 0;
    });

    attendanceEngine.evalRange = origEvalRange;

    console.log('='.repeat(70));
    console.log('SQL comp-off nightly generation sweep (ROADMAP C24) - apCompOffNightlyGenerateService.nightlyGenerateCredits');
    console.log('='.repeat(70));

    const apCompOffNightlyGenerateService = require('../src/attendancePayroll/sql/apCompOffNightlyGenerateService');
    const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
    const origGetRecord = leaveRequestService.getRecord;
    attendanceEngine.evalRange = async (empCode, from, to) => {
      if (empCode === 'WR1') return [{ date: from, co: 1, coWhy: 'Worked hours on a holiday' }];
      if (empCode === 'WR2') return [{ date: from, co: 0.5, coWhy: 'WFH on weekly off', coWfh: 'leave-req-wfh-1' }];
      return [{ date: from, co: 0 }];
    };
    leaveRequestService.getRecord = async (id) => {
      if (id === 'leave-req-wfh-1') return { trail: [{ s: 'Approved', by: 'hod-wfh@test.local', at: Date.now() }] };
      return null;
    };

    await checkAsync('nightlyGenerateCredits: scans every active employee, generates a Pending credit for a worked-hours/OT day, and auto-decides a WFH-sourced day Approved', async () => {
      resetCalls();
      const results = await apCompOffNightlyGenerateService.nightlyGenerateCredits(new Date());
      const wr1Generate = coMirrorGenerateCalls.find((c) => c.opts.empCode === 'WR1');
      const wr2Generate = coMirrorGenerateCalls.find((c) => c.opts.empCode === 'WR2');
      const wr2Decide = coMirrorDecideCalls.find((c) => c.empCode === 'WR2');
      return results.employeesProcessed === 3 && results.creditsGenerated === 2
        && Boolean(wr1Generate) && wr1Generate.checkSource === 'co-nightly-sweep'
        && Boolean(wr2Generate) && wr2Generate.opts.coWfhRequestId === 'leave-req-wfh-1'
        && Boolean(wr2Decide) && wr2Decide.decision === 'Approved' && wr2Decide.by === 'hod-wfh@test.local'
        && !coMirrorGenerateCalls.some((c) => c.opts.empCode === 'WR3');
    });

    await checkAsync('nightlyGenerateCredits: a per-employee error is collected, not thrown, and does not stop the sweep', async () => {
      const origErrEvalRange = attendanceEngine.evalRange;
      attendanceEngine.evalRange = async (empCode, from) => {
        if (empCode === 'WR1') throw new Error('simulated engine failure');
        return origErrEvalRange(empCode, from);
      };
      resetCalls();
      const results = await apCompOffNightlyGenerateService.nightlyGenerateCredits(new Date());
      attendanceEngine.evalRange = origErrEvalRange;
      return results.employeesProcessed === 2 && results.errors.length === 1 && results.errors[0].empCode === 'WR1';
    });

    leaveRequestService.getRecord = origGetRecord;
    attendanceEngine.evalRange = origEvalRange;

    console.log('='.repeat(70));
    console.log('SQL AUDIT mirror - MOVED (2026-12) to a generic, always-on hook (apAuditMirrorHook.js) covering every');
    console.log('attendance-payroll-* audit event, not just decideCoCredit - see check-attendance-payroll-audit-outbox.js');
    console.log('='.repeat(70));
    console.log('SQL write-path wiring - rule-version change (recompute trigger, correct affected-empCode resolution)');
    console.log('='.repeat(70));

    await checkAsync('setAssignment: AP_PILOT_MODE unset - no recompute call at all', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await ruleVersionEngine.setAssignment({ effectiveFrom: RV_FROM, empCode: 'WR1', policyCode: 'HO', by: 'owner@test.local' });
      return r.ok === true && ruleVersionRecomputeCalls.length === 0;
    });

    await checkAsync('setAssignment: AP_PILOT_MODE=1 - recompute fires for exactly the one employee being assigned', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await ruleVersionEngine.setAssignment({ effectiveFrom: RV_FROM, empCode: 'WR2', policyCode: 'HO', by: 'owner@test.local' });
      return r.ok === true && ruleVersionRecomputeCalls.length === 1
        && ruleVersionRecomputeCalls[0].effectiveFrom === RV_FROM
        && ruleVersionRecomputeCalls[0].empCodes.length === 1 && ruleVersionRecomputeCalls[0].empCodes[0] === 'WR2'
        && ruleVersionRecomputeCalls[0].checkSource === 'assignment-saved';
    });

    await checkAsync('savePolicy: recompute fires ONLY for employees actually assigned to that policy code (WR1 and WR2, both on HO - not WR3, on no policy)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await ruleVersionEngine.savePolicy({
        effectiveFrom: RV_FROM, isNew: false, code: 'HO', name: 'Head Office',
        days: ['HO3', 'HO1', 'HO1', 'HO1', 'HO1', 'HO1', 'HO2'],
        pxLop: 1, latePer: 0, multi: false, otCO: false, otHalf: 5, otFull: 10, offHalf: 4.5, offFull: 8.5, coValid: 'month', coAutoAdj: false,
        by: 'owner@test.local'
      });
      const codes = (ruleVersionRecomputeCalls[0] || {}).empCodes || [];
      return r.ok === true && ruleVersionRecomputeCalls.length === 1
        && codes.includes('WR1') && codes.includes('WR2') && !codes.includes('WR3')
        && ruleVersionRecomputeCalls[0].checkSource === 'policy-saved';
    });

    await checkAsync('saveShift: recompute fires for every employee whose effective shift resolves to the changed code - direct override (WR3) AND via a policy roster that includes it (WR1/WR2, assigned to HO, whose roster includes HO1)', async () => {
      process.env.AP_PILOT_MODE = '1';
      await ruleVersionEngine.setAssignment({ effectiveFrom: RV_FROM, empCode: 'WR3', policyCode: null, shiftOverride: 'HO1', by: 'owner@test.local' });
      resetCalls();
      const r = await ruleVersionEngine.saveShift({
        effectiveFrom: RV_FROM, isNew: false, code: 'HO1', name: 'General Shift',
        s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', type: 'FLEXI',
        by: 'owner@test.local'
      });
      const codes = (ruleVersionRecomputeCalls[0] || {}).empCodes || [];
      return r.ok === true && ruleVersionRecomputeCalls.length === 1
        && codes.includes('WR1') && codes.includes('WR2') && codes.includes('WR3')
        && ruleVersionRecomputeCalls[0].checkSource === 'shift-saved';
    });

    await checkAsync('deleteShift: refuses while any employee still uses the code, so (by construction) recompute never fires for zero affected employees', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await ruleVersionEngine.deleteShift(RV_FROM, 'HO1', 'owner@test.local');
      return r.ok === false && ruleVersionRecomputeCalls.length === 0;
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    apOutdoorRequestsSqlService.createRequest = origOutdoorCreate;
    apOutdoorRequestsSqlService.decideRequest = origOutdoorDecide;
    apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided = origOnLeaveOrOutdoorDecided;
    apDailyAttendanceRecomputeService.onCompOffDecided = origOnCompOffDecided;
    apDailyAttendanceRecomputeService.onRuleVersionChanged = origOnRuleVersionChanged;
    apCompOffSqlService.generateCredit = origCoGenerateCredit;
    apCompOffSqlService.decideCredit = origCoDecideCredit;
    attendanceEngine.evalRange = origEvalRange;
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
