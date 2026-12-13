// Attendance & Payroll (WI) - A5, FACE PUNCH PATIENCE WINDOW (2026-12,
// direct instruction): client-side state-machine proof. The server-side
// counter-dedup logic (one window = one attempt for the 10-fail cooldown /
// 3-spoof-per-day auto-block) is already proven deterministically in
// check-attendance-payroll-phase3.js ("FACE PUNCH PATIENCE WINDOW" +
// "CALIBRATION MODE SAFETY NET" sections) - this suite is the other half:
// the real public/attendx-demo/demo-engine.js confirmPunch()/camFail()/
// fvSync() state machine, driven in a REAL headless browser, never a
// re-implementation of its logic.
//
// Drives the REAL demo-engine.js directly (injected via page.addScriptTag,
// no Express server/real route needed at all) - geolocation and the real
// camera/face-api loop (startCam/faceLoop) are stubbed out (this suite is
// about the ACCEPT/REJECT state machine after a match is already found, not
// about detection itself), and the one real network call the engine makes
// (`fetch('/api/attendx/punch', ...)`) is intercepted with Playwright's own
// route mocking - so every assertion below is the real engine code reacting
// to a real (mocked) server response, never a hand-rolled copy of its logic.
//
// Proves exactly the user's own test spec: "ek window-e ek-du kharap
// frame-e flicker na" (a genuine face with 1 bad frame in its window shows
// no flicker - no visible "Unauthorized" state at all until a SECOND reject)
// and "onno face 2-3 sec por Unauthorized face found" (a wrong face still
// rejecting on the window's 2nd/final submission shows the real error, and
// ONLY then) - plus the single shared attemptId riding on both submissions
// in a window (what the server's own dedup keys off).
//
// Run with `node scripts/check-attendance-payroll-face-punch-patience-ui.js`.
const { chromium } = require('playwright');
const path = require('path');
const http = require('http');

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

const ENGINE_PATH = path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js');
// Matches SITES[0] in demo-engine.js's own sample data (The Curve) - inside
// its geofence, so mode resolves to 'OFFICE' the same way the real app
// would for a genuinely-at-office punch (not load-bearing for this suite's
// own assertions, just keeps CAM.pos realistic).
const OFFICE_COORDS = { latitude: 22.5517, longitude: 88.3516, accuracy: 10 };

// A bare page.setContent() page sits at "about:blank", which has no real
// origin to resolve demo-engine.js's own relative fetch('/api/attendx/punch')
// against - confirmed directly: the fetch throws client-side ("Could not reach
// the server") and page.route() never even sees it, regardless of how the
// route pattern is written. A throwaway local static server (same convention
// already used by check-subh-panel-ui.js) gives every page a real http://
// origin so the relative fetch resolves and Playwright's request interception
// actually fires - the page itself is a blank stub served from here; the
// engine is still injected separately via addScriptTag.
function startBlankOriginServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!DOCTYPE html><html><body>' +
      '<div id="toast"></div>' +
      '<div id="modal" class="hidden"><div id="mc"></div></div>' +
      '<div id="sb"></div><div id="ov"></div>' +
      '</body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function newPreparedPage(browser, origin, coordsOverride) {
  const page = await browser.newPage();
  await page.goto(origin);
  const coords = coordsOverride || OFFICE_COORDS;
  // FACES is read from localStorage at demo-engine.js's own SCRIPT-LOAD time,
  // so this must run before addScriptTag below; isSecureContext/geolocation
  // are only ever consulted later, inside getLoc(), so either order is fine
  // for those two.
  await page.evaluate((coords) => {
    try { localStorage.setItem('attendx_faces', JSON.stringify({ ALC1042: { d: [0] } })); } catch (_) {}
    // page.setContent() pages are not served over https/localhost, so
    // isSecureContext is normally false there - getLoc()'s own guard
    // requires it before even calling getCurrentPosition. Not load-bearing
    // for what this suite tests (the accept/reject state machine after a
    // match, not the geolocation UX itself) - forced true so CAM.pos
    // populates deterministically instead.
    try { Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true }); } catch (_) {}
    // Deterministic, instant geolocation - real permission prompts/GPS are
    // not what this suite is testing (that's covered elsewhere).
    // `navigator.geolocation` is an accessor-only property on Navigator.prototype
    // with no setter - a plain `navigator.geolocation = ...` silently no-ops (sloppy
    // mode swallows the failed assignment), leaving the real (permission-less,
    // headless) geolocation object in place and this stub never firing. A fresh
    // own-property via defineProperty is what actually shadows it.
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition: (success) => { setTimeout(() => success({ coords, timestamp: Date.now() }), 0); } },
      configurable: true
    });
  }, coords);
  await page.addScriptTag({ path: ENGINE_PATH });
  await page.evaluate(() => {
    // The real getUserMedia/face-api detection loop is out of scope here
    // (covered by manual/visual testing, not something a headless browser
    // can meaningfully exercise) - confirmPunch()'s own accept/reject state
    // machine is what this suite drives directly, by setting CAM.match/
    // CAM.pos itself and calling confirmPunch(), exactly as the real loop
    // would once it found a match.
    window.startCam = async () => {};
    window.faceLoop = async () => {};
    // FACE_SECURITY.md #3 (2026-12) - punchSheet() now blocks a non-mobile
    // User-Agent before building the modal at all, unless POLICY.debugPunch
    // is set (the local-dev exemption, same convention as the DEBUG PANEL /
    // calibration dropdown). This suite's own headless Chromium is a
    // desktop UA, and this suite is about the accept/reject state machine
    // AFTER a match, not about that gate (already covered end to end by
    // check-attendance-payroll-camera-security-ui.js) - exempted here so
    // punchSheet() still opens the real modal this suite drives.
    // POLICY.debugPunch=true also reveals the calibration-mode dropdown in
    // the real modal (LAST_CAL_LABEL defaults to 'own_face') -
    // confirmPunch() posts a calibration-mode request to a DIFFERENT route
    // (/api/attendx/punch/calibrate) whenever that dropdown resolves to
    // anything but '' - forced back to '' (Normal punch) so this suite's
    // own route() mock of /api/attendx/punch still intercepts every
    // submission, exactly as before this gate existed.
    POLICY.debugPunch = true;
    LAST_CAL_LABEL = '';
  });
  return page;
}

async function openFreshPunchSheet(page) {
  await page.evaluate(() => { window.punchSheet('IN'); });
  // getLoc()'s stubbed geolocation callback resolves on the next microtask/
  // timer tick - wait for CAM.pos to actually land before proceeding.
  await page.waitForFunction(() => CAM && CAM.pos != null, { timeout: 5000 });
}

async function setRealMatch(page) {
  await page.evaluate(() => {
    CAM.match = { score: 91, d: 0.2, ms: 120, demo: false };
    // The real loop only ever reaches confirmPunch() via tryAutoPunch(), which sets
    // CAM.done=true the instant BEFORE calling it (every real submission starts from
    // done===true) - set here too so this harness calls confirmPunch() in the exact
    // state the real app always would, not a state the real app can never produce.
    CAM.done = true;
  });
}

function routeOnce(page, responses) {
  // Intercepts every POST to /api/attendx/punch in call order, answering
  // with `responses[call index]` (the last entry repeats if called more
  // times than provided) - also records every request body so a test can
  // assert on what the real engine actually sent (e.g. the same attemptId
  // on both submissions in a window).
  const bodies = [];
  let callIndex = 0;
  page.route('**/api/attendx/punch', async (route) => {
    const req = route.request();
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch (_) {}
    bodies.push(body);
    const resp = responses[Math.min(callIndex, responses.length - 1)];
    callIndex++;
    await route.fulfill({ status: resp.ok === false ? 400 : 200, contentType: 'application/json', body: JSON.stringify(resp) });
  });
  return bodies;
}

async function main() {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const server = await startBlankOriginServer();
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    console.log('='.repeat(70));
    console.log('A5 - FACE PUNCH PATIENCE WINDOW: a genuine face with one bad frame in');
    console.log('its window never flickers to "Unauthorized" - only a quiet "Verifying..."');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin);
      const bodies = routeOnce(page, [
        { ok: false, error: 'Unauthorized face found. Please check & try again.' }, // 1st submission - a genuine, borderline bad frame
        // Shape matches punchService.js's own real success record exactly (lat/lng/
        // accuracyM/distanceM always present there, never omitted) - confirmPunch()'s
        // success path does real p.lat.toFixed(4)/p.lng.toFixed(4) arithmetic on these.
        { ok: true, record: { id: 'r1', type: 'IN', serverTs: Date.now(), shiftDate: '2026-12-08', lat: OFFICE_COORDS.latitude, lng: OFFICE_COORDS.longitude, accuracyM: 10, distanceM: 0, mode: 'OFFICE', site: 'The Curve', face: { score: 91, dist: 0.2, livenessMode: 'ai' } } } // 2nd submission - the same real face, now matched
      ]);
      await openFreshPunchSheet(page);
      await setRealMatch(page);

      await checkAsync('1st submission (real reject) shows no "Unauthorized" anywhere - a quiet "Verifying..." status, ring stays "warn" (never "bad")', async () => {
        await page.evaluate(() => window.confirmPunch());
        const camst = await page.$eval('#camst', (el) => el.textContent);
        const ringCls = await page.$eval('#fring', (el) => el.className);
        const fvstHtml = await page.$eval('#fvst', (el) => el.innerHTML);
        return camst === 'Verifying…' && ringCls === 'fring warn' && !/Unauthorized/i.test(fvstHtml);
      });
      await checkAsync('2nd submission (real match) succeeds normally - "Face Matched Successfully", never having shown an Unauthorized state at all in this window', async () => {
        await setRealMatch(page); // the real detection loop would have re-acquired the match by now - simulated here directly
        await page.evaluate(() => window.confirmPunch());
        await page.waitForFunction(() => CAM && CAM.done === true, { timeout: 5000 });
        const fvstHtml = await page.$eval('#fvst', (el) => el.innerHTML);
        return /Face Matched Successfully/.test(fvstHtml);
      });
      await checkAsync('both submissions in this window carried the exact same attemptId (what the server\'s own per-window dedup keys off)', () => {
        return bodies.length === 2 && typeof bodies[0].attemptId === 'string' && bodies[0].attemptId.length > 0 && bodies[0].attemptId === bodies[1].attemptId;
      });
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('A5 - a wrong face (both submissions in the window reject) only shows');
    console.log('"Unauthorized face found..." after the SECOND (final) submission, never');
    console.log('the first - and a FRESH window (a new punch-screen open) gets a fresh');
    console.log('attemptId, never reusing the previous window\'s');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin);
      const bodies = routeOnce(page, [
        { ok: false, error: 'Unauthorized face found. Please check & try again.' },
        { ok: false, error: 'Unauthorized face found. Please check & try again.' }
      ]);
      await openFreshPunchSheet(page);
      const firstAttemptId = await page.evaluate(() => CAM.attemptId);
      await setRealMatch(page);

      await checkAsync('1st submission (reject) - still no visible "Unauthorized" yet, just "Verifying..."', async () => {
        await page.evaluate(() => window.confirmPunch());
        const camst = await page.$eval('#camst', (el) => el.textContent);
        const ringCls = await page.$eval('#fring', (el) => el.className);
        return camst === 'Verifying…' && ringCls === 'fring warn';
      });
      await checkAsync('2nd submission (reject, window exhausted) - NOW shows the real "Unauthorized face found. Please check & try again." with no "⚠ " prefix (the red ✗ ring icon already conveys failure - never two icons for one message), ring flips to "bad"', async () => {
        await setRealMatch(page);
        await page.evaluate(() => window.confirmPunch());
        const camst = await page.$eval('#camst', (el) => el.textContent);
        const ringCls = await page.$eval('#fring', (el) => el.className);
        const fvstHtml = await page.$eval('#fvst', (el) => el.innerHTML);
        return camst === 'Unauthorized face found. Please check & try again.'
          && ringCls === 'fring bad'
          && /Unauthorized face found/.test(fvstHtml);
      });
      await checkAsync('the capture loop stays stopped after the final reject (CAM.loop===false) - faceLoop (the only caller of tryAutoPunch) never runs again on its own, so a later match can\'t silently re-submit; only an explicit "Try again" starts a new window', async () => {
        return (await page.evaluate(() => CAM.loop)) === false;
      });
      await checkAsync('a fresh punch-screen open ("Try again") starts a NEW window - a different attemptId than the one that just got rejected twice', async () => {
        await openFreshPunchSheet(page);
        const secondAttemptId = await page.evaluate(() => CAM.attemptId);
        return typeof secondAttemptId === 'string' && secondAttemptId !== firstAttemptId;
      });
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #4 (request replay/tampering) - the real client wires a');
    console.log('fresh server-issued nonce into every real submission, same as the server');
    console.log('route-level proof in check-attendance-payroll-phase3.js');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin);
      let nonceCallCount = 0;
      await page.route('**/api/attendx/punch/nonce', async (route) => {
        nonceCallCount++;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, nonce: 'test-nonce-' + nonceCallCount, expiresInSeconds: 45 }) });
      });
      const bodies = routeOnce(page, [
        { ok: true, record: { id: 'r3', type: 'IN', serverTs: Date.now(), shiftDate: '2026-12-08', lat: OFFICE_COORDS.latitude, lng: OFFICE_COORDS.longitude, accuracyM: 10, distanceM: 0, mode: 'OFFICE', site: 'The Curve', face: { score: 91, dist: 0.2, livenessMode: 'ai' } } }
      ]);
      await openFreshPunchSheet(page);
      await setRealMatch(page);
      await checkAsync('confirmPunch() fetches a fresh nonce BEFORE submitting, and sends the EXACT value the server issued (never a stale/hardcoded one)', async () => {
        await page.evaluate(() => window.confirmPunch());
        return nonceCallCount === 1 && bodies.length === 1 && bodies[0].nonce === 'test-nonce-1';
      });
      await page.close();
    }
    {
      // A fetch failure for the nonce itself (network error, server down) must
      // never crash confirmPunch() or silently omit the field in a way the
      // server could misread as "valid" - it degrades to undefined, which the
      // real server-side check (proven in check-attendance-payroll-phase3.js)
      // correctly rejects as an expired/invalid request, never a bypass.
      const page = await newPreparedPage(browser, origin);
      await page.route('**/api/attendx/punch/nonce', async (route) => { await route.abort('failed'); });
      const bodies = routeOnce(page, [
        { ok: false, invalidNonce: true, error: 'Network issue — please try again.' }
      ]);
      await openFreshPunchSheet(page);
      await setRealMatch(page);
      await checkAsync('invalidNonce:true (direct instruction, 2026-12) shows the distinct "Network issue" wording IMMEDIATELY - never hidden behind the sticky 2-try patience window a genuine face mismatch uses, and never counted as a real try (CAM.tries stays 0, same as requiresBetterLight)', async () => {
        await page.evaluate(() => window.confirmPunch());
        const camst = await page.$eval('#camst', (el) => el.textContent);
        const tries = await page.evaluate(() => CAM.tries);
        return bodies.length === 1 && bodies[0].nonce === undefined && camst === 'Network issue — please try again.' && tries === 0;
      });
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #5 (GPS accuracy minimum) - a gpsInaccurate:true response shows');
    console.log('its own distinct wording immediately and is never counted as a real try, same');
    console.log('shape as invalidNonce above');
    console.log('='.repeat(70));
    {
      const page = await newPreparedPage(browser, origin);
      const bodies = routeOnce(page, [
        { ok: false, gpsInaccurate: true, error: 'Location not accurate. Check your network and enable Precise Location.' }
      ]);
      await openFreshPunchSheet(page);
      await setRealMatch(page);
      await checkAsync('gpsInaccurate:true (direct instruction, 2026-12) shows its own distinct wording IMMEDIATELY - never the sticky 2-try patience window a genuine face mismatch uses, and never counted as a real try (CAM.tries stays 0, same as invalidNonce/requiresBetterLight)', async () => {
        await page.evaluate(() => window.confirmPunch());
        const camst = await page.$eval('#camst', (el) => el.textContent);
        const tries = await page.evaluate(() => CAM.tries);
        return bodies.length === 1 && camst === 'Location not accurate. Check your network and enable Precise Location.' && tries === 0;
      });
      await page.close();
    }

    console.log('='.repeat(70));
    console.log('FACE_SECURITY.md #5 (GPS accuracy minimum) - CLIENT-SIDE PRE-CHECK (direct');
    console.log('instruction, 2026-12): getLoc()/fvSync() warn before the scan even completes;');
    console.log('the server (check-attendance-payroll-phase3.js) stays the real authority');
    console.log('='.repeat(70));
    {
      // Same lat/lng as OFFICE_COORDS (genuinely inside the geofence) but an
      // accuracy worse than the default 100m ceiling - proves the pre-check
      // is a real independent gate, not just a re-statement of "outside
      // office": the office's own Math.min(acc,50) slack would otherwise
      // have accepted this fix as "inside" despite it being unreliable.
      const page = await newPreparedPage(browser, origin, Object.assign({}, OFFICE_COORDS, { accuracy: 150 }));
      await openFreshPunchSheet(page);
      await checkAsync('getLoc() forces mode=null (gpsBad) for a fix worse than policy.gpsMaxAccuracyM, even at genuinely-inside-geofence coordinates - reuses the same allowed/tryAutoPunch gate as an outside-office fix', async () => {
        const pos = await page.evaluate(() => CAM.pos);
        return pos.gpsBad === true && pos.allowed === false && pos.mode === null;
      });
      await checkAsync('#ploc shows the distinct "Location not accurate enough" wording with a Retry button, never the generic "outside office" wording', async () => {
        const html = await page.$eval('#ploc', (el) => el.innerHTML);
        return /Location not accurate enough/.test(html) && /Retry location/.test(html) && !/Move inside the office premises/.test(html);
      });
      await checkAsync('tryAutoPunch() never proceeds while gpsBad is true, even once a real face match + live liveness are already present (the auto-punch path stays disabled, same as being outside every office)', async () => {
        await page.evaluate(() => { CAM.match = { score: 91, d: 0.2, ms: 120, demo: false }; CAM.live.ok = true; });
        const proceeded = await page.evaluate(() => window.tryAutoPunch());
        const done = await page.evaluate(() => CAM.done);
        return proceeded === false && done === false;
      });
      await checkAsync('fvSync() shows the distinct GPS wording on #fvst once a match+live liveness are present - never the generic "outside the office location" message', async () => {
        await page.evaluate(() => window.fvSync());
        const fvst = await page.$eval('#fvst', (el) => el.textContent);
        return fvst === 'Location not accurate. Check your network and enable Precise Location.';
      });
      await page.close();
    }
    {
      // Control: the SAME default ceiling, a genuinely good fix - confirms
      // the pre-check only ever fires on a real bad accuracy, never a false
      // positive for an ordinary punch.
      const page = await newPreparedPage(browser, origin, Object.assign({}, OFFICE_COORDS, { accuracy: 10 }));
      await openFreshPunchSheet(page);
      await checkAsync('a genuinely good GPS fix (10m, well under the 100m ceiling) never sets gpsBad, allowed stays true', async () => {
        const pos = await page.evaluate(() => CAM.pos);
        return pos.gpsBad === false && pos.allowed === true;
      });
      await page.close();
    }

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
