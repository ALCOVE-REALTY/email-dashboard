// Attendance & Payroll (WI) - Policy Engine data (handover §5 ap_policy).
// Single blob, same convention as leaveService's leave-types catalog -
// Phase 3 only needs the face-match/liveness fields for the punch flow;
// the full Policy Engine admin page (PF/ESIC/PT constants, PL/WFH
// defaults, cutoff day) is a later phase's UI on top of this same store.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const POLICY_KEY = 'ap-policy';
const AUDIT_GROUP = 'attendance-payroll-policy';

// CRITICAL SECURITY FIX (2026-12, direct instruction after a live incident -
// see docs/attendance-payroll/PROGRESS_REPORT.md "Round 12" for the full
// root-cause writeup): the old 'auto' liveness mode ONLY required a face to
// be detected on a second frame - it never verified the person was actually
// LIVE in front of the camera, so a static printed photo or a phone/screen
// held up to the camera satisfied it trivially. 'blink'/'off' were equally
// weak (a client-side-only heuristic, or nothing at all). All three are now
// REMOVED - only two options remain, both backed by a REAL server-side
// passive anti-spoof model (antiSpoofService.js, MiniFASNet ONNX) that
// independently scores whether the submitted face crops show a live person
// or a print/replay attack:
//   'ai'        - recommended default. A clearly-live score accepts
//                 immediately; a borderline score requires one active
//                 challenge (turn head left/right, server-assigned,
//                 verified via the real yaw delta across the submitted
//                 frames) before accepting; a clearly-fake score rejects
//                 outright.
//   'ai_strict' - every punch requires the active challenge, regardless of
//                 how confident the passive anti-spoof score already is.
// Any legacy stored value ('auto'/'blink'/'off') is upgraded to 'ai' on
// read (normalizeLivenessMode below) - never silently kept insecure.
//
// FACE PUNCH BUG FIX (2026-12, direct instruction after a live incident -
// a registered employee, AR000356, genuinely could not punch for 30+
// seconds straight even looking directly at the camera): the "Strict 0.45
// + every one of >=3 frames must independently match" combination from
// the incident above was TOO strict for a normal webcam - a single noisy/
// blurry frame (common on a laptop webcam under ordinary lighting) failed
// the WHOLE batch, even though most frames matched fine. Reverted to
// "Standard 0.50" (handover §6d's own two named presets) now that
// faceTemplateService's matching is best-of-N across frames (any ONE
// frame clearing the threshold, plus the anti-buddy-punching nearest-
// other check on that same frame, is enough) instead of requiring every
// frame to independently pass - see verifyMatchBestOfN's own comment.
const DEFAULT_POLICY = {
  faceThreshold: 0.5,
  livenessMode: 'ai', // 'ai' | 'ai_strict' - see comment above, nothing else is valid anymore
  // Anti-spoof (MiniFASNet) thresholds - the real/spoof score is a 0-1
  // "real" class probability, averaged across every submitted crop (see
  // antiSpoofService.assessLiveness). >= livenessPassScore accepts
  // immediately in 'ai' mode; between the two thresholds is "borderline"
  // and requires the active challenge; below livenessChallengeScore
  // rejects outright regardless of mode (not even a challenge can save a
  // confidently-fake score).
  livenessPassScore: 0.7,
  livenessChallengeScore: 0.4,
  // CALIBRATION-DRIVEN REDESIGN (2026-12, direct instruction after reviewing
  // AR000356's real calibration data) - livenessPassScore/livenessChallengeScore
  // above now apply ONLY to 'ai_strict' mode's own hard-floor-then-challenge
  // flow (unchanged). The default 'ai' mode no longer uses a single avg-score
  // band with a stateless frame-count retry (BORDERLINE_RETRY_FRAME_COUNT is
  // retired) - the real data showed badly overlapping ranges between a
  // genuinely live face in low light and a held-up photo, so a single avg
  // threshold could never cleanly separate them. Replaced with: (1) a frame
  // quality gate (antiSpoofService.assessFrameQuality) that asks for better
  // lighting instead of guessing on a dark/blurry frame, then (2) a per-frame
  // MAJORITY vote at this one threshold - a MAJORITY of the submitted frames
  // (>= half, rounded up) must independently score >= livenessMajorityThreshold
  // for the attempt to count as live. A single high-scoring frame among mostly
  // low ones (or vice versa) never decides it alone.
  livenessMajorityThreshold: 0.45,
  // Anti-spoof enforcement mode (2026-12, direct instruction, pilot rollout) -
  // 'shadow' (default): a majority-vote liveness FAIL is recorded as a
  // suspected-spoof flag (visible to HR in Flagged punches as "suspected")
  // but never blocks the punch itself - face match + location are still
  // enforced normally. 'enforce': the same fail actually rejects the punch
  // and counts toward the existing 3-per-day auto-block, same as the old
  // spoof_detected/spoof_borderline_after_retry behavior. Switch to 'enforce'
  // only once Shadow mode has logged enough real production data to trust
  // the majority-vote threshold above.
  spoofMode: 'shadow',
  pfRate: 0.12,
  pfCeiling: 15000,
  esicLimit: 21000,
  esicEeRate: 0.0075,
  esicErRate: 0.0325,
  wfhMonthlyCap: 4,
  // Console Phase 2 write-hooks (2026-12) - the demo's own policy page
  // (V.policy) edits these 3 via setPol() too, but until now they were
  // never backed by a real field here at all - apBridgeService.js/
  // apConsoleBridgeService.js bridged them as FIXED literals
  // (plAnnual:15, otMult:0, hrWa:'919830000001') with a comment saying so
  // explicitly. Defaults below match those exact literals, so bridging
  // them for real changes nothing for anyone who hasn't used the new
  // POST /policy route yet. `cutoff`/`geoRadius`/`mpLop` stay OUT of this
  // store on purpose - the demo's own cutoff input is `disabled` (locked
  // by design, hardcoded 24th - see attendance-payroll-console.html's
  // own sbf text) and geoRadius/mpLop have no setPol() UI at all.
  plAnnual: 15,
  otMultiplier: 0,
  hrWhatsappNumber: '919830000001',
  // Face B - async SFace verify queue (2026-12, direct instruction). SFace
  // embeddings are compared via faceRecognitionService.cosineDistance (same
  // "1 - cosine similarity" metric the LFW benchmark itself was run
  // against, see FACE_SECURITY.md item #1 and models/MODELS.md) - 0.5828 is
  // the best-FRR-@-FAR-0.01% operating point from that benchmark, a
  // DIFFERENT number from faceThreshold (face-api.js's own Euclidean
  // descriptor distance) - the two are never interchangeable. This is a
  // BACKGROUND-ONLY check (never blocks a punch - see punchService.js's own
  // Face B comment) - Owner-only edit (attendancePayrollRoutes.js's
  // POST /policy/sface), audited same as every other policy write.
  sfaceThreshold: 0.5828,
  // FACE_SECURITY.md item #5 (basic-only, 2026-12, direct instruction) - a GPS
  // fix worse than this many metres is rejected outright (friendly retry, never
  // counted as a real attempt - same shape as the existing frame-quality gate)
  // BEFORE any geofence distance check runs, instead of the existing
  // Math.min(accuracyM, 50) slack silently papering over a wildly bad fix.
  // Deliberately a POLICY SETTING, not a hardcoded constant - Subhodeep wants
  // to watch the real per-site accuracyM distribution during the pilot (every
  // punch attempt logs its accuracyM, pass or fail) and tune this ceiling from
  // that data, never a guessed one-time number. Owner/Full-access edit only,
  // audited - same gate as every other MISC_POLICY_FIELDS entry.
  gpsMaxAccuracyM: 100
};

const LEGACY_LIVENESS_MODES = { auto: 'ai', blink: 'ai', off: 'ai' };
function normalizeLivenessMode(mode) {
  if (mode === 'ai' || mode === 'ai_strict') return mode;
  if (LEGACY_LIVENESS_MODES[mode]) return LEGACY_LIVENESS_MODES[mode];
  return DEFAULT_POLICY.livenessMode;
}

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

// LOCAL-ONLY SPOOF ENFORCE OVERRIDE (2026-12, direct instruction) - lets
// Subhodeep test the photo/video anti-spoof reject path (item B, checklist
// scenario iii) without ever touching the real stored policy or its
// 'shadow' default. Double-gated, same convention as punchService.js's own
// debugPunchEnabled(): only applies when this process is genuinely a local
// test store (AP_LOCAL_STORE=1) AND the env var below is explicitly set -
// a production process can never read AP_LOCAL_STORE as true, so this can
// never fire there regardless of what env vars happen to be set.
function spoofEnforceLocalOverrideActive() {
  return apStore.isLocalStoreEnabled() && process.env.AP_FORCE_SPOOF_ENFORCE_LOCAL === '1';
}
async function getPolicy() {
  const redis = getClient();
  if (!redis) {
    const policy = Object.assign({}, DEFAULT_POLICY);
    if (spoofEnforceLocalOverrideActive()) policy.spoofMode = 'enforce';
    return policy;
  }
  try {
    const raw = await redis.get(POLICY_KEY);
    if (!raw) {
      await redis.set(POLICY_KEY, JSON.stringify(DEFAULT_POLICY));
      const policy = Object.assign({}, DEFAULT_POLICY);
      if (spoofEnforceLocalOverrideActive()) policy.spoofMode = 'enforce';
      return policy;
    }
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const merged = Object.assign({}, DEFAULT_POLICY, parsed);
    merged.livenessMode = normalizeLivenessMode(merged.livenessMode);
    if (spoofEnforceLocalOverrideActive()) merged.spoofMode = 'enforce';
    return merged;
  } catch (err) {
    const policy = Object.assign({}, DEFAULT_POLICY);
    if (spoofEnforceLocalOverrideActive()) policy.spoofMode = 'enforce';
    return policy;
  }
}

// updatePolicy is read-modify-write (read the whole blob, merge the patch,
// write the whole blob back) - two calls overlapping (e.g. the Policy page's
// group-6 write-hook firing a single-key PATCH per field, two fields changed
// in quick succession) can otherwise race: the second call's own read can
// land before the first call's write, silently losing the first call's
// change once the second call writes back its own merge of the STALE state.
// Found live while testing group 6 (two sequential setPol() calls for
// esicEE/esicER - the second write silently discarded the first). Fixed
// with an in-process promise-chain mutex - this app runs as a single Node
// process per deployment (no cluster/multi-instance - see CLAUDE.md's own
// "Deployment" section), so serializing every call through one chain here
// fully closes the race with no new dependency and no cross-process lock
// needed.
let updateQueue = Promise.resolve();
async function updatePolicy(patch, by) {
  const redis = getClient();
  if (!redis) return { ok: false, error: 'Store unavailable.' };
  const run = updateQueue.then(async () => {
    const before = await getPolicy();
    const after = Object.assign({}, before, patch);
    after.livenessMode = normalizeLivenessMode(after.livenessMode);
    await redis.set(POLICY_KEY, JSON.stringify(after));
    await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after, source: by || null });
    return { ok: true, policy: after };
  });
  // Never let one failed/rejected update permanently wedge the queue for
  // every update after it - the chain always advances, even on failure.
  updateQueue = run.catch(() => {});
  return run;
}

module.exports = { DEFAULT_POLICY, getPolicy, updatePolicy, wbProfessionalTax, normalizeLivenessMode };
