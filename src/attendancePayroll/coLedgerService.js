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
// SQL write-path wiring (2026-12, direct instruction) - recompute
// trigger (safe eager top-level require: attendanceEngine.js's own
// require chain never requires this file back, so no circular-require
// risk, same reasoning as outdoorRequestService.js).
const apSqlClient = require('./sql/apSqlClient');
const apDailyAttendanceRecomputeService = require('./sql/apDailyAttendanceRecomputeService');
// Late/Grace/OT Phase 4 (ROADMAP C22) + comp-off SQL mirror (ROADMAP
// C24), built together per that item's own stated reasoning. No
// circular-require risk (apCompOffSqlService.js only requires
// apSqlClient.js).
const apCompOffSqlService = require('./sql/apCompOffSqlService');

const CO_LEDGER_LOOKBACK_DAYS = 90;
const APPROVAL_PREFIX = 'ap-co-approval:';
const AUDIT_GROUP = 'attendance-payroll-co-approval';

function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00');
  return payCycleService.ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

async function coExpiryFor(empCode, earnedDs, cachedVersions) {
  const policy = await ruleVersionEngine.policyOf(empCode, earnedDs, cachedVersions);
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

// Late/Grace/OT Phase 4 (ROADMAP C22, direct instruction, 2026-12): a
// worked-hours/OT-based Comp-off credit (holiday/weekly-off punch-work,
// Site OT) goes through HOD/HR approval exactly like the demo's own
// COAPP - 'Pending' until an explicit decision, no fallback. Only an
// Approved credit is ever usable (buildLedger's own `rem` gate below).
// Precedence: an EXPLICIT decision always wins, even over a WFH-sourced
// credit's own auto-approval - then a WFH-sourced credit auto-approves
// from its own WFH's Approved trail - otherwise Pending, indefinitely,
// until a real HOD/HR action via decideCoCredit below.
//
// REMOVED (2026-12, direct instruction - Phase 4's own explicit
// requirement): the demo-mirrored 4-day-no-decision auto-approve
// fallback (`CO_AUTO_APPROVE_DAYS`/`reportingManagerNameFor`) - a credit
// is never credited without an explicit approval action any more,
// except the WFH-sourced case immediately below (kept, unchanged, per
// direct instruction: "Shudhu WFH-on-holiday/weekly-off comp-off ager
// decision moto auto-approved thakbe").
async function resolveCoApproval(empCode, d, now) {
  const explicit = await getCoApproval(empCode, d.date);
  if (explicit) return explicit;
  if (d.coWfh) {
    const wf = await leaveRequestService.getRecord(d.coWfh);
    const approvedEntry = wf && (wf.trail || []).slice().reverse().find((t) => t.s === 'Approved');
    return { st: 'Approved', by: approvedEntry ? approvedEntry.by : null, on: approvedEntry ? approvedEntry.at : null, auto: true, coWfh: d.coWfh };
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
  // SQL write-path wiring (2026-12) - recompute trigger, fire-and-forget,
  // same convention as every other recompute trigger - never fails the
  // decision response, only logged.
  if (apSqlClient.isPilotModeEnabled()) {
    apDailyAttendanceRecomputeService.onCompOffDecided(empCode, date, 'co-decide').catch((err) => {
      console.error('[attendance-payroll] daily-attendance recompute failed after comp-off decision', empCode, date, err);
    });
  }
  // Comp-off SQL DATA mirror (ROADMAP C24, built with Phase 4/C22) - an
  // explicit HOD/HR decision here (the nightly sweep's own generated row
  // may not exist yet if this decision happens same-day, before that
  // night's sweep runs) needs a row to decide, so generateCredit is
  // called first as an idempotent safety net (never clobbers an
  // already-decided row, see apCompOffSqlService.js's own comment), then
  // decideCredit. Needs the day's own `co`/`coWhy` from the engine -
  // decideCoCredit itself is never called for a day with no comp-off
  // credit, so a missing/zero `d.co` here means nothing to mirror.
  // Fire-and-forget, same posture as the recompute trigger above.
  if (apSqlClient.isPilotModeEnabled()) {
    (async () => {
      const [d] = await attendanceEngine.evalRange(empCode, date, date);
      if (!d || !(d.co > 0)) return;
      await apCompOffSqlService.generateCredit({ empCode, date: d.date, days: d.co, why: d.coWhy, coWfhRequestId: d.coWfh }, 'co-decide');
      await apCompOffSqlService.decideCredit(empCode, d.date, decision, by || null);
    })().catch((err) => {
      console.error('[attendance-payroll] comp-off SQL mirror failed after decision', empCode, date, err);
    });
  }
  const auditEntry = { action: 'decided', before, after: Object.assign({ empCode, date }, record), source: by || null };
  // Every comp-off DECISION (who decided what, when, approved vs rejected)
  // is auditable in SQL - an HR/owner can always answer "who approved/
  // rejected this comp-off and when" via v_audit_readable, in pilot AND
  // production. The SQL mirror itself (apAuditSqlService.logSettingsAudit,
  // with durable retry) happens generically for EVERY attendance-payroll-*
  // audit event via apAuditMirrorHook.js's own wrap of
  // settingsAuditLog.logSettingsAudit (2026-12) - no per-call-site mirror
  // needed here.
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, auditEntry);
  return { ok: true, record };
}

// PERF FIX (2026-12, manager-panel build) - optional 3rd `prefetch` param,
// additive/backward-compatible (every existing caller that omits it gets
// byte-identical behavior - its own live-call fallbacks are untouched).
// Lets a caller computing MANY employees' ledgers in one request (the
// manager bootstrap's pending-comp-off count, for a 100+ person team)
// avoid this function's own evalRange/policyOf/listRecords store round
// trips being repeated per employee - threaded through exactly like
// evalDay/evalRange/evalToday's own established `prefetch` convention
// elsewhere in this file family. See managerPanelService.js's own header
// for the full root-cause story (evalRange's unprefetched cycle scan
// measured several SECONDS per employee against this repo's own test
// store, multiplied by team size, made the bootstrap's <=500ms target for
// 100+ members impossible).
async function buildLedger(empCode, now, prefetch) {
  now = now || new Date();
  const todayYmd = payCycleService.ymd(now);
  const sinceYmd = addDays(todayYmd, -CO_LEDGER_LOOKBACK_DAYS);
  const cachedVersions = prefetch && prefetch.ruleVersions;

  const days = await attendanceEngine.evalRange(empCode, sinceYmd, todayYmd, prefetch);
  const credits = [];
  for (const d of days) {
    if (d.co > 0) {
      const exp = await coExpiryFor(empCode, d.date, cachedVersions);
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
  const leaveRows = (prefetch && prefetch.leaveRequests) || await leaveRequestService.listRecords();
  const demands = [];
  for (const l of leaveRows) {
    if (l.empCode !== empCode || l.type !== 'CO' || !['Approved', 'Pending'].includes(l.status)) continue;
    for (const ds of attendanceEngine.dateRange(l.from, l.to)) {
      const shift = await ruleVersionEngine.shiftOf(empCode, ds, cachedVersions);
      if (shift && shift.off) continue;
      demands.push({ ds, need: l.session === 'full' ? 1 : 0.5, kind: l.status === 'Approved' ? 'leave' : 'pending' });
    }
  }
  // Auto-adjust: past Absent/Single-Punch days, only for policies with
  // coAutoAdj on (handover - SITE: "Auto Adjust Against Absent Days").
  for (const d of days) {
    if (d.date >= todayYmd) continue;
    if (d.status !== 'A' && d.status !== 'MP') continue;
    const policy = await ruleVersionEngine.policyOf(empCode, d.date, cachedVersions);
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

module.exports = { CO_LEDGER_LOOKBACK_DAYS, coExpiryFor, buildLedger, availableBalance, decideCoCredit, getCoApproval };
