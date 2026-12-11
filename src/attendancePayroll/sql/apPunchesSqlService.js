// Attendance & Payroll - ap_punches / test_ap_punches SQL-backed service
// (2026-12, SQL driver/migration round, normalized-stores pass).
//
// Mirrors punchService.js's own record-level read/write surface exactly
// (saveRecord/getRecord/listRecords/listForEmployee - the ONLY 4
// functions punchService.js itself actually calls on its Redis-backed
// store; every other exported function in that file - recordPunch, the
// face-lock/calibration helpers, etc. - is business logic built ON TOP
// of these 4 and stays completely unchanged by this module). Per
// docs/attendance-payroll/sql/004_normalized_stores_DESIGN_ONLY.md
// section 1: ap_punches is INSERT-ONLY (handover §9) - there is
// deliberately no update/delete function here, same as the Redis
// version.
//
// Two NEW, additive, indexed query helpers (listForEmployeeInRange /
// listInRange) are also exported - these did not exist on the Redis
// version at all (it has no way to ask "just this date range" without
// pulling every row first) and are what idx_punches_emp_shiftdate /
// idx_punches_server_ts actually exist for, per the design doc's own
// "why these 4 don't fit the generic KV table" reasoning. Nothing in
// punchService.js calls them today - they are offered for whenever a
// report/export path is cut over, not required by the existing surface.
//
// NOT wired into punchService.js or any route yet - only reachable today
// via scripts/check-attendance-payroll-sql-punches.js. punchService.js
// itself is one of this round's 5 forbidden shared files and is not
// touched here.
const apSqlClient = require('./apSqlClient');

const TABLE = 'punches'; // -> apSqlClient.tableName('punches') = 'ap_punches' or 'test_ap_punches'
// A genuinely unbounded SELECT (no date range, no limit) is never issued
// even when a caller asks listRecords() with zero options, unlike the
// Redis version's real smembers()+mget() over every punch ever made -
// this is the ONE deliberate behavioral difference from the Redis
// original, called out explicitly in this round's final report. A
// caller that genuinely needs more than this must pass an explicit,
// larger `limit` (still capped at MAX_LIST_LIMIT) or use listInRange.
const DEFAULT_LIST_LIMIT = 2000;
const MAX_LIST_LIMIT = 20000;

function toMs(v) {
  if (v == null) return null;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}
function dateColumnToYmd(value) {
  if (value instanceof Date) {
    return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  }
  return String(value).slice(0, 10);
}

// Reconstructs punchService.js's own nested record shape ({..., face:
// {score, dist, liveScore, livenessMode, challenge, spoofSuspected,
// frameConsistencyMax}}) from the flat SQL row - so a caller that was
// written against the Redis record shape sees an IDENTICAL object back.
function rowToRecord(row) {
  if (!row) return null;
  return {
    id: row.id,
    empCode: row.emp_code,
    type: row.type,
    serverTs: toMs(row.server_ts),
    shiftDate: dateColumnToYmd(row.shift_date),
    lat: Number(row.lat),
    lng: Number(row.lng),
    accuracyM: row.accuracy_m == null ? null : Number(row.accuracy_m),
    mode: row.mode,
    officeId: row.office_id || null,
    distanceM: row.distance_m == null ? null : Number(row.distance_m),
    outdoorAccessId: row.outdoor_access_id || null,
    duty: row.duty || null,
    site: row.site || null,
    face: {
      score: row.face_score == null ? null : Number(row.face_score),
      dist: row.face_dist == null ? null : Number(row.face_dist),
      liveScore: row.live_score == null ? null : Number(row.live_score),
      livenessMode: row.liveness_mode || null,
      challenge: row.challenge_direction ? { direction: row.challenge_direction, passed: Boolean(row.challenge_passed) } : null,
      spoofSuspected: Boolean(row.spoof_suspected),
      frameConsistencyMax: row.frame_consistency_max == null ? null : Number(row.frame_consistency_max)
    },
    clientTimestamp: toMs(row.client_timestamp),
    checkSource: row.check_source || null
  };
}

// INSERT-ONLY, same as punchService.saveRecord - never an UPDATE/UPSERT,
// by design (handover §9's "no update or delete function here, for any
// role"). A duplicate id (should never happen - newId() is
// time+random-based) throws rather than silently overwriting, which is
// the CORRECT behavior for an insert-only audit-grade table (the Redis
// version's plain `set()` would silently overwrite instead - a real,
// deliberate behavioral improvement, not a bug, called out in the final
// report).
async function saveRecord(record, checkSource) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const face = record.face || {};
  await pool.query(
    'INSERT INTO ' + table + ' (id, emp_code, type, server_ts, shift_date, lat, lng, accuracy_m, mode, office_id, ' +
    'distance_m, outdoor_access_id, duty, site, face_score, face_dist, live_score, liveness_mode, challenge_direction, ' +
    'challenge_passed, spoof_suspected, frame_consistency_max, client_timestamp, check_source) VALUES ' +
    '(:id, :empCode, :type, :serverTs, :shiftDate, :lat, :lng, :accuracyM, :mode, :officeId, :distanceM, :outdoorAccessId, ' +
    ':duty, :site, :faceScore, :faceDist, :liveScore, :livenessMode, :challengeDirection, :challengePassed, :spoofSuspected, ' +
    ':frameConsistencyMax, :clientTimestamp, :checkSource)',
    {
      id: record.id, empCode: record.empCode, type: record.type,
      serverTs: new Date(record.serverTs), shiftDate: record.shiftDate,
      lat: record.lat, lng: record.lng, accuracyM: record.accuracyM != null ? record.accuracyM : null,
      mode: record.mode, officeId: record.officeId || null, distanceM: record.distanceM != null ? record.distanceM : null,
      outdoorAccessId: record.outdoorAccessId || null, duty: record.duty || null, site: record.site || null,
      faceScore: face.score != null ? face.score : null, faceDist: face.dist != null ? face.dist : null,
      liveScore: face.liveScore != null ? face.liveScore : null, livenessMode: face.livenessMode || null,
      challengeDirection: face.challenge ? face.challenge.direction : null,
      challengePassed: face.challenge ? (face.challenge.passed ? 1 : 0) : null,
      spoofSuspected: face.spoofSuspected ? 1 : 0,
      frameConsistencyMax: face.frameConsistencyMax != null ? face.frameConsistencyMax : null,
      clientTimestamp: record.clientTimestamp != null ? new Date(record.clientTimestamp) : null,
      checkSource: checkSource || null
    }
  );
  return record;
}

async function getRecord(id) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE id = :id', { id });
  return rows.length ? rowToRecord(rows[0]) : null;
}

// Same signature/sort order as punchService.listRecords() (newest first
// by serverTs) - bounded by DEFAULT_LIST_LIMIT/MAX_LIST_LIMIT, see the
// comment on those constants above for why this one deliberately differs
// from the Redis original's true-unbounded scan.
async function listRecords({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY server_ts DESC LIMIT ' + n);
  return rows.map(rowToRecord);
}

// Same signature as punchService.listForEmployee(empCode, {limit}) - now
// a real indexed query (idx_punches_emp_shiftdate) instead of an
// application-side filter over every punch ever made.
async function listForEmployee(empCode, { limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT));
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE emp_code = :empCode ORDER BY server_ts DESC LIMIT ' + n,
    { empCode }
  );
  return rows.map(rowToRecord);
}

// NEW (not on the Redis version) - real date-ranged query for one
// employee, for a report/export path once cut over. `from`/`to` are
// inclusive shift_date strings ('YYYY-MM-DD').
async function listForEmployeeInRange(empCode, from, to) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE emp_code = :empCode AND shift_date BETWEEN :from AND :to ORDER BY server_ts ASC',
    { empCode, from, to }
  );
  return rows.map(rowToRecord);
}

// NEW (not on the Redis version) - real date-ranged query across every
// employee, for a company-wide report/export path once cut over.
async function listInRange(from, to, { limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || MAX_LIST_LIMIT, MAX_LIST_LIMIT));
  const [rows] = await pool.query(
    'SELECT * FROM ' + table + ' WHERE shift_date BETWEEN :from AND :to ORDER BY server_ts ASC LIMIT ' + n,
    { from, to }
  );
  return rows.map(rowToRecord);
}

module.exports = {
  saveRecord, getRecord, listRecords, listForEmployee,
  listForEmployeeInRange, listInRange
};
