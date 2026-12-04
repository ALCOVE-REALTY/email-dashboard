// Attendance & Payroll (WI) - Phase 5: Reports (handover §4 hub tile -
// "Attendance, punch audit, exports"). Thin wrapper over
// attendanceEngine's own evalRange/summ for a given employee + date
// range - the punch audit itself is served by the existing
// /api/attendance/punches route (built in Phase 3, surfaced in the UI
// now).
const attendanceEngine = require('./attendanceEngine');
const ruleVersionEngine = require('./ruleVersionEngine');
const employeeService = require('./../employeeService');

async function employeeAttendanceReport(empCode, from, to) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  const days = await attendanceEngine.evalRange(empCode, from, to);
  const policy = await ruleVersionEngine.policyOf(empCode, to);
  const summary = attendanceEngine.summ(empCode, days, policy);
  return { empCode, empName: emp ? emp.name : empCode, from, to, days, summary };
}

module.exports = { employeeAttendanceReport };
