// AttendX Web Push PWA (2026-12, feature/push-notifications) - the ONE
// client-side module for the whole feature. Loaded AFTER demo-engine.js
// has already run once (see attendx-demo.html's own bootstrap <script>) -
// every demo-engine.js global this file reads (S, APP, ME, emp, go,
// setRole, render) or calls already exists by the time this file's own
// code runs; this file never redeclares or wraps any of them. It is
// called from exactly two tiny hooks added to demo-engine.js itself (see
// that file's own comments at the two call sites: the end of render(),
// and essMore()'s own #axPushMoreSlot placeholder) - everything else
// about what shows on screen and when lives entirely in THIS file.
//
// Feature-off posture: if GET /api/attendx/push/vapid-public-key ever
// comes back with enabled:false (VAPID env vars not configured on this
// deploy), every public function below becomes a silent no-op - no card,
// no toggle, no SW registration attempt. The app works completely
// normally either way.
(function () {
  'use strict';
  if (window.ApPush) return; // already loaded (e.g. a stray double-include) - never double-init

  const BASE = window.__APP_BASE__ || '';
  const DISMISS_KEY = 'ap_push_card_dismissed_at';
  const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, per direct instruction
  const SUBSCRIBED_KEY = 'ap_push_subscribed_v1';

  let serverInfo = null; // { enabled, publicKey, canSendTest } - fetched once, cached
  let serverInfoPromise = null;
  let swRegistration = null;
  let cardShowing = false;

  function supportsWebPush() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  async function fetchJson(url, options) {
    const res = await fetch(BASE + url, Object.assign({ credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } }, options));
    let data = {};
    try { data = await res.json(); } catch (err) { data = {}; }
    return { ok: res.ok, status: res.status, data };
  }

  async function getServerInfo() {
    if (serverInfo) return serverInfo;
    if (!serverInfoPromise) {
      serverInfoPromise = fetchJson('/api/attendx/push/vapid-public-key').then((r) => {
        serverInfo = r.ok ? r.data : { enabled: false, publicKey: null, canSendTest: false };
        return serverInfo;
      }).catch(() => { serverInfo = { enabled: false, publicKey: null, canSendTest: false }; return serverInfo; });
    }
    return serverInfoPromise;
  }

  async function ensureServiceWorker() {
    if (swRegistration) return swRegistration;
    if (!supportsWebPush()) return null;
    try {
      // Merged sw.js now serves app-shell caching + push handling together,
      // only at the templated /attendx-sw.js route (the raw, unsubstituted
      // /attendx-push-sw.js route no longer exists - see server.js). Calling
      // register() here with the SAME scriptURL/scope attendx.html already
      // registers at boot just returns that existing registration (no-op if
      // already registered, idempotent per the Service Worker spec).
      swRegistration = await navigator.serviceWorker.register(BASE + '/attendx-sw.js', { scope: BASE + '/attendx' });
      return swRegistration;
    } catch (err) {
      console.error('[attendx-push] service worker registration failed', err);
      return null;
    }
  }

  async function getExistingSubscription() {
    const reg = await ensureServiceWorker();
    if (!reg) return null;
    try { return await reg.pushManager.getSubscription(); } catch (err) { return null; }
  }

  function isSubscribedLocally() {
    try { return localStorage.getItem(SUBSCRIBED_KEY) === '1'; } catch (err) { return false; }
  }
  function setSubscribedLocally(v) {
    try { localStorage.setItem(SUBSCRIBED_KEY, v ? '1' : '0'); } catch (err) { /* ignore */ }
  }

  // ---------------- Subscribe flow ----------------
  // iOS Safari only supports Web Push once the page is installed to the
  // Home Screen (a hard platform constraint, not a polish choice) - shown
  // as a small guide sheet FIRST, never a silent failure, per direct
  // instruction.
  function showIosInstallGuide() {
    if (typeof openM !== 'function') return;
    openM('<h3 style="margin:0 0 10px;color:var(--navy)">Install AttendX first</h3>'
      + '<div class="note mb">On iPhone, notifications only work once AttendX is added to your Home Screen.</div>'
      + '<div class="sheetlist">'
      + '<a><i>↑</i><div>1. Tap the <b>Share</b> button in Safari</div></a>'
      + '<a><i>➕</i><div>2. Tap <b>Add to Home Screen</b></div></a>'
      + '<a><i>➡</i><div>3. Open AttendX from your Home Screen, then turn on notifications there</div></a>'
      + '</div>'
      + '<div class="row mt" style="justify-content:flex-end"><button class="btn sm" onclick="closeM()">Got it</button></div>');
  }

  async function doSubscribe() {
    const info = await getServerInfo();
    if (!info.enabled || !info.publicKey) return { ok: false, error: 'not-available' };
    if (isIOS() && !isStandalone()) { showIosInstallGuide(); return { ok: false, error: 'ios-not-installed' }; }
    if (!supportsWebPush()) return { ok: false, error: 'unsupported' };

    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') return { ok: false, error: 'permission-' + permission };

    const reg = await ensureServiceWorker();
    if (!reg) return { ok: false, error: 'sw-failed' };
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(info.publicKey) });
      } catch (err) {
        console.error('[attendx-push] subscribe failed', err);
        return { ok: false, error: 'subscribe-failed' };
      }
    }
    const raw = sub.toJSON ? sub.toJSON() : sub;
    const prefs = (typeof S !== 'undefined' && S.role === 'mgr') ? { newRequests: true, dailyTeamSummary: true } : { requestUpdates: true };
    const result = await fetchJson('/api/attendx/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint: raw.endpoint, keys: raw.keys, prefs })
    });
    if (result.ok && result.data && result.data.ok) {
      setSubscribedLocally(true);
      if (typeof toast === 'function') toast('Notifications turned on');
      if (typeof render === 'function') render();
      return { ok: true };
    }
    return { ok: false, error: 'server-rejected' };
  }

  async function doUnsubscribeDevice() {
    const sub = await getExistingSubscription();
    if (sub) {
      await fetchJson('/api/attendx/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      try { await sub.unsubscribe(); } catch (err) { /* ignore */ }
    }
    setSubscribedLocally(false);
    if (typeof render === 'function') render();
  }

  // ---------------- Home soft-prompt card (employee Home only) ----------------
  function dismissedRecently() {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at && (Date.now() - at) < DISMISS_COOLDOWN_MS;
    } catch (err) { return false; }
  }
  function dismissCard() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (err) { /* ignore */ }
    const el = document.getElementById('axPushSoftCard');
    if (el) el.remove();
    cardShowing = false;
  }
  async function turnOnFromCard() {
    const btn = document.getElementById('axPushCardBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Turning on…'; }
    const result = await doSubscribe();
    if (result.ok) { dismissCard(); return; }
    if (btn) { btn.disabled = false; btn.textContent = 'Turn on'; }
  }
  window.__apPushTurnOnFromCard = turnOnFromCard;
  window.__apPushDismissCard = dismissCard;

  async function maybeShowHomeCard() {
    if (typeof APP === 'undefined' || APP !== 'ess') return;
    if (typeof S === 'undefined' || S.role !== 'emp' || S.view !== 'dashboard') { cardShowing = false; return; }
    const viewEl = document.getElementById('view');
    if (!viewEl) return;
    const already = document.getElementById('axPushSoftCard');
    if (isSubscribedLocally() || (supportsWebPush() && Notification.permission === 'granted')) { if (already) already.remove(); cardShowing = false; return; }
    if (supportsWebPush() && Notification.permission === 'denied') { if (already) already.remove(); cardShowing = false; return; } // guidance lives in More instead, see renderMoreSlot
    if (dismissedRecently()) { if (already) already.remove(); cardShowing = false; return; }
    const info = await getServerInfo();
    if (!info.enabled) { if (already) already.remove(); return; }
    if (already) return; // already showing, nothing to rebuild
    const card = document.createElement('div');
    card.id = 'axPushSoftCard';
    card.className = 'card';
    card.style.margin = '10px 0';
    card.innerHTML = '<div style="display:flex;align-items:center;gap:10px;justify-content:space-between">'
      + '<div><b>Get alerts for approvals and updates</b></div>'
      + '</div>'
      + '<div class="row mt" style="justify-content:flex-end;gap:8px">'
      + '<button class="btn sm no" onclick="window.__apPushDismissCard()">Not now</button>'
      + '<button class="btn sm" id="axPushCardBtn" onclick="window.__apPushTurnOnFromCard()">Turn on</button>'
      + '</div>';
    viewEl.insertBefore(card, viewEl.firstChild);
    cardShowing = true;
  }

  // ---------------- More-sheet Notifications toggle (employee + manager,
  // per device - the Manager Panel's own copy of this toggle is
  // explicitly OUT OF SCOPE for that agent; this IS that toggle, per
  // direct instruction) ----------------
  async function togglePref(key, checked) {
    const sub = await getExistingSubscription();
    if (!sub) return;
    await fetchJson('/api/attendx/push/prefs', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint, prefs: { [key]: checked } }) }).catch(() => {});
  }
  window.__apPushTogglePref = function (key, el) { togglePref(key, el.checked); };
  window.__apPushTurnOnFromMore = async function () {
    const btn = document.getElementById('axPushMoreTurnOnBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Turning on…'; }
    await doSubscribe();
    if (typeof essMore === 'function') essMore(); // re-render the sheet with the real toggle state
  };
  window.__apPushSendTest = async function () {
    const btn = document.getElementById('axPushTestBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const result = await fetchJson('/api/attendx/push/test', { method: 'POST', body: '{}' });
    if (btn) { btn.disabled = false; btn.textContent = 'Send test notification'; }
    if (typeof toast === 'function') toast(result.ok && result.data.ok ? 'Test notification sent' : 'Could not send test notification');
  };

  async function renderMoreSlot() {
    const slot = document.getElementById('axPushMoreSlot');
    if (!slot) return;
    const info = await getServerInfo();
    if (!info.enabled) { slot.innerHTML = ''; return; }

    if (!supportsWebPush()) { slot.innerHTML = ''; return; } // unsupported browser - nothing useful to show

    if (supportsWebPush() && Notification.permission === 'denied') {
      slot.innerHTML = '<div class="ax-sec">Notifications</div><div class="note mb">Notifications: blocked — enable from phone settings.</div>';
      return;
    }

    const sub = await getExistingSubscription();
    if (!sub) {
      slot.innerHTML = '<div class="ax-sec">Notifications</div>'
        + '<div class="row mt" style="justify-content:space-between"><div class="muted">Get alerts for approvals and updates</div>'
        + '<button class="btn sm" id="axPushMoreTurnOnBtn" onclick="window.__apPushTurnOnFromMore()">Turn on</button></div>';
      return;
    }

    // There is no GET-by-endpoint route (prefs are write-only from the
    // client's own perspective) - the toggle UI optimistically shows the
    // DEFAULT prefs (matching apPushSqlService.DEFAULT_PREFS exactly) on
    // every render; a toggle flip still POSTs the real change immediately
    // (togglePref below), and the server's own stored row is always the
    // real authority an actual send reads from either way.
    const isMgr = typeof S !== 'undefined' && S.role === 'mgr';
    const rows = isMgr
      ? [['newRequests', 'New requests'], ['dailyTeamSummary', 'Daily team summary']]
      : [['requestUpdates', 'Request updates']];
    const defaults = { requestUpdates: true, newRequests: true, dailyTeamSummary: true };
    let html = '<div class="ax-sec">Notifications</div>';
    rows.forEach(([key, label]) => {
      const checked = defaults[key] ? 'checked' : '';
      html += '<div class="row mt" style="justify-content:space-between"><div class="muted">' + label + '</div>'
        + '<label class="switch"><input type="checkbox" ' + checked + ' onchange="window.__apPushTogglePref(\'' + key + '\',this)"></label></div>';
    });
    html += '<div class="row mt" style="justify-content:space-between"><button class="btn sm no" onclick="window.__apPushUnsubscribeDevice()">Turn off on this device</button></div>';
    if (info.canSendTest) {
      html += '<div class="row mt" style="justify-content:flex-end"><button class="btn sm" id="axPushTestBtn" onclick="window.__apPushSendTest()">Send test notification</button></div>';
    }
    slot.innerHTML = html;
  }
  window.__apPushUnsubscribeDevice = doUnsubscribeDevice;

  // ---------------- notificationclick relay target (postMessage from the
  // top-level /attendx page - see attendx-login.js's own flushPendingPushNavigate) ----------------
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'ap-push-navigate') return;
    try { navigateToPushScreen(data.screen, data.meta || {}); } catch (err) { console.error('[attendx-push] navigate failed', err); }
  });
  // Direct instruction's own acceptable interim fallback (the Manager
  // Panel agent's own real screen-switch API wasn't available to read
  // yet at the time this was written) - a plain, direct render into the
  // target view, never a custom transition animation of its own.
  function navigateToPushScreen(screen, meta) {
    if (typeof go !== 'function' || typeof S === 'undefined') return;
    switch (screen) {
      case 'manager-approvals':
        if (typeof setRole === 'function' && S.role !== 'mgr' && typeof hasMgr === 'function' && hasMgr(ME)) setRole('mgr');
        go('team');
        break;
      case 'manager-home':
        if (typeof setRole === 'function' && S.role !== 'mgr' && typeof hasMgr === 'function' && hasMgr(ME)) setRole('mgr');
        go('team');
        break;
      case 'my-requests':
        if (typeof setRole === 'function' && S.role !== 'emp') setRole('emp');
        // Owner review fix (2026-12): open the SPECIFIC decided request's
        // own detail sheet (demo-engine.js's own openPushRequestDetail,
        // added alongside this fix - reuses the My Requests list's own
        // per-request card rendering), not just the generic list. Falls
        // back to the old plain go('leave') if that function somehow
        // isn't loaded yet (defensive, same posture as every other
        // typeof-guarded call in this file).
        if (typeof openPushRequestDetail === 'function') openPushRequestDetail(meta);
        else go('leave');
        break;
      default:
        go('dashboard');
    }
  }

  // ---------------- The one hook demo-engine.js's render() calls ----------------
  function onRender() {
    maybeShowHomeCard().catch(() => {});
  }

  window.ApPush = { onRender, renderMoreSlot, doSubscribe, doUnsubscribeDevice };

  // Warm the SW registration + server info in the background as soon as
  // this file loads (not gated on the Home card ever showing) - so a tap
  // on "Turn on" (card or More) is never waiting on a cold registration.
  getServerInfo().then((info) => { if (info.enabled) ensureServiceWorker(); }).catch(() => {});

  // IMPORTANT: this file is loaded by a SEPARATE <script src> tag, AFTER
  // demo-engine.js's own bootstrap already called render() once (that
  // first call ran before window.ApPush even existed yet, so the hook
  // added to demo-engine.js's own render() was a guarded no-op for it -
  // see that file's own comment at the hook site). Nothing else
  // automatically calls render() again just because this file finished
  // loading - so the Home card would otherwise never appear until some
  // UNRELATED future render() happens to fire (a nav tap, a storage
  // event, etc.), which is wrong: the card must show on the FIRST real
  // Home view too. Running onRender() once, right here, covers exactly
  // that "I loaded after the page already rendered once" case.
  onRender();
})();
