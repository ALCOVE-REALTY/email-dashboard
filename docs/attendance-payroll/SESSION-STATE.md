# Attendance & Payroll — Live Session State

Updated: 2026-12-20, afternoon IST. This is the moment-to-moment picture —
for the stable rules/specs behind these decisions, see
`HANDOVER-REQUIREMENTS.md`. Update this file at every milestone (commit,
gate, tag, agent status change, Owner decision, deploy) and commit it
immediately — this is what a fresh session reads first after `RESUME.md`.

## Live / deployed

- Nothing has been pushed to `main`/deployed since `pilot-candidate-2`
  (`355b446`), which the Owner pushed himself and is live in production
  today. Everything from `pilot-candidate-3` through `9` is tagged locally,
  gate-verified, but **NOT yet pushed/deployed** — Owner's own next action.
- Current newest tag: **`pilot-candidate-9`** → commit `c60b109` (main repo,
  branch `feature/ap-wi-native-embed`). 3x clean gate confirmed. Contains:
  ess-one-app + push-notifications + Manager Panel (complete) + ESS PWA
  polish round 1 (color rule, final "AX" icon — A white/X gold —, splash,
  instant-Home, OTP→Home transition, grey-nav-box fix, install prompt).
- A full, ready-to-run deploy runbook (backup → pilot table setup for
  `profile_photos`/`push_subscriptions` → read-only verify → env vars →
  push command → post-deploy smoke) was already given to the Owner in chat;
  confirmed Manager Panel + ESS-PWA-polish-1 introduced **zero** new
  tables/env vars/migrations. Nothing has changed in the runbook since.
- **Real-data finding (read-only diagnosis, 2026-12-20)**: `pilot_ap_punches`
  has 0 rows despite the Owner's own test check-in. Root cause: the SQL
  mirror write in `punchService.js` only fires when
  `apSqlClient.isPilotModeEnabled()` (`AP_PILOT_MODE==='1'`) — if the test
  was run locally, `.env.local` has `AP_LOCAL_STORE=1` by default, and the
  app's own structural guard REFUSES to run with both set simultaneously, so
  the punch silently goes to the local JSON store instead (looks like it
  "worked", never touches `pilot_ap_punches`). If the test was instead
  against the real deployed site, that site is still running
  `pilot-candidate-2`-era code which may predate this SQL-mirror path
  entirely. `pilot_ap_daily_attendance` having 12,840 rows is NOT evidence
  against this — that table is populated by a separate nightly full
  recompute job (`apDailyAttendanceRecomputeService.nightlyFullRecompute`),
  independent of whether real punches exist in SQL. **Owner needs to clarify
  which scenario applies** before this is treated as a real bug vs. expected
  local-env behavior.

## Per-branch/worktree status

### `feature/ap-wi-native` (A&P Native rebuild) — worktree
`.claude/worktrees/agent-a6b6ea9df2b5081a8`
- **STATUS: ALL 13/13 MILESTONES FUNCTIONALLY DONE.** Full project-wide gate
  run 3x by the agent itself, consistently 109/114 (the 5 non-passing are
  confirmed pre-existing, unrelated — missing external Google/
  CLAUDE_MODEL_MAIN credentials in that worktree's own environment, plus one
  SUBH-panel timeout unrelated to attendance-payroll). Agent also found+fixed
  5 genuine pre-existing test-infrastructure gaps along the way (committed
  `90ec352`) — reviewed by the coordinating session, all legitimate, no
  weakened assertions.
- **Currently mid-way through the FINAL atomic step**: removing the old
  iframe/bridge mount (`#apConsoleView`/`#apConsoleFrame` in
  `workforce.js`/`workforce.html`) now that every section is native. Was
  rate-limited mid-task (checking for dead apConsole-specific CSS rules
  after removing the main mount code) — resumed via SendMessage, agent name/
  id `afe768fec2c59343b`, full context intact, continuing now.
- After iframe removal: final before/after screenshots (native vs console,
  one per section), commit, then hand off to the coordinating session for
  merge + the coordinating session's OWN 3x gate (run from the main
  checkout, which has been 114/114 clean every single time this session —
  that is the gate-of-record for the actual tag, not the agent's own
  worktree gate, which has known environment-only gaps) + tag
  `pilot-candidate-10`.
- All 13 milestones, commits: 1 `2fa2c7a` | 2 `386d4b6`+`74d72ea`+perf fixes
  `51f7639`+`00bdcfe` | 3 `70db0cd` | 4 `b3d9e5b` | 5 `5001195` | 6 `74f3b0f`
  | 7 `01ab8b2` (Leave Ledger sub-part still flagged as not freshly
  deep-tested, minor, not blocking) | 8 `bd53038` | 9 `b87ffc9` | 10
  `958298a` | 11 `5f0ff66` | 12 `6595579` | 13 `d886ed2`. Test-infra fixes +
  gate `90ec352`.
- Real bugs found+fixed this whole build (all committed, flagged honestly):
  cross-cutting `hidden`-attribute-vs-class bug (~dozen messages app-wide);
  severe Overview N+1 (69s→~100ms, two correction cycles, Owner-conditioned
  approval both times); eager face-api.js preload cache-poisoning risk;
  mobile `.ap-row` CSS bug; Holidays had no Edit; native hub wasn't
  rendering 2 of 5 flagged-punch kinds; **Reset Device 400 bug** — native
  hub's OLD single-employee reset button sent no `{reason, note}` body to a
  route that now requires it (fixed, routed through the same shared
  sheet/bulk-route pattern). **Confirmed this did NOT affect the live
  console** (it always used the shared validated bulk-route path) — not an
  urgent production issue.
- Final total-estimate tracking: ~50-60h total, sections 1-13 + both perf
  corrections essentially the whole budget; no further revision expected
  now that all milestones are done.

### `feature/ess-fix-round-2` (ESS PWA polish round 2) — worktree
`.claude/worktrees/agent-a4e40e66e25841188`
- **STATUS: all 4 real-bug fixes implemented and committed; the mandatory
  production-like Playwright frame-strip suite was held back (one-heavy-
  job-at-a-time rule while A&P Native's gate ran) and has JUST been given
  the go-ahead to actually run** — no result yet as of this writing.
- Base: `pilot-candidate-9` (`c60b109`). Commits so far: `015e169` (issues
  1-3: double splash, OTP→Home skeleton, logout blank frame), `5987078`
  (issue 4: safe-area/overscroll), `bb4f513` (progress note), `a8bef71`
  (drafted frame-strip test suite), `772da9d` (updated test to the Owner's
  corrected timing assertions — see below).
- **Issue 1 (double splash)** fixed: `#axSplash` now shows the real
  manifest icon on flat `#06294A`, pixel-matched to the OS system splash;
  sign-in's own entrance synced via a new `.axl-ready` state fired at the
  exact instant the splash starts hiding (`axSplash.onHideStart()`).
- **Issue 2 (OTP→Home skeleton)** fixed: root cause was the ghost
  placeholder's stagger-reveal starting on verify-success rather than on
  real-content-ready, routinely finishing static before real data arrived.
  `goHome()` now waits for BOTH the strengthened content-ready signal
  (data+DOM+fonts+images) AND the employee-name fetch before any reveal;
  then ~200ms checkmark, then reveal+choreography together.
  - **Owner-resolved timing tension**: the exact specified choreography
    (checkmark + header-morph) measures ~860-880ms data-ready→visible,
    over an originally-stated "≤700ms" bound. Owner's decision: KEEP the
    full choreography, the 700ms number was his own miscalculation. Test
    corrected to 3 real assertions instead: (1) data-ready→first visible
    movement ≤100ms, (2) data-ready→Home fully visible ≤900ms, (3) — most
    important — every 50ms frame from verify-tap to Home-visible must show
    continuous progress, no idle/unchanged gap >150ms (generic pngjs
    pixel-diff between consecutive frames, animation-agnostic). All 3
    implemented in `772da9d`, none weakened.
- **Issue 3 (logout blank frame)** fixed: a `pagehide` listener on the
  iframe's own `contentWindow` now starts the reverse transition the
  instant it begins navigating away — **zero changes to `demo-engine.js`**.
- **Issue 4 (safe-area/footer)** fixed: `overscroll-behavior:none` app-wide
  via a new `public/attendx-demo/ess-viewport.css` (kept separate from the
  byte-for-byte-synced `demo.css` and colors-only `ess-theme.css`); ghost
  bottom-nav gets `safe-area-inset-bottom` padding. Self-caught+reverted a
  regression (an initial `height:100dvh` attempt broke genuine large-font/
  short-viewport scrolling — Chromium undercounted `scrollHeight`).
- Reference file used for motion/timing ONLY (never copied code/assets):
  `docs/attendance-payroll/reference/otp-to-home-demo.html`.
- Pre-existing suites all still green after every change: `check-attendx-
  login.js` 36/36, `check-attendx-login-ui.js` 52/52 (1 test legitimately
  updated for the new splash-synced settle state), ESS-pwa-polish-ui 14/14,
  ess-live-polish-ui 31/31, one-app cache/sw/tabswitch/transition-ui all
  green, demo-sync 260/260 (confirms `demo-engine.js`/`demo.css` untouched).
- **Next**: the agent was just told to run `scripts/check-attendx-ess-fix-
  round-2-frames.js` (production-like, NODE_ENV=production, real
  `/p/workforce-intelligence` prefix, real OTP flow with only WhatsApp-send
  mocked, 412x915+360x800) — not yet run as of this writing. Once it
  reports frame-strip PNG paths + results, ready for coordinating-session
  merge + 3x gate + tag `pilot-candidate-10` (same tag number A&P Native is
  also targeting — **whichever finishes 3x-gate-clean FIRST gets
  `pilot-candidate-10`; the second one merges on top and becomes
  `pilot-candidate-11`** — not yet decided which lands first).

### `feature/manager-panel` — worktree, COMPLETE AND MERGED (into pc-8/9)
Nothing outstanding. Idle.

### `feature/ess-pwa-polish-2` — worktree, COMPLETE AND MERGED (into pc-9)
Nothing outstanding. Idle. (Not to be confused with the NEW, separate,
still-active `feature/ess-fix-round-2` above — round 1 vs round 2.)

### Other worktrees (inactive)
`feature/ess-one-app`, `feature/push-notifications` — fully merged into
pc-7/8/9 already. Various older/unrelated worktrees exist
(`feature/c23-report-tabs`, `feature/login-redesign`,
`pilot-candidate-staging`, bare `worktree-agent-*` branches) — out of scope.

## Agents — current roster

| Agent name/id | Branch | Task | Status |
|---|---|---|---|
| `afe768fec2c59343b` | feature/ap-wi-native | A&P Native, iframe removal (final step) | Active, resumed after a rate-limit stop, mid-task |
| `a4e40e66e25841188` | feature/ess-fix-round-2 | ESS PWA fixes, about to run its frame-strip suite | Active, just given go-ahead |
| `ae9399de348ed1e45` | feature/manager-panel | Complete | Idle |
| (ess-pwa-polish-2's agent) | feature/ess-pwa-polish-2 | Complete | Idle |

## Pending Owner decisions/commands

1. **Clarify the `pilot_ap_punches`=0 finding** (local test with
   `AP_LOCAL_STORE=1` vs. a test against the real, older-code live site) —
   see "Live/deployed" section above.
2. **Deploy runbook execution** for `pilot-candidate-9` — ready whenever,
   unchanged.
3. Once BOTH `feature/ap-wi-native` and `feature/ess-fix-round-2` report
   back (expected soon), the coordinating session merges each (order:
   whichever is 3x-gate-clean first), tags, and will ask the Owner nothing
   further unless a new judgment call surfaces.

## Open bugs/flags

- A&P Native's milestone 7 (Shifts+Leave Assignment): the Leave Ledger/
  opening-balance/comp-off sub-part still hasn't had its own fresh
  re-read-and-deep-test pass (Shifts itself is fully done) — minor,
  non-blocking, flagged by the agent itself.
- `scripts/check-attendx-push-sw-logic.js` — `ReferenceError: caches is not
  defined`, confirmed pre-existing (byte-identical to `pilot-candidate-7`),
  unrelated to any current branch. Not yet investigated by the
  coordinating session.
- Two stray zombied node processes from an earlier read-only SQL
  connectivity-check command (PIDs 4206972/4224124 at last check) — the
  coordinating session's attempt to kill them was blocked by auto-mode as
  destructive; harmless (0% CPU), Owner can kill them himself if desired.
- `scripts/ap-pilot-sql-connectivity-check.js` itself has the same
  "never calls process.exit()" hang-bug class as ~6 other scripts already
  fixed this project — not yet fixed, low priority (read-only, harmless
  when it hangs, just needs a manual kill).
