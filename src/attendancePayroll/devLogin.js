// Attendance & Payroll - DEV-ONLY local login shortcut (your own direct
// instruction). Local manual testing has no real KV, so WI's normal
// email+OTP login (hrUserStore.js) can never succeed there - this is a
// SEPARATE bypass for that one problem, not a change to real login.
// hrUserStore.js and the real /login flow are never touched by this
// file; the only thing reused from existing WI code is hrAuth's own
// createSession() (identical hr_session cookie format a real login
// produces), called directly - nothing about it is reimplemented.
//
// Registered ONLY when ALL of:
//   - AP_LOCAL_STORE=1 (the same flag that turns on the local file
//     store - this can never exist wherever that isn't also explicitly on)
//   - NODE_ENV is not 'production'
// and even then, every request is checked AGAIN at request time for
// both of those conditions AND for originating from localhost/127.0.0.1
// - never trusted from registration time alone.
const hrAuth = require('../hrAuth');

function isLocalRequest(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function devLoginEnabled() {
  return process.env.AP_LOCAL_STORE === '1' && process.env.NODE_ENV !== 'production';
}

const BANNER_TEXT = 'LOCAL DEV LOGIN — test only';

const PAGE_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><title>Local Dev Login</title>
<style>
  body{font-family:Arial,sans-serif;background:#f4f6fa;margin:0;padding:40px 16px;display:flex;flex-direction:column;align-items:center}
  .banner{background:#d23b3b;color:#fff;font-weight:800;padding:10px 18px;border-radius:8px;margin-bottom:24px;letter-spacing:.3px}
  .card{background:#fff;border-radius:14px;box-shadow:0 2px 8px rgba(16,24,40,.08);padding:24px;max-width:380px;width:100%;text-align:center}
  button{background:#0f2747;color:#fff;border:0;border-radius:8px;padding:12px 18px;font-weight:700;font-size:14px;cursor:pointer;width:100%;margin-top:14px}
  p{color:#6b7686;font-size:13px}
  #msg{margin-top:12px;font-size:13px}
</style></head>
<body>
  <div class="banner">${BANNER_TEXT}</div>
  <div class="card">
    <h2 style="margin:0 0 8px;color:#0f2747">Attendance &amp; Payroll - Local Dev Login</h2>
    <p>Only available because AP_LOCAL_STORE=1 and this is not production. Logs you in as the configured AP_OWNER_EMAIL, using WI's real session cookie.</p>
    <button id="go">Log in as owner (dev)</button>
    <div id="msg"></div>
  </div>
  <script>
    document.getElementById('go').addEventListener('click', async () => {
      const msg = document.getElementById('msg');
      msg.textContent = 'Logging in...';
      try {
        const res = await fetch('/api/attendance-payroll/dev-login', { method: 'POST' });
        const data = await res.json();
        if (!data.ok) { msg.textContent = data.error || 'Could not log in.'; return; }
        msg.textContent = 'Logged in as ' + data.email + ' - redirecting...';
        location.href = '/workforce.html';
      } catch (err) { msg.textContent = 'Could not reach the server.'; }
    });
  </script>
</body></html>`;

function registerDevLogin(app) {
  if (!devLoginEnabled()) return;
  console.warn('='.repeat(70));
  console.warn('Attendance & Payroll: ' + BANNER_TEXT + ' route is ACTIVE at /dev-login (localhost only, AP_LOCAL_STORE=1, non-production). Never available in production.');
  console.warn('='.repeat(70));

  app.get('/dev-login', (req, res) => {
    if (!devLoginEnabled() || !isLocalRequest(req)) return res.status(404).end();
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(PAGE_HTML);
  });

  app.post('/api/attendance-payroll/dev-login', (req, res) => {
    if (!devLoginEnabled() || !isLocalRequest(req)) return res.status(404).end();
    const ownerEmail = process.env.AP_OWNER_EMAIL;
    if (!ownerEmail) return res.status(500).json({ ok: false, error: 'AP_OWNER_EMAIL is not configured.' });
    hrAuth.createSession(req, res, ownerEmail);
    res.json({ ok: true, email: hrAuth.normalizeEmail(ownerEmail), banner: BANNER_TEXT });
  });
}

module.exports = { registerDevLogin, devLoginEnabled, isLocalRequest, BANNER_TEXT };
