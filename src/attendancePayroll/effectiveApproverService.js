// Item 3 - Reporting line + Reporting Head Override (2026-12, direct
// instruction). Sits on top of hodService.js's real per-employee HOD data
// (employeeService's own hodEmpCode column) and adds one new concept on
// top: an HR-settable override, for the self-HOD / hod-not-found cases
// hodService.listHodDataIssues() already detects, where the live sheet
// data alone cannot name a valid approver.
//
// Effective approver = override (if one exists and its target is an
// active employee) else hodService.hodOf(empCode). Never the WI sheet
// itself - this module only reads it via hodService, never writes to it.
const apStore = require('./apStore');
const hodService = require('./hodService');
const employeeService = require('../employeeService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const OVERRIDE_PREFIX = 'ap-hod-override:';
const AUDIT_GROUP = 'attendance-payroll-reporting-head-override';

async function activeEmployees() {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  return (employees || []).filter((e) => e.status === 'ACTIVE');
}

function indexById(employees) {
  const map = new Map();
  employees.forEach((e) => map.set(e.employeeId, e));
  return map;
}

async function getOverride(empCode) {
  const redis = apStore.getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(OVERRIDE_PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}

async function listOverrides() {
  // Best-effort scan - the override list is small (only the handful of
  // self-HOD/hod-not-found employees HR has actually assigned one for),
  // never a hot path, same convention as other AP "list everything"
  // console reads.
  const employees = await activeEmployees();
  const out = [];
  for (const e of employees) {
    const ov = await getOverride(e.employeeId);
    if (ov) out.push(Object.assign({ empCode: e.employeeId, empName: e.name }, ov));
  }
  return out;
}

async function setOverride(empCode, hodEmpCode, by) {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const me = idMap.get(empCode);
  if (!me) return { ok: false, error: 'Employee not found or not active' };
  const hod = idMap.get(hodEmpCode);
  if (!hod) return { ok: false, error: 'Reporting head not found or not active' };
  if (hodEmpCode === empCode) return { ok: false, error: 'An employee cannot be their own reporting head' };
  const redis = apStore.getClient();
  if (!redis) return { ok: false, error: 'Store unavailable' };
  const prev = await getOverride(empCode);
  const record = { hodEmpCode, hodName: hod.name, setBy: by, setAt: new Date().toISOString() };
  await redis.set(OVERRIDE_PREFIX + empCode, JSON.stringify(record));
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: prev ? 'change' : 'set',
    empCode, empName: me.name,
    from: prev ? prev.hodEmpCode : null,
    to: hodEmpCode,
    by
  });
  return { ok: true, record };
}

async function clearOverride(empCode, by) {
  const redis = apStore.getClient();
  if (!redis) return { ok: false, error: 'Store unavailable' };
  const prev = await getOverride(empCode);
  if (!prev) return { ok: true, record: null };
  await redis.del(OVERRIDE_PREFIX + empCode);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: 'reset-to-hr-data',
    empCode,
    from: prev.hodEmpCode,
    to: null,
    by
  });
  return { ok: true, record: null };
}

// The real approver for this employee's requests - override-aware,
// inactive-target-safe. Never the employee themself (that would make
// self-approval structurally possible) - treated the same as "no
// approver available" so the caller falls back to the HR queue.
async function effectiveApproverOf(empCode) {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const me = idMap.get(empCode);
  if (!me) return { empCode: null, name: null, source: 'none', reason: 'employee_not_found' };

  const override = await getOverride(empCode);
  if (override) {
    const hod = idMap.get(override.hodEmpCode);
    if (!hod) {
      return { empCode: null, name: null, source: 'none', reason: 'override_inactive', overrideEmpCode: override.hodEmpCode, overrideName: override.hodName };
    }
    if (hod.employeeId === empCode) {
      return { empCode: null, name: null, source: 'none', reason: 'self' };
    }
    return { empCode: hod.employeeId, name: hod.name, source: 'override' };
  }

  const hod = await hodService.hodOf(empCode);
  if (!hod) return { empCode: null, name: null, source: 'none', reason: 'no_hod' };
  if (hod.employeeId === empCode) return { empCode: null, name: null, source: 'none', reason: 'self' };
  return { empCode: hod.employeeId, name: hod.name, source: 'hod' };
}

// Every active employee whose effective approver is this empCode - the
// real "what shows in my Manager-mode team inbox" scope. Override-aware,
// so an HR-assigned override correctly moves that employee's requests
// into the override target's queue instead of their (broken) raw HOD.
// PERF FIX (2026-12, manager-panel build) - was a sequential for-await
// loop, one effectiveApproverOf() per ACTIVE employee in the WHOLE
// company (each with its own getOverride() store round trip) - measured
// at ~1.5s for a ~120-employee company against this repo's own test
// store, which alone blew well past the manager bootstrap's <=500ms
// target (section A of the spec), independent of the actual team size
// being resolved. Fixed the same way the spec's own section A already
// asks every OTHER internal query in that endpoint to run - Promise.all,
// matching apBridgeService.js's established convention - since every
// employee's own effectiveApproverOf() call is already fully independent
// (no shared mutable state, no ordering dependency), concurrent execution
// changes ONLY how fast this runs, never which employees end up in the
// returned team or in what resolved reason - zero semantic change for
// every existing caller (self-approval 403 checks, the existing
// /manager/team-requests route, isManager()).
async function teamOf(empCode) {
  const employees = await activeEmployees();
  const others = employees.filter((e) => e.employeeId !== empCode);
  const effs = await Promise.all(others.map((e) => effectiveApproverOf(e.employeeId)));
  return others.filter((e, i) => effs[i].empCode === empCode);
}

async function isManager(empCode) {
  const team = await teamOf(empCode);
  return team.length > 0;
}

// Employees HR should consider assigning an override for - the self-HOD/
// hod-not-found/hod-inactive cases hodService.listHodDataIssues() already
// detects, MINUS anyone who already has a working override set (so the
// alert clears once HR fixes it). hod_inactive is included here too
// (2026-12, direct instruction) - the employee has no resolvable approver
// RIGHT NOW regardless of why, exactly like self_hod/hod_not_found, even
// though its own Department HODs console badge wording is distinct
// ("HOD inactive - update in Employee Data") to point HR at the right fix.
async function listOverrideCandidates() {
  const employees = await activeEmployees();
  const idMap = indexById(employees);
  const issues = (await hodService.listHodDataIssues()).filter((i) => i.type === 'self_hod' || i.type === 'hod_not_found' || i.type === 'hod_inactive');
  const out = [];
  const seen = new Set();
  for (const issue of issues) {
    // Skip only if the override actually RESOLVES - a broken override
    // (target gone inactive since it was set) is exactly as unresolved
    // as having no override at all, so it must keep showing up here for
    // HR to fix, not silently disappear.
    const eff = await effectiveApproverOf(issue.empCode);
    if (eff.empCode) continue;
    out.push(issue);
    seen.add(issue.empCode);
  }
  // Separately (direct instruction) - an override HR already set, whose
  // TARGET has since gone inactive. The employee's own raw HOD-1 data may
  // be perfectly fine (so hodService.listHodDataIssues() never flags
  // them at all), but the override itself now resolves to nothing. This
  // needs its own distinct alert ("Reporting head inactive - reassign"),
  // not the generic self-HOD/not-found wording above, since HR is being
  // asked to REPLACE a pick they already made, not make a first-time one.
  const overrides = await listOverrides();
  for (const ov of overrides) {
    if (seen.has(ov.empCode)) continue;
    const eff = await effectiveApproverOf(ov.empCode);
    if (eff.empCode || eff.reason !== 'override_inactive') continue;
    const me = idMap.get(ov.empCode);
    out.push({
      type: 'override_inactive',
      empCode: ov.empCode,
      name: (me && me.name) || ov.empName,
      department: me && me.department,
      hodEmpCode: ov.hodEmpCode,
      hodName: ov.hodName
    });
    seen.add(ov.empCode);
  }
  return out;
}

module.exports = { effectiveApproverOf, teamOf, isManager, getOverride, listOverrides, setOverride, clearOverride, listOverrideCandidates };
