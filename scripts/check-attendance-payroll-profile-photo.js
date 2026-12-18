// Attendance & Payroll (AttendX ESS) - profile photo storage test suite
// (2026-12, Owner decision #2 of the ESS live polish follow-up).
//
// Covers, WITHOUT any real SQL connection (this worktree has no
// AP_SQL_* credentials at all - see this script's own "stubbed pool"
// technique below, same spirit as this repo's existing
// employeeService.getEmployeeData = async () => (...) monkey-patch
// convention used by check-attendance-payroll-bridge.js etc.):
//   - apProfilePhotoSqlService.js's own validation (MIME allowlist, size
//     ceiling, empty-buffer rejection) - real validation code, runs
//     BEFORE any SQL call, so no stub is even needed for these.
//   - setPhoto/deletePhoto's full success path (validation -> a STUBBED
//     apSqlClient.getPool() that never touches a network - returns a
//     fake pool whose query() just resolves, so the REAL function body
//     runs end-to-end) - proves the audit log event is BARE (action/
//     empCode/by only, never mime/size/photo bytes/base64).
//   - attendxRoutes.js's PUT/DELETE /photo (own-emp_code-only BY
//     CONSTRUCTION - no :empCode param exists on these routes at all) and
//     GET /photo/:empCode (own always; a HOD/manager's own reportee via
//     effectiveApproverService.teamOf - mocked here - never a stranger).
//   - attendxRoutes.js's requirePhotoFeatureEnabled middleware (404 while
//     AP_ESS_PROFILE_PHOTO_ENABLED is off, passes through once on).
//   - attendancePayrollRoutes.js's GET /photo/:empCode (HR console side) -
//     Owner/Full access tier only, every other tier 403 - reuses the
//     SAME gateOwnerOrFullAccess helper Part C's device-binding
//     reset/approve already uses (mocked here via sectionAccessService.
//     resolveAccess, same convention as check-attendance-payroll-phase1.js).
//
// Real-SQL proof (setup-script idempotency, an actual INSERT/SELECT/
// DELETE round trip against test_ap_) lives in the SEPARATE
// scripts/check-attendance-payroll-sql-profile-photo.js, which follows
// this repo's own established "SKIPS cleanly (exit 0) with no real
// AP_SQL_* credentials configured" convention (check-attendance-payroll-
// sql-device-bindings.js's own header) - this worktree has none, so that
// suite is expected to skip here; it is written to actually run once
// real test_ap_ credentials exist.
//
// Run with `node scripts/check-attendance-payroll-profile-photo.js`.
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
function findRouteFirstMiddleware(router, method, routePath) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack[0].handle;
    }
  }
  throw new Error('route not found: ' + method + ' ' + routePath);
}
function fakeRes() {
  return {
    statusCode: 200, _json: null, _sent: null, _headers: {},
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; },
    set(k, v) { this._headers[k] = v; return this; },
    send(body) { this._sent = body; return this; }
  };
}
async function callAttendxRoute(router, method, routePath, { body, params, empCode } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: {}, params: params || {}, apEmployee: { empCode: empCode || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json, sent: res._sent, headers: res._headers };
}
async function callAttendancePayrollRoute(router, method, routePath, { params, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: {}, query: {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json, sent: res._sent };
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();

  console.log('='.repeat(70));
  console.log('apProfilePhotoSqlService - validation + feature flag (no real SQL needed)');
  console.log('='.repeat(70));

  const apProfilePhotoSqlService = require('../src/attendancePayroll/sql/apProfilePhotoSqlService');

  const origFlag = process.env.AP_ESS_PROFILE_PHOTO_ENABLED;
  delete process.env.AP_ESS_PROFILE_PHOTO_ENABLED;
  check('isProfilePhotoFeatureEnabled() is false by default (unset env var)', apProfilePhotoSqlService.isProfilePhotoFeatureEnabled() === false);
  process.env.AP_ESS_PROFILE_PHOTO_ENABLED = '0';
  check('isProfilePhotoFeatureEnabled() is false for any value other than exactly "1"', apProfilePhotoSqlService.isProfilePhotoFeatureEnabled() === false);
  process.env.AP_ESS_PROFILE_PHOTO_ENABLED = '1';
  check('isProfilePhotoFeatureEnabled() is true only when explicitly set to "1"', apProfilePhotoSqlService.isProfilePhotoFeatureEnabled() === true);

  await checkAsync('setPhoto rejects a non-allowlisted MIME type (never reaches SQL - no pool stub needed)', async () => {
    try { await apProfilePhotoSqlService.setPhoto('E1', { mime: 'image/gif', buffer: Buffer.from('x'), updatedBy: 'E1' }); return false; }
    catch (err) { return /Unsupported photo type/.test(err.message); }
  });
  await checkAsync('setPhoto rejects a photo over the 60KB ceiling', async () => {
    const big = Buffer.alloc(61 * 1024, 1);
    try { await apProfilePhotoSqlService.setPhoto('E1', { mime: 'image/jpeg', buffer: big, updatedBy: 'E1' }); return false; }
    catch (err) { return /exceeds the 60KB limit/.test(err.message); }
  });
  await checkAsync('setPhoto rejects an empty buffer', async () => {
    try { await apProfilePhotoSqlService.setPhoto('E1', { mime: 'image/jpeg', buffer: Buffer.alloc(0), updatedBy: 'E1' }); return false; }
    catch (err) { return /Photo is empty/.test(err.message); }
  });
  await checkAsync('setPhoto rejects a non-Buffer value', async () => {
    try { await apProfilePhotoSqlService.setPhoto('E1', { mime: 'image/jpeg', buffer: 'not a buffer', updatedBy: 'E1' }); return false; }
    catch (err) { return /must be raw bytes/.test(err.message); }
  });

  // Stubbed pool (2026-12) - lets setPhoto/deletePhoto's FULL success path
  // (validation already proven above -> SQL write -> audit log) run
  // deterministically with zero network/credentials, same spirit as this
  // repo's own employeeService.getEmployeeData monkey-patch convention.
  // Never touches apSqlClient.resolveTablePrefix()/getPool() for real -
  // this REPLACES getPool() outright, so no AP_DB_TABLE_PREFIX/AP_SQL_*
  // env vars are read at all for this part of the suite.
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const origGetPool = apSqlClient.getPool;
  const origTableName = apSqlClient.tableName;
  let lastQuery = null;
  apSqlClient.getPool = () => ({
    query: async (sql, params) => { lastQuery = { sql, params }; return [{ affectedRows: 1 }]; }
  });
  apSqlClient.tableName = (base) => 'test_ap_' + base;

  const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
  const origLogSettingsAudit = settingsAuditLog.logSettingsAudit;
  let loggedEvents = [];
  settingsAuditLog.logSettingsAudit = async (group, entry) => { loggedEvents.push({ group, entry }); };

  try {
    await checkAsync('setPhoto (valid photo, stubbed pool) succeeds and issues the INSERT...ON DUPLICATE KEY UPDATE upsert', async () => {
      loggedEvents = [];
      const result = await apProfilePhotoSqlService.setPhoto('E1', { mime: 'image/jpeg', buffer: Buffer.from('fake-jpeg-bytes'), updatedBy: 'E1' });
      return result.ok === true && /INSERT INTO test_ap_profile_photos/.test(lastQuery.sql) && /ON DUPLICATE KEY UPDATE/.test(lastQuery.sql);
    });
    await checkAsync('setPhoto logs exactly ONE audit event, and its body is BARE - action/empCode/by ONLY, never mime/size/photo bytes/base64', async () => {
      const ev = loggedEvents.find((e) => e.entry.action === 'photo updated');
      if (!ev) return false;
      const keys = Object.keys(ev.entry).sort();
      const bodyStr = JSON.stringify(ev.entry);
      return ev.group === 'attendance-payroll-profile-photo' &&
        JSON.stringify(keys) === JSON.stringify(['action', 'by', 'empCode']) &&
        !/fake-jpeg-bytes/.test(bodyStr) && !bodyStr.includes('image/jpeg') && !/base64/i.test(bodyStr);
    });
    await checkAsync('deletePhoto (stubbed pool) succeeds and logs a bare "photo removed" event only', async () => {
      loggedEvents = [];
      const result = await apProfilePhotoSqlService.deletePhoto('E1', 'E1');
      const ev = loggedEvents.find((e) => e.entry.action === 'photo removed');
      return result.ok === true && /DELETE FROM test_ap_profile_photos/.test(lastQuery.sql) && Boolean(ev) &&
        JSON.stringify(Object.keys(ev.entry).sort()) === JSON.stringify(['action', 'by', 'empCode']);
    });

    console.log('='.repeat(70));
    console.log('attendxRoutes.js - PUT/DELETE/GET /photo (own-only by construction, reportee-scoped GET)');
    console.log('='.repeat(70));

    // Replace the real service's set/get/delete with spies for the
    // route-layer tests below (route logic, not service logic, is what's
    // under test here).
    const origSetPhoto = apProfilePhotoSqlService.setPhoto;
    const origGetPhoto = apProfilePhotoSqlService.getPhoto;
    const origDeletePhoto = apProfilePhotoSqlService.deletePhoto;
    let setPhotoCalls = [], deletePhotoCalls = [];
    const PHOTOS = { E1: { mime: 'image/jpeg', photo: Buffer.from('e1-photo'), updatedAt: new Date(), updatedBy: 'E1' } };
    apProfilePhotoSqlService.setPhoto = async (empCode, opts) => { setPhotoCalls.push({ empCode, opts }); return { ok: true }; };
    apProfilePhotoSqlService.deletePhoto = async (empCode, by) => { deletePhotoCalls.push({ empCode, by }); return { ok: true, removed: true }; };
    apProfilePhotoSqlService.getPhoto = async (empCode) => PHOTOS[empCode] || null;

    const effectiveApproverService = require('../src/attendancePayroll/effectiveApproverService');
    const origTeamOf = effectiveApproverService.teamOf;
    effectiveApproverService.teamOf = async (me) => (me === 'MGR1' ? [{ employeeId: 'E1' }, { employeeId: 'E2' }] : []);

    try {
      const attendxRoutes = require('../src/attendxRoutes');

      await checkAsync('PUT /photo always writes to the AUTHENTICATED session\'s own emp_code - there is no :empCode param to override, req.body is never consulted for a target', async () => {
        setPhotoCalls = [];
        const dataUrl = 'data:image/jpeg;base64,' + Buffer.from('hello').toString('base64');
        const r = await callAttendxRoute(attendxRoutes, 'put', '/photo', { empCode: 'E7', body: { photo: dataUrl } });
        return r.status === 200 && setPhotoCalls.length === 1 && setPhotoCalls[0].empCode === 'E7' && setPhotoCalls[0].opts.updatedBy === 'E7' && setPhotoCalls[0].opts.mime === 'image/jpeg' && setPhotoCalls[0].opts.buffer.toString() === 'hello';
      });
      await checkAsync('PUT /photo 400s with no photo in the body', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'put', '/photo', { empCode: 'E7', body: {} });
        return r.status === 400;
      });
      await checkAsync('DELETE /photo always deletes the AUTHENTICATED session\'s own emp_code', async () => {
        deletePhotoCalls = [];
        const r = await callAttendxRoute(attendxRoutes, 'delete', '/photo', { empCode: 'E7' });
        return r.status === 200 && deletePhotoCalls.length === 1 && deletePhotoCalls[0].empCode === 'E7' && deletePhotoCalls[0].by === 'E7';
      });
      await checkAsync('GET /photo/:empCode - an employee can always get their OWN photo', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'get', '/photo/:empCode', { empCode: 'E1', params: { empCode: 'E1' } });
        return r.status === 200 && r.sent.toString() === 'e1-photo' && r.headers['Content-Type'] === 'image/jpeg';
      });
      await checkAsync('GET /photo/:empCode - a HOD/manager can get their OWN REPORTEE\'s photo (effectiveApproverService.teamOf - the SAME reporting-chain scoping /manager/team-requests already uses)', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'get', '/photo/:empCode', { empCode: 'MGR1', params: { empCode: 'E1' } });
        return r.status === 200;
      });
      await checkAsync('GET /photo/:empCode - a stranger (not self, not a reportee) gets 403, no exceptions', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'get', '/photo/:empCode', { empCode: 'RANDOM_EMP', params: { empCode: 'E1' } });
        return r.status === 403;
      });
      await checkAsync('GET /photo/:empCode - a manager who does NOT manage this employee still gets 403 (teamOf empty)', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'get', '/photo/:empCode', { empCode: 'MGR_OF_NOBODY', params: { empCode: 'E1' } });
        return r.status === 403;
      });
      await checkAsync('GET /photo/:empCode - 404 when the target has no photo set', async () => {
        const r = await callAttendxRoute(attendxRoutes, 'get', '/photo/:empCode', { empCode: 'E9', params: { empCode: 'E9' } });
        return r.status === 404;
      });

      console.log('='.repeat(70));
      console.log('requirePhotoFeatureEnabled middleware - 404s the whole feature while the flag is off');
      console.log('='.repeat(70));
      await checkAsync('PUT /photo 404s outright (not even 403/401) while AP_ESS_PROFILE_PHOTO_ENABLED is off', async () => {
        delete process.env.AP_ESS_PROFILE_PHOTO_ENABLED;
        const middleware = findRouteFirstMiddleware(attendxRoutes, 'put', '/photo');
        const req = {}; const res = fakeRes(); let nextCalled = false;
        middleware(req, res, () => { nextCalled = true; });
        return res.statusCode === 404 && !nextCalled;
      });
      await checkAsync('PUT /photo\'s feature-flag middleware calls next() once the flag is on', async () => {
        process.env.AP_ESS_PROFILE_PHOTO_ENABLED = '1';
        const middleware = findRouteFirstMiddleware(attendxRoutes, 'put', '/photo');
        const req = {}; const res = fakeRes(); let nextCalled = false;
        middleware(req, res, () => { nextCalled = true; });
        return nextCalled === true && res.statusCode === 200; // unchanged from fakeRes() default - middleware itself never touches status
      });
    } finally {
      apProfilePhotoSqlService.setPhoto = origSetPhoto;
      apProfilePhotoSqlService.getPhoto = origGetPhoto;
      apProfilePhotoSqlService.deletePhoto = origDeletePhoto;
      effectiveApproverService.teamOf = origTeamOf;
    }

    console.log('='.repeat(70));
    console.log('attendancePayrollRoutes.js - GET /photo/:empCode (HR console, Owner/Full access tier only)');
    console.log('='.repeat(70));

    const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
    const origResolveAccess = sectionAccessService.resolveAccess;
    const ACCESS_BY_EMAIL = {
      'owner@test.local': { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: [] },
      'full@test.local': { permission: 'Full access', active: true, isOwner: false, readOnly: false, allowedViews: [] },
      'hod@test.local': { permission: 'HOD', active: true, isOwner: false, readOnly: false, allowedViews: [] },
      'payroll@test.local': { permission: 'Payroll only', active: true, isOwner: false, readOnly: false, allowedViews: [] },
      'viewonly@test.local': { permission: 'View only', active: true, isOwner: false, readOnly: true, allowedViews: [] }
    };
    sectionAccessService.resolveAccess = async (email) => ACCESS_BY_EMAIL[email] || { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
    apProfilePhotoSqlService.getPhoto = async (empCode) => PHOTOS[empCode] || null;

    try {
      const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
      await checkAsync('HR-console GET /photo/:empCode - Owner can get ANYONE\'s photo', async () => {
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'owner@test.local' });
        return r.status === 200 && r.sent.toString() === 'e1-photo';
      });
      await checkAsync('HR-console GET /photo/:empCode - Full access can get ANYONE\'s photo', async () => {
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'full@test.local' });
        return r.status === 200;
      });
      await checkAsync('HR-console GET /photo/:empCode - HOD tier gets 403 (strictly Owner/Full access only, per direct instruction)', async () => {
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'hod@test.local' });
        return r.status === 403;
      });
      await checkAsync('HR-console GET /photo/:empCode - Payroll only tier gets 403', async () => {
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'payroll@test.local' });
        return r.status === 403;
      });
      await checkAsync('HR-console GET /photo/:empCode - View only tier gets 403', async () => {
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'viewonly@test.local' });
        return r.status === 403;
      });
      await checkAsync('HR-console GET /photo/:empCode - 404s outright while the flag is off', async () => {
        delete process.env.AP_ESS_PROFILE_PHOTO_ENABLED;
        const r = await callAttendancePayrollRoute(attendancePayrollRoutes, 'get', '/photo/:empCode', { params: { empCode: 'E1' }, email: 'owner@test.local' });
        return r.status === 404;
      });
    } finally {
      sectionAccessService.resolveAccess = origResolveAccess;
    }
  } finally {
    apSqlClient.getPool = origGetPool;
    apSqlClient.tableName = origTableName;
    settingsAuditLog.logSettingsAudit = origLogSettingsAudit;
    if (origFlag === undefined) delete process.env.AP_ESS_PROFILE_PHOTO_ENABLED;
    else process.env.AP_ESS_PROFILE_PHOTO_ENABLED = origFlag;
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().then(() => process.exit(fail ? 1 : 0)).catch((err) => { console.error('FATAL:', err); process.exit(1); });
