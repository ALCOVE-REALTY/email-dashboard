// Attendance & Payroll - ONE-TIME, OFFLINE cleanup of leftover test
// fixtures found in the REAL .local-store/attendance-test/store.json
// file (direct instruction, 2026-12). Confirmed live (via a dev-login
// cookie fetch of the running console bridge) that these fixtures were
// reaching real HR console pages (Access list, Shift Rules version
// history) - they come from check-attendance-payroll-local-store.js's
// own CRUD tests writing to this same file before its AP_LOCAL_STORE_PATH
// fix (see apStore.js / that suite's own header).
//
// This is a SIDE SCRIPT, explicitly authorized for this one-time job
// only, because no live admin route exists (and none is being added -
// direct instruction: a delete route for a payroll run/salary
// revision/outdoor request is "production-e risky") for several of the
// entity types below. It is NOT part of npm run check:all or any other
// automated flow, and must never be run against a real/production store.
//
// MUST be run with the dev server (port 3000) STOPPED. This writes
// directly to the on-disk file apStore.js's makeLocalClient() caches
// in-memory per process (the same multi-process staleness this session
// already diagnosed for the AR000356 device-reset bug) - a running
// server would not see this script's write, and its own next write
// would silently clobber it.
//
// Usage:
//   node scripts/dev/ap-local-cleanup.js            (dry-run, default - nothing written)
//   node scripts/dev/ap-local-cleanup.js --apply     (backs up, then writes)
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');

const apply = process.argv.includes('--apply');

// ---- Hard guard: the real local dev store only, never production/SQL,
// never a test-isolated override path ----
if (process.env.AP_LOCAL_STORE !== '1') {
  console.error('REFUSING: AP_LOCAL_STORE is not "1" in this environment. This script only ever touches the local dev file store, never production/SQL.');
  process.exit(1);
}
if (process.env.AP_LOCAL_STORE_PATH) {
  console.error('REFUSING: AP_LOCAL_STORE_PATH is set (a test-isolated override path) - this script only ever touches the real dev store.json, never a redirected test path.');
  process.exit(1);
}
const apStore = require('../../src/attendancePayroll/apStore');
const STORE_FILE = apStore.DEFAULT_LOCAL_STORE_FILE;
const resolvedPath = apStore.getLocalStorePath();
if (resolvedPath !== STORE_FILE) {
  console.error('REFUSING: resolved local store path (' + resolvedPath + ') is not the real default store.json (' + STORE_FILE + ').');
  process.exit(1);
}
if (!fs.existsSync(STORE_FILE)) {
  console.error('REFUSING: ' + STORE_FILE + ' does not exist - nothing to clean up.');
  process.exit(1);
}

const TARGET_SAL_CODES = ['SAL1', 'SAL2'];
const TARGET_PAYROLL_CYCLE = '2026-11-25';
const TARGET_TEST_RULE_VERSION_ID = 'mx8z6g2jtu6bd0'; // owner@test.local, from=2026-01-01 - entirely test
const CONTAMINATED_ASSIGNMENT_EMP_CODES = ['SAL1', 'E1', 'E2']; // strip out of every OTHER (real) version's assignments, never delete that version - confirmed none of these 3 exist in the real Employee Data sheet
const TARGET_ODR_ID = 'mxaostii2iwuyd';
const TARGET_FAKE_EMP_CODE = 'E1';

function nowStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function pickVersionInForce(versions, dateStr) {
  // Mirrors ruleVersionEngine.js's own pickVersionInForce exactly -
  // versions must already be sorted ascending by `from`.
  for (let i = versions.length - 1; i >= 0; i--) {
    if (versions[i].from <= dateStr) return versions[i];
  }
  return versions[0];
}

function loadVersions(values, sets) {
  return (sets['ap-rule-version-ids'] || [])
    .map((id) => {
      const raw = values['ap-rule-version:' + id];
      return raw ? JSON.parse(raw.v) : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.from.localeCompare(b.from));
}

function empPunchDates(values, sets, empCode) {
  return (sets['ap-punch-ids'] || [])
    .map((id) => values['ap-punch:' + id])
    .filter(Boolean)
    .map((raw) => JSON.parse(raw.v))
    .filter((p) => (p.emp || p.empCode) === empCode)
    .map((p) => p.sd || p.shiftDate || p.date)
    .filter(Boolean);
}

function buildRealDataSnapshot(values, sets) {
  const empCodesWithRealPunches = new Set();
  (sets['ap-punch-ids'] || []).forEach((id) => {
    const raw = values['ap-punch:' + id];
    if (!raw) return;
    const p = JSON.parse(raw.v);
    const code = p.emp || p.empCode;
    if (code && code !== TARGET_FAKE_EMP_CODE) empCodesWithRealPunches.add(code);
  });
  const survivingRv = loadVersions(values, sets).find((v) => v.id !== TARGET_TEST_RULE_VERSION_ID && v.changedBy !== 'owner@test.local' && v.changedBy !== 'System');
  const realAssignmentsOnSurvivingRv = survivingRv
    ? Object.keys(survivingRv.assignments || {}).filter((e) => !CONTAMINATED_ASSIGNMENT_EMP_CODES.includes(e)).sort().join(',')
    : null;
  const result = {
    'real employee codes with punch records': [...empCodesWithRealPunches].sort().join(','),
    'office location ids': (sets['ap-office-location-ids'] || []).slice().sort().join(','),
    'face template emp codes': (sets['ap-face-template-emp-codes'] || []).slice().sort().join(','),
    'leave ledger ids': (sets['ap-leave-ledger-ids'] || []).slice().sort().join(',')
  };
  result["real rule version (" + (survivingRv ? survivingRv.id : 'none found') + ") real assignments, excl. contamination"] = realAssignmentsOnSurvivingRv;
  return result;
}

function main() {
  const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  const values = data.values || {};
  const sets = data.sets || {};

  // ---- Condition check (your own instruction): removing the whole test
  // rule version must never change which version is "in force" for any
  // of AR000356's real punch dates - verified generically against
  // whatever punch dates actually exist right now, not hardcoded. ----
  const versionsBefore = loadVersions(values, sets);
  const versionsAfterRemoval = versionsBefore.filter((v) => v.id !== TARGET_TEST_RULE_VERSION_ID);
  const ar356Dates = empPunchDates(values, sets, 'AR000356');
  if (!ar356Dates.length) {
    console.error('SAFETY STOP: found zero AR000356 punch dates to check coverage against - refusing (this check must have real dates to be meaningful).');
    process.exit(1);
  }
  const coverageBreaks = ar356Dates.filter((ds) => {
    const before = pickVersionInForce(versionsBefore, ds);
    const after = pickVersionInForce(versionsAfterRemoval, ds);
    return before.id !== after.id;
  });
  if (coverageBreaks.length) {
    console.error('SAFETY STOP: removing rule version ' + TARGET_TEST_RULE_VERSION_ID + ' would change the version in force for AR000356 punch date(s): ' + coverageBreaks.join(', ') + '. Refusing.');
    process.exit(1);
  }
  console.log('Condition check passed: removing the test rule version changes nothing for any of AR000356\'s ' + ar356Dates.length + ' real punch date(s) (' + ar356Dates.slice().sort()[0] + ' .. ' + ar356Dates.slice().sort().slice(-1)[0] + ').');

  const plan = [];

  // 1. Salary revisions SAL1/SAL2
  TARGET_SAL_CODES.forEach((code) => {
    const key = 'ap-salary-revision:' + code;
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      plan.push({ desc: 'delete value key ' + key, apply: () => { delete values[key]; } });
    }
  });
  if ((sets['ap-salary-emp-codes'] || []).some((c) => TARGET_SAL_CODES.includes(c))) {
    plan.push({
      desc: 'remove ' + TARGET_SAL_CODES.join('/') + ' from set ap-salary-emp-codes',
      apply: () => { sets['ap-salary-emp-codes'] = (sets['ap-salary-emp-codes'] || []).filter((c) => !TARGET_SAL_CODES.includes(c)); }
    });
  }

  // 2. Payroll run 2026-11-25 (owner@test.local) - only if every step is test-tagged
  const payrollKey = 'ap-payroll-run:' + TARGET_PAYROLL_CYCLE;
  if (Object.prototype.hasOwnProperty.call(values, payrollKey)) {
    const run = JSON.parse(values[payrollKey].v);
    const taggedBy = Object.values(run.steps || {}).map((s) => s.by).filter(Boolean);
    const allTestTagged = taggedBy.length > 0 && taggedBy.every((by) => /@test\.local$/.test(by));
    if (!allTestTagged) {
      console.error('SAFETY STOP: payroll run ' + TARGET_PAYROLL_CYCLE + ' has a non-test "by" tag (' + taggedBy.join(', ') + ') - refusing to delete.');
      process.exit(1);
    }
    plan.push({ desc: 'delete value key ' + payrollKey + ' (every step tagged @test.local)', apply: () => { delete values[payrollKey]; } });
  }
  if ((sets['ap-payroll-run-cycles'] || []).includes(TARGET_PAYROLL_CYCLE)) {
    plan.push({
      desc: 'remove ' + TARGET_PAYROLL_CYCLE + ' from set ap-payroll-run-cycles',
      apply: () => { sets['ap-payroll-run-cycles'] = (sets['ap-payroll-run-cycles'] || []).filter((c) => c !== TARGET_PAYROLL_CYCLE); }
    });
  }

  // 3. Whole test rule version (owner@test.local, from=2026-01-01)
  const testRvKey = 'ap-rule-version:' + TARGET_TEST_RULE_VERSION_ID;
  if (Object.prototype.hasOwnProperty.call(values, testRvKey)) {
    const rv = JSON.parse(values[testRvKey].v);
    if (rv.changedBy !== 'owner@test.local') {
      console.error('SAFETY STOP: rule version ' + TARGET_TEST_RULE_VERSION_ID + ' changedBy is "' + rv.changedBy + '", not owner@test.local - refusing to delete.');
      process.exit(1);
    }
    plan.push({ desc: 'delete whole rule version ' + TARGET_TEST_RULE_VERSION_ID + ' (changedBy=owner@test.local, from=' + rv.from + ')', apply: () => { delete values[testRvKey]; } });
  }
  if ((sets['ap-rule-version-ids'] || []).includes(TARGET_TEST_RULE_VERSION_ID)) {
    plan.push({
      desc: 'remove ' + TARGET_TEST_RULE_VERSION_ID + ' from set ap-rule-version-ids',
      apply: () => { sets['ap-rule-version-ids'] = (sets['ap-rule-version-ids'] || []).filter((id) => id !== TARGET_TEST_RULE_VERSION_ID); }
    });
  }

  // 4. Strip SAL1/E1 out of every OTHER (real) rule version's assignments -
  // never delete the version itself, never touch a real employee's entry
  (sets['ap-rule-version-ids'] || []).filter((id) => id !== TARGET_TEST_RULE_VERSION_ID).forEach((id) => {
    const key = 'ap-rule-version:' + id;
    const raw = values[key];
    if (!raw) return;
    const rv = JSON.parse(raw.v);
    const toStrip = Object.keys(rv.assignments || {}).filter((emp) => CONTAMINATED_ASSIGNMENT_EMP_CODES.includes(emp));
    if (toStrip.length) {
      plan.push({
        desc: 'strip ' + toStrip.join('/') + ' out of rule version ' + id + '\'s assignments (from=' + rv.from + ', changedBy=' + rv.changedBy + ') - real entries kept untouched',
        apply: () => {
          toStrip.forEach((emp) => { delete rv.assignments[emp]; });
          values[key] = { v: JSON.stringify(rv), exp: raw.exp };
        }
      });
    }
  });

  // 5. ODR test record
  const odrKey = 'ap-outdoor-request:' + TARGET_ODR_ID;
  if (Object.prototype.hasOwnProperty.call(values, odrKey)) {
    plan.push({ desc: 'delete value key ' + odrKey, apply: () => { delete values[odrKey]; } });
  }
  if ((sets['ap-outdoor-request-ids'] || []).includes(TARGET_ODR_ID)) {
    plan.push({
      desc: 'remove ' + TARGET_ODR_ID + ' from set ap-outdoor-request-ids',
      apply: () => { sets['ap-outdoor-request-ids'] = (sets['ap-outdoor-request-ids'] || []).filter((id) => id !== TARGET_ODR_ID); }
    });
  }

  // 6. E1 punches + session epoch
  const e1PunchIds = (sets['ap-punch-ids'] || []).filter((id) => {
    const raw = values['ap-punch:' + id];
    if (!raw) return false;
    const p = JSON.parse(raw.v);
    return (p.emp || p.empCode) === TARGET_FAKE_EMP_CODE;
  });
  e1PunchIds.forEach((id) => {
    plan.push({ desc: 'delete E1 punch record ap-punch:' + id, apply: () => { delete values['ap-punch:' + id]; } });
  });
  if (e1PunchIds.length) {
    plan.push({
      desc: 'remove ' + e1PunchIds.length + ' E1 punch id(s) from set ap-punch-ids',
      apply: () => { sets['ap-punch-ids'] = (sets['ap-punch-ids'] || []).filter((id) => !e1PunchIds.includes(id)); }
    });
  }
  const sessionEpochKey = 'ap-emp-session-epoch:' + TARGET_FAKE_EMP_CODE;
  if (Object.prototype.hasOwnProperty.call(values, sessionEpochKey)) {
    plan.push({ desc: 'delete value key ' + sessionEpochKey, apply: () => { delete values[sessionEpochKey]; } });
  }

  // 7. Expired otp/onetime-code entries (exp already in the past, right now)
  const now = Date.now();
  Object.keys(values).filter((k) => /^ap-otp:|^ap-onetime-code:/.test(k)).forEach((k) => {
    const entry = values[k];
    if (entry && entry.exp && now > entry.exp) {
      plan.push({ desc: 'delete expired ' + k + ' (exp ' + new Date(entry.exp).toISOString() + ')', apply: () => { delete values[k]; } });
    }
  });

  if (!plan.length) {
    console.log('Nothing to clean up - store already clean.');
    return;
  }

  console.log('\n' + (apply ? 'APPLY' : 'DRY-RUN') + ' - ' + plan.length + ' action(s):');
  plan.forEach((p) => console.log(' - ' + p.desc));

  const realBefore = buildRealDataSnapshot(values, sets);
  console.log('\nReal data present before this run (re-checked after --apply):');
  Object.entries(realBefore).forEach(([k, v]) => console.log(' - ' + k + ': ' + v));

  if (!apply) {
    console.log('\nDry-run only - nothing written. Re-run with --apply to perform these changes (a fresh timestamped backup is taken first).');
    return;
  }

  const backupPath = STORE_FILE.replace(/\.json$/, '.backup-' + nowStamp() + '.json');
  fs.copyFileSync(STORE_FILE, backupPath);
  console.log('\nBackup written: ' + backupPath);

  plan.forEach((p) => p.apply());
  fs.writeFileSync(STORE_FILE, JSON.stringify({ values, sets }), 'utf8');
  console.log('Applied ' + plan.length + ' action(s) to ' + STORE_FILE);

  const realAfter = buildRealDataSnapshot(values, sets);
  let allMatch = true;
  Object.keys(realBefore).forEach((k) => {
    if (realBefore[k] !== realAfter[k]) {
      allMatch = false;
      console.error('MISMATCH after apply: "' + k + '" was [' + realBefore[k] + '], now [' + realAfter[k] + ']');
    }
  });
  if (allMatch) {
    console.log('Real data assertions: all match before/after - nothing real was touched.');
  } else {
    console.error('REAL DATA ASSERTION FAILURE - see above. Restore from backup: ' + backupPath);
    process.exitCode = 1;
  }
}

main();
