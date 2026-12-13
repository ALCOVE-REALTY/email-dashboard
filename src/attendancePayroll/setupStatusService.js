// Attendance & Payroll (WI) - Setup status (2026-12, direct instruction,
// pilot-blocking task 3). A single at-a-glance "are we actually ready"
// card for the hub - office locations, face registration coverage, and
// shift-assignment coverage against the real active-employee headcount
// (same 'status !== INACTIVE' convention employeeService's own callers
// already use elsewhere, not re-derived).
//
// leaveOpeningBalance is deliberately reported as `tracked: false` with a
// null count, never a fabricated number or guessed boolean - the Excel
// import feature itself doesn't exist yet (ROADMAP.md B9), so there is no
// real signal to read. A placeholder "0 done" or "not started" would be a
// guess dressed up as a status; the card says plainly that this row isn't
// trackable yet instead.
const officeLocationService = require('./officeLocationService');
const faceTemplateService = require('./faceTemplateService');
const ruleVersionEngine = require('./ruleVersionEngine');
const payCycleService = require('./payCycleService');
const employeeService = require('./../employeeService');

async function activeEmployeeCodes() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).filter((e) => e.status !== 'INACTIVE').map((e) => e.employeeId);
}

async function todayStatus(now) {
  const todayYmd = payCycleService.ymd(now || new Date());
  const [locations, faceMeta, version, activeCodes] = await Promise.all([
    officeLocationService.listRecords(),
    faceTemplateService.listMeta(),
    ruleVersionEngine.versionInForce(todayYmd),
    activeEmployeeCodes()
  ]);

  const activeSet = new Set(activeCodes);
  const facesRegisteredCodes = new Set(faceMeta.map((m) => m.empCode));
  const facesRegisteredActive = activeCodes.filter((c) => facesRegisteredCodes.has(c)).length;

  const assignedCodes = Object.keys(version.assignments || {});
  const assignedActive = assignedCodes.filter((c) => activeSet.has(c)).length;

  return {
    date: todayYmd,
    officeLocations: { count: locations.length, ok: locations.length >= 1 },
    faces: { registered: facesRegisteredActive, totalActive: activeCodes.length },
    shiftAssignments: { assigned: assignedActive, totalActive: activeCodes.length },
    leaveOpeningBalance: { tracked: false, note: 'Excel import not built yet (ROADMAP.md B9) - not trackable.' }
  };
}

module.exports = { todayStatus };
