// Employee-wise HOD (2026-12 redesign, direct instruction, after a live
// AGE CHECK of Employee Data's own column structure). Replaces
// departmentService.js's manual HOD/manager-access overlay as the real
// source of truth for "who approves this employee's requests" and "who
// gets AttendX manager access" - 100% derived from Employee Data, never
// manually set here.
//
// Why per-EMPLOYEE, not per-department: the sheet's own "HOD-1"/
// "DEPT HOD"/"HOD-1 ID" columns (employeeService.COLS.hodEmpCode) are a
// PERSONAL hierarchy field on each employee's own row, not a single fact
// about their Department. Confirmed live: 20 of the 53 real departments
// have 2+ distinct HOD-1 ID values among their own active employees (one
// extreme case, MDO DEPT., has 6 distinct values across 14 employees),
// and the split does not even cleanly follow Company Location either -
// so "this department's one HOD" is not a real, single-valued fact in
// this data at all. Every function here therefore answers "who is THIS
// employee's own HOD" / "who reports to THIS person", never "who heads
// this whole Department".
//
// departmentService.js's own overlay (setOverlay/clearOverlay/
// managerAccessDepartmentsFor) is NOT used by this file or by any of its
// callers any more (direct instruction) - left in place, untouched, only
// so any pre-existing overlay DATA already sitting in Redis stays
// readable for a report (see listStaleOverlayReport there) rather than
// being deleted.
const employeeService = require('../employeeService');

async function activeEmployees() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).filter((e) => e.status === 'ACTIVE');
}

function indexById(employees) {
  const map = new Map();
  employees.forEach((e) => map.set(e.employeeId, e));
  return map;
}

// This employee's own real HOD record - null if their own HOD-1 ID is
// blank, or if it doesn't match any currently ACTIVE employee (both fall
// back to HR for approvals, per direct instruction - never guessed).
async function hodOf(empCode) {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const me = idMap.get(empCode);
  if (!me || !me.hodEmpCode) return null;
  return idMap.get(me.hodEmpCode) || null;
}

// Every ACTIVE employee whose own HOD-1 ID is this empCode - the real
// "manager access" scope (never a whole department, never a stale
// manual overlay).
async function teamOf(hodEmpCode) {
  if (!hodEmpCode) return [];
  const employees = await activeEmployees();
  return employees.filter((e) => e.hodEmpCode === hodEmpCode && e.employeeId !== hodEmpCode);
}

// True if this empCode is ANY active employee's own HOD-1 ID - the real
// "does this person get AttendX manager access" gate.
async function isManager(empCode) {
  const team = await teamOf(empCode);
  return team.length > 0;
}

// Read-only console "Department HODs" summary - one row per real
// department (live from Employee Data, same list departmentService.js's
// own listDepartmentNamesFromEmployees already derives), each with every
// DISTINCT real HOD its own active employees report to (name/code/team
// size within THIS department), headcount, and how many of this
// department's employees have no resolvable HOD (blank/inactive/unknown
// code - these fall back to HR for approvals).
//
// blankCount/issueCount (2026-12, Department HODs console redesign) -
// missingCount's own two distinct sub-reasons, split out for the
// console's own "No HOD: X employees" (neutral, blankCount - HOD-1 ID
// simply never set) vs. "X HOD data issue(s)" (red, issueCount -
// HOD-1 ID IS set but doesn't resolve to any current ACTIVE employee,
// i.e. the same case listHodDataIssues() reports as 'hod_not_found') UI
// badges. missingCount itself is kept, unchanged, as blankCount+
// issueCount, so any existing caller reading only missingCount keeps
// working exactly as before.
async function listDepartmentHodSummary() {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const byDept = new Map();
  employees.forEach((e) => {
    const dept = (e.department || '').trim();
    if (!dept) return;
    if (!byDept.has(dept)) byDept.set(dept, { name: dept, headcount: 0, hodCounts: new Map(), blankCount: 0, issueCount: 0 });
    const d = byDept.get(dept);
    d.headcount++;
    const hod = e.hodEmpCode && idMap.get(e.hodEmpCode);
    if (!hod) { if (e.hodEmpCode) d.issueCount++; else d.blankCount++; return; }
    d.hodCounts.set(hod.employeeId, (d.hodCounts.get(hod.employeeId) || 0) + 1);
  });
  return Array.from(byDept.values())
    .map((d) => ({
      name: d.name,
      headcount: d.headcount,
      missingCount: d.blankCount + d.issueCount,
      blankCount: d.blankCount,
      issueCount: d.issueCount,
      hods: Array.from(d.hodCounts.entries())
        .map(([empCode, teamSize]) => ({ empCode, name: (idMap.get(empCode) || {}).name || empCode, teamSize }))
        .sort((a, b) => b.teamSize - a.teamSize)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// "Confusing data" report (direct instruction, item 7) - flagged for
// Subhodeep, never auto-corrected or silently worked around:
// - self_hod: an employee whose own HOD-1 ID is their own employee code.
// - hod_not_found: an HOD-1 ID that doesn't match any currently ACTIVE
//   employee (blank is NOT reported here - that's the normal, expected
//   "HOD missing" fallback case, already visible via missingCount above;
//   this is specifically a NON-blank code that still doesn't resolve).
// - cross_company_hod: a resolved HOD whose own Company differs from the
//   employee's own Company.
async function listHodDataIssues() {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const issues = [];
  employees.forEach((e) => {
    if (!e.hodEmpCode) return;
    if (e.hodEmpCode === e.employeeId) {
      issues.push({ type: 'self_hod', empCode: e.employeeId, name: e.name, department: e.department });
      return;
    }
    const hod = idMap.get(e.hodEmpCode);
    if (!hod) {
      issues.push({ type: 'hod_not_found', empCode: e.employeeId, name: e.name, department: e.department, hodEmpCode: e.hodEmpCode });
      return;
    }
    if (hod.company && e.company && hod.company !== e.company) {
      issues.push({
        type: 'cross_company_hod', empCode: e.employeeId, name: e.name, department: e.department,
        empCompany: e.company, hodEmpCode: hod.employeeId, hodName: hod.name, hodCompany: hod.company
      });
    }
  });
  return issues;
}

module.exports = { hodOf, teamOf, isManager, listDepartmentHodSummary, listHodDataIssues };
