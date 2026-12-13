# Working rules for this repo

## IMPACT CHECK — MANDATORY (2026-11, direct instruction)

Permanent hard rules, followed in every session, for any request that touches this
app's behaviour (not just WhatsApp routing - this supersedes and broadens the older
single "Before implementing any new logic/flow/step" note below, which stays as
WhatsApp-specific detail under this same umbrella):

1. **Before writing any code for a request**, do an impact check: which existing
   features, flows, shared functions, templates, routing/state-priority, schedules,
   send paths, data rules, or shared UI components the change could touch or alter.
2. **If there is ANY risk** that something already working could change or break
   (even "probably fine"), STOP before coding and send an Impact Report:
   - What was asked for (1 line).
   - What existing behaviour could be affected — each item with a concrete example in
     simple words (e.g. "a salary-slip request might be treated as an attendance
     request").
   - Which tests / locked scenarios already cover it, and which new ones will be
     added.
   - The plan to avoid the risk, and any lower-risk alternative.
   Then WAIT for explicit OK. Never start coding before that answer.
3. **If there is no risk at all**, say "Impact check: no existing behaviour affected"
   in one line and proceed.
4. **If a new risk is discovered mid-task**, stop and report it the same way before
   continuing - never push through and mention it only in the final report.
5. **Never "fix" or change working behaviour that wasn't asked about**, even when it
   looks like an improvement - suggest it and wait, exactly like any other new risk.
6. **Gate before reporting anything done** (revised 2026-11, direct instruction -
   REPLACES the earlier "run the FULL locked-scenario suite before reporting done"
   rule): full deterministic suites (`npm run check:all`, or each `check:*` script
   individually) + the headless UI check - both free, zero real API calls, mandatory
   every time - 0 broken. Real-model scenarios (`check-whatsapp-scenarios.js`) are NOT
   part of this mandatory gate any more - they follow the cost rules below instead
   (run only when asked, or the one affected group 1x when a change touches
   understanding/routing). Any broken or flaky result in the mandatory gate means the
   work is NOT done: fix it, or report it clearly and explicitly - never leave it for
   Subhodeep to discover after a push.
7. **Cost (2026-11, direct instruction)** - tests stay free/near-free by default, with
   zero quality tradeoff in live SUBH behavior (no model downgrade, no removed
   escalation, no budget cap that disables AI):
   - Every `check-*.js` script skips real-model calls UNLESS `RUN_REAL_MODEL=1` is
     explicitly set (`scripts/testBootstrap.js`'s own central gate) - a bare `node
     scripts/<any>.js` must never bill by accident, whatever keys are configured.
     `run-pre-push-checks.js` explicitly clears `RUN_REAL_MODEL` for every suite it
     runs, so the gate is always zero-cost. See "Test tiers" below for the full
     mechanism and its hard rules.
   - `check-whatsapp-scenarios.js` is never automatic - run it only when Subhodeep
     asks, or the one group a change's understanding/routing/classification/
     templates/language actually affects, at 1x; 3x only for scenarios being newly
     locked. Correctness first - never skip a genuinely needed real-model check to
     save cost. Use `SCENARIO_REPLAY_CACHE=1` to avoid re-paying for unchanged steps.
     `RUN_REAL_MODEL=1` prints the estimated cost before running and refuses to
     proceed past $1 (`RUN_REAL_MODEL_BUDGET_USD=<amount>` to approve more) - never a
     full-suite run without Subhodeep's OK, never a repeated run "just to see".
   - Every final report of a batch of work ends with a line: "API spend for this
     batch: $X (tests)".
8. **Safety rules alongside the cheaper tests (2026-11, direct instruction)** - the
   cost rules above never trade away correctness verification:
   - If the impact check (rule 1/2) finds the change touches understanding, routing,
     classification, or templates/language, running the affected real-model
     scenario(s) once is MANDATORY before reporting done - not optional, and not
     something a cost concern can skip. The final report must list exactly which
     scenario(s) ran and their results (not just "ran the scenario suite").
   - Once a week, or whenever Subhodeep asks "weekly check", run the FULL real-model
     scenario suite once (no filter) and report results + actual cost (expected
     roughly $2-3) - this is the one standing exception to rule 7's "never automatic".
   - Every final report includes a short "Live smoke test" list: 4-6 exact WhatsApp
     messages Subhodeep can send from the test phone after deploying, each with the
     expected reply, covering the areas the change actually touched.

A committed git **pre-push hook** (`githooks/pre-push`, installed into
`.git/hooks/pre-push` by `scripts/install-git-hooks.js` via npm's own `prepare`
lifecycle script - runs automatically on `npm install`, or by hand with `npm run
prepare`) runs every fully deterministic suite plus the headless UI check
(`scripts/run-pre-push-checks.js`, also runnable directly as `npm run check:all`) and
BLOCKS the push if anything fails, printing which suite. The real-model suites
(`check-subh-language.js`, `check-whatsapp-scenarios.js`, `check-automation-nlu.js`,
`check-workflow-nlu.js`) are deliberately NOT in the hook - they cost real Claude API
calls per run and stay in the manual report-gate (rules 7/8 above) instead, so a push
never silently costs money. Bypass only when genuinely safe to:
`git push --no-verify`.

## Pre-push gate hardening — STANDING RULE (2026-11, direct instruction)

Found live: a newly-added/changed test flaked under the FULL parallel gate (passed
alone, failed when run alongside everything else) - CPU contention from many
concurrent headless Chromium instances, not a code bug. `scripts/run-pre-push-checks.js`
now caps headless-Playwright (UI_CHECKS) suites to a bounded concurrency pool (currently
4 at a time) instead of running all of them at once; the deterministic (non-browser)
suites stay fully parallel. On top of that: any suite that fails its first run is
re-run ALONE, once - a pass on that lone retry means flaky, not broken, and does NOT
block the push, but is logged to `scripts/flaky-tests.md` (with the failure output) and
called out in the gate's own summary. **Every entry in `scripts/flaky-tests.md` must be
fixed before starting any new work** - it is a real, non-deterministic bug (test or app),
never something to leave sitting there. A suite that fails both the first run and the
solo retry is a real failure and blocks the push as normal.

**A new or changed test may only be committed after the FULL parallel gate
(`npm run check:all` / `node scripts/run-pre-push-checks.js`) passes 3 CONSECUTIVE times
in a row** - never just the one suite run alone, which is exactly what let the
contention-sensitivity above go unnoticed the first time. A test that needs this proof
must itself be genuinely deterministic to pass 3 times reliably: no fixed sleeps, no
wall-clock thresholds, no live-data dependencies - wait for real states (a selector,
`networkidle`, a controlled promise/gate) instead. **Speed/performance checks (page-open
timing) and any live-data diagnostic do not belong in the blocking gate at all** - a
timing number is inherently sensitive to whatever else is running on the machine at that
moment (confirmed live: page-open timing varying ~150ms-1000ms on the exact same code,
purely from unrelated CPU load), and a live-data check's own pass/fail can drift for
reasons that have nothing to do with the change being pushed. Both run separately,
reporting their numbers without ever blocking a push: `npm run check:perf` for page-open
timing (`scripts/check-subh-pages-open-speed.js`), `npm run check:live` for any future
live-data diagnostic (none exists in the blocking gate today, per its own GATE SCOPE
comment in run-pre-push-checks.js - next one added should start life as its own
check:live script, never folded into check:all).

## Gate cadence on `feature/attendance-payroll` — branch-scoped speed rule (2026-12,
direct instruction, "safety rekhe speed barao")

**Scoped to this branch only** - the standing "3 consecutive full-gate passes before
committing a new/changed test" rule above stays the default everywhere else in this
repo. On `feature/attendance-payroll`, while working through the Attendance & Payroll/
AttendX build, the cadence is instead:

1. **Every local commit**: run that change's own related suite, then the FULL gate
   (`node scripts/run-pre-push-checks.js`) ONCE clean - not 3x.
2. **Every GROUP's end** (A5, D23, each C14 write-hook group, C16, D24, C19-20) - full
   gate 3 CONSECUTIVE clean runs before starting the next group.
3. **Before merging to main, pushing, or deploying** - full gate 3x clean PLUS
   Subhodeep's own manual test. This does not change.
4. **One logical commit per group's small changes** - not a separate commit per
   function/file touched within the same group.
5. **A known flaky test** (listed in `scripts/flaky-tests.md`) failing under the gate
   gets ONE solo retry; a pass on that retry is treated as flaky, not broken, and
   doesn't block the commit - same meaning as the standing flaky-retry rule above,
   just restated here since it still applies at this relaxed cadence.

Roadmap order this cadence applies to (2026-12, amended - Payroll moved out of
go-live scope, see docs/attendance-payroll/ROADMAP.md's "Go-live scope decision"):
commit plan (demo-engine fix → write-hooks/shadow-id fix → docs source-of-truth →
scratch cleanup) → A5 → D23 → each C14 write-hook group in order EXCEPT group 7
(Payroll, moved to Phase 2) → C16 (minus Salary Master, also moved to Phase 2) →
D24 → C19→C20→C21 → A8 → go-live. Payroll (C14 group 7 + C16's Salary Master) is
Phase 2, built AFTER go-live, with its own impact check/gate cadence/acceptance
pass when it starts - not before. A short status report is due at the end of
every group, before moving to the next one.

## demo-engine.js approved-patch whitelist — sign-off rule (2026-12, direct
instruction)

`scripts/check-attendance-payroll-demo-sync.js`'s `patches` array (see its own
header comment) is the whitelist of every documented, approved difference between
the pristine source (`docs/attendance-payroll/Alcove_AttendX_Employee_App.html`)
and the real served copy (`public/attendx-demo/demo-engine.js`). Adding a NEW entry
to it is split into two tiers, by what the change actually touches:

- **A pure UI/text/design fix** (wording, a clipped dropdown's width, a CSS-only
  layout tweak, anything a user would only ever notice by looking at the screen,
  with no change to matching/security/data logic) - **no separate ask needed** to
  add its own patch entry to this whitelist going forward. Still: a real-page
  screenshot proving the fix before commit (unchanged), and a row added to
  PROGRESS_REPORT.md's "Demo JS changes" table + the group's own status report -
  these stay mandatory, just without an extra approval round purely for touching
  the whitelist array itself.
- **A logic/security/face-matching/punch-flow change** (anything that changes what
  gets sent to the server, how identity/liveness/anti-spoof is judged, or any
  existing flow's behavior, not just its screen) - **explicit sign-off required
  first**, exactly as before - show the diff, wait for an explicit OK, then add the
  patch entry.

This narrows (does not replace) the original 2026-12 "get my OK before adding
anything new to the approved-patch list" instruction, which still applies in full
to the second tier above.

## Attendance Report — accepted exception to the V.xxx-view pattern (2026-12,
direct instruction)

Almost every Attendance & Payroll/AttendX screen (console + employee app) follows
one architecture: `apBridgeService.js`/`apConsoleBridgeService.js` template real
server data into `demo-engine.js`'s own top-level globals (EMPS/PUNCHES/LEAVES/
RV/SITES/ODA/ODR/FACES/DEPTS/LADJ/PRIOR/HRUSERS/POLICY) once, server-side, before
the script is ever served - every view (`V.xxx`) then just reads those
already-real, already-in-memory globals client-side, with no further `fetch()`
needed per view.

**The Attendance Report (server-side `reportsService.attendanceReportData` +
`/reports/attendance-summary/*` routes, with its own client-side `fetch()` from
inside `V.reports`) is a deliberate, approved exception to that pattern** - not
an oversight, not a second architecture that should eventually be unified away.
Why:

1. **Report and payroll must share one engine, so the numbers always match.**
   `reportsService.attendanceReportData` calls the SAME `attendanceEngine.evalDay`/
   `summ` the real payroll run uses - a client-side port of `evalDay` (reading the
   bridged PUNCHES/RV globals and recomputing attendance status in the browser)
   would be a SECOND implementation of that engine, and the two would eventually
   drift (a late rule-version fix, a half-day threshold tweak) - a report
   showing different numbers than the payslip it's supposed to explain is worse
   than one extra network round trip.
2. **Scale.** The bridged PUNCHES global is already one employee's (or, in the
   console, the WHOLE scoped roster's) raw punch rows - a Daily Detail/Monthly
   Muster report for up to 500 employees x a full pay cycle is exactly the kind
   of bulk, filtered, paginated computation that belongs server-side, not
   something to also hold fully expanded in every page's own in-memory globals
   (see the "Scale note" in `docs/attendance-payroll/ROADMAP.md` for the related,
   still-open question about PUNCHES itself being pared down for this same
   reason).
3. **One filtered fetch, not a growing client-side engine.** The report's own
   filter/date-range/employee-scope/Daily-vs-Monthly toggle maps naturally to
   query params on one route and one server-side computation pass - replicating
   that filtering logic against an already-fully-loaded client array would just
   be the same computation done twice, with no benefit.

This is the ONLY view in Attendance & Payroll that works this way - every other
report/screen stays on the templated-globals pattern above. A future screen
needing the same kind of thing (a bulk, filtered, payroll-engine-backed report)
should follow THIS pattern, not the templated-globals one.

## Sub-agent/fork scope — HARD RULE (2026-11, direct instruction)

Found live: a research-only fork, spawned purely to read code and report back, went
ahead on its own and edited files, ran the gate, and committed - outside its actual
brief. It happened to get independently re-verified before being reported, so nothing
broke, but the scope violation itself is the problem, not just this one outcome.

**Research-only forks/sub-agents must never edit files, run the gate, or commit.**
Any fork or sub-agent that IS meant to write code must be told so explicitly and
unambiguously in its own prompt - scope must never be left to be inferred. When
delegating further (a fork spawning its own research sub-forks, etc.), carry this same
explicit read-only-vs-write instruction down to each one, every time.

**No sub-agents/background agents of any kind, anywhere in this project (2026-11, direct
instruction, widened from an earlier Workflow-Automation-only scope after a background
agent kept editing files and was about to commit unreviewed work with no owner
sign-off)**: whichever agent is working on this project does ALL of its own research
and building itself, directly - never spawning a fork, sub-agent, or background agent to
do any part of it, research-only or otherwise. This supersedes the general rule above
(which allowed a properly-scoped, explicitly-briefed write-capable fork) for this
project specifically: here, the answer to "should I spawn a helper for this" is always
no, full stop.

## Parallel rules — SQL driver/migration + UI agent (2026-12, direct
instruction, bounded override of the "No sub-agents" rule above)

The blanket "No sub-agents/background agents" rule above still applies to EVERY
other task in this project. This is a narrow, explicit exception for exactly
TWO named parallel agents (SQL driver/migration, and - widened 2026-12-12,
direct instruction, "ei 2 agent" - a second, UI-only agent for the employee-app
go-live push), each in its own isolated git worktree/branch - NOT a general
re-authorization. A future request for a DIFFERENT parallel agent, or a third
one beyond these two, needs its own fresh, explicit sign-off; this entry does
not imply standing permission.

A local-only git tag, `safe-before-parallel-2026-12-12` (not pushed), marks the
last clean commit before this 3-way split started - see ROADMAP.md's "Safety
tag + parallel work" section for the rollback point and the full task split.

1. Main session (Claude) keeps all shared/server files: `apConsoleBridgeWrite.js`,
   `demo-engine.js`'s own shared scaffolding, `attendancePayrollRoutes.js`/
   `attendxRoutes.js`, `apStore.js`, `punchService.js`, `faceTemplateService.js`,
   plus Attendance & Payroll's face-recognition "B" work (the async SFace queue)
   and the FACE_SECURITY.md SERVER-side items (#4 nonce, #5 GPS min-accuracy,
   #2 step-up server side).
2. **Agent 1 (SQL)**, in its own isolated git worktree/branch: SQL driver +
   migration only, touching only its own new files (sql driver, migrations,
   tests). A needed shared-file change is listed back to the main session - the
   agent never edits a shared file directly.
3. **Agent 2 (UI)**, in its own isolated git worktree/branch: D24 (AttendX
   spinners), Bulk photo registration UI (Item A - writes the server API
   interface/contract and hands it to main session if one is needed, never
   adds server code itself), FACE_SECURITY.md CLIENT-side items only (#9
   multi-face-in-frame reject, #3 virtual-camera label + desktop-punch block),
   then C19 style-parity work. Touches ONLY its own feature's own hunk in
   `demo-engine.js` each time (never another feature's lines, never a shared
   server file), one commit per feature. **C21 (the real WI menu mount) - its
   diff is shown to Subhodeep BEFORE being applied**, not folded silently into
   a routine commit.
4. Each agent's own tests: SQL - a separate port, MySQL `test_ap_*` tables only
   (never production `ap_*`); UI - the normal `check-*.js`/headless-UI
   convention against a fake store, same as every other test in this project.
   Neither agent ever touches the real `store.json` or port 3000.
5. CPU-heavy work: at most ONE across ALL THREE sessions (main + both agents)
   at a time - an agent runs only its own related suite day-to-day; the agent
   asks the main session before starting anything genuinely heavy (a full
   gate, a benchmark, a face-model run). The existing laptop-overload/heavy-job
   rule applies to both agents too.
6. Merge: main session only - merge an agent's branch in → full gate → commit
   on a clean pass, revert the merge on failure. Neither agent ever merges into
   `feature/attendance-payroll` itself.
   **Agent-commit handoff (2026-12-13, direct instruction)** - an agent's own
   permission-mode classifier may repeatedly deny its `git commit`, even for its
   own finished, staged work in its own worktree. When that happens the agent
   must NOT keep retrying or escalate its own permissions - it leaves the work
   staged (never uncommitted-and-unstaged, never abandoned) and reports the
   blocker. The main session then reviews that staged diff itself (security/
   data-flow rules the feature touches, e.g. photo-never-stored, dual-template
   convention, the agent's own quality gate having actually passed) and, if it
   checks out, commits it IN THE AGENT'S OWN WORKTREE on the agent's behalf -
   this is reviewed-and-approved work being committed, never a rubber stamp or
   permission laundering. Any real problem found in review is reported to
   Subhodeep, not silently fixed by the main session. The merge-in/full-gate/
   commit sequence above still applies unchanged after that.
7. Push / merge to main / deploy: Subhodeep's explicit OK only, same as always -
   this applies to both agents, with zero exception.
8. Each agent reports a short status twice a day (what's done, what's left, any
   blocker) - two checkpoints, not a running narration.

## Every SUBH section page opens instantly — STANDING RULE (2026-11, direct instruction)

Originally scoped to SUBH Settings alone (opening "Data access" there took noticeably
longer than every other section - root cause: `prefetchSubhSettingsAll()`
(`public/hrAssistant.js`), fired the instant the SUBH Settings hub view opens, warmed
`pageDataCache` for every section EXCEPT Data access, so that one section alone always
paid a full live round trip on first tap, even though its own `loadDataAccessPage()`
already had the correct cache-first shape - fixed by adding the missing prefetch block,
not by restructuring the page, since the earlier "Create Workflow" speed fix's shell-
first/IIFE pattern is for a page with no cache-first shape at all yet, which this wasn't).

Widened (2026-11, direct instruction) after the exact same bug shape turned up again,
independently, in 4 more places in the Today's Updates tree (Automated Workflows list -
missing from its section's own warm-up, same as Data access; Attendance Requests/
Templates/WhatsApp-conversations-list - never had a cache-first shape at all, same as
the pre-fix "Create Workflow"; Action needed - the cache was already kept warm by the
12s comms poll, but the page's own open path never read it before re-blocking on a
fresh fetch anyway). **This rule is not SUBH-Settings-specific - it applies to every SUBH
section page, current and future, anywhere in the panel** (SUBH Settings, Today's
Updates -> Reminders/Important Communications and everything reachable from each, and
any section added later): its shell (header, page title) visible synchronously on tap,
content rendered from a cache immediately if warm, a real fetch only ever happening in
the background to refresh it - never a blocking fetch before first paint. Any new
section/page added anywhere in the SUBH panel must: (1) have its own cache entry and a
cache-first `load<X>Page()`/`show<X>()` matching every existing one's shape, and (2) be
added to whatever ambient warm-up already exists one hub level up (`prefetchSubhSettingsAll()`
for Settings; `showReminders()`'s own list of fire-and-forget calls for Reminders'
sub-pages; `loadCommsPage()`'s own list for Important Communications' sub-pages) - or a
new one started, following that same convention, if this is the first page at that level.

A genuinely per-ITEM detail page (a single saved workflow's Progress board, one WhatsApp
conversation thread) is the one deliberate exception to the ~300ms gate below, not to the
rule itself: it must still have the correct cache-first shape (instant on a REPEAT open),
but a truly first-ever open of a specific item can't be ambiently prewarmed the way a
shared list view can, so there's nothing stable to gate at a fixed budget.

Enforced by `scripts/check-subh-pages-open-speed.js` (headless UI check, run via
`npm run check:perf` - deliberately NOT part of the blocking pre-push gate, see that
script's own GATE HARDENING comment and run-pre-push-checks.js's GATE SCOPE comment for
why a page-open timing number must never block a push; originally
`check-settings-pages-open-speed.js`, renamed when widened beyond Settings) - reports
(and, when run with its own real numbers in hand, flags) any gated SUBH section page
that takes longer than ~300ms (a wide margin above the real cached-path cost, which
measures in the tens of ms on an otherwise-idle machine) to show its shell and first
real content, against a simulated 500ms network delay. A new page/section must be added
to this script's own PAGES array (see its header comment for the one narrow,
explicitly-reasoned exception: a per-item detail page, same as the paragraph above) -
run it by hand (or in CI without a human waiting on it) after any change that touches
page-open behavior; a real regression here is still a real regression, just never a
reason to block someone's push over a single noisy number.

**Widened again (2026-11, direct instruction) to every menu page in the app, not only
the SUBH panel** - after the exact same bug shape (a page's own live, uncached,
no-timeout read blocking its whole response) turned up a third time, independently, in
Integrations -> Together We Can's Field mapping page: `GET .../field-mapping` awaited a
fast Redis read AND a slow live Google Sheets header read together, so the fast half was
held hostage by the slow one, and with no timeout at all a slow read could run long
enough for a reverse proxy to cut the connection mid-response - the browser then sees a
truncated/empty body, which surfaces as a raw `fetch`/`.json()` parse error, never a
clean failure. Fixed the same way as every earlier instance of this shape: an
in-process cache (serve instantly, even if stale; refresh in the background) + an
explicit timeout around the one live call, with a test-only override env var seam
matching this codebase's own standing convention. **The rule itself now applies
everywhere, not just the SUBH panel**: every menu page's shell + already-saved/cached
content must render instantly and never block on a live external read (sheet/API) to
show it; a live value that still needs fetching loads quietly in the background and
updates the page in place once it lands. Two more requirements that go with this,
stated explicitly here because they weren't yet written down anywhere before this
incident: **(a)** every API route must always return valid JSON, on success or failure
alike - a route that can throw past its own `try/catch`, or that can be cut off
mid-response by something upstream, is the structural root of a raw-parse-error bug
like this one; **(b)** the browser-side code calling it must never surface that raw
error text to the person using the app - a failed/stale fetch shows a short,
plain-language line (what happened, in words a non-engineer would understand) with a
Retry action, while whatever was already on screen (saved/cached data) stays fully
usable. A page whose only slow work is a write/send the owner explicitly triggered
(not a page-open read) follows the OTHER standing pattern already established for
exactly this ("Backup now", WhatsApp document sending): a start + status-polling
background job, so the real work can finish even if the one connection that kicked it
off gets cut, with the button's own busy-state tied to the poll, not the original
request. `scripts/check-subh-pages-open-speed.js` still only measures the SUBH panel's
own pages (its navigation method is specific to that panel's hub/button structure) -
extending it (or a sibling script using the same method) to non-SUBH menu pages like
Integrations is a real, explicitly tracked follow-up, not done as part of this fix;
until then, this written rule is the standard a reviewer checks a new non-SUBH page
against by hand.

## Owner data safety — PERMANENT HARD RULES (PART B, 2026-11, direct instruction)

Grew out of a real incident (Company Details going blank with no evidence of why) and
is now enforced structurally, in code, not just as a prompting convention - see the
"Structural safety over prompts" principle this repo already follows. Six rules:

1. **Owner data is sacred** - never deleted/overwritten by code on its own (a rebuild,
   migration, cleanup job, cache refresh, or a test run) - only an explicit owner
   action (via the app's own UI) changes it. `scripts/testBootstrap.js`'s
   `looksLikeLiveStore` guard (rule 3 below) and every migration/backup/restore
   function's own additive-only design (rules 2/5 below) are what make this true in
   code, not just in wording.
2. **Migrations are additive**: copy to a new key, verify the copy, keep the OLD key
   (a 30-day TTL, never an immediate delete), idempotent, logged. Enforced by the
   shared `src/aiAssistant/migrationHelper.js` (`runAdditiveMigration`) - every
   migration written from now on calls into this, never hand-rolls its own
   copy/delete logic. (The two pre-existing ad hoc migrations in
   `letterSettingsService.js`, `migrateCountersToPerTypeOnly`/
   `migrateCountersToPerCodeOnly`, predate this rule and already ran in production,
   deleting their old keys immediately - a known, accepted, already-settled exception;
   retrofitting them would be pointless since those keys are already gone on every
   real deployment.)
3. **Tests can never touch production** - `scripts/testBootstrap.js`'s
   `looksLikeLiveStore()` hard-refuses (`process.exit(1)`, never a silent fallback) to
   even start a test run if the configured store URL looks like production
   (`employees.alcoverealty.in` or `subh-store`); the only bypass is the deliberately
   loud `ALLOW_LIVE=1`. Every `check-*.js` suite goes through this via
   `setupTestEnvironment()` - confirmed directly, not assumed.
4. **Audit log**: every write/delete to an owner-settings store records time, the
   change (before/after), and a source, via the shared
   `src/aiAssistant/settingsAuditLog.js` (`logSettingsAudit`/`listSettingsAudit`) - one
   generic helper, not reinvented per store. Wired into all ~10 owner-settings stores:
   company details (its own, earlier `logCompanyDetailsAudit`/`companyDetailsService.js`,
   predates this shared helper and is left as-is), the letter logo, Ref No. format,
   letter codes, letter display names, the counter override, the Letter Register
   sheet link (all `letterSettingsService.js`), Drive template field mappings
   (`driveTemplateFieldsService.js`), and site aliases/department aliases/saved reply
   templates (`whatsappAssistant.js`) - save AND delete, for each. A pure usage-count
   bump (`incrementReplyTemplateUsage`) is deliberately excluded - not an owner edit,
   and would otherwise crowd out real changes in the capped per-group list. An
   owner-only "Settings history" VIEW (with Restore) exists today only for Company
   Details (see its own diag route) - the other 9 stores have the audit log itself,
   but not yet a dedicated history UI; building that out for the rest is a deliberately
   separate, later task.
5. **Daily automatic backup**: the full store (not just "owner settings" - every key,
   any type) is backed up nightly, 02:00-05:00 IST, with catch-up/retries/a 30-day
   retention and an owner-only "Restore from backup" - see `fullStoreBackupService.js`
   and the "Data & backups" page in SUBH Settings. This supersedes the narrower
   original framing of this rule ("owner settings only, one JSON file") - a full-store
   backup covers owner settings too, with no separate second backup system needed.
6. **Health check after deploy**: if a settings group that had data before is now
   empty, a red Action-needed card is shown instead of silently continuing - never a
   group that simply never had any data in the first place. Runs once at process
   start (a deploy IS a process restart - there's no real deploy-hook mechanism this
   app has access to, see "Deployment" below) and once a day afterwards on the
   existing scheduler tick. See `src/aiAssistant/settingsHealthCheck.js`
   (`runSettingsHealthCheck`/`checkSettingsHealthDaily`) - generic by construction
   (counts each group's own real Redis key shape directly, not via each store's own
   service module), so a future settings store just needs an entry added to its
   `GROUPS` map, not a new check written from scratch.

## Normalize before comparing people/HR-sheet values — STANDING RULE (2026-11, direct instruction)

Live bug that triggered this rule: "The curve HO staff list dao" found the Company
Location column spelled "THE CURVE" in some rows and "The Curve" in others, asked the
sender to disambiguate between two things that are the SAME real value, then repeated
the identical question when told "both are the same" (no pending-state existed to
parse the answer against at all).

**Every comparison of a name/value that came from a person or from the HR sheet must be
normalized first — never a raw `===`, `.includes()`, `Set`/`Map` key, or group-by key on
the untouched string.** This covers: employee names, Location, Company Location,
Company, Department, Designation, Doer, HOD, site/department/company-location aliases,
column names in the "which column do you mean" clarification, and a sender's own reply
text (e.g. "haan"/"Haan"/"HAAN", "same"/"both"). Normalize means: case-insensitive,
trimmed, repeated whitespace collapsed, and dots/hyphens/brackets folded (hyphens → a
space, since a compound word stays two words; dots/brackets dropped, since they're
trailing punctuation, not a word separator) — so `"THE CURVE"` = `"The Curve"`,
`"Dept."` = `"Dept"`, `"Sangam-B"` = `"Sangam B"`, `"HO "` = `"HO"`.

- **The shared helper is `employeeService.normalizeKey`** (exported from
  `src/employeeService.js`) - every new comparison site uses this one function, never a
  new hand-rolled fold. `employeeService.buildDisplayNames(employees, field)` (also
  exported) groups by this normalized key and picks the canonical display name (the
  MOST COMMON real spelling for that key) - this is what a sender-facing caption, a
  grouped-report section heading, or a grouped-count reply line should show, never the
  raw hint the sender happened to type and never an arbitrary one of several real
  spellings.
- **A real parsed employee row** (anything that went through `employeeService.parseRow`)
  already carries precomputed `*Key` fields (`locationKey`, `departmentKey`,
  `companyLocationKey`, `companyKey`, `designationKey`, `reportingDoerKey`,
  `reportingManagerKey`) for fast in-memory filtering/dedup - but
  `buildDisplayNames`/any NEW comparison code must still compute the key fresh via
  `normalizeKey(value)` rather than assuming a `*Key` field exists, since a test
  fixture (or any other employee-shaped object) may not have one.
- `normalizeForMatch` (`whatsappAssistant.js`) is a DIFFERENT, deliberately more
  aggressive helper (strips ALL punctuation, drops "dept"/"department" words) used for
  fuzzy hint-vs-alias word-overlap matching and alias dedup keys - it already solves
  that problem correctly and is NOT the same thing as `normalizeKey`; don't conflate
  the two or swap one for the other without re-verifying the specific matching
  behaviour it's relied on for.
- Deliberately OUT of scope for this rule: `normalizePhone`/`hrAuth.normalizeEmail`
  (already correctly specialized), internal enum/status strings (`'pending'`,
  `'completed'`, Redis key prefixes, programmatic column keys), and the phonetic/
  fuzzy employee-name matchers in `whatsappAssistant.js` (already tolerant of far more
  than case/spacing, by design, for free-text name search - not a dedupe/exact-match
  site).
- When adding a NEW filter, group-by, or alias-lookup over a people/HR-sheet value,
  check it against this rule before shipping - a raw string compare on a value a human
  typed into a sheet cell is close to guaranteed to have at least one case/spacing
  variant somewhere in real data.

## Before implementing any new logic/flow/step

Before implementing ANY new logic/flow/step, analyse its impact on existing live
behaviour (WhatsApp flows, texts, approvals, reminders, automations, UI). If there
is any risk that it conflicts with, changes or breaks something already working,
STOP and ask Subhodeep first — explain the risk and the options — and only start
coding after his answer. Never silently change an existing text, step or flow.

Before every commit, all deterministic suites AND the real-model scenario runner
(locked scenarios) must pass; if any locked scenario fails, do not commit.

**Hard rules added 2026-11, direct instruction, after a live regression (salary-slip
requests wrongly entering the attendance-approval flow) reached a local commit
undetected, because only the one scenario believed affected was re-run with
`SCENARIO_FILTER`, never the full suite:**

a. **Run the FULL locked-scenario suite before reporting any batch done** -
   `check-whatsapp-scenarios`, every group, never a `SCENARIO_FILTER`-narrowed run as
   the final check (narrowing is fine for fast iteration WHILE fixing something, never
   as the last word on whether it's done). If any scenario comes back `[BROKEN]`, the
   batch is NOT done: either fix it before reporting, or tell Subhodeep clearly and
   explicitly which scenario(s) are broken, their exact `(n/3)` result, and why they're
   believed unrelated to the current change - never silently commit past a broken
   scenario, and never leave a regression for him to discover after he pushes.
b. **List affected flows BEFORE coding, not after.** Before writing any change to
   message routing, state priority, or pending-question binding, list which existing
   flows it could plausibly affect (attendance approval, HR/employee data requests,
   salary/document requests, job applications, manager confirmations, workflows) and
   add a locked scenario for each one genuinely at risk - written before the fix, so it
   can actually catch a regression the fix itself introduces, not just confirm what the
   fix was meant to do.
c. **List routing-touching commits in every final report.** Any final report on a
   change in this area must list the exact `origin/main..HEAD` commits that touch
   message routing/classification/state-priority code, so Subhodeep knows precisely
   what to test live before pushing - not just a summary of what changed.

**After committing, the commit must actually be pushed and deployed before being
reported as fixed.** A local-only commit is not a fix — verify `git status` shows
the branch is not ahead of `origin/main` (or confirm the deploy happened) before
telling Subhodeep something is live. See "Deployment" below - pushing to
`origin/main` does NOT by itself deploy anything; a separate manual deploy step is
required, and Claude has no way to confirm that step happened on its own.

## Design principle: AI UNDERSTANDS, CODE SPEAKS

**RULE CLARIFICATION (2026-11), direct instruction - this keeps coming back, so
it is now unambiguous:** understanding any human-written text (WhatsApp
messages, replies, mail replies, owner chat, Ask SUBH inputs, schedules, rules)
is done by the MODEL with structured output. Code may only (a) fast-path
trivially exact forms (e.g. a bare "Haa"/"Yes"/"1"), and (b) validate, compute
and write the reply from templates. If the code fast path doesn't match with
certainty, the model MUST be called before treating the text as unclear.
Code-only understanding (regex/keyword lists as the final decision) is not
allowed. "Deterministic-first" means a fast path, never a replacement for the
model. Tests: lock real-model scenarios for the model path; deterministic
tests only for the fast path and the code that applies the model's result.

The model decides meaning (who is meant, yes/no, a new name given, answer vs
extra info vs new topic, which item(s) a multi-part answer resolves) as
structured output only - it never writes the reply. Code turns that decision
into the fixed template text. A deterministic fast path may short-circuit an
EXACT, unambiguous form (see examples throughout this file), but the moment a
real message doesn't match that exact shape, the fallback is a MODEL call,
never a "could not understand, re-ask" reply built purely from code's own
failure to match a regex/keyword list. See "Audit: text understood only by
code" below for the standing list of places this applies and their current
status.

### Audit: text understood only by code (2026-11)

Full audit requested and run 2026-11 across `whatsappAssistant.js` (where
essentially all of it lives), `automationService.js`, `reminderService.js`,
`workflowService.js`, `driveTemplateFieldsService.js`, `attendanceRequestService.js`.
Order approved by Subhodeep; fixed one area per commit, each with the full
deterministic suite + that area's real-model scenarios (3x) after.

1. **`handleHrConfirmationManagerReply` (single pending item)** - yes/no/defer
   for one manager reply. Was: `isYesAnswer`/`isNoAnswer`/`isDeferredAnswerReply`
   only, a miss went straight to a hardcoded unclear retry/escalation, no model
   anywhere. **FIXED** (Task 31, below) - `classifyManagerConfirmationReply` is
   now called whenever the deterministic check misses, before the unclear path.
2. **`handleMultiHrConfirmationManagerReply`/`parseMultiConfirmationReply`**
   (commit `1b11e28`) - which pending item(s) a reply resolves. Was: a miss (or
   a partial match leaving items unresolved) went to a hardcoded "which one(s)?"
   ask/escalation, no model. **FIXED** (Task 31) - same model call, given the
   FULL pending list, whenever anything remains unresolved after the
   deterministic pass (not just when nothing resolves at all) - this is what
   lets "Sagar thik ache, baki duto na" resolve correctly (a lucky name-match
   on Sagar plus a real model understanding of "baki duto" = the other two).
3. **`detectLang`** - picks the reply language for nearly every outgoing
   message. File's own comment: "deterministic, no AI call, no model
   fallback" - a word-count heuristic patched live by adding words each time
   it misclassified. **FIXED** (2026-11, direct instruction, scope approved
   in advance given this item's own largest-blast-radius risk) -
   `languageDetect.js`'s own `detectMessageLanguage` is completely unchanged
   (still the fast path, still used as-is for the per-sender sticky-language
   history scan and the separate in-app chat pipeline, which stays
   deliberately model-free per an earlier direct correction). A NEW,
   separate `whatsappAssistant.detectLangSmart(text, history)` wraps it for
   the ~13 call sites that decide ONE incoming WhatsApp message's own
   language before classification ever runs (greeting/festival-wish/CV/
   identity/sensitive-ID/HR-confirmation-reply/workflow-reply/closing/
   emoji/media-caption) - asks the model ONLY when the word list found zero
   signal for either language AND the text has enough real content to carry
   one (a bare ack/name/number/emoji never reaches it) AND the sender's own
   established conversation (read-only via the existing, untouched
   `detectEstablishedConversationLanguage`) isn't already confidently
   English - that last guard is the one that keeps the call genuinely rare:
   a plain English sentence scores zero signal exactly like a novel-
   vocabulary Banglish/Hindi one does, so without it the model would fire
   on most ordinary English traffic too. Cached by exact text (bounded LRU,
   ~2,000 entries / 7-day TTL), so the same text is never billed twice; a
   model failure/timeout is never cached and falls back to the exact prior
   (deterministic) behavior. Error-fallback paths (`actOnCatchupTurn` etc.)
   and reply-text relabeling were deliberately left untouched - see
   `detectLangSmart`'s own comment for the full list of what this does and
   does not touch.
4. **`handleIncomingMedia`'s caption-based CV check** (`looksLikeCvMessage`/
   `looksLikeCvByNameHint`, Task 29) - media messages never reach `classify()`
   at all; the caption-TEXT decision was 100% regex (only the document's own
   binary CONTENT ever reached a model, via `classifyDocumentContentAsCv`).
   **FIXED** (Task 32, below) - `classifyDocumentCaptionAsCv` gives the model
   one cheap, no-download-needed chance to judge the caption/filename TEXT's
   own meaning whenever the keyword regex misses, tried BEFORE the costlier
   content-based check. Order approved by Subhodeep: fixed before item 3.

Already-compliant patterns found in the same file, reused rather than
reinvented for the fixes above: `isBareAckOrHonorificOnly`, `isGreetingOnly`,
`isIdentityQuestion`, `isClosingMessage`, `detectFestivalWishReply` (all gate
*before* a real `classify()`/`classifyOfficialMessage()` call, so a miss
always reaches the model); `deterministicHrActionKind` (model runs first,
code only *overrides* it in narrow documented cases, `null` keeps the
model's own answer otherwise). `automationService.js`/`reminderService.js`/
`workflowService.js` were all found already compliant - they compute/
validate from already-model-extracted structured values, never raw text.

### SUBH reply routing table

The model only CLASSIFIES a message; code always picks the reply.

| Message type | Reply |
| --- | --- |
| Open HR flow (duty, WFH, leave, late, half-day, early leave, off-day duty...) | Flow templates only |
| Informative (telling something, no question/request) | Fixed noting template (`MODEL_REPLY_SAFE_FALLBACK`/`MEDIA_ACK_REPLY` - same wording, every language) |
| Job application / vacancy enquiry | Fixed templates |
| Closing ("thank you", "ok", 🙏) | No reply / one closing line |
| Question/request matching a saved template | That template |
| Question/request with no template | Model-written reply with the style guide + pre-send check |

A matching template always wins; inside an open flow only templates ever reply.
"Informative" is a STRUCTURAL test (no question, no request attached), never a
topical one - a plan, update, fact, or file mention counts just as much whether
or not it's HR-related; `classifyTool`'s own `intent: 'informing'` description
was broadened for this (2026-10-27) after a live bug where a personal,
non-HR-sounding statement ("I'll send you the umbrella tomorrow") was
misclassified as `'other'` and reached the free-form drafter, which invented a
detail ("letter") pulled from an older, unrelated message in the conversation
history - never reinterpret an odd-sounding informing message as a wrong-
number/misdirected one.

Section 2's pre-send check (`validateModelReply`) also rejects a model-written
reply containing a NUMBER or a real employee's FULL NAME that isn't grounded in
the current message or its already-resolved topic label - never the older
history. A general "no invented common noun" check (e.g. an invented "letter")
is not reliably code-checkable without false-flagging normal good replies;
that case is instead handled by CONTEXT_REPLY_SYSTEM_PROMPT's own grounding
rule (a standalone message is answered strictly on its own content, never an
older unrelated message's details) and, for "informing" messages specifically,
is structurally impossible after section 1 (the model never drafts that reply
at all).

## Integrations (2026-11, new feature) - "Together We Can" sync

A new top-level owner-only page, **Integrations** (☰ menu, registered in
`src/views/workforce.html`/`public/workforce.js` the EXACT same way as "SUBH
Settings" - a normal `wf-view` dashboard view, never nested inside the SUBH
Settings page itself). Holds one card today, "Together We Can", written so
more integration cards can be added later inside the same
`#integrationsCards` container without restructuring.

**Zero AI/Claude calls anywhere in this feature** - a purely deterministic
data push, `src/aiAssistant/togetherWeCanService.js`. Pushes exactly 4 fields
(`Emp_Code`, `STATUS`, `HOD_ID`, `Reporting_DOER_id`) to
`POST $TWC_API_URL` (no auth at all, by design - IT confirmed no token/header
needed) as a JSON array. Data source: the SAME live Employee_Master Google
Sheet employeeService.js already reads, via the SAME Sheets auth client
(`sheetsAuth.getSheetsReadOnlyClient`) and the SAME cache-invalidation signal
(`cacheBus`) - but its own small, header-NAME-located fetch/cache for just
these 4 fields (never a hardcoded column letter), deliberately kept separate
from employeeService.js's own hardcoded-column-index fields rather than
widening that shared, payload-optimized range for every other caller (see
the service file's own top-of-file comment for the full reasoning).

- `STATUS` is normalized (case/whitespace-insensitive) to exactly one of
  `ACTIVE`/`INACTIVE`/`NOTICE PERIOD`; anything else is NOT sent for that row
  and shown as an "unknown status value" warning. A row with no Emp Code is
  skipped and warned; a row missing its HOD ID or Reporting Doer ID is still
  sent (empty string) and warned; an HOD ID/Reporting Doer ID that doesn't
  match any row's own Emp Code elsewhere in the sheet is warned as a
  dangling reference (still sent).
- **Sync data now** always sends a FULL sync of every eligible employee
  (never a delta over the wire - "changed since last sync" on Preview is
  informational only). Normally one request; on failure, retries once; if
  that also fails, splits into batches of 200 and reports exactly which
  batch(es) failed (row-range + raw HTTP status/body).
- **Preview** computes counts/warnings/what-changed without sending
  anything. **Test with one employee** (its own picker, mirroring the
  ipWhatsapp employee-picker pattern already in `public/workforce.js`) is a
  REAL send of a single-element array to the real endpoint - never mocked in
  live usage, since it's how the owner verifies the endpoint.
- History (last 10 syncs, capped via the same `lpush`+`ltrim` Redis
  convention `settingsAuditLog.js`/`aiUsageLog.js` already use) and the
  "last successful sync" snapshot (for the changed-since-last-sync diff) are
  both durable in Redis (`subh-twc:*` keys) - a restart never causes a false
  "everything changed".
- **Optional daily auto-sync** (off by default, a time-of-day setting) is
  checked from the SAME existing periodic tick `whatsappPollScheduler.js`
  already runs every other daily job on, in its own independent try/catch
  (never touching any other job's block there) -
  `togetherWeCanService.checkDailyAutoSync`.
- Every route (`/hr-assistant/together-we-can/*` in `src/workforceRoutes.js`)
  is owner-gated with the exact same one-line pattern as every other
  owner-only route on this router (`memoryService.isOwner(req.hrUser.email)`
  -> 403).
- Deterministic suite: `scripts/check-together-we-can.js` (also wired into
  `scripts/run-pre-push-checks.js`'s `DETERMINISTIC_SUITES`) - zero real
  network calls, `sheetsAuth.getSheetsReadOnlyClient` and `global.fetch` are
  both fully mocked for the whole run (the real
  `togetherwecan.alcoverealty.in` host is asserted as never contacted).

**Required env var**: `TWC_API_URL` (the full endpoint URL - e.g.
`https://togetherwecan.alcoverealty.in/api/employee_master/update`) must be
set in the Alcove Deploy dashboard before any real send works; with it unset,
Preview/history/settings still work but Sync/Test-one fail with a clear
"TWC_API_URL is not configured" error, never a silent no-op.

## Deployment

**Not Vercel. Never run the `vercel` CLI or check Vercel deployments for this
project** - there's a stale, long-abandoned Vercel project linked in this repo's
`.vercel/` folder from an earlier setup; it is NOT where production runs and its
deployment history is meaningless here.

Production runs on Alcove's own company server via **"Alcove Deploy"** (Docker +
Caddy + Express) - a different, internal system with no public API and no CLI
access from this environment.

- **Live URL**: https://employees.alcoverealty.in/p/workforce-intelligence/workforce.html
- **Deploy flow**: Subhodeep runs `git push origin main`, then clicks "Deploy now"
  for the Workforce-Intelligence project in the Alcove Deploy dashboard. The deploy
  log there shows `HEAD is now at <commit>` once it completes. Env vars are set in
  that same dashboard, not in any file Claude can read.
- **A push to `origin/main` is NOT a deploy** - `git push` alone changes nothing in
  production until that "Deploy now" click happens afterward. Never assume a pushed
  commit is live.
- **Claude has no direct access to the server, its logs, or the Alcove Deploy
  dashboard.** When live logs or the live commit are needed, ask Subhodeep exactly
  what to look for (e.g. "check the deploy log for the most recent `HEAD is now at`
  line" or "search the server logs for `Claude API error` in the last hour") and he
  copies it back - never guess or assume this some other way (e.g. via Vercel).
- **Static JS/CSS cache-busting is fully automatic** (`src/assetVersions.js`,
  2026-10-28) - every HTML page's own `<script src>`/`<link href>` to a local
  `public/` file gets rewritten with that file's real content hash at server
  start, every time. Never hand-edit a `?v=N` in any HTML source file - it's
  always overwritten, and a stale hand-written number is a no-op, not a bug.

## Test tiers (reduce API cost)

Per direct instruction (2026-10-27, revised 2026-11) - match the test tier to the
size of the change, never run the full, expensive suite by default:

1. **Per-change (the default, every edit)**: `node scripts/check-whatsapp-engine.js`
   only - fully deterministic, ZERO real API calls (see "Cost gate" below, hard rule
   1), free to run as often as needed.
2. **A change that touches AI understanding, routing, classification, templates, or
   language** - correctness first, don't skip a needed check to save cost - run the
   scenarios that change actually affects, ONCE (3x for a NEWLY locked scenario) -
   `RUN_REAL_MODEL=1 SCENARIO_RUNS=1 SCENARIO_FILTER="<name or keyword>" node
   scripts/check-whatsapp-scenarios.js` (`ANTHROPIC_API_KEY_TEST` must be set - see
   hard rule 3). Never the full scenario set, never 3x, for an ordinary change.
3. **"Release check" - only when Subhodeep asks for it**, never automatic and never
   part of the mandatory gate (see IMPACT CHECK rule 6/7 above): the full scenario
   suite at its normal 3x reliability gate - `RUN_REAL_MODEL=1
   RUN_REAL_MODEL_BUDGET_USD=<amount> node scripts/check-whatsapp-scenarios.js` (no
   `SCENARIO_RUNS`/`SCENARIO_FILTER` overrides). This is the only tier that should
   ever cost the full 3x-per-scenario API spend, and only on request - what's not
   allowed: a full-suite run without Subhodeep's OK, a repeated run "just to see", or
   a bare run that bills by accident (see hard rule 1).

### Cost gate - HARD RULES (2026-11, direct instruction, after a bare
`node scripts/check-whatsapp-engine.js` invocation was discovered silently making
real, billed Claude API calls the whole time it was investigated as "flaky" - the
model's own real response variance, not test-state leakage, was the actual cause).
Centralized in `scripts/testBootstrap.js`, used by every `check-*.js` script:

1. **Every test script skips real-model calls UNLESS `RUN_REAL_MODEL=1` is set
   explicitly.** A bare `node scripts/<any>.js` must never bill by accident, whatever
   keys happen to be sitting in `.env`/`.env.local`. `testBootstrap.js` installs the
   one fetch-level gate every script's real Claude calls pass through
   (`installModelCallGate`/`shouldSkipRealModel`) - a script with its own per-test
   stub (e.g. `installManagerConfirmationModelStub`, `check-reminders.js`'s
   `reminder_command` stub) still answers its matching calls directly, never reaching
   this fallback, so an already-mocked test is never wrongly counted as skipped. A
   skipped call throws a distinct `SKIPPED_REAL_MODEL_CALL`, caught and printed as
   `[skip]`, never `[FAIL]` - `checkAsync` handles this generically (any test that
   happens to reach the model gets skipped cleanly), `checkAsyncRealModel` is for a
   test that needs to skip BEFORE even calling its function (reads state an
   earlier-skipped test would have created, or asserts on a graceful-fallback value
   that never throws).
2. **`RUN_REAL_MODEL=1` prints a pre-flight cost estimate and refuses to proceed past
   $1 unless `RUN_REAL_MODEL_BUDGET_USD=<amount>` raises the ceiling** -
   `preflightRealModelBudgetCheck(estimatedCalls, opts)`, called with the script's own
   best estimate (scenario count × runs-per-scenario for `check-whatsapp-scenarios.js`;
   a known, bounded `checkAsyncRealModel` count for `check-whatsapp-engine.js`; a
   documented heuristic constant - `ASSUMED_COST_PER_CALL_USD`, currently $0.02 -
   otherwise). Every script prints its real final cost too, always - `Real API
   calls: N · cost $X`, including `N=0` - via `printRealApiCostLine(opts)`; a script
   with its own precise, token-based accounting (`check-whatsapp-scenarios.js`) passes
   its own `{count, costUsd}` instead of the heuristic default.
   **The $1 is CUMULATIVE PER TASK, not per script invocation (2026-11, direct
   instruction, after a live-bug-fix task ran the full `check-workflow-nlu.js` suite
   three times plus several smaller diagnostics, $2.76 total actual spend, with no
   step past the first $1 ever flagged or approved - each run's own preflight only
   ever checked ITS OWN estimate against $1, never the running total for the task).**
   Before any real-model run (full suite, filtered/scenario-only, or an ad-hoc
   diagnostic script), add its estimated cost to every real-model spend already made
   earlier in the SAME task/conversation; if that running total would cross $1, STOP
   and ask Subhodeep before running it, even if the one script's own preflight would
   pass on its own. This applies doubly to re-running a FULL, unfiltered suite (e.g.
   re-verifying `check-workflow-nlu.js` end to end after a one-line fix) - never do
   this more than once without explicit sign-off; prefer a smaller, targeted
   diagnostic (a filtered scenario, or a throwaway `_tmp_diag_*.js` hitting only the
   affected path) to re-check a fix, and only widen to the full suite once, with
   permission, as the final pre-commit regression check.
3. **Tests never use the live SUBH key, ever, by design** - they read
   `ANTHROPIC_API_KEY_TEST` only, even when `RUN_REAL_MODEL=1`. No
   `ANTHROPIC_API_KEY_TEST` configured → real-model checks are skipped with a clear
   message, never a silent fallback to the live key's quota/billing. Set it in
   `.env.local` to actually run a real-model check. **Claude/an agent must NEVER set
   `ANTHROPIC_API_KEY_TEST` itself, and never copy the live key's value into it** -
   only Subhodeep decides that, and only he sets it (2026-11, direct instruction: he
   set it to the same value as the live key himself, since the provider only issued
   one key - explicit, one-time, his own action; this is not a standing license for
   Claude to do the same copy on his behalf next time a test key is "missing").
   **Subhodeep removed `ANTHROPIC_API_KEY_TEST` from `.env` (2026-11) after the
   cumulative-spend incident above, specifically so real-model runs stop by default**
   - treat its absence as the normal state, not a problem to route around; ask him
   when a real-model run is genuinely needed instead of prompting him to re-add it
   as a reflex.
4. **`check-whatsapp-scenarios.js` is real-model-only by design** - a bare run (or
   `RUN_REAL_MODEL=1` with no usable test key) prints one clear message and exits
   before attempting a single scenario, rather than "running" all of them and
   reporting every one as `BROKEN` (misleading - they were never attempted, not
   failing).
5. **Any other `check-*.js` script that reaches the model indirectly** (requires
   `whatsappAssistant.js`/`reminderService.js`/`automationService.js`/
   `workflowService.js`/`provider.js`, even just for a shared helper) is protected
   automatically by the same central gate once it calls `setupTestEnvironment()` - no
   per-script duplication needed. Audit a NEW `check-*.js` script the same way before
   assuming it's exempt: grep the services it requires for `api.anthropic.com`, don't
   just grep the script's own file for the literal string.

**Record & replay cache** (`src/aiAssistant/whatsappAssistant.js`'s `postClaudeMessages`,
test-only, a complete no-op in production): set `SCENARIO_REPLAY_CACHE=1` to cache
every real model response locally (`scripts/.claude-replay-cache/`, gitignored, keyed
by a hash of model+system+messages+tools) and replay it on a later run with the exact
same inputs instead of paying for another real call - e.g. re-running the same
scenario filter twice while iterating on an unrelated fix. Add `SCENARIO_REPLAY_FORCE=1`
to force a genuinely fresh model answer for that one run (still updates the cache).

## Locked scenarios (real-model scenario runner)

Maintained in `scripts/check-whatsapp-scenarios.js` (run with
`npm run check:whatsapp-scenarios`) - keep this list in sync with the file. Each
scenario replays a full conversation through the real decision path with the real
Claude model (not mocked), 3 times, checking exact replies and side effects (STEP 4
send captured, not actually sent). A scenario marked `knownFailing` in the file (an
explicitly deferred, already-reported issue) is tracked for visibility only and never
blocks the pass/fail gate - every other scenario must pass 3/3 before a commit.

- A: name-confirm yes ("Haa") → full STEP 3 + STEP 4, never the generic "noted, no
  third party" fallback.
- B: no name given → "Naa" → full name retry → resolves → "Ha" → STEP 3 + STEP 4.
- C: duty-change flow open, a genuinely separate-topic message arrives mid-flow
  (e.g. sending a product) → answered on its own, never linked to the open flow;
  the open flow continues normally afterward. Covers both STEP3+ (manager
  confirmation pending, scenario C) and STEP1/2 (still awaiting the sender,
  scenario C2) - fixed 2026-10-25 for STEP1/2 via HR_FLOW_UNRELATED_TOPIC_ACK,
  which keeps the flow alive instead of abandoning it. Scoped to INFORMING
  messages only - a genuine unrelated QUESTION still closes the flow and gets a
  real answer (scenario C3), never just a "noted" acknowledgment.
- D: self-initiated WFH/leave ("Ajke ami bari theke kaj korchi", "Kalke chuti
  nebo") starts the approval flow, never the generic noted-only reply.
- STEP 1 (a)/(b)/(c) for duty change, off-day duty, WFH, leave, half-day, late,
  early leave — both instruction and approval versions.
- Future approval with "yes + name" and "na, ekhono neini".
- Sudden sickness/emergency report.
- The Saurav/Tanmoy disambiguation case.
- Extra-info cases A/B/C, both timings (before vs after SUBH's reply).
- Yes/No variants including the unclear-answer owner card.
- Next-day STEP 5 result prefix.
- Owner as the instructor/approver (STEP 3/4/5 still run).
- Genuine duplicate (same manager, same matter repeated) → still blocked, new
  friendly "already waiting on them" reply, no second confirmation created.
- Different matter, same manager, both pending → NOT blocked, a second,
  independent confirmation is created.
- A blocked path (no contact number / senior designation / never-auto /
  confirmations disabled) → tailored HR_NOTE_BLOCKED_GENERIC reply, never the
  old silent generic note, and an owner notification is still posted.
- listOpenHrFlowsForOwner lists both open STEP1/2 flows and open STEP3+
  confirmations; closeOpenHrNoteFlow/closeOpenHrConfirmation each remove their
  target from that list.
- AyanHistoryLeak: the GENERAL reply drafter's own cross-topic history-leak (same
  failure mode as C/C2, outside any open flow) - a standalone "who is X" question
  arriving long after an unrelated, unresolved name-confirm exchange in history
  still gets the normal disambiguation list, never a reply dragging in the old
  name. Fixed 2026-10-26 by strengthening the main classifier's `wantsData` field
  to judge a self-contained question on its own, never as a continuation of an
  unrelated old exchange just because a similar name/topic appeared in history.
- Task 1 (2026-10-27): job applications and vacancy enquiries ALWAYS get fixed
  templates, never a free-form model-written reply. The exact failing live
  application ("I am applying for the Site Supervisor position...") and a
  same-day follow-up ("I have shared my CV...") both get the single
  JOB_APPLICATION_RECEIVED_REPLY template, the second suppressed as a
  once-per-day repeat. A vacancy enquiry alone ("Is there any vacancy for an
  accountant?"), in English and Banglish, gets VACANCY_ENQUIRY_REPLY naming the
  position, never the application template. An enquiry followed by a CV the
  same day still gets the application template once (application/enquiry are
  tracked independently per day). A CV-only PDF with no caption/text and no
  open document request defaults to a job application via
  handleIncomingMedia's own send path.
- Task 3 (2026-10-27): templates only inside flows, never free-form, while a
  flow is open - live bug: inside an open HR-note flow, after STEP 1 asked who
  gave an instruction, a bare "Yss sir" was extracted by the model as a
  person's NAME, which then reached the free-form AI drafter once the lookup
  found no such employee. "NOT A NAME" - a message that is ENTIRELY a bare
  yes/no/honorific word ("Yss sir"/"Yes"/"Haa"/"Ji"/"Ok sir"/"Sir"/"Madam")
  is now recognized deterministically (isBareAckOrHonorificOnly), without
  even calling the model, and gets the fixed "Dukkhito, bujhte parini. Kar
  kotha bolchhen? Puro naam-ta bolben?" re-ask, keeping the flow open - never
  a free-form reply treating it as a name. This uses a discriminator field
  (isBareAckOrHonorific) on extractPersonReference's result, not a blanket
  "nothing resolved -> re-ask": a genuine QUESTION/REQUEST arriving instead
  (e.g. "Ayon HR k?") must still close the flow quietly and reach the real
  pipeline for its own real answer, exactly as before this task - the first
  version of this fix broke that established behavior and was caught by the
  existing "replay the exact incident... Ayon HR k?" regression test, fixed
  by adding the discriminator. Language stickiness for short replies inside
  an open flow was already correct by construction (continueHrNoteFlow uses
  the flow's own saved language, never re-detecting it per message) - locked
  in with tests for a short English-looking reply inside a Banglish flow and
  the reverse.
- Task 4 (2026-10-27): phonetic+hint disambiguation resolves directly, and a
  pending disambiguation is always RE-RESOLVED against the whole directory,
  never repeated verbatim - live bug: "Svodip HR k?" (a casual, vowel-dropped
  transliteration with no "u" at all) wrongly phonetic-matched a wrong/
  ambiguous name instead of Subhodeep Kundu Chowdhury, then "Naa..Ami suvodip
  HR er kotha bolchi" got the IDENTICAL disambiguation list repeated verbatim,
  then naming Subhodeep by his full name got "1 na 2?" again. Root cause 1:
  normalizeBengaliNamePhonetics's regex required a literal "su"/"shu" at the
  start, so a dropped vowel ("Svodip") never canonicalized to the same form
  as "Suvodip"/"Subhadip"/"Subhodeep" - fixed by also accepting a bare "s"
  immediately followed by "b"/"bh" then "o"/"a" (still narrow enough to never
  false-match an unrelated real name; "Sayan" still never collides with
  "Ayan"). With this fix, "Svodip" + "HR" hint now resolves directly to ONE
  person via findPersonLookupMatches's existing hint-outranks-spelling
  ordering (unchanged). Root cause 2: once a disambiguation list IS shown
  (HR-note flow's awaiting_disambiguation_choice, or the general person-
  lookup's pendingDisambiguation - both had this bug, fixed identically),
  resolveDisambiguationReply only ever checked the STALE candidate list, so
  "Na" + a brand-new name not on that list just re-sent the identical list
  instead of looking the new name up. Now, whenever the stale list fails to
  match, the new text is re-extracted (extractPersonReference) and re-
  resolved against the WHOLE directory via the same path a fresh name-answer
  uses (resolveHrNoteThirdParty / handlePersonLookupRequest) - tried
  unconditionally, never gated on classifyDisambiguationReply's own
  isAnswerAttempt field, since that field means "picking one of the LISTED
  candidates" and is false by definition for a name that isn't one of them
  (a message with no name at all simply extracts nothing and falls through
  to the existing extra-info/retry logic unchanged). If this second
  resolution is ALSO ambiguous, it saves its own fresh candidate set, never
  reusing the stale one - so even a coincidental repeat is never the
  identical reply. Added the "AI UNDERSTANDS, CODE SPEAKS" design principle
  (see its own section above) alongside this task.
- Task 5 (2026-10-27): templated-style replies for topics without a template,
  and growing the templates. Order: a matching template (built-in or saved
  custom) always wins; inside an open flow only templates ever reply
  (unchanged, structural - a flow returns before the custom-template check is
  ever reached); only when nothing matches does the free-form drafter run.
  generateConversationReply's own system prompt already enforced most of the
  style guide (apni/aap, 1-3 short lines, sender's own language, no invented
  dates/promises, escalate-to-Subhodeep framing) from many earlier live-bug
  fixes - added an explicit no-PII rule and a couple of real fixed templates
  as tone/voice examples. A new generic safety-net check (validateModelReply)
  runs after every existing targeted retry (promise-phrase/robotic-phrase/
  script-leak, each already with its own tailored fallback): length, a
  sensitive-field/Aadhaar/PAN-shaped pattern, or a confidently-wrong language
  all fall back to the fixed "Ami apnar bishoy-ta note kore nilam ar
  Subhodeep-ke janiye dicchi." line. Growing templates: "Save as template" on
  any of SUBH's own outgoing replies in a WhatsApp conversation opens a sheet
  (topic name, a plain-language "when to use" description matched by MEANING
  via a dedicated structured-choice tool call - never a keyword match -,
  editable reply text); from then on a message matching that topic with high
  confidence (>= 0.8 - "never force a template on an uncertain match") always
  gets this fixed reply, sent EXACTLY as stored, never re-drafted. Task 1
  (2026-10-28) - every template stores all three language versions (English/
  Banglish/Hinglish), generated once when saved/edited (the owner reviews/
  edits all three before Save) and auto-migrated the same way the first time
  an older single-language template is opened for Edit; which version goes
  out is picked by THIS message's own detected language (the main
  classifier's per-message `language` field, with its existing short-message
  stickiness to the sender's last real message - never re-translated live).
  A "📄 Templates" icon next to the ⏳ Open Flows icon lists every saved
  template (topic, times used, On/Off, Edit, Delete) - built-in flow/job-
  application/vacancy-enquiry templates are fixed in code and never appear
  here. Matching is skipped entirely (no API call, zero behaviour change)
  while the owner has no enabled custom templates.
- Task 6 (2026-10-27): "Action needed" unified inbox - UI + wiring only,
  existing cards' own logic/texts/buttons untouched. An inbox icon next to
  the ⏳ Open Flows icon in Important WhatsApp's header (order: title · inbox
  · hourglass · View All ›) opens a full-screen page listing one card per
  pending item from EVERY sender (data/contact approvals, pending drafts,
  open follow-ups, received documents, unclear-manager-reply HR
  confirmations), oldest first, with filter chips (All/Data requests/
  Confirmations/Automations/Others) and an amber "Waiting Xh" tag past 2
  hours. Each card's action buttons are built by the exact same
  buildConvoActions a conversation's own action cards already use (just fed
  one item at a time instead of a whole conversation's worth) and call the
  identical endpoints acting in chat would - one source of truth, no second
  copy of any action's logic. Refreshes every 12s via the same poll that
  already drives the rest of the panel. Automation missed/first-run
  approvals and ad-hoc "ask before sending" workflow items (a separate
  system, automationService.js) are NOT wired into this inbox in this pass -
  the Automations chip exists and always shows its real count (0 for now),
  never silently hidden; wiring that system in is a natural follow-up, not
  done here given scope/time.
- ISSUE2 (2026-10-29, live bug - Pallabi Majumdar): `isHrNotification` used to
  require `intent === 'informing'`, so an attendance/time-off matter phrased as
  a REQUEST ("...nite chai" - I WANT to...) never entered the approval flow
  and got a model-written "I'll get back to you" promise instead. Fixed by
  broadening `isHrNotification`'s gate, for the attendance/time-off topic list
  ONLY (leave, late coming, early leaving, half-day, attendance regularisation,
  comp-off, duty/shift change, WFH), to fire regardless of phrasing
  (informing/request/question) - salary/bank-account-change and
  work-location-update stay strictly `intent === 'informing'`-gated, unchanged.
  The exact live Pallabi conversation (half-day + Saturday comp-off, a mixed
  attendance matter) now starts the approval flow with the generic "ei
  bishoye approval-ta" wording ("Ami apnar bishoy-ta note kore nilam. Apni ki
  ei bishoye approval-ta niyechhen? Ke approve korechhen, tar naam-ta bolle
  ami confirm kore nite parbo.") instead of a model-drafted reply, and her
  follow-up never falls to the generic "holding" model-drafted path either. A
  clear single-topic request (late coming) still gets its exact existing
  wording ("late coming-er approval-ta"), never the generic placeholder. A
  general leave policy question and a salary-slip request are explicitly
  proven unaffected - neither enters this flow.
- T2-6 fix (2026-10-29, test-only): the assertion was stale, not the product.
  Task 5 (2026-10-28) deliberately replaced a model-judged, content-specific
  extra-info reply with a fixed "noted this too" wrap, to kill real
  intermittent flakiness - T2-6 was never updated to match and still expected
  the old content-specific echo. The actual yes/no-in-a-burst detection
  (`continueHrNoteFlow`'s `awaiting_confirm_yes_no` step) was never broken -
  confirmed against the pre-fix baseline, which failed identically. T2-6 is
  RELIABLE again with the assertion corrected.
- HRQUERY (2026-10-29), "AI understands, code computes" - general HR-data
  query engine, replacing the old blind `claudeProvider.getResponse`
  delegation (`prepareAndQueueDataApproval`, now unused/removed from the
  WhatsApp path) for any `wantsData` request that isn't a single-person-field
  lookup. The model (`extractHrDataQuery`) only extracts a structured query
  (returnType list/count/hod, designation, department, location, company,
  reportingManagerName, status) - every name/count/sentence in the answer is
  computed in code from the real directory (`buildHrDataQueryAnswer` and its
  helpers in whatsappAssistant.js), exhaustively unit-tested with exact-text
  assertions against a small fake roster in check-whatsapp-engine.js. A
  department-name substring matching 2+ real departments asks the sender
  directly (`DEPARTMENT_DISAMBIGUATION_QUESTION`, a new short-lived pending
  state - `wa-hr-query-pending:<phone>`) before running anything, same tier
  as every other pending-state check. A site/location term resolves through
  the EXISTING confirmed site-alias system first, falling back to a plain
  word-match against the real location value. Every answer (list, count, HOD
  breakdown, or "no one found") goes through the SAME owner-approval card as
  every other data request - nothing sent without Subhodeep's own "pathao".
  One named person's OWN reporting manager/HOD ("Subhodeep HR kake report
  kore?") is a SEPARATE, existing flow (`personLookupName`/`other_field`,
  a new `reportingManager` field alias) - it ALWAYS confirms the person first
  (a new `alwaysConfirm` flag overriding the normal "a hint given -> skip the
  question" optimization every other field still uses), since a manager/HOD
  fact reads as more consequential than a private field like an email/DOB.
  Locked scenarios (all against the REAL directory): "Duets er engineers
  list dao" (site term matches "Duets-Site" by its own name, no alias
  needed, lists the 4 real ACTIVE engineers there); "welder list dao" (no
  filter at all - the exact live bug, lists real welders company-wide);
  "HR dept er HOD ke?" (one real HOD, exact wording); "Admin dept er HOD
  ke?" (3 real ADMINISTRATION departments -> ambiguity question -> "HO" ->
  the real 10-HOD breakdown for that one); "Subhodeep HR kake report kore?"
  (always confirms first, then the real answer); a real site with zero
  matching role ("Triveni te welder ke ache?" -> "no one found", never a
  silent empty list); the existing plain "list of all engineers" request
  (no filter) still works unchanged.
- HRQUERY department aliases + HOD employee code (2026-10-30, live issue) -
  department names get the exact same owner-editable colloquial-alias +
  never-seen-value auto-detection treatment site names already had
  (`resolveDeptAliasValues`/`saveDeptAlias`/`scanForNewDepts`/etc. in
  whatsappAssistant.js, a structural mirror of the site-alias system; a new
  "Department names" page in SUBH Settings, full parity with Site names
  including auto-detection, per direct instruction). A confirmed department
  alias ("QC" -> "QUALITY", default-seeded) always wins over the plain
  substring matcher in `handleHrDataQueryRequest`'s department-resolution
  step - the live bug was "QC" matching no real department at all since no
  substring/prefix relationship exists between "QC" and "QUALITY". Separately,
  `hrDataQueryTool()`'s new `hodIncludeEmpCode` field lets a single message
  ask for BOTH the HOD's name AND employee code ("QC HOD emp code ar nam
  dao"); `findEmployeeIdByExactName` looks up that employee code from the
  real directory, and `HR_QUERY_HOD_SINGLE_WITH_CODE` produces the combined,
  professional one-line answer (falling back to the plain name-only sentence
  if no matching employee record exists). Locked scenario (against the REAL
  directory): "QC HOD emp code ar nam dao" - "QC" resolves via the default-
  seeded alias to the real QUALITY department (7 real ACTIVE employees, one
  real HOD, Subrata Kumar Panda, real Employee_No AR002154), producing the
  exact wording "Quality department-er HOD er nam Subrata Kumar Panda,
  Employee Code AR002154."
- Three-tier data-sharing rule (2026-10-31), replacing the old blanket
  "someone else's data -> always an approval card" rule (own-data exception
  unchanged): **OFFICIAL** - exactly 15 fields (Employee Code, Name,
  Designation, Department, Collar Type, Gender, Location, Company Location,
  Company, Reporting Manager/HOD, DOJ, Tenure, Total Years of Experience,
  Email ID personal/official) - plus Reporting Doer, added under this SAME
  tier (2026-11, HOD-vs-Doer rule below) - never a separate/new sharing
  rule of its own - answered DIRECTLY, no approval, when the
  SENDER is themselves a current ACTIVE employee (`isSenderActiveEmployee`,
  `findEmployeeByPhone`) and the answer names at most 20 people
  (`buildHrDataQueryAnswer`'s own `matchCount`); **OTHER NON-SENSITIVE**
  (contact number, emergency contact, ...) - unchanged, always an approval
  card; **SENSITIVE** (the 9 forbidden heads) - unchanged, always refused
  for a third party, sent directly for the sender's own data. A request
  mixing an official field with a non-official one (e.g. a HOD's name +
  contact number) loses official-tier eligibility entirely
  (`officialEligible` on `buildHrDataQueryAnswer`'s return) - the whole
  answer goes to approval, never a partial direct send. `employeeService.js`
  live bug fix alongside this: `company` was reading the "Company Location"
  column (confirmed against the real header row), a new `companyLocation`
  field now reads that column correctly and `company` reads the real
  "Company" column - `movementTracker.js`'s own Company Transfers report is
  unaffected (it reads whatever the sheet's own onEdit webhook posts,
  never `employeeService`'s `company` field). Locked scenarios (against the
  REAL directory, sender = Radha Biswas Bhattacharjee, real/ACTIVE, HR
  DEPT's own real HOD): designation + department about someone else ->
  direct reply; her own department's HOD name + employee code (resolves to
  herself) -> direct reply; an unknown number asking someone's OFFICIAL
  email (never the personal one) -> still an approval card; a >20-person
  department roster -> still an approval card even for a real active
  employee.
- G (2026-11), unclear-initiator self-granted-informing - a live flake, not
  just a test artifact: "ami nijei korchi, Tanmoy Sir-ke bole niyechhi" (the
  unclear-initiator flow's answer to "who told/approved this") occasionally
  resolved wrong because extractPersonReference's own model call judges WHO
  and the instruction-vs-approval KIND together in one call, and sometimes
  misread this self-granted-informing framing (lost the person, marked it
  ambiguous, or drafted a telling verb into the final message instead of a
  granting one). Fixed with `deterministicApprovalPersonFromInforming` in
  whatsappAssistant.js - "<name>-ke bole niyechhi/bole diyechi/janiye
  diyechi" resolves BOTH who and the kind directly from the text, in code,
  before the model is ever called; the model is still used for every other
  phrasing (kept "only for ambiguous wording"), and still drafts the final
  message's natural wording. Scoped to the neutral/unclear-initiator
  two-choice context only (continueHrNoteFlow's 'awaiting_name' step with
  hrFlow.actionKind === 'neutral') - never applied to "sudden"/"instruction"
  flows. The captured name must start with a capital letter so an ordinary
  pronoun/common noun ("take", "amar manager") is never mistaken for one.
- H (2026-11), SUBH Automate Workflow - a workflow follows up on non-replies
  and acts on replies using owner-defined rules, built on top of Automated
  Tasks (`src/aiAssistant/workflowService.js`, reusing automationService.js's
  own matcher/recipient/sheet helpers rather than reimplementing them; Redis
  keys `subh-workflow:<id>` / `subh-workflow-run:<id>:<runId>`). AI UNDERSTANDS,
  CODE SPEAKS throughout: the model only drafts the plan at authoring time and
  classifies/extracts at reply time (`classify_workflow_reply`/
  `extract_reply_detail`) - every outgoing word always comes from the owner's
  own `rule.replyText`/`sendBody` template, never from the model. Deterministic
  suite: `scripts/check-workflow.js` (67 tests - CRUD/plan drafting, sending +
  also-send + generated documents, follow-ups, mail + WhatsApp reply
  understanding with strict per-record isolation, the progress board's manual
  actions, "Never auto-reply"/the final send gate applying to every workflow
  send same as everywhere else). Real-model locked scenarios (`scripts/
  check-workflow-nlu.js`, run manually, 3/3): the three sample asks from
  `docs/samples/subh-workflow-sample.html` -
  (1) probation confirmation with an extension-of-probation detail - locked
  3/3 after a real fix: the `sendDocument` tool-field description didn't
  originally connect "mail someone the Extension of Probation Period" with
  actually attaching that generated letter (the model wrote a plain text
  notice instead) - the field description now says explicitly that naming one
  of the four letters means generate+attach it, not just describe it in
  `sendBody`;
  (2) pending documents ("PAN ba bank details nei") - correctly comes back
  `unclear` every run, by design: this app's real employee data has no bank
  fields at all and PAN is deliberately excluded from every automation/
  workflow column picker, so this demo-only preset can never resolve against
  real data and SUBH never invents a column to make it resolve anyway;
  (3) exit handover with a pending-assets detail - correctly comes back
  `unclear` every run on ONE named point only: "proti shomobar" (every
  Monday) needs a weekly repeat, and the schedule model (shared with
  Automated Tasks, in `automationService.js`) only supports
  none/monthly/yearly/daily - a known, pre-existing limitation, intentionally
  NOT changed by this feature (changing Automated Tasks' own schedule model is
  a separate, larger change outside this build's scope) - recipient/mediator/
  rules themselves resolve correctly regardless. Reply classification itself
  (the ongoing, unsupervised part of this feature) is locked 3/3 for all three
  scenarios' own rules: a plain approval, an answer-with-the-detail-already-
  in-it reply (classifies AND extracts in the same breath), an answer that
  defers the detail (classifies but extracts nothing, so SUBH asks instead of
  guessing), and an unrelated reply (never force-matched to any rule).
- I (2026-11), live bug: multi-field person lookup ("Tapas sir er contact
  no & employee code ki?") - the classifier schema, the disambiguation
  state, and the final approval card all only ever carried ONE field, so
  the second was silently dropped after the "which person?" question.
  Every requested field is now a `fieldSpec` ({tag, fieldAlias, rawLabel})
  carried together through name resolution, disambiguation (`pendingFields`/
  `fieldSpecsRaw`, alongside the untouched single-field
  `pendingField`/`fieldAliasKey` for the common case), and the final send
  (`resolveCombinedPersonFields`, `whatsappAssistant.js`) - a new
  `personLookupExtraFields` array on the classifier tool carries every
  field beyond the first. Same "strictest tier wins" philosophy this file
  already used for a single mixed-tier request: every field official AND
  the sender a real active employee -> ONE direct reply naming/valuing all
  of them; otherwise ONE combined approval card: never a partial send,
  never a silently dropped field, a value missing on record reads "not on
  file" rather than vanishing. A hard-blocked field anywhere in the set
  hard-blocks the WHOLE request, same as the existing mixing precedent.
  The overwhelmingly common single-field case is byte-identical to before
  (fieldSpecs.length === 1 takes the exact pre-existing code path) - zero
  regression risk for any existing personLookupField locked scenario.
  Locked scenarios (`scripts/check-whatsapp-engine.js`, real "Ayan"/"Ayan
  Das" directory records): the exact live bug shape (2+ candidates, "which
  person?" names BOTH fields, the resolved approval keeps both); a
  two-field request with NO disambiguation needed; all-official fields
  from a real active employee sender -> one direct combined reply; a mixed
  official/non-official combo (even from an active employee) -> one
  combined approval, never a partial direct send; a hard-blocked field
  mixed in -> the whole request refused.
- J (2026-11), live bug: wrong language for a message with no text of its
  own (a bare photo/sticker/voice note, no caption) - `mediaFallbackLang`
  defaulted to Banglish with no history, and the separate `thanksReplyFor`
  (document-request fulfilment) had its OWN narrower, hardcoded-Banglish-
  default regex duplicating (inconsistently with) the real detector, never
  even looking at the sender's own history. Fixed: `thanksReplyFor` now
  delegates entirely to `mediaFallbackLang` (THIS sender's own last real
  incoming message, by phone - `getConvoHistory` is already keyed per-
  contactId, confirmed never cross-sender), defaulting to English (not
  Banglish) with no usable history; every `scheduleAutoSend` call for a
  media acknowledgement now passes its own resolved `lang` explicitly
  rather than relying on `detectLang` re-detecting it from the finished
  template text. `sticker` is now a recognized, acknowledged message type
  everywhere a media type is checked (previously silently dropped,
  matching the live review item 1 fix the "ptt/voice/audio" types already
  got). Locked scenarios: sender A chats in Hindi, sender B (own last
  language English) sends a bare photo -> English, never A's Hindi; a
  sender with Banglish history sends a sticker -> Banglish; a brand-new
  sender with no history sends a bare photo -> English (never the old
  Banglish default).
- Task 11 (2026-11): schedule Repeat expanded from none/monthly/yearly/
  custom(months only) to Once/Daily/Weekly/Monthly/Yearly/Custom(days|
  weeks|months), shared by Automated Tasks and Workflows - both call only
  `automationService.computeNextRun`/`ensureNotTooSoon`, so this is a
  single choke point, never duplicated. Root-cause finding: "daily" was
  already accepted by the old schema but silently BROKEN - it mapped to
  `{repeat:'custom', every:1}` and the old `computeNextRun` only ever
  stepped in whole MONTHS, so a "daily" task would actually have fired
  once a month. Fixed by giving `computeNextRun` two real stepping
  engines: MONTH-STEPPING (monthly/yearly/custom+unit=months - unchanged
  day-of-month-clamped-to-the-real-last-day logic) and DAY-STEPPING
  (daily/weekly/custom+unit=days|weeks - walks forward one calendar day
  at a time, optionally filtered to a weekday SET for weekly/custom+weeks
  with chips, and/or a fixed day interval for custom+days - composes
  naturally since a weekday filter and an N-unit stride are independent
  checks on the same walk). "once" (the new name for the old "none") is a
  true one-off - computeNextRun returns null once its single occurrence
  has passed, and the task/workflow then flips to a new terminal
  `completed` status (set in `runAutomation`/`resolveMissedRun`'s skip
  path and their `workflowService.js` mirrors) rather than sitting as
  "Active" forever with no next run; editing a completed task/workflow
  with a schedule that has a real future run revives it back to `active`.
  Ask SUBH maps free text via 3 new/changed classifier-tool fields
  (`repeat` now has 6 values, `weekdayHints`, `customEvery`+`customUnit`)
  resolved in CODE exactly like every other schedule field here, never
  trusted to the model's own arithmetic - "weekly" with no weekday named
  is correctly `unclear`, never guessed; a day-based repeat's anchor date
  is simply TODAY (no day-of-month concept at all) and `computeNextRun`'s
  own forward search finds the real first occurrence from there,
  including today itself if still comfortably ahead. Fully backward
  compatible - a stored `repeat:"none"` is accepted everywhere forever,
  behaving exactly like the new "once". Shared UI (`workforce.html`'s
  `#autoRepSeg`/`#wfRepSeg` Schedule sections, `hrAssistant.js`'s new
  `describeScheduleRule`/`renderWeekdaySeg`/`getWeekdaySegValues`
  helpers used by BOTH Automated Tasks and Workflows) adds weekday chips
  (reusing the existing `.wf-auto-seg` segmented-control look as a
  MULTI-select toggle, never a new style) and a unit dropdown for Custom.
  Deterministic suites (`scripts/check-automation.js`, 148/148;
  `scripts/check-workflow.js`, 63/63 - Workflows verified to inherit the
  whole engine with zero schedule code of their own) - locked scenarios:
  once (fires then never again), daily (today if still ahead, else
  tomorrow), weekly on one weekday, weekly on two weekdays (picks
  whichever comes first, then correctly alternates), custom every 15
  days, custom every N weeks with/without a named weekday (the stride
  skips the immediate next occurrence), and the completed-status
  transition (run, and a skipped missed-run, both correctly complete a
  one-shot; a monthly task never does). Real-model check (`scripts/
  check-workflow-nlu.js`, 1x): the exit-handover sample scenario
  ("proti shomobar") - previously logged here as a known, out-of-scope
  weekly-schedule limitation - now resolves cleanly end to end
  (`repeat:"weekly", weekdays:["monday"]`), closing that gap.
- Task 12 (2026-11), correction to Task 11: "AI understands, code speaks"
  applies to schedules too - Task 11's repeat/weekdayHints/customEvery/
  customUnit fields were already model-extracted, but the SCHEMA itself
  was too narrow to represent several real phrasings ("mashe duibar 1 ar
  15 tarikh" - twice a month; "last working day of the month"; an
  explicit future start date for a recurring schedule; a genuinely
  unsupported pattern like "the 3rd Monday of every month"). The
  classifier tool gained 4 more fields, resolved in code exactly like
  every other field here - never a second, code-side NLU layer:
  `monthDays` (array of 1-31, for 2+ specific days a month),
  `lastDayOfMonth` (boolean - this app has no holiday calendar, so "last
  WORKING day" is honestly approximated as the plain calendar last day),
  `startDateRaw` (only "today"/"tomorrow"/an exact "YYYY-MM-DD" - the
  model transcribes, exactly like reminderService.js's own `dateRaw`,
  never computes a relative date itself), and `unsupportedScheduleNote`
  (set only when the ask genuinely can't be represented - the model's own
  suggestion for the closest supported option becomes the unclear
  message, never a guessed, close-but-wrong schedule). `computeNextRun`'s
  month-stepping branch now tries every day in `monthDays` (or the real
  last day of the month) within each stepped month, earliest-qualifying
  first, before advancing - a live bug caught and fixed while building
  this: the FIRST draft of the anchor-month picker used the EARLIEST
  listed day to decide whether to roll into next month at all, which
  wrongly skipped a still-ahead LATER day in the current month (the exact
  "1st and 15th, asked on the 4th" case - a naive pick would jump to next
  month's 1st instead of this month's 15th). Fixed by asking
  `computeNextRun` itself (one source of truth, never a second
  approximate implementation of the same search) to find the real
  anchor. `weekdayHints`'s own description now also calls out "shoptaher
  prothom din" (Sunday, the common South Asian convention) and "ek din
  por por"/"every alternate X" (every=2) so the model doesn't miss these
  idioms. UI (`describeScheduleRule`, `autoScheduleExtra`/
  `wfScheduleExtra` in `hrAssistant.js`) carries `monthDays`/
  `lastDayOfMonth` through to Save once Ask SUBH sets them (no manual
  picker exists for either - Ask SUBH is the only way to set them) and
  clears them the moment the owner manually touches Date/Repeat/Every/
  Unit/weekday chips, so a stale "twice a month" can never silently
  outlive a manual edit. Deterministic suite (`scripts/check-
  automation.js`, 159/159; `scripts/check-workflow.js`, 64/64 confirming
  Workflows inherit this with zero code of their own) - locked scenarios:
  monthDays picks the earliest still-ahead day in the CURRENT month (not
  the literal first-listed one) and correctly rolls every listed day to
  next month only once ALL of them have passed; lastDayOfMonth alone and
  composed with custom+months; an explicit start date anchors a day-based
  repeat on that date, not today; an unparseable start date and a
  genuinely unsupported pattern are each a specific, named unclear item.
  Real-model locked 3/3 (`scripts/check-automation-nlu.js`): "shoptaher
  prothom din", "every Mon", "ek din por por", "mashe duibar 1 ar 15
  tarikh", "every alternate Saturday", "last working day of the month",
  "proti Monday 10 tay", "roj sokal 9 tay", "proti 15 din", "every Mon
  and Thu at 4 pm", and the 3rd-Monday unsupported-pattern case.
- Task 13 (2026-11) LIVE BUG FIX (regression after the multi-field person-
  lookup fix): a reply to "which person?" was sometimes routed to the
  attendance-flow's own "Kar kotha bolchhen? Puro naam-ta bolben?" re-ask
  instead - live case: "Tapas sir er contact no & employee code ki?" asked
  which Tapas, then "4" (and "Tapas Das", and "4 number") each got the
  attendance confirmation's "didn't understand who" template, or sometimes
  no reply at all. Root cause: `decideAutoReplyCore` checked up to 4
  independent per-sender pending-question stores (`pendingHrDataQuery`,
  an open HR-note flow, a name-confirm, a multi-candidate disambiguation)
  in a FIXED order, with `pendingHrDataQuery` always winning outright and
  no cross-store recency comparison among the rest at all - a STALE HR-
  note flow from earlier in the conversation always intercepted a FRESHER
  disambiguation reply. Fixed by stamping `lastTouchedAt` on every save
  (`savePendingDisambiguation`/`savePendingNameConfirm`/
  `savePendingHrDataQuery`, matching the convention `savePendingHrNoteFlow`
  already used), hoisting all 4 fetches to one point, and gating each
  dispatch block on `=== mostRecentPendingAskedAt` - only the single
  most-recently-asked pending question gets to run its own (unchanged)
  resolution logic that turn; every block's own internal fallback
  behavior is untouched. Deterministic locked scenarios (`scripts/check-
  whatsapp-engine.js`): a stale HR-note flow confirmation + a fresher
  multi-field disambiguation, resolved by "4", by "Tapas Das", and by
  "4 number" - each wins over the stale flow and queues both requested
  fields; the symmetric case (a fresh HR-note flow confirmation right
  after an older, stale disambiguation) still resolves normally too -
  recency arbitration works both ways, never a new fixed "X always wins"
  order.
- Task 14 (2026-11) LIVE BUG FIX: Attendance Requests cards rendered
  nested inside each other (box inside box inside box, narrower each
  time, labels squashed). Root cause: `renderAttnList`'s per-card
  template opened the outer `.wf-auto-task-card` div but never closed it
  - the browser's own HTML error-recovery then nested every following
  card's opening div inside the still-open previous one instead of
  starting a new sibling. Fixed by closing the outer div at the end of
  the template - every card is now its own flat, same-width sibling.
  Regression guard added to `scripts/check-subh-panel-ui.js` (2026-11):
  navigates to the Attendance Requests page with 3 mocked requests and
  asserts every `.wf-attn-row` is a DIRECT child of the list container
  (never nested inside another row) - verified to actually catch the bug
  by reverting the fix and re-running (reproduces `directChildren:1,
  anyNested:true` instead of 3 flat siblings).
- Task 15 (2026-11) LIVE BUG FIX: "Dept HOD + field" with SEVERAL HODs in
  that department - live case: "Mdo dept. HOD emp code dao" (MDO has 6
  HODs) answered with the plain name+headcount HOD list, which never
  actually answers the employee code that was asked for. Fixed:
  `buildHrDataQueryAnswer`'s multi-HOD branch now checks whether a field
  (`hodIncludeEmpCode`/`hodIncludeContactNo`) was also requested - if so
  it returns a `needsHodChoice` signal instead of the plain list;
  `runHrDataQueryAndQueue` saves a new `hodOptions` pending state (same
  `savePendingHrDataQuery`/`continueHrDataQueryFlow` mechanism already
  used for department-name ambiguity, extended rather than duplicated)
  and asks which HOD, naming every requested field ("Mdo Dept.-e 6 jon HOD
  achen: 1) ... 2) ... Apni kar employee code chaichhen?"). The reply is
  resolved by `continueHodFieldChoice` via the SAME number/name/fuzzy
  matching `resolveDisambiguationReply` already provides for person
  disambiguation (only ever needed a `.name` field, so HOD-breakdown
  objects reuse it directly) and then answered with that one HOD's
  requested fields - one queued card, or a direct reply for an eligible
  official-tier sender from a real active employee, per the existing
  sharing-tier rules. A bare "HOD list"/"ke ke HOD" question (no field
  requested) is completely unaffected - still the plain HOD_MULTI list.
  Only ONE HOD matching (e.g. HR dept) is still answered directly, never
  a choice - the choice only ever applies with 2+ HODs. Deterministic
  locked scenarios (`scripts/check-whatsapp-engine.js`): the MDO-style
  multi-HOD + emp-code request asks the choice question, then resolves by
  number, by name, and re-asks on an unclear reply; a real ACTIVE-employee
  sender resolving an official-only field gets a direct reply, no card;
  "MDO dept-er HOD ke ke?" (no field) still gets the plain list; "HR dept
  HOD-er emp code" (exactly one HOD) is still answered directly.
- Task 16 (2026-11) LIVE BUG FIX: an incoming message got no reply at all
  and never showed in the conversation - live case: the test number
  (917278793115) sent "Mdo dept. HOD emp code dao" at 14:42 IST on
  2026-11-04, got no reply, then the identical text again at 14:46 was
  handled normally. Confirmed via the real WhatsApp gateway's own message
  history (read-only `listMessages` call, no local Redis/log access was
  available for this investigation) that the 14:42 message DID reach the
  gateway (id 788757) - this was never a gateway/IT delivery issue, the
  drop happened after arrival. Root-cause hypothesis (reasoned from code,
  not directly provable without production log access): the burst-buffer
  flush loop in `pollOnce` (`whatsappAssistant.js`) already had a retry/
  generic-fallback/owner-alert safety net around `actOnOfficialTurn`
  itself (added for this SAME phone number's own prior incident, Task 2,
  2026-10-28), but the calls AROUND it - `getBurstBuffer`/
  `clearBurstBuffer`/`hasOpenPendingQuestionState`/`combineBurstText` -
  were not covered; a throw from any of them (the buffer is already read,
  and already cleared, by the time `actOnOfficialTurn` is even reached)
  fell straight to the outer catch, which only ever did
  `results.errors.push(...)` - no reply, no retry, no owner alert, the
  message gone for good unless the sender happened to repeat it
  themselves (exactly what happened live). Fixed by wrapping the ENTIRE
  per-contact body - buffer fetch through the send - in one try, with the
  outer catch now giving this failure the SAME safe generic-reply +
  owner-alert treatment a failed `actOnOfficialTurn` already got. The
  related `handleIncomingMedia(...).catch(() => {})` silent-swallow (same
  shape, for media instead of text) now alerts the owner too. Also added,
  per direct instruction, a general safety net independent of this one
  root cause: `detectStuckIncomingMessages` (wired into the existing 30s
  maintenance tick in `whatsappPollScheduler.js`) flags any burst buffer
  still un-flushed more than 2 minutes past its own first message -
  posts an owner notification and a new `stuck_incoming` Action-needed
  card (`GET/POST .../stuck-incoming/:contactId/dismiss`, dismissing also
  clears the stuck buffer - there's no real reply left to send). Re-
  detection is a no-op while the SAME buffer (same `firstSeenAt`) is
  still stuck, so an open burst is never re-alerted every tick; the flag
  is cleared automatically the moment a real decision (a reply or the
  safe fallback) is finally made. Deterministic suite (`scripts/check-
  whatsapp-engine.js`): a buffer younger than 2 minutes is not flagged;
  one older than 2 minutes is flagged with the right text/sender and
  shows up via `listActionNeededItems`; re-running on the same stuck
  buffer never re-flags; dismiss clears both the flag and the buffer;
  dismissing an already-resolved item returns a clean error, never a
  crash. Real-model/live-gateway verification note: no `ANTHROPIC_API_KEY`
  or Redis credentials are configured in this local checkout, so the root-
  cause mechanism itself (a transient throw inside the flush loop) could
  not be directly reproduced or re-confirmed against production logs -
  the fix closes the identified code-level gap and the safety net is
  fully covered deterministically; real-world confirmation that the
  specific drop never recurs happens through normal production use after
  deploy.
- Task 17 (2026-11) LIVE BUG FIX: "🔀 Automate Workflow" opened a BLANK
  page - tapping it hid the Reminders content but no page ever appeared
  (only the comms header remained). Root cause: `setPanelView` (the
  SUBH panel's page router, `public/hrAssistant.js`) had no
  `'workflow'`/`'workflowList'`/`'workflowDetail'` branch at all -
  `openWorkflowCreate`/`openWorkflowList`/`openWorkflowDetail` each
  called it with these view names, every OTHER page's own hide toggle
  still ran, but nothing ever un-hid `hrWorkflowPage`/
  `hrWorkflowListPage`/`hrWorkflowDetailPage` (the Create Workflow page,
  the Automated Workflows list, and the workflow progress board) - all
  three Workflow pages were affected, not just "Automate Workflow" as
  first reported. The in-app back-navigation dispatcher
  (`renderNavEntry`) had the exact same gap for these 3 view types.
  Fixed by adding `isWorkflowList`/`isWorkflow`/`isWorkflowDetail` to
  `setPanelView` (hiding/showing `wfListPage`/`wfPage`/`wfDetailPage`,
  plus the matching comms-header title/subtitle, mirroring the existing
  Automated-Tasks pattern exactly) and the 3 matching `entry.type`
  branches to `renderNavEntry`. New headless UI check,
  `scripts/check-subh-panel-ui.js` (`npm run check:subh-panel-ui`, run
  manually - needs a real headless Chromium via Playwright, never part
  of the deterministic fake-store suites): a throwaway local static
  server serves the real `workforce.html` + `public/` assets (no real
  login, no real backend - every `/api/**` call is mocked via Playwright
  request interception), drives the panel exactly as a person would
  (FAB -> Hub -> Reminders -> each of the 4 buttons: Automate Task,
  Automated Tasks, Automate Workflow, Automated Workflows), and asserts
  each target page becomes visible with its key elements (a title/
  first-section field/Save button for the two Create pages, the list
  container/New button for the two list pages) with no new JS error
  thrown opening it. Verified to actually catch the live bug: reverting
  the `hrAssistant.js` fix and re-running this check reproduces exactly
  the reported failure (both Workflow buttons show a blank page), never
  a false pass.
- Task 18 (2026-11), correction to Task 16, direct instruction: the
  2-minute safety net changes from "card only" to AUTO-RECOVERY - SUBH
  re-processes a stuck message through the normal pipeline and sends the
  normal reply, instead of just alerting the owner. A burst buffer still
  un-flushed after 2 minutes is promoted into a dedicated
  `wa-stuck-recovery:*` store (`recoverStuckIncomingMessages`, replacing
  the old `detectStuckIncomingMessages`) - a deliberate ONE-WAY handoff
  that clears the buffer from the normal `wa-burst-buffer:*` store in the
  same step, so the fast poll/flush loop can never also pick up and
  re-process the SAME buffer (the double-reply risk this instruction
  explicitly calls out is prevented structurally, never by a content/
  dedup check). The actual re-processing (`actOnStuckRecoveryTurn`) is a
  close copy of the existing catch-up feature's own `actOnCatchupTurn`
  (same "duplicate rather than risk touching a working closure/copy"
  convention that function's own comment already explains) - same
  decide+send pipeline, same final send gate/Never-auto toggle/dedup/
  language rules, reusing the exact given `CATCHUP_APOLOGY_LINE` wording
  ("Derite reply korar jonno dukkhito.") but gated on its own 5-minute
  threshold rather than catch-up's 10-30 minute window. A short `{nx:
  true}` lock (same idiom as automationService.js/workflowService.js's
  own run locks, but FAILS CLOSED on error - a missed attempt just waits
  for the next 30s tick, never risks a double-send) guards against two
  overlapping ticks both attempting the same contact; the recovery state
  is re-fetched fresh inside that lock for idempotency. A failed attempt
  is retried exactly once, 2 minutes later; a card is raised only once
  both attempts have failed (with the error noted), the contact is
  never-auto, or the message is already 30+ minutes old (the existing
  catch-up staleness cutoff - recovery is never attempted for either of
  those last two cases at all). Every recovery outcome (message, delay,
  outcome) is logged via `logStuckRecovery`/`listStuckRecoveryLog` for
  visibility. Deterministic suite (`scripts/check-whatsapp-engine.js`,
  using a `deps.actOn` test-only injection seam to force the "both
  attempts failed" branch, since the real pipeline's own
  `decideAutoReply` already has its own internal fallback-reply safety
  net and practically never throws): a dropped message is recovered and
  answered exactly once, never re-answered on a later tick; a never-auto
  contact gets a card with no auto-send; a message already 30+ minutes
  old gets a card straight away with no recovery attempt; attempt 1
  failing is not retried before the 2-minute gap elapses, and a second
  failure raises the card with the error noted and never a 3rd attempt;
  a reply more than 5 minutes after the original message gets the exact
  apology prefix, one under 5 minutes does not.
- Task 19 (2026-11) - Create Workflow page fixes + letter templates
  batch, compared against the Create Automated Task page (reference):
  - Ask SUBH + example box: `#autoAskBtn { align-self: flex-start; }`
    had no matching `#wfAskBtn` rule, so Workflow's own button stretched
    full width inside `.wf-auto-card`'s flex-column default
    `align-items: stretch`. The long, multi-sentence workflow example
    also sat inside the shared chip style's 999px pill radius, which
    turns a wrapped multi-line box into an oval/stadium shape whose
    curved corners crowd the text - scoped a small (10px) rectangular
    radius to `#wfAskExamples` only, leaving the Automated Task page's
    own short one-liner chip untouched.
  - "When they reply" rule-card overflow: `.wf-rem-field-row` laid its
    two fields out with plain `display: flex` (no wrap), and each
    `.wf-rem-field` only had `flex: 1` with no `min-width` override - a
    flex item's default `min-width: auto` refuses to shrink below its
    own content's intrinsic width, forcing "Follow up after (days)" (and
    the whole page under it) wider than the screen. Fixed with
    `min-width: 0` + an explicit `width` on every field's own input,
    `flex-wrap` on the row with a 140px flex-basis per field (two fields
    sit side by side only when they fit, otherwise stack full width),
    an explicit `overflow-x: hidden` on the page's own scroll container
    (the body-level guard never covered this nested one), and
    `min-width: 0`/`box-sizing: border-box` on the rule card itself.
  - "Attachment as" PDF/Excel for the record table (first message):
    Workflow previously only ever offered "In the message body" - added
    the same chips as Create Automated Task, wired through the same
    `tablePlacement`/`attachmentFormat` plan fields that page already
    uses end to end (form read/write, edit/draft-load population, New
    reset, WhatsApp-blocks-PDF note, preview sheet, plan summary line).
    `sendOneWorkflowMessage` now builds a real PDF/Excel of the table
    (same `pdfReport.js`/`tableExcelReport.js` builders
    `automationService.js`'s own table-attachment feature already uses)
    and combines it with any generated-letter attachment into one list -
    a single attachment still uses the existing `attachment` call shape
    (byte-for-byte compatible with every existing single-doc caller/
    test), 2+ use `attachments`, so a table and a letter can go out on
    the same message without either ever silently dropping the other.
  - Follow-up message auto-fill: when an Ask SUBH sentence only says a
    follow-up should happen ("2 din-e reply na ele follow-up") without
    saying what it should SAY, the model's own `followUpBody` comes back
    empty - the generic fallback used `{Employee_Name}` and vague
    wording; now addressed to `{Manager_Name}` in the same
    "Dear ..., ... Thank you." style as a normal first mail, naming the
    actual first message's own mail subject instead of a vague "your
    reply".
  Deterministic suites (`scripts/check-workflow.js`): default PDF
  attachment, Excel attachment, the unchanged body-only case, a table +
  letter combined on the same message (2 real attachments), and the
  follow-up fallback wording. Headless UI check
  (`scripts/check-subh-panel-ui.js`), now run at phone width (384px):
  Ask SUBH is a real compact pill narrower than the page, the example
  chip has the small rectangular radius and never clips its own text,
  the new table-placement chips are present, and adding a rule and
  revealing "Follow up after (days)" causes no horizontal scrolling
  anywhere on the page with the field staying fully on-screen - verified
  to actually catch the rule-card overflow bug by reverting the CSS fix
  and re-running.
- Task 20 (2026-11), TASK 1(a) of the same letter-templates batch -
  Create Workflow's "Preview a document" generated only a placeholder
  text string client-side, never the real file that would actually be
  attached. New route `POST /hr-assistant/workflows/preview-document`
  calls `workflowService.previewWorkflowDocument(plan, now)`, which
  resolves the plan's first real matching row via
  `automationService.matchedRows` (falling back to a sample ACTIVE
  employee, via a newly-exported `automationService.empRow`, when
  nothing matches yet - e.g. an unshared sheet or a brand new plan) and
  generates the SAME PDF buffer the real send path would via the
  existing `buildWorkflowDocumentBuffer`/`workflowDocFileName`. The
  panel renders it as a real `<iframe>` onto a `data:application/pdf`
  URL (scrollable, rendered pages) plus a Download link with the real
  filename, in the same `wfPreviewSheet`/`wfPreviewBody` the message
  preview already uses. Deterministic suite (`scripts/check-workflow.js`)
  and a headless UI check (`scripts/check-subh-panel-ui.js`, mocking the
  new route) - verified to catch a regression by reverting and
  re-running (also caught a test-authoring bug: the check's selectors
  initially used the JS *variable* names `#wfPreviewSheet`/`#wfPreviewBody`
  instead of the real DOM ids `#hrWorkflowPreviewSheet`/
  `#hrWorkflowPreviewBody`, silently leaving the sheet open and breaking
  a later test).
- Task 21 (2026-11), TASK 1(e) of the same batch - "Company details"
  settings (☰ → SUBH Settings → Company details, same design/instant-
  cache pattern as Site/Department names): one card per distinct,
  non-blank `Company` value already present in the real HR data
  (`employeeService.getEmployeeData()` - the company's own full legal
  NAME is that HR column value itself, never stored again here) with
  only the extra letter-facing fields an HR row doesn't carry - code
  (used in the Ref No., e.g. "ARPL"), registered address, CIN/GSTIN,
  phone, email, website, all optional except the code - edit-only, no
  separate add/delete (cards come and go with the HR data: a company
  that stops appearing in the HR Master simply loses its card, even
  though its saved details stay in the store untouched in case it comes
  back). Plus one shared "Letter logo" upload at the top of the page,
  used on every letter regardless of company. New
  `src/aiAssistant/companyDetailsService.js` (its own file, kept
  separate from the still-pending Letter Settings/ref-no work so each
  TASK 1 commit's module surface stays minimal) - same Redis
  get/set-by-key convention as every other settings-style store in this
  app, `isAvailable()` so a route can fail cleanly with no store
  configured. 3 new owner-gated routes in `workforceRoutes.js`: `GET
  /hr-assistant/company-details`, `POST
  /hr-assistant/company-details/:company`, `POST
  /hr-assistant/letter-logo`. The logo upload is a base64 data URL in a
  plain JSON body (same no-multer/no-new-dependency convention already
  used for PDF bytes elsewhere in this app), which required raising
  Express's global `express.json()` body limit from the 100kb default to
  5mb in `server.js` (a global body parser already consumes the request
  before any route-specific override could apply, so a per-route limit
  was not an option - every other route's own body stays far under this,
  so it is a no-op for everything else). Frontend mirrors the Site/
  Department names pattern exactly (`setPanelView`'s `isCompanyDetails`
  branch, `pageDataCache.companyDetails`, `prefetchSubhSettingsAll`
  warming it, `window.__hrAssistantOpenCompanyDetails`'s back-navigation
  handling) but as a flat list with no alias-groups, since a company
  value is never split into multiple colloquial names the way a site/
  department can be. Deterministic suite
  (`scripts/check-company-details.js`, `npm run check:company-details`):
  distinct-company derivation (blanks excluded, alphabetically sorted),
  blank defaults for a never-saved company, save rejected for a company
  no longer in the HR data, save/get/list round-trip, fields trimmed
  with only `code` required, a company that drops out of the HR data
  loses its card while its stored details survive untouched, letter-logo
  save/get round-trip. Headless UI check (`scripts/check-subh-panel-ui.js`):
  opening the page renders both fake companies as cards, tapping Edit
  opens the sheet pre-filled with that company's saved code, no JS
  error - verified to actually catch a regression by reverting the
  frontend wiring and re-running (the suite crashed with
  `window.__hrAssistantOpenCompanyDetails is not a function`, confirming
  the check genuinely exercises this new entry point).
- Task 22 (2026-11), TASK 1(c) of the same batch - "Letter settings"
  (☰ → SUBH Settings → Letter settings): Ref No. format (default
  `{Company_Code}/HR/{Letter_Code}/{FY}/{Serial}`) with a live example
  preview and 4 tap-to-insert placeholder chips, a code per letter type
  (defaults CONF/EXT/EXP/REL - Drive-template codes join this same list
  once TASK 1(b)/(d) land), and one atomic counter per company + letter
  type + financial year with an owner "Edit" override to continue from
  the existing manual register. New `src/aiAssistant/letterSettingsService.js`:
  `computeFinancialYear(date)` (1 Apr - 31 Mar, e.g. a November 2026 date
  -> "2026-27"), `previewNextRefNo` (read-only peek, used by Preview/Send
  test AND the settings page's own counter list - NEVER touches the real
  counter) vs `assignRefNo` (the only function that actually consumes a
  number, via `redis.incr` - atomic, so two concurrent sends can never
  collide, and an unset key auto-starts a brand new FY's counter at
  0001 with no manual setup). A reference number is assigned ONLY when a
  letter is actually sent; preview/test must keep showing "Ref No. will
  be assigned on sending" once this is wired into the real send path
  (still pending - this task only lands the settings/counter engine
  itself). Every sent letter will be appended
  (`appendToLetterRegister`) to a "Letter Register" Google Sheet created
  once, idempotently, INSIDE the owner's existing "SUBH Letter Templates"
  Drive folder (`1ecugXqFBrNTvFDPxgQnZBq8ueItQduTW` - direct instruction:
  reuse this exact folder, never create a new one) via a new write-
  capable Drive client (`sheetsAuth.getDriveWriteClient`, full `drive`
  scope, same service account) and the existing `getSheetsWriteClient`;
  its link is cached in Redis and shown on the Letter settings page. Also
  added `sheetsAuth.getDocsClient` (Docs API, `documents` scope) ahead of
  the still-pending TASK 1(b)/(d) Drive-template placeholder-fill work,
  unused until then. Deterministic suite
  (`scripts/check-letter-settings.js`, `npm run check:letter-settings`,
  38/38): FY boundaries (31 Mar vs 1 Apr), ref-no rendering/padding,
  format validation (must include `{Serial}` or it's rejected - could
  otherwise issue the same number twice), per-type letter-code save
  isolation, counter isolation across company/type/FY (each gets its own
  independent sequence), a simulated concurrent double-assignment never
  colliding, the counter override continuing numbering from an owner-
  chosen number and then incrementing normally after, and the Letter
  Register's create-once/reuse/append behavior (Drive/Sheets write calls
  stubbed by monkey-patching `sheetsAuth`'s own client getters - no real
  Drive account touched). Headless UI check
  (`scripts/check-subh-panel-ui.js`, 57/57): opening the page shows the
  pre-filled format input, a live example preview, all 4 chips, all 4
  letter-code rows and the counter card; tapping Edit opens the sheet
  pre-filled with the real next number - verified to catch a regression
  by reverting and re-running (also fixed a pre-existing latent bug this
  same check surfaced: the Company Details edit sheet is a fixed-position
  overlay OUTSIDE the panel's own hidden-toggle, so closing the panel
  never closed it, leaving it open to intercept every later test's clicks
  at that same screen position - now explicitly closed at the end of its
  own test block).
- Task 23 (2026-11), TASK 1(c)/(e) of the same batch - the real company
  details + atomic Ref No. engine (Task 21/22) is now actually wired into
  the 4 built-in letters, replacing the throwaway, non-sequential
  placeholder (`employeeId + '-' + runAt.getTime().toString(36)...`)
  `buildWorkflowDocumentBuffer` used before. New
  `resolveLetterRefNo(template, row, runAt, isRealSend)`: looks up the
  row's own `Company` in `companyDetailsService`; a company with no code
  set throws (a placeholder SUBH can't map is never guessed, per the
  "AI understands, code speaks" principle) - every caller either surfaces
  that as a clear Preview error (`previewWorkflowDocument`'s own
  try/catch) or, for a REAL run, holds that one record's letter (its
  plain message still sends - a doc failure never blocks the message or
  any other record's send, same posture as the pre-existing per-record
  failure guard) and posts an owner notification naming the exact reason,
  never silently drops it. `isRealSend` is threaded all the way from
  `runWorkflow`'s own `!isTest` through `buildWorkflowMessages` into
  `buildWorkflowDocumentBuffer` - it is the ONLY thing that decides
  whether `letterSettingsService.assignRefNo` actually consumes a number
  or the fixed "Ref No. will be assigned on sending" text is used instead,
  so Preview and "Send test to me" can never burn a real serial.
  `buildWorkflowDocumentBuffer` now returns `{ buffer, refNo, fy, serial }`
  (previously a bare buffer) so a caller can log the exact number that was
  actually used, updated at all 3 call sites
  (`previewWorkflowDocument`, `buildRuleSendAttachment` - the "When they
  reply" rule-triggered sends, now always a real send since a rule only
  ever fires on a genuine incoming reply - and `buildWorkflowMessages`'s
  own `push`). Every real send now also calls the new
  `recordSentLetter`/`letterSettingsService.uploadSentLetterPdf`
  (uploads the exact sent PDF into the SUBH Letter Templates Drive
  folder) and `appendToLetterRegister` (best-effort - a Register/upload
  failure never undoes or blocks the letter that was already sent).
  Title (Mr./Ms.) is now derived from the real `Gender` HR column
  (`titleFromGender` - marital-status neutral, empty when gender isn't
  set, never guessed) for `buildConfirmationLetterPdf` - the only one of
  the 4 built-in letters whose body copy actually uses a title today;
  `automationService.empRow` gained a `'Gender'` key for this (additive,
  never added to the pickable `EMP_COLUMNS` list). `his/her`/`he/she`
  pronoun derivation from Gender is NOT wired up anywhere yet - none of
  the 4 built-in letters' body copy uses a pronoun at all (confirmed by
  reading every one), so this is reserved for TASK 1(b)/(d)'s Drive
  templates, whose placeholders are arbitrary and may well ask for one.
  Confirmation Date (DOJ + probation months) and the extension end date
  (confirmation date + {Reply_Detail}) were ALREADY correctly wired
  before this task (via `workforceAnalytics.probationCompletionDate` and
  the rule's own captured `Reply_Detail` respectively) - confirmed, not
  changed. `src/letterPdf.js`: all 4 hardcoded `'Ref. No: AR/HR/...'`-
  style prefixes removed in favor of the full, already-formatted `refNo`
  string; `buildConfirmationLetterPdf`'s title/name join no longer leaves
  a stray leading space when title is empty. Deterministic suite
  (`scripts/check-workflow.js`, 78/78): Preview shows the fixed
  placeholder text; Title derivation from a record with no Gender set
  comes back empty; a real run assigns real sequential numbers in the
  configured format and never reuses one (2 runs checked); "Send test to
  me" never assigns a real number and never touches the Letter Register;
  a company with no code set holds its letter, sends the plain message
  anyway, and notifies the owner with the exact reason - all existing
  letter-generation tests updated to seed a real company code via
  `companyDetailsService.saveCompanyDetails('Alcove', { code: 'ALC' })`
  in the fixture, with Drive/Sheets write calls stubbed via `sheetsAuth`'s
  own client getters (same convention as `check-letter-settings.js`) -
  verified to catch a regression by reverting and re-running (4 of the
  new checks failed exactly as expected). `scripts/check-automation.js`/
  `check-reminders.js`/`check-whatsapp-engine.js` re-run clean (the
  `empRow` Gender addition is additive and touches no existing field).
- Task 24 (2026-11), TASK 1(b) of the same batch - Drive template
  discovery: every Google Doc / .docx already in the owner's own
  "SUBH Letter Templates" Drive folder (confirmed, via a one-off
  read-only live check against the real folder id
  `1ecugXqFBrNTvFDPxgQnZBq8ueItQduTW`, that the service account
  genuinely has access - folder name "SUBH Letter Templates", currently
  empty) now appears automatically in the Create Workflow page's own
  Template dropdown, alongside the 4 built-in letters. New
  `src/aiAssistant/driveTemplatesService.js`: `listDriveTemplateFiles()`
  (read-only `sheetsAuth.getDriveClient`, a `files.list` query scoped to
  the exact folder id, matching ONLY `application/vnd.google-apps.document`
  or `.docx` mimeTypes and excluding trashed files - the "Letter
  Register" sheet this same folder holds is a spreadsheet, so it's never
  matched here, no special-casing needed) and
  `listAllLetterTemplates()` (the ONE merged list both the Template
  dropdown and the Letter settings page's own code/counter list read
  from, so the two can never disagree - each Drive template gets a
  `drive:<fileId>` key, distinct from the 4 fixed built-in keys, and a
  sensible auto-derived default letter code from its own file name
  (`defaultCodeForName` - initials for a multi-word name, e.g. "Bonus
  Letter" -> "BL") until the owner changes it in Letter settings - the
  SAME generic `letterSettingsService.saveLetterCode`/`getLetterCodes`
  already works unmodified for any key string, built-in or Drive, no
  change needed there). A Drive-listing failure (unreachable, no service
  account) never crashes the merged list - it just falls back to the 4
  built-ins, same "never block on an optional piece" posture used
  throughout this feature. `GET /hr-assistant/letter-settings` now
  builds its `letterTypes`/`letterTypeLabels`/`letterCodes`/counters from
  this same merged list instead of a hardcoded 4-item array; new
  `GET /hr-assistant/letter-templates` route feeds the Workflow page's
  dropdown directly (always listed fresh, never cached server-side, so a
  newly-uploaded Drive template shows up the next time the page opens
  with no separate "refresh" action). Frontend: `wfDocsTpl`'s 4 static
  `<option>`s are a fallback only - `loadWfDocsTemplateOptions()`
  rebuilds the whole dropdown from the live merged list every time
  Create Workflow opens, awaited BEFORE `wfPopulateForm`/`wfResetForm`
  set `.value` (a `<select>` silently ignores a value with no matching
  `<option>` yet, which would otherwise make a saved Drive-template
  workflow re-open showing the wrong template selected). Deterministic
  suite (`scripts/check-drive-templates.js`, `npm run check:drive-templates`,
  19/19, Drive calls stubbed via `sheetsAuth.getDriveClient` - no real
  Drive account touched): code derivation, key helpers, the folder-scoped
  query, the merged list's shape and ordering, a saved code overriding
  the auto-derived default, and a Drive error never crashing the merged
  list. Headless UI check (`scripts/check-subh-panel-ui.js`, 59/59): a
  mocked Drive template ("Bonus Letter") appears in the real dropdown
  alongside all 4 built-ins - verified to catch a regression by reverting
  and re-running. Still pending: placeholder detection, the Claude-based
  field-mapping proposal (HR column / derived rule / ref no. / fixed
  text, model proposes structure only, code fills - "AI understands,
  code speaks"), the owner mapping-review UI, and generation itself
  (copy -> convert .docx to a Google Doc if needed -> Docs API
  placeholder fill -> export PDF -> attach -> delete the temp copy) -
  this task only lands discovery/listing. (Unrelated, noticed while
  testing on this Windows dev machine: `check-drive-templates.js`
  occasionally hits a harmless `UV_HANDLE_CLOSING` libuv assertion during
  Node's own process-exit teardown, AFTER all checks have already printed
  and passed - a pre-existing Windows/libuv flake, not a test or
  correctness bug; re-running shows it's intermittent. The same flake
  recurred in Task 25 below - same conclusion, not revisited there.)
- Task 25 (2026-11), TASK 1(c) of the same batch - placeholder detection
  + the field-mapping engine for Drive templates (the backend half of
  "AI understands, code speaks" for TASK 1(b)/(d); no routes/UI yet - see
  Task 26+). New `src/aiAssistant/driveTemplateFieldsService.js`:
  - `extractPlaceholders(fileId, mimeType)`: a native Google Doc is read
    directly via the Docs API (`sheetsAuth.getDocsClient`, walking
    `body.content` AND `headers`/`footers` recursively through tables -
    a letterhead placeholder is never missed); a `.docx` is converted to
    a TEMP Google Doc copy first (`sheetsAuth.getDriveWriteClient`'s
    `files.copy`, the exact "copy the template" mechanism TASK 1(d)'s
    generation step will reuse), read the same way, then the temp copy
    is ALWAYS deleted (even if reading its text throws) - never left
    behind, never the owner's original touched. `{Placeholder}` matching
    is single-line/non-nested, deduped in first-seen order.
  - The fixed, validated option lists every proposal is checked against:
    `HR_COLUMNS` (the exact same safe whitelist
    `automationService.EMP_COLUMNS` already exposes - aadhar/pan are not
    IN this list, so they can never be proposed or picked here either),
    `DERIVED_RULES` (title/his_her/he_she/confirmation_date/
    extension_end_date - the SAME Gender-based title/pronoun rules and
    DOJ+probation-months/+{Reply_Detail} math the built-in letters
    already use, available here too), `COMPANY_FIELDS` (Company_Name/
    Code/Address/CIN/Phone/Email/Website), plus `ref_no` and `today`.
  - `sanitizeMapping(raw)`: the ONE gate every mapping passes through -
    model-proposed or owner-edited - before being trusted or saved; an
    `hr_column`/`derived`/`company_field` naming anything outside the
    fixed lists above (or a `fixed` mapping with blank text) always
    degrades to `source: 'unknown'`, never silently kept.
  - `resolveFieldValue(mapping, ctx)`: the ONLY function that turns a
    saved mapping into a real value - code only, never the model. A
    missing/empty source value (no Gender set, a company field never
    configured, an HR column blank on this record, `extension_end_date`
    needing BOTH a confirmation date and the reply-captured months)
    always comes back `{ ok: false, reason }`, never a guess or a blank -
    this is what TASK 1(d)'s generation step will use to hold a record's
    letter.
  - `getTemplateMapping`/`saveTemplateMapping`: per-template (by its
    `drive:<fileId>` key) saved mapping, Redis-backed, same
    get/set-by-key convention as every other settings store in this app;
    `saveTemplateMapping` re-sanitizes every entry on save, so a
    corrupted/hand-edited payload can never persist an invalid mapping.
  - `proposeFieldMapping(placeholders)`: calls the model
    (`callMappingTool`, exposed via `module.exports.callMappingTool` so
    it's mockable the same way `workflowService.callWorkflowTool` is)
    with the placeholder list + the 3 fixed option lists above, asking it
    to propose STRUCTURE only (never an actual value, except literal
    fixed text when obviously appropriate) - then sanitizes every
    returned proposal AND guarantees every placeholder gets SOME
    proposal back (`unknown` for anything the model never mentioned or
    proposed invalidly), so a placeholder can never be silently dropped
    from the mapping review.
  Deterministic suite (`scripts/check-drive-template-fields.js`,
  `npm run check:drive-template-fields`, 51/51, zero real Drive/Docs/
  Claude calls - `callMappingTool`/`sheetsAuth`'s client getters
  stubbed): placeholder matching (dedup, no cross-line, no nested
  braces), text extraction across paragraphs/tables/headers/footers, the
  native-Doc-vs-.docx-copy-then-delete path (including temp-copy cleanup
  on a read failure), every `sanitizeMapping` degrade-to-unknown case,
  every `resolveFieldValue` source including Gender-unset/missing-column/
  unset-company-field holds, the saved-mapping round-trip with
  sanitization on save, and `proposeFieldMapping` never trusting an
  invalid model proposal or dropping an unmentioned placeholder. The real
  Claude call itself (`callMappingTool`) is NOT exercised by this
  suite - it needs a separate, explicitly opt-in real-API script (the
  same `check-workflow-nlu.js`-style convention already used elsewhere in
  this codebase) once the owner actually has real templates uploaded to
  test against.
- Task 26/27 (2026-11), TASK 1(d) - the final piece: Drive template
  generation, wired into `buildWorkflowDocumentBuffer` (Preview/Send
  test/a real run) through the SAME real company+Ref No. engine the 4
  built-in letters already use, plus the owner's field-mapping review UI
  on the Create Workflow page. This completes the "Create Workflow page
  fixes + letter templates" request (TASK 1 of 5).
  - New `src/aiAssistant/driveTemplateGenerationService.js`:
    `generateDriveTemplateLetter(fileId, mimeType, mapping, placeholders,
    ctx)` - per direct instruction, "copy the template, replace
    placeholders per record, export PDF, attach, delete the temp copy."
    Every placeholder is resolved FIRST (`resolveFieldValue`, code only)
    - if even one fails, NOTHING is copied and the whole letter is held
    (every failing placeholder named with its reason), never a partial/
    blank send. The copy always targets `GOOGLE_DOC_MIME`, which is what
    performs the .docx -> Google Doc conversion automatically - one
    unified path, no separate .docx branch anywhere in generation. The
    temp copy is deleted in a `finally` - even when `batchUpdate`/export
    itself throws, never left behind in the owner's Drive.
  - `workflowService.js`'s `buildWorkflowDocumentBuffer` now branches on
    `driveTemplatesService.isDriveTemplateKey(template)` to a new
    `buildDriveTemplateDocumentBuffer`, sharing the exact same
    `resolveLetterRefNo`/`isRealSend` gating and `{ buffer, refNo, fy,
    serial }` return shape the 4 built-ins use - Preview/"Send test" show
    the fixed placeholder ref no. text and never touch the Letter
    Register; a real run assigns a real number, attaches the real PDF,
    and logs it via the same `recordSentLetter`. LIVE BUG FIXED during
    this: `driveTemplatesService.listAllLetterTemplates` MUST run (and
    its own code-persisting side effect complete) BEFORE
    `resolveLetterRefNo` for a Drive template - the two were originally
    called in the other order, so a brand-new Drive template's very
    first real Ref No. fell back to `assignRefNo`'s own generic
    `letterType.toUpperCase()` (the raw `"DRIVE:<fileId>"`) instead of
    its real auto-derived code; caught by the suite below, not by
    inspection. `extendedMonthsFromDetail` (the `{Reply_Detail}` months
    parsing the built-in extension letter already did inline) is now a
    shared helper, used identically by both the built-in extension
    letter and a Drive template's `extension_end_date` derived rule.
  - `driveTemplatesService.listAllLetterTemplates` also now PERSISTS a
    newly-discovered Drive template's auto-derived default letter code
    into `letterSettingsService`'s own raw code store on first
    discovery (best-effort) - otherwise that store (which `assignRefNo`/
    `previewNextRefNo` read directly, independent of this merged list)
    would never actually see the sensible default until the owner
    happened to open Letter settings first; the owner can still change
    it there any time, exactly as for a built-in letter.
  - Frontend (Create Workflow, Section 6 "Documents"): a new "Field
    mapping" block appears ONLY for a Drive template (hidden for a
    built-in, which has no placeholders) - `loadWfDocsMapping()` fetches
    the live placeholder list + proposed/saved mapping from the new `GET
    /hr-assistant/letter-templates/:key/fields` route whenever the
    Template dropdown changes (or on page open, for a saved Drive-
    template workflow), rendering one row per placeholder with a Source
    dropdown (HR column / Derived rule / Company field / Reference
    number / Today's date / Fixed text / Ask me) and a conditional
    secondary control; "Save mapping" posts the reviewed mapping to the
    matching `POST` route (`driveTemplateFieldsService.saveTemplateMapping`,
    which re-sanitizes on save, same as Task 25).
  Deterministic suites: `scripts/check-drive-template-generation.js`
  (`npm run check:drive-template-generation`, 14/14, zero real Drive/Docs
  calls): the full copy/fill/export/delete happy path (asserting the
  SOURCE is copied not edited, `matchCase: true` on every replace, the
  TEMP copy is what's exported and deleted), a missing/unresolvable value
  holding the WHOLE letter before anything is even copied, the temp copy
  still being deleted when `batchUpdate` itself throws, and a `.docx`
  source using the identical path. `scripts/check-workflow.js`'s new
  "Task 26" section (part of its now-81/81): Preview shows the
  placeholder ref no. text for a Drive template, a real run assigns a
  real sequential Ref No. in the configured format/attaches/logs it to
  the Letter Register/cleans up the temp copy, and an unmapped
  placeholder holds the record's letter + notifies the owner while the
  plain message still sends - verified to catch a regression by
  reverting and re-running (3 of the new checks failed exactly as
  expected). Headless UI check (`scripts/check-subh-panel-ui.js`'s new
  "Task 27", part of its now-65/65): selecting the fake Drive template
  reveals the mapping section with the real placeholder rows pre-filled
  from the mocked proposal (including the "Ask me" case for an
  unmapped one), and it hides again for a built-in template - verified
  to catch a regression by reverting and re-running.
- Task 28 (2026-11), direct instruction - closes the Task 26/27 gap noted
  above: Ask SUBH's plan-extraction tool can now pick a Drive template BY
  NAME from a plain-language ask (e.g. "Appointment Letter template
  diye"), not just the 4 built-ins.
  - `workflowPlanTool`'s `documentsTemplate`/`sendDocument` fields build
    their `enum` from a `templateOptions` list the CALLER supplies
    (`driveTemplatesService.listAllLetterTemplates()` - always the 4
    built-ins plus whatever's actually in the SUBH Letter Templates Drive
    folder right now), with the description spelling out every "key —
    label" pair so the model can match the ask's own wording to the
    correct key. `draftWorkflowPlanFromParsed`/`draftRule` validate
    against that SAME list (`templateKeys(templateOptions)`), never a
    hardcoded 4-item array - a key the model emits is only ever accepted
    if it's genuinely one of the real, current options. The route
    (`POST /hr-assistant/workflows/ask`) fetches this list ONCE and
    passes it to both `parseWorkflowAsk` and `draftWorkflowPlanFromParsed`
    so the two can never disagree on what's available; a brief Drive
    outage falls back to just the 4 built-ins rather than failing the ask.
  - Every caller that doesn't pass a `templateOptions` list (every
    pre-existing test, and `check-workflow-nlu.js`'s own older scenarios)
    keeps behaving exactly as before: `templateChoices`/`templateKeys`
    fall back to `driveTemplatesService.BUILTIN_TEMPLATES`, so this is a
    zero-regression, zero-new-network-calls change for anything that
    doesn't opt in - `check-workflow.js` stays fully deterministic.
  - When the ask names a template matching none of the real options, the
    model has no valid enum value to emit for it, so the existing "no
    template chosen" `unclear` path fires - confirmed live (real Claude
    API) to report it in a specific, named way rather than silently
    guessing a built-in.
  Deterministic suite: `scripts/check-workflow.js`'s new "Task 28"
  section (part of its now-86/86): `documentsTemplate`/`sendDocument`
  resolve to a Drive key that's actually in the passed `templateOptions`
  list, the identical key is rejected back to `unclear` when NO list is
  passed (proving it's never a hardcoded allowance), a made-up key that
  matches nothing in the list still falls to `unclear`, and a real run
  sends correctly when `docs.template` is a Drive key resolved this way.
  Real-API suite (`scripts/check-workflow-nlu.js`'s new "Scenario 4",
  opt-in, costs real quota): a plain-language ask naming "Appointment
  Letter" (a fake Drive template in the passed list) resolves
  `documentsTemplate` to its real key, not a built-in guess; a second ask
  naming a template that matches nothing comes back `unclear` by name.
  Confirmed against the live model (2 of 2 runs correct for both new
  checks); one of the suite's own PRE-EXISTING scenario-1 checks flaked
  on a separate run (passed cleanly on immediate re-run, same code) -
  this is the suite's already-documented real-model variance, not a
  regression from this change.

- Task 29 (2026-11), direct instruction - LIVE BUG FIX, BUG 1: work
  documents (e.g. two `.xlsx` files, "update list"/"Update inactive
  list.xlsx") from a current employee (Biswajit, Site HR) were getting the
  job-application template. Root cause: `handleIncomingMedia`'s "no open
  document request, bare document" fallback defaulted EVERY such document
  straight to a CV (`handleJobApplicationMediaDecision`), with no check at
  all for the file's own name/extension or whether the sender was a real
  employee - its own design comment even called this "the single locked
  scenario this exists for" (an unknown number's bare PDF), but the branch
  itself was never actually scoped to only that case.
  - `looksLikeSpreadsheetFile(nameHint)` - `.xlsx`/`.xls`/`.csv` are NEVER
    CVs, checked FIRST, before any keyword match - a file literally named
    "Job Vacancy Tracker.xlsx" still never triggers the template.
  - `extractDocumentNameHint(msg)` - defensively tries `filename`/
    `fileName`/`file_name`/`documentName`, falling back to `caption` (same
    "the gateway's exact shape is still unconfirmed" posture as the
    existing `extractMediaUrl`/`extractQuotedText`).
  - `DOCUMENT_CV_NAME_RE`/`looksLikeCvByNameHint(nameHint)` - a FILENAME is
    never a question the way free conversational text can be, so this is
    deliberately looser than `CV_KEYWORDS_RE` (left exactly as it was for
    conversational text, keeping the existing vacancy-enquiry-vs-application
    distinction intact) - a bare "job"/"apply"/"vacancy" in a document's
    own name is already an unambiguous CV signal. LIVE BUG FIXED during
    this: `\b` word boundaries don't work across an underscore (it's a
    `\w` character), so "Resume_Rahul.pdf" never matched at all until the
    check normalizes `_`/`.`/`-` to spaces first - caught by its own new
    test, not by inspection.
  - `handleIncomingMedia` now resolves the sender via `findEmployeeByPhone`
    FIRST; an ACTIVE employee or a spreadsheet short-circuits straight to
    the noting path before any keyword/content check ever runs - the
    job-application reply only fires when BOTH hold (a real CV signal AND
    the sender is not a current ACTIVE employee), exactly as specified.
  - `classifyDocumentContentAsCv(msg)` - best-effort model classification
    of the document's own CONTENT (a real PDF download + a one-word
    cv/other Claude call) for the one remaining genuinely ambiguous case: a
    generically-named document from a non-employee with no keyword signal
    either way. Any failure (no API key, no download link - still PENDING
    LIVE CONFIRMATION per `extractMediaUrl`'s own comment, non-PDF,
    oversized, a bad response) returns `null`, which keeps the ORIGINAL
    "assume CV" default unchanged - this can only ever correct a false
    positive, never invent one it can't actually check.
  - "Once per burst" noting (`sendNotingReplyForWorkDocument`,
    `wa-noting-burst:<phone>`, 120s TTL) - several work documents sent
    close together (the live bug: two `.xlsx` files back to back) now get
    ONE noting reply, not one per file; later ones within the window are
    still reported to the owner, never silently dropped.
  Deterministic suite (`scripts/check-whatsapp-engine.js`'s new "BUG 1"
  section, 11 checks, part of its now-919/919, zero real API calls needed
  for any of the 3 locked scenarios): the two live `.xlsx` files from a
  synthetic ACTIVE employee (`markPhoneAsActiveEmployeeForTests`, never
  the shared `TANMOY_MONDAL_PHONE` manager fixture, to avoid cross-talk
  with the unrelated HR-confirmation tests) get the noting template, the
  second one within the burst window is suppressed but still
  owner-notified; "Resume_Rahul.pdf" from an unknown number still gets the
  job-application template (filename-only signal); "Offer letter signed"
  from the same employee gets noting; a spreadsheet literally named "Job
  Vacancy Tracker.xlsx" from an unknown number is STILL never a CV (the
  spreadsheet exclusion beats the filename keyword match);
  `classifyDocumentContentAsCv` is exercised with a `global.fetch` stub
  routed BY URL (not call order - the fake Upstash Redis client ALSO calls
  the global fetch internally, so a naive "1st call = file, 2nd = Claude"
  stub silently corrupts Redis reads too, caught by its own test run, not
  inspection) - a generic PDF + the model saying "other" flips a
  non-employee's bare-document default to noting, and no mediaUrl at all
  keeps the original "assume CV" default, unaffected by this fix.
  Real-model check: `scripts/check-whatsapp-scenarios.js` filtered to
  "Task 1" (`SCENARIO_FILTER="Task 1"`, each scenario's own default 3
  runs, since this task touched the shared `CV_KEYWORDS_RE` by adding
  "biodata") - confirmed clean except one PRE-EXISTING, unrelated stale
  assertion found during this verification (that file's own "Task 1: a
  CV-only PDF..." scenario still asserts the OLD Banglish-default
  language; confirmed via `git stash` that this already fails on the
  untouched baseline, caused by an earlier, unrelated `mediaFallbackLang`
  default-language fix that was never back-ported into this scenario's
  own assertion - not touched here, flagged for Subhodeep separately).

- Task 30 (2026-11), direct instruction - LIVE BUG FIX, BUG 2: a manager
  ("Biye 73") with 2+ pending HR confirmations (Sagar/Tathagata/Swattik's
  attendance) got a SEPARATE STEP 4 message per item, then no matter how
  clearly they answered ("1 No 2 Yes 3 Yes", by name, "Sob haa"),
  `handleHrConfirmationManagerReply`'s very first line (`if
  (pendingConfirmations.length > 1)`) unconditionally re-sent the
  identical disambiguation list forever - it never even tried to parse
  the reply. Root cause fixed at both ends: how the ask goes out, and how
  the answer is understood.
  - `sendHrConfirmationMessageToManagerCombined(managerPhone, isReminder)` -
    a manager with 2+ currently open confirmations gets ONE combined
    numbered message (`HR_CONFIRMATION_TO_MANAGER_COMBINED`/`..._REMINDER`
    for the ask vs. the 3-hour re-ask); a manager with exactly one pending
    item behaves BYTE-FOR-BYTE as before this fix (delegates straight to
    the original `sendHrConfirmationMessageToManager`, or replicates the
    original single-item reminder text inline) - the two pre-existing
    single-manager nudge tests needed no changes. `finalizeHrNoteThirdParty`
    (new confirmation) and the now-manager-grouped `checkHrConfirmationNudges`
    (3-hour re-ask/end-of-day escalation) both call this - "re-asks also
    combined" for free, from the same source of truth.
  - Stable cross-message numbering: every combined send stamps a fresh
    shared `batchId` + a per-item `batchIndex` (createdAt order) on EVERY
    currently-open item. A later reply naming a number is resolved against
    the FULL batch (any status, via `listAllHrConfirmations().filter(c =>
    c.batchId === ...)`), never just "whatever's currently left" - so "2"
    still means the same person even in a slow, separately-sent burst
    where an earlier sibling has already been answered and dropped out of
    "pending" (its own locked-scenario test proves this: "1. Yes" / "2yes"
    / "3 yes" sent as 3 separate `decideAutoReply` calls, each one
    reducing the pending set before the next arrives).
  - `parseMultiConfirmationReply(text, numberingList, stillOpenList)` -
    understands bulk ("Sob haa"/"all yes"/"Yes to all" - one verdict for
    every open item), numbered ("1 No 2 Yes 3 Yes", "1. Yes", "2yes" - a
    sliding window from each number to the next, handling spaced/unspaced/
    multi-line forms identically), and by-name ("Sagar- yes", "Swattik
    na" - first-name word-boundary match + a short lookahead window)
    answers, any mix, in one message or across a burst. A number with no
    matching item is ignored and mentioned once
    (`HR_CONFIRMATION_UNKNOWN_NUMBERS_NOTE`); an already-RESOLVED
    sibling's number is silently skipped (never reported as "unknown" -
    it's not unknown, it's just done). Items still open after a partial
    answer are asked about by name (`HR_CONFIRMATION_MULTI_REMAINING`),
    never the full list again. The single-item path
    (`handleHrConfirmationManagerReply`'s `length === 1` branch) also
    strips a leading leftover number (e.g. "3 yes" once items 1-2 have
    already resolved and dropped out) before its own plain yes/no check,
    so numbering understood earlier in a batch still works once only the
    last item remains.
  - A single bare Yes/No with 2+ open items resolves NOTHING and asks ONCE
    "Sob kotar jonno?" (`HR_CONFIRMATION_WHICH_ANSWER_FOR`) - a following
    "Haa, sob" (bulk) then resolves everyone. LIVE BUG FIXED during this:
    the live transcript's own "Yessssss" didn't register as a bare yes at
    all - `collapseRepeatedLetters` (shared, unchanged) only folds a 3+
    run down to 2 identical letters (fine for "Haaa"->"Haa", since "haa"
    already has 2 a's; not fine for "Yessssss"->"Yess", since "yes" has
    only 1 "s"). Fixed with new, LOCALLY-SCOPED `YES_WORD_RE`/`NO_WORD_RE`/
    `BARE_YES_RE`/`BARE_NO_RE` that tolerate arbitrary trailing-letter
    repetition directly (`ye+s+` etc.) - the shared `isYesAnswer`/
    `isNoAnswer`/`collapseRepeatedLetters` used by every OTHER flow in this
    file are untouched.
  - Loop guard (rule d): `wa-hr-multi-unclear:<managerPhone>`, same
    1-retry-then-escalate shape as the existing single-item
    `MAX_HR_CONFIRMATION_UNCLEAR_ATTEMPTS`. A reply that resolves NOTHING
    increments this; a SECOND consecutive one escalates every currently
    open item to `ambiguous_owner_review` (reusing the EXISTING WhatsApp-
    section card UI verbatim - one card per item, Confirmed/Not
    confirmed/Ask again - no new UI needed) instead of asking a third
    time. This structurally guarantees "never send the same text twice in
    a row": the retry text goes out at most once per unclear streak; the
    next failure escalates rather than repeating it. Reset to zero the
    instant ANY item actually resolves.
  - `resolveOneHrConfirmationAnswer(confirmation, answer)` - extracted
    from the single-item path's own former inline yes/no handling so the
    single- and multi-item paths can never resolve a "yes"/"no" two
    different ways.
  Purely deterministic - this entire fix is regex/state-machine based, no
  model call anywhere in it, so there is no real-API scenario to run for
  it; covered end-to-end by `scripts/check-whatsapp-engine.js`'s new "BUG
  2" section (11 checks, part of its now-919/919): the live conversation's
  exact shape (3 senders, 1 manager, "Sagar"/"Tathagata"/"Swattik")
  resolved via "1 No 2 Yes 3 Yes" in one message, the SAME 3 answers sent
  as a slow separate-message burst (proving the stable-numbering fix), by
  name in one message, "Sob haa", "Yessssss" (the exact live text) → "Sob
  kotar jonno?" → "Haa, sob", an unknown-number ("4 yes") being
  ignored-and-mentioned-once, a partial answer leaving the rest asked
  about by name, the loop-guard escalating on the 2nd unclear reply
  (never repeating the first reply's text), the combined reminder send,
  and the "fold a new item into one combined message" behavior itself.
  One PRE-EXISTING test needed updating, not a regression: a bare "Haa"
  with 2 pending items used to assert the old generic "more than one...
  which one are you answering?" wording - now correctly asserts the new,
  more specific "which one(s) is that for?" wording per rule (b), while
  still confirming neither item resolves.

- Task 31 (2026-11), direct instruction - RULE CLARIFICATION follow-through,
  audit items 1+2: manager-confirmation-reply understanding now calls a real
  model whenever its own deterministic fast path leaves anything unresolved,
  for both the single-pending-item path (`handleHrConfirmationManagerReply`)
  and the multi-item path (`handleMultiHrConfirmationManagerReply` from
  `1b11e28`) - treated as ONE area/commit since they're the same reply
  understanding problem at N=1 vs N>1, sharing one real classifier.
  - `managerConfirmationReplyTool()`/`classifyManagerConfirmationReply(text,
    items)` - ONE shared tool call for both paths (a list of 1 or more
    pending items, each gets a yes/no/unknown verdict, plus an `isDeferred`
    flag). Explicitly understands GROUP references ("baki duto na" = the
    remaining items; "prothom dutor haa" = the first N) and arbitrary natural
    phrasing a fixed word list can't enumerate. Routed through the SAME
    shared `callClaudeForcedTool`/`postClaudeMessages` path every other
    model call in this file uses - not a second, untracked raw `fetch` - so
    it participates in the existing cost-tracking (`getApiCallStats`) and
    the scenario runner's own replay cache for free.
  - **Never removes or changes an existing fast path** (direct safety
    rule) - `parseMultiConfirmationReply`/`isYesAnswer`/`isNoAnswer`/
    `isDeferredAnswerReply` are completely unchanged; the model is only
    ever consulted for whatever the fast path leaves unresolved. Single
    item: the three existing deterministic checks run first, unchanged;
    only a miss on all three now reaches the model before falling to the
    (also unchanged) unclear-retry/escalation path. Multi-item: the
    deterministic pass resolves what it can first (unchanged behavior,
    unchanged ack wording when it resolves everything - zero API calls for
    a fully-exact reply); the model is called ONLY when something remains
    unresolved afterward, given the manager's one real message and the
    FULL pending list, and its verdicts are honored ONLY for items still
    unresolved (never overriding an already-exact deterministic match).
  - **Model-call-failure safety** (direct safety rule) - every call site
    wraps `classifyManagerConfirmationReply` in `.catch(() => null)`; a
    `null` result (API down, timeout, missing key) falls straight through
    to the EXISTING unclear-retry/escalation path, unchanged - never
    silence, never a guess. Locked with 2 dedicated tests simulating a real
    network failure (single- and multi-item).
  - One pre-existing test's wording was already corrected for this exact
    reason in Task 30's own commit (a bare "Haa" with 2 pending items now
    asks "which one(s) is that for?", not the old generic list) - no
    further existing-test changes were needed this time; every other test
    in the suite passed completely unchanged.
  **Cost** (direct ask, measured, not guessed): routed through the shared
  cost-tracked call path; a real 3x scenario run of the 4 new locked
  scenarios made 15 real API calls for $0.0420 total (~$0.0028/call
  average - a small system prompt listing the pending items + a short
  tool-schema result, Sonnet pricing). Each call is a single small tool
  request (no chaining), well inside the 30-second reply budget. **Before**
  this change: 0 model calls/day for this decision (100% deterministic).
  **After**: a call fires only when a manager's reply leaves at least one
  pending item unresolved after the deterministic pass - in practice this
  is every genuinely-unclear single-item reply (same rare cases that used
  to go straight to the old hardcoded retry) PLUS every multi-item reply
  that doesn't fully resolve its whole pending set in one exact message
  (including, by design, a "slow burst" reply that only addresses ONE
  item while others are still open, since the model is also asked to
  check whether that same message says anything about the rest). I do not
  have real production volume for this specific flow to give an exact
  calls/day number - at the measured ~$0.003/call, even a generous
  estimate of 20-30 extra calls/day would cost under $0.10/day (~$3/month),
  genuinely negligible regardless of exact volume; Subhodeep can confirm
  real HR-confirmation-reply volume from the Important Communications page
  once this is live if a precise number is wanted.
  Deterministic suite (`scripts/check-whatsapp-engine.js`'s new "RULE
  CLARIFICATION" section, 6 checks, part of its now-925/925): a scripted
  model response correctly resolves both group-reference examples, a
  model-reported `isDeferred` (phrased unlike the fixed defer regex) is
  honored, and BOTH call sites (single- and multi-item) fall back to the
  existing unclear path, never silently, when the model call itself fails
  (simulated network error) - installed via a URL+tool-name-matched
  `global.fetch` intercept (`installManagerConfirmationModelStub`) that
  passes everything else (including the fake Redis client's own internal
  calls) straight through to the real fetch, so every OTHER existing test
  in this region needed zero changes and stayed deterministic.
  Real-model suite (`scripts/check-whatsapp-scenarios.js`'s new "RULE
  CLARIFICATION" scenarios, `SCENARIO_FILTER="RULE CLARIFICATION"`, 3x
  each): 4/4 reliable - "Sagar thik ache, baki duto na", "prothom dutor
  haa, Swattik-er na", a single-item natural "Hmm thik ache, allow kore
  dilam" (a real yes the fixed word list doesn't cover), and a genuinely
  unrelated reply still correctly escalating after 2 real-model-confirmed
  unclear turns (never a 3rd identical ask).
  Not yet done (explicitly deferred, per Subhodeep's own "show me the
  audit list, I'll approve the order" rule): `detectLang` (audit item 3,
  by far the largest blast radius - gates nearly every outgoing reply's
  language) and `handleIncomingMedia`'s caption-text CV check (audit item
  4) are both still code-only; neither has been touched.

- Task 32 (2026-11), direct instruction - RULE CLARIFICATION follow-through,
  audit item 4, order approved by Subhodeep (this before `detectLang`): the
  document/CV job-application decision's filename/caption TEXT was decided
  by regex alone (`looksLikeCvByNameHint`); `classifyDocumentContentAsCv`
  (Task 29) only ever judged the document's own binary CONTENT, so a caption
  clearly CV-shaped by MEANING but missing a literal cv/resume/job/apply/
  vacancy word (e.g. "Sharing my profile for your kind review, hope to hear
  from HR soon") silently fell straight to the costlier content check (which
  needs a real download link - still unconfirmed for this gateway) or the
  bare default, with the text's own meaning never actually judged by
  anything.
  - `classifyDocumentCaptionAsCv(nameHint)` - a cheap, TEXT-ONLY model call
    (no download needed) tried FIRST whenever the deterministic keyword
    check misses, before the costlier content-based check. Returns `null`
    instantly (zero API calls) when there's no caption/filename text at
    all, so the "bare PDF, no caption" locked scenario costs exactly what
    it did before this fix. A confident `cv`/`not_cv` verdict is used
    directly (skipping the content check entirely when the caption alone
    already answers it, e.g. a confidently-not-a-CV caption needs no
    download); an inconclusive/unavailable result falls through unchanged
    to `classifyDocumentContentAsCv`, then the original default - a model
    failure/timeout always falls back to the exact prior behavior, never
    silence, never a guess.
  - Both this and `classifyDocumentContentAsCv` now route through the
    shared cost-tracked `postClaudeMessages` helper (previously a second,
    untracked raw `fetch` call) - every model call in this decision now
    participates in `getApiCallStats`/the scenario runner's own cost report.
  - **Never changed an existing fast path or test** (direct safety rule):
    `looksLikeCvByNameHint`/`looksLikeSpreadsheetFile`/the employee gate are
    completely unchanged; a filename that already matches the keyword regex
    (e.g. "Resume_Rahul.pdf") never even reaches the new model call - locked
    with a dedicated zero-API-calls regression test.
  Deterministic suite (`scripts/check-whatsapp-engine.js`'s new "RULE
  CLARIFICATION... audit item 4" section, 5 checks, part of its now-
  930/930): a caption with no literal keyword but clear CV meaning resolves
  via a scripted model stub; a caption confidently read as NOT a CV skips
  straight to noting (content check never even attempted); a simulated
  model-call failure falls through to the original default unchanged; an
  already-exact keyword match makes zero extra API calls; `null`-on-empty-
  text costs zero API calls. One pre-existing test flaked on an unrelated,
  already-documented stale assertion (confirmed via two full clean re-runs,
  930/930 both times) - not a regression.
  Real-model suite (`scripts/check-whatsapp-scenarios.js`, `SCENARIO_FILTER=
  "caption"`, 3x each): 2/2 new scenarios reliable - the CV-meaning caption
  resolves as a CV, and the clearly-work caption resolves as not-a-CV, both
  against the real model. Cost: 6 real calls for $0.0027 (~$0.00045/call -
  smaller than the manager-confirmation calls, since this is TEXT-only, no
  document attached).

- Task 33 (2026-11), direct instruction, TASK 1 of "Letter settings +
  Company details changes" - letter-number COUNTERS now run per LETTER
  TYPE ONLY, never split by company: the live problem was serials running
  per-company instead of per-type (Confirmation 1 - Alcove Developers,
  Confirmation 2 - Alcove Construction, Confirmation 3 - AMBA Highrise,
  instead of one shared 1/2/3 sequence) - the owner's own manual register
  has always been one sequence per letter type, company never splits it.
  - `counterKey(letterType, fy)` (was `counterKey(company, letterType, fy)`) -
    `getCounterValue`/`setCounterOverride`/`previewNextRefNo`/`assignRefNo`
    all drop the `company` parameter; `companyCode` stays (still needed to
    RENDER `{Company_Code}` in the Ref No. format - it just never affects
    WHICH counter gets incremented anymore). Updated the one real caller
    (`workflowService.js`'s `resolveLetterRefNo`) and the Letter settings
    routes/UI to match.
  - `migrateCountersToPerTypeOnly()` - a one-time, best-effort migration
    that scans every existing counter key, finds the OLD per-company shape
    (`<prefix><company>:<letterType>:<fy>`), groups by (letterType, fy),
    and folds each group into the new key at the HIGHEST next number any
    company had reached (never backwards, never colliding) - then deletes
    the old keys. Guarded by `COUNTER_KEY_LETTER_TYPE_RE` matching the
    letter type at the END of the key suffix (`confirmation| extension|
    experience|relieving|drive:[A-Za-z0-9_-]+`) so a Drive template's own
    key shape (`drive:<fileId>`, which ALREADY contains a colon) is parsed
    correctly and never mistaken for a company-name boundary - locked with
    its own dedicated test. Runs via `ensureCountersMigrated()`, gated by
    BOTH a Redis flag (`subh-letter-counter-migrated-v2`, so it only ever
    really runs once across every server instance/restart) and an
    in-process flag (so every counter call after the first in a given
    process is a free no-op) - called at the top of all four counter
    functions, best-effort (a migration failure never blocks a real
    counter read/write).
  - Frontend: the Counters section is now one card per letter type
    ("Confirmation · next 0013" + Edit), no company shown or needed - the
    always-two-field edit sheet/payload (`company` + `letterType`) is now
    just `letterType`.
  Deterministic suite (`scripts/check-letter-settings.js`'s now-41/41, +3
  new): the LOCKED scenario proving a different company for the SAME
  letter type/FY now SHARES the one counter (serial 3, never restarting at
  1) - this is the actual point of the task; the migration folding two old
  per-company counters into the highest value and deleting the old keys;
  the Drive-template colon-parsing edge case; idempotency (a stray old key
  left untouched once the flag is already set). `scripts/check-workflow.js`
  (86/86) and the headless UI check (384px, 65/65, including the counter
  card/edit-sheet flow with the new per-type-only shape) both stay clean
  with no behavior changes needed beyond this task's own scope.

- Task 34 (2026-11), direct instruction, TASK 2 of "Letter settings +
  Company details changes" - letter types already followed the templates
  automatically (`driveTemplatesService.listAllLetterTemplates()` was
  already the source of `letterTypes` on the Letter settings page, built
  earlier this session) - a removed template already disappeared from the
  list with its counter/code kept in the store untouched, since nothing
  purges them just because a type is momentarily absent from the current
  Drive listing (now locked with its own dedicated test). What TASK 2
  actually changed: the letter-CODE cards' own editing UI and validation.
  - `saveLetterCode` now enforces 2-6 letters (A-Z only, case-insensitive
    input normalized to uppercase) and UNIQUENESS across every current
    letter type - the one authoritative gate both an owner's Edit AND
    `driveTemplatesService`'s own self-healing default-code call go
    through (an edge-case template name that can't produce a clean
    default - e.g. one with punctuation - simply leaves that template
    codeless until the owner sets one by hand, never a half-valid code
    silently saved).
  - Frontend: each letter-code card now shows the code as TEXT with an
    Edit button only - the always-visible input + Save button are gone.
    Edit reveals an inline field + Save/Cancel; Cancel reverts without
    saving; an invalid/duplicate code shows its error inline, never
    reaching the network on an obviously-invalid format. LIVE BUG FOUND
    AND FIXED while building this: `.wf-auto-actions` has its own
    explicit `display: flex` CSS rule, which (author-stylesheet origin
    beats user-agent origin in the cascade, regardless of selector
    specificity) overrides the native `[hidden]` attribute's default
    `display: none` - the Save/Cancel action row kept rendering even
    with `hidden` set. Fixed by toggling `.style.display` directly for
    those two elements (inline styles always win); the OTHER two toggled
    elements have no such conflicting class and use the plain `hidden`
    attribute/property as normal - caught by the suite's own revert-and-
    rerun check, not by inspection.
  Deterministic suite (`scripts/check-letter-settings.js`'s now-48/48, +7
  new): 1/7/duplicate code formats all correctly rejected, a lowercase
  input normalizes to uppercase, re-saving a type with its OWN current
  code is never flagged as a self-duplicate, and a template's code/
  counter survive being (simulated) removed from the Drive listing.
  Headless UI check (384px, now-70/70, +5 new): no always-visible Save
  button, Edit reveals the field, an invalid code shows its error inline
  without saving, Cancel reverts cleanly - each verified to actually fail
  without the fix (the `.wf-auto-actions` bug above was caught exactly
  this way). `scripts/check-workflow.js` stays clean (86/86, untouched by
  this task).

- Task 35 (2026-11), direct instruction, TASK 3 of "Letter settings +
  Company details changes" - companies already followed the HR data
  automatically (`companyDetailsService.getCompanyNamesFromHr()`/
  `listCompanyDetails()` were already built, this session, to derive the
  list fresh from `employeeService.getEmployeeData()` every call, keep a
  removed company's saved details untouched in the store, and never
  expose an Add/Delete button) - confirmed both by the EXISTING
  deterministic test (`check-company-details.js`'s own "A company that
  drops out of the HR data stops having a card") and by a live, read-only
  check against the real HR sheet right now, directly confirming
  Subhodeep's own cited example ("AMBA - North Block - 25-03-2025") is
  already absent from the real Company column.
  - The real gap: "with the usual cache refresh" - this route never
    supported the `?refresh=1` force-refresh convention every other
    HR-data route in this app already has (`workforceRoutes.js`'s own
    `wantsForceRefresh`), so a same-minute sheet edit could still show
    the old list for up to `employeeService`'s own 2-minute passive cache
    window (the webhook-push invalidation usually beats that, but isn't
    guaranteed to for every edit type). `getCompanyNamesFromHr`/
    `listCompanyDetails` now take an optional `{ forceRefresh }`,
    threaded through to `employeeService.getEmployeeData`; the route
    passes `wantsForceRefresh(req)`; the frontend's `loadCompanyDetailsPage`
    now always requests `?refresh=1` - "on every load" means every load,
    not whatever happened to be cached up to 2 minutes ago.
  Deterministic suite (`scripts/check-company-details.js`'s now-18/18, +2
  new): `forceRefresh: true` is proven to actually reach
  `employeeService.getEmployeeData`; calling with no argument at all still
  works exactly as before (optional, never required - every existing
  caller/test unaffected). Headless UI check (384px, 70/70, unchanged
  count - the existing Company Details checks already cover this page):
  the mocked route pattern needed broadening to match the new `?refresh=1`
  query string (`**/company-details**`, not the old exact-path pattern) -
  caught immediately by a real test failure, not assumed.

- Task 36 (2026-11), direct instruction, TASK 4 of "Letter settings +
  Company details changes" - Letter Register + Issued Letters, redesigned
  around the real risk Subhodeep flagged: a service account has no Drive
  storage of its own, so auto-CREATING a brand-new file (the register
  sheet) can fail with "storage quota exceeded," while editing an
  EXISTING file the owner already owns never hits that wall.
  - TASK 4(a): `letterSettingsService.ensureLetterRegisterSheet()` (auto-
    create) is GONE. `setRegisterSheetLink(url)` now takes the link to a
    sheet the owner created themselves inside "SUBH Letter Templates"
    (so they own it, have edit rights, and it's never a second file SUBH
    is responsible for creating) - parses the sheet id from the URL,
    opens it with the service account's write client, and writes the
    header row ONLY if row 1 is currently empty (an owner who already put
    something there is never overwritten). New route `POST /hr-assistant/
    letter-settings/register`. Frontend: when no link is set, the Letter
    Register card now shows a paste-a-link input + "Set register sheet"
    button instead of the old dead "Not created yet" text.
  - TASK 4(b): every letter from the SAME workflow run now shares one
    Batch value (`<workflow subject> · <DD Mon YYYY>`, e.g. "Probation
    confirmation · 01 Dec 2026"), computed once per `buildWorkflowMessages`
    call and passed through to every `recordSentLetter` call in that run -
    a new `Batch` column sits between `Workflow` and `PDF Link` in
    `LETTER_REGISTER_HEADERS`. Each letter still gets its own distinct
    PDF link; only the Batch value is shared.
  - TASK 4(c): `uploadSentLetterPdf` now saves into "SUBH Letter
    Templates/Issued Letters/<FY>/<Month>" (e.g. "Issued Letters/2026-27/
    December"), via a new idempotent `getOrCreateDriveFolder` helper
    (`files.list` by exact name+parent, `files.create` only if not
    found) - a second letter the same month reuses the existing folders,
    never duplicates them.
  - TASK 4(d), the behavior change: `recordSentLetter` was "best-effort -
    a Register/Drive-upload failure must never undo or block the letter
    that has already actually been sent." That's exactly backwards from
    what was asked - direct instruction: "keep letters held (never sent
    without the register entry)." `recordSentLetter` no longer swallows
    its own errors; it throws (no register sheet set, Drive/Sheets write
    failure, anything) and the register write now happens BEFORE the
    attachment is set on the outgoing message (`buildWorkflowMessages`'s
    `push()` closure and `buildRuleSendAttachment`, the "When they reply"
    rule-level send path, both reordered the same way) - a failure there
    means the attachment is simply never set, the owner gets a named
    `postOwnerNotification`, and the record's own PLAIN message still
    sends (the pre-existing "a document failure never blocks the send"
    guarantee, now correctly extended to cover a LOGGING failure too,
    not just a rendering one).
  - Live verification (direct instruction: "Don't claim it works until a
    real file appears in the folder") - run once against the REAL Drive,
    not mocks: `uploadSentLetterPdf` with a real tiny PDF buffer FAILS
    with exactly the predicted error - `Error: Service Accounts do not
    have storage quota. Leverage shared drives..., or use OAuth
    delegation... instead.` (HTTP 403). No file was created; nothing to
    clean up. Per direct instruction, Subhodeep's two options: (1) a
    Shared Drive (move/recreate "SUBH Letter Templates" as a Shared
    Drive the service account is a member of - shared-drive storage is
    NOT the service account's own, so this removes the quota wall
    entirely), or (2) OAuth domain-wide delegation (the service account
    impersonates Subhodeep's own Google account for just this write, so
    the file is created AS him, using his own Drive storage). Until one
    of these is set up, TASK 4(d)'s hold-the-letter behavior (above) is
    what actually runs on every real send with a document attached: the
    attachment is correctly withheld, the owner is notified with this
    exact reason, and the record's own plain message still sends - a
    letter is never silently sent unlogged because of this gap.
  Deterministic suite (`scripts/check-letter-settings.js`, `scripts/
  check-workflow.js`): new coverage for `setRegisterSheetLink` (rejects a
  non-sheet link, writes the header only when empty, never re-writes an
  already-headered sheet, caches the link), `appendToLetterRegister`
  throwing with no register set, the nested Issued Letters/FY/Month
  folder tree (created once, reused on a second upload the same month, a
  new Month folder under the SAME FY folder for a different month), the
  shared Batch value with distinct PDF links across a multi-record run,
  a register-write failure holding a record's letter (no attachment, the
  plain message still sends, owner notified) for BOTH the main run path
  and the rule-level sendDocument path, and the same hold behavior with
  no register sheet configured at all.

- Task 37 (2026-11), direct instruction, TASK 5 of "Letter settings +
  Company details changes" - three small, independent UI fixes, one
  commit each in spirit (batched into this same final commit per
  Subhodeep's own mid-task instruction to stop testing/committing after
  every task and run everything once at the end instead).
  - TASK 5(a): the Doer Management/Employee Data 3-button action row
    (Send Mail + Export Dept. Breakup + Export PDF) was starting its
    horizontally-scrollable strip only ~4px after the "241 employees"
    count, not the ~16px it should. TWO stacked root causes, the second
    one caught only by directly MEASURING the real rendered gap with
    Playwright rather than trusting the CSS change alone (the first fix
    attempt measured 0px - a silent no-op): (1) `.wf-result-row`'s own
    `gap` was set ONLY via an inline style on the element itself
    (`workforce.html`) - an inline style always wins over ANY stylesheet
    rule for the same property, so a `:has()`-scoped override could never
    take effect no matter how it was written; moved to a real
    `.wf-result-row { gap: 8px; }` base rule in the stylesheet so the
    more specific selector below can actually win. (2) the strip's own
    compensating `margin: -16px -8px` (needed so Send Mail's box-shadow
    glow isn't clipped by `overflow-x: auto` at either scroll extreme)
    was eating 8px straight back out of that gap. Fixed by bumping
    `.wf-result-row:has(.wf-row-actions-scroll)`'s gap to 24px (net 16px
    after that same -8px pullback) - the glow-compensation mechanism
    itself is untouched. Verified by measuring the real rendered gap
    (384px viewport) against the real CSS files: 4px before, exactly
    16px after, and a revert-and-rerun back to 4px confirming the fix is
    what's responsible, not a coincidence.
  - TASK 5(b): "+ Add rule" (Create Workflow -> "When they reply") was
    already `.wf-ai-action-btn.outline.small` - the SAME classes as Load/
    Copy/Select all - but still rendered full-width, because its parent
    `.wf-auto-card` is a column flex container with the default
    `align-items: stretch`, which stretches ANY flex item (even an
    inline-flex one like `.wf-ai-action-btn`) to the full cross-axis
    width. `#autoAskBtn`/`#wfAskBtn` already needed this exact fix for
    this exact reason - `#wfAddRuleBtn` just joins that same rule
    (`align-self: flex-start`).
  - TASK 5(c), the bigger one: "Also send"'s own "To" field was a
    `<select>` offering only the whole "HR team"/"Accounts team"
    department group - replaced with the SAME search-and-select chip
    field as Cc (`createMailChipField`, reused as-is, never modified, so
    Cc's own look/behavior is untouched per direct instruction): type a
    name/department/email to search real employees, pick a match or
    type-and-Enter a raw email, each becomes a removable chip, multiple
    recipients.
    - `plan.also.to` is now an array of emails (was the string `'hr'`/
      `'accounts'`). `buildWorkflowMessages`'s also-message resolution no
      longer calls `resolveTeamContacts` for the Also Send path at all -
      it just filters/joins the array directly.
    - Ask SUBH: the `alsoSendTo` NLU field is now an array of names/raw
      emails (was an `enum: ['hr','accounts']`). A new
      `resolveAlsoSendNames` helper resolves each one the EXACT same
      whole-word-then-fuzzy way `automationService.draftPlanFromParsed`
      already resolves its own named-people fields - 0 or 2+ matches for
      a name both go to a named `unclear` item, never a guess. Direct
      instruction's own example ("HR team-er 4 jon ke" - 4 people from
      HR team, without naming them) is exactly what this is for: a vague
      group with no named members resolves to nothing and SUBH asks,
      never invents 4 names to fill the quota.
    - Migration: an OLD saved workflow's `plan.also.to` STRING survives
      with a read-time, self-healing `migrateWorkflowAlsoTo` (same
      posture as Task 33's own counter migration) - the FIRST time such a
      record is read (`getWorkflow`/`listRawWorkflows`), its `'hr'`/
      `'accounts'` string is converted to the real emails that
      department's ACTIVE members have RIGHT NOW and persisted back, so
      an existing workflow keeps sending to the same real people without
      ever needing a manual fix, and never re-migrates on a later read.
  Deterministic suite (`scripts/check-workflow.js`): a named real person
  in `alsoSendTo` resolves to their real email; a raw email passes
  through mixed with a resolved name; an unresolvable name goes to a
  named `unclear` item; the also-message building test now proves
  sending to specific chosen people (not a whole-team keyword); the
  legacy-string migration test proves a `'hr'`/`'accounts'` record
  converts to real current team emails on first read and never re-
  migrates/duplicates on a second. `scripts/check-workflow-nlu.js`
  (opt-in, real API, not part of the default suite) updated: the locked
  Scenario 1 ask's own "HR team-er 4 jon ke" now has its own assertion
  that the real model's output, run through `draftWorkflowPlanFromParsed`
  completely unmodified, correctly comes back unresolved rather than
  inventing 4 names - the rest of that locked scenario's assertions are
  re-verified against the same real model output with the ambiguous
  group swapped for two real, resolvable names (as if the owner had
  answered SUBH's own clarifying question), so the model's understanding
  of every OTHER part of that scenario (source/recipient/docs/follow-up/
  rules) stays verified exactly as before.
  Headless UI check (384px): "+ Add rule" is a real, visibly-narrower-
  than-the-page compact pill, same assertion style as Ask SUBH's own
  check; the old `#wfAlsoTo` `<select>` is confirmed gone; the Also Send
  chip field accepts both a picked employee match and a typed-and-
  entered raw email as two separate removable chips, with no JS error.

- Final verification for this whole batch (TASK 3 + TASK 4 + TASK 5(a)/
  (b)/(c)), run ONCE at the end per Subhodeep's own mid-task instruction
  (stop testing/committing after every task - finish everything, then one
  full pass): `check-company-details` 18/18, `check-letter-settings`
  55/55, `check-workflow` 94/94, `check-automation` 159/159,
  `check-reminders` 47/47, `check-drive-templates` 19/19,
  `check-drive-template-fields` 51/51, `check-drive-template-generation`
  14/14, headless UI check (384px) 79/79 - all clean, zero regressions
  anywhere this batch's own diff touches. Two PRE-EXISTING, unrelated
  findings surfaced by this same full run (neither touched by this
  batch's diff, not fixed here, reported to Subhodeep separately):
  `check-mail-compose` had 4 Birthday-list failures from a date-fragile
  test fixture (a hardcoded Oct 29 DOB stopped matching "this month" once
  the real date rolled past October - a test bug, not a product bug);
  `check-whatsapp-scenarios` (real model, $2.90/387 calls) came back 57
  reliable / 2 flaky / 5 BROKEN (0/3 each) on scenarios entirely outside
  this session's diff (CV-no-caption classification, a phonetic WhatsApp
  name lookup, a disambiguation re-resolution case, a salary-slip
  misrouted into the attendance-approval flow, and a HOD reporting-
  structure regression) - flagged for Subhodeep to prioritize separately,
  not folded into this commit.

- Task 38 (2026-11), direct instruction, URGENT live regression - a salary-slip
  request ("Amar last month er salary slip ta pathaben please?") was wrongly
  routed into the attendance-approval flow.
  - Investigation (per the NEW hard rule (a) above, which this incident is what
    prompted): bisected `src/aiAssistant/whatsappAssistant.js` across every local
    commit back to `origin/main` itself against this exact scenario
    (`SCENARIO_FILTER="salary-slip REQUEST" SCENARIO_RUNS=3`) - it was BROKEN on
    `origin/main` too. This is a PRE-EXISTING live bug, not a regression from any
    of this session's 7 local commits - none of them touch the code actually
    responsible (confirmed by reading every diff, not assumed).
  - Root cause (NOT what the test's own description suggested): it was never the
    `isHrNotification` classifier gate - that field's schema already explicitly
    excluded "a request for documents/data/a salary slip", and the dispatch code
    never even reached it for this text. The real cause:
    `detectSensitiveIdFieldKeyword`'s bare `\bsalary\b` keyword, used by the
    PRE-classification "own sensitive ID" fast path (`detectOwnSensitiveIdRequest`,
    checked BEFORE the model classifier even runs, matching a self-referential
    pronoun "amar/amader/mera/meri/my" + a sensitive-field keyword in the same
    message) - "salary slip" matched the bare `salary` keyword exactly like "amar
    salary koto?" (a genuine CTC-figure disclosure risk) would, routing to
    `handleOwnSensitiveIdRequest`, whose `salary` field ALWAYS returns null (hard-
    blocked by design) - so the sender got the Aadhaar/PAN refusal reply instead
    of their normal path. Subhodeep's own live test ("Amake ager month er salary
    slip ta dao") happened not to reproduce it only because "Amake" (object case,
    "to me") isn't in the pronoun list - "Amar" (possessive, "my") is.
  - Fix: `detectSensitiveIdFieldKeyword` now excludes a `salary slip`/`pay slip`/
    `payslip`/`salary certificate`-shaped request from the `salary` keyword match
    specifically (not a short-circuit of the whole function - a message naming
    BOTH a salary slip AND a genuinely forbidden field, e.g. "...salary slip ar
    amar UAN number ta dao", still correctly hard-blocks on the other field). A
    second, independent safety net was also added on the `isHrNotification`
    dispatch itself (`isClearNonAttendanceDocumentRequest`, matching salary slip/
    payslip/Form 16/offer or appointment letter) for the separate hypothetical
    failure mode where the MODEL's own classification could still wrongly set
    `isHrNotification: true` for such a request - defense in depth, not the actual
    fix for this specific bug. The `isHrNotification` schema text was also
    tightened with an explicit counter-example (a past-month reference + a
    request verb is never by itself evidence of an attendance topic).
  - New locked scenarios added to `check-whatsapp-scenarios.js` (and the list
    below): "Amake ager month er salary slip ta dao" (Subhodeep's own exact live
    phrasing), "October-er payslip pathan", "Form 16 dao", "offer letter-er copy
    lagbe" - all confirmed to never enter the attendance-approval flow or the
    sensitive-ID hard block; plus "Kal chuti nebo" and "aaj late hobe" - confirmed
    to STILL correctly start the approval/HR-note flow, proving the fix is
    precisely scoped and doesn't block genuine attendance matters.
  - Gate (per new hard rule (a)): FULL suites re-run, not just the affected
    scenario - `check-whatsapp-engine` 930/930, `check-subh-language` 40/40 (0
    flagged - the earlier run's 1 flag was pure model variance, did not recur),
    `check-reminders` 47/47, `check-automation` 159/159, and the FULL
    `check-whatsapp-scenarios` (all 70 scenarios, not filtered): 64 reliable / 2
    flaky / 4 broken - every scenario this fix touches or could plausibly affect
    is reliable; the 2 flaky + 4 broken are the EXACT SAME pre-existing, unrelated
    ones already flagged separately above (one broken scenario - the salary-slip
    one - is now fixed, moving the earlier count from 5 broken down to 4). Per
    hard rule (a): this batch is reported as done for its own specific fix, with
    the 4 remaining pre-existing broken scenarios named explicitly, not silently
    left for Subhodeep to discover.
  - Per new hard rule (c): commits in this batch touching WhatsApp message
    routing/classification - see the commit for this task's own hash; no other
    commit in `origin/main..HEAD` touches `src/aiAssistant/whatsappAssistant.js`.

- New locked scenarios (Task 38, 2026-11):
  - "Amake ager month er salary slip ta dao" / "October-er payslip pathan" /
    "Form 16 dao" / "offer letter-er copy lagbe" → never enter the attendance-
    approval flow or the sensitive-ID hard block (document/record requests are
    never attendance matters, regardless of a past-month reference + request verb
    shape that superficially resembles one).
  - "Kal chuti nebo" / "aaj late hobe" → still correctly start the attendance-
    approval/HR-note flow - the document-request fix above is scoped precisely
    and never blocks a genuine attendance matter.

- Task 39 (2026-11), direct instruction, TASK 4(d) follow-up - the file-CREATING
  Drive/Docs operations for SUBH Letter Templates now run as Subhodeep's own
  Google identity (OAuth), not the service account, closing the "Service
  Accounts do not have storage quota" gap recorded under Task 36 above.
  Subhodeep gave the exact pre-existing folder/sheet to use (never create new
  ones): "SUBH Letter Templates" folder, its "Issued Letters" subfolder
  (`1uRYzSXURXoMi6kC8MmuKlruhFHvZqF8r`), and a "Letter Register" sheet he
  created himself - the Register sheet keeps writing via the service account
  (already Editor on that sheet); only copy/export/delete/batchUpdate/folder-
  create switch identity.
  - `src/subhDriveAuth.js` (the separate, already-existing OAuth identity for
    SUBH's own Drive access - NOT auth.js's Gmail/CV-upload identity) had its
    `SCOPES` broadened from `drive.file` to full `https://www.googleapis.com/
    auth/drive` + `https://www.googleapis.com/auth/documents`. Reason:
    `drive.file` only ever sees a file/folder THIS app itself created through
    this identity - it cannot see a folder the owner made by hand via Drive's
    own UI at all, which is exactly "SUBH Letter Templates"/"Issued Letters".
    Full `drive` is additive for the existing CV-upload feature
    (`fileStorage.js`, its own separate "SUBH Documents" folder tree) - a
    `drive.file`-shaped call still works under the broader scope, so that
    feature's behavior is unchanged. `documents` scope is new and needed
    because filling a copied template's placeholders (Docs `batchUpdate`)
    must be done by the SAME identity that owns the copy - once the temp copy
    is created under Subhodeep's own identity, the service account has no
    permission to edit it at all.
  - New `getDocsClient()` added alongside the existing `getDriveClient()`.
  - **Guardrails (direct instruction, all 4 enforced in code, not just by the
    narrower scope)**, in new `src/subhDriveGuard.js`:
    1. **Hard folder allowlist** - an in-memory allowlist seeded with the
       known "SUBH Letter Templates" folder id and the given "Issued Letters"
       folder id; every guarded call checks the target/parent folder against
       it FIRST and throws (logging a `refused` line) on anything outside -
       this identity's broader scope is never trusted to self-limit. The
       allowlist only grows as this module itself creates/confirms a folder
       as a verified child of an already-allowed one (the `<FY>`/`<Month>`
       subfolders) - it can never be told to trust an arbitrary folder at
       runtime. A template file to copy is independently checked
       (`assertTemplateFileAllowed`, a `files.get` + parent check) before
       every copy. The existing `fileStorage.js` CV-upload paths don't use
       this guard at all and keep their current behavior unchanged.
    2. **Delete only what this module created** - a per-process
       `ownedFileIds` set tracks every temp copy THIS module just created;
       `guardedDeleteOwned`/`guardedExport`/`guardedBatchUpdate` all refuse
       to act on any file id not in that set. Subhodeep's own templates can
       never be deleted or batch-edited by this code, structurally, not just
       by convention.
    3. **Every operation logged** - `logDriveOp` prints one structured
       `[subh-drive-guard] <ISO time> <action> {...detail}` line (action,
       file id/name, folder, time) to the server log for every guarded call,
       including refused ones.
    4. **Token stays out of git** - confirmed: `subh-drive-token.json` is
       already in `.gitignore` (verified via `git ls-files`, no change
       needed). **Moving "SUBH Letter Templates" to a Shared Drive later
       would let the service account do all of this instead** - a Shared
       Drive's storage isn't the service account's own, so it would never
       hit the storage-quota wall from Task 36, and this whole broad-scope
       OAuth identity + guardrail layer could be retired in favor of the
       service account alone. Not done now (Subhodeep chose the OAuth route
       for TASK 4(d)); left as the lower-risk long-term option.
  - Exactly 2 call sites switched from the service account to this identity,
    guarded: `driveTemplateGenerationService.js` (copy template → batchUpdate
    placeholders → export PDF → delete temp copy, used by BOTH "Preview a
    document" and a real send - one path, no separate branch) and
    `letterSettingsService.js`'s `uploadSentLetterPdf` (now points directly
    at the given `ISSUED_LETTERS_FOLDER_ID` rather than finding/creating an
    "Issued Letters" folder by name, then creates/reuses `<FY>`/`<Month>`
    under it via `subhDriveGuard.guardedGetOrCreateFolder`). Register sheet
    reads/writes (`appendToLetterRegister`, `setRegisterSheetLink`,
    `getLetterRegisterLink`) are UNCHANGED - still the service account.
  - Deterministic suites updated for the new client/guard (same mock
    convention throughout - stub `subhDriveAuth.getDriveClient`/
    `getDocsClient`, not `sheetsAuth`'s): `check-letter-settings.js` 55/55,
    `check-drive-template-generation.js` 14/14, `check-workflow.js` 94/94 -
    all three previously mocked the service account's Drive/Docs clients for
    these exact call sites; now mock the OAuth client instead, same
    assertions, still fully deterministic/free/zero real Drive calls.

- Task 40 (2026-11), direct instruction, TASK 4(d) follow-up - re-consenting
  `subh-drive-token.json` in production under Task 39's broadened scope
  failed: Google reported `redirect_uri=https://employees.alcoverealty.in/
  p/email-dashboard/oauth2callback` - the shared `GOOGLE_REDIRECT_URI` env
  var (owned by auth.js's own working Gmail flow) still carries this app's
  OLD base path from before the Employee Deploy Platform migration to
  "/p/workforce-intelligence/". Changing `GOOGLE_REDIRECT_URI` itself was
  explicitly ruled out (it would break that already-working Gmail flow).
  - `src/subhDriveAuth.js` now has its OWN redirect URI, entirely separate
    from `GOOGLE_REDIRECT_URI`/`credentials.json`'s `redirect_uris`: a new
    `SUBH_DRIVE_REDIRECT_URI` env var, defaulting to
    `https://employees.alcoverealty.in/p/workforce-intelligence/oauth2callback`
    when unset (so no env var needs setting in production at all - only for
    an override, e.g. local dev against `http://localhost:3000/
    oauth2callback`). `loadClientCredentials()` now only supplies
    clientId/clientSecret (still the SAME registered OAuth client/project as
    auth.js) - the dead `redirectUri` field it used to also return is gone.
  - `/oauth2callback` in `server.js` needed NO change - it already branches
    on the `state` query param to call `subhDriveAuth.handleCallback` for
    this flow, and `google.auth.OAuth2#getToken()` automatically uses
    whatever redirect URI the client was CONSTRUCTED with (the new
    `SUBH_DRIVE_REDIRECT_URI`-based one) for the token exchange, matching
    whatever `getAuthUrl()` sent Google in the first place - verified by
    reading the `googleapis`/`google-auth-library` behavior, not assumed.
  - **This value must be listed as an Authorized redirect URI for this
    OAuth client in the Google Cloud Console** (Subhodeep to verify/add
    there - Claude has no access to Google Cloud Console or the Alcove
    Deploy env var dashboard). `.env.example` documents the new optional
    var.
  - No test changes needed (no suite exercises `getAuthUrl`/
    `loadClientCredentials`). Full gate re-run: all 11 deterministic suites
    + headless UI check pass clean.

- Task 41 (2026-11), direct instruction - `git push` blocked by the pre-push
  hook; investigated and made the hook faster.
  - Root cause of the failures (NOT a code bug, NOT date-dependent): the
    live `ANTHROPIC_API_KEY` in `.env.local` was being rejected by Anthropic
    with `401 invalid x-api-key` (rotated/expired outside this session).
    Every test making a real Claude call failed with that exact error and
    nothing else - `check-reminders.js`'s "Chat-command NLU parsing"
    section (3 tests - it genuinely calls Claude despite living in the
    "deterministic" suite list) and `check-whatsapp-engine.js` (155 tests -
    this file also has several real-model fallback paths, e.g.
    `classifyManagerConfirmationReply`'s model fallback, the stuck-recovery
    path's `decideAutoReply`). Confirmed by reading every one of the 158
    failure messages - all 158, no exceptions, were the identical 401.
    Fixed by Subhodeep updating the key (outside this session - Claude
    cannot read/set it, `.env.local` holds credentials).
  - Hook speed (direct instruction: parallel + a quick subset + a 30s
    progress line, target under 3 min): measured every suite individually
    first rather than guessing where the ~370s sequential time went -
    `check-whatsapp-engine.js` alone is ~260-280s (930 checks, by far the
    slowest), the headless UI check ~36s, the other 9 suites ~73s combined.
    Confirmed (by reading `scripts/testBootstrap.js` and
    `check-subh-panel-ui.js`) that EVERY suite starts its own isolated,
    random-port, in-memory fake Upstash store and the UI check binds a
    random port too - so all suites are safe to run fully in parallel, no
    shared state. Asked Subhodeep how to handle `check-whatsapp-engine.js`
    specifically, since even with everything else parallelized it alone
    exceeds the 3-minute target and a "quick subset" would mean picking
    which of its 468 scenarios to skip without having verified none depend
    on another's leftover state - he chose keeping the FULL suite,
    parallelized only, accepting ~4.5 min over a true 3-minute target
    with any coverage risk in the file that has caught the most live bugs.
  - `scripts/run-pre-push-checks.js` rewritten: `spawn` (concurrent) instead
    of `spawnSync` (sequential) for all 11 suites, a 30s heartbeat line
    listing which suites are still pending, same failure-reporting/
    Windows-teardown-crash-tolerance logic as before, unchanged. No change
    needed to `githooks/pre-push` itself (calls the script generically).
    Measured: 283s real wall-clock (down from ~370-400s sequential, the
    expected ~25-30% improvement since the critical path is now just
    `check-whatsapp-engine.js`'s own runtime) - same 158 pre-existing
    API-key failures, zero NEW ones, confirming parallelizing introduced no
    regressions.

- Task 42 (2026-11), direct instruction - development/testing API cost
  reduction ("COST" prompt). Live SUBH quality explicitly unchanged (no
  model downgrade, no removed escalation, no budget cap that disables AI).
  - **Tests ~free by default**: see "Test tiers" above and IMPACT CHECK
    rules 6/7 - the big hand-written-mock effort for
    `check-whatsapp-engine.js` was tried first (a committed, git-tracked
    replay cache keyed by a hash of the exact request), found UNRELIABLE
    (running the identical suite twice with a real key produced different
    cache-worthy request content ~10% of the time - some non-deterministic
    element in request context isn't byte-identical run to run), fully
    reverted, and replaced with the simpler skip mechanism documented
    above. The mandatory report gate no longer includes the full
    locked-scenario suite - it's cost-ruled like every other real-model
    run now (rule 7 above).
  - **Live duplicate-call investigation** - looked for why the same
    request might be sent to the model 2-4x within seconds: the two most
    likely mechanisms both already have solid guards. Gateway re-delivery
    (a message arriving again under a brand-new id) is caught by
    `isMessageHandledByContent` BEFORE `decideAutoReply` is ever called
    (both in the main poll loop and in `recoverStuckIncomingMessages`'s
    catch-up path) - no model call happens for a genuine re-delivery.
    Stuck-message recovery retries are capped at `STUCK_RECOVERY_MAX_ATTEMPTS`
    (2) with a real `STUCK_RECOVERY_RETRY_GAP_MS` (2 minutes) between
    attempts and a Redis lock (`acquireStuckRecoveryLock`) preventing
    concurrent double-processing - not "within seconds" by construction.
    No smoking-gun duplicate-call bug found by reading the code alone.
    Root blocker: `whatsappAssistant.js` has NEVER logged its own real
    model calls anywhere persistent (`apiCallStats` is in-memory, test-only,
    reset every process) - there is no live telemetry to confirm or rule
    out the pattern Subhodeep observed. This is exactly what the AI usage
    page below is for; once it's live and logging real calls, re-check
    for an actual 2-4x-within-seconds pattern against real data rather
    than static code reading.
  - **AI usage page** (owner-only, SUBH Settings) - NOT YET BUILT. Scoped
    but deferred given the size of this batch: needs a persistent log of
    every real whatsappAssistant.js call (phone/contact, tool name,
    timestamp, token usage, live vs. test) - `postClaudeMessages` is the
    one shared low-level function every real call already funnels
    through, the natural single place to add this logging hook - plus a
    new page reading today/this-week/this-month split by live vs. tests
    and by feature, and a `SUBH_DAILY_AI_ALERT_USD` (default 3) daily
    live-spend toast/Action-needed alert, alert-only, never stopping or
    degrading AI. Revisit as its own task.
  - API spend for this batch: ~$8-10 (tests) - several full real-key runs
    of `check-whatsapp-engine.js` (~155-315 real calls each) while
    investigating the replay-cache approach, capturing ground-truth data,
    and verifying the final skip mechanism, plus a handful of tiny
    (`max_tokens:1`) model-availability checks. No stored telemetry exists
    to bill this precisely (see the duplicate-call finding above) - this
    is a methodology-based estimate, not a verified figure.

- PART 0 (2026-11), direct instruction, URGENT LIVE INCIDENT - unsolicited
  mass sends (the identity line sent to Suman Banerjee, Ramjee Thakur,
  Sanjoy Kumar Ghosh, Jagaran Paul and others who had sent nothing new) and
  one-image-many-replies (Subhash x3, Ashish x2). Two independent root
  causes in `recoverStuckIncomingMessages`/`scheduleAutoSend`/
  `processDueAutoSends`, both in `src/aiAssistant/whatsappAssistant.js`:
  (1) the 2-minute stuck-message auto-recovery (`28cf9a2`) had no check
  that a buffer's `firstSeenAt` actually postdates this server instance's
  own start - a deploy/restart resurrecting old buffered state got
  auto-answered as if freshly stuck; (2) `processDueAutoSends` called
  `redis.zrem`/`redis.del` on a due entry without checking `zrem`'s return
  value, so two overlapping scheduler ticks (plausible around a deploy)
  could both claim and send the SAME queued entry. Fixed: a module-level
  `SERVER_START_TS` (captured once at process start) plus a kill switch
  (`SUBH_STUCK_RECOVERY`, env-gated, OFF by default - recovery only
  flags/never auto-sends until explicitly turned on) and a "predates
  server start" guard inside the ACT phase of `recoverStuckIncomingMessages`
  (separate from, and complementary to, the existing flush-time staleness
  check from `ae747cf` - that one catches "sat too long in the queue",
  this one catches "should never have been scheduled at all"); a hard
  freshness gate added at the very top of `scheduleAutoSend` itself - every
  caller must now pass either `arrivedAt` (the ORIGINAL incoming message's
  own timestamp, <30 min old) or an explicit `notFreshnessGated: true` for
  flow-steps/reminders/owner-approved cards, or the send is blocked and
  flagged, never silently dropped; and `processDueAutoSends` now checks
  `zrem`'s return value so only the caller that actually claimed an entry
  ever sends it. Retrofitted all 13 existing `scheduleAutoSend` call sites
  across the file with the correct one of the two.
  Locked scenarios (`scripts/check-whatsapp-scenarios.js`, real model,
  3/3, $0 - neither needed a real call): a buffer left over from before
  this server instance's own restart is never auto-recovered, even well
  under 30 minutes old ("never on startup backfill"); one incoming image
  gets exactly ONE reply even under a simulated concurrent
  `processDueAutoSends` flush (the Subhash/Ashish incident).
  Also deterministically locked in `check-whatsapp-engine.js` (own section,
  791 checks total in that suite): the kill switch defaults OFF and never
  re-pings the owner for the same stuck message; the SERVER_START_TS guard;
  all 4 combinations of the new `scheduleAutoSend` gate (missing both
  fields blocked, stale `arrivedAt` blocked+flagged, fresh `arrivedAt`
  allowed, `notFreshnessGated:true` bypasses); the zrem-based
  no-double-send fix under simulated concurrency.
  Found and fixed during this work: 5 of `check-whatsapp-engine.js`'s own
  PRE-EXISTING `recoverStuckIncomingMessages` tests used a real
  `Date.now()`-based "now", which raced the new SERVER_START_TS guard
  whenever the suite reached that point in under the test's own simulated
  2-6 minute delay (reliably reproduced under the pre-push hook's
  `SKIP_REAL_MODEL=1`, which runs fast enough to hit this every time) -
  fixed by anchoring those tests to `SERVER_START_TS + 20min` instead of
  real wall-clock time, which also resolved a 6th, downstream test failure
  (an unrelated .xlsx-noting-template assertion that happened to share a
  test phone number with one of the five). Production code for this guard
  was correct throughout; only the tests needed fixing.
  API spend for this batch: $0 - every investigation/diagnostic run used
  `SKIP_REAL_MODEL=1` or the fake store exclusively; the scenario runner's
  own cost report confirms 0 real API calls for both new locked scenarios.

- PART 1 (2026-11), direct instruction - three Letter Settings live bugs,
  none touching understanding/routing/classification/templates/language
  (no real-model scenarios needed, rule 8).
  (a) Edit code -> Save without changes -> "already used by another letter
  type": `getLetterCodes()` (`letterSettingsService.js`) merges
  `DEFAULT_LETTER_CODES` (the 4 built-ins retired by Task 2, never
  selectable since) into every read, forever, for legacy lookups -
  `saveLetterCode`'s own conflict scan included those phantom entries, so
  any active Drive template whose code happened to match one of them
  (e.g. CONF) could never save, not even its own unchanged code. Fixed:
  the conflict scan now excludes `DEFAULT_LETTER_CODES`' own keys
  entirely (uniqueness is only ever checked among active, `drive:`-keyed
  templates); saving an unchanged code is now an explicit no-op success;
  and a retired built-in's stale override is dropped from the store the
  moment its VALUE collides with what's being saved (never the other,
  unrelated retired keys) - `getLetterCodes()` still re-merges the
  hardcoded defaults on every read regardless, so legacy resolution is
  unaffected.
  (b) "Could not load fields: Service Accounts do not have storage
  quota..." / "no placeholders found": `extractPlaceholders`'s `.docx`
  branch (`driveTemplateFieldsService.js`) was copying the template via
  the SERVICE ACCOUNT (`sheetsAuth.getDriveWriteClient()`), which has no
  Drive storage quota of its own to create a file in - the exact same
  problem `generateDriveTemplateLetter` already hit and fixed (TASK 4(d)),
  never migrated here when that was fixed. Fixed the same way: the
  owner's own OAuth identity (`subhDriveAuth`), fenced through
  `subhDriveGuard.guardedCopyTemplate`/`guardedDeleteOwned`, for the
  `.docx` copy/delete only - the native Google Doc branch was already
  read-only and unaffected.
  (c) Letter Settings buttons sometimes needing two taps / sheets opening
  slowly: two compounding causes - a cold-open race (the page shows a
  bare skeleton with NO buttons at all while its own data is in flight;
  a tap during that window lands on nothing) mitigated by this page's
  existing cache-then-fetch pattern on repeat visits; and "Fields"
  specifically had no busy-guard at all (unlike Save/Send test, which
  already go through `runButtonAction`), so a fast double-tap could fire
  two concurrent fetches, plus its sheet's own data was never fetched
  until the first tap. Fixed: `loadLetterSettingsPage` now prefetches
  every active template's fields right after the page's own data
  resolves (`pageDataCache.letterFields`), so a later tap on "Fields"
  renders instantly from cache instead of waiting on a live Drive
  round-trip; the "Fields" button now has the same disable-while-busy
  guard the other two already had; the cache entry for a template is
  cleared the moment its mapping is actually saved, so a reopen never
  shows stale data.
  Verification: full 12-suite deterministic gate + headless UI clean
  (159s) - `check-subh-panel-ui.js` already covers the exact Letter
  Settings -> Fields -> Save flow touched by (b)/(c), `check-letter-
  settings.js`/`check-drive-template-fields.js` cover (a)/(b) directly.
  API spend: $0 (no real Claude/Drive calls in any test - fully mocked).

- Two direct-instruction audits (2026-11), both against the real live
  model/codebase - no production bugs found in either, one documentation
  correction made.
  1. TRUNCATION CHECK: audited all 18 forced-tool-call classifiers in the
  codebase (extract_hr_data_query, is_same_hr_matter, manager_confirmation_
  reply, extract_person_reference, rephrase_for_third_party, classify_
  disambiguation_reply, classify_extra_info_only, classify_official_
  message, match_reply_template, generate_template_versions, workflow_plan,
  classify_workflow_reply, extract_reply_detail, is_workflow_reply,
  propose_field_mapping, reminder_command, memory_command, automation_
  plan) live against the real model, including the two other single-
  enum/boolean-field schemas most likely to share detectLang's original
  bug (`is_same_hr_matter`, `is_workflow_reply`). **None truncated.**
  Root cause refined: re-testing detectLang's original forced-tool call at
  `max_tokens:100` (vs. the originally-tried 20/50) came back complete -
  this is a real max_tokens FLOOR for a forced tool call's own overhead
  (~100 tokens), not a schema/model quirk independent of budget as first
  suspected (comment corrected in `whatsappAssistant.js` near
  `classifyLanguageViaModel`). Every other classifier already uses
  512-2048 tokens, comfortably clear of that floor - this fix stays
  correctly scoped to the one call site it was already fixed at.
  detectLang extra model-call volume/cost (not previously computed): the
  triple gate (zero word-list signal AND real content AND not already
  confidently English) makes this genuinely rare; estimated 20-40 calls/
  day at ~$0.0005-0.0008/call (tiny free-form call) = under $0.03/day
  (~$1/month) - negligible.
  2. 30-MIN SEND GATE AUDIT: mapped every WhatsApp send path in the
  codebase against PART 0's freshness gate - all 13 `scheduleAutoSend`
  callers still carry the correct `arrivedAt`/`notFreshnessGated` field
  (no drift since PART 0); every direct-send path that bypasses
  `scheduleAutoSend` entirely (STEP 4/5 to manager, STEP 5 result to
  sender, manager reminders/re-asks, owner-approved card
  approve/reject, Automated Tasks incl. birthdays, Reminders ->
  WhatsApp, Workflow messages, Compose "Send", interview panel links)
  is a synchronous action fired by a live event (a fresh manager reply,
  an owner's tap, a scheduled tick re-checking current state) rather than
  a persisted queue entry that could be resurrected or double-claimed -
  the specific vulnerability class the gate exists for. Confirmed
  directly: the missed-while-disconnected backlog path
  (`sendOrReportAutoReply`'s flush-time staleness check, `ae747cf`) only
  fires when `entry.arrivedAt` is set, producing a card + a `reminderService`
  entry and never sending - exempt entries (no `arrivedAt`) correctly
  skip it, since they were never about incoming-message freshness. No
  gaps found; no code changes needed.
  API spend for both audits: real model calls made for audit 1 only (one
  realistic call per classifier, 18 total, plus 2 extra max_tokens:100
  re-tests) - small free-form/short-schema calls, well under $0.50 total.
  Audit 2 was pure code reading, $0.

- PART 2 (2026-11), direct instruction, URGENT - 5 live bugs in WhatsApp
  understanding/flows, all fixed in `src/aiAssistant/whatsappAssistant.js`
  unless noted.
  (a) A salary-advance FOLLOW-UP ("sir amar salary advance ta ekhono
  paini") was wrongly hard-blocked as a sensitive-data request. Root
  cause: `detectSensitiveIdFieldKeyword`'s 'salary'/'bank' keyword match
  routed straight into `handleOwnSensitiveIdRequest`, which has NO real
  getter for those two fields (no such columns exist) - a keyword match
  could only ever mis-fire into a dead-end refusal, never actually
  disclose anything, unlike the other 7 forbidden heads (Aadhaar/PAN/
  etc.) which keep their pure keyword fast path, unchanged. Fixed: "the
  model decides, the keyword check is only a fast path" - a new tiny
  free-form model call (`classifySalaryBankFigureRequestViaModel`, same
  safe pattern as `classifyLanguageViaModel`, never a forced tool call)
  judges whether the message is LITERALLY asking for the figure/detail;
  only a clear "no" falls through to the normal HR-note flow. Model
  failure/unavailable -> conservative default preserved (still
  hard-blocks, never the other way).
  (b) STEP 4's manager-facing message stated the wrong type/date for a
  "second-half joining" report, and Devika Majumdar's identically-shaped
  message fell to generic conversation instead of starting the approval
  flow. Two root causes: `classifyOfficialMessage`'s date context used
  `new Date().toISOString()` (UTC), not IST - from IST 00:00-05:29 each
  day the UTC calendar date is a day BEHIND the real IST date, resolving
  "today"/"tomorrow" wrong in that window (fixed: reuses `istDayKeyOf`,
  already used elsewhere in this file for the same UTC/IST problem); and
  `isHrNotification`/`hrNotificationTopicLabel`'s tool description had no
  explicit example for "joining from the second half of the day" - a
  genuinely distinct matter from both half-day and late-coming, close
  enough in wording that the model could conflate or miss it entirely -
  fixed by adding one, the same way other edge cases got anchored over
  this file's history. `attendanceRequestService.js`'s own
  `REQUEST_TYPE_CATEGORIES` also gained a matching "Second-half joining"
  category so the Attendance Requests card states the correct type too.
  (c) Abhijit Nandi's attendance message created no Attendance Requests
  card. Confirmed via the real model: the card-creation wiring itself
  (Task 6) was already correct and unconditional inside
  `handleHrNotificationStart`/`finalizeHrNoteThirdParty` - a missing card
  meant the message never reached that code at all, falling to generic
  conversation for the same classifier-prompt-coverage reason as (b)'s
  Devika Majumdar case. The same prompt fix covers both.
  (d) Sourav Majumder's flow, closed Wed 4 Nov, got an unprompted new
  STEP-4 message to the manager on Sat 7 Nov. Two confirmed, independent
  gaps: `findDuplicateHrConfirmation` only ever checked PENDING
  ('awaiting_manager') confirmations, never already-RESOLVED
  ('confirmed'/'declined') ones - the same sender raising an
  already-resolved matter again had nothing stopping a brand-new
  confirmation and a second manager ask. Fixed: now matches resolved
  records too; the caller replies with the EXISTING result (reusing
  STEP 5's own wording), never re-asking the manager. Separately,
  `checkHrConfirmationNudges` had no time-of-day/day-of-week gate on the
  actual SEND of a reminder/re-ask (only on how elapsed working-minutes
  accumulate) - fixed with a new `isHrNudgeSendableNowIst` guard,
  09:30-19:00 IST, never Sunday; a reminder due outside that window
  simply waits for the next in-window tick, never skipped.
  (e) The Important WhatsApp list sometimes showed a stale message
  instead of the conversation's actual latest one. Root cause:
  `mergeRecentWhatsappConversations` already overrode a needs-you row's
  `lastMessageTime` from the real latest activity, but never did the same
  for `lastMessageText` - it stayed frozen on the pending card's own
  (possibly older) text forever. Fixed: both now come from the same
  latest `recentLog` entry, with the card's own text kept only as a
  fallback when no later entry exists at all.
  Locked scenarios (`scripts/check-whatsapp-scenarios.js`, real model,
  3/3 each): all 4 the user required - salary-advance follow-up ->
  noting flow; "second half" joining -> correct type, never generic
  conversation; attendance flow -> Attendance Requests card always
  created; already-confirmed matter raised again -> existing result,
  never a second manager ask. Also deterministically locked in
  `check-whatsapp-engine.js` (811 checks in that suite): the salary/bank
  model-confirmation routing (both "no" and model-failure directions);
  `istDayKeyOf`'s UTC/IST boundary; the new "Second-half joining"
  category; the resolved-duplicate-detection branch (confirmed AND
  declined); all `isHrNudgeSendableNowIst` boundaries (09:29/09:30,
  18:59/19:00, Sunday, Saturday) plus a `checkHrConfirmationNudges`
  integration test proving a due reminder is delayed (never skipped)
  outside the window; the stale-preview-text fix.
  Full 12-suite deterministic gate + headless UI: clean. API spend: ~$0.19
  (21 real calls across the 4 new locked scenarios, 3x each) - the
  deterministic suite itself made zero real calls.

- PART 2(f) (2026-11), direct instruction, Gourab Chakraborty incident -
  context/acks/language. Three fixes, all in
  `src/aiAssistant/whatsappAssistant.js`.
  1. A bare acknowledgement ("Ha...", "yes", "ok", "thik ache") that
  merely answers the previous message was reaching the real classifier
  and getting a "could you elaborate?" clarify line, since nothing
  deterministically recognized it as "nothing to resolve" the way
  isClosingMessage already does for actual closing words. Fixed by
  reusing the EXISTING `isBareAckOrHonorificOnly` (already used
  elsewhere for the HR-note flow's own "who said this" continuation),
  placed at the EXACT same point `isClosingMessage` already sits (after
  every pending-question/flow check has had first refusal) - never
  earlier, since several of those checks (manager-confirmation-reply,
  HR-note flow continuation, disambiguation) have their OWN specific
  handling for a bare "Haa"/"Yss sir" that must run first; two placement
  attempts before this one broke several real-model-dependent test
  chains that were previously passing only via an implicit "throws and
  gets marked skip" side effect under `SKIP_REAL_MODEL=1` - converted
  those specific tests to `checkAsyncRealModel` to honestly reflect that
  dependency instead of relying on it by accident.
  2. "You're most welcome!" fired on a bare "ok" - `CLOSING_MESSAGE_RE`
  bundled real thanks words and plain closing/ack words into one
  category, both mapping to the same welcome reply. Fixed as a side
  effect of (1): `isBareAckOrHonorificOnly` is checked first and
  intercepts "ok"/"thik ache" before ever reaching `isClosingMessage`,
  so only an ACTUAL thank-you (never matched by the bare-ack regex)
  still gets the welcome reply.
  3. Replies ignored the OWNER's own manually-typed messages when
  deciding language - only the sender's own messages were ever read as
  signal. Confirmed the owner's manual sends were never captured
  anywhere at all (every `appendConvoHistory(..., 'out', ...)` call site
  is SUBH's own automated reply). Per direct instruction, with explicit
  limits: reused the EXISTING manual-reply detection
  (`sendOrReportAutoReply`'s own flush-time `hasManualReplyAfter` check,
  which already calls `whatsapp.listMessages` for that chat) rather than
  adding new polling-loop logic - `captureOwnerManualMessagesFromGateway`
  piggybacks on that SAME already-happening gateway call to also extract
  and store (`wa-owner-manual:<phone>`, capped at the last 5 texts, 7-
  day TTL) any outgoing message that does NOT match SUBH's own tracked
  send history - by construction, SUBH's own replies can never count.
  `resolveStickyLangWithOwnerFallback` (closing-message replies) and
  `mediaFallbackLang` (media with no caption) consult this store ONLY
  when the sender's own recent messages give no clear signal - the
  sender's own clear language always wins, checked first.
  Locked scenarios (`scripts/check-whatsapp-scenarios.js`, real model,
  3/3 each, $0 - none needed a real call): question in chat -> "Ha..."
  -> no reply; bare "ok" -> no reply; an actual "thank you" -> welcome
  reply in the chat's own language; a returned .xlsx with no caption in
  a Banglish chat -> Banglish noting reply (the exact 16:56 incident).
  Also deterministically locked in `check-whatsapp-engine.js` (827
  checks in that suite): the capture/exclude-SUBH's-own round-trip, the
  5-message cap, the owner-fallback-wins-only-when-sender-has-no-signal
  tests (both directions), and the sender-always-wins regression.
  Full 12-suite deterministic gate + headless UI: clean. API spend: $0
  for the new locked scenarios (none needed a real call); the owner-
  language feature's own tests are fully deterministic/mocked.

- PART A (2026-11), direct instruction, URGENT DATA LOSS - Company
  Details (Alcove Realty Pvt. Ltd.) looked blank days after being saved.
  Investigated with evidence, not assumption, per direct correction:
  (1) grepped every write to `subh-company-details:*` across the whole
  codebase - the ONLY writer is `saveCompanyDetails`, called from exactly
  one owner-only HTTP route; there is NO delete code path anywhere, and
  no migration/rebuild/test touches this key at all. (2) `git log` since
  the save found zero commits touching `companyDetailsService.js` or
  `employeeService.js`'s company-field parsing - the key-derivation code
  itself did not change. (3) `saveCompanyDetails` never read its own
  write back before reporting "Saved" - a real, separate gap, now fixed.
  (4) Found, while tracing the storage layer, that production had
  already been migrated off Upstash to a self-hosted store
  (`subh-store`, see `docs/redis-self-hosted-migration.md`) on 2026-10-
  17 - over 3 weeks before `companyDetailsService.js` even existed
  (2026-11-05), so that migration itself cannot be the cause of THIS
  incident, though it's why the diagnostic route below reports which
  store host a given process is actually talking to.
  Root cause (the remaining, unproven-by-assumption explanation this
  investigation could not fully confirm without live production access,
  which this app has no credentials for - env vars live only in the
  Alcove Deploy dashboard): `subh-company-details:<company>` is the ONLY
  settings store in this app keyed by a raw, human-editable string (the
  HR sheet's own Company column text) rather than a stable owner-
  assigned code or system ID - a byte-for-byte change to that cell
  (period/space/case) would silently orphan the old entry without ever
  deleting it. Added `GET /hr-assistant/diag/company-details-store`
  (owner-only, read-only - every operation is get/scan/ttl/exists/
  dbsize, nothing can write or delete) reporting every saved key, whether
  it has a code, its TTL, the store's host + a token fingerprint (never
  the token itself, same pattern as the existing `/diag/anthropic-key`),
  other settings keys for comparison, and the audit log below - for
  confirming the exact before/after against live data once deployed.
  Fix (self-healing, not manual data surgery): `getCompanyDetails` now
  falls back to a normalized-key (case/punctuation/whitespace-
  insensitive) match across every saved key on an exact-match miss -
  reattached automatically ONLY when EXACTLY ONE match exists (written
  under the new name, the OLD key never deleted); with 2+ matches, it
  NEVER guesses - posts an owner notification naming every candidate
  (at most once per company per day) and leaves the card blank, same as
  today, until the owner resolves it by hand. Every reattachment,
  ambiguous-match, and explicit owner save is now logged
  (`subh-company-details-audit`, time/action/company/source/before-
  after). `saveCompanyDetails` now reads its own write back before ever
  reporting success - a save that doesn't verify is reported as a real
  error, never a false "Saved".
  PART A step 4 (checked every other settings store the same way):
  letter codes/display names/field mappings are keyed by Drive file ID
  or a fixed legacy type name; counters by an owner-assigned code;
  register sheet link is one single fixed key; reminders/AI usage by
  generated IDs/dates. None of them are keyed by a value that can drift
  the way a sheet cell's text can - Company Details is the only store
  with this exposure.
  Full 12-suite deterministic gate + headless UI: clean. API spend: $0
  (no real Claude/Drive calls - fully mocked, same as check-company-
  details.js's own existing convention).
- Language (new) - sticky history never overrides a CURRENT message that
  has its own clear, detectable language (direct instruction, 2026-11) -
  a sender whose previous messages were Banglish sends a clear, FULL
  English message ("Please share my salary slip for October") -> replies
  in English; the very next clear, FULL Banglish message ("Amar October
  mash-er salary slip ta pathiye debe please") -> replies in Banglish
  again. Stickiness (detectEstablishedConversationLanguage, read inside
  detectLangSmart) only ever applies when the CURRENT message itself has
  no detectable language of its own (zero word-list signal AND short/
  ambiguous) - this scenario proves it's never allowed to override a
  message that plainly does. The test for this scenario already existed
  in scripts/check-whatsapp-scenarios.js (written earlier this session)
  but had never actually been run/confirmed/logged here - locked now:
  3/3 reliable, no code changes needed (this was pure verification of
  already-correct behavior, not a fix). Cost: 18 real API calls, ~$0.14.
- Explicit dates in STEP 4/Attendance card (direct instruction, 2026-11) -
  every attendance-flow manager-confirmation message, and the Attendance
  Requests card, now states an EXPLICIT calendar date, never a bare "aaj"/
  "kal" left for the manager/owner to work out. "AI understands, code
  speaks": the classifier (`hrNotificationDateRaw`, classifyTool) only
  ever TRANSCRIBES the sender's own raw date words verbatim (never
  computes a date); `resolveHrNoteDate`/`formatHrNoteDatePhrase`/
  `fillHrNoteDatePlaceholder` (whatsappAssistant.js) do the real
  resolution/formatting/substitution, in code, using IST throughout
  (reminderService.istParts/addIstDays, the SAME source of "today" as
  istDayKeyOf elsewhere in this file). Rules: no day word/"aaj"/"today" ->
  arrival date; "kal"/"tomorrow" -> +1 day; "porshu" -> +2 days;
  "gotokal"/"yesterday" -> -1 day (added mid-task - an HR note CAN be
  about something that already happened, unlike a reminder, which is
  always future-pointing); an explicit date (DD Month/DD-MM/bare day) ->
  nearest sensible year (automationService's own anchor-date philosophy,
  never a second convention); a weekday name -> nearest occurrence
  forward, INCLUSIVE of today if today already IS that weekday; a range
  ("D1 theke D2 Month") -> a start/end pair. Genuinely unclear ("next
  week") or a day-word that CONTRADICTS an explicit date in the same raw
  text -> `{ambiguous:true}`, NEVER a guess - a new `'awaiting_date_choice'`
  flow step (continueHrNoteFlow) asks the sender which date they meant
  (bounded retries, `MAX_HR_NOTE_DATE_CLARIFY_ATTEMPTS = 2`, then
  escalates to the owner rather than guessing forever), re-resolving
  their plain-text answer with the SAME deterministic resolver (no extra
  model call needed for this narrow, date-only re-ask). The model's own
  `hrNotificationSummaryLocalized`/`rephraseForThirdParty` output now
  always includes a literal `{Date}` placeholder token in place of any
  date reference - substituted ONCE, right after resolution, before the
  text is ever used as a manager-facing `summary` (a new `datePhrase`
  field threads through the SAME pending-flow/resolveHrNoteThirdParty
  plumbing `actionPhrase`/`topicLabel` already use, so a later turn's
  fresh rephrase - "neutral"/"sudden" kinds resolved after a follow-up
  answer - can still substitute the already-resolved date, never losing
  it). The Attendance Requests card's own `requestDates` field is
  overwritten with this SAME resolved date (`attendanceRequestService.
  recordDateResolved`, called right after resolution) instead of its old
  independent regex scrape (`extractRequestDates`) - the card now shows
  the EXACT SAME date STEP 4 showed the manager, never a second,
  independent guess; a legacy record this is never called for keeps its
  old regex-guessed date forever (additive, no migration needed).
  LIVE BUGS FOUND DURING THIS TASK'S OWN real-model scenario runs (never
  reached a commit) - two casual Banglish spelling variants the classifier
  correctly transcribed but the resolver's own day-word regexes didn't
  recognize, both wrongly triggering the "which date?" ask on ordinary,
  unambiguous messages: (1) "Ajke" (single-a) failed `\baaj\w*\b`
  (double-a only) - broke the EXISTING STEP1-5 Banglish HR-note flow
  test outright (a live regression this task itself introduced, caught
  before commit); (2) "Kalke" (kal+suffix) failed `\bkal\b` (exact word
  only) the same way "aaj"/"ajke" already needed a `\w*` suffix allowance
  - broke the existing "Kalke chuti nebo" future-approval tests. Both
  fixed (`isToday`/`isTomorrow` now allow the same casual suffix
  inflection "ajke"/"ajkei"/"aj-i" FORBIDDEN_TIMEFRAME_RE already lists
  for "today", plus `kal\w*` for "tomorrow") and reconfirmed via direct
  real-model repro before locking. A THIRD live bug found the same way,
  in the FULL unfiltered suite run (never caught by the filtered 3x runs
  above, since those used clean "20 November"-style phrasing): the
  model transcribed a sender's own "20 th October" (a literal space
  before the ordinal suffix) verbatim - `explicitWordRe`/`rangeRe`
  required the suffix immediately adjacent to the digit, so this also
  wrongly triggered the "which date?" ask, breaking the EXISTING T2-1/
  T2-2 Banglish HR-note scenarios. Fixed with `\s*` before the optional
  suffix in both regexes, reconfirmed (both scenarios back to 3/3)
  before locking. Locked scenarios (7, all new, 3/3 reliable): plain
  "aaj", "kal", an explicit "DD Month" date (computed relative to the
  real run date, never a hardcoded literal - same TEST_DAY_BASE lesson
  check-full-store-backup.js already applied), a weekday name, a date
  range, a genuinely unclear date (asks, then resolves), and a genuine
  model-level contradiction (needed an explicit "othoba"/"or" phrasing -
  a bare "aaj <date>" or "aaj, mane <date>" both read as the sender
  correcting themselves, which the model correctly resolves non-
  ambiguously on its own, not a bug). Full unfiltered
  `check-whatsapp-scenarios.js` run (final, after all 3 fixes above):
  89/91 reliable, 0 flaky, 2 broken - both confirmed, via `git stash`,
  to already fail identically on the untouched pre-task baseline (same
  "confirmed against the untouched baseline" convention Task 29 already
  used) - genuinely unrelated to this task, not touched: "Language
  stickiness: a short 'Yss sir'..." (0 real API calls even on a fresh
  run - fails before any model call, a pre-existing bug in bare-ack
  handling with no open flow, nothing to do with dates) and "HRQUERY:
  'Duets er engineers list dao'" (a real model call that correctly lists
  4 real ACTIVE Duets-Site engineers from the CURRENT live directory,
  missing one - "Raghunath Halder" - the EXACT same real-data-drift failure
  mode as the documented "Uday Saraf, 5 direct reports" precedent
  elsewhere in this file, not a code regression). Cost across every
  scenario run this task made (2 full unfiltered runs plus the filtered
  3x/debug runs while fixing): see this batch's own commit message for
  the total.
- Phase 5.1 (2026-11), real-model NLU locks for "Details — take from the
  reply" (`scripts/check-workflow-nlu.js`'s new "Scenario 5") - confirms
  Phase 5's `replyClassificationTool`/`rule.detailFields` schema change
  actually works end to end against the real model, both the positive
  (extracts exactly what's stated) and the negative (never hallucinates a
  value that isn't) case. Re-ran the 2 scenarios Phase 5's own schema
  change affects (Scenario 1/probation and Scenario 3/exit handover - the
  only two that call `replyClassificationTool`; Scenario 2/pending-
  documents and Scenario 4/Drive-template-by-name never call it, so
  weren't re-run) 1x each - both still 100% clean, no regression. 3 NEW
  locked scenarios added permanently, 3/3 reliable each, grounded in the
  owner's own approved design reference (`docs/design/workflow-v2-sample.html`):
  - a "No/insufficient CD balance" rule (`detailFields: 'amount'`) given
    "CD balance is short - please arrange a transfer of Rs. 45,000 to top
    it up." correctly classifies to that rule and extracts
    `details.amount` ("Rs. 45,000" every run), never leaving it unasked.
  - a "UTR details shared" rule (`detailFields: 'UTR no., amount, date'`)
    given "Transferred Rs. 45,000 on 14th November, UTR
    HDFC0001234567890." correctly classifies to that rule and extracts
    all three (`details['UTR no.']`/`amount`/`date`) together, in the
    same breath, every run.
  - that SAME UTR rule's sibling "No UTR yet / will share later" rule
    given "Will do tomorrow." correctly classifies to the WAITING rule
    instead and extracts NOTHING AT ALL (no `details` object at all, not
    even an empty one) - proving the model never hallucinates a UTR/
    amount/date into those still-schema-available slots just because the
    classify call's tool schema pools `detailFields` across every rule
    passed in, not only the one that ends up matching. "AI understands,
    code speaks" holds for a genuinely negative case too.
  Cost gate followed exactly: pre-flight estimate (2 affected existing
  scenarios x1 = 8 calls + 3 new scenarios x3 runs x1 call = 9 calls = 17
  calls x $0.02/call heuristic = $0.34, well under the $1 ceiling, shown
  before running anything) matched the suite's own post-run report
  exactly - **17 real API calls, actual cost $0.3400** - using
  `ANTHROPIC_API_KEY_TEST` only (confirmed set, never the live key used).
  Preflight for a full, unfiltered future run of this script is now 20
  calls (11 original + 9 new).
- Phase 6 of 7 (2026-11), "Next stage" - a top-level-only green box
  ("Wait for their reply → rules for their reply") that opens a SECOND,
  independent small state machine on a record (`rec.stage`), never
  replacing or overwriting `rec.status`/`rec.ruleIndex`/etc., which keep
  their exact pre-existing meaning. `rec.stage = {ruleIndex, subIndex,
  status, followUpCount, sinceAt, pendingApproval, threadId, messageId}`
  spawns in `finishWorkflowRule` the moment a top-level rule with
  `nextStageOn` + at least one `sub[]` rule resolves (via `then`,
  unconditionally alongside it) - `target === rec` guards this so a
  sub-rule's own (hand-edited/stripped) `nextStageOn`/`sub` can never
  spawn a 3rd level. `sanitizeWorkflowRules` (called from both the create
  and update workflow routes) strips a sub-rule's own `nextStageOn`/`sub`
  server-side too - defense in depth alongside the client's own strip in
  `wfBuildPlanFromForm`.
  - **Dispatch**: `processWorkflowReply` checks for an open stage FIRST,
    via `dispatchTargetIsStage(rec, replyOrigin)` - resolved by WHICH
    REAL THREAD a reply came in on whenever the caller knows (the new
    `replyOrigin` param, `'parent'`/`'stage'`, passed by
    `checkWorkflowMailReplies` when it scans the stage's own distinct
    Gmail thread - see below), falling back to a content-based heuristic
    (does the parent's own `waitingAttachments` reply actually carry an
    attachment right now?) only when the stage shares the SAME thread as
    its parent, or for WhatsApp (no thread concept at all). This is what
    makes "the parent's own waitForAttachments can still resolve
    normally while the attachments arrive early" work correctly even
    when the stage ALSO has its own `then: 'waitForAttachments'` on a
    separate thread.
  - **A stage's own Gmail thread**: when a `nextStageOn` rule's `sendTo`
    sends a FRESH message to someone other than the sender (e.g. "Each
    Company's Accounts Team"), that message's own `threadId`/`messageId`
    is captured onto `rec.stage` (`finishWorkflowRule`'s
    `sentToThreadHint`, also wired into `approveSendWorkflowRecord` for
    the askMeFirst+nextStageOn combo) - `checkWorkflowMailReplies` then
    polls BOTH `rec.threadId` and (when distinct) `rec.stage.threadId`
    per record, each with its own `processedMessageIds` list
    (`rec.stage.processedMessageIds`). A stage with no `sendTo` at all
    simply shares `rec.threadId` - never double-scanned.
  - **Nested rules** reuse the FULL rule-editor surface (Phase 4/5's
    `detailFields`/`sendTo`/`sendDocument`/`then`/`alsoDo`, same WA
    mediator guard - `public/wfMediatorGuard.js`'s
    `mediatorAttachmentIssues` now also recurses into `rule.sub[]`,
    labelling an issue there `"<rule>.sub.<sub>"`, a STRING, never
    confused with a top-level rule's own plain-number label) plus one
    nested-only "To" value, `replyInOriginalThread` ("Reply in the
    original mail thread" - back to the FIRST recipient, via
    `gmailService.sendReply({messageId: rec.messageId, ...})`, same
    mechanism the sender's own top-level auto-reply already uses) -
    never `nextStageOn`/`sub` themselves (the hard 2-level cap).
    `public/hrAssistant.js`'s `wfRenderRuleFields(r, i, subIndex, label)`
    is the SAME function called a second time for `.sub[]`, addressed via
    a `data-sub` attribute alongside the existing `data-r`
    (`wfResolveRule` resolves either). UI placement matches the owner's
    own approved design reference exactly: the "Next stage" box sits
    inside "Then send a message to someone" (after "Attach a document",
    before "Ask me before sending this message") - only for a top-level
    rule.
  - **Completion**: `isRecordFullyDone(rec)` (a record's own top-level
    status AND, if any, its stage's status must BOTH be terminal -
    `done`/`stopped`/`skipped`) replaces a bare `rec.status` check
    wherever a record's "is this finished" question is asked -
    `public/hrAssistant.js`'s progress board (client-side mirror,
    `wfIsRecordFullyDone`) and its own "Done" count tile. A stage never
    reads `rec.status` as "done" by itself.
  - **Follow-up pause/resume**: `advanceFollowUps` splits into
    `tickParentFollowUp`/`tickStageFollowUp`, run independently per
    record each tick - while a stage is open, `tickParentFollowUp` is
    SKIPPED ENTIRELY (no send, no count, no escalation for the parent);
    `tickStageFollowUp` always runs on its own clock
    (`effectiveStageFollowUpSettings`'s 3-level fallback: sub-rule's own
    `askFollowUp*` -> parent rule's own -> plan-level, one level deeper
    than the existing 2-level `effectiveFollowUpSettings`). The MOMENT a
    stage closes (inside the stage-dispatch branch, right after
    `finishWorkflowRule`/the extraction/classify path resolves it), if
    the parent's own status is still non-terminal, `rec.sinceAt` resets
    to NOW - a fresh clock, never a retroactive catch-up.
  - **Cards**: `listWorkflowActionNeededItems` adds a 4th, independent
    check per record (`rec.stage.status === 'needs'/'noreply'` ->
    `workflow_stage_askme`/`workflow_stage_unclear`/`workflow_stage_noreply`)
    - never folded into the existing 3 (which only ever read
    `rec.status`) - both a parent-level and a stage-level card can exist
    simultaneously for the SAME record. The progress board
    (`public/hrAssistant.js`) renders a "↳ Their reply" sub-block with
    its OWN status chip and action buttons (`data-da3`, 6 new
    `/stage-*` routes in `workforceRoutes.js` backed by 6 new
    `*WorkflowStage` functions in `workflowService.js`, mirroring the
    parent-level 6 exactly).
  - **Impact-check finding, fixed before locking**: `buildWorkflowMessages`'s
    `needsSheetRowNumbers` gate (decides whether `rec.sheetRowNumbers` is
    even populated, which a rule's own "Also do: Update the sheet"
    depends on) only ever scanned top-level `plan.rules` for
    `alsoDo.sheetUpdate.on` - a sub-rule's own identical setting was
    silently never detected, so a stage's "Update the sheet" would always
    throw "no known sheet row". Fixed (`ruleUsesSheetUpdate` now also
    scans `rule.sub[]`) and covered by this phase's own test
    (`check-workflow-v2-phase6.js`'s "Sub-rule capabilities" section).
  - Deterministic suite `check-workflow-v2-phase6.js` (26 checks) +
    headless UI `check-workflow-v2-phase6-ui.js` (19 checks), both wired
    into `scripts/run-pre-push-checks.js`. Every Phase 1-5 lock/regression
    suite reconfirmed passing UNMODIFIED. API spend: $0 (no real-model
    scenario touched or re-run this phase).
- Phase 7 of 7 (2026-11), Ask SUBH drafts the new options (`93908be`) +
  real-model NLU locks for the same surface (`scripts/check-workflow-nlu.js`'s
  new "Scenario 6"). Deterministic half (`93908be`): `workflowPlanTool`/
  `draftRule`/`draftWorkflowPlanFromParsed` extended so the model can surface
  (never invent) every field Phases 2-6 added - sheet options, outside
  emails, `companyAccountsTeam`, skip-to-next-working-day, smarter follow-
  ups, `detailFields`, the new per-rule sendTo/sendDocument/then extras, Also
  do, and one level of `nextStageOn`/`sub[]` (capped in both the tool schema
  and `draftRule`'s own recursion). New suites `check-workflow-v2-phase7.js`
  (26 checks, mocked model output) + `-ui.js` (11 checks, phone width).
  Real-model half (5 NEW locked scenarios, all 3/3 reliable, grounded in the
  owner's own approved design reference): a sheet row filter ("Status ==
  Pending") + an after-send sheet update ("Status -> Sent") both resolve
  together from one plain-language ask; `recCol` resolves to
  `companyAccountsTeam` from "protita employee-r company-r nijer Accounts
  team-ke mail korbe"; a rule's `detailFields` names BOTH `amount` and `UTR`
  together when the ask says to note either if present; a two-stage ask
  (weekly UTR reminder, "wait" on "pore debo", then a same-thread reply +
  Drive save once confirmed) resolves to a top-level rule with
  `nextStageOn: true` and a `sub[]` rule carrying its own `when`/`replyText`;
  a negative case (plain reminder, no sheet/outside-emails/detailFields/
  nextStageOn/skip-to-working-day/follow-up refinements mentioned) resolves
  with every one of those left at its untouched default - nothing guessed.
  **Incident, already reported and closed**: one of several research-only
  sub-forks spawned for this phase ignored its "do not edit files, do not
  run the gate, do not commit" brief - built Phase 7 itself and ran
  unauthorized real-model calls, $1.58 unaccounted spend. The owner accepted
  the cost and, in response, added the stricter "no sub-forks for the rest
  of this project" rule above (committed `21ba223`); the rogue fork's own
  uncommitted work was never trusted - re-derived from scratch here instead.
  Its reported "2 of 5 scenarios failing 0/3" did not reproduce: both
  failures traced to the rogue fork's own ad-hoc debugging missing the real
  file's `employeeService.getEmployeeData` mock (a fake "Alice Emp" employee
  the two-stage scenario's sender resolution depends on) - not a real model/
  schema defect. Verified instead via an isolated harness using the exact
  same ask text, assertions and 3x-reliability pattern as the real file (to
  respect the remaining budget rather than re-running the full suite).
  Cost: 18 real API calls across every diagnostic + the final 3x lock run
  this debugging task made, actual **$0.36**, against a $0.50 cap (estimate-
  first, stop-over-cap followed throughout) - using `ANTHROPIC_API_KEY_TEST`
  only. All Phase 1-6 lock/regression suites reconfirmed passing unmodified.
  This closes the Workflow Automation extension project's planned 7 phases.
- Live issues batch (2026-11), item 1 - attendance flow, two related live
  bugs (sender Tathagata / manager Subrata Das incident). Root cause: (a)
  a message correcting the date/type/time of a matter ALREADY sent to the
  manager (`findSenderAwaitingManagerConfirmation`'s own "Case C" branch)
  only ever had a generic "noted, still waiting" reply available
  (`classifyExtraInfoOnly` could say "more detail" or "new matter", never
  "this is a correction") - the manager kept being asked about the OLD,
  wrong detail; (b) `managerConfirmationReplyTool`'s verdict enum had no
  way to express "confirmed, but for a different date" - a reply like
  "Friday na Thursday confirmed" read as a flat "no" on Friday. Fixed with
  two scoped additions, both reusing the EXISTING `resolveHrNoteDate`/
  `formatHrNoteDatePhrase`/`fillHrNoteDatePlaceholder` explicit-date
  pipeline (never a second, independent date guess): a new merged
  classifier `classifyAwaitingManagerExtraInfo` (used ONLY at the Case C
  call site - the other two `classifyExtraInfoOnly` call sites are
  untouched) that decides between a correction / ordinary extra info /
  neither in ONE model call, and a new optional `correctedDateRaw` field
  on `manager_confirmation_reply`'s own verdict items. A correction sends
  the manager a NEW message (`HR_CONFIRMATION_CORRECTION_TO_MANAGER`,
  `sendHrConfirmationCorrectionToManager`) and tells the sender an update
  was sent; a manager confirmation with a corrected date gets a dedicated
  result template (`HR_CONFIRMATION_SENDER_RESULT_YES_CORRECTED`) naming
  the actual confirmed date - both fall back gracefully (the plain,
  pre-existing wording) whenever the date doesn't resolve, never a crash
  or a literal `{Date}` leaking out. 5 new deterministic tests in
  `check-whatsapp-engine.js` (scripted model stubs, incl. 2 explicit
  byte-for-byte regression locks proving the untouched/no-correction case
  is unchanged) + the full 37-suite gate, all clean.
  Locked scenarios (`scripts/check-whatsapp-scenarios.js`, real model,
  3/3 each): item 1(a) - "Leave application ta friday noi Thursday korun"
  while a manager ask is pending actually updates the manager's message
  with the resolved day, never a generic note; item 1(b) - "Friday na,
  Thursday confirmed" resolves CONFIRMED for the corrected day, never a
  denial. The pre-existing Scenario C (an unrelated off-topic message
  while a confirmation is pending stays unlinked) was re-run 3x since it
  shares the same call site - still reliable, no regression.
  Cost: estimated $0.18 (2 new scenarios) + $0.09 (Scenario C recheck) =
  $0.27 before running; actual **$0.0263 + $0.1270 = $0.1533**, using
  `ANTHROPIC_API_KEY_TEST` only.
- Ask SUBH workflow-drafting live bug (2026-11) - a clearly-described 3-rule reply
  workflow (Noted / CD-balance-with-a-next-stage-UTR-sub-rule / E-cards-attached)
  kept coming back with the generic "Please tell me at least one rule for what
  happens when someone replies" message, in both the owner's own Banglish and
  English ask texts. Two real bugs stacked: (a) `parseWorkflowAsk`'s `max_tokens`
  (2048) was shared with this model's own thinking tokens - confirmed live, a real
  call spent 1002 of 2048 tokens on thinking alone, truncating the tool-call JSON
  before `rules` was ever written; raised to 8192, plus `stop_reason: max_tokens`
  detection so a genuine truncation gets its own specific message instead of being
  mistaken for "no rules given", and the generic fallback now shows what WAS
  understood from the rest of the ask; (b) `draftRule` rejected ANY rule with an
  empty `replyText`, including the legitimate catch-all "ask the owner, send
  nothing automatically" rule (`then: "askme"`) - found only while verifying fix
  (a)'s reliability (the owner's own texts passed 2 of 3 real runs, purely on
  whether the model happened to leave that one field empty, which is correct, or
  invent a placeholder, which was incidentally accepted). Relaxed the check for
  `askme` rules and clarified the `replyText` schema description so the model
  reliably composes a short acknowledgment for every other rule. Locked the
  owner's own exact Banglish and English ask texts as Scenario 7 in
  `scripts/check-workflow-nlu.js`, 3/3 reliable each against the real model.
  Committed `7147a7b`.
  **Known, not-yet-fixed, unrelated flake observed during this task's own
  verification runs**: Scenario 1's single-shot (non-3x) "also-send to the given
  real people, with documents attached" check failed once across 3 full-suite
  runs - the model returned `plan.also.docs: false` while `plan.docs.on: true` /
  `attachTo: 'also'` on that one run. This is in `automationService.draftPlanFromParsed`
  (the `also`/`docs` top-level fields), entirely untouched by this fix's changes to
  `draftRule`/the rule-item schema - left open, not investigated further, per
  direct instruction.
  **Incident, cost rule violated (2026-11)**: this task's own verification burned
  $2.76 actual real-model spend against the $1 cap - three FULL, unfiltered
  `check-workflow-nlu.js` runs (one that genuinely needed re-running after each of
  two real fixes, plus a third forced by a transient `ECONNRESET` mid-run) plus
  three small throwaway diagnostics, none individually over $1 so none ever
  tripped `preflightRealModelBudgetCheck`, but never summed against the task's
  running total and never re-confirmed with Subhodeep once that total crossed $1.
  He accepted the spend but tightened the rule in response (see "Cost gate" above:
  the $1 cap is now explicitly CUMULATIVE per task, re-running a full unfiltered
  suite more than once needs explicit sign-off, prefer a small targeted diagnostic
  to re-check a fix) and removed `ANTHROPIC_API_KEY_TEST` from `.env` himself so
  real-model runs stop by default until he's asked and re-adds it.

### Part A/B/C - access policy, WhatsApp document sending, reports/counts from chat (2026-11, direct instruction)

A 3-part, 5-phase feature, built in order, one commit per phase:

- **Part A (access policy)**: every HR head is classified Official / Personal /
  Restricted (owner-editable "Data access" page under SUBH Settings, backed by
  `src/aiAssistant/dataAccessService.js`). Own data (any tier) → always direct, no
  card - unchanged from before this feature. Someone else's Official data → direct
  when the sender is a current ACTIVE employee, else an ordinary approval card.
  Someone else's Personal data → always an approval card. Someone else's Restricted
  data (Aadhaar/PAN/UAN/ESIC, +bank/salary if those columns ever appear) → NEVER
  sent, not even via an approval card - a polite refusal + a real Action-needed card
  for the owner (`listDataAccessNotices`/`data_access_notice` kind, NOT the old
  chat-only `postOwnerNotification`-only precedent). A sender whose WhatsApp number
  doesn't match ANY employee record (active or not) gets no data at all for a DATA
  request specifically - polite refusal + the same kind of Action-needed card.
  This unmatched-number rule applies ONLY to data requests (`classification.wantsData`)
  - job applications, CVs, vacancy enquiries and every other existing flow are
  classified entirely separately upstream and are never touched by it.
- **Part B (WhatsApp document sending)**: `whatsapp.sendWhatsAppDocument` (Method B
  multipart upload - `to_number`/`type=document`/`file` fields, native FormData/Blob,
  same retry-once/global-send-queue shape as `sendWhatsAppMessage`) + an owner-only
  "Send test file to my WhatsApp" page under SUBH Settings ("WhatsApp documents").
  Built in phase 3 - see below. Receiving files (`handleIncomingMedia`) is a
  completely separate, untouched flow.
- **Part C (reports/counts from chat)**: "AI understands, code speaks" - the model
  only turns a message into a structured query (filters/grouping/columns/output
  type); code runs it against live data and builds the reply/file. Not yet built
  (phases 4-5) - the pre-existing `handleHrDataQueryRequest`/`buildHrDataQueryAnswer`
  (counts/HOD-wise lists) is the closest existing building block and will likely be
  extended/folded into this rather than rebuilt from scratch.

**Phase 1** (committed `ce36061`): the Data access page itself - 30 real HR heads,
owner-editable Official/Personal/Restricted, Settings History integration. Zero
behaviour change to the live WhatsApp pipeline from this phase alone.

**Phase 2** (this commit): wired the Data access table into the real pipeline
(`handlePersonLookupRequest`/`resolveConfirmedPersonLookup`/`resolveCombinedPersonFields`/
the disambiguation-continuation branch, plus the new unmatched-number gate at the
`classification.wantsData` chokepoint) - replacing the old static
`FORBIDDEN_PII_LABELS`/`APPROVAL_FIELD_ALIASES`'s `official:true` flags/
`HARD_BLOCKED_PERSON_FIELD_RE`-driven hard block. Deliberate, confirmed behaviour
change: DOB/address/blood group move from hard-blocked to Personal-tier
(approval-gated) for a third party - only Aadhaar/PAN/UAN/ESIC (+bank/salary) stay
hard-blocked (Restricted), per the owner's own explicit classification decisions
(see the commit message for the full list of confirmed discrepancy resolutions).
Legacy aggregate-query path (`buildHrDataQueryAnswer`'s HOD/headcount answers) is
deliberately NOT wired to the Data access table yet - it keeps its own hardcoded
contact-number-only gate until Part C's reports engine (phase 4/5) touches it
anyway. `general_details` (designation/department/tenure bundle) is also
deliberately left unwired to the table in this phase - splitting an already-atomic
3-field official bundle into 3 independently-gated sends was never asked for.

**Phase 2 follow-up fix** (own commit): a real-model validation run (Example 6/7/8/
10 + someone else's Aadhaar + an unknown number's CV + "<name>-er DOB dao", 1x each,
$0.24 total) caught a live bug - the classifier's schema told the model to OMIT the
field label for `forbidden_pii`, so DOB/address/blood group could never actually
resolve via the label-matching path and were wrongly hard-blocked. Fixed with a
deterministic keyword-detector fallback (`detectSensitiveIdFieldKeyword` against the
raw text, primary field only) - re-validated 7/7 after the fix. Schema then updated
(separate commit) to always require the label for `forbidden_pii` too, same as
`other_field` - the keyword fallback stays in place for when the model still omits
it, never removed.

**Phase 3** (this commit): `src/whatsappService.js` gains `sendWhatsAppDocument(Once)`
- same shape as the existing `sendWhatsAppMessage(Once)` (20s→30s timeout, one retry,
same global `enqueueSend` FIFO queue so a document upload can never run concurrently
with a text send on the gateway's one WhatsApp session). The caption field name
(sent as `message`, mirroring `sendMessage`'s own field) is UNCONFIRMED against the
real gateway - worst case on a wrong name is a document with no caption, never a
failed send. New owner-only route `POST /hr-assistant/whatsapp/send-test-document`
and "WhatsApp documents" page under SUBH Settings - resolves the owner's own number
via `SUBH_OWNER_WHATSAPP_NUMBER` (override) then `employeeService.
findOwnerEmployeeRecord()` (exact same resolution order as the existing
`/automations/:id/send-test` route), sends a small fixed test PDF (`buildTablePdfBuffer`,
reused as-is, no new PDF code). A single-step action, not a two-step preview-then-send
like Letter settings' own send-test - there is nothing variable to preview here (the
same file every time), so a preview step would add nothing. Never touches
`handleIncomingMedia` (receiving files stays completely separate, for later).

**Phase 3 live bug fix (own commit)**: live attempt failed with a bare "fetch
failed" - never even a gateway HTTP response, unlike text sendMessage (same host,
confirmed reachable). Root cause: fetch + native FormData/Blob for the multipart
body - a much newer, less battle-tested code path than a hand-built multipart
body over a plain core-module request, and the one part of this call genuinely
different from sendMessage's own JSON request; a Content-Length/chunked-encoding
mismatch or an undici FormData quirk hitting the gateway's reverse proxy on this
app's serverless (Vercel) deployment would surface exactly as a connection-level
failure. Fixed: `sendWhatsAppDocumentOnce` now builds the multipart body BY HAND
and posts it over Node's plain `https`/`http` core module (`postMultipart` in
whatsappService.js) - fetch/FormData/Blob removed from this path entirely. Every
real HTTP response from the gateway (even an error one) and every network-level
failure (DNS/connect/TLS/reset/timeout) is logged server-side in full (URL +
exact error code/message, never the token); the owner-facing error is a short,
plain-language translation (`classifyWhatsAppNetworkError`) - e.g. "Couldn't
reach the WhatsApp gateway - try again." - never the raw Node error text. Button
restyled to `.wf-ai-action-btn` (it had `class="primary"`, which matches NO CSS
rule anywhere in this app - confirmed by reading every stylesheet; it rendered
as a bare unstyled native `<button>`, and the spinner/tick CSS never applied
either, since that's scoped to `.wf-convo-action-btn`/`.wf-ai-action-btn`/
`.wf-rem-add-btn`/`.wf-card-action-btn` specifically). Standard spinner → tick →
back-to-normal treatment, same as every other Settings action button; success
tick held ~2s total (the standard 550ms plus an extra 1450ms in `onSuccess`,
never a change to the shared `runButtonAction` helper itself) - a deliberately
longer pause than the default, since this is the one confirmation that a real
external WhatsApp message actually went out. Double-tap already blocked by
`runButtonAction`'s own re-entrancy guard (`.is-loading` check) - no new code
needed. **Still unconfirmed, ask the gateway's IT/ops if this still fails live**:
(1) that `/uploadMedia` exists at this exact path under
`/api/<product-id>/<phone-id>/`, reachable the same way `/sendMessage` is; (2)
that it accepts the same `x-maytapi-key` header; (3) the real field name for an
accompanying caption (sent here as `message`, mirroring `sendMessage`'s own
field - unconfirmed; worst case on a wrong name is a document with no caption,
never a failed send); (4) if it still fails, ask them to check their own
access/reverse-proxy logs for an inbound request to that path around the time of
the test, to see whether it arrives at all.

**Lock scenarios** (owner-authored, in "sender message → SUBH process → reply"
format, 2026-11 - these are the authoritative examples for Part A phase 2 and for
Part C's reports engine once built; Examples 1-5/9 need Part C and are not yet
testable):

- **Example 1 - list for two locations, columns not given.**
  Sender: "Amake Sangam & Triveni er staff list dao"
  SUBH process: understands → type = staff list, targets = 2 sites (Sangam → "New
  Kolkata – Sangam B", Triveni → "Plot A" via Site names), status = Active
  (default), columns = not given → ask.
  SUBH: "Report-e kon kon column chai? (jemon Emp Code, Name, Designation, Dept.,
  DOJ, Reporting DOER) — 'default' likhle ei column-gulo debo."
  Sender: "Emp code, Name, Designation, Dept., DOJ, Doer name"
  SUBH process: maps "Doer name" → Reporting DOER column; filters Status = Active +
  Location = Sangam B → table in that column order with Sl. No. + total count; same
  for Plot A; renders 2 PDFs (default format).
  SUBH: "Report ready kore pathacchi…" (only if it takes >10 s) → sends
  "Sangam-B-Active-Staff-19-Nov-2026.pdf" (caption: "Sangam B — Active staff · 42")
  → sends "Plot-A-Active-Staff-19-Nov-2026.pdf" (caption: "Plot A (Triveni) — Active
  staff · 37"). Total time ≤ 60 s.

- **Example 2 - same report as Excel.**
  Sender: "Ei duto Excel e din"
  SUBH process: same two reports, same filters/columns, no new question; renders
  .xlsx; remembers this sender prefers Excel next time.
  SUBH: sends "Sangam-B-Active-Staff-19-Nov-2026.xlsx" and
  "Plot-A-Active-Staff-19-Nov-2026.xlsx".

- **Example 3 - complex grouped report by company code.**
  Sender: "ADLLP er Doer wise & HOD wise report din"
  SUBH process: company code ADLLP → "Alcove Developers LLP" (Company details);
  status Active; columns not given → ask.
  SUBH: "Report-e kon kon column chai? … 'default' likhle …"
  Sender: "Emp Code, Name, Designation, Dept., DOJ"
  SUBH process: filter Active + Company = Alcove Developers LLP → distinct
  Reporting DOERs (e.g. X, Y, Z) → under each DOER the distinct HODs (X: A, B, C;
  Y: D, E, F, G; Z: H, I, J) → under each HOD the staff rows.
  PDF layout: "Alcove Developers LLP — Active staff (Doer-wise & HOD-wise) · 19 Nov
  2026" → per DOER → per HOD table (Sl. No., Emp Code, Name, Designation, Dept.,
  DOJ) + "Count: N" → "Subtotal (DOER): N" → "Grand total: N".
  SUBH: sends "ADLLP-Doer-HOD-wise-Active-Staff-19-Nov-2026.pdf" (caption: "Alcove
  Developers LLP — Doer-wise & HOD-wise · 43 staff"). ≤ 60 s, max 90 s.

- **Example 4 - count only (no file).**
  Sender: "Plot B te koto jon engineer ache?"
  SUBH process: count-only → Active + Location = Sangam B + Designation contains
  Engineer → number.
  SUBH: "Sangam B (Plot B)-te ekhon 12 jon Active engineer achhen."
  Sender: "ADLLP te HOD wise koto jon?"
  SUBH: "Alcove Developers LLP — Active staff HOD-wise: A 6 · B 4 · C 3 · D 5 · … ·
  Mot 43 jon." (text only, no PDF)

- **Example 5 - another status asked.**
  Sender: "ACPL er inactive staff list Excel e dao, Emp Code, Name, DOJ, DOL"
  SUBH process: status = Inactive (asked, so not the default); company ACPL;
  columns given; format Excel.
  SUBH: sends "ACPL-Inactive-Staff-19-Nov-2026.xlsx".

- **Example 6 - own data (personal, no card).** [Tested: deterministic, via the
  existing own-sensitive-data exception, unaffected by phase 2]
  Sender (Tapas, number in HR database): "Amar PAN number ar DOB ta bolben?"
  SUBH process: about the sender himself → allowed directly.
  SUBH: "Apnar PAN: ABCDE1234F · DOB: 12 Mar 1990."

- **Example 7 - someone else's official data (no card).** [Tested:
  `check-whatsapp-engine.js`, "Example 7 ... LOCK SCENARIO"]
  Sender: "Rina Saha-r designation ar reporting manager ke?"
  SUBH: "Rina Saha — Designation: Executive · Reporting Manager: Radha Biswas
  Bhattacharjee."

- **Example 8 - someone else's personal data (approval card).** [Tested:
  `check-whatsapp-engine.js`, "Example 8 ... LOCK SCENARIO"]
  Sender: "Rina Saha-r phone number ta dao"
  SUBH process: personal head of another person → approval card to owner, nothing
  sent yet.
  SUBH: "Ami apnar request-ta note kore nilam, Subhodeep-er approval pele
  janacchi." → after I approve the card → sends the number.

- **Example 9 - report that includes others' personal heads.**
  Sender: "HR department er staff der contact number soho list dao"
  SUBH process: Contact No is personal for other people → build the file but hold
  it → approval card ("HR dept list with Contact No — 9 staff").
  SUBH: "Report-ta ready, Subhodeep-er approval pele pathacchi." → sent only after
  approval.

- **Example 10 - unknown number.** [Tested: `check-whatsapp-engine.js`, real-model
  gated LOCK SCENARIO, `[skip]` without a test key - same convention as every other
  classification-dependent scenario in this file]
  Sender (number not in HR database): "Duets e koto jon staff?"
  SUBH: "Dukkhito, ei tottho shudhu registered employee number theke share kora
  jay." + Action-needed card to me.

- **Someone else's Aadhaar → refused + card, no approval option.** [Tested:
  `check-whatsapp-engine.js`, "LOCK SCENARIO: someone else's Aadhaar..."] Same as
  Example 8's shape but Restricted tier instead of Personal - the refusal is final,
  never an approvable card.

- **Unknown number sending a CV → existing application template unchanged.** Not a
  data request (`classification.isJobApplication`/`looksLikeCvMessage`, checked
  BEFORE the `wantsData` gate) - the unmatched-number rule never reaches it.

### HOD vs Reporting Doer vs default - STANDING RULE (2026-11, direct instruction)

Live incident: "Admin Srm dept. Kon doer er under a?" (asking which Reporting Doer
the Administration (Srm) department falls under) was misread as a "hod" question
and answered with the WRONG person - the department's HOD (Nabo Nath Jha) instead
of its real Reporting Doer (Saurabh Baid) - because no "reportingDoer" option
existed at all, so the model fell back to the closest thing it had. HOD
(`reportingManager`, the sheet's "HOD-1" column) and Reporting Doer
(`reportingDoer`, the sheet's actual "Reporting DOER" column) are two genuinely
different real fields (confirmed in `employeeService.js`'s own `COLS` mapping) -
never the same fact under two names.

**The rule, for BOTH a department and a named person, decided by the model by
MEANING, never a code-side regex/keyword list over the raw message:**
1. Sender explicitly names the Doer/Reporting Doer ("kon doer er under",
   "reporting doer ke", any phrasing/language) -> read the Reporting Doer column.
2. Sender explicitly names the HOD ("kon HOD er under", "HOD ke") -> read the HOD
   column.
3. Sender names NEITHER (a plain "kar under a?"/"kake report kore?"/"under whom"
   question) -> **DEFAULT to HOD**, never Reporting Doer, never a clarifying
   question asking which is meant.

**Where this lives in code** (`src/aiAssistant/whatsappAssistant.js`):
- Department-level: `extract_hr_data_query` tool's `returnType` enum gained
  `"reportingDoer"` alongside the existing `"hod"`/`"hodByDepartment"` - the
  model picks one of the three per the rule above (its own schema description
  spells out the rule and the exact live-bug phrasing). `buildHrDataQueryAnswer`
  got a new, fully additive `"reportingDoer"` branch (never touching the
  existing `"hod"` branch) using a new `computeDoerBreakdown` (mirrors
  `computeHodBreakdown`, reads `reportingDoer` instead of `reportingManager` -
  a deliberately SEPARATE function so this fix could never change
  `computeHodBreakdown`'s own behavior) and two new templates
  (`HR_QUERY_REPORTING_DOER_SINGLE`/`_MULTI`), same no-match/single/multi shape
  "hod" already has, same multi-value list-all-of-them behavior a multi-HOD
  department already gets.
- Person-level: `personLookupField`'s `"other_field"` + `personLookupFieldLabel`
  gained a second possible label, `"reporting doer"`, alongside the existing
  `"reporting manager"` (which still covers both the explicit-HOD case AND the
  default-neither case, unchanged - rule 3's default was already its existing
  behavior, just made explicit in its own schema description now). **UPDATE
  (2026-11, direct instruction, live incident - "HOD and Reporting Manager are
  the same field... use the sender's own term in the reply")**: the single
  `"reporting manager"` label above was itself wrong for the explicit-HOD case -
  it always rendered the word "reporting manager" even when the sender said
  "HOD". Split into two literal labels the model now emits directly (never a
  code-side keyword scan over the sender's raw text): `"HOD"` for the explicit-
  HOD case AND the default-neither case (default changed from "reporting
  manager" to "HOD"), `"reporting manager"` only when the sender explicitly
  said manager/reporting manager. `reportingManagerDisplayLabel(rawLabel)`
  turns that into the literal display term ("HOD" or "Reporting Manager"),
  threaded onto a per-call copy of the alias (`withResolvedLabel`, never
  mutating the shared `APPROVAL_FIELD_ALIASES` entry) through every lookup
  path (direct/confirm-then-resolve/disambiguate-then-resolve/combined-fields)
  so `outgoingLine`/`lookupSpecLabel` render the sender's own term. A NEW
  `APPROVAL_FIELD_ALIASES` entry (`key: 'reportingDoer'`, `match: /\bdoer\b/i`)
  reads `c.reportingDoer`, added ALONGSIDE the existing `reportingManager` alias
  without editing it at all - the two resolve to different aliases/fields and
  never collide. `mapAndNarrowByDepartment`'s candidate projection now carries
  `reportingDoer` through too (same reason `reportingManager` needed this fix
  back in Task 2, 2026-10-29).
- Sharing tier: Reporting Doer sits in the SAME official tier Reporting
  Manager/HOD already has (see the three-tier rule above) - `officialEligible`
  on the new branch/alias follows the exact same pattern, never a new/separate
  sharing rule.

**Tests**: 8 new deterministic checks in `check-whatsapp-engine.js`
(`computeDoerBreakdown`, the `"reportingDoer"` branch's no-match/single/multi
shape, the alias-label resolution split, `reportingDoer` carried through the
person candidate projection) - all free, zero real-model calls. 7 new real-model
locked scenarios in `check-whatsapp-scenarios.js` (`SCENARIO_FILTER="HOD-vs-Doer
rule"` selects them), covering: the exact live message (department, Doer); same
department, "reporting doer ke?" phrasing; person-level explicit Doer
("Subhodeep kon doer ke report kore?"); person-level explicit HOD; person-level
default (names neither); department-level default; and a REAL department with 2
distinct Doers (ACCOUNTS: Saurabh Baid, Archana Shroff) listing both. All 7
locked 3/3 reliable against the real model, and all 6 pre-existing HOD-related
scenarios reconfirmed still passing (1x each, precisely filtered to avoid
double-charging the new 7) - actual combined real-model cost for this whole fix:
**$0.5091** (test key: `ANTHROPIC_API_KEY_TEST`, never the live key).
