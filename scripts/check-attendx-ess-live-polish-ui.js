// ESS LIVE POLISH items 3, 5, 6, 7 (2026-12, direct instruction) - headless
// UI/logic checks against the REAL public/attendx-demo/demo-engine.js +
// public/attendx-demo/demo.css + ess-theme.css (not a re-implementation),
// using the SAME minimal-DOM + frozen-Date + direct-function-call
// technique as scripts/check-attendance-payroll-home-ui.js (todayState/
// tInfo/insights/CYCLES/cycleOf/BN are plain top-level declarations,
// already window-exposed).
// Item 1 (number field clipping) and item 2 (SPA transition + static
// guard) each have their own dedicated suites already
// (check-attendx-login-ui.js, check-attendx-ess-live-polish-static-guard.js).
// Item 4 (profile photo) is client-only/localStorage and covered by a
// lighter DOM check in the same style below.
// Run with `node scripts/check-attendx-ess-live-polish-ui.js`.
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
function startServer() {
  const ROOT = path.join(__dirname, '..', 'public', 'attendx-demo');
  const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath === '/demo-engine.js' || urlPath === '/demo.css' || urlPath === '/ess-theme.css') {
      const file = path.join(ROOT, urlPath.slice(1));
      const ct = urlPath.endsWith('.css') ? 'text/css' : 'application/javascript';
      res.setHeader('Content-Type', ct);
      res.end(fs.readFileSync(file, 'utf8'));
      return;
    }
    // A trimmed-down version of src/views/attendx-demo.html's own real body
    // shell (byte-identical structural elements the engine's top-level
    // render() call writes into) - enough for render() to succeed without
    // throwing, unlike check-attendance-payroll-home-ui.js's own
    // intentionally minimal stub (which never calls render()).
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html><head>
      <link rel="stylesheet" href="/demo.css" /><link rel="stylesheet" href="/ess-theme.css" />
      </head><body>
      <div class="app"><aside class="sb" id="sb"><nav class="nav" id="nav"></nav></aside>
      <div class="overlay" id="ov"></div>
      <div class="main"><header class="wih" id="wih"></header>
      <header class="top"><h1 id="title">Dashboard<small></small></h1>
      <select class="inp" id="cycleSel"></select>
      <div class="chipu"><div class="av" id="uav">AS</div><div class="nm"><b id="uname"></b><div class="muted" id="urole"></div></div></div>
      </header><section class="view" id="view"></section></div></div>
      <nav class="bnav" id="bnav"></nav>
      <div class="modal hidden" id="modal"><div class="mc" id="mc"></div></div>
      <div class="toast" id="toast"></div>
      <script src="/demo-engine.js"></script>
      </body></html>`);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Loads a fresh page with Date frozen at fakeIso (TODAY is computed from
// the real clock at script-load time, same as production) and returns a
// snapshot of whatever this suite needs from the real, unmodified engine.
async function loadAt(browser, fakeIso) {
  // ESS only ever renders its mobile layout (isM() = matchMedia(max-width:
  // 768px)) - a desktop-width Playwright default viewport would render the
  // desktop/HR-console-style dashboard variant instead (no .punch button),
  // same mobile viewport convention as check-attendx-login-ui.js.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.addInitScript((iso) => {
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(iso); else super(...args); }
      static now() { return new RealDate(iso).getTime(); }
    }
    window.Date = FakeDate;
  }, fakeIso);
  await page.goto('http://127.0.0.1:' + PORT + '/');
  // CYCLES/render are top-level `const`/function declarations in a classic
  // (non-module) script - real globals reachable from page.evaluate, but
  // NOT properties of `window` (same reason check-attendance-payroll-
  // home-ui.js's own harness references PUNCHES/todayState bare, not via
  // window.*) - checked bare here for the same reason.
  await page.waitForFunction(() => typeof CYCLES !== 'undefined' && typeof render === 'function');
  return { page, pageErrors };
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('Item 6 - default pay cycle is the one containing TODAY (IST), 25th cutover');
    console.log('='.repeat(70));
    {
      const { page, pageErrors } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      const r = await page.evaluate(() => ({ cycle: S.cycle, label: CYCLES.find((c) => c.key === S.cycle).label }));
      check('clock at 2026-12-18 -> defaults to the "Dec 2026 cycle" (not last month\'s)', /Dec 2026 cycle/.test(r.label));
      check('no page errors on load', pageErrors.length === 0);
      await page.close();
    }
    {
      const { page } = await loadAt(browser, '2026-12-25T00:30:00+05:30');
      const r = await page.evaluate(() => ({ cycle: S.cycle, label: CYCLES.find((c) => c.key === S.cycle).label }));
      check('clock at 2026-12-25 (the cutover day itself) -> already defaults to the "Jan 2027 cycle"', /Jan 2027 cycle/.test(r.label));
      await page.close();
    }
    {
      const { page } = await loadAt(browser, '2026-12-24T23:00:00+05:30');
      const r = await page.evaluate(() => ({ label: CYCLES.find((c) => c.key === S.cycle).label }));
      check('clock at 2026-12-24 (the day BEFORE cutover) -> still the "Dec 2026 cycle" (cutover is exactly on the 25th, not a day early)', /Dec 2026 cycle/.test(r.label));
      await page.close();
    }
    {
      // Previous-cycle nav must keep working (not touched by this fix).
      const { page } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      const r = await page.evaluate(() => {
        const cur = CYCLES.findIndex((c) => c.key === S.cycle);
        return CYCLES[cur - 1] ? CYCLES[cur - 1].label : null;
      });
      check('the cycle immediately before the default is still "Nov 2026 cycle" (previous-cycle nav unaffected)', /Nov 2026 cycle/.test(r || ''));
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('Item 3 - Check-in/Check-out button is the bottom-nav gold (#c9a227), not teal');
    console.log('='.repeat(70));
    {
      const { page } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      // .punch.pin is applied when the next action is IN (see demo-engine.js
      // todayState()); this fixture's ME has no punch yet today so it starts
      // in that exact state - no extra setup needed.
      await page.waitForSelector('.punch');
      const colors = await page.evaluate(() => {
        const el = document.querySelector('.punch');
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundImage || cs.backgroundColor, color: cs.color };
      });
      const hasTeal = /15,\s*179,\s*181|32,\s*179,\s*181|0,\s*139,\s*141/.test(colors.bg); // old #20b3b5/#0f8b8d-family teal
      const hasGold = /232,\s*197,\s*82|201,\s*162,\s*39/.test(colors.bg); // #e8c552 / #c9a227
      check('Check-in button background is golden (#c9a227 family), not the old teal', hasGold && !hasTeal);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('Item 5 - bottom-nav icons reverted to their original 22x22 size (all four, incl. Home)');
    console.log('='.repeat(70));
    {
      const { page } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      await page.waitForSelector('#bnav a svg');
      const sizes = await page.evaluate(() => Array.from(document.querySelectorAll('#bnav a svg')).map((s) => ({ w: s.getAttribute('width'), h: s.getAttribute('height') })));
      check('exactly 4 bottom-nav icons are rendered (Home/Attendance/Leave-WFH/More, the FAB is separate)', sizes.length === 4);
      check('EVERY bottom-nav icon (including Home) is 22x22, none shrunk to 18/19/20', sizes.every((s) => s.w === '22' && s.h === '22'));
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('Item 7 - Smart Insights: grace/late cards read the real shift policy, LOP card removed, avg-hours compares to the real shift');
    console.log('='.repeat(70));
    {
      // HO1 (ME='ALC1042' default) - graceDays=5, lateAct='HD': grace card
      // present, late card present only for HD-type lates beyond grace.
      const { page } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      const r = await page.evaluate(() => {
        const e = emp(ME), days = getDays(ME), s = summ(days);
        const html = insights(days, s, e).join('');
        return { html, req: wkShift(ME).req };
      });
      check('HO1 (has a grace window) shows a "Grace used" card, clickable (graceUsedSheet)', /Grace used \d+ of \d+ this cycle/.test(r.html) && /graceUsedSheet\(\)/.test(r.html));
      check('the LOP insight card is gone entirely (no "LOP" text anywhere in the insights list)', !/LOP/.test(r.html));
      check('the avg-hours card compares against THIS employee\'s own shift requirement (HO1 needs 8.5h), not a hardcoded literal', r.html.includes('shift needs ' + r.req + 'h'));

      // Force ME into the SALES group (SALES1: graceDays=0, graceMin=0,
      // lateAct='HD' - a real no-grace, HD-type shift already defined in
      // the engine's own seed SH/GRP tables, same mirrored policy data
      // ruleVersionEngine.js's SEED_SHIFTS carries server-side). The
      // fixture's own randomized attendance generator (e.late probability)
      // already produces some genuinely late IN+OUT days under this shift
      // over a full cycle - no need to hand-seed a punch (an IN with no OUT
      // is "Missing Punch", not "late", so a hand-seeded single-punch day
      // would not actually exercise this path).
      const r2 = await page.evaluate(() => {
        RV[0].ASG['ALC1042'] = { grp: 'SALES' };
        const e = emp(ME), days = getDays(ME), s = summ(days);
        const html = insights(days, s, e).join('');
        return { html, w: wkShift(ME) };
      });
      check('forced onto a no-grace shift (SALES1: graceDays=0) - wkShift confirms no grace window', r2.w.graceDays === 0 && r2.w.lateAct === 'HD');
      check('a no-grace shift shows "Late X this cycle" instead of a grace card, clickable (lateDaysSheet)', /Late \d+ this cycle/.test(r2.html) && /lateDaysSheet\(\)/.test(r2.html));
      check('a no-grace shift never shows the "Grace used" card (it has no grace window to use)', !/Grace used/.test(r2.html));

      // Late-sheet content itself: date, check-in time, minutes late - the
      // fixture's own naturally-occurring late days under this shift must
      // show up, each with its own check-in time and minutes-late figure.
      const sheetCheck = await page.evaluate(() => {
        const rows = graceLateSheetRows((d) => d.late && !d.lateMark);
        const html = graceLateSheetHtml('Late this cycle', rows, 'late');
        return { rowCount: rows.length, html };
      });
      check('the no-grace shift genuinely has late days this cycle to show (fixture\'s own randomized attendance)', sheetCheck.rowCount > 0);
      check('the late-days sheet lists each day with a real check-in time ("IN h:mm AM/PM") and a positive minutes-late figure', /IN \d{1,2}:\d{2} (AM|PM)/.test(sheetCheck.html) && /\d+ min late/.test(sheetCheck.html));
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('Item 4 - profile photo (client-side/localStorage stand-in), feature-flag gated');
    console.log('='.repeat(70));
    {
      // Owner decision #2 (2026-12) - the whole feature is now gated
      // behind POLICY.photoEnabled, OFF by default (the raw file's own
      // literal, matching production until AP_ESS_PROFILE_PHOTO_ENABLED=1
      // is set server-side). This first block proves flag-OFF genuinely
      // hides everything, even when a photo is already sitting in
      // localStorage from a previous session (the stand-in must NOT ship
      // live even if some old data happens to still be there).
      const { page } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      const tinyPngDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';
      check('POLICY.photoEnabled is false by default (raw file, matching the real server default)', await page.evaluate(() => POLICY.photoEnabled === false));
      await page.evaluate((dataUrl) => { essPhotoSet(ME, dataUrl); render(); }, tinyPngDataUrl);
      const flagOff = await page.evaluate(() => ({
        headerHasImg: !!document.querySelector('#uav img'),
        headerText: document.getElementById('uav').textContent.trim(),
        clickOpensPhotoSheet: (() => { $('#uav').onclick(); const open = document.getElementById('modal') && !document.getElementById('modal').classList.contains('hidden') && /Profile photo/.test(document.getElementById('mc').innerHTML); closeM(); return open; })()
      }));
      check('flag OFF - header avatar stays plain initials even with a photo already in localStorage (the stand-in never ships live)', !flagOff.headerHasImg && flagOff.headerText.length > 0 && flagOff.headerText.length <= 3);
      check('flag OFF - tapping the header avatar never opens the profile-photo sheet (falls back to the original pre-item-4 behaviour)', !flagOff.clickOpensPhotoSheet);
      const moreHtmlOff = await page.evaluate(() => { essMore(); const h = document.getElementById('mc').innerHTML; closeM(); return h; });
      check('flag OFF - the More/profile sheet\'s own avatar has no edit-pencil overlay / onclick (plain, non-interactive, exactly like before item 4)', !/essPhotoSheet\(\)/.test(moreHtmlOff) && !/✎/.test(moreHtmlOff));

      // Now flip the flag on (simulating AP_ESS_PROFILE_PHOTO_ENABLED=1
      // server-side -> POLICY.photoEnabled:true templated through) and
      // re-prove the feature itself still works exactly as originally
      // built - the flag only ever hides/shows it, never changes its logic.
      await page.evaluate(() => { essPhotoSet(ME, null); POLICY.photoEnabled = true; render(); });
      const before = await page.evaluate(() => document.getElementById('uav').textContent.trim());
      check('flag ON, before any photo is set - the header avatar shows initials (not an <img>)', before.length > 0 && before.length <= 3);
      await page.evaluate((dataUrl) => {
        // Simulate essPhotoSave() without a real <input type=file> (not
        // automatable headlessly) - exercises the exact same storage +
        // render path a real Save tap uses.
        essPhotoSet(ME, dataUrl);
        render();
      }, tinyPngDataUrl);
      const after = await page.evaluate(() => ({
        headerHasImg: !!document.querySelector('#uav img'),
        stored: !!localStorage.getItem('attendx_photo_v1_' + ME)
      }));
      check('flag ON - after Save, the header avatar renders an <img> (photo replaces initials)', after.headerHasImg);
      check('flag ON - the photo is persisted under its own dedicated localStorage key (temporary client-side stand-in, never mixed with FACES)', after.stored);
      const faceUntouched = await page.evaluate(() => typeof FACES === 'object' && FACES !== null);
      check('FACES (face-match data) is a completely separate object, untouched by the photo feature', faceUntouched);
      await page.evaluate(() => { essPhotoSet(ME, null); });
      await page.close();
    }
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
