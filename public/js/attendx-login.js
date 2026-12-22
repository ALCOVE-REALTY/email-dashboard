// AttendX sign-in (LOGIN FLOW redesign, 2026-12, direct instruction).
// Behaviour copied from docs/attendance-payroll/design/attendx-login-demo.html
// (OTP 6-box auto-advance/backspace/paste/auto-submit, field + box shake,
// spinner-only buttons, 30s resend countdown, step slide, header shrink,
// home slide-up) - the demo's REG/CODE constants, fake setTimeout delays,
// hint lines and home mock are replaced by the real API:
//   POST /api/attendx/auth/request-otp   -> waits for the provider to accept
//   POST /api/attendx/auth/verify-otp    -> issues the lifetime session
//   POST /api/attendx/auth/verify-one-time-code (HR fallback, kept)
//   GET  /api/attendx/me                 -> signed in? / why signed out?
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const root = $('axLoginView');
  if (!root) return;

  const NETWORK_TIMEOUT_MS = 15000; // > the server's own 10s provider timeout
  // basePath.js's runtime shim prefixes fetch/XHR/window.open under the
  // platform's /p/<slug>/ path, but NOT location navigation - so the base
  // (window.__APP_BASE__, empty locally) is added here explicitly.
  const HOME_URL = (window.__APP_BASE__ || '') + '/api/attendx/app?embedded=1';
  const MSG = {
    invalid: 'Please enter a valid 10-digit mobile number.',
    sendFailed: "We couldn't send the OTP right now. Please try again.",
    verifyFailed: "We couldn't verify the OTP right now. Please try again.",
    codeFailed: "We couldn't sign you in right now. Please try again."
  };

  // Same localStorage key the rest of AttendX uses (attendx.js / device binding).
  function getDeviceId() {
    try {
      let id = localStorage.getItem('attendx_device_id');
      if (!id) {
        id = window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
        localStorage.setItem('attendx_device_id', id);
      }
      return id;
    } catch (err) { return 'no-storage-' + Date.now(); }
  }
  const deviceId = getDeviceId();

  async function postJson(url, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal, credentials: 'same-origin' });
      let data = null;
      try { data = await res.json(); } catch (err) { data = null; }
      return { status: res.status, data: data || {} };
    } catch (err) {
      return { status: 0, data: {} };
    } finally { clearTimeout(timer); }
  }

  // ---------------- reference helpers ----------------
  const mob = $('axlMob'), sendBtn = $('axlSendBtn'), verBtn = $('axlVerBtn');
  const LABELS = { axlSendLbl: 'Send OTP', axlVerLbl: 'Verify', axlCodeLbl: 'Sign in' };
  const FIELD_OF = { m: 'axlMf', c: 'axlCf' };
  let timer = null;
  let currentPhone = null;
  let webOtpAbort = null;

  function showErr(p, msg) {
    $('axl' + p.toUpperCase() + 'ErrT').textContent = msg;
    $('axl' + p.toUpperCase() + 'Err').classList.add('show');
    if (FIELD_OF[p]) $(FIELD_OF[p]).classList.add('bad');
  }
  function hideErr(p) {
    $('axl' + p.toUpperCase() + 'Err').classList.remove('show');
    if (FIELD_OF[p]) $(FIELD_OF[p]).classList.remove('bad');
    else $('axlOtp').classList.remove('bad');
  }
  function shake(el) {
    el.classList.remove('shake');
    void el.offsetWidth; // restart the animation on repeat errors
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 400);
  }
  // Spinner only - no text, no tick (direct instruction); visually-hidden label.
  function busy(btn, lbl, on, aria) {
    btn.disabled = on;
    btn.setAttribute('aria-busy', on ? 'true' : 'false');
    $(lbl).innerHTML = on ? '<span class="spin"></span><span class="sr">' + aria + '</span>' : LABELS[lbl];
  }
  // ESS FIX ROUND 2 (2026-12, item 2) - a short checkmark swap, shown on
  // whichever button is actually driving this sign-in (OTP Verify, or the
  // HR one-time-code button - see goHome()'s own tickTarget) ONLY once
  // Home's entire payload is genuinely ready (see goHome()'s
  // contentReadyPromise), replacing the spinner for ~200ms right before the
  // forward transition begins.
  function showVerifyTick(target) {
    const t = target || { btn: verBtn, lbl: 'axlVerLbl' };
    t.btn.disabled = true;
    $(t.lbl).innerHTML = '<span class="tick">\u2713</span><span class="sr">Verified</span>';
  }

  // 10-digit Indian mobile: +91 / leading 0 / spaces / dashes stripped.
  function cleanMobile(v) {
    let d = String(v || '').replace(/\D/g, '');
    if (d.length > 10 && d.startsWith('91')) d = d.slice(d.length - 10);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d.slice(0, 10);
  }
  function isValidMobile(d) { return /^[6-9]\d{9}$/.test(d); }

  mob.addEventListener('input', () => {
    const d = cleanMobile(mob.value);
    if (mob.value !== d) mob.value = d;
    sendBtn.classList.toggle('dim', d.length !== 10);
    hideErr('m');
  });
  mob.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendOtp(); });
  sendBtn.addEventListener('click', sendOtp);

  // ---------------- Screen 1: Send OTP ----------------
  async function sendOtp() {
    if (sendBtn.disabled) return; // double-tap guard
    const d = cleanMobile(mob.value);
    if (!isValidMobile(d)) { showErr('m', MSG.invalid); shake($('axlMf')); return; }
    hideErr('m');
    busy(sendBtn, 'axlSendLbl', true, 'Sending OTP');
    const { status, data } = await postJson('/api/attendx/auth/request-otp', { phone: d, deviceId });
    busy(sendBtn, 'axlSendLbl', false);
    if (status === 200 && data.ok) { currentPhone = d; goOtp(data); return; }
    showErr('m', data.error || MSG.sendFailed);
    shake($('axlMf'));
  }

  function slide(from, to) {
    $(from).classList.add(to === 'axlS1' ? 'out-right' : 'out-left');
    $(from).setAttribute('aria-hidden', 'true');
    $(to).classList.remove('out-left', 'out-right');
    $(to).removeAttribute('aria-hidden');
  }

  function goOtp(data) {
    $('axlMasked').textContent = data.maskedPhone || '';
    const dev = $('axlDevCode');
    if (data.devCode) { dev.textContent = 'Dev only · OTP ' + data.devCode; dev.hidden = false; } else { dev.hidden = true; dev.textContent = ''; }
    slide('axlS1', 'axlS2');
    $('axlTop').classList.add('small');
    buildOtp();
    startTimer(data.resendInSec || 30);
    hideErr('o');
    listenForWebOtp();
  }
  function back() {
    stopWebOtp();
    slide('axlS2', 'axlS1');
    $('axlTop').classList.remove('small');
    clearInterval(timer);
    setTimeout(() => mob.focus(), 300);
  }
  $('axlBackBtn').addEventListener('click', back);

  // ---------------- Screen 2: OTP boxes ----------------
  function buildOtp() {
    const box = $('axlOtp');
    box.innerHTML = '';
    box.classList.remove('bad');
    for (let i = 0; i < 6; i++) {
      const inp = document.createElement('input');
      inp.inputMode = 'numeric';
      inp.type = 'text';
      inp.setAttribute('aria-label', 'Digit ' + (i + 1));
      inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
      inp.addEventListener('input', () => {
        const d = inp.value.replace(/\D/g, '');
        if (d.length > 1) { fillAll(d); return; } // SMS autofill / paste into one box
        inp.value = d;
        inp.classList.toggle('fill', !!d);
        hideErr('o');
        if (d && i < 5) box.children[i + 1].focus();
        check();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !inp.value && i > 0) {
          const prev = box.children[i - 1];
          prev.focus(); prev.value = ''; prev.classList.remove('fill');
          check();
        }
      });
      inp.addEventListener('paste', (e) => {
        e.preventDefault();
        fillAll(((e.clipboardData || window.clipboardData).getData('text') || '').replace(/\D/g, ''));
      });
      box.appendChild(inp);
    }
    setTimeout(() => box.children[0].focus(), 450);
    check();
  }
  function fillAll(d) {
    const b = $('axlOtp').children;
    for (let i = 0; i < 6; i++) { b[i].value = d[i] || ''; b[i].classList.toggle('fill', !!d[i]); }
    b[Math.min(d.length, 5)].focus();
    hideErr('o');
    check();
  }
  function code() { return Array.from($('axlOtp').children).map((x) => x.value).join(''); }
  // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2, item 4) - the
  // instant the OTP is complete, blur whichever box still has focus so
  // the on-screen keyboard STARTS closing immediately (never waiting for
  // the network round trip first) - and don't start the Home reveal
  // animation until the keyboard has actually finished closing (detected
  // via visualViewport's own 'resize' event - a closing keyboard shrinks
  // the visual viewport height), capped at 300ms in case that event is
  // ever unreliable on some device/browser. This is what used to let the
  // forward transition start with the keyboard still visibly covering
  // the bottom half of the freshly-revealed Home.
  // ESS round 6 (A3, 2026-12, direct instruction) - the OLD version resolved on
  // the FIRST visualViewport resize (the START of the keyboard closing) or
  // after 300ms, so the Home morph began while the keyboard was still sliding
  // down AND the page was still scroll-offset from the keyboard reveal -
  // one frame showed the title cut ("ove AttendX") with Home overlapping
  // below. Now: resolve only when (1) the keyboard is really closed, (2) the
  // document has smoothly scrolled back to 0, (3) the sign-in hero's own
  // expand-back transitions are finished - ceiling 1400ms so a device where
  // any signal never arrives still proceeds.
  function waitForKeyboardClose(maxWaitMs) {
    const ceiling = Math.max(maxWaitMs || 0, 1400);
    const t0 = performance.now();
    return new Promise((resolve) => {
      let scrollAsked = false;
      const rootEl = document.documentElement;
      const kbOpen = () => {
        if (rootEl.classList.contains('ax-kb-open')) return true;
        const vv = window.visualViewport;
        return vv ? (window.innerHeight - vv.height - vv.offsetTop) > 80 : false;
      };
      const layoutBusy = () => {
        try {
          return document.getAnimations().some((a) => a.playState === 'running' && a.constructor && a.constructor.name === 'CSSTransition' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#axLoginView'));
        } catch (e) { return false; }
      };
      const tick = () => {
        if (performance.now() - t0 > ceiling) { resolve(); return; }
        if (kbOpen()) { requestAnimationFrame(tick); return; }
        const y = window.pageYOffset || (document.scrollingElement ? document.scrollingElement.scrollTop : 0);
        if (y > 1) {
          if (!scrollAsked) { scrollAsked = true; try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } }
          requestAnimationFrame(tick); return;
        }
        if (layoutBusy()) { requestAnimationFrame(tick); return; }
        resolve();
      };
      requestAnimationFrame(tick);
    });
  }
  function waitForKeyboardCloseLegacy(maxWaitMs) {
    return new Promise((resolve) => {
      let done = false;
      const vv = window.visualViewport;
      const finish = () => {
        if (done) return;
        done = true;
        if (vv) vv.removeEventListener('resize', onResize);
        clearTimeout(timer);
        resolve();
      };
      const onResize = () => finish();
      if (vv) vv.addEventListener('resize', onResize);
      const timer = setTimeout(finish, maxWaitMs);
    });
  }
  function blurActiveOtpBox() {
    const active = document.activeElement;
    const box = $('axlOtp');
    if (active && box && box.contains(active) && typeof active.blur === 'function') active.blur();
  }
  // Auto-submit the moment 6 digits are in.
  function check() {
    const full = code().length === 6;
    verBtn.classList.toggle('dim', !full);
    if (full && !verBtn.disabled) { blurActiveOtpBox(); verify(); }
  }
  verBtn.addEventListener('click', verify);

  function clearBoxes(disable) {
    const o = $('axlOtp');
    Array.from(o.children).forEach((x) => { x.value = ''; x.classList.remove('fill'); x.disabled = Boolean(disable); });
    if (!disable && o.children[0]) o.children[0].focus();
    verBtn.classList.add('dim');
  }

  async function verify() {
    if (code().length !== 6 || verBtn.disabled) return;
    blurActiveOtpBox(); // also covers a manual Verify-button tap, not just the 6th-digit auto-submit
    const kbClosed = waitForKeyboardClose(1400); // starts now, runs IN PARALLEL with the network call below
    busy(verBtn, 'axlVerLbl', true, 'Verifying');
    const { status, data } = await postJson('/api/attendx/auth/verify-otp', { phone: currentPhone, code: code(), deviceId });
    if (status === 200 && data.ok) {
      stopWebOtp(); clearInterval(timer);
      await kbClosed; // never start the Home reveal while the keyboard is still visibly closing
      goHome();
      return;
    }
    busy(verBtn, 'axlVerLbl', false);
    const o = $('axlOtp');
    o.classList.add('bad');
    shake(o);
    showErr('o', data.error || MSG.verifyFailed);
    // No attempts left / expired / device refused -> boxes locked until a new OTP.
    const locked = data.code === 'too_many_wrong' || data.code === 'otp_expired' || status === 403;
    clearBoxes(locked);
  }

  function startTimer(seconds) {
    let t = seconds;
    const r = $('axlResendBtn');
    r.disabled = true;
    r.textContent = 'Resend in ' + t + 's';
    clearInterval(timer);
    timer = setInterval(() => {
      t--;
      if (t <= 0) { clearInterval(timer); r.disabled = false; r.textContent = 'Resend OTP'; }
      else r.textContent = 'Resend in ' + t + 's';
    }, 1000);
  }
  $('axlResendBtn').addEventListener('click', async () => {
    const r = $('axlResendBtn');
    if (r.disabled || !currentPhone) return;
    r.disabled = true;
    r.innerHTML = '<span class="spin" style="border-color:rgba(14,124,134,.25);border-top-color:#0E7C86;width:16px;height:16px;display:inline-block;vertical-align:middle"></span><span class="sr">Resending OTP</span>';
    const { status, data } = await postJson('/api/attendx/auth/request-otp', { phone: currentPhone, deviceId });
    if (status === 200 && data.ok) {
      hideErr('o');
      buildOtp();
      startTimer(data.resendInSec || 30);
      const dev = $('axlDevCode');
      if (data.devCode) { dev.textContent = 'Dev only · OTP ' + data.devCode; dev.hidden = false; }
      listenForWebOtp();
      return;
    }
    showErr('o', data.error || MSG.sendFailed);
    if (data.retryAfterSec) startTimer(data.retryAfterSec);
    else { r.disabled = false; r.textContent = 'Resend OTP'; }
  });

  // Android WebOTP auto-read (SMS provider only; a silent no-op elsewhere).
  function listenForWebOtp() {
    stopWebOtp();
    if (!('OTPCredential' in window) || !navigator.credentials) return;
    webOtpAbort = new AbortController();
    navigator.credentials.get({ otp: { transport: ['sms'] }, signal: webOtpAbort.signal })
      .then((cred) => { if (cred && cred.code) fillAll(String(cred.code).replace(/\D/g, '')); })
      .catch(() => {});
  }
  function stopWebOtp() {
    if (webOtpAbort) { try { webOtpAbort.abort(); } catch (err) { /* ignore */ } webOtpAbort = null; }
  }

  // ---------------- Success -> real Home (slide-up, then load - NO full
  // reload) ----------------
  // ESS LIVE POLISH item 2 (2026-12, root cause + fix - see final report for
  // the full writeup). Root cause of the old "12-15s blank screen showing
  // Dashboard/Arindam Saha" complaint: `location.replace(HOME_URL)` was a
  // full top-level navigation - the browser tears down this whole page/JS
  // context and starts a brand-new document from scratch (new HTML parse,
  // new CSS/font fetches, a fresh GET of the per-employee templated
  // /api/attendx/demo-engine.js, which used to run ~10 independent Sheets/
  // SQL/KV calls one after another - see apBridgeService.js's own PERF FIX
  // comment, that part is fixed there) - and attendx-demo.html's own static
  // body shell (src/views/attendx-demo.html) hardcodes literal "Dashboard"/
  // "AS"/"Arindam Saha" placeholder markup that sits on screen for the
  // ENTIRE duration of that reload, until demo-engine.js finishes loading
  // and overwrites it.
  //
  // Fix: Home's own page (/api/attendx/app) is loaded in a same-origin
  // iframe INSIDE this already-existing slide-up panel instead of a
  // top-level navigation - demo-engine.js/apBridgeService.js are completely
  // unchanged (a direct link/bookmark to /api/attendx/app still works
  // exactly as before, full page and all, as a safety-net fallback path
  // below).
  //
  // LOGIN -> HOME VISUAL CONTINUITY (2026-12, direct instruction - the
  // Owner's own precise timeline, built from this app's OWN existing login
  // (#axLoginView, attendx-login.css) + Home (ess-theme.css's real `.top`
  // header gradient/colors - byte-identical to the login hero's own
  // gradient already, see ess-theme.css's own `--ax-grad`) tokens only,
  // never copied from any demo/reference file.
  //
  // ESS FIX ROUND 2 (2026-12, direct instruction, revised architecture) -
  // the ORIGINAL version of this choreography used a blank, tokens-only
  // "ghost" stand-in (#axHomeGhost/#axGhostBnav) in place of Home's real
  // content (which renders one document away, inside the iframe below - a
  // parent document cannot reach across that boundary to animate another
  // document's own DOM nodes), crossfading to the real iframe only once
  // the whole stagger finished. The Owner's own live-phone video and the
  // frame-strip PNGs it produced showed exactly what that stand-in
  // actually was: a skeleton (a blank navy box, a blank white card, a
  // placeholder bottom nav) - whatever design tokens it borrowed, it never
  // showed real content, so it never stopped being a skeleton. It has been
  // REMOVED ENTIRELY (markup and all - see attendx.html/attendx-login.css).
  // The fix instead leans on something this app ALREADY guarantees before
  // the choreography is even allowed to start (see homeAwaitingChoreography
  // below): Home's real content is fully loaded/rendered (data + DOM +
  // fonts + images) BEFORE any of this ever begins. So the parent's own
  // choreography now plays using:
  //   - the REAL #axlTitle/#axlBrand/.top/.card elements (FLIP-animated in
  //     place, never re-created, never copied) for the header/title
  //     portion, and
  //   - the REAL iframe itself (already fully ready) for the content
  //     portion - it simply fades/rises into view directly (see
  //     playForwardTransition()) - its very first visible frame is already
  //     the real, final dashboard, never a placeholder.
  const HOME_READY_TIMEOUT_MS = 8000;
  let homeFrame = null, homeReadyTimer = null;
  let ghostStaggerTimers = [];
  // ESS FIX ROUND 2 debug fix (2026-12) - the forward sequence's own
  // runSequence() (below) replaces the old chained-setTimeout stagger -
  // this holds whichever runSequence is currently in flight so
  // clearGhostTimers() can still cancel it the same way it always
  // cancelled the old setTimeout ids (a reversal mid-choreography must
  // never let a stale, superseded step - e.g. onDone - fire later).
  let activeSequenceCancel = null;
  // ESS FIX ROUND 2 (2026-12, item 2) - homeContentReadyResolve/
  // homeAwaitingChoreography let goHome() hold the ENTIRE forward
  // choreography (and the home panel's own reveal) until Home's real
  // content is actually ready, instead of the old design where the ghost
  // stand-in's own reveal started immediately and the real iframe was
  // revealed independently, whenever its own content-ready message
  // happened to arrive - which, on a normal network, was USUALLY well
  // after the ghost had already finished its own stagger-in and was just
  // sitting there fully visible and static: exactly the "skeleton/blank
  // screen for ~1.5s" the Owner reported. homeAwaitingChoreography also
  // gates the shared 'ax-home-content-ready' listener below so it never
  // flips the ghost->iframe crossfade (.ready) on its own mid-choreography
  // - only the choreography's own onDone (playForwardTransition) does that
  // now, once its ~680ms sequence has actually finished.
  let homeContentReadyResolve = null;
  let homeAwaitingChoreography = false;
  // item 3 - reverseInFlight guards against the (now much more likely,
  // since it can fire the instant the Home iframe begins navigating away -
  // see attachHomeFrameUnloadWatch()) pagehide signal and the pre-existing
  // onHomeFrameLoad path-check both trying to start playReverseTransition()
  // for the same logout.
  let reverseInFlight = false;
  const $top = () => $('axlTop');
  const $title = () => $('axlTitle');
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clearGhostTimers() {
    ghostStaggerTimers.forEach((t) => clearTimeout(t));
    ghostStaggerTimers = [];
    if (activeSequenceCancel) { activeSequenceCancel(); activeSequenceCancel = null; }
  }
  function markHomeReady() {
    const home = $('axlHome');
    if (!home || home.classList.contains('ready')) return;
    clearTimeout(homeReadyTimer);
    clearGhostTimers();
    // ESS FIX ROUND 2 (2026-12) - clear any lingering inline override/
    // animation on the iframe and meta before adding `.ready` (same
    // "inline style/WAAPI fill:forwards outranks a CSS class rule" bug
    // class this file has already hit more than once - see git history -
    // guarded against here too) so `.ready`'s own CSS rule
    // (`.home.ready iframe{opacity:1}`) always governs cleanly going
    // forward, across logout/re-login cycles. The old "ghost" stand-in
    // this used to also clear (axHomeGhost/axGhostBnav) is gone entirely -
    // see attendx.html/attendx-login.css's own comments.
    [$('axHdrMeta'), home.querySelector('iframe')].forEach((el) => {
      if (!el) return;
      el.style.opacity = ''; el.style.transform = ''; el.style.transition = '';
      el.getAnimations().forEach((a) => a.cancel());
    });
    revealHomeIfHidden();
    home.classList.add('ready');
    updateOfflineBanner();
    broadcastInstallAvailability(); // tell the freshly-ready iframe the current install-prompt state right away (item 6)
  }
  // ESS FIX ROUND 3 (2026-12, item 1) - the instant-reopen path (a session
  // already exists) never shows Home until Home's real content is ready: the
  // OS system splash (flat #06294A) -> this page's own flat #06294A first
  // paint -> Home fades in from that same navy. No app-drawn splash in
  // between (that was the "two AX crossfading" double splash). The fresh
  // OTP-verify path has already shown the panel itself, so this is a no-op
  // there.
  let homeRevealed = false;
  function revealHomeIfHidden() {
    const home = $('axlHome');
    if (!home || homeRevealed || home.classList.contains('show')) { homeRevealed = true; return; }
    homeRevealed = true;
    const top = $top(); if (top) top.classList.add('toHome');
    const meta = $('axHdrMeta'); if (meta) { meta.style.opacity = '1'; meta.style.transform = 'none'; }
    // ESS FIX ROUND 5b - the iframe is made opaque IN THE SAME TICK as the panel, so Home arrives as ONE
    // fade. Before, the panel faded in first with the iframe still at opacity 0 (its own .25s transition
    // started only on .ready): ~10 frames of navy header + EMPTY grey body, then the content.
    const homeFr = home.querySelector('iframe');
    if (homeFr) { homeFr.style.transition = 'none'; homeFr.style.opacity = '1'; }
    home.style.transition = 'none';
    home.classList.add('show');
    // ESS FIX ROUND 5 (item 4) - ROOT CAUSE of the sign-in flash on reopen with
    // a session: axl-pending was removed HERE while html.axl-hint was still set,
    // so the CSS rule that holds .phone hidden (needs BOTH) switched off and
    // the sign-in card showed THROUGH Home's own 320ms fade-in (measured: 15
    // frames). It is released only once Home is fully opaque (or at once when
    // there is no fade).
    root.classList.add('axl-home-up'); // Home (+ its header) become visible, the sign-in CARD stays hidden (see the CSS rule)
    const releaseSignIn = () => { root.classList.remove('axl-pending'); root.classList.remove('axl-home-up'); };
    if (reduceMotion()) releaseSignIn();
    void home.offsetWidth;
    home.style.transition = '';
    if (!reduceMotion()) {
      // ESS FIX ROUND 5d: the panel stays flat NAVY (see the CSS) and only Home's own CONTENT (the iframe) fades in over it - fading the whole light panel over the navy page gave navy -> pale/white -> navy.
      const an = (homeFr || home).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      an.onfinish = () => { releaseSignIn(); try { an.cancel(); } catch (err) { /* ignore */ } };
      an.oncancel = releaseSignIn;
    } else { releaseSignIn(); }
  }
  // AttendX Web Push PWA (2026-12, feature/push-notifications) - a tapped
  // notification's own target screen, relayed into Home's iframe once it
  // is actually ready (never before - posting into a not-yet-loaded
  // iframe's contentWindow is silently dropped). Two sources, same
  // target shape ({screen, meta}):
  //   1. The app was ALREADY open - sw.js's own notificationclick handler
  //      found this exact top-level tab and called client.postMessage(),
  //      delivered here via navigator.serviceWorker's own 'message' event
  //      (NOT window.addEventListener('message') - a page receives a SW's
  //      client.postMessage() through navigator.serviceWorker itself).
  //   2. The app was closed - sw.js called clients.openWindow() on a URL
  //      carrying ?pushScreen=&pushMeta= (see pushService.buildPayload) -
  //      read off location.search once, below, at page load.
  let pendingPushNavigate = null;
  try {
    const params = new URLSearchParams(location.search);
    const screen = params.get('pushScreen');
    if (screen) {
      let meta = {};
      try { meta = JSON.parse(params.get('pushMeta') || '{}'); } catch (err) { meta = {}; }
      pendingPushNavigate = { screen, meta };
    }
  } catch (err) { /* no URLSearchParams support - push deep-link silently skipped, app still opens normally */ }
  function flushPendingPushNavigate() {
    if (!pendingPushNavigate || !homeFrame) return;
    try { homeFrame.contentWindow.postMessage({ type: 'ap-push-navigate', screen: pendingPushNavigate.screen, meta: pendingPushNavigate.meta }, location.origin); } catch (err) { /* ignore */ }
    pendingPushNavigate = null;
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (!event.data || event.data.type !== 'ap-push-navigate') return;
      pendingPushNavigate = { screen: event.data.screen, meta: event.data.meta || {} };
      flushPendingPushNavigate();
    });
  }
  // Home's own iframe navigating itself BACK to the sign-in route (its
  // existing essLogout()/401-device-reset handlers already do a plain
  // `location.href='/attendx...'` from inside that iframe, completely
  // unchanged) - caught here from the parent so the return trip gets the
  // SAME smooth transition too, never a parent-level reload. Every other
  // `load` event (the initial real Home load) is a no-op here - its own
  // path never ends in "/attendx".
  // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2, items 3+5) - ROOT
  // CAUSE FOUND + FIXED: this handler used to call markHomeReady() itself,
  // straight off the iframe's own `load` event. `load` only means the
  // iframe's DOCUMENT finished parsing - it does NOT mean demo-engine.js's
  // own render() has actually run yet, since the bootstrap in
  // src/views/attendx-demo.html reads its IndexedDB cache ASYNCHRONOUSLY
  // first (see that file's own header comment). On a fast device/warm
  // cache this is a real, reproducible race: `load` fires, this reveals
  // Home (fading the parent's own grey-square #axHomeGhost/#axGhostBnav
  // ghost out), and the real iframe content is STILL its static, empty
  // shell for a few more ms - exactly the "grey nav box" flash reported.
  // Fix: Home's own document now tells us explicitly once it has actually
  // painted real content (see that file's notifyParentContentReady()) via
  // postMessage - THAT message, not `load`, is what calls markHomeReady()
  // now (see the 'message' listener registered right below this function).
  // `load` itself is kept only for what it's actually reliable for: the
  // logout/device-reset navigation-away detection and flushing a pending
  // push deep-link once the frame is at least parseable.
  function onHomeFrameLoad() {
    if (!homeFrame) return;
    flushPendingPushNavigate();
    let path = null;
    try { path = homeFrame.contentWindow.location.pathname; } catch (err) { return; }
    if (path && path.endsWith('/attendx')) returnToSignIn(); // fallback path - attachHomeFrameUnloadWatch()'s pagehide listener normally already caught this earlier, before the new document even started loading
  }
  // ESS FIX ROUND 2 (2026-12, item 3) - logout used to only be detected
  // once the iframe's own navigation-away (essLogout() -> location.href to
  // the sign-in route) had fully finished loading a brand-new document
  // (onHomeFrameLoad's path check above) - a real, visible gap (fetch the
  // logout endpoint, then a full nested page load) during which the Home
  // panel just sat there showing whatever the mid-navigation iframe
  // happened to render - exactly the Owner's "sheet close -> blank/
  // skeleton screen" report. Two layers now catch this, earliest first:
  //   1. 'ax-logout-started' (below) - a tiny, additive postMessage()
  //      demo-engine.js's essLogout() now sends BEFORE even its own fetch
  //      begins (see that file's own comment + the matching approved
  //      patch in check-attendance-payroll-demo-sync.js) - the earliest
  //      possible signal, letting the reverse transition start before the
  //      iframe has even begun navigating.
  //   2. A same-origin iframe's own 'pagehide', which fires the INSTANT it
  //      starts unloading (well before the new document's network fetch
  //      even begins) - kept as a redundant safety net in case message #1
  //      is ever missed for any reason, requiring zero demo-engine.js
  //      awareness on its own.
  // onHomeFrameLoad's own path check above is a THIRD, even-later fallback
  // for the rare case neither of the above fires.
  function hideHomeFrameAndReverse() {
    // LIVE BUG FOUND BY THE REAL production-like frame-strip test (real
    // demo-engine.js, real nested navigation - the mocked UI test never
    // exercised this, since its fake stand-in's own nested page loaded too
    // fast to ever be caught by a 50ms-interval screenshot): essLogout()
    // navigates THIS SAME iframe to a full nested copy of the sign-in page
    // (its own splash included). playReverseTransition()'s own
    // choreography only actually hides `.home` ~180ms after this runs (the
    // meta fade + a short settle delay) - during that real window, the new
    // nested document can start painting (its own splash, pending state)
    // and visibly bleed through the still-showing `.home` panel. The
    // iframe HOST element is hidden HARD and instantly here (visibility,
    // not opacity - so it is never re-exposed by playReverseTransition's
    // own unrelated opacity fade on this same element) - the reverse
    // choreography's other elements (meta/ghost/title/hero) are completely
    // unaffected and still play exactly as designed. With signal #1 above
    // now firing BEFORE the iframe even starts navigating, the reverse
    // transition typically has real time to finish well before this would
    // even matter - this stays as a defensive backstop either way.
    if (homeFrame) { try { homeFrame.style.visibility = 'hidden'; } catch (err) { /* ignore */ } }
    returnToSignIn(); // idempotent (reverseInFlight guard) - safe to call from more than one signal
  }
  // ESS FIX ROUND 4 (2026-12, item 2, direct instruction) - logout used to
  // HARD-CUT: the first thing that happened was hideHomeFrameAndReverse()
  // setting the Home iframe to visibility:hidden, so Home + the open profile
  // sheet vanished in ONE frame while a mini header appeared. Now the exit is
  // part of the same continuous sequence as the header growth:
  //   - the open profile sheet slides DOWN and its backdrop fades (180ms),
  //   - the whole Home panel fades out (190ms) - Home's content included -
  //   - and in the SAME tick the sign-in header starts growing underneath,
  // so there is never a frame where Home is simply gone. This runs BEFORE
  // Home's own essLogout() proceeds (see patchHomeLogout()): the logout
  // request/navigation starts only after the exit animation, so the iframe
  // is already invisible by the time it navigates away.
  const HOME_EXIT_MS = 190;
  let homeExitAnim = null;
  let homeExitAt = 0;
  function beginHomeExit() {
    const home = $('axlHome');
    const iframeEl = home ? home.querySelector('iframe') : null;
    if (!home || !iframeEl || reduceMotion() || reverseInFlight || homeExitAnim) return false;
    homeExitAt = performance.now();
    try {
      const idoc = iframeEl.contentDocument;
      const modal = idoc && idoc.querySelector('#modal:not(.hidden)');
      if (modal) {
        const mc = modal.querySelector('#mc');
        if (mc) mc.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }], { duration: 180, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
        modal.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'linear', fill: 'forwards' });
      }
    } catch (err) { /* cross-origin / gone - the panel fade below is a complete exit on its own */ }
    homeExitAnim = home.animate([{ opacity: 1 }, { opacity: 0 }], { duration: HOME_EXIT_MS, easing: 'linear', fill: 'forwards' });
    returnToSignIn(); // header growth starts in THIS tick, under the fading Home
    return true;
  }
  function finishHomeExit() {
    const home = $('axlHome');
    if (home) {
      home.style.transition = 'none';
      home.classList.remove('show', 'ready');
      void home.offsetWidth;
      home.style.transition = '';
    }
    if (homeExitAnim) { try { homeExitAnim.cancel(); } catch (err) { /* ignore */ } homeExitAnim = null; }
  }
  // Wraps the real Home document's own essLogout() (same-origin): the exit
  // animation plays first, then the ORIGINAL function runs unchanged after
  // HOME_EXIT_MS (it posts 'ax-logout-started', calls the logout endpoint and
  // navigates, exactly as before). If the exit cannot be played (reduced
  // motion, already reversing) the original runs at once.
  function patchHomeLogout() {
    try {
      const w = homeFrame && homeFrame.contentWindow;
      if (!w || typeof w.essLogout !== 'function' || w.__axLogoutPatched) return;
      const orig = w.essLogout;
      w.__axLogoutPatched = true;
      let busy = false;
      w.essLogout = function () {
        if (busy) return;
        busy = true;
        const args = arguments;
        if (!beginHomeExit()) { busy = false; return orig.apply(w, args); }
        setTimeout(() => orig.apply(w, args), HOME_EXIT_MS);
      };
    } catch (err) { /* ignore - the pagehide / ax-logout-started paths still reverse correctly (with the old instant hide) */ }
  }
  function attachHomeFrameUnloadWatch() {
    if (!homeFrame) return;
    try {
      const watched = homeFrame;
      homeFrame.contentWindow.addEventListener('pagehide', () => { if (watched === homeFrame) hideHomeFrameAndReverse(); }, { once: true }); // a frame that is no longer THE home frame (already reversed / replaced) is ignored
    } catch (err) { /* cross-origin or already gone - onHomeFrameLoad's fallback above still covers it */ }
  }
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    if (!event.data) return;
    if (event.data.type === 'ax-logout-started') {
      if (!homeFrame || event.source !== homeFrame.contentWindow) return; // ignore a stale/removed frame's late message
      hideHomeFrameAndReverse();
      return;
    }
    if (event.data.type !== 'ax-home-content-ready') return;
    if (!homeFrame || event.source !== homeFrame.contentWindow) return; // ignore a stale/removed frame's late message
    if (homeContentReadyResolve) { const r = homeContentReadyResolve; homeContentReadyResolve = null; r(); }
    if (!homeAwaitingChoreography) markHomeReady(); // instant-reopen path (or any other caller not driving its own timed reveal) - unchanged behaviour
    attachHomeFrameUnloadWatch(); // real Home content is up - watch THIS document for logout/device-reset navigating away
    patchHomeLogout();
    flushPendingPushNavigate();
  });

  // ---------------- Install prompt (2026-12, feature/ess-pwa-polish-2,
  // item 6) ----------------
  // `beforeinstallprompt` only ever fires on this TOP-LEVEL document (this
  // page, /attendx) - never inside Home's own iframe, even though the
  // soft-prompt CARD itself lives in Home's dashboard view (see
  // public/attendx-demo/install-prompt-client.js, loaded inside that
  // iframe the same way push-client.js already is). This file is the one
  // place that can actually capture the real event and later call its own
  // .prompt() - the iframe relays a tap back up here via postMessage
  // (ax-install-trigger) and is told the current availability/installed
  // state the same way (ax-install-available), same pattern as every
  // other parent<->iframe message already in this file.
  let deferredInstallPrompt = null;
  function isStandaloneDisplay() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function broadcastInstallAvailability() {
    if (!homeFrame || !homeFrame.contentWindow) return;
    try {
      homeFrame.contentWindow.postMessage({ type: 'ax-install-available', available: !!deferredInstallPrompt, installed: isStandaloneDisplay() }, location.origin);
    } catch (err) { /* ignore - frame not ready yet, it will ask again once loaded */ }
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // suppress Chrome's own mini-infobar - this app shows its own card/More-sheet entry instead
    deferredInstallPrompt = e;
    broadcastInstallAvailability();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    broadcastInstallAvailability();
  });
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    if (!event.data) return;
    if (event.data.type === 'ax-install-ask-state') { broadcastInstallAvailability(); return; }
    if (event.data.type !== 'ax-install-trigger') return;
    if (!homeFrame || event.source !== homeFrame.contentWindow || !deferredInstallPrompt) return;
    const dp = deferredInstallPrompt;
    deferredInstallPrompt = null; // a captured prompt can only ever be used once
    dp.prompt();
    dp.userChoice.catch(() => {}).then(() => broadcastInstallAvailability());
  });

  // ---------------- Offline banner (direct instruction - "shell khulbe,
  // cached data dekhabe... 'Offline — showing last update h:mm' chhoto
  // banner; check-in/apply offline e hobe na") - parent-level, so it shows
  // even if the iframe itself can never reach the network at all. The
  // iframe's own body gets a matching `ax-offline` class + banner too (see
  // src/views/attendx-demo.html's own bootstrap) which disables the
  // network-only actions (punch/leave/WFH/outdoor) - this parent banner is
  // purely the "last known good" indicator, shown above the whole app. ----
  function fmtTime(ts) {
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (err) { return ''; }
  }
  function updateOfflineBanner() {
    const banner = $('axOfflineBanner');
    if (!banner) return;
    if (navigator.onLine) { banner.hidden = true; return; }
    if (window.AXDataCache) {
      window.AXDataCache.getLastUpdate('_device').then((ts) => {
        $('axOfflineTime').textContent = ts ? fmtTime(ts) : '—';
        banner.hidden = false;
      });
    } else {
      banner.hidden = false;
    }
  }
  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);

  // ---------------- FLIP helper (transform-only, no layout thrash) ----------------
  // Measures `el` before `applyLayoutChange()` runs, lets the layout change
  // happen (CSS classes only - a real, synchronous reflow), measures again,
  // then plays the visual difference back as a single transform animation -
  // the browser never sees anything BUT the final, correct layout; the
  // "old position" is purely a starting transform, never a real style.
  // ESS round 6 (A3, 2026-12, direct instruction: "kono frame e title kata na") -
  // ROOT CAUSE of the live "ove AttendX" frame, present on EVERY verify, not only
  // with the keyboard: flip() above inverts the element's BOX (the h1 is a
  // full-width block) with a NON-uniform scale, but the visible thing is the
  // TEXT inside it. Box 412px wide -> text 130px wide in the header gives
  // sx ~ 1.9 applied to a text that was already 214px wide: the first animated
  // frame showed the title ~2x too big and shifted left (text from x=-141), i.e.
  // "ove AttendX" cut at the screen edge, before gliding to the header. This
  // variant measures the TEXT's own bounds before/after the layout change and
  // uses ONE uniform scale about the box centre, so frame 0 looks exactly like
  // the pre-morph title. Used for the forward title move only; the reverse
  // (logout) morph the Owner approved stays on flip().
  function flipText(el, applyLayoutChange, duration, easing) {
    const textRect = () => { const g = document.createRange(); g.selectNodeContents(el); return g.getBoundingClientRect(); };
    const tb = textRect();
    applyLayoutChange();
    const ta = textRect(), ba = el.getBoundingClientRect();
    const s = tb.width / Math.max(1, ta.width);
    const bcx = ba.left + ba.width / 2, bcy = ba.top + ba.height / 2;
    const dx = (tb.left + tb.width / 2) - bcx - ((ta.left + ta.width / 2) - bcx) * s;
    const dy = (tb.top + tb.height / 2) - bcy - ((ta.top + ta.height / 2) - bcy) * s;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.001) return null;
    return el.animate(
      [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + s + ')' }, { transform: 'translate(0,0) scale(1)' }],
      { duration, easing: easing || 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }
    );
  }
  function flip(el, applyLayoutChange, duration, easing) {
    const before = el.getBoundingClientRect();
    applyLayoutChange();
    const after = el.getBoundingClientRect();
    const dx = before.left - after.left, dy = before.top - after.top;
    const sx = before.width / Math.max(1, after.width), sy = before.height / Math.max(1, after.height);
    if (dx === 0 && dy === 0 && sx === 1 && sy === 1) return null;
    return el.animate(
      [{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')' }, { transform: 'translate(0,0) scale(1,1)' }],
      { duration, easing: easing || 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }
    );
  }

  // ESS FIX ROUND 2 debug fix (2026-12, direct instruction) - LIVE ISSUE
  // FOUND BY THE no-capture diagnostic's own 10-run measurements: the OTP-
  // >Home sequence used to be driven by CHAINED setTimeout calls, each one
  // started from INSIDE the previous one's own (already slightly late)
  // callback - a setTimeout is only ever a MINIMUM delay, never exact, so
  // each link's own few-ms scheduling slop compounded onto every link
  // after it, consistently landing the whole sequence ~25-35ms past its
  // own theoretical total. Root-cause fix (not a shortened duration, not a
  // raised bound - the Owner's own explicit instruction): the entire
  // sequence now runs off ONE single requestAnimationFrame-polling loop,
  // every step's fire time computed as an ABSOLUTE offset from the SAME
  // one shared start timestamp (performance.now() the instant the
  // checkmark is shown) - never relative to a previous (already-drifted)
  // step. rAF itself is driven by the compositor's own real-time clock
  // (performance.now()), immune to the JS macrotask-queue contention that
  // makes chained setTimeout slip - and because every step's target is
  // computed from the ONE shared origin, even a dropped/late frame can
  // never compound: the next tick simply fires every step that has
  // already become due, still measured against the true elapsed time, so
  // nothing silently drifts later and later.
  function runSequence(seqStart, steps) {
    // steps: [{at: <absolute ms from seqStart>, fn}], ascending order.
    // Registers itself as the cancellable "active sequence" (see
    // clearGhostTimers()) - a later call here simply supersedes whatever
    // was registered before (the only real case in practice: goHome()'s
    // own single-step pre-wait sequence has already finished, by
    // construction, by the time playForwardTransition() registers its own).
    let idx = 0;
    let cancelled = false;
    let rafId = null;
    function tick() {
      if (cancelled) return;
      const elapsed = performance.now() - seqStart;
      while (idx < steps.length && elapsed >= steps[idx].at) { steps[idx].fn(); idx++; }
      if (idx < steps.length) rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    activeSequenceCancel = function () {
      cancelled = true;
      if (rafId != null) cancelAnimationFrame(rafId);
    };
  }

  // ---------------- Forward timeline: Sign-in success -> Home ----------------
  // Exact timings per direct instruction: 0-200ms card exit, 200-680ms hero
  // -> header collapse + title FLIP, ~560ms "Logged in as <Employee>" +
  // avatar fade-in, ~380ms onward hero-card/quick-actions/cycle-summary
  // stagger (80ms gap) + bottom nav slide-up. ~450ms total headline
  // duration (the hero/title phase is the long pole); every step is
  // transform/opacity only. seqStart (opts.seqStart) is the ONE shared
  // timestamp the whole OTP->Home sequence is scheduled from (see
  // runSequence() above and goHome()'s own call site) - every absolute
  // offset below (200/400/680/760/880) is unchanged from the original
  // design, only HOW each step is triggered changed.
  function playForwardTransition(empName, opts) {
    const onDone = (opts && opts.onDone) || function () {};
    const seqStart = (opts && opts.seqStart) || performance.now();
    const top = $top(), title = $title(), card = document.querySelector('#axLoginView .card');
    const subtitle = $('axlSubtitle'), logo = document.querySelector('#axLoginView .logo');
    const meta = $('axHdrMeta'), av = $('axHdrAv'), nameEl = $('axHdrName');
    const home = $('axlHome');
    const iframeEl = home ? home.querySelector('iframe') : null;
    const initials = String(empName || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
    if (av) av.textContent = initials;
    if (nameEl) nameEl.textContent = 'Logged in as ' + (empName ? String(empName).split(/\s+/)[0] : 'Employee');

    if (reduceMotion()) {
      if (card) { card.style.transition = 'opacity .25s linear'; card.style.opacity = '0'; }
      if (subtitle) subtitle.style.opacity = '0';
      if (logo) logo.style.opacity = '0';
      if (top) top.classList.add('toHome');
      if (meta) { meta.style.transition = 'opacity .25s linear'; meta.style.opacity = '1'; meta.style.transform = 'none'; }
      if (home) home.classList.add('show');
      // ESS FIX ROUND 2 (2026-12) - no more ghost stand-in; the real
      // iframe (already fully ready - see goHome()) is simply shown
      // directly, instantly, matching the rest of this reduced-motion
      // fallback (never a placeholder, reduced motion or not).
      if (iframeEl) { iframeEl.style.transition = 'opacity .25s linear'; iframeEl.style.opacity = '1'; iframeEl.style.transform = 'none'; }
      setTimeout(onDone, 0);
      return;
    }

    // Phase 1 (absolute t=200, i.e. "now" - playForwardTransition() is
    // itself only ever invoked by goHome()'s own runSequence step already
    // scheduled at 200ms from seqStart): login card slides down ~28px +
    // fades; logo scales down + fades; subtitle fades.
    if (card) card.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(28px)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    if (subtitle) subtitle.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'linear', fill: 'forwards' });
    if (logo) logo.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.6)', opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
    if (card) card.classList.add('axl-exit');

    // Every remaining step is scheduled as an ABSOLUTE offset from the
    // SAME seqStart runSequence() uses above - never relative to one
    // another, so none of them can ever compound drift onto the next.
    // ESS FIX ROUND 2b (2026-12, direct instruction after the Owner's own
    // frame-strip review - one frame showed the big navy hero + an EMPTY
    // grey body, the next frame Home suddenly cut in): the header morph
    // AND Home's own rise used to start at t=400, only AFTER the 200ms
    // card exit (t=200-400) had fully finished - so for that gap nothing
    // was on screen but the hero and bare background. They now start at
    // t=200, the SAME instant the card begins fading out, so the card's
    // fade-out, the hero->header shrink, the title FLIP and Home's real
    // content rising in are ONE overlapping, continuous sequence - there
    // is never a "card gone, Home not yet there" frame. Every other
    // offset below moved by the same -200ms (meta 760->560, onDone
    // 880->680) so the relative choreography inside phase 2 is unchanged.
    runSequence(seqStart, [
      {
        at: 200, fn: () => {
          // Phase 2 (200-680ms, 480ms span): hero -> header height collapse
          // (the existing .top min-height transition, now driven at .48s via
          // the .toHome class) + the title's own FLIP move into the header.
          if (title && top) flipText(title, () => top.classList.add('toHome'), 480);
          else if (top) top.classList.add('toHome');
          // ESS FIX ROUND 2 (2026-12, direct instruction - the Owner's own
          // live-phone video + frame-strip PNGs showed this exact window
          // as a skeleton: a blank navy box, a blank white card, a
          // placeholder bottom nav) - the "ghost" stand-in that used to
          // stagger-fade in HERE, a parent-side placeholder for Home's
          // real content, is gone entirely: it never showed real content,
          // so however it was styled, it was a skeleton. Home's own real
          // iframe is ALREADY fully loaded/rendered (data + DOM + fonts +
          // images decoded) well before this whole sequence was ever
          // allowed to start at all (see goHome()'s own
          // Promise.all([namePromise, contentReadyPromise]) gate) - it is
          // what rises/fades into view here instead, over the SAME 480ms
          // span the header FLIP uses, so the very first visible frame of
          // this reveal is already the real, final dashboard - never an
          // in-between placeholder layout.
          // ESS FIX ROUND 2b polish (2026-12, direct instruction) - the whole
          // iframe used to rise 20px, so Home's OWN header (inside the
          // iframe) rose from below while the shell header was already
          // morphing into place above it: two headers for a moment. The
          // iframe element now only FADES in (no translate, so its header
          // sits exactly where the shell header is going to be), and only
          // Home's real CONTENT (#view + the bottom nav) rises, animated
          // directly inside the same-origin iframe document. Best-effort:
          // if the inner document is unreachable, the fade alone is still a
          // complete, correct reveal.
          if (iframeEl) {
            iframeEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
            try {
              const idoc = iframeEl.contentDocument;
              const rising = idoc ? Array.prototype.slice.call(idoc.querySelectorAll('#view, .bnav')) : [];
              rising.forEach((el) => {
                const an = el.animate([{ transform: 'translateY(20px)' }, { transform: 'translateY(0)' }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
                an.onfinish = () => { try { an.cancel(); } catch (err) { /* ignore */ } }; // base style is already the end state
              });
            } catch (err) { /* cross-origin / gone - fade alone is fine */ }
          }
        }
      },
      {
        // t=760 absolute (360ms into phase 2) - meta fades in only once
        // the title has essentially settled (480ms FLIP, so this starts
        // comfortably after the move is mostly done).
        at: 560, fn: () => {
          if (meta) meta.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
        }
      },
      {
        // t=880 absolute (200+480, the title FLIP's own span) - the long
        // pole of the whole sequence. onDone (goHome()'s own
        // markHomeReady() call, which just adds `.ready` for bookkeeping -
        // the real content has already been visibly rising in since t=400)
        // fires once the header/title has genuinely finished settling,
        // never mid-FLIP.
        at: 680, fn: onDone
      }
    ]);
  }

  // ---------------- Reverse timeline: sign-out -> Home -> login ----------------
  // Exact reverse of the forward timeline per direct instruction: Home
  // content fades/sinks, nav slides down, header grows back into the full
  // hero, the title flies back to its login position, then the logo +
  // sign-in card return - landing on Step 1 (phone entry), never flashing
  // the OTP step.
  function resetStepsInstantly() {
    const steps = [$('axlS1'), $('axlS2'), $('axlS3')].filter(Boolean);
    steps.forEach((el) => { el.style.transition = 'none'; });
    slide('axlS2', 'axlS1');
    slide('axlS3', 'axlS1');
    void document.body.offsetWidth; // flush so the hidden state is committed WITHOUT a transition
    steps.forEach((el) => { el.style.transition = ''; });
  }
  function playReverseTransition() {
    const top = $top(), title = $title(), card = document.querySelector('#axLoginView .card');
    const subtitle = $('axlSubtitle'), logo = document.querySelector('#axLoginView .logo');
    const meta = $('axHdrMeta');
    const home = $('axlHome'), iframeEl = home ? home.querySelector('iframe') : null;
    clearGhostTimers();

    // Reset to Step 1 NOW, while everything is still hidden behind the
    // still-visible Home panel - so when the card fades back in at the end
    // it is always the phone-entry step, never a stale OTP step flash.
    // ESS FIX ROUND 2b (2026-12, direct instruction - the frame strip
    // showed the OLD "Verify OTP" text + 6 OTP boxes + button ghosting
    // underneath the freshly-appearing sign-in card): the original premise
    // of this comment ("while everything is still hidden behind the
    // still-visible Home panel") no longer holds - Home is hidden at once
    // now - so the .step opacity/transform transitions (.35s/.45s) let the
    // outgoing OTP step visibly fade out UNDER the new card. The reset is
    // therefore applied with transitions disabled: the non-active steps
    // are fully hidden on the very first frame, never animated away.
    resetStepsInstantly();
    clearInterval(timer);
    // ESS FIX ROUND 5: the OTP step's compact header (.small) must not survive
    // the logout - the sign-in page always comes back as the FULL hero (360px),
    // with the card at its one fixed position. Done while .toHome still wins the
    // layout (invisible), and the card's margin transition is held off so it
    // can never glide mid-morph.
    if (top) top.classList.remove('small');
    if (card) { card.style.transition = 'none'; void card.offsetWidth; }

    if (reduceMotion()) {
      if (home) home.classList.remove('show', 'ready');
      if (top) top.classList.remove('toHome');
      if (meta) meta.style.opacity = '0';
      if (card) { card.style.opacity = ''; card.style.transition = ''; }
      if (subtitle) subtitle.style.opacity = '';
      if (logo) logo.style.opacity = '';
      finishReturnToSignIn();
      return;
    }

    // ESS FIX ROUND 3 (2026-12, item 4, direct instruction) - the EXACT
    // reverse of the OTP->Home morph, as ONE continuous timeline (T ms), every
    // piece started on the same tick and driven by the same easing:
    //   - the header GROWS from its Home size to the full hero (an explicit
    //     height animation - NOT the old min-height CSS transition: removing
    //     .toHome re-lays the brand out at once (logo + subtitle + 64px
    //     padding), and that content alone is ~215px tall, so a min-height
    //     transition starting at 64px made the header JUMP to ~215px on the
    //     first frame and only then grow - the reported "small header + card
    //     at the top, then a sudden jump to the full layout"),
    //   - the title FLIPs from its Home-header spot to the centre of the hero,
    //   - the ALCOVE logo + "Attendance & Leave" fade in while it grows,
    //   - the sign-in card rises from below to meet the growing header
    //     (glued to its bottom edge, so it never overlaps the small header
    //     and never leaves empty space under it).
    // Home itself is hidden at once (its iframe is already navigating to the
    // nested sign-in page, see hideHomeFrameAndReverse()). Nothing is
    // measured mid-flight and no frame lays out twice: the final layout is
    // applied once, up front, and every animation only plays the difference.
    const T = 480;
    const EASE = 'cubic-bezier(.4,0,.2,1)'; // ease-in-out: no abrupt first-frame lurch (the forward morph's ease-out has a ~4x initial slope)
    const animatedEls = [logo, subtitle, card, meta].filter(Boolean);
    animatedEls.forEach((el) => el.getAnimations().forEach((an) => an.cancel()));
    if (home) {
      if (homeExitAnim) {
        // an exit animation is already fading Home out (see beginHomeExit) -
        // keep the panel up until it has finished, then tear it down
        setTimeout(finishHomeExit, Math.max(0, HOME_EXIT_MS - (performance.now() - homeExitAt)) + 10);
      } else {
        home.style.transition = 'none';
        home.classList.remove('show', 'ready');
        void home.offsetWidth;
        home.style.transition = '';
      }
    }
    if (meta) meta.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'linear', fill: 'forwards' });
    if (card) card.classList.remove('axl-exit');
    const startH = top ? top.getBoundingClientRect().height : 0;
    if (top) top.style.transition = 'none';
    if (title && top) flip(title, () => top.classList.remove('toHome'), T, EASE);
    else if (top) top.classList.remove('toHome');
    const endH = top ? top.getBoundingClientRect().height : 0; // natural hero height (layout is final now)
    let growAn = null;
    if (top && endH > startH) {
      growAn = top.animate([{ height: startH + 'px', minHeight: startH + 'px' }, { height: endH + 'px', minHeight: endH + 'px' }], { duration: T, easing: EASE });
    }
    // Brand content fades in as the header opens up (delayed so the logo does
    // not pop in while the header is still tiny and would clip it).
    if (logo) logo.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, delay: 140, easing: 'ease-out', fill: 'both' });
    if (subtitle) subtitle.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 200, easing: 'linear', fill: 'both' });
    if (card) {
      // The card is in normal flow, so it already follows the growing header
      // down. translateY starts at +60 (its -60px overlap undone: it sits
      // just below the small header, never over it) plus a 24px rise, and
      // eases to 0 on the same curve as the header height.
      card.animate([{ transform: 'translateY(' + (Math.max(0, -(parseFloat(getComputedStyle(card).marginTop) || 0)) + 24) + 'px)', opacity: 0.5 }, { transform: 'translateY(0)', opacity: 1 }], { duration: T, easing: EASE, fill: 'both' });
    }
    setTimeout(() => {
      if (top) top.style.transition = '';
      if (card) card.style.transition = '';
      animatedEls.forEach((el) => el.getAnimations().forEach((an) => { try { an.cancel(); } catch (err) { /* ignore */ } })); // end state == base style
      if (title) title.getAnimations().forEach((an) => { try { an.cancel(); } catch (err) { /* ignore */ } });
      if (meta) { meta.style.opacity = ''; meta.style.transform = ''; meta.style.transition = ''; } // back to its CSS base (hidden)
      finishReturnToSignIn();
    }, T + 40);
  }
  // ESS FIX ROUND 5 (item 3) - ROOT CAUSE of the logout restart on a real phone:
  // the reverse morph (480ms) now starts BEFORE the logout request (round 4's
  // early exit), so on a slow network it finished first, the /me check below
  // still saw a session and called goHome() (Home re-appeared), and the old
  // iframe's own late pagehide/load then started a SECOND reverse. Now: the
  // old document's logout is awaited (bounded) before /me is asked, and the old
  // iframe is removed so its late signals can never reach this page again.
  let loggingOutFrame = null;
  function waitForLogoutDone(frame) {
    return new Promise((resolve) => {
      if (!frame) { resolve(); return; }
      let done = false, timer = null;
      const finish = () => { if (done) return; done = true; clearTimeout(timer); try { frame.removeEventListener('load', onLoad); } catch (err) { /* ignore */ } resolve(); };
      const atSignIn = () => { try { const p = frame.contentWindow.location.pathname; return !!p && p.endsWith('/attendx'); } catch (err) { return true; } };
      function onLoad() { if (atSignIn()) finish(); }
      frame.addEventListener('load', onLoad);
      if (atSignIn()) { finish(); return; }
      timer = setTimeout(finish, 8000);
    });
  }
  function finishReturnToSignIn() {
    reverseInFlight = false;
    const oldFrame = loggingOutFrame; loggingOutFrame = null;
    homeFrame = null;
    if (window.AXDataCache) window.AXDataCache.clearForEmpCode('_device').catch(() => {});
    waitForLogoutDone(oldFrame).then(() => { if (oldFrame && oldFrame.parentNode) oldFrame.remove(); return fetch('/api/attendx/me', { credentials: 'same-origin' }); }).then(async (res) => {
      if (res.ok) { goHome(); return; } // the logout genuinely did not happen - show Home again
      clearSessionHint(); // really signed out - the next launch shows sign-in at once
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      if (data.message) showErr('m', data.message);
    }).catch(() => {});
  }
  function returnToSignIn() {
    const home = $('axlHome');
    if (!home || reverseInFlight) return;
    loggingOutFrame = homeFrame; // finishReturnToSignIn waits for THIS document's logout to complete before it checks /me // already reversing (pagehide + the onHomeFrameLoad fallback can both fire for the same logout) - never double-trigger
    reverseInFlight = true;
    // (the session hint is NOT cleared here: this also runs on a plain page
    // reload/navigation - the iframe's pagehide - which is not a logout. It is
    // cleared in finishReturnToSignIn() only once /me confirms no session.)
    clearTimeout(homeReadyTimer);
    playReverseTransition();
  }
  function goHome(opts) {
    const o = opts || {};
    const home = $('axlHome');
    home.classList.remove('ready');
    updateOfflineBanner();
    // A stale iframe from a prior sign-in/sign-out cycle on this SAME page
    // (never a reload) is removed first - goHome() can run more than once
    // per page lifetime (logout then sign back in), and each run always
    // gets its own fresh iframe/session.
    const staleFrame = home.querySelector('iframe');
    if (staleFrame) staleFrame.remove();
    // ESS FIX ROUND 2 (2026-12, item 2) - Home's own load starts
    // IMMEDIATELY and fully HIDDEN (the home panel itself stays off-screen,
    // translateY(100%), until the code below is actually ready to reveal
    // it) - never delayed, so it has the maximum possible head start while
    // the verify button is still spinning.
    homeContentReadyResolve = null;
    const contentReadyPromise = new Promise((resolve) => { homeContentReadyResolve = resolve; });
    homeFrame = document.createElement('iframe');
    homeFrame.title = 'AttendX';
    homeFrame.setAttribute('allow', 'camera; geolocation');
    homeFrame.addEventListener('load', onHomeFrameLoad);
    home.appendChild(homeFrame);
    clearTimeout(homeReadyTimer);
    homeReadyTimer = setTimeout(() => location.replace(HOME_URL), HOME_READY_TIMEOUT_MS);
    homeFrame.src = HOME_URL;

    if (!o.instant) {
      // A fresh OTP verify (or HR one-time-code) success. ESS FIX ROUND 2
      // (2026-12, item 2) - ROOT CAUSE of the "~1.5s dim grey skeleton"
      // complaint: the home panel used to be revealed (home.classList.add
      // ('show')) and the ghost stand-in's own stagger-in choreography
      // used to START the instant verify-otp succeeded, racing a SEPARATE,
      // independently-timed '/api/attendx/me' fetch and Home's own
      // content-ready signal - on a normal network, the ghost routinely
      // finished its own stagger (fully visible, static) well BEFORE either
      // of those arrived, so the user stared at a fully-revealed-but-still-
      // fake "skeleton" panel for however much longer the real wait took.
      // Fixed: nothing is revealed and no choreography starts until BOTH
      // the employee's name (for "Logged in as ...") and Home's own real
      // content (data+DOM+fonts+images - see attendx-demo.html's
      // notifyParentContentReady) are ALREADY ready - the verify button
      // keeps spinning the whole time. Once both are ready: a short
      // checkmark (~200ms), THEN home.classList.add('show') and the
      // choreography begin TOGETHER - so by the time the ghost's own
      // stagger-in finishes (~680ms later), the real iframe underneath has
      // already been ready the whole time, and markHomeReady() (fired by
      // the choreography's own onDone, not the moment-it-arrives content-
      // ready message - see homeAwaitingChoreography above) crossfades
      // straight into it with no further wait, ever.
      homeAwaitingChoreography = true;
      homeRevealed = true; // this path shows the panel itself (playForwardTransition)
      setSessionHint();
      const namePromise = fetch('/api/attendx/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      Promise.all([namePromise, contentReadyPromise]).then(([me]) => {
        showVerifyTick(o.tickTarget);
        // ESS FIX ROUND 2 debug fix (2026-12, direct instruction) - the
        // checkmark's own ~200ms pause is now scheduled via the SAME
        // runSequence() single-timeline mechanism as the rest of the
        // choreography (seqStart captured right here, the instant the
        // checkmark is shown) rather than its own separate setTimeout -
        // the whole OTP->Home sequence, pause included, now has exactly
        // ONE shared time origin, never a chain of timers each measured
        // from the previous one's own (already slightly late) fire time.
        const seqStart = performance.now();
        runSequence(seqStart, [{
          at: 200, fn: () => {
            home.classList.add('show');
            playForwardTransition(me && me.name, {
              seqStart,
              onDone: () => { homeAwaitingChoreography = false; markHomeReady(); }
            });
          }
        }]);
      });
    } else {
      // Re-opening with an existing session (direct instruction - "Session
      // thakle /attendx khullei sorasori Home (login flash na)") - there is
      // no login screen visible to transition FROM at all, so this jumps
      // straight to Home's own final state, no animation, no login flash.
      homeAwaitingChoreography = false;
      homeRevealed = false;
      // ESS FIX ROUND 3 - Home stays hidden (flat navy page) until its real
      // content is ready, then fades in (revealHomeIfHidden). If that takes
      // unusually long, the panel is shown anyway after this ceiling so the
      // screen is never a bare navy page indefinitely.
      setTimeout(() => { if (!homeRevealed) revealHomeIfHidden(); }, 2500);
      // ESS FIX ROUND 2 (2026-12) - no more ghost stand-in to pre-set here;
      // the iframe stays at its own base opacity:0 (still hidden behind
      // the still-up splash) until markHomeReady() adds `.ready` once
      // content is actually confirmed ready.
      fetch('/api/attendx/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((me) => {
        if (!me || !me.name) return;
        const av = $('axHdrAv'); if (av) av.textContent = String(me.name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
        const nameEl = $('axHdrName'); if (nameEl) nameEl.textContent = 'Logged in as ' + String(me.name).split(/\s+/)[0];
      }).catch(() => {});
    }
  }

  // ---------------- HR one-time code (existing fallback) ----------------
  const codeInput = $('axlCode'), codeBtn = $('axlCodeBtn');
  $('axlOneTimeLink').addEventListener('click', () => {
    slide('axlS1', 'axlS3');
    hideErr('c');
    setTimeout(() => codeInput.focus(), 300);
  });
  $('axlCodeBackBtn').addEventListener('click', () => {
    slide('axlS3', 'axlS1');
    setTimeout(() => mob.focus(), 300);
  });
  codeInput.addEventListener('input', () => { codeBtn.classList.toggle('dim', !codeInput.value.trim()); hideErr('c'); });
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCode(); });
  codeBtn.addEventListener('click', submitCode);
  async function submitCode() {
    if (codeBtn.disabled || !codeInput.value.trim()) return;
    busy(codeBtn, 'axlCodeLbl', true, 'Signing in');
    const { status, data } = await postJson('/api/attendx/auth/verify-one-time-code', { code: codeInput.value.trim(), deviceId });
    if (status === 200 && data.ok) { goHome({ tickTarget: { btn: codeBtn, lbl: 'axlCodeLbl' } }); return; }
    busy(codeBtn, 'axlCodeLbl', false);
    showErr('c', data.error || MSG.codeFailed);
    shake($('axlCf'));
  }

  // ---------------- Session check on open ----------------
  // Signed in -> straight to Home, the sign-in screen never shows.
  // Signed out by a rule (mobile changed / HR reset this device / access
  // ended) -> the sign-in screen with the server's own reason message.
  function reveal(message, confirmedSignedOut) {
    // ESS FIX ROUND 3 - the sign-in screen (card included) was already in the
    // very first paint; this only settles the session check's outcome. If it
    // was being held back by the installed-app hint, it is shown now with a
    // replayed entrance - never waiting on anything else.
    const wasHeld = document.documentElement.classList.contains('axl-hint');
    // ESS FIX ROUND 5 (item 4) - the hint is dropped ONLY when the server said
    // 'not signed in' (401/403). A slow/offline/5xx /me says nothing about the
    // session, and wiping the hint then made the NEXT launch show sign-in.
    if (confirmedSignedOut) clearSessionHint();
    if (wasHeld) root.classList.add('axl-replay');
    document.documentElement.classList.remove('axl-hint');
    root.classList.remove('axl-pending');
    if (message) showErr('m', message);
    try { if (location.search.indexOf('reason=') !== -1) history.replaceState(null, '', location.pathname + location.search.replace(/[?&]reason=[^&]*/, '').replace(/^&/, '?')); } catch (err) { /* ignore */ }
  }
  function setSessionHint() { try { localStorage.setItem('axl-session-hint', '1'); } catch (err) { /* ignore */ } }
  function clearSessionHint() { try { localStorage.removeItem('axl-session-hint'); } catch (err) { /* ignore */ } }
  (async function checkSession() {
    // Bounded: an installed-app user whose sign-in is being held back never
    // waits longer than this on a slow/offline /me before sign-in appears.
    const HINT_WAIT_MS = 2800;
    let settled = false;
    const holdTimer = document.documentElement.classList.contains('axl-hint')
      ? setTimeout(() => { if (!settled) { document.documentElement.classList.remove('axl-hint'); root.classList.add('axl-replay'); } }, HINT_WAIT_MS)
      : null;
    try {
      const res = await fetch('/api/attendx/me', { credentials: 'same-origin' });
      settled = true; clearTimeout(holdTimer);
      if (res.ok) {
        // Already signed in (e.g. reopening the app) - straight into Home
        // (SPA path, see goHome's instant branch); Home is only revealed
        // once its real content is ready (markHomeReady -> revealHomeIfHidden).
        setSessionHint();
        // no hint yet (first launch after an update / cleared storage) but the
        // session is valid: hold the card hidden from here on, so it is never
        // visible through Home's fade-in (see revealHomeIfHidden)
        document.documentElement.classList.add('axl-hint');
        goHome({ instant: true });
        return;
      }
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      reveal(data.message || null, res.status === 401 || res.status === 403);
    } catch (err) { settled = true; clearTimeout(holdTimer); reveal(null); }
  })();
})();
