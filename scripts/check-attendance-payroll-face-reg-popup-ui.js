// WI -> Attendance & Payroll -> Face Registration popup (ESS round 4, 2026-12).
// Live bug (desktop Chrome): the photo-upload popup jumped/overflowed so the
// consent checkbox and the Save button could not be seen or clicked. Cause:
// the console runs in an iframe sized to its FULL content height, so the
// popup was positioned from the iframe's own window values instead of the
// part of the iframe the person can actually see (below WI's sticky top
// bar, inside the real window). Locks: the sheet lies inside the visible
// window at 1366x768 and 1920x1080 at any outer scroll position, consent +
// Save are on screen and hit-testable (a real click lands on them), the
// sheet does not change size when the photo result (thumbnail + Save) loads,
// and it scrolls internally when it is taller than the window.
// Evidence mode: AX_R4_STRIPS=1 AX_FRAME_STRIP_DIR=<dir> writes screenshots.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const path = require('path');
const express = require('express');
const { chromium } = require('playwright');
const fs = require('fs');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label, detail !== undefined ? '-- ' + JSON.stringify(detail) : ''); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

const ROOT = path.join(__dirname, '..');

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  delete process.env.AP_OWNER_EMAIL; // same WI-owner fallback as check-attendance-payroll-base-path.js
  process.env.NODE_ENV = 'test';
  process.env.AP_LOCAL_STORE = '';
  process.env.AP_DEBUG_PUNCH = '';

  const EMPLOYEE = { employeeId: 'WE1', name: 'WI Embed Tester', status: 'ACTIVE', contactNumber: '9830006666' };
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: [EMPLOYEE] });

  const hrAccountCommands = require('../src/hrAccountCommands');
  const OWNER_EMAIL = hrAccountCommands.resolveAdminEmail();
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  const app = express();
  app.use(express.json());
  // Only auth is test-shortcut (matching check-attendance-payroll-base-
  // path.js's own convention) - every route below is the REAL router, and
  // workforce.html/workforce.js are the REAL files, unmodified.
  app.use((req, res, next) => { req.hrUser = { email: OWNER_EMAIL }; next(); });
  app.use('/api/attendance', attendancePayrollRoutes);
  // The console's own page (attendance-payroll-console.html) links its CSS
  // as /api/attendx/demo.css - a real route owned by attendxRoutes.js, not
  // attendancePayrollRoutes. Mounting only the latter (as this suite first
  // did) left that stylesheet 404-ing silently, so .wih{display:none} never
  // actually applied inside the test - a false "fake header renders" result
  // traced to this test harness gap (confirmed via a throwaway debug script:
  // EMBEDDED was already true, body already had the 'embedded' class, #wih
  // never got 'wf-topbar' added - exactly as the real app code intends -
  // the CSS that was supposed to hide it just never loaded). Real
  // server.js always mounts both routers together, so production was never
  // affected by this gap.
  app.use('/api/attendx', require('../src/attendxRoutes'));
  // Minimal safe-default mocks for the Dashboard's own fetches (not what
  // this suite is testing) - same values check-wi-regression-smoke-ui.js
  // uses for the same purpose.
  app.get('/api/workforce/overview', (req, res) => res.json({ active: 1, total: 1, noticePeriod: 0, inactive: 0, employmentType: { permanent: 1, contract: 0 } }));
  app.get('/api/workforce/breakdowns', (req, res) => res.json({ departments: [], locations: [] }));
  app.get('/api/workforce/joining-trend', (req, res) => res.json({ buckets: [] }));
  app.get('/api/hr-auth/me', (req, res) => res.json({ email: OWNER_EMAIL }));
  app.use((req, res, next) => { if (req.path.startsWith('/api/')) { res.json({ items: [], employees: [], count: 0, unreadCount: 0 }); return; } next(); });
  app.get('/workforce.html', (req, res) => res.sendFile(path.join(ROOT, 'src', 'views', 'workforce.html')));
  app.use(express.static(path.join(ROOT, 'public')));

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const origin = 'http://localhost:' + port;

  const OUT = process.env.AX_FRAME_STRIP_DIR || '';
  const EVIDENCE = process.env.AX_R4_STRIPS === '1' && OUT;
  if (EVIDENCE) fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const vp of [{ w: 1366, h: 768 }, { w: 1920, h: 1080 }]) {
      for (const scrollTo of [0, 900]) {
        const tag = vp.w + 'x' + vp.h + ' outer scroll ' + scrollTo;
        const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h } });
        const errs = []; page.on('pageerror', (e) => errs.push(e.message));
        await page.addInitScript(() => { try { localStorage.setItem('attendx_faces', JSON.stringify({ OLD1: { d: [0.1], thumb: 'data:image/jpeg;base64,/9j/4AAQ', on: '2026-12-01', by: 'x' } })); } catch (e) { /* ignore */ } });
        await page.goto(origin + '/workforce.html', { waitUntil: 'domcontentloaded' });
        await page.click('#menuBtn');
        await page.click('[data-view="apConsole"]');
        await page.waitForFunction(() => { const l = document.getElementById('apConsoleLoading'), f = document.getElementById('apConsoleFrame'); return l && l.style.display === 'none' && f && f.style.display !== 'none'; }, null, { timeout: 15000 });
        const fr = page.frame({ url: /console-preview/ });
        await fr.waitForFunction(() => typeof go === 'function' && typeof EMPS !== 'undefined' && EMPS.length > 0);
        await fr.evaluate(() => go('faces'));
        // make the console tall like the real one (the iframe grows to its content), then scroll the OUTER page
        await fr.evaluate(() => { const pad = document.createElement('div'); pad.id = '__pad'; pad.style.height = '1600px'; document.body.appendChild(pad); });
        await page.waitForFunction((h) => document.getElementById('apConsoleFrame').getBoundingClientRect().height > h * 1.5, vp.h);
        await page.evaluate((y) => window.scrollTo(0, y), scrollTo);
        await page.waitForFunction((y) => Math.abs(window.scrollY - y) < 2 || document.documentElement.scrollHeight - innerHeight <= window.scrollY + 2, scrollTo);
        await fr.evaluate(() => faceReg(EMPS[0].id));
        await fr.waitForSelector('#modal:not(.hidden) #frc');
        const settle = () => fr.waitForFunction(() => { const m = document.getElementById('modal'); return m && !m.classList.contains('hidden') && document.getAnimations().every((x) => x.playState !== 'running' && x.playState !== 'pending'); }, null, { timeout: 8000 });
        const geo = async () => { await settle(); return geoNow(); };
        const geoNow = () => page.evaluate(() => {
          const f = document.getElementById('apConsoleFrame'), fr0 = f.getBoundingClientRect(), d = f.contentDocument;
          const tb = document.getElementById('wfTopbar'); const topInset = tb && /sticky|fixed/.test(getComputedStyle(tb).position) ? tb.getBoundingClientRect().bottom : 0;
          const R = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + fr0.top, bottom: r.bottom + fr0.top, left: r.left + fr0.left, right: r.right + fr0.left, h: r.height, w: r.width }; };
          const mc = d.getElementById('mc'), frc = d.getElementById('frc'), save = d.getElementById('frsave'), cancel = d.querySelector('#mc .row.mt button.btn:not(.p)');
          const hit = (el) => { const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2; const t = d.elementFromPoint(x, y); return !!t && (t === el || el.contains(t) || t.contains(el) || (t.closest && t.closest('label') === el.closest('label') && !!el.closest('label'))); };
          const cy = (el) => R(el); // viewport coords
          return { inset: topInset, ih: innerHeight, mc: R(mc), frc: R(frc), frcHit: hit(frc), save: save ? R(save) : null, saveDisabled: save ? save.disabled : null, cancel: cancel ? R(cancel) : null, saveHit: save ? hit(save) : null, mcScroll: mc.scrollHeight > mc.clientHeight + 1, mcOverflow: getComputedStyle(mc).overflowY };
        });
        const inWin = (r, g) => r.top >= g.inset - 0.5 && r.bottom <= g.ih + 0.5;
        const g1 = await geo();
        check(tag + ': the popup sheet lies inside the really-visible window (below the sticky top bar, above the window bottom)', inWin(g1.mc, g1), g1);
        check(tag + ': the consent checkbox is on screen and the click point really is the checkbox/its label', inWin(g1.frc, g1) && g1.frcHit, g1);
        check(tag + ': Save registration + Cancel sit in ONE row BELOW the consent checkbox (consent first, then Save/Cancel)', !!g1.save && !!g1.cancel && g1.save.top >= g1.frc.bottom - 0.5 && Math.abs(g1.save.top - g1.cancel.top) < 2, g1);
        check(tag + ': the subtitle never shows a dangling separator when a field (department) is empty', await fr.evaluate(() => { const t = document.querySelector('#mc .muted').textContent.trim(); return !/(^|\\s)·\\s*·/.test(t) && !/·\\s*$/.test(t) && !/^·/.test(t) && /one-time registration/.test(t); }), await fr.evaluate(() => document.querySelector('#mc .muted').textContent));
        check(tag + ': with no photo and no consent, Save registration is disabled', g1.saveDisabled === true, g1);
        // photo processed: a REAL valid JPEG preview (same markup the engine renders, minus the old inline Save button)
        await fr.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.fillStyle = '#c9a27e'; x.fillRect(0, 0, 96, 96); x.fillStyle = '#222'; x.fillRect(30, 36, 8, 8); x.fillRect(58, 36, 8, 8); const thumb = c.toDataURL('image/jpeg', .7); FREG.pending = { d: Array.from({ length: 128 }, () => 0.01), thumb, q: .9 }; document.getElementById('frout').innerHTML = '<div class="row" style="flex-wrap:nowrap"><img id="__prev" src="' + thumb + '" class="fthumb" style="width:64px;height:64px"><div style="flex:1"><span class="c ok">✓ One clear face found</span><div class="muted" style="font-size:11.5px">Quality 90% · template ready</div></div></div>'; fregSyncSave(); });
        await fr.waitForFunction(() => { const i = document.getElementById('__prev'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 5000 });
        check(tag + ': the photo preview is a real, decoded image (not a broken-image icon)', await fr.evaluate(() => { const i = document.getElementById('__prev'); return i.complete && i.naturalWidth === 96; }));
        const g2 = await geo();
        check(tag + ': no layout jump when the photo result loads - the sheet keeps the exact same top and height', Math.abs(g2.mc.top - g1.mc.top) < 0.6 && Math.abs(g2.mc.h - g1.mc.h) < 0.6, { before: g1.mc, after: g2.mc });
        check(tag + ': photo loaded but consent NOT ticked -> Save registration stays disabled', g2.saveDisabled === true, g2);
        check(tag + ': after the photo loads the Save button AND the consent checkbox are both on screen', g2.save && inWin(g2.save, g2) && inWin(g2.frc, g2), g2);
        const clickAt = async (sel) => { const pt = await page.evaluate((q) => { const f = document.getElementById('apConsoleFrame'), r0 = f.getBoundingClientRect(), r = f.contentDocument.querySelector(q).getBoundingClientRect(); return { x: r0.left + r.left + r.width / 2, y: r0.top + r.top + r.height / 2 }; }, sel); await page.mouse.click(pt.x, pt.y); };
        await clickAt('#frc');
        check(tag + ': a real mouse click on the consent checkbox ticks it', await fr.evaluate(() => document.getElementById('frc').checked));
        check(tag + ': ticking consent (with a photo ready) enables Save registration', await fr.evaluate(() => !document.getElementById('frsave').disabled));
        const g3a = await geo();
        check(tag + ': a real click point on Save lands on the Save button (not covered by anything)', g3a.saveHit === true, g3a);
        if (EVIDENCE) await page.screenshot({ path: OUT + '/facereg-' + vp.w + 'x' + vp.h + '-scroll' + scrollTo + '-photo-loaded.png' });
        // save: nothing photo-like may be kept anywhere (FACES in memory, localStorage)
        await fr.evaluate(() => { const of = window.fetch.bind(window); window.fetch = (u, o) => /\/faces/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ ok: true, record: { sfaceOk: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } })) : of(u, o); });
        await clickAt('#frsave');
        await fr.waitForFunction(() => document.getElementById('modal').classList.contains('hidden') && !!FACES[FREG.id], null, { timeout: 8000 });
        const kept = await fr.evaluate(() => ({ face: JSON.stringify(FACES[FREG.id]), ls: localStorage.getItem('attendx_faces') || '', pending: FREG.pending, photo: FREG.photo }));
        check(tag + ': after Save, the stored face record has NO thumbnail / photo data (FACES in memory)', !/data:image|"thumb":"[^"]/.test(kept.face), kept.face.slice(0, 160));
        check(tag + ': after Save, localStorage "attendx_faces" holds NO thumbnail / photo data', !/data:image|"thumb":"[^"]/.test(kept.ls), kept.ls.slice(0, 160));
        check(tag + ': after Save, the in-memory preview + photo are cleared', kept.pending === null && !kept.photo, kept);
        check(tag + ': an OLD thumbnail already sitting in localStorage was cleaned up on load', await fr.evaluate(() => !/data:image/.test(localStorage.getItem('attendx_faces') || '')));
        await fr.evaluate(() => { faceReg(EMPS[0].id); FREG.pending = { d: [], thumb: '', q: .9 }; document.getElementById('frout').innerHTML = '<div class="row" style="flex-wrap:nowrap"><div style="width:64px;height:64px"></div><div style="flex:1"><span class="c ok">✓ One clear face found</span></div></div>'; });
        await fr.waitForSelector('#modal:not(.hidden) #frsave');
        // internal scroll when taller than the window: shrink the window height and prove consent + Save stay reachable
        await page.setViewportSize({ width: vp.w, height: 420 });
        await page.waitForFunction(() => innerHeight === 420);
        await fr.waitForFunction(() => document.getElementById('modal').getBoundingClientRect().height <= 420, null, { timeout: 8000 }).catch(() => {}); // the re-posted viewport has been applied
        await fr.evaluate(() => { const m = document.getElementById('mc'); m.scrollTop = m.scrollHeight; });
        const g3 = await geo();
        check(tag + ' at 420px window height: the sheet still fits inside the window and scrolls internally to reach consent + Save', inWin(g3.mc, g3) && g3.mcOverflow !== 'visible' && g3.save && inWin(g3.save, g3) && inWin(g3.frc, g3), g3);
        await page.setViewportSize({ width: vp.w, height: vp.h });
        check(tag + ': no JS error', errs.length === 0, errs);
        await page.close();
      }
    }
  } catch (err) { fail++; failures.push('suite crashed: ' + err.message); console.log('[FAIL] suite crashed', err); }
  finally { await browser.close(); server.close(); }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  process.exit(fail > 0 ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(1); });
