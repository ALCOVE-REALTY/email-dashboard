// Attendance & Payroll (WI) - Phase 5: Overview (handover §4 hub tile -
// "Today, across every department"). Evaluates today's status for every
// employee who has a real shift assignment (unassigned employees are
// deliberately excluded, not guessed - see ruleVersionEngine's own "no
// default policy by department" note), plus a live pending-approvals
// count across leave/WFH/outdoor requests.
const ruleVersionEngine = require('./ruleVersionEngine');
const attendanceEngine = require('./attendanceEngine');
const payCycleService = require('./payCycleService');
const leaveRequestService = require('./leaveRequestService');
const outdoorRequestService = require('./outdoorRequestService');
const employeeService = require('./../employeeService');

async function todaySummary(now) {
  const todayYmd = payCycleService.ymd(now || new Date());
  const version = await ruleVersionEngine.versionInForce(todayYmd);
  const empCodes = Object.keys(version.assignments || {});
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const nameByCode = new Map((employees || []).map((e) => [e.employeeId, e.name]));

  const counts = { P: 0, HD: 0, A: 0, MP: 0, WO: 0, H: 0, NA: 0 };
  const rows = [];
  for (const empCode of empCodes) {
    const day = await attendanceEngine.evalDay(empCode, todayYmd, { graceUsed: 0 });
    counts[day.status] = (counts[day.status] || 0) + 1;
    rows.push({ empCode, empName: nameByCode.get(empCode) || empCode, status: day.status, late: Boolean(day.late && !day.gs) });
  }

  const [leaveRows, outdoorRows] = await Promise.all([leaveRequestService.listRecords(), outdoorRequestService.listRecords()]);
  const pendingLeave = leaveRows.filter((r) => r.type !== 'WFH' && r.status === 'Pending').length;
  const pendingWfh = leaveRows.filter((r) => r.type === 'WFH' && r.status === 'Pending').length;
  const pendingOutdoor = outdoorRows.filter((r) => r.status === 'Pending').length;

  return { date: todayYmd, totalAssigned: empCodes.length, counts, rows, pendingLeave, pendingWfh, pendingOutdoor };
}

module.exports = { todaySummary };
