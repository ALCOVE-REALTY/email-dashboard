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
const punchService = require('./punchService');
const payCycleService = require('./payCycleService');

async function employeeAttendanceReport(empCode, from, to) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  const days = await attendanceEngine.evalRange(empCode, from, to);
  const policy = await ruleVersionEngine.policyOf(empCode, to);
  const summary = attendanceEngine.summ(empCode, days, policy);
  return { empCode, empName: emp ? emp.name : empCode, from, to, days, summary };
}

// Attendance (Punch IN/OUT) report (2026-12, direct instruction) - a new
// Reports type, distinct from the single-employee employeeAttendanceReport
// above (kept as-is, untouched). One real engine call per employee per
// date (evalRange/summ, exactly hubohu - no separate calculation) feeds
// BOTH output formats the owner asked for: "Daily detail" is a flat row
// per (employee, date); "Monthly muster" is the SAME per-employee `days`
// array pivoted into one column per date - never a second computation.

const STATUS_LABELS = { P: 'Present', HD: 'Half day', A: 'Absent', MP: 'Absent (missing punch)', WFH: 'WFH', H: 'Holiday', WO: 'Weekly off', NA: 'Not applicable' };

// OD (Outdoor Duty) is deliberately NOT a new day-status (direct
// instruction, 2026-12) - a day worked from an outdoor-duty punch is
// still status 'P' internally (counted in Present for payroll/summ), and
// is ONLY ever shown as "OD" in the Monthly Muster's per-date cell / as
// "Outdoor duty" in the Daily Detail's own Punch site column - never a
// change to evalDay/summ's real output.
function statusLabelFor(status, lt, ltName) {
  if (status === 'L') return lt === 'CO' ? 'Comp-off' : 'Leave (' + (ltName[lt] || lt) + ')';
  return STATUS_LABELS[status] || status;
}
// The Monthly Muster's single-letter/code per date cell - same OD
// override rule as statusLabelFor, applied to the short code instead.
function musterCode(status, lt, isOutdoor) {
  if (status === 'P' && isOutdoor) return 'OD';
  if (status === 'L') return lt === 'CO' ? 'CO' : 'L';
  return status;
}

function fmtHHMM(mins) {
  if (mins == null) return '';
  const total = Math.round(mins) % 1440;
  const h = Math.floor(((total % 1440) + 1440) % 1440 / 60), m = Math.floor((((total % 1440) + 1440) % 1440) % 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

// Department-based HOD scoping for THIS report only (direct instruction,
// 2026-12 - "HOD shudhu nijer department", explicitly DIFFERENT from the
// existing request-report's TEAM-based scoping above (resolveHodTeamEmpCodes,
// direct-reports only) - never conflated with it. Same safe-failure-
// direction convention: an unresolvable email or an employee with no
// department gets an EMPTY set, never "everyone". Department comparison
// is normalized (employeeService.normalizeKey / the standing
// "normalize before comparing people/HR-sheet values" rule), via each
// department - computed FRESH via employeeService.normalizeKey, never
// read from a possibly-absent precomputed `departmentKey` (a real parsed
// row has one, but a test fixture or any other employee-shaped object may
// not - per this repo's own standing "normalize before comparing" rule).
async function resolveHodDeptEmpCodes(hrEmail) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const normalized = String(hrEmail || '').trim().toLowerCase();
  if (!normalized) return [];
  const me = (employees || []).find((e) =>
    (e.email && e.email.toLowerCase() === normalized) || (e.emailPersonal && e.emailPersonal.toLowerCase() === normalized));
  const myDeptKey = me && employeeService.normalizeKey(me.department);
  if (!myDeptKey) return [];
  return (employees || []).filter((e) => employeeService.normalizeKey(e.department) === myDeptKey).map((e) => e.employeeId);
}

// The employee-picker list for THIS report - department-scoped (not
// team-scoped) for a non-full-access caller, per the access rule above.
async function attendanceReportEmployees(scope) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const active = (employees || []).filter((e) => e.status === 'ACTIVE');
  let list = active;
  if (!scope || !scope.fullAccess) {
    const dept = new Set(await resolveHodDeptEmpCodes(scope && scope.hrEmail));
    list = active.filter((e) => dept.has(e.employeeId));
  }
  return list.map((e) => ({ employeeId: e.employeeId, name: e.name, department: e.department }));
}

// Every real site value seen in real punch data, for the Site filter's
// own dropdown - naturally includes "Home (WFH)"/"Outdoor duty" alongside
// real office names, since punchService.resolveMode already resolves
// those exact strings onto every punch record's own `site` field.
async function attendanceReportSites() {
  const all = await punchService.listRecords();
  return [...new Set(all.map((p) => p.site).filter(Boolean))].sort();
}

// `filters`: { empCodes: string[], department: string|'All' (only ever
// applied for a fullAccess caller - a non-fullAccess caller is already
// pinned to their own single department by resolveHodDeptEmpCodes), site:
// string|'All', from, to }. `scope`: { fullAccess, hrEmail }, resolved by
// the route exactly like the existing request-report's reportScopeFor.
async function attendanceReportData(filters, scope) {
  const { empCodes, department, site, from, to } = filters || {};
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const empByCode = new Map((employees || []).map((e) => [e.employeeId, e]));

  let allowed = (employees || []).filter((e) => e.status === 'ACTIVE');
  if (!scope || !scope.fullAccess) {
    const dept = new Set(await resolveHodDeptEmpCodes(scope && scope.hrEmail));
    allowed = allowed.filter((e) => dept.has(e.employeeId));
  } else if (department && department !== 'All') {
    const deptKey = employeeService.normalizeKey(department);
    allowed = allowed.filter((e) => employeeService.normalizeKey(e.department) === deptKey);
  }
  if (Array.isArray(empCodes) && empCodes.length) {
    const want = new Set(empCodes);
    allowed = allowed.filter((e) => want.has(e.employeeId));
  }

  const leaveTypes = await leaveService.listLeaveTypes();
  const ltName = {};
  (leaveTypes || []).forEach((t) => { ltName[t.code] = t.name; });

  // One pass over every real punch in range, grouped by empCode|shiftDate -
  // the representative punch for a day's display is its first IN (or, for
  // a day with no IN at all, its earliest punch of any type).
  const allPunches = (await punchService.listRecords()).filter((p) => p.shiftDate >= from && p.shiftDate <= to);
  const punchByDay = new Map();
  allPunches.sort((a, b) => a.serverTs - b.serverTs).forEach((p) => {
    const key = p.empCode + '|' + p.shiftDate;
    const existing = punchByDay.get(key);
    if (!existing || (existing.type !== 'IN' && p.type === 'IN')) punchByDay.set(key, p);
  });

  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): fetch
  // the rule-version list and every leave request ONCE for this whole
  // report (same reasoning as allPunches just above, which this report
  // already fetched once) and thread them through every evalRange/
  // policyOf call below instead of each of the next (employees × days)
  // calls re-scanning the whole rule-version/leave-request tables for
  // itself - confirmed to turn ~20,000 real-SQL round-trips into ~6 for
  // a 50-employee, 30-day report. Behavior/numbers are unchanged - only
  // the data source (in-memory vs. a fresh store fetch) differs.
  const allRuleVersions = await ruleVersionEngine.listVersions();
  const allLeaveRequests = await leaveRequestService.listRecords();
  const prefetch = { punches: allPunches, leaveRequests: allLeaveRequests, ruleVersions: allRuleVersions };

  const employeesOut = [];
  for (const emp of allowed) {
    const days = await attendanceEngine.evalRange(emp.employeeId, from, to, prefetch);
    const policy = await ruleVersionEngine.policyOf(emp.employeeId, to, allRuleVersions);
    const summary = attendanceEngine.summ(emp.employeeId, days, policy);
    let odCount = 0;
    days.forEach((d) => {
      const punch = punchByDay.get(emp.employeeId + '|' + d.date);
      d.punchSite = punch ? punch.site : null;
      d.punchMode = punch ? punch.mode : null;
      d.faceFlag = punch ? (punch.face && punch.face.spoofSuspected ? 'under review' : 'ok') : null;
      d.isOutdoor = d.status === 'P' && d.punchMode === 'OUTDOOR';
      if (d.isOutdoor) odCount++;
      // Early-out anchor (2026-12, docs/attendance-payroll/PLAN_late_grace_ot.md) -
      // a FLEXI shift's early-out should be measured against the required
      // completion time (reqOut), not the fixed shift end; FIXED shifts are
      // unchanged (shiftEndMin).
      const earlyAnchor = d.shiftType === 'FLEXI' && d.reqOut != null ? d.reqOut : d.shiftEndMin;
      d.earlyMin = (d.outM != null && earlyAnchor != null && d.outM < earlyAnchor) ? Math.round(earlyAnchor - d.outM) : 0;
      d.statusLabel = statusLabelFor(d.status, d.lt, ltName);
      d.musterCode = musterCode(d.status, d.lt, d.isOutdoor);
    });
    const totalWorkedHrs = Math.round(days.reduce((a, d) => a + (d.work || 0), 0) * 100) / 100;
    employeesOut.push({ empCode: emp.employeeId, empName: emp.name, department: emp.department || '', days, summary, odCount, totalWorkedHrs });
  }

  // Site filter (direct instruction) applies to the DAILY DETAIL rows
  // only (a day with no matching site is dropped from that employee's own
  // day list) - never used to exclude a whole employee from the report,
  // since Monthly Muster still needs that employee's FULL set of days for
  // correct totals.
  let flatRows = [];
  employeesOut.forEach((e) => {
    e.days.forEach((d) => {
      if (site && site !== 'All' && d.punchSite !== site) return;
      flatRows.push({
        empCode: e.empCode, empName: e.empName, department: e.department, date: d.date,
        shiftCode: d.shiftCode || '', firstIn: fmtHHMM(d.inM), lastOut: fmtHHMM(d.outM),
        workedHrs: Math.round((d.work || 0) * 100) / 100, lateMin: d.lateMin || 0, earlyMin: d.earlyMin,
        status: d.statusLabel, punchSite: d.punchSite || '', faceFlag: d.faceFlag || ''
      });
    });
  });

  return { from, to, employees: employeesOut, dailyRows: flatRows };
}

function attendanceDailyDetailCsv(dailyRows) {
  const headers = ['Employee Code', 'Name', 'Department', 'Date', 'Shift', 'First IN', 'Last OUT', 'Worked hrs', 'Late (min)', 'Early out (min)', 'Status', 'Punch site', 'Face flag'];
  const body = dailyRows.map((r) => [r.empCode, r.empName, r.department, r.date, r.shiftCode, r.firstIn, r.lastOut, r.workedHrs, r.lateMin, r.earlyMin, r.status, r.punchSite, r.faceFlag]);
  return toCsv(headers, body);
}

// Monthly Muster: one row per employee, one column per date (the per-date
// musterCode), trailing totals. `dateList` is every date in [from,to]
// (same dateRange the engine itself iterates) so every employee's row
// has one cell per date even on an OFF/holiday day.
function attendanceMusterCsv(employeesOut, dateList) {
  const headers = ['Employee Code', 'Name', 'Department'].concat(dateList).concat(['Present', 'Absent', 'Leave', 'WFH', 'OD', 'Late count', 'Total worked hrs']);
  const body = employeesOut.map((e) => {
    const byDate = new Map(e.days.map((d) => [d.date, d]));
    const dateCells = dateList.map((ds) => { const d = byDate.get(ds); return d ? d.musterCode : ''; });
    return [e.empCode, e.empName, e.department].concat(dateCells).concat([
      e.summary.P || 0, e.summary.A || 0, e.summary.L || 0, e.summary.WFH || 0, e.odCount || 0,
      e.summary.late || 0, e.totalWorkedHrs || 0
    ]);
  });
  return toCsv(headers, body);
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

// XLSX exports (.xlsx - free, already-used `exceljs` dependency, MIT
// licensed, no new library added) reuse the SAME {headers, body} shape
// the CSV builders above already compute - one source of rows, two
// output encodings, never a second calculation.
const { buildTableExcelBuffer } = require('../tableExcelReport');

async function attendanceDailyDetailXlsx(dailyRows, from, to) {
  const columns = ['Employee Code', 'Name', 'Department', 'Date', 'Shift', 'First IN', 'Last OUT', 'Worked hrs', 'Late (min)', 'Early out (min)', 'Status', 'Punch site', 'Face flag'];
  const rows = dailyRows.map((r) => [r.empCode, r.empName, r.department, r.date, r.shiftCode, r.firstIn, r.lastOut, r.workedHrs, r.lateMin, r.earlyMin, r.status, r.punchSite, r.faceFlag]);
  return buildTableExcelBuffer({ title: 'Attendance Report - Daily detail', subtitle: from + ' to ' + to, columns, rows });
}

async function attendanceMusterXlsx(employeesOut, dateList, from, to) {
  const columns = ['Employee Code', 'Name', 'Department'].concat(dateList).concat(['Present', 'Absent', 'Leave', 'WFH', 'OD', 'Late count', 'Total worked hrs']);
  const rows = employeesOut.map((e) => {
    const byDate = new Map(e.days.map((d) => [d.date, d]));
    const dateCells = dateList.map((ds) => { const d = byDate.get(ds); return d ? d.musterCode : ''; });
    return [e.empCode, e.empName, e.department].concat(dateCells).concat([
      e.summary.P || 0, e.summary.A || 0, e.summary.L || 0, e.summary.WFH || 0, e.odCount || 0,
      e.summary.late || 0, e.totalWorkedHrs || 0
    ]);
  });
  return buildTableExcelBuffer({ title: 'Attendance Report - Monthly muster', subtitle: from + ' to ' + to, columns, rows });
}

// Late/Grace/OT Phase 5 (ROADMAP C23, 2026-12, direct instruction) - new
// report tabs ("Late & Grace", "Overtime", "Working hours"), server-
// route-backed exactly like the Attendance Report above (never client-
// computed). Same department-based HOD scoping + N+1 prefetch
// convention as attendanceReportData (one real engine call per employee
// per date, one punches/leaveRequests/ruleVersions fetch for the whole
// report, never per-employee re-fetches) - factored into one shared
// helper so all three new reports (and attendanceReportData itself,
// left untouched to avoid an unrelated behavior-risk refactor of
// already-shipped code) never duplicate that scoping/prefetch logic.
async function scopedEmployeeDaysForReport(filters, scope) {
  const { empCodes, department, from, to } = filters || {};
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  let allowed = (employees || []).filter((e) => e.status === 'ACTIVE');
  if (!scope || !scope.fullAccess) {
    const dept = new Set(await resolveHodDeptEmpCodes(scope && scope.hrEmail));
    allowed = allowed.filter((e) => dept.has(e.employeeId));
  } else if (department && department !== 'All') {
    const deptKey = employeeService.normalizeKey(department);
    allowed = allowed.filter((e) => employeeService.normalizeKey(e.department) === deptKey);
  }
  if (Array.isArray(empCodes) && empCodes.length) {
    const want = new Set(empCodes);
    allowed = allowed.filter((e) => want.has(e.employeeId));
  }
  const allRuleVersions = await ruleVersionEngine.listVersions();
  const allLeaveRequests = await leaveRequestService.listRecords();
  const allPunches = (await punchService.listRecords()).filter((p) => p.shiftDate >= from && p.shiftDate <= to);
  const prefetch = { punches: allPunches, leaveRequests: allLeaveRequests, ruleVersions: allRuleVersions };
  const out = [];
  for (const emp of allowed) {
    const days = await attendanceEngine.evalRange(emp.employeeId, from, to, prefetch);
    const policy = await ruleVersionEngine.policyOf(emp.employeeId, to, allRuleVersions);
    const summary = attendanceEngine.summ(emp.employeeId, days, policy);
    out.push({ empCode: emp.employeeId, empName: emp.name, department: emp.department || '', days, summary });
  }
  return out;
}

// Late & Grace report - one row per (employee, day) where a late-window
// event actually happened (late, grace, or very-late) - an on-time day
// never appears, same "only show what's actionable" shape as the demo's
// own report tabs. `graceAttempts` is the LIVE cumulative cycle count
// evalDay already tracks (Phase 1/2's own counter) - not re-derived here.
async function lateGraceReportData(filters, scope) {
  const { from, to } = filters || {};
  const scoped = await scopedEmployeeDaysForReport(filters, scope);
  const flatRows = [];
  const employeesOut = scoped.map(({ empCode, empName, department, days, summary }) => {
    days.forEach((d) => {
      if (!d.late && !d.grace && !d.veryLate) return;
      flatRows.push({
        empCode, empName, department, date: d.date, shiftCode: d.shiftCode || '',
        firstIn: fmtHHMM(d.inM), lateMin: d.lateMin || 0,
        grace: Boolean(d.grace), graceAttempts: d.graceAttempts || 0,
        veryLate: Boolean(d.veryLate), lateMark: Boolean(d.lateMark),
        outcome: STATUS_LABELS[d.status] || d.status
      });
    });
    return {
      empCode, empName, department,
      lateDays: summary.late, lateMarks: summary.lateMarks,
      lateDed: summary.lateDed, graceUsed: summary.graceUsed
    };
  });
  return { from, to, employees: employeesOut, dailyRows: flatRows };
}
function lateGraceReportCsv(dailyRows) {
  const headers = ['Employee Code', 'Name', 'Department', 'Date', 'Shift', 'First IN', 'Late (min)', 'Grace used', 'Grace attempts (cycle)', 'Very late', 'Late mark', 'Outcome'];
  const rows = dailyRows.map((r) => [r.empCode, r.empName, r.department, r.date, r.shiftCode, r.firstIn, r.lateMin, r.grace ? 'Yes' : 'No', r.graceAttempts, r.veryLate ? 'Yes' : 'No', r.lateMark ? 'Yes' : 'No', r.outcome]);
  return toCsv(headers, rows);
}

// Overtime report - one row per day with OT > 0 (any shift type - HO/
// Sales/Site all compute OT now, Phase 1's own decoupling of OT
// computation from policy.otCO means a policy with otCO off still shows
// OT here, just never converts it to Comp-off, matching evalDay's own
// "report only" wording).
async function overtimeReportData(filters, scope) {
  const { from, to } = filters || {};
  const scoped = await scopedEmployeeDaysForReport(filters, scope);
  const flatRows = [];
  const employeesOut = scoped.map(({ empCode, empName, department, days, summary }) => {
    days.forEach((d) => {
      if (!(d.ot > 0)) return;
      flatRows.push({
        empCode, empName, department, date: d.date, shiftCode: d.shiftCode || '',
        lastOut: fmtHHMM(d.outM), otHrs: Math.round(d.ot * 100) / 100,
        coEarned: d.co || 0, coWhy: d.coWhy || ''
      });
    });
    return {
      empCode, empName, department,
      totalOtHrs: Math.round((summary.ot || 0) * 100) / 100,
      totalCoEarned: summary.co || 0
    };
  });
  return { from, to, employees: employeesOut, dailyRows: flatRows };
}
function overtimeReportCsv(dailyRows) {
  const headers = ['Employee Code', 'Name', 'Department', 'Date', 'Shift', 'Last OUT', 'OT hours', 'Comp-off earned', 'Why'];
  const rows = dailyRows.map((r) => [r.empCode, r.empName, r.department, r.date, r.shiftCode, r.lastOut, r.otHrs, r.coEarned, r.coWhy]);
  return toCsv(headers, rows);
}

// Working hours report - one row per day with actual worked hours > 0
// (present/half-day/MP-with-partial-work AND a worked off-day/holiday
// alike - any day the employee actually punched in/out with hours).
// `requiredOut` surfaces evalDay's own `reqOut` (never re-derived) -
// "met required hours" is read directly off the day's own status ('P'),
// never a second req-hours comparison against a separately-fetched
// shift record.
async function workingHoursReportData(filters, scope) {
  const { from, to } = filters || {};
  const scoped = await scopedEmployeeDaysForReport(filters, scope);
  const flatRows = [];
  const employeesOut = scoped.map(({ empCode, empName, department, days, summary }) => {
    let totalWorkedHrs = 0;
    days.forEach((d) => {
      if (!(d.work > 0)) return;
      totalWorkedHrs += d.work;
      flatRows.push({
        empCode, empName, department, date: d.date, shiftCode: d.shiftCode || '',
        firstIn: fmtHHMM(d.inM), lastOut: fmtHHMM(d.outM),
        workedHrs: Math.round(d.work * 100) / 100,
        requiredOut: d.reqOut != null ? fmtHHMM(d.reqOut) : '',
        status: STATUS_LABELS[d.status] || d.status,
        metRequired: d.status === 'P'
      });
    });
    totalWorkedHrs = Math.round(totalWorkedHrs * 100) / 100;
    const presentDays = (summary.P || 0) + (summary.HD || 0);
    return {
      empCode, empName, department, totalWorkedHrs,
      avgHrsPerPresentDay: presentDays ? Math.round((totalWorkedHrs / presentDays) * 100) / 100 : 0,
      shortfallHalfDays: summary.HD || 0, absentDays: summary.A || 0
    };
  });
  return { from, to, employees: employeesOut, dailyRows: flatRows };
}
function workingHoursReportCsv(dailyRows) {
  const headers = ['Employee Code', 'Name', 'Department', 'Date', 'Shift', 'First IN', 'Last OUT', 'Worked hrs', 'Required OUT', 'Status', 'Met required hours'];
  const rows = dailyRows.map((r) => [r.empCode, r.empName, r.department, r.date, r.shiftCode, r.firstIn, r.lastOut, r.workedHrs, r.requiredOut, r.status, r.metRequired ? 'Yes' : 'No']);
  return toCsv(headers, rows);
}

module.exports = {
  employeeAttendanceReport, listRequestReport, requestReportCsv,
  reportableEmployees, resolveHodTeamEmpCodes, REQUEST_TYPE_LABELS,
  attendanceReportEmployees, attendanceReportSites, attendanceReportData, resolveHodDeptEmpCodes,
  attendanceDailyDetailCsv, attendanceMusterCsv, attendanceDailyDetailXlsx, attendanceMusterXlsx,
  lateGraceReportData, lateGraceReportCsv, overtimeReportData, overtimeReportCsv,
  workingHoursReportData, workingHoursReportCsv
};
