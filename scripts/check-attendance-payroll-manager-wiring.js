// Attendance & Payroll (WI) - Item 3 (2026-12, direct instruction): real
// server-side wiring for AttendX ESS's own "Switch to Manager" mode -
// effectiveApproverService.js (override-aware effective approver,
// override-aware team membership) and the 4 new /api/attendx/manager/*
// routes (team-requests, leave/outdoor/comp-off decide), plus the HR
// console's new Reporting Head Override routes. Fully deterministic,
// zero Claude API calls, zero real Sheets/Drive/WhatsApp calls.
// Same "route-handler-direct-call, no real HTTP server" convention as
// scripts/check-attendance-payroll-phase4.js's own callRoute helper.
// Run with `node scripts/check-attendance-payroll-manager-wiring.js`.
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
  return { statusCode: 200, _json: null, status(code) { this.statusCode = code; return this; }, json(obj) { this._json = obj; return this; } };
}
async function callRoute(router, method, routePath, { body, params, query, email, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, hrUser: { email: email || '' }, apEmployee: empCode ? { empCode } : undefined };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

// HOD1 manages EMP1/EMP2 directly (real HOD-1 ID data). SELFHOD's own
// HOD-1 ID is itself (self-HOD, hodService's own listHodDataIssues
// 'self_hod' case) - unresolvable until HR sets an override. BADHOD's
// HOD-1 ID points at a code with no matching active employee at all
// ('hod_not_found'). LEFTHOD exists only to be overridden onto and then
// made INACTIVE, to test the inactive-override-target fallback.
const FAKE_EMPLOYEES = [
  { employeeId: 'MW-HOD1', name: 'HOD One', department: 'Finance', status: 'ACTIVE', hodEmpCode: '' },
  { employeeId: 'MW-EMP1', name: 'Employee One', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MW-HOD1' },
  { employeeId: 'MW-EMP2', name: 'Employee Two', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MW-HOD1' },
  { employeeId: 'MW-SELFHOD', name: 'Self Hod', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MW-SELFHOD' },
  { employeeId: 'MW-BADHOD', name: 'Bad Hod Ref', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MW-NOPE' },
  { employeeId: 'MW-LEFTHOD', name: 'Left Hod', department: 'Finance', status: 'INACTIVE', hodEmpCode: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
  const hodService = require('../src/attendancePayroll/hodService');
  const effectiveApproverService = require('../src/attendancePayroll/effectiveApproverService');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
  const coLedgerService = require('../src/attendancePayroll/coLedgerService');
  const attendxRoutes = require('../src/attendxRoutes');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const origResolveAccess = sectionAccessService.resolveAccess;
  sectionAccessService.resolveAccess = async () => ({ permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: ['apHods'] });

  try {
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MW-EMP1', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MW-EMP2', policyCode: 'HO', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MW-SELFHOD', policyCode: 'HO', by: 'owner@test.local' });

    console.log('='.repeat(70));
    console.log('effectiveApproverService - override-aware effective approver + team membership');
    console.log('='.repeat(70));
    await checkAsync('plain employee with a real HOD-1 ID: effective approver is that HOD, source hod', async () => {
      const eff = await effectiveApproverService.effectiveApproverOf('MW-EMP1');
      return eff.empCode === 'MW-HOD1' && eff.source === 'hod';
    });
    await checkAsync('self-HOD (own HOD-1 ID = own code): no resolvable approver, reason self', async () => {
      const eff = await effectiveApproverService.effectiveApproverOf('MW-SELFHOD');
      return eff.empCode === null && eff.reason === 'self';
    });
    await checkAsync('HOD-1 ID pointing at no active employee: no resolvable approver, reason no_hod', async () => {
      const eff = await effectiveApproverService.effectiveApproverOf('MW-BADHOD');
      return eff.empCode === null && eff.reason === 'no_hod';
    });
    await checkAsync('hodService.listHodDataIssues flags both MW-SELFHOD (self_hod) and MW-BADHOD (hod_not_found)', async () => {
      const issues = await hodService.listHodDataIssues();
      const types = issues.filter((i) => ['MW-SELFHOD', 'MW-BADHOD'].includes(i.empCode)).map((i) => i.empCode + ':' + i.type);
      return types.includes('MW-SELFHOD:self_hod') && types.includes('MW-BADHOD:hod_not_found');
    });
    await checkAsync('setOverride rejects self-override and an unknown/inactive target', async () => {
      const r1 = await effectiveApproverService.setOverride('MW-EMP1', 'MW-EMP1', 'hr@test.local');
      const r2 = await effectiveApproverService.setOverride('MW-EMP1', 'MW-LEFTHOD', 'hr@test.local');
      return r1.ok === false && r2.ok === false;
    });
    await checkAsync('setOverride on MW-SELFHOD -> HOD1 fixes its effective approver immediately', async () => {
      const set = await effectiveApproverService.setOverride('MW-SELFHOD', 'MW-HOD1', 'hr@test.local');
      const eff = await effectiveApproverService.effectiveApproverOf('MW-SELFHOD');
      return set.ok === true && eff.empCode === 'MW-HOD1' && eff.source === 'override';
    });
    await checkAsync('teamOf(HOD1) is override-aware: includes MW-EMP1/MW-EMP2 (real HOD) AND MW-SELFHOD (override)', async () => {
      const team = await effectiveApproverService.teamOf('MW-HOD1');
      const codes = team.map((e) => e.employeeId).sort();
      return codes.includes('MW-EMP1') && codes.includes('MW-EMP2') && codes.includes('MW-SELFHOD');
    });
    await checkAsync('listOverrideCandidates no longer lists MW-SELFHOD once overridden, still lists MW-BADHOD', async () => {
      const cands = await effectiveApproverService.listOverrideCandidates();
      const codes = cands.map((c) => c.empCode);
      return !codes.includes('MW-SELFHOD') && codes.includes('MW-BADHOD');
    });
    await checkAsync('overriding MW-BADHOD onto the INACTIVE MW-LEFTHOD: effective approver falls back to none (reason override_inactive), not a crash', async () => {
      // setOverride itself refuses an inactive target (tested above) -
      // this simulates the target going inactive AFTER an override was
      // already set, by writing the override record directly.
      const apStore = require('../src/attendancePayroll/apStore');
      const redis = apStore.getClient();
      await redis.set('ap-hod-override:MW-BADHOD', JSON.stringify({ hodEmpCode: 'MW-LEFTHOD', hodName: 'Left Hod', setBy: 'hr@test.local', setAt: new Date().toISOString() }));
      const eff = await effectiveApproverService.effectiveApproverOf('MW-BADHOD');
      return eff.empCode === null && eff.reason === 'override_inactive';
    });
    await checkAsync('listOverrideCandidates surfaces an override whose TARGET went inactive even when the employee\'s own raw HOD-1 data is fine (distinct type override_inactive)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const redis = apStore.getClient();
      // MW-EMP2's raw HOD-1 (MW-HOD1) is perfectly valid - hodService.listHodDataIssues()
      // never flags it - so this exercises the SEPARATE override-target-went-inactive
      // path, not the self_hod/hod_not_found one MW-BADHOD/MW-SELFHOD already cover.
      await redis.set('ap-hod-override:MW-EMP2', JSON.stringify({ hodEmpCode: 'MW-LEFTHOD', hodName: 'Left Hod', setBy: 'hr@test.local', setAt: new Date().toISOString() }));
      const eff = await effectiveApproverService.effectiveApproverOf('MW-EMP2');
      const cands = await effectiveApproverService.listOverrideCandidates();
      const found = cands.find((c) => c.empCode === 'MW-EMP2');
      // Clean up immediately - MW-EMP2 is used later with its real MW-HOD1 approver.
      await redis.del('ap-hod-override:MW-EMP2');
      const effAfter = await effectiveApproverService.effectiveApproverOf('MW-EMP2');
      return eff.reason === 'override_inactive' && Boolean(found) && found.type === 'override_inactive'
        && effAfter.empCode === 'MW-HOD1';
    });
    await checkAsync('clearOverride resets MW-SELFHOD back to its raw (unresolvable) HR data', async () => {
      const cleared = await effectiveApproverService.clearOverride('MW-SELFHOD', 'hr@test.local');
      const eff = await effectiveApproverService.effectiveApproverOf('MW-SELFHOD');
      return cleared.ok === true && eff.empCode === null && eff.reason === 'self';
    });
    await checkAsync('re-set MW-SELFHOD -> HOD1 for the route tests below', async () => {
      const set = await effectiveApproverService.setOverride('MW-SELFHOD', 'MW-HOD1', 'hr@test.local');
      return set.ok === true;
    });

    console.log('='.repeat(70));
    console.log('HR console: Reporting Head Override routes (/api/attendance/hod-overrides*)');
    console.log('='.repeat(70));
    await checkAsync('GET /hod-overrides lists the current override and remaining candidates', async () => {
      const r = await callRoute(attendancePayrollRoutes, 'get', '/hod-overrides', { email: 'owner@test.local' });
      const ov = (r.body.overrides || []).find((o) => o.empCode === 'MW-SELFHOD');
      const cand = (r.body.candidates || []).find((c) => c.empCode === 'MW-BADHOD');
      return r.status === 200 && Boolean(ov) && ov.hodEmpCode === 'MW-HOD1' && Boolean(cand);
    });
    await checkAsync('GET /hod-overrides also returns every ACTIVE employee for the "pick a reporting head" dropdown, excluding the inactive fixture', async () => {
      const r = await callRoute(attendancePayrollRoutes, 'get', '/hod-overrides', { email: 'owner@test.local' });
      const emps = r.body.employees || [];
      const hasHod1 = emps.some((e) => e.empCode === 'MW-HOD1' && e.name && e.department !== undefined);
      const hasInactive = emps.some((e) => e.empCode === 'MW-LEFTHOD');
      return r.status === 200 && hasHod1 && !hasInactive;
    });
    await checkAsync('DELETE /hod-overrides/MW-BADHOD (owner) resets the inactive-fallback test record, then re-overridden for later use', async () => {
      const r = await callRoute(attendancePayrollRoutes, 'delete', '/hod-overrides/:empCode', { params: { empCode: 'MW-BADHOD' }, email: 'owner@test.local' });
      return r.status === 200 && r.body.ok === true;
    });

    console.log('='.repeat(70));
    console.log('AttendX Manager mode: GET /api/attendx/manager/team-requests');
    console.log('='.repeat(70));
    const leaveCreate = await leaveRequestService.createRequest({ empCode: 'MW-EMP1', type: 'WFH', session: 'full', from: '2027-01-06', to: '2027-01-06', reason: 'test', workPlan: 'Remote work', by: 'MW-EMP1' });
    const outdoorCreate = await outdoorRequestService.createRequest({ empCode: 'MW-EMP2', from: '2027-01-07', to: '2027-01-07', duty: 'Client visit', place: 'Client site', reason: 'test' });
    await checkAsync('fixtures: leave + outdoor requests created successfully, both Pending', async () => {
      return leaveCreate.ok === true && leaveCreate.record.status === 'Pending'
        && outdoorCreate.ok === true && outdoorCreate.record.status === 'Pending';
    });
    await checkAsync('non-manager (no team): isManager false, empty lists, no error', async () => {
      const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-EMP1' });
      return r.status === 200 && r.body.isManager === false && r.body.leave.length === 0;
    });
    await checkAsync('HOD1 sees MW-EMP1\'s pending leave and MW-EMP2\'s pending outdoor request in the team inbox', async () => {
      const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-HOD1' });
      const leaveIds = (r.body.leave || []).map((x) => x.id);
      const outdoorIds = (r.body.outdoor || []).map((x) => x.id);
      return r.status === 200 && r.body.isManager === true
        && leaveIds.includes(leaveCreate.record.id) && outdoorIds.includes(outdoorCreate.record.id);
    });

    console.log('='.repeat(70));
    console.log('POST /manager/leave-requests/:id/decide - 403 scopes + real persistence');
    console.log('='.repeat(70));
    await checkAsync('MW-EMP2 (not the approver) cannot decide MW-EMP1\'s leave request: 403', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: leaveCreate.record.id }, body: { decision: 'Approved' }, empCode: 'MW-EMP2' });
      return r.status === 403 && r.body.ok === false;
    });
    await checkAsync('MW-EMP1 cannot approve their own leave request: 403 "You cannot approve your own request."', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: leaveCreate.record.id }, body: { decision: 'Approved' }, empCode: 'MW-EMP1' });
      return r.status === 403 && /cannot approve your own/i.test(r.body.error || '');
    });
    await checkAsync('the real effective approver (HOD1) CAN approve - persists server-side, reflected in the requester\'s own list', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: leaveCreate.record.id }, body: { decision: 'Approved' }, empCode: 'MW-HOD1' });
      if (r.status !== 200 || !r.body.ok) return false;
      const persisted = await leaveRequestService.getRecord(leaveCreate.record.id);
      const ownView = await callRoute(attendxRoutes, 'get', '/leave-requests', { empCode: 'MW-EMP1' });
      const ownRecord = (ownView.body.items || []).find((x) => x.id === leaveCreate.record.id);
      return persisted.status === 'Approved' && Boolean(ownRecord) && ownRecord.status === 'Approved';
    });

    console.log('='.repeat(70));
    console.log('POST /manager/outdoor-requests/:id/decide - same 403 scopes + persistence');
    console.log('='.repeat(70));
    await checkAsync('MW-EMP1 (not the approver) cannot decide MW-EMP2\'s outdoor request: 403', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/outdoor-requests/:id/decide', { params: { id: outdoorCreate.record.id }, body: { decision: 'Approved' }, empCode: 'MW-EMP1' });
      return r.status === 403;
    });
    await checkAsync('MW-EMP2 cannot approve their own outdoor request: 403', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/outdoor-requests/:id/decide', { params: { id: outdoorCreate.record.id }, body: { decision: 'Approved' }, empCode: 'MW-EMP2' });
      return r.status === 403;
    });
    await checkAsync('HOD1 approves - persists with apFrom/apTo set from the request body\'s approvedFrom/approvedTo', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/outdoor-requests/:id/decide', { params: { id: outdoorCreate.record.id }, body: { decision: 'Approved', approvedFrom: '2027-01-07T09:00', approvedTo: '2027-01-07T18:00' }, empCode: 'MW-HOD1' });
      const persisted = await outdoorRequestService.getRecord(outdoorCreate.record.id);
      return r.status === 200 && r.body.ok === true && persisted.status === 'Approved' && persisted.apFrom === '2027-01-07T09:00' && persisted.apTo === '2027-01-07T18:00';
    });

    console.log('='.repeat(70));
    console.log('POST /manager/comp-off/:empCode/:date/decide - same 403 scopes + persistence');
    console.log('='.repeat(70));
    const CO_PENDING_DATE = '2027-01-12';
    const origEvalRange = attendanceEngine.evalRange;
    attendanceEngine.evalRange = async () => [{ date: CO_PENDING_DATE, co: 1, coWhy: 'Worked hours on a holiday', status: 'H' }];
    try {
      await checkAsync('MW-EMP2 (not MW-EMP1\'s approver) cannot decide MW-EMP1\'s pending comp-off credit: 403', async () => {
        const r = await callRoute(attendxRoutes, 'post', '/manager/comp-off/:empCode/:date/decide', { params: { empCode: 'MW-EMP1', date: CO_PENDING_DATE }, body: { decision: 'Approved' }, empCode: 'MW-EMP2' });
        return r.status === 403;
      });
      await checkAsync('MW-EMP1 cannot approve their own comp-off credit: 403', async () => {
        const r = await callRoute(attendxRoutes, 'post', '/manager/comp-off/:empCode/:date/decide', { params: { empCode: 'MW-EMP1', date: CO_PENDING_DATE }, body: { decision: 'Approved' }, empCode: 'MW-EMP1' });
        return r.status === 403;
      });
      await checkAsync('HOD1 approves MW-EMP1\'s comp-off credit - persists (visible via coLedgerService.buildLedger)', async () => {
        const r = await callRoute(attendxRoutes, 'post', '/manager/comp-off/:empCode/:date/decide', { params: { empCode: 'MW-EMP1', date: CO_PENDING_DATE }, body: { decision: 'Approved' }, empCode: 'MW-HOD1' });
        if (r.status !== 200 || !r.body.ok) return false;
        const ledger = await coLedgerService.buildLedger('MW-EMP1', new Date(CO_PENDING_DATE + 'T12:00:00'));
        const credit = ledger.credits.find((c) => c.date === CO_PENDING_DATE);
        return Boolean(credit) && credit.st === 'Approved' && credit.by === 'MW-HOD1';
      });
      await checkAsync('team-requests no longer lists MW-EMP1\'s comp-off credit once decided', async () => {
        const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-HOD1' });
        return !(r.body.compOff || []).some((c) => c.empCode === 'MW-EMP1' && c.date === CO_PENDING_DATE);
      });
    } finally {
      attendanceEngine.evalRange = origEvalRange;
    }

    console.log('='.repeat(70));
    console.log('A HOD\'s OWN request routes to their Reporting Head Override (end-to-end, not just the abstract effectiveApproverOf/teamOf checks above)');
    console.log('='.repeat(70));
    // MW-SELFHOD is itself a self-HOD (its own HOD-1 ID points at itself) and is still
    // overridden -> MW-HOD1 from the earlier "re-set MW-SELFHOD -> HOD1" step. This proves
    // the override actually drives the real /manager/* routes for a HOD's own request, not
    // just the unit-level effectiveApproverOf/teamOf resolution checked near the top of this
    // file.
    const selfHodOwnLeave = await leaveRequestService.createRequest({ empCode: 'MW-SELFHOD', type: 'WFH', session: 'full', from: '2027-01-18', to: '2027-01-18', reason: 'test', workPlan: 'Remote work', by: 'MW-SELFHOD' });
    await checkAsync('fixture: MW-SELFHOD (still overridden -> HOD1) has a Pending leave request', async () => {
      return selfHodOwnLeave.ok === true && selfHodOwnLeave.record.status === 'Pending';
    });
    await checkAsync('HOD1\'s team-requests INCLUDES the self-HOD\'s own request (override, not raw HR data, drives routing)', async () => {
      const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-HOD1' });
      return (r.body.leave || []).some((x) => x.id === selfHodOwnLeave.record.id);
    });
    await checkAsync('MW-SELFHOD cannot approve their own request even though it is self-HOD: 403', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: selfHodOwnLeave.record.id }, body: { decision: 'Approved' }, empCode: 'MW-SELFHOD' });
      return r.status === 403 && /cannot approve your own/i.test(r.body.error || '');
    });
    await checkAsync('HOD1 (the override target) CAN approve the self-HOD\'s own request - persists server-side', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: selfHodOwnLeave.record.id }, body: { decision: 'Approved' }, empCode: 'MW-HOD1' });
      if (r.status !== 200 || !r.body.ok) return false;
      const persisted = await leaveRequestService.getRecord(selfHodOwnLeave.record.id);
      return persisted.status === 'Approved';
    });

    console.log('='.repeat(70));
    console.log('Regression invariant: "Switch to Manager" visibility is 100% auto-derived from effectiveApproverService, so it can never desync from real approval routing (replaces a runtime "approver without Manager access" alert, which this design makes structurally impossible)');
    console.log('='.repeat(70));
    await checkAsync('HOD1 has a real team (per effectiveApproverService.teamOf, override-aware) -> isManager is true -> would see "Switch to Manager" in the real app', async () => {
      const team = await effectiveApproverService.teamOf('MW-HOD1');
      const isManager = await effectiveApproverService.isManager('MW-HOD1');
      return team.length > 0 && isManager === true;
    });
    await checkAsync('MW-EMP1 (plain employee, no reports) -> isManager is false -> would NOT see "Switch to Manager", consistent with having no team-requests to decide', async () => {
      const isManager = await effectiveApproverService.isManager('MW-EMP1');
      const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-EMP1' });
      return isManager === false && r.body.isManager === false;
    });
    await checkAsync('apBridgeService (the real ESS app\'s own template builder) derives myReports/isManager from this SAME effectiveApproverService.teamOf - not a separate raw-HOD lookup that could drift out of sync', async () => {
      const apBridgeServiceSrc = require('fs').readFileSync(require.resolve('../src/attendancePayroll/apBridgeService'), 'utf8');
      return /effectiveApproverService\.teamOf\(/.test(apBridgeServiceSrc) && !/hodService\.teamOf\(/.test(apBridgeServiceSrc);
    });

    console.log('='.repeat(70));
    console.log('Unresolvable approver: a request from a self-HOD with no override stays invisible to every Manager-mode inbox');
    console.log('='.repeat(70));
    await effectiveApproverService.clearOverride('MW-SELFHOD', 'hr@test.local');
    const selfHodLeave = await leaveRequestService.createRequest({ empCode: 'MW-SELFHOD', type: 'WFH', session: 'full', from: '2027-01-20', to: '2027-01-20', reason: 'test', workPlan: 'Remote work', by: 'MW-SELFHOD' });
    await checkAsync('fixture: MW-SELFHOD (now override-cleared, unresolvable) has a Pending leave request', async () => {
      return selfHodLeave.ok === true && selfHodLeave.record.status === 'Pending';
    });
    await checkAsync('HOD1\'s team-requests does NOT include it (MW-SELFHOD is no longer HOD1\'s team member)', async () => {
      const r = await callRoute(attendxRoutes, 'get', '/manager/team-requests', { empCode: 'MW-HOD1' });
      return !(r.body.leave || []).some((x) => x.id === selfHodLeave.record.id);
    });
    await checkAsync('any attempt to decide it via Manager mode is rejected (403) - only the HR console queue can act on it', async () => {
      const r = await callRoute(attendxRoutes, 'post', '/manager/leave-requests/:id/decide', { params: { id: selfHodLeave.record.id }, body: { decision: 'Approved' }, empCode: 'MW-HOD1' });
      return r.status === 403;
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
    sectionAccessService.resolveAccess = origResolveAccess;
  }

  console.log('='.repeat(70));
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  if (fail) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
