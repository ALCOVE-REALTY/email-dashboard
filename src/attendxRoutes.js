// AttendX (handover §7) - the employee/manager-facing app, a SEPARATE
// surface from WI's own hrAuth-gated /api/workforce (regular employees
// have no HR login at all - see employeeAuthService.js's own header).
// Mounted bare at /api/attendx/* in server.js (no hrAuth.requireHrAuth -
// this is public, gated per-route below instead, same shape
// interviewPublicRoutes.js already uses for its own no-HR-login surface).
const express = require('express');
const router = express.Router();
const employeeAuthService = require('./attendancePayroll/employeeAuthService');
const apStore = require('./attendancePayroll/apStore');
const deviceBindingService = require('./attendancePayroll/deviceBindingService');
const punchService = require('./attendancePayroll/punchService');
const leaveService = require('./attendancePayroll/leaveService');
const leaveRequestService = require('./attendancePayroll/leaveRequestService');
const outdoorRequestService = require('./attendancePayroll/outdoorRequestService');
const coLedgerService = require('./attendancePayroll/coLedgerService');
const payrollService = require('./attendancePayroll/payrollService');
const payCycleService = require('./attendancePayroll/payCycleService');
const reportsService = require('./attendancePayroll/reportsService');
const apHolidaysService = require('./attendancePayroll/apHolidaysService');
const apBridgeService = require('./attendancePayroll/apBridgeService');
const hodService = require('./attendancePayroll/hodService');
const attemptNonceService = require('./attendancePayroll/attemptNonceService');
// AttendX Web Push PWA (2026-12, feature/push-notifications) - its own
// standalone module (pushService.js), never piled into any existing
// service file - see that file's own header.
const pushService = require('./attendancePayroll/pushService');
// Team Reports PDF export (section H) - the SAME generic table-PDF builder
// Automated Workflows' own table-attachment feature already uses.
const pdfReport = require('./pdfReport');
const fs = require('fs');
const path = require('path');
const basePath = require('./basePath');
const assetVersions = require('./assetVersions');

// ---------------- "Copy, don't rebuild" bridge (your own direct
// instruction) - the demo's own HTML/CSS/JS, served unchanged, with only
// a few top-level DATA globals (ME/EMPS/PUNCHES/LEAVES/HOL/HOLT so far)
// substituted with real data server-side (apBridgeService.js's own header
// explains why this has to happen server-side, not via a client bridge
// script). Served from THIS router (not server.js) so mounting it needs
// no change to any file outside AttendX's own surface. ----------------
// AttendX is phone-only (direct instruction) - same established device-width
// pattern as /workforce.html and /login in server.js (see MOBILE_USER_AGENT
// there): a real phone (by User-Agent) or the iframe's own ?embedded=1 request
// gets the real app directly; any other (desktop) request gets the shared
// shell (src/views/attendx-shell.html), which iframes this SAME URL with
// ?embedded=1 appended, clamped to a fixed phone width. The session check
// happens on every request regardless of embedded/UA - a query string can
// never bypass auth.
const MOBILE_USER_AGENT = /Mobi|Android|iPhone|iPad|iPod/i;
router.get('/app', async (req, res) => {
  // A friendly redirect back to the real login page here, never the
  // shared requireEmployeeAuth middleware's plain JSON 401 - this route
  // serves an actual page a person navigates to directly, not an API call.
  const session = await employeeAuthService.readSession(req);
  if (!session) return res.redirect('/attendx');
  // FACE PUNCH BUG FIX (2026-12) - a browser/iframe hard-reload doesn't
  // reliably bypass cache for a nested frame's own document the same way
  // it does for a top-level navigation; this shell must always be
  // re-fetched so a just-restarted server's updated engine bootstrap
  // (version-stamped script src below) actually reaches the page.
  res.set('Cache-Control', 'no-store');
  const isMobileDevice = MOBILE_USER_AGENT.test(req.headers['user-agent'] || '');
  // Live base-path incident (2026-12): both pages were served via a plain
  // res.sendFile, which never runs basePath.js's withBasePath() - so
  // window.__APP_BASE__ was never set on the real employee app page and
  // its <script src="/..."> / <link href="/..."> markup never got the
  // platform's /p/<slug>/ prefix, only the raw root path. Same class of
  // bug as the console-preview fix (2be2b93) - route through
  // basePath.sendHtml instead, same as every other HTML page this app
  // serves.
  if (req.query.embedded === '1' || isMobileDevice) {
    return basePath.sendHtml(req, res, path.join(__dirname, 'views', 'attendx-demo.html'), assetVersions.rewriteAssetVersions);
  }
  basePath.sendHtml(req, res, path.join(__dirname, 'views', 'attendx-shell.html'), assetVersions.rewriteAssetVersions);
});
router.get('/demo-engine.js', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const { script, timing } = await apBridgeService.buildTemplatedEngineScript(req.apEmployee.empCode);
    res.set('Content-Type', 'application/javascript; charset=utf-8');
    res.set('Cache-Control', 'no-store'); // this employee's own real data - never cached/shared
    // ESS LIVE POLISH item 2 (2026-12, Owner decision #3) - standard
    // Server-Timing response header so the real per-request latency
    // breakdown is visible (browser devtools Network panel, curl -i, any
    // APM that reads this header) without needing debug logging. Values
    // come straight from apBridgeService's own hrtime measurements around
    // the item 2 perf fix - never estimated/hardcoded here.
    if (timing) {
      res.set('Server-Timing', [
        'empsMap;dur=' + timing.empsMap.toFixed(1),
        'parallel;dur=' + timing.parallel.toFixed(1),
        'substitute;dur=' + timing.substitute.toFixed(1),
        'total;dur=' + timing.total.toFixed(1)
      ].join(', '));
    }
    res.send(script);
  } catch (err) {
    res.status(500).set('Content-Type', 'application/javascript').send('console.error(' + JSON.stringify('AttendX bridge failed to load: ' + err.message) + ');');
  }
});
router.get('/demo.css', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo.css'));
});
// ESS UI THEME (direct instruction, 2026-12-17) - a colors/icons-only layer
// loaded after demo.css, ESS shell only (src/views/attendx-demo.html). Same
// posture as /demo.css above: a static, non-sensitive asset, no auth needed.
router.get('/ess-theme.css', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'attendx-demo', 'ess-theme.css'));
});
// MANAGER PANEL (2026-12) - new structural CSS for manager mode's own
// content area (tiles grid, skeleton, switch transition). Same static,
// non-sensitive-asset posture as /demo.css and /ess-theme.css above.
router.get('/manager-panel.css', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'attendx-demo', 'manager-panel.css'));
});
// ESS FIX ROUND 2 (2026-12, item 4) - safe-area/overscroll structural CSS,
// kept in its own file for the same reason as /manager-panel.css above
// (ess-theme.css is colors/icons-only by direct instruction; demo.css is
// the untouched, byte-for-byte synced pristine copy). Same static,
// non-sensitive-asset posture as the routes above.
router.get('/ess-viewport.css', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'attendx-demo', 'ess-viewport.css'));
});
// FACE_SECURITY.md #3 (2026-12-13, direct instruction) - public/js/attendx.js
// is a plain static asset (no server-side templating bridge like
// demo-engine.js's own POLICY.debugPunch) - this tiny public route is its
// equivalent: a real, non-sensitive boolean read from the SAME real source
// of truth (punchService.debugPunchEnabled() - AP_DEBUG_PUNCH=1 AND
// non-production), never a client-side hostname guess. No auth needed (same
// posture as /demo.css above) - reveals nothing about any employee or data.
// Production (NODE_ENV==='production') gets a plain 404 - not even the shape
// of this route (let alone a real boolean value) is exposed there, so a
// production client/attacker learns nothing about a debug-mode mechanism
// existing at all (direct instruction, 2026-12). attendx.js's own
// debugPunchAllowed() already fails closed (false) on ANY fetch/parse error,
// so a 404-with-no-body degrades to the exact same safe default it already
// handles - no client-side change needed.
//
// LIVE BUG FIX (2026-12) - this route's own existence-check used to be
// AP_LOCAL_STORE=1 (same as debugPunchEnabled() itself used to require),
// found live to surface the debug/calibration UI on an ordinary local dev
// run with AP_LOCAL_STORE=1 set for completely unrelated reasons. Now
// gated on NODE_ENV alone - any non-production environment gets a real
// {debugPunch:<value>} body (false is a perfectly safe thing to reveal
// outside production; only the mechanism's existence in PRODUCTION was
// ever the actual secret), and debugPunchEnabled() itself (AP_DEBUG_PUNCH
// required) decides whether that value is true.
router.get('/debug-flags', (req, res) => {
  if (process.env.NODE_ENV === 'production') { res.status(404).end(); return; }
  res.json({ debugPunch: punchService.debugPunchEnabled() });
});
router.get('/bridge-write.js', employeeAuthService.requireEmployeeAuth, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'attendx-demo', 'apBridgeWrite.js'));
});

// LOGIN FLOW redesign (2026-12) - the client IP for the per-IP attempt
// limit: server.js sets no 'trust proxy', so req.ip is Caddy's own address;
// the first X-Forwarded-For hop (set by Caddy) is the real client. The
// per-device limit (deviceId) backs it up if that header is ever missing.
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.ip || (req.socket && req.socket.remoteAddress) || null;
}

router.post('/auth/request-otp', async (req, res) => {
  const body = req.body || {};
  const result = await employeeAuthService.requestOtp(body.phone, { ip: clientIp(req), deviceId: body.deviceId || null });
  if (!result.ok) return res.status(result.status || 400).json(result);
  res.json(result);
});

router.get('/auth/otp-send-status', async (req, res) => {
  const result = await employeeAuthService.getOtpSendStatus(req.query.phone);
  res.json(result);
});

// Both routes below are wrapped in try/catch (2026-12, live-incident fix) -
// without it, any throw past this point (requireSecret() in issueSession
// if AP_EMP_SESSION_SECRET is unset, or any device-binding/SQL error) was
// an UNHANDLED PROMISE REJECTION (Express 4 does not auto-catch an async
// handler's rejection) with no response ever sent - the client's fetch
// eventually aborts on its own 15s timeout and falls back to its generic
// "couldn't verify" text, while in Node 15+ the default unhandledRejection
// behavior is to crash the whole process, not just fail this one request.
// The user-facing text is unchanged either way; what changes is that it
// now arrives as a fast, clean response instead of a hang/crash, and the
// real cause is logged server-side (message only, never a value) so it is
// not a silent, unverified guess.
router.post('/auth/verify-otp', async (req, res) => {
  const { phone, code, deviceId } = req.body || {};
  try {
    const result = await employeeAuthService.verifyOtp({ phone, code, deviceId });
    if (!result.ok) return res.status(result.status || 400).json(result);
    // Part C device binding - a successful OTP is NOT enough on its own to
    // issue a session from a device this employee hasn't used before; see
    // deviceBindingService.js's own header for the full first-bind / change-
    // request flow.
    const deviceCheck = await deviceBindingService.checkDeviceAndMaybeBind(result.empCode, deviceId, req.headers['user-agent']);
    if (!deviceCheck.ok) return res.status(403).json({ ok: false, error: deviceCheck.error });
    await employeeAuthService.issueSession(req, res, { empCode: result.empCode, deviceId, phone: result.phone });
    res.json({ ok: true });
  } catch (err) {
    console.error('[attendx verify-otp] failed:', err.message);
    res.status(500).json({ ok: false, error: "We couldn't verify the OTP right now. Please try again." });
  }
});

router.post('/auth/verify-one-time-code', async (req, res) => {
  const { code, deviceId } = req.body || {};
  try {
    const result = await employeeAuthService.verifyOneTimeCode({ code, deviceId });
    if (!result.ok) return res.status(400).json(result);
    const deviceCheck = await deviceBindingService.checkDeviceAndMaybeBind(result.empCode, deviceId, req.headers['user-agent']);
    if (!deviceCheck.ok) return res.status(403).json({ ok: false, error: deviceCheck.error });
    await employeeAuthService.issueSession(req, res, { empCode: result.empCode, deviceId });
    res.json({ ok: true });
  } catch (err) {
    console.error('[attendx verify-one-time-code] failed:', err.message);
    res.status(500).json({ ok: false, error: "We couldn't sign you in right now. Please try again." });
  }
});

router.post('/auth/logout', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const result = await employeeAuthService.logout(req, res);
  res.json(result);
});

router.get('/me', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const emp = await employeeAuthService.findEmployeeByCode(req.apEmployee.empCode);
  if (!emp) return res.status(404).json({ error: 'Employee not found.' });
  res.json({ ok: true, empCode: emp.employeeId, name: emp.name, department: emp.department, designation: emp.designation });
});

// ---------------- Profile ("More" sheet - demo's own essMore: Employee ID/
// Department/Company/Work location/Shift/Approver/Face attendance/DOJ) ----------------
router.get('/profile', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const emp = await employeeAuthService.findEmployeeByCode(req.apEmployee.empCode);
  if (!emp) return res.status(404).json({ ok: false, error: 'Employee not found.' });
  const ruleVersionEngine = require('./attendancePayroll/ruleVersionEngine');
  const faceTemplateService = require('./attendancePayroll/faceTemplateService');
  const todayYmd = payCycleService.ymd(new Date());
  const [shift, faceMeta, hod] = await Promise.all([
    ruleVersionEngine.shiftOf(req.apEmployee.empCode, todayYmd).catch(() => null),
    faceTemplateService.getMeta(req.apEmployee.empCode).catch(() => null),
    hodService.hodOf(req.apEmployee.empCode).catch(() => null)
  ]);
  res.json({
    ok: true,
    empCode: emp.employeeId, name: emp.name, department: emp.department, designation: emp.designation,
    company: emp.company || null, companyLocation: emp.companyLocation || null,
    doj: emp.doj || null,
    // Employee-wise HOD redesign (2026-12, direct instruction) - this
    // employee's own real approver, 100% auto from Employee Data's own
    // "HOD-1 ID" (hodService.hodOf), never the old reportingDoer field.
    // No resolvable HOD (blank/inactive/unknown code) -> falls back to
    // "HR" (per direct instruction), never a blank/guessed name.
    approver: hod ? hod.name : 'HR',
    shift: shift ? { code: shift.code, start: shift.s, end: shift.e, off: Boolean(shift.off) } : null,
    // Never the encrypted template/thumbnail itself - status + date only.
    faceRegistered: Boolean(faceMeta), faceRegisteredAt: faceMeta ? faceMeta.registeredAt : null
  });
});

// ---------------- ESS LIVE POLISH item 4 (2026-12, Owner decision #2) -
// profile photo (real SQL storage, apProfilePhotoSqlService.js). Hidden
// entirely behind AP_ESS_PROFILE_PHOTO_ENABLED (default off, same flag
// the client's own POLICY.photoEnabled is bridged from) - every route
// below 404s outright (not even a 403 - the route's own existence isn't
// revealed) while the flag is off, same posture as the debug-punch route
// in production. PUT/DELETE are own-emp_code-only BY CONSTRUCTION (no
// :empCode param at all - always req.apEmployee.empCode, no exceptions,
// not even for a HOD/manager). GET allows the caller's own code OR a
// reportee's, reusing effectiveApproverService.teamOf() - the SAME
// reporting-chain scoping /manager/team-requests above already uses -
// never a second, separately-invented scoping mechanism. The HR-console
// (Owner/Full access tier) equivalent GET lives in
// attendancePayrollRoutes.js instead (that surface's own hrAuth/
// sectionAccessService, not this one). ----------------
const apProfilePhotoSqlService = require('./attendancePayroll/sql/apProfilePhotoSqlService');

function requirePhotoFeatureEnabled(req, res, next) {
  if (!apProfilePhotoSqlService.isProfilePhotoFeatureEnabled()) return res.status(404).json({ ok: false, error: 'Not found.' });
  next();
}

// Accepts either a bare base64 string or a data: URL (data:image/jpeg;base64,...)
// - the client's own essPhotoSave() sends a canvas.toDataURL() result
// unchanged, so stripping an optional data: prefix here (rather than
// requiring the client to do it) keeps that call site a one-line PUT.
function decodeBase64Photo(raw) {
  const str = String(raw || '');
  const m = /^data:([^;]+);base64,(.+)$/s.exec(str);
  if (m) return { mimeFromDataUrl: m[1], buffer: Buffer.from(m[2], 'base64') };
  return { mimeFromDataUrl: null, buffer: Buffer.from(str, 'base64') };
}

router.put('/photo', requirePhotoFeatureEnabled, employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const empCode = req.apEmployee.empCode;
  const { photo } = req.body || {};
  if (!photo) return res.status(400).json({ ok: false, error: 'photo is required.' });
  const { mimeFromDataUrl, buffer } = decodeBase64Photo(photo);
  const mime = (req.body && req.body.mime) || mimeFromDataUrl;
  try {
    await apProfilePhotoSqlService.setPhoto(empCode, { mime, buffer, updatedBy: empCode });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/photo', requirePhotoFeatureEnabled, employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const empCode = req.apEmployee.empCode;
  try {
    const result = await apProfilePhotoSqlService.deletePhoto(empCode, empCode);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/photo/:empCode', requirePhotoFeatureEnabled, employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const me = req.apEmployee.empCode;
  const target = req.params.empCode;
  try {
    if (target !== me) {
      const effectiveApproverService = require('./attendancePayroll/effectiveApproverService');
      const team = await effectiveApproverService.teamOf(me).catch(() => []);
      const isMyReportee = team.some((e) => e.employeeId === target);
      if (!isMyReportee) return res.status(403).json({ ok: false, error: 'You can only view your own photo or your own reportees’ photos.' });
    }
    const photo = await apProfilePhotoSqlService.getPhoto(target);
    if (!photo) return res.status(404).json({ ok: false, error: 'No photo set.' });
    res.set('Content-Type', photo.mime);
    res.set('Cache-Control', 'no-store'); // this employee's own personal data - never cached/shared
    res.send(photo.photo);
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load photo.' });
  }
});

router.get('/punch/status', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const state = await punchService.todayState(req.apEmployee.empCode);
  res.json({ ok: true, state });
});

router.get('/punch/history', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const rows = await punchService.listForEmployee(req.apEmployee.empCode, { limit: 30 });
  res.json({ ok: true, items: rows });
});

// FACE_SECURITY.md #4 (request replay/tampering, 2026-12) - a fresh,
// single-use, short-TTL nonce the client fetches immediately before EVERY
// real POST /punch attempt (the initial submission, and each
// requiresChallenge/requiresBetterLight resubmission within the same
// punchSheet() window - see attemptNonceService.js's own header for why
// this is per-submission, not per-window).
router.get('/punch/nonce', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const issued = await attemptNonceService.issueNonce(req.apEmployee.empCode);
  res.json({ ok: true, nonce: issued.nonce, expiresInSeconds: issued.expiresInSeconds });
});

// The one punch endpoint - server time, server-side face re-verify, no
// image stored, no edit/delete endpoint exists anywhere for any role.
// FACE_SECURITY.md #3 (2026-12-13, direct instruction) - "server-e user-agent
// desktop/virtual-camera hint" - the real security boundary for the
// client's own isMobileUA() check (demo-engine.js/attendx.js's own copies
// are UX only; a modified/hacked client could lie). Same mobile-UA
// signature list as both clients' own isMobileUA(). There is no reliable
// server-visible "virtual camera" signal without client cooperation (no
// device label reaches the server) - a non-mobile User-Agent is the one
// real, non-spoofable-by-omission signal available here.
const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile|BlackBerry|IEMobile|Opera Mini/i;
router.post('/punch', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { type, lat, lng, accuracyM, faceDescriptors, antiSpoofFrames, challengeToken, challengeYaws, clientTimestamp, attemptId, sfaceFrames, nonce } = req.body || {};
  // Exempt only on a genuine local test store (apStore.isLocalStoreEnabled()
  // AND non-production - same belt-and-braces pair every other local-dev-
  // only gate in this feature uses, AP_LOCAL_STORE alone is never trusted
  // on its own), deliberately INDEPENDENT of the debug/calibration panel
  // flag (AP_DEBUG_PUNCH) - a desktop developer doing ordinary local
  // testing (AP_LOCAL_STORE=1, AP_DEBUG_PUNCH unset) must still be exempt
  // from this check, same as before the calibration-panel fix (LIVE BUG
  // FIX regression, 2026-12 - these two were briefly, incorrectly
  // conflated onto the same flag). Runs BEFORE the nonce check - cheapest
  // gate first, same reasoning.
  const localTestExempt = apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
  if (!localTestExempt && !MOBILE_UA_RE.test(req.headers['user-agent'] || '')) {
    await punchService.logRejection(req.apEmployee.empCode, 'desktop_user_agent');
    return res.status(400).json({ ok: false, desktopBlocked: true, error: 'Please punch from your mobile phone.' });
  }
  // FACE_SECURITY.md #4 (direct instruction, 2026-12) - a missing/invalid/
  // reused/expired nonce is a network/replay-layer problem, never a face
  // mismatch - distinct wording ("Network issue", not "Unauthorized face
  // found") and `invalidNonce: true` so the client never treats it as a
  // real face-verification attempt (demo-engine.js's confirmPunch() shows
  // this immediately, outside the 2-try patience window, and does not count
  // it). This check runs BEFORE punchService.recordPunch is ever called, so
  // it structurally never reaches recordFaceMismatch/recordSpoofRejection -
  // never counted toward the 10-fail cooldown or the 3-spoof/day auto-block.
  const nonceOk = await attemptNonceService.consumeNonce(nonce, req.apEmployee.empCode);
  if (!nonceOk) {
    await punchService.logRejection(req.apEmployee.empCode, 'invalid_nonce');
    return res.status(400).json({ ok: false, invalidNonce: true, error: 'Network issue — please try again.' });
  }
  const result = await punchService.recordPunch({
    empCode: req.apEmployee.empCode, type, lat, lng, accuracyM,
    faceDescriptors, antiSpoofFrames, challengeToken, challengeYaws, clientTimestamp, attemptId, sfaceFrames
  });
  if (result.requiresChallenge) return res.json(result); // not an error - client resubmits with the challenge
  if (result.requiresBetterLight) return res.json(result); // not an error - client silently recaptures and resubmits, no counter incremented
  if (!result.ok) return res.status(400).json(result);
  // Bug-fix (2026-12-15, direct instruction, privacy) - result.record carries
  // forensic-only fields (face score/distance, the live async SFace verify
  // status) meant for HR/audit use only; the employee's own browser must
  // never receive them. Sanitized here, not in punchService.recordPunch
  // itself, so every other (HR-facing) caller of recordPunch - calibration
  // tooling, tests - still gets the real record unchanged.
  const safeResult = result.record ? Object.assign({}, result, { record: punchService.sanitizeRecordForEmployee(result.record) }) : result;
  res.json(safeResult);
});

// ANTI-SPOOF CALIBRATION MODE (2026-12, direct instruction) - local-store
// ONLY, double-gated: punchService.recordCalibrationAttempt itself hard-
// refuses outside AP_LOCAL_STORE, and this route checks it too (same
// belt-and-braces convention as the /faces registration route) so a
// production call never even reaches the service function. Never a real
// punch, never touches block/flag/cooldown counters.
router.post('/punch/calibrate', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  // FUTURE-PROOF FIX (2026-12, direct instruction) - 404s outright (the
  // route does not appear to exist at all, same "reveal nothing" posture
  // as GET /debug-flags above) whenever debug mode is off (AP_DEBUG_PUNCH
  // unset, or production - punchService.debugPunchEnabled() already
  // covers both) OR AP_PILOT_MODE=1 - the real pilot's real employee data
  // must never be reachable here even if AP_DEBUG_PUNCH were ever
  // mistakenly set in that environment. AP_LOCAL_STORE=1 is SEPARATELY,
  // independently still required too (calibration data must never be
  // written to the real production/pilot store) - same 404 either way, no
  // distinction revealed between "debug mode off" and "no local store".
  if (!punchService.debugPunchEnabled() || process.env.AP_PILOT_MODE === '1' || !apStore.isLocalStoreEnabled()) {
    return res.status(404).end();
  }
  const { faceDescriptors, antiSpoofFrames, label, condition } = req.body || {};
  const result = await punchService.recordCalibrationAttempt({ empCode: req.apEmployee.empCode, faceDescriptors, antiSpoofFrames, label, condition });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// ---------------- Attendance / Att. Card (own records only - mirrors
// reportsService's admin report, scoped to req.apEmployee.empCode, never
// an arbitrary empCode from the client) - both the Attendance screen's
// day list and the Att. Card screen render from this SAME report, never
// two separate computations of the same thing ----------------
// cycleKey is the cycle's own start date (ymd, always a 25th) - the SAME
// convention /payslip already uses for its own ?cycle= param, so the demo's
// own cycle switcher (cycbar) can reuse one shared key shape everywhere.
function cycleRangeFor(cycleKey, now) {
  now = now || new Date();
  const start = cycleKey ? new Date(cycleKey + 'T00:00:00') : payCycleService.cycleStartForDate(now);
  const from = payCycleService.ymd(start);
  const cycleEnd = payCycleService.ymd(payCycleService.cycleEndForDate(start));
  const today = payCycleService.ymd(now);
  const to = cycleEnd > today ? today : cycleEnd; // never report into the future, even for the current cycle
  return { from, to };
}
// Demo's own CYCLES is a hardcoded, narrative-specific window (a fixed
// start date for the demo's own story) - this is the real equivalent: a
// bounded, always-fresh window of the last 12 cycles + the current one,
// computed from a real Date every call, never hard-coded (same rule
// payCycleService.js's own header already states for cycle dates generally).
const CYCLE_WINDOW_COUNT = 13;
function listRecentCycles(now) {
  now = now || new Date();
  const curStart = payCycleService.cycleStartForDate(now);
  const cycles = [];
  for (let i = CYCLE_WINDOW_COUNT - 1; i >= 0; i--) {
    const start = new Date(curStart.getFullYear(), curStart.getMonth() - i, curStart.getDate());
    const end = payCycleService.cycleEndForDate(start);
    const key = payCycleService.ymd(start);
    cycles.push({
      key, startYmd: key, endYmd: payCycleService.ymd(end),
      label: end.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) + ' cycle',
      open: now >= start && now <= end
    });
  }
  return cycles;
}
router.get('/cycles', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: listRecentCycles(), currentKey: payCycleService.ymd(payCycleService.cycleStartForDate(new Date())) });
});
router.get('/attendance-days', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { from, to } = cycleRangeFor(req.query.cycle);
  try {
    const report = await reportsService.employeeAttendanceReport(req.apEmployee.empCode, from, to);
    res.json({ ok: true, report });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your attendance for this cycle.' });
  }
});

// ---------------- My Analytics - current cycle vs the previous one, plus
// simple averages the shared attendanceEngine/summ doesn't itself expose
// (avgIn/avgH) - computed HERE, at the route level, from the already-
// returned `days` array, never inside the shared engine (kept additive-
// only there - see attendanceEngine.js's own comment on this task's one
// engine change, inM/outM/shiftCode) ----------------
function avgInAndHours(days) {
  const withIn = days.filter((d) => d.inM != null);
  const withHours = days.filter((d) => d.work > 0);
  const avgIn = withIn.length ? Math.round(withIn.reduce((a, d) => a + d.inM, 0) / withIn.length) : null;
  const avgH = withHours.length ? withHours.reduce((a, d) => a + d.work, 0) / withHours.length : 0;
  return { avgIn, avgH };
}
router.get('/analytics', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const cur = cycleRangeFor(req.query.cycle);
  const curStart = new Date(cur.from + 'T00:00:00');
  const prevStart = new Date(curStart.getFullYear(), curStart.getMonth() - 1, curStart.getDate());
  const prev = cycleRangeFor(payCycleService.ymd(prevStart));
  try {
    const [curReport, prevReport] = await Promise.all([
      reportsService.employeeAttendanceReport(req.apEmployee.empCode, cur.from, cur.to),
      reportsService.employeeAttendanceReport(req.apEmployee.empCode, prev.from, prev.to)
    ]);
    const ruleVersionEngine = require('./attendancePayroll/ruleVersionEngine');
    const todayYmd = payCycleService.ymd(new Date());
    const [shift, policy] = await Promise.all([
      ruleVersionEngine.shiftOf(req.apEmployee.empCode, todayYmd).catch(() => null),
      ruleVersionEngine.policyOf(req.apEmployee.empCode, todayYmd).catch(() => null)
    ]);
    res.json({
      ok: true,
      current: Object.assign({}, curReport, { derived: avgInAndHours(curReport.days) }),
      previous: Object.assign({}, prevReport, { derived: avgInAndHours(prevReport.days) }),
      shift, policy
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your analytics for this cycle.' });
  }
});

// Me vs team (demo's own "Me vs team benchmark") - every OTHER active
// colleague in the same department, same cycle, averaged. Capped at the
// first 20 colleagues found - a department benchmark, not an exhaustive
// company-wide one; keeps this on-demand route's own response time bounded
// regardless of department size.
const TEAM_BENCHMARK_MAX_COLLEAGUES = 20;
router.get('/analytics/team-benchmark', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const cur = cycleRangeFor(req.query.cycle);
  try {
    const me = await employeeAuthService.findEmployeeByCode(req.apEmployee.empCode);
    if (!me) return res.status(404).json({ ok: false, error: 'Employee not found.' });
    const employeeService = require('./employeeService');
    const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
    const colleagues = (employees || [])
      .filter((e) => e.status === 'ACTIVE' && e.employeeId !== me.employeeId && (e.department || null) === (me.department || null))
      .slice(0, TEAM_BENCHMARK_MAX_COLLEAGUES);
    const reports = await Promise.all(colleagues.map((e) =>
      reportsService.employeeAttendanceReport(e.employeeId, cur.from, cur.to).catch(() => null)
    ));
    const valid = reports.filter(Boolean);
    const avg = (fn) => (valid.length ? valid.reduce((a, r) => a + fn(r), 0) / valid.length : 0);
    res.json({
      ok: true,
      teamSize: valid.length,
      avgIn: avg((r) => avgInAndHours(r.days).avgIn || 0),
      avgH: avg((r) => avgInAndHours(r.days).avgH),
      punct: avg((r) => r.summary.punct),
      late: avg((r) => r.summary.late),
      co: avg((r) => r.summary.co),
      lop: avg((r) => r.summary.lop),
      attPct: avg((r) => r.summary.attPct)
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load the team benchmark.' });
  }
});

// ---------------- Holidays (read-only here - the single master is owned
// and edited from WI's own Attendance & Payroll -> Holidays page) ----------------
router.get('/holidays', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await apHolidaysService.listHolidays() });
});

// ---------------- Leave / WFH - handover §7 ("apply for leave/WFH") ----------------
router.get('/leave-types', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await leaveService.listLeaveTypes() });
});
router.get('/leave-balances', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const balances = await leaveService.balancesFor(req.apEmployee.empCode);
  balances.CO = await coLedgerService.availableBalance(req.apEmployee.empCode);
  res.json({ ok: true, balances });
});
router.get('/leave-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({ ok: true, items: await leaveRequestService.listForEmployee(req.apEmployee.empCode) });
});
router.post('/leave-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { type, session, from, to, reason, workPlan } = req.body || {};
  const result = await leaveRequestService.createRequest({ empCode: req.apEmployee.empCode, type, session, from, to, reason, workPlan, by: req.apEmployee.empCode });
  if (!result.ok) return res.status(400).json(result);
  // Push notification hook (2026-12, feature/push-notifications) - fire-
  // and-forget, never awaited into the response and never able to fail
  // this request (pushService.notifyNewRequest already resolves the real
  // approver itself and no-ops if the feature is off - see that file).
  pushService.notifyNewRequest({ empCode: req.apEmployee.empCode, type, from, to }).catch((err) => {
    console.error('[attendance-payroll] push notifyNewRequest (leave) failed', err && err.message);
  });
  res.json(result);
});
// Demo's own live preview (lvPrev/lvCalc/lvCheck) BEFORE the form is
// actually submitted - reuses createRequest's own validation (never a
// second, drifting copy of the same rules) and writes nothing.
router.post('/leave-requests/preview', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { type, session, from, to } = req.body || {};
  const result = await leaveRequestService.previewRequest({ empCode: req.apEmployee.empCode, type, session, from, to });
  res.json(result);
});
// Console Phase 2 write-hooks (demo's own cancelReq/resubmit, 'L' key
// only - verified dead for outdoor duty, see leaveRequestService.js's
// own comment) - employee self-service, own request only.
router.post('/leave-requests/:id/cancel', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const record = await leaveRequestService.getRecord(req.params.id);
  if (!record || record.empCode !== req.apEmployee.empCode) return res.status(404).json({ ok: false, error: 'Request not found.' });
  const result = await leaveRequestService.cancelRequest(req.params.id, req.apEmployee.empCode);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/leave-requests/:id/resubmit', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const record = await leaveRequestService.getRecord(req.params.id);
  if (!record || record.empCode !== req.apEmployee.empCode) return res.status(404).json({ ok: false, error: 'Request not found.' });
  const result = await leaveRequestService.resubmitRequest(req.params.id, req.apEmployee.empCode);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Comp-off register (demo's own coCard) - earned/expiry/used/left, for
// THIS employee's own ledger only.
router.get('/co-ledger', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const ledger = await coLedgerService.buildLedger(req.apEmployee.empCode);
    res.json({ ok: true, ledger });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your Comp-off register.' });
  }
});

// ---------------- Outdoor duty requests ----------------
router.get('/outdoor-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const all = await outdoorRequestService.listRecords();
  res.json({ ok: true, items: all.filter((r) => r.empCode === req.apEmployee.empCode) });
});
router.post('/outdoor-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { from, to, duty, place, reason } = req.body || {};
  const result = await outdoorRequestService.createRequest({ empCode: req.apEmployee.empCode, from, to, duty, place, reason, by: req.apEmployee.empCode });
  if (!result.ok) return res.status(400).json(result);
  // Push notification hook (2026-12, feature/push-notifications) - see the
  // same hook on POST /leave-requests above for the full reasoning.
  pushService.notifyNewRequest({ empCode: req.apEmployee.empCode, type: 'OUTDOOR', from, to }).catch((err) => {
    console.error('[attendance-payroll] push notifyNewRequest (outdoor) failed', err && err.message);
  });
  res.json(result);
});

// ---------------- Manager mode (Item 3, 2026-12, direct instruction) -
// real server-side wiring for AttendX ESS's own "Switch to Manager"
// view. Team membership and "who may decide this request" are BOTH
// derived from effectiveApproverService (HR override if set, else
// hodService's real per-employee HOD data) - never the client's own
// claim of who manages whom, and never an email-based HR-console
// permission tier (that stays untouched, HR-only, per direct
// instruction). Self-approval is impossible by construction
// (effectiveApproverOf never resolves to the employee themself) but is
// also checked explicitly below for a clear, specific error rather than
// a generic 403. An employee whose effective approver cannot be
// resolved (no HOD, inactive override target, or self-HOD with no
// override yet) is a known, already-detected state - their requests
// simply never appear in any Manager-mode inbox, and HR decides them
// from the console queue instead (unchanged today).
const effectiveApproverService = require('./attendancePayroll/effectiveApproverService');
const managerPanelService = require('./attendancePayroll/managerPanelService');
const attendanceEngine = require('./attendancePayroll/attendanceEngine');

// ---------------- Manager panel (2026-12, direct instruction -
// "Switch to Manager" live build; docs/attendance-payroll/design/
// attendx-manager-panel-demo.html is a DESIGN reference only, never a
// source of this server logic). One aggregated bootstrap payload per
// request - see managerPanelService.js's own header for why this is a
// deliberately lighter, separate fetch than the rest of AttendX's
// "templated globals, zero extra fetch" bridge pattern. Server-Timing
// header follows the exact same convention /demo-engine.js's own route
// already established (see its own comment above) - never a new style.
router.get('/manager/bootstrap', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const result = await managerPanelService.buildManagerBootstrap(req.apEmployee.empCode);
    res.set('Cache-Control', 'no-store');
    if (result.timing) {
      res.set('Server-Timing', [
        'team;dur=' + result.timing.team.toFixed(1),
        'parallel;dur=' + result.timing.parallel.toFixed(1),
        'compute;dur=' + result.timing.compute.toFixed(1),
        'total;dur=' + result.timing.total.toFixed(1)
      ].join(', '));
    }
    res.json({ ok: true, data: result });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your manager dashboard.' });
  }
});

// Comp-off pending (lazy, NOT part of the bootstrap above - see
// managerPanelService.buildPendingCompOff's own comment for why: its
// 90-day-per-member ledger scan is too slow for the bootstrap's <=500ms
// budget at 100+ team size, a pre-existing apHolidaysService.isHoliday
// N+1, not something this build's other fixes could also close in scope).
// The Approvals tab's Comp-off filter / the Home "+N more" preview call
// this on demand, same lazy/paginated-separately principle the spec
// itself asks for every heavier view.
router.get('/manager/pending-comp-off', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const result = await managerPanelService.buildPendingCompOff(req.apEmployee.empCode);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, data: result });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load pending comp-off.' });
  }
});

// Notification preferences (More tab, section J) - REMOVED (2026-12, rebase
// onto bf9eae9). This route originally persisted a manager-only on/off
// toggle with no real delivery mechanism behind it yet (the client kept its
// own UI hidden). feature/push-notifications has since landed its own real,
// device-scoped, role-aware preference mechanism (stored on the
// push_subscriptions row itself, toggled via push-client.js) for BOTH
// employee and manager - that is now the one real notification-prefs path.
// Keeping this separate, never-actually-shown 'ap-mgr-notif-prefs:<empCode>'
// key/route around would just be confusing dead infrastructure, so it's
// removed rather than left in place.

// Team Reports (section H) - server-side computed, re-verifying the
// effective-approver scope on EVERY call (never trusting a client-supplied
// employee list) - same posture the brief's own export-scoping requirement
// asks for, applied here to the on-screen run too, not just the download.
// Every report type this endpoint actually supports (section H) - an
// unknown/unvalidated type used to just fall through to a generic
// {empCode,name}-only row shape, silently "succeeding" with no real data
// and no error - now a hard, explicit rejection instead.
const KNOWN_REPORT_TYPES = new Set(['attendanceSummary', 'absentDays', 'halfDays', 'lateMarks', 'outdoorDays', 'wfhDays', 'leaveTaken', 'punchLog', 'requests']);
async function scopedReportRows(me, body) {
  const team = await effectiveApproverService.teamOf(me);
  const teamCodes = new Set(team.map((e) => e.employeeId));
  const nameOf = new Map(team.map((e) => [e.employeeId, e.name]));
  // SECURITY (2026-12, Owner review) - a client-supplied empCodes list that
  // names people who are NOT this manager's real reportees (e.g. another
  // manager's team) must be rejected outright, not silently swapped for
  // "run the report over MY OWN full team instead" - that would quietly
  // give back a different manager's worth of data with no indication
  // anything was wrong. Only an EMPTY empCodes list (never explicitly
  // scoped - "my whole team" is the documented default) falls back to the
  // full team; a non-empty list where NONE of the ids are real reportees
  // is a 403, not a silent substitution.
  const requestedRaw = Array.isArray(body.empCodes) ? body.empCodes : [];
  const requestedEmps = requestedRaw.filter((id) => teamCodes.has(id));
  if (requestedRaw.length && !requestedEmps.length) {
    return { error: 'You are not the approver for the requested employee(s).', status: 403 };
  }
  const scope = requestedEmps.length ? requestedEmps : Array.from(teamCodes);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(body.to || '') ? body.to : null;
  if (!from || !to || from > to) return { error: 'Enter a valid From/To date range.', status: 400 };
  const type = body.type;
  if (!KNOWN_REPORT_TYPES.has(type)) return { error: 'Unknown report type.', status: 400 };
  const op = ['gt', 'eq', 'lt'].includes(body.op) ? body.op : 'gt';
  const x = Number.isFinite(Number(body.x)) ? Number(body.x) : 0;
  const CODE_OF_TYPE = { absentDays: 'A', halfDays: 'HD', lateMarks: null, outdoorDays: null, wfhDays: 'WFH', leaveTaken: 'L' };
  const cmp = (n) => (op === 'gt' ? n > x : op === 'eq' ? n === x : n < x);
  const rows = [];
  for (const empCode of scope) {
    const days = await attendanceEngine.evalRange(empCode, from, to);
    if (type === 'attendanceSummary') {
      const summary = attendanceEngine.summ(empCode, days, null);
      rows.push({ empCode, name: nameOf.get(empCode) || empCode, present: summary.P, half: summary.HD, late: summary.late, leave: summary.L, wfh: summary.WFH, absent: summary.A });
      continue;
    }
    if (type === 'punchLog') {
      days.forEach((d) => {
        if (d.status === 'X' || d.status === 'WO' || d.status === 'H') return;
        rows.push({ empCode, name: nameOf.get(empCode) || empCode, date: d.date, status: d.status, inM: d.inM, outM: d.outM, work: d.work });
      });
      continue;
    }
    if (type === 'requests') {
      // Section H's last report type - "Requests (with its own status
      // filter)". Scoped the exact same way as every other type above
      // (team membership re-verified server-side), filtered by date range
      // + an optional status (body.status, 'All' or unset = every status).
      const [leaveRows, outdoorRows] = await Promise.all([leaveRequestService.listRecords(), outdoorRequestService.listRecords()]);
      const statusFilter = body.status && body.status !== 'All' ? body.status : null;
      leaveRows.filter((r) => r.empCode === empCode && r.from <= to && r.to >= from && (!statusFilter || r.status === statusFilter))
        .forEach((r) => rows.push({ empCode, name: nameOf.get(empCode) || empCode, date: r.from, status: r.status, type: r.type, days: r.days }));
      outdoorRows.filter((r) => r.empCode === empCode && r.from <= to && r.to >= from && (!statusFilter || r.status === statusFilter))
        .forEach((r) => rows.push({ empCode, name: nameOf.get(empCode) || empCode, date: r.from, status: r.status, type: 'OUTDOOR', days: null }));
      continue;
    }
    let n = 0;
    if (type === 'absentDays') n = days.filter((d) => d.status === 'A').length;
    else if (type === 'halfDays') n = days.filter((d) => d.status === 'HD').length;
    else if (type === 'lateMarks') n = days.filter((d) => d.lateMark).length;
    else if (type === 'wfhDays') n = days.filter((d) => d.status === 'WFH').length;
    else if (type === 'leaveTaken') n = days.filter((d) => d.status === 'L').length;
    else if (type === 'outdoorDays') n = 0; // outdoor duty isn't part of evalDay's own status set yet - flagged, see final report
    if (cmp(n)) rows.push({ empCode, name: nameOf.get(empCode) || empCode, count: n });
  }
  return { rows, from, to, type };
}
router.post('/manager/reports/run', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const result = await scopedReportRows(req.apEmployee.empCode, req.body || {}).catch(() => ({ error: 'Could not run this report.', status: 400 }));
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  res.json({ ok: true, rows: result.rows.slice(0, 200), total: result.rows.length, truncated: result.rows.length > 200 });
});
function csvEscape(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
// Filename sanitization (Owner review) - `type` reaches here from the
// client's own request body (scopedReportRows only checks it against
// KNOWN_REPORT_TYPES, which IS already a safe whitelist - but this strips
// defensively anyway, so a future new type or a path this check doesn't
// cover can never inject a path-traversal/control/CRLF character into a
// Content-Disposition header). from/to are already regex-locked to
// YYYY-MM-DD by scopedReportRows, so they're inherently safe too, but are
// passed through the same helper for one single, consistent rule.
function sanitizeFilenamePart(s) { return String(s || '').replace(/[^a-zA-Z0-9_-]/g, ''); }
// Shared by both export routes below (CSV and PDF) - one source of truth for
// "what columns does THIS report type have", keyed directly off the
// request's own `type` (never guessed from which fields happen to be
// present on a row - a 'requests' row and a 'punchLog' row both carry a
// `.date` field, so presence-based guessing would have silently shown the
// wrong, half-blank columns for one of them) - so the response can never
// leak an unrelated report type's columns, and the two export formats can
// never silently drift apart from each other.
const REPORT_COLUMNS = {
  attendanceSummary: { head: ['Employee ID', 'Name', 'Present', 'Half day', 'Late', 'Leave', 'WFH', 'Absent'], row: (r) => [r.empCode, r.name, r.present, r.half, r.late, r.leave, r.wfh, r.absent] },
  punchLog: { head: ['Date', 'Employee ID', 'Name', 'Status', 'In', 'Out', 'Hours'], row: (r) => [r.date, r.empCode, r.name, r.status, r.inM, r.outM, r.work != null ? r.work.toFixed(2) : ''] },
  requests: { head: ['Date', 'Employee ID', 'Name', 'Type', 'Status', 'Days'], row: (r) => [r.date, r.empCode, r.name, r.type, r.status, r.days != null ? r.days : ''] }
};
const COUNT_STYLE_COLUMNS = { head: ['Employee ID', 'Name', 'Count'], row: (r) => [r.empCode, r.name, r.count] };
function reportTableShape(type, rows) {
  const shape = REPORT_COLUMNS[type] || COUNT_STYLE_COLUMNS;
  return { head: shape.head, body: rows.map(shape.row) };
}
router.post('/manager/reports/export.csv', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const result = await scopedReportRows(req.apEmployee.empCode, req.body || {}).catch(() => ({ error: 'Could not run this report.', status: 400 }));
  if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
  const { head, body } = reportTableShape(result.type, result.rows);
  const csv = [head, ...body].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const filename = 'Team_' + sanitizeFilenamePart(result.type || 'report') + '_' + sanitizeFilenamePart(result.from) + '_to_' + sanitizeFilenamePart(result.to) + '.csv';
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="' + filename + '"');
  // UTF-8 BOM (section H) so Excel opens this correctly rather than mojibake'd.
  res.send('﻿' + csv);
});
// PDF export (section H) - Alcove-branded header, the date range, and a
// generated-at timestamp. Reuses pdfReport.js's buildTablePdfBuffer (the
// SAME generic table-PDF builder Automated Workflows' own table-attachment
// feature already uses - one PDF engine, not a second one for this report),
// scoped through the exact same scopedReportRows() the CSV export and the
// on-screen run already use - never a second, parallel scoping path.
router.post('/manager/reports/export.pdf', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const result = await scopedReportRows(req.apEmployee.empCode, req.body || {}).catch(() => ({ error: 'Could not run this report.', status: 400 }));
    if (result.error) return res.status(result.status || 400).json({ ok: false, error: result.error });
    const { head, body } = reportTableShape(result.type, result.rows);
    const reportLabel = String(result.type || 'Report').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
    const generatedAt = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const buffer = await pdfReport.buildTablePdfBuffer({
      title: 'Alcove AttendX - ' + reportLabel,
      subtitle: result.from + ' to ' + result.to + '  ·  Generated at ' + generatedAt + ' IST',
      columns: head,
      rows: body,
      footerText: 'Alcove AttendX · Manager report · generated ' + generatedAt + ' IST'
    });
    const filename = 'Team_' + sanitizeFilenamePart(result.type || 'report') + '_' + sanitizeFilenamePart(result.from) + '_to_' + sanitizeFilenamePart(result.to) + '.pdf';
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', 'attachment; filename="' + filename + '"');
    res.send(buffer);
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not generate the PDF report.' });
  }
});

router.get('/manager/team-requests', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  try {
    const me = req.apEmployee.empCode;
    const team = await effectiveApproverService.teamOf(me);
    if (!team.length) return res.json({ ok: true, isManager: false, team: [], leave: [], outdoor: [], compOff: [] });
    const teamCodes = new Set(team.map((e) => e.employeeId));
    const nameOf = new Map(team.map((e) => [e.employeeId, e.name]));

    const [allLeave, allOutdoor] = await Promise.all([
      leaveRequestService.listRecords(),
      outdoorRequestService.listRecords()
    ]);
    const leave = allLeave.filter((r) => r.status === 'Pending' && teamCodes.has(r.empCode));
    const outdoor = allOutdoor.filter((r) => r.status === 'Pending' && teamCodes.has(r.empCode));

    const compOffLists = await Promise.all(team.map((e) =>
      coLedgerService.buildLedger(e.employeeId).then((ledger) =>
        ledger.credits.filter((c) => c.st === 'Pending').map((c) => ({
          empCode: e.employeeId, empName: e.name, date: c.date, days: c.days, exp: c.exp, why: c.why
        }))
      ).catch(() => [])
    ));
    const compOff = [].concat(...compOffLists);

    res.json({
      ok: true,
      isManager: true,
      team: team.map((e) => ({ empCode: e.employeeId, name: e.name })),
      leave, outdoor, compOff
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not load your team requests.' });
  }
});

router.post('/manager/leave-requests/:id/decide', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const me = req.apEmployee.empCode;
  const { decision, remark } = req.body || {};
  const record = await leaveRequestService.getRecord(req.params.id);
  if (!record) return res.status(404).json({ ok: false, error: 'That request no longer exists.' });
  if (record.empCode === me) return res.status(403).json({ ok: false, error: 'You cannot approve your own request.' });
  const eff = await effectiveApproverService.effectiveApproverOf(record.empCode);
  if (eff.empCode !== me) return res.status(403).json({ ok: false, error: 'You are not the approver for this request.' });
  const result = await leaveRequestService.decideRequest(req.params.id, decision, me, remark);
  if (!result.ok) return res.status(400).json(result);
  // Push notification hook (2026-12, feature/push-notifications) - `record`
  // above is the PRE-decision record (type/from/to), fetched before the
  // decision call; using it here rather than result's own updated record
  // is deliberate (decideRequest's own return shape isn't guaranteed to
  // carry every display field this notification needs).
  pushService.notifyRequestDecided({ empCode: record.empCode, type: record.type, from: record.from, to: record.to, decision, id: record.id }).catch((err) => {
    console.error('[attendance-payroll] push notifyRequestDecided (leave) failed', err && err.message);
  });
  res.json(result);
});

router.post('/manager/outdoor-requests/:id/decide', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const me = req.apEmployee.empCode;
  const { decision, approvedFrom, approvedTo, remark } = req.body || {};
  const record = await outdoorRequestService.getRecord(req.params.id);
  if (!record) return res.status(404).json({ ok: false, error: 'That request no longer exists.' });
  if (record.empCode === me) return res.status(403).json({ ok: false, error: 'You cannot approve your own request.' });
  const eff = await effectiveApproverService.effectiveApproverOf(record.empCode);
  if (eff.empCode !== me) return res.status(403).json({ ok: false, error: 'You are not the approver for this request.' });
  const result = await outdoorRequestService.decideRequest(req.params.id, decision, { approvedFrom, approvedTo, remark, by: me });
  if (!result.ok) return res.status(400).json(result);
  // Push notification hook (2026-12, feature/push-notifications) - see the
  // same hook on POST /manager/leave-requests/:id/decide above.
  pushService.notifyRequestDecided({ empCode: record.empCode, type: 'OUTDOOR', from: record.from, to: record.to, decision, id: record.id }).catch((err) => {
    console.error('[attendance-payroll] push notifyRequestDecided (outdoor) failed', err && err.message);
  });
  res.json(result);
});

router.post('/manager/comp-off/:empCode/:date/decide', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const me = req.apEmployee.empCode;
  const target = req.params.empCode;
  const { decision } = req.body || {};
  if (target === me) return res.status(403).json({ ok: false, error: 'You cannot approve your own request.' });
  const eff = await effectiveApproverService.effectiveApproverOf(target);
  if (eff.empCode !== me) return res.status(403).json({ ok: false, error: 'You are not the approver for this request.' });
  const result = await coLedgerService.decideCoCredit(target, req.params.date, decision, me);
  if (!result.ok) return res.status(400).json(result);
  // Push notification hook (2026-12, feature/push-notifications) - see the
  // same hook on POST /manager/leave-requests/:id/decide above. Comp-off
  // has no from/to range (a single date) - from===to is handled by
  // notifyRequestDecided's own formatDateRange (collapses to one date).
  pushService.notifyRequestDecided({ empCode: target, type: 'CO', from: req.params.date, to: req.params.date, decision }).catch((err) => {
    console.error('[attendance-payroll] push notifyRequestDecided (comp-off) failed', err && err.message);
  });
  res.json(result);
});

// ---------------- Payslip (handover's own rule: an employee sees ONLY
// their own, never a report/list of others - no empCode is ever accepted
// from the client, only req.apEmployee.empCode) ----------------
router.get('/payslip', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const cycle = req.query.cycle || payCycleService.currentCycleStartYmd();
  const cycleEnd = payCycleService.ymd(payCycleService.cycleEndForDate(cycle));
  try {
    // Same eligibility this employee would need for the real Payroll Run
    // to include them (ruleVersionEngine.policyOf + a salary revision) -
    // checked here too, since this on-demand endpoint bypasses
    // payrollService.eligibleEmployeeCodes entirely. Without this, an
    // unassigned employee's every day evaluates to 'NA' (not Absent), so
    // the LOP formula would silently show zero deductions - a real gross
    // number with no attendance behind it, never shown to anyone.
    const ruleVersionEngine = require('./attendancePayroll/ruleVersionEngine');
    const salaryService = require('./attendancePayroll/salaryService');
    const [policy, gross] = await Promise.all([
      ruleVersionEngine.policyOf(req.apEmployee.empCode, cycleEnd),
      salaryService.grossInForce(req.apEmployee.empCode, cycle)
    ]);
    if (!policy || gross == null) return res.status(400).json({ ok: false, error: 'Your payroll setup for this cycle is not complete yet. Contact HR.' });
    const payslip = await payrollService.computeOneEmployeePayroll(req.apEmployee.empCode, cycle, cycleEnd);
    res.json({ ok: true, cycle, payslip });
  } catch (err) {
    res.status(400).json({ ok: false, error: 'Could not compute your payslip for this cycle.' });
  }
});

// ---------------- Web Push PWA (2026-12, feature/push-notifications) -
// subscribe/unsubscribe/prefs are per-DEVICE (the endpoint IS the device
// identity - see pushService.js/apPushSqlService.js's own comments), never
// per-account. The public VAPID key is not a secret (see
// pushService.getVapidPublicKey's own comment) but is still only ever
// served to an authenticated employee, same posture as every other route
// in this file. ----------------
router.get('/push/vapid-public-key', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  res.json({
    ok: true,
    enabled: pushService.isPushFeatureEnabled(),
    publicKey: pushService.getVapidPublicKey(),
    // Server-authoritative (never a client-side empCode guess) - gates
    // whether push-client.js even RENDERS the "Send test notification"
    // button in More. Owner review fix (2026-12): this VISIBILITY gate is
    // now the real WI Owner ONLY (sectionAccessService's own isOwnerEmail,
    // via pushService.canSeeTestNotificationButton) - a pilot-listed
    // employee no longer sees this button at all. The /push/test route
    // itself still independently re-checks pushService.canSendTestNotification
    // (Owner OR pilot, deliberately UNCHANGED - see that function's own
    // comment), so this field really is UI-visibility-only.
    canSendTest: await pushService.canSeeTestNotificationButton(req.apEmployee.empCode)
  });
});
router.post('/push/subscribe', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { endpoint, keys, prefs } = req.body || {};
  const p256dh = keys && keys.p256dh;
  const auth = keys && keys.auth;
  const result = await pushService.subscribe({
    empCode: req.apEmployee.empCode, endpoint, p256dh, auth,
    userAgent: req.headers['user-agent'], prefs
  });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
router.post('/push/unsubscribe', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { endpoint } = req.body || {};
  const result = await pushService.unsubscribe({ endpoint });
  res.json(result);
});
router.post('/push/prefs', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const { endpoint, prefs } = req.body || {};
  const result = await pushService.updatePrefs({ empCode: req.apEmployee.empCode, endpoint, prefs });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});
// Real send, gated behind the Owner's/pilot's own explicit tap each time
// (direct instruction) - never automatic, and only ever to the CALLER's
// own subscriptions (never an arbitrary empCode from the client).
router.post('/push/test', employeeAuthService.requireEmployeeAuth, async (req, res) => {
  const me = req.apEmployee.empCode;
  if (!pushService.canSendTestNotification(me)) return res.status(403).json({ ok: false, error: 'Test notifications are owner/pilot-only.' });
  const payload = pushService.buildPayload({
    title: 'AttendX test notification',
    body: 'If you can see this, push notifications are working on this device.',
    tag: 'ap-push-test-' + me,
    url: '/attendx',
    screen: 'my-requests'
  });
  const result = await pushService.sendToEmployee(me, payload, 'requestUpdates');
  res.json(result);
});

// Test-only hook (2026-12) - exposes sanitizeFilenamePart so its own
// targeted test can call the REAL function directly rather than
// re-implementing (and risking silently drifting from) the same regex in
// the test file. Never used by any real request-handling code path.
router.__test__ = { sanitizeFilenamePart };
module.exports = router;
