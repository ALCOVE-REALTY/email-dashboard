// AttendX PWA install prompt (2026-12, feature/ess-pwa-polish-2, item 6) -
// the Home-side half of the install-prompt feature. Loaded AFTER
// demo-engine.js (same pattern/loading order as push-client.js - see that
// file's own header comment), inside Home's own iframe document
// (src/views/attendx-demo.html). The actual `beforeinstallprompt` capture
// and the real .prompt() call live in the PARENT document instead (see
// public/js/attendx-login.js's own "Install prompt" section) - that event
// only ever fires on the TOP-LEVEL browsing context, never inside an
// iframe; this file only ever RELAYS a tap up to the parent via
// postMessage and is told the current availability/installed state the
// same way back.
//
// Deliberately independent of demo-engine.js's own internals: no new hook
// line was added to that file (unlike push-client.js's two small,
// patch-whitelisted additions) - this uses a MutationObserver on #view/
// #mc instead, so it needs zero changes to the protected "copy don't
// rebuild" engine file and carries zero demo-sync patch-whitelist risk.
(function () {
  'use strict';
  if (window.ApInstall) return; // already loaded - never double-init

  const DISMISS_KEY = 'ap_install_card_dismissed_at';
  const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, same cooldown convention as the push soft-card

  let androidAvailable = false; // the parent actually captured a real beforeinstallprompt
  let installed = isStandaloneDisplay();

  function isStandaloneDisplay() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  }
  function dismissedRecently() {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at && (Date.now() - at) < DISMISS_COOLDOWN_MS;
    } catch (err) { return false; }
  }
  function dismissCard() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (err) { /* ignore */ }
    const el = document.getElementById('axInstallSoftCard');
    if (el) el.remove();
  }
  window.__axInstallDismissCard = dismissCard;
  window.__axInstallTrigger = function (btnId) {
    const btn = btnId && document.getElementById(btnId);
    if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }
    try { window.parent.postMessage({ type: 'ax-install-trigger' }, window.location.origin); } catch (err) { /* ignore */ }
  };
  function showIosGuide() {
    if (typeof openM !== 'function') return;
    openM('<h3 style="margin:0 0 10px;color:var(--navy)">Install Alcove AttendX</h3>'
      + '<div class="note mb">iPhone/iPad does not offer an in-app install button - add it from Safari\'s own Share menu instead:</div>'
      + '<div class="sheetlist">'
      + '<a><i>↑</i><div>1. Tap the <b>Share</b> button in Safari</div></a>'
      + '<a><i>➕</i><div>2. Tap <b>Add to Home Screen</b></div></a>'
      + '<a><i>🏠</i><div>3. AttendX now opens full-screen, like any other app</div></a>'
      + '</div>'
      + '<div class="row mt" style="justify-content:flex-end"><button class="btn sm" onclick="closeM()">Got it</button></div>');
  }
  window.__axInstallShowIosGuide = showIosGuide;

  // ---------------- Home soft-prompt card (employee dashboard only, same
  // placement convention as push-client.js's own #axPushSoftCard) --------
  function maybeShowHomeCard() {
    if (typeof APP === 'undefined' || APP !== 'ess') return;
    if (typeof S === 'undefined' || S.role !== 'emp' || S.view !== 'dashboard') return;
    const viewEl = document.getElementById('view');
    if (!viewEl) return;
    const already = document.getElementById('axInstallSoftCard');
    const show = !installed && !dismissedRecently() && (androidAvailable || isIOS());
    if (!show) { if (already) already.remove(); return; }
    if (already) return; // already showing, nothing to rebuild
    const card = document.createElement('div');
    card.id = 'axInstallSoftCard';
    card.className = 'card';
    card.style.margin = '10px 0';
    const actionBtn = androidAvailable
      ? '<button class="btn sm" id="axInstallCardBtn" onclick="window.__axInstallTrigger(\'axInstallCardBtn\')">Install</button>'
      : '<button class="btn sm" id="axInstallCardBtn" onclick="window.__axInstallShowIosGuide()">How to install</button>';
    card.innerHTML = '<div style="display:flex;align-items:center;gap:10px;justify-content:space-between">'
      + '<div><b>Install Alcove AttendX</b><div class="muted" style="font-size:12px">Opens like an app - faster, full-screen, works offline</div></div>'
      + '</div>'
      + '<div class="row mt" style="justify-content:flex-end;gap:8px">'
      + '<button class="btn sm no" onclick="window.__axInstallDismissCard()">Not now</button>'
      + actionBtn
      + '</div>';
    viewEl.insertBefore(card, viewEl.firstChild);
  }

  // ---------------- More-sheet "Install app" entry - inserted right after
  // push-client.js's own #axPushMoreSlot placeholder (a stable, existing
  // anchor in essMore()'s real markup), via plain DOM insertion - no new
  // placeholder needed in demo-engine.js itself. ----------------
  function maybeRenderMoreEntry() {
    const slot = document.getElementById('axPushMoreSlot');
    if (!slot) return; // the More sheet isn't the currently-open modal
    if (document.getElementById('axInstallMoreRow')) return; // already inserted for this render
    if (installed) return; // nothing to offer once already installed
    const row = document.createElement('div');
    row.id = 'axInstallMoreRow';
    row.className = 'row mt';
    row.style.justifyContent = 'space-between';
    const actionBtn = androidAvailable
      ? '<button class="btn sm" id="axInstallMoreBtn" onclick="window.__axInstallTrigger(\'axInstallMoreBtn\')">Install app</button>'
      : '<button class="btn sm" onclick="window.__axInstallShowIosGuide()">Install app</button>';
    row.innerHTML = '<div class="muted">Opens like an app - faster, full-screen</div>' + actionBtn;
    slot.insertAdjacentElement('afterend', row);
  }

  // ---------------- Trigger - a MutationObserver on #view/#mc stands in
  // for "a render just happened" (demo-engine.js's own render()/openM()
  // always replace these elements' children wholesale), so this file
  // never needs its own hook line added to that protected file. --------
  function wire() {
    const viewEl = document.getElementById('view');
    if (viewEl) new MutationObserver(() => maybeShowHomeCard()).observe(viewEl, { childList: true });
    const mc = document.getElementById('mc');
    if (mc) new MutationObserver(() => maybeRenderMoreEntry()).observe(mc, { childList: true });
    maybeShowHomeCard(); // demo-engine.js's own bootstrap already rendered once before this file finished loading
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();

  // ---------------- State relay from the parent (see attendx-login.js's
  // own "Install prompt" section) ----------------
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    if (!event.data || event.data.type !== 'ax-install-available') return;
    androidAvailable = !!event.data.available;
    installed = !!event.data.installed || isStandaloneDisplay();
    maybeShowHomeCard();
    maybeRenderMoreEntry();
  });
  // Ask the parent for the current state right away - beforeinstallprompt
  // may already have fired (and been captured there) before THIS iframe
  // even finished loading.
  try { window.parent.postMessage({ type: 'ax-install-ask-state' }, window.location.origin); } catch (err) { /* ignore */ }

  window.ApInstall = { maybeShowHomeCard, maybeRenderMoreEntry };
})();
