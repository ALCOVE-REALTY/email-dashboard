// Attendance & Payroll (WI) - Phase 2: Leave types (handover §5
// ap_leave_types - a tiny, rarely-edited seed catalog, same "seed data,
// never hard-coded RULE logic" distinction the handover itself draws for
// shift codes) and the Leave ledger (ap_leave_ledger - HR-credited PL/ML/
// BL adjustments only; Comp-off is NEVER credited here - it is engine-
// only, see handover §5/§6.1 and Phase 4's coLedger port).
const apStore = require('./apStore');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const employeeService = require('../employeeService');

const LEAVE_TYPES_KEY = 'ap-leave-types';
const LEDGER_PREFIX = 'ap-leave-ledger:';
const LEDGER_IDS_KEY = 'ap-leave-ledger-ids';
const AUDIT_GROUP = 'attendance-payroll-leave-ledger';

// Seed catalog (handover §5/§6) - PL (N, full/half day), CO (N, full/
// half - but never HR-credited, see above), ML/BL (S, full day only,
// event-triggered), WFH (W, request-based, not a balance type at all but
// listed here since the handover's own ap_leave_types table includes it).
const DEFAULT_LEAVE_TYPES = [
  { code: 'PL', name: 'Privilege Leave', category: 'N', halfDay: true },
  { code: 'CO', name: 'Comp Off', category: 'N', halfDay: true },
  { code: 'ML', name: 'Marriage Leave', category: 'S', halfDay: false },
  { code: 'BL', name: 'Bereavement Leave', category: 'S', halfDay: false },
  { code: 'WFH', name: 'Work From Home', category: 'W', halfDay: true }
];
// PL/ML/BL are the only types an HR ledger entry may credit/debit
// directly - CO is engine-only (Phase 4), WFH is request-based, neither
// goes through this manual ledger.
const LEDGER_TYPES = ['PL', 'ML', 'BL'];

function getClient() {
  return apStore.getClient();
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function listLeaveTypes() {
  const redis = getClient();
  if (!redis) return DEFAULT_LEAVE_TYPES;
  try {
    const raw = await redis.get(LEAVE_TYPES_KEY);
    if (!raw) {
      await redis.set(LEAVE_TYPES_KEY, JSON.stringify(DEFAULT_LEAVE_TYPES));
      return DEFAULT_LEAVE_TYPES;
    }
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) && parsed.length ? parsed : DEFAULT_LEAVE_TYPES;
  } catch (err) { return DEFAULT_LEAVE_TYPES; }
}

async function saveLedgerRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(LEDGER_PREFIX + record.id, JSON.stringify(record));
  await redis.sadd(LEDGER_IDS_KEY, record.id);
  return record;
}
async function getLedgerRecord(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(LEDGER_PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function listLedger({ empCode } = {}) {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(LEDGER_IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => LEDGER_PREFIX + id));
    let rows = raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
    if (empCode) rows = rows.filter((r) => r.empCode === empCode);
    return rows.sort((a, b) => b.at - a.at);
  } catch (err) { return []; }
}

async function creditLedger({ empCode, type, days, remark, by }) {
  if (!String(empCode || '').trim()) return { ok: false, error: 'An employee is required.' };
  if (!LEDGER_TYPES.includes(type)) return { ok: false, error: 'Type must be PL, ML, or BL.' };
  const daysNum = Number(days);
  if (!Number.isFinite(daysNum) || daysNum === 0) return { ok: false, error: 'Days must be a non-zero number.' };
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  if (!emp) return { ok: false, error: 'Unknown employee code.' };
  const record = {
    id: newId(), empCode, empName: emp.name || null, type,
    days: daysNum, remark: String(remark || '').trim(),
    by: by || null, at: Date.now()
  };
  await saveLedgerRecord(record);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'saved', before: null, after: record, source: by || null });
  return { ok: true, record };
}

async function deleteLedgerEntry(id, by) {
  const before = await getLedgerRecord(id);
  if (!before) return { ok: false, error: 'That ledger entry no longer exists.' };
  const redis = getClient();
  await redis.del(LEDGER_PREFIX + id);
  await redis.srem(LEDGER_IDS_KEY, id);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'deleted', before, after: null, source: by || null });
  return { ok: true };
}

// Running balance per type for one employee - prior ledger entries only
// (Phase 4 adds leave-request consumption on top of this).
async function balancesFor(empCode) {
  const rows = await listLedger({ empCode });
  const balances = {};
  LEDGER_TYPES.forEach((t) => { balances[t] = 0; });
  rows.forEach((r) => { balances[r.type] = (balances[r.type] || 0) + r.days; });
  return balances;
}

// Leave opening balance Excel import (ROADMAP.md B9, go-live checklist
// item 5) - bulk version of the console's own existing "Set opening
// balance" single-employee action (apConsoleBridgeWrite.js's
// wrapSaConfirmApply), same underlying idea: each column is a TARGET
// balance, not a delta - the actual ledger credit is the difference
// against the employee's current balance (balancesFor), computed
// server-side from real ledger state, never trusted from stale client/
// file data. A blank PL/ML/BL cell means "don't touch this type for this
// employee", not "set it to zero".
function parseOpeningBalanceCell(raw) {
  const trimmed = String(raw == null ? '' : raw).trim();
  if (!trimmed) return { blank: true, value: null };
  const n = Number(trimmed);
  return { blank: false, value: Number.isFinite(n) ? n : null };
}

async function validateOpeningBalanceRow({ empCode, employeeName, pl, ml, bl }, employeesByCode) {
  const emp = employeesByCode.get(empCode);
  if (!emp) return { status: 'error', empCode, employeeName, errorMessage: 'Employee code not found in Employee Data.' };

  const cells = { PL: parseOpeningBalanceCell(pl), ML: parseOpeningBalanceCell(ml), BL: parseOpeningBalanceCell(bl) };
  for (const type of LEDGER_TYPES) {
    if (!cells[type].blank && cells[type].value === null) {
      return { status: 'error', empCode, employeeName: emp.name, errorMessage: type + ' must be a number, or left blank.' };
    }
  }
  if (LEDGER_TYPES.every((type) => cells[type].blank)) {
    return { status: 'error', empCode, employeeName: emp.name, errorMessage: 'No PL/ML/BL value given for this employee.' };
  }

  const current = await balancesFor(empCode);
  const deltas = {};
  let anyChange = false;
  LEDGER_TYPES.forEach((type) => {
    if (cells[type].blank) { deltas[type] = 0; return; }
    const delta = cells[type].value - (current[type] || 0);
    deltas[type] = delta;
    if (delta !== 0) anyChange = true;
  });

  const nameMismatch = employeeName && emp.name && String(employeeName).trim().toLowerCase() !== String(emp.name).trim().toLowerCase();
  const status = nameMismatch ? 'warning' : (anyChange ? 'changed' : 'unchanged');
  return {
    status, empCode, employeeName: emp.name, current, target: {
      PL: cells.PL.blank ? null : cells.PL.value, ML: cells.ML.blank ? null : cells.ML.value, BL: cells.BL.blank ? null : cells.BL.value
    }, deltas,
    warningMessage: nameMismatch ? 'Name on file is "' + emp.name + '", not "' + employeeName + '".' : null
  };
}

async function validateOpeningBalanceBatch(rows) {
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
    results.push(await validateOpeningBalanceRow(row, employeesByCode));
  }
  const summary = {
    changedCount: results.filter((r) => r.status === 'changed').length,
    unchangedCount: results.filter((r) => r.status === 'unchanged').length,
    warningCount: results.filter((r) => r.status === 'warning').length,
    errorCount: results.filter((r) => r.status === 'error').length
  };
  return { summary, rows: results };
}

async function importOpeningBalanceBatch(validatedRows, by, importFileName) {
  const results = [];
  for (const row of validatedRows) {
    if (row.status === 'error') { results.push(row); continue; }
    const creditedTypes = [];
    let rowError = null;
    for (const type of LEDGER_TYPES) {
      const delta = row.deltas && row.deltas[type];
      if (!delta) continue;
      const result = await creditLedger({
        empCode: row.empCode, type, days: delta, by,
        remark: 'Opening balance import: ' + (importFileName || 'upload')
      });
      if (!result.ok) { rowError = result.error; break; }
      creditedTypes.push(type);
    }
    results.push(rowError
      ? Object.assign({}, row, { status: 'error', errorMessage: rowError })
      : Object.assign({}, row, { creditedTypes }));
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
  DEFAULT_LEAVE_TYPES, LEDGER_TYPES,
  listLeaveTypes, listLedger, getLedgerRecord, creditLedger, deleteLedgerEntry, balancesFor,
  validateOpeningBalanceRow, validateOpeningBalanceBatch, importOpeningBalanceBatch
};
