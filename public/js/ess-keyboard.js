/* ESS FIX ROUND 4 (2026-12, item 1b + direct instruction "ek-i helper") - the
   ONE on-screen-keyboard helper, loaded by BOTH the sign-in page
   (src/views/attendx.html) and Home (src/views/attendx-demo.html), so every
   text field in the app - sign-in mobile number / OTP / HR code, and Home's
   Leave / WFH / Outdoor reason + date fields, punch-sheet note, profile
   fields - behaves the same way.

   The live symptom (Samsung, Android 12+, installed PWA): the mobile-number
   field first hid behind the keyboard's suggestion bar, then the page
   jumped. Chrome Android's default (no interactive-widget meta - and the
   Owner explicitly chose NOT to add one, because resizes-content would also
   re-layout Home's fixed bottom nav and every sheet) keeps the LAYOUT
   viewport at full height and only shrinks the VISUAL viewport, so
   (a) nothing makes room for the last part of the page, and (b) the browser's
   own focus-scroll is a hard jump that can overshoot.
   What this does instead, using only the visualViewport API:
     1. measures the keyboard (top-window innerHeight - visualViewport
        height - offsetTop) - from the TOP window when running inside the Home
        iframe, since an iframe's own visualViewport does not shrink,
     2. publishes it as CSS (html.ax-kb-open, --ax-kb, --ax-vvh) so the page
        gets matching bottom padding (always scrollable while the keyboard is
        up, last control reachable) and a bottom sheet is lifted above the
        keyboard (see attendx-login.css / ess-viewport.css),
     3. smoothly scrolls the focused field - AND the primary button that
        follows it in the same step - into the visible part of the screen
        (never pushing the field itself off the top).
   The fixed bottom nav is never moved: nothing here touches layout viewport
   units or fixed positioning. Pure additive; no field/handler of the app is
   replaced. */
(function () {
  'use strict';
  if (window.__axKb) return;
  var root = document.documentElement;
  var KB_MIN = 80;      // px of visual-viewport shrink that counts as "keyboard open"
  var MARGIN = 16;      // breathing room kept around the revealed controls
  var COLLAPSE_MS = 620; // sign-in hero collapse (attendx-login.css) takes ~450ms - never scroll the document before it settled
  var kbOpenedAt = 0;
  var lateTimer = 0;
  var NON_TEXT = { checkbox: 1, radio: 1, button: 1, submit: 1, reset: 1, file: 1, range: 1, color: 1, image: 1 };

  function topWin() { try { return window.top && window.top.document ? window.top : window; } catch (e) { return window; } }
  function topVV() { var t = topWin(); return t.visualViewport || window.visualViewport || null; }
  function frameTop() { try { return window.frameElement ? window.frameElement.getBoundingClientRect().top : 0; } catch (e) { return 0; } }

  function isTextField(el) {
    if (!el || !el.tagName) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if (el.tagName === 'INPUT') return !NON_TEXT[(el.type || 'text').toLowerCase()];
    return !!el.isContentEditable;
  }

  // visible band of THIS document's coordinate space + the keyboard height
  function state() {
    var vv = topVV(), tw = topWin();
    if (!vv) return { kb: 0, top: 0, bottom: window.innerHeight, vvh: window.innerHeight };
    var kb = Math.max(0, Math.round(tw.innerHeight - vv.height - vv.offsetTop));
    var off = frameTop();
    return { kb: kb, top: vv.offsetTop - off, bottom: vv.offsetTop + vv.height - off, vvh: Math.round(vv.height) };
  }

  function publish() {
    var s = state();
    var open = s.kb > KB_MIN && isTextField(document.activeElement);
    if (open && !root.classList.contains('ax-kb-open')) kbOpenedAt = Date.now();
    root.classList.toggle('ax-kb-open', open);
    root.style.setProperty('--ax-kb', (open ? s.kb : 0) + 'px');
    root.style.setProperty('--ax-vvh', s.vvh + 'px');
    return open ? s : null;
  }

  function scrollableAncestors(el) {
    var out = [];
    for (var n = el.parentElement; n && n !== document.body && n !== root; n = n.parentElement) {
      var oy = getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) out.push(n);
    }
    out.push(document.scrollingElement || root);
    return out;
  }

  // follower = the primary button of the same step/card (Send OTP / Verify /
  // Sign in / Save) so it stays above the keyboard together with the field
  function followerOf(el) {
    var sel = el.getAttribute && el.getAttribute('data-kb-follow');
    if (sel) { try { return document.querySelector(sel); } catch (e) { return null; } }
    var scope = el.closest && el.closest('.step');
    return scope ? scope.querySelector('button.btn') : null;
  }

  function reveal(el, smooth) {
    if (!el || !el.getBoundingClientRect || el !== document.activeElement) return;
    var s = publish();
    if (!s) return;
    // ESS round 6 (A2): on the sign-in page the hero collapses while the keyboard is up (attendx-login.css) - the layout is still moving for ~450ms after it opens, so a scroll computed now would push the hero half off the top. Wait for it to settle, then reveal once.
    if (el.closest && el.closest('#axLoginView') && Date.now() - kbOpenedAt < COLLAPSE_MS) {
      clearTimeout(lateTimer);
      lateTimer = setTimeout(function () { reveal(el, true); }, COLLAPSE_MS - (Date.now() - kbOpenedAt) + 30);
      return;
    }
    var r = el.getBoundingClientRect();
    var f = followerOf(el);
    var fr = f ? f.getBoundingClientRect() : null;
    var visTop = s.top + MARGIN, visBottom = s.bottom - MARGIN;
    var wantBottom = fr ? Math.max(r.bottom, fr.bottom) : r.bottom;
    var delta = 0;
    if (wantBottom > visBottom) delta = wantBottom - visBottom;      // scroll content up
    if (r.top - delta < visTop) delta = r.top - visTop;              // never push the field itself off the top
    if (Math.abs(delta) < 2) return;
    var anc = scrollableAncestors(el), left = delta;
    for (var i = 0; i < anc.length && Math.abs(left) >= 1; i++) {
      var a = anc[i], before = a.scrollTop;
      var max = a.scrollHeight - a.clientHeight;
      var target = Math.max(0, Math.min(max, before + left));
      if (target === before) continue;
      if (smooth && a.scrollTo) a.scrollTo({ top: target, behavior: 'smooth' });
      else a.scrollTop = target;
      left -= (target - before);
    }
  }

  var timers = [];
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  // the keyboard animates in over ~250-400ms and fires several resize events
  function scheduleReveal(el) {
    clearTimers();
    [0, 120, 280, 520].forEach(function (ms) { timers.push(setTimeout(function () { reveal(el, true); }, ms)); });
  }

  document.addEventListener('focusin', function (e) { if (isTextField(e.target)) scheduleReveal(e.target); }, true);
  document.addEventListener('focusout', function () { setTimeout(publish, 150); }, true);

  var vv = topVV();
  if (vv && vv.addEventListener) {
    var raf = 0;
    var onChange = function () {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        publish();
        var a = document.activeElement;
        if (isTextField(a)) reveal(a, true);
      });
    };
    vv.addEventListener('resize', onChange);
    vv.addEventListener('scroll', onChange);
  }

  // test/diagnostic seam (read-only): lets the frame suite drive a synthetic
  // keyboard through the very same code path the real visualViewport events use
  window.__axKb = { state: state, publish: publish, reveal: reveal, scheduleReveal: scheduleReveal };
})();
