// Attendance & Payroll - narrow gate + pilot SQL audit for real face
// registration (2026-12-21, direct instruction, branch feature/punch-observability).
//
// WHY: POST /faces used to work ONLY against a local test store (AP_LOCAL_STORE=1)
// because real face registration is biometric data. That left the live pilot with
// no way to register anyone ("Face attendance: Not registered"). This opens a
// deliberately NARROW door:
//   allowed  <=>  AP_LOCAL_STORE=1   (old local-test path, unchanged)
//            OR   AP_PILOT_MODE=1 AND the emp code is in AP_FACE_REG_ALLOWLIST
// AP_FACE_REG_ALLOWLIST is a comma list of emp codes (case/space-insensitive).
// Unset/empty => NO registration on the pilot. No wildcard (a later, separate OK).
// The HR/owner role check stays where it always was (gateView 'apFaces' write).
// DELETE is deliberately NOT gated by the allowlist (consent withdrawal / exit) -
// it is gated by role only, and every delete is audited here too.
//
// AUDIT: every register / re-register / delete is mirrored to pilot SQL
// (pilot_ap_audit) - empCode, by whom, action, source, time. NEVER descriptors,
// templates or photos. Pilot-gated, never awaited, never throws (same rules as
// punchAttemptAuditMirror.js), so it can never fail or slow a registration.
const apStore = require('./apStore');
const apSqlClient = require('./sql/apSqlClient');
const apAuditSqlService = require('./sql/apAuditSqlService');

const AUDIT_GROUP = 'attendance-payroll-face-registration';
const CHECK_SOURCE = 'face-reg'; // check_source is VARCHAR(20)

function parseAllowlist(raw) {
  return String(raw == null ? '' : raw).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
}

// -> { ok: true } or { ok: false, error }
function checkRegistrationAllowed(empCode) {
  if (apStore.isLocalStoreEnabled()) return { ok: true, via: 'local-store' };
  if (apSqlClient.isPilotModeEnabled()) {
    const list = parseAllowlist(process.env.AP_FACE_REG_ALLOWLIST);
    const code = String(empCode || '').trim().toUpperCase();
    if (code && list.includes(code)) return { ok: true, via: 'pilot-allowlist' };
    return { ok: false, error: 'Face registration is not enabled for this employee on the pilot yet - ask the system owner to add them to the face-registration allowlist.' };
  }
  return { ok: false, error: 'Face registration is only available on a local test store or an allowlisted pilot for now - ask before enabling it against real employee data.' };
}

function mirrorFaceAudit(action, empCode, by, source) {
  try {
    if (!apSqlClient.isPilotModeEnabled()) return;
    const after = { empCode: String(empCode || '').slice(0, 40), by: by ? String(by).slice(0, 120) : null, source: source ? String(source).slice(0, 40) : null };
    Promise.resolve(apAuditSqlService.logSettingsAudit(AUDIT_GROUP, { action, before: null, after, source: after.by }, CHECK_SOURCE)).catch(() => {});
  } catch (err) { /* never affects registration */ }
}

module.exports = { checkRegistrationAllowed, parseAllowlist, mirrorFaceAudit, AUDIT_GROUP, CHECK_SOURCE };
