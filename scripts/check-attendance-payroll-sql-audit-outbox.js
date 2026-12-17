// Attendance & Payroll - audit-to-SQL durable retry: test suite for
// src/attendancePayroll/sql/apAuditOutboxService.js (2026-12, direct
// instruction: "SQL fail hole durable retry - pending table, next tick -
// 3 bar fail hole HR console alert").
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_audit_outbox`/
// `test_ap_audit` tables - refuses outright (exit 1, before opening any
// connection) unless AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND
// AP_SQL_TEST_MODE=1 (never AP_LOCAL_STORE), same pairing every other
// check-attendance-payroll-sql-*.js suite requires. SKIPS cleanly
// (exit 0) with no real AP_SQL_* credentials configured - never
// fabricates a result.
//
// Needs scripts/ap-audit-schema-setup.js run first (creates both tables,
// idempotent) - a suite failure with ER_NO_SUCH_TABLE means that step
// hasn't been run yet for this prefix, not a real bug here.
//
// Every row this suite writes is tagged check_source=CHECK_SOURCE and
// cleaned up by that exact tag at both the START (in case a previous run
// crashed mid-test) and the END of this run - never a TRUNCATE.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
function describeError(err) {
  if (err && err.name === 'AggregateError' && Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => (e && (e.code || e.message)) || String(e)).join('; ');
  }
  return (err && (err.code ? err.code + ' - ' : '') + (err.message || String(err))) || 'unknown error';
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + describeError(err) + ')'); console.log('[FAIL]', label, '- threw:', describeError(err)); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const CHECK_SOURCE = 'agent-ap-outbox'; // 16 chars, under VARCHAR(20)
const GROUP = 'attendance-payroll-agent-outbox-check';

async function main() {
  console.log('='.repeat(70));
  console.log('AP audit outbox SQL service - test_ap_audit_outbox / test_ap_audit ONLY');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_audit_outbox connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_audit_outbox integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apAuditOutboxService = require('../src/attendancePayroll/sql/apAuditOutboxService');
  const apAuditSqlService = require('../src/attendancePayroll/sql/apAuditSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('audit_outbox') + ' + ' + apSqlClient.tableName('audit') + '.');

  const pool = apSqlClient.getPool();
  const outboxTable = apSqlClient.tableName('audit_outbox');
  const auditTable = apSqlClient.tableName('audit');
  async function cleanup() {
    await pool.query('DELETE FROM ' + outboxTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
    await pool.query('DELETE FROM ' + auditTable + ' WHERE check_source IN (:cs1, :cs2)', { cs1: CHECK_SOURCE, cs2: 'audit-outbox' });
  }

  try {
    await cleanup();

    console.log('-'.repeat(70));
    console.log('enqueueAndDeliver - the common/fast case (SQL healthy) never leaves a pending row behind');
    console.log('-'.repeat(70));
    await checkAsync('a healthy SQL mirror delivers immediately - the real audit row lands in `audit`, no row left in `audit_outbox`', async () => {
      const entry = { action: 'created', before: null, after: { empCode: 'OUTBX1' }, source: 'owner@test.local' };
      await apAuditOutboxService.enqueueAndDeliver(GROUP, entry, CHECK_SOURCE);
      const [outboxRows] = await pool.query('SELECT * FROM ' + outboxTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
      const [auditRows] = await pool.query('SELECT * FROM ' + auditTable + ' WHERE check_source = :cs AND emp_code = :emp', { cs: CHECK_SOURCE, emp: 'OUTBX1' });
      return outboxRows.length === 0 && auditRows.length === 1 && auditRows[0].group === GROUP;
    });

    console.log('-'.repeat(70));
    console.log('Durable retry - a failed immediate delivery stays pending, a later retry tick delivers it');
    console.log('-'.repeat(70));
    const origLogSettingsAudit = apAuditSqlService.logSettingsAudit;
    await checkAsync('a SIMULATED SQL failure on the immediate attempt leaves a real, durable PENDING row (never silently lost)', async () => {
      apAuditSqlService.logSettingsAudit = async () => { throw new Error('simulated SQL failure'); };
      try {
        await apAuditOutboxService.enqueueAndDeliver(GROUP, { action: 'created', after: { empCode: 'OUTBX2' }, source: 'owner@test.local' }, CHECK_SOURCE);
      } finally { apAuditSqlService.logSettingsAudit = origLogSettingsAudit; }
      const [rows] = await pool.query('SELECT * FROM ' + outboxTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
      return rows.length === 1 && rows[0].status === 'pending' && rows[0].attempt_count === 1;
    });
    await checkAsync('a later retry tick (SQL healthy again) delivers the pending row and removes it from the outbox', async () => {
      const result = await apAuditOutboxService.retryPendingOnce();
      const [outboxRows] = await pool.query('SELECT * FROM ' + outboxTable + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
      const [auditRows] = await pool.query('SELECT * FROM ' + auditTable + ' WHERE check_source = :cs AND emp_code = :emp', { cs: CHECK_SOURCE, emp: 'OUTBX2' });
      return result.delivered >= 1 && outboxRows.length === 0 && auditRows.length === 1;
    });

    console.log('-'.repeat(70));
    console.log('3 consecutive failures - marked failed, never silently dropped, counted for the HR alert');
    console.log('-'.repeat(70));
    await checkAsync('3 consecutive failed delivery attempts mark the row "failed" (not deleted, not left "pending" forever)', async () => {
      apAuditSqlService.logSettingsAudit = async () => { throw new Error('simulated SQL failure'); };
      try {
        await apAuditOutboxService.enqueueAndDeliver(GROUP, { action: 'created', after: { empCode: 'OUTBX3' }, source: 'owner@test.local' }, CHECK_SOURCE); // attempt 1
        await apAuditOutboxService.retryPendingOnce(); // attempt 2
        await apAuditOutboxService.retryPendingOnce(); // attempt 3 -> failed
      } finally { apAuditSqlService.logSettingsAudit = origLogSettingsAudit; }
      const [rows] = await pool.query('SELECT * FROM ' + outboxTable + ' WHERE check_source = :cs AND status = :st', { cs: CHECK_SOURCE, st: 'failed' });
      return rows.length === 1 && rows[0].attempt_count === 3;
    });
    await checkAsync('countFailed() reflects the real failed row - the HR console alert\'s own data source', async () => {
      const n = await apAuditOutboxService.countFailed();
      return n >= 1;
    });
    await checkAsync('a failed row is NEVER picked up by another retry tick (no infinite retry loop) - SQL healthy again, but attempt_count/status stay exactly as they were', async () => {
      const before = (await pool.query('SELECT attempt_count, status FROM ' + outboxTable + ' WHERE check_source = :cs AND status = :st', { cs: CHECK_SOURCE, st: 'failed' }))[0][0];
      await apAuditOutboxService.retryPendingOnce();
      const after = (await pool.query('SELECT attempt_count, status FROM ' + outboxTable + ' WHERE check_source = :cs AND status = :st', { cs: CHECK_SOURCE, st: 'failed' }))[0][0];
      return before.attempt_count === after.attempt_count && before.status === after.status;
    });

    console.log('-'.repeat(70));
    console.log('enqueue() itself - never throws, even against a nonsense group/entry shape');
    console.log('-'.repeat(70));
    await checkAsync('enqueue() with a minimal entry (no before/after/source) never throws, still writes a usable row', async () => {
      const id = await apAuditOutboxService.enqueue(GROUP, { action: 'x' }, CHECK_SOURCE);
      const ok = id != null;
      if (id != null) await apAuditOutboxService.markDelivered(id); // cleanup this one row directly
      return ok;
    });
  } finally {
    await cleanup();
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (skipped ? ', ' + skipped + ' skipped' : ''));
  if (failures.length) { console.log('Failures:'); failures.forEach((f) => console.log(' - ' + f)); }
}

main()
  .catch((err) => { console.error('Suite crashed:', err); fail++; failures.push('suite crashed: ' + err.message); })
  .finally(() => { process.exit(fail ? 1 : 0); });
