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

  // Bug-fix item D (2026-12, direct instruction) - a write-wrapping promise
  // chain's final `.catch(function () {})` previously swallowed a failure
  // completely once it reached that point (no console entry, no visible
  // indicator) - HR could believe a save succeeded when the server never
  // got it, or when a post-write local step (e.g. the ORIGINAL demo
  // function's own mutation) threw. runButtonAction's own internal catch
  // already shows a toast with the real server message for the common
  // "the write itself failed" case (showError above) - this is the generic
  // catch every genuine write-wrapping chain below now ends with instead of
  // a bare no-op, so NOTHING reaching this point is ever silent: always
  // logged for debugging, always a small, fixed, visible indicator (never
  // blocking) so HR is never left believing an unsaved change went through.
  // Deliberately NOT used on a pure READ-refresh catch (one that only
  // re-fetches a list/table AFTER its own write already succeeded, e.g.
  // refreshRv/refreshHol/refreshSites/refreshAudit/refreshDeviceMgmt/
  // refreshFlaggedPunches on their own, or afterCreate's own internal
  // catch) - a refresh failing there does not mean the save failed, and
  // showing this same "couldn't save" text for it would mislead in the
  // other direction.
  function onWriteFailure(err) {
    console.error('[AttendX console bridge] write failed', err);
    if (typeof toast === 'function') toast("Couldn't save — please try again");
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
  // LOCAL record (odrApprove's own ODA push, odaConfirmApply, assignLeave's
  // own LADJ push) assigns it a throwaway client-generated id (Date.now()/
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
      }).then(function () { origAct.apply(this, args); }).catch(onWriteFailure);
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
      }).then(function () { origCoAct.apply(this, args); }).catch(onWriteFailure);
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
      }).catch(onWriteFailure);
    };
  }

  // PL Bulk Assign (2026-12, direct instruction) - laOpenApply/laConfirmApply
  // single-vs-bulk flow, same pattern as Shift/Policy's saOpenApply/
  // saConfirmApply. "Set opening balance" is a per-employee computed delta
  // (target - that employee's own current PL avail, read via the real,
  // already-templated balances()/LADJ - never trusted from stale client
  // state) sent as an ordinary PL credit with mode:'set' - the server route
  // re-checks the Owner/Full-access/Payroll-only gate for that mode itself
  // (structural safety, not just this wrap's own re-validation of the
  // modal's gates below).
  function wrapLaConfirmApply() {
    if (typeof laConfirmApply !== 'function') return;
    var origLaConfirmApply = laConfirmApply;
    laConfirmApply = function (codes) {
      var args = arguments;
      var mode = S.laMode || 'add';
      var valEl = byId('laVal'), rmEl = byId('laRemark');
      var val = valEl ? Number(valEl.value) : NaN;
      var rm = rmEl ? rmEl.value.trim() : '';
      if (!isFinite(val) || (mode === 'add' && val === 0)) { if (typeof toast === 'function') toast('Enter a value'); return; }
      if (!rm) { if (typeof toast === 'function') toast('Remark is mandatory'); return; }
      if (codes.length > 10) {
        var countEl = byId('laCountConfirm');
        if (!countEl || countEl.value.trim() !== String(codes.length)) {
          if (typeof toast === 'function') toast('Type ' + codes.length + ' to confirm');
          return;
        }
      }
      var targets = codes.map(function (id) {
        if (mode === 'set') { return { id: id, days: r1(val - balances(id).PL.avail) }; }
        return { id: id, days: val };
      }).filter(function (t) { return t.days !== 0; });
      if (!targets.length) { if (typeof toast === 'function') toast('No change needed — already at that balance'); return; }
      runButtonAction(function () {
        return Promise.all(targets.map(function (t) {
          return postJson('/api/attendance/leave-ledger', { empCode: t.id, type: 'PL', days: t.days, remark: rm, mode: mode });
        }));
      }).then(function () {
        origLaConfirmApply.apply(this, args);
        return afterCreate('ladj', function (data) { LADJ = data.ladj; });
      }).catch(onWriteFailure);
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
      }).catch(onWriteFailure);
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
      }).then(function () { origOdrReject.apply(this, args); }).catch(onWriteFailure);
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

  // Outdoor Access Bulk Assign (2026-12, direct instruction) - odaGrant
  // replaced by odaOpenApply/odaConfirmApply, same single-vs-bulk
  // unification as Shift/Policy's saOpenApply/saConfirmApply - a single
  // row's "Grant" and the page-level "Grant selected (N)" both funnel
  // through this ONE commit function, always posting to the bulk route
  // (even for one employee) so there is only ever one server code path.
  function wrapOdaConfirmApply() {
    if (typeof odaConfirmApply !== 'function') return;
    var origOdaConfirmApply = odaConfirmApply;
    odaConfirmApply = function (codes) {
      var args = arguments;
      var fEl = byId('odaFrom'), tEl = byId('odaTo'), dEl = byId('odaDuty'), pEl = byId('odaPlace'), rEl = byId('odaRef');
      var from = fEl ? fEl.value : '', to = tEl ? tEl.value : '';
      var duty = dEl ? dEl.value : '', place = pEl ? pEl.value.trim() : '', ref = rEl ? rEl.value.trim() : '';
      if (!from || !to || to < from) { toast('Check the dates'); return; }
      if (!place || !ref) { toast('Place and reference are mandatory'); return; }
      if (codes.length > 10) {
        var countEl = byId('odaCountConfirm');
        if (!countEl || countEl.value.trim() !== String(codes.length)) {
          toast('Type ' + codes.length + ' to confirm');
          return;
        }
      }
      runButtonAction(function () {
        return postJson('/api/attendance/outdoor-access/bulk-grant', { empCodes: codes, from: from, to: to, duty: duty, place: place, ref: ref });
      }).then(function () {
        origOdaConfirmApply.apply(this, args);
        // Same ODA local-shadow-id fix as odrApprove above - the original
        // function's own local mutation also pushes new rows with
        // id:Date.now()+Math.random() - this refetch is also what corrects
        // the local ODA array if the server skipped any employee for an
        // overlap the client's own best-effort local check missed.
        return afterCreate('oda', function (data) { ODA = data.oda; });
      }).catch(onWriteFailure);
    };
  }

  function wrapOdaRevoke() {
    if (typeof odaRevoke !== 'function') return;
    var origOdaRevoke = odaRevoke;
    odaRevoke = function (id) {
      var args = arguments;
      runButtonAction(function () {
        return fetch('/api/attendance/outdoor-access/' + encodeURIComponent(id) + '/revoke', { method: 'POST' }).then(parseJsonOrThrow);
      }).then(function () { origOdaRevoke.apply(this, args); }).catch(onWriteFailure);
    };
  }

  // ---------------- SHIFT RULES (C14 group 1) ----------------
  //
  // Every save*/del*/setAssign/bulkShift function below duplicates its
  // ORIGINAL demo function's own field-reading + validation exactly (same
  // convention as wrapAssignLeave/wrapOdaGrant above - the original
  // function's own validation runs a SECOND time, harmlessly, once the
  // server has already accepted the write) so a bad request is never even
  // sent to the server. RV has no record id of its own in the demo's data
  // shape (keyed by `from` date, not an id) - the "scoped refetch" here is
  // about discarding whatever local optimistic shape the original function
  // computed (which may differ in subtle ways from the server's own
  // applyObj forward-cascade/diff-merge across later scheduled versions)
  // in favor of the real, server-computed RV, not a shadow-id fix.
  function refreshRv() { return afterCreate('rv', function (data) { RV = data.rv; syncRV(); }); }

  function wrapSaveShift() {
    if (typeof saveShift !== 'function') return;
    var origSaveShift = saveShift;
    saveShift = function (orig) {
      var args = arguments;
      var SH = VV().SH, GRP = VV().GRP;
      var v = function (id) { var el = byId(id); return el ? el.value : ''; };
      var code = (orig || v('f_code') || '').trim().toUpperCase(), name = v('f_name').trim(), off = v('f_type') === 'off';
      if (!/^[A-Z0-9_-]{1,10}$/.test(code)) { toast('Shift code: 1–10 letters / numbers'); return; }
      if (!orig && SH[code]) { toast('Shift code ' + code + ' already exists'); return; }
      if (!name) { toast('Shift name is required'); return; }
      var x;
      if (off) { x = { name: name, off: true }; }
      else {
        var s1 = v('f_s'), e1 = v('f_e'), req = +v('f_req'), half = +v('f_half'), mx = v('f_max') || '', gm = +v('f_gm') || 0, gd = Math.round(+v('f_gd') || 0), la = v('f_late');
        if (!s1 || !e1 || s1 === e1) { toast('Enter a valid start and end time'); return; }
        if (!(req > 0 && req <= 24)) { toast('Full-day hours must be between 0 and 24'); return; }
        if (!(half > 0 && half < req)) { toast('Half-day hours must be more than 0 and less than full-day hours'); return; }
        if (mx && t2m(mx) < t2m(s1)) { toast('Last on-time IN cannot be before the start time'); return; }
        if (gm < 0 || gm > 120 || gd < 0) { toast('Grace must be 0–120 minutes'); return; }
        x = { name: name, s: s1, e: e1, req: req, half: half, maxIn: mx, graceMin: gm, graceDays: gd, lateAct: la };
      }
      var ef = v('f_eff');
      if (orig && off && !SH[orig].off && RV.filter(function (z) { return z.from >= ef; }).some(function (z) { return Object.values(z.ASG).some(function (a) { return a.sh === orig; }); })) {
        toast(orig + ' is an employee override — remove the override first'); return;
      }
      // Late-marks side-write (same `if(x.lateAct==='MARK')` loop the
      // ORIGINAL saveShift does inline) - each affected policy's FULL
      // current object (server needs every field, not a partial patch -
      // see ruleVersionEngine.savePolicy's own validatePolicy) with only
      // latePer overridden, submitted alongside the shift write itself so
      // nothing optimistic is shown before the server confirms both.
      var latePatches = [];
      if (x.lateAct === 'MARK') {
        Object.keys(GRP).forEach(function (g) {
          var el = byId('f_lp_' + g);
          if (!el) return;
          var n = Math.max(0, Math.round(+el.value || 0));
          if (n !== (GRP[g].latePer || 0)) {
            latePatches.push(Object.assign({ effectiveFrom: ef, isNew: false, code: g }, GRP[g], { latePer: n }));
          }
        });
      }
      runButtonAction(function () {
        return postJson('/api/attendance/shift-rules/shifts', Object.assign({ effectiveFrom: ef, isNew: !orig, code: code }, x))
          .then(function () { return Promise.all(latePatches.map(function (body) { return postJson('/api/attendance/shift-rules/policies', body); })); });
      }).then(function () { origSaveShift.apply(this, args); return refreshRv(); }).catch(onWriteFailure);
    };
  }

  function wrapDelShift() {
    if (typeof delShift !== 'function') return;
    var origDelShift = delShift;
    delShift = function (c) {
      var args = arguments;
      var ef = (byId('f_eff') || {}).value || viewFrom();
      var GRP = rv(ef).GRP;
      var pol = Object.keys(GRP).filter(function (g) { return GRP[g].days.includes(c); });
      var ov = EMPS.filter(function (e) { return asgOf(e.id, ef).sh === c; });
      if (pol.length || ov.length) { toast(c + ' is in use (' + pol.join(', ') + (ov.length ? (pol.length ? ' · ' : '') + ov.length + ' employee override' : '') + ') — change those first'); return; }
      runButtonAction(function () {
        return fetch('/api/attendance/shift-rules/shifts/' + encodeURIComponent(c) + '?effectiveFrom=' + encodeURIComponent(ef), { method: 'DELETE' }).then(parseJsonOrThrow);
      }).then(function () { origDelShift.apply(this, args); return refreshRv(); }).catch(onWriteFailure);
    };
  }

  function wrapSaveGrp() {
    if (typeof saveGrp !== 'function') return;
    var origSaveGrp = saveGrp;
    saveGrp = function (orig) {
      var args = arguments;
      var SH = VV().SH, GRP = VV().GRP;
      var v = function (id) { return byId(id).value; };
      var c = function (id) { return byId(id).checked; };
      var g = (orig || v('g_code')).trim().toUpperCase(), name = v('g_name').trim();
      if (!/^[A-Z0-9_-]{1,12}$/.test(g)) { toast('Policy code: 1–12 letters / numbers'); return; }
      if (!orig && GRP[g]) { toast('Policy ' + g + ' already exists'); return; }
      if (!name) { toast('Policy name is required'); return; }
      var days = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return v('g_d' + i); });
      if (!days.some(function (d) { return SH[d] && !SH[d].off; })) { toast('Roster needs at least one working day'); return; }
      var oh = +v('g_oh'), of2 = +v('g_of'), wh = +v('g_wh'), wf = +v('g_wf'), lp = Math.round(+v('g_lp') || 0);
      if (!(oh > 0 && of2 > oh) || !(wh > 0 && wf > wh)) { toast('Comp-off hours: the "1 Comp-off" value must be more than the "0.5" value'); return; }
      var cm = v('g_cm');
      var cv = cm === 'days' ? Math.max(1, Math.round(+v('g_cd') || 30)) : cm;
      var ef = v('g_eff');
      var ng = { name: name, days: days, pxLop: +v('g_px'), latePer: lp, otCO: c('g_ot'), otHalf: oh, otFull: of2, offHalf: wh, offFull: wf, coValid: cv, coAutoAdj: c('g_adj') };
      runButtonAction(function () {
        return postJson('/api/attendance/shift-rules/policies', Object.assign({ effectiveFrom: ef, isNew: !orig, code: g }, ng));
      }).then(function () { origSaveGrp.apply(this, args); return refreshRv(); }).catch(onWriteFailure);
    };
  }

  function wrapDelGrp() {
    if (typeof delGrp !== 'function') return;
    var origDelGrp = delGrp;
    delGrp = function (g) {
      var args = arguments;
      var ef = (byId('g_eff') || {}).value || viewFrom();
      var GRP = rv(ef).GRP;
      var n = EMPS.filter(function (e) { return asgOf(e.id, ef).grp === g; }).length;
      if (n) { toast(n + ' employee(s) are on this policy — move them first'); return; }
      if (Object.keys(GRP).length < 2) { toast('At least one policy is required'); return; }
      runButtonAction(function () {
        return fetch('/api/attendance/shift-rules/policies/' + encodeURIComponent(g) + '?effectiveFrom=' + encodeURIComponent(ef), { method: 'DELETE' }).then(parseJsonOrThrow);
      }).then(function () { origDelGrp.apply(this, args); return refreshRv(); }).catch(onWriteFailure);
    };
  }

  // Shift/Policy Bulk Assign (2026-12, direct instruction) - setAssign/
  // bulkShift are gone from demo-engine.js, replaced by ONE commit function,
  // saConfirmApply(codes), used for both a single-row "Change" and a
  // multi-row "Change selected (N)" - same single/bulk unification Device
  // Management's dmConfirmReset already established. This wrap re-checks
  // saOpenApply()'s own client-side gates (policy required, effective date
  // required, 10+ typed-count) before ever sending the real request - never
  // trusts the modal's own gate alone, same posture as wrapDmConfirmReset.
  function wrapSaConfirmApply() {
    if (typeof saConfirmApply !== 'function') return;
    var origSaConfirmApply = saConfirmApply;
    saConfirmApply = function (codes) {
      var args = arguments;
      var g = byId('saPolicy').value, sh = byId('saShift').value, ef = byId('saEf').value;
      if (!g) { if (typeof toast === 'function') toast('Select a policy'); return; }
      if (!ef) { if (typeof toast === 'function') toast('Select an effective date'); return; }
      if (codes.length > 10) {
        var countEl = byId('saCountConfirm');
        if (!countEl || countEl.value.trim() !== String(codes.length)) {
          if (typeof toast === 'function') toast('Type ' + codes.length + ' to confirm');
          return;
        }
      }
      runButtonAction(function () {
        return postJson('/api/attendance/shift-rules/bulk-assign', { effectiveFrom: ef, empCodes: codes, policyCode: g, shiftOverride: sh || null });
      }).then(function () { origSaConfirmApply.apply(this, args); return refreshRv(); }).catch(onWriteFailure);
    };
  }

  // ---------------- HOLIDAYS (C14 group 2) ----------------

  function refreshHol() { return afterCreate('hol', function (data) { HOL = data.hol; HOLT = data.holt; }); }

  function wrapAddHol() {
    if (typeof addHol !== 'function') return;
    var origAddHol = addHol;
    addHol = function () {
      var args = arguments;
      var d = byId('hd').value, n = byId('hn2').value.trim(), t = byId('ht').value;
      if (!d || !n) { toast('Date and holiday name are required'); return; }
      if (isLocked(d)) { toast('🔒 ' + fdy(d) + ' is in a closed pay cycle — cannot be changed'); return; }
      if (HOL[d]) { toast(fdy(d) + ' is already a holiday (' + HOL[d] + ')'); return; }
      runButtonAction(function () {
        return postJson('/api/attendance/holidays', { date: d, name: n, type: t });
      }).then(function () { origAddHol.apply(this, args); return refreshHol(); }).catch(onWriteFailure);
    };
  }

  function wrapDelHol() {
    if (typeof delHol !== 'function') return;
    var origDelHol = delHol;
    delHol = function (d) {
      var args = arguments;
      if (isLocked(d)) { toast('🔒 Closed pay cycle — cannot be changed'); return; }
      runButtonAction(function () {
        return fetch('/api/attendance/holidays/' + encodeURIComponent(d), { method: 'DELETE' }).then(parseJsonOrThrow);
      }).then(function () { origDelHol.apply(this, args); return refreshHol(); }).catch(onWriteFailure);
    };
  }

  // renHol/typHol's own triggering elements are an inline <input>/<select>
  // onchange, never a <button> - triggeringButton()'s own documented
  // defensive fallback (no spinner, action still runs) applies here, same
  // as every other non-button-triggered write-hook in this file.
  function wrapRenHol() {
    if (typeof renHol !== 'function') return;
    var origRenHol = renHol;
    renHol = function (d, v) {
      var args = arguments;
      v = v.trim();
      if (!v || isLocked(d)) { render(); return; }
      runButtonAction(function () {
        return postJson('/api/attendance/holidays', { date: d, name: v, type: HOLT[d] || 'Festival' });
      }).then(function () { origRenHol.apply(this, args); return refreshHol(); }).catch(onWriteFailure);
    };
  }

  function wrapTypHol() {
    if (typeof typHol !== 'function') return;
    var origTypHol = typHol;
    typHol = function (d, t) {
      var args = arguments;
      if (isLocked(d)) { render(); return; }
      runButtonAction(function () {
        return postJson('/api/attendance/holidays', { date: d, name: HOL[d] || '', type: t });
      }).then(function () { origTypHol.apply(this, args); return refreshHol(); }).catch(onWriteFailure);
    };
  }

  // ---------------- OFFICE LOCATIONS (C14 group 3) ----------------
  //
  // SITES is positionally indexed in the demo's own data shape (setSite/
  // setRad/delSite/pinHere all take an array index `i`, never an id) -
  // apBridgeService.buildSites() now rides a real `id` field alongside the
  // demo's own n/lat/lng/r keys (never read by any demo function itself)
  // specifically so these write-hooks can address the real server record.
  //
  // setUnit(i,u) is deliberately NOT wrapped - it only toggles the display
  // unit (m/km) of the SAME already-saved radius, a pure client-side
  // preference with no matching server field at all
  // (officeLocationService.upsertLocation has no `ru`/unit concept).

  function refreshSites() { return afterCreate('sites', function (data) { SITES = data.sites; }); }

  function wrapSetSite() {
    if (typeof setSite !== 'function') return;
    var origSetSite = setSite;
    setSite = function (i, k, v) {
      var args = arguments;
      var site = SITES[i];
      if (!site) return;
      var name = k === 'n' ? v : site.n;
      var lat = k === 'lat' ? Number(v) : site.lat;
      var lng = k === 'lng' ? Number(v) : site.lng;
      runButtonAction(function () {
        return postJson('/api/attendance/office-locations', { id: site.id, name: name, lat: lat, lng: lng, radiusM: site.r });
      }).then(function () { origSetSite.apply(this, args); return refreshSites(); }).catch(onWriteFailure);
    };
  }

  // setRad(i,v) - same unit-conversion + 20m-5km bound check the ORIGINAL
  // function does (duplicated here exactly, same convention as every other
  // write-hook's own validation copy), so an out-of-range value is never
  // even sent to the server.
  function wrapSetRad() {
    if (typeof setRad !== 'function') return;
    var origSetRad = setRad;
    setRad = function (i, v) {
      var args = arguments;
      var site = SITES[i];
      if (!site) return;
      v = Number(v);
      var m = site.ru === 'km' ? v * 1000 : v;
      if (!(m >= 20 && m <= 5000)) { toast('Radius must be between 20 m and 5 km'); render(); return; }
      var radiusM = Math.round(m);
      runButtonAction(function () {
        return postJson('/api/attendance/office-locations', { id: site.id, name: site.n, lat: site.lat, lng: site.lng, radiusM: radiusM });
      }).then(function () { origSetRad.apply(this, args); return refreshSites(); }).catch(onWriteFailure);
    };
  }

  function wrapAddSite() {
    if (typeof addSite !== 'function') return;
    var origAddSite = addSite;
    addSite = function () {
      var args = arguments;
      runButtonAction(function () {
        return postJson('/api/attendance/office-locations', { name: 'New office', lat: 22.5726, lng: 88.3639, radiusM: 150 });
      }).then(function () {
        origAddSite.apply(this, args);
        // SITES local-shadow-id fix - origAddSite's own local push has no
        // id at all (unlike ODA/LADJ's Date.now() shadow ids) until this
        // refetch replaces it with the real server record.
        return refreshSites();
      }).catch(onWriteFailure);
    };
  }

  function wrapDelSite() {
    if (typeof delSite !== 'function') return;
    var origDelSite = delSite;
    delSite = function (i) {
      var args = arguments;
      var site = SITES[i];
      if (!site) return;
      runButtonAction(function () {
        return fetch('/api/attendance/office-locations/' + encodeURIComponent(site.id), { method: 'DELETE' }).then(parseJsonOrThrow);
      }).then(function () { origDelSite.apply(this, args); return refreshSites(); }).catch(onWriteFailure);
    };
  }

  // pinHere(i) - deliberately does NOT call the original function at all,
  // unlike every other wrap in this file. origPinHere's own body reads the
  // device's live GPS position ITSELF via navigator.geolocation - calling
  // it a second time (after this wrap's own server-first read) would
  // re-query the GPS a second time, and two independent real sensor reads
  // of the same physical spot are not byte-identical (GPS jitter), which
  // could leave the locally-rendered pin subtly different from the one
  // just confirmed saved on the server. Instead this reads the position
  // ONCE, submits it server-first, and on success performs the IDENTICAL
  // local mutation origPinHere's own success callback would have done
  // (same server-first-then-original-mutation convention as every other
  // write-hook here - just with "the original mutation" copied inline
  // instead of re-invoked, since there's no reusable synchronous half to
  // call separately).
  function wrapPinHere() {
    if (typeof pinHere !== 'function') return;
    pinHere = function (i) {
      var site = SITES[i];
      if (!site) return;
      if (!navigator.geolocation || !window.isSecureContext) { toast('Location is blocked in this viewer'); return; }
      toast('Reading your location…');
      navigator.geolocation.getCurrentPosition(function (p) {
        var lat = +p.coords.latitude.toFixed(6), lng = +p.coords.longitude.toFixed(6);
        runButtonAction(function () {
          return postJson('/api/attendance/office-locations', { id: site.id, name: site.n, lat: lat, lng: lng, radiusM: site.r });
        }).then(function () {
          site.lat = lat; site.lng = lng;
          saveSites();
          log('Office pin captured on site: ' + site.n + ' (±' + Math.round(p.coords.accuracy) + ' m)');
          toast('Pin set · ±' + Math.round(p.coords.accuracy) + ' m');
          return refreshSites();
        }).catch(onWriteFailure);
      }, function (e) { toast('Could not read location: ' + e.message); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    };
  }

  // ---------------- FACE REGISTRATION (C14 group 4) ----------------
  //
  // fregSave(btn) - FREG.pending ({d: 128-float descriptor, thumb, q}) was
  // already computed client-side by the ORIGINAL fregProcess (face-api.js,
  // on-device, unchanged - this wrap starts only once a usable face is
  // already found). The real route (POST /faces) is itself gated to a
  // local test store only for now (AP_LOCAL_STORE=1, direct instruction,
  // "ask before enabling it against real employee data") - a real HR
  // console save against production data gets that exact 400 message
  // surfaced via the normal showError() toast, never silently bypassed or
  // special-cased here. No local-shadow-id refetch is needed (unlike
  // ODA/LADJ/SITES) - FACES is keyed by empCode, already the real id, so
  // origFregSave's own local mutation addresses the correct record as-is.
  //
  // photoJpeg (2026-12, direct instruction - dual-template server endpoint
  // work, mandatory before go-live, "single ar bulk duto-i ek-i helper
  // function use korbe") - FREG.photo (a <=640px JPEG, built by
  // demo-engine.js's own facePhotoJpeg640, the SAME helper the bulk wrap
  // below uses) is sent alongside the descriptor so the server can also
  // compute a real SFace verification template (faceTemplateService.
  // registerFace/computeSfaceTemplateFromPhoto) - exactly the same dual-
  // template + quality-gate + no-photo-storage path the bulk endpoint
  // uses, reused as-is, never a second server-side implementation.
  // FREG.photo is read ONCE here and immediately cleared (success or
  // failure) - it is never part of FREG.pending, so it can never end up
  // spread into the locally-persisted FACES[id] record. On success,
  // sfaceOk is stamped onto FREG.pending BEFORE origFregSave runs so the
  // very next render shows the real badge state immediately, without
  // waiting for a page reload to re-fetch it from the server.
  function wrapFregSave() {
    if (typeof fregSave !== 'function') return;
    var origFregSave = fregSave;
    fregSave = function (btn) {
      var args = arguments;
      if (!FREG.pending) return;
      if (!byId('frc').checked) { toast('Tick the consent box first'); return; }
      var id = FREG.id;
      var photo = FREG.photo;
      runButtonAction(function () {
        return postJson('/api/attendance/faces', { empCode: id, descriptor: FREG.pending.d, quality: FREG.pending.q, consent: true, photoJpeg: photo || undefined });
      }).then(function (result) {
        FREG.photo = null;
        FREG.pending.sfaceOk = !!(result && result.record && result.record.sfaceOk);
        origFregSave.apply(this, args);
      }).catch(function (err) { FREG.photo = null; onWriteFailure(err); });
    };
  }

  // faceBulkSaveOne(empId,pending) - Bulk photo registration's per-employee
  // save (2026-12, dual-template server endpoint work, mandatory before
  // go-live). The ORIGINAL function (demo-engine.js) stays a pure local
  // mutation, same architecture as fregSave above - this wrap does the
  // real POST /api/attendance/faces FIRST (one employee at a time, since
  // faceBulkRegisterAll's own loop already awaits each call before
  // starting the next - never a worker pool, matching the direct
  // instruction not to overload the server/laptop), only calling the
  // original on confirmed success.
  //
  // The matching photo (FBULK item's own `.photo`, built by the SAME
  // facePhotoJpeg640 helper fregSave's wrap above uses) isn't one of this
  // function's own arguments - looked up by matching object identity
  // against the live `pending` object instead (FBULK is a real global,
  // same technique wrapOdrApprove/wrapSaConfirmApply etc. already use to
  // reach into demo-engine.js's own in-memory state for data a wrapped
  // function's arguments don't carry). A failure here throws a real
  // Error (via postJson's own parseJsonOrThrow) that faceBulkRegisterAll's
  // existing try/catch already turns into that row's own CSV detail
  // column - no change needed there.
  function wrapFaceBulkSaveOne() {
    if (typeof faceBulkSaveOne !== 'function') return;
    var origFaceBulkSaveOne = faceBulkSaveOne;
    faceBulkSaveOne = function (empId, pending) {
      var args = arguments;
      var it = (FBULK.items || []).filter(function (x) { return x.pending === pending; })[0];
      var photo = it ? it.photo : null;
      return postJson('/api/attendance/faces', { empCode: empId, descriptor: pending.d, quality: pending.q, consent: true, source: 'bulk', photoJpeg: photo || undefined })
        .then(function (result) {
          if (it) it.photo = null;
          pending.sfaceOk = !!(result && result.record && result.record.sfaceOk);
          return origFaceBulkSaveOne.apply(this, args);
        }, function (err) {
          if (it) it.photo = null;
          throw err;
        });
    };
  }

  // faceDel(id) - deliberately does NOT call the original function at all
  // (same class of deviation as pinHere above). The ORIGINAL faceDel only
  // OPENS a confirm modal whose "Remove" button's own onclick is an
  // INLINE string (`delete FACES['${id}'];saveFaces();...`) - there is no
  // separate named function performing the actual deletion that a normal
  // wrap could intercept. Fixed by having this wrap open an equivalent
  // modal itself, with its own Remove button wired to a real server-first
  // DELETE, performing the identical local mutation the original inline
  // onclick would have done only once the server confirms success.
  function wrapFaceDel() {
    if (typeof faceDel !== 'function') return;
    faceDel = function (id) {
      var e = emp(id);
      if (!e) return;
      openM('<h3 style="margin:0 0 8px;color:var(--navy)">Remove face registration?</h3><div class="muted">' + e.name + ' will not be able to punch until the face is registered again.</div><div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="closeM()">Cancel</button><button class="btn no" onclick="apConfirmFaceDel(\'' + id + '\')">Remove</button></div>');
    };
    window.apConfirmFaceDel = function (id) {
      var e = emp(id);
      runButtonAction(function () {
        return fetch('/api/attendance/faces/' + encodeURIComponent(id), { method: 'DELETE' }).then(parseJsonOrThrow);
      }).then(function () {
        delete FACES[id];
        saveFaces();
        log('Face registration removed for ' + (e ? e.name : id) + ' (' + id + ')');
        closeM();
        toast('Face registration removed');
        render();
      }).catch(onWriteFailure);
    };
  }

  // ---------------- MATCHING SETTINGS (C14 group 4) ----------------
  //
  // setPol(k,v,t) is ONE generic function shared by both the Matching
  // settings card (V.faces - faceTh/faceLive/spoofMode) AND the separate
  // Policy page (V.policy - wfhCap/plAnnual/pfCeiling/pfRate/esicLimit/
  // esicEE/esicER/otMult/hrWa, plus cutoff/geoRadius/mpLop which have no
  // working onchange at all - see apBridgeService.js's own comment). This
  // group only wires the 3 Matching-settings keys through to the real
  // POST /policy/matching route (already extended with an optional
  // spoofMode field, 2026-12) - every other setPol() key still falls
  // through to the ORIGINAL function unchanged (demo-local only, exactly
  // as before this group), until C14 group 6 (Policy) wires the rest.
  //
  // Each of the 3 fields fires its own onchange independently (a <select>,
  // never a <button> - triggeringButton()'s documented no-spinner fallback
  // applies, same as renHol/typHol above) - rather than inventing a
  // partial-PATCH shape on the server, every call simply resends the
  // FULL current triple (reading whichever 2 fields aren't changing
  // straight off the live POLICY object), matching the server's own
  // all-3-required validation with zero route changes needed for the 2
  // pre-existing fields.
  var MATCHING_SETPOL_KEYS = { faceTh: 1, faceLive: 1, spoofMode: 1 };
  function refreshMatchingPolicy() {
    return fetch('/api/attendance/policy/matching').then(parseJsonOrThrow).then(function (data) {
      POLICY.faceTh = data.faceThreshold;
      POLICY.faceLive = data.livenessMode;
      POLICY.spoofMode = data.spoofMode;
    });
  }

  // ---------------- MISC POLICY (C14 group 6) ----------------
  //
  // The remaining setPol() keys from the Policy page (V.policy) - wfhCap/
  // plAnnual/pfCeiling/pfRate/esicLimit/esicEE/esicER/otMult/hrWa - now go
  // through the real POST /api/attendance/policy route (already complete,
  // server-side, from an earlier session). Unlike group 4's matching-
  // settings triple, this route accepts an arbitrary PARTIAL set of keys
  // per call, so each field only ever sends itself - no need to resend
  // the other 8 unchanged values. No percent/fraction conversion needed
  // here: the demo's own POLICY object already stores pfRate/esicEE/esicER
  // as plain percentage numbers (confirmed against demo-engine.js's own
  // initial state, e.g. pfRate:12, esicEE:0.75, esicER:3.25), exactly what
  // the server's MISC_POLICY_FIELDS scale:0.01 expects to receive - the
  // route itself does the %-to-fraction conversion on the way in, and its
  // GET mirror undoes it on the way out (see refreshMiscPolicy below).
  // cutoff/geoRadius/mpLop have no working onchange in the demo UI at all
  // (confirmed, apBridgeService.js's own comment) - nothing to wire here.
  var MISC_SETPOL_KEYS = { wfhCap: 1, plAnnual: 1, pfCeiling: 1, pfRate: 1, esicLimit: 1, esicEE: 1, esicER: 1, otMult: 1, hrWa: 1 };
  function refreshMiscPolicy() {
    return fetch('/api/attendance/policy').then(parseJsonOrThrow).then(function (data) {
      POLICY.wfhCap = data.wfhCap;
      POLICY.plAnnual = data.plAnnual;
      POLICY.pfCeiling = data.pfCeiling;
      POLICY.pfRate = data.pfRate;
      POLICY.esicLimit = data.esicLimit;
      POLICY.esicEE = data.esicEE;
      POLICY.esicER = data.esicER;
      POLICY.otMult = data.otMult;
      POLICY.hrWa = data.hrWa;
    });
  }
  function wrapSetPol() {
    if (typeof setPol !== 'function') return;
    var origSetPol = setPol;
    setPol = function (k, v, t) {
      var args = arguments;
      if (MATCHING_SETPOL_KEYS[k]) {
        var value = t === 'number' ? Number(v) : v;
        var faceThreshold = k === 'faceTh' ? value : Number(POLICY.faceTh);
        var livenessMode = k === 'faceLive' ? value : POLICY.faceLive;
        var spoofMode = k === 'spoofMode' ? value : POLICY.spoofMode;
        runButtonAction(function () {
          return postJson('/api/attendance/policy/matching', { faceThreshold: faceThreshold, livenessMode: livenessMode, spoofMode: spoofMode });
        }).then(function () { origSetPol.apply(this, args); }).catch(onWriteFailure);
        return;
      }
      if (MISC_SETPOL_KEYS[k]) {
        var miscValue = t === 'number' ? Number(v) : v;
        var payload = {};
        payload[k] = miscValue;
        runButtonAction(function () {
          return postJson('/api/attendance/policy', payload);
        }).then(function () { origSetPol.apply(this, args); }).catch(onWriteFailure);
        return;
      }
      return origSetPol.apply(this, args);
    };
  }

  // ---------------- ACCESS (C14 group 5) ----------------
  //
  // addHr/setHrRole/toggleHr all ultimately go through the same real
  // POST /api/attendance/section-access route (sectionAccessService.
  // upsertAccess) - there is no partial-PATCH shape, it always requires
  // the full {email, name, permission, active} quad, so setHrRole/toggleHr
  // each resend the OTHER 2 unchanged fields straight off the live
  // HRUSERS[i] record, same "full current state every call" convention as
  // group 4's setPol above. No delHr/remove-access function exists in the
  // demo UI at all (confirmed - the render only ever shows a role <select>
  // + an Enable/Disable toggle per row, never a delete button), so the
  // real DELETE /section-access/:email route has nothing to wrap here.
  // Re-fetch the real current record for ONE email via the existing
  // Owner-only list route (2026-12-17, live bug fix) - the role <select>
  // and the Enable/Disable <button> are two SEPARATE DOM elements in the
  // same row, so runButtonAction's own button-disable protection (which
  // relies on window.event.target.closest('button')) never covers one
  // while the other is mid-request. A real HR admin who changes the role
  // then immediately clicks the toggle before the role write's own local-
  // state update lands would otherwise have the toggle resend the STALE
  // (pre-change) permission/active, silently reverting the just-made
  // change. Fetching fresh here, right before resending, closes that
  // race for real - no new route needed, this list route already exists.
  function fetchCurrentAccess(email) {
    return fetch('/api/attendance/section-access').then(parseJsonOrThrow).then(function (data) {
      var items = (data && data.items) || [];
      for (var i = 0; i < items.length; i++) { if (items[i].email === email) return items[i]; }
      return null;
    });
  }
  function wrapSetHrRole() {
    if (typeof setHrRole !== 'function') return;
    var origSetHrRole = setHrRole;
    setHrRole = function (i, r) {
      var u = HRUSERS[i];
      if (!u) return;
      runButtonAction(function () {
        return fetchCurrentAccess(u.email).then(function (current) {
          var active = current ? current.active : u.active;
          return postJson('/api/attendance/section-access', { email: u.email, name: u.name, permission: r, active: active });
        });
      }).then(function () { origSetHrRole(i, r); }).catch(onWriteFailure);
    };
  }
  function wrapToggleHr() {
    if (typeof toggleHr !== 'function') return;
    toggleHr = function (i) {
      var u = HRUSERS[i];
      if (!u) return;
      runButtonAction(function () {
        return fetchCurrentAccess(u.email).then(function (current) {
          var permission = current ? current.permission : u.role;
          var nextActive = current ? !current.active : !u.active;
          return postJson('/api/attendance/section-access', { email: u.email, name: u.name, permission: permission, active: nextActive })
            .then(function () { return { permission: permission, nextActive: nextActive }; });
        });
      }).then(function (resolved) {
        // Apply the REAL resolved values the server just accepted, never
        // the original function's own blind "!HRUSERS[i].active" flip -
        // that flip would be wrong here if fetchCurrentAccess above found
        // the local cache was stale (see comment above).
        u.active = resolved.nextActive;
        u.role = resolved.permission;
        if (typeof log === 'function') log('Section access ' + (u.active ? 'enabled' : 'disabled') + ' for ' + u.name);
        if (typeof toast === 'function') toast('Access ' + (u.active ? 'enabled' : 'disabled'));
        if (typeof render === 'function') render();
      }).catch(onWriteFailure);
    };
  }
  function wrapAddHr() {
    if (typeof addHr !== 'function') return;
    var origAddHr = addHr;
    addHr = function () {
      // The exact same validation the original function does, BEFORE ever
      // touching the server - this is the one write-hook here that reads
      // its own input straight from the DOM rather than from args, so the
      // "server-first" rule only ever applies once these checks (identical
      // wording/behavior to the untouched original) already pass.
      var n = byId('hn').value.trim();
      var e = byId('he').value.trim().toLowerCase();
      if (!n || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { if (typeof toast === 'function') toast('Valid name and email required'); return; }
      if (HRUSERS.some(function (u) { return u.email === e; })) { if (typeof toast === 'function') toast('Already has access'); return; }
      var permission = byId('hp').value;
      runButtonAction(function () {
        return postJson('/api/attendance/section-access', { email: e, name: n, permission: permission, active: true });
      }).then(function () { origAddHr(); }).catch(onWriteFailure);
    };
  }

  // ---------------- AUDIT TRAIL (C15 REAL DATA ONLY, 2026-12) ----------------
  //
  // AUDIT is a pure READ view (no write-hook to wrap) - demo-engine.js's
  // own 6 hardcoded demo seed entries were removed (AUDIT starts empty)
  // and the view now fetches the real combined feed from the server
  // (auditTrailService.listCombinedAudit via GET /api/attendance/audit),
  // same "replace the module-level array, then render()" pattern as
  // refreshRv/refreshHol/refreshSites above - just with real filters
  // (from/to/user/action/empCode) built from the view's own S.af state
  // instead of a fixed collection name.
  function refreshAudit(filters) {
    var f = filters || {};
    var params = [];
    if (f.from) params.push('from=' + encodeURIComponent(f.from));
    if (f.to) params.push('to=' + encodeURIComponent(f.to));
    if (f.user) params.push('user=' + encodeURIComponent(f.user));
    if (f.action) params.push('action=' + encodeURIComponent(f.action));
    if (f.empCode) params.push('empCode=' + encodeURIComponent(f.empCode));
    var qs = params.length ? '?' + params.join('&') : '';
    return fetch('/api/attendance/audit' + qs).then(parseJsonOrThrow).then(function (data) {
      AUDIT.length = 0;
      (data.items || []).forEach(function (it) { AUDIT.push(it); });
      // audit-outbox failed-count (item, 2026-12, direct instruction) -
      // AUDIT_OUTBOX_FAILED_COUNT is a `let` top-level binding declared in
      // demo-engine.js (default 0), V.audit's own markup reads it to show
      // an alert banner when a real audit event never made it to SQL
      // after 3 tries. A BARE reassignment (no var/let/const - it's
      // already declared in that earlier <script> tag) - `window.` would
      // silently write an unrelated property instead and never touch the
      // real binding, same documented gotcha as LEAVES/ME above.
      AUDIT_OUTBOX_FAILED_COUNT = data.outboxFailedCount || 0;
    });
  }
  function applyAuditFilter() {
    withViewBusy(function () { return refreshAudit(S.af).then(function () { render(); }).catch(function () {}); });
  }
  function clearAuditFilter() {
    S.af = { from: '', to: '', user: '', action: '', empCode: '' };
    applyAuditFilter();
  }
  window.applyAuditFilter = applyAuditFilter;
  window.clearAuditFilter = clearAuditFilter;

  // ---------------- DEVICE MANAGEMENT (C16, 2026-12) ----------------
  //
  // Same "no original demo function to wrap" shape as Audit Trail above -
  // DEVROWS/BLOCKED are pure READ views (no demo seed, no restore() entry,
  // see demo-engine.js's own comment by their declaration), refreshed via
  // wrapGo on navigating to 'deviceMgmt'. The reset action (single or
  // bulk - demo-engine.js's modal always calls this ONE function, always
  // through the bulk route, since that route already handles a 1-element
  // array correctly and always writes its own separate audit entry per
  // employee) is the one real write-hook here.
  function refreshDevices() {
    return fetch('/api/attendance/employee-access/devices').then(parseJsonOrThrow).then(function (data) {
      DEVROWS.length = 0;
      (data.rows || []).forEach(function (r) { DEVROWS.push(r); });
    });
  }
  function refreshBlocked() {
    return fetch('/api/attendance/employee-access/blocked-attempts').then(parseJsonOrThrow).then(function (data) {
      BLOCKED.length = 0;
      (data.items || []).forEach(function (it) { BLOCKED.push(it); });
    });
  }
  function refreshDeviceMgmt() {
    return Promise.all([refreshDevices(), refreshBlocked()]);
  }
  // Mirrors demo-engine.js's own dmOpenResetModal() decision of when to
  // show the "type N to confirm" box - re-checked here since this is the
  // one function that actually performs the write, never trusting the
  // modal's own client-side gate alone.
  function dmConfirmReset(codes) {
    var reasonEl = byId('dmReason');
    var reason = reasonEl ? reasonEl.value : '';
    var noteEl = byId('dmNote');
    var note = noteEl ? noteEl.value.trim() : '';
    if (!reason) { if (typeof toast === 'function') toast('Select a reason'); return; }
    if (reason === 'Other' && !note) { if (typeof toast === 'function') toast('Note is required for "Other"'); return; }
    if (codes.length > 10) {
      var countEl = byId('dmCountConfirm');
      if (!countEl || countEl.value.trim() !== String(codes.length)) {
        if (typeof toast === 'function') toast('Type ' + codes.length + ' to confirm');
        return;
      }
    }
    runButtonAction(function () {
      return postJson('/api/attendance/employee-access/bulk-reset-device', { empCodes: codes, reason: reason, note: note });
    }).then(function () {
      codes.forEach(function (c) { delete S.dm.sel[c]; });
      if (typeof closeM === 'function') closeM();
      return refreshDeviceMgmt();
    }).then(function () { render(); }).catch(onWriteFailure);
  }
  window.dmConfirmReset = dmConfirmReset;

  // ---------------- FLAGGED PUNCHES (Face B, 2026-12) ----------------
  //
  // Same "no original demo function to wrap" shape as Device Management
  // above - FLAGROWS is a pure READ view (no demo seed, no restore() entry,
  // see demo-engine.js's own comment by its declaration), refreshed via
  // wrapGo on navigating to 'flaggedPunches'. clear/block/unblock/
  // clear-cooldown reuse the EXACT same routes the pre-existing
  // workforce.html Flagged Punches section already calls - no new server
  // logic, just a second real UI surfacing the same already-built actions.
  function refreshFlaggedPunches() {
    return fetch('/api/attendance/flagged-punches?limit=200').then(parseJsonOrThrow).then(function (data) {
      FLAGROWS.length = 0;
      (data.items || []).forEach(function (it) { FLAGROWS.push(it); });
    });
  }
  function flagAction(empCode, action) {
    var routeByAction = { clear: 'clear-punch-flag', block: 'block-punch', unblock: 'unblock-punch', clearcooldown: 'clear-cooldown' };
    var route = routeByAction[action];
    if (!route) return;
    if (action === 'block' && !confirm('Block ' + empCode + '\'s punching until manually unblocked?')) return;
    runButtonAction(function () {
      return postJson('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/' + route, {});
    }).then(function () {
      return refreshFlaggedPunches();
    }).then(function () { render(); }).catch(onWriteFailure);
  }
  window.flagAction = flagAction;

  // -------------- REPORTING HEAD OVERRIDE (Item 3, 2026-12) --------------
  //
  // Same "no original demo function to wrap" shape as Device Management/
  // Flagged Punches above - HODOV_CANDIDATES/HODOV_LIST/HODOV_EMPS are pure
  // READ views (no demo seed, no restore() entry, see demo-engine.js's own
  // comment by their declaration), refreshed via wrapGo on navigating to
  // 'hodOverride'. Save/Reset are the two real writes, hitting the exact
  // same GET/POST/DELETE /hod-overrides routes effectiveApproverService's
  // own test suite already verifies (self-approval/inactive-target
  // rejections surface as a 400 here, shown via toast).
  function refreshHodOverrides() {
    return fetch('/api/attendance/hod-overrides').then(parseJsonOrThrow).then(function (data) {
      HODOV_CANDIDATES.length = 0;
      (data.candidates || []).forEach(function (c) { HODOV_CANDIDATES.push(c); });
      HODOV_LIST.length = 0;
      (data.overrides || []).forEach(function (o) { HODOV_LIST.push(o); });
      HODOV_EMPS.length = 0;
      (data.employees || []).forEach(function (e) { HODOV_EMPS.push(e); });
    });
  }
  function hovSave(empCode) {
    var sel = byId('hovSel_' + empCode);
    var hodEmpCode = sel ? sel.value : '';
    if (!hodEmpCode) { if (typeof toast === 'function') toast('Choose a reporting head first'); return; }
    runButtonAction(function () {
      return postJson('/api/attendance/hod-overrides/' + encodeURIComponent(empCode), { hodEmpCode: hodEmpCode });
    }).then(function () {
      return refreshHodOverrides();
    }).then(function () {
      // Clear any leftover search text (2026-12 fix) - otherwise a search
      // that matched ONLY the just-resolved employee would filter the
      // fresh, non-empty HODOV_CANDIDATES down to zero and look "stuck".
      if (S && S.hov) S.hov.q = '';
      if (typeof toast === 'function') toast('Reporting head updated');
      render();
    }).catch(onWriteFailure);
  }
  function hovReset(empCode) {
    runButtonAction(function () {
      return fetch('/api/attendance/hod-overrides/' + encodeURIComponent(empCode), { method: 'DELETE' }).then(parseJsonOrThrow);
    }).then(function () {
      return refreshHodOverrides();
    }).then(function () {
      if (typeof toast === 'function') toast('Reset to HR data');
      render();
    }).catch(onWriteFailure);
  }
  window.hovSave = hovSave;
  window.hovReset = hovReset;

  // -------------- DEPARTMENT HODS (read-only console redesign, 2026-12) --
  //
  // HODDEPTS is real-server-only, same posture as HODOV_* above - the
  // route's own comment (attendancePayrollRoutes.js) already documents
  // `?refresh=1` as "the console's own 'Refresh now' button", so this is
  // that button's actual implementation, not a new convention.
  function refreshHodDepts(force) {
    return fetch('/api/attendance/hods' + (force ? '?refresh=1' : '')).then(parseJsonOrThrow).then(function (data) {
      HODDEPTS.length = 0;
      (data.departments || []).forEach(function (d) { HODDEPTS.push(d); });
    });
  }
  function refreshHodDeptsForce() { return refreshHodDepts(true); }
  window.refreshHodDepts = refreshHodDeptsForce;

  // go(v) is the demo's own generic nav function (S.view=v;render()) - it
  // doesn't refetch anything for any other view either (RV/HOL/SITES/POLICY
  // are only ever refreshed via a write-hook's own afterCreate or restore(),
  // never on plain navigation), but Audit has no write hook to piggyback a
  // refresh onto at all, so every real audit action taken elsewhere in the
  // same session (e.g. another admin's recent change) would otherwise never
  // show up until the next full page reload. Wrapped narrowly - only the
  // 'audit' target re-fetches; every other view navigates exactly as before.
  function wrapGo() {
    if (typeof go !== 'function') return;
    var origGo = go;
    go = function (v) {
      var args = arguments;
      origGo.apply(this, args);
      if (v === 'audit') refreshAudit(S.af).then(function () { render(); }).catch(function () {});
      if (v === 'deviceMgmt') refreshDeviceMgmt().then(function () { render(); }).catch(function () {});
      if (v === 'flaggedPunches') refreshFlaggedPunches().then(function () { render(); }).catch(function () {});
      if (v === 'hodOverride') refreshHodOverrides().then(function () { render(); }).catch(function () {});
      if (v === 'hods') refreshHodDepts(false).then(function () { render(); }).catch(function () {});
    };
  }

  // restore() (C14 group 1/2, direct instruction) - its own unguarded
  // localStorage merge (`if(o.RV&&o.RV.length){RV=o.RV;syncRV()}`,
  // `if(o.HOL)HOL=o.HOL;if(o.HOLT)HOLT=o.HOLT;`) can silently clobber this
  // page's real, server-bridged RV/HOL/HOLT with stale demo data left in
  // THIS SAME BROWSER's localStorage from an earlier visit to the public,
  // unauthenticated demo page (shared `attendx_*` keys) - called
  // unconditionally at page boot (before this file even loads, so wrapping
  // alone can't prevent that first call), by the WI topbar's own "Refresh"
  // button (`onclick="restore();render();toast(...)"`), and by the
  // cross-tab `storage` event listener. Fixed two ways: (1) an immediate
  // one-time refetch right here, undoing whatever the boot-time call
  // already did, before the user has had a chance to see or act on a
  // clobbered screen; (2) wrapping restore() so every FUTURE call (Refresh
  // button, storage event) re-syncs from the server immediately afterward
  // too. Every OTHER field restore() touches (LEAVES/DEPTS/COAPP/LADJ/
  // HRUSERS/WISH/AUDIT) is deliberately left as-is here - out of scope for
  // these groups, addressed by each field's own C14 group as it's built.
  // POLICY is now fully in scope (C14 groups 4+6) - refreshMatchingPolicy()
  // and refreshMiscPolicy() together re-sync every server-bridged POLICY
  // key after restore()'s own unguarded `Object.assign(POLICY,o.POLICY)`
  // merge, which could otherwise clobber them with stale demo localStorage
  // data. cutoff/geoRadius/mpLop remain demo-local only (no working onchange
  // in the UI at all, see MISC_SETPOL_KEYS' own comment above).
  function wrapRestore() {
    if (typeof restore !== 'function') return;
    var origRestore = restore;
    restore = function () {
      var args = arguments;
      origRestore.apply(this, args);
      refreshRv().catch(function () {});
      refreshHol().catch(function () {});
      refreshSites().catch(function () {});
      refreshMatchingPolicy().catch(function () {});
      refreshMiscPolicy().catch(function () {});
      refreshAudit(S.af).catch(function () {});
    };
  }

  wrapAct();
  wrapCoAct();
  wrapAssignLeave();
  wrapLaConfirmApply();
  wrapOdrApprove();
  wrapOdrReject();
  wrapOdrNotify();
  wrapOdaConfirmApply();
  wrapOdaRevoke();
  wrapSaveShift();
  wrapDelShift();
  wrapSaveGrp();
  wrapDelGrp();
  wrapSaConfirmApply();
  wrapAddHol();
  wrapDelHol();
  wrapRenHol();
  wrapTypHol();
  wrapSetSite();
  wrapSetRad();
  wrapAddSite();
  wrapDelSite();
  wrapPinHere();
  wrapFregSave();
  wrapFaceBulkSaveOne();
  wrapFaceDel();
  wrapSetPol();
  wrapSetHrRole();
  wrapToggleHr();
  wrapAddHr();
  wrapGo();
  wrapRestore();
  // One-time boot-time RV/HOL/SITES/policy re-sync (see wrapRestore's own
  // comment above) - undoes whatever the page's own unconditional
  // restore() call already did to RV/HOL/HOLT/SITES/POLICY before this
  // file loaded.
  refreshRv().catch(function () {});
  refreshHol().catch(function () {});
  refreshSites().catch(function () {});
  refreshMatchingPolicy().catch(function () {});
  refreshMiscPolicy().catch(function () {});
  refreshAudit(S.af).catch(function () {});
})();
