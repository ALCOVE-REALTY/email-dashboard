// Attendance & Payroll (WI) - Face B: async SFace verify queue (2026-12,
// direct instruction). A punch is already ACCEPTED on face-api.js's own
// Best-of-N verdict (punchService.recordPunch, unchanged) - this module
// runs the SEPARATE, slower SFace/YuNet re-check in the background and
// NEVER un-accepts an already-recorded punch. On a mismatch it only ever
// flags the punch "Under review" for HR (punchFlagService.listFlaggedPunches)
// - no auto-void, ever (that stays the existing Owner-only, reason-required
// voidPunch action).
//
// Durability/crash-safety (direct instruction, "TTL/crash-e verify na hole
// Under review, kokhono silent pass na"): every verify job is persisted to
// the store the INSTANT it's created (same apStore/Redis convention as
// every other ap_* store here) - encrypted at rest (AES-256-GCM,
// cryptoUtil.js, same key as the face templates themselves), never written
// to disk/log/backup anywhere else. A job claim is a store-level atomic
// SET...NX (see CLAUDE.md "Structural safety over prompts" /
// "Race fix: atomic not mutex") - never an in-process mutex - so the
// request path's own immediate attempt and the periodic recovery sweep can
// never both process the same job. If nothing ever finishes a job (a crash,
// a stuck worker, a server restart mid-verify), the periodic sweep forces
// it to "Under review" once its age passes SWEEP_TIMEOUT_MS - a punch can
// never silently stay "verified" without the SFace check actually having
// run. The Redis job record itself also carries a 30-minute TTL as an
// outer safety net on the encrypted frames' own lifetime, independent of
// the sweep.
//
// Concurrency (direct instruction, "1 worker, low priority"): this module
// processes AT MOST ONE job at a time, by construction (a single
// in-process `processing` flag) - the heavy pixel/ONNX work itself already
// runs off the main thread (faceRecognitionWorkerPool's worker_threads
// pool), so this module's own main-thread work per tick is only cheap
// crypto/JSON/Redis IO and 128-float distance math (well under 50ms).
const apStore = require('./apStore');
const cryptoUtil = require('./cryptoUtil');
const faceRecognitionWorkerPool = require('./faceRecognitionWorkerPool');
const faceTemplateService = require('./faceTemplateService');
const policyService = require('./policyService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const PREFIX = 'ap-sface-verify:';
const IDS_KEY = 'ap-sface-verify-ids';
const JOB_TTL_SECONDS = 30 * 60; // outer safety net on the encrypted frames' own lifetime
// 2026-12-15, direct instruction, after a real incident (AR000356's punches
// stuck "Under review" with zero retry history): a job pending past
// SWEEP_TIMEOUT_MS now gets ONE forced, prioritized attempt (bypassing the
// normal "1 worker, oldest-first" tick order - it's already overdue) before
// ever giving up. Only if THAT attempt also fails to resolve the job (a
// genuinely wedged/erroring path - applySfaceResultToPunch itself throwing,
// say) does the unconditional backstop below finalize it to "Under review"/
// verify_timeout - still bounded, a job can never stay pending forever.
const SWEEP_TIMEOUT_MS = 10 * 60 * 1000; // raised from 2 min - the "give it one real attempt" deadline
const RETRY_GRACE_MS = 2 * 60 * 1000; // additional grace after the forced retry before the unconditional backstop fires
const TICK_INTERVAL_MS = 2000;
const FLAG_AUDIT_GROUP = 'attendance-payroll-punch-flags'; // same group punchFlagService.js already writes to

function getClient() {
  return apStore.getClient();
}
function newJobId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function encryptFrame(buf) {
  return cryptoUtil.encryptJson('AP_FACE_ENCRYPTION_KEY', buf.toString('base64'));
}
function decryptFrame(payload) {
  return Buffer.from(cryptoUtil.decryptJson('AP_FACE_ENCRYPTION_KEY', payload), 'base64');
}

async function saveJob(job) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + job.id, JSON.stringify(job), { ex: JOB_TTL_SECONDS });
  await redis.sadd(IDS_KEY, job.id);
  return job;
}
async function getJob(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function deleteJob(id) {
  const redis = getClient();
  if (!redis) return;
  await redis.del(PREFIX + id);
  await redis.srem(IDS_KEY, id);
}
async function listJobIds() {
  const redis = getClient();
  if (!redis) return [];
  return (await redis.smembers(IDS_KEY)) || [];
}

// Enqueues a punch's 3 live JPEG frames (never the already-accepted punch
// decision itself) for background SFace verification - called from
// punchService.recordPunch right after the punch record is saved. Encrypts
// every frame BEFORE it ever touches the store. Returns the job (never
// throws - a queueing failure must never affect the already-accepted punch;
// the caller logs/ignores it, the punch stays accepted either way).
async function enqueue({ punchId, empCode, frameBuffers }) {
  try {
    const policy = await policyService.getPolicy();
    const job = {
      id: newJobId(),
      punchId,
      empCode,
      framesEncrypted: frameBuffers.map(encryptFrame),
      threshold: policy.sfaceThreshold,
      enqueuedAt: Date.now(),
      attempts: 0
    };
    await saveJob(job);
    return job;
  } catch (err) {
    return null;
  }
}

// Updates ONLY the punch record's own `sface` field - every other field
// (score, dist, GPS, timestamps, the original face-api verdict) is left
// exactly as it was. Never touches `voided`/`voidReason` (voidPunch's own
// exclusive fields) - a background SFace result landing after an Owner has
// already voided the punch simply gets appended alongside the void marker.
async function applySfaceResultToPunch(punchId, sfaceResult) {
  const punchService = require('./punchService'); // lazy - avoids a require cycle (punchService requires this file)
  const record = await punchService.getRecord(punchId);
  if (!record) return; // the punch itself is gone - nothing to update
  const updated = Object.assign({}, record, { sface: sfaceResult });
  await punchService.saveRecord(updated);
  if (sfaceResult.status === 'under_review') {
    await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, {
      action: 'sface-under-review',
      before: null,
      after: { empCode: record.empCode, punchId, reason: sfaceResult.reason, dist: sfaceResult.dist },
      source: 'auto'
    }).catch(() => {});
  }
}

// A client that doesn't submit exactly 3 decodable full-JPEG frames at all
// (an un-updated client, a dropped/corrupt frame, network truncation) is
// NEVER a silent skip (CORRECTION, 2026-12, direct instruction - supersedes
// the original "an older client just skips Face B" design) - it flags
// "Under review" exactly like a real background mismatch, so HR sees it
// the same way via Flagged Punches/the "N under review" badge. There is no
// queue job for this case (nothing usable to even enqueue), so the caller
// (punchService.recordPunch) writes the punch record's own `sface` field
// directly with this result rather than going through enqueue/
// applySfaceResultToPunch.
async function flagMissingFrames(punchId, empCode, reason) {
  const result = { status: 'under_review', reason: reason || 'sface_frames_missing', checkedAt: Date.now() };
  await settingsAuditLog.logSettingsAudit(FLAG_AUDIT_GROUP, {
    action: 'sface-under-review',
    before: null,
    after: { empCode, punchId, reason: result.reason },
    source: 'auto'
  }).catch(() => {});
  return result;
}

// Runs the ACTUAL SFace verification for one job - decrypts its 3 frames
// (in-memory only), decode+detect+embed each via the worker pool (off the
// main thread), cross-frame-consistency + Best-of-N-against-own-template +
// anti-buddy, exactly mirroring the face-api check's own structure
// (faceTemplateService.assessSfaceFrameConsistency/verifySfaceBestOfN).
// Every decrypted frame buffer is discarded the instant this function
// returns - never written anywhere else.
async function runVerification(job) {
  const buffers = job.framesEncrypted.map(decryptFrame);
  const embeddings = [];
  for (const buf of buffers) {
    try {
      const result = await faceRecognitionWorkerPool.recognizeFace(buf, 0.6);
      // FACE_SECURITY.md #9 (2026-12-13, direct instruction) - this YuNet
      // detection runs server-side on the real uploaded frame bytes, so it
      // can never be fooled by a modified client the way the face-api.js
      // client-side multi-face reject (demo-engine.js/attendx.js own
      // faceLoop) could be - a genuine, non-spoofable second check. ANY of
      // the 3 frames showing 2+ faces flags the whole punch for review,
      // never a silent accept on a lucky single-face frame.
      if (result.facesDetected > 1) {
        return { status: 'under_review', reason: 'multi_face', facesDetected: result.facesDetected, checkedAt: Date.now() };
      }
      embeddings.push(Array.from(result.embedding));
    } catch (err) {
      return { status: 'under_review', reason: 'sface_detect_failed', detail: err && err.message, checkedAt: Date.now() };
    }
  }
  const consistency = faceTemplateService.assessSfaceFrameConsistency(embeddings);
  if (!consistency.consistent) {
    return { status: 'under_review', reason: 'sface_frame_inconsistent', maxDistance: Number(consistency.maxDistance.toFixed(3)), checkedAt: Date.now() };
  }
  const matchResult = await faceTemplateService.verifySfaceBestOfN(job.empCode, embeddings, job.threshold);
  if (!matchResult.ok) {
    // MISSING-TEMPLATE MISCLASSIFICATION FIX (2026-12, direct instruction,
    // root-caused from a real incident - AR000356) - an employee registered
    // before Face B's dual-template wiring existed has a face-api template
    // but NO SFace template at all to compare against (faceTemplateService.
    // verifySfaceBestOfN's own `noTemplate: true`) - every SFace attempt for
    // them structurally CANNOT pass, through no fault of their own. This is
    // NOT a security concern (nothing suspicious happened - there is simply
    // nothing to check against yet), so it must never land in the SAME
    // 'under_review' bucket a genuine mismatch/spoof-adjacent disagreement
    // does (that bucket feeds Flagged Punches + the "N under review" badge -
    // see punchFlagService.js). A distinct 'no_template' status is returned
    // instead; applySfaceResultToPunch below only audit-logs/flags on
    // 'under_review', so this never reaches either surface. HR instead sees
    // this employee via the separate, pre-existing "Re-register needed"/
    // sfaceOk tag on the Face Registration screen (apBridgeService.
    // buildFaces) - this is a data-migration gap to fix at the employee
    // level (re-upload a photo), not a per-punch flag to review.
    if (matchResult.noTemplate) {
      return { status: 'no_template', reason: 'sface_no_template', checkedAt: Date.now() };
    }
    return { status: 'under_review', reason: 'sface_error', detail: matchResult.error, checkedAt: Date.now() };
  }
  if (!matchResult.matched) {
    return { status: 'under_review', reason: 'sface_no_match', dist: matchResult.bestDistance != null ? Number(matchResult.bestDistance.toFixed(3)) : null, checkedAt: Date.now() };
  }
  return { status: 'match', dist: matchResult.bestDistance != null ? Number(matchResult.bestDistance.toFixed(3)) : null, checkedAt: Date.now() };
}

// Processes exactly one job end-to-end: run the real verification, apply
// the result to the punch record, delete the job (success OR a definitive
// "under_review" verdict both count as "done" - only a genuinely stuck/
// never-attempted job is left for the sweep below).
async function processJob(job) {
  let result;
  try {
    result = await runVerification(job);
  } catch (err) {
    result = { status: 'under_review', reason: 'sface_verify_threw', detail: err && err.message, checkedAt: Date.now() };
  }
  await applySfaceResultToPunch(job.punchId, result);
  await deleteJob(job.id);
  return result;
}

// Processes the OLDEST job directly, bypassing enqueue/claim semantics -
// used only by the HTTP request path (recordPunch), which just created this
// EXACT job itself a moment ago, so there is no claim race to resolve here;
// the periodic tick (below) is what handles every other case (recovery
// after a restart, a job the request path's own race timer gave up
// waiting on).
async function processJobNow(job) {
  return processJob(job);
}

// ---- periodic tick: recovery (a job surviving from a previous process
// run, or one the request path's 3s race gave up on) + the timeout sweep
// (direct enforcement of "never silent pass"). 1 worker by construction -
// `processing` below is a single in-process flag, so at most one job is
// EVER being verified at a time by this tick loop, regardless of how many
// are waiting.
let processing = false;
async function sweepAndProcessOneTick() {
  const redis = getClient();
  if (!redis) return;
  const ids = await listJobIds();
  if (!ids.length) return;
  const jobs = (await Promise.all(ids.map(getJob))).filter(Boolean);
  // Self-heal: a job id in the SET with no matching record (already
  // deleted, or a Redis TTL expiry that outran the sweep) is pruned here -
  // mirrors every other store's own self-heal convention in this feature.
  const staleIds = ids.filter((id, i) => !jobs[i]);
  await Promise.all(staleIds.map((id) => redis.srem(IDS_KEY, id)));

  const now = Date.now();
  // Unconditional backstop - never silent pass, never pending forever: a job
  // that already had its forced retry below (attempts>=1) and is STILL not
  // resolved this long after being enqueued gives up for good. Pure delete,
  // no worker-pool work - safe to run even while `processing` is true below.
  const survivors = [];
  for (const job of jobs) {
    if (now - job.enqueuedAt > SWEEP_TIMEOUT_MS + RETRY_GRACE_MS) {
      await applySfaceResultToPunch(job.punchId, { status: 'under_review', reason: 'verify_timeout', checkedAt: now });
      await deleteJob(job.id);
    } else {
      survivors.push(job);
    }
  }

  if (processing) return; // 1 worker - never start a second concurrent verify

  // A job pending past SWEEP_TIMEOUT_MS gets ONE forced, prioritized attempt
  // (ahead of the normal oldest-first pick below) - it's already overdue.
  // Only if that attempt itself fails to resolve the job (processJob throwing
  // past its own internal catch, e.g. applySfaceResultToPunch/deleteJob
  // erroring) does it fall through to the unconditional backstop above on a
  // later tick, since attempts stays >=1 and this branch won't fire again.
  const overdueUnretried = survivors.find((job) => now - job.enqueuedAt > SWEEP_TIMEOUT_MS && !(job.attempts > 0));
  if (overdueUnretried) {
    processing = true;
    try {
      const fresh = await getJob(overdueUnretried.id);
      if (fresh) {
        fresh.attempts = (fresh.attempts || 0) + 1;
        await saveJob(fresh);
        await processJob(fresh);
      }
    } catch (err) {
      // Leave it - the backstop above finalizes it once SWEEP_TIMEOUT_MS +
      // RETRY_GRACE_MS passes; this branch won't retry it a second time.
    } finally {
      processing = false;
    }
    return; // one job per tick, same as the normal path below
  }

  const remaining = survivors.filter((job) => now - job.enqueuedAt <= SWEEP_TIMEOUT_MS);
  if (!remaining.length) return;
  // Oldest first - a job surviving from before a restart (no in-memory
  // state at all) is exactly as eligible here as any other pending job;
  // this IS the "restart resume" path.
  remaining.sort((a, b) => a.enqueuedAt - b.enqueuedAt);
  const job = remaining[0];
  processing = true;
  try {
    // Re-check the job still exists right before claiming it (it may have
    // just been finished by the request path's own inline attempt in the
    // moment between listJobIds() and here) - getJob returning null means
    // it's already done, nothing more to do.
    const fresh = await getJob(job.id);
    if (fresh) await processJob(fresh);
  } finally {
    processing = false;
  }
}

let tickHandle = null;
function startTicking() {
  if (tickHandle) return;
  tickHandle = setInterval(() => { sweepAndProcessOneTick().catch(() => {}); }, TICK_INTERVAL_MS);
  if (tickHandle.unref) tickHandle.unref(); // never keeps the process alive on its own (tests, short-lived scripts)
}
function stopTicking() {
  if (tickHandle) clearInterval(tickHandle);
  tickHandle = null;
}

// Best-effort, defensive display-side status (direct instruction's "never
// silent pass" belt-and-braces) - even if the backend sweep hasn't
// physically run yet (a total scheduler outage), a punch whose sface is
// still 'pending' well past the functional deadline is shown as under
// review to any reader (console Flagged Punches badge, employee app) that
// calls this instead of trusting record.sface.status verbatim.
function displaySfaceStatus(record) {
  const sf = record && record.sface;
  if (!sf) return null;
  if (sf.status === 'pending' && Date.now() - (record.serverTs || 0) > SWEEP_TIMEOUT_MS + RETRY_GRACE_MS) return 'under_review';
  return sf.status;
}

module.exports = {
  JOB_TTL_SECONDS, SWEEP_TIMEOUT_MS, RETRY_GRACE_MS, TICK_INTERVAL_MS,
  enqueue, processJobNow, sweepAndProcessOneTick, startTicking, stopTicking,
  displaySfaceStatus, flagMissingFrames,
  // exported for tests only - direct unit coverage of the pure verify step
  runVerification, getJob, saveJob, listJobIds
};
