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
