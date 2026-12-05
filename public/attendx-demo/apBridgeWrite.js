// AttendX "copy, don't rebuild" bridge - WRITE direction (your own
// direct instruction, rule C.6). Loaded AFTER demo-engine.js has already
// run once (see src/views/attendx-demo.html) - never touches a single
// engine function's own body. Instead it wraps the OUTER reference to
// whichever of the demo's own top-level persistence functions are real
// `function` declarations (classic, non-module <script> tags expose
// those as window.* properties automatically - `const`/arrow-function
// declarations like the demo's own saveOdr/saveOda/saveSites do NOT get
// this treatment, so those three cannot be reached this way at all; see
// PROGRESS_REPORT.md's own parity table for that specific, confirmed
// technical constraint).
//
// persist() is the one this file hooks today - it already bundles
// LEAVES (among other globals) and is called by lvSubmit() (leave/WFH
// apply) and cancelReq()/resubmit() (demo's own future additions). Every
// NEW leave row for the real logged-in employee (ME) since the last
// snapshot is sent to the real, already-built, already-tested
// POST /api/attendx/leave-requests - the exact same endpoint the old
// custom AttendX UI's own Apply sheet used.
//
// IMPORTANT, found live: LEAVES/ME are `let` declarations in the demo's
// own source, NOT `window.LEAVES`/`window.ME` - only `var`/top-level
// `function` declarations are exposed on `window` in a classic script.
// `let`/`const` top-level bindings are NOT window properties, but they
// ARE shared across sequential <script> tags in the same document (a
// real, specified JS behavior - every classic <script> in one page
// shares one top-level lexical scope for block-scoped declarations).
// This file is loaded as its own later <script src> (see
// src/views/attendx-demo.html), so the BARE identifiers LEAVES/ME below
// correctly resolve to the engine script's own live bindings - `window.`
// would silently read undefined instead (confirmed live: an earlier
// version of this file using window.LEAVES/window.ME never sent
// anything at all, with no error - always `(undefined || [])` = `[]`).
(function () {
  function idSet(arr) { return new Set((arr || []).map((x) => x.id)); }

  function wrapPersist() {
    if (typeof persist !== 'function') return; // defensive - never throw if the demo's own shape ever changes
    let knownLeaveIds = idSet(LEAVES);
    const origPersist = persist;
    persist = function () {
      const before = idSet(LEAVES);
      const result = origPersist.apply(this, arguments);
      const newLeaves = (LEAVES || []).filter((l) => l.emp === ME && !knownLeaveIds.has(l.id) && !before.has(l.id));
      newLeaves.forEach((l) => {
        fetch('/api/attendx/leave-requests', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: l.type, session: l.ses, from: l.from, to: l.to, reason: l.reason, workPlan: l.plan })
        }).catch((err) => console.error('[AttendX bridge] real leave-request save failed', err));
      });
      knownLeaveIds = idSet(LEAVES);
      return result;
    };
  }

  wrapPersist();
})();
