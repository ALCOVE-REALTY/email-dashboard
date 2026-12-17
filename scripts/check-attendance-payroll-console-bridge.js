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

// hodEmpCode (2026-12 employee-wise HOD redesign) - E2's own Employee Data
// "HOD-1 ID" is E1, so E1 is E2's real L1 approver/manager-access/scope -
// never a whole-department fact (E3 shares E1's OLD "Finance" department
// label in spirit via the department name only, kept distinct here as
// "Sales" precisely so a stray department-name-based scope check would
// fail loudly instead of silently passing for the wrong reason).
const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE', designation: 'Executive', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2022-04-11', reportingDoer: 'Priyanka Das', email: 'hod.finance@alcoverealty.in', hodEmpCode: '', contactNumber: '9830011223' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE', designation: 'Manager', companyLocation: 'The Curve', company: 'Alcove Developers', doj: '2020-01-01', reportingDoer: '', hodEmpCode: 'E1' },
  { employeeId: 'E3', name: 'Sales Person', department: 'Sales', status: 'ACTIVE', designation: 'Executive', companyLocation: 'Site A', company: 'Alcove Construction', doj: '2021-01-01', reportingDoer: '', hodEmpCode: '' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const salaryService = require('../src/attendancePayroll/salaryService');
  salaryService.grossInForce = async () => 42000;
  // N+1 FIX (2026-12) - buildConsoleEmps now calls grossInForceBatch()
  // (one batched mget call) instead of grossInForce() per employee -
  // mock the batch entry point too, same fixed 42000 for every employee.
  salaryService.grossInForceBatch = async (empCodes) => new Map((empCodes || []).map((c) => [c, 42000]));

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
    await checkAsync('"odrNotify"/"Wish" write-hook (Round 27) - a real, freshly-normalized contact number lands in ph (E1\'s 10-digit "9830011223" -> "919830011223")', async () => {
      const emps = await apConsoleBridgeService.buildConsoleEmps([FAKE_EMPLOYEES[0]], false);
      return emps[0].ph === '919830011223';
    });
    await checkAsync('an employee with no contact number on file gets ph:\'\' (never a guessed/fallback value)', async () => {
      const emps = await apConsoleBridgeService.buildConsoleEmps([FAKE_EMPLOYEES[1]], false);
      return emps[0].ph === '';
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
    await checkAsync('live-incident regression (2026-12): with AP_OWNER_EMAIL unset, buildHrUsers still synthesizes the owner row via sectionAccessService.getOwnerEmail()\'s WI-owner fallback (not blank)', async () => {
      delete process.env.AP_OWNER_EMAIL;
      const origHrAdmin = process.env.HR_ADMIN_EMAIL;
      delete process.env.HR_ADMIN_EMAIL;
      try {
        const rows = await apConsoleBridgeService.buildHrUsers(FAKE_EMPLOYEES);
        return rows.some((r) => r.email === 'subhodeep@alcoverealty.in' && r.role === 'Owner');
      } finally {
        process.env.AP_OWNER_EMAIL = 'owner@alcoverealty.in';
        if (origHrAdmin === undefined) delete process.env.HR_ADMIN_EMAIL; else process.env.HR_ADMIN_EMAIL = origHrAdmin;
      }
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
    await checkAsync('LIVE BUG FIX - POLICY substitution actually fires here at all (the regex was silently stale, missing `debugPunch:false,` added to the shared demo-engine.js source by the FACE PUNCH BUG FIX - this replace never matched since then, so the WI Console silently kept serving the demo\'s stale fixture POLICY values regardless of real configuration; no test ever caught it until now) - faceTh/wfhCap come from the real store, AND Console Phase 2\'s plAnnual/otMult/hrWa bridge as real fields too', async () => {
      const policyService = require('../src/attendancePayroll/policyService');
      await policyService.updatePolicy({ faceThreshold: 0.37, wfhMonthlyCap: 7, plAnnual: 22, otMultiplier: 2, hrWhatsappNumber: '919444555666' }, 'owner@test.local');
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      const matches = t.script.includes('faceTh:0.37') && t.script.includes('wfhCap:7') &&
        t.script.includes('plAnnual:22') && t.script.includes('otMult:2') && t.script.includes('hrWa:"919444555666"') &&
        !t.script.includes("faceTh:0.5,faceLive:'auto',demoMode:true") /* the demo's own stale fixture line is gone */;
      await policyService.updatePolicy({ faceThreshold: 0.5, wfhMonthlyCap: 4, plAnnual: 15, otMultiplier: 0, hrWhatsappNumber: '919830000001' }, 'owner@test.local');
      return matches;
    });

    check('PRIOR fallback {PL:2} bondho (direct instruction) - every real employee in the owner\'s roster gets an explicit empty {} entry, never the demo\'s own ALC1042:{PL:3} fixture', (() => {
      const priorMatch = templated.script.match(/const PRIOR=(\{.*?\});/);
      if (!priorMatch) return false;
      const prior = JSON.parse(priorMatch[1]);
      return prior.E1 && Object.keys(prior.E1).length === 0 &&
        prior.E2 && Object.keys(prior.E2).length === 0 &&
        prior.E3 && Object.keys(prior.E3).length === 0 &&
        !('ALC1042' in prior) && !templated.script.includes('ALC1042:{PL:3}');
    })());

    await checkAsync('Department HODs console redesign (2026-12-16) - delDept/addDept/setHod/setMgrAcc are gone entirely (not just console-hidden) from the console-bridged script, and the new read-only V.hods/hodDeptListBody/empSearchBar wiring is present', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return !t.script.includes('onclick="delDept(') && !t.script.includes('onclick="addDept()') &&
        !t.script.includes('function setHod(') && !t.script.includes('function setMgrAcc(') &&
        t.script.includes('function hodDeptListBody()') && t.script.includes("HODs come from Employee Data and automatically get Manager access");
    });
    await checkAsync('Console Phase 2 - "Wish/setWish lukano (deferred)": wishBtn never renders a real wish button in the console-bridged script', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.script.includes("function wishBtn(e,t){return ''}") && !t.script.includes('onclick="wish(');
    });
    await checkAsync('Console Phase 2 - "odrNotify (WhatsApp allowlist)": phoneOf never falls back to a guessed/synthetic number in the console-bridged script', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.script.includes("const phoneOf=e=>e.ph||'';") && !t.script.includes("'919830'+e.id.slice(3)");
    });
    await checkAsync('Department HODs console redesign (2026-12-16) - delDept/addDept are ALSO gone from the employee-app bridge (apBridgeService.js), confirming this is a full removal, not a console-only hide', async () => {
      const apBridgeService = require('../src/attendancePayroll/apBridgeService');
      const employeeService = require('../src/employeeService');
      employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });
      const result = await apBridgeService.buildTemplatedEngineScript('E1');
      return !result.script.includes('onclick="delDept(') && !result.script.includes('onclick="addDept()');
    });

    await checkAsync('Approvals-only HOD gets a scoped script (2 employees, no salary) that is still syntactically valid', async () => {
      fakeAccess = { permission: 'Approvals only', active: true, isOwner: false, readOnly: true, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('hod.finance@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.ok === true && t.empCount === 2 && t.includeSalary === false;
    });

    console.log('='.repeat(70));
    console.log('hrEmail identity bootstrap (2026-12 LIVE BUG FIX) - the real session email always overwrites localStorage, never just a fallback');
    console.log('='.repeat(70));
    await checkAsync('the templated script ALWAYS overwrites localStorage.attendx_hruser with the real session email (never a conditional/fallback form) - covers a fresh browser with nothing stored yet', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.script.includes("localStorage.setItem('attendx_hruser',\"owner@alcoverealty.in\")") &&
        t.script.includes('return "owner@alcoverealty.in"})()') &&
        !t.script.includes('owner@yourcompany.example'); // the demo's own placeholder default never survives templating
    });
    await checkAsync('a DIFFERENT real session email templates to that SAME different email, not a hardcoded value - covers a shared PC whose localStorage still has a stale OTHER HR user\'s email: the templated code unconditionally overwrites it to the CURRENT real session on load, never leaves the stale one in place', async () => {
      fakeAccess = { permission: 'Approvals only', active: true, isOwner: false, readOnly: true, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('hod.finance@alcoverealty.in');
      new Function(t.script); // eslint-disable-line no-new-func
      return t.script.includes("localStorage.setItem('attendx_hruser',\"hod.finance@alcoverealty.in\")") &&
        t.script.includes('return "hod.finance@alcoverealty.in"})()');
    });
    await checkAsync('no active section-access grant (no real session reaching this far) -> ok:false, no script at all - never templates an hrEmail for someone with no access', async () => {
      fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
      const result = await apConsoleBridgeService.buildTemplatedConsoleScript('stranger@alcoverealty.in');
      return result.ok === false && !result.script;
    });

    console.log('='.repeat(70));
    console.log('LIVE BUG FIX - SITES/ODA (and every other real-backed global) localStorage override, widened per direct instruction ("shob variable check koro, shudhu SITES/ODA na") - same fix as the employee-app bridge, applied identically here');
    console.log('='.repeat(70));
    await checkAsync('restore() is narrowed to COAPP/WISH only in the console-bridged script too - every real-backed field is dropped from its own localStorage fold-in', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      return t.script.includes("function restore(){try{const o=JSON.parse(localStorage.getItem('attendx_core4')||'null');if(!o)return;if(o.COAPP)COAPP=o.COAPP;if(o.WISH)WISH=o.WISH}catch(_){}}") &&
        !t.script.includes("const rd=(k,d)=>");
    });
    await checkAsync('SITES\'/ODA\'s own standalone inline restores and the storage listener\'s FACES-specific re-read are all gone in the console-bridged script too', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      return !t.script.includes('if(Array.isArray(sv)&&sv.length)SITES=sv') && !t.script.includes('if(Array.isArray(ov))ODA=ov') &&
        !t.script.includes("e.key==='attendx_faces'");
    });
    await checkAsync('every stale real-backed localStorage key is explicitly deleted on load in the console-bridged script too ("purono stale localStorage key muche dao")', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const t = await apConsoleBridgeService.buildTemplatedConsoleScript('owner@alcoverealty.in');
      return t.script.includes("try{['attendx_sites','attendx_oda','attendx_odr','attendx_punches','attendx_faces'].forEach(function(k){localStorage.removeItem(k)})}catch(_){}\nrestore();if(!emp(ME))ME='ALC1042';");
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
    await checkAsync('/console-preview with active access -> 200-default, sends the real console HTML (live-incident fix 2026-12: through assetVersions.js, not a plain sendFile - so its own local static assets never go stale)', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-preview', 'owner@alcoverealty.in');
      const assetVersions = require('../src/assetVersions');
      return res.statusCode === 200 && res._headers['Cache-Control'] === 'no-store, must-revalidate' &&
        typeof res._sent === 'string' && res._sent.includes('<html') &&
        res._sent.includes('/attendx-demo/console-wi-theme.css?v=' + assetVersions.versionFor('attendx-demo/console-wi-theme.css')) &&
        res._sent.includes('console-phase2-guard.js?v=' + assetVersions.versionFor('attendx-demo/console-phase2-guard.js'));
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
    await checkAsync('/console-bridge-write.js with no access -> 403, no file sent (Round 27)', async () => {
      fakeAccess = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-bridge-write.js', 'nobody@alcoverealty.in');
      return res.statusCode === 403 && !res._sentFile;
    });
    await checkAsync('/console-bridge-write.js with active access -> 200-default, sends the real static write-bridge file', async () => {
      fakeAccess = { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] };
      const res = await callRoute('get', '/console-bridge-write.js', 'owner@alcoverealty.in');
      return res.statusCode === 200 && typeof res._sentFile === 'string' && res._sentFile.endsWith('apConsoleBridgeWrite.js');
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
