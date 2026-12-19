// AttendX Web Push PWA (2026-12, feature/push-notifications) - Playwright
// coverage for the client-side pieces: the Home soft-prompt card
// (show/dismiss/7-day cooldown), the More-sheet Notifications toggle
// render states, and service worker registration at the correct scope.
// Same minimal ad-hoc static server + real-source-loading technique as
// scripts/check-attendx-ess-live-polish-ui.js (never a re-implementation
// of demo-engine.js/push-client.js/sw.js - the REAL files, served as-is).
// The full "grant permission -> real PushManager.subscribe()" round trip
// needs a real, network-reachable push service even in automation (a
// browser context's granted 'notifications' permission does not fake
// that network call) - deliberately NOT exercised here; a real send is
// covered instead by the owner-only "Send test notification" button
// (More screen, manual, gated behind explicit approval each time) and by
// scripts/check-attendx-push-sw-logic.js's own real-source
// notificationclick coverage (what happens once a push DOES arrive).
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

// Headless Chromium (confirmed empirically in this sandboxed environment,
// not assumed) reports Notification.permission as 'denied' by default -
// real browsers in normal (non-automated) use default to 'default'
// (neither granted nor denied) until the user is actually asked. Forcing
// the getter here makes every scenario below deterministic regardless of
// the launching environment's own headless notification policy, rather
// than fighting that policy via launch flags.
async function forceNotificationPermission(page, value) {
  await page.addInitScript((v) => {
    Object.defineProperty(Notification, 'permission', { get: () => v });
  }, value);
}

let PORT;
function startServer() {
  const ROOT = path.join(__dirname, '..', 'public', 'attendx-demo');
  const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath === '/demo-engine.js' || urlPath === '/demo.css' || urlPath === '/ess-theme.css' || urlPath === '/attendx-demo/push-client.js') {
      const file = urlPath === '/attendx-demo/push-client.js' ? path.join(ROOT, 'push-client.js') : path.join(ROOT, urlPath.slice(1));
      const ct = urlPath.endsWith('.css') ? 'text/css' : 'application/javascript';
      res.setHeader('Content-Type', ct);
      res.end(fs.readFileSync(file, 'utf8'));
      return;
    }
    if (urlPath === '/attendx-sw.js') {
      // Merged sw.js (2026-12, coordinator merge of feature/ess-one-app +
      // feature/push-notifications) now serves BOTH shell-caching and
      // push/notificationclick from one file, only at this templated route
      // - the old, separate /attendx-push-sw.js route is gone (see
      // server.js's own header comment). The real route substitutes
      // __AX_SW_VERSION__/__AX_BASE__ server-side; this mock does the same
      // minimal substitution (empty base, a fixed fake version string) so
      // the served file is syntactically/functionally real, never left
      // with literal unsubstituted placeholder text.
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Service-Worker-Allowed', '/');
      let src = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
      src = src.split('__AX_SW_VERSION__').join('test-fixed-version').split('__AX_BASE__').join('');
      res.end(src);
      return;
    }
    if (urlPath === '/api/attendx/push/vapid-public-key') {
      res.setHeader('Content-Type', 'application/json');
      // A syntactically-plausible base64url VAPID public key - never
      // actually used to call pushManager.subscribe() in this suite (see
      // this file's own header for why), only to prove push-client.js
      // treats the feature as enabled and renders accordingly.
      res.end(JSON.stringify({ ok: true, enabled: true, publicKey: 'BBeXampleFakeVapidPublicKeyForTestOnly000000000000000000000000000000000', canSendTest: false }));
      return;
    }
    if (urlPath === '/api/attendx/push/prefs') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true })); return; }
    // A trimmed-down version of src/views/attendx-demo.html's own real
    // body shell - same elements check-attendx-ess-live-polish-ui.js
    // already relies on, PLUS the two push-client.js hooks are reachable
    // because the real demo-engine.js (loaded below) already carries them.
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html><head>
      <link rel="stylesheet" href="/demo.css" /><link rel="stylesheet" href="/ess-theme.css" />
      </head><body>
      <div class="app"><aside class="sb" id="sb"><nav class="nav" id="nav"></nav></aside>
      <div class="overlay" id="ov"></div>
      <div class="main"><header class="wih" id="wih"></header>
      <header class="top"><h1 id="title">Dashboard<small></small></h1>
      <select class="inp" id="cycleSel"></select>
      <div class="chipu"><div class="av" id="uav">AS</div><div class="nm"><b id="uname"></b><div class="muted" id="urole"></div></div></div>
      </header><section class="view" id="view"></section></div></div>
      <nav class="bnav" id="bnav"></nav>
      <div class="modal hidden" id="modal"><div class="mc" id="mc"></div></div>
      <div class="toast" id="toast"></div>
      <script src="/demo-engine.js"></script>
      <script src="/attendx-demo/push-client.js"></script>
      </body></html>`);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('='.repeat(70));
    console.log('Home soft-prompt card - shows on first load, Notification.permission still "default"');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof render === 'function' && typeof window.ApPush !== 'undefined');
      await page.waitForSelector('#axPushSoftCard', { timeout: 5000 });
      const text = await page.textContent('#axPushSoftCard');
      check('soft card shows the exact copy "Get alerts for approvals and updates"', /Get alerts for approvals and updates/.test(text));
      check('soft card has a "Turn on" button', /Turn on/.test(text));
      check('soft card has a "Not now" button', /Not now/.test(text));
      check('no page errors while push-client.js loaded/ran', pageErrors.length === 0);
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('"Not now" dismisses the card and starts the 7-day cooldown');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForSelector('#axPushSoftCard');
      await page.click('#axPushSoftCard button:has-text("Not now")');
      const goneImmediately = (await page.$('#axPushSoftCard')) === null;
      check('the card is removed immediately on "Not now"', goneImmediately);
      const dismissedAt = await page.evaluate(() => Number(localStorage.getItem('ap_push_card_dismissed_at') || 0));
      check('a dismissal timestamp was actually persisted to localStorage', dismissedAt > 0);
      // Re-run the render hook (simulating navigating away and back to
      // Home) WITHOUT reloading the page - the card must not reappear
      // within the cooldown window.
      await page.evaluate(() => { render(); });
      await page.waitForTimeout(200);
      const reappeared = (await page.$('#axPushSoftCard')) !== null;
      check('the card does NOT reappear on a later render() within the 7-day cooldown', !reappeared);
      // Fake an expired cooldown (8 days ago) and re-render - the card
      // must come back, proving the cooldown is time-based, not a
      // permanent one-time dismissal.
      await page.evaluate(() => { localStorage.setItem('ap_push_card_dismissed_at', String(Date.now() - 8 * 24 * 60 * 60 * 1000)); render(); });
      await page.waitForSelector('#axPushSoftCard', { timeout: 5000 });
      check('the card DOES reappear once the 7-day cooldown has expired', true);
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Service worker registers at the correct base-path-aware scope');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const consoleMsgs = [];
      page.on('console', (m) => consoleMsgs.push(m.type() + ': ' + m.text()));
      page.on('pageerror', (e) => consoleMsgs.push('pageerror: ' + e.message));
      await forceNotificationPermission(page, 'default');
      await page.goto('http://127.0.0.1:' + PORT + '/');
      // getRegistration() (no args) matches by the CALLING document's own
      // URL against each registration's scope - the test page itself is
      // served at "/" (root), which is NOT under our push SW's own
      // "/attendx" scope (by design - see push-client.js's own comment on
      // why the scope is kept narrow), so that lookup would never find
      // it here even once truly registered. getRegistrations() (plural,
      // every registration for this origin, regardless of the calling
      // page's own URL) is the reliable way to find it in a test harness
      // whose own page doesn't live under the real app's scope.
      // Single atomic evaluate (find + read .scope in ONE browser round trip)
      // - a separate waitForFunction THEN a second evaluate() left a real
      // window for the registration to transition between the two calls
      // (confirmed empirically: waitForFunction's own poll found it, yet an
      // immediately-following separate evaluate() sometimes did not).
      let scope = null;
      for (let attempt = 0; attempt < 40 && scope == null; attempt++) {
        scope = await page.evaluate(async () => {
          const regs = await navigator.serviceWorker.getRegistrations();
          const reg = regs.find((r) => r.active && r.active.scriptURL.includes('attendx-sw.js'));
          return reg ? reg.scope : null;
        });
        if (scope == null) await page.waitForTimeout(200);
      }
      if (scope == null) {
        const debugRegs = await page.evaluate(async () => {
          const regs = await navigator.serviceWorker.getRegistrations();
          return regs.map((r) => ({ scope: r.scope, active: r.active && r.active.scriptURL, installing: r.installing && r.installing.scriptURL, waiting: r.waiting && r.waiting.scriptURL }));
        });
        console.log('DEBUG registrations after retries:', JSON.stringify(debugRegs));
        console.log('DEBUG console/page messages:', JSON.stringify(consoleMsgs, null, 2));
      }
      check('the service worker registered with scope ending in "/attendx" (matching the manifest\'s own start_url/scope exactly)', Boolean(scope) && scope.endsWith('/attendx'));
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('More sheet - not yet subscribed: a single "Turn on" row, no toggles yet');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof window.ApPush !== 'undefined');
      await page.evaluate(() => { essMore(); });
      await page.waitForFunction(() => { const el = document.getElementById('axPushMoreSlot'); return el && el.innerHTML.trim().length > 0; });
      const html = await page.evaluate(() => document.getElementById('axPushMoreSlot').innerHTML);
      check('shows the "Notifications" section heading', /Notifications/.test(html));
      check('shows a single "Turn on" action (not subscribed yet - no per-type toggles)', /Turn on/.test(html));
      check('does NOT show the blocked-guidance text (permission is still "default", not denied)', !/blocked/.test(html));
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('More sheet - permission denied: blocked guidance shown, Home card hidden');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(Notification, 'permission', { get: () => 'denied' });
      });
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof window.ApPush !== 'undefined');
      await page.waitForTimeout(300); // let the Home-card render hook run its course
      const cardPresent = (await page.$('#axPushSoftCard')) !== null;
      check('the Home soft-prompt card never shows once permission is denied (More screen carries the guidance instead)', !cardPresent);
      await page.evaluate(() => { essMore(); });
      await page.waitForFunction(() => { const el = document.getElementById('axPushMoreSlot'); return el && el.innerHTML.trim().length > 0; });
      const html = await page.evaluate(() => document.getElementById('axPushMoreSlot').innerHTML);
      check('shows the exact blocked guidance copy', /Notifications: blocked.*enable from phone settings/.test(html));
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Owner review fix - "Request decided" push navigate opens the SPECIFIC request\'s own detail sheet');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof window.ApPush !== 'undefined' && typeof S !== 'undefined');
      // demo-engine.js's own seed data (ME defaults to 'ALC1042') has a
      // real LEAVES row id:3 ('Family trip – Darjeeling', 21-24 Dec,
      // Pending) - the exact shape a real notifyRequestDecided payload's
      // own meta.id would carry for this employee/request.
      await page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', {
          origin: location.origin,
          data: { type: 'ap-push-navigate', screen: 'my-requests', meta: { type: 'PL', from: '2026-12-21', to: '2026-12-24', decision: 'Approved', id: 3 } }
        }));
      });
      await page.waitForFunction(() => S.view === 'leave');
      await page.waitForSelector('#modal:not(.hidden)', { timeout: 5000 });
      const modalText = await page.textContent('#mc');
      check('the modal opens (not just the generic My Requests list)', true);
      check('the modal shows THAT SPECIFIC request\'s own reason text ("Family trip")', /Family trip/.test(modalText));
      check('the modal shows that request\'s own date range (21 Dec)', /21 Dec/.test(modalText));
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Owner review fix - a push navigate with no matching request id falls back to the plain My Requests list (no modal, no crash)');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(e.message));
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof window.ApPush !== 'undefined' && typeof S !== 'undefined');
      await page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', {
          origin: location.origin,
          data: { type: 'ap-push-navigate', screen: 'my-requests', meta: { type: 'PL', decision: 'Approved', id: 999999 } }
        }));
      });
      await page.waitForFunction(() => S.view === 'leave');
      await page.waitForTimeout(200);
      const modalHidden = await page.evaluate(() => document.getElementById('modal').classList.contains('hidden'));
      check('an unmatched request id lands on the plain My Requests list (modal stays closed, graceful fallback)', modalHidden);
      check('no page errors for an unmatched/unknown request id', pageErrors.length === 0);
      await context.close();
    }

    console.log('='.repeat(70));
    console.log('Owner review fix - a decided notification with NO id (comp-off credit) falls back to the plain list, exactly like before this fix');
    console.log('='.repeat(70));
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await forceNotificationPermission(page, 'default');
      await page.goto('http://127.0.0.1:' + PORT + '/');
      await page.waitForFunction(() => typeof window.ApPush !== 'undefined' && typeof S !== 'undefined');
      await page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', {
          origin: location.origin,
          data: { type: 'ap-push-navigate', screen: 'my-requests', meta: { type: 'CO', decision: 'Approved' } }
        }));
      });
      await page.waitForFunction(() => S.view === 'leave');
      await page.waitForTimeout(200);
      const modalHidden = await page.evaluate(() => document.getElementById('modal').classList.contains('hidden'));
      check('a comp-off credit decision (no id) lands on the plain My Requests list, not a modal', modalHidden);
      await context.close();
    }

    console.log('\n' + pass + '/' + (pass + fail) + ' passed');
    if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  } finally {
    await browser.close();
    server.close();
  }
}

main()
  .catch((err) => { console.error('Unexpected error:', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
