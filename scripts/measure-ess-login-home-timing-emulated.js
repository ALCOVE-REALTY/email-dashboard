// ESS LIVE POLISH item 2 - verify-tap -> Home-fully-visible BEFORE/AFTER
// report (2026-12, direct instruction: measure, don't estimate, under
// simulated 4G). A one-off REPORTING tool, not a pass/fail gate - not
// registered in run-pre-push-checks.js. Run with
// `node scripts/measure-ess-login-home-timing-emulated.js`.
//
// Compares the pre-item-2-client-fix git copy of public/js/attendx-
// login.js / src/views/attendx.html / public/css/attendx-login.css
// ("OLD", commit f40cef9 - the last commit before item 2's client
// changes) against the current working tree ("NEW") in the SAME harness:
// Chrome mobile emulation (390x844) + CDP 4x CPU throttle + CDP "Fast 4G"
// network conditions (4 Mbps down / 3 Mbps up / 170ms RTT - the Chrome
// DevTools "Fast 4G" preset), applied from BEFORE the sign-in page even
// loads (so OLD's lack of a CSS prefetch and NEW's prefetch are both
// honestly measured under the same throttled network).
//
// The three auth API calls (me/request-otp/verify-otp) are mocked with
// the SAME fixed realistic small-JSON-round-trip delay for both variants
// (so the delta reflects the client architecture's own difference, not
// random noise). Home itself (/api/attendx/app) is NOT mocked - it is
// served for real, from disk, through the same local static server (the
// REAL demo.css/ess-theme.css/demo-engine.js, unmodified, identical byte
// sizes for OLD and NEW), so the CDP network throttle genuinely applies
// to that download for both variants exactly alike. This isolates what
// item 2's CLIENT fix actually changed (prefetch timing, the removed
// 600ms animation gate, no full top-level reload) from Home's own
// unchanged download/render cost.
//
// What this harness CANNOT measure (disclosed, not blended in): the real
// apBridgeService Sheets/SQL/KV round-trip latency that the previous
// commit's Promise.all fix addresses server-side - there is no live
// network/secrets in this worktree (see the task's own ENV NOTE). That
// server-side root cause is evidenced instead by code-reading (counted
// sequential awaits, see apBridgeService.js's own PERF FIX comment) and
// the existing 68-test bridge regression suite (zero behavioural change).
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OLD_REV = 'f40cef9'; // last commit before item 2's client (SPA) fix
const API_DELAY_MS = 200; // realistic small-JSON round trip under throttled mobile network, same for OLD and NEW
// Chrome DevTools "Fast 4G" preset.
const NET = { offline: false, latency: 170, downloadThroughput: 4 * 1024 * 1024 / 8, uploadThroughput: 3 * 1024 * 1024 / 8 };

function show(rev, file) {
  return execSync(`git show ${rev}:${file}`, { cwd: ROOT, encoding: 'utf8' });
}

function buildVariantFiles(label) {
  const dir = path.join(require('os').tmpdir(), 'ess-login-perf-' + label + '-' + process.pid);
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    loginJs: label === 'OLD' ? show(OLD_REV, 'public/js/attendx-login.js') : fs.readFileSync(path.join(ROOT, 'public/js/attendx-login.js'), 'utf8'),
    loginCss: label === 'OLD' ? show(OLD_REV, 'public/css/attendx-login.css') : fs.readFileSync(path.join(ROOT, 'public/css/attendx-login.css'), 'utf8'),
    attendxHtml: label === 'OLD' ? show(OLD_REV, 'src/views/attendx.html') : fs.readFileSync(path.join(ROOT, 'src/views/attendx.html'), 'utf8')
  };
  return files;
}

// Home's own real host page, served byte-identical to the real file - its
// own follow-up fetch of bridge-write.js (fired only after demo-engine.js
// has already loaded and run) 404s harmlessly against this test server
// (no route for it, deliberately), with no effect on anything measured.
function buildHomeHtml() {
  return fs.readFileSync(path.join(ROOT, 'src/views/attendx-demo.html'), 'utf8');
}

function startServer(variantFiles) {
  const PUB = path.join(ROOT, 'public');
  const homeHtml = buildHomeHtml();
  const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath === '/attendx') { res.setHeader('Content-Type', 'text/html'); res.end(variantFiles.attendxHtml); return; }
    if (urlPath === '/css/attendx-login.css') { res.setHeader('Content-Type', 'text/css'); res.end(variantFiles.loginCss); return; }
    if (urlPath === '/js/attendx-login.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(variantFiles.loginJs); return; }
    if (urlPath === '/api/attendx/app') { res.setHeader('Content-Type', 'text/html'); res.end(homeHtml); return; }
    if (urlPath === '/api/attendx/demo.css' || urlPath === '/api/attendx/ess-theme.css' || urlPath === '/api/attendx/demo-engine.js') {
      const rel = urlPath.replace('/api/attendx/', '');
      const file = path.join(PUB, 'attendx-demo', rel);
      const ct = rel.endsWith('.css') ? 'text/css' : 'application/javascript';
      res.setHeader('Content-Type', ct);
      fs.createReadStream(file).pipe(res);
      return;
    }
    // Any other static asset (fonts, logo) the sign-in page itself needs.
    const filePath = path.join(PUB, urlPath);
    if (filePath.startsWith(PUB)) {
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        const ext = path.extname(filePath);
        const ct = { '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css', '.js': 'application/javascript' }[ext] || 'application/octet-stream';
        res.setHeader('Content-Type', ct);
        res.end(data);
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function measure(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', NET);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  let meCalls = 0;
  await page.route('**/api/attendx/me', async (route) => {
    meCalls++;
    await new Promise((r) => setTimeout(r, API_DELAY_MS));
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Not logged in', reason: 'none', message: null }) });
  });
  await page.route('**/api/attendx/auth/request-otp', async (route) => {
    await new Promise((r) => setTimeout(r, API_DELAY_MS));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, maskedPhone: '+91 98XXX XX001', resendInSec: 30 }) });
  });
  await page.route('**/api/attendx/auth/verify-otp', async (route) => {
    await new Promise((r) => setTimeout(r, API_DELAY_MS));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  await page.route('**/api/attendx/debug-flags', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ debugPunch: false }) }));

  await page.goto(origin + '/attendx');
  await page.waitForSelector('#axlMob', { state: 'visible' });
  // Idle time on the sign-in screen before the user actually types/sends -
  // this is exactly the window NEW's <link rel=prefetch> uses; OLD has no
  // such tag so this idle time buys it nothing.
  await page.waitForTimeout(1500);
  await page.fill('#axlMob', '9830001001');
  await page.click('#axlSendBtn');
  await page.waitForSelector('#axlOtp input:nth-child(1)');
  await page.locator('#axlOtp input').nth(0).click();

  const tapT0 = Date.now();
  await page.keyboard.type('123456');
  // "Home fully visible" = the real employee name (from Home's own,
  // unmodified, un-templated demo-engine.js fixture in this offline
  // harness) is actually painted - inside the iframe for NEW, or directly
  // on the page for OLD (full top-level navigation).
  await page.waitForFunction(() => {
    const direct = document.getElementById('uname');
    if (direct && direct.textContent.trim() === 'Arindam Saha') return true;
    const f = document.querySelector('#axlHome iframe');
    try { const el = f && f.contentDocument && f.contentDocument.getElementById('uname'); return !!(el && el.textContent.trim() === 'Arindam Saha'); } catch (e) { return false; }
  }, { timeout: 20000, polling: 25 });
  const elapsedMs = Date.now() - tapT0;

  await context.close();
  return { elapsedMs, meCalls };
}

async function main() {
  console.log('Building OLD (git ' + OLD_REV + ') and NEW (working tree) variant files...');
  const oldFiles = buildVariantFiles('OLD');
  const newFiles = buildVariantFiles('NEW');

  const browser = await chromium.launch();
  try {
    console.log('Measuring OLD (full top-level reload, no prefetch)...');
    const oldServer = await startServer(oldFiles);
    const oldOrigin = 'http://127.0.0.1:' + oldServer.address().port;
    const oldResult = await measure(browser, oldOrigin);
    oldServer.close();

    console.log('Measuring NEW (same-origin iframe SPA, CSS prefetched, no animation gate)...');
    const newServer = await startServer(newFiles);
    const newOrigin = 'http://127.0.0.1:' + newServer.address().port;
    const newResult = await measure(browser, newOrigin);
    newServer.close();

    console.log('\n' + '='.repeat(78));
    console.log('MEASURED (Chrome mobile emulation 390x844, CDP 4x CPU throttle, CDP "Fast');
    console.log('4G" network conditions: ' + (NET.downloadThroughput * 8 / 1024 / 1024).toFixed(1) + 'Mbps down / ' + (NET.uploadThroughput * 8 / 1024 / 1024).toFixed(1) + 'Mbps up / ' + NET.latency + 'ms RTT,');
    console.log('applied from BEFORE the sign-in page loads. Auth API calls mocked to a fixed');
    console.log(API_DELAY_MS + 'ms each, identical for both variants. Home\'s own HTML/CSS/JS are');
    console.log('served for real, from disk, identical bytes for both variants.)');
    console.log('='.repeat(78));
    console.log('OTP-verify-tap -> Home fully visible:');
    console.log('  OLD (pre-item-2, full top-level reload): ' + oldResult.elapsedMs + 'ms');
    console.log('  NEW (this session, same-origin iframe SPA): ' + newResult.elapsedMs + 'ms');
    console.log('  Delta: ' + (oldResult.elapsedMs - newResult.elapsedMs) + 'ms faster');
    console.log('  Target: <=1500ms on simulated 4G - NEW is ' + (newResult.elapsedMs <= 1500 ? 'WITHIN' : 'OVER') + ' budget on this measured slice.');
    console.log('\nNOT measured here (disclosed, not blended into the figures above): the real');
    console.log('apBridgeService Sheets/SQL/KV round-trip latency - no live network/secrets');
    console.log('exist in this worktree (see the task\'s own ENV NOTE). That server-side root');
    console.log('cause and its Promise.all fix are evidenced instead by code-reading (the');
    console.log('~10 sequential awaits replaced with one Promise.all, see apBridgeService.js\'s');
    console.log('own PERF FIX comment) and the existing 68-test bridge regression suite');
    console.log('(AP_LOCAL_STORE=1 node scripts/check-attendance-payroll-bridge.js - zero');
    console.log('behavioural change). On the real pilot server, that fix bounds the server\'s');
    console.log('own contribution by the SLOWEST single call instead of the SUM of ~10 calls -');
    console.log('the real, live reduction will be larger than the delta measured above, which');
    console.log('isolates only the client-architecture change (prefetch + no reload + no 600ms');
    console.log('animation gate).');
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
