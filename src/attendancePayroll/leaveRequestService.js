// Attendance & Payroll (WI) - ap_leave_requests (handover §5/§7/§8). The
// Phase 3 read query (isWfhApprovedToday) plus, from Phase 4, the real
// apply/approve workflow: PL/ML/BL/CO/WFH requests, a pay-cycle closed-
// date lock (handover §8.5), and a balance check at BOTH apply and
// approve time (handover §9 - "Comp-off balance never goes below zero",
// and the same discipline for PL/ML/BL).
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');
const ruleVersionEngine = require('./ruleVersionEngine');
const payCycleService = require('./payCycleService');

const PREFIX = 'ap-leave-request:';
const IDS_KEY = 'ap-leave-request-ids';
const AUDIT_GROUP = 'attendance-payroll-leave-requests';
const REQUEST_TYPES = ['PL', 'ML', 'BL', 'CO', 'WFH'];
const BALANCE_CHECKED_TYPES = ['PL', 'ML', 'BL', 'CO']; // WFH is capacity-capped elsewhere, not a day-balance type

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function listRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => b.appliedAt - a.appliedAt);
  } catch (err) { return []; }
}
async function getRecord(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function saveRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(IDS_KEY, record.id);
  return record;
}
async function listForEmployee(empCode) {
  return (await listRecords()).filter((r) => r.empCode === empCode);
}

// True if empCode has an Approved WFH request covering dateStr.
async function isWfhApprovedToday(empCode, dateStr) {
  const all = await listRecords();
  return all.some((r) => r.empCode === empCode && r.type === 'WFH' && r.status === 'Approved' && r.from <= dateStr && dateStr <= r.to);
}

// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - every
// lookup below now accepts an OPTIONAL `cachedAll` (the exact shape
// listRecords() returns), used instead of a fresh listRecords() call
// when supplied. A caller evaluating many employees/dates in one
// request (reportsService.attendanceReportData's evalRange loop) fetches
// listRecords() ONCE and threads it through, instead of each of these
// 1000s of calls re-scanning the whole leave-requests table itself.
// Every OTHER existing caller (unchanged - omits cachedAll) gets the
// exact same live listRecords() fetch as before, byte-identical
// behavior - this is purely an optional fast path, never a required one.

// The FULL Approved WFH record covering dateStr (or null) - WFH rule FINAL
// (direct instruction, 2026-12): attendanceEngine's own WFH overlay needs
// the record itself (its session, id, approval trail), not just the
// boolean isWfhApprovedToday already gives punchService for the punch flow.
async function wfhApprovedRecordFor(empCode, dateStr, cachedAll) {
  const all = cachedAll || await listRecords();
  return all.find((r) => r.empCode === empCode && r.type === 'WFH' && r.status === 'Approved' && r.from <= dateStr && dateStr <= r.to) || null;
}

// An Approved, NON-WFH, half-day leave record for this EXACT date (or
// null) - only ever needed for the "½-day WFH + approved ½-day leave on
// the SAME date" split case (WFH rule FINAL, part A) - a half-day request
// is always for a single date (from === to, enforced at createRequest),
// so an exact-date match is correct and sufficient.
async function approvedHalfLeaveFor(empCode, dateStr, cachedAll) {
  const all = cachedAll || await listRecords();
  return all.find((r) => r.empCode === empCode && r.type !== 'WFH' && r.status === 'Approved' && r.session !== 'full' && r.from === dateStr && r.to === dateStr) || null;
}

// An Approved, NON-WFH, FULL-session leave record covering dateStr (or
// null) - Leave overlay (direct instruction, 2026-12): attendanceEngine's
// evalDay short-circuits on this BEFORE any punch evaluation, mirroring
// the demo's own leaveOn()+getDaysRaw's full-day branch. A full-day leave
// CAN span several dates (unlike the half-day, single-date-only shape
// above), so this is a range match like wfhApprovedRecordFor, not an
// exact-date one.
async function approvedFullLeaveFor(empCode, dateStr, cachedAll) {
  const all = cachedAll || await listRecords();
  return all.find((r) => r.empCode === empCode && r.type !== 'WFH' && r.status === 'Approved' && r.session === 'full' && r.from <= dateStr && dateStr <= r.to) || null;
}

// Working days (per the employee's own roster, non-off days) in
// [from, to] inclusive - "days = working days of the employee's own
// shift roster (no sandwich rule)" per the handover's Leave section.
async function workingDaysCount(empCode, from, to) {
  let count = 0;
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    const ds = payCycleService.ymd(d);
    const shift = await ruleVersionEngine.shiftOf(empCode, ds);
    if (shift && !shift.off) count++;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return count;
}

// Off days (weekly off/holiday, per the employee's own roster) in
// [from, to] inclusive - WFH rule FINAL (direct instruction, 2026-12):
// WFH is the one request type allowed to span off-days at all (for the
// off-day auto-Comp-off credit), tracked separately from working days
// (wdays) as odays, so the monthly WFH cap can count wdays only.
async function offDaysCount(empCode, from, to) {
  let count = 0;
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    const ds = payCycleService.ymd(d);
    const shift = await ruleVersionEngine.shiftOf(empCode, ds);
    if (shift && shift.off) count++;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return count;
}

// This employee's own already Approved/Pending requests of `type`,
// EXCLUDING `excludeId` - used to compute "available minus what's
// already spoken for" at apply/approve time, without double-booking.
async function committedDaysExcluding(empCode, type, excludeId) {
  const all = await listForEmployee(empCode);
  return all.filter((r) => r.type === type && r.id !== excludeId && ['Approved', 'Pending'].includes(r.status))
    .reduce((a, r) => a + r.days, 0);
}

// GAP FIX (direct instruction, 2026-12) - WFH monthly cap: ported from the
// demo's own wfhUsed(), counting WORKING days only (wdays, never odays -
// see offDaysCount's own comment on why the two are tracked separately).
// `ym` is a 'YYYY-MM' month key (handover/demo convention - the request's
// own `from` date decides which month it counts against).
async function wfhMonthlyUsed(empCode, ym, excludeId) {
  const all = await listForEmployee(empCode);
  return all.filter((r) => r.type === 'WFH' && r.id !== excludeId && ['Approved', 'Pending'].includes(r.status) && r.from.slice(0, 7) === ym)
    .reduce((a, r) => a + (r.wdays != null ? r.wdays : r.days), 0);
}

// GAP FIX (direct instruction, 2026-12) - never rejects: a WFH request past
// the monthly cap is still created/previewed normally (same "With HOD"
// Pending flow as any other WFH request) - this only computes a POLICY
// FLAG the HOD sees at decision time, exactly like the demo's own
// "exceeds the monthly cap... HOD sees a policy flag" note. Computed here,
// inside both previewRequest AND createRequest (never only in a client-side
// preview), so it can never be bypassed by calling the create API directly.
async function wfhCapFlagFor(empCode, from, wdays, excludeId) {
  if (!wdays) return null;
  const policyService = require('./policyService');
  const policy = await policyService.getPolicy();
  const cap = Number(policy.wfhMonthlyCap) || 0;
  const ym = from.slice(0, 7);
  const used = await wfhMonthlyUsed(empCode, ym, excludeId);
  const left = cap - used;
  if (wdays <= left) return null;
  return { cap, used, requestedWorkingDays: wdays, exceededBy: Math.round((wdays - left) * 100) / 100 };
}

async function availableBalanceFor(empCode, type, excludeId) {
  const committed = await committedDaysExcluding(empCode, type, excludeId);
  if (type === 'CO') {
    const coLedgerService = require('./coLedgerService');
    return (await coLedgerService.availableBalance(empCode)) - committed;
  }
  const leaveService = require('./leaveService');
  const balances = await leaveService.balancesFor(empCode);
  return (balances[type] || 0) - committed;
}

function anyDateInClosedCycle(from, to) {
  let d = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (d <= end) {
    if (payCycleService.isDateInClosedCycle(payCycleService.ymd(d))) return true;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return false;
}

// Dry-run version of createRequest's own validation (demo's own lvCalc/
// lvCheck live-preview, before the apply form is actually submitted) -
// reuses the exact same helpers (workingDaysCount/availableBalanceFor/
// anyDateInClosedCycle) so a preview can never disagree with what the
// real submit would decide; writes nothing, ever.
async function previewRequest({ empCode, type, session, from, to }) {
  if (!REQUEST_TYPES.includes(type)) return { ok: false, error: 'Unknown leave type.' };
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const sess = session || 'full';
  if (sess !== 'full' && from !== to) return { ok: false, error: 'A half-day session is only valid for a single date.' };
  if (anyDateInClosedCycle(from, to)) return { ok: false, error: 'One or more of these dates are in a closed pay cycle and can no longer be applied for.' };
  const workingDays = await workingDaysCount(empCode, from, to);
  // WFH rule FINAL (direct instruction, 2026-12), part C: WFH may span
  // weekly-off/holiday dates (for the off-day auto-Comp-off credit) - the
  // "no working day in range" rejection only ever applies to non-WFH
  // leave types, which have no use for an off-day date at all.
  let wdays = null; let odays = null; let days;
  if (type === 'WFH') {
    if (sess === 'full') {
      wdays = workingDays;
      odays = await offDaysCount(empCode, from, to);
    } else {
      // half session is always a single date (enforced above) - that one
      // date is either working (wdays=0.5) or off (odays=0.5), never both.
      const isOff = workingDays === 0;
      wdays = isOff ? 0 : 0.5;
      odays = isOff ? 0.5 : 0;
    }
    days = wdays + odays;
    if (days <= 0) return { ok: false, error: 'No day falls in this date range.' };
  } else {
    days = sess === 'full' ? workingDays : 0.5;
    if (days <= 0) return { ok: false, error: 'No working day falls in this date range.' };
  }
  let available = null;
  if (BALANCE_CHECKED_TYPES.includes(type)) {
    available = await availableBalanceFor(empCode, type, null);
    if (days > available) {
      return { ok: false, error: type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + type + ' balance for this request.', days, workingDays, available };
    }
  }
  const capFlag = type === 'WFH' ? await wfhCapFlagFor(empCode, from, wdays, null) : null;
  return { ok: true, days, workingDays, available, wdays, odays, capFlag };
}

async function createRequest({ empCode, type, session, from, to, reason, workPlan, by }) {
  if (!REQUEST_TYPES.includes(type)) return { ok: false, error: 'Unknown leave type.' };
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  if (!from || !to || from > to) return { ok: false, error: 'Enter a valid date range.' };
  const sess = session || 'full';
  if (sess !== 'full' && from !== to) return { ok: false, error: 'A half-day session is only valid for a single date.' };
  // handover §8.5 - a date in a closed pay cycle is locked, no new
  // application against it is ever accepted.
  if (anyDateInClosedCycle(from, to)) return { ok: false, error: 'One or more of these dates are in a closed pay cycle and can no longer be applied for.' };
  if (type === 'WFH' && !workPlan) return { ok: false, error: 'A work plan is required for WFH.' };

  const workingDays = await workingDaysCount(empCode, from, to);
  // WFH rule FINAL (direct instruction, 2026-12), part C: WFH may span
  // weekly-off/holiday dates - wdays/odays tracked separately so the
  // monthly WFH cap can count wdays only (see leaveService.js's own cap
  // check, which reads this field).
  let wdays = null; let odays = null; let days;
  if (type === 'WFH') {
    if (sess === 'full') {
      wdays = workingDays;
      odays = await offDaysCount(empCode, from, to);
    } else {
      // half session is always a single date (enforced above) - that one
      // date is either working (wdays=0.5) or off (odays=0.5), never both.
      const isOff = workingDays === 0;
      wdays = isOff ? 0 : 0.5;
      odays = isOff ? 0.5 : 0;
    }
    days = wdays + odays;
    if (days <= 0) return { ok: false, error: 'No day falls in this date range.' };
  } else {
    days = sess === 'full' ? workingDays : 0.5;
    if (days <= 0) return { ok: false, error: 'No working day falls in this date range.' };
  }

  if (BALANCE_CHECKED_TYPES.includes(type)) {
    const available = await availableBalanceFor(empCode, type, null);
    if (days > available) {
      return { ok: false, error: type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + type + ' balance for this request.' };
    }
  }

  const capFlag = type === 'WFH' ? await wfhCapFlagFor(empCode, from, wdays, null) : null;
  const record = {
    id: newId(), empCode, empName: emp.name, type, session: sess, from, to, days,
    ...(type === 'WFH' ? { wdays, odays } : {}),
    ...(capFlag ? { capFlag } : {}),
    reason: reason || '', workPlan: workPlan || '',
    status: 'Pending', trail: [{ s: 'Applied', at: Date.now(), by: by || empCode }],
    appliedAt: Date.now()
  };
  await saveRecord(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'applied', before: null, after: record, source: by || empCode });
  return { ok: true, record };
}

// 'Review' (Console Phase 2 "act" write-hook, direct instruction) - HR
// sends a request back to the employee for clarification, same meaning as
// the demo's own act(k,id,'Review') ("forward"). Unlike Approved/Rejected
// this is NOT a final decision - no balance check, and the employee can
// bring it back to Pending via the EXISTING resubmit path below (widened
// to accept 'Review' the same way it already accepts 'Rejected').
async function decideRequest(id, decision, by) {
  if (decision !== 'Approved' && decision !== 'Rejected' && decision !== 'Review') return { ok: false, error: 'Invalid decision.' };
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'That request has already been decided.' };
  if (anyDateInClosedCycle(record.from, record.to)) return { ok: false, error: 'This request\'s dates are now in a closed pay cycle and can no longer be decided.' };
  if (decision === 'Approved' && BALANCE_CHECKED_TYPES.includes(record.type)) {
    const available = await availableBalanceFor(record.empCode, record.type, record.id);
    if (record.days > available) {
      return { ok: false, error: record.type === 'CO' ? 'No valid approved Comp-off credit covers this request.' : 'Insufficient ' + record.type + ' balance to approve this.' };
    }
  }
  const updated = Object.assign({}, record, {
    status: decision,
    trail: record.trail.concat([{ s: decision, at: Date.now(), by: by || null }])
  });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'decided', before: record, after: updated, source: by || null });
  return { ok: true, record: updated };
}

// Employee's own request, self-service (handover's demo cancelReq/
// resubmit - confirmed, by grepping every call site in demo-engine.js,
// to be used ONLY for leave/WFH requests ('L' key) - the demo's own
// REGS array/'else' branch is dead code, never populated or called).
// Only the requester may cancel/resubmit their own request - enforced
// by the caller (attendxRoutes.js) checking req.apEmployee.empCode
// against the fetched record BEFORE calling either of these, same
// ownership-check convention every other employee-scoped route here
// already uses.
async function cancelRequest(id, by) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Pending') return { ok: false, error: 'Only a Pending request can be cancelled.' };
  const updated = Object.assign({}, record, {
    status: 'Cancelled',
    trail: record.trail.concat([{ s: 'Cancelled', at: Date.now(), by: by || null }])
  });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'cancelled', before: record, after: updated, source: by || null });
  return { ok: true, record: updated };
}

async function resubmitRequest(id, by) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'Rejected' && record.status !== 'Review') return { ok: false, error: 'Only a Rejected or sent-back-for-review request can be resubmitted.' };
  if (anyDateInClosedCycle(record.from, record.to)) return { ok: false, error: 'This request\'s dates are now in a closed pay cycle and can no longer be resubmitted.' };
  const updated = Object.assign({}, record, {
    status: 'Pending',
    trail: record.trail.concat([{ s: 'Resubmitted', at: Date.now(), by: by || null }])
  });
  await saveRecord(updated);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'resubmitted', before: record, after: updated, source: by || null });
  return { ok: true, record: updated };
}

module.exports = {
  PREFIX, IDS_KEY, REQUEST_TYPES,
  listRecords, listForEmployee, getRecord, isWfhApprovedToday,
  wfhApprovedRecordFor, approvedHalfLeaveFor, approvedFullLeaveFor,
  workingDaysCount, offDaysCount, availableBalanceFor, createRequest, decideRequest, previewRequest,
  wfhMonthlyUsed, wfhCapFlagFor, cancelRequest, resubmitRequest
};
