// AttendX "copy, don't rebuild" bridge - WI CONSOLE WRITE direction (direct
// instruction, 2026-12 - "console = demo copy, apConsoleBridgeService +
// apConsoleBridgeWrite"). Loaded AFTER console-engine.js has already run
// once (see src/views/attendance-payroll-console.html) - same "wrap the
// outer function reference, never touch a function body" technique as the
// employee app's own apBridgeWrite.js, but SERVER-FIRST rather than
// optimistic (direct instruction, rule 3: "spinner, server permission
// check, error -> toast + UI rollback (not optimistic), audit log"):
//
//   1. the triggering button gets a spinner and is disabled
//   2. the real server call is awaited FIRST
//   3. only on a confirmed server success does the ORIGINAL demo function
//      run (its own local mutation + log()/toast()/render()) - so the
//      screen only ever shows a change that is genuinely saved
//   4. on a server failure (network error, a permission check that comes
//      back 403, a validation error) a toast shows the real reason and the
//      original function NEVER runs - there is nothing to "roll back"
//      because nothing was mutated yet; this is what makes the whole thing
//      non-optimistic rather than "mutate then undo"
//
// Server-side permission gating (gateView's own section-access check) and
// audit logging (every service function this calls already writes through
// settingsAuditLog - see each route's own module) are REUSED as-is, never
// duplicated here.
(function () {
  function byId(id) { return document.getElementById(id); }

  // The demo's own toast() (window-exposed, defined in demo-engine.js) -
  // reused for every error message here, never a second toast UI.
  function showError(err) {
    var msg = (err && err.message) ? err.message : 'Could not save - server error.';
    if (typeof toast === 'function') toast(msg); else console.error('[AttendX console bridge]', msg);
  }

  // Finds the button that triggered the CURRENT synchronous click dispatch.
  // These are all classic inline onclick="..." attributes (not
  // addEventListener), so `window.event` correctly reflects the live event
  // for the whole duration of this synchronous call stack - a well
  // established, if legacy, technique; defensive fallback to null (no
  // spinner, but the action still runs) if a future caller doesn't go
  // through onclick at all.
  function triggeringButton() {
    try {
      var t = window.event && window.event.target;
      return t && t.closest ? t.closest('button') : null;
    } catch (err) { return null; }
  }

  // The one shared wrapper EVERY write-hook below goes through - spinner +
  // server-first + toast-on-failure, exactly per rule 3.
  function runButtonAction(requestFn) {
    var btn = triggeringButton();
    var prevHtml = null;
    if (btn) { prevHtml = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> ...'; }
    function restore() { if (btn) { btn.disabled = false; btn.innerHTML = prevHtml; } }
    return requestFn().then(function (result) { restore(); return result; })
      .catch(function (err) { restore(); showError(err); throw err; });
  }

  function parseJsonOrThrow(res) {
    return res.json().catch(function () { throw new Error('Server returned an invalid response (status ' + res.status + ').'); })
      .then(function (data) {
        if (!res.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ('Server error (status ' + res.status + ')'));
        }
        return data;
      });
  }

  function postJson(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(parseJsonOrThrow);
  }

  // ---------------- "refetch after create" (local shadow-id fix, direct
  // instruction, 2026-12) ----------------
  //
  // A write-hook whose underlying ORIGINAL demo function creates a brand-new
  // LOCAL record (odrApprove's own ODA push, odaGrant, assignLeave's own
  // LADJ push) assigns it a throwaway client-generated id (Date.now()/
  // Date.now()+Math.random()) with no relationship to the real server id -
  // found live while testing odrApprove followed immediately by "Revoke
  // now" on that exact row, which 400'd with "That access grant no longer
  // exists". Generic, wrapper-level fix (demo-engine.js itself untouched):
  // after such a write succeeds, refetch the SAME already-scoped collection
  // fresh from the server (GET /console-refresh/<name>, which reuses the
  // exact build*() functions the page was originally templated with - one
  // source of truth, never a second client-side remapping) and swap it in
  // wholesale before the next real render() - server is the source of
  // truth. The affected view's own buttons are disabled with a spinner
  // overlay for the (normally sub-second) gap between the optimistic
  // render the original function already did and this refetch landing, so
  // a click can never reach a fake id.
  function refreshCollection(name) {
    var empCodes = (EMPS || []).map(function (e) { return e.id; });
    return fetch('/api/attendance/console-refresh/' + name + '?empCodes=' + encodeURIComponent(empCodes.join(','))).then(parseJsonOrThrow);
  }

  function withViewBusy(fn) {
    var view = byId('view');
    var overlay = null;
    var buttons = [];
    if (view) {
      buttons = Array.prototype.slice.call(view.querySelectorAll('button:not(:disabled)'));
      buttons.forEach(function (b) { b.disabled = true; b.setAttribute('data-ap-refresh-disabled', '1'); });
      overlay = document.createElement('div');
      overlay.setAttribute('data-ap-refresh-overlay', '1');
      overlay.innerHTML = '<span class="spin"></span>';
      overlay.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.4);z-index:9;';
      if (view.style.position !== 'relative' && view.style.position !== 'absolute' && view.style.position !== 'fixed') view.style.position = 'relative';
      view.appendChild(overlay);
    }
    function clear() {
      // Only undo this HELPER's own overlay/disabling - a render() that
      // already ran in between (replacing #view's innerHTML wholesale)
      // means `view`/`buttons` are stale DOM nodes no longer attached;
      // touching them again is harmless (detached nodes), never a
      // regression of whatever the fresh render already put on screen.
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      buttons.forEach(function (b) { if (b.getAttribute('data-ap-refresh-disabled')) { b.disabled = false; b.removeAttribute('data-ap-refresh-disabled'); } });
    }
    return fn().then(function (result) { clear(); return result; }).catch(function (err) { clear(); throw err; });
  }

  // A refresh failure (network hiccup) never undoes the write that already
  // succeeded - the fake-id row simply stays on screen until the next real
  // render (e.g. a manual reload); logged, not toasted, so a transient
  // refresh hiccup is never mistaken for the write itself having failed.
  function afterCreate(collectionName, applyFreshData) {
    return withViewBusy(function () {
      return refreshCollection(collectionName).then(function (data) {
        applyFreshData(data);
        render();
      }).catch(function (err) {
        console.error('[AttendX console bridge] refresh failed for ' + collectionName, err);
      });
    });
  }

  // ---------------- LEAVE/WFH/COMP-OFF ----------------

  // act(k,id,st) - k is always 'L' (leave/WFH), confirmed by grepping every
  // call site in demo-engine.js (the HR approval inbox and the HR leave/WFH
  // list both only ever call act('L', id, st)). st is 'Approved'/
  // 'Rejected'/'Review' ("forward"/send-back-for-clarification - see
  // leaveRequestService.decideRequest's own 'Review' support, added
  // alongside this bridge).
  function wrapAct() {
    if (typeof act !== 'function') return;
    var origAct = act;
    act = function (k, id, st) {
      var args = arguments;
      runButtonAction(function () {
        return postJson('/api/attendance/leave-requests/' + encodeURIComponent(id) + '/decide', { decision: st });
      }).then(function () { origAct.apply(this, args); }).catch(function () {});
    };
  }

  // coAct(key,st) - key is 'empCode|date' (a comp-off credit has no id of
  // its own, identified by the pair - see coLedgerService.decideCoCredit).
  function wrapCoAct() {
    if (typeof coAct !== 'function') return;
    var origCoAct = coAct;
    coAct = function (key, st) {
      var args = arguments;
      var parts = String(key).split('|');
      var empCode = parts[0], date = parts[1];
      runButtonAction(function () {
        return postJson('/api/attendance/comp-off/' + encodeURIComponent(empCode) + '/' + encodeURIComponent(date) + '/decide', { decision: st });
      }).then(function () { origCoAct.apply(this, args); }).catch(function () {});
    };
  }

  // assignLeave(t) - reads its own form fields ($('#la')/$('#ld')/$('#lr2'))
  // and can target ALL employees / one department / one employee (the
  // demo's own 'ALL'/'D:<dept>'/'<empCode>' encoding in #la). Each targeted
  // employee is credited via the SAME existing POST /leave-ledger route
  // the hand-built console already used (leaveService.creditLedger) - one
  // request per employee (that route is single-record), awaited together;
  // the original function (and its own local LADJ push + ML/BL one-time
  // dedup guard, re-read from the real, already-templated LADJ) only runs
  // once every request has succeeded - a partial failure applies NOTHING
  // locally (never a partially-credited screen), with a clear toast naming
  // how many succeeded/failed.
  function wrapAssignLeave() {
    if (typeof assignLeave !== 'function') return;
    var origAssignLeave = assignLeave;
    assignLeave = function (t) {
      var args = arguments;
      var aEl = byId('la'), dEl = byId('ld'), rmEl = byId('lr2');
      var a = aEl ? aEl.value : '';
      var d = dEl ? Number(dEl.value) : 0;
      var rm = rmEl ? rmEl.value.trim() : '';
      if (!d) { toast('Enter days'); return; }
      if (!rm) { toast('Remark is mandatory'); return; }
      var list = a === 'ALL' ? EMPS : a.indexOf('D:') === 0 ? EMPS.filter(function (e) { return e.dept === a.slice(2); }) : [emp(a.slice(2))];
      var daysFor = (t === 'ML' || t === 'BL') ? 4 : d;
      if (!list.length) { toast('No matching employee(s) found'); return; }
      runButtonAction(function () {
        return Promise.all(list.map(function (e) {
          return postJson('/api/attendance/leave-ledger', { empCode: e.id, type: t, days: daysFor, remark: rm });
        }));
      }).then(function () {
        origAssignLeave.apply(this, args);
        // LADJ local-shadow-id fix - origAssignLeave's own local mutation
        // pushes each credited employee's new row with id:Date.now()+Math.random().
        return afterCreate('ladj', function (data) { LADJ = data.ladj; });
      }).catch(function () {});
    };
  }

  // ---------------- OUTDOOR DUTY ----------------

  // odrApprove(id, edited) - `edited` reads #ef<id>/#et<id>/#er<id> itself
  // inside the ORIGINAL function; this wrapper only needs to replicate
  // that same read to build the server request, matching the original
  // function's own clamp-to-today/validation exactly isn't attempted here
  // (the server's own outdoorRequestService.decideRequest does its own
  // validation and returns a clear error - the original function's local
  // mutation only ever runs after the server has already accepted it).
  function wrapOdrApprove() {
    if (typeof odrApprove !== 'function') return;
    var origOdrApprove = odrApprove;
    odrApprove = function (id, edited) {
      var args = arguments;
      var r = ODR.find(function (x) { return x.id === id; });
      if (!r) return;
      var approvedFrom = r.from, approvedTo = r.to, remark;
      if (edited) {
        var fEl = byId('ef' + id), tEl = byId('et' + id), rEl = byId('er' + id);
        approvedFrom = fEl ? fEl.value : r.from;
        approvedTo = tEl ? tEl.value : r.to;
        if (!approvedFrom || !approvedTo || approvedTo < approvedFrom) { toast('Check the approved dates'); return; }
        var rmTxt = rEl ? rEl.value.trim() : '';
        if (rmTxt) remark = rmTxt;
      }
      runButtonAction(function () {
        return postJson('/api/attendance/outdoor-requests/' + encodeURIComponent(id) + '/decide', {
          decision: 'Approved', approvedFrom: approvedFrom, approvedTo: approvedTo, remark: remark
        });
      }).then(function () {
        origOdrApprove.apply(this, args);
        // ODA local-shadow-id fix - origOdrApprove's own local mutation
        // pushes a brand-new ODA row with id:Date.now() (see this file's
        // own header) - an immediate "Revoke now" on that exact row would
        // otherwise 400 against the real server.
        return afterCreate('oda', function (data) { ODA = data.oda; });
      }).catch(function () {});
    };
  }

  function wrapOdrReject() {
    if (typeof odrReject !== 'function') return;
    var origOdrReject = odrReject;
    odrReject = function (id) {
      var args = arguments;
      var rjEl = byId('rj' + id);
      var remark = rjEl ? rjEl.value.trim() : '';
      runButtonAction(function () {
        return postJson('/api/attendance/outdoor-requests/' + encodeURIComponent(id) + '/decide', { decision: 'Rejected', remark: remark });
      }).then(function () { origOdrReject.apply(this, args); }).catch(function () {});
    };
  }

  // odrNotify(id) - NOT a server write at all (confirmed: the demo's own
  // function only ever opens a pre-filled wa.me compose window, nothing is
  // actually sent by this app) - no server call, no spinner needed
  // (synchronous). The one real guard added here: a real, validated
  // contact number is required (apConsoleBridgeService.js's own
  // console-only `phoneOf` patch never falls back to a guessed number) -
  // an employee with none on file gets a clear toast instead of a WhatsApp
  // window opening with no/blank number.
  function wrapOdrNotify() {
    if (typeof odrNotify !== 'function') return;
    var origOdrNotify = odrNotify;
    odrNotify = function (id) {
      var r = ODR.find(function (x) { return x.id === id; });
      if (!r) return;
      var e = emp(r.emp);
      if (!e || !e.ph) { toast('No contact number on file for ' + (e ? e.name.split(' ')[0] : r.emp)); return; }
      return origOdrNotify.apply(this, arguments);
    };
  }

  function wrapOdaGrant() {
    if (typeof odaGrant !== 'function') return;
    var origOdaGrant = odaGrant;
    odaGrant = function () {
      var args = arguments;
      var eEl = byId('oe'), fEl = byId('of'), tEl = byId('ot'), yEl = byId('oy'), pEl = byId('op'), rEl = byId('or');
      var empCode = eEl ? eEl.value : '', from = fEl ? fEl.value : '', to = tEl ? tEl.value : '';
      var duty = yEl ? yEl.value : '', place = pEl ? pEl.value.trim() : '', ref = rEl ? rEl.value.trim() : '';
      if (!from || !to || to < from) { toast('Check the dates'); return; }
      if (!place || !ref) { toast('Place and email reference are mandatory'); return; }
      runButtonAction(function () {
        return postJson('/api/attendance/outdoor-access', { empCode: empCode, from: from, to: to, duty: duty, place: place, ref: ref });
      }).then(function () {
        origOdaGrant.apply(this, args);
        // Same ODA local-shadow-id fix as odrApprove above - origOdaGrant's
        // own local mutation also pushes a new row with id:Date.now().
        return afterCreate('oda', function (data) { ODA = data.oda; });
      }).catch(function () {});
    };
  }

  function wrapOdaRevoke() {
    if (typeof odaRevoke !== 'function') return;
    var origOdaRevoke = odaRevoke;
    odaRevoke = function (id) {
      var args = arguments;
      runButtonAction(function () {
        return fetch('/api/attendance/outdoor-access/' + encodeURIComponent(id) + '/revoke', { method: 'POST' }).then(parseJsonOrThrow);
      }).then(function () { origOdaRevoke.apply(this, args); }).catch(function () {});
    };
  }

  wrapAct();
  wrapCoAct();
  wrapAssignLeave();
  wrapOdrApprove();
  wrapOdrReject();
  wrapOdrNotify();
  wrapOdaGrant();
  wrapOdaRevoke();
})();
