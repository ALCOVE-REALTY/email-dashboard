// Attendance & Payroll - pilot daily punch-timing summary (ROADMAP C25,
// 2026-12, direct instruction). punchService.js's own logPunchTimingLocal
// already breaks a successful punch's tap->verified time down stage by
// stage, but ONLY ever prints (never on production - `if
// (process.env.NODE_ENV === 'production') return;`). The pilot is real
// production traffic, so that breakdown is invisible exactly where it
// matters most - this is the production-safe counterpart: no per-stage
// detail, just the single total (tDone - t0) per successful punch,
// aggregated into a daily p50/p90/max/count summary, so real phone speed
// during the pilot can be measured without guessing (building on the
// `timing` object punchService.js already captures on every call, never
// logged/aggregated anywhere until now).
//
// Uses apStore's existing get/set/del/sadd/smembers abstraction (same
// surface across local-file/real-Upstash/KV-SQL modes, confirmed) - a
// per-IST-day SET of raw samples, summarized and cleared once a night.
// Never blocks or fails a real punch over telemetry - recordSample is
// always called fire-and-forget from punchService.js.
const apStore = require('./apStore');

function istDateYmd(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now || new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

function samplesKey(dateYmd) { return 'ap-punch-timing-samples-' + dateYmd; }
function summaryKey(dateYmd) { return 'ap-punch-timing-summary-' + dateYmd; }

// Fire-and-forget from punchService.js's recordPunch, right after a
// successful punch's own timing.tDone is set - never awaited in a way
// that could delay or fail the punch response itself.
async function recordSample(ms, now) {
  if (!(ms > 0)) return;
  const client = apStore.getClient();
  const key = samplesKey(istDateYmd(now));
  // Timestamp+random tail - sadd de-dupes on exact string match, so two
  // punches finishing with the identical rounded ms in the identical
  // millisecond (vanishingly unlikely, but not impossible under load)
  // must still both be kept.
  await client.sadd(key, Date.now() + ':' + Math.round(ms) + ':' + Math.random().toString(36).slice(2, 8));
}

function percentile(sortedMs, p) {
  if (!sortedMs.length) return null;
  const idx = Math.min(sortedMs.length - 1, Math.ceil((p / 100) * sortedMs.length) - 1);
  return sortedMs[Math.max(0, idx)];
}

async function computeDailySummary(dateYmd) {
  const client = apStore.getClient();
  const members = await client.smembers(samplesKey(dateYmd));
  const msValues = members
    .map((m) => Number(String(m).split(':')[1]))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  const summary = {
    date: dateYmd,
    count: msValues.length,
    p50: percentile(msValues, 50),
    p90: percentile(msValues, 90),
    max: msValues.length ? msValues[msValues.length - 1] : null,
    computedAt: new Date().toISOString(),
  };
  await client.set(summaryKey(dateYmd), JSON.stringify(summary));
  // Only clear the raw samples AFTER the summary is durably saved - if
  // anything above throws, this line never runs and a retry re-reads the
  // same raw samples instead of losing them.
  await client.del(samplesKey(dateYmd));
  return summary;
}

async function getSummary(dateYmd) {
  const client = apStore.getClient();
  const raw = await client.get(summaryKey(dateYmd));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (err) { return null; }
}

// Nightly state-machine - shape copied EXACTLY from
// apDailyAttendanceRecomputeService.js's own checkNightlyRecompute /
// apCompOffNightlyGenerateService.js's own checkNightlyGenerate (same IST
// window/max-attempts/retry-gap/run-lock convention, own state/lock keys
// so this job's schedule never interferes with those, the pilot MySQL
// backup's, or the general store backup's). NOT gated on pilot mode
// (unlike those two) - this never opens a MySQL pool, so it is always
// safe to run, same reasoning as fullStoreBackupService's own check.
const DAILY_STATE_KEY = 'ap-punch-timing-nightly-daily-state';
const DAILY_WINDOW_START_HOUR = 1;
const DAILY_WINDOW_END_HOUR = 5;
const DAILY_MAX_ATTEMPTS = 3;
const DAILY_RETRY_GAP_MS = 30 * 60 * 1000;
const DAILY_RUN_LOCK_KEY = 'ap-punch-timing-nightly-run-lock';
const DAILY_RUN_LOCK_TTL_SECONDS = 10 * 60;

function istNow(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: get('year') + '-' + get('month') + '-' + get('day'), hour: Number(get('hour')), minute: Number(get('minute')) };
}
function ymdYesterday(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return istDateYmd(d);
}
function freshDailyState(date) { return { date, status: 'pending', attempts: [], result: null }; }

function getStateRedisParams() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  return { url, token };
}
async function getDailyState() {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return null;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const raw = await redis.get(DAILY_STATE_KEY);
  if (!raw) return null;
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; }
}
async function saveDailyState(state) {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  await redis.set(DAILY_STATE_KEY, JSON.stringify(state));
}

async function runDailyAttempt(state, now) {
  const attemptAt = now.toISOString();
  try {
    const dateYmd = ymdYesterday(now);
    const summary = await computeDailySummary(dateYmd);
    console.log('[punch-timing-daily] ' + dateYmd + ': count=' + summary.count +
      ' p50=' + (summary.p50 != null ? summary.p50 + 'ms' : '-') +
      ' p90=' + (summary.p90 != null ? summary.p90 + 'ms' : '-') +
      ' max=' + (summary.max != null ? summary.max + 'ms' : '-'));
    state.status = 'done';
    state.result = summary;
    state.attempts.push({ at: attemptAt, ok: true, error: null });
  } catch (err) {
    state.attempts.push({ at: attemptAt, ok: false, error: err.message });
  }
}

async function checkNightlyCompute(now = new Date()) {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { date, hour } = istNow(now);
  let state = await getDailyState();
  const isNewDay = !state || state.date !== date;
  if (isNewDay) state = freshDailyState(date);

  const inWindow = hour >= DAILY_WINDOW_START_HOUR && hour < DAILY_WINDOW_END_HOUR;

  if (state.status === 'pending' && hour >= DAILY_WINDOW_END_HOUR) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  if (isNewDay) await saveDailyState(state);
  if (state.status !== 'pending' || !inWindow) return;

  if (state.attempts.length >= DAILY_MAX_ATTEMPTS) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  const lastAttempt = state.attempts[state.attempts.length - 1];
  if (lastAttempt && (now.getTime() - new Date(lastAttempt.at).getTime()) < DAILY_RETRY_GAP_MS) return;

  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const gotLock = await redis.set(DAILY_RUN_LOCK_KEY, '1', { nx: true, ex: DAILY_RUN_LOCK_TTL_SECONDS }).catch(() => null);
  if (!(gotLock === 'OK' || gotLock === true)) return;
  try {
    let fresh = await getDailyState();
    if (!fresh || fresh.date !== date) fresh = freshDailyState(date);
    if (fresh.status !== 'pending') return;
    if (fresh.attempts.length >= DAILY_MAX_ATTEMPTS) { fresh.status = 'failed_final'; await saveDailyState(fresh); return; }
    const freshLast = fresh.attempts[fresh.attempts.length - 1];
    if (freshLast && (now.getTime() - new Date(freshLast.at).getTime()) < DAILY_RETRY_GAP_MS) return;
    await runDailyAttempt(fresh, now);
    await saveDailyState(fresh);
  } finally {
    await redis.del(DAILY_RUN_LOCK_KEY).catch(() => {});
  }
}

module.exports = { recordSample, computeDailySummary, getSummary, checkNightlyCompute, getDailyState, istDateYmd };
