// Attendance & Payroll (WI) - Phase 2: Face Registration (handover §6d).
// The 128-float face-api.js descriptor is the one piece of biometric data
// here, and it is ALWAYS AES-256-GCM encrypted at rest with
// AP_FACE_ENCRYPTION_KEY (a new env var - never hard-coded, see
// .env.example). No camera image is ever stored - only a small thumbnail
// (already cropped/resized client-side to 96px by the browser, same as
// the demo) for HR to visually confirm who a registration belongs to.
const crypto = require('crypto');
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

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
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

function requireEncryptionKey() {
  const key = process.env.AP_FACE_ENCRYPTION_KEY;
  if (!key) throw new Error('AP_FACE_ENCRYPTION_KEY is not configured');
  // Accepts either a 32-byte hex string (64 chars) or any string, hashed
  // down to exactly 32 bytes (AES-256) - so a human-chosen passphrase in
  // .env still works, never a silent wrong-length crash.
  if (/^[0-9a-f]{64}$/i.test(key)) return Buffer.from(key, 'hex');
  return crypto.createHash('sha256').update(key).digest();
}

function encryptDescriptor(floatArray) {
  const key = requireEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(floatArray), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return iv.toString('base64') + '.' + authTag.toString('base64') + '.' + encrypted.toString('base64');
}

function decryptDescriptor(payload) {
  const key = requireEncryptionKey();
  const [ivB64, tagB64, dataB64] = String(payload || '').split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Malformed encrypted face template');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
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

async function registerFace({ empCode, descriptor, thumbnailDataUrl, quality, consent, registeredBy }) {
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
    thumbnail: thumbnailDataUrl ? String(thumbnailDataUrl).slice(0, 60000) : null, // small 96px thumbnail only, never a full photo
    quality: Number(quality) || null,
    consentBy: registeredBy || null,
    consentAt: Date.now(),
    registeredBy: registeredBy || null,
    registeredAt: Date.now()
  };
  await saveMeta(record);
  // Never log the descriptor/thumbnail itself - audit the fact of
  // registration only (before/after here deliberately omit the sensitive
  // fields rather than reusing the record as-is).
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: before ? 're-registered' : 'registered',
    before: before ? { empCode: before.empCode, registeredAt: before.registeredAt } : null,
    after: { empCode: record.empCode, registeredAt: record.registeredAt },
    source: registeredBy || null
  });
  return { ok: true, record: { empCode, thumbnail: record.thumbnail, registeredAt: record.registeredAt } };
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

module.exports = {
  DUPLICATE_DISTANCE_THRESHOLD, DESCRIPTOR_LENGTH,
  descriptorDistance, validateDescriptor,
  listMeta, getMeta, registerFace, removeFace, findNearestOther, verifyMatch
};
