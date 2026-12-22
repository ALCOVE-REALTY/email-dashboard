// ESS FIX ROUND 5 (2026-12) - headless UI locks for the Owner's pc-14 live-phone
// findings (Samsung, installed PWA):
//   1. sign-in card sat on the screen's bottom edge  -> the card moves UP (header
//      untouched), top = subtitle bottom + 18px; OTP step: the card's top is the
//      SAME pixel; first view shows the rounded bottom + >=24px gap
//   3. logout flickered/restarted on a slow network   -> ONE monotonic reverse morph
//   4. sign-in card flashed before Home on reopen     -> never visible with a session
// (nav sizes - item 2 - are locked in check-attendx-ess-fix-round-4-ui.js, updated
// to the 60/22/10/54 spec.)
// Deterministic by construction (runs in the pre-push gate): every wait is on a
// real state, every check is geometry / per-frame DOM sampling - no fixed sleeps
// and no wall-clock thresholds. The logout endpoint is slowed with a controlled
// delay seam. Evidence mode: AX_R5_STRIPS=1 AX_FRAME_STRIP_DIR=<dir> writes PNGs.
// Run: node scripts/check-attendx-ess-fix-round-5-ui.js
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
const EVIDENCE = process.env.AX_R5_STRIPS === '1';
const OUT_DIR = process.env.AX_FRAME_STRIP_DIR || path.join(os.tmpdir(), 'ax-ess-fix-round-5-' + Date.now());
if (EVIDENCE) fs.mkdirSync(OUT_DIR, { recursive: true });
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

async function buildApp() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.NODE_ENV = 'production';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_EMP_SESSION_SECRET = 'test-only-ess-fix-round-5-secret';
  delete process.env.AP_PILOT_MODE; delete process.env.AP_PILOT_EMPLOYEES; delete process.env.AP_TEST_WHATSAPP_ALLOWLIST;
  process.env.AP_DEBUG_PUNCH = '';
  const FAKE = Array.from({ length: 12 }, (_, i) => ({ employeeId: 'R5' + (i + 1), name: 'Round Five Tester ' + (i + 1), status: 'ACTIVE', contactNumber: '98300099' + String(i + 1).padStart(2, '0') }));
  let next = 0;
  const nextPhone = () => { if (next >= FAKE.length) throw new Error('add more fake employees'); return FAKE[next++].contactNumber; };
  require('../src/employeeService').getEmployeeData = async () => ({ employees: FAKE });
  let lastOtp = null;
  require('../src/attendancePayroll/otpProviderService').sendOtp = async (phone, code) => { lastOtp = code; return { ok: true }; };
  const attendxRoutes = require('../src/attendxRoutes');
  const basePath = require('../src/basePath');
  const assetVersions = require('../src/assetVersions');
  const pushService = require('../src/attendancePayroll/pushService');
  const seam = { logoutDelayMs: 0 };
  const app = express();
  app.use((req, res, nxt) => { if (req.url === PREFIX || req.url.startsWith(PREFIX + '/') || req.url.startsWith(PREFIX + '?')) req.url = req.url.slice(PREFIX.length) || '/'; nxt(); });
  app.use(express.json());
  for (const d of ['css', 'js', 'fonts', 'img', 'attendx-demo']) app.use('/' + d, express.static(path.join(ROOT, 'public', d)));
  app.use('/public', express.static(path.join(ROOT, 'public')));
  app.get('/attendx', (req, res) => { res.set('Cache-Control', 'no-store'); basePath.sendHtml(req, res, path.join(ROOT, 'src', 'views', 'attendx.html'), assetVersions.rewriteAssetVersions); });
  app.get('/attendx-manifest.webmanifest', (req, res) => { res.set('Content-Type', 'application/manifest+json'); res.json(pushService.buildWebManifest(basePath.basePathFor(req))); });
  app.use('/api/attendx/auth/logout', (req, res, nxt) => setTimeout(nxt, seam.logoutDelayMs)); // controlled slow-network seam (test only)
  app.use('/api/attendx', attendxRoutes);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, port: server.address().port, getOtp: () => lastOtp, nextPhone, seam };
}

async function newCtx(browser, vp) {
  const context = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, userAgent: MOBILE_UA, isMobile: true, hasTouch: true });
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
  await page.waitForSelector('#axlHome.show', { state: 'attached', timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('axlHome').classList.contains('ready') && getComputedStyle(document.querySelector('#axlHome iframe')).opacity === '1', null, { timeout: 12000 });
}
const homeFrame = async (page) => {
  let f = null;
  for (let i = 0; i < 60 && !f; i++) { f = page.frames().find((x) => /\/api\/attendx\/app/.test(x.url())); if (!f) await new Promise((r) => setTimeout(r, 100)); }
  if (!f) throw new Error('Home iframe not found');
  await f.waitForFunction(() => typeof essLogout === 'function' && typeof moreSheet === 'function' && document.querySelector('#bnav a'), null, { timeout: 10000 });
  return f;
};
const shot = async (page, name) => { if (EVIDENCE) await page.screenshot({ path: path.join(OUT_DIR, name + '.png') }); };
const GEOM = () => {
  const r = (e) => e.getBoundingClientRect();
  const sub = document.getElementById('axlSubtitle'), card = document.querySelector('#axLoginView .card'), top = document.getElementById('axlTop');
  return { topH: r(top).height, subBottom: r(sub).bottom, cardTop: r(card).top, cardBottom: r(card).bottom, ih: window.innerHeight, sh: document.documentElement.scrollHeight, sy: window.scrollY };
};

async function main() {
  const { server, port, getOtp, nextPhone, seam } = await buildApp();
  const url = 'http://127.0.0.1:' + port + PREFIX + '/attendx';
  const browser = await chromium.launch();
  try {
    // ================= 1. sign-in card position =================
    console.log('='.repeat(70)); console.log('1. sign-in: header untouched, card up (top = subtitle + 18px), rounded bottom + >=24px gap in the first view'); console.log('='.repeat(70));
    for (const vp of [{ w: 412, h: 860 }, { w: 384, h: 780 }, { w: 360, h: 740 }, { w: 360, h: 640 }]) {
      const tag = vp.w + 'x' + vp.h;
      const { context, page, errors } = await newCtx(browser, vp);
      await page.goto(url); await waitSettled(page);
      const g = await page.evaluate(GEOM);
      check(tag + ': the header (.top) height is UNCHANGED - exactly 360px', Math.abs(g.topH - 360) < 0.6, g);
      const gap = g.cardTop - g.subBottom;
      check(tag + ': the card starts 16-20px under "Attendance & Leave" (gap ' + gap.toFixed(1) + 'px)', gap >= 16 && gap <= 20, g);
      if (vp.h >= 740) {
        check(tag + ': first view (no scroll): the card\'s rounded bottom + >=24px gap are on screen', g.sy === 0 && g.cardBottom <= g.ih - 24, g);
      } else {
        check(tag + ' (very small screen): the whole card is reachable - the page scrolls when it does not fit', g.cardBottom <= g.ih - 24 || g.sh > g.ih, g);
      }
      if (EVIDENCE) await shot(page, tag + '-signin-first-view');
      // OTP step: the card's top is the SAME pixel, and never moves during the step change
      await page.evaluate(() => {
        window.__cs = []; const card = document.querySelector('#axLoginView .card');
        (function loop() { window.__cs.push(card.getBoundingClientRect().top); window.__csT = requestAnimationFrame(loop); })();
      });
      await page.fill('#axlMob', nextPhone());
      await page.click('#axlSendBtn');
      await page.waitForFunction(() => document.querySelectorAll('#axlOtp input').length === 6 && !document.getElementById('axlS2').classList.contains('out-right') && document.getElementById('axlTop').classList.contains('small'));
      await waitSettled(page);
      const g2 = await page.evaluate(GEOM);
      const cs = await page.evaluate(() => { cancelAnimationFrame(window.__csT); return window.__cs; });
      const dev = Math.max.apply(null, cs.map((y) => Math.abs(y - g.cardTop)));
      check(tag + ' OTP step: the header shrinks to 250px (as before)', Math.abs(g2.topH - 250) < 0.6, g2);
      check(tag + ' OTP step: the card top is the EXACT same pixel as the sign-in step (' + g.cardTop.toFixed(1) + ' -> ' + g2.cardTop.toFixed(1) + ')', Math.abs(g2.cardTop - g.cardTop) < 0.6, { sign: g, otp: g2 });
      check(tag + ' sign-in -> OTP: the card never moved by more than 1px in ANY frame of the step change (worst ' + dev.toFixed(2) + 'px over ' + cs.length + ' frames)', dev <= 1, dev);
      check(tag + ' OTP step: the card is clear of the subtitle (gap ' + (g2.cardTop - g2.subBottom).toFixed(1) + 'px >= 16)', g2.cardTop - g2.subBottom >= 16, g2);
      if (vp.h >= 740) check(tag + ' OTP step: the card\'s rounded bottom + >=24px gap are on screen too', g2.cardBottom <= g2.ih - 24, g2);
      if (EVIDENCE) await shot(page, tag + '-otp-first-view');
      check(tag + ': no JS error', errors.length === 0, errors);
      await context.close();
    }
    {
      const { context, page } = await newCtx(browser, { w: 360, h: 740 });
      await page.goto(url); await waitSettled(page); await inflate(page, 1.3);
      const g = await page.evaluate(GEOM);
      check('360x740 @130% system font: the subtitle is never covered by the card (gap ' + (g.cardTop - g.subBottom).toFixed(1) + 'px >= 14)', g.cardTop - g.subBottom >= 14, g);
      await context.close();
    }

    // ================= 3. logout on a slow network =================
    console.log('='.repeat(70)); console.log('3. logout: ONE continuous reverse morph, even when the logout request is slow'); console.log('='.repeat(70));
    for (const delay of [1500, 5000]) {
      const tag = 'logout, endpoint delayed ' + delay + 'ms';
      seam.logoutDelayMs = delay;
      const { context, page, errors } = await newCtx(browser, { w: 384, h: 780 });
      await signIn(page, url, nextPhone(), getOtp);
      const f = await homeFrame(page);
      await f.evaluate(() => moreSheet());
      await f.waitForSelector('#modal:not(.hidden) #mc');
      await page.evaluate(() => {
        window.__h = [];
        const top = document.getElementById('axlTop'), logo = document.querySelector('#axLoginView .logo'), home = document.getElementById('axlHome'), card = document.querySelector('#axLoginView .card');
        let stop = false; window.__stopH = () => { stop = true; };
        (function loop() {
          if (stop) return;
          const lcs = getComputedStyle(logo);
          window.__h.push({ t: performance.now(), h: top.getBoundingClientRect().height, lo: lcs.display === 'none' ? null : parseFloat(lcs.opacity), shown: home.classList.contains('show'), hasFrame: !!home.querySelector('iframe'), co: parseFloat(getComputedStyle(card).opacity) });
          requestAnimationFrame(loop);
        })();
      });
      let cdp = null; const fine = [];
      if (EVIDENCE && delay === 1500) { cdp = await context.newCDPSession(page); cdp.on('Page.screencastFrame', (ev) => { fine.push(Buffer.from(ev.data, 'base64')); cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {}); }); await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); }
      await f.evaluate(() => { const b = Array.from(document.querySelectorAll('#mc button')).find((x) => /log\s*out|sign\s*out/i.test(x.textContent)); if (!b) throw new Error('no logout button'); b.click(); });
      // the reverse is done and, once the (slow) logout has completed, the old Home document is gone
      await page.waitForFunction(() => { const s = window.__h; const l = s[s.length - 1]; return s.length > 30 && !l.shown && !l.hasFrame && document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState === 'finished' || a.playState === 'idle'; }); }, null, { timeout: delay + 20000 });
      // keep sampling a little longer on REAL state: the /me check has had its say (Home never comes back)
      await page.evaluate(() => fetch('/api/attendx/me', { credentials: 'same-origin' }).then((r) => r.status));
      await page.waitForFunction(() => document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState !== 'running'; }));
      const H = await page.evaluate(() => { window.__stopH(); return window.__h; });
      if (cdp) await cdp.send('Page.stopScreencast').catch(() => {});
      let hDrop = 0, hWorst = 0, loDrop = 0, loWorst = 0, prevLo = null;
      for (let i = 1; i < H.length; i++) { const d = H[i - 1].h - H[i].h; if (d > 0.5) { hDrop++; hWorst = Math.max(hWorst, d); } }
      for (let i = 0; i < H.length; i++) { if (H[i].lo == null) continue; if (prevLo != null && prevLo - H[i].lo > 0.02) { loDrop++; loWorst = Math.max(loWorst, prevLo - H[i].lo); } prevLo = H[i].lo; }
      check(tag + ': the header height NEVER decreases during the whole logout (worst drop ' + hWorst.toFixed(1) + 'px, ' + hDrop + ' frames)', hDrop === 0, { hDrop, hWorst });
      check(tag + ': the logo opacity NEVER decreases once it is visible (worst drop ' + loWorst.toFixed(2) + ')', loDrop === 0, { loDrop, loWorst });
      const last = H[H.length - 1];
      check(tag + ': it ends on the full sign-in hero (header ' + last.h.toFixed(0) + 'px), Home is gone and did NOT come back', last.h >= 359 && !last.shown && !last.hasFrame, last);
      const grew = H.filter((s, i) => i > 0 && s.h - H[i - 1].h > 0.5).length;
      check(tag + ': the header grows in ONE run (>=6 growing frames, never restarted)', grew >= 6, grew);
      check(tag + ' (server side): the session really ended', await page.evaluate(() => fetch('/api/attendx/me', { credentials: 'same-origin' }).then((r) => r.status)) === 401);
      if (EVIDENCE && delay === 1500) {
        const dir = path.join(OUT_DIR, 'logout-slow-fine'); fs.mkdirSync(dir, { recursive: true });
        let files = fine.map((b, i) => { const p = path.join(dir, 'f' + String(i).padStart(3, '0') + '.png'); fs.writeFileSync(p, b); return p; });
        // the screencast starts on about:blank (white) BEFORE the app's first paint - that is the harness, not the app: drop frames until the first painted one
        const firstPainted = files.findIndex((p) => { const png = PNG.sync.read(fs.readFileSync(p)); const i = (png.width * 30 + 200) * 4; return !(png.data[i] > 250 && png.data[i + 1] > 250 && png.data[i + 2] > 250); });
        if (firstPainted > 0) files = files.slice(firstPainted);
        const want = Math.min(16, files.length), pick = [];
        for (let k = 0; k < want; k++) pick.push(files[Math.round(k * (files.length - 1) / Math.max(1, want - 1))]);
        const th = pick.map((p) => PNG.sync.read(fs.readFileSync(p))); const TW = 110, sc = TW / th[0].width, TH = Math.round(th[0].height * sc);
        const strip = new PNG({ width: TW * th.length, height: TH }); strip.data.fill(255);
        th.forEach((png, i) => { for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const sx = Math.min(png.width - 1, Math.round(x / sc)), sy = Math.min(png.height - 1, Math.round(y / sc)); const si = (png.width * sy + sx) * 4, di = (strip.width * y + i * TW + x) * 4; strip.data[di] = png.data[si]; strip.data[di + 1] = png.data[si + 1]; strip.data[di + 2] = png.data[si + 2]; strip.data[di + 3] = 255; } });
        fs.writeFileSync(path.join(OUT_DIR, 'logout-slow-1500ms-strip.png'), PNG.sync.write(strip));
      }
      check(tag + ': no JS error', errors.length === 0, errors);
      await context.close();
    }
    seam.logoutDelayMs = 0;

    // ================= 4. reopen with a session =================
    console.log('='.repeat(70)); console.log('4. reopen with a session: the sign-in card is NEVER visible; first paint navy -> Home'); console.log('='.repeat(70));
    {
      const { context, page } = await newCtx(browser, { w: 384, h: 780 });
      await signIn(page, url, nextPhone(), getOtp);
      check('after a real sign-in the session hint is stored (next launch is held)', await page.evaluate(() => localStorage.getItem('axl-session-hint')) === '1');
      const SAMPLER = () => {
        window.__s = [];
        const loop = () => {
          const v = document.getElementById('axLoginView'), ph = document.querySelector('#axLoginView .phone'), card = document.querySelector('#axLoginView .card'), h = document.getElementById('axlHome');
          if (v && ph && card) {
            const pcs = getComputedStyle(ph), ccs = getComputedStyle(card), r = card.getBoundingClientRect();
            const covered = !!h && h.classList.contains('show') && parseFloat(getComputedStyle(h).opacity) >= 0.99; // fully opaque Home sits on top of the sign-in layer: nothing of it can be seen
            const visible = !covered && pcs.visibility !== 'hidden' && ccs.visibility !== 'hidden' && parseFloat(ccs.opacity) > 0.05 && r.bottom > 0 && r.top < innerHeight;
            const fr = h && h.querySelector('iframe');
            const shown = (el, w) => { if (!el) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight) return false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = w.getComputedStyle(e); if (c.visibility === 'hidden' || c.display === 'none' || parseFloat(c.opacity) < 0.05) return false; } return true; };
            const titlesIn = (doc, w) => { if (!doc || !doc.body) return 0; let n = 0; doc.querySelectorAll('h1,h2,h3,div,span,b,p').forEach((e) => { const t = (e.textContent || '').replace(/\s+/g, ' ').trim(); if (t === 'Alcove AttendX' && !Array.from(e.children).some((c) => (c.textContent || '').replace(/\s+/g, ' ').trim() === 'Alcove AttendX') && shown(e, w)) n++; }); return n; };
            let titles = titlesIn(document, window); try { if (fr && fr.contentDocument) titles += titlesIn(fr.contentDocument, fr.contentWindow); } catch (err) { /* ignore */ }
            const tp = document.getElementById('axlTop'), mt = document.getElementById('axHdrMeta'); const shellHdr = !!tp && getComputedStyle(tp).visibility !== 'hidden' && tp.getBoundingClientRect().height > 2; const shellMeta = !!mt && getComputedStyle(mt).visibility !== 'hidden' && parseFloat(getComputedStyle(mt).opacity) > 0.05;
            const homeBg = h ? getComputedStyle(h).backgroundColor : null; window.__s.push({ t: performance.now(), homeBg, titles, shellHdr, shellMeta, homeO2: h ? parseFloat(getComputedStyle(h).opacity) : null, iframeO: fr ? parseFloat(getComputedStyle(fr).opacity) : null, homeVis: !!h && h.classList.contains('show') && parseFloat(getComputedStyle(h).opacity) > 0.02, cardVisible: visible, homeShow: !!h && h.classList.contains('show'), homeO: h ? parseFloat(getComputedStyle(h).opacity) : null, bg: getComputedStyle(document.body).backgroundColor });
          }
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      };
      const p2 = await context.newPage();
      const errs2 = []; p2.on('pageerror', (e) => errs2.push(e.message));
      await p2.addInitScript(SAMPLER);
      let cdp = null; const fine = [];
      { cdp = await context.newCDPSession(p2); cdp.on('Page.screencastFrame', (ev) => { fine.push(Buffer.from(ev.data, 'base64')); cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {}); }); await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); }
      await p2.goto(url);
      await p2.waitForFunction(() => { const h = document.getElementById('axlHome'); return h && h.classList.contains('show') && getComputedStyle(h).opacity === '1' && !document.getElementById('axLoginView').classList.contains('axl-pending') && document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState !== 'running'; }); }, null, { timeout: 15000 });
      if (cdp) await cdp.send('Page.stopScreencast').catch(() => {});
      const S = await p2.evaluate(() => window.__s);
      // REAL PIXELS of the screencast (the harness' leading white about:blank frames dropped): header zone + whole-screen luminance
      const lumOf = (png, y0, y1) => { let sum = 0, n = 0; for (let y = y0; y < y1; y += 2) for (let x = 0; x < png.width; x += 2) { const i = (png.width * y + x) * 4; sum += 0.299 * png.data[i] + 0.587 * png.data[i + 1] + 0.114 * png.data[i + 2]; n++; } return sum / n; };
      const decoded = fine.map((b) => PNG.sync.read(b));
      const px0 = decoded.findIndex((p) => { const i = (p.width * 30 + 200) * 4; return !(p.data[i] > 250 && p.data[i + 1] > 250 && p.data[i + 2] > 250); });
      const frames = px0 >= 0 ? decoded.slice(px0) : [];
      const NAVY_LUM = 0.299 * 6 + 0.587 * 41 + 0.114 * 74;
      const hdrLum = frames.map((p) => lumOf(p, 0, Math.round(84 * p.width / 384))), fullLum = frames.map((p) => lumOf(p, 0, p.height));
      // Home's own header is itself lighter than the flat navy (its gradient): the bound is therefore navy or the FINAL header, whichever is lighter-end - the fade must never OVERSHOOT it (a pale flash)
      const hdrWorst = hdrLum.length ? Math.max.apply(null, hdrLum) - Math.max(NAVY_LUM, hdrLum[hdrLum.length - 1]) : 999;
      check('reopen with a session: the header zone (top 84px) never gets lighter than navy / its own final colour by more than 15% of the range in ANY of ' + frames.length + ' real frames (worst +' + (hdrWorst / 2.55).toFixed(1) + '%)', frames.length >= 8 && hdrWorst <= 0.15 * 255, { hdrWorst, n: frames.length });
      let flashDLD = null;
      for (let j = 1; j < fullLum.length - 1 && !flashDLD; j++) { for (let i = 0; i < j && !flashDLD; i++) { if (fullLum[j] - fullLum[i] < 0.08 * 255) continue; for (let k = j + 1; k < fullLum.length; k++) if (fullLum[j] - fullLum[k] >= 0.08 * 255) { flashDLD = { i, j, k, a: fullLum[i], b: fullLum[j], c: fullLum[k] }; break; } } }
      check('reopen with a session: the whole-screen brightness never goes dark -> light -> dark (no navy -> white -> navy flash)', frames.length >= 8 && !flashDLD, flashDLD);
      const flash = S.filter((s) => s.cardVisible);
      check('reopen with a session: the sign-in card is visible in ZERO of ' + S.length + ' frames (first paint through Home fully shown)', flash.length === 0, flash.slice(0, 3));
      const ghost = S.filter((x) => x.homeVis && x.iframeO < 0.99 && (x.shellHdr || x.shellMeta));
      check('reopen with a session: while Home fades in, the SHELL header (title + meta chip) is not on screen - one header only (' + ghost.length + ' ghost frames)', ghost.length === 0, ghost.slice(0, 3));
      const dbl = S.filter((x) => x.titles > 1);
      check('reopen with a session: never TWO "Alcove AttendX" headers on screen in the same frame (' + dbl.length + ' of ' + S.length + ' frames doubled; max ' + Math.max.apply(null, S.map((x) => x.titles)) + ')', dbl.length === 0, dbl.slice(0, 3));
      const empty = S.filter((x) => x.homeVis && x.iframeO < 0.99 && !/rgb\(6, 41, 74\)/.test(x.homeBg || ''));
      check('reopen with a session: NO empty-body frame - while the Home content is still fading in, the backdrop under it is flat navy, never the light page colour (' + empty.length + ' of ' + S.length + ' frames empty)', empty.length === 0, empty.slice(0, 3));
      check('reopen with a session: the very first sampled frame is flat navy (no grey/white flash)', S.length > 0 && /rgb\(6, 41, 74\)/.test(S[0].bg), S[0]);
      check('reopen with a session: Home ends up shown and fully opaque', S[S.length - 1].homeShow && S[S.length - 1].homeO === 1, S[S.length - 1]);
      if (EVIDENCE) {
        const dir = path.join(OUT_DIR, 'reopen-fine'); fs.mkdirSync(dir, { recursive: true });
        let files = fine.map((b, i) => { const p = path.join(dir, 'f' + String(i).padStart(3, '0') + '.png'); fs.writeFileSync(p, b); return p; });
        // the screencast starts on about:blank (white) BEFORE the app's first paint - the harness, not the app: drop frames until the first painted one
        const firstPainted = files.findIndex((p) => { const png = PNG.sync.read(fs.readFileSync(p)); const i = (png.width * 30 + 200) * 4; return !(png.data[i] > 250 && png.data[i + 1] > 250 && png.data[i + 2] > 250); });
        if (firstPainted > 0) files = files.slice(firstPainted);
        const want = Math.min(16, files.length), pick = [];
        for (let k = 0; k < want; k++) pick.push(files[Math.round(k * (files.length - 1) / Math.max(1, want - 1))]);
        const th = pick.map((p) => PNG.sync.read(fs.readFileSync(p))); const TW = 110, sc = TW / th[0].width, TH = Math.round(th[0].height * sc);
        const strip = new PNG({ width: TW * th.length, height: TH }); strip.data.fill(255);
        th.forEach((png, i) => { for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) { const sx = Math.min(png.width - 1, Math.round(x / sc)), sy = Math.min(png.height - 1, Math.round(y / sc)); const si = (png.width * sy + sx) * 4, di = (strip.width * y + i * TW + x) * 4; strip.data[di] = png.data[si]; strip.data[di + 1] = png.data[si + 1]; strip.data[di + 2] = png.data[si + 2]; strip.data[di + 3] = 255; } });
        fs.writeFileSync(path.join(OUT_DIR, 'reopen-with-session-strip.png'), PNG.sync.write(strip));
      }
      // valid session but NO hint (first launch after an update / cleared storage): the card may be in the
      // first paint, but must never show THROUGH Home's fade-in
      const p3 = await context.newPage();
      await p3.addInitScript(() => { try { localStorage.removeItem('axl-session-hint'); } catch (e) { /* ignore */ } });
      await p3.addInitScript(SAMPLER);
      await p3.goto(url);
      await p3.waitForFunction(() => { const h = document.getElementById('axlHome'); return h && h.classList.contains('show') && getComputedStyle(h).opacity === '1' && document.getAnimations().every((a) => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return !t || !isFinite(t.endTime) || a.playState !== 'running'; }); }, null, { timeout: 15000 });
      const S3 = await p3.evaluate(() => window.__s);
      const through = S3.filter((s) => s.cardVisible && s.homeShow);
      check('reopen with a session but NO hint: the card never shows through Home\'s fade-in (' + through.length + ' frames)', through.length === 0, through.slice(0, 3));
      check('reopen: no JS error', errs2.length === 0, errs2);
      await context.close();
    }
    // the hint survives a network failure, and is dropped only on a real "not signed in"
    {
      const { context, page } = await newCtx(browser, { w: 384, h: 780 });
      await page.addInitScript(() => { try { localStorage.setItem('axl-session-hint', '1'); } catch (e) { /* ignore */ } });
      await page.route('**/api/attendx/me', (r) => r.abort());
      await page.goto(url);
      await page.waitForFunction(() => !document.getElementById('axLoginView').classList.contains('axl-pending'), null, { timeout: 15000 });
      check('/me fails (offline/slow): sign-in is shown but the session hint is KEPT (next launch is still held)', await page.evaluate(() => localStorage.getItem('axl-session-hint')) === '1');
      await context.close();
      const c2 = await newCtx(browser, { w: 384, h: 780 });
      await c2.page.addInitScript(() => { try { localStorage.setItem('axl-session-hint', '1'); } catch (e) { /* ignore */ } });
      await c2.page.goto(url);
      await c2.page.waitForFunction(() => !document.getElementById('axLoginView').classList.contains('axl-pending'), null, { timeout: 15000 });
      check('/me answers 401 (really signed out): the hint is dropped', await c2.page.evaluate(() => localStorage.getItem('axl-session-hint')) === null);
      await c2.context.close();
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
