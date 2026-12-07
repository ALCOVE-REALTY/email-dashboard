// Regression suite reproducing the Nov 28 duplicate-sends incident
// (direct instruction, item 2 - CRITICAL). Root cause: markMessageHandled/
// markMessageHandledByContent swallowed KV write failures into a silent
// no-op, so the SAME incoming message looked "not yet handled" on every
// later poll tick (and across a restart) and got re-decided/re-sent
// 10-15x over. Fix: a KV-then-local-fallback chain (src/localDedupeStore.js),
// fail-closed only when BOTH fail - see markMessageHandled's own comment
// in src/aiAssistant/whatsappAssistant.js.
//
// Same KV-failure-injection technique as check-system-health-monitor.js's
// own checkKv tests: a real fake Upstash server (fakeUpstashServer.js)
// sits BEHIND a thin controllable proxy that can fail requests on demand,
// then forward through unchanged - no need to reimplement the client's
// own wire protocol. A FRESH whatsappAssistant module instance (its own
// require-cache entry) is pointed at this proxy, since getClient() caches
// its client/URL once per module instance - this is also what lets each
// test simulate "restart" cleanly (a genuinely fresh module = a genuinely
// fresh in-process state, exactly like a real process restart would be).
//
// Run with: node scripts/check-duplicate-send-incident.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label + (detail ? ' -- ' + detail : '')); console.log('[FAIL]', label, detail || ''); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}

const REDIS_ENV_VARS = ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'];
function freshWhatsappAssistant() {
  delete require.cache[require.resolve('../src/aiAssistant/whatsappAssistant')];
  return require('../src/aiAssistant/whatsappAssistant');
}

// A proxy that fails every request while `failing` is true, and forwards
// unchanged to the real fake Upstash server otherwise - lets a single
// test turn KV failure on/off mid-run, simulating "KV down during polls,
// then recovers" within one process lifetime.
function startControllableProxy(upstreamUrl) {
  const http = require('http');
  const state = { failing: false };
  const proxy = http.createServer((req, res) => {
    if (state.failing) { res.writeHead(503); res.end('simulated KV outage'); return; }
    const upstream = http.request(upstreamUrl + req.url, { method: req.method, headers: req.headers }, (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode, upstreamRes.headers);
      upstreamRes.pipe(res);
    });
    req.pipe(upstream);
  });
  return new Promise((resolve) => proxy.listen(0, '127.0.0.1', () => resolve({ proxy, state, url: 'http://127.0.0.1:' + proxy.address().port })));
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const localDedupeStore = require('../src/localDedupeStore');
  const facade = require('../src/whatsappGatewayFacade');
  const originalFacadeListMessages = facade.listMessages;
  const { startFakeUpstashServer } = require('./fakeUpstashServer');

  console.log('='.repeat(70));
  console.log('LIVE INCIDENT (2026-11-28) reproduction - KV down during polls: the SAME incoming message must be processed exactly once, never re-decided on a later tick just because KV writes were failing');
  console.log('='.repeat(70));

  await checkAsync('a message is processed exactly once across 3 poll ticks while KV writes are failing throughout (the local fallback keeps the dedup guarantee working)', async () => {
    const fake = await startFakeUpstashServer();
    const { proxy, state, url: proxyUrl } = await startControllableProxy(fake.url);
    const saved = {};
    REDIS_ENV_VARS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    process.env.KV_REST_API_URL = proxyUrl;
    process.env.KV_REST_API_TOKEN = fake.token;
    const phone = '910000006601';
    const origGateway = process.env.WHATSAPP_GATEWAY;
    try {
      localDedupeStore._resetForTest();
      const wa = freshWhatsappAssistant();
      process.env.WHATSAPP_GATEWAY = 'new'; // routes listMessages through the facade mock below
      // The SAME single incoming message, returned identically on every
      // poll - simulates the gateway's own feed window still showing it
      // (nothing ever consumed/paginated past it), which is exactly what
      // "the gateway re-shows recent history every poll, our own cursor
      // is what decides what's new" means in production.
      facade.listMessages = async (contactId) => (contactId === null
        ? [{ id: 501, direction: 'incoming', type: 'text', content: { text: 'ki obostha' }, created_at: new Date().toISOString(), recipient: phone }]
        : []);
      state.failing = true; // KV down for the WHOLE incident window
      const r1 = await wa.pollOnce();
      const r2 = await wa.pollOnce();
      const r3 = await wa.pollOnce();
      const totalChecked = (r1.checked || 0) + (r2.checked || 0) + (r3.checked || 0);
      return totalChecked === 1;
    } finally {
      facade.listMessages = originalFacadeListMessages;
      REDIS_ENV_VARS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
      if (origGateway === undefined) delete process.env.WHATSAPP_GATEWAY; else process.env.WHATSAPP_GATEWAY = origGateway;
      await new Promise((resolve) => proxy.close(resolve));
      await fake.close();
      localDedupeStore._resetForTest();
    }
  });

  await checkAsync('on-disk persistence survives a simulated RESTART - a fresh require of the module (a real restart\'s own effect on in-process state) re-loads a mark made just before it, from disk alone, no KV involved', async () => {
    localDedupeStore._resetForTest();
    localDedupeStore.markHandled('910000006801', 42);
    // markHandled's own disk write is debounced (SAVE_DEBOUNCE_MS) - wait
    // for the real flush-to-disk event instead of a fixed sleep racing it
    // (a fixed sleep flaked under CPU contention when the debounce timer
    // itself got delayed past the sleep).
    await localDedupeStore._flushForTest();
    delete require.cache[require.resolve('../src/localDedupeStore')];
    const reloaded = require('../src/localDedupeStore');
    const result = reloaded.isHandled('910000006801', 42);
    reloaded._resetForTest();
    return result === true;
  });

  await checkAsync('once KV recovers mid-incident, the message stays correctly marked (no re-send on recovery either)', async () => {
    const fake = await startFakeUpstashServer();
    const { proxy, state, url: proxyUrl } = await startControllableProxy(fake.url);
    const saved = {};
    REDIS_ENV_VARS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    process.env.KV_REST_API_URL = proxyUrl;
    process.env.KV_REST_API_TOKEN = fake.token;
    const phone = '910000006603';
    const origGateway = process.env.WHATSAPP_GATEWAY;
    try {
      localDedupeStore._resetForTest();
      const wa = freshWhatsappAssistant();
      process.env.WHATSAPP_GATEWAY = 'new';
      facade.listMessages = async (contactId) => (contactId === null
        ? [{ id: 901, direction: 'incoming', type: 'text', content: { text: 'ki obostha' }, created_at: new Date().toISOString(), recipient: phone }]
        : []);
      state.failing = true;
      const r1 = await wa.pollOnce();
      state.failing = false; // KV recovers
      const r2 = await wa.pollOnce();
      const r3 = await wa.pollOnce();
      return (r1.checked + r2.checked + r3.checked) === 1;
    } finally {
      facade.listMessages = originalFacadeListMessages;
      REDIS_ENV_VARS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
      if (origGateway === undefined) delete process.env.WHATSAPP_GATEWAY; else process.env.WHATSAPP_GATEWAY = origGateway;
      await new Promise((resolve) => proxy.close(resolve));
      await fake.close();
      localDedupeStore._resetForTest();
    }
  });

  console.log('='.repeat(70));
  console.log('localDedupeStore - the fallback module itself');
  console.log('='.repeat(70));
  check('markHandled/isHandled round-trip purely in-process', (() => {
    localDedupeStore._resetForTest();
    const ok1 = localDedupeStore.isHandled('910000006701', 1) === false;
    localDedupeStore.markHandled('910000006701', 1);
    const ok2 = localDedupeStore.isHandled('910000006701', 1) === true;
    localDedupeStore._resetForTest();
    return ok1 && ok2;
  })());
  check('wasContentSentRecently/recordContentSent: a 6h window correctly reports a recent match and never a different hash', (() => {
    localDedupeStore._resetForTest();
    localDedupeStore.recordContentSent('910000006702', 'hash-a', 6 * 60 * 60 * 1000);
    const matchesA = localDedupeStore.wasContentSentRecently('910000006702', 'hash-a', 6 * 60 * 60 * 1000);
    const matchesB = localDedupeStore.wasContentSentRecently('910000006702', 'hash-b', 6 * 60 * 60 * 1000);
    localDedupeStore._resetForTest();
    return matchesA === true && matchesB === false;
  })());
  check('recentSendCount/recordSend: counts sends within the window, excludes a different phone', (() => {
    localDedupeStore._resetForTest();
    localDedupeStore.recordSend('910000006703', 10 * 60 * 1000);
    localDedupeStore.recordSend('910000006703', 10 * 60 * 1000);
    localDedupeStore.recordSend('910000006703', 10 * 60 * 1000);
    const count = localDedupeStore.recentSendCount('910000006703', 10 * 60 * 1000);
    const otherCount = localDedupeStore.recentSendCount('910000006704', 10 * 60 * 1000);
    localDedupeStore._resetForTest();
    return count === 3 && otherCount === 0;
  })());

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('SUITE CRASHED', err); process.exit(1); });
