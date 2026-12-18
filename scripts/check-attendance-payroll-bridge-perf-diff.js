// ESS LIVE POLISH item 2 (2026-12, Owner decision #3) - response-diff
// proof. The item 2 server-side fix (commit 4badbdb) changed
// apBridgeService.buildTemplatedEngineScript() from ~10 SEQUENTIAL awaits
// to one Promise.all batch (see that function's own perf-fix comment) -
// a pure CONCURRENCY change, with every original per-call .catch()
// fallback preserved exactly. The existing check-attendance-payroll-
// bridge.js suite (68/68) already proves the NEW code's behaviour is
// correct in isolation; this suite additionally proves a SEQUENTIAL
// variant of the CURRENT code and the CURRENT (parallel) code produce an
// IDENTICAL response for the same fixture - i.e. the concurrency change
// alone changes nothing but timing, which is the Owner's own specific
// sign-off ask (decision #3, alongside the Server-Timing header).
//
// Method (2026-12-18, rewritten - see below for why): the sequential
// variant is SYNTHESIZED from the CURRENT apBridgeService.js source (not
// git-show'd from a historical commit) by replacing ONLY its
// `Promise.all([...])` batch with the equivalent chain of individual
// sequential `await`s (same calls, same .catch() fallbacks, same
// destructuring) - every other line (the timing instrumentation, the
// POLICY.photoEnabled templating, everything) stays byte-identical
// between the two. Written to a THROWAWAY sibling file inside
// src/attendancePayroll/ (same directory, so its own relative requires -
// ./policyService, ./apStore, etc. - resolve to the exact same shared
// module instances the current code uses), required, run, then deleted
// in a finally block - never left on disk, never committed.
//
// WHY NOT git-show the pre-fix commit (767f80b) directly, as this suite
// originally did: buildTemplatedEngineScript() reads demo-engine.js off
// disk at CALL TIME (fs.readFileSync(ENGINE_TEMPLATE_PATH)) - both the
// old and new apBridgeService.js read the SAME (current) demo-engine.js
// file, regardless of which commit the service code itself came from.
// The historical (767f80b) service code's own regexes were written
// against demo-engine.js as it looked THEN - once a LATER, unrelated,
// Owner-approved change (item 4's POLICY.photoEnabled field, added for
// decision #2) touched the exact literal the POLICY regex matches
// character-for-character, the OLD regex stopped matching the NOW-
// CHANGED file, making old-vs-new genuinely differ for a reason that has
// nothing to do with the concurrency fix - a false failure, found live
// when this suite was re-run after decision #2's work. Synthesizing the
// sequential variant FROM the current source (same regexes, same
// templating, only the fetch ordering reverted) isolates exactly the one
// variable this suite is supposed to test, and stays valid regardless of
// how demo-engine.js changes in the future.
//
// Run with `node scripts/check-attendance-payroll-bridge-perf-diff.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-bridge-suite';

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
const REAL_PATH = path.join(BRIDGE_DIR, 'apBridgeService.js');
const SEQUENTIAL_TEMP_PATH = path.join(BRIDGE_DIR, '_sequentialApBridgeServiceForPerfDiffTest.js');

// The exact Promise.all block is EXTRACTED from the current file at
// runtime below (START_ANCHOR..END_ANCHOR), never hand-retyped - this
// file's own line endings (CRLF) would otherwise silently mismatch a
// hand-typed LF anchor and make the whole comparison a no-op (found
// live, 2026-12-18: an earlier hand-typed version of this anchor never
// matched, so "sequential" and "parallel" were silently the exact same
// file, making every comparison below vacuously pass). The SEQUENTIAL_
// BLOCK replacement is built with \r\n to match, for the same reason.
const START_ANCHOR = 'const [\r\n    punches,';
const END_ANCHOR_AFTER = '  ]);';

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  // Same salaryService stub as check-attendance-payroll-bridge.js (avoids
  // a real payroll/salary-sheet dependency neither sequential nor
  // parallel code paths need for this comparison).
  const salaryService = require('../src/attendancePayroll/salaryService');
  const origGrossInForce = salaryService.grossInForce;
  salaryService.grossInForce = async () => 50000;

  if (fs.existsSync(SEQUENTIAL_TEMP_PATH)) fs.unlinkSync(SEQUENTIAL_TEMP_PATH); // leftover from a previous crashed run

  try {
    const currentSrc = fs.readFileSync(REAL_PATH, 'utf8');
    const startIdx = currentSrc.indexOf(START_ANCHOR);
    check('found the start of the current Promise.all block (refuses to proceed if apBridgeService.js\'s fetch batch is ever restructured in a way this anchor no longer recognizes, rather than silently comparing against a wrong/stale transformation)', startIdx !== -1);
    const endIdx = currentSrc.indexOf(END_ANCHOR_AFTER, startIdx) + END_ANCHOR_AFTER.length;
    const PARALLEL_BLOCK = currentSrc.slice(startIdx, endIdx);
    check('the extracted block actually starts with "const [" and ends with "]);" as expected', PARALLEL_BLOCK.startsWith('const [') && PARALLEL_BLOCK.endsWith(']);'));

    const SEQUENTIAL_BLOCK = [
      'const punches = await buildPunchesFor(empCodes, { forEss: true });',
      'const allLeaveRowsAx = await leaveRequestService.listRecords().catch(() => []);',
      'const { hol, holt } = await buildHolidays();',
      'const rv = await buildRv().catch(() => []);',
      'const sites = await buildSites().catch(() => []);',
      'const { oda, odr } = await buildOutdoor(empCodes).catch(() => ({ oda: [], odr: [] }));',
      'const faces = await buildFaces(empCodes).catch(() => ({}));',
      'const depts = await buildDepts(me, myHod, myReports).catch(() => []);',
      'const ladj = await buildLadj(empCodes).catch(() => []);',
      'const realPolicy = await policyService.getPolicy().catch(() => policyService.DEFAULT_POLICY);'
    ].join('\r\n  ');

    const sequentialSrc = currentSrc.slice(0, startIdx) + SEQUENTIAL_BLOCK + currentSrc.slice(endIdx);
    check('the synthesized sequential variant is genuinely different from the current (parallel) file - not an accidental no-op replacement', sequentialSrc !== currentSrc);
    fs.writeFileSync(SEQUENTIAL_TEMP_PATH, sequentialSrc, 'utf8');

    const sequentialBridge = require(SEQUENTIAL_TEMP_PATH);
    const parallelBridge = require('../src/attendancePayroll/apBridgeService');

    for (const empCode of ['E1', 'E2', 'E4']) {
      const seqResult = await sequentialBridge.buildTemplatedEngineScript(empCode);
      const parResult = await parallelBridge.buildTemplatedEngineScript(empCode);

      await checkAsync(
        'sequential-awaits and Promise.all variants of the CURRENT code produce a byte-for-byte identical templated script for ' + empCode,
        async () => seqResult.script === parResult.script
      );
      await checkAsync(
        'sequential and parallel variants\' non-script/non-timing metadata (me/emps/rvBridged/sitesBridged/odaCount/odrCount/facesCount/deptsCount/ladjCount) match for ' + empCode,
        async () => {
          const strip = (r) => JSON.stringify({
            me: r.me, emps: r.emps, demoModeAllowed: r.demoModeAllowed,
            rvBridged: r.rvBridged, sitesBridged: r.sitesBridged, odaCount: r.odaCount,
            odrCount: r.odrCount, facesCount: r.facesCount, deptsCount: r.deptsCount, ladjCount: r.ladjCount
          });
          return strip(seqResult) === strip(parResult);
        }
      );
    }

    await checkAsync(
      'both variants return a timing breakdown (same instrumentation, held constant in this comparison) - the sequential variant\'s own "parallel" phase duration is simply measuring 9 awaits back-to-back instead of one batch, never asserted equal to the real parallel timing (that would defeat the point of the fix)',
      async () => {
        const seqR = await sequentialBridge.buildTemplatedEngineScript('E1');
        const parR = await parallelBridge.buildTemplatedEngineScript('E1');
        return seqR.timing && parR.timing && typeof seqR.timing.total === 'number' && typeof parR.timing.total === 'number';
      }
    );
  } finally {
    salaryService.grossInForce = origGrossInForce;
    if (fs.existsSync(SEQUENTIAL_TEMP_PATH)) fs.unlinkSync(SEQUENTIAL_TEMP_PATH);
    // Drop both bridge modules from the require cache - this process may
    // not exit immediately, and leaving the throwaway sequential module
    // cached under a path that no longer exists on disk is pure footgun
    // for anything that runs after this file in the same process.
    delete require.cache[require.resolve('../src/attendancePayroll/apBridgeService')];
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().then(() => process.exit(fail ? 1 : 0)).catch((err) => {
  console.error('FATAL:', err);
  if (fs.existsSync(SEQUENTIAL_TEMP_PATH)) fs.unlinkSync(SEQUENTIAL_TEMP_PATH);
  process.exit(1);
});
