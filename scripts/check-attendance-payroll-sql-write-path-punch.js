// Attendance & Payroll (WI) - SQL write-path wiring, punch-save mirror
// write (2026-12, pilot source-of-truth round). Covers
// punchService.recordPunch's new ap_punches/pilot_ap_punches mirror write
// and daily-attendance recompute trigger: strictly AP_PILOT_MODE-gated
// (zero behavior change when unset), a ONE-TIME write right after the
// real Redis/KV saveRecord (not on every later sface-status re-save), a
// SQL failure fails the WHOLE punch (no silent loss - direct
// instruction), and a recompute failure never fails the punch itself
// (fire-and-forget, logged). Fully deterministic - apPunchesSqlService
// and apDailyAttendanceRecomputeService are both stubbed here (same
// "stub the heavy/external dependency" convention as
// check-attendance-payroll-sface-verify.js stubs antiSpoofService/
// faceRecognitionWorkerPool) - this suite is about the WIRING, not a
// real MySQL round trip (that's check-attendance-payroll-sql-punches.js,
// real-SQL-only, separate). Run with
// `node scripts/check-attendance-payroll-sql-write-path-punch.js`.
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
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

const FAKE_EMPLOYEES = [
  { employeeId: 'WP1', name: 'Write Path Test Employee', department: 'WPDept', status: 'ACTIVE', contactNumber: '9830002001' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  process.env.AP_EMP_SESSION_SECRET = 'test-only-emp-session-secret';
  process.env.AP_FACE_ENCRYPTION_KEY = 'test-only-face-key';
  const origPilotMode = process.env.AP_PILOT_MODE;
  delete process.env.AP_PILOT_MODE;

  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const antiSpoofService = require('../src/attendancePayroll/antiSpoofService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const punchService = require('../src/attendancePayroll/punchService');
  const apPunchesSqlService = require('../src/attendancePayroll/sql/apPunchesSqlService');
  const apDailyAttendanceRecomputeService = require('../src/attendancePayroll/sql/apDailyAttendanceRecomputeService');

  const origAssessLiveness = antiSpoofService.assessLiveness;
  antiSpoofService.assessLiveness = async (frames) => {
    if (!Array.isArray(frames) || frames.length < 3) return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
    return { ok: true, avgScore: 0.95, minScore: 0.9, perFrame: frames.map(() => 0.95) };
  };
  const origAssessFrameQuality = antiSpoofService.assessFrameQuality;
  antiSpoofService.assessFrameQuality = () => ({ ok: true, scores: [] });
  const DUMMY_SPOOF_FRAMES = [{}, {}, {}];

  const origSqlSaveRecord = apPunchesSqlService.saveRecord;
  const origOnPunchRecorded = apDailyAttendanceRecomputeService.onPunchRecorded;
  let sqlSaveCalls = [];
  let recomputeCalls = [];
  let sqlSaveShouldThrow = false;
  let recomputeShouldThrow = false;
  apPunchesSqlService.saveRecord = async (record, checkSource) => {
    sqlSaveCalls.push({ record, checkSource });
    if (sqlSaveShouldThrow) throw new Error('simulated SQL failure');
    return record;
  };
  apDailyAttendanceRecomputeService.onPunchRecorded = async (punchRecord, checkSource) => {
    recomputeCalls.push({ punchRecord, checkSource });
    if (recomputeShouldThrow) throw new Error('simulated recompute failure');
    return [];
  };
  function resetCalls() { sqlSaveCalls = []; recomputeCalls = []; sqlSaveShouldThrow = false; recomputeShouldThrow = false; }

  const origConsoleError = console.error;
  let loggedErrors = [];
  console.error = (...args) => { loggedErrors.push(args.map(String).join(' ')); };
  let origDateNow;

  try {
    await officeLocationService.upsertLocation({ name: 'HQ', lat: 22.5517, lng: 88.3516, radiusM: 150, by: 'owner@test.local' });
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'WP1', policyCode: 'HO', by: 'owner@test.local' });
    const DESCRIPTOR = new Array(128).fill(0).map((_, i) => i * 0.001);
    const LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => DESCRIPTOR.map((n) => n + d));
    await faceTemplateService.registerFace({ empCode: 'WP1', descriptor: DESCRIPTOR, consent: true, registeredBy: 'owner@test.local' });

    // A controlled clock (Date.now mocked, same convention as
    // check-attendance-payroll-phase3.js) - point 6's spam/duplicate guard
    // treats two SAME-TYPE punches within 60s as a duplicate tap, merging
    // into the existing record WITHOUT re-running the SQL mirror write at
    // all - every distinct test case below must be spaced out past that
    // window (or alternate type) to actually exercise the wiring.
    origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    function advanceClock(ms) { fakeNow += ms; }

    console.log('='.repeat(70));
    console.log('SQL write-path wiring - punch-save mirror write (AP_PILOT_MODE gated)');
    console.log('='.repeat(70));

    await checkAsync('AP_PILOT_MODE unset (default) - a real punch succeeds and NEVER calls the SQL mirror write or recompute (zero behavior change)', async () => {
      delete process.env.AP_PILOT_MODE;
      resetCalls();
      const r = await punchService.recordPunch({ empCode: 'WP1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && sqlSaveCalls.length === 0 && recomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - a real punch succeeds AND mirrors into the SQL service with the same id/empCode/shiftDate, exactly once', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      const r = await punchService.recordPunch({ empCode: 'WP1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && sqlSaveCalls.length === 1
        && sqlSaveCalls[0].record.id === r.record.id
        && sqlSaveCalls[0].record.empCode === 'WP1'
        && Boolean(sqlSaveCalls[0].record.shiftDate)
        && sqlSaveCalls[0].checkSource === 'punch';
    });

    await checkAsync('AP_PILOT_MODE=1 - the same accepted punch also triggers a daily-attendance recompute for that employee/day (fire-and-forget, but called)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      advanceClock(70000); // past the same-type spam/duplicate window (the first test above already used type IN)
      const r = await punchService.recordPunch({ empCode: 'WP1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      await delay(20); // let the fire-and-forget recompute promise settle
      return r.ok === true && recomputeCalls.length === 1 && recomputeCalls[0].punchRecord.id === r.record.id;
    });

    await checkAsync('AP_PILOT_MODE=1 - a SQL mirror-write failure fails the WHOLE punch (no silent loss), with a clear error, and never reaches recompute', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      sqlSaveShouldThrow = true;
      advanceClock(70000); // past the same-type spam/duplicate window (the 2nd test above already used type OUT)
      const r = await punchService.recordPunch({ empCode: 'WP1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      await delay(20);
      return r.ok === false && /try again/i.test(r.error) && recomputeCalls.length === 0;
    });

    await checkAsync('AP_PILOT_MODE=1 - a recompute failure does NOT fail the punch itself (fire-and-forget, logged, not thrown to the caller)', async () => {
      process.env.AP_PILOT_MODE = '1';
      resetCalls();
      recomputeShouldThrow = true;
      loggedErrors = [];
      advanceClock(70000); // past the same-type spam/duplicate window (the prior IN test above)
      const r = await punchService.recordPunch({ empCode: 'WP1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      await delay(20);
      return r.ok === true && loggedErrors.some((l) => /recompute failed/i.test(l));
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    antiSpoofService.assessLiveness = origAssessLiveness;
    antiSpoofService.assessFrameQuality = origAssessFrameQuality;
    apPunchesSqlService.saveRecord = origSqlSaveRecord;
    apDailyAttendanceRecomputeService.onPunchRecorded = origOnPunchRecorded;
    console.error = origConsoleError;
    if (origDateNow) Date.now = origDateNow;
    if (origPilotMode === undefined) delete process.env.AP_PILOT_MODE; else process.env.AP_PILOT_MODE = origPilotMode;
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  require('./testBootstrap').printRealApiCostLine();
  console.log('='.repeat(70));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
