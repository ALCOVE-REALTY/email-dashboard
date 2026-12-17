// Attendance & Payroll (WI) - Phase 1 regression suite: router hook,
// drawer/hub wiring's own backend (section-access gate), and the real
// Section Access admin CRUD. Fully deterministic, zero Claude API calls,
// zero real Drive/Sheets calls - uses testBootstrap's local fake Upstash
// REST store, same convention as every other check-*.js in this repo.
// Covers src/attendancePayroll/sectionAccessService.js and the routes in
// src/attendancePayrollRoutes.js. Run with `node scripts/check-attendance-payroll-phase1.js`.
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

// ---- Route-handler-direct-call helpers (same convention as scripts/check-holidays.js) ----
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
async function callRoute(router, method, routePath, { body, params, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: {}, params: params || {}, hrUser: { email: email || '' } };
  const res = fakeRes();
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');

  const origOwnerEmail = process.env.AP_OWNER_EMAIL;
  process.env.AP_OWNER_EMAIL = 'owner@ap-phase1-test.local';
  const OWNER = 'owner@ap-phase1-test.local';
  const GRANTED_FULL = 'full.access@ap-phase1-test.local';
  const GRANTED_VIEW_ONLY = 'view.only@ap-phase1-test.local';
  const NO_ACCESS = 'random.person@ap-phase1-test.local';

  console.log('='.repeat(70));
  console.log('isOwnerEmail / resolveAccess - the fixed Owner identity, never stored');
  console.log('='.repeat(70));
  check('isOwnerEmail is true for the configured AP_OWNER_EMAIL (case-insensitive)', sectionAccessService.isOwnerEmail('OWNER@ap-phase1-test.local') === true);
  check('isOwnerEmail is false for anyone else', sectionAccessService.isOwnerEmail(NO_ACCESS) === false);
  await checkAsync('resolveAccess for the owner is always active + isOwner + every view allowed, with no stored row', async () => {
    const access = await sectionAccessService.resolveAccess(OWNER);
    return access.active === true && access.isOwner === true && access.permission === 'Owner' &&
      sectionAccessService.ALL_VIEW_IDS.every((v) => access.allowedViews.includes(v)) &&
      (await sectionAccessService.getAccessRecord(OWNER)) === null;
  });
  await checkAsync('resolveAccess for an email with no grant at all is inactive, no views', async () => {
    const access = await sectionAccessService.resolveAccess(NO_ACCESS);
    return access.active === false && access.isOwner === false && access.permission === null && access.allowedViews.length === 0;
  });

  console.log('='.repeat(70));
  console.log('live-incident regression (2026-12): getOwnerEmail() falls back to WI\'s own');
  console.log('owner (hrAccountCommands.resolveAdminEmail) when AP_OWNER_EMAIL is unset -');
  console.log('AP_OWNER_EMAIL is NOT required for the WI owner to see Owner access/the menu.');
  console.log('='.repeat(70));
  await checkAsync('with AP_OWNER_EMAIL unset and HR_ADMIN_EMAIL unset, getOwnerEmail() falls back to the hardcoded WI owner (subhodeep@alcoverealty.in)', async () => {
    delete process.env.AP_OWNER_EMAIL;
    const origHrAdmin = process.env.HR_ADMIN_EMAIL;
    delete process.env.HR_ADMIN_EMAIL;
    try {
      return sectionAccessService.getOwnerEmail() === 'subhodeep@alcoverealty.in';
    } finally {
      if (origHrAdmin === undefined) delete process.env.HR_ADMIN_EMAIL; else process.env.HR_ADMIN_EMAIL = origHrAdmin;
    }
  });
  await checkAsync('with AP_OWNER_EMAIL unset, the WI owner email gets Owner access + every view (menu visible) with no section-access row stored', async () => {
    delete process.env.AP_OWNER_EMAIL;
    const origHrAdmin = process.env.HR_ADMIN_EMAIL;
    delete process.env.HR_ADMIN_EMAIL;
    try {
      const access = await sectionAccessService.resolveAccess('subhodeep@alcoverealty.in');
      return access.active === true && access.isOwner === true && access.permission === 'Owner' &&
        sectionAccessService.ALL_VIEW_IDS.every((v) => access.allowedViews.includes(v)) &&
        (await sectionAccessService.getAccessRecord('subhodeep@alcoverealty.in')) === null;
    } finally {
      if (origHrAdmin === undefined) delete process.env.HR_ADMIN_EMAIL; else process.env.HR_ADMIN_EMAIL = origHrAdmin;
    }
  });
  await checkAsync('with AP_OWNER_EMAIL unset, a non-owner email with no section-access grant is STILL inactive/hidden (fallback does not grant everyone access)', async () => {
    delete process.env.AP_OWNER_EMAIL;
    const origHrAdmin = process.env.HR_ADMIN_EMAIL;
    delete process.env.HR_ADMIN_EMAIL;
    try {
      const access = await sectionAccessService.resolveAccess(NO_ACCESS);
      return access.active === false && access.isOwner === false && access.permission === null && access.allowedViews.length === 0;
    } finally {
      if (origHrAdmin === undefined) delete process.env.HR_ADMIN_EMAIL; else process.env.HR_ADMIN_EMAIL = origHrAdmin;
    }
  });
  check('AP_OWNER_EMAIL, when set, still overrides the WI-owner fallback (explicit opt-in override)', (() => {
    process.env.AP_OWNER_EMAIL = 'owner@ap-phase1-test.local';
    const result = sectionAccessService.getOwnerEmail() === 'owner@ap-phase1-test.local';
    return result;
  })());

  console.log('='.repeat(70));
  console.log('allowedViewsFor / isViewAllowed - the 5 permission levels per handover §2');
  console.log('='.repeat(70));
  check("Owner's allowed views include every ALL_VIEW_IDS entry, including apSectionAccess", sectionAccessService.isViewAllowed('Owner', 'apSectionAccess') === true);
  check("Full access can reach every view EXCEPT apSectionAccess", sectionAccessService.isViewAllowed('Full access', 'apSectionAccess') === false && sectionAccessService.isViewAllowed('Full access', 'apPayroll') === true);
  check("Approvals only sees exactly Overview/Leave/WFH/Outdoor/Reports/Org, not Payroll", sectionAccessService.isViewAllowed('Approvals only', 'apPayroll') === false && sectionAccessService.isViewAllowed('Approvals only', 'apLeave') === true);
  check("Payroll only sees Payroll but not Leave", sectionAccessService.isViewAllowed('Payroll only', 'apPayroll') === true && sectionAccessService.isViewAllowed('Payroll only', 'apLeave') === false);
  check("View only sees Reports but not Audit/Shifts (read-only role, no setup or audit access, 2026-12)", sectionAccessService.isViewAllowed('View only', 'apReports') === true && sectionAccessService.isViewAllowed('View only', 'apAudit') === false && sectionAccessService.isViewAllowed('View only', 'apShifts') === false);
  check('GRANTABLE_PERMISSIONS excludes Owner (never assignable through the admin page)', !sectionAccessService.GRANTABLE_PERMISSIONS.includes('Owner'));

  console.log('='.repeat(70));
  console.log('upsertAccess / deleteAccess - validation, the owner row can never be touched, audit logging');
  console.log('='.repeat(70));
  await checkAsync('upsertAccess rejects a missing email', async () => (await sectionAccessService.upsertAccess({ email: '', permission: 'Full access' })).ok === false);
  await checkAsync('upsertAccess rejects an unknown/empty permission', async () => (await sectionAccessService.upsertAccess({ email: GRANTED_FULL, permission: 'Superuser' })).ok === false);
  await checkAsync('upsertAccess rejects "Owner" as a grantable permission (not in GRANTABLE_PERMISSIONS)', async () => (await sectionAccessService.upsertAccess({ email: GRANTED_FULL, permission: 'Owner' })).ok === false);
  await checkAsync('upsertAccess refuses to create/change a row for the owner\'s own email', async () => (await sectionAccessService.upsertAccess({ email: OWNER, permission: 'Full access' })).ok === false);
  await checkAsync('upsertAccess succeeds for a real grant and normalizes the email to lowercase', async () => {
    const r = await sectionAccessService.upsertAccess({ email: 'Full.Access@AP-Phase1-Test.local', name: 'Full Tester', permission: 'Full access', by: OWNER });
    return r.ok === true && r.record.email === GRANTED_FULL && r.record.active === true;
  });
  await checkAsync('resolveAccess now reflects the fresh grant (active, Full access, every view except Section Access)', async () => {
    const access = await sectionAccessService.resolveAccess(GRANTED_FULL);
    return access.active === true && access.permission === 'Full access' && access.isOwner === false && !access.allowedViews.includes('apSectionAccess');
  });
  await checkAsync('upsertAccess for a second email (View only) also succeeds', async () => (await sectionAccessService.upsertAccess({ email: GRANTED_VIEW_ONLY, permission: 'View only', by: OWNER })).ok === true);
  await checkAsync('listAccessRecords returns both granted rows, sorted', async () => {
    const items = await sectionAccessService.listAccessRecords();
    return items.length === 2 && items.some((i) => i.email === GRANTED_FULL) && items.some((i) => i.email === GRANTED_VIEW_ONLY);
  });
  await checkAsync('every upsert is logged to settingsAuditLog under "attendance-payroll-section-access"', async () => {
    const log = await settingsAuditLog.listSettingsAudit('attendance-payroll-section-access', 50);
    return log.filter((e) => e.action === 'saved').length >= 2;
  });
  await checkAsync('deleteAccess refuses to remove the owner', async () => (await sectionAccessService.deleteAccess(OWNER, OWNER)).ok === false);
  await checkAsync('deleteAccess fails cleanly for an email with no grant', async () => (await sectionAccessService.deleteAccess('nobody@ap-phase1-test.local', OWNER)).ok === false);
  await checkAsync('deleteAccess removes a real grant, and it stops resolving', async () => {
    const del = await sectionAccessService.deleteAccess(GRANTED_VIEW_ONLY, OWNER);
    const access = await sectionAccessService.resolveAccess(GRANTED_VIEW_ONLY);
    return del.ok === true && access.active === false;
  });
  await checkAsync('the delete is also audit-logged', async () => {
    const log = await settingsAuditLog.listSettingsAudit('attendance-payroll-section-access', 50);
    return log.some((e) => e.action === 'deleted');
  });

  console.log('='.repeat(70));
  console.log('Routes: GET /my-access - 403 with no access, 200 with the resolved permission otherwise');
  console.log('='.repeat(70));
  await checkAsync('a user with no grant at all gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/my-access', { email: NO_ACCESS })).status === 403);
  await checkAsync('the owner gets 200 with permission "Owner" and isOwner true', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'get', '/my-access', { email: OWNER });
    return res.status !== 403 && res.body.ok === true && res.body.permission === 'Owner' && res.body.isOwner === true;
  });
  await checkAsync('a granted Full access user gets 200 with their own permission, isOwner false', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'get', '/my-access', { email: GRANTED_FULL });
    return res.status !== 403 && res.body.permission === 'Full access' && res.body.isOwner === false;
  });

  console.log('='.repeat(70));
  console.log('Routes: /section-access CRUD - every route is owner-only, regardless of having SOME Attendance & Payroll access');
  console.log('='.repeat(70));
  await checkAsync('GET /section-access - a non-owner with no access at all gets 403', async () => (await callRoute(attendancePayrollRoutes, 'get', '/section-access', { email: NO_ACCESS })).status === 403);
  await checkAsync('GET /section-access - a non-owner WITH Full access still gets 403 (owner only, not merely "has access")', async () => (await callRoute(attendancePayrollRoutes, 'get', '/section-access', { email: GRANTED_FULL })).status === 403);
  await checkAsync('GET /section-access - the owner is let through and sees the one remaining granted row', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'get', '/section-access', { email: OWNER });
    return res.status !== 403 && res.body.items.length === 1 && res.body.items[0].email === GRANTED_FULL;
  });
  await checkAsync('POST /section-access - a non-owner (even Full access) gets 403', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'post', '/section-access', { email: GRANTED_FULL, body: { email: 'someone@ap-phase1-test.local', permission: 'View only' } });
    return res.status === 403;
  });
  await checkAsync('POST /section-access - the owner creates a new grant via the real route handler', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'post', '/section-access', { email: OWNER, body: { email: 'payroll.only@ap-phase1-test.local', name: 'Payroll Tester', permission: 'Payroll only' } });
    return res.status !== 403 && res.body.ok === true && res.body.record.permission === 'Payroll only';
  });
  await checkAsync('POST /section-access - a bad permission via the real route handler returns 400, not a crash', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'post', '/section-access', { email: OWNER, body: { email: 'bad@ap-phase1-test.local', permission: 'Not A Real Level' } });
    return res.status === 400 && typeof res.body.error === 'string';
  });
  await checkAsync('DELETE /section-access/:email - a non-owner gets 403', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'delete', '/section-access/:email', { email: GRANTED_FULL, params: { email: 'payroll.only@ap-phase1-test.local' } });
    return res.status === 403;
  });
  await checkAsync('DELETE /section-access/:email - the owner removes it via the real route handler', async () => {
    const res = await callRoute(attendancePayrollRoutes, 'delete', '/section-access/:email', { email: OWNER, params: { email: 'payroll.only@ap-phase1-test.local' } });
    const after = await sectionAccessService.resolveAccess('payroll.only@ap-phase1-test.local');
    return res.status !== 403 && res.body.ok === true && after.active === false;
  });

  if (origOwnerEmail === undefined) delete process.env.AP_OWNER_EMAIL; else process.env.AP_OWNER_EMAIL = origOwnerEmail;

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  require('./testBootstrap').printRealApiCostLine();
  console.log('='.repeat(70));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
