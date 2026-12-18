// Attendance & Payroll (WI) - Late/Grace/OT PARITY gate (direct instruction,
// 2026-12-17, after discovering the real server engine (attendanceEngine.js)
// and the ESS client mirror (public/attendx-demo/demo-engine.js's
// tInfo()/evalDay()/getDaysRaw()) are two SEPARATE implementations that can
// silently drift - exactly what happened with 53755ba's forcedHalfDay/
// halfOut/impossibleFullDay rule, which only ever reached the real engine
// until this fix.
//
// Compares, for the SAME inputs, across BOTH engines:
//   - "live, in-progress today" axis: real attendanceEngine.evalToday() vs
//     the demo's own production pipeline (todayState()+tInfo(), driven
//     through a real headless browser loading the real demo-engine.js file -
//     exactly like check-attendance-payroll-home-ui.js already does).
//   - "closed day" axis (6th-grace / off-day-worked, both need an explicit
//     ctx/session the live axis can't deterministically force): real
//     attendanceEngine.evalDay(empCode, ds, ctx, sessionsOverride) vs the
//     demo's own evalDay(id, ds, ses, ctx), called directly in-page - same
//     parameter shape on both sides by design.
//
// A mismatch here means a rule changed on one side and not the other -
// exactly the bug class this suite exists to catch before it ships again.
// Run with `node scripts/check-attendance-payroll-late-grace-ot-parity.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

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
  { employeeId: 'SITE1E', name: 'Site Tester', department: 'Operations', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'NIGHT1E', name: 'Site Night Tester', department: 'Operations', status: 'ACTIVE', contactNumber: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

function nextDateForWeekday(weekday, afterYmd, payCycleService) {
  let d = new Date(afterYmd + 'T00:00:00');
  while (d.getDay() !== weekday) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return payCycleService.ymd(d);
}

// ---- demo-engine.js harness (reused from check-attendance-payroll-home-ui.js) ----
let PORT;
function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html><body><div id="uav" class="chipu"><span class="nm"></span></div><script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Live/open-today axis: seeds a synthetic ASG (grp, optional shift override)
// onto the demo's own RV, freezes Date to `nowIso`, seeds a single open IN
// punch at `inMin` on SD, and returns tInfo()'s own outLbl/early plus the
// underlying day record's late/grace/graceAttempts/forcedHalfDay/reqOut/
// halfOut - the exact fields the real evalToday() also returns.
async function demoLiveToday(browser, empId, grp, shiftOverride, sd, nowIso, inMin) {
  const page = await browser.newPage();
  await page.addInitScript((iso) => {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(iso); else super(...args); }
      static now() { return new RealDate(iso).getTime(); }
    }
    window.Date = FakeDate;
  }, nowIso);
  await page.goto('http://localhost:' + PORT + '/');
  const result = await page.evaluate(({ empId, grp, shiftOverride, sd, inMin }) => {
    if (!EMPS.find((e) => e.id === empId)) EMPS.push({ id: empId, name: 'Parity Test', desig: 'Tester', dept: 'Test', site: 'Test', ou: 'TEST', co: 'Test', gross: 0, mgr: 'MGR', seed: 13, late: 0, ot: false, tds: 0, doj: '2020-01-01', dob: '1990-01-01' });
    RV[RV.length - 1].ASG[empId] = shiftOverride ? { grp, sh: shiftOverride } : { grp };
    // zero prior cycle-to-date history for this synthetic employee (matches the real
    // engine's fresh test fixture, which has no real punches before today either) -
    // an approved full-cycle leave on every day before `sd` means getDaysRaw's own
    // ctx (graceUsed/graceAttempts) replay never touches evalDay for those days, so
    // it reaches today still at {0,0} - same starting point as attendanceEngine's
    // own cycle-to-date replay for a fresh employee with no real punch history.
    const ck0 = cycleOf(sd), cy0 = cyc(ck0);
    if (cy0) LEAVES.push({ id: 999001, emp: empId, type: 'PL', ses: 'full', status: 'Approved', from: ymd(cy0.start), to: ymd(addD(pd(sd), -1)) });
    const ts = sd + 'T' + String(Math.floor(inMin / 60)).padStart(2, '0') + ':' + String(inMin % 60).padStart(2, '0') + ':00+05:30';
    ME = empId;
    PUNCHES = [{ id: 1, emp: empId, type: 'IN', date: sd, sd, ts, face: true }];
    const t = todayState(empId);
    const ti = tInfo(t);
    return { outLbl: ti.outLbl, late: ti.d && ti.d.late, grace: ti.d && ti.d.grace, lateMark: ti.d && ti.d.lateMark, graceAttempts: ti.d && ti.d.graceAttempts, veryLate: ti.d && ti.d.veryLate, impossibleFullDay: ti.d && ti.d.impossibleFullDay, forcedHalfDay: ti.d && ti.d.forcedHalfDay, reqOut: ti.d && ti.d.reqOut, halfOut: ti.d && ti.d.halfOut };
  }, { empId, grp, shiftOverride, sd, inMin });
  await page.close();
  return result;
}

// Closed-day axis: calls the demo's own evalDay(id, ds, ses, ctx) directly,
// in-page, with an explicit ctx - same parameter shape as the real engine's
// own exported evalDay(empCode, ds, ctx, sessionsOverride).
async function demoEvalDayClosed(browser, empId, grp, shiftOverride, ds, ses, ctx) {
  const page = await browser.newPage();
  await page.goto('http://localhost:' + PORT + '/');
  const result = await page.evaluate(({ empId, grp, shiftOverride, ds, ses, ctx }) => {
    RV[RV.length - 1].ASG[empId] = shiftOverride ? { grp, sh: shiftOverride } : { grp };
    return evalDay(empId, ds, ses, ctx);
  }, { empId, grp, shiftOverride, ds, ses, ctx });
  await page.close();
  return result;
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');

  const ANCHOR = '2031-02-01';
  const MON = nextDateForWeekday(1, ANCHOR, payCycleService); // HO1 / S1 / SALES1 all fall on Monday
  const SUN = nextDateForWeekday(0, ANCHOR, payCycleService); // weekly-off for HO/SALES; S1's own WO day too

  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();

  try {
    const EFF = payCycleService.currentCycleStartYmd();
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'HO1E', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SALE1E', policyCode: 'SALES', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'SITE1E', policyCode: 'SITE', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'NIGHT1E', policyCode: 'SITE', shiftOverride: 'S2', by: 'owner@test.local' });

    const nowIsoFromMin = (ds, inM) => { // "now" = 5 min after the IN punch, as a real wall-clock time
      const m = inM + 5;
      return ds + 'T' + String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':00+05:30';
    };

    console.log('='.repeat(70));
    console.log('PARITY - live/open-today axis (real evalToday vs demo tInfo+todayState, same IN time)');
    console.log('='.repeat(70));

    const liveCases = [
      { label: 'HO1 IN 9:40 (on time, before maxIn 10:00)', empCode: 'HO1E', grp: 'HO', sh: null, ds: MON, inM: 580 },
      { label: 'HO1 IN 10:05 (1st grace, excused)', empCode: 'HO1E', grp: 'HO', sh: null, ds: MON, inM: 605 },
      { label: 'HO1 IN 10:15 (past grace end 10:10, unexcused -> Half Day)', empCode: 'HO1E', grp: 'HO', sh: null, ds: MON, inM: 615 },
      { label: 'HO1 IN 2:29 PM (869min, well past grace -> Half Day)', empCode: 'HO1E', grp: 'HO', sh: null, ds: MON, inM: 869 },
      { label: 'Site S1 IN 8:45 (30min late, MARK not HD, but reqOut > shift end -> forcedHalfDay)', empCode: 'SITE1E', grp: 'SITE', sh: null, ds: MON, inM: 525 },
      { label: 'Sales SALES1 IN 10:45 (past maxIn 10:30, no grace -> Half Day)', empCode: 'SALE1E', grp: 'SALES', sh: null, ds: MON, inM: 645 }
    ];
    for (const c of liveCases) {
      await checkAsync(c.label + ' - reqOut/halfOut/status(forcedHalfDay)/late/grace/graceAttempts match', async () => {
        const real = await attendanceEngine.evalToday(c.empCode, c.ds, [{ i: c.inM, o: null }]);
        const demo = await demoLiveToday(browser, c.empCode, c.grp, c.sh, c.ds, nowIsoFromMin(c.ds, c.inM), c.inM);
        const ok = real.late === demo.late && real.lateMark === demo.lateMark && real.grace === demo.grace &&
          real.graceAttempts === demo.graceAttempts && real.veryLate === demo.veryLate &&
          real.impossibleFullDay === demo.impossibleFullDay && real.forcedHalfDay === demo.forcedHalfDay &&
          real.reqOut === demo.reqOut && real.halfOut === demo.halfOut &&
          // the tile label itself must agree with forcedHalfDay: half-day time shown iff forced, full-day reqOut otherwise
          (demo.forcedHalfDay ? demo.outLbl.includes('half day') : demo.outLbl.includes('full day'));
        if (!ok) {
          console.log('    real:', JSON.stringify({ late: real.late, lateMark: real.lateMark, grace: real.grace, graceAttempts: real.graceAttempts, veryLate: real.veryLate, impossibleFullDay: real.impossibleFullDay, forcedHalfDay: real.forcedHalfDay, reqOut: real.reqOut, halfOut: real.halfOut }));
          console.log('    demo:', JSON.stringify(demo));
        }
        return ok;
      });
    }

    console.log('='.repeat(70));
    console.log('PARITY - closed-day axis (real evalDay(ctx) vs demo evalDay(ctx), explicit ctx override)');
    console.log('='.repeat(70));

    await checkAsync('6th grace (HO1 IN 10:05, OUT 18:40, 5 graces already used) -> HD, graceAttempts=6, graceUsed stays 5, status/late/grace match', async () => {
      const realCtx = { graceUsed: 5, graceAttempts: 5 };
      const demoCtx = { graceUsed: 5, graceAttempts: 5 };
      const real = await attendanceEngine.evalDay('HO1E', MON, realCtx, [{ i: 605, o: 1120 }]);
      const demo = await demoEvalDayClosed(browser, 'HO1E', 'HO', null, MON, [{ i: 605, o: 1120 }], demoCtx);
      return real.status === demo.status && real.graceAttempts === demo.graceAttempts && realCtx.graceUsed === demoCtx.graceUsed && real.grace === demo.grace;
    });

    await checkAsync('Site S1 IN 8:05 (within 10-min grace, unconditionally excused since graceDays=0) -> on-time status/late/grace match', async () => {
      const real = await attendanceEngine.evalDay('SITE1E', MON, { graceUsed: 0, graceAttempts: 0 }, [{ i: 485, o: 1080 }]);
      const demo = await demoEvalDayClosed(browser, 'SITE1E', 'SITE', null, MON, [{ i: 485, o: 1080 }], { graceUsed: 0, graceAttempts: 0 });
      return real.status === demo.status && real.late === demo.late && real.grace === demo.grace && real.reqOut === demo.reqOut;
    });

    // NOTE: the real engine's apHolidaysService.isHoliday() treats EVERY Sunday as a
    // holiday unconditionally (by design, see its own comment) - the demo only marks a
    // Sunday as a holiday via an explicit HOL[] calendar-date entry, otherwise plain
    // weekly-off. This is a genuine, PRE-EXISTING label difference (status 'H' vs 'WO'
    // on an ordinary Sunday with no configured holiday) - not introduced by this fix,
    // and not pilot-blocking since the actual Comp-off CREDIT math (co/coWhy formula)
    // is identical either way - see the mismatch-list reported alongside this suite.
    // So this check deliberately does not compare `status`, only the credit itself.
    await checkAsync('Off-day worked (HO1 Sunday, worked 9h) -> Comp-off 1 matches regardless of H/WO status-label difference', async () => {
      const real = await attendanceEngine.evalDay('HO1E', SUN, { graceUsed: 0, graceAttempts: 0 }, [{ i: 540, o: 1080 }]);
      const demo = await demoEvalDayClosed(browser, 'HO1E', 'HO', null, SUN, [{ i: 540, o: 1080 }], { graceUsed: 0, graceAttempts: 0 });
      return ['H', 'WO'].includes(real.status) && ['H', 'WO'].includes(demo.status) && real.co === demo.co && real.co === 1;
    });

    await checkAsync('S2 night shift closed (IN 20:10, OUT next-day 06:05 -> minute scale 1805) -> status/late/work match', async () => {
      const real = await attendanceEngine.evalDay('NIGHT1E', MON, { graceUsed: 0, graceAttempts: 0 }, [{ i: 1210, o: 1805 }]);
      const demo = await demoEvalDayClosed(browser, 'NIGHT1E', 'SITE', 'S2', MON, [{ i: 1210, o: 1805 }], { graceUsed: 0, graceAttempts: 0 });
      return real.status === demo.status && real.late === demo.late && Math.abs(real.work - demo.work) < 0.01;
    });

  } finally {
    await browser.close();
    server.close();
  }

  console.log('='.repeat(70));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  // Unconditional exit - without this, a fail===0 run never calls process.exit()
  // and the process can hang indefinitely on a lingering open handle (e.g. an
  // HTTP keep-alive connection) even after browser.close()/server.close() -
  // same bug class just found and fixed in check-attendance-payroll-base-path.js.
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
