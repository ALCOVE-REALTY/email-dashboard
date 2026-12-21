// Attendance & Payroll - face registration gate + pilot SQL audit
// (feature/punch-observability, 2026-12-21, direct instruction).
// Allowed <=> AP_LOCAL_STORE=1 OR (AP_PILOT_MODE=1 AND emp code in AP_FACE_REG_ALLOWLIST);
// role (apFaces write) always required; DELETE is role-gated only; every
// register / re-register / delete is mirrored to pilot SQL audit (never any
// descriptor/template/photo). Deterministic: SQL audit is a recording stub.
// Run: node scripts/check-attendance-payroll-face-registration-gate.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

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
function findRouteHandler(router, method, routePath) {
  for (const layer of router.stack) {
    if (layer.route && layer.route.path === routePath && layer.route.methods[method]) return layer.route.stack[layer.route.stack.length - 1].handle;
  }
  throw new Error('route not found: ' + method + ' ' + routePath);
}
async function callRoute(router, method, routePath, { body, params, email } = {}) {
  const handler = findRouteHandler(router, method, routePath);
  const req = { body: body || {}, query: {}, params: params || {}, hrUser: { email: email || '' } };
  const res = { statusCode: 200, _json: null, status(c) { this.statusCode = c; return this; }, json(o) { this._json = o; return this; } };
  await handler(req, res);
  return { status: res.statusCode, body: res._json };
}
const settle = () => new Promise((r) => setImmediate(r));
// Distinct, well-separated descriptors per employee (the duplicate-face guard would reject two identical ones).
const SEEDS = { E1: 1, E2: 2.3, E3: 3.7, E4: 5.1, E5: 6.9, E6: 8.3 };
const DESC = (seed) => Array.from({ length: 128 }, (_, i) => Math.sin(i * seed));

(async () => {
  await require('./testBootstrap').setupTestEnvironment();
  delete process.env.AP_PILOT_MODE;
  delete process.env.AP_FACE_REG_ALLOWLIST;
  const apAuditSqlService = require('../src/attendancePayroll/sql/apAuditSqlService');
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const gate = require('../src/attendancePayroll/faceRegistrationGate');
  const apStore = require('../src/attendancePayroll/apStore');
  const routes = require('../src/attendancePayrollRoutes');

  const realLog = apAuditSqlService.logSettingsAudit;
  let calls = [];
  apAuditSqlService.logSettingsAudit = async (group, entry, source) => { calls.push({ group, entry, source }); };
  const pilot = (on) => { if (on) process.env.AP_PILOT_MODE = '1'; else delete process.env.AP_PILOT_MODE; };
  const allow = (v) => { if (v === undefined) delete process.env.AP_FACE_REG_ALLOWLIST; else process.env.AP_FACE_REG_ALLOWLIST = v; };
  const reg = (email, empCode, extra) => callRoute(routes, 'post', '/faces', { email, body: Object.assign({ empCode, descriptor: DESC(SEEDS[empCode] || 9.7), consent: true }, extra || {}) });

  try {
    await sectionAccessService.upsertAccess({ email: 'full@test.local', permission: 'Full access', active: true, by: process.env.AP_OWNER_EMAIL }).catch(() => {});
    await sectionAccessService.upsertAccess({ email: 'viewonly@test.local', permission: 'View only', active: true, by: process.env.AP_OWNER_EMAIL }).catch(() => {});

    console.log('='.repeat(70)); console.log('pure gate function'); console.log('='.repeat(70));
    pilot(false); allow('AR000356');
    check('pilot OFF + not local store: blocked even if the code is on the allowlist', gate.checkRegistrationAllowed('AR000356').ok === false);
    pilot(true); allow(undefined);
    check('pilot ON + allowlist UNSET: blocked (no registration at all)', gate.checkRegistrationAllowed('AR000356').ok === false);
    allow('');
    check('pilot ON + allowlist EMPTY string: blocked', gate.checkRegistrationAllowed('AR000356').ok === false);
    allow(' , ,');
    check('pilot ON + allowlist only separators/blanks: blocked', gate.checkRegistrationAllowed('AR000356').ok === false);
    allow('AR000111,AR000356');
    check('pilot ON + code on the list: allowed', gate.checkRegistrationAllowed('AR000356').ok === true);
    check('...case/space-insensitive on both sides', (allow(' ar000111 , Ar000356 '), gate.checkRegistrationAllowed(' ar000356').ok === true));
    check('pilot ON + a code NOT on the list: blocked', gate.checkRegistrationAllowed('AR000999').ok === false);
    check('no wildcard: "*" on the list allows nobody', (allow('*'), gate.checkRegistrationAllowed('AR000356').ok === false));
    check('empty/missing emp code is never allowed', (allow('AR000356'), gate.checkRegistrationAllowed('').ok === false && gate.checkRegistrationAllowed(undefined).ok === false));
    const origLocal = apStore.isLocalStoreEnabled;
    apStore.isLocalStoreEnabled = () => true;
    pilot(false); allow(undefined);
    check('AP_LOCAL_STORE=1 path is unchanged: allowed with no pilot/allowlist at all', gate.checkRegistrationAllowed('ANY').ok === true);
    apStore.isLocalStoreEnabled = origLocal;

    console.log('='.repeat(70)); console.log('POST /faces (real route): role + allowlist'); console.log('='.repeat(70));
    pilot(true); allow('E1'); calls = [];
    await checkAsync('non-HR (no access record) is blocked even though the code is allowlisted', async () => (await reg('nobody@test.local', 'E1')).status === 403);
    await checkAsync('View-only HR is blocked even though the code is allowlisted (write needed)', async () => (await reg('viewonly@test.local', 'E1')).status === 403);
    await checkAsync('Full-access HR + allowlisted code: registers (200)', async () => { const r = await reg('full@test.local', 'E1'); return r.status === 200 && r.body.ok === true; });
    await checkAsync('Full-access HR + code NOT on the allowlist: 400, nothing registered', async () => { const r = await reg('full@test.local', 'E2'); return r.status === 400 && /allowlist/i.test(r.body.error); });
    allow(undefined);
    await checkAsync('allowlist unset: even the previously allowed code is now blocked (400)', async () => (await reg('full@test.local', 'E1')).status === 400);
    allow('E1');
    await checkAsync('consent unchecked is rejected even when allowed (400, never saved)', async () => { const r = await reg('full@test.local', 'E1', { consent: false }); return r.status === 400 && /consent/i.test(r.body.error); });
    await checkAsync('the response/record never carries a photo or thumbnail', async () => { const r = await reg('full@test.local', 'E1', { photoJpeg: undefined }); return r.status === 200 && !JSON.stringify(r.body).match(/photo|thumb|jpeg/i); });

    console.log('='.repeat(70)); console.log('pilot SQL audit'); console.log('='.repeat(70));
    pilot(true); allow('E3'); calls = [];
    await reg('full@test.local', 'E3', { source: 'camera' }); await settle();
    check('first registration -> exactly 1 audit row, group attendance-payroll-face-registration, action registered', calls.length === 1 && calls[0].group === 'attendance-payroll-face-registration' && calls[0].entry.action === 'registered');
    check('audit row carries empCode, by (HR email), source and the 20-char check_source', calls[0].entry.after.empCode === 'E3' && calls[0].entry.after.by === 'full@test.local' && calls[0].entry.after.source === 'camera' && calls[0].source === 'face-reg' && calls[0].source.length <= 20);
    calls = [];
    await reg('full@test.local', 'E3', { descriptor: DESC(SEEDS.E3 + 0.01) }); await settle();
    check('registering again -> action re-registered', calls.length === 1 && calls[0].entry.action === 're-registered');
    check('audit rows NEVER contain a descriptor/template/photo', !/descriptor|template|photo|jpeg/i.test(JSON.stringify(calls)));
    allow(undefined); calls = [];
    await checkAsync('a BLOCKED registration writes no audit row', async () => { await reg('full@test.local', 'E3'); await settle(); return calls.length === 0; });

    console.log('='.repeat(70)); console.log('DELETE /faces/:empCode'); console.log('='.repeat(70));
    allow('E3'); await reg('full@test.local', 'E4').catch(() => {}); allow('E4,E3'); await reg('full@test.local', 'E4'); allow(undefined); calls = [];
    await checkAsync('non-HR cannot delete (403)', async () => (await callRoute(routes, 'delete', '/faces/:empCode', { email: 'nobody@test.local', params: { empCode: 'E4' } })).status === 403);
    await checkAsync('View-only HR cannot delete (403)', async () => (await callRoute(routes, 'delete', '/faces/:empCode', { email: 'viewonly@test.local', params: { empCode: 'E4' } })).status === 403);
    await checkAsync('Full-access HR deletes even though E4 is NOT on the (empty) allowlist - consent withdrawal / exit is never blocked', async () => { const r = await callRoute(routes, 'delete', '/faces/:empCode', { email: 'full@test.local', params: { empCode: 'E4' } }); return r.status === 200 && r.body.ok === true; });
    await settle();
    check('that delete is audited once: action deleted, empCode + by (HR email)', calls.length === 1 && calls[0].entry.action === 'deleted' && calls[0].entry.after.empCode === 'E4' && calls[0].entry.after.by === 'full@test.local');

    console.log('='.repeat(70)); console.log('non-pilot / test prefix: no SQL at all'); console.log('='.repeat(70));
    pilot(false); calls = []; allow('E5');
    const orig2 = apStore.isLocalStoreEnabled; apStore.isLocalStoreEnabled = () => true;
    try { await reg('full@test.local', 'E5'); await callRoute(routes, 'delete', '/faces/:empCode', { email: 'full@test.local', params: { empCode: 'E5' } }); } finally { apStore.isLocalStoreEnabled = orig2; }
    await settle();
    check('pilot OFF (local/test): register + delete write NOTHING to SQL audit', calls.length === 0);
    check('a throwing/slow SQL audit never fails a registration (never awaited, errors swallowed)', await (async () => {
      pilot(true); allow('E6'); apAuditSqlService.logSettingsAudit = async () => { throw new Error('SQL down'); };
      const r = await reg('full@test.local', 'E6'); await settle(); return r.status === 200 && r.body.ok === true;
    })());
  } finally {
    apAuditSqlService.logSettingsAudit = realLog;
    delete process.env.AP_PILOT_MODE; delete process.env.AP_FACE_REG_ALLOWLIST;
  }

  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  failures.forEach((f) => console.log(' -', f));
  require('./testBootstrap').printRealApiCostLine && require('./testBootstrap').printRealApiCostLine();
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('SUITE CRASHED', err); process.exit(1); });
