// Attendance & Payroll (WI) - PURO SECTION SWEEP (direct instruction, 2026-12).
// Headless UI regression check: opens every Attendance & Payroll view (the
// hub + all 17 HUB_TILES sections) via the REAL client router
// (window.setView - the exact function a real tile click invokes) and
// clicks every button/link/select inside that view's own section,
// asserting (a) no new JS console/page error is introduced by any click,
// and (b) reporting (not failing on) any click that produced no visible
// effect at all (no DOM change, no network request, no dialog) as a
// "dead button candidate" for manual follow-up - this is what originally
// caught the Office Locations dead-button bug's sibling cases, if any.
//
// This is a UI_CHECKS-style suite (needs a real headless Chromium via
// Playwright) - run manually via `node scripts/check-attendance-payroll-section-sweep.js`,
// wired into run-pre-push-checks.js's UI_CHECKS pool like every other
// headless check in this repo.
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const VIEWS = [
  'apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apHods', 'apShifts',
  'apLeaveAssign', 'apLocations', 'apHolidays', 'apFaces', 'apPolicy',
  'apSalary', 'apPayroll', 'apReports', 'apOrg', 'apAudit', 'apSectionAccess'
];

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/workforce.html' || urlPath === '/') {
      fs.readFile(WORKFORCE_HTML, (err, data) => { if (err) { res.writeHead(500); res.end('err'); return; } res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(data); });
      return;
    }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const ALL_VIEWS_ALLOWED = ['apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apHods', 'apShifts', 'apLeaveAssign', 'apLocations', 'apHolidays', 'apFaces', 'apPolicy', 'apSalary', 'apPayroll', 'apReports', 'apOrg', 'apAudit', 'apSectionAccess'];

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  // Never let a geolocation/camera prompt hang the sweep.
  await page.addInitScript(() => {
    try {
      window.navigator.geolocation = {
        getCurrentPosition: (ok, err) => { if (err) err({ code: 1, message: 'denied (test stub)' }); },
        watchPosition: () => 0,
        clearWatch: () => {}
      };
    } catch (e) {}
    try {
      if (window.navigator.mediaDevices) {
        window.navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('no camera (test stub)'));
      }
    } catch (e) {}
  });

  const allErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') allErrors.push({ kind: 'console', text: msg.text() }); });
  page.on('pageerror', (err) => allErrors.push({ kind: 'pageerror', text: err.message }));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  let requestCount = 0;
  page.on('request', () => { requestCount++; });
  page.on('filechooser', (fc) => { fc.setFiles([]).catch(() => {}); });

  await page.route('**/api/**', (route) => {
    const method = route.request().method();
    if (method !== 'GET') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); return; }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [], count: 0, unreadCount: 0, credits: [], avail: 0, lapsed: 0, pendApproval: 0 }) });
  });
  await page.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
  });
  // "Download template" assigns window.location.href directly (same as the
  // real app) - the real route sets Content-Disposition: attachment so the
  // browser downloads instead of navigating away; mock the same header so
  // the sweep's main page is never replaced by this click.
  await page.route('**/api/attendance/salary/template', (route) => {
    route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'Content-Disposition': 'attachment; filename="salary-master-template.xlsx"' }, body: 'fake-template-bytes' });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);

  // 0. Non-owner HR user check (direct instruction, 2026-12) - the drawer
  // rename (attendancePayroll -> apConsole data-view) must not have broken
  // access for a real non-owner HR user who has A&P access granted (e.g.
  // an "Approvals only" tier), not just the Owner. applyDrawerVisibility()
  // in public/js/attendance-payroll.js gates #apDrawerItem purely on
  // whether GET /api/attendance/my-access returned ANY access at all
  // (`!apAccess`), never on isOwner - confirmed by reading that function -
  // so a non-owner response with a non-empty allowedViews list must behave
  // identically to the Owner case used by the rest of this sweep. Runs in
  // its own browser context so it can't be polluted by the Owner-mocked
  // routes used everywhere else in this file.
  const nonOwnerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const nonOwnerPage = await nonOwnerCtx.newPage();
  await nonOwnerPage.route('**/api/**', (route) => {
    const method = route.request().method();
    if (method !== 'GET') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); return; }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [], count: 0, unreadCount: 0, credits: [], avail: 0, lapsed: 0, pendApproval: 0 }) });
  });
  await nonOwnerPage.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: false, active: true, permission: 'Approvals only', allowedViews: ['apLeave', 'apWfh'] }) });
  });
  await nonOwnerPage.route('**/api/attendance/console-preview*', (route) => {
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>console-preview stub</body></html>' });
  });
  await nonOwnerPage.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await nonOwnerPage.waitForTimeout(500);
  const nonOwnerDrawerItemVisible = await nonOwnerPage.$eval('#apDrawerItem', (el) => !el.hidden).catch(() => false);
  await nonOwnerPage.click('#menuBtn');
  await nonOwnerPage.waitForTimeout(100);
  await nonOwnerPage.click('#apDrawerItem');
  await nonOwnerPage.waitForTimeout(300);
  const nonOwnerStaysOnWorkforceHtml = nonOwnerPage.url().includes('/workforce.html');
  const nonOwnerApConsoleViewVisible = await nonOwnerPage.$eval('#apConsoleView', (el) => !el.hidden).catch(() => false);
  const nonOwnerIframeSrcIsConsole = await nonOwnerPage.$eval('#apConsoleFrame', (el) => (el.getAttribute('src') || '').includes('/api/attendance/console-preview')).catch(() => false);
  const nonOwnerDrawerOpensApConsole = nonOwnerDrawerItemVisible && nonOwnerStaysOnWorkforceHtml && nonOwnerApConsoleViewVisible && nonOwnerIframeSrcIsConsole;
  console.log('Non-owner HR user (A&P access, not Owner) sees the drawer item and it opens the real apConsole view:', nonOwnerDrawerOpensApConsole);
  await nonOwnerCtx.close();

  // 1. Confirm the drawer item opens the real demo-copy console as a real
  // WI view (WI-native embed, 2026-12 live-bug fix - public/workforce.js's
  // apConsole view, superseding the earlier C21 full-page-redirect fix
  // this diagnostic originally covered) - NOT a page navigation away from
  // workforce.html, and NOT the old hand-built hub either; that hub's own
  // markup stays in workforce.html (not deleted) but is no longer
  // reachable from the drawer, by design. Dedicated, fuller coverage of
  // this view (iframe mount/teardown, back button, postMessage bridge)
  // lives in check-attendance-payroll-ap-wi-embed-ui.js - this is just a
  // quick sanity check that the drawer item itself still points there.
  await page.route('**/api/attendance/console-preview*', (route) => {
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>console-preview stub</body></html>' });
  });
  await page.click('#menuBtn');
  await page.waitForTimeout(100);
  await page.click('#apDrawerItem');
  await page.waitForTimeout(300);
  const drawerStaysOnWorkforceHtml = page.url().includes('/workforce.html');
  const apConsoleViewVisible = await page.$eval('#apConsoleView', (el) => !el.hidden).catch(() => false);
  const iframeSrcIsConsole = await page.$eval('#apConsoleFrame', (el) => (el.getAttribute('src') || '').includes('/api/attendance/console-preview')).catch(() => false);
  const drawerOpensApConsole = drawerStaysOnWorkforceHtml && apConsoleViewVisible && iframeSrcIsConsole;
  console.log('Drawer item opens the real WI apConsole view in-page (no navigation away):', drawerOpensApConsole);

  // Back to a fresh workforce.html load - the REST of this sweep exercises
  // the hand-built console's own internal tile navigation directly via
  // window.setView(), independent of the drawer (still present, still
  // worth keeping non-broken even though it's no longer the live path).
  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await page.evaluate(() => window.setView && window.setView('attendancePayroll', { resetHistory: true }));
  await page.waitForTimeout(300);
  const hubVisible = await page.$eval('#attendancePayrollView', (el) => !el.hidden).catch(() => false);
  console.log('Hub view still reachable via direct window.setView (unchanged mechanism):', hubVisible);

  // 2. Confirm every hub tile is clickable and actually switches the view
  //    (this is the exact mechanism the original dead-tile bug would break).
  const tileResults = [];
  for (const view of VIEWS) {
    const ok = await page.evaluate((v) => { if (window.setView) { window.setView('attendancePayroll', { resetHistory: true }); return true; } return false; }, view);
    await page.waitForTimeout(50);
    const tileSel = '[data-ap-view="' + view + '"]';
    const tileExists = await page.$(tileSel);
    let tileClickOpenedView = false;
    if (tileExists) {
      await page.click(tileSel).catch(() => {});
      await page.waitForTimeout(150);
      tileClickOpenedView = await page.$eval('#' + view + 'View', (el) => !el.hidden).catch(() => false);
    }
    tileResults.push({ view, tileExists: Boolean(tileExists), tileClickOpenedView });
  }
  const brokenTiles = tileResults.filter((t) => !t.tileExists || !t.tileClickOpenedView);
  console.log('Tile navigation check - broken tiles:', brokenTiles.length ? JSON.stringify(brokenTiles) : 'none');

  // 3. For each view, open it directly (window.setView - same function a
  //    real tile click calls) and click every button/link/select inside
  //    its own section, watching for new errors and for "nothing happened".
  const deadCandidates = [];
  const errorCausingClicks = [];
  const offScreenSheets = [];
  for (const view of VIEWS) {
    await page.evaluate((v) => { if (window.setView) window.setView(v, { resetHistory: true }); }, view);
    await page.waitForTimeout(200);
    const sectionSel = '#' + view + 'View';
    const sectionExists = await page.$(sectionSel);
    if (!sectionExists) { console.log('MISSING SECTION for view:', view); continue; }

    const handles = await page.$$(sectionSel + ' button:not([disabled]), ' + sectionSel + ' a[href], ' + sectionSel + ' select');
    for (let i = 0; i < handles.length; i++) {
      // Re-query each time: a prior click may have re-rendered the list
      // (innerHTML replaced), invalidating earlier element handles.
      const fresh = await page.$$(sectionSel + ' button:not([disabled]), ' + sectionSel + ' a[href], ' + sectionSel + ' select');
      const el = fresh[i];
      if (!el) continue;
      const label = await el.evaluate((e) => (e.tagName + ':' + (e.id || '') + ':' + (e.textContent || '').trim().slice(0, 30) + ':' + (e.getAttribute('data-ap-edit-location') != null ? 'edit' : '') + (e.getAttribute('data-ap-delete-location') != null ? 'delete' : ''))).catch(() => 'unknown');
      const visible = await el.isVisible().catch(() => false);
      if (!visible) continue;

      const errBefore = allErrors.length;
      const reqBefore = requestCount;
      const htmlBefore = await page.evaluate((sel) => document.querySelector(sel).innerHTML.length, sectionSel).catch(() => -1);
      const hiddenBefore = await page.evaluate((sel) => { const s = document.querySelector(sel); return s ? s.hidden : null; }, sectionSel).catch(() => null);

      try {
        await el.click({ timeout: 2000 });
      } catch (e) {
        continue; // detached/obscured - not a click-wiring bug, skip
      }
      await page.waitForTimeout(200);

      const errAfter = allErrors.length;
      const reqAfter = requestCount;
      const htmlAfter = await page.evaluate((sel) => { const s = document.querySelector(sel); return s ? s.innerHTML.length : -1; }, sectionSel).catch(() => -1);
      const hiddenAfter = await page.evaluate((sel) => { const s = document.querySelector(sel); return s ? s.hidden : null; }, sectionSel).catch(() => null);

      if (errAfter > errBefore) {
        errorCausingClicks.push({ view, label, newErrors: allErrors.slice(errBefore, errAfter) });
      }

      // Off-screen-sheet regression guard (the real Office Locations/
      // Holidays/Shift Rules/Policy bug: a click un-hides a .wf-rem-sheet
      // via [hidden]=false, which the DOM-diff checks above already count
      // as "something happened" (the hidden attribute's own serialization
      // changes htmlAfter), but the sheet never actually gets the CSS
      // `.open` class that slides it on-screen - a real user sees nothing
      // change at all. Checking "did anything happen" is not enough; this
      // also checks "is it actually visible", for every sheet this click
      // left un-hidden.
      const openSheets = await page.$$eval('.wf-rem-sheet:not([hidden])', (els, vh) =>
        els.map((el) => ({ id: el.id, top: el.getBoundingClientRect().top, hasOpenClass: el.classList.contains('open'), offScreen: el.getBoundingClientRect().top >= vh }))
      , 900).catch(() => []);
      openSheets.filter((s) => s.offScreen).forEach((s) => {
        offScreenSheets.push({ view, label, sheetId: s.id, top: s.top, hasOpenClass: s.hasOpenClass });
      });
      const somethingHappened = (reqAfter > reqBefore) || (htmlAfter !== htmlBefore) || (hiddenAfter !== hiddenBefore);
      if (!somethingHappened && errAfter === errBefore) {
        deadCandidates.push({ view, label });
      }

      // A click that navigated away from this view (e.g. "Back to
      // Attendance & Payroll") means there is nothing left to test here -
      // return to this same view before trying the next button.
      if (hiddenAfter) {
        await page.evaluate((v) => { if (window.setView) window.setView(v, { resetHistory: true }); }, view);
        await page.waitForTimeout(150);
      }
      // Close any sheet/modal this click may have opened, so the next
      // click in this view starts from a clean state.
      await page.keyboard.press('Escape').catch(() => {});
    }
  }

  console.log('='.repeat(70));
  console.log('SWEEP RESULT');
  console.log('='.repeat(70));
  console.log('Total errors seen across whole sweep:', allErrors.length);
  if (errorCausingClicks.length) {
    console.log('Clicks that introduced a NEW JS error:');
    errorCausingClicks.forEach((c) => console.log('  [' + c.view + ']', c.label, '->', JSON.stringify(c.newErrors)));
  } else {
    console.log('No click introduced a new JS error.');
  }
  console.log('Dead-button candidates (no DOM change, no network request, no error):', deadCandidates.length);
  deadCandidates.forEach((c) => console.log('  [' + c.view + ']', c.label));
  console.log('Off-screen sheets (un-hidden but rendered below the viewport - looks like a dead click):', offScreenSheets.length);
  offScreenSheets.forEach((s) => console.log('  [' + s.view + ']', s.label, '->', s.sheetId, 'top=' + s.top, 'has .open class:', s.hasOpenClass));

  await browser.close();
  server.close();

  const failed = errorCausingClicks.length > 0 || brokenTiles.length > 0 || !hubVisible || offScreenSheets.length > 0 || !drawerOpensApConsole || !nonOwnerDrawerOpensApConsole;
  if (failed) {
    console.log('FAIL: sweep found a JS error, a broken tile, an unreachable hub, an off-screen sheet, the drawer not navigating to the real console, or a non-owner HR user losing drawer access.');
    process.exitCode = 1;
  } else {
    console.log('PASS: no click in any Attendance & Payroll view threw a JS error, every tile opened its view.');
  }
}

main().catch((e) => { console.error('SWEEP CRASHED', e); process.exit(1); });
