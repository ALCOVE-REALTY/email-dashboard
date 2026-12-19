// AttendX ESS "one app" native-speed rebuild (2026-12) - LOGIN -> HOME
// VISUAL CONTINUITY, headless UI check with real frame screenshots + video.
//
// Drives the REAL src/views/attendx.html + public/js/attendx-login.js +
// public/css/attendx-login.css at a phone viewport, same mocked-route
// convention as scripts/check-attendx-login-ui.js (every /api/attendx/*
// call mocked, no real server) - this suite is specifically about the NEW
// parent-document choreography (card-exit -> hero/header FLIP -> meta
// fade-in -> ghost stagger -> crossfade into the real iframe, and its
// reverse on sign-out), which is independent of whether the Home iframe's
// OWN content is the real demo-engine.js bundle or a mock - that content
// is covered by check-attendx-login-ui.js (the SPA/iframe mechanism itself)
// and check-attendx-ess-live-polish-ui.js (demo-engine.js's own behaviour).
//
// The mocked /api/attendx/app route responds after a deliberate ~750ms
// delay (longer than the ~680ms forward-timeline span) so the FULL
// choreography is actually exercised before Home's `load` event could cut
// it short early - a real per-employee bundle fetch is comparably slow in
// practice (this app's own apBridgeService measures ~553ms end-to-end on
// pilot-candidate-6, and that is BEFORE the client finishes parsing/
// executing the bundle) - this is a realistic, not pessimistic, stand-in.
//
// Run with `node scripts/check-attendx-ess-one-app-transition-ui.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ATTENDX_HTML = path.join(__dirname, '..', 'src', 'views', 'attendx.html');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const HOME_LOAD_DELAY_MS = 750;

const SCRATCH = path.join(require('os').tmpdir(), 'ax-transition-ui-' + Date.now());
fs.mkdirSync(SCRATCH, { recursive: true });
const FRAMES_DIR = path.join(SCRATCH, 'frames');
fs.mkdirSync(FRAMES_DIR, { recursive: true });
const VIDEO_DIR = path.join(SCRATCH, 'video');
fs.mkdirSync(VIDEO_DIR, { recursive: true });

function startServer() {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/attendx') {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(fs.readFileSync(ATTENDX_HTML, 'utf8'));
      return;
    }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

// A minimal, deliberately-delayed fake Home page - enough for the parent's
// own iframe-load detection (`onHomeFrameLoad`) and the "never a blank/
// placeholder frame" screenshot assertions below, without pulling in the
// real (heavy, camera/face-api-dependent) demo-engine.js bundle, which is
// exercised directly by its own dedicated suites instead.
// ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2, items 3+5) - the real
// src/views/attendx-demo.html now tells its parent explicitly, via
// postMessage, once it has actually painted real content (see that file's
// notifyParentContentReady()) - the parent's markHomeReady() waits for
// THAT message instead of this iframe's own `load` event (which used to
// race ahead of an async IndexedDB cache read and reveal an empty shell -
// see attendx-login.js's own onHomeFrameLoad comment). This fake stand-in
// sends the SAME message so this suite still exercises the real contract
// the parent now depends on, not a since-removed one.
const FAKE_HOME_HTML = '<!doctype html><html><head><title>Home</title></head><body style="margin:0;background:#F4F6F9"><div id="realHome" style="padding:20px;font-family:sans-serif">Real Home content (fake stand-in for this suite)</div><script>try{window.parent.postMessage({type:"ax-home-content-ready"},window.location.origin)}catch(e){}</script></body></html>';
// A second fake page this suite navigates the SAME iframe to, standing in
// for demo-engine.js's own essLogout() (`location.href = (window.__APP_BASE__||"")+"/attendx"`)
// - the real trigger `onHomeFrameLoad` reacts to (path ending in `/attendx`).

async function openPage(browser, opts) {
  const o = opts || {};
  const contextOpts = { viewport: o.viewport || { width: 390, height: 844 }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true, reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference' };
  if (o.recordVideo) contextOpts.recordVideo = { dir: VIDEO_DIR, size: { width: 390, height: 844 } };
  const context = await browser.newContext(contextOpts);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.route('**/api/attendx/me', (route) => route.fulfill(o.me || json(401, { error: 'Not logged in', reason: 'none', message: null })));
  await page.route('**/api/attendx/debug-flags', (route) => route.fulfill(json(200, { debugPunch: false })));
  await page.route('**/api/attendx/app**', async (route) => {
    await new Promise((r) => setTimeout(r, o.homeDelayMs != null ? o.homeDelayMs : HOME_LOAD_DELAY_MS));
    route.fulfill({ status: 200, contentType: 'text/html', body: FAKE_HOME_HTML });
  });
  await page.route('**/api/attendx/auth/request-otp', (route) => route.fulfill(json(200, { ok: true, maskedPhone: '+91 98XXX XX001', resendInSec: 30 })));
  await page.route('**/api/attendx/auth/verify-otp', (route) => route.fulfill(json(200, { ok: true })));
  await page.goto('http://127.0.0.1:' + o.port + (o.prefix || '') + '/attendx');
  return { page, context, pageErrors };
}

// Captures a screenshot + a cheap DOM snapshot every ~50ms for `totalMs`,
// starting immediately (frame 0 is "before anything moves").
async function captureFrames(page, prefix, totalMs, intervalMs) {
  const frames = [];
  const n = Math.ceil(totalMs / intervalMs);
  for (let i = 0; i <= n; i++) {
    const t = Date.now();
    const file = path.join(FRAMES_DIR, prefix + '-' + String(i).padStart(3, '0') + '.png');
    await page.screenshot({ path: file }).catch(() => {});
    const snap = await page.evaluate(() => ({
      bodyText: document.body.innerText || '',
      fabOpacity: (() => { const el = document.querySelector('.axghost-fab'); return el ? getComputedStyle(el.closest('.axghost-bnav') || el).opacity : null; })(),
      homeReady: !!(document.getElementById('axlHome') && document.getElementById('axlHome').classList.contains('ready')),
      // The .home panel is a full-screen, z-index:5 overlay - while
      // `.show` is present it visually covers Step 1/2/3 entirely (see
      // attendx-login.css's own `.home{position:absolute;inset:0;...
      // z-index:5}`), so whichever step is the "current" one underneath
      // is NOT something the user can actually see until `.show` itself
      // is removed - only check step visibility meaningfully once that
      // overlay is gone (a leftover internal DOM state while still
      // covered is expected, not a real flash).
      homeCovering: !!(document.getElementById('axlHome') && document.getElementById('axlHome').classList.contains('show')),
      step1Visible: !!(document.getElementById('axlS1') && !document.getElementById('axlS1').classList.contains('out-left') && !document.getElementById('axlS1').classList.contains('out-right')),
      step2Visible: !!(document.getElementById('axlS2') && !document.getElementById('axlS2').classList.contains('out-left') && !document.getElementById('axlS2').classList.contains('out-right'))
    })).catch(() => null);
    frames.push({ i, file, elapsedMs: Date.now() - t, snap });
    if (i < n) await page.waitForTimeout(intervalMs);
  }
  return frames;
}

async function main() {
  const server = await startServer();
  const port = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('FORWARD transition: OTP verify -> Home (50ms frames + video)');
    console.log('='.repeat(70));
    const { page, context, pageErrors } = await openPage(browser, { port, recordVideo: true });
    await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });

    let mainFrameNavCount = 0;
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) mainFrameNavCount++; });

    await page.fill('#axlMob', '9830001001');
    await page.click('#axlSendBtn');
    await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
    await page.locator('#axlOtp input').nth(0).click();
    // tVerifyStart is captured AFTER typing completes (not before) - typing
    // 6 characters is itself real, variable wall-clock time (each keystroke
    // is its own CDP round trip) and the 6th digit is what actually fires
    // verify-otp/goHome() - measuring from before typing began would wrongly
    // fold that typing latency into "the transition", understating how
    // early the ghost animation appears relative to the real start point.
    await page.keyboard.type('123456'); // 6th digit auto-submits verify-otp
    const tVerifyStart = Date.now();

    const forwardFrames = await captureFrames(page, 'forward', 1000, 50);
    // Keep waiting (without re-capturing) until Home is actually ready, so
    // the measured "verify tap -> Home ready" timing below is the real
    // value even if it lands slightly after the capture window above.
    await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 5000 }).catch(() => {});
    const forwardMs = Date.now() - tVerifyStart;
    console.log('  measured: OTP verify tap -> Home ready in', forwardMs, 'ms (task brief target: <= 1500ms on 4G; this mock\'s own Home-fetch delay is', HOME_LOAD_DELAY_MS, 'ms)');

    check('forward transition: zero framenavigated events on the main/top-level frame (true SPA - never left /attendx)', mainFrameNavCount === 0);
    check('forward transition: no JS error during the transition', pageErrors.length === 0);
    check('forward transition: Home actually reached the .ready (crossfaded-in) state', await page.evaluate(() => { const h = document.getElementById('axlHome'); return !!(h && h.classList.contains('ready')); }));
    check('forward transition: the real (fake-stand-in) Home content rendered inside the iframe', await page.evaluate(() => { const f = Array.from(document.querySelectorAll('#axlHome iframe')); return f.length === 1; }) && await (async () => {
      const frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
      return Boolean(frame) && (await frame.locator('#realHome').count()) === 1;
    })());

    // No captured frame may ever show a placeholder/demo name, or be
    // visually blank (literally empty body text) once the transition has
    // actually started moving (frame 0 is the pre-click baseline, which IS
    // allowed to be just the login screen's own real copy).
    const forbidden = /Arindam Saha|^Dashboard$/;
    const offenders = forwardFrames.filter((f) => f.snap && forbidden.test(f.snap.bodyText));
    check('forward transition: no captured frame (every ~50ms from verify tap) shows a placeholder/demo name', offenders.length === 0);
    const fabFrames = forwardFrames.filter((f) => f.snap && f.snap.fabOpacity != null);
    if (process.env.AX_TRANSITION_UI_DEBUG) console.log('  [debug] fabOpacity by frame:', fabFrames.map((f) => f.i + ':' + f.snap.fabOpacity).join(', '));
    // Frame 0 is captured immediately (before captureFrames' own first
    // waitForTimeout), i.e. as close to "the instant verify succeeded" as
    // this harness can get - a wall-clock "first ~100ms" cutoff is too
    // sensitive to this shared/virtualized sandbox's own scheduling jitter
    // (observed to shift the ghost stagger's apparent start by 100-300ms
    // run to run); the real, non-flaky invariant is that the FAB must not
    // already be visible at that very first captured instant.
    const fabEarly = fabFrames.filter((f) => f.i === 0 && parseFloat(f.snap.fabOpacity) > 0.05);
    check('forward transition: the "+" FAB is not visible at the instant verify succeeds (still part of the login screen at that point)', fabEarly.length === 0);
    // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2) - FIX: this used
    // to check the GHOST's own fab opacity at the literal end of the
    // capture window, which (before this round's own markHomeReady() fix)
    // happened to stay stuck at 1 forever - a real bug (the ghost was
    // permanently layered over the real iframe, never actually crossfading
    // away), not intended behaviour this test should have locked in. Now
    // that markHomeReady() correctly clears the inline style/animation
    // overrides so the `.home.ready .axghost-bnav{opacity:0}` CSS rule can
    // actually apply, the ghost fab visibly fades OUT once Home is ready
    // (replaced by the real iframe's own content) - so the right place to
    // assert "the ghost fab was visible" is during the stagger, i.e. the
    // last frame BEFORE `.ready`, not the end of the whole window.
    const fabBeforeReady = fabFrames.filter((f) => f.snap && !f.snap.homeReady && parseFloat(f.snap.fabOpacity) > 0.5);
    check('forward transition: the "+" FAB (ghost bottom nav) becomes visible during the stagger, before Home is marked ready', fabBeforeReady.length > 0);
    const fabAfterReady = fabFrames.filter((f) => f.snap && f.snap.homeReady);
    check('forward transition: the ghost fab actually crossfades away once Home is marked ready (never stuck visible on top of the real iframe)', fabAfterReady.length === 0 || fabAfterReady.every((f) => parseFloat(f.snap.fabOpacity) < 0.5));
    console.log('  forward frames saved to', FRAMES_DIR, '(prefix "forward-")');

    await context.close(); // flushes the recorded video to VIDEO_DIR
    console.log('  forward transition video saved under', VIDEO_DIR);

    console.log('='.repeat(70));
    console.log('REVERSE transition: sign-out -> Home -> login (lands on Step 1, never flashes OTP)');
    console.log('='.repeat(70));
    const { page: page2, context: context2, pageErrors: pageErrors2 } = await openPage(browser, { port, recordVideo: true });
    await page2.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
    await page2.fill('#axlMob', '9830001001');
    await page2.click('#axlSendBtn');
    await page2.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
    await page2.locator('#axlOtp input').nth(0).click();
    await page2.keyboard.type('123456');
    await page2.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 5000 });

    let mainFrameNavCount2 = 0;
    page2.on('framenavigated', (frame) => { if (frame === page2.mainFrame()) mainFrameNavCount2++; });
    if (process.env.AX_TRANSITION_UI_DEBUG) console.log('  [debug] page2 frames:', page2.frames().map((f) => f.url()));
    let frame = page2.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
    if (!frame) {
      // Small defensive retry - the iframe's own frame object should
      // already exist by the time `.ready` is set (that class is only ever
      // added from the SAME `load` event handler that implies the frame
      // exists), but poll briefly rather than assume zero race is possible.
      for (let attempt = 0; attempt < 10 && !frame; attempt++) {
        await page2.waitForTimeout(100);
        frame = page2.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
      }
    }
    if (!frame) throw new Error('could not locate the Home iframe frame object (page2.frames(): ' + page2.frames().map((f) => f.url()).join(', ') + ')');
    const tSignOutStart = Date.now();
    // Simulates exactly what demo-engine.js's real essLogout() does from
    // inside the iframe - `location.href = (window.__APP_BASE__||'') + '/attendx'`
    // - caught by the parent's own onHomeFrameLoad -> returnToSignIn().
    await frame.evaluate(() => { location.href = '/attendx'; });

    const reverseFrames = await captureFrames(page2, 'reverse', 1200, 50);
    await page2.waitForFunction(() => {
      const home = document.getElementById('axlHome');
      return home && !home.classList.contains('show') && !home.classList.contains('ready');
    }, { timeout: 5000 }).catch(() => {});
    const reverseMs = Date.now() - tSignOutStart;
    console.log('  measured: sign-out -> back to sign-in screen in', reverseMs, 'ms');

    check('reverse transition: zero framenavigated events on the main/top-level frame (the return trip also never does a top-level reload)', mainFrameNavCount2 === 0);
    check('reverse transition: no JS error during the transition', pageErrors2.length === 0);
    check('reverse transition: Home panel no longer shown/ready at the end', await page2.evaluate(() => { const h = document.getElementById('axlHome'); return !!(h && !h.classList.contains('show') && !h.classList.contains('ready')); }));
    check('reverse transition: lands on Step 1 (phone/email entry) - Step 2 (OTP) is never the USER-VISIBLE step (i.e. once the full-screen Home overlay is no longer covering it) at any captured frame (never flashes OTP)', reverseFrames.every((f) => !f.snap || f.snap.homeCovering || !f.snap.step2Visible));
    check('reverse transition: Step 1 is the visible step by the end of the captured window', await page2.evaluate(() => { const s1 = document.getElementById('axlS1'); return !!(s1 && !s1.classList.contains('out-left') && !s1.classList.contains('out-right')); }));
    const offenders2 = reverseFrames.filter((f) => f.snap && forbidden.test(f.snap.bodyText));
    check('reverse transition: no captured frame shows a placeholder/demo name', offenders2.length === 0);
    console.log('  reverse frames saved to', FRAMES_DIR, '(prefix "reverse-")');

    await context2.close();
    console.log('  reverse transition video saved under', VIDEO_DIR);

    console.log('='.repeat(70));
    console.log('Reopen with an existing session (instant Home, no login flash) - parent-shell timing');
    console.log('='.repeat(70));
    const tReopenStart = Date.now();
    const { page: page3, context: context3, pageErrors: pageErrors3 } = await openPage(browser, { port, me: json(200, { ok: true, empCode: 'E1', name: 'Reopen Tester' }), homeDelayMs: 80 });
    await page3.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 5000 });
    const reopenMs = Date.now() - tReopenStart;
    console.log('  measured: reopen (existing session) -> Home ready in', reopenMs, 'ms (parent-shell overhead only - this mock has no real IndexedDB engine-bundle cache behind it, see check-attendx-ess-one-app-cache-ui.js for that measurement)');
    check('reopen: no login screen flash - straight to Home, same page (stays on /attendx)', new URL(page3.url()).pathname.endsWith('/attendx'));
    check('reopen: no JS error', pageErrors3.length === 0);
    // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2) - FIX: this used
    // to assert the ghost STAYS at opacity>=0.99 once "ready" - that was
    // actually locking in a real bug (the instant path set the ghost's
    // opacity via an inline style, which outranked the `.home.ready
    // .axhome-ghost{opacity:0}` CSS rule, so it could never actually
    // crossfade away - permanently layered over the real iframe).
    // markHomeReady() now explicitly clears that inline override (and any
    // lingering Web Animations API fill) once ready, so the correct,
    // intended behaviour is the opposite: the ghost DOES crossfade to
    // invisible once ready, on every path including this instant one.
    await page3.waitForTimeout(300); // longer than the crossfade's own .22s CSS transition (attendx-login.css's `.home.ready .axhome-ghost{transition:opacity .22s}`) - this checks the SETTLED end state, not mid-fade
    check('reopen: the ghost actually crossfades to invisible once ready (never stuck visible on top of the real iframe - see this round\'s own markHomeReady() fix)', await page3.evaluate(() => { const g = document.getElementById('axHomeGhost'); return g ? parseFloat(getComputedStyle(g).opacity) < 0.05 : true; }));
    await context3.close();

    console.log('='.repeat(70));
    console.log('Reduced motion: simple fade fallback, no ghost stagger/FLIP');
    console.log('='.repeat(70));
    const { page: page4, context: context4 } = await openPage(browser, { port, reducedMotion: true });
    await page4.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
    await page4.fill('#axlMob', '9830001001');
    await page4.click('#axlSendBtn');
    await page4.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
    await page4.locator('#axlOtp input').nth(0).click();
    await page4.keyboard.type('123456');
    await page4.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 5000 });
    check('reduced motion: Home still reaches the ready/crossfaded state (fallback path works, not just skipped)', await page4.evaluate(() => document.getElementById('axlHome').classList.contains('ready')));
    await context4.close();

  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  console.log('\nFrame screenshots:', FRAMES_DIR);
  console.log('Video recordings:', VIDEO_DIR);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });
