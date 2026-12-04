// Attendance & Payroll (WI) - Phase 1 client logic: drawer visibility,
// hub tile gating by section-access permission, and the real Section
// Access admin page. A self-contained script (not grown into
// workforce.js, per handover rule 5) - exposes only the small set of
// window.__ap* globals workforce.js's own minimal hooks call into, same
// convention public/hrAssistant.js's window.__hrAssistant* globals use.
(function () {
  let apAccess = null; // last resolved GET /api/attendance/my-access result, or null (no access)

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function fetchAccess() {
    try {
      const res = await fetch('/api/attendance/my-access');
      if (!res.ok) { apAccess = null; return null; }
      const data = await res.json();
      apAccess = data;
      return data;
    } catch (err) { apAccess = null; return null; }
  }

  // ---------------- Drawer visibility ----------------
  function applyDrawerVisibility() {
    const btn = document.getElementById('apDrawerItem');
    if (btn) btn.hidden = !apAccess;
  }

  async function initDrawerAccess() {
    await fetchAccess();
    applyDrawerVisibility();
  }

  // ---------------- Hub ----------------
  const HUB_TILES = [
    { id: 'apOverviewTile', view: 'apOverview' },
    { id: 'apLeaveTile', view: 'apLeave' },
    { id: 'apWfhTile', view: 'apWfh' },
    { id: 'apOutdoorTile', view: 'apOutdoor' },
    { id: 'apHodsTile', view: 'apHods' },
    { id: 'apShiftsTile', view: 'apShifts' },
    { id: 'apLeaveAssignTile', view: 'apLeaveAssign' },
    { id: 'apLocationsTile', view: 'apLocations' },
    { id: 'apHolidaysTile', view: 'apHolidays' },
    { id: 'apPolicyTile', view: 'apPolicy' },
    { id: 'apPayrollTile', view: 'apPayroll' },
    { id: 'apReportsTile', view: 'apReports' },
    { id: 'apOrgTile', view: 'apOrg' },
    { id: 'apAuditTile', view: 'apAudit' },
    { id: 'apSectionAccessTile', view: 'apSectionAccess' }
  ];

  function renderHubAccessState() {
    const noAccessNote = document.getElementById('apHubNoAccess');
    const tilesWrap = document.getElementById('apHubTiles');
    if (!apAccess) {
      if (noAccessNote) noAccessNote.hidden = false;
      if (tilesWrap) tilesWrap.hidden = true;
      return;
    }
    if (noAccessNote) noAccessNote.hidden = true;
    if (tilesWrap) tilesWrap.hidden = false;
    const allowed = new Set(apAccess.allowedViews || []);
    HUB_TILES.forEach((t) => {
      const el = document.getElementById(t.id);
      if (el) el.hidden = !allowed.has(t.view);
    });
    applyDrawerVisibility();
  }

  async function loadHub(forceRefresh) {
    if (forceRefresh || !apAccess) await fetchAccess();
    renderHubAccessState();
  }

  document.addEventListener('click', (e) => {
    const tileBtn = e.target.closest('[data-ap-view]');
    if (!tileBtn || tileBtn.hidden) return;
    const target = tileBtn.dataset.apView;
    if (window.setView) window.setView(target, { resetHistory: false });
  });

  // ---------------- Section Access (Owner only) ----------------
  function sectionAccessRowHtml(item) {
    const name = item.name ? ' · ' + escapeHtml(item.name) : '';
    const state = item.active === false ? ' (inactive)' : '';
    return '<div class="wf-site-alias-chip" data-email="' + escapeHtml(item.email) + '" style="width:100%;justify-content:space-between">' +
      '<span>' + escapeHtml(item.email) + name + ' — ' + escapeHtml(item.permission) + state + '</span>' +
      '<button type="button" class="wf-site-alias-chip-delete" data-ap-remove-access="' + escapeHtml(item.email) + '" aria-label="Remove access">' +
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>' +
    '</div>';
  }

  function renderSectionAccessList(items) {
    const listEl = document.getElementById('apSectionAccessList');
    if (!listEl) return;
    if (!items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No one has been granted access yet.</div>'; return; }
    listEl.innerHTML = items.map(sectionAccessRowHtml).join('');
  }

  async function loadSectionAccess() {
    const listEl = document.getElementById('apSectionAccessList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/section-access');
      if (!res.ok) { listEl.innerHTML = '<div class="wf-auto-err">Could not load (owner only).</div>'; return; }
      const data = await res.json();
      renderSectionAccessList(data.items || []);
    } catch (err) {
      listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>';
    }
  }

  document.addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-ap-remove-access]');
    if (removeBtn) {
      const email = removeBtn.dataset.apRemoveAccess;
      if (!confirm('Remove Attendance & Payroll access for ' + email + '?')) return;
      fetch('/api/attendance/section-access/' + encodeURIComponent(email), { method: 'DELETE' })
        .then((res) => res.json())
        .then((result) => { if (result.ok) loadSectionAccess(); else alert(result.error || 'Could not remove.'); })
        .catch(() => alert('Could not remove.'));
      return;
    }
    if (!e.target.closest('#apSectionAccessAddBtn')) return;
    const emailInput = document.getElementById('apSectionAccessEmailInput');
    const nameInput = document.getElementById('apSectionAccessNameInput');
    const permissionSelect = document.getElementById('apSectionAccessPermissionSelect');
    const errEl = document.getElementById('apSectionAccessErr');
    if (errEl) errEl.hidden = true;
    fetch('/api/attendance/section-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailInput ? emailInput.value : '',
        name: nameInput ? nameInput.value : '',
        permission: permissionSelect ? permissionSelect.value : '',
        active: true
      })
    }).then((res) => res.json()).then((result) => {
      if (!result.ok) {
        if (errEl) { errEl.textContent = result.error || 'Could not save.'; errEl.hidden = false; }
        return;
      }
      if (emailInput) emailInput.value = '';
      if (nameInput) nameInput.value = '';
      if (permissionSelect) permissionSelect.value = '';
      loadSectionAccess();
    }).catch(() => { if (errEl) { errEl.textContent = 'Could not save.'; errEl.hidden = false; } });
  });

  window.__apInitDrawerAccess = initDrawerAccess;
  window.__apLoadHub = loadHub;
  window.__apLoadSectionAccess = loadSectionAccess;
})();
