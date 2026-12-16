// Attendance & Payroll (WI) - SQL write-path wiring, the remaining 3
// call sites from the retag's own handoff list (2026-12, pilot
// source-of-truth round): outdoorRequestService.js's new mirror writes
// (createRequest/decideRequest) + recompute trigger, coLedgerService's
// decideCoCredit recompute trigger (deliberately NO SQL DATA mirror yet -
// see coLedgerService.js's own top-of-file comment for why) PLUS its
// separate SQL AUDIT mirror (added 2026-12, direct instruction - every
// comp-off decision must be auditable via v_audit_readable even while the
// credit data itself still lives only in Upstash, so deferring the full
// ap_comp_off data mirror to Phase 4 stays safe), and ruleVersionEngine.js's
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
  const apAuditSqlService = require('../src/attendancePayroll/sql/apAuditSqlService');

  const origOutdoorCreate = apOutdoorRequestsSqlService.createRequest;
  const origOutdoorDecide = apOutdoorRequestsSqlService.decideRequest;
  const origOnLeaveOrOutdoorDecided = apDailyAttendanceRecomputeService.onLeaveOrOutdoorDecided;
  const origOnCompOffDecided = apDailyAttendanceRecomputeService.onCompOffDecided;
  const origOnRuleVersionChanged = apDailyAttendanceRecomputeService.onRuleVersionChanged;
  const origAuditLog = apAuditSqlService.logSettingsAudit;

  let outdoorCreateCalls = [];
  let outdoorDecideCalls = [];
  let outdoorRecomputeCalls = [];
  let coRecomputeCalls = [];
  let ruleVersionRecomputeCalls = [];
  let auditLogCalls = [];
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
  apAuditSqlService.logSettingsAudit = async (group, entry) => {
    auditLogCalls.push({ group, entry });
  };

  function resetCalls() {
    outdoorCreateCalls = []; outdoorDecideCalls = []; outdoorRecomputeCalls = [];
    coRecomputeCalls = []; ruleVersionRecomputeCalls = []; auditLogCalls = [];
    outdoorCreateShouldThrow = false; outdoorDecideShouldThrow = false;
  }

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
    console.log('SQL write-path wiring - comp-off decision (recompute trigger ONLY, no SQL data mirror this round)');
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
    console.log('SQL AUDIT mirror (not the comp-off DATA itself, which stays deferred) - every decideCoCredit decision must reach v_audit_readable');
    console.log('='.repeat(70));

    await checkAsync('AP_PILOT_MODE unset (default) - decideCoCredit NEVER calls the SQL audit mirror (zero behavior change, Upstash-only as today)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 7), 'Approved', 'hr@test.local');
      return r.ok === true && auditLogCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit(Approved) ALSO mirrors the SAME decision into apAuditSqlService under the AP comp-off audit group', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 8), 'Approved', 'hr@test.local');
      const call = auditLogCalls[0];
      return r.ok === true && auditLogCalls.length === 1
        && call.group === 'attendance-payroll-co-approval'
        && call.entry.action === 'decided'
        && call.entry.source === 'hr@test.local'
        && call.entry.after.empCode === 'WR1' && call.entry.after.date === addDays(MON, 8) && call.entry.after.st === 'Approved';
    });

    await checkAsync('AP_PILOT_MODE=1 - decideCoCredit(Rejected) also mirrors into the SQL audit log, decision recorded as Rejected', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 9), 'Rejected', 'hr@test.local');
      return r.ok === true && auditLogCalls.length === 1 && auditLogCalls[0].entry.after.st === 'Rejected';
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL audit-mirror failure never fails the decision response (fire-and-forget, best-effort)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      apAuditSqlService.logSettingsAudit = async () => { throw new Error('simulated SQL audit failure'); };
      let r;
      try { r = await coLedgerService.decideCoCredit('WR1', addDays(MON, 10), 'Approved', 'hr@test.local'); }
      finally { apAuditSqlService.logSettingsAudit = async (group, entry) => { auditLogCalls.push({ group, entry }); }; }
      return r.ok === true;
    });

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
    apAuditSqlService.logSettingsAudit = origAuditLog;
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
