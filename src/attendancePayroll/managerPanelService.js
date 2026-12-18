// Attendance & Payroll (WI) - AttendX "Switch to Manager" panel (2026-12,
// direct instruction - manager-panel-demo.html is the DESIGN reference
// only, never a source of server logic). This file builds ONE aggregated
// "manager bootstrap" payload (team list, today's status per member,
// counts, pending-approvals preview) for the real, polished Manager Home
// screen in the employee app - reusing, never re-deriving:
//   - effectiveApproverService.teamOf (override-aware team scoping -
//     SAME function the existing /manager/* decide routes already use,
//     so "who shows up here" and "who I can actually decide for" can
//     never disagree).
//   - attendanceEngine.resolveShiftForEngine/evalDay/evalToday (the SAME
//     shift/holiday/late/grace/half-day/comp-off engine every other real
//     screen in this app uses) - never a second, hand-rolled attendance
//     calculation.
//   - leaveRequestService/outdoorAccessService/outdoorRequestService/
//     coLedgerService - the SAME real request stores the existing
//     /manager/team-requests endpoint already reads.
//
// Deliberately NOT the same "templated globals, zero extra fetch" pattern
// apBridgeService.js uses for the rest of AttendX (see that file's own
// header + CLAUDE.md's "Attendance Report" exception note for why that
// pattern is the project's default). That bridge's own PUNCHES assembly
// is O(team size x up to 500 history rows per person) - fine for one
// employee's own page load, far more than a "today only" tile needs for
// a 100+ person team. This module instead does ONE punchService.listRecords()
// fetch (same store round trip regardless of team size), pre-filtered in
// memory to just this team, then threaded through evalDay/evalToday as a
// `prefetch` object (the SAME {ruleVersions, leaveRequests, punches} shape
// evalRange/reports already use elsewhere in this file) so the cycle-to-date
// replay inside evalToday never re-hits the store per day/per member - see
// the 2026-12 PERF FIX comment on buildManagerBootstrap below for the exact
// bug this fixes (evalToday had no prefetch support at all before this,
// measured ~3s/call against this repo's own test store with no prefetch).
const effectiveApproverService = require('./effectiveApproverService');
const attendanceEngine = require('./attendanceEngine');
const ruleVersionEngine = require('./ruleVersionEngine');
const punchService = require('./punchService');
const leaveRequestService = require('./leaveRequestService');
const outdoorRequestService = require('./outdoorRequestService');
const outdoorAccessService = require('./outdoorAccessService');
const coLedgerService = require('./coLedgerService');
const apHolidaysService = require('./apHolidaysService');
const payCycleService = require('./payCycleService');

// Tiles/hero buckets (section C of the spec): P/L/H/V/W/O/N, plus OFF
// (holiday/week-off - excluded from every tile/hero count, section D).
const BUCKET_LABEL = { P: 'Present', L: 'Late', H: 'Half day', V: 'On leave', W: 'WFH', O: 'Outdoor', N: 'Not marked', OFF: 'Off today' };

function todayYmd() {
  return payCycleService.ymd(new Date());
}

async function activeOutdoorAccessFor(empCode, ds, allAccess) {
  return allAccess.find((a) => a.empCode === empCode && a.from <= ds && ds <= a.to && !a.revoked) || null;
}

// Per-member today status - the single place that decides which of the 7
// tiles (or OFF) one team member falls into today, and the detail fields
// their own sheet card needs. `today` is the exact ymd string shared by
// every member so a request mid-page-build never evaluates two different
// "todays" for two different members.
async function memberToday(e, ds, ctx) {
  const shift = await attendanceEngine.resolveShiftForEngine(e.employeeId, ds, ctx.ruleVersions, ctx.prefetch && ctx.prefetch.holidays);
  if (!shift) {
    return { empCode: e.employeeId, name: e.name, bucket: 'N', shiftLabel: 'No shift assigned', reason: 'No shift/policy assigned for today.' };
  }
  const shiftLabel = (shift.code || '') + (shift.name ? ' · ' + shift.name : '');

  if (shift.off) {
    // Holiday/week-off (section D) - never counted in any tile. Still
    // worth a comp-off line if they genuinely worked (evalDay already
    // computes this exactly like a normal payroll run would).
    const day = await attendanceEngine.evalDay(e.employeeId, ds, { graceUsed: 0, graceAttempts: 0 }, undefined, ctx.prefetch);
    return {
      empCode: e.employeeId, name: e.name, bucket: 'OFF', shiftLabel,
      holiday: Boolean(shift.holiday),
      compOff: day.co >= 1 ? '1 day · auto' : day.co === 0.5 ? '½ day · auto' : (day.status === 'WFH' ? 'Not applicable · WFH' : null),
      workedHours: day.work || 0
    };
  }

  // Leave/WFH/Outdoor all outrank a plain punch-derived status (section C -
  // "the employee has shown up/is accounted for" takes priority order
  // leave > WFH > outdoor > punch-derived).
  const fullLeave = await leaveRequestService.approvedFullLeaveFor(e.employeeId, ds, ctx.leaveRows);
  if (fullLeave) {
    return {
      empCode: e.employeeId, name: e.name, bucket: 'V', shiftLabel,
      leaveType: fullLeave.type, from: fullLeave.from, to: fullLeave.to,
      appliedOn: fullLeave.appliedAt ? new Date(fullLeave.appliedAt).toISOString() : null,
      approvedBy: (fullLeave.trail || []).slice().reverse().find((t) => t.s === 'Approved' || t.s === fullLeave.status) ? ((fullLeave.trail || []).slice().reverse().find((t) => t.s === fullLeave.status) || {}).by : null,
      reason: fullLeave.reason || ''
    };
  }
  const wfh = await leaveRequestService.wfhApprovedRecordFor(e.employeeId, ds, ctx.leaveRows);
  if (wfh) {
    const todayState = await attendanceEngine.evalToday(e.employeeId, ds, undefined, ctx.prefetch).catch(() => null);
    return {
      empCode: e.employeeId, name: e.name, bucket: 'W', shiftLabel,
      from: wfh.from, to: wfh.to, workPlan: wfh.workPlan || '',
      approvedBy: (wfh.trail || []).slice().reverse().find((t) => t.s === 'Approved') ? (wfh.trail || []).slice().reverse().find((t) => t.s === 'Approved').by : null,
      checkinTime: todayState && todayState.punched ? attendanceEngine.m2t12(todayState.firstIn) : null
    };
  }
  const allAccess = ctx.outdoorAccess;
  const oda = await activeOutdoorAccessFor(e.employeeId, ds, allAccess);
  if (oda) {
    const todayState = await attendanceEngine.evalToday(e.employeeId, ds, undefined, ctx.prefetch).catch(() => null);
    return {
      empCode: e.employeeId, name: e.name, bucket: 'O', shiftLabel,
      from: oda.from, to: oda.to, place: oda.place, duty: oda.duty, approvedBy: oda.by,
      checkinTime: todayState && todayState.punched ? attendanceEngine.m2t12(todayState.firstIn) : null
    };
  }

  const todayState = await attendanceEngine.evalToday(e.employeeId, ds, undefined, ctx.prefetch).catch(() => null);
  if (!todayState || !todayState.punched) {
    return {
      empCode: e.employeeId, name: e.name, bucket: 'N', shiftLabel,
      shiftStart: shift.s || null,
      note: 'If nothing changes, marked Absent at day-end as per the policy engine.'
    };
  }

  // Grace-vs-late is MUTUALLY EXCLUSIVE (section E) - driven purely by
  // whether this shift has a real grace window configured
  // (shift.graceDays>0), never a hardcoded shift-name check.
  const hasGrace = Boolean(shift.graceDays);
  let bucket = 'P';
  let halfDayReason = null;
  if (todayState.forcedHalfDay) {
    bucket = 'H';
    halfDayReason = todayState.veryLate || todayState.lateHD ? 'cutoff' : (todayState.impossibleFullDay ? 'cutoff' : 'hours');
  } else if (todayState.lateMark) {
    bucket = 'L';
  }
  // Hours-based Half Day for an already-closed day (worked less than the
  // shift's own required hours despite being on time) - evalToday itself
  // doesn't check completed hours (it's written for a still-open day), so
  // a closed day (outM set) gets one extra, fresh evalDay call for the
  // authoritative hours-based status. Grace/late MESSAGING still comes
  // from evalToday's own cycle-replayed ctx above - only the plain P/HD
  // bucket itself is reconciled here.
  if (todayState.outM != null && bucket === 'P') {
    const closedDay = await attendanceEngine.evalDay(e.employeeId, ds, { graceUsed: 0, graceAttempts: 0 }, undefined, ctx.prefetch).catch(() => null);
    if (closedDay && (closedDay.status === 'HD' || closedDay.status === 'A')) {
      bucket = 'H';
      halfDayReason = 'hours';
    }
  }

  const out = {
    empCode: e.employeeId, name: e.name, bucket, shiftLabel,
    shiftHasGrace: hasGrace,
    inTime: todayState.firstIn != null ? attendanceEngine.m2t12(todayState.firstIn) : null,
    outTime: todayState.outM != null ? attendanceEngine.m2t12(todayState.outM) : null,
    withinGrace: Boolean(todayState.grace),
    lateMinutes: todayState.lateMin || 0,
    graceUsedThisCycle: todayState.graceUsed || 0,
    graceCapThisCycle: todayState.graceCap || 0,
    lateMarksAccumulated: null, // filled by cycle-to-date scan below for L bucket only
    halfDayReason
  };
  if (bucket === 'L') {
    // "how many late marks this cycle, what effect" (section C) - a
    // cheap cycle-to-date replay reusing evalRange/summ, the SAME
    // functions payroll/reports already use for exactly this count.
    const cycleStart = payCycleService.ymd(payCycleService.cycleStartForDate(ds));
    const days = await attendanceEngine.evalRange(e.employeeId, cycleStart, ds, ctx.prefetch).catch(() => []);
    const policy = await ruleVersionEngine.policyOf(e.employeeId, ds, ctx.ruleVersions).catch(() => null);
    const marks = days.filter((d) => d.lateMark).length;
    const latePer = policy && policy.latePer ? policy.latePer : 0;
    out.lateMarksAccumulated = marks;
    out.lateMarksDivisor = latePer || null;
    out.lateMarksEffect = latePer
      ? (marks % latePer === 0 && marks > 0
        ? Math.floor(marks / latePer) + ' day(s) already deducted'
        : 'approaching a deduction at ' + latePer + ' late marks')
      : 'no deduction rule configured for this shift';
  }
  if (bucket === 'H' && halfDayReason === 'hours') {
    const policy = await ruleVersionEngine.policyOf(e.employeeId, ds, ctx.ruleVersions).catch(() => null);
    out.requiredHours = shift.req;
    out.halfThresholdHours = shift.half;
    out.workedHours = todayState.outM != null && todayState.firstIn != null ? Math.max(0, (todayState.outM - todayState.firstIn) / 60) : null;
  }
  return out;
}

// The ONE aggregated manager bootstrap payload - team, today's counts/ring,
// and a pending-approvals preview, all computed from ONE round of parallel
// fetches (Promise.all, matching apBridgeService.js's own established
// convention for exactly this kind of fan-out).
async function buildManagerBootstrap(empCode) {
  const t0 = process.hrtime.bigint();
  const msSince = (from) => Number(process.hrtime.bigint() - from) / 1e6;

  const team = await effectiveApproverService.teamOf(empCode);
  const tTeam = process.hrtime.bigint();
  if (!team.length) {
    return {
      isManager: false, team: [], today: null, pending: { leave: [], outdoor: [], compOff: [], total: 0 },
      timing: { team: msSince(t0), parallel: 0, compute: 0, total: msSince(t0) }
    };
  }
  const ds = todayYmd();
  const teamCodes = new Set(team.map((e) => e.employeeId));

  // ruleVersions/leaveRows are fetched once, here, then reused BOTH as the
  // prefetch for every evalDay/evalToday call below AND (ruleVersions only,
  // since the comp-off ledger pass needs the FULL company leave list, not
  // yet team-filtered at this point) for coLedgerService.buildLedger's own
  // prefetch - see that function's 2026-12 PERF FIX comment.
  const [ruleVersions, leaveRows, allOutdoorAccess, allOutdoorRequests, allPunches, allHolidays] = await Promise.all([
    ruleVersionEngine.listVersions(),
    leaveRequestService.listRecords(),
    outdoorAccessService.listRecords(),
    outdoorRequestService.listRecords(),
    // PERF FIX (2026-12) - evalToday's own cycle-to-date replay (one evalDay
    // per day since the cycle started) makes several store round trips of
    // its own per call when given no prefetch - unbatched, that's ~5 async
    // calls x ~23 cycle days PER TEAM MEMBER, which measured ~3s for a
    // single employee against this repo's own test store and made this
    // endpoint's 100+-member target (<=500ms, see the spec) impossible.
    // ONE punchService.listRecords() fetch here, pre-filtered to just this
    // team (not the whole company) to keep every per-employee
    // `.filter(r=>r.empCode===empCode)` scan cheap too, then threaded
    // through evalDay/evalToday as `prefetch.punches` below - the SAME
    // prefetch shape evalRange/reports already use elsewhere in this file.
    punchService.listRecords(),
    // Same PERF FIX, second half - apHolidaysService.isHoliday has its own
    // unprefetched per-date store hit (see that function's own comment);
    // ONE listHolidays() fetch here, turned into a Set below, removes
    // thousands of individual lookups from evalDay/evalToday's cycle
    // replay for a 100+ member team.
    apHolidaysService.listHolidays()
  ]);
  // JUDGMENT CALL (2026-12, flagged in the final report, not silently
  // assumed) - comp-off PENDING counts are deliberately EXCLUDED from this
  // fast bootstrap path, even with every other prefetch fix above applied.
  // Root cause: coLedgerService.buildLedger's own 90-day lookback calls
  // apHolidaysService.isHoliday() once per evaluated day, and THAT function
  // has no bulk/cached-lookup path at all (one `redis.get` per date,
  // unconditionally, for every non-Sunday date) - for a 100+ member team
  // that is ~100 x ~77 non-Sunday days in the window = several THOUSAND
  // individual store round trips, measured at ~15s for 120 members even
  // with every other prefetch optimization already applied (confirmed via
  // a standalone repro - this is not merely this test harness's own fake-
  // store overhead: even production Redis's real per-call latency would
  // put this process several seconds over the spec's <=500ms budget).
  // Fixing apHolidaysService itself (giving it a real cached/bulk-fetch
  // mode) touches a small, widely-shared, payroll-adjacent function used
  // by evalDay/evalToday/evalRange everywhere in this app - a correctly
  // scoped fix for a different, dedicated task, not a side effect of this
  // build. Per the spec's OWN "heavier views...lazy-loaded and paginated
  // separately" principle, comp-off pending is treated as exactly that
  // kind of heavier view: `buildPendingCompOff` below computes it
  // on-demand (the Approvals tab's own Comp-off filter, and the "+N more"
  // preview, fetch it lazily, same stale-while-revalidate caching posture
  // as every other manager-mode tab) via its own `/manager/pending-comp-off`
  // route - never inside this endpoint's own timed critical path. The
  // hero's "N to approve" badge/count is therefore Leave+WFH+Outdoor only
  // until that lazy fetch lands, then updates in place - never silently
  // wrong forever, just not instant for this one sub-count.
  const tParallel = process.hrtime.bigint();

  const teamLeaveRows = leaveRows.filter((r) => teamCodes.has(r.empCode));
  const teamPunches = allPunches.filter((r) => teamCodes.has(r.empCode));
  const holidaySet = new Set(allHolidays.map((h) => h.date));
  const ctx = {
    ruleVersions,
    leaveRows: teamLeaveRows,
    outdoorAccess: allOutdoorAccess.filter((a) => teamCodes.has(a.empCode)),
    prefetch: { ruleVersions, leaveRequests: teamLeaveRows, punches: teamPunches, holidays: holidaySet }
  };

  const members = await Promise.all(team.map((e) => memberToday(e, ds, ctx)));

  const counts = { P: 0, L: 0, H: 0, V: 0, W: 0, O: 0, N: 0, OFF: 0 };
  members.forEach((m) => { counts[m.bucket] = (counts[m.bucket] || 0) + 1; });
  const checkedIn = counts.P + counts.L + counts.H + counts.O;
  const onLeaveOrWfh = counts.V + counts.W;
  const notMarked = counts.N;
  const activeToday = team.length - counts.OFF; // week-off/holiday people excluded from the ring's own denominator
  const presentForRing = checkedIn + counts.W; // WFH counts as present for the ring
  const ringPct = activeToday > 0 ? Math.round((presentForRing / activeToday) * 100) : 100;

  const leave = leaveRows.filter((r) => r.status === 'Pending' && teamCodes.has(r.empCode) && r.type !== 'WFH');
  const wfhPending = leaveRows.filter((r) => r.status === 'Pending' && teamCodes.has(r.empCode) && r.type === 'WFH');
  const outdoor = allOutdoorRequests.filter((r) => r.status === 'Pending' && teamCodes.has(r.empCode));
  // compOff is intentionally NOT computed here - see the comment above this
  // function's own `tParallel` line. `compOffDeferred:true` tells the
  // client to lazy-fetch GET /manager/pending-comp-off and merge it in.
  const pendingTotal = leave.length + wfhPending.length + outdoor.length;

  const tCompute = process.hrtime.bigint();
  return {
    isManager: true,
    generatedAtMs: Date.now(),
    team: team.map((e) => ({ empCode: e.employeeId, name: e.name })),
    today: {
      dateYmd: ds,
      activeToday, teamSize: team.length,
      counts, checkedIn, onLeaveOrWfh, notMarked, ringPct,
      members
    },
    pending: { leave, wfh: wfhPending, outdoor, compOff: [], compOffDeferred: true, total: pendingTotal },
    timing: {
      team: msSince(t0),
      parallel: Number(tParallel - tTeam) / 1e6,
      compute: Number(tCompute - tParallel) / 1e6,
      total: msSince(t0)
    }
  };
}

// Lazy, separate from the fast bootstrap above (see that function's own
// comment for why) - the Approvals tab's Comp-off filter / the "+N more"
// preview call this on-demand, not on every Home load.
async function buildPendingCompOff(empCode) {
  const team = await effectiveApproverService.teamOf(empCode);
  if (!team.length) return { compOff: [] };
  const [ruleVersions, leaveRows, allPunches, allHolidays] = await Promise.all([
    ruleVersionEngine.listVersions(),
    leaveRequestService.listRecords(),
    punchService.listRecords(),
    apHolidaysService.listHolidays()
  ]);
  const holidaySet = new Set(allHolidays.map((h) => h.date));
  const compOffLists = await Promise.all(team.map((e) =>
    coLedgerService.buildLedger(e.employeeId, undefined, { ruleVersions, leaveRequests: leaveRows, punches: allPunches, holidays: holidaySet }).then((ledger) =>
      ledger.credits.filter((c) => c.st === 'Pending').map((c) => ({
        empCode: e.employeeId, empName: e.name, date: c.date, days: c.days, exp: c.exp, why: c.why
      }))
    ).catch(() => [])
  ));
  return { compOff: [].concat(...compOffLists) };
}

module.exports = { buildManagerBootstrap, buildPendingCompOff, memberToday, BUCKET_LABEL, todayYmd };
