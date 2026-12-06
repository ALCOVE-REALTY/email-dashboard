// Attendance & Payroll (WI) - Phase 6: the Payroll Run (handover §6,
// 8 steps: Freeze -> Exceptions -> LOP -> Earnings -> Statutory ->
// Variance -> Approve & lock -> Disburse). Each step requires the
// previous one done, in order - no skipping.
//
// Simplification, flagged to the user: the handover's own "Approve &
// lock (HR -> HR Head -> MD)" is a 3-person sign-off SEQUENCE, which
// this implements exactly (three named/dated confirmations, in order,
// the run locks only once all three are in) - but the GATING of who can
// click each one stays at this feature's existing permission model
// (apPayroll write access: Owner/Full access/Payroll only), since that
// model has no separate "HR Head" / "MD" role tier of its own. Anyone
// with apPayroll write access can record any of the 3 sign-offs, in
// order, each under their own name - a real 3-tier ROLE restriction
// would need a 6th/7th permission level added to sectionAccessService,
// which this phase does not do without being asked.
//
// OT is never paid in cash - compensated as Comp-off only (handover's
// own payroll note), so it never appears in any earnings figure here.
const ruleVersionEngine = require('./ruleVersionEngine');
const attendanceEngine = require('./attendanceEngine');
const coLedgerService = require('./coLedgerService');
const salaryService = require('./salaryService');
const policyService = require('./policyService');
const payCycleService = require('./payCycleService');
const employeeService = require('../employeeService');
const settingsAuditLog = require('../aiAssistant/settingsAuditLog');
const apStore = require('./apStore');

const PREFIX = 'ap-payroll-run:';
const CYCLES_KEY = 'ap-payroll-run-cycles';
const AUDIT_GROUP = 'attendance-payroll-payroll-runs';
const STEP_ORDER = ['freeze', 'exceptions', 'lop', 'earnings', 'statutory', 'variance', 'approve', 'disburse'];
const APPROVAL_TIERS = ['hr', 'hrHead', 'md'];

function getClient() {
  return apStore.getClient();
}

async function getRun(cycle) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + cycle);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function saveRun(run) {
  const redis = getClient();
  if (!redis) return null;
  await redis.set(PREFIX + run.cycle, JSON.stringify(run));
  await redis.sadd(CYCLES_KEY, run.cycle);
  return run;
}
async function listRuns() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const cycles = (await redis.smembers(CYCLES_KEY)) || [];
    if (!cycles.length) return [];
    const raws = await redis.mget(...cycles.map((c) => PREFIX + c));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean)
      .sort((a, b) => b.cycle.localeCompare(a.cycle));
  } catch (err) { return []; }
}
async function getOrCreateRun(cycle) {
  const existing = await getRun(cycle);
  if (existing) return existing;
  const fresh = { cycle, status: 'draft', steps: {}, approvals: {}, exceptions: [], employeePayroll: [], variance: null, createdAt: Date.now() };
  await saveRun(fresh);
  return fresh;
}

// Every employee with BOTH a shift assignment and a gross salary set -
// anyone with only one of the two is listed as a skipped exception
// instead of silently computed with a guessed number.
async function eligibleEmployeeCodes(cycleEnd) {
  const version = await ruleVersionEngine.versionInForce(cycleEnd);
  const assigned = new Set(Object.keys(version.assignments || {}));
  const withSalary = new Set(await salaryService.listAllEmpCodes());
  const eligible = [], skipped = [];
  const all = new Set([...assigned, ...withSalary]);
  for (const empCode of all) {
    if (assigned.has(empCode) && withSalary.has(empCode)) eligible.push(empCode);
    else skipped.push({ empCode, reason: !assigned.has(empCode) ? 'No shift assignment' : 'No gross salary set' });
  }
  return { eligible, skipped };
}

async function computeExceptions(cycleStart, cycleEnd) {
  const { eligible } = await eligibleEmployeeCodes(cycleEnd);
  const exceptions = [];
  for (const empCode of eligible) {
    const days = await attendanceEngine.evalRange(empCode, cycleStart, cycleEnd);
    const mpDays = days.filter((d) => d.status === 'MP');
    if (mpDays.length) exceptions.push({ empCode, kind: 'single_punch', dates: mpDays.map((d) => d.date) });
  }
  return exceptions;
}

async function computeOneEmployeePayroll(empCode, cycleStart, cycleEnd) {
  const gross = await salaryService.grossInForce(empCode, cycleStart);
  const policy = await ruleVersionEngine.policyOf(empCode, cycleEnd);
  const days = await attendanceEngine.evalRange(empCode, cycleStart, cycleEnd);
  const summary = attendanceEngine.summ(empCode, days, policy);

  // coLedgerService's own FIFO ledger is the real source of
  // auto-adjusted Comp-off (per-day evalDay never sets this itself) -
  // only the portion actually consumed WITHIN this cycle counts here.
  const ledger = await coLedgerService.buildLedger(empCode);
  const coAdjThisCycle = ledger.uses.filter((u) => u.kind === 'adj' && u.ds >= cycleStart && u.ds <= cycleEnd).reduce((a, u) => a + u.got, 0);
  const latePer = policy ? policy.latePer || 0 : 0;
  const lateDed = latePer ? Math.floor(summary.lateMarks / latePer) : 0;
  summary.coAdj = coAdjThisCycle;
  summary.lop = Math.max(0, summary.A + summary.mpLop - coAdjThisCycle) + summary.HD * 0.5 + lateDed;
  summary.payable = summary.total - summary.lop;

  const policyDefaults = await policyService.getPolicy();
  const ratio = summary.total ? summary.payable / summary.total : 0;
  const basic = gross * 0.5, flexi = gross * 0.5;
  const earnedBasic = Math.round(basic * ratio * 100) / 100;
  const earnedFlexi = Math.round(flexi * ratio * 100) / 100;
  const earnedGross = Math.round((earnedBasic + earnedFlexi) * 100) / 100;
  const pf = Math.round(policyDefaults.pfRate * Math.min(earnedBasic, policyDefaults.pfCeiling) * 100) / 100;
  const esicApplies = gross <= policyDefaults.esicLimit;
  const esicEe = esicApplies ? Math.round(policyDefaults.esicEeRate * earnedGross * 100) / 100 : 0;
  const esicEr = esicApplies ? Math.round(policyDefaults.esicErRate * earnedGross * 100) / 100 : 0;
  const pt = policyService.wbProfessionalTax(gross);
  const tds = 0; // not computed - handover's own payroll note; HR enters this manually if needed (not built in this phase)
  const netPay = Math.round((earnedGross - pf - esicEe - pt - tds) * 100) / 100;

  return { empCode, gross, earnedBasic, earnedFlexi, earnedGross, pf, esicEe, esicEr, pt, tds, netPay, summary };
}

async function computeAllEmployeePayroll(cycleStart, cycleEnd) {
  const { eligible } = await eligibleEmployeeCodes(cycleEnd);
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const nameByCode = new Map((employees || []).map((e) => [e.employeeId, e.name]));
  const rows = [];
  for (const empCode of eligible) {
    const row = await computeOneEmployeePayroll(empCode, cycleStart, cycleEnd);
    rows.push(Object.assign({ empName: nameByCode.get(empCode) || empCode }, row));
  }
  return rows;
}

async function computeVariance(cycle, employeePayroll) {
  const prevCycleEnd = new Date(new Date(cycle + 'T00:00:00').getTime() - 86400000);
  const prevCycleStart = payCycleService.ymd(payCycleService.cycleStartForDate(prevCycleEnd));
  const prevRun = await getRun(prevCycleStart);
  const currentTotal = employeePayroll.reduce((a, r) => a + r.netPay, 0);
  const prevTotal = prevRun && prevRun.employeePayroll ? prevRun.employeePayroll.reduce((a, r) => a + r.netPay, 0) : null;
  return { currentTotal: Math.round(currentTotal * 100) / 100, prevTotal, delta: prevTotal == null ? null : Math.round((currentTotal - prevTotal) * 100) / 100 };
}

function isStepDone(run, step) { return Boolean(run.steps[step] && run.steps[step].done); }

async function runStep(cycle, step, by, extra) {
  if (!STEP_ORDER.includes(step)) return { ok: false, error: 'Unknown step.' };
  const run = await getOrCreateRun(cycle);
  const idx = STEP_ORDER.indexOf(step);
  for (let i = 0; i < idx; i++) {
    if (!isStepDone(run, STEP_ORDER[i])) return { ok: false, error: 'Complete the "' + STEP_ORDER[i] + '" step first.' };
  }
  if (isStepDone(run, step) && step !== 'approve') return { ok: false, error: 'This step is already done.' };

  const cycleStart = cycle;
  const cycleEnd = payCycleService.ymd(payCycleService.cycleEndForDate(cycle));

  if (step === 'freeze') {
    run.status = 'frozen';
    run.steps.freeze = { done: true, by, at: Date.now() };
  } else if (step === 'exceptions') {
    run.exceptions = await computeExceptions(cycleStart, cycleEnd);
    run.steps.exceptions = { done: true, by, at: Date.now() };
  } else if (step === 'lop' || step === 'earnings' || step === 'statutory') {
    // One real computation serves all three steps (they share the same
    // per-employee result) - each step just confirms the HR user has
    // reviewed that stage, in order.
    if (!run.employeePayroll || !run.employeePayroll.length) run.employeePayroll = await computeAllEmployeePayroll(cycleStart, cycleEnd);
    run.steps[step] = { done: true, by, at: Date.now() };
  } else if (step === 'variance') {
    run.variance = await computeVariance(cycle, run.employeePayroll || []);
    run.steps.variance = { done: true, by, at: Date.now() };
  } else if (step === 'approve') {
    const tier = extra && extra.tier;
    if (!APPROVAL_TIERS.includes(tier)) return { ok: false, error: 'Invalid approval tier.' };
    const tierIdx = APPROVAL_TIERS.indexOf(tier);
    for (let i = 0; i < tierIdx; i++) {
      if (!run.approvals[APPROVAL_TIERS[i]]) return { ok: false, error: 'Needs the "' + APPROVAL_TIERS[i] + '" sign-off first.' };
    }
    if (run.approvals[tier]) return { ok: false, error: 'This sign-off is already recorded.' };
    run.approvals[tier] = { by, at: Date.now() };
    if (tier === 'md') { run.status = 'locked'; run.steps.approve = { done: true, by, at: Date.now() }; }
  } else if (step === 'disburse') {
    if (run.status !== 'locked') return { ok: false, error: 'Approve & lock (HR, HR Head, MD) first.' };
    run.status = 'disbursed';
    run.steps.disburse = { done: true, by, at: Date.now() };
  }

  await saveRun(run);
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: step, cycle, before: null, after: { status: run.status }, source: by || null });
  return { ok: true, run };
}

// ---------------- Exports (handover §6 - Bank Advice, Salary Register, PF ECR, ESIC) ----------------
function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(headers, rows) {
  return [headers.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

const EXPORT_KINDS = new Set(['bank-advice', 'salary-register', 'pf-ecr', 'esic']);

// `by` (the downloading HR user's email) is logged here - per direct
// instruction, every payroll export download (salary/bank/statutory data)
// gets its own audit trail entry, same AUDIT_GROUP/shared settingsAuditLog
// convention runStep() above already uses for the 8-step run itself. A
// failed/unknown export (bad kind, run not ready) is never logged - there
// is no real data disclosure to record in that case.
async function buildExport(cycle, kind, by) {
  const run = await getRun(cycle);
  if (!run || !run.employeePayroll || !run.employeePayroll.length) return { ok: false, error: 'Run the "LOP/Earnings/Statutory" steps first.' };
  if (!EXPORT_KINDS.has(kind)) return { ok: false, error: 'Unknown export.' };
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const byCode = new Map((employees || []).map((e) => [e.employeeId, e]));
  const rows = run.employeePayroll;
  let result;
  if (kind === 'bank-advice') {
    result = { ok: true, filename: 'bank-advice-' + cycle + '.csv', csv: toCsv(['Employee Code', 'Employee Name', 'Net Pay'], rows.map((r) => [r.empCode, r.empName, r.netPay])) };
  } else if (kind === 'salary-register') {
    result = {
      ok: true, filename: 'salary-register-' + cycle + '.csv',
      csv: toCsv(['Employee Code', 'Employee Name', 'Gross', 'Basic (Earned)', 'Flexi (Earned)', 'LOP Days', 'PF', 'ESIC (EE)', 'ESIC (ER)', 'PT', 'TDS', 'Net Pay'],
        rows.map((r) => [r.empCode, r.empName, r.gross, r.earnedBasic, r.earnedFlexi, r.summary.lop, r.pf, r.esicEe, r.esicEr, r.pt, r.tds, r.netPay]))
    };
  } else if (kind === 'pf-ecr') {
    result = {
      ok: true, filename: 'pf-ecr-' + cycle + '.csv',
      csv: toCsv(['Employee Code', 'UAN', 'EPF Wages', 'Employee Share', 'Employer Share'],
        rows.map((r) => [r.empCode, (byCode.get(r.empCode) || {}).uan || '', r.earnedBasic, r.pf, r.pf]))
    };
  } else {
    result = {
      ok: true, filename: 'esic-' + cycle + '.csv',
      csv: toCsv(['Employee Code', 'ESI Number', 'Wages', 'Employee Share', 'Employer Share'],
        rows.filter((r) => r.esicEe > 0 || r.esicEr > 0).map((r) => [r.empCode, (byCode.get(r.empCode) || {}).esiNumber || '', r.earnedGross, r.esicEe, r.esicEr]))
    };
  }
  await settingsAuditLog.logSettingsAudit(AUDIT_GROUP, { action: 'export', kind, cycle, employeeCount: rows.length, source: by || null });
  return result;
}

module.exports = {
  STEP_ORDER, APPROVAL_TIERS,
  getRun, getOrCreateRun, listRuns, runStep, eligibleEmployeeCodes, buildExport,
  computeOneEmployeePayroll
};
