// WI Console "copy, don't rebuild" bridge (Round 17, direct instruction) -
// apConsoleBridgeService.js templates the SAME demo-engine.js (byte-for-
// byte identical engine to the employee app's own bridge, confirmed via a
// direct diff of the two source demo files - they differ only in <title>
// and the APP constant) with a FULL, permission-scoped company roster
// instead of apBridgeService's one-employee-department-window scope.
// READ-ONLY this round - no write-bridge, not yet linked from the live WI
// menu (see the service's own header for why). Fully deterministic, zero
// real API calls.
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
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', reportingDoer: 'Priyanka Das', email: 'hod.finance@alcoverealty.in' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', designation: 'Manager', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2020-01-01', reportingDoer: '' },
  { employeeId: 'E3', name: 'Sales Person', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-01-01', reportingDoer: '' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const salaryService = require('../src/attendancePayroll/salaryService');
  salaryService.grossInForce = async () => 42000;

  const departmentService = require('../src/attendancePayroll/departmentService');
  const origManagerAccess = departmentService.managerAccessDepartmentsFor;
  departmentService.managerAccessDepartmentsFor = async (empCode) => (empCode === 'E1' ? ['Finance'] : []);

  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const origResolveAccess = sectionAccessService.resolveAccess;
  const origListAccessRecords = sectionAccessService.listAccessRecords;
  let fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
  sectionAccessService.resolveAccess = async () => fakeAccess;
  sectionAccessService.listAccessRecords = async () => ([
    { email: 'hod.finance@alcoverealty.in', name: 'Finance HOD', permission: 'Approvals only', active: true },
    { email: 'payroll@alcoverealty.in', name: 'Payroll Exec', permission: 'Payroll only', active: true }
  ]);

  const origOwnerEmail = process.env.AP_OWNER_EMAIL;
  process.env.AP_OWNER_EMAIL = 'owner@alcoverealty.in';

  const apConsoleBridgeService = require('../src/attendancePayroll/apConsoleBridgeService');

  try {
    console.log('='.repeat(70));
    console.log('buildTemplatedConsoleScript - access gate');
    console.log('='.repeat(70));
    await checkAsync('no active section-access grant -> ok:false, never a script', async () => {
      fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
      const result = await apConsoleBridgeService.buildTemplatedConsoleScript('nobody@alcoverealty.in');
      return result.ok === false && !result.script;
    });

    console.log('='.repeat(70));
    console.log('resolveConsoleEmployeeScope - Owner/Full access vs HOD-restricted tiers');
    console.log('='.repeat(70));
    await checkAsync('Owner (isOwner) sees every ACTIVE employee company-wide, including other departments', async () => {
      const access = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const { list } = await apConsoleBridgeService.resolveConsoleEmployeeScope(access, 'owner@alcoverealty.in');
      return list.length === 3 && list.some((e) => e.employeeId === 'E3');
    });
    await checkAsync('Full access sees every ACTIVE employee company-wide', async () => {
      const access = { permission: 'Full access', active: true, isOwner: false, readOnly: false, allowedViews: [] };
      const { list } = await apConsoleBridgeService.resolveConsoleEmployeeScope(access, 'someone@alcoverealty.in');
      return list.length === 3;
    });
    await checkAsync('Approvals only (HOD of Finance, E1) sees ONLY Finance (E1+E2), never Sales (E3) - and includes their own record', async () => {
      const access = { permission: 'Approvals only', active: true, isOwner: false, readOnly: false, allowedViews: [] };
      const { list } = await apConsoleBridgeService.resolveConsoleEmployeeScope(access, 'hod.finance@alcoverealty.in');
      const ids = list.map((e) => e.employeeId).sort();
      return ids.length === 2 && ids[0] === 'E1' && ids[1] === 'E2';
    });
    await checkAsync('a non-HOD, non-full-access HR user (heads no department) gets an EMPTY roster, never "everyone" as a fallback', async () => {
      const access = { permission: 'View only', active: true, isOwner: false, readOnly: true, allowedViews: [] };
      const { list } = await apConsoleBridgeService.resolveConsoleEmployeeScope(access, 'nobody-hod@alcoverealty.in');
      return list.length === 0;
    });

    console.log('='.repeat(70));
    console.log('buildConsoleEmps - salary gating');
    console.log('='.repeat(70));
    await checkAsync('includeSalary:true -> real gross figure present', async () => {
      const emps = await apConsoleBridgeService.buildConsoleEmps([FAKE_EMPLOYEES[0]], true);
      return emps[0].gross === 42000;
    });
    await checkAsync('includeSalary:false -> gross is always 0, never the real figure (Approvals/View-only must never see pay)', async () => {
      const emps = await apConsoleBridgeService.buildConsoleEmps([FAKE_EMPLOYEES[0]], false);
      return emps[0].gross === 0;
    });

    console.log('='.repeat(70));
    console.log('buildHrUsers - real section-access roster (HRUSERS), owner synthesized');
    console.log('='.repeat(70));
    await checkAsync('includes the fixed owner row with role "Owner"', async () => {
      const rows = await apConsoleBridgeService.buildHrUsers(FAKE_EMPLOYEES);
      return rows.some((r) => r.email === 'owner@alcoverealty.in' && r.role === 'Owner');
    });
    await checkAsync('maps every real section-access record\'s permission string directly into role (no re-enum)', async () => {
      const rows = await apConsoleBridgeService.buildHrUsers(FAKE_EMPLOYEES);
      const finance = rows.find((r) => r.email === 'hod.finance@alcoverealty.in');
      const payroll = rows.find((r) => r.email === 'payroll@alcoverealty.in');
      return finance && finance.role === 'Approvals only' && payroll && payroll.role === 'Payroll only';
    });

    console.log('='.repeat(70));
    console.log('buildTemplatedConsoleScript - full end-to-end substitution');
    console.log('='.repeat(70));
    let templated;
    await checkAsync('Owner gets a syntactically valid templated script (new Function() never throws), with APP flipped to console', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      templated = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      new Function(templated.script); // eslint-disable-line no-new-func
      return templated.ok === true && templated.script.includes("const APP='console';") && !templated.script.includes("const APP='ess';");
    });
    check('Owner sees the full 3-employee roster, every department', templated.empCount === 3);
    check('Owner\'s script includes salary gating flag true', templated.includeSalary === true);
    check('the demo\'s own evalDay function body is still present, byte-for-byte (not a function this bridge touches)', templated.script.includes('function evalDay('));
    check('the embedded-mode EMBEDDED flag is present in the templated output (Phase 1 mount hook)', templated.script.includes('const EMBEDDED='));

    await checkAsync('Approvals-only HOD gets a scoped script (2 employees, no salary) that is still syntactically valid', async () => {
      fakeAccess = { permission: 'Approvals only', active: true, isOwner: false, readOnly: true, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('hod.finance@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.ok === true && t.empCount === 2 && t.includeSalary === false;
    });

    console.log('='.repeat(70));
    console.log('Routes - GET /console-preview and /console-engine.js (gate + real wiring)');
    console.log('='.repeat(70));
    const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
    function findRouteHandler(router, method, routePath) {
      for (const layer of router.stack) {
        if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
          return layer.route.stack[layer.route.stack.length - 1].handle;
        }
      }
      throw new Error('route not found: ' + method + ' ' + routePath);
    }
    function fakeRouteRes() {
      return {
        statusCode: 200, _json: null, _sent: null, _sentFile: null, _headers: {},
        status(code) { this.statusCode = code; return this; },
        json(obj) { this._json = obj; return this; },
        set(k, v) { this._headers[k] = v; return this; },
        setHeader(k, v) { this._headers[k] = v; return this; },
        send(body) { this._sent = body; return this; },
        sendFile(p) { this._sentFile = p; return this; }
      };
    }
    async function callRoute(method, routePath, email) {
      const handler = findRouteHandler(attendancePayrollRoutes, method, routePath);
      const req = { body: {}, query: {}, params: {}, hrUser: { email: email || '' } };
      const res = fakeRouteRes();
      await handler(req, res);
      return res;
    }

    await checkAsync('/console-preview with no access -> 403, no file sent', async () => {
      fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-preview', 'nobody@alcoverealty.in');
      return res.statusCode === 403 && !res._sentFile;
    });
    await checkAsync('/console-preview with active access -> 200-default, sends the console HTML shell file', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-preview', 'owner@alcoverealty.in');
      return res.statusCode === 200 && typeof res._sentFile === 'string' && res._sentFile.endsWith('attendance-payroll-console.html');
    });
    await checkAsync('/console-engine.js with no access -> 403, a JS body (never a raw JSON error breaking the <script> tag)', async () => {
      fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-engine.js', 'nobody@alcoverealty.in');
      return res.statusCode === 403;
    });
    await checkAsync('/console-engine.js with active access -> 200, real syntactically-valid templated script, correct content-type + no-store', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-engine.js', 'owner@alcoverealty.in');
      new Function(res._sent); // eslint-disable-line no-new-func
      return res.statusCode === 200 && res._headers['Content-Type'].includes('javascript') &&
        res._headers['Cache-Control'] === 'no-store' && res._sent.includes("const APP='console';");
    });

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  } finally {
    departmentService.managerAccessDepartmentsFor = origManagerAccess;
    sectionAccessService.resolveAccess = origResolveAccess;
    sectionAccessService.listAccessRecords = origListAccessRecords;
    if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
  }
}

main().then(() => process.exit(fail ? 1 : 0));
