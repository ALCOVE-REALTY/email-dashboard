// Fresh-checkout build check (2026-12, direct instruction - "porer theke
// commit-er age fresh checkout build check-ta gate-e rakho"). Live bug this
// guards against: commit 6f2b686 added faceTemplateService.js requiring
// faceRecognitionService.js/imageDecodeService.js, but neither those files
// nor their own further dependencies (modelIntegrityService.js, the worker
// pool) were ever `git add`-ed - the commit was broken on a fresh clone,
// even though every local test passed (the files sat right there on disk,
// untracked but present). Nothing short of actually diffing the tracked
// file set against what the code really requires would have caught this.
//
// Static analysis, not a real clone - fast, zero network/Docker needed.
// For every file `git ls-files` reports as tracked, parse its own relative
// `require('./x')`/`require('../x')` calls (bare/package requires are
// node_modules's job, not checked here - package.json/lockfile drift is a
// separate, already-handled concern) and resolve them exactly the way
// Node's own module resolver would (exact file, then each extension, then
// a directory's index file). A resolved target that exists on disk but is
// NOT in the tracked set would vanish on a real fresh clone - flagged as a
// failure, never a warning.
//
// Known, explicitly out of scope (static require-graph only): a file
// referenced only via a literal path string (fs.readFileSync, path.join to
// a models/ or docs/ asset) rather than require() - e.g. the ONNX model
// files and their SHA256SUMS. Those still need a human/reviewer check when
// adding a new non-JS asset dependency; this script does not claim to catch
// that class.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label + (detail ? ' -- ' + detail : '')); console.log('[FAIL]', label, detail || ''); }
}

const REPO_ROOT = path.join(__dirname, '..');
const JS_EXTENSIONS = ['', '.js', '.json', '/index.js', '/index.json'];
const REQUIRE_RE = /require\(\s*(['"])(\.[^'"]+)\1\s*\)/g;

function listTrackedFiles() {
  const out = execSync('git ls-files', { cwd: REPO_ROOT, encoding: 'utf8' });
  return new Set(out.split('\n').map((l) => l.trim()).filter(Boolean).map((p) => p.replace(/\\/g, '/')));
}

function resolveRelativeRequire(fromFileAbs, requireSpec) {
  const base = path.resolve(path.dirname(fromFileAbs), requireSpec);
  for (const ext of JS_EXTENSIONS) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null; // genuinely unresolvable (not this check's job to flag - Node itself would throw at require time, caught by every other suite already)
}

function findLocalRequires(fileAbs) {
  const text = fs.readFileSync(fileAbs, 'utf8');
  const specs = [];
  let m;
  REQUIRE_RE.lastIndex = 0;
  while ((m = REQUIRE_RE.exec(text))) specs.push(m[2]);
  return specs;
}

function toRepoRelative(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

function run() {
  const tracked = listTrackedFiles();
  const trackedJsFiles = Array.from(tracked).filter((p) => p.endsWith('.js') && !p.startsWith('.claude/'));
  check('git ls-files returned a non-trivial tracked file set', tracked.size > 100, 'tracked: ' + tracked.size);

  const missing = []; // { from, requireSpec, resolved }
  for (const relFile of trackedJsFiles) {
    const absFile = path.join(REPO_ROOT, relFile);
    let specs;
    try {
      specs = findLocalRequires(absFile);
    } catch (err) {
      continue; // unreadable (shouldn't happen for a tracked file) - not this check's concern
    }
    for (const spec of specs) {
      const resolvedAbs = resolveRelativeRequire(absFile, spec);
      if (!resolvedAbs) continue; // unresolvable on disk at all - a real break, but every other suite already fails loudly on this; not duplicated here
      const resolvedRel = toRepoRelative(resolvedAbs);
      if (!tracked.has(resolvedRel)) {
        missing.push({ from: relFile, requireSpec: spec, resolved: resolvedRel });
      }
    }
  }

  check(
    'every tracked .js file\'s own relative require() targets are themselves git-tracked (would survive a fresh clone)',
    missing.length === 0,
    missing.length ? missing.map((m) => `${m.from} requires '${m.requireSpec}' -> ${m.resolved} (NOT TRACKED)`).join('; ') : ''
  );
}

run();

console.log('='.repeat(70));
console.log(`${pass}/${pass + fail} passed`);
if (fail) {
  console.log('Failed checks:');
  failures.forEach((f) => console.log(' -', f));
}
console.log('='.repeat(70));
process.exit(fail ? 1 : 0);
