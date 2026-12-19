// Attendance & Payroll - Manager Panel build (2026-12), BEFORE/AFTER
// RESPONSE DIFF suite - direct instruction from the coordinating session:
// every shared-code perf change this build made (attendanceEngine.evalToday/
// evalDay's new optional prefetch threading, apHolidaysService.isHoliday's
// new optional cachedDates param, coLedgerService.buildLedger's new optional
// prefetch param, effectiveApproverService.teamOf's sequential->parallel
// change) is used by the EXISTING employee app (Home/Today) and HR console
// (Overview/reports) too, not just the new manager panel - so each change
// must be proven to return the EXACT SAME output for the EXACT SAME input,
// before vs after, not just "the manager panel's own tests still pass".
//
// Method: git-show the BASE commit's (6ce0ff2, feature/ess-live-polish HEAD,
// what feature/manager-panel branched from) copy of each changed file into a
// throwaway sibling file in the SAME directory (so its own relative requires
// of untouched sibling modules - ruleVersionEngine, punchService, apStore -
// resolve to the real, current, shared singletons - the same store/data
// every call in this script is seeded against), require it there, call the
// OLD call shape (no prefetch/cachedDates/cached-versions arg - exactly how
// employee Home/Today and the console's own Overview call these functions
// today, unchanged by this build), and deep-compare against the CURRENT
// file's own function called with the NEW optional arg actually supplied
// (the shape managerPanelService.js now uses). The throwaway file is always
// deleted in a `finally`, win or lose.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const assert = require('assert');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
function deepEqual(a, b) {
  try { assert.deepStrictEqual(a, b); return true; } catch (_) { return false; }
}

// BASELINE SOURCE (2026-12, direct instruction) - the "old" (pre-perf-fix)
// copy of each shared file comes from a STATIC, committed fixture
// (scripts/__fixtures__/manager-panel-baseline-6ce0ff2/<filename>, a plain
// byte-for-byte git-show snapshot of each file at commit 6ce0ff2, feature/
// manager-panel's own merge-base), never a runtime execSync('git show ...')
// call - shell-out-from-a-test-suite was found, while debugging this exact
// suite's own earlier hangs, to be a real risk (a concurrent git operation
// in another worktree sharing this repo's .git can make `git show` block
// indefinitely, hanging the whole synchronous execSync call and the suite
// with it) and is now a hard "never in a committed test suite" rule
// project-wide. The fixture files were generated once via a throwaway,
// NEVER-committed dev-scratch script (git show + plain file writes) - see
// this suite's own git history for that one-time generation step; they are
// themselves committed, static, reviewable content from here on, exactly
// like any other test fixture in this repo.
const BASELINE_DIR = path.join(__dirname, '__fixtures__', 'manager-panel-baseline-6ce0ff2');
const AP_DIR = path.join(__dirname, '..', 'src', 'attendancePayroll');
const TEMP_FILES = [];

function loadBaseVersion(filename, exportName) {
  const old = fs.readFileSync(path.join(BASELINE_DIR, filename), 'utf8');
  const tempName = '_diffbase_' + filename;
  const tempPath = path.join(AP_DIR, tempName);
  fs.writeFileSync(tempPath, old);
  TEMP_FILES.push(tempPath);
  delete require.cache[require.resolve(tempPath)];
  const mod = require(tempPath);
  return exportName ? mod[exportName] : mod;
}

const FAKE_EMPLOYEES = [
  { employeeId: 'MPD-HOD1', name: 'Diff HOD', department: 'Finance', status: 'ACTIVE', hodEmpCode: '' },
  { employeeId: 'MPD-HOGR', name: 'Diff Grace Reportee', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MPD-HOD1' },
  { employeeId: 'MPD-SITEL', name: 'Diff Site Reportee', department: 'Finance', status: 'ACTIVE', hodEmpCode: 'MPD-HOD1' },
  { employeeId: 'MPD-OTHER', name: 'Diff Other Team', department: 'Sales', status: 'ACTIVE', hodEmpCode: 'MPD-HOD2' },
  { employeeId: 'MPD-HOD2', name: 'Diff HOD Two', department: 'Sales', status: 'ACTIVE', hodEmpCode: '' }
];
function fakeEmployeeData() { return { employees: FAKE_EMPLOYEES.slice() }; }

function todayYmd() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function addDays(ds, n) {
  const d = new Date(ds + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => fakeEmployeeData();

  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const punchService = require('../src/attendancePayroll/punchService');
  const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
  const attendanceEngine = require('../src/attendancePayroll/attendanceEngine');
  const coLedgerService = require('../src/attendancePayroll/coLedgerService');
  const effectiveApproverService = require('../src/attendancePayroll/effectiveApproverService');

  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MPD-HOGR', policyCode: 'HO', by: 'owner@test.local' });
  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MPD-SITEL', policyCode: 'SITE', by: 'owner@test.local' });
  await ruleVersionEngine.setAssignment({ effectiveFrom: '2026-01-01', empCode: 'MPD-OTHER', policyCode: 'SITE', by: 'owner@test.local' });

  const today = todayYmd();
  const past = addDays(today, -10);
  // Fake punch records via saveRecord directly (same convention noted in
  // check-attendance-payroll-manager-panel.js - punchService.recordPunch
  // does live anti-spoof/face checks unsuited to a unit test). Schema
  // matches getSessionsForDate's own read (attendanceEngine.js):
  // {empCode, shiftDate, type:'IN'|'OUT', serverTs, voided, site}.
  let diffPunchSeq = 0;
  function fakePunch(empCode, shiftDate, type, hhmm) {
    diffPunchSeq++;
    return punchService.saveRecord({
      id: 'diffpunch_' + diffPunchSeq + '_' + Date.now(),
      empCode, shiftDate, type,
      serverTs: new Date(shiftDate + 'T' + hhmm + ':00').getTime(),
      voided: false, site: null
    });
  }
  await fakePunch('MPD-HOGR', today, 'IN', '09:12');
  await fakePunch('MPD-SITEL', today, 'IN', '08:20');
  await fakePunch('MPD-HOGR', past, 'IN', '09:05');
  await fakePunch('MPD-HOGR', past, 'OUT', '18:20');
  await apHolidaysService.upsertHoliday({ date: addDays(today, 1), name: 'Diff Test Holiday', type: 'Public', by: 'owner@test.local' });

  console.log('='.repeat(70));
  console.log('BEFORE/AFTER DIFF - attendanceEngine.evalToday (employee Home/Today)');
  console.log('='.repeat(70));

  const oldEngine = loadBaseVersion('attendanceEngine.js');
  for (const emp of ['MPD-HOGR', 'MPD-SITEL']) {
    await checkAsync(`evalToday(${emp}) old (no prefetch) == new (no prefetch) - same call shape unaffected`, async () => {
      const o = await oldEngine.evalToday(emp, today);
      const n = await attendanceEngine.evalToday(emp, today);
      return deepEqual(o, n);
    });
    await checkAsync(`evalToday(${emp}) old (no prefetch) == new WITH a real prefetch object supplied`, async () => {
      const [ruleVersions, allPunches, allHolidays] = await Promise.all([
        ruleVersionEngine.listVersions(), punchService.listRecords(), apHolidaysService.listHolidays()
      ]);
      const holidaySet = new Set(allHolidays.map((h) => h.date));
      const o = await oldEngine.evalToday(emp, today);
      const n = await attendanceEngine.evalToday(emp, today, undefined, { ruleVersions, punches: allPunches, holidays: holidaySet });
      return deepEqual(o, n);
    });
  }

  console.log('='.repeat(70));
  console.log('BEFORE/AFTER DIFF - attendanceEngine.evalDay (console Overview proxy - same engine both screens share)');
  console.log('='.repeat(70));
  await checkAsync('evalDay(MPD-HOGR, past date) old == new, no prefetch', async () => {
    const o = await oldEngine.evalDay('MPD-HOGR', past, {});
    const n = await attendanceEngine.evalDay('MPD-HOGR', past, {});
    return deepEqual(o, n);
  });
  await checkAsync('evalDay(MPD-HOGR, past date) old == new, WITH a real prefetch object', async () => {
    const [ruleVersions, allPunches, allHolidays] = await Promise.all([
      ruleVersionEngine.listVersions(), punchService.listRecords(), apHolidaysService.listHolidays()
    ]);
    const holidaySet = new Set(allHolidays.map((h) => h.date));
    const o = await oldEngine.evalDay('MPD-HOGR', past, {});
    const n = await attendanceEngine.evalDay('MPD-HOGR', past, {}, undefined, { ruleVersions, punches: allPunches, holidays: holidaySet });
    return deepEqual(o, n);
  });

  console.log('='.repeat(70));
  console.log('BEFORE/AFTER DIFF - apHolidaysService.isHoliday (holiday lookup)');
  console.log('='.repeat(70));
  const oldHolidays = loadBaseVersion('apHolidaysService.js');
  const allHolidaysNow = await apHolidaysService.listHolidays();
  const holidaySetNow = new Set(allHolidaysNow.map((h) => h.date));
  for (const ds of [today, addDays(today, 1), addDays(today, 30)]) {
    await checkAsync(`isHoliday(${ds}) old == new (no cache) == new (cached Set)`, async () => {
      const o = await oldHolidays.isHoliday(ds);
      const n1 = await apHolidaysService.isHoliday(ds);
      const n2 = await apHolidaysService.isHoliday(ds, holidaySetNow);
      return o === n1 && n1 === n2;
    });
  }

  console.log('='.repeat(70));
  console.log('BEFORE/AFTER DIFF - coLedgerService.buildLedger (comp-off balance)');
  console.log('='.repeat(70));
  const oldCoLedger = loadBaseVersion('coLedgerService.js');
  for (const emp of ['MPD-HOGR', 'MPD-SITEL']) {
    await checkAsync(`buildLedger(${emp}) old (2-arg) == new (2-arg, no prefetch)`, async () => {
      const o = await oldCoLedger.buildLedger(emp);
      const n = await coLedgerService.buildLedger(emp);
      return deepEqual(o, n);
    });
    await checkAsync(`buildLedger(${emp}) old (2-arg) == new WITH a real prefetch object`, async () => {
      const [ruleVersions, allPunches, allHolidays, leaveRows] = await Promise.all([
        ruleVersionEngine.listVersions(), punchService.listRecords(), apHolidaysService.listHolidays(),
        require('../src/attendancePayroll/leaveRequestService').listRecords()
      ]);
      const holidaySet = new Set(allHolidays.map((h) => h.date));
      const o = await oldCoLedger.buildLedger(emp);
      const n = await coLedgerService.buildLedger(emp, undefined, { ruleVersions, punches: allPunches, holidays: holidaySet, leaveRequests: leaveRows });
      return deepEqual(o, n);
    });
  }

  console.log('='.repeat(70));
  console.log('BEFORE/AFTER DIFF - effectiveApproverService.teamOf (approver resolution)');
  console.log('='.repeat(70));
  const oldApprover = loadBaseVersion('effectiveApproverService.js');
  await checkAsync('teamOf(MPD-HOD1) old (sequential) == new (Promise.all) - same members, same order', async () => {
    const o = await oldApprover.teamOf('MPD-HOD1');
    const n = await effectiveApproverService.teamOf('MPD-HOD1');
    return deepEqual(o.map((e) => e.employeeId), n.map((e) => e.employeeId)) && deepEqual(o, n);
  });
  await checkAsync('effectiveApproverOf(MPD-HOGR) old == new (unrelated single-lookup path, must be untouched)', async () => {
    const o = await oldApprover.effectiveApproverOf('MPD-HOGR');
    const n = await effectiveApproverService.effectiveApproverOf('MPD-HOGR');
    // FIXED (2026-12) - this was a test bug, not a product bug: both sides
    // return a freshly-built OBJECT ({empCode,name,source,reason}), so a
    // bare `===` always compares object REFERENCES (always unequal, even
    // for byte-identical content) - deepEqual is the correct check here,
    // same convention every other assertion in this file already uses.
    return deepEqual(o, n);
  });
  // An override still resolves identically old vs new (teamOf's own parallelization
  // must never change WHICH override wins, only how concurrently it's fetched).
  // FIXED (2026-12) - this was a test bug, not a product bug: setOverride's
  // real signature is positional (empCode, hodEmpCode, by), confirmed by
  // reading effectiveApproverService.js directly - the original call here
  // passed a single options OBJECT as the first (empCode) argument, so the
  // override was never actually written at all, and BOTH old and new
  // teamOf() correctly agreed on the UN-overridden result (confirmed via a
  // one-off debug print: both returned the exact same 2-member array,
  // neither including MPD-OTHER) - i.e. old===new was already proven true,
  // the test's OWN second assertion (the override took effect) was simply
  // checking a precondition that was never actually set up.
  await effectiveApproverService.setOverride('MPD-OTHER', 'MPD-HOD1', 'owner@test.local');
  await checkAsync('teamOf(MPD-HOD1) after an override - old == new, override-created reportee included identically', async () => {
    const o = await oldApprover.teamOf('MPD-HOD1');
    const n = await effectiveApproverService.teamOf('MPD-HOD1');
    return deepEqual(o, n) && n.some((e) => e.employeeId === 'MPD-OTHER');
  });
  await effectiveApproverService.clearOverride('MPD-OTHER', 'owner@test.local');

  console.log('='.repeat(70));
  console.log(`RESULT: ${pass} passed, ${fail} failed`);
  if (failures.length) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  require('./testBootstrap').printRealApiCostLine();
  process.exitCode = fail ? 1 : 0;
}

// CLEANUP GUARD (2026-12, direct instruction after this suite was found
// stuck/zombied as an OS process) - an unconditional process.exit() at the
// very end (success OR failure), plus a hard overall timeout that force-
// exits if something inside (a store connection, a leftover temp require)
// keeps the event loop alive past a generous bound. Never leaves a zombie
// node process behind regardless of what happens inside main().
const HARD_TIMEOUT_MS = 5 * 60 * 1000;
const hardTimeout = setTimeout(() => {
  console.error('HARD TIMEOUT - suite did not finish within 5 minutes, force-exiting to avoid a zombie process');
  process.exit(1);
}, HARD_TIMEOUT_MS);

main().catch((err) => {
  console.error('FATAL:', err);
  process.exitCode = 1;
}).finally(() => {
  for (const f of TEMP_FILES) { try { fs.unlinkSync(f); } catch (_) {} }
  clearTimeout(hardTimeout);
  process.exit(process.exitCode || 0);
});
