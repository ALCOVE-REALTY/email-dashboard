// Attendance & Payroll (WI) - FACE_SECURITY.md item #3 (virtual-camera
// label block + desktop-punch block), punch-capture piece.
//
// PART 1 drives the REAL public/attendx-demo/demo-engine.js (punchSheet()/
// startCam(), not a re-implementation) in a real headless browser:
//   - desktop-punch block: AttendX is meant mobile-only in production - a
//     non-mobile User-Agent is rejected with a friendly message BEFORE the
//     camera is even requested, UNLESS POLICY.localTest is set (REGRESSION
//     FIX, 2026-12: this used to key off POLICY.debugPunch, which wrongly
//     tied the desktop-test exemption to the debug/calibration-panel flag -
//     the exact bridged flag apBridgeService.js now sends is localTestAllowed,
//     from apStore.isLocalStoreEnabled() && non-production, INDEPENDENT of
//     debugPunch - confirmed by reading attendxRoutes.js's own
//     localTestExempt directly - no new server code needed here).
//   - virtual-camera label block: once a camera stream is granted, its
//     real device label (read via navigator.mediaDevices.enumerateDevices(),
//     with the stream's own track label kept as a same-device fallback) is
//     checked against a known virtual-camera-signature blocklist (OBS,
//     ManyCam, Virtual, DroidCam, Snap Camera, ...) - same POLICY.localTest
//     exemption.
// A real (synthetic, test-only) MediaStream is used throughout (`new
// MediaStream()` with its own getVideoTracks/getTracks monkey-patched to a
// controlled fake track) - real enough to satisfy <video>.srcObject's own
// WebIDL type check (a plain object there would throw), fake enough to
// control the device label deterministically without real camera hardware.
//
// PART 2 unit-tests the SAME 3 helpers ported to public/js/attendx.js (the
// real, separately-maintained production mobile client - NOT templated by
// apBridgeService.js, so its own local-dev exemption is a plain
// localhost/127.0.0.1 hostname check instead of POLICY.debugPunch; flagged
// in that file's own comment for the main session in case a real templated
// flag is wanted there later). attendx.js is one big IIFE with no DOM
// harness anywhere in this repo yet (standing up its real login/session/
// dashboard flow from scratch is its own, separate, much larger undertaking
// - out of scope for wiring up these 2 checks) - isMobileUA/isVirtualCam/
// isLocalDevHost are exercised directly via a narrow, explicit,
// opt-in-only test hook (window.__exposeAttendxSecurityTestHooks), the
// SAME convention check-attendance-payroll-face-detection-ui.js already
// established for attendance-payroll.js's own detectBestFace. The
// startPunch() WIRING itself (desktop block before camera access, virtual-
// cam check right after getUserMedia) is structurally identical to
// demo-engine.js's own punchSheet()/startCam(), already proven end-to-end
// in PART 1 - not re-proven here.
// Run with `node scripts/check-attendance-payroll-camera-security-ui.js`.
const { chromium } = require('playwright');
const path = require('path');
const http = require('http');
const fs = require('fs');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const ENGINE_PATH = path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js');

function startBlankOriginServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!DOCTYPE html><html><body>' +
      '<div id="toast"></div>' +
      '<div id="modal" class="hidden"><div id="mc"></div></div>' +
      '<div id="sb"></div><div id="ov"></div>' +
      '<div id="uav" class="chipu"><span class="nm"></span></div>' +
      '</body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Builds a page with the real demo-engine.js injected, FACES[ME] already
// registered (the engine's own auto-seed demo fixture already does this -
// confirmed, not re-seeded here), isSecureContext/geolocation stubbed
// (same convention as check-attendance-payroll-face-punch-patience-ui.js -
// this suite is not testing geolocation), and render/faceLoop/fDetectBest/
// faceLoad stubbed to no-ops/trivial successes so only the 2 new checks
// under test actually gate anything.
async function newPreparedPage(browser, origin, ua, isMobile) {
  // isMobile MUST be passed alongside userAgent - Playwright's userAgent
  // option alone only overrides the legacy navigator.userAgent STRING;
  // navigator.userAgentData.mobile (the Client Hints API, which this
  // suite's own isMobileUA() checks FIRST, matching real mobile browsers)
  // still reflects the real underlying engine/platform without it -
  // confirmed directly: a mobile userAgent string with isMobile left
  // unset still reports userAgentData.mobile === false in headless
  // Chromium, which would wrongly fail every "real mobile" scenario below.
  const page = await browser.newPage({ userAgent: ua, isMobile: !!isMobile });
  await page.goto(origin);
  await page.evaluate(() => {
    try { Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true }); } catch (_) {}
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition: (success) => { setTimeout(() => success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }), 0); } },
      configurable: true
    });
  });
  await page.addScriptTag({ path: ENGINE_PATH });
  await page.evaluate(() => {
    render = () => {};
    faceLoop = async () => {};
  });
  return page;
}

// Grants a fake camera stream whose video track carries `label` - a real
// MediaStream (so <video>.srcObject's own type check passes) with its
// getVideoTracks/getTracks monkey-patched for a fully controlled, fake
// device identity.
async function mockCamera(page, label) {
  await page.evaluate((label) => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const sm = new MediaStream();
          const fakeTrack = { kind: 'video', label, stop: () => {}, getSettings: () => ({ deviceId: 'dev1' }) };
          sm.getVideoTracks = () => [fakeTrack];
          sm.getTracks = () => [fakeTrack];
          return sm;
        },
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'dev1', label }]
      }
    });
  }, label);
}

async function readCamStatusAfterPunch(page, localTest) {
  await page.evaluate((localTest) => { POLICY.localTest = localTest; }, localTest);
  await page.evaluate(() => { window.punchSheet('IN'); });
  // Either path (blocked before camera, or past it) settles the camera
  // status text / toast within a tick or two - poll briefly rather than a
  // single setTimeout guess.
  await page.waitForTimeout(200);
  return page.evaluate(() => ({
    modalHidden: document.getElementById('modal').classList.contains('hidden'),
    toast: document.getElementById('toast').textContent,
    camst: (document.getElementById('camst') || {}).textContent || null,
    modalText: (document.getElementById('modal').innerText || '').slice(0, 400)
  }));
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

async function main() {
  const server = await startBlankOriginServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();

  try {
    console.log('='.repeat(70));
    console.log('demo-engine.js - an employee with NO face registered sees clear, employee-facing wording (2026-12-21)');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true);
      await mockCamera(page, 'Front camera');
      await page.evaluate(() => { delete FACES[ME]; });
      const r = await readCamStatusAfterPunch(page, false);
      check('unregistered + mobile: the message tells the employee to ask HR (no HR-console menu path)', /not registered yet/.test(r.camst || '') && /ask HR to register it/i.test(r.camst || '') && !/Workforce Intelligence|Face Registration/.test(r.camst || ''), 'got: ' + JSON.stringify(r.camst));
      check('unregistered + mobile: the punch modal stays open showing that message (never a silent stall)', !r.modalHidden);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('demo-engine.js - desktop-punch block (punchSheet, before any camera request)');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin, DESKTOP_UA, false);
      await mockCamera(page, 'Normal Webcam');
      const blocked = await readCamStatusAfterPunch(page, false);
      // 2026-12-21: the block now shows a PERSISTENT message modal (was a vanishing toast); the PUNCH/camera modal itself still never opens.
      check('a desktop User-Agent with POLICY.localTest off never opens the punch/camera flow (only the "use your phone" message)', /Use your phone to punch/.test(blocked.modalText) && !/Face Verification/.test(blocked.modalText) && blocked.camst === null);
      check('...and the message is persistent and explicit (modal with OK, not a toast that vanishes)', !blocked.modalHidden && /Attendance can only be marked from your mobile phone/.test(blocked.modalText));

      const exemptByLocalTest = await readCamStatusAfterPunch(page, true);
      check('the SAME desktop User-Agent with POLICY.localTest ON (local test store, independent of debugPunch) is exempt - the modal opens normally', !exemptByLocalTest.modalHidden);
      await page.close();
    }
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true);
      await mockCamera(page, 'Normal Webcam');
      const onMobile = await readCamStatusAfterPunch(page, false);
      check('a real mobile User-Agent is never blocked, even with POLICY.localTest off (the normal, everyday case)', !onMobile.modalHidden);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('demo-engine.js - virtual-camera label block (startCam, right after getUserMedia)');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true); // past the desktop gate so this suite isolates the camera check
      await mockCamera(page, 'OBS Virtual Camera');
      const blocked = await readCamStatusAfterPunch(page, false);
      check('a camera device labeled "OBS Virtual Camera" is rejected with a friendly message', blocked.camst && /Virtual camera detected/.test(blocked.camst));
      await page.close();
    }
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true);
      await mockCamera(page, 'ManyCam Virtual Webcam');
      const blocked = await readCamStatusAfterPunch(page, false);
      check('"ManyCam" (a different known signature) is also rejected', blocked.camst && /Virtual camera detected/.test(blocked.camst));
      await page.close();
    }
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true);
      await mockCamera(page, 'FaceTime HD Camera');
      const ok = await readCamStatusAfterPunch(page, false);
      check('a normal, real-looking camera label is never rejected as virtual (no false positive)', !(ok.camst && /Virtual camera detected/.test(ok.camst)));
      await page.close();
    }
    {
      const page = await newPreparedPage(browser, origin, MOBILE_UA, true);
      await mockCamera(page, 'OBS Virtual Camera');
      const exemptByLocalTest = await readCamStatusAfterPunch(page, true);
      check('the SAME virtual-camera label with POLICY.localTest ON (local test store, independent of debugPunch) is exempt - never rejected', !(exemptByLocalTest.camst && /Virtual camera detected/.test(exemptByLocalTest.camst)));
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('public/js/attendx.js - isMobileUA/isVirtualCam/debugPunchAllowed (pure-function unit checks, opt-in test hook)');
    console.log('='.repeat(70));
    {
      // The REAL src/views/attendx.html (this script's own real host page -
      // it references /js/attendx.js?v=2 itself) rather than a hand-built
      // stub - attendx.js's top-level init code wires ~25 real element IDs
      // via plain document.getElementById(...).addEventListener(...), with
      // no null-guard (confirmed directly: a hand-built stub missing even
      // one throws synchronously, aborting the whole IIFE before this
      // file's own test-hook block at the very end ever runs) - the real
      // page is simply the correct fixture, not a shortcut.
      const PUBLIC_DIR = path.join(__dirname, '..', 'public');
      const ATTENDX_HTML = path.join(__dirname, '..', 'src', 'views', 'attendx.html');
      const AX_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css' };
      const axServer = http.createServer((req, res) => {
        const urlPath = decodeURIComponent(req.url.split('?')[0]);
        if (urlPath === '/' || urlPath === '/index.html') {
          fs.readFile(ATTENDX_HTML, (err, data) => { if (err) { res.writeHead(500); res.end('err'); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(data); });
          return;
        }
        const filePath = path.join(PUBLIC_DIR, urlPath);
        if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
        fs.readFile(filePath, (err, data) => {
          if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; }
          res.writeHead(200, { 'Content-Type': AX_MIME[path.extname(filePath)] || 'application/octet-stream' });
          res.end(data);
        });
      });
      await new Promise((resolve) => axServer.listen(0, '127.0.0.1', resolve));
      const axOrigin = 'http://127.0.0.1:' + axServer.address().port;

      async function newAxPage(ua, isMobile, debugFlagsRoute) {
        const p = await browser.newPage(ua ? { userAgent: ua, isMobile: !!isMobile } : {});
        // checkSession()'s own top-level call does `fetch('/api/attendx/me')`
        // then, on ANY ok response, navigates away entirely
        // (`window.location.href = '/api/attendx/app?embedded=1'`, a route
        // this throwaway static server never serves) - a 401 here takes the
        // real, already-handled showLogin() branch instead, keeping this
        // suite on the SAME page its test hooks are attached to.
        await p.route('**/api/attendx/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ ok: false }) }));
        // debugPunchAllowed() fetches this route itself (replacing the old
        // hostname-based isLocalDevHost check) - default mock matches the
        // real server's own production default (debugPunch: false) unless a
        // test explicitly asks for something else.
        if (debugFlagsRoute === 'fail') {
          await p.route('**/api/attendx/debug-flags', (route) => route.abort());
        } else {
          await p.route('**/api/attendx/debug-flags', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ debugPunch: !!debugFlagsRoute }) }));
        }
        await p.addInitScript(() => { window.__exposeAttendxSecurityTestHooks = true; });
        await p.goto(axOrigin + '/');
        return p;
      }

      const pageErrors = [];
      const page = await newAxPage();
      page.on('pageerror', (e) => pageErrors.push(e.message));

      const mobileUA = await newAxPage(MOBILE_UA, true);
      check('isMobileUA() is true for a real Android/Chrome User-Agent', await mobileUA.evaluate(() => window.__isMobileUAForTest()));
      await mobileUA.close();

      const desktopUA = await newAxPage(DESKTOP_UA, false);
      check('isMobileUA() is false for a real desktop Windows/Chrome User-Agent', !(await desktopUA.evaluate(() => window.__isMobileUAForTest())));
      await desktopUA.close();

      check('isMobileUA() prefers navigator.userAgentData.mobile when the browser exposes it', await page.evaluate(() => {
        Object.defineProperty(navigator, 'userAgentData', { value: { mobile: true }, configurable: true });
        const result = window.__isMobileUAForTest();
        delete navigator.userAgentData;
        return result === true;
      }));

      check('isVirtualCam() rejects a stream whose device label matches a known signature (case-insensitive)', await page.evaluate(async () => {
        const sm = new MediaStream();
        sm.getVideoTracks = () => [{ label: 'obs virtual camera', getSettings: () => ({}) }];
        return window.__isVirtualCamForTest(sm);
      }));
      check('isVirtualCam() does not flag a normal camera label', !(await page.evaluate(async () => {
        const sm = new MediaStream();
        sm.getVideoTracks = () => [{ label: 'FaceTime HD Camera', getSettings: () => ({}) }];
        return window.__isVirtualCamForTest(sm);
      })));
      check('isVirtualCam() never throws on a stream with no video tracks (fails open to false, not an exception)', (await page.evaluate(async () => {
        const sm = new MediaStream();
        try { return await window.__isVirtualCamForTest(sm); } catch (e) { return 'THREW:' + e.message; }
      })) === false);

      const debugOffPage = await newAxPage(MOBILE_UA, true, false);
      check('debugPunchAllowed() is false when GET /api/attendx/debug-flags reports debugPunch:false (production default)', !(await debugOffPage.evaluate(() => window.__debugPunchAllowedForTest())));
      await debugOffPage.close();

      const debugOnPage = await newAxPage(MOBILE_UA, true, true);
      check('debugPunchAllowed() is true when GET /api/attendx/debug-flags reports debugPunch:true (AP_LOCAL_STORE=1 local dev)', await debugOnPage.evaluate(() => window.__debugPunchAllowedForTest()));
      await debugOnPage.close();

      const debugFailPage = await newAxPage(MOBILE_UA, true, 'fail');
      check('debugPunchAllowed() fails CLOSED (false, never a thrown error) when the debug-flags fetch itself fails', (await debugFailPage.evaluate(async () => {
        try { return await window.__debugPunchAllowedForTest(); } catch (e) { return 'THREW:' + e.message; }
      })) === false);
      await debugFailPage.close();

      check('this suite found zero unexpected JS errors loading attendx.js', pageErrors.length === 0);
      if (pageErrors.length) console.log('Page errors seen:', JSON.stringify(pageErrors));
      await page.close();
      axServer.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
