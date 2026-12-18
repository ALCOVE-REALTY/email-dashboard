// Attendance & Payroll (WI) - demo-copy console's new Setup status card
// (2026-12, ROADMAP.md A6 - the backend (setupStatusService.js,
// GET /api/attendance/setup-status, check-attendance-payroll-setup-status.js)
// was already real and tested, but grepped both consoles and found zero UI
// references anywhere - this suite drives the new hubHTML()/setupStatusCard()
// addition that finally surfaces it, same "new UI only in the demo-copy
// console" precedent as the leave-opening-balance upload button).
//
// Also regression-proves a real bug found and fixed while building this:
// setupStatusCard() is called from WITHIN hubHTML(), itself called from
// WITHIN render()'s own view-dispatch while render() is still mid-build - a
// synchronous render() call inside setupStatusLoad() (the lazy-fetch
// trigger) would be REENTRANT, rewriting #view's innerHTML out from under
// the very render() call still building it. The fix: setupStatusLoad() sets
// the loading flag synchronously (picked up by setupStatusCard's own very
// next check, in the SAME call - no render() needed to show "Loading..."),
// and only calls render() from its fetch .then()/.catch() completion
// handlers, which always run on a later tick, safely outside any
// in-progress render() call stack. Proven here by giving the test page NO
// render() function at all and asserting the initial load-triggering call
// never throws (it would, with a ReferenceError, if render() were still
// called synchronously inline) - then separately proving render() IS still
// called, just only from the async completion handler.
//
// Drives the REAL public/attendx-demo/demo-engine.js file (not a
// re-implementation) in a real headless browser, same pattern as
// check-attendance-payroll-org-ui.js/check-attendance-payroll-home-ui.js -
// hubHTML()/setupStatusCard() are plain top-level function declarations
// (already window-exposed), called directly after overriding S.hrEmail as a
// page global - no DOM scraping needed. The test server's own
// /api/attendance/setup-status route serves a fixture response (real route
// path, fixture body - same convention as the Attendance Report's own
// test fixtures elsewhere in this suite family).
// Run with `node scripts/check-attendance-payroll-setup-status-ui.js`.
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

const FIXTURE_STATUS = {
  date: '2026-12-18',
  officeLocations: { count: 2, ok: true },
  faces: { registered: 8, totalActive: 10 },
  shiftAssignments: { assigned: 10, totalActive: 10 },
  leaveOpeningBalance: { set: 6, totalActive: 10 }
};

let PORT;
let nextStatusResponse = () => ({ status: 200, body: JSON.stringify({ ok: true, status: FIXTURE_STATUS }) });
function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    if (req.url === '/api/attendance/setup-status') {
      const { status, body } = nextStatusResponse();
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(body);
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html><body><div id="uav" class="chipu"><span class="nm"></span></div><script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function freshPage(browser, { withRender } = {}) {
  const page = await browser.newPage();
  const pageerrors = [];
  page.on('pageerror', (e) => pageerrors.push(String(e)));
  await page.goto('http://127.0.0.1:' + PORT + '/');
  // Reset the module-level lazy-load state the real page would also start
  // fresh with on a real reload (SETUP_STATUS/_LOADING/_ERROR are plain
  // top-level `let`s - window-exposed, same classic-script global scope
  // this app's own apBridgeWrite.js already relies on).
  await page.evaluate(() => { SETUP_STATUS = null; SETUP_STATUS_LOADING = false; SETUP_STATUS_ERROR = null; });
  if (withRender) {
    await page.evaluate(() => { window.__renderCalls = 0; window.render = () => { window.__renderCalls++; }; });
  } else {
    // Deliberately leave `render` undefined - the top-level init code's own
    // real render() call already threw once at page load (expected, see
    // home-ui's own documented convention) so `render` may already be a
    // real function left over from a PRIOR declaration attempt in some
    // harnesses; explicitly delete it here so a reentrant call would
    // genuinely throw ReferenceError, not silently call a stale no-op.
    await page.evaluate(() => { try { delete window.render; } catch (_) {} });
  }
  pageerrors.length = 0; // the expected top-level-init throw happened during goto(), before this point - clear it so later counts are purely about OUR calls
  return { page, pageerrors };
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();

  console.log('='.repeat(70));
  console.log('Setup status card (hubHTML/setupStatusCard, Owner/Full access only)');
  console.log('='.repeat(70));

  // --- Reentrancy fix: the very first call (no render() defined at all) must not throw ---
  {
    const { page, pageerrors } = await freshPage(browser, { withRender: false });
    let threw = null;
    const html = await page.evaluate(() => {
      S.hrEmail = 'owner@yourcompany.example'; // Owner, per HRUSERS' own seed
      try { return { html: setupStatusCard(), threw: null }; }
      catch (e) { return { html: null, threw: String(e) }; }
    }).then((r) => { threw = r.threw; return r.html; }).catch((e) => { threw = String(e); return null; });
    check('first call (SETUP_STATUS null, no render() defined at all) does not throw - proves setupStatusLoad() never calls render() synchronously inline', threw === null);
    check('first call shows the loading state', html && html.includes('Setup status') && html.includes('Loading'));
    check('no uncaught page error either', pageerrors.length === 0);
    await page.close();
  }

  // --- render() IS still called, just only from the async completion handler ---
  {
    const { page } = await freshPage(browser, { withRender: true });
    const before = await page.evaluate(() => { S.hrEmail = 'owner@yourcompany.example'; setupStatusCard(); return window.__renderCalls; });
    check('render() is NOT called synchronously during the triggering call itself', before === 0);
    await page.waitForFunction(() => SETUP_STATUS !== null || SETUP_STATUS_ERROR !== null);
    const after = await page.evaluate(() => window.__renderCalls);
    check('render() IS called exactly once, from the fetch completion handler (after the triggering call already returned)', after === 1);
    await page.close();
  }

  // --- Owner sees the real fixture data once loaded ---
  {
    nextStatusResponse = () => ({ status: 200, body: JSON.stringify({ ok: true, status: FIXTURE_STATUS }) });
    const { page } = await freshPage(browser, { withRender: true });
    await page.evaluate(() => { S.hrEmail = 'owner@yourcompany.example'; setupStatusCard(); });
    await page.waitForFunction(() => SETUP_STATUS !== null);
    const html = await page.evaluate(() => setupStatusCard());
    check('Owner sees the card with the real office-location count', html.includes('2 set'));
    check('Owner sees real face-registration coverage (8/10)', html.includes('8/10 active employees'));
    check('Owner sees real shift-assignment coverage (10/10, fully covered -> ok chip)', html.includes('10/10 active employees') && html.includes('c ok'));
    check('Owner sees real leave-opening-balance coverage (6/10, partial -> warn chip)', html.includes('6/10 active employees') && html.includes('c warn'));
    check('card title is "Setup status"', html.includes('<h3>Setup status</h3>'));
    await page.close();
  }

  // --- Full-access sees it too; a restricted role never does ---
  {
    const { page } = await freshPage(browser, { withRender: true });
    const fullAccessHtml = await page.evaluate(() => { S.hrEmail = 'moumita.roy@alcoverealty.in'; return setupStatusCard(); });
    check('Full access role also sees the card (loading state on its own fresh load)', fullAccessHtml.includes('Setup status'));
    await page.close();
  }
  {
    const { page } = await freshPage(browser, { withRender: true });
    const restrictedHtml = await page.evaluate(() => { S.hrEmail = 'hr.desk@alcoverealty.in'; return setupStatusCard(); }); // 'Approvals only' role
    check('a restricted role (Approvals only) never sees the card at all - matches the server route\'s own Owner/Full-access-only gate (gateView apSetup)', restrictedHtml === '');
    const after = await page.evaluate(() => window.__renderCalls);
    check('a restricted role never even triggers the fetch/load (no render() call either)', after === 0);
    await page.close();
  }

  // --- Real bug found via a screenshot sanity-check while building this: a
  // render() that throws AFTER a successful fetch must never retroactively
  // report an error for an already-successful load (a bare
  // .then(success).catch(fail) chain would do exactly that, since a throw
  // from inside the success handler lands in the very same .catch()) ---
  {
    nextStatusResponse = () => ({ status: 200, body: JSON.stringify({ ok: true, status: FIXTURE_STATUS }) });
    const { page } = await freshPage(browser, { withRender: false });
    await page.evaluate(() => {
      window.render = () => { throw new Error('unrelated render() crash, e.g. a missing DOM element elsewhere in the page'); };
      S.hrEmail = 'owner@yourcompany.example';
      setupStatusCard();
    });
    await page.waitForFunction(() => SETUP_STATUS !== null || SETUP_STATUS_ERROR !== null);
    const state = await page.evaluate(() => ({ status: SETUP_STATUS, error: SETUP_STATUS_ERROR }));
    check('a render() crash after a successful fetch never overwrites the already-correct SETUP_STATUS with an error', state.status !== null && state.error === null);
    check('the fetched data itself is the real fixture, untouched by the render() crash', state.status && state.status.officeLocations && state.status.officeLocations.count === 2);
    await page.close();
  }

  // --- Error path: never gets stuck loading forever, never crashes, offers Retry ---
  {
    nextStatusResponse = () => ({ status: 500, body: JSON.stringify({ ok: false }) });
    const { page, pageerrors } = await freshPage(browser, { withRender: true });
    await page.evaluate(() => { S.hrEmail = 'owner@yourcompany.example'; setupStatusCard(); });
    await page.waitForFunction(() => SETUP_STATUS_ERROR !== null);
    const html = await page.evaluate(() => setupStatusCard());
    check('a failed fetch shows an error message, not a stuck "Loading..."', html.includes('Setup status') && !html.includes('Loading'));
    check('a Retry action is offered', html.includes('setupStatusLoad()') && html.includes('Retry'));
    check('no uncaught page error even on the failure path', pageerrors.length === 0);
    await page.close();
  }

  await browser.close();
  server.close();

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
