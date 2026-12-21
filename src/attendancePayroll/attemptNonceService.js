// Attendance & Payroll (WI) - FACE_SECURITY.md item #4 (request replay/
// tampering). A server-issued, single-use, short-TTL nonce required on the
// real POST /api/attendx/punch call - closes the one remaining anti-replay
// gap: a captured, byte-identical punch request being resubmitted later
// (the client's own score/distance/attemptId were already never trusted
// as-is; server re-verifies everything else). Same apStore Redis
// convention/shape as challengeTokenService.js.
//
// Granularity: ONE nonce per real HTTP submission, not one per punchSheet()
// "window" - a window can legitimately make 2+ real submissions
// (requiresChallenge/requiresBetterLight retries, each sending genuinely
// different frames/challengeToken), and each of those is its own distinct
// real request that must itself never be replayable. The client fetches a
// fresh nonce immediately before every actual submission attempt (see
// demo-engine.js's confirmPunch()), not just once when the sheet opens.
//
// Enforced at the ROUTE layer (attendxRoutes.js's POST /punch), not inside
// punchService.recordPunch itself - this is a pure HTTP-boundary anti-
// replay check, unrelated to any of recordPunch's own identity/liveness
// state, so it never needs threading through that function's signature or
// its many existing direct-call tests.
const crypto = require('crypto');
const apStore = require('./apStore');
const punchAttemptAuditMirror = require('./punchAttemptAuditMirror');

const PREFIX = 'ap-punch-nonce:';
const TTL_SECONDS = 45; // FACE_SECURITY.md #4's own stated 30-60s range

function getClient() {
  return apStore.getClient();
}

async function issueNonce(empCode) {
  const redis = getClient();
  const nonce = crypto.randomBytes(16).toString('hex');
  const record = { empCode, createdAt: Date.now() };
  if (redis) {
    await redis.set(PREFIX + nonce, JSON.stringify(record));
    if (typeof redis.expire === 'function') await redis.expire(PREFIX + nonce, TTL_SECONDS);
  }
  punchAttemptAuditMirror.mirrorNonceIssued(empCode, nonce); // pilot-only, not awaited, 8-char prefix only
  return { nonce, expiresInSeconds: TTL_SECONDS };
}

// Single-use - always deletes the nonce whether or not it ends up valid, so
// a captured/replayed value can never be reused even when this specific
// check fails for some other reason (wrong employee, already expired).
async function consumeNonce(nonce, empCode) {
  const ok = await consumeNonceInner(nonce, empCode);
  punchAttemptAuditMirror.mirrorNonceConsumed(empCode, nonce, ok); // pilot-only, not awaited
  return ok;
}
async function consumeNonceInner(nonce, empCode) {
  const redis = getClient();
  if (!redis || !nonce) return false;
  const raw = await redis.get(PREFIX + nonce);
  await redis.del(PREFIX + nonce);
  if (!raw) return false;
  const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (record.empCode !== empCode) return false;
  if (Date.now() - record.createdAt > TTL_SECONDS * 1000) return false;
  return true;
}

module.exports = { issueNonce, consumeNonce, TTL_SECONDS };
