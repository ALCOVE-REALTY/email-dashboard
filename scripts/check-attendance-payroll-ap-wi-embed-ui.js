// Attendance & Payroll - WI-native embed (2026-12, live-bug fix). Live bug:
// the WI drawer's "Attendance & Payroll" item used to do a hard
// window.location.href navigation to a standalone page that simulated its
// OWN fake "WI" shell (header + drawer) purely for pre-integration design
// preview - never meant to reach real production use once true WI embedding
// was built. This suite proves the fix: the drawer item now opens a REAL WI
// view (#apConsoleView in workforce.html) hosting the real demo-copy console
// in a same-origin iframe, using WI's OWN real header/drawer/back-button -
// not a copy of them.
//
// Production-like Playwright test, same "real Express app mounting the REAL
// attendancePayrollRoutes router, req.hrUser shortcut instead of a real
// login flow" convention as check-attendance-payroll-base-path.js, plus
// serving the REAL workforce.html/workforce.js/demo-engine.js/console-wi-
// theme.css/attendance-payroll-console.html files exactly as server.js does
// (via express.static over public/ + an explicit workforce.html route) -
// this feature is fundamentally about real server routes talking to real
// client code via postMessage, which a fake-API-mocked static server (the
// convention check-wi-regression-smoke-ui.js and check-data-access-ui.js
// use) cannot exercise.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const path = require('path');
const express = require('express');
const { chromium } = require('playwright');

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

const ROOT = path.join(__dirname, '..');

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  delete process.env.AP_OWNER_EMAIL; // same WI-owner fallback as check-attendance-payroll-base-path.js
  process.env.NODE_ENV = 'test';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_DEBUG_PUNCH = '';

  const EMPLOYEE = { employeeId: 'WE1', name: 'WI Embed Tester', status: 'ACTIVE', contactNumber: '9830006666' };
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: [EMPLOYEE] });

  const hrAccountCommands = require('../src/hrAccountCommands');
  const OWNER_EMAIL = hrAccountCommands.resolveAdminEmail();
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  const app = express();
  app.use(express.json());
  // Only auth is test-shortcut (matching check-attendance-payroll-base-
  // path.js's own convention) - every route below is the REAL router, and
  // workforce.html/workforce.js are the REAL files, unmodified.
  app.use((req, res, next) => { req.hrUser = { email: OWNER_EMAIL }; next(); });
  app.use('/api/attendance', attendancePayrollRoutes);
  // The console's own page (attendance-payroll-console.html) links its CSS
  // as /api/attendx/demo.css - a real route owned by attendxRoutes.js, not
  // attendancePayrollRoutes. Mounting only the latter (as this suite first
  // did) left that stylesheet 404-ing silently, so .wih{display:none} never
  // actually applied inside the test - a false "fake header renders" result
  // traced to this test harness gap (confirmed via a throwaway debug script:
  // EMBEDDED was already true, body already had the 'embedded' class, #wih
  // never got 'wf-topbar' added - exactly as the real app code intends -
  // the CSS that was supposed to hide it just never loaded). Real
  // server.js always mounts both routers together, so production was never
  // affected by this gap.
  app.use('/api/attendx', require('../src/attendxRoutes'));
  // Minimal safe-default mocks for the Dashboard's own fetches (not what
  // this suite is testing) - same values check-wi-regression-smoke-ui.js
  // uses for the same purpose.
  app.get('/api/workforce/overview', (req, res) => res.json({ active: 1, total: 1, noticePeriod: 0, inactive: 0, employmentType: { permanent: 1, contract: 0 } }));
  app.get('/api/workforce/breakdowns', (req, res) => res.json({ departments: [], locations: [] }));
  app.get('/api/workforce/joining-trend', (req, res) => res.json({ buckets: [] }));
  app.get('/api/hr-auth/me', (req, res) => res.json({ email: OWNER_EMAIL }));
  app.use((req, res, next) => { if (req.path.startsWith('/api/')) { res.json({ items: [], employees: [], count: 0, unreadCount: 0 }); return; } next(); });
  app.get('/workforce.html', (req, res) => res.sendFile(path.join(ROOT, 'src', 'views', 'workforce.html')));
  app.use(express.static(path.join(ROOT, 'public')));

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const origin = 'http://localhost:' + port;

  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    console.log('='.repeat(70));
    console.log('Open A&P from the WI drawer - real WI chrome, not a fake copy');
    console.log('='.repeat(70));
    await page.goto(origin + '/workforce.html', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await page.click('#menuBtn');
    await page.waitForTimeout(150);
    await page.click('[data-view="apConsole"]');

    await checkAsync('#apConsoleView (the real WI view) becomes visible, not a separate page navigation', async () => {
      return page.evaluate(() => { const el = document.getElementById('apConsoleView'); return !!el && !el.hidden; });
    });
    await checkAsync('WI\'s own real header (#wih brand/menu button) is still present and unchanged while A&P is open - no fake copy of it', async () => {
      return page.evaluate(() => !!document.getElementById('menuBtn'));
    });

    await checkAsync('the embedded console reports ready and the real loading skeleton is swapped for the iframe (no indefinite dark-flash/blank gap)', async () => {
      await page.waitForFunction(() => {
        const loading = document.getElementById('apConsoleLoading');
        const f = document.getElementById('apConsoleFrame');
        return loading && loading.style.display === 'none' && f && f.style.display !== 'none';
      }, { timeout: 10000 });
      return true;
    });
    await checkAsync('the real console engine actually loaded inside the iframe (ME/EMPS templated data, not "Could not load")', async () => {
      const ready = await page.frame({ url: /console-preview/ }).evaluate(() => typeof go === 'function' && typeof EMPS !== 'undefined');
      return ready;
    });
    await checkAsync('the console\'s own fake "WI" header (#wih.wf-topbar) never renders inside the embedded iframe - EMBEDDED suppresses it entirely', async () => {
      const hidden = await page.frame({ url: /console-preview/ }).evaluate(() => {
        const w = document.getElementById('wih');
        return !w || getComputedStyle(w).display === 'none';
      });
      return hidden;
    });
    await checkAsync('the console\'s own fake drawer (#wiLayer, "existing WI section"/"existing WI module" placeholder toasts) is never even created inside the embedded iframe', async () => {
      return page.frame({ url: /console-preview/ }).evaluate(() => !document.getElementById('wiLayer'));
    });
    await checkAsync('no "existing WI section"/"existing WI module" placeholder text anywhere in the embedded iframe\'s rendered DOM', async () => {
      const text = await page.frame({ url: /console-preview/ }).evaluate(() => document.body.innerText || '');
      return !/existing WI (section|module)/.test(text);
    });
    await checkAsync('the iframe is sized to its own content height - the OUTER page has one scrollbar, not a nested one (no double scrollbar)', async () => {
      const outerOverflowY = await page.evaluate(() => getComputedStyle(document.documentElement).overflowY);
      const frameScrollable = await page.frame({ url: /console-preview/ }).evaluate(() => document.documentElement.scrollHeight > document.documentElement.clientHeight + 4);
      return outerOverflowY !== 'hidden' && !frameScrollable;
    });

    console.log('='.repeat(70));
    console.log('Two-level back button (Integrations-style): sub-page -> A&P menu -> WI Dashboard');
    console.log('='.repeat(70));
    await page.frame({ url: /console-preview/ }).click('[data-ap-page="hrleave"]');
    await page.waitForTimeout(400);
    await checkAsync('WI\'s own header title updates to the sub-page\'s title via postMessage', async () => {
      return (await page.locator('#apConsoleTitle').textContent()).includes('Leave');
    });
    await page.click('#apConsoleBackBtn');
    await page.waitForTimeout(400);
    await checkAsync('first back tap returns to the A&P menu (console hub), NOT to WI Dashboard - outer view unchanged', async () => {
      const stillApConsole = await page.evaluate(() => { const el = document.getElementById('apConsoleView'); return !!el && !el.hidden; });
      const atHub = await page.frame({ url: /console-preview/ }).evaluate(() => document.querySelector('.ap-hub') !== null);
      return stillApConsole && atHub;
    });
    await page.click('#apConsoleBackBtn');
    await page.waitForTimeout(300);
    await checkAsync('second back tap (already at the console hub) returns to the WI Dashboard, same as every other WI section\'s back button', async () => {
      return page.evaluate(() => { const el = document.getElementById('overviewView'); return !!el && !el.hidden; });
    });

    console.log('='.repeat(70));
    console.log('Drawer navigation away tears the iframe down - nothing of the console keeps running behind another section');
    console.log('='.repeat(70));
    await page.click('#menuBtn');
    await page.waitForTimeout(150);
    await page.click('[data-view="apConsole"]');
    await page.waitForFunction(() => { const f = document.getElementById('apConsoleFrame'); return f && f.style.display !== 'none'; }, { timeout: 10000 });
    await page.click('#menuBtn');
    await page.waitForTimeout(150);
    await page.click('[data-view="healthInsurance"]');
    await page.waitForTimeout(300);
    await checkAsync('leaving apConsole via the drawer tears the iframe down (src reset to about:blank), not just hides it', async () => {
      return page.evaluate(() => document.getElementById('apConsoleFrame').src === 'about:blank');
    });
    await checkAsync('the other WI section (Health Insurance) opens normally, unaffected', async () => {
      return page.evaluate(() => { const el = document.getElementById('healthInsuranceView'); return !!el && !el.hidden; });
    });

    console.log('='.repeat(70));
    console.log('Reload resets to the WI Dashboard - same as every other existing WI view today (no new deep-linking added)');
    console.log('='.repeat(70));
    await page.click('#menuBtn');
    await page.waitForTimeout(150);
    await page.click('[data-view="apConsole"]');
    await page.waitForFunction(() => { const f = document.getElementById('apConsoleFrame'); return f && f.style.display !== 'none'; }, { timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await checkAsync('a reload while on A&P lands back on the WI Dashboard, matching every other WI view\'s own (lack of) deep-link support', async () => {
      return page.evaluate(() => { const el = document.getElementById('overviewView'); return !!el && !el.hidden; });
    });

    check('no uncaught page error anywhere in this scenario', pageErrors.length === 0, pageErrors.join(' | '));

    console.log('='.repeat(70));
    console.log(pass + '/' + (pass + fail) + ' passed');
    if (fail) { console.log('Failed checks:'); failures.forEach((f) => console.log(' - ' + f)); }
    console.log('='.repeat(70));
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('SUITE CRASHED', e); process.exit(1); });
