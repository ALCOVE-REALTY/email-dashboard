// Attendance & Payroll (WI) - Phase 6: Salary Master (your own detailed
// spec). Gross salary lives ENTIRELY here, never in Employee Data - a
// per-employee, append-only revision history (never overwritten or
// deleted, same "closed cycle never changes" discipline the Shift Rules
// versioning already uses), encrypted at rest with AP_SALARY_ENCRYPTION_KEY
// (a key independent of the face-template one). A new revision's
// effective-from must be exactly "this pay cycle" or "next pay cycle" -
// never an arbitrary past date, so a closed/paid cycle's own payroll
// figures can never change after the fact.
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');
const payCycleService = require('./payCycleService');
const cryptoUtil = require('./cryptoUtil');

const PREFIX = 'ap-salary-revision:';
const EMP_CODES_KEY = 'ap-salary-emp-codes';
const AUDIT_GROUP = 'attendance-payroll-salary';
const KEY_ENV = 'AP_SALARY_ENCRYPTION_KEY';

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function listRevisionsRaw(empCode) {
  const redis = getClient();
  if (!redis) return [];
  try {
    const raw = await redis.get(PREFIX + empCode);
    const list = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
    return list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  } catch (err) { return []; }
}
async function saveRevisions(empCode, list) {
  const redis = getClient();
  if (!redis) return;
  await redis.set(PREFIX + empCode, JSON.stringify(list));
  await redis.sadd(EMP_CODES_KEY, empCode);
}

// The revision in force for a given pay-cycle start date - the latest
// one whose own effectiveFrom <= that date. Never guesses a gross for
// an employee with no revision at all (returns null).
async function grossEncryptedInForce(empCode, cycleStartYmd) {
  const revisions = await listRevisionsRaw(empCode);
  let picked = null;
  for (const r of revisions) { if (r.effectiveFrom <= cycleStartYmd) picked = r; }
  return picked;
}

// N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - batched
// equivalent of grossInForce() for many employees in ONE store round-trip
// (apStore's own mget already supports many keys in a single call) instead
// of one grossInForce() -> listRevisionsRaw() -> .get() per employee.
// Returns a Map empCode -> decrypted gross (or null, same as grossInForce
// for an employee with no revision/decryption failure) - every existing
// single-employee grossInForce()/grossEncryptedInForce() caller is
// completely unchanged.
async function grossInForceBatch(empCodes, cycleStartYmd) {
  const out = new Map();
  if (!empCodes || !empCodes.length) return out;
  const redis = getClient();
  if (!redis) { empCodes.forEach((c) => out.set(c, null)); return out; }
  let raws;
  try { raws = await redis.mget(...empCodes.map((c) => PREFIX + c)); }
  catch (err) { empCodes.forEach((c) => out.set(c, null)); return out; }
  empCodes.forEach((empCode, i) => {
    let gross = null;
    try {
      const raw = raws[i];
      const list = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
      const sorted = list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      let picked = null;
      for (const r of sorted) { if (r.effectiveFrom <= cycleStartYmd) picked = r; }
      if (picked) gross = cryptoUtil.decryptJson(KEY_ENV, picked.grossEncrypted);
    } catch (err) { gross = null; }
    out.set(empCode, gross);
  });
  return out;
}
async function grossInForce(empCode, cycleStartYmd) {
  const rev = await grossEncryptedInForce(empCode, cycleStartYmd);
  if (!rev) return null;
  try { return cryptoUtil.decryptJson(KEY_ENV, rev.grossEncrypted); } catch (err) { return null; }
}

// Full history, DECRYPTED - only ever called from the gated Salary
// Master UI's own route, never logged, never surfaced in the generic
// Audit Trail feed (that one only ever sees the encrypted before/after
// strings - see addRevision's own audit call below).
async function listRevisionsDecrypted(empCode) {
  const revisions = await listRevisionsRaw(empCode);
  return revisions.map((r) => {
    let gross = null;
    try { gross = cryptoUtil.decryptJson(KEY_ENV, r.grossEncrypted); } catch (err) { /* leave null */ }
    return Object.assign({}, r, { gross, grossEncrypted: undefined });
  });
}

async function listAllEmpCodes() {
  const redis = getClient();
  if (!redis) return [];
  try { return (await redis.smembers(EMP_CODES_KEY)) || []; } catch (err) { return []; }
}

function validGross(gross) {
  const n = Number(gross);
  return Number.isFinite(n) && n > 0;
}

// `effectiveFrom` must be exactly the current or the next pay-cycle
// start - never an arbitrary date (handover's own "closed/paid cycle
// salary never changes" rule, enforced the same way Shift Rules does).
function validEffectiveFrom(effectiveFrom, now) {
  return effectiveFrom === payCycleService.currentCycleStartYmd(now) || effectiveFrom === payCycleService.nextCycleStartYmd(now);
}

// One row's worth of validation, shared by the single-edit path and the
// bulk-import preview/confirm path - exactly the rules you specified.
async function validateRow({ empCode, employeeName, gross, effectiveFrom }, employeesByCode, now) {
  const emp = employeesByCode.get(empCode);
  if (!emp) return { status: 'error', errorMessage: 'Employee code not found in Employee Data.' };
  if (!validGross(gross)) return { status: 'error', errorMessage: 'Gross salary must be a positive number.' };
  if (!validEffectiveFrom(effectiveFrom, now)) return { status: 'error', errorMessage: 'Effective from must be the current or next pay cycle.' };
  const nameMismatch = employeeName && emp.name && String(employeeName).trim().toLowerCase() !== String(emp.name).trim().toLowerCase();
  const previousGross = await grossInForce(empCode, effectiveFrom);
  const status = nameMismatch ? 'warning' : (previousGross == null ? 'new' : (previousGross !== Number(gross) ? 'changed' : 'unchanged'));
  return {
    status, empCode, employeeName: emp.name, gross: Number(gross), effectiveFrom,
    previousGross, warningMessage: nameMismatch ? 'Name on file is "' + emp.name + '", not "' + employeeName + '".' : null
  };
}

async function validateBatch(rows, now) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const employeesByCode = new Map((employees || []).map((e) => [e.employeeId, e]));
  const seen = new Map();
  rows.forEach((r) => { seen.set(r.empCode, (seen.get(r.empCode) || 0) + 1); });
  const results = [];
  for (const row of rows) {
    if (seen.get(row.empCode) > 1) {
      results.push({ status: 'error', empCode: row.empCode, employeeName: row.employeeName, errorMessage: 'This employee code appears more than once in this file.' });
      continue;
    }
    results.push(await validateRow(row, employeesByCode, now));
  }
  const summary = {
    newCount: results.filter((r) => r.status === 'new').length,
    changedCount: results.filter((r) => r.status === 'changed').length,
    errorCount: results.filter((r) => r.status === 'error').length,
    warningCount: results.filter((r) => r.status === 'warning').length,
    unchangedCount: results.filter((r) => r.status === 'unchanged').length
  };
  return { summary, rows: results };
}

async function addRevision({ empCode, gross, effectiveFrom, by, reason, source, importFileName }) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  if (!validGross(gross)) return { ok: false, error: 'Enter a valid gross salary.' };
  if (!validEffectiveFrom(effectiveFrom)) return { ok: false, error: 'Effective from must be the current or next pay cycle.' };
  if (source === 'manual' && !reason) return { ok: false, error: 'A reason is required for a manual edit.' };

  const revisions = await listRevisionsRaw(empCode);
  const existingAtSameDate = revisions.find((r) => r.effectiveFrom === effectiveFrom);
  const before = existingAtSameDate ? Object.assign({}, existingAtSameDate, { grossEncrypted: existingAtSameDate.grossEncrypted }) : null;
  const record = {
    id: existingAtSameDate ? existingAtSameDate.id : newId(),
    empCode, effectiveFrom, grossEncrypted: cryptoUtil.encryptJson(KEY_ENV, Number(gross)),
    changedBy: by || null, changedAt: Date.now(), reason: reason || null,
    source: source || 'manual', importFileName: importFileName || null
  };
  const updatedList = existingAtSameDate
    ? revisions.map((r) => (r.effectiveFrom === effectiveFrom ? record : r))
    : revisions.concat([record]);
  await saveRevisions(empCode, updatedList);
  // Audit before/after carry the ENCRYPTED strings only - never a raw
  // gross number - so even the generic Audit Trail feed never prints a
  // salary amount; only listRevisionsDecrypted (gated to Owner/Full/
  // Payroll only) ever decrypts one.
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, {
    action: existingAtSameDate ? 'revised' : 'added', empCode, effectiveFrom,
    before: before ? { grossEncrypted: before.grossEncrypted } : null,
    after: { grossEncrypted: record.grossEncrypted },
    source: by || null, importFileName: importFileName || null, reason: reason || null
  });
  return { ok: true, record: Object.assign({}, record, { grossEncrypted: undefined }) };
}

async function importBatch(validatedRows, by, importFileName) {
  const results = [];
  for (const row of validatedRows) {
    if (row.status === 'error') { results.push(row); continue; }
    const saved = await addRevision({ empCode: row.empCode, gross: row.gross, effectiveFrom: row.effectiveFrom, by, source: 'upload', importFileName, reason: 'Bulk import: ' + importFileName });
    results.push(Object.assign({}, row, saved.ok ? {} : { status: 'error', errorMessage: saved.error }));
  }
  return {
    summary: {
      savedCount: results.filter((r) => r.status !== 'error').length,
      errorCount: results.filter((r) => r.status === 'error').length
    },
    rows: results
  };
}

module.exports = {
  listRevisionsRaw, listRevisionsDecrypted, listAllEmpCodes,
  grossInForce, grossEncryptedInForce, grossInForceBatch,
  validateRow, validateBatch, addRevision, importBatch
};
