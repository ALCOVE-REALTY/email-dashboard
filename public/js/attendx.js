// AttendX (handover §7) - the employee/manager app's own client logic:
// OTP login (+ one-time-code fallback), dashboard, punch flow (camera +
// face-api.js on-device descriptor extraction + liveness + GPS, ported
// closely from the user's own reference demo -
// docs/attendance-payroll/Alcove_AttendX_Employee_App.html's punchSheet/
// startCam/faceLoop/getLoc), leave/WFH/outdoor apply, and payslip. The
// live descriptor is sent to the server for matching - this page never
// holds or compares against the employee's own stored template; the
// server (faceTemplateService.verifyMatch) is the only place a real
// match decision is made (handover §6d - "the server re-checks").
//
// Every network-dependent step (face-api.js load, camera open) is
// wrapped with a 10s timeout - a genuine failure shows a clear message
// and a Retry button rather than hanging on "Starting camera…" forever,
// and every failure is also logged to console.error so it shows up in
// DevTools for diagnosis.
(function () {
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        console.error('[AttendX] timed out after ' + ms + 'ms: ' + label);
        reject(new Error('timeout: ' + label));
      }, ms);
      promise.then((v) => { clearTimeout(timer); resolve(v); }, (err) => { clearTimeout(timer); reject(err); });
    });
  }

  // ---------------- Button busy state (spinner + disable) + a 15s
  // network timeout, shared by every action button on this page (your own
  // instruction - "Send code"/"Verify"/Punch/Submit leave etc. all looked
  // frozen with no feedback while a slow request was in flight). A button
  // already mid-request is never double-triggered (disabled for the
  // duration); a request that doesn't settle within 15s aborts client-side
  // and restores the button rather than leaving it stuck forever.
  const NETWORK_TIMEOUT_MS = 15000;
  function setButtonBusy(btn, busyText) {
    if (!btn || btn.dataset.axBusy === '1') return;
    btn.dataset.axBusy = '1';
    btn.dataset.axOrigHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="ax-spin"></span>' + escapeHtml(busyText);
  }
  function clearButtonBusy(btn) {
    if (!btn || btn.dataset.axBusy !== '1') return;
    btn.innerHTML = btn.dataset.axOrigHtml;
    delete btn.dataset.axOrigHtml;
    delete btn.dataset.axBusy;
    btn.disabled = false;
  }
  // Wraps one fetch with the busy state above plus the 15s timeout -
  // returns {ok:true, res} on a real response, or {ok:false, timedOut:true}
  // / {ok:false, err} otherwise. The button is always restored in
  // `finally`, regardless of outcome, before the caller even looks at it.
  async function fetchBusy(btn, busyText, url, opts) {
    setButtonBusy(btn, busyText);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
    try {
      const res = await fetch(url, Object.assign({}, opts || {}, { signal: controller.signal }));
      return { ok: true, res };
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: false, timedOut: true };
      return { ok: false, timedOut: false, err };
    } finally {
      clearTimeout(timer);
      clearButtonBusy(btn);
    }
  }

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

  function showLogin() {
    document.getElementById('axLoginView').hidden = false;
    document.getElementById('axMainView').hidden = true;
    document.getElementById('axBnav').classList.add('hidden');
  }
  function showMain() {
    document.getElementById('axLoginView').hidden = true;
    document.getElementById('axMainView').hidden = false;
    document.getElementById('axBnav').classList.remove('hidden');
  }

  // "Copy, don't rebuild" (your own direct instruction, 2026-12) - this
  // file's own home/attendance/analytics/etc. screens below are now
  // unused dead code once a session exists (see PROGRESS_REPORT.md's own
  // parity table) - the demo's own HTML/CSS/JS is served instead, at
  // /api/attendx/app, with only its data globals bridged server-side
  // (apBridgeService.js). This file's LOGIN screen is still the real,
  // active entry point - the demo itself never had a login flow to copy.
  async function checkSession() {
    try {
      const res = await fetch('/api/attendx/me');
      if (!res.ok) { showLogin(); return; }
      // FACE PUNCH BUG FIX (2026-12) - this page is ALWAYS reached via an
      // ?embedded=1 request (a real phone's own UA already bypasses the
      // desktop shell at every hop, so this redirect never needed the
      // param for a real employee) - but on a DESKTOP TEST, dropping it
      // here sent this same desktop UA through attendxRoutes.js's /app
      // route a second time with neither embedded=1 nor a mobile UA,
      // which re-wrapped the real app in ANOTHER attendx-shell.html
      // iframe instead of loading it directly - a harmless-looking but
      // pointless double-iframe nesting that was the actual reason a
      // local debug-only UI change could look like it "wasn't showing".
      window.location.href = '/api/attendx/app?embedded=1';
    } catch (err) { console.error('[AttendX] checkSession failed', err); showLogin(); }
  }

  function renderGreeting(name) {
    const d = new Date();
    document.getElementById('axDayLine').textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
    document.getElementById('axHiLine').innerHTML = 'Hi ' + escapeHtml((name || '').split(' ')[0] || '') + ' <span class="wave">👋</span>';
  }

  // ---------------- Login ----------------
  let lastOtpPhone = null;
  let resendTimer = null;
  function startResendCooldown() {
    const btn = document.getElementById('axResendOtpBtn');
    let secondsLeft = 60;
    btn.disabled = true;
    btn.textContent = 'Resend code (' + secondsLeft + 's)';
    clearInterval(resendTimer);
    resendTimer = setInterval(() => {
      secondsLeft--;
      if (secondsLeft <= 0) { clearInterval(resendTimer); btn.disabled = false; btn.textContent = 'Resend code'; return; }
      btn.textContent = 'Resend code (' + secondsLeft + 's)';
    }, 1000);
  }
  // Dev-mode-only (AP_LOCAL_STORE=1 + non-production) - requestOtp's own
  // response carries `devCode` ONLY in that mode (see employeeAuthService.
  // requestOtp's own production guard) - shown here so local testing never
  // needs real WhatsApp delivery. Never shown/present otherwise.
  function showDevOtpBox(code) {
    const box = document.getElementById('axDevOtpBox');
    if (!box) return;
    // classList, not the native `.hidden` property - this element's own
    // initial markup also carries the CSS class "hidden" (display:none
    // !important), which a property toggle alone can never remove (see
    // the sibling fix on axPhoneErr/axOtpErr/axOneTimeCodeErr/axPunchErr
    // below - same bug, same fix, found while building this).
    if (code) { box.textContent = 'DEV MODE — test code: ' + code; box.classList.remove('hidden'); }
    else { box.classList.add('hidden'); box.textContent = ''; }
  }
  // Polls the background WhatsApp send's own outcome (fire-and-forget on
  // the server - see requestOtp/sendOtpInBackground) so a genuine send
  // failure still reaches the OTP screen, without ever blocking it from
  // showing in the first place.
  let otpStatusPollTimer = null;
  function pollOtpSendStatus(phone) {
    clearInterval(otpStatusPollTimer);
    let tries = 0;
    otpStatusPollTimer = setInterval(async () => {
      tries++;
      if (tries > 10 || lastOtpPhone !== phone) { clearInterval(otpStatusPollTimer); return; }
      try {
        const res = await fetch('/api/attendx/auth/otp-send-status?phone=' + encodeURIComponent(phone));
        const data = await res.json();
        if (data.sendStatus === 'failed') {
          clearInterval(otpStatusPollTimer);
          const errEl = document.getElementById('axOtpErr');
          errEl.textContent = 'Code could not be sent — tap Resend.';
          errEl.classList.remove('hidden');
        } else if (data.sendStatus === 'sent') {
          clearInterval(otpStatusPollTimer);
        }
      } catch (err) { /* best-effort only - never blocks the OTP screen */ }
    }, 1000);
  }
  // NOTE on every errEl.classList.(add|remove)('hidden') below: a plain
  // errEl.hidden = true/false (the native property) was tried first, but
  // axPhoneErr/axOtpErr/axOneTimeCodeErr/axPunchErr ALL also carry the CSS
  // class "hidden" (display:none !important) in their own initial markup -
  // a property toggle never removes that class, so the message silently
  // never appeared, a real pre-existing bug found while building this
  // (confirmed live: computed display stayed "none" even with the native
  // attribute correctly removed). classList is the fix, matching the
  // already-correct convention this same file already uses for axBnav/
  // axPunchModal/axApplySheet/axApplyErr.
  async function requestOtp(phone) {
    const errEl = document.getElementById('axPhoneErr');
    errEl.classList.add('hidden');
    const btn = document.getElementById('axRequestOtpBtn');
    const { ok, res, timedOut } = await fetchBusy(btn, 'Sending…', '/api/attendx/auth/request-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) });
    if (timedOut) { errEl.textContent = 'Network is slow — please try again.'; errEl.classList.remove('hidden'); return; }
    if (!ok) { errEl.textContent = 'Could not send code.'; errEl.classList.remove('hidden'); return; }
    try {
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not send code.'; errEl.classList.remove('hidden'); return; }
      lastOtpPhone = phone;
      document.getElementById('axOtpSentNote').textContent = 'Code sent to ' + data.maskedPhone;
      document.getElementById('axLoginPhoneStep').hidden = true;
      document.getElementById('axLoginOtpStep').hidden = false;
      document.getElementById('axOtpErr').classList.add('hidden');
      showDevOtpBox(data.devCode);
      startResendCooldown();
      pollOtpSendStatus(phone);
    } catch (err) { console.error('[AttendX] requestOtp failed', err); errEl.textContent = 'Could not send code.'; errEl.classList.remove('hidden'); }
  }
  document.getElementById('axRequestOtpBtn').addEventListener('click', () => {
    const phone = document.getElementById('axPhoneInput').value.trim();
    if (!phone) { const e = document.getElementById('axPhoneErr'); e.textContent = 'Enter your mobile number.'; e.classList.remove('hidden'); return; }
    requestOtp(phone);
  });
  document.getElementById('axResendOtpBtn').addEventListener('click', () => { if (lastOtpPhone) requestOtp(lastOtpPhone); });
  document.getElementById('axVerifyOtpBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('axOtpErr');
    errEl.classList.add('hidden');
    const code = document.getElementById('axOtpInput').value.trim();
    const btn = document.getElementById('axVerifyOtpBtn');
    const { ok, res, timedOut } = await fetchBusy(btn, 'Verifying…', '/api/attendx/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: lastOtpPhone, code, deviceId }) });
    if (timedOut) { errEl.textContent = 'Network is slow — please try again.'; errEl.classList.remove('hidden'); return; }
    if (!ok) { errEl.textContent = 'Could not verify.'; errEl.classList.remove('hidden'); return; }
    try {
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not verify.'; errEl.classList.remove('hidden'); return; }
      await checkSession();
    } catch (err) { console.error('[AttendX] verifyOtp failed', err); errEl.textContent = 'Could not verify.'; errEl.classList.remove('hidden'); }
  });
  document.getElementById('axOneTimeCodeLinkBtn').addEventListener('click', () => {
    document.getElementById('axLoginPhoneStep').hidden = true;
    document.getElementById('axLoginOneTimeCodeStep').hidden = false;
  });
  document.getElementById('axBackToPhoneBtn').addEventListener('click', () => {
    document.getElementById('axLoginOneTimeCodeStep').hidden = true;
    document.getElementById('axLoginPhoneStep').hidden = false;
  });
  document.getElementById('axVerifyOneTimeCodeBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('axOneTimeCodeErr');
    errEl.classList.add('hidden');
    const code = document.getElementById('axOneTimeCodeInput').value.trim();
    const btn = document.getElementById('axVerifyOneTimeCodeBtn');
    const { ok, res, timedOut } = await fetchBusy(btn, 'Verifying…', '/api/attendx/auth/verify-one-time-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, deviceId }) });
    if (timedOut) { errEl.textContent = 'Network is slow — please try again.'; errEl.classList.remove('hidden'); return; }
    if (!ok) { errEl.textContent = 'Invalid code.'; errEl.classList.remove('hidden'); return; }
    try {
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Invalid code.'; errEl.classList.remove('hidden'); return; }
      await checkSession();
    } catch (err) { console.error('[AttendX] verifyOneTimeCode failed', err); errEl.textContent = 'Invalid code.'; errEl.classList.remove('hidden'); }
  });
  async function doLogout() {
    try { await fetch('/api/attendx/auth/logout', { method: 'POST' }); } finally { location.reload(); }
  }
  document.getElementById('axLogoutBtn').addEventListener('click', doLogout);

  // ---------------- Leave balances ----------------
  const LEAVE_TYPE_LABELS = { PL: 'Privilege Leave', CO: 'Comp Off', ML: 'Marriage Leave', BL: 'Bereavement Leave' };
  async function refreshLeaveBalances() {
    const gridEl = document.getElementById('axLeaveBalanceGrid');
    try {
      const res = await fetch('/api/attendx/leave-balances');
      const data = await res.json();
      const b = data.balances || {};
      gridEl.innerHTML = Object.keys(LEAVE_TYPE_LABELS).map((t) =>
        '<div class="lbc"><div class="t">' + LEAVE_TYPE_LABELS[t] + '</div><div class="v">' + (b[t] || 0) + '</div></div>'
      ).join('');
    } catch (err) { console.error('[AttendX] refreshLeaveBalances failed', err); gridEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }

  // ---------------- Punch status / history ----------------
  async function refreshPunchStatus() {
    try {
      const res = await fetch('/api/attendx/punch/status');
      const data = await res.json();
      const btn = document.getElementById('axPunchBtn');
      const label = document.getElementById('axPunchLabel');
      const sub = document.getElementById('axPunchSub');
      if (data.state && data.state.next === 'OUT') {
        btn.classList.add('ax-out');
        label.textContent = 'Punch OUT';
        sub.textContent = 'Face match';
        document.getElementById('axStatIn').textContent = data.state.openSince ? new Date(data.state.openSince).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
      } else {
        btn.classList.remove('ax-out');
        label.textContent = 'Punch IN';
        sub.textContent = 'Face match';
        document.getElementById('axStatIn').textContent = '--:--';
      }
      btn.disabled = false;
    } catch (err) { console.error('[AttendX] refreshPunchStatus failed', err); }
  }
  function historyRowHtml(r) {
    const time = new Date(r.serverTs).toLocaleString();
    return '<div class="ax-history-row"><span class="ax-history-type ' + r.type.toLowerCase() + '">' + r.type + '</span>' +
      '<span>' + escapeHtml(r.site || r.mode || '') + '</span><span>' + time + '</span></div>';
  }
  async function refreshHistory() {
    const listEl = document.getElementById('axPunchHistoryList');
    try {
      const res = await fetch('/api/attendx/punch/history');
      const data = await res.json();
      if (!data.items || !data.items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No punches yet.</div>'; return; }
      listEl.innerHTML = data.items.map(historyRowHtml).join('');
      const latest = data.items[0];
      if (latest) document.getElementById('axStatOut').textContent = latest.type === 'OUT' ? new Date(latest.serverTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
    } catch (err) { console.error('[AttendX] refreshHistory failed', err); listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }

  // ---------------- Punch flow: camera + face-api.js + GPS ----------------
  const FACE_CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
  const FACE_API_TIMEOUT_MS = 10000;
  const CAMERA_TIMEOUT_MS = 10000;
  let faceApiLoadPromise = null;
  function loadFaceApiRaw() {
    if (faceApiLoadPromise) return faceApiLoadPromise;
    faceApiLoadPromise = new Promise((resolve, reject) => {
      const go = async () => {
        try {
          const fa = window.faceapi;
          await Promise.all([
            fa.nets.tinyFaceDetector.loadFromUri(FACE_CDN + '/model'),
            fa.nets.faceLandmark68TinyNet.loadFromUri(FACE_CDN + '/model'),
            fa.nets.faceRecognitionNet.loadFromUri(FACE_CDN + '/model')
          ]);
          resolve(true);
        } catch (err) { faceApiLoadPromise = null; console.error('[AttendX] face-api model load failed', err); reject(err); }
      };
      if (window.faceapi) { go(); return; }
      const script = document.createElement('script');
      script.src = FACE_CDN + '/dist/face-api.js';
      script.onload = go;
      script.onerror = (err) => { faceApiLoadPromise = null; console.error('[AttendX] face-api.js script failed to load from CDN', err); reject(new Error('script load failed')); };
      document.head.appendChild(script);
    });
    return faceApiLoadPromise;
  }

  function eyeAspectRatio(positions, idx) {
    const a = positions[idx[0]], b = positions[idx[1]], c = positions[idx[2]], d = positions[idx[3]], e = positions[idx[4]], f = positions[idx[5]];
    return (Math.hypot(b.x - f.x, b.y - f.y) + Math.hypot(c.x - e.x, c.y - e.y)) / (2 * Math.hypot(a.x - d.x, a.y - d.y));
  }
  function livenessMetrics(landmarks) {
    const p = landmarks.positions;
    const leftEar = eyeAspectRatio(p, [36, 37, 38, 39, 40, 41]);
    const rightEar = eyeAspectRatio(p, [42, 43, 44, 45, 46, 47]);
    const ear = (leftEar + rightEar) / 2;
    const lx = (p[36].x + p[39].x) / 2, rx = (p[42].x + p[45].x) / 2;
    const yaw = (p[30].x - (lx + rx) / 2) / Math.max(1, rx - lx);
    return { ear, yaw };
  }

  let CAM = null;
  let punchSubmitted = false;
  function fStep(id, cls) { const el = document.getElementById(id); if (el) el.className = cls || ''; }
  function camStatus(text, cls) { const el = document.getElementById('axCamst'); if (el) { el.textContent = text; el.className = 'camst' + (cls ? ' ' + cls : ''); } }
  function ringClass(cls) { const el = document.getElementById('axFring'); if (el) el.className = 'fring' + (cls ? ' ' + cls : ''); }
  function punchFootRetryCancel(type) {
    document.getElementById('axPunchFoot').innerHTML =
      '<button type="button" class="ax-btn" id="axPunchRetryBtn">↻ Retry</button><button type="button" class="ax-btn outline" id="axPunchCancelBtn2">Cancel</button>';
    document.getElementById('axPunchRetryBtn').addEventListener('click', () => startPunch(type));
    document.getElementById('axPunchCancelBtn2').addEventListener('click', stopPunchCamera);
  }
  function camFail(message, type) {
    console.error('[AttendX] punch failed:', message);
    camStatus('⚠ ' + message, 'bad');
    punchFootRetryCancel(type);
  }

  // FACE_SECURITY.md #3 (2026-12) - desktop-punch block + virtual-camera
  // label block. AttendX is meant mobile-only in production; a desktop
  // browser trivially allows OBS/ManyCam/other virtual-camera rigs a
  // phone's own camera app does not.
  // CORRECTION (2026-12-13, direct instruction) - the original hostname
  // check (localhost/127.0.0.1/::1) is the wrong signal: it fails to exempt
  // a real local test unless literally served from "localhost", and could
  // in principle be true on a prod-like setup too. Reads the SAME real
  // server flag demo-engine.js's own POLICY.debugPunch bridges
  // (punchService.debugPunchEnabled() - AP_LOCAL_STORE=1 AND non-production)
  // via a tiny public GET /api/attendx/debug-flags route. Fetched once,
  // lazily, cached for the rest of the page's life; fails CLOSED (no
  // exemption, i.e. still blocks desktop) if the fetch itself fails -
  // same "safe default" posture as every other check in this file.
  let debugPunchCache = null;
  async function debugPunchAllowed() {
    if (debugPunchCache !== null) return debugPunchCache;
    try {
      const res = await fetch('/api/attendx/debug-flags');
      const data = await res.json();
      debugPunchCache = !!(data && data.debugPunch);
    } catch (err) {
      debugPunchCache = false;
    }
    return debugPunchCache;
  }
  function isMobileUA() {
    try { if (navigator.userAgentData && typeof navigator.userAgentData.mobile === 'boolean') return navigator.userAgentData.mobile; } catch (err) { /* fall through to UA string */ }
    return /Android|iPhone|iPad|iPod|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
  }
  // A real, if inherently incomplete, blocklist (a determined attacker can
  // rename a virtual device) - same signatures as demo-engine.js's own
  // VCAM_SIGNATURES.
  const VCAM_SIGNATURES = /obs|manycam|virtual|droidcam|snap camera|iriun|epoccam|camtwist|xsplit/i;
  async function isVirtualCam(stream) {
    try {
      const vt = stream.getVideoTracks()[0];
      let label = (vt && vt.label) || '';
      try {
        const id = vt && vt.getSettings && vt.getSettings().deviceId;
        if (id) {
          const devs = await navigator.mediaDevices.enumerateDevices();
          const d = devs.find((x) => x.kind === 'videoinput' && x.deviceId === id);
          if (d && d.label) label = d.label;
        }
      } catch (err) { /* keep the track's own label */ }
      return VCAM_SIGNATURES.test(label);
    } catch (err) { return false; }
  }

  function stopPunchCamera() {
    if (CAM) {
      if (CAM.clockTimer) clearInterval(CAM.clockTimer);
      if (CAM.stream) CAM.stream.getTracks().forEach((t) => t.stop());
      CAM.loop = false;
    }
    CAM = null;
    document.getElementById('axPunchModal').classList.add('hidden');
    document.getElementById('axPunchBtn').disabled = false; // re-enable - matches the disable set right before startPunch()
  }
  document.getElementById('axPunchCancelBtn').addEventListener('click', stopPunchCamera);

  function getLoc() {
    const el = document.getElementById('axLocBox');
    el.className = 'locbox';
    el.innerHTML = '📍 Getting your current location…';
    fStep('axFs3', 'wait');
    if (!navigator.geolocation || !window.isSecureContext) {
      el.innerHTML = '⚠ Location is blocked in this viewer - attendance cannot be marked here.';
      el.className = 'locbox bad';
      fStep('axFs3', 'bad');
      console.error('[AttendX] geolocation unavailable or insecure context');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!CAM) return;
        const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
        CAM.gps = { lat, lng, accuracyM: acc };
        el.innerHTML = '<b>📍 ' + lat.toFixed(5) + ', ' + lng.toFixed(5) + '</b> <span class="muted">±' + Math.round(acc) + ' m</span>';
        el.className = 'locbox';
        fStep('axFs3', 'ok');
        tryAutoPunch();
      },
      (err) => {
        console.error('[AttendX] getCurrentPosition failed', err);
        el.innerHTML = '⚠ Could not get your location (' + (err && err.message || 'error') + '). Move to open sky and retry.';
        el.className = 'locbox bad';
        fStep('axFs3', 'bad');
      },
      { enableHighAccuracy: true, timeout: CAMERA_TIMEOUT_MS, maximumAge: 0 }
    );
  }

  async function submitPunch() {
    if (punchSubmitted || !CAM) return;
    punchSubmitted = true;
    CAM.loop = false;
    camStatus('Recording punch…');
    const body = {
      type: CAM.type,
      lat: CAM.gps.lat, lng: CAM.gps.lng, accuracyM: CAM.gps.accuracyM,
      faceDescriptor: CAM.descriptor, livenessPassed: true,
      clientTimestamp: Date.now()
    };
    try {
      const res = await fetch('/api/attendx/punch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      stopPunchCamera();
      if (!data.ok) {
        console.error('[AttendX] punch rejected by server:', data.error);
        const errEl = document.getElementById('axPunchErr');
        errEl.textContent = data.error || 'Could not record punch.'; errEl.classList.remove('hidden');
      }
    } catch (err) {
      console.error('[AttendX] punch request failed', err);
      stopPunchCamera();
    }
    await refreshPunchStatus();
    await refreshHistory();
  }

  function tryAutoPunch() {
    if (!CAM || CAM.done || !CAM.descriptor || !CAM.live.ok || !CAM.gps) return false;
    CAM.done = true;
    submitPunch();
    return true;
  }

  async function faceLoop() {
    if (!CAM || !CAM.loop) return;
    const video = document.getElementById('axPunchVideo');
    if (!video.videoWidth) { setTimeout(faceLoop, 80); return; }
    // FACE_SECURITY.md #9 (2026-12) - multi-face-in-frame reject: same gap and
    // same fix as demo-engine.js's own faceLoop (see that file's comment) -
    // detectSingleFace silently returns only the highest-scoring face when 2+
    // are present. detectAllFaces + a count check closes it here too, same
    // confidence floor (scoreThreshold: 0.5, unchanged). A server-side
    // facesDetected re-check is a punchService.js change - shared/out of this
    // worktree's scope, left for the main session.
    let results = [];
    try {
      results = await window.faceapi.detectAllFaces(video, new window.faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
        .withFaceLandmarks(true).withFaceDescriptors();
    } catch (err) { /* transient per-frame detection error - keep looping */ }
    if (!CAM || !CAM.loop) return;
    if (results.length > 1) { camStatus('Only one face should be visible.', 'warn'); ringClass('warn'); setTimeout(faceLoop, 60); return; }
    const result = results[0];
    if (!result) { camStatus('Position your face inside the circle'); ringClass(''); setTimeout(faceLoop, 60); return; }
    const bw = result.detection.box.width / video.videoWidth;
    if (bw < 0.22) { camStatus('Move a little closer'); ringClass('warn'); setTimeout(faceLoop, 60); return; }
    const m = livenessMetrics(result.landmarks);
    const lv = CAM.live;
    lv.n++; lv.eMax = Math.max(lv.eMax, m.ear); lv.eMin = Math.min(lv.eMin, m.ear);
    lv.yMin = Math.min(lv.yMin, m.yaw); lv.yMax = Math.max(lv.yMax, m.yaw);
    if (!lv.ok && lv.n >= 3 && ((lv.eMax > 0 && lv.eMin < lv.eMax * 0.72) || (lv.yMax - lv.yMin) > 0.12)) lv.ok = true;
    CAM.descriptor = Array.from(result.descriptor);
    fStep('axFs1', 'ok');
    ringClass('ok');
    if (lv.ok) {
      fStep('axFs2', 'ok');
      if (CAM.gps) { if (tryAutoPunch()) return; }
      else camStatus('✓ Face verified · waiting for location…', 'ok');
    } else {
      camStatus('✓ Face verified · blink once or turn your head slightly', 'wait');
      fStep('axFs2', 'wait');
    }
    setTimeout(faceLoop, 60);
  }

  async function startPunch(type) {
    punchSubmitted = false;
    document.getElementById('axPunchErr').classList.add('hidden');
    document.getElementById('axPunchModalType').textContent = type;
    document.getElementById('axPunchFoot').innerHTML = '<button type="button" class="ax-btn outline" id="axPunchCancelBtn">Cancel</button>';
    document.getElementById('axPunchCancelBtn').addEventListener('click', stopPunchCamera);
    camStatus('Starting camera…');
    ringClass('');
    fStep('axFs1', ''); fStep('axFs2', ''); fStep('axFs3', '');
    document.getElementById('axPunchModal').classList.remove('hidden');

    CAM = { stream: null, loop: true, type, gps: null, descriptor: null, done: false, clockTimer: null, live: { n: 0, eMax: 0, eMin: 1, yMin: 0, yMax: 0, ok: false } };
    const clockEl = document.getElementById('axPclock'), dateEl = document.getElementById('axPdate');
    const tick = () => { const n = new Date(); clockEl.textContent = n.toLocaleTimeString(); dateEl.textContent = n.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }); };
    tick();
    CAM.clockTimer = setInterval(tick, 1000);

    if (!(await debugPunchAllowed()) && !isMobileUA()) {
      camFail('Please punch from your mobile phone.', type);
      return;
    }

    getLoc();

    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camFail('Camera is blocked in this viewer. Open AttendX in Chrome/Safari over HTTPS.', type);
      return;
    }

    camStatus('Loading face engine…');
    let faceOk;
    try {
      faceOk = await withTimeout(loadFaceApiRaw(), FACE_API_TIMEOUT_MS, 'face-api model load');
    } catch (err) {
      if (!CAM) return;
      camFail('Face engine could not load (' + err.message + '). Check your internet connection and retry.', type);
      return;
    }
    if (!CAM) return; // cancelled while loading
    if (!faceOk) { camFail('Face engine could not load. Check your internet connection and retry.', type); return; }

    let stream;
    try {
      stream = await withTimeout(
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } }, audio: false }),
        CAMERA_TIMEOUT_MS, 'camera getUserMedia'
      );
    } catch (err) {
      if (!CAM) return;
      const msg = err && err.name === 'NotAllowedError' ? 'Camera permission denied. Allow camera access to mark attendance.' :
        (err && err.message === 'timeout: camera getUserMedia' ? 'Camera did not respond in time. Check camera permissions and retry.' :
        'Camera not available (' + (err && (err.name || err.message) || 'error') + ').');
      camFail(msg, type);
      return;
    }
    if (!CAM) { stream.getTracks().forEach((t) => t.stop()); return; }
    if (!(await debugPunchAllowed()) && await isVirtualCam(stream)) {
      stream.getTracks().forEach((t) => t.stop());
      camFail("Virtual camera detected. Please use your phone's own camera to punch.", type);
      return;
    }
    CAM.stream = stream;
    const video = document.getElementById('axPunchVideo');
    video.srcObject = stream;
    try { await video.play(); } catch (err) { /* autoplay may already be in effect */ }
    camStatus('Look straight at the camera', 'ok');
    faceLoop();
  }
  document.getElementById('axPunchBtn').addEventListener('click', () => {
    const btn = document.getElementById('axPunchBtn');
    if (btn.disabled) return; // already open/opening - never a second camera session from a double-tap
    btn.disabled = true;
    startPunch(btn.classList.contains('ax-out') ? 'OUT' : 'IN');
  });

  // ---------------- Apply (leave / WFH / outdoor) ----------------
  function myRequestRowHtml(r) {
    const range = r.from === r.to ? r.from : (r.from + ' → ' + r.to);
    const label = r.kind === 'outdoor' ? 'Outdoor (' + escapeHtml(r.duty || '') + ')' : escapeHtml(r.type);
    return '<div class="rqc"><div class="ax-history-row" style="border:0;padding:0"><span><b>' + label + '</b></span><span>' + escapeHtml(r.status) + '</span></div>' +
      '<div class="wf-auto-hint" style="margin-top:2px">' + escapeHtml(range) + '</div></div>';
  }
  async function refreshMyRequests() {
    const listEl = document.getElementById('axMyRequestsList');
    try {
      const [leaveRes, outdoorRes] = await Promise.all([
        fetch('/api/attendx/leave-requests').then((r) => r.json()),
        fetch('/api/attendx/outdoor-requests').then((r) => r.json())
      ]);
      const rows = (leaveRes.items || []).map((r) => Object.assign({ kind: 'leave' }, r))
        .concat((outdoorRes.items || []).map((r) => Object.assign({ kind: 'outdoor' }, r)))
        .sort((a, b) => (b.appliedAt || b.reqOn || 0) - (a.appliedAt || a.reqOn || 0));
      listEl.innerHTML = rows.length ? rows.map(myRequestRowHtml).join('') : '<div class="wf-rem-empty">No requests yet.</div>';
    } catch (err) { console.error('[AttendX] refreshMyRequests failed', err); listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }

  function openApplySheet(presetType) {
    document.getElementById('axApplyErr').classList.add('hidden');
    if (presetType && presetType !== 'payslip') document.getElementById('axApplyTypeSelect').value = presetType;
    document.getElementById('axApplyTypeSelect').dispatchEvent(new Event('change'));
    document.getElementById('axApplySheet').classList.remove('hidden');
  }
  function closeApplySheet() { document.getElementById('axApplySheet').classList.add('hidden'); }
  document.getElementById('axApplyBtn').addEventListener('click', () => openApplySheet());
  document.getElementById('axFabBtn').addEventListener('click', () => openApplySheet());
  document.getElementById('axApplyCancelBtn').addEventListener('click', closeApplySheet);
  document.getElementById('axApplyTypeSelect').addEventListener('change', (e) => {
    document.getElementById('axApplyWorkPlanWrap').classList.toggle('hidden', e.target.value !== 'WFH');
    document.getElementById('axApplySessionWrap').classList.toggle('hidden', e.target.value === 'OUTDOOR');
  });
  document.querySelectorAll('[data-ax-qa]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.axQa;
      if (type === 'payslip') { document.getElementById('axPayslipSection').hidden = false; loadPayslip(); return; }
      openApplySheet(type);
    });
  });
  document.getElementById('axApplySubmitBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('axApplyErr');
    errEl.classList.add('hidden');
    const type = document.getElementById('axApplyTypeSelect').value;
    const from = document.getElementById('axApplyFromInput').value;
    const to = document.getElementById('axApplyToInput').value;
    const session = document.getElementById('axApplySessionSelect').value;
    const reason = document.getElementById('axApplyReasonInput').value;
    const workPlan = document.getElementById('axApplyWorkPlanInput').value;
    const endpoint = type === 'OUTDOOR' ? '/api/attendx/outdoor-requests' : '/api/attendx/leave-requests';
    const body = type === 'OUTDOOR'
      ? { from, to, duty: reason, place: workPlan, reason }
      : { type, session, from, to, reason, workPlan };
    const btn = document.getElementById('axApplySubmitBtn');
    const { ok, res, timedOut } = await fetchBusy(btn, 'Submitting…', endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (timedOut) { errEl.textContent = 'Network is slow — please try again.'; errEl.classList.remove('hidden'); return; }
    if (!ok) { errEl.textContent = 'Could not submit.'; errEl.classList.remove('hidden'); return; }
    try {
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not submit.'; errEl.classList.remove('hidden'); return; }
      closeApplySheet();
      await Promise.all([refreshMyRequests(), refreshLeaveBalances()]);
    } catch (err) { console.error('[AttendX] apply submit failed', err); errEl.textContent = 'Could not submit.'; errEl.classList.remove('hidden'); }
  });

  // ---------------- My payslip (own only - no empCode ever sent) ----------------
  async function loadPayslip() {
    const box = document.getElementById('axPayslipBox');
    box.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendx/payslip');
      const data = await res.json();
      if (!data.ok) { box.innerHTML = '<div class="wf-auto-err">' + escapeHtml(data.error || 'Could not load.') + '</div>'; return; }
      const p = data.payslip;
      box.innerHTML = '<div class="card">' +
        '<div class="ax-history-row"><span>Gross</span><span>₹' + p.gross + '</span></div>' +
        '<div class="ax-history-row"><span>Earned (Basic+Flexi)</span><span>₹' + p.earnedGross + '</span></div>' +
        '<div class="ax-history-row"><span>PF</span><span>₹' + p.pf + '</span></div>' +
        '<div class="ax-history-row"><span>ESIC</span><span>₹' + p.esicEe + '</span></div>' +
        '<div class="ax-history-row"><span>PT</span><span>₹' + p.pt + '</span></div>' +
        '<div class="ax-history-row"><span><strong>Net pay</strong></span><span><strong>₹' + p.netPay + '</strong></span></div></div>';
    } catch (err) { console.error('[AttendX] loadPayslip failed', err); box.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }

  // ---------------- Attendance / Att. Card / My Analytics / Holidays
  // (handover's demo mobile view, ported with its own real data logic -
  // attendxRoutes.js's /attendance-days, /analytics, /holidays, all
  // scoped to req.apEmployee.empCode only) ----------------
  // Copied verbatim from the demo's own SC/SN maps (Alcove_AttendX_Employee_App.html).
  const AX_SC = { P: 'var(--ok)', A: 'var(--bad)', HD: 'var(--warn)', MP: 'var(--pur)', WO: '#c3cad5', H: 'var(--gold)', NA: '#c3cad5' };
  const AX_SN = { P: 'Present', A: 'Absent', HD: 'Half Day', MP: 'Single Punch (PX)', WO: 'Weekly Off', H: 'Holiday', NA: 'No shift assigned' };
  function m2t(min) {
    if (min == null) return '—';
    min = Math.round(min);
    if (min >= 1440) return m2t(min - 1440) + '⁺¹';
    return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  }
  function fd(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return String(d.getDate()).padStart(2, '0') + ' ' + d.toLocaleDateString(undefined, { month: 'short' });
  }
  function dowShort(dateStr) { return new Date(dateStr + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' }); }
  // Known, documented gap inherited from the shared attendanceEngine (not
  // introduced here): a day's raw status never reflects an approved
  // Leave/WFH request (no such overlay exists yet - see PROGRESS_REPORT.md)
  // - so axCode can only ever report what evalDay itself computed.
  function axCode(d) { return d.status === 'MP' ? 'PX' : d.status; }
  function kpiHtml(items) {
    return items.map((k) => '<div><b style="color:' + (k[2] || 'var(--navy)') + '">' + escapeHtml(String(k[1])) + '</b><span>' + escapeHtml(k[0]) + '</span></div>').join('');
  }
  function openSheet(id) { document.getElementById(id).classList.remove('hidden'); }
  function closeSheet(id) { document.getElementById(id).classList.add('hidden'); }

  // -- Attendance --
  let axAttReportCache = null;
  let axAttFilter = 'all';
  // Ported from the demo's own dayRow(d) (same ".dayc" markup/classes) -
  // the day-circle, the "IN → OUT · shift · hours" line, the muted grace/
  // late/CO/status note, and the coloured status code on the right.
  function dayRowHtml(d) {
    const col = AX_SC[d.status] || '#1b2432';
    const dt = new Date(d.date + 'T00:00:00');
    const outHtml = d.status === 'MP' ? '<span style="color:var(--pur)">missing</span>' : m2t(d.outM);
    const noteBits = [];
    if (d.grace) noteBits.push('<span class="early-dot"></span>Grace');
    if (d.late) noteBits.push('<span class="late-dot"></span>' + (d.lateMark ? 'Late mark ' : 'Late → HD ') + d.lateMin + 'm');
    if (d.co) noteBits.push('<span style="color:var(--pur);font-weight:700">+' + d.co + ' CO</span>');
    if (!d.late && !noteBits.length) noteBits.push(escapeHtml(AX_SN[d.status] || ''));
    return '<div class="dayc"><div class="db" style="background:color-mix(in srgb,' + col + ' 14%,#fff);color:' + col + '"><b>' + dt.getDate() + '</b><span>' + escapeHtml(dowShort(d.date)) + '</span></div>' +
      '<div class="mid"><div><b>' + m2t(d.inM) + '</b> → <b>' + outHtml + '</b> <span class="muted">' + (d.shiftCode ? '· ' + escapeHtml(d.shiftCode) + ' ' : '') + (d.work ? '· ' + d.work.toFixed(1) + 'h' : '') + '</span></div>' +
      '<div class="muted" style="font-size:11.5px">' + noteBits.join(' ') + '</div></div>' +
      '<div class="code" style="color:' + col + '">' + escapeHtml(axCode(d)) + '</div></div>';
  }
  function renderAttendanceList() {
    if (!axAttReportCache) return;
    const days = axAttReportCache.days.slice().reverse();
    const rows = days.filter((d) => {
      if (axAttFilter === 'late') return d.late || d.grace;
      if (axAttFilter === 'exc') return ['MP', 'A', 'HD'].includes(d.status);
      if (axAttFilter === 'ot') return d.ot > 0 || d.co > 0;
      return true;
    });
    document.getElementById('axAttDayList').innerHTML = rows.length ? rows.map(dayRowHtml).join('') : '<div class="wf-rem-empty">No records</div>';
  }
  function renderAttendanceFilterSeg() {
    const opts = [['all', 'All'], ['late', 'Late'], ['exc', 'Exceptions'], ['ot', 'OT / CO']];
    document.getElementById('axAttFilterSeg').innerHTML = opts.map((o) =>
      '<button type="button" class="' + (axAttFilter === o[0] ? 'on' : '') + '" data-ax-attf="' + o[0] + '">' + o[1] + '</button>'
    ).join('');
    document.querySelectorAll('[data-ax-attf]').forEach((btn) => btn.addEventListener('click', () => {
      axAttFilter = btn.dataset.axAttf; renderAttendanceFilterSeg(); renderAttendanceList();
    }));
  }
  async function loadAttendance() {
    document.getElementById('axAttKpis').innerHTML = '';
    document.getElementById('axAttDayList').innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendx/attendance-days');
      const data = await res.json();
      if (!data.ok) { document.getElementById('axAttDayList').innerHTML = '<div class="wf-auto-err">' + escapeHtml(data.error || 'Could not load.') + '</div>'; return; }
      axAttReportCache = data.report;
      const s = data.report.summary;
      const hours = data.report.days.reduce((a, d) => a + (d.work || 0), 0);
      document.getElementById('axAttKpis').innerHTML = kpiHtml([
        ['Present', s.P, '#1f9d55'], ['Absent', s.A, '#d23b3b'], ['Half Day', s.HD, '#d98a00'], ['Late', s.late, '#d23b3b'],
        ['Comp-off', s.co, '#7a4fd1'], ['PX', s.MP, '#7a4fd1'], ['Hours', Math.round(hours), 'var(--navy)'], ['Payable', s.payable, 'var(--navy)']
      ]);
      renderAttendanceFilterSeg();
      renderAttendanceList();
    } catch (err) { console.error('[AttendX] loadAttendance failed', err); document.getElementById('axAttDayList').innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  document.getElementById('axQaAttendance').addEventListener('click', () => { openSheet('axAttendanceSheet'); loadAttendance(); });
  document.getElementById('axAttendanceCloseBtn').addEventListener('click', () => closeSheet('axAttendanceSheet'));

  // -- Att. Card (same cycle report as Attendance, rendered as a card) --
  let axCardReportCache = null;
  function cardRowHtml(d) {
    const col = AX_SC[d.status] || '#1b2432';
    const dt = new Date(d.date + 'T00:00:00');
    return '<div class="dayc"><div class="db" style="background:color-mix(in srgb,' + col + ' 14%,#fff);color:' + col + '"><b>' + dt.getDate() + '</b><span>' + escapeHtml(dowShort(d.date)) + '</span></div>' +
      '<div class="mid"><div><b>' + (d.shiftCode || '—') + '</b> <span class="muted">' + m2t(d.inM) + ' – ' + m2t(d.outM) + (d.lateMin ? ' · ' + d.lateMin + 'm late' : '') + '</span></div></div>' +
      '<div class="code" style="color:' + col + '">' + escapeHtml(axCode(d)) + '</div></div>';
  }
  async function loadCard() {
    document.getElementById('axCardHead').textContent = 'Loading…';
    document.getElementById('axCardDayList').innerHTML = '';
    document.getElementById('axCardSummary').innerHTML = '';
    try {
      const res = await fetch('/api/attendx/attendance-days');
      const data = await res.json();
      if (!data.ok) { document.getElementById('axCardHead').innerHTML = '<span class="wf-auto-err">' + escapeHtml(data.error || 'Could not load.') + '</span>'; return; }
      axCardReportCache = data.report;
      document.getElementById('axCardHead').textContent = data.report.empName + ' (' + data.report.empCode + ') · ' + fd(data.report.from) + ' – ' + fd(data.report.to);
      document.getElementById('axCardDayList').innerHTML = data.report.days.map(cardRowHtml).join('');
      const s = data.report.summary;
      document.getElementById('axCardSummary').textContent = 'Present ' + s.P + ' · Absent ' + s.A + ' · Half Day ' + s.HD + ' · PX ' + s.MP +
        ' · Week off ' + s.WO + ' · Holiday ' + s.H + ' · Late ' + s.late + ' · Comp-off ' + s.co + ' · LOP ' + s.lop.toFixed(1) + ' · Payable ' + s.payable;
    } catch (err) { console.error('[AttendX] loadCard failed', err); document.getElementById('axCardHead').innerHTML = '<span class="wf-auto-err">Could not load.</span>'; }
  }
  document.getElementById('axQaCard').addEventListener('click', () => { openSheet('axCardSheet'); loadCard(); });
  document.getElementById('axCardCloseBtn').addEventListener('click', () => closeSheet('axCardSheet'));
  document.getElementById('axCardCsvBtn').addEventListener('click', () => {
    if (!axCardReportCache) return;
    const rows = [['Date', 'Day', 'Shift', 'In', 'Out', 'Status', 'Late (min)', 'Work hrs', 'OT', 'CO']];
    axCardReportCache.days.forEach((d) => rows.push([d.date, dowShort(d.date), d.shiftCode || '', d.inM != null ? m2t(d.inM) : '', d.outM != null ? m2t(d.outM) : '', axCode(d), d.lateMin || 0, d.work ? d.work.toFixed(2) : '', d.ot ? d.ot.toFixed(2) : '', d.co || '']));
    const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Attendance_Card_' + axCardReportCache.empCode + '_' + axCardReportCache.from + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // -- My Analytics (this cycle vs the previous one) --
  async function loadAnalytics() {
    document.getElementById('axAnaKpis').innerHTML = '';
    document.getElementById('axAnaComposition').innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    document.getElementById('axAnaCompare').innerHTML = '';
    try {
      const res = await fetch('/api/attendx/analytics');
      const data = await res.json();
      if (!data.ok) { document.getElementById('axAnaComposition').innerHTML = '<div class="wf-auto-err">' + escapeHtml(data.error || 'Could not load.') + '</div>'; return; }
      const cur = data.current, prev = data.previous, s = cur.summary, s2 = prev.summary;
      document.getElementById('axAnaKpis').innerHTML = kpiHtml([
        ['Attendance %', s.attPct + '%', 'var(--navy)'], ['Punctuality', s.punct + '%', 'var(--navy)'],
        ['Avg in-time', cur.derived.avgIn != null ? m2t(cur.derived.avgIn) : '—', 'var(--navy)'],
        ['Avg hours', cur.derived.avgH ? cur.derived.avgH.toFixed(1) + 'h' : '—', 'var(--navy)'],
        ['Late days', s.late, '#d23b3b'], ['LOP days', s.lop.toFixed(1), '#d98a00'],
        ['Comp-off', s.co, '#7a4fd1'], ['Payable', s.payable, 'var(--navy)']
      ]);
      document.getElementById('axAnaComposition').innerHTML =
        [['Present ' + s.P, 'ok'], ['Half Day ' + s.HD, 'warn'], ['PX ' + s.MP, 'pur'], ['Absent ' + s.A, 'bad'], ['Week off ' + s.WO, 'grey'], ['Holiday ' + s.H, 'grey']]
          .map((t) => '<span class="c ' + t[1] + '" style="margin:3px 4px 3px 0">' + escapeHtml(t[0]) + '</span>').join('');
      document.getElementById('axAnaCompare').innerHTML =
        '<div class="ax-history-row"><span>This cycle (' + escapeHtml(fd(cur.from)) + '–' + escapeHtml(fd(cur.to)) + ')</span><span>Previous (' + escapeHtml(fd(prev.from)) + '–' + escapeHtml(fd(prev.to)) + ')</span></div>' +
        [['Present days', s.P, s2.P], ['Late days', s.late, s2.late], ['Comp-off earned', s.co, s2.co],
          ['Avg in-time', cur.derived.avgIn != null ? m2t(cur.derived.avgIn) : '—', prev.derived.avgIn != null ? m2t(prev.derived.avgIn) : '—'],
          ['Avg hours', cur.derived.avgH ? cur.derived.avgH.toFixed(1) : '0', prev.derived.avgH ? prev.derived.avgH.toFixed(1) : '0'],
          ['LOP days', s.lop.toFixed(1), s2.lop.toFixed(1)]]
          .map((r) => '<div class="ax-history-row"><span>' + escapeHtml(r[0]) + '</span><span>' + escapeHtml(String(r[1])) + ' vs ' + escapeHtml(String(r[2])) + '</span></div>').join('');
    } catch (err) { console.error('[AttendX] loadAnalytics failed', err); document.getElementById('axAnaComposition').innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  document.getElementById('axQaAnalytics').addEventListener('click', () => { openSheet('axAnalyticsSheet'); loadAnalytics(); });
  document.getElementById('axAnalyticsCloseBtn').addEventListener('click', () => closeSheet('axAnalyticsSheet'));

  // -- Holidays (read-only - the master is edited in WI's own console) --
  let axHolCache = [];
  let axHolYear = null;
  function renderHolidaysList() {
    const items = axHolCache.filter((h) => h.date.slice(0, 4) === axHolYear).sort((a, b) => a.date.localeCompare(b.date));
    document.getElementById('axHolList').innerHTML = items.length ? items.map((h) =>
      '<div class="ax-history-row"><span>' + escapeHtml(fd(h.date)) + ' · ' + escapeHtml(dowShort(h.date)) + '</span><span>' + escapeHtml(h.name) + '</span></div>'
    ).join('') : '<div class="wf-rem-empty">No holidays in ' + escapeHtml(axHolYear) + '</div>';
  }
  async function loadHolidays() {
    document.getElementById('axHolList').innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendx/holidays');
      const data = await res.json();
      if (!data.ok) { document.getElementById('axHolList').innerHTML = '<div class="wf-auto-err">Could not load.</div>'; return; }
      axHolCache = data.items || [];
      const thisYear = String(new Date().getFullYear());
      const years = Array.from(new Set(axHolCache.map((h) => h.date.slice(0, 4)).concat([thisYear]))).sort();
      axHolYear = years.includes(thisYear) ? thisYear : years[0];
      document.getElementById('axHolYearSeg').innerHTML = years.map((y) =>
        '<button type="button" class="' + (y === axHolYear ? 'on' : '') + '" data-ax-holy="' + y + '">' + y + '</button>'
      ).join('');
      document.querySelectorAll('[data-ax-holy]').forEach((btn) => btn.addEventListener('click', () => {
        axHolYear = btn.dataset.axHoly;
        document.querySelectorAll('[data-ax-holy]').forEach((b) => b.classList.toggle('on', b.dataset.axHoly === axHolYear));
        renderHolidaysList();
      }));
      renderHolidaysList();
    } catch (err) { console.error('[AttendX] loadHolidays failed', err); document.getElementById('axHolList').innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  document.getElementById('axQaHolidays').addEventListener('click', () => { openSheet('axHolidaysSheet'); loadHolidays(); });
  document.getElementById('axHolidaysCloseBtn').addEventListener('click', () => closeSheet('axHolidaysSheet'));

  // -- More (profile) - demo's own bottom-nav "More" (essMore). Shows what
  // GET /me already returns; the demo's extra fields (company/work
  // location/shift/approver/face status/DOJ) would need new endpoints not
  // built in this pass - see PROGRESS_REPORT.md's parity list. --
  async function loadMoreProfile() {
    const box = document.getElementById('axMoreKv');
    box.innerHTML = 'Loading…';
    try {
      const res = await fetch('/api/attendx/me');
      const data = await res.json();
      if (!data.ok) { box.innerHTML = '<span class="wf-auto-err">Could not load.</span>'; return; }
      box.innerHTML = '<div class="kv"><span>Employee ID</span><b>' + escapeHtml(data.empCode) + '</b>' +
        '<span>Name</span><b>' + escapeHtml(data.name) + '</b>' +
        '<span>Department</span><b>' + escapeHtml(data.department || '—') + '</b>' +
        '<span>Designation</span><b>' + escapeHtml(data.designation || '—') + '</b></div>';
    } catch (err) { console.error('[AttendX] loadMoreProfile failed', err); box.innerHTML = '<span class="wf-auto-err">Could not load.</span>'; }
  }
  // -- Bottom nav (demo's own BN.emp: Home / Attendance / [FAB] / Leave-WFH / More) --
  document.getElementById('axNavHomeBtn').addEventListener('click', () => {
    ['axAttendanceSheet', 'axCardSheet', 'axAnalyticsSheet', 'axHolidaysSheet', 'axMoreSheet', 'axApplySheet'].forEach(closeSheet);
  });
  document.getElementById('axNavAttendanceBtn').addEventListener('click', () => { openSheet('axAttendanceSheet'); loadAttendance(); });
  document.getElementById('axNavLeaveBtn').addEventListener('click', () => openApplySheet('PL'));
  document.getElementById('axNavMoreBtn').addEventListener('click', () => { openSheet('axMoreSheet'); loadMoreProfile(); });
  document.getElementById('axMoreCloseBtn').addEventListener('click', () => closeSheet('axMoreSheet'));
  document.getElementById('axMoreLogoutBtn').addEventListener('click', doLogout);

  // FINAL DEVICE RULE (2026-12, direct instruction) - a device HR just
  // reset (or any other revoked session) bounces here via attendx-demo.html's
  // s.onerror / demo-engine.js's own 401 redirect, both appending
  // ?reason=device-reset - shown in the SAME red error box the OTP flow
  // already uses (demo-style look, no new CSS).
  (function showDeviceResetMessageIfAny() {
    try {
      if (new URLSearchParams(location.search).get('reason') !== 'device-reset') return;
      const errEl = document.getElementById('axPhoneErr');
      if (!errEl) return;
      errEl.textContent = 'Your device was reset by HR. Please log in again.';
      errEl.classList.remove('hidden');
    } catch (err) { /* best-effort only */ }
  })();

  checkSession();

  // Test-only hook (same convention as attendance-payroll.js's own
  // window.__exposeDetectBestForTest / window.__detectBestFaceForTest) -
  // this whole file is one IIFE, so these pure helpers are otherwise
  // unreachable from outside for a direct unit check. No-op unless a test
  // harness explicitly opts in first.
  if (window.__exposeAttendxSecurityTestHooks) {
    window.__isMobileUAForTest = isMobileUA;
    window.__isVirtualCamForTest = isVirtualCam;
    window.__debugPunchAllowedForTest = debugPunchAllowed;
    // faceLoop() itself reads/writes the closure-scoped CAM variable above,
    // not window.CAM - a setter is needed so a test can seed it the same
    // way startPunch() does, then call the real faceLoop() directly (the
    // FACE_SECURITY.md #9 multi-face-in-frame reject added to it).
    window.__setAttendxCAMForTest = (c) => { CAM = c; };
    window.__attendxFaceLoopForTest = faceLoop;
  }
})();
