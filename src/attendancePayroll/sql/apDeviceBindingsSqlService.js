// Attendance & Payroll - ap_device_bindings / ap_device_owners (test_ap_*
// equivalents) SQL-backed service (2026-12, MySQL source-of-truth round,
// A7 item 2).
//
// Mirrors deviceBindingService.js's own STORAGE surface only
// (getBinding/getDeviceOwner/saveBinding/touchLastLogin/claimDeviceOwner/
// resetBinding) - same "mirror the real file's own public surface"
// convention apPunchesSqlService.js/apAuditSqlService.js already
// established. Everything else in that file (the anti-buddy-punching
// decision logic in checkDeviceAndMaybeBind, employeeService lookups,
// settingsAuditLog writes, the device-label/user-agent parsing helper,
// the HR-facing listDeviceRows/listBlockedLoginAttempts display
// aggregation) is BUSINESS LOGIC built on top of this storage, and stays
// completely unchanged/untouched in that Redis-backed file - this module
// does not reimplement any of it.
//
// claimDeviceOwner mirrors the Redis version's `SET ... NX` atomic claim
// (deviceBindingService.js's own "store-level compare-and-set, not an
// in-process mutex" fix) using a real SQL equivalent: `INSERT IGNORE`
// into the device_owners table's own PRIMARY KEY (device_id) - two
// concurrent callers racing the same brand-new deviceId can only ever
// have ONE insert actually land (affectedRows === 1); the loser's own
// INSERT IGNORE silently no-ops (affectedRows === 0), exactly like the
// loser of a Redis SET NX reads back `null` instead of 'OK' - correct
// regardless of how many server instances/processes are running, same
// reasoning as the Redis original.
//
// NOT wired into deviceBindingService.js or any route yet (that file is
// left completely untouched) - only reachable today via
// scripts/check-attendance-payroll-sql-device-bindings.js.
const apSqlClient = require('./apSqlClient');

const BINDINGS_TABLE = 'device_bindings'; // -> 'ap_device_bindings' / 'test_ap_device_bindings'
const OWNERS_TABLE = 'device_owners'; // -> 'ap_device_owners' / 'test_ap_device_owners'

function toMs(v) {
  if (v == null) return null;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}

function rowToBinding(row) {
  if (!row) return null;
  return {
    empCode: row.emp_code,
    deviceId: row.device_id,
    boundAt: toMs(row.bound_at),
    lastLoginAt: row.last_login_at != null ? toMs(row.last_login_at) : null,
    by: row.by || null,
    userAgent: row.user_agent || null,
    checkSource: row.check_source || null
  };
}

async function getBinding(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(BINDINGS_TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode', { empCode });
  return rows.length ? rowToBinding(rows[0]) : null;
}

async function getDeviceOwner(deviceId) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(OWNERS_TABLE);
  const [rows] = await pool.query('SELECT emp_code FROM ' + table + ' WHERE device_id = :deviceId', { deviceId });
  return rows.length ? rows[0].emp_code : null;
}

// Writes BOTH the binding row and the reverse device-owner index in one
// transaction - mirrors the Redis version's own two-key saveBinding
// (BINDING_PREFIX + DEVICE_OWNER_PREFIX), kept atomic together so a
// crash between the two writes never leaves one without the other.
async function saveBinding(empCode, deviceId, by, userAgent) {
  const pool = apSqlClient.getPool();
  const bindingsTable = apSqlClient.tableName(BINDINGS_TABLE);
  const ownersTable = apSqlClient.tableName(OWNERS_TABLE);
  const now = new Date();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT INTO ' + bindingsTable + ' (emp_code, device_id, bound_at, last_login_at, `by`, user_agent, check_source) VALUES (?, ?, ?, ?, ?, ?, NULL) ' +
      'ON DUPLICATE KEY UPDATE device_id = VALUES(device_id), bound_at = VALUES(bound_at), last_login_at = VALUES(last_login_at), `by` = VALUES(`by`), user_agent = VALUES(user_agent)',
      [empCode, deviceId, now, now, by || null, userAgent || null]
    );
    await conn.query(
      'INSERT INTO ' + ownersTable + ' (device_id, emp_code, check_source) VALUES (?, ?, NULL) ON DUPLICATE KEY UPDATE emp_code = VALUES(emp_code)',
      [deviceId, empCode]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return getBinding(empCode);
}

// Refreshes lastLoginAt/userAgent on an ALREADY-bound, matching-device
// login - never touches bound_at/device_id, same as the Redis version's
// own touchLastLogin. A no-op (returns null) when no binding exists yet,
// matching the Redis original.
async function touchLastLogin(empCode, userAgent) {
  const existing = await getBinding(empCode);
  if (!existing) return null;
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(BINDINGS_TABLE);
  await pool.query(
    'UPDATE ' + table + ' SET last_login_at = :now, user_agent = :userAgent WHERE emp_code = :empCode',
    { now: new Date(), userAgent: userAgent || existing.userAgent || null, empCode }
  );
  return getBinding(empCode);
}

// Atomic claim - see this file's own header comment. Returns true only
// for the caller whose INSERT actually landed (a genuine first claim);
// false for a deviceId already owned by anyone (including a genuinely
// concurrent duplicate claim from the SAME empCode - the caller is
// expected to re-read getDeviceOwner() afterward to tell the two apart,
// exactly like the Redis version's own checkDeviceAndMaybeBind does).
async function claimDeviceOwner(deviceId, empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(OWNERS_TABLE);
  const [result] = await pool.query(
    'INSERT IGNORE INTO ' + table + ' (device_id, emp_code, check_source) VALUES (:deviceId, :empCode, NULL)',
    { deviceId, empCode }
  );
  return result.affectedRows === 1;
}

// Storage-level reset only - clears the binding AND its reverse
// device-owner index in one transaction. Session revocation/audit
// logging/employeeService validation stay deviceBindingService.js's own
// job, same isolation convention as every other store this round.
async function resetBinding(empCode) {
  const pool = apSqlClient.getPool();
  const bindingsTable = apSqlClient.tableName(BINDINGS_TABLE);
  const ownersTable = apSqlClient.tableName(OWNERS_TABLE);
  const before = await getBinding(empCode);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM ' + bindingsTable + ' WHERE emp_code = ?', [empCode]);
    if (before && before.deviceId) {
      await conn.query('DELETE FROM ' + ownersTable + ' WHERE device_id = ?', [before.deviceId]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { ok: true, before };
}

// Plain listing - the exact shape Workbench's own `SELECT * FROM
// ap_device_bindings` already gives directly; offered here only for
// test/programmatic convenience, bounded same as every other list
// function in this round.
async function listBindings({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(BINDINGS_TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 2000, 20000));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY bound_at DESC LIMIT ' + n);
  return rows.map(rowToBinding);
}

module.exports = {
  getBinding, getDeviceOwner, saveBinding, touchLastLogin, claimDeviceOwner, resetBinding, listBindings
};
