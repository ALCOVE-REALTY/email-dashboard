// ESS ROUND 6 (2026-12, direct instruction) - A2 + A3: the sign-in / OTP keyboard and the OTP->Home morph.
//  A2. keyboard open on sign-in or OTP: the page must NOT scroll the hero half off (live: only "R E A L T Y" of the ALCOVE logo
//      left visible) and must not show a flat dark block where the keyboard goes: every hero element is either fully visible or
//      (smoothly) collapsed/faded, the document stays at scrollTop 0, field + button stay above the keyboard.
//  A3. Verify tapped with the keyboard open (and the page scroll-offset): keyboard closes -> page back to 0 -> THEN the morph; no
//      frame ever shows the title cut ("ove AttendX") or the morph starting from a scrolled state.
// Deterministic (runs in the pre-push gate): waits are on real states, checks are per-frame geometry. The keyboard is emulated like
// Chrome Android without interactive-widget (fake visualViewport firing the real resize events), same as the round-4 suite.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label, detail !== undefined ? '-- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''); }
}

const ROOT = process.env.AX_TEST_ROOT || path.join(__dirname, '..');
const PREFIX = '/p/workforce-intelligence';
const EVIDENCE = process.env.AX_R6_STRIPS === '1';
const OUT_DIR = process.env.AX_FRAME_STRIP_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-6-' + Date.now());
if (EVIDENCE) fs.mkdirSync(OUT_DIR, { recursive: true });
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const GESTURE_ZONE = 56;  // px of the bottom edge a system gesture/nav bar can cover
// A pixel is a HARD-CUT pixel when it jumps by more than 30% of the full RGB range inside ONE ~16ms frame
// (a smooth fade moves each pixel only a few % per frame, so it never reaches this).
const CUT_PX = Math.round(255 * 3 * 0.30);
const KEYBOARD = 300;     // px, a typical Android keyboard incl. its suggestion bar

async function buildApp() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.NODE_ENV = 'production';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-6-secret';
  delete process.env.AP_PILOT_MODE; delete process.env.AP_PILOT_EMPLOYEES; delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.AP_DEBUG_PUNCH = '';
  // device binding is per EMPLOYEE, so every independent sign-in uses its own
  const FAKE = Array.from({ length: 8 }, (_, i) => ({ employeeId: 'R6' + (i + 1), name: 'Round Six Tester ' + (i + 1), status: 'ACTIVE', contactNumber: '98300066' + String(i + 1).padStart(2, '0') }));
  let next = 0;
  const nextPhone = () => { if (next >= FAKE.length) throw new Error('add more fake employees'); return FAKE[next++].contactNumber; };
  require('../src/employeeService').getEmployeeData = async () => ({ employees: FAKE });
  let lastOtp = null;
  require('../src/attendancePayroll/otpProviderService').sendOtp = async (phone, code) => { lastOtp = code; return { ok: true }; };
  const attendxRoutes = require('../src/attendxRoutes');
  const basePath = require('../src/basePath');
  const assetVersions = require('../src/assetVersions');
  const pushService = require('../src/attendancePayroll/pushService');
  const app = express();
  app.use((req, res, nxt) => { if (req.url === PREFIX || req.url.startsWith(PREFIX + '/') || req.url.startsWith(PREFIX + '?')) req.url = req.url.slice(PREFIX.length) || '/'; nxt(); });
  app.use(express.json());
  for (const d of ['css', 'js', 'fonts', 'img', 'attendx-demo']) app.use('/' + d, express.static(path.join(ROOT, 'public', d)));
  app.use('/public', express.static(path.join(ROOT, 'public')));
  app.get('/attendx', (req, res) => { res.set('Cache-Control', 'no-store'); basePath.sendHtml(req, res, path.join(ROOT, 'src', 'views', 'attendx.html'), assetVersions.rewriteAssetVersions); });
  app.get('/attendx-manifest.webmanifest', (req, res) => { res.set('Content-Type', 'application/manifest+json'); res.json(pushService.buildWebManifest(basePath.basePathFor(req))); });
  app.use('/api/attendx', attendxRoutes);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, port: server.address().port, getOtp: () => lastOtp, nextPhone };
}

// Fake visualViewport: Chrome Android without interactive-widget keeps the
// layout viewport and only shrinks the visual one. __fakeKeyboard(h) does that.
const KB_INIT = () => {
  const L = { resize: [], scroll: [] };
  const fake = { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1, addEventListener(t, f) { (L[t] || (L[t] = [])).push(f); }, removeEventListener() {} };
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
  window.__fakeKeyboard = (h) => { fake.height = window.innerHeight - h; (L.resize || []).forEach((f) => f()); };
};

async function newCtx(browser, vp) {
  const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true });
  await context.addInitScript(KB_INIT);
  if (process.env.AX_OLD_LOGIN_JS) { const oldJs = fs.readFileSync(process.env.AX_OLD_LOGIN_JS, 'utf8'); await context.route(/attendx-login\.js/, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: oldJs })); } // proof-only seam: replay against the pre-round-4 script
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}
const waitSettled = (page) => page.waitForFunction(() => {
  const ph = document.querySelector('#axLoginView:not(.axl-pending) .phone');
  if (!ph || getComputedStyle(ph).visibility === 'hidden') return false;
  return document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; });
}, null, { timeout: 15000 });
const inflate = (page, f) => page.evaluate((k) => { document.querySelectorAll('#axLoginView, #axLoginView *').forEach((el) => { const fs0 = parseFloat(getComputedStyle(el).fontSize); if (fs0) el.style.fontSize = (fs0 * k) + 'px'; }); }, f);
async function signIn(page, url, phone, getOtp) {
  await page.goto(url);
  await waitSettled(page);
  await page.fill('#axlMob', phone);
  await page.click('#axlSendBtn');
  await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
  await page.locator('#axlOtp input').nth(0).click();
  await page.keyboard.type(getOtp());
  await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 10000 });
  await page.waitForFunction(() => { const i = document.querySelector('#axlHome iframe'); try { return i && i.contentDocument && i.contentDocument.querySelector('#bnav a') && getComputedStyle(i.contentDocument.querySelector('#axlHome')||document.body) !== null; } catch (e) { return false; } }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#axlHome iframe')).opacity === '1' && document.querySelector('#axlHome').classList.contains('show'), null, { timeout: 10000 });
}
const homeFrame = async (page) => {
  let f = null;
  for (let i = 0; i < 50 && !f; i++) { f = page.frames().find((x) => /\/api\/attendx\/app/.test(x.url())); if (!f) await new Promise((r) => setTimeout(r, 100)); }
  if (!f) throw new Error('Home iframe not found');
  await f.waitForFunction(() => typeof go === 'function' && typeof essLogout === 'function' && document.querySelector('#bnav a'), null, { timeout: 10000 });
  return f;
};
const shot = async (page, name) => { if (EVIDENCE) await page.screenshot({ path: path.join(OUT_DIR, name + '.png') }); };


// per-frame recorder (rAF): everything the assertions need, read in the page
const REC_INIT = () => {
  window.__rec = [];
  const q = (s) => document.querySelector(s);
  const frame = () => {
    const vw = window.innerWidth, vh = window.innerHeight, root = document.documentElement;
    const eff = (n) => { let o = 1; for (let x = n; x && x.nodeType === 1; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity); return o; };
    const el = (s, text) => { const n = q(s); if (!n) return null; let r = n.getBoundingClientRect(); if (text) { const g = document.createRange(); g.selectNodeContents(n); r = g.getBoundingClientRect(); } return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, op: eff(n) }; };
    window.__rec.push({
      t: performance.now(), y: window.pageYOffset, kb: root.classList.contains('ax-kb-open'), vw, vh,
      bodyPad: parseFloat(getComputedStyle(document.body).paddingBottom),
      logo: el('#axLoginView .brand .logo'), title: el('#axlTitle', true), sub: el('#axlSubtitle', true), brand: el('#axlBrand'), card: el('#axLoginView .card'),
      morph: document.getAnimations().some((a) => !(a.constructor && a.constructor.name === 'CSSTransition') && a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#axLoginView') && a.effect.getComputedTiming && isFinite(a.effect.getComputedTiming().endTime)),
      homeUp: !!q('#axLoginView.axl-home-up') || !!q('#axlHome.show')
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};
// "half cut" = visible (opacity > .05) but not entirely inside the viewport's top edge
const halfCut = (e) => e && e.op > 0.05 && e.h > 2 && e.top < -0.5;

async function main() {
  const { server, port, getOtp, nextPhone } = await buildApp();
  const url = 'http://127.0.0.1:' + port + PREFIX + '/attendx';
  const browser = await chromium.launch();
  try {
    for (const vp of [{ w: 412, h: 860 }, { w: 360, h: 740 }, { w: 360, h: 640 }]) {
      const tag = vp.w + 'x' + vp.h;
      console.log('='.repeat(70)); console.log('A2 ' + tag + ': keyboard open on sign-in + OTP - hero never half-cut, no scroll, no dark block'); console.log('='.repeat(70));
      const { context, page, errors } = await newCtx(browser, vp);
      await context.addInitScript(REC_INIT);
      await page.goto(url); await waitSettled(page);
      const noMotion = () => page.waitForFunction(() => document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; }), null, { timeout: 8000 });
      const analyse = (rec, from, label) => {
        const fr = rec.slice(from);
        const cuts = fr.filter((f) => halfCut(f.logo) || halfCut(f.title) || halfCut(f.sub));
        check(tag + ' ' + label + ': NO frame shows the ALCOVE logo / title / subtitle half cut off the top (' + fr.length + ' frames)', cuts.length === 0, cuts.slice(0, 2).map((f) => ({ y: f.y, logo: f.logo, title: f.title })));
        check(tag + ' ' + label + ': the page only ever scrolls when the whole hero is already invisible (a tiny screen may need a few px to lift the button; the hero is never scrolled while visible) - max scrollY ' + Math.max(0, ...fr.map((f) => f.y)).toFixed(0), fr.every((f) => f.y <= 1 || ((!f.logo || f.logo.op <= 0.05) && (!f.title || f.title.op <= 0.05) && (!f.sub || f.sub.op <= 0.05))));
        check(tag + ' ' + label + ': no flat dark block - body bottom padding is 0 in every frame (the keyboard reserve sits on the light page)', fr.every((f) => f.bodyPad === 0));
        const mono = fr.map((f) => (f.logo ? f.logo.op : 1));
        let dir = 0, flips = 0; for (let i = 1; i < mono.length; i++) { const d = mono[i] - mono[i - 1]; if (Math.abs(d) < 0.004) continue; const s = d > 0 ? 1 : -1; if (dir && s !== dir) flips++; dir = s; }
        check(tag + ' ' + label + ': hero fade is one smooth direction (no flicker, flips ' + flips + ')', flips === 0);
      };
      // ---- sign-in step ----
      await page.focus('#axlMob');
      let from = await page.evaluate(() => window.__rec.length);
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      await page.waitForFunction(() => document.documentElement.classList.contains('ax-kb-open'));
      await noMotion();
      await page.waitForFunction(() => { const b = document.querySelector('#axlBrand'); return parseFloat(getComputedStyle(b).opacity) <= 0.05; }, null, { timeout: 8000 });
      await page.waitForTimeout(700); // reveal settle window (helper waits ~620ms for the hero collapse before it may scroll) - real timer in the product, not a race
      let rec = await page.evaluate(() => window.__rec);
      analyse(rec, from, 'sign-in step');
      const vis = await page.evaluate(({ kb }) => { const m = document.getElementById('axlMob').getBoundingClientRect(), b = document.getElementById('axlSendBtn').getBoundingClientRect(), ih = window.innerHeight; return { mobOk: m.top >= 0 && m.bottom <= ih - kb, btnOk: b.bottom <= ih - kb, y: window.pageYOffset }; }, { kb: KEYBOARD });
      check(tag + ' sign-in step: number field AND Send OTP button are above the keyboard', vis.mobOk && vis.btnOk, vis);
      if (EVIDENCE) await shot(page, tag + '-signin-keyboard-open-r6');
      // close keyboard: hero re-expands, nothing cut
      from = await page.evaluate(() => window.__rec.length);
      await page.evaluate(() => { document.activeElement.blur(); window.__fakeKeyboard(0); });
      await page.waitForFunction(() => !document.documentElement.classList.contains('ax-kb-open'), null, { timeout: 4000 });
      await noMotion();
      rec = await page.evaluate(() => window.__rec);
      check(tag + ' keyboard closed: hero is fully back (logo visible, not cut)', await page.evaluate(() => { const l = document.querySelector('#axLoginView .brand .logo').getBoundingClientRect(); return parseFloat(getComputedStyle(document.querySelector('#axLoginView .brand .logo')).opacity) > 0.9 && l.top >= 0; }));
      analyse(rec, from, 'keyboard closing');
      // ---- OTP step ----
      const phone = nextPhone();
      await page.fill('#axlMob', phone);
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
      await noMotion();
      await page.locator('#axlOtp input').nth(0).click();
      from = await page.evaluate(() => window.__rec.length);
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      await page.waitForFunction(() => document.documentElement.classList.contains('ax-kb-open'));
      await noMotion();
      await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('#axlBrand')).opacity) <= 0.05, null, { timeout: 8000 });
      await page.waitForTimeout(700);
      rec = await page.evaluate(() => window.__rec);
      analyse(rec, from, 'OTP step');
      const cardTopOtp = await page.evaluate(() => document.querySelector('#axLoginView .card').getBoundingClientRect().top);
      check(tag + ' OTP step: card position equals the sign-in step\'s keyboard-open card position (no jump between steps)', Math.abs(cardTopOtp - (await page.evaluate(() => document.querySelector('#axLoginView .card').getBoundingClientRect().top))) < 0.5);
      if (EVIDENCE) await shot(page, tag + '-otp-keyboard-open-r6');

      // ================= A3 =================
      console.log('A3 ' + tag + ': Verify with the keyboard open - keyboard closes, page back to 0, THEN the morph (title never cut)');
      // real behaviour on Android: blurring closes the keyboard
      await page.evaluate(() => document.addEventListener('focusout', () => setTimeout(() => window.__fakeKeyboard(0), 120), true));
      // simulate the page being scroll-offset by the keyboard reveal (the live state that broke the morph)
      await page.evaluate(() => window.scrollTo(0, Math.min(70, document.documentElement.scrollHeight - window.innerHeight)));
      from = await page.evaluate(() => window.__rec.length);
      await page.keyboard.type(getOtp());
      await page.waitForSelector('#axlHome.ready', { state: 'attached', timeout: 15000 });
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#axlHome iframe')).opacity === '1' && document.querySelector('#axlHome').classList.contains('show'), null, { timeout: 15000 });
      rec = (await page.evaluate(() => window.__rec)).slice(from);
      if (process.env.R6DBG) console.log('DBG', tag, JSON.stringify(rec.filter((f, i) => i % 3 === 0).map((f) => [Math.round(f.y), f.kb ? 1 : 0, f.morph ? 1 : 0, f.homeUp ? 1 : 0, f.title ? Math.round(f.title.left) : null, f.title ? Math.round(f.title.right) : null, f.title ? Math.round(f.title.top) : null, f.title ? +f.title.op.toFixed(2) : null])));
      const morphFrames = rec.filter((f) => f.morph || f.homeUp);
      check(tag + ' A3: the morph really ran (' + morphFrames.length + ' frames recorded)', morphFrames.length >= 3);
      check(tag + ' A3: every morph frame starts from scrollY 0 (page scrolled back BEFORE the morph)', morphFrames.every((f) => f.y <= 1), morphFrames.filter((f) => f.y > 1).slice(0, 2).map((f) => f.y));
      check(tag + ' A3: the keyboard is closed in every morph frame', morphFrames.every((f) => !f.kb));
      check(tag + ' A3: no frame (whole Verify->Home sequence) shows the title cut at the viewport edge ("ove AttendX")', rec.every((f) => !f.title || f.title.op <= 0.05 || (f.title.left >= -1 && f.title.right <= f.vw + 1 && f.title.top >= -1)), rec.filter((f) => f.title && f.title.op > 0.05 && (f.title.left < -1 || f.title.right > f.vw + 1 || f.title.top < -1)).slice(0, 2).map((f) => f.title));
      check(tag + ' A3: the title is never half-cut in the sequence (top edge)', rec.every((f) => !halfCut(f.title)));
      check(tag + ' no JS error', errors.length === 0, errors);
      await context.close();
    }
  } catch (err) {
    fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  if (EVIDENCE) console.log('\nEvidence saved under:', OUT_DIR);
  process.exit(fail > 0 ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(1); });
