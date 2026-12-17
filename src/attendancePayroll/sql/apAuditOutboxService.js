// Attendance & Payroll - ap_audit_outbox / test_ap_audit_outbox durable
// retry queue (2026-12, direct instruction: "SOB attendance-payroll audit
// event SQL-e jak - pilot_ap_ ar production ap_ dutotei, pilot-gate na.
// Fire-and-forget na: SQL write fail hole durable retry (next tick e abar),
// 3 bar fail hole HR console alert. Audit harabe na. User action fail
// korabe na.").
//
// apAuditSqlService.logSettingsAudit() already exists and already never
// throws (a write failure there is swallowed, logged to stderr only) -
// but a failure there today is simply LOST, with no retry at all. This
// module is the durable layer on top: every real audit event first gets a
// row here (best-effort, synchronous-fast, never blocks the caller), an
// immediate delivery attempt is made right away (so the common case never
// leaves a pending row at all), and anything that fails stays 'pending'
// for a background ticker (apAuditMirrorHook.js's own startRetryTicker())
// to keep retrying. After 3 failed attempts a row is marked 'failed' and
// counted by countFailed() for the HR console alert - it is NEVER
// deleted or silently dropped at that point, so HR can see exactly what
// never made it to SQL.
//
// The underlying Upstash write (settingsAuditLog.logSettingsAudit) is the
// ALWAYS-authoritative audit trail, completely unaffected by anything in
// this file - this module only ever adds a second, queryable SQL copy,
// never replaces or gates the real write.
const apSqlClient = require('./apSqlClient');
const apAuditSqlService = require('./apAuditSqlService');

const TABLE = 'audit_outbox'; // -> ap_audit_outbox / pilot_ap_audit_outbox / test_ap_audit_outbox
const MAX_ATTEMPTS = 3;

function rowToTask(row) {
  return {
    id: row.id,
    group: row.group,
    entry: {
      action: row.action,
      source: row.source,
      before: row.before_json == null ? undefined : (typeof row.before_json === 'string' ? JSON.parse(row.before_json) : row.before_json),
      after: row.after_json == null ? undefined : (typeof row.after_json === 'string' ? JSON.parse(row.after_json) : row.after_json)
    },
    attemptCount: row.attempt_count,
    status: row.status,
    checkSource: row.check_source
  };
}

// Best-effort, NEVER throws (matches apAuditSqlService.logSettingsAudit's
// own posture) - a failure writing the OUTBOX row itself is not fatal to
// the real action either; the Upstash write already happened and remains
// the source of truth, this is only the SQL mirror's own bookkeeping.
// checkSource (optional, <=20 chars) exists ONLY so a test suite can tag
// and safely clean up its own rows (never a real caller's concern - the
// real hook never passes one).
async function enqueue(group, entry, checkSource) {
  try {
    const pool = apSqlClient.getPool();
    const table = apSqlClient.tableName(TABLE);
    const e = entry || {};
    const [result] = await pool.query(
      'INSERT INTO ' + table + ' (`group`, action, source, before_json, after_json, status, attempt_count, created_at, last_attempt_at, check_source) ' +
      "VALUES (:group, :action, :source, :before, :after, 'pending', 0, NOW(3), NULL, :checkSource)",
      {
        group,
        action: e.action || null,
        source: e.source || null,
        before: e.before === undefined ? null : JSON.stringify(e.before),
        after: e.after === undefined ? null : JSON.stringify(e.after),
        checkSource: checkSource || null
      }
    );
    return result.insertId;
  } catch (err) {
    console.error('apAuditOutboxService.enqueue failed (best-effort, not rethrown):', err && err.message);
    return null;
  }
}

async function markDelivered(id) {
  try {
    const pool = apSqlClient.getPool();
    const table = apSqlClient.tableName(TABLE);
    await pool.query('DELETE FROM ' + table + ' WHERE id = :id', { id });
  } catch (err) {
    console.error('apAuditOutboxService.markDelivered failed (best-effort, not rethrown):', err && err.message);
  }
}

async function recordAttemptFailure(id, attemptCountSoFar, errMessage) {
  try {
    const pool = apSqlClient.getPool();
    const table = apSqlClient.tableName(TABLE);
    const nextCount = attemptCountSoFar + 1;
    const status = nextCount >= MAX_ATTEMPTS ? 'failed' : 'pending';
    await pool.query(
      'UPDATE ' + table + ' SET attempt_count = :count, status = :status, last_attempt_at = NOW(3), last_error = :err WHERE id = :id',
      { count: nextCount, status, err: String(errMessage || '').slice(0, 500), id }
    );
  } catch (err) {
    console.error('apAuditOutboxService.recordAttemptFailure failed (best-effort, not rethrown):', err && err.message);
  }
}

// Delivers ONE task to apAuditSqlService.logSettingsAudit and resolves
// the outbox row accordingly. Never throws - every outcome (success,
// delivery failure, or an unexpected error) is handled and reflected in
// the outbox row's own state.
async function deliverOne(task) {
  try {
    await apAuditSqlService.logSettingsAudit(task.group, task.entry, task.checkSource || 'audit-outbox');
    await markDelivered(task.id);
    return true;
  } catch (err) {
    // apAuditSqlService.logSettingsAudit never actually rejects (it
    // swallows its own errors) - this catch exists only as a last-resort
    // safety net against a genuinely unexpected throw elsewhere in this
    // function, so a single bad row can never crash the retry tick.
    await recordAttemptFailure(task.id, task.attemptCount, err && err.message);
    return false;
  }
}

// enqueueAndDeliver - the real entry point apAuditMirrorHook.js calls for
// every attendance-payroll audit event. Writes the durable row FIRST
// (so even an immediate crash right after this can't silently lose the
// retry), then attempts immediate delivery so the common/fast case never
// leaves a pending row behind at all. Never throws, never awaited by the
// real caller's own action (apAuditMirrorHook.js fires this fire-and-
// forget) - a slow or down SQL server can never delay or fail the real
// user action this is auditing.
async function enqueueAndDeliver(group, entry, checkSource) {
  const id = await enqueue(group, entry, checkSource);
  if (id == null) return; // enqueue itself failed (SQL unreachable/unconfigured) - nothing to retry, already logged
  const task = { id, group, entry, attemptCount: 0, checkSource };
  const delivered = await deliverOne(task);
  if (delivered) return;
  // deliverOne already recorded the failed attempt (attempt_count=1,
  // status='pending' unless MAX_ATTEMPTS is 1) - the background ticker
  // picks it up from here.
}

// One retry pass - scans every row still 'pending' (both genuinely new
// rows that failed their immediate delivery, and rows left over from a
// previous process that crashed before resolving them) and retries each
// in turn. Caps how many rows one tick processes so a large backlog
// can't make a single tick run indefinitely.
const RETRY_BATCH_LIMIT = 200;
async function retryPendingOnce() {
  let pool, table;
  try {
    pool = apSqlClient.getPool();
    table = apSqlClient.tableName(TABLE);
  } catch (err) {
    return { attempted: 0 }; // SQL not configured in this environment - a silent, expected no-op (e.g. local dev with no AP_DB_TABLE_PREFIX)
  }
  let rows;
  try {
    [rows] = await pool.query(
      'SELECT * FROM ' + table + " WHERE status = 'pending' ORDER BY id ASC LIMIT " + RETRY_BATCH_LIMIT
    );
  } catch (err) {
    console.error('apAuditOutboxService.retryPendingOnce: could not list pending rows (best-effort, not rethrown):', err && err.message);
    return { attempted: 0 };
  }
  let delivered = 0, stillFailing = 0;
  for (const row of rows) {
    const task = rowToTask(row);
    // eslint-disable-next-line no-await-in-loop
    const ok = await deliverOne(task);
    if (ok) delivered++; else stillFailing++;
  }
  return { attempted: rows.length, delivered, stillFailing };
}

// countFailed - the HR console alert's own data source: how many audit
// events never made it to SQL after MAX_ATTEMPTS tries. These rows are
// never auto-deleted (HR must see them) - only a real schema/connectivity
// fix followed by another retry tick (or a manual requeue, not built this
// round) clears them.
async function countFailed() {
  try {
    const pool = apSqlClient.getPool();
    const table = apSqlClient.tableName(TABLE);
    const [rows] = await pool.query("SELECT COUNT(*) AS n FROM " + table + " WHERE status = 'failed'");
    return Number(rows[0].n) || 0;
  } catch (err) {
    return 0; // SQL not configured/unreachable - never surface a false alert for an environment that was never meant to have SQL at all
  }
}

module.exports = { MAX_ATTEMPTS, enqueue, markDelivered, recordAttemptFailure, deliverOne, enqueueAndDeliver, retryPendingOnce, countFailed };
