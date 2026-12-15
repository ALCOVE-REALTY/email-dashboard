// Attendance & Payroll (WI) - Late/Grace/OT/Working-hours feature
// (docs/attendance-payroll/PLAN_late_grace_ot.md). Covers the engine-level
// gaps from that plan's gap list: graceAttempts counter, OT decoupled from
// policy.otCO, the FLEXI/FIXED OT-boundary conditional, otThresholdMin/
// otRoundingMin, the optional veryLateCutoff tier (default off = zero
// behavior change), and the off-day Comp-off badge note. Fully
// deterministic, zero Claude API calls, zero real Sheets/Drive calls.
// Run with `node scripts/check-attendance-payroll-late-grace-ot.js`.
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
  { employeeId: 'HO1E', name: 'HO Weekday Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'SALE1E', name: 'Sales Tester', department: 'Sales', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'SITE1E', name: 'Site Tester', department: 'Operations', status: 'ACTIVE', contactNumber: '' }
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
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');

  const ANCHOR = '2031-02-01';
  const MON = nextDateForWeekday(1, ANCHOR, payCycleService);
  const SUN = nextDateForWeekday(0, ANCHOR, payCycleService);

  try {
    const EFF = payCycleService.currentCycleStartYmd();
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'HO1E', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SALE1E', policyCode: 'SALES', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SITE1E', policyCode: 'SITE', by: 'owner@test.local' });

    console.log('='.repeat(70));
    console.log('Shift Rules schema - type/veryLateCutoff/otThresholdMin/otRoundingMin seeded correctly');
    console.log('='.repeat(70));
    check('HO1 seeded as FLEXI', ruleVersionEngine.SEED_SHIFTS.HO1.type === 'FLEXI');
    check('SALES1 seeded as FLEXI', ruleVersionEngine.SEED_SHIFTS.SALES1.type === 'FLEXI');
    check('S1 (Site) seeded as FIXED', ruleVersionEngine.SEED_SHIFTS.S1.type === 'FIXED');
    check('S2 (Site night) seeded as FIXED', ruleVersionEngine.SEED_SHIFTS.S2.type === 'FIXED');
    check('every working shift seeded with veryLateCutoff unset (zero behavior change by default)',
      ['HO1', 'HO2', 'SALES1', 'S1', 'S2'].every((c) => !ruleVersionEngine.SEED_SHIFTS[c].veryLateCutoff));
    check('HO/SALES/SITE policies seeded with otThresholdMin 30 / otRoundingMin 15',
      ['HO', 'SALES', 'SITE'].every((c) => ruleVersionEngine.SEED_POLICIES[c].otThresholdMin === 30 && ruleVersionEngine.SEED_POLICIES[c].otRoundingMin === 15));

    console.log('='.repeat(70));
    console.log('graceAttempts - counts every grace-window IN, excused or rejected (distinct from graceUsed)');
    console.log('='.repeat(70));
    await checkAsync('HO IN 10:05 (1st grace, excused): graceAttempts=1, graceUsed=1', async () => {
      const ctx = { graceUsed: 0, graceAttempts: 0 };
      const r = await attendanceEngine.evalDay('HO1E', MON, ctx, [{ i: 605, o: 1120 }]);
      return r.graceAttempts === 1 && ctx.graceUsed === 1 && r.grace === true;
    });
    await checkAsync('HO IN 10:05, 5 graces already used: 6th grace-window IN -> HD, graceAttempts=6, graceUsed stays 5', async () => {
      const ctx = { graceUsed: 5, graceAttempts: 5 };
      const r = await attendanceEngine.evalDay('HO1E', MON, ctx, [{ i: 605, o: 1120 }]);
      return r.status === 'HD' && r.graceAttempts === 6 && ctx.graceUsed === 5 && r.grace === false;
    });

    console.log('='.repeat(70));
    console.log('OT decoupled from policy.otCO - HO (otCO:false) now shows OT, still earns no Comp-off');
    console.log('='.repeat(70));
    await checkAsync('HO IN 09:00, OUT 19:30 (1h after reqOut 18:30): ot=1h, co=0 (otCO false for HO)', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1170 }]);
      return Math.abs(r.ot - 1) < 0.01 && r.co === 0;
    });

    console.log('='.repeat(70));
    console.log('OT boundary - FLEXI (HO) waits for max(shift end, reqOut); FIXED (Site) unchanged (shift end)');
    console.log('='.repeat(70));
    await checkAsync('HO late IN 10:05 (reqOut pushed to 18:35), OUT 19:00: 25min past reqOut (would be 30min/non-zero if wrongly anchored to shift-end 18:30) -> ot=0, proving the reqOut anchor, not shift-end', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, { graceUsed: 0 }, [{ i: 605, o: 1140 }]);
      return r.reqOut === 1115 && r.ot === 0;
    });
    await checkAsync('HO late IN 10:05, OUT 19:12 (37min past reqOut 18:35): rounds down to 30min OT', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, { graceUsed: 0 }, [{ i: 605, o: 1152 }]);
      return Math.abs(r.ot - 30 / 60) < 0.001;
    });
    await checkAsync('Site (FIXED) IN 08:00 OUT next-day 05:00: OT boundary still shift end (18:00), unaffected by FLEXI change', async () => {
      const r = await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1740 }]);
      return Math.abs(r.ot - 11) < 0.01;
    });

    console.log('='.repeat(70));
    console.log('otThresholdMin / otRoundingMin');
    console.log('='.repeat(70));
    await checkAsync('HO on-time IN 09:00, OUT 18:50 (20min OT, below 30min threshold) -> ot=0', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1130 }]);
      return r.ot === 0;
    });
    await checkAsync('HO on-time IN 09:00, OUT 19:07 (37min OT, above threshold) rounds DOWN to 30min', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1147 }]);
      return Math.abs(r.ot - 30 / 60) < 0.001;
    });

    console.log('='.repeat(70));
    console.log('veryLateCutoff - optional, default unset = zero behavior change; set + exceeded = forced Half Day');
    console.log('='.repeat(70));
    await checkAsync('HO default (no veryLateCutoff): very-late IN 11:00 still just normal lateAct=HD outcome, r.veryLate=false', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 660, o: 1170 }]);
      return r.status === 'HD' && r.veryLate === false;
    });
    await checkAsync('Shift Rules save: veryLateCutoff persists and is read back by shiftOf', async () => {
      const EFF2 = payCycleService.currentCycleStartYmd();
      const saveRes = await ruleVersionEngine.saveShift({
        effectiveFrom: EFF2, isNew: false, code: 'HO1', name: 'General Shift', off: false,
        s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5,
        lateAct: 'HD', type: 'FLEXI', veryLateCutoff: '11:30', by: 'owner@test.local'
      });
      if (!saveRes.ok) return false;
      const shift = await ruleVersionEngine.shiftOf('HO1E', MON);
      return shift.veryLateCutoff === '11:30';
    });
    await checkAsync('With veryLateCutoff=11:30 set: IN 11:35 forces Half Day with r.veryLate=true', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 695, o: 1170 }]);
      return r.status === 'HD' && r.veryLate === true;
    });
    await checkAsync('With veryLateCutoff=11:30 set: IN 11:00 (before cutoff) unaffected, r.veryLate=false', async () => {
      const r = await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 660, o: 1170 }]);
      return r.veryLate === false;
    });

    console.log('='.repeat(70));
    console.log('Off-day (weekly-off/holiday) Comp-off badge note');
    console.log('='.repeat(70));
    await checkAsync('HO Sunday worked 9h -> 1 Comp-off, coBadgeNote shows "pending approval"', async () => {
      const r = await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 540 }]);
      return r.co === 1 && r.coBadgeNote === 'Comp-off earned: 1 day (pending approval)';
    });
    await checkAsync('HO Sunday worked 5h -> 0.5 Comp-off, coBadgeNote shows "½ day"', async () => {
      const r = await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 300 }]);
      return r.co === 0.5 && r.coBadgeNote === 'Comp-off earned: ½ day (pending approval)';
    });
    await checkAsync('HO Sunday worked 4h -> 0 Comp-off, no coBadgeNote', async () => {
      const r = await attendanceEngine.evalDay('HO1E', SUN, null, [{ i: 0, o: 240 }]);
      return r.co === 0 && r.coBadgeNote === undefined;
    });

    console.log('='.repeat(70));
    console.log('shiftType field - exposed on every working-day result');
    console.log('='.repeat(70));
    await checkAsync('HO day result carries shiftType FLEXI', async () => (await attendanceEngine.evalDay('HO1E', MON, null, [{ i: 540, o: 1050 }])).shiftType === 'FLEXI');
    await checkAsync('Site day result carries shiftType FIXED', async () => (await attendanceEngine.evalDay('SITE1E', MON, null, [{ i: 480, o: 1080 }])).shiftType === 'FIXED');

    console.log('='.repeat(70));
    console.log('Phase 2 - Live punch wiring (evalToday) + the new "reqOut can never cross shift end" rule');
    console.log('='.repeat(70));
    await checkAsync('HO IN 13:25 (805min, past grace entirely -> lateHD already) - forcedHalfDay, the Half Day hint shows the HALF-day OUT time (5:55 PM), never the (impossible) full-day reqOut (9:55 PM)', async () => {
      const r = await attendanceEngine.evalToday('HO1E', MON, [{ i: 805, o: null }]);
      return r.punched === true && r.impossibleFullDay === true && r.forcedHalfDay === true
        && r.reqOut === 1315 && r.halfOut === 1075
        && r.message === 'Late arrival — today will be Half Day. Half day OUT after 5:55 PM.'
        && !/9:55 PM/.test(r.message);
    });
    await checkAsync('Site IN 08:30 (30min late, open-ended MARK - lateHD is NOT set by the late mechanism itself) - STILL forcedHalfDay, purely because reqOut (6:30 PM) mathematically exceeds shift end (6:00 PM) - proves the rule fires on EITHER trigger independently, not just lateHD', async () => {
      const r = await attendanceEngine.evalToday('SITE1E', MON, [{ i: 510, o: null }]);
      return r.punched === true && r.late === true && r.lateMark === true
        && r.impossibleFullDay === true && r.forcedHalfDay === true
        && r.reqOut === 1110 && r.halfOut === 810
        && r.message === 'Late arrival — today will be Half Day. Half day OUT after 1:30 PM.';
    });
    await checkAsync('Site IN exactly on time (08:00) - reqOut (6:00 PM) exactly EQUALS shift end, not "crosses" it - forcedHalfDay stays false (boundary case, reqOut > eMin is strict)', async () => {
      const r = await attendanceEngine.evalToday('SITE1E', MON, [{ i: 480, o: null }]);
      return r.impossibleFullDay === false && r.forcedHalfDay === false && r.reqOut === 1080
        && r.message === 'Required OUT: 6:00 PM to complete your 10h.';
    });
    await checkAsync('HO IN on time, within an excused grace occasion - live hint shows the grace-used message with the real required-OUT time, not the Half Day message', async () => {
      const r = await attendanceEngine.evalToday('HO1E', MON, [{ i: 605, o: null }]);
      return r.grace === true && r.forcedHalfDay === false
        && /^Grace used: 1 of 5 this cycle\. Complete 8\.5h/.test(r.message);
    });
    await checkAsync('HO IN already OUT (day closed) with real OT above threshold - message includes the Overtime line', async () => {
      const r = await attendanceEngine.evalToday('HO1E', MON, [{ i: 540, o: 1160 }]);
      return r.ot > 0 && /Overtime today:/.test(r.message);
    });
  } finally {
    console.log('='.repeat(70));
    console.log(pass + ' passed, ' + fail + ' failed');
    if (failures.length) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  }
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
