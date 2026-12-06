// Attendance & Payroll (WI) - Phase 3: the punch flow itself (handover
// §6d/§10). Server time only (the client's own clock is never trusted -
// a tampered client timestamp is logged for reference but never used for
// `serverTs`), live face match re-verified server-side, GPS mode
// resolved server-side in the handover's own priority order (OFFICE >
// WFH > OUTDOOR > blocked). ap_punches is INSERT-ONLY - there is no
// update or delete function here, for any role, by design (handover
// §6d/§9 acceptance checklist), and no image or raw face descriptor is
// ever stored - only the match result.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const officeLocationService = require('./officeLocationService');
const faceTemplateService = require('./faceTemplateService');
const policyService = require('./policyService');
const ruleVersionEngine = require('./ruleVersionEngine');
const leaveRequestService = require('./leaveRequestService');
const outdoorAccessService = require('./outdoorAccessService');
const payCycleService = require('./payCycleService');

const PREFIX = 'ap-punch:';
const IDS_KEY = 'ap-punch-ids';
const OPEN_IN_PREFIX = 'ap-punch-open-in:'; // empCode -> the punch record currently awaiting its OUT
const REJECTION_AUDIT_GROUP = 'attendance-payroll-punch-rejections';

function getClient() {
  return apStore.getClient();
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
      .sort((a, b) => b.serverTs - a.serverTs);
  } catch (err) { return []; }
}
async function listForEmployee(empCode, { limit } = {}) {
  const all = (await listRecords()).filter((r) => r.empCode === empCode);
  return limit ? all.slice(0, limit) : all;
}

async function getOpenIn(empCode) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(OPEN_IN_PREFIX + empCode);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function setOpenIn(empCode, record) {
  const redis = getClient();
  if (redis) await redis.set(OPEN_IN_PREFIX + empCode, JSON.stringify(record));
}
async function clearOpenIn(empCode) {
  const redis = getClient();
  if (redis) await redis.del(OPEN_IN_PREFIX + empCode);
}

async function countCompletedPairsForDate(empCode, shiftDate) {
  const rows = await listForEmployee(empCode);
  return rows.filter((r) => r.shiftDate === shiftDate && r.type === 'OUT').length;
}

async function logRejection(empCode, reason, extra) {
  await settingsAuditLog.logSettingsAudit(REJECTION_AUDIT_GROUP, { action: 'rejected', before: null, after: Object.assign({ empCode, reason }, extra || {}), source: empCode }).catch(() => {});
}

// Priority order per handover §10: inside an office geofence -> approved
// WFH today -> active outdoor access today -> reject.
async function resolveMode(empCode, lat, lng, accuracyM, todayYmd) {
  const nearest = await officeLocationService.nearestLocation(lat, lng, accuracyM);
  if (nearest && nearest.inside) return { mode: 'OFFICE', site: nearest.name, distanceM: nearest.distanceM, officeId: nearest.id };
  if (await leaveRequestService.isWfhApprovedToday(empCode, todayYmd)) return { mode: 'WFH', site: 'Home (WFH)' };
  const outdoor = await outdoorAccessService.activeAccessToday(empCode, todayYmd);
  if (outdoor) return { mode: 'OUTDOOR', site: 'Outdoor duty', duty: (outdoor.duty || '') + (outdoor.place ? ' - ' + outdoor.place : ''), outdoorAccessId: outdoor.id };
  return { mode: null, nearest };
}

// The one entry point AttendX's punch screen calls. `clientTimestamp` is
// recorded for reference only (tamper detection) - `serverTs` below,
// stamped from this process's own clock, is the only timestamp the
// engine (a later phase) will ever read.
async function recordPunch({ empCode, type, lat, lng, accuracyM, faceDescriptor, faceDescriptor2, livenessPassed, clientTimestamp }) {
  if (type !== 'IN' && type !== 'OUT') return { ok: false, error: 'Invalid punch type.' };
  if (lat == null || lng == null) { await logRejection(empCode, 'no_gps'); return { ok: false, error: 'Location is required to punch.' }; }

  const faceMeta = await faceTemplateService.getMeta(empCode);
  if (!faceMeta) { await logRejection(empCode, 'not_registered'); return { ok: false, error: 'Face not registered. Ask HR to register your face in Attendance & Payroll → Face Registration.' }; }

  const policy = await policyService.getPolicy();
  // 'blink' - trust the client's own blink/head-turn detection (a real
  // server re-check would need the raw video frames, which are never sent
  // or stored). 'auto' (default, direct instruction 2026-12) - no local
  // re-check against the stored template is possible client-side (the
  // real descriptor is never bridged to the browser), so the client instead
  // sends a SECOND live descriptor from a later frame - the server verifies
  // BOTH independently below, which is what proves "the live face matched
  // twice" rather than trusting a client-reported boolean. 'off' - no
  // liveness check at all.
  if (policy.livenessMode === 'blink' && !livenessPassed) { await logRejection(empCode, 'liveness_failed'); return { ok: false, error: 'Liveness check failed. Please try again (blink or turn your head slightly).' }; }
  if (policy.livenessMode === 'auto' && !faceTemplateService.validateDescriptor(faceDescriptor2)) { await logRejection(empCode, 'liveness_failed'); return { ok: false, error: 'Liveness check failed. Please hold still and try again.' }; }

  const faceResult = await faceTemplateService.verifyMatch(empCode, faceDescriptor, policy.faceThreshold);
  if (!faceResult.ok) { await logRejection(empCode, 'face_error'); return { ok: false, error: faceResult.error || 'Face check failed.' }; }
  if (!faceResult.matched) { await logRejection(empCode, 'face_no_match', { nearestOtherDistance: faceResult.nearestOtherDistance }); return { ok: false, error: 'Face does not match the registered employee. Please try again.' }; }

  if (policy.livenessMode === 'auto') {
    const faceResult2 = await faceTemplateService.verifyMatch(empCode, faceDescriptor2, policy.faceThreshold);
    if (!faceResult2.ok || !faceResult2.matched) { await logRejection(empCode, 'liveness_failed', { nearestOtherDistance: faceResult2.nearestOtherDistance }); return { ok: false, error: 'Liveness check failed. Please hold still and try again.' }; }
  }

  const now = Date.now();
  const todayYmd = payCycleService.ymd(new Date(now));
  const modeResult = await resolveMode(empCode, lat, lng, accuracyM, todayYmd);
  if (!modeResult.mode) { await logRejection(empCode, 'outside_location'); return { ok: false, error: 'You are not in a registered office location, and no WFH/outdoor access applies today.' }; }

  const openIn = await getOpenIn(empCode);
  let shiftDate;
  if (type === 'IN') {
    if (openIn) { await logRejection(empCode, 'already_in'); return { ok: false, error: "You're already punched in - punch OUT first." }; }
    shiftDate = todayYmd;
    const empPolicy = await ruleVersionEngine.policyOf(empCode, shiftDate);
    if (empPolicy && !empPolicy.multi) {
      const pairsToday = await countCompletedPairsForDate(empCode, shiftDate);
      if (pairsToday > 0) { await logRejection(empCode, 'already_completed_today'); return { ok: false, error: 'Already punched IN and OUT today.' }; }
    }
  } else {
    if (!openIn) { await logRejection(empCode, 'no_open_in'); return { ok: false, error: 'Punch IN first.' }; }
    shiftDate = openIn.shiftDate; // §10 shift_date logic - an OUT always belongs to the IN it closes, correctly handling overnight shifts
  }

  const record = {
    id: newId(), empCode, type, serverTs: now, shiftDate,
    lat: Number(lat), lng: Number(lng), accuracyM: Math.round(Number(accuracyM) || 0),
    mode: modeResult.mode, officeId: modeResult.officeId || null,
    distanceM: modeResult.distanceM != null ? modeResult.distanceM : null,
    outdoorAccessId: modeResult.outdoorAccessId || null, duty: modeResult.duty || null, site: modeResult.site || null,
    face: {
      score: faceResult.distance != null ? Math.max(0, Math.round((1 - faceResult.distance / 1.2) * 100)) : null,
      dist: faceResult.distance != null ? Number(faceResult.distance.toFixed(3)) : null,
      live: policy.livenessMode === 'off' ? 'off' : policy.livenessMode === 'blink' ? 'blink passed' : 'auto passed'
    },
    clientTimestamp: clientTimestamp || null
  };
  await saveRecord(record);
  if (type === 'IN') await setOpenIn(empCode, record);
  else await clearOpenIn(empCode);
  return { ok: true, record };
}

async function todayState(empCode) {
  const openIn = await getOpenIn(empCode);
  return { open: Boolean(openIn), next: openIn ? 'OUT' : 'IN', openSince: openIn ? openIn.serverTs : null };
}

module.exports = {
  listRecords, listForEmployee, recordPunch, todayState, resolveMode
};
