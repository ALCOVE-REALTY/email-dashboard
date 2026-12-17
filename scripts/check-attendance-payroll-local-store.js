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
//   6. AP_LOCAL_STORE_PATH (2026-12, direct instruction - live grep via
//      the dev-login cookie technique found this suite's own CRUD writes
//      had left test fixtures in the REAL .local-store/attendance-test/
//      store.json file the live dev server also reads) - every CRUD
//      check in this suite now runs against its OWN throwaway file via
//      this override, never the real one; the real default path is only
//      ever read (never written) via a separate, clean child process,
//      and the real store.json's own mtime is proven unchanged by this
//      run at the very end.
// Fully deterministic, zero real Sheets/Drive/WhatsApp calls. Run with
// `node scripts/check-attendance-payroll-local-store.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const os = require('os');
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
// The REAL file the live dev server reads - this suite never writes to
// it any more (see TEST_STORE_PATH below); only read, to prove the
// default-path resolution still points here AND that its mtime never
// moves across this entire run.
const STORE_FILE = path.join(REPO_ROOT, '.local-store', 'attendance-test', 'store.json');
const realStoreExistedBefore = fs.existsSync(STORE_FILE);
const realStoreMtimeBefore = realStoreExistedBefore ? fs.statSync(STORE_FILE).mtimeMs : null;

// This suite's OWN throwaway file - every actual CRUD check below runs
// against this, via AP_LOCAL_STORE_PATH, never the real STORE_FILE.
const TEST_STORE_PATH = path.join(os.tmpdir(), 'ap-local-store-test-own-' + process.pid + '-' + Date.now() + '.json');
function cleanupTestStoreFile() {
  try { if (fs.existsSync(TEST_STORE_PATH)) fs.unlinkSync(TEST_STORE_PATH); } catch (err) { /* best-effort cleanup */ }
}

const ORIGINAL_ENV = {
  AP_LOCAL_STORE: process.env.AP_LOCAL_STORE,
  AP_LOCAL_STORE_PATH: process.env.AP_LOCAL_STORE_PATH,
  AP_LOCAL_STORE_TEST_GUARD: process.env.AP_LOCAL_STORE_TEST_GUARD,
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
  // AP_LOCAL_STORE_PATH + AP_LOCAL_STORE_TEST_GUARD redirect every write
  // below to TEST_STORE_PATH - the real STORE_FILE is never touched by
  // any of this (see the "default path" / mtime proof, part 8, below).
  process.env.AP_LOCAL_STORE = '1';
  process.env.AP_LOCAL_STORE_PATH = TEST_STORE_PATH;
  process.env.AP_LOCAL_STORE_TEST_GUARD = '1';
  check('isLocalStoreEnabled() is true when AP_LOCAL_STORE=1', apStore.isLocalStoreEnabled() === true);
  check('getLocalStorePath() resolves to this suite\'s own throwaway file when AP_LOCAL_STORE_PATH is set, never the real STORE_FILE', apStore.getLocalStorePath() === TEST_STORE_PATH);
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
  await checkAsync('local store: del() also clears a set under the same key name (matches real Redis DEL, which removes a key regardless of type)', async () => {
    await local.sadd('del-set-test', 'a', 'b');
    await local.del('del-set-test');
    const members = await local.smembers('del-set-test');
    return members.length === 0;
  });
  await checkAsync('local store: set() with {ex} seconds expires the key', async () => {
    await local.set('short-lived', 'v', { ex: -1 }); // already-expired by the time we read it
    return (await local.get('short-lived')) === null;
  });

  check('local store writes to this suite\'s own throwaway file on disk, never the real store.json', fs.existsSync(TEST_STORE_PATH));

  // ---- 2b. Active expiry sweep (2026-12) - an expired key is removed from
  // the ON-DISK file by the NEXT write, even if nothing ever reads that
  // specific key again (the real gap that left stale otp/onetime-code
  // entries behind before scripts/dev/ap-local-cleanup.js's one-time fix) ----
  await checkAsync('local store: an expired key with no further get() on it is still swept from disk by the next unrelated write', async () => {
    await local.set('stale-otp-like-key', 'v', { ex: -1 }); // expired already, never read again below
    await local.set('unrelated-key', 'triggers-a-persist'); // any other write should sweep it
    const raw = JSON.parse(fs.readFileSync(TEST_STORE_PATH, 'utf8'));
    return !Object.prototype.hasOwnProperty.call(raw.values, 'stale-otp-like-key');
  });
  await checkAsync('local store: a NOT-YET-expired key survives the same sweep', async () => {
    await local.set('still-valid-key', 'v', { ex: 3600 });
    await local.set('another-unrelated-key', 'triggers-a-persist-2');
    const raw = JSON.parse(fs.readFileSync(TEST_STORE_PATH, 'utf8'));
    return Object.prototype.hasOwnProperty.call(raw.values, 'still-valid-key');
  });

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

  // ---- 6. AP_LOCAL_STORE_TEST_GUARD refuses a test run with AP_LOCAL_STORE=1
  // but no path override, rather than silently falling back to the real
  // STORE_FILE - this is the structural guard itself, tested directly ----
  delete require.cache[require.resolve('../src/attendancePayroll/apStore')];
  process.env.AP_LOCAL_STORE = '1';
  process.env.AP_LOCAL_STORE_TEST_GUARD = '1';
  delete process.env.AP_LOCAL_STORE_PATH;
  const apStoreNoOverride = require('../src/attendancePayroll/apStore');
  check(
    'AP_LOCAL_STORE_TEST_GUARD=1 + no AP_LOCAL_STORE_PATH -> getClient() throws rather than falling back to the real store.json',
    (() => {
      try { apStoreNoOverride.getClient(); return false; }
      catch (err) { return /refusing to use the real/.test(err.message); }
    })()
  );
  check('the real store.json is untouched by the refused attempt above', !fs.existsSync(STORE_FILE) || fs.statSync(STORE_FILE).mtimeMs === realStoreMtimeBefore);
  restoreEnv();
  delete require.cache[require.resolve('../src/attendancePayroll/apStore')];

  // ---- 7. Console banner: printed once when enabled, never when disabled ----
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

  // ---- 8. The live dev server's own default path is unchanged by this fix,
  // and the real store.json was never written by this entire run - proven
  // via a clean child process (never this process's own apStore module,
  // which already has TEST_STORE_PATH burned into closures from section 2
  // above) with NEITHER override var set, exactly like a real `.env` with
  // only AP_LOCAL_STORE=1 (manual dev testing) would look ----
  const realPathEnv = Object.assign({}, process.env, { AP_LOCAL_STORE: '1' });
  delete realPathEnv.AP_LOCAL_STORE_PATH;
  delete realPathEnv.AP_LOCAL_STORE_TEST_GUARD;
  const realPathOut = execFileSync(
    process.execPath,
    ['-e', "console.log(require('./src/attendancePayroll/apStore').getLocalStorePath());"],
    { cwd: REPO_ROOT, encoding: 'utf8', env: realPathEnv }
  ).trim();
  check('with no override set (the real dev-server\'s own .env shape), getLocalStorePath() still resolves to the real .local-store/attendance-test/store.json - this fix changes nothing for the live server', realPathOut.endsWith(path.join('.local-store', 'attendance-test', 'store.json')));
  const realStoreExistsAfter = fs.existsSync(STORE_FILE);
  check(
    'the real store.json file is untouched by this entire suite run - same existence state and mtime before and after',
    realStoreExistsAfter === realStoreExistedBefore &&
    (!realStoreExistedBefore || fs.statSync(STORE_FILE).mtimeMs === realStoreMtimeBefore)
  );

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); }
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { restoreEnv(); cleanupTestStoreFile(); process.exit(fail ? 1 : 0); });
