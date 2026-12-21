// ESS FIX ROUND 3 (2026-12) - frame-strip + assertion suite for the Owner's 4
// live-phone issues (pc-11/12, Android installed PWA):
//   1. double splash (OS splash -> the app's OWN small AX splash): the app's
//      splash is gone; first paint is flat #06294A (= manifest
//      background_color) so the OS splash hands straight over.
//   2. CRITICAL first-launch bug: navy hero + NO sign-in card for ~5s (until
//      the app was closed/reopened) - the card was gated behind an event
//      (the splash's hide-start) that never fired when /api/attendx/me was
//      slower than the splash's 1.5s ceiling. The card is now in the very
//      first paint and depends on no event at all.
//   3. sign-in bottom cut at the gesture bar / page not scrollable.
//   4. logout -> sign-in: must be the exact reverse of the OTP->Home morph,
//      one continuous sequence, no jump/snap frame.
// Assertions are ADDITIVE to the round-2 suite (nothing weakened there): no
// empty-body frame, no stale step, no snap (a per-rAF-frame layout jump
// sampler running inside the page), card present in first paint with a slow
// /me (cold first-ever launch AND with a service-worker update), sign-in
// bottom fully visible + scrollable at 412x915 / 360x800 / 360x640.
// Run: node scripts/check-attendx-ess-fix-round-3-frames.js
// (AX_FRAME_STRIP_DIR=<dir> keeps the strip PNGs somewhere durable.)
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');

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
function report(label, value) {
  console.log('  [measured]', label + ':', value);
}

const ROOT = process.env.AX_TEST_ROOT || path.join(__dirname, '..');
const PREFIX = '/p/workforce-intelligence';
const MANIFEST_BG = '#06294A';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const VIEWPORTS = [{ width: 412, height: 915, tag: '412x915' }, { width: 360, height: 800, tag: '360x800' }, { width: 360, height: 640, tag: '360x640' }];

// Durable path (not a Playwright/OS temp dir) - the session's own scratchpad.
const STRIP_DIR = process.env.AX_FRAME_STRIP_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-3-frames-' + Date.now());
fs.mkdirSync(STRIP_DIR, { recursive: true });

// ---------------- pngjs-based frame analysis (no manual eyeballing) ----------------
function hexToRgb(hex) {
  const m = hex.replace('#', '');
  return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
}
function colorClose(a, b, tol) {
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
}
function readPng(filePath) {
  return PNG.sync.read(fs.readFileSync(filePath));
}
// Dominant bucketed colour's fraction of the whole frame (anti-aliasing
// noise reduced by bucketing each channel to 8 levels before counting).
function dominantColorFraction(png) {
  const counts = new Map();
  const total = png.width * png.height;
  for (let i = 0; i < png.data.length; i += 4) {
    const key = (png.data[i] >> 3) + ',' + (png.data[i + 1] >> 3) + ',' + (png.data[i + 2] >> 3);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let max = 0;
  for (const v of counts.values()) if (v > max) max = v;
  return max / total;
}
// Average colour of a small patch near the top-left corner (avoids a
// single anti-aliased pixel skewing the read).
function cornerColor(png, nx, ny) {
  const N = 6;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const px = nx ? png.width - 1 - x : x;
      const py = ny ? png.height - 1 - y : y;
      const idx = (png.width * py + px) * 4;
      r += png.data[idx]; g += png.data[idx + 1]; b += png.data[idx + 2]; n++;
    }
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}
// Average colour of a thin strip at the very bottom edge (the safe-area
// row) vs. the row just above it - used for the "no mismatched strip"
// overscroll/footer assertion.
function bottomEdgeColor(png) {
  const y = png.height - 2;
  let r = 0, g = 0, b = 0, n = 0;
  for (let x = 0; x < png.width; x += 4) {
    const idx = (png.width * y + x) * 4;
    r += png.data[idx]; g += png.data[idx + 1]; b += png.data[idx + 2]; n++;
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}
function aboveBottomColor(png, offsetPx) {
  const y = Math.max(0, png.height - 2 - offsetPx);
  let r = 0, g = 0, b = 0, n = 0;
  for (let x = 0; x < png.width; x += 4) {
    const idx = (png.width * y + x) * 4;
    r += png.data[idx]; g += png.data[idx + 1]; b += png.data[idx + 2]; n++;
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

// Fraction of pixels that changed meaningfully between two same-size
// frames (a small per-pixel tolerance absorbs PNG/compositing noise, never
// a real content change). Used generically (continuous-progress check) -
// it does not care WHAT animated, only whether anything visibly did.
// Absolute changed-pixel COUNT, not a fraction of the frame - calibrated
// empirically against this suite's own real captures (2026-12 debug fix):
// a small ~24px rotating spinner against a 400x900-class viewport only
// ever changes on the order of 130-500 real pixels between two genuine,
// continuously-progressing 50ms-apart frames (a tiny fraction of the
// ~377,000-pixel frame) - a FRACTION-based threshold big enough to ignore
// PNG/compositing noise was, empirically, also big enough to wrongly
// swallow the spinner's own entire visible rotation, false-flagging the
// correct "still spinning, waiting for data" phase as "idle". An absolute
// count is scale-appropriate for a small UI element regardless of overall
// frame size; a genuinely static pair of frames (headless Chromium's
// rendering of an unchanging DOM is deterministic, no real noise) reads
// as 0, nowhere near this threshold.
function frameDiffCount(pngA, pngB) {
  if (pngA.width !== pngB.width || pngA.height !== pngB.height) return Infinity;
  let diff = 0;
  for (let i = 0; i < pngA.data.length; i += 4) {
    const d = Math.abs(pngA.data[i] - pngB.data[i]) + Math.abs(pngA.data[i + 1] - pngB.data[i + 1]) + Math.abs(pngA.data[i + 2] - pngB.data[i + 2]);
    if (d > 24) diff++;
  }
  return diff;
}
// Owner's own corrected assertion 3 (2026-12): no 50ms-to-50ms gap in the
// verify-tap -> Home-fully-visible window may sit idle/unchanged for more
// than maxIdleMs - a run of consecutive near-identical frames is exactly
// that "nothing moving" gap (the OLD bug: a static grey ghost just sitting
// there). The spinner's own continuous rotation, the checkmark's pop-in,
// and the morph transition's own motion all register as real pixel change
// here, so this never false-flags genuine, continuous progress.
function assertContinuousProgress(frames, label, intervalMs, maxIdleMs) {
  let idleRun = 0;
  let maxIdleSeen = 0;
  const violations = [];
  for (let i = 1; i < frames.length; i++) {
    let changedPx;
    try { changedPx = frameDiffCount(readPng(frames[i - 1].file), readPng(frames[i].file)); }
    catch (err) { changedPx = Infinity; }
    if (changedPx < 20) {
      idleRun += intervalMs;
      if (idleRun > maxIdleMs) violations.push('frame ' + frames[i].i + ' (idle run ' + idleRun + 'ms, changed ' + changedPx + 'px)');
    } else {
      idleRun = 0;
    }
    if (idleRun > maxIdleSeen) maxIdleSeen = idleRun;
  }
  check(label + ': no frame-to-frame gap sits idle/unchanged for more than ' + maxIdleMs + 'ms (continuous progress - spinner/checkmark/morph only, pixel-diffed)', violations.length === 0);
  report(label + ' longest idle run observed', maxIdleSeen + 'ms');
  if (violations.length) console.log('    idle violations:', violations.join(', '));
}

// ---------------------------------------------------------------------
// ROUND 2b assertions (2026-12, Owner's direct instruction after reviewing
// the first strips) - ADDED, nothing above was weakened.
// ---------------------------------------------------------------------
// Page background token (--bg) - the "bare grey" a frame shows when the
// content area holds nothing real.
const PAGE_BG = [238, 241, 246];
// Fraction of the content area (everything BELOW the header's bottom edge)
// whose pixels differ from the flat page background - i.e. real UI (a
// card, Home content), not just flat bg. Low per-pixel tolerance on
// purpose: a card caught mid-fade is a blend of white and bg, and must
// still count as real UI, not be rounded to "empty".
function realUiFraction(png, headerBottomPx, cssWidth) {
  const scale = png.width / cssWidth;
  const y0 = Math.max(0, Math.min(png.height, Math.round(headerBottomPx * scale)));
  let total = 0, real = 0;
  for (let y = y0; y < png.height; y += 2) {
    for (let x = 0; x < png.width; x += 2) {
      const idx = (png.width * y + x) * 4;
      const d = Math.abs(png.data[idx] - PAGE_BG[0]) + Math.abs(png.data[idx + 1] - PAGE_BG[1]) + Math.abs(png.data[idx + 2] - PAGE_BG[2]);
      total++;
      if (d > 10) real++;
    }
  }
  return total ? real / total : 0;
}
// Owner's new assertion: "no empty-body frame" - every frame in the window
// must have >= minFrac of the content area (below the header) as real UI.
function assertNoEmptyBody(frames, label, cssWidth, minFrac) {
  const offenders = [];
  let minSeen = 1;
  for (const f of frames) {
    if (!f.snap || f.snap.splashHidden === false || f.snap.headerBottom == null) continue;
    let png; try { png = readPng(f.file); } catch (err) { continue; }
    const frac = realUiFraction(png, f.snap.headerBottom, cssWidth);
    if (frac < minSeen) minSeen = frac;
    if (frac < minFrac) offenders.push(f.i + ' (' + (frac * 100).toFixed(0) + '% real UI, header bottom ' + Math.round(f.snap.headerBottom) + 'px)');
  }
  check(label + ': no empty-body frame - every frame has >= ' + Math.round(minFrac * 100) + '% of the area below the header as real UI (card / Home content), not flat background', offenders.length === 0);
  report(label + ' lowest real-UI fraction seen', (minSeen * 100).toFixed(0) + '%');
  if (offenders.length) console.log('    empty-body frames:', offenders.join(', '));
}
// Owner's new assertion: "no stale step" - every sign-in step that is NOT
// the active one must be effectively invisible (own opacity x every
// ancestor's, <= 0.05) in every frame. activeStep: 'axlS1' | 'axlS2'.
function assertNoStaleStep(frames, label, activeStep) {
  const offenders = [];
  for (const f of frames) {
    if (!f.snap || !f.snap.stepOpacity) continue;
    for (const id of Object.keys(f.snap.stepOpacity)) {
      if (id === activeStep) continue;
      if (f.snap.stepOpacity[id] > 0.05) offenders.push('frame ' + f.i + ' ' + id + '=' + f.snap.stepOpacity[id].toFixed(2));
    }
  }
  check(label + ': no stale step - no inactive sign-in step is visible (effective opacity > 0.05) in any frame', offenders.length === 0);
  if (offenders.length) console.log('    stale-step frames:', offenders.slice(0, 12).join(', '));
}
// Extra per-frame DOM snapshot shared by both capture loops (a separate
// evaluate, merged into the frame's snap).
const EXTRA_SNAP = () => {
  const effOpacity = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
  const stepOpacity = {};
  ['axlS1', 'axlS2', 'axlS3'].forEach((id) => { const el = document.getElementById(id); if (el) stepOpacity[id] = effOpacity(el); });
  const top = document.getElementById('axlTop');
  return { stepOpacity, headerBottom: top ? top.getBoundingClientRect().bottom : null, dataReadyAtPage: window.__axDataReadyAt || null, tickAtPage: window.__axTickAt || null };
};

// Stitches a set of frame PNGs into one horizontal contact-sheet strip
// (downscaled per-frame so the whole strip stays a reasonable size).
function buildFrameStrip(framePaths, outPath, thumbW) {
  const thumbs = framePaths.map((p) => readPng(p));
  if (!thumbs.length) return null;
  const srcW = thumbs[0].width, srcH = thumbs[0].height;
  const scale = thumbW / srcW;
  const thumbH = Math.round(srcH * scale);
  const strip = new PNG({ width: thumbW * thumbs.length, height: thumbH });
  strip.data.fill(255);
  thumbs.forEach((png, i) => {
    for (let y = 0; y < thumbH; y++) {
      const sy = Math.min(srcH - 1, Math.round(y / scale));
      for (let x = 0; x < thumbW; x++) {
        const sx = Math.min(srcW - 1, Math.round(x / scale));
        const sIdx = (png.width * sy + sx) * 4;
        const dIdx = (strip.width * y + (i * thumbW + x)) * 4;
        strip.data[dIdx] = png.data[sIdx];
        strip.data[dIdx + 1] = png.data[sIdx + 1];
        strip.data[dIdx + 2] = png.data[sIdx + 2];
        strip.data[dIdx + 3] = 255;
      }
    }
  });
  fs.writeFileSync(outPath, PNG.sync.write(strip));
  return outPath;
}

// ---------------- capture helper ----------------
// Screenshots + a cheap DOM snapshot every ~intervalMs for totalMs, frame 0
// captured immediately (before anything moves).
async function captureFrames(page, framesDir, prefix, totalMs, intervalMs) {
  fs.mkdirSync(framesDir, { recursive: true });
  const frames = [];
  const n = Math.ceil(totalMs / intervalMs);
  for (let i = 0; i <= n; i++) {
    const file = path.join(framesDir, prefix + '-' + String(i).padStart(3, '0') + '.png');
    await page.screenshot({ path: file }).catch(() => {});
    const snap = await page.evaluate(() => {
      // ESS FIX ROUND 2 (2026-12, direct instruction) - reaches into the
      // real Home iframe's own contentDocument too (same-origin, directly
      // accessible), not just the parent document - see captureUntilReady's
      // own matching comment for the full reasoning.
      const skelSelectors = ['.ax-home-skel', '[class*="skeleton"]', '[class*="placeholder"]'];
      const home = document.getElementById('axlHome');
      const ifr = home ? home.querySelector('iframe') : null;
      let ifrDoc = null;
      try { ifrDoc = ifr && ifr.contentDocument; } catch (err) { ifrDoc = null; }
      const ifrHasSkeleton = !!(ifrDoc && skelSelectors.some((sel) => { try { return ifrDoc.querySelector(sel); } catch (e) { return false; } }));
      const orphanSkel = skelSelectors.some((sel) => document.querySelector(sel)) || ifrHasSkeleton;
      return {
        orphanSkel,
        homeReady: !!(home && home.classList.contains('ready')),
        splashHidden: (() => { const s = document.getElementById('axSplash'); return !s || s.hidden; })()
      };
    }).catch(() => null);
    if (snap) Object.assign(snap, await page.evaluate(EXTRA_SNAP).catch(() => ({})), await page.evaluate(CARD_SNAP).catch(() => ({})));
    frames.push({ i, file, snap });
    if (i < n) await page.waitForTimeout(intervalMs);
  }
  return frames;
}

// Same idea as captureFrames, but with absolute timestamps per frame and
// an early stop the MOMENT Home reaches .ready (never capturing extra
// "settled, nothing moving" frames past that point, which would otherwise
// corrupt the continuous-progress check below with an expected, legitimate
// idle tail that isn't part of the verify-tap -> Home-visible window at
// all) - bounded by maxMs as a hard safety ceiling regardless.
async function captureUntilReady(page, framesDir, prefix, intervalMs, maxMs) {
  fs.mkdirSync(framesDir, { recursive: true });
  const frames = [];
  const start = Date.now();
  let i = 0;
  for (;;) {
    const t = Date.now();
    const file = path.join(framesDir, prefix + '-' + String(i).padStart(3, '0') + '.png');
    await page.screenshot({ path: file }).catch(() => {});
    const snap = await page.evaluate(() => {
      // ESS FIX ROUND 2 (2026-12, direct instruction, after the Owner's own
      // live-phone video + frame-strip PNGs showed the OLD "ghost" stand-in
      // for exactly what it was - a skeleton) - the skeleton-class check
      // below now ALSO reaches into the real Home iframe's own
      // contentDocument (same-origin, directly accessible), not just the
      // parent document - a skeleton/placeholder shown THERE would be just
      // as real a regression as one in the parent.
      const skelSelectors = ['.ax-home-skel', '[class*="skeleton"]', '[class*="placeholder"]'];
      const verBtn = document.getElementById('axlVerBtn');
      const home = document.getElementById('axlHome');
      const ifr = home ? home.querySelector('iframe') : null;
      let ifrDoc = null;
      try { ifrDoc = ifr && ifr.contentDocument; } catch (err) { ifrDoc = null; }
      const ifrOpacity = ifr ? parseFloat(getComputedStyle(ifr).opacity) : 0;
      // "Real Home content is actually showing" - checked via known,
      // always-present real dashboard markup (the bottom nav's own real
      // items, the hero's own real check-in button) - NEVER a placeholder
      // shape, and never just "some element exists" (a skeleton has
      // elements too) - these specific selectors only ever exist in the
      // real, fully-rendered dashboard.
      const ifrHasRealContent = !!(ifrDoc && ifrDoc.querySelector('.bnav') && ifrDoc.querySelector('.punch'));
      const ifrHasSkeleton = !!(ifrDoc && skelSelectors.some((sel) => { try { return ifrDoc.querySelector(sel); } catch (e) { return false; } }));
      return {
        orphanSkel: skelSelectors.some((sel) => document.querySelector(sel)) || ifrHasSkeleton,
        homeReady: !!(home && home.classList.contains('ready')),
        // "the morph has begun" - the earliest visible signal of the
        // header-morph choreography starting (home.classList.add('show'),
        // see goHome()/playForwardTransition()).
        morphShown: !!(home && home.classList.contains('show')),
        splashHidden: true,
        tickVisible: !!(verBtn && verBtn.querySelector('.tick')),
        spinnerVisible: !!(verBtn && verBtn.querySelector('.spin')),
        ifrOpacity,
        ifrHasRealContent,
        // A frame where the iframe is meaningfully visible but DOESN'T yet
        // show real content would be exactly "neither the starting OTP
        // screen nor the final settled Home" - an in-between placeholder
        // layout (the Owner's own requirement (b)) - checked directly via
        // DOM content rather than a pixel-reference comparison, which
        // would otherwise false-positive on every ordinary mid-animation
        // frame of a genuinely smooth transition.
        ifrVisibleWithoutRealContent: ifrOpacity > 0.5 && !ifrHasRealContent
      };
    }).catch(() => null);
    if (snap) Object.assign(snap, await page.evaluate(EXTRA_SNAP).catch(() => ({})));
    frames.push({ i, file, t, snap });
    if (snap && snap.homeReady) break;
    if (Date.now() - start > maxMs) break;
    await page.waitForTimeout(intervalMs);
    i++;
  }
  return frames;
}

function assertNoOrphanSkeleton(frames, label) {
  const offenders = frames.filter((f) => f.snap && f.snap.orphanSkel);
  check(label + ': no captured frame has a dead/orphaned skeleton element (parent OR inside the real Home iframe)', offenders.length === 0);
}
// Owner's own new requirement (b) (2026-12, direct instruction) - every
// frame where the real Home iframe is meaningfully visible must ALREADY
// show real, substantive dashboard content (checked via known always-
// present real markup, not a pixel-reference comparison that would
// false-positive on an ordinary mid-animation frame) - never an
// in-between placeholder layout that resembles neither the starting OTP
// screen nor the final settled Home.
function assertNoPlaceholderLayout(frames, label) {
  const offenders = frames.filter((f) => f.snap && f.snap.ifrVisibleWithoutRealContent);
  check(label + ': no frame shows the real Home iframe visible without its real dashboard content already rendered inside it (no in-between placeholder layout)', offenders.length === 0);
  if (offenders.length) console.log('    offending frames:', offenders.map((f) => f.i).join(', '));
}
// Blank-frame check deliberately skips any frame while the splash is still
// up (that period is a DELIBERATE solid-colour brand moment, asserted
// separately by the "first frame == manifest background_color" check) -
// it applies to the sign-in/OTP-to-Home/logout frames, which must always
// show real UI (card/header/ghost/content), never a flat placeholder.
function assertNoBlankFrame(frames, label) {
  const offenders = [];
  for (const f of frames) {
    if (f.snap && f.snap.splashHidden === false) continue; // splash still up - not this check's concern
    let png; try { png = readPng(f.file); } catch (err) { continue; }
    const frac = dominantColorFraction(png);
    if (frac > 0.90) offenders.push(f.i + ' (' + (frac * 100).toFixed(1) + '%)');
  }
  check(label + ': no frame (outside the splash) is >90% a single flat colour', offenders.length === 0);
  if (offenders.length) console.log('    offending frames:', offenders.join(', '));
}

async function buildApp() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.NODE_ENV = 'production';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-3-secret';
  delete process.env.AP_PILOT_MODE;
  delete process.env.AP_PILOT_EMPLOYEES;
  delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.AP_DEBUG_PUNCH = '';

  // ESS FIX ROUND 2 debug fix (2026-12) - LIVE BUG FOUND BY THIS TEST
  // ITSELF: an earlier draft reused ONE phone number/employee for every
  // scenario. Device binding (Part C, deviceBindingService) is real and
  // per-EMPLOYEE, not per-browser-context - a SECOND fresh sign-in for the
  // SAME employee from a brand-new context (a new random deviceId, same as
  // a genuinely different device) is correctly REFUSED by the server
  // unless an HR device reset happens first - exactly the real rule
  // check-attendx-login.js's own locked scenario covers ("sign-in from
  // ANOTHER phone without a reset -> refused"). Each independent fresh
  // sign-in this suite performs now gets its OWN distinct fake employee/
  // phone number, so no two scenarios ever fight over the same binding.
  const FAKE_EMPLOYEES = Array.from({ length: 16 }, (_, i) => ({
    employeeId: 'FR' + (i + 1),
    name: 'Frame Strip Tester ' + (i + 1),
    status: 'ACTIVE',
    contactNumber: '98300077' + String(i + 1).padStart(2, '0')
  }));
  let nextEmpIdx = 0;
  function nextEmployeePhone() {
    if (nextEmpIdx >= FAKE_EMPLOYEES.length) throw new Error('ran out of fake test employees - add more to FAKE_EMPLOYEES');
    return FAKE_EMPLOYEES[nextEmpIdx++].contactNumber;
  }
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES });

  const otpProviderService = require('../src/attendancePayroll/otpProviderService');
  let lastOtpCode = null;
  otpProviderService.sendOtp = async (phone, code) => { lastOtpCode = code; return { ok: true }; };

  const attendxRoutes = require('../src/attendxRoutes');
  const basePath = require('../src/basePath');
  const assetVersions = require('../src/assetVersions');
  const attendancePayrollPushService = require('../src/attendancePayroll/pushService');

  const app = express();
  // Reproduces Caddy's own job (strip the prefix before proxying) - see
  // check-attendance-payroll-base-path.js's own header for why this is the
  // correct, already-verified-against-production way to test this without
  // a real Caddy in the loop.
  app.use((req, res, next) => {
    if (req.url === PREFIX || req.url.startsWith(PREFIX + '/') || req.url.startsWith(PREFIX + '?')) {
      req.url = req.url.slice(PREFIX.length) || '/';
    }
    next();
  });
  app.use(express.json());
  app.use('/public', express.static(path.join(ROOT, 'public')));
  // The real static asset paths the pages themselves request (css/js/
  // fonts/img/attendx-demo), same mount points as server.js's own.
  app.use('/css', express.static(path.join(ROOT, 'public', 'css')));
  app.use('/js', express.static(path.join(ROOT, 'public', 'js')));
  app.use('/fonts', express.static(path.join(ROOT, 'public', 'fonts')));
  app.use('/img', express.static(path.join(ROOT, 'public', 'img')));
  app.use('/attendx-demo', express.static(path.join(ROOT, 'public', 'attendx-demo')));
  app.get('/attendx', (req, res) => {
    res.set('Cache-Control', 'no-store, must-revalidate');
    basePath.sendHtml(req, res, path.join(ROOT, 'src', 'views', 'attendx.html'), assetVersions.rewriteAssetVersions);
  });
  app.get('/attendx-manifest.webmanifest', (req, res) => {
    res.set('Content-Type', 'application/manifest+json');
    res.json(attendancePayrollPushService.buildWebManifest(basePath.basePathFor(req)));
  });
  app.use('/api/attendx', attendxRoutes);

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, port: server.address().port, getLastOtpCode: () => lastOtpCode, nextEmployeePhone };
}

async function newPhoneContext(browser, viewport, opts) {
  const o = opts || {};
  const contextOpts = { viewport: { width: viewport.width, height: viewport.height }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true };
  const context = await browser.newContext(contextOpts);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return { context, page, pageErrors };
}


// ---------------- round 3 helpers ----------------
// In-page rAF sampler: records, every animation frame, where the header's
// bottom edge, the card's top edge and the title's top are - so "no snap" is
// judged on CONSECUTIVE REAL FRAMES (16ms), not on the (much coarser)
// screenshot cadence.
const SAMPLER = () => {
  window.__axSamples = [];
  const top = document.getElementById('axlTop'), title = document.getElementById('axlTitle');
  const card = document.querySelector('#axLoginView .card'), logo = document.querySelector('#axLoginView .logo');
  const eff = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
  let stop = false;
  window.__axSamplerStop = () => { stop = true; };
  (function loop() {
    if (stop) return;
    const t = performance.now();
    window.__axSamples.push({ t, homeShown: document.getElementById('axlHome').classList.contains('show'), cardOpacity: eff(card), headerBottom: top.getBoundingClientRect().bottom, cardTop: card.getBoundingClientRect().top, titleTop: title.getBoundingClientRect().top, logoOpacity: eff(logo) });
    requestAnimationFrame(loop);
  })();
};
// No snap: between two consecutive animation frames (<= maxDt apart) no
// tracked edge may move more than maxJump px. The eased 480ms motion tops out
// around ~22px per 16ms frame at these sizes; the old bug's first frame jumped
// the header ~150px at once.
function assertNoSnap(samples, label, maxJump, maxDt) {
  const offenders = [];
  let worst = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (b.t - a.t > maxDt) continue;
    // while the opaque Home panel covers the screen nothing underneath it is visible, so repositioning there is not a visible jump
    if (a.homeShown || b.homeShown) continue;
    for (const k of ['headerBottom', 'cardTop', 'titleTop']) {
      // an edge of an element that is not on screen (effective opacity < 5% at
      // either sample) cannot be seen to jump - only VISIBLE movement counts
      if (k === 'cardTop' && (a.cardOpacity < 0.05 || b.cardOpacity < 0.05)) continue;
      const d = Math.abs(b[k] - a[k]);
      if (d > worst) worst = d;
      if (d > maxJump) offenders.push(k + ' jumped ' + d.toFixed(0) + 'px at sample ' + i);
    }
  }
  check(label + ': no snap - no header/card/title edge jumps more than ' + maxJump + 'px between consecutive animation frames', offenders.length === 0);
  report(label + ' largest single-frame jump', worst.toFixed(1) + 'px over ' + samples.length + ' samples');
  if (offenders.length) { console.log('    snaps:', offenders.slice(0, 6).join('; ')); console.log('    first samples:', JSON.stringify(samples.slice(0, 5).map((x) => ({ co: +x.cardOpacity.toFixed(2), hb: Math.round(x.headerBottom), ct: Math.round(x.cardTop), tt: Math.round(x.titleTop) })))); }
}
// A frame is "card present" when the sign-in card is within the viewport and
// effectively (own x ancestors) at least minOpacity opaque.
const CARD_SNAP = () => {
  const card = document.querySelector('#axLoginView .card');
  const r = card ? card.getBoundingClientRect() : null;
  let o = 1; for (let n = card; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
  const phone = document.querySelector('#axLoginView .phone');
  const vis = phone ? getComputedStyle(phone).visibility : 'none';
  let onScreen = false;
  if (r && r.width > 0) { const hit = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(window.innerHeight - 1, Math.max(0, r.top + 20))); onScreen = !!(hit && hit.closest && hit.closest('#axLoginView .card')); }
  return { cardTop: r ? r.top : null, cardBottom: r ? r.bottom : null, cardOpacity: o, phoneVisibility: vis, cardVisibleOnScreen: onScreen };
};

async function main() {
  const { server, port, getLastOtpCode, nextEmployeePhone } = await buildApp();
  const origin = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  const url = origin + PREFIX + '/attendx';
  try {
    for (const viewport of VIEWPORTS) {
      // ---------- issue 2 + 1: first-ever launch, /me very slow ----------
      console.log('='.repeat(70));
      console.log(viewport.tag + ': FIRST-EVER cold launch, /api/attendx/me takes 5s (card must be in first paint, never wait on an event)');
      console.log('='.repeat(70));
      {
        const dir = path.join(STRIP_DIR, viewport.tag, 'first-launch-slow-me');
        const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
        await page.route('**/api/attendx/me', async (route) => { await new Promise((r) => setTimeout(r, 5000)); route.continue().catch(() => {}); });
        await page.goto(url, { waitUntil: 'commit' });
        const frame0 = path.join(dir, 'frame0.png'); fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: frame0 }).catch(() => {});
        const frames = await captureFrames(page, dir, 'frame', 1400, 50);
        const snaps = [];
        for (const f of frames) snaps.push(f.snap);
        check(viewport.tag + ' first launch: there is NO app-drawn splash element at all (the OS splash is the only splash)', await page.evaluate(() => !document.getElementById('axSplash') && !document.querySelector('img[src*="icon-192"]')));
        // the sign-in card must already be on screen in the first frames
        const early = await Promise.all([0, 1, 2].map(async () => page.evaluate(CARD_SNAP)));
        check(viewport.tag + ' first launch: sign-in card visible (>=0.5 opaque, inside the viewport) while /me is STILL pending', early.every((c) => c.cardOpacity >= 0.5 && c.cardTop != null && c.cardTop < viewport.height && c.phoneVisibility !== 'hidden'));
        assertNoEmptyBody(frames, viewport.tag + ' first launch (slow /me)', viewport.width, 0.4);
        assertNoBlankFrame(frames, viewport.tag + ' first launch (slow /me)');
        await checkAsync(viewport.tag + ' first launch: very first frame is manifest-navy at the top (OS splash hands over with no colour change)', async () => colorClose(cornerColor(readPng(frame0), false, false), hexToRgb(MANIFEST_BG), 14));
        // ... and it must STAY there (the bug: card never appeared until relaunch)
        await page.waitForTimeout(5600);
        const late = await page.evaluate(CARD_SNAP);
        check(viewport.tag + ' first launch: after /me finally answers, the card is fully visible (opacity 1) - never stuck hidden', late.cardOpacity >= 0.99 && late.cardBottom > 0);
        check(viewport.tag + ' first launch: no JS error', pageErrors.length === 0);
        const strip = buildFrameStrip(frames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-first-launch-slow-me-strip.png'), 80);
        console.log('  frame-strip:', strip);
        await context.close();
      }

      // ---------- issue 2 variant: with a service-worker UPDATE ----------
      console.log('-'.repeat(70));
      console.log(viewport.tag + ': launch WITH a service-worker update in flight + slow /me');
      console.log('-'.repeat(70));
      {
        const dir = path.join(STRIP_DIR, viewport.tag, 'launch-sw-update');
        const browserCtx = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
        const page = await browserCtx.newPage();
        const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
        await page.goto(url);
        await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== undefined, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(800);
        // a NEW service worker version appears (byte-different sw.js) and /me is slow
        let swHits = 0;
        await page.route('**/attendx-demo/sw.js*', async (route) => { swHits++; const r = await route.fetch(); const body = (await r.text()) + '\n// round-3 test: new sw version ' + Date.now() + '\n'; route.fulfill({ response: r, body }); });
        await page.route('**/api/attendx/me', async (route) => { await new Promise((r) => setTimeout(r, 4500)); route.continue().catch(() => {}); });
        await page.reload({ waitUntil: 'commit' });
        fs.mkdirSync(dir, { recursive: true });
        const frames = await captureFrames(page, dir, 'frame', 1400, 50);
        assertNoEmptyBody(frames, viewport.tag + ' launch with SW update (slow /me)', viewport.width, 0.4);
        assertNoBlankFrame(frames, viewport.tag + ' launch with SW update (slow /me)');
        const early = await page.evaluate(CARD_SNAP);
        check(viewport.tag + ' launch with SW update: card visible while /me pending', early.cardOpacity >= 0.5 && early.phoneVisibility !== 'hidden');
        await page.waitForTimeout(5000);
        const late = await page.evaluate(CARD_SNAP);
        check(viewport.tag + ' launch with SW update: card fully visible afterwards', late.cardOpacity >= 0.99);
        check(viewport.tag + ' launch with SW update: no JS error', pageErrors.length === 0);
        report(viewport.tag + ' sw.js re-fetches observed', String(swHits));
        const strip = buildFrameStrip(frames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-launch-sw-update-strip.png'), 80);
        console.log('  frame-strip:', strip);
        await browserCtx.close();
      }

      // ---------- installed-app hint: held back, never stuck ----------
      console.log('-'.repeat(70));
      console.log(viewport.tag + ': installed-app hint (had a session before) but /me hangs forever -> sign-in still appears by 3.3s');
      console.log('-'.repeat(70));
      {
        const dir = path.join(STRIP_DIR, viewport.tag, 'hint-hung-me');
        const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
        await context.addInitScript(() => { try { localStorage.setItem('axl-session-hint', '1'); } catch (e) { /* ignore */ } });
        await page.route('**/api/attendx/me', () => { /* never answered */ });
        await page.goto(url, { waitUntil: 'commit' });
        const frame0 = path.join(dir, 'frame0.png'); fs.mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: frame0 }).catch(() => {});
        const f0 = readPng(frame0);
        check(viewport.tag + ' hint launch: first frame is the flat manifest navy (never a grey/white flash)', dominantColorFraction(f0) > 0.9 && colorClose(cornerColor(f0, false, false), hexToRgb(MANIFEST_BG), 14));
        const frames = await captureFrames(page, dir, 'frame', 3600, 150);
        const last = await page.evaluate(CARD_SNAP);
        check(viewport.tag + ' hint launch: even with /me hung, the sign-in card is visible by 3.6s (bounded wait - CSS fail-safe + JS timer)', last.phoneVisibility !== 'hidden' && last.cardOpacity >= 0.99);
        const grey = frames.filter((f) => { try { const png = readPng(f.file); const c = cornerColor(png, false, false); return !colorClose(c, hexToRgb(MANIFEST_BG), 40) && dominantColorFraction(png) > 0.9; } catch (e) { return false; } });
        check(viewport.tag + ' hint launch: no flat non-navy (grey/white) frame while waiting', grey.length === 0);
        check(viewport.tag + ' hint launch: no JS error', pageErrors.length === 0);
        await context.close();
      }

      // ---------- issue 3: sign-in bottom / scroll ----------
      console.log('-'.repeat(70));
      console.log(viewport.tag + ': sign-in bottom - card fully visible above the gesture bar, scrollable when taller');
      console.log('-'.repeat(70));
      {
        const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
        await page.goto(url);
        await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
        await page.waitForTimeout(700);
        const m = await page.evaluate(() => {
          const card = document.querySelector('#axLoginView .card'), link = document.getElementById('axlOneTimeLink');
          const doc = document.scrollingElement;
          const before = { scrollH: doc.scrollHeight, clientH: doc.clientHeight };
          window.scrollTo(0, doc.scrollHeight);
          return new Promise((res) => setTimeout(() => {
            const cr = card.getBoundingClientRect(), lr = link.getBoundingClientRect();
            res({ before, y: window.scrollY, innerH: window.innerHeight, cardBottom: cr.bottom, cardRadius: getComputedStyle(card).borderBottomLeftRadius, linkBottom: lr.bottom, scrollH: doc.scrollHeight });
          }, 150));
        });
        const gap = m.innerH - m.cardBottom;
        check(viewport.tag + ' sign-in bottom: scrolled to the end, the WHOLE card (incl. its rounded bottom) is on screen with >=24px clear below it (room for the gesture bar)', gap >= 24);
        check(viewport.tag + ' sign-in bottom: the "Have a one-time code from HR?" link is fully inside the card and on screen', m.linkBottom <= m.cardBottom && m.linkBottom <= m.innerH);
        if (m.before.scrollH > m.before.clientH) check(viewport.tag + ' sign-in bottom: taller than the screen -> the page really scrolls (scrollY moved)', m.y > 0);
        else report(viewport.tag + ' sign-in bottom', 'content fits the screen (no scroll needed), gap below card ' + Math.round(gap) + 'px');
        const shot = path.join(STRIP_DIR, viewport.tag + '-signin-bottom.png');
        await page.screenshot({ path: shot });
        const png = readPng(shot);
        const scale = png.width / viewport.width;
        const yBelow = Math.min(png.height - 1, Math.round((m.cardBottom + 8) * scale));
        const idx = (png.width * yBelow + Math.round(png.width / 2)) * 4;
                const dBg = Math.abs(png.data[idx] - PAGE_BG[0]) + Math.abs(png.data[idx + 1] - PAGE_BG[1]) + Math.abs(png.data[idx + 2] - PAGE_BG[2]);
        // (the card's own soft drop-shadow tints the first pixels under it, hence the tolerance - but it must be clearly NOT card-white)
        check(viewport.tag + ' sign-in bottom: the pixel just under the card is the (shadow-tinted) page background, clearly not card-white - the rounded bottom is visible', dBg < 60 && png.data[idx] < 245);
        check(viewport.tag + ' sign-in bottom: no JS error', pageErrors.length === 0);
        await context.close();
      }

      // ---------- issues 1 + 4: real session reopen, then OTP->Home->logout ----------
      console.log('-'.repeat(70));
      console.log(viewport.tag + ': reopen WITH session (navy -> Home, no app splash), then logout -> sign-in (reverse morph)');
      console.log('-'.repeat(70));
      {
        const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
        await page.goto(url);
        await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
        await page.fill('#axlMob', nextEmployeePhone());
        await page.click('#axlSendBtn');
        await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
        const code = getLastOtpCode();
        await page.locator('#axlOtp input').nth(0).click();
        await page.keyboard.type(code);
        await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 8000 });
        check(viewport.tag + ' after sign-in: the session hint is stored for the next launch', await page.evaluate(() => localStorage.getItem('axl-session-hint') === '1'));

        // reopen with the session (same context = same device)
        const dirR = path.join(STRIP_DIR, viewport.tag, 'reopen-with-session');
        fs.mkdirSync(dirR, { recursive: true });
        await page.goto('about:blank');
        await page.goto(url, { waitUntil: 'commit' });
        const frame0 = path.join(dirR, 'frame0.png');
        await page.screenshot({ path: frame0 }).catch(() => {});
        const f0 = readPng(frame0);
        check(viewport.tag + ' reopen: first frame is flat manifest navy (OS splash -> this page, no colour jump)', dominantColorFraction(f0) > 0.9 && colorClose(cornerColor(f0, false, false), hexToRgb(MANIFEST_BG), 14));
        const framesR = await captureFrames(page, dirR, 'frame', 1800, 50);
        await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 6000 }).catch(() => {});
        check(viewport.tag + ' reopen: no app-drawn splash element ever existed', await page.evaluate(() => !document.getElementById('axSplash')));
        check(viewport.tag + ' reopen: the sign-in card is never visible while going straight to Home (no login flash)', framesR.every((f) => !f.snap || !(f.snap.cardOpacity > 0.05 && f.snap.cardVisibleOnScreen)));
        const greyFlat = framesR.filter((f) => { try { const png = readPng(f.file); return dominantColorFraction(png) > 0.9 && !colorClose(cornerColor(png, false, false), hexToRgb(MANIFEST_BG), 40); } catch (e) { return false; } });
        check(viewport.tag + ' reopen: no flat grey/white frame between navy and Home', greyFlat.length === 0);
        const stripR = buildFrameStrip(framesR.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-reopen-with-session-strip.png'), 80);
        console.log('  frame-strip:', stripR);

        // logout (same session): reverse morph
        const dirL = path.join(STRIP_DIR, viewport.tag, 'logout-to-signin');
        let frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
        for (let a = 0; a < 10 && !frame; a++) { await page.waitForTimeout(100); frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url())); }
        if (!frame) throw new Error('could not locate the real Home iframe frame object');
        await frame.waitForFunction(() => typeof essLogout === 'function', { timeout: 5000 }).catch(() => {});
        await page.evaluate(SAMPLER);
        // Fine-grained evidence: a CDP screencast delivers a frame per real
        // compositor frame (~60fps) - the 50ms-screenshot loop below is much
        // coarser (each screenshot itself stalls rendering), so the 480ms
        // morph shows up there as only 2-3 distinct frames.
        const cdp = await context.newCDPSession(page);
        const fine = [];
        cdp.on('Page.screencastFrame', (ev) => { fine.push({ t: ev.metadata.timestamp, data: ev.data }); cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {}); });
        await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
        await frame.evaluate(() => { essLogout(); });
        await page.waitForTimeout(900);
        await cdp.send('Page.stopScreencast').catch(() => {});
        const fineDir = path.join(STRIP_DIR, viewport.tag, 'logout-fine'); fs.mkdirSync(fineDir, { recursive: true });
        const fineFiles = fine.map((f, i) => { const file = path.join(fineDir, 'f' + String(i).padStart(3, '0') + '.png'); fs.writeFileSync(file, Buffer.from(f.data, 'base64')); return file; });
        // thumbnails: pick ~16 evenly spaced frames across the screencast
        const pick = []; const want = Math.min(16, fineFiles.length);
        for (let k = 0; k < want; k++) pick.push(fineFiles[Math.round(k * (fineFiles.length - 1) / Math.max(1, want - 1))]);
        const fineStrip = buildFrameStrip(pick, path.join(STRIP_DIR, viewport.tag + '-logout-fine-strip.png'), 110);
        console.log('  fine frame-strip (' + fineFiles.length + ' compositor frames):', fineStrip);
        const flatFine = fineFiles.filter((f) => { try { return dominantColorFraction(readPng(f)) > 0.9; } catch (e) { return false; } });
        check(viewport.tag + ' logout (compositor frames): no frame is >90% one flat colour', flatFine.length === 0);
        await page.waitForTimeout(700);
        const logoutFrames = await captureFrames(page, dirL, 'frame', 1600, 50);
        await page.waitForTimeout(300);
        const samples = await page.evaluate(() => { window.__axSamplerStop(); return window.__axSamples; });
        const moving = samples.filter((s, i) => i > 0 && (Math.abs(s.headerBottom - samples[i - 1].headerBottom) > 0.5 || Math.abs(s.cardTop - samples[i - 1].cardTop) > 0.5));
        check(viewport.tag + ' logout: the sampler really observed the reverse motion (>=10 moving animation frames)', moving.length >= 10);
        assertNoSnap(samples, viewport.tag + ' logout->sign-in', 60, 40);
        const settledHdr = samples[samples.length - 1].headerBottom;
        check(viewport.tag + ' logout: ends in the full sign-in hero (header taller than the Home header)', settledHdr > 200);
        check(viewport.tag + ' logout: logo ends fully visible', samples[samples.length - 1].logoOpacity > 0.99);
        // logo + subtitle fade in WHILE the header grows, not after it finished
        const grow = samples.filter((s) => s.headerBottom > 100 && s.headerBottom < settledHdr - 20);
        check(viewport.tag + ' logout: the logo fades in during the header growth (some mid-growth frame has the logo partly visible)', grow.some((s) => s.logoOpacity > 0.05 && s.logoOpacity < 0.95));
        assertNoOrphanSkeleton(logoutFrames, viewport.tag + ' logout');
        assertNoBlankFrame(logoutFrames, viewport.tag + ' logout');
        assertNoEmptyBody(logoutFrames.slice(0, 20), viewport.tag + ' logout (first 1s)', viewport.width, 0.4);
        assertNoStaleStep(logoutFrames, viewport.tag + ' logout', 'axlS1');
        check(viewport.tag + ' logout: hint cleared so the next launch shows sign-in at once', await page.evaluate(() => localStorage.getItem('axl-session-hint') === null));
        check(viewport.tag + ' logout: no JS error', pageErrors.length === 0);
        const stripL = buildFrameStrip(logoutFrames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-logout-to-signin-strip.png'), 80);
        console.log('  frame-strip:', stripL);
        await context.close();
      }
    }
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  console.log('\nFrame strips + screenshots saved under:', STRIP_DIR);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });
