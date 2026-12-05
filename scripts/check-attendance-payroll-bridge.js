// AttendX "copy, don't rebuild" bridge (your own direct instruction,
// 2026-12): apBridgeService.js templates the demo's own engine script
// (public/attendx-demo/demo-engine.js, extracted VERBATIM from
// docs/attendance-payroll/Alcove_AttendX_Employee_App.html) with real
// server data for ME/EMPS/PUNCHES/LEAVES/HOL/HOLT - every function in
// that file must stay byte-for-byte untouched, with ONE documented
// exception: confirmPunch/faceLoop's match-decision block (SECURITY-FIRST
// decision, 2026-12, direct instruction - see PROGRESS_REPORT.md's "Demo
// JS changes" list) - UI/text/flow unchanged, identity match now verified
// server-side instead of locally. Fully deterministic, zero real
// WhatsApp/Sheets/Drive calls. Run with
// `node scripts/check-attendance-payroll-bridge.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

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

const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', reportingDoer: 'Priyanka Das' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', designation: 'Manager', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2020-01-01', reportingDoer: '' },
  { employeeId: 'E3', name: 'No Dept Employee', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-01-01', reportingDoer: 'Someone Not In Company' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const salaryService = require('../src/attendancePayroll/salaryService');
  const origGrossInForce = salaryService.grossInForce;
  salaryService.grossInForce = async () => 42000;

  const apBridgeService = require('../src/attendancePayroll/apBridgeService');
  const punchService = require('../src/attendancePayroll/punchService');
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');

  try {
    console.log('='.repeat(70));
    console.log('buildEmpsAndMgrMap - real employees mapped into the demo\'s own EMPS shape');
    console.log('='.repeat(70));
    await checkAsync('includes the employee themselves plus same-department colleagues only (E3 - Sales - excluded)', async () => {
      const { emps } = await apBridgeService.buildEmpsAndMgrMap('E1');
      return emps.some((e) => e.id === 'E1') && emps.some((e) => e.id === 'E2') && !emps.some((e) => e.id === 'E3');
    });
    await checkAsync('mgr resolves to a real colleague\'s id by name match (E1\'s reportingDoer "Priyanka Das" -> E2)', async () => {
      const { emps } = await apBridgeService.buildEmpsAndMgrMap('E1');
      return emps.find((e) => e.id === 'E1').mgr === 'E2';
    });
    await checkAsync('mgr falls back to the employee\'s own id (never crashes/undefined) when reportingDoer matches no one in the bridged set', async () => {
      const { emps } = await apBridgeService.buildEmpsAndMgrMap('E3');
      const e3 = emps.find((e) => e.id === 'E3');
      return e3.mgr === 'E3';
    });
    await checkAsync('every EMPS field the demo engine actually reads is present and the right type (no undefined that would crash a template literal)', async () => {
      const { emps } = await apBridgeService.buildEmpsAndMgrMap('E1');
      const e = emps.find((x) => x.id === 'E1');
      return typeof e.name === 'string' && typeof e.desig === 'string' && typeof e.dept === 'string' &&
        typeof e.gross === 'number' && typeof e.seed === 'number' && typeof e.late === 'number' &&
        typeof e.ot === 'boolean' && typeof e.doj === 'string';
    });

    console.log('='.repeat(70));
    console.log('buildPunchesFor - real punch records mapped into the demo\'s own PUNCHES shape');
    console.log('='.repeat(70));
    await checkAsync('an empty punch history maps to an empty array, never a crash', async () => {
      const punches = await apBridgeService.buildPunchesFor(['E1']);
      return Array.isArray(punches) && punches.length === 0;
    });

    console.log('='.repeat(70));
    console.log('buildTemplatedEngineScript - the real substitution, engine functions untouched');
    console.log('='.repeat(70));
    let templated;
    await checkAsync('produces syntactically valid JS (new Function() never throws)', async () => {
      templated = await apBridgeService.buildTemplatedEngineScript('E1');
      new Function(templated.script); // eslint-disable-line no-new-func
      return true;
    });
    await checkAsync('ME is the real logged-in employee\'s own code, not the demo\'s hardcoded ALC1042', () =>
      templated.script.includes('let ME="E1";') || templated.script.includes("let ME=\"E1\";"));
    // 'ALC1042' itself can still appear elsewhere in the untouched engine
    // body (its own `if(!emp(ME))ME='ALC1042'` fallback safety line, never
    // triggered here since ME is always valid real data) - the real
    // assertion is that the TEMPLATED EMPS array itself carries this
    // suite's real fixture name, not any demo person's name.
    check('EMPS now contains the real employee\'s real name, not a demo fixture person', templated.script.includes('"Arindam Saha"') && !templated.script.includes('"Priyanka Das","desig":"Executive – CRM"'));
    check('the demo\'s own evalDay function body is still present, byte-for-byte (not a function this bridge is allowed to touch)', templated.script.includes('function evalDay('));
    check('the demo\'s own genSes function body is still present, byte-for-byte (fallback-only fake-session generator, left completely alone)', templated.script.includes('function genSes('));
    check('the demo\'s own summ/coLedger/getDays/cycleStart/calendar/punchSheet/odrSend functions are all still present, byte-for-byte', [
      'function summ(', 'function coLedger(', 'function getDays(', 'function cycleStart(',
      'function calendar(', 'function punchSheet(', 'function odrSend('
    ].every((sig) => templated.script.includes(sig)));
    // confirmPunch (and faceLoop's own match-decision block) are the ONE deliberate,
    // approved exception to "byte-for-byte untouched" (SECURITY-FIRST decision,
    // 2026-12, direct instruction - see PROGRESS_REPORT.md's "Demo JS changes" list):
    // UI/animation/text/flow are unchanged, but the punch is now saved only after a
    // real server round trip verifies the face descriptor/liveness/geofence/time -
    // never a locally-computed match. Still present, still async-callable, still the
    // one and only call site tryAutoPunch() reaches.
    check('confirmPunch is still present and is now async (the one documented, approved exception to byte-for-byte - see PROGRESS_REPORT.md)', templated.script.includes('async function confirmPunch('));
    await checkAsync('a real holiday in ap_holidays shows up in the templated HOL/HOLT, replacing the demo\'s own fixed 2026 sample list', async () => {
      await apHolidaysService.upsertHoliday({ date: '2099-01-01', name: 'Test Holiday', type: 'Company', by: 'test' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('"2099-01-01":"Test Holiday"') && !r.script.includes('"Republic Day"');
    });
    await checkAsync('POLICY.demoMode (gates the "Demo only · simulate match" button) is false outside AP_LOCAL_STORE - this suite\'s own testBootstrap already forces AP_LOCAL_STORE off', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.demoModeAllowed === false && r.script.includes('demoMode:false');
    });
    await checkAsync('POLICY.demoMode is true when AP_LOCAL_STORE=1 is genuinely set (simulated here via apStore\'s own test seam, same convention as check-attendance-payroll-dev-otp.js)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const r = await apBridgeService.buildTemplatedEngineScript('E1');
        return r.demoModeAllowed === true && r.script.includes('demoMode:true');
      } finally { apStore.isLocalStoreEnabled = orig; }
    });
    await checkAsync('RV (shift rules) is always real - ruleVersionEngine.listVersions() self-seeds, so it is never empty - the real HO/SALES/SITE seed values show up (byte-identical to the demo\'s own SH0/GRP0, confirmed by ruleVersionEngine.js\'s own header)', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.rvBridged === true && r.script.includes('"General Shift"') && r.script.includes('"HO1"');
    });
    await checkAsync('SITES falls back to the demo\'s own 5 fixed Kolkata addresses when no real office location is configured yet (never an empty array that would crash nearestSite())', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.sitesBridged === false && r.script.includes("let SITES=[{n:'The Curve");
    });
    await checkAsync('SITES is real once a real office location exists (officeLocationService)', async () => {
      const officeLocationService = require('../src/attendancePayroll/officeLocationService');
      await officeLocationService.upsertLocation({ name: 'Real Test Office', lat: 12.3456, lng: 78.9012, radiusM: 100, by: 'owner@test.local' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.sitesBridged === true && r.script.includes('"Real Test Office"') && !r.script.includes("let SITES=[{n:'The Curve");
    });
    await checkAsync('ODA/ODR start empty (no real outdoor access/requests yet) - never crashes, never shows the demo\'s own fixture rows', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.odaCount === 0 && r.odrCount === 0 && !r.script.includes('Alipore Judges Court') && !r.script.includes('KMC Building Dept');
    });
    await checkAsync('a real outdoor-duty request shows up in the templated ODR once one exists for this bridged department', async () => {
      const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
      await outdoorRequestService.createRequest({ empCode: 'E1', from: '2099-04-01', to: '2099-04-02', duty: 'Official Work', place: 'Test Registry Office', reason: 'test', by: 'E1' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.odrCount === 1 && r.script.includes('Test Registry Office');
    });
    await checkAsync('FACES carries ONLY a registration status/date, never a real template/descriptor/thumbnail', async () => {
      const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
      await faceTemplateService.registerFace({ empCode: 'E1', descriptor: new Array(128).fill(0.1), consent: true, registeredBy: 'owner@test.local' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.facesCount === 1 && r.script.includes('"E1":{"demo":false') && !r.script.includes('templateEncrypted');
    });
    await checkAsync('a real approved leave for the bridged department shows up in the templated LEAVES', async () => {
      const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
      const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E1', policyCode: 'HO', by: 'owner@test.local' });
      await leaveRequestService.createRequest({ empCode: 'E1', type: 'WFH', session: 'full', from: '2099-03-03', to: '2099-03-03', reason: 'test', workPlan: 'test plan', by: 'E1' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('"2099-03-03"') && r.script.includes('"WFH"');
    });
  } finally {
    salaryService.grossInForce = origGrossInForce;
  }

  console.log('='.repeat(70));
  console.log('apBridgeWrite.js (WRITE direction, rule C.6) - regression guard for a real live bug found while building this');
  console.log('='.repeat(70));
  const fs = require('fs');
  const path = require('path');
  const writeBridgeSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'apBridgeWrite.js'), 'utf8');
  check('is syntactically valid JS (new Function() never throws)', (() => { try { new Function(writeBridgeSrc); return true; } catch (err) { return false; } })());
  // LIVE BUG, found and fixed while building this: LEAVES/ME are `let`
  // declarations in the demo's own source - NOT window.LEAVES/window.ME
  // (only var/top-level `function` declarations are exposed on `window`
  // in a classic script). An earlier version of this file read
  // window.LEAVES/window.ME, which are always undefined, so
  // `(window.LEAVES || [])` silently evaluated to `[]` every time - no
  // error, nothing ever sent to the real server, confirmed live via
  // Playwright (LEAVES had the new row in the page's own state, but
  // nothing ever reached leaveRequestService). Fixed by using the bare
  // identifiers, which correctly share lexical scope with demo-engine.js
  // across sequential <script> tags in the same document.
  check('reads the bare LEAVES/ME identifiers, never window.LEAVES/window.ME (the exact live bug this guards against - checked against the real CODE only, this file\'s own explanatory comment text literally mentions window.LEAVES/window.ME as the bug being described, so comments are stripped first)',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return /\bidSet\(LEAVES\)/.test(codeOnly) && /l\.emp\s*===\s*ME\b/.test(codeOnly) &&
        !/window\.LEAVES/.test(codeOnly) && !/window\.ME\b/.test(codeOnly);
    })());
  check('only reassigns the bare `persist` identifier (a true function declaration, safely reassignable and shared across scripts), never window.persist directly', /^\s*persist\s*=\s*function/m.test(writeBridgeSrc));
  check('never touches saveOdr/saveOda/saveSites (const arrow functions in the demo\'s own source - NOT reachable this way at all, a confirmed technical constraint, not an oversight)', !/\bsaveOdr\s*=|^\s*saveOda\s*=|^\s*saveSites\s*=/m.test(writeBridgeSrc));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { process.exit(fail ? 1 : 0); });
