// Attendance & Payroll (WI) - Phase 4: the Comp-off ledger (handover §5/
// §6.1 - "auto credit, HOD approval, expiry, FIFO use"). Ported from the
// demo's own coLedger(). Credits come from evalDay's own `co` field
// (earned on an off-day/holiday, or via OT - handover §6c); demand comes
// from approved/pending CO-type leave requests plus, for policies with
// coAutoAdj, past Absent/Single-Punch days. FIFO-matched against the
// nearest-expiring credit first.
//
// Scope note (not in the demo, a real-system necessity): the demo
// iterates its own small, fixed CYCLES array. A real employee's history
// is open-ended, so this scans a bounded trailing window
// (CO_LEDGER_LOOKBACK_DAYS) instead of "forever" - long enough to cover
// even the longest Comp-off validity (SITE's own 30 days) plus margin,
// short enough to stay fast. Anything earned before that window has
// already either been used or lapsed, so it cannot affect a CURRENT
// balance - this bound never changes what the ledger reports today.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');
const attendanceEngine = require('./attendanceEngine');
const ruleVersionEngine = require('./ruleVersionEngine');
const payCycleService = require('./payCycleService');
const leaveRequestService = require('./leaveRequestService');
// SQL write-path wiring (2026-12, direct instruction) - recompute trigger
// only (safe eager top-level require: attendanceEngine.js's own require
// chain never requires this file back, so no circular-require risk, same
// reasoning as outdoorRequestService.js). NOTE: there is deliberately NO
// SQL mirror-write of the comp-off decision itself here yet -
// apCompOffSqlService.js's schema assumes the Late/Grace/OT Phase 4
// "nightly-generate a Pending row, then decide it" workflow, which this
// real service does not implement (decideCoCredit below has no
// corresponding "generate" step - resolveCoApproval computes Pending/
// Approved live instead). Wiring decideCoCredit to apCompOffSqlService.decideCredit
// as-is would find no row to UPDATE on every real call. Flagged back to
// the user as an open item rather than forcing a mismatched write.
const apSqlClient = require('./sql/apSqlClient');
const apDailyAttendanceRecomputeService = require('./sql/apDailyAttendanceRecomputeService');

const CO_LEDGER_LOOKBACK_DAYS = 90;
const APPROVAL_PREFIX = 'ap-co-approval:';
const AUDIT_GROUP = 'attendance-payroll-co-approval';
// Ported from the demo's own coLedger() - a worked-hours/OT credit with no
// explicit HOD decision auto-approves after this many days (handover's own
// auto-approval timeout, same as the demo's `(TODAY-pd(d.date))/864e5>=4`).
const CO_AUTO_APPROVE_DAYS = 4;

function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00');
  return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

async function coExpiryFor(empCode, earnedDs) {
  const policy = await ruleVersionEngine.policyOf(empCode, earnedDs);
  const validity = policy ? policy.coValid : 'month';
  const d = new Date(earnedDs + 'T00:00:00');
  if (validity === 'month') return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  if (validity === 'cycle') return payCycleService.ymd(payCycleService.cycleEndForDate(earnedDs));
  return addDays(earnedDs, Number(validity) || 30);
}

function approvalKey(empCode, date) { return empCode + '|' + date; }

async function getCoApproval(empCode, date) {
  const redis = apStore.getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(APPROVAL_PREFIX + approvalKey(empCode, date));
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}

async function saveCoApproval(empCode, date, record) {
  const redis = apStore.getClient();
  if (!redis) return null;
  await redis.set(APPROVAL_PREFIX + approvalKey(empCode, date), JSON.stringify(record));
  return record;
}

// This employee's own HR-column "Reporting Manager" name - the same data
// every other HOD-name display in this app already reads (handover has no
// separate "Comp-off approver" concept of its own) - used as the `by` name
// on a 4-day auto-approval (GAP FIX, direct instruction, 2026-12), mirroring
// the demo's own `l1Name(empId)`.
async function reportingManagerNameFor(empCode) {
  const { employees, reportingManagerNames } = await employeeService.getEmployeeData().catch(() => ({ employees: [], reportingManagerNames: new Map() }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  if (!emp) return null;
  return (reportingManagerNames && reportingManagerNames.get(emp.reportingManagerKey)) || emp.reportingManager || null;
}

// GAP FIX (direct instruction, 2026-12): a worked-hours/OT-based Comp-off
// credit (holiday/weekly-off punch-work, Site OT) goes through HOD approval
// exactly like the demo's own COAPP - 'Pending' until an explicit decision,
// or auto-'Approved' after CO_AUTO_APPROVE_DAYS with no decision. Only an
// Approved credit is ever usable (buildLedger's own `rem` gate below).
// Precedence (matches the demo's own `coLedger()` exactly): an EXPLICIT
// decision always wins, even over a WFH-sourced credit's own auto-approval
// - then a WFH-sourced credit auto-approves from its own WFH's Approved
// trail - then the 4-day timeout - otherwise Pending.
async function resolveCoApproval(empCode, d, now) {
  const explicit = await getCoApproval(empCode, d.date);
  if (explicit) return explicit;
  if (d.coWfh) {
    const wf = await leaveRequestService.getRecord(d.coWfh);
    const approvedEntry = wf && (wf.trail || []).slice().reverse().find((t) => t.s === 'Approved');
    return { st: 'Approved', by: approvedEntry ? approvedEntry.by : null, on: approvedEntry ? approvedEntry.at : null, auto: true, coWfh: d.coWfh };
  }
  const daysSince = Math.round((now - new Date(d.date + 'T00:00:00')) / 86400000);
  if (daysSince >= CO_AUTO_APPROVE_DAYS) {
    return { st: 'Approved', by: await reportingManagerNameFor(empCode), on: addDays(d.date, 1), auto: true };
  }
  return { st: 'Pending', by: null, on: null };
}

// The one explicit HOD action on a worked-hours/OT credit (GAP FIX, direct
// instruction, 2026-12) - mirrors the demo's own `coAct(key,st)`: always
// overwrites (an HOD may change their mind), no "already decided" lock,
// since a Comp-off credit decision isn't a one-shot workflow step the way
// leaveRequestService.decideRequest's leave/WFH approval is.
async function decideCoCredit(empCode, date, decision, by) {
  if (decision !== 'Approved' && decision !== 'Rejected') return { ok: false, error: 'Invalid decision.' };
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  if (!(employees || []).some((e) => e.employeeId === empCode)) return { ok: false, error: 'Unknown employee code.' };
  const before = await getCoApproval(empCode, date);
  const record = { st: decision, by: by || null, on: payCycleService.ymd(new Date()) };
  await saveCoApproval(empCode, date, record);
  // SQL write-path wiring (2026-12) - recompute trigger only, see this
  // file's own top-of-file comment for why there is no SQL DATA mirror
  // (an `ap_comp_off` row for the credit itself) here yet. Fire-and-forget,
  // same convention as every other recompute trigger - never fails the
  // decision response, only logged.
  if (apSqlClient.isPilotModeEnabled()) {
    apDailyAttendanceRecomputeService.onCompOffDecided(empCode, date, 'co-decide').catch((err) => {
      console.error('[attendance-payroll] daily-attendance recompute failed after comp-off decision', empCode, date, err);
    });
  }
  const auditEntry = { action: 'decided', before, after: Object.assign({ empCode, date }, record), source: by || null };
  // Every comp-off DECISION (who decided what, when, approved vs rejected)
  // is auditable in SQL even while the credit DATA itself still lives only
  // in Upstash (above) - this is the one condition that makes deferring
  // the full ap_comp_off data mirror to Phase 4 safe: an HR/owner can
  // always answer "who approved/rejected this comp-off and when" via
  // v_audit_readable, in pilot AND production, before that larger mirror
  // lands. The SQL mirror itself (apAuditSqlService.logSettingsAudit, with
  // durable retry) now happens generically for EVERY attendance-payroll-*
  // audit event via apAuditMirrorHook.js's own wrap of
  // settingsAuditLog.logSettingsAudit (2026-12) - no per-call-site mirror
  // needed here any more (an earlier version of this line duplicated that
  // call directly, which is now redundant and was removed).
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, auditEntry);
  return { ok: true, record };
}

async function buildLedger(empCode, now) {
  now = now || new Date();
  const todayYmd = payCycleService.ymd(now);
  const sinceYmd = addDays(todayYmd, -CO_LEDGER_LOOKBACK_DAYS);

  const days = await attendanceEngine.evalRange(empCode, sinceYmd, todayYmd);
  const credits = [];
  for (const d of days) {
    if (d.co > 0) {
      const exp = await coExpiryFor(empCode, d.date);
      const approval = await resolveCoApproval(empCode, d, now);
      const credit = {
        date: d.date, days: d.co, why: d.coWhy, exp, used: 0,
        st: approval.st, by: approval.by, on: approval.on,
        rem: approval.st === 'Approved' ? d.co : 0
      };
      if (d.coWfh) credit.coWfh = d.coWfh;
      credits.push(credit);
    }
  }
  credits.sort((a, b) => a.exp.localeCompare(b.exp) || a.date.localeCompare(b.date));

  // Demand: approved/pending CO-type leave requests, expanded per
  // working day in range (handover - "CO ... applied through the same
  // leave-application workflow").
  const leaveRows = await leaveRequestService.listRecords();
  const demands = [];
  for (const l of leaveRows) {
    if (l.empCode !== empCode || l.type !== 'CO' || !['Approved', 'Pending'].includes(l.status)) continue;
    for (const ds of attendanceEngine.dateRange(l.from, l.to)) {
      const shift = await ruleVersionEngine.shiftOf(empCode, ds);
      if (shift && shift.off) continue;
      demands.push({ ds, need: l.session === 'full' ? 1 : 0.5, kind: l.status === 'Approved' ? 'leave' : 'pending' });
    }
  }
  // Auto-adjust: past Absent/Single-Punch days, only for policies with
  // coAutoAdj on (handover - SITE: "Auto Adjust Against Absent Days").
  for (const d of days) {
    if (d.date >= todayYmd) continue;
    if (d.status !== 'A' && d.status !== 'MP') continue;
    const policy = await ruleVersionEngine.policyOf(empCode, d.date);
    if (!policy || !policy.coAutoAdj) continue;
    demands.push({ ds: d.date, need: d.status === 'MP' ? (policy.pxLop == null ? 1 : policy.pxLop) : 1, kind: 'adj' });
  }
  demands.sort((a, b) => a.ds.localeCompare(b.ds) || (a.kind === 'adj') - (b.kind === 'adj'));

  const uses = [];
  for (const x of demands) {
    let need = x.need, got = 0;
    for (const c of credits) {
      if (need <= 0) break;
      if (c.rem <= 0 || c.date >= x.ds || c.exp < x.ds) continue;
      const take = Math.min(c.rem, need);
      c.rem -= take; c.used += take; need -= take; got += take;
    }
    if (x.kind !== 'adj' || got > 0) uses.push(Object.assign({}, x, { got, short: x.need - got }));
  }

  let avail = 0, lapsed = 0, pendApproval = 0, earned = 0;
  for (const c of credits) {
    earned += c.days;
    if (c.st === 'Pending') pendApproval += c.days;
    if (c.st === 'Approved') {
      if (c.exp < todayYmd) lapsed += c.rem;
      else avail += c.rem;
    }
  }

  return {
    credits, uses, avail, lapsed, pendApproval, earned,
    usedLeave: uses.filter((u) => u.kind === 'leave').reduce((a, u) => a + u.got, 0),
    usedAdj: uses.filter((u) => u.kind === 'adj').reduce((a, u) => a + u.got, 0),
    reserved: uses.filter((u) => u.kind === 'pending').reduce((a, u) => a + u.got, 0)
  };
}

async function availableBalance(empCode, now) {
  const ledger = await buildLedger(empCode, now);
  return ledger.avail;
}

module.exports = { CO_LEDGER_LOOKBACK_DAYS, CO_AUTO_APPROVE_DAYS, coExpiryFor, buildLedger, availableBalance, decideCoCredit, getCoApproval };
