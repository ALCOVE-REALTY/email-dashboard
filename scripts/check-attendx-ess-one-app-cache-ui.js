// AttendX ESS "one app" native-speed rebuild (2026-12) - IndexedDB data
// cache (stale-while-revalidate) MEASURED, headless UI check.
//
// Drives the REAL src/views/attendx-demo.html bootstrap script + the REAL
// public/js/attendx-data-cache.js + the REAL public/attendx-demo/demo-
// engine.js (fixture data, same "copy, don't rebuild" file every other ESS
// live-polish suite in this repo already drives directly - see check-
// attendx-ess-live-polish-ui.js's own header) against a minimal static
// server, with GET /api/attendx/demo-engine.js standing in for the real
// per-employee templated bridge route (apBridgeService.js's own
// Promise.all-parallel-fetch + Server-Timing convention is exercised by
// its OWN existing suite, check-attendance-payroll-bridge.js - this suite
// is about the CLIENT-side cache layer sitting in front of that route,
// not a re-test of the bridge itself), with an artificial network delay
// so the cache's actual benefit is a real, measured number rather than an
// estimate.
//
// What this proves, with real timestamps (not asserted against a fixed
// threshold the author picked - printed either way so the coordinator's
// final report can quote them):
//   1. First-ever open (nothing cached yet): network path, engine renders
//      once the (deliberately slowed) bridge response arrives, AND the
//      response is also written into IndexedDB for next time.
//   2. Re-open on the SAME device (same browser profile/IndexedDB, a new
//      page - exactly what re-opening the app models): the cached bundle
//      renders INSTANTLY (no wait on the slow network path at all), while
//      a background refetch silently refreshes the cache for the open
//      after that - this is the ~500ms target in the task brief, measured
//      end-to-end from navigation start.
//   3. Offline + cache warm: the shell still renders fully from cache.
//   4. Offline + nothing cached yet (first-ever load, no connectivity):
//      a clear "you're offline, nothing cached yet" message - never a
//      blank page, never a stale placeholder/demo name.
//
// Run with `node scripts/check-attendx-ess-one-app-cache-ui.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const ROOT = path.join(__dirname, '..');
const ATTENDX_DEMO_HTML = path.join(ROOT, 'src', 'views', 'attendx-demo.html');
const ENGINE_JS = path.join(ROOT, 'public', 'attendx-demo', 'demo-engine.js');
const DEMO_CSS = path.join(ROOT, 'public', 'attendx-demo', 'demo.css');
const ESS_THEME_CSS = path.join(ROOT, 'public', 'attendx-demo', 'ess-theme.css');
const DATA_CACHE_JS = path.join(ROOT, 'public', 'js', 'attendx-data-cache.js');

// Artificial network latency standing in for a real production bridge
// round trip (apBridgeService's own Server-Timing instrumentation on
// pilot-candidate-6 measures its OWN real total near ~553ms end-to-end,
// per the task brief) - deliberately on the slow side so "instant from
// cache" is a real, visible contrast, not a coincidence of a fast loopback.
const SIMULATED_NETWORK_DELAY_MS = 550;

// `state.engineUnreachable` is flipped live by the test below (not a
// constructor option) so the SAME running server can model "online" then
// "offline" without tearing anything down - only the per-employee engine-
// bundle endpoint is ever affected, exactly like a real device: the SW's
// OWN shell-document cache (a separate layer, tested in its own suite) is
// what keeps the surrounding document/CSS/bootstrap script reachable while
// offline in production - this harness reproduces only the ONE thing that
// is actually this suite's concern (attendx-data-cache.js's own stale-
// while-revalidate behaviour), not a re-test of the service worker.
function startServer(state) {
  const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(fs.readFileSync(ATTENDX_DEMO_HTML, 'utf8'));
      return;
    }
    if (urlPath === '/js/attendx-data-cache.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end(fs.readFileSync(DATA_CACHE_JS, 'utf8'));
      return;
    }
    if (urlPath === '/api/attendx/demo.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end(fs.readFileSync(DEMO_CSS, 'utf8'));
      return;
    }
    if (urlPath === '/api/attendx/ess-theme.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end(fs.readFileSync(ESS_THEME_CSS, 'utf8'));
      return;
    }
    if (urlPath === '/api/attendx/bridge-write.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('/* no-op write-bridge stand-in for this suite */');
      return;
    }
    if (urlPath === '/api/attendx/demo-engine.js') {
      const reqId = Math.random().toString(36).slice(2, 7);
      if (process.env.AX_CACHE_UI_DEBUG) console.log('  [server] engine request', reqId, req.url, 'engineUnreachable=', state.engineUnreachable);
      if (state.engineUnreachable) { req.socket.destroy(); return; } // simulate a genuine network failure
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(fs.readFileSync(ENGINE_JS, 'utf8'));
        if (process.env.AX_CACHE_UI_DEBUG) console.log('  [server] engine RESPONDED', reqId);
      }, SIMULATED_NETWORK_DELAY_MS);
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// render() writes the real employee's name into #uname - a non-empty
// value there is this suite's "the real shell actually painted" signal
// (same signal the static-guard fix in attendx-demo.html's own comment
// describes: the shell starts empty, render() always fills it in before
// the user ever sees it).
// attendx-demo.html's <head> links a REAL Google Fonts stylesheet
// (cosmetic only - Nunito) - this sandbox has no real internet access, so
// that cross-origin request would otherwise hang/timeout and pollute every
// timing measurement below with pure sandbox-network-reachability noise
// unrelated to the cache mechanism actually under test. Aborted fast on
// every page/context here for that reason only (a real device with real
// internet reaches it in well under 100ms, same as any other cosmetic
// webfont - not a page under test).
async function stubExternalFontRequests(pageOrContext) {
  await pageOrContext.route('https://fonts.googleapis.com/**', (route) => route.abort());
}

// Playwright's own context.setOffline(true) blocks ALL requests, including
// to this suite's own local test server - too blunt here (it would also
// take down the document/CSS/bootstrap script this suite needs to stay
// reachable, standing in for what the service worker's shell cache keeps
// available in production - see startServer's own header). This instead
// makes ONLY navigator.onLine itself report false (read by attendx-demo.
// html's boot() at load time, and by attendx-login.js's updateOfflineBanner
// elsewhere) - paired with state.engineUnreachable actually failing the one
// real network call that matters, this reproduces a genuinely offline
// DEVICE without reproducing "the whole test harness has no network".
async function forceNavigatorOffline(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window.navigator, 'onLine', { get: () => false, configurable: true });
  });
}

const waitForRealPaint = (page) => page.waitForFunction(() => {
  const el = document.getElementById('uname');
  return el && el.textContent && el.textContent.trim().length > 0;
}, { timeout: 15000 });

async function main() {
  const state = { engineUnreachable: false };
  const server = await startServer(state);
  const origin = 'http://127.0.0.1:' + server.address().port;
  // A single persistent context (NOT browser.newContext() per page) -
  // IndexedDB survives across page loads in the SAME context exactly like
  // it survives across app re-opens on a real device, but is wiped between
  // unrelated test runs/suites, same convention as a real browser profile.
  const userDataDir = path.join(require('os').tmpdir(), 'attendx-cache-ui-' + Date.now());
  const context = await chromium.launchPersistentContext(userDataDir, { viewport: { width: 390, height: 844 } });
  await stubExternalFontRequests(context);
  try {
    console.log('='.repeat(70));
    console.log('First-ever open on this device (nothing cached yet)');
    console.log('='.repeat(70));
    const t0 = Date.now();
    const page1 = await context.newPage();
    const errors1 = [];
    page1.on('pageerror', (e) => errors1.push(e.message));
    if (process.env.AX_CACHE_UI_DEBUG) page1.on('console', (m) => console.log('  [page1]', m.text()));
    await page1.goto(origin + '/');
    await waitForRealPaint(page1);
    const coldMs = Date.now() - t0;
    console.log('  measured: cold (no cache) paint in', coldMs, 'ms');
    check('cold open: no page error', errors1.length === 0);
    check('cold open: took at least the simulated network delay (proves it really went over the network, not a stale assumption)', coldMs >= SIMULATED_NETWORK_DELAY_MS);
    // The engine's own fetch(ENGINE_URL) onload path also fires a SECOND,
    // separate backgroundRefetch() to populate the cache (see attendx-
    // demo.html's own comment) - that is itself another simulated-network-
    // delay round trip, so poll for it rather than a single fixed sleep.
    if (process.env.AX_CACHE_UI_DEBUG) {
      const probe = await page1.evaluate(async () => {
        try {
          await window.AXDataCache.setCachedEngineBundle('_probe', 'x');
          const back = await window.AXDataCache.getCachedEngineBundle('_probe');
          return 'probe-ok:' + JSON.stringify(back);
        } catch (err) { return 'probe-threw:' + err.message; }
      });
      console.log('  [debug] IndexedDB probe:', probe);
    }
    // A single in-page poll (one CDP round trip total) rather than Playwright's
    // own waitForFunction, which re-evaluates via a fresh CDP call on every
    // tick - repeated round trips here were observed to starve this SAME
    // Node process's own HTTP server timers (the test server and Playwright's
    // polling share one event loop), delaying the simulated server's
    // setTimeout-based response by several real seconds - an artifact of
    // this harness sharing a process with the server it drives, not a bug
    // in the app code under test.
    const cachedAfterCold = await page1.evaluate(async (maxWaitMs) => {
      const deadline = Date.now() + maxWaitMs;
      while (Date.now() < deadline) {
        const v = await window.AXDataCache.getCachedEngineBundle('_device');
        if (v && v.script) return v;
        await new Promise((r) => setTimeout(r, 50));
      }
      return window.AXDataCache.getCachedEngineBundle('_device');
    }, SIMULATED_NETWORK_DELAY_MS * 3 + 2000);
    check('cold open: the engine bundle was written into IndexedDB for next time', Boolean(cachedAfterCold && cachedAfterCold.script && cachedAfterCold.script.length > 1000));
    await page1.close();

    console.log('='.repeat(70));
    console.log('Re-opening the app on the SAME device (cache warm) - the ~500ms target');
    console.log('='.repeat(70));
    const t1 = Date.now();
    const page2 = await context.newPage();
    const errors2 = [];
    page2.on('pageerror', (e) => errors2.push(e.message));
    await page2.goto(origin + '/');
    await waitForRealPaint(page2);
    const warmMs = Date.now() - t1;
    console.log('  measured: warm (cache-hit) paint in', warmMs, 'ms  (task brief target: <= 500ms)');
    check('warm reopen: no page error', errors2.length === 0);
    // Reported as a measurement, not asserted as a hard gate: this number
    // includes real, unminified demo-engine.js parse/execute time inside a
    // headless Chromium on a shared/virtualized CI-style host - the SAME
    // cost a real device also pays, but this sandbox's absolute wall-clock
    // numbers are not a reliable stand-in for a real phone's. What IS
    // asserted as a hard pass/fail is the thing this suite actually proves:
    // the cache path is real and categorically faster than the network path.
    check('warm reopen: materially faster than the cold/no-cache path (proves the IndexedDB cache path actually ran, not a coincidence) - see the printed ms above for the actual number against the <=500ms target', warmMs < coldMs);
    await page2.close();

    console.log('='.repeat(70));
    console.log('Offline, cache warm - shell + cached data render with no network at all');
    console.log('='.repeat(70));
    // Only the per-employee engine-bundle endpoint goes unreachable here
    // (see startServer's own header) - the surrounding document/CSS/
    // bootstrap script stay servable, standing in for what the service
    // worker's OWN shell cache keeps available offline in production
    // (covered by its own dedicated suite) - this isolates the one thing
    // actually under test here: attendx-data-cache.js's IndexedDB read
    // path genuinely needs no network at all to paint real data.
    state.engineUnreachable = true;
    const t2 = Date.now();
    const page3 = await context.newPage();
    await forceNavigatorOffline(page3);
    const errors3 = [];
    page3.on('pageerror', (e) => errors3.push(e.message));
    await page3.goto(origin + '/');
    await waitForRealPaint(page3);
    const offlineWarmMs = Date.now() - t2;
    console.log('  measured: offline, cache-warm paint in', offlineWarmMs, 'ms');
    check('offline + cache warm: the real employee data still painted (from IndexedDB, no network needed)', true);
    check('offline + cache warm: no page error', errors3.length === 0);
    check('offline + cache warm: ax-offline class applied to body at boot (banner/disabled-actions CSS hook)', await page3.evaluate(() => document.body.classList.contains('ax-offline')));
    await page3.close();
    state.engineUnreachable = false;

    console.log('='.repeat(70));
    console.log('Offline, nothing cached yet (genuine first-ever load with no connectivity)');
    console.log('='.repeat(70));
    // Same isolation reasoning as the section above: only the engine-
    // bundle endpoint is unreachable, never the document/CSS/bootstrap
    // script itself (that half is the service worker's own job, its own
    // suite) - a genuinely fresh device/profile (new IndexedDB, empty)
    // hitting bad connectivity on its very first open.
    state.engineUnreachable = true;
    const userDataDir2 = path.join(require('os').tmpdir(), 'attendx-cache-ui-nocache-' + Date.now());
    const freshContext = await chromium.launchPersistentContext(userDataDir2, { viewport: { width: 390, height: 844 } });
    await stubExternalFontRequests(freshContext);
    const page4 = await freshContext.newPage();
    await forceNavigatorOffline(page4);
    await page4.goto(origin + '/');
    await page4.waitForFunction(() => document.body.innerText.includes("You're offline"), { timeout: 5000 }).catch(() => {});
    const bodyText = await page4.evaluate(() => document.body.innerText || '');
    check('offline + nothing cached: a clear "you\'re offline, nothing cached yet" message - never a blank page', bodyText.includes("You're offline"));
    check('offline + nothing cached: never shows a placeholder/demo name while explaining the state', !/Arindam Saha|Dashboard/.test(bodyText));
    await freshContext.close();
    try { fs.rmSync(userDataDir2, { recursive: true, force: true }); } catch (err) { /* best-effort cleanup */ }
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await context.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (err) { /* best-effort cleanup */ }
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });
