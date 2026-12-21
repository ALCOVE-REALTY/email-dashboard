// Attendance & Payroll (WI) - Phase 2: Face Registration (handover §6d).
// Two separately-encrypted templates per employee (2026-12, direct
// instruction, B's minimal plumbing): `templates` (face-api.js 128-float
// descriptors, the instant client-side punch gate) and `sfaceTemplates`
// (SFace embeddings, the server-side verification engine - see
// faceRecognitionService.js) - two unrelated models, one cannot be derived
// from the other. Both are ALWAYS AES-256-GCM encrypted at rest with
// AP_FACE_ENCRYPTION_KEY (a new env var - never hard-coded, see
// .env.example). Registration is an HR PHOTO UPLOAD ONLY (never a live
// camera, confirmed final) - the uploaded photo itself is used ONLY
// in-memory, once, to compute the SFace embedding below, and is NEVER
// stored - only a small thumbnail (already cropped/resized client-side to
// 96px by the browser, same as the demo) for HR to visually confirm who a
// registration belongs to.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const cryptoUtil = require('./cryptoUtil');
const imageDecodeService = require('./imageDecodeService');
const faceRecognitionService = require('./faceRecognitionService');

const PREFIX = 'ap-face-template:';
const EMP_CODES_KEY = 'ap-face-template-emp-codes';
const AUDIT_GROUP = 'attendance-payroll-face-templates';
const faceRegistrationGate = require('./faceRegistrationGate'); // pilot SQL audit mirror (never awaited, never throws)
// Handover §6d exact thresholds - duplicate-face rejection ("the face
// does not already belong to another employee") and the punch-time match
// threshold are deliberately DIFFERENT numbers for a reason: duplicate
// rejection at registration time must be conservative (catch a near-twin
// face even if a little different lighting/angle), punch-time matching
// uses HR's own configurable policy threshold instead (ap_policy,
// Phase 2's own seed default mirrors the demo's "Standard 0.50").
const DUPLICATE_DISTANCE_THRESHOLD = 0.45;
const DESCRIPTOR_LENGTH = 128;
// FACE PUNCH BUG FIX (2026-12, direct instruction) - MULTIPLE TEMPLATES per
// employee (e.g. one photo upload + a couple of live-camera angles), not
// just one. Matching (verifyMatchBestOfN) checks a live frame against
// EVERY one of this employee's stored templates and keeps the best (lowest
// distance) - a real face naturally looks a little different from a single
// old registration photo (lighting, angle, glasses), and a second/third
// template closes that gap without loosening the duplicate-face check
// (still run against every OTHER employee's every template, unchanged).
const MAX_TEMPLATES_PER_EMPLOYEE = 3;
// FACE SWAP MID-CAPTURE FIX (2026-12, direct instruction, confirmed live
// incident - the 18:04 AR000356 "other person" test) - Best-of-N above
// checks each live frame against the STORED TEMPLATE only; it never checks
// the live frames against EACH OTHER, so a face swap mid-capture (frame 1
// genuinely the registered employee, captured before a handoff, frames 2-3
// a different person after it) passed purely on frame 1 alone. ENFORCED
// immediately (not shadow), per direct instruction, at a conservative
// threshold confirmed against the just-finished LFW benchmark's own
// impostor floor (~0.489, face-api.js) - a genuine same-person pair, even
// heavily blurred/noisy (the original Dec-2026 AR000356 best-of-N fix's own
// motivating case), essentially never crosses 0.55.
const FRAME_IDENTITY_CONSISTENCY_THRESHOLD = 0.55;

// BORDERLINE MATCH MARGIN (2026-12, direct instruction - false-reject
// hardening after the AR000356 incident) - a match whose own distance is
// within this margin BELOW the policy threshold (e.g. 0.45-0.50 for the
// default 0.50 threshold) is still a genuine accept (never rejected
// purely for being close to the line), but is flagged "Under review" for
// HR, same list the SFace background check already flags into
// (punchFlagService.listFlaggedPunches) - a real match that happened to
// be a weaker frame deserves a second look, not a false reject. Provisional
// value, same reasoning/revisit convention as SFACE_FRAME_CONSISTENCY_THRESHOLD
// above - no real pilot false-reject-rate data exists yet to tune this from.
const BORDERLINE_MATCH_MARGIN = 0.05;

function getClient() {
  return apStore.getClient();
}

function encryptDescriptor(floatArray) {
  return cryptoUtil.encryptJson('AP_FACE_ENCRYPTION_KEY', floatArray);
}

function decryptDescriptor(payload) {
  return cryptoUtil.decryptJson('AP_FACE_ENCRYPTION_KEY', payload);
}

function newTemplateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Back-compat read path - an older record (before multi-template support)
// stored a single `templateEncrypted` directly on the record, no
// `templates` array at all. Normalizing on every read means no migration
// script is needed and no existing stored face is ever invalidated.
function normalizeMeta(record) {
  if (!record) return null;
  // sfaceTemplates (2026-12, B's minimal plumbing) - a SEPARATE array, own
  // embedding space, never mixed with the face-api `templates` above.
  // Defaulted to [] here so every older record (registered before this
  // field existed) reads back cleanly with no migration needed - exactly
  // the same back-compat convention the legacy single-template branch
  // below already uses.
  const withSface = Array.isArray(record.sfaceTemplates) ? record : Object.assign({}, record, { sfaceTemplates: [] });
  if (Array.isArray(withSface.templates)) return withSface;
  if (!withSface.templateEncrypted) return Object.assign({}, withSface, { templates: [] });
  return Object.assign({}, withSface, {
    templates: [{
      id: newTemplateId(),
      templateEncrypted: withSface.templateEncrypted,
      quality: withSface.quality || null,
      source: 'legacy',
      addedAt: withSface.registeredAt || Date.now()
    }]
  });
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

// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - batched
// equivalent of getMeta() for many employees in ONE store round-trip
// (mget already supports many keys in a single call) instead of one
// getMeta() -> .get() per employee. Returns a Map empCode -> meta (or
// null, same as getMeta for an employee with no template) - every
// existing single-employee getMeta() caller is completely unchanged.
async function getMetaBatch(empCodes) {
  const out = new Map();
  if (!empCodes || !empCodes.length) return out;
  const redis = getClient();
  if (!redis) { empCodes.forEach((c) => out.set(c, null)); return out; }
  let raws;
  try { raws = await redis.mget(...empCodes.map((c) => PREFIX + c)); }
  catch (err) { empCodes.forEach((c) => out.set(c, null)); return out; }
  empCodes.forEach((empCode, i) => {
    let meta = null;
    try { const raw = raws[i]; meta = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null; } catch (err) { meta = null; }
    out.set(empCode, meta);
  });
  return out;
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
// employee's EVERY template to compare (small headcount, fine to do on
// every registration/punch attempt) and rejects if the new/live face is a
// near-match to someone already registered (handover §6d anti-buddy-
// punching rule, enforced again at registration time, not just at punch
// time) - multi-template (up to MAX_TEMPLATES_PER_EMPLOYEE) never loosens
// this: the BEST (closest) match across every other employee's every
// template still wins.
// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - optional
// `cachedAllMeta` (the exact shape listMeta() returns), used instead of
// a fresh listMeta() call (a full company-wide template scan) when
// supplied. verifyMatchBestOfN calls this once per captured live frame
// (3+ times per punch) - fetching listMeta() ONCE before that loop and
// threading it through here turns 3 full-table scans into 1. Every
// other existing caller (unchanged - omits it) gets the exact same live
// listMeta() fetch as before, byte-identical behavior.
async function findNearestOther(descriptor, excludeEmpCode, cachedAllMeta) {
  const all = cachedAllMeta || await listMeta();
  let best = null;
  for (const raw of all) {
    const meta = normalizeMeta(raw);
    if (!meta || meta.empCode === excludeEmpCode) continue;
    for (const t of meta.templates) {
      let otherDescriptor;
      try { otherDescriptor = decryptDescriptor(t.templateEncrypted); } catch (err) { continue; }
      const d = descriptorDistance(descriptor, otherDescriptor);
      if (!best || d < best.distance) best = { empCode: meta.empCode, distance: d };
    }
  }
  return best;
}

function validateDescriptor(descriptor) {
  return Array.isArray(descriptor) && descriptor.length === DESCRIPTOR_LENGTH && descriptor.every((n) => typeof n === 'number' && Number.isFinite(n));
}

// SFace server-side template, computed from the SAME uploaded HR photo the
// face-api.js descriptor above already comes from (2026-12, direct
// instruction - "ek registration-e DUTO template", B's minimal plumbing).
// Registration here is ALWAYS an HR photo upload (never a live camera -
// confirmed final), so this is the ONLY place an SFace template can ever
// be produced today; item #12's later adaptive live-template rolling-add
// is a separate, not-yet-built addition on top of this.
// Exported (Face B, 2026-12) so punchService.js/sfaceVerifyQueueService.js
// can decode the punch screen's OWN 3 live JPEG frames with the identical
// "data:image/jpeg;base64,..." convention registration's photo upload
// already uses - one decode helper, never a second copy.
function dataUrlToBuffer(dataUrl) {
  const match = /^data:image\/jpeg;base64,(.+)$/.exec(String(dataUrl || '').trim());
  if (!match) return null;
  try { return Buffer.from(match[1], 'base64'); } catch (err) { return null; }
}

async function computeSfaceTemplateFromPhoto(photoJpegDataUrl) {
  const buf = dataUrlToBuffer(photoJpegDataUrl);
  if (!buf) return { ok: false, error: 'Photo must be a JPEG data URL.' };
  const decoded = imageDecodeService.decodeJpeg(buf);
  if (!decoded.ok) return { ok: false, error: decoded.error };
  const { canvas, faces } = await faceRecognitionService.detectFaces(decoded.data, decoded.width, decoded.height, faceRecognitionService.DEFAULT_SCORE_THRESHOLD);
  if (!faces.length) return { ok: false, error: 'Could not find a face in this photo for the server verification template.' };
  if (faces.length > 1) return { ok: false, error: 'More than one face was found in this photo - it must show only this employee.' };
  const embedding = await faceRecognitionService.embedFace(canvas, faces[0]);
  if (!embedding) return { ok: false, error: 'Could not build a server verification template from this photo.' };
  return { ok: true, embedding: Array.from(embedding) };
}

// Checked by punchService.recordPunch BEFORE verifyMatchBestOfN ever runs
// (see FRAME_IDENTITY_CONSISTENCY_THRESHOLD's own comment above) - purely
// internal to the submitted batch, no stored template needed at all: if any
// PAIR of the live frames disagrees beyond the threshold, the batch shows
// two different faces, not noise on one face. Malformed input (too few
// frames, an invalid descriptor shape) is deliberately NOT flagged here -
// that's verifyMatchBestOfN's own validateDescriptor/length check's job,
// unchanged; this only ever reports consistent:false for a genuine
// same-batch identity disagreement.
function assessFrameIdentityConsistency(liveDescriptors) {
  if (!Array.isArray(liveDescriptors) || liveDescriptors.length < 2 || !liveDescriptors.every(validateDescriptor)) {
    return { consistent: true, maxDistance: 0, pairs: [] };
  }
  const pairs = [];
  let maxDistance = 0;
  for (let i = 0; i < liveDescriptors.length; i++) {
    for (let j = i + 1; j < liveDescriptors.length; j++) {
      const d = descriptorDistance(liveDescriptors[i], liveDescriptors[j]);
      pairs.push(Number(d.toFixed(4)));
      if (d > maxDistance) maxDistance = d;
    }
  }
  return { consistent: maxDistance <= FRAME_IDENTITY_CONSISTENCY_THRESHOLD, maxDistance, pairs };
}

async function registerFace({ empCode, descriptor, quality, consent, registeredBy, source, photoJpeg }) {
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
  // SFace server-side template (2026-12, B's minimal plumbing) - computed
  // from the SAME uploaded photo, BEFORE anything is saved, so a photo
  // that face-api.js accepted but YuNet/SFace can't use (a genuine
  // disagreement between the two detectors) fails the WHOLE registration
  // rather than silently leaving an employee with a working client-side
  // gate and no server verification template at all. `photoJpeg` is
  // OPTIONAL here (not at the real registration page, which always
  // provides one) only so every pre-existing direct-call test fixture
  // keeps working unchanged - omitting it simply skips the SFace side,
  // same as before this change existed.
  let sfaceEmbedding = null;
  if (photoJpeg) {
    // Called via module.exports (not the bare identifier) - same
    // "exposed so it's mockable" convention this codebase already uses
    // elsewhere (e.g. driveTemplateFieldsService.callMappingTool) - lets a
    // test stub the real ONNX call without needing a real photo/model.
    const sfaceResult = await module.exports.computeSfaceTemplateFromPhoto(photoJpeg);
    if (!sfaceResult.ok) return { ok: false, error: sfaceResult.error };
    sfaceEmbedding = sfaceResult.embedding;
  }
  const before = normalizeMeta(await getMeta(empCode));
  // FACE PUNCH BUG FIX (2026-12) - ADD a template (up to
  // MAX_TEMPLATES_PER_EMPLOYEE), never just replace the one on file. Once
  // already at the cap, the OLDEST template is dropped automatically - no
  // "pick one to replace" step is needed for a simple re-register; HR can
  // still Remove + register fresh for a full reset.
  let templates = before ? before.templates.slice() : [];
  if (templates.length >= MAX_TEMPLATES_PER_EMPLOYEE) {
    templates = templates.slice().sort((a, b) => a.addedAt - b.addedAt).slice(1);
  }
  templates.push({
    id: newTemplateId(),
    templateEncrypted: encryptDescriptor(descriptor),
    // No photo/thumbnail is ever stored (direct instruction) - only the
    // encrypted descriptor. A thumbnailDataUrl the client sends anyway is
    // never read here.
    quality: Number(quality) || null,
    source: source || 'upload',
    addedAt: Date.now()
  });
  // sfaceTemplates - unlike the face-api `templates` array above, there is
  // only ever ONE 'upload'-sourced entry (one current HR photo at a time);
  // a re-register with a new photo REPLACES it, never appends. Item #12's
  // planned adaptive rolling-add of up to 3 'live'-sourced entries is a
  // separate, not-yet-built addition that will append alongside this one
  // without touching it - this array shape is deliberately chosen now so
  // that addition won't need a schema migration later.
  let sfaceTemplates = before ? before.sfaceTemplates.filter((t) => t.source !== 'upload') : [];
  if (sfaceEmbedding) {
    sfaceTemplates = sfaceTemplates.concat([{
      id: newTemplateId(),
      templateEncrypted: encryptDescriptor(sfaceEmbedding),
      model: 'sface-v1',
      source: 'upload',
      addedAt: Date.now()
    }]);
  }
  const record = {
    empCode,
    templates,
    sfaceTemplates,
    consentBy: registeredBy || null,
    consentAt: Date.now(),
    registeredBy: registeredBy || null,
    registeredAt: Date.now() // most recent template's addedAt - back-compat for apBridgeService/attendance-payroll.js's own "registered on" display
  };
  await saveMeta(record);
  // Never log the descriptor itself - audit the fact of registration only
  // (before/after here deliberately omit the sensitive fields rather than
  // reusing the record as-is).
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: before ? 're-registered' : 'registered',
    before: before ? { empCode: before.empCode, registeredAt: before.registeredAt, templateCount: before.templates.length } : null,
    after: { empCode: record.empCode, registeredAt: record.registeredAt, templateCount: templates.length },
    source: registeredBy || null
  });
  faceRegistrationGate.mirrorFaceAudit(before ? 're-registered' : 'registered', record.empCode, registeredBy, source);
  // sfaceOk (2026-12, direct instruction) - lets the client show instant
  // feedback (clearing "Re-register needed") the moment a registration
  // that sent a photo actually produced a real SFace template, without
  // waiting for the next real page load's own apBridgeService.buildFaces
  // bridge to reflect it.
  return { ok: true, record: { empCode, registeredAt: record.registeredAt, templateCount: templates.length, sfaceOk: sfaceTemplates.length > 0 } };
}

async function removeFace(empCode, by) {
  const before = await getMeta(empCode);
  if (!before) return { ok: false, error: 'No face registration found for that employee.' };
  const redis = getClient();
  await redis.del(PREFIX + empCode);
  await redis.srem(EMP_CODES_KEY, empCode);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'removed', before: { empCode: before.empCode }, after: null, source: by || null });
  faceRegistrationGate.mirrorFaceAudit('deleted', before.empCode, by, 'hr-console');
  return { ok: true };
}

// Server-side re-verification for Phase 3's punch flow - decrypts ONLY
// this one employee's stored templates, compares against the BEST (lowest
// distance) one, and also checks the live descriptor isn't a closer match
// to anyone else (handover §6d). The live descriptor passed in is used
// only for this one comparison and is never itself stored anywhere.
async function verifyMatch(empCode, liveDescriptor, threshold) {
  if (!validateDescriptor(liveDescriptor)) return { ok: false, error: 'No usable face descriptor was provided.' };
  const meta = normalizeMeta(await getMeta(empCode));
  if (!meta || !meta.templates.length) return { ok: false, error: 'Face not registered.' };
  let distance = Infinity;
  for (const t of meta.templates) {
    const d = descriptorDistance(liveDescriptor, decryptDescriptor(t.templateEncrypted));
    if (d < distance) distance = d;
  }
  const nearestOther = await findNearestOther(liveDescriptor, empCode);
  const matchesOtherInstead = Boolean(nearestOther && nearestOther.distance < distance && nearestOther.distance < threshold);
  const matched = distance < threshold && !matchesOtherInstead;
  return { ok: true, matched, distance, nearestOtherDistance: nearestOther ? nearestOther.distance : null };
}

// FACE PUNCH BUG FIX (2026-12, direct instruction after a live incident -
// a registered employee, AR000356, genuinely could not punch for 30+
// seconds even looking directly at the camera). This REPLACES the old
// "every one of >= 3 frames must independently match" rule (verifyMatchStrict,
// see PROGRESS_REPORT.md "Round 12") with BEST-OF-N: the client still
// captures >= 3 separately-captured live frames, but the punch is accepted
// as soon as ANY ONE frame's best-matching template clears the threshold
// (and that same frame isn't a closer match to another employee) - a
// single noisy/blurry frame (ordinary webcam quality, not a spoof) no
// longer rejects an otherwise-genuine attempt. This does not loosen
// anti-spoof (antiSpoofService.assessLiveness, averaged across ALL
// frames, unchanged) or the anti-buddy-punching nearest-other check (run
// on every frame, exactly as before) - only the "one bad frame kills the
// whole batch" identity strictness is relaxed, and multi-template
// matching (MAX_TEMPLATES_PER_EMPLOYEE) gives a real face more than one
// genuine angle/lighting condition to clear in the first place.
async function verifyMatchBestOfN(empCode, liveDescriptors, threshold) {
  if (!Array.isArray(liveDescriptors) || liveDescriptors.length < 3) {
    return { ok: false, error: 'At least 3 separately-captured face frames are required.' };
  }
  if (!liveDescriptors.every(validateDescriptor)) {
    return { ok: false, error: 'No usable face descriptor was provided.' };
  }
  const meta = normalizeMeta(await getMeta(empCode));
  if (!meta || !meta.templates.length) return { ok: false, error: 'Face not registered.' };
  const ownTemplates = meta.templates.map((t) => decryptDescriptor(t.templateEncrypted));
  // N+1 FIX (2026-12, pilot-blocking) - fetch ONCE before the frame loop
  // below (was: findNearestOther's own fresh listMeta() call per frame).
  const allMetaForBatch = await listMeta();
  const frames = [];
  for (const liveDescriptor of liveDescriptors) {
    let distance = Infinity;
    for (const template of ownTemplates) {
      const d = descriptorDistance(liveDescriptor, template);
      if (d < distance) distance = d;
    }
    const nearestOther = await findNearestOther(liveDescriptor, empCode, allMetaForBatch);
    const matchesOtherInstead = Boolean(nearestOther && nearestOther.distance < distance && nearestOther.distance < threshold);
    frames.push({
      distance,
      nearestOtherDistance: nearestOther ? nearestOther.distance : null,
      nearestOtherEmpCode: nearestOther ? nearestOther.empCode : null,
      matched: distance < threshold && !matchesOtherInstead
    });
  }
  const matched = frames.some((f) => f.matched);
  // bestDistance - the distance actually used to accept (the best MATCHING
  // frame) when matched; otherwise the closest attempt across all frames,
  // purely for the reject-side debug/score display (never shown to the
  // employee as a raw number - see punchService.js's UNAUTHORIZED_FACE_MESSAGE).
  const bestDistance = matched
    ? Math.min(...frames.filter((f) => f.matched).map((f) => f.distance))
    : Math.min(...frames.map((f) => f.distance));
  // BORDERLINE MATCH (2026-12, see BORDERLINE_MATCH_MARGIN above) - only
  // meaningful when matched (an accepted punch), based on the best/closest
  // accepted frame's own distance, same frame bestDistance already uses.
  const borderline = matched && bestDistance >= threshold - BORDERLINE_MATCH_MARGIN;
  return { ok: true, matched, frames, bestDistance, borderline };
}

// FACE MATCH INCIDENT FORENSICS (2026-12, direct instruction, live incident -
// AR000356) - Owner-only, read-only. Every stored template's own metadata
// (addedAt/source/quality - there is no per-template "registered by", only
// the record-level registeredBy/registeredAt reflecting the MOST RECENT
// registration event, unchanged by this addition) plus the real pairwise
// distance between every pair of this one employee's own templates - never
// a raw descriptor anywhere in the result, only computed numbers, so this
// can never leak biometric data through a log/response the way the
// descriptor itself would.
async function templateForensics(empCode) {
  const meta = normalizeMeta(await getMeta(empCode));
  if (!meta || !meta.templates.length) return { ok: false, error: 'No face registration found for that employee.' };
  const descriptors = meta.templates.map((t) => decryptDescriptor(t.templateEncrypted));
  const templates = meta.templates.map((t) => ({ id: t.id, addedAt: t.addedAt, source: t.source, quality: t.quality }));
  const pairwiseDistances = [];
  for (let i = 0; i < descriptors.length; i++) {
    for (let j = i + 1; j < descriptors.length; j++) {
      pairwiseDistances.push({ a: meta.templates[i].id, b: meta.templates[j].id, distance: Number(descriptorDistance(descriptors[i], descriptors[j]).toFixed(4)) });
    }
  }
  // Anti-buddy cross-check (2026-12, direct instruction after AR000356
  // live incident) - same "nearest OTHER employee" comparison
  // findNearestOther/findNearestOtherSface do at punch time, but reported
  // for EVERY other registered employee here (not just the single
  // closest one) so HR can see the full distance landscape, not just the
  // winner. Own face-api distance uses the BEST (closest) of this
  // employee's own templates, same convention verifyMatchBestOfN uses.
  const sfaceOwnEmbeddings = (meta.sfaceTemplates || []).map((t) => decryptDescriptor(t.templateEncrypted));
  const all = await listMeta();
  const nearestOthers = [];
  for (const raw of all) {
    const otherMeta = normalizeMeta(raw);
    if (!otherMeta || otherMeta.empCode === empCode) continue;
    let faceApiDistance = null;
    for (const t of (otherMeta.templates || [])) {
      let otherDescriptor;
      try { otherDescriptor = decryptDescriptor(t.templateEncrypted); } catch (err) { continue; }
      for (const ownDescriptor of descriptors) {
        const d = descriptorDistance(ownDescriptor, otherDescriptor);
        if (faceApiDistance === null || d < faceApiDistance) faceApiDistance = d;
      }
    }
    let sfaceDistance = null;
    if (sfaceOwnEmbeddings.length) {
      for (const t of (otherMeta.sfaceTemplates || [])) {
        let otherEmbedding;
        try { otherEmbedding = decryptDescriptor(t.templateEncrypted); } catch (err) { continue; }
        for (const ownEmbedding of sfaceOwnEmbeddings) {
          const d = faceRecognitionService.cosineDistance(ownEmbedding, otherEmbedding);
          if (sfaceDistance === null || d < sfaceDistance) sfaceDistance = d;
        }
      }
    }
    if (faceApiDistance !== null || sfaceDistance !== null) {
      nearestOthers.push({
        empCode: otherMeta.empCode,
        faceApiDistance: faceApiDistance !== null ? Number(faceApiDistance.toFixed(4)) : null,
        sfaceDistance: sfaceDistance !== null ? Number(sfaceDistance.toFixed(4)) : null
      });
    }
  }
  nearestOthers.sort((a, b) => (a.faceApiDistance ?? Infinity) - (b.faceApiDistance ?? Infinity));
  return {
    ok: true, empCode, registeredAt: meta.registeredAt, registeredBy: meta.registeredBy,
    templateCount: meta.templates.length, templates, pairwiseDistances, nearestOthers
  };
}

// Face B - async SFace verify queue (2026-12, direct instruction). Mirrors
// findNearestOther/verifyMatchBestOfN/assessFrameIdentityConsistency above,
// but against the SEPARATE `sfaceTemplates` array (SFace embeddings,
// faceRecognitionService.cosineDistance) instead of the face-api `templates`
// array (descriptorDistance) - the two embedding spaces are never compared
// against each other. This is a BACKGROUND-ONLY check, run by
// sfaceVerifyQueueService AFTER a punch is already accepted on face-api's
// own verdict - a mismatch here never un-accepts the punch, only flags it
// "Under review" for HR (see punchService.js/punchFlagService.js). Reuses
// the SAME faceRecognitionService require already at the top of this file.

// Provisional default (2026-12) - no real SFace cross-frame pilot data
// exists yet to calibrate this the way FRAME_IDENTITY_CONSISTENCY_THRESHOLD
// was (benchmark-confirmed against face-api's own impostor floor). Chosen
// with the same reasoning as that threshold (a margin ABOVE the straight
// match threshold, since two live frames naturally vary a little more
// against each other than one frame vs. a calm registration photo) -
// revisit once real pilot cross-frame distances are seen. Low risk either
// way: this only ever affects whether a punch gets flagged "Under review"
// for HR, never whether it's accepted/rejected.
const SFACE_FRAME_CONSISTENCY_THRESHOLD = 0.65;

// N+1 FIX (2026-12, pilot-blocking) - same optional cachedAllMeta
// pattern as findNearestOther above.
async function findNearestOtherSface(embedding, excludeEmpCode, cachedAllMeta) {
  const all = cachedAllMeta || await listMeta();
  let best = null;
  for (const raw of all) {
    const meta = normalizeMeta(raw);
    if (!meta || meta.empCode === excludeEmpCode) continue;
    for (const t of meta.sfaceTemplates) {
      let otherEmbedding;
      try { otherEmbedding = decryptDescriptor(t.templateEncrypted); } catch (err) { continue; }
      const d = faceRecognitionService.cosineDistance(embedding, otherEmbedding);
      if (!best || d < best.distance) best = { empCode: meta.empCode, distance: d };
    }
  }
  return best;
}

// Same Best-of-N shape as verifyMatchBestOfN - ANY one of the submitted
// SFace embeddings clearing threshold against the employee's own best
// sfaceTemplate (and not a closer match to another employee) is enough.
async function verifySfaceBestOfN(empCode, embeddings, threshold) {
  if (!Array.isArray(embeddings) || !embeddings.length) {
    return { ok: false, error: 'No usable SFace embeddings were provided.' };
  }
  const meta = normalizeMeta(await getMeta(empCode));
  // MISSING-TEMPLATE FIX (2026-12, direct instruction, root-caused from a
  // real incident where a genuinely matching employee was flagged by SFace
  // simply because they were registered before Face B's dual-template
  // wiring existed, so they have a face-api template but NO SFace template
  // at all to compare against) - `noTemplate: true` lets
  // sfaceVerifyQueueService.runVerification distinguish this structural
  // "there is nothing to check against" case from a genuine SFace error/
  // mismatch, so it is never treated as a flag/security concern (see that
  // function's own comment). This employee is instead surfaced via the
  // separate, pre-existing "Re-register needed"/sfaceOk surfacing
  // (apBridgeService.buildFaces) - a data-migration gap, not a punch-time
  // security signal.
  if (!meta || !meta.sfaceTemplates.length) return { ok: false, error: 'No SFace template registered for this employee.', noTemplate: true };
  const ownEmbeddings = meta.sfaceTemplates.map((t) => decryptDescriptor(t.templateEncrypted));
  // N+1 FIX (2026-12, pilot-blocking) - fetch ONCE before the frame loop
  // below, same fix as verifyMatchBestOfN above.
  const allMetaForSfaceBatch = await listMeta();
  const frames = [];
  for (const liveEmbedding of embeddings) {
    let distance = Infinity;
    for (const template of ownEmbeddings) {
      const d = faceRecognitionService.cosineDistance(liveEmbedding, template);
      if (d < distance) distance = d;
    }
    const nearestOther = await findNearestOtherSface(liveEmbedding, empCode, allMetaForSfaceBatch);
    const matchesOtherInstead = Boolean(nearestOther && nearestOther.distance < distance && nearestOther.distance < threshold);
    frames.push({
      distance,
      nearestOtherDistance: nearestOther ? nearestOther.distance : null,
      matched: distance < threshold && !matchesOtherInstead,
      matchesOtherInstead
    });
  }
  const matched = frames.some((f) => f.matched);
  const bestDistance = matched
    ? Math.min(...frames.filter((f) => f.matched).map((f) => f.distance))
    : Math.min(...frames.map((f) => f.distance));
  return { ok: true, matched, frames, bestDistance };
}

// Pairwise cosine distance across the submitted SFace embeddings - a batch
// showing two different faces (not just noise on one) never happened on
// the face-api side (assessFrameIdentityConsistency already checked that
// BEFORE the punch was ever accepted), but SFace sees a different image
// (full JPEG frame vs. face-api's in-browser descriptor) so it's checked
// again independently here, same defense-in-depth reasoning.
function assessSfaceFrameConsistency(embeddings) {
  if (!Array.isArray(embeddings) || embeddings.length < 2) {
    return { consistent: true, maxDistance: 0, pairs: [] };
  }
  const pairs = [];
  let maxDistance = 0;
  for (let i = 0; i < embeddings.length; i++) {
    for (let j = i + 1; j < embeddings.length; j++) {
      const d = faceRecognitionService.cosineDistance(embeddings[i], embeddings[j]);
      pairs.push(Number(d.toFixed(4)));
      if (d > maxDistance) maxDistance = d;
    }
  }
  return { consistent: maxDistance <= SFACE_FRAME_CONSISTENCY_THRESHOLD, maxDistance, pairs };
}

module.exports = {
  DUPLICATE_DISTANCE_THRESHOLD, DESCRIPTOR_LENGTH, MAX_TEMPLATES_PER_EMPLOYEE,
  FRAME_IDENTITY_CONSISTENCY_THRESHOLD, SFACE_FRAME_CONSISTENCY_THRESHOLD, BORDERLINE_MATCH_MARGIN,
  descriptorDistance, validateDescriptor, normalizeMeta,
  listMeta, getMeta, getMetaBatch, registerFace, removeFace, findNearestOther, verifyMatch, verifyMatchBestOfN,
  assessFrameIdentityConsistency,
  templateForensics,
  computeSfaceTemplateFromPhoto, decryptDescriptor,
  findNearestOtherSface, verifySfaceBestOfN, assessSfaceFrameConsistency,
  dataUrlToBuffer
};
