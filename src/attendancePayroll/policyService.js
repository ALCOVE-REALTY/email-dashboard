// Attendance & Payroll (WI) - Policy Engine data (handover §5 ap_policy).
// Single blob, same convention as leaveService's leave-types catalog -
// Phase 3 only needs the face-match/liveness fields for the punch flow;
// the full Policy Engine admin page (PF/ESIC/PT constants, PL/WFH
// defaults, cutoff day) is a later phase's UI on top of this same store.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const POLICY_KEY = 'ap-policy';
const AUDIT_GROUP = 'attendance-payroll-policy';

// Handover §6d: "Standard 0.50 / Strict 0.45" - Standard is the default.
// Phase 6 payroll constants - PF/ESIC thresholds are the standard
// statutory figures; pt uses wbProfessionalTax() below, flagged exactly
// like the demo's own comment (verify against the current WB
// notification before go-live - not something to guess further here).
const DEFAULT_POLICY = {
  faceThreshold: 0.5,
  // 'auto' (default, direct instruction 2026-12) - no user action needed:
  // the live face must match the stored template again on a LATER frame
  // (punchService.js verifies BOTH descriptors server-side - see its own
  // comment for why this replaces a local re-check against FACES[ME].d,
  // which is never bridged to the client). 'blink' - stricter, the
  // original blink/head-turn detection. 'off' - no liveness check at all.
  livenessMode: 'auto', // 'auto' | 'blink' | 'off'
  pfRate: 0.12,
  pfCeiling: 15000,
  esicLimit: 21000,
  esicEeRate: 0.0075,
  esicErRate: 0.0325,
  wfhMonthlyCap: 4
};

// FLAGGED, same as the demo's own source comment - "Verify slabs against
// the current WB notification before go-live." A reasonable placeholder
// based on commonly-published WB PT slabs, not confirmed against the
// live statutory notification.
function wbProfessionalTax(monthlyGross) {
  const g = Number(monthlyGross) || 0;
  if (g <= 10000) return 0;
  if (g <= 15000) return 110;
  if (g <= 25000) return 130;
  if (g <= 40000) return 150;
  return 200;
}

function getClient() {
  return apStore.getClient();
}

async function getPolicy() {
  const redis = getClient();
  if (!redis) return Object.assign({}, DEFAULT_POLICY);
  try {
    const raw = await redis.get(POLICY_KEY);
    if (!raw) { await redis.set(POLICY_KEY, JSON.stringify(DEFAULT_POLICY)); return Object.assign({}, DEFAULT_POLICY); }
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Object.assign({}, DEFAULT_POLICY, parsed);
  } catch (err) { return Object.assign({}, DEFAULT_POLICY); }
}

async function updatePolicy(patch, by) {
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  const before = await getPolicy();
  const after = Object.assign({}, before, patch);
  await redis.set(POLICY_KEY, JSON.stringify(after));
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after, source: by || null });
  return { ok: true, policy: after };
}

module.exports = { DEFAULT_POLICY, getPolicy, updatePolicy, wbProfessionalTax };
