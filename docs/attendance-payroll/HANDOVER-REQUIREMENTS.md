# Attendance & Payroll — Handover Requirements (single source of truth)

This file exists because Claude Code sessions do not survive an account switch
(5-hour rate limit). Every standing rule and every real decision made in chat
across many sessions is recorded here so a brand-new session can recover full
context in minutes instead of re-asking the Owner. **Update this file the
moment a new decision is made in chat — this is the only place that decision
is durable.** For live/in-progress status (what's committed, what's paused,
what's pending), see `SESSION-STATE.md` instead — this file is the *rules and
specs*, that file is the *current state*.

Owner = Subhodeep, repo Owner, employee code AR000356, communicates in
Bengali/English mix. Operates in "Auto Mode" — bias toward acting without
stopping, but still ask (AskUserQuestion) when genuinely blocked on a call
only the Owner can make, especially anything touching shared/security code,
architecture reversals, or scope/budget changes.

## 1. Standing rules (apply to the coordinating session AND every agent)

- **Push/merge-to-main/deploy = Owner's own action, always.** The
  coordinating session merges feature branches into the integration branch,
  runs gates, and moves `pilot-candidate-*` tags — but never runs
  `git push origin "<tag>^{commit}:refs/heads/main"` and never touches the actual Alcove Deploy
  "Deploy now" button. That is explicitly reserved for the Owner.
- **One full gate (`node scripts/run-pre-push-checks.js`) must pass clean
  before each commit** that a human will rely on; **3 consecutive clean full
  gates against the exact same commit, with a genuinely clean working tree**,
  before any `pilot-candidate-*` tag move/creation. (A trivial, non-functional
  diff — e.g. `scripts/flaky-tests.md`'s own auto-logged timestamp — does not
  reset the 3x counter; commit it and keep going.) Exception: the Owner can
  explicitly authorize a lighter bar (e.g. "1x gate") for a small, narrowly-
  scoped follow-up commit — only when he says so explicitly, never assumed.
- **Only ONE full gate / heavy Playwright run across the WHOLE project at a
  time** — the coordinating session queues/sequences this across itself and
  every parallel agent. Before starting one, check no other gate/heavy job is
  already running (check for live `node.exe` processes / listening ports).
- **One logical commit per item; never `git add -A`** — stage specific files.
  Commit messages end with `Co-Authored-By: Claude Sonnet 5
  <noreply@anthropic.com>`.
- **Never restart/stop the Owner's own dev server (port 3000)** without being
  told. Any throwaway local server an agent spins up must use its own
  assigned port (see "Port assignments" below) — never 3000.
- **Package installs need the Owner's explicit approval** (e.g. `npm install
  web-push` was asked and approved; don't assume a future install is
  pre-approved).
- **Secrets**: never print/log/commit any secret value (passwords, API keys,
  VAPID private key, session secrets, SQL credentials). The Owner sets these
  himself in `.env.local` / the real deploy platform's env vars.
- **SQL safety, hard-locked by prefix**: `test_ap_` = anyone, any time,
  real-SQL testing. `pilot_ap_` = the live pilot's real data — background
  agents are **structurally forbidden** from running any setup/backup script
  against it themselves, even with the Owner's advance approval in principle
  — only the **coordinating session** executes those commands, and always
  backup-first. `ap_` = production — never touched by anyone in this project
  phase. Every real SQL script in this app already has its own structural
  guard (`apSqlClient.resolveTablePrefix()`) that throws if
  `AP_PILOT_MODE`/`AP_DB_TABLE_PREFIX` don't agree — trust that guard, never
  bypass it.
- **WI/SUBH shared-file changes**: if a change touches a file shared with the
  separate SUBH assistant panel or the base Workforce Intelligence app
  (`workforce.js`, `workforce.html`, shared CSS tokens, etc.), show the Owner
  the diff/summary explicitly — don't silently fold it into an A&P-only
  commit.
- **Face match score / biometric detail is never shown to the employee** —
  only to HR/Owner via explicit debug tooling. Reject-reason detail for an
  employee-facing message must stay generic ("Please use your real face..."),
  never a numeric score.
- **Test the real route, not a side script**, wherever a live-server
  investigation is needed (e.g. a `GET /faces/:empCode/debug` route added for
  investigation, not a disconnected one-off script).
- **No half-finished/half-deployed features.** If a server route exists with
  no client UI to trigger it, that is NOT "done" — "done" means usable
  end-to-end by a real manager/employee, with a real test proving it.
- **Never weaken an assertion or loosen a timeout** to paper over a
  flaky-under-load test. If something is flaky, say so explicitly
  (`scripts/flaky-tests.md`) rather than silently loosening it.
- Any test script that opens a real browser/HTTP server/DB connection must
  call `process.exit(...)` **unconditionally** on every path (success and
  failure), plus a hard overall timeout guard — a 6-times-repeated hang-bug
  class in this project; don't introduce another instance.
- **`demo-engine.js` patch-whitelist discipline**: any edit to that file
  needs a matching entry in `scripts/check-attendance-payroll-demo-sync.js`'s
  `patches` array, self-verified to reconstruct the file byte-for-byte before
  committing. The A&P-native rebuild makes **zero edits** to `demo-engine.js`
  ever (see its own section below) — this rule is really about the ESS/
  Manager-Panel/Push-Notifications lineage.
- **Shared-code changes (attendanceEngine.js, apHolidaysService.js,
  coLedgerService.js, effectiveApproverService.js, employeeService.js, or
  anything else read by multiple features) always need**: (1) a short plan
  sent to the Owner first — what changes and why — before touching it; (2) a
  before/after response-diff test proving byte-identical output across every
  real consumer (ESS Home/Today, console Overview, Manager Panel bootstrap,
  payroll muster, late/grace/OT parity, leave balance, comp-off — whichever
  apply); (3) no merge if any result differs.
- **Agent hygiene**: each background agent works ONLY in its own git
  worktree, ONLY on its own branch. Never merges/tags/pushes itself — hands
  back to the coordinating session. Before any destructive git operation,
  check `git status` first. The git stash stack is shared across worktrees —
  never bare `git stash`/`git stash pop`.
- **Commit cadence (NEW, 2026-12-19 account-switch-safety setup)**: every
  agent (and the coordinating session) commits a `WIP:`-prefixed commit on
  its own branch after every logical step, never more than ~30 minutes of
  uncommitted work outstanding. Each agent maintains its own running progress
  note at `docs/agents/<branch-name>.md` (create it if it doesn't exist),
  appending a short dated entry at each commit — this is IN ADDITION TO full
  commit messages, not a replacement.
- **Checkpoint protocol (NEW)**: if the Owner sends the literal word
  "checkpoint" (to the coordinating session or directly to an agent), stop
  current work at the next safe point, make a `WIP:` commit, update
  `SESSION-STATE.md` (coordinating session only) and the agent's own
  `docs/agents/<branch>.md`, stop any of that agent's own background
  processes (never port 3000), then reply "checkpoint done".

## 2. Port assignments (never collide, never touch 3000)

| Branch/agent | Port |
|---|---|
| Owner's own dev server | 3000 (never touch) |
| feature/push-notifications | 3400 |
| feature/ess-one-app | 3500 |
| feature/ap-wi-native (A&P Native rebuild) | 3600 (original embed branch), 3700 (rebuild agent) |
| feature/ess-pwa-polish-2 | 3800 |
| feature/manager-panel | was 3300 originally; merged, now inactive |

## 3. Employee app (ESS) — AttendX, one single-page app

- **One app, one page**: login and Home are the SAME document/SPA — never a
  reload/navigation between them. `src/views/attendx.html` is the real shell;
  `src/views/attendx-demo.html` is Home's own iframe document loaded inside
  it (confirmed non-templated, pure static shell markup despite living under
  `/api/attendx/app`).
- **Login → Home transition**: OTP 6th-digit auto-submit → blur the OTP input
  immediately (keyboard starts closing) → wait for `visualViewport` resize
  (keyboard actually gone, capped 300ms) → THEN begin the transition. Home's
  full data must be built hidden first, then revealed all at once — no
  blank/white flash, no half-covered-by-keyboard reveal. Visual: login hero
  collapses into header, title slides+scales into header position, login
  card fades out, Home cards stagger-rise, bottom nav slides up — mirrors the
  existing logout-reverse transition (`public/js/attendx-login.js`'s
  `playForwardTransition`/`playReverseTransition`), reuse that machinery,
  never build a second parallel transition system.
- **No visible loading states, ever**: no skeleton cards, no gray/gold nav
  placeholder boxes before real icons paint, no header spinner during a
  background refresh. Reopen with an existing session must show Home FULLY
  painted from the IndexedDB cache (`public/js/attendx-data-cache.js`) in
  ≤500ms; only a genuinely cache-less first-ever open may show the splash a
  little longer (max ~1.5s) — never a skeleton either way.
- **Color rule**: "AttendX" text is always the exact same color/token
  everywhere (icon, system splash, app's own splash, sign-in) — derive from
  the real sign-in CSS token (`public/css/attendx-login.css`, `--gold:
  #FDCD0C`), never a second hardcoded copy. "Alcove" is always white. Any
  matching background reuses the sign-in hero's exact gradient
  (`#06294A → #0A3E6E → #0B5591`) plus its orb decorations.
- **App icon**: being decided — two candidate designs built (Option A:
  two-line "Alcove"/"AttendX" wordmark; Option B: "AX" monogram), both at
  48/72/192/512px, previewed next to the real sign-in screen. Owner is
  reviewing before choosing (see `SESSION-STATE.md` for exactly where this
  stands and the preview file paths).
- **Splash screen**: manifest `background_color`/`theme_color` both
  `#06294A` (matches icon/gradient start, no OS-splash color jump). App's own
  first-paint splash: gradient+orbs+gold-dot animation, two-line "Alcove"/
  "AttendX" text (same tokens), ~600-900ms. No session → smooth hand-off to
  sign-in. Session exists → direct shared-element transition to Home, no
  skeleton ever.
- **Service worker / cache** (`public/attendx-demo/sw.js`, merged by the
  coordinating session from two originally-separate halves — see
  `SESSION-STATE.md`'s merge-history note): app-shell-only cache-first +
  stale-while-revalidate, NEVER caches `/api/*` except the deliberate static
  exceptions (`demo.css`, `ess-theme.css`, `/api/attendx/app` itself, which is
  genuinely non-templated shell markup). New SW version installs and WAITS —
  only activates via an explicit client-sent `SKIP_WAITING` message at a safe
  moment (visibilitychange-hidden or 10-min idle) — **never mid-session**,
  this exact bug (unconditional `skipWaiting()` on install) was found and
  fixed twice (once in ess-one-app's own build, once again when merging
  push-notifications' separate half which had the same bug independently).
- **Install prompt**: Android Chrome tab → capture `beforeinstallprompt` →
  dismissible Home soft-card ("Install Alcove AttendX — opens like an app")
  + a More-screen "Install app" entry, both hidden once actually installed.
  iPhone (no `beforeinstallprompt` API at all) → a Share/Add-to-Home-Screen
  text guide instead.
- **Profile photo**: real `/api/attendx/photo` GET/PUT/DELETE routes
  (pre-existing), wired to the client in the ess-one-app round — optimistic
  UI with rollback-on-failure, folded into the IndexedDB cache. Feature flag
  `AP_ESS_PROFILE_PHOTO_ENABLED`, default OFF. `pilot_ap_profile_photos`
  table creation is Owner-pre-approved (backup first, then create) — executed
  by the coordinating session only, when the Owner is ready.
- **Bottom-nav icon size**: CORRECTED 2026-12-20 after re-verifying against
  the real live code (this bullet was stale) — a 19px-Home/20px-others size
  change DID ship, but was then itself REVERTED back to uniform 22x22 for
  all 4 icons per a later direct instruction (`git show 68a2a54`, see the
  "ESS LIVE POLISH item 5" patch comment in
  `scripts/check-attendance-payroll-demo-sync.js`). Current real state:
  all 4 bottom-nav icons are 22x22. Home icon SHAPE: simple house outline
  (`M3 11l9-8 9 8M5 10v10h14V10`), that part was NOT reverted —
  matching the Manager Panel's own Home icon — only the `d` attribute
  changed, nothing else about that icon or any other bottom-nav icon.
- **Check-in button color, Smart Insights shift-wise rework, LOP card
  removal, pay-cycle default fix**: all shipped in the "ESS live polish"
  round (8 items), merged into `pilot-candidate-6`.

## 4. Push notifications (Web Push PWA)

- Library: `web-push` npm package (MIT, Owner-approved install).
- Feature gate: `isPushFeatureEnabled()` ⟺ all 3 of `AP_VAPID_PUBLIC_KEY`,
  `AP_VAPID_PRIVATE_KEY`, `AP_VAPID_SUBJECT` are set. The Owner generates
  these himself (`npx web-push generate-vapid-keys`) and sets them directly
  in Alcove Deploy — never pasted into chat, never set by an agent.
- SQL: `{prefix}push_subscriptions`, unique-keyed by `endpoint_hash`
  (SHA-256 of the real endpoint — Owner-approved deviation from a raw
  `UNIQUE` index on the endpoint text, to sidestep MySQL's key-length
  ceiling). `pilot_ap_push_subscriptions` creation is Owner-pre-approved
  (backup first) — coordinating session executes, not an agent.
- Owner's explicit decisions from review: (1) "Request decided" notification
  tap opens the SPECIFIC request's own detail (not just the generic list) —
  `openPushRequestDetail(meta)`, reusing the existing per-request card
  renderer; comp-off credit decisions (no `id`) correctly fall back to the
  plain list. (2) The daily team-summary must evaluate each member's own
  shift/holiday/week-off — a new `weekOff` bucket, distinct from
  `notMarked`. (3) "Send test notification" button is visible ONLY to the
  real WI Owner (`sectionAccessService.isOwnerEmail()`), not the generic
  pilot-employee list.
- Service worker: merged into the SAME file as the shell-caching SW (see
  section 3) — only `push`/`notificationclick` handlers, registered at the
  single combined `/attendx-sw.js` route (the old, separate
  `/attendx-push-sw.js` route no longer exists post-merge).
- Manifest: `pushService.buildWebManifest(base)` is the one dynamic builder
  used in production (preferred over any static manifest file stand-in a
  sibling branch may have built, per that branch's own merge note).

## 5. Manager Panel ("Switch to Manager") — STATUS: COMPLETE, merged

Full original brief (sections A–K) plus a later "extra MUST" addendum — ALL
now done end-to-end (server + client UI + real test) except 3 explicitly
Owner-signed-off exceptions:
  (a) lightweight CSS crossfade for the Employee↔Manager switch, NOT reusing
      ess-one-app's FLIP/shared-element transition (different interaction
      shape — repeatable symmetric toggle vs one-shot hero-morph reveal).
  (b) manager code stays inside the single `demo-engine.js` bundle, NOT
      code-split into a separate lazy chunk.
  (c) "Outdoor duty days" report type always returns count 0 — a real,
      Owner-approved, documented gap (`attendanceEngine.js`'s day-level
      output doesn't track outdoor status; not worth expanding that shared
      engine for this one report column).

Key structural rules that governed this build (keep in mind if anyone ever
touches Manager Panel code again): one single-page-app, 2nd access level —
NEVER `location.href`/reload to switch roles, `pushState`/`popstate` so the
phone back button reverses the switch; shared IndexedDB cache layer and
service worker with the employee app (`attendx-data-cache.js`/`sw.js`) —
never a separate cache/worker for manager data; idle-time prefetch of
manager bootstrap data once `hasMgr(ME)` is true; instant cached-render +
silent background refresh on reopen; no full-page spinners (≤300ms themed
skeleton on first-ever load only); self-approval always blocked **server-
side** (403), not just hidden client-side; Send-back/Reject always require a
reason, enforced through the actual UI path (`mgrDecide`), not just the
server route (a real, serious gap found and fixed during the final audit —
the server-side 403/reason-enforcement test had only proven the route
enforces it, never that a real UI tap reached that enforcement). Production-
mode Playwright testing (NODE_ENV=production, real `/p/workforce-intelligence`
base path, AP_LOCAL_STORE off, 120-member synthetic team, 50ms-interval
frame screenshots, ≤300ms cached/≤800ms cold switch, ≤100ms tab-switch, a
static guard against demo-name leakage, a post-deploy smoke-check).

## 6. Holiday/week-off, comp-off, and shift-wise grace/late rules

(These predate this handover file and were implemented in earlier rounds —
summarized here as the authoritative current behavior, not re-litigated.)

- **HO shift (FLEXI 09:00–18:30)**: grace window, 6th late-arrival-this-cycle
  occasion → forced Half Day. Grace-excused lateness (within the grace
  window) does NOT cap the required-OUT time even if it runs past shift end
  — by design (a documented, deliberate decision: "that is NOT impossible, it
  only means completing the day runs a little past the shift's nominal end
  time").
- **Sales shift (FLEXI 09:30–19:00)**: no late-count/deduction at all; IN
  after the max-in cutoff (10:30) is an unconditional Half Day regardless of
  hours worked — no grace, no partial credit.
- **Site shift (FIXED 08:00–18:00)**: every late arrival gets its own message
  ("Late arrival recorded: Nth this cycle"); every 3rd/6th/9th... occasion
  ALSO gets a second, separate deduction-count message. Lates-per-deduction
  = 3 (`INT(lates/3)` days deducted).
- **Comp-off**: earned from OT or a worked weekly-off/holiday day. Site OT
  and weekly-off/holiday-worked credit go through a real Pending→Approved/
  Rejected approval workflow (HOD/HR), 30-day validity from the GENERATION
  date (not the approval date) once approved; rejected = no credit, ever.
  WFH-on-holiday/weekly-off comp-off keeps its own, separate, auto-approved
  behavior (unchanged, explicit Owner instruction) — this is the one
  comp-off path that is NOT gated behind the approval workflow.
- **Late/Grace/OT Phase 2-5** work (the detailed message-text rules, OT
  threshold/rounding, very-late-cutoff field, report tabs) was planned in a
  separate design doc (`docs/attendance-payroll/PLAN_late_grace_ot.md` if
  present) — check `ROADMAP.md` for its current phase status; it was
  explicitly deferred to AFTER the pilot goes live (not pilot-blocking),
  per Owner instruction, since the current A&P-native/Manager-Panel/ESS-PWA
  work took priority.

## 7. A&P Native rebuild (replacing the iframe+postMessage embed)

**North star** (apply to EVERY section): "As if this section had been built
as part of WI itself, at the same time as the rest of WI." From the console
(`demo-engine.js`'s console mode) take ONLY the design concepts/feature
list/flows/client-side logic (filter, search, approve/send-back/reject,
edit, assign, validation, empty states) — then WRITE these fresh in WI's own
code style. Never copy-paste the console's HTML/CSS/JS verbatim. Look & feel
must be 100% WI-native (WI's own components/tokens/naming/page structure/
sheets/toasts/back-button behavior) — zero trace of the console's own visual
identity (no purple boxes, no off-brand fonts). Business logic (grace/late/
half-day/comp-off/approver/policy) always from the SAME server API, never
re-derived client-side. Litmus test: if a section ever feels like "a
different app embedded here," that IS a bug.

**Why native instead of iframe**: the original iframe+postMessage embed
(commit `4bd5f5c`) hit real, visible UX bugs live (blank-frame flicker,
header loss, non-native sheets, janky scroll, lost scroll position). The
Owner rejected "just patch the iframe" and chose native, reusing the OLD
hand-built hub (`public/js/attendance-payroll.js`, shelved one day earlier in
favor of the iframe, already WI-style-parity-complete) as the structural
BASIS rather than rebuilding style parity from scratch.

**Build order** (daily-use-first, 13 Owner-specified milestones — note: the
agent separately tracks "17" as its own finer-grained *view* count, a
different unit, not a scope disagreement — see `SESSION-STATE.md` for current
per-milestone status):
scaffolding+hub+Setup status → Overview → Leave/WFH/Outdoor Applications →
Department HODs+Organisation re-wire → Reporting Head Override → Face
Registration → Shifts+Leave Assignment → Office Locations+Holidays →
Flagged Punches → Device Management → Reports (Late/Grace/OT tabs) → Policy
Engine (attendance-rule scope ONLY — if it entangles with SUBH's shared
greeting-template system, stop, don't touch that part, note it in
ROADMAP.md as deferred) → Audit Trail.

**Testing budget** (Owner-approved cut from an original 20-30h estimate to
~8-10h): ONE shared "section contract" Playwright harness
(`scripts/check-attendance-payroll-section-contract.js`) run in a loop
across every section, checking 7 universal invariants (no blank frame on
open/back-nav — 50ms-sampled, WI header always visible, CLS≈0, sheet/scrim
viewport-fixed and stable, scroll/search/filter state restored on back-nav,
first paint ≤100ms cached/≤300ms cold, WI design-token check). Full deep
end-to-end tests ONLY for daily-use sections (Leave/WFH/Outdoor decide
flows, Face Registration upload+live-camera+consent, Shifts edit+assign,
HODs refresh+search, Reporting Head Override set+remove, Holidays add+edit).
Every other section: contract harness + one smoke test. Visual proof: one
screenshot per section vs. an existing SUBH Settings page using the same
tokens — explicitly NOT pixel-diff testing.

**`demo-engine.js` gets ZERO edits on this branch, ever** — it's also the
live employee AttendX app and must not regress; re-read its CURRENT state
fresh before porting each section (other agents are actively editing it on
their own branches in parallel). No server/API logic changes — reuse the
exact existing endpoints.

**Perf corrections made mid-build** (both Owner-approved, both closed): (1)
Overview API was 5-7s for 433-500 employees — fixed via a per-day server-
side aggregate cache (invalidated per-affected-employee only, never a full
recompute) + client-side stale-while-revalidate + idle prefetch, now
≤100ms warm. (2) Cold-load was still ~7-8s due to `apHolidaysService.
isHoliday()` doing one uncached Redis GET per employee per day (500
identical round-trips) — fixed via in-memory memoization inside
`isHoliday()` itself (NOT inside the shared `attendanceEngine.js`), 6
Owner-specified conditions (full-signature cache key, 5-min TTL safety net,
every write path incl. bulk-import clears it, never caches an error/miss,
before/after response-diff across 7 real consumers, 1-second same-instance
propagation test) — now 97-140ms cold, 60-110ms warm, both targets met.
These were real, substantial, UNPLANNED work that moved the total estimate
from ~35-40h to ~50-60h — see `SESSION-STATE.md` for the current number.

**No partial/half-migrated deploy** — the iframe mount + bridge code is
removed only once EVERY section is native AND the full harness is green,
one atomic cutover, never a rolling one.

## 8. Live state, tags, pending items

See `SESSION-STATE.md` for the moment-to-moment live picture (this section
exists only to point there — don't duplicate it here, it will drift).

## 9. ROADMAP-later (explicitly deferred past this pilot-readiness push)

- Late/Grace/OT Phases 4-5 (detailed report tabs, full message-text rollout)
  — after pilot, not pilot-blocking.
- SQL wiring for the ~20 remaining design-only tables (device_bindings,
  face_registrations meta, holidays, comp_off beyond what's already wired,
  shift/policy/rule_versions, section_access, etc.) — "before go-live (25
  Jan)" per ROADMAP.md's own list; check that file for the current item-by-
  item status.
- Adaptive face-template auto-add (FACE_SECURITY #12) — explicitly HOLD
  until after pilot, so a conservative threshold can be chosen from real
  pilot data first.
- Old hand-built hub (`public/js/attendance-payroll.js`) full removal/
  cleanup — deferred until the A&P-native rebuild is fully live with no
  issues (it's the rebuild's own structural basis right now, see section 7).
