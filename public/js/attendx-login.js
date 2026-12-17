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

  // ---------------- Success -> real Home (slide-up, then load) ----------------
  function goHome() {
    const home = $('axlHome');
    home.classList.add('show');
    // Slide-up first (the reference's .home transition: transform .6s), then
    // load the real Home - navigating at once let a fast response swap the
    // page mid-slide. No wait when the user asked for reduced motion.
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => location.replace(HOME_URL), reduce ? 0 : 600);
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
      if (res.ok) { location.replace(HOME_URL); return; }
      let data = {};
      try { data = await res.json(); } catch (err) { data = {}; }
      reveal(data.message || null);
    } catch (err) { reveal(null); }
  })();
})();
