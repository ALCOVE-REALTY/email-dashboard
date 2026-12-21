// Attendance & Payroll (WI) - Face B: async SFace verify queue (2026-12,
// direct instruction). Covers policyService.sfaceThreshold,
// faceTemplateService's SFace-only compare functions
// (verifySfaceBestOfN/findNearestOtherSface/assessSfaceFrameConsistency),
// sfaceVerifyQueueService (enqueue/encryption-at-rest/process/restart-
// resume/timeout sweep/never-silent-pass), punchService.recordPunch's own
// Face B wiring (adaptive wait, pending marker, missing/short/corrupt
// sfaceFrames - including an older client sending none at all - always
// flags "Under review" rather than silently skipping Face B), and
// punchFlagService's
// "Flagged Punches"/badge-count surfacing. Fully deterministic, zero real
// ONNX/model inference (faceRecognitionWorkerPool.recognizeFace is stubbed
// the same way antiSpoofService is stubbed in check-attendance-payroll-
// phase3.js - this suite is about the QUEUE/wiring logic, not the SFace
// model itself, which has its own dedicated
// check-attendance-payroll-face-recognition.js suite). Run with
// `node scripts/check-attendance-payroll-sface-verify.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

const FAKE_EMPLOYEES = [
  { employeeId: 'SF1', name: 'SFace Test Employee One', department: 'SFaceDept', status: 'ACTIVE', contactNumber: '9830001001' },
  { employeeId: 'SF2', name: 'SFace Test Employee Two', department: 'SFaceDept', status: 'ACTIVE', contactNumber: '9830001002' },
  { employeeId: 'SF3', name: 'SFace Test Employee No Sface Template', department: 'SFaceDept', status: 'ACTIVE', contactNumber: '9830001003' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

// A minimal, valid "data:image/jpeg;base64,..." string - faceTemplateService.
// dataUrlToBuffer only checks the shape (never actually JPEG-decodes it in
// THIS suite, since faceRecognitionWorkerPool.recognizeFace is stubbed
// below) - the content itself is never a real image.
function fakeJpegDataUrl(tag) {
  return 'data:image/jpeg;base64,' + Buffer.from('fake-frame-' + tag).toString('base64');
}
const THREE_FAKE_FRAMES = [fakeJpegDataUrl('a'), fakeJpegDataUrl('b'), fakeJpegDataUrl('c')];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  process.env.AP_EMP_SESSION_SECRET = 'test-only-emp-session-secret';
  process.env.AP_FACE_ENCRYPTION_KEY = 'test-only-face-key';

  const apStore = require('../src/attendancePayroll/apStore');
  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const faceRecognitionWorkerPool = require('../src/attendancePayroll/faceRecognitionWorkerPool');
  const antiSpoofService = require('../src/attendancePayroll/antiSpoofService');
  const policyService = require('../src/attendancePayroll/policyService');
  const punchService = require('../src/attendancePayroll/punchService');
  const punchFlagService = require('../src/attendancePayroll/punchFlagService');
  const sfaceVerifyQueueService = require('../src/attendancePayroll/sfaceVerifyQueueService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const cryptoUtil = require('../src/attendancePayroll/cryptoUtil');

  try {
    console.log('='.repeat(70));
    console.log('Face B - setup: office location, face-api registration, assigned policy');
    console.log('='.repeat(70));
    await officeLocationService.upsertLocation({ name: 'HQ', lat: 22.5517, lng: 88.3516, radiusM: 150, by: 'owner@test.local' });
    await ruleVersionEngine.saveShift({ effectiveFrom: '2026-01-01', isNew: false, code: 'HO1', name: 'General Shift', s: '09:00', e: '18:30', req: 8.5, half: 4.5, maxIn: '10:00', graceMin: 10, graceDays: 5, lateAct: 'HD', by: 'owner@test.local' });
    for (const empCode of ['SF1', 'SF2', 'SF3']) {
      await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode, policyCode: 'HO', by: 'owner@test.local' });
    }
    const FACE_API_DESCRIPTOR = new Array(128).fill(0).map((_, i) => i * 0.001);
    const FACE_API_LIVE_FRAMES = [0.0001, 0.0002, 0.0003].map((d) => FACE_API_DESCRIPTOR.map((n) => n + d));

    // Same stubbing convention as check-attendance-payroll-phase3.js - this
    // suite is about Face B's own queue/wiring, not the real MiniFASNet/
    // face-api inference, both of which have their own dedicated suites.
    const origAssessLiveness = antiSpoofService.assessLiveness;
    antiSpoofService.assessLiveness = async (frames) => {
      if (!Array.isArray(frames) || frames.length < 3) return { ok: false, error: 'At least 3 face frames are required for the liveness check.' };
      return { ok: true, avgScore: 0.95, minScore: 0.9, perFrame: frames.map(() => 0.95) };
    };
    const origAssessFrameQuality = antiSpoofService.assessFrameQuality;
    antiSpoofService.assessFrameQuality = () => ({ ok: true, scores: [] });
    const DUMMY_SPOOF_FRAMES = [{}, {}, {}];

    // computeSfaceTemplateFromPhoto normally runs the REAL YuNet+SFace ONNX
    // pipeline against a real uploaded photo - stubbed here (same
    // "heavy/real-model dependency, stub it" convention) so registration
    // can seed a deterministic sfaceTemplates entry with no real image at
    // all. SF3 deliberately gets NO sface template (registered with no
    // photoJpeg) - covers the "face-api-only, pre-Face-B registration"
    // case below.
    const origComputeSface = faceTemplateService.computeSfaceTemplateFromPhoto;
    const SF1_SFACE_EMBEDDING = new Array(128).fill(0).map((_, i) => i * 0.01);
    const SF2_SFACE_EMBEDDING = new Array(128).fill(0).map((_, i) => 1 - i * 0.01);
    faceTemplateService.computeSfaceTemplateFromPhoto = async (photoJpeg) => {
      if (photoJpeg === 'SF1-photo') return { ok: true, embedding: SF1_SFACE_EMBEDDING };
      if (photoJpeg === 'SF2-photo') return { ok: true, embedding: SF2_SFACE_EMBEDDING };
      return { ok: false, error: 'unexpected test photo tag' };
    };
    await faceTemplateService.registerFace({ empCode: 'SF1', descriptor: FACE_API_DESCRIPTOR, consent: true, registeredBy: 'owner@test.local', photoJpeg: 'SF1-photo' });
    await faceTemplateService.registerFace({ empCode: 'SF2', descriptor: FACE_API_DESCRIPTOR.map((n) => n + 5), consent: true, registeredBy: 'owner@test.local', photoJpeg: 'SF2-photo' });
    await faceTemplateService.registerFace({ empCode: 'SF3', descriptor: FACE_API_DESCRIPTOR.map((n) => n + 10), consent: true, registeredBy: 'owner@test.local' });
    faceTemplateService.computeSfaceTemplateFromPhoto = origComputeSface;

    // faceRecognitionWorkerPool.recognizeFace normally decodes a real JPEG
    // + runs real YuNet+SFace inference in a worker thread - stubbed here
    // to return a queue of pre-set embeddings, one per call, in order
    // (runVerification calls it once per frame, sequentially) - lets each
    // test precisely control what the "live" SFace embeddings were for its
    // 3 submitted frames without needing a real photo/model at all.
    const origRecognizeFace = faceRecognitionWorkerPool.recognizeFace;
    let embeddingQueue = [];
    faceRecognitionWorkerPool.recognizeFace = async (jpegBuffer, threshold) => {
      if (!embeddingQueue.length) throw new Error('test embeddingQueue exhausted - a test case must queue one embedding per expected recognizeFace() call');
      return { embedding: Float32Array.from(embeddingQueue.shift()), facesDetected: 1 };
    };
    function queueEmbeddings(list) { embeddingQueue = list.map((e) => e.slice()); }

    console.log('='.repeat(70));
    console.log('policyService.sfaceThreshold');
    console.log('='.repeat(70));
    await checkAsync('DEFAULT_POLICY.sfaceThreshold is 0.5828 (LFW FAR 0.01%, direct instruction)', async () => policyService.DEFAULT_POLICY.sfaceThreshold === 0.5828);
    await checkAsync('getPolicy() returns sfaceThreshold by default', async () => (await policyService.getPolicy()).sfaceThreshold === 0.5828);
    await checkAsync('updatePolicy can change sfaceThreshold independently of faceThreshold', async () => {
      const before = await policyService.getPolicy();
      const result = await policyService.updatePolicy({ sfaceThreshold: 0.5 }, 'owner@test.local');
      const after = await policyService.getPolicy();
      await policyService.updatePolicy({ sfaceThreshold: before.sfaceThreshold }, 'owner@test.local'); // restore
      return result.ok === true && after.sfaceThreshold === 0.5 && after.faceThreshold === before.faceThreshold;
    });

    console.log('='.repeat(70));
    console.log('faceTemplateService - SFace-only compare functions (cosine distance, separate embedding space)');
    console.log('='.repeat(70));
    await checkAsync('verifySfaceBestOfN matches a live embedding close to the employee\'s own sfaceTemplate', async () => {
      const close = SF1_SFACE_EMBEDDING.map((n) => n + 0.0001);
      const r = await faceTemplateService.verifySfaceBestOfN('SF1', [close], 0.5828);
      return r.ok === true && r.matched === true;
    });
    await checkAsync('verifySfaceBestOfN rejects a live embedding far from the employee\'s own sfaceTemplate', async () => {
      const far = SF2_SFACE_EMBEDDING.slice();
      const r = await faceTemplateService.verifySfaceBestOfN('SF1', [far], 0.5828);
      return r.ok === true && r.matched === false;
    });
    await checkAsync('verifySfaceBestOfN fails cleanly ("no SFace template") for an employee with no sfaceTemplates at all (SF3, pre-Face-B registration)', async () => {
      const r = await faceTemplateService.verifySfaceBestOfN('SF3', [SF1_SFACE_EMBEDDING], 0.5828);
      return r.ok === false && /No SFace template/.test(r.error);
    });
    await checkAsync('findNearestOtherSface finds SF2 as the nearest OTHER employee to an embedding close to SF2\'s own template', async () => {
      const closeToSf2 = SF2_SFACE_EMBEDDING.map((n) => n + 0.0001);
      const r = await faceTemplateService.findNearestOtherSface(closeToSf2, 'SF1');
      return r && r.empCode === 'SF2' && r.distance < 0.1;
    });
    await checkAsync('assessSfaceFrameConsistency reports consistent:true for 3 nearly-identical embeddings', async () => {
      const r = faceTemplateService.assessSfaceFrameConsistency([SF1_SFACE_EMBEDDING, SF1_SFACE_EMBEDDING.map((n) => n + 0.0001), SF1_SFACE_EMBEDDING.map((n) => n + 0.0002)]);
      return r.consistent === true;
    });
    await checkAsync('assessSfaceFrameConsistency reports consistent:false for 2 wildly different embeddings (a face swap mid-capture, SFace side)', async () => {
      const r = faceTemplateService.assessSfaceFrameConsistency([SF1_SFACE_EMBEDDING, SF2_SFACE_EMBEDDING]);
      return r.consistent === false && r.maxDistance > faceTemplateService.SFACE_FRAME_CONSISTENCY_THRESHOLD;
    });

    console.log('='.repeat(70));
    console.log('sfaceVerifyQueueService - encryption at rest, never raw frames in the store');
    console.log('='.repeat(70));
    await checkAsync('enqueue() stores every frame AES-256-GCM encrypted, never the raw bytes - and it decrypts back to the exact original', async () => {
      const original = [Buffer.from('frame-1-raw'), Buffer.from('frame-2-raw'), Buffer.from('frame-3-raw')];
      const job = await sfaceVerifyQueueService.enqueue({ punchId: 'fake-punch-enc-test', empCode: 'SF1', frameBuffers: original });
      if (!job) return false;
      const redis = apStore.getClient();
      const raw = await redis.get('ap-sface-verify:' + job.id);
      const stored = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const neverRaw = stored.framesEncrypted.every((enc, i) => !enc.includes(original[i].toString('base64')));
      const decrypted0 = Buffer.from(cryptoUtil.decryptJson('AP_FACE_ENCRYPTION_KEY', stored.framesEncrypted[0]), 'base64');
      const ok = neverRaw && decrypted0.equals(original[0]);
      await redis.del('ap-sface-verify:' + job.id); await redis.srem('ap-sface-verify-ids', job.id); // cleanup - never processed, would otherwise sit until its own TTL
      return ok;
    });

    console.log('='.repeat(70));
    console.log('punchService.recordPunch - Face B wiring (adaptive wait, missing/malformed sfaceFrames always flags Under review)');
    console.log('='.repeat(70));
    check(
      'PUNCH SPEED (item C3, 2026-12, found live) - SFACE_ADAPTIVE_WAIT_MS stays well under the 2s tap-to-verified budget (found live blocking the response for 3000ms, directly matching a reported "Verifying..." taking 3-4s) - this is a response-latency knob only, never a security control: reducing it only changes how often the same response carries the immediate verdict vs. falling back to pending, the background SFace verify itself is completely unaffected either way',
      punchService.SFACE_ADAPTIVE_WAIT_MS <= 1000
    );
    // A controlled clock is needed through the rest of this suite - same
    // reason/technique as check-attendance-payroll-phase3.js: point 6's
    // same-type-within-60s spam/duplicate guard would otherwise silently
    // MERGE every one of these back-to-back SF1 IN/OUT punches into the
    // previous one (returning the OLD record, never running Face B at all
    // for the "new" punch) - each genuinely distinct punch attempt below is
    // spaced out past that window.
    // FLAKE ROOT-CAUSED (2026-12-21): every inline-verdict check below raced a
    // REAL 500ms wait against a verify that slows down under gate CPU load
    // (-> 'pending' instead of the asserted verdict). The wait is now raised
    // for this block (test-only seam; production default untouched, asserted
    // above) so these checks are load-independent; the one test that needs
    // the 'pending' path lowers it itself and restores it.
    punchService.setSfaceAdaptiveWaitMsForTest(60000);
    const origDateNow = Date.now;
    let fakeNow = origDateNow();
    Date.now = () => fakeNow;
    function advanceClock(ms) { fakeNow += ms; }

    await checkAsync('CORRECTION (2026-12, direct instruction): a client that sends NO sfaceFrames at all (an older/un-updated client, 0 frames) still gets an accepted punch, but is flagged "Under review" (reason sface_frames_missing) - never a silent skip', async () => {
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      return r.ok === true && r.record.sface && r.record.sface.status === 'under_review' && r.record.sface.reason === 'sface_frames_missing';
    });
    await checkAsync('recordPunch OUT (same day) - fast SFace match resolves within the adaptive wait: record.sface.status is "match" inline, no background pending left over', async () => {
      queueEmbeddings([SF1_SFACE_EMBEDDING.map((n) => n + 0.0001), SF1_SFACE_EMBEDDING.map((n) => n + 0.0002), SF1_SFACE_EMBEDDING.map((n) => n + 0.0003)]);
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
      if (!r.ok || !r.record.sface || r.record.sface.status !== 'match') return false;
      const remainingIds = await sfaceVerifyQueueService.listJobIds();
      return remainingIds.length === 0; // processed+deleted synchronously, well within the 3s race
    });
    await checkAsync('a background SFace MISMATCH never un-accepts the punch (still ok:true) and flags it "Under review" on the stored record', async () => {
      advanceClock(70000);
      queueEmbeddings([SF2_SFACE_EMBEDDING, SF2_SFACE_EMBEDDING, SF2_SFACE_EMBEDDING]); // far from SF1's own template
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
      if (!r.ok) return false; // the punch itself must still be accepted - face-api's own verdict is untouched by Face B
      const stored = await punchService.getRecord(r.record.id);
      return stored.sface && stored.sface.status === 'under_review' && stored.sface.reason === 'sface_no_match';
    });
    await checkAsync('an anti-buddy SFace match (closer to a DIFFERENT employee\'s own sfaceTemplate) also flags "Under review"', async () => {
      advanceClock(70000);
      queueEmbeddings([SF2_SFACE_EMBEDDING.map((n) => n + 0.0001), SF2_SFACE_EMBEDDING.map((n) => n + 0.0002), SF2_SFACE_EMBEDDING.map((n) => n + 0.0003)]);
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
      if (!r.ok) return false;
      const stored = await punchService.getRecord(r.record.id);
      return stored.sface && stored.sface.status === 'under_review';
    });
    await checkAsync('cross-frame-inconsistent SFace embeddings flag "Under review" with reason sface_frame_inconsistent', async () => {
      advanceClock(70000);
      queueEmbeddings([SF1_SFACE_EMBEDDING, SF2_SFACE_EMBEDDING, SF1_SFACE_EMBEDDING]); // a "face swap mid-capture" shape, SFace side
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
      if (!r.ok) return false;
      const stored = await punchService.getRecord(r.record.id);
      return stored.sface && stored.sface.status === 'under_review' && stored.sface.reason === 'sface_frame_inconsistent';
    });
    await checkAsync('FACE_SECURITY.md #9 (2026-12-13, direct instruction) - YuNet detecting a 2nd face in ANY of the 3 live SFace frames flags "Under review" (reason multi_face) - a genuine, server-side, non-spoofable-by-a-modified-client check, independent of (and a backstop for) the face-api.js client-side multi-face reject in demo-engine.js/attendx.js\'s own faceLoop', async () => {
      advanceClock(70000);
      const origRecognizeFaceLocal = faceRecognitionWorkerPool.recognizeFace;
      let callCount = 0;
      faceRecognitionWorkerPool.recognizeFace = async () => {
        callCount++;
        // the 2nd of the 3 frames is the one with a 2nd face - proves ANY
        // frame triggers this, not just the first.
        if (callCount === 2) return { embedding: Float32Array.from(SF1_SFACE_EMBEDDING), facesDetected: 2 };
        return { embedding: Float32Array.from(SF1_SFACE_EMBEDDING), facesDetected: 1 };
      };
      try {
        const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
        if (!r.ok) return false; // the punch itself must still be accepted - face-api's own verdict is untouched by Face B
        const stored = await punchService.getRecord(r.record.id);
        return stored.sface && stored.sface.status === 'under_review' && stored.sface.reason === 'multi_face' && stored.sface.facesDetected === 2;
      } finally {
        faceRecognitionWorkerPool.recognizeFace = origRecognizeFaceLocal;
      }
    });
    await checkAsync('MISSING-TEMPLATE FIX (2026-12, direct instruction, root-caused from a real incident): an employee with no SFace template at all (SF3, pre-Face-B registration) is accepted and marked "no_template" (reason sface_no_template) - NOT "under_review" - there is nothing to verify against, so this is never treated as a flag/mismatch', async () => {
      queueEmbeddings([SF1_SFACE_EMBEDDING, SF1_SFACE_EMBEDDING, SF1_SFACE_EMBEDDING]); // content irrelevant - SF3 has zero sfaceTemplates to compare against
      // SF3 was registered with descriptor FACE_API_DESCRIPTOR.map(n=>n+10) - resend the SAME shape with small per-frame deltas so face-api's own accept still succeeds.
      const liveFrames = [0.0001, 0.0002, 0.0003].map((d) => FACE_API_DESCRIPTOR.map((n) => n + 10 + d));
      const r2 = await punchService.recordPunch({ empCode: 'SF3', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: liveFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
      if (!r2.ok) return false;
      const stored = await punchService.getRecord(r2.record.id);
      return stored.sface && stored.sface.status === 'no_template' && stored.sface.reason === 'sface_no_template';
    });
    await checkAsync('MISSING-TEMPLATE FIX (2026-12): the "no_template" punch above is never counted in "N under review" and never appears in Flagged Punches - it is a data-migration gap, not a security concern', async () => {
      const items = await punchFlagService.listFlaggedPunches(500);
      const flaggedForSf3 = items.some((it) => it.kind === 'sface_under_review' && it.after && it.after.empCode === 'SF3');
      return !flaggedForSf3;
    });
    await checkAsync('faceTemplateService.verifySfaceBestOfN still reports noTemplate:true on its own ok:false result for SF3 (the signal sfaceVerifyQueueService keys off of)', async () => {
      const r = await faceTemplateService.verifySfaceBestOfN('SF3', [SF1_SFACE_EMBEDDING], 0.5828);
      return r.ok === false && r.noTemplate === true;
    });
    await checkAsync('CORRECTION (2026-12): malformed sfaceFrames (1 frame) is still accepted but flagged "Under review" (sface_frames_missing), never a silent skip, and never queued', async () => {
      advanceClock(70000);
      const before = (await sfaceVerifyQueueService.listJobIds()).length;
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: [fakeJpegDataUrl('only-one')] });
      const after = (await sfaceVerifyQueueService.listJobIds()).length;
      return r.ok === true && r.record.sface && r.record.sface.status === 'under_review' && r.record.sface.reason === 'sface_frames_missing' && after === before;
    });
    await checkAsync('CORRECTION (2026-12): malformed sfaceFrames (2 frames) also flags "Under review" (sface_frames_missing), never a silent skip', async () => {
      advanceClock(70000);
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: [fakeJpegDataUrl('a'), fakeJpegDataUrl('b')] });
      return r.ok === true && r.record.sface && r.record.sface.status === 'under_review' && r.record.sface.reason === 'sface_frames_missing';
    });
    await checkAsync('CORRECTION (2026-12): 3 frames present but one is a corrupt/non-JPEG-dataURL string also flags "Under review" (sface_frames_missing), never a silent skip', async () => {
      advanceClock(70000);
      const r = await punchService.recordPunch({ empCode: 'SF1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: [fakeJpegDataUrl('a'), 'not-a-real-data-url', fakeJpegDataUrl('c')] });
      return r.ok === true && r.record.sface && r.record.sface.status === 'under_review' && r.record.sface.reason === 'sface_frames_missing';
    });

    console.log('='.repeat(70));
    console.log('sfaceVerifyQueueService - adaptive wait timeout (real ~3s wait), restart-resume, and the timeout sweep (never silent pass)');
    console.log('='.repeat(70));
    await checkAsync('a SLOW background verify (past the adaptive wait) responds "pending" immediately, then the record itself updates once the background verify actually finishes', async () => {
      let resolveSlow;
      const slowPromise = new Promise((resolve) => { resolveSlow = resolve; });
      const origProcessJobNow = sfaceVerifyQueueService.processJobNow;
      sfaceVerifyQueueService.processJobNow = async (job) => {
        await slowPromise; // held open until this test explicitly releases it, well past the 3s adaptive-wait race
        return origProcessJobNow(job);
      };
      punchService.setSfaceAdaptiveWaitMsForTest(150); // the 'pending' path needs a short real wait; the verify is held open by slowPromise so this is load-independent
      try {
        advanceClock(70000);
        queueEmbeddings([SF1_SFACE_EMBEDDING.map((n) => n + 0.0001), SF1_SFACE_EMBEDDING.map((n) => n + 0.0002), SF1_SFACE_EMBEDDING.map((n) => n + 0.0003)]);
        const r = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: FACE_API_LIVE_FRAMES, antiSpoofFrames: DUMMY_SPOOF_FRAMES, sfaceFrames: THREE_FAKE_FRAMES });
        const immediatelyPending = r.ok === true && r.record.sface && r.record.sface.status === 'pending';
        resolveSlow();
        // Poll for the real state instead of a fixed sleep (standing
        // convention - a fixed delay here would need to safely outlast
        // several real round trips through the local fake-store HTTP
        // server inside the background chain: runVerification's
        // decrypt+recognizeFace x3 + verifySfaceBestOfN's own
        // listMeta()/findNearestOtherSface scans + applySfaceResultToPunch's
        // getRecord+saveRecord - a fixed number would either be flaky under
        // load or needlessly slow every run).
        let stored = null;
        for (let i = 0; i < 100; i++) {
          stored = await punchService.getRecord(r.record.id);
          if (stored && stored.sface && stored.sface.status !== 'pending') break;
          await delay(20);
        }
        return immediatelyPending && stored.sface && stored.sface.status === 'match';
      } finally {
        punchService.setSfaceAdaptiveWaitMsForTest(60000);
        sfaceVerifyQueueService.processJobNow = origProcessJobNow;
      }
    });
    await checkAsync('restart-resume: a job seeded directly into the store (no in-memory state at all, simulating a job surviving a restart) is picked up and completed by sweepAndProcessOneTick()', async () => {
      advanceClock(70000);
      const liveFrames = [0.0001, 0.0002, 0.0003].map((d) => FACE_API_DESCRIPTOR.map((n) => n + d));
      const seedPunch = await punchService.recordPunch({ empCode: 'SF1', type: 'OUT', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: liveFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES }); // no sfaceFrames here - we enqueue a job for it by hand below, standing in for "a punch whose job survived a process restart"
      queueEmbeddings([SF1_SFACE_EMBEDDING.map((n) => n + 0.0001), SF1_SFACE_EMBEDDING.map((n) => n + 0.0002), SF1_SFACE_EMBEDDING.map((n) => n + 0.0003)]);
      const job = await sfaceVerifyQueueService.enqueue({ punchId: seedPunch.record.id, empCode: 'SF1', frameBuffers: [Buffer.from('a'), Buffer.from('b'), Buffer.from('c')] });
      await sfaceVerifyQueueService.sweepAndProcessOneTick(); // no processJobNow call from the request path at all - this IS the recovery path
      const stored = await punchService.getRecord(seedPunch.record.id);
      const jobGone = (await sfaceVerifyQueueService.getJob(job.id)) === null;
      return stored.sface && stored.sface.status === 'match' && jobGone;
    });
    await checkAsync('forced retry: a job pending past SWEEP_TIMEOUT_MS (10 min) gets ONE prioritized real attempt, not an immediate give-up - attempts increments and it resolves via genuine verification', async () => {
      advanceClock(70000);
      queueEmbeddings([SF1_SFACE_EMBEDDING.map((n) => n + 0.0001), SF1_SFACE_EMBEDDING.map((n) => n + 0.0002), SF1_SFACE_EMBEDDING.map((n) => n + 0.0003)]);
      const liveFrames = [0.0001, 0.0002, 0.0003].map((d) => FACE_API_DESCRIPTOR.map((n) => n + d));
      const seedPunch = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: liveFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      const job = await sfaceVerifyQueueService.enqueue({ punchId: seedPunch.record.id, empCode: 'SF1', frameBuffers: [Buffer.from('a'), Buffer.from('b'), Buffer.from('c')] });
      const redis = apStore.getClient();
      const raw = await redis.get('ap-sface-verify:' + job.id);
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      parsed.enqueuedAt = Date.now() - (sfaceVerifyQueueService.SWEEP_TIMEOUT_MS + 5000); // just past the retry threshold, well within the grace window - not yet a give-up
      await redis.set('ap-sface-verify:' + job.id, JSON.stringify(parsed));
      await sfaceVerifyQueueService.sweepAndProcessOneTick(); // one tick is enough - the forced-retry branch handles it immediately, no waiting for the normal oldest-first pick
      const stored = await punchService.getRecord(seedPunch.record.id);
      const jobGone = (await sfaceVerifyQueueService.getJob(job.id)) === null;
      // A real match (not 'verify_timeout') proves this was an actual retried attempt, not an immediate give-up.
      return stored.sface && stored.sface.status === 'match' && jobGone;
    });
    await checkAsync('backstop: a job whose forced retry already ran (attempts>=1) and is STILL unresolved this far past SWEEP_TIMEOUT_MS+RETRY_GRACE_MS is forced to "Under review" (reason verify_timeout) - never pending forever', async () => {
      advanceClock(70000);
      const liveFrames = [0.0001, 0.0002, 0.0003].map((d) => FACE_API_DESCRIPTOR.map((n) => n + d));
      const seedPunch = await punchService.recordPunch({ empCode: 'SF1', type: 'IN', lat: 22.5517, lng: 88.3516, accuracyM: 10, faceDescriptors: liveFrames, antiSpoofFrames: DUMMY_SPOOF_FRAMES });
      const job = await sfaceVerifyQueueService.enqueue({ punchId: seedPunch.record.id, empCode: 'SF1', frameBuffers: [Buffer.from('a'), Buffer.from('b'), Buffer.from('c')] });
      const redis = apStore.getClient();
      const raw = await redis.get('ap-sface-verify:' + job.id);
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      parsed.attempts = 1; // simulates its forced retry already having happened (and failed to resolve it)
      parsed.enqueuedAt = Date.now() - (sfaceVerifyQueueService.SWEEP_TIMEOUT_MS + sfaceVerifyQueueService.RETRY_GRACE_MS + 5000); // backdate past the FULL give-up deadline
      await redis.set('ap-sface-verify:' + job.id, JSON.stringify(parsed));
      await sfaceVerifyQueueService.sweepAndProcessOneTick();
      const stored = await punchService.getRecord(seedPunch.record.id);
      const jobGone = (await sfaceVerifyQueueService.getJob(job.id)) === null;
      return stored.sface && stored.sface.status === 'under_review' && stored.sface.reason === 'verify_timeout' && jobGone;
    });

    console.log('='.repeat(70));
    console.log('punchFlagService - Flagged Punches + "N under review" badge count');
    console.log('='.repeat(70));
    await checkAsync('countSfaceUnderReview() reflects the real count of under_review punches recorded above', async () => {
      const n = await punchFlagService.countSfaceUnderReview();
      return n >= 3; // mismatch + anti-buddy + frame-inconsistent + timeout-sweep cases above, at least
    });
    await checkAsync('listFlaggedPunches() includes a kind:"sface_under_review" entry for a flagged punch', async () => {
      const items = await punchFlagService.listFlaggedPunches(500);
      return items.some((it) => it.kind === 'sface_under_review' && it.after && it.after.empCode === 'SF1');
    });

    console.log('='.repeat(70));
    console.log('sfaceVerifyQueueService.displaySfaceStatus - defensive display-side fallback');
    console.log('='.repeat(70));
    await checkAsync('a punch whose sface is still "pending" well past SWEEP_TIMEOUT_MS+RETRY_GRACE_MS displays as under_review even before any sweep has physically run', async () => {
      const staleRecord = { serverTs: Date.now() - (sfaceVerifyQueueService.SWEEP_TIMEOUT_MS + sfaceVerifyQueueService.RETRY_GRACE_MS + 1000), sface: { status: 'pending' } };
      return sfaceVerifyQueueService.displaySfaceStatus(staleRecord) === 'under_review';
    });
    await checkAsync('a punch still within the retry window (past SWEEP_TIMEOUT_MS but not yet past the grace deadline) still displays as pending, not under_review', async () => {
      const retryingRecord = { serverTs: Date.now() - (sfaceVerifyQueueService.SWEEP_TIMEOUT_MS + 1000), sface: { status: 'pending' } };
      return sfaceVerifyQueueService.displaySfaceStatus(retryingRecord) === 'pending';
    });
    await checkAsync('a genuinely fresh "pending" punch still displays as pending', async () => {
      const freshRecord = { serverTs: Date.now(), sface: { status: 'pending' } };
      return sfaceVerifyQueueService.displaySfaceStatus(freshRecord) === 'pending';
    });
    await checkAsync('a punch with no sface field at all displays as null (Face B never ran for it)', async () => {
      return sfaceVerifyQueueService.displaySfaceStatus({ serverTs: Date.now() }) === null;
    });

    console.log('='.repeat(70));
    console.log('faceRecognitionWorkerPool - cold-start preload (2026-12, investigated after the AR000356 incident)');
    console.log('='.repeat(70));
    // Static source check, not a real boot - actually calling init() here
    // would spawn real worker_threads and load the real ONNX models (the
    // exact "heavy/real-model dependency" this suite otherwise stubs
    // throughout via faceRecognitionWorkerPool.recognizeFace). server.js
    // itself can't be require()'d directly in a test either (it calls
    // app.listen() unconditionally off Vercel). A source-text assertion is
    // the same convention check-attendance-payroll-punch-perf-ui.js already
    // uses client-side for "models preload at app-load, not at tap".
    await checkAsync('server.js preloads the SFace worker pool in the background right after boot (never on the first real punch) - faceRecognitionWorkerPool.init() is called, not left purely lazy', async () => {
      const fs = require('fs');
      const path = require('path');
      const serverJs = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
      const requiresPool = /require\(['"]\.\/src\/attendancePayroll\/faceRecognitionWorkerPool['"]\)/.test(serverJs);
      const callsInit = /faceRecognitionWorkerPool\.init\(\)\.catch\(/.test(serverJs);
      return requiresPool && callsInit;
    });
    await checkAsync('faceRecognitionWorkerPool.init is exported and is a function (the exact call server.js makes at boot) - never actually invoked here, which would spawn real worker_threads/load real ONNX models in this otherwise-stubbed suite', () => {
      const pool = require('../src/attendancePayroll/faceRecognitionWorkerPool');
      return typeof pool.init === 'function';
    });

    Date.now = origDateNow;
    antiSpoofService.assessLiveness = origAssessLiveness;
    antiSpoofService.assessFrameQuality = origAssessFrameQuality;
    faceRecognitionWorkerPool.recognizeFace = origRecognizeFace;
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  require('./testBootstrap').printRealApiCostLine();
  console.log('='.repeat(70));
}

main()
  .catch((err) => { console.error('SUITE CRASHED', err); fail++; })
  .finally(() => process.exit(fail ? 1 : 0));
