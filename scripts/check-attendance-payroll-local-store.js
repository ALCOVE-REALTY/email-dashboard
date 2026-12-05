// Attendance & Payroll (WI) - local file-based test store (your own
// direct instruction: no Upstash/external Redis for local manual
// testing). Verifies:
//   1. AP_LOCAL_STORE unset -> apStore.getClient() behaves BYTE-IDENTICAL
//      to the old inline-per-file logic every ap_*Service.js used to have
//      (null when KV is unconfigured, a real @upstash/redis Redis client
//      when it is) - production/live behavior is untouched.
//   2. AP_LOCAL_STORE=1 -> a JSON-file-backed client with the same
//      get/set/del/sadd/srem/smembers/mget/incr surface, persisted to
//      disk across process restarts (not just in-memory for one client).
//   3. A real ap_*Service (apHolidaysService) round-trips correctly
//      end-to-end through the local store.
//   4. The pre-existing, SHARED SUBH/WI data files this feature must
//      never touch (src/aiAssistant/holidaysService.js,
//      src/aiAssistant/attendanceRequestService.js) do NOT import
//      apStore.js at all - AP_LOCAL_STORE has zero effect on them.
//   5. The console banner prints once at module load when enabled, never
//      when disabled.
// Fully deterministic, zero real Sheets/Drive/WhatsApp calls. Run with
// `node scripts/check-attendance-payroll-local-store.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Redis } = require('@upstash/redis');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

const REPO_ROOT = path.join(__dirname, '..');
const STORE_FILE = path.join(REPO_ROOT, '.local-store', 'attendance-test', 'store.json');

// Don't clobber any real manual-testing data the user may have in the
// local store file - snapshot it, restore it when this suite exits.
const hadExistingStoreFile = fs.existsSync(STORE_FILE);
const existingStoreContent = hadExistingStoreFile ? fs.readFileSync(STORE_FILE, 'utf8') : null;
function restoreStoreFile() {
  try {
    if (hadExistingStoreFile) fs.writeFileSync(STORE_FILE, existingStoreContent, 'utf8');
    else if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE);
  } catch (err) { /* best-effort cleanup */ }
}
// Start each run from a clean slate so assertions are deterministic.
try { if (fs.existsSync(STORE_FILE)) fs.unlinkSync(STORE_FILE); } catch (err) {}

const ORIGINAL_ENV = {
  AP_LOCAL_STORE: process.env.AP_LOCAL_STORE,
  KV_REST_API_URL: process.env.KV_REST_API_URL,
  KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN
};
function restoreEnv() {
  for (const k of Object.keys(ORIGINAL_ENV)) {
    if (ORIGINAL_ENV[k] === undefined) delete process.env[k];
    else process.env[k] = ORIGINAL_ENV[k];
  }
}

async function main() {
  const apStore = require('../src/attendancePayroll/apStore');

  // ---- 1. AP_LOCAL_STORE unset -> real-client / null path, unchanged ----
  delete process.env.AP_LOCAL_STORE;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  check('AP_LOCAL_STORE unset + no KV env -> getClient() returns null (same as every pre-existing ap_*Service.js did)', apStore.getClient() === null);
  check('isLocalStoreEnabled() is false when AP_LOCAL_STORE is unset', apStore.isLocalStoreEnabled() === false);

  process.env.KV_REST_API_URL = 'https://fake-kv.example.com';
  process.env.KV_REST_API_TOKEN = 'fake-token-not-used';
  const realClient = apStore.getClient();
  check('AP_LOCAL_STORE unset + KV env present -> getClient() returns a real @upstash/redis Redis client (not the local file store)', realClient instanceof Redis);
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;

  // ---- 2. AP_LOCAL_STORE=1 -> file-backed client, full CRUD surface ----
  process.env.AP_LOCAL_STORE = '1';
  check('isLocalStoreEnabled() is true when AP_LOCAL_STORE=1', apStore.isLocalStoreEnabled() === true);
  const local = apStore.getClient();
  check('AP_LOCAL_STORE=1 -> getClient() does NOT return a real Redis client', !(local instanceof Redis));

  await checkAsync('local store: get() on a missing key returns null', async () => (await local.get('nope:1')) === null);
  await checkAsync('local store: set()+get() round-trips a string value', async () => { await local.set('k:1', JSON.stringify({ a: 1 })); return (await local.get('k:1')) === JSON.stringify({ a: 1 }); });
  await checkAsync('local store: sadd()+smembers() round-trips set members', async () => { await local.sadd('ids', 'x'); await local.sadd('ids', 'y'); const m = await local.smembers('ids'); return m.includes('x') && m.includes('y') && m.length === 2; });
  await checkAsync('local store: sadd() is idempotent (no duplicate members)', async () => { await local.sadd('ids', 'x'); return (await local.smembers('ids')).length === 2; });
  await checkAsync('local store: mget() returns values in key order, null for missing', async () => { const r = await local.mget('k:1', 'nope:2'); return r[0] === JSON.stringify({ a: 1 }) && r[1] === null; });
  await checkAsync('local store: incr() starts at 1 and increments', async () => { const a = await local.incr('counter'); const b = await local.incr('counter'); return a === 1 && b === 2; });
  await checkAsync('local store: srem() removes a member', async () => { await local.srem('ids', 'x'); const m = await local.smembers('ids'); return !m.includes('x') && m.includes('y'); });
  await checkAsync('local store: del() removes a key', async () => { await local.del('k:1'); return (await local.get('k:1')) === null; });
  await checkAsync('local store: set() with {ex} seconds expires the key', async () => {
    await local.set('short-lived', 'v', { ex: -1 }); // already-expired by the time we read it
    return (await local.get('short-lived')) === null;
  });

  check('local store writes to the gitignored .local-store/attendance-test/store.json file on disk', fs.existsSync(STORE_FILE));

  // ---- 3. Persistence across a fresh module instance (simulated restart) ----
  await local.set('persisted-key', 'still-here');
  delete require.cache[require.resolve('../src/attendancePayroll/apStore')];
  const apStoreReloaded = require('../src/attendancePayroll/apStore');
  const reloadedClient = apStoreReloaded.getClient();
  await checkAsync('local store data survives a fresh require() (disk-backed, not just in-memory for one client instance)', async () => (await reloadedClient.get('persisted-key')) === 'still-here');

  // ---- 4. A real ap_*Service round-trips end-to-end through the local store ----
  delete require.cache[require.resolve('../src/attendancePayroll/apHolidaysService')];
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
  const testDate = '2031-05-17'; // far-future date, never in a closed pay cycle
  await checkAsync('apHolidaysService.upsertHoliday() succeeds against the local store', async () => {
    const r = await apHolidaysService.upsertHoliday({ date: testDate, name: 'Local Store Test Holiday', type: 'Company', by: 'test-suite' });
    return r.ok === true;
  });
  await checkAsync('apHolidaysService.listHolidays() finds the record just written, via the local store', async () => {
    const list = await apHolidaysService.listHolidays();
    return list.some((h) => h.date === testDate && h.name === 'Local Store Test Holiday');
  });
  await checkAsync('apHolidaysService.isHoliday() reads it back correctly', async () => await apHolidaysService.isHoliday(testDate) === true);
  await checkAsync('apHolidaysService.deleteHoliday() removes it from the local store', async () => {
    const r = await apHolidaysService.deleteHoliday(testDate, 'test-suite');
    return r.ok === true && (await apHolidaysService.isHoliday(testDate)) === false;
  });

  // ---- 5. Pre-existing SUBH/WI shared files are untouched by this feature ----
  const subhHolidaysSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'aiAssistant', 'holidaysService.js'), 'utf8');
  check('src/aiAssistant/holidaysService.js (SUBH\'s own existing holiday store) does not import apStore.js', !subhHolidaysSrc.includes('apStore'));
  const attendanceReqSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'aiAssistant', 'attendanceRequestService.js'), 'utf8');
  check('src/aiAssistant/attendanceRequestService.js (pre-existing WI store) does not import apStore.js', !attendanceReqSrc.includes('apStore'));
  const settingsAuditSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'aiAssistant', 'settingsAuditLog.js'), 'utf8');
  check('src/aiAssistant/settingsAuditLog.js (shared audit helper) does not import apStore.js - audit trail intentionally stays on the real store even under AP_LOCAL_STORE=1', !settingsAuditSrc.includes('apStore'));

  restoreEnv();

  // ---- 6. Console banner: printed once when enabled, never when disabled ----
  // Build each child's env explicitly rather than inheriting process.env -
  // the developer's own .env may permanently set AP_LOCAL_STORE=1 for
  // manual testing, and that must not leak into the "disabled" case here.
  const enabledEnv = Object.assign({}, process.env, { AP_LOCAL_STORE: '1' });
  const enabledOut = execFileSync(process.execPath, ['-e', "require('./src/attendancePayroll/apStore');"], { cwd: REPO_ROOT, encoding: 'utf8', env: enabledEnv });
  const bannerCount = (enabledOut.match(/Attendance & Payroll: LOCAL TEST STORE in use/g) || []).length;
  check('console banner prints exactly once at module load when AP_LOCAL_STORE=1', bannerCount === 1);

  const disabledEnv = Object.assign({}, process.env);
  delete disabledEnv.AP_LOCAL_STORE;
  const disabledOut = execFileSync(process.execPath, ['-e', "require('./src/attendancePayroll/apStore');"], { cwd: REPO_ROOT, encoding: 'utf8', env: disabledEnv });
  check('console banner never prints when AP_LOCAL_STORE is unset', !disabledOut.includes('LOCAL TEST STORE in use'));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); }
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { restoreEnv(); restoreStoreFile(); process.exit(fail ? 1 : 0); });
