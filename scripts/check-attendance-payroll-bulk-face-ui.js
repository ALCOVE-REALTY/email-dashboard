// Attendance & Payroll (WI) - Item A, Bulk photo registration (2026-12,
// AttendX demo UI). HR selects several employees' photos at once (one photo
// per employee); each photo gets the SAME on-device quality/duplicate check
// the existing single-employee flow already uses (fDetectBest/fNearestOther,
// reused as-is, nothing re-implemented) and is previewed in a table with a
// per-row pass/fail reason, a progress readout, then one "Register all
// passing" action saves every passing row (mirroring fregSave's own LOCAL
// mutation pattern) and a CSV pass/fail report can be downloaded.
//
// Drives the REAL public/attendx-demo/demo-engine.js file (not a
// re-implementation) in a real headless browser - no re-render of the real
// app shell (nav/title/cycle-select/bottom-nav), same deliberate choice as
// check-attendance-payroll-home-ui.js (demo-engine.js's own top-level
// `const APP='ess'` is only ever flipped to 'console' by server-side
// templating in apConsoleBridgeService.js, which this suite does not need
// or re-implement): `render`/`faceLoad` are overridden to tiny real-looking
// stand-ins exactly where this suite's own doc comments say so, and
// `fDetectBest` (the expensive multi-size face-api.js scan, already covered
// deterministically for its own inputSize-selection logic by
// check-attendance-payroll-face-detection-ui.js) is driven by a canned
// per-call result queue instead of a real model, so every row's own
// quality/duplicate-check BRANCH in faceBulkCheckOne is exercised for real.
// Run with `node scripts/check-attendance-payroll-bulk-face-ui.js`.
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

const PORT = 54881;

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      // charset MUST be explicit - the real file has real non-ASCII text
      // (em dashes, the · separator, DPDP Act consent copy, ...) that this
      // suite asserts on exactly; without it some engines default to a
      // non-UTF-8 interpretation and every such string arrives mojibake'd.
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Same minimal DOM stub as check-attendance-payroll-home-ui.js (the
    // engine's own top-level init code wires a demo "switch user" handler
    // onto these two elements - unrelated to this suite, but required so
    // loading the file doesn't throw before any of its functions are ever
    // called), plus the three real elements the bulk feature itself reads/
    // writes: #toast (every toast() call), #fbulkConsent (the real consent
    // checkbox faceBulkRegisterAll gates on) and #fbulkTbl/#fbulkProg (the
    // real, optional - `if(el)` guarded - progressive-render targets).
    res.end('<!doctype html><html><body>' +
      '<div id="uav" class="chipu"><span class="nm"></span></div>' +
      '<div id="toast"></div>' +
      '<input type="checkbox" id="fbulkConsent">' +
      '<div id="fbulkTbl"></div><div id="fbulkProg"></div>' +
      '<script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

// Boots a fresh page (fresh localStorage -> fresh demo FACES/EMPS fixture
// each time) and wires the same three real-function overrides every
// scenario in this suite relies on:
//  - render(): the real one needs the full app shell (#nav/#title/#bnav/...)
//    this minimal harness doesn't provide - a plain counter stand-in lets
//    every "...and re-renders" assertion below still confirm the real call
//    site fired, without re-testing shared app-shell plumbing that belongs
//    to other suites.
//  - faceLoad(): the real one talks to a CDN face-api.js model load; a
//    trivial `async()=>true` is the same successful-load contract every
//    quality-check scenario below needs, without a real model.
//  - fDetectBest(): driven by window.__detectQueue, a FIFO queue of canned
//    {all,cv} results this suite's own runCheck() pushes to and
//    faceBulkCheckOne consumes exactly once per real photo check - so every
//    quality/duplicate-check BRANCH inside the real faceBulkCheckOne is
//    exercised against a real decision, just not a real ML model.
async function newPage(browser) {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto('http://localhost:' + PORT + '/');
  await page.evaluate(() => {
    window.__renderCalls = 0;
    render = () => { window.__renderCalls++; };
    faceLoad = async () => true;
    window.__detectQueue = [];
    fDetectBest = async () => window.__detectQueue.shift();
  });
  // The engine's own top-level init code (bottom of demo-engine.js) calls
  // the REAL render() once, synchronously, at load - before this suite ever
  // gets a chance to install its own no-op stand-in above. That one real
  // call always throws in this minimal harness (no #nav/#title/#bnav/...
  // app shell here - same accepted, documented harmless throw as
  // check-attendance-payroll-home-ui.js's own identical harness).
  // Everything this suite actually exercises runs strictly AFTER that, so
  // only this one, exact, expected message is filtered out below - a
  // genuinely new error from this suite's own calls still fails loudly.
  page._pageErrors = () => pageErrors.filter((m) => !/Cannot set propert(y|ies) of null \(setting 'innerHTML'\)/.test(m));
  return page;
}

// Runs faceBulkCheckOne against one canned detection result and returns the
// item's own post-check fields - the exact shape the real review table reads
// (faceBulkRowHtml) and the exact fields faceBulkRegisterAll/faceBulkCsvRows
// act on afterwards.
async function runCheck(page, empId, all, cvSize) {
  return page.evaluate(({ empId, all, cvSize }) => {
    const cv = document.createElement('canvas');
    cv.width = cvSize; cv.height = cvSize;
    // Drop any UNCONSUMED entry from a previous call first - faceBulkCheckOne
    // returns early (no employee assigned) WITHOUT ever calling fDetectBest,
    // so a queue entry pushed for that case would otherwise sit there and
    // silently shift into the NEXT scenario's own check instead.
    window.__detectQueue.length = 0;
    window.__detectQueue.push({ all, cv });
    // faceBulkCheckOne always reads the real photo file first (a genuine
    // image, decodable by the browser's own Image element - fDetectBest is
    // mocked, but the image-read step in front of it is real) - a real,
    // tiny real JPEG blob, not an arbitrary byte string, so that step
    // actually succeeds for every scenario below.
    return new Promise((resolve) => {
      const src = document.createElement('canvas');
      src.width = 4; src.height = 4;
      src.getContext('2d').fillRect(0, 0, 4, 4);
      src.toBlob((blob) => {
        const it = { file: blob, name: 'photo.jpg', empId, status: 'queued', thumb: null, quality: null, reason: null, pending: null };
        faceBulkCheckOne(it).then(() => resolve({
          status: it.status, reason: it.reason, quality: it.quality,
          hasThumb: !!it.thumb, hasPending: !!it.pending
        }));
      }, 'image/jpeg');
    });
  }, { empId, all, cvSize });
}

const desc = (fillValue) => new Array(128).fill(fillValue);

async function main() {
  const server = await startServer();
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('faceBulkGuess() - filename -> employee auto-match (pure function)');
    console.log('='.repeat(70));
    {
      const page = await newPage(browser);
      const g = (name) => page.evaluate((n) => { const e = faceBulkGuess(n); return e ? e.id : null; }, name);
      check('"ALC1057.jpg" (code-only filename) matches ALC1057', await g('ALC1057.jpg') === 'ALC1057');
      check('"alc1057_Priyanka Das.png" (lowercase code + name, space/underscore separated) still matches ALC1057', await g('alc1057_Priyanka Das.png') === 'ALC1057');
      check('"ALC1063-photo.jpeg" (dash-separated) matches ALC1063', await g('ALC1063-photo.jpeg') === 'ALC1063');
      check('a filename with no matching employee code returns no match (manual assignment needed)', await g('random_photo.jpg') === null);
      check('an empty/missing filename returns no match (never throws)', await g('') === null);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('faceBulkCheckOne() - every real quality/duplicate-check branch, against a real (mocked-detector) decision');
    console.log('='.repeat(70));
    {
      const page = await newPage(browser);

      const noEmp = await runCheck(page, null, [], 200);
      check('no employee assigned yet -> status unmatched, with a guidance reason (never silently skipped)', noEmp.status === 'unmatched' && /Pick the employee/.test(noEmp.reason));

      const noFace = await runCheck(page, 'ALC1063', [], 200);
      check('zero faces detected -> status failed, "No face found."', noFace.status === 'failed' && noFace.reason === 'No face found.');

      const twoFaces = await runCheck(page, 'ALC1063', [
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: desc(1) },
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: desc(2) }
      ], 200);
      check('2 faces detected -> status failed, names the count and tells HR only one employee must be shown', twoFaces.status === 'failed' && twoFaces.reason === '2 faces found — must show only this employee.');

      const tooSmall = await runCheck(page, 'ALC1063', [
        { detection: { box: { x: 0, y: 0, width: 20 }, score: 0.9 }, descriptor: desc(3) }
      ], 200);
      check('a face under 18% of the frame\'s shorter side -> status failed, "Face too small in photo."', tooSmall.status === 'failed' && tooSmall.reason === 'Face too small in photo.');

      const lowQ = await runCheck(page, 'ALC1063', [
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.4 }, descriptor: desc(4) }
      ], 200);
      check('a big-enough face but below the 0.6 confidence floor -> status failed, "Photo quality is low..."', lowQ.status === 'failed' && /Photo quality is low/.test(lowQ.reason));

      // Register a real (non-demo) face for ALC1057 first, so the duplicate
      // check below has something real to collide with.
      await page.evaluate(() => { FACES['ALC1057'] = { d: Array(128).fill(0.1), thumb: '', on: '2026-12-01', by: 'HR Admin' }; });
      const dup = await runCheck(page, 'ALC1063', [
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: desc(0.1) }
      ], 200);
      check('a photo whose face already matches another (non-demo) registered employee -> status failed, names that employee', dup.status === 'failed' && dup.reason === 'Already registered for Priyanka Das.');

      const demoDup = await runCheck(page, 'ALC1063', [
        // ALC1042's own auto-seeded sample face is `demo:true` - it must
        // never block a real bulk registration (matches the single-
        // registration flow's own `!FACES[dup.id].demo` exemption).
        { detection: { box: { x: 0, y: 0, width: 100 }, score: 0.9 }, descriptor: await page.evaluate(() => FACES['ALC1042'].d) }
      ], 200);
      check('a photo that happens to be near the auto-seeded DEMO sample face is never blocked as a duplicate (demo entries are exempt, same as single registration)', demoDup.status === 'ready');

      const ok = await runCheck(page, 'ALC1078', [
        { detection: { box: { x: 10, y: 10, width: 120 }, score: 0.92 }, descriptor: desc(9) }
      ], 200);
      check('a clear, big-enough, unique, confident single face -> status ready', ok.status === 'ready');
      check('...with a 96x96 thumbnail captured', ok.hasThumb);
      check('...with quality recorded as the detector score (92%)', Math.abs(ok.quality - 0.92) < 1e-6);
      check('...with the pending template saved for the actual register step', ok.hasPending);

      check('this suite found zero unexpected JS errors on the page', page._pageErrors().length === 0);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('faceBulkRegisterAll() - consent gate, real FACES save, CSV report, "no ready items" + concurrency guards');
    console.log('='.repeat(70));
    {
      const page = await newPage(browser);
      const state = await page.evaluate(() => {
        FBULK.items = [
          { name: 'a.jpg', empId: 'ALC1063', status: 'ready', reason: null, pending: { d: Array(128).fill(0.5), thumb: 'data:thumbA', q: 0.9 } },
          { name: 'b.jpg', empId: 'ALC1078', status: 'ready', reason: null, pending: { d: Array(128).fill(0.6), thumb: 'data:thumbB', q: 0.85 } },
          { name: 'c.jpg', empId: null, status: 'unmatched', reason: 'Pick the employee above — it will be checked automatically.' },
          { name: 'd.jpg', empId: 'ALC1090', status: 'failed', reason: 'No face found.' }
        ];
        FBULK.running = false;
        return 'seeded';
      });
      check('scenario seeded', state === 'seeded');

      // 1) No consent yet -> blocked, nothing saved.
      await page.evaluate(() => { $('#fbulkConsent').checked = false; });
      await page.evaluate(() => faceBulkRegisterAll());
      let faces = await page.evaluate(() => ({ hasA: !!FACES['ALC1063'], hasB: !!FACES['ALC1078'] }));
      let toastText = await page.evaluate(() => $('#toast').textContent);
      check('without the consent checkbox ticked, registration is blocked (toast asks to tick it)', /consent/i.test(toastText) && !faces.hasA && !faces.hasB);

      // 2) Consent ticked -> both "ready" rows get saved for real, in order;
      //    "unmatched"/"failed" rows are left completely untouched.
      await page.evaluate(() => { $('#fbulkConsent').checked = true; });
      await page.evaluate(() => faceBulkRegisterAll());
      const after = await page.evaluate(() => ({
        a: FACES['ALC1063'], b: FACES['ALC1078'],
        statuses: FBULK.items.map(it => it.status),
        toast: $('#toast').textContent,
        renderCalls: window.__renderCalls,
        auditTail: AUDIT.slice(0, 2).map(x => x.a)
      }));
      check('ALC1063 (1st ready row) is now really registered, with its own pending template and NO thumbnail stored (ESS round 4 rule: only the 128-number template is kept)', after.a && after.a.d[0] === 0.5 && !after.a.thumb && !/data:image|data:thumb/.test(JSON.stringify(after.a)));
      check('ALC1078 (2nd ready row) is now really registered too, with no thumbnail stored', after.b && after.b.d[0] === 0.6 && !after.b.thumb && !/data:image|data:thumb/.test(JSON.stringify(after.b)));
      check('both "ready" rows flipped to "registered"; the "unmatched"/"failed" rows were left exactly as they were', JSON.stringify(after.statuses) === JSON.stringify(['registered', 'registered', 'unmatched', 'failed']));
      check('toast reports "2 of 2 employee(s) registered"', after.toast === '2 of 2 employee(s) registered');
      check('render() was called to refresh the screen once registration finished', after.renderCalls >= 1);
      check('the audit log records both saves tagged "· bulk upload" (distinct from a single-registration save)', after.auditTail.every(a => /· bulk upload$/.test(a)));

      // 3) Nothing left to register -> clean, explicit no-op.
      const beforeFaces = await page.evaluate(() => JSON.stringify(FACES));
      await page.evaluate(() => faceBulkRegisterAll());
      const after2 = await page.evaluate(() => ({ toast: $('#toast').textContent, faces: JSON.stringify(FACES) }));
      check('running it again with nothing left "ready" is a clean no-op (explicit toast, FACES unchanged)', after2.toast === 'No photos are ready to register yet' && after2.faces === beforeFaces);

      // 4) CSV report reflects the REAL end state of every row, not just the ones that were ready.
      const csv = await page.evaluate(() => faceBulkCsvRows());
      check('CSV header row is exactly File/Employee Code/Employee Name/Result/Detail', JSON.stringify(csv[0]) === JSON.stringify(['File', 'Employee Code', 'Employee Name', 'Result', 'Detail']));
      check('CSV row for a. jpg reports "Registered" against the real employee name', csv[1][0] === 'a.jpg' && csv[1][1] === 'ALC1063' && csv[1][3] === 'Registered');
      check('CSV row for the "unmatched" photo reports "Not matched" with no employee code', csv[3][1] === '' && csv[3][3] === 'Not matched');
      check('CSV row for the "failed" photo reports "Failed" and carries its own failure reason', csv[4][3] === 'Failed' && csv[4][4] === 'No face found.');

      // 5) Concurrency guard - firing registration twice back-to-back (before
      //    the first call's own first await yields) must never double-save.
      await page.evaluate(() => {
        FBULK.items = [{ name: 'e.jpg', empId: 'ALC1090', status: 'ready', reason: null, pending: { d: Array(128).fill(0.7), thumb: 'data:thumbE', q: 0.8 } }];
      });
      const guard = await page.evaluate(() => Promise.all([faceBulkRegisterAll(), faceBulkRegisterAll()]).then(() => ({
        status: FBULK.items[0].status, toast: $('#toast').textContent
      })));
      check('firing registration twice concurrently only ever registers the row once (FBULK.running guard, not a race)', guard.status === 'registered' && guard.toast === '1 of 1 employee(s) registered');

      check('this suite found zero unexpected JS errors on the page', page._pageErrors().length === 0);
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('V.faces() <-> V.faceBulk() - the FBULK.open redirect (never a real go(\'faceBulk\') route change)');
    console.log('='.repeat(70));
    {
      const page = await newPage(browser);
      const normal = await page.evaluate(() => { FBULK.open = false; return V.faces(); });
      check('with FBULK.open false, V.faces() renders the normal Face Registration screen (its own Matching settings card)', /Matching settings/.test(normal));
      check('...and that normal screen carries the real "Bulk register" entry point, wired to faceBulkOpen()', /onclick="faceBulkOpen\(\)"[^>]*>Bulk register/.test(normal));
      check('...and does NOT already show the bulk screen\'s own "Choose photos" step', !/Choose photos/.test(normal));

      const beforeRenderCalls = await page.evaluate(() => window.__renderCalls);
      await page.evaluate(() => faceBulkOpen());
      const afterOpen = await page.evaluate((before) => ({
        open: FBULK.open, items: FBULK.items.length, running: FBULK.running,
        renderCalls: window.__renderCalls, calledBefore: before
      }), beforeRenderCalls);
      check('faceBulkOpen() flips FBULK.open on and resets items/running for a fresh run', afterOpen.open === true && afterOpen.items === 0 && afterOpen.running === false);
      check('faceBulkOpen() re-renders the screen', afterOpen.renderCalls === afterOpen.calledBefore + 1);

      const bulk = await page.evaluate(() => V.faces());
      const bulkDirect = await page.evaluate(() => V.faceBulk());
      check('with FBULK.open true, V.faces() redirects to the real bulk screen (V.faceBulk()) - never a real go(\'faceBulk\') view change', bulk === bulkDirect && /Choose photos/.test(bulk));
      check('...and the bulk screen itself never shows the normal screen\'s Matching settings card', !/Matching settings/.test(bulk));

      // The bulk screen's own Back button clears the flag directly
      // (FBULK.open=false;render()) rather than a real view change - exactly
      // what keeps S.view genuinely at 'faces' throughout (sidebar
      // highlighting / the WI back button / this screen's own nav entry all
      // keep working, since 'faceBulk' is deliberately not a real NAV_C/
      // NAV_E id).
      check('the bulk screen\'s own Back button is wired to clear FBULK.open directly (not a go(\'faceBulk\')/go(\'faces\') route change)', /onclick="FBULK\.open=false;render\(\)"/.test(bulk));
      await page.evaluate(() => { FBULK.open = false; });
      const backToNormal = await page.evaluate(() => V.faces());
      check('clearing FBULK.open (the Back button\'s own effect) returns V.faces() to the normal screen', /Matching settings/.test(backToNormal));

      check('this suite found zero unexpected JS errors on the page', page._pageErrors().length === 0);
      await page.close();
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
