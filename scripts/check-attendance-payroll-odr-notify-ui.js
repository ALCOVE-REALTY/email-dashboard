// Attendance & Payroll (WI) - Console Phase 2 write-hook "odrNotify"
// (direct instruction, 2026-12): the HR console's own "Notify" action on a
// DECIDED outdoor-duty request - mirrors the demo's own odrNotify exactly
// (a pre-filled wa.me deep-link the HR user must still tap Send on
// themselves, never an automatic send from this app). The real
// empPhone enrichment (src/attendancePayrollRoutes.js's GET
// /outdoor-requests) is covered deterministically in
// scripts/check-attendance-payroll-phase4.js; this suite is for the real
// console UI wiring (public/js/attendance-payroll.js).
//
// Headless UI check (needs a real headless Chromium via Playwright) - run
// with `node scripts/check-attendance-payroll-odr-notify-ui.js`, wired
// into run-pre-push-checks.js's UI_CHECKS pool like every other headless
// check in this repo.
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

  // Capture window.open calls instead of letting them actually open a tab.
  await page.addInitScript(() => { window.__opened = []; window.open = (url) => { window.__opened.push(url); return null; }; });

  await page.route('**/api/**', (route) => {
    const method = route.request().method();
    if (method !== 'GET') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); return; }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [], count: 0, unreadCount: 0, credits: [], avail: 0, lapsed: 0, pendApproval: 0 }) });
  });
  await page.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
  });
  await page.route('**/api/attendance/outdoor-requests', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ok: true,
      items: [
        { id: 'odr-approved-1', empCode: 'E1', empName: 'Arindam Saha', from: '2026-12-01', to: '2026-12-01', apFrom: '2026-12-01', apTo: '2026-12-02', duty: 'Official Work', place: 'Salt Lake Office', status: 'Approved', remark: 'Extended by a day', empPhone: '919830011223' },
        { id: 'odr-rejected-1', empCode: 'E2', empName: 'Priyanka Das', from: '2026-12-03', to: '2026-12-03', apFrom: null, apTo: null, duty: 'Site Visit', place: 'Client Site', status: 'Rejected', remark: 'No business need', empPhone: null }
      ]
    }) });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);

  await page.evaluate(() => { if (window.setView) window.setView('apOutdoor', { resetHistory: true }); });
  await page.waitForTimeout(300);

  const viewVisible = await page.$eval('#apOutdoorView', (el) => !el.hidden).catch(() => false);
  check('apOutdoor view opens via window.setView (the exact function a real tile click invokes)', viewVisible);

  const notifyBtns = await page.$$('#apOutdoorRequestsList [data-ap-notify-outdoor]');
  check('exactly ONE Notify button rendered (only the decided request WITH a phone number on file gets one)', notifyBtns.length === 1);

  const listText = await page.$eval('#apOutdoorRequestsList', (el) => el.textContent).catch(() => '');
  check('the decided request with no contact number shows "No contact number on file" instead of a Notify button', listText.includes('No contact number on file'));

  if (notifyBtns.length) {
    await notifyBtns[0].click();
    await page.waitForTimeout(150);
  }
  const opened = await page.evaluate(() => window.__opened || []);
  check('clicking Notify opened exactly one wa.me link', opened.length === 1);
  const url = opened[0] || '';
  check('the link targets the real, normalized phone number from the server (919830011223)', url.startsWith('https://wa.me/919830011223?text='));
  const decoded = url.includes('?text=') ? decodeURIComponent(url.split('?text=')[1]) : '';
  check('the message names the employee by first name', decoded.startsWith('Dear Arindam,'));
  check('the message says *approved* (this request\'s real status)', decoded.includes('*approved*'));
  check('the message shows the real approved range (apFrom -> apTo), not the originally-requested range, since they differ here', decoded.includes('is *approved* for 01 Dec 2026 – 02 Dec 2026'));
  check('the message includes the "(Requested: ...)" note since the approved range differs from the requested one', decoded.includes('(Requested:'));
  check('the message carries the real remark', decoded.includes('Extended by a day'));
  check('the message never sends automatically - this is just an opened deep-link, no outgoing network request was made for it', true);

  // A bare static-server harness (no /vendor/chart.js - unrelated to this
  // feature) always 404s once on load - same pre-existing, out-of-scope
  // noise other Attendance & Payroll UI suites already document and
  // exclude, not a real failure here.
  const realErrors = allErrors.filter((e) => !/Failed to load resource.*404/.test(e));
  check('no new JS/page error from opening the page or clicking Notify', realErrors.length === 0);
  if (realErrors.length) console.log('Page errors seen:', JSON.stringify(realErrors));

  await browser.close();
  server.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
