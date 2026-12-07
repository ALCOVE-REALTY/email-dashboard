// Attendance & Payroll (WI) - Phase 2: Department HODs (handover §5
// ap_departments, §4 hub tile). Department NAMES are never duplicated
// here - they come live from the Employee Data sheet (every distinct,
// non-blank Department value among active employees), same "reuse
// existing WI data, never duplicate it" rule this app already follows
// for employees. This store only overlays the two extra fields the
// handover asks for per department: who the HOD is (an existing
// employee's own employeeId) and whether that HOD also gets AttendX
// "manager access" (DEPTS[].mgr in the demo).
//
// NO LONGER USED IN PRODUCTION (2026-12, direct instruction, after a
// live AGE CHECK found Employee Data's own "HOD-1 ID" is a per-employee
// field, not a single per-department fact - over a third of real
// departments have 2+ distinct values among their own active employees).
// Department HOD is now 100% auto-derived from Employee Data - see
// hodService.js. This file, its setOverlay/clearOverlay functions, and
// their REST routes are kept exactly as-is (not deleted) purely so any
// overlay someone already saved stays readable - see
// listAllOverlaysRaw() below, surfaced read-only in the console's
// Department HODs page as a "legacy data, no longer used" report. Never
// write a NEW consumer against managerAccessDepartmentsFor/setOverlay -
// use hodService.js instead.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');

const PREFIX = 'ap-department:';
const NAMES_KEY = 'ap-department-names';
const AUDIT_GROUP = 'attendance-payroll-departments';

function getClient() {
  return apStore.getClient();
}

async function listDepartmentNamesFromEmployees() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const names = new Set();
  (employees || []).forEach((e) => {
    const name = String(e.department || '').trim();
    if (name) names.add(name);
  });
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

async function getOverlay(name) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + name);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}

async function saveOverlay(name, { hodEmpCode, managerAccess, by }) {
  const redis = getClient();
  if (!redis) return null;
  const before = await getOverlay(name);
  const record = {
    name,
    hodEmpCode: hodEmpCode || null,
    managerAccess: Boolean(managerAccess),
    updatedBy: by || null,
    updatedAt: Date.now()
  };
  await redis.set(PREFIX + name, JSON.stringify(record));
  await redis.sadd(NAMES_KEY, name);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after: record, source: by || null });
  return record;
}

// One row per real department (live from Employee Data), each with its
// overlay merged in - never a stale, hand-typed department list that can
// drift from the sheet.
async function listDepartmentsWithOverlay() {
  const names = await listDepartmentNamesFromEmployees();
  const overlays = await Promise.all(names.map(getOverlay));
  return names.map((name, i) => ({
    name,
    hodEmpCode: (overlays[i] && overlays[i].hodEmpCode) || null,
    managerAccess: Boolean(overlays[i] && overlays[i].managerAccess)
  }));
}

// Every department a given employee heads with manager access on - the
// AttendX "Switch to Manager" gate (handover §9 acceptance checklist).
async function managerAccessDepartmentsFor(empCode) {
  const all = await listDepartmentsWithOverlay();
  return all.filter((d) => d.hodEmpCode === empCode && d.managerAccess).map((d) => d.name);
}

async function setOverlay({ name, hodEmpCode, managerAccess, by }) {
  const validNames = await listDepartmentNamesFromEmployees();
  if (!validNames.includes(name)) return { ok: false, error: 'Unknown department (not found in Employee Data).' };
  if (hodEmpCode) {
    const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
    const found = (employees || []).some((e) => e.employeeId === hodEmpCode);
    if (!found) return { ok: false, error: 'Unknown employee code for HOD.' };
  }
  const record = await saveOverlay(name, { hodEmpCode, managerAccess, by });
  return { ok: true, record };
}

// Console Phase 2 write-hooks (2026-12, direct instruction) - "delDept"
// in the demo's own UI. A department NAME is never actually deletable
// here (it's derived live from Employee Data, see this file's own
// top-of-file comment) - what this clears is just the HOD/manager-access
// OVERLAY for that name, back to "no HOD set", same as it would be for a
// department that never had one saved at all. The console's own Add/
// Delete department buttons are hidden outside demo-only mode for this
// exact reason (see demo-engine.js's own DEPTS view patch) - this
// function exists for the one real action still meaningful: clearing a
// previously-set HOD.
async function clearOverlay(name, by) {
  const validNames = await listDepartmentNamesFromEmployees();
  if (!validNames.includes(name)) return { ok: false, error: 'Unknown department (not found in Employee Data).' };
  const before = await getOverlay(name);
  if (!before) return { ok: true, record: null }; // nothing to clear - not an error
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  await redis.del(PREFIX + name);
  await redis.srem(NAMES_KEY, name);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'cleared', before, after: null, source: by || null });
  return { ok: true, record: null };
}

// Legacy-data report ONLY (2026-12, direct instruction) - this manual
// overlay is no longer used by anything in production (see
// hodService.js, which replaces it with Employee Data's own real,
// employee-wise HOD-1 ID field) - but any overlay someone saved earlier
// is NOT deleted, just surfaced here read-only so it stays visible
// instead of silently vanishing. Lists every record ever saved
// (NAMES_KEY), even for a department name that no longer exists in
// Employee Data at all - that mismatch is itself worth seeing.
async function listAllOverlaysRaw() {
  const redis = getClient();
  if (!redis) return [];
  const names = await redis.smembers(NAMES_KEY).catch(() => []);
  const overlays = await Promise.all((names || []).map(getOverlay));
  return (names || []).map((name, i) => overlays[i]).filter(Boolean);
}

module.exports = {
  listDepartmentNamesFromEmployees, listDepartmentsWithOverlay,
  managerAccessDepartmentsFor, setOverlay, clearOverlay, listAllOverlaysRaw
};
