require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
// Root-absolute URLs in HTML/JS break under a path prefix (/p/<slug>/ on the
// Employee Deploy Platform) - see src/basePath.js.
const basePath = require('./src/basePath');
const assetVersions = require('./src/assetVersions');
const { getAuthUrl, handleCallback, isAuthenticated, getConfigStatus } = require('./src/auth');
const subhDriveAuth = require('./src/subhDriveAuth');
const gmailService = require('./src/gmailService');
const workforceRoutes = require('./src/workforceRoutes');
const insuranceRoutes = require('./src/insuranceRoutes');
const attendancePayrollRoutes = require('./src/attendancePayrollRoutes');
const attendxRoutes = require('./src/attendxRoutes');
const { registerDevLogin } = require('./src/attendancePayroll/devLogin');
const faceRecognitionWorkerPool = require('./src/attendancePayroll/faceRecognitionWorkerPool');
const apAuditMirrorHook = require('./src/attendancePayroll/apAuditMirrorHook');
const hrAuth = require('./src/hrAuth');
const hrUserStore = require('./src/hrUserStore');
const emailService = require('./src/emailService');
const hrAuthAlerts = require('./src/hrAuthAlerts');
const movementTracker = require('./src/movementTracker');
const cacheBus = require('./src/cacheBus');
const snapshotScheduler = require('./src/dailySnapshotScheduler');
const whatsappPollScheduler = require('./src/whatsappPollScheduler');
const sheetsAuth = require('./src/sheetsAuth');
const employeeService = require('./src/employeeService');
// One client for the daily-snapshot lock, shared by the endpoint and the
// in-process scheduler so both claim the same per-day key.
const snapshotRedis = snapshotScheduler.makeRedis();
const interviewPanelRoutes = require('./src/interviewPanelRoutes');
const interviewPublicRoutes = require('./src/interviewPublicRoutes');
const interviewPanelAccessRoutes = require('./src/interviewPanelAccessRoutes');
const interviewPanelAccessService = require('./src/interviewPanelAccessService');
const { buildTablePdfBuffer } = require('./src/pdfReport');

const app = express();
const PORT = process.env.PORT || 3000;

// New WhatsApp gateway (2026-11, direct instruction) - the v1 webhook
// route. MUST be registered (with express.raw, not express.json) BEFORE
// the global express.json() below - X-Wa-Signature verification needs
// the exact raw bytes the gateway signed, and once express.json() has
// consumed the request stream for a path, there is no raw body left to
// re-derive it from. Inert today: whatsappGatewayV1Receive's own handler
// 404s immediately unless WHATSAPP_GATEWAY=new, so this has zero effect
// on anything until the switch is flipped. Not behind hrAuth - the
// gateway itself calls this, not a logged-in HR user; X-Wa-Signature is
// this route's own auth.
app.post(
  require('./src/whatsappGatewayV1Receive').WEBHOOK_PATH,
  express.raw({ type: '*/*', limit: '2mb' }),
  (req, res) => { require('./src/whatsappGatewayV1Receive').handleWebhookRequest(req, res); }
);

// Task 1e (2026-11) - the "Letter logo" upload (Company details settings)
// sends its image as a base64 data URL in a plain JSON body, same
// no-multer/no-new-dependency convention already used for PDF bytes
// elsewhere in this app - Express's own default 100kb JSON limit is too
// small for even a modest logo once base64-inflated, so the global limit
// is raised modestly. Every other route's own body is still well under
// this, so this is a no-op for everything else.
app.use(express.json({ limit: '5mb' }));

app.get('/api/status', (req, res) => {
  const status = getConfigStatus();
  res.json({
    ok: status.ok,
    missing: status.missing,
    runningOnVercel: Boolean(process.env.VERCEL)
  });
});

function configErrorMessage(missing) {
  return (
    'Missing configuration: ' + missing.join(', ') + '.\n\n' +
    'Set these in your environment (Vercel: Project Settings → Environment Variables ' +
    '→ make sure they are enabled for Production → redeploy), then try again.'
  );
}

function requireAuth(req, res, next) {
  const status = getConfigStatus();
  if (!status.ok) {
    return res.status(500).send(configErrorMessage(status.missing));
  }
  if (!isAuthenticated()) {
    return res.redirect('/auth');
  }
  next();
}

app.get('/auth', (req, res) => {
  const status = getConfigStatus();
  if (!status.ok) {
    return res.status(500).send(configErrorMessage(status.missing));
  }
  res.redirect(getAuthUrl());
});

// One-time consent for SUBH's own document storage (subhDriveAuth.js) -
// a completely separate Google identity/scope from the Gmail flow below,
// reusing the SAME registered redirect URI (so no Google Cloud Console
// change is needed) - /oauth2callback tells the two apart by `state`.
app.get('/subh-drive-auth', (req, res) => {
  res.redirect(subhDriveAuth.getAuthUrl());
});

app.get('/oauth2callback', async (req, res) => {
  if (req.query.state === subhDriveAuth.OAUTH_STATE) {
    try {
      const tokens = await subhDriveAuth.handleCallback(req.query.code);
      return res.send(
        '<pre style="white-space:pre-wrap;font-family:monospace;padding:20px;">' +
          'SUBH Drive connected. Copy the value below into this server\'s SUBH_DRIVE_REFRESH_TOKEN ' +
          'environment variable, then restart:\n\n' +
          (tokens.refresh_token || '(no refresh_token returned - remove prior access via ' +
            'https://myaccount.google.com/permissions and try again so Google issues a new one)') +
          '</pre>'
      );
    } catch (err) {
      return res.status(500).send('SUBH Drive authorization failed: ' + err.message);
    }
  }
  try {
    const tokens = await handleCallback(req.query.code);
    if (process.env.VERCEL) {
      // Nothing written here survives past this request on Vercel, so hand
      // the refresh token back once for the user to save as an env var.
      return res.send(
        '<pre style="white-space:pre-wrap;font-family:monospace;padding:20px;">' +
          'Signed in. Copy the value below into this project\'s GOOGLE_REFRESH_TOKEN ' +
          'environment variable on Vercel, then redeploy:\n\n' +
          (tokens.refresh_token || '(no refresh_token returned — remove existing Vercel access via ' +
            'https://myaccount.google.com/permissions and try again so Google issues a new one)') +
          '</pre>'
      );
    }
    res.redirect('/mail');
  } catch (err) {
    res.status(500).send('Authentication failed: ' + err.message);
  }
});

// These HTML documents are the entry point that decides which versioned
// CSS/JS URLs the browser even requests — if the *document* itself gets
// cached (res.sendFile's own defaults, or any CDN in between), a fresh
// asset version on the files themselves never even reaches the client.
// no-store is deliberately more aggressive than the static middleware's
// max-age:0. Every HTML document's own <link>/<script> tags get rewritten
// with each file's real, current content-hash version (assetVersions.js,
// computed once at server start) - no hand-maintained "?v=N" to forget to
// bump, for any JS/CSS file this app serves, on any page.
function sendNoStore(res, filePath) {
  res.set('Cache-Control', 'no-store, must-revalidate');
  if (filePath.endsWith('.html')) return basePath.sendHtml(res.req, res, filePath, assetVersions.rewriteAssetVersions);
  res.sendFile(filePath);
}

// The bare domain is now the link shared with directors, so it goes straight
// to the new login instead of the old Mail Management inbox tool.
app.get('/', (req, res) => {
  res.redirect('/login');
});

app.get('/mail', requireAuth, (req, res) => {
  sendNoStore(res, path.join(__dirname, 'public', 'index.html'));
});

// Workforce Intelligence is gated by the separate email+OTP login below
// (hrAuth), not the Google OAuth used for the Mail Management page above -
// director access shouldn't depend on this app's single Gmail account.
// requireInterviewPanelAccess (not requireHrAuth) - this same shell also
// serves a team member scoped to only the Interview Panel section (see
// hrAuth.js); workforce.js itself narrows what they can see once loaded.
// Deliberately NOT in public/ - Vercel's routing gives an exact-path static
// file priority over the catch-all rewrite to this Express app, which was
// silently bypassing this route's auth check entirely (confirmed via a
// missing X-Powered-By: Express header and a 200 with no session at all).
// Living outside public/ forces every request through this handler.
// On a real desktop, a full admin gets a small wrapper page instead of the
// app itself (workforce-shell.html) - it just iframes the real app back in
// at ?embedded=1, clamped to a phone-width column so workforce.css's own
// mobile @media rules fire for real, without touching that CSS at all. A
// scoped Interview-Panel teammate always gets the app directly, unwrapped,
// on any device - that link's current look and feel is deliberately left
// untouched.
//
// A real phone gets the app directly too, not just a same-size iframe -
// wrapping it still broke native pull-to-refresh, because that gesture is
// recognized on the TOP-level document's own scroll, and the shell's outer
// page is deliberately non-scrolling (see workforce-shell.html) with the
// iframe's own inner scroll never bubbling out to it. Detecting a real
// phone by its User-Agent and skipping the shell for it entirely avoids
// that class of iframe-only quirk altogether, rather than chasing each one.
const MOBILE_USER_AGENT = /Mobi|Android|iPhone|iPad|iPod/i;
// AttendX (handover §7) - public page, no hrAuth (regular employees have
// no HR login). The page itself shows a login (OTP) screen or the app,
// decided client-side by whether /api/attendx/me succeeds.
// AttendX is phone-only (direct instruction) - same desktop-only phone-frame
// treatment as /workforce.html and /login above (see their own comments +
// workforce-shell.html/login-shell.html): a real phone or the iframe's own
// embedded request gets the real page directly, anything else on desktop
// gets the narrow-column shell (src/views/attendx-shell.html) wrapped around it.
app.get('/attendx', (req, res) => {
  const isMobileDevice = MOBILE_USER_AGENT.test(req.headers['user-agent'] || '');
  if (req.query.embedded === '1' || isMobileDevice) {
    return sendNoStore(res, path.join(__dirname, 'src', 'views', 'attendx.html'));
  }
  sendNoStore(res, path.join(__dirname, 'src', 'views', 'attendx-login-shell.html'));
});

// ONE APP, ONE PAGE (2026-12) - a one-time redirect for any old
// `/attendx/app`-style bookmark/link (the real app page has always been
// `/attendx` itself; `/api/attendx/app` is the SEPARATE, still-live route
// Home's own iframe loads - see attendxRoutes.js's own `/app` handler and
// public/js/attendx-login.js's goHome()). No such literal `/attendx/app`
// link was found anywhere in this codebase at the time of this change, but
// the redirect costs nothing and guards against a stale external
// bookmark/QR code pointing at it.
app.get('/attendx/app', (req, res) => res.redirect(301, basePath.basePathFor(req) + '/attendx'));

// APP-SHELL SERVICE WORKER (2026-12) - MERGED: see public/attendx-demo/sw.js's
// own header for exactly what this caches (shell assets only, never /api/*)
// plus Web Push's push/notificationclick handlers (feature/push-notifications)
// - the two halves were combined by the coordinating session into one file,
// served at this single route (the former separate /attendx-push-sw.js route
// is gone - a raw, unsubstituted copy of this file would have left
// __AX_SW_VERSION__/__AX_BASE__ as literal text, so only this templated
// route may ever serve it; push-client.js's own registration call was
// updated to point here too). CACHE_VERSION is this request's own base
// path's shell-asset content hashes, joined - any shell file changing (even
// one byte) bumps it, so `activate` in sw.js evicts every stale cache
// automatically; a deploy that touches nothing shell-related keeps the same
// cache name (no needless re-download for every employee). Cache-Control:
// no-store - a service worker script itself must never be cached by an
// intermediate cache/CDN layer, only by the browser's own SW update
// mechanism, which already does its own byte-for-byte diff on every
// registration.
const SW_SHELL_ASSET_PATHS = [
  '/css/attendx.css', '/css/attendx-login.css', '/js/attendx.js', '/js/attendx-login.js',
  '/js/attendx-data-cache.js', '/fonts/inter/inter-latin.woff2', '/fonts/inter/inter-latin-ext.woff2',
  '/img/alcove-logo-transparent.png'
];
app.get('/attendx-sw.js', (req, res) => {
  const base = basePath.basePathFor(req);
  const versionSeed = SW_SHELL_ASSET_PATHS.map((p) => assetVersions.versionFor(p.replace(/^\//, ''))).join('.');
  let src = fs.readFileSync(path.join(__dirname, 'public', 'attendx-demo', 'sw.js'), 'utf8');
  src = src.split('__AX_SW_VERSION__').join(versionSeed).split('__AX_BASE__').join(base);
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  // Service-Worker-Allowed lets this file (served from the app's static
  // root) control a scope narrower than its own directory would otherwise
  // allow by default - not needed today (registered at /attendx-sw.js,
  // scope /attendx, same directory level) but harmless and future-proofs a
  // later path change.
  res.set('Service-Worker-Allowed', base + '/');
  res.send(src);
});

// PWA manifest (2026-12) - dynamic builder (feature/push-notifications),
// preferred over feature/ess-one-app's static-file stand-in per that
// branch's own header note ("the coordinating session's merge should
// prefer the push branch's own dynamic builder if the two ever disagree on
// a field") - every field is base-path aware (basePathFor(req)), same
// convention as every other HTML page this app serves (see basePath.js's
// own header).
const attendancePayrollPushService = require('./src/attendancePayroll/pushService');
app.get('/attendx-manifest.webmanifest', (req, res) => {
  res.set('Content-Type', 'application/manifest+json; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=300');
  res.json(attendancePayrollPushService.buildWebManifest(basePath.basePathFor(req)));
});

app.get('/workforce.html', hrAuth.requireInterviewPanelAccess, (req, res) => {
  const isScopedInterviewPanel = req.hrUser && req.hrUser.scope === 'interviewPanel';
  const isMobileDevice = MOBILE_USER_AGENT.test(req.headers['user-agent'] || '');
  if (req.query.embedded === '1' || isScopedInterviewPanel || isMobileDevice) {
    return sendNoStore(res, path.join(__dirname, 'src', 'views', 'workforce.html'));
  }
  sendNoStore(res, path.join(__dirname, 'src', 'views', 'workforce-shell.html'));
});

// Same desktop-only phone-frame treatment as /workforce.html above (see
// its comment + workforce-shell.html / login-shell.html): a real phone or
// the iframe's own embedded request gets the real page directly, anything
// else on desktop gets the narrow-column shell wrapped around it.
app.get('/login', (req, res) => {
  const isMobileDevice = MOBILE_USER_AGENT.test(req.headers['user-agent'] || '');
  if (req.query.embedded === '1' || isMobileDevice) {
    return sendNoStore(res, path.join(__dirname, 'public', 'login.html'));
  }
  sendNoStore(res, path.join(__dirname, 'src', 'views', 'login-shell.html'));
});

app.get('/interview-panel-login', (req, res) => {
  sendNoStore(res, path.join(__dirname, 'public', 'interview-panel-login.html'));
});

// Fully public, no session of any kind - a candidate/interviewer isn't a
// user of this system, just someone holding a long random token in the
// URL (verified per-request against the sheet by interviewPublicRoutes,
// not by hrAuth or Google OAuth). The token itself is read client-side
// from the URL path, not used for routing here - same static-shell-plus-
// client-side-token pattern either page needs regardless of which token
// they were sent.
app.get('/interview/candidate/:token', (req, res) => {
  sendNoStore(res, path.join(__dirname, 'public', 'interview-candidate.html'));
});
app.get('/interview/interviewer/:token', (req, res) => {
  sendNoStore(res, path.join(__dirname, 'public', 'interview-interviewer.html'));
});

// Base URL for the admin approval links emailed out below - same
// PUBLIC_BASE_URL-first, host-header-fallback pattern as
// interviewPanelRoutes.js/workforceRoutes.js (see their own comments for
// why PUBLIC_BASE_URL wins over a Vercel/deploy-platform-assigned host).
function publicBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  return req.protocol + '://' + req.get('host') + basePath.basePathFor(req);
}

const HR_ADMIN_EMAIL = hrAuth.normalizeEmail(process.env.HR_ADMIN_EMAIL || 'subhodeep@alcoverealty.in');

app.post('/api/hr-auth/signup', async (req, res) => {
  const email = hrAuth.normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!hrAuth.isValidEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address' });
  }
  if (!hrUserStore.isStrongPassword(password)) {
    return res.status(400).json({ error: 'Password does not meet the requirements above' });
  }
  const result = await hrUserStore.createPendingUser(email, password);
  if (result && result.error === 'exists_approved') {
    return res.status(409).json({ error: 'An account already exists for this email - please log in instead.' });
  }
  if (result && result.error === 'exists_pending') {
    return res.status(409).json({ error: 'A request for this email is already waiting for approval.' });
  }
  if (result && result.error) {
    return res.status(500).json({ error: 'Could not submit your request right now. Please try again.' });
  }
  try {
    const base = publicBaseUrl(req);
    const approveUrl = base + '/api/hr-auth/approve?token=' + encodeURIComponent(hrAuth.createApprovalToken(email, 'approve'));
    const denyUrl = base + '/api/hr-auth/deny?token=' + encodeURIComponent(hrAuth.createApprovalToken(email, 'deny'));
    await emailService.sendAccessRequestEmail(HR_ADMIN_EMAIL, email, approveUrl, denyUrl);
  } catch (err) {
    console.error('[hr-auth] failed to send access-request email:', err.message);
    // The account is already saved as pending either way - an admin who
    // knows to check can still approve it some other way (the "pending
    // sign ups"/"approve <email>" SUBH chat commands, or HR_BOOTSTRAP_ADMIN
    // for the very first account), so this isn't surfaced as a failure to
    // the person signing up. It IS surfaced to the owner though - found
    // live: this used to be console.error only, with no server log access
    // on Alcove Deploy to ever see it.
    await hrAuthAlerts.postAuthAlert(
      '⚠️ Access-request email to ' + HR_ADMIN_EMAIL + ' for ' + email + ' failed to send: ' + err.message +
      ' - use "pending sign ups" / "approve ' + email + '" in SUBH chat instead.'
    );
  }
  res.json({ ok: true, status: 'pending' });
});

// Polled by the sign-up page while it waits - lets that tab show "Request
// Approved" and move itself to the login screen the moment the admin
// actually clicks Approve, without the admin needing to tell anyone.
app.get('/api/hr-auth/signup-status', async (req, res) => {
  const email = hrAuth.normalizeEmail(req.query.email);
  if (!hrAuth.isValidEmail(email)) return res.status(400).json({ error: 'Invalid email' });
  const user = await hrUserStore.getUser(email);
  res.json({ status: user ? user.status : 'none' });
});

function approvalResponseHtml(title, message) {
  return (
    '<!doctype html><html><head><meta charset="utf-8"><title>' + title + '</title>' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;' +
    'background:#F7F5FC;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;}' +
    '.card{background:#fff;border-radius:16px;padding:36px 32px;max-width:420px;text-align:center;' +
    'box-shadow:0 8px 28px rgba(28,32,53,0.12);}' +
    'h1{font-size:20px;color:#1C2035;margin:0 0 12px;}p{color:#5b6169;font-size:14px;line-height:1.5;margin:0;}</style>' +
    '</head><body><div class="card"><h1>' + title + '</h1><p>' + message + '</p></div></body></html>'
  );
}

// Clicked straight from the admin's inbox - no login needed, the signed
// token in the link IS the authorization (see hrAuth.createApprovalToken).
app.get('/api/hr-auth/approve', async (req, res) => {
  const payload = hrAuth.verifyApprovalToken(req.query.token, 'approve');
  if (!payload) return res.status(400).send(approvalResponseHtml('Link expired or invalid', 'This approval link is no longer valid.'));
  const ok = await hrUserStore.approveUser(payload.email);
  if (!ok) return res.status(404).send(approvalResponseHtml('Request not found', 'Could not find a pending request for ' + payload.email + '.'));
  res.send(approvalResponseHtml('Access approved', payload.email + ' can now log in with the password they set at sign-up.'));
});

app.get('/api/hr-auth/deny', async (req, res) => {
  const payload = hrAuth.verifyApprovalToken(req.query.token, 'deny');
  if (!payload) return res.status(400).send(approvalResponseHtml('Link expired or invalid', 'This link is no longer valid.'));
  await hrUserStore.denyUser(payload.email);
  res.send(approvalResponseHtml('Request denied', payload.email + ' has been denied access.'));
});

app.post('/api/hr-auth/login', async (req, res) => {
  const email = hrAuth.normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!hrAuth.isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  if (hrAuth.tooManyLoginAttempts(req, email)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  const result = await hrUserStore.verifyLogin(email, password);
  if (!result.ok) {
    // LIVE BUG FIX (2026-11, direct instruction - production incident) -
    // the user database being unreachable (missing/overwritten env var,
    // a real connection/auth failure) used to come back indistinguishable
    // from "this email has no account" (hrUserStore.getUser returned
    // null either way) - checked FIRST, before recordFailedLogin, so an
    // outage never counts against the real person's login-attempt rate
    // limit either (not their fault, never their penalty).
    if (result.reason === 'unavailable') return res.status(503).json({ error: "Can't reach server, please try again." });
    hrAuth.recordFailedLogin(req, res, email);
    if (result.reason === 'no_account') return res.status(401).json({ error: 'No account found for this email. Please sign up first.' });
    if (result.reason === 'pending') return res.status(403).json({ error: 'Your access request is still waiting for approval.' });
    if (result.reason === 'denied') return res.status(403).json({ error: 'Your access request was denied. Contact your HR admin.' });
    return res.status(401).json({ error: 'Incorrect email or password' });
  }
  hrAuth.createSession(req, res, email);
  // Clears any leftover scoped ip_session on this browser - otherwise a
  // stale one wouldn't matter here (requireHrAuth never looks at it), but
  // it's the same reasoning as clearing hr_session below: one browser
  // should only ever be in one mode at a time.
  hrAuth.destroyInterviewPanelSession(req, res);
  res.json({ ok: true });
});

app.post('/api/hr-auth/logout', (req, res) => {
  // Destroys whichever of the two ever got set - harmless no-op for the
  // one that wasn't, so the same Logout button works for both a full
  // admin and an Interview-Panel-scoped team member.
  hrAuth.destroySession(req, res);
  hrAuth.destroyInterviewPanelSession(req, res);
  res.json({ ok: true });
});

app.get('/api/hr-auth/me', (req, res) => {
  try {
    const session = hrAuth.readSession(req);
    if (session) return res.json({ email: session.email, scope: 'admin' });
    const scoped = hrAuth.readInterviewPanelSession(req);
    res.json({ email: scoped ? scoped.email : null, scope: scoped ? 'interviewPanel' : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public - the scoped login itself, not gated by anything (same idea as
// /api/hr-auth/verify-otp above, just password-based instead of OTP-based).
app.post('/api/interview-panel-login', async (req, res) => {
  const email = hrAuth.normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!hrAuth.isValidEmail(email) || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  if (hrAuth.tooManyInterviewPanelLoginAttempts(req, email)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  try {
    const ok = await interviewPanelAccessService.verifyCredentials(email, password);
    if (!ok) {
      hrAuth.recordFailedInterviewPanelLogin(req, res, email);
      return res.status(401).json({ error: 'Incorrect email or password' });
    }
    hrAuth.createInterviewPanelSession(req, res, email);
    // A browser that's still holding a full admin hr_session (e.g. the
    // admin's own device, testing this login without logging out of their
    // own account first) would otherwise keep landing on the full
    // dashboard - requireInterviewPanelAccess checks the admin session
    // first, so it wins even though this scoped login just succeeded.
    hrAuth.destroySession(req, res);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// max-age: 0 forces the browser to revalidate (conditional GET) every time
// instead of silently serving a stale cached copy of app.js/workforce.js —
// we've hit that exact "my change isn't showing up" issue more than once.
// HTML out of public/ goes through the same base-path rewrite as the routed
// pages above; everything else (js, css, images) is served untouched below.
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use((req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.path.endsWith('.html')) return next();
  const file = path.resolve(PUBLIC_DIR, '.' + decodeURIComponent(req.path));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file)) return next();
  basePath.sendHtml(req, res, file);
});
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  lastModified: true,
  cacheControl: true,
  maxAge: 0
}));

app.use('/api/workforce', hrAuth.requireHrAuth, workforceRoutes);
app.use('/api/insurance', hrAuth.requireHrAuth, insuranceRoutes);
// Attendance & Payroll (WI) - Phase 1. Own route prefix (handover §1 rule
// 6 - never /api/workforce/*), same requireHrAuth as every other admin
// surface; the router's own section-access gate (attendancePayrollRoutes.js)
// additionally 403s any logged-in HR user without an active grant.
app.use('/api/attendance', hrAuth.requireHrAuth, attendancePayrollRoutes);
// AttendX (handover §7) - public mount, no hrAuth (regular employees have
// no HR login at all); every route inside attendxRoutes.js is gated per-
// route by its own employeeAuthService.requireEmployeeAuth instead,
// except the OTP request/verify endpoints which must be reachable before
// any session exists.
app.use('/api/attendx', attendxRoutes);
// Attendance & Payroll - DEV-ONLY local login shortcut (your own direct
// instruction). Registers nothing at all unless AP_LOCAL_STORE=1 and
// NODE_ENV isn't production - see devLogin.js for the full gating.
registerDevLogin(app);
// Audit-to-SQL mirror (item, 2026-12, direct instruction) - wraps
// settingsAuditLog.logSettingsAudit for every attendance-payroll-* group
// only; every other owner-settings store is completely unaffected. Cheap,
// synchronous, no I/O - safe to install unconditionally at module load,
// in both the always-on server and a Vercel serverless invocation.
apAuditMirrorHook.install();
// requireInterviewPanelAccess (not requireHrAuth) - an Interview-Panel-
// scoped team member needs this, but nothing else above/below it.
app.use('/api/interview-panel', hrAuth.requireInterviewPanelAccess, interviewPanelRoutes);
// Admin-only - granting/revoking a scoped login is not itself something a
// scoped login can do.
app.use('/api/interview-panel-access', hrAuth.requireHrAuth, interviewPanelAccessRoutes);
// No hrAuth here on purpose - see the /interview/candidate|interviewer page
// routes above, and interviewPublicRoutes.js's own header comment.
app.use('/api/interview', interviewPublicRoutes);

// Read-only equivalents of the old standalone Mail Management page's two
// most useful reports, folded into the HR app's own menu. These still run
// against the admin's existing Gmail OAuth (gmailService) internally - the
// director viewing them doesn't need their own Gmail access, only an
// hr_session from the OTP login above.
app.get('/api/hr/job-applications', hrAuth.requireHrAuth, async (req, res) => {
  const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  try {
    const data = await gmailService.getMessagesByCategory('candidates', { search });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/hr/upcoming-joinings', hrAuth.requireHrAuth, async (req, res) => {
  try {
    const data = await gmailService.getUpcomingJoinings();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A real PDF file for the Upcoming Joinings Share button - the on-screen
// "Export PDF" button itself stays a plain window.print() (see workforce.js),
// which has no actual file to hand to navigator.share. This renders the
// identical title/columns/rows through the same pdfReport.js builder the
// Mediclaim Exits/Additions email attachments already use, portrait like
// every other on-screen "Export PDF" report (see buildTablePdfBuffer's own
// landscape param comment).
function daysUntilLabelForPdf(doj) {
  const d = new Date(doj);
  if (isNaN(d.getTime())) return '';
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const dojUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((dojUtc - todayUtc) / 86400000);
  if (days < 0) return '';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return 'in ' + days + ' days';
}
app.get('/api/hr/upcoming-joinings/pdf', hrAuth.requireHrAuth, async (req, res) => {
  try {
    const data = await gmailService.getUpcomingJoinings();
    const items = data.items || [];
    const pdfBuffer = await buildTablePdfBuffer({
      title: 'Upcoming Joinings Report',
      subtitle: 'Generated ' + new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      columns: ['Name', 'Designation', 'Company', 'Date of Joining', 'Days Remaining'],
      rows: items.length
        ? items.map((it) => [
            it.name,
            it.designation || '—',
            it.company || '—',
            it.doj ? new Date(it.doj).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
            daysUntilLabelForPdf(it.doj) || '—'
          ])
        : [['No upcoming joinings found', '', '', '', '']],
      landscape: false
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Upcoming_Joinings.pdf"');
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Vercel Cron hits this once a day (see vercel.json). Sweeps all four
// tracked columns (Department, Designation, Company, Location) in one run.
// Auth is via CRON_SECRET - Vercel automatically sends it as a Bearer token
// when that env var exists on the project. Deliberately NOT behind hrAuth:
// this writes to the movement-tracker spreadsheet, so it must only ever be
// reachable by the cron job itself, never by a logged-in HR session.
app.get('/api/internal/snapshot-movement', async (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    // Same per-day claim the in-process scheduler takes, so a still-enabled
    // Vercel cron and prod's scheduler can never both run the same day.
    const result = await snapshotScheduler.runIfUnclaimed({
      tracker: movementTracker, redis: snapshotRedis, now: new Date()
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// "A sheet just changed" - called by the HR sheets' Apps Script on every
// edit (and once more after ChangeLogSync has written the movement log), so
// the next page load reads live instead of serving up to 2 minutes of cached
// data. Changes no data itself: it only marks every Sheets cache out of date
// (see src/cacheBus.js). Same CRON_SECRET as the other internal endpoints.
app.post('/api/internal/sheets-changed', (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const generation = cacheBus.invalidate();
  res.json({ ok: true, generation });
});

// Instant counterpart to the daily cron above - the HR sheet's own onEdit
// Apps Script trigger calls this the moment someone edits a Department
// cell, so a transfer shows up immediately instead of waiting for the next
// scheduled run. Same CRON_SECRET, same isolation rationale (writes to the
// movement-tracker spreadsheet only, never reachable via hrAuth).
app.post('/api/internal/department-check', async (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const { employeeId, name, department } = req.body || {};
    const result = await movementTracker.checkAndLogChange({ employeeId, name, department });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Same instant-webhook pattern as department-check above, one per tracked
// column - the HR sheet's Apps Script trigger calls whichever of these
// matches the column just edited.
app.post('/api/internal/designation-check', async (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const { employeeId, name, designation } = req.body || {};
    const result = await movementTracker.checkAndLogDesignationChange({ employeeId, name, designation });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/internal/company-check', async (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const { employeeId, name, company } = req.body || {};
    const result = await movementTracker.checkAndLogCompanyChange({ employeeId, name, company });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/internal/location-check', async (req, res) => {
  const expected = process.env.CRON_SECRET;
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/, '');
  if (!expected || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const { employeeId, name, location } = req.body || {};
    const result = await movementTracker.checkAndLogLocationChange({ employeeId, name, location });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use(
  '/vendor/chart.js',
  express.static(path.join(__dirname, 'node_modules', 'chart.js', 'dist'), { maxAge: '7d' })
);

// Item 4(c) (2026-11), direct instruction - "Test letter preview" (and the
// Create Workflow "Preview a document" sheet, same shared viewer) renders
// the PDF as real pages (canvas images), not a raw base64 fallback. Served
// the SAME way chart.js already is above (a plain static vendor folder,
// zero bundler step) - pdfjs-dist is a pure client-side rendering library;
// nothing here calls out to any network/API to do the rendering, it only
// decodes bytes the server already sent. Served from node_modules/
// pdfjs-dist/build, which ships ONLY .mjs (ES module) files in this
// version - hrAssistant.js loads it with a lazy dynamic import().
app.use(
  '/vendor/pdfjs-dist',
  express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'build'), { maxAge: '7d' })
);

const VALID_CATEGORIES = ['unread', 'important', 'read', 'recent', 'candidates'];

app.get('/api/counts', requireAuth, async (req, res) => {
  try {
    const data = await gmailService.getCounts();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/joinings', requireAuth, async (req, res) => {
  try {
    const data = await gmailService.getUpcomingJoinings();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages/:category', requireAuth, async (req, res) => {
  const { category } = req.params;
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Invalid category' });
  }
  const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  try {
    const data = await gmailService.getMessagesByCategory(category, { search });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/message/:id', requireAuth, async (req, res) => {
  try {
    const data = await gmailService.getFullMessage(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/message/:id', requireAuth, async (req, res) => {
  try {
    await gmailService.trashMessage(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reply', requireAuth, async (req, res) => {
  try {
    const { messageId, replyText } = req.body;
    if (!messageId || !replyText) {
      return res.status(400).json({ error: 'messageId and replyText are required' });
    }
    await gmailService.sendReply({ messageId, replyText });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// FUTURE-PROOF FIX (2026-12, direct instruction) - item 4: a startup WARNING
// (never fatal) when AP_DEBUG_PUNCH is left set in production. The flag is
// already structurally ignored there (punchService.debugPunchEnabled() /
// the /punch/calibrate 404 guard both independently require NODE_ENV !==
// 'production'), so this is a visibility aid for whoever deploys, not a
// second enforcement point.
if (process.env.NODE_ENV === 'production' && process.env.AP_DEBUG_PUNCH === '1') {
  console.warn('WARNING: AP_DEBUG_PUNCH=1 is set in production - this is ignored here (debug/calibration mode never activates in production), but should be removed from this deployment\'s environment.');
}

if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Email dashboard running at http://localhost:${PORT} (and on your LAN IP, port ${PORT})`);
  });
  // Off Vercel there is no Vercel Cron, so this process runs the daily
  // movement snapshot itself (opt-in: MOVEMENT_SNAPSHOT_SCHEDULER=1).
  snapshotScheduler.start({ tracker: movementTracker, redis: snapshotRedis });
  // SUBH's WhatsApp assistant poll loop (Phase F, opt-in: WHATSAPP_ASSISTANT_SCHEDULER=1).
  whatsappPollScheduler.start();
  // Task 9 (2026-10-31), button-speed fix: mint the Google Sheets service-
  // account token now, in the background, so the FIRST real "Load sheet"/
  // Preview/run after this server starts doesn't pay for that extra round
  // trip itself. Never blocks startup, never throws.
  sheetsAuth.warmSheetsClient();
  // Same fix, same reasoning, for the employee directory's own 2-minute
  // cache (src/employeeService.js) - this single sheet read backs almost
  // every HR Assistant button (Create Automated Task's employee list, the
  // WhatsApp data-query engine, every HR report) and otherwise pays for
  // itself on whichever click happens to be first after a (re)start or a
  // cache expiry.
  employeeService.getEmployeeData().catch(() => {});
  // FACE B WORKER-POOL COLD-START FIX (2026-12, direct instruction,
  // investigated after the AR000356 incident) - faceRecognitionWorkerPool.
  // init() lazily spawns POOL_SIZE worker_threads on the FIRST real
  // recognizeFace() call, and each worker loads+runs the YuNet/SFace ONNX
  // models once before reporting ready (faceRecognitionWorker.js's own
  // warmUp()) - both meaningfully slower than a warm run. Left lazy, that
  // whole cost would land on whichever employee's punch happens to be first
  // after a (re)start. Triggered here instead, in the background, same
  // "never blocks startup, never throws" convention as sheetsAuth.
  // warmSheetsClient()/employeeService.getEmployeeData() above - by the
  // time a real punch arrives, the pool is already warm.
  faceRecognitionWorkerPool.init().catch(() => {});
  // Audit-to-SQL mirror's own durable-retry ticker (2026-12, direct
  // instruction) - only in the always-on server (a Vercel serverless
  // invocation has no persistent process for a setInterval to survive
  // in). Retries whatever enqueueAndDeliver's own immediate attempt
  // couldn't land, every 2 minutes, with an overlap guard.
  apAuditMirrorHook.startRetryTicker();
}

module.exports = app;
