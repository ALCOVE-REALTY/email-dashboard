// Attendance & Payroll (WI) - Phase 2: Office Locations (handover §5
// ap_office_locations, §10 GPS/geofence - "20 m - 5 km" radius, stored in
// metres). Plain per-record id-SET CRUD, same convention as
// attendanceRequestService.js.
const { Redis } = require('@upstash/redis');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');

const PREFIX = 'ap-office-location:';
const IDS_KEY = 'ap-office-location-ids';
const AUDIT_GROUP = 'attendance-payroll-office-locations';
const MIN_RADIUS_M = 20;
const MAX_RADIUS_M = 5000;

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function saveRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(IDS_KEY, record.id);
  return record;
}
async function getRecord(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function listRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  } catch (err) { return []; }
}
async function removeRecord(id) {
  const redis = getClient();
  if (!redis) return false;
  await redis.del(PREFIX + id);
  await redis.srem(IDS_KEY, id);
  return true;
}

function validate({ name, lat, lng, radiusM }) {
  if (!String(name || '').trim()) return 'Name is required.';
  const latNum = Number(lat), lngNum = Number(lng), radiusNum = Number(radiusM);
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) return 'Latitude must be between -90 and 90.';
  if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) return 'Longitude must be between -180 and 180.';
  if (!Number.isFinite(radiusNum) || radiusNum < MIN_RADIUS_M || radiusNum > MAX_RADIUS_M) return 'Radius must be between 20 m and 5 km.';
  return null;
}

async function upsertLocation({ id, name, lat, lng, radiusM, by }) {
  const error = validate({ name, lat, lng, radiusM });
  if (error) return { ok: false, error };
  const before = id ? await getRecord(id) : null;
  if (id && !before) return { ok: false, error: 'That office location no longer exists.' };
  const record = {
    id: id || newId(),
    name: String(name).trim(),
    lat: Number(lat), lng: Number(lng), radiusM: Math.round(Number(radiusM)),
    updatedBy: by || null, updatedAt: Date.now()
  };
  await saveRecord(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after: record, source: by || null });
  return { ok: true, record };
}

async function deleteLocation(id, by) {
  const before = await getRecord(id);
  if (!before) return { ok: false, error: 'That office location no longer exists.' };
  await removeRecord(id);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'deleted', before, after: null, source: by || null });
  return { ok: true };
}

// Haversine great-circle distance in metres - same formula the demo's
// own hav() uses (handover reference implementation).
function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// The nearest office location to a given point, plus whether it's within
// that location's own geofence (radius + up to 50 m of GPS-accuracy
// slack, handover §10) - the single shared function Phase 3's punch flow
// will call, so the fence logic lives in exactly one place.
async function nearestLocation(lat, lng, accuracyM) {
  const all = await listRecords();
  if (!all.length) return null;
  let best = null;
  for (const loc of all) {
    const d = distanceMeters(lat, lng, loc.lat, loc.lng);
    if (!best || d < best.distanceM) best = Object.assign({}, loc, { distanceM: Math.round(d) });
  }
  const slack = Math.min(Number(accuracyM) || 0, 50);
  best.inside = best.distanceM <= best.radiusM + slack;
  return best;
}

module.exports = {
  MIN_RADIUS_M, MAX_RADIUS_M,
  listRecords, getRecord, upsertLocation, deleteLocation,
  distanceMeters, nearestLocation
};
