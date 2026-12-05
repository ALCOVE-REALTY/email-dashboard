// AttendX (handover §7) - the employee/manager-facing app, a SEPARATE
// surface from WI's own hrAuth-gated /api/workforce (regular employees
// have no HR login at all - see employeeAuthService.js's own header).
// Mounted bare at /api/attendx/* in server.js (no hrAuth.requireHrAuth -
// this is public, gated per-route below instead, same shape
// interviewPublicRoutes.js already uses for its own no-HR-login surface).
const express = require('express');
const router = express.Router();
const employeeAuthService = require('./attendancePayroll/employeeAuthService');
const punchService = require('./attendancePayroll/punchService');
const leaveService = require('./attendancePayroll/leaveService');
const leaveRequestService = require('./attendancePayroll/leaveRequestService');
const outdoorRequestService = require('./attendancePayroll/outdoorRequestService');
const coLedgerService = require('./attendancePayroll/coLedgerService');
const payrollService = require('./attendancePayroll/payrollService');
const payCycleService = require('./attendancePayroll/payCycleService');
const reportsService = require('./attendancePayroll/reportsService');
const apHolidaysService = require('./attendancePayroll/apHolidaysService');

router.post('/auth/request-otp', async (req, res) => {
  const result = await employeeAuthService.requestOtp((req.body || {}).phone);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

router.get('/auth/otp-send-status', async (req, res) => {
  const result = await employeeAuthService.getOtpSendStatus(req.query.phone);
  res.json(result);
});

router.post('/auth/verify-otp', async (req, res) => {
  const { phone, code, deviceId } = req.body || {};
  const result = await employeeAuthService.verifyOtp({ phone, code, deviceId });
  if (!result.ok) return res.status(400).json(result);
  await employeeAuthService.issueSession(req, res, { empCode: result.empCode, deviceId });
  res.json({ ok: true });
});

router.post('/auth/verify-one-time-code', async (req, res) => {
  const { code, deviceId } = req.body || {};
  const result = await employeeAuthService.verifyOneTimeCode({ code, deviceId });
  if (!result.ok) return res.status(400).json(result);
  await employeeAuthService.issueSession(req, res, { empCode: result.empCode, deviceId });
  res.json({ ok: true });
});

router.post('/auth/logout', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const result = await employeeAuthService.logout(req, res);
  res.json(result);
});

router.get('/me', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const emp = await employeeAuthService.findEmployeeByCode(req.apEmployee.empCode);
  if (!emp) return res.status(404).json({ error: 'Employee not found.' });
  res.json({ ok: true, empCode: emp.employeeId, name: emp.name, department: emp.department, designation: emp.designation });
});

router.get('/punch/status', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const state = await punchService.todayState(req.apEmployee.empCode);
  res.json({ ok: true, state });
});

router.get('/punch/history', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const rows = await punchService.listForEmployee(req.apEmployee.empCode, { limit: 30 });
  res.json({ ok: true, items: rows });
});

// The one punch endpoint - server time, server-side face re-verify, no
// image stored, no edit/delete endpoint exists anywhere for any role.
router.post('/punch', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { type, lat, lng, accuracyM, faceDescriptor, livenessPassed, clientTimestamp } = req.body || {};
  const result = await punchService.recordPunch({ empCode: req.apEmployee.empCode, type, lat, lng, accuracyM, faceDescriptor, livenessPassed, clientTimestamp });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Attendance / Att. Card (own records only - mirrors
// reportsService's admin report, scoped to req.apEmployee.empCode, never
// an arbitrary empCode from the client) - both the Attendance screen's
// day list and the Att. Card screen render from this SAME report, never
// two separate computations of the same thing ----------------
function currentCycleRange(now) {
  now = now || new Date();
  const from = payCycleService.ymd(payCycleService.cycleStartForDate(now));
  const cycleEnd = payCycleService.ymd(payCycleService.cycleEndForDate(now));
  const today = payCycleService.ymd(now);
  const to = cycleEnd > today ? today : cycleEnd; // never report into the future
  return { from, to };
}
router.get('/attendance-days', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { from, to } = currentCycleRange();
  try {
    const report = await reportsService.employeeAttendanceReport(req.apEmployee.empCode, from, to);
    res.json({ ok: true, report });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your attendance for this cycle.' });
  }
});

// ---------------- My Analytics - current cycle vs the previous one, plus
// simple averages the shared attendanceEngine/summ doesn't itself expose
// (avgIn/avgH) - computed HERE, at the route level, from the already-
// returned `days` array, never inside the shared engine (kept additive-
// only there - see attendanceEngine.js's own comment on this task's one
// engine change, inM/outM/shiftCode) ----------------
function avgInAndHours(days) {
  const withIn = days.filter((d) => d.inM != null);
  const withHours = days.filter((d) => d.work > 0);
  const avgIn = withIn.length ? Math.round(withIn.reduce((a, d) => a + d.inM, 0) / withIn.length) : null;
  const avgH = withHours.length ? withHours.reduce((a, d) => a + d.work, 0) / withHours.length : 0;
  return { avgIn, avgH };
}
router.get('/analytics', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const now = new Date();
  const cur = currentCycleRange(now);
  const prevCycleDate = new Date(payCycleService.cycleStartForDate(now).getTime() - 24 * 60 * 60 * 1000); // one day before this cycle's own start = inside the PREVIOUS cycle
  const prev = currentCycleRange(prevCycleDate);
  try {
    const [curReport, prevReport] = await Promise.all([
      reportsService.employeeAttendanceReport(req.apEmployee.empCode, cur.from, cur.to),
      reportsService.employeeAttendanceReport(req.apEmployee.empCode, prev.from, prev.to)
    ]);
    res.json({
      ok: true,
      current: Object.assign({}, curReport, { derived: avgInAndHours(curReport.days) }),
      previous: Object.assign({}, prevReport, { derived: avgInAndHours(prevReport.days) })
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your analytics for this cycle.' });
  }
});

// ---------------- Holidays (read-only here - the single master is owned
// and edited from WI's own Attendance & Payroll -> Holidays page) ----------------
router.get('/holidays', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await apHolidaysService.listHolidays() });
});

// ---------------- Leave / WFH - handover §7 ("apply for leave/WFH") ----------------
router.get('/leave-types', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await leaveService.listLeaveTypes() });
});
router.get('/leave-balances', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const balances = await leaveService.balancesFor(req.apEmployee.empCode);
  balances.CO = await coLedgerService.availableBalance(req.apEmployee.empCode);
  res.json({ ok: true, balances });
});
router.get('/leave-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await leaveRequestService.listForEmployee(req.apEmployee.empCode) });
});
router.post('/leave-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { type, session, from, to, reason, workPlan } = req.body || {};
  const result = await leaveRequestService.createRequest({ empCode: req.apEmployee.empCode, type, session, from, to, reason, workPlan, by: req.apEmployee.empCode });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Outdoor duty requests ----------------
router.get('/outdoor-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const all = await outdoorRequestService.listRecords();
  res.json({ ok: true, items: all.filter((r) => r.empCode === req.apEmployee.empCode) });
});
router.post('/outdoor-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { from, to, duty, place, reason } = req.body || {};
  const result = await outdoorRequestService.createRequest({ empCode: req.apEmployee.empCode, from, to, duty, place, reason, by: req.apEmployee.empCode });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Payslip (handover's own rule: an employee sees ONLY
// their own, never a report/list of others - no empCode is ever accepted
// from the client, only req.apEmployee.empCode) ----------------
router.get('/payslip', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const cycle = req.query.cycle || payCycleService.currentCycleStartYmd();
  const cycleEnd = payCycleService.ymd(payCycleService.cycleEndForDate(cycle));
  try {
    // Same eligibility this employee would need for the real Payroll Run
    // to include them (ruleVersionEngine.policyOf + a salary revision) -
    // checked here too, since this on-demand endpoint bypasses
    // payrollService.eligibleEmployeeCodes entirely. Without this, an
    // unassigned employee's every day evaluates to 'NA' (not Absent), so
    // the LOP formula would silently show zero deductions - a real gross
    // number with no attendance behind it, never shown to anyone.
    const ruleVersionEngine = require('./attendancePayroll/ruleVersionEngine');
    const salaryService = require('./attendancePayroll/salaryService');
    const [policy, gross] = await Promise.all([
      ruleVersionEngine.policyOf(req.apEmployee.empCode, cycleEnd),
      salaryService.grossInForce(req.apEmployee.empCode, cycle)
    ]);
    if (!policy || gross == null) return res.status(400).json({ ok: false, error: 'Your payroll setup for this cycle is not complete yet. Contact HR.' });
    const payslip = await payrollService.computeOneEmployeePayroll(req.apEmployee.empCode, cycle, cycleEnd);
    res.json({ ok: true, cycle, payslip });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not compute your payslip for this cycle.' });
  }
});

module.exports = router;
