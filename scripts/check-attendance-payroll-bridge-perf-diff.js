// ESS LIVE POLISH item 2 (2026-12, Owner decision #3) - response-diff
// proof. The item 2 server-side fix (commit 4badbdb) changed
// apBridgeService.buildTemplatedEngineScript() from ~10 SEQUENTIAL awaits
// to one Promise.all batch (see that function's own perf-fix comment) -
// a pure CONCURRENCY change, with every original per-call .catch()
// fallback preserved exactly. The existing check-attendance-payroll-
// bridge.js suite (68/68) already proves the NEW code's behaviour is
// correct in isolation; this suite additionally proves the OLD and NEW
// code produce an IDENTICAL response for the SAME fixture - i.e. the
// fix changed nothing but timing, which is the Owner's own specific
// sign-off ask (decision #3, alongside the Server-Timing header).
//
// Method: the pre-fix apBridgeService.js (git tag pilot-candidate-4,
// commit 767f80b - before 4badbdb) is written to a THROWAWAY sibling
// file inside src/attendancePayroll/ (same directory, so its own
// relative requires - ./policyService, ./apStore, etc. - resolve to the
// exact same shared module instances the current code uses, i.e. a fair
// "same inputs" comparison), required, run, then deleted in a finally
// block - never left on disk, never committed.
//
// Run with `node scripts/check-attendance-payroll-bridge-perf-diff.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-bridge-suite';

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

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

// Same fixture as check-attendance-payroll-bridge.js (E1/E2/E3/E4), kept
// byte-identical to that suite's own FAKE_EMPLOYEES so this is a genuine
// apples-to-apples replay of the same real regression suite's own setup,
// not a hand-picked easier case.
const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', hodEmpCode: 'E2' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', designation: 'Manager', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2020-01-01', hodEmpCode: '' },
  { employeeId: 'E3', name: 'No Dept Employee', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-01-01', hodEmpCode: '' },
  { employeeId: 'E4', name: 'Rahul Dutta', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-06-01', hodEmpCode: 'E1' }
];

const BRIDGE_DIR = path.join(__dirname, '..', 'src', 'attendancePayroll');
const OLD_REV = '767f80b'; // pilot-candidate-4, immediately before the item 2 server fix (4badbdb)
const OLD_TEMP_PATH = path.join(BRIDGE_DIR, '_oldApBridgeServiceForPerfDiffTest.js');

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  // Same salaryService stub as check-attendance-payroll-bridge.js (avoids
  // a real payroll/salary-sheet dependency neither old nor new code paths
  // need for this comparison).
  const salaryService = require('../src/attendancePayroll/salaryService');
  const origGrossInForce = salaryService.grossInForce;
  salaryService.grossInForce = async () => 50000;

  if (fs.existsSync(OLD_TEMP_PATH)) fs.unlinkSync(OLD_TEMP_PATH); // leftover from a previous crashed run

  try {
    const oldSrc = execSync('git show ' + OLD_REV + ':src/attendancePayroll/apBridgeService.js', {
      cwd: path.join(__dirname, '..'), maxBuffer: 1024 * 1024 * 50
    }).toString('utf8');
    fs.writeFileSync(OLD_TEMP_PATH, oldSrc, 'utf8');

    const oldBridge = require(OLD_TEMP_PATH);
    const newBridge = require('../src/attendancePayroll/apBridgeService');

    for (const empCode of ['E1', 'E2', 'E4']) {
      const oldResult = await oldBridge.buildTemplatedEngineScript(empCode);
      const newResult = await newBridge.buildTemplatedEngineScript(empCode);

      await checkAsync(
        'pre-fix (sequential awaits, ' + OLD_REV + ') and post-fix (Promise.all) templated script are byte-for-byte identical for ' + empCode,
        async () => oldResult.script === newResult.script
      );
      await checkAsync(
        'pre-fix and post-fix non-script metadata (me/emps/rvBridged/sitesBridged/odaCount/odrCount/facesCount/deptsCount/ladjCount) match for ' + empCode,
        async () => {
          const strip = (r) => JSON.stringify({
            me: r.me, emps: r.emps, demoModeAllowed: r.demoModeAllowed,
            rvBridged: r.rvBridged, sitesBridged: r.sitesBridged, odaCount: r.odaCount,
            odrCount: r.odrCount, facesCount: r.facesCount, deptsCount: r.deptsCount, ladjCount: r.ladjCount
          });
          return strip(oldResult) === strip(newResult);
        }
      );
    }

    await checkAsync(
      'only the NEW (post-fix) code returns a timing breakdown - the old code never claimed one, so there is nothing to diff there (Server-Timing is new instrumentation, not a behaviour change)',
      async () => {
        const oldR = await oldBridge.buildTemplatedEngineScript('E1');
        const newR = await newBridge.buildTemplatedEngineScript('E1');
        return oldR.timing === undefined && newR.timing && typeof newR.timing.total === 'number' && newR.timing.total >= 0;
      }
    );
  } finally {
    salaryService.grossInForce = origGrossInForce;
    if (fs.existsSync(OLD_TEMP_PATH)) fs.unlinkSync(OLD_TEMP_PATH);
    // Drop both bridge modules from the require cache - this process may
    // not exit immediately, and leaving the throwaway old module cached
    // under a path that no longer exists on disk is pure footgun for
    // anything that runs after this file in the same process.
    delete require.cache[require.resolve('../src/attendancePayroll/apBridgeService')];
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().then(() => process.exit(fail ? 1 : 0)).catch((err) => {
  console.error('FATAL:', err);
  if (fs.existsSync(OLD_TEMP_PATH)) fs.unlinkSync(OLD_TEMP_PATH);
  process.exit(1);
});
