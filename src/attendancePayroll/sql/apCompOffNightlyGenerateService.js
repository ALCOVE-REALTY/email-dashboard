// Attendance & Payroll - nightly Comp-off SQL generation sweep (2026-12,
// Late/Grace/OT Phase 4 (ROADMAP C22) built together with the comp-off
// SQL data mirror (ROADMAP C24), per that item's own stated reasoning -
// "wiring this now naturally overlaps with C22's own approval-workflow
// rebuild... avoids reworking the same code twice").
//
// Scans YESTERDAY's attendanceEngine result for every active employee;
// any day with `co > 0` gets a 'Pending' row created in
// ap_comp_off/test_ap_comp_off via apCompOffSqlService.generateCredit
// (idempotent - a second run for the same day never clobbers an
// already-decided row, see that function's own comment). A WFH-sourced
// credit (`d.coWfh` set) is immediately decided 'Approved' here too,
// mirroring coLedgerService.resolveCoApproval's own live auto-approval
// for that same case (handover's "WFH comp-off stays auto-approved") -
// nobody ever manually decides a WFH-sourced credit in the live app, so
// leaving its SQL mirror stuck 'Pending' forever would desync the two.
//
// This is the piece apCompOffSqlService.js's own header comment flagged
// as "a separate, not-yet-built piece" - the generation job itself.
// coLedgerService.js's own live, 90-day-lookback buildLedger() stays
// completely untouched and remains the ONLY surface the real app reads
// from; this sweep only keeps the SQL copy a human can browse in MySQL
// Workbench in sync with it, best-effort.
//
// Daily state-machine shape copied EXACTLY from
// apDailyAttendanceRecomputeService.js's own checkNightlyRecompute (same
// IST window/max-attempts/retry-gap/run-lock convention, own state/lock
// keys so this job's schedule never interferes with that one's, the
// pilot MySQL backup's, or the general store backup's).
const apSqlClient = require('./apSqlClient');
const apCompOffSqlService = require('./apCompOffSqlService');
const attendanceEngine = require('../attendanceEngine');
const employeeService = require('../../employeeService');
const leaveRequestService = require('../leaveRequestService');
const payCycleService = require('../payCycleService');

function ymdYesterday(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return payCycleService.ymd(d);
}

async function nightlyGenerateCredits(now) {
  now = now || new Date();
  const dateYmd = ymdYesterday(now);
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const activeCodes = (employees || []).filter((e) => e.status === 'ACTIVE').map((e) => e.employeeId);
  const results = { employeesProcessed: 0, creditsGenerated: 0, errors: [] };
  for (const empCode of activeCodes) {
    try {
      const [d] = await attendanceEngine.evalRange(empCode, dateYmd, dateYmd);
      results.employeesProcessed++;
      if (!d || !(d.co > 0)) continue;
      await apCompOffSqlService.generateCredit({ empCode, date: d.date, days: d.co, why: d.coWhy, coWfhRequestId: d.coWfh }, 'co-nightly-sweep');
      results.creditsGenerated++;
      // Push notification hooks (2026-12, feature/push-notifications) -
      // fire-and-forget, own separate module (pushService.js), never able
      // to fail this sweep. Two distinct notifications for the SAME
      // credit: the employee always gets a "credited" heads-up; the
      // employee's OWN manager additionally gets a "new request" heads-up
      // ONLY when this credit still needs a real HOD decision (a
      // WFH-sourced credit is auto-approved a few lines below and never
      // sits in anyone's approval queue, so there is nothing for a manager
      // to be notified about there).
      require('../pushService').notifyCompOffCredited({ empCode, date: d.date, days: d.co }).catch(() => {});
      if (!d.coWfh) {
        require('../pushService').notifyNewRequest({ empCode, type: 'CO', from: d.date, to: d.date }).catch(() => {});
      }
      if (d.coWfh) {
        const wf = await leaveRequestService.getRecord(d.coWfh).catch(() => null);
        const approvedEntry = wf && (wf.trail || []).slice().reverse().find((t) => t.s === 'Approved');
        // Harmless no-op on a second night's run (the credit is already
        // 'Approved', decideCredit's own "already decided" guard refuses
        // it without throwing) - never surfaced as an error.
        await apCompOffSqlService.decideCredit(empCode, d.date, 'Approved', approvedEntry ? approvedEntry.by : 'Auto (WFH approved)').catch(() => {});
      }
    } catch (err) {
      results.errors.push({ empCode, error: err && err.message });
    }
  }
  return results;
}

const DAILY_STATE_KEY = 'ap-co-nightly-generate-daily-state';
const DAILY_WINDOW_START_HOUR = 1;
const DAILY_WINDOW_END_HOUR = 5;
const DAILY_MAX_ATTEMPTS = 3;
const DAILY_RETRY_GAP_MS = 30 * 60 * 1000;
const DAILY_RUN_LOCK_KEY = 'ap-co-nightly-generate-daily-run-lock';
const DAILY_RUN_LOCK_TTL_SECONDS = 10 * 60;

function istNow(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: get('year') + '-' + get('month') + '-' + get('day'), hour: Number(get('hour')), minute: Number(get('minute')) };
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
    const result = await nightlyGenerateCredits(now);
    state.status = 'done';
    state.result = result;
    state.attempts.push({ at: attemptAt, ok: true, error: null });
  } catch (err) {
    state.attempts.push({ at: attemptAt, ok: false, error: err.message });
  }
}

// Explicitly gated on pilot mode (unlike apDailyAttendanceRecomputeService's
// own checkNightlyRecompute, which only checks whether the Upstash
// daily-state store is configured) - this job opens a real MySQL pool,
// so it must never even attempt that before pilot mode is actually on,
// same reasoning as whatsappPollScheduler.js's own comment for the
// daily-attendance recompute wiring.
async function checkNightlyGenerate(now = new Date()) {
  if (!apSqlClient.isPilotModeEnabled()) return;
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

module.exports = { nightlyGenerateCredits, checkNightlyGenerate, getDailyState };
