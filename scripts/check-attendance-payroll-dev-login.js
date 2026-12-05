// Attendance & Payroll - local dev-only login shortcut (your own direct
// instruction). hrUserStore.js / the real /login flow are never touched
// or exercised here - this suite only tests the new, separate
// src/attendancePayroll/devLogin.js file. Fully deterministic, zero real
// Sheets/Drive/WhatsApp/KV calls. Run with
// `node scripts/check-attendance-payroll-dev-login.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const express = require('express');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

const ORIGINAL_ENV = { AP_LOCAL_STORE: process.env.AP_LOCAL_STORE, NODE_ENV: process.env.NODE_ENV, AP_OWNER_EMAIL: process.env.AP_OWNER_EMAIL, HR_SESSION_SECRET: process.env.HR_SESSION_SECRET };
function restoreEnv() {
  for (const k of Object.keys(ORIGINAL_ENV)) {
    if (ORIGINAL_ENV[k] === undefined) delete process.env[k];
    else process.env[k] = ORIGINAL_ENV[k];
  }
}

function findRoute(app, method, routePath) {
  const stack = (app._router && app._router.stack) || [];
  for (const layer of stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) {
      return layer.route.stack[layer.route.stack.length - 1].handle;
    }
  }
  return null;
}
function fakeRes() {
  return {
    statusCode: 200, _json: null, _body: null, _headers: {},
    status(code) { this.statusCode = code; return this; },
    json(obj) { this._json = obj; return this; },
    send(b) { this._body = b; return this; },
    end() { return this; },
    setHeader(k, v) { this._headers[k] = v; return this; },
    type() { return this; },
    append(k, v) { this._headers[k] = (this._headers[k] ? this._headers[k] + ', ' : '') + v; }
  };
}
function freshDevLoginModule() {
  delete require.cache[require.resolve('../src/attendancePayroll/devLogin')];
  return require('../src/attendancePayroll/devLogin');
}

async function main() {
  delete process.env.HR_SESSION_SECRET;
  process.env.HR_SESSION_SECRET = 'test-secret-for-dev-login-suite-only';
  process.env.AP_OWNER_EMAIL = 'owner@example.com';

  // ---- 1. AP_LOCAL_STORE unset -> nothing registered, in any NODE_ENV ----
  delete process.env.AP_LOCAL_STORE;
  process.env.NODE_ENV = 'test';
  let devLogin = freshDevLoginModule();
  check('devLoginEnabled() is false when AP_LOCAL_STORE is unset', devLogin.devLoginEnabled() === false);
  let app = express();
  devLogin.registerDevLogin(app);
  check('AP_LOCAL_STORE unset -> GET /dev-login is never registered', findRoute(app, 'get', '/dev-login') === null);
  check('AP_LOCAL_STORE unset -> POST /api/attendance-payroll/dev-login is never registered', findRoute(app, 'post', '/api/attendance-payroll/dev-login') === null);

  // ---- 2. NODE_ENV=production -> nothing registered, even with AP_LOCAL_STORE=1 ----
  process.env.AP_LOCAL_STORE = '1';
  process.env.NODE_ENV = 'production';
  devLogin = freshDevLoginModule();
  check('devLoginEnabled() is false when NODE_ENV=production', devLogin.devLoginEnabled() === false);
  app = express();
  devLogin.registerDevLogin(app);
  check('NODE_ENV=production -> GET /dev-login is never registered, even with AP_LOCAL_STORE=1', findRoute(app, 'get', '/dev-login') === null);
  check('NODE_ENV=production -> POST dev-login is never registered, even with AP_LOCAL_STORE=1', findRoute(app, 'post', '/api/attendance-payroll/dev-login') === null);

  // ---- 3. AP_LOCAL_STORE=1 + non-production -> both routes registered ----
  process.env.AP_LOCAL_STORE = '1';
  process.env.NODE_ENV = 'test';
  devLogin = freshDevLoginModule();
  check('devLoginEnabled() is true when AP_LOCAL_STORE=1 and NODE_ENV is not production', devLogin.devLoginEnabled() === true);
  app = express();
  devLogin.registerDevLogin(app);
  const getHandler = findRoute(app, 'get', '/dev-login');
  const postHandler = findRoute(app, 'post', '/api/attendance-payroll/dev-login');
  check('AP_LOCAL_STORE=1 + non-production -> GET /dev-login IS registered', typeof getHandler === 'function');
  check('AP_LOCAL_STORE=1 + non-production -> POST dev-login IS registered', typeof postHandler === 'function');

  // ---- 4. Request-time re-check: a non-localhost request still gets 404 even though the route exists ----
  await checkAsync('GET /dev-login from a non-local IP gets 404 (not the page)', async () => {
    const req = { ip: '203.0.113.5', socket: {} };
    const res = fakeRes();
    await getHandler(req, res);
    return res.statusCode === 404;
  });
  await checkAsync('POST dev-login from a non-local IP gets 404 (no session created)', async () => {
    const req = { ip: '203.0.113.5', socket: {}, headers: {} };
    const res = fakeRes();
    await postHandler(req, res);
    return res.statusCode === 404 && !res._headers['Set-Cookie'];
  });

  // ---- 5. A genuinely local request succeeds and creates a real hr_session cookie ----
  await checkAsync('GET /dev-login from 127.0.0.1 serves the page with the red banner text', async () => {
    const req = { ip: '127.0.0.1', socket: {} };
    const res = fakeRes();
    await getHandler(req, res);
    return res.statusCode !== 404 && typeof res._body === 'string' && res._body.includes('LOCAL DEV LOGIN') && res._body.includes('test only');
  });
  await checkAsync('POST dev-login from 127.0.0.1 creates a real hr_session cookie for AP_OWNER_EMAIL and reports ok', async () => {
    const req = { ip: '127.0.0.1', socket: {}, headers: {}, secure: false, get: () => '' };
    const res = fakeRes();
    await postHandler(req, res);
    return res._json && res._json.ok === true && res._json.email === 'owner@example.com'
      && typeof res._headers['Set-Cookie'] === 'string' && res._headers['Set-Cookie'].includes('hr_session=');
  });
  await checkAsync('the hr_session cookie dev-login mints is readable by hrAuth.readSession() as a normal valid session', async () => {
    const hrAuth = require('../src/hrAuth');
    const req = { ip: '127.0.0.1', socket: {}, headers: {}, secure: false, get: () => '' };
    const res = fakeRes();
    await postHandler(req, res);
    const setCookieHeader = res._headers['Set-Cookie'];
    const cookieValue = setCookieHeader.split(';')[0].split('=').slice(1).join('=');
    const readReq = { headers: { cookie: 'hr_session=' + cookieValue } };
    const session = hrAuth.readSession(readReq);
    return session && session.email === 'owner@example.com';
  });
  await checkAsync('IPv6-mapped localhost (::ffff:127.0.0.1) is also accepted as local', async () => {
    const req = { ip: '::ffff:127.0.0.1', socket: {}, headers: {}, secure: false, get: () => '' };
    const res = fakeRes();
    await postHandler(req, res);
    return res._json && res._json.ok === true;
  });

  // ---- 6. Defense in depth: even an already-registered handler re-checks devLoginEnabled() live ----
  await checkAsync('if NODE_ENV flips to production after registration, the already-registered handler still 404s', async () => {
    process.env.NODE_ENV = 'production';
    const req = { ip: '127.0.0.1', socket: {}, headers: {} };
    const res = fakeRes();
    await getHandler(req, res);
    process.env.NODE_ENV = 'test';
    return res.statusCode === 404;
  });

  restoreEnv();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { restoreEnv(); process.exit(fail ? 1 : 0); });
