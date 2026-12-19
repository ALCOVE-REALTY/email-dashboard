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
  // Auto-submit the moment 6 digits are in.
  function check() {
    const full = code().length === 6;
    verBtn.classList.toggle('dim', !full);
    if (full && !verBtn.disabled) verify();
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
    busy(verBtn, 'axlVerLbl', true, 'Verifying');
    const { status, data } = await postJson('/api/attendx/auth/verify-otp', { phone: currentPhone, code: code(), deviceId });
    if (status === 200 && data.ok) { stopWebOtp(); clearInterval(timer); goHome(); return; }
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
  // below). A themed skeleton (real "Alcove AttendX" header + the real
  // signed-in user's own initials once known via a fast /api/attendx/me
  // call - never a demo name, never the word "Dashboard") fills the panel
  // first; the iframe only fades in once Home's own page confirms (via the
  // browser's own `load` event on the iframe - fires once that whole
  // document, including its inline bootstrap script's synchronous
  // demo-engine.js fetch+exec, is done) that it has actually rendered -
  // never before. A generous timeout falls back to the OLD, always-correct
  // full navigation so a genuine failure can never leave anyone stuck.
  const HOME_READY_TIMEOUT_MS = 8000;
  let homeFrame = null, homeReadyTimer = null;
  function markHomeReady() {
    const home = $('axlHome');
    if (!home || home.classList.contains('ready')) return;
    clearTimeout(homeReadyTimer);
    home.classList.add('ready');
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
  function onHomeFrameLoad() {
    if (!homeFrame) return;
    markHomeReady(); // the very first load already means Home rendered
    flushPendingPushNavigate();
    let path = null;
    try { path = homeFrame.contentWindow.location.pathname; } catch (err) { return; }
    if (path && path.endsWith('/attendx')) returnToSignIn();
  }
  function returnToSignIn() {
    const home = $('axlHome');
    if (!home) return;
    clearTimeout(homeReadyTimer);
    home.classList.remove('show', 'ready');
    home.innerHTML = '';
    homeFrame = null;
    // Re-runs the exact same "why was I signed out" check the page already
    // does on a fresh load (checkSession() below) - same message, same
    // showErr('m', ...) - just triggered from this new return path instead.
    fetch('/api/attendx/me', { credentials: 'same-origin' }).then(async (res) => {
      if (res.ok) { goHome(); return; } // still actually signed in - a race, just re-show Home
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      if (data.message) showErr('m', data.message);
    }).catch(() => {});
  }
  const HOME_SKELETON_HTML = '<div class="ax-home-skel"><div class="ax-skel-head">Alcove <span>AttendX</span></div>'
    + '<div class="ax-skel-row"><div class="ax-skel-av" id="axSkelAv"></div><div class="ax-skel-lines"><i class="w1"></i><i class="w2"></i></div></div>'
    + '<div class="ax-skel-card"></div><div class="ax-skel-card"></div></div>';
  function goHome() {
    const home = $('axlHome');
    home.classList.remove('ready');
    home.innerHTML = HOME_SKELETON_HTML;
    home.classList.add('show');
    // Fast, lightweight real-identity lookup (findEmployeeByCode only -
    // never the heavy templated bridge) purely so the skeleton can show the
    // REAL signed-in user's own initials/name while Home's own iframe is
    // still loading - never a demo fixture name.
    fetch('/api/attendx/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((me) => {
      if (!me || !me.name) return;
      const av = $('axSkelAv');
      if (av) av.textContent = String(me.name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
    }).catch(() => {});
    // PERF (2026-12) - Home's own load starts IMMEDIATELY, never delayed
    // for the slide-up animation: unlike the old full-page navigation (
    // where starting early could visibly swap the WHOLE screen mid-slide,
    // the reason the original version of this function waited), the iframe
    // is invisible (opacity:0) until `.ready` - starting its fetch while
    // the slide is still animating costs nothing visually and saves the
    // animation's own ~600ms off the real-Home-visible timing budget.
    homeFrame = document.createElement('iframe');
    homeFrame.title = 'AttendX';
    homeFrame.setAttribute('allow', 'camera; geolocation');
    homeFrame.addEventListener('load', onHomeFrameLoad);
    home.appendChild(homeFrame);
    clearTimeout(homeReadyTimer);
    homeReadyTimer = setTimeout(() => location.replace(HOME_URL), HOME_READY_TIMEOUT_MS);
    homeFrame.src = HOME_URL;
    // The slide-up reveal itself (the reference's .home transition:
    // transform .6s) still plays on its own clock - purely visual, no
    // longer gating when Home's own data starts loading. No wait when the
    // user asked for reduced motion.
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) home.classList.add('show');
    else setTimeout(() => home.classList.add('show'), 0);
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
    if (status === 200 && data.ok) { goHome(); return; }
    busy(codeBtn, 'axlCodeLbl', false);
    showErr('c', data.error || MSG.codeFailed);
    shake($('axlCf'));
  }

  // ---------------- Session check on open ----------------
  // Signed in -> straight to Home, the sign-in screen never shows.
  // Signed out by a rule (mobile changed / HR reset this device / access
  // ended) -> the sign-in screen with the server's own reason message.
  function reveal(message) {
    root.classList.remove('axl-pending');
    if (message) showErr('m', message);
    try { if (location.search.indexOf('reason=') !== -1) history.replaceState(null, '', location.pathname + location.search.replace(/[?&]reason=[^&]*/, '').replace(/^&/, '?')); } catch (err) { /* ignore */ }
  }
  (async function checkSession() {
    try {
      const res = await fetch('/api/attendx/me', { credentials: 'same-origin' });
      if (res.ok) {
        // Already signed in (e.g. reopening the app) - same SPA path as a
        // fresh OTP verify (direct instruction, 2026-12): straight into
        // Home's skeleton+iframe, never the old full top-level reload -
        // this re-open path hit the exact same 12-15s/demo-placeholder bug
        // just as often as a fresh sign-in did, since most app opens find
        // an existing session rather than needing a fresh OTP.
        root.classList.remove('axl-pending');
        goHome();
        return;
      }
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      reveal(data.message || null);
    } catch (err) { reveal(null); }
  })();
})();
