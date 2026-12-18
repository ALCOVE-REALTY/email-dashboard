// Attendance & Payroll (WI) - NO-FAKE-ATTENDANCE fix (item C2, 2026-12,
// direct instruction, live incident AR000356): a real, authenticated
// employee's genuinely-empty past attendance (e.g. before they ever
// started real punching) was showing as a fully populated, fabricated
// "23 Present" cycle, because getDaysRaw()'s synthetic session generator
// (genSes) ran unconditionally for any day with no real punch, with no
// gate distinguishing a real session from the owner's own pure demo/
// preview source. Fixed via server-bridged POLICY.realData (always true
// for a real session, see check-attendance-payroll-bridge.js's own tests
// for the server-side injection) and POLICY.attendanceStartDate
// (AP_ATTENDANCE_START_DATE). This suite drives the REAL
// public/attendx-demo/demo-engine.js file in a real headless browser and
// confirms:
//   1. POLICY.realData=false (the demo's own default) - UNCHANGED
//      behavior: a past day with no real punch still gets a synthetic
//      "Present" day (zero regression for the owner's own demo editing).
//   2. POLICY.realData=true, no attendanceStartDate - a past working day
//      with no real punch becomes a genuine Absent ('A'), never a
//      synthetic Present.
//   3. POLICY.realData=true + attendanceStartDate AFTER that day -
//      becomes 'NR' (No Record), excluded from LOP/payable/attPct.
//   4. POLICY.realData=true + attendanceStartDate ON/BEFORE that day -
//      stays a genuine Absent, not NR (the boundary is exact).
//   5. A day WITH a real punch is shown truthfully even if it's before
//      attendanceStartDate (the start date never hides REAL data).
//   6. summ()'s attPct/base calculation correctly excludes NR days.
//   7. POLICY.payrollReady=false hides the Payslip quick-action from the
//      Home screen; insights() never shows an LOP "approx ₹" salary-impact
//      line in EITHER payrollReady state - the LOP card itself was removed
//      entirely from insights() (direct instruction, ESS live-polish item
//      7, 2026-12), independent of payrollReady.
// Run with `node scripts/check-attendance-payroll-no-fake-attendance-ui.js`.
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

let PORT;
const SD = '2026-12-07'; // a real Monday -> HO1 shift (09:00-18:30) for ME='ALC1042'
// Frozen "now" must be clearly AFTER SD, same pay cycle (25th-24th) - SD is
// the day under test and must be evaluated as a genuinely PAST day, never
// as "today" (which would hit getDaysRaw's own live/today-only branches
// instead of the normal past-day evaluation path this suite exercises).
const NOW = '2026-12-20T20:00:00+05:30';

function startServer() {
  // NOTE (found while building this suite): without an explicit charset,
  // the browser defaults to misreading these non-ASCII bytes (currency
  // symbols, en-dashes), corrupting any assertion that checks rendered
  // text containing them - charset=utf-8 on BOTH responses fixes it.
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html><body><div id="uav" class="chipu"><span class="nm"></span></div><script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// fakeIso freezes "today" - the test day (SD) is always in the PAST relative
// to it, so getDaysRaw's own future/live-shift branches never interfere.
async function readDay(browser, fakeIso, policyOverrides) {
  const page = await browser.newPage();
  await page.addInitScript((iso) => {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(iso); else super(...args); }
      static now() { return new RealDate(iso).getTime(); }
    }
    window.Date = FakeDate;
  }, fakeIso);
  await page.goto('http://localhost:' + PORT + '/');
  const result = await page.evaluate(({ policyOverrides, SD }) => {
    Object.assign(POLICY, policyOverrides);
    PUNCHES = [];
    const days = getDaysRaw(ME, cycleOf(SD));
    const day = days.find((d) => d.date === SD);
    const s = summ(days);
    return { status: day.status, note: day.note, s: { total: s.total, A: s.A, NR: s.NR, P: s.P, lop: s.lop, payable: s.payable, attPct: s.attPct } };
  }, { policyOverrides, SD });
  await page.close();
  return result;
}

async function readDayWithRealPunch(browser, fakeIso, policyOverrides) {
  const page = await browser.newPage();
  await page.addInitScript((iso) => {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(iso); else super(...args); }
      static now() { return new RealDate(iso).getTime(); }
    }
    window.Date = FakeDate;
  }, fakeIso);
  await page.goto('http://localhost:' + PORT + '/');
  const result = await page.evaluate(({ policyOverrides, SD }) => {
    Object.assign(POLICY, policyOverrides);
    PUNCHES = [
      { id: 1, emp: ME, type: 'IN', date: SD, sd: SD, ts: SD + 'T09:00:00+05:30', face: true },
      { id: 2, emp: ME, type: 'OUT', date: SD, sd: SD, ts: SD + 'T18:30:00+05:30', face: true }
    ];
    const days = getDaysRaw(ME, cycleOf(SD));
    const day = days.find((d) => d.date === SD);
    return { status: day.status };
  }, { policyOverrides, SD });
  await page.close();
  return result;
}

async function readHomeAndInsights(browser, fakeIso, policyOverrides) {
  const page = await browser.newPage();
  await page.addInitScript((iso) => {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(iso); else super(...args); }
      static now() { return new RealDate(iso).getTime(); }
    }
    window.Date = FakeDate;
  }, fakeIso);
  await page.goto('http://localhost:' + PORT + '/');
  const result = await page.evaluate(({ policyOverrides, SD }) => {
    Object.assign(POLICY, policyOverrides);
    // Force a real LOP day so insights() actually emits the LOP line.
    PUNCHES = [];
    const days = getDaysRaw(ME, cycleOf(SD));
    const s = summ(days);
    const e = emp(ME);
    const homeHtml = mDash();
    const insightsHtml = insights(days, s, e).join('');
    const payslipHtml = V.payslip();
    return { homeHtml, insightsHtml, payslipHtml, lop: s.lop };
  }, { policyOverrides, SD });
  await page.close();
  return result;
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('POLICY.realData gates the synthetic session generator (genSes)');
    console.log('='.repeat(70));
    const demoDefault = await readDay(browser, NOW, { realData: false, attendanceStartDate: null });
    check('POLICY.realData=false (demo default) - a past day with no real punch is NOT Absent/NR (synthetic genSes still fills it in, unchanged demo behavior)', demoDefault.status !== 'A' && demoDefault.status !== 'NR');

    const realNoStart = await readDay(browser, NOW, { realData: true, attendanceStartDate: null });
    check('POLICY.realData=true, no attendanceStartDate - a past working day with no real punch is a genuine Absent, never a synthetic Present', realNoStart.status === 'A');

    console.log('='.repeat(70));
    console.log('POLICY.attendanceStartDate distinguishes "not tracked yet" (NR) from genuine Absent');
    console.log('='.repeat(70));
    const beforeStart = await readDay(browser, NOW, { realData: true, attendanceStartDate: '2026-12-10' });
    check('a day BEFORE attendanceStartDate, no real punch -> NR (No Record), not Absent', beforeStart.status === 'NR');
    check('the NR day carries a clear "no attendance records before" note', /No attendance records before/.test(beforeStart.note));

    const onStart = await readDay(browser, NOW, { realData: true, attendanceStartDate: SD });
    check('a day exactly ON attendanceStartDate, no real punch -> genuine Absent, not NR (boundary is exact, start date itself IS tracked)', onStart.status === 'A');

    const afterStart = await readDay(browser, NOW, { realData: true, attendanceStartDate: '2026-12-01' });
    check('a day AFTER attendanceStartDate, no real punch -> genuine Absent, not NR', afterStart.status === 'A');

    console.log('='.repeat(70));
    console.log('A real punch is NEVER hidden/overridden by attendanceStartDate, even if the punch predates it');
    console.log('='.repeat(70));
    const realPunchBeforeStart = await readDayWithRealPunch(browser, NOW, { realData: true, attendanceStartDate: '2026-12-10' });
    check('a REAL punch on a day before attendanceStartDate still shows its real, worked status (never NR)', realPunchBeforeStart.status !== 'NR' && realPunchBeforeStart.status !== 'A');

    console.log('='.repeat(70));
    console.log('summ() excludes NR days from attPct/base (an NR day never inflates or deflates the attendance %)');
    console.log('='.repeat(70));
    const nrSumm = await readDay(browser, NOW, { realData: true, attendanceStartDate: '2026-12-31' });
    check('summ() counts the NR day in s.NR, not in s.A', nrSumm.s.NR >= 1 && nrSumm.s.A === 0);
    check('summ() never counts an NR day toward LOP/payable (it is not a real absence)', nrSumm.s.lop === 0);

    console.log('='.repeat(70));
    console.log('POLICY.payrollReady hides Payslip; insights() never shows an LOP "approx Rs" salary estimate (LOP card removed entirely, ESS item 7)');
    console.log('='.repeat(70));
    const payrollOff = await readHomeAndInsights(browser, NOW, { realData: true, attendanceStartDate: null, payrollReady: false });
    check('payrollReady:false - Home screen quick-actions never show "Payslip"', !/Payslip/.test(payrollOff.homeHtml));
    check('payrollReady:false - V.payslip() shows a "not ready" message instead of real salary figures', /isn't live/i.test(payrollOff.payslipHtml));
    if (payrollOff.lop > 0) {
      check('payrollReady:false - insights() never shows an "approx Rs" salary estimate (LOP card removed entirely)', !/≈\s*₹/.test(payrollOff.insightsHtml));
    } else {
      check('(setup) a real LOP day existed for the payrollReady:false insights check', false);
    }

    const payrollOn = await readHomeAndInsights(browser, NOW, { realData: true, attendanceStartDate: null, payrollReady: true });
    check('payrollReady:true (post-Phase-2) - Home screen quick-actions DO show "Payslip" again', /Payslip/.test(payrollOn.homeHtml));
    if (payrollOn.lop > 0) {
      check('payrollReady:true - insights() STILL never shows an "approx Rs" salary estimate (LOP card removed entirely, independent of payrollReady)', !/≈\s*₹/.test(payrollOn.insightsHtml));
    } else {
      check('(setup) a real LOP day existed for the payrollReady:true insights check', false);
    }
  } finally {
    await browser.close();
    server.close();
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) {
    console.log('Failures:');
    failures.forEach((f) => console.log(' -', f));
  }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('Suite crashed:', err); process.exit(1); });
