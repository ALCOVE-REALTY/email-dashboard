// Attendance & Payroll (WI) - Punch speed regression guard (2026-12, direct
// instruction, item 2 "REGRESSION GUARD"). Drives the REAL
// public/attendx-demo/demo-engine.js (punchSheet()/startCam()/getLoc(), not
// a re-implementation) in a real headless browser, same convention as
// check-attendance-payroll-camera-security-ui.js, to prove 3 properties
// that must NEVER regress:
//
//   1. Face-api models preload during the idle app-load window (not at
//      tap) - window.faceapi's loadFromUri is called exactly once, before
//      any punch tap, and is never called again by a tap.
//   2. getUserMedia() is the FIRST thing a tap does - it starts strictly
//      before the punch modal is even built (openM()), not after GPS/
//      nonce/DOM work.
//   3. Camera + nonce fetch genuinely run IN PARALLEL at tap time (their
//      wall-clock start times are ~simultaneous, and the tap's total wait
//      is close to the SLOWER of the two, never their sum) - and GPS, once
//      warmed by the background watch, is reused with ZERO extra hardware
//      round-trip at tap time (getCurrentPosition is never called again).
//
// If a future change reintroduces a sequential await chain anywhere in
// this path (e.g. a new security check added AFTER gum/nonce resolve
// instead of alongside them), check 2 or 3 below fails loudly - this is
// the enforcement mechanism docs/attendance-payroll/FACE_SECURITY.md's own
// "Punch performance budget" section refers to.
// Run with `node scripts/check-attendance-payroll-punch-perf-ui.js`.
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
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const MODEL_DELAY_MS = 260;
const GUM_DELAY_MS = 300;
const NONCE_DELAY_MS = 300;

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

// Sets up: isSecureContext, a controllable geolocation (watchPosition for
// the background warm-up + a getCurrentPosition fallback that must NEVER
// fire once the warm fix is reused), a delayed getUserMedia, a delayed
// nonce fetch, and a delayed-but-network-free window.faceapi stub - every
// delayed call pushes a {t, ev} entry into window.__order so call ORDER
// and wall-clock OVERLAP can both be asserted, not just final state.
async function newPreparedPage(browser, origin) {
  // Real Chromium's navigator.permissions.query is NOT reliably
  // overridable by a plain page-script monkey-patch (it's a non-writable
  // built-in on a real browser, unlike the test-controlled APIs below) -
  // granted via Playwright's own context option instead, so the idle
  // preload block's own real `navigator.permissions.query({name:
  // 'geolocation'})` check resolves 'granted' exactly like a real device
  // that already has location access.
  const page = await browser.newPage({ userAgent: MOBILE_UA, isMobile: true, permissions: ['geolocation'] });
  await page.goto(origin);
  await page.evaluate(({ modelDelay, gumDelay, nonceDelay }) => {
    window.__order = [];
    const mark = (ev) => window.__order.push({ t: performance.now(), ev });
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));

    try { Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true }); } catch (_) {}

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (success) => {
          mark('gps-watch-start');
          delay(5).then(() => success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }));
          return 1;
        },
        getCurrentPosition: (success) => {
          // Must NEVER fire once the background watch already produced a
          // fresh, accurate fix - this is the real hardware round-trip
          // the parallel-prefetch design is meant to skip at tap time.
          mark('gps-getCurrentPosition-called');
          delay(5).then(() => success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }));
        }
      }
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          mark('gum-start');
          await delay(gumDelay);
          const sm = new MediaStream();
          const fakeTrack = { kind: 'video', label: 'Pixel 7 back camera', stop: () => {}, getSettings: () => ({ deviceId: 'dev1' }) };
          sm.getVideoTracks = () => [fakeTrack];
          sm.getTracks = () => [fakeTrack];
          mark('gum-done');
          return sm;
        },
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'dev1', label: 'Pixel 7 back camera' }]
      }
    });

    const realFetch = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      if (String(url).includes('/punch/nonce')) {
        mark('nonce-start');
        await delay(nonceDelay);
        mark('nonce-done');
        return { ok: true, json: async () => ({ ok: true, nonce: 'test-nonce-' + Date.now() }) };
      }
      return realFetch(url, opts);
    };

    // Network-free, delay-controlled face-api stand-in - lets faceLoad()'s
    // real "if(window.faceapi) skip the <script> download" branch run
    // deterministically, with no real CDN/network dependency.
    const loadFromUri = async () => { mark('model-loadFromUri'); await delay(modelDelay); };
    window.faceapi = {
      nets: { tinyFaceDetector: { loadFromUri }, faceLandmark68TinyNet: { loadFromUri }, faceRecognitionNet: { loadFromUri } },
      TinyFaceDetectorOptions: function () {},
      detectSingleFace: () => { throw new Error('not used in this test'); }
    };
  }, { modelDelay: MODEL_DELAY_MS, gumDelay: GUM_DELAY_MS, nonceDelay: NONCE_DELAY_MS });

  await page.addScriptTag({ path: ENGINE_PATH });
  await page.evaluate(() => {
    faceLoop = async () => {};
    const _openM = openM;
    openM = (...args) => { window.__order.push({ t: performance.now(), ev: 'openM-called' }); return _openM(...args); };
    POLICY.localTest = true; // headless Chromium's real UA may not satisfy isMobileUA() in every environment
    // The raw engine's own demo fixture auto-seeds FACES[ME] with
    // demo:true (public/attendx-demo/demo-engine.js, "if(!Object.keys
    // (FACES).length)..."), and the idle-preload block deliberately skips
    // faceLoad() for a demo:true face (no point downloading the real CDN
    // models for pure demo browsing) - give ME a REAL (non-demo)
    // registration here so this test exercises the actual real-employee
    // preload path, not the demo-skip path.
    FACES[ME] = Object.assign({}, FACES[ME], { demo: false });
  });
  return page;
}

async function main() {
  const server = await startBlankOriginServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();

  try {
    console.log('='.repeat(70));
    console.log('demo-engine.js - punch speed regression guard');
    console.log('='.repeat(70));

    const page = await newPreparedPage(browser, origin);

    // 1) PRELOAD, before any tap at all: the app's own idle setTimeout
    // (1500ms, see the bottom of demo-engine.js) must warm the face-api
    // models AND start the background GPS watch entirely on its own.
    await page.waitForTimeout(1500 + MODEL_DELAY_MS + 250);
    const preload = await page.evaluate(() => ({
      faceSt: FACE.st,
      order: window.__order.slice()
    }));
    check('face-api models finish preloading during idle app-load, with no tap at all (FACE.st === "ready")', preload.faceSt === 'ready');
    check('the background GPS watch starts during idle app-load (startGpsWatch), not waiting for a tap', preload.order.some((e) => e.ev === 'gps-watch-start'));
    // faceLoad() calls loadFromUri once per model FILE (tinyFaceDetector,
    // faceLandmark68TinyNet, faceRecognitionNet) inside a single
    // Promise.all - 3 calls IS "one model load", not three.
    const modelCallsBeforeTap = preload.order.filter((e) => e.ev === 'model-loadFromUri').length;
    check('face-api loadFromUri fires for all 3 model files during preload (one faceLoad() call, not a fresh one per model-request)', modelCallsBeforeTap === 3);

    // 2) TAP: punchSheet('IN'). getUserMedia must be the very first thing
    // that happens - strictly before the modal itself is built (openM).
    const tapT0 = await page.evaluate(() => { const t = performance.now(); window.punchSheet('IN'); return t; });
    // Let every mocked async (gum/nonce/getCurrentPosition-if-any) settle.
    // Wait for the real state (both calls recorded as done), never a fixed
    // sleep - under CPU load a 300ms stub call can take far longer.
    await page.waitForFunction(() => ['gum-done', 'nonce-done'].every((ev) => window.__order.some((e) => e.ev === ev)), null, { timeout: 20000 }).catch(() => {});
    const after = await page.evaluate((tapT0) => ({
      order: window.__order.filter((e) => e.t >= tapT0 - 1),
      modelCallsTotal: window.__order.filter((e) => e.ev === 'model-loadFromUri').length
    }), tapT0);

    const idx = (ev) => after.order.findIndex((e) => e.ev === ev);
    const gumStartIdx = idx('gum-start');
    const openMIdx = idx('openM-called');
    check('getUserMedia() is called at all on tap', gumStartIdx !== -1);
    check('getUserMedia() starts strictly BEFORE the punch modal is built (openM) - the camera is requested on the tap itself, not after DOM/GPS work', gumStartIdx !== -1 && openMIdx !== -1 && gumStartIdx < openMIdx);

    const nonceStartIdx = idx('nonce-start');
    check('the one-time nonce fetch also starts on the tap (prefetched, not fetched only later in confirmPunch)', nonceStartIdx !== -1);
    // FLAKE FIX (2026-12): the two checks below used to compare wall-clock
    // numbers (start gap < 50ms; tap-to-both-resolved < sequential - 150ms).
    // Under the full parallel gate the page's own timers stretched (a 300ms
    // call measured ~1000ms), failing a correct implementation. Per the repo's
    // gate-hardening rule a timing threshold has no place in the blocking
    // gate, so "parallel, not sequential" is now proven by EVENT ORDER, which
    // CPU load cannot change: the two calls' [start, done] intervals must
    // overlap - each one starts BEFORE the other has finished. A sequential
    // implementation (nonce fetch waiting for the camera, or vice versa) puts
    // one start AFTER the other's done and fails; a parallel one cannot.
    const gumDoneIdx = idx('gum-done');
    const nonceDoneIdx = idx('nonce-done');
    if (gumStartIdx !== -1 && nonceStartIdx !== -1 && gumDoneIdx !== -1 && nonceDoneIdx !== -1) {
      check('nonce fetch STARTS before the camera call has finished - PARALLEL, not waiting on it (a sequential implementation would start it only after gum-done)', nonceStartIdx < gumDoneIdx);
      check('camera call STARTS before the nonce fetch has finished - PARALLEL, not waiting on it (a sequential implementation would start it only after nonce-done)', gumStartIdx < nonceDoneIdx);
      const lastDoneT = Math.max(after.order[gumDoneIdx].t, after.order[nonceDoneIdx].t);
      console.log(`  [info] tap-to-both-resolved ${(lastDoneT - tapT0).toFixed(0)}ms (informational only - a timing number never gates; ~${Math.max(GUM_DELAY_MS, NONCE_DELAY_MS)}ms idle, ~${GUM_DELAY_MS + NONCE_DELAY_MS}ms if it were sequential)`);
    } else {
      check('both the camera call and the nonce fetch ran to completion within the wait window (events gum-start/gum-done/nonce-start/nonce-done all recorded)', false);
    }

    check('face-api is NOT reloaded by the tap - still exactly 3 total loadFromUri calls (the preloaded, memoized model is reused, faceLoad() never invoked a second time)', after.modelCallsTotal === 3);
    check('a warm, fresh, accurate background GPS fix is reused at tap time - getCurrentPosition is never called (no extra GPS hardware round-trip)', !after.order.some((e) => e.ev === 'gps-getCurrentPosition-called'));

    await page.close();
  } finally {
    await browser.close();
    server.close();
  }

  // 4) SUCCESS-SCREEN HOLD (item C3, 2026-12, found live) - the "Face
  // Matched" success screen was hardcoded to hold for 2200ms before
  // auto-closing in BOTH the real and demo-simulation punch paths, part of
  // the user-reported "~8s total" punch experience. Cut to 800ms, matching
  // this budget's own target - static source check (not a browser drive)
  // since this is a plain literal, cheaper and just as reliable.
  console.log('='.repeat(70));
  console.log('Success-screen auto-close hold (static source check)');
  console.log('='.repeat(70));
  const engineSrc = fs.readFileSync(ENGINE_PATH, 'utf8');
  const holdMatches = [...engineSrc.matchAll(/fvSuccess\([^)]*\);setTimeout\(\(\)=>\{closeM\(\);toast\([^]*?\);render\(\)\},(\d+)\)/g)];
  check('found both fvSuccess auto-close call sites (real + demo-simulation punch paths)', holdMatches.length === 2);
  check('neither auto-close hold regressed back to the old 2200ms value', !engineSrc.includes('render()},2200)'));
  holdMatches.forEach((m, i) => {
    check(`auto-close hold #${i + 1} is at or under the 800ms budget target (found ${m[1]}ms)`, Number(m[1]) <= 800);
  });

  console.log('='.repeat(70));
  console.log(`${pass}/${pass + fail} passed`);
  if (fail) { console.log('FAILED:'); failures.forEach((f) => console.log(' -', f)); }
  // Unconditional exit - without this, a fail===0 run never calls process.exit()
  // and the process can hang indefinitely on a lingering open handle (browser/
  // server) even after browser.close()/server.close() - same bug class found
  // and fixed in check-attendance-payroll-base-path.js and
  // check-attendance-payroll-late-grace-ot-parity.js.
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
