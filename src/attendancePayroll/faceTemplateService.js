// Attendance & Payroll (WI) - Phase 2: Face Registration (handover §6d).
// The 128-float face-api.js descriptor is the one piece of biometric data
// here, and it is ALWAYS AES-256-GCM encrypted at rest with
// AP_FACE_ENCRYPTION_KEY (a new env var - never hard-coded, see
// .env.example). No camera image is ever stored - only a small thumbnail
// (already cropped/resized client-side to 96px by the browser, same as
// the demo) for HR to visually confirm who a registration belongs to.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const cryptoUtil = require('./cryptoUtil');

const PREFIX = 'ap-face-template:';
const EMP_CODES_KEY = 'ap-face-template-emp-codes';
const AUDIT_GROUP = 'attendance-payroll-face-templates';
// Handover §6d exact thresholds - duplicate-face rejection ("the face
// does not already belong to another employee") and the punch-time match
// threshold are deliberately DIFFERENT numbers for a reason: duplicate
// rejection at registration time must be conservative (catch a near-twin
// face even if a little different lighting/angle), punch-time matching
// uses HR's own configurable policy threshold instead (ap_policy,
// Phase 2's own seed default mirrors the demo's "Standard 0.50").
const DUPLICATE_DISTANCE_THRESHOLD = 0.45;
const DESCRIPTOR_LENGTH = 128;

function getClient() {
  return apStore.getClient();
}

function encryptDescriptor(floatArray) {
  return cryptoUtil.encryptJson('AP_FACE_ENCRYPTION_KEY', floatArray);
}

function decryptDescriptor(payload) {
  return cryptoUtil.decryptJson('AP_FACE_ENCRYPTION_KEY', payload);
}

// Euclidean distance between two 128-d descriptors - same formula the
// demo's own fDist() uses, and what the server re-verifies independently
// of whatever the client claims (handover §6d - "the server re-checks").
function descriptorDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; sum += d * d; }
  return Math.sqrt(sum);
}

async function saveMeta(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + record.empCode, JSON.stringify(record));
  await redis.sadd(EMP_CODES_KEY, record.empCode);
  return record;
}
async function getMeta(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function listMeta() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const codes = (await redis.smembers(EMP_CODES_KEY)) || [];
    if (!codes.length) return [];
    const raws = await redis.mget(...codes.map((c) => PREFIX + c));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
  } catch (err) { return []; }
}

// Checked BEFORE encrypting/storing anything - decrypts every OTHER
// employee's template to compare (small headcount, fine to do on every
// registration attempt) and rejects if the new face is a near-match to
// someone already registered (handover §6d anti-buddy-punching rule,
// enforced again at registration time, not just at punch time).
async function findNearestOther(descriptor, excludeEmpCode) {
  const all = await listMeta();
  let best = null;
  for (const meta of all) {
    if (meta.empCode === excludeEmpCode) continue;
    let otherDescriptor;
    try { otherDescriptor = decryptDescriptor(meta.templateEncrypted); } catch (err) { continue; }
    const d = descriptorDistance(descriptor, otherDescriptor);
    if (!best || d < best.distance) best = { empCode: meta.empCode, distance: d };
  }
  return best;
}

function validateDescriptor(descriptor) {
  return Array.isArray(descriptor) && descriptor.length === DESCRIPTOR_LENGTH && descriptor.every((n) => typeof n === 'number' && Number.isFinite(n));
}

async function registerFace({ empCode, descriptor, quality, consent, registeredBy }) {
  // NOTE: the "local test store only" restriction (direct instruction,
  // 2026-12) is enforced at the HTTP route layer (attendancePayrollRoutes.js),
  // not here - this function is also called directly by test fixtures
  // (phase2/3/4/6, the bridge suite) with AP_LOCAL_STORE deliberately OFF
  // (testBootstrap.js's own convention), which never goes through a real
  // route at all and is already structurally safe via looksLikeLiveStore.
  if (!String(empCode || '').trim()) return { ok: false, error: 'An employee is required.' };
  if (!consent) return { ok: false, error: "The employee's consent must be confirmed before registering (DPDP Act 2023)." };
  if (!validateDescriptor(descriptor)) return { ok: false, error: 'No usable face descriptor was provided.' };
  const dup = await findNearestOther(descriptor, empCode);
  if (dup && dup.distance < DUPLICATE_DISTANCE_THRESHOLD) {
    return { ok: false, error: 'This face appears to already be registered to another employee.' };
  }
  const before = await getMeta(empCode);
  const record = {
    empCode,
    templateEncrypted: encryptDescriptor(descriptor),
    // No photo/thumbnail is ever stored (direct instruction) - only the
    // encrypted descriptor. A thumbnailDataUrl the client sends anyway is
    // never read here.
    quality: Number(quality) || null,
    consentBy: registeredBy || null,
    consentAt: Date.now(),
    registeredBy: registeredBy || null,
    registeredAt: Date.now()
  };
  await saveMeta(record);
  // Never log the descriptor itself - audit the fact of registration only
  // (before/after here deliberately omit the sensitive fields rather than
  // reusing the record as-is).
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: before ? 're-registered' : 'registered',
    before: before ? { empCode: before.empCode, registeredAt: before.registeredAt } : null,
    after: { empCode: record.empCode, registeredAt: record.registeredAt },
    source: registeredBy || null
  });
  return { ok: true, record: { empCode, registeredAt: record.registeredAt } };
}

async function removeFace(empCode, by) {
  const before = await getMeta(empCode);
  if (!before) return { ok: false, error: 'No face registration found for that employee.' };
  const redis = getClient();
  await redis.del(PREFIX + empCode);
  await redis.srem(EMP_CODES_KEY, empCode);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'removed', before: { empCode: before.empCode }, after: null, source: by || null });
  return { ok: true };
}

// Server-side re-verification for Phase 3's punch flow - decrypts ONLY
// this one employee's stored template, compares, and also checks the
// live descriptor isn't a closer match to anyone else (handover §6d).
// The live descriptor passed in is used only for this one comparison and
// is never itself stored anywhere.
async function verifyMatch(empCode, liveDescriptor, threshold) {
  if (!validateDescriptor(liveDescriptor)) return { ok: false, error: 'No usable face descriptor was provided.' };
  const meta = await getMeta(empCode);
  if (!meta) return { ok: false, error: 'Face not registered.' };
  const template = decryptDescriptor(meta.templateEncrypted);
  const distance = descriptorDistance(liveDescriptor, template);
  const nearestOther = await findNearestOther(liveDescriptor, empCode);
  const matchesOtherInstead = Boolean(nearestOther && nearestOther.distance < distance && nearestOther.distance < threshold);
  const matched = distance < threshold && !matchesOtherInstead;
  return { ok: true, matched, distance, nearestOtherDistance: nearestOther ? nearestOther.distance : null };
}

// CRITICAL SECURITY FIX (2026-12 - see PROGRESS_REPORT.md "Round 12"): a
// SINGLE frame's distance occasionally fell under threshold by chance
// against the WRONG person when the captured image was degraded (e.g. a
// recaptured photo-of-a-screen loses fidelity, making the descriptor
// noisier). `verifyMatch` above is kept only for callers that still need
// a single-frame comparison (punch-reject preview, older tests) - the
// real punch flow must use THIS function instead: every one of >= 3
// separately-captured live frames must INDEPENDENTLY clear the threshold
// and the nearest-other check. One bad frame is enough to reject the
// whole punch - there is no averaging/majority vote, by design, since
// averaging is exactly what would let one spoofed/degraded frame drag
// a borderline match over the line.
async function verifyMatchStrict(empCode, liveDescriptors, threshold) {
  if (!Array.isArray(liveDescriptors) || liveDescriptors.length < 3) {
    return { ok: false, error: 'At least 3 separately-captured face frames are required.' };
  }
  if (!liveDescriptors.every(validateDescriptor)) {
    return { ok: false, error: 'No usable face descriptor was provided.' };
  }
  const meta = await getMeta(empCode);
  if (!meta) return { ok: false, error: 'Face not registered.' };
  const template = decryptDescriptor(meta.templateEncrypted);
  const frames = [];
  for (const liveDescriptor of liveDescriptors) {
    const distance = descriptorDistance(liveDescriptor, template);
    const nearestOther = await findNearestOther(liveDescriptor, empCode);
    const matchesOtherInstead = Boolean(nearestOther && nearestOther.distance < distance && nearestOther.distance < threshold);
    frames.push({
      distance,
      nearestOtherDistance: nearestOther ? nearestOther.distance : null,
      matched: distance < threshold && !matchesOtherInstead
    });
  }
  const matched = frames.every((f) => f.matched);
  return { ok: true, matched, frames, maxDistance: Math.max(...frames.map((f) => f.distance)) };
}

module.exports = {
  DUPLICATE_DISTANCE_THRESHOLD, DESCRIPTOR_LENGTH,
  descriptorDistance, validateDescriptor,
  listMeta, getMeta, registerFace, removeFace, findNearestOther, verifyMatch, verifyMatchStrict
};
