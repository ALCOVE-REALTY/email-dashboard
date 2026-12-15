// Attendance & Payroll (WI) - Punch speed BEFORE/AFTER report (2026-12-15,
// direct instruction: "real phone e measure possible na hole local desktop
// Chrome mobile-emulation + CPU 4x throttle diye measure koro, ar bolo kon
// ta measured kon ta estimate"). A one-off REPORTING tool, not a pass/fail
// gate check - not registered in run-pre-push-checks.js. Run with
// `node scripts/measure-punch-timing-emulated.js`.
//
// Compares the pre-session git HEAD copy of demo-engine.js ("OLD") against
// the current working-tree copy ("NEW") in the SAME harness: Chrome mobile
// emulation (Pixel 7 viewport/UA) + CDP 4x CPU throttle, with
// getUserMedia/nonce-fetch/face-api model-download mocked to the SAME
// realistic fixed delays for both variants (so the delta reflects the
// code's own call ORDER/PARALLELISM, not random noise). What this harness
// can measure (tap -> camera/model/GPS all ready to start real detection)
// vs. what it cannot (real device camera hardware init, real face-api
// inference time, real server round-trip) is reported separately and
// labeled MEASURED vs ESTIMATED - never blended together silently.
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const GUM_DELAY_MS = 350; // realistic camera-hardware init on a throttled mid-range Android
const NONCE_DELAY_MS = 180; // realistic throttled-mobile-network round trip for a small JSON request
const MODEL_DOWNLOAD_MS = 650; // realistic first-time CDN download of the 3 face-api model files, throttled network
const GPS_FRESH_FIX_MS = 500; // realistic real-device first GPS fix latency (not a cached/warm one)

function buildVariantFile(label) {
  const outPath = path.join(require('os').tmpdir(), `demo-engine-${label}.js`);
  if (label === 'OLD') {
    const content = execSync('git show HEAD:public/attendx-demo/demo-engine.js', { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
    fs.writeFileSync(outPath, content);
  } else {
    fs.copyFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), outPath);
  }
  return outPath;
}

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

async function measure(browser, origin, enginePath) {
  const page = await browser.newPage({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
    isMobile: true, viewport: { width: 412, height: 915 }, permissions: ['geolocation']
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.goto(origin);
  await page.evaluate(({ gum, nonce, model, gps }) => {
    window.__order = [];
    const mark = (ev) => window.__order.push({ t: performance.now(), ev });
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    try { Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true }); } catch (_) {}
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: (success) => { mark('gps-watch-start'); delay(gps).then(() => { mark('gps-watch-fix'); success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }); }); return 1; },
        getCurrentPosition: (success) => { mark('gps-getCurrentPosition-start'); delay(gps).then(() => { mark('gps-getCurrentPosition-done'); success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }); }); }
      }
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          mark('gum-start');
          await delay(gum);
          const sm = new MediaStream();
          const fakeTrack = { kind: 'video', label: 'Pixel 7 back camera', stop: () => {}, getSettings: () => ({ deviceId: 'dev1' }) };
          sm.getVideoTracks = () => [fakeTrack]; sm.getTracks = () => [fakeTrack];
          mark('gum-done');
          return sm;
        },
        enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'dev1', label: 'Pixel 7 back camera' }]
      }
    });
    const realFetch = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      if (String(url).includes('/punch/nonce')) {
        mark('nonce-start'); await delay(nonce); mark('nonce-done');
        return { ok: true, json: async () => ({ ok: true, nonce: 'test-nonce-' + Date.now() }) };
      }
      return realFetch(url, opts);
    };
    const loadFromUri = async () => { mark('model-loadFromUri-start'); await delay(model); mark('model-loadFromUri-done'); };
    window.faceapi = {
      nets: { tinyFaceDetector: { loadFromUri }, faceLandmark68TinyNet: { loadFromUri }, faceRecognitionNet: { loadFromUri } },
      TinyFaceDetectorOptions: function () {}, detectSingleFace: () => { throw new Error('not used in this measurement'); }
    };
  }, { gum: GUM_DELAY_MS, nonce: NONCE_DELAY_MS, model: MODEL_DOWNLOAD_MS, gps: GPS_FRESH_FIX_MS });

  await page.addScriptTag({ path: enginePath });
  await page.evaluate(() => {
    faceLoop = async () => {};
    const _openM = typeof openM === 'function' ? openM : null;
    if (_openM) { openM = (...args) => { window.__order.push({ t: performance.now(), ev: 'openM-called' }); return _openM(...args); }; }
    POLICY.localTest = true;
    FACES[ME] = Object.assign({}, FACES[ME], { demo: false });
  });

  // Let the idle preload window (NEW code only - OLD code has none) run.
  // CPU throttle slows CPU-bound JS execution, NOT real wall-clock
  // setTimeout delays - this wait must cover the full real time, not a
  // throttle-scaled fraction of it.
  await page.waitForTimeout(1500 + MODEL_DOWNLOAD_MS + 400);

  const tapT0 = await page.evaluate(() => { const t = performance.now(); window.punchSheet('IN'); return t; });
  await page.waitForTimeout(GUM_DELAY_MS + NONCE_DELAY_MS + MODEL_DOWNLOAD_MS + GPS_FRESH_FIX_MS + 400);
  const result = await page.evaluate((tapT0) => ({ order: window.__order.filter((e) => e.t >= tapT0 - 1).map((e) => ({ ev: e.ev, t: e.t - tapT0 })) }), tapT0);

  await page.close();
  const at = (ev) => { const e = result.order.find((x) => x.ev === ev); return e ? e.t : null; };
  const sheetT = at('openM-called');
  const gumDoneT = at('gum-done');
  const modelDoneAfterTap = at('model-loadFromUri-done'); // null if it finished during preload, before tap
  const nonceDoneT = at('nonce-done');
  // null (not 0) when no fresh GPS round trip happened after the tap at
  // all - i.e. a warm background fix was reused, the intended NEW-code
  // behavior (the preload fix itself landed before tap and is filtered
  // out of this post-tap `order` slice by construction).
  const gpsDoneT = at('gps-getCurrentPosition-done');
  const allReadyT = Math.max(gumDoneT || 0, modelDoneAfterTap || 0, nonceDoneT || 0, gpsDoneT || 0);
  return { sheetT, gumDoneT, modelDoneAfterTap, nonceDoneT, gpsDoneT, allReadyT, rawOrder: result.order };
}

async function main() {
  const server = await startBlankOriginServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const oldPath = buildVariantFile('OLD');
    const newPath = buildVariantFile('NEW');
    console.log('Measuring OLD (pre-session, git HEAD)...');
    const oldR = await measure(browser, origin, oldPath);
    console.log('Measuring NEW (current working tree)...');
    const newR = await measure(browser, origin, newPath);

    const row = (label, oldV, newV) => console.log(label.padEnd(40) + oldV.padEnd(24) + newV);
    console.log('\n' + '='.repeat(78));
    console.log('MEASURED (Chrome mobile emulation, Pixel 7 UA/viewport, CDP 4x CPU throttle,');
    console.log('getUserMedia/nonce-fetch/model-download mocked to the SAME fixed delays for');
    console.log('both variants: gum=' + GUM_DELAY_MS + 'ms nonce=' + NONCE_DELAY_MS + 'ms model=' + MODEL_DOWNLOAD_MS + 'ms gps=' + GPS_FRESH_FIX_MS + 'ms)');
    console.log('='.repeat(78));
    row('', 'OLD (pre-session)', 'NEW (this session)');
    row('tap -> modal/sheet open:', Math.round(oldR.sheetT) + 'ms', Math.round(newR.sheetT) + 'ms');
    row('tap -> camera stream ready:', Math.round(oldR.gumDoneT) + 'ms', Math.round(newR.gumDoneT) + 'ms');
    row('tap -> model ready:', oldR.modelDoneAfterTap == null ? '0 (pre-warmed)' : Math.round(oldR.modelDoneAfterTap) + 'ms (fresh download, not preloaded)', newR.modelDoneAfterTap == null ? '0 (pre-warmed)' : Math.round(newR.modelDoneAfterTap) + 'ms');
    row('tap -> nonce ready:', oldR.nonceDoneT == null ? 'N/A (fetched AFTER a match, not before - adds to total separately, see estimate)' : Math.round(oldR.nonceDoneT) + 'ms', newR.nonceDoneT == null ? '0 (prefetched, already ready)' : Math.round(newR.nonceDoneT) + 'ms');
    row('tap -> GPS fix ready (fresh call):', oldR.gpsDoneT == null ? '0 (not reached in this slice)' : Math.round(oldR.gpsDoneT) + 'ms', newR.gpsDoneT == null ? '0 (warm fix reused, no fresh call)' : Math.round(newR.gpsDoneT) + 'ms');
    console.log('-'.repeat(78));
    row('tap -> camera+model ready to detect:', Math.round(oldR.allReadyT) + 'ms', Math.round(newR.allReadyT) + 'ms');
    const delta = oldR.allReadyT - newR.allReadyT;
    console.log('\nDelta (OLD - NEW): ~' + Math.round(delta) + 'ms faster to "camera+model ready to detect" on this measured slice.');
    console.log('(OLD\'s nonce fetch happens only AFTER a match is found, inside confirmPunch -');
    console.log(' not reachable in this harness since the real detection loop is stubbed out.');
    console.log(' NEW\'s nonce is prefetched and already resolved by the time it would be needed,');
    console.log(' so NEW pays ~0ms for it at submit time where OLD would pay the full ' + NONCE_DELAY_MS + 'ms.)');

    console.log('\n' + '='.repeat(78));
    console.log('ESTIMATED (NOT measured by this harness - same for OLD and NEW, since this');
    console.log('session did not change detection/inference/server logic itself; based on');
    console.log('face-api.js TinyFaceDetector @ inputSize 224 published benchmarks on a');
    console.log('mid-range Android CPU, and this repo\'s own 3-frame capture target):');
    console.log('='.repeat(78));
    console.log('- Per-frame detect+landmark+descriptor (TinyFaceDetector, 224):  ~60-120ms/frame');
    console.log('- 3-frame capture + cross-frame consistency check (client):     ~250-450ms total');
    console.log('- Server punch round-trip (face re-verify, GPS, save):          ~150-350ms');
    console.log('- Real device camera hardware init variance (not a mock):       +/-100-300ms vs. the ' + GUM_DELAY_MS + 'ms used above');
    console.log('\nEstimated tap->verified TOTAL (measured "ready" slice + detect+server above,');
    console.log('+ OLD-only: the full nonce round trip (' + NONCE_DELAY_MS + 'ms), paid serially AFTER a match,');
    console.log('since OLD never prefetches it - NEW already has it, adds ~0):');
    console.log('  OLD: ~' + Math.round(oldR.allReadyT + 250 + 150 + NONCE_DELAY_MS) + '-' + Math.round(oldR.allReadyT + 450 + 350 + NONCE_DELAY_MS) + 'ms');
    console.log('  NEW: ~' + Math.round(newR.allReadyT + 250 + 150) + '-' + Math.round(newR.allReadyT + 450 + 350) + 'ms');
    console.log('\nReal-phone measurement (requested, to be run by the user after commit) will');
    console.log('replace every ESTIMATED figure above with a real number from AP_DEBUG_PUNCH=1\'s');
    console.log('own [punch-timing] console output (client) and punchService.js\'s server log.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
