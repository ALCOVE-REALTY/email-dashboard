// Attendance & Payroll (WI) - FACE_SECURITY.md item #9 (multiple-face-in-
// frame reject) - BOTH pieces: registration AND live punch capture.
//
// CORRECTION (2026-12-13): an earlier pass through this suite's own header
// claimed "punch-capture's own piece, if any, is server-verified and out of
// this UI worktree's scope" - that was wrong. Re-reading FACE_SECURITY.md
// item #9 directly: "The real production punch capture (demo-engine.js
// lines 251-252) and the mobile AttendX app (public/js/attendx.js line 457)
// both call face-api.js's detectSingleFace - this silently returns only the
// HIGHEST-SCORING face when 2+ are present" is an explicit, named CLIENT-side
// gap (only the server-side RE-check of a client-reported facesDetected count
// is out of this worktree's scope, same split as every other item here) -
// confirmed by grepping both files: both still called detectSingleFace in
// their live faceLoop() before this fix. PART 3 below closes that gap
// (detectSingleFace -> detectAllFaces + a count>1 reject, mirroring the
// registration-flow pattern PART 1/2 already prove) and tests it directly
// against both real files' real faceLoop().
//
// PART 1/2 (registration-flow pieces, unchanged by the above correction):
// reading both real registration code paths before writing this suite found
// the client-side reject ALREADY IMPLEMENTED in both (confirmed via `git log
// -S` - predates FACE_SECURITY.md's 2026-12-10 "Ekhon ache: Nothing...
// Registration... never rejecting on a count > 1" note for registration,
// which appears to describe `public/js/attendance-payroll.js`'s detectBestFace
// HELPER in isolation - true of that helper alone - but misses that its own
// caller, right at the real `apFacePhotoInput` change handler, already does
// reject on `detections.length > 1`; the demo's own single-employee
// `fregProcess` has the identical guard):
//   - `public/js/attendance-payroll.js` (real console registration):
//     `detectBestFace()`'s own `detectAllFaces` scan already filters to
//     `score >= 0.5` (the "sane confidence floor" item 9 asks for) before its
//     caller rejects on `detections.length > 1` with a friendly message.
//   - `public/attendx-demo/demo-engine.js`'s `fregProcess` (demo single-
//     employee registration): identical shape, same confidence floor
//     (face-api.js's own `scoreThreshold: 0.5` per inputSize + the same
//     `.filter(x=>x.detection.score>=.5)`), same reject-on-count>1 message.
//     (The demo's BULK registration path, `faceBulkCheckOne`, has its own
//     identical guard, already covered by
//     check-attendance-payroll-bulk-face-ui.js - not re-tested here.)
// No code change was needed for item #9's registration piece - this suite
// closes the real gap instead: NEITHER path had its own regression test
// confirming the reject actually fires end-to-end (item 16's "test lands
// with its own fix" rule, applied retroactively to an already-shipped fix
// that had never been covered).
// Run with `node scripts/check-attendance-payroll-registration-multi-face-ui.js`.
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const ALL_VIEWS_ALLOWED = ['apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apHods', 'apShifts', 'apLeaveAssign', 'apLocations', 'apHolidays', 'apFaces', 'apPolicy', 'apSalary', 'apPayroll', 'apReports', 'apOrg', 'apAudit', 'apSectionAccess'];

// Same shape as check-attendance-payroll-camera-security-ui.js's own helper
// of the same name - a blank-origin static server for PART 3's direct
// demo-engine.js faceLoop() drive (punchSheet()'s own modal needs #toast/
// #modal/#mc/#sb/#ov/#uav present in the page before the script loads).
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

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/workforce.html' || urlPath === '/') {
      fs.readFile(WORKFORCE_HTML, (err, data) => { if (err) { res.writeHead(500); res.end('err'); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(data); });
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

// Builds a tiny, real, decodable JPEG (a 4x4 filled square) as base64 - a
// real file is required: the registration flow genuinely reads the photo
// via a real <img> load before any face-detection step runs.
async function makeTestJpegBase64(browser) {
  const page = await browser.newPage();
  const b64 = await page.evaluate(() => new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 4;
    c.getContext('2d').fillRect(0, 0, 4, 4);
    c.toBlob((blob) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(blob);
    }, 'image/jpeg');
  }));
  await page.close();
  return b64;
}

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  const jpegB64 = await makeTestJpegBase64(browser);
  const jpegBuffer = Buffer.from(jpegB64, 'base64');

  try {
    console.log('='.repeat(70));
    console.log('Real console registration (public/js/attendance-payroll.js, apFacePhotoInput) - end-to-end, real DOM, real file upload');
    console.log('='.repeat(70));
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const allErrors = [];
      page.on('console', (msg) => { if (msg.type() === 'error') allErrors.push(msg.text()); });
      page.on('pageerror', (err) => allErrors.push(err.message));
      page.on('dialog', (d) => d.dismiss().catch(() => {}));

      await page.route('**/api/attendance/my-access', (route) => {
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, isOwner: true, active: true, permission: 'Owner', allowedViews: ALL_VIEWS_ALLOWED }) });
      });
      await page.route('**/api/**', (route) => {
        const method = route.request().method();
        if (method !== 'GET') { route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }); return; }
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, items: [], employees: [], faceThreshold: 0.5, livenessMode: 'ai' }) });
      });

      await page.goto(base + '/workforce.html', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(300);
      await page.evaluate(() => { if (window.setView) window.setView('apFaces', { resetHistory: true }); });
      await page.waitForTimeout(300);
      const viewVisible = await page.$eval('#apFacesView', (el) => !el.hidden).catch(() => false);
      check('apFaces view opens via window.setView (the exact function a real tile click invokes)', viewVisible);

      // window.faceapi is mocked PER SCENARIO (before each upload) so
      // detectBestFace's real multi-size scan runs for real against a
      // controlled set of canned detections - only the model itself is
      // fake, not any of this file's own decision logic.
      async function uploadAndReadStatus(detections) {
        await page.evaluate((dets) => {
          window.faceapi = {
            TinyFaceDetectorOptions: function (o) { this.inputSize = o.inputSize; this.scoreThreshold = o.scoreThreshold; },
            nets: { tinyFaceDetector: { loadFromUri: async () => {} }, faceLandmark68TinyNet: { loadFromUri: async () => {} }, faceRecognitionNet: { loadFromUri: async () => {} } },
            detectAllFaces(canvas, opts) {
              const results = (opts.inputSize === 320 ? dets : []).map((d) => ({ detection: { box: d.box, score: d.score }, descriptor: new Float32Array(128) }));
              return { withFaceLandmarks: () => ({ withFaceDescriptors: async () => results }) };
            }
          };
        }, detections);
        await page.locator('#apFacePhotoInput').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpegBuffer });
        await page.waitForFunction(() => {
          const t = document.getElementById('apFaceDetectStatus').textContent;
          return t && !/Loading|Checking/.test(t);
        }, { timeout: 5000 });
        return page.$eval('#apFaceDetectStatus', (el) => el.textContent);
      }

      const twoFacesStatus = await uploadAndReadStatus([
        { box: { x: 10, y: 10, width: 150 }, score: 0.9 },
        { box: { x: 200, y: 10, width: 150 }, score: 0.9 }
      ]);
      check('2 faces in the uploaded photo -> real registration flow rejects with "2 faces found - the photo must show only this employee."', twoFacesStatus === '2 faces found - the photo must show only this employee.');

      const noFaceStatus = await uploadAndReadStatus([]);
      check('0 faces in the uploaded photo -> "No face found in this photo." (never silently proceeds)', noFaceStatus === 'No face found in this photo.');

      const okStatus = await uploadAndReadStatus([{ box: { x: 10, y: 10, width: 200 }, score: 0.92 }]);
      check('exactly 1 clear face -> the real flow proceeds past the multi-face/quality gates (never regresses the success path)', !/faces found|No face found/.test(okStatus));

      const realErrors = allErrors.filter((e) => !/Failed to load resource.*404/.test(e));
      check('no new JS/page error from this suite\'s own uploads (a bare static-server harness 404 noise, same as every sibling *-ui.js suite, is excluded)', realErrors.length === 0);
      if (realErrors.length) console.log('Page errors seen:', JSON.stringify(realErrors));
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('Demo single-employee registration (public/attendx-demo/demo-engine.js, fregProcess) - end-to-end, real function, canned detector');
    console.log('='.repeat(70));
    {
      const DEMO_PORT = 54883;
      const demoServer = http.createServer((req, res) => {
        if (req.url === '/demo-engine.js') {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
          return;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><html><body>' +
          '<div id="uav" class="chipu"><span class="nm"></span></div>' +
          '<div id="toast"></div><div id="frout"></div>' +
          '<script src="/demo-engine.js"></script></body></html>');
      });
      await new Promise((resolve) => demoServer.listen(DEMO_PORT, resolve));

      const page = await browser.newPage();
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.goto('http://localhost:' + DEMO_PORT + '/');
      await page.evaluate(() => {
        render = () => {};
        faceLoad = async () => true;
        window.__detectQueue = [];
        fDetectBest = async () => window.__detectQueue.shift();
        FREG.id = 'ALC1063'; // a real demo employee, not yet registered
      });

      async function fregRun(all) {
        return page.evaluate((all) => {
          const cv = document.createElement('canvas'); cv.width = 200; cv.height = 200;
          window.__detectQueue.length = 0;
          window.__detectQueue.push({ all, cv });
          return fregProcess({}).then(() => document.getElementById('frout').textContent);
        }, all);
      }

      const desc = (v) => new Array(128).fill(v);
      const twoFacesOut = await fregRun([
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: desc(1) },
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: desc(2) }
      ]);
      check('2 faces -> fregProcess rejects, "2 faces found. The photo must show only this employee."', twoFacesOut === '2 faces found. The photo must show only this employee.');

      const noFaceOut = await fregRun([]);
      check('0 faces -> fregProcess rejects with "No face found..." (never silently proceeds)', /No face found/.test(noFaceOut));

      const okOut = await fregRun([{ detection: { box: { x: 10, y: 10, width: 120 }, score: 0.92 }, descriptor: desc(9) }]);
      check('exactly 1 clear face -> fregProcess proceeds past the multi-face/quality gates (One clear face found, never regresses the success path)', /One clear face found/.test(okOut));

      check('this suite found zero unexpected JS errors on the demo page', pageErrors.filter((m) => !/Cannot set propert(y|ies) of null \(setting 'innerHTML'\)/.test(m)).length === 0);
      await page.close();
      demoServer.close();
    }

    console.log('='.repeat(70));
    console.log('PART 3 - live PUNCH CAPTURE, both real clients\' real faceLoop() (the');
    console.log('gap this suite\'s own header previously, and incorrectly, said was out');
    console.log('of scope - fixed in this same pass, see the corrected header comment)');
    console.log('='.repeat(70));
    {
      // Builds a fake, 68-point landmark set (fLive() reads indices up to 47
      // plus 30) with distinct coordinates per index so none of its internal
      // hypot() denominators are zero - the exact shape faceLoop() needs to
      // proceed past the new multi-face gate into its existing liveness math
      // for the "exactly 1 face" case, without this suite needing to
      // reimplement fLive's own geometry.
      const FAKE_LANDMARKS = { positions: Array.from({ length: 68 }, (_, i) => ({ x: i, y: i % 7 })) };
      function fakeDetection(score) {
        return { detection: { box: { x: 10, y: 10, width: 140, height: 140 }, score }, landmarks: FAKE_LANDMARKS, descriptor: new Float32Array(128) };
      }

      const server = await startBlankOriginServer();
      const origin = 'http://127.0.0.1:' + server.address().port;
      const browser2 = await chromium.launch();
      try {
        const page = await browser2.newPage();
        await page.goto(origin);
        await page.evaluate(() => {
          try { localStorage.setItem('attendx_faces', JSON.stringify({ ALC1042: { d: [0] } })); } catch (_) {}
          try { Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true }); } catch (_) {}
          Object.defineProperty(navigator, 'geolocation', {
            value: { getCurrentPosition: (success) => { setTimeout(() => success({ coords: { latitude: 22.5517, longitude: 88.3516, accuracy: 10 }, timestamp: Date.now() }), 0); } },
            configurable: true
          });
        });
        await page.addScriptTag({ path: path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js') });
        // startCam is stubbed (this part drives faceLoop() directly, not the
        // getUserMedia/virtual-camera gate already covered by
        // check-attendance-payroll-camera-security-ui.js) - punchSheet() still
        // builds the real modal (#pvid/#fring/#camst) that faceLoop() reads.
        // POLICY.localTest=true exempts this suite's own desktop headless
        // Chromium from the item #3 desktop-punch block (a SEPARATE check,
        // already covered end to end by check-attendance-payroll-camera-
        // security-ui.js) - without it punchSheet() returns before ever
        // building the modal, and this suite isn't testing that gate.
        // REGRESSION FIX (2026-12) - this exemption used to key off
        // POLICY.debugPunch; it's now POLICY.localTest, independent of the
        // debug/calibration-panel flag (see attendxRoutes.js's own
        // localTestExempt / apBridgeService.js's localTestAllowed).
        await page.evaluate(() => { window.startCam = async () => {}; POLICY.localTest = true; });
        await page.evaluate(() => { window.punchSheet('IN'); });
        await page.waitForFunction(() => CAM && CAM.pos != null, { timeout: 5000 });

        async function runFaceLoopOnce(dets) {
          return page.evaluate(async (dets) => {
            CAM.loop = true; CAM.match = null; CAM.frames = []; CAM.lastCapture = 0;
            const v = document.getElementById('pvid');
            try { Object.defineProperty(v, 'videoWidth', { value: 300, configurable: true }); } catch (_) {}
            window.faceapi = {
              TinyFaceDetectorOptions: function (o) { this.inputSize = o && o.inputSize; this.scoreThreshold = o && o.scoreThreshold; },
              detectAllFaces: () => ({ withFaceLandmarks: () => ({ withFaceDescriptors: async () => dets }) })
            };
            await window.faceLoop();
            const result = { camst: document.getElementById('camst').textContent, ringCls: document.getElementById('fring').className };
            // faceLoop() re-schedules itself via setTimeout(faceLoop,60) at
            // the end of every branch - stop the loop right after reading
            // this pass's result so a dangling timer from THIS call can't
            // fire mid-way through the NEXT runFaceLoopOnce() call and
            // mutate camst/fring out from under it (faceLoop's own first
            // line, `if(!CAM.loop||!v){return}`, makes this a clean no-op).
            CAM.loop = false;
            return result;
          }, dets);
        }

        const two = await runFaceLoopOnce([fakeDetection(0.9), fakeDetection(0.9)]);
        check('2 faces in the live punch-capture frame -> faceLoop() rejects with "Only one face should be visible.", ring "fring warn"', two.camst === 'Only one face should be visible.' && two.ringCls === 'fring warn');

        const zero = await runFaceLoopOnce([]);
        check('0 faces -> faceLoop() still shows the pre-existing "Position your face inside the frame" (never regressed by the detectAllFaces switch)', zero.camst === 'Position your face inside the frame');

        const one = await runFaceLoopOnce([fakeDetection(0.95)]);
        check('exactly 1 clear face -> faceLoop() proceeds past the new multi-face gate (never shows "Only one face should be visible.")', one.camst !== 'Only one face should be visible.');

        await page.close();
      } finally {
        await browser2.close();
        server.close();
      }
    }

    console.log('='.repeat(70));
    console.log('PART 3b - public/js/attendx.js\'s own real faceLoop() (the mobile');
    console.log('AttendX app\'s separate, production client - not demo-engine.js)');
    console.log('='.repeat(70));
    {
      const PUBLIC_DIR2 = path.join(__dirname, '..', 'public');
      const ATTENDX_HTML = path.join(__dirname, '..', 'src', 'views', 'attendx.html');
      const AX_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css' };
      const axServer = http.createServer((req, res) => {
        const urlPath = decodeURIComponent(req.url.split('?')[0]);
        if (urlPath === '/' || urlPath === '/index.html') {
          fs.readFile(ATTENDX_HTML, (err, data) => { if (err) { res.writeHead(500); res.end('err'); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(data); });
          return;
        }
        const filePath = path.join(PUBLIC_DIR2, urlPath);
        if (!filePath.startsWith(PUBLIC_DIR2)) { res.writeHead(403); res.end(); return; }
        fs.readFile(filePath, (err, data) => {
          if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; }
          res.writeHead(200, { 'Content-Type': AX_MIME[path.extname(filePath)] || 'application/octet-stream' });
          res.end(data);
        });
      });
      await new Promise((resolve) => axServer.listen(0, '127.0.0.1', resolve));
      const axOrigin = 'http://127.0.0.1:' + axServer.address().port;
      const browser3 = await chromium.launch();
      try {
        const page = await browser3.newPage();
        await page.route('**/api/attendx/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ ok: false }) }));
        await page.addInitScript(() => { window.__exposeAttendxSecurityTestHooks = true; });
        await page.goto(axOrigin + '/');

        const two = await page.evaluate(async () => {
          const camstEl = document.getElementById('axCamst'), fringEl = document.getElementById('axFring'), videoEl = document.getElementById('axPunchVideo');
          try { Object.defineProperty(videoEl, 'videoWidth', { value: 300, configurable: true }); } catch (_) {}
          window.__setAttendxCAMForTest({ loop: true, match: null, descriptor: null, done: false, live: { n: 0, eMax: 0, eMin: 1, yMin: 0, yMax: 0, ok: false }, gps: null });
          window.faceapi = {
            TinyFaceDetectorOptions: function (o) { this.inputSize = o && o.inputSize; this.scoreThreshold = o && o.scoreThreshold; },
            detectAllFaces: () => ({ withFaceLandmarks: () => ({ withFaceDescriptors: async () => [{}, {}] }) })
          };
          await window.__attendxFaceLoopForTest();
          window.__setAttendxCAMForTest(null); // stop this call's own dangling setTimeout(faceLoop,...) re-entry, same reasoning as demo-engine.js's PART 3 above - faceLoop's own first line (`if (!CAM || !CAM.loop) return;`) makes a null CAM a clean no-op
          return { camst: camstEl.textContent, ringCls: fringEl.className };
        }).catch((err) => ({ threw: err.message }));
        check('attendx.js\'s own faceLoop() exposes a test hook and 2 faces -> "Only one face should be visible.", ring "warn"', two && two.camst === 'Only one face should be visible.' && /warn/.test(two.ringCls || ''));

        await page.close();
      } finally {
        await browser3.close();
        axServer.close();
      }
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
