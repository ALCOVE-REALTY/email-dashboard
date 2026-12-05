// Regression suite for the system health monitor (LIVE INCIDENT FOLLOW-
// UP, 2026-11, direct instruction) - the 2-minute KV/gateway/reply-
// pipeline check that alerts over WhatsApp+email, independent of KV.
// Fully deterministic - every external call (Redis, the WhatsApp
// gateway, Gmail) is mocked, same monkey-patch-the-exported-function
// convention as check-whatsapp-document-send.js. Run with
// `node scripts/check-system-health-monitor.js`.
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
function freshMonitor() {
  delete require.cache[require.resolve('../src/aiAssistant/systemHealthMonitor')];
  return require('../src/aiAssistant/systemHealthMonitor');
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const whatsapp = require('../src/whatsappService');
  const gmailService = require('../src/gmailService');
  const employeeService = require('../src/employeeService');
  const whatsappAssistant = require('../src/aiAssistant/whatsappAssistant');

  console.log('='.repeat(70));
  console.log('checkKv - a real SET+GET round trip, never a cached/wrapped read');
  console.log('='.repeat(70));
  await checkAsync('with the (fake) store reachable, checkKv reports ok:true', async () => {
    const monitor = freshMonitor();
    return (await monitor.checkKv()).ok === true;
  });
  await checkAsync('with NO KV env vars configured at all, checkKv reports ok:false with a clear reason', async () => {
    const saved = {};
    REDIS_ENV_VARS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkKv();
      return result.ok === false && /KV_REST_API_URL/.test(result.error);
    } finally {
      REDIS_ENV_VARS.forEach((k) => { if (saved[k] !== undefined) process.env[k] = saved[k]; });
    }
  });
  await checkAsync('a real connection failure (pointed at a server that always answers with an error) is reported as ok:false, not thrown', async () => {
    const http = require('http');
    const failServer = http.createServer((req, res) => { res.writeHead(401); res.end(JSON.stringify({ error: 'simulated unauthorized' })); });
    await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));
    const saved = {};
    REDIS_ENV_VARS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    process.env.KV_REST_API_URL = 'http://127.0.0.1:' + failServer.address().port;
    process.env.KV_REST_API_TOKEN = 'whatever';
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkKv();
      return result.ok === false && typeof result.error === 'string';
    } finally {
      REDIS_ENV_VARS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
      await new Promise((resolve) => failServer.close(resolve));
    }
  });
  await checkAsync('HARDENING (2026-11-25, direct instruction), Part B item 4c - "retry transient fetch failures before alerting": a server that fails ONCE then recovers (simulating a one-off network blip, not a real outage) reports ok:true after the retry, never alarms on it', async () => {
    const http = require('http');
    const { startFakeUpstashServer } = require('./fakeUpstashServer');
    // A real, protocol-correct fake Upstash server (same one every other
    // test in this whole suite already trusts) sits BEHIND a thin
    // failing proxy that fails only the very first real request, then
    // forwards every other request through completely unchanged - no
    // need to re-implement the client's own wire protocol (confirmed by
    // direct inspection to auto-pipeline every command, even a lone one,
    // as a POST /pipeline whose body/response shape is non-trivial) just
    // to inject one transient failure.
    const fake = await startFakeUpstashServer();
    let requestCount = 0;
    const proxy = http.createServer((req, res) => {
      requestCount++;
      if (requestCount <= 1) { res.writeHead(500); res.end('simulated transient blip'); return; }
      const upstream = http.request(fake.url + req.url, { method: req.method, headers: req.headers }, (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode, upstreamRes.headers);
        upstreamRes.pipe(res);
      });
      req.pipe(upstream);
    });
    await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const saved = {};
    REDIS_ENV_VARS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    process.env.KV_REST_API_URL = 'http://127.0.0.1:' + proxy.address().port;
    process.env.KV_REST_API_TOKEN = fake.token;
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkKv();
      return result.ok === true && /recovered on retry/.test(result.note || '');
    } finally {
      REDIS_ENV_VARS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
      await new Promise((resolve) => proxy.close(resolve));
      await fake.close();
    }
  });

  console.log('='.repeat(70));
  console.log('checkReplyPipeline - "an incoming message 15+ min old with no reply since" (the exact send-queue-hang shape already fixed once)');
  console.log('='.repeat(70));
  const origListMessages = whatsapp.listMessages;
  const origListInboxLog = whatsappAssistant.listInboxLog;
  await checkAsync('no recent incoming messages at all -> ok:true (nothing to judge, never a false alarm on a quiet night)', async () => {
    whatsapp.listMessages = async () => [];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages;
    return result.ok === true;
  });
  await checkAsync('an incoming message 20 minutes old with a reply already sent AFTER it -> ok:true', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [{ sentAt: now - 19 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === true;
  });
  await checkAsync('an incoming message 20 minutes old with NO reply since (the last real reply was BEFORE it arrived) -> ok:false, this is the actual incident shape', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [{ sentAt: now - 60 * 60 * 1000 }]; // an hour-old reply, before the stuck message even arrived
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === false && /no reply sent since/.test(result.error);
  });
  await checkAsync('LIVE INCIDENT (2026-11-25), direct instruction - "Reply pipeline stuck: a message arrived 15 min ago (20:21): tell me which message and why" - the alert text now names the sender (phone, falling back from any resolved name) and a snippet of the actual stuck message, not just the generic age', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString(), content: 'Amar salary slip ta pathiye din please' }];
    whatsappAssistant.listInboxLog = async () => [{ sentAt: now - 60 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === false && result.error.includes('919999999999') && result.error.includes('Amar salary slip ta pathiye din please');
  });
  await checkAsync('HEALTH-ALERTS OVERHAUL (2026-12), direct instruction - a stuck message whose content is the NEW gateway\'s object shape ({text, caption, filename, url}, buildOldShapeContent\'s own output) is described by its real text, never "[object Object]"', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString(), content: { text: 'Amar salary slip ta pathiye din please', caption: 'Amar salary slip ta pathiye din please' } }];
    whatsappAssistant.listInboxLog = async () => [{ sentAt: now - 60 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === false && result.error.includes('Amar salary slip ta pathiye din please') && !result.error.includes('[object Object]');
  });
  await checkAsync('HEALTH-ALERTS OVERHAUL (2026-12), direct instruction - a stuck DOCUMENT message with no text/caption (the new gateway\'s object content shape) is described by a type label + filename, never "[object Object]"', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString(), type: 'document', content: { filename: 'offer-letter.pdf' } }];
    whatsappAssistant.listInboxLog = async () => [{ sentAt: now - 60 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === false && result.error.includes('Document') && result.error.includes('offer-letter.pdf') && !result.error.includes('[object Object]');
  });
  await checkAsync('an incoming message only 5 minutes old with no reply YET -> ok:true (too soon to call it stuck)', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 5 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === true;
  });
  await checkAsync('a group message that is 20+ min old with no reply is correctly IGNORED - groups are never auto-replied to, so this would always false-alarm otherwise', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999-1491993350', created_at: new Date(now - 30 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    whatsapp.listMessages = origListMessages; whatsappAssistant.listInboxLog = origListInboxLog;
    return result.ok === true;
  });

  console.log('='.repeat(70));
  console.log('checkReplyPipeline false-alarm exclusions (2026-11, direct instruction, before pushing d9bd073) - "no false alarms... only real should-have-replied-but-didn\'t cases count"');
  console.log('='.repeat(70));
  const origIsNeverAuto = whatsappAssistant.isNeverAuto;
  const origListPendingApprovals = whatsappAssistant.listPendingApprovals;
  const origListOpenHrNoteFlows = whatsappAssistant.listOpenHrNoteFlows;
  const origFindSenderAwaitingManagerConfirmation = whatsappAssistant.findSenderAwaitingManagerConfirmation;
  const origIsSenderKnownEmployee = whatsappAssistant.isSenderKnownEmployee;
  const origHasUnregisteredRefusalBeenSentToday = whatsappAssistant.hasUnregisteredRefusalBeenSentToday;
  function restoreAllMocks() {
    whatsapp.listMessages = origListMessages;
    whatsappAssistant.listInboxLog = origListInboxLog;
    whatsappAssistant.isNeverAuto = origIsNeverAuto;
    whatsappAssistant.listPendingApprovals = origListPendingApprovals;
    whatsappAssistant.listOpenHrNoteFlows = origListOpenHrNoteFlows;
    whatsappAssistant.findSenderAwaitingManagerConfirmation = origFindSenderAwaitingManagerConfirmation;
    whatsappAssistant.isSenderKnownEmployee = origIsSenderKnownEmployee;
    whatsappAssistant.hasUnregisteredRefusalBeenSentToday = origHasUnregisteredRefusalBeenSentToday;
  }
  // Every exclusion test below uses the SAME otherwise-genuinely-stuck
  // shape as the real-incident test above (20 min old, no reply in the
  // inbox log) - proving the exclusion itself is what flips the verdict,
  // not a weaker base case.
  await checkAsync('a never-auto-reply contact\'s stuck-looking message is excluded (held for the owner\'s own manual reply, by design)', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.isNeverAuto = async () => true;
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /never-auto-reply/.test(result.excludedReason || '');
  });
  await checkAsync('a sender with a pending owner approval card is excluded (already got a holding reply, real answer awaits the owner)', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.listPendingApprovals = async () => [{ phone: '919999999999' }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /approval/.test(result.excludedReason || '');
  });
  await checkAsync('a sender with an open HR-note flow (STEP1/2) is excluded (same "waiting on a card" shape)', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.listOpenHrNoteFlows = async () => [{ phone: '919999999999' }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /approval/.test(result.excludedReason || '');
  });
  await checkAsync('a sender still awaiting their manager\'s confirmation reply is excluded', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.findSenderAwaitingManagerConfirmation = async () => ({ status: 'awaiting_manager' });
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /approval/.test(result.excludedReason || '');
  });
  await checkAsync('an unregistered sender\'s REPEAT message, after the day\'s one refusal already went out, is excluded', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.isSenderKnownEmployee = async () => false;
    whatsappAssistant.hasUnregisteredRefusalBeenSentToday = async () => true;
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /unregistered/.test(result.excludedReason || '');
  });
  await checkAsync('an unregistered sender\'s FIRST message of the day (refusal NOT yet sent) still correctly alarms - this is a real bug shape, never excluded', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [];
    whatsappAssistant.isSenderKnownEmployee = async () => false;
    whatsappAssistant.hasUnregisteredRefusalBeenSentToday = async () => false;
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === false;
  });
  await checkAsync('a pure acknowledgement ("ok"/"thanks", logged outcome:"automatic") is excluded', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [{ direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() }];
    whatsappAssistant.listInboxLog = async () => [{ chatId: '919999999999', outcome: 'automatic', ts: now - 19 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true && /acknowledgement/.test(result.excludedReason || '');
  });
  await checkAsync('a message the owner already replied to MANUALLY from the phone (an outgoing message in the gateway feed itself) is excluded - never double-reply, never a false alarm either', async () => {
    const now = Date.now();
    whatsapp.listMessages = async () => [
      { direction: 'incoming', recipient: '919999999999', created_at: new Date(now - 20 * 60 * 1000).toISOString() },
      { direction: 'outgoing', recipient: '919999999999', created_at: new Date(now - 10 * 60 * 1000).toISOString() }
    ];
    whatsappAssistant.listInboxLog = async () => [];
    const monitor = freshMonitor();
    const result = await monitor.checkReplyPipeline();
    restoreAllMocks();
    return result.ok === true;
  });

  console.log('='.repeat(70));
  console.log('checkSchedulerHeartbeat - LIVE INCIDENT FOLLOW-UP: a hung poll loop that still "looks" alive from the other 3 checks alone');
  console.log('='.repeat(70));
  const origGetSchedulerHeartbeat = whatsappAssistant.getSchedulerHeartbeat;
  const origServerStartTs = whatsappAssistant.SERVER_START_TS;
  // LIVE INCIDENT (2026-11-25), direct instruction - "18:13 'no scheduler
  // heartbeat recorded yet' right after a deploy... add a startup grace
  // period" - a brand new process (this test's own real SERVER_START_TS,
  // set moments ago when this script's own require() ran) genuinely
  // hasn't written a heartbeat yet; that must NOT be an immediate alarm.
  await checkAsync('no heartbeat ever recorded, but within the startup grace period (fresh deploy, process just started) -> ok:true, never a false alarm', async () => {
    whatsappAssistant.getSchedulerHeartbeat = async () => null;
    const monitor = freshMonitor();
    const result = await monitor.checkSchedulerHeartbeat();
    whatsappAssistant.getSchedulerHeartbeat = origGetSchedulerHeartbeat;
    return result.ok === true && /startup grace period/.test(result.note || '');
  });
  await checkAsync('no heartbeat ever recorded AND the startup grace period has long passed -> ok:false with a clear reason - this is the real hung-loop-since-launch shape, never masked by the grace period', async () => {
    whatsappAssistant.getSchedulerHeartbeat = async () => null;
    whatsappAssistant.SERVER_START_TS = Date.now() - 10 * 60 * 1000;
    const monitor = freshMonitor();
    const result = await monitor.checkSchedulerHeartbeat();
    whatsappAssistant.getSchedulerHeartbeat = origGetSchedulerHeartbeat;
    whatsappAssistant.SERVER_START_TS = origServerStartTs;
    return result.ok === false && /never have started/.test(result.error);
  });
  await checkAsync('a heartbeat written 30s ago (well within the normal write cadence) -> ok:true', async () => {
    whatsappAssistant.getSchedulerHeartbeat = async () => ({ ts: Date.now() - 30 * 1000, commitId: 'abc1234' });
    const monitor = freshMonitor();
    const result = await monitor.checkSchedulerHeartbeat();
    whatsappAssistant.getSchedulerHeartbeat = origGetSchedulerHeartbeat;
    return result.ok === true;
  });
  await checkAsync('a heartbeat stale by 5 minutes (past the 3-minute staleness tolerance) -> ok:false, names the stuck commit - this is the exact hung-loop shape', async () => {
    whatsappAssistant.getSchedulerHeartbeat = async () => ({ ts: Date.now() - 5 * 60 * 1000, commitId: 'deadbee' });
    const monitor = freshMonitor();
    const result = await monitor.checkSchedulerHeartbeat();
    whatsappAssistant.getSchedulerHeartbeat = origGetSchedulerHeartbeat;
    return result.ok === false && /stopped advancing/.test(result.error) && /deadbee/.test(result.error);
  });
  await checkAsync('getSchedulerHeartbeat itself throwing (e.g. KV unreachable) reports ok:false, never throws', async () => {
    whatsappAssistant.getSchedulerHeartbeat = async () => { throw new Error('simulated KV failure'); };
    const monitor = freshMonitor();
    const result = await monitor.checkSchedulerHeartbeat();
    whatsappAssistant.getSchedulerHeartbeat = origGetSchedulerHeartbeat;
    return result.ok === false && result.error === 'simulated KV failure';
  });

  console.log('='.repeat(70));
  console.log('checkSendFlushHeartbeat - LIVE INCIDENT (2026-11-23), direct instruction - a SEPARATE tick (processDueAutoSends/processDueDeliveryChecks/checkReplyLatencyWatchdog/the new gateway\'s /events poll) can freeze independently of the main poll loop above, and must be caught the same way');
  console.log('='.repeat(70));
  const origGetSendFlushHeartbeat = whatsappAssistant.getSendFlushHeartbeat;
  await checkAsync('no send-flush heartbeat ever recorded, but within the startup grace period -> ok:true, never a false alarm', async () => {
    whatsappAssistant.getSendFlushHeartbeat = async () => null;
    const monitor = freshMonitor();
    const result = await monitor.checkSendFlushHeartbeat();
    whatsappAssistant.getSendFlushHeartbeat = origGetSendFlushHeartbeat;
    return result.ok === true && /startup grace period/.test(result.note || '');
  });
  await checkAsync('no send-flush heartbeat ever recorded AND the startup grace period has long passed -> ok:false with a clear reason', async () => {
    whatsappAssistant.getSendFlushHeartbeat = async () => null;
    whatsappAssistant.SERVER_START_TS = Date.now() - 10 * 60 * 1000;
    const monitor = freshMonitor();
    const result = await monitor.checkSendFlushHeartbeat();
    whatsappAssistant.getSendFlushHeartbeat = origGetSendFlushHeartbeat;
    whatsappAssistant.SERVER_START_TS = origServerStartTs;
    return result.ok === false && /never have started/.test(result.error);
  });
  await checkAsync('a send-flush heartbeat written 5s ago (well within the ~2s tick cadence) -> ok:true', async () => {
    whatsappAssistant.getSendFlushHeartbeat = async () => ({ ts: Date.now() - 5 * 1000 });
    const monitor = freshMonitor();
    const result = await monitor.checkSendFlushHeartbeat();
    whatsappAssistant.getSendFlushHeartbeat = origGetSendFlushHeartbeat;
    return result.ok === true;
  });
  await checkAsync('a send-flush heartbeat stale by 3 minutes (past the 2-minute staleness tolerance) -> ok:false - this is the exact shape IT reported live (the whole process stalled, not just the webhook)', async () => {
    whatsappAssistant.getSendFlushHeartbeat = async () => ({ ts: Date.now() - 3 * 60 * 1000 });
    const monitor = freshMonitor();
    const result = await monitor.checkSendFlushHeartbeat();
    whatsappAssistant.getSendFlushHeartbeat = origGetSendFlushHeartbeat;
    return result.ok === false && /stopped advancing/.test(result.error);
  });
  await checkAsync('getSendFlushHeartbeat itself throwing reports ok:false, never throws', async () => {
    whatsappAssistant.getSendFlushHeartbeat = async () => { throw new Error('simulated KV failure'); };
    const monitor = freshMonitor();
    const result = await monitor.checkSendFlushHeartbeat();
    whatsappAssistant.getSendFlushHeartbeat = origGetSendFlushHeartbeat;
    return result.ok === false && result.error === 'simulated KV failure';
  });
  await checkAsync('runHealthCheck itself includes sendFlushHeartbeat in its own result shape, alongside the existing schedulerHeartbeat', async () => {
    const monitor = freshMonitor();
    const result = await monitor.runHealthCheck();
    return Object.prototype.hasOwnProperty.call(result, 'sendFlushHeartbeat');
  });

  console.log('='.repeat(70));
  console.log('checkFailedSends - LIVE INCIDENT: a message shown as sent/retried-to-death that never actually reached WhatsApp');
  console.log('='.repeat(70));
  const origListInboxLogForFailedSends = whatsappAssistant.listInboxLog;
  await checkAsync('no recent not_delivered entries at all -> ok:true', async () => {
    whatsappAssistant.listInboxLog = async () => [];
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === true;
  });
  await checkAsync('a single not_delivered entry from 5 minutes ago (within the 30-min lookback) -> ok:false, names the recipient and count, no pattern framing for just one', async () => {
    const now = Date.now();
    whatsappAssistant.listInboxLog = async () => [{ outcome: 'not_delivered', name: 'Test Recipient', chatId: '919999999999', ts: now - 5 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === false && result.count === 1 && result.isPattern === false && /Test Recipient/.test(result.error) && !/gateway issue/.test(result.error);
  });
  await checkAsync('a not_delivered entry from 35 minutes ago (outside the 30-min lookback) -> ok:true, never alarms on an old, already-handled failure', async () => {
    const now = Date.now();
    whatsappAssistant.listInboxLog = async () => [{ outcome: 'not_delivered', name: 'Old Failure', chatId: '919999999998', ts: now - 35 * 60 * 1000 }];
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === true;
  });
  await checkAsync('3+ not_delivered entries within 30 minutes -> flagged as a PATTERN with the exact "looks like a WhatsApp gateway issue" line pointing at the Delivery log export', async () => {
    const now = Date.now();
    whatsappAssistant.listInboxLog = async () => [
      { outcome: 'not_delivered', name: 'Recipient A', chatId: '919999999991', ts: now - 2 * 60 * 1000 },
      { outcome: 'not_delivered', name: 'Recipient B', chatId: '919999999992', ts: now - 10 * 60 * 1000 },
      { outcome: 'not_delivered', name: 'Recipient C', chatId: '919999999993', ts: now - 20 * 60 * 1000 }
    ];
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === false && result.count === 3 && result.isPattern === true && /gateway issue/.test(result.error) && /Delivery log export/.test(result.error);
  });
  await checkAsync('other recent outcomes (sent/send_failed - the latter is only the interim retry-pending state) never trip this check, only the final not_delivered does', async () => {
    const now = Date.now();
    whatsappAssistant.listInboxLog = async () => [
      { outcome: 'sent', name: 'Fine', chatId: '919999999997', ts: now - 2 * 60 * 1000 },
      { outcome: 'send_failed', name: 'Still Retrying', chatId: '919999999996', ts: now - 1 * 60 * 1000 }
    ];
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === true;
  });
  await checkAsync('listInboxLog itself throwing reports ok:false, never throws', async () => {
    whatsappAssistant.listInboxLog = async () => { throw new Error('simulated KV failure'); };
    const monitor = freshMonitor();
    const result = await monitor.checkFailedSends();
    whatsappAssistant.listInboxLog = origListInboxLogForFailedSends;
    return result.ok === false && result.error === 'simulated KV failure';
  });

  console.log('='.repeat(70));
  console.log('runHealthCheck - end to end: the Action-needed slot still reflects every check (commit 4, direct instruction - card VISIBILITY is unchanged even though alert ROUTING moved to per-check)');
  console.log('='.repeat(70));
  const origSendWhatsAppMessage = whatsapp.sendWhatsAppMessage;
  const origSendMail = gmailService.sendMail;
  const origFindOwnerEmployeeRecord = employeeService.findOwnerEmployeeRecord;
  await (async () => {
    // Force checks to fail cleanly (no real network at all). checkKv (via
    // the deleted KV env vars below) is the lever - this block is ONLY
    // about the Action-needed card's own timing now (commit 4 retired the
    // legacy combined alert send entirely - see the per-check tests
    // further down for the NEW owner-only alert behavior, using a lever
    // that doesn't also take down KV itself).
    whatsapp.listMessages = async () => [];
    await whatsappAssistant.clearSystemHealthAlert();
    const savedEnv = {};
    REDIS_ENV_VARS.forEach((k) => { savedEnv[k] = process.env[k]; delete process.env[k]; });
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543210';
    process.env.HR_ADMIN_EMAIL = 'owner@health-monitor-test.local';
    process.env.HEALTH_ALERT_PERSIST_MS = '0';
    whatsapp.sendWhatsAppMessage = async () => ({ ok: true });
    gmailService.sendMail = async () => ({ id: 'test' });
    try {
      const monitor = freshMonitor();
      const first = await monitor.runHealthCheck();
      const healthAlertAfterFirst = await whatsappAssistant.getSystemHealthAlert();
      await checkAsync('the Action-needed slot is set with the real failure list after a failing tick', async () =>
        first.ok === false && Boolean(healthAlertAfterFirst) && Array.isArray(healthAlertAfterFirst.failures) && healthAlertAfterFirst.failures.length > 0);
      // PRE-EXISTING GAP (see the ORIGINAL version of this test, same
      // issue) - getAlertDebounceState/setAlertDebounceState (still used
      // for the Action-needed card's own recovery timing) fall back to
      // this module's in-memory copy while KV is unreachable; the moment
      // REDIS_ENV_VARS is restored it switches back to reading REAL KV,
      // which may hold a stale value an earlier test in this file left
      // behind. Captured here (still memory-backed, correct) and written
      // through explicitly once KV is reachable again.
      const debounceStateFromOutageMemory = await monitor.getAlertDebounceState();
      REDIS_ENV_VARS.forEach((k) => { if (savedEnv[k] !== undefined) process.env[k] = savedEnv[k]; });
      await monitor.setAlertDebounceState(debounceStateFromOutageMemory);
      // checkSchedulerHeartbeat/checkSendFlushHeartbeat need a fresh
      // heartbeat too, or "recovered" would stay ok:false forever on
      // those checks alone, regardless of KV - a real run would have the
      // scheduler itself writing these every tick.
      await whatsappAssistant.recordSchedulerHeartbeat('test-commit');
      await whatsappAssistant.recordSendFlushHeartbeat();
      const recovered = await monitor.runHealthCheck();
      await checkAsync('the FIRST healthy tick after a failure reports ok:true but does NOT yet clear the Action-needed slot (anti-flap: requires a couple of CONSECUTIVE healthy ticks, not just one)', async () => {
        const healthAlertStillThere = await whatsappAssistant.getSystemHealthAlert();
        return recovered.ok === true && Boolean(healthAlertStillThere);
      });
      const recoveredAgain = await monitor.runHealthCheck();
      await checkAsync('a SECOND consecutive healthy tick confirms the recovery and clears the Action-needed slot', async () => {
        const healthAlertAfterRecovery = await whatsappAssistant.getSystemHealthAlert();
        return recoveredAgain.ok === true && healthAlertAfterRecovery === null;
      });
    } finally {
      whatsapp.listMessages = origListMessages;
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage;
      gmailService.sendMail = origSendMail;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord;
      REDIS_ENV_VARS.forEach((k) => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER;
      delete process.env.HR_ADMIN_EMAIL;
      delete process.env.HEALTH_ALERT_PERSIST_MS;
      await whatsappAssistant.clearSystemHealthAlert().catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('Health-alerts overhaul (2026-12), commit 4, direct instruction - the 7 our-side checks now alert OWNER-ONLY via their own independent engine (never the old shared/both-including combined alert)');
  console.log('='.repeat(70));
  await (async () => {
    // Deliberately NOT checkKv (REDIS_ENV_VARS) as the lever here - that
    // also takes down the debounce store itself, which needs its own
    // separate capture/restore dance (see the dedicated restart-
    // durability test further down). checkAiFallbackStreak is a clean
    // our-side lever that never touches KV reachability at all, so the
    // 'ai-fallback-streak' debounce stays on real KV throughout, exactly
    // like a real recovering process would.
    const origSendWhatsAppMessage5 = whatsapp.sendWhatsAppMessage;
    const origSendMail5 = gmailService.sendMail;
    const origGetStreak = whatsappAssistant.getAutoReplyFallbackStreak;
    const origFindOwnerEmployeeRecord5 = employeeService.findOwnerEmployeeRecord;
    whatsapp.listMessages = async () => [];
    employeeService.findOwnerEmployeeRecord = async () => null;
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543216';
    process.env.HR_ADMIN_EMAIL = 'owner@our-side-test.local';
    process.env.IT_ALERT_WHATSAPP = '919876500002';
    process.env.IT_ALERT_EMAIL = 'it@our-side-test.local';
    process.env.HEALTH_ALERT_PERSIST_MS = '0';
    let whatsappRecipients = [], emailRecipients = [];
    whatsapp.sendWhatsAppMessage = async (phone) => { whatsappRecipients.push(phone); return { ok: true }; };
    gmailService.sendMail = async ({ to }) => { emailRecipients.push(to); return { id: 'test' }; };
    try {
      const monitor = freshMonitor();
      await monitor.setCheckDebounceState('ai-fallback-streak', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
      whatsappAssistant.getAutoReplyFallbackStreak = () => 3;
      const first = await monitor.runHealthCheck();
      await checkAsync('an our-side failure (AI fallback streak) alerts on the FIRST tick, OWNER ONLY - IT_ALERT_WHATSAPP/IT_ALERT_EMAIL are configured but never receive it', async () =>
        first.alertSent === true && whatsappRecipients.length === 1 && whatsappRecipients[0] === '919876543216'
        && emailRecipients.length === 1 && emailRecipients[0] === 'owner@our-side-test.local');
      whatsappRecipients = []; emailRecipients = [];
      const second = await monitor.runHealthCheck();
      await checkAsync('a SECOND consecutive failing tick does NOT re-send (this check\'s own independent debounce)', async () =>
        second.alertSent === false && whatsappRecipients.length === 0 && emailRecipients.length === 0);
      whatsappAssistant.getAutoReplyFallbackStreak = () => 0;
      const recovered1 = await monitor.runHealthCheck();
      await checkAsync('one lone healthy tick does not yet send a recovered message (requires 2 consecutive, same as every other check on this engine)', async () =>
        whatsappRecipients.length === 0 && emailRecipients.length === 0 && recovered1.alertSent === false);
      const recovered2 = await monitor.runHealthCheck();
      await checkAsync('a SECOND consecutive healthy tick sends the recovered message, still owner-only', async () =>
        whatsappRecipients.length === 1 && whatsappRecipients[0] === '919876543216' && emailRecipients.length === 1 && emailRecipients[0] === 'owner@our-side-test.local');
    } finally {
      whatsapp.listMessages = origListMessages;
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage5;
      gmailService.sendMail = origSendMail5;
      whatsappAssistant.getAutoReplyFallbackStreak = origGetStreak;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord5;
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL;
      delete process.env.IT_ALERT_WHATSAPP; delete process.env.IT_ALERT_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
      await freshMonitor().setCheckDebounceState('ai-fallback-streak', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null }).catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('HARDENING (2026-11-25, direct instruction), Part A point 2 - "Alert IT and me on BOTH email and WhatsApp... IT_ALERT_EMAIL... IT_ALERT_WHATSAPP" + the 5-minute persistence gate before the FIRST alert of a new incident');
  console.log('='.repeat(70));
  await (async () => {
    const origListMessages2 = whatsapp.listMessages;
    const origSendWhatsAppMessage2 = whatsapp.sendWhatsAppMessage;
    const origSendMail2 = gmailService.sendMail;
    const origFindOwnerEmployeeRecord2 = employeeService.findOwnerEmployeeRecord;
    // checkKv (via the deleted KV env vars) is a clean, simple
    // always-failing lever - the old checkGateway() this used to use
    // instead was removed entirely in the 2026-12 health-alerts overhaul.
    const savedEnv2 = {};
    REDIS_ENV_VARS.forEach((k) => { savedEnv2[k] = process.env[k]; delete process.env[k]; });
    whatsapp.listMessages = async () => [];
    employeeService.findOwnerEmployeeRecord = async () => null;
    try {
      await checkAsync('IT is a SECOND, independent recipient on both channels (IT_ALERT_WHATSAPP/IT_ALERT_EMAIL) - the owner\'s own existing contact is never replaced, both receive the same alert. Lever: gateway decryption failures (commit 4, direct instruction) - a genuinely gateway-side problem, the one case that still correctly includes IT; checkKv no longer does (it\'s owner-only now).', async () => {
        const gatewayV1ForItTest = require('../src/whatsappGatewayV1');
        const origStatus = gatewayV1ForItTest.getNumberStatus;
        const origHealth = gatewayV1ForItTest.getNumberHealth;
        // sendToAlertRecipients routes through whatsappGatewayFacade (not
        // whatsappService directly) once gateway=new - mock the facade's
        // own send, not the old client, or this mock is silently never
        // reached (same gotcha the restart-durability test above already
        // ran into).
        const whatsappSendFacadeForItTest = require('../src/whatsappGatewayFacade');
        const origFacadeSendForItTest = whatsappSendFacadeForItTest.sendWhatsAppMessage;
        process.env.WHATSAPP_GATEWAY = 'new';
        process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543212';
        process.env.HR_ADMIN_EMAIL = 'owner@it-recipients-test.local';
        process.env.IT_ALERT_WHATSAPP = '919876500000';
        process.env.IT_ALERT_EMAIL = 'it@it-recipients-test.local';
        process.env.HEALTH_ALERT_PERSIST_MS = '0';
        gatewayV1ForItTest.getNumberStatus = async () => ({ status: 'active', connected: true });
        gatewayV1ForItTest.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 5 } });
        const whatsappRecipients = [];
        const emailRecipients = [];
        whatsappSendFacadeForItTest.sendWhatsAppMessage = async (phone) => { whatsappRecipients.push(phone); return { ok: true }; };
        gmailService.sendMail = async ({ to }) => { emailRecipients.push(to); return { id: 'test' }; };
        const freshForThisTest = freshMonitor();
        await freshForThisTest.setCheckDebounceState('gateway-decryption', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        const result = await freshForThisTest.runHealthCheck();
        gatewayV1ForItTest.getNumberStatus = origStatus;
        gatewayV1ForItTest.getNumberHealth = origHealth;
        whatsappSendFacadeForItTest.sendWhatsAppMessage = origFacadeSendForItTest;
        delete process.env.WHATSAPP_GATEWAY;
        delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL;
        delete process.env.IT_ALERT_WHATSAPP; delete process.env.IT_ALERT_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
        await freshForThisTest.setCheckDebounceState('gateway-decryption', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null }).catch(() => {});
        return result.alertSent === true && whatsappRecipients.includes('919876543212') && whatsappRecipients.includes('919876500000')
          && emailRecipients.includes('owner@it-recipients-test.local') && emailRecipients.includes('it@it-recipients-test.local');
      });
      await checkAsync('with no IT env vars configured, only the owner\'s own existing channels are used - exactly today\'s behavior, unchanged', async () => {
        process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543213';
        process.env.HR_ADMIN_EMAIL = 'owner@no-it-test.local';
        process.env.HEALTH_ALERT_PERSIST_MS = '0';
        const whatsappRecipients = [];
        const emailRecipients = [];
        whatsapp.sendWhatsAppMessage = async (phone) => { whatsappRecipients.push(phone); return { ok: true }; };
        gmailService.sendMail = async ({ to }) => { emailRecipients.push(to); return { id: 'test' }; };
        const freshForThisTest = freshMonitor();
        await freshForThisTest.setAlertDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false });
        await freshForThisTest.runHealthCheck();
        delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
        return whatsappRecipients.length === 1 && whatsappRecipients[0] === '919876543213' && emailRecipients.length === 1 && emailRecipients[0] === 'owner@no-it-test.local';
      });
      await checkAsync('direct instruction - "for more than 5 minutes, send once": a brand new incident that has NOT yet persisted past the gate does not alert anyone yet, even though the Action-needed card is already set (shows immediately on the health page regardless)', async () => {
        process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543214';
        process.env.HR_ADMIN_EMAIL = 'owner@persist-test.local';
        process.env.HEALTH_ALERT_PERSIST_MS = '2000';
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const freshForThisTest = freshMonitor();
        // Simulates "this incident started 100ms ago" (1900ms inside the
        // 2000ms gate - a wide margin, not a tight race against the full
        // gate's own Promise.all of 10 checks under real parallel-suite
        // CPU contention) - wasFailingLastTick already true so THIS tick
        // is treated as a continuation, never a fresh start that would
        // reset the clock to now.
        await freshForThisTest.setAlertDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: Date.now() - 100, alertSentForIncident: false });
        const result = await freshForThisTest.runHealthCheck();
        const cardIsSet = Boolean(await whatsappAssistant.getSystemHealthAlert());
        delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
        await whatsappAssistant.clearSystemHealthAlert().catch(() => {});
        return result.ok === false && result.alertSent === false && calls === 0 && cardIsSet === true;
      });
      await checkAsync('the SAME ongoing incident, once it HAS persisted past the gate, alerts exactly once. Commit 4 - seeds the NEW per-check engine\'s own debounce (kv checkKey) directly, since the legacy combined debounce no longer sends anything itself.', async () => {
        process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543215';
        process.env.HR_ADMIN_EMAIL = 'owner@persist-test-2.local';
        process.env.HEALTH_ALERT_PERSIST_MS = '50';
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const freshForThisTest = freshMonitor();
        // "this incident started 5s ago" - comfortably past the 50ms gate,
        // a wide margin in the OTHER direction from the test above (no
        // race here either way: real time only ever moves forward, so a
        // seed this far in the past can never fail to have "persisted
        // long enough" by the time this tick finishes, regardless of how
        // much CPU contention delays that finish).
        await freshForThisTest.setCheckDebounceState('kv', { lastAlertSentAt: 0, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: Date.now() - 5000, alertSentForIncident: false, incidentId: null });
        const result = await freshForThisTest.runHealthCheck();
        delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
        await whatsappAssistant.clearSystemHealthAlert().catch(() => {});
        await freshForThisTest.setCheckDebounceState('kv', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null }).catch(() => {});
        return result.ok === false && result.alertSent === true && calls === 2; // 1 WhatsApp + 1 email, from kv's own owner-only alert
      });
    } finally {
      whatsapp.listMessages = origListMessages2;
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage2;
      gmailService.sendMail = origSendMail2;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord2;
      REDIS_ENV_VARS.forEach((k) => { if (savedEnv2[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv2[k]; });
      await freshMonitor().setAlertDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false }).catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('UI fix (2026-12), direct instruction, item 4 - gateway status pill: its OWN debounce/alert track, deliberately separate from the general multi-check one above');
  console.log('='.repeat(70));
  await (async () => {
    const origListMessages3 = whatsapp.listMessages;
    const origSendWhatsAppMessage3 = whatsapp.sendWhatsAppMessage;
    const origSendMail3 = gmailService.sendMail;
    const origFindOwnerEmployeeRecord3 = employeeService.findOwnerEmployeeRecord;
    whatsapp.listMessages = async () => [];
    employeeService.findOwnerEmployeeRecord = async () => null;
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543299';
    process.env.HR_ADMIN_EMAIL = 'owner@gateway-pill-test.local';
    const GW_PILL_DEFAULTS = { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false };
    try {
      await checkAsync('updateGatewayPillState: a healthy check never sets failingSince/alertSentForIncident, never alerts anyone', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const debounce = await monitor.updateGatewayPillState({ ok: true });
        return debounce.failingSince === 0 && debounce.alertSentForIncident === false && calls === 0;
      });
      await checkAsync('updateGatewayPillState: a brand-new failing tick starts the clock but does NOT alert yet (default 5-minute threshold, this tick is ~0ms in)', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const debounce = await monitor.updateGatewayPillState({ ok: false, error: 'simulated gateway problem' });
        return debounce.failingSince > 0 && debounce.alertSentForIncident === false && calls === 0;
      });
      await checkAsync('updateGatewayPillState: once persisted past the (test-lowered) 5-minute gate, sends a GATEWAY-SPECIFIC alert exactly once (never the general "SUBH health check failed" wording)', async () => {
        process.env.HEALTH_ALERT_PERSIST_MS = '0';
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(Object.assign({}, GW_PILL_DEFAULTS, { wasFailingLastTick: true, failingSince: Date.now() - 100 }));
        let calls = 0;
        let sentText = null;
        whatsapp.sendWhatsAppMessage = async (phone, text) => { calls++; sentText = text; return { ok: true }; };
        gmailService.sendMail = async ({ text }) => { calls++; sentText = text; return { id: 'test' }; };
        const debounce = await monitor.updateGatewayPillState({ ok: false, error: 'simulated gateway problem' });
        delete process.env.HEALTH_ALERT_PERSIST_MS;
        // Commit 5, direct instruction - exact wording: "SUBH WhatsApp
        // gateway Reconnecting/Disconnected since <time>. SUBH replies
        // are paused. Last message received <time>." No status field on
        // this check result -> "Disconnected" (gatewayStatusWord's own
        // default for anything that isn't a confirmed "linking" status).
        return debounce.alertSentForIncident === true && calls === 2
          && /SUBH WhatsApp gateway Disconnected since/.test(sentText) && /SUBH replies are paused/.test(sentText) && /Last message received/.test(sentText);
      });
      await (async () => {
        const origIsWithinWorkingHoursNowGw = whatsappAssistant.isWithinWorkingHoursNow;
        try {
          await checkAsync('LIVE INCIDENT fix (2026-12, "stuck alert repeats") - updateGatewayPillState: a repeat reminder only fires after 24h+ AND during working hours', async () => {
            const monitor = freshMonitor();
            const now = Date.now();
            await monitor.setGatewayPillDebounceState(Object.assign({}, GW_PILL_DEFAULTS, { wasFailingLastTick: true, alertSentForIncident: true, ownAlertSent: true, failingSince: now - 48 * 60 * 60 * 1000, lastAlertSentAt: now - 25 * 60 * 60 * 1000 }));
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => true;
            const debounce = await monitor.updateGatewayPillState({ ok: false, error: 'still down' });
            return debounce.alertSentForIncident === true && calls === 2;
          });
          await checkAsync('updateGatewayPillState: the same repeat reminder, due at the 24h mark but OUTSIDE working hours, waits instead of sending at 2am', async () => {
            const monitor = freshMonitor();
            const now = Date.now();
            await monitor.setGatewayPillDebounceState(Object.assign({}, GW_PILL_DEFAULTS, { wasFailingLastTick: true, alertSentForIncident: true, ownAlertSent: true, failingSince: now - 48 * 60 * 60 * 1000, lastAlertSentAt: now - 25 * 60 * 60 * 1000 }));
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => false;
            await monitor.updateGatewayPillState({ ok: false, error: 'still down' });
            return calls === 0;
          });
        } finally {
          whatsappAssistant.isWithinWorkingHoursNow = origIsWithinWorkingHoursNowGw;
        }
      })();
      await checkAsync('updateGatewayPillState: after an alerted incident, 2 CONSECUTIVE healthy ticks send a GATEWAY-SPECIFIC "recovered" alert and set recoveredAt (a single healthy tick alone does not yet)', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(Object.assign({}, GW_PILL_DEFAULTS, { wasFailingLastTick: true, alertSentForIncident: true, ownAlertSent: true, failingSince: Date.now() - 100000 }));
        let calls = 0;
        let sentText = null;
        whatsapp.sendWhatsAppMessage = async (phone, text) => { calls++; sentText = text; return { ok: true }; };
        gmailService.sendMail = async ({ text }) => { calls++; sentText = text; return { id: 'test' }; };
        const afterFirstHealthyTick = await monitor.updateGatewayPillState({ ok: true });
        const notYetRecovered = calls === 0 && afterFirstHealthyTick.recoveredAt === 0;
        const afterSecondHealthyTick = await monitor.updateGatewayPillState({ ok: true });
        // Commit 5, direct instruction - exact wording: "SUBH WhatsApp
        // gateway connected again at <time> (down <duration>)."
        return notYetRecovered && calls === 2 && /SUBH WhatsApp gateway connected again at/.test(sentText) && /\(down /.test(sentText)
          && afterSecondHealthyTick.recoveredAt > 0 && afterSecondHealthyTick.alertSentForIncident === false;
      });
      await checkAsync('updateGatewayPillState: suppressAlert:true (the general alert already covers this exact gateway failure this tick) - never sends ITS OWN down alert, still marks the incident alerted for re-alert-timing purposes, never sets ownAlertSent', async () => {
        process.env.HEALTH_ALERT_PERSIST_MS = '0';
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const debounce = await monitor.updateGatewayPillState({ ok: false, error: 'simulated' }, { suppressAlert: true });
        delete process.env.HEALTH_ALERT_PERSIST_MS;
        return calls === 0 && debounce.alertSentForIncident === true && debounce.ownAlertSent === false;
      });
      await checkAsync('updateGatewayPillState: a suppressed incident\'s own recovery is ALSO silent (the general channel\'s own recovery message already covers it) - never a duplicate "recovered" message', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState(Object.assign({}, GW_PILL_DEFAULTS, { wasFailingLastTick: true, alertSentForIncident: true, ownAlertSent: false, failingSince: Date.now() - 100000 }));
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        await monitor.updateGatewayPillState({ ok: true });
        const afterSecondHealthyTick = await monitor.updateGatewayPillState({ ok: true });
        return calls === 0 && afterSecondHealthyTick.recoveredAt === 0 && afterSecondHealthyTick.alertSentForIncident === false;
      });
      // The gateway pill now tracks gatewayV1Session (the real new-gateway
      // check), never the old checkGateway() this used to toggle via
      // whatsapp.getConnectionStatus (removed entirely in the 2026-12
      // health-alerts overhaul) - checkGatewayV1Session itself requires 3
      // CONSECUTIVE bad readings before it reports ok:false (see its own
      // "require several consecutive failures" tests further down this
      // file), so these 3 tests drive runHealthCheck() that many times
      // instead of once.
      const gatewayV1ForPill = require('../src/whatsappGatewayV1');
      const origPillGetNumberStatus = gatewayV1ForPill.getNumberStatus;
      const origPillGetNumberHealth = gatewayV1ForPill.getNumberHealth;
      const origPillGatewayEnv = process.env.WHATSAPP_GATEWAY;
      process.env.WHATSAPP_GATEWAY = 'new';
      const { Redis } = require('@upstash/redis');
      const pillRedis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
      try {
        await checkAsync('getGatewayPillStatus: green (no note) once the active gateway check is genuinely healthy', async () => {
          await pillRedis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
          gatewayV1ForPill.getNumberStatus = async () => ({ status: 'active', connected: true });
          gatewayV1ForPill.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 0, duplicatesSuppressed: 0 } });
          const monitor = freshMonitor();
          await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
          await monitor.runHealthCheck();
          const status = await monitor.getGatewayPillStatus();
          return status.severity === 'green' && status.note === null && status.sinceMs === null;
        });
        await checkAsync('getGatewayPillStatus: amber (not yet red) while a fresh gateway failure sits under the 5-minute threshold', async () => {
          await pillRedis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
          gatewayV1ForPill.getNumberStatus = async () => ({ status: 'relink_required', connected: false });
          gatewayV1ForPill.getNumberHealth = async () => ({ lastHour: {} });
          const monitor = freshMonitor();
          await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
          await monitor.runHealthCheck(); await monitor.runHealthCheck(); await monitor.runHealthCheck(); // 3 consecutive bad ticks to confirm the failure
          const status = await monitor.getGatewayPillStatus();
          return status.severity === 'amber' && typeof status.sinceMs === 'number' && /gateway/i.test(status.note || '');
        });
        await checkAsync('getGatewayPillStatus: red once the SAME ongoing gateway failure has persisted past the (test-lowered) threshold', async () => {
          process.env.HEALTH_ALERT_PERSIST_MS = '0';
          await pillRedis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
          gatewayV1ForPill.getNumberStatus = async () => ({ status: 'relink_required', connected: false });
          gatewayV1ForPill.getNumberHealth = async () => ({ lastHour: {} });
          const monitor = freshMonitor();
          await monitor.setGatewayPillDebounceState(GW_PILL_DEFAULTS);
          await monitor.runHealthCheck(); await monitor.runHealthCheck(); await monitor.runHealthCheck();
          const status = await monitor.getGatewayPillStatus();
          delete process.env.HEALTH_ALERT_PERSIST_MS;
          return status.severity === 'red' && typeof status.sinceMs === 'number';
        });
      } finally {
        gatewayV1ForPill.getNumberStatus = origPillGetNumberStatus;
        gatewayV1ForPill.getNumberHealth = origPillGetNumberHealth;
        if (origPillGatewayEnv === undefined) delete process.env.WHATSAPP_GATEWAY; else process.env.WHATSAPP_GATEWAY = origPillGatewayEnv;
        await pillRedis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
      }
    } finally {
      whatsapp.listMessages = origListMessages3;
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage3;
      gmailService.sendMail = origSendMail3;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord3;
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER;
      delete process.env.HR_ADMIN_EMAIL;
      delete process.env.HEALTH_ALERT_PERSIST_MS;
      await freshMonitor().setGatewayPillDebounceState(GW_PILL_DEFAULTS).catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('listActionNeededItems - the real red card actually shows up');
  console.log('='.repeat(70));
  await checkAsync('once a health alert is set, listActionNeededItems surfaces it as its own kind with the real failure list intact', async () => {
    await whatsappAssistant.setSystemHealthAlert({ failures: ['Data store (subh-store/KV) unreachable: simulated'] });
    const items = await whatsappAssistant.listActionNeededItems();
    const found = items.find((i) => i.kind === 'system_health_alert');
    await whatsappAssistant.clearSystemHealthAlert();
    return Boolean(found) && found.category === 'data_requests' && found.data.failures[0].includes('subh-store/KV') && found.data.failures[0].includes('unreachable');
  });
  await checkAsync('once dismissed/cleared, listActionNeededItems no longer shows it', async () => {
    await whatsappAssistant.setSystemHealthAlert({ failures: ['test'] });
    await whatsappAssistant.clearSystemHealthAlert();
    const items = await whatsappAssistant.listActionNeededItems();
    return !items.some((i) => i.kind === 'system_health_alert');
  });

  console.log('='.repeat(70));
  console.log('checkKvLatency / checkEventLoopLag / checkAiFallbackStreak - LIVE INCIDENT (2026-11), direct instruction - "slow KV (p95 above a threshold), event-loop lag, AI call failures (alert after 3 in a row)"');
  console.log('='.repeat(70));
  await checkAsync('checkKvLatency with no samples yet reports ok:true (never a false alarm before the first real check has run)', async () => {
    const monitor = freshMonitor();
    const result = await monitor.checkKvLatency();
    return result.ok === true;
  });
  await checkAsync('checkKvLatency reports ok:false once the p95 of recent checkKv latencies crosses the threshold', async () => {
    const monitor = freshMonitor();
    for (let i = 0; i < 10; i++) monitor.recordKvLatency(2000); // well over the 1500ms default
    const result = await monitor.checkKvLatency();
    return result.ok === false && /KV p95 latency/.test(result.error) && result.p95 === 2000;
  });
  await checkAsync('checkKvLatency stays ok:true for normal, fast latencies', async () => {
    const monitor = freshMonitor();
    [40, 55, 60, 48, 52].forEach((ms) => monitor.recordKvLatency(ms));
    const result = await monitor.checkKvLatency();
    return result.ok === true;
  });
  await checkAsync('checkEventLoopLag with no metrics sample yet reports ok:true', async () => {
    const monitor = freshMonitor();
    const result = await monitor.checkEventLoopLag();
    return result.ok === true;
  });
  await checkAsync('getAutoReplyFallbackStreak starts at 0 with nothing recorded', async () => {
    // Deliberately NOT a require-cache reload (unlike freshMonitor() for
    // systemHealthMonitor) - this module is shared with the rest of this
    // suite via the one `whatsappAssistant` reference captured at the top
    // of main(); reloading it fresh here would leave systemHealthMonitor's
    // own lazy require('./whatsappAssistant') pointing at a DIFFERENT
    // module instance than this test's own mock reassignments below.
    return whatsappAssistant.getAutoReplyFallbackStreak() === 0;
  });
  await checkAsync('checkAiFallbackStreak reports ok:false once 3+ fallbacks have fired recently - the real "AI call failures" signal', async () => {
    const monitor = freshMonitor();
    const origGetStreak = whatsappAssistant.getAutoReplyFallbackStreak;
    whatsappAssistant.getAutoReplyFallbackStreak = () => 3;
    const result = await monitor.checkAiFallbackStreak();
    whatsappAssistant.getAutoReplyFallbackStreak = origGetStreak;
    return result.ok === false && /3 AI reply failures/.test(result.error);
  });
  await checkAsync('checkAiFallbackStreak stays ok:true under the 3-in-a-row threshold', async () => {
    const monitor = freshMonitor();
    const origGetStreak = whatsappAssistant.getAutoReplyFallbackStreak;
    whatsappAssistant.getAutoReplyFallbackStreak = () => 1;
    const result = await monitor.checkAiFallbackStreak();
    whatsappAssistant.getAutoReplyFallbackStreak = origGetStreak;
    return result.ok === true;
  });
  await checkAsync('runHealthCheck includes the 3 new checks in its own result shape without breaking the existing failure/recovery behavior', async () => {
    const monitor = freshMonitor();
    whatsapp.listMessages = async () => [];
    await whatsappAssistant.recordSchedulerHeartbeat('test-commit-2');
    await whatsappAssistant.recordSendFlushHeartbeat();
    const result = await monitor.runHealthCheck();
    whatsapp.listMessages = origListMessages;
    await whatsappAssistant.clearSystemHealthAlert().catch(() => {});
    return result.ok === true && Boolean(result.kvLatency) && Boolean(result.eventLoopLag) && Boolean(result.aiFallbackStreak);
  });

  console.log('='.repeat(70));
  console.log('AI fallback alert (2026-11, direct instruction) - "raise a red Action-needed card + owner alert every time [the fallback] is used"');
  console.log('='.repeat(70));
  await checkAsync('setAiFallbackAlert writes a durable record with a running count, getAiFallbackAlert reads it back', async () => {
    await whatsappAssistant.clearAiFallbackAlert();
    await whatsappAssistant.setAiFallbackAlert({ contactName: 'Test Contact', lang: 'banglish', replyText: 'fallback text' });
    const second = await whatsappAssistant.setAiFallbackAlert({ contactName: 'Test Contact 2', lang: 'english', replyText: 'fallback text 2' });
    const read = await whatsappAssistant.getAiFallbackAlert();
    await whatsappAssistant.clearAiFallbackAlert();
    return second.count === 2 && read.count === 2 && read.contactName === 'Test Contact 2' && typeof read.firstFiredAt === 'number' && typeof read.lastFiredAt === 'number';
  });
  await checkAsync('once set, listActionNeededItems surfaces it as its own kind (ai_fallback_alert)', async () => {
    await whatsappAssistant.clearAiFallbackAlert();
    await whatsappAssistant.setAiFallbackAlert({ contactName: 'Card Test Contact', lang: 'hinglish' });
    const items = await whatsappAssistant.listActionNeededItems();
    const found = items.find((i) => i.kind === 'ai_fallback_alert');
    await whatsappAssistant.clearAiFallbackAlert();
    return Boolean(found) && found.category === 'data_requests' && found.data.contactName === 'Card Test Contact';
  });
  await checkAsync('once dismissed/cleared, listActionNeededItems no longer shows the AI fallback card', async () => {
    await whatsappAssistant.setAiFallbackAlert({ contactName: 'x' });
    await whatsappAssistant.clearAiFallbackAlert();
    const items = await whatsappAssistant.listActionNeededItems();
    return !items.some((i) => i.kind === 'ai_fallback_alert');
  });

  console.log('='.repeat(70));
  console.log('checkGatewayV1Session - new WhatsApp gateway session health (Commit 3, direct instruction)');
  console.log('='.repeat(70));
  const gatewayV1 = require('../src/whatsappGatewayV1');
  const origGetNumberStatus = gatewayV1.getNumberStatus;
  const origGetNumberHealth = gatewayV1.getNumberHealth;
  function restoreGatewayV1() { gatewayV1.getNumberStatus = origGetNumberStatus; gatewayV1.getNumberHealth = origGetNumberHealth; }
  await checkAsync('with WHATSAPP_GATEWAY not "new", reports ok:true without ever calling the gateway (true no-op)', async () => {
    delete process.env.WHATSAPP_GATEWAY;
    let called = false;
    gatewayV1.getNumberStatus = async () => { called = true; return {}; };
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === true && called === false;
    } finally { restoreGatewayV1(); }
  });
  await checkAsync('with the gateway enabled and a healthy status/health response, reports ok:true', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    gatewayV1.getNumberStatus = async () => ({ status: 'active', connected: true });
    gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 0, duplicatesSuppressed: 3 } });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === true && result.decryptionFailures === 0 && result.duplicatesSuppressed === 3;
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; }
  });
  await checkAsync('direct instruction - "require several consecutive failures": a "relink_required" status reports ok:true (within its own confirm window) for the first 2 checks, and only ok:false naming the bad status on the 3rd CONSECUTIVE one', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
    gatewayV1.getNumberStatus = async () => ({ status: 'relink_required', connected: false });
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      const first = await monitor.checkGatewayV1Session();
      const second = await monitor.checkGatewayV1Session();
      const third = await monitor.checkGatewayV1Session();
      return first.ok === true && /confirm window/.test(first.note || '')
        && second.ok === true && /confirm window/.test(second.note || '')
        && third.ok === false && /relink_required/.test(third.error);
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {}); }
  });
  await checkAsync('direct instruction - a single transient bad reading (e.g. right after a real reconnect) that then recovers NEVER reaches the confirm threshold at all - the counter resets on any healthy reading', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      gatewayV1.getNumberStatus = async () => ({ status: 'relink_required', connected: false });
      const first = await monitor.checkGatewayV1Session();
      gatewayV1.getNumberStatus = async () => ({ status: 'active', connected: true });
      const second = await monitor.checkGatewayV1Session();
      gatewayV1.getNumberStatus = async () => ({ status: 'relink_required', connected: false });
      const third = await monitor.checkGatewayV1Session();
      // third is only the FIRST bad reading again (the counter reset after
      // `second`), so it must still be within its own confirm window, not
      // a false "3rd in a row" purely from stale counting.
      return first.ok === true && second.ok === true && third.ok === true && /confirm window/.test(third.note || '');
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {}); }
  });
  await checkAsync('LIVE INCIDENT (2026-11-24), ROOT CAUSE, direct instruction - status "active" with a momentary connected:false blip reports ok:true, no alert - this was the exact live bug (a healthy session alerted on essentially every single 2-minute tick)', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    gatewayV1.getNumberStatus = async () => ({ status: 'active', connected: false });
    gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 0, duplicatesSuppressed: 0 } });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === true;
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; }
  });
  await checkAsync('with the gateway enabled and status "disabled" persisting 3 consecutive checks, reports ok:false naming the bad status', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
    gatewayV1.getNumberStatus = async () => ({ status: 'disabled', connected: false });
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      await monitor.checkGatewayV1Session();
      await monitor.checkGatewayV1Session();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === false && /disabled/.test(result.error);
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {}); }
  });
  await checkAsync('direct instruction - "linking = connecting (warn only after a few minutes)": a FRESH "linking" sighting reports ok:true (within its own grace period), never an immediate alarm', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.del('wa-gatewayv1-linking-since').catch(() => {});
    gatewayV1.getNumberStatus = async () => ({ status: 'linking', connected: false });
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === true && /grace period/.test(result.note || '');
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-linking-since').catch(() => {}); }
  });
  await checkAsync('direct instruction - a "linking" status that has PERSISTED past the grace window (simulated via a pre-seeded old timestamp) reports ok:false, naming how long it has been linking', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.set('wa-gatewayv1-linking-since', String(Date.now() - 6 * 60 * 1000)); // 6 minutes ago - past the 5-minute grace window
    gatewayV1.getNumberStatus = async () => ({ status: 'linking', connected: false });
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === false && /linking/.test(result.error) && /minute/.test(result.error);
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-linking-since').catch(() => {}); }
  });
  await checkAsync('once status moves back to "active", the linking-since timer is cleared - a LATER linking spell starts its own fresh grace period, never inheriting an old timestamp', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.set('wa-gatewayv1-linking-since', String(Date.now() - 6 * 60 * 1000));
    gatewayV1.getNumberStatus = async () => ({ status: 'active', connected: true });
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      await monitor.checkGatewayV1Session();
      const since = await redis.get('wa-gatewayv1-linking-since');
      return !since;
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-linking-since').catch(() => {}); }
  });
  await checkAsync('LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul - decryption failures no longer affect checkGatewayV1Session AT ALL (reports ok:true even with failures present) - they are their own independent check now (checkGatewayDecryptionFailures, tested below)', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    gatewayV1.getNumberStatus = async () => ({ status: 'active', connected: true });
    gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 2, duplicatesSuppressed: 0 } });
    try {
      const monitor = freshMonitor();
      const result = await monitor.checkGatewayV1Session();
      return result.ok === true && result.decryptionFailures === 2;
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; }
  });

  console.log('='.repeat(70));
  console.log('LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul - checkGatewayDecryptionFailures: its own 3+/hour OR one message undecryptable 10+ min threshold');
  console.log('='.repeat(70));
  await (async () => {
    const { Redis } = require('@upstash/redis');
    const decryptRedis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    async function freshDecryptCheck() {
      await decryptRedis.del('wa-gatewayv1-decrypt-first-seen').catch(() => {});
      return freshMonitor();
    }
    try {
      await checkAsync('with WHATSAPP_GATEWAY not "new", reports ok:true without ever calling the gateway (true no-op)', async () => {
        let called = false;
        gatewayV1.getNumberHealth = async () => { called = true; return { lastHour: {} }; };
        const monitor = await freshDecryptCheck();
        const result = await monitor.checkGatewayDecryptionFailures();
        return result.ok === true && called === false;
      });
      await checkAsync('zero decryption failures reports ok:true and clears the first-seen timer', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 0 } });
        const monitor = await freshDecryptCheck();
        const result = await monitor.checkGatewayDecryptionFailures();
        const since = await decryptRedis.get('wa-gatewayv1-decrypt-first-seen');
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true && result.decryptionFailures === 0 && !since;
      });
      await checkAsync('1-2 decryption failures, freshly seen (well under 10 min), stays ok:true (under both the count and duration threshold)', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 2 } });
        const monitor = await freshDecryptCheck();
        const result = await monitor.checkGatewayDecryptionFailures();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true && result.decryptionFailures === 2;
      });
      await checkAsync('direct instruction - "3+ per hour": 3 decryption failures reports ok:false immediately, even freshly seen (count threshold alone is enough)', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 3 } });
        const monitor = await freshDecryptCheck();
        const result = await monitor.checkGatewayDecryptionFailures();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /3 message decryption failure/.test(result.error);
      });
      await checkAsync('direct instruction - "one message undecryptable for 10+ minutes": a single failure (below the count threshold) that has persisted past 10 minutes reports ok:false, naming how long - simulated via a pre-seeded old first-seen timestamp', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 1 } });
        await decryptRedis.set('wa-gatewayv1-decrypt-first-seen', String(Date.now() - 11 * 60 * 1000));
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayDecryptionFailures();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /1 message decryption failure/.test(result.error) && /ongoing 11\+ min/.test(result.error);
      });
      await checkAsync('a single failure well under 10 minutes stays ok:true (duration threshold not yet reached, count threshold not reached either)', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        gatewayV1.getNumberHealth = async () => ({ lastHour: { decryptionFailures: 1 } });
        const monitor = await freshDecryptCheck();
        const result = await monitor.checkGatewayDecryptionFailures();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true && result.decryptionFailures === 1;
      });
    } finally {
      restoreGatewayV1();
      delete process.env.WHATSAPP_GATEWAY;
      await decryptRedis.del('wa-gatewayv1-decrypt-first-seen').catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('Health-alerts overhaul (2026-12), commit 5, direct instruction - checkGatewayEventsPoll: "events-not-delivered" (the /events backup poller used to swallow its own failures with only a console.error)');
  console.log('='.repeat(70));
  await (async () => {
    const receiveForEventsPollTest = require('../src/whatsappGatewayV1Receive');
    const origGetPollDiagnostics = receiveForEventsPollTest.getPollDiagnostics;
    try {
      await checkAsync('with WHATSAPP_GATEWAY not "new", reports ok:true without ever reading poll diagnostics (true no-op)', async () => {
        let called = false;
        receiveForEventsPollTest.getPollDiagnostics = async () => { called = true; return null; };
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        return result.ok === true && called === false;
      });
      await checkAsync('a fresh, successful poll (recorded moments ago) reports ok:true', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        receiveForEventsPollTest.getPollDiagnostics = async () => ({ ok: true, at: Date.now() - 1000, totalSeen: 2, totalKept: 2 });
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true;
      });
      await checkAsync('direct instruction - "events-not-delivered": the last recorded poll attempt itself failed (fresh, but ok:false) reports ok:false, naming the real error', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        receiveForEventsPollTest.getPollDiagnostics = async () => ({ ok: false, at: Date.now() - 1000, error: 'GET /v1/numbers/{id}/events failed: 503 (210ms)' });
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /events poll is failing/.test(result.error) && /503/.test(result.error);
      });
      await checkAsync('the poll has gone stale (last recorded attempt is old, whether or not it once succeeded) reports ok:false - polling may have stopped entirely, not just failing', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        receiveForEventsPollTest.getPollDiagnostics = async () => ({ ok: true, at: Date.now() - 10 * 60 * 1000 });
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /last ran 10 min ago/.test(result.error);
      });
      await checkAsync('no poll diagnostics ever recorded, but within the startup grace period -> ok:true, never a false alarm on a fresh deploy', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        receiveForEventsPollTest.getPollDiagnostics = async () => null;
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true;
      });
      await checkAsync('getPollDiagnostics itself throwing reports ok:false, never throws out of this check', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        receiveForEventsPollTest.getPollDiagnostics = async () => { throw new Error('simulated KV read failure'); };
        const monitor = freshMonitor();
        const result = await monitor.checkGatewayEventsPoll();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /simulated KV read failure/.test(result.error);
      });
    } finally {
      receiveForEventsPollTest.getPollDiagnostics = origGetPollDiagnostics;
      delete process.env.WHATSAPP_GATEWAY;
    }
  })();

  console.log('='.repeat(70));
  console.log('LIVE INCIDENT fix (2026-12), "flow-health alert" - checkIncomingMessageFlow: status active but no incoming message for 60 min in working hours');
  console.log('='.repeat(70));
  await (async () => {
    const origIsWithinWorkingHoursNow = whatsappAssistant.isWithinWorkingHoursNow;
    const whatsappSendForFlowTest = require('../src/whatsappGatewayFacade');
    const origListMessages = whatsappSendForFlowTest.listMessages;
    try {
      await checkAsync('with WHATSAPP_GATEWAY not "new", reports ok:true (true no-op)', async () => {
        const monitor = freshMonitor();
        const result = await monitor.checkIncomingMessageFlow();
        return result.ok === true;
      });
      await checkAsync('gateway enabled but no session has ever been recorded as healthy yet -> ok:true (the gateway-connection check already covers an unhealthy/unknown session)', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        const monitor = freshMonitor();
        const result = await monitor.checkIncomingMessageFlow();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true;
      });
      await checkAsync('session healthy, but OUTSIDE working hours -> ok:true, never an after-hours false alarm', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        const monitor = freshMonitor();
        monitor.pushGatewayStatusFromWebhook('open');
        whatsappAssistant.isWithinWorkingHoursNow = async () => false;
        const result = await monitor.checkIncomingMessageFlow();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true && /outside working hours/.test(result.note || '');
      });
      await checkAsync('session healthy, WITHIN working hours, last incoming message is over 60 min old -> ok:false, naming the exact age', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        const monitor = freshMonitor();
        monitor.pushGatewayStatusFromWebhook('open');
        whatsappAssistant.isWithinWorkingHoursNow = async () => true;
        whatsappSendForFlowTest.listMessages = async () => [{ direction: 'incoming', recipient: '919800006001', created_at: new Date(Date.now() - 75 * 60 * 1000).toISOString() }];
        const result = await monitor.checkIncomingMessageFlow();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === false && /no incoming message has arrived in 75 min/.test(result.error);
      });
      await checkAsync('session healthy, WITHIN working hours, last incoming message is recent (<60 min) -> ok:true', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        const monitor = freshMonitor();
        monitor.pushGatewayStatusFromWebhook('open');
        whatsappAssistant.isWithinWorkingHoursNow = async () => true;
        whatsappSendForFlowTest.listMessages = async () => [{ direction: 'incoming', recipient: '919800006002', created_at: new Date(Date.now() - 5 * 60 * 1000).toISOString() }];
        const result = await monitor.checkIncomingMessageFlow();
        delete process.env.WHATSAPP_GATEWAY;
        return result.ok === true;
      });
      await checkAsync('getGatewayPillStatus: a failing flow check while the connection itself is green shows amber with "no messages for N min", never downgrading a genuine connection failure', async () => {
        process.env.WHATSAPP_GATEWAY = 'new';
        const monitor = freshMonitor();
        monitor.pushGatewayStatusFromWebhook('open');
        whatsappAssistant.isWithinWorkingHoursNow = async () => true;
        whatsappSendForFlowTest.listMessages = async () => [{ direction: 'incoming', recipient: '919800006003', created_at: new Date(Date.now() - 90 * 60 * 1000).toISOString() }];
        // getGatewayPillStatus reads latestFlowHealthCheck, which only
        // runHealthCheck's own tick sets in production - mirror that one
        // assignment directly here, rather than running the whole tick
        // (which touches many unrelated checks).
        const flowResult = await monitor.checkIncomingMessageFlow();
        monitor.__setLatestFlowHealthCheckForTest(flowResult);
        const pill = await monitor.getGatewayPillStatus();
        delete process.env.WHATSAPP_GATEWAY;
        return pill.severity === 'amber' && pill.flowSilenceMinutes === 90 && /no messages for 90 min/.test(pill.note || '');
      });
    } finally {
      whatsappAssistant.isWithinWorkingHoursNow = origIsWithinWorkingHoursNow;
      whatsappSendForFlowTest.listMessages = origListMessages;
      delete process.env.WHATSAPP_GATEWAY;
    }
  })();

  console.log('='.repeat(70));
  console.log('Health-alerts overhaul (2026-12), commit 5, direct instruction - gateway down/recovered alert EXACT wording and Reconnecting-vs-Disconnected');
  console.log('='.repeat(70));
  await (async () => {
    const origSendWhatsAppMessage6 = whatsapp.sendWhatsAppMessage;
    const origSendMail6 = gmailService.sendMail;
    const origFindOwnerEmployeeRecord6 = employeeService.findOwnerEmployeeRecord;
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543217';
    process.env.HR_ADMIN_EMAIL = 'owner@gateway-wording-test.local';
    process.env.HEALTH_ALERT_PERSIST_MS = '0';
    employeeService.findOwnerEmployeeRecord = async () => null;
    try {
      await checkAsync('a "linking" status reads as "Reconnecting" in the down alert, with "Last message received <time>" naming the passed-through lastIncomingAt', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: Date.now() - 100, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false });
        let sentText = null;
        whatsapp.sendWhatsAppMessage = async (phone, text) => { sentText = text; return { ok: true }; };
        gmailService.sendMail = async ({ text }) => { sentText = text; return { id: 'test' }; };
        const lastIncomingAt = Date.now() - 20 * 60 * 1000;
        await monitor.updateGatewayPillState({ ok: false, error: 'x', status: { status: 'linking' } }, { lastIncomingAt });
        return /SUBH WhatsApp gateway Reconnecting since/.test(sentText) && /Last message received/.test(sentText) && !/Disconnected/.test(sentText);
      });
      await checkAsync('no lastIncomingAt available (e.g. no incoming messages at all) reads as "Last message received never", never throws or omits the sentence', async () => {
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: Date.now() - 100, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false });
        let sentText = null;
        whatsapp.sendWhatsAppMessage = async (phone, text) => { sentText = text; return { ok: true }; };
        gmailService.sendMail = async ({ text }) => { sentText = text; return { id: 'test' }; };
        await monitor.updateGatewayPillState({ ok: false, error: 'x', status: { status: 'disabled' } }, {});
        return /SUBH WhatsApp gateway Disconnected since/.test(sentText) && /Last message received never/.test(sentText);
      });
    } finally {
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage6;
      gmailService.sendMail = origSendMail6;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord6;
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
      await freshMonitor().setGatewayPillDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false }).catch(() => {});
    }
  })();

  console.log('='.repeat(70));
  console.log('LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul - updateCheckAlertState: generic per-check debounce/incident engine (one alert + one Recovered per incident, owner-only vs owner+IT routing)');
  console.log('='.repeat(70));
  await (async () => {
    const origSendWhatsAppMessage4 = whatsapp.sendWhatsAppMessage;
    const origSendMail4 = gmailService.sendMail;
    const origFindOwnerEmployeeRecord4 = employeeService.findOwnerEmployeeRecord;
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543298';
    process.env.HR_ADMIN_EMAIL = 'owner@check-engine-test.local';
    process.env.IT_ALERT_WHATSAPP = '919876500001';
    process.env.IT_ALERT_EMAIL = 'it@check-engine-test.local';
    process.env.HEALTH_ALERT_PERSIST_MS = '0';
    employeeService.findOwnerEmployeeRecord = async () => null;
    try {
      await checkAsync('side: "owner" never includes IT on either channel, even with IT env vars configured', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-owner-side', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        const whatsappRecipients = []; const emailRecipients = [];
        whatsapp.sendWhatsAppMessage = async (phone) => { whatsappRecipients.push(phone); return { ok: true }; };
        gmailService.sendMail = async ({ to }) => { emailRecipients.push(to); return { id: 'test' }; };
        await monitor.updateCheckAlertState('test-owner-side', { ok: false, error: 'simulated our-side problem' }, { label: 'Test our-side check', side: 'owner' });
        return whatsappRecipients.length === 1 && whatsappRecipients[0] === '919876543298' && emailRecipients.length === 1 && emailRecipients[0] === 'owner@check-engine-test.local';
      });
      await checkAsync('side: "both" includes IT on both channels alongside the owner', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-both-side', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        const whatsappRecipients = []; const emailRecipients = [];
        whatsapp.sendWhatsAppMessage = async (phone) => { whatsappRecipients.push(phone); return { ok: true }; };
        gmailService.sendMail = async ({ to }) => { emailRecipients.push(to); return { id: 'test' }; };
        await monitor.updateCheckAlertState('test-both-side', { ok: false, error: 'simulated gateway-side problem' }, { label: 'Test gateway-side check', side: 'both' });
        return whatsappRecipients.includes('919876543298') && whatsappRecipients.includes('919876500001') && emailRecipients.includes('owner@check-engine-test.local') && emailRecipients.includes('it@check-engine-test.local');
      });
      await checkAsync('one alert per incident: a SECOND consecutive failing tick on the SAME check does not re-send, then one "Recovered" message once it clears - independent of every other check\'s own debounce', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-one-per-incident', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        let calls = 0;
        whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
        gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
        const first = await monitor.updateCheckAlertState('test-one-per-incident', { ok: false, error: 'x' }, { label: 'Test', side: 'owner' });
        const second = await monitor.updateCheckAlertState('test-one-per-incident', { ok: false, error: 'x' }, { label: 'Test', side: 'owner' });
        const healthyOnce = await monitor.updateCheckAlertState('test-one-per-incident', { ok: true }, { label: 'Test', side: 'owner' });
        const healthyTwice = await monitor.updateCheckAlertState('test-one-per-incident', { ok: true }, { label: 'Test', side: 'owner' });
        return first.alertSent === true && second.alertSent === false && calls === 4 /* 1 down (2 channels) + 1 recovered (2 channels) */
          && healthyOnce.debounce.alertSentForIncident === true /* still true after only 1 healthy tick - not yet confirmed recovered */
          && healthyTwice.debounce.alertSentForIncident === false;
      });
      await (async () => {
        const origIsWithinWorkingHoursNow = whatsappAssistant.isWithinWorkingHoursNow;
        try {
          await checkAsync('LIVE INCIDENT fix (2026-12, "stuck alert repeats") - a repeat reminder only fires after 24h+ AND during working hours, never a flat 30-min repeat', async () => {
            const monitor = freshMonitor();
            const now = Date.now();
            await monitor.setCheckDebounceState('test-daily-reminder', { lastAlertSentAt: now - 25 * 60 * 60 * 1000, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: now - 48 * 60 * 60 * 1000, alertSentForIncident: true, incidentId: 'inc-1' });
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => true;
            const result = await monitor.updateCheckAlertState('test-daily-reminder', { ok: false, error: 'still down' }, { label: 'Test', side: 'owner' });
            return result.alertSent === true && calls === 2;
          });
          await checkAsync('a repeat reminder due at the 24h mark but OUTSIDE working hours waits, rather than sending at 2am', async () => {
            const monitor = freshMonitor();
            const now = Date.now();
            await monitor.setCheckDebounceState('test-daily-reminder-afterhours', { lastAlertSentAt: now - 25 * 60 * 60 * 1000, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: now - 48 * 60 * 60 * 1000, alertSentForIncident: true, incidentId: 'inc-2' });
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => false;
            const result = await monitor.updateCheckAlertState('test-daily-reminder-afterhours', { ok: false, error: 'still down' }, { label: 'Test', side: 'owner' });
            return result.alertSent === false && calls === 0;
          });
          await checkAsync('a repeat within 24h never re-sends, even during working hours', async () => {
            const monitor = freshMonitor();
            const now = Date.now();
            await monitor.setCheckDebounceState('test-within-24h', { lastAlertSentAt: now - 60 * 60 * 1000, wasFailingLastTick: true, consecutiveHealthyTicks: 0, failingSince: now - 2 * 60 * 60 * 1000, alertSentForIncident: true, incidentId: 'inc-3' });
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => true;
            const result = await monitor.updateCheckAlertState('test-within-24h', { ok: false, error: 'still down' }, { label: 'Test', side: 'owner' });
            return result.alertSent === false && calls === 0;
          });
          await checkAsync('the FIRST alert for a brand-new incident fires immediately regardless of working hours - never gated the way a repeat reminder is', async () => {
            const monitor = freshMonitor();
            await monitor.setCheckDebounceState('test-first-alert-afterhours', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
            let calls = 0;
            whatsapp.sendWhatsAppMessage = async () => { calls++; return { ok: true }; };
            gmailService.sendMail = async () => { calls++; return { id: 'test' }; };
            whatsappAssistant.isWithinWorkingHoursNow = async () => false;
            const result = await monitor.updateCheckAlertState('test-first-alert-afterhours', { ok: false, error: 'brand new failure' }, { label: 'Test', side: 'owner' });
            return result.alertSent === true && calls === 2;
          });
        } finally {
          whatsappAssistant.isWithinWorkingHoursNow = origIsWithinWorkingHoursNow;
        }
      })();
      await checkAsync('each check\'s debounce is fully independent of every other check (and of the legacy combined debounce) - a failing "test-independent-a" never affects a separately-tracked "test-independent-b"', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-independent-a', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        await monitor.setCheckDebounceState('test-independent-b', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        await monitor.updateCheckAlertState('test-independent-a', { ok: false, error: 'a is down' }, { label: 'A', side: 'owner' });
        const stateB = await monitor.getCheckDebounceState('test-independent-b');
        return stateB.wasFailingLastTick === false && stateB.failingSince === 0;
      });
      await checkAsync('a recovered incident is recorded in the Alerts history log with its type, side, start/end time, and whether IT was included', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-history', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        await monitor.updateCheckAlertState('test-history', { ok: false, error: 'x' }, { label: 'Test History Check', side: 'both' });
        await monitor.updateCheckAlertState('test-history', { ok: true }, { label: 'Test History Check', side: 'both' });
        await monitor.updateCheckAlertState('test-history', { ok: true }, { label: 'Test History Check', side: 'both' });
        const history = await monitor.listHealthAlertsHistory();
        const entry = history.find((h) => h.checkKey === 'test-history');
        return Boolean(entry) && entry.label === 'Test History Check' && entry.side === 'both' && entry.sentToIt === true && Boolean(entry.startedAt) && Boolean(entry.endedAt);
      });
      await checkAsync('commit 6, direct instruction - a STILL-ACTIVE incident (down-alert sent, not yet recovered) appears in the Alerts history log with endedAt:null; recovery UPDATES that same row (same id) rather than adding a second one', async () => {
        const monitor = freshMonitor();
        await monitor.setCheckDebounceState('test-history-active', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
        await monitor.updateCheckAlertState('test-history-active', { ok: false, error: 'x' }, { label: 'Test Active Check', side: 'owner' });
        const historyWhileActive = await monitor.listHealthAlertsHistory();
        const activeEntry = historyWhileActive.find((h) => h.checkKey === 'test-history-active');
        const stillActiveCorrect = Boolean(activeEntry) && activeEntry.endedAt === null && Boolean(activeEntry.startedAt) && activeEntry.sentToIt === false;
        const activeEntryId = activeEntry && activeEntry.id;
        await monitor.updateCheckAlertState('test-history-active', { ok: true }, { label: 'Test Active Check', side: 'owner' });
        await monitor.updateCheckAlertState('test-history-active', { ok: true }, { label: 'Test Active Check', side: 'owner' });
        const historyAfterRecovery = await monitor.listHealthAlertsHistory();
        const matchingRows = historyAfterRecovery.filter((h) => h.checkKey === 'test-history-active');
        const recoveredEntry = matchingRows[0];
        return stillActiveCorrect && matchingRows.length === 1 && recoveredEntry.id === activeEntryId && Boolean(recoveredEntry.endedAt);
      });
      await checkAsync('commit 6, direct instruction - a gateway connection incident (the pill track, separate from updateCheckAlertState) also appears in the Alerts history log, labeled "WhatsApp gateway: Reconnecting/Disconnected", sentToIt:true', async () => {
        process.env.HEALTH_ALERT_PERSIST_MS = '0';
        const monitor = freshMonitor();
        await monitor.setGatewayPillDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false, incidentId: null });
        await monitor.updateGatewayPillState({ ok: false, error: 'x', status: { status: 'relink_required' } });
        delete process.env.HEALTH_ALERT_PERSIST_MS;
        const history = await monitor.listHealthAlertsHistory();
        const entry = history.find((h) => h.checkKey === 'gateway-connection');
        // Clean slate - left failing (ownAlertSent:true) would otherwise
        // fire a stray "gateway recovered" WhatsApp/email send the NEXT
        // time ANY runHealthCheck() call anywhere later in this file
        // happens to see 2 healthy gateway ticks in a row (every
        // runHealthCheck() call updates this same pill track regardless
        // of which check that OTHER test is actually about) - found live
        // while writing this test, breaking an unrelated later test.
        await monitor.setGatewayPillDebounceState({ lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false, incidentId: null }).catch(() => {});
        return Boolean(entry) && entry.label === 'WhatsApp gateway: Disconnected' && entry.sentToIt === true && entry.endedAt === null;
      });
    } finally {
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessage4;
      gmailService.sendMail = origSendMail4;
      employeeService.findOwnerEmployeeRecord = origFindOwnerEmployeeRecord4;
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER; delete process.env.HR_ADMIN_EMAIL;
      delete process.env.IT_ALERT_WHATSAPP; delete process.env.IT_ALERT_EMAIL; delete process.env.HEALTH_ALERT_PERSIST_MS;
    }
  })();
  await checkAsync('direct instruction - "a single 503/timeout must not flip to disconnected or send an alert": a thrown status/health error reports ok:true for the first 2 checks (within its own confirm window), never throws out of runHealthCheck, and only ok:false on the 3rd CONSECUTIVE one', async () => {
    process.env.WHATSAPP_GATEWAY = 'new';
    const { Redis } = require('@upstash/redis');
    const redis = new Redis({ url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN });
    await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {});
    gatewayV1.getNumberStatus = async () => { throw new Error('simulated network failure'); };
    gatewayV1.getNumberHealth = async () => ({ lastHour: {} });
    try {
      const monitor = freshMonitor();
      const first = await monitor.checkGatewayV1Session();
      const second = await monitor.checkGatewayV1Session();
      const third = await monitor.checkGatewayV1Session();
      return first.ok === true && /confirm window/.test(first.note || '')
        && second.ok === true && /confirm window/.test(second.note || '')
        && third.ok === false && /simulated network failure/.test(third.error);
    } finally { restoreGatewayV1(); delete process.env.WHATSAPP_GATEWAY; await redis.del('wa-gatewayv1-consecutive-bad').catch(() => {}); }
  });
  await checkAsync('runHealthCheck itself includes gatewayV1Session in its result and never crashes when the gateway is disabled', async () => {
    delete process.env.WHATSAPP_GATEWAY;
    const monitor = freshMonitor();
    const result = await monitor.runHealthCheck();
    return result.gatewayV1Session && result.gatewayV1Session.ok === true;
  });

  // CRASH LOOP / LIVE INCIDENT (2026-11-24), direct instruction - "alert
  // debounce must survive restarts (store in KV), so one real problem =
  // one alert, not one every 3 minutes." The OLD in-memory debounce reset
  // to {lastAlertSentAt:0, wasFailingLastTick:false} on every process
  // restart - a crash-looping process therefore re-alerted on literally
  // every single restart (127 restarts/day, 127 alerts/day, live).
  await checkAsync('direct instruction - the debounce state is durable in KV: a simulated restart (freshMonitor - a genuinely fresh module, its own in-memory fallback starting back at its initial unset values, exactly like a real process restart) still correctly suppresses a redundant alert for an ONGOING real failure, reading the prior state back from KV alone. Commit 4 - lever changed from the gateway session (now its own separate, already-tested pill track) to AI fallback streak, an our-side check on the NEW per-check engine (getCheckDebounceState/setCheckDebounceState), which is what actually needs this property now.', async () => {
    process.env.SUBH_OWNER_WHATSAPP_NUMBER = '919876543211';
    process.env.HR_ADMIN_EMAIL = 'owner@health-monitor-restart-test.local';
    process.env.HEALTH_ALERT_PERSIST_MS = '0'; // this test is about restart-survival, not the (separately tested) 5-min persistence gate
    const origGetStreakRestart = whatsappAssistant.getAutoReplyFallbackStreak;
    whatsappAssistant.getAutoReplyFallbackStreak = () => 3;
    const origMail = gmailService.sendMail;
    const origSendWhatsAppMessageRestart = whatsapp.sendWhatsAppMessage;
    let whatsappAlertCalls = 0;
    whatsapp.sendWhatsAppMessage = async () => { whatsappAlertCalls++; return { ok: true }; };
    gmailService.sendMail = async () => ({ id: 'test' });
    try {
      // Explicit clean slate - never assume an earlier test in this same
      // file left the debounce key unset; this test's own correctness
      // must not depend on execution order.
      await freshMonitor().setCheckDebounceState('ai-fallback-streak', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null });
      const monitor1 = freshMonitor();
      const first = await monitor1.runHealthCheck();
      // A genuinely FRESH module (freshMonitor deletes the require cache)
      // - its own in-memory fallback (checkDebounceMemory, a plain Map)
      // has no memory of `first` at all, the same blank slate a real
      // process restart leaves behind. Only a correct KV read (inside
      // getCheckDebounceState) can make it suppress the redundant alert
      // below.
      const monitor2 = freshMonitor();
      const second = await monitor2.runHealthCheck();
      return first.alertSent === true && whatsappAlertCalls === 1
        && second.alertSent === false && whatsappAlertCalls === 1;
    } finally {
      whatsappAssistant.getAutoReplyFallbackStreak = origGetStreakRestart;
      whatsapp.sendWhatsAppMessage = origSendWhatsAppMessageRestart;
      gmailService.sendMail = origMail;
      delete process.env.SUBH_OWNER_WHATSAPP_NUMBER;
      delete process.env.HR_ADMIN_EMAIL;
      delete process.env.HEALTH_ALERT_PERSIST_MS;
      await whatsappAssistant.clearSystemHealthAlert().catch(() => {});
      await freshMonitor().setCheckDebounceState('ai-fallback-streak', { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null }).catch(() => {});
    }
  });

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed');
  if (fail) { console.log('Failed checks:'); failures.forEach((f) => console.log(' - ' + f)); }
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('SUITE CRASHED', e); process.exit(1); });
