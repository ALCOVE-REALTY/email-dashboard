# Attendance & Payroll — Live Session State

Updated: 2026-12-20. This is the moment-to-moment picture —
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
- Newest clean tag so far: `pilot-candidate-8` → commit `6836572`. Contains:
  ess-one-app (login→Home SPA, offline cache, profile photo, SW) +
  push-notifications (PWA, VAPID, web-push) + Manager Panel (full A-K +
  addendum, complete).
- **`feature/ess-pwa-polish-2` just merged** (Owner approved the final
  "AX" monogram icon — A white, X gold — shown and signed off in chat) into
  `feature/ap-wi-native-embed`, clean merge, zero conflicts. demo-sync
  260/260 post-merge. **Gate 1/3 for the NEXT tag (`pilot-candidate-9`) is
  running now** — check `ps`/`ListAgents`/this file's own next update for
  whether it's finished; if a fresh session finds gate output already
  complete, check `git log --oneline -5` in the main repo to see if it was
  already tagged.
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
- **STATUS: COMPLETE AND MERGED.** Final commit `a84d12d` (icon finalized:
  "AX" monogram, A white #FFFFFF, X gold #FDCD0C — Owner approved in chat).
  Merged into `feature/ap-wi-native-embed` cleanly, zero conflicts. Nothing
  further needed from this worktree/agent.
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
- **Icon decision — RESOLVED.** Final: "AX" monogram (Option B base), "A"
  white #FFFFFF, "X" the real `var(--gold)` token (#FDCD0C) — same navy
  gradient, same safe-zone margin as before, only the 2 letters' colors
  changed from the original Option B. Regenerated at every size (32/48/72/
  96/144/192/512 + apple-touch-icon) via
  `node scripts/generate-attendx-pwa-icons-v2.js --apply-placeholder=B`.
  Splash screen needed zero code change — it already used these exact 2
  values. Live at `public/attendx-demo/icons/icon-{size}.png` in the main
  repo now (post-merge).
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
| `a74e8e4f4111590a9` | feature/ess-pwa-polish-2 | ESS PWA polish (complete, merged) | Idle/standing by, nothing pending |

## Pending Owner decisions/commands

1. **Deploy runbook execution** for `pilot-candidate-7`/`8`/`9` (backup →
   table setup → verify → env vars → push → deploy → smoke) — ready whenever
   the Owner wants to run it; nothing has changed since it was last given
   (the icon change doesn't add any new env var/setup step).
2. A&P Native still has 4 milestones left (10 in progress, 11-13 not
   started) plus the final full-harness-green/iframe-removal atomic step —
   it will merge separately, later, once fully done; not blocking
   `pilot-candidate-9`.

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

## CHECKPOINT 2026-12-21 (skeleton fix, round 2b) - feature/ess-fix-round-2 after WIP commit "skeleton ghost removal"
- Ghost stand-in (#axHomeGhost/#axGhostBnav) removed entirely; real iframe reveals directly; logout sign-in card now rises concurrently with header reversal (no extra 260ms wait).
- Automated: check-attendx-ess-fix-round-2-frames 52/52, one-app-transition-ui 18/18, login-ui 52/52 (run from this worktree with NODE_PATH -> main repo node_modules).
- NOT yet fixed / for Owner's eyes: in the OTP->Home strip (412x915) one frame just before Home shows navy header + EMPTY grey body (card gone, Home not yet in) - not a skeleton, but a blank gap; no assertion catches it yet. Logout strip frames 1-2 also look mostly empty grey under a small navy bar - needs an explicit "no empty-body frame" assertion + fix if confirmed.
- Frame strips: <worktree>/_frames-r2b/ (untracked, not committed).
- Gate (3x) + new tag: waiting for Owner's review + OK. pc-10 deploy still HOLD.
