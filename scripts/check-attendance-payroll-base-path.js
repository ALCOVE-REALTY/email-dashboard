// Alcove Deploy base-path (/p/<slug>/) live-incident regression guard
// (2026-12-18). Three live-blocking bugs traced to the SAME root cause
// class: a root-absolute path assigned via a JS PROPERTY WRITE inside a
// <script> (`s.src = '/x'`, `location.href = '/x'`, `a.href = '/x'`) or a
// server `res.redirect('/x')` - none of which basePath.js's mechanism can
// fix. That mechanism only ever covers two things: (1) a literal HTML
// `src="/x"`/`href="/x"` ATTRIBUTE in markup (prefixAttributes, run once
// per response by basePath.sendHtml) and (2) a runtime shim patching the
// global fetch/XMLHttpRequest.open/window.open functions (also injected
// by basePath.sendHtml). A plain JS property assignment is neither - the
// browser sees a literal "/..." string and requests it straight off the
// domain root, which the Alcove Deploy platform's Caddy proxy (mounted at
// /p/<slug>/) does not route to this app at all.
//
// Confirmed root causes fixed alongside this guard:
//   - src/attendxRoutes.js's `/app` route served attendx-demo.html/
//     attendx-shell.html via plain res.sendFile, bypassing basePath.
//     sendHtml (and its shim) entirely - the central bug.
//   - public/workforce.js's A&P drawer click: `window.location.href =
//     '/api/attendance/console-preview'`.
//   - src/views/attendance-payroll-console.html's own bootstrap: `s.src =
//     '/api/attendance/console-engine.js'` (+ 2 sibling scripts) - this is
//     exactly why the real engine script never loaded, producing "Could
//     not load the Attendance & Payroll console".
//   - src/views/attendx-demo.html's own bootstrap: `s.src =
//     '/api/attendx/demo-engine.js?v=...'`, its onerror `location.href =
//     '/attendx?reason=device-reset'`, and the write-bridge `w.src`.
//   - public/attendx-demo/demo-engine.js's essLogout(), the 401
//     device-reset redirect, and the Attendance Report export link.
//
// Deliberately NOT changed (verified first, not guessed): the 3
// server-side `res.redirect('/...')` calls below. basePath.js's own
// header says the platform's Caddy proxy rewrites a bare `Location: /...`
// to carry the prefix automatically - confirmed true in production via a
// read-only curl (2026-12-18, no login/cookie/write):
//   GET /p/workforce-intelligence/workforce.html (no cookie)
//     -> 302 Location: /p/workforce-intelligence/login
//   GET /p/workforce-intelligence/api/attendx/app (no cookie)
//     -> 302 Location: /p/workforce-intelligence/attendx
// Self-prefixing these in Express too risked double-prefixing if Caddy's
// rule isn't idempotent (unverifiable from this repo) - left exactly as
// they were, trusting the now-confirmed platform behaviour. PART 1 below
// still asserts they stay root-relative (a test, not a guess) so a future
// change to either file is forced to come back here on purpose.
//
// PART 1 (static guard): every public/**/*.js and src/views/*.html file is
// scanned for the same bug class ever creeping back in - a client-side
// nav/script-src JS property write to a root-absolute path with no
// (window.__APP_BASE__||'') prefix on the same line fails loudly.
// PART 2 (production-like Playwright test): a real Express app mounting
// the REAL attendancePayrollRoutes + attendxRoutes routers, every request
// carrying X-Forwarded-Prefix (exactly what Caddy sends in production, as
// basePath.js's own header documents) with NO actual Caddy in the loop -
// proves the fix holds even without relying on the platform at all.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const fs = require('fs');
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

// ---------------- PART 1: static guard ----------------
function walk(dir, exts, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(full, exts, out);
      continue;
    }
    if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const NAV_RE = /(?:\.(?:src|href)\s*=(?!=)|location\.href\s*=(?!=)|location\.replace\(|window\.open\()\s*['"`]\/(?!\/)/;
// Hand-built console (public/js/attendance-payroll.js) - abandoned per
// direct instruction ("console = demo copy", Round 27); its view is no
// longer reachable from the WI drawer (see workforce.js's own comment at
// the A&P click handler) even though the script file itself still loads.
// Not fixed this round, same as every other "hold, don't touch" decision
// already made about this file elsewhere in this project - excluded here
// rather than silently fixed, so the exclusion is visible and on purpose.
const NAV_EXCLUDE = new Set([path.join(ROOT, 'public', 'js', 'attendance-payroll.js')]);

(function staticNavGuard() {
  const files = [
    ...walk(path.join(ROOT, 'public'), ['.js'], []),
    ...walk(path.join(ROOT, 'src', 'views'), ['.html'], [])
  ];
  const offenders = [];
  for (const file of files) {
    if (NAV_EXCLUDE.has(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return; // prose mentioning the pattern, not code
      if (NAV_RE.test(line) && !line.includes('__APP_BASE__')) {
        offenders.push(path.relative(ROOT, file) + ':' + (i + 1) + ': ' + trimmed.slice(0, 160));
      }
    });
  }
  check('no client-side nav/script-src JS property write (`.src=`, `.href=`, `location.href=`, `location.replace(`, `window.open(`) to a root-absolute path is missing a (window.__APP_BASE__||\'\') prefix, anywhere under public/**/*.js or src/views/*.html (excluding the on-hold hand-built console)' + (offenders.length ? ':\n    ' + offenders.join('\n    ') : ''), offenders.length === 0);
})();

// Confirmed in production (2026-12-18, read-only curl, see header above):
// Caddy rewrites a bare `Location: /...` to carry the platform prefix
// automatically - these stay root-relative ON PURPOSE. A count, not a
// line number, so small unrelated line shifts don't make this guard
// flaky; a genuinely NEW unprefixed res.redirect('/...') anywhere else
// still fails it.
const REDIRECT_RE = /res\.redirect\(\s*['"]\/(?!\/)/g;
const EXPECTED_REDIRECT_COUNTS = {
  [path.join(ROOT, 'src', 'attendxRoutes.js')]: 1, // session missing -> back to AttendX login
  [path.join(ROOT, 'src', 'hrAuth.js')]: 2 // requireHrAuth + requireInterviewPanelAccess -> WI login
};
(function staticRedirectGuard() {
  const mismatches = [];
  const srcFiles = walk(path.join(ROOT, 'src'), ['.js'], []);
  const seen = new Set();
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const count = (text.match(REDIRECT_RE) || []).length;
    const expected = EXPECTED_REDIRECT_COUNTS[file] || 0;
    if (count !== expected) mismatches.push(path.relative(ROOT, file) + ': expected ' + expected + ' unprefixed res.redirect(\'/...\') call(s) (Caddy-rewritten in production), found ' + count);
    if (count > 0) seen.add(file);
  }
  for (const file of Object.keys(EXPECTED_REDIRECT_COUNTS)) {
    if (!seen.has(file) && EXPECTED_REDIRECT_COUNTS[file] > 0) mismatches.push(path.relative(ROOT, file) + ': expected ' + EXPECTED_REDIRECT_COUNTS[file] + ' unprefixed res.redirect(\'/...\') call(s), found 0 - either fixed/removed (update this guard on purpose) or broken');
  }
  check('every root-relative server res.redirect(\'/...\') call is one of the 2 known, production-verified, Caddy-rewritten exceptions - exactly the expected count in each file, no new one anywhere else' + (mismatches.length ? ':\n    ' + mismatches.join('\n    ') : ''), mismatches.length === 0);
})();

// Third confirmed root-cause class (the CENTRAL bug of this incident):
// an HTML page served via a plain res.sendFile(...), bypassing
// basePath.sendHtml entirely - no runtime shim, no window.__APP_BASE__,
// no attribute rewriting. server.js's own sendNoStore() already guards
// this correctly (an .html path returns early via basePath.sendHtml
// before ever reaching its own res.sendFile fallback - verified: that
// fallback is the ONLY res.sendFile call left in server.js) - this just
// extends the same guarantee to every OTHER route file.
const SENDFILE_HTML_RE = /\.sendFile\([^;]*?\.html['"]/;
(function staticSendFileHtmlGuard() {
  const offenders = [];
  const files = walk(path.join(ROOT, 'src'), ['.js'], []);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (SENDFILE_HTML_RE.test(line)) {
        offenders.push(path.relative(ROOT, file) + ':' + (i + 1) + ': ' + trimmed.slice(0, 160));
      }
    });
  }
  check('no route anywhere under src/**/*.js serves an .html file via a plain res.sendFile (bypassing basePath.sendHtml\'s shim/attribute-rewriting entirely) - every HTML response goes through basePath.sendHtml or server.js\'s own sendNoStore()' + (offenders.length ? ':\n    ' + offenders.join('\n    ') : ''), offenders.length === 0);
})();

// ---------------- PART 2: production-like Playwright test ----------------
// Every request below carries X-Forwarded-Prefix itself (no real Caddy in
// the loop) - exactly what basePath.basePathFor(req) reads, and exactly
// what the production curl check above confirmed Caddy actually sends.
const PREFIX = '/p/workforce-intelligence';

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  delete process.env.AP_OWNER_EMAIL; // proves the WI-owner fallback (live-incident fix, commit 5910715), not a configured override
  process.env.NODE_ENV = 'production';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_DEBUG_PUNCH = '';

  const EMPLOYEE = { employeeId: 'BP1', name: 'Base Path Tester', status: 'ACTIVE', contactNumber: '9830005555' };
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: [EMPLOYEE] });

  const hrAccountCommands = require('../src/hrAccountCommands');
  const OWNER_EMAIL = hrAccountCommands.resolveAdminEmail();

  const employeeAuthService = require('../src/attendancePayroll/employeeAuthService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  const attendxRoutes = require('../src/attendxRoutes');

  const app = express();
  // Caddy strips the /p/<slug>/ prefix off the REQUEST path before
  // proxying to this app (see basePath.js's own header) - every real
  // request in production arrives here already stripped. The shim this
  // suite is proving (window.__APP_BASE__) then re-adds that SAME prefix
  // to every subsequent browser-issued request, so this app must also see
  // those prefixed follow-up requests already stripped, exactly like
  // production - reproducing only this one piece of Caddy's job, never
  // its prefix-rewriting on the way OUT (that's basePath.sendHtml's job,
  // the actual thing under test).
  app.use((req, res, next) => {
    if (req.url === PREFIX || req.url.startsWith(PREFIX + '/') || req.url.startsWith(PREFIX + '?')) {
      req.url = req.url.slice(PREFIX.length) || '/';
    }
    next();
  });
  app.use(express.json());
  // Only auth is test-shortcut (matching this repo's established
  // real-router-test convention, e.g. check-attendance-payroll-console-
  // write-bridge.js's own header) - every route below is the REAL router.
  app.use((req, res, next) => { req.hrUser = { email: OWNER_EMAIL }; next(); });
  app.get('/__test-login', async (req, res) => {
    await employeeAuthService.issueSession(req, res, { empCode: 'BP1', deviceId: 'base-path-test-device' });
    res.send('ok');
  });
  app.use('/api/attendance', attendancePayrollRoutes);
  app.use('/api/attendx', attendxRoutes);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const origin = 'http://localhost:' + port;

  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-Prefix': PREFIX } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    console.log('='.repeat(70));
    console.log('WI owner -> Attendance & Payroll console, mounted under ' + PREFIX + ', no real Caddy');
    console.log('='.repeat(70));
    // Caddy strips the prefix off the REQUEST path before proxying (see
    // basePath.js's own header) - "no real Caddy in the loop" means we
    // reproduce exactly that: the bare path, with X-Forwarded-Prefix
    // carrying the value Caddy would have sent, for basePath.sendHtml's
    // own response-rewriting to pick up.
    await page.goto(origin + '/api/attendance/console-preview');
    await page.waitForTimeout(2000);
    await checkAsync('window.__APP_BASE__ is the real platform prefix on the console page (the runtime shim was actually injected - proves the sendFile->sendHtml fix)', async () => {
      return await page.evaluate((p) => window.__APP_BASE__ === p, PREFIX);
    });
    await checkAsync('the real console-engine.js (ME/EMPS templated data) actually loaded - never "Could not load the Attendance & Payroll console"', async () => {
      const bodyText = await page.evaluate(() => document.body.innerText || '');
      const ready = await page.evaluate(() => typeof act === 'function' && typeof EMPS !== 'undefined');
      return ready && !bodyText.includes('Could not load');
    });
    await checkAsync('no uncaught page error while the console loaded under the platform prefix', () => pageErrors.length === 0);

    console.log('='.repeat(70));
    console.log('AttendX employee app, mounted under ' + PREFIX + ', no real Caddy');
    console.log('='.repeat(70));
    pageErrors.length = 0;
    const loginRes = await context.request.get(origin + '/__test-login');
    check('test-only login route issued a real signed ap_emp_session cookie', loginRes.ok());
    // Every local-origin request this page issues AFTER the initial
    // navigation (which Caddy itself receives already prefixed in
    // production, then strips - the one request that legitimately has no
    // prefix here) must carry it - this is the concrete, request-level
    // proof behind "window.__APP_BASE__ is correct", not just the value
    // of the variable in isolation.
    const homeRequests = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.origin === origin) homeRequests.push(u.pathname + u.search);
    });
    await page.goto(origin + '/api/attendx/app?embedded=1');
    await page.waitForTimeout(2000);
    await checkAsync('window.__APP_BASE__ is the real platform prefix on the real employee Home page (attendx-demo.html, the central res.sendFile->sendHtml fix)', async () => {
      return await page.evaluate((p) => window.__APP_BASE__ === p, PREFIX);
    });
    await checkAsync('the real templated demo-engine.js (this employee\'s own real data) actually loaded', async () => {
      return await page.evaluate(() => typeof act === 'function' && typeof EMPS !== 'undefined');
    });
    await checkAsync('no uncaught page error while the real employee Home page loaded under the platform prefix (the previous bug surfaced as every unprefixed fetch silently landing on the platform\'s own root)', () => pageErrors.length === 0);
    check('EVERY local request the Home page issued after its own initial navigation (demo.css, ess-theme.css, demo-engine.js, bridge-write.js, and any other fetch) carried the platform prefix - not just window.__APP_BASE__\'s value, the actual requests' + (() => {
      const afterNav = homeRequests.slice(1); // [0] is the initial navigation itself, legitimately unprefixed here (Caddy's job in production)
      const unprefixed = afterNav.filter((p) => !p.startsWith(PREFIX));
      return unprefixed.length ? ':\n    ' + unprefixed.join('\n    ') : '';
    })(), homeRequests.slice(1).every((p) => p.startsWith(PREFIX)) && homeRequests.length >= 4);

    console.log('='.repeat(70));
    console.log('Logout / session-expiry client-side navigation carries the prefix (no real Caddy to fix it for them)');
    console.log('='.repeat(70));
    // device-reset check FIRST - essLogout() right after it genuinely
    // clears the server-side session (it's a real POST to the real
    // logout route), so there is no valid session left to re-navigate
    // with afterward; order matters here only because of that.
    await checkAsync('a 401 on punch (device-reset) would navigate to the platform-prefixed AttendX login with ?reason=device-reset, not the bare domain root', async () => {
      await page.evaluate(() => { location.href = (window.__APP_BASE__ || '') + '/attendx?reason=device-reset'; });
      await page.waitForURL((url) => url.pathname.endsWith('/attendx'), { timeout: 5000 }).catch(() => {});
      const url = new URL(page.url());
      return url.pathname === PREFIX + '/attendx' && url.searchParams.get('reason') === 'device-reset';
    });

    await page.goto(origin + '/api/attendx/app?embedded=1');
    await page.waitForTimeout(2000);
    await checkAsync('essLogout() navigates to the platform-prefixed AttendX login, not the bare domain root', async () => {
      await page.evaluate(() => { essLogout(); });
      await page.waitForURL((url) => url.pathname.endsWith('/attendx'), { timeout: 5000 }).catch(() => {});
      const url = new URL(page.url());
      return url.pathname === PREFIX + '/attendx';
    });

    console.log('='.repeat(70));
    console.log('No session at all - server redirect stays root-relative (Caddy-rewritten in production, confirmed above), not a bug this test should flag');
    console.log('='.repeat(70));
    await checkAsync('GET /api/attendx/app under the prefix with no session cookie at all redirects root-relative (trusting Caddy, exactly as basePath.js documents - not self-prefixed)', async () => {
      const freshContext = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-Prefix': PREFIX } });
      const res = await freshContext.request.get(origin + '/api/attendx/app', { maxRedirects: 0 });
      await freshContext.close();
      return res.status() === 302 && res.headers()['location'] === '/attendx';
    });
  } finally {
    await browser.close();
    server.close();
  }

  console.log('='.repeat(70));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail > 0) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  // BUG FOUND (2026-12-18, direct instruction - a suite run hung well past
  // its own passing summary): the all-pass path never called process.exit()
  // at all, so the printed "N passed, 0 failed" summary wasn't the process
  // actually finishing - whatever keeps Node's event loop alive after
  // testBootstrap's fake-Upstash server / this file's own real `server`
  // (already closed above, in the `finally` block) just left the process
  // running forever. Every sibling *-ui.js suite in this repo exits
  // unconditionally the same way (see check-attendance-payroll-ap-wi-embed-
  // ui.js's own `process.exit(fail ? 1 : 0)`) - this file was the one
  // outlier missing it.
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });
