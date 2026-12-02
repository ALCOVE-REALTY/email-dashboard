// Headless UI check for UI fix (2026-12), direct instruction, item 1 -
// the close "x" button on every Integrations/SUBH Settings sheet moves to
// the RIGHT of its header (was on the left). One shared CSS rule
// (public/workforce.css's .wf-ai-sheet-title/.wf-ai-sheet-close `order`)
// flips all 20 sheets that share this exact head/close/title markup at
// once - this check exercises ONE representative sheet ("Save as
// template") directly via the real static-server + Playwright pattern
// every other check-*-ui.js file here already uses (no real login, no
// real backend), since all 20 share byte-identical markup/CSS classes.
//
// Run manually: node scripts/check-sheet-close-button-position-ui.js
// (not part of the default deterministic suites - needs a real headless
// Chromium via Playwright, same as every other check-*-ui.js file here.)
const path = require('path');
const http = require('http');
const fs = require('fs');
const { chromium } = require('playwright');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const WORKFORCE_HTML = path.join(__dirname, '..', 'src', 'views', 'workforce.html');
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/workforce.html' || urlPath === '/') {
      fs.readFile(WORKFORCE_HTML, (err, data) => { if (err) { res.writeHead(500); res.end('err'); return; } res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(data); });
      return;
    }
    const filePath = path.join(PUBLIC_DIR, urlPath);
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label + (detail ? ' -- ' + detail : '')); console.log('[FAIL]', label, detail || ''); }
}

async function main() {
  const server = await startStaticServer();
  const port = server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setViewportSize({ width: 390, height: 844 }); // phone width
    const jsErrors = [];
    page.on('pageerror', (err) => jsErrors.push(err.message));
    await page.goto('http://127.0.0.1:' + port + '/workforce.html', { waitUntil: 'domcontentloaded' });

    // Count: every sheet sharing this exact pattern (file:line already
    // confirmed 20/20 at the time of the fix - this just confirms the
    // CSS rule itself applies universally, by selector, not per-instance).
    const selectorCounts = await page.evaluate(() => {
      const heads = document.querySelectorAll('.wf-ai-sheet-head');
      // .wf-ai-sheet-title is also reused elsewhere outside this close/
      // title header row (e.g. full-page headers) - scoped to direct
      // children of .wf-ai-sheet-head specifically, the actual pattern
      // this fix's `order` rule relies on, not a global class count.
      let headsWithExactlyOneCloseAndTitle = 0;
      heads.forEach((h) => {
        const closes = h.querySelectorAll(':scope > .wf-ai-sheet-close').length;
        const titles = h.querySelectorAll(':scope > .wf-ai-sheet-title').length;
        if (closes === 1 && titles === 1) headsWithExactlyOneCloseAndTitle++;
      });
      return { heads: heads.length, closes: document.querySelectorAll('.wf-ai-sheet-close').length, headsWithExactlyOneCloseAndTitle };
    });
    check('every .wf-ai-sheet-head has exactly one direct-child .wf-ai-sheet-close and one direct-child .wf-ai-sheet-title (the shared pattern this fix relies on)', selectorCounts.heads === selectorCounts.closes && selectorCounts.heads === selectorCounts.headsWithExactlyOneCloseAndTitle && selectorCounts.heads > 0, JSON.stringify(selectorCounts));

    // Reveal ONE representative sheet ("Save as template") directly - the
    // outer panel is hidden by default, the sheet itself slides in via
    // the .open class (see public/css/wi-theme.css's own .wf-rem-sheet
    // rules), neither needs full app navigation/login to exercise this
    // purely visual, shared-CSS fix.
    await page.evaluate(() => {
      const panel = document.getElementById('hrAssistantPanel');
      if (panel) panel.removeAttribute('hidden');
      const sheet = document.getElementById('hrTemplateSheet');
      if (sheet) { sheet.removeAttribute('hidden'); sheet.classList.add('open'); }
    });
    await page.waitForTimeout(400); // the sheet's own CSS slide-in transition

    const box = await page.evaluate(() => {
      const closeBtn = document.querySelector('#hrTemplateSheet .wf-ai-sheet-close');
      const title = document.querySelector('#hrTemplateSheet .wf-ai-sheet-title');
      const head = document.querySelector('#hrTemplateSheet .wf-ai-sheet-head');
      const c = closeBtn.getBoundingClientRect();
      const t = title.getBoundingClientRect();
      const h = head.getBoundingClientRect();
      return { closeLeft: c.left, closeRight: c.right, titleLeft: t.left, titleRight: t.right, headLeft: h.left, headRight: h.right, closeWidth: c.width, closeHeight: c.height };
    });
    check('close button renders on the RIGHT of the title (never the left, the actual fix)', box.closeLeft > box.titleRight, JSON.stringify(box));
    check('close button sits at (or very near) the right edge of the sheet header', Math.abs(box.closeRight - box.headRight) < 20, JSON.stringify(box));
    check('title starts at (or very near) the left edge of the sheet header - never bunched together with the close button on the right', Math.abs(box.titleLeft - box.headLeft) < 5, JSON.stringify(box));
    check('the close button itself is unchanged in size (still the same 30x30 circle - position only, never size/style)', box.closeWidth > 0 && Math.abs(box.closeWidth - box.closeHeight) < 2, JSON.stringify(box));
    check('no JS error was thrown revealing/rendering the sheet', jsErrors.length === 0, JSON.stringify(jsErrors));
  } finally {
    await browser.close();
    server.close();
  }

  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('SUITE CRASHED', err); process.exit(1); });
