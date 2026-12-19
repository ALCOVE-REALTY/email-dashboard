// AttendX "copy, don't rebuild" bridge - WRITE direction (your own
// direct instruction, rule C.6). Loaded AFTER demo-engine.js has already
// run once (see src/views/attendx-demo.html) - never touches a single
// engine function's own body. Instead it wraps the OUTER reference to
// whichever of the demo's own top-level persistence functions are real
// `function` declarations (classic, non-module <script> tags expose
// those as window.* properties automatically).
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
//
// LIVE BUG, found and fixed while building the ODR write-path below
// (2026-12): the ORIGINAL wrapPersist also compared the newly-seen ids
// against a `before` snapshot taken at the START of the SAME call - but
// lvSubmit() always does `LEAVES.push(...)` THEN calls log()/persist()
// synchronously, so by the time persist() runs, the just-pushed record is
// ALREADY in that "before" snapshot too, which excluded it from every
// detection on every single call - no real leave ever actually reached
// the server this way, despite this file's own earlier assumption (from a
// differently-shaped manual test) that it did. Confirmed live via
// Playwright: no POST to /api/attendx/leave-requests was ever sent for a
// freshly-pushed leave row. Fixed by dropping that redundant, actively-
// wrong `before` check entirely - the ONLY thing that correctly marks a
// row as "new" is that this wrapper's own closure (`knownLeaveIds`,
// updated at the END of every call) hadn't seen its id as of the LAST
// call, regardless of how many lines earlier in the SAME call the push
// happened.
//
// saveOdr - ODA/ODR write-path (direct instruction, 2026-12): saveOdr/
// saveOda/saveSites were originally `const` arrow functions in the demo's
// own source, so they were never reachable this way at all (a `const`
// top-level binding is never a window property). Per direct instruction,
// demo-engine.js's own declaration STYLE for these three was minimally
// changed (`const X=()=>{...}` -> `function X(){...}`, body byte-identical,
// nothing visible on screen - logged in PROGRESS_REPORT.md's "Demo JS
// changes" table) so they become real `function` declarations, window-
// exposed exactly like persist/savePunches/saveFaces already are. Only
// saveOdr is wrapped here so far - it's the one write AttendX's own
// employee app can trigger (odrSend(), the employee's own outdoor-duty
// REQUEST). saveOda/saveSites stay unwrapped for now - creating/revoking
// ODA (access) and editing SITES (office locations) are WI-console/HR
// actions (Part B, not yet built), not something an employee app page
// ever calls.
(function () {
  function idSet(arr) { return new Set((arr || []).map((x) => x.id)); }

  // D24 (2026-12, AttendX spinner task) - a real failure of one of these
  // background saves used to be entirely silent to the employee (console.
  // error only) - the local optimistic state (LEAVES.push/ODR.push/status
  // flip + the existing instant toast/render()) already succeeded and looks
  // fine on screen, but the REAL record never reached the server, so HR
  // would never see it. A visible "disable + spinner" affordance on these 4
  // buttons would be a no-op in practice (lvSubmit/cancelReq/resubmit/
  // odrSend are fully synchronous and end by calling render(), which
  // replaces the whole view - including the very button that was clicked -
  // in the SAME tick, before the browser ever gets a chance to paint a
  // "busy" frame; there is no await anywhere in that path, so a second
  // click can't race it either). What genuinely was missing, and IS fixed
  // here, is the "error-e ... message" half of the ask: a real background
  // failure now surfaces a plain-language toast (the demo's own existing
  // `toast()` helper) so the employee knows their request may not have
  // reached the server, instead of silently believing it did. This never
  // touches the existing success path (same instant local update/toast/
  // render() as before, unchanged) - purely additive on the previously-
  // unhandled failure branch.
  function notifySyncFailed(label) {
    try { toast('⚠ Could not confirm your ' + label + ' with the server - please check it in History later, or contact HR if it doesn\'t show up.'); }
    catch (err) { console.error('[AttendX bridge] toast unavailable for sync-failure notice', err); }
  }

  function wrapPersist() {
    if (typeof persist !== 'function') return; // defensive - never throw if the demo's own shape ever changes
    let knownLeaveIds = idSet(LEAVES);
    const origPersist = persist;
    persist = function () {
      const result = origPersist.apply(this, arguments);
      const newLeaves = (LEAVES || []).filter((l) => l.emp === ME && !knownLeaveIds.has(l.id));
      newLeaves.forEach((l) => {
        fetch('/api/attendx/leave-requests', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: l.type, session: l.ses, from: l.from, to: l.to, reason: l.reason, workPlan: l.plan })
        }).then((res) => res.json().catch(() => ({})).then((data) => ({ httpOk: res.ok, data }))).then(({ httpOk, data }) => {
          // Local shadow-id fix (same class of bug as the WI console's own
          // odrApprove/odaGrant/assignLeave, direct instruction 2026-12):
          // lvSubmit()'s own local push assigns this row a throwaway,
          // locally-incrementing `++LID` id with no relationship to the
          // real server id - an immediate cancelReq/resubmit on this exact
          // row (both called with THIS id) would otherwise fail against
          // the real server. `l` is the SAME object LEAVES already holds
          // (filter() keeps the original references), so patching `l.id`
          // in place is enough - no second remapping/refetch of the whole
          // LEAVES array needed (unlike the console, LEAVES here also
          // carries read-only colleague/department rows this bridge never
          // owns, so a full-array replace isn't a safe fit for this file).
          if (httpOk && data && data.ok && data.record && data.record.id != null) {
            knownLeaveIds.delete(l.id);
            l.id = data.record.id;
            knownLeaveIds.add(l.id);
            render();
            return;
          }
          // D24 - a non-2xx response or a {ok:false} body (e.g. a server-side
          // validation rule this bridge's own request shape didn't pre-check)
          // used to be silently ignored here too, not just a network throw -
          // same "employee believes it worked, HR never sees it" gap.
          console.error('[AttendX bridge] real leave-request save rejected by server', httpOk, data);
          notifySyncFailed(l.type === 'WFH' ? 'WFH request' : 'leave request');
        }).catch((err) => { console.error('[AttendX bridge] real leave-request save failed', err); notifySyncFailed(l.type === 'WFH' ? 'WFH request' : 'leave request'); });
      });
      knownLeaveIds = idSet(LEAVES);
      return result;
    };
  }

  function wrapSaveOdr() {
    if (typeof saveOdr !== 'function') return; // defensive - never throw if the demo's own shape ever changes
    let knownOdrIds = idSet(ODR);
    const origSaveOdr = saveOdr;
    saveOdr = function () {
      const result = origSaveOdr.apply(this, arguments);
      // A genuinely NEW request (odrSend()'s own ODR.push) has an id this
      // wrapper hadn't seen as of the end of the PREVIOUS call - an existing
      // request being approved/rejected (status changed in place, same id,
      // already in knownOdrIds from when it was first created) is correctly
      // never re-sent as a new request.
      const newRequests = (ODR || []).filter((r) => r.emp === ME && !knownOdrIds.has(r.id));
      newRequests.forEach((r) => {
        fetch('/api/attendx/outdoor-requests', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: r.from, to: r.to, duty: r.duty, place: r.place, reason: r.reason })
        }).then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); })
          .catch((err) => { console.error('[AttendX bridge] real outdoor-request save failed', err); notifySyncFailed('outdoor duty access request'); });
      });
      knownOdrIds = idSet(ODR);
      return result;
    };
  }

  // cancelReq/resubmit (Console Phase 2 write-hooks, 2026-12) - unlike
  // persist/saveOdr above, these don't need an id-diff at all: the demo's
  // own cancelReq(k,id)/resubmit(k,id) already take the exact id being
  // changed as an argument, and only ever mutate an EXISTING record's
  // status in place (never pushes a new row) - so the real call is just
  // "whichever id this call was made with". Confirmed by grepping every
  // call site in demo-engine.js: k is always 'L' (leave/WFH) - the demo's
  // own REGS/'else' branch is dead code (REGS is never populated or
  // called anywhere), so this never needs to guess at an outdoor-duty
  // endpoint. A k other than 'L' is passed straight through locally
  // (origFn still runs) but never reaches the server - there is nothing
  // real to call for it yet.
  function wrapCancelResubmit() {
    if (typeof cancelReq === 'function') {
      const origCancelReq = cancelReq;
      cancelReq = function (k, id) {
        const result = origCancelReq.apply(this, arguments);
        if (k === 'L') {
          fetch('/api/attendx/leave-requests/' + encodeURIComponent(id) + '/cancel', { method: 'POST' })
            .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); })
            .catch((err) => { console.error('[AttendX bridge] real leave-request cancel failed', err); notifySyncFailed('cancellation'); });
        }
        return result;
      };
    }
    if (typeof resubmit === 'function') {
      const origResubmit = resubmit;
      resubmit = function (k, id) {
        const result = origResubmit.apply(this, arguments);
        if (k === 'L') {
          fetch('/api/attendx/leave-requests/' + encodeURIComponent(id) + '/resubmit', { method: 'POST' })
            .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); })
            .catch((err) => { console.error('[AttendX bridge] real leave-request resubmit failed', err); notifySyncFailed('resubmit'); });
        }
        return result;
      };
    }
  }

  // act/coAct (Item 3, 2026-12, direct instruction) - AttendX ESS's own
  // "Switch to Manager" mode decide actions. Same shape as cancelReq/
  // resubmit above: both already take the exact id/key being decided as
  // an argument and only ever mutate an EXISTING record's status in
  // place, so no id-diff is needed - just "whichever id/key this call
  // was made with". The real server-side effective-approver/self-
  // approval checks (effectiveApproverService.js) are enforced by the
  // route itself, never trusted from the client - a request this HOD
  // isn't actually allowed to decide fails server-side even though the
  // demo's own optimistic local mutation has already shown it as
  // decided; notifySyncFailed covers that case the same as every other
  // write here. act's own `k==='L'` is the only real branch (comp-off
  // credits go through coAct, not act - see allReq()'s own header);
  // other k values pass through locally only, same as cancelReq/resubmit.
  function wrapActCoAct() {
    if (typeof act === 'function') {
      const origAct = act;
      act = function (k, id, st, remark) {
        const result = origAct.apply(this, arguments);
        if (k === 'L') {
          fetch('/api/attendx/manager/leave-requests/' + encodeURIComponent(id) + '/decide', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(remark ? { decision: st, remark } : { decision: st })
          }).then((res) => {
              if (!res.ok) throw new Error('HTTP ' + res.status);
              try { if (window.__mgrDecideReverts) delete window.__mgrDecideReverts[id]; } catch (e) { /* ignore */ }
            })
            .catch((err) => {
              console.error('[AttendX bridge] real leave-request decide failed', err);
              // Manager Panel (2026-12) - section F: "if the server call
              // fails, revert the card and show an error toast". Additive,
              // optional revert hook (window.__mgrDecideReverts, registered
              // by demo-engine.js's own mgrDecide/mgrDecideConfirm right
              // before this call) - a complete no-op for every OTHER
              // act()/coAct() caller that never registers one (the
              // employee app's own pre-existing write paths through this
              // same wrapper are completely unaffected).
              try {
                var revert = window.__mgrDecideReverts && window.__mgrDecideReverts[id];
                if (revert) { revert(); delete window.__mgrDecideReverts[id]; }
              } catch (e) { /* never let a revert bug mask the real failure notice below */ }
              notifySyncFailed('decision');
            });
        }
        return result;
      };
    }
    if (typeof coAct === 'function') {
      const origCoAct = coAct;
      coAct = function (key, st) {
        const result = origCoAct.apply(this, arguments);
        const sep = key.indexOf('|');
        const empCode = key.slice(0, sep), date = key.slice(sep + 1);
        fetch('/api/attendx/manager/comp-off/' + encodeURIComponent(empCode) + '/' + encodeURIComponent(date) + '/decide', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: st })
        }).then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); })
          .catch((err) => { console.error('[AttendX bridge] real comp-off decide failed', err); notifySyncFailed('decision'); });
        return result;
      };
    }
  }

  wrapPersist();
  wrapSaveOdr();
  wrapCancelResubmit();
  wrapActCoAct();
})();
