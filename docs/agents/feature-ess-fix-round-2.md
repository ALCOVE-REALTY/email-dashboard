# feature/ess-fix-round-2 - progress notes

Branch base: `pilot-candidate-9` (`c60b109`). Scope: 4 Owner-reported live bugs
in the AttendX employee PWA (double splash on launch, OTP-verify->Home grey
skeleton, logout->sign-in blank frame, safe-area/overscroll footer issues).
See the task brief for full detail; this file is a short dated log for
account-switch/session-restart recovery, not a design doc.

- 2026-12-20: Branch created from pilot-candidate-9 (c60b109). Read current
  attendx-login.js/attendx-login.css/attendx.html/attendx-demo.html state
  (do not trust the task prompt's own description as byte-exact).
- 2026-12-20: Issue 1 (double splash) fixed - #axSplash now shows the real
  manifest icon on a flat #06294A background (pixel-matches the system
  splash) instead of gradient+orbs+wordmark; sign-in screen's own brand/card
  entrance moved from an independent on-load CSS animation to a JS-driven
  `.axl-ready` state synchronized to the splash's own hide (attendx-login.js
  axSplash.onHideStart()).
- 2026-12-20: Issue 2 (OTP->Home skeleton) fixed - root cause was the ghost
  stand-in's stagger-in starting independently of (and usually finishing
  well before) the real Home content-ready signal. goHome() now waits for
  BOTH the real content-ready message (strengthened in attendx-demo.html to
  also await document.fonts.ready + image decode) and the employee name
  before revealing anything; a ~200ms checkmark then plays, then the ghost
  choreography + real-content crossfade happen back-to-back with no further
  wait.
- 2026-12-20: Issue 3 (logout blank frame) fixed - a `pagehide` listener on
  the Home iframe's own contentWindow (attached once real content is
  confirmed loaded) now starts the reverse transition the instant the frame
  begins navigating away, instead of waiting for a full nested page load to
  finish. Zero changes to the sync-guarded demo-engine.js/demo.css.
- 2026-12-20: Issue 4 (safe-area/overscroll) fixed - overscroll-behavior:none
  app-wide via a new ess-viewport.css (kept separate from the byte-for-byte
  synced demo.css and the colors-only ess-theme.css, same convention as
  manager-panel.css) + safe-area-inset-bottom padding on the ghost bottom
  nav. Found+fixed a self-inflicted regression: an explicit height:100dvh on
  html/body broke the existing "page scrolls when a large font/short
  viewport needs more room" behaviour (Chromium undercounted
  documentElement.scrollHeight) - dropped the explicit height, kept only
  overscroll-behavior.
- 2026-12-20: All targeted suites green (check-attendx-login.js 36/36,
  check-attendx-login-ui.js 52/52 after a legitimate test-wait fix,
  check-attendx-ess-pwa-polish-ui.js 14/14, check-attendx-ess-live-polish-ui.js
  31/31, one-app cache/sw/tabswitch/transition-ui all green, demo-sync guard
  260/260 unaffected). Production-like Playwright frame-strip/assertion suite
  (the brief's own mandatory test) still to write and run.
- 2026-12-20: Drafted + (after coordinator go-ahead) ran the production-like
  frame-strip suite (scripts/check-attendx-ess-fix-round-2-frames.js) - real
  server, NODE_ENV=production, real OTP sign-in. Owner corrected the OTP->Home
  timing test bound from a flat 700ms to 3 assertions (first-movement <=100ms,
  data-ready->visible <=900ms, no idle frame-to-frame gap >150ms) - kept the
  full choreography exactly as specified, did not compress it.
- 2026-12-20: The real test run surfaced 3 further genuine bugs the earlier
  mocked UI tests never exercised: (a) a ghost-bottom-nav "flash" on logout
  (playReverseTransition hardcoded opacity:1 as its start keyframe for an
  already-invisible element - fixed with an implicit-start single-keyframe
  animation), (b) demo-engine.js's essLogout() navigating the SAME iframe to
  a nested copy of the sign-in page, which could bleed through or leave a
  blank gap before the parent noticed - fixed with a tiny, additive
  postMessage('ax-logout-started') sent before essLogout()'s own fetch even
  begins (registered as approved patch #258 in check-attendance-payroll-
  demo-sync.js, pure UI-timing, zero logic/security/data change), (c) an
  artificial 180ms wait-for-meta-fade before home-hide in
  playReverseTransition, removed (meta/iframe/ghost all fade concurrently
  with the hero growing back now, same exact-reverse order, no blocking
  wait). Final frame-strip run: 45/48 checks pass; 3 known, explained
  near-misses remain (see final report) - no assertion was weakened to reach
  this.
- 2026-12-20: Owner asked for rigorous proof before merge: a no-screenshot
  (requestAnimationFrame + performance.mark) diagnostic
  (scripts/check-attendx-ess-fix-round-2-nocapture-diag.js), 10 runs each.
  Found + fixed a REAL (not noise) ~30-50ms blank-paint window at the very
  start of every logout - playReverseTransition() waited an extra 40ms
  before un-showing `.home`, after the iframe was already force-hidden -
  fixed by un-showing `.home` on the same tick as the fade animations
  start. Re-verified 0/10 blank-paint runs after the fix, confirmed
  directly via real screenshots too. OTP->Home timing (~905-930ms,
  median ~911ms) confirmed genuine (NOT capture noise) even with zero
  screenshot overhead - full per-step breakdown: namePromise latency
  negligible (~0.2ms), ~200ms checkmark pause reliably fires at
  ~201-216ms, ~680ms choreography reliably fires at ~687-706ms - real,
  structural setTimeout scheduling overhead compounding across 3 nested
  timers, not a defect. Left the Owner's own exact specified durations
  unchanged pending his call. Final frame-strip suite re-run: 46/48 pass
  (both remaining failures are this same, now fully explained, timing
  overage - zero blank-frame failures left).
- 2026-12-20: Owner's decision on the timing overage: fix the root cause
  (chained setTimeout drift), not the bound or the durations. Rebuilt the
  whole OTP->Home sequence onto ONE single requestAnimationFrame-polling
  timeline (runSequence()), every step an absolute offset from one shared
  start timestamp - zero chained setTimeout left anywhere in this sequence;
  per-ghost-card stagger uses WAAPI's own native `delay` option instead.
  Durations unchanged (200/200/480/260/160ms etc.) - only the scheduling
  mechanism changed. Verified via the no-capture diagnostic, 10 runs each:
  normal speed now median 885.6ms/max 893.5ms (was ~908-912/~915-930,
  comfortably under the 900ms bound now); CPU-throttled 4x median
  897.5ms/max 905.6ms (bound not enforced under throttle per instruction,
  reported for visibility) with 0/10 blank-paint frames at either speed.
  Full frame-strip suite re-run: 47/48 (the one remaining failure is a
  known, non-reproducible single-frame capture-timing flake, confirmed
  flaky by immediate re-run).
- 2026-12-20: Final commit 4ae0531. Ready for merge -> 3x gate ->
  pilot-candidate-10 (Owner's own push/deploy).
