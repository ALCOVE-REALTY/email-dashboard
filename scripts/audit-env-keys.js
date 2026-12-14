// Attendance & Payroll go-live checklist B13 - parent `.env` / project
// `.env`/`.env.local`/`.env.example` key-sync + stale-key audit, before
// go-live. NEVER prints a credential value anywhere in its output - only
// key names and match/mismatch booleans (a value is read into memory only
// long enough to compare two values for equality; it is never logged,
// returned in a message, or written to a file).
//
// One-time manual cleanup helper (ROADMAP.md B13, "1-2 hrs", NOT a
// regression gate) - intentionally not registered in DETERMINISTIC_SUITES,
// same as scripts/mark-deploy.js / scripts/deploy-rollback.js /
// scripts/xeon-benchmark-face-pipeline.js (ops tooling you run by hand,
// not something that needs to stay green on every push).
//
// Usage: node scripts/audit-env-keys.js
const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const PARENT_ENV_PATH = path.join(REPO_ROOT, '..', '.env');
const PROJECT_ENV_PATH = path.join(REPO_ROOT, '.env');
const PROJECT_ENV_LOCAL_PATH = path.join(REPO_ROOT, '.env.local');
const PROJECT_ENV_EXAMPLE_PATH = path.join(REPO_ROOT, '.env.example');

// null = file does not exist (distinct from {} = exists but empty).
function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return dotenv.parse(fs.readFileSync(filePath));
  } catch (err) {
    console.error('Failed to parse ' + filePath + ': ' + err.message);
    return {};
  }
}

// Vercel/Turbo build-environment variables only ever live in the parent
// .env's own deploy-time injection, never hand-synced into this project's
// own .env files - listed separately so section E's "parent-only" list
// isn't dominated by noise.
const PLATFORM_INJECTED_PREFIXES = ['VERCEL_', 'TURBO_', 'NX_'];
function isPlatformInjected(key) {
  return PLATFORM_INJECTED_PREFIXES.some((p) => key.startsWith(p)) || key === 'VERCEL' || key === 'HOSTNAME' || key === 'NODE_ENV';
}

// Every process.env.<NAME> reference across the app's own source - the "is
// this key actually used anywhere" ground truth for sections A/B/C below.
function findUsedEnvKeys() {
  const used = new Set();
  const files = [path.join(REPO_ROOT, 'server.js')];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); }
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  }
  ['src', 'scripts', 'public'].forEach((d) => walk(path.join(REPO_ROOT, d)));
  const re = /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(src))) used.add(m[1]);
  }
  return used;
}

function main() {
  const parentEnv = parseEnvFile(PARENT_ENV_PATH);
  const projectEnv = parseEnvFile(PROJECT_ENV_PATH);
  const projectEnvLocal = parseEnvFile(PROJECT_ENV_LOCAL_PATH);
  const projectEnvExample = parseEnvFile(PROJECT_ENV_EXAMPLE_PATH);

  if (parentEnv === null) { console.error('Parent .env not found at ' + PARENT_ENV_PATH + ' - nothing to compare.'); process.exit(1); return; }
  if (projectEnv === null) { console.error('Project .env not found at ' + PROJECT_ENV_PATH + '.'); process.exit(1); return; }

  const usedKeys = findUsedEnvKeys();
  const parentKeys = new Set(Object.keys(parentEnv));
  const projectKeys = new Set(Object.keys(projectEnv));
  const projectLocalKeys = new Set(Object.keys(projectEnvLocal || {}));
  const exampleKeys = new Set(Object.keys(projectEnvExample || {}));
  const projectAllKeys = new Set([...projectKeys, ...projectLocalKeys]);

  console.log('='.repeat(70));
  console.log('Env key audit (' + new Date().toISOString() + ') - key names and match/mismatch only, values are never read into this output.');
  console.log('='.repeat(70));

  const missingFromExample = [...usedKeys].filter((k) => !exampleKeys.has(k)).sort();
  console.log('\nA. Referenced in code but NOT documented in .env.example (' + missingFromExample.length + '):');
  missingFromExample.forEach((k) => console.log('  - ' + k));

  const staleExampleKeys = [...exampleKeys].filter((k) => !usedKeys.has(k)).sort();
  console.log('\nB. In .env.example but never referenced in code (' + staleExampleKeys.length + '):');
  staleExampleKeys.forEach((k) => console.log('  - ' + k));

  const staleProjectKeys = [...projectAllKeys].filter((k) => !usedKeys.has(k)).sort();
  console.log('\nC. In project .env/.env.local but never referenced in code (' + staleProjectKeys.length + ') - review before removing, a required library could still read one of these directly:');
  staleProjectKeys.forEach((k) => console.log('  - ' + k));

  // Runtime precedence: server.js loads .env.local FIRST, then .env -
  // dotenv.config() never overwrites an already-set process.env key, so
  // .env.local wins when a key is in both.
  const sharedKeys = [...projectAllKeys].filter((k) => parentKeys.has(k)).sort();
  console.log('\nD. Shared between project (.env/.env.local) and parent .env (' + sharedKeys.length + ') - value match reported as yes/no only, the value itself is never printed:');
  sharedKeys.forEach((k) => {
    const projVal = Object.prototype.hasOwnProperty.call(projectEnvLocal || {}, k) ? projectEnvLocal[k] : projectEnv[k];
    const match = projVal === parentEnv[k];
    console.log('  - ' + k + ': ' + (match ? 'MATCH' : 'DIFFERS'));
  });

  const parentOnly = [...parentKeys].filter((k) => !projectAllKeys.has(k) && !exampleKeys.has(k)).sort();
  const parentOnlyRelevant = parentOnly.filter((k) => !isPlatformInjected(k));
  const parentOnlyPlatform = parentOnly.filter(isPlatformInjected);
  console.log('\nE. In parent .env but not in any project file (' + parentOnlyRelevant.length + ') - informational only, the parent .env may intentionally serve other personal projects too, this is not by itself a "stale" verdict:');
  parentOnlyRelevant.forEach((k) => console.log('  - ' + k));
  console.log('\n   (+ ' + parentOnlyPlatform.length + ' platform/build-injected var(s) skipped as expected parent-only: ' + parentOnlyPlatform.join(', ') + ')');

  console.log('\n' + '='.repeat(70));
  console.log('Done - no credential values were printed above, only key names and match/mismatch booleans.');
}

main();
