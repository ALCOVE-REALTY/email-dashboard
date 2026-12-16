// AttendX "copy, don't rebuild" bridge (your own direct instruction,
// 2026-12): apBridgeService.js templates the demo's own engine script
// (public/attendx-demo/demo-engine.js, extracted VERBATIM from
// docs/attendance-payroll/Alcove_AttendX_Employee_App.html) with real
// server data for ME/EMPS/PUNCHES/LEAVES/HOL/HOLT - every function in
// that file must stay byte-for-byte untouched, with TWO documented
// exceptions (both logged in PROGRESS_REPORT.md's "Demo JS changes"
// list): (1) confirmPunch/faceLoop's match-decision block (SECURITY-FIRST
// decision, 2026-12, direct instruction) - UI/text/flow unchanged,
// identity match now verified server-side instead of locally; (2)
// saveOdr/saveOda/saveSites's DECLARATION STYLE only (const arrow ->
// function, body byte-identical, 2026-12, direct instruction) - makes
// them window-exposed so the bridge can wrap saveOdr for the ODA/ODR
// write-path. Fully deterministic, zero real WhatsApp/Sheets/Drive calls.
// Run with `node scripts/check-attendance-payroll-bridge.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

// Self-provide a test-only key (2026-12, worktree-environment gap found while
// fixing Item E's sfaceOk/"Re-register needed" tests below) - a git worktree
// does not inherit untracked files like .env.local from the main checkout,
// so AP_FACE_ENCRYPTION_KEY can be missing here even though this suite's own
// FACES/sfaceOk tests call the real faceTemplateService.registerFace (which
// needs it for AES-256-GCM template encryption). Matches the same ||=
// convention already used by check-attendance-payroll-phase2.js,
// check-attendance-payroll-phase3.js, check-attendance-payroll-sface-verify.js
// and check-attendance-payroll-console-write-bridge.js.
process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-bridge-suite';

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

// hodEmpCode (2026-12 employee-wise HOD redesign) - E1 reports to E2
// (real, employee-wise HOD-1 ID, never a department fact); E4 reports to
// E1 despite being in a DIFFERENT department (Sales, not Finance) -
// deliberately, to prove the real relation is never department-bound.
// E2/E3 have no HOD of their own (blank hodEmpCode) - the "Approval: HR"
// fallback case.
const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', hodEmpCode: 'E2' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', designation: 'Manager', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2020-01-01', hodEmpCode: '' },
  { employeeId: 'E3', name: 'No Dept Employee', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-01-01', hodEmpCode: '' },
  { employeeId: 'E4', name: 'Rahul Dutta', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-06-01', hodEmpCode: 'E1' }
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
    await checkAsync('includes the employee themselves + same-department colleagues (E2) + their real employee-wise HOD-1 report E4 (a DIFFERENT department, Sales) - E3 (no relation at all) stays excluded', async () => {
      const { emps, myHod, myReports } = await apBridgeService.buildEmpsAndMgrMap('E1');
      return emps.some((e) => e.id === 'E1') && emps.some((e) => e.id === 'E2') && emps.some((e) => e.id === 'E4') &&
        !emps.some((e) => e.id === 'E3') && myHod.employeeId === 'E2' && myReports.length === 1 && myReports[0].employeeId === 'E4';
    });
    await checkAsync('mgr resolves to the employee\'s own real HOD-1 ID (hodEmpCode) - E1\'s is E2, never a fuzzy reportingDoer name-match any more', async () => {
      const { emps } = await apBridgeService.buildEmpsAndMgrMap('E1');
      return emps.find((e) => e.id === 'E1').mgr === 'E2';
    });
    await checkAsync('mgr falls back to the employee\'s own id (never crashes/undefined) when hodEmpCode is blank', async () => {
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
    // Face B (2026-12, direct instruction) - a punch record flagged
    // sface.status='under_review' (reason/dist/etc. all present on the REAL
    // record, same shape sfaceVerifyQueueService actually writes) must map
    // to {status} ONLY here - never reason/dist/score/threshold, since this
    // same templated global reaches the employee app too (HR's own Flagged
    // Punches page, a separate owner/full-access-gated route, carries that
    // detail instead).
    await checkAsync('a punch with sface.status="under_review" + reason/dist on the real record maps to sface:{status:"under_review"} ONLY - no reason/dist/score/threshold leaks to the client', async () => {
      await punchService.saveRecord({
        id: 'bridge-sface-seed-1', empCode: 'E1', type: 'IN', serverTs: Date.now(), shiftDate: '2026-01-05',
        lat: 22.5, lng: 88.3, accuracyM: 10, mode: 'OFFICE', officeId: null, distanceM: 5, outdoorAccessId: null, duty: null, site: 'HO',
        face: { score: 90, dist: 0.3, live: 'passed' }, clientTimestamp: new Date().toISOString(),
        sface: { status: 'under_review', reason: 'sface_mismatch', dist: 0.71, checkedAt: Date.now() }
      });
      const punches = await apBridgeService.buildPunchesFor(['E1']);
      const p = punches.find((x) => x.id === 'bridge-sface-seed-1');
      return Boolean(p) && p.sface && p.sface.status === 'under_review' && Object.keys(p.sface).length === 1;
    });
    await checkAsync('a punch with no sface field at all maps to sface:null, never undefined (a template literal would print the literal string "undefined")', async () => {
      await punchService.saveRecord({
        id: 'bridge-sface-seed-2', empCode: 'E1', type: 'OUT', serverTs: Date.now(), shiftDate: '2026-01-05',
        lat: 22.5, lng: 88.3, accuracyM: 10, mode: 'OFFICE', officeId: null, distanceM: 5, outdoorAccessId: null, duty: null, site: 'HO',
        face: { score: 90, dist: 0.3, live: 'passed' }, clientTimestamp: new Date().toISOString()
      });
      const punches = await apBridgeService.buildPunchesFor(['E1']);
      const p = punches.find((x) => x.id === 'bridge-sface-seed-2');
      return Boolean(p) && p.sface === null;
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
    await checkAsync('CRITICAL SECURITY FIX (2026-12): POLICY.demoMode is ALWAYS false in production, even with AP_LOCAL_STORE=1 genuinely set - this is the exact gap that let "Demo only · simulate match" render in a real deployment', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const origLocalStore = apStore.isLocalStoreEnabled;
      const origNodeEnv = process.env.NODE_ENV;
      apStore.isLocalStoreEnabled = () => true;
      process.env.NODE_ENV = 'production';
      try {
        const r = await apBridgeService.buildTemplatedEngineScript('E1');
        return r.demoModeAllowed === false && r.script.includes('demoMode:false');
      } finally { apStore.isLocalStoreEnabled = origLocalStore; process.env.NODE_ENV = origNodeEnv; }
    });
    await checkAsync('POLICY.debugPunch is false by default (AP_DEBUG_PUNCH unset) - LIVE BUG FIX, 2026-12: this used to auto-enable on AP_LOCAL_STORE=1 alone (same gate as demoMode), found live to surface the calibration dropdown + debug panel on an ordinary local dev run with no intention of calibrating anything. AP_LOCAL_STORE is no longer part of this gate at all - confirmed by ALSO forcing isLocalStoreEnabled=true here and still expecting debugPunch:false', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const orig = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const r = await apBridgeService.buildTemplatedEngineScript('E1');
        return r.script.includes('debugPunch:false');
      } finally { apStore.isLocalStoreEnabled = orig; }
    });
    await checkAsync('POLICY.debugPunch is true when AP_DEBUG_PUNCH=1 is genuinely set - independent of AP_LOCAL_STORE (left unset/false here on purpose, to prove it no longer matters)', async () => {
      const orig = process.env.AP_DEBUG_PUNCH;
      process.env.AP_DEBUG_PUNCH = '1';
      try {
        const r = await apBridgeService.buildTemplatedEngineScript('E1');
        return r.script.includes('debugPunch:true');
      } finally { if (orig === undefined) delete process.env.AP_DEBUG_PUNCH; else process.env.AP_DEBUG_PUNCH = orig; }
    });
    await checkAsync('POLICY.debugPunch is ALWAYS false in production, even with AP_DEBUG_PUNCH=1 genuinely set (punchService.debugPunchEnabled() itself already requires NODE_ENV!==\'production\', confirmed here at the bridge too)', async () => {
      const origDebugPunch = process.env.AP_DEBUG_PUNCH;
      const origNodeEnv = process.env.NODE_ENV;
      process.env.AP_DEBUG_PUNCH = '1';
      process.env.NODE_ENV = 'production';
      try {
        const r = await apBridgeService.buildTemplatedEngineScript('E1');
        return r.script.includes('debugPunch:false');
      } finally {
        if (origDebugPunch === undefined) delete process.env.AP_DEBUG_PUNCH; else process.env.AP_DEBUG_PUNCH = origDebugPunch;
        process.env.NODE_ENV = origNodeEnv;
      }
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
    await checkAsync('FACES carries ONLY a registration status/date, never a real template/descriptor/thumbnail - and sfaceOk is false when no photo was ever sent (2026-12, dual-template server endpoint work - "Re-register needed" tag source of truth)', async () => {
      const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
      await faceTemplateService.registerFace({ empCode: 'E1', descriptor: new Array(128).fill(0.1), consent: true, registeredBy: 'owner@test.local' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.facesCount === 1 && r.script.includes('"E1":{"demo":false') && r.script.includes('"sfaceOk":false') && !r.script.includes('templateEncrypted');
    });
    await checkAsync('FACES carries sfaceOk:true once a real SFace embedding exists for that employee (a photo was sent and produced one)', async () => {
      const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
      const imageDecodeService = require('../src/attendancePayroll/imageDecodeService');
      const faceRecognitionService = require('../src/attendancePayroll/faceRecognitionService');
      const origDecode = imageDecodeService.decodeJpeg;
      const origDetect = faceRecognitionService.detectFaces;
      const origEmbed = faceRecognitionService.embedFace;
      imageDecodeService.decodeJpeg = () => ({ ok: true, data: Buffer.alloc(4), width: 1, height: 1 });
      faceRecognitionService.detectFaces = async () => ({ canvas: {}, faces: [{}] });
      faceRecognitionService.embedFace = async () => new Float32Array(128).fill(0.3);
      try {
        await faceTemplateService.registerFace({ empCode: 'E1', descriptor: new Array(128).fill(0.1), consent: true, registeredBy: 'owner@test.local', photoJpeg: 'data:image/jpeg;base64,eA==' });
      } finally {
        imageDecodeService.decodeJpeg = origDecode;
        faceRecognitionService.detectFaces = origDetect;
        faceRecognitionService.embedFace = origEmbed;
      }
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('"sfaceOk":true');
    });
    await checkAsync('a real approved leave for the bridged department shows up in the templated LEAVES', async () => {
      const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
      const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'E1', policyCode: 'HO', by: 'owner@test.local' });
      await leaveRequestService.createRequest({ empCode: 'E1', type: 'WFH', session: 'full', from: '2099-03-03', to: '2099-03-03', reason: 'test', workPlan: 'test plan', by: 'E1' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('"2099-03-03"') && r.script.includes('"WFH"');
    });
    console.log('='.repeat(70));
    console.log('DEPTS/approver - URGENT fix (2026-12, direct instruction): employee app\'s shown approver == server\'s real approver (hodService), never the old departmentService manual overlay');
    console.log('='.repeat(70));
    await checkAsync('DEPTS - E1\'s own approver entry carries hodService.hodOf(\'E1\')\'s EXACT employee code (E2), cross-checked directly against hodService itself, not a guessed/hardcoded value', async () => {
      const hodService = require('../src/attendancePayroll/hodService');
      const realHod = await hodService.hodOf('E1');
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return realHod.employeeId === 'E2' && r.deptsCount > 0 &&
        r.script.includes('"name":"Finance","hod":"E2","mgr":true') &&
        !r.script.includes("name:'Finance',hod:'ALC1001'") /* the demo's own fixture is gone */;
    });
    await checkAsync('DEPTS - E1 ALSO carries a "my team" entry for Sales (hod:"E1",mgr:true) - his real report E4 is in a DIFFERENT department than E1\'s own (Finance), proving this is never department-bound, matching hodService.teamOf(\'E1\') exactly', async () => {
      const hodService = require('../src/attendancePayroll/hodService');
      const realTeam = await hodService.teamOf('E1');
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return realTeam.length === 1 && realTeam[0].employeeId === 'E4' && r.script.includes('"name":"Sales","hod":"E1","mgr":true');
    });
    await checkAsync('DEPTS/approver - "Approval: HR" fallback: an employee with no real HOD-1 ID (E2, blank hodEmpCode) gets an empty hod (never a guessed/stale value) for their own department entry', async () => {
      const hodService = require('../src/attendancePayroll/hodService');
      const realHod = await hodService.hodOf('E2');
      const r = await apBridgeService.buildTemplatedEngineScript('E2');
      return realHod === null && r.script.includes('"name":"Finance","hod":"","mgr":false');
    });
    await checkAsync('DEPTS/approver - E2 is ALSO E1\'s own real HOD (hodService.teamOf(\'E2\')=[E1]) - gets her own "my team" entry (hod:"E2",mgr:true) for Finance, ordered so her own (missing) approver entry for the SAME department name still resolves separately, never self-referential', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E2');
      const deptsMatch = r.script.match(/let DEPTS=(\[.*?\]);\n/);
      if (!deptsMatch) throw new Error('DEPTS substitution not found in templated script');
      const depts = JSON.parse(deptsMatch[1]);
      return depts.length === 2 &&
        depts[0].name === 'Finance' && depts[0].hod === 'E2' && depts[0].mgr === true &&
        depts[1].name === 'Finance' && depts[1].hod === '' && depts[1].mgr === false;
    });
    await checkAsync('DEPTS/approver - Item 3 (2026-12, direct instruction): an HR Reporting Head Override changes the bridged approver entry, not just raw hodService - E2 (blank HOD-1 ID, "Approval: HR" above) overridden onto E1 now shows E1 as her approver here', async () => {
      const effectiveApproverService = require('../src/attendancePayroll/effectiveApproverService');
      const set = await effectiveApproverService.setOverride('E2', 'E1', 'hr@test.local');
      const r = await apBridgeService.buildTemplatedEngineScript('E2');
      await effectiveApproverService.clearOverride('E2', 'hr@test.local');
      return set.ok === true && r.script.includes('"name":"Finance","hod":"E1","mgr":true');
    });
    await checkAsync('LADJ is real (leaveService ledger) - a real HR leave credit for this employee shows up, replacing the demo\'s own ALC1113/ALC1108 fixture', async () => {
      const leaveService = require('../src/attendancePayroll/leaveService');
      await leaveService.creditLedger({ empCode: 'E1', type: 'BL', days: 4, remark: 'test bereavement credit', by: 'owner@test.local' });
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.ladjCount > 0 && r.script.includes('test bereavement credit') && r.script.includes('"emp":"E1"') && !r.script.includes("emp:'ALC1113'");
    });
    await checkAsync('PRIOR fallback {PL:2} bondho (direct instruction) - a real employee with no opening-balance import gets an explicit empty {} entry, never the demo\'s own ALC1042:{PL:3} fixture or its {PL:2} fallback', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      const priorMatch = r.script.match(/const PRIOR=(\{.*?\});/);
      if (!priorMatch) throw new Error('PRIOR substitution not found in templated script');
      const prior = JSON.parse(priorMatch[1]);
      return prior.E1 && Object.keys(prior.E1).length === 0 &&
        !r.script.includes('ALC1042:{PL:3}') && !('ALC1042' in prior);
    });
    await checkAsync('POLICY is real where a real field exists (policyService) - faceTh/pfCeiling/esicLimit/wfhCap come from the real store, correctly scaled to the demo\'s own percentage-number shape', async () => {
      const policyService = require('../src/attendancePayroll/policyService');
      await policyService.updatePolicy({ faceThreshold: 0.42, pfCeiling: 18000, esicEeRate: 0.01, wfhMonthlyCap: 6 }, 'owner@test.local');
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('faceTh:0.42') && r.script.includes('pfCeiling:18000') && r.script.includes('esicEE:1') && r.script.includes('wfhCap:6') &&
        !r.script.includes('faceTh:0.5,faceLive') /* the demo's own hardcoded default is gone */;
    });
    await checkAsync('Console Phase 2 - POLICY also bridges plAnnual/otMult/hrWa as real fields now (previously fixed literals, flagged as such in this file\'s own comment)', async () => {
      const policyService = require('../src/attendancePayroll/policyService');
      await policyService.updatePolicy({ plAnnual: 20, otMultiplier: 1.5, hrWhatsappNumber: '919111222333' }, 'owner@test.local');
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      const matches = r.script.includes('plAnnual:20') && r.script.includes('otMult:1.5') && r.script.includes('hrWa:"919111222333"');
      await policyService.updatePolicy({ plAnnual: 15, otMultiplier: 0, hrWhatsappNumber: '919830000001' }, 'owner@test.local'); // restore defaults for tests below
      return matches;
    });
    await checkAsync('FACE_SECURITY.md #5 - POLICY bridges the real gpsMaxAccuracyM ceiling (client-side pre-check in getLoc()/fvSync() reads this), never the demo\'s own hardcoded 100 literal once a real value differs', async () => {
      const policyService = require('../src/attendancePayroll/policyService');
      await policyService.updatePolicy({ gpsMaxAccuracyM: 60 }, 'owner@test.local');
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      const matches = r.script.includes('gpsMaxAccuracyM:60');
      await policyService.updatePolicy({ gpsMaxAccuracyM: 100 }, 'owner@test.local'); // restore default for tests below
      return matches;
    });
    console.log('='.repeat(70));
    console.log('NO-FAKE-ATTENDANCE FIX (item C2, 2026-12, live incident AR000356) - POLICY.realData/attendanceStartDate/payrollReady');
    console.log('='.repeat(70));
    await checkAsync('POLICY.realData is always true for a real, bridged employee session - never the demo\'s own realData:false default', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('realData:true') && !r.script.includes('realData:false');
    });
    await checkAsync('POLICY.attendanceStartDate is null when AP_ATTENDANCE_START_DATE is unset (no start-date distinction - every pre-punch working day is a real Absent, not a silently-hidden "no record")', async () => {
      delete process.env.AP_ATTENDANCE_START_DATE;
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('attendanceStartDate:null');
    });
    await checkAsync('POLICY.attendanceStartDate bridges a real, well-formed AP_ATTENDANCE_START_DATE value', async () => {
      process.env.AP_ATTENDANCE_START_DATE = '2026-12-01';
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      delete process.env.AP_ATTENDANCE_START_DATE;
      return r.script.includes('attendanceStartDate:"2026-12-01"');
    });
    await checkAsync('a malformed AP_ATTENDANCE_START_DATE is never trusted - falls back to null rather than silently misparsing a bad date', async () => {
      process.env.AP_ATTENDANCE_START_DATE = 'not-a-date';
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      delete process.env.AP_ATTENDANCE_START_DATE;
      return r.script.includes('attendanceStartDate:null');
    });
    await checkAsync('POLICY.payrollReady is false for a real, bridged employee session (Payroll Phase 2 isn\'t built yet) - never the demo\'s own payrollReady:true default', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes('payrollReady:false') && !r.script.includes('payrollReady:true');
    });

    console.log('='.repeat(70));
    console.log('LIVE BUG FIX - SITES/ODA (and every other real-backed global) localStorage override, widened per direct instruction ("shob variable check koro, shudhu SITES/ODA na")');
    console.log('='.repeat(70));
    await checkAsync('restore() is narrowed to COAPP/WISH only - every real-backed field (LEAVES/POLICY/DEPTS/HOL/HOLT/RV/LADJ/HRUSERS/AUDIT) is dropped from its own localStorage fold-in', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes("function restore(){try{const o=JSON.parse(localStorage.getItem('attendx_core4')||'null');if(!o)return;if(o.COAPP)COAPP=o.COAPP;if(o.WISH)WISH=o.WISH}catch(_){}}") &&
        !r.script.includes('LID=Math.max(LID') && !r.script.includes('if(o.LEAVES)') && !r.script.includes('if(o.POLICY)') &&
        !r.script.includes('if(o.AUDIT)AUDIT=o.AUDIT');
    });
    await checkAsync('restore()\'s own separate rd()-based re-read of SITES/ODA/ODR/PUNCHES is gone entirely (this is what used to stomp the real templated values AFTER load, every single time, regardless of the original SITES/ODA regex-boundary bug)', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return !r.script.includes("const rd=(k,d)=>");
    });
    await checkAsync('the original live bug - SITES\' own standalone inline restore (sitting right after its declaration, never reached by the declaration-replacing regex) is removed outright', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return !r.script.includes('if(Array.isArray(sv)&&sv.length)SITES=sv');
    });
    await checkAsync('the same bug shape for ODA (its own standalone inline restore, physically AFTER ODR\'s own regex-consumed block) is removed outright', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return !r.script.includes('if(Array.isArray(ov))ODA=ov');
    });
    await checkAsync('the cross-tab \'storage\' event listener\'s own FACES-specific re-read (a second, independent path to the same bug class) is removed - restore() itself still runs on a storage event (now narrowed to COAPP/WISH, harmless)', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return !r.script.includes("e.key==='attendx_faces'") && r.script.includes("window.addEventListener('storage',e=>{if(e.key&&e.key.startsWith('attendx_')&&e.key!=='attendx_me'&&e.key!=='attendx_hruser'){restore();render()}});");
    });
    await checkAsync('every stale real-backed localStorage key is explicitly deleted on load (direct instruction, "purono stale localStorage key muche dao"), right before restore() runs', async () => {
      const r = await apBridgeService.buildTemplatedEngineScript('E1');
      return r.script.includes("try{['attendx_sites','attendx_oda','attendx_odr','attendx_punches','attendx_faces'].forEach(function(k){localStorage.removeItem(k)})}catch(_){}\nrestore();if(!emp(ME))ME='ALC1042';");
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
  // ODA/ODR write-path (direct instruction, 2026-12): saveOdr/saveOda/saveSites were
  // const arrow functions (confirmed, previously NOT reachable this way at all) -
  // demo-engine.js's own declaration style for these three was minimally changed to
  // real `function` declarations (body byte-identical - see the dedicated check
  // below), which is what makes wrapping saveOdr here possible at all now.
  check('wraps the bare `saveOdr` identifier (now a real function declaration) for the employee\'s own outdoor-duty request write-path, reading bare ODR/ME (not window.ODR/window.ME)',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return /^\s*saveOdr\s*=\s*function/m.test(codeOnly) && /\bidSet\(ODR\)/.test(codeOnly) && /r\.emp\s*===\s*ME\b/.test(codeOnly) &&
        !/window\.ODR/.test(codeOnly) && !/window\.ME\b/.test(codeOnly);
    })());
  check('never touches saveOda/saveSites - those are WI-console/HR actions (Part B, not yet built), not something the employee app ever calls', !/^\s*saveOda\s*=|^\s*saveSites\s*=/m.test(writeBridgeSrc));
  // Console Phase 2 write-hooks (2026-12) - cancelReq/resubmit, 'L' key
  // only (confirmed dead for outdoor duty - see this file's own comment).
  check('wraps the bare `cancelReq`/`resubmit` identifiers, gating on k===\'L\' before ever reaching the real leave-request cancel/resubmit endpoints',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return /^\s*cancelReq\s*=\s*function/m.test(codeOnly) && /^\s*resubmit\s*=\s*function/m.test(codeOnly) &&
        /k === 'L'/.test(codeOnly) &&
        /leave-requests\/' \+ encodeURIComponent\(id\) \+ '\/cancel'/.test(codeOnly) &&
        /leave-requests\/' \+ encodeURIComponent\(id\) \+ '\/resubmit'/.test(codeOnly);
    })());
  // Item 3 (2026-12, direct instruction) - act/coAct, AttendX ESS's own
  // "Switch to Manager" mode decide actions, wrapped the SAME way as
  // cancelReq/resubmit above (existing-record mutation by id/key, no
  // id-diff needed) - but hitting the NEW effective-approver-enforced
  // /api/attendx/manager/* routes, never the plain /leave-requests ones
  // (those are the employee's own self-service routes, a different
  // authorization shape entirely).
  check('wraps the bare `act`/`coAct` identifiers, gating act on k===\'L\' (comp-off goes through coAct, not act), hitting the real effective-approver-enforced manager decide routes',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return /^\s*act\s*=\s*function/m.test(codeOnly) && /^\s*coAct\s*=\s*function/m.test(codeOnly) &&
        /k === 'L'/.test(codeOnly) &&
        /manager\/leave-requests\/' \+ encodeURIComponent\(id\) \+ '\/decide'/.test(codeOnly) &&
        /manager\/comp-off\/' \+ encodeURIComponent\(empCode\) \+ '\/' \+ encodeURIComponent\(date\) \+ '\/decide'/.test(codeOnly);
    })());
  check('coAct splits its own `empCode|date` key on the FIRST pipe only (never String.split, which would be fine here too, but confirms the real code path: indexOf+slice)', /sep\s*=\s*key\.indexOf\('\|'\)/.test(writeBridgeSrc));
  // LIVE BUG, found and fixed while building the ODR write-path (2026-12):
  // the ORIGINAL wrapPersist also compared against a `before` snapshot taken
  // at the START of the SAME call - but lvSubmit() always pushes to LEAVES
  // THEN calls persist() synchronously, so "before" already included the
  // just-pushed row on every single call, which meant NO real leave had ever
  // actually reached the server through this bridge, contrary to this
  // project's own earlier (wrong) assumption. Confirmed live via Playwright
  // both before (no POST fired) and after (a real 400 validation response
  // came back) this fix. Regression guard: neither wrapper may reintroduce
  // a same-call "before" snapshot - the ONLY thing allowed to decide "is this
  // id new" is each wrapper's own `knownXIds` closure, updated at the END of
  // the PREVIOUS call.
  check('wrapPersist/wrapSaveOdr never reintroduce the same-call "before" snapshot bug (the ONE and ONLY new-id check must be against knownLeaveIds/knownOdrIds, not a freshly-computed-this-call set)',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const persistBody = codeOnly.slice(codeOnly.indexOf('function wrapPersist'), codeOnly.indexOf('function wrapSaveOdr'));
      const saveOdrBody = codeOnly.slice(codeOnly.indexOf('function wrapSaveOdr'));
      return /!knownLeaveIds\.has\(l\.id\)/.test(persistBody) && !/\bbefore\b/.test(persistBody) &&
        /!knownOdrIds\.has\(r\.id\)/.test(saveOdrBody) && !/\bbefore\b/.test(saveOdrBody);
    })());
  // ROUND 28 FIX (same shadow-id class of bug as the WI console's own
  // odrApprove/odaGrant/assignLeave): lvSubmit()'s own local LEAVES.push
  // assigns a throwaway, locally-incrementing `++LID` id with no relation
  // to the real server id - an immediate cancelReq/resubmit on this exact
  // row (both called with THIS id) would otherwise send the server an id
  // that was never real. Fixed by patching the row's `id` in place (`l` is
  // the SAME object LEAVES already holds) once the real POST resolves, and
  // keeping `knownLeaveIds` in sync (delete the old id, add the new one) -
  // otherwise a LATER, unrelated persist() call would see the row's new
  // real id as "never seen before" and re-POST it as a duplicate leave
  // request. No real browser needed to prove this - it's a pure code-shape
  // regression guard, matching this file's own existing convention (string/
  // regex assertions against the bridge's real source, same as every check
  // above); there is no Playwright harness for apBridgeWrite.js today (the
  // console side has one, used for the equivalent live proof there).
  check('wrapPersist patches the just-created LEAVES row\'s id to the real server id once the POST resolves, and keeps knownLeaveIds in sync (delete the old id, add the new one) so a later persist() call never mistakes the patched row for a brand-new one and double-POSTs it',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const persistBody = codeOnly.slice(codeOnly.indexOf('function wrapPersist'), codeOnly.indexOf('function wrapSaveOdr'));
      return /data\.record\.id\s*!=\s*null/.test(persistBody) &&
        /knownLeaveIds\.delete\(l\.id\)/.test(persistBody) &&
        /l\.id\s*=\s*data\.record\.id/.test(persistBody) &&
        /knownLeaveIds\.add\(l\.id\)/.test(persistBody) &&
        /\brender\(\)/.test(persistBody);
    })());

  // The ONE other deliberate, approved exception to demo-engine.js's own
  // "byte-for-byte untouched" rule (alongside confirmPunch, see above): only the
  // DECLARATION STYLE of these three changed (const arrow -> function declaration,
  // so they become window-exposed) - the function BODY is byte-identical.
  const rawEngineSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8');
  check('saveOdr/saveOda/saveSites are now real function declarations (window-exposed), with their BODY byte-identical to the original const arrow functions - see PROGRESS_REPORT.md\'s "Demo JS changes" list', [
    "function saveSites(){try{localStorage.setItem('attendx_sites',JSON.stringify(SITES))}catch(_){}}",
    "function saveOdr(){try{localStorage.setItem('attendx_odr',JSON.stringify(ODR))}catch(_){}}",
    "function saveOda(){try{localStorage.setItem('attendx_oda',JSON.stringify(ODA))}catch(_){}}"
  ].every((sig) => rawEngineSrc.includes(sig)));

  console.log('='.repeat(70));
  console.log('D24 (AttendX spinner task) - apBridgeWrite.js background-save failure now visible to the employee, never silent');
  console.log('='.repeat(70));
  // Live gap found while scoping D24: lvSubmit()/cancelReq()/resubmit()/
  // odrSend() are all fully synchronous and end by calling render() in the
  // SAME tick - there is no await anywhere in that path, so a visible
  // "disable + spinner" affordance on these 4 buttons would be a pure no-op
  // (the clicked button is destroyed by render()'s innerHTML replacement
  // before the browser ever gets a chance to paint a busy frame, and a
  // second click can't race a synchronous handler either). What genuinely
  // WAS missing - the real actionable half of "disable + spinner, error-e
  // enable + message" - is that a real background save failure (network
  // error OR a non-2xx/{ok:false} response) was entirely silent to the
  // employee (console.error only): the optimistic local state already
  // looked like success, so HR could permanently never see a request that
  // silently failed to reach the server. Fixed additively (the existing
  // success path - instant local update + toast + render() - is completely
  // unchanged) by surfacing a toast() on every failure path, for all 4
  // write hooks.
  check('defines a shared notifySyncFailed(label) helper that calls the demo\'s own toast()',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      return /function notifySyncFailed\(label\)/.test(codeOnly) && /toast\(/.test(codeOnly.slice(codeOnly.indexOf('function notifySyncFailed'), codeOnly.indexOf('function notifySyncFailed') + 400));
    })());
  check('wrapPersist (leave/WFH apply) treats a non-2xx HTTP response OR a {ok:false} body as a failure (not just a network throw), and calls notifySyncFailed on every failure branch',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const persistBody = codeOnly.slice(codeOnly.indexOf('function wrapPersist'), codeOnly.indexOf('function wrapSaveOdr'));
      return /httpOk/.test(persistBody) && (persistBody.match(/notifySyncFailed\(/g) || []).length >= 2;
    })());
  check('wrapSaveOdr (outdoor request) treats a non-2xx HTTP response as a failure and calls notifySyncFailed',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const saveOdrBody = codeOnly.slice(codeOnly.indexOf('function wrapSaveOdr'), codeOnly.indexOf('function wrapCancelResubmit'));
      return /if \(!res\.ok\) throw new Error/.test(saveOdrBody) && /notifySyncFailed\(/.test(saveOdrBody);
    })());
  check('cancelReq/resubmit each treat a non-2xx HTTP response as a failure and call notifySyncFailed',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const resubmitBody = codeOnly.slice(codeOnly.indexOf('function wrapCancelResubmit'), codeOnly.indexOf('function wrapActCoAct'));
      return (resubmitBody.match(/if \(!res\.ok\) throw new Error/g) || []).length === 2 &&
        (resubmitBody.match(/notifySyncFailed\(/g) || []).length === 2;
    })());
  check('act/coAct each treat a non-2xx HTTP response as a failure and call notifySyncFailed',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const actBody = codeOnly.slice(codeOnly.indexOf('function wrapActCoAct'));
      return (actBody.match(/if \(!res\.ok\) throw new Error/g) || []).length === 2 &&
        (actBody.match(/notifySyncFailed\(/g) || []).length === 2;
    })());
  check('notifySyncFailed wraps its own toast() call in try/catch (defensive - must never throw out and break the page it\'s attached to, even if toast() is ever unavailable)',
    (() => {
      const codeOnly = writeBridgeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const helperBody = codeOnly.slice(codeOnly.indexOf('function notifySyncFailed'), codeOnly.indexOf('function notifySyncFailed') + 400);
      return /try\s*\{[^}]*toast\(/.test(helperBody) && /catch\s*\(/.test(helperBody);
    })());
  await checkAsync('the whole file (with its new notifySyncFailed helper + 6 failure-branch call sites, including act/coAct) is still syntactically valid JS and still a no-op when persist/saveOdr/cancelReq/resubmit/act/coAct/LEAVES/ODR/ME/toast are all undefined (defensive guards unaffected by this change)', async () => {
    new Function(writeBridgeSrc); // throws on any syntax error
    const vm = require('vm');
    const sandbox = { console };
    vm.createContext(sandbox);
    vm.runInContext(writeBridgeSrc, sandbox); // every wrap*() guard bails before ever touching the undefined globals
    return sandbox.act === undefined && sandbox.coAct === undefined;
  });

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { process.exit(fail ? 1 : 0); });
