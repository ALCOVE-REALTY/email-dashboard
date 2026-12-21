// Attendance & Payroll - pilot SQL mirror of punch-attempt telemetry
// (feature/punch-observability, 2026-12-21). Fully deterministic, zero real
// SQL/Drive/WhatsApp/Claude calls: apAuditSqlService.logSettingsAudit is
// replaced by a recording stub, and the pilot flag is toggled via the env var
// only for the duration of each check.
// Run: node scripts/check-attendance-payroll-punch-attempt-audit.js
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

(async () => {
  await require('./testBootstrap').setupTestEnvironment();
  delete process.env.AP_PILOT_MODE;
  const apAuditSqlService = require('../src/attendancePayroll/sql/apAuditSqlService');
  const mirror = require('../src/attendancePayroll/punchAttemptAuditMirror');
  const punchService = require('../src/attendancePayroll/punchService');
  const nonceService = require('../src/attendancePayroll/attemptNonceService');

  const realLog = apAuditSqlService.logSettingsAudit;
  let calls = [];
  const useRecordingStub = () => { calls = []; apAuditSqlService.logSettingsAudit = async (group, entry, source) => { calls.push({ group, entry, source }); }; };
  const pilot = (on) => { if (on) process.env.AP_PILOT_MODE = '1'; else delete process.env.AP_PILOT_MODE; };
  // Fire-and-forget calls resolve on a later microtask - let them settle.
  const settle = () => new Promise((r) => setImmediate(r));

  try {
    // ---------- gating ----------
    useRecordingStub(); pilot(false);
    await punchService.logRejection('EMP1', 'no_gps');
    const n1 = await nonceService.issueNonce('EMP1');
    await nonceService.consumeNonce(n1.nonce, 'EMP1');
    await settle();
    check('pilot mode OFF: nothing is ever mirrored (rejection + nonce issue + nonce consume all no-op)', calls.length === 0);

    // ---------- rejection mirror ----------
    useRecordingStub(); pilot(true);
    await punchService.logRejection('EMP1', 'not_registered');
    await settle();
    check('pilot ON: a rejection is mirrored once, in the punch-rejections group', calls.length === 1 && calls[0].group === 'attendance-payroll-punch-rejections');
    check('rejection entry: action "rejected", after.empCode + after.reason, source = empCode', calls[0].entry.action === 'rejected' && calls[0].entry.after.empCode === 'EMP1' && calls[0].entry.after.reason === 'not_registered' && calls[0].entry.source === 'EMP1');
    check('check_source fits the VARCHAR(20) column', typeof calls[0].source === 'string' && calls[0].source.length > 0 && calls[0].source.length <= 20);

    useRecordingStub();
    await punchService.logRejection('EMP1', 'face_no_match', { frames: [{ bestDistance: 0.9, nearestOtherEmpCode: 'OTHER9' }, { bestDistance: 0.8 }], lat: 22.5, lng: 88.3, faceDescriptors: [[0.1, 0.2]], photo: 'data:image/png;base64,AAAA' });
    await settle();
    const ser = JSON.stringify(calls);
    check('a rejection\'s per-frame detail is reduced to a COUNT (frameCount=2), never copied', calls[0].entry.after.frameCount === 2 && calls[0].entry.after.frames === undefined);
    check('lat/lng/descriptors/photo/other-employee codes never reach the SQL mirror', !/lat|lng|faceDescriptors|photo|OTHER9|nearestOther/i.test(ser));

    useRecordingStub();
    await punchService.logRejection('EMP1', 'gps_inaccurate', { accuracyM: 120, ceiling: 50 });
    await punchService.logRejection('EMP1', 'liveness_error', { error: 'x'.repeat(500) });
    await settle();
    check('allowlisted numeric extras (accuracyM, ceiling) are kept', calls[0].entry.after.accuracyM === 120 && calls[0].entry.after.ceiling === 50);
    check('a long error string is truncated to 200 chars', calls[1].entry.after.error.length === 200);

    // ---------- failure / latency safety ----------
    apAuditSqlService.logSettingsAudit = () => { throw new Error('sync boom'); };
    let threw = false;
    try { await punchService.logRejection('EMP1', 'blocked'); } catch (e) { threw = true; }
    check('a SYNCHRONOUSLY throwing audit insert never fails the caller', threw === false);
    apAuditSqlService.logSettingsAudit = () => Promise.reject(new Error('async boom'));
    threw = false;
    try { await punchService.logRejection('EMP1', 'blocked'); await settle(); } catch (e) { threw = true; }
    check('an ASYNC-rejecting audit insert never fails the caller (and leaves no unhandled rejection)', threw === false);

    let release;
    apAuditSqlService.logSettingsAudit = () => new Promise((r) => { release = r; }); // never resolves until we say so
    const outcome = await Promise.race([
      punchService.logRejection('EMP1', 'rate_limited').then(() => 'returned'),
      new Promise((r) => setTimeout(() => r('hung'), 3000)) // hang-guard only: fires solely if the mirror were awaited
    ]);
    if (release) release();
    check('NOT AWAITED: a never-resolving audit insert does not hold up logRejection', outcome === 'returned');

    // ---------- nonce mirror ----------
    useRecordingStub();
    const issued = await nonceService.issueNonce('EMP2');
    await settle();
    const iss = calls.find((c) => c.entry.action === 'nonce_issued');
    check('issueNonce mirrors nonce_issued in the nonce group', !!iss && iss.group === 'attendance-payroll-punch-nonce' && iss.entry.after.empCode === 'EMP2');
    check('nonce is reduced to its first 8 characters', iss.entry.after.noncePrefix === issued.nonce.slice(0, 8) && iss.entry.after.noncePrefix.length === 8);
    check('the FULL nonce never appears anywhere in the mirrored payload', !JSON.stringify(calls).includes(issued.nonce));

    useRecordingStub();
    const okFirst = await nonceService.consumeNonce(issued.nonce, 'EMP2');
    const okReplay = await nonceService.consumeNonce(issued.nonce, 'EMP2');
    await settle();
    check('consumeNonce return values are unchanged (true once, then false on replay)', okFirst === true && okReplay === false);
    check('both consumptions are mirrored, ok=true then ok=false', calls.length === 2 && calls[0].entry.after.ok === true && calls[1].entry.after.ok === false && calls.every((c) => c.entry.action === 'nonce_consumed'));

    useRecordingStub();
    const okMissing = await nonceService.consumeNonce(undefined, 'EMP2');
    await settle();
    check('a missing nonce is still false and mirrored with noncePrefix null', okMissing === false && calls[0].entry.after.noncePrefix === null && calls[0].entry.after.ok === false);

    useRecordingStub();
    const other = await nonceService.issueNonce('EMP3');
    const wrongEmp = await nonceService.consumeNonce(other.nonce, 'EMP4');
    check('a nonce used by a different employee is still rejected (behaviour unchanged)', wrongEmp === false);

    // ---------- face outcome mirror ----------
    useRecordingStub();
    mirror.mirrorFaceOutcome('EMP1', 'rejected', 'face_no_match', { threshold: 0.55, ownDistance: 0.71, livenessAvgScore: 0.9, livenessMinScore: 0.8, frameQualityOk: true, nearestOtherEmpCode: 'OTHER9', nearestOtherDistance: 0.4 });
    await settle();
    check('face outcome is mirrored in its own group with the numbers-only fields', calls.length === 1 && calls[0].group === 'attendance-payroll-punch-face-outcomes' && calls[0].entry.after.ownDistance === 0.71 && calls[0].entry.after.reasonCode === 'face_no_match');
    check('face outcome never carries nearest-other-employee data', !/OTHER9|nearestOther/i.test(JSON.stringify(calls)));
  } finally {
    apAuditSqlService.logSettingsAudit = realLog;
    delete process.env.AP_PILOT_MODE;
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  process.exit(fail ? 1 : 0);
})();
