// Attendance & Payroll - go-live checklist item 3: scripts/ap-reset-
// transactional.js (backup-first, dry-run-default reset of the local dev
// file store). Verifies:
//   1. localStoreResetService.buildPlan() correctly classifies every known
//      transactional key prefix as CLEAR, and every known config key
//      prefix as KEEP.
//   2. applyPlan() removes only CLEAR keys, leaves KEEP keys' values intact.
//   3. resetLocalStore() with dryRun writes nothing at all (no backup, no
//      store-file change, no calibration-file change).
//   4. resetLocalStore() with dryRun:false writes a full, unmodified backup
//      first, then correctly strips only the CLEAR keys from the live
//      store file; backs up + removes the calibration CSV if present.
//   5. resetLocalStore() with no calibration file present is a safe no-op
//      for that part (no error, no backup file invented).
//   6. The CLI script (scripts/ap-reset-transactional.js) refuses (exit 1,
//      no file touched) without AP_LOCAL_STORE=1, and refuses (exit 1, no
//      file touched) when AP_KV_SQL_ENABLED=1 is also set.
//   7. The CLI script's default (no --yes) is a true dry run against a
//      throwaway file - the real store.json/calibration.csv are never
//      touched by this entire suite run (same mtime-proof convention as
//      check-attendance-payroll-local-store.js).
//   8. The CLI script with --yes performs a real reset against a throwaway
//      file and prints the backup path.
//   9. GET /api/attendance/local-store/reset (item C2, 2026-12) - the same
//      reset reachable as a live route: Owner-only, refuses without
//      AP_LOCAL_STORE=1, refuses when AP_KV_SQL_ENABLED=1, dry-run by
//      default, ?confirm=yes performs the real reset.
// Fully deterministic, zero real Redis/Sheets/Drive calls. Run with
// `node scripts/check-attendance-payroll-reset-transactional.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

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
const REAL_STORE_FILE = path.join(REPO_ROOT, '.local-store', 'attendance-test', 'store.json');
const REAL_CALIBRATION_FILE = path.join(REPO_ROOT, '.local-store', 'attendance-test', 'calibration.csv');
const realStoreExistedBefore = fs.existsSync(REAL_STORE_FILE);
const realStoreMtimeBefore = realStoreExistedBefore ? fs.statSync(REAL_STORE_FILE).mtimeMs : null;
const realCalibrationExistedBefore = fs.existsSync(REAL_CALIBRATION_FILE);
const realCalibrationMtimeBefore = realCalibrationExistedBefore ? fs.statSync(REAL_CALIBRATION_FILE).mtimeMs : null;

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-reset-test-'));
function cleanupTmpDir() {
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (err) { /* best-effort cleanup */ }
}

function sampleStoreData() {
  return {
    values: {
      'ap-punch:abc1': JSON.stringify({ empCode: 'E1', ts: 1 }),
      'ap-leave-request:lr1': JSON.stringify({ empCode: 'E1' }),
      'ap-leave-ledger:ll1': JSON.stringify({ empCode: 'E1' }),
      'ap-outdoor-request:or1': JSON.stringify({}),
      'ap-outdoor-access:oa1': JSON.stringify({}),
      'ap-co-approval:E1:2026-01-01': JSON.stringify({}),
      'ap-face-template:E1': JSON.stringify({ enc: 'x' }),
      'ap-device-binding:E1': JSON.stringify({}),
      'ap-device-owner:dev1': 'E1',
      'ap-punch-block:E1': JSON.stringify({}),
      'ap-punch-spoof-count:E1:2026-01-01': '1',
      'ap-sface-verify:job1': JSON.stringify({}),
      'ap-otp:9999999999': JSON.stringify({}),
      'ap-emp-session-epoch:E1': '1',
      'ap-onetime-code:code1': JSON.stringify({}),
      'ap-office-location:loc1': JSON.stringify({}),
      'ap-payroll-run:2026-01': JSON.stringify({}),
      'ap-salary-revision:E1': JSON.stringify([]),
      'ap-rule-version:rv1': JSON.stringify({ shifts: {} }),
      'ap-holiday:2026-01-26': JSON.stringify({ name: 'Republic Day' }),
      'ap-policy': JSON.stringify({ faceThreshold: 0.5 }),
      'ap-section-access:owner@example.com': JSON.stringify({ permission: 'Owner' }),
      'ap-department:HR': JSON.stringify({ hodEmpCode: 'E1' })
    },
    sets: {
      'ap-punch-ids': ['abc1'],
      'ap-punch-face-lock-empcodes': ['E1'],
      'ap-leave-request-ids': ['lr1'],
      'ap-leave-ledger-ids': ['ll1'],
      'ap-outdoor-request-ids': ['or1'],
      'ap-outdoor-access-ids': ['oa1'],
      'ap-face-template-emp-codes': ['E1'],
      'ap-punch-blocked-empcodes': ['E1'],
      'ap-sface-verify-ids': ['job1'],
      'ap-office-location-ids': ['loc1'],
      'ap-payroll-run-cycles': ['2026-01'],
      'ap-salary-emp-codes': ['E1'],
      'ap-rule-version-ids': ['rv1'],
      'ap-holiday-dates': ['2026-01-26'],
      'ap-section-access-emails': ['owner@example.com'],
      'ap-department-names': ['HR']
    }
  };
}

async function main() {
  const resetService = require('../src/attendancePayroll/localStoreResetService');

  // ---- 1. buildPlan() classification ----
  const sample = sampleStoreData();
  const plan = resetService.buildPlan(sample);
  const expectedClearValues = [
    'ap-punch:abc1', 'ap-leave-request:lr1', 'ap-leave-ledger:ll1', 'ap-outdoor-request:or1',
    'ap-outdoor-access:oa1', 'ap-co-approval:E1:2026-01-01', 'ap-face-template:E1',
    'ap-device-binding:E1', 'ap-device-owner:dev1', 'ap-punch-block:E1',
    'ap-punch-spoof-count:E1:2026-01-01', 'ap-sface-verify:job1', 'ap-otp:9999999999',
    'ap-emp-session-epoch:E1', 'ap-onetime-code:code1', 'ap-office-location:loc1',
    'ap-payroll-run:2026-01', 'ap-salary-revision:E1'
  ].sort();
  const expectedKeepValues = ['ap-rule-version:rv1', 'ap-holiday:2026-01-26', 'ap-policy', 'ap-section-access:owner@example.com', 'ap-department:HR'].sort();
  const expectedClearSets = [
    'ap-punch-ids', 'ap-punch-face-lock-empcodes', 'ap-leave-request-ids', 'ap-leave-ledger-ids',
    'ap-outdoor-request-ids', 'ap-outdoor-access-ids', 'ap-face-template-emp-codes',
    'ap-punch-blocked-empcodes', 'ap-sface-verify-ids', 'ap-office-location-ids',
    'ap-payroll-run-cycles', 'ap-salary-emp-codes'
  ].sort();
  const expectedKeepSets = ['ap-rule-version-ids', 'ap-holiday-dates', 'ap-section-access-emails', 'ap-department-names'].sort();

  check('buildPlan() classifies every transactional value key as CLEAR', JSON.stringify(plan.clearValueKeys) === JSON.stringify(expectedClearValues));
  check('buildPlan() classifies every config value key as KEEP', JSON.stringify(plan.keepValueKeys) === JSON.stringify(expectedKeepValues));
  check('buildPlan() classifies every transactional set key as CLEAR', JSON.stringify(plan.clearSetKeys) === JSON.stringify(expectedClearSets));
  check('buildPlan() classifies every config set key as KEEP', JSON.stringify(plan.keepSetKeys) === JSON.stringify(expectedKeepSets));

  // ---- 2. applyPlan() ----
  const applied = resetService.applyPlan(sample, plan);
  check('applyPlan() removes every CLEAR value key', expectedClearValues.every((k) => !(k in applied.values)));
  check('applyPlan() keeps every KEEP value key with its original value', expectedKeepValues.every((k) => applied.values[k] === sample.values[k]));
  check('applyPlan() removes every CLEAR set key', expectedClearSets.every((k) => !(k in applied.sets)));
  check('applyPlan() keeps every KEEP set key with its original members', expectedKeepSets.every((k) => JSON.stringify(applied.sets[k]) === JSON.stringify(sample.sets[k])));
  check('applyPlan() does not mutate the input storeData', applied !== sample && applied.values !== sample.values && 'ap-punch:abc1' in sample.values);

  // ---- 3. resetLocalStore() dry-run writes nothing ----
  const storePath1 = path.join(TMP_DIR, 'dryrun', 'store.json');
  const calPath1 = path.join(TMP_DIR, 'dryrun', 'calibration.csv');
  fs.mkdirSync(path.dirname(storePath1), { recursive: true });
  fs.writeFileSync(storePath1, JSON.stringify(sample), 'utf8');
  fs.writeFileSync(calPath1, 'timestamp,empCode\n2026-01-01,E1\n', 'utf8');
  const storeMtimeBefore1 = fs.statSync(storePath1).mtimeMs;
  const calMtimeBefore1 = fs.statSync(calPath1).mtimeMs;

  const dryResult = resetService.resetLocalStore({ storePath: storePath1, calibrationCsvPath: calPath1, backupDir: path.dirname(storePath1), dryRun: true });
  check('resetLocalStore(dryRun:true) returns dryRun:true and no backup path', dryResult.dryRun === true && dryResult.backupPath === null && dryResult.calibrationBackupPath === null);
  check('resetLocalStore(dryRun:true) leaves the store file byte-identical', fs.readFileSync(storePath1, 'utf8') === JSON.stringify(sample));
  check('resetLocalStore(dryRun:true) does not touch the store file mtime', fs.statSync(storePath1).mtimeMs === storeMtimeBefore1);
  check('resetLocalStore(dryRun:true) leaves the calibration file untouched', fs.statSync(calPath1).mtimeMs === calMtimeBefore1);
  check('resetLocalStore(dryRun:true) computes the same clear/keep plan as buildPlan() directly', JSON.stringify(dryResult.plan.clearValueKeys) === JSON.stringify(expectedClearValues));

  // default dryRun (no option passed at all) behaves the same as dryRun:true
  const defaultDryResult = resetService.resetLocalStore({ storePath: storePath1, calibrationCsvPath: calPath1, backupDir: path.dirname(storePath1) });
  check('resetLocalStore() with no dryRun option defaults to a dry run (nothing written)', defaultDryResult.dryRun === true && defaultDryResult.backupPath === null);

  // ---- 4. resetLocalStore() real run (dryRun:false) ----
  const storePath2 = path.join(TMP_DIR, 'realrun', 'store.json');
  const calPath2 = path.join(TMP_DIR, 'realrun', 'calibration.csv');
  const backupDir2 = path.join(TMP_DIR, 'realrun');
  fs.mkdirSync(backupDir2, { recursive: true });
  fs.writeFileSync(storePath2, JSON.stringify(sample), 'utf8');
  fs.writeFileSync(calPath2, 'timestamp,empCode\n2026-01-01,E1\n', 'utf8');

  const realResult = resetService.resetLocalStore({ storePath: storePath2, calibrationCsvPath: calPath2, backupDir: backupDir2, dryRun: false, now: new Date('2026-12-14T10:00:00.000Z') });
  check('resetLocalStore(dryRun:false) returns a backup path', typeof realResult.backupPath === 'string' && fs.existsSync(realResult.backupPath));
  check('resetLocalStore(dryRun:false) backup file contains the FULL original (unmodified) data', JSON.parse(fs.readFileSync(realResult.backupPath, 'utf8')).values['ap-punch:abc1'] === sample.values['ap-punch:abc1'] && JSON.parse(fs.readFileSync(realResult.backupPath, 'utf8')).values['ap-holiday:2026-01-26'] === sample.values['ap-holiday:2026-01-26']);
  const afterStore = JSON.parse(fs.readFileSync(storePath2, 'utf8'));
  check('resetLocalStore(dryRun:false) strips CLEAR keys from the live store file', expectedClearValues.every((k) => !(k in afterStore.values)) && expectedClearSets.every((k) => !(k in afterStore.sets)));
  check('resetLocalStore(dryRun:false) keeps KEEP keys in the live store file, values unchanged', expectedKeepValues.every((k) => afterStore.values[k] === sample.values[k]));
  check('resetLocalStore(dryRun:false) backs up the calibration CSV', typeof realResult.calibrationBackupPath === 'string' && fs.existsSync(realResult.calibrationBackupPath) && fs.readFileSync(realResult.calibrationBackupPath, 'utf8').includes('E1'));
  check('resetLocalStore(dryRun:false) removes the original calibration CSV after backing it up', !fs.existsSync(calPath2));
  check('resetLocalStore(dryRun:false) reports calibrationCleared:true', realResult.calibrationCleared === true);

  // ---- 5. resetLocalStore() with no calibration file present ----
  const storePath3 = path.join(TMP_DIR, 'nocal', 'store.json');
  const calPath3 = path.join(TMP_DIR, 'nocal', 'calibration.csv'); // deliberately never created
  const backupDir3 = path.join(TMP_DIR, 'nocal');
  fs.mkdirSync(backupDir3, { recursive: true });
  fs.writeFileSync(storePath3, JSON.stringify(sample), 'utf8');
  const noCalResult = resetService.resetLocalStore({ storePath: storePath3, calibrationCsvPath: calPath3, backupDir: backupDir3, dryRun: false, now: new Date('2026-12-14T10:05:00.000Z') });
  check('resetLocalStore(dryRun:false) with no calibration file is a safe no-op for it (no error, no backup invented)', noCalResult.calibrationCleared === false && noCalResult.calibrationBackupPath === null);
  check('resetLocalStore(dryRun:false) still performed the real store reset even with no calibration file', !('ap-punch:abc1' in JSON.parse(fs.readFileSync(storePath3, 'utf8')).values));

  // ---- 6/7/8. CLI script (scripts/ap-reset-transactional.js) ----
  const CLI_PATH = path.join(REPO_ROOT, 'scripts', 'ap-reset-transactional.js');
  const cliStorePath = path.join(TMP_DIR, 'cli', 'store.json');
  const cliCalPath = path.join(TMP_DIR, 'cli', 'calibration.csv');
  fs.mkdirSync(path.dirname(cliStorePath), { recursive: true });
  fs.writeFileSync(cliStorePath, JSON.stringify(sample), 'utf8');
  fs.writeFileSync(cliCalPath, 'timestamp,empCode\n2026-01-01,E1\n', 'utf8');

  function runCli(args, envOverrides) {
    const env = Object.assign({}, process.env, envOverrides || {});
    try {
      const out = execFileSync(process.execPath, [CLI_PATH].concat(args || []), { cwd: REPO_ROOT, encoding: 'utf8', env });
      return { status: 0, stdout: out };
    } catch (err) {
      return { status: err.status, stdout: (err.stdout || '') + (err.stderr || '') };
    }
  }

  // 6a. Refuses without AP_LOCAL_STORE=1
  const noLocalStoreMtimeBefore = fs.statSync(cliStorePath).mtimeMs;
  const refusedNoLocalStore = runCli([], {
    AP_LOCAL_STORE: '', AP_LOCAL_STORE_PATH: cliStorePath, AP_LOCAL_STORE_TEST_GUARD: '', AP_CALIBRATION_CSV_PATH: cliCalPath, AP_KV_SQL_ENABLED: ''
  });
  check('CLI refuses (non-zero exit) without AP_LOCAL_STORE=1', refusedNoLocalStore.status !== 0);
  check('CLI refusal message explains why (AP_LOCAL_STORE)', /AP_LOCAL_STORE=1/.test(refusedNoLocalStore.stdout));
  check('CLI refusal without AP_LOCAL_STORE=1 does not touch the store file', fs.statSync(cliStorePath).mtimeMs === noLocalStoreMtimeBefore);

  // 6b. Refuses with AP_KV_SQL_ENABLED=1 even if AP_LOCAL_STORE=1
  const refusedSqlMtimeBefore = fs.statSync(cliStorePath).mtimeMs;
  const refusedSql = runCli([], {
    AP_LOCAL_STORE: '1', AP_LOCAL_STORE_PATH: cliStorePath, AP_LOCAL_STORE_TEST_GUARD: '1', AP_CALIBRATION_CSV_PATH: cliCalPath, AP_KV_SQL_ENABLED: '1'
  });
  check('CLI refuses (non-zero exit) when AP_KV_SQL_ENABLED=1', refusedSql.status !== 0);
  check('CLI refusal message explains why (AP_KV_SQL_ENABLED)', /AP_KV_SQL_ENABLED=1/.test(refusedSql.stdout));
  check('CLI refusal with AP_KV_SQL_ENABLED=1 does not touch the store file', fs.statSync(cliStorePath).mtimeMs === refusedSqlMtimeBefore);

  // 7. Default (no --yes) is a true dry run against the throwaway file
  const dryRunCliMtimeBefore = fs.statSync(cliStorePath).mtimeMs;
  const dryRunCli = runCli([], {
    AP_LOCAL_STORE: '1', AP_LOCAL_STORE_PATH: cliStorePath, AP_LOCAL_STORE_TEST_GUARD: '1', AP_CALIBRATION_CSV_PATH: cliCalPath, AP_KV_SQL_ENABLED: ''
  });
  check('CLI default (no --yes) exits 0', dryRunCli.status === 0);
  check('CLI default (no --yes) output says DRY RUN', /DRY RUN/.test(dryRunCli.stdout));
  check('CLI default (no --yes) lists the expected clear keys', /ap-punch:abc1/.test(dryRunCli.stdout) && /ap-rule-version:rv1/.test(dryRunCli.stdout));
  check('CLI default (no --yes) mentions the audit-trail limitation', /audit trail/.test(dryRunCli.stdout));
  check('CLI default (no --yes) does not touch the throwaway store file', fs.statSync(cliStorePath).mtimeMs === dryRunCliMtimeBefore);
  check('CLI default (no --yes) does not touch the throwaway calibration file', fs.existsSync(cliCalPath));

  // 8. --yes performs a real reset against the throwaway file
  const yesCli = runCli(['--yes'], {
    AP_LOCAL_STORE: '1', AP_LOCAL_STORE_PATH: cliStorePath, AP_LOCAL_STORE_TEST_GUARD: '1', AP_CALIBRATION_CSV_PATH: cliCalPath, AP_KV_SQL_ENABLED: ''
  });
  check('CLI --yes exits 0', yesCli.status === 0);
  check('CLI --yes output confirms the backup + reset', /Full backup written/.test(yesCli.stdout) && /Reset complete/.test(yesCli.stdout));
  const afterCliStore = JSON.parse(fs.readFileSync(cliStorePath, 'utf8'));
  check('CLI --yes actually stripped CLEAR keys from the throwaway store file', !('ap-punch:abc1' in afterCliStore.values));
  check('CLI --yes kept KEEP keys in the throwaway store file', afterCliStore.values['ap-holiday:2026-01-26'] === sample.values['ap-holiday:2026-01-26']);
  check('CLI --yes cleared the throwaway calibration file', !fs.existsSync(cliCalPath));

  // ---- 9. Live HTTP route GET /api/attendance/local-store/reset (item C2,
  // 2026-12, direct instruction: "a live-route command, not a side
  // script") - same underlying resetLocalStore() already proven correct
  // above, reachable over HTTP instead of a terminal command. In-process
  // (not execFileSync) since it calls the route handler directly - a
  // dedicated throwaway store file + process.env overrides, restored
  // afterward so nothing leaks into the rest of this file. ----
  {
    const express = require('express');
    const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
    const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
    function findRouteHandler(router, method, routePath) {
      for (const layer of router.stack) {
        if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
          return layer.route.stack[layer.route.stack.length - 1].handle;
        }
      }
      throw new Error('route not found: ' + method + ' ' + routePath);
    }
    function fakeRes() {
      return { statusCode: 200, _json: null, status(code) { this.statusCode = code; return this; }, json(obj) { this._json = obj; return this; } };
    }
    async function callRoute(email, query) {
      const handler = findRouteHandler(attendancePayrollRoutes, 'get', '/local-store/reset');
      const req = { body: {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
      const res = fakeRes();
      await handler(req, res);
      return { status: res.statusCode, body: res._json };
    }

    const routeStorePath = path.join(TMP_DIR, 'route', 'store.json');
    const routeCalPath = path.join(TMP_DIR, 'route', 'calibration.csv');
    fs.mkdirSync(path.dirname(routeStorePath), { recursive: true });
    fs.writeFileSync(routeStorePath, JSON.stringify(sample), 'utf8');
    fs.writeFileSync(routeCalPath, 'timestamp,empCode\n2026-01-01,E1\n', 'utf8');

    const savedEnv = {
      AP_LOCAL_STORE: process.env.AP_LOCAL_STORE, AP_LOCAL_STORE_PATH: process.env.AP_LOCAL_STORE_PATH,
      AP_LOCAL_STORE_TEST_GUARD: process.env.AP_LOCAL_STORE_TEST_GUARD, AP_CALIBRATION_CSV_PATH: process.env.AP_CALIBRATION_CSV_PATH,
      AP_KV_SQL_ENABLED: process.env.AP_KV_SQL_ENABLED
    };
    try {
      process.env.AP_LOCAL_STORE_PATH = routeStorePath;
      process.env.AP_LOCAL_STORE_TEST_GUARD = '1';
      process.env.AP_CALIBRATION_CSV_PATH = routeCalPath;
      process.env.AP_KV_SQL_ENABLED = '';

      process.env.AP_LOCAL_STORE = '';
      const refusedNoLocal = await callRoute(process.env.AP_OWNER_EMAIL);
      check('route refuses (400) without AP_LOCAL_STORE=1', refusedNoLocal.status === 400 && /AP_LOCAL_STORE=1/.test(refusedNoLocal.body.error));

      process.env.AP_LOCAL_STORE = '1';
      process.env.AP_KV_SQL_ENABLED = '1';
      const refusedSqlRoute = await callRoute(process.env.AP_OWNER_EMAIL);
      check('route refuses (400) when AP_KV_SQL_ENABLED=1', refusedSqlRoute.status === 400 && /AP_KV_SQL_ENABLED=1/.test(refusedSqlRoute.body.error));
      process.env.AP_KV_SQL_ENABLED = '';

      const nonOwner = await sectionAccessService.upsertAccess({ email: 'full-reset@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL });
      check('(setup) non-owner Full access test account created', nonOwner.ok === true);
      const forbidden = await callRoute('full-reset@test.local');
      check('route refuses (403, Owner only) for a non-owner Full access account', forbidden.status === 403 && forbidden.body.error === 'Owner only');

      const mtimeBeforeDry = fs.statSync(routeStorePath).mtimeMs;
      const dryRun = await callRoute(process.env.AP_OWNER_EMAIL);
      check('route defaults to a dry run (no ?confirm=yes) - ok:true, dryRun:true', dryRun.status === 200 && dryRun.body.ok === true && dryRun.body.dryRun === true);
      check('route dry run lists the real clear/keep keys from the plan', dryRun.body.wouldClear.valueKeys.includes('ap-punch:abc1') && dryRun.body.kept.valueKeys.includes('ap-holiday:2026-01-26'));
      check('route dry run never touches the store file', fs.statSync(routeStorePath).mtimeMs === mtimeBeforeDry);

      const realRun = await callRoute(process.env.AP_OWNER_EMAIL, { confirm: 'yes' });
      check('route with ?confirm=yes performs a real reset - ok:true, dryRun:false, backupPath set', realRun.status === 200 && realRun.body.dryRun === false && !!realRun.body.backupPath);
      const afterRouteStore = JSON.parse(fs.readFileSync(routeStorePath, 'utf8'));
      check('route with ?confirm=yes actually stripped CLEAR keys from the store file', !('ap-punch:abc1' in afterRouteStore.values));
      check('route with ?confirm=yes kept KEEP keys in the store file', afterRouteStore.values['ap-holiday:2026-01-26'] === sample.values['ap-holiday:2026-01-26']);
      check('route with ?confirm=yes cleared the calibration file', !fs.existsSync(routeCalPath));
      check('route with ?confirm=yes reports calibrationCleared:true', realRun.body.calibrationCleared === true);
    } finally {
      Object.keys(savedEnv).forEach((k) => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
    }
  }

  // ---- The real store.json / calibration.csv are untouched by this whole suite ----
  const realStoreExistsAfter = fs.existsSync(REAL_STORE_FILE);
  check(
    'the real store.json is untouched by this entire suite run',
    realStoreExistsAfter === realStoreExistedBefore &&
    (!realStoreExistedBefore || fs.statSync(REAL_STORE_FILE).mtimeMs === realStoreMtimeBefore)
  );
  const realCalibrationExistsAfter = fs.existsSync(REAL_CALIBRATION_FILE);
  check(
    'the real calibration.csv is untouched by this entire suite run',
    realCalibrationExistsAfter === realCalibrationExistedBefore &&
    (!realCalibrationExistedBefore || fs.statSync(REAL_CALIBRATION_FILE).mtimeMs === realCalibrationMtimeBefore)
  );

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) { console.log('Failures:\n - ' + failures.join('\n - ')); }
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { cleanupTmpDir(); process.exit(fail ? 1 : 0); });
