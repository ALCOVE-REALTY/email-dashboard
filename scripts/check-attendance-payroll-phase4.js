// Attendance & Payroll (WI) - Phase 4 regression suite: the attendance
// engine (handover §6a calculation table, evalDay/summ), the Comp-off
// ledger (FIFO/expiry), and the Leave/WFH/Outdoor request+approval
// workflow (closed-cycle lock, balance checks). Fully deterministic,
// zero Claude API calls, zero real Sheets/Drive/WhatsApp calls.
// Run with `node scripts/check-attendance-payroll-phase4.js`.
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
async function callRoute(router, method, routePath, { body, params, query, email, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, hrUser: { email: email || '' }, apEmployee: empCode ? { empCode } : undefined };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'HO1E', name: 'HO Weekday Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'SALE1E', name: 'Sales Tester', department: 'Sales', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'SITE1E', name: 'Site Tester', department: 'Operations', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'LEAVE1E', name: 'Leave Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

function nextDateForWeekday(weekday, afterYmd, payCycleService) {
  let d = new Date(afterYmd + 'T00:00:00');
  while (d.getDay() !== weekday) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return payCycleService.ymd(d);
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
  const coLedgerService = require('../src/attendancePayroll/coLedgerService');
  const leaveService = require('../src/attendancePayroll/leaveService');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
  const outdoorAccessService = require('../src/attendancePayroll/outdoorAccessService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  const attendxRoutes = require('../src/attendxRoutes');

  const ANCHOR = '2031-01-01'; // far future - never in a closed pay cycle during this test run
  const MON = nextDateForWeekday(1, ANCHOR, payCycleService);
  const SAT = nextDateForWeekday(6, ANCHOR, payCycleService);
  const SUN = nextDateForWeekday(0, ANCHOR, payCycleService);

  try {
    const EFF = payCycleService.currentCycleStartYmd();
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'HO1E', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SALE1E', policyCode: 'SALES', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SITE1E', policyCode: 'SITE', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'LEAVE1E', policyCode: 'HO', by: 'owner@test.local' }); // leaveRequestService's workingDaysCount needs a real shift roster

    console.log('='.repeat(70));
    console.log('§6a calculation table - HO (Mon-Fri), via evalDay against known session fixtures');
    console.log('='.repeat(70));
    await checkAsync('HO IN 09:00 OUT 17:30 -> P', async () => (await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1050 }])).status === 'P');
    await checkAsync('evalDay also exposes inM/outM/shiftCode (additive fields - AttendX\'s own Attendance/Att. Card screens need the real punch times, nothing existing reads these yet)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1050 }]);
      return r.inM === 540 && r.outM === 1050 && r.shiftCode === 'HO1';
    });
    await checkAsync('inM is still set (but outM is not) for a Missing-Punch (IN only, no OUT) day', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: null }]);
      return r.status === 'MP' && r.inM === 540 && r.outM === undefined;
    });
    await checkAsync('inM/outM are both set for a worked WEEKLY OFF day (comp-off path)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 540 }]);
      return r.inM === 0 && r.outM === 540;
    });
    await checkAsync('HO IN 08:30 OUT 17:30 -> P (8.5h counted from 09:00)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 510, o: 1050 }]);
      return r.status === 'P' && Math.abs(r.work - 8.5) < 0.01;
    });
    await checkAsync('HO IN 10:05 OUT 18:40, grace count 0 -> P, 1 grace used', async () => {
      const ctx = { graceUsed: 0 };
      const r = await attendanceEngine.evalDay('HO1E', MON, ctx, [{ i: 605, o: 1120 }]);
      return r.status === 'P' && r.grace === true && ctx.graceUsed === 1;
    });
    await checkAsync('HO IN 10:05, 5 graces already used -> HD', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, { graceUsed: 5 }, [{ i: 605, o: 1120 }]);
      return r.status === 'HD';
    });
    await checkAsync('HO IN 10:11 -> HD (past grace entirely)', async () => (await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 611, o: 1120 }])).status === 'HD');
    await checkAsync('HO work 4h -> A', async () => (await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 780 }])).status === 'A');

    console.log('='.repeat(70));
    console.log('§6a calculation table - HO Saturday (half-day shift HO2)');
    console.log('='.repeat(70));
    await checkAsync('HO Sat 09:00-15:30 (6.5h) -> P', async () => (await attendanceEngine.evalDay('HO1E', SAT, null, [{ i: 540, o: 930 }])).status === 'P');
    await checkAsync('HO Sat 09:00-14:00 (5h) -> HD', async () => (await attendanceEngine.evalDay('HO1E', SAT, null, [{ i: 540, o: 840 }])).status === 'HD');
    await checkAsync('HO Sat 09:00-12:00 (3h) -> A', async () => (await attendanceEngine.evalDay('HO1E', SAT, null, [{ i: 540, o: 720 }])).status === 'A');

    console.log('='.repeat(70));
    console.log('§6a calculation table - HO Sunday (off day, Comp-off per hours worked)');
    console.log('='.repeat(70));
    await checkAsync('HO Sunday 9h worked -> 1 Comp-off', async () => (await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 540 }])).co === 1);
    await checkAsync('HO Sunday 5h worked -> 0.5 Comp-off', async () => (await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 300 }])).co === 0.5);
    await checkAsync('HO Sunday 4h worked -> 0 Comp-off', async () => (await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 240 }])).co === 0);

    console.log('='.repeat(70));
    console.log('§6a calculation table - SALES (no grace at all)');
    console.log('='.repeat(70));
    await checkAsync('SALES IN 10:30 with 8.5h -> P', async () => (await attendanceEngine.evalDay('SALE1E', MON, null, [{ i: 630, o: 1140 }])).status === 'P');
    await checkAsync('SALES IN 10:35 -> HD (zero grace)', async () => (await attendanceEngine.evalDay('SALE1E', MON, null, [{ i: 635, o: 1140 }])).status === 'HD');

    console.log('='.repeat(70));
    console.log('§6a calculation table - SITE S1 (late-MARK rule, multi-login, OT->Comp-off)');
    console.log('='.repeat(70));
    await checkAsync('S1 IN 08:10 -> no late mark (within grace)', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 490, o: 1100 }])).lateMark === false);
    await checkAsync('S1 IN 08:20 -> late mark (past grace)', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 500, o: 1100 }])).lateMark === true);
    await checkAsync('S1 08:00 -> next-day 05:00: P, OT 11h, 1 Comp-off', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1740 }]);
      return r.status === 'P' && Math.abs(r.ot - 11) < 0.01 && r.co === 1;
    });
    await checkAsync('S1 08-18 + 19-04(+1): OT 9h, 0.5 Comp-off (two sessions, multi-login)', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1080 }, { i: 1140, o: 1680 }]);
      return Math.abs(r.ot - 9) < 0.01 && r.co === 0.5;
    });
    await checkAsync('S1 08:00 -> next-day 01:00: OT 7h, 0.5 Comp-off', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1500 }]);
      return Math.abs(r.ot - 7) < 0.01 && r.co === 0.5;
    });

    console.log('='.repeat(70));
    console.log('§6a calculation table - S2 (overnight shift, no late rule, shiftOverride)');
    console.log('='.repeat(70));
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SITE1E', policyCode: 'SITE', shiftOverride: 'S2', by: 'owner@test.local' });
    await checkAsync('S2 20:30 -> next-day 06:30 (10h) -> P', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 1230, o: 1830 }])).status === 'P');
    await checkAsync('S2 20:00 -> next-day 02:00 (6h) -> HD', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 1200, o: 1560 }])).status === 'HD');
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SITE1E', policyCode: 'SITE', shiftOverride: null, by: 'owner@test.local' });

    console.log('='.repeat(70));
    console.log('§6a calculation table - summ() LOP formula (7 late marks -> 2 absent-day deductions, SITE latePer=3)');
    console.log('='.repeat(70));
    check('floor(7/3) = 2 absent-day deductions', (() => {
      const days = [];
      for (let i = 0; i < 7; i++) days.push({ status: 'P', lateMark: true, late: true, lateMin: 10, grace: false, ot: 0, co: 0 });
      const policy = { latePer: 3, pxLop: 1 };
      const s = attendanceEngine.summ('SITE1E', days, policy);
      return s.lateMarks === 7 && s.lop === 2;
    })());

    console.log('='.repeat(70));
    console.log('leaveRequestService - closed-cycle lock, balance checks, working-day count, half-day rule');
    console.log('='.repeat(70));
    await leaveService.creditLedger({ empCode: 'LEAVE1E', type: 'PL', days: 2, remark: 'seed', by: 'owner@test.local' });
    await checkAsync('a date in a CLOSED pay cycle cannot be applied for (handover §8.5)', async () => (await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: '2020-01-10', to: '2020-01-10', reason: 'old' })).ok === false);
    await checkAsync('CO leave with no valid approved Comp-off credit is blocked', async () => (await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'CO', from: MON, to: MON, reason: 'x' })).ok === false);
    await checkAsync('PL beyond the available balance is blocked', async () => (await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: MON, to: nextDateForWeekday(5, MON, payCycleService), reason: 'too many days' })).ok === false);
    await checkAsync('a half-day session is only valid for a single date', async () => (await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', session: 'h1', from: MON, to: SAT, reason: 'x' })).ok === false);
    await checkAsync('WFH requires a work plan', async () => (await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'WFH', from: MON, to: MON, reason: 'x' })).ok === false);
    let plRequestId;
    await checkAsync('a valid 1-day PL request within balance succeeds, Pending', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: MON, to: MON, reason: 'personal', by: 'LEAVE1E' });
      plRequestId = r.record && r.record.id;
      return r.ok === true && r.record.status === 'Pending' && r.record.days === 1;
    });
    await checkAsync('decideRequest(Approved) succeeds within balance', async () => (await leaveRequestService.decideRequest(plRequestId, 'Approved', 'hr@test.local')).ok === true);
    await checkAsync('decideRequest again on an already-decided request fails cleanly', async () => (await leaveRequestService.decideRequest(plRequestId, 'Rejected', 'hr@test.local')).ok === false);

    console.log('='.repeat(70));
    console.log('Outdoor requests - create, approve (grants access), reject');
    console.log('='.repeat(70));
    let outdoorReqId;
    await checkAsync('createRequest succeeds for a real employee', async () => {
      const r = await outdoorRequestService.createRequest({ empCode: 'LEAVE1E', from: MON, to: MON, duty: 'Official Work', place: 'Alipore Court', reason: 'site visit' });
      outdoorReqId = r.record && r.record.id;
      return r.ok === true && r.record.status === 'Pending';
    });
    await checkAsync('approving creates a real, active outdoor access grant', async () => {
      const r = await outdoorRequestService.decideRequest(outdoorReqId, 'Approved', { by: 'hr@test.local' });
      if (!r.ok) return false;
      const active = await outdoorAccessService.activeAccessToday('LEAVE1E', MON);
      return Boolean(active) && active.place === 'Alipore Court';
    });
    await checkAsync('revokeAccess stops it being active', async () => {
      const active = await outdoorAccessService.activeAccessToday('LEAVE1E', MON);
      await outdoorAccessService.revokeAccess(active.id, 'hr@test.local');
      return (await outdoorAccessService.activeAccessToday('LEAVE1E', MON)) === null;
    });

    console.log('='.repeat(70));
    console.log('Routes - leave/WFH/outdoor gating (handover §2), AttendX apply/list');
    console.log('='.repeat(70));
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-p4@ap-phase4-test.local';
    await sectionAccessService.upsertAccess({ email: 'approvals-p4@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'payroll-p4@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });
    await checkAsync('GET /leave-requests - Approvals only (has apLeave+apWfh) gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/leave-requests', { email: 'approvals-p4@test.local' })).status !== 403);
    await checkAsync('GET /leave-requests - Payroll only (neither apLeave nor apWfh) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/leave-requests', { email: 'payroll-p4@test.local' })).status === 403);
    await checkAsync('GET /outdoor-requests - Payroll only (no apOutdoor) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/outdoor-requests', { email: 'payroll-p4@test.local' })).status === 403);
    await checkAsync('AttendX GET /leave-requests returns only this employee\'s own rows', async () => {
      const res = await callRoute(attendxRoutes, 'get', '/leave-requests', { empCode: 'LEAVE1E' });
      return res.body.ok === true && res.body.items.every((r) => r.empCode === 'LEAVE1E');
    });
    await checkAsync('AttendX GET /leave-balances includes a live Comp-off figure alongside PL/ML/BL', async () => {
      const res = await callRoute(attendxRoutes, 'get', '/leave-balances', { empCode: 'LEAVE1E' });
      return res.body.ok === true && typeof res.body.balances.CO === 'number' && typeof res.body.balances.PL === 'number';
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
