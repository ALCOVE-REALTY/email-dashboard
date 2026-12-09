// Attendance & Payroll (WI) - Phase 5: Reports (handover §4 hub tile -
// "Attendance, punch audit, exports"). Thin wrapper over
// attendanceEngine's own evalRange/summ for a given employee + date
// range - the punch audit itself is served by the existing
// /api/attendance/punches route (built in Phase 3, surfaced in the UI
// now).
//
// Request report (2026-12, direct instruction - WI console V.reports
// ported 1:1 from the demo source, docs/attendance-payroll/
// WI_Attendance_Payroll_Console.html): a unified Leave/WFH/Outdoor-Duty
// request listing with type/status/employee/date filters and CSV export
// - net-new, the real app had no leave/WFH/outdoor-duty REQUEST report at
// all before this (only the single-employee attendance report above).
//
// Permission/team scoping - the demo's Reports page is role-based (HR
// sees everyone, a manager/HOD sees only myTeam()); the real app has no
// server-side "HOD" concept at all, only per-email section-access grants
// (sectionAccessService). Per direct instruction, "HOD" here means:
// resolve the logged-in HR user's own login email directly against a
// real Employee_Master record (email or emailPersonal - the SAME direct-
// match approach employeeService.findOwnerEmployeeRecord's own comment
// flags as "never generally safe", since a shared/role mailbox can
// coincide with a different employee's own listed email - accepted here,
// same as there, because the failure direction is the SAFE one: an
// unresolvable email simply sees an EMPTY team, never everyone), then
// hodService.teamOf(employeeId) (2026-12 employee-wise HOD redesign -
// every active employee whose own Employee Data "HOD-1 ID" is them,
// never a whole department). Owner/Full access always sees everyone
// regardless - never team-restricted. The caller (the route handler)
// resolves `scope = { fullAccess, hrEmail }` from sectionAccessService's
// own resolveAccess() result; this module only ever trusts fullAccess
// when it is explicitly true, never a client-sent flag.
const attendanceEngine = require('./attendanceEngine');
const ruleVersionEngine = require('./ruleVersionEngine');
const employeeService = require('./../employeeService');
const leaveRequestService = require('./leaveRequestService');
const outdoorRequestService = require('./outdoorRequestService');
const leaveService = require('./leaveService');
const hodService = require('./hodService');

async function employeeAttendanceReport(empCode, from, to) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  const days = await attendanceEngine.evalRange(empCode, from, to);
  const policy = await ruleVersionEngine.policyOf(empCode, to);
  const summary = attendanceEngine.summ(empCode, days, policy);
  return { empCode, empName: emp ? emp.name : empCode, from, to, days, summary };
}

const REQUEST_TYPE_LABELS = { LeaveApply: 'Leave', WFHApply: 'WFH', ODApply: 'Outdoor Duty' };

function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(headers, rows) {
  return [headers.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

// Resolves which employee codes a non-full-access caller's Reports view
// is restricted to: every real ACTIVE employee whose own Employee Data
// "HOD-1 ID" is them (hodService.teamOf, 2026-12 employee-wise HOD
// redesign - never a whole department), matching the demo's own
// myTeam() (e.id!==id). An email that doesn't resolve to any employee,
// or an employee no one reports to, gets an EMPTY team (the restrictive
// default - this is deliberately never "everyone").
async function resolveHodTeamEmpCodes(hrEmail) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const normalized = String(hrEmail || '').trim().toLowerCase();
  if (!normalized) return [];
  const me = (employees || []).find((e) =>
    (e.email && e.email.toLowerCase() === normalized) || (e.emailPersonal && e.emailPersonal.toLowerCase() === normalized));
  if (!me) return [];
  const team = await hodService.teamOf(me.employeeId);
  return team.map((e) => e.employeeId);
}

// The employees a Reports caller is allowed to pick from in the
// employee-filter picker - same team-scoping rule as the report rows
// themselves (never a looser list client-side than what the report API
// will actually honor).
async function reportableEmployees(scope) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const active = (employees || []).filter((e) => e.status === 'ACTIVE');
  let list = active;
  if (!scope || !scope.fullAccess) {
    const team = new Set(await resolveHodTeamEmpCodes(scope && scope.hrEmail));
    list = active.filter((e) => team.has(e.employeeId));
  }
  return list.map((e) => ({ employeeId: e.employeeId, name: e.name, department: e.department }));
}

// Builds the full, unfiltered merged row list (Leave/WFH applications +
// Outdoor Duty requests) in the demo's own repReq() shape - Outdoor Duty
// records NEVER enter this via allReq()'s own approval/pending list (ODR
// is decided on the HR Desk's own outdoor-requests route, not here) -
// this is purely a read-only report merge.
// Current real status for a request row's own empCode (2026-12, direct
// instruction - "Active data" source rule, point 4: an exited employee's
// own past requests stay in the report, never deleted, tagged with their
// CURRENT real status - never a status snapshot taken at request time).
// Blank/unresolvable (employee no longer in Employee Data at all) reads
// as 'INACTIVE' too - never silently blank, since that would read as
// "currently active" by omission.
function buildEmpStatusMap(employees) {
  const map = new Map();
  (employees || []).forEach((e) => map.set(e.employeeId, e.status || 'INACTIVE'));
  return map;
}

async function buildRequestRows() {
  const [leaveRecords, odrRecords, leaveTypes, employeeData] = await Promise.all([
    leaveRequestService.listRecords(),
    outdoorRequestService.listRecords(),
    leaveService.listLeaveTypes(),
    employeeService.getEmployeeData().catch(() => ({ employees: [] }))
  ]);
  const ltName = {};
  (leaveTypes || []).forEach((t) => { ltName[t.code] = t.name; });
  const empStatus = buildEmpStatusMap(employeeData.employees);
  const statusOf = (empCode) => empStatus.get(empCode) || 'INACTIVE';

  const leaveRows = leaveRecords.map((l) => ({
    type: l.type === 'WFH' ? 'WFHApply' : 'LeaveApply',
    label: (ltName[l.type] || l.type) + (l.session && l.session !== 'full' ? ' (½ day)' : ''),
    empCode: l.empCode, empName: l.empName, empStatus: statusOf(l.empCode), from: l.from, to: l.to, days: l.days,
    status: l.status, reason: l.reason || '', appliedOn: l.appliedAt,
    trail: (l.trail || []).map((t) => ({ s: t.s, at: t.at, by: t.by }))
  }));

  const odrRows = odrRecords.map((r) => {
    const approvedDiffers = r.status === 'Approved' && (r.apFrom !== r.from || r.apTo !== r.to);
    let reason = (r.place || '') + ' — ' + (r.reason || '');
    if (approvedDiffers) reason += ' (approved ' + r.apFrom + ' – ' + r.apTo + ')';
    if (r.remark) reason += ' · HR: ' + r.remark;
    const trail = [{ s: 'Requested', at: r.reqOn, by: r.empName }];
    if (r.by) trail.push({ s: r.status, at: r.on, by: r.by });
    return {
      type: 'ODApply', label: 'Outdoor Duty · ' + (r.duty || ''),
      empCode: r.empCode, empName: r.empName, empStatus: statusOf(r.empCode), from: r.from, to: r.to, days: null,
      status: r.status, reason, appliedOn: r.reqOn, trail
    };
  });

  return leaveRows.concat(odrRows).sort((a, b) => (b.appliedOn || 0) - (a.appliedOn || 0));
}

// `filters`: { type, status, empCodes: string[], from, to } (all optional
// - an unset/'All' type or status is no-op, an empty/missing empCodes is
// "every employee the caller is allowed to see"). `scope`: { fullAccess,
// hrEmail } - resolved by the route from sectionAccessService, never
// trusted from the request body/query directly. Date range is an overlap
// check (request.to >= from AND request.from <= to), same as the demo.
async function listRequestReport(filters, scope) {
  const { type, status, empCodes, from, to } = filters || {};
  let rows = await buildRequestRows();

  // Server-side team enforcement - never trusts a client-sent empCodes
  // list alone for a non-full-access caller; a HOD-submitted id outside
  // their own resolved team is silently excluded here, regardless of
  // what empCodes itself asks for.
  if (!scope || !scope.fullAccess) {
    const team = new Set(await resolveHodTeamEmpCodes(scope && scope.hrEmail));
    rows = rows.filter((r) => team.has(r.empCode));
  }

  if (type && type !== 'All') rows = rows.filter((r) => r.type === type);
  if (status && status !== 'All') rows = rows.filter((r) => r.status === status);
  if (Array.isArray(empCodes) && empCodes.length) {
    const want = new Set(empCodes);
    rows = rows.filter((r) => want.has(r.empCode));
  }
  if (from) rows = rows.filter((r) => r.to >= from);
  if (to) rows = rows.filter((r) => r.from <= to);

  return rows;
}

function requestReportCsv(rows) {
  const headers = ['Type', 'Employee Code', 'Employee Name', 'Employee Status', 'From', 'To', 'Days', 'Status', 'Reason', 'Applied On'];
  const body = rows.map((r) => [
    REQUEST_TYPE_LABELS[r.type] || r.type, r.empCode, r.empName, r.empStatus || '', r.from, r.to,
    r.days == null ? '' : r.days, r.status, r.reason, r.appliedOn ? new Date(r.appliedOn).toISOString() : ''
  ]);
  return toCsv(headers, body);
}

module.exports = {
  employeeAttendanceReport, listRequestReport, requestReportCsv,
  reportableEmployees, resolveHodTeamEmpCodes, REQUEST_TYPE_LABELS
};
