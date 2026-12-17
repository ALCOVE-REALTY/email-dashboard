// Attendance & Payroll - apAuditMirrorHook.js (2026-12, direct
// instruction: "sob attendance-payroll audit event SQL-e jak, pilot-gate
// na, fire-and-forget na - durable retry, 3 bar fail hole alert, user
// action fail korabe na"). Covers the WRAPPING/hook logic itself
// (install, prefix scoping, fire-and-forget, idempotency, the retry
// ticker's own overlap guard) with mocked apAuditOutboxService calls -
// no real SQL connection needed for any of this. The real SQL-backed
// apAuditOutboxService.js behavior (enqueue/deliver/retry/countFailed
// against a real `audit_outbox` table) has its own real-SQL-only suite,
// check-attendance-payroll-sql-audit-outbox.js.
// Fully deterministic, zero real Redis/SQL/Sheets/Drive calls. Run with
// `node scripts/check-attendance-payroll-audit-mirror-hook.js`.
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

async function main() {
  const settingsAuditLog = require('../src/aiAssistant/settingsAuditLog');
  const apAuditOutboxService = require('../src/attendancePayroll/sql/apAuditOutboxService');
  const apAuditMirrorHook = require('../src/attendancePayroll/apAuditMirrorHook');

  const origSettingsLog = settingsAuditLog.logSettingsAudit;
  const origEnqueueAndDeliver = apAuditOutboxService.enqueueAndDeliver;
  const origRetryPendingOnce = apAuditOutboxService.retryPendingOnce;

  let settingsLogCalls = [];
  let mirrorCalls = [];
  let settingsLogShouldThrow = false;
  settingsAuditLog.logSettingsAudit = async (group, entry) => {
    settingsLogCalls.push({ group, entry });
    if (settingsLogShouldThrow) throw new Error('simulated Upstash failure');
    return { ok: true };
  };
  apAuditOutboxService.enqueueAndDeliver = async (group, entry) => {
    mirrorCalls.push({ group, entry });
  };

  function reset() {
    settingsLogCalls = []; mirrorCalls = []; settingsLogShouldThrow = false;
  }

  try {
    console.log('='.repeat(70));
    console.log('install() - wraps settingsAuditLog.logSettingsAudit, scoped to attendance-payroll-* groups only');
    console.log('='.repeat(70));

    apAuditMirrorHook.resetForTests();
    apAuditMirrorHook.install();

    await checkAsync('a real AP group (attendance-payroll-leave-requests) - the original Upstash write still happens exactly as before', async () => {
      reset();
      await settingsAuditLog.logSettingsAudit('attendance-payroll-leave-requests', { action: 'created' });
      return settingsLogCalls.length === 1 && settingsLogCalls[0].group === 'attendance-payroll-leave-requests';
    });
    await checkAsync('a real AP group ALSO triggers the SQL mirror (apAuditOutboxService.enqueueAndDeliver), with the exact same group/entry', async () => {
      reset();
      const entry = { action: 'created', before: null, after: { empCode: 'E1' }, source: 'owner@test.local' };
      await settingsAuditLog.logSettingsAudit('attendance-payroll-leave-requests', entry);
      return mirrorCalls.length === 1 && mirrorCalls[0].group === 'attendance-payroll-leave-requests' && mirrorCalls[0].entry === entry;
    });
    await checkAsync('a NON-AP group (e.g. a company-details/letter-settings store) is COMPLETELY unaffected - Upstash write happens, SQL mirror is NEVER called', async () => {
      reset();
      await settingsAuditLog.logSettingsAudit('company-details', { action: 'updated' });
      return settingsLogCalls.length === 1 && mirrorCalls.length === 0;
    });
    await checkAsync('a group that merely CONTAINS "attendance-payroll-" but does not START with it is never mirrored (exact prefix match, not a loose substring check)', async () => {
      reset();
      await settingsAuditLog.logSettingsAudit('not-attendance-payroll-anything', { action: 'x' });
      return mirrorCalls.length === 0;
    });
    await checkAsync('install() is idempotent - calling it a second time never double-wraps (a real AP call still only reaches the mirror ONCE, not twice)', async () => {
      reset();
      apAuditMirrorHook.install();
      apAuditMirrorHook.install();
      await settingsAuditLog.logSettingsAudit('attendance-payroll-holidays', { action: 'added' });
      return mirrorCalls.length === 1;
    });

    console.log('='.repeat(70));
    console.log('Fire-and-forget - a down/slow/throwing SQL mirror NEVER fails or blocks the real caller\'s own Upstash-backed action');
    console.log('='.repeat(70));
    await checkAsync('the real caller\'s own await resolves successfully even if the SQL mirror call throws synchronously', async () => {
      reset();
      apAuditOutboxService.enqueueAndDeliver = () => { throw new Error('simulated mirror throw'); };
      let threw = false;
      try { await settingsAuditLog.logSettingsAudit('attendance-payroll-policy', { action: 'x' }); }
      catch (err) { threw = true; }
      apAuditOutboxService.enqueueAndDeliver = async (group, entry) => { mirrorCalls.push({ group, entry }); };
      return threw === false;
    });
    await checkAsync('the real caller\'s own await resolves successfully even if the SQL mirror returns a REJECTED promise', async () => {
      reset();
      apAuditOutboxService.enqueueAndDeliver = async () => { throw new Error('simulated mirror rejection'); };
      let threw = false;
      try { await settingsAuditLog.logSettingsAudit('attendance-payroll-policy', { action: 'x' }); }
      catch (err) { threw = true; }
      apAuditOutboxService.enqueueAndDeliver = async (group, entry) => { mirrorCalls.push({ group, entry }); };
      return threw === false;
    });
    await checkAsync('a genuinely failing real Upstash write (the original, unmodified behavior) still throws exactly as before - the hook never swallows a REAL audit-trail failure, only its own SQL-mirror side effect', async () => {
      reset();
      settingsLogShouldThrow = true;
      let threw = false;
      try { await settingsAuditLog.logSettingsAudit('attendance-payroll-policy', { action: 'x' }); }
      catch (err) { threw = true; }
      return threw === true;
    });

    console.log('='.repeat(70));
    console.log('startRetryTicker() - periodic retry, overlap guard, never started twice');
    console.log('='.repeat(70));
    await checkAsync('startRetryTicker() calls apAuditOutboxService.retryPendingOnce() on each tick', async () => {
      apAuditMirrorHook.stopRetryTicker();
      let retryCalls = 0;
      let resolveRetry;
      apAuditOutboxService.retryPendingOnce = async () => { retryCalls++; return new Promise((r) => { resolveRetry = r; }); };
      const fakeTimers = [];
      const fakeSetInterval = (fn, ms) => { const id = { fn, ms }; fakeTimers.push(id); return id; };
      apAuditMirrorHook.startRetryTicker({ setIntervalFn: fakeSetInterval, intervalMs: 1000 });
      fakeTimers[0].fn();
      await Promise.resolve(); // let the microtask queue flush so retryPendingOnce() actually starts
      resolveRetry({ attempted: 0 });
      apAuditMirrorHook.stopRetryTicker();
      return retryCalls === 1;
    });
    await checkAsync('the overlap guard skips a new tick while the previous one is still running (a slow/large retry batch is never run twice at once)', async () => {
      apAuditMirrorHook.stopRetryTicker();
      let retryCalls = 0;
      let resolveRetry;
      apAuditOutboxService.retryPendingOnce = async () => { retryCalls++; return new Promise((r) => { resolveRetry = r; }); };
      const fakeTimers = [];
      const fakeSetInterval = (fn, ms) => { const id = { fn, ms }; fakeTimers.push(id); return id; };
      apAuditMirrorHook.startRetryTicker({ setIntervalFn: fakeSetInterval, intervalMs: 1000 });
      fakeTimers[0].fn(); // first tick starts, still in flight (never resolved yet)
      await Promise.resolve();
      fakeTimers[0].fn(); // second tick fires while the first is still running - must be skipped
      await Promise.resolve();
      resolveRetry({ attempted: 0 });
      apAuditMirrorHook.stopRetryTicker();
      return retryCalls === 1;
    });
    await checkAsync('startRetryTicker() is idempotent - calling it twice never starts a second overlapping ticker', async () => {
      apAuditMirrorHook.stopRetryTicker();
      const fakeTimers = [];
      const fakeSetInterval = (fn, ms) => { const id = { fn, ms }; fakeTimers.push(id); return id; };
      apAuditMirrorHook.startRetryTicker({ setIntervalFn: fakeSetInterval, intervalMs: 1000 });
      apAuditMirrorHook.startRetryTicker({ setIntervalFn: fakeSetInterval, intervalMs: 1000 });
      apAuditMirrorHook.stopRetryTicker();
      return fakeTimers.length === 1;
    });
  } finally {
    settingsAuditLog.logSettingsAudit = origSettingsLog;
    apAuditOutboxService.enqueueAndDeliver = origEnqueueAndDeliver;
    apAuditOutboxService.retryPendingOnce = origRetryPendingOnce;
    apAuditMirrorHook.resetForTests();
  }

  console.log('='.repeat(70));
  console.log(`${pass}/${pass + fail} passed`);
  if (fail) { console.log('FAILED:'); failures.forEach((f) => console.log(' -', f)); }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error('Suite crashed:', err); process.exit(1); });
