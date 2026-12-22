// Attendance & Payroll (WI) - Phase 4: the attendance engine (handover
// §6a/§6c). evalDay/summ are ported from the demo's own working
// reference (WI_Attendance_Payroll_Console.html) - same logic, operating
// on REAL ap_punches grouped into {i,o} minute-of-day session pairs per
// shift-date instead of the demo's generated sample sessions. Minutes
// are measured from 00:00 of the shift date, exactly like the demo - an
// OUT at 06:00 the next day (overnight shift) is 1800 minutes, not 360,
// so a single consistent scale handles overnight shifts with no special
// casing anywhere in the actual day-evaluation logic.
//
// IMPORTANT, flagged to the user: holiday recognition here reads
// apHolidaysService (the NEW ap_holidays store from Phase 2), which
// starts EMPTY until the §6b migration is approved and run - only
// Sundays (computed) are recognized as off-days from the holiday side
// until then. This is deliberate: the engine must not quietly depend on
// the OLD holidaysService store ahead of the explicitly-gated cutover.
const ruleVersionEngine = require('./ruleVersionEngine');
const punchService = require('./punchService');
const apHolidaysService = require('./apHolidaysService');
const payCycleService = require('./payCycleService');
const leaveRequestService = require('./leaveRequestService');

function t2m(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function minutesFromMidnight(shiftDate, serverTs) {
  const midnight = new Date(shiftDate + 'T00:00:00').getTime();
  return Math.round((serverTs - midnight) / 60000);
}

// MULTIPLE PUNCH rule (2026-12, direct instruction) - ported from the
// demo's own sessionsFrom(): real ap_punches for one employee/shift-date
// collapse to ONE session, the FIRST IN overall and the LAST OUT overall
// after it (o:null if no OUT has happened yet - e.g. evaluating "today"
// live, or only an IN was ever punched -> MP below). An accidental early
// OUT is simply overridden by a later real OUT the same day - there is
// no more per-IN/OUT pairing and no cap on how many punches a day can
// have; extra INs in between are irrelevant to the calculation (only the
// very first one matters), same as every extra OUT except the last.
// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - optional
// `cachedPunches` (the exact shape punchService.listRecords() returns,
// i.e. every employee's punches company-wide), used instead of a fresh
// punchService.listForEmployee() call (its own full table scan) when
// supplied - evalRange/evalDay thread this through from a caller that
// already fetched it once for the whole request (reportsService). Every
// other existing caller (unchanged - omits it) gets the exact same live
// listForEmployee() fetch as before, byte-identical behavior.
async function getSessionsForDate(empCode, shiftDate, cachedPunches) {
  const all = cachedPunches ? cachedPunches.filter((r) => r.empCode === empCode) : await punchService.listForEmployee(empCode);
  // Bug-fix (2026-12-15, direct instruction): a punch an HR owner has
  // voided (punchFlagService.voidPunch) is "attendance recompute" purely
  // by being excluded here, the single choke point every session/day
  // derivation starts from - no separate batch job needed, since this app
  // computes attendance live on every read.
  const rows = all.filter((r) => r.shiftDate === shiftDate && !r.voided).sort((a, b) => a.serverTs - b.serverTs);
  const firstInRow = rows.find((r) => r.type === 'IN');
  if (!firstInRow) return [];
  const lastOutRow = [...rows].reverse().find((r) => r.type === 'OUT' && r.serverTs > firstInRow.serverTs) || null;
  // MySQL source-of-truth feature (2026-12) - site threaded through purely
  // additively (the IN punch's own site, matching ap_daily_attendance's
  // single `site` column); every existing consumer of {i,o} is unaffected.
  return [{ i: minutesFromMidnight(shiftDate, firstInRow.serverTs), o: lastOutRow ? minutesFromMidnight(shiftDate, lastOutRow.serverTs) : null, site: firstInRow.site || null }];
}

// Ported from the demo's own fiLo() - a defensive collapse applied at the
// very start of evalDay (matching the demo's exact `ses=fiLo(ses)` first
// line), so any session list reaching evalDay (real punches - already
// collapsed to <= 1 by getSessionsForDate above - or a test fixture/
// sample-data path passing several distinct {i,o} pairs directly) always
// reduces to ONE first-IN/last-OUT session before any calculation runs.
function fiLo(sessions) {
  if (!sessions || sessions.length < 2) return sessions;
  const lastWithOut = [...sessions].reverse().find((x) => x.o != null);
  return [{ i: sessions[0].i, o: lastWithOut ? lastWithOut.o : null, site: sessions[0].site || null }];
}

// The shift effective for evalDay's own purposes, with the holiday
// override applied on top of the roster's normal answer (handover §6 -
// "Attendance engine: holiday = off day... work earns Comp-off as per
// the group rule"), independent of whatever shift the roster would
// otherwise assign that day.
// cachedHolidays (optional, 2026-12 PERF FIX, additive/backward-compatible -
// see apHolidaysService.isHoliday's own comment) - a Set of every known
// holiday date string, built ONCE by a caller evaluating many dates/
// employees (e.g. managerPanelService's bootstrap), so this never becomes
// a per-day live store round trip at scale.
async function resolveShiftForEngine(empCode, ds, cachedVersions, cachedHolidays) {
  const shift = await ruleVersionEngine.shiftOf(empCode, ds, cachedVersions);
  if (!shift) return null;
  if (await apHolidaysService.isHoliday(ds, cachedHolidays)) {
    return Object.assign({}, shift, { off: true, holiday: true });
  }
  return shift;
}

// WFH rule FINAL (direct instruction, 2026-12) - approval-based, no punch
// needed. Ported from the demo's own getDaysRaw WFH overlay (see
// Alcove_AttendX_Employee_App.html's getDaysRaw), applied on top of
// evalDay's own pure punch-based result. Mutates and returns `day`.
// A. Working day: approved full-day WFH -> status 'WFH', paid Present,
//    no late/lateMark/grace, punch optional. Approved half-day WFH:
//    same date also has an approved half-day (non-WFH) leave -> split
//    0.5 Present + 0.5 Leave; otherwise HD-punch -> Present, A/MP-punch
//    -> HD (0.5 paid + 0.5 LOP), P-punch unaffected (just noted).
// B. Holiday/weekly-off: approved WFH = auto Comp-off (full=1/half=0.5),
//    o.co = max(WFH credit, worked-hours credit) - no double credit.
async function applyWfhOverlay(empCode, ds, day, shift, cachedLeave) {
  const wf = await leaveRequestService.wfhApprovedRecordFor(empCode, ds, cachedLeave);
  if (!wf) return day;
  const d = day;
  const isFull = wf.session === 'full';

  if (shift.off) {
    const wc = isFull ? 1 : 0.5;
    const kind = shift.holiday ? 'holiday' : 'weekly off';
    if (wc >= d.co) {
      d.co = wc;
      d.coWfh = wf.id;
      d.coWhy = 'Approved ' + (isFull ? 'full-day' : '½-day') + ' WFH on ' + kind;
    }
    d.why.push('Approved ' + (isFull ? 'full-day' : '½-day') + ' WFH on ' + kind + ' -> ' + wc + ' Comp-off auto-credited');
    return d;
  }

  if (isFull) {
    d.status = 'WFH';
    d.late = false; d.lateMin = 0; d.lateMark = false; d.grace = false;
    d.why.push('Approved full-day WFH -> counted as 1 Present day (paid)');
    return d;
  }

  const halfLeave = await leaveRequestService.approvedHalfLeaveFor(empCode, ds, cachedLeave);
  if (halfLeave) {
    d.status = 'WFH';
    d.split = { WFH: 0.5, L: 0.5 };
    d.lt = halfLeave.type;
    d.late = false; d.lateMin = 0; d.lateMark = false; d.grace = false;
    d.why.push('Approved ½-day WFH + approved ½-day ' + halfLeave.type + ' -> 0.5 Present + 0.5 Leave (paid)');
    return d;
  }
  if (d.status === 'HD') {
    d.status = 'P';
    d.why.push('Approved ½-day WFH covers the other half -> Present (paid)');
  } else if (d.status === 'A' || d.status === 'MP') {
    d.status = 'HD';
    d.late = false; d.lateMin = 0; d.lateMark = false;
    d.why.push('Approved ½-day WFH -> 0.5 Present (paid), other half 0.5 LOP');
  } else {
    d.why.push('½-day WFH');
  }
  return d;
}

// Leave overlay (direct instruction, 2026-12) - closes a real pre-existing
// gap: evalDay never accounted for approved Leave at all, so an employee
// on approved full-day leave with no punch was silently counted Absent,
// not Leave (confirmed, before this fix, to affect overviewService's
// Today counts the same way - neither a real payroll run nor any real HR
// decision had actually happened against this gap yet, per the separate
// impact check). Ported from the demo's own getDaysRaw (see this file's
// header) HUBOHU, including its exact collapse-to-a-whole-status
// behaviour for a half-day leave (confirmed, direct instruction: NOT a
// fractional 0.5P+0.5L split bucket - that shape is reserved for the
// half-WFH+half-leave combo applyWfhOverlay already handles below).
// Full-day leave is a SEPARATE, earlier short-circuit inside evalDay
// itself (a full-leave day needs no punch data at all, matching the
// demo's own leaveOn()+'!sh.off' check before any session is even read);
// this function only ever handles the half-day blend, called from each of
// evalDay's non-off-day return paths via applyOverlays below, same
// calling convention as applyWfhOverlay.
async function applyLeaveOverlay(empCode, ds, day, shift, cachedLeave) {
  if (shift.off) return day;
  const halfLeave = await leaveRequestService.approvedHalfLeaveFor(empCode, ds, cachedLeave);
  if (!halfLeave) return day;
  const d = day;
  d.lt = halfLeave.type;
  d.lses = halfLeave.session;
  const hl = (halfLeave.session === 'h1' ? '1st' : '2nd') + ' half ' + halfLeave.type;
  if (d.status === 'HD' || d.status === 'MP') {
    d.status = 'P';
    d.why.push('Approved ' + hl + ' covers the other half -> Present (paid)');
  } else if (d.status === 'A') {
    d.status = 'HD';
    d.why.push('Approved ' + hl + ' -> 0.5 paid, 0.5 LOP');
  } else {
    d.why.push(hl);
  }
  return d;
}

// Applies the Leave overlay BEFORE the WFH overlay, matching the demo's
// own getDaysRaw ordering (its half-leave blend runs, unconditionally,
// ahead of the WFH block) - safe regardless of order because
// applyWfhOverlay's own half-WFH+half-leave branch (above) always
// OVERWRITES whatever status applyLeaveOverlay already set when both an
// approved half-WFH and an approved half-leave exist the same day.
async function applyOverlays(empCode, ds, day, shift, cachedLeave) {
  await applyLeaveOverlay(empCode, ds, day, shift, cachedLeave);
  return await applyWfhOverlay(empCode, ds, day, shift, cachedLeave);
}

// Ported from the demo's own evalDay (see this file's header). `ctx`
// ({graceUsed}) is threaded across a whole cycle's worth of calls by the
// caller (summ/coLedger) so grace occasions are capped per CYCLE, not
// per day, exactly like the demo. `sessionsOverride` is a testing seam
// only (the §6a calculation table drives evalDay directly against known
// {i,o} session fixtures, never real punches/assignments) - every real
// call site omits it and gets the real getSessionsForDate(empCode, ds).
//
// `prefetch` (2026-12, N+1 FIX, pilot-blocking - real-SQL latency round)
// - optional {punches, leaveRequests, ruleVersions}, each the exact
// shape its own listRecords()/listVersions() returns. When supplied,
// every store lookup below reads from these in-memory arrays (filtered
// in JS) instead of re-fetching from the store - a caller evaluating
// many employees/dates in one request (reportsService.attendanceReportData's
// evalRange loop) fetches each list ONCE for the whole request and
// threads it through here, instead of every single evalDay call
// re-scanning the whole punches/leave-requests/rule-version tables.
// Omitted (every other existing caller, e.g. live punch evaluation,
// overviewService's "Today" tile, payrollService) - byte-identical
// behavior to before, each lookup does its own live fetch as always.
async function evalDay(empCode, ds, ctx, sessionsOverride, prefetch) {
  ctx = ctx || { graceUsed: 0, graceAttempts: 0 };
  const cachedVersions = prefetch && prefetch.ruleVersions;
  const cachedLeave = prefetch && prefetch.leaveRequests;
  const cachedPunches = prefetch && prefetch.punches;
  const cachedHolidays = prefetch && prefetch.holidays;
  const shift = await resolveShiftForEngine(empCode, ds, cachedVersions, cachedHolidays);
  const policy = await ruleVersionEngine.policyOf(empCode, ds, cachedVersions);
  const r = { date: ds, status: 'NA', work: 0, late: false, lateMin: 0, grace: false, lateMark: false, ot: 0, co: 0, coWhy: '', reqOut: null, why: [] };
  if (!shift || !policy) { r.why.push('No shift/policy assigned for this date.'); return r; }

  // Leave overlay (direct instruction, 2026-12) - full-day short-circuit,
  // BEFORE any punch/session data is even read, matching the demo's own
  // getDaysRaw ordering exactly (a full-leave day needs no punch at all).
  // Off-days are untouched by Leave (same as the half-day blend below) -
  // the day is already off regardless of any leave approved on it.
  if (!shift.off) {
    const fullLeave = await leaveRequestService.approvedFullLeaveFor(empCode, ds, cachedLeave);
    if (fullLeave) {
      r.status = 'L';
      r.lt = fullLeave.type;
      r.shiftCode = shift.code || null;
      r.why.push('Approved ' + fullLeave.type + ' - On Leave, excluded from LOP');
      return r;
    }
  }

  const ses = fiLo(sessionsOverride || await getSessionsForDate(empCode, ds, cachedPunches));
  const done = ses.filter((x) => x.o != null && x.o > x.i);
  const open = ses.filter((x) => x.o == null);

  // Additive only (new fields, every existing field/behavior above and
  // below is untouched) - AttendX's own Attendance/Att. Card screens need
  // the actual first-IN/last-OUT minute-of-day and shift code to render a
  // day row, which this function already computes internally but never
  // exposed on its own result before now. Covers every return path below
  // (off-day/Absent/MP/a normal day) uniformly, since it runs before any
  // of them.
  r.shiftCode = shift.code || null;
  // MySQL source-of-truth feature (2026-12) - additive, same "expose what
  // evalDay already resolves internally" pattern as shiftCode/inM/outM:
  // the IN punch's site (first session's, if any) and the rule version id
  // that produced this result, both purely for ap_daily_attendance's own
  // Workbench-readable columns. Nothing existing reads either field.
  r.site = ses[0] ? (ses[0].site || null) : null;
  r.ruleVersionId = await ruleVersionEngine.versionIdInForce(ds, cachedVersions);
  // Late/Grace/OT feature (2026-12, docs/attendance-payroll/PLAN_late_grace_ot.md) -
  // FLEXI (HO/Sales) vs FIXED (Site) drives the OT boundary below. A shift
  // saved before this field existed has no `type` at all - defaulted to
  // 'FIXED' here, the behavior-preserving choice (OT boundary unchanged).
  r.shiftType = shift.type === 'FLEXI' ? 'FLEXI' : 'FIXED';
  if (ses.length) r.inM = ses[0].i;
  if (done.length) r.outM = done[done.length - 1].o;

  if (shift.off) {
    const w = done.reduce((a, x) => a + (x.o - x.i), 0) / 60;
    r.work = w;
    r.status = shift.holiday ? 'H' : 'WO';
    if (w > 0) {
      r.co = w >= policy.offFull ? 1 : w >= policy.offHalf ? 0.5 : 0;
      r.coWhy = 'Worked ' + w.toFixed(1) + 'h on ' + (shift.holiday ? 'a holiday' : 'the weekly off');
      if (r.co > 0) {
        // Comp-off approval workflow (2026-12, same feature) - a worked-hours
        // credit is never auto-credited; it starts Pending and only becomes
        // Approved through an explicit HOD/HR decision (coLedgerService.js).
        // This note is the employee-facing counterpart of that state.
        r.coBadgeNote = 'Comp-off earned: ' + (r.co === 1 ? '1 day' : '½ day') + ' (pending approval)';
      }
      r.why.push((shift.holiday ? 'Holiday' : 'Weekly off') + ' - no present marking. Worked ' + w.toFixed(1) + 'h -> ' +
        (r.co ? r.co + ' Comp-off earned' : 'below ' + policy.offHalf + 'h, no Comp-off') +
        ' (rule: >=' + policy.offHalf + 'h = 0.5, >=' + policy.offFull + 'h = 1)');
    } else if (open.length) {
      r.why.push('Single punch on an off day - no hours, no Comp-off');
    }
    return await applyOverlays(empCode, ds, r, shift, cachedLeave);
  }

  const sMin = t2m(shift.s);
  let eMin = t2m(shift.e);
  if (eMin <= sMin) eMin += 24 * 60; // overnight shift (e.g. S2) - end time wraps past midnight on the same minute scale
  // Additive only (Attendance Report, 2026-12) - the scheduled shift-end
  // minute, same "expose what evalDay already computes internally" pattern
  // as shiftCode/inM/outM above. Nothing existing reads this.
  r.shiftEndMin = eMin;

  if (!ses.length) { r.status = 'A'; r.why.push('No punch and no approved leave -> Absent'); return await applyOverlays(empCode, ds, r, shift, cachedLeave); }
  const firstIn = ses[0].i;
  if (!done.length) {
    r.status = 'MP';
    r.why.push('Only IN punch - OUT missing -> counted as ' + ((policy.pxLop == null ? 1 : policy.pxLop) === 0.5 ? 'Half Day (0.5 LOP)' : 'Absent (1 LOP)') + ' as per policy (no regularization)');
    return await applyOverlays(empCode, ds, r, shift, cachedLeave);
  }
  r.work = done.reduce((a, x) => a + Math.max(0, x.o - Math.max(x.i, sMin)), 0) / 60;
  r.reqOut = Math.max(firstIn, sMin) + shift.req * 60;
  if (open.length) r.why.push('A later IN has no OUT - only completed IN->OUT pairs are counted');

  const base = shift.maxIn ? t2m(shift.maxIn) : sMin;
  const gEnd = base + (shift.graceMin || 0);
  // Owner rule (ESS round 6, 2026-12): grace and late are mutually exclusive in what is SHOWN/COUNTED - a shift with a grace window never reports "Late" (its grace-used-up days are Half Days). Label flag only; status/payroll unchanged.
  r.gs = Boolean(shift.graceDays);
  let lateHD = false;
  if (shift.lateAct === 'NONE') {
    r.why.push('No late rule for this shift');
  } else if (firstIn <= base) {
    r.why.push('On time');
  } else {
    let excused = false;
    if (shift.graceMin && firstIn <= gEnd) {
      // graceAttempts (2026-12, same feature) - every grace-window IN counts
      // here, excused or not, so live messaging can say "this is your Nth
      // late arrival this cycle" even on the occasion that finally gets
      // rejected (graceUsed itself only ever counts EXCUSED occasions).
      ctx.graceAttempts = (ctx.graceAttempts || 0) + 1;
      if (!shift.graceDays) { excused = true; r.why.push('Within the ' + shift.graceMin + '-min grace window'); }
      else if (ctx.graceUsed < shift.graceDays) {
        ctx.graceUsed++; r.grace = true; excused = true;
        r.why.push('Within grace - occasion ' + ctx.graceUsed + ' of ' + shift.graceDays + ' this cycle');
      } else {
        r.why.push('All ' + shift.graceDays + ' grace occasions this cycle are used');
      }
    }
    if (!excused) {
      r.late = true;
      r.lateMin = Math.round(firstIn - base);
      if (shift.lateAct === 'MARK') { r.lateMark = true; r.why.push('Late by ' + r.lateMin + ' min -> 1 late mark'); }
      else { lateHD = true; r.why.push('Late by ' + r.lateMin + ' min -> Half Day'); }
    }
  }
  r.graceAttempts = ctx.graceAttempts || 0;

  // Very-late cutoff (2026-12, same feature) - optional, per-shift, unset by
  // default (zero behavior change). When set and exceeded, it forces Half
  // Day regardless of the grace/lateAct outcome above - a deliberately
  // separate, stricter tier HR can opt into per shift.
  r.veryLate = false;
  if (shift.veryLateCutoff && firstIn > t2m(shift.veryLateCutoff)) {
    r.veryLate = true;
    lateHD = true;
    r.why.push('Past the very-late cutoff (' + shift.veryLateCutoff + ') -> Half Day');
  }

  if (r.work < shift.half) { r.status = 'A'; r.why.push('Worked ' + r.work.toFixed(1) + 'h < ' + shift.half + 'h -> Absent'); }
  else if (lateHD) { r.status = 'HD'; }
  else if (r.work < shift.req) { r.status = 'HD'; r.why.push('Worked ' + r.work.toFixed(1) + 'h (>= ' + shift.half + 'h, < ' + shift.req + 'h) -> Half Day'); }
  else { r.status = 'P'; r.why.push('Worked ' + r.work.toFixed(1) + 'h >= ' + shift.req + 'h -> Full Day'); }

  // OT (2026-12, same feature) - computation is now ALWAYS run (every shift
  // type/policy), decoupled from policy.otCO: otCO only gates whether OT
  // converts to Comp-off credit, matching "OT just shown/reported" for
  // policies with otCO off (was previously 0/invisible there entirely).
  // FLEXI shifts (HO/Sales) start OT only once the required-completion time
  // is also reached (max(shift end, reqOut)); FIXED (Site) keeps the
  // original, unchanged boundary (shift end).
  const otBoundary = r.shiftType === 'FLEXI' ? Math.max(eMin, r.reqOut) : eMin;
  let otRawMin = done.reduce((a, x) => a + Math.max(0, x.o - Math.max(x.i, otBoundary)), 0);
  const otThresholdMin = policy.otThresholdMin != null ? policy.otThresholdMin : 30;
  const otRoundingMin = policy.otRoundingMin > 0 ? policy.otRoundingMin : 15;
  if (otRawMin > 0) {
    otRawMin = otRawMin < otThresholdMin ? 0 : Math.floor(otRawMin / otRoundingMin) * otRoundingMin;
  }
  r.ot = otRawMin / 60;
  if (r.ot > 0) {
    if (policy.otCO) {
      r.co = r.ot >= policy.otFull ? 1 : r.ot >= policy.otHalf ? 0.5 : 0;
      r.coWhy = 'OT ' + r.ot.toFixed(1) + 'h after required completion';
      if (r.co > 0) r.coBadgeNote = 'Comp-off earned: ' + (r.co === 1 ? '1 day' : '½ day') + ' (pending approval)';
      r.why.push('OT after required completion: ' + r.ot.toFixed(1) + 'h -> ' + (r.co ? r.co + ' Comp-off' : 'below ' + policy.otHalf + 'h, no Comp-off') +
        ' (rule: >=' + policy.otHalf + 'h = 0.5, >=' + policy.otFull + 'h = 1)');
    } else {
      r.why.push('OT after required completion: ' + r.ot.toFixed(1) + 'h (report only, no Comp-off for this policy)');
    }
  }
  return await applyOverlays(empCode, ds, r, shift, cachedLeave);
}

// 12-hour time-of-day formatter (e.g. "9:55 PM") for LIVE message text only
// (Late/Grace/OT plan, Phase 2) - deliberately separate from any 24-hour
// formatter used elsewhere (e.g. calendar rows), per the plan's own note.
// Accepts a minute-of-day value that may exceed 1440 (an overnight
// shift's own minute scale, same as everywhere else in this file) -
// normalized back into a real 0-1439 clock time before formatting.
function m2t12(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return h12 + ':' + String(mm).padStart(2, '0') + ' ' + ampm;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Live, in-progress "today" evaluation (Late/Grace/OT plan, Phase 2) - NOT
// evalDay(). evalDay evaluates a CLOSED day (an IN with no OUT yet is
// simply "MP", never computes reqOut/late-grace at all - see its own
// `!done.length` branch above) - this instead mirrors evalDay's late/
// grace logic for the case that actually matters while an employee is
// still clocked in: "what should I expect, what time can I leave". Ctx
// (graceUsed/graceAttempts) is NOT a fresh {0,0} (that is
// overviewService's own, deliberately cycle-unaware, "Today" tile
// convention) - it is replayed from the REAL cycle-to-date history
// (every day from this cycle's start through YESTERDAY), so today's
// grace/late evaluation is genuinely cycle-aware, same as a real evalRange
// would be if today were already a closed day.
//
// NEW RULE (direct instruction, 2026-12, false-reject-adjacent hardening -
// "full day must never look reachable once it mathematically isn't"): the
// required-OUT time for a FULL day can never be communicated past the
// shift's own window end - if completing the required hours from this
// IN time would run past shift end (reqOut > eMin), OR the employee is
// already late beyond the grace/maxIn cutoff in a way that forces Half
// Day (the existing lateHD mechanic), a full day is already impossible
// today: the hint shows the HALF-day completion time instead, never the
// (already-impossible) full-day reqOut.
// `sessionsOverride` ({i, o} in minutes, `o` omittable for an open IN) -
// a testing seam only, exactly like evalDay's own (see its comment) -
// every real call site omits it and gets the real getSessionsForDate.
// `prefetch` (2026-12, manager-panel build, same N+1 FIX convention as
// evalDay/evalRange's own optional {punches, leaveRequests, ruleVersions}
// param - see evalDay's own header for the full reasoning) - when
// supplied, every lookup below (shift/policy resolution, the cycle-to-date
// replay's own evalDay calls, and the final getSessionsForDate) reads from
// these already-fetched arrays instead of re-fetching per call. Needed for
// a manager bootstrap scanning many employees' "today" status in one
// request (confirmed live: ONE evalToday call against this repo's test
// store took ~3s with no prefetch, almost entirely cycle-replay store
// round trips - the exact N+1 shape this param already fixes elsewhere in
// this file). Every existing caller (omits it) gets byte-identical
// behavior to before this change.
async function evalToday(empCode, ds, sessionsOverride, prefetch) {
  const cachedVersions = prefetch && prefetch.ruleVersions;
  const cachedHolidays = prefetch && prefetch.holidays;
  const shift = await resolveShiftForEngine(empCode, ds, cachedVersions, cachedHolidays);
  const policy = await ruleVersionEngine.policyOf(empCode, ds, cachedVersions);
  if (!shift || !policy) return null;
  if (shift.off) return { punched: false, off: true, holiday: Boolean(shift.holiday) };

  // Cycle-to-date replay, strictly BEFORE today - never includes today
  // itself (today is evaluated fresh, below, with the replayed ctx).
  const cycleStartYmd = payCycleService.ymd(payCycleService.cycleStartForDate(ds));
  const ctx = { graceUsed: 0, graceAttempts: 0 };
  if (cycleStartYmd < ds) {
    const yesterday = payCycleService.ymd(new Date(new Date(ds + 'T00:00:00').getTime() - 24 * 60 * 60 * 1000));
    if (cycleStartYmd <= yesterday) {
      for (const d of dateRange(cycleStartYmd, yesterday)) await evalDay(empCode, d, ctx, undefined, prefetch);
    }
  }

  const ses = fiLo(sessionsOverride || await getSessionsForDate(empCode, ds, prefetch && prefetch.punches));
  if (!ses.length) return { punched: false, off: false };
  const firstIn = ses[0].i;
  const done = ses.filter((x) => x.o != null && x.o > x.i);
  const outM = done.length ? done[done.length - 1].o : null;

  const sMin = t2m(shift.s);
  let eMin = t2m(shift.e);
  if (eMin <= sMin) eMin += 24 * 60;

  // Mirrors evalDay's own late/grace block exactly (same ctx mutation
  // convention), applied to TODAY's firstIn.
  const base = shift.maxIn ? t2m(shift.maxIn) : sMin;
  const gEnd = base + (shift.graceMin || 0);
  let late = false, lateMin = 0, grace = false, lateMark = false, lateHD = false;
  if (shift.lateAct === 'NONE') {
    // no late rule for this shift
  } else if (firstIn <= base) {
    // on time
  } else {
    let excused = false;
    if (shift.graceMin && firstIn <= gEnd) {
      ctx.graceAttempts = (ctx.graceAttempts || 0) + 1;
      if (!shift.graceDays) { excused = true; }
      else if (ctx.graceUsed < shift.graceDays) { ctx.graceUsed++; grace = true; excused = true; }
    }
    if (!excused) {
      late = true;
      lateMin = Math.round(firstIn - base);
      if (shift.lateAct === 'MARK') lateMark = true; else lateHD = true;
    }
  }
  const graceAttempts = ctx.graceAttempts || 0;

  let veryLate = false;
  if (shift.veryLateCutoff && firstIn > t2m(shift.veryLateCutoff)) { veryLate = true; lateHD = true; }

  const reqOut = Math.max(firstIn, sMin) + shift.req * 60;
  const halfOut = Math.max(firstIn, sMin) + shift.half * 60;
  // Gated on `late` (unexcused lateness) - NEVER for an on-time or a
  // grace-EXCUSED arrival, even if reqOut's own math would exceed eMin
  // for them too. Grace's whole point is to forgive minor lateness with
  // no penalty - for some shifts (e.g. HO1, whose maxIn+req lands
  // EXACTLY on its own shift end) any grace-window arrival at all pushes
  // reqOut past eMin, but that is NOT "impossible", it only means
  // completing the day runs a little past the shift's nominal end time,
  // same as evalDay's own real close-of-day logic already allows (status
  // only depends on hours worked >= req, never on reqOut vs eMin).
  const impossibleFullDay = late && reqOut > eMin;
  const forcedHalfDay = lateHD || impossibleFullDay;

  const shiftType = shift.type === 'FLEXI' ? 'FLEXI' : 'FIXED';
  let ot = 0;
  if (outM != null) {
    const otBoundary = shiftType === 'FLEXI' ? Math.max(eMin, reqOut) : eMin;
    let otRawMin = Math.max(0, outM - Math.max(firstIn, otBoundary));
    const otThresholdMin = policy.otThresholdMin != null ? policy.otThresholdMin : 30;
    const otRoundingMin = policy.otRoundingMin > 0 ? policy.otRoundingMin : 15;
    if (otRawMin > 0) otRawMin = otRawMin < otThresholdMin ? 0 : Math.floor(otRawMin / otRoundingMin) * otRoundingMin;
    ot = otRawMin / 60;
  }

  // Message priority (Late/Grace/OT plan's message list, adapted for a
  // live/open "today"): forcedHalfDay always wins first - a full day is
  // already impossible, so nothing else is worth telling the employee.
  let message;
  if (forcedHalfDay) {
    message = 'Late arrival — today will be Half Day. Half day OUT after ' + m2t12(halfOut) + '.';
  } else if (shiftType === 'FIXED' && lateMark) {
    message = 'Late arrival recorded: ' + ordinal(graceAttempts || 1) + ' this cycle.';
    const latePer = policy.latePer || 0;
    if (latePer && (ctx.graceAttempts || 0) % latePer === 0) {
      const d = Math.floor((ctx.graceAttempts || 0) / latePer);
      message += ' ' + (ctx.graceAttempts || 0) + ' late arrivals this cycle — ' + d + ' day(s) deducted from present days.';
    }
  } else if (grace) {
    message = 'Grace used: ' + ctx.graceUsed + ' of ' + shift.graceDays + ' this cycle. Complete ' + shift.req + 'h — you can punch out after ' + m2t12(reqOut) + '.';
  } else {
    message = 'Required OUT: ' + m2t12(reqOut) + ' to complete your ' + shift.req + 'h.';
  }
  if (outM != null && ot > 0) {
    message += ' Overtime today: ' + ot.toFixed(1) + 'h.';
  }

  return {
    punched: true, firstIn, outM, shiftType,
    late, lateMin, lateMark, grace, graceUsed: ctx.graceUsed, graceAttempts, graceCap: shift.graceDays || 0,
    veryLate, reqOut, halfOut, impossibleFullDay, forcedHalfDay,
    ot, otThresholdMin: policy.otThresholdMin != null ? policy.otThresholdMin : 30,
    message
  };
}

// Every calendar date in [fromYmd, toYmd] inclusive, ascending.
function dateRange(fromYmd, toYmd) {
  const out = [];
  let d = new Date(fromYmd + 'T00:00:00');
  const end = new Date(toYmd + 'T00:00:00');
  while (d <= end) { out.push(payCycleService.ymd(d)); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); }
  return out;
}

// evalDay for every date in a range, threading ONE grace-occasion
// counter across the whole range (a cycle, normally) - handover §6c's
// own "graceDays per cycle" semantics. `prefetch` (N+1 FIX, 2026-12,
// pilot-blocking - see evalDay's own comment) passes straight through to
// every evalDay call in the loop - omitted, every date re-fetches live
// as before (byte-identical to pre-fix behavior).
async function evalRange(empCode, fromYmd, toYmd, prefetch) {
  const ctx = { graceUsed: 0, graceAttempts: 0 };
  const dates = dateRange(fromYmd, toYmd);
  const out = [];
  for (const ds of dates) out.push(await evalDay(empCode, ds, ctx, undefined, prefetch));
  return out;
}

// Ported from the demo's own summ(days) (handover §5/§6 - LOP formula,
// punctuality %, attendance %). `days` here are plain evalDay results
// (no leave-status overlay or coAdj - see coLedgerService.js for the
// comp-off-adjustment layer this feeds into).
function summ(empCode, days, policy) {
  const s = {
    total: days.length, P: 0, HD: 0, A: 0, MP: 0, WO: 0, H: 0, NA: 0, WFH: 0, L: 0,
    late: 0, lateAny: 0, lateMin: 0, lateMarks: 0, graceUsed: 0, ot: 0, co: 0, coAdj: 0, byType: {}
  };
  days.forEach((d) => {
    // WFH rule FINAL (direct instruction, 2026-12) - a ½ WFH + ½ leave
    // same-day split is counted fractionally into BOTH buckets, never as
    // a single whole-day status (matches the demo's own summ()).
    if (d.split) {
      Object.entries(d.split).forEach(([k, v]) => { s[k] = (s[k] || 0) + v; });
      if (d.split.L) s.byType[d.lt] = (s.byType[d.lt] || 0) + d.split.L;
    } else {
      s[d.status] = (s[d.status] || 0) + 1;
    }
    if (d.late) { s.lateAny++; if (!d.gs) { s.late++; s.lateMin += d.lateMin; } }
    if (d.lateMark) s.lateMarks++;
    if (d.grace) s.graceUsed++;
    s.ot += d.ot; s.co += d.co; s.coAdj += d.coAdj || 0;
  });
  const latePer = policy ? (policy.latePer || 0) : 0;
  const lateDed = latePer ? Math.floor(s.lateMarks / latePer) : 0;
  // Additive only (Late/Grace/OT Phase 5, ROADMAP C23) - exposes the
  // already-computed late-mark deduction (same demo-mirrored formula,
  // `s.lateDed` in the demo's own summ()) so a caller (the new Late &
  // Grace report) never has to re-derive it with a second copy of this
  // formula - every existing use of `s.lop` below is unchanged.
  s.lateDed = lateDed;
  const pxLop = policy && policy.pxLop != null ? policy.pxLop : 1;
  s.mpLop = s.MP * pxLop;
  s.lop = Math.max(0, s.A + s.mpLop - s.coAdj) + s.HD * 0.5 + lateDed;
  s.payable = s.total - s.lop;
  s.worked = s.P + s.HD + s.MP;
  const base = s.total - s.WO - s.H;
  s.attPct = base ? Math.round(((s.P + s.HD * 0.5 + s.L + s.WFH) / base) * 100) : 100;
  s.punct = s.worked ? Math.round(((s.worked - s.lateAny) / s.worked) * 100) : 100;
  return s;
}

module.exports = { t2m, minutesFromMidnight, getSessionsForDate, fiLo, resolveShiftForEngine, evalDay, evalToday, dateRange, evalRange, summ, m2t12, ordinal };
