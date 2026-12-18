// Polls SUBH's WhatsApp assistant (src/aiAssistant/whatsappAssistant.js)
// every WHATSAPP_POLL_INTERVAL_SECONDS (default 60s, configurable - was a
// randomized 3-5 minutes; at a fixed 60s base the old "avoid several
// instances hitting the gateway at the exact same moment" jitter isn't
// worth the complexity any more). Opt-in, same convention as
// dailySnapshotScheduler.js: starts only when WHATSAPP_ASSISTANT_SCHEDULER=1,
// so running the app locally or in a fresh environment never starts
// reading real WhatsApp messages by accident.
const { execSync } = require('child_process');
const { Redis } = require('@upstash/redis');
const whatsappAssistant = require('./aiAssistant/whatsappAssistant');
const documentRequests = require('./aiAssistant/documentRequests');
const reminderService = require('./aiAssistant/reminderService');
const automationService = require('./aiAssistant/automationService');
const workflowService = require('./aiAssistant/workflowService');
const aiUsageLog = require('./aiAssistant/aiUsageLog');
const fullStoreBackupService = require('./aiAssistant/fullStoreBackupService');
const apPilotSqlBackupService = require('./attendancePayroll/apPilotSqlBackupService');
const apSqlClient = require('./attendancePayroll/sql/apSqlClient');
const apDailyAttendanceRecomputeService = require('./attendancePayroll/sql/apDailyAttendanceRecomputeService');
const apCompOffNightlyGenerateService = require('./attendancePayroll/sql/apCompOffNightlyGenerateService');
const punchTimingSummaryService = require('./attendancePayroll/punchTimingSummaryService');
// AttendX Web Push PWA (2026-12, feature/push-notifications) - daily
// 10:30 AM IST team-summary scheduler, own separate module.
const apPushService = require('./attendancePayroll/pushService');
const settingsHealthCheck = require('./aiAssistant/settingsHealthCheck');
const togetherWeCanService = require('./aiAssistant/togetherWeCanService');
const systemHealthMonitor = require('./aiAssistant/systemHealthMonitor');
const redisHealth = require('./redisHealth');
const attendanceRequestService = require('./aiAssistant/attendanceRequestService');

// Lowered 60 -> 15 after a real live incident: a reply that should have
// gone out within ~60s took minutes, partly because the base poll
// interval itself was too slow for a target this tight. Lowered again,
// 15 -> 5, for the reply-latency request's own 30s total budget (poll 5s
// + burst 7-8s + human delay 2-4s + generation) - still configurable via
// the env var for anyone who needs to go gentler on the gateway.
const DEFAULT_POLL_INTERVAL_SECONDS = 5;
function pollIntervalMs() {
  const configured = Number(process.env.WHATSAPP_POLL_INTERVAL_SECONDS);
  const seconds = configured > 0 ? configured : DEFAULT_POLL_INTERVAL_SECONDS;
  return seconds * 1000;
}

// HARDENING (2026-11-24), direct instruction, point 4 (single active
// instance) - a KV lease so only one real process ever runs the poller/
// send-flush/maintenance/health-check work against the same data,
// protecting against an accidental second copy (a lingering old deploy, a
// local dev server pointed at production .env, a redeploy overlap window)
// double-processing the same messages/reports. A lightweight, PRACTICAL
// lease (NX-acquire + TTL, renewed well before expiry) - not a textbook-
// perfect distributed lock (this REST client has no Lua scripting to make
// "check-then-renew" fully atomic), but more than sufficient for this
// failure mode: the narrow get-then-set race on renewal only matters if a
// process stalls for longer than the TTL itself between ticks, which is
// itself already a sign something is badly wrong.
let leaseRedisClient;
let leaseRedisClientChecked = false;
function getLeaseRedisClient() {
  if (leaseRedisClientChecked) return leaseRedisClient;
  leaseRedisClientChecked = true;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  leaseRedisClient = url && token ? new Redis({ url, token }) : null;
  return leaseRedisClient;
}
const SCHEDULER_LEASE_KEY = 'wa-scheduler-lease';
const SCHEDULER_LEASE_TTL_SECONDS = 30;
const SCHEDULER_LEASE_RENEW_MS = 10 * 1000; // well under the TTL - several retries before it could ever expire out from under an alive, healthy process
const SCHEDULER_INSTANCE_ID = process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
async function tryAcquireOrRenewSchedulerLease() {
  const redis = getLeaseRedisClient();
  // No KV configured at all - fails OPEN (same posture as every other
  // Redis-health check in this app): this protection simply doesn't apply
  // without a shared store to coordinate through, and that's a config
  // problem for someone else to fix, not a reason to stop a genuinely
  // single, healthy process from working.
  if (!redis) return true;
  try {
    const acquired = await redis.set(SCHEDULER_LEASE_KEY, SCHEDULER_INSTANCE_ID, { nx: true, ex: SCHEDULER_LEASE_TTL_SECONDS });
    if (acquired) return true;
    const current = await redis.get(SCHEDULER_LEASE_KEY);
    if (current === SCHEDULER_INSTANCE_ID) {
      await redis.set(SCHEDULER_LEASE_KEY, SCHEDULER_INSTANCE_ID, { ex: SCHEDULER_LEASE_TTL_SECONDS });
      return true;
    }
    return false;
  } catch (err) {
    return true; // a Redis hiccup checking the lease must never itself stop a healthy process from working
  }
}
async function releaseSchedulerLeaseIfHeld() {
  const redis = getLeaseRedisClient();
  if (!redis) return;
  try {
    const current = await redis.get(SCHEDULER_LEASE_KEY);
    if (current === SCHEDULER_INSTANCE_ID) await redis.del(SCHEDULER_LEASE_KEY);
  } catch (err) { /* best effort - the TTL alone still protects correctness even if this release fails */ }
}

// Best-effort, computed once at startup (not per tick - this would mean
// spawning a subprocess every 60s for no reason). Found necessary live:
// a real deploy whose web requests responded normally while the
// scheduler showed zero signs of running for 10+ minutes, with no server
// log access to see why - this heartbeat's whole point is to answer
// "did the live process even start the scheduler, and which commit" from
// outside the process, via Redis alone.
// CRASH LOOP (2026-11-23), direct instruction - "show the deployed
// commit on the card instead of unknown." Confirmed live: neither
// `git rev-parse` (no .git shipped with the build) nor any of the
// platform-guess env vars below actually resolve on Alcove Deploy today.
// Added a THIRD fallback - reading .git/HEAD directly off disk - in case
// a future build ships the .git directory without the git binary itself
// (execSync would still fail there, but this would not). If every
// fallback still comes up empty, the real fix is on the deploy side: set
// one of the env vars below (simplest: COMMIT_SHA) from the build's own
// commit, e.g. `--build-arg COMMIT_SHA=$(git rev-parse HEAD)` plus
// `ENV COMMIT_SHA=$COMMIT_SHA` in the Dockerfile. Either way 'unknown' is
// still safe - the heartbeat's own TIMESTAMP alone already proves
// liveness regardless of whether a commit id resolves.
function getCommitIdFromGitDir() {
  try {
    const fs = require('fs');
    const path = require('path');
    const gitDir = path.join(__dirname, '..', '.git');
    const headRaw = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    const refMatch = headRaw.match(/^ref:\s*(.+)$/);
    const sha = refMatch
      ? fs.readFileSync(path.join(gitDir, refMatch[1]), 'utf8').trim()
      : headRaw;
    return sha ? sha.slice(0, 7) : null;
  } catch (err) {
    return null;
  }
}
function getCommitId() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch (err) {
    return getCommitIdFromGitDir() ||
      process.env.GIT_COMMIT || process.env.SOURCE_VERSION || process.env.RENDER_GIT_COMMIT ||
      process.env.VERCEL_GIT_COMMIT_SHA || process.env.HEROKU_SLUG_COMMIT ||
      process.env.COMMIT_SHA || process.env.COMMIT_ID || process.env.DEPLOY_COMMIT ||
      process.env.BUILD_COMMIT || 'unknown';
  }
}
const HEARTBEAT_LOG_EVERY_N_TICKS = 10;
// Heartbeat/gateway-status SUCCESS writes - at most once a minute (usage-
// reduction pass: these two redis.set calls EVERY 15s tick, forever, cost
// 2 writes * 4/min * 1440 min/day = ~11,500 Redis commands/day on their
// own, every day, with or without any real WhatsApp traffic - a real
// contributor to the quota exhaustion this was found during). A FAILURE
// is always recorded immediately regardless (never throttle surfacing a
// real problem) - only the routine "still fine" writes are batched down
// to roughly once a minute at the current 15s poll interval.
const HEARTBEAT_WRITE_EVERY_N_TICKS = 4;

// Auto-reply now needs only a 2-4s random delay BEFORE sending (reply-
// latency request), much finer-grained than the poll cadence above - a
// THIRD, independent tick (SEND_FLUSH_MS, separate from both the poll
// above and the heavier maintenance tick below) just flushes whatever's
// come due since the last check; it never re-decides anything (decision
// happens once, in pollOnce itself). This one has to be fast - a 2-4s
// delay flushed on a slow tick would mean the tick's own granularity
// dominates the whole budget - but it's also cheap (one Redis ZRANGE by
// score, nothing else) so running it often costs nothing like the
// heavier tick below would.
// Env-override seam (2026-11-23, same convention as
// WHATSAPP_POLL_INTERVAL_SECONDS/WHATSAPP_POLL_ONCE_TIMEOUT_MS just
// above) - unset in every real environment (always the real 2000ms),
// overridable only so a test can prove something on THIS tick actually
// ran without a real 2s+ wait.
function sendFlushMs() {
  const o = Number(process.env.WHATSAPP_SEND_FLUSH_MS);
  return Number.isFinite(o) && o > 0 ? o : 2 * 1000;
}
// The heavier maintenance work (reminder sync, document retention sweep,
// daily-summary check, WhatsApp-reminder send) stays on its own slower
// tick - widened 10s -> 30s in an earlier usage-reduction pass since this
// workload runs its full logic every single time regardless of whether
// anything changed (10s meant ~8,640 full passes/day; 30s cuts that to
// ~2,880) - none of it is reply-latency-sensitive, so splitting the fast
// auto-send flush out above (instead of just lowering this whole tick)
// keeps that same cost saving intact.
const AUTOSEND_FLUSH_MS = 30 * 1000;
// LIVE INCIDENT FOLLOW-UP (2026-11, direct instruction) - KV/gateway/
// reply-pipeline health check, its own independent 2-minute tick (see
// systemHealthMonitor.js's own comment for why this exists and why it
// alerts over WhatsApp+email rather than only the usual KV-backed
// mechanisms).
const HEALTH_CHECK_MS = 2 * 60 * 1000;

// LIVE INCIDENT FOLLOW-UP (2026-11, direct instruction - "SUBH stopped
// receiving WhatsApp messages") - the `polling` overlap guard above only
// gets reset to `false` AFTER `pollOnce()` resolves or rejects; if
// `pollOnce()` itself ever genuinely HANGS (an await that never settles,
// not merely a slow one), `polling` stays `true` forever and every later
// tick just reschedules without ever doing real work again - the loop
// LOOKS alive (the recursive setTimer chain keeps firing) while silently
// never polling again, which reads exactly like "SUBH stopped replying"
// from the outside, with zero trace in wa-scheduler-last-error (it's
// never reached). Same outer-breaker pattern whatsappService.js's own
// enqueueSend already uses for a single send - comfortably above any
// legitimate pollOnce duration (feed fetch + N AI decisions in the worst
// case a burst of due messages all flush in one tick), but still finite,
// so a genuine hang can never freeze the loop permanently. Test-only
// override seam, same convention as WHATSAPP_SEND_QUEUE_TASK_TIMEOUT_MS.
function pollOnceTimeoutMs() {
  const override = Number(process.env.WHATSAPP_POLL_ONCE_TIMEOUT_MS);
  return Number.isFinite(override) && override > 0 ? override : 120000;
}
// LIVE INCIDENT (2026-11-23, direct instruction) - same breaker shape as
// pollOnce's own above, sized for the new gateway's /events backup poll
// specifically: its own underlying Redis calls (the cursor read/write)
// had no timeout of their own, so a single stuck KV round trip there
// could freeze this ENTIRE fast tick forever (sendingFlush would never
// reset to false, silently stopping processDueAutoSends/
// processDueDeliveryChecks/checkReplyLatencyWatchdog on this tick too,
// not just pollEvents itself).
function pollEventsTimeoutMs() {
  const override = Number(process.env.WA_V1_POLL_EVENTS_TIMEOUT_MS);
  return Number.isFinite(override) && override > 0 ? override : 10000;
}
function withPollEventsTimeout(promise) {
  const timeoutMs = pollEventsTimeoutMs();
  promise.catch(() => {});
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('pollEvents exceeded ' + timeoutMs + 'ms - safety breaker fired')), timeoutMs);
      if (timer.unref) timer.unref();
    })
  ]);
}
function withPollOnceTimeout(promise) {
  const timeoutMs = pollOnceTimeoutMs();
  // Abandoning `promise` in the background (once the race below settles
  // via the timeout) must never create an unhandled-rejection crash if
  // it eventually rejects on its own, well after this tick has already
  // moved on - this silent catch is attached to the REAL promise
  // directly (never to the race itself, which still rejects normally for
  // the timeout case below).
  promise.catch(() => {});
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('pollOnce exceeded ' + timeoutMs + 'ms - safety breaker fired')), timeoutMs);
      if (timer.unref) timer.unref(); // never keeps the process alive on its own
    })
  ]);
}

// LIVE INCIDENT (2026-11, direct instruction) - "every scheduled job...
// runs reliably and independently, with timeouts and no overlap - one
// stuck job must never block the others." The maintenance tick (19 jobs
// now, grown from the original ~13) already had a TICK-level overlap
// guard (maintenanceTicking below) but NO per-job timeout at all - a
// genuinely hung job (a slow/stuck Gmail search, Drive upload, or
// external Together We Can call, none of them reply-latency-sensitive
// but all real network calls with no timeout of their own) would never
// let `runMaintenanceTick`'s own sequential await chain reach anything
// AFTER it - exactly the same "silently dead forever" failure mode
// withPollOnceTimeout above already protects the main poll from, just
// never applied to this tick's own jobs. Each job gets its own timeout
// (abandoning - never cancelling, Node can't truly cancel an in-flight
// async call - the real promise in the background on a timeout, same
// convention as withPollOnceTimeout) and the SAME 2x-capped backoff
// philosophy the main poll's own consecutiveErrors/backoffMultiplier
// already uses, keyed per job name so one failing job backing off never
// affects any other job's own schedule. Heartbeat state (last run start/
// end/duration/error) is exposed via getJobHeartbeats() for the System
// health card (point 4 - "show each job's last successful run") - in-
// memory only, same "resets on restart, that's fine" posture as every
// other diagnostic in this app.
const JOB_DEFAULT_TIMEOUT_MS = 60 * 1000;
const jobHeartbeats = new Map();
function getJobHeartbeats() {
  return Array.from(jobHeartbeats.entries()).map(([name, h]) => Object.assign({ name }, h));
}
async function runMaintenanceJob(log, name, fn, { timeoutMs } = {}) {
  const effectiveTimeoutMs = timeoutMs || JOB_DEFAULT_TIMEOUT_MS;
  const existing = jobHeartbeats.get(name) || { consecutiveFailures: 0, lastSuccessAt: null };
  const now = Date.now();
  if (existing.backoffUntil && now < existing.backoffUntil) return null; // still backing off this one job - every other job on this tick is unaffected
  const startedAt = Date.now();
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(name + ' exceeded ' + effectiveTimeoutMs + 'ms - safety breaker fired')), effectiveTimeoutMs);
    if (timer.unref) timer.unref();
  });
  const jobPromise = Promise.resolve().then(fn);
  jobPromise.catch(() => {}); // never an unhandled rejection if it resolves late, after the timeout already won the race below
  try {
    const result = await Promise.race([jobPromise, timeoutPromise]);
    clearTimeout(timer);
    const endedAt = Date.now();
    jobHeartbeats.set(name, { lastStartAt: startedAt, lastEndAt: endedAt, lastDurationMs: endedAt - startedAt, lastError: null, lastSuccessAt: endedAt, consecutiveFailures: 0, backoffUntil: null });
    return result;
  } catch (err) {
    clearTimeout(timer);
    const endedAt = Date.now();
    const failures = (existing.consecutiveFailures || 0) + 1;
    const backoffMultiplier = Math.min(2 ** failures, 2);
    const backoffUntil = endedAt + AUTOSEND_FLUSH_MS * backoffMultiplier;
    jobHeartbeats.set(name, { lastStartAt: startedAt, lastEndAt: endedAt, lastDurationMs: endedAt - startedAt, lastError: err.message, lastSuccessAt: existing.lastSuccessAt || null, consecutiveFailures: failures, backoffUntil });
    log.error('[whatsapp-assistant] ' + name + ' failed: ' + err.message);
    return null;
  }
}

// Separate lanes (2026-11, direct instruction) - "did the 4 slow jobs move
// to their own separate lanes as I approved?" runMaintenanceJob's own
// per-job timeout already stops a hung slow job from hanging forever, but
// AWAITING it still blocked every job after it in the tick for up to that
// job's own timeout (5 minutes, for the backup check) - unacceptable for a
// 30s tick whose whole point is fast, frequent jobs. These 4 (mail-reply/
// Gmail check, inbox-log Drive archive, daily backup, Together We Can
// sync) are fired WITHOUT awaiting them, so the rest of the tick's fast
// jobs proceed immediately regardless of how long the slow one takes.
// `jobInFlight` is the overlap guard a plain fire-and-forget would be
// missing: runMaintenanceJob's own backoffUntil only applies once a run
// has already finished, so without this, a job still running past the
// next 30s tick would get started a SECOND time concurrently. The result-
// dependent log line each of these jobs used to print right after its
// `await` now runs inside `onResult`, once the backgrounded run settles.
const jobInFlight = new Set();
function runMaintenanceJobBackground(log, name, fn, opts, onResult) {
  if (jobInFlight.has(name)) return; // previous run of this SAME job still in flight - skip this tick, never double-started
  jobInFlight.add(name);
  runMaintenanceJob(log, name, fn, opts)
    .then((result) => {
      jobInFlight.delete(name);
      if (onResult) onResult(result);
    })
    .catch((err) => {
      // runMaintenanceJob itself never rejects (it catches internally) -
      // this is belt-and-suspenders only, same posture as jobPromise.catch
      // above, so a logic error in onResult can never leave the lane stuck.
      jobInFlight.delete(name);
      log.error('[whatsapp-assistant] ' + name + ' background lane error: ' + err.message);
    });
}

function start({ setTimer = setTimeout, setInterval: setIntervalFn = setInterval, log = console } = {}) {
  if (process.env.WHATSAPP_ASSISTANT_SCHEDULER !== '1') {
    // Exact value (not just "it's off") - found necessary live after a
    // real deploy where the scheduler never ran and there was no way to
    // tell, from outside the process, whether the env var was missing,
    // empty, or set to the wrong string (e.g. "true" instead of "1").
    const raw = process.env.WHATSAPP_ASSISTANT_SCHEDULER;
    const reason = 'WHATSAPP_ASSISTANT_SCHEDULER is not the string "1" (current value: ' +
      (raw === undefined ? 'unset' : JSON.stringify(raw)) + ')';
    log.log('[whatsapp-assistant] scheduler NOT started: ' + reason);
    return null;
  }

  // Settings health check, once at startup (PART B item 4, 2026-11,
  // direct instruction - "health check after deploy") - a deploy IS a
  // process restart, so this is the practical "after deploy" hook this
  // app actually has (no real deploy-hook mechanism exists, see
  // CLAUDE.md's Deployment section). Fire-and-forget, never blocks the
  // scheduler from starting on a slow/failed check.
  settingsHealthCheck.runSettingsHealthCheck().catch((err) => {
    log.error('[whatsapp-assistant] startup settings health check failed: ' + err.message);
  });

  // LIVE INCIDENT (2026-11), direct instruction, point 2 - one-time,
  // idempotent backfill of the incremental per-conversation summary
  // index (see WA_CONVO_SUMMARY_KEY's own comment in whatsappAssistant.js)
  // from whatever the existing inbox log already holds. Guarded by its
  // own durable flag, so this is a genuine no-op on every normal restart
  // after the first one - fire-and-forget, never blocks the scheduler
  // from starting.
  whatsappAssistant.backfillConvoSummaryIndexIfNeeded().then((result) => {
    if (result && !result.skipped) log.log('[whatsapp-assistant] conversation summary index backfilled: ' + JSON.stringify(result));
  }).catch((err) => log.error('[whatsapp-assistant] conversation summary index backfill failed: ' + err.message));

  // LIVE INCIDENT (2026-11), direct instruction, point 2(c) - "mask the
  // existing one too" - a one-time, idempotent, self-healing cleanup of
  // any password/OTP/card-number text already stored in unclearTexts
  // before this fix existed. Same fire-and-forget startup pattern as the
  // backfill right above.
  whatsappAssistant.maskExistingUnclearTextsIfNeeded().then((result) => {
    if (result && !result.skipped) log.log('[whatsapp-assistant] existing unclear-reply texts masked: ' + JSON.stringify(result));
  }).catch((err) => log.error('[whatsapp-assistant] existing unclear-reply text masking failed: ' + err.message));

  // New WhatsApp gateway (2026-11, direct instruction) - self-register our
  // v1 webhook on every start. A true no-op today (isNewGatewayEnabled()
  // is false everywhere real), and idempotent once it isn't (checks the
  // gateway's own webhook list first, never creates a duplicate).
  require('./whatsappGatewayV1Receive').registerWebhookIfNeeded().then((result) => {
    if (result && result.ok) log.log('[whatsapp-gateway-v1] webhook ' + (result.alreadyRegistered ? 'already registered' : 'registered') + ': ' + result.webhookUrl);
    else if (result && !result.skipped) log.error('[whatsapp-gateway-v1] webhook registration failed: ' + result.reason);
  }).catch((err) => log.error('[whatsapp-gateway-v1] webhook registration failed: ' + err.message));

  const commitId = getCommitId();

  // LIVE INCIDENT (2026-11, direct instruction) - "log a startup line with
  // time + reason, count restarts per day, show last start time on the
  // System health card." Also hooks process-level exit diagnostics
  // (crash/signal) so the NEXT start can report what likely killed the
  // last one - the one piece of "why" a fresh process has no memory of
  // on its own.
  whatsappAssistant.installProcessExitDiagnostics(log);
  whatsappAssistant.recordProcessStart(commitId).then((info) => {
    const prevReason = info && info.previousShutdownReason;
    log.log('[whatsapp-assistant] PROCESS START at ' + new Date().toISOString() + ', commit ' + commitId +
      (info ? ', start #' + info.startsToday + ' today' : '') +
      (prevReason ? ' (previous process ended: ' + prevReason + ')' : ''));
  }).catch((err) => log.error('[whatsapp-assistant] recordProcessStart failed: ' + err.message));

  let consecutiveErrors = 0;
  let tickCount = 0;
  // Belt-and-suspenders overlap guard - the recursive setTimer pattern
  // below already can't overlap by construction (the NEXT tick is only
  // ever scheduled after THIS one's await, success or failure, fully
  // finishes - never a plain setInterval, which would risk exactly that
  // if a poll ran long), but this flag makes that guarantee explicit and
  // keeps it true even if the scheduling pattern here ever changes.
  let polling = false;

  // HARDENING (2026-11-24), point 4 - pessimistic until the FIRST real
  // acquisition attempt resolves (a Redis round-trip, well under this
  // tick's own 5s-default interval) - better to skip a tick or two at
  // startup than to optimistically let two processes both work before
  // either has actually confirmed it holds the lease.
  let leaseHeld = false;
  let shuttingDown = false;
  async function renewSchedulerLease() {
    leaseHeld = await tryAcquireOrRenewSchedulerLease();
  }
  // Kicked off immediately, but explicitly AWAITED by tick #1 only (below)
  // rather than left as a bare race against the timer - guarantees the
  // very FIRST tick's leaseHeld read can never lose a race against this
  // same initial check under heavy system load (a bare boolean read here
  // would otherwise occasionally see the still-default `false` before this
  // resolves, even though the real acquisition itself is near-instant).
  // Every tick after #1 just reads the by-then-settled, periodically
  // refreshed flag - no further await needed anywhere else.
  const initialLeaseCheck = renewSchedulerLease().catch(() => {});
  const leaseRenewInterval = setIntervalFn(() => { if (!shuttingDown) renewSchedulerLease().catch(() => {}); }, SCHEDULER_LEASE_RENEW_MS);

  const tick = async () => {
    if (shuttingDown) return;
    if (polling) { setTimer(tick, pollIntervalMs()); return; }
    polling = true;
    tickCount++;
    if (tickCount === 1) await initialLeaseCheck;
    if (!leaseHeld) {
      polling = false;
      if (tickCount % HEARTBEAT_LOG_EVERY_N_TICKS === 0) log.log('[whatsapp-assistant] standby - another instance holds the scheduler lease (tick ' + tickCount + ')');
      if (!shuttingDown) setTimer(tick, pollIntervalMs());
      return;
    }
    // Routine "still fine" writes (heartbeat, poll/gateway-status cleared-
    // to-null) are batched to roughly once a minute - see
    // HEARTBEAT_WRITE_EVERY_N_TICKS's own comment. Tick 1 always writes
    // immediately (so a fresh deploy's first proof-of-life isn't delayed
    // up to a minute) - a real FAILURE below always writes immediately
    // regardless of this flag, every tick.
    const writeRoutineStatus = tickCount === 1 || tickCount % HEARTBEAT_WRITE_EVERY_N_TICKS === 0;
    try {
      // withPollOnceTimeout: see its own comment above - guarantees this
      // tick (and therefore `polling`/the whole recursive chain) always
      // moves on, even if pollOnce() itself never settles. The real
      // pollOnce() call is left running in the background on a timeout
      // (Node has no way to truly cancel an in-flight async function from
      // out here, same as enqueueSend's own documented limitation) - if
      // it eventually does resolve, its result is simply never awaited
      // by anything, which is safe: nothing here depends on that.
      const result = await withPollOnceTimeout(whatsappAssistant.pollOnce());
      consecutiveErrors = 0;
      log.log('[whatsapp-assistant] poll (tick ' + tickCount + '): ' + JSON.stringify(result));
      if (writeRoutineStatus) await whatsappAssistant.recordSchedulerError('poll', null).catch(() => {});
    } catch (err) {
      consecutiveErrors++;
      log.error('[whatsapp-assistant] poll failed (tick ' + tickCount + '): ' + err.message);
      await whatsappAssistant.recordSchedulerError('poll', err.message).catch(() => {});
    }
    // Separate try/catch, own try block entirely - a connection-status
    // check failing (or the gateway being disconnected, which is not an
    // error here, just a status value) must never affect the message
    // poll's own backoff above, and vice versa.
    try {
      const gw = await whatsappAssistant.checkGatewayConnection();
      if (gw.checked) {
        log.log('[whatsapp-assistant] gateway status (tick ' + tickCount + '): ' + gw.status);
        if (writeRoutineStatus) await whatsappAssistant.recordSchedulerError('gateway-status', null).catch(() => {});
      } else {
        log.error('[whatsapp-assistant] gateway status check failed (tick ' + tickCount + '): ' + gw.error);
        await whatsappAssistant.recordSchedulerError('gateway-status', gw.error).catch(() => {});
      }
    } catch (err) {
      log.error('[whatsapp-assistant] gateway status check failed (tick ' + tickCount + '): ' + err.message);
      await whatsappAssistant.recordSchedulerError('gateway-status', err.message).catch(() => {});
    }
    // Heartbeat - proves the scheduler is alive independent of whether
    // there's any real WhatsApp traffic to react to; its own freshness
    // check (whoever reads it) already tolerates up to a minute of gap,
    // so writing it on this same ~60s cadence is still plenty responsive.
    if (writeRoutineStatus) {
      try {
        await whatsappAssistant.recordSchedulerHeartbeat(commitId);
      } catch (err) {
        log.error('[whatsapp-assistant] heartbeat write failed (tick ' + tickCount + '): ' + err.message);
      }
    }
    if (tickCount % HEARTBEAT_LOG_EVERY_N_TICKS === 0) {
      log.log('[whatsapp-assistant] still running - tick ' + tickCount + ', commit ' + commitId);
    }
    polling = false;
    // Back off on repeated failures (gateway down, bad token) instead of
    // hammering it every interval regardless - returns to the configured
    // interval the moment a poll succeeds again (consecutiveErrors reset
    // above). Cap lowered from 8x to 2x after a real incident: a reply
    // meant to go out within ~90s took ~4 minutes because 2 consecutive
    // failures (confirmed live, around the same time the gateway was
    // briefly flaky from the hairpin-NAT issue) pushed the NEXT poll out
    // to 4x the base interval, and the message sat there even after the
    // underlying problem had already cleared. 2x keeps the original
    // "don't hammer a dead gateway" purpose while bounding the worst-case
    // added latency much closer to the ~90s target.
    const backoffMultiplier = Math.min(2 ** consecutiveErrors, 2);
    if (!shuttingDown) setTimer(tick, pollIntervalMs() * backoffMultiplier);
  };

  setTimer(tick, pollIntervalMs());
  log.log('[whatsapp-assistant] scheduler STARTED, polling every ' + (pollIntervalMs() / 1000) + 's (commit ' + commitId + ')');

  // Catch-up after a gap (live review item 2) - a fresh process start is
  // exactly as much of a gap as a reconnect (a deploy, a crash restart,
  // or simply the first time this ever ran): whatever arrived since each
  // contact's own wa-last-seen needs answering before normal polling
  // takes over. Fire-and-forget - never delays the scheduler's own first
  // regular tick above, and a failure here is logged, never fatal.
  whatsappAssistant.catchUpAfterGap('startup')
    .then((result) => log.log('[whatsapp-assistant] startup catch-up: ' + JSON.stringify(result)))
    .catch((err) => log.error('[whatsapp-assistant] startup catch-up failed: ' + err.message));

  // Fast, dedicated auto-send flush (reply-latency request) - separate
  // from the heavier maintenance tick below so a 2-4s human delay is
  // actually honored instead of being rounded up to whatever the slower
  // tick's own cadence happens to be. Overlap-guarded the same way as the
  // main poll tick above, belt-and-suspenders (setInterval, unlike the
  // recursive setTimer pattern above, CAN overlap itself if a call ever
  // ran long - a real send to the gateway occasionally might).
  let sendingFlush = false;
  const sendFlushInterval = setIntervalFn(async () => {
    if (!leaseHeld || shuttingDown) return;
    if (sendingFlush) return;
    sendingFlush = true;
    try {
      const result = await whatsappAssistant.processDueAutoSends();
      if (result.processed) log.log('[whatsapp-assistant] auto-send flush: ' + JSON.stringify(result));
    } catch (err) {
      log.error('[whatsapp-assistant] auto-send flush failed: ' + err.message);
    }
    // Robustness pass (2026-11, direct instruction) - the delivery-
    // confirmation/auto-recovery check-and-resend cycle, own independent
    // try/catch so a failure here can never affect the auto-send flush
    // right above (or vice versa). Same fast tick as the auto-send flush
    // itself - these checks are cheap (one feed read, occasionally one
    // resend) and reply-latency-sensitive in the same way a real resend
    // is.
    try {
      const result = await whatsappAssistant.processDueDeliveryChecks();
      if (result.processed) log.log('[whatsapp-assistant] delivery check flush: ' + JSON.stringify(result));
    } catch (err) {
      log.error('[whatsapp-assistant] delivery check flush failed: ' + err.message);
    }
    // Point 6 (2026-11), direct instruction - "60-second latency watchdog".
    // Own independent try/catch, same fast tick as the two checks above -
    // this is specifically what makes a 60s-overdue reply get caught
    // within a few seconds of crossing the threshold, not up to 30s late
    // on the slower maintenance tick.
    try {
      const result = await whatsappAssistant.checkReplyLatencyWatchdog(Date.now());
      if (result.flagged) log.log('[whatsapp-assistant] reply latency watchdog: flagged ' + result.flagged);
    } catch (err) {
      log.error('[whatsapp-assistant] reply latency watchdog failed: ' + err.message);
    }
    // LIVE INCIDENT (2026-11-23, direct instruction) - "/events polling
    // as a backup to the webhook" (built in Commit 2) was never actually
    // scheduled anywhere - confirmed live when a real incoming message
    // the webhook missed was ALSO never picked up by polling, simply
    // because nothing ever called it. Same fast tick, own independent
    // try/catch, a true no-op (skipped:true, no network call at all)
    // whenever WHATSAPP_GATEWAY isn't "new".
    try {
      const result = await withPollEventsTimeout(require('./whatsappGatewayV1Receive').pollEvents());
      if (result && result.totalKept) log.log('[whatsapp-gateway-v1] events poll: ' + JSON.stringify(result));
    } catch (err) {
      log.error('[whatsapp-gateway-v1] events poll failed: ' + err.message);
    }
    // Heartbeat (LIVE INCIDENT, 2026-11-23, direct instruction) - proves
    // THIS tick is alive, independent of whether any of the 4 checks
    // above found real work to do, same "written regardless of outcome"
    // philosophy as the main poll tick's own heartbeat. Now that every
    // task above is individually timeout-bounded, reaching this line is
    // itself the guarantee this tick can no longer freeze forever.
    try {
      await whatsappAssistant.recordSendFlushHeartbeat();
    } catch (err) {
      log.error('[whatsapp-assistant] send-flush heartbeat write failed: ' + err.message);
    }
    sendingFlush = false;
  }, sendFlushMs());

  // LIVE INCIDENT (2026-11, direct instruction) - this tick runs ~15
  // sequential jobs (reminder sync, HR nudges, Automated Tasks,
  // Automate Workflow, AI usage alert, workflow follow-ups/mail-reply
  // checks, inbox-log archive, stuck-message recovery, daily backup,
  // settings health check, Together We Can sync) and had grown heavier
  // over time as each one was added - unlike sendFlushInterval
  // (sendingFlush) and healthCheckInterval (healthChecking) right below,
  // it had NO overlap guard: setInterval fires on its own clock
  // regardless of whether the previous tick's callback promise has
  // resolved, so once the full chain ever took longer than
  // AUTOSEND_FLUSH_MS (30s) - entirely plausible with a Gmail thread
  // search, a Drive backup upload and an external Together We Can sync
  // all on the same tick - overlapping runs would stack without bound,
  // each firing its own burst of KV reads/writes and external calls
  // concurrently, compounding the KV pressure described in
  // listDeliveryEvidence's own comment above. Same belt-and-suspenders
  // boolean-flag pattern as its two siblings.
  let maintenanceTicking = false;
  const autosendInterval = setIntervalFn(async () => {
    if (!leaseHeld || shuttingDown) return;
    if (maintenanceTicking) return;
    maintenanceTicking = true;
    try {
      await runMaintenanceTick(log);
    } finally {
      maintenanceTicking = false;
    }
  }, AUTOSEND_FLUSH_MS);

  async function runMaintenanceTick(log) {
    // HARDENING (2026-11-24), direct instruction, point 5 (circuit
    // breaker) - "on repeated failures, pause non-urgent jobs, keep
    // critical replies flowing, auto-recover." Every job in this tick is
    // already, by construction, the non-urgent bucket (the live reply
    // pipeline runs on the separate, fast main-poll/send-flush ticks,
    // completely untouched by this check) - so gating the WHOLE tick on
    // either signal being confirmed bad is simpler and safer than picking
    // individual jobs to skip, and auto-recovers the instant either signal
    // clears (no separate timer/half-open state: redisHealth's own
    // consecutiveFailures resets on any success, and the gateway counter
    // resets the moment checkGatewayV1Session sees a healthy reading).
    if (redisHealth.shouldPauseNonUrgentWork()) {
      log.log('[whatsapp-assistant] maintenance tick paused - Redis has failed ' + 'several consecutive times (circuit breaker, point 5) - critical reply ticks are unaffected');
      return;
    }
    if (await systemHealthMonitor.isGatewayConsecutivelyBad()) {
      log.log('[whatsapp-assistant] maintenance tick paused - gateway confirmed bad (circuit breaker, point 5) - critical reply ticks are unaffected');
      return;
    }
    // LIVE INCIDENT (2026-11, direct instruction) - every job below now
    // runs through runMaintenanceJob (timeout + per-job backoff +
    // heartbeat, see its own comment above) instead of a bare try/catch -
    // business logic and existing log messages are UNCHANGED, only the
    // execution wrapper is new. Most jobs use the shared 60s default; the
    // 4 jobs with a REAL external network call that can legitimately take
    // longer (Gmail search, Google Drive upload, an external sync) get an
    // explicit longer timeout based on what their own existing comments
    // already say they do, never a guess.

    // Same tick also carries the daily 9:30 IST summary check (spec item
    // 4, a one-a-day no-op the rest of the time) and the document
    // retention sweep (spec 5d) - both are cheap, idempotent checks, no
    // reason for either to need its own separate timer.
    await runMaintenanceJob(log, 'daily summary check', () => whatsappAssistant.checkAndPostDailySummary());
    // UI fix (2026-11), direct instruction, item 7 - same cheap, idempotent,
    // date-flag-gated pattern as the daily summary check above, just gated
    // to Monday 9:30 IST instead of every day.
    await runMaintenanceJob(log, 'weekly fallback digest check', () => whatsappAssistant.checkAndPostWeeklyFallbackDigest());
    await runMaintenanceJob(log, 'document retention sweep', () => documentRequests.runRetentionSweep());
    // HARDENING (2026-11-24), direct instruction, point 1 (webhook
    // durability) - retries webhook events whose processing failed
    // earlier (never on the webhook ack path itself, which stays fast),
    // bounded, before anything becomes a dead letter.
    await runMaintenanceJob(log, 'webhook failed-event retry', async () => {
      const result = await require('./whatsappGatewayV1Receive').retryFailedWebhookEvents();
      if (result.attempted) log.log('[whatsapp-gateway-v1] webhook retry: ' + JSON.stringify(result));
      return result;
    });
    // SUBH Reminders (Phase 2, speed fix) - auto-creating/closing reminders
    // from the 4 tracked sources (WhatsApp follow-ups, pending approvals,
    // received documents, expiring memories) used to run on every single
    // Reminders/Important Communications page load, which meant fanning
    // out to all 4 of those stores plus writing any newly-discovered item
    // before the page could even render. It now runs here instead, on the
    // same already-running 10s tick - the Reminders page and
    // communications-summary just do a fast read of whatever this last
    // produced (up to ~10s stale, same as every other check in this tick).
    await runMaintenanceJob(log, 'reminder sync', () => reminderService.syncAutoCreatedReminders(new Date()));
    // Optional WhatsApp-to-self channel, off by default - purely the
    // extra "also ping me on WhatsApp" channel on top of the in-app
    // banner/badge (which is computed lazily on each communications-
    // summary poll, from whatever the sync step above last produced).
    const whatsappReminderResult = await runMaintenanceJob(log, 'reminder WhatsApp send', () => reminderService.sendDueWhatsappReminders(new Date()));
    if (whatsappReminderResult && whatsappReminderResult.sent) log.log('[whatsapp-assistant] reminder WhatsApp send: ' + JSON.stringify(whatsappReminderResult));
    // Live review item 4 (HR noting + confirmation flow) - a manager with
    // no answer after 3 working hours gets one reminder; still nothing by
    // end of day escalates to the owner. Same cheap, idempotent-check
    // philosophy as every other job on this tick.
    await runMaintenanceJob(log, 'HR confirmation nudge check', () => whatsappAssistant.checkHrConfirmationNudges(new Date()));
    // Point 2 (employee side), direct instruction (2026-11), Commit 3 of
    // 3 - a sender who hasn't named the approver yet gets ONE short
    // reminder after 1 working hour.
    await runMaintenanceJob(log, 'HR-note sender reminder check', () => whatsappAssistant.checkHrNoteSenderReminders(new Date()));
    // LIVE INCIDENT (2026-11, direct instruction) - "requests whose date
    // has passed... or that have waited beyond the end of that working
    // day for the employee's answer close automatically... never
    // mentioned again in replies." Same cheap, idempotent-check
    // philosophy as every other job on this tick - a record only ever
    // closes once (derivedStatus already excludes anything not
    // 'in_progress' from being checked again).
    const staleSweepResult = await runMaintenanceJob(log, 'attendance request stale sweep', () => attendanceRequestService.closeStaleRecords(Date.now()));
    if (staleSweepResult && staleSweepResult.closed) log.log('[whatsapp-assistant] attendance request stale sweep: closed ' + staleSweepResult.closed);
    // Direct instruction (2026-11) - monthly attendance cutoff: a request
    // still waiting on the MANAGER past its own cutoff (the first 24th
    // on/after the event date) moves to "Unconfirmed - HR to decide"
    // instead of staying open forever or being auto-closed.
    const cutoffSweepResult = await runMaintenanceJob(log, 'attendance request cutoff sweep', () => attendanceRequestService.closeToHrDecideIfPastCutoff(Date.now()));
    if (cutoffSweepResult && cutoffSweepResult.closed) log.log('[whatsapp-assistant] attendance request cutoff sweep: moved ' + cutoffSweepResult.closed + ' to HR-to-decide');
    // Direct instruction (2026-11) - the 22nd-morning owner summary of
    // requests nearing this month's 24th cutoff. Self-guarded (only acts
    // on the 22nd, once per day via its own SET-NX lock), so calling it
    // every tick like every other job here is harmless.
    await runMaintenanceJob(log, 'attendance cutoff-approaching summary', () => attendanceRequestService.sendCutoffApproachingSummaryIfDue(Date.now()));
    // SUBH Automated Tasks - runs any active task whose schedule is due,
    // deterministically against current data (no AI at run time). Same
    // cheap, idempotent-check philosophy as every other job on this tick -
    // a run that's actually due still only fires once (automationService's
    // own Redis lock), and one that's stuck waiting on a missed-run
    // Send/Skip decision is never auto-sent.
    const automationResult = await runMaintenanceJob(log, 'automation check', () => automationService.runDueAutomations(new Date()));
    if (automationResult && (automationResult.ran || automationResult.missed)) log.log('[whatsapp-assistant] automation check: ' + JSON.stringify(automationResult));
    // SUBH Automate Workflow - same philosophy as the Automated Tasks job
    // right above (its own Redis lock, missed-run Send/Skip, deterministic
    // against current data), in its own independent try/catch so a failure
    // here can never affect Automated Tasks or anything else on this tick.
    const workflowRunResult = await runMaintenanceJob(log, 'workflow check', () => workflowService.runDueWorkflows(new Date()));
    if (workflowRunResult && (workflowRunResult.ran || workflowRunResult.missed)) log.log('[whatsapp-assistant] workflow check: ' + JSON.stringify(workflowRunResult));
    // AI usage daily spend alert (2026-11, direct instruction) - alert
    // only, never stops or degrades AI. Fires at most once per day (see
    // aiUsageLog.checkDailyAlertDue's own flag), as a toast (owner
    // notification) - the "Action needed" card itself reads the same
    // fired-alert flag directly (src/workforceRoutes.js), so nothing else
    // needs to happen here.
    const dueUsd = await runMaintenanceJob(log, 'AI usage alert check', () => aiUsageLog.checkDailyAlertDue(new Date()));
    if (typeof dueUsd === 'number') {
      const threshold = Number(process.env.SUBH_DAILY_AI_ALERT_USD) || aiUsageLog.DEFAULT_DAILY_ALERT_USD;
      await whatsappAssistant.postOwnerNotification(
        '💰 Today\'s live AI spend ($' + dueUsd.toFixed(2) + ') has passed the $' + threshold + ' alert threshold - see Action needed / SUBH Settings > AI usage.'
      ).catch(() => {});
    }
    // Workflow follow-ups (its own independent try/catch, same tick) -
    // advances any open record whose own follow-up gap has elapsed.
    const followUpsResult = await runMaintenanceJob(log, 'workflow follow-up check', () => workflowService.advanceFollowUps(new Date()));
    if (followUpsResult && (followUpsResult.advanced || followUpsResult.alerted)) log.log('[whatsapp-assistant] workflow follow-up check: ' + JSON.stringify(followUpsResult));
    // Workflow mail-reply detection - searches each open mail record's own
    // Gmail thread for a NEW reply, a REAL external call per open record -
    // its own longer timeout (2 min), never the 60s shared default.
    runMaintenanceJobBackground(log, 'workflow mail-reply check', () => workflowService.checkWorkflowMailReplies(new Date()), { timeoutMs: 2 * 60 * 1000 }, (mailReplyResult) => {
      if (mailReplyResult && (mailReplyResult.checked || mailReplyResult.processed)) log.log('[whatsapp-assistant] workflow mail-reply check: ' + JSON.stringify(mailReplyResult));
    });
    // Task 3 archiving (2026-10-31) - the wa-inbox-log retention cap: once
    // it's grown a batch past MAX_INBOX_LOG, archive the oldest excess to
    // Google Drive (SUBH Documents/Archive/WhatsApp/<month>) and only then
    // trim Redis back down - see whatsappAssistant.js's own comment. A
    // single LLEN on every tick when there's nothing to do; the real work
    // (a Drive round trip) only runs once there's an actual batch - its own
    // longer timeout (3 min), never the 60s shared default.
    runMaintenanceJobBackground(log, 'inbox-log archive', () => whatsappAssistant.archiveOldInboxLogEntriesIfNeeded(), { timeoutMs: 3 * 60 * 1000 }, (archiveResult) => {
      if (archiveResult && archiveResult.archived) log.log('[whatsapp-assistant] inbox-log archived ' + archiveResult.archived + ' old entries to Drive');
    });
    // Task 16 (2026-11), changed to AUTO-RECOVERY by Task 18 (2026-11)
    // direct instruction: any incoming message that gets neither a reply
    // nor a deliberate no-reply decision within 2 minutes is re-processed
    // through the normal pipeline and sent the normal reply (own
    // independent try/catch, same philosophy as every other job on this
    // tick) - a card is raised only as a last resort. See
    // recoverStuckIncomingMessages's own comment.
    const recoveryResult = await runMaintenanceJob(log, 'stuck message recovery', () => whatsappAssistant.recoverStuckIncomingMessages(new Date()));
    if (recoveryResult && (recoveryResult.recovered || recoveryResult.failed || recoveryResult.flagged)) log.log('[whatsapp-assistant] stuck message recovery: ' + JSON.stringify(recoveryResult));
    // Daily automatic full-store backup (PART B, 2026-11, direct
    // instruction) - a cheap idempotent window+date check the rest of
    // the time; the real work (export + Drive upload) only runs inside
    // the 02:00-05:00 IST window, at most 3 times, 30 min apart - see
    // fullStoreBackupService.checkDailyBackup's own comment. Its own
    // longer timeout (5 min, a real full export + Drive upload) - never
    // the 60s shared default, which would falsely abandon a real,
    // legitimately-slow backup that's genuinely still working.
    runMaintenanceJobBackground(log, 'daily backup check', () => fullStoreBackupService.checkDailyBackup(), { timeoutMs: 5 * 60 * 1000 });
    // pilot_ap_* MySQL daily backup (2026-12, pilot-blocking task 2) -
    // same window-check mechanism as the line above; an instant no-op
    // until AP_PILOT_MODE=1 is actually set (see
    // apPilotSqlBackupService.checkDailyBackup's own early-return), so
    // this is always safe to run even before pilot goes live.
    runMaintenanceJobBackground(log, 'pilot MySQL backup check', () => apPilotSqlBackupService.checkDailyBackup(), { timeoutMs: 5 * 60 * 1000 });
    // ap_daily_attendance nightly full recompute (2026-12, SQL write-path
    // wiring round, A7 item 4's own "trigger shape 4/4"/nightly sweep) -
    // explicitly gated on AP_PILOT_MODE here (unlike the two checks above,
    // apDailyAttendanceRecomputeService.checkNightlyRecompute's own
    // internal guard only checks whether the Upstash daily-state store is
    // configured, not pilot mode, so it would otherwise try to open a real
    // MySQL pool every night even before pilot goes live).
    if (apSqlClient.isPilotModeEnabled()) {
      runMaintenanceJobBackground(log, 'daily-attendance nightly recompute', () => apDailyAttendanceRecomputeService.checkNightlyRecompute(), { timeoutMs: 5 * 60 * 1000 });
    }
    // Comp-off SQL generation sweep (2026-12, ROADMAP C22+C24) - same
    // explicit pilot-mode gate as the recompute check above (this job
    // also opens a real MySQL pool); apCompOffNightlyGenerateService.
    // checkNightlyGenerate's own internal guard re-checks pilot mode too
    // (belt-and-suspenders, matching that function's own comment).
    if (apSqlClient.isPilotModeEnabled()) {
      runMaintenanceJobBackground(log, 'comp-off nightly SQL generate', () => apCompOffNightlyGenerateService.checkNightlyGenerate(), { timeoutMs: 5 * 60 * 1000 });
    }
    // Pilot daily punch-timing summary (ROADMAP C25, 2026-12) - same
    // window-check mechanism as the checks above; no MySQL pool involved
    // at all (pure apStore get/set/sadd), so unlike the two checks right
    // above this one is NOT gated on pilot mode - safe to run in every
    // environment, same reasoning as the daily backup check further up.
    runMaintenanceJobBackground(log, 'punch-timing daily summary', () => punchTimingSummaryService.checkNightlyCompute(), { timeoutMs: 5 * 60 * 1000 });
    // AttendX push daily team-summary (2026-12, feature/push-notifications) -
    // same window-check mechanism as the checks above; pushService's own
    // checkDailyTeamSummary() already no-ops unless BOTH AP_PILOT_MODE=1
    // (this job reads real SQL subscription rows) AND the VAPID env vars
    // are configured (isPushFeatureEnabled()) - always safe to call even
    // before either is set up.
    runMaintenanceJobBackground(log, 'push daily team summary', () => apPushService.checkDailyTeamSummary(), { timeoutMs: 5 * 60 * 1000 });
    // Settings health check, once a day (PART B item 4) - the startup
    // check above covers "after deploy"; this covers a process that
    // stays up for many days without restarting. Same cheap idempotent
    // date-flag gate as every other daily check on this tick.
    await runMaintenanceJob(log, 'settings health check', () => settingsHealthCheck.checkSettingsHealthDaily());
    // "Together We Can" optional daily auto-sync (2026-11, new feature) -
    // a REAL external API call when actually enabled - its own longer
    // timeout (2 min), never the 60s shared default. Off by default
    // (togetherWeCanService.checkDailyAutoSync itself no-ops instantly
    // unless the owner has explicitly enabled it in Integrations).
    runMaintenanceJobBackground(log, 'Together We Can daily auto-sync', () => togetherWeCanService.checkDailyAutoSync(new Date()), { timeoutMs: 2 * 60 * 1000 }, (twcResult) => {
      if (twcResult && !twcResult.skipped) log.log('[together-we-can] daily auto-sync: ' + JSON.stringify(twcResult.result));
    });
  }

  // System health check - its own independent tick, deliberately NOT
  // folded into the maintenance tick above: a health check that itself
  // depends on everything else in that tick running first would be a
  // weaker check than one that runs completely on its own schedule.
  // LIVE INCIDENT (2026-11, direct instruction) - "Alcove Deploy has no
  // CPU/memory/restart graphs... log event-loop lag, memory, uptime and
  // KV call timings every minute." Its own self-contained tick, see
  // systemHealthMonitor.js's own comment - never folded into any other
  // interval here, so it can't be affected by (or add to) the load those
  // are already dealing with.
  const metricsLogInterval = systemHealthMonitor.startMetricsLog(log);

  let healthChecking = false;
  const healthCheckInterval = setIntervalFn(async () => {
    if (!leaseHeld || shuttingDown) return;
    if (healthChecking) return;
    healthChecking = true;
    // LIVE INCIDENT (2026-11-24) - the repeating false-alert cadence
    // (~3 min) lined up closely with the restart pattern, raising the
    // question of whether this tick itself was somehow involved. No
    // direct process.exit tied to it was found anywhere in this codebase
    // (confirmed by a full grep), but this breadcrumb removes the
    // remaining doubt either way: if a future crash's "last activity"
    // ever reads "health-check-tick-start", that's the confirmation this
    // tick really is implicated; a crash with a stale/absent breadcrumb
    // here points elsewhere instead. Cheap - this tick runs once every 2
    // minutes, nowhere near the quota-pressure territory a per-second
    // write would be.
    whatsappAssistant.recordActivityBreadcrumb('health-check-tick-start').catch(() => {});
    try {
      const result = await systemHealthMonitor.runHealthCheck();
      if (!result.ok) log.error('[whatsapp-assistant] HEALTH CHECK FAILED: ' + result.failures.join(' | ') + (result.alertSent ? ' (alert sent)' : ' (already alerted recently)'));
    } catch (err) {
      log.error('[whatsapp-assistant] health check itself threw: ' + err.message);
    }
    healthChecking = false;
  }, HEALTH_CHECK_MS);

  // HARDENING (2026-11-24), point 3 (graceful shutdown) - registered with
  // whatsappAssistant's own SIGTERM/SIGINT handler (which awaits this,
  // bounded, before calling process.exit). Stops every tick from
  // scheduling/accepting new work, gives whatever's ALREADY in flight a
  // short bounded window to finish on its own, then releases the lease
  // immediately rather than waiting out its TTL - so a fresh replacement
  // process (the normal case: this IS a redeploy) can acquire it right
  // away instead of sitting in standby for up to 30s for no reason.
  async function waitForInFlightWorkToSettle(maxWaitMs) {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (!polling && !sendingFlush && !maintenanceTicking && !healthChecking) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  whatsappAssistant.registerShutdownDrainHook(async () => {
    shuttingDown = true;
    clearInterval(sendFlushInterval);
    clearInterval(autosendInterval);
    clearInterval(healthCheckInterval);
    clearInterval(metricsLogInterval);
    clearInterval(leaseRenewInterval);
    await waitForInFlightWorkToSettle(8000);
    await releaseSchedulerLeaseIfHeld();
  });

  return { stop: () => { shuttingDown = true; clearInterval(autosendInterval); clearInterval(sendFlushInterval); clearInterval(healthCheckInterval); clearInterval(metricsLogInterval); clearInterval(leaseRenewInterval); } };
}

module.exports = { start, getJobHeartbeats, runMaintenanceJob, runMaintenanceJobBackground };
