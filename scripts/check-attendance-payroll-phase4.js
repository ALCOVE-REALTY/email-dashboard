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
  { employeeId: 'LEAVE1E', name: 'Leave Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'WFH1E', name: 'WFH Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '', reportingManager: 'Reema HOD' },
  { employeeId: 'WFHCAP1E', name: 'WFH Cap Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'ODRNOTIFY1E', name: 'Odr Notify Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '9830011223' }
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
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'WFH1E', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'WFHCAP1E', policyCode: 'HO', by: 'owner@test.local' });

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
    await checkAsync('HO IN 08:30 OUT 19:30: engine work is 10h30m (clipped to shift start 09:00), P - dashboard shows the RAW 11h00m instead (point 3, verified client-side in check-attendance-payroll-home-ui.js)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 510, o: 1170 }]);
      return r.status === 'P' && Math.abs(r.work - 10.5) < 0.01;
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
    console.log('§6a calculation table - SITE S1 (late-MARK rule, MULTIPLE PUNCH first-IN/last-OUT, OT->Comp-off)');
    console.log('='.repeat(70));
    await checkAsync('S1 IN 08:10 -> no late mark (within grace)', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 490, o: 1100 }])).lateMark === false);
    await checkAsync('S1 IN 08:20 -> late mark (past grace)', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 500, o: 1100 }])).lateMark === true);
    await checkAsync('S1 08:00 -> next-day 05:00: P, OT 11h, 1 Comp-off', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1740 }]);
      return r.status === 'P' && Math.abs(r.ot - 11) < 0.01 && r.co === 1;
    });
    await checkAsync('S1 08-18 + 19-04(+1), multiple punches collapse to first IN(08:00)/last OUT(04:00+1): OT 10h, 1 Comp-off (point 2 - no multi-session summing)', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1080 }, { i: 1140, o: 1680 }]);
      return Math.abs(r.ot - 10) < 0.01 && r.co === 1;
    });
    await checkAsync('S1 08:00 -> next-day 01:00: OT 7h, 0.5 Comp-off', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1500 }]);
      return Math.abs(r.ot - 7) < 0.01 && r.co === 0.5;
    });

    console.log('='.repeat(70));
    console.log('§6a calculation table - MULTIPLE PUNCH rule, point 7 exact scenarios (2026-12, direct instruction)');
    console.log('='.repeat(70));
    await checkAsync('fiLo: IN-IN-OUT collapses to the FIRST IN of the lot, not a later one (point 2 - "ses=fiLo(ses) first line of evalDay")', () => {
      const collapsed = attendanceEngine.fiLo([{ i: 530, o: null }, { i: 570, o: 1050 }]);
      return collapsed.length === 1 && collapsed[0].i === 530 && collapsed[0].o === 1050;
    });
    await checkAsync('IN 09:50 -> OUT 09:55 (accidental early OUT, overridden) -> OUT 18:40: 8h50m, P (point 1 - every extra OUT just updates the last-out)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 590, o: 1120 }]);
      return Math.abs(r.work - (8 + 50 / 60)) < 0.01 && r.status === 'P';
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
    console.log('Console Phase 2 write-hooks - cancelRequest/resubmitRequest (demo\'s own cancelReq/resubmit, \'L\' key only - employee self-service)');
    console.log('='.repeat(70));
    await leaveService.creditLedger({ empCode: 'LEAVE1E', type: 'PL', days: 10, remark: 'extra seed for cancel/resubmit tests', by: 'owner@test.local' });
    const TUE = nextDateForWeekday(2, ANCHOR, payCycleService);
    const WED = nextDateForWeekday(3, ANCHOR, payCycleService);
    let pendingCancelId, rejectedResubmitId;
    await checkAsync('setup - a fresh Pending PL request to cancel', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: TUE, to: TUE, reason: 'cancel-me', by: 'LEAVE1E' });
      pendingCancelId = r.record && r.record.id;
      return r.ok === true && r.record.status === 'Pending';
    });
    await checkAsync('setup - a fresh PL request, then Rejected, to resubmit', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: WED, to: WED, reason: 'reject-then-resubmit', by: 'LEAVE1E' });
      rejectedResubmitId = r.record && r.record.id;
      if (!r.ok) return false;
      const dec = await leaveRequestService.decideRequest(rejectedResubmitId, 'Rejected', 'hr@test.local');
      return dec.ok === true && dec.record.status === 'Rejected';
    });
    await checkAsync('cancelRequest on a nonexistent id fails cleanly', async () => (await leaveRequestService.cancelRequest('no-such-id', 'LEAVE1E')).ok === false);
    await checkAsync('cancelRequest refuses a non-Pending request (the already-Approved plRequestId from above)', async () => (await leaveRequestService.cancelRequest(plRequestId, 'LEAVE1E')).ok === false);
    await checkAsync('cancelRequest succeeds on a genuinely Pending request, moving it to Cancelled with a trail entry', async () => {
      const r = await leaveRequestService.cancelRequest(pendingCancelId, 'LEAVE1E');
      return r.ok === true && r.record.status === 'Cancelled' && r.record.trail.some((t) => t.s === 'Cancelled');
    });
    await checkAsync('resubmitRequest refuses a non-Rejected request (the just-Cancelled pendingCancelId)', async () => (await leaveRequestService.resubmitRequest(pendingCancelId, 'LEAVE1E')).ok === false);
    await checkAsync('resubmitRequest succeeds on a genuinely Rejected request, moving it back to Pending with a trail entry', async () => {
      const r = await leaveRequestService.resubmitRequest(rejectedResubmitId, 'LEAVE1E');
      return r.ok === true && r.record.status === 'Pending' && r.record.trail.some((t) => t.s === 'Resubmitted');
    });

    console.log('='.repeat(70));
    console.log('Console Phase 2 "act" write-hook (Round 27) - the demo\'s own act(\'L\',id,\'Review\') "forward/send back" decision');
    console.log('='.repeat(70));
    const THU = nextDateForWeekday(4, ANCHOR, payCycleService);
    const FRI = nextDateForWeekday(5, ANCHOR, payCycleService);
    let reviewRequestId;
    await checkAsync('setup - a fresh Pending PL request to send back for review', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: THU, to: THU, reason: 'review-me', by: 'LEAVE1E' });
      reviewRequestId = r.record && r.record.id;
      return r.ok === true && r.record.status === 'Pending';
    });
    await checkAsync('decideRequest(Review) moves a Pending request to Review (not a balance-checked final decision), with a trail entry', async () => {
      const r = await leaveRequestService.decideRequest(reviewRequestId, 'Review', 'hr@test.local');
      return r.ok === true && r.record.status === 'Review' && r.record.trail.some((t) => t.s === 'Review');
    });
    await checkAsync('decideRequest(Review) again on an already-Review request fails cleanly (not Pending any more)', async () => (await leaveRequestService.decideRequest(reviewRequestId, 'Review', 'hr@test.local')).ok === false);
    await checkAsync('decideRequest rejects an invalid decision string (never a silent no-op)', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: FRI, to: FRI, reason: 'bad-decision', by: 'LEAVE1E' });
      return (await leaveRequestService.decideRequest(r.record.id, 'Forwarded', 'hr@test.local')).ok === false;
    });
    await checkAsync('resubmitRequest ALSO accepts a Review-status request (not just Rejected), moving it back to Pending with a trail entry', async () => {
      const r = await leaveRequestService.resubmitRequest(reviewRequestId, 'LEAVE1E');
      return r.ok === true && r.record.status === 'Pending' && r.record.trail.some((t) => t.s === 'Resubmitted');
    });
    await checkAsync('AttendX POST /leave-requests/:id/cancel - a different employee cannot cancel someone else\'s request (404, ownership check)', async () => {
      const r2 = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: addDaysLocal(WED, 7), to: addDaysLocal(WED, 7), reason: 'not-yours', by: 'LEAVE1E' });
      const res = await callRoute(attendxRoutes, 'post', '/leave-requests/:id/cancel', { empCode: 'WFH1E', params: { id: r2.record.id } });
      return res.status === 404;
    });
    await checkAsync('AttendX POST /leave-requests/:id/cancel - the real owner succeeds', async () => {
      const r2 = await leaveRequestService.createRequest({ empCode: 'LEAVE1E', type: 'PL', from: addDaysLocal(WED, 14), to: addDaysLocal(WED, 14), reason: 'cancel-via-route', by: 'LEAVE1E' });
      const res = await callRoute(attendxRoutes, 'post', '/leave-requests/:id/cancel', { empCode: 'LEAVE1E', params: { id: r2.record.id } });
      return res.status !== 404 && res.body.ok === true && res.body.record.status === 'Cancelled';
    });
    await checkAsync('AttendX POST /leave-requests/:id/resubmit - a different employee cannot resubmit someone else\'s request (404, ownership check)', async () => {
      const res = await callRoute(attendxRoutes, 'post', '/leave-requests/:id/resubmit', { empCode: 'WFH1E', params: { id: rejectedResubmitId } });
      return res.status === 404;
    });

    console.log('='.repeat(70));
    console.log('WFH rule FINAL (approval-based, no punch) - overlay, Comp-off auto-credit, split leave');
    console.log('='.repeat(70));
    function addDaysLocal(ymd, n) {
      const d = new Date(ymd + 'T00:00:00');
      return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
    }
    const W_OFF_FULL = SUN;
    const W_OFF_HALF = addDaysLocal(SUN, 7);
    const W_WORK_FULL = MON;
    const W_WORK_HALF_ABSENT = addDaysLocal(MON, 1);
    const W_WORK_HALF_HD = addDaysLocal(MON, 2);
    const W_WORK_HALF_SPLIT = addDaysLocal(MON, 3);

    check('summ(): a split {WFH:.5,L:.5} day counts fractionally into both buckets, no LOP', (() => {
      const days = [{ status: 'WFH', split: { WFH: 0.5, L: 0.5 }, lt: 'ML', late: false, lateMin: 0, lateMark: false, grace: false, ot: 0, co: 0, coAdj: 0 }];
      const s = attendanceEngine.summ('X', days, { pxLop: 1 });
      return s.WFH === 0.5 && s.L === 0.5 && s.byType.ML === 0.5 && s.lop === 0 && s.payable === 1;
    })());
    check('summ(): a full WFH day counts as present (attPct), contributes no LOP', (() => {
      const days = [{ status: 'WFH', late: false, lateMin: 0, lateMark: false, grace: false, ot: 0, co: 0, coAdj: 0 }];
      const s = attendanceEngine.summ('X', days, { pxLop: 1 });
      return s.WFH === 1 && s.lop === 0 && s.payable === 1 && s.attPct === 100;
    })());

    // E1: off-day full WFH -> 1 Comp-off, auto-Approved with approver name
    let wOffFullId;
    await checkAsync('off-day full WFH request: wdays=0, odays=1', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'full', from: W_OFF_FULL, to: W_OFF_FULL, workPlan: 'Remote catch-up', by: 'WFH1E' });
      wOffFullId = r.record && r.record.id;
      return r.ok === true && r.record.wdays === 0 && r.record.odays === 1;
    });
    await checkAsync('...Pending (not yet Approved) -> no Comp-off credit yet', async () => (await attendanceEngine.evalDay('WFH1E', W_OFF_FULL, null, [])).co === 0);
    await checkAsync('...Approved -> 1 Comp-off auto-credited, approver = the WFH\'s own Approved-trail name', async () => {
      const dec = await leaveRequestService.decideRequest(wOffFullId, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_OFF_FULL, null, []);
      if (d.co !== 1 || d.coWfh !== wOffFullId) return false;
      const ledger = await coLedgerService.buildLedger('WFH1E', new Date(W_OFF_FULL + 'T12:00:00'));
      const credit = ledger.credits.find((c) => c.date === W_OFF_FULL);
      return Boolean(credit) && credit.st === 'Approved' && credit.by === 'hod-wfh1@test.local' && credit.coWfh === wOffFullId;
    });

    // E2: off-day half WFH -> 0.5 Comp-off
    await checkAsync('off-day half WFH: wdays=0, odays=0.5, approved -> 0.5 Comp-off', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'h1', from: W_OFF_HALF, to: W_OFF_HALF, workPlan: 'Half day remote', by: 'WFH1E' });
      if (!r.ok || r.record.wdays !== 0 || r.record.odays !== 0.5) return false;
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_OFF_HALF, null, []);
      return d.co === 0.5;
    });

    // E3: working-day full WFH, no punch -> 'WFH' Present, not late, no LOP
    await checkAsync('working-day full WFH, no punch: status WFH, not late, not lateMark', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'full', from: W_WORK_FULL, to: W_WORK_FULL, workPlan: 'WFH today', by: 'WFH1E' });
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_WORK_FULL, null, []); // no punch at all
      return d.status === 'WFH' && d.late === false && d.lateMark === false;
    });
    await checkAsync('...summ() counts it Present for attPct and LOP (not Absent)', async () => {
      const d = await attendanceEngine.evalDay('WFH1E', W_WORK_FULL, null, []);
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.WFH === 1 && s.A === 0 && s.lop === 0 && s.payable === 1;
    });

    // E4: ½ WFH + absent (other half) -> HD, 0.5 LOP
    await checkAsync('½-day WFH + no punch at all (other half absent) -> HD (0.5 Present paid, 0.5 LOP)', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'h1', from: W_WORK_HALF_ABSENT, to: W_WORK_HALF_ABSENT, workPlan: 'Half WFH', by: 'WFH1E' });
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_WORK_HALF_ABSENT, null, []);
      if (d.status !== 'HD') return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.HD === 1 && s.lop === 0.5 && s.payable === 0.5;
    });

    // E5: ½ WFH + a real HD-punch for the other half -> full Present
    await checkAsync('½-day WFH + an HD-worth real punch for the other half -> Present (paid, no LOP)', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'h1', from: W_WORK_HALF_HD, to: W_WORK_HALF_HD, workPlan: 'Half WFH', by: 'WFH1E' });
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_WORK_HALF_HD, null, [{ i: 540, o: 840 }]); // 09:00-14:00, 5h -> HD baseline
      if (d.status !== 'P') return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.P === 1 && s.lop === 0 && s.payable === 1;
    });

    // E6: ½ WFH + ½ approved leave, SAME day -> split 0.5 Present + 0.5 Leave, balance -0.5
    await checkAsync('½-day WFH + ½-day approved ML (same date) -> split 0.5/0.5, ML balance -0.5, no LOP', async () => {
      await leaveService.creditLedger({ empCode: 'WFH1E', type: 'ML', days: 1, remark: 'seed for split test', by: 'owner@test.local' });
      const availBefore = await leaveRequestService.availableBalanceFor('WFH1E', 'ML', null);
      const mlReq = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'ML', session: 'h2', from: W_WORK_HALF_SPLIT, to: W_WORK_HALF_SPLIT, reason: 'half-day ML', by: 'WFH1E' });
      if (!mlReq.ok) return false;
      const mlDec = await leaveRequestService.decideRequest(mlReq.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!mlDec.ok) return false;
      const wfhReq = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'h1', from: W_WORK_HALF_SPLIT, to: W_WORK_HALF_SPLIT, workPlan: 'Half WFH + half ML', by: 'WFH1E' });
      if (!wfhReq.ok) return false;
      const wfhDec = await leaveRequestService.decideRequest(wfhReq.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!wfhDec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', W_WORK_HALF_SPLIT, null, []);
      if (d.status !== 'WFH' || !d.split || d.split.WFH !== 0.5 || d.split.L !== 0.5 || d.lt !== 'ML') return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      const availAfter = await leaveRequestService.availableBalanceFor('WFH1E', 'ML', null);
      return s.WFH === 0.5 && s.L === 0.5 && s.byType.ML === 0.5 && s.lop === 0 && s.payable === 1 &&
        Math.abs((availBefore - availAfter) - 0.5) < 0.001;
    });

    // E7: WFH reject/never-approved -> never contributes a Comp-off credit
    // (the structural "always recompute from live approval state" design
    // means a credit can never outlive its own WFH's Approved status -
    // there is no separate "un-approve" action to test against, since
    // decideRequest only ever decides a Pending request once).
    await checkAsync('a WFH request that is Rejected (not Approved) grants no Comp-off credit at all', async () => {
      const offDate = addDaysLocal(W_OFF_HALF, 7);
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'WFH', session: 'full', from: offDate, to: offDate, workPlan: 'Would-be remote', by: 'WFH1E' });
      if (!r.ok) return false;
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Rejected', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', offDate, null, []);
      return d.co === 0 && !d.coWfh;
    });

    // E8: the monthly WFH cap (leaveService's own cap check) counts wdays
    // only - an off-day-heavy WFH request's odays never consume cap room.
    await checkAsync('WFH wdays/odays: a request spanning only off-days has wdays=0 (never counts toward a working-day cap)', async () => {
      const r = await leaveRequestService.previewRequest({ empCode: 'WFH1E', type: 'WFH', session: 'full', from: W_OFF_HALF, to: W_OFF_HALF });
      return r.ok === true && r.wdays === 0 && r.odays === 1;
    });

    console.log('='.repeat(70));
    console.log('Leave overlay (direct instruction, 2026-12) - full-day short-circuit to L, half-day blend (hubohu demo port, no fractional split), LOP exclusion');
    console.log('='.repeat(70));
    const LV_FULL_NO_PUNCH = addDaysLocal(MON, 4); // Fri
    const LV_HALF_HD_PUNCH = addDaysLocal(MON, 8); // next-week Tue
    const LV_HALF_ABSENT = addDaysLocal(MON, 9); // next-week Wed
    await checkAsync('credit PL for the Leave-overlay tests', async () => (await leaveService.creditLedger({ empCode: 'WFH1E', type: 'PL', days: 5, remark: 'seed for Leave overlay tests', by: 'owner@test.local' })) && true);

    // L1: full-day approved PL, no punch at all -> status 'L', never 'A',
    // and the balance is committed by exactly the working-days count.
    let lvFullId;
    await checkAsync('full-day PL request: a real balance commitment, not yet Approved -> evalDay still Absent', async () => {
      const availBefore = await leaveRequestService.availableBalanceFor('WFH1E', 'PL', null);
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'PL', session: 'full', from: LV_FULL_NO_PUNCH, to: LV_FULL_NO_PUNCH, reason: 'full-day leave, no punch', by: 'WFH1E' });
      lvFullId = r.record && r.record.id;
      if (!r.ok) return false;
      const availAfter = await leaveRequestService.availableBalanceFor('WFH1E', 'PL', null);
      const d = await attendanceEngine.evalDay('WFH1E', LV_FULL_NO_PUNCH, null, []);
      return Math.abs((availBefore - availAfter) - 1) < 0.001 && d.status === 'A';
    });
    await checkAsync('...Approved -> evalDay status is L (not A), excluded from LOP, lt is the leave type', async () => {
      const dec = await leaveRequestService.decideRequest(lvFullId, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', LV_FULL_NO_PUNCH, null, []);
      if (d.status !== 'L' || d.lt !== 'PL') return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.L === 1 && s.A === 0 && s.lop === 0 && s.payable === 1 && s.attPct === 100;
    });

    // L2: half-day approved PL + a real HD-worth punch for the other half
    // -> HUBOHU demo port = collapses to whole 'P' (full Present), NOT a
    // 0.5/0.5 split (confirmed, direct instruction: the fractional split
    // shape is reserved for the half-WFH+half-leave combo in E6 above).
    await checkAsync('half-day PL + an HD-worth real punch for the other half -> whole P (paid, no LOP, no split)', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'PL', session: 'h1', from: LV_HALF_HD_PUNCH, to: LV_HALF_HD_PUNCH, reason: 'half-day leave + half worked', by: 'WFH1E' });
      if (!r.ok) return false;
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', LV_HALF_HD_PUNCH, null, [{ i: 540, o: 840 }]); // 09:00-14:00, 5h -> HD baseline
      if (d.status !== 'P' || d.split) return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.P === 1 && s.lop === 0 && s.payable === 1;
    });

    // L3: half-day approved PL + no punch at all (other half absent) ->
    // HUBOHU demo port = whole 'HD' (0.5 paid + 0.5 LOP), matching the
    // half-WFH+absent case's own shape (E4).
    await checkAsync('half-day PL + no punch at all (other half absent) -> whole HD (0.5 paid, 0.5 LOP)', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'PL', session: 'h2', from: LV_HALF_ABSENT, to: LV_HALF_ABSENT, reason: 'half-day leave, other half absent', by: 'WFH1E' });
      if (!r.ok) return false;
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', LV_HALF_ABSENT, null, []);
      if (d.status !== 'HD' || d.split) return false;
      const s = attendanceEngine.summ('WFH1E', [d], { pxLop: 1 });
      return s.HD === 1 && s.lop === 0.5 && s.payable === 0.5;
    });

    // L4: a full-day leave never applies on an off-day (the day is
    // already off regardless) - matching the demo's own '!sh.off' guard,
    // same as the WFH overlay's identical guard already tested above. A
    // single-day off-date request can't even be created (workingDaysCount
    // is 0, createRequest itself rejects it before this ever reaches the
    // engine) - the real case is a multi-day range spanning a weekend.
    const LV_SPAN_FROM = addDaysLocal(MON, 11); // next-week Fri
    const LV_SPAN_OFF_SUN = addDaysLocal(MON, 13); // the Sunday inside that range
    const LV_SPAN_TO = addDaysLocal(MON, 14); // the following Mon
    await checkAsync('a full-day leave spanning a weekend does not turn the weekly-off Sunday inside it into L', async () => {
      const r = await leaveRequestService.createRequest({ empCode: 'WFH1E', type: 'PL', session: 'full', from: LV_SPAN_FROM, to: LV_SPAN_TO, reason: 'spans a weekend', by: 'WFH1E' });
      if (!r.ok) return false;
      const dec = await leaveRequestService.decideRequest(r.record.id, 'Approved', 'hod-wfh1@test.local');
      if (!dec.ok) return false;
      const d = await attendanceEngine.evalDay('WFH1E', LV_SPAN_OFF_SUN, null, []);
      // 'WO' (weekly off) or 'H' (holiday) - either is a real off-day status,
      // whichever this test fixture's own holiday calendar happens to mark
      // this particular Sunday as; the only thing under test is that it's
      // NEVER 'L' (a full-day leave spanning the off-day must not override it).
      return d.status === 'WO' || d.status === 'H';
    });

    console.log('='.repeat(70));
    console.log('GAP FIX - Comp-off approval: worked-hours credits need HOD approval (WFH credits stay auto-Approved)');
    console.log('='.repeat(70));
    // attendanceEngine.evalRange is stubbed for this block only - a real
    // punch is server-timestamped to the ACTUAL current moment (by
    // design, handover §6d - no historical/future punch can ever be
    // injected), so testing buildLedger's own approval-gating logic in
    // isolation (not evalDay's co-calculation, already covered above)
    // needs a controlled fake day list instead of real punches.
    const CO_WORK_PENDING = '2026-06-01';
    const CO_WORK_REJECTED = '2026-06-08';
    const CO_WORK_NEVER_DECIDED = '2026-06-15';
    const origEvalRange = attendanceEngine.evalRange;
    function fakeDaysFor(ds) {
      return async () => [{ date: ds, co: 1, coWhy: 'Worked hours on a holiday', status: 'H' }];
    }
    try {
      attendanceEngine.evalRange = fakeDaysFor(CO_WORK_PENDING);
      await checkAsync('off-day worked hours (NOT WFH) earns a credit that is Pending right away - not usable yet', async () => {
        const ledger = await coLedgerService.buildLedger('WFH1E', new Date(CO_WORK_PENDING + 'T12:00:00'));
        const credit = ledger.credits.find((c) => c.date === CO_WORK_PENDING);
        return Boolean(credit) && credit.st === 'Pending' && credit.rem === 0 && !credit.coWfh;
      });
      await checkAsync('...explicit HOD Approve makes it usable (rem = full days, st/by/on recorded)', async () => {
        const dec = await coLedgerService.decideCoCredit('WFH1E', CO_WORK_PENDING, 'Approved', 'hod-co@test.local');
        if (!dec.ok) return false;
        const ledger = await coLedgerService.buildLedger('WFH1E', new Date(CO_WORK_PENDING + 'T12:00:00'));
        const credit = ledger.credits.find((c) => c.date === CO_WORK_PENDING);
        return Boolean(credit) && credit.st === 'Approved' && credit.by === 'hod-co@test.local' && credit.rem === 1;
      });

      attendanceEngine.evalRange = fakeDaysFor(CO_WORK_REJECTED);
      await checkAsync('a DIFFERENT worked-hours credit, explicitly Rejected, stays unusable indefinitely', async () => {
        const dec = await coLedgerService.decideCoCredit('WFH1E', CO_WORK_REJECTED, 'Rejected', 'hod-co@test.local');
        if (!dec.ok) return false;
        const farLater = new Date(CO_WORK_REJECTED + 'T00:00:00'); farLater.setDate(farLater.getDate() + 30);
        const ledger = await coLedgerService.buildLedger('WFH1E', farLater);
        const credit = ledger.credits.find((c) => c.date === CO_WORK_REJECTED);
        return Boolean(credit) && credit.st === 'Rejected' && credit.rem === 0;
      });

      attendanceEngine.evalRange = fakeDaysFor(CO_WORK_NEVER_DECIDED);
      // Late/Grace/OT Phase 4 (ROADMAP C22, direct instruction, 2026-12):
      // the demo-mirrored 4-day-no-decision auto-approve fallback is
      // REMOVED - a worked-hours/OT credit with no explicit HOD/HR
      // decision stays Pending/unusable no matter how long it waits,
      // replacing the old "...auto-approves after 4 days" test below.
      await checkAsync('a worked-hours credit with NO explicit decision stays Pending/unusable indefinitely (auto-approve fallback removed)', async () => {
        const soon = new Date(CO_WORK_NEVER_DECIDED + 'T00:00:00'); soon.setDate(soon.getDate() + 2);
        const ledgerSoon = await coLedgerService.buildLedger('WFH1E', soon);
        const creditSoon = ledgerSoon.credits.find((c) => c.date === CO_WORK_NEVER_DECIDED);
        if (!creditSoon || creditSoon.st !== 'Pending' || creditSoon.rem !== 0) return false;
        const farLater = new Date(CO_WORK_NEVER_DECIDED + 'T00:00:00'); farLater.setDate(farLater.getDate() + 60);
        const ledgerLater = await coLedgerService.buildLedger('WFH1E', farLater);
        const creditLater = ledgerLater.credits.find((c) => c.date === CO_WORK_NEVER_DECIDED);
        return Boolean(creditLater) && creditLater.st === 'Pending' && creditLater.rem === 0 && creditLater.by === null;
      });
      await checkAsync('ledger.pendApproval sums only still-Pending worked-hours credits', async () => {
        const soon = new Date(CO_WORK_NEVER_DECIDED + 'T00:00:00'); soon.setDate(soon.getDate() + 2);
        const ledger = await coLedgerService.buildLedger('WFH1E', soon);
        return ledger.pendApproval >= 1;
      });
    } finally {
      attendanceEngine.evalRange = origEvalRange;
    }
    await checkAsync('decideCoCredit rejects an unknown employee code and an invalid decision value', async () => {
      const bad1 = await coLedgerService.decideCoCredit('NOPE1E', CO_WORK_PENDING, 'Approved', 'x@test.local');
      const bad2 = await coLedgerService.decideCoCredit('WFH1E', CO_WORK_PENDING, 'Maybe', 'x@test.local');
      return bad1.ok === false && bad2.ok === false;
    });

    console.log('='.repeat(70));
    console.log('GAP FIX - WFH monthly cap: flagged for the HOD, never rejected, enforced server-side (not just the client preview)');
    console.log('='.repeat(70));
    {
      const policyService = require('../src/attendancePayroll/policyService');
      const capPolicy = await policyService.getPolicy();
      const CAP = Number(capPolicy.wfhMonthlyCap) || 4;
      // A dedicated employee (WFHCAP1E, no other WFH history anywhere else
      // in this suite) - CAP+1 consecutive weekdays from MON (HO policy's
      // own off day is Sunday, confirmed by this file's own W_OFF_FULL=SUN
      // above), all within the same calendar month.
      const wfhCapDates = [];
      for (let i = 0; i <= CAP; i++) wfhCapDates.push(addDaysLocal(MON, i));

      for (let i = 0; i < CAP; i++) {
        await checkAsync('WFH request #' + (i + 1) + ' of ' + CAP + ' (within the monthly cap) is never flagged', async () => {
          const r = await leaveRequestService.createRequest({ empCode: 'WFHCAP1E', type: 'WFH', session: 'full', from: wfhCapDates[i], to: wfhCapDates[i], workPlan: 'Within cap', by: 'WFHCAP1E' });
          return r.ok === true && !r.record.capFlag;
        });
      }
      let overCapRequestId = null;
      await checkAsync('request #' + (CAP + 1) + ' past the monthly cap is still CREATED (never rejected) and flagged for the HOD', async () => {
        const r = await leaveRequestService.createRequest({ empCode: 'WFHCAP1E', type: 'WFH', session: 'full', from: wfhCapDates[CAP], to: wfhCapDates[CAP], workPlan: 'Over cap', by: 'WFHCAP1E' });
        if (!r.ok || !r.record.capFlag) return false;
        overCapRequestId = r.record.id;
        return r.record.capFlag.cap === CAP && r.record.capFlag.used === CAP && r.record.capFlag.exceededBy === 1;
      });
      await checkAsync('previewRequest (the apply-time dry run) shows the SAME cap flag before the request is even submitted - API cannot be used to bypass it', async () => {
        const preview = await leaveRequestService.previewRequest({ empCode: 'WFHCAP1E', type: 'WFH', session: 'full', from: wfhCapDates[CAP], to: wfhCapDates[CAP] });
        return preview.ok === true && Boolean(preview.capFlag) && preview.capFlag.exceededBy >= 1;
      });
      await checkAsync('the flagged request can still be Approved normally - the cap is a policy flag, never a hard block', async () => (await leaveRequestService.decideRequest(overCapRequestId, 'Approved', 'hod-wfh1@test.local')).ok === true);
      await checkAsync('wfhMonthlyUsed sums working days only, across Approved/Pending requests, for this calendar month', async () => {
        const ym = MON.slice(0, 7);
        const used = await leaveRequestService.wfhMonthlyUsed('WFHCAP1E', ym, null);
        return used === CAP + 1;
      });
      await checkAsync('a half-day WFH request on an off-day (odays, not wdays) never counts toward the working-day cap', async () => {
        const offDay = addDaysLocal(W_OFF_FULL, 21);
        const r = await leaveRequestService.createRequest({ empCode: 'WFHCAP1E', type: 'WFH', session: 'full', from: offDay, to: offDay, workPlan: 'Off-day remote', by: 'WFHCAP1E' });
        return r.ok === true && !r.record.capFlag;
      });
    }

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
    console.log('Outdoor Access Bulk Assign (2026-12) - bulkGrantAccess/hasOverlap, same grantAccess() under both single + bulk');
    console.log('='.repeat(70));
    await checkAsync('bulkGrantAccess grants every given employee code via the SAME grantAccess() a single grant uses, each its own real record', async () => {
      const results = await outdoorAccessService.bulkGrantAccess({ empCodes: ['HO1E', 'SALE1E'], from: MON, to: MON, duty: 'Official Work', place: 'Bulk Office', ref: 'bulk-test-1', by: 'hr@test.local' });
      const activeHo = await outdoorAccessService.activeAccessToday('HO1E', MON);
      const activeSale = await outdoorAccessService.activeAccessToday('SALE1E', MON);
      return results.every((r) => r.ok) && Boolean(activeHo) && activeHo.ref === 'bulk-test-1' && Boolean(activeSale) && activeSale.ref === 'bulk-test-1';
    });
    await checkAsync('hasOverlap is true for an employee with an active, non-revoked grant covering the given range', async () => {
      return (await outdoorAccessService.hasOverlap('HO1E', MON, MON)) === true;
    });
    await checkAsync('bulkGrantAccess skips an employee whose existing grant overlaps - that employee gets ok:false with a clear error, the OTHER (non-overlapping) employee in the same batch still succeeds', async () => {
      const results = await outdoorAccessService.bulkGrantAccess({ empCodes: ['HO1E', 'SITE1E'], from: MON, to: MON, duty: 'Official Work', place: 'Bulk Office 2', ref: 'bulk-test-2', by: 'hr@test.local' });
      const ho = results.find((r) => r.empCode === 'HO1E');
      const site = results.find((r) => r.empCode === 'SITE1E');
      const activeSite = await outdoorAccessService.activeAccessToday('SITE1E', MON);
      return ho.ok === false && /overlap/i.test(ho.error) && site.ok === true && Boolean(activeSite) && activeSite.ref === 'bulk-test-2';
    });
    await checkAsync('cleanup: revoke the bulk-test grants so later tests in this file see a clean slate', async () => {
      const rows = await outdoorAccessService.listRecords();
      const toRevoke = rows.filter((r) => r.ref === 'bulk-test-1' || r.ref === 'bulk-test-2');
      await Promise.all(toRevoke.map((r) => outdoorAccessService.revokeAccess(r.id, 'hr@test.local')));
      return toRevoke.length === 3;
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
    await checkAsync('POST /outdoor-access/bulk-grant - Payroll only (no apOutdoor write) gets 403, no record created', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/outdoor-access/bulk-grant', { email: 'payroll-p4@test.local', body: { empCodes: ['HO1E'], from: MON, to: MON, duty: 'Official Work', place: 'X', ref: 'gate-test' } });
      return res.status === 403;
    });
    await checkAsync('POST /outdoor-access/bulk-grant - Approvals only (has apOutdoor write) succeeds, one real record per employee', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/outdoor-access/bulk-grant', { email: 'approvals-p4@test.local', body: { empCodes: ['HO1E', 'SALE1E'], from: MON, to: MON, duty: 'Official Work', place: 'Route Gate Test', ref: 'route-gate-test' } });
      if (res.status === 403 || !res.body.ok) return false;
      const rows = await outdoorAccessService.listRecords();
      const mine = rows.filter((r) => r.ref === 'route-gate-test');
      await Promise.all(mine.map((r) => outdoorAccessService.revokeAccess(r.id, 'hr@test.local')));
      return res.body.results.every((r) => r.ok) && mine.length === 2;
    });
    await checkAsync('GET /outdoor-requests - "odrNotify" write-hook: a decided request carries a REAL, freshly-normalized empPhone from Employee Data (10-digit "9830011223" -> "919830011223", never the raw sheet value)', async () => {
      const r = await outdoorRequestService.createRequest({ empCode: 'ODRNOTIFY1E', from: MON, to: MON, duty: 'Official Work', place: 'Salt Lake Office', reason: 'client visit' });
      await outdoorRequestService.decideRequest(r.record.id, 'Approved', { by: 'hr@test.local' });
      const res = await callRoute(attendancePayrollRoutes, 'get', '/outdoor-requests', { email: 'owner-p4@ap-phase4-test.local' });
      const item = (res.body.items || []).find((x) => x.id === r.record.id);
      return Boolean(item) && item.empPhone === '919830011223';
    });
    await checkAsync('GET /outdoor-requests - an employee with no contact number on file gets empPhone: null (never a guessed/blank value)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/outdoor-requests', { email: 'owner-p4@ap-phase4-test.local' });
      const item = (res.body.items || []).find((x) => x.empCode === 'LEAVE1E');
      return Boolean(item) && item.empPhone === null;
    });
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
