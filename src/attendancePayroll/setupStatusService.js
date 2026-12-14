// Attendance & Payroll (WI) - Setup status (2026-12, direct instruction,
// pilot-blocking task 3). A single at-a-glance "are we actually ready"
// card for the hub - office locations, face registration coverage, and
// shift-assignment coverage against the real active-employee headcount
// (same 'status !== INACTIVE' convention employeeService's own callers
// already use elsewhere, not re-derived).
//
// leaveOpeningBalance (2026-12, ROADMAP.md B9 now built) - tracked the
// same way faces/shiftAssignments are: how many ACTIVE employees have AT
// LEAST ONE leave-ledger entry (any PL/ML/BL credit, whether from the
// bulk import or a manual single-employee credit - both land in the same
// ap-leave-ledger store, so this can't tell them apart, nor does it need
// to) out of total active headcount. Not a perfect "opening balance was
// set" signal (a single manual PL credit also counts), but a real,
// non-fabricated one - the previous `tracked: false` placeholder is gone.
const officeLocationService = require('./officeLocationService');
const faceTemplateService = require('./faceTemplateService');
const ruleVersionEngine = require('./ruleVersionEngine');
const payCycleService = require('./payCycleService');
const leaveService = require('./leaveService');
const employeeService = require('./../employeeService');

async function activeEmployeeCodes() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).filter((e) => e.status !== 'INACTIVE').map((e) => e.employeeId);
}

async function todayStatus(now) {
  const todayYmd = payCycleService.ymd(now || new Date());
  const [locations, faceMeta, version, activeCodes, ledgerRows] = await Promise.all([
    officeLocationService.listRecords(),
    faceTemplateService.listMeta(),
    ruleVersionEngine.versionInForce(todayYmd),
    activeEmployeeCodes(),
    leaveService.listLedger()
  ]);

  const activeSet = new Set(activeCodes);
  const facesRegisteredCodes = new Set(faceMeta.map((m) => m.empCode));
  const facesRegisteredActive = activeCodes.filter((c) => facesRegisteredCodes.has(c)).length;

  const assignedCodes = Object.keys(version.assignments || {});
  const assignedActive = assignedCodes.filter((c) => activeSet.has(c)).length;

  const ledgerCodes = new Set(ledgerRows.map((r) => r.empCode));
  const ledgerActive = activeCodes.filter((c) => ledgerCodes.has(c)).length;

  return {
    date: todayYmd,
    officeLocations: { count: locations.length, ok: locations.length >= 1 },
    faces: { registered: facesRegisteredActive, totalActive: activeCodes.length },
    shiftAssignments: { assigned: assignedActive, totalActive: activeCodes.length },
    leaveOpeningBalance: { tracked: true, set: ledgerActive, totalActive: activeCodes.length }
  };
}

module.exports = { todayStatus };
