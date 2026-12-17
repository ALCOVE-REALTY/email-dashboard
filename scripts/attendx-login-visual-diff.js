// AttendX sign-in - visual diff vs the design reference (REPORT ONLY, never
// part of the blocking gate: a pixel number depends on font rasterisation /
// GPU, same reasoning as check:perf). Screenshots the reference file
// (docs/attendance-payroll/design/attendx-login-demo.html) and the REAL page
// (src/views/attendx.html, /api/attendx/* mocked) at 390x844 in 4 states -
// step 1, "not registered" error, step 2, wrong OTP - and writes, per state,
// ref.png / real.png / diff.png / side-by-side.png plus summary.json.
// Infinite orb rotation and the text caret are frozen on BOTH pages so the
// frames are comparable; every other style is untouched.
// Usage: node scripts/attendx-login-visual-diff.js [outDir]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');

const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'attendx-login-visual'));
const ROOT = path.join(__dirname, '..');
const REF = path.join(ROOT, 'docs', 'attendance-payroll', 'design', 'attendx-login-demo.html');
const PUBLIC_DIR = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const FREEZE = '#axLoginView .orb,.orb{animation:none!important}*{caret-color:transparent!important}';

function startServer() {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    const file = u === '/attendx' ? path.join(ROOT, 'src', 'views', 'attendx.html') : u === '/reference' ? REF : path.join(PUBLIC_DIR, u);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'text/html; charset=utf-8' });
      res.end(data);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}
const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function settle(page) {
  await page.addStyleTag({ content: FREEZE });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

async function main() {
  const pixelmatch = (await import('pixelmatch')).default;
  fs.mkdirSync(OUT, { recursive: true });
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const ctxOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };

  // Reference page: drives its own demo logic (REG 9876543210 / CODE 123456).
  async function refShots() {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    await page.goto(origin + '/reference');
    const shots = {};
    await settle(page); shots.step1 = await page.screenshot();
    await page.fill('#mob', '9999999999'); await page.click('#sendBtn');
    await page.waitForSelector('#mErr.show'); await page.mouse.click(5, 5); await settle(page); shots.error = await page.screenshot();
    await page.fill('#mob', '9876543210'); await page.click('#sendBtn');
    await page.waitForFunction(() => !document.getElementById('s2').classList.contains('out-right'));
    await settle(page); shots.step2 = await page.screenshot();
    await page.locator('#otp input').nth(0).click(); await page.keyboard.type('111111');
    await page.waitForSelector('#oErr.show'); await settle(page); shots.wrongOtp = await page.screenshot();
    await ctx.close();
    return shots;
  }
  async function realShots() {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    await page.route('**/api/attendx/me', (r) => r.fulfill(json(401, { reason: 'none', message: null })));
    await page.route('**/api/attendx/auth/request-otp', (r) => {
      const b = JSON.parse(r.request().postData() || '{}');
      return r.fulfill(b.phone === '9876543210' ? json(200, { ok: true, maskedPhone: '+91 98XXX XX210', resendInSec: 30 }) : json(404, { ok: false, error: 'This mobile number is not registered in our HR records. Please contact HR.' }));
    });
    await page.route('**/api/attendx/auth/verify-otp', (r) => r.fulfill(json(400, { ok: false, code: 'wrong_otp', error: 'Incorrect OTP. 4 attempts left.', attemptsLeft: 4 })));
    await page.goto(origin + '/attendx');
    await page.waitForSelector('#axLoginView:not(.axl-pending) .phone');
    const shots = {};
    await settle(page); shots.step1 = await page.screenshot();
    await page.fill('#axlMob', '9999999999'); await page.click('#axlSendBtn');
    await page.waitForSelector('#axlMErr.show'); await page.mouse.click(5, 5); await settle(page); shots.error = await page.screenshot();
    await page.fill('#axlMob', '9876543210'); await page.click('#axlSendBtn');
    await page.waitForFunction(() => !document.getElementById('axlS2').classList.contains('out-right'));
    await settle(page); shots.step2 = await page.screenshot();
    await page.locator('#axlOtp input').nth(0).click(); await page.keyboard.type('111111');
    await page.waitForSelector('#axlOErr.show'); await settle(page); shots.wrongOtp = await page.screenshot();
    await ctx.close();
    return shots;
  }

  const ref = await refShots();
  const real = await realShots();
  const summary = {};
  for (const state of Object.keys(ref)) {
    const a = PNG.sync.read(ref[state]);
    const b = PNG.sync.read(real[state]);
    const { width, height } = a;
    const diff = new PNG({ width, height });
    const changed = pixelmatch(a.data, b.data, diff.data, width, height, { threshold: 0.1 });
    // Bounding boxes of changed rows, so the report can say WHERE.
    const rows = [];
    for (let y = 0; y < height; y++) {
      let any = false;
      for (let x = 0; x < width && !any; x++) { const i = (y * width + x) * 4; if (diff.data[i] === 255 && diff.data[i + 1] === 0) any = true; }
      if (any) { if (rows.length && rows[rows.length - 1][1] === y - 1) rows[rows.length - 1][1] = y; else rows.push([y, y]); }
    }
    const side = new PNG({ width: width * 3 + 20, height });
    side.data.fill(255);
    [a, b, diff].forEach((img, k) => PNG.bitblt(img, side, 0, 0, width, height, k * (width + 10), 0));
    const dir = path.join(OUT, state);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'ref.png'), ref[state]);
    fs.writeFileSync(path.join(dir, 'real.png'), real[state]);
    fs.writeFileSync(path.join(dir, 'diff.png'), PNG.sync.write(diff));
    fs.writeFileSync(path.join(dir, 'side-by-side.png'), PNG.sync.write(side));
    summary[state] = { changedPixels: changed, changedPercent: +(100 * changed / (width * height)).toFixed(3), changedRowBands: rows.map(([s, e]) => s + '-' + e) };
    console.log(state.padEnd(9), String(summary[state].changedPercent).padStart(7) + '%', 'rows', summary[state].changedRowBands.join(', ') || '(none)');
  }
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log('written to', OUT);
  await browser.close();
  server.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
