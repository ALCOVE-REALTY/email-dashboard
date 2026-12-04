// Attendance & Payroll (WI) - Policy Engine data (handover §5 ap_policy).
// Single blob, same convention as leaveService's leave-types catalog -
// Phase 3 only needs the face-match/liveness fields for the punch flow;
// the full Policy Engine admin page (PF/ESIC/PT constants, PL/WFH
// defaults, cutoff day) is a later phase's UI on top of this same store.
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const POLICY_KEY = 'ap-policy';
const AUDIT_GROUP = 'attendance-payroll-policy';

// Handover §6d: "Standard 0.50 / Strict 0.45" - Standard is the default.
const DEFAULT_POLICY = {
  faceThreshold: 0.5,
  livenessMode: 'blink' // 'blink' | 'off'
};

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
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

module.exports = { DEFAULT_POLICY, getPolicy, updatePolicy };
