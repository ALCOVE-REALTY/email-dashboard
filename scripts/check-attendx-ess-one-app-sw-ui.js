// AttendX ESS "one app" native-speed rebuild (2026-12) - service worker
// new-version-deploy simulation + static guard/reachability, headless
// check.
//
// Drives the REAL public/attendx-demo/sw.js against a minimal server that
// replicates server.js's own /attendx-sw.js route glue (the trivial
// __AX_SW_VERSION__/__AX_BASE__ substitution - see that route's own
// comment) with a MUTABLE version, so the exact same file can be served
// as "deploy 1" then "deploy 2" without restarting anything - this proves
// the real sw.js file's own install/activate/fetch logic, not a
// reimplementation of it.
//
// Run with `node scripts/check-attendx-ess-one-app-sw-ui.js`.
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
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

const ROOT = path.join(__dirname, '..');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'public', 'attendx-demo', 'sw.js'), 'utf8');
// ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2) - FIX: this used to
// read a static public/attendx-demo/manifest.webmanifest file that no
// longer exists (pre-existing breakage from the ess-one-app/push-
// notifications merge - the manifest has been served dynamically via
// pushService.buildWebManifest() since that merge, see src/views/
// attendx.html's own comment on its <link rel="manifest"> tag and
// server.js's /attendx-manifest.webmanifest route). Reuse the REAL
// builder (root base path, '') instead of a second, drifted copy of the
// manifest's field values.
const MANIFEST_JSON = JSON.stringify(require(path.join(ROOT, 'src', 'attendancePayroll', 'pushService.js')).buildWebManifest(''));
const ATTENDX_HTML_SRC = fs.readFileSync(path.join(ROOT, 'src', 'views', 'attendx.html'), 'utf8');

// Every file this suite needs to actually serve for the real SHELL_ASSETS
// list (see sw.js's own array) to precache successfully - static files
// only; the two /api/ exceptions (demo.css/ess-theme.css) and the Home
// iframe document (/api/attendx/app) are stood in with trivial but
// genuinely distinct-per-version bodies below, so "a shell file changed"
// is actually exercised end to end.
const STATIC_FILES = {
  '/css/attendx.css': path.join(ROOT, 'public', 'css', 'attendx.css'),
  '/css/attendx-login.css': path.join(ROOT, 'public', 'css', 'attendx-login.css'),
  '/js/attendx.js': path.join(ROOT, 'public', 'js', 'attendx.js'),
  '/js/attendx-login.js': path.join(ROOT, 'public', 'js', 'attendx-login.js'),
  '/js/attendx-data-cache.js': path.join(ROOT, 'public', 'js', 'attendx-data-cache.js'),
  '/fonts/inter/inter-latin.woff2': path.join(ROOT, 'public', 'fonts', 'inter', 'inter-latin.woff2'),
  '/fonts/inter/inter-latin-ext.woff2': path.join(ROOT, 'public', 'fonts', 'inter', 'inter-latin-ext.woff2'),
  '/img/alcove-logo-transparent.png': path.join(ROOT, 'public', 'img', 'alcove-logo-transparent.png')
};

function startServer(state) {
  const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath === '/attendx') { res.setHeader('Content-Type', 'text/html'); res.end(ATTENDX_HTML_SRC); return; }
    if (urlPath === '/attendx-manifest.webmanifest') { res.setHeader('Content-Type', 'application/manifest+json'); res.end(MANIFEST_JSON); return; }
    if (urlPath === '/api/attendx/demo.css' || urlPath === '/api/attendx/ess-theme.css') {
      // A trivial, deliberately version-stamped body - real byte content
      // doesn't matter here, only that "deploy 2" serves something
      // different from "deploy 1" so a version bump is genuine.
      res.setHeader('Content-Type', 'text/css');
      res.end('/* ' + urlPath + ' deploy=' + state.version + ' */ body{color:#000}');
      return;
    }
    if (urlPath === '/api/attendx/app') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Home deploy=' + state.version + '</title><div id="realHome">Home</div>'); return; }
    if (urlPath === '/attendx-sw.js') {
      let src = SW_SRC.split('__AX_SW_VERSION__').join(state.version).split('__AX_BASE__').join('');
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.end(src);
      return;
    }
    const file = STATIC_FILES[urlPath];
    if (file) {
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.end(data);
      });
      return;
    }
    res.writeHead(404); res.end('not found: ' + urlPath);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function main() {
  const state = { version: 'deploy1' };
  const server = await startServer(state);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('Static guard + reachability (manifest, SW, attendx.html)');
    console.log('='.repeat(70));
    check('served attendx.html contains no placeholder/demo name anywhere ("Arindam Saha", a bare "Dashboard" page title, etc.)', !/Arindam Saha/.test(ATTENDX_HTML_SRC) && !/>Dashboard</.test(ATTENDX_HTML_SRC));
    check('served attendx.html is exactly one HTML document (one <html>, one <body> - no second nested document)', (ATTENDX_HTML_SRC.match(/<html[\s>]/g) || []).length === 1 && (ATTENDX_HTML_SRC.match(/<body[\s>]/g) || []).length === 1);
    check('manifest.webmanifest has the exact field values specified (name, short_name, theme_color, background_color, display, start_url/scope, icons)', (() => {
      const m = JSON.parse(MANIFEST_JSON);
      // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2, item 2) - theme_color
      // moved to #06294A (== background_color, the gradient's own start
      // stop) so the OS's auto-built system splash never jumps color.
      return m.name === 'Alcove AttendX' && m.short_name === 'AttendX' && m.theme_color === '#06294A' && m.background_color === '#06294A' &&
        m.display === 'standalone' && m.start_url === '/attendx' && m.scope === '/attendx' &&
        Array.isArray(m.icons) && m.icons.some((i) => i.src === '/attendx-demo/icons/icon-192.png') && m.icons.some((i) => i.src === '/attendx-demo/icons/icon-512.png');
    })());
    check('sw.js never caches an /api/ response except the two documented shell exceptions (demo.css/ess-theme.css/app)', (() => {
      // A static-source guard (not a live network assertion) - the FETCH
      // simulation below proves this behaviourally too.
      return SW_SRC.includes("url.pathname.indexOf(AX_BASE + '/api/') === 0 && !isShellPathUnderApi) return;");
    })());

    console.log('='.repeat(70));
    console.log('Deploy 1: fresh install, shell precached');
    console.log('='.repeat(70));
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    if (process.env.AX_SW_UI_DEBUG) {
      context.on('serviceworker', (worker) => {
        console.log('  [debug] serviceworker spawned:', worker.url());
        worker.on('console', (m) => console.log('  [sw console]', m.text()));
      });
    }
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(origin + '/attendx');
    await page.evaluate((o) => navigator.serviceWorker.register(o + '/attendx-sw.js', { scope: o + '/attendx' }), origin);
    await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), { timeout: 10000 });
    await page.waitForFunction(() => caches.keys().then((ks) => ks.some((k) => k.startsWith('attendx-shell-'))), { timeout: 10000 });

    const cacheNamesV1 = await page.evaluate(() => caches.keys());
    check('deploy 1: a versioned attendx-shell-* cache now exists', cacheNamesV1.some((k) => k.startsWith('attendx-shell-')));
    await checkAsync('deploy 1: the shell asset list is actually cached (at least the core CSS/JS files + /attendx itself)', async () => {
      const cacheName = cacheNamesV1.find((k) => k.startsWith('attendx-shell-'));
      const keys = await page.evaluate((cn) => caches.open(cn).then((c) => c.keys()).then((reqs) => reqs.map((r) => new URL(r.url).pathname)), cacheName);
      return keys.includes('/attendx') && keys.includes('/css/attendx.css') && keys.includes('/js/attendx-login.js') && keys.includes('/api/attendx/app');
    });
    check('no page error after SW registration/install', pageErrors.length === 0);

    console.log('='.repeat(70));
    console.log('Deploy 2: a new version downloads in the background, activates only when told to (never mid-session)');
    console.log('='.repeat(70));
    state.version = 'deploy2';
    // A real deploy's new SW bytes differ (even a one-character bump in
    // CACHE_VERSION, exactly like assetVersions.js's own content-hash
    // behaviour) - registration.update() is what a real browser does
    // periodically/on navigation; called explicitly here instead of
    // waiting on that timer.
    const waitingSeen = await page.evaluate(() => new Promise((resolve) => {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (!reg) return resolve(false);
        if (reg.waiting) return resolve(true);
        const onUpdateFound = () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && reg.waiting) resolve(true);
          });
        };
        reg.addEventListener('updatefound', onUpdateFound);
        reg.update();
        setTimeout(() => resolve(Boolean(reg.waiting)), 8000);
      });
    }));
    check('deploy 2: the new version installs in the background and waits (registration.waiting is set) - never auto-activates mid-session', waitingSeen);

    // Confirm the OLD version is still the one actually serving requests
    // right now (the new one is only "waiting", per the task brief - "next
    // launch e (ba user idle hole) silently activate", never mid-session).
    const stillOldBeforeActivate = await page.evaluate(() => fetch('/api/attendx/app?embedded=1').then((r) => r.text()));
    if (process.env.AX_SW_UI_DEBUG) console.log('  [debug] stillOldBeforeActivate:', JSON.stringify(stillOldBeforeActivate));
    check('deploy 2 (before activation): the page is STILL served the old version\'s response - a waiting SW never takes over mid-session on its own', stillOldBeforeActivate.includes('deploy=deploy1'));

    if (!waitingSeen) {
      console.log('  [skip] no waiting worker was observed within the budget above - skipping the activation-dependent checks below rather than hanging on them');
      check('deploy 2 (after activation): the OLD versioned cache was evicted (skipped - no waiting worker)', false);
      check('deploy 2 (after activation): a NEW versioned cache exists (skipped - no waiting worker)', false);
      check('after reload: the old bundle is never served again (skipped - no waiting worker)', false);
    } else {
      // The exact same client-driven flow public/js/attendx-login.js itself
      // uses - postMessage('SKIP_WAITING') only at a safe, user-invisible
      // moment (this suite doesn't re-test that timing gate, already covered
      // by attendx-login.js's own code/comments - just the SW-side
      // reaction). Raced against an explicit timeout so a missed event can
      // never hang this script indefinitely.
      const gotControllerChange = await page.evaluate(() => Promise.race([
        new Promise((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(true), { once: true });
          navigator.serviceWorker.getRegistration().then((reg) => { if (reg && reg.waiting) reg.waiting.postMessage('SKIP_WAITING'); else resolve(false); });
        }),
        new Promise((resolve) => setTimeout(() => resolve(false), 8000))
      ]));
      check('deploy 2: SKIP_WAITING -> controllerchange actually fired (the new worker took control)', gotControllerChange);
      // Poll for 'activate' to actually finish evicting the old cache
      // (its own event.waitUntil work) rather than a fixed sleep -
      // confirmed (via a temporary direct console.log inside sw.js's own
      // 'activate' handler, forwarded through Playwright's `serviceworker`
      // event) that 'activate' can fire noticeably LATER than the page's
      // own `controllerchange` event in this shared/virtualized sandbox -
      // a real OS/IPC scheduling gap between the browser and worker
      // process under load, not a logic bug (the eviction itself runs
      // and succeeds every time once 'activate' actually starts). Allowed
      // a generous budget here for that reason.
      //
      // IMPORTANT: this must NOT be a Node-side `page.waitForFunction`
      // poll - that repeatedly round-trips over CDP, and this exact test
      // process (hosting both the HTTP server AND the Playwright driver)
      // was already proven elsewhere in this suite family (see
      // check-attendx-ess-one-app-cache-ui.js's own history) to suffer
      // multi-second Node setTimeout-callback starvation under that
      // pattern. Use a single in-page poll loop (one CDP call) instead,
      // exactly like that fix.
      const oldCacheName = cacheNamesV1.find((x) => x.startsWith('attendx-shell-'));
      await page.evaluate((args) => {
        const { old, maxWaitMs } = args;
        const deadline = Date.now() + maxWaitMs;
        return (async () => {
          while (Date.now() < deadline) {
            const ks = await caches.keys();
            if (!ks.includes(old)) return true;
            await new Promise((r) => setTimeout(r, 100));
          }
          return false;
        })();
      }, { old: oldCacheName, maxWaitMs: 20000 });

      if (process.env.AX_SW_UI_DEBUG) {
        const regState = await page.evaluate(() => navigator.serviceWorker.getRegistration().then((reg) => ({
          active: reg && reg.active && reg.active.scriptURL,
          waiting: reg && reg.waiting && reg.waiting.scriptURL,
          installing: reg && reg.installing && reg.installing.scriptURL,
          controller: navigator.serviceWorker.controller && navigator.serviceWorker.controller.scriptURL
        })));
        console.log('  [debug] registration state after controllerchange+wait:', JSON.stringify(regState));
      }
      const cacheNamesV2 = await page.evaluate(() => caches.keys());
      if (process.env.AX_SW_UI_DEBUG) console.log('  [debug] cacheNamesV1:', cacheNamesV1, 'cacheNamesV2:', cacheNamesV2);
      check('deploy 2 (after activation): the OLD versioned cache was evicted', !cacheNamesV2.some((k) => k === cacheNamesV1.find((x) => x.startsWith('attendx-shell-'))));
      check('deploy 2 (after activation): a NEW versioned cache exists', cacheNamesV2.some((k) => k.startsWith('attendx-shell-') && k.includes('deploy2')));

      // Reload (a real "next launch") - the client is now actually
      // controlled by the new worker and gets the new version's response,
      // proving the old JS bundle is never served again.
      await page.reload();
      const afterReload = await page.evaluate(() => fetch('/api/attendx/app?embedded=1').then((r) => r.text()));
      // This fetch is intercepted by sw.js's own stale-while-revalidate
      // path (cache-first) - the cache was repopulated with 'deploy2'
      // content during 'install' above, so this proves the NEW worker is
      // both in control AND serving the NEW content, not a stale v1 entry.
      check('after reload: the old bundle is never served again - the new worker + new cached content is what\'s actually in control', afterReload.includes('deploy=deploy2'));
    }

    await context.close();
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  process.exit(fail > 0 ? 1 : 0);
}

// A hard safety net (direct project convention - no script here may ever
// hang past its own run) in case some future edit reintroduces an
// unbounded wait somewhere above.
const watchdog = setTimeout(() => { console.error('WATCHDOG: forcing exit after 55s'); process.exit(1); }, 55000);
watchdog.unref();
main().catch((err) => { console.error('FATAL', err); process.exit(1); }).finally(() => clearTimeout(watchdog));
