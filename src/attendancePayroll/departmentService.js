// Attendance & Payroll (WI) - Phase 2: Department HODs (handover §5
// ap_departments, §4 hub tile). Department NAMES are never duplicated
// here - they come live from the Employee Data sheet (every distinct,
// non-blank Department value among active employees), same "reuse
// existing WI data, never duplicate it" rule this app already follows
// for employees. This store only overlays the two extra fields the
// handover asks for per department: who the HOD is (an existing
// employee's own employeeId) and whether that HOD also gets AttendX
// "manager access" (DEPTS[].mgr in the demo).
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');

const PREFIX = 'ap-department:';
const NAMES_KEY = 'ap-department-names';
const AUDIT_GROUP = 'attendance-payroll-departments';

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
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

module.exports = {
  listDepartmentNamesFromEmployees, listDepartmentsWithOverlay,
  managerAccessDepartmentsFor, setOverlay
};
