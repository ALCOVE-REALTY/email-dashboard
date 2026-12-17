// Attendance & Payroll (WI) - Phase 1: section access (handover §2). One
// row per granted HR user, keyed by email (lookup is always "does THIS
// email have access", never "list arbitrary ids" - same reasoning
// companyDetailsService.js's per-company keys use for a small, named set
// of records). The owner always has full "Owner" access with no stored
// row at all - a fixed identity, never revocable through this store.
//
// Live-incident fix (2026-12): this used to be its OWN separate
// AP_OWNER_EMAIL env var with no fallback - unset in production, it made
// isOwnerEmail() return false for EVERYONE, hiding the WI drawer menu
// item entirely even for the real WI owner. getOwnerEmail() below now
// defaults to WI's own existing single source of truth for "who is the
// owner" (hrAccountCommands.resolveAdminEmail(), already used for owner-
// only sign-up/account commands elsewhere in WI - it already has its own
// HR_ADMIN_EMAIL-or-hardcoded-fallback, so this is never unset in
// practice). AP_OWNER_EMAIL, if explicitly set, still wins as an optional
// override - Attendance & Payroll is free to name a different owner than
// WI's own if that's ever genuinely needed.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const { resolveAdminEmail } = require('../hrAccountCommands');

const PREFIX = 'ap-section-access:';
const EMAILS_KEY = 'ap-section-access-emails';
const AUDIT_GROUP = 'attendance-payroll-section-access';

function getClient() {
  return apStore.getClient();
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Handover §2 - the 5 permission levels. ALL_VIEW_IDS is the one place
// every Attendance & Payroll sub-view id is listed - PERMISSION_VIEWS'
// 'all'/'all-except-section-access' entries resolve against this list,
// so a future new sub-view only needs adding here once, never copied
// into every permission's own array by hand.
const PERMISSIONS = ['Owner', 'Full access', 'Approvals only', 'Payroll only', 'View only'];
// 'Owner' is a fixed identity (AP_OWNER_EMAIL), never grantable through
// upsertAccess - excluded here so a stray client-side request can't mint
// a second "Owner" row even though PERMISSIONS (used by resolveAccess's
// own validity check) still lists it.
const GRANTABLE_PERMISSIONS = PERMISSIONS.filter((p) => p !== 'Owner');
const ALL_VIEW_IDS = [
  'apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apHods', 'apShifts', 'apLeaveAssign',
  'apLocations', 'apHolidays', 'apFaces', 'apPolicy', 'apSalary', 'apPayroll', 'apReports', 'apOrg', 'apAudit', 'apSectionAccess',
  // apSetup (2026-12, pilot-blocking task 3) - Owner/Full access only,
  // same precedent as apHods/apShifts/apLocations: deliberately absent
  // from every restricted permission's own array below.
  'apSetup'
];
const PERMISSION_VIEWS = {
  'Owner': 'all',
  'Full access': 'all-except-section-access',
  'Approvals only': ['apOverview', 'apLeave', 'apWfh', 'apOutdoor', 'apReports', 'apOrg'],
  // Salary Master (apSalary) is deliberately ONLY ever reachable by
  // Owner, Full access, and Payroll only (your own explicit rule) -
  // Approvals only and View only must never see it, in any screen,
  // report, or API - enforced here (the single source every gate below
  // reads) and re-checked server-side per route, never only in the UI.
  'Payroll only': ['apOverview', 'apSalary', 'apPayroll', 'apReports', 'apOrg'],
  // apAudit deliberately removed from View only (2026-12, direct
  // instruction) - the Audit Trail is Owner/Full access only now; View
  // only never sees it, in any screen or API (same enforcement posture
  // as the apSalary comment above).
  'View only': ['apOverview', 'apReports', 'apOrg']
};
const READ_ONLY_PERMISSIONS = new Set(['View only']);

function getOwnerEmail() {
  return process.env.AP_OWNER_EMAIL || resolveAdminEmail();
}

function isOwnerEmail(email) {
  const owner = getOwnerEmail();
  return Boolean(owner) && normalizeEmail(email) === normalizeEmail(owner);
}

function allowedViewsFor(permission) {
  const spec = PERMISSION_VIEWS[permission];
  if (spec === 'all') return ALL_VIEW_IDS.slice();
  if (spec === 'all-except-section-access') return ALL_VIEW_IDS.filter((v) => v !== 'apSectionAccess');
  return Array.isArray(spec) ? spec.slice() : [];
}

function isViewAllowed(permission, viewId) {
  return allowedViewsFor(permission).includes(viewId);
}

async function saveAccessRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  const email = normalizeEmail(record.email);
  if (!email) return null;
  const full = Object.assign({}, record, { email, updatedAt: Date.now() });
  await redis.set(PREFIX + email, JSON.stringify(full));
  await redis.sadd(EMAILS_KEY, email);
  return full;
}

async function getAccessRecord(email) {
  const redis = getClient();
  if (!redis) return null;
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  try {
    const raw = await redis.get(PREFIX + normalized);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}

async function listAccessRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const emails = (await redis.smembers(EMAILS_KEY)) || [];
    if (!emails.length) return [];
    const raws = await redis.mget(...emails.map((e) => PREFIX + e));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
  } catch (err) { return []; }
}

async function removeAccessRecord(email) {
  const redis = getClient();
  if (!redis) return false;
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  await redis.del(PREFIX + normalized);
  await redis.srem(EMAILS_KEY, normalized);
  return true;
}

// The single resolver every route/UI call goes through - owner first
// (fixed, never stored), then the stored grant, else no access at all.
// Never guesses: an inactive, missing, or garbled row is exactly "no
// access", not a default permission.
async function resolveAccess(email) {
  if (isOwnerEmail(email)) {
    return { permission: 'Owner', active: true, isOwner: true, readOnly: false, allowedViews: allowedViewsFor('Owner') };
  }
  const record = await getAccessRecord(email);
  if (!record || !record.active || !PERMISSIONS.includes(record.permission)) {
    return { permission: null, active: false, isOwner: false, readOnly: false, allowedViews: [] };
  }
  return {
    permission: record.permission,
    active: true,
    isOwner: false,
    readOnly: READ_ONLY_PERMISSIONS.has(record.permission),
    allowedViews: allowedViewsFor(record.permission)
  };
}

async function upsertAccess({ email, name, permission, active, by }) {
  const normalized = normalizeEmail(email);
  if (!normalized) return { ok: false, error: 'An email is required.' };
  if (!GRANTABLE_PERMISSIONS.includes(permission)) return { ok: false, error: 'Unknown permission level.' };
  if (isOwnerEmail(normalized)) return { ok: false, error: "The owner's access cannot be changed here - it is always Owner." };
  const before = await getAccessRecord(normalized);
  const saved = await saveAccessRecord({ email: normalized, name: name || '', permission, active: active !== false, updatedBy: by || null });
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before, after: saved, source: by || null });
  return { ok: true, record: saved };
}

async function deleteAccess(email, by) {
  const normalized = normalizeEmail(email);
  if (isOwnerEmail(normalized)) return { ok: false, error: "The owner's access cannot be removed." };
  const before = await getAccessRecord(normalized);
  if (!before) return { ok: false, error: 'No access grant found for that email.' };
  await removeAccessRecord(normalized);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'deleted', before, after: null, source: by || null });
  return { ok: true };
}

module.exports = {
  PERMISSIONS, GRANTABLE_PERMISSIONS, ALL_VIEW_IDS,
  getOwnerEmail, isOwnerEmail, allowedViewsFor, isViewAllowed,
  getAccessRecord, listAccessRecords, resolveAccess,
  upsertAccess, deleteAccess
};
