// Attendance & Payroll - pilot SQL mirror of punch-attempt telemetry
// (2026-12-21, direct instruction, branch feature/punch-observability).
//
// WHY: a live check-in on the pilot silently failed and there was NOTHING in
// pilot SQL to show why - every non-accepted punch (rejection reason, a face/
// liveness outcome, a nonce fetched but never POSTed) only ever reached the
// Redis-backed settingsAuditLog / KV, which are not what anyone reads when
// diagnosing the pilot database. This module mirrors those events into
// pilot_ap_audit (apAuditSqlService) so "where did the punch go?" is
// answerable with a SELECT.
//
// HARD RULES (each one is covered by check-attendance-payroll-punch-attempt-
// audit.js):
//   - PILOT-GATED: a complete no-op unless apSqlClient.isPilotModeEnabled()
//     (AP_PILOT_MODE=1) - local/test/production behaviour is byte-identical.
//   - NEVER AWAITED, NEVER THROWS: the caller gets control back immediately;
//     a slow or failing audit insert can never delay or fail a punch.
//   - NO SENSITIVE DATA: never lat/lng, face descriptors, photos, frames or a
//     full nonce. Only an allowlisted set of scalar keys is ever copied, and
//     a nonce is reduced to its first 8 characters.
//   - NO BEHAVIOUR CHANGE: purely additive - every caller keeps its existing
//     write exactly as it was and just calls mirror() after it.
const apSqlClient = require('./sql/apSqlClient');
const apAuditSqlService = require('./sql/apAuditSqlService');

const CHECK_SOURCE = 'punch-attempt'; // <= 20 chars (check_source is VARCHAR(20))
const GROUP_REJECTIONS = 'attendance-payroll-punch-rejections';
const GROUP_FACE_OUTCOMES = 'attendance-payroll-punch-face-outcomes';
const GROUP_NONCE = 'attendance-payroll-punch-nonce';

// The ONLY keys ever copied out of a rejection's `extra` (everything else -
// notably `frames`, which carries per-frame face-match detail - is dropped).
const ALLOWED_EXTRA_KEYS = ['maxPairwiseDistance', 'pairs', 'error', 'avgScore', 'passCount', 'frameCount', 'direction', 'accuracyM', 'ceiling'];

function safeScalar(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  return String(v).slice(0, 200);
}

function sanitizeExtra(extra) {
  const out = {};
  if (!extra || typeof extra !== 'object') return out;
  for (const k of ALLOWED_EXTRA_KEYS) if (k in extra) out[k] = safeScalar(extra[k]);
  if (Array.isArray(extra.frames)) out.frameCount = extra.frames.length; // count only, never the frame detail
  return out;
}

function mirror(group, entry) {
  try {
    if (!apSqlClient.isPilotModeEnabled()) return;
    Promise.resolve(apAuditSqlService.logSettingsAudit(group, entry, CHECK_SOURCE)).catch(() => {});
  } catch (err) { /* never affects the punch */ }
}

function mirrorRejection(empCode, reason, extra) {
  mirror(GROUP_REJECTIONS, { action: 'rejected', before: null, after: Object.assign({ empCode, reason }, sanitizeExtra(extra)), source: empCode });
}

function mirrorFaceOutcome(empCode, outcome, reasonCode, data) {
  const d = data || {};
  mirror(GROUP_FACE_OUTCOMES, {
    action: outcome, before: null, source: empCode,
    after: { empCode, outcome, reasonCode, threshold: safeScalar(d.threshold), ownDistance: safeScalar(d.ownDistance), livenessAvgScore: safeScalar(d.livenessAvgScore), livenessMinScore: safeScalar(d.livenessMinScore), frameQualityOk: safeScalar(d.frameQualityOk) }
  });
}

function noncePrefix(nonce) {
  return typeof nonce === 'string' && nonce ? nonce.slice(0, 8) : null;
}
function mirrorNonceIssued(empCode, nonce) {
  mirror(GROUP_NONCE, { action: 'nonce_issued', before: null, source: empCode, after: { empCode, noncePrefix: noncePrefix(nonce) } });
}
function mirrorNonceConsumed(empCode, nonce, ok) {
  mirror(GROUP_NONCE, { action: 'nonce_consumed', before: null, source: empCode, after: { empCode, noncePrefix: noncePrefix(nonce), ok: !!ok } });
}

module.exports = { mirrorRejection, mirrorFaceOutcome, mirrorNonceIssued, mirrorNonceConsumed, sanitizeExtra, ALLOWED_EXTRA_KEYS, GROUP_REJECTIONS, GROUP_FACE_OUTCOMES, GROUP_NONCE };
