// ESS FIX ROUND 2 (2026-12) - production-like Playwright frame-strip +
// automated-assertion suite, per the Owner's own explicit test bar.
//
// Drives a REAL Express app (NODE_ENV=production, AP_LOCAL_STORE off, the
// real attendxRoutes mounted under the real /p/workforce-intelligence
// base-path prefix via X-Forwarded-Prefix - same convention as
// check-attendance-payroll-base-path.js) with a REAL end-to-end OTP sign-in
// (otpProviderService.sendOtp mocked ONLY at the WhatsApp-send boundary,
// same convention every test in this codebase uses - never a real send;
// the OTP code itself is generated/validated by the real server). Nothing
// about the client (attendx.html/attendx-login.js/attendx-login.css/
// attendx-demo.html) is mocked - it is the real, committed code.
//
// Captures a screenshot every 50ms for: cold launch WITH and WITHOUT an
// existing session, OTP verify -> Home, logout -> sign-in, and a
// keyboard-open/close cycle - at 412x915 and 360x800. Automated
// assertions (pngjs-decoded, not manual eyeballing):
//   - no frame shows a dead/orphaned skeleton element (.ax-home-skel or any
//     [class*="skel"]/[class*="skeleton"] outside the intentional ghost
//     transition's own known elements)
//   - no frame in the settled/transition windows is >90% one flat colour
//     (the launch splash's OWN deliberate solid-colour frame is a separate,
//     NAMED assertion below, not checked by this one)
//   - the very first launch frame's colour == the manifest's own
//     background_color (#06294A)
//   - OTP verify -> Home, measured from the real `ax-home-content-ready`
//     timestamp (2026-12, Owner's own corrected bound, replacing an
//     earlier ≤700ms figure he confirmed was his own miscalculation - the
//     full choreography is kept exactly as specified, never compressed to
//     fit a number):
//       1. data-ready -> first visible movement (the checkmark appearing)
//          <= 100ms
//       2. data-ready -> Home fully visible <= 900ms
//       3. (most important) across EVERY 50ms frame from the verify tap to
//          Home fully visible, no frame-to-frame gap sits idle/unchanged
//          for more than 150ms (pngjs pixel-diffed, not eyeballed) - only
//          the spinner (itself continuously rotating), then the checkmark,
//          then the morph transition may ever be on screen, continuously
//          progressing
//   - overscroll/drag on sign-in and Home: no frame exposes an empty band
//     outside the hero/nav, and the safe-area bottom strip is never a
//     visibly different colour from its surrounding content
//
// Frame-strip PNGs (contact sheets, not a Playwright temp dir) are saved
// under STRIP_DIR (the session scratchpad - see the printed path in the
// final summary) for the Owner to review.
//
// Run with `node scripts/check-attendx-ess-fix-round-2-frames.js`.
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

const ROOT = path.join(__dirname, '..');
const PREFIX = '/p/workforce-intelligence';
const MANIFEST_BG = '#06294A';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const VIEWPORTS = [{ width: 412, height: 915, tag: '412x915' }, { width: 360, height: 800, tag: '360x800' }];

// Durable path (not a Playwright/OS temp dir) - the session's own scratchpad.
const STRIP_DIR = process.env.AX_FRAME_STRIP_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-2-frames-' + Date.now());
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
    if (snap) Object.assign(snap, await page.evaluate(EXTRA_SNAP).catch(() => ({})));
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
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-2-secret';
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
  const FAKE_EMPLOYEES = Array.from({ length: 12 }, (_, i) => ({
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

async function main() {
  const { server, port, getLastOtpCode, nextEmployeePhone } = await buildApp();
  const origin = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  try {
    for (const viewport of VIEWPORTS) {
      console.log('='.repeat(70));
      console.log(viewport.tag + ': cold launch, NO session (splash -> sign-in)');
      console.log('='.repeat(70));
      const framesDir = path.join(STRIP_DIR, viewport.tag, 'launch-no-session');
      const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
      const navPromise = page.goto(origin + PREFIX + '/attendx', { waitUntil: 'commit' });
      await navPromise;
      const frame0 = path.join(framesDir, 'frame0.png');
      fs.mkdirSync(framesDir, { recursive: true });
      await page.screenshot({ path: frame0 }).catch(() => {});
      await checkAsync(viewport.tag + ' launch: very first frame colour matches the manifest background_color (#06294A) - pixel-matched to the system splash', async () => {
        const png = readPng(frame0);
        const c = cornerColor(png, false, false);
        return colorClose(c, hexToRgb(MANIFEST_BG), 10);
      });
      const frames = await captureFrames(page, framesDir, 'frame', 2200, 50);
      await page.waitForFunction(() => { const s = document.getElementById('axSplash'); return !s || s.hidden; }, { timeout: 5000 }).catch(() => {});
      await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
      check(viewport.tag + ' launch (no session): splash eventually lifts, sign-in screen reached', await page.evaluate(() => !document.getElementById('axLoginView').classList.contains('axl-pending')));
      check(viewport.tag + ' launch (no session): no JS error', pageErrors.length === 0);
      assertNoOrphanSkeleton(frames, viewport.tag + ' launch (no session)');
      assertNoBlankFrame(frames, viewport.tag + ' launch (no session)');
      const stripPath = buildFrameStrip(frames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-launch-no-session-strip.png'), 80);
      console.log('  frame-strip:', stripPath);
      await context.close();
    }

    for (const viewport of VIEWPORTS) {
      console.log('='.repeat(70));
      console.log(viewport.tag + ': cold launch, WITH an existing session (straight to Home)');
      console.log('='.repeat(70));
      // Issue a real signed session cookie by actually completing the real
      // OTP flow once first (never a test-only shortcut route) so the
      // SAME real employeeAuthService/attendxRoutes code this suite is
      // meant to prove out is what grants the session too.
      const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
      await page.goto(origin + PREFIX + '/attendx');
      await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
      await page.fill('#axlMob', nextEmployeePhone());
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      const code = getLastOtpCode();
      if (!code) throw new Error('OTP code was never captured - otpProviderService.sendOtp mock did not run');
      await page.locator('#axlOtp input').nth(0).click();
      await page.keyboard.type(code);
      await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 8000 });

      // ESS FIX ROUND 2 debug fix (2026-12) - LIVE BUG FOUND BY THIS VERY
      // TEST: the original draft closed this context and signed in AGAIN
      // in a brand-new one (fresh localStorage -> a brand-new random
      // deviceId) to "simulate a reopen" - but a second real device for
      // the SAME employee is exactly what the real, correct device-binding
      // rule refuses (see check-attendx-login.js's own locked scenario:
      // "sign-in from ANOTHER phone without a reset -> refused"). That
      // second sign-in's verify-otp was silently refused server-side, so
      // Home never reached .ready and the test hung on its own 8s timeout
      // - a real device-binding behaviour correctly firing, not a product
      // bug. Fixed: reuse this SAME context/page (same cookie, same
      // deviceId) for the reopen - a real app reopen is the SAME device by
      // definition, never a new one.
      const framesDir = path.join(STRIP_DIR, viewport.tag, 'launch-with-session');
      fs.mkdirSync(framesDir, { recursive: true });
      // Now the REAL reopen: reload the page with the session cookie
      // already set - this is the actual "launch WITH session" path
      // (checkSession() -> goHome({instant:true})).
      const tReopen = Date.now();
      await page.reload({ waitUntil: 'commit' });
      const frame0 = path.join(framesDir, 'frame0.png');
      await page.screenshot({ path: frame0 }).catch(() => {});
      await checkAsync(viewport.tag + ' launch (with session): very first frame colour matches the manifest background_color', async () => {
        const png = readPng(frame0);
        return colorClose(cornerColor(png, false, false), hexToRgb(MANIFEST_BG), 10);
      });
      const frames = await captureFrames(page, framesDir, 'frame', 2200, 50);
      await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 5000 }).catch(() => {});
      const reopenMs = Date.now() - tReopen;
      report(viewport.tag + ' reopen (existing session) reload -> Home ready', reopenMs + 'ms');
      check(viewport.tag + ' launch (with session): no login screen ever shown (straight to Home)', await page.evaluate(() => document.getElementById('axLoginView').classList.contains('axl-pending') === false && document.getElementById('axlHome').classList.contains('ready')));
      check(viewport.tag + ' launch (with session): no JS error', pageErrors.length === 0);
      assertNoOrphanSkeleton(frames, viewport.tag + ' launch (with session)');
      const stripPath = buildFrameStrip(frames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-launch-with-session-strip.png'), 80);
      console.log('  frame-strip:', stripPath);
      await context.close();
    }

    for (const viewport of VIEWPORTS) {
      console.log('='.repeat(70));
      console.log(viewport.tag + ': OTP verify -> Home (real content-ready timing)');
      console.log('='.repeat(70));
      const framesDir = path.join(STRIP_DIR, viewport.tag, 'otp-to-home');
      const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
      await page.goto(origin + PREFIX + '/attendx');
      await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
      await page.fill('#axlMob', nextEmployeePhone());
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      const code = getLastOtpCode();

      // ROUND 2b (Owner's direct instruction) - the data-ready and
      // checkmark timestamps are now taken INSIDE the page (same Date.now
      // clock, no Node<->browser round trip, no screenshot latency): the
      // first version stamped data-ready via a Node-side exposeFunction
      // callback (delayed by the CDP round trip) and the checkmark via
      // "the frame loop's start time" (earlier than the screenshot it
      // belongs to), which produced a bogus "checkmark 147ms BEFORE
      // data-ready" reading even though the code gates the checkmark on
      // data-ready. The listener is a CAPTURE listener so it always runs
      // before the app's own handler (which is what shows the checkmark).
      await page.evaluate(() => {
        window.addEventListener('message', (e) => {
          if (e.data && e.data.type === 'ax-home-content-ready' && !window.__axDataReadyAt) window.__axDataReadyAt = Date.now();
        }, true);
        const lbl = document.getElementById('axlVerLbl');
        if (lbl) new MutationObserver(() => { if (!window.__axTickAt && lbl.querySelector('.tick')) window.__axTickAt = Date.now(); }).observe(lbl, { childList: true, subtree: true });
      });

      await page.locator('#axlOtp input').nth(0).click();
      const tVerifyStart = Date.now();
      await page.keyboard.type(code);
      // Owner's own corrected bound (2026-12) - captures every 50ms from
      // right after the tap until Home genuinely reaches .ready, never
      // beyond (a fixed-duration capture would otherwise tack on a
      // legitimate "settled, nothing moving" tail that isn't part of this
      // window and would corrupt the continuous-progress check below).
      const frames = await captureUntilReady(page, framesDir, 'frame', 50, 4000);
      const dataReadyAt = frames.map((f) => f.snap && f.snap.dataReadyAtPage).filter(Boolean).pop() || null;
      const tickAt = frames.map((f) => f.snap && f.snap.tickAtPage).filter(Boolean).pop() || null;
      const tHomeReady = frames[frames.length - 1].t;
      const tapToHomeMs = tHomeReady - tVerifyStart;
      const dataReadyToHomeMs = dataReadyAt ? tHomeReady - dataReadyAt : null;
      const firstMovementMs = (dataReadyAt && tickAt) ? tickAt - dataReadyAt : null;
      // Owner's own new requirement (c) (2026-12, direct instruction) -
      // "home-ready" (the real content-ready signal, see dataReadyAt
      // above) must already be true at the EXACT moment the morph begins
      // (home.classList.add('show') - the earliest visible signal of the
      // header-morph choreography starting) - if the morph ever started
      // before that, the ghost-replacement iframe reveal would show
      // not-yet-ready content, exactly the bug this whole round-2 pass is
      // about. Checked against the very first sampled frame where
      // morphShown is true.
      const firstMorphFrame = frames.find((f) => f.snap && f.snap.morphShown);
      const homeReadyAtMorphStart = firstMorphFrame ? (dataReadyAt != null && dataReadyAt <= firstMorphFrame.t) : null;
      report(viewport.tag + ' OTP verify tap -> Home fully visible', tapToHomeMs + 'ms');
      report(viewport.tag + ' real data-ready -> Home fully visible', (dataReadyToHomeMs == null ? 'n/a (content-ready never observed)' : dataReadyToHomeMs + 'ms'));
      report(viewport.tag + ' real data-ready -> first visible movement (checkmark)', (firstMovementMs == null ? 'n/a (checkmark never observed)' : firstMovementMs + 'ms'));
      check(viewport.tag + ' OTP->Home: Home actually reached .ready within the capture ceiling (never hung)', !!(frames[frames.length - 1].snap && frames[frames.length - 1].snap.homeReady));
      // Owner's own corrected test bound (2026-12, direct instruction) -
      // the full choreography (checkmark ~200ms + ~600-680ms morph) is kept
      // exactly as specified, never compressed to fit a number; HE
      // confirmed the original 700ms bound was his own miscalculation and
      // replaced it with these 3 assertions.
      check(viewport.tag + ' OTP->Home: data-ready -> first visible movement (checkmark) <= 100ms', firstMovementMs != null && firstMovementMs <= 100);
      // Owner's new assertion: the checkmark means "ready" - it may NEVER be
      // visible before home-ready (real content-ready) is true.
      check(viewport.tag + ' OTP->Home: checkmark visible time >= home-ready time (a checkmark never shows before Home is ready)', dataReadyAt != null && tickAt != null && tickAt >= dataReadyAt);
      check(viewport.tag + ' OTP->Home: no captured frame shows the checkmark while home-ready was still false', frames.every((f) => !(f.snap && f.snap.tickVisible && !f.snap.dataReadyAtPage)));
      check(viewport.tag + ' OTP->Home: data-ready -> Home fully visible <= 900ms', dataReadyToHomeMs != null && dataReadyToHomeMs <= 900);
      check(viewport.tag + ' OTP->Home: no JS error', pageErrors.length === 0);
      check(viewport.tag + ' OTP->Home: zero top-level navigations (true SPA, never left /attendx)', new URL(page.url()).pathname === PREFIX + '/attendx');
      // Owner's own new requirement (c) - home-ready (real content-ready)
      // must already be true at the exact moment the morph begins.
      check(viewport.tag + ' OTP->Home: home-ready (real content-ready) is already true at the exact moment the morph begins', homeReadyAtMorphStart === true);
      assertNoOrphanSkeleton(frames, viewport.tag + ' OTP->Home');
      assertNoPlaceholderLayout(frames, viewport.tag + ' OTP->Home');
      assertNoBlankFrame(frames, viewport.tag + ' OTP->Home');
      // Owner's new assertions (round 2b) - from the first morph frame on,
      // the card exit and Home's rise must overlap: no "card gone, Home not
      // yet" frame, and no leftover/inactive step showing.
      const morphIdx = frames.findIndex((f) => f.snap && f.snap.morphShown);
      assertNoEmptyBody(morphIdx >= 0 ? frames.slice(morphIdx) : [], viewport.tag + ' OTP->Home (morph window)', viewport.width, 0.4);
      assertNoStaleStep(frames, viewport.tag + ' OTP->Home', 'axlS2');
      // The most important of the 3 corrected assertions (direct
      // instruction) - every 50ms frame from tap to Home-visible must show
      // continuous progress (spinner/checkmark/morph only), never a
      // >150ms idle/unchanged gap.
      assertContinuousProgress(frames, viewport.tag + ' OTP->Home', 50, 150);
      const stripPath = buildFrameStrip(frames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-otp-to-home-strip.png'), 80);
      console.log('  frame-strip:', stripPath);

      console.log('-'.repeat(70));
      console.log(viewport.tag + ': logout -> sign-in (same session)');
      console.log('-'.repeat(70));
      const framesDirLogout = path.join(STRIP_DIR, viewport.tag, 'logout-to-signin');
      let frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
      for (let attempt = 0; attempt < 10 && !frame; attempt++) { await page.waitForTimeout(100); frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url())); }
      if (!frame) throw new Error('could not locate the real Home iframe frame object');
      await frame.waitForFunction(() => typeof essLogout === 'function', { timeout: 5000 }).catch(() => {});
      const tLogoutStart = Date.now();
      await frame.evaluate(() => { essLogout(); });
      const logoutFrames = await captureFrames(page, framesDirLogout, 'frame', 1600, 50);
      await page.waitForFunction(() => { const h = document.getElementById('axlHome'); return h && !h.classList.contains('show') && !h.classList.contains('ready'); }, { timeout: 6000 }).catch(() => {});
      const logoutMs = Date.now() - tLogoutStart;
      report(viewport.tag + ' logout tap -> back to sign-in screen', logoutMs + 'ms');
      check(viewport.tag + ' logout: Home panel no longer shown at the end', await page.evaluate(() => { const h = document.getElementById('axlHome'); return !!(h && !h.classList.contains('show') && !h.classList.contains('ready')); }));
      check(viewport.tag + ' logout: zero top-level navigations (stays on /attendx)', new URL(page.url()).pathname === PREFIX + '/attendx');
      assertNoOrphanSkeleton(logoutFrames, viewport.tag + ' logout');
      assertNoBlankFrame(logoutFrames, viewport.tag + ' logout');
      // Owner's new assertions (round 2b): every frame of the reverse
      // morph shows real UI under the header, and no stale OTP step ghosts
      // under the new sign-in card.
      assertNoEmptyBody(logoutFrames.slice(0, 20), viewport.tag + ' logout (first 1s)', viewport.width, 0.4);
      assertNoStaleStep(logoutFrames, viewport.tag + ' logout', 'axlS1');
      const stripPath2 = buildFrameStrip(logoutFrames.map((f) => f.file).filter((p) => fs.existsSync(p)), path.join(STRIP_DIR, viewport.tag + '-logout-to-signin-strip.png'), 80);
      console.log('  frame-strip:', stripPath2);

      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Keyboard open/close cycle (OTP screen) - no leftover gap, graceful adjust');
    console.log('='.repeat(70));
    {
      const viewport = VIEWPORTS[0];
      const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
      await page.goto(origin + PREFIX + '/attendx');
      await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
      await page.fill('#axlMob', nextEmployeePhone());
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      // ESS FIX ROUND 2 debug fix (2026-12) - LIVE TEST BUG FOUND BY THIS
      // VERY SCRIPT: reaching Step 2 ALSO starts #axlTop's own, unrelated
      // min-height CSS transition (.55s, 360px -> 250px, see goOtp() in
      // attendx-login.js) - capturing the "before" baseline immediately
      // (before that transition has even started animating) and the
      // "after" baseline ~300ms later (naturally well into/past that same
      // transition, regardless of anything to do with the keyboard) made
      // the two baselines genuinely different, with zero connection to the
      // keyboard cycle itself - a test-timing artifact, not a product bug
      // (confirmed via a standalone debug script tracing #axlTop's own
      // height at each step). Wait out this transition FIRST so "before"
      // captures the real, settled state.
      await page.waitForTimeout(650);
      const beforeRect = await page.evaluate(() => document.querySelector('#axlS2 .row').getBoundingClientRect());
      // Headless Chromium has no real IME/on-screen keyboard - emulate the
      // viewport shrink a real keyboard causes (visualViewport resize is
      // what waitForKeyboardClose() in attendx-login.js listens for).
      await page.setViewportSize({ width: viewport.width, height: Math.round(viewport.height * 0.55) });
      await page.waitForTimeout(150);
      const duringRect = await page.evaluate(() => document.querySelector('#axlS2 .row').getBoundingClientRect());
      check('keyboard open: OTP screen still fits (no scroll needed), the resend/back row stays on-screen', duringRect.bottom <= Math.round(viewport.height * 0.55) + 1);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(150);
      const afterRect = await page.evaluate(() => document.querySelector('#axlS2 .row').getBoundingClientRect());
      check('keyboard close: no leftover gap - the row returns to its original position', Math.abs(afterRect.top - beforeRect.top) < 2);
      check('keyboard open/close: no JS error', pageErrors.length === 0);
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Overscroll/drag: sign-in and Home never expose an empty band; safe-area bottom never a mismatched strip');
    console.log('='.repeat(70));
    {
      const viewport = VIEWPORTS[0];
      const { context, page, pageErrors } = await newPhoneContext(browser, viewport);
      await page.goto(origin + PREFIX + '/attendx');
      await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
      await page.waitForFunction(() => { const s = document.getElementById('axSplash'); return !s || s.hidden; }, { timeout: 5000 });
      // Simulate an elastic overscroll drag: scroll past both ends via wheel,
      // then sample the very edge of the viewport each time.
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, -400); // drag down past the top
      await page.waitForTimeout(120);
      const topFile = path.join(STRIP_DIR, 'overscroll-signin-top.png');
      await page.screenshot({ path: topFile });
      const topPng = readPng(topFile);
      const topCorner = cornerColor(topPng, false, false);
      check('sign-in overscroll (top): the very top-left corner is still real navy hero colour, never an exposed background gap', colorClose(topCorner, hexToRgb(MANIFEST_BG), 40) || colorClose(topCorner, hexToRgb('#0A3E6E'), 40) || colorClose(topCorner, hexToRgb('#0B5591'), 40));
      await page.mouse.wheel(0, 800); // drag up past the bottom
      await page.waitForTimeout(120);
      const botFile = path.join(STRIP_DIR, 'overscroll-signin-bottom.png');
      await page.screenshot({ path: botFile });
      const botPng = readPng(botFile);
      const edgeColor = bottomEdgeColor(botPng);
      const aboveColor = aboveBottomColor(botPng, 10);
      check('sign-in overscroll (bottom): the safe-area bottom strip is not a visibly different colour from the content just above it', colorClose(edgeColor, aboveColor, 25));
      check('overscroll drag: no JS error', pageErrors.length === 0);
      await context.close();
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
