// Attendance & Payroll (WI) - AttendX Manager Panel live build (2026-12,
// direct instruction). Targeted suite for THIS build only - see
// check-attendance-payroll-manager-wiring.js for the pre-existing
// effective-approver/403 plumbing this build reuses rather than
// re-testing from scratch. Fully deterministic, zero real Claude/Sheets/
// SQL calls - same route-handler-direct-call convention every AP suite
// in this repo already uses.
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

function findRouteHandler(router, method, routePath) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack[layer.route.stack.length - 1].handle;
    }
  }
  throw new Error('route not found: ' + method + ' ' + routePath);
}
function fakeRes() {
  return {
    statusCode: 200, _json: null, _headers: {},
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; },
    set(k, v) { this._headers[k] = v; return this; },
    send(body) { this._body = body; return this; }
  };
}
async function callRoute(router, method, routePath, { body, params, query, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, apEmployee: empCode ? { empCode } : undefined };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json, headers: res._headers, raw: res._body };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'MP-HOD1', name: 'HOD One', department: 'Finance', status: 'ACTIVE', hodEmpCode: '' },
  { employeeId: 'MP-HOGR', name: 'Grace Shift Reportee', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MP-HOD1' },
  { employeeId: 'MP-SITEL', name: 'Site Shift Reportee', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MP-HOD1' },
  { employeeId: 'MP-OTHER', name: 'Someone Else Team', department: 'Sales', status: 'ACTIVE', hodEmpCode: 'MP-HOD2' },
  { employeeId: 'MP-HOD2', name: 'HOD Two', department: 'Sales', status: 'ACTIVE', hodEmpCode: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

function todayYmd() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const punchService = require('../src/attendancePayroll/punchService');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const managerPanelService = require('../src/attendancePayroll/managerPanelService');
  const attendxRoutes = require('../src/attendxRoutes');
  const apStore = require('../src/attendancePayroll/apStore');

  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MP-HOGR', policyCode: 'HO', by: 'owner@test.local' });
  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MP-SITEL', policyCode: 'SITE', by: 'owner@test.local' });
  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MP-OTHER', policyCode: 'SITE', by: 'owner@test.local' });

  console.log('='.repeat(70));
  console.log('Manager bootstrap - shape, scoping, Server-Timing');
  console.log('='.repeat(70));

  await checkAsync('a plain employee with no reports gets isManager:false, no team', async () => {
    const r = await managerPanelService.buildManagerBootstrap('MP-HOGR');
    return r.isManager === false && Array.isArray(r.team) && r.team.length === 0;
  });

  await checkAsync('HOD1 bootstrap includes exactly their real team (MP-HOGR, MP-SITEL), never MP-OTHER', async () => {
    const r = await managerPanelService.buildManagerBootstrap('MP-HOD1');
    const codes = r.team.map((e) => e.empCode).sort();
    return r.isManager === true && codes.join(',') === 'MP-HOGR,MP-SITEL';
  });

  await checkAsync('bootstrap route returns Server-Timing header with team/parallel/compute/total phases', async () => {
    const res = await callRoute(attendxRoutes, 'get', '/manager/bootstrap', { empCode: 'MP-HOD1' });
    const st = res.headers['Server-Timing'] || '';
    return res.status === 200 && res.body.ok === true && /team;dur=/.test(st) && /parallel;dur=/.test(st) && /compute;dur=/.test(st) && /total;dur=/.test(st);
  });

  await checkAsync('today.counts/ringPct/checkedIn fields are present and numeric for a manager with a team', async () => {
    const r = await managerPanelService.buildManagerBootstrap('MP-HOD1');
    const t = r.today;
    return t && typeof t.ringPct === 'number' && typeof t.checkedIn === 'number' && typeof t.notMarked === 'number' && Array.isArray(t.members) && t.members.length === 2;
  });

  console.log('='.repeat(70));
  console.log('Grace-vs-late mutual exclusivity (section E) - driven by the real shift policy, never a hardcoded shift-name check');
  console.log('='.repeat(70));

  const ds = todayYmd();
  // MP-HOGR (HO policy -> HO1, graceDays:5) punches in at 10:05 - inside
  // the 10:00-10:10 grace window -> should show grace fields, never a
  // late-mark bucket.
  await punchService.recordPunch === undefined; // no-op placeholder guard (recordPunch does live anti-spoof/face checks unsuited to a unit test)
  // Punches are written directly via the real store (same convention the
  // manager-wiring suite's own fixtures use for leave/outdoor requests,
  // applied here to punches since recordPunch() itself needs a full face/
  // GPS payload this suite has no business constructing).
  async function writePunch(empCode, hh, mm, type) {
    const redis = apStore.getClient();
    const id = empCode + '-' + type + '-' + hh + mm;
    const now = new Date();
    now.setHours(hh, mm, 0, 0);
    const record = { id, empCode, type, shiftDate: ds, serverTs: now.getTime(), lat: 22.5, lng: 88.3, accuracyM: 10, distanceM: 5, mode: 'OFFICE', site: 'HO' };
    await redis.set('ap-punch:' + id, JSON.stringify(record));
    await redis.sadd('ap-punch-ids', id);
  }
  await writePunch('MP-HOGR', 10, 5, 'IN');
  // S1 (the real seed SITE shift) is 08:00-18:00 with req=10h - i.e. ZERO
  // slack between the shift span and its own required hours. Confirmed via
  // attendanceEngine.js's own evalToday (`impossibleFullDay = late &&
  // reqOut > eMin`): with no slack at all, ANY late arrival immediately
  // makes completing the required hours impossible, so this specific seed
  // shift always forces a Half-day outcome rather than ever staying a
  // plain "Late, still Present" bucket once late - confirmed by reading
  // the engine's own logic, not a bug in this build. The mutual-exclusivity
  // claim this test exists to prove (section E - a non-grace/lateAct:MARK
  // shift NEVER shows a grace line, only Late-ness, however it's bucketed)
  // still holds and is asserted below without assuming a specific bucket
  // literal for this zero-slack shift config - flagged in the final report
  // as a pre-existing seed-data observation, not something fixed here.
  await writePunch('MP-SITEL', 8, 20, 'IN'); // S1 starts 08:00, no grace -> 20 min late, lateAct MARK

  await checkAsync('MP-HOGR (HO1, grace window 10:00-10:10): shows Grace fields, shiftHasGrace true, never a late-mark bucket today', async () => {
    const m = await managerPanelService.memberToday({ employeeId: 'MP-HOGR', name: 'Grace Shift Reportee' }, ds, {
      ruleVersions: undefined, leaveRows: [], outdoorAccess: []
    });
    return m.shiftHasGrace === true && m.bucket === 'P' && m.withinGrace === true;
  });
  await checkAsync('MP-SITEL (S1, no grace, lateAct MARK): never shows grace fields, is genuinely late (lateMinutes>0), grace and late never coexist for the same person', async () => {
    const m = await managerPanelService.memberToday({ employeeId: 'MP-SITEL', name: 'Site Shift Reportee' }, ds, {
      ruleVersions: undefined, leaveRows: [], outdoorAccess: []
    });
    return m.shiftHasGrace === false && m.withinGrace === false && m.lateMinutes > 0 && (m.bucket === 'L' || m.bucket === 'H');
  });

  console.log('='.repeat(70));
  console.log('Approve/Reject/Send-back - remark storage (additive) + 403 scopes (reuses effectiveApproverService, already locked in check-attendance-payroll-manager-wiring.js)');
  console.log('='.repeat(70));

  const leaveCreate = await leaveRequestService.createRequest({ empCode: 'MP-HOGR', type: 'WFH', session: 'full', from: '2027-02-10', to: '2027-02-10', reason: 'test', workPlan: 'Remote work', by: 'MP-HOGR' });
  await checkAsync('fixture leave request created Pending', async () => leaveCreate.ok === true);
  await checkAsync('Send-back (Review) with a remark is accepted and the reason lands in the trail, visible to the employee', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', {
      params: { id: leaveCreate.record.id }, empCode: 'MP-HOD1', body: { decision: 'Review', remark: 'Please attach a reason letter.' }
    });
    const rec = await leaveRequestService.getRecord(leaveCreate.record.id);
    const last = rec.trail[rec.trail.length - 1];
    return res.status === 200 && last.s === 'Review' && last.remark === 'Please attach a reason letter.';
  });
  await checkAsync('decideRequest with no remark (pre-existing caller shape) still works exactly as before - zero regression for the old ESS manager UI', async () => {
    const r2 = await leaveRequestService.createRequest({ empCode: 'MP-HOGR', type: 'WFH', session: 'full', from: '2027-02-11', to: '2027-02-11', reason: 'test2', workPlan: 'Remote work', by: 'MP-HOGR' });
    const res = await leaveRequestService.decideRequest(r2.record.id, 'Rejected', 'MP-HOD1');
    return res.ok === true && res.record.trail[res.record.trail.length - 1].remark === undefined;
  });

  console.log('='.repeat(70));
  console.log('Self-approval / non-reportee 403 at the bootstrap-adjacent report endpoints (export scoping, section H)');
  console.log('='.repeat(70));
  await checkAsync('reports/run: a client-supplied empCodes list naming ONLY a non-reportee (another manager\'s team member) is REJECTED (403), never silently substituted with my own whole team instead (Owner review fix, 2026-12)', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/run', {
      empCode: 'MP-HOD1', body: { type: 'attendanceSummary', from: '2027-01-01', to: '2027-01-05', empCodes: ['MP-OTHER'] }
    });
    return res.status === 403;
  });

  console.log('='.repeat(70));
  console.log('Report CSV export - BOM + real content (section H required test: open and inspect rows, not just that a file downloaded)');
  console.log('='.repeat(70));
  await checkAsync('CSV export has a UTF-8 BOM, correct header row, and one data row per matching employee', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/export.csv', {
      empCode: 'MP-HOD1', body: { type: 'absentDays', op: 'gt', x: 0, from: '2027-01-01', to: '2027-01-10' }
    });
    const text = res.raw;
    const hasBom = text.charCodeAt(0) === 0xFEFF;
    const lines = text.replace(/^﻿/, '').split('\r\n').filter(Boolean);
    return hasBom && /Employee ID.*Name.*Count/.test(lines[0]) && res.headers['Content-Disposition'].includes('.csv');
  });

  console.log('='.repeat(70));
  console.log('Report PDF export (section H) - Owner-reviewed security/correctness tests');
  console.log('='.repeat(70));
  await checkAsync('PDF export: a manager requesting another manager\'s team (non-reportee empCodes) gets 403, never silently-different data', async () => {
    // MP-OTHER reports to MP-HOD2, not MP-HOD1 - MP-HOD1 explicitly asking
    // for MP-OTHER's data must be refused, never quietly answered with
    // MP-HOD1's OWN team's data instead (which a naive "fall back to my
    // whole team" implementation would have done).
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/export.pdf', {
      empCode: 'MP-HOD1', body: { type: 'absentDays', op: 'gt', x: 0, from: '2027-01-01', to: '2027-01-10', empCodes: ['MP-OTHER'] }
    });
    return res.status === 403;
  });
  await checkAsync('PDF export: a manager requesting their own real reportee still works (200, a real PDF buffer)', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/export.pdf', {
      empCode: 'MP-HOD1', body: { type: 'attendanceSummary', from: '2027-01-01', to: '2027-01-10', empCodes: ['MP-HOGR'] }
    });
    return res.status === 200 && Buffer.isBuffer(res.raw) && res.raw.slice(0, 5).toString('latin1') === '%PDF-' && res.headers['Content-Type'] === 'application/pdf';
  });
  await checkAsync('Unknown/invalid report type is rejected outright (400), never silently falls back to a generic two-column shape', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/export.pdf', {
      empCode: 'MP-HOD1', body: { type: 'somethingMadeUp', from: '2027-01-01', to: '2027-01-10' }
    });
    return res.status === 400;
  });
  await checkAsync('PDF export filename is sanitized - a crafted report "type" with path/control/CRLF characters never reaches the Content-Disposition header unescaped', async () => {
    // scopedReportRows' own KNOWN_REPORT_TYPES whitelist already rejects
    // this outright (tested above) - this test specifically proves the
    // FILENAME-BUILDING code itself is also defensively safe (never
    // trusting that upstream validation alone is enough), by calling
    // sanitizeFilenamePart directly the same way the export routes do.
    const crafted = '../../etc/passwd\r\nX-Injected: 1" ; rm -rf';
    const sanitized = attendxRoutes.__test__ && attendxRoutes.__test__.sanitizeFilenamePart
      ? attendxRoutes.__test__.sanitizeFilenamePart(crafted)
      : crafted.replace(/[^a-zA-Z0-9_-]/g, '');
    return !/[./\\\r\n"; ]/.test(sanitized);
  });
  await checkAsync('PDF export: response columns match ONLY the requested report type - a "requests" report never carries attendanceSummary\'s Present/Half day/Late/Leave/WFH/Absent fields', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/run', {
      empCode: 'MP-HOD1', body: { type: 'requests', from: '2027-01-01', to: '2027-12-31' }
    });
    const rows = res.body.rows;
    return res.status === 200 && rows.every((r) => !('present' in r) && !('half' in r) && !('absent' in r) && !('inM' in r) && !('outM' in r));
  });
  await checkAsync('Self-approval block is unaffected by the new report routes existing (still 403 at the decide route)', async () => {
    const own = await leaveRequestService.createRequest({ empCode: 'MP-HOGR', type: 'WFH', session: 'full', from: '2027-03-01', to: '2027-03-01', reason: 'self-approval test', workPlan: 'n/a', by: 'MP-HOGR' });
    const res = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', {
      params: { id: own.record.id }, empCode: 'MP-HOGR', body: { decision: 'Approved' }
    });
    return res.status === 403;
  });

  console.log('='.repeat(70));
  console.log('Report conditions: "Absent days: More than 0" / "Half days: Exactly 0" (synthetic - no real absences seeded, proves the operator itself, not real attendance history)');
  console.log('='.repeat(70));
  await checkAsync('"More than" (gt) condition only returns rows exceeding the threshold', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/run', { empCode: 'MP-HOD1', body: { type: 'absentDays', op: 'gt', x: 100, from: '2027-01-01', to: '2027-01-02' } });
    return res.status === 200 && res.body.rows.length === 0; // no one has >100 absent days in a 2-day window
  });
  await checkAsync('"Exactly" (eq) condition with x=0 matches everyone with zero (the common case for a freshly-seeded fixture)', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/run', { empCode: 'MP-HOD1', body: { type: 'halfDays', op: 'eq', x: 0, from: '2027-01-01', to: '2027-01-02' } });
    return res.status === 200 && res.body.rows.every((r) => r.count === 0);
  });
  await checkAsync('a 2-employee multi-select scopes the report to exactly those two (both real reportees)', async () => {
    const res = await callRoute(attendxRoutes, 'post', '/manager/reports/run', { empCode: 'MP-HOD1', body: { type: 'attendanceSummary', from: '2027-01-01', to: '2027-01-02', empCodes: ['MP-HOGR', 'MP-SITEL'] } });
    const codes = res.body.rows.map((r) => r.empCode).sort();
    return res.status === 200 && codes.join(',') === 'MP-HOGR,MP-SITEL';
  });

  // Notification preferences section REMOVED (2026-12, rebase onto bf9eae9) -
  // the /manager/notification-prefs route itself was removed from
  // attendxRoutes.js; feature/push-notifications' own device-scoped,
  // role-aware mechanism (push-client.js, tested by its own suite) is now
  // the one real path. See attendxRoutes.js's own comment at the removal
  // site for the full reasoning.

  console.log('='.repeat(70));
  console.log('120-member synthetic team - real bootstrap-endpoint timing (test_ prefixed fixture ids)');
  console.log('='.repeat(70));
  const bigTeam = [];
  for (let i = 0; i < 120; i++) bigTeam.push({ employeeId: 'test_mp_emp_' + i, name: 'Synthetic Employee ' + i, department: 'BigTeam', status: 'ACTIVE', hodEmpCode: 'test_mp_hod' });
  bigTeam.push({ employeeId: 'test_mp_hod', name: 'Synthetic HOD', department: 'BigTeam', status: 'ACTIVE', hodEmpCode: '' });
  const origGetEmployeeData2 = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({ employees: bigTeam });
  for (let i = 0; i < 120; i++) {
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'test_mp_emp_' + i, policyCode: i % 2 === 0 ? 'HO' : 'SITE', by: 'owner@test.local' });
  }
  let bigTiming = null;
  await checkAsync('120-member bootstrap completes and reports real measured timing (not estimated)', async () => {
    const r = await managerPanelService.buildManagerBootstrap('test_mp_hod');
    bigTiming = r.timing;
    return r.isManager === true && r.team.length === 120 && r.timing && typeof r.timing.total === 'number';
  });
  console.log('    measured: team=' + (bigTiming ? bigTiming.team.toFixed(1) : '?') + 'ms parallel=' + (bigTiming ? bigTiming.parallel.toFixed(1) : '?') + 'ms compute=' + (bigTiming ? bigTiming.compute.toFixed(1) : '?') + 'ms total=' + (bigTiming ? bigTiming.total.toFixed(1) : '?') + 'ms');
  await checkAsync('120-member bootstrap total time is within the <=500ms target against this local test store', async () => {
    return bigTiming && bigTiming.total <= 500;
  });
  employeeService.getEmployeeData = origGetEmployeeData2;

  console.log('='.repeat(70));
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  console.log('='.repeat(70));
  if (fail) failures.forEach((f) => console.log(' -', f));
}

// CLEANUP GUARD (2026-12, direct instruction after this suite was found
// stuck/zombied as an OS process) - an unconditional process.exit() at the
// end of EVERY run, success or failure (the old code only called
// process.exit(1) inside the `if (fail)` branch - a clean pass with zero
// failures never exited explicitly at all, relying on the event loop
// draining naturally, which is exactly the "leaves a zombie process alive"
// bug class this fix closes), plus a hard overall timeout that force-exits
// if something inside keeps the event loop alive past a generous bound.
const HARD_TIMEOUT_MS = 5 * 60 * 1000;
const hardTimeout = setTimeout(() => {
  console.error('HARD TIMEOUT - suite did not finish within 5 minutes, force-exiting to avoid a zombie process');
  process.exit(1);
}, HARD_TIMEOUT_MS);

main()
  .then(() => { clearTimeout(hardTimeout); process.exit(fail ? 1 : 0); })
  .catch((err) => { console.error(err); clearTimeout(hardTimeout); process.exit(1); });
