// AttendX LOGIN FLOW - headless UI check (2026-12, direct instruction).
// Drives the REAL src/views/attendx.html + public/js/attendx-login.js at a
// phone viewport (390x844), with every /api/attendx/* call mocked (no
// server, no store, no send). Locks the client behaviour copied from the
// design reference: exact texts, +91/space/dash strip, spinner-only buttons
// with visually-hidden labels + double-tap guard, Screen 2 only after the
// server's OK, masked number, 6-box auto-advance / paste / auto-submit,
// wrong-OTP shake + clear, locked boxes after too many wrong, 30s resend
// countdown, Change number, reason message on open (mobile changed / HR
// reset), signed-in -> straight to Home, success -> slide-up + Home,
// HR one-time-code fallback, reduced motion, no page errors.
// Deterministic: waits on real states (selectors, controlled route gates,
// Playwright's fake clock) - no fixed sleeps, no timing thresholds.
// Run with `node scripts/check-attendx-login-ui.js`.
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

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ATTENDX_HTML = path.join(__dirname, '..', 'src', 'views', 'attendx.html');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

function startServer() {
  const basePath = require('../src/basePath');
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent(req.url.split('?')[0]);
    // Production serves the app under /p/<slug>/ (Caddy strips the prefix,
    // basePath.js rewrites the HTML) - reproduced here for the /p/wi case.
    const prefixed = urlPath.startsWith('/p/wi/');
    if (prefixed) urlPath = urlPath.slice('/p/wi'.length);
    if (urlPath === '/attendx') {
      const html = fs.readFileSync(ATTENDX_HTML, 'utf8');
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(prefixed ? basePath.withBasePath(html, '/p/wi') : html);
      return;
    }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function main() {
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const pageErrors = [];

  // ESS FIX ROUND 3 (2026-12) - there is no app splash any more and the card
  // is in the very first paint (CSS entrance animation, no event gate). The
  // splash wait below is kept as a harmless no-op guard (absent element ->
  // resolves at once), so every check still measures the settled screen.
  async function waitForSignInSettled(page) {
    await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
    await page.waitForFunction(() => { const s = document.getElementById('axSplash'); return !s || s.hidden; }, { timeout: 5000 });
  }

  // opts.me: response for GET /me; opts.request/verify/code: handlers.
  async function openPage(opts) {
    const o = opts || {};
    const context = await browser.newContext({ viewport: o.viewport || { width: 390, height: 844 }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true, reducedMotion: o.reducedMotion ? 'reduce' : 'no-preference' });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    const calls = { request: [], verify: [], code: [] };
    await page.route('**/api/attendx/me', async (route) => { if (o.meDelayMs) await new Promise((r) => setTimeout(r, o.meDelayMs)); route.fulfill(o.me || json(401, { error: 'Not logged in', reason: 'none', message: null })).catch(() => {}); });
    await page.route('**/api/attendx/debug-flags', (route) => route.fulfill(json(200, { debugPunch: false })));
    // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2) - markHomeReady()
    // now waits for an explicit postMessage from Home's own document (see
    // attendx-login.js's onHomeFrameLoad comment + 'message' listener),
    // not the iframe's `load` event - this fake stand-in sends the same
    // message the real src/views/attendx-demo.html sends once it has
    // actually rendered, so waitForHomeReady() below still resolves.
    await page.route('**/api/attendx/app**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Home</title><div id="realHome">HOME</div><script>try{window.parent.postMessage({type:"ax-home-content-ready"},window.location.origin)}catch(e){}</script>' }));
    await page.route('**/api/attendx/auth/request-otp', async (route) => {
      calls.request.push(JSON.parse(route.request().postData() || '{}'));
      if (o.request) return o.request(route, calls.request.length);
      return route.fulfill(json(200, { ok: true, maskedPhone: '+91 98XXX XX001', resendInSec: 30 }));
    });
    await page.route('**/api/attendx/auth/verify-otp', async (route) => {
      calls.verify.push(JSON.parse(route.request().postData() || '{}'));
      if (o.verify) return o.verify(route, calls.verify.length);
      return route.fulfill(json(200, { ok: true }));
    });
    await page.route('**/api/attendx/auth/verify-one-time-code', async (route) => {
      calls.code.push(JSON.parse(route.request().postData() || '{}'));
      return route.fulfill(o.codeResponse || json(200, { ok: true }));
    });
    if (o.clock) await page.clock.install();
    await page.goto(origin + (o.prefix || '') + '/attendx');
    return { page, context, calls };
  }
  const visibleStep = (page) => page.evaluate(() => ['axlS1', 'axlS2', 'axlS3'].filter((id) => {
    const el = document.getElementById(id);
    return !el.classList.contains('out-left') && !el.classList.contains('out-right');
  }).join(','));
  // ESS LIVE POLISH item 2 (2026-12): success no longer does a full
  // top-level navigation to Home - it loads Home in a same-origin iframe
  // inside #axlHome and waits for that iframe's own `load` event (`.ready`
  // class) instead of a URL change. Verifies the SPA fix directly: the
  // page itself never navigates away from /attendx, AND the real Home
  // content (mocked #realHome) actually rendered inside the iframe.
  const waitForHomeReady = (page) => page.waitForSelector('#axlHome.ready', { state: 'attached' });
  const homeFrameHasRealHome = (page) => {
    const frame = page.frames().find((f) => /\/api\/attendx\/app/.test(f.url()));
    return Boolean(frame) && frame.locator('#realHome').count().then((n) => n === 1);
  };

  try {
    console.log('--- Screen 1 ---');
    {
      const { page, context, calls } = await openPage();
      await waitForSignInSettled(page);
      check('signed out -> the sign-in screen is revealed', true);
      check('exact title + subtitle + footer texts', await page.evaluate(() =>
        document.querySelector('#axlS1 h2').textContent === 'Sign in' &&
        document.querySelector('#axlS1 .sub').textContent === "Enter the mobile number registered with HR. We'll send you a one-time password." &&
        document.querySelector('#axlS1 .foot').textContent === "By signing in you agree to Alcove's attendance policy.Need help? Contact HR."));
      check('logo is the cache-able asset file (not a data URI) and actually loads', await page.evaluate(() => {
        const img = document.querySelector('#axLoginView .logo img');
        return img.getAttribute('src') === '/img/alcove-logo-transparent.png' && img.complete && img.naturalWidth === 520;
      }));
      check('theme-color is #06294A and the self-hosted Inter is the active font', await page.evaluate(async () => {
        await document.fonts.ready;
        return document.querySelector('meta[name=theme-color]').content === '#06294A' && document.fonts.check('700 16px Inter') && /Inter/.test(getComputedStyle(document.getElementById('axlMob')).fontFamily);
      }));
      check('inputs are >= 16px (no iOS zoom) and buttons/links are >= 44px tall', await page.evaluate(() =>
        parseFloat(getComputedStyle(document.getElementById('axlMob')).fontSize) >= 16 &&
        document.getElementById('axlSendBtn').getBoundingClientRect().height >= 44 &&
        document.getElementById('axlOneTimeLink').getBoundingClientRect().height >= 44));
      check('full-screen at phone width (the .phone fills the 844px viewport)', await page.evaluate(() => Math.round(document.querySelector('#axLoginView .phone').getBoundingClientRect().height) === 844));

      await page.fill('#axlMob', '+91 98300-01001');
      check('"+91 98300-01001" is cleaned to the 10 digits "9830001001" and Send OTP un-dims', await page.evaluate(() =>
        document.getElementById('axlMob').value === '9830001001' && !document.getElementById('axlSendBtn').classList.contains('dim')));

      await page.fill('#axlMob', '98300');
      await page.click('#axlSendBtn');
      await page.waitForSelector('#axlMErr.show');
      check('5 digits -> "Please enter a valid 10-digit mobile number." + red field, no request sent', await page.evaluate(() =>
        document.getElementById('axlMErrT').textContent === 'Please enter a valid 10-digit mobile number.' && document.getElementById('axlMf').classList.contains('bad')) && calls.request.length === 0);
      check('the error box is an ARIA live alert', await page.evaluate(() => document.getElementById('axlMErr').getAttribute('role') === 'alert'));
      await context.close();
    }

    {
      let release;
      const gate = new Promise((r) => { release = r; });
      const { page, context, calls } = await openPage({ request: async (route) => { await gate; return route.fulfill(json(404, { ok: false, code: 'not_registered', error: 'This mobile number is not registered in our HR records. Please contact HR.' })); } });
      await waitForSignInSettled(page);
      await page.fill('#axlMob', '9830009999');
      await page.click('#axlSendBtn');
      await page.waitForSelector('#axlSendBtn .spin');
      check('while sending: button shows ONLY a spinner (no visible text) with a visually-hidden "Sending OTP" label, and is disabled', await page.evaluate(() => {
        const b = document.getElementById('axlSendBtn');
        const sr = b.querySelector('.sr');
        const clone = b.cloneNode(true);
        clone.querySelectorAll('.sr').forEach((n) => n.remove());
        const visibleText = clone.textContent.trim();
        return b.disabled && sr && sr.textContent === 'Sending OTP' && visibleText === '';
      }));
      await page.click('#axlSendBtn', { force: true });
      await page.evaluate(() => document.getElementById('axlSendBtn').click());
      release();
      await page.waitForSelector('#axlMErr.show');
      check('double-tap while busy -> still only ONE request', calls.request.length === 1);
      check('unregistered -> exact error under the input, still on Screen 1, button back to "Send OTP"', await page.evaluate(() =>
        document.getElementById('axlMErrT').textContent === 'This mobile number is not registered in our HR records. Please contact HR.' &&
        document.getElementById('axlSendLbl').textContent === 'Send OTP') && (await visibleStep(page)) === 'axlS1');
      check('request carries the deviceId (for the per-device rate limit)', typeof calls.request[0].deviceId === 'string' && calls.request[0].deviceId.length > 5);
      await context.close();
    }

    console.log('--- Screen 2 ---');
    {
      const { page, context, calls } = await openPage({
        clock: true,
        verify: (route, n) => route.fulfill(n === 1 ? json(400, { ok: false, code: 'wrong_otp', error: 'Incorrect OTP. 4 attempts left.', attemptsLeft: 4 }) : json(200, { ok: true }))
      });
      await waitForSignInSettled(page);
      await page.fill('#axlMob', '9830001001');
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      check('server OK -> Screen 2 with the masked number, header shrunk', await page.evaluate(() =>
        document.getElementById('axlMasked').textContent === '+91 98XXX XX001' && document.getElementById('axlTop').classList.contains('small')) && (await visibleStep(page)) === 'axlS2');
      check('6 OTP boxes, aria-labelled "Digit 1..6", first one autocomplete="one-time-code", numeric keypad', await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('#axlOtp input'));
        return b.length === 6 && b.every((x, i) => x.getAttribute('aria-label') === 'Digit ' + (i + 1) && x.inputMode === 'numeric') && b[0].autocomplete === 'one-time-code';
      }));
      check('"Resend in 30s" is disabled at first', await page.evaluate(() => document.getElementById('axlResendBtn').disabled && document.getElementById('axlResendBtn').textContent === 'Resend in 30s'));

      await page.locator('#axlOtp input').nth(0).click();
      await page.keyboard.type('11111');
      check('typing auto-advances box to box (5 filled, focus on box 6)', await page.evaluate(() =>
        Array.from(document.querySelectorAll('#axlOtp input')).filter((x) => x.value).length === 5 && document.activeElement === document.querySelectorAll('#axlOtp input')[5]));
      await page.keyboard.press('Backspace');
      check('Backspace on an empty box clears the previous one and moves back', await page.evaluate(() =>
        Array.from(document.querySelectorAll('#axlOtp input')).filter((x) => x.value).length === 4 && document.activeElement === document.querySelectorAll('#axlOtp input')[4]));
      await page.keyboard.type('19');
      await page.waitForSelector('#axlOErr.show');
      check('6th digit AUTO-submits (no Verify tap) with the full code', calls.verify.length === 1 && calls.verify[0].code === '111119' && calls.verify[0].phone === '9830001001');
      check('wrong OTP -> exact "Incorrect OTP. 4 attempts left.", boxes cleared + red', await page.evaluate(() =>
        document.getElementById('axlOErrT').textContent === 'Incorrect OTP. 4 attempts left.' &&
        Array.from(document.querySelectorAll('#axlOtp input')).every((x) => !x.value) && document.getElementById('axlOtp').classList.contains('bad')));

      await page.clock.runFor(31000);
      check('after 30s the link becomes "Resend OTP" and is enabled', await page.evaluate(() => !document.getElementById('axlResendBtn').disabled && document.getElementById('axlResendBtn').textContent === 'Resend OTP'));

      // Paste the whole code into box 1 -> fills all 6 -> auto-submits -> Home.
      await page.evaluate(() => {
        const first = document.querySelector('#axlOtp input');
        const dt = new DataTransfer(); dt.setData('text', '12 34 56');
        first.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await waitForHomeReady(page);
      check('pasting "12 34 56" fills all 6 boxes and auto-submits "123456"', calls.verify.length === 2 && calls.verify[1].code === '123456');
      check('verify OK -> Home loads in-page (same-origin iframe), the top-level URL never leaves /attendx (SPA, no full reload)', new URL(page.url()).pathname.endsWith('/attendx'));
      check('verify OK -> the real Home content actually rendered inside that iframe', await homeFrameHasRealHome(page));
      await context.close();
    }

    {
      let release;
      const gate = new Promise((r) => { release = r; });
      const { page, context } = await openPage({ verify: async (route) => { await gate; return route.fulfill(json(400, { ok: false, code: 'too_many_wrong', error: 'Too many wrong attempts. Please request a new OTP.', attemptsLeft: 0 })); } });
      await waitForSignInSettled(page);
      await page.fill('#axlMob', '9830001001');
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      await page.locator('#axlOtp input').nth(0).click();
      await page.keyboard.type('000000');
      await page.waitForSelector('#axlVerBtn .spin');
      check('while verifying: Verify shows ONLY a spinner with a visually-hidden "Verifying" label (no text, no tick)', await page.evaluate(() => {
        const b = document.getElementById('axlVerBtn');
        const clone = b.cloneNode(true);
        clone.querySelectorAll('.sr').forEach((n) => n.remove());
        return b.disabled && b.querySelector('.sr').textContent === 'Verifying' && clone.textContent.trim() === '' && Boolean(b.querySelector('.spin'));
      }));
      release();
      await page.waitForSelector('#axlOErr.show');
      check('5th wrong -> "Too many wrong attempts. Please request a new OTP." and the boxes are locked', await page.evaluate(() =>
        document.getElementById('axlOErrT').textContent === 'Too many wrong attempts. Please request a new OTP.' &&
        Array.from(document.querySelectorAll('#axlOtp input')).every((x) => x.disabled)));
      await page.click('#axlBackBtn');
      await page.waitForFunction(() => !document.getElementById('axlS1').classList.contains('out-left'));
      check('"Change number" -> back to Screen 1, header full size again', await page.evaluate(() => !document.getElementById('axlTop').classList.contains('small')) && (await visibleStep(page)) === 'axlS1');
      await context.close();
    }

    console.log('--- Session on open ---');
    {
      const { page, context } = await openPage({ me: json(401, { error: 'x', reason: 'mobile-changed', message: 'Your registered mobile number has changed. Please sign in again.' }) });
      await page.waitForSelector('#axlMErr.show');
      check('signed out because the mobile changed -> the exact reason is shown on the sign-in screen', await page.evaluate(() => document.getElementById('axlMErrT').textContent === 'Your registered mobile number has changed. Please sign in again.'));
      await context.close();
    }
    {
      const { page, context } = await openPage({ me: json(401, { error: 'x', reason: 'device-reset', message: 'This device has been signed out by HR. Please sign in again.' }) });
      await page.waitForSelector('#axlMErr.show');
      check('HR device reset -> "This device has been signed out by HR. Please sign in again."', await page.evaluate(() => document.getElementById('axlMErrT').textContent === 'This device has been signed out by HR. Please sign in again.'));
      await context.close();
    }
    {
      const { page, context } = await openPage({ me: json(200, { ok: true, empCode: 'E1' }) });
      await waitForHomeReady(page);
      check('already signed in -> straight to Home, no OTP, no full reload (stays on /attendx)', new URL(page.url()).pathname.endsWith('/attendx'));
      check('already signed in -> the real Home content actually rendered inside the iframe', await homeFrameHasRealHome(page));
      await context.close();
    }

    console.log('--- HR one-time code + reduced motion ---');
    {
      const { page, context, calls } = await openPage({ reducedMotion: true });
      await waitForSignInSettled(page);
      check('prefers-reduced-motion -> orbs/logo animations are off', await page.evaluate(() =>
        getComputedStyle(document.querySelector('#axLoginView .o1')).animationName === 'none' && getComputedStyle(document.querySelector('#axLoginView .logo')).animationName === 'none'));
      await page.click('#axlOneTimeLink');
      await page.waitForFunction(() => !document.getElementById('axlS3').classList.contains('out-right'));
      await page.fill('#axlCode', 'ab12cd34');
      await page.click('#axlCodeBtn');
      await waitForHomeReady(page);
      check('HR one-time code (existing fallback) still signs in and lands on Home', calls.code.length === 1 && calls.code[0].code === 'ab12cd34');
      check('HR one-time code -> the real Home content rendered inside the iframe, no full reload', await homeFrameHasRealHome(page));
      await context.close();
    }

    console.log('--- Under the production base path (/p/<slug>/) ---');
    {
      const { page, context } = await openPage({ prefix: '/p/wi' });
      await waitForSignInSettled(page);
      check('under /p/wi/: logo + self-hosted Inter still load (CSS font URL is relative)', await page.evaluate(async () => {
        await document.fonts.ready;
        const img = document.querySelector('#axLoginView .logo img');
        return img.naturalWidth === 520 && document.fonts.check('700 16px Inter') && Array.from(document.fonts).some((f) => f.family.replace(/"/g, '') === 'Inter' && f.status === 'loaded');
      }));
      await page.fill('#axlMob', '9830001001');
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      await page.locator('#axlOtp input').nth(0).click();
      await page.keyboard.type('123456');
      await waitForHomeReady(page);
      check('under /p/wi/: the top-level page never navigates (stays on /p/wi/attendx), Home loads in-page', new URL(page.url()).pathname === '/p/wi/attendx');
      check('under /p/wi/: Home\'s iframe itself uses the PREFIXED Home URL (not the host root)', await page.evaluate(() => { const f = document.querySelector('#axlHome iframe'); return f ? new URL(f.src).pathname : null; }) === '/p/wi/api/attendx/app');
      await context.close();
    }

    console.log('--- Live-incident fix (2026-12): never clipped, always scrollable, any viewport/font size ---');
    // Simulates a real phone's OS/accessibility "larger text" setting, which
    // inflates EVERY element's rendered font-size regardless of whether the
    // CSS used px/em/rem (this stylesheet uses raw px throughout) - the
    // worst case for this bug, since only text grows while every box's own
    // padding/width stays exactly as authored.
    async function inflateFontsBy30Percent(page) {
      await page.evaluate(() => {
        document.querySelectorAll('#axLoginView, #axLoginView *').forEach((el) => {
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs) el.style.fontSize = (fs * 1.3) + 'px';
        });
      });
    }
    // The bottom-most element of whichever step is active must be fully
    // revealable by scrolling (top>=0 and bottom<=viewport height once
    // scrolled as far as the page allows) - true regardless of whether
    // scrolling was actually needed.
    async function lastVisibleChildFullyReachable(page, stepId) {
      // FLAKE FIX (2026-12): this measures getBoundingClientRect() after
      // scrolling, so it must never run while a step slide-in / the card's
      // entrance animation is still in flight - a transform mid-animation
      // shifts the box by up to tens of px and, under CPU load (the full
      // parallel gate), the animation was still running when the OTP-step
      // check fired (reproduced 3/6 under 12 concurrent runs; layout was
      // always fine once settled). Wait for every finite animation/
      // transition to be finished - a real state, not a fixed sleep.
      await page.waitForFunction(() => document.getAnimations().every((a) => {
        const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
        if (!t || !isFinite(t.endTime)) return true; // infinite loops never "finish"
        return a.playState === 'finished' || a.playState === 'idle';
      }), null, { timeout: 15000 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      return page.evaluate((id) => {
        const step = document.getElementById(id);
        const last = step.children[step.children.length - 1];
        const r = last.getBoundingClientRect();
        return r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5 && r.height > 0;
      }, stepId);
    }
    // The brand block (logo + h1 + p) must be fully CONTAINED within .top's
    // own box - before the fix, .top had a fixed height and .brand was
    // position:absolute, so bigger brand text (or a short viewport) spilled
    // past .top's own overflow:hidden and was clipped (the "only REALTY
    // visible" symptom). Now .top uses min-height and .brand is in normal
    // flow, so .top always grows to contain it.
    const brandFullyInsideTop = (page) => page.evaluate(() => {
      const top = document.querySelector('#axLoginView .top').getBoundingClientRect();
      const brand = document.querySelector('#axLoginView .brand').getBoundingClientRect();
      return brand.top >= top.top - 0.5 && brand.bottom <= top.bottom + 0.5;
    });

    const VIEWPORTS = [{ width: 360, height: 640 }, { width: 390, height: 844 }, { width: 412, height: 915 }];
    for (const viewport of VIEWPORTS) {
      const tag = viewport.width + 'x' + viewport.height;
      const { page, context } = await openPage({ viewport });
      await waitForSignInSettled(page);
      await inflateFontsBy30Percent(page);
      check(tag + ' @130% text: Screen 1 footer + "one-time code" link are fully reachable (never clipped), page can scroll to them', await lastVisibleChildFullyReachable(page, 'axlS1'));
      check(tag + ' @130% text: brand (logo/title) is fully contained within the top banner, not clipped', await brandFullyInsideTop(page));

      await page.fill('#axlMob', '9830001001');
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      await inflateFontsBy30Percent(page); // re-apply - Screen 2 rendered fresh content
      check(tag + ' @130% text: Screen 2 (OTP) "Change number" / "Resend" row is fully reachable (never clipped)', await lastVisibleChildFullyReachable(page, 'axlS2'));

      check(tag + ' @130% text: the page can actually scroll when content needs it (no ancestor still clips with overflow:hidden)', await page.evaluate(() => document.documentElement.scrollHeight >= document.querySelector('#axLoginView .phone').getBoundingClientRect().height - 1));
      await context.close();
    }
    // Landscape on a short phone - the other classic "not enough vertical
    // space" case named in the live incident, at normal (non-inflated) text.
    {
      const { page, context } = await openPage({ viewport: { width: 760, height: 360 } });
      await waitForSignInSettled(page);
      check('760x360 landscape @normal text: Screen 1 footer + link still fully reachable', await lastVisibleChildFullyReachable(page, 'axlS1'));
      check('760x360 landscape @normal text: brand still fully contained in the top banner', await brandFullyInsideTop(page));
      await context.close();
    }

    // ESS FIX ROUND 3 (2026-12, items 2+3) - in-gate regression locks for the
    // two live bugs (the heavier frame-strip proof is
    // check-attendx-ess-fix-round-3-frames.js, run by hand).
    console.log('--- ESS round 3: card never waits on an event; bottom always reachable ---');
    for (const vp of [{ width: 412, height: 915 }, { width: 360, height: 800 }, { width: 360, height: 640 }]) {
      const tag = vp.width + 'x' + vp.height;
      const { page, context } = await openPage({ viewport: vp, meDelayMs: 3500 });
      await page.waitForTimeout(1200); // well past the old 1.5s-ceiling race window's start, /me STILL pending (3.5s)
      const early = await page.evaluate(() => { const c = document.querySelector('#axLoginView .card'); const r = c.getBoundingClientRect(); return { top: r.top, h: r.height, op: parseFloat(getComputedStyle(c).opacity), splash: !!document.getElementById('axSplash') }; });
      check(tag + ' round 3: with /me still pending the sign-in card is already visible (opacity 1, on screen) - never gated on an event', early.op >= 0.99 && early.h > 100 && early.top < vp.height);
      check(tag + ' round 3: no app-drawn splash element', !early.splash);
      await page.waitForTimeout(3000); // /me answers (401) and everything settles
      const late = await page.evaluate(() => { const c = document.querySelector('#axLoginView .card'); const doc = document.scrollingElement; window.scrollTo(0, doc.scrollHeight); const r = c.getBoundingClientRect(); return { op: parseFloat(getComputedStyle(c).opacity), gap: window.innerHeight - r.bottom, scrollable: doc.scrollHeight > doc.clientHeight, y: window.scrollY }; });
      check(tag + ' round 3: after /me answers the card is still fully visible', late.op >= 0.99);
      check(tag + ' round 3: scrolled to the end, >=24px clear below the card (room for the gesture bar)', late.gap >= 24);
      if (late.scrollable) check(tag + ' round 3: content taller than the screen -> the page really scrolls', late.y > 0);
      await context.close();
    }

    check('no JavaScript errors on any page', pageErrors.length === 0);
    if (pageErrors.length) console.log('   page errors:', pageErrors);
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().finally(() => process.exit(fail ? 1 : 0));
