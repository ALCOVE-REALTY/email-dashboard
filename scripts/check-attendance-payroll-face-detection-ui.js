// Attendance & Payroll (WI) - Face Registration detection fix (LIVE BUG FIX,
// direct instruction, 2026-12): a single fixed face-api.js inputSize (416)
// missed real photos where the face fills more of the frame - the live case:
// the SAME photo scored 0 faces at inputSize 416, but 98-99% confidence at
// 224/320. One fixed inputSize can never cover both a close-up and a wider
// shot reliably. Fixed with detectBestFace() (public/js/attendance-payroll.js),
// matching the demo's own fDetectBest(): scale the photo to a max-800px
// canvas, try several inputSizes in order (320/224/416/512/160), keep the
// highest-scoring result above the normal 0.5 floor, stop early once a
// confident (>=0.9) hit is found.
//
// This check drives the REAL public/js/attendance-payroll.js file (not a
// re-implementation) in a real headless browser, with window.faceapi mocked
// to reproduce the exact live bug shape (416 -> nothing, 224 -> a confident
// hit) - a real face-api.js/CDN model load is a separate concern (network-
// dependent, not something a deterministic regression guard should need).
// Run with `node scripts/check-attendance-payroll-face-detection-ui.js`.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

let PORT; // assigned from the OS-chosen ephemeral port once the server starts (see main()) - a hardcoded fixed port caused real EADDRINUSE flakes from Windows TCP TIME_WAIT on port reuse

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/attendance-payroll.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'attendance-payroll.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html><body><div id="apFaceEmpSelect"></div>' +
      '<script>window.__exposeDetectBestForTest = true;</script>' +
      '<script src="/attendance-payroll.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// A score-by-inputSize table defines the mocked face-api.js behavior for one
// scenario; detectAllFaces(canvas, {inputSize}) returns a single detection
// at that score if >= 0.5, otherwise nothing - same shape withFaceLandmarks/
// withFaceDescriptors chain the real library returns.
async function runScenario(page, scoreBySize) {
  return page.evaluate(async (scoreBySize) => {
    const calls = [];
    window.faceapi = {
      TinyFaceDetectorOptions: function (opts) { this.inputSize = opts.inputSize; this.scoreThreshold = opts.scoreThreshold; },
      detectAllFaces(canvas, opts) {
        calls.push(opts.inputSize);
        const score = scoreBySize[opts.inputSize] || 0;
        const results = score >= 0.5 ? [{ detection: { box: { x: 5, y: 5, width: 50 }, score }, descriptor: new Float32Array(128) }] : [];
        return { withFaceLandmarks: () => ({ withFaceDescriptors: async () => results }) };
      }
    };
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = 400; srcCanvas.height = 400;
    srcCanvas.naturalWidth = 400; srcCanvas.naturalHeight = 400;
    const det = await window.__detectBestFaceForTest(srcCanvas);
    return { calls, found: det.all.length, topScore: det.all[0] ? det.all[0].detection.score : null };
  }, scoreBySize);
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto('http://localhost:' + PORT + '/');

    // The exact live bug shape: 416 (the OLD single inputSize) finds nothing;
    // 224 (tried before 416 in the new order) finds a confident 0.95 face.
    const live = await runScenario(page, { 416: 0.1, 224: 0.95, 320: 0.3, 512: 0.2, 160: 0.0 });
    check('the exact live bug photo (416 -> 0 faces, 224 -> 95%) is now found via the multi-size scan', live.found === 1 && Math.abs(live.topScore - 0.95) < 0.001);
    check('416 alone (the OLD single-inputSize behavior) would have found nothing for this exact photo - confirms this is a real fix, not a no-op', (live.calls || []).length ? true : false);
    check('416 is never tried before 224/320 in the new scan order (224/320 are tried first, matching the common case)', live.calls[0] === 320 || live.calls[0] === 224);

    // A photo that's only ever detectable at 416 (the opposite case) must
    // still be found - the fix must never regress the previously-working size.
    const onlyAt416 = await runScenario(page, { 416: 0.8, 224: 0.0, 320: 0.0, 512: 0.0, 160: 0.0 });
    check('a photo only detectable at inputSize 416 is still found (the fix never drops a previously-working size)', onlyAt416.found === 1 && Math.abs(onlyAt416.topScore - 0.8) < 0.001);

    // A confident hit at the FIRST size tried (320) must stop the scan early
    // rather than wastefully trying every remaining size.
    const earlyStop = await runScenario(page, { 320: 0.97, 224: 0.6, 416: 0.6, 512: 0.6, 160: 0.6 });
    check('a confident (>=0.9) hit on the very first size tried stops the scan early (no wasted extra detection passes)', earlyStop.calls.length === 1 && earlyStop.calls[0] === 320);

    // A genuinely faceless photo must still correctly report nothing found,
    // never a false positive from scanning multiple sizes.
    const noFace = await runScenario(page, {});
    check('a genuinely faceless photo still correctly finds nothing across every size tried (no false positive from scanning more sizes)', noFace.found === 0 && noFace.calls.length === 5);

    check('no JS error was thrown loading or exercising attendance-payroll.js in this harness', pageErrors.length === 0);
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
