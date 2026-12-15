// Attendance & Payroll - ap_daily_attendance recompute orchestration
// (2026-12, MySQL source-of-truth round, A7 item 4).
//
// This is the engine-driven RECOMPUTE+UPSERT step apDailyAttendanceSqlService.js's
// own header comment flagged as "not yet wired to any recompute trigger"
// (commit 3f1159f). attendanceEngine.js stays the ONE AND ONLY place
// attendance-rule logic lives (direct instruction, 2026-12, unchanged by
// this file) - every function below only calls attendanceEngine.evalDay/
// evalRange and persists whatever it already decided via
// apDailyAttendanceSqlService.upsertRecord, exactly like
// apDailyAttendanceSqlService's own fromEvalDayResult mapping.
//
// WHOLE-PAY-CYCLE RECOMPUTE, NOT JUST THE ONE TRIGGERING DAY (deliberate
// design choice, not scope creep): attendanceEngine.evalRange threads ONE
// grace-occasion counter across a whole range ("graceDays per cycle"
// semantics, see that function's own comment) - recomputing only the
// single day that changed, with a fresh ctx={graceUsed:0}, would silently
// give a DIFFERENT (and wrong) `grace`/`late` verdict than a real payroll
// run over the full cycle would, exactly when a cycle's own grace quota
// is already partly used by an earlier day. Recomputing the FULL pay
// cycle containing the affected date (payCycleService.cycleStartForDate/
// cycleEndForDate - a bounded ~31-day window, same bound every other
// cycle-aware AP feature already uses) keeps every day in that cycle
// internally consistent with each other, which is what actually matters
// for a derived CACHE whose whole point is to mirror the real payroll
// engine's own output. A closed cycle's own figures never change again
// (payCycleService.isDateInClosedCycle's own documented rule) - this
// never recomputes a closed cycle unless something in THIS module's own
// caller explicitly asks it to (nightlyFullRecompute below deliberately
// never touches a closed cycle either, same reasoning).
//
// WIRING NOTE (read before assuming this is "done" end to end): this
// module is a fully self-contained, independently callable orchestration
// layer - it does NOT itself hook into punchService.js/
// leaveRequestService.js/coLedgerService.js/outdoorRequestService.js/
// ruleVersionEngine.js (every real write path that would need to CALL
// the on*() functions below). Those are shared files the main session
// owns (per this round's own "agent never edits a shared file directly"
// rule) and several of them are plausibly being edited concurrently by
// the Late/Grace/OT feature work in the primary checkout - touching them
// from this isolated worktree would risk exactly the kind of conflict
// that rule exists to prevent. The exact one-line call needed at each
// site is handed back to the main session in this round's own final
// report (same "a needed shared-file change is listed back to the main
// session" mechanism already used for the fail-closed write-order list),
// not implemented here.
const attendanceEngine = require('../attendanceEngine');
const payCycleService = require('../payCycleService');
const apDailyAttendanceSqlService = require('./apDailyAttendanceSqlService');
const employeeService = require('../../employeeService');

// Recomputes and upserts EVERY day in the pay cycle containing `dateYmd`
// for one employee - the one real primitive every trigger-shaped wrapper
// below (and the nightly sweep) ultimately calls.
async function recomputeEmployeeRange(empCode, from, to, checkSource) {
  const days = await attendanceEngine.evalRange(empCode, from, to);
  const records = [];
  for (const r of days) {
    const record = apDailyAttendanceSqlService.fromEvalDayResult(empCode, r.date, r);
    await apDailyAttendanceSqlService.upsertRecord(record, checkSource);
    records.push(record);
  }
  return records;
}

async function recomputeCycleContaining(empCode, dateYmd, checkSource) {
  const from = payCycleService.ymd(payCycleService.cycleStartForDate(dateYmd));
  const to = payCycleService.ymd(payCycleService.cycleEndForDate(dateYmd));
  return recomputeEmployeeRange(empCode, from, to, checkSource);
}

// Trigger shape 1/4 - a punch was just recorded. `punchRecord` is the
// exact shape punchService.saveRecord/apPunchesSqlService.saveRecord
// already use ({empCode, shiftDate, ...}) - the hook site only ever
// needs to pass the punch it just saved.
async function onPunchRecorded(punchRecord, checkSource) {
  if (!punchRecord || !punchRecord.empCode || !punchRecord.shiftDate) return [];
  return recomputeCycleContaining(punchRecord.empCode, punchRecord.shiftDate, checkSource);
}

// Trigger shape 2/4 - a leave/WFH or outdoor-duty request was just
// decided (Approved/Rejected/Review all count - a day that WAS Approved
// and is now Rejected needs the SAME recompute as the reverse). Accepts
// either a leave request record ({empCode, from, to}) or an outdoor
// request record (which may carry its own approvedFrom/approvedTo,
// narrower than the originally-requested from/to - the APPROVED range is
// what actually affects attendance, so it's preferred when present).
async function onLeaveOrOutdoorDecided(record, checkSource) {
  if (!record || !record.empCode) return [];
  const from = record.approvedFrom || record.from;
  const to = record.approvedTo || record.to;
  if (!from || !to) return [];
  // A request spanning a pay-cycle boundary touches 2 cycles - recompute
  // each one exactly once (a Set of cycle-start dates dedupes this),
  // never silently stopping at only the first.
  const cycleStarts = new Set();
  for (const ds of attendanceEngine.dateRange(from, to)) {
    cycleStarts.add(payCycleService.ymd(payCycleService.cycleStartForDate(ds)));
  }
  const out = [];
  for (const cycleStart of cycleStarts) {
    out.push(...await recomputeCycleContaining(record.empCode, cycleStart, checkSource));
  }
  return out;
}

// Trigger shape 3/4 - a Comp-off credit was just decided (see
// apCompOffSqlService.decideCredit) - a single earned date, same single-
// cycle recompute as a punch.
async function onCompOffDecided(empCode, dateYmd, checkSource) {
  if (!empCode || !dateYmd) return [];
  return recomputeCycleContaining(empCode, dateYmd, checkSource);
}

// Trigger shape 4/4 - a new rule version was saved (ruleVersionEngine.js)
// with a given effectiveFrom date. Every affected employee is recomputed
// from effectiveFrom through TODAY (never further back - a rule only
// ever applies from its own effective date forward, and never further
// forward than today - a future date has no real punch data yet, and
// will be covered by the nightly sweep once it actually arrives).
// `empCodes` is deliberately a required, explicit list (every employee
// the new version actually assigns/affects) rather than "every employee
// in the company" - the caller (ruleVersionEngine.js, once wired) already
// knows exactly who a given version's shift/policy assignments cover.
async function onRuleVersionChanged(effectiveFromYmd, empCodes, checkSource) {
  if (!effectiveFromYmd || !Array.isArray(empCodes) || !empCodes.length) return [];
  const today = payCycleService.ymd(new Date());
  const to = effectiveFromYmd > today ? effectiveFromYmd : today;
  const out = [];
  for (const empCode of empCodes) {
    out.push(...await recomputeEmployeeRange(empCode, effectiveFromYmd, to, checkSource));
  }
  return out;
}

// Nightly full-recompute catch-all - bounded to the CURRENT (still-open)
// pay cycle only, every ACTIVE employee. A closed cycle's own figures
// never change again (payCycleService.isDateInClosedCycle), so there is
// nothing to gain by re-sweeping one nightly - this intentionally never
// does. Exposed separately from the scheduler-tick-callable
// checkNightlyRecompute below so a test (or a manual one-off run) can
// call it directly without needing the daily-state-machine's own
// window/lock/retry plumbing.
async function nightlyFullRecompute(now, checkSource) {
  now = now || new Date();
  const from = payCycleService.currentCycleStartYmd(now);
  const to = payCycleService.ymd(payCycleService.cycleEndForDate(now));
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const activeCodes = (employees || []).filter((e) => e.status === 'ACTIVE').map((e) => e.employeeId);
  const results = { employeesProcessed: 0, daysUpserted: 0, errors: [] };
  for (const empCode of activeCodes) {
    try {
      const recs = await recomputeEmployeeRange(empCode, from, to, checkSource);
      results.employeesProcessed++;
      results.daysUpserted += recs.length;
    } catch (err) {
      results.errors.push({ empCode, error: err && err.message });
    }
  }
  return results;
}

// Idempotent daily state-machine wrapper, copying
// apPilotSqlBackupService.js's own convention EXACTLY (same IST window/
// max-attempts/retry-gap/run-lock shape, see that file's own comments for
// the full reasoning) - kept under its OWN state/lock keys so this job's
// schedule never interferes with the pilot MySQL backup's or the general
// store backup's own daily state. NOT wired into whatsappPollScheduler.js's
// tick here (see this file's own top "WIRING NOTE") - the one-line
// addition needed there is handed back to the main session in this
// round's own final report, exactly like apPilotSqlBackupService.checkDailyBackup's
// own existing line.
const DAILY_STATE_KEY = 'ap-daily-attendance-recompute-daily-state';
const DAILY_WINDOW_START_HOUR = 1;
const DAILY_WINDOW_END_HOUR = 5;
const DAILY_MAX_ATTEMPTS = 3;
const DAILY_RETRY_GAP_MS = 30 * 60 * 1000;
const DAILY_RUN_LOCK_KEY = 'ap-daily-attendance-recompute-daily-run-lock';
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
    const result = await nightlyFullRecompute(now);
    state.status = 'done';
    state.result = result;
    state.attempts.push({ at: attemptAt, ok: true, error: null });
  } catch (err) {
    state.attempts.push({ at: attemptAt, ok: false, error: err.message });
  }
}

// Instant no-op with no Upstash configured, same posture as
// apPilotSqlBackupService.checkDailyBackup - safe to wire into the
// scheduler tick even before this is otherwise exercised.
async function checkNightlyRecompute(now = new Date()) {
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

module.exports = {
  recomputeEmployeeRange, recomputeCycleContaining,
  onPunchRecorded, onLeaveOrOutdoorDecided, onCompOffDecided, onRuleVersionChanged,
  nightlyFullRecompute, checkNightlyRecompute, getDailyState
};
