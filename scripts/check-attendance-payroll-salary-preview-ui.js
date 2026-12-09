// Attendance & Payroll (WI) - Salary import preview empty-state (C15 item 4,
// empty-state audit, 2026-12 direct instruction): uploading a file with zero
// usable rows must show "No rows found in that file." in the preview list,
// never a silently blank area under the summary line.
//
// Headless UI check (needs a real headless Chromium via Playwright) - run
// with `node scripts/check-attendance-payroll-salary-preview-ui.js`, wired
// into run-pre-push-checks.js's UI_CHECKS pool like every other headless
// check in this repo.
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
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

  await page.route('**/api/**', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [] }) });
  });
  await page.route('**/api/attendance/my-access', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
  });
  await page.route('**/api/attendance/salary/import/preview', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ok: true, fileName: 'empty.xlsx', rows: [],
      summary: { newCount: 0, changedCount: 0, warningCount: 0, errorCount: 0 }
    }) });
  });

  await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  await page.evaluate(() => { if (window.setView) window.setView('apSalary', { resetHistory: true }); });
  await page.waitForTimeout(300);

  const viewVisible = await page.$eval('#apSalaryView', (el) => !el.hidden).catch(() => false);
  check('apSalary view opens via window.setView (the exact function a real tile click invokes)', viewVisible);

  const tmpFile = path.join(os.tmpdir(), 'ap-salary-empty-preview-' + Date.now() + '.xlsx');
  fs.writeFileSync(tmpFile, 'placeholder - the route mock intercepts before any real parsing happens');
  await page.setInputFiles('#apSalaryFileInput', tmpFile);
  await page.waitForTimeout(300);
  fs.unlinkSync(tmpFile);

  const previewWrapHidden = await page.$eval('#apSalaryPreviewWrap', (el) => el.hidden).catch(() => true);
  check('preview wrap becomes visible even with zero rows', previewWrapHidden === false);

  const summaryText = await page.$eval('#apSalaryPreviewSummary', (el) => el.textContent).catch(() => '');
  check('summary line reports "0 new, 0 changed, 0 warning(s), 0 error(s)."', summaryText.includes('0 new') && summaryText.includes('0 changed'));

  const emptyMsg = await page.$eval('#apSalaryPreviewList .wf-rem-empty', (el) => el.textContent).catch(() => '');
  check('a file with zero usable rows shows "No rows found in that file." instead of a blank preview list', emptyMsg.includes('No rows found in that file.'));

  const realErrors = allErrors.filter((e) => !/Failed to load resource.*404/.test(e));
  check('no new JS/page error from opening the page or uploading the empty file', realErrors.length === 0);
  if (realErrors.length) console.log('Page errors seen:', JSON.stringify(realErrors));

  await browser.close();
  server.close();

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
