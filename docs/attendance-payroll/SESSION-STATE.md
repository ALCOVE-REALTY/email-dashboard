# Attendance & Payroll — Live Session State

Updated: 2026-12-20, afternoon IST. This is the moment-to-moment picture —
for the stable rules/specs behind these decisions, see
`HANDOVER-REQUIREMENTS.md`. Update this file at every milestone (commit,
gate, tag, agent status change, Owner decision, deploy) and commit it
immediately — this is what a fresh session reads first after `RESUME.md`.

## Live / deployed

- Nothing has been pushed to `main`/deployed since `pilot-candidate-2`
  (`355b446`), which the Owner pushed himself and is live in production
  today. Everything from `pilot-candidate-3` through `10` is tagged locally,
  gate-verified, but **NOT yet pushed/deployed** — Owner's own next action.
- **Current newest tag: `pilot-candidate-10` → commit `813d59e`** (main
  repo, branch `feature/ap-wi-native-embed`). 3x clean gate confirmed.
  Contains everything in `pilot-candidate-9` PLUS `feature/ess-fix-round-2`:
  double-splash fix, OTP→Home skeleton fix (single-rAF-timeline reveal, no
  chained setTimeout), logout blank-frame fix (real bug, confirmed+fixed —
  `.home` was staying shown ~30-50ms after the iframe was already hidden),
  safe-area/overscroll footer fix. Confirmed zero new tables/env vars/
  migrations vs pc-9.
- **⚠ DEPLOY HOLD on `pilot-candidate-10` (2026-12-20, Owner's own finding):**
  the Owner personally reviewed the merged frame-strip PNGs and found the
  OTP→Home skeleton is STILL visible in frames ~13-17 of
  `412x915-otp-to-home-strip.png` (navy placeholder + blank card + gold/grey
  nav dots) — the automated "no frame >90% single flat colour" check missed
  it because a skeleton has multiple colors, not one flat color. This is
  the Owner's ORIGINAL complaint, not actually fully fixed despite the
  round-2 report above. Also found: a ~150ms empty-gray gap before the
  sign-in card appears on logout (frames 1-3 of
  `412x915-logout-to-signin-strip.png`) — card must rise CONCURRENTLY with
  the header-morph reversal, not after it. Also asked for an explanation of
  what controls the real installed-PWA gesture-bar color on both screens.
  **`feature/ess-fix-round-2`'s agent (`a4e40e66e25841188`) has been given
  the full fix instructions and is working on this now** — re-investigate
  whether Home loads via iframe and whether the morph starts before a
  genuine "home-ready" signal; new tests required (ADD, never weaken):
  skeleton/placeholder-element-visible check every frame (incl. inside any
  iframe), frame-vs-settled-Home/frame-vs-starting-OTP comparison, and a
  `home-ready===true` assertion at morph-start. **Once fixed, this needs a
  NEW merge on top of `pilot-candidate-10` + a fresh coordinating-session
  3x gate + a NEW tag (not reusing `pilot-candidate-10`'s name) — the
  Owner wants to personally review fresh frame-strip PNGs before any
  tag/deploy decision.** Do NOT advise pushing/deploying `pilot-candidate-10`
  as-is.
- A full, ready-to-run deploy runbook (backup → pilot table setup for
  `profile_photos`/`push_subscriptions` → read-only verify → env vars →
  push command → post-deploy smoke) was already given to the Owner in chat;
  nothing has changed in the runbook since pc-9.
- **A&P Native (`feature/ap-wi-native`) is a SEPARATE, not-yet-merged
  branch** — all 13/13 milestones done, mid-way through the final
  iframe-removal step, will merge later as its own tag (`pilot-candidate-11`
  once ready, since round-2 claimed `pilot-candidate-10` first).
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

### `feature/ess-fix-round-2` (ESS PWA polish round 2) — worktree, COMPLETE AND MERGED (into pc-10)
`.claude/worktrees/agent-a4e40e66e25841188`
- **STATUS: COMPLETE, merged into `pilot-candidate-10`.** Final commit on
  its own branch: `9dd286d`. Nothing outstanding, idle.
- Logout blank-frame was a REAL bug (not test noise, confirmed by a direct
  no-screenshot `performance.mark`+frame-state diagnostic, 10/10 runs
  blank before the fix, 0/10 after) — root cause: an extra 40ms delay
  before hiding `.home`, left over from this same round's earlier
  iframe-hide-instantly fix, during which `.home` fully covered a now-empty
  screen. Fixed by un-showing `.home` on the same tick the fade starts.
- OTP→Home timing tension (checkmark+morph totalling ~860-880ms vs. an
  originally-stated ≤700ms, later ≤900ms bound) was ALSO genuinely over
  bound at first (~905-920ms, confirmed real via the same no-screenshot
  diagnostic — chained `setTimeout` drift, not test overhead) — root-cause
  fixed by rebuilding the whole sequence onto one single
  `requestAnimationFrame` timeline (zero chained `setTimeout`s, every
  duration kept exactly as spec'd). Now: median 885.6ms/max 893.5ms normal
  speed; median 897.5ms/max 905.6ms under 4x CPU throttle (reported for
  visibility only, not bound-enforced under throttle) — zero blank/jump
  frames even throttled.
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
- Frame-strip PNGs (durable path, Owner reviewed directly):
  `C:\Users\Subhodeep\AppData\Local\Temp\claude\55729aecb0bd533d\737c1682-28a8-44c4-bcbf-5e3250c85180\scratchpad\ax-ess-fix-round-2-frames\`
  — **this is a session-local scratchpad path and may not survive a
  session/account restart** — if a fresh session needs these again, re-run
  `node scripts/check-attendx-ess-fix-round-2-frames.js` from the main repo
  (now merged in, no worktree needed).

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
| `a4e40e66e25841188` | feature/ess-fix-round-2 | Complete, merged into pc-10 | Idle |
| `ae9399de348ed1e45` | feature/manager-panel | Complete | Idle |
| (ess-pwa-polish-2's agent) | feature/ess-pwa-polish-2 | Complete | Idle |

## Pending Owner decisions/commands

1. **Clarify the `pilot_ap_punches`=0 finding** (local test with
   `AP_LOCAL_STORE=1` vs. a test against the real, older-code live site) —
   see "Live/deployed" section above.
2. **Deploy runbook execution** for `pilot-candidate-10` — ready whenever,
   unchanged since pc-9 (only new thing in pc-10 is client-side ESS fixes,
   zero new tables/env vars/migrations).
3. **A&P Native** (`feature/ap-wi-native`) is the one remaining active
   workstream — all 13/13 milestones done, mid-way through the final
   iframe-removal step. Once it hands off, the coordinating session merges
   + runs its own 3x gate + tags `pilot-candidate-11`.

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

## 2026-12-21 - ESS fix round 2b (skeleton removal) merged
- Merged feature/ess-fix-round-2 (ghost stand-in removed; card exit + header morph + Home rise overlap; logout: instant step reset + instant panel hide; Home header stays put, only content rises). Owner reviewed frame strips: OK.
- New assertions (frames suite 64/64): no empty-body frame (>=40% real UI under header), no stale step, checkmark >= home-ready (page-side timestamps). Verified they FAIL on the old JS.
- Pending: 3x full gate on the merge, then a NEW pilot-candidate tag (round 2b). A&P native takes the next number after it. pc-10 deploy remains on hold - do not deploy pc-10.

## 2026-12-21 - pilot-candidate-11 tagged (ESS fix round 2b)
- `pilot-candidate-11` -> `3db8d2f` (pc-10 + ESS round 2b only; no A&P native). Full gate 114/114 x3 (run 1 had a solo-retry-passed check-whatsapp-engine.js flake, logged in scripts/flaky-tests.md - recurring, unrelated, still to be fixed before new work).
- NOT pushed/deployed - Owner's own action. pc-10 stays on hold/superseded by pc-11. A&P native will be pilot-candidate-12.
- Added (separate commit fe01eb4): scripts/ap-pilot-punches-diag.js (read-only, SELECT-only) for the pilot_ap_punches=0 diagnosis; waiting for the Owner to connect Alcove_Tunnel + give live env values (AP_PILOT_MODE / AP_DB_TABLE_PREFIX / AP_LOCAL_STORE). Note: code read shows pc-2 ALREADY contains the SQL punch mirror, so "old live code" is not the cause.
- Gesture-bar colour: no change yet, waiting for the Owner's Android version.

## 2026-12-21 - Tag numbering decision + punch observability / face-registration gate (Owner approved plan, awaiting impact OK for the gate itself)
- **pc-11** (`3db8d2f`, ESS round 2b) - Owner is deploying it now.
- **pc-12 = `feature/punch-observability` lineage**: punch observability (`a2aca3b`, pilot SQL audit mirror) + 4 flaky-suite root-cause fixes (`9be6100`) + (once approved/built) the narrow face-registration gate (AP_PILOT_MODE=1 AND HR/owner AND `AP_FACE_REG_ALLOWLIST`). Small, urgent: live face registration is blocked today by the `AP_LOCAL_STORE=1`-only gate in `POST /faces`, which is why AR000356 shows "Face attendance: Not registered".
- **A&P native (`feature/ap-wi-native`) becomes pc-13** (was going to be pc-12). Local tag `punch-observability-1` is only an interim marker on the observability branch.
- Diag finding (read-only, live pilot DB): no `ap-face-template:*` and no punches at all in `pilot_ap_kv`; consistent with registration being impossible on live.
- Flaky fixes done at root cause (not retries): shared `data/wa-local-dedupe-store.json` across parallel tests (now per-process path), 2 live-HR-sheet tests moved out of the blocking gate to `check:live` (deterministic fixture version stays), fixed sleeps -> polling, timed mock -> controlled gate. Remaining entries in `scripts/flaky-tests.md` for other suites (integrations-ui, whatsapp-poll-scheduler, gateway-v1 ...) still open.

## 2026-12-21 - pilot-candidate-12 tagged (observability + face-registration gate + flaky fixes)
- Branch `feature/punch-observability`; gate 3x clean (116 suites, no flakes, 345s/346s/340s). Local tag only; push/deploy are the Owner's.
- Push: `git push origin "pilot-candidate-12^{commit}:refs/heads/main"`. Deploy env: AP_PILOT_MODE=1, AP_DB_TABLE_PREFIX=pilot_ap_, AP_KV_SQL_ENABLED=1, AP_FACE_REG_ALLOWLIST=AR000356, AP_LOCAL_STORE unset.
- Open: post-deploy smoke of pc-11 found live `/js/attendx-login.js` still == pre-round-2b commit 2224cdd (no `resetStepsInstantly`) - Owner to confirm deploy log `HEAD is now at 3db8d2f`. Next: A&P native = pc-13.

## 2026-12-21 - ESS fix round 3 (branch `feature/ess-fix-round-3`, off pc-12) - code done, awaiting Owner's strip review
- Commit `2259dc0`. Owner's 4 live-phone issues: (1) double splash - app's own `#axSplash` removed, first paint = flat #06294A (= manifest background_color); (2) CRITICAL "navy hero, no card until relaunch" - ROOT CAUSE: the card was only made visible by `.axl-ready`, added solely from `axSplash.onHideStart()`; when `/api/attendx/me` took longer than the splash's 1.5s ceiling the hide had already fired with no listener, so `.axl-ready` was never added (card/logo/title stuck at opacity 0). Now the card is in the first paint (CSS entrance animation, no hidden start state, no event gate); (3) sign-in bottom: card margin-bottom + `.phone` padding-bottom `calc(24px + max(env(safe-area-inset-bottom),16px))`, page scrolls when taller; (4) logout = continuous reverse morph (explicit header height animation instead of the min-height transition that made the header jump, title FLIP, logo/subtitle fade in during growth, card rises glued to the header edge).
- New: localStorage `axl-session-hint` + inline head script (`html.axl-hint`): installed-app users who had a session keep sign-in hidden (visibility only) while `/me` is checked - bounded 2.8s (JS) / 3.2s (pure-CSS fail-safe). Cleared only once `/me` confirms signed out (NOT on iframe pagehide - that also fires on a plain reload).
- Tests: `scripts/check-attendx-ess-fix-round-3-frames.js` (manual, screenshot-heavy like the round-2 frames suite; 112 checks at 412x915/360x800/360x640 - no empty-body, no stale step, no snap via per-rAF sampler, card in first paint with slow /me, SW-update launch, hint hung /me, sign-in bottom/scroll, CDP-screencast fine strip). Proven to FAIL on the pc-12 product code (card stuck hidden, 360x640 bottom cut) and pass on the new code. In-gate locks added to `check-attendx-login-ui.js` (65 checks). `check-attendx-ess-pwa-polish-ui.js`: the "splash present at first frame" assertion was replaced by the stronger inverse (no splash element + card in first frame) - not just deleted.
- Honest note: the per-rAF "no snap" sampler did NOT reproduce the old logout jump as a large header/card position jump on pc-12 code (max ~23px) - the old strip does show the full hero already in the 2nd screenshot and no title; the new strip shows a smooth growth. The sampler still guards a real regression class (any >60px single-frame lurch).
- Numbering proposal: ESS round 3 = `pilot-candidate-13`; A&P native moves to pc-14. Awaiting Owner OK before tagging.

## 2026-12-21 - ESS fix round 4 (branch `feature/ess-fix-round-3`, tag `pilot-candidate-14` after the gate)
Owner's pc-13 live-phone findings + the WI Face Registration popup. **No `demo-engine.js` change** (so no
approved-patch whitelist entry): everything is overlay CSS / parent JS.
- Sign-in bottom: `.phone` min-height now `100svh` and reserves >=96px under the content (card + safe area).
- Keyboard: new shared `public/js/ess-keyboard.js` (visualViewport on the TOP window, scrollIntoView, no
  `interactive-widget` meta) loaded by sign-in AND Home; Home sheets lifted above the keyboard; nav stays fixed.
- Logout: parent wraps Home's `essLogout` - sheet slides out + Home fades (190ms, linear) while the header grows (overlap).
- Bottom nav: Material 3 overlay in `ess-viewport.css` (80px+safe, 24px icon, 12px label, 64x32 pill, 56px FAB, >=48px targets).
- WI Face Registration popup: `workforce.js` now posts the REALLY-visible window (below the sticky bar) and re-posts it
  when the iframe height changes; `console-wi-theme.css` caps the sheet inside it with internal scroll.
- New gate suites: `check-attendx-ess-fix-round-4-ui.js` (116 checks; fails 4 on the old login script),
  `check-attendance-payroll-face-reg-popup-ui.js` (32; 24 fail on the old files). Evidence mode:
  `AX_R4_STRIPS=1 AX_FRAME_STRIP_DIR=<dir>` -> PNGs in `_frames-r4/`.
- Open: gesture-bar colour (Owner's Android version pending); Face Registration page text still says "small profile thumbnail".

- Face Registration popup follow-up (round 4): Save+Cancel footer row under consent (Save disabled until photo + consent); NO thumbnail stored anywhere (demo-engine.js patches whitelisted in check-attendance-payroll-demo-sync.js; old localStorage thumbnails cleaned on load); banner text now "Only a 128-number face template is stored. No photo or thumbnail is stored."

## 2026-12-22 - ESS fix round 5 (branch `feature/ess-fix-round-3`, tag `pilot-candidate-15` after the gate)
- Sign-in: header unchanged (360px / OTP 250px); only the white card moved up (card top = subtitle bottom + 18px, margin -127 / -17 small). OTP step card = EXACT same top (0px deviation in every frame). `attendx-login.css`.
- Nav (spec replaced the round-4 80px one): 60px + safe-area, icon 22, label 10, FAB 54, pill 56x28, touch >=48. `ess-viewport.css` only.
- Logout: ROOT CAUSE of the double morph = reverse finished before a slow logout request, `/me` still saw a session -> `goHome()` + the old iframe's late pagehide started a 2nd reverse. Now `waitForLogoutDone` (8s ceiling) before `/me`, old iframe removed, pagehide of a stale frame ignored; `.small` (OTP header) dropped at the start of the reverse (was left over after an OTP login).
- Session launch flash: ROOT CAUSE = `axl-pending` removed while Home was still fading in -> sign-in card showed through. New `axl-home-up` keeps the card hidden until the fade ends; hint cleared only on a real 401/403.
- Test: `check-attendx-ess-fix-round-5-ui.js` (56 checks, in UI_CHECKS). Evidence: `_frames-r5/`. No demo-engine.js change.
- Report-only (no change): engine takes FIRST IN + LAST OUT (attendanceEngine.getSessionsForDate / punchService); ESS keeps the Check-out button after a check-out and says "An extra check-out just updates your check-out time" (punch log) and "Left early by mistake? Check out again ... the last check-out is counted".
- Round 5b (reopen strip feedback): the white first strip frame = harness (screencast starts on about:blank before the app's first paint; the app's first paint is flat #06294A) - the strip now drops frames before the first painted one. Navy header + EMPTY grey body frames were real: Home's panel faded in while the iframe was still opacity 0 (own .25s transition started later on `.ready`). Fixed in `revealHomeIfHidden` (iframe made opaque in the same tick, ONE fade). New assertion: whenever any of Home is on screen its iframe is already fully opaque (0 empty-body frames). Suite 57 checks.
- Round 5c (reopen ghost header): on reopen the SHELL header (`.top` + `#axHdrMeta` chip) showed through Home's fade next to Home's own header (two headers, different size). `#axLoginView.axl-home-up .top,#axHdrMeta{visibility:hidden}` - flat navy -> Home, one header. Assertions: no frame with the shell header visible while Home is still fading (was 17 ghost frames), and never 2 "Alcove AttendX" titles per frame. Suite 59 checks.
- Round 5d (reopen white flash): the whole LIGHT Home panel faded in over the navy page (navy -> pale -> navy). Now the panel backdrop is flat #06294A while Home (`axl-home-up`), and only the iframe CONTENT fades in (`revealHomeIfHidden`). Real-pixel assertions (CDP screencast, no fixed sleeps): header zone (top 84px) never lighter than navy/its own final colour by >15% of range (old: +60%), whole-screen brightness never dark->light->dark (old: 34 -> 241 -> 218). Note: Home's own header is by design lighter than flat navy (gradient, lum ~88 vs 34) so the bound is navy-or-final. Suite 61 checks.

## 2026-12-22 - ESS fix round 6 / pc-16 = A (bugs) + B (nav) (branch `feature/ess-fix-round-3`)
Owner's pc-15 live review. pc-16 = **A1 + A2 + A3 + B only** (ESS-only, no SQL). C (outdoor duration/window/cancel) is pc-17, D (outdoor punch location + report, 2 new SQL tables - pilot create only with Owner OK + backup) is pc-18.
- **A1 grace vs late (Owner rule):** a shift WITH a grace window shows only Grace (grace used up = "Half Day (grace used up)"), a shift without one only Late - never both. Labels/counts only; engine status/payroll unchanged. ESS (`demo-engine.js`, 13 whitelisted label/count patches: new day flag `gs`, `summ().late` excludes grace-shift days, `lateAny` keeps punctuality, insights Late card hidden on a grace shift, day sheet/day row/attendance list/team-today/legend) + server (`attendanceEngine.evalDay` sets `r.gs`, `summ` late/lateAny, `overviewService` late-today). The Late & Grace report is unchanged on purpose (it lists both events explicitly). Manager panel was already exclusive (`shiftHasGrace`). Lock: `scripts/check-attendx-ess-fix-round-6-ui.js`.
- **A2 keyboard on OTP/sign-in:** while the keyboard is up the sign-in hero brand block collapses (height+fade) instead of the page scrolling the logo half off; the keyboard reserve moved from `body` (flat dark block) to `.phone`; `ess-keyboard.js` waits ~620ms for the collapse before it may scroll (login only). Lock: `scripts/check-attendx-ess-fix-round-6-signin-ui.js`.
- **A3 Verify with the keyboard open:** `waitForKeyboardClose` now waits for the keyboard to be really closed, the document back at scrollTop 0 and the hero's CSS transitions finished (ceiling 1400ms) before the morph. ROOT CAUSE of the "ove AttendX" frame found while testing, present on EVERY verify (not only with the keyboard): `flip()` inverted the full-width h1 BOX with a non-uniform scale, so the first animated frame showed the title ~2x too big and shifted left (text from x=-141). New `flipText()` (text-bounds, uniform scale) is used for the forward title move only; the approved reverse (logout) morph still uses `flip()`.
- **B nav:** bar 61px (+safe area), icon 23, label 12 (nowrap), centre + 55, pill 58x29, tap >=48. Labels fit on one line at 412x860 and 360x640 (asserted) - no label shortened ("Leave/WFH" kept). Round-4 nav spec updated to the new numbers.
- Whitelist: 13 new entries in `check-attendance-payroll-demo-sync.js` (all UI/label/count, no server/face/punch logic).
