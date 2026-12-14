// Console Phase 2 guard (2026-12-14, Agent 2/UI worktree, per Subhodeep's
// ruling on the demo-copy console): Payroll Run has no real write-bridge
// yet (see apConsoleBridgeService.js's own header) - a demo-local "Run
// Payroll" click would look like it worked (S.payDone/S.locked flip,
// toast() fires) with nothing persisted anywhere. Hiding it entirely from
// nav (rather than a "coming soon" placeholder swapped into V.payroll) is
// the smaller, lower-risk change: canSee('payroll')=false already cascades
// through renderWI()'s own hub-tile filter, hrQuickSheet()'s filter, AND
// its own `S.view='hub'` safety net (so V.payroll() is never even called -
// no separate placeholder view needed).
//
// Loaded as a plain classic <script> AFTER console-engine.js (demo-engine.js
// templated with APP='console') has already run once - NAV_C/canSee/render
// are bare top-level bindings in that script, not window properties (see
// check-attendance-payroll-console-write-bridge.js's own scoping-rules
// comment), but canSee is a `function` declaration (window-reachable) and
// NAV_C is a `const` array (mutable in place) - both are reassignable/
// mutable from here even though neither is `var`.
(function () {
  // NAV_C's only carrier of the 'Payroll & Reports' group label is the
  // 'payroll' entry itself - reports/org/audit inherit it only by
  // following 'payroll' in the array. Hiding 'payroll' via canSee alone
  // would silently drop that heading for reports/org/audit too, so move
  // it onto 'reports' (the next entry in the group) before re-rendering.
  var payrollEntry = NAV_C.find(function (n) { return n.id === 'payroll'; });
  var reportsEntry = NAV_C.find(function (n) { return n.id === 'reports'; });
  if (payrollEntry && reportsEntry && payrollEntry.g && !reportsEntry.g) {
    reportsEntry.g = payrollEntry.g;
    delete payrollEntry.g;
  }

  var origCanSee = canSee;
  canSee = function (id) {
    if (id === 'payroll') return false;
    return origCanSee(id);
  };

  // demo-engine.js's own script already calls render() once synchronously
  // as its very last line, before this script (loaded later, in
  // console-engine.js's onload handler) gets a chance to patch canSee -
  // the very first hub paint would otherwise briefly show the Payroll Run
  // tile. Re-render now so the guard takes effect immediately.
  if (typeof S !== 'undefined' && S.view === 'payroll') S.view = 'hub';
  render();
})();
