// Attendance & Payroll (WI) - Phase 2: Shift Rules engine (handover §6c
// "everything configurable, versioned"). Ported from the demo's own
// RV/rv()/rvAt()/applyRV()/applyObj() (WI_Attendance_Payroll_Console.html,
// the user's own working reference) - this is proven logic, re-derived
// here only to the extent needed to persist it to Redis instead of an
// in-memory array. One version = one full snapshot of every shift,
// policy, and employee assignment in force from its own effective date
// onward, so a closed pay cycle's figures never change even after a
// later rule edit (handover §6c/§9 acceptance checklist).
//
// HO/SALES/SITE below are SEED DATA ONLY (handover's own explicit rule -
// "No rule is hard-coded... only seed data"), copied from the HO/Site/
// Sales shift-rule docs: every number here is simply the version-1 ROW,
// changeable by HR afterward through the normal save path with no code
// change, exactly like every other version.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');
// apDailyAttendanceRecomputeService is required LAZILY, at each CRUD
// function's own call site below, NOT here at module top - same
// circular-require hazard as punchService.js/leaveRequestService.js:
// attendanceEngine.js requires THIS file at its own top level, and
// apDailyAttendanceRecomputeService requires attendanceEngine.js, so an
// eager require here would hand attendanceEngine.js this file's own
// still-incomplete module.exports mid-load.
const apSqlClient = require('./sql/apSqlClient'); // leaf module, no cycle risk

const PREFIX = 'ap-rule-version:';
const IDS_KEY = 'ap-rule-version-ids';
const AUDIT_GROUP = 'attendance-payroll-shift-rules';
const SEED_FROM = '2000-01-01'; // always in force until HR's first real edit creates a later version

// `type` ('FLEXI'|'FIXED', 2026-12 Late/Grace/OT feature, docs/attendance-payroll/
// PLAN_late_grace_ot.md) - FLEXI shifts (HO/Sales) compute OT from
// max(shift end, required-completion time); FIXED shifts (Site) compute OT
// from the fixed shift end, unchanged. A shift missing `type` (pre-existing
// custom shifts saved before this field existed) is treated as 'FIXED' at
// read time by the engine - the safe, behavior-preserving default.
// `veryLateCutoff` (optional time-of-day, same feature) - unset/empty by
// default, zero behavior change until HR sets one per shift.
const SEED_SHIFTS = {
  HO1: { name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', type: 'FLEXI', veryLateCutoff: '' },
  HO2: { name: 'Saturday Shift', s: '09:00', e: '16:30', req: 6.5, half: 3.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', type: 'FLEXI', veryLateCutoff: '' },
  HO3: { name: 'Weekly Off / Comp Off Shift', off: true },
  SALES1: { name: 'General Shift', s: '09:30', e: '19:00', req: 8.5, half: 4.5, maxIn: '10:30', graceMin: 0, graceDays: 0, lateAct: 'HD', type: 'FLEXI', veryLateCutoff: '' },
  SALES2: { name: 'Weekly Off / Comp Off Shift', off: true },
  S1: { name: 'General Day Shift', s: '08:00', e: '18:00', req: 10, half: 5, maxIn: '', graceMin: 10, graceDays: 0, lateAct: 'MARK', type: 'FIXED', veryLateCutoff: '' },
  S2: { name: 'Night Shift', s: '20:00', e: '06:00', req: 10, half: 5, maxIn: '', graceMin: 0, graceDays: 0, lateAct: 'NONE', type: 'FIXED', veryLateCutoff: '' },
  WO: { name: 'Weekly Off', off: true }
};
// `otThresholdMin`/`otRoundingMin` (same feature) - OT below the threshold
// doesn't count at all; OT at/above it rounds down to the nearest
// `otRoundingMin`. Applies uniformly to every shift type. A policy missing
// these (pre-existing custom policies) is defaulted at read time by the
// engine to 30/15 - the documented spec defaults.
const SEED_POLICIES = {
  HO: { name: 'Head Office', days: ['HO3', 'HO1', 'HO1', 'HO1', 'HO1', 'HO1', 'HO2'], pxLop: 1, latePer: 0, multi: false, otCO: false, otHalf: 5, otFull: 10, offHalf: 4.5, offFull: 8.5, coValid: 'month', coAutoAdj: false, otThresholdMin: 30, otRoundingMin: 15 },
  SALES: { name: 'Site - Sales & Marketing', days: ['SALES2', 'SALES1', 'SALES1', 'SALES1', 'SALES1', 'SALES1', 'SALES1'], pxLop: 1, latePer: 0, multi: false, otCO: false, otHalf: 5, otFull: 10, offHalf: 4.5, offFull: 8.5, coValid: 'month', coAutoAdj: false, otThresholdMin: 30, otRoundingMin: 15 },
  SITE: { name: 'Site', days: ['WO', 'S1', 'S1', 'S1', 'S1', 'S1', 'S1'], pxLop: 1, latePer: 3, multi: true, otCO: true, otHalf: 5, otFull: 10, offHalf: 5, offFull: 10, coValid: 30, coAutoAdj: true, otThresholdMin: 30, otRoundingMin: 15 }
};

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function t2m(hhmm) {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

async function saveVersionRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(IDS_KEY, record.id);
  return record;
}

async function listVersionsRaw() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => a.from.localeCompare(b.from));
  } catch (err) { return []; }
}

// Guarantees at least the version-1 seed exists, and returns every
// version sorted by effective-from.
async function listVersions() {
  const existing = await listVersionsRaw();
  if (existing.length) return existing;
  const seed = { id: newId(), from: SEED_FROM, shifts: clone(SEED_SHIFTS), policies: clone(SEED_POLICIES), assignments: {}, changedBy: 'System', changedAt: Date.now() };
  await saveVersionRecord(seed);
  return [seed];
}

function todayLocalYmd() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// The version in force on a given date - the latest one whose own
// effective-from is <= that date (handover §6c rv()). Local wall-clock
// date, never toISOString() (UTC) - see apHolidaysService's own
// isValidDateString comment for why that silently shifts a day in any
// positive-offset timezone like IST.
function pickVersionInForce(versions, dateStr) {
  const ds = dateStr || todayLocalYmd();
  for (let i = versions.length - 1; i >= 0; i--) {
    if (versions[i].from <= ds) return versions[i];
  }
  return versions[0];
}

// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - optional
// `cachedVersions` (the exact shape listVersions() returns), used instead
// of a fresh listVersions() call (smembers+mget of the whole rule-version
// table) when supplied. A caller evaluating many employees/dates in one
// request (reportsService.attendanceReportData's evalRange loop) fetches
// listVersions() ONCE and threads it through every shiftOf/policyOf call,
// instead of each one re-fetching the same (date-independent, request-
// wide-constant) version list. Every other existing caller (unchanged -
// omits cachedVersions) gets the exact same live listVersions() fetch as
// before, byte-identical behavior.
async function versionInForce(dateStr, cachedVersions) {
  const versions = cachedVersions || await listVersions();
  return pickVersionInForce(versions, dateStr);
}

// MySQL source-of-truth feature (2026-12) - ap_daily_attendance wants the
// rule version id that produced a given day's result, for traceability
// (Workbench-readable: "this row was computed under rule version X").
// A thin wrapper rather than changing policyOf/shiftOf's own return shape
// (both deliberately return only the resolved policy/shift sub-object
// today - widening that would be a breaking change for every existing
// caller).
async function versionIdInForce(dateStr, cachedVersions) {
  const version = await versionInForce(dateStr, cachedVersions);
  return version ? version.id : null;
}

// Ensures a version starting exactly at `from` exists (cloning the
// nearest earlier version if not), per handover §6c "This pay cycle /
// Next pay cycle" effective-from mechanic.
async function rvAt(from) {
  const versions = await listVersions();
  const exact = versions.find((v) => v.from === from);
  if (exact) return exact;
  const base = pickVersionInForce(versions, from);
  const created = { id: newId(), from, shifts: clone(base.shifts), policies: clone(base.policies), assignments: clone(base.assignments), changedBy: null, changedAt: Date.now() };
  await saveVersionRecord(created);
  return created;
}

// Applies `mutateFn` to the version starting at `from` AND every later,
// already-scheduled version (a change always cascades forward - handover
// §6c), persisting each one back to Redis. Returns the mutated versions.
async function applyRV(from, mutateFn, by) {
  await rvAt(from);
  const versions = await listVersions();
  const forward = versions.filter((v) => v.from >= from);
  for (const v of forward) {
    mutateFn(v);
    v.changedBy = by || null;
    v.changedAt = Date.now();
    await saveVersionRecord(v);
  }
  return forward;
}

// Saves one shift/policy/assignment object: the target version gets the
// full new value; any LATER, already-scheduled version gets only the
// fields that actually changed (field-level diff-merge, handover §6c
// applyObj) so an unrelated future edit to the same code isn't clobbered.
async function applyObj(from, coll, code, newVal, by) {
  const versions = await listVersions();
  const base = pickVersionInForce(versions, from);
  const baseObj = base[coll][code];
  const changedKeys = baseObj ? Object.keys(newVal).filter((k) => JSON.stringify(baseObj[k]) !== JSON.stringify(newVal[k])) : null;
  const goneKeys = baseObj ? Object.keys(baseObj).filter((k) => !(k in newVal)) : [];
  await applyRV(from, (v) => {
    if (v.from === from || !v[coll][code] || !changedKeys) {
      v[coll][code] = clone(newVal);
    } else {
      changedKeys.forEach((k) => { v[coll][code][k] = clone(newVal[k]); });
      goneKeys.forEach((k) => { delete v[coll][code][k]; });
    }
  }, by);
}

async function deleteFromVersion(from, coll, code, by) {
  await applyRV(from, (v) => { delete v[coll][code]; }, by);
}

// SQL write-path wiring (2026-12) - every employee whose EFFECTIVE shift
// resolves to `shiftCode` in `version`: a direct per-employee override
// (shiftOf's own first-priority branch), OR assignment to a policy whose
// 7-day roster includes this shift code (shiftOf's own fallback branch).
// The assignment model confirmed by reading setAssignment/shiftOf/policyOf
// above is per-employee only (version.assignments[empCode] =
// {policyCode, shiftOverride}) - there is no separate group-level mapping
// to also account for.
function affectedEmpCodesForShiftCode(version, shiftCode) {
  const affectedPolicies = new Set(Object.entries(version.policies || {}).filter(([, g]) => g.days.includes(shiftCode)).map(([k]) => k));
  return Object.entries(version.assignments || {})
    .filter(([, a]) => a.shiftOverride === shiftCode || (a.policyCode && affectedPolicies.has(a.policyCode)))
    .map(([empCode]) => empCode);
}

// Every employee assigned to `policyCode` (direct policyCode match only -
// a shiftOverride does not depend on any policy, per shiftOf's own
// precedence: an override always wins regardless of policyCode).
function affectedEmpCodesForPolicyCode(version, policyCode) {
  return Object.entries(version.assignments || {})
    .filter(([, a]) => a.policyCode === policyCode)
    .map(([empCode]) => empCode);
}

// Fire-and-forget daily-attendance recompute for every employee a
// shift/policy/assignment change affects, from `effectiveFrom` forward -
// lazy-required (see this file's own top comment on the circular-require
// hazard). Pilot-mode-gated like every other recompute trigger; never
// fails the caller's own response, only logged.
function triggerRuleVersionRecompute(effectiveFrom, empCodes, checkSource) {
  if (!apSqlClient.isPilotModeEnabled() || !empCodes || !empCodes.length) return;
  require('./sql/apDailyAttendanceRecomputeService').onRuleVersionChanged(effectiveFrom, empCodes, checkSource).catch((err) => {
    console.error('[attendance-payroll] daily-attendance recompute failed after rule-version change', effectiveFrom, checkSource, err);
  });
}

// ---------------- Shift CRUD (handover §6c shiftForm/saveShift) ----------------

function validateShift({ code, name, off, s, e, req, half, maxIn, graceMin, graceDays, type, veryLateCutoff }) {
  if (!/^[A-Z0-9_-]{1,10}$/.test(code || '')) return 'Shift code: 1-10 letters/numbers.';
  if (!String(name || '').trim()) return 'Shift name is required.';
  if (off) return null;
  if (!s || !e || s === e) return 'Enter a valid start and end time.';
  const reqNum = Number(req), halfNum = Number(half);
  if (!(reqNum > 0 && reqNum <= 24)) return 'Full-day hours must be between 0 and 24.';
  if (!(halfNum > 0 && halfNum < reqNum)) return 'Half-day hours must be more than 0 and less than full-day hours.';
  if (maxIn && t2m(maxIn) < t2m(s)) return 'Last on-time IN cannot be before the start time.';
  const graceMinNum = Number(graceMin) || 0, graceDaysNum = Math.round(Number(graceDays) || 0);
  if (graceMinNum < 0 || graceMinNum > 120 || graceDaysNum < 0) return 'Grace must be 0-120 minutes, grace occasions must be 0 or more.';
  if (type && type !== 'FLEXI' && type !== 'FIXED') return 'Shift type must be FLEXI or FIXED.';
  if (veryLateCutoff && t2m(veryLateCutoff) < t2m(s)) return 'Very-late cutoff cannot be before the start time.';
  return null;
}

async function saveShift({ effectiveFrom, isNew, code, name, off, s, e, req, half, maxIn, graceMin, graceDays, lateAct, type, veryLateCutoff, by }) {
  const upperCode = String(code || '').trim().toUpperCase();
  const error = validateShift({ code: upperCode, name, off, s, e, req, half, maxIn, graceMin, graceDays, type, veryLateCutoff });
  if (error) return { ok: false, error };
  const version = await versionInForce(effectiveFrom);
  if (isNew && version.shifts[upperCode]) return { ok: false, error: 'Shift code ' + upperCode + ' already exists.' };
  if (!isNew && off && version.shifts[upperCode] && !version.shifts[upperCode].off) {
    const versions = await listVersions();
    const stillUsedAsOverride = versions.some((v) => v.from >= effectiveFrom && Object.values(v.assignments || {}).some((a) => a.shiftOverride === upperCode));
    if (stillUsedAsOverride) return { ok: false, error: upperCode + ' is an employee override - remove the override first.' };
  }
  const value = off ? { name: String(name).trim(), off: true } : {
    name: String(name).trim(), s, e, req: Number(req), half: Number(half),
    maxIn: maxIn || '', graceMin: Number(graceMin) || 0, graceDays: Math.round(Number(graceDays) || 0), lateAct: lateAct || 'HD',
    type: (type === 'FLEXI' || type === 'FIXED') ? type : 'FIXED', veryLateCutoff: veryLateCutoff || ''
  };
  await applyObj(effectiveFrom, 'shifts', upperCode, value, by);
  triggerRuleVersionRecompute(effectiveFrom, affectedEmpCodesForShiftCode(version, upperCode), 'shift-saved');
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'shift-saved', before: version.shifts[upperCode] || null, after: value, source: by || null });
  return { ok: true, code: upperCode };
}

async function deleteShift(effectiveFrom, code, by) {
  const version = await versionInForce(effectiveFrom);
  const usedByPolicy = Object.entries(version.policies).filter(([, g]) => g.days.includes(code)).map(([k]) => k);
  const usedByAssignment = Object.entries(version.assignments || {}).filter(([, a]) => a.shiftOverride === code).map(([k]) => k);
  if (usedByPolicy.length || usedByAssignment.length) {
    return { ok: false, error: code + ' is in use (policy roster and/or an employee override) - change those first.' };
  }
  await deleteFromVersion(effectiveFrom, 'shifts', code, by);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'shift-deleted', before: version.shifts[code] || null, after: null, source: by || null });
  return { ok: true };
}

// ---------------- Policy (shift group) CRUD (handover §6c grpForm/saveGrp) ----------------

function validatePolicy({ code, name, days, otHalf, otFull, offHalf, offFull, coValid, otThresholdMin, otRoundingMin }, shiftsInVersion) {
  if (!/^[A-Z0-9_-]{1,12}$/.test(code || '')) return 'Policy code: 1-12 letters/numbers.';
  if (!String(name || '').trim()) return 'Policy name is required.';
  if (!Array.isArray(days) || days.length !== 7) return 'A full 7-day roster is required.';
  const hasWorkingDay = days.some((d) => shiftsInVersion[d] && !shiftsInVersion[d].off);
  if (!hasWorkingDay) return 'Roster needs at least one working day.';
  const oh = Number(otHalf), of = Number(otFull), wh = Number(offHalf), wf = Number(offFull);
  if (!(oh > 0 && of > oh)) return 'Comp-off hours: the "1 Comp-off" OT value must be more than the "0.5" value.';
  if (!(wh > 0 && wf > wh)) return 'Comp-off hours: the "1 Comp-off" off-day value must be more than the "0.5" value.';
  if (coValid !== 'month' && coValid !== 'cycle' && !(Number.isFinite(Number(coValid)) && Number(coValid) >= 1)) {
    return 'Comp-off validity must be "month", "cycle", or a number of days.';
  }
  if (otThresholdMin != null && !(Number(otThresholdMin) >= 0)) return 'OT threshold must be 0 or more minutes.';
  if (otRoundingMin != null && !(Number(otRoundingMin) >= 1)) return 'OT rounding must be at least 1 minute.';
  return null;
}

async function savePolicy({ effectiveFrom, isNew, code, name, days, pxLop, latePer, multi, otCO, otHalf, otFull, offHalf, offFull, coValid, coAutoAdj, otThresholdMin, otRoundingMin, by }) {
  const upperCode = String(code || '').trim().toUpperCase();
  const version = await versionInForce(effectiveFrom);
  const error = validatePolicy({ code: upperCode, name, days, otHalf, otFull, offHalf, offFull, coValid, otThresholdMin, otRoundingMin }, version.shifts);
  if (error) return { ok: false, error };
  if (isNew && version.policies[upperCode]) return { ok: false, error: 'Policy ' + upperCode + ' already exists.' };
  const value = {
    name: String(name).trim(), days: days.slice(),
    pxLop: Number(pxLop) === 0.5 ? 0.5 : 1,
    latePer: Math.max(0, Math.round(Number(latePer) || 0)),
    multi: Boolean(multi), otCO: Boolean(otCO),
    otHalf: Number(otHalf), otFull: Number(otFull),
    offHalf: Number(offHalf), offFull: Number(offFull),
    coValid: (coValid === 'month' || coValid === 'cycle') ? coValid : Math.max(1, Math.round(Number(coValid))),
    coAutoAdj: Boolean(coAutoAdj),
    otThresholdMin: otThresholdMin != null ? Math.round(Number(otThresholdMin)) : 30,
    otRoundingMin: otRoundingMin != null ? Math.round(Number(otRoundingMin)) : 15
  };
  await applyObj(effectiveFrom, 'policies', upperCode, value, by);
  triggerRuleVersionRecompute(effectiveFrom, affectedEmpCodesForPolicyCode(version, upperCode), 'policy-saved');
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'policy-saved', before: version.policies[upperCode] || null, after: value, source: by || null });
  return { ok: true, code: upperCode };
}

async function deletePolicy(effectiveFrom, code, by) {
  const version = await versionInForce(effectiveFrom);
  const assignedCount = Object.values(version.assignments || {}).filter((a) => a.policyCode === code).length;
  if (assignedCount) return { ok: false, error: assignedCount + ' employee(s) are on this policy - move them first.' };
  if (Object.keys(version.policies).length < 2) return { ok: false, error: 'At least one policy is required.' };
  await deleteFromVersion(effectiveFrom, 'policies', code, by);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'policy-deleted', before: version.policies[code] || null, after: null, source: by || null });
  return { ok: true };
}

// ---------------- Employee assignment (handover §5 ap_shift_assign) ----------------
// Deliberately NO automatic "default policy by department" inference -
// the handover names this as a fallback but never specifies which real
// department maps to which policy, and guessing a business rule here
// would risk silently mis-paying someone. Every employee is unassigned
// (no shift resolves, engine treats the day as not evaluable) until HR
// explicitly assigns them - individually or via bulkAssign below, which
// is an explicit HR action, not a hidden default. Flagged to the user.

async function setAssignment({ effectiveFrom, empCode, policyCode, shiftOverride, by }) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  if (!(employees || []).some((e) => e.employeeId === empCode)) return { ok: false, error: 'Unknown employee code.' };
  const version = await versionInForce(effectiveFrom);
  if (policyCode && !version.policies[policyCode]) return { ok: false, error: 'Unknown policy code.' };
  if (shiftOverride && !version.shifts[shiftOverride]) return { ok: false, error: 'Unknown shift code.' };
  const value = { policyCode: policyCode || null, shiftOverride: shiftOverride || null };
  await applyObj(effectiveFrom, 'assignments', empCode, value, by);
  triggerRuleVersionRecompute(effectiveFrom, [empCode], 'assignment-saved');
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'assignment-saved', before: version.assignments[empCode] || null, after: value, source: by || null });
  return { ok: true };
}

async function bulkAssign({ effectiveFrom, empCodes, policyCode, shiftOverride, by }) {
  const results = [];
  for (const empCode of empCodes || []) {
    results.push(Object.assign({ empCode }, await setAssignment({ effectiveFrom, empCode, policyCode, shiftOverride, by })));
  }
  return results;
}

// Resolves which POLICY (shift group) applies to an employee on a given
// date, independent of any per-day shift override - Phase 3's punch flow
// needs this on its own (e.g. the policy's own `multi` flag), separate
// from shiftOf's resolved shift-for-the-day.
async function policyOf(empCode, dateStr, cachedVersions) {
  const version = await versionInForce(dateStr, cachedVersions);
  const asg = version.assignments[empCode];
  if (!asg || !asg.policyCode || !version.policies[asg.policyCode]) return null;
  return Object.assign({ code: asg.policyCode }, version.policies[asg.policyCode]);
}

// Resolves which shift (code + full definition) applies to an employee
// on a given date - null if unassigned (see the no-default note above).
async function shiftOf(empCode, dateStr, cachedVersions) {
  const version = await versionInForce(dateStr, cachedVersions);
  const asg = version.assignments[empCode];
  if (!asg) return null;
  if (asg.shiftOverride && version.shifts[asg.shiftOverride]) {
    return Object.assign({ code: asg.shiftOverride }, version.shifts[asg.shiftOverride]);
  }
  if (!asg.policyCode || !version.policies[asg.policyCode]) return null;
  const policy = version.policies[asg.policyCode];
  const dow = new Date(dateStr + 'T00:00:00').getDay();
  const code = policy.days[dow];
  if (!version.shifts[code]) return null;
  return Object.assign({ code, grp: asg.policyCode }, version.shifts[code]);
}

module.exports = {
  SEED_SHIFTS, SEED_POLICIES,
  listVersions, versionInForce, versionIdInForce, rvAt, applyRV, applyObj,
  saveShift, deleteShift, savePolicy, deletePolicy,
  setAssignment, bulkAssign, shiftOf, policyOf
};
