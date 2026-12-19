// AttendX PWA polish (2026-12, feature/ess-pwa-polish-2, item 1) - ONE-OFF
// icon preview generator, not part of the running app or any build step
// (same posture as the existing scripts/generate-attendx-push-icons.js,
// which this does NOT replace - that script's pngjs-composited logo icon
// remains the live public/attendx-demo/icons/icon-*.png today; THIS
// script produces the two NEW candidate designs the Owner asked to choose
// between, plus a side-by-side HTML comparison sheet).
//
// Renders via a real Chromium (Playwright, already a project dependency -
// see scripts/check-attendx-login-ui.js and friends) instead of hand-
// drawing pixels, specifically so every icon pixel comes from the SAME
// real CSS the sign-in page itself uses (public/css/attendx-login.css,
// linked unmodified) and the SAME self-hosted Inter font files - never a
// second, hand-approximated copy of the gradient/gold/font. Both options:
//   A - two-line wordmark: "Alcove" (white, smaller) / "AttendX" (bold,
//       the real --gold token), same gradient background as the sign-in
//       hero.
//   B (Owner's final choice, 2026-12) - "AX" monogram, "A" white (#fff,
//       same literal value the real brand's own .a rule uses) / "X" the
//       real --gold token, sized to read at 48px.
// Both are built from literal `#axLoginView .top`/`.brand`/`.a`/`span`
// classes (byte-identical background-gradient/color rules to the real
// sign-in screen) - only font-size/line-height/padding (layout, never
// color) are overridden inline per icon size, and the pop-in animation
// is disabled so the screenshot captures the settled end state.
//
// Maskable safe zone: every option's real content is kept within the
// inner ~70% of the square (30% total margin split evenly) - comfortably
// inside the W3C "maskable icon" spec's own inner-80%-diameter-circle
// safe zone (https://www.w3.org/TR/appmanifest/#icon-masks and
// https://web.dev/articles/maskable-icon), same conservative-headroom
// convention the existing push-icon generator already documented.
//
// Run with `node scripts/generate-attendx-pwa-icons-v2.js [outDir]`.
// Default outDir is this repo's own scratch temp dir (nothing here is
// committed - these are REVIEW artifacts for the Owner's icon choice,
// not production assets; once an option is chosen, see this file's own
// "SWAPPING IN THE CHOSEN OPTION" comment at the bottom for the two-line
// change that makes it live).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ATTENDX_HTML = path.join(ROOT, 'src', 'views', 'attendx.html');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const SIZES = [48, 72, 192, 512];
const isApplyMode = process.argv.some((a) => a.startsWith('--apply-placeholder'));
const OUT_DIR = (!isApplyMode && process.argv[2]) || path.join(require('os').tmpdir(), 'ax-icon-preview-' + Date.now());
if (!isApplyMode) fs.mkdirSync(OUT_DIR, { recursive: true });

function iconTemplate(opt, size) {
  // Font sizes scaled proportionally to the icon size, not fixed px -
  // layout-only, color/gradient come entirely from the real linked CSS.
  const fAttendx = Math.round(size * 0.22);
  const fAlcove = Math.round(size * 0.145);
  const fMono = Math.round(size * 0.44);
  const pad = Math.round(size * 0.15); // keeps content inside the inner ~70% safe zone
  // Owner's final decision (2026-12): Option B monogram, "A" white
  // (#fff - the SAME literal value the real sign-in brand's own .a{color:
  // #fff} rule uses; attendx-login.css never defines a --white custom
  // property to reference, so this matches how the production CSS itself
  // already treats white - a literal, not a second token), "X" the real
  // --gold token (var(--gold), never a hardcoded hex copy). Same font-
  // size/position/safe-zone as before - only the two letters' colors
  // changed, nothing resized or repositioned.
  const body = opt === 'B'
    ? `<span style="font-family:Inter,system-ui,sans-serif;font-weight:800;font-size:${fMono}px;letter-spacing:-.01em;line-height:1"><span style="color:#fff">A</span><span style="color:var(--gold)">X</span></span>`
    : `<div class="brand" style="padding-top:0;text-align:center">
         <h1 style="margin:0;line-height:1.08"><b class="a" style="display:block;font-size:${fAlcove}px;font-weight:700">Alcove</b><span style="display:block;font-size:${fAttendx}px;margin-top:${Math.round(size * 0.02)}px">AttendX</span></h1>
       </div>`;
  return `<!doctype html><html><head><meta charset="utf-8">
    <link rel="stylesheet" href="/css/attendx-login.css">
    <style>
      html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden}
      /* Pop-in animation disabled for icon rendering (a static screenshot
         must capture the settled end state, not mid-animation) - layout
         only, never a color override. */
      #axLoginView *{animation:none!important}
      #axLoginView{width:${size}px;height:${size}px}
      #axLoginView .top{min-height:${size}px;height:${size}px;width:${size}px;display:flex;align-items:center;justify-content:center;padding:${pad}px;box-sizing:border-box}
    </style></head>
    <body class="axl-on">
      <div id="axLoginView">
        <div class="top">${body}</div>
      </div>
    </body></html>`;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const urlPath = u.pathname;
    if (urlPath === '/icon-template.html') {
      res.setHeader('Content-Type', MIME['.html']);
      res.end(iconTemplate(u.searchParams.get('opt') || 'A', Number(u.searchParams.get('size')) || 192));
      return;
    }
    if (urlPath === '/attendx') {
      res.setHeader('Content-Type', MIME['.html']);
      res.end(fs.readFileSync(ATTENDX_HTML, 'utf8'));
      return;
    }
    if (urlPath === '/api/attendx/me') { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Not logged in', reason: 'none', message: null })); return; }
    if (urlPath === '/api/attendx/debug-flags') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ debugPunch: false })); return; }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found: ' + urlPath); return; }
      res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream');
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const ICONS_DIR = path.join(PUBLIC_DIR, 'attendx-demo', 'icons');
// Sizes the LIVE app actually references: 48/72/96/144/192/512 -
// pushService.js's buildWebManifest() manifest icons (see that file's own
// icons array); 180 - apple-touch-icon convention (iOS home-screen icon,
// no manifest entry needed); 32 - favicon. 96/144 added per the Owner's
// own final-icon-decision request (2026-12) for broader Android
// launcher-density coverage alongside the existing 48/72/192/512.
const PLACEHOLDER_SIZES = [32, 48, 72, 96, 144, 180, 192, 512];

// --apply-placeholder=A|B (default A) - writes DIRECTLY into the live
// public/attendx-demo/icons/ directory, overwriting the existing
// (generic Alcove logo) icon-48/72/192/512.png and adding icon-32.png/
// icon-180.png. This is the ONE placeholder option item 1's own task
// brief explicitly allows building the full pipeline against while the
// Owner's real choice between Option A and Option B is still pending -
// trivially re-run with the other letter once that choice comes back
// (see this file's own closing "SWAPPING IN THE CHOSEN OPTION" comment).
async function applyPlaceholder(opt) {
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    fs.mkdirSync(ICONS_DIR, { recursive: true });
    for (const size of PLACEHOLDER_SIZES) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      await page.goto(origin + '/icon-template.html?opt=' + opt + '&size=' + size);
      await page.waitForTimeout(150);
      const outPath = path.join(ICONS_DIR, 'icon-' + size + '.png');
      await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: size, height: size } });
      await page.close();
      console.log('[ok] wrote LIVE icon (placeholder, option ' + opt + '):', outPath);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

async function main() {
  const applyArg = process.argv.find((a) => a.startsWith('--apply-placeholder'));
  if (applyArg) {
    const opt = (applyArg.split('=')[1] || 'A').toUpperCase();
    await applyPlaceholder(opt === 'B' ? 'B' : 'A');
    return;
  }
  const server = await startServer();
  const port = server.address().port;
  const origin = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch();
  try {
    const manifest = {}; // { A: { 48: path, ... }, B: {...} }
    for (const opt of ['A', 'B']) {
      manifest[opt] = {};
      for (const size of SIZES) {
        const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
        await page.goto(origin + '/icon-template.html?opt=' + opt + '&size=' + size);
        await page.waitForTimeout(150); // font swap settle
        const outPath = path.join(OUT_DIR, 'icon-option-' + opt + '-' + size + '.png');
        await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: size, height: size } });
        manifest[opt][size] = outPath;
        await page.close();
        console.log('[ok] wrote', outPath);
      }
    }

    // Real sign-in screenshot, for direct color/font comparison next to
    // both options - same mobile viewport convention as every other
    // AttendX UI suite in this repo.
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', isMobile: true, hasTouch: true });
    await page.goto(origin + '/attendx');
    await page.waitForSelector('#axLoginView:not(.axl-pending) .phone', { state: 'visible' });
    await page.waitForTimeout(1200); // let the splash finish lifting + the sign-in entrance pop-in settle
    const signinPath = path.join(OUT_DIR, 'real-signin-screen.png');
    await page.screenshot({ path: signinPath });
    await page.close();
    console.log('[ok] wrote', signinPath);

    // Side-by-side HTML comparison sheet - every size, both options, next
    // to the real sign-in screen, for the Owner's own review.
    const rel = (p) => path.basename(p);
    let html = `<!doctype html><html><head><meta charset="utf-8"><title>AttendX icon options</title>
      <style>body{font-family:system-ui,sans-serif;background:#0b1626;color:#fff;padding:24px}
      h1{font-size:18px} h2{font-size:15px;margin-top:28px}
      .row{display:flex;gap:18px;align-items:flex-end;flex-wrap:wrap;margin:10px 0}
      .cell{text-align:center} .cell img{background:#000;display:block;margin:0 auto 6px;image-rendering:pixelated}
      .signin img{width:260px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.5)}
      .note{color:#9fb0c9;font-size:12px;max-width:640px}</style></head><body>
      <h1>AttendX PWA icon options (feature/ess-pwa-polish-2, item 1)</h1>
      <p class="note">Both options are rendered from the REAL sign-in CSS (public/css/attendx-login.css, unmodified) and the real self-hosted Inter font - only font-size/padding are scaled per icon size, never the color/gradient. Compare directly against the real sign-in screen on the right.</p>
      <div class="row">
        <div class="cell signin"><div>Real sign-in screen</div><img src="${rel(signinPath)}"></div>
      </div>
      <h2>Option A - two-line wordmark ("Alcove" white / "AttendX" gold)</h2>
      <div class="row">${SIZES.map((s) => `<div class="cell"><img src="${rel(manifest.A[s])}" width="${Math.max(s, 96)}" height="${Math.max(s, 96)}"><div>${s}px</div></div>`).join('')}</div>
      <h2>Option B - "AX" monogram (gold)</h2>
      <div class="row">${SIZES.map((s) => `<div class="cell"><img src="${rel(manifest.B[s])}" width="${Math.max(s, 96)}" height="${Math.max(s, 96)}"><div>${s}px</div></div>`).join('')}</div>
      </body></html>`;
    const sheetPath = path.join(OUT_DIR, 'index.html');
    fs.writeFileSync(sheetPath, html);
    console.log('\n[ok] comparison sheet: ' + sheetPath);
    console.log('[ok] all preview files in: ' + OUT_DIR);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => { console.error('FATAL', err); process.exit(1); });

// ---------------------------------------------------------------------
// SWAPPING IN THE CHOSEN OPTION (once the Owner picks A or B): this
// script only writes PREVIEW files above, never the live manifest icons.
// To make a choice live:
//   1. Re-run scripts/generate-attendx-push-icons.js's own compositing
//      approach (pngjs, already proven dependency-free in this repo) OR
//      re-run THIS script writing straight into public/attendx-demo/icons/
//      as icon-48.png/icon-72.png/icon-192.png/icon-512.png (the exact
//      filenames pushService.js's buildWebManifest() already references -
//      see that file's own icons array, item 2's commit).
//   2. Regenerate apple-touch-icon (180x180 - add to SIZES above) and
//      favicon.ico (16/32 multi-res) the same way, then wire
//      <link rel="apple-touch-icon"> + <link rel="icon"> into
//      src/views/attendx.html's own <head> (neither tag exists there yet -
//      only the manifest link does).
// No other code changes needed - pushService.buildWebManifest() and
// sw.js's own asset list already reference these exact filenames/sizes.
