# Attendance & Payroll — Live Session State

Updated: 2026-12-19, ~evening IST. This is the moment-to-moment picture —
for the stable rules/specs behind these decisions, see
`HANDOVER-REQUIREMENTS.md`. Update this file at every milestone (commit,
gate, tag, agent status change, Owner decision, deploy) and commit it
immediately — this is what a fresh session reads first after `RESUME.md`.

## Live / deployed

- Nothing has been pushed to `main`/deployed since `pilot-candidate-2`
  (`355b446`), which the Owner pushed himself a while ago and is live in
  production today. Everything below (`pilot-candidate-3` through `8`) is
  tagged locally, gate-verified, but **NOT yet pushed/deployed** — that is
  the Owner's own next action whenever he's ready.
- Current newest tag: **`pilot-candidate-8`** → commit `6836572` (main repo,
  branch `feature/ap-wi-native-embed`). 3x clean gate confirmed. Contains:
  ess-one-app (login→Home SPA, offline cache, profile photo, SW) +
  push-notifications (PWA, VAPID, web-push) + Manager Panel (full A-K +
  addendum, complete).
- A full, ready-to-run deploy runbook for `pilot-candidate-7`/`8` (backup →
  pilot table setup for `profile_photos`/`push_subscriptions` → read-only
  verify → env vars needed → push command → post-deploy smoke) was already
  given to the Owner in chat earlier this session — ask him if he still
  needs it re-sent, it has not changed since.

## Per-branch/worktree status

### `feature/ap-wi-native` (A&P Native rebuild) — worktree
`.claude/worktrees/agent-a6b6ea9df2b5081a8`
- Last commit: `b87ffc9` ("AP native: Flagged Punches - render the 2 missing
  kinds (milestone 9/13)")
- **Uncommitted WIP present** at last check: `public/js/attendance-payroll.js`,
  `public/workforce.js`, `src/attendancePayroll/sectionAccessService.js`,
  `src/views/workforce.html` — mid-build on milestone 10 (Device Management),
  agent was about to "syntax-check both files" when it hit the 5-hour rate
  limit (reset 11:40pm IST tonight). Resume by sending the agent (name/id:
  `afe768fec2c59343b`) a message to continue from exactly where it stopped —
  do NOT start a fresh agent, its full context/history is intact.
- Milestone status (13 Owner-specified, see HANDOVER-REQUIREMENTS.md §7):
  1 scaffolding+hub ✅ `2fa2c7a` | 2 Overview ✅ `386d4b6`+`74d72ea`+perf fixes
  `51f7639`+`00bdcfe` | 3 Leave/WFH/Outdoor ✅ `70db0cd` | 4 HODs+Org ✅
  `b3d9e5b` | 5 Reporting Head Override ✅ `5001195` | 6 Face Registration ✅
  `74f3b0f` | 7 Shifts+Leave Assignment ⚠ partial (Shifts done `01ab8b2`,
  Leave Ledger exists from Phase 1, not yet freshly deep-tested) | 8 Office
  Locations+Holidays ✅ `bd53038` | 9 Flagged Punches ✅ `b87ffc9` | 10 Device
  Management 🔄 in progress (uncommitted) | 11 Reports ❌ not started | 12
  Policy Engine ❌ not started | 13 Audit Trail ❌ not started.
- Estimate: revised to **~50-60h total** (from original ~35-40h), due to two
  substantial unplanned perf-correction cycles. Sections 1-9 + both
  corrections ≈ 30-35h of that.
- Real bugs found+fixed along the way (all already committed, flagged
  honestly in their own commit messages): cross-cutting `hidden`-attribute-
  vs-`hidden`-class visibility bug across ~a dozen validation error messages
  app-wide; severe N+1 (69s→5-6s→~100ms for Overview); eager face-api.js
  preload that could permanently poison a failed-load cache; a mobile CSS
  `.ap-row` layout bug; Holidays had no Edit at all (only Add+Delete); native
  hub wasn't rendering 2 of 5 flagged-punch kinds the server already
  returned.
- `check-attendance-payroll-section-contract.js`: 93/93 as of milestone 8
  (grows with each section).

### `feature/manager-panel` — worktree
`.claude/worktrees/agent-ae9399de348ed1e45`
- **STATUS: COMPLETE AND MERGED.** Last commit on its own branch: `d408509`.
  Already merged into the main integration branch (clean, zero conflicts) and
  is part of `pilot-candidate-8`. Nothing further needed from this
  worktree/agent — it is standing by, idle, no outstanding work.
- Full A-K + "extra MUST" addendum audit done, every gap closed (see
  HANDOVER-REQUIREMENTS.md §5 for the 3 explicitly-accepted exceptions).
- Only remaining untracked item in that worktree: a harmless
  `_scratch-item8-screenshots/` folder (never staged, not a concern).

### `feature/ess-pwa-polish-2` — worktree
`.claude/worktrees/agent-a74e8e4f4111590a9`
- **STATUS: FINAL REPORT DELIVERED, awaiting Owner's icon choice, then
  merge.** Last commit: `36a9a40`. Tree was clean at last check. Based on
  `pilot-candidate-7` (`b226706`).
- All 8 items (color rule, icon options, splash, instant-Home-on-reopen,
  OTP→Home transition, no-visible-loading, install prompt, rigorous testing)
  built and tested — 14/14 new PWA-polish suite, full regression green
  (login/transition/cache/SW/tab-switch/push all passing).
- **Headline fix**: found and fixed the actual root cause of the Owner's
  "grey nav box never disappears" complaint — a ghost placeholder had both
  an inline `opacity` style AND a Web Animations API `fill:'forwards'`
  animation permanently outranking the CSS rule meant to hide it, and it had
  an explicit `z-index` the real content lacked, so it stayed stacked on top
  forever. Fixed in `markHomeReady()` (explicit inline-override clear +
  animation cancel).
- **Icon decision — OPEN, waiting on Owner**: two options built (A =
  two-line "Alcove"/"AttendX" wordmark, B = "AX" monogram), applied as a
  live placeholder (Option A currently wired in). Preview files at
  `C:\Users\Subhodeep\AppData\Local\Temp\claude\55729aecb0bd533d\737c1682-28a8-44c4-bcbf-5e3250c85180\scratchpad\icon-preview\`
  (both options at 48/72/192/512px + a real sign-in screenshot + an
  `index.html` comparison sheet) and a home-screen mockup at
  `...\scratchpad\homescreen-mockup.png`. **NOTE: this scratchpad path is
  session-local and may not survive a session/account restart** — if a
  fresh session can't find these files, regenerate via
  `node scripts/generate-attendx-pwa-icons-v2.js` in this worktree (both
  options), then re-run the mockup composite (recreate
  `_scratch-homescreen-mockup.js` from this session's transcript if needed,
  or just re-screenshot both PNG options side by side).
  To finalize whichever option the Owner picks: re-run
  `node scripts/generate-attendx-pwa-icons-v2.js --apply-placeholder=B` (or
  re-run with A, already applied) in that worktree, commit, then proceed to
  merge + 3x gate + retag.
- Two pre-existing, NOT-caused-by-this-branch bugs flagged (verified via
  `git diff pilot-candidate-7` byte-identical): `scripts/check-attendx-push-
  sw-logic.js` crashes with `ReferenceError: caches is not defined`; a stale
  manifest-file reference in another sw-related test (already fixed in this
  branch's own regression pass, but the root file itself may need the
  coordinating session's attention separately — not yet investigated).

### Other worktrees (inactive, no current task)
`feature/ess-one-app`, `feature/push-notifications` — both fully merged into
`pilot-candidate-7`/`8` already, worktrees still exist but have no pending
work. Several other, much older worktrees exist from earlier/unrelated work
(`feature/c23-report-tabs`, `feature/login-redesign`,
`pilot-candidate-staging`, various bare `worktree-agent-*` branches) — out of
scope, not touched, not relevant to this handover.

## Agents — current roster (as of this writing)

| Agent name/id | Branch | Task | Status |
|---|---|---|---|
| `afe768fec2c59343b` | feature/ap-wi-native | A&P Native rebuild, milestone 10 | Rate-limited, resets 11:40pm IST — resume via SendMessage when ready |
| `ae9399de348ed1e45` | feature/manager-panel | Manager Panel (complete) | Idle/standing by, nothing pending |
| `a74e8e4f4111590a9` | feature/ess-pwa-polish-2 | ESS PWA polish | Final report delivered, waiting on Owner's icon pick |

## Pending Owner decisions/commands

1. **Icon choice (A or B)** for `feature/ess-pwa-polish-2` — see above.
2. **Deploy runbook execution** for `pilot-candidate-7`/`8` (backup → table
   setup → verify → env vars → push → deploy → smoke) — ready whenever the
   Owner wants to run it; nothing has changed since it was last given.
3. Once A&P Native finishes all 13 milestones and ESS-PWA-polish-2 is
   merged (icon picked), the coordinating session will merge both into the
   integration branch, run a fresh 3x gate, and produce the next tag
   (`pilot-candidate-9` or similar) — not started yet, A&P Native has 4
   milestones left (10-13) plus the final full-harness-green/iframe-removal
   atomic step.

## Open bugs/flags (not yet actioned by the coordinating session)

- `scripts/check-attendx-push-sw-logic.js` — `ReferenceError: caches is not
  defined`, confirmed pre-existing (byte-identical to `pilot-candidate-7`),
  unrelated to any current branch's work. Needs investigation — likely a
  missing browser-global mock in that test's own harness setup. Not yet
  looked into by the coordinating session.
- `feature/ap-wi-native`'s milestone 7 (Shifts + Leave Assignment) has an
  explicitly-flagged open remainder: the Leave Ledger/opening-balance/
  comp-off UI exists and works from Phase 1 but hasn't had its own fresh
  re-read-and-deep-test pass yet — the agent plans to circle back.
- Milestones 9 (Flagged Punches) and 10 (Device Management) both physically
  live inside the same `#apFacesView` page as Face Registration (milestone
  6) — each is getting (or got) its own explicit verification pass rather
  than being counted done by association; this is intentional, not a sign
  of disorganized code.
