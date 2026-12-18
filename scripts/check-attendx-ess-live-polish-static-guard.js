// ESS LIVE POLISH item 2 (2026-12, direct instruction) - STATIC GUARD.
// "If the LIVE employee bundle's render path can show a demo fixture name
// (e.g. 'Arindam Saha') that isn't the real signed-in user, that must FAIL
// a test." The real production path never serves public/attendx-demo/
// demo-engine.js's own raw fixture data to a user - apBridgeService.
// buildTemplatedEngineScript() string-replaces the file's own `const
// EMPS=[...]` (and ME/PUNCHES/etc.) with REAL employee data fetched for
// the signed-in empCode before it is ever sent as /api/attendx/demo-
// engine.js. This suite seeds a FAKE employee directory whose name is
// deliberately NOT "Arindam Saha" (the demo template's own hardcoded
// fixture name for ME='ALC1042') and asserts the templated output:
//   (a) contains the REAL seeded name, and
//   (b) never contains the raw template's own demo fixture name anywhere.
// A regression that broke the EMPS substitution (so the raw fixture
// leaked through untouched) would fail check (b) above.
// Run with `node scripts/check-attendx-ess-live-polish-static-guard.js`.
process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-static-guard-suite';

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

// Deliberately NOT "Arindam Saha" (the raw template's own ME='ALC1042'
// fixture name) - any appearance of that literal string in the templated
// output below means the real-data substitution did not actually happen.
const DEMO_FIXTURE_NAME = 'Arindam Saha';
const REAL_SEEDED_NAME = 'Priya Sharma';
const FAKE_EMPLOYEES = [
  { employeeId: 'SG1', name: REAL_SEEDED_NAME, department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', hodEmpCode: '' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });
  const salaryService = require('../src/attendancePayroll/salaryService');
  salaryService.grossInForce = async () => 42000;
  const apBridgeService = require('../src/attendancePayroll/apBridgeService');

  try {
    console.log('='.repeat(70));
    console.log('Static guard - the live templated bundle never shows the demo fixture name');
    console.log('='.repeat(70));
    let templated;
    await checkAsync('buildTemplatedEngineScript("SG1") succeeds and produces syntactically valid JS', async () => {
      templated = await apBridgeService.buildTemplatedEngineScript('SG1');
      new Function(templated.script); // eslint-disable-line no-new-func
      return true;
    });
    check('the templated output contains the REAL seeded employee name (' + REAL_SEEDED_NAME + ')', templated && templated.script.includes(REAL_SEEDED_NAME));
    check('the templated output NEVER contains the raw template\'s own demo fixture name ("' + DEMO_FIXTURE_NAME + '") anywhere - proves EMPS substitution actually ran, not a passthrough of the raw file', templated && !templated.script.includes(DEMO_FIXTURE_NAME));
  } finally {
    // no server/listener to close - this suite is pure in-process Node.
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
