// ESS round 6 (2026-12, direct instruction) - A1: Grace vs Late are MUTUALLY
// EXCLUSIVE everywhere. Owner rule: a shift WITH a grace window shows only
// Grace (after grace = "Half Day (grace used up)"), a shift WITHOUT one shows
// only Late - never both. Labels/counts only; engine status/payroll unchanged.
// Real demo-engine.js in a headless browser (same harness style as
// check-attendx-ess-live-polish-ui.js) + the real server attendanceEngine.summ.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const check = (label, ok) => { if (ok) { pass++; console.log('[ok]', label); } else { fail++; console.log('[FAIL]', label); } };
const ROOT = path.join(__dirname, '..', 'public', 'attendx-demo');
let PORT;
function startServer() {
  const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (['/demo-engine.js', '/demo.css', '/ess-theme.css'].includes(u)) {
      res.setHeader('Content-Type', u.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8');
      return res.end(fs.readFileSync(path.join(ROOT, u.slice(1)), 'utf8'));
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><head><link rel="stylesheet" href="/demo.css"/><link rel="stylesheet" href="/ess-theme.css"/></head><body>
      <div class="app"><aside class="sb" id="sb"><nav class="nav" id="nav"></nav></aside><div class="overlay" id="ov"></div>
      <div class="main"><header class="wih" id="wih"></header><header class="top"><h1 id="title">Dashboard<small></small></h1><select class="inp" id="cycleSel"></select>
      <div class="chipu"><div class="av" id="uav">AS</div><div class="nm"><b id="uname"></b><div class="muted" id="urole"></div></div></div></header><section class="view" id="view"></section></div></div>
      <nav class="bnav" id="bnav"></nav><div class="modal hidden" id="modal"><div class="mc" id="mc"></div></div><div class="toast" id="toast"></div>
      <script src="/demo-engine.js"></script></body></html>`);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}
async function loadAt(browser, iso) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((i) => {
    const R = Date;
    class F extends R { constructor(...a) { if (a.length === 0) super(i); else super(...a); } static now() { return new R(i).getTime(); } }
    window.Date = F;
  }, iso);
  await page.goto('http://127.0.0.1:' + PORT + '/');
  await page.waitForFunction(() => typeof CYCLES !== 'undefined' && typeof render === 'function');
  return { page, errs };
}

// Pins ONE past working day of the real cycle to a late-with-grace-used-up
// day (gs = grace shift) or a plain late day (gs=false), via getDays.
const PIN = (gs) => {
  const orig = window.getDays;
  window.__pinDs = null;
  window.getDays = function (id, ck) {
    const days = orig(id, ck);
    const d = days.find((x) => x.inM != null && !['WO', 'H', 'L', 'F'].includes(x.status) && pd(x.date) < TODAY);
    if (d) {
      window.__pinDs = d.date;
      Object.assign(d, { late: true, lateMin: 22, grace: false, lateMark: false, status: 'HD', gs, note: '', hrs: 4.5 });
    }
    return days;
  };
};

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('A1 - Grace vs Late mutual exclusion (ESS, real demo-engine.js)');
    // ---- grace shift (HO1 default) with a grace-used-up late day ----
    {
      const { page, errs } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      await page.evaluate(PIN, true);
      const r = await page.evaluate(() => {
        const e = emp(ME), days = getDays(ME), s = summ(days), w = wkShift(ME);
        const ins = insights(days, s, e).join('');
        const d = days.find((x) => x.date === window.__pinDs);
        const row = dayRow(d, false);
        dayME(d.date);
        const sheet = document.querySelector('#mc').innerText;
        S.attF = 'late';
        const tbl = String(V.attendance());
        const kpi = lateKpi(s);
        return { gsShift: w.graceDays, ins, late: s.late, lateAny: s.lateAny, row, sheet, tbl, kpi, d: { gs: d.gs } };
      });
      check('HO1 really is a grace shift (graceDays > 0) and the pinned day carries gs=true', r.gsShift > 0 && r.d.gs === true);
      check('summ(): grace-shift late days are NOT counted as "late" (late=0) but ARE kept in lateAny for punctuality', r.late === 0 && r.lateAny >= 1);
      check('Smart insights on a grace shift: Grace card present, NO "Late N this cycle" card (never both)', /Grace used \d+ of \d+ this cycle/.test(r.ins) && !/Late \d+ this cycle/.test(r.ins));
      check('Action-needed/day row on a grace shift says "Half Day (grace used up)", never "Late → HD"', /Half Day \(grace used up\)/.test(r.row) && !/Late → HD/.test(r.row));
      check('Day sheet on a grace shift: row label is "Grace" with "Half Day (grace used up)", no "Late IN" text', /Half Day \(grace used up\)/.test(r.sheet) && !/Late IN/.test(r.sheet));
      check('Attendance list "late" filter on a grace shift: every late row says "Half Day (grace used up)", never "Late → HD"', /Half Day \(grace used up\)/.test(r.tbl) && !/Late → HD/.test(r.tbl));
      check('Late KPI card on a grace shift is the Grace card (shows Grace used), not a Late counter', r.kpi[0] === 'Grace used');
      check('no page errors (grace shift)', errs.length === 0);
      await page.close();
    }
    // ---- no-grace shift (SALES) with a plain late day ----
    {
      const { page, errs } = await loadAt(browser, '2026-12-18T10:00:00+05:30');
      await page.evaluate(() => { RV[0].ASG['ALC1042'] = { grp: 'SALES' }; });
      await page.evaluate(PIN, false);
      const r = await page.evaluate(() => {
        const e = emp(ME), days = getDays(ME), s = summ(days), w = wkShift(ME);
        const ins = insights(days, s, e).join('');
        const d = days.find((x) => x.date === window.__pinDs);
        return { graceDays: w.graceDays, ins, late: s.late, row: dayRow(d, false), d: { gs: d.gs } };
      });
      check('SALES really is a no-grace shift and the pinned day carries gs=false', r.graceDays === 0 && r.d.gs === false);
      check('summ(): a no-grace-shift late day IS counted as late', r.late >= 1);
      check('Smart insights on a site/no-grace shift: "Late N this cycle" present, NO Grace card', /Late \d+ this cycle/.test(r.ins) && !/Grace used/.test(r.ins));
      check('day row on a no-grace shift keeps "Late → HD", never "grace used up"', /Late → HD/.test(r.row) && !/grace used up/.test(r.row));
      check('no page errors (site shift)', errs.length === 0);
      await page.close();
    }
  } finally { await browser.close(); server.close(); }

  console.log('A1 - server engine (real attendanceEngine.summ / overviewService)');
  const eng = require('../src/attendancePayroll/attendanceEngine');
  const sm = eng.summ('X', [
    { status: 'HD', late: true, gs: true, lateMin: 20, date: '2026-12-01' },
    { status: 'P', late: true, gs: false, lateMin: 10, date: '2026-12-02' },
    { status: 'P', late: false, date: '2026-12-03', work: 9 }
  ], null);
  check('server summ: late counts only non-grace-shift days (1 of 2)', sm.late === 1 && sm.lateMin === 10);
  check('server summ: lateAny keeps both, so punctuality still penalises the grace-shift late day', sm.lateAny === 2);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'attendancePayroll', 'overviewService.js'), 'utf8');
  check('overview "late today" excludes grace-shift days', /late: Boolean\(day\.late && !day\.gs\)/.test(src));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
