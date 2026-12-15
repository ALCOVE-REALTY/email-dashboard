// Face reject/under-review audit (2026-12, direct instruction after the
// AR000356 live incident) - a structured, NUMBERS-ONLY record of every
// face-matching outcome that isn't a clean, confident accept: own-distance,
// the threshold in force, the nearest OTHER employee (empCode + distance,
// never a descriptor), liveness scores, and frame-quality - so a future
// incident can be diagnosed from real stored data, not guessed. NEVER a
// descriptor/embedding/photo - same discipline as every other face-related
// forensics surface in this codebase (templateForensics, buildDebugPayload).
//
// Routed through apStore.getClient() (same store-routing every other AP
// entity already uses: local JSON store / real Redis / real MySQL under
// AP_KV_SQL_ENABLED=1) instead of settingsAuditLog's own separate,
// hardcoded-to-raw-Redis client - this is what makes the audit trail
// actually work in production AND under the pilot's real-SQL mode, where
// settingsAuditLog's own client has been found to silently no-op (see
// PROGRESS_REPORT.md). logRejection() in punchService.js still also
// writes to settingsAuditLog for now (unchanged, harmless if it works,
// harmless if it doesn't) - this is the new, guaranteed-working path.
const apStore = require('./apStore');

const PREFIX = 'ap-face-reject:';
const IDS_KEY = 'ap-face-reject-ids';

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function round(n, places) {
  return n != null && Number.isFinite(Number(n)) ? Number(Number(n).toFixed(places == null ? 4 : places)) : null;
}

// `outcome` is one of 'rejected' | 'under_review' (a borderline accept -
// see faceTemplateService.verifyMatchBestOfN's BORDERLINE_MARGIN). Never
// called for a clean, confident accept - that case needs no forensics.
async function record({ empCode, outcome, reasonCode, ownDistance, threshold, nearestOtherEmpCode, nearestOtherDistance, livenessAvgScore, livenessMinScore, frameQualityOk }) {
  const redis = getClient();
  if (!redis) return null;
  const entry = {
    id: newId(), empCode, at: Date.now(), outcome, reasonCode,
    ownDistance: round(ownDistance), threshold: round(threshold, 2),
    nearestOtherEmpCode: nearestOtherEmpCode || null, nearestOtherDistance: round(nearestOtherDistance),
    livenessAvgScore: round(livenessAvgScore), livenessMinScore: round(livenessMinScore),
    frameQualityOk: frameQualityOk == null ? null : Boolean(frameQualityOk)
  };
  try {
    await redis.set(PREFIX + entry.id, JSON.stringify(entry));
    await redis.sadd(IDS_KEY, entry.id);
  } catch (err) { return null; }
  return entry;
}

async function listRecords(limit) {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    const all = raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => b.at - a.at);
    return limit ? all.slice(0, limit) : all;
  } catch (err) { return []; }
}

async function listForEmployee(empCode, limit) {
  const all = await listRecords();
  const forEmp = all.filter((r) => r.empCode === empCode);
  return limit ? forEmp.slice(0, limit) : forEmp;
}

module.exports = { record, listRecords, listForEmployee };
