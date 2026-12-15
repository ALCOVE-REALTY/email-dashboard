// Attendance & Payroll - SQL driver/migration round, normalized-stores
// pass: test suite for
// src/attendancePayroll/sql/apLeaveRequestsSqlService.js.
//
// This is the round's own flagged "genuinely risky to get wrong" store -
// leave balance/cap math and date-boundary/status-set logic. Adversarial
// cases are marked explicitly below (ADVERSARIAL), not just happy-path.
//
// HARD RULE: only ever runs against test_ap_leave_requests /
// test_ap_leave_request_trail - refuses outright unless
// AP_DB_TABLE_PREFIX=test_ap_ AND AP_SQL_TEST_MODE=1; SKIPS cleanly with no
// real AP_SQL_* credentials configured.
//
// This store's own business logic also depends on 3 OTHER, still-Redis-
// backed stores (ruleVersionEngine's shift roster, policyService's
// wfhMonthlyCap, leaveService/coLedgerService's balances) - see
// apLeaveRequestsSqlService.js's own top comment. Exercising this for
// real therefore ALSO needs a synthetic roster assignment + leave ledger
// credit written directly into the LOCAL (never production, never real
// Upstash) apStore-backed store this feature already uses for exactly
// this purpose on a dev machine - AP_LOCAL_STORE_PATH is pointed at a
// throwaway file under the OS temp dir for this run only (never the
// real shared .local-store/attendance-test/store.json a developer's own
// manual testing might be using), with AP_LOCAL_STORE_TEST_GUARD=1 set
// as the structural belt-and-braces apStore.js itself documents for
// exactly this situation. This is in ADDITION to the real MySQL
// test_ap_* connection - two independent test-only stores, neither of
// them production, used together because this one store's logic is not
// (yet) fully self-contained in SQL.
process.env.AP_LOCAL_STORE = '1';
process.env.AP_LOCAL_STORE_TEST_GUARD = '1';
if (!process.env.AP_LOCAL_STORE_PATH) {
  const os = require('os');
  const path = require('path');
  process.env.AP_LOCAL_STORE_PATH = path.join(os.tmpdir(), 'ap-sql-leave-check-' + Date.now() + '.json');
}
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
function describeError(err) {
  if (err && err.name === 'AggregateError' && Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => (e && (e.code || e.message)) || String(e)).join('; ');
  }
  return (err && (err.code ? err.code + ' - ' : '') + (err.message || String(err))) || 'unknown error';
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + describeError(err) + ')'); console.log('[FAIL]', label, '- threw:', describeError(err)); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const CHECK_SOURCE = 'agent-sql-leave-tst';
const EMP_A = 'SQLCHKLVA1'; // PL/CO balance + cancel/resubmit
const EMP_B = 'SQLCHKLVB1'; // WFH approved-today / half-day boundary
const EMP_C = 'SQLCHKLVC1'; // WFH monthly cap + month-rollover

async function main() {
  console.log('='.repeat(70));
  console.log('AP leave-requests SQL service - test_ap_leave_requests ONLY');
  console.log('='.repeat(70));

  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_leave_requests connection configured - skipped, not failed.');
    skip('real test_ap_leave_requests integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const svc = require('../src/attendancePayroll/sql/apLeaveRequestsSqlService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const apStore = require('../src/attendancePayroll/apStore');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('leave_requests') + '.');
  console.log('Local roster/ledger fixture store: ' + process.env.AP_LOCAL_STORE_PATH + ' (throwaway, never the real shared local-store file).');

  const pool = apSqlClient.getPool();
  async function cleanupSql() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('leave_requests') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  // --- Fixture setup: roster assignment (HO policy - working Mon-Sat,
  // Sunday off, per SEED_POLICIES.HO) for all 3 synthetic employees, and
  // a PL ledger credit for EMP_A. Uses applyObj/raw apStore calls
  // directly (bypassing setAssignment/creditLedger's own real-employee-
  // existence check, which a synthetic test empCode can never pass) -
  // same "known, deliberate bypass of a real-employee check for a
  // synthetic test fixture" pattern as every other ap_*SqlService check
  // script in this round.
  async function setupFixtures() {
    for (const emp of [EMP_A, EMP_B, EMP_C]) {
      await ruleVersionEngine.applyObj('2000-01-01', 'assignments', emp, { policyCode: 'HO', shiftOverride: null }, 'agent-test');
    }
    const redis = apStore.getClient();
    const record = { id: 'agentledger1', empCode: EMP_A, empName: 'Agent Test A', type: 'PL', days: 5, remark: 'agent test fixture', by: 'agent-test', at: Date.now() };
    await redis.set('ap-leave-ledger:' + record.id, JSON.stringify(record));
    await redis.sadd('ap-leave-ledger-ids', record.id);
  }

  try {
    await cleanupSql();
    await setupFixtures();

    console.log('-'.repeat(70));
    console.log('Roster fixture sanity (workingDaysCount/offDaysCount against the real HO policy)');
    console.log('-'.repeat(70));
    await checkAsync('workingDaysCount: Mon-Thu (2099-08-03..06) = 4 working days, no Sunday', async () => {
      return (await svc.workingDaysCount(EMP_A, '2099-08-03', '2099-08-06')) === 4;
    });
    await checkAsync('offDaysCount: a week spanning one Sunday (2099-08-02..08) = 1 off day', async () => {
      return (await svc.offDaysCount(EMP_A, '2099-08-02', '2099-08-08')) === 1;
    });

    console.log('-'.repeat(70));
    console.log('previewRequest / createRequest - happy path + validation');
    console.log('-'.repeat(70));
    await checkAsync('rejects an unknown leave type', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'XX', from: '2099-08-03', to: '2099-08-03' });
      return res.ok === false && /Unknown leave type/i.test(res.error);
    });
    await checkAsync('rejects a half session spanning 2 dates', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', session: 'half', from: '2099-08-03', to: '2099-08-04' });
      return res.ok === false && /single date/i.test(res.error);
    });
    await checkAsync('ADVERSARIAL: a date in a closed pay cycle is refused on preview', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2000-01-01', to: '2000-01-01' });
      return res.ok === false && /closed pay cycle/i.test(res.error);
    });
    let idA1;
    await checkAsync('previewRequest for PL Mon-Thu (4 working days) matches the real balance (5 credited)', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-03', to: '2099-08-06' });
      return res.ok === true && res.days === 4 && res.workingDays === 4 && res.available === 5;
    });
    await checkAsync('createRequest for the same PL range succeeds, status Pending, trail has 1 "Applied" entry', async () => {
      const res = await svc.createRequest({ empCode: EMP_A, empName: 'Agent Test A', type: 'PL', from: '2099-08-03', to: '2099-08-06', reason: 'agent test' }, CHECK_SOURCE);
      if (!res.ok) return false;
      idA1 = res.record.id;
      return res.record.status === 'Pending' && res.record.days === 4 && res.record.trail.length === 1 && res.record.trail[0].s === 'Applied';
    });

    console.log('-'.repeat(70));
    console.log('ADVERSARIAL: balance math - Pending counts against balance, Rejected frees it, Cancelled frees it');
    console.log('-'.repeat(70));
    await checkAsync('ADVERSARIAL: with idA1 still Pending (4 of 5 PL days committed), a 1-day request for the remaining balance still fits exactly', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-10', to: '2099-08-10' });
      // 2099-08-10 is a Monday (working day) -> days=1; available = 5 - 4 (idA1, Pending) = 1; 1 is NOT > 1, so this must still succeed (exact-boundary, not a strict overshoot).
      return res.ok === true && res.days === 1 && res.available === 1;
    });
    await checkAsync('ADVERSARIAL: with idA1 still Pending, a request for MORE than the 1 remaining day is rejected (exact boundary: available=1, days=2 fails)', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-10', to: '2099-08-11' });
      // Aug 10=Mon, 11=Tue, both working -> days=2; available=1; 2 > 1 -> must fail.
      return res.ok === false && /Insufficient PL balance/i.test(res.error) && res.available === 1;
    });
    await checkAsync('decideRequest(idA1, Rejected) succeeds and records the decision in the trail', async () => {
      const res = await svc.decideRequest(idA1, 'Rejected', 'hr@test');
      return res.ok === true && res.record.status === 'Rejected' && res.record.trail.length === 2 && res.record.trail[1].s === 'Rejected';
    });
    await checkAsync('ADVERSARIAL: a Rejected request no longer counts against balance - the full 5-day balance is available again', async () => {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-10', to: '2099-08-14' });
      // Aug 10(Mon)-14(Fri), all working, no Sunday -> days=5; available should be back to the full 5 (idA1 is Rejected, excluded).
      return res.ok === true && res.days === 5 && res.available === 5;
    });
    let idA2;
    await checkAsync('createRequest for the freed 5-day range succeeds', async () => {
      const res = await svc.createRequest({ empCode: EMP_A, empName: 'Agent Test A', type: 'PL', from: '2099-08-10', to: '2099-08-14' }, CHECK_SOURCE);
      idA2 = res.record.id;
      return res.ok === true;
    });
    await checkAsync('ADVERSARIAL: cancelRequest on the still-Pending idA2 frees the balance again (Cancelled excluded, same as Rejected)', async () => {
      const cancel = await svc.cancelRequest(idA2, EMP_A);
      if (!cancel.ok || cancel.record.status !== 'Cancelled') return false;
      const preview = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-10', to: '2099-08-14' });
      return preview.ok === true && preview.available === 5;
    });
    await checkAsync('resubmitRequest brings the Rejected idA1 back to Pending (and it counts against balance again)', async () => {
      const resub = await svc.resubmitRequest(idA1, EMP_A);
      if (!resub.ok || resub.record.status !== 'Pending' || resub.record.trail.length !== 3 || resub.record.trail[2].s !== 'Resubmitted') return false;
      const preview = await svc.previewRequest({ empCode: EMP_A, type: 'PL', from: '2099-08-10', to: '2099-08-10' });
      // idA1 (4 days, Aug 3-6) is Pending again -> available = 5 - 4 = 1; Aug 10 alone = 1 day -> exactly fits.
      return preview.ok === true && preview.available === 1;
    });
    await checkAsync('decideRequest approves idA1 for real, with a real balance check at approval time too', async () => {
      const res = await svc.decideRequest(idA1, 'Approved', 'hr@test');
      return res.ok === true && res.record.status === 'Approved';
    });
    await checkAsync('cancelRequest refuses on a non-Pending (Approved) request', async () => {
      const res = await svc.cancelRequest(idA1, EMP_A);
      return res.ok === false && /Only a Pending request/i.test(res.error);
    });
    await checkAsync('decideRequest refuses an already-decided request (no double-approval)', async () => {
      const res = await svc.decideRequest(idA1, 'Rejected', 'hr@test');
      return res.ok === false && /already been decided/i.test(res.error);
    });

    console.log('-'.repeat(70));
    console.log('ADVERSARIAL: Comp-off (CO) - zero earned balance always refuses, never a false positive');
    console.log('-'.repeat(70));
    try {
      const res = await svc.previewRequest({ empCode: EMP_A, type: 'CO', from: '2099-08-17', to: '2099-08-17' });
      check('a CO request for an employee with zero earned Comp-off credit is refused', res.ok === false && /Comp-off credit/i.test(res.error));
    } catch (err) {
      // KNOWN, PRE-EXISTING ENVIRONMENT GAP (not this round's code, not
      // this file's own logic): coLedgerService.availableBalance ->
      // attendanceEngine -> punchService -> faceTemplateService requires
      // './imageDecodeService', a file that does not exist anywhere in
      // this worktree (confirmed: `git log` shows no commit ever added
      // it) - this is the main session's own face-recognition "B" track
      // area, out of this round's scope to create. CO-type leave-
      // balance verification is therefore genuinely BLOCKED in this
      // environment, not something this suite can fabricate a pass or
      // fail for - skipped with a clear, named reason, never silently
      // counted as broken. Flagged explicitly in this round's final
      // report as something to re-verify once imageDecodeService.js
      // exists.
      if (/imageDecodeService/i.test(describeError(err))) {
        skip('a CO request for an employee with zero earned Comp-off credit is refused (BLOCKED: coLedgerService -> attendanceEngine -> punchService -> faceTemplateService requires a missing ./imageDecodeService module, unrelated to this round\'s own code - see final report)');
      } else {
        fail++; failures.push('CO balance check (threw: ' + describeError(err) + ')'); console.log('[FAIL] CO balance check - threw:', describeError(err));
      }
    }

    console.log('-'.repeat(70));
    console.log('ADVERSARIAL: WFH approved-today / half-day date-boundary inclusivity (EMP_B)');
    console.log('-'.repeat(70));
    let wfhId;
    await checkAsync('creates + approves a WFH request Mon 2099-07-06 to Wed 2099-07-08 (work plan required)', async () => {
      const created = await svc.createRequest({ empCode: EMP_B, empName: 'Agent Test B', type: 'WFH', from: '2099-07-06', to: '2099-07-08', workPlan: 'agent test work plan' }, CHECK_SOURCE);
      if (!created.ok) return false;
      wfhId = created.record.id;
      const decided = await svc.decideRequest(wfhId, 'Approved', 'hr@test');
      return decided.ok === true && decided.record.wdays === 3 && decided.record.odays === 0;
    });
    await checkAsync('ADVERSARIAL: isWfhApprovedToday is true on the exact LEFT boundary date', async () => {
      return (await svc.isWfhApprovedToday(EMP_B, '2099-07-06')) === true;
    });
    await checkAsync('ADVERSARIAL: isWfhApprovedToday is true on the exact RIGHT boundary date', async () => {
      return (await svc.isWfhApprovedToday(EMP_B, '2099-07-08')) === true;
    });
    await checkAsync('ADVERSARIAL: isWfhApprovedToday is false the day BEFORE the left boundary', async () => {
      return (await svc.isWfhApprovedToday(EMP_B, '2099-07-05')) === false;
    });
    await checkAsync('ADVERSARIAL: isWfhApprovedToday is false the day AFTER the right boundary', async () => {
      return (await svc.isWfhApprovedToday(EMP_B, '2099-07-09')) === false;
    });
    await checkAsync('wfhApprovedRecordFor returns the full record on a boundary date, null just outside it', async () => {
      const onBoundary = await svc.wfhApprovedRecordFor(EMP_B, '2099-07-08');
      const justOutside = await svc.wfhApprovedRecordFor(EMP_B, '2099-07-09');
      return onBoundary && onBoundary.id === wfhId && justOutside === null;
    });

    await checkAsync('ADVERSARIAL: a half-day PL request (0.5 day) against a ZERO balance is refused at CREATE time, not just at approval - 0.5 > 0 is still a real overshoot, not "close enough"', async () => {
      // EMP_B has no PL credited at all - createRequest's own balance
      // check (BALANCE_CHECKED_TYPES includes PL) runs before the record
      // is ever written, exactly as leaveRequestService.createRequest
      // does today - so this never even reaches Pending.
      const created = await svc.createRequest({ empCode: EMP_B, empName: 'Agent Test B', type: 'PL', session: 'half', from: '2099-07-10', to: '2099-07-10' }, CHECK_SOURCE);
      return created.ok === false && /Insufficient PL balance/i.test(created.error);
    });
    let halfWfhId;
    await checkAsync('ADVERSARIAL: approvedHalfLeaveFor finds NOTHING for a half request that was never actually approved', async () => {
      return (await svc.approvedHalfLeaveFor(EMP_B, '2099-07-10')) === null;
    });
    await checkAsync('a half-day WFH request on the SAME date, approved, does NOT satisfy approvedHalfLeaveFor (type WFH is explicitly excluded)', async () => {
      const created = await svc.createRequest({ empCode: EMP_B, empName: 'Agent Test B', type: 'WFH', session: 'half', from: '2099-07-10', to: '2099-07-10', workPlan: 'half day wfh' }, CHECK_SOURCE);
      if (!created.ok) return false;
      halfWfhId = created.record.id;
      const decided = await svc.decideRequest(halfWfhId, 'Approved', 'hr@test');
      if (!decided.ok) return false;
      return (await svc.approvedHalfLeaveFor(EMP_B, '2099-07-10')) === null;
    });

    console.log('-'.repeat(70));
    console.log('ADVERSARIAL: WFH monthly cap - exact boundary + a request genuinely spanning the cap (EMP_C, cap=4)');
    console.log('-'.repeat(70));
    let capId1, capId2;
    await checkAsync('a WFH request for EXACTLY the cap (4 working days, Mon-Thu 2099-08-03..06) gets NO cap flag', async () => {
      const created = await svc.createRequest({ empCode: EMP_C, empName: 'Agent Test C', type: 'WFH', from: '2099-08-03', to: '2099-08-06', workPlan: 'cap test 1' }, CHECK_SOURCE);
      capId1 = created.record.id;
      return created.ok === true && created.record.wdays === 4 && !created.record.capFlag;
    });
    await checkAsync('ADVERSARIAL: a SECOND WFH request the same month, genuinely spanning the now-exhausted cap, is still CREATED (never rejected) but carries an exact capFlag', async () => {
      const created = await svc.createRequest({ empCode: EMP_C, empName: 'Agent Test C', type: 'WFH', from: '2099-08-10', to: '2099-08-10', workPlan: 'cap test 2' }, CHECK_SOURCE);
      capId2 = created.record.id;
      // used=4 (capId1, Pending) -> left=4-4=0; wdays=1 -> exceededBy = 1-0 = 1.
      return created.ok === true && created.record.wdays === 1 &&
        created.record.capFlag && created.record.capFlag.cap === 4 && created.record.capFlag.used === 4 && created.record.capFlag.exceededBy === 1;
    });
    await checkAsync('wfhMonthlyUsed(EMP_C, 2099-08) sums both requests\' working days (4 + 1 = 5)', async () => {
      return (await svc.wfhMonthlyUsed(EMP_C, '2099-08', null)) === 5;
    });
    await checkAsync('wfhMonthlyUsed EXCLUDING capId2 correctly drops back to 4 (the excludeId path, used for edit-in-place re-checks)', async () => {
      return (await svc.wfhMonthlyUsed(EMP_C, '2099-08', capId2)) === 4;
    });

    console.log('-'.repeat(70));
    console.log('ADVERSARIAL: WFH monthly cap - month/year rollover boundary (Dec 2099 -> Jan 2100)');
    console.log('-'.repeat(70));
    await checkAsync('a WFH request on 2099-12-31 (the LAST day of December) counts toward December only', async () => {
      const created = await svc.createRequest({ empCode: EMP_C, empName: 'Agent Test C', type: 'WFH', from: '2099-12-31', to: '2099-12-31', workPlan: 'rollover test' }, CHECK_SOURCE);
      if (!created.ok) return false;
      const decUsed = await svc.wfhMonthlyUsed(EMP_C, '2099-12', null);
      const janUsed = await svc.wfhMonthlyUsed(EMP_C, '2100-01', null);
      return decUsed === 1 && janUsed === 0;
    });
  } finally {
    try { await cleanupSql(); }
    catch (err) { console.error('WARNING: SQL cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('leave_requests') + ' / ' + apSqlClient.tableName('leave_request_trail') + '.'); }
    // The roster/ledger fixture lives entirely in the throwaway
    // AP_LOCAL_STORE_PATH file set at the top of this script - nothing
    // further to clean up there (the whole file is discarded with the OS
    // temp dir, never the real shared local-store file).
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
