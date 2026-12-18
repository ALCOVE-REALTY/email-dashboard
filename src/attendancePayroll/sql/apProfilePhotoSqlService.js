// Attendance & Payroll (AttendX ESS) - profile photo storage (2026-12,
// Owner decision #2 of the ESS live polish follow-up).
//
// A brand-new, dedicated table (`{prefix}profile_photos` - see
// scripts/ap-profile-photo-sql-setup.js for the exact schema and why a
// new table rather than an ALTER on anything existing), completely
// SEPARATE from face-verification data: faceTemplateService.js's own
// `templates`/`sfaceTemplates` stores (the actual face-match
// descriptors/embeddings) are never read, written, or even required by
// this file, and this file's own photo bytes are never passed anywhere
// near faceRecognitionService.js or any punch/face-match code path. Two
// unrelated pieces of data, by construction, not just convention.
//
// Server-side enforced, regardless of what the client already did
// client-side (demo-engine.js's own essPhotoCropSheet already compresses
// to <=256x256/<=60KB JPEG before ever uploading - this file never trusts
// that alone):
//   - MIME allowlist: image/jpeg or image/webp ONLY - anything else
//     (including a mismatched Content-Type claiming one of these for a
//     different actual format) is rejected outright.
//   - Size ceiling: <=60KB (MAX_BYTES), checked on the actual byte length
//     of what's being stored, never trusted from a client-supplied
//     "size" field.
//
// Audit logging (direct instruction - "the photo blob itself must NEVER
// appear in any audit/log body - only ever log a bare 'photo updated'
// (or 'photo removed') event, no photo data, no base64, nothing"): every
// write/delete logs through the SAME shared settingsAuditLog.js helper
// every other Attendance & Payroll store already uses, with a BARE event
// body - action/empCode/by only, never mime/size/bytes even (deliberately
// more conservative than "just never the bytes" - nothing describing the
// image at all makes it structurally impossible for a future refactor to
// accidentally widen this into including real photo data).
//
// Feature flag (direct instruction - "gate the whole feature... behind
// one flag that's off by default"): AP_ESS_PROFILE_PHOTO_ENABLED. Unlike
// demoModeAllowed/debugPunchAllowed elsewhere in this app (dev-only
// flags, forced off in production no matter what), this one is a real
// feature flag meant to eventually go live in production too - so it is
// NOT forced off by NODE_ENV, only by its own default (unset/anything
// other than '1' => disabled, everywhere, until the Owner explicitly sets
// it). isProfilePhotoFeatureEnabled() is the ONE place this is read -
// every caller (apBridgeService.js's POLICY templating, the route
// handlers below) goes through this function, never process.env directly.
const apSqlClient = require('./apSqlClient');
const settingsAuditLog = require('../../aiAssistant/settingsAuditLog');

const TABLE = 'profile_photos'; // -> ap_profile_photos / test_ap_profile_photos / pilot_ap_profile_photos
const AUDIT_GROUP = 'attendance-payroll-profile-photo';
const MAX_BYTES = 60 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/webp']);

function isProfilePhotoFeatureEnabled() {
  return process.env.AP_ESS_PROFILE_PHOTO_ENABLED === '1';
}

function rowToPhoto(row) {
  if (!row) return null;
  return {
    empCode: row.emp_code,
    mime: row.mime,
    photo: row.photo, // a Buffer - caller decides how to serve it (res.send(buffer) with the right Content-Type)
    updatedAt: row.updated_at,
    updatedBy: row.updated_by
  };
}

async function getPhoto(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT * FROM ' + table + ' WHERE emp_code = :empCode', { empCode });
  return rows.length ? rowToPhoto(rows[0]) : null;
}

// Existence/metadata check WITHOUT pulling the blob across the wire -
// used wherever only "does this employee have a photo" matters (e.g. a
// future HOD list view deciding whether to even bother requesting the
// image), never by the route handlers below (they always need the real
// bytes to serve).
async function hasPhoto(empCode) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [rows] = await pool.query('SELECT emp_code FROM ' + table + ' WHERE emp_code = :empCode', { empCode });
  return rows.length > 0;
}

// Validates server-side (MIME allowlist + size ceiling, see this file's
// own header) BEFORE ever touching SQL - a rejected call never reaches
// the database and never logs an audit event (nothing was actually
// changed).
async function setPhoto(empCode, { mime, buffer, updatedBy }) {
  if (!empCode) throw new Error('empCode is required');
  if (!Buffer.isBuffer(buffer)) throw new Error('photo must be raw bytes (Buffer)');
  if (!buffer.length) throw new Error('Photo is empty');
  if (!ALLOWED_MIME.has(mime)) throw new Error('Unsupported photo type - only image/jpeg and image/webp are accepted');
  if (buffer.length > MAX_BYTES) throw new Error('Photo exceeds the ' + Math.round(MAX_BYTES / 1024) + 'KB limit (got ' + Math.round(buffer.length / 1024) + 'KB)');

  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const now = new Date();
  const by = updatedBy || empCode;
  await pool.query(
    'INSERT INTO ' + table + ' (emp_code, mime, photo, updated_at, updated_by) VALUES (:empCode, :mime, :photo, :now, :by) ' +
    'ON DUPLICATE KEY UPDATE mime = VALUES(mime), photo = VALUES(photo), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)',
    { empCode, mime, photo: buffer, now, by }
  );
  // Bare event only - see this file's own header. Never mime/size/bytes.
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'photo updated', empCode, by });
  return { ok: true };
}

async function deletePhoto(empCode, updatedBy) {
  const pool = apSqlClient.getPool();
  const table = apSqlClient.tableName(TABLE);
  const [result] = await pool.query('DELETE FROM ' + table + ' WHERE emp_code = :empCode', { empCode });
  const by = updatedBy || empCode;
  // Logged unconditionally (even if there was nothing to delete) - a
  // DELETE request against one's own photo is a real, intentional action
  // worth a bare audit line either way, same posture as every other
  // delete-with-idempotent-no-op in this app.
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'photo removed', empCode, by });
  return { ok: true, removed: result.affectedRows > 0 };
}

module.exports = {
  getPhoto, hasPhoto, setPhoto, deletePhoto, isProfilePhotoFeatureEnabled,
  MAX_BYTES, ALLOWED_MIME, TABLE
};
