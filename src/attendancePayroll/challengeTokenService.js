// Attendance & Payroll (WI) - active liveness challenge (2026-12 security
// fix, Part B). When the passive anti-spoof score is borderline (or the
// policy is 'ai_strict', which always requires this), the server assigns
// a random left/right head-turn, single-use, short-TTL - the client must
// resubmit 3 fresh frames showing a real yaw swing in that direction
// before the punch is accepted. Same apStore Redis convention every other
// short-lived record in this app uses (OTP codes, etc.).
const crypto = require('crypto');
const apStore = require('./apStore');

const PREFIX = 'ap-face-challenge:';
const TTL_SECONDS = 30;
// face-api.js landmark-derived yaw (demo-engine.js's own fLive()) swings
// roughly +/-0.12 for a clear, deliberate head turn - reused here as the
// minimum required swing magnitude so a token can only be consumed by an
// actual turn, not camera jitter. Subhodeep should confirm this against
// his own phone during manual testing (see the test-steps handover) -
// flagged here, not silently assumed correct.
const YAW_SWING_THRESHOLD = 0.12;

function getClient() {
  return apStore.getClient();
}

function randomDirection() {
  return crypto.randomInt(2) === 0 ? 'left' : 'right';
}

async function issueChallenge(empCode) {
  const redis = getClient();
  const token = crypto.randomBytes(16).toString('hex');
  const direction = randomDirection();
  const record = { empCode, direction, createdAt: Date.now() };
  if (redis) {
    await redis.set(PREFIX + token, JSON.stringify(record));
    if (typeof redis.expire === 'function') await redis.expire(PREFIX + token, TTL_SECONDS);
  }
  return { token, direction, expiresInSeconds: TTL_SECONDS };
}

// Single-use - always deletes the token whether or not it ends up valid,
// so a captured/replayed token can never be reused.
async function consumeChallenge(token, empCode) {
  const redis = getClient();
  if (!redis || !token) return null;
  const raw = await redis.get(PREFIX + token);
  await redis.del(PREFIX + token);
  if (!raw) return null;
  const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (record.empCode !== empCode) return null;
  if (Date.now() - record.createdAt > TTL_SECONDS * 1000) return null;
  return record;
}

// yaws: array of numbers (one per submitted challenge frame, face-api.js
// landmark yaw at capture time). Direction convention matches fLive() in
// demo-engine.js: positive yaw = turned right, negative = turned left.
function yawSwingMatchesDirection(direction, yaws) {
  if (!Array.isArray(yaws) || !yaws.length) return false;
  const max = Math.max.apply(null, yaws);
  const min = Math.min.apply(null, yaws);
  if (direction === 'right') return max >= YAW_SWING_THRESHOLD;
  if (direction === 'left') return min <= -YAW_SWING_THRESHOLD;
  return false;
}

module.exports = { issueChallenge, consumeChallenge, yawSwingMatchesDirection, TTL_SECONDS, YAW_SWING_THRESHOLD };
