// ESS FIX ROUND 2 - NO-SCREENSHOT diagnostic (2026-12, direct instruction
// from the Owner, relayed by the coordinating session). Purpose: separate
// genuine product timing/blank-paint issues from the main frame-strip
// suite's OWN measurement overhead (continuous 50ms screenshot capture
// competing for the same CPU/render thread).
//
// Two measurements, NEITHER of which ever takes a screenshot:
//
// 1) OTP verify -> Home timing, via performance.mark() INSIDE the page
//    itself (not Node-side Date.now() + a CDP round trip) - marks
//    'ax-data-ready' the instant the real `ax-home-content-ready` message
//    arrives, and 'ax-home-visible' the instant #axlHome gains the
//    `.ready` class (via a MutationObserver - itself a cheap, standard
//    browser primitive, not a screenshot). Run 10 times (each a REAL,
//    fresh OTP sign-in against the real server), reports median + max.
//
// 2) Logout blank-paint check, via requestAnimationFrame - logs the
//    computed background colour + DOM/opacity state of #axlHome and its
//    children at EVERY animation frame from the instant Logout is tapped
//    through the reverse transition settling, entirely in-page (no
//    screenshots at all). A "blank paint" is a sampled frame where
//    #axlHome is still shown (covering the screen) but NOTHING with real
//    visible content (the iframe, the ghost stand-in, or the "Logged in
//    as" meta) is actually visible on top of it - i.e. the panel's own
//    flat background colour is literally all that's on screen. Run 10
//    times; ALSO saves 3 real screenshots (immediately-before,
//    immediately-after-trigger, and +50ms) on run #1 only, for direct
//    visual inspection (PNG paths printed).
//
// Run with `node scripts/check-attendx-ess-fix-round-2-nocapture-diag.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PREFIX = '/p/workforce-intelligence';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const RUNS = 10;
// CPU throttle (direct instruction) - e.g. AX_DIAG_CPU_THROTTLE=4 simulates
// a slow Android device the same way Chrome DevTools' own "4x slowdown"
// preset does (CDP Emulation.setCPUThrottlingRate).
const CPU_THROTTLE_RATE = process.env.AX_DIAG_CPU_THROTTLE ? Number(process.env.AX_DIAG_CPU_THROTTLE) : 1;
const PNG_DIR = process.env.AX_DIAG_PNG_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-2-nocapture-diag-' + Date.now());
fs.mkdirSync(PNG_DIR, { recursive: true });

async function buildApp() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.NODE_ENV = 'production';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-2-diag-secret';
  delete process.env.AP_PILOT_MODE;
  delete process.env.AP_PILOT_EMPLOYEES;
  delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.AP_DEBUG_PUNCH = '';

  const FAKE_EMPLOYEES = Array.from({ length: RUNS + 2 }, (_, i) => ({
    employeeId: 'DG' + (i + 1),
    name: 'Diag Tester ' + (i + 1),
    status: 'ACTIVE',
    contactNumber: '98300088' + String(i + 1).padStart(2, '0')
  }));
  let nextEmpIdx = 0;
  function nextEmployeePhone() { return FAKE_EMPLOYEES[nextEmpIdx++].contactNumber; }
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES });

  const otpProviderService = require('../src/attendancePayroll/otpProviderService');
  let lastOtpCode = null;
  otpProviderService.sendOtp = async (phone, code) => { lastOtpCode = code; return { ok: true }; };

  const attendxRoutes = require('../src/attendxRoutes');
  const basePath = require('../src/basePath');
  const assetVersions = require('../src/assetVersions');

  const app = express();
  app.use((req, res, next) => {
    if (req.url === PREFIX || req.url.startsWith(PREFIX + '/') || req.url.startsWith(PREFIX + '?')) req.url = req.url.slice(PREFIX.length) || '/';
    next();
  });
  app.use(express.json());
  app.use('/css', express.static(path.join(ROOT, 'public', 'css')));
  app.use('/js', express.static(path.join(ROOT, 'public', 'js')));
  app.use('/fonts', express.static(path.join(ROOT, 'public', 'fonts')));
  app.use('/img', express.static(path.join(ROOT, 'public', 'img')));
  app.use('/attendx-demo', express.static(path.join(ROOT, 'public', 'attendx-demo')));
  app.get('/attendx', (req, res) => { res.set('Cache-Control', 'no-store'); basePath.sendHtml(req, res, path.join(ROOT, 'src', 'views', 'attendx.html'), assetVersions.rewriteAssetVersions); });
  app.use('/api/attendx', attendxRoutes);

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, port: server.address().port, getLastOtpCode: () => lastOtpCode, nextEmployeePhone };
}

async function freshSignIn(browser, port, nextEmployeePhone, getLastOtpCode, cpuThrottleRate) {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  if (cpuThrottleRate && cpuThrottleRate > 1) {
    // Simulates a slow Android device (direct instruction) - CDP's own CPU
    // throttle slows down JS execution/compositing uniformly, same as
    // Chrome DevTools' "4x slowdown" preset. performance.now() itself
    // keeps returning real wall-clock time regardless (it is NOT scaled by
    // this), so every mark/measurement below is still a genuine, accurate
    // duration - only the underlying work takes longer to actually run.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottleRate });
  }

  // In-page instrumentation installed BEFORE navigation even starts, so
  // no 'ax-home-content-ready' message can possibly be missed.
  await page.addInitScript(() => {
    window.__axMarks = {};
    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'ax-home-content-ready' && !window.__axMarks.dataReady) {
        window.__axMarks.dataReady = performance.now();
      }
    });
    const armObserver = () => {
      const home = document.getElementById('axlHome');
      if (!home) { requestAnimationFrame(armObserver); return; }
      new MutationObserver(() => {
        if (home.classList.contains('show') && !window.__axMarks.homeShowStarted) {
          window.__axMarks.homeShowStarted = performance.now(); // playForwardTransition() just began (the checkmark's 200ms wait just elapsed)
        }
        if (home.classList.contains('ready') && !window.__axMarks.homeVisible) {
          window.__axMarks.homeVisible = performance.now(); // onDone fired - the ~680ms choreography just finished
        }
      }).observe(home, { attributes: true, attributeFilter: ['class'] });
      const verBtn = document.getElementById('axlVerBtn');
      if (verBtn) {
        new MutationObserver(() => {
          if (verBtn.querySelector('.tick') && !window.__axMarks.tickShown) {
            window.__axMarks.tickShown = performance.now(); // Promise.all([namePromise, contentReadyPromise]) just resolved
          }
        }).observe(verBtn, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', armObserver);
    else armObserver();
  });

  await page.goto('http://127.0.0.1:' + port + PREFIX + '/attendx');
  await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
  await page.fill('#axlMob', nextEmployeePhone());
  await page.click('#axlSendBtn');
  await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
  const code = getLastOtpCode();
  await page.locator('#axlOtp input').nth(0).click();
  await page.keyboard.type(code);
  await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 8000 });
  await page.waitForTimeout(50); // let the MutationObserver's own microtask settle before reading marks
  const marks = await page.evaluate(() => window.__axMarks);
  const dataReadyToVisibleMs = (marks.dataReady != null && marks.homeVisible != null) ? (marks.homeVisible - marks.dataReady) : null;
  const breakdown = (marks.dataReady != null) ? {
    dataReadyToTick: marks.tickShown != null ? +(marks.tickShown - marks.dataReady).toFixed(1) : null, // namePromise's own real latency beyond data-ready (the gap before Promise.all resolves)
    tickToShowStart: (marks.tickShown != null && marks.homeShowStarted != null) ? +(marks.homeShowStarted - marks.tickShown).toFixed(1) : null, // the deliberate ~200ms checkmark pause
    showStartToVisible: (marks.homeShowStarted != null && marks.homeVisible != null) ? +(marks.homeVisible - marks.homeShowStarted).toFixed(1) : null // the ~680ms choreography itself
  } : null;

  return { context, page, pageErrors, dataReadyToVisibleMs, breakdown };
}

async function logoutBlankPaintCheck(page, saveScreenshots) {
  let frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
  for (let attempt = 0; attempt < 10 && !frame; attempt++) { await page.waitForTimeout(100); frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url())); }
  if (!frame) throw new Error('could not locate the Home iframe frame object');
  await frame.waitForFunction(() => typeof essLogout === 'function', { timeout: 5000 }).catch(() => {});

  // Arm the rAF sampler in the PARENT page - entirely in-page, no
  // screenshots. Logs #axlHome's own effective visible state at every
  // real paint for ~1.3s (80 frames @ ~60fps), starting from the moment
  // this is armed (BEFORE the logout tap, so frame 0 of the log is the
  // real "before" baseline, not a race against the trigger).
  await page.evaluate(() => {
    window.__axRafLog = [];
    const home = document.getElementById('axlHome');
    const ghost = document.getElementById('axHomeGhost');
    const ghostBnav = document.getElementById('axGhostBnav');
    const meta = document.getElementById('axHdrMeta');
    let n = 0;
    function tick() {
      const ifr = home.querySelector('iframe');
      const ifrCs = ifr ? getComputedStyle(ifr) : null;
      const ifrOpacity = ifrCs ? parseFloat(ifrCs.opacity) : 0;
      const ifrVisibility = ifrCs ? ifrCs.visibility : 'n/a';
      const ghostOpacity = ghost ? parseFloat(getComputedStyle(ghost).opacity) : 0;
      const bnavOpacity = ghostBnav ? parseFloat(getComputedStyle(ghostBnav).opacity) : 0;
      const metaOpacity = meta ? parseFloat(getComputedStyle(meta).opacity) : 0;
      const homeShown = home.classList.contains('show');
      const iframeVisible = !!ifr && ifrVisibility !== 'hidden' && ifrOpacity > 0.05;
      // BUG FOUND IN THIS DIAGNOSTIC ITSELF, CORRECTED (2026-12): meta
      // (#axHdrMeta) lives OUTSIDE #axlHome (it's part of the header/
      // .brand, a DOM sibling) - it is only ever actually PAINT-VISIBLE to
      // the user while #axlHome is NOT covering it (#axlHome is a
      // z-index:5, position:absolute;inset:0 overlay spanning the WHOLE
      // phone box, including wherever the header sits, regardless of DOM
      // nesting). The first version of this check wrongly counted meta's
      // own opacity as proof of "something visible" even while #axlHome
      // was still fully covering the screen - a real screenshot taken at
      // the same instant proved this wrong (genuinely blank, nothing of
      // meta visible at all) - so meta only counts here once #axlHome
      // itself is no longer shown.
      const anythingVisible = (homeShown && (iframeVisible || ghostOpacity > 0.05 || bnavOpacity > 0.05)) || (!homeShown && metaOpacity > 0.05);
      window.__axRafLog.push({
        t: performance.now(), homeShown, iframeVisible, ifrOpacity, ifrVisibility,
        ghostOpacity, bnavOpacity, metaOpacity,
        isBlankPaint: homeShown && !anythingVisible
      });
      n++;
      if (n < 90) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });

  if (saveScreenshots) await page.screenshot({ path: path.join(PNG_DIR, 'run1-A-before-logout.png') }).catch(() => {});
  await frame.evaluate(() => { essLogout(); });
  if (saveScreenshots) {
    await page.screenshot({ path: path.join(PNG_DIR, 'run1-B-immediately-after-trigger.png') }).catch(() => {});
    await page.waitForTimeout(50);
    await page.screenshot({ path: path.join(PNG_DIR, 'run1-C-plus50ms.png') }).catch(() => {});
  }
  await page.waitForTimeout(1500); // let the rAF sampler finish its full window
  const rafLog = await page.evaluate(() => window.__axRafLog);
  const blankFrames = rafLog.filter((f) => f.isBlankPaint);
  return { rafLog, blankFrames };
}

async function main() {
  const { server, port, getLastOtpCode, nextEmployeePhone } = await buildApp();
  const browser = await chromium.launch();
  const otpTimings = [];
  let anyBlankEver = false;
  let firstBlankDetail = null;
  try {
    for (let i = 0; i < RUNS; i++) {
      const { context, page, pageErrors, dataReadyToVisibleMs, breakdown } = await freshSignIn(browser, port, nextEmployeePhone, getLastOtpCode, CPU_THROTTLE_RATE);
      otpTimings.push(dataReadyToVisibleMs);
      console.log('run ' + (i + 1) + ': data-ready -> Home fully visible (performance.mark, NO screenshots) = ' + dataReadyToVisibleMs + 'ms' + (pageErrors.length ? '  [page errors: ' + pageErrors.join('; ') + ']' : ''));
      if (breakdown) console.log('  breakdown: data-ready->checkmark(namePromise latency)=' + breakdown.dataReadyToTick + 'ms, checkmark->transition-start(~200ms pause)=' + breakdown.tickToShowStart + 'ms, transition-start->visible(~680ms choreography)=' + breakdown.showStartToVisible + 'ms');

      const { blankFrames, rafLog } = await logoutBlankPaintCheck(page, i === 0);
      if (blankFrames.length) {
        anyBlankEver = true;
        if (!firstBlankDetail) firstBlankDetail = { run: i + 1, blankFrames, rafLog };
        console.log('  run ' + (i + 1) + ' LOGOUT: ' + blankFrames.length + ' blank-paint frame(s) out of ' + rafLog.length + ' sampled - FIRST at t=' + blankFrames[0].t.toFixed(1) + 'ms, state=' + JSON.stringify(blankFrames[0]));
      } else {
        console.log('  run ' + (i + 1) + ' LOGOUT: 0 blank-paint frames out of ' + rafLog.length + ' sampled - never a frame with nothing visible on top of #axlHome');
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  const valid = otpTimings.filter((t) => t != null);
  const sorted = valid.slice().sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  const max = sorted.length ? sorted[sorted.length - 1] : null;

  console.log('\n' + '='.repeat(70));
  console.log('SUMMARY (performance.mark only, zero screenshot capture during either measurement' + (CPU_THROTTLE_RATE > 1 ? ', CPU throttled ' + CPU_THROTTLE_RATE + 'x' : '') + ')');
  console.log('='.repeat(70));
  console.log('OTP->Home data-ready -> Home-fully-visible, ' + RUNS + ' runs: ' + valid.join(', ') + ' ms');
  console.log('  median = ' + median + 'ms, max = ' + max + 'ms  (bound: <= 900ms' + (CPU_THROTTLE_RATE > 1 ? ' - NOT enforced under throttle, per direct instruction: a slow device genuinely taking longer is expected and fine; what matters under throttle is "no jump/blank frame", not this number' : '') + ')');
  if (CPU_THROTTLE_RATE <= 1) {
    console.log('  ' + (max != null && max <= 900 ? 'PASS - max is within bound' : 'STILL OVER BOUND even with zero screenshot overhead - this is a genuine timing issue, not capture noise'));
  } else {
    console.log('  (reported for visibility only, bound not applied under throttle)');
  }
  console.log('Logout blank-paint check, ' + RUNS + ' runs (requestAnimationFrame sampling, zero screenshot capture): ' + (anyBlankEver ? 'BLANK PAINT DETECTED at least once - CONFIRMED REAL BUG' : 'never once blank across all ' + RUNS + ' runs'));
  if (firstBlankDetail) {
    console.log('\nFirst blank-paint detail (run ' + firstBlankDetail.run + '):');
    console.log(JSON.stringify(firstBlankDetail.blankFrames, null, 1));
  }
  console.log('\nScreenshots (run 1 only): ' + PNG_DIR);
  const boundApplies = CPU_THROTTLE_RATE <= 1;
  process.exit(anyBlankEver || (boundApplies && max != null && max > 900) ? 1 : 0);
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });
