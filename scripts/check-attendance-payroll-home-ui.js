// Attendance & Payroll (WI) - AttendX Home screen, rule confirm + new
// feature (direct instruction, 2026-12):
// (1) CONFIRM the punch button state machine - no IN yet today -> "Punch
//     IN"; after the first IN, ALWAYS "Punch OUT" (never reverts to "Punch
//     IN"), every extra OUT just updates the last-out.
// (2) NEW "early OUT" hint (ported from the demo source's own tInfo()) - an
//     OUT recorded before the shift's own end time, while "now" is still
//     within shift-end+4h, shows the OUT-time label as "LAST CHECK-OUT" (not
//     "CHECK-OUT") plus a .hint-early note naming the real shift end time
//     (12-hour format, e.g. "6:30 PM" - the shared time-formatter fix,
//     2026-12-15); a LATER OUT at/after shift end clears both back to
//     normal, and the hint itself expires (reverts to "CHECK-OUT") once
//     "now" moves past shift-end+4h even with no further punch.
// (3) VERIFY the Home screen's own WORKED figure is the RAW first-IN ->
//     last-OUT span (never clipped to the shift's own start time) - the
//     real engine (evalDay, see check-attendance-payroll-phase4.js) DOES
//     clip to shift start; the two are intentionally different numbers.
//
// Drives the REAL public/attendx-demo/demo-engine.js file (not a
// re-implementation) in a real headless browser, using its own built-in
// demo fixture data (ME='ALC1042', HO1 shift 09:00-18:30 on weekdays) -
// PUNCHES and the page's own Date are overridden per scenario (the bare
// PUNCHES/ME identifiers share the page's classic-script global lexical
// scope with demo-engine.js - the exact same mechanism this app's own
// apBridgeWrite.js write-path already relies on and documents), then
// todayState()/tInfo() (plain top-level function declarations, so already
// window-exposed) are called exactly as the real Home screen (mDash())
// calls them - no DOM scraping needed.
// Run with `node scripts/check-attendance-payroll-home-ui.js`.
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

let PORT; // assigned from the OS-chosen ephemeral port once the server starts (see main()) - a hardcoded fixed port caused real EADDRINUSE flakes from Windows TCP TIME_WAIT on port reuse
const SD = '2026-12-07'; // a real Monday -> HO1 shift (09:00-18:30) for ME='ALC1042', per the demo's own seed roster
const ts = (hm) => SD + 'T' + hm + ':00+05:30';

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    // Minimal DOM stub for the engine's own top-level (not function-wrapped)
    // init code, which wires a demo-only "switch user" click handler onto
    // these two elements - unrelated to todayState()/tInfo(), but required
    // so loading the file doesn't throw before those functions are ever called.
    res.end('<!doctype html><html><body><div id="uav" class="chipu"><span class="nm"></span></div><script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Loads a fresh page with Date frozen at fakeIso (so TODAY/"now" are
// deterministic), seeds PUNCHES for the day, and returns todayState()'s and
// tInfo()'s own real, unmodified computed fields - the exact data the real
// Home screen (mDash()) renders from.
// NOTE: this harness deliberately does NOT replicate the real app shell
// (nav/title/view containers etc.) that the engine's own top-level render()
// call writes into at load - that call throws here (elements it expects
// don't exist in this minimal page), same as it would in any harness that
// isn't the real index.html. This is harmless and unrelated to what this
// suite actually exercises: todayState()/tInfo() are called directly,
// independently, AFTER page load, and neither depends on render() having
// succeeded - so this suite does not assert "zero page errors" the way
// check-attendance-payroll-face-detection-ui.js does for its own, fully
// self-contained target function.
async function readHomeState(browser, fakeIso, punches) {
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
  const result = await page.evaluate((punches) => {
    PUNCHES = punches.map((p) => ({ id: p.id, emp: ME, type: p.type, date: p.ts.slice(0, 10), sd: p.sd, ts: p.ts, face: true }));
    const t = todayState();
    const ti = tInfo(t);
    return {
      next: t.next, open: t.open, worked: t.worked, outM: t.outM, inM: t.inM,
      outLbl: ti.outLbl, early: ti.early, shiftS: ti.sh.s, shiftE: ti.sh.e
    };
  }, punches);
  await page.close();
  return result;
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('Punch button sequence (point 1) - always "OUT" after the first IN, never back to "IN"');
    console.log('='.repeat(70));
    const none = await readHomeState(browser, ts('09:00'), []);
    check('no punches yet today -> next is IN', none.next === 'IN');
    const afterIn = await readHomeState(browser, ts('09:05'), [{ id: 1, type: 'IN', sd: SD, ts: ts('09:00') }]);
    check('after the first IN -> next is OUT (not IN)', afterIn.next === 'OUT');
    const afterOut = await readHomeState(browser, ts('18:35'), [{ id: 1, type: 'IN', sd: SD, ts: ts('09:00') }, { id: 2, type: 'OUT', sd: SD, ts: ts('18:30') }]);
    check('after IN+OUT -> next is STILL OUT, never reverts to IN (point 1)', afterOut.next === 'OUT');
    const afterSecondOut = await readHomeState(browser, ts('19:00'), [{ id: 1, type: 'IN', sd: SD, ts: ts('09:00') }, { id: 2, type: 'OUT', sd: SD, ts: ts('18:30') }, { id: 3, type: 'OUT', sd: SD, ts: ts('18:45') }]);
    check('after a 2nd OUT the same day -> next is STILL OUT (unlimited OUT, never back to IN)', afterSecondOut.next === 'OUT');

    console.log('='.repeat(70));
    console.log('Early-OUT hint (point 2, new) - OUT before shift end shows LAST OUT + hint-early; clears once the real last OUT is at/after shift end');
    console.log('='.repeat(70));
    check('a shift with no OUT yet shows the default CHECK-OUT label, no hint', none.outLbl === 'CHECK-OUT' && !none.early);
    check('shift confirmed as HO1 09:00-18:30 (this suite\'s own assumption about the demo\'s seed roster)', none.shiftS === '09:00' && none.shiftE === '18:30');

    const earlyMistake = await readHomeState(browser, ts('11:05'), [{ id: 1, type: 'IN', sd: SD, ts: ts('10:00') }, { id: 2, type: 'OUT', sd: SD, ts: ts('11:00') }]);
    check('OUT at 11:00 (shift ends 18:30, now 11:05, well within +4h) -> label is LAST CHECK-OUT', earlyMistake.outLbl === 'LAST CHECK-OUT');
    check('... and the hint-early text is shown, naming the real shift end time (12-hour format)', /shift ends 6:30 PM/.test(earlyMistake.early || ''));
    check('WORKED reflects only the recorded (early, mistaken) OUT so far: 10:00->11:00 = 1h00m', Math.abs(earlyMistake.worked - 1) < 0.01);

    const afterFarWindow = await readHomeState(browser, ts('23:00'), [{ id: 1, type: 'IN', sd: SD, ts: ts('10:00') }, { id: 2, type: 'OUT', sd: SD, ts: ts('11:00') }]);
    check('the SAME early OUT, but "now" has moved past shift-end+4h (18:30+4h=22:30) -> hint clears, label reverts to CHECK-OUT (a stale hint is never shown forever)', afterFarWindow.outLbl === 'CHECK-OUT' && !afterFarWindow.early);

    const realOutAtEnd = await readHomeState(browser, ts('18:35'), [{ id: 1, type: 'IN', sd: SD, ts: ts('10:00') }, { id: 2, type: 'OUT', sd: SD, ts: ts('11:00') }, { id: 3, type: 'OUT', sd: SD, ts: ts('18:30') }]);
    check('a real final OUT AT shift end (18:30) -> label back to CHECK-OUT, hint gone (point 2\'s own worked example)', realOutAtEnd.outLbl === 'CHECK-OUT' && !realOutAtEnd.early);
    check('WORKED now reflects the real span 10:00->18:30 = 8h30m', Math.abs(realOutAtEnd.worked - 8.5) < 0.01);

    const SUN = '2026-12-06'; // the Sunday immediately before SD -> weekly off (HO3)
    const offDayCheck = await readHomeState(browser, SUN + 'T11:00:00+05:30', [{ id: 1, type: 'IN', sd: SUN, ts: SUN + 'T10:00:00+05:30' }, { id: 2, type: 'OUT', sd: SUN, ts: SUN + 'T10:30:00+05:30' }]);
    check('no early hint on an off day (2026-12-06, a Sunday -> weekly off)', !offDayCheck.early);

    console.log('='.repeat(70));
    console.log('Dashboard WORKED is the RAW first-IN->last-OUT span, never clipped to shift start (point 3 - verify against the engine\'s own clipped work, which stays separate in check-attendance-payroll-phase4.js)');
    console.log('='.repeat(70));
    const beforeShift = await readHomeState(browser, ts('19:35'), [{ id: 1, type: 'IN', sd: SD, ts: ts('08:30') }, { id: 2, type: 'OUT', sd: SD, ts: ts('19:30') }]);
    check('IN 08:30 (30 min before the 09:00 shift start) -> dashboard WORKED is the raw 08:30->19:30 = 11h00m (never clipped to 09:00)', Math.abs(beforeShift.worked - 11) < 0.01);
    check('an OUT after shift end (19:30 > 18:30) never shows the early hint', beforeShift.outLbl === 'CHECK-OUT' && !beforeShift.early);
  } finally {
    await browser.close();
    server.close();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
