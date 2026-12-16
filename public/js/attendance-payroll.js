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

  // ---------------- Shared tap -> spinner -> success/error (Task B,
  // 2026-12) ----------------
  // Reuses hrAssistant.js's own runButtonAction (window.__hrAssistantRunButtonAction,
  // loaded earlier in workforce.html's own script order - confirmed) instead
  // of a second, duplicate implementation - one shared helper for every
  // server-request button in this file, same tap -> spinner -> green check/
  // red error visual as the rest of the WI panel, via the SAME generic
  // .is-loading/.is-success/.is-error CSS already scoped (wi-theme.css) to
  // .wf-ai-action-btn/.wf-rem-add-btn - the exact classes this file's own
  // buttons already use, so no new CSS is needed. `opts.toastFn` lets each
  // call site keep reporting an error into its own existing inline `errEl`
  // (this file's established convention) instead of hrAssistant.js's own
  // toast popup. Falls back to a bare disable/enable (no spinner) only if
  // the shared helper somehow isn't loaded yet - never silently a no-op.
  function withBusy(btn, requestFn, onSuccess, opts) {
    opts = opts || {};
    if (window.__hrAssistantRunButtonAction) {
      return window.__hrAssistantRunButtonAction(btn, requestFn, onSuccess, opts);
    }
    if (!btn) return Promise.resolve();
    btn.disabled = true;
    return Promise.resolve(requestFn()).then(
      (result) => { btn.disabled = false; return onSuccess ? onSuccess(result) : undefined; },
      (err) => { btn.disabled = false; if (opts.toastFn) opts.toastFn((err && err.message) || 'Something went wrong.'); }
    );
  }
  function errElToast(errEl) {
    return (msg) => { if (errEl) { errEl.textContent = msg || 'Could not save.'; errEl.hidden = false; } };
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
    { id: 'apFacesTile', view: 'apFaces' },
    { id: 'apPolicyTile', view: 'apPolicy' },
    { id: 'apSalaryTile', view: 'apSalary' },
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
      withBusy(removeBtn, () => fetch('/api/attendance/section-access/' + encodeURIComponent(email), { method: 'DELETE' })
        .then((res) => res.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not remove.'); return result; }),
        () => loadSectionAccess(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
      return;
    }
    const addBtn = e.target.closest('#apSectionAccessAddBtn');
    if (!addBtn) return;
    const emailInput = document.getElementById('apSectionAccessEmailInput');
    const nameInput = document.getElementById('apSectionAccessNameInput');
    const permissionSelect = document.getElementById('apSectionAccessPermissionSelect');
    const errEl = document.getElementById('apSectionAccessErr');
    if (errEl) errEl.hidden = true;
    withBusy(addBtn, () => fetch('/api/attendance/section-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailInput ? emailInput.value : '',
        name: nameInput ? nameInput.value : '',
        permission: permissionSelect ? permissionSelect.value : '',
        active: true
      })
    }).then((res) => res.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => {
        if (emailInput) emailInput.value = '';
        if (nameInput) nameInput.value = '';
        if (permissionSelect) permissionSelect.value = '';
        loadSectionAccess();
      },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });

  // ---------------- Shared: employee picker (Phase 2) ----------------
  let employeesLiteCache = null;
  async function fetchEmployeesLite() {
    if (employeesLiteCache) return employeesLiteCache;
    try {
      const res = await fetch('/api/attendance/employees-lite');
      const data = await res.json();
      employeesLiteCache = data.items || [];
    } catch (err) { employeesLiteCache = []; }
    return employeesLiteCache;
  }
  function employeeOptionsHtml(employees, selectedId, placeholder) {
    return '<option value="">' + escapeHtml(placeholder || 'Select…') + '</option>' + employees.map((e) =>
      '<option value="' + escapeHtml(e.employeeId) + '"' + (e.employeeId === selectedId ? ' selected' : '') + '>' +
      escapeHtml(e.name) + ' (' + escapeHtml(e.employeeId) + ')' + (e.department ? ' — ' + escapeHtml(e.department) : '') + '</option>'
    ).join('');
  }

  // ---------------- Department HODs (employee-wise, 100% auto - 2026-12 redesign) ----------------
  // Read-only: HOD is derived live from Employee Data's own "HOD-1 ID"
  // column (a per-employee field, not a per-department one - a real
  // department can have more than one HOD here, by design) - see
  // hodService.js's own header for the full reasoning. No Edit/Assign/
  // Clear control exists any more; "Refresh now" force-reloads Employee
  // Data instead of waiting out its normal cache.
  function fmtSyncedAt(ms) {
    if (!ms) return 'never';
    return new Date(ms).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
  }
  async function loadHods(forceRefresh) {
    const listEl = document.getElementById('apHodsList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const [hodsRes, issuesRes, legacyRes] = await Promise.all([
        fetch('/api/attendance/hods' + (forceRefresh ? '?refresh=1' : '')).then((r) => r.json()),
        fetch('/api/attendance/hods/issues').then((r) => r.json()),
        fetch('/api/attendance/hods/legacy-overlays').then((r) => r.json())
      ]);
      renderHodsList(hodsRes.departments || [], hodsRes.lastSyncedAt, issuesRes.items || [], legacyRes.items || []);
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  function renderHodsList(depts, lastSyncedAt, issues, legacyOverlays) {
    const listEl = document.getElementById('apHodsList');
    const syncedLine = '<div class="wf-rem-empty" style="text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px">' +
      '<span>Source: Employee Data · Last synced ' + escapeHtml(fmtSyncedAt(lastSyncedAt)) + '</span>' +
      '<button type="button" class="plain ap-hods-refresh-btn">Refresh now</button></div>';
    if (!depts.length) { listEl.innerHTML = syncedLine + '<div class="wf-rem-empty">No departments found in Employee Data.</div>'; return; }
    const deptsHtml = depts.map((d) =>
      '<div class="ap-row">' +
        '<div class="ap-row-main">' + escapeHtml(d.name) + '<span class="muted" style="font-size:11.5px"> · ' + d.headcount + ' employee(s)' +
          (d.missingCount ? ' · <span class="c bad">' + d.missingCount + ' with no HOD</span>' : '') + '</span></div>' +
        (d.hods.length
          ? '<div class="wf-rem-empty" style="text-align:left">' + d.hods.map((h) => escapeHtml(h.name) + ' (' + escapeHtml(h.empCode) + ') · HOD for ' + h.teamSize).join('<br>') + '</div>'
          : '<div class="wf-rem-empty" style="text-align:left"><span class="c bad">HOD missing in Employee Data</span> - approvals fall back to HR</div>') +
      '</div>'
    ).join('');
    const issuesHtml = issues.length
      ? '<div class="ap-section-title" style="margin-top:14px">Data issues (Employee Data)</div><div class="wf-rem-empty" style="text-align:left">' +
        issues.map((i) => {
          if (i.type === 'self_hod') return escapeHtml(i.name) + ' (' + escapeHtml(i.empCode) + ') is listed as their own HOD.';
          if (i.type === 'hod_not_found') return escapeHtml(i.name) + ' (' + escapeHtml(i.empCode) + ')’s HOD-1 ID "' + escapeHtml(i.hodEmpCode) + '" does not match any active employee.';
          return escapeHtml(i.name) + ' (' + escapeHtml(i.empCode) + ', ' + escapeHtml(i.empCompany || '') + ') reports to ' + escapeHtml(i.hodName) + ' (' + escapeHtml(i.hodEmpCode) + '), who is in a different company (' + escapeHtml(i.hodCompany || '') + ').';
        }).map((t) => '<div>' + t + '</div>').join('') + '</div>'
      : '';
    const legacyHtml = legacyOverlays.length
      ? '<div class="ap-section-title" style="margin-top:14px">Legacy manual overlay data (no longer used)</div><div class="wf-rem-empty" style="text-align:left">' +
        legacyOverlays.map((o) => escapeHtml(o.name) + ': HOD ' + escapeHtml(o.hodEmpCode || '(none)') + ', manager access ' + (o.managerAccess ? 'on' : 'off')).join('<br>') + '</div>'
      : '';
    listEl.innerHTML = syncedLine + deptsHtml + issuesHtml + legacyHtml;
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('.ap-hods-refresh-btn')) loadHods(true);
  });

  // ---------------- Office Locations (Phase 2) ----------------
  let apLocationsCache = [];
  async function loadLocations() {
    const listEl = document.getElementById('apLocationsList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/office-locations');
      const data = await res.json();
      apLocationsCache = data.items || [];
      renderLocationsList();
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  function fmtLocationDistance(m) {
    return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
  }
  function renderLocationsList() {
    const listEl = document.getElementById('apLocationsList');
    if (!apLocationsCache.length) { listEl.innerHTML = '<div class="wf-rem-empty">No office locations added yet.</div>'; return; }
    listEl.innerHTML = apLocationsCache.map((loc) =>
      '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span>' + escapeHtml(loc.name) + ' — ' + fmtLocationDistance(Number(loc.radiusM) || 0) + '</span>' +
        '<span>' +
          '<a class="plain" href="https://maps.google.com/?q=' + encodeURIComponent(loc.lat) + ',' + encodeURIComponent(loc.lng) + '" target="_blank" rel="noopener" style="margin-right:6px">Map ↗</a>' +
          '<button type="button" class="plain" data-ap-edit-location="' + escapeHtml(loc.id) + '" style="margin-right:6px">Edit</button>' +
          '<button type="button" class="wf-site-alias-chip-delete" data-ap-delete-location="' + escapeHtml(loc.id) + '" aria-label="Delete">' +
            '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
          '</button>' +
        '</span>' +
      '</div>'
    ).join('');
  }
  function openLocationSheet(loc) {
    document.getElementById('apLocationSheetTitle').textContent = loc ? 'Edit office location' : 'Add office location';
    document.getElementById('apLocationIdInput').value = loc ? loc.id : '';
    document.getElementById('apLocationNameInput').value = loc ? loc.name : '';
    document.getElementById('apLocationLatInput').value = loc ? loc.lat : '';
    document.getElementById('apLocationLngInput').value = loc ? loc.lng : '';
    document.getElementById('apLocationRadiusInput').value = loc ? loc.radiusM : '';
    document.getElementById('apLocationRadiusUnitSelect').value = 'm';
    document.getElementById('apLocationSheetErr').hidden = true;
    const locSheetBackdrop = document.getElementById('apLocationSheetBackdrop');
    const locSheet = document.getElementById('apLocationSheet');
    locSheetBackdrop.hidden = false;
    locSheet.hidden = false;
    void locSheet.offsetHeight; // force reflow so the slide-up transition runs
    locSheetBackdrop.classList.add('open');
    locSheet.classList.add('open');
  }
  function closeLocationSheet() {
    const locSheetBackdrop = document.getElementById('apLocationSheetBackdrop');
    const locSheet = document.getElementById('apLocationSheet');
    locSheetBackdrop.classList.remove('open');
    locSheet.classList.remove('open');
    setTimeout(() => { locSheetBackdrop.hidden = true; locSheet.hidden = true; }, 320);
  }
  const apLocationAddBtn = document.getElementById('apLocationAddBtn');
  if (apLocationAddBtn) apLocationAddBtn.addEventListener('click', () => openLocationSheet(null));
  const apLocationSheetCloseBtn = document.getElementById('apLocationSheetCloseBtn');
  if (apLocationSheetCloseBtn) apLocationSheetCloseBtn.addEventListener('click', closeLocationSheet);
  const apLocationSheetCancelBtn = document.getElementById('apLocationSheetCancelBtn');
  if (apLocationSheetCancelBtn) apLocationSheetCancelBtn.addEventListener('click', closeLocationSheet);
  const apLocationSheetBackdrop = document.getElementById('apLocationSheetBackdrop');
  if (apLocationSheetBackdrop) apLocationSheetBackdrop.addEventListener('click', closeLocationSheet);
  const apLocationUseMyLocationBtn = document.getElementById('apLocationUseMyLocationBtn');
  if (apLocationUseMyLocationBtn) apLocationUseMyLocationBtn.addEventListener('click', () => {
    if (!navigator.geolocation) return;
    apLocationUseMyLocationBtn.disabled = true;
    navigator.geolocation.getCurrentPosition((pos) => {
      document.getElementById('apLocationLatInput').value = pos.coords.latitude.toFixed(6);
      document.getElementById('apLocationLngInput').value = pos.coords.longitude.toFixed(6);
      apLocationUseMyLocationBtn.disabled = false;
    }, () => { apLocationUseMyLocationBtn.disabled = false; }, { enableHighAccuracy: true, timeout: 15000 });
  });
  const apLocationRadiusUnitSelect = document.getElementById('apLocationRadiusUnitSelect');
  if (apLocationRadiusUnitSelect) apLocationRadiusUnitSelect.addEventListener('change', () => {
    const radiusInput = document.getElementById('apLocationRadiusInput');
    const current = Number(radiusInput.value);
    if (!Number.isFinite(current)) return;
    // Convert the DISPLAYED number between units (the saved value is
    // always metres, converted back out at save time) - same UX as the
    // demo's own setUnit(), so switching units never loses what was typed.
    radiusInput.value = apLocationRadiusUnitSelect.value === 'km' ? (current / 1000) : Math.round(current * 1000);
  });
  const apLocationSheetSaveBtn = document.getElementById('apLocationSheetSaveBtn');
  if (apLocationSheetSaveBtn) apLocationSheetSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apLocationSheetErr');
    errEl.hidden = true;
    const radiusTyped = Number(document.getElementById('apLocationRadiusInput').value);
    const radiusM = document.getElementById('apLocationRadiusUnitSelect').value === 'km' ? radiusTyped * 1000 : radiusTyped;
    const body = {
      id: document.getElementById('apLocationIdInput').value || undefined,
      name: document.getElementById('apLocationNameInput').value,
      lat: document.getElementById('apLocationLatInput').value,
      lng: document.getElementById('apLocationLngInput').value,
      radiusM: radiusM
    };
    withBusy(apLocationSheetSaveBtn, () => fetch('/api/attendance/office-locations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => { closeLocationSheet(); loadLocations(); },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  document.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-ap-edit-location]');
    if (editBtn) { openLocationSheet(apLocationsCache.find((l) => l.id === editBtn.dataset.apEditLocation)); return; }
    const delBtn = e.target.closest('[data-ap-delete-location]');
    if (delBtn) {
      if (!confirm('Delete this office location?')) return;
      withBusy(delBtn, () => fetch('/api/attendance/office-locations/' + encodeURIComponent(delBtn.dataset.apDeleteLocation), { method: 'DELETE' })
        .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not delete.'); return result; }),
        () => loadLocations(),
        { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
    }
  });

  // ---------------- Holidays - new ap_holidays store (Phase 2) ----------------
  async function loadHolidays() {
    const listEl = document.getElementById('apHolidaysList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/holidays');
      const data = await res.json();
      renderHolidaysList(data.items || []);
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  function renderHolidaysList(items) {
    const listEl = document.getElementById('apHolidaysList');
    if (!items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No holidays added yet.</div>'; return; }
    listEl.innerHTML = items.map((h) =>
      '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span>' + escapeHtml(h.date) + (h.name ? ' - ' + escapeHtml(h.name) : '') + ' <em>(' + escapeHtml(h.type) + ')</em></span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-ap-delete-holiday="' + escapeHtml(h.date) + '" aria-label="Delete">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
  }
  function openHolidaySheet() {
    document.getElementById('apHolidayDateInput').value = '';
    document.getElementById('apHolidayNameInput').value = '';
    document.getElementById('apHolidayTypeInput').value = 'National';
    document.getElementById('apHolidaySheetErr').hidden = true;
    const holSheetBackdrop = document.getElementById('apHolidaySheetBackdrop');
    const holSheet = document.getElementById('apHolidaySheet');
    holSheetBackdrop.hidden = false;
    holSheet.hidden = false;
    void holSheet.offsetHeight; // force reflow so the slide-up transition runs
    holSheetBackdrop.classList.add('open');
    holSheet.classList.add('open');
  }
  function closeHolidaySheet() {
    const holSheetBackdrop = document.getElementById('apHolidaySheetBackdrop');
    const holSheet = document.getElementById('apHolidaySheet');
    holSheetBackdrop.classList.remove('open');
    holSheet.classList.remove('open');
    setTimeout(() => { holSheetBackdrop.hidden = true; holSheet.hidden = true; }, 320);
  }
  const apHolidayAddBtn = document.getElementById('apHolidayAddBtn');
  if (apHolidayAddBtn) apHolidayAddBtn.addEventListener('click', openHolidaySheet);
  const apHolidaySheetCloseBtn = document.getElementById('apHolidaySheetCloseBtn');
  if (apHolidaySheetCloseBtn) apHolidaySheetCloseBtn.addEventListener('click', closeHolidaySheet);
  const apHolidaySheetCancelBtn = document.getElementById('apHolidaySheetCancelBtn');
  if (apHolidaySheetCancelBtn) apHolidaySheetCancelBtn.addEventListener('click', closeHolidaySheet);
  const apHolidaySheetBackdrop = document.getElementById('apHolidaySheetBackdrop');
  if (apHolidaySheetBackdrop) apHolidaySheetBackdrop.addEventListener('click', closeHolidaySheet);
  const apHolidaySheetSaveBtn = document.getElementById('apHolidaySheetSaveBtn');
  if (apHolidaySheetSaveBtn) apHolidaySheetSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apHolidaySheetErr');
    errEl.hidden = true;
    const body = {
      date: document.getElementById('apHolidayDateInput').value,
      name: document.getElementById('apHolidayNameInput').value,
      type: document.getElementById('apHolidayTypeInput').value
    };
    withBusy(apHolidaySheetSaveBtn, () => fetch('/api/attendance/holidays', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => { closeHolidaySheet(); loadHolidays(); },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  document.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-ap-delete-holiday]');
    if (!delBtn) return;
    if (!confirm('Delete this holiday?')) return;
    withBusy(delBtn, () => fetch('/api/attendance/holidays/' + encodeURIComponent(delBtn.dataset.apDeleteHoliday), { method: 'DELETE' })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not delete.'); return result; }),
      () => loadHolidays(),
      { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });

  // ---------------- Leave Assignment (Phase 2) ----------------
  async function loadLeaveAssign() {
    const empSelect = document.getElementById('apLeaveLedgerEmpSelect');
    if (!empSelect) return;
    const employees = await fetchEmployeesLite();
    empSelect.innerHTML = employeeOptionsHtml(employees, null);
    await refreshLeaveLedgerList();
  }
  async function refreshLeaveLedgerList() {
    const listEl = document.getElementById('apLeaveLedgerList');
    const empCode = document.getElementById('apLeaveLedgerEmpSelect').value;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    const compOffLine = document.getElementById('apCompOffLine');
    try {
      const url = '/api/attendance/leave-ledger' + (empCode ? '?empCode=' + encodeURIComponent(empCode) : '');
      const res = await fetch(url);
      const data = await res.json();
      renderLeaveLedgerList(data.items || []);
      const balancesLine = document.getElementById('apLeaveBalancesLine');
      if (empCode) {
        const balRes = await fetch('/api/attendance/leave-balances/' + encodeURIComponent(empCode));
        const balData = await balRes.json();
        const b = balData.balances || {};
        balancesLine.textContent = 'PL: ' + (b.PL || 0) + ' · ML: ' + (b.ML || 0) + ' · BL: ' + (b.BL || 0);
        const coRes = await fetch('/api/attendance/comp-off/' + encodeURIComponent(empCode));
        const coData = await coRes.json();
        const l = coData.ledger || {};
        compOffLine.textContent = 'Available: ' + (l.avail || 0) + ' · Lapsed: ' + (l.lapsed || 0) + ' · Earned (last 90 days): ' + (l.earned || 0);
        renderCompOffCreditsList(l.credits || [], empCode);
      } else {
        balancesLine.textContent = 'Pick an employee above to see their balance.';
        compOffLine.textContent = 'Pick an employee above to see their Comp-off register.';
        renderCompOffCreditsList([]);
      }
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  function fmtApDate(ds) {
    if (!ds) return '';
    const d = new Date(ds + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return ds;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function renderCompOffCreditsList(credits, empCode) {
    const listEl = document.getElementById('apCompOffList');
    if (!listEl) return;
    if (!credits.length) { listEl.innerHTML = '<div class="wf-rem-empty">No comp-off credits yet.</div>'; return; }
    listEl.innerHTML = credits.slice().sort((a, b) => b.date.localeCompare(a.date)).map((c) => {
      const approval = c.st === 'Approved'
        ? 'Approved' + (c.by ? ' · ' + escapeHtml(c.by) : '') + (c.on ? ' · ' + escapeHtml(fmtApDate(c.on)) : '')
        : c.st === 'Rejected' ? 'Rejected' + (c.by ? ' · ' + escapeHtml(c.by) : '')
        : 'With HOD';
      // GAP FIX (direct instruction, 2026-12, Console Phase 2 write-hook
      // "coAct") - the HOD decide action on a Pending worked-hours/OT
      // credit; a credit has no id of its own, so empCode+date (both
      // already known here) identify it, matching
      // coLedgerService.decideCoCredit's own (empCode, date, decision)
      // signature exactly.
      const actions = c.st === 'Pending' && empCode
        ? '<button type="button" class="plain" data-ap-decide-co="' + escapeHtml(empCode) + '|' + escapeHtml(c.date) + '" data-ap-decision="Approved" style="margin-left:8px">Approve</button>' +
          '<button type="button" class="plain" data-ap-decide-co="' + escapeHtml(empCode) + '|' + escapeHtml(c.date) + '" data-ap-decision="Rejected">Reject</button>'
        : '';
      return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span>' + escapeHtml(fmtApDate(c.date)) + ' · ' + c.days + ' day(s)' + (c.why ? ' — ' + escapeHtml(c.why) : '') + '</span>' +
        '<span class="muted" style="font-size:11.5px">' + approval + actions + '</span>' +
      '</div>';
    }).join('');
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ap-decide-co]');
    if (!btn) return;
    const [empCode, date] = btn.dataset.apDecideCo.split('|');
    withBusy(btn, () => fetch('/api/attendance/comp-off/' + encodeURIComponent(empCode) + '/' + encodeURIComponent(date) + '/decide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: btn.dataset.apDecision })
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => refreshLeaveLedgerList(),
      { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });
  function renderLeaveLedgerList(items) {
    const listEl = document.getElementById('apLeaveLedgerList');
    if (!items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No ledger entries yet.</div>'; return; }
    listEl.innerHTML = items.map((r) =>
      '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span>' + escapeHtml(r.empName || r.empCode) + ' · ' + escapeHtml(r.type) + ' ' + (r.days > 0 ? '+' : '') + r.days + (r.remark ? ' — ' + escapeHtml(r.remark) : '') + '</span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-ap-delete-ledger="' + escapeHtml(r.id) + '" aria-label="Delete">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
  }
  const apLeaveLedgerEmpSelect = document.getElementById('apLeaveLedgerEmpSelect');
  if (apLeaveLedgerEmpSelect) apLeaveLedgerEmpSelect.addEventListener('change', refreshLeaveLedgerList);
  const apLeaveLedgerSaveBtn = document.getElementById('apLeaveLedgerSaveBtn');
  if (apLeaveLedgerSaveBtn) apLeaveLedgerSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apLeaveLedgerErr');
    errEl.hidden = true;
    const body = {
      empCode: document.getElementById('apLeaveLedgerEmpSelect').value,
      type: document.getElementById('apLeaveLedgerTypeSelect').value,
      days: document.getElementById('apLeaveLedgerDaysInput').value,
      remark: document.getElementById('apLeaveLedgerRemarkInput').value
    };
    withBusy(apLeaveLedgerSaveBtn, () => fetch('/api/attendance/leave-ledger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => {
        document.getElementById('apLeaveLedgerDaysInput').value = '';
        document.getElementById('apLeaveLedgerRemarkInput').value = '';
        refreshLeaveLedgerList();
      },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  document.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-ap-delete-ledger]');
    if (!delBtn) return;
    if (!confirm('Delete this ledger entry?')) return;
    withBusy(delBtn, () => fetch('/api/attendance/leave-ledger/' + encodeURIComponent(delBtn.dataset.apDeleteLedger), { method: 'DELETE' })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not delete.'); return result; }),
      () => refreshLeaveLedgerList(),
      { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });

  // ---------------- Shift Rules (Phase 2) ----------------
  let apShiftsData = null;
  let apShiftsCycleView = 'current';

  async function loadShifts() {
    try {
      const [data, versionsRes, employees, deptRes] = await Promise.all([
        fetch('/api/attendance/shift-rules?view=' + apShiftsCycleView).then((r) => r.json()),
        fetch('/api/attendance/shift-rules/versions').then((r) => r.json()),
        fetchEmployeesLite(),
        fetch('/api/attendance/departments').then((r) => r.json())
      ]);
      apShiftsData = data;
      renderShiftsEffectiveLine();
      renderShiftsList();
      renderPoliciesList();
      populateAssignmentSelects(employees, deptRes.items || []);
      renderShiftVersionsList(versionsRes.items || []);
    } catch (err) {
      const listEl = document.getElementById('apShiftsList');
      if (listEl) listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>';
    }
  }
  function renderShiftsEffectiveLine() {
    const el = document.getElementById('apShiftsEffectiveLine');
    if (!el || !apShiftsData) return;
    el.textContent = 'Effective from ' + apShiftsData.effectiveFrom +
      (apShiftsCycleView === 'next' && !apShiftsData.hasNext ? ' (no changes scheduled yet - saving here creates one)' : '');
  }
  function renderShiftsList() {
    const listEl = document.getElementById('apShiftsList');
    const codes = Object.keys(apShiftsData.shifts).sort();
    if (!codes.length) { listEl.innerHTML = '<div class="wf-rem-empty">No shifts yet.</div>'; return; }
    listEl.innerHTML = codes.map((code) => {
      const sh = apShiftsData.shifts[code];
      const timing = sh.off ? 'Weekly off / Comp-off' : (sh.s + '–' + sh.e + ' · full ' + sh.req + 'h / half ' + sh.half + 'h');
      return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span><strong>' + escapeHtml(code) + '</strong> — ' + escapeHtml(sh.name) + ' · ' + escapeHtml(timing) + '</span>' +
        '<span><button type="button" class="plain" data-ap-edit-shift="' + escapeHtml(code) + '" style="margin-right:6px">Edit</button>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-ap-delete-shift="' + escapeHtml(code) + '" aria-label="Delete">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></span>' +
      '</div>';
    }).join('');
  }
  function renderPoliciesList() {
    const listEl = document.getElementById('apPoliciesList');
    const codes = Object.keys(apShiftsData.policies).sort();
    if (!codes.length) { listEl.innerHTML = '<div class="wf-rem-empty">No policies yet.</div>'; return; }
    listEl.innerHTML = codes.map((code) => {
      const g = apShiftsData.policies[code];
      return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between;flex-wrap:wrap">' +
        '<span><strong>' + escapeHtml(code) + '</strong> — ' + escapeHtml(g.name) + ' · roster ' + g.days.join('/') +
          '<br><small class="wf-muted">Multiple punches · first IN & last OUT counted</small></span>' +
        '<span><button type="button" class="plain" data-ap-edit-policy="' + escapeHtml(code) + '" style="margin-right:6px">Edit</button>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-ap-delete-policy="' + escapeHtml(code) + '" aria-label="Delete">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></span>' +
      '</div>';
    }).join('');
  }
  function renderShiftVersionsList(versions) {
    const listEl = document.getElementById('apShiftVersionsList');
    if (!versions.length) { listEl.innerHTML = '<div class="wf-rem-empty">No versions yet.</div>'; return; }
    listEl.innerHTML = versions.slice().reverse().map((v) =>
      '<div class="wf-site-alias-chip" style="width:100%"><span>From ' + escapeHtml(v.from) + ' · by ' + escapeHtml(v.changedBy || 'System') + ' · ' + new Date(v.changedAt).toLocaleString() + '</span></div>'
    ).join('');
  }
  function populateAssignmentSelects(employees, depts) {
    document.getElementById('apAssignEmpSelect').innerHTML = employeeOptionsHtml(employees, null);
    const policyCodes = Object.keys(apShiftsData.policies).sort();
    const policyOptions = '<option value="">(none)</option>' + policyCodes.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + ' - ' + escapeHtml(apShiftsData.policies[c].name) + '</option>').join('');
    document.getElementById('apAssignPolicySelect').innerHTML = policyOptions;
    document.getElementById('apBulkPolicySelect').innerHTML = '<option value="">Select…</option>' + policyCodes.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + ' - ' + escapeHtml(apShiftsData.policies[c].name) + '</option>').join('');
    const shiftCodes = Object.keys(apShiftsData.shifts).sort();
    document.getElementById('apAssignShiftOverrideSelect').innerHTML = '<option value="">(none)</option>' + shiftCodes.map((c) => '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>').join('');
    document.getElementById('apBulkDeptSelect').innerHTML = '<option value="">Select…</option>' + (depts || []).map((d) => '<option value="' + escapeHtml(d.name) + '">' + escapeHtml(d.name) + '</option>').join('');
  }
  function populateEffFromSelect(id) {
    const sel = document.getElementById(id);
    sel.innerHTML =
      '<option value="' + apShiftsData.currentCycleStart + '">This pay cycle (' + apShiftsData.currentCycleStart + ')</option>' +
      '<option value="' + apShiftsData.nextCycleStart + '">Next pay cycle (' + apShiftsData.nextCycleStart + ')</option>';
    sel.value = apShiftsCycleView === 'next' ? apShiftsData.nextCycleStart : apShiftsData.currentCycleStart;
  }

  function toggleShiftWorkFields() {
    document.getElementById('apShiftWorkFields').style.display = document.getElementById('apShiftTypeSelect').value === 'off' ? 'none' : 'flex';
  }
  const apShiftTypeSelect = document.getElementById('apShiftTypeSelect');
  if (apShiftTypeSelect) apShiftTypeSelect.addEventListener('change', toggleShiftWorkFields);

  function openShiftSheet(code) {
    const sh = code ? apShiftsData.shifts[code] : null;
    document.getElementById('apShiftSheetTitle').textContent = code ? 'Edit shift' : 'Add shift';
    document.getElementById('apShiftIsNewInput').value = code ? '' : '1';
    const codeInput = document.getElementById('apShiftCodeInput');
    codeInput.value = code || '';
    codeInput.disabled = Boolean(code);
    document.getElementById('apShiftNameInput').value = sh ? sh.name : '';
    document.getElementById('apShiftTypeSelect').value = sh && sh.off ? 'off' : 'work';
    document.getElementById('apShiftStartInput').value = (sh && sh.s) || '';
    document.getElementById('apShiftEndInput').value = (sh && sh.e) || '';
    document.getElementById('apShiftReqInput').value = sh ? (sh.req || '') : '';
    document.getElementById('apShiftHalfInput').value = sh ? (sh.half || '') : '';
    document.getElementById('apShiftMaxInInput').value = (sh && sh.maxIn) || '';
    document.getElementById('apShiftGraceMinInput').value = sh ? (sh.graceMin || 0) : 0;
    document.getElementById('apShiftGraceDaysInput').value = sh ? (sh.graceDays || 0) : 0;
    document.getElementById('apShiftLateActSelect').value = sh ? (sh.lateAct || 'HD') : 'HD';
    toggleShiftWorkFields();
    populateEffFromSelect('apShiftEffFromSelect');
    document.getElementById('apShiftSheetErr').hidden = true;
    const shSheetBackdrop = document.getElementById('apShiftSheetBackdrop');
    const shSheet = document.getElementById('apShiftSheet');
    shSheetBackdrop.hidden = false;
    shSheet.hidden = false;
    void shSheet.offsetHeight; // force reflow so the slide-up transition runs
    shSheetBackdrop.classList.add('open');
    shSheet.classList.add('open');
  }
  function closeShiftSheet() {
    const shSheetBackdrop = document.getElementById('apShiftSheetBackdrop');
    const shSheet = document.getElementById('apShiftSheet');
    shSheetBackdrop.classList.remove('open');
    shSheet.classList.remove('open');
    setTimeout(() => { shSheetBackdrop.hidden = true; shSheet.hidden = true; }, 320);
  }
  const apShiftAddBtn = document.getElementById('apShiftAddBtn');
  if (apShiftAddBtn) apShiftAddBtn.addEventListener('click', () => openShiftSheet(null));
  const apShiftSheetCloseBtn = document.getElementById('apShiftSheetCloseBtn');
  if (apShiftSheetCloseBtn) apShiftSheetCloseBtn.addEventListener('click', closeShiftSheet);
  const apShiftSheetCancelBtn = document.getElementById('apShiftSheetCancelBtn');
  if (apShiftSheetCancelBtn) apShiftSheetCancelBtn.addEventListener('click', closeShiftSheet);
  const apShiftSheetBackdrop = document.getElementById('apShiftSheetBackdrop');
  if (apShiftSheetBackdrop) apShiftSheetBackdrop.addEventListener('click', closeShiftSheet);
  const apShiftSheetSaveBtn = document.getElementById('apShiftSheetSaveBtn');
  if (apShiftSheetSaveBtn) apShiftSheetSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apShiftSheetErr');
    errEl.hidden = true;
    const body = {
      effectiveFrom: document.getElementById('apShiftEffFromSelect').value,
      isNew: document.getElementById('apShiftIsNewInput').value === '1',
      off: document.getElementById('apShiftTypeSelect').value === 'off',
      code: document.getElementById('apShiftCodeInput').value,
      name: document.getElementById('apShiftNameInput').value,
      s: document.getElementById('apShiftStartInput').value,
      e: document.getElementById('apShiftEndInput').value,
      req: document.getElementById('apShiftReqInput').value,
      half: document.getElementById('apShiftHalfInput').value,
      maxIn: document.getElementById('apShiftMaxInInput').value,
      graceMin: document.getElementById('apShiftGraceMinInput').value,
      graceDays: document.getElementById('apShiftGraceDaysInput').value,
      lateAct: document.getElementById('apShiftLateActSelect').value
    };
    withBusy(apShiftSheetSaveBtn, () => fetch('/api/attendance/shift-rules/shifts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => { closeShiftSheet(); loadShifts(); },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });

  function openPolicySheet(code) {
    const g = code ? apShiftsData.policies[code] : null;
    document.getElementById('apPolicySheetTitle').textContent = code ? 'Edit policy' : 'Add policy';
    document.getElementById('apPolicyIsNewInput').value = code ? '' : '1';
    const codeInput = document.getElementById('apPolicyCodeInput');
    codeInput.value = code || '';
    codeInput.disabled = Boolean(code);
    document.getElementById('apPolicyNameInput').value = g ? g.name : '';
    const shiftCodes = Object.keys(apShiftsData.shifts).sort();
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    document.getElementById('apPolicyRosterRow').innerHTML = dayLabels.map((lbl, i) => {
      const current = g ? g.days[i] : shiftCodes[0];
      return '<label class="wf-rem-field"><span>' + lbl + '</span><select class="ap-roster-day-select">' +
        shiftCodes.map((c) => '<option value="' + escapeHtml(c) + '"' + (c === current ? ' selected' : '') + '>' + escapeHtml(c) + '</option>').join('') +
        '</select></label>';
    }).join('');
    document.getElementById('apPolicyPxLopSelect').value = g ? String(g.pxLop) : '1';
    document.getElementById('apPolicyLatePerInput').value = g ? (g.latePer || 0) : 0;
    document.getElementById('apPolicyOtCoInput').checked = g ? Boolean(g.otCO) : false;
    document.getElementById('apPolicyOtHalfInput').value = g ? (g.otHalf || 5) : 5;
    document.getElementById('apPolicyOtFullInput').value = g ? (g.otFull || 10) : 10;
    document.getElementById('apPolicyOffHalfInput').value = g ? (g.offHalf || 4.5) : 4.5;
    document.getElementById('apPolicyOffFullInput').value = g ? (g.offFull || 8.5) : 8.5;
    const coValid = g ? g.coValid : 'month';
    if (coValid === 'month' || coValid === 'cycle') {
      document.getElementById('apPolicyCoValidSelect').value = coValid;
      document.getElementById('apPolicyCoValidDaysWrap').style.display = 'none';
    } else {
      document.getElementById('apPolicyCoValidSelect').value = 'days';
      document.getElementById('apPolicyCoValidDaysWrap').style.display = '';
      document.getElementById('apPolicyCoValidDaysInput').value = coValid || 30;
    }
    document.getElementById('apPolicyCoAutoAdjInput').checked = g ? Boolean(g.coAutoAdj) : false;
    populateEffFromSelect('apPolicyEffFromSelect');
    document.getElementById('apPolicySheetErr').hidden = true;
    const polSheetBackdrop = document.getElementById('apPolicySheetBackdrop');
    const polSheet = document.getElementById('apPolicySheet');
    polSheetBackdrop.hidden = false;
    polSheet.hidden = false;
    void polSheet.offsetHeight; // force reflow so the slide-up transition runs
    polSheetBackdrop.classList.add('open');
    polSheet.classList.add('open');
  }
  function closePolicySheet() {
    const polSheetBackdrop = document.getElementById('apPolicySheetBackdrop');
    const polSheet = document.getElementById('apPolicySheet');
    polSheetBackdrop.classList.remove('open');
    polSheet.classList.remove('open');
    setTimeout(() => { polSheetBackdrop.hidden = true; polSheet.hidden = true; }, 320);
  }
  const apPolicyAddBtn = document.getElementById('apPolicyAddBtn');
  if (apPolicyAddBtn) apPolicyAddBtn.addEventListener('click', () => openPolicySheet(null));
  const apPolicySheetCloseBtn = document.getElementById('apPolicySheetCloseBtn');
  if (apPolicySheetCloseBtn) apPolicySheetCloseBtn.addEventListener('click', closePolicySheet);
  const apPolicySheetCancelBtn = document.getElementById('apPolicySheetCancelBtn');
  if (apPolicySheetCancelBtn) apPolicySheetCancelBtn.addEventListener('click', closePolicySheet);
  const apPolicySheetBackdrop = document.getElementById('apPolicySheetBackdrop');
  if (apPolicySheetBackdrop) apPolicySheetBackdrop.addEventListener('click', closePolicySheet);
  const apPolicyCoValidSelect = document.getElementById('apPolicyCoValidSelect');
  if (apPolicyCoValidSelect) apPolicyCoValidSelect.addEventListener('change', (e) => {
    document.getElementById('apPolicyCoValidDaysWrap').style.display = e.target.value === 'days' ? '' : 'none';
  });
  const apPolicySheetSaveBtn = document.getElementById('apPolicySheetSaveBtn');
  if (apPolicySheetSaveBtn) apPolicySheetSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apPolicySheetErr');
    errEl.hidden = true;
    const days = Array.from(document.querySelectorAll('#apPolicyRosterRow .ap-roster-day-select')).map((s) => s.value);
    const coValidSel = document.getElementById('apPolicyCoValidSelect').value;
    const coValid = coValidSel === 'days' ? document.getElementById('apPolicyCoValidDaysInput').value : coValidSel;
    const body = {
      effectiveFrom: document.getElementById('apPolicyEffFromSelect').value,
      isNew: document.getElementById('apPolicyIsNewInput').value === '1',
      code: document.getElementById('apPolicyCodeInput').value,
      name: document.getElementById('apPolicyNameInput').value,
      days,
      pxLop: document.getElementById('apPolicyPxLopSelect').value,
      latePer: document.getElementById('apPolicyLatePerInput').value,
      otCO: document.getElementById('apPolicyOtCoInput').checked,
      otHalf: document.getElementById('apPolicyOtHalfInput').value,
      otFull: document.getElementById('apPolicyOtFullInput').value,
      offHalf: document.getElementById('apPolicyOffHalfInput').value,
      offFull: document.getElementById('apPolicyOffFullInput').value,
      coValid,
      coAutoAdj: document.getElementById('apPolicyCoAutoAdjInput').checked
    };
    withBusy(apPolicySheetSaveBtn, () => fetch('/api/attendance/shift-rules/policies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => { closePolicySheet(); loadShifts(); },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });

  const apAssignSaveBtn = document.getElementById('apAssignSaveBtn');
  if (apAssignSaveBtn) apAssignSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apAssignErr');
    errEl.hidden = true;
    const body = {
      effectiveFrom: apShiftsData.effectiveFrom,
      empCode: document.getElementById('apAssignEmpSelect').value,
      policyCode: document.getElementById('apAssignPolicySelect').value || null,
      shiftOverride: document.getElementById('apAssignShiftOverrideSelect').value || null
    };
    withBusy(apAssignSaveBtn, () => fetch('/api/attendance/shift-rules/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => loadShifts(),
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  const apBulkAssignBtn = document.getElementById('apBulkAssignBtn');
  if (apBulkAssignBtn) apBulkAssignBtn.addEventListener('click', async () => {
    const errEl = document.getElementById('apBulkAssignErr');
    errEl.hidden = true;
    const deptName = document.getElementById('apBulkDeptSelect').value;
    const policyCode = document.getElementById('apBulkPolicySelect').value;
    if (!deptName || !policyCode) { errEl.textContent = 'Pick a department and a policy.'; errEl.hidden = false; return; }
    withBusy(apBulkAssignBtn, async () => {
      const employees = await fetchEmployeesLite();
      const empCodes = employees.filter((e) => e.department === deptName).map((e) => e.employeeId);
      const r = await fetch('/api/attendance/shift-rules/bulk-assign', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ effectiveFrom: apShiftsData.effectiveFrom, empCodes, policyCode })
      });
      return r.json();
    }, () => loadShifts(), { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });

  document.querySelectorAll('#apShiftsCycleChips [data-ap-cycle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      apShiftsCycleView = btn.dataset.apCycle;
      document.querySelectorAll('#apShiftsCycleChips [data-ap-cycle]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      loadShifts();
    });
  });

  document.addEventListener('click', (e) => {
    const editShiftBtn = e.target.closest('[data-ap-edit-shift]');
    if (editShiftBtn) { openShiftSheet(editShiftBtn.dataset.apEditShift); return; }
    const delShiftBtn = e.target.closest('[data-ap-delete-shift]');
    if (delShiftBtn) {
      if (!confirm('Delete shift ' + delShiftBtn.dataset.apDeleteShift + '?')) return;
      withBusy(delShiftBtn, () => fetch('/api/attendance/shift-rules/shifts/' + encodeURIComponent(delShiftBtn.dataset.apDeleteShift) + '?effectiveFrom=' + encodeURIComponent(apShiftsData.effectiveFrom), { method: 'DELETE' })
        .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not delete.'); return result; }),
        () => loadShifts(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
      return;
    }
    const editPolicyBtn = e.target.closest('[data-ap-edit-policy]');
    if (editPolicyBtn) { openPolicySheet(editPolicyBtn.dataset.apEditPolicy); return; }
    const delPolicyBtn = e.target.closest('[data-ap-delete-policy]');
    if (delPolicyBtn) {
      if (!confirm('Delete policy ' + delPolicyBtn.dataset.apDeletePolicy + '?')) return;
      withBusy(delPolicyBtn, () => fetch('/api/attendance/shift-rules/policies/' + encodeURIComponent(delPolicyBtn.dataset.apDeletePolicy) + '?effectiveFrom=' + encodeURIComponent(apShiftsData.effectiveFrom), { method: 'DELETE' })
        .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not delete.'); return result; }),
        () => loadShifts(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
    }
  });

  // ---------------- Face Registration (Phase 2, handover §6d) ----------------
  // Upload-photo flow only (the demo's second "Live camera" tab is left
  // for a later pass if wanted) - face-api.js is loaded lazily from its
  // CDN only when this page actually needs it.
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

  let apFacePendingDescriptor = null;
  let apFacePendingThumb = null;
  let apFacePendingPhotoJpeg = null;

  // LIVE BUG FIX (2026-12, direct instruction): a single fixed inputSize
  // (416) missed real photos where the face fills more of the frame (the
  // live case: 416 -> 0 faces found, 224/320 -> 98-99% confidence on the
  // SAME photo) - face-api.js's tiny detector is sensitive to how large the
  // face is relative to its own fixed-size input grid, so one inputSize
  // can never cover both a close-up and a wider shot reliably. Same fix as
  // the demo's own fDetectBest(): scale the photo down to a max-800px
  // canvas first, then try several inputSizes in this specific order
  // (320/224/416/512/160 - bigger, more common sizes first, so the common
  // case resolves fast), keep the highest-scoring result above the normal
  // 0.5 floor, and stop early once a genuinely confident (>=0.9) hit is found.
  async function detectBestFace(img) {
    const W0 = img.naturalWidth, H0 = img.naturalHeight;
    const k = Math.min(1, 800 / Math.max(W0, H0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W0 * k); canvas.height = Math.round(H0 * k);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let best = null;
    for (const size of [320, 224, 416, 512, 160]) {
      let detections = [];
      try {
        detections = await window.faceapi.detectAllFaces(canvas, new window.faceapi.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: 0.5 }))
          .withFaceLandmarks(true).withFaceDescriptors();
      } catch (err) { /* try the next size */ }
      detections = detections.filter((d) => d.detection.score >= 0.5);
      const top = detections.reduce((m, d) => Math.max(m, d.detection.score), 0);
      if (detections.length && (!best || top > best.top)) best = { all: detections, top };
      if (best && best.top >= 0.9) break;
    }
    return { all: best ? best.all : [], canvas };
  }

  async function loadFaces() {
    const employees = await fetchEmployeesLite();
    const empSelect = document.getElementById('apFaceEmpSelect');
    if (empSelect) empSelect.innerHTML = employeeOptionsHtml(employees, null);
    const accessSelect = document.getElementById('apAccessEmpSelect');
    if (accessSelect) accessSelect.innerHTML = employeeOptionsHtml(employees, null);
    await refreshFacesList();
    await loadMatchingSettings();
    await refreshFlaggedPunches();
  }
  // Matching settings (2026-12, direct instruction) - global bridge onto
  // policyService's own faceThreshold/livenessMode (see attendancePayrollRoutes.js's
  // own comment on this route for scope: per-site "Strict" is deferred).
  async function loadMatchingSettings() {
    const strictnessSelect = document.getElementById('apMatchStrictnessSelect');
    const livenessSelect = document.getElementById('apLivenessModeSelect');
    if (!strictnessSelect || !livenessSelect) return;
    try {
      const res = await fetch('/api/attendance/policy/matching');
      const data = await res.json();
      if (!data.ok) return;
      strictnessSelect.value = String(data.faceThreshold);
      livenessSelect.value = data.livenessMode;
    } catch (err) { /* keep whatever defaults are already selected */ }
  }
  const apMatchSaveBtn = document.getElementById('apMatchSaveBtn');
  if (apMatchSaveBtn) apMatchSaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apMatchErr');
    errEl.hidden = true;
    const faceThreshold = Number(document.getElementById('apMatchStrictnessSelect').value);
    const livenessMode = document.getElementById('apLivenessModeSelect').value;
    withBusy(apMatchSaveBtn, () => fetch('/api/attendance/policy/matching', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ faceThreshold, livenessMode })
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      null, { toastFn: errElToast(errEl) });
  });
  const apGenerateOneTimeCodeBtn = document.getElementById('apGenerateOneTimeCodeBtn');
  if (apGenerateOneTimeCodeBtn) apGenerateOneTimeCodeBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apAccessErr');
    const resultEl = document.getElementById('apOneTimeCodeResult');
    errEl.hidden = true;
    const empCode = document.getElementById('apAccessEmpSelect').value;
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    withBusy(apGenerateOneTimeCodeBtn, () => fetch('/api/attendance/employee-access/one-time-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ empCode }) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not generate.'); return result; }),
      (result) => { resultEl.textContent = 'Code: ' + result.code + ' — valid ' + result.expiresInMin + ' minute(s). Share this with the employee to enter in AttendX.'; },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  const apRevokeSessionsBtn = document.getElementById('apRevokeSessionsBtn');
  if (apRevokeSessionsBtn) apRevokeSessionsBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apAccessErr');
    const resultEl = document.getElementById('apOneTimeCodeResult');
    errEl.hidden = true;
    const empCode = document.getElementById('apAccessEmpSelect').value;
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    if (!confirm('This logs ' + empCode + ' out of AttendX on every device. They will need a fresh OTP next time. Continue?')) return;
    withBusy(apRevokeSessionsBtn, () => fetch('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/revoke-sessions', { method: 'POST' })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not revoke.'); return result; }),
      () => { resultEl.textContent = 'AttendX login revoked for ' + empCode + '.'; },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  // Part C - "AttendX Device" binding (ONNO SAFEGUARD): view/reset one
  // employee's own device, review pending device-change requests, and
  // review/clear/block/unblock "flagged punches" (anti-spoof rejections).
  const apViewDeviceBtn = document.getElementById('apViewDeviceBtn');
  if (apViewDeviceBtn) apViewDeviceBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apAccessErr');
    const infoEl = document.getElementById('apDeviceInfo');
    errEl.hidden = true;
    const empCode = document.getElementById('apAccessEmpSelect').value;
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    withBusy(apViewDeviceBtn, async () => {
      const [deviceRes, blockRes] = await Promise.all([
        fetch('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/device').then((r) => r.json()),
        fetch('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/punch-block').then((r) => r.json())
      ]);
      if (!deviceRes.ok) throw new Error(deviceRes.error || 'Could not load.');
      return { device: deviceRes, block: blockRes };
    }, (result) => {
      const b = result.device.binding;
      const lines = [];
      lines.push(b ? ('Bound device since ' + new Date(b.boundAt).toLocaleString()) : 'No device bound yet - the next login auto-binds.');
      if (result.block && result.block.ok && result.block.block) lines.push('⚠ Punching BLOCKED: ' + escapeHtml(result.block.block.reason));
      infoEl.textContent = lines.join(' · ');
    }, { toastFn: errElToast(errEl) });
  });
  const apResetDeviceBtn = document.getElementById('apResetDeviceBtn');
  if (apResetDeviceBtn) apResetDeviceBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apAccessErr');
    const infoEl = document.getElementById('apDeviceInfo');
    errEl.hidden = true;
    const empCode = document.getElementById('apAccessEmpSelect').value;
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    if (!confirm('This clears ' + empCode + '\'s bound device and logs them out everywhere. The next login (any device) binds fresh. Continue?')) return;
    withBusy(apResetDeviceBtn, () => fetch('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/reset-device', { method: 'POST' })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not reset.'); return result; }),
      () => { infoEl.textContent = 'Device binding cleared for ' + empCode + '.'; },
      { toastFn: errElToast(errEl) });
  });
  async function refreshFlaggedPunches() {
    const listEl = document.getElementById('apFlaggedPunchesList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/flagged-punches?limit=50');
      const data = await res.json();
      renderFlaggedPunches(data.items || []);
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  function renderFlaggedPunches(items) {
    const listEl = document.getElementById('apFlaggedPunchesList');
    if (!items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No flagged punches.</div>'; return; }
    // Group by employee - HR reviews a person, not each individual rejection row.
    const byEmp = {};
    items.forEach((i) => {
      const empCode = i.after && i.after.empCode;
      if (!empCode) return;
      (byEmp[empCode] = byEmp[empCode] || []).push(i);
    });
    listEl.innerHTML = Object.keys(byEmp).map((empCode) => {
      const entries = byEmp[empCode];
      const latest = entries[0];
      const hasDevice = entries.some((e) => e.kind === 'device');
      const hasSpoof = entries.some((e) => e.kind === 'spoof');
      const hasSuspected = entries.some((e) => e.kind === 'spoof_suspected');
      const hasBlocked = entries.some((e) => e.kind === 'blocked');
      const cooldownEntry = entries.find((e) => e.kind === 'cooldown');
      const kindParts = [hasSpoof ? 'spoof' : '', hasSuspected ? 'suspected (shadow mode)' : '', hasDevice ? 'unrecognized device login' : ''].filter(Boolean);
      const kindLabel = kindParts.join(' + ');
      const blockedTag = hasBlocked ? '<strong style="color:#b42318">⚠ CURRENTLY BLOCKED</strong> · ' : (hasSuspected && !hasSpoof ? '<strong style="color:#b45309">◔ SUSPECTED</strong> · ' : '');
      const cooldownMinutesLeft = cooldownEntry ? Math.max(1, Math.ceil((cooldownEntry.after.lockRemainingMs || 0) / 60000)) : 0;
      const cooldownTag = cooldownEntry ? '<strong style="color:#b45309">⏳ COOLDOWN (~' + cooldownMinutesLeft + ' min left)</strong> · ' : '';
      const cooldownBtn = cooldownEntry ? '<button type="button" class="wf-ai-action-btn outline" style="padding:4px 10px" data-ap-flag-action="' + escapeHtml(empCode) + '|clearcooldown">Clear cooldown</button>' : '';
      return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between;flex-wrap:wrap">' +
        '<span>' + blockedTag + cooldownTag + escapeHtml(empCode) + ' - ' + entries.length + ' flagged' + (kindLabel ? ' (' + kindLabel + ')' : '') + ', latest ' + new Date(latest.at).toLocaleString() + '</span>' +
        '<span style="display:flex;gap:6px">' +
          cooldownBtn +
          '<button type="button" class="wf-ai-action-btn outline" style="padding:4px 10px" data-ap-flag-action="' + escapeHtml(empCode) + '|clear">Clear</button>' +
          '<button type="button" class="wf-ai-action-btn outline" style="padding:4px 10px" data-ap-flag-action="' + escapeHtml(empCode) + '|block">Block</button>' +
          '<button type="button" class="wf-ai-action-btn outline" style="padding:4px 10px" data-ap-flag-action="' + escapeHtml(empCode) + '|unblock">Unblock</button>' +
        '</span>' +
      '</div>';
    }).join('');
  }
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ap-flag-action]');
    if (!btn) return;
    const [empCode, action] = btn.dataset.apFlagAction.split('|');
    const routeByAction = { clear: 'clear-punch-flag', block: 'block-punch', unblock: 'unblock-punch', clearcooldown: 'clear-cooldown' };
    const route = routeByAction[action];
    if (!route) return;
    if (action === 'block' && !confirm('Block ' + empCode + '\'s punching until manually unblocked?')) return;
    withBusy(btn, () => fetch('/api/attendance/employee-access/' + encodeURIComponent(empCode) + '/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not update.'); return result; }),
      () => refreshFlaggedPunches(), { toastFn: (msg) => alert(msg) });
  });
  async function refreshFacesList() {
    const listEl = document.getElementById('apFacesList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/faces');
      const data = await res.json();
      renderFacesList(data.items || []);
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  // "Needs face re-upload" (2026-12, direct instruction, AR000356
  // investigation) - an employee registered before the server-side SFace
  // verification template existed (or whose sfaceTemplates was never
  // backfilled) has a working face-api punch gate but NOTHING for the
  // background SFace check to compare against - every one of their punches
  // structurally cannot pass that check, through no fault of their own
  // (sfaceVerifyQueueService.js's own "no_template" status never flags this
  // as a mismatch/security concern any more). HR needs a way to find and
  // fix these employees (ask them to re-upload a photo) WITHOUT confusing
  // this with a real Flagged Punches entry - surfaced here, on the same
  // screen HR already manages face templates from, never mixed into the
  // separate Flagged Punches list.
  function renderFacesList(items) {
    const listEl = document.getElementById('apFacesList');
    if (!items.length) { listEl.innerHTML = '<div class="wf-rem-empty">No one registered yet.</div>'; return; }
    const needsReupload = items.filter((m) => !m.sfaceOk).length;
    const hint = needsReupload
      ? '<div class="wf-auto-hint" style="color:var(--bad,#c0392b);padding:0 0 8px;font-weight:600">⚠ ' + needsReupload + ' employee(s) need face re-upload — registered before server-side face verification existed, so there is nothing to verify their punches against. Ask them to re-upload a photo (Register above); this is not a security flag.</div>'
      : '';
    listEl.innerHTML = hint + items.map((m) =>
      '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
        '<span>' + escapeHtml(m.empCode) + ' · registered ' + new Date(m.registeredAt).toLocaleDateString() + (m.sfaceOk ? '' : ' <strong style="color:var(--bad,#c0392b)">· Needs face re-upload</strong>') + '</span>' +
        '<button type="button" class="wf-site-alias-chip-delete" data-ap-remove-face="' + escapeHtml(m.empCode) + '" aria-label="Remove">' +
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
        '</button>' +
      '</div>'
    ).join('');
  }
  document.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-ap-remove-face]');
    if (!delBtn) return;
    if (!confirm('Remove face registration for ' + delBtn.dataset.apRemoveFace + '?')) return;
    withBusy(delBtn, () => fetch('/api/attendance/faces/' + encodeURIComponent(delBtn.dataset.apRemoveFace), { method: 'DELETE' })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not remove.'); return result; }),
      () => refreshFacesList(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });

  const apFacePhotoInput = document.getElementById('apFacePhotoInput');
  if (apFacePhotoInput) apFacePhotoInput.addEventListener('change', async () => {
    const file = apFacePhotoInput.files[0];
    if (!file) return;
    const statusEl = document.getElementById('apFaceDetectStatus');
    const registerBtn = document.getElementById('apFaceRegisterBtn');
    registerBtn.disabled = true;
    registerBtn.classList.remove('is-success', 'is-error');
    apFacePendingDescriptor = null; apFacePendingPhotoJpeg = null;
    statusEl.textContent = 'Loading face engine…';
    const ok = await loadFaceApi();
    if (!ok) { statusEl.textContent = 'Face engine could not load.'; return; }
    const img = new Image();
    img.onload = async () => {
      statusEl.textContent = 'Checking photo…';
      const det = await detectBestFace(img);
      const detections = det.all;
      const src = det.canvas; // detection + cropping both run against the SAME scaled canvas face-api.js actually looked at
      if (!detections.length) { statusEl.textContent = 'No face found in this photo.'; return; }
      if (detections.length > 1) { statusEl.textContent = detections.length + ' faces found - the photo must show only this employee.'; return; }
      const r = detections[0];
      const box = r.detection.box;
      const minSide = Math.min(src.width, src.height);
      if (box.width / minSide < 0.18) { statusEl.textContent = 'Face is too small in the photo.'; return; }
      if (r.detection.score < 0.6) { statusEl.textContent = 'Photo quality is too low (blur / dark / side face).'; return; }
      const canvas = document.getElementById('apFaceCanvas');
      canvas.width = 96; canvas.height = 96;
      const pad = box.width * 0.35;
      const sx = Math.max(0, box.x - pad), sy = Math.max(0, box.y - pad);
      const sz = Math.min(box.width + pad * 2, src.width - sx, src.height - sy);
      canvas.getContext('2d').drawImage(src, sx, sy, sz, sz, 0, 0, 96, 96);
      apFacePendingThumb = canvas.toDataURL('image/jpeg', 0.7);
      // Server verification template (2026-12, B's minimal plumbing,
      // direct instruction) - the SAME scaled photo face-api.js just
      // analyzed (src, max 800px long side) is re-sent so the server can
      // build its own SFace template from it. This REVERSES the earlier
      // "no photo is ever sent to the server" rule below at Save time -
      // registration is HR-photo-upload-only (never a live camera), and a
      // server-side verification template cannot exist without it.
      apFacePendingPhotoJpeg = src.toDataURL('image/jpeg', 0.85);
      apFacePendingDescriptor = Array.from(r.descriptor).map((n) => +n.toFixed(4));
      const preview = document.getElementById('apFaceThumbPreview');
      preview.src = apFacePendingThumb; preview.hidden = false;
      statusEl.textContent = '✓ One clear face found · quality ' + Math.round(r.detection.score * 100) + '% · ready to save.';
      registerBtn.disabled = false;
      registerBtn.classList.remove('is-success', 'is-error');
    };
    img.onerror = () => { statusEl.textContent = 'Could not read that image.'; };
    img.src = URL.createObjectURL(file);
  });

  const apFaceRegisterBtn = document.getElementById('apFaceRegisterBtn');
  if (apFaceRegisterBtn) apFaceRegisterBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apFaceErr');
    errEl.hidden = true;
    const empCode = document.getElementById('apFaceEmpSelect').value;
    const consent = document.getElementById('apFaceConsentInput').checked;
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    if (!apFacePendingDescriptor) { errEl.textContent = 'Detect a face from a photo first.'; errEl.hidden = false; return; }
    if (!consent) { errEl.textContent = "Tick the employee's consent box first."; errEl.hidden = false; return; }
    withBusy(apFaceRegisterBtn, () => fetch('/api/attendance/faces', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // photoJpeg (2026-12, B's minimal plumbing, direct instruction) - the
      // scaled photo IS now sent, once, so the server can build its own
      // SFace verification template from it (face-api.js's descriptor and
      // SFace's embedding are two unrelated models - one cannot be derived
      // from the other). The 96px apFacePendingThumb stays local-preview-only,
      // unchanged.
      body: JSON.stringify({ empCode, descriptor: apFacePendingDescriptor, quality: 90, consent, photoJpeg: apFacePendingPhotoJpeg })
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => {
        apFacePendingDescriptor = null; apFacePendingThumb = null; apFacePendingPhotoJpeg = null;
        document.getElementById('apFaceThumbPreview').hidden = true;
        document.getElementById('apFaceDetectStatus').textContent = 'Registered.';
        document.getElementById('apFaceConsentInput').checked = false;
        apFacePhotoInput.value = '';
        apFaceRegisterBtn.disabled = true;
        refreshFacesList();
      },
      { toastFn: errElToast(errEl) });
  });

  // ---------------- Leave / WFH applications (Phase 4) ----------------
  function leaveRequestRowHtml(r) {
    const range = r.from === r.to ? r.from : (r.from + ' → ' + r.to);
    const sess = r.session && r.session !== 'full' ? ' (' + r.session + ')' : '';
    const actions = r.status === 'Pending'
      ? '<button type="button" class="plain" data-ap-decide-leave="' + escapeHtml(r.id) + '" data-ap-decision="Approved" style="margin-right:6px">Approve</button>' +
        '<button type="button" class="plain" data-ap-decide-leave="' + escapeHtml(r.id) + '" data-ap-decision="Rejected">Reject</button>'
      : '<em>' + escapeHtml(r.status) + '</em>';
    // GAP FIX (direct instruction, 2026-12) - a WFH request past the
    // monthly cap is never rejected, only flagged for the HOD here.
    const capNote = r.capFlag
      ? '<div class="ap-row-sub" style="color:var(--bad,#c0392b)">⚠ Exceeds monthly WFH cap by ' + r.capFlag.exceededBy + ' day(s) (' + r.capFlag.used + '/' + r.capFlag.cap + ' used)</div>'
      : '';
    return '<div class="ap-row">' +
      '<div class="ap-row-main">' + escapeHtml(r.empName || r.empCode) + ' · ' + escapeHtml(r.type) + sess + '<div class="ap-row-sub">' + escapeHtml(range) + ' · ' + r.days + ' day(s)' + (r.reason ? ' — ' + escapeHtml(r.reason) : '') + '</div>' + capNote + '</div>' +
      '<div>' + actions + '</div>' +
    '</div>';
  }
  async function loadLeaveRequestsGeneric(listElId, isWfh, filter) {
    const listEl = document.getElementById(listElId);
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/leave-requests?type=' + (isWfh ? 'WFH' : 'OTHER'));
      const data = await res.json();
      let items = data.items || [];
      if (filter && filter !== 'all') items = items.filter((r) => r.status === filter);
      listEl.innerHTML = items.length ? items.map(leaveRequestRowHtml).join('') : '<div class="wf-rem-empty">Nothing here.</div>';
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  let apLeaveFilter = 'Pending', apWfhFilter = 'Pending';
  async function loadLeaveRequestsPage() { await loadLeaveRequestsGeneric('apLeaveRequestsList', false, apLeaveFilter); }
  async function loadWfhRequestsPage() { await loadLeaveRequestsGeneric('apWfhRequestsList', true, apWfhFilter); }
  document.querySelectorAll('#apLeaveStatusChips [data-ap-leave-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      apLeaveFilter = btn.dataset.apLeaveFilter;
      document.querySelectorAll('#apLeaveStatusChips [data-ap-leave-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      loadLeaveRequestsPage();
    });
  });
  document.querySelectorAll('#apWfhStatusChips [data-ap-wfh-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      apWfhFilter = btn.dataset.apWfhFilter;
      document.querySelectorAll('#apWfhStatusChips [data-ap-wfh-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      loadWfhRequestsPage();
    });
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ap-decide-leave]');
    if (!btn) return;
    withBusy(btn, () => fetch('/api/attendance/leave-requests/' + encodeURIComponent(btn.dataset.apDecideLeave) + '/decide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: btn.dataset.apDecision })
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => { loadLeaveRequestsPage(); loadWfhRequestsPage(); },
      { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });

  // ---------------- Outdoor Duty (Phase 4) ----------------
  // "odrNotify" write-hook (Console Phase 2, direct instruction) - mirrors
  // the demo's own odrNotify exactly: a pre-filled wa.me deep-link the HR
  // user must still tap Send on themselves, never an automatic send from
  // this app. Kept as a client-side-only cache (not re-fetched per click)
  // since the message only ever needs the SAME record just rendered.
  let lastOutdoorRequests = [];
  function outdoorNotifyMessage(r) {
    const first = (r.empName || r.empCode).split(' ')[0];
    if (r.status === 'Approved') {
      const sameRange = r.apFrom === r.from && r.apTo === r.to;
      return 'Dear ' + first + ',\nYour Outdoor Duty Access request (ODR-' + r.id + ') is *approved* for ' + fmtApDate(r.apFrom) +
        (r.apTo !== r.apFrom ? ' – ' + fmtApDate(r.apTo) : '') + '.' +
        (sameRange ? '' : '\n(Requested: ' + fmtApDate(r.from) + ' – ' + fmtApDate(r.to) + ')') +
        '\nYou can punch IN/OUT with live photo from ' + r.place + ' on these dates. Access closes automatically after ' + fmtApDate(r.apTo) + '.' +
        (r.remark ? '\nRemark: ' + r.remark : '') + '\n\n– HR, Alcove';
    }
    return 'Dear ' + first + ',\nYour Outdoor Duty Access request (ODR-' + r.id + ') for ' + fmtApDate(r.from) + ' – ' + fmtApDate(r.to) + ' is *not approved*.' +
      (r.remark ? '\nRemark: ' + r.remark : '') + '\nPlease punch from your registered office location.\n\n– HR, Alcove';
  }
  function outdoorRequestRowHtml(r) {
    const actions = r.status === 'Pending'
      ? '<button type="button" class="plain" data-ap-decide-outdoor="' + escapeHtml(r.id) + '" data-ap-decision="Approved" style="margin-right:6px">Approve</button>' +
        '<button type="button" class="plain" data-ap-decide-outdoor="' + escapeHtml(r.id) + '" data-ap-decision="Rejected">Reject</button>'
      : '<em>' + escapeHtml(r.status) + '</em>' +
        (r.empPhone
          ? ' <button type="button" class="plain" data-ap-notify-outdoor="' + escapeHtml(r.id) + '" style="margin-left:6px">Notify</button>'
          : ' <span class="muted" style="font-size:11.5px">No contact number on file</span>');
    return '<div class="ap-row"><div class="ap-row-main">' + escapeHtml(r.empName || r.empCode) +
      '<div class="ap-row-sub">' + escapeHtml(r.from) + ' → ' + escapeHtml(r.to) + ' · ' + escapeHtml(r.duty) + ' · ' + escapeHtml(r.place) + '</div></div>' +
      '<div>' + actions + '</div></div>';
  }
  function outdoorAccessRowHtml(a) {
    const today = new Date().toISOString().slice(0, 10);
    const state = a.revoked ? 'Revoked' : (a.to < today ? 'Expired' : (a.from > today ? 'Scheduled' : 'Active'));
    return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
      '<span>' + escapeHtml(a.empCode) + ' · ' + escapeHtml(a.from) + ' → ' + escapeHtml(a.to) + ' · ' + escapeHtml(a.duty) + ' (' + state + ')</span>' +
      (a.revoked || state !== 'Active' && state !== 'Scheduled' ? '' : '<button type="button" class="plain" data-ap-revoke-access="' + escapeHtml(a.id) + '">Revoke</button>') +
    '</div>';
  }
  async function loadOutdoor() {
    const employees = await fetchEmployeesLite();
    const sel = document.getElementById('apOutdoorGrantEmpSelect');
    if (sel) sel.innerHTML = employeeOptionsHtml(employees, null);
    await Promise.all([refreshOutdoorRequests(), refreshOutdoorAccess()]);
  }
  async function refreshOutdoorRequests() {
    const listEl = document.getElementById('apOutdoorRequestsList');
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/outdoor-requests');
      const data = await res.json();
      lastOutdoorRequests = data.items || [];
      listEl.innerHTML = lastOutdoorRequests.length ? lastOutdoorRequests.map(outdoorRequestRowHtml).join('') : '<div class="wf-rem-empty">No requests.</div>';
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  async function refreshOutdoorAccess() {
    const listEl = document.getElementById('apOutdoorAccessList');
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/outdoor-access');
      const data = await res.json();
      listEl.innerHTML = (data.items || []).length ? data.items.map(outdoorAccessRowHtml).join('') : '<div class="wf-rem-empty">No access grants.</div>';
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  document.addEventListener('click', (e) => {
    const decideBtn = e.target.closest('[data-ap-decide-outdoor]');
    if (decideBtn) {
      withBusy(decideBtn, () => fetch('/api/attendance/outdoor-requests/' + encodeURIComponent(decideBtn.dataset.apDecideOutdoor) + '/decide', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: decideBtn.dataset.apDecision })
      }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
        () => loadOutdoor(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
      return;
    }
    const notifyBtn = e.target.closest('[data-ap-notify-outdoor]');
    if (notifyBtn) {
      const r = lastOutdoorRequests.find((x) => String(x.id) === notifyBtn.dataset.apNotifyOutdoor);
      if (!r || !r.empPhone) return;
      window.open('https://wa.me/' + r.empPhone + '?text=' + encodeURIComponent(outdoorNotifyMessage(r)), '_blank');
      return;
    }
    const revokeBtn = e.target.closest('[data-ap-revoke-access]');
    if (revokeBtn) {
      if (!confirm('Revoke this outdoor access grant?')) return;
      withBusy(revokeBtn, () => fetch('/api/attendance/outdoor-access/' + encodeURIComponent(revokeBtn.dataset.apRevokeAccess) + '/revoke', { method: 'POST' })
        .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not revoke.'); return result; }),
        () => refreshOutdoorAccess(), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
    }
  });
  const apOutdoorGrantBtn = document.getElementById('apOutdoorGrantBtn');
  if (apOutdoorGrantBtn) apOutdoorGrantBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apOutdoorGrantErr');
    errEl.hidden = true;
    const body = {
      empCode: document.getElementById('apOutdoorGrantEmpSelect').value,
      from: document.getElementById('apOutdoorGrantFromInput').value,
      to: document.getElementById('apOutdoorGrantToInput').value,
      duty: document.getElementById('apOutdoorGrantDutyInput').value,
      place: document.getElementById('apOutdoorGrantPlaceInput').value
    };
    withBusy(apOutdoorGrantBtn, () => fetch('/api/attendance/outdoor-access', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not grant.'); return result; }),
      () => refreshOutdoorAccess(),
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });

  // ---------------- Overview (Phase 5) ----------------
  const OVERVIEW_STATUS_LABELS = { P: 'Present', HD: 'Half Day', A: 'Absent', MP: 'Single punch', WO: 'Weekly off', H: 'Holiday', NA: 'Unassigned' };
  function kpiTileHtml(label, value) {
    return '<div class="kpi-card"><span class="kpi-body"><span class="kpi-label">' + escapeHtml(label) + '</span>' +
      '<span class="kpi-num">' + value + '</span></span></div>';
  }
  async function loadOverview() {
    const dateLine = document.getElementById('apOverviewDateLine');
    const kpiGridEl = document.getElementById('apOverviewKpiGrid');
    const listEl = document.getElementById('apOverviewList');
    dateLine.textContent = 'Loading…';
    kpiGridEl.innerHTML = ''; listEl.innerHTML = '';
    try {
      const res = await fetch('/api/attendance/overview');
      const data = await res.json();
      const s = data.summary;
      dateLine.textContent = s.date + ' · ' + s.totalAssigned + ' employee(s) assigned a shift';
      kpiGridEl.innerHTML = Object.keys(OVERVIEW_STATUS_LABELS).map((k) => kpiTileHtml(OVERVIEW_STATUS_LABELS[k], s.counts[k] || 0)).join('');
      document.getElementById('apOverviewPendingLine').textContent =
        'Pending: ' + s.pendingLeave + ' leave · ' + s.pendingWfh + ' WFH · ' + s.pendingOutdoor + ' outdoor';
      listEl.innerHTML = s.rows.length ? s.rows.map((r) =>
        '<div class="ap-row"><div class="ap-row-main">' + escapeHtml(r.empName) + '<div class="ap-row-sub">' + escapeHtml(OVERVIEW_STATUS_LABELS[r.status] || r.status) + (r.late ? ' · Late' : '') + '</div></div></div>'
      ).join('') : '<div class="wf-rem-empty">No one is assigned a shift yet.</div>';
    } catch (err) {
      dateLine.textContent = 'Could not load.';
    }
  }

  // ---------------- Reports (Phase 5) ----------------
  async function loadReports() {
    const employees = await fetchEmployeesLite();
    document.getElementById('apReportEmpSelect').innerHTML = employeeOptionsHtml(employees, null);
    document.getElementById('apPunchAuditEmpSelect').innerHTML = '<option value="">All</option>' +
      employees.map((e) => '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.name) + ' (' + escapeHtml(e.employeeId) + ')</option>').join('');
    await apReqRepInit();
  }
  function reportDayRowHtml(d) {
    return '<div class="ap-row"><div class="ap-row-main">' + escapeHtml(d.date) + '<div class="ap-row-sub">' + escapeHtml(d.status) +
      (d.work ? ' · ' + d.work.toFixed(1) + 'h' : '') + (d.late ? ' · Late' : '') + (d.co ? ' · +' + d.co + ' CO' : '') + '</div></div></div>';
  }
  const apReportRunBtn = document.getElementById('apReportRunBtn');
  if (apReportRunBtn) apReportRunBtn.addEventListener('click', async () => {
    const errEl = document.getElementById('apReportErr');
    errEl.hidden = true;
    const empCode = document.getElementById('apReportEmpSelect').value;
    const from = document.getElementById('apReportFromInput').value;
    const to = document.getElementById('apReportToInput').value;
    if (!empCode || !from || !to) { errEl.textContent = 'Pick an employee and a date range.'; errEl.hidden = false; return; }
    await withBusy(apReportRunBtn, async () => {
      const res = await fetch('/api/attendance/reports/attendance?empCode=' + encodeURIComponent(empCode) + '&from=' + from + '&to=' + to);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not run report.');
      return data;
    }, (data) => {
      const s = data.report.summary;
      document.getElementById('apReportSummaryLine').textContent =
        'Payable: ' + s.payable + ' / ' + s.total + ' · LOP: ' + s.lop + ' · Present: ' + s.P + ' · Half Day: ' + s.HD + ' · Absent: ' + s.A + ' · Comp-off earned: ' + s.co + ' · Punctuality: ' + s.punct + '%';
      const listEl = document.getElementById('apReportDaysList');
      listEl.innerHTML = data.report.days.length ? data.report.days.map(reportDayRowHtml).join('') : '<div class="wf-rem-empty">No days in this range.</div>';
    }, { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  function punchAuditRowHtml(p) {
    const time = new Date(p.serverTs).toLocaleString();
    return '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between">' +
      '<span>' + escapeHtml(p.empCode) + ' · ' + escapeHtml(p.type) + ' · ' + escapeHtml(p.mode || '') + '</span><span>' + time + '</span></div>';
  }
  const apPunchAuditLoadBtn = document.getElementById('apPunchAuditLoadBtn');
  if (apPunchAuditLoadBtn) apPunchAuditLoadBtn.addEventListener('click', async () => {
    const empCode = document.getElementById('apPunchAuditEmpSelect').value;
    const listEl = document.getElementById('apPunchAuditList');
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    await withBusy(apPunchAuditLoadBtn, async () => {
      const res = await fetch('/api/attendance/punches' + (empCode ? '?empCode=' + encodeURIComponent(empCode) : ''));
      return res.json();
    }, (data) => {
      listEl.innerHTML = (data.items || []).slice(0, 100).map(punchAuditRowHtml).join('') || '<div class="wf-rem-empty">No punches yet.</div>';
    }, { toastFn: () => { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }, resetAfterSuccess: true });
  });

  // ---------------- Request Report (2026-12, direct instruction) ----------------
  // Leave/WFH/Outdoor-Duty applications in one report, ported from the demo
  // console's own V.reports/repEmpPick. Permission/team scoping (a HOD-level
  // caller only ever seeing their own team) is enforced SERVER-SIDE
  // (reportsService.resolveHodTeamEmpCodes) - this client never trusts its
  // own filter state for that, it only ever shows what the server already
  // scoped /reports/requests/employees to.
  const REQ_REP_GROUPS = [['LeaveApply', 'Leave Application Report'], ['WFHApply', 'WFH Application Report'], ['ODApply', 'Outdoor Duty Report']];
  let apReqRepEmps = []; // applied employee-code filter (empty = All)
  let apRepEmpCache = null; // { fullAccess, employees: [{employeeId,name,department}] }
  let apRepEmpPickTmp = []; // in-progress picker selection, before Apply
  let apRepEmpSearchQ = '';
  let apRepEmpDeptQ = 'All';

  function apRepEmpName(id) {
    const found = apRepEmpCache && apRepEmpCache.employees && apRepEmpCache.employees.find((e) => e.employeeId === id);
    return found ? found.name : id;
  }
  async function apReqRepEnsureEmpCache() {
    try {
      const res = await fetch('/api/attendance/reports/requests/employees');
      const data = await res.json();
      if (data.ok) apRepEmpCache = { fullAccess: data.fullAccess, employees: data.employees || [] };
    } catch (err) { /* picker/chips fall back to raw employee codes */ }
  }
  function apReqRepQuery() {
    const params = new URLSearchParams();
    params.set('type', document.getElementById('apReqRepType').value);
    params.set('status', document.getElementById('apReqRepStatus').value);
    const from = document.getElementById('apReqRepFrom').value;
    const to = document.getElementById('apReqRepTo').value;
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (apReqRepEmps.length) params.set('empCodes', apReqRepEmps.join(','));
    return params;
  }
  function apReqRepRowHtml(r) {
    const trail = (r.trail || []).map((t) => escapeHtml(t.s) + ' · ' + escapeHtml(t.by || '') + ' · ' + new Date(t.at).toLocaleDateString()).join(' → ');
    // "Active data" source rule (2026-12, direct instruction) - an exited
    // employee's own past request stays in the report (never deleted),
    // tagged with their CURRENT real status via the same wf-status-chip
    // convention Employee Data already uses - never shown for a currently
    // ACTIVE employee (no redundant "Active" chip clutter).
    const empStatusChip = r.empStatus && r.empStatus !== 'ACTIVE'
      ? ' <span class="wf-status-chip ' + statusChipClass(r.empStatus) + '">' + escapeHtml(titleCase(r.empStatus)) + '</span>'
      : '';
    return '<tr><td><b>' + escapeHtml(r.empName) + '</b>' + empStatusChip + '<div class="ap-row-sub">' + escapeHtml(r.empCode) + '</div></td>' +
      '<td>' + escapeHtml(r.label) + '</td><td>' + escapeHtml(r.from) + '</td><td>' + escapeHtml(r.to) + '</td>' +
      '<td>' + (r.days == null ? '' : r.days) + '</td>' +
      '<td>' + escapeHtml(r.reason) + (trail ? '<div class="ap-req-trail">' + trail + '</div>' : '') + '</td>' +
      '<td>' + (r.appliedOn ? new Date(r.appliedOn).toLocaleDateString() : '') + '</td><td>' + escapeHtml(r.status) + '</td></tr>';
  }
  function apReqRepGroupsHtml(rows, typeFilter) {
    return REQ_REP_GROUPS.filter((g) => typeFilter === 'All' || typeFilter === g[0]).map((g) => {
      const rr = rows.filter((r) => r.type === g[0]);
      const body = rr.length
        ? '<div class="ap-req-table-wrap"><table class="ap-req-table"><thead><tr><th>Employee</th><th>Request</th><th>From</th><th>To</th><th>Days</th><th>Reason</th><th>Applied</th><th>Status</th></tr></thead><tbody>' +
          rr.map(apReqRepRowHtml).join('') + '</tbody></table></div>'
        : '<div class="wf-rem-empty">No ' + escapeHtml(g[1]) + ' found</div>';
      return '<div class="ap-section-title">' + escapeHtml(g[1]) + '</div>' + body;
    }).join('');
  }
  function apReqRepRenderChips() {
    const labelEl = document.getElementById('apReqRepEmpLabel');
    const wrap = document.getElementById('apReqRepEmpChips');
    if (!apReqRepEmps.length) { labelEl.textContent = 'All'; wrap.innerHTML = ''; return; }
    labelEl.textContent = apReqRepEmps.length === 1 ? apRepEmpName(apReqRepEmps[0]) : apReqRepEmps.length + ' selected';
    const shown = apReqRepEmps.slice(0, 8);
    const extra = apReqRepEmps.length - shown.length;
    wrap.innerHTML = shown.map((id) =>
      '<span class="wf-site-alias-chip">' + escapeHtml(apRepEmpName(id)) +
      ' <button type="button" class="wf-site-alias-chip-delete" data-ap-req-rep-remove-emp="' + escapeHtml(id) + '" aria-label="Remove">✕</button></span>'
    ).join('') +
      (extra > 0 ? '<a class="ap-emp-chip-more" id="apReqRepMoreLink">+' + extra + ' more</a>' : '') +
      '<a class="ap-emp-chip-clear" id="apReqRepClearAllLink">Clear all</a>';
  }
  async function apReqRepLoad() {
    const params = apReqRepQuery();
    try {
      const res = await fetch('/api/attendance/reports/requests?' + params.toString());
      const data = await res.json();
      const rows = data.ok ? data.items : [];
      document.getElementById('apReqRepCount').textContent = rows.length + ' record' + (rows.length === 1 ? '' : 's');
      document.getElementById('apReqRepGroups').innerHTML = apReqRepGroupsHtml(rows, document.getElementById('apReqRepType').value);
    } catch (err) {
      document.getElementById('apReqRepGroups').innerHTML = '<div class="wf-auto-err">Could not load.</div>';
    }
    document.getElementById('apReqRepExportBtn').href = '/api/attendance/reports/requests/export?' + params.toString();
    apReqRepRenderChips();
  }
  async function apReqRepInit() {
    apReqRepEmps = [];
    await apReqRepEnsureEmpCache();
    await apReqRepLoad();
  }
  function apRepEmpShown() {
    const q = apRepEmpSearchQ.toLowerCase();
    const all = (apRepEmpCache && apRepEmpCache.employees) || [];
    return all.filter((e) => (apRepEmpDeptQ === 'All' || e.department === apRepEmpDeptQ) &&
      (!q || e.name.toLowerCase().includes(q) || e.employeeId.toLowerCase().includes(q)));
  }
  function apRepEmpRenderList() {
    const shown = apRepEmpShown();
    document.getElementById('apRepEmpList').innerHTML = shown.map((e) =>
      '<label class="ap-rep-emp-row"><input type="checkbox" data-ap-rep-emp-tog="' + escapeHtml(e.employeeId) + '" ' +
      (apRepEmpPickTmp.includes(e.employeeId) ? 'checked' : '') + '><div><b>' + escapeHtml(e.name) + '</b>' +
      '<div class="ap-row-sub">' + escapeHtml(e.employeeId) + ' · ' + escapeHtml(e.department || '') + '</div></div></label>'
    ).join('') || '<div class="wf-rem-empty">No employee found</div>';
    document.getElementById('apRepEmpCount').textContent = apRepEmpPickTmp.length ? apRepEmpPickTmp.length + ' selected' : 'All';
    document.getElementById('apRepEmpSelectAll').checked = shown.length > 0 && shown.every((e) => apRepEmpPickTmp.includes(e.employeeId));
  }
  async function apRepEmpOpenPicker() {
    apRepEmpPickTmp = apReqRepEmps.slice();
    apRepEmpSearchQ = '';
    apRepEmpDeptQ = 'All';
    await apReqRepEnsureEmpCache();
    const depts = Array.from(new Set(((apRepEmpCache && apRepEmpCache.employees) || []).map((e) => e.department).filter(Boolean))).sort();
    document.getElementById('apRepEmpDept').innerHTML = '<option value="All">All depts</option>' +
      depts.map((d) => '<option value="' + escapeHtml(d) + '">' + escapeHtml(d) + '</option>').join('');
    document.getElementById('apRepEmpSearch').value = '';
    apRepEmpRenderList();
    document.getElementById('apRepEmpOverlay').hidden = false;
  }
  function apRepEmpClosePicker() { document.getElementById('apRepEmpOverlay').hidden = true; }

  // Guarded as one block (not a bare getElementById().addEventListener
  // chain per line) - this file's own established convention for a
  // section's wiring, since attendance-payroll.js also loads in other,
  // minimal test harnesses (e.g. check-attendance-payroll-face-detection-ui.js)
  // that never render #apReportsView's markup at all; an unguarded chain
  // would throw on the very first missing element and abort every line of
  // setup after it in this whole file, not just this section.
  const apReqRepTypeSel = document.getElementById('apReqRepType');
  if (apReqRepTypeSel) {
    apReqRepTypeSel.addEventListener('change', apReqRepLoad);
    document.getElementById('apReqRepStatus').addEventListener('change', apReqRepLoad);
    document.getElementById('apReqRepFrom').addEventListener('change', apReqRepLoad);
    document.getElementById('apReqRepTo').addEventListener('change', apReqRepLoad);
    document.getElementById('apReqRepEmpBtn').addEventListener('click', apRepEmpOpenPicker);
    document.getElementById('apRepEmpCloseBtn').addEventListener('click', apRepEmpClosePicker);
    document.getElementById('apRepEmpCancelBtn').addEventListener('click', apRepEmpClosePicker);
    document.getElementById('apRepEmpOverlay').addEventListener('click', (e) => {
      if (e.target.id === 'apRepEmpOverlay') apRepEmpClosePicker();
    });
    document.getElementById('apRepEmpApplyBtn').addEventListener('click', () => {
      apReqRepEmps = apRepEmpPickTmp.slice();
      apRepEmpClosePicker();
      apReqRepLoad();
    });
    document.getElementById('apRepEmpSearch').addEventListener('input', (e) => { apRepEmpSearchQ = e.target.value; apRepEmpRenderList(); });
    document.getElementById('apRepEmpDept').addEventListener('change', (e) => { apRepEmpDeptQ = e.target.value; apRepEmpRenderList(); });
    document.getElementById('apRepEmpClearBtn').addEventListener('click', () => { apRepEmpPickTmp = []; apRepEmpRenderList(); });
    document.getElementById('apRepEmpSelectAll').addEventListener('change', (e) => {
      const ids = apRepEmpShown().map((x) => x.employeeId);
      apRepEmpPickTmp = e.target.checked ? Array.from(new Set(apRepEmpPickTmp.concat(ids))) : apRepEmpPickTmp.filter((id) => !ids.includes(id));
      apRepEmpRenderList();
    });
    document.getElementById('apRepEmpList').addEventListener('change', (e) => {
      const cb = e.target.closest('[data-ap-rep-emp-tog]');
      if (!cb) return;
      const id = cb.dataset.apRepEmpTog;
      apRepEmpPickTmp = cb.checked ? Array.from(new Set(apRepEmpPickTmp.concat([id]))) : apRepEmpPickTmp.filter((x) => x !== id);
      apRepEmpRenderList();
    });
    document.getElementById('apReqRepEmpChips').addEventListener('click', (e) => {
      const removeBtn = e.target.closest('[data-ap-req-rep-remove-emp]');
      if (removeBtn) { apReqRepEmps = apReqRepEmps.filter((id) => id !== removeBtn.dataset.apReqRepRemoveEmp); apReqRepLoad(); return; }
      if (e.target.id === 'apReqRepMoreLink') { apRepEmpOpenPicker(); return; }
      if (e.target.id === 'apReqRepClearAllLink') { apReqRepEmps = []; apReqRepLoad(); }
    });
  }

  // ---------------- Audit Trail (Phase 5) ----------------
  async function loadAudit() {
    const groupSelect = document.getElementById('apAuditGroupSelect');
    try {
      const groupsRes = await fetch('/api/attendance/audit-groups');
      const groupsData = await groupsRes.json();
      groupSelect.innerHTML = '<option value="">All</option>' + (groupsData.items || []).map((g) => '<option value="' + escapeHtml(g) + '">' + escapeHtml(g.replace('attendance-payroll-', '')) + '</option>').join('');
    } catch (err) { /* keep the default "All" option */ }
    await refreshAuditList();
  }
  function auditRowHtml(e) {
    const time = new Date(e.at).toLocaleString();
    return '<div class="ap-row"><div class="ap-row-main">' + escapeHtml((e.group || '').replace('attendance-payroll-', '')) + ' · ' + escapeHtml(e.action) +
      '<div class="ap-row-sub">' + time + (e.source ? ' · ' + escapeHtml(e.source) : '') + '</div></div></div>';
  }
  async function refreshAuditList() {
    const listEl = document.getElementById('apAuditList');
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const group = document.getElementById('apAuditGroupSelect').value;
      const res = await fetch('/api/attendance/audit' + (group ? '?group=' + encodeURIComponent(group) : ''));
      const data = await res.json();
      listEl.innerHTML = (data.items || []).length ? data.items.map(auditRowHtml).join('') : '<div class="wf-rem-empty">No history yet.</div>';
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  const apAuditGroupSelect = document.getElementById('apAuditGroupSelect');
  if (apAuditGroupSelect) apAuditGroupSelect.addEventListener('change', refreshAuditList);

  // ---------------- Shared: current/next pay cycle (Phase 6) ----------------
  let payCyclesCache = null;
  async function fetchPayCycles() {
    if (payCyclesCache) return payCyclesCache;
    try {
      const res = await fetch('/api/attendance/payroll/cycles');
      payCyclesCache = await res.json();
    } catch (err) { payCyclesCache = { current: '', next: '' }; }
    return payCyclesCache;
  }
  async function populateCycleEffFromSelect(selectEl) {
    const cycles = await fetchPayCycles();
    selectEl.innerHTML =
      '<option value="' + cycles.current + '">This pay cycle (' + cycles.current + ')</option>' +
      '<option value="' + cycles.next + '">Next pay cycle (' + cycles.next + ')</option>';
  }

  // ---------------- Salary Master (Phase 6) ----------------
  let apSalaryPreviewRows = null;
  let apSalaryPreviewFileName = null;
  async function loadSalary() {
    const employees = await fetchEmployeesLite();
    document.getElementById('apSalaryEmpSelect').innerHTML = employeeOptionsHtml(employees, null);
    await populateCycleEffFromSelect(document.getElementById('apSalaryEffFromSelect'));
    document.getElementById('apSalaryHistoryList').innerHTML = '<div class="wf-rem-empty">Pick an employee above to see their salary history.</div>';
  }
  async function refreshSalaryHistory() {
    const empCode = document.getElementById('apSalaryEmpSelect').value;
    const listEl = document.getElementById('apSalaryHistoryList');
    if (!empCode) { listEl.innerHTML = '<div class="wf-rem-empty">Pick an employee above to see their salary history.</div>'; return; }
    listEl.innerHTML = '<div class="wf-rem-empty">Loading…</div>';
    try {
      const res = await fetch('/api/attendance/salary/' + encodeURIComponent(empCode) + '/history');
      const data = await res.json();
      const items = data.items || [];
      listEl.innerHTML = items.length ? items.map((r) =>
        '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between"><span>From ' + escapeHtml(r.effectiveFrom) +
        ' · ₹' + (r.gross == null ? '—' : r.gross) + (r.reason ? ' · ' + escapeHtml(r.reason) : '') + (r.source === 'upload' ? ' · uploaded' : '') + '</span></div>'
      ).join('') : '<div class="wf-rem-empty">No salary set yet.</div>';
    } catch (err) { listEl.innerHTML = '<div class="wf-auto-err">Could not load.</div>'; }
  }
  const apSalaryEmpSelect = document.getElementById('apSalaryEmpSelect');
  if (apSalaryEmpSelect) apSalaryEmpSelect.addEventListener('change', refreshSalaryHistory);
  const apSalarySaveBtn = document.getElementById('apSalarySaveBtn');
  if (apSalarySaveBtn) apSalarySaveBtn.addEventListener('click', () => {
    const errEl = document.getElementById('apSalaryEditErr');
    errEl.hidden = true;
    const empCode = document.getElementById('apSalaryEmpSelect').value;
    const body = {
      gross: document.getElementById('apSalaryGrossInput').value,
      effectiveFrom: document.getElementById('apSalaryEffFromSelect').value,
      reason: document.getElementById('apSalaryReasonInput').value
    };
    if (!empCode) { errEl.textContent = 'Pick an employee.'; errEl.hidden = false; return; }
    withBusy(apSalarySaveBtn, () => fetch('/api/attendance/salary/' + encodeURIComponent(empCode), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not save.'); return result; }),
      () => {
        document.getElementById('apSalaryGrossInput').value = '';
        document.getElementById('apSalaryReasonInput').value = '';
        refreshSalaryHistory();
      },
      { toastFn: errElToast(errEl), resetAfterSuccess: true });
  });
  const apSalaryTemplateBtn = document.getElementById('apSalaryTemplateBtn');
  if (apSalaryTemplateBtn) apSalaryTemplateBtn.addEventListener('click', () => { window.location.href = '/api/attendance/salary/template'; });
  function salaryPreviewRowHtml(r, i) {
    const statusLabel = { new: 'New', changed: 'Changed', unchanged: 'Unchanged', warning: 'Warning', error: 'Error' }[r.status] || r.status;
    const detail = r.status === 'error' ? r.errorMessage : (r.status === 'warning' ? r.warningMessage : (r.status === 'changed' ? ('₹' + r.previousGross + ' → ₹' + r.gross) : ('₹' + r.gross)));
    return '<div class="ap-row"><div class="ap-row-main">' + escapeHtml(r.empCode) + (r.employeeName ? ' · ' + escapeHtml(r.employeeName) : '') +
      '<div class="ap-row-sub">' + statusLabel + ' · ' + escapeHtml(String(detail || '')) + '</div></div></div>';
  }
  const apSalaryFileInput = document.getElementById('apSalaryFileInput');
  if (apSalaryFileInput) apSalaryFileInput.addEventListener('change', async () => {
    const file = apSalaryFileInput.files[0];
    if (!file) return;
    const errEl = document.getElementById('apSalaryUploadErr');
    errEl.hidden = true;
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await fetch('/api/attendance/salary/import/preview', { method: 'POST', body: formData });
      const data = await res.json();
      if (!data.ok) { errEl.textContent = data.error || 'Could not read that file.'; errEl.hidden = false; return; }
      apSalaryPreviewRows = data.rows;
      apSalaryPreviewFileName = data.fileName;
      document.getElementById('apSalaryPreviewSummary').textContent =
        data.summary.newCount + ' new, ' + data.summary.changedCount + ' changed, ' + data.summary.warningCount + ' warning(s), ' + data.summary.errorCount + ' error(s).';
      document.getElementById('apSalaryPreviewList').innerHTML = data.rows.length ? data.rows.map(salaryPreviewRowHtml).join('') : '<div class="wf-rem-empty">No rows found in that file.</div>';
      document.getElementById('apSalaryPreviewWrap').hidden = false;
    } catch (err) { errEl.textContent = 'Could not read that file.'; errEl.hidden = false; }
  });
  const apSalaryConfirmImportBtn = document.getElementById('apSalaryConfirmImportBtn');
  if (apSalaryConfirmImportBtn) apSalaryConfirmImportBtn.addEventListener('click', () => {
    if (!apSalaryPreviewRows) return;
    withBusy(apSalaryConfirmImportBtn, () => fetch('/api/attendance/salary/import/confirm', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: apSalaryPreviewRows, fileName: apSalaryPreviewFileName })
    }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error('Import failed.'); return result; }),
      (result) => {
        alert(result.summary.savedCount + ' row(s) saved, ' + result.summary.errorCount + ' error(s).');
        document.getElementById('apSalaryPreviewWrap').hidden = true;
        apSalaryPreviewRows = null;
        apSalaryFileInput.value = '';
      },
      { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
  });

  // ---------------- Payroll Run (Phase 6) ----------------
  let apPayrollCycle = null;
  const PAYROLL_STEP_LABELS = { freeze: 'Freeze', exceptions: 'Exceptions', lop: 'LOP', earnings: 'Earnings', statutory: 'Statutory', variance: 'Variance', approve: 'Approve & lock', disburse: 'Disburse' };
  async function loadPayroll() {
    const cycles = await fetchPayCycles();
    const sel = document.getElementById('apPayrollCycleSelect');
    sel.innerHTML = '<option value="' + cycles.current + '">This pay cycle (' + cycles.current + ')</option>' + '<option value="' + cycles.next + '">Next pay cycle (' + cycles.next + ')</option>';
    apPayrollCycle = cycles.current;
    sel.value = apPayrollCycle;
    await refreshPayrollRun();
  }
  const apPayrollCycleSelect = document.getElementById('apPayrollCycleSelect');
  if (apPayrollCycleSelect) apPayrollCycleSelect.addEventListener('change', () => { apPayrollCycle = apPayrollCycleSelect.value; refreshPayrollRun(); });
  async function refreshPayrollRun() {
    const statusLine = document.getElementById('apPayrollStatusLine');
    statusLine.textContent = 'Loading…';
    try {
      const res = await fetch('/api/attendance/payroll/runs/' + encodeURIComponent(apPayrollCycle));
      const data = await res.json();
      renderPayrollRun(data.run);
    } catch (err) { statusLine.textContent = 'Could not load.'; }
  }
  function renderPayrollRun(run) {
    document.getElementById('apPayrollStatusLine').textContent = 'Status: ' + run.status;
    const stepsEl = document.getElementById('apPayrollStepsList');
    const order = ['freeze', 'exceptions', 'lop', 'earnings', 'statutory', 'variance', 'approve', 'disburse'];
    stepsEl.innerHTML = order.map((step) => {
      const done = run.steps[step] && run.steps[step].done;
      let extra = '';
      if (step === 'approve') {
        const tiers = ['hr', 'hrHead', 'md'];
        extra = tiers.map((t) => {
          const got = run.approvals && run.approvals[t];
          return '<button type="button" class="plain" data-ap-payroll-approve-tier="' + t + '"' + (got ? ' disabled' : '') + ' style="margin-right:6px">' +
            (got ? '✓ ' + t : 'Sign as ' + t) + '</button>';
        }).join('');
      }
      return '<div class="ap-row"><div class="ap-row-main">' + (done ? '✓ ' : '') + PAYROLL_STEP_LABELS[step] +
        (run.steps[step] ? '<div class="ap-row-sub">' + new Date(run.steps[step].at).toLocaleString() + ' · ' + escapeHtml(run.steps[step].by || '') + '</div>' : '') + '</div>' +
        '<div>' + extra + (step !== 'approve' && !done ? '<button type="button" class="plain" data-ap-payroll-step="' + step + '">Run</button>' : '') + '</div></div>';
    }).join('');
    document.getElementById('apPayrollEmployeeList').innerHTML = (run.employeePayroll || []).length
      ? run.employeePayroll.map((r) => '<div class="wf-site-alias-chip" style="width:100%;justify-content:space-between"><span>' + escapeHtml(r.empName) + ' — Net ₹' + r.netPay + '</span></div>').join('')
      : '<div class="wf-rem-empty">Run the "LOP" step to compute this.</div>';
    document.getElementById('apPayrollExceptionsList').innerHTML = (run.exceptions || []).length
      ? run.exceptions.map((e) => '<div class="wf-site-alias-chip" style="width:100%"><span>' + escapeHtml(e.empCode) + ' - single punch on ' + e.dates.join(', ') + '</span></div>').join('')
      : '<div class="wf-rem-empty">None found yet.</div>';
    const v = run.variance;
    document.getElementById('apPayrollVarianceLine').textContent = v
      ? ('Current: ₹' + v.currentTotal + (v.prevTotal != null ? ' · Previous: ₹' + v.prevTotal + ' · Δ ₹' + v.delta : ' · No previous cycle to compare.'))
      : 'Run the "Variance" step to compute this.';
    ['bank-advice', 'salary-register', 'pf-ecr', 'esic'].forEach((kind) => {
      const id = 'apExport' + kind.split('-').map((s) => s[0].toUpperCase() + s.slice(1)).join('');
      const el = document.getElementById(id);
      if (el) el.href = '/api/attendance/payroll/runs/' + encodeURIComponent(apPayrollCycle) + '/export/' + kind;
    });
  }
  document.addEventListener('click', (e) => {
    const stepBtn = e.target.closest('[data-ap-payroll-step]');
    if (stepBtn) {
      withBusy(stepBtn, () => fetch('/api/attendance/payroll/runs/' + encodeURIComponent(apPayrollCycle) + '/steps/' + stepBtn.dataset.apPayrollStep, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not run step.'); return result; }),
        (result) => renderPayrollRun(result.run), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
      return;
    }
    const tierBtn = e.target.closest('[data-ap-payroll-approve-tier]');
    if (tierBtn) {
      withBusy(tierBtn, () => fetch('/api/attendance/payroll/runs/' + encodeURIComponent(apPayrollCycle) + '/steps/approve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier: tierBtn.dataset.apPayrollApproveTier })
      }).then((r) => r.json()).then((result) => { if (!result.ok) throw new Error(result.error || 'Could not record sign-off.'); return result; }),
        (result) => renderPayrollRun(result.run), { toastFn: (msg) => alert(msg), resetAfterSuccess: true });
    }
  });

  window.__apInitDrawerAccess = initDrawerAccess;
  window.__apLoadHub = loadHub;
  window.__apLoadSectionAccess = loadSectionAccess;
  window.__apLoadHods = loadHods;
  window.__apLoadLocations = loadLocations;
  window.__apLoadHolidays = loadHolidays;
  window.__apLoadLeaveAssign = loadLeaveAssign;
  window.__apLoadShifts = loadShifts;
  window.__apLoadFaces = loadFaces;
  window.__apLoadLeaveRequests = loadLeaveRequestsPage;
  window.__apLoadWfhRequests = loadWfhRequestsPage;
  window.__apLoadOutdoor = loadOutdoor;
  window.__apLoadOverview = loadOverview;
  window.__apLoadReports = loadReports;
  window.__apLoadAudit = loadAudit;
  window.__apLoadSalary = loadSalary;
  window.__apLoadPayroll = loadPayroll;
  // Test-only hook (same convention as employeeAuthService's own
  // __waitForLastBackgroundSendForTest) - detectBestFace is otherwise a
  // module-private closure, never reachable from outside this IIFE.
  if (window.__exposeDetectBestForTest) window.__detectBestFaceForTest = detectBestFace;
})();
