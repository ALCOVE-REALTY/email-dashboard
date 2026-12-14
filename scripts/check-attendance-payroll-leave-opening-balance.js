// Attendance & Payroll (WI) - Leave opening balance Excel import
// (ROADMAP.md B9, go-live checklist item 5). Fully deterministic, zero
// Claude API calls, zero real Sheets/Drive calls, zero real file I/O
// (exceljs works entirely on in-memory buffers).
//
// The two multer-wrapped routes (/leave-opening-balance/template needs no
// file and IS tested here directly; /leave-opening-balance/import/preview
// needs a real multipart body, which this repo's own callRoute harness
// can't construct - same gap the sibling /salary/import/preview route
// already has, covered only by a UI suite, not a deterministic one here)
// - parseUploadedFile and validateOpeningBalanceBatch/importOpeningBalanceBatch
// (the actual logic those routes call) are fully covered directly below,
// bypassing HTTP entirely.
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
    statusCode: 200, _json: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; }
  };
}
async function callRoute(router, method, routePath, { query, email, body } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'LB1', name: 'Leave Balance Tester One', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'LB2', name: 'Leave Balance Tester Two', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'LBINACTIVE', name: 'Leave Balance Exited Tester', department: 'Finance', status: 'INACTIVE', contactNumber: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const leaveOpeningBalanceFileService = require('../src/attendancePayroll/leaveOpeningBalanceFileService');
  const leaveService = require('../src/attendancePayroll/leaveService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  try {
    console.log('='.repeat(70));
    console.log('leaveOpeningBalanceFileService - template build + round-trip parse');
    console.log('='.repeat(70));
    await checkAsync('buildTemplateWorkbookBuffer - header row + one row per ACTIVE employee, INACTIVE excluded', async () => {
      const buf = await leaveOpeningBalanceFileService.buildTemplateWorkbookBuffer();
      const rows = await leaveOpeningBalanceFileService.parseUploadedFile(buf, 'template.xlsx');
      return rows.length === 2 &&
        rows.some((r) => r.empCode === 'LB1' && r.employeeName === 'Leave Balance Tester One' && r.pl === '') &&
        rows.some((r) => r.empCode === 'LB2') &&
        !rows.some((r) => r.empCode === 'LBINACTIVE');
    });
    await checkAsync('EXPECTED_HEADERS is the 5-column shape the template/parser both use', () =>
      JSON.stringify(leaveOpeningBalanceFileService.EXPECTED_HEADERS) === JSON.stringify(['Employee Code', 'Employee Name', 'PL', 'ML', 'BL']));
    await checkAsync('a fully-blank row (beyond the real data rows) is skipped, not returned as a row', async () => {
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet('x');
      sheet.addRow(leaveOpeningBalanceFileService.EXPECTED_HEADERS);
      sheet.addRow(['LB1', 'Leave Balance Tester One', 10, '', '']);
      sheet.addRow(['', '', '', '', '']);
      const buf = await wb.xlsx.writeBuffer();
      const rows = await leaveOpeningBalanceFileService.parseUploadedFile(buf, 'x.xlsx');
      return rows.length === 1 && rows[0].empCode === 'LB1' && rows[0].pl === '10';
    });

    console.log('='.repeat(70));
    console.log('leaveService.validateOpeningBalanceRow / validateOpeningBalanceBatch');
    console.log('='.repeat(70));
    await checkAsync('unknown employee code -> error', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'NOPE', employeeName: 'Ghost', pl: '10', ml: '', bl: '' }]);
      return r.summary.errorCount === 1 && r.rows[0].status === 'error' && /not found/i.test(r.rows[0].errorMessage);
    });
    await checkAsync('non-numeric PL value -> error', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: 'abc', ml: '', bl: '' }]);
      return r.summary.errorCount === 1 && r.rows[0].status === 'error' && /PL must be a number/.test(r.rows[0].errorMessage);
    });
    await checkAsync('all three columns blank -> error (nothing to import for this employee)', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '', ml: '', bl: '' }]);
      return r.summary.errorCount === 1 && /No PL\/ML\/BL value/.test(r.rows[0].errorMessage);
    });
    await checkAsync('duplicate employee code within one file -> error on the duplicate', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([
        { empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '10', ml: '', bl: '' },
        { empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '12', ml: '', bl: '' }
      ]);
      return r.summary.errorCount === 2 && r.rows.every((row) => /more than once/.test(row.errorMessage));
    });
    await checkAsync('fresh employee (balance 0), PL target 15 -> status changed, delta.PL=15, ML/BL delta=0', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB2', employeeName: 'Leave Balance Tester Two', pl: '15', ml: '', bl: '' }]);
      const row = r.rows[0];
      return row.status === 'changed' && row.deltas.PL === 15 && row.deltas.ML === 0 && row.deltas.BL === 0;
    });
    await checkAsync('name mismatch -> status warning, not error (still importable)', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB2', employeeName: 'Totally Different Name', pl: '15', ml: '', bl: '' }]);
      return r.rows[0].status === 'warning' && /Name on file/.test(r.rows[0].warningMessage);
    });

    console.log('='.repeat(70));
    console.log('leaveService.importOpeningBalanceBatch - delta is computed against REAL current balance, not trusted from the file');
    console.log('='.repeat(70));
    await leaveService.creditLedger({ empCode: 'LB1', type: 'PL', days: 5, remark: 'pre-existing', by: 'owner@test.local' });
    await checkAsync('LB1 already has PL=5 on the real ledger; target PL=20 in the file -> delta=15, not 20', async () => {
      const r = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '20', ml: '', bl: '' }]);
      return r.rows[0].deltas.PL === 15;
    });
    await checkAsync('importing that batch actually credits the delta (not the raw target) - balancesFor confirms PL=20 after', async () => {
      const validated = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '20', ml: '', bl: '' }]);
      const result = await leaveService.importOpeningBalanceBatch(validated.rows, 'owner@test.local', 'test-import.xlsx');
      const balances = await leaveService.balancesFor('LB1');
      return result.summary.savedCount === 1 && result.summary.errorCount === 0 && balances.PL === 20;
    });
    await checkAsync('a row with status=error from validation is never credited by importOpeningBalanceBatch, passed through unchanged', async () => {
      const validated = await leaveService.validateOpeningBalanceBatch([{ empCode: 'GHOST2', employeeName: 'x', pl: '10', ml: '', bl: '' }]);
      const result = await leaveService.importOpeningBalanceBatch(validated.rows, 'owner@test.local', 'test-import.xlsx');
      return result.summary.errorCount === 1 && result.rows[0].status === 'error';
    });
    await checkAsync('ML/BL with a zero delta are never credited (creditedTypes excludes them)', async () => {
      await leaveService.creditLedger({ empCode: 'LB2', type: 'ML', days: 4, remark: 'pre-existing', by: 'owner@test.local' });
      const validated = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB2', employeeName: 'Leave Balance Tester Two', pl: '', ml: '4', bl: '3' }]);
      const result = await leaveService.importOpeningBalanceBatch(validated.rows, 'owner@test.local', 'test-import.xlsx');
      return result.rows[0].creditedTypes.includes('BL') && !result.rows[0].creditedTypes.includes('ML') && !result.rows[0].creditedTypes.includes('PL');
    });

    console.log('='.repeat(70));
    console.log('Route gating - GET /leave-opening-balance/template (Owner/Full access/Payroll only, same posture as the single-row Set-opening-balance action)');
    console.log('='.repeat(70));
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-lb@ap-leave-opening-balance-test.local';
    await sectionAccessService.upsertAccess({ email: 'full-lb@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'viewonly-lb@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'approvals-lb@test.local', permission: 'Approvals only', active: true, by: process.env.AP_OWNER_EMAIL });
    await sectionAccessService.upsertAccess({ email: 'payroll-lb@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });
    try {
      await checkAsync('template - Owner gets through (200, real xlsx content-type header set elsewhere)', async () => {
        const res = await callRoute(attendancePayrollRoutes, 'get', '/leave-opening-balance/template', { email: process.env.AP_OWNER_EMAIL });
        return res.status !== 403;
      });
      await checkAsync('template - Full access gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/leave-opening-balance/template', { email: 'full-lb@test.local' })).status !== 403);
      await checkAsync('template - View only gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/leave-opening-balance/template', { email: 'viewonly-lb@test.local' })).status === 403);
      await checkAsync('template - Approvals only gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/leave-opening-balance/template', { email: 'approvals-lb@test.local' })).status === 403);
      // Payroll only is blocked here too - but by the BASE apLeaveAssign view
      // gate (Payroll only has no apLeaveAssign view access today), not by
      // canSetOpeningBalance itself - same already-accepted, documented
      // limitation the sibling /leave-ledger mode==='set' check has (see
      // that route's own comment). Not a new gap introduced here.
      await checkAsync('template - Payroll only gets 403 today (blocked by the base apLeaveAssign view gate, not a new restriction)', async () =>
        (await callRoute(attendancePayrollRoutes, 'get', '/leave-opening-balance/template', { email: 'payroll-lb@test.local' })).status === 403);

      console.log('='.repeat(70));
      console.log('Route gating - POST /leave-opening-balance/import/confirm (no multer involved, directly testable)');
      console.log('='.repeat(70));
      await checkAsync('confirm - Owner can import a validated row, real ledger credit lands', async () => {
        const validated = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '25', ml: '', bl: '' }]);
        const res = await callRoute(attendancePayrollRoutes, 'post', '/leave-opening-balance/import/confirm',
          { email: process.env.AP_OWNER_EMAIL, body: { rows: validated.rows, fileName: 'route-test.xlsx' } });
        const balances = await leaveService.balancesFor('LB1');
        return res.status !== 403 && res.body.ok === true && balances.PL === 25;
      });
      await checkAsync('confirm - View only gets 403, nothing imported', async () => {
        const before = await leaveService.balancesFor('LB1');
        const validated = await leaveService.validateOpeningBalanceBatch([{ empCode: 'LB1', employeeName: 'Leave Balance Tester One', pl: '99', ml: '', bl: '' }]);
        const res = await callRoute(attendancePayrollRoutes, 'post', '/leave-opening-balance/import/confirm',
          { email: 'viewonly-lb@test.local', body: { rows: validated.rows, fileName: 'route-test.xlsx' } });
        const after = await leaveService.balancesFor('LB1');
        return res.status === 403 && after.PL === before.PL;
      });
    } finally {
      if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;
    }
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
  }

  console.log('='.repeat(70));
  console.log('RESULT:', pass, 'passed,', fail, 'failed');
  if (failures.length) { console.log('Failures:', failures.join(' | ')); process.exitCode = 1; }
}

main().catch((err) => { console.error('Fatal error:', err); process.exitCode = 1; })
  .finally(() => process.exit(fail ? 1 : 0));
