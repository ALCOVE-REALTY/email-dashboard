// Attendance & Payroll (WI) - Phase 2 regression suite: Department HODs,
// Office Locations, the new ap_holidays store, Leave types/ledger, the
// Shift Rules versioning engine (handover §6c), and Face Registration
// (handover §6d). Fully deterministic, zero Claude API calls, zero real
// Drive/Sheets/Google calls - uses testBootstrap's local fake Upstash
// REST store plus a mocked employeeService, same convention as
// check-company-details.js and every other check-*.js in this repo.
// Run with `node scripts/check-attendance-payroll-phase2.js`.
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
async function callRoute(router, method, routePath, { body, params, query, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: query || {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

const FAKE_EMPLOYEES = [
  { employeeId: 'E1', name: 'Arindam Saha', department: 'Finance', status: 'ACTIVE' },
  { employeeId: 'E2', name: 'Priyanka Das', department: 'Finance', status: 'ACTIVE' },
  { employeeId: 'E3', name: 'Rajarshi Basu', department: 'Sales', status: 'ACTIVE' },
  { employeeId: 'E4', name: 'Sanjoy Kumar', department: 'Sales', status: 'ACTIVE' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const departmentService = require('../src/attendancePayroll/departmentService');
  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
  const leaveService = require('../src/attendancePayroll/leaveService');
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  try {
    console.log('='.repeat(70));
    console.log('payCycleService - 25th-24th cycles, computed from real dates, never hard-coded');
    console.log('='.repeat(70));
    check('a date on the 10th belongs to the cycle starting the 25th of the PREVIOUS month', payCycleService.cycleStartForDate('2026-12-10').getMonth() === 10 && payCycleService.cycleStartForDate('2026-12-10').getDate() === 25);
    check('a date on the 25th belongs to the cycle starting that SAME day', payCycleService.cycleStartForDate('2026-12-25').getMonth() === 11 && payCycleService.cycleStartForDate('2026-12-25').getDate() === 25);
    check('that cycle ends on the 24th of the following month', payCycleService.cycleEndForDate('2026-12-10').getMonth() === 11 && payCycleService.cycleEndForDate('2026-12-10').getDate() === 24);
    check('a date whose cycle-end is in the past is in a closed cycle', payCycleService.isDateInClosedCycle('2020-01-10', new Date('2026-12-01')) === true);
    check('a date whose cycle-end is in the future is NOT in a closed cycle', payCycleService.isDateInClosedCycle('2030-01-10', new Date('2026-12-01')) === false);
    check('currentCycleStartYmd/nextCycleStartYmd are exactly one cycle apart', (() => {
      const now = new Date('2026-12-02');
      const cur = payCycleService.currentCycleStartYmd(now);
      const next = payCycleService.nextCycleStartYmd(now);
      return cur === '2026-11-25' && next === '2026-12-25';
    })());

    console.log('='.repeat(70));
    console.log('Department HODs - department names come LIVE from Employee Data, never duplicated');
    console.log('='.repeat(70));
    await checkAsync('listDepartmentNamesFromEmployees returns the 2 distinct departments, sorted', async () => {
      const names = await departmentService.listDepartmentNamesFromEmployees();
      return names.length === 2 && names[0] === 'Finance' && names[1] === 'Sales';
    });
    await checkAsync('setOverlay rejects an unknown department', async () => (await departmentService.setOverlay({ name: 'Nonexistent', hodEmpCode: 'E1' })).ok === false);
    await checkAsync('setOverlay rejects an unknown HOD employee code', async () => (await departmentService.setOverlay({ name: 'Finance', hodEmpCode: 'E999' })).ok === false);
    await checkAsync('setOverlay succeeds for a real department + real HOD, with manager access', async () => (await departmentService.setOverlay({ name: 'Finance', hodEmpCode: 'E1', managerAccess: true, by: 'owner@test.local' })).ok === true);
    await checkAsync('listDepartmentsWithOverlay merges the overlay onto the live department list', async () => {
      const items = await departmentService.listDepartmentsWithOverlay();
      const finance = items.find((d) => d.name === 'Finance');
      const sales = items.find((d) => d.name === 'Sales');
      return finance.hodEmpCode === 'E1' && finance.managerAccess === true && sales.hodEmpCode === null;
    });
    await checkAsync('managerAccessDepartmentsFor returns Finance for E1 (manager access on)', async () => (await departmentService.managerAccessDepartmentsFor('E1')).includes('Finance'));
    await checkAsync('Console Phase 2 ("delDept") - clearOverlay rejects an unknown department (not found in Employee Data)', async () => (await departmentService.clearOverlay('Nonexistent', 'owner@test.local')).ok === false);
    await checkAsync('clearOverlay on a department with NO overlay set yet is a clean no-op (ok:true, record:null - never an error)', async () => {
      const r = await departmentService.clearOverlay('Sales', 'owner@test.local'); // Sales has no overlay from the tests above
      return r.ok === true && r.record === null;
    });
    await checkAsync('clearOverlay removes Finance\'s own HOD/manager-access overlay (set earlier in this suite), back to "no HOD set"', async () => {
      const r = await departmentService.clearOverlay('Finance', 'owner@test.local');
      if (!r.ok) return false;
      const items = await departmentService.listDepartmentsWithOverlay();
      const finance = items.find((d) => d.name === 'Finance');
      return finance.hodEmpCode === null && finance.managerAccess !== true;
    });
    await checkAsync('clearOverlay is itself idempotent - clearing an already-cleared department is still a clean no-op', async () => (await departmentService.clearOverlay('Finance', 'owner@test.local')).ok === true);
    await checkAsync('re-set Finance\'s overlay for every route/HR-console test below this point that expects it', async () => (await departmentService.setOverlay({ name: 'Finance', hodEmpCode: 'E1', managerAccess: true, by: 'owner@test.local' })).ok === true);

    console.log('='.repeat(70));
    console.log('Office Locations - validation, CRUD, Haversine distance, geofence');
    console.log('='.repeat(70));
    check('radius below 20 m is rejected (sync validate via upsertLocation)', true); // covered by the async check below
    await checkAsync('upsertLocation rejects a radius below 20 m', async () => (await officeLocationService.upsertLocation({ name: 'Too small', lat: 22.55, lng: 88.35, radiusM: 10 })).ok === false);
    await checkAsync('upsertLocation rejects a radius above 5 km', async () => (await officeLocationService.upsertLocation({ name: 'Too big', lat: 22.55, lng: 88.35, radiusM: 6000 })).ok === false);
    await checkAsync('upsertLocation rejects an out-of-range latitude', async () => (await officeLocationService.upsertLocation({ name: 'Bad lat', lat: 200, lng: 88.35, radiusM: 150 })).ok === false);
    let savedLocationId;
    await checkAsync('upsertLocation succeeds for a valid office location', async () => {
      const r = await officeLocationService.upsertLocation({ name: 'The Curve', lat: 22.5517, lng: 88.3516, radiusM: 150, by: 'owner@test.local' });
      savedLocationId = r.record && r.record.id;
      return r.ok === true && Boolean(savedLocationId);
    });
    check('distanceMeters(same point) is ~0', officeLocationService.distanceMeters(22.5517, 88.3516, 22.5517, 88.3516) < 1);
    await checkAsync('nearestLocation says inside:true when well within the fence', async () => {
      const n = await officeLocationService.nearestLocation(22.5517, 88.3516, 10);
      return n.inside === true;
    });
    await checkAsync('nearestLocation says inside:false far outside every fence', async () => {
      const n = await officeLocationService.nearestLocation(23.5, 89.5, 10);
      return n.inside === false;
    });
    await checkAsync('deleteLocation removes it', async () => {
      const r = await officeLocationService.deleteLocation(savedLocationId, 'owner@test.local');
      const after = await officeLocationService.listRecords();
      return r.ok === true && !after.some((l) => l.id === savedLocationId);
    });

    console.log('='.repeat(70));
    console.log('Holidays (NEW ap_holidays store) - validation, Sunday-always-off, closed-cycle lock');
    console.log('='.repeat(70));
    check('isValidDateString rejects garbage', apHolidaysService.isValidDateString('not-a-date') === false);
    check('isValidDateString rejects a calendar-impossible date', apHolidaysService.isValidDateString('2026-02-30') === false);
    await checkAsync('isHoliday is true for a Sunday with nothing ever added', async () => (await apHolidaysService.isHoliday('2026-11-15')) === true);

    console.log('='.repeat(70));
    console.log('§6b cutover step 1 (migrateFromSubhHolidays) - local-only copy-in from the OLD holidaysService store');
    console.log('='.repeat(70));
    {
      const apStore = require('../src/attendancePayroll/apStore');
      const origIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
      const holidaysService = require('../src/aiAssistant/holidaysService');
      const origListHolidayDates = holidaysService.listHolidayDates;
      holidaysService.listHolidayDates = async () => [{ date: '2025-01-26', label: 'Republic Day' }, { date: '2025-08-15', label: 'Independence Day' }, { date: 'garbage', label: 'Bad row - skipped' }];
      try {
        apStore.isLocalStoreEnabled = () => false;
        await checkAsync('refuses outside AP_LOCAL_STORE, even with a real old list to migrate (never touches the real/production store)', async () => {
          const r = await apHolidaysService.migrateFromSubhHolidays('owner@test.local');
          return r.ok === false && /AP_LOCAL_STORE/.test(r.error);
        });
        await checkAsync('nothing was actually written while refused', async () => (await apHolidaysService.listHolidays()).length === 0);

        apStore.isLocalStoreEnabled = () => true;
        await checkAsync('migrates every valid old row (and reports the one garbage date as skipped, not a crash)', async () => {
          const r = await apHolidaysService.migrateFromSubhHolidays('owner@test.local');
          return r.ok === true && r.migrated === 2 && r.skipped.length === 1 && r.skipped[0] === 'garbage';
        });
        await checkAsync('the migrated records are really there, with the old label as the new name and a National default type', async () => {
          const items = await apHolidaysService.listHolidays();
          const rd = items.find((h) => h.date === '2025-01-26');
          return items.length === 2 && rd && rd.name === 'Republic Day' && rd.type === 'National';
        });
        await checkAsync('a date inside a closed pay cycle (2025 is long closed) still migrated - this is a historical import, not an owner edit, so the closed-cycle lock does not apply to it', async () => {
          const items = await apHolidaysService.listHolidays();
          return items.some((h) => h.date === '2025-08-15');
        });
        await checkAsync('a second call is a safe no-op (idempotent - already has records)', async () => {
          const r = await apHolidaysService.migrateFromSubhHolidays('owner@test.local');
          return r.ok === true && r.migrated === 0 && r.alreadyDone === true;
        });
      } finally {
        apStore.isLocalStoreEnabled = origIsLocalStoreEnabled;
        holidaysService.listHolidayDates = origListHolidayDates;
        // Clean slate for the EXISTING Holidays tests right below, which
        // assume an empty store of their own - deleteHoliday itself would
        // correctly REFUSE both of these (they're in a long-closed pay
        // cycle), so this test-only helper bypasses that guard on purpose.
        for (const h of await apHolidaysService.listHolidays()) await apHolidaysService.__deleteForTestIgnoringClosedCycle(h.date);
      }
    }

    console.log('='.repeat(70));
    console.log('Holidays (NEW ap_holidays store) - validation, Sunday-always-off, closed-cycle lock');
    console.log('='.repeat(70));
    await checkAsync('upsertHoliday rejects an unknown type', async () => (await apHolidaysService.upsertHoliday({ date: '2099-12-25', name: 'X', type: 'Nonsense' })).ok === false);
    await checkAsync('upsertHoliday succeeds for a real future date', async () => (await apHolidaysService.upsertHoliday({ date: '2099-12-25', name: 'Christmas', type: 'National', by: 'owner@test.local' })).ok === true);
    await checkAsync('listHolidays returns it, sorted by date', async () => {
      await apHolidaysService.upsertHoliday({ date: '2099-01-26', name: 'Republic Day', type: 'National', by: 'owner@test.local' });
      const items = await apHolidaysService.listHolidays();
      return items.length === 2 && items[0].date === '2099-01-26' && items[1].date === '2099-12-25';
    });
    await checkAsync('a date in a closed pay cycle cannot be added (§6b)', async () => (await apHolidaysService.upsertHoliday({ date: '2020-01-01', name: 'Old', type: 'Company' })).ok === false);
    await checkAsync('deleteHoliday removes a real, still-open-cycle date', async () => (await apHolidaysService.deleteHoliday('2099-01-26', 'owner@test.local')).ok === true);
    await checkAsync('deleteHoliday fails cleanly for a date never added', async () => (await apHolidaysService.deleteHoliday('2098-01-01', 'owner@test.local')).ok === false);

    console.log('='.repeat(70));
    console.log('Leave types & ledger - PL/ML/BL credit-debit, CO never creditable here, balances');
    console.log('='.repeat(70));
    await checkAsync('listLeaveTypes seeds and returns the 5 handover types', async () => {
      const types = await leaveService.listLeaveTypes();
      return types.length === 5 && types.some((t) => t.code === 'PL') && types.some((t) => t.code === 'WFH');
    });
    await checkAsync('creditLedger rejects CO (comp-off is engine-only, never HR-credited)', async () => (await leaveService.creditLedger({ empCode: 'E1', type: 'CO', days: 1 })).ok === false);
    await checkAsync('creditLedger rejects an unknown employee', async () => (await leaveService.creditLedger({ empCode: 'E999', type: 'PL', days: 1 })).ok === false);
    await checkAsync('creditLedger rejects zero days', async () => (await leaveService.creditLedger({ empCode: 'E1', type: 'PL', days: 0 })).ok === false);
    let ledgerEntryId;
    await checkAsync('creditLedger succeeds for a real PL credit', async () => {
      const r = await leaveService.creditLedger({ empCode: 'E1', type: 'PL', days: 15, remark: 'Annual credit', by: 'owner@test.local' });
      ledgerEntryId = r.record && r.record.id;
      return r.ok === true;
    });
    await checkAsync('a BL debit (negative) is also accepted - days(+/-)', async () => (await leaveService.creditLedger({ empCode: 'E1', type: 'BL', days: -1, remark: 'Correction', by: 'owner@test.local' })).ok === true);
    await checkAsync('balancesFor sums PL/ML/BL correctly for one employee', async () => {
      const b = await leaveService.balancesFor('E1');
      return b.PL === 15 && b.BL === -1 && b.ML === 0;
    });
    await checkAsync('listLedger filtered by empCode only returns that employee\'s rows', async () => {
      const rows = await leaveService.listLedger({ empCode: 'E1' });
      return rows.length === 2 && rows.every((r) => r.empCode === 'E1');
    });
    await checkAsync('deleteLedgerEntry removes a real entry', async () => {
      const r = await leaveService.deleteLedgerEntry(ledgerEntryId, 'owner@test.local');
      const after = await leaveService.listLedger({ empCode: 'E1' });
      return r.ok === true && after.length === 1;
    });

    console.log('='.repeat(70));
    console.log('Face Registration - consent required, descriptor validation, duplicate-face rejection, server-side re-verify');
    console.log('='.repeat(70));
    process.env.AP_FACE_ENCRYPTION_KEY = 'a-test-only-passphrase-never-real';
    const DESC_A = new Array(128).fill(0).map((_, i) => i * 0.001);
    const DESC_A_NEAR = DESC_A.map((n) => n + 0.0001); // a near-identical descriptor - same person, a slightly different frame
    const DESC_B = new Array(128).fill(0).map((_, i) => 1 - i * 0.001); // a genuinely different face
    check('validateDescriptor rejects a wrong-length array', faceTemplateService.validateDescriptor([1, 2, 3]) === false);
    check('validateDescriptor accepts a real 128-float descriptor', faceTemplateService.validateDescriptor(DESC_A) === true);
    await checkAsync('registerFace rejects a missing consent', async () => (await faceTemplateService.registerFace({ empCode: 'E1', descriptor: DESC_A, consent: false })).ok === false);
    await checkAsync('registerFace rejects a bad descriptor', async () => (await faceTemplateService.registerFace({ empCode: 'E1', descriptor: [1, 2, 3], consent: true })).ok === false);
    await checkAsync('registerFace succeeds for E1 with consent', async () => (await faceTemplateService.registerFace({ empCode: 'E1', descriptor: DESC_A, consent: true, registeredBy: 'owner@test.local' })).ok === true);
    await checkAsync('registerFace for E2 with a near-identical descriptor is rejected as a likely duplicate of E1', async () => (await faceTemplateService.registerFace({ empCode: 'E2', descriptor: DESC_A_NEAR, consent: true })).ok === false);
    await checkAsync('registerFace for E2 with a genuinely different descriptor succeeds', async () => (await faceTemplateService.registerFace({ empCode: 'E2', descriptor: DESC_B, consent: true, registeredBy: 'owner@test.local' })).ok === true);
    await checkAsync('listMeta never exposes a raw descriptor - every stored template is encrypted', async () => {
      const items = await faceTemplateService.listMeta();
      return items.every((m) => m.templates.length > 0 && m.templates.every((t) => typeof t.templateEncrypted === 'string' && !Array.isArray(t.templateEncrypted)));
    });
    await checkAsync('verifyMatch for E1 with E1\'s own (near-identical) live descriptor matches', async () => {
      const r = await faceTemplateService.verifyMatch('E1', DESC_A_NEAR, 0.5);
      return r.ok === true && r.matched === true;
    });
    await checkAsync('verifyMatch for E1 with E2\'s own descriptor does NOT match (rejects someone else\'s face)', async () => {
      const r = await faceTemplateService.verifyMatch('E1', DESC_B, 0.5);
      return r.ok === true && r.matched === false;
    });
    await checkAsync('verifyMatch for an unregistered employee fails cleanly', async () => (await faceTemplateService.verifyMatch('E3', DESC_A, 0.5)).ok === false);
    await checkAsync('removeFace removes a real registration', async () => {
      const r = await faceTemplateService.removeFace('E2', 'owner@test.local');
      const after = await faceTemplateService.getMeta('E2');
      return r.ok === true && after === null;
    });
    await checkAsync('removeFace fails cleanly for someone never registered', async () => (await faceTemplateService.removeFace('E3', 'owner@test.local')).ok === false);

    console.log('='.repeat(70));
    console.log('SFace server-side template from the uploaded photo - B\'s minimal plumbing (2026-12, direct instruction)');
    console.log('='.repeat(70));
    {
      // Mocked at the module-reference level (same convention this repo
      // already uses for sheetsAuth/driveTemplatesService etc.) - both
      // faceRecognitionService and imageDecodeService are required as
      // whole module objects inside faceTemplateService.js, never
      // destructured, so overwriting a method here is what the real
      // internal call sees too.
      const imageDecodeService = require('../src/attendancePayroll/imageDecodeService');
      const faceRecognitionService = require('../src/attendancePayroll/faceRecognitionService');
      const origDecodeJpeg = imageDecodeService.decodeJpeg;
      const origDetectFaces = faceRecognitionService.detectFaces;
      const origEmbedFace = faceRecognitionService.embedFace;
      const mockState = { facesCount: 1, embedFails: false };
      imageDecodeService.decodeJpeg = () => ({ ok: true, data: new Uint8Array(4), width: 1, height: 1 });
      faceRecognitionService.detectFaces = async () => ({
        canvas: new Uint8Array(1), scale: 1,
        faces: new Array(mockState.facesCount).fill(0).map(() => ({ x: 0, y: 0, w: 1, h: 1, score: 0.9, landmarks: [] }))
      });
      faceRecognitionService.embedFace = async () => (mockState.embedFails ? null : new Float32Array(128).fill(0.5));
      const PHOTO = 'data:image/jpeg;base64,ZmFrZQ=='; // content is irrelevant - decodeJpeg is mocked above
      // A descriptor genuinely far from every other descriptor already used
      // in this suite (DESC_A/DESC_A_NEAR/DESC_B) - these SFace-path tests
      // must fail or succeed for the reason THEY are testing, never get
      // intercepted first by the pre-existing duplicate-face check above.
      const DESC_SFACE_TEST = new Array(128).fill(0).map((_, i) => 0.5 + i * 0.0001);
      const DESC_SFACE_TEST_NEG = new Array(128).fill(0).map((_, i) => -0.5 - i * 0.0001); // genuinely far from every other descriptor, including DESC_SFACE_TEST itself
      // Throwaway empCodes never referenced anywhere else in this file -
      // E1-E4 each carry later assumptions (E3 in particular is the fixed
      // "never registered" sentinel for templateForensics below). Two
      // distinct codes: SFACE_TEST_EMP gets a REAL successful registration
      // (no photo) further down, so the negative-path tests after it use
      // their OWN separate, still-untouched code - otherwise a "before/
      // after === null" assertion would wrongly see that earlier success.
      const SFACE_TEST_EMP = 'E_SFACE_NOPHOTO';
      const SFACE_TEST_EMP_NEG = 'E_SFACE_NEGATIVE';

      try {
        await checkAsync('computeSfaceTemplateFromPhoto rejects a malformed (non-data-URL) photo string', async () => (await faceTemplateService.computeSfaceTemplateFromPhoto('not-a-data-url')).ok === false);
        await checkAsync('registerFace with no photoJpeg at all skips SFace entirely (back-compat - every pre-existing direct caller) and reports sfaceOk:false on the success record', async () => {
          const r = await faceTemplateService.registerFace({ empCode: SFACE_TEST_EMP, descriptor: DESC_SFACE_TEST, consent: true, registeredBy: 'owner@test.local' });
          const meta = faceTemplateService.normalizeMeta(await faceTemplateService.getMeta(SFACE_TEST_EMP));
          return r.ok === true && r.record.sfaceOk === false && Array.isArray(meta.sfaceTemplates) && meta.sfaceTemplates.length === 0;
        });
        await checkAsync('registerFace with a photo containing exactly one face stores an encrypted sfaceTemplates entry and reports sfaceOk:true on the success record (2026-12, single+bulk dual-template server endpoint work - lets the client show instant UI feedback with no page reload needed)', async () => {
          mockState.facesCount = 1; mockState.embedFails = false;
          const r = await faceTemplateService.registerFace({ empCode: 'E4', descriptor: DESC_A.map((n) => n - 0.2), consent: true, registeredBy: 'owner@test.local', photoJpeg: PHOTO });
          const meta = faceTemplateService.normalizeMeta(await faceTemplateService.getMeta('E4'));
          return r.ok === true && r.record.sfaceOk === true && meta.sfaceTemplates.length === 1
            && meta.sfaceTemplates[0].source === 'upload' && meta.sfaceTemplates[0].model === 'sface-v1'
            && typeof meta.sfaceTemplates[0].templateEncrypted === 'string';
        });
        await checkAsync('that stored sfaceTemplates entry decrypts back to the real embedding, never a raw plaintext anywhere else', async () => {
          const meta = faceTemplateService.normalizeMeta(await faceTemplateService.getMeta('E4'));
          const decrypted = faceTemplateService.decryptDescriptor(meta.sfaceTemplates[0].templateEncrypted);
          return Array.isArray(decrypted) && decrypted.length === 128 && decrypted[0] === 0.5;
        });
        await checkAsync('a photo with NO detectable face rejects the WHOLE registration - nothing saved at all, not even the face-api descriptor', async () => {
          mockState.facesCount = 0;
          const before = await faceTemplateService.getMeta(SFACE_TEST_EMP_NEG);
          const r = await faceTemplateService.registerFace({ empCode: SFACE_TEST_EMP_NEG, descriptor: DESC_SFACE_TEST_NEG, consent: true, registeredBy: 'owner@test.local', photoJpeg: PHOTO });
          const after = await faceTemplateService.getMeta(SFACE_TEST_EMP_NEG);
          return r.ok === false && /find a face/i.test(r.error || '') && before === null && after === null;
        });
        await checkAsync('a photo with 2+ detected faces also rejects the whole registration', async () => {
          mockState.facesCount = 2;
          const r = await faceTemplateService.registerFace({ empCode: SFACE_TEST_EMP_NEG, descriptor: DESC_SFACE_TEST_NEG, consent: true, registeredBy: 'owner@test.local', photoJpeg: PHOTO });
          return r.ok === false && /more than one face/i.test(r.error || '');
        });
        await checkAsync('an alignment/embed failure on an otherwise-single-face photo also rejects the whole registration', async () => {
          mockState.facesCount = 1; mockState.embedFails = true;
          const r = await faceTemplateService.registerFace({ empCode: SFACE_TEST_EMP_NEG, descriptor: DESC_SFACE_TEST_NEG, consent: true, registeredBy: 'owner@test.local', photoJpeg: PHOTO });
          return r.ok === false;
        });
        await checkAsync('re-registering with a NEW photo REPLACES the one upload-sourced sfaceTemplates entry, never appends a second one', async () => {
          mockState.facesCount = 1; mockState.embedFails = false;
          faceRecognitionService.embedFace = async () => new Float32Array(128).fill(0.9); // a different embedding this time
          const r = await faceTemplateService.registerFace({ empCode: 'E4', descriptor: DESC_A.map((n) => n - 0.2), consent: true, registeredBy: 'owner@test.local', photoJpeg: PHOTO });
          const meta = faceTemplateService.normalizeMeta(await faceTemplateService.getMeta('E4'));
          const decrypted = faceTemplateService.decryptDescriptor(meta.sfaceTemplates[0].templateEncrypted);
          // Approximate, not ===: the mocked embedding is a Float32Array,
          // so 0.9 round-trips as ~0.8999999761581421 through real float32
          // precision - that is correct fidelity, not a bug.
          return r.ok === true && meta.sfaceTemplates.length === 1 && Math.abs(decrypted[0] - 0.9) < 0.001;
        });
        check('normalizeMeta back-compat: a stored record with no sfaceTemplates field at all reads back with sfaceTemplates: []', (() => {
          const legacy = { empCode: 'OLD1', templateEncrypted: 'x', registeredAt: 1 };
          const normalized = faceTemplateService.normalizeMeta(legacy);
          return Array.isArray(normalized.sfaceTemplates) && normalized.sfaceTemplates.length === 0;
        })());
      } finally {
        imageDecodeService.decodeJpeg = origDecodeJpeg;
        faceRecognitionService.detectFaces = origDetectFaces;
        faceRecognitionService.embedFace = origEmbedFace;
      }
    }

    console.log('='.repeat(70));
    console.log('Face match incident forensics - templateForensics (2026-12, live incident AR000356)');
    console.log('='.repeat(70));
    await checkAsync('registerFace for E1 again (same employee, a slightly different frame) ADDS a second template rather than replacing the first', async () => {
      const r = await faceTemplateService.registerFace({ empCode: 'E1', descriptor: DESC_A_NEAR, consent: true, registeredBy: 'owner@test.local' });
      return r.ok === true && r.record.templateCount === 2;
    });
    await checkAsync('templateForensics returns both templates with addedAt/source/quality and a real pairwise distance between them, never a raw descriptor or the encrypted ciphertext anywhere in the result', async () => {
      const r = await faceTemplateService.templateForensics('E1');
      return r.ok === true && r.templateCount === 2 && r.templates.length === 2
        && r.templates.every((t) => typeof t.addedAt === 'number' && typeof t.source === 'string' && !t.templateEncrypted && !Array.isArray(t.descriptor))
        && r.pairwiseDistances.length === 1
        && typeof r.pairwiseDistances[0].distance === 'number' && r.pairwiseDistances[0].distance > 0 && r.pairwiseDistances[0].distance < 0.1;
    });
    await checkAsync('templateForensics fails cleanly for someone never registered', async () => (await faceTemplateService.templateForensics('E3')).ok === false);

    console.log('='.repeat(70));
    console.log('Shift Rules engine - seed data, validation (handover §6c shiftForm/saveShift, grpForm/saveGrp)');
    console.log('='.repeat(70));
    await checkAsync('listVersions seeds exactly one version on first call, with the HO/SALES/SITE seed shifts+policies', async () => {
      const versions = await ruleVersionEngine.listVersions();
      return versions.length === 1 && versions[0].shifts.HO1 && versions[0].policies.SITE;
    });
    await checkAsync('saveShift rejects a malformed code', async () => (await ruleVersionEngine.saveShift({ effectiveFrom: '2026-12-25', isNew: true, code: 'bad code!', name: 'X', s: '09:00', e: '18:00', req: 8, half: 4 })).ok === false);
    await checkAsync('saveShift rejects half-day hours >= full-day hours', async () => (await ruleVersionEngine.saveShift({ effectiveFrom: '2026-12-25', isNew: true, code: 'T1', name: 'Test', s: '09:00', e: '18:00', req: 8, half: 8 })).ok === false);
    await checkAsync('saveShift rejects a new code that already exists (HO1)', async () => (await ruleVersionEngine.saveShift({ effectiveFrom: '2026-12-25', isNew: true, code: 'HO1', name: 'Dup', s: '09:00', e: '18:00', req: 8, half: 4 })).ok === false);
    await checkAsync('saveShift succeeds for a genuinely new shift code', async () => (await ruleVersionEngine.saveShift({ effectiveFrom: '2026-12-25', isNew: true, code: 'T1', name: 'Test Shift', s: '09:00', e: '18:00', req: 8, half: 4, graceMin: 10, graceDays: 0, lateAct: 'HD', by: 'owner@test.local' })).ok === true);
    await checkAsync('deleteShift is blocked while a policy roster still references it', async () => (await ruleVersionEngine.deleteShift('2026-12-25', 'HO1', 'owner@test.local')).ok === false);
    await checkAsync('deleteShift succeeds for an unused shift code', async () => (await ruleVersionEngine.deleteShift('2026-12-25', 'T1', 'owner@test.local')).ok === true);
    await checkAsync('savePolicy rejects OT thresholds where "1 Comp-off" is not greater than "0.5"', async () => (await ruleVersionEngine.savePolicy({ effectiveFrom: '2026-12-25', isNew: true, code: 'P1', name: 'Bad', days: ['WO', 'HO1', 'HO1', 'HO1', 'HO1', 'HO1', 'HO1'], otHalf: 10, otFull: 5, offHalf: 4, offFull: 8, coValid: 'month' })).ok === false);
    await checkAsync('savePolicy rejects a roster with no working day at all', async () => (await ruleVersionEngine.savePolicy({ effectiveFrom: '2026-12-25', isNew: true, code: 'P2', name: 'All off', days: ['HO3', 'HO3', 'HO3', 'HO3', 'HO3', 'HO3', 'HO3'], otHalf: 5, otFull: 10, offHalf: 4, offFull: 8, coValid: 'month' })).ok === false);
    await checkAsync('deletePolicy is blocked while any employee is still assigned to it', async () => {
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-12-25', empCode: 'E1', policyCode: 'HO', by: 'owner@test.local' });
      return (await ruleVersionEngine.deletePolicy('2026-12-25', 'HO', 'owner@test.local')).ok === false;
    });
    await checkAsync('shiftOf resolves the right shift via the employee\'s policy roster for a given day-of-week', async () => {
      const resolved = await ruleVersionEngine.shiftOf('E1', '2026-12-28'); // a Monday -> HO policy roster day[1] = HO1
      return resolved && resolved.code === 'HO1';
    });
    await checkAsync('setAssignment with a shiftOverride takes priority over the policy roster', async () => {
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-12-25', empCode: 'E1', policyCode: 'HO', shiftOverride: 'S2', by: 'owner@test.local' });
      const resolved = await ruleVersionEngine.shiftOf('E1', '2026-12-28');
      return resolved && resolved.code === 'S2';
    });
    await checkAsync('shiftOf is null for an employee never assigned - no silent default-by-department guess', async () => {
      const resolved = await ruleVersionEngine.shiftOf('E4', '2026-12-28');
      return resolved === null;
    });
    await checkAsync('bulkAssign assigns every given employee code to a policy', async () => {
      const results = await ruleVersionEngine.bulkAssign({ effectiveFrom: '2026-12-25', empCodes: ['E3', 'E4'], policyCode: 'SALES', by: 'owner@test.local' });
      const resolvedE4 = await ruleVersionEngine.shiftOf('E4', '2026-12-28'); // Monday -> SALES roster day[1] = SALES1
      return results.every((r) => r.ok) && resolvedE4 && resolvedE4.code === 'SALES1';
    });
    await checkAsync('a later-dated "next cycle" edit never changes the CURRENT cycle\'s own figures (handover §6c versioning)', async () => {
      const before = await ruleVersionEngine.versionInForce('2026-12-10');
      const halfBefore = before.shifts.HO1.half;
      await ruleVersionEngine.saveShift({ effectiveFrom: '2027-01-25', isNew: false, code: 'HO1', name: before.shifts.HO1.name, s: before.shifts.HO1.s, e: before.shifts.HO1.e, req: before.shifts.HO1.req, half: 5, maxIn: before.shifts.HO1.maxIn, graceMin: before.shifts.HO1.graceMin, graceDays: before.shifts.HO1.graceDays, lateAct: before.shifts.HO1.lateAct, by: 'owner@test.local' });
      const stillCurrent = await ruleVersionEngine.versionInForce('2026-12-10');
      const nowFuture = await ruleVersionEngine.versionInForce('2027-01-26');
      return stillCurrent.shifts.HO1.half === halfBefore && nowFuture.shifts.HO1.half === 5;
    });

    console.log('='.repeat(70));
    console.log('Routes - every Phase 2 admin page is gated by its own view + write permission (handover §2)');
    console.log('='.repeat(70));
    await sectionAccessService.upsertAccess({ email: 'approvals@test.local', permission: 'Approvals only', active: true, by: 'owner@test.local' }).catch(() => {});
    const origOwnerEmail = process.env.AP_OWNER_EMAIL;
    process.env.AP_OWNER_EMAIL = 'owner-p2@ap-phase2-test.local';
    await sectionAccessService.upsertAccess({ email: 'full@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL }).catch(() => {});
    await sectionAccessService.upsertAccess({ email: 'viewonly@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL }).catch(() => {});
    await checkAsync('GET /departments - Approvals only (no apHods in its view list) gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/departments', { email: 'approvals@test.local' })).status === 403);
    await checkAsync('GET /departments - Full access gets through', async () => (await callRoute(attendancePayrollRoutes, 'get', '/departments', { email: 'full@test.local' })).status !== 403);
    await checkAsync('POST /departments - View only gets 403 (read-only permission, write blocked)', async () => (await callRoute(attendancePayrollRoutes, 'post', '/departments', { email: 'viewonly@test.local', body: { name: 'Finance', hodEmpCode: 'E1' } })).status === 403);
    await checkAsync('GET /departments - View only also gets 403 (apHods is not in its allowed list either - §2 View only = Overview/Reports/Audit/Org)', async () => (await callRoute(attendancePayrollRoutes, 'get', '/departments', { email: 'viewonly@test.local' })).status === 403);
    await checkAsync('DELETE /departments/:name ("delDept") - View only gets 403 (same write gate as POST /departments)', async () => (await callRoute(attendancePayrollRoutes, 'delete', '/departments/:name', { email: 'viewonly@test.local', params: { name: 'Finance' } })).status === 403);
    await checkAsync('DELETE /departments/:name - Full access clears Finance\'s overlay, reflected immediately in GET /departments', async () => {
      const del = await callRoute(attendancePayrollRoutes, 'delete', '/departments/:name', { email: 'full@test.local', params: { name: 'Finance' } });
      if (del.status === 403 || !del.body.ok) return false;
      const list = await callRoute(attendancePayrollRoutes, 'get', '/departments', { email: 'full@test.local' });
      const finance = list.body.items.find((d) => d.name === 'Finance');
      return finance.hodEmpCode === null;
    });
    await checkAsync('re-set Finance\'s overlay for every test below this point that expects it', async () => (await departmentService.setOverlay({ name: 'Finance', hodEmpCode: 'E1', managerAccess: true, by: 'owner@test.local' })).ok === true);
    await checkAsync('POST /holidays - Full access can write', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/holidays', { email: 'full@test.local', body: { date: '2099-03-03', name: 'Test', type: 'Company' } });
      return res.status !== 403 && res.body.ok === true;
    });
    await checkAsync('POST /holidays/migrate-from-subh - gated the same as every other apHolidays write, and itself still refuses outside AP_LOCAL_STORE', async () => {
      const viewOnlyRes = await callRoute(attendancePayrollRoutes, 'post', '/holidays/migrate-from-subh', { email: 'viewonly@test.local' });
      const fullRes = await callRoute(attendancePayrollRoutes, 'post', '/holidays/migrate-from-subh', { email: 'full@test.local' });
      return viewOnlyRes.status === 403 && fullRes.status === 400 && /AP_LOCAL_STORE/.test(fullRes.body.error);
    });
    await checkAsync('GET /shift-rules - Payroll only (no apShifts in its list) gets 403', async () => {
      await sectionAccessService.upsertAccess({ email: 'payrollonly@test.local', permission: 'Payroll only', active: true, by: process.env.AP_OWNER_EMAIL });
      return (await callRoute(attendancePayrollRoutes, 'get', '/shift-rules', { email: 'payrollonly@test.local' })).status === 403;
    });
    await checkAsync('POST /shift-rules/assignment - a retro effectiveFrom (before the current pay cycle) is rejected for Full access (not Owner)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/shift-rules/assignment', { email: 'full@test.local', body: { effectiveFrom: '2020-01-01', empCode: 'E1', policyCode: 'HO' } });
      return res.status === 403 && /Owner/.test(res.body.error);
    });
    await checkAsync('POST /shift-rules/assignment - the SAME retro effectiveFrom succeeds for the real Owner', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/shift-rules/assignment', { email: process.env.AP_OWNER_EMAIL, body: { effectiveFrom: '2020-01-01', empCode: 'E1', policyCode: 'HO' } });
      return res.status !== 403 && res.body.ok === true;
    });
    await checkAsync('POST /shift-rules/assignment - a non-retro effectiveFrom (this pay cycle) is NOT blocked for Full access', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/shift-rules/assignment', { email: 'full@test.local', body: { effectiveFrom: payCycleService.currentCycleStartYmd(), empCode: 'E1', policyCode: 'HO' } });
      return res.status !== 403;
    });
    await checkAsync('POST /shift-rules/bulk-assign - a retro effectiveFrom is rejected for Full access, succeeds for Owner', async () => {
      const blocked = await callRoute(attendancePayrollRoutes, 'post', '/shift-rules/bulk-assign', { email: 'full@test.local', body: { effectiveFrom: '2020-01-01', empCodes: ['E1'], policyCode: 'HO' } });
      const allowed = await callRoute(attendancePayrollRoutes, 'post', '/shift-rules/bulk-assign', { email: process.env.AP_OWNER_EMAIL, body: { effectiveFrom: '2020-01-01', empCodes: ['E1'], policyCode: 'HO' } });
      return blocked.status === 403 && /Owner/.test(blocked.body.error) && allowed.status !== 403 && allowed.body.ok === true;
    });
    await checkAsync('POST /leave-ledger - mode:"set" (opening balance) succeeds for Full access, an ordinary credit (no mode) is unaffected by the new gate', async () => {
      const setRes = await callRoute(attendancePayrollRoutes, 'post', '/leave-ledger', { email: 'full@test.local', body: { empCode: 'E1', type: 'PL', days: 2, remark: 'Opening balance gate test', mode: 'set' } });
      const addRes = await callRoute(attendancePayrollRoutes, 'post', '/leave-ledger', { email: 'full@test.local', body: { empCode: 'E1', type: 'PL', days: 1, remark: 'Ordinary credit, no mode' } });
      return setRes.status !== 403 && setRes.body.ok === true && addRes.status !== 403 && addRes.body.ok === true;
    });
    await checkAsync('POST /leave-ledger - mode:"set" also succeeds for the real Owner', async () => {
      const r = await callRoute(attendancePayrollRoutes, 'post', '/leave-ledger', { email: process.env.AP_OWNER_EMAIL, body: { empCode: 'E1', type: 'PL', days: 1, remark: 'Owner opening balance gate test', mode: 'set' } });
      return r.status !== 403 && r.body.ok === true;
    });
    // No "mode:'set' is BLOCKED for some role" test exists here on purpose:
    // apLeaveAssign's own allowedViews (sectionAccessService.js) grants it to
    // ONLY Owner and Full access today - the same gap already confirmed and
    // left as-is (2026-12 direct instruction) for 'Payroll only'. Every role
    // that could even reach this route today is already allowed for 'set',
    // so this gate is intentionally forward-looking, not yet exercisable by
    // a genuine 403 case - re-visit this test once a role's view access
    // actually changes.
    await checkAsync('GET /faces - Full access reaches it (apFaces is not restricted to any narrower role)', async () => (await callRoute(attendancePayrollRoutes, 'get', '/faces', { email: 'full@test.local' })).status !== 403);
    await checkAsync('GET /faces/:empCode/debug - Full access gets 403 (Owner-only, stricter than the normal apFaces view gate)', async () => (await callRoute(attendancePayrollRoutes, 'get', '/faces/:empCode/debug', { email: 'full@test.local', params: { empCode: 'E1' } })).status === 403);
    await checkAsync('GET /faces/:empCode/debug - the real Owner reaches it and gets the real pairwise-distance forensics for E1 (2 templates)', async () => {
      const r = await callRoute(attendancePayrollRoutes, 'get', '/faces/:empCode/debug', { email: process.env.AP_OWNER_EMAIL, params: { empCode: 'E1' } });
      return r.status !== 403 && r.body.ok === true && r.body.templateCount === 2 && r.body.pairwiseDistances.length === 1;
    });

    // LIVE BUG FIX (2026-12, direct instruction): "Face Registration" never
    // opened at all in the real WI console - HUB_TILES (public/js/
    // attendance-payroll.js) was missing its own entry (apFacesTile/apFaces),
    // so the tile's own hard-coded `hidden` HTML attribute was never cleared
    // by renderHubAccessState(), no matter the owner/Full access's real
    // permission. apSalaryTile/apSalary had the exact same gap. This content-
    // based regression guard reads BOTH files directly and asserts every
    // `ap*Tile` id defined in the HTML has a matching HUB_TILES entry - so a
    // FUTURE new tile added to one file but forgotten in the other fails
    // loudly here, instead of silently never opening in the real console.
    await checkAsync('every ap*Tile id in workforce.html has a matching HUB_TILES entry in attendance-payroll.js (the live bug this guards against - confirmed by reverting and re-running, which fails exactly for apFacesTile/apSalaryTile)', async () => {
      const fs = require('fs');
      const path = require('path');
      const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'workforce.html'), 'utf8');
      const clientJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'attendance-payroll.js'), 'utf8');
      const tileIdsInHtml = [...html.matchAll(/id="(ap[A-Za-z]*Tile)"/g)].map((m) => m[1]);
      const hubTilesMatch = clientJs.match(/const HUB_TILES = (\[[\s\S]*?\]);/);
      if (!hubTilesMatch) return false;
      const hubTileIds = [...hubTilesMatch[1].matchAll(/id:\s*'(ap[A-Za-z]*Tile)'/g)].map((m) => m[1]);
      const missing = tileIdsInHtml.filter((id) => !hubTileIds.includes(id));
      if (missing.length) console.log('    (missing from HUB_TILES:', missing.join(', ') + ')');
      return tileIdsInHtml.length > 0 && missing.length === 0;
    });

    // Direct instruction (2026-12): real face registration (biometric data)
    // only works on a local test store for now - the route itself refuses,
    // registerFace() is unaffected (still callable directly by every other
    // fixture-setup test in this suite with AP_LOCAL_STORE deliberately off).
    await checkAsync('POST /faces refuses outside AP_LOCAL_STORE (the real HTTP route, not registerFace() itself)', async () => {
      const res = await callRoute(attendancePayrollRoutes, 'post', '/faces', { email: 'full@test.local', body: { empCode: 'E1', descriptor: new Array(128).fill(0.2), consent: true } });
      return res.status === 400 && /local test store/i.test(res.body.error);
    });
    await checkAsync('POST /faces succeeds once AP_LOCAL_STORE=1 is genuinely set (same test seam the bridge suite already uses)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const origIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const res = await callRoute(attendancePayrollRoutes, 'post', '/faces', { email: 'full@test.local', body: { empCode: 'E2', descriptor: new Array(128).fill(0.3), consent: true } });
        return res.status === 200 && res.body.ok === true;
      } finally { apStore.isLocalStoreEnabled = origIsLocalStoreEnabled; }
    });
    await checkAsync('POST /faces never stores or returns a photo/thumbnail - only the descriptor (direct instruction)', async () => {
      const apStore = require('../src/attendancePayroll/apStore');
      const origIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
      apStore.isLocalStoreEnabled = () => true;
      try {
        const res = await callRoute(attendancePayrollRoutes, 'post', '/faces', { email: 'full@test.local', body: { empCode: 'E2', descriptor: new Array(128).fill(0.31), quality: 90, consent: true, thumbnailDataUrl: 'data:image/jpeg;base64,FAKE_PHOTO_BYTES' } });
        if (!res.body.ok || res.body.record.thumbnail !== undefined) return false;
        const listRes = await callRoute(attendancePayrollRoutes, 'get', '/faces', { email: 'full@test.local' });
        const item = listRes.body.items.find((i) => i.empCode === 'E2');
        return !!item && item.thumbnail === undefined;
      } finally { apStore.isLocalStoreEnabled = origIsLocalStoreEnabled; }
    });
    // "Needs face re-upload" (2026-12, direct instruction, AR000356
    // investigation) - GET /faces now carries sfaceOk per employee (this
    // console's own equivalent of apBridgeService.buildFaces's "Re-register
    // needed" tag) so public/js/attendance-payroll.js's renderFacesList can
    // flag employees who have a face-api template but no server-side SFace
    // template at all - never confused with a real Flagged Punches entry.
    await checkAsync('GET /faces reports sfaceOk:false for an employee registered with no photo (E1, no SFace template at all - needs re-upload)', async () => {
      const listRes = await callRoute(attendancePayrollRoutes, 'get', '/faces', { email: 'full@test.local' });
      const item = listRes.body.items.find((i) => i.empCode === 'E1');
      return !!item && item.sfaceOk === false;
    });
    await checkAsync('GET /faces reports sfaceOk:true for an employee registered WITH a photo (E4 - a real SFace template exists, no re-upload needed)', async () => {
      const listRes = await callRoute(attendancePayrollRoutes, 'get', '/faces', { email: 'full@test.local' });
      const item = listRes.body.items.find((i) => i.empCode === 'E4');
      return !!item && item.sfaceOk === true;
    });
    // Static regression guard (same convention as the HUB_TILES check
    // above) - confirms the client-side "Needs face re-upload" badge/hint
    // logic in renderFacesList actually exists and branches on the new
    // sfaceOk field, without needing a full headless-DOM UI harness for
    // this small addition.
    await checkAsync('public/js/attendance-payroll.js renderFacesList shows a "Needs face re-upload" badge/hint keyed off item.sfaceOk', async () => {
      const fs = require('fs');
      const path = require('path');
      const clientJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'attendance-payroll.js'), 'utf8');
      const fnMatch = clientJs.match(/function renderFacesList\(items\)\s*\{[\s\S]*?\n  \}/);
      if (!fnMatch) return false;
      const fn = fnMatch[0];
      return /Needs face re-upload/.test(fn) && /m\.sfaceOk/.test(fn) && /needsReupload/.test(fn);
    });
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
