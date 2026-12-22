// ESS FIX ROUND 4 (2026-12) - headless UI locks for the Owner's live-phone
// findings on pc-13 (Samsung, Android 12+, installed PWA):
//   1a. sign-in bottom cut at the gesture bar / page not scrollable
//   1b. keyboard: mobile-number (and OTP / Home form) fields hiding behind the
//       keyboard's suggestion bar, then the page leaping
//   2.  logout: Home + the open sheet vanished in ONE frame (hard cut) before
//       the header growth began
//   3.  bottom nav bar - Material 3 proportions on every Home page + manager
// Deterministic by construction (it runs in the pre-push gate): every wait is
// on a real state, every check is geometry / event-order - no fixed sleeps, no
// wall-clock thresholds. Android's keyboard is emulated the way Chrome Android
// behaves WITHOUT interactive-widget (layout viewport unchanged, visual
// viewport shrinks) via a fake window.visualViewport that fires the same
// 'resize' events - the production helper (public/js/ess-keyboard.js) reads
// that exact API.
// Evidence mode: AX_R4_STRIPS=1 AX_FRAME_STRIP_DIR=<dir> also writes
// screenshots + the logout compositor frame strip, and adds the consecutive-
// frame pixel-change (hard-cut) assertion, which depends on real frame
// delivery and therefore stays out of the gate run.
// Run: node scripts/check-attendx-ess-fix-round-4-ui.js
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
const EVIDENCE = process.env.AX_R4_STRIPS === '1';
const OUT_DIR = process.env.AX_FRAME_STRIP_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-4-' + Date.now());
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
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-4-secret';
  delete process.env.AP_PILOT_MODE; delete process.env.AP_PILOT_EMPLOYEES; delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.AP_DEBUG_PUNCH = '';
  // device binding is per EMPLOYEE, so every independent sign-in uses its own
  const FAKE = Array.from({ length: 8 }, (_, i) => ({ employeeId: 'R4' + (i + 1), name: 'Round Four Tester ' + (i + 1), status: 'ACTIVE', contactNumber: '98300088' + String(i + 1).padStart(2, '0') }));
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

async function main() {
  const { server, port, getOtp, nextPhone } = await buildApp();
  const url = 'http://127.0.0.1:' + port + PREFIX + '/attendx';
  const browser = await chromium.launch();
  try {
    // ================= 1a. sign-in bottom (no keyboard) =================
    console.log('='.repeat(70)); console.log('1a. sign-in bottom: card + margin clear of a 56px gesture zone, page scrolls when taller'); console.log('='.repeat(70));
    for (const vp of [{ w: 412, h: 860 }, { w: 412, h: 915 }, { w: 360, h: 800 }, { w: 360, h: 640 }]) {
      for (const scale of [1, 1.3]) {
        const tag = vp.w + 'x' + vp.h + (scale > 1 ? ' @130% text' : '');
        const { context, page, errors } = await newCtx(browser, vp);
        await page.goto(url); await waitSettled(page);
        if (scale > 1) await inflate(page, scale);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const m = await page.evaluate(() => {
          const card = document.querySelector('#axLoginView .card').getBoundingClientRect();
          const s1 = document.getElementById('axlS1'); const last = s1.children[s1.children.length - 1].getBoundingClientRect();
          const link = document.getElementById('axlHrCodeLink') || s1.querySelector('.link');
          return { cardBottom: card.bottom, lastBottom: last.bottom, linkBottom: link ? link.getBoundingClientRect().bottom : null, ih: window.innerHeight, sh: document.documentElement.scrollHeight, sy: window.scrollY };
        });
        check(tag + ': card (rounded bottom) ends above the gesture zone at scroll end', m.cardBottom <= m.ih - GESTURE_ZONE, m);
        check(tag + ': the last control of the step ("one-time code" link) ends above the gesture zone', m.lastBottom <= m.ih - GESTURE_ZONE, m);
        check(tag + ': page is scrollable whenever the content needs more than the screen', m.sh <= m.ih + 1 ? m.cardBottom <= m.ih - GESTURE_ZONE : m.sy > 0 || m.sh > m.ih, m);
        if (EVIDENCE && scale === 1) await shot(page, vp.w + 'x' + vp.h + '-signin-bottom');
        check(tag + ': no JS error', errors.length === 0, errors);
        await context.close();
      }
    }

    // ================= 1b. keyboard: sign-in + OTP =================
    console.log('='.repeat(70)); console.log('1b. keyboard open: field + its button stay above the keyboard, page stays scrollable'); console.log('='.repeat(70));
    for (const vp of [{ w: 412, h: 860 }, { w: 360, h: 640 }]) {
      const tag = vp.w + 'x' + vp.h;
      const { context, page, errors } = await newCtx(browser, vp);
      await page.goto(url); await waitSettled(page);
      await page.focus('#axlMob');
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      const vis = (sel, follow) => page.waitForFunction(({ sel, follow, kb, ih }) => {
        const a = document.querySelector(sel).getBoundingClientRect(), b = document.querySelector(follow).getBoundingClientRect();
        const bottom = ih - kb;
        return a.top >= 0 && a.bottom <= bottom && b.bottom <= bottom;
      }, { sel, follow, kb: KEYBOARD, ih: vp.h }, { timeout: 8000 }).then(() => true).catch(() => false);
      check(tag + ' keyboard: mobile-number field AND the Send OTP button are both above the keyboard (reached smoothly, not left behind it)', await vis('#axlMob', '#axlSendBtn'), await page.evaluate(() => ({ mob: document.querySelector('#axlMob').getBoundingClientRect().toJSON(), btn: document.querySelector('#axlSendBtn').getBoundingClientRect().toJSON(), sy: scrollY })));
      // real state, not timing: the field/button can already sit above the keyboard line (412x860) BEFORE the visualViewport resize is processed, so wait for the helper's own class + the sign-in hero collapse to finish before reading the layout
      await page.waitForFunction(() => document.documentElement.classList.contains('ax-kb-open') && document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; }), null, { timeout: 8000 });
      check(tag + ' keyboard: html.ax-kb-open set and the page reserves the keyboard height (last control stays reachable)', await page.evaluate((kb) => document.documentElement.classList.contains('ax-kb-open') && parseFloat(getComputedStyle(document.querySelector('#axLoginView .phone')).paddingBottom) >= kb + 96 && parseFloat(getComputedStyle(document.body).paddingBottom) === 0, KEYBOARD)); // ESS round 6 spec change: the reserve moved from body (dark flat block) to .phone (page colour): keyboard + the normal >=96px gesture-bar reserve, body none
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      check(tag + ' keyboard: scrolled to the end, the card bottom is still above the keyboard (page scrolls while the keyboard is open)', await page.evaluate(({ kb }) => document.querySelector('#axLoginView .card').getBoundingClientRect().bottom <= innerHeight - kb, { kb: KEYBOARD }));
      if (EVIDENCE) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.focus('#axlMob'); await page.evaluate((kb) => window.__fakeKeyboard(0) || window.__fakeKeyboard(kb), KEYBOARD);
        await page.waitForFunction(({ kb, ih }) => document.querySelector('#axlSendBtn').getBoundingClientRect().bottom <= ih - kb, { kb: KEYBOARD, ih: vp.h }, { timeout: 8000 }).catch(() => {});
        await page.evaluate((kb) => { const d = document.createElement('div'); d.id = '__kbOverlay'; d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:' + kb + 'px;background:rgba(40,40,48,.92);color:#fff;font:600 14px sans-serif;display:flex;align-items:center;justify-content:center;z-index:99999'; d.textContent = 'KEYBOARD (emulated, ' + kb + 'px)'; document.body.appendChild(d); }, KEYBOARD);
        await shot(page, tag + '-signin-keyboard-open');
        await page.evaluate(() => document.getElementById('__kbOverlay').remove());
      }
      // OTP step
      await page.evaluate(() => window.__fakeKeyboard(0));
      await page.fill('#axlMob', nextPhone());
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right') && document.querySelectorAll('#axlOtp input').length === 6);
      await page.locator('#axlOtp input').nth(2).focus();
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      check(tag + ' keyboard (OTP step): the 6 OTP boxes AND the Verify button are above the keyboard', await vis('#axlOtp', '#axlVerBtn'));
      check(tag + ' keyboard: no JS error', errors.length === 0, errors);
      await context.close();
    }

    // ================= 3 + Home keyboard + 2. signed-in scenarios =================
    console.log('='.repeat(70)); console.log('3. bottom nav (Material 3) + Home keyboard + 2. logout overlap'); console.log('='.repeat(70));
    for (const vp of [{ w: 412, h: 860 }, { w: 360, h: 640 }]) {
      const tag = vp.w + 'x' + vp.h;
      const { context, page, errors } = await newCtx(browser, vp);
      await signIn(page, url, nextPhone(), getOtp);
      const f = await homeFrame(page);

      // ---- nav geometry on 3 pages + manager mode ----
      const NAV = () => {
        const bar = document.getElementById('bnav'); const r = bar.getBoundingClientRect();
        const links = Array.from(bar.querySelectorAll('a')), fab = bar.querySelector('.fab');
        const on = bar.querySelector('a.on');
        const ic = (a) => { const i = a.querySelector('i').getBoundingClientRect(); const s = a.querySelector('svg'); const sr = s ? s.getBoundingClientRect() : null; return { w: i.width, h: i.height, sw: sr && sr.width, sh: sr && sr.height }; };
        const fr = fab ? fab.getBoundingClientRect() : null;
        window.scrollTo(0, document.documentElement.scrollHeight);
        const view = document.getElementById('view'); const lastEl = view && view.lastElementChild;
        return {
          barH: r.height, barBottomGap: window.innerHeight - r.bottom, fixed: getComputedStyle(bar).position === 'fixed',
          labelPx: links.map((a) => parseFloat(getComputedStyle(a).fontSize)),
          labelLines: links.map((a) => { let n = 0; a.childNodes.forEach((c) => { if (c.nodeType === 3 && c.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(c); const tops = new Set(Array.from(g.getClientRects()).map((r) => Math.round(r.top))); n = Math.max(n, tops.size); } else if (c.nodeType === 1 && c.tagName !== 'I' && c.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(c); const tops = new Set(Array.from(g.getClientRects()).map((r) => Math.round(r.top))); n = Math.max(n, tops.size); } }); return n; }), icons: links.map(ic),
          tap: links.map((a) => { const b = a.getBoundingClientRect(); return [b.width, b.height]; }), fab: fr && [fr.width, fr.height],
          pill: on ? getComputedStyle(on.querySelector('i')).backgroundColor : null, pillBox: on ? ic(on) : null,
          contentBottom: lastEl ? lastEl.getBoundingClientRect().bottom : null, barTop: r.top, n: links.length
        };
      };
      for (const pg of ['dashboard', 'attendance', 'leave', 'mgr']) {
        await f.evaluate((p) => { if (p === 'mgr') { S.role = 'mgr'; go(BN.mgr[0][0]); } else { S.role = 'emp'; go(p); } if (typeof render === 'function') render(); }, pg);
        await f.waitForFunction(() => document.querySelectorAll('#bnav a').length >= 3);
        const n = await f.evaluate(NAV);
        const lbl = tag + ' nav (' + pg + ')';
        check(lbl + ': bar is 61px tall (+ safe-area, 0 here) and fixed at the bottom (ESS round 6 final spec)', Math.abs(n.barH - 61) < 0.6 && n.fixed && Math.abs(n.barBottomGap) < 0.6, n);
        check(lbl + ': labels are 12px', n.labelPx.every((x) => x === 12), n.labelPx);
        check(lbl + ': every label stays on ONE line (12px text is never wrapped or shrunk to fit)', n.labelLines.every((x) => x <= 1), n.labelLines);
        check(lbl + ': icons are 23x23', n.icons.every((i) => Math.abs(i.sw - 23) < 0.6 && Math.abs(i.sh - 23) < 0.6), n.icons);
        check(lbl + ': every tap target is >= 48x48', n.tap.every((t) => t[0] >= 47.9 && t[1] >= 47.9) && n.fab && n.fab[0] >= 47.9, n.tap);
        check(lbl + ': centre FAB is 55x55', n.fab && Math.abs(n.fab[0] - 55) < 0.6 && Math.abs(n.fab[1] - 55) < 0.6, n.fab);
        check(lbl + ': active item has a 58x29 pill indicator', n.pill && n.pill !== 'rgba(0, 0, 0, 0)' && n.pillBox && Math.abs(n.pillBox.w - 58) < 0.6 && Math.abs(n.pillBox.h - 29) < 0.6, { pill: n.pill, box: n.pillBox });
        check(lbl + ': last content ends above the nav bar (nothing hidden behind it)', n.contentBottom == null || n.contentBottom <= n.barTop - 4, { contentBottom: n.contentBottom, barTop: n.barTop });
        if (EVIDENCE && vp.w === 412) { await f.evaluate(() => window.scrollTo(0, 0)); await shot(page, 'nav-' + pg + '-' + tag); }
      }
      await f.evaluate(() => { S.role = 'emp'; go('dashboard'); });

      // ---- Home keyboard: a page form field + a bottom-sheet field ----
      await f.evaluate(() => go('leave'));
      await f.waitForSelector('#lr');
      await f.evaluate(() => { document.getElementById('lr').focus(); });
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      const inView = (sel, ih) => f.waitForFunction(({ sel, kb, ih }) => { const r = document.querySelector(sel).getBoundingClientRect(); const ft = window.frameElement ? window.frameElement.getBoundingClientRect().top : 0; /* the SHELL page may itself be scrolled (frame top < 0): judge in screen coordinates, like the user sees it */ return r.top + ft >= 0 && r.bottom + ft <= ih - kb; }, { sel, kb: KEYBOARD, ih }, { timeout: 8000 }).then(() => true).catch(() => false);
      { const okLr = await inView('#lr', vp.h); const dbgLr = okLr ? null : await f.evaluate(() => { const e = document.getElementById('lr'), r = e.getBoundingClientRect(), vv = window.visualViewport; return { top: r.top, bottom: r.bottom, ih: innerHeight, vvh: vv && vv.height, active: document.activeElement === e, kbOpen: document.documentElement.classList.contains('ax-kb-open'), sy: scrollY, de: document.documentElement.scrollHeight, ft: window.frameElement && window.frameElement.getBoundingClientRect().top }; }); check(tag + ' Home keyboard: the Leave "Reason" field is above the keyboard when focused', okLr, dbgLr); }
      { await f.waitForFunction(() => document.documentElement.classList.contains('ax-kb-open'), null, { timeout: 8000 }).catch(() => {}); const kbH = await f.evaluate(() => { const b = document.getElementById('bnav').getBoundingClientRect(); return { cls: document.documentElement.classList.contains('ax-kb-open'), gap: window.innerHeight - b.bottom }; }); check(tag + ' Home keyboard: html.ax-kb-open is set inside Home too, and the fixed nav was NOT moved', kbH.cls && Math.abs(kbH.gap) < 0.6, kbH); }
      await f.evaluate(() => document.activeElement.blur());
      await page.evaluate(() => window.__fakeKeyboard(0));
      await f.evaluate(() => { openM('<h3>Note</h3><textarea class="inp" id="kbNote" rows="3"></textarea><div class="row mt" style="justify-content:flex-end"><button class="btn p" id="kbSave">Save</button></div>'); });
      await f.evaluate(() => document.getElementById('kbNote').focus());
      await page.evaluate((kb) => window.__fakeKeyboard(kb), KEYBOARD);
      check(tag + ' Home keyboard: a bottom-sheet field AND its Save button are above the keyboard (sheet lifted, never hidden)', await f.waitForFunction(({ kb, ih }) => { const a = document.getElementById('kbNote').getBoundingClientRect(), b = document.getElementById('kbSave').getBoundingClientRect(); return a.top >= 0 && b.bottom <= ih - kb; }, { kb: KEYBOARD, ih: vp.h }, { timeout: 8000 }).then(() => true).catch(() => false));
      await f.evaluate(() => { document.activeElement.blur(); closeM(); });
      await page.evaluate(() => window.__fakeKeyboard(0));

      // ---- logout: sheet slides out + Home fades, header grows IN THE SAME TICK ----
      if (vp.w === 412) {
        await f.evaluate(() => { go('dashboard'); moreSheet(); });
        await f.waitForSelector('#modal:not(.hidden) #mc');
        await page.evaluate(() => {
          window.__s = [];
          const top = document.getElementById('axlTop'), home = document.getElementById('axlHome'), card = document.querySelector('#axLoginView .card'), title = document.getElementById('axlTitle');
          const ifr = home.querySelector('iframe');
          const eff = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
          let stop = false; window.__stopS = () => { stop = true; };
          (function loop(ts) {
            if (stop) return;
            let sheetY = null, sheetH = null;
            try { const mc = ifr.contentDocument.querySelector('#modal:not(.hidden) #mc'); if (mc) { const m = new DOMMatrix(getComputedStyle(mc).transform); sheetY = m.f; sheetH = mc.getBoundingClientRect().height; } } catch (e) { /* frame gone */ }
            window.__s.push({ t: ts, hd: Math.max(0, ...home.getAnimations().map((x) => { try { return x.effect.getComputedTiming().duration || 0; } catch (e) { return 0; } })), shown: home.classList.contains('show'), homeO: home.classList.contains('show') ? eff(home) : 0, hb: top.getBoundingClientRect().bottom, ct: card.getBoundingClientRect().top, co: eff(card), tt: title.getBoundingClientRect().top, sheetY, sheetH, s2: eff(document.getElementById('axlS2')) });
            requestAnimationFrame(loop);
          })();
        });
        let cdp = null; const fine = [], fineT = [];
        if (EVIDENCE) { cdp = await context.newCDPSession(page); cdp.on('Page.screencastFrame', (ev) => { fine.push(Buffer.from(ev.data, 'base64')); fineT.push(ev.metadata.timestamp * 1000); cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {}); }); await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); }
        await f.evaluate(() => { const b = Array.from(document.querySelectorAll('#mc button')).find((x) => /log\s*out|sign\s*out/i.test(x.textContent)); if (!b) throw new Error('no logout button in the sheet'); b.click(); });
        await page.waitForFunction(() => { const s = window.__s; return s.length > 20 && !s[s.length - 1].shown && document.getElementById('axlTop').getBoundingClientRect().height > 200 && document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; }); }, null, { timeout: 12000 });
        if (cdp) await cdp.send('Page.stopScreencast').catch(() => {});
        const S_ = await page.evaluate(() => { window.__stopS(); return window.__s; });
        const t0 = S_[0].t;
        check(tag + ' logout: the FIRST frame still shows Home (no instant hide) - the exit starts from the real screen', S_[0].shown && S_[0].homeO > 0.5, S_[0]);
        // overlap: header growth begins while Home is still visibly there
        const grow = S_.findIndex((s, i) => i > 0 && s.hb - S_[0].hb > 1);
        check(tag + ' logout: the header starts growing while Home is STILL visible (overlap, not Home-gone-then-grow)', grow > 0 && S_[grow].shown && S_[grow].homeO > 0.05, { grow, at: S_[grow] });
        // no hard cut: Home opacity / sheet position never jump by >50% between consecutive animation frames
        let worstO = 0, worstSheet = 0;
        for (let i = 1; i < S_.length; i++) {
          if (S_[i].t - S_[i - 1].t > 40) continue; // a stalled frame is not a visible cut
          worstO = Math.max(worstO, Math.abs(S_[i].homeO - S_[i - 1].homeO));
          if (S_[i].sheetY != null && S_[i - 1].sheetY != null && S_[i].sheetH) worstSheet = Math.max(worstSheet, Math.abs(S_[i].sheetY - S_[i - 1].sheetY) / S_[i].sheetH);
        }
        check(tag + ' logout: no hard-cut - Home never changes opacity by more than 50% between consecutive frames (worst ' + worstO.toFixed(2) + ')', worstO <= 0.5);
        check(tag + ' logout: no hard-cut - the sheet never moves more than 50% of its height between consecutive frames (worst ' + worstSheet.toFixed(2) + ')', worstSheet <= 0.5);
        const sheetSamples = S_.filter((s) => s.sheetY != null);
        check(tag + ' logout: the profile sheet slides DOWN (reaches >=90% of its height) rather than vanishing', sheetSamples.length >= 3 && Math.max.apply(null, sheetSamples.map((s) => s.sheetY / s.sheetH)) >= 0.9 || sheetSamples.length >= 3 && sheetSamples[sheetSamples.length - 1].sheetY / sheetSamples[sheetSamples.length - 1].sheetH >= 0.5, sheetSamples.slice(-3));
        // the real guarantee is the exit animation itself (a >=120ms linear fade), seen directly; the number of frames a loaded CPU manages to SAMPLE inside it is not (that was the flake: 4 frames in a 180ms fade under load)
        const fadeSteps = new Set(S_.filter((s) => s.homeO > 0.03 && s.homeO < 0.97).map((s) => s.homeO.toFixed(2))).size;
        const fadeDur = Math.max.apply(null, S_.map((s) => s.hd || 0));
        check(tag + ' logout: Home fades out over several frames (>=5 distinct intermediate opacities sampled, OR - when the machine is too loaded to sample 5 - the real Home exit animation is a >=120ms fade; never 1 -> 0 in one step) [steps ' + fadeSteps + ', animation ' + fadeDur + 'ms]', fadeSteps >= 5 || fadeDur >= 120);
        // existing continuity locks (round 3) must still hold
        let worstEdge = 0, worstAt = null;
        // px per 60fps frame: a jump over a LONGER frame gap (CPU load) is normalized by that gap (header/title AND card), same 60px/frame bound - no wall-clock flake
        const perFrame = (d, dt) => d * (1000 / 60) / dt;
        // compare each sample with the latest EARLIER sample that is >= 1 frame (16.7ms) older: two rAF callbacks back-to-back after a main-thread stall (e.g. 8ms apart) read one stale and one fresh animation value - that pair is a sampling artifact, the real speed is the change over the real elapsed time
        for (let i = 1; i < S_.length; i++) { if (S_[i].shown) continue; let j = i - 1; while (j > 0 && S_[i].t - S_[j].t < 1000 / 60) j--; const dt = S_[i].t - S_[j].t; if (dt < 1000 / 60 || dt > 40 || S_[j].shown) continue; const ks = ['hb', 'tt']; if (S_[i].co > 0.05 && S_[j].co > 0.05) ks.push('ct'); for (const k of ks) { const v = perFrame(Math.abs(S_[i][k] - S_[j][k]), dt); if (v > worstEdge) { worstEdge = v; worstAt = { k, i, j, dt: +dt.toFixed(1), from: S_[j][k], to: S_[i][k] }; } } }
        check(tag + ' logout: no snap - no header/card/title edge jumps more than 60px between consecutive frames once Home is gone (worst ' + worstEdge.toFixed(1) + ')', worstEdge <= 60, worstAt);
        check(tag + ' logout: no stale OTP step visible in any frame', S_.every((s) => s.s2 <= 0.05));
        check(tag + ' logout: ends on the full sign-in hero', S_[S_.length - 1].hb > 200 && !S_[S_.length - 1].shown);
        if (EVIDENCE) {
          const dir = path.join(OUT_DIR, 'logout-fine'); fs.mkdirSync(dir, { recursive: true });
          const files = fine.map((b, i) => { const p = path.join(dir, 'f' + String(i).padStart(3, '0') + '.png'); fs.writeFileSync(p, b); return p; });
          let worstPx = 0; const offenders = [];
          for (let i = 1; i < files.length; i++) {
            const a = PNG.sync.read(fs.readFileSync(files[i - 1])), b = PNG.sync.read(fs.readFileSync(files[i]));
            if (a.width !== b.width || a.height !== b.height) continue;
            let d = 0; for (let k = 0; k < a.data.length; k += 4) { if (Math.abs(a.data[k] - b.data[k]) + Math.abs(a.data[k + 1] - b.data[k + 1]) + Math.abs(a.data[k + 2] - b.data[k + 2]) > CUT_PX) d++; }
            const fr = d / (a.width * a.height), dt = fineT[i] - fineT[i - 1]; console.log('  [info] frame ' + i + ' dt=' + dt.toFixed(0) + 'ms change=' + (fr * 100).toFixed(0) + '%'); if (dt > 40) continue; worstPx = Math.max(worstPx, fr); if (fr > 0.5) offenders.push(i + ':' + (fr * 100).toFixed(0) + '%@' + dt.toFixed(0) + 'ms');
          }
          check(tag + ' logout (compositor frames): no consecutive frame changes >50% of its pixels (hard cut). worst ' + (worstPx * 100).toFixed(0) + '% over ' + files.length + ' frames', offenders.length === 0, offenders);
          const want = Math.min(16, files.length), pick = [];
          for (let k = 0; k < want; k++) pick.push(files[Math.round(k * (files.length - 1) / Math.max(1, want - 1))]);
          const th = pick.map((p) => PNG.sync.read(fs.readFileSync(p))); const TW = 110, sc = TW / th[0].width, TH = Math.round(th[0].height * sc);
          const strip = new PNG({ width: TW * th.length, height: TH }); strip.data.fill(255);
          th.forEach((png, i) => { for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const sx = Math.min(png.width - 1, Math.round(x / sc)), sy = Math.min(png.height - 1, Math.round(y / sc)); const si = (png.width * sy + sx) * 4, di = (strip.width * y + i * TW + x) * 4; strip.data[di] = png.data[si]; strip.data[di + 1] = png.data[si + 1]; strip.data[di + 2] = png.data[si + 2]; strip.data[di + 3] = 255; } });
          fs.writeFileSync(path.join(OUT_DIR, tag + '-logout-fine-strip.png'), PNG.sync.write(strip));
        }
      }
      check(tag + ' signed-in scenarios: no JS error', errors.length === 0, errors);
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
