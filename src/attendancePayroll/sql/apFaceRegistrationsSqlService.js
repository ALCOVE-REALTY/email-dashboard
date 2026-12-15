// Attendance & Payroll - ap_face_registrations / test_ap_face_registrations
// SQL-backed service (2026-12, MySQL source-of-truth round, A7 item 3).
//
// METADATA ONLY - CRITICAL CONSTRAINT (enforced structurally, not just by
// convention: this module never accepts or stores a descriptor/photo
// field at all - there is no code path here that could even attempt it).
// The actual AES-256-GCM-encrypted face descriptors (faceTemplateService.js's
// own `templates`/`sfaceTemplates` arrays) stay exactly where they are
// today (the Redis-backed ap-face-template:<empCode> record), completely
// untouched by this module. This table/service exists purely so HR/IT
// can see, in plain MySQL Workbench SELECT *, who is registered, when,
// by whom, how many templates they have on file (a COUNT only), and the
// last reset - never the biometric data itself.
//
// NOT wired into faceTemplateService.js or any route yet (that file is
// left completely untouched, same isolation convention as every other
// store this round) - only reachable today via
// scripts/check-attendance-payroll-sql-face-registrations.js.
const apSqlClient = require('./apSqlClient');

const TABLE = 'face_registrations'; // -> 'ap_face_registrations' / 'test_ap_face_registrations'

function toMs(v) {
  if (v == null) return null;
  return v instanceof Date ? v.getTime() : new Date(v).getTime();
}

function rowToRecord(row) {
  if (!row) return null;
  return {
    empCode: row.emp_code,
    registeredAt: row.registered_at != null ? toMs(row.registered_at) : null,
    registeredBy: row.registered_by || null,
    consentBy: row.consent_by || null,
    consentAt: row.consent_at != null ? toMs(row.consent_at) : null,
    templateCount: Number(row.template_count),
    sfaceTemplateCount: Number(row.sface_template_count),
    lastResetAt: row.last_reset_at != null ? toMs(row.last_reset_at) : null,
    lastResetBy: row.last_reset_by || null,
    checkSource: row.check_source || null
  };
}

// Called on registerFace/re-registerFace - UPSERT (not insert-only),
// mirroring faceTemplateService.registerFace's own "a re-register
// REPLACES the metadata record" shape (registeredAt/registeredBy are
// always the MOST RECENT registration event, same as the Redis record's
// own registeredAt comment). Never touches last_reset_at/by - a
// registration is not a reset, those two columns are only ever written
// by recordReset below.
async function upsertRegistration({ empCode, registeredAt, registeredBy, consentBy, consentAt, templateCount, sfaceTemplateCount }, checkSource) {
  if (!empCode) return { ok: false, error: 'empCode is required.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query(
    'INSERT INTO ' + table + ' (emp_code, registered_at, registered_by, consent_by, consent_at, template_count, sface_template_count, check_source) ' +
    'VALUES (:empCode, :registeredAt, :registeredBy, :consentBy, :consentAt, :templateCount, :sfaceTemplateCount, :checkSource) ' +
    'ON DUPLICATE KEY UPDATE registered_at = VALUES(registered_at), registered_by = VALUES(registered_by), ' +
    'consent_by = VALUES(consent_by), consent_at = VALUES(consent_at), ' +
    'template_count = VALUES(template_count), sface_template_count = VALUES(sface_template_count)',
    {
      empCode,
      registeredAt: registeredAt != null ? new Date(registeredAt) : new Date(),
      registeredBy: registeredBy || null,
      consentBy: consentBy || null,
      consentAt: consentAt != null ? new Date(consentAt) : null,
      templateCount: Number(templateCount) || 0,
      sfaceTemplateCount: Number(sfaceTemplateCount) || 0,
      checkSource: checkSource || null
    }
  );
  return { ok: true, record: await getRegistration(empCode) };
}

// Called on removeFace - persists the reset event (who/when) WITHOUT
// deleting the row, specifically so this history survives a reset/
// re-register cycle, unlike the Redis record (which removeFace deletes
// outright, so the Redis version itself has no memory of a past reset).
// template_count/sface_template_count are zeroed (no templates remain
// on file after a reset) - a later re-registration's own
// upsertRegistration call sets them again.
async function recordReset(empCode, by, at) {
  const existing = await getRegistration(empCode);
  if (!existing) return { ok: false, error: 'No face registration metadata found for that employee.' };
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  await pool.query(
    'UPDATE ' + table + ' SET last_reset_at = :at, last_reset_by = :by, template_count = 0, sface_template_count = 0 WHERE emp_code = :empCode',
    { at: at != null ? new Date(at) : new Date(), by: by || null, empCode }
  );
  return { ok: true, record: await getRegistration(empCode) };
}

async function getRegistration(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode', { empCode });
  return rows.length ? rowToRecord(rows[0]) : null;
}

async function listRegistrations({ limit } = {}) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const n = Math.max(1, Math.min(Number(limit) || 2000, 20000));
  const [rows] = await pool.query('SELECT * FROM ' + table + ' ORDER BY registered_at DESC LIMIT ' + n);
  return rows.map(rowToRecord);
}

module.exports = { upsertRegistration, recordReset, getRegistration, listRegistrations };
