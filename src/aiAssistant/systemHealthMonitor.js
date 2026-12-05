// LIVE INCIDENT FOLLOW-UP (2026-11, direct instruction) - both the login
// outage and the WhatsApp auto-reply outage this morning trace back to
// the SAME real risk: the app's own data store (subh-store/KV) or the
// WhatsApp gateway session going bad with nothing ever alerting the
// owner about it, because almost every existing status/alert mechanism
// in this app (postOwnerNotification, the Action-needed page, scheduler
// error recording) is ITSELF backed by the exact same KV store - if KV is
// the thing that's down, those mechanisms can't report that fact either.
// This runs every 2 minutes (wired into whatsappPollScheduler.js) and
// checks three things: (1) KV itself (a real SET+GET round trip, not a
// read of some OTHER function's own cached state), (2) the WhatsApp
// gateway session, (3) "an incoming message exists that's 15+ minutes
// old with no reply sent since" - the exact shape of the send-queue-hang
// incident already fixed once, so this catches it (or anything else with
// the same symptom) going forward. On any failure, it tries to raise a
// real Action-needed card (best-effort - this itself needs KV, so it may
// not land if KV specifically is the failure) AND sends a WhatsApp +
// email alert to the owner - two channels that do NOT depend on KV at
// all (the WhatsApp gateway send path is pure HTTP + an in-process
// queue; email goes through Gmail directly), so at least one of them
// gets through for any single-point failure. Debounced in KV (2026-11-24,
// direct instruction - CHANGED from the original in-memory design,
// below, after a live incident: an in-memory debounce resets on every
// process restart, so a crash-looping process re-alerted on literally
// EVERY restart regardless of the real 30-minute interval - 127
// restarts/day, 127 alerts/day. KV is still read fail-OPEN (a read
// failure is treated as "never alerted before", the exact same posture
// the old in-memory default had) - if KV itself is the thing that's
// down, checkKv() already reports that failure on its own, and this
// debounce simply falls back to firing anyway rather than silently
// never alerting, same net behavior as before for that one specific
// case. Original reasoning, now superseded: "never in KV, for the same
// 'don't depend on the failed part' reason, so a sustained outage pages
// once, not every 2 minutes forever" - true for a genuinely STABLE
// process, but actively harmful for a crash-looping one, which is
// exactly the failure mode that needed catching here.
const whatsapp = require('../whatsappService');
const gmailService = require('../gmailService');
const employeeService = require('../employeeService');
const { Redis } = require('@upstash/redis');
const { wrapRedisClient, getKvCommandStats } = require('../kvInstrumentation');
// New WhatsApp gateway (2026-11, direct instruction, Commit 3/5) -
// session health (decryption failures, duplicates suppressed) is a true
// no-op below until WHATSAPP_GATEWAY=new. Webhook registration status is
// a separate, cheap local Redis read done directly by the system-health
// route (workforceRoutes.js), not here. whatsappSend (Commit 5) routes
// the owner alert send and listMessages through the facade, so both
// correctly reflect/use the new gateway once enabled; `whatsapp` above
// is kept only for normalizePhone/isGroupChat (pure, identical either
// way). The old gateway's own health check (checkGateway) was removed
// entirely in the 2026-12 health-alerts overhaul - see its own removal
// comment further down.
const gatewayModeV1 = require('../whatsappGatewayMode');
const gatewayV1 = require('../whatsappGatewayV1');
const whatsappSend = require('../whatsappGatewayFacade');

const HEALTH_CHECK_TIMEOUT_MS = 8000;
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after ' + ms + 'ms')), ms))
  ]);
}

// LIVE INCIDENT (2026-11, direct instruction) - "Alcove Deploy has no
// CPU/memory/restart graphs... measure it from inside the app: log
// event-loop lag, memory, uptime and KV call timings every minute, and
// show them on a small System health card." In-memory only, same
// "survives a restart just fine, a restart IS the reset" posture as
// systemHealthMonitor's own alert debounce above - this is diagnostic
// data for right-now, not a durable record.
const METRICS_LOG_EVERY_MS = 60 * 1000;
const KV_LATENCY_SAMPLE_CAP = 50; // ~100 min of history at the 2-min health-check cadence
let kvLatencySamplesMs = [];
let latestMetrics = null;

// Standard "schedule a trivial callback, measure how long it actually
// took to fire" lag probe (same idea libraries like toobusy-js use) -
// a free/idle event loop fires setImmediate in under ~1ms; a busy/
// congested one (thousands of pending callbacks/promises queued ahead of
// it, e.g. from an overlapping-jobs bug) takes measurably longer. Cheap
// enough to run every minute forever.
function measureEventLoopLagMs() {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    setImmediate(() => resolve(Number(process.hrtime.bigint() - start) / 1e6));
  });
}

function recordKvLatency(ms) {
  kvLatencySamplesMs.push(ms);
  if (kvLatencySamplesMs.length > KV_LATENCY_SAMPLE_CAP) kvLatencySamplesMs = kvLatencySamplesMs.slice(-KV_LATENCY_SAMPLE_CAP);
}
function kvLatencyP95Ms() {
  if (!kvLatencySamplesMs.length) return null;
  const sorted = kvLatencySamplesMs.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

// One self-contained 60s tick - deliberately separate from every other
// interval in whatsappPollScheduler.js (no jobs, no KV writes of its
// own beyond the occasional read below) so it can never itself add to
// the KV-pressure problem it exists to help diagnose.
function startMetricsLog(log = console) {
  return setInterval(async () => {
    try {
      const eventLoopLagMs = await measureEventLoopLagMs();
      const mem = process.memoryUsage();
      latestMetrics = {
        ts: Date.now(),
        eventLoopLagMs: Math.round(eventLoopLagMs * 10) / 10,
        rssMb: Math.round(mem.rss / 1024 / 1024 * 10) / 10,
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024 * 10) / 10,
        uptimeSec: Math.round(process.uptime()),
        kvLatencyP95Ms: kvLatencyP95Ms(),
        kvLatencySampleCount: kvLatencySamplesMs.length
      };
      log.log('[system-health] lag=' + latestMetrics.eventLoopLagMs + 'ms rss=' + latestMetrics.rssMb + 'MB heap=' + latestMetrics.heapUsedMb +
        'MB uptime=' + latestMetrics.uptimeSec + 's kvP95=' + (latestMetrics.kvLatencyP95Ms === null ? 'n/a' : latestMetrics.kvLatencyP95Ms + 'ms'));
    } catch (err) {
      log.error('[system-health] metrics sample failed: ' + err.message);
    }
  }, METRICS_LOG_EVERY_MS).unref();
}
function getLatestMetrics() { return latestMetrics; }

// New WhatsApp gateway (2026-11, Commit 3) - the System health card's own
// read (GET /hr-assistant/system-health) must never itself trigger a
// fresh gateway call (same "viewing the card never adds load" rule as
// metrics/jobHeartbeats above) - it just reads whatever runHealthCheck's
// own 2-minute tick last found, exactly like checkGatewayV1Session's own
// {ok, status, health, decryptionFailures, duplicatesSuppressed} shape.
let latestGatewayV1Session = null;
function getLatestGatewayV1Session() { return latestGatewayV1Session; }
// LIVE INCIDENT fix (2026-12, "flow-health alert") - same "last tick's
// own result, never a fresh call on read" rule as latestGatewayV1Session.
let latestFlowHealthCheck = null;
function getLatestFlowHealthCheck() { return latestFlowHealthCheck; }
// Test-hygiene only (same role as _resetKvCommandStatsForTest) - lets a
// test exercise getGatewayPillStatus's own flow-health folding without
// running the full runHealthCheck tick (which touches many unrelated
// checks) just to set this one in-memory value.
function __setLatestFlowHealthCheckForTest(value) { latestFlowHealthCheck = value; }

// LIVE INCIDENT fix (2026-12, "pill lag") - the gateway pushes a
// number.status WEBHOOK EVENT the instant its own session state changes
// (`{numberId, state: "open"|"close"|"replaced", code}` - a different,
// simpler vocabulary than the HTTP GET /numbers/{id} status endpoint's
// own `status` field, which is what checkGatewayV1Session's periodic
// pull-based check and interpretNumberStatus both read). Before this fix,
// the pill only ever updated on the next 2-minute tick (plus a 2-tick
// recovery-confirm gate) - up to ~6 minutes of lag after a real recovery.
// This lets the webhook push an immediate update to the SAME
// latestGatewayV1Session the pill already reads, bypassing that wait
// entirely - the periodic pull-based check keeps running unchanged as
// the fallback/authority for anything the webhook push doesn't cover
// (e.g. a missed webhook delivery, or decryptionFailures/duplicates
// counts, which only the HTTP health endpoint reports).
function interpretWebhookNumberState(state) {
  if (state === 'open') return { healthy: true, level: 'healthy', reason: null };
  if (state === 'close') return { healthy: false, level: 'bad', reason: 'status is "close"' };
  if (state === 'replaced') return { healthy: false, level: 'bad', reason: 'status is "replaced" (device replaced/reset)' };
  return { healthy: true, level: 'unknown', reason: state ? ('unrecognized state "' + state + '"') : 'no state field present' };
}
// LIVE INCIDENT fix (2026-12, "catch-up on reconnect") - callers (the
// webhook handler) use wasRecovery to decide whether to also trigger an
// immediate /events catch-up poll, rather than only on the next
// scheduled tick - "transitioned from not-ok to ok" is a genuine
// reconnect, never just a routine repeat of the same healthy state.
function pushGatewayStatusFromWebhook(state) {
  const wasOk = latestGatewayV1Session ? Boolean(latestGatewayV1Session.ok) : true; // no prior session recorded - never treat the very first sighting as "recovered from" anything
  const interpreted = interpretWebhookNumberState(state);
  const pushed = {
    ok: interpreted.healthy,
    status: { status: state === 'open' ? 'active' : state },
    health: null, decryptionFailures: 0, duplicatesSuppressed: 0,
    pushedFromWebhookAt: Date.now(),
    error: interpreted.healthy ? null : interpreted.reason,
    wasRecovery: interpreted.healthy && !wasOk
  };
  latestGatewayV1Session = pushed;
  return pushed;
}

// UI fix (2026-11), direct instruction - "Incoming pipeline: OK / STUCK at
// <stage>" aggregate status for the Data & Backups page's new compact
// card. Same "never trigger a fresh check just from viewing the card"
// rule as getLatestGatewayV1Session above - this is a cheap in-memory
// read of whatever runHealthCheck's own 2-minute tick last found, built
// from the exact checks that tick already runs for alerting (gateway
// connection, the poll-loop heartbeat, the reply-pipeline-stuck check),
// never a fresh live check of its own.
let latestIncomingPipelineChecks = null;
function getIncomingPipelineStatus() {
  if (!latestIncomingPipelineChecks) return { ok: null, stage: null, error: null, sampleAt: null };
  const { schedulerHeartbeat, replyPipeline, gatewayV1Session, ts } = latestIncomingPipelineChecks;
  // Order matches the real pipeline's own order (gateway receives ->
  // poll loop picks it up -> reply pipeline processes it) - the FIRST
  // failing stage is the one actually worth surfacing, not every stage a
  // genuine upstream failure would also make look bad.
  const stages = [
    { stage: 'poll loop', result: schedulerHeartbeat },
    { stage: 'reply pipeline', result: replyPipeline }
  ];
  if (gatewayV1Session) stages.unshift({ stage: 'gateway v1 session', result: gatewayV1Session });
  const failing = stages.find((s) => s.result && !s.result.ok);
  if (failing) return { ok: false, stage: failing.stage, error: failing.result.error, sampleAt: ts };
  return { ok: true, stage: null, error: null, sampleAt: ts };
}

// A fresh, raw client - deliberately NOT whatsappAssistant.js's own
// lazily-cached one, so this always re-resolves the CURRENT env vars
// rather than a client built once at an earlier (possibly different)
// configuration.
function getRawRedisClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  if (!url || !token) return null;
  return wrapRedisClient(new Redis({ url, token }));
}

const KV_PING_KEY = 'subh-health-check-ping';
// HARDENING (2026-11-25, direct instruction), Part B item 4c - "retry
// transient fetch failures before alerting." Before this, ANY thrown
// error (including a bare transient "fetch failed" network blip, not
// just redisHealth.js's own separate isTransientParseError case for a
// different client path) alerted on the very first failure. One retry,
// after a short pause, before actually reporting ok:false - a genuine
// outage still fails (both attempts throw); a one-off network hiccup no
// longer alarms on its own.
async function pingKvOnce() {
  const redis = getRawRedisClient();
  const value = 'ping-' + Date.now();
  await withTimeout(redis.set(KV_PING_KEY, value), HEALTH_CHECK_TIMEOUT_MS);
  const readBack = await withTimeout(redis.get(KV_PING_KEY), HEALTH_CHECK_TIMEOUT_MS);
  if (readBack !== value) throw new Error('wrote a value and read back something else - store is reachable but not behaving correctly');
}
const KV_PING_RETRY_DELAY_MS = 300;
async function checkKv() {
  const redis = getRawRedisClient();
  if (!redis) return { ok: false, error: 'KV_REST_API_URL/KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN) not configured' };
  const startedAt = Date.now();
  try {
    await pingKvOnce();
    recordKvLatency(Date.now() - startedAt);
    return { ok: true };
  } catch (firstErr) {
    await new Promise((resolve) => setTimeout(resolve, KV_PING_RETRY_DELAY_MS));
    try {
      await pingKvOnce();
      recordKvLatency(Date.now() - startedAt);
      return { ok: true, note: 'recovered on retry (first attempt: ' + firstErr.message + ')' };
    } catch (secondErr) {
      return { ok: false, error: secondErr.message };
    }
  }
}

// LIVE INCIDENT (2026-11, direct instruction) - "Add to the health
// monitor: slow KV (p95 above a threshold), event-loop lag, AI call
// failures (alert after 3 in a row)." Thresholds configurable, sane
// defaults chosen well above the normal ~50-300ms Upstash REST round
// trip / sub-ms idle event-loop lag this app sees in practice, so these
// only fire on a genuine problem, not routine jitter.
const KV_P95_ALERT_MS = Number(process.env.SUBH_KV_P95_ALERT_MS) || 1500;
const EVENT_LOOP_LAG_ALERT_MS = Number(process.env.SUBH_EVENT_LOOP_LAG_ALERT_MS) || 500;
const AI_FALLBACK_STREAK_ALERT_COUNT = 3;
async function checkKvLatency() {
  const p95 = kvLatencyP95Ms();
  if (p95 === null) return { ok: true, note: 'no KV latency samples yet' };
  if (p95 > KV_P95_ALERT_MS) return { ok: false, error: 'KV p95 latency is ' + p95 + 'ms (over ' + sampleCountNote() + ', threshold ' + KV_P95_ALERT_MS + 'ms)', p95 };
  return { ok: true, p95 };
}
function sampleCountNote() { return kvLatencySamplesMs.length + ' recent check' + (kvLatencySamplesMs.length === 1 ? '' : 's'); }
async function checkEventLoopLag() {
  const metrics = getLatestMetrics();
  if (!metrics) return { ok: true, note: 'no event-loop lag sample yet' };
  if (metrics.eventLoopLagMs > EVENT_LOOP_LAG_ALERT_MS) {
    return { ok: false, error: 'event-loop lag is ' + metrics.eventLoopLagMs + 'ms (threshold ' + EVENT_LOOP_LAG_ALERT_MS + 'ms) - the server is struggling to keep up', lagMs: metrics.eventLoopLagMs };
  }
  return { ok: true, lagMs: metrics.eventLoopLagMs };
}
async function checkAiFallbackStreak() {
  try {
    const whatsappAssistant = require('./whatsappAssistant');
    const streak = whatsappAssistant.getAutoReplyFallbackStreak();
    if (streak >= AI_FALLBACK_STREAK_ALERT_COUNT) {
      return { ok: false, error: streak + ' AI reply failures (fallback text sent) in the last 10 minutes - replies are not being generated normally', streak };
    }
    return { ok: true, streak };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul
// item 1 - "remove the dead old-gateway check." The old checkGateway()
// (whatsappSend.getConnectionStatus()-based) was already a true no-op
// whenever gatewayModeV1.isNewGatewayEnabled() - this app has run on the
// new gateway exclusively since the 2026-11 migration - and
// checkGatewayV1Session() below is the real, dedicated new-gateway check
// (reads gatewayV1.getNumberStatus()/getNumberHealth() directly). Removed
// entirely rather than kept as a permanent no-op; if a future deployment
// ever needs the old gateway again, restore from git history rather than
// carrying dead code forward indefinitely.

// New WhatsApp gateway (2026-11, direct instruction, Commit 3) - "show
// decryption failures and duplicates suppressed (1h) on the System health
// card, alert if decryption failures > 0." A true no-op (ok:true, nothing
// fetched) when the new gateway isn't enabled, same posture as every
// other new-gateway check added this migration.
// GET /v1/numbers/{id}/health's own "last hour" field names were only
// ever described in prose in the docs, never shown as a literal JSON
// example - same "never assume one exact field name" caution this file's
// own checkGateway() already uses for the OLD gateway's status shape, so
// several plausible spellings/locations are tried rather than one guess.
function readHealthCount(health, keys) {
  if (!health) return 0;
  const candidates = [health.lastHour, health.last_hour, health].filter(Boolean);
  for (const obj of candidates) {
    for (const k of keys) {
      if (typeof obj[k] === 'number') return obj[k];
    }
  }
  return 0;
}
// LIVE INCIDENT (2026-11-24), direct instruction - "linking = connecting
// (warn only after a few minutes)". Durable in KV (fail-open: no KV, or
// a read/write hiccup, just means a fresh "linking" never immediately
// alarms - exactly the safe default) so this persistence is tracked
// correctly across the 2-minute tick's own restarts, never reset to
// "just started" by a restart the way an in-memory timer would be.
const GATEWAY_V1_LINKING_SINCE_KEY = 'wa-gatewayv1-linking-since';
const LINKING_WARN_AFTER_MS = 5 * 60 * 1000;
// LIVE INCIDENT (2026-11-24), direct instruction - "a single 503/timeout
// must not flip to disconnected or send an alert... require several
// consecutive failures." A transient 503/aborted status call (confirmed
// in the real logs: a 503 immediately followed by a clean "active"
// read seconds later) is routine network noise, not a real session
// problem - durable in KV (same restart-survival reasoning as the
// linking-since timer and the alert debounce above) so this persists
// correctly across the 2-minute tick's own process restarts too.
const GATEWAY_V1_CONSECUTIVE_BAD_KEY = 'wa-gatewayv1-consecutive-bad';
const GATEWAY_V1_CONFIRM_THRESHOLD = 3; // ~6 minutes at this check's own 2-minute cadence
async function bumpGatewayV1BadCount() {
  const redis = getRawRedisClient();
  if (!redis) return 1; // no durable tracking possible - never alarms on the very first occurrence either
  try { return await redis.incr(GATEWAY_V1_CONSECUTIVE_BAD_KEY); } catch (err) { return 1; }
}
async function resetGatewayV1BadCount() {
  const redis = getRawRedisClient();
  if (!redis) return;
  await redis.del(GATEWAY_V1_CONSECUTIVE_BAD_KEY).catch(() => {});
}
// HARDENING (2026-11-24), direct instruction, point 5 (circuit breaker) -
// a cheap read of the SAME durable counter checkGatewayV1Session itself
// uses to decide whether to alert, so "gateway confirmed bad enough to
// pause non-urgent work" always means exactly the same thing as "gateway
// bad enough to have alerted" - never two independently-drifting
// definitions of "bad" for the same underlying signal.
async function isGatewayConsecutivelyBad() {
  const redis = getRawRedisClient();
  if (!redis) return false;
  try {
    const count = Number(await redis.get(GATEWAY_V1_CONSECUTIVE_BAD_KEY)) || 0;
    return count >= GATEWAY_V1_CONFIRM_THRESHOLD;
  } catch (err) { return false; }
}
async function checkGatewayV1Session() {
  if (!gatewayModeV1.isNewGatewayEnabled()) return { ok: true, note: 'new gateway not enabled' };
  const callStartedAt = Date.now();
  try {
    const [status, health] = await Promise.all([
      withTimeout(gatewayV1.getNumberStatus(), HEALTH_CHECK_TIMEOUT_MS),
      withTimeout(gatewayV1.getNumberHealth(), HEALTH_CHECK_TIMEOUT_MS)
    ]);
    // LIVE INCIDENT (2026-11-24), direct instruction - "log gateway
    // response times... if the gateway itself is slow, tell me so I can
    // ask IT." Measures the combined status+health round trip (run in
    // parallel above) - a real, visible number instead of only ever
    // seeing a timeout/error with no sense of how close to the 8s budget
    // a SUCCESSFUL call actually ran.
    const callMs = Date.now() - callStartedAt;
    const decryptionFailures = readHealthCount(health, ['decryptionFailures', 'decryption_failures', 'decryptFailures']);
    const duplicatesSuppressed = readHealthCount(health, ['duplicatesSuppressed', 'redeliveriesSuppressed', 'redeliveries_suppressed', 'duplicates_suppressed']);
    // ROOT CAUSE (direct instruction) - this used to ALSO treat a bare
    // `status.connected === false` as its own independent failure, even
    // when status.status was already "active" (the actually-healthy
    // state per IT's own documentation) - every tick reported "status is
    // active" as a FAILURE purely because connected read false in that
    // exact moment, which is why this alert fired on essentially every
    // single 2-minute tick. Now uses the one shared interpretNumberStatus
    // (see its own comment, whatsappGatewayV1.js) - "active" is always
    // healthy regardless of `connected`; only relink_required/disabled
    // are real problems, and "linking" gets its own grace period below
    // rather than being lumped in as an immediate failure.
    const interpreted = gatewayV1.interpretNumberStatus(status);
    const redis = getRawRedisClient();
    if (interpreted.level === 'linking') {
      let since = null;
      if (redis) {
        const raw = await redis.get(GATEWAY_V1_LINKING_SINCE_KEY).catch(() => null);
        since = Number(raw) || 0;
        if (!since) { since = Date.now(); await redis.set(GATEWAY_V1_LINKING_SINCE_KEY, String(since)).catch(() => {}); }
      } else {
        since = Date.now(); // no durable tracking possible - never alarms on the very first sighting
      }
      const persistedMs = Date.now() - since;
      if (persistedMs >= LINKING_WARN_AFTER_MS) {
        return { ok: false, error: 'WhatsApp v1 gateway session problem: ' + interpreted.reason + ', for ' + Math.round(persistedMs / 60000) + '+ minute(s)', status, health, decryptionFailures, duplicatesSuppressed, callMs };
      }
      return { ok: true, status, health, decryptionFailures, duplicatesSuppressed, callMs, note: 'linking, within grace period (' + Math.round(persistedMs / 1000) + 's)' };
    }
    if (redis) await redis.del(GATEWAY_V1_LINKING_SINCE_KEY).catch(() => {}); // no longer linking - clear any stale timer so a LATER linking spell starts its own fresh grace period
    if (!interpreted.healthy) {
      const count = await bumpGatewayV1BadCount();
      if (count < GATEWAY_V1_CONFIRM_THRESHOLD) {
        return { ok: true, status, health, decryptionFailures, duplicatesSuppressed, callMs, note: 'degraded (' + interpreted.reason + '), within confirm window (' + count + '/' + GATEWAY_V1_CONFIRM_THRESHOLD + ')' };
      }
      return { ok: false, error: 'WhatsApp v1 gateway session problem: ' + interpreted.reason, status, health, decryptionFailures, duplicatesSuppressed, callMs };
    }
    await resetGatewayV1BadCount();
    // LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul
    // - decryption failures are now their OWN independent check
    // (checkGatewayDecryptionFailures below), with their own threshold
    // (3+/hour or 10+ min undecryptable) and alert/debounce track, never
    // folded into this connection-status check's own ok/fail result.
    return { ok: true, status, health, decryptionFailures, duplicatesSuppressed, callMs };
  } catch (err) {
    // A thrown status/health call (network error, 503, the 10s
    // AbortController timeout firing) - same "never alarm on a single
    // transient blip" treatment as a confirmed bad status above.
    const callMs = Date.now() - callStartedAt;
    const count = await bumpGatewayV1BadCount();
    if (count < GATEWAY_V1_CONFIRM_THRESHOLD) {
      return { ok: true, callMs, note: 'status/health check failed (' + err.message + ') after ' + callMs + 'ms, within confirm window (' + count + '/' + GATEWAY_V1_CONFIRM_THRESHOLD + ')' };
    }
    return { ok: false, error: 'WhatsApp v1 gateway health check failed: ' + err.message + ' (after ' + callMs + 'ms)', callMs };
  }
}

const STUCK_REPLY_THRESHOLD_MS = 15 * 60 * 1000;
// False-alarm fix (2026-11, direct instruction, before pushing d9bd073) -
// "make sure the check ignores messages where SUBH intentionally doesn't
// reply." Only runs once the OLD global check below has already decided
// the latest incoming message looks stuck - this is strictly additive,
// so every one of the 5 existing deterministic checkReplyPipeline tests
// (empty feed / replied-after / genuinely stuck / too-soon / group
// message) keeps passing unchanged. Each reason here reads the SAME
// durable app-level state decideAutoReplyCore/pollOnce itself uses -
// never a guess - so this can't drift from what the real pipeline
// actually decided. Fails CLOSED on any error (never excludes on a
// thrown/timed-out check) - a broken exclusion check must never mask a
// real incident.
async function stuckExclusionReason(phone, whatsappAssistant) {
  try {
    if (await whatsappAssistant.isNeverAuto(phone)) return 'a never-auto-reply contact (held for the owner\'s own manual reply, by design)';
  } catch (err) { /* fail closed */ }
  try {
    const norm = whatsapp.normalizePhone(phone);
    const approvals = await whatsappAssistant.listPendingApprovals();
    if (approvals.some((a) => whatsapp.normalizePhone(a.phone) === norm)) return 'waiting on an owner approval/Action-needed card';
    const openFlows = await whatsappAssistant.listOpenHrNoteFlows();
    if (openFlows.some((f) => whatsapp.normalizePhone(f.phone) === norm)) return 'waiting on an owner approval/Action-needed card';
    if (await whatsappAssistant.findSenderAwaitingManagerConfirmation(phone)) return 'waiting on an owner approval/Action-needed card';
  } catch (err) { /* fail closed */ }
  try {
    if (!(await whatsappAssistant.isSenderKnownEmployee(phone))) {
      const dayKey = whatsappAssistant.istDayKeyOf(new Date());
      if (await whatsappAssistant.hasUnregisteredRefusalBeenSentToday(phone, dayKey)) {
        return 'unregistered-sender repeat message - today\'s one refusal was already sent';
      }
    }
  } catch (err) { /* fail closed */ }
  return null;
}
// Health-alerts overhaul (2026-12), direct instruction - the stuck-reply
// alert used to stringify the whole content object wholesale
// (String(stuckMessage.content || '')), which for anything but a bare
// text message just produced "[object Object]" - useless for telling the
// owner what's actually sitting unanswered. Reuses the exact same
// content.text/content.caption fallback this codebase's own
// whatsappAssistant.js already relies on elsewhere (buildIncomingText
// and friends), plus a short type label for media that carries neither.
const STUCK_MESSAGE_TYPE_LABEL = {
  image: '🖼 Image', document: '📎 Document', ptt: '🎤 Voice note', voice: '🎤 Voice note',
  audio: '🎤 Audio', sticker: '😀 Sticker', video: '🎬 Video', location: '📍 Location',
  contact: '👤 Contact card', poll: '📊 Poll'
};
function describeStuckMessageText(m) {
  if (!m) return null;
  const content = m.content;
  // The old gateway's own feed can hand content over as a bare string
  // (seen live, and covered by an existing test here) - kept working
  // exactly as before for that shape. Only the new gateway's object shape
  // ({text, caption, filename, url} - buildOldShapeContent's own output)
  // needs the type-label fallback, since that's the shape that produced
  // "[object Object]" in the first place.
  if (typeof content === 'string') {
    const text = content.trim().slice(0, 80);
    if (text) return text;
  } else if (content && typeof content === 'object') {
    const text = String(content.text || content.caption || '').trim().slice(0, 80);
    if (text) return text;
    const label = STUCK_MESSAGE_TYPE_LABEL[m.type] || (m.type ? ('[' + m.type + ' message]') : '[message]');
    return content.filename ? (label + ': ' + content.filename) : label;
  }
  return STUCK_MESSAGE_TYPE_LABEL[m.type] || (m.type ? ('[' + m.type + ' message]') : '[message]');
}
async function checkReplyPipeline() {
  try {
    // Read straight from the gateway's OWN feed, never the app's inbox
    // log alone - the exact failure already fixed once (a hung send
    // jamming the queue) freezes the poll loop BEFORE it ever logs
    // anything, so the inbox log itself would look merely quiet, not
    // stuck, if that were the only signal checked.
    const feed = await withTimeout(whatsappSend.listMessages(null, 30), HEALTH_CHECK_TIMEOUT_MS);
    const incoming = feed.filter((m) => m.direction === 'incoming' && !whatsapp.isGroupChat(m.recipient));
    if (!incoming.length) return { ok: true, note: 'no recent incoming messages to judge' };
    const lastIncomingAt = Math.max(...incoming.map((m) => (m.created_at ? new Date(m.created_at).getTime() : 0)));
    const whatsappAssistant = require('./whatsappAssistant');
    const inboxLog = await withTimeout(whatsappAssistant.listInboxLog(50), HEALTH_CHECK_TIMEOUT_MS);
    const lastReplyAt = inboxLog.reduce((max, e) => (e.sentAt && e.sentAt > max ? e.sentAt : max), 0);
    const ageMs = Date.now() - lastIncomingAt;
    let stuck = ageMs >= STUCK_REPLY_THRESHOLD_MS && lastReplyAt < lastIncomingAt;
    let excludedReason = null;
    let stuckPhoneForError = null;
    let stuckTextForError = null;
    if (stuck) {
      // Spec: "messages I replied to manually" - a manual send from the
      // owner's own phone shows up in this SAME gateway feed as an
      // outgoing message, regardless of whether it went through SUBH's
      // own auto-reply code at all, so it's checked directly against the
      // feed rather than any app-level log that only SUBH's own sends
      // ever write to.
      const stuckMessage = incoming.find((m) => (m.created_at ? new Date(m.created_at).getTime() : 0) === lastIncomingAt);
      const stuckPhone = stuckMessage ? stuckMessage.recipient : null;
      stuckPhoneForError = stuckPhone;
      stuckTextForError = stuckMessage ? describeStuckMessageText(stuckMessage) : null;
      const hasManualReplyAfter = stuckPhone && feed.some((m) => m.direction === 'outgoing' && whatsapp.normalizePhone(m.recipient) === whatsapp.normalizePhone(stuckPhone) && (m.created_at ? new Date(m.created_at).getTime() : 0) > lastIncomingAt);
      if (hasManualReplyAfter) {
        stuck = false;
      } else if (stuckPhone) {
        // Spec: "pure acknowledgements" - SUBH's own pipeline already
        // decided no reply was needed for THIS message (outcome
        // 'automatic', logged by decideAutoReplyCore's own
        // replyNeeded===false check) - the most recent inbox-log entry
        // for this exact chat is the authoritative record of that
        // decision.
        const chatEntries = inboxLog.filter((e) => e.chatId && whatsapp.normalizePhone(e.chatId) === whatsapp.normalizePhone(stuckPhone));
        const latestChatEntry = chatEntries.reduce((latest, e) => (!latest || (e.ts || 0) > (latest.ts || 0) ? e : latest), null);
        if (latestChatEntry && latestChatEntry.outcome === 'automatic') {
          stuck = false;
          excludedReason = 'a pure acknowledgement message SUBH correctly never replies to';
        } else {
          excludedReason = await stuckExclusionReason(stuckPhone, whatsappAssistant);
          if (excludedReason) stuck = false;
        }
      }
    }
    // LIVE INCIDENT (2026-11-25), direct instruction - "'Reply pipeline
    // stuck: a message arrived 15 min ago' (20:21): tell me which message
    // and why." The sender/text were already computed above (needed for
    // the exclusion checks) but never surfaced in the alert text itself.
    let stuckWho = null;
    if (stuck && stuckPhoneForError) {
      const resolvedName = await whatsappAssistant.resolveSenderName(stuckPhoneForError).catch(() => null);
      stuckWho = (resolvedName || stuckPhoneForError) + (stuckTextForError ? (': "' + stuckTextForError + '"') : '');
    }
    return {
      ok: !stuck,
      error: stuck ? ('a message arrived ' + Math.round(ageMs / 60000) + ' min ago and still has no reply sent since' + (stuckWho ? (' - ' + stuckWho) : '')) : null,
      excludedReason: excludedReason || undefined,
      lastIncomingAt, lastReplyAt: lastReplyAt || null
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// LIVE INCIDENT fix (2026-12, "flow-health alert") - the gateway pill's
// "Connected" only ever reflects session/link health, never actual
// message throughput at all - exactly the "Connected but totally silent"
// paradox the 4-5 Dec outage exposed (WhatsApp itself stopped delivering
// to the gateway while its own number status stayed "active" throughout,
// so nothing already built would have caught it within the hour). Checks
// ONLY during working hours (a quiet Sunday night, or simply nobody
// messaging in, must never alarm) and ONLY when the gateway's own session
// already reads healthy (a genuine connection failure is already a
// separate, gateway-connection alert - this never doubles up on that).
const FLOW_HEALTH_SILENCE_THRESHOLD_MS = 60 * 60 * 1000;
async function checkIncomingMessageFlow() {
  try {
    if (!gatewayModeV1.isNewGatewayEnabled()) return { ok: true, note: 'new gateway not enabled' };
    if (!latestGatewayV1Session || !latestGatewayV1Session.ok) return { ok: true, note: 'gateway session itself is not healthy - covered by the gateway-connection alert instead' };
    const whatsappAssistant = require('./whatsappAssistant');
    const isWorkingNow = await whatsappAssistant.isWithinWorkingHoursNow().catch(() => false);
    if (!isWorkingNow) return { ok: true, note: 'outside working hours' };
    const feed = await withTimeout(whatsappSend.listMessages(null, 30), HEALTH_CHECK_TIMEOUT_MS);
    const incoming = feed.filter((m) => m.direction === 'incoming' && !whatsapp.isGroupChat(m.recipient));
    const lastIncomingAt = incoming.length ? Math.max(...incoming.map((m) => (m.created_at ? new Date(m.created_at).getTime() : 0))) : 0;
    const ageMs = lastIncomingAt ? (Date.now() - lastIncomingAt) : Infinity;
    const ok = ageMs < FLOW_HEALTH_SILENCE_THRESHOLD_MS;
    return {
      ok,
      error: ok ? null : ('status says connected, but no incoming message has arrived in ' + Math.round(ageMs / 60000) + ' min (during working hours)'),
      lastIncomingAt: lastIncomingAt || null,
      silenceMs: Number.isFinite(ageMs) ? ageMs : null
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// LIVE INCIDENT FOLLOW-UP (2026-11, direct instruction - "SUBH stopped
// receiving WhatsApp messages") - a real structural gap: checkKv/
// checkGateway/checkReplyPipeline above all assume the poll loop is
// still able to run its OWN checks; if the loop itself is genuinely
// HUNG (see whatsappPollScheduler.js's own withPollOnceTimeout comment -
// the overlap guard's `polling` flag never resets once pollOnce() never
// settles), none of those three would ever catch it, since the only
// thing that would have noticed is the frozen loop itself. The scheduler
// heartbeat is written by the recursive tick chain on every tick
// (routinely, every few ticks) INDEPENDENT of whether pollOnce succeeds
// - if IT stops advancing, the loop has genuinely stopped, regardless of
// gateway/KV/traffic state. Same staleness-tolerance convention as the
// existing in-app whatsappAssistantStatus diagnostic's own pollStale
// check - 3 minutes is comfortably above the routine ~20-60s write
// cadence at any realistic poll interval, so this only fires on a
// genuine stop, never a normal gap between routine writes.
const SCHEDULER_HEARTBEAT_STALE_MS = 3 * 60 * 1000;
// LIVE INCIDENT (2026-11-25, direct instruction) - "18:13 'WhatsApp poll
// loop appears stopped: no scheduler heartbeat recorded yet' right after
// a deploy... add a startup grace period." ROOT CAUSE: a brand new
// process has genuinely never written a heartbeat yet (the first tick
// only fires after its own pollIntervalMs/sendFlushMs delay, plus
// whatever time the KV lease takes to acquire on a rolling deploy -
// worst case under 30s today) - this used to be treated as an immediate
// failure with no distinction from "the loop really did stop". Grace
// is measured from SERVER_START_TS (this process's own start, reset by
// definition on every restart/deploy), never a durable/cross-process
// timestamp - exactly "a few minutes after a start", nothing more.
const STARTUP_GRACE_MS = 5 * 60 * 1000;
async function checkSchedulerHeartbeat() {
  try {
    const whatsappAssistant = require('./whatsappAssistant');
    const heartbeat = await withTimeout(whatsappAssistant.getSchedulerHeartbeat(), HEALTH_CHECK_TIMEOUT_MS);
    if (!heartbeat) {
      const sinceStartMs = Date.now() - whatsappAssistant.SERVER_START_TS;
      if (sinceStartMs < STARTUP_GRACE_MS) return { ok: true, note: 'no scheduler heartbeat yet, but within startup grace period (' + Math.round(sinceStartMs / 1000) + 's since process start)' };
      return { ok: false, error: 'no scheduler heartbeat recorded yet - the poll loop may never have started' };
    }
    const ageMs = Date.now() - heartbeat.ts;
    if (ageMs > SCHEDULER_HEARTBEAT_STALE_MS) {
      return { ok: false, error: 'last heartbeat was ' + Math.round(ageMs / 1000) + 's ago (commit ' + (heartbeat.commitId || 'unknown') + ') - the poll loop appears to have stopped advancing' };
    }
    return { ok: true, ageMs, commitId: heartbeat.commitId };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// LIVE INCIDENT (2026-11-23, direct instruction - "make sure the process
// can never stall globally again, and the health monitor alerts me if it
// does"). Sibling check for the SEPARATE fast sendFlushInterval tick
// (processDueAutoSends/processDueDeliveryChecks/checkReplyLatencyWatchdog/
// the new gateway's /events backup poll) - a completely independent
// setInterval from the main poll tick above, so a freeze isolated to
// THIS one (confirmed possible live: the new gateway's own cursor-read
// Redis call had no timeout, so a single stuck KV round trip could have
// frozen this whole tick forever) would otherwise leave
// checkSchedulerHeartbeat looking perfectly healthy while reply-latency
// watchdog alerts, auto-sends and delivery checks silently stopped. This
// tick runs every ~2s by default (SEND_FLUSH_MS/WHATSAPP_SEND_FLUSH_MS),
// so 2 minutes of staleness is still a wide, generous margin (every task
// on it is now individually timeout-bounded too, so reaching this check
// stale at all would itself be a sign something upstream of this file is
// wrong, e.g. the whole process stuck on synchronous work).
const SEND_FLUSH_HEARTBEAT_STALE_MS = 2 * 60 * 1000;
async function checkSendFlushHeartbeat() {
  try {
    const whatsappAssistant = require('./whatsappAssistant');
    const heartbeat = await withTimeout(whatsappAssistant.getSendFlushHeartbeat(), HEALTH_CHECK_TIMEOUT_MS);
    if (!heartbeat) {
      // Same startup-grace reasoning as checkSchedulerHeartbeat just above.
      const sinceStartMs = Date.now() - whatsappAssistant.SERVER_START_TS;
      if (sinceStartMs < STARTUP_GRACE_MS) return { ok: true, note: 'no send-flush heartbeat yet, but within startup grace period (' + Math.round(sinceStartMs / 1000) + 's since process start)' };
      return { ok: false, error: 'no send-flush heartbeat recorded yet - that tick may never have started' };
    }
    const ageMs = Date.now() - heartbeat.ts;
    if (ageMs > SEND_FLUSH_HEARTBEAT_STALE_MS) {
      return { ok: false, error: 'last send-flush heartbeat was ' + Math.round(ageMs / 1000) + 's ago - the auto-send/delivery-check/reply-watchdog/events-poll tick appears to have stopped advancing' };
    }
    return { ok: true, ageMs };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// LIVE INCIDENT (2026-11, direct instruction - "Health monitor: also
// alert on failed/undelivered sends") - checkReplyPipeline above only
// catches a message with NO reply attempt at all; a reply that WAS
// attempted, retried, and still ultimately failed (outcome:'not_delivered'
// in the inbox log - see sendOrReportAutoReply's own final-failure branch)
// already shows a red mark in the WhatsApp section and alerts the owner
// once via postOwnerNotification, but had no presence in this health
// check at all - a sustained run of failures (e.g. the gateway session
// genuinely down) would not, by itself, ever surface here the way a KV/
// gateway-connection/reply-pipeline problem does.
const FAILED_SEND_LOOKBACK_MS = 30 * 60 * 1000;
// Robustness pass (2026-11, direct instruction) - 3+ unconfirmed sends in
// this same 30-minute window is treated as a PATTERN (likely the gateway
// itself, not one-off bad luck on a single recipient) and gets its own,
// more actionable line pointing the owner straight at the (separately
// shipped) Delivery log export - a single isolated failure still alerts,
// just without this extra framing.
const FAILED_SEND_PATTERN_THRESHOLD = 3;
async function checkFailedSends() {
  try {
    const whatsappAssistant = require('./whatsappAssistant');
    const log = await withTimeout(whatsappAssistant.listInboxLog(50), HEALTH_CHECK_TIMEOUT_MS);
    const now = Date.now();
    const recent = log.filter((e) => e.outcome === 'not_delivered' && e.ts && (now - e.ts) < FAILED_SEND_LOOKBACK_MS);
    if (!recent.length) return { ok: true };
    const isPattern = recent.length >= FAILED_SEND_PATTERN_THRESHOLD;
    return {
      ok: false,
      error: recent.length + ' message(s) could not be delivered in the last 30 minutes (most recent: ' + (recent[0].name || recent[0].chatId) + ')' +
        (isPattern ? ' - looks like a WhatsApp gateway issue, share the Delivery log export with IT.' : ''),
      count: recent.length,
      isPattern
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Same resolution order as the existing /automations/:id/send-test and
// /whatsapp/send-test-document routes - SUBH_OWNER_WHATSAPP_NUMBER first,
// then the owner's own real employee record.
async function resolveOwnerContact() {
  let phone = process.env.SUBH_OWNER_WHATSAPP_NUMBER || null;
  if (!phone) {
    const rec = await employeeService.findOwnerEmployeeRecord().catch(() => null);
    phone = (rec && rec.contactNumber) || null;
  }
  const email = process.env.HR_ADMIN_EMAIL || process.env.SUBH_MEMORY_OWNER_EMAIL || null;
  return { phone, email };
}

// HARDENING (2026-11-25, direct instruction) - "Alert IT and me on BOTH
// email and WhatsApp... IT_ALERT_EMAIL... IT_ALERT_WHATSAPP; my number as
// today." The owner's own existing contact resolution is untouched; IT is
// a SECOND, independent recipient on each channel, never a replacement.
// LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul -
// `side` ('owner' default, or 'both') decides whether IT is included at
// all: "our-side problems (our software, KV, processing, reports, sending
// logic) alert ONLY me, never IT; gateway-side problems alert me AND IT."
// Commit 4 retired the old legacy combined alert (sendAlert/
// sendRecoveredAlert, which always defaulted to 'both') entirely - every
// caller of sendToAlertRecipients now goes through updateCheckAlertState
// (the gateway-pill track, kept separate, still calls it directly for its
// own 'both' gateway-down/recovered text) with an explicit side, so 'both'
// vs 'owner' is always a deliberate per-check choice, never a leftover
// default.
async function resolveAlertRecipients(side) {
  const owner = await resolveOwnerContact();
  const includeIt = side !== 'owner';
  return {
    whatsappNumbers: [owner.phone, includeIt ? (process.env.IT_ALERT_WHATSAPP || null) : null].filter(Boolean),
    emails: [owner.email, includeIt ? (process.env.IT_ALERT_EMAIL || null) : null].filter(Boolean)
  };
}

// Shared by updateCheckAlertState and updateGatewayPillState - every
// recipient on every channel is independent (one failing, e.g. the
// gateway being the actual failure, never stops any other send from
// being attempted) - "if the gateway itself is down and a WhatsApp alert
// can't be sent, the email still goes immediately" falls directly out of
// this: the email loop below never awaits/depends on the WhatsApp loop's
// own outcome.
async function sendToAlertRecipients(text, subject, side) {
  const { whatsappNumbers, emails } = await resolveAlertRecipients(side);
  const result = { whatsapp: [], email: [] };
  if (!whatsappNumbers.length) result.whatsapp.push({ ok: false, error: 'no WhatsApp recipient configured (SUBH_OWNER_WHATSAPP_NUMBER/IT_ALERT_WHATSAPP)' });
  for (const phone of whatsappNumbers) {
    try { result.whatsapp.push(await whatsappSend.sendWhatsAppMessage(phone, text)); }
    catch (err) { result.whatsapp.push({ ok: false, error: err.message }); }
  }
  if (!emails.length) result.email.push({ ok: false, error: 'no email recipient configured (HR_ADMIN_EMAIL/SUBH_MEMORY_OWNER_EMAIL/IT_ALERT_EMAIL)' });
  for (const email of emails) {
    try { await gmailService.sendMail({ to: email, subject, text }); result.email.push({ ok: true }); }
    catch (err) { result.email.push({ ok: false, error: err.message }); }
  }
  return result;
}

// UI fix (2026-12), direct instruction, item 4 - the "gateway status
// pill" on the Important WhatsApp page needs its OWN debounce/alert
// track, deliberately separate from the general multi-check one above:
// an unrelated KV/event-loop/AI-fallback blip must never redden a pill
// labeled "gateway," and a real gateway outage must never get buried
// inside a combined alert about several unrelated things. Same state
// shape/discipline as the general debounce (durable in KV, in-memory
// fallback, RECOVERY_CONFIRM_TICKS before clearing, RE_ALERT_INTERVAL_MS
// between re-alerts) - plus recoveredAt, so the pill can show a brief
// "Recovered" badge after a real (alerted) incident clears, which the
// general alert has no UI surface for at all today.
const GATEWAY_PILL_DEBOUNCE_KEY = 'wa-gateway-pill-debounce-state';
let gwPillLastAlertSentAtMemory = 0;
let gwPillWasFailingLastTickMemory = false;
let gwPillConsecutiveHealthyTicksMemory = 0;
let gwPillFailingSinceMemory = 0;
let gwPillAlertSentForIncidentMemory = false;
let gwPillRecoveredAtMemory = 0;
// ownAlertSent (2026-12) - true only when THIS channel itself actually
// sent the "down" message for the current incident (never when it was
// merely suppressed - see updateGatewayPillState's own comment on
// suppression). alertSentForIncident tracks "some channel has alerted
// about this incident" (gates re-alert timing either way); ownAlertSent
// additionally gates the "recovered" message specifically, so a
// recovery is never announced twice (once from the general alert, once
// from this one) for the same underlying gateway incident.
let gwPillOwnAlertSentMemory = false;
// incidentId (commit 6, direct instruction) - same role as the generic
// engine's own debounce.incidentId: a stable id for this ONE incident,
// so its Alerts history row can be upserted (active -> recovered) rather
// than creating a fresh row every re-alert.
let gwPillIncidentIdMemory = null;
function gatewayPillDebounceDefaults() {
  return { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, recoveredAt: 0, ownAlertSent: false, incidentId: null };
}
function gatewayPillDebounceFromMemory() {
  return {
    lastAlertSentAt: gwPillLastAlertSentAtMemory, wasFailingLastTick: gwPillWasFailingLastTickMemory,
    consecutiveHealthyTicks: gwPillConsecutiveHealthyTicksMemory, failingSince: gwPillFailingSinceMemory,
    alertSentForIncident: gwPillAlertSentForIncidentMemory, recoveredAt: gwPillRecoveredAtMemory, ownAlertSent: gwPillOwnAlertSentMemory,
    incidentId: gwPillIncidentIdMemory
  };
}
async function getGatewayPillDebounceState() {
  const redis = getRawRedisClient();
  if (!redis) return gatewayPillDebounceFromMemory();
  try {
    const raw = await redis.get(GATEWAY_PILL_DEBOUNCE_KEY);
    if (!raw) return gatewayPillDebounceDefaults();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {
      lastAlertSentAt: Number(parsed.lastAlertSentAt) || 0,
      wasFailingLastTick: Boolean(parsed.wasFailingLastTick),
      consecutiveHealthyTicks: Number(parsed.consecutiveHealthyTicks) || 0,
      failingSince: Number(parsed.failingSince) || 0,
      alertSentForIncident: Boolean(parsed.alertSentForIncident),
      recoveredAt: Number(parsed.recoveredAt) || 0,
      ownAlertSent: Boolean(parsed.ownAlertSent),
      incidentId: parsed.incidentId || null
    };
  } catch (err) {
    return gatewayPillDebounceFromMemory();
  }
}
async function setGatewayPillDebounceState(state) {
  gwPillLastAlertSentAtMemory = state.lastAlertSentAt;
  gwPillWasFailingLastTickMemory = state.wasFailingLastTick;
  gwPillConsecutiveHealthyTicksMemory = state.consecutiveHealthyTicks || 0;
  gwPillFailingSinceMemory = state.failingSince || 0;
  gwPillAlertSentForIncidentMemory = Boolean(state.alertSentForIncident);
  gwPillRecoveredAtMemory = state.recoveredAt || 0;
  gwPillOwnAlertSentMemory = Boolean(state.ownAlertSent);
  gwPillIncidentIdMemory = state.incidentId || null;
  const redis = getRawRedisClient();
  if (!redis) return;
  try { await redis.set(GATEWAY_PILL_DEBOUNCE_KEY, JSON.stringify(state)); } catch (err) { /* best effort */ }
}
// Health-alerts overhaul (2026-12), commit 5, direct instruction - exact
// wording: "SUBH WhatsApp gateway Reconnecting/Disconnected since <time>.
// SUBH replies are paused. Last message received <time>." /
// "SUBH WhatsApp gateway connected again at <time> (down <duration>)."
// "Reconnecting" vs "Disconnected": a confirmed "linking" status (still
// reachable, actively reconnecting) reads as Reconnecting; anything else
// (relink_required/disabled, or a thrown error - unreachable/503/timeout,
// no status to read at all) reads as Disconnected - the gateway genuinely
// isn't there to ask.
function gatewayStatusWord(gatewayCheckResult) {
  const status = gatewayCheckResult && gatewayCheckResult.status && gatewayCheckResult.status.status;
  return status === 'linking' ? 'Reconnecting' : 'Disconnected';
}
async function sendGatewayRecoveredAlert(failingSince, recoveredAt) {
  const whatsappAssistant = require('./whatsappAssistant');
  const text = '✅ SUBH WhatsApp gateway connected again at ' + whatsappAssistant.formatIstDateTime(recoveredAt) +
    ' (down ' + formatDurationShort(recoveredAt - (failingSince || recoveredAt)) + ').';
  return sendToAlertRecipients(text, '✅ SUBH: WhatsApp gateway connected again');
}
async function sendGatewayDownAlert(gatewayCheckResult, failingSince, lastIncomingAt) {
  const whatsappAssistant = require('./whatsappAssistant');
  const word = gatewayStatusWord(gatewayCheckResult);
  const sinceText = whatsappAssistant.formatIstDateTime(failingSince || Date.now());
  const lastMsgText = lastIncomingAt ? whatsappAssistant.formatIstDateTime(lastIncomingAt) : 'never';
  const text = '⚠️ SUBH WhatsApp gateway ' + word + ' since ' + sinceText + '. SUBH replies are paused. Last message received ' + lastMsgText + '.';
  return sendToAlertRecipients(text, '⚠️ SUBH: WhatsApp gateway ' + word.toLowerCase());
}
// How long the pill keeps showing a "Recovered" badge after a real
// (alerted) incident clears, before quietly reverting to a plain green
// dot - purely a display courtesy window, never re-read for anything
// else.
const GATEWAY_PILL_RECOVERED_BADGE_MS = 10 * 60 * 1000;
// Called once per runHealthCheck tick (same 2-minute cadence, no new
// scheduler) with whichever gateway check is actually active - updates
// the gateway-only debounce state and fires the gateway-specific
// WhatsApp+email alert/recovery messages exactly like the general
// debounce logic above, just scoped to this one signal.
//
// opts.suppressAlert (2026-12) - true when the GENERAL alert above is
// ALSO about to fire this exact tick for a failure set that already
// includes this gateway check (runHealthCheck passes this in) - a pure
// gateway outage and "everything is down" are both common shapes where
// the general and gateway-only debounces reach their own 5-minute gate
// on the very same tick, which would otherwise mean the owner gets TWO
// WhatsApp+email alerts (and later two "recovered" messages) for the
// ONE real incident. All the bookkeeping below (failingSince,
// consecutiveHealthyTicks, alertSentForIncident, re-alert timing) still
// runs exactly as normal either way - this ONLY gates the two actual
// send calls - so a gateway failure that starts independently of (or
// outlasts) whatever the general alert already covered still gets its
// own, un-suppressed alert/recovery exactly when it should. (Commit 4
// retired the legacy combined alert that used to pass this, so no real
// caller sets it true anymore today - left in place rather than removed,
// since the mechanism itself is still correct if that ever changes.)
//
// opts.lastIncomingAt (commit 5, direct instruction) - the exact-wording
// down alert names "Last message received <time>" - runHealthCheck
// passes checkReplyPipeline's own already-computed lastIncomingAt
// through, rather than this function reading the feed a second time.
async function updateGatewayPillState(gatewayCheckResult, opts) {
  const suppressAlert = Boolean(opts && opts.suppressAlert);
  const isFailing = !gatewayCheckResult.ok;
  const now = Date.now();
  const debounce = await getGatewayPillDebounceState();
  const RECOVERY_CONFIRM_TICKS = 2;
  if (isFailing) debounce.consecutiveHealthyTicks = 0;
  else debounce.consecutiveHealthyTicks = (debounce.consecutiveHealthyTicks || 0) + 1;
  const trulyRecovered = !isFailing && debounce.consecutiveHealthyTicks >= RECOVERY_CONFIRM_TICKS;
  const justStartedNewIncident = isFailing && !debounce.wasFailingLastTick;
  if (justStartedNewIncident) {
    debounce.failingSince = now;
    debounce.alertSentForIncident = false;
    debounce.ownAlertSent = false;
    debounce.incidentId = newIncidentId();
  }
  const persistedMs = isFailing ? (now - (debounce.failingSince || now)) : 0;
  if (!isFailing && trulyRecovered && debounce.wasFailingLastTick) {
    // Only this channel's OWN "down" send earns its OWN "recovered"
    // message - a suppressed incident (the general channel alerted
    // instead) is quietly cleared here with no send of its own, since
    // the general channel's own recovery check already covers it.
    if (debounce.ownAlertSent) {
      await sendGatewayRecoveredAlert(debounce.failingSince, now).catch(() => {});
      debounce.recoveredAt = now;
      // Alerts history (commit 6, direct instruction) - only when THIS
      // channel actually alerted (ownAlertSent), matching the recovered
      // MESSAGE's own gating just above - a suppressed incident has no
      // "active" row of its own to recover here either (the general
      // alert's own history entry, if any, covers it).
      await recordHealthAlertIncident({ id: debounce.incidentId, checkKey: 'gateway-connection', label: 'WhatsApp gateway: ' + gatewayStatusWord(gatewayCheckResult), side: 'both', startedAt: debounce.failingSince, endedAt: now, sentToIt: true }).catch(() => {});
    }
    debounce.alertSentForIncident = false;
    debounce.ownAlertSent = false;
  }
  // LIVE INCIDENT fix (2026-12, "stuck alert repeats") - the FIRST alert
  // for a new incident always fires immediately, any time of day (never
  // suppressed); only a REPEAT (a reminder that the SAME incident is
  // still ongoing) also requires it currently being working hours, so a
  // reminder can never land at 2am even if the 24h mark falls then (it
  // just waits for the next tick that's both >=24h and in working hours).
  const isRepeatReAlert = isFailing && persistedMs >= persistBeforeAlertMs() && debounce.alertSentForIncident && now - debounce.lastAlertSentAt > RE_ALERT_INTERVAL_MS;
  if (isFailing && persistedMs >= persistBeforeAlertMs() && (!debounce.alertSentForIncident || (isRepeatReAlert && await isWithinWorkingHoursNowForAlerts()))) {
    if (!suppressAlert) {
      await sendGatewayDownAlert(gatewayCheckResult, debounce.failingSince, opts && opts.lastIncomingAt).catch(() => {});
      debounce.ownAlertSent = true;
      await recordHealthAlertIncident({ id: debounce.incidentId, checkKey: 'gateway-connection', label: 'WhatsApp gateway: ' + gatewayStatusWord(gatewayCheckResult), side: 'both', startedAt: debounce.failingSince, endedAt: null, sentToIt: true }).catch(() => {});
    }
    debounce.lastAlertSentAt = now;
    debounce.alertSentForIncident = true;
  }
  if (isFailing) debounce.wasFailingLastTick = true;
  else if (trulyRecovered) debounce.wasFailingLastTick = false;
  await setGatewayPillDebounceState(debounce);
  return debounce;
}
// Read-only - never triggers a fresh gateway call itself, same "viewing
// the pill never adds load" rule as getIncomingPipelineStatus/
// getLatestGatewayV1Session above. Severity bands: green = healthy, no
// note; amber = either a soft "note" (linking/confirm-window grace) or a
// hard failure still under the 5-minute alert threshold; red = a hard
// failure that has persisted past that threshold (the same point at
// which the real alert fires/fired).
async function getGatewayPillStatus() {
  const activeCheck = latestGatewayV1Session;
  const debounce = await getGatewayPillDebounceState();
  const now = Date.now();
  let severity;
  let note = null;
  if (!activeCheck) {
    severity = 'amber';
    note = 'No health check has run yet';
  } else if (activeCheck.ok && !activeCheck.note) {
    severity = 'green';
  } else if (activeCheck.ok && activeCheck.note) {
    severity = 'amber';
    note = activeCheck.note;
  } else {
    const persistedMs = now - (debounce.failingSince || now);
    severity = persistedMs >= persistBeforeAlertMs() ? 'red' : 'amber';
    note = activeCheck.error || null;
  }
  // LIVE INCIDENT fix (2026-12, "flow-health alert") - "Connected" alone
  // never reflected actual message throughput (exactly the "Connected
  // but totally silent" paradox the 4-5 Dec outage exposed) - folds in
  // the same tick's own flow-health verdict so a healthy-but-silent
  // gateway shows amber here too, with its own distinct wording, never
  // just a plain green dot. Only applies when the connection itself
  // reads green - a real connection failure already has its own (worse)
  // severity from the block above, never downgraded by this.
  let flowSilenceMinutes = null;
  if (severity === 'green' && latestFlowHealthCheck && !latestFlowHealthCheck.ok && Number.isFinite(latestFlowHealthCheck.silenceMs)) {
    severity = 'amber';
    flowSilenceMinutes = Math.round(latestFlowHealthCheck.silenceMs / 60000);
    note = 'no messages for ' + flowSilenceMinutes + ' min';
  }
  const recentlyRecovered = Boolean(debounce.recoveredAt) && (now - debounce.recoveredAt) < GATEWAY_PILL_RECOVERED_BADGE_MS;
  return {
    severity,
    note,
    flowSilenceMinutes,
    sinceMs: (!activeCheck || activeCheck.ok) ? null : (debounce.failingSince || null),
    recentlyRecovered,
    recoveredAt: debounce.recoveredAt || null,
    gatewayMode: gatewayModeV1.isNewGatewayEnabled() ? 'new' : 'old'
  };
}

// ---------------- Health alerts overhaul (2026-12), direct instruction ----------------
// "Thresholds instead of single blips, for every check... one alert per
// incident, debounce in KV (survives restarts)... Our-side problems alert
// ONLY to me, never IT; gateway-side problems alert to me AND IT." A
// generic, per-check version of the gateway-pill debounce track above
// (same shape: durable in KV, in-memory fallback, 2-consecutive-healthy-
// ticks-before-recovered, re-alert at most every 30 min) - every check
// migrated onto this engine (starting with gateway decryption failures
// below) gets its own fully independent incident/alert lifecycle, never
// sharing state with any other check or with the legacy combined alert
// above. Also records each incident into a small, capped history log
// (read by the new "Alerts" history page) - the one place that log is
// ever written, so every check using this engine gets history for free.
function checkDebounceDefaults() {
  return { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false, incidentId: null };
}
const checkDebounceMemory = new Map();
async function getCheckDebounceState(checkKey) {
  const redis = getRawRedisClient();
  if (!redis) return checkDebounceMemory.get(checkKey) || checkDebounceDefaults();
  try {
    const raw = await redis.get('wa-health-debounce:' + checkKey);
    if (!raw) return checkDebounceDefaults();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {
      lastAlertSentAt: Number(parsed.lastAlertSentAt) || 0,
      wasFailingLastTick: Boolean(parsed.wasFailingLastTick),
      consecutiveHealthyTicks: Number(parsed.consecutiveHealthyTicks) || 0,
      failingSince: Number(parsed.failingSince) || 0,
      alertSentForIncident: Boolean(parsed.alertSentForIncident),
      incidentId: parsed.incidentId || null
    };
  } catch (err) {
    return checkDebounceMemory.get(checkKey) || checkDebounceDefaults();
  }
}
async function setCheckDebounceState(checkKey, state) {
  checkDebounceMemory.set(checkKey, state);
  const redis = getRawRedisClient();
  if (!redis) return;
  try { await redis.set('wa-health-debounce:' + checkKey, JSON.stringify(state)); } catch (err) { /* best effort */ }
}
function newIncidentId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function formatDurationShort(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return mins + ' min';
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return hours + 'h' + (remMins ? ' ' + remMins + 'm' : '');
}
const HEALTH_ALERTS_HISTORY_KEY = 'subh-health-alerts-history';
const HEALTH_ALERTS_HISTORY_MAX = 200;
// Direct instruction, commit 6 - "keep 90 days." A pure count cap alone
// could keep a quiet month's handful of incidents around indefinitely;
// pruned by age on every write, independent of the count cap above.
const HEALTH_ALERTS_HISTORY_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
// Health-alerts overhaul (2026-12), commit 6, direct instruction - the
// Alerts history page shows BOTH still-active and recovered incidents
// (its own design explicitly has a "Still active" row), so this is now
// an upsert by `entry.id` (the same incidentId end to end) rather than a
// pure append: the FIRST call (when the down-alert actually fires) writes
// the row with endedAt:null; a later RE-alert for the same ongoing
// incident harmlessly re-writes the same row (same id, same startedAt);
// the recovery call updates that SAME row in place with a real endedAt,
// never leaving a stray "still active" row behind once it's resolved.
// Re-sorted by startedAt (newest first) after every write, since an
// update-in-place doesn't naturally move an old row to the front.
async function recordHealthAlertIncident(entry) {
  const redis = getRawRedisClient();
  if (!redis) return;
  try {
    const raw = await redis.get(HEALTH_ALERTS_HISTORY_KEY);
    const list = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
    const idx = list.findIndex((e) => e.id === entry.id);
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], entry);
    else list.unshift(entry);
    list.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    const cutoff = Date.now() - HEALTH_ALERTS_HISTORY_MAX_AGE_MS;
    const pruned = list.filter((e) => (e.startedAt || 0) >= cutoff);
    await redis.set(HEALTH_ALERTS_HISTORY_KEY, JSON.stringify(pruned.slice(0, HEALTH_ALERTS_HISTORY_MAX)));
  } catch (err) { /* best effort */ }
}
async function listHealthAlertsHistory() {
  const redis = getRawRedisClient();
  if (!redis) return [];
  try {
    const raw = await redis.get(HEALTH_ALERTS_HISTORY_KEY);
    const list = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
    // Direct instruction, commit 6 - "newest first." recordHealthAlertIncident
    // already sorts on every write, but entries written before this commit
    // (the old append-only version, never sorted) may still be sitting in
    // the same KV list - sorted again here on read so "newest first" holds
    // for old and new data alike, regardless of write-time history.
    return list.slice().sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  } catch (err) { return []; }
}
// `opts`: `label` (shown in alert text/history), `side` ('owner' or
// 'both' - who to alert), `downText(checkResult, debounce)` /
// `recoveredText(debounce)` (optional custom wording, default to a plain
// generic sentence naming `label`). Returns `{debounce, alertSent}` -
// callers that need the raw check result for their own combined-failures
// list (none do yet; every check on this engine is independent) can read
// it from what they already have.
async function updateCheckAlertState(checkKey, checkResult, opts) {
  const label = opts.label || checkKey;
  const side = opts.side === 'both' ? 'both' : 'owner';
  const isFailing = !checkResult.ok;
  const now = Date.now();
  const debounce = await getCheckDebounceState(checkKey);
  const RECOVERY_CONFIRM_TICKS = 2;
  if (isFailing) debounce.consecutiveHealthyTicks = 0;
  else debounce.consecutiveHealthyTicks = (debounce.consecutiveHealthyTicks || 0) + 1;
  const trulyRecovered = !isFailing && debounce.consecutiveHealthyTicks >= RECOVERY_CONFIRM_TICKS;
  const justStartedNewIncident = isFailing && !debounce.wasFailingLastTick;
  if (justStartedNewIncident) {
    debounce.failingSince = now;
    debounce.alertSentForIncident = false;
    debounce.incidentId = newIncidentId();
  }
  const persistedMs = isFailing ? (now - (debounce.failingSince || now)) : 0;
  let alertSent = false;
  if (!isFailing && trulyRecovered && debounce.wasFailingLastTick) {
    if (debounce.alertSentForIncident) {
      const text = '✅ ' + (opts.recoveredText ? opts.recoveredText(debounce) : label + ' recovered') + ' (down ' + formatDurationShort(now - debounce.failingSince) + ')';
      await sendToAlertRecipients(text, '✅ SUBH: ' + label + ' recovered', side).catch(() => {});
      await recordHealthAlertIncident({ id: debounce.incidentId, checkKey, label, side, startedAt: debounce.failingSince, endedAt: now, sentToIt: side === 'both' }).catch(() => {});
    }
    debounce.alertSentForIncident = false;
  }
  // LIVE INCIDENT fix (2026-12, "stuck alert repeats") - same reasoning
  // as updateGatewayPillState's own identical change: the first alert
  // for a new incident always fires immediately; a REPEAT reminder also
  // requires it currently being working hours.
  const isRepeatReAlert = isFailing && persistedMs >= persistBeforeAlertMs() && debounce.alertSentForIncident && now - debounce.lastAlertSentAt > RE_ALERT_INTERVAL_MS;
  if (isFailing && persistedMs >= persistBeforeAlertMs() && (!debounce.alertSentForIncident || (isRepeatReAlert && await isWithinWorkingHoursNowForAlerts()))) {
    const text = opts.downText ? opts.downText(checkResult, debounce) : ('⚠️ ' + label + ': ' + (checkResult.error || 'unknown problem'));
    await sendToAlertRecipients(text, '⚠️ SUBH: ' + label, side).catch(() => {});
    debounce.lastAlertSentAt = now;
    debounce.alertSentForIncident = true;
    alertSent = true;
    // Alerts history (commit 6, direct instruction) - "Still active" row,
    // written the moment this incident becomes a real, alerted one (not
    // on every failing tick before the persist gate - a transient blip
    // under 5 min never shows up here either, same as it never alerts).
    // endedAt:null is the "still active" marker the history UI reads.
    // `label` doubles as "what happened" (already a short, UI-friendly
    // phrase - every downText above is the longer WhatsApp/email wording,
    // not meant for a compact list row).
    await recordHealthAlertIncident({ id: debounce.incidentId, checkKey, label, side, startedAt: debounce.failingSince, endedAt: null, sentToIt: side === 'both' }).catch(() => {});
  }
  if (isFailing) debounce.wasFailingLastTick = true;
  else if (trulyRecovered) debounce.wasFailingLastTick = false;
  await setCheckDebounceState(checkKey, debounce);
  return { debounce, alertSent };
}

// LIVE INCIDENT (2026-12), direct instruction - "decryption failures only
// at 3+ per hour or a message undecryptable for 10+ minutes." Split out
// of checkGatewayV1Session entirely (that check no longer fails on
// decryption at all - see its own updated comment) into its own
// independent check/alert, gateway-side (owner + IT). The gateway API
// only ever gives a ROLLING "last hour" count, never a first-seen
// timestamp, so persistence for the "10+ minutes" alternate trigger is
// tracked the same durable-KV way GATEWAY_V1_LINKING_SINCE_KEY already
// does: set once when the count first becomes positive, cleared the
// moment it returns to zero.
const GATEWAY_V1_DECRYPT_FIRST_SEEN_KEY = 'wa-gatewayv1-decrypt-first-seen';
const DECRYPT_FAILURE_COUNT_THRESHOLD = 3;
const DECRYPT_FAILURE_DURATION_MS = 10 * 60 * 1000;
async function checkGatewayDecryptionFailures() {
  if (!gatewayModeV1.isNewGatewayEnabled()) return { ok: true, note: 'new gateway not enabled' };
  const redis = getRawRedisClient();
  let health;
  try {
    health = await withTimeout(gatewayV1.getNumberHealth(), HEALTH_CHECK_TIMEOUT_MS);
  } catch (err) {
    // A transient health-call failure is the GATEWAY CONNECTION check's
    // own concern (checkGatewayV1Session), never this one's - reporting
    // ok:true here just means "nothing to say about decryption this
    // tick", not "decryption is fine".
    return { ok: true, note: 'health call failed (' + err.message + ') - see the gateway connection check instead' };
  }
  const decryptionFailures = readHealthCount(health, ['decryptionFailures', 'decryption_failures', 'decryptFailures']);
  if (decryptionFailures <= 0) {
    if (redis) await redis.del(GATEWAY_V1_DECRYPT_FIRST_SEEN_KEY).catch(() => {});
    return { ok: true, decryptionFailures: 0 };
  }
  let since;
  if (redis) {
    const raw = await redis.get(GATEWAY_V1_DECRYPT_FIRST_SEEN_KEY).catch(() => null);
    since = Number(raw) || 0;
    if (!since) { since = Date.now(); await redis.set(GATEWAY_V1_DECRYPT_FIRST_SEEN_KEY, String(since)).catch(() => {}); }
  } else {
    since = Date.now(); // no durable tracking possible - never alarms on the very first sighting
  }
  const persistedMs = Date.now() - since;
  if (decryptionFailures >= DECRYPT_FAILURE_COUNT_THRESHOLD || persistedMs >= DECRYPT_FAILURE_DURATION_MS) {
    return {
      ok: false,
      error: decryptionFailures + ' message decryption failure(s) in the last hour on the v1 gateway' + (persistedMs >= DECRYPT_FAILURE_DURATION_MS ? ' (ongoing ' + Math.round(persistedMs / 60000) + '+ min)' : ''),
      decryptionFailures
    };
  }
  return { ok: true, decryptionFailures, note: decryptionFailures + ' decryption failure(s), under threshold (' + DECRYPT_FAILURE_COUNT_THRESHOLD + '/hr, 10+min)' };
}

// Health-alerts overhaul (2026-12), commit 5, direct instruction - "gateway
// 503s/timeouts/events-not-delivered." 503s/timeouts on the status/health
// calls already feed checkGatewayV1Session (its own catch block, unchanged
// by this commit). "events-not-delivered" is new: the /events backup
// poller (whatsappGatewayV1Receive.js's own pollEvents, wired into the
// fast send-flush tick) swallows its own failures with only a
// console.error - invisible on Alcove Deploy, which has no runtime logs
// the owner can see. Its own recordPollDiagnostics already logs every
// attempt (ok/error/timestamp); this just reads that back. Gateway-side
// (side:'both') - this is the gateway failing to deliver events, not our
// own processing.
const GATEWAY_EVENTS_POLL_STALE_MS = 2 * 60 * 1000; // normal cadence is ~2s - same staleness convention as SEND_FLUSH_HEARTBEAT_STALE_MS
async function checkGatewayEventsPoll() {
  if (!gatewayModeV1.isNewGatewayEnabled()) return { ok: true, note: 'new gateway not enabled' };
  try {
    const receive = require('../whatsappGatewayV1Receive');
    const diag = await withTimeout(receive.getPollDiagnostics(), HEALTH_CHECK_TIMEOUT_MS);
    if (!diag) {
      const whatsappAssistant = require('./whatsappAssistant');
      const sinceStartMs = Date.now() - whatsappAssistant.SERVER_START_TS;
      if (sinceStartMs < STARTUP_GRACE_MS) return { ok: true, note: 'no events-poll diagnostics yet, within startup grace period' };
      return { ok: false, error: 'the gateway events poll (backup to the webhook) has never recorded a result - it may never have run' };
    }
    const ageMs = Date.now() - diag.at;
    if (ageMs > GATEWAY_EVENTS_POLL_STALE_MS) {
      return { ok: false, error: 'the gateway events poll last ran ' + Math.round(ageMs / 60000) + ' min ago - events may not be delivered if the webhook is also down', lastPollAt: diag.at };
    }
    if (!diag.ok) {
      return { ok: false, error: 'the gateway events poll is failing: ' + diag.error, lastPollAt: diag.at };
    }
    return { ok: true, lastPollAt: diag.at };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Durable in KV (2026-11-24, direct instruction - see the module comment
// above for why this changed from in-memory).
// LIVE INCIDENT fix (2026-12, "stuck alert repeats") - was 30 minutes,
// which is a deliberate, working-as-designed reminder cadence, not a
// bug - but direct instruction (after the 4-5 Dec incident alerted every
// 30 min for 15 straight hours) changes this to "one alert when it
// starts, one Recovered when it clears, at most one reminder per day
// while still failing" - for every health check, not just this one.
// Combined with requireWorkingHoursForReAlert below (checked at the call
// site), a reminder can also never land outside working hours.
const RE_ALERT_INTERVAL_MS = 24 * 60 * 60 * 1000;
// A repeat alert only ever actually SENDS during working hours (checked
// live at send time, never just at the 24h mark) - if the 24h mark lands
// outside working hours, lastAlertSentAt simply stays put until the next
// tick that's both >=24h AND within working hours, so a reminder can
// never land at 2am.
async function isWithinWorkingHoursNowForAlerts() {
  try {
    const whatsappAssistant = require('./whatsappAssistant');
    return await whatsappAssistant.isWithinWorkingHoursNow();
  } catch (err) { return true; } // fail open - never silently suppress a real alert over a helper error
}
// HARDENING (2026-11-25, direct instruction) - "when a problem is
// detected... for more than 5 minutes, send once." Test-only override
// seam (HEALTH_ALERT_PERSIST_MS) - same convention as this codebase's
// other real-wait-avoidance seams (e.g. whatsappGatewayV1.js's own
// WA_V1_RATE_*_MS) - unset in every real environment, always the real
// 5-minute default there.
function persistBeforeAlertMs() {
  const o = Number(process.env.HEALTH_ALERT_PERSIST_MS);
  return Number.isFinite(o) && o >= 0 ? o : 5 * 60 * 1000;
}
const HEALTH_ALERT_DEBOUNCE_KEY = 'wa-health-alert-debounce-state';
// In-memory fallback (2026-11-24) - kept alongside the durable KV copy,
// never instead of it: when KV itself is unreachable (its own separate
// failure, already its own entry in `failures` via checkKv()), debounce
// still needs to work WITHIN this one process's own lifetime exactly as
// it always did, rather than failing open to "re-alert every tick"
// purely because the state couldn't be read back - that would turn a
// transient/total KV outage into its own alert storm. KV is still the
// PRIMARY copy (read first, always written) - this is what actually
// fixes the reported incident (debounce surviving an app restart, which
// resets any in-memory value but never the KV one).
let lastAlertSentAtMemory = 0;
let wasFailingLastTickMemory = false;
let consecutiveHealthyTicksMemory = 0;
let failingSinceMemory = 0;
let alertSentForIncidentMemory = false;
function debounceDefaults() { return { lastAlertSentAt: 0, wasFailingLastTick: false, consecutiveHealthyTicks: 0, failingSince: 0, alertSentForIncident: false }; }
function debounceFromMemory() {
  return { lastAlertSentAt: lastAlertSentAtMemory, wasFailingLastTick: wasFailingLastTickMemory, consecutiveHealthyTicks: consecutiveHealthyTicksMemory, failingSince: failingSinceMemory, alertSentForIncident: alertSentForIncidentMemory };
}
async function getAlertDebounceState() {
  const redis = getRawRedisClient();
  if (!redis) return debounceFromMemory();
  try {
    const raw = await redis.get(HEALTH_ALERT_DEBOUNCE_KEY);
    if (!raw) return debounceDefaults();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {
      lastAlertSentAt: Number(parsed.lastAlertSentAt) || 0,
      wasFailingLastTick: Boolean(parsed.wasFailingLastTick),
      consecutiveHealthyTicks: Number(parsed.consecutiveHealthyTicks) || 0,
      failingSince: Number(parsed.failingSince) || 0,
      alertSentForIncident: Boolean(parsed.alertSentForIncident)
    };
  } catch (err) {
    return debounceFromMemory();
  }
}
async function setAlertDebounceState(state) {
  lastAlertSentAtMemory = state.lastAlertSentAt;
  wasFailingLastTickMemory = state.wasFailingLastTick;
  consecutiveHealthyTicksMemory = state.consecutiveHealthyTicks || 0;
  failingSinceMemory = state.failingSince || 0;
  alertSentForIncidentMemory = Boolean(state.alertSentForIncident);
  const redis = getRawRedisClient();
  if (!redis) return;
  try { await redis.set(HEALTH_ALERT_DEBOUNCE_KEY, JSON.stringify(state)); } catch (err) { /* best effort */ }
}

async function runHealthCheck() {
  const [kv, replyPipeline, schedulerHeartbeat, sendFlushHeartbeat, failedSends, kvLatency, eventLoopLag, aiFallbackStreak, gatewayV1Session, gatewayDecryption, gatewayEventsPoll] = await Promise.all([
    checkKv(), checkReplyPipeline(), checkSchedulerHeartbeat(), checkSendFlushHeartbeat(), checkFailedSends(),
    checkKvLatency(), checkEventLoopLag(), checkAiFallbackStreak(), checkGatewayV1Session(), checkGatewayDecryptionFailures(), checkGatewayEventsPoll()
  ]);
  // LIVE INCIDENT fix (2026-12, "flow-health alert") - run AFTER the
  // above (checkIncomingMessageFlow itself reads latestGatewayV1Session,
  // which gatewayV1Session's own result sets just below - must observe
  // THIS tick's session, not a stale one from 2 minutes ago).
  latestGatewayV1Session = gatewayV1Session;
  const incomingFlow = await checkIncomingMessageFlow().catch((err) => ({ ok: false, error: err.message }));
  latestFlowHealthCheck = incomingFlow;
  // Gateway-side (side:'both': owner AND IT) - a gateway reporting
  // healthy while delivering nothing is a gateway-side problem by
  // nature, same routing as gateway-decryption/gateway-events-poll just
  // above. Deliberately never added to `failures` below (same reasoning
  // as those two - its own independent incident/alert lifecycle, never
  // pooled into the legacy combined alert).
  const incomingFlowAlert = await updateCheckAlertState('incoming-message-flow', incomingFlow, {
    label: 'WhatsApp status active but no incoming messages', side: 'both',
    downText: (r) => '⚠️ SUBH WhatsApp: ' + r.error + '. Gateway issue — inform IT.',
    recoveredText: () => 'SUBH WhatsApp incoming messages flowing normally again'
  }).catch(() => ({ alertSent: false }));
  // LIVE INCIDENT (2026-12), direct instruction, health-alerts overhaul -
  // gateway decryption failures are now a fully independent check/alert
  // (updateCheckAlertState below, gateway-side/owner+IT, its own 3+/hour
  // or 10+min threshold) - deliberately NEVER added to `failures`/
  // `isFailing` below, so it never feeds the legacy combined alert.
  const decryptionAlert = await updateCheckAlertState('gateway-decryption', gatewayDecryption, {
    label: 'WhatsApp gateway decryption failures', side: 'both',
    downText: (r) => '⚠️ SUBH WhatsApp gateway decryption failures: ' + r.error + '. Gateway issue — inform IT.',
    recoveredText: () => 'SUBH WhatsApp gateway decryption failures cleared'
  }).catch(() => ({ alertSent: false }));
  // Health-alerts overhaul (2026-12), commit 5, direct instruction - "plus
  // gateway... events-not-delivered." Gateway-side (side:'both'), same
  // independent-engine treatment as gateway-decryption just above -
  // deliberately never added to `failures` either, for the same reason.
  const eventsPollAlert = await updateCheckAlertState('gateway-events-poll', gatewayEventsPoll, {
    label: 'WhatsApp gateway events not delivered', side: 'both',
    downText: (r) => '⚠️ SUBH WhatsApp gateway events not delivered: ' + r.error + '. Gateway issue — inform IT.',
    recoveredText: () => 'SUBH WhatsApp gateway events poll recovered'
  }).catch(() => ({ alertSent: false }));
  // Health-alerts overhaul (2026-12), commit 4, direct instruction - these
  // 8 checks are "our-side" problems (our software/data store/processing,
  // never the WhatsApp gateway itself), so they must alert ONLY the owner,
  // never IT. They used to be pooled into ONE shared debounce/alert below
  // (the legacy combined "SUBH health check failed" message, which always
  // included IT - see resolveAlertRecipients's own comment) - each now has
  // its OWN independent incident/alert lifecycle on the same engine
  // gateway-decryption above already uses (its own sustained threshold,
  // its own re-alert interval, its own entry in the Alerts history log),
  // never sharing debounce state with any other check. The legacy
  // combined alert below (`failures`/`isFailing`) still computes
  // `failures` and still drives the Action-needed card exactly as before
  // (that's dashboard VISIBILITY, a different concern from alert
  // ROUTING) - only the actual WhatsApp+email SEND for these 8 is
  // retired, since each now has its own correctly-routed send instead.
  const kvAlert = await updateCheckAlertState('kv', kv, {
    label: 'Data store (subh-store/KV) unreachable', side: 'owner',
    downText: (r) => '⚠️ SUBH data store (subh-store/KV) unreachable: ' + r.error,
    recoveredText: () => 'SUBH data store (subh-store/KV) reachable again'
  }).catch(() => ({ alertSent: false }));
  const replyPipelineAlert = await updateCheckAlertState('reply-pipeline', replyPipeline, {
    label: 'Reply pipeline stuck', side: 'owner',
    downText: (r) => '⚠️ SUBH reply pipeline stuck: ' + r.error,
    recoveredText: () => 'SUBH reply pipeline no longer stuck'
  }).catch(() => ({ alertSent: false }));
  const schedulerAlert = await updateCheckAlertState('scheduler-heartbeat', schedulerHeartbeat, {
    label: 'WhatsApp poll loop appears stopped', side: 'owner',
    downText: (r) => '⚠️ SUBH WhatsApp poll loop appears stopped: ' + r.error,
    recoveredText: () => 'SUBH WhatsApp poll loop is advancing again'
  }).catch(() => ({ alertSent: false }));
  const sendFlushAlert = await updateCheckAlertState('send-flush-heartbeat', sendFlushHeartbeat, {
    label: 'WhatsApp fast send/delivery/events-poll tick appears stopped', side: 'owner',
    downText: (r) => '⚠️ SUBH WhatsApp fast send/delivery/events-poll tick appears stopped: ' + r.error,
    recoveredText: () => 'SUBH WhatsApp fast send/delivery/events-poll tick is advancing again'
  }).catch(() => ({ alertSent: false }));
  const failedSendsAlert = await updateCheckAlertState('failed-sends', failedSends, {
    label: 'WhatsApp send failures', side: 'owner',
    downText: (r) => '⚠️ SUBH WhatsApp send failures: ' + r.error,
    recoveredText: () => 'SUBH WhatsApp send failures cleared'
  }).catch(() => ({ alertSent: false }));
  const kvLatencyAlert = await updateCheckAlertState('kv-latency', kvLatency, {
    label: 'KV latency', side: 'owner',
    downText: (r) => '⚠️ SUBH ' + r.error,
    recoveredText: () => 'SUBH KV latency back to normal'
  }).catch(() => ({ alertSent: false }));
  const eventLoopLagAlert = await updateCheckAlertState('event-loop-lag', eventLoopLag, {
    label: 'Event-loop lag', side: 'owner',
    downText: (r) => '⚠️ SUBH ' + r.error,
    recoveredText: () => 'SUBH event-loop lag back to normal'
  }).catch(() => ({ alertSent: false }));
  const aiFallbackAlert = await updateCheckAlertState('ai-fallback-streak', aiFallbackStreak, {
    label: 'AI reply failures', side: 'owner',
    downText: (r) => '⚠️ SUBH ' + r.error,
    recoveredText: () => 'SUBH AI replies generating normally again'
  }).catch(() => ({ alertSent: false }));
  const failures = [];
  if (!kv.ok) failures.push('Data store (subh-store/KV) unreachable: ' + kv.error);
  if (!replyPipeline.ok) failures.push('Reply pipeline stuck: ' + replyPipeline.error);
  if (!schedulerHeartbeat.ok) failures.push('WhatsApp poll loop appears stopped: ' + schedulerHeartbeat.error);
  if (!sendFlushHeartbeat.ok) failures.push('WhatsApp fast send/delivery/events-poll tick appears stopped: ' + sendFlushHeartbeat.error);
  if (!failedSends.ok) failures.push('WhatsApp send failures: ' + failedSends.error);
  if (!kvLatency.ok) failures.push(kvLatency.error);
  if (!eventLoopLag.ok) failures.push(eventLoopLag.error);
  if (!aiFallbackStreak.ok) failures.push(aiFallbackStreak.error);
  if (!gatewayV1Session.ok) failures.push(gatewayV1Session.error);
  latestIncomingPipelineChecks = { schedulerHeartbeat, replyPipeline, gatewayV1Session, ts: Date.now() };
  const isFailing = failures.length > 0;
  const now = Date.now();
  const debounce = await getAlertDebounceState();

  // HARDENING (2026-11-25, direct instruction) - "Alerts only for real,
  // persistent problems; each problem once (KV debounce)." ROOT CAUSE: a
  // borderline/noisy metric (KV p95 sitting right at its threshold is the
  // reported example) can flap ok/bad from one 2-minute tick to the next;
  // the old logic cleared wasFailingLastTick the INSTANT a single tick
  // came back healthy, so the very next bad tick read !wasFailingLastTick
  // as true and re-sent immediately - completely bypassing
  // RE_ALERT_INTERVAL_MS. Requiring RECOVERY_CONFIRM_TICKS CONSECUTIVE
  // healthy ticks before actually clearing the alert/resetting
  // wasFailingLastTick (same "require several in a row" discipline this
  // file already uses for the gateway session check) means a flapping
  // metric is correctly treated as ONE ongoing problem, not a repeating
  // series of new ones - a genuine, sustained recovery still clears
  // normally, just a couple of ticks later.
  const RECOVERY_CONFIRM_TICKS = 2;
  if (isFailing) {
    debounce.consecutiveHealthyTicks = 0;
  } else {
    debounce.consecutiveHealthyTicks = (debounce.consecutiveHealthyTicks || 0) + 1;
  }
  const trulyRecovered = !isFailing && debounce.consecutiveHealthyTicks >= RECOVERY_CONFIRM_TICKS;

  // HARDENING (2026-11-25, direct instruction) - "when a problem is
  // detected... for more than 5 minutes, send once." A brand new incident
  // starts counting from here (isFailing, but wasFailingLastTick was
  // still false going into this tick - the same "just started" signal
  // the flap-fix above already establishes) - the alert itself waits out
  // PERSIST_BEFORE_ALERT_MS before ever sending, though the Action-needed
  // card below is unaffected and still shows immediately (useful for
  // anyone checking the health page directly, long before the alert
  // channel fires). A genuinely NEW incident after a confirmed recovery
  // gets its OWN fresh 5-minute wait, never inheriting an old timer.
  const justStartedNewIncident = isFailing && !debounce.wasFailingLastTick;
  if (justStartedNewIncident) {
    debounce.failingSince = now;
    debounce.alertSentForIncident = false;
  }
  const persistedMs = isFailing ? (now - (debounce.failingSince || now)) : 0;

  if (isFailing) {
    // Best-effort - may itself fail to write if KV specifically is the
    // problem, which is fine: the alert below is the channel that
    // doesn't depend on it.
    try {
      const whatsappAssistant = require('./whatsappAssistant');
      await withTimeout(whatsappAssistant.setSystemHealthAlert({ failures }), HEALTH_CHECK_TIMEOUT_MS);
    } catch (err) { /* best effort */ }
  } else if (trulyRecovered && debounce.wasFailingLastTick) {
    try {
      const whatsappAssistant = require('./whatsappAssistant');
      await withTimeout(whatsappAssistant.clearSystemHealthAlert(), HEALTH_CHECK_TIMEOUT_MS);
    } catch (err) { /* best effort */ }
    // Health-alerts overhaul (2026-12), commit 4 - the legacy combined
    // "Recovered" message is retired along with its combined "down"
    // message above (see the long comment before kvAlert) - each of the 8
    // migrated checks sends its OWN recovered message via
    // updateCheckAlertState instead, independently of this debounce,
    // which now only clears the Action-needed card's timing.
    debounce.alertSentForIncident = false;
  }

  // Health-alerts overhaul (2026-12), commit 4 - the legacy combined
  // WhatsApp+email SEND is retired (see the long comment above, before
  // kvAlert): `failures`/`isFailing`/this debounce still drive the
  // Action-needed card's timing exactly as before, but no longer send
  // anything themselves - `alertSent` below is now the OR of every
  // individual check's own send this tick (the 7 newly-migrated checks
  // plus gateway-decryption and gateway-events-poll, which already use
  // this engine) - a meaningful "did anything actually alert this tick"
  // signal, just computed from 9 independent sends instead of 1 combined
  // one.
  if (isFailing) debounce.wasFailingLastTick = true;
  else if (trulyRecovered) debounce.wasFailingLastTick = false;
  const alertSent = [kvAlert, replyPipelineAlert, schedulerAlert, sendFlushAlert, failedSendsAlert, kvLatencyAlert, eventLoopLagAlert, aiFallbackAlert, decryptionAlert, eventsPollAlert].some((a) => a && a.alertSent);
  // UI fix (2026-12), direct instruction, item 4 - the gateway-only pill
  // debounce/alert track, updated on the SAME tick/data this function
  // already computed (never a second gateway call of its own).
  // suppressAlert is no longer needed (commit 4) - the legacy combined
  // alert this used to guard against double-sending with is gone, and no
  // other channel ever reports on gatewayV1Session specifically, so this
  // pill's own alert never overlaps with anything else now. lastIncomingAt
  // (commit 5) - replyPipeline already computed this; threaded through so
  // the gateway-down alert text can name "Last message received <time>"
  // without a second feed read of its own.
  await updateGatewayPillState(gatewayV1Session, { lastIncomingAt: replyPipeline.lastIncomingAt }).catch(() => {});
  await setAlertDebounceState(debounce);

  return { ok: !isFailing, failures, kv, replyPipeline, schedulerHeartbeat, sendFlushHeartbeat, failedSends, kvLatency, eventLoopLag, aiFallbackStreak, gatewayV1Session, gatewayDecryption, gatewayEventsPoll, alertSent };
}

module.exports = {
  runHealthCheck, checkKv, checkReplyPipeline, checkSchedulerHeartbeat, checkSendFlushHeartbeat, checkFailedSends,
  checkKvLatency, checkEventLoopLag, checkAiFallbackStreak, checkGatewayV1Session, getLatestGatewayV1Session, pushGatewayStatusFromWebhook, checkIncomingMessageFlow, getLatestFlowHealthCheck, __setLatestFlowHealthCheckForTest, getIncomingPipelineStatus, startMetricsLog, getLatestMetrics, recordKvLatency, kvLatencyP95Ms,
  getAlertDebounceState, setAlertDebounceState,
  isGatewayConsecutivelyBad,
  getGatewayPillStatus, getGatewayPillDebounceState, setGatewayPillDebounceState, updateGatewayPillState, persistBeforeAlertMs,
  checkGatewayDecryptionFailures, checkGatewayEventsPoll, getCheckDebounceState, setCheckDebounceState, updateCheckAlertState, listHealthAlertsHistory
};
