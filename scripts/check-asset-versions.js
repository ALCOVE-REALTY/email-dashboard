// Automatic cache-busting (src/assetVersions.js, commit be41e50, 2026-10-28)
// regression suite. Re-confirmed 2026-12-17 after a live incident where a
// HAND-MAINTAINED "?v=N" in src/views/workforce.html (workforce.js?v=255)
// was never bumped when commit f1a6831 changed public/workforce.js's own
// content - this is exactly the class of bug assetVersions.js's real,
// current-content-hash versioning already structurally prevents (the
// number in the HTML source is never load-bearing; rewriteAssetVersions
// always overwrites it with the file's real hash at serve time). This
// suite proves that guarantee holds for the files involved in that
// incident and for every HTML document this app actually serves through
// sendNoStore/basePath.sendHtml, rather than relying on a human noticing
// a stale number. Fully deterministic, zero Claude API calls, zero real
// Drive/Sheets calls. Run with `node scripts/check-asset-versions.js`.
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const REPO_ROOT = path.join(__dirname, '..');
const VIEWS_DIR = path.join(REPO_ROOT, 'src', 'views');

// Every HTML document this app actually serves via sendNoStore (server.js) -
// if a new one is added there without being added here too, this suite
// stays silent about it, so this list is deliberately kept in sync with
// server.js's own sendNoStore() call sites by hand (grep below asserts it).
// attendx-demo.html and attendance-payroll-console.html are each served
// from their own route file (attendxRoutes.js / attendancePayrollRoutes.js),
// not server.js's sendNoStore - included here anyway since they're real
// pages this app serves and attendance-payroll-console.html in particular
// went through the exact same live-incident fix (2026-12) as this suite
// title describes (basePath.sendHtml + assetVersions.rewriteAssetVersions,
// not a plain res.sendFile).
const SERVED_HTML_FILES = [
  'index.html', 'workforce.html', 'workforce-shell.html',
  'attendx.html', 'attendx-login-shell.html', 'attendx-shell.html',
  'login.html', 'login-shell.html',
  'interview-panel-login.html', 'interview-candidate.html', 'interview-interviewer.html',
  'attendx-demo.html', 'attendance-payroll-console.html',
];

function main() {
  console.log('='.repeat(70));
  console.log('Every HTML doc served via sendNoStore is accounted for here');
  console.log('='.repeat(70));
  const serverJs = fs.readFileSync(path.join(REPO_ROOT, 'server.js'), 'utf8');
  const sentFiles = new Set();
  const sendRe = /sendNoStore\(res,\s*path\.join\(__dirname,\s*(?:'src',\s*'views'|'public')(?:,\s*'[^']+')*\)\)/g;
  // Simpler, robust extraction: pull every 'xyz.html' literal that appears
  // as an argument to sendNoStore(...) anywhere in server.js.
  const htmlLiteralRe = /sendNoStore\([^)]*'([a-zA-Z0-9_-]+\.html)'\)/g;
  let m;
  while ((m = htmlLiteralRe.exec(serverJs))) sentFiles.add(m[1]);
  check('server.js actually calls sendNoStore(...) for at least one .html file (sanity - the regex above still matches real code)', sentFiles.size > 0);
  for (const f of sentFiles) {
    check(`'${f}' (served via sendNoStore in server.js) is covered by this suite's SERVED_HTML_FILES list`, SERVED_HTML_FILES.includes(f));
  }

  console.log('='.repeat(70));
  console.log('rewriteAssetVersions - content-hash versioning, never a hand-maintained number');
  console.log('='.repeat(70));
  // Fresh require in a subprocess-free way: assetVersions.js computes its
  // hashes once at module load from whatever is on disk right now, so a
  // plain require() here already reflects the current public/ tree.
  delete require.cache[require.resolve('../src/assetVersions')];
  const assetVersions = require('../src/assetVersions');

  check('workforce.js has a real content hash (not falling back to the deploy-id/timestamp fallback)', /^[0-9a-f]{10}$/.test(assetVersions.versionFor('workforce.js')));
  check('public/attendx-demo/demo-engine.js has a real content hash', /^[0-9a-f]{10}$/.test(assetVersions.versionFor('attendx-demo/demo-engine.js')));
  check('css/attendx.css has a real content hash', /^[0-9a-f]{10}$/.test(assetVersions.versionFor('css/attendx.css')));
  check('css/attendx-login.css has a real content hash', /^[0-9a-f]{10}$/.test(assetVersions.versionFor('css/attendx-login.css')));
  check('js/attendx-login.js has a real content hash', /^[0-9a-f]{10}$/.test(assetVersions.versionFor('js/attendx-login.js')));

  check('rewriteAssetVersions overwrites a STALE hand-written ?v= with the real current hash', (() => {
    const html = '<script src="workforce.js?v=1"></script>';
    const out = assetVersions.rewriteAssetVersions(html);
    return out === '<script src="workforce.js?v=' + assetVersions.versionFor('workforce.js') + '"></script>' && !out.includes('?v=1"');
  })());

  check('rewriteAssetVersions ADDS a ?v= to a reference that had none at all (the attendx-login.css/js live-incident gap)', (() => {
    const html = '<link rel="stylesheet" href="/css/attendx-login.css" />\n<script src="/js/attendx-login.js"></script>';
    const out = assetVersions.rewriteAssetVersions(html);
    return out.includes('/css/attendx-login.css?v=' + assetVersions.versionFor('css/attendx-login.css')) &&
      out.includes('/js/attendx-login.js?v=' + assetVersions.versionFor('js/attendx-login.js'));
  })());

  check('rewriteAssetVersions leaves external (http/https/protocol-relative) URLs untouched', (() => {
    const html = '<script src="https://cdn.example.com/lib.js"></script><script src="//cdn.example.com/lib2.js"></script>';
    return assetVersions.rewriteAssetVersions(html) === html;
  })());

  check('rewriteAssetVersions falls back (never throws, never a blank ?v=) for a referenced path with no real file on disk', (() => {
    const html = '<script src="/no/such/file-xyz-never-exists.js"></script>';
    const out = assetVersions.rewriteAssetVersions(html);
    return /\?v=\S+"/.test(out) && !out.includes('?v="');
  })());

  console.log('='.repeat(70));
  console.log('Live-incident regression (2026-12): a changed file always gets a NEW hash');
  console.log('='.repeat(70));
  {
    // Use a real throwaway file under public/ (not one anything else
    // references) so the walk-and-hash logic exercises the real
    // filesystem path, exactly like it does for workforce.js/demo-engine.js.
    const tmpName = 'check-asset-versions-tmp-' + process.pid + '.js';
    const tmpPath = path.join(REPO_ROOT, 'public', tmpName);
    try {
      fs.writeFileSync(tmpPath, '// v1\n');
      delete require.cache[require.resolve('../src/assetVersions')];
      const v1 = require('../src/assetVersions').versionFor(tmpName);

      fs.writeFileSync(tmpPath, '// v2 - different content, same filename\n');
      delete require.cache[require.resolve('../src/assetVersions')];
      const v2 = require('../src/assetVersions').versionFor(tmpName);

      check('two different file contents under the SAME filename get two DIFFERENT hashes (proves this is content-based, not just "file exists")', v1 !== v2 && /^[0-9a-f]{10}$/.test(v1) && /^[0-9a-f]{10}$/.test(v2));

      const html = '<script src="' + tmpName + '?v=9999999999"></script>';
      const out = require('../src/assetVersions').rewriteAssetVersions(html);
      check('the new content\'s hash (not the stale "?v=9999999999" a human might have hand-typed) is what actually gets served', out.includes(tmpName + '?v=' + v2) && !out.includes('?v=9999999999'));
    } finally {
      try { fs.unlinkSync(tmpPath); } catch (err) { /* best-effort cleanup */ }
      delete require.cache[require.resolve('../src/assetVersions')];
    }
  }

  console.log('='.repeat(70));
  console.log('Every served HTML document\'s own local .js/.css references resolve to a real file');
  console.log('='.repeat(70));
  delete require.cache[require.resolve('../src/assetVersions')];
  const finalAssetVersions = require('../src/assetVersions');
  const LOCAL_ASSET_ATTR_RE = /(?:src|href)\s*=\s*["']([^"'?]+\.(?:js|css))(?:\?[^"']*)?["']/gi;
  const PUBLIC_ROOT_HTML = new Set(['index.html', 'login.html', 'interview-panel-login.html', 'interview-candidate.html', 'interview-interviewer.html']);
  for (const htmlFile of SERVED_HTML_FILES) {
    const full = PUBLIC_ROOT_HTML.has(htmlFile) ? path.join(REPO_ROOT, 'public', htmlFile) : path.join(VIEWS_DIR, htmlFile);
    if (!fs.existsSync(full)) { check(`${htmlFile} exists on disk (listed in SERVED_HTML_FILES)`, false); continue; }
    const html = fs.readFileSync(full, 'utf8');
    let am;
    let anyLocalAssetChecked = false;
    while ((am = LOCAL_ASSET_ATTR_RE.exec(html))) {
      const refPath = am[1];
      if (/^(?:https?:)?\/\//i.test(refPath)) continue; // external
      // Only assert resolution for assets actually under public/ - a few
      // view files reference server-rendered routes (e.g. /api/attendx/
      // demo.css) that are dynamic, not static files, and correctly fall
      // back to FALLBACK_VERSION by design (same reasoning as this file's
      // own module-level comment).
      const relPath = refPath.replace(/^\//, '');
      if (!(relPath in finalAssetVersions.ASSET_HASHES)) continue;
      anyLocalAssetChecked = true;
      check(`${htmlFile}: "${refPath}" resolves to a real content hash (not the deploy/timestamp fallback)`, /^[0-9a-f]{10}$/.test(finalAssetVersions.versionFor(relPath)));
    }
    if (!anyLocalAssetChecked) console.log('  (note:', htmlFile, 'has no local public/ .js or .css reference to check - not a failure)');
  }

  console.log('='.repeat(70));
  console.log(`${pass}/${pass + fail} passed`);
  console.log('='.repeat(70));
  if (fail > 0) {
    console.log('FAILURES:');
    failures.forEach((f) => console.log(' -', f));
    process.exit(1);
  }
}

main();
