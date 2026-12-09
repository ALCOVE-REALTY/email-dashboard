// Attendance & Payroll (WI) - Console Phase 2 write-hook "coAct" (direct
// instruction, 2026-12): the HOD Approve/Reject action on a Pending
// worked-hours/OT Comp-off credit, on the real "Leave Assignments" console
// page (apLeaveAssignView). The backend route
// (POST /api/attendance/comp-off/:empCode/:date/decide ->
// coLedgerService.decideCoCredit) already existed before this change; this
// suite is for the UI wiring added alongside it
// (public/js/attendance-payroll.js's renderCompOffCreditsList/click handler).
//
// Headless UI check (needs a real headless Chromium via Playwright) - run
// with `node scripts/check-attendance-payroll-comp-off-ui.js`, wired into
// run-pre-push-checks.js's UI_CHECKS pool like every other headless check
// in this repo.
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const ALL_VIEWS_ALLOWED = ['apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apHods', 'apShifts', 'apLeaveAssign', 'apLocations', 'apHolidays', 'apFaces', 'apPolicy', 'apSalary', 'apPayroll', 'apReports', 'apOrg', 'apAudit', 'apSectionAccess'];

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

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  const allErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') allErrors.push(msg.text()); });
  page.on('pageerror', (err) => allErrors.push(err.message));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));

  const decideCalls = [];
  const PENDING_DATE = '2026-11-20';
  const APPROVED_DATE = '2026-11-05';

  await page.route('**/api/**', (route) => {
    const method = route.request().method();
    if (method !== 'GET') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); return; }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [], count: 0, unreadCount: 0, credits: [], avail: 0, lapsed: 0, pendApproval: 0 }) });
  });
  await page.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
  });
  await page.route('**/api/attendance/employees-lite', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [
      { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance' },
      { employeeId: 'E2', name: 'Priya Nair', department: 'Finance' }
    ] }) });
  });
  await page.route('**/api/attendance/leave-balances/E1', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, balances: { PL: 5, ML: 2, BL: 1 } }) });
  });
  await page.route('**/api/attendance/comp-off/E1', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ok: true,
      ledger: {
        avail: 1, lapsed: 0, pendApproval: 1, earned: 2,
        credits: [
          { date: PENDING_DATE, days: 1, why: 'Worked a weekly off', exp: '2026-12-20', st: 'Pending', by: null, on: null, rem: 0 },
          { date: APPROVED_DATE, days: 1, why: 'Worked a holiday', exp: '2026-12-05', st: 'Approved', by: 'Priyanka Das', on: '2026-11-06', rem: 1 }
        ]
      }
    }) });
  });
  await page.route('**/api/attendance/comp-off/E1/*/decide', (route) => {
    const req = route.request();
    decideCalls.push({ url: req.url(), body: JSON.parse(req.postData() || '{}') });
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, record: { st: req.postData() ? JSON.parse(req.postData()).decision : null } }) });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);

  await page.evaluate(() => { if (window.setView) window.setView('apLeaveAssign', { resetHistory: true }); });
  await page.waitForTimeout(300);

  const viewVisible = await page.$eval('#apLeaveAssignView', (el) => !el.hidden).catch(() => false);
  check('apLeaveAssign view opens via window.setView (the exact function a real tile click invokes)', viewVisible);

  await page.selectOption('#apLeaveLedgerEmpSelect', 'E1');
  await page.waitForTimeout(300);

  const compOffLine = await page.$eval('#apCompOffLine', (el) => el.textContent).catch(() => '');
  check('Comp-off summary line reflects the mocked ledger (Available: 1 · Lapsed: 0 · Earned (last 90 days): 2)', compOffLine.includes('Available: 1') && compOffLine.includes('Lapsed: 0') && compOffLine.includes('Earned (last 90 days): 2'));

  const approveBtns = await page.$$('#apCompOffList [data-ap-decide-co][data-ap-decision="Approved"]');
  const rejectBtns = await page.$$('#apCompOffList [data-ap-decide-co][data-ap-decision="Rejected"]');
  check('exactly ONE Approve button rendered (only the Pending credit gets one, not the Approved credit)', approveBtns.length === 1);
  check('exactly ONE Reject button rendered (only the Pending credit gets one, not the Approved credit)', rejectBtns.length === 1);

  const listText = await page.$eval('#apCompOffList', (el) => el.textContent).catch(() => '');
  check('the Approved credit shows "Approved · Priyanka Das" with no action buttons next to it', listText.includes('Approved') && listText.includes('Priyanka Das'));
  check('the Pending credit shows "With HOD"', listText.includes('With HOD'));

  if (approveBtns.length) {
    await approveBtns[0].click();
    await page.waitForTimeout(300);
  }
  check('clicking Approve sent exactly one decide request', decideCalls.length === 1);
  check('the decide request targeted E1 + the Pending credit\'s own date (empCode+date identify a credit, it has no id of its own)', decideCalls[0] && decideCalls[0].url.includes('/comp-off/E1/' + PENDING_DATE + '/decide'));
  check('the decide request body carries {decision:"Approved"}', decideCalls[0] && decideCalls[0].body.decision === 'Approved');

  // A bare static-server harness (no /vendor/chart.js - unrelated to this
  // feature) always 404s once on load - same pre-existing, out-of-scope
  // noise check-attendance-payroll-reports-ui.js/check-subh-panel-ui.js
  // already document and exclude, not a real failure here.
  const realErrors = allErrors.filter((e) => !/Failed to load resource.*404/.test(e));
  check('no new JS/page error from opening the page or clicking Approve', realErrors.length === 0);
  if (realErrors.length) console.log('Page errors seen:', JSON.stringify(realErrors));

  // C15 item 4 (empty-state audit, 2026-12) - an employee with no comp-off
  // credits at all (falls to the generic catch-all route's credits: [])
  // must show a "No comp-off credits yet." message, never a silently
  // blank list area.
  await page.selectOption('#apLeaveLedgerEmpSelect', 'E2');
  await page.waitForTimeout(300);
  const emptyListHasMsg = await page.$eval('#apCompOffList .wf-rem-empty', (el) => el.textContent).catch(() => '');
  check('an employee with no comp-off credits shows "No comp-off credits yet." instead of a blank list', emptyListHasMsg.includes('No comp-off credits yet.'));
  check('no leftover Approve/Reject buttons for the empty employee', (await page.$$('#apCompOffList [data-ap-decide-co]')).length === 0);

  await browser.close();
  server.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  if (allErrors.length) console.log('Console/page errors seen:\n - ' + allErrors.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
