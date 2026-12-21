// Attendance & Payroll (WI) - Phase 1: router hook + section-access gate.
// Mounted at /api/attendance/* in server.js, behind hrAuth.requireHrAuth
// (same as /api/workforce) - every route here additionally requires an
// active Attendance & Payroll section-access grant (or the fixed owner
// identity), so a logged-in HR user with no grant gets a 403 on
// everything under this prefix, exactly like an unauthenticated request
// gets a 401 one level up. No existing route, menu item, or store is
// touched by this file.
//
// The gate is resolved INLINE at the top of every handler (gateOrReject
// below), not as router-level/per-route middleware - same convention
// workforceRoutes.js's own owner-gated routes already use (an inline
// memoryService.isOwner(req.hrUser.email) check, e.g. the Holidays
// routes) - so every route stays a single, directly-testable function,
// the same callRoute(router, method, path) harness every other check-*.js
// suite in this repo already uses (it grabs only a route's OWN final
// handler, never a separate middleware chain in front of it).
const express = require('express');
const router = express.Router();
const sectionAccessService = require('./attendancePayroll/sectionAccessService');
const departmentService = require('./attendancePayroll/departmentService');
const officeLocationService = require('./attendancePayroll/officeLocationService');
const apHolidaysService = require('./attendancePayroll/apHolidaysService');
const leaveService = require('./attendancePayroll/leaveService');
const leaveOpeningBalanceFileService = require('./attendancePayroll/leaveOpeningBalanceFileService');
const faceTemplateService = require('./attendancePayroll/faceTemplateService');
const faceRegistrationGate = require('./attendancePayroll/faceRegistrationGate');
const policyService = require('./attendancePayroll/policyService');
const apStore = require('./attendancePayroll/apStore');
const ruleVersionEngine = require('./attendancePayroll/ruleVersionEngine');
const payCycleService = require('./attendancePayroll/payCycleService');
const employeeAuthService = require('./attendancePayroll/employeeAuthService');
const deviceBindingService = require('./attendancePayroll/deviceBindingService');
const punchService = require('./attendancePayroll/punchService');
const punchFlagService = require('./attendancePayroll/punchFlagService');
const leaveRequestService = require('./attendancePayroll/leaveRequestService');
const outdoorRequestService = require('./attendancePayroll/outdoorRequestService');
const outdoorAccessService = require('./attendancePayroll/outdoorAccessService');
const coLedgerService = require('./attendancePayroll/coLedgerService');
const overviewService = require('./attendancePayroll/overviewService');
const setupStatusService = require('./attendancePayroll/setupStatusService');
const reportsService = require('./attendancePayroll/reportsService');
const attendanceEngine = require('./attendancePayroll/attendanceEngine');
const auditTrailService = require('./attendancePayroll/auditTrailService');
const salaryService = require('./attendancePayroll/salaryService');
const salaryFileService = require('./attendancePayroll/salaryFileService');
const payrollService = require('./attendancePayroll/payrollService');
const multer = require('multer');
const employeeService = require('./employeeService');
const { normalizePhone } = require('./whatsappGatewayFacade');
const hodService = require('./attendancePayroll/hodService');
const effectiveApproverService = require('./attendancePayroll/effectiveApproverService');

const salaryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Resolves the caller's access; on no access, writes the 403 itself and
// returns null (the caller returns immediately). On access, returns the
// resolved {permission, active, isOwner, readOnly, allowedViews} object.
async function gateOrReject(req, res) {
  let access;
  try {
    access = await sectionAccessService.resolveAccess(req.hrUser && req.hrUser.email);
  } catch (err) {
    access = { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
  }
  if (!access.active) { res.status(403).json({ error: 'No access to Attendance & Payroll' }); return null; }
  return access;
}

// Resolves access AND checks it covers a specific sub-view (handover §2
// per-permission view lists); `write: true` additionally rejects a
// read-only permission (View only). Writes the right error itself and
// returns null on any failure, same contract as gateOrReject.
async function gateView(req, res, viewId, { write } = {}) {
  const access = await gateOrReject(req, res);
  if (!access) return null;
  if (!access.allowedViews.includes(viewId)) { res.status(403).json({ error: 'No access to this page' }); return null; }
  if (write && access.readOnly) { res.status(403).json({ error: 'View only - no changes allowed' }); return null; }
  return access;
}

// Same as gateView, but passes if the caller has ANY of several views -
// a couple of HR pages (e.g. the leave-requests list) serve more than
// one hub tile's worth of data filtered by query param.
async function gateAnyView(req, res, viewIds, { write } = {}) {
  const access = await gateOrReject(req, res);
  if (!access) return null;
  if (!viewIds.some((v) => access.allowedViews.includes(v))) { res.status(403).json({ error: 'No access to this page' }); return null; }
  if (write && access.readOnly) { res.status(403).json({ error: 'View only - no changes allowed' }); return null; }
  return access;
}

// Part C device-binding reset/approve - your own explicit rule: Owner/
// Full access ONLY (excluding HOD and every other tier, even where they
// otherwise have write access to apFaces). A narrower gate than gateView
// on purpose - this cuts across every screen, not one sub-view's list.
async function gateOwnerOrFullAccess(req, res) {
  const access = await gateOrReject(req, res);
  if (!access) return null;
  if (!(access.isOwner || access.permission === 'Full access')) {
    res.status(403).json({ error: 'Only Owner or Full access can do this.' });
    return null;
  }
  return access;
}

// ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - HR-console side of
// profile photo GET: "the HR console (WI owner / full section-access
// tier) can get anyone's" - reuses gateOwnerOrFullAccess exactly as-is
// (the same Owner/Full-access-only gate Part C's device-binding
// reset/approve above already uses), never a new/separate permission
// check. The employee-facing own/reportee-scoped GET lives in
// attendxRoutes.js instead (that surface's own requireEmployeeAuth, not
// this hrAuth one) - this is deliberately the ONLY route for this
// feature on this router. 404s outright while
// AP_ESS_PROFILE_PHOTO_ENABLED is off, same posture as every other
// flag-gated route in this app.
router.get('/photo/:empCode', async (req, res) => {
  const apProfilePhotoSqlService = require('./attendancePayroll/sql/apProfilePhotoSqlService');
  if (!apProfilePhotoSqlService.isProfilePhotoFeatureEnabled()) return res.status(404).json({ error: 'Not found.' });
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  try {
    const photo = await apProfilePhotoSqlService.getPhoto(req.params.empCode);
    if (!photo) return res.status(404).json({ ok: false, error: 'No photo set.' });
    res.set('Content-Type', photo.mime);
    res.set('Cache-Control', 'no-store');
    res.send(photo.photo);
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load photo.' });
  }
});

router.get('/my-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  res.json({ ok: true, permission: access.permission, isOwner: access.isOwner, readOnly: access.readOnly, allowedViews: access.allowedViews });
});

router.get('/section-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const records = await sectionAccessService.listAccessRecords();
  res.json({ ok: true, items: records.sort((a, b) => (a.email || '').localeCompare(b.email || '')) });
});

router.post('/section-access', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const { email, name, permission, active } = req.body || {};
  const result = await sectionAccessService.upsertAccess({ email, name, permission, active, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

router.delete('/section-access/:email', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const result = await sectionAccessService.deleteAccess(req.params.email, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Shared employee picker (any active access) ----------------
// A minimal, non-PII field subset for pickers across Phase 2's pages
// (HOD select, Leave ledger employee, Shift assignment) - reuses
// employeeService directly, never a second employee store.
router.get('/employees-lite', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  // "Active data" source rule (2026-12, direct instruction) - a picker
  // across AP (HOD select, Leave ledger, Shift assignment, Face
  // Registration) only ever offers a currently-ACTIVE employee; an exited/
  // inactive employee's OWN past records still show elsewhere (reports),
  // never here, where picking them would imply a new action on their behalf.
  const active = (employees || []).filter((e) => e.status === 'ACTIVE');
  res.json({ ok: true, items: active.map((e) => ({ employeeId: e.employeeId, name: e.name, department: e.department })) });
});

// ---------------- Department HODs (apHods) ----------------
router.get('/departments', async (req, res) => {
  const access = await gateView(req, res, 'apHods');
  if (!access) return;
  res.json({ ok: true, items: await departmentService.listDepartmentsWithOverlay() });
});
router.post('/departments', async (req, res) => {
  const access = await gateView(req, res, 'apHods', { write: true });
  if (!access) return;
  const { name, hodEmpCode, managerAccess } = req.body || {};
  const result = await departmentService.setOverlay({ name, hodEmpCode: hodEmpCode || null, managerAccess, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Console Phase 2 write-hooks (2026-12) - "delDept" clears the HOD/
// manager-access overlay only (department names come from Employee
// Data, see departmentService.js's own comment) - never a true delete.
// NOTE (2026-12, employee-wise HOD redesign): this overlay is no longer
// read by anything real (see departmentService.js's own header) - these
// two write routes are left exactly as they were (same gate, same
// behavior) only because nothing calls them any more, not because they
// are still meaningful; the real HOD data now comes from /hods below.
router.delete('/departments/:name', async (req, res) => {
  const access = await gateView(req, res, 'apHods', { write: true });
  if (!access) return;
  const result = await departmentService.clearOverlay(req.params.name, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Department HODs - employee-wise, 100% auto (2026-12 redesign) ----------------
// Replaces the old manual overlay as the real, displayed source of truth
// (see hodService.js's own header for the full reasoning - Employee
// Data's own "HOD-1 ID" is a per-EMPLOYEE field, not a single fact per
// department, so this is a summary of real relationships, never an
// editable assignment). `?refresh=1` forces a live re-read of Employee
// Data (the console's own "Refresh now" button) instead of waiting out
// the normal cache TTL.
router.get('/hods', async (req, res) => {
  const access = await gateView(req, res, 'apHods');
  if (!access) return;
  const data = await employeeService.getEmployeeData({ forceRefresh: req.query.refresh === '1' });
  const departments = await hodService.listDepartmentHodSummary();
  res.json({ ok: true, departments, lastSyncedAt: data.fetchedAt || null });
});
// "Confusing data" report (direct instruction) - self-HOD, an HOD-1 ID
// that resolves to no current ACTIVE employee, or a cross-company HOD -
// flagged for Subhodeep, never auto-corrected.
router.get('/hods/issues', async (req, res) => {
  const access = await gateView(req, res, 'apHods');
  if (!access) return;
  res.json({ ok: true, items: await hodService.listHodDataIssues() });
});
// Legacy manual-overlay report (direct instruction - "don't delete,
// report it") - whatever was saved via the OLD POST/DELETE /departments
// routes above, before this redesign. Read-only, never written to again.
router.get('/hods/legacy-overlays', async (req, res) => {
  const access = await gateView(req, res, 'apHods');
  if (!access) return;
  res.json({ ok: true, items: await departmentService.listAllOverlaysRaw() });
});

// Reporting Head Override (Item 3, 2026-12, direct instruction) - the
// one place HR can set a real approver for employees hodService's own
// data can't resolve one for (self-HOD, or an HOD-1 ID pointing nowhere)
// - never a general override of real HR data, only a fallback for the
// cases listHodDataIssues() already flags. Drives BOTH the ESS
// "Reporting line" display and who may actually decide a request in
// AttendX Manager mode (effectiveApproverService.js, shared by both).
router.get('/hod-overrides', async (req, res) => {
  const access = await gateView(req, res, 'apHods');
  if (!access) return;
  const [candidates, overrides, { employees }] = await Promise.all([
    effectiveApproverService.listOverrideCandidates(),
    effectiveApproverService.listOverrides(),
    employeeService.getEmployeeData().catch(() => ({ employees: [] }))
  ]);
  // employees: every ACTIVE employee (empCode/name/department only), for
  // the console's "pick a new reporting head" dropdown - a dedicated list
  // rather than reusing the console's own EMPS, since EMPS's scope varies
  // by HR permission tier (see demo-engine.js's own comment by HODOV_EMPS).
  const employeeOptions = (employees || [])
    .filter((e) => e.status === 'ACTIVE')
    .map((e) => ({ empCode: e.employeeId, name: e.name, department: e.department }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  res.json({ ok: true, candidates, overrides, employees: employeeOptions });
});
router.post('/hod-overrides/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apHods', { write: true });
  if (!access) return;
  const result = await effectiveApproverService.setOverride(req.params.empCode, (req.body || {}).hodEmpCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/hod-overrides/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apHods', { write: true });
  if (!access) return;
  const result = await effectiveApproverService.clearOverride(req.params.empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Office Locations (apLocations) ----------------
router.get('/office-locations', async (req, res) => {
  const access = await gateView(req, res, 'apLocations');
  if (!access) return;
  res.json({ ok: true, items: await officeLocationService.listRecords() });
});
router.post('/office-locations', async (req, res) => {
  const access = await gateView(req, res, 'apLocations', { write: true });
  if (!access) return;
  const { id, name, lat, lng, radiusM } = req.body || {};
  const result = await officeLocationService.upsertLocation({ id, name, lat, lng, radiusM, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/office-locations/:id', async (req, res) => {
  const access = await gateView(req, res, 'apLocations', { write: true });
  if (!access) return;
  const result = await officeLocationService.deleteLocation(req.params.id, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Holidays - the NEW ap_holidays store (apHolidays) ----------------
// Standalone for now - NOT yet wired as the single master (see §6b
// migration note in apHolidaysService.js's own header); that cutover is
// its own explicitly-approved step.
router.get('/holidays', async (req, res) => {
  const access = await gateView(req, res, 'apHolidays');
  if (!access) return;
  res.json({ ok: true, items: await apHolidaysService.listHolidays() });
});
router.post('/holidays', async (req, res) => {
  const access = await gateView(req, res, 'apHolidays', { write: true });
  if (!access) return;
  const { date, name, type } = req.body || {};
  const result = await apHolidaysService.upsertHoliday({ date, name, type, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/holidays/:date', async (req, res) => {
  const access = await gateView(req, res, 'apHolidays', { write: true });
  if (!access) return;
  const result = await apHolidaysService.deleteHoliday(req.params.date, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// §6b cutover step 1 ONLY (copy-in) - apHolidaysService.migrateFromSubhHolidays
// itself hard-refuses outside AP_LOCAL_STORE=1, regardless of who calls this
// route, so this can never run against the real/production holiday data.
router.post('/holidays/migrate-from-subh', async (req, res) => {
  const access = await gateView(req, res, 'apHolidays', { write: true });
  if (!access) return;
  const result = await apHolidaysService.migrateFromSubhHolidays(req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Leave types & ledger (apLeaveAssign) ----------------
router.get('/leave-types', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign');
  if (!access) return;
  res.json({ ok: true, items: await leaveService.listLeaveTypes() });
});
router.get('/leave-ledger', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign');
  if (!access) return;
  res.json({ ok: true, items: await leaveService.listLedger({ empCode: req.query.empCode || null }) });
});
router.get('/leave-balances/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign');
  if (!access) return;
  res.json({ ok: true, balances: await leaveService.balancesFor(req.params.empCode) });
});
router.post('/leave-ledger', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign', { write: true });
  if (!access) return;
  const { empCode, type, days, remark, mode } = req.body || {};
  // "Set opening balance" (2026-12, direct instruction) is a stricter action
  // than an ordinary credit/debit - restricted to Owner/Full access/Payroll
  // only, enforced here (structural, not just the client's own modal gate)
  // even though 'Payroll only' has no apLeaveAssign view access today (a
  // separate, not-yet-made decision) - this check is forward-looking for
  // when/if that view access is granted.
  if (mode === 'set' && !(access.isOwner || access.permission === 'Full access' || access.permission === 'Payroll only')) {
    return res.status(403).json({ ok: false, error: 'Only the Owner, Full access, or Payroll can set an opening balance.' });
  }
  const result = await leaveService.creditLedger({ empCode, type, days, remark, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/leave-ledger/:id', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign', { write: true });
  if (!access) return;
  const result = await leaveService.deleteLedgerEntry(req.params.id, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// Leave opening balance Excel import (ROADMAP.md B9, go-live checklist
// item 5) - bulk version of the "Set opening balance" action above, same
// Owner/Full access/Payroll only restriction (identical check, copied
// verbatim from the mode==='set' branch above for consistency - not a new
// permission rule).
function canSetOpeningBalance(access) {
  return access.isOwner || access.permission === 'Full access' || access.permission === 'Payroll only';
}
router.get('/leave-opening-balance/template', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign');
  if (!access) return;
  if (!canSetOpeningBalance(access)) return res.status(403).json({ ok: false, error: 'Only the Owner, Full access, or Payroll can import opening balances.' });
  try {
    const buffer = await leaveOpeningBalanceFileService.buildTemplateWorkbookBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="leave-opening-balance-template.xlsx"');
    res.send(buffer);
  } catch (err) { res.status(500).json({ ok: false, error: 'Could not build the template.' }); }
});
router.post('/leave-opening-balance/import/preview', (req, res) => {
  salaryUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    const access = await gateView(req, res, 'apLeaveAssign', { write: true });
    if (!access) return;
    if (!canSetOpeningBalance(access)) return res.status(403).json({ ok: false, error: 'Only the Owner, Full access, or Payroll can import opening balances.' });
    if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded.' });
    try {
      const rows = await leaveOpeningBalanceFileService.parseUploadedFile(req.file.buffer, req.file.originalname);
      const result = await leaveService.validateOpeningBalanceBatch(rows);
      res.json({ ok: true, fileName: req.file.originalname, summary: result.summary, rows: result.rows });
    } catch (err2) { res.status(400).json({ ok: false, error: 'Could not read that file.' }); }
  });
});
router.post('/leave-opening-balance/import/confirm', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign', { write: true });
  if (!access) return;
  if (!canSetOpeningBalance(access)) return res.status(403).json({ ok: false, error: 'Only the Owner, Full access, or Payroll can import opening balances.' });
  const { rows, fileName } = req.body || {};
  if (!Array.isArray(rows)) return res.status(400).json({ ok: false, error: 'No rows to import.' });
  const result = await leaveService.importOpeningBalanceBatch(rows, req.hrUser.email, fileName || 'upload');
  res.json({ ok: true, summary: result.summary, rows: result.rows });
});

// ---------------- Shift Rules (apShifts) ----------------
router.get('/shift-rules', async (req, res) => {
  const access = await gateView(req, res, 'apShifts');
  if (!access) return;
  const current = payCycleService.currentCycleStartYmd();
  const next = payCycleService.nextCycleStartYmd();
  const versions = await ruleVersionEngine.listVersions();
  const wantNext = req.query.view === 'next';
  const effectiveFrom = wantNext ? next : current;
  const version = await ruleVersionEngine.versionInForce(effectiveFrom);
  res.json({
    ok: true,
    effectiveFrom,
    currentCycleStart: current,
    nextCycleStart: next,
    hasNext: versions.some((v) => v.from >= next),
    shifts: version.shifts,
    policies: version.policies,
    assignments: version.assignments
  });
});
router.get('/shift-rules/versions', async (req, res) => {
  const access = await gateView(req, res, 'apShifts');
  if (!access) return;
  const versions = await ruleVersionEngine.listVersions();
  res.json({ ok: true, items: versions.map((v) => ({ id: v.id, from: v.from, changedBy: v.changedBy, changedAt: v.changedAt })) });
});
router.post('/shift-rules/shifts', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const { effectiveFrom, isNew, code, name, off, s, e, req: reqHrs, half, maxIn, graceMin, graceDays, lateAct, type, veryLateCutoff } = req.body || {};
  const result = await ruleVersionEngine.saveShift({ effectiveFrom, isNew, code, name, off, s, e, req: reqHrs, half, maxIn, graceMin, graceDays, lateAct, type, veryLateCutoff, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/shift-rules/shifts/:code', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const effectiveFrom = req.query.effectiveFrom || payCycleService.currentCycleStartYmd();
  const result = await ruleVersionEngine.deleteShift(effectiveFrom, req.params.code, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/shift-rules/policies', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const { effectiveFrom, isNew, code, name, days, pxLop, latePer, multi, otCO, otHalf, otFull, offHalf, offFull, coValid, coAutoAdj, otThresholdMin, otRoundingMin } = req.body || {};
  const result = await ruleVersionEngine.savePolicy({ effectiveFrom, isNew, code, name, days, pxLop, latePer, multi, otCO, otHalf, otFull, offHalf, offFull, coValid, coAutoAdj, otThresholdMin, otRoundingMin, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/shift-rules/policies/:code', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const effectiveFrom = req.query.effectiveFrom || payCycleService.currentCycleStartYmd();
  const result = await ruleVersionEngine.deletePolicy(effectiveFrom, req.params.code, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Retro effective-date gate (2026-12, direct instruction) - an effectiveFrom
// before the current pay cycle's own start is a real retroactive change to
// attendance that's already been worked; only the Owner may do this. "This
// pay cycle"/"Next pay cycle" (the two values the client's own effSel()
// dropdown has always offered elsewhere in Shift Rules) are never retro by
// this definition, so this is additive - it only blocks a date earlier than
// what every existing caller could already reach.
function isRetroEffectiveFrom(effectiveFrom) {
  return Boolean(effectiveFrom) && effectiveFrom < payCycleService.currentCycleStartYmd();
}
router.post('/shift-rules/assignment', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const { effectiveFrom, empCode, policyCode, shiftOverride } = req.body || {};
  if (isRetroEffectiveFrom(effectiveFrom) && !access.isOwner) {
    return res.status(403).json({ ok: false, error: 'Only the Owner can set an effective date before the current pay cycle.' });
  }
  const result = await ruleVersionEngine.setAssignment({ effectiveFrom, empCode, policyCode: policyCode || null, shiftOverride: shiftOverride || null, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/shift-rules/bulk-assign', async (req, res) => {
  const access = await gateView(req, res, 'apShifts', { write: true });
  if (!access) return;
  const { effectiveFrom, empCodes, policyCode, shiftOverride } = req.body || {};
  if (isRetroEffectiveFrom(effectiveFrom) && !access.isOwner) {
    return res.status(403).json({ ok: false, error: 'Only the Owner can set an effective date before the current pay cycle.' });
  }
  const results = await ruleVersionEngine.bulkAssign({ effectiveFrom, empCodes: empCodes || [], policyCode: policyCode || null, shiftOverride: shiftOverride || null, by: req.hrUser.email });
  res.json({ ok: true, results });
});

// ---------------- Face Registration (apFaces) ----------------
router.get('/faces', async (req, res) => {
  const access = await gateView(req, res, 'apFaces');
  if (!access) return;
  const items = await faceTemplateService.listMeta();
  // sfaceOk (2026-12, direct instruction - "Needs face re-upload" surfacing,
  // AR000356 investigation) - true once a REAL SFace embedding has been
  // computed from an uploaded photo, never just because a face-api template
  // exists. normalizeMeta() back-fills `sfaceTemplates:[]` for a record
  // saved before Face B's dual-template wiring existed, so this is false
  // (never undefined) for exactly the employees who need to re-upload a
  // photo - the same source of truth the AttendX console bridge
  // (apBridgeService.buildFaces) already uses for its own "Re-register
  // needed" tag; this is the equivalent surfacing for THIS console's own
  // Face Registration screen, which was still missing it.
  res.json({ ok: true, items: items.map((m) => {
    const meta = faceTemplateService.normalizeMeta(m);
    return { empCode: meta.empCode, registeredAt: meta.registeredAt, registeredBy: meta.registeredBy, sfaceOk: Array.isArray(meta.sfaceTemplates) && meta.sfaceTemplates.length > 0 };
  }) });
});
router.post('/faces', async (req, res) => {
  const access = await gateView(req, res, 'apFaces', { write: true });
  if (!access) return;
  // Direct instruction (2026-12): real face registration (biometric data)
  // is restricted to a local test store for now - the same structural-
  // safety pattern already used for apHolidaysService.migrateFromSubhHolidays()
  // and other new, sensitive writes in this project (a code gate, not just
  // a prompting convention). Enforced HERE (the real HTTP route), never in
  // faceTemplateService.registerFace() itself, which test fixtures across
  // this codebase call directly with AP_LOCAL_STORE deliberately off.
  // Narrowed (2026-12-21, direct instruction): local test store OR (AP_PILOT_MODE=1 AND this emp code in
  // AP_FACE_REG_ALLOWLIST) - see faceRegistrationGate.js. Role (apFaces write) was checked just above.
  const gate = faceRegistrationGate.checkRegistrationAllowed((req.body || {}).empCode);
  if (!gate.ok) return res.status(400).json({ ok: false, error: gate.error });
  const { empCode, descriptor, quality, consent, source, photoJpeg } = req.body || {};
  const result = await faceTemplateService.registerFace({ empCode, descriptor, quality, consent, registeredBy: req.hrUser.email, source, photoJpeg });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.delete('/faces/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apFaces', { write: true });
  if (!access) return;
  const result = await faceTemplateService.removeFace(req.params.empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// Face match incident forensics (2026-12, direct instruction, live incident -
// AR000356) - Owner-only (stricter than the normal apFaces view gate above),
// read-only. Never the live/sanctioned way to inspect this is a side script
// against the store directly - this route exists so that never needs to
// happen again.
router.get('/faces/:empCode/debug', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const result = await faceTemplateService.templateForensics(req.params.empCode);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Matching settings (apFaces page, 2026-12 direct
// instruction) - a global (not yet per-site) bridge onto policyService's
// own faceThreshold/livenessMode, so HR can actually reach the opt-in
// "Strict" liveness mode at all (previously only settable by hand in
// Redis). Per-site scoping is explicitly deferred - see
// PROGRESS_REPORT.md. Only faceThreshold/livenessMode are exposed here -
// every other field on the ap_policy blob (PF/ESIC/PT/cutoff, a later
// phase's own Policy Engine page) is untouched. ------------------------
router.get('/policy/matching', async (req, res) => {
  const access = await gateView(req, res, 'apFaces');
  if (!access) return;
  const policy = await policyService.getPolicy();
  res.json({ ok: true, faceThreshold: policy.faceThreshold, livenessMode: policy.livenessMode, spoofMode: policy.spoofMode });
});
router.post('/policy/matching', async (req, res) => {
  const access = await gateView(req, res, 'apFaces', { write: true });
  if (!access) return;
  const { faceThreshold, livenessMode, spoofMode } = req.body || {};
  if (livenessMode !== 'ai' && livenessMode !== 'ai_strict') return res.status(400).json({ ok: false, error: 'livenessMode must be "ai" or "ai_strict".' });
  const th = Number(faceThreshold);
  if (!Number.isFinite(th) || th < 0.3 || th > 0.6) return res.status(400).json({ ok: false, error: 'faceThreshold must be a number between 0.30 and 0.60.' });
  const patch = { faceThreshold: th, livenessMode };
  // spoofMode is optional here (2026-12, C14 group 4, direct instruction) -
  // the already-shipped real WI "Matching settings" Save button
  // (public/js/attendance-payroll.js) posts only {faceThreshold,
  // livenessMode} and must keep working byte-for-byte unchanged; the
  // demo console's own per-field setPol() write-hook is the first caller
  // to ever send spoofMode. "Off" is never a valid value (ROADMAP) -
  // validated the same strict way as livenessMode above.
  if (spoofMode !== undefined) {
    if (spoofMode !== 'shadow' && spoofMode !== 'enforce') return res.status(400).json({ ok: false, error: 'spoofMode must be "shadow" or "enforce".' });
    patch.spoofMode = spoofMode;
  }
  const result = await policyService.updatePolicy(patch, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, faceThreshold: result.policy.faceThreshold, livenessMode: result.policy.livenessMode, spoofMode: result.policy.spoofMode });
});

// ---------------- Face B - SFace threshold (2026-12, direct instruction,
// "Owner-only edit, audit"). Stricter than /policy/matching above (which
// any apFaces-write-gated HR user can touch) - this governs the
// BACKGROUND-ONLY SFace re-check (never the client-facing accept/reject
// decision), but is still a real security-tuning knob, so it gets the
// Owner/Full-access gate every other policy-changing route in this file
// (the one just below) already uses. ------------------------------------
router.get('/policy/sface', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const policy = await policyService.getPolicy();
  res.json({ ok: true, sfaceThreshold: policy.sfaceThreshold });
});
router.post('/policy/sface', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const th = Number((req.body || {}).sfaceThreshold);
  if (!Number.isFinite(th) || th < 0.3 || th > 1) return res.status(400).json({ ok: false, error: 'sfaceThreshold must be a number between 0.30 and 1.00.' });
  const result = await policyService.updatePolicy({ sfaceThreshold: th }, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, sfaceThreshold: result.policy.sfaceThreshold });
});

// ---------------- Misc policy (demo's own V.policy page, every other
// setPol() key) - Console Phase 2 write-hooks (2026-12, direct
// instruction). Owner/Full access only (stricter than apFaces' normal
// write gate above - this is company-wide payroll/leave policy, not a
// single HOD/department-scoped setting). A STRICT whitelist, never "any
// field" - each entry validated by type/range here before ever reaching
// policyService.updatePolicy (which itself audit-logs generically). A
// payroll-affecting key (pfRate/pfCeiling/esicLimit/esicEE/esicER/
// wfhCap/plAnnual/otMult) changing here is never retroactive for an
// already-computed payroll run - payrollService.computeOneEmployeePayroll
// is only ever invoked once per run (cached onto run.employeePayroll)
// and a locked run's figures are never recomputed, so no separate
// effective-from/versioning mechanism is needed on top of that existing
// structure (verified by reading payrollService.runStep's own guard,
// not assumed).
const MISC_POLICY_FIELDS = {
  wfhCap: { real: 'wfhMonthlyCap', min: 0, max: 31 },
  plAnnual: { real: 'plAnnual', min: 0, max: 60 },
  pfCeiling: { real: 'pfCeiling', min: 1, max: 1000000 },
  pfRate: { real: 'pfRate', min: 0, max: 100, scale: 0.01 }, // demo shows a %, store a fraction
  esicLimit: { real: 'esicLimit', min: 1, max: 1000000 },
  esicEE: { real: 'esicEeRate', min: 0, max: 100, scale: 0.01 },
  esicER: { real: 'esicErRate', min: 0, max: 100, scale: 0.01 },
  otMult: { real: 'otMultiplier', min: 0, max: 10 },
  // FACE_SECURITY.md #5 (basic-only, 2026-12, direct instruction) - Owner/
  // Full-access only, same tier as every other field here. Range is a sane
  // outer bound (10-1000m), not the recommended value - the real ceiling
  // (default 100) is tuned from real pilot accuracyM data, not fixed here.
  gpsMaxAccuracyM: { real: 'gpsMaxAccuracyM', min: 10, max: 1000 }
};
// GET is gated by the normal apPolicy view permission (whoever can see the
// Policy page can read its current values) - only the write side (POST,
// just below) is the stricter Owner/Full-access-only gate from the
// comment above. Converts the real stored shape back to the demo's own
// percent-number/digits-string shape, the exact inverse of POST's own
// scale/hrWa handling, so the console's write-hook (C14 group 6) can
// resync POLICY after a write with no extra conversion of its own.
router.get('/policy', async (req, res) => {
  const access = await gateView(req, res, 'apPolicy');
  if (!access) return;
  const policy = await policyService.getPolicy();
  const unscale = (n) => Math.round(n * 100 * 10000) / 10000; // undo POST's *0.01, rounded clean of float drift
  res.json({
    ok: true,
    wfhCap: policy.wfhMonthlyCap,
    plAnnual: policy.plAnnual,
    pfCeiling: policy.pfCeiling,
    pfRate: unscale(policy.pfRate),
    esicLimit: policy.esicLimit,
    esicEE: unscale(policy.esicEeRate),
    esicER: unscale(policy.esicErRate),
    otMult: policy.otMultiplier,
    hrWa: policy.hrWhatsappNumber,
    gpsMaxAccuracyM: policy.gpsMaxAccuracyM
  });
});
router.post('/policy', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const body = req.body || {};
  const keys = Object.keys(body);
  if (!keys.length) return res.status(400).json({ ok: false, error: 'No policy field given.' });
  const patch = {};
  for (const key of keys) {
    if (key === 'hrWa') {
      const digits = String(body.hrWa || '').trim();
      if (!/^\d{10,15}$/.test(digits)) return res.status(400).json({ ok: false, error: 'hrWa must be 10-15 digits (country code + number, no +/spaces).' });
      patch.hrWhatsappNumber = digits;
      continue;
    }
    const field = MISC_POLICY_FIELDS[key];
    if (!field) return res.status(400).json({ ok: false, error: 'Unknown policy key: ' + key });
    const num = Number(body[key]);
    if (!Number.isFinite(num) || num < field.min || num > field.max) {
      return res.status(400).json({ ok: false, error: key + ' must be a number between ' + field.min + ' and ' + field.max + '.' });
    }
    patch[field.real] = field.scale ? num * field.scale : num;
  }
  const result = await policyService.updatePolicy(patch, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json({ ok: true, policy: result.policy });
});

// ---------------- AttendX account actions (apFaces - same page HR
// manages an employee's punch prerequisites from) ----------------
// HR fallback for an employee with no WhatsApp number on file (handover
// §3's own direct instruction) - mints a one-time login code.
router.post('/employee-access/one-time-code', async (req, res) => {
  const access = await gateView(req, res, 'apFaces', { write: true });
  if (!access) return;
  const result = await employeeAuthService.generateOneTimeCode((req.body || {}).empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Forces a fresh OTP on every device for this employee (new phone,
// logout, or an explicit HR revoke all require it - handover §3).
router.post('/employee-access/:empCode/revoke-sessions', async (req, res) => {
  const access = await gateView(req, res, 'apFaces', { write: true });
  if (!access) return;
  const result = await employeeAuthService.revokeEmployeeSessions(req.params.empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// Part C - "AttendX Device" binding (handover's ONNO SAFEGUARD). Owner/
// Full access only, per your own explicit rule.
router.get('/employee-access/:empCode/device', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const binding = await deviceBindingService.getBinding(req.params.empCode);
  res.json({ ok: true, binding });
});
// Device Management spec (2026-12, direct instruction) - reason is
// MANDATORY for every reset, enforced HERE (the route), same established
// convention as every other access check in this feature - resetBinding/
// bulkResetBinding themselves keep reason/note OPTIONAL params so no
// pre-existing caller/test needs to change.
function validateResetReason(body) {
  const reason = (body || {}).reason;
  const note = (body || {}).note;
  if (!deviceBindingService.RESET_REASONS.includes(reason)) {
    return { ok: false, error: 'A reset reason is required (Phone change / Phone lost / Phone repair / Other).' };
  }
  if (reason === 'Other' && !String(note || '').trim()) {
    return { ok: false, error: 'A note is required when reason is "Other".' };
  }
  return { ok: true, reason, note: String(note || '').trim() || null };
}

router.post('/employee-access/:empCode/reset-device', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const v = validateResetReason(req.body);
  if (!v.ok) return res.status(400).json(v);
  const result = await deviceBindingService.resetBinding(req.params.empCode, req.hrUser.email, v.reason, v.note);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Bulk reset (Device Management spec) - one combined request, but
// bulkResetBinding itself does each employee's own reset + own audit
// entry one at a time (never a single merged entry for the whole batch).
router.post('/employee-access/bulk-reset-device', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const v = validateResetReason(req.body);
  if (!v.ok) return res.status(400).json(v);
  const empCodes = Array.isArray((req.body || {}).empCodes) ? req.body.empCodes : [];
  if (!empCodes.length) return res.status(400).json({ ok: false, error: 'No employees selected.' });
  const result = await deviceBindingService.bulkResetBinding(empCodes, req.hrUser.email, v.reason, v.note);
  res.json(result);
});
// Device Management table's own data source - every real ACTIVE
// employee, enriched with binding/status.
router.get('/employee-access/devices', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const rows = await deviceBindingService.listDeviceRows();
  res.json({ ok: true, rows });
});
// "Blocked attempts" tab feed.
router.get('/employee-access/blocked-attempts', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const items = await deviceBindingService.listBlockedAttemptsForDisplay(req.query.limit ? Number(req.query.limit) : undefined);
  res.json({ ok: true, items });
});
// Part C - "Flagged punches" + 3-spoof-per-day auto-block. Owner/Full
// access only, same gate as device binding above (both are security
// actions, not everyday attendance edits).
router.get('/flagged-punches', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const items = await punchFlagService.listFlaggedPunches(req.query.limit ? Number(req.query.limit) : undefined);
  res.json({ ok: true, items });
});
router.get('/employee-access/:empCode/punch-block', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const block = await punchFlagService.getBlock(req.params.empCode);
  res.json({ ok: true, block });
});
router.post('/employee-access/:empCode/block-punch', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const reason = (req.body || {}).reason || 'Blocked by HR';
  const result = await punchFlagService.blockEmployee(req.params.empCode, reason, req.hrUser.email);
  res.json(result);
});
router.post('/employee-access/:empCode/unblock-punch', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const result = await punchFlagService.unblockEmployee(req.params.empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/employee-access/:empCode/clear-punch-flag', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const result = await punchFlagService.clearFlag(req.params.empCode, req.hrUser.email);
  res.json(result);
});
// Owner-only void (2026-12, direct instruction, live incident AR000356) -
// stricter than every other punch-flag route above (Owner only, not
// Full access too) since this is the one action that ever marks an
// otherwise insert-only punch record.
router.post('/punches/:id/void', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  const reason = (req.body || {}).reason;
  const result = await punchFlagService.voidPunch(req.params.id, reason, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Live bug fix (2026-12) - HR override to end a face-fail cooldown early
// (e.g. a genuine bad-lighting streak), distinct from clear-punch-flag
// (which is review-only/no state change) since this one actually lifts
// the lock, same convention as unblock-punch.
router.post('/employee-access/:empCode/clear-cooldown', async (req, res) => {
  const access = await gateOwnerOrFullAccess(req, res);
  if (!access) return;
  const result = await punchService.clearFaceLock(req.params.empCode, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Punch audit (read-only; no edit/delete route exists
// for a punch anywhere, for any role - handover §6d/§9) ----------------
router.get('/punches', async (req, res) => {
  const access = await gateView(req, res, 'apAudit');
  if (!access) return;
  const items = req.query.empCode ? await punchService.listForEmployee(req.query.empCode) : await punchService.listRecords();
  res.json({ ok: true, items });
});

// ---------------- Leave / WFH requests (apLeave + apWfh) ----------------
router.get('/leave-requests', async (req, res) => {
  const access = await gateAnyView(req, res, ['apLeave', 'apWfh']);
  if (!access) return;
  const all = await leaveRequestService.listRecords();
  const type = req.query.type;
  const items = type ? all.filter((r) => (type === 'WFH' ? r.type === 'WFH' : r.type !== 'WFH')) : all;
  res.json({ ok: true, items });
});
router.post('/leave-requests/:id/decide', async (req, res) => {
  const access = await gateAnyView(req, res, ['apLeave', 'apWfh'], { write: true });
  if (!access) return;
  const result = await leaveRequestService.decideRequest(req.params.id, (req.body || {}).decision, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Outdoor Duty (apOutdoor) ----------------
router.get('/outdoor-requests', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor');
  if (!access) return;
  const items = await outdoorRequestService.listRecords();
  // "odrNotify" write-hook (Console Phase 2, direct instruction) - a
  // real, current contact number (never the one captured at request
  // time, which can go stale) for the HR console's own "Notify" wa.me
  // deep-link, same mechanism as the demo's own odrNotify (a pre-filled
  // WhatsApp compose window, no message actually sent by this app).
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const phoneByEmpCode = new Map((employees || []).map((e) => [e.employeeId, e.contactNumber]));
  const withPhone = items.map((r) => Object.assign({}, r, { empPhone: normalizePhone(phoneByEmpCode.get(r.empCode) || '') || null }));
  res.json({ ok: true, items: withPhone });
});
router.post('/outdoor-requests/:id/decide', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor', { write: true });
  if (!access) return;
  const { decision, approvedFrom, approvedTo, remark } = req.body || {};
  const result = await outdoorRequestService.decideRequest(req.params.id, decision, { approvedFrom, approvedTo, remark, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.get('/outdoor-access', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor');
  if (!access) return;
  res.json({ ok: true, items: await outdoorAccessService.listRecords() });
});
router.post('/outdoor-access', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor', { write: true });
  if (!access) return;
  const { empCode, from, to, duty, place, ref } = req.body || {};
  const result = await outdoorAccessService.grantAccess({ empCode, from, to, duty, place, ref, by: req.hrUser.email });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/outdoor-access/bulk-grant', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor', { write: true });
  if (!access) return;
  const { empCodes, from, to, duty, place, ref } = req.body || {};
  const results = await outdoorAccessService.bulkGrantAccess({ empCodes: empCodes || [], from, to, duty, place, ref, by: req.hrUser.email });
  res.json({ ok: true, results });
});
router.post('/outdoor-access/:id/revoke', async (req, res) => {
  const access = await gateView(req, res, 'apOutdoor', { write: true });
  if (!access) return;
  const result = await outdoorAccessService.revokeAccess(req.params.id, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Comp-off ledger detail (apLeaveAssign) ----------------
router.get('/comp-off/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign');
  if (!access) return;
  res.json({ ok: true, ledger: await coLedgerService.buildLedger(req.params.empCode) });
});
// GAP FIX (direct instruction, 2026-12) - the HOD approve/reject action on
// one worked-hours/OT Comp-off credit (date is the credit's own earned
// date, not a request id - a credit has no separate id of its own).
router.post('/comp-off/:empCode/:date/decide', async (req, res) => {
  const access = await gateView(req, res, 'apLeaveAssign', { write: true });
  if (!access) return;
  const result = await coLedgerService.decideCoCredit(req.params.empCode, req.params.date, (req.body || {}).decision, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Overview (apOverview) ----------------
router.get('/overview', async (req, res) => {
  const access = await gateView(req, res, 'apOverview');
  if (!access) return;
  res.json({ ok: true, summary: await overviewService.todaySummary() });
});

// Setup status (2026-12, pilot-blocking task 3) - Owner/Full access only,
// same posture as apHods/apShifts/apLocations (not listed in any of the
// 3 restricted permissions' own view arrays in sectionAccessService.js).
router.get('/setup-status', async (req, res) => {
  const access = await gateView(req, res, 'apSetup');
  if (!access) return;
  res.json({ ok: true, status: await setupStatusService.todayStatus() });
});

// ---------------- Reports (apReports) ----------------
router.get('/reports/attendance', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const { empCode, from, to } = req.query;
  if (!empCode || !from || !to) return res.status(400).json({ ok: false, error: 'empCode, from, and to are required.' });
  res.json({ ok: true, report: await reportsService.employeeAttendanceReport(empCode, from, to) });
});

// Reports - Leave/WFH/Outdoor-Duty request report (2026-12, direct
// instruction). `scope` is resolved HERE, server-side, from the gated
// access result - a HOD/restricted caller's `empCodes` filter (and the
// employee-picker list) is ALWAYS intersected with their own resolved
// team by reportsService itself; this route never trusts a client-sent
// "fullAccess"/"team" value.
function reportScopeFor(access, req) {
  return { fullAccess: Boolean(access.isOwner || access.permission === 'Full access'), hrEmail: req.hrUser && req.hrUser.email };
}
function parseEmpCodesParam(raw) {
  if (!raw) return [];
  return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
}
router.get('/reports/requests', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const { type, status, from, to } = req.query;
  const empCodes = parseEmpCodesParam(req.query.empCodes);
  const rows = await reportsService.listRequestReport({ type, status, empCodes, from, to }, reportScopeFor(access, req));
  res.json({ ok: true, items: rows });
});
router.get('/reports/requests/employees', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const scope = reportScopeFor(access, req);
  res.json({ ok: true, fullAccess: scope.fullAccess, employees: await reportsService.reportableEmployees(scope) });
});
router.get('/reports/requests/export', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const { type, status, from, to } = req.query;
  const empCodes = parseEmpCodesParam(req.query.empCodes);
  const rows = await reportsService.listRequestReport({ type, status, empCodes, from, to }, reportScopeFor(access, req));
  const csv = reportsService.requestReportCsv(rows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="request-report.csv"');
  res.send(csv);
});

// Reports - Attendance (Punch IN/OUT) report (2026-12, direct instruction).
// Access is DEPARTMENT-scoped for a non-full-access caller (explicitly
// different from the request-report's TEAM scoping above, per direct
// instruction - see reportsService.resolveHodDeptEmpCodes's own comment).
router.get('/reports/attendance-summary/employees', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const scope = reportScopeFor(access, req);
  res.json({ ok: true, fullAccess: scope.fullAccess, employees: await reportsService.attendanceReportEmployees(scope) });
});
router.get('/reports/attendance-summary/sites', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  res.json({ ok: true, sites: await reportsService.attendanceReportSites() });
});
function attendanceSummaryFilters(req) {
  const { department, site, from, to } = req.query;
  return { empCodes: parseEmpCodesParam(req.query.empCodes), department: department || 'All', site: site || 'All', from, to };
}
router.get('/reports/attendance-summary', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.attendanceReportData(filters, reportScopeFor(access, req));
  const dateList = attendanceEngine.dateRange(filters.from, filters.to);
  res.json({ ok: true, from: data.from, to: data.to, dateList, dailyRows: data.dailyRows, employees: data.employees });
});
router.get('/reports/attendance-summary/export', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.attendanceReportData(filters, reportScopeFor(access, req));
  const dateList = attendanceEngine.dateRange(filters.from, filters.to);
  const format = req.query.format === 'muster' ? 'muster' : 'daily';
  const filetype = req.query.filetype === 'xlsx' ? 'xlsx' : 'csv';
  if (filetype === 'xlsx') {
    const buf = format === 'muster'
      ? await reportsService.attendanceMusterXlsx(data.employees, dateList, data.from, data.to)
      : await reportsService.attendanceDailyDetailXlsx(data.dailyRows, data.from, data.to);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="attendance-' + format + '.xlsx"');
    return res.send(Buffer.from(buf));
  }
  const csv = format === 'muster' ? reportsService.attendanceMusterCsv(data.employees, dateList) : reportsService.attendanceDailyDetailCsv(data.dailyRows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="attendance-' + format + '.csv"');
  res.send(csv);
});

// Reports - Late/Grace/OT Phase 5 (ROADMAP C23, direct instruction) -
// new tabs (Late & Grace / Overtime / Working hours), server-route-
// backed exactly like Attendance Report above (never client-computed).
// Same filter shape + department-based HOD scoping (attendanceSummaryFilters/
// reportScopeFor, reused as-is - these 3 new reports share that exact
// filter plumbing with the Attendance Report, per direct instruction).
router.get('/reports/late-grace', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.lateGraceReportData(filters, reportScopeFor(access, req));
  res.json({ ok: true, from: data.from, to: data.to, dailyRows: data.dailyRows, employees: data.employees });
});
router.get('/reports/late-grace/export', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.lateGraceReportData(filters, reportScopeFor(access, req));
  const csv = reportsService.lateGraceReportCsv(data.dailyRows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="late-grace-report.csv"');
  res.send(csv);
});

router.get('/reports/overtime', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.overtimeReportData(filters, reportScopeFor(access, req));
  res.json({ ok: true, from: data.from, to: data.to, dailyRows: data.dailyRows, employees: data.employees });
});
router.get('/reports/overtime/export', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.overtimeReportData(filters, reportScopeFor(access, req));
  const csv = reportsService.overtimeReportCsv(data.dailyRows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="overtime-report.csv"');
  res.send(csv);
});

router.get('/reports/working-hours', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.workingHoursReportData(filters, reportScopeFor(access, req));
  res.json({ ok: true, from: data.from, to: data.to, dailyRows: data.dailyRows, employees: data.employees });
});
router.get('/reports/working-hours/export', async (req, res) => {
  const access = await gateView(req, res, 'apReports');
  if (!access) return;
  const filters = attendanceSummaryFilters(req);
  if (!filters.from || !filters.to) return res.status(400).json({ ok: false, error: 'from and to are required.' });
  const data = await reportsService.workingHoursReportData(filters, reportScopeFor(access, req));
  const csv = reportsService.workingHoursReportCsv(data.dailyRows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="working-hours-report.csv"');
  res.send(csv);
});

// ---------------- Audit Trail (apAudit) ----------------
router.get('/audit', async (req, res) => {
  const access = await gateView(req, res, 'apAudit');
  if (!access) return;
  // audit-outbox failed-count (item, 2026-12, direct instruction: "3 bar
  // fail hole HR console alert") - piggybacked onto this existing route
  // (same view, same gate) rather than a brand-new one. Best-effort -
  // apAuditOutboxService.countFailed() itself never throws (returns 0 if
  // SQL isn't configured/reachable), so this can never break the Audit
  // Trail view's own real data just because the outbox check had an issue.
  const apAuditOutboxService = require('./attendancePayroll/sql/apAuditOutboxService');
  res.json({
    ok: true,
    items: await auditTrailService.listCombinedAudit({
      group: req.query.group,
      from: req.query.from,
      to: req.query.to,
      user: req.query.user,
      action: req.query.action,
      empCode: req.query.empCode,
      limit: req.query.limit || 200
    }),
    outboxFailedCount: await apAuditOutboxService.countFailed().catch(() => 0)
  });
});
router.get('/audit-groups', async (req, res) => {
  const access = await gateView(req, res, 'apAudit');
  if (!access) return;
  res.json({ ok: true, items: await auditTrailService.listGroups() });
});

// ---------------- Salary Master (apSalary - Owner/Full access/Payroll
// only, server-side enforced - never reachable by Approvals only or View
// only, in any screen or API) ----------------
router.get('/salary/template', async (req, res) => {
  const access = await gateView(req, res, 'apSalary');
  if (!access) return;
  try {
    const buffer = await salaryFileService.buildTemplateWorkbookBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="salary-master-template.xlsx"');
    res.send(buffer);
  } catch (err) { res.status(500).json({ ok: false, error: 'Could not build the template.' }); }
});
router.post('/salary/import/preview', (req, res) => {
  salaryUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    const access = await gateView(req, res, 'apSalary', { write: true });
    if (!access) return;
    if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded.' });
    try {
      const rows = await salaryFileService.parseUploadedFile(req.file.buffer, req.file.originalname);
      const result = await salaryService.validateBatch(rows);
      res.json({ ok: true, fileName: req.file.originalname, summary: result.summary, rows: result.rows });
    } catch (err2) { res.status(400).json({ ok: false, error: 'Could not read that file.' }); }
  });
});
router.post('/salary/import/confirm', async (req, res) => {
  const access = await gateView(req, res, 'apSalary', { write: true });
  if (!access) return;
  const { rows, fileName } = req.body || {};
  if (!Array.isArray(rows)) return res.status(400).json({ ok: false, error: 'No rows to import.' });
  const result = await salaryService.importBatch(rows, req.hrUser.email, fileName || 'upload');
  res.json({ ok: true, summary: result.summary, rows: result.rows });
});
router.get('/salary/:empCode/history', async (req, res) => {
  const access = await gateView(req, res, 'apSalary');
  if (!access) return;
  res.json({ ok: true, items: await salaryService.listRevisionsDecrypted(req.params.empCode) });
});
router.post('/salary/:empCode', async (req, res) => {
  const access = await gateView(req, res, 'apSalary', { write: true });
  if (!access) return;
  const { gross, effectiveFrom, reason } = req.body || {};
  const result = await salaryService.addRevision({ empCode: req.params.empCode, gross, effectiveFrom, by: req.hrUser.email, reason, source: 'manual' });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Payroll Run (apPayroll) ----------------
router.get('/payroll/runs', async (req, res) => {
  const access = await gateView(req, res, 'apPayroll');
  if (!access) return;
  res.json({ ok: true, items: await payrollService.listRuns() });
});
router.get('/payroll/runs/:cycle', async (req, res) => {
  const access = await gateView(req, res, 'apPayroll');
  if (!access) return;
  res.json({ ok: true, run: await payrollService.getOrCreateRun(req.params.cycle) });
});
router.post('/payroll/runs/:cycle/steps/:step', async (req, res) => {
  const access = await gateView(req, res, 'apPayroll', { write: true });
  if (!access) return;
  const result = await payrollService.runStep(req.params.cycle, req.params.step, req.hrUser.email, req.body || {});
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.get('/payroll/runs/:cycle/export/:kind', async (req, res) => {
  const access = await gateView(req, res, 'apPayroll');
  if (!access) return;
  const result = await payrollService.buildExport(req.params.cycle, req.params.kind, req.hrUser.email);
  if (!result.ok) return res.status(400).json(result);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="' + result.filename + '"');
  res.send(result.csv);
});
router.get('/payroll/cycles', async (req, res) => {
  const access = await gateView(req, res, 'apPayroll');
  if (!access) return;
  res.json({ ok: true, current: payCycleService.currentCycleStartYmd(), next: payCycleService.nextCycleStartYmd() });
});

// WI Console "copy, don't rebuild" (Round 17) - PREVIEW ONLY, not yet
// linked from the live WI menu (see apConsoleBridgeService.js's own
// header for why: the console's own Save/Approve actions have no
// write-bridge yet, so mounting this as the live Attendance & Payroll
// destination before they exist would let an HR user click Save and see
// it "work" with nothing actually persisted). A console write-hook for
// setHod(clear)/setMgrAcc was built and reverted the same round (2026-12,
// direct instruction) - Department HOD is being redesigned as 100%
// auto-derived from Employee Data instead of a manually-edited overlay,
// so a manual clear/toggle write-hook no longer fits the design; see
// PROGRESS_REPORT.md for the full reasoning. Gated on ANY active
// section-access grant (not one specific view) - the console itself
// spans every view the user's own permission allows; per-view data
// scoping within the bridged payload itself (so an Approvals-only user's
// page source never even contains shift-rule/leave-ledger data they
// can't navigate to) is a known, documented Phase 2 gap, not done here.
const apConsoleBridgeService = require('./attendancePayroll/apConsoleBridgeService');
const assetVersions = require('./assetVersions');
const basePath = require('./basePath');
router.get('/console-preview', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  // Live-incident fix (2026-12): this page was served via a plain
  // res.sendFile, bypassing assetVersions.js's auto content-hash
  // versioning entirely - its own local static assets
  // (console-wi-theme.css, console-phase2-guard.js) carried a
  // hand-maintained "?v=1" that would never auto-update if either file
  // changed, exactly the class of stale-cache bug assetVersions.js
  // exists to prevent everywhere else. no-store so the document itself
  // is always refetched, same as server.js's own sendNoStore().
  res.set('Cache-Control', 'no-store, must-revalidate');
  // console-phase2-guard.js's own version is loaded via a JS `.src =`
  // property write (inline <script>), not an HTML attribute - invisible to
  // rewriteAssetVersions' attribute regex, same gap as the base-path fix
  // right above. Template the real content hash in before that regex runs.
  basePath.sendHtml(req, res, require('path').join(__dirname, 'views', 'attendance-payroll-console.html'), (html) => assetVersions.rewriteAssetVersions(
    html.replace('__CONSOLE_PHASE2_GUARD_V__', assetVersions.versionFor('attendx-demo/console-phase2-guard.js'))
  ));
});
// Console WRITE bridge (direct instruction, 2026-12 - "console = demo
// copy, apConsoleBridgeService + apConsoleBridgeWrite", superseding the
// Round 17 "preview only" note above). Static, generic logic (no
// per-request templating needed - see apConsoleBridgeWrite.js's own
// header) - gated the SAME way as console-engine.js (any active section-
// access grant), mirroring attendxRoutes.js's own
// `/bridge-write.js` -> `employeeAuthService.requireEmployeeAuth` pattern
// for the employee app's write bridge.
router.get('/console-bridge-write.js', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  res.sendFile(require('path').join(__dirname, '..', 'public', 'attendx-demo', 'apConsoleBridgeWrite.js'));
});
router.get('/console-engine.js', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  try {
    const result = await apConsoleBridgeService.buildTemplatedConsoleScript(req.hrUser.email);
    if (!result.ok) {
      res.status(403).set('Content-Type', 'application/javascript').send('document.body.innerHTML=' + JSON.stringify('<div style="padding:24px;font-family:sans-serif">' + result.error + '</div>') + ';');
      return;
    }
    res.set('Content-Type', 'application/javascript; charset=utf-8');
    res.set('Cache-Control', 'no-store'); // real, permission-scoped company data - never cached/shared
    res.send(result.script);
  } catch (err) {
    res.status(500).set('Content-Type', 'application/javascript').send('console.error(' + JSON.stringify('Console bridge failed to load: ' + err.message) + ');');
  }
});

// Console write-hook "refetch after create" (direct instruction, 2026-12 -
// structural fix for the local shadow-id mismatch found while building the
// Outdoor Duty write-hooks): odrApprove/odaGrant/assignLeave's own ORIGINAL
// demo-engine.js local mutation pushes a brand-new record with a throwaway
// client-generated id (Date.now()/Date.now()+Math.random()) that has no
// relationship to the real server id - a click on that exact new row (e.g.
// "Revoke now" right after approving) before a real refetch replaces it
// would send the server an id that was never real. apConsoleBridgeWrite.js
// calls this route right after such a write succeeds, scoped to the SAME
// empCodes already on the page, and swaps the named collection in wholesale
// - reusing apBridgeService's own build*() functions (the SAME ones
// apConsoleBridgeService already templates the page with) so there is only
// ONE place that ever maps a raw service record into the demo's own
// oda/ladj shape, never a second, drifting copy of that mapping in client JS.
const apBridge = require('./attendancePayroll/apBridgeService');
router.get('/console-refresh/:collection', async (req, res) => {
  const collection = req.params.collection;
  const empCodes = String(req.query.empCodes || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (collection === 'oda') {
    const access = await gateView(req, res, 'apOutdoor');
    if (!access) return;
    const { oda } = await apBridge.buildOutdoor(empCodes);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, oda });
  }
  if (collection === 'ladj') {
    const access = await gateView(req, res, 'apLeaveAssign');
    if (!access) return;
    const ladj = await apBridge.buildLadj(empCodes);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, ladj });
  }
  // rv (C14 group 1, direct instruction) - the real, server-persisted
  // rule-version snapshot array, same shape apConsoleBridgeService already
  // templates the console page with (apBridge.buildRv()'s own {from,SH,
  // GRP,ASG,on,by} per version). Used both as this group's own "afterWrite
  // scoped refetch" (after saveShift/delShift/saveGrp/delGrp/setAssign/
  // bulkShift) and to re-sync RV whenever restore()'s own localStorage
  // merge would otherwise clobber it (see apConsoleBridgeWrite.js's own
  // wrapRestore). No empCodes scoping needed - unlike oda/ladj this isn't
  // filtered to one employee/department window at all.
  if (collection === 'rv') {
    const access = await gateView(req, res, 'apShifts');
    if (!access) return;
    const rv = await apBridge.buildRv();
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, rv });
  }
  // hol (C14 group 2) - the real holiday master, same apBridge.buildHolidays()
  // the employee app's own templating already uses - this group's own
  // "afterWrite scoped refetch" for addHol/delHol/renHol/typHol.
  if (collection === 'hol') {
    const access = await gateView(req, res, 'apHolidays');
    if (!access) return;
    const { hol, holt } = await apBridge.buildHolidays();
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, hol, holt });
  }
  // sites (C14 group 3) - the real office locations (officeLocationService),
  // same apBridge.buildSites() the employee app's own templating already
  // uses - this group's own "afterWrite scoped refetch" for addSite/
  // delSite/setSite/setRad/pinHere, and part of the restore()-clobber guard.
  if (collection === 'sites') {
    const access = await gateView(req, res, 'apLocations');
    if (!access) return;
    const sites = await apBridge.buildSites();
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, sites });
  }
  res.status(400).json({ ok: false, error: 'Unknown collection' });
});

// LOCAL STORE RESET - live route (item C2, 2026-12, direct instruction: "a
// live-route command, not a side script"). Same underlying
// localStoreResetService.resetLocalStore() the CLI script (scripts/ap-
// reset-transactional.js) already uses and this project's own test suite
// already proves correct (check-attendance-payroll-reset-transactional.js)
// - same safety guards (AP_LOCAL_STORE required, AP_KV_SQL_ENABLED refused,
// Owner-only, dry-run by default, full backup written before any real
// reset) - just reachable over HTTP instead of a terminal command, so the
// owner can clear their own local test punches/leaves/etc. between manual
// test passes without leaving the app.
router.get('/local-store/reset', async (req, res) => {
  const access = await gateOrReject(req, res);
  if (!access) return;
  if (!access.isOwner) return res.status(403).json({ error: 'Owner only' });
  if (!apStore.isLocalStoreEnabled()) return res.status(400).json({ ok: false, error: 'Refusing: AP_LOCAL_STORE=1 is not set - this route only ever resets the LOCAL dev file store, never production Redis.' });
  if (apStore.isKvSqlEnabled()) return res.status(400).json({ ok: false, error: 'Refusing: AP_KV_SQL_ENABLED=1 is set - the "local" store is routed through SQL test_ap_kv/test_ap_sets tables, not store.json; use docs/attendance-payroll/sql/000_drop_test_ap_tables.sql instead.' });
  const path = require('path');
  const localStoreResetService = require('./attendancePayroll/localStoreResetService');
  const storePath = apStore.getLocalStorePath();
  const backupDir = path.dirname(storePath);
  const calibrationCsvPath = process.env.AP_CALIBRATION_CSV_PATH || path.join(backupDir, 'calibration.csv');
  const yes = req.query.confirm === 'yes';
  const result = localStoreResetService.resetLocalStore({ storePath, calibrationCsvPath, backupDir, dryRun: !yes });
  res.json({
    ok: true, dryRun: result.dryRun,
    wouldClear: { valueKeys: result.plan.clearValueKeys, setKeys: result.plan.clearSetKeys },
    kept: { valueKeys: result.plan.keepValueKeys, setKeys: result.plan.keepSetKeys },
    backupPath: result.backupPath, calibrationCleared: result.calibrationCleared,
    note: result.dryRun ? 'Dry run - nothing was deleted. Re-open this URL with ?confirm=yes to actually reset.' : 'Reset complete - a full backup was written first. Config (rule versions, holidays, policy, section access, departments) was never touched.'
  });
});

module.exports = router;
