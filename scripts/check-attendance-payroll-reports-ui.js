// Attendance & Payroll (WI) - Reports / Request Report UI (2026-12, direct
// instruction): the employee multi-select filter box must never overlap
// the date-range fields above/beside it, at phone width (360px) and with
// a large font size - the exact layout-fix rule given:
//   .msel{width:100%;max-width:100%;min-width:0;box-sizing:border-box;overflow:hidden}
//   .msel span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
// (ported here as .ap-msel, scoped under #apReportsView - see
// public/css/attendance-payroll.css). Also covers the employee picker
// sheet (search/dept filter/select-all/checkbox list/Clear/Cancel/Apply)
// and the multi-select chips row.
//
// Headless UI check (needs a real headless Chromium via Playwright) - run
// manually via `node scripts/check-attendance-payroll-reports-ui.js`,
// wired into run-pre-push-checks.js's UI_CHECKS pool like every other
// headless check in this repo.
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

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

// 12 fake employees with LONG names (overflow risk), same shape as the
// real GET /reports/requests/employees response.
const FAKE_EMPLOYEES = Array.from({ length: 12 }, (_, i) => ({
  employeeId: 'E' + (i + 1), name: 'Employee With A Genuinely Long Full Name Number ' + (i + 1), department: 'Operations'
}));

function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });

  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') pageErrors.push(msg.text()); });

  // Playwright checks routes in REVERSE registration order (last
  // registered wins) - the generic catch-all must be registered FIRST so
  // every more-specific route below correctly overrides it, never the
  // other way round.
  await page.route('**/api/**', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [] }) });
  });
  await page.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
  });
  await page.route('**/api/attendance/reports/requests*', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [] }) });
  });
  await page.route('**/api/attendance/reports/requests/export', (route) => {
    route.fulfill({ status: 200, contentType: 'text/csv', body: 'Type,Employee Code,Employee Name\n' });
  });
  await page.route('**/api/attendance/reports/requests/employees', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, fullAccess: true, employees: FAKE_EMPLOYEES }) });
  });
  await page.route('**/api/attendance/employees-lite', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [{ employeeId: 'E1', name: 'Employee With A Genuinely Long Full Name Number 1', department: 'Operations' }] }) });
  });
  await page.route('**/api/attendance/reports/attendance*', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, report: { summary: { payable: 0, total: 0, lop: 0, P: 0, HD: 0, A: 0, co: 0, punct: 0 }, days: [] } }) });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await page.evaluate(() => { if (window.setView) window.setView('apReports', { resetHistory: true }); });
  await page.waitForTimeout(300);

  check('Reports view is visible', await page.$eval('#apReportsView', (el) => !el.hidden).catch(() => false));
  check('Employee filter box (#apReqRepEmpBtn) is present', Boolean(await page.$('#apReqRepEmpBtn')));

  // --- select all 12 employees (long names) so the box/chips are under real overflow pressure ---
  await page.click('#apReqRepEmpBtn');
  await page.waitForTimeout(150);
  check('Employee picker sheet opens', await page.$eval('#apRepEmpOverlay', (el) => !el.hidden).catch(() => false));
  check('Picker lists all 12 fake employees', (await page.$$('#apRepEmpList [data-ap-rep-emp-tog]')).length === 12);
  await page.click('#apRepEmpSelectAll');
  await page.waitForTimeout(100);
  await page.click('#apRepEmpApplyBtn');
  await page.waitForTimeout(200);

  check('Employee box label now shows "N selected" (not a raw, unellipsised name list)', (await page.$eval('#apReqRepEmpLabel', (el) => el.textContent)) === '12 selected');
  check('Chips row shows at most 8 chips plus a "+N more" link', (await page.$$('#apReqRepEmpChips .wf-site-alias-chip')).length === 8 && Boolean(await page.$('#apReqRepMoreLink')));

  async function checkNoOverlapAndNoHorizontalScroll(label) {
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    check(label + ' - no horizontal page scroll at this width (scrollWidth <= viewport+1px)', scrollWidth <= viewportWidth + 1);

    const empRect = await page.$eval('#apReqRepEmpBtn', (el) => el.getBoundingClientRect().toJSON());
    const fromRect = await page.$eval('#apReqRepFrom', (el) => el.getBoundingClientRect().toJSON());
    const toRect = await page.$eval('#apReqRepTo', (el) => el.getBoundingClientRect().toJSON());
    check(label + ' - employee box and the date-range "From" field do not visually overlap', !rectsOverlap(empRect, fromRect));
    check(label + ' - employee box and the date-range "To" field do not visually overlap', !rectsOverlap(empRect, toRect));

    const empParentWidth = await page.$eval('#apReqRepEmpBtn', (el) => el.closest('label').getBoundingClientRect().width);
    check(label + ' - employee box never renders wider than its own grid cell (no overflow spill)', empRect.width <= empParentWidth + 1);

    const overflowStyle = await page.$eval('#apReqRepEmpBtn', (el) => getComputedStyle(el).overflow);
    const spanStyle = await page.$eval('#apReqRepEmpBtn span', (el) => ({ overflow: getComputedStyle(el).overflow, textOverflow: getComputedStyle(el).textOverflow, whiteSpace: getComputedStyle(el).whiteSpace }));
    check(label + ' - .ap-msel itself clips overflow (overflow:hidden, per the exact given rule)', overflowStyle === 'hidden');
    check(label + ' - .ap-msel span ellipsises long text (overflow:hidden/text-overflow:ellipsis/white-space:nowrap)', spanStyle.overflow === 'hidden' && spanStyle.textOverflow === 'ellipsis' && spanStyle.whiteSpace === 'nowrap');
  }

  await checkNoOverlapAndNoHorizontalScroll('360px width, normal font');

  // --- same checks again with a large font size (zoomed-in / accessibility text size) ---
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await page.waitForTimeout(150);
  await checkNoOverlapAndNoHorizontalScroll('360px width, large font (22px root)');
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });

  // --- chip removal / clear-all still work correctly ---
  await page.click('#apReqRepClearAllLink');
  await page.waitForTimeout(150);
  check('"Clear all" resets the label back to "All" and removes every chip', (await page.$eval('#apReqRepEmpLabel', (el) => el.textContent)) === 'All' && (await page.$$('#apReqRepEmpChips .wf-site-alias-chip')).length === 0);

  // --- picker search + department filter ---
  await page.click('#apReqRepEmpBtn');
  await page.waitForTimeout(150);
  await page.fill('#apRepEmpSearch', 'Number 3');
  await page.waitForTimeout(150);
  check('Search narrows the picker list to the matching employee only', (await page.$$('#apRepEmpList [data-ap-rep-emp-tog]')).length === 1);
  await page.click('#apRepEmpCancelBtn');
  await page.waitForTimeout(150);
  check('Cancel closes the picker without applying any selection (still "All")', (await page.$eval('#apRepEmpOverlay', (el) => el.hidden)) === true && (await page.$eval('#apReqRepEmpLabel', (el) => el.textContent)) === 'All');

  // C15 item 4 (empty-state audit, 2026-12) - Run report returning a
  // date range with no days at all must show "No days in this range.",
  // never a silently blank days list.
  await page.selectOption('#apReportEmpSelect', 'E1');
  await page.fill('#apReportFromInput', '2026-12-01');
  await page.fill('#apReportToInput', '2026-12-01');
  await page.click('#apReportRunBtn');
  await page.waitForTimeout(900);
  const reportEmptyMsg = await page.$eval('#apReportDaysList .wf-rem-empty', (el) => el.textContent).catch(() => '');
  check('Run report with zero days in range shows "No days in this range." instead of a blank list', reportEmptyMsg.includes('No days in this range.'));

  // A bare static-server harness (no /vendor/chart.js - unrelated to this
  // feature, the Dashboard's own chart library) always 404s once on load -
  // same pre-existing, out-of-scope noise check-subh-panel-ui.js already
  // documents and excludes (the console message itself never names the
  // URL, only "Failed to load resource... 404" - confirmed via a direct
  // page.on('response') probe that the one 404 is /vendor/chart.js, not
  // anything this feature touches), not a real failure here.
  const realErrors = pageErrors.filter((e) => !/Failed to load resource.*404/.test(e));
  check('No JS error was thrown through opening the picker, selecting 12 employees, chips, search, or clear-all', realErrors.length === 0);
  if (realErrors.length) console.log('Page errors seen:', JSON.stringify(realErrors));
  if (pageErrors.length > realErrors.length) console.log('[info] ' + (pageErrors.length - realErrors.length) + ' pre-existing unrelated page-load error(s) (vendor/chart.js, not part of the SUBH/Reports surface) not counted as a failure');

  await browser.close();
  server.close();

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  console.log('='.repeat(70));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
