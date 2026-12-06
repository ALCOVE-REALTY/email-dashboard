// Attendance & Payroll (WI) - Phase 6 regression suite: Salary Master
// (encrypted, versioned, bulk import) and the Payroll Run (8 steps + CSV
// exports). Fully deterministic, zero Claude API calls, zero real
// Sheets/Drive calls. Run with `node scripts/check-attendance-payroll-phase6.js`.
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
  return { statusCode: 200, _json: null, _body: null, status(code) { this.statusCode = code; return this; }, json(obj) { this._json = obj; return this; }, send(b) { this._body = b; return this; }, setHeader() {} };
}
async function callAttendanceRoute(router, method, routePath, { query, params, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}
async function callAttendxRoute(router, method, routePath, { query, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: query || {}, params: {}, apEmployee: empCode ? { empCode } : undefined, headers: {} };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'SAL1', name: 'Salary Tester One', department: 'Finance', status: 'ACTIVE', contactNumber: '', uan: 'UAN001', esiNumber: 'ESI001' },
  { employeeId: 'SAL2', name: 'Salary Tester Two', department: 'Finance', status: 'ACTIVE', contactNumber: '', uan: 'UAN002', esiNumber: 'ESI002' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  process.env.AP_SALARY_ENCRYPTION_KEY = 'test-only-salary-key';
  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const cryptoUtil = require('../src/attendancePayroll/cryptoUtil');
  const salaryService = require('../src/attendancePayroll/salaryService');
  const salaryFileService = require('../src/attendancePayroll/salaryFileService');
  const payrollService = require('../src/attendancePayroll/payrollService');
  const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  const attendxRoutes = require('../src/attendxRoutes');

  try {
    const CURRENT = payCycleService.currentCycleStartYmd();
    const NEXT = payCycleService.nextCycleStartYmd();

    console.log('='.repeat(70));
    console.log('cryptoUtil - encrypt/decrypt round-trip, never plaintext-shaped');
    console.log('='.repeat(70));
    check('encryptJson/decryptJson round-trips a number', cryptoUtil.decryptJson('AP_SALARY_ENCRYPTION_KEY', cryptoUtil.encryptJson('AP_SALARY_ENCRYPTION_KEY', 55000)) === 55000);
    check('the encrypted string never contains the plaintext number as a substring', !cryptoUtil.encryptJson('AP_SALARY_ENCRYPTION_KEY', 55000).includes('55000'));

    console.log('='.repeat(70));
    console.log('Salary Master - validation, versioned history, encrypted at rest, closed-cycle lock');
    console.log('='.repeat(70));
    await checkAsync('addRevision rejects an unknown employee code', async () => (await salaryService.addRevision({ empCode: 'NOPE', gross: 50000, effectiveFrom: CURRENT, by: 'owner@test.local', reason: 'x', source: 'manual' })).ok === false);
    await checkAsync('addRevision rejects a non-positive gross', async () => (await salaryService.addRevision({ empCode: 'SAL1', gross: 0, effectiveFrom: CURRENT, by: 'owner@test.local', reason: 'x', source: 'manual' })).ok === false);
    await checkAsync('addRevision rejects an effectiveFrom that is not the current or next cycle', async () => (await salaryService.addRevision({ empCode: 'SAL1', gross: 50000, effectiveFrom: '2020-01-25', by: 'owner@test.local', reason: 'x', source: 'manual' })).ok === false);
    await checkAsync('a manual edit requires a reason', async () => (await salaryService.addRevision({ empCode: 'SAL1', gross: 50000, effectiveFrom: CURRENT, by: 'owner@test.local', source: 'manual' })).ok === false);
    await checkAsync('a valid manual revision succeeds', async () => (await salaryService.addRevision({ empCode: 'SAL1', gross: 50000, effectiveFrom: CURRENT, by: 'owner@test.local', reason: 'Annual revision', source: 'manual' })).ok === true);
    await checkAsync('grossInForce resolves the real number for the current cycle', async () => (await salaryService.grossInForce('SAL1', CURRENT)) === 50000);
    await checkAsync('grossInForce is null for an employee with no revision at all', async () => (await salaryService.grossInForce('SAL2', CURRENT)) === null);
    await checkAsync('a second revision at the SAME effectiveFrom updates it in place (correction), not a duplicate', async () => {
      await salaryService.addRevision({ empCode: 'SAL1', gross: 52000, effectiveFrom: CURRENT, by: 'owner@test.local', reason: 'Correction', source: 'manual' });
      const history = await salaryService.listRevisionsRaw('SAL1');
      return history.length === 1 && (await salaryService.grossInForce('SAL1', CURRENT)) === 52000;
    });
    await checkAsync('a NEXT-cycle revision does not change the CURRENT cycle\'s own resolved gross (closed/paid-cycle discipline)', async () => {
      await salaryService.addRevision({ empCode: 'SAL1', gross: 60000, effectiveFrom: NEXT, by: 'owner@test.local', reason: 'Raise', source: 'manual' });
      const current = await salaryService.grossInForce('SAL1', CURRENT);
      const next = await salaryService.grossInForce('SAL1', NEXT);
      return current === 52000 && next === 60000;
    });
    await checkAsync('listRevisionsDecrypted never leaves a grossEncrypted field on its output', async () => {
      const items = await salaryService.listRevisionsDecrypted('SAL1');
      return items.length === 2 && items.every((r) => r.grossEncrypted === undefined && typeof r.gross === 'number');
    });

    console.log('='.repeat(70));
    console.log('Salary Master - bulk import validation (your own exact rules)');
    console.log('='.repeat(70));
    await checkAsync('validateBatch flags an unknown employee code as an error', async () => {
      const r = await salaryService.validateBatch([{ empCode: 'GHOST', employeeName: 'X', gross: 40000, effectiveFrom: CURRENT }]);
      return r.rows[0].status === 'error';
    });
    await checkAsync('validateBatch flags a name mismatch as a warning, not an error', async () => {
      const r = await salaryService.validateBatch([{ empCode: 'SAL2', employeeName: 'Totally Wrong Name', gross: 40000, effectiveFrom: CURRENT }]);
      return r.rows[0].status === 'warning';
    });
    await checkAsync('validateBatch flags a zero/negative/non-numeric gross as an error', async () => {
      const r = await salaryService.validateBatch([
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: 0, effectiveFrom: CURRENT },
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: -500, effectiveFrom: CURRENT }
      ]);
      return r.rows.every((row) => row.status === 'error');
    });
    await checkAsync('validateBatch flags the SAME code appearing twice in one file as an error for both rows', async () => {
      const r = await salaryService.validateBatch([
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: 40000, effectiveFrom: CURRENT },
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: 41000, effectiveFrom: CURRENT }
      ]);
      return r.rows.every((row) => row.status === 'error') && r.summary.errorCount === 2;
    });
    await checkAsync('validateBatch marks a genuinely new employee as "new" and shows old vs new for a real change', async () => {
      const r = await salaryService.validateBatch([
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: 40000, effectiveFrom: CURRENT },
        { empCode: 'SAL1', employeeName: 'Salary Tester One', gross: 70000, effectiveFrom: CURRENT }
      ]);
      const sal2Row = r.rows.find((row) => row.empCode === 'SAL2');
      const sal1Row = r.rows.find((row) => row.empCode === 'SAL1');
      return sal2Row.status === 'new' && sal1Row.status === 'changed' && sal1Row.previousGross === 52000;
    });
    await checkAsync('importBatch saves only the non-error rows and reports the summary', async () => {
      const validated = await salaryService.validateBatch([
        { empCode: 'SAL2', employeeName: 'Salary Tester Two', gross: 45000, effectiveFrom: CURRENT },
        { empCode: 'GHOST', employeeName: 'X', gross: 1000, effectiveFrom: CURRENT }
      ]);
      const result = await salaryService.importBatch(validated.rows, 'owner@test.local', 'test.xlsx');
      const after = await salaryService.grossInForce('SAL2', CURRENT);
      return result.summary.savedCount === 1 && result.summary.errorCount === 1 && after === 45000;
    });

    console.log('='.repeat(70));
    console.log('Salary Master file service - template + round-trip parse');
    console.log('='.repeat(70));
    await checkAsync('buildTemplateWorkbookBuffer produces a real xlsx buffer pre-filled with active employees', async () => {
      const buf = await salaryFileService.buildTemplateWorkbookBuffer();
      const rows = await salaryFileService.parseUploadedFile(buf, 'template.xlsx');
      return Buffer.isBuffer(buf) && rows.length === FAKE_EMPLOYEES.length && rows.some((r) => r.empCode === 'SAL1');
    });

    console.log('='.repeat(70));
    console.log('Payroll Run - 8-step sequence, LOP/earnings/statutory math, 3-tier approve, disburse gating');
    console.log('='.repeat(70));
    await ruleVersionEngine.saveShift({ effectiveFrom: CURRENT, isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    await ruleVersionEngine.setAssignment({ effectiveFrom: CURRENT, empCode: 'SAL1', policyCode: 'HO', by: 'owner@test.local' });
    // SAL2 deliberately has a salary revision but NO shift assignment -
    // eligibleEmployeeCodes must skip them as an exception, never guess.

    await checkAsync('a step out of order is rejected (e.g. "lop" before "freeze")', async () => (await payrollService.runStep(CURRENT, 'lop', 'owner@test.local')).ok === false);
    await checkAsync('"freeze" succeeds as the first step', async () => (await payrollService.runStep(CURRENT, 'freeze', 'owner@test.local')).ok === true);
    await checkAsync('"exceptions" lists SAL1\'s single-punch days if any exist (none seeded here, so an empty but successful list)', async () => {
      const r = await payrollService.runStep(CURRENT, 'exceptions', 'owner@test.local');
      return r.ok === true && Array.isArray(r.run.exceptions);
    });
    let lopResult;
    await checkAsync('"lop" computes employeePayroll - SAL1 included (assigned+salaried), SAL2 excluded (no shift assignment)', async () => {
      lopResult = await payrollService.runStep(CURRENT, 'lop', 'owner@test.local');
      const rows = lopResult.run.employeePayroll;
      return lopResult.ok === true && rows.some((r) => r.empCode === 'SAL1') && !rows.some((r) => r.empCode === 'SAL2');
    });
    await checkAsync('earnings math: earned basic/flexi follow the actual payable/total ratio exactly, 50/50 split of gross (no real punches recorded here, so this proves the FORMULA, not a "perfect attendance" assumption)', async () => {
      const sal1 = lopResult.run.employeePayroll.find((r) => r.empCode === 'SAL1');
      const ratio = sal1.summary.total ? sal1.summary.payable / sal1.summary.total : 0;
      const expectedBasic = Math.round(26000 * ratio * 100) / 100;
      const expectedFlexi = Math.round(26000 * ratio * 100) / 100;
      return Math.abs(sal1.earnedBasic - expectedBasic) < 0.02 && Math.abs(sal1.earnedFlexi - expectedFlexi) < 0.02;
    });
    await checkAsync('PF = 12% of min(earned basic, 15000 ceiling)', async () => {
      const sal1 = lopResult.run.employeePayroll.find((r) => r.empCode === 'SAL1');
      return Math.abs(sal1.pf - 0.12 * Math.min(sal1.earnedBasic, 15000)) < 0.02;
    });
    await checkAsync('ESIC is 0 when gross is above the ESIC limit (21000)', async () => {
      const sal1 = lopResult.run.employeePayroll.find((r) => r.empCode === 'SAL1');
      return sal1.esicEe === 0 && sal1.esicEr === 0;
    });
    await checkAsync('"earnings" and "statutory" steps proceed in order after "lop"', async () => {
      const e = await payrollService.runStep(CURRENT, 'earnings', 'owner@test.local');
      const s = await payrollService.runStep(CURRENT, 'statutory', 'owner@test.local');
      return e.ok === true && s.ok === true;
    });
    await checkAsync('"variance" computes a current total with no previous cycle to compare (first-ever run)', async () => {
      const r = await payrollService.runStep(CURRENT, 'variance', 'owner@test.local');
      return r.ok === true && r.run.variance.prevTotal === null && typeof r.run.variance.currentTotal === 'number';
    });
    await checkAsync('"approve" tier hrHead cannot sign before hr', async () => (await payrollService.runStep(CURRENT, 'approve', 'headuser@test.local', { tier: 'hrHead' })).ok === false);
    await checkAsync('"disburse" is blocked before the run is locked', async () => (await payrollService.runStep(CURRENT, 'disburse', 'owner@test.local')).ok === false);
    await checkAsync('hr -> hrHead -> md sign-offs succeed in order, locking the run only after md', async () => {
      const hr = await payrollService.runStep(CURRENT, 'approve', 'hruser@test.local', { tier: 'hr' });
      const mid = await payrollService.getRun(CURRENT);
      const hrHead = await payrollService.runStep(CURRENT, 'approve', 'headuser@test.local', { tier: 'hrHead' });
      const md = await payrollService.runStep(CURRENT, 'approve', 'mduser@test.local', { tier: 'md' });
      return hr.ok && hrHead.ok && md.ok && mid.status !== 'locked' && md.run.status === 'locked';
    });
    await checkAsync('"disburse" now succeeds once locked', async () => {
      const r = await payrollService.runStep(CURRENT, 'disburse', 'owner@test.local');
      return r.ok === true && r.run.status === 'disbursed';
    });
    await checkAsync('buildExport produces real CSV text for all 4 export kinds (ESIC legitimately excludes SAL1 - their gross is above the ESIC limit)', async () => {
      const kindsExpectingSal1 = ['bank-advice', 'salary-register', 'pf-ecr'];
      for (const kind of kindsExpectingSal1) {
        const r = await payrollService.buildExport(CURRENT, kind);
        if (!r.ok || !r.csv.includes('SAL1')) return false;
      }
      const esic = await payrollService.buildExport(CURRENT, 'esic');
      return esic.ok === true && esic.csv.startsWith('Employee Code,ESI Number') && !esic.csv.includes('SAL1');
    });
    await checkAsync('buildExport logs an audit entry (group/action/kind/cycle/source) on a successful export, and nothing on an unknown kind', async () => {
      const origLogSettingsAudit = settingsAuditLog.logSettingsAudit;
      const calls = [];
      settingsAuditLog.logSettingsAudit = async (group, entry) => { calls.push({ group, entry }); };
      try {
        const r = await payrollService.buildExport(CURRENT, 'bank-advice', 'exporter-p6@test.local');
        const bad = await payrollService.buildExport(CURRENT, 'not-a-real-kind', 'exporter-p6@test.local');
        if (!r.ok || bad.ok) return false;
        if (calls.length !== 1) return false;
        const { group, entry } = calls[0];
        return group === 'attendance-payroll-payroll-runs' && entry.action === 'export' && entry.kind === 'bank-advice' && entry.cycle === CURRENT && entry.source === 'exporter-p6@test.local';
      } finally {
        settingsAuditLog.logSettingsAudit = origLogSettingsAudit;
      }
    });

    console.log('='.repeat(70));
    console.log('Routes - Salary Master is NEVER reachable by Approvals only / View only, server-side (handover\'s own explicit rule)');
    console.log('='.repeat(70));
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-p6@ap-phase6-test.local';
    await sectionAccessService.upsertAccess({ email: 'approvals-p6@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'viewonly-p6@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'payrollonly-p6@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });
    await checkAsync('GET /salary/:empCode/history - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/salary/:empCode/history', { email: 'approvals-p6@test.local', params: { empCode: 'SAL1' } })).status === 403);
    await checkAsync('GET /salary/:empCode/history - View only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/salary/:empCode/history', { email: 'viewonly-p6@test.local', params: { empCode: 'SAL1' } })).status === 403);
    await checkAsync('GET /salary/:empCode/history - Payroll only gets through', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/salary/:empCode/history', { email: 'payrollonly-p6@test.local', params: { empCode: 'SAL1' } })).status !== 403);
    await checkAsync('GET /payroll/runs/:cycle - Approvals only gets 403 (no apPayroll in its list)', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/payroll/runs/:cycle', { email: 'approvals-p6@test.local', params: { cycle: CURRENT } })).status === 403);
    await checkAsync('GET /payroll/runs/:cycle/export/:kind - Approvals only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/payroll/runs/:cycle/export/:kind', { email: 'approvals-p6@test.local', params: { cycle: CURRENT, kind: 'bank-advice' } })).status === 403);
    await checkAsync('GET /payroll/runs/:cycle/export/:kind - View only gets 403', async () => (await callAttendanceRoute(attendancePayrollRoutes, 'get', '/payroll/runs/:cycle/export/:kind', { email: 'viewonly-p6@test.local', params: { cycle: CURRENT, kind: 'bank-advice' } })).status === 403);
    await checkAsync('GET /payroll/runs/:cycle/export/:kind - Payroll only gets through (a real CSV body, not 403)', async () => {
      const handler = findRouteHandler(attendancePayrollRoutes, 'get', '/payroll/runs/:cycle/export/:kind');
      const req = { body: {}, query: {}, params: { cycle: CURRENT, kind: 'bank-advice' }, hrUser: { email: 'payrollonly-p6@test.local' } };
      const res = fakeRes();
      await handler(req, res);
      return res.statusCode !== 403 && typeof res._body === 'string' && res._body.includes('SAL1');
    });

    console.log('='.repeat(70));
    console.log('AttendX payslip - an employee only ever sees their OWN payslip, never another\'s');
    console.log('='.repeat(70));
    await checkAsync('GET /payslip for SAL1 (assigned+salaried) returns a real computed payslip', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/payslip', { empCode: 'SAL1' });
      return res.body.ok === true && typeof res.body.payslip.netPay === 'number';
    });
    await checkAsync('GET /payslip for an employee with a salary but NO shift assignment returns a clear error, never a guessed/zero-deduction payslip', async () => {
      const res = await callAttendxRoute(attendxRoutes, 'get', '/payslip', { empCode: 'SAL2' });
      return res.status === 400 && res.body.ok === false;
    });
    check('the payslip route never accepts an empCode from the request body/query - only req.apEmployee', (() => {
      const handler = findRouteHandler(attendxRoutes, 'get', '/payslip');
      const src = handler.toString();
      return !/req\.(query|body)\.empCode/.test(src);
    })());

    if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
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
