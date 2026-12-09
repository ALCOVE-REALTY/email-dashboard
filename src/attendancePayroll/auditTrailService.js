// Attendance & Payroll (WI) - Phase 5: Audit Trail (handover §4 hub
// tile). Every Attendance & Payroll write already logs through the
// existing shared settingsAuditLog (one capped list per group, e.g.
// 'attendance-payroll-departments', 'attendance-payroll-shift-rules') -
// this just aggregates every group whose name starts with
// 'attendance-payroll-' into one combined, newest-first feed, tagging
// each entry with which group it came from. No new store, no
// duplicated writes. settingsAuditLog.js itself raises the per-group
// cap to 10,000 for this prefix only (2026-12, direct instruction) -
// every other owner-settings group keeps its original 200 cap.
//
// 2026-12 (direct instruction) - the console's real Audit Trail view
// needs filtering (date range/user/action/employee) and a readable
// one-line summary + the affected employee's real name, not the raw
// {action, before, after} shape each service writes. Both are built
// HERE, generically, from the existing entries - no service's own
// write call changes.
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');

const GROUP_PREFIX = 'attendance-payroll-';
const PER_GROUP_FETCH_LIMIT = 10000; // matches settingsAuditLog's own AP cap - fetch the full retained history per group so date/user/action/empCode filters see everything that's actually kept
const DEFAULT_PAGE_LIMIT = 200; // unchanged from this route's own pre-existing hardcoded default - the already-shipped console Audit Trail page (public/js/attendance-payroll.js) passes no limit of its own and must keep seeing exactly as many entries as before
const MAX_PAGE_LIMIT = 1000; // never return an unbounded payload over HTTP, however wide the filter

const GROUP_LABELS = {
  'attendance-payroll-shift-rules': 'Shift rules',
  'attendance-payroll-holidays': 'Holidays',
  'attendance-payroll-office-locations': 'Office locations',
  'attendance-payroll-face-templates': 'Face registration',
  'attendance-payroll-departments': 'Departments',
  'attendance-payroll-leave-requests': 'Leave / WFH requests',
  'attendance-payroll-leave-ledger': 'Leave ledger',
  'attendance-payroll-outdoor-requests': 'Outdoor duty requests',
  'attendance-payroll-outdoor-access': 'Outdoor duty access',
  'attendance-payroll-co-approval': 'Comp-off approval',
  'attendance-payroll-device-binding': 'Device binding',
  'attendance-payroll-employee-auth': 'Employee login',
  'attendance-payroll-policy': 'Policy',
  'attendance-payroll-payroll-runs': 'Payroll',
  'attendance-payroll-salary': 'Salary master',
  'attendance-payroll-punch-rejections': 'Punch rejections',
  'attendance-payroll-punch-flags': 'Punch flags',
  'attendance-payroll-section-access': 'Section access'
};
function labelFor(group) { return GROUP_LABELS[group] || group.slice(GROUP_PREFIX.length); }

// Best-effort "which employee does this entry concern" - most groups
// nest an empCode inside before/after (confirmed by reading each
// service's own logSettingsAudit call); a few groups (office locations,
// holidays, policy, shift rules, section access, payroll runs) never
// reference one at all - that's a real, inherent fact about the data,
// not a bug here.
function entryEmpCode(entry) {
  const b = entry.before, a = entry.after;
  return (a && a.empCode) || (b && b.empCode) || (a && a.emp) || (b && b.emp) || null;
}

// A short, generic, human-readable one-liner from {action, before,
// after} - never a bespoke per-group sentence (that would mean hand
// authoring and maintaining ~18 separate formatters). Diffs whatever
// top-level SCALAR fields changed between before/after; falls back to
// "<action>" alone when there's nothing sensible to diff (a create/
// delete with no shared scalar fields, or an object-shaped value).
function summarizeChange(before, after) {
  if (!before && after) return 'created';
  if (before && !after) return 'removed';
  if (!before || !after) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const diffs = [];
  keys.forEach((k) => {
    if (k === 'updatedAt' || k === 'updatedBy' || k === 'registeredAt') return; // bookkeeping fields, never part of the readable diff
    const bv = before[k], av = after[k];
    const isScalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
    if (!isScalar(bv) || !isScalar(av)) return; // nested objects/arrays - too varied to generically diff, left out rather than guessed
    if (bv !== av) diffs.push(`${k}: ${bv === undefined ? '(none)' : bv} → ${av === undefined ? '(none)' : av}`);
  });
  return diffs.length ? diffs.join(', ') : null;
}

// Additive only - every pre-existing field (at/group/action/source/
// before/after) is kept byte-identical, since the already-shipped
// console page (public/js/attendance-payroll.js, Phase 5) reads them
// directly and must keep working completely unchanged. t/by/a/empCode/
// groupLabel are NEW fields layered on top for the attendx-demo console
// bridge's own richer rendering.
function formatAuditEntry(entry) {
  const summary = summarizeChange(entry.before, entry.after);
  const action = `${labelFor(entry.group)} ${entry.action}${summary ? ' — ' + summary : ''}`;
  return Object.assign({}, entry, {
    t: entry.at,
    by: entry.source || 'System',
    a: action,
    empCode: entryEmpCode(entry),
    groupLabel: labelFor(entry.group)
  });
}

async function resolveEmployeeNames(empCodes) {
  const codes = [...new Set(empCodes.filter(Boolean))];
  if (!codes.length) return new Map();
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const byCode = new Map((employees || []).map((e) => [e.employeeId, e.name]));
  const map = new Map();
  codes.forEach((c) => { if (byCode.has(c)) map.set(c, byCode.get(c)); });
  return map;
}

function normStr(v) { return String(v || '').trim().toLowerCase(); }

async function listCombinedAudit({ group, from, to, user, action, empCode, limit } = {}) {
  const allGroups = await settingsAuditLog.listSettingsAuditGroups();
  const apGroups = allGroups.filter((g) => g.startsWith(GROUP_PREFIX) && (!group || g === group));
  const perGroupLists = await Promise.all(apGroups.map(async (g) => {
    const entries = await settingsAuditLog.listSettingsAudit(g, PER_GROUP_FETCH_LIMIT);
    return entries.map((e) => Object.assign({}, e, { group: g }));
  }));
  let merged = [].concat(...perGroupLists);

  const fromTs = from ? new Date(from).getTime() : null;
  const toTs = to ? new Date(to + (String(to).length <= 10 ? 'T23:59:59.999' : '')).getTime() : null;
  if (fromTs) merged = merged.filter((e) => e.at && new Date(e.at).getTime() >= fromTs);
  if (toTs) merged = merged.filter((e) => e.at && new Date(e.at).getTime() <= toTs);
  if (user) merged = merged.filter((e) => normStr(e.source).includes(normStr(user)));
  if (empCode) merged = merged.filter((e) => normStr(entryEmpCode(e)) === normStr(empCode));

  merged.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const formatted = merged.map(formatAuditEntry);
  const actionFiltered = action ? formatted.filter((e) => normStr(e.a).includes(normStr(action))) : formatted;

  const empNames = await resolveEmployeeNames(actionFiltered.map((e) => e.empCode));
  const withNames = actionFiltered.map((e) => Object.assign({}, e, { empName: e.empCode ? (empNames.get(e.empCode) || null) : null }));

  const page = Math.max(1, Math.min(Number(limit) || DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT));
  return withNames.slice(0, page);
}

// Plain strings, unchanged shape - the already-shipped console page's own
// loadAudit() calls `.replace(...)` directly on each item.
async function listGroups() {
  const allGroups = await settingsAuditLog.listSettingsAuditGroups();
  return allGroups.filter((g) => g.startsWith(GROUP_PREFIX)).sort();
}

module.exports = { GROUP_PREFIX, listCombinedAudit, listGroups };
