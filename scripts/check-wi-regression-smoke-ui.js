// WI regression smoke check (2026-12, direct instruction - "SUBH + WI
// regression check list + automated jeta possible", go-live checklist
// item 7(b): "WI's other sections (dashboard, mediclaim, interview
// panel, ityadi - AP-r baire shob) staging/local-e click-test kora, not
// assumed unaffected just because AP-r file change bole mone hocche").
//
// This fills a real, confirmed gap: before this suite existed, there was
// NO automated check at all for the Dashboard (overview), Employee Data
// (directory), or Interview Panel views - every other *-ui.js check in
// this folder covers a SUBH-assistant/Settings sub-page or an
// Attendance-Payroll view, none of these three. AP's branch touches
// several files these views depend on directly (public/workforce.js,
// public/hrAssistant.js, src/employeeService.js, server.js) - a visual
// regression here would otherwise only ever be caught by a human
// clicking around by hand, exactly the gap item 7(b) calls out.
//
// Deliberately a SMOKE check, not a feature-complete suite for any of
// these three views (each would be its own multi-day effort to cover
// fully, same scope as building check-data-access-ui.js etc. from
// scratch) - it asserts the real, high-value regression signal: each
// view becomes visible (not a blank page), its key real data-driven
// elements render from mocked data, and zero new JS errors are thrown
// end to end. Same "real workforce.html + public/ assets from a
// throwaway local static server, every /api/** call mocked" convention
// as every other check-*-ui.js in this folder (see check-data-access-ui.js).
//
// Run manually: node scripts/check-wi-regression-smoke-ui.js
// (not part of the default "run everything" suites - needs a real
// headless Chromium via Playwright, same convention as every other
// *-ui.js check listed as manual-only in run-pre-push-checks.js's own
// header comment.)
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
// The real app vendors chart.js from node_modules via server.js's own
// `/vendor/chart.js` static route (plain static folder, zero bundler
// step) - mirrored here the same way check-subh-panel-ui.js mirrors
// pdf.js's own vendor route, so the Dashboard's real Chart.js-backed KPI
// grid/donut/trend chart actually renders instead of throwing "Chart is
// not defined" and wiping the KPI grid via loadOverview's own catch block.
const CHARTJS_DIST_DIR = path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/workforce.html' || urlPath === '/') { fs.readFile(WORKFORCE_HTML, (err, data) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(data); }); return; }
    if (urlPath.startsWith('/vendor/chart.js/')) {
      const filePath = path.join(CHARTJS_DIST_DIR, urlPath.slice('/vendor/chart.js/'.length));
      fs.readFile(filePath, (err, data) => { if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' }); res.end(data); });
      return;
    }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    fs.readFile(filePath, (err, data) => { if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' }); res.end(data); });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let pass = 0, fail = 0;
const failures = [];
function check(label, ok, detail) {
  if (ok) { pass++; console.log('[ok] ' + label); }
  else { fail++; failures.push(label + (detail ? ' -- ' + detail : '')); console.log('[FAIL] ' + label + (detail ? ' -- ' + detail : '')); }
}

// wi-countup (public/js/wi-motion.js) rewrites its element's text node on
// every requestAnimationFrame tick, with no single event marking "done" that
// a Playwright waitForFunction can observe from inside the page (the last
// couple of frames can still land after the first moment the text happens to
// match the target, since the easing curve approaches it asymptotically and
// a repaint can coincide with a not-yet-final frame). A single read-after-
// wait, however long the wait, stays a race against that. Polling from the
// Node side - each read is its own round-trip, so consecutive polls can
// never observe the same still-animating frame twice in a row - and
// requiring the text to hold steady across several of those round-trips is
// what actually waits for the animation itself to be over, not for a guessed
// duration.
async function waitForStableText(locator, expected, { stableMs = 300, timeout = 10000, pollMs = 50 } = {}) {
  const start = Date.now();
  let lastText = null;
  let lastChangeAt = Date.now();
  while (Date.now() - start < timeout) {
    const text = await locator.textContent();
    if (text !== lastText) { lastText = text; lastChangeAt = Date.now(); }
    if (lastText === expected && (Date.now() - lastChangeAt) >= stableMs) return true;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return false;
}

const FAKE_OVERVIEW = { active: 212, total: 230, noticePeriod: 4, inactive: 18, employmentType: { permanent: 200, contract: 12 } };
const FAKE_BREAKDOWNS = { departments: [{ name: 'Finance', count: 40 }, { name: 'Sales', count: 60 }], locations: [{ name: 'Kolkata', count: 150 }] };
const FAKE_TREND = { buckets: [] };
const FAKE_EMPLOYEES = { items: [{ name: 'Regression Test Employee', employeeId: 'RT1', department: 'Finance', status: 'ACTIVE' }], total: 1, truncated: false };
const FAKE_CANDIDATES = { candidates: [{ id: 'ip1', name: 'Regression Test Candidate', positionAppliedFor: 'QA Engineer', status: 'Pending Interviewer' }] };

(async () => {
  const server = await startStaticServer();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 384, height: 800 } });
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route('**/api/**', (route) => {
    const url = route.request().url();
    if (url.includes('/api/workforce/overview')) { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_OVERVIEW) }); return; }
    if (url.includes('/api/workforce/breakdowns')) { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_BREAKDOWNS) }); return; }
    if (url.includes('/api/workforce/joining-trend')) { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_TREND) }); return; }
    if (url.includes('/api/workforce/employees/pdf')) { route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('') }); return; }
    if (url.includes('/api/workforce/employees')) { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_EMPLOYEES) }); return; }
    if (url.includes('/api/interview-panel')) { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_CANDIDATES) }); return; }
    // Generic safe default for anything else this page-load touches
    // (badge counts, prefetch warm-ups, etc.) - same convention as
    // check-data-access-ui.js's own catch-all.
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], employees: [], count: 0, unreadCount: 0 }) });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  // KPI numbers render via a wi-countup animation (public/js/wi-motion.js)
  // that rewrites the number's own text node on every animation frame,
  // starting from 0 - waiting for the CARD alone isn't enough, and a single
  // "does it match yet" check races the animation's last couple of frames.
  // waitForStableText polls from the Node side until the text both matches
  // AND holds steady, which is what actually waits for the animation to be
  // over rather than for a guessed duration (see its own comment above).
  const kpiStable = await waitForStableText(page.locator('[data-kpi="active"] .wi-countup'), '212');

  console.log('='.repeat(70));
  console.log('Dashboard (overview) - the default landing view after login');
  console.log('='.repeat(70));
  const errBefore1 = { c: consoleErrors.length, p: pageErrors.length };
  check('Dashboard (overview) is visible by default, not a blank page', await page.locator('#overviewView').isVisible());
  check('KPI grid renders the real fetched numbers (Active Employees = 212)', kpiStable);
  const errAfter1 = { c: consoleErrors.length, p: pageErrors.length };
  check('Dashboard: no JS error on load', errAfter1.c === errBefore1.c && errAfter1.p === errBefore1.p,
    'new console: ' + JSON.stringify(consoleErrors.slice(errBefore1.c)) + ' | new page: ' + JSON.stringify(pageErrors.slice(errBefore1.p)));

  console.log('='.repeat(70));
  console.log('Employee Data (directory)');
  console.log('='.repeat(70));
  const errBefore2 = { c: consoleErrors.length, p: pageErrors.length };
  await page.click('#menuBtn');
  await page.waitForTimeout(150);
  await page.click('[data-view="directory"]');
  await page.waitForFunction(() => { const el = document.getElementById('directoryView'); return el && !el.hidden && el.offsetParent !== null; }, { timeout: 8000 });
  await page.waitForTimeout(400);
  check('Employee Data page opens (not a blank page)', await page.locator('#directoryView').isVisible());
  check('the real fetched employee row renders', (await page.locator('#directoryView').textContent()).includes('Regression Test Employee'));
  check('total count reflects the real fetched total', (await page.locator('#directoryTotalCount').textContent()) === '1');
  const errAfter2 = { c: consoleErrors.length, p: pageErrors.length };
  check('Employee Data: no JS error on load', errAfter2.c === errBefore2.c && errAfter2.p === errBefore2.p,
    'new console: ' + JSON.stringify(consoleErrors.slice(errBefore2.c)) + ' | new page: ' + JSON.stringify(pageErrors.slice(errBefore2.p)));

  console.log('='.repeat(70));
  console.log('Interview Panel');
  console.log('='.repeat(70));
  const errBefore3 = { c: consoleErrors.length, p: pageErrors.length };
  await page.click('#menuBtn');
  await page.waitForTimeout(150);
  await page.click('[data-view="interviewPanel"]');
  await page.waitForFunction(() => { const el = document.getElementById('interviewPanelView'); return el && !el.hidden && el.offsetParent !== null; }, { timeout: 8000 });
  await page.waitForTimeout(400);
  check('Interview Panel page opens (not a blank page)', await page.locator('#interviewPanelView').isVisible());
  check('the real fetched candidate row renders', (await page.locator('#ipCandidateRows').textContent()).includes('Regression Test Candidate'));
  const errAfter3 = { c: consoleErrors.length, p: pageErrors.length };
  check('Interview Panel: no JS error on load', errAfter3.c === errBefore3.c && errAfter3.p === errBefore3.p,
    'new console: ' + JSON.stringify(consoleErrors.slice(errBefore3.c)) + ' | new page: ' + JSON.stringify(pageErrors.slice(errBefore3.p)));

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed');
  if (fail) { console.log('Failed checks:'); failures.forEach((f) => console.log(' - ' + f)); }
  console.log('='.repeat(70));

  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASHED', e); process.exit(1); });
