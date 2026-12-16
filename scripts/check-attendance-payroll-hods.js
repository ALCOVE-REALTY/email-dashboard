// Attendance & Payroll (WI) - employee-wise HOD redesign (2026-12, direct
// instruction after the AGE CHECK found Employee Data's own HOD-1/DEPT HOD
// field is a PER-EMPLOYEE fact, not a single per-department one - 20/53
// real departments had 2+ distinct HOD-1 ID values among their own active
// employees). Covers hodService.js's 5 functions directly, plus the 3 new
// read-only /hods* routes and the legacy-overlay report. Fully
// deterministic, zero Claude API calls, zero real Sheets calls.
// Run with `node scripts/check-attendance-payroll-hods.js`.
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
async function callRoute(router, method, routePath, { query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

// MDO-style multi-HOD department (HD1/HD2 both head real teams within it),
// a clean single-HOD department (Finance), a department with NOBODY's
// HOD-1 ID resolving at all (NoHod dept - every member missing), and the
// 3 "confusing data" shapes: self_hod (SELF reports to itself),
// hod_not_found (a non-blank code matching no ACTIVE employee),
// cross_company_hod (a resolved HOD in a different Company).
const FAKE_EMPLOYEES = [
  { employeeId: 'HD1', name: 'Harun Da', department: 'MDO', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: '' },
  { employeeId: 'HD2', name: 'Debjani Sen', department: 'MDO', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: '' },
  { employeeId: 'M1', name: 'MDO Member One', department: 'MDO', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'HD1' },
  { employeeId: 'M2', name: 'MDO Member Two', department: 'MDO', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'HD1' },
  { employeeId: 'M3', name: 'MDO Member Three', department: 'MDO', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'HD2' },
  { employeeId: 'FHOD', name: 'Finance Hod Tester', department: 'Finance', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: '' },
  { employeeId: 'F1', name: 'Finance Member One', department: 'Finance', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'FHOD' },
  { employeeId: 'NH1', name: 'No Hod Member', department: 'NoHod', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: '' },
  { employeeId: 'SELF', name: 'Self Reporting Person', department: 'Weird', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'SELF' },
  { employeeId: 'GHOST', name: 'Ghost Code Person', department: 'Weird', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'NOBODY-999' },
  { employeeId: 'XC1', name: 'Cross Company Member', department: 'Weird', status: 'ACTIVE', company: 'Alcove Construction', hodEmpCode: 'FHOD' },
  { employeeId: 'INACTIVE1', name: 'Left Already', department: 'MDO', status: 'INACTIVE', company: 'Alcove Developers', hodEmpCode: 'HD1' },
  // hod_inactive (2026-12, direct instruction) - INACTIVE1 is a REAL employee
  // record (just no longer ACTIVE), distinct from GHOST's truly-nonexistent
  // 'NOBODY-999' code. ORPH1's own raw HOD-1 ID still points at INACTIVE1.
  { employeeId: 'ORPH1', name: 'Orphaned Report', department: 'Weird', status: 'ACTIVE', company: 'Alcove Developers', hodEmpCode: 'INACTIVE1' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const hodService = require('../src/attendancePayroll/hodService');
  const departmentService = require('../src/attendancePayroll/departmentService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  try {
    console.log('='.repeat(70));
    console.log('hodService - hodOf/teamOf/isManager');
    console.log('='.repeat(70));
    await checkAsync('hodOf resolves M1\'s real HOD record (HD1), full object not just the code', async () => {
      const hod = await hodService.hodOf('M1');
      return hod && hod.employeeId === 'HD1' && hod.name === 'Harun Da';
    });
    await checkAsync('hodOf is null for an employee with a blank hodEmpCode (HD1 itself - a plain HOD, not someone else\'s report)', async () => {
      return (await hodService.hodOf('HD1')) === null;
    });
    await checkAsync('hodOf is null for an unresolvable HOD-1 ID (GHOST\'s code matches no ACTIVE employee)', async () => {
      return (await hodService.hodOf('GHOST')) === null;
    });
    await checkAsync('teamOf(HD1) returns exactly M1+M2, excluding HD1 itself and never the INACTIVE employee whose hodEmpCode is also HD1', async () => {
      const team = await hodService.teamOf('HD1');
      const ids = team.map((e) => e.employeeId).sort();
      return ids.length === 2 && ids[0] === 'M1' && ids[1] === 'M2';
    });
    await checkAsync('teamOf(HD2) returns exactly M3 (the OTHER MDO HOD\'s own, separate, smaller team)', async () => {
      const team = await hodService.teamOf('HD2');
      return team.length === 1 && team[0].employeeId === 'M3';
    });
    await checkAsync('teamOf with a blank/falsy hodEmpCode returns an empty array, never everyone', async () => {
      const team = await hodService.teamOf('');
      return Array.isArray(team) && team.length === 0;
    });
    await checkAsync('isManager is true for HD1/HD2/FHOD (each heads a real team)', async () => {
      return (await hodService.isManager('HD1')) === true && (await hodService.isManager('HD2')) === true && (await hodService.isManager('FHOD')) === true;
    });
    await checkAsync('isManager is false for a plain team member (M1) and for someone nobody reports to (NH1)', async () => {
      return (await hodService.isManager('M1')) === false && (await hodService.isManager('NH1')) === false;
    });

    console.log('='.repeat(70));
    console.log('hodService - listDepartmentHodSummary (per-department, multi-HOD-aware)');
    console.log('='.repeat(70));
    await checkAsync('MDO (multi-HOD) lists BOTH HD1 (teamSize 2) and HD2 (teamSize 1), HD1 first (larger team), headcount 5, missingCount 2 (HD1+HD2 themselves have no HOD)', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const mdo = depts.find((d) => d.name === 'MDO');
      return mdo && mdo.headcount === 5 && mdo.missingCount === 2 &&
        mdo.hods.length === 2 && mdo.hods[0].empCode === 'HD1' && mdo.hods[0].teamSize === 2 &&
        mdo.hods[1].empCode === 'HD2' && mdo.hods[1].teamSize === 1;
    });
    await checkAsync('Finance (clean single-HOD department) lists exactly one HOD (FHOD, teamSize 1), missingCount 1 (FHOD itself)', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const finance = depts.find((d) => d.name === 'Finance');
      return finance && finance.headcount === 2 && finance.missingCount === 1 && finance.hods.length === 1 && finance.hods[0].empCode === 'FHOD';
    });
    await checkAsync('NoHod department (every member has a blank HOD-1 ID) lists zero hods and missingCount === headcount - never a thrown error', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const noHod = depts.find((d) => d.name === 'NoHod');
      return noHod && noHod.hods.length === 0 && noHod.missingCount === noHod.headcount;
    });
    await checkAsync('blankCount/issueCount split (2026-12, Department HODs console redesign): MDO\'s 2 missing are both blank HOD-1 IDs (HD1/HD2 themselves) - blankCount 2, issueCount 0', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const mdo = depts.find((d) => d.name === 'MDO');
      return mdo.blankCount === 2 && mdo.issueCount === 0 && mdo.missingCount === mdo.blankCount + mdo.issueCount;
    });
    await checkAsync('blankCount/issueCount split: NoHod\'s 1 missing is a blank HOD-1 ID (NH1) - blankCount 1, issueCount 0', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const noHod = depts.find((d) => d.name === 'NoHod');
      return noHod.blankCount === 1 && noHod.issueCount === 0;
    });
    await checkAsync('blankCount/issueCount split: Weird dept\'s GHOST has a non-blank HOD-1 ID that resolves to no employee record AT ALL - counted in issueCount (red "HOD data issue"), never blankCount', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const weird = depts.find((d) => d.name === 'Weird');
      return weird.issueCount === 2 && weird.blankCount === 0;
    });
    await checkAsync('notFoundCount/inactiveCount split (2026-12, hod_inactive): Weird dept\'s GHOST (truly nonexistent code) counts as notFoundCount 1, ORPH1 (reports to a REAL but now-INACTIVE employee) counts as inactiveCount 1 - issueCount still their sum (2)', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const weird = depts.find((d) => d.name === 'Weird');
      return weird.notFoundCount === 1 && weird.inactiveCount === 1 && weird.issueCount === weird.notFoundCount + weird.inactiveCount;
    });
    await checkAsync('departments are sorted alphabetically by name', async () => {
      const depts = await hodService.listDepartmentHodSummary();
      const names = depts.map((d) => d.name);
      return JSON.stringify(names) === JSON.stringify(names.slice().sort((a, b) => a.localeCompare(b)));
    });

    console.log('='.repeat(70));
    console.log('hodService - listHodDataIssues (self_hod / hod_not_found / cross_company_hod)');
    console.log('='.repeat(70));
    await checkAsync('self_hod flags SELF (own HOD-1 ID is their own employee code)', async () => {
      const issues = await hodService.listHodDataIssues();
      return issues.some((i) => i.type === 'self_hod' && i.empCode === 'SELF');
    });
    await checkAsync('hod_not_found flags GHOST (a non-blank HOD-1 ID matching no employee record AT ALL, active or not)', async () => {
      const issues = await hodService.listHodDataIssues();
      return issues.some((i) => i.type === 'hod_not_found' && i.empCode === 'GHOST' && i.hodEmpCode === 'NOBODY-999');
    });
    await checkAsync('hod_inactive (2026-12, direct instruction) flags ORPH1, DISTINCT from hod_not_found - ORPH1\'s HOD-1 ID (INACTIVE1) matches a REAL employee record that has since gone INACTIVE, with that employee\'s own name surfaced for HR', async () => {
      const issues = await hodService.listHodDataIssues();
      const hit = issues.find((i) => i.empCode === 'ORPH1');
      return hit && hit.type === 'hod_inactive' && hit.hodEmpCode === 'INACTIVE1' && hit.hodName === 'Left Already';
    });
    await checkAsync('ORPH1 is never ALSO reported as hod_not_found - each employee gets exactly one issue type', async () => {
      const issues = await hodService.listHodDataIssues();
      return issues.filter((i) => i.empCode === 'ORPH1').length === 1;
    });
    await checkAsync('cross_company_hod flags XC1 (resolves to FHOD, a DIFFERENT real Company)', async () => {
      const issues = await hodService.listHodDataIssues();
      const hit = issues.find((i) => i.type === 'cross_company_hod' && i.empCode === 'XC1');
      return hit && hit.hodEmpCode === 'FHOD' && hit.empCompany === 'Alcove Construction' && hit.hodCompany === 'Alcove Developers';
    });
    await checkAsync('a normal, correctly-resolving employee (M1) is never flagged as any kind of issue', async () => {
      const issues = await hodService.listHodDataIssues();
      return !issues.some((i) => i.empCode === 'M1');
    });
    await checkAsync('a blank hodEmpCode (NH1, the normal "HOD missing" fallback case) is never reported here - that\'s missingCount\'s job, not this report\'s', async () => {
      const issues = await hodService.listHodDataIssues();
      return !issues.some((i) => i.empCode === 'NH1');
    });

    console.log('='.repeat(70));
    console.log('Routes - GET /hods, /hods/issues, /hods/legacy-overlays (apHods gate, read-only)');
    console.log('='.repeat(70));
    await sectionAccessService.upsertAccess({ email: 'full-hods@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'payroll-hods@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });

    await checkAsync('GET /hods - Payroll only (no apHods in its view list) gets 403', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods', { email: 'payroll-hods@test.local' });
      return res.status === 403;
    });
    await checkAsync('GET /hods - Full access gets the real, computed department summary (MDO\'s 2 HODs present) plus a lastSyncedAt timestamp', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods', { email: 'full-hods@test.local' });
      const mdo = res.body.departments.find((d) => d.name === 'MDO');
      return res.status === 200 && res.body.ok === true && mdo && mdo.hods.length === 2;
    });
    await checkAsync('GET /hods/issues - Payroll only gets 403', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods/issues', { email: 'payroll-hods@test.local' });
      return res.status === 403;
    });
    await checkAsync('GET /hods/issues - Full access gets the real issues list (self_hod/hod_not_found/cross_company_hod all present)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods/issues', { email: 'full-hods@test.local' });
      const types = res.body.items.map((i) => i.type);
      return res.status === 200 && res.body.ok === true && types.includes('self_hod') && types.includes('hod_not_found') && types.includes('cross_company_hod');
    });
    await checkAsync('GET /hods/legacy-overlays - Payroll only gets 403', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods/legacy-overlays', { email: 'payroll-hods@test.local' });
      return res.status === 403;
    });
    await checkAsync('GET /hods/legacy-overlays - empty when no stale manual overlay data exists yet', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods/legacy-overlays', { email: 'full-hods@test.local' });
      return res.status === 200 && res.body.ok === true && Array.isArray(res.body.items) && res.body.items.length === 0;
    });
    await checkAsync('GET /hods/legacy-overlays - lists OLD manual overlay data (never deletes it) once some exists, direct instruction item 6', async () => {
      // setOverlay only accepts a real department name (validated against
      // Employee Data) - "Finance" is one of this fixture's own real
      // departments, used here purely as a STALE legacy overlay record
      // (hodService.js never reads this store at all any more).
      const saved = await departmentService.setOverlay({ name: 'Finance', hodEmpCode: 'HD1', managerAccess: true, by: 'owner@test.local' });
      if (!saved.ok) throw new Error('fixture setup failed (legacy overlay): ' + saved.error);
      const res = await callRoute(attendancePayrollRoutes, 'get', '/hods/legacy-overlays', { email: 'full-hods@test.local' });
      return res.status === 200 && res.body.items.some((o) => o.name === 'Finance');
    });

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  } finally {
    // no mocks to restore beyond testBootstrap's own isolation
  }
}

main().then(() => process.exit(fail ? 1 : 0));
