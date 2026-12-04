// AttendX (handover §7) - the employee/manager app's own client logic:
// OTP login (+ one-time-code fallback), and the punch flow (camera +
// face-api.js on-device descriptor extraction + liveness + GPS). The
// live descriptor is sent to the server for matching - this page never
// holds or compares against the employee's own stored template; the
// server (faceTemplateService.verifyMatch) is the only place a real
// match decision is made (handover §6d - "the server re-checks").
(function () {
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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

  function showLogin() { document.getElementById('axLoginView').hidden = false; document.getElementById('axMainView').hidden = true; }
  function showMain() { document.getElementById('axLoginView').hidden = true; document.getElementById('axMainView').hidden = false; }

  async function checkSession() {
    try {
      const res = await fetch('/api/attendx/me');
      if (!res.ok) { showLogin(); return; }
      const data = await res.json();
      document.getElementById('axEmpName').textContent = data.name + (data.department ? ' · ' + data.department : '');
      showMain();
      await refreshPunchStatus();
      await refreshHistory();
    } catch (err) { showLogin(); }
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
  async function requestOtp(phone) {
    const errEl = document.getElementById('axPhoneErr');
    errEl.hidden = true;
    try {
      const res = await fetch('/api/attendx/auth/request-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) });
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not send code.'; errEl.hidden = false; return; }
      lastOtpPhone = phone;
      document.getElementById('axOtpSentNote').textContent = 'Code sent to ' + data.maskedPhone;
      document.getElementById('axLoginPhoneStep').hidden = true;
      document.getElementById('axLoginOtpStep').hidden = false;
      startResendCooldown();
    } catch (err) { errEl.textContent = 'Could not send code.'; errEl.hidden = false; }
  }
  document.getElementById('axRequestOtpBtn').addEventListener('click', () => {
    const phone = document.getElementById('axPhoneInput').value.trim();
    if (!phone) { const e = document.getElementById('axPhoneErr'); e.textContent = 'Enter your mobile number.'; e.hidden = false; return; }
    requestOtp(phone);
  });
  document.getElementById('axResendOtpBtn').addEventListener('click', () => { if (lastOtpPhone) requestOtp(lastOtpPhone); });
  document.getElementById('axVerifyOtpBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('axOtpErr');
    errEl.hidden = true;
    const code = document.getElementById('axOtpInput').value.trim();
    try {
      const res = await fetch('/api/attendx/auth/verify-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: lastOtpPhone, code, deviceId }) });
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not verify.'; errEl.hidden = false; return; }
      await checkSession();
    } catch (err) { errEl.textContent = 'Could not verify.'; errEl.hidden = false; }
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
    errEl.hidden = true;
    const code = document.getElementById('axOneTimeCodeInput').value.trim();
    try {
      const res = await fetch('/api/attendx/auth/verify-one-time-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, deviceId }) });
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Invalid code.'; errEl.hidden = false; return; }
      await checkSession();
    } catch (err) { errEl.textContent = 'Invalid code.'; errEl.hidden = false; }
  });
  document.getElementById('axLogoutBtn').addEventListener('click', async () => {
    try { await fetch('/api/attendx/auth/logout', { method: 'POST' }); } finally { location.reload(); }
  });

  // ---------------- Punch status / history ----------------
  async function refreshPunchStatus() {
    const res = await fetch('/api/attendx/punch/status');
    const data = await res.json();
    const btn = document.getElementById('axPunchBtn');
    const statusLine = document.getElementById('axPunchStatusLine');
    if (data.state && data.state.next === 'OUT') {
      btn.textContent = 'OUT'; btn.classList.add('ax-out');
      statusLine.textContent = 'Punched IN' + (data.state.openSince ? ' at ' + new Date(data.state.openSince).toLocaleTimeString() : '');
    } else {
      btn.textContent = 'IN'; btn.classList.remove('ax-out');
      statusLine.textContent = 'Not punched in yet';
    }
    btn.disabled = false;
  }
  function historyRowHtml(r) {
    const time = new Date(r.serverTs).toLocaleString();
    return '<div class="ax-history-row"><span class="ax-history-type ' + r.type.toLowerCase() + '">' + r.type + '</span>' +
      '<span>' + escapeHtml(r.site || r.mode || '') + '</span><span>' + time + '</span></div>';
  }
  async function refreshHistory() {
    const res = await fetch('/api/attendx/punch/history');
    const data = await res.json();
    const listEl = document.getElementById('axPunchHistoryList');
    if (!data.items || !data.items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No punches yet.</div>'; return; }
    listEl.innerHTML = data.items.map(historyRowHtml).join('');
  }

  // ---------------- Punch flow: camera + face-api.js + GPS ----------------
  const FACE_CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';
  let faceApiLoadPromise = null;
  function loadFaceApi() {
    if (faceApiLoadPromise) return faceApiLoadPromise;
    faceApiLoadPromise = new Promise((resolve) => {
      const go = async () => {
        try {
          const fa = window.faceapi;
          await Promise.all([
            fa.nets.tinyFaceDetector.loadFromUri(FACE_CDN + '/model'),
            fa.nets.faceLandmark68TinyNet.loadFromUri(FACE_CDN + '/model'),
            fa.nets.faceRecognitionNet.loadFromUri(FACE_CDN + '/model')
          ]);
          resolve(true);
        } catch (err) { faceApiLoadPromise = null; resolve(false); }
      };
      if (window.faceapi) { go(); return; }
      const script = document.createElement('script');
      script.src = FACE_CDN + '/dist/face-api.js';
      script.onload = go;
      script.onerror = () => { faceApiLoadPromise = null; resolve(false); };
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

  let punchState = null;
  let punchSubmitted = false;
  function stopPunchCamera() {
    if (punchState && punchState.stream) punchState.stream.getTracks().forEach((t) => t.stop());
    punchState = null;
    document.getElementById('axPunchModal').hidden = true;
  }
  document.getElementById('axPunchCancelBtn').addEventListener('click', stopPunchCamera);
  function setModalStatus(text) { document.getElementById('axPunchModalStatus').textContent = text; }

  function getGps() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
    });
  }

  async function submitPunch() {
    if (punchSubmitted || !punchState) return;
    punchSubmitted = true;
    punchState.loopActive = false;
    setModalStatus('Recording punch…');
    const body = {
      type: punchState.type,
      lat: punchState.gps.lat, lng: punchState.gps.lng, accuracyM: punchState.gps.accuracyM,
      faceDescriptor: punchState.descriptor, livenessPassed: true,
      clientTimestamp: Date.now()
    };
    const errEl = document.getElementById('axPunchErr');
    try {
      const res = await fetch('/api/attendx/punch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      stopPunchCamera();
      if (!data.ok) { errEl.textContent = data.error || 'Could not record punch.'; errEl.hidden = false; }
      else { errEl.hidden = true; }
    } catch (err) {
      stopPunchCamera();
      errEl.textContent = 'Could not record punch.'; errEl.hidden = false;
    }
    await refreshPunchStatus();
    await refreshHistory();
  }

  async function faceLoop() {
    if (!punchState || !punchState.loopActive) return;
    const video = document.getElementById('axPunchVideo');
    if (!video.videoWidth) { setTimeout(faceLoop, 100); return; }
    let result = null;
    try {
      result = await window.faceapi.detectSingleFace(video, new window.faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
        .withFaceLandmarks(true).withFaceDescriptor();
    } catch (err) { /* keep looping */ }
    if (!punchState || !punchState.loopActive) return;
    if (!result) { setModalStatus('Position your face in the frame'); setTimeout(faceLoop, 120); return; }
    const m = livenessMetrics(result.landmarks);
    const lv = punchState.liveness;
    lv.n++; lv.eMax = Math.max(lv.eMax, m.ear); lv.eMin = Math.min(lv.eMin, m.ear);
    lv.yMin = Math.min(lv.yMin, m.yaw); lv.yMax = Math.max(lv.yMax, m.yaw);
    if (!lv.ok && lv.n >= 3 && ((lv.eMax > 0 && lv.eMin < lv.eMax * 0.72) || (lv.yMax - lv.yMin) > 0.12)) lv.ok = true;
    punchState.descriptor = Array.from(result.descriptor);
    if (lv.ok) {
      if (punchState.gps) { submitPunch(); return; }
      setModalStatus('✓ Face verified · waiting for location…');
    } else {
      setModalStatus('Blink once or turn your head slightly');
    }
    setTimeout(faceLoop, 120);
  }

  async function startPunch(type) {
    punchSubmitted = false;
    document.getElementById('axPunchErr').hidden = true;
    document.getElementById('axPunchModal').hidden = false;
    setModalStatus('Loading face engine…');
    punchState = { stream: null, loopActive: true, type, gps: null, descriptor: null, liveness: { n: 0, eMax: 0, eMin: 1, yMin: 0, yMax: 0, ok: false } };
    getGps().then((gps) => { if (punchState) punchState.gps = gps; });
    const ok = await loadFaceApi();
    if (!punchState) return; // cancelled while loading
    if (!ok) { setModalStatus('Face engine could not load. Check your connection and try again.'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setModalStatus('Camera is not available in this browser.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } }, audio: false });
      if (!punchState) { stream.getTracks().forEach((t) => t.stop()); return; }
      punchState.stream = stream;
      document.getElementById('axPunchVideo').srcObject = stream;
      setModalStatus('Look straight at the camera');
      faceLoop();
    } catch (err) {
      setModalStatus('Camera permission denied or unavailable.');
    }
  }
  document.getElementById('axPunchBtn').addEventListener('click', () => {
    startPunch(document.getElementById('axPunchBtn').textContent.trim() === 'OUT' ? 'OUT' : 'IN');
  });

  // ---------------- Apply (leave / WFH / outdoor) ----------------
  function myRequestRowHtml(r) {
    const range = r.from === r.to ? r.from : (r.from + ' → ' + r.to);
    const label = r.kind === 'outdoor' ? 'Outdoor (' + escapeHtml(r.duty || '') + ')' : escapeHtml(r.type);
    return '<div class="ax-history-row"><span>' + label + '</span><span>' + escapeHtml(range) + '</span><span>' + escapeHtml(r.status) + '</span></div>';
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
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }

  function openApplySheet() { document.getElementById('axApplyErr').hidden = true; document.getElementById('axApplySheet').hidden = false; }
  function closeApplySheet() { document.getElementById('axApplySheet').hidden = true; }
  document.getElementById('axApplyBtn').addEventListener('click', openApplySheet);
  document.getElementById('axApplyCancelBtn').addEventListener('click', closeApplySheet);
  document.getElementById('axApplyTypeSelect').addEventListener('change', (e) => {
    document.getElementById('axApplyWorkPlanWrap').style.display = e.target.value === 'WFH' ? '' : 'none';
  });
  document.getElementById('axApplySubmitBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('axApplyErr');
    errEl.hidden = true;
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
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not submit.'; errEl.hidden = false; return; }
      closeApplySheet();
      await refreshMyRequests();
    } catch (err) { errEl.textContent = 'Could not submit.'; errEl.hidden = false; }
  });

  // ---------------- My payslip (own only - no empCode ever sent) ----------------
  document.getElementById('axPayslipLoadBtn').addEventListener('click', async () => {
    const box = document.getElementById('axPayslipBox');
    box.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendx/payslip');
      const data = await res.json();
      if (!data.ok) { box.innerHTML = '<div class="wf-auto-err">' + escapeHtml(data.error || 'Could not load.') + '</div>'; return; }
      const p = data.payslip;
      box.innerHTML = '<div class="ax-history-row"><span>Gross</span><span>₹' + p.gross + '</span></div>' +
        '<div class="ax-history-row"><span>Earned (Basic+Flexi)</span><span>₹' + p.earnedGross + '</span></div>' +
        '<div class="ax-history-row"><span>PF</span><span>₹' + p.pf + '</span></div>' +
        '<div class="ax-history-row"><span>ESIC</span><span>₹' + p.esicEe + '</span></div>' +
        '<div class="ax-history-row"><span>PT</span><span>₹' + p.pt + '</span></div>' +
        '<div class="ax-history-row"><span><strong>Net pay</strong></span><span><strong>₹' + p.netPay + '</strong></span></div>';
    } catch (err) { box.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  });

  const origCheckSession = checkSession;
  async function checkSessionAndRequests() {
    await origCheckSession();
    if (!document.getElementById('axMainView').hidden) await refreshMyRequests();
  }
  checkSessionAndRequests();
})();
