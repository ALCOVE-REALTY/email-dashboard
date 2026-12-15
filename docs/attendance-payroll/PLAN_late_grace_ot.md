# Late / Grace / OT / Working Hours (AttendX ESS + demo-copy console)

## Context

Late/Grace/Overtime/Working-hours rules for all three shift families — **HO** (FLEXI, 09:00–18:30),
**Sales** (FLEXI, 09:30–19:00, no late-count), **Site** (FIXED, 08:00–18:00, late-count →
day-deduction) — driven entirely by Shift Rules config, computed once through the single engine
(`src/attendancePayroll/attendanceEngine.js`, mirrored byte-identically in the demo-copy
console's `public/attendx-demo/demo-engine.js`), shown identically in the employee app, HR
reports, and payroll.

**Correction from your last message: the real employee app is `demo-engine.js` running in
`APP==='ess'` mode** — `public/js/attendx.js` is dead code (only handles login). All
badge/KPI/punch-confirm/notification work targets `demo-engine.js`'s `ess` branch, not
`attendx.js`.

I pulled the two official docs (`docs/attendance-payroll/HR Site Shifts - Rules & Logics.docx`,
`HR Site Sales&Mrkt Shifts - Rules & Logics.docx`) and cross-checked every numeric rule against
the current `SEED_SHIFTS`/`SEED_POLICIES` in `ruleVersionEngine.js` and the live `evalDay` logic
in both engine copies. Result: **almost everything the docs require is already correctly
implemented** — the real gap list is short and precise (below). I also had a research pass
confirm exactly what exists today in `demo-engine.js`'s ESS mode and in the console's Shift
Rules form, so nothing below is guessed.

## Gap list — doc/spec requirement vs. current code

| # | Requirement | Current state | Verdict |
|---|---|---|---|
| 1 | Site: grace ≤08:10, late mark after, no upper bound | `S1: maxIn:'', graceMin:10, graceDays:0, lateAct:'MARK'` → open-ended MARK, exactly matches doc (doc has no late-window upper bound either) | **No gap** |
| 2 | Site: every 3 lates = 1 day deduction (`INT(lates/3)`) | `SITE policy: latePer:3`, `summ()`'s `lateDed=Math.floor(s.lateMarks/latePer)` | **No gap** |
| 3 | Site: Full≥10h / Half 5–10h / Absent<5h | `S1: req:10, half:5` | **No gap** |
| 4 | Site: night shift, no late/grace | `S2: lateAct:'NONE', graceMin:0` → `evalDay` skips late logic entirely | **No gap** |
| 5 | Site: comp-off slabs, OT (<5h nil / 5–10h ½ / ≥10h 1) and weekly-off/holiday work (same slabs) | `SITE policy: otHalf:5, otFull:10, offHalf:5, offFull:10` | **No gap** |
| 6 | Site: comp-off validity 30 days, auto-credit, Reporting Manager/HOD approval | `coValid:30, coAutoAdj:true` (validity ✓); `coLedger()` (`demo-engine.js:752-756`) auto-approves any comp-off with no explicit `COAPP` record once 4 days have elapsed (`const auto=Math.round((TODAY-pd(d.date))/864e5)>=4`) — **not a real manager action** | **Real gap, NOW IN SCOPE per your correction** — see the new Comp-off approval workflow section below |
| 7 | Sales: 09:30–19:00, req 8.5h, IN≤10:30 eligible else unconditional Half Day | `SALES1: s:09:30,e:19:00,req:8.5,half:4.5,maxIn:10:30,graceMin:0,graceDays:0,lateAct:'HD'` — `graceMin:0` skips grace entirely, so any IN>10:30 immediately sets `lateHD=true` → forced HD regardless of hours | **No gap** — already enforces the doc's unconditional-HD rule correctly |
| 8 | Sales: no late count/deduction | `SALES policy: latePer:0` → `summ()`'s `lateDed` is always 0 | **No gap** |
| 9 | Sales: Sunday comp-off ≥4.5h half / ≥8.5h full | `SALES policy: offHalf:4.5, offFull:8.5` | **No gap** |
| 10 | HO: 6th grace occasion this cycle → Half Day | `HO1: graceDays:5, lateAct:'HD'` → the 6th occasion fails the `ctx.graceUsed<graceDays` check and falls into the `lateAct==='HD'` branch | **No gap** (mechanic), but no counter exists yet for the "this is your Nth late arrival" wording — see #11 |
| 11 | "This is your 6th late arrival this cycle" live message | `ctx.graceUsed` only counts *excused* occasions (caps at 5) — no counter for "how many late-and-in-the-grace-window arrivals total" | **Real gap** — new `graceAttempts` counter |
| 12 | HO: OT = OUT − max(shift end, IN+8.5h) | `evalDay`'s `r.ot` always uses fixed `eMin`, and OT is only computed at all `if (policy.otCO)` — **HO's `otCO:false`, so HO currently gets zero OT/visibility** | **Real gap** — needs a `shift.type` (FLEXI/FIXED) boundary conditional, AND decoupling "compute/show OT" from "convert OT to comp-off" (policy.otCO) |
| 13 | Every IN shows required OUT time | `r.reqOut = Math.max(firstIn, sMin) + shift.req*60` **already computed for every shift type**, FLEXI and FIXED alike | **No gap in computation** — just needs surfacing live (see #15) |
| 14 | OT threshold (default 30m) + rounding (default 15m), all shift types | No such fields exist anywhere | **Real gap** — new policy fields |
| 15 | Live punch-confirm messaging (grace used, required OUT, late-mark-this-cycle, OT, comp-off) | `recordPunch`/`todayState` (real) and `confirmPunch` (demo) return only punch-state + a generic "Punch IN marked at {time} · face {score}%" toast — **zero engine data reaches the punch-confirm flow** | **Real gap** — new cycle-to-date live-evaluation path |
| 16 | Calendar day shows actual IN/OUT/hours + "Comp-off earned" on a worked weekly-off/holiday day | `dayRow()` in `demo-engine.js` **already shows real IN/OUT/hours unconditionally** (not suppressed) and already shows a `+{n} CO` badge — but the text note alongside it still falls through to the generic "Weekly Off"/"Holiday" label instead of a dedicated "Comp-off earned: ½ day (pending approval)" message | **Small real gap** — note-selection logic, not a display-suppression bug |
| 17 | Optional "very late" second cutoff (your instruction: new, default OFF, HR sets per shift) | Does not exist | **Real gap** — new optional `veryLateCutoff` shift field |
| 18 | Employee-facing messages, home screen | Your correction: **no bell** — every message (grace used, late recorded, deduction, half day, required OUT, OT, comp-off earned/credited) shows on the home screen **below the Punch button**, same spot/style as today's early-OUT hint (`ti.early` → `.hint-early` div, `demo-engine.js:523,976`), live-computed on every render — no new store | Confirmed feasible: `tInfo()` (`demo-engine.js:520-524`) is already a pure function recomputed from `getDaysRaw`/`todayState()` on every render — extend it to also return the new message text, no persistence needed. Today `.hint-early` renders inside the hero card, ABOVE the quick-actions card that holds the Punch button (`demo-engine.js:973-979`) — the new message block moves to a new spot in that same markup, below the Punch button's `.card`, reusing the exact `.hint-early` CSS class/style. |
| 19 | Shift Rules form exposes every parameter listed in your message | See field table below | **Mostly exists**; 3 fields genuinely missing |
| 20 | HR console report tabs fetch from a server route like Attendance Report | Confirmed: Attendance Report already does exactly this (`GET /api/attendance/reports/attendance-summary*` → `reportsService.js`) — **not** client-side computed | Design confirmed — new tabs follow the same pattern |

### Shift Rules / Policy form — field-by-field (console `shiftForm`/`grpForm` in `demo-engine.js`)

| Field | Status |
|---|---|
| Start/end time, required hours, full/half thresholds | Exists (`f_s`,`f_e`,`f_req`,`f_half`) |
| On-time/grace window, grace count/cycle | Exists (`f_max`,`f_gm`,`f_gd`) |
| Which occasion → Half Day | Already achieved via existing `f_gd`+`f_late` combo, no new field |
| Late-mark cutoff | Already = `f_max`+`f_gm`, no separate field needed |
| Lates-per-deduction | Exists (`f_lp_<policy>` / `g_lp`) |
| Max eligible IN for full day | Exists (`f_max`), already enforces unconditional HD correctly (gap #7) |
| Comp-off slabs (OT, weekly-off/holiday) | Exists (`g_oh`,`g_of`,`g_wh`,`g_wf`) |
| Comp-off validity | Exists (`g_cm`,`g_cd`) |
| Weekly-off day(s) | Exists (`g_d0`..`g_d6`) |
| **Very-late cutoff** | **Missing — new field** |
| **OT start rule (FLEXI vs FIXED)** | **Missing — new `f_type` addition** (reuses existing `f_type`, which today only distinguishes work/off — extend its options) |
| **OT threshold / rounding minutes** | **Missing — two new fields** |
| Night-shift indicator | Auto-derived from `e<=s` already (`isOvernight`) — proposing to keep it derived (shown as a read-only "(Night Shift)" label on the form) rather than add a redundant stored flag that could drift from the actual times |
| Comp-off approval toggle | Missing, but this is gap #6 — out of scope this round |

## Shift Rules field additions (both engines: `ruleVersionEngine.js` + demo-engine.js's shift/policy shape)

**Shift-level:**
- `type`: extend existing work/off concept with `'FLEXI' | 'FIXED'` for working shifts (HO1/HO2/SALES1 → `FLEXI`; S1/S2 → `FIXED`). Drives the OT boundary.
- `veryLateCutoff` (optional time-of-day) — unset by default, zero behavior change until HR sets it per shift.

**Policy-level:**
- `otThresholdMin` (default 30), `otRoundingMin` (default 15) — apply to every shift type uniformly (your confirmed answer).

## Engine changes (`attendanceEngine.js`, mirrored into `demo-engine.js`)

1. Decouple OT **computation** from `policy.otCO`: always compute `r.ot` (respecting the new
   type-conditional boundary below); only add comp-off credit (`r.co`/`otHalf`/`otFull`) when
   `policy.otCO` is true. This unblocks HO's OT visibility (gap #12) without changing HO's
   existing "no comp-off for staying late" behavior, and matches your own "Shudhu
   dekhabe/report" (OT just shown/reported) wording for Site/Sales.
2. OT boundary: `shift.type==='FLEXI'` → `Math.max(eMin, r.reqOut)`; `'FIXED'` → `eMin`
   (unchanged, byte-identical to today for Site).
3. Apply `otThresholdMin`/`otRoundingMin` uniformly after computing raw OT minutes, any shift
   type.
4. New `ctx.graceAttempts` — increments on every grace-window IN regardless of excused/rejected
   (only meaningful for shifts with `graceDays>0`, i.e. HO; Sales/Site don't use grace so this
   stays 0 for them, no behavior change).
5. New optional "very late" check, only active when `shift.veryLateCutoff` is set: IN later than
   it forces `status='HD'` with its own message; otherwise completely unchanged.
6. `reportsService.js`'s `earlyMin`: anchor to `r.reqOut` for FLEXI shifts (was always
   `shiftEndMin`).
7. Off-day (`shift.off`) branch: when `r.co>0`, set a dedicated `r.coBadgeNote` (e.g.
   `"Comp-off earned: {co} day (pending approval)"`) distinct from the generic `WO`/`H` status
   label, so the UI can show it instead of falling through to "Weekly Off"/"Holiday" (gap #16).

## Live punch wiring (`punchService.js` + demo-engine.js's `confirmPunch`)

New `attendanceEngine.evalToday(empCode, ds)`: replays the cycle-to-date via `evalRange`/`summ`
through yesterday to build the real `{graceUsed, graceAttempts}` context (NOT a fresh
`{graceUsed:0}` — `overviewService.js`'s fresh-ctx pattern stays as-is for its own "Today" tile,
intentionally cycle-unaware), then evaluates today with it. `recordPunch()`/`todayState()` add a
new `evalToday` block: `{late, lateMark, grace, graceAttempts, graceCap, half, reqOut, ot,
otThresholdMin, coEarned, message}`. The demo console's own `confirmPunch()` gets the matching
patch to read and display this same block (mirrored formula, bridged real data).

## Message text — full final list (12-hour time, e.g. "6:36 PM" — not the existing 24-hour
`m2t()` used in calendar rows; a separate 12-hour formatter is added for message text only).
Every `{placeholder}` is produced by the engine changes above, nothing new to invent.

**Every IN (any shift type):** required-OUT line always included: *"Required OUT: {reqOutTime}
to complete your {req}h."*

**HO (FLEXI, has grace):**
1. Grace, not yet 6th: *"Grace used: {graceUsed} of {graceDays} this cycle. Complete {req}h —
   you can punch out after {reqOutTime}."*
2. 6th+ grace-window IN this cycle: *"This is your {graceAttempts}{ordinal} late arrival this
   cycle — today is marked as Half Day."*
3. Beyond grace window, no `veryLateCutoff`: *"Late mark recorded for today."* (unchanged)
4. Beyond grace window, `veryLateCutoff` exceeded: *"This is a very late arrival — today is
   marked as Half Day."*
5. On-time: no message.
6. OUT at/after `reqOut`, OT ≥ threshold: *"Overtime today: {otHours}h."* Below threshold: no
   OT message (report-only).

**Sales (FLEXI, no grace, no late count):**
7. IN ≤ maxIn (10:30): no message (silent).
8. IN > maxIn: *"Your IN time is after {maxInTime} — today is marked as Half Day."*
   (No "late arrival" / count language — Sales has no late tracking at all.)

**Site (FIXED, late-count) — every late punch always gets message #9; milestone days get BOTH
#9 and #10 (two separate lines, not combined):**
9. Every late arrival (IN after grace end, i.e. after 08:10): *"Late arrival recorded:
   {n}{ordinal} this cycle."* — `{n}` = running `lateMarks` count this cycle, from the live
   cycle-to-date replay (gap #15).
10. ADDITIONALLY, only when `{n}` is a 3rd/6th/9th… milestone, a second line: *"{n} late
    arrivals this cycle — {d} day(s) deducted from present days."*
11. The "late window" is simply [grace end (today: 08:10, via existing `maxIn`/`graceMin`),
    `veryLateCutoff` if set, else unbounded] — no third field needed, messages #9/#10 fire
    identically anywhere in that window, configurable purely via the two existing/new time
    fields (confirmed — no separate late-window-end field).
12. Beyond `veryLateCutoff` (when HR sets it, e.g. to 09:00 — default unset, zero behavior
    change): *"This is a very late arrival — today is marked as Half Day."* (replaces, not adds
    to, #9/#10 for that day).
13. OUT after shift end, OT ≥ threshold: *"Overtime today: {otHours}h."* Below threshold: no
    message.

**All shift types, weekly-off/holiday worked day, or Site OT — comp-off state machine (see new
section below for the full approval workflow):**
14. At nightly generation (status becomes Pending): *"Comp-off earned: {co==1?'1 day':'½ day'}
    (pending approval)."*
15. After HOD/HR approves (status becomes Approved, 30-day validity from the generation date):
    *"Comp-off credited: {co==1?'1 day':'½ day'} (valid till {expiryDate})."*
16. After HOD/HR rejects: no credit — no further message shown (the day's record simply shows
    no comp-off; optionally a quiet status note only in the calendar day's detail view, not a
    push-style message).
17. WFH-on-holiday/weekly-off comp-off keeps today's existing auto-approved behavior
    (`coLedger()`'s existing `d.coWfh` branch, `demo-engine.js:754`) — message #15's wording
    applies immediately, no Pending stage, per the earlier WFH-comp-off decision.

All 17 messages render in the SAME home-screen spot (gap #18) — live-computed every render,
no separate message store.

## Comp-off approval workflow (new — replaces gap #6's auto-approve)

Applies to: Site OT credit, weekly-off/holiday worked-day credit (both shift-type-agnostic,
anywhere `r.co>0` from actual work, i.e. NOT the WFH-on-holiday auto-credit path, which keeps
today's auto-approved behavior unchanged).

1. **Nightly generation**: a nightly job scans the previous day's `evalDay` results for every
   employee; any day with `r.co>0` and no existing comp-off record gets one created with
   `status:'Pending'`, `generatedAt:<that night's date>`. This follows the same "once-per-day,
   idempotent" convention already used by `fullStoreBackupService.js`'s nightly backup job
   (a done-marker check, not a brand-new OS-level scheduler) — exact trigger wiring (lazy
   check-on-request vs. an existing external trigger route) to be confirmed against that
   precedent at build time.
2. **Approval queue**: Pending records surface in the existing HOD/HR approval queue (the same
   queue pattern already used for Leave/WFH/Outdoor requests) — approve or reject, by
   Reporting Manager/HOD per the doc.
3. **Approve** → `status:'Approved'`, credited to the employee's comp-off balance, **validity =
   30 days from the generation date** (not the approval date).
4. **Reject** → no credit, ever, for that day.
5. **Remove** today's `coLedger()` 4-day auto-approve fallback (`demo-engine.js:755`'s
   `auto=...>=4` branch) entirely — comp-off is never credited without an explicit approval
   action, for this category.
6. The real server-side equivalent of `coLedger()` (a comp-off ledger service, likely under
   `src/attendancePayroll/`, mirroring this same auto-approve pattern against real data) needs
   locating and the identical fix — confirmed to exist conceptually (the old architecture notes
   describe dedicated `ap_comp_off`/`ap_comp_off_use` stores for this), exact file to be
   confirmed at build time rather than guessed here.
7. Employee-facing text follows the state machine in messages #14–17 above.

## HR console (demo-copy console: `demo-engine.js` ESS/console modes + server)

**Shift Rules form** (console mode): add 3 new fields — very-late-cutoff time input, OT
threshold/rounding minute inputs (policy-level), and extend the existing `f_type` field's
options to include FLEXI/FIXED — each with short help text. These are `demo-engine.js` patches,
approved-patch-whitelist entries (see sign-off note below).

**Report tabs** ("Late & Grace", "Overtime", "Working hours"): these are **server-route-backed**,
exactly like the existing Attendance Report:
- New `src/attendancePayroll/reportsService.js` functions (e.g. `lateGraceReportData`,
  `overtimeReportData`, `workingHoursReportData`), same filter/scope plumbing as
  `attendanceReportData` (employee multi-select, department/HOD, shift/policy, date/cycle,
  `reportScopeFor` access scoping).
- New routes in `src/attendancePayrollRoutes.js`, same `gateView(req,res,'apReports')` pattern
  as the existing `/reports/attendance-summary*` routes, plus CSV/XLSX export reusing the
  existing export helpers' shape.
- New `demo-engine.js` console-mode view code (new `F.type` branches alongside `isAR`), fetching
  from these new routes exactly like the Attendance Report's `isAR` block does today — not
  client-computed.

**Demo-engine.js patch sign-off:** this whole feature's set of `demo-engine.js` patches is
pre-approved as one batch — no per-patch pause during the build. At the end of the build the
full patch list (every approved-whitelist entry added to
`scripts/check-attendance-payroll-demo-sync.js`) plus a screenshot of the new Shift Rules fields
+ report tabs will be shown for review.

## Test plan (spec item E + every gap above)

New/extended `scripts/check-attendance-payroll-*.js` suite(s):
1. HO: 5 excused grace → 6th grace-window IN = Half Day; `graceAttempts` reaches 6 while
   `graceUsed` caps at 5.
2. Sales: IN>10:30 forces Half Day regardless of hours worked (regression-proof existing
   behavior, since this plan touches the shared late-branch code).
3. Site: 3rd/6th/9th late → 1/2/3 day deduction unchanged; two-line message text (every-late +
   milestone).
4. OT: HO now visible (was 0 before), FLEXI boundary starts after `max(shift end, reqOut)`;
   Site/FIXED boundary unchanged (`shift end`); both respect `otThresholdMin`/`otRoundingMin`.
5. `veryLateCutoff` unset → zero behavior change; set and exceeded → forced Half Day with its
   own message, both HO-type and Site-type shifts.
6. Cycle reset at the 25th — `graceUsed`/`graceAttempts` zero for the new cycle.
7. Leave/WFH/holiday days never contribute to late/grace/OT counts (already correct, explicit
   coverage).
8. `punchService.evalToday` threads real cycle-to-date context, proven different from
   `overviewService`'s intentionally-fresh "Today" ctx.
9. Worked weekly-off/holiday day: calendar note shows "Comp-off earned: …" instead of the
   generic off-day label; IN/OUT/hours still shown (regression-proof the already-correct
   display, since gap #16 only touches the note text).
10. New report-tab server routes: correct data for a seeded fixture of late/grace/OT scenarios
    across all 3 shift types, access-scoped the same as the existing Attendance Report.
11. Comp-off approval workflow: nightly generation creates a Pending record (idempotent, no
    duplicate on a second run); approve credits with 30-day validity from the generation date
    (not approval date); reject credits nothing; WFH-on-holiday/weekly-off comp-off stays
    auto-approved (regression-proof, unchanged); the 4-day auto-approve fallback is gone.
12. Home-screen message block: every message in the final list appears in the correct spot
    (below the Punch button, `.hint-early`-styled), live-recomputed with no persisted state,
    across at least one fixture day per shift family (HO/Sales/Site) and per comp-off state
    (Pending/Approved/Rejected/WFH-auto-approved).

Each phase (engine + schema, punch wiring, demo-console patches incl. Shift Rules fields, new
report routes + console tabs) gets its own commit + full gate, per the branch's standing
cadence rule.
