// Attendance & Payroll (WI) - ap_outdoor_access (handover §5/§10). Phase
// 3 only needs a READ query (is there active outdoor access covering
// this employee today?) for the punch flow's mode resolution - granting
// access (from a request or directly) is a later phase's own scope,
// built on this SAME store/shape. Access auto-expires purely by date
// comparison (from/to), no cron needed, same as the demo's own odaStatus.
const { Redis } = require('@upstash/redis');

const PREFIX = 'ap-outdoor-access:';
const IDS_KEY = 'ap-outdoor-access-ids';

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}

async function listRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
  } catch (err) { return []; }
}

// The active (non-revoked, date-covering) grant for empCode on dateStr,
// or null - access auto-expires simply because `to` no longer covers
// today, with no action needed on the 00:00 boundary.
async function activeAccessToday(empCode, dateStr) {
  const all = await listRecords();
  return all.find((a) => a.empCode === empCode && !a.revoked && a.from <= dateStr && dateStr <= a.to) || null;
}

module.exports = { PREFIX, IDS_KEY, listRecords, activeAccessToday };
