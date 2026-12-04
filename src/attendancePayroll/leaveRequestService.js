// Attendance & Payroll (WI) - ap_leave_requests (handover §5). Phase 3
// only needs a READ query (does an approved WFH cover this employee
// today?) for the punch flow's mode resolution - the full apply/HOD-
// approval workflow (creating and deciding these records) is a later
// phase's own scope, built on this SAME store/shape so nothing here is
// thrown away, only added to.
const { Redis } = require('@upstash/redis');

const PREFIX = 'ap-leave-request:';
const IDS_KEY = 'ap-leave-request-ids';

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

// True if empCode has an Approved WFH request covering dateStr.
async function isWfhApprovedToday(empCode, dateStr) {
  const all = await listRecords();
  return all.some((r) => r.empCode === empCode && r.type === 'WFH' && r.status === 'Approved' && r.from <= dateStr && dateStr <= r.to);
}

module.exports = { PREFIX, IDS_KEY, listRecords, isWfhApprovedToday };
