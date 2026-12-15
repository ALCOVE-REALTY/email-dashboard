// Attendance & Payroll - SQL driver/migration round, normalized-stores
// pass: test suite for src/attendancePayroll/sql/apPunchesSqlService.js.
//
// HARD RULE, enforced structurally below: only ever runs against
// test_ap_punches - refuses outright (exit 1) unless
// AP_DB_TABLE_PREFIX=test_ap_ AND AP_SQL_TEST_MODE=1; SKIPS cleanly
// (exit 0) with no real AP_SQL_* credentials configured. Same convention
// as check-attendance-payroll-sql-holidays.js.
//
// Every row is tagged check_source=CHECK_SOURCE and cleaned up by that
// exact tag at start+end - never a TRUNCATE (ap_punches is INSERT-ONLY
// in production and this table may also hold real owner check data).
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

// check_source is VARCHAR(20) in the real schema - kept under that limit
// deliberately (found live, this round: a longer value silently gets
// truncated under INSERT IGNORE, or raises ER_DATA_TOO_LONG under a
// plain strict-mode INSERT like this service's own saveRecord() - see
// this round's final report for the matching fix in
// check-attendance-payroll-sql-holidays.js, which used an over-length
// value that was silently truncated by its own INSERT IGNORE path).
const CHECK_SOURCE = 'agent-sql-punch-tst';
const EMP = 'SQLCHKPUNCH1';
const SHIFT_DATE = '2099-04-10';

function makeRecord(overrides) {
  return Object.assign({
    id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    empCode: EMP, type: 'IN', serverTs: Date.now(), shiftDate: SHIFT_DATE,
    lat: 22.5726, lng: 88.3639, accuracyM: 12,
    mode: 'OFFICE', officeId: 'OFF1', distanceM: 5,
    outdoorAccessId: null, duty: null, site: 'HO',
    face: { score: 91, dist: 0.312, liveScore: 0.87, livenessMode: 'ai', challenge: null, spoofSuspected: false, frameConsistencyMax: 0.045 },
    clientTimestamp: Date.now()
  }, overrides || {});
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP punches SQL service - test_ap_punches ONLY');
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
    console.log('[skip] No real test_ap_punches connection configured - skipped, not failed.');
    skip('real test_ap_punches integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const apPunchesSqlService = require('../src/attendancePayroll/sql/apPunchesSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('punches') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('punches') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    let inId, outId;
    console.log('-'.repeat(70));
    console.log('saveRecord / getRecord - INSERT-ONLY, full round-trip of every field');
    console.log('-'.repeat(70));
    await checkAsync('saves an IN punch with a full face/challenge payload', async () => {
      const rec = makeRecord({ id: 'pchkin1', type: 'IN', face: { score: 88, dist: 0.41, liveScore: 0.77, livenessMode: 'ai_strict', challenge: { direction: 'left', passed: true }, spoofSuspected: false, frameConsistencyMax: 0.09 } });
      inId = rec.id;
      await apPunchesSqlService.saveRecord(rec, CHECK_SOURCE);
      return true;
    });
    await checkAsync('getRecord reconstructs the exact nested face/challenge shape', async () => {
      const rec = await apPunchesSqlService.getRecord(inId);
      return rec && rec.empCode === EMP && rec.type === 'IN' && rec.mode === 'OFFICE' &&
        rec.face.score === 88 && rec.face.dist === 0.41 && rec.face.liveScore === 0.77 &&
        rec.face.livenessMode === 'ai_strict' && rec.face.challenge.direction === 'left' && rec.face.challenge.passed === true &&
        rec.face.spoofSuspected === false && rec.face.frameConsistencyMax === 0.09 &&
        rec.shiftDate === SHIFT_DATE && typeof rec.serverTs === 'number';
    });
    await checkAsync('a record with no challenge/spoof-suspected round-trips null/false correctly', async () => {
      const rec = makeRecord({ id: 'pchkout1', type: 'OUT', face: { score: 95, dist: 0.2, liveScore: 0.9, livenessMode: 'ai', challenge: null, spoofSuspected: true, frameConsistencyMax: 0.02 } });
      outId = rec.id;
      await apPunchesSqlService.saveRecord(rec, CHECK_SOURCE);
      const back = await apPunchesSqlService.getRecord(outId);
      return back.face.challenge === null && back.face.spoofSuspected === true;
    });
    await checkAsync('re-inserting the same id throws (true INSERT-ONLY - a real improvement over the Redis version\'s silent overwrite)', async () => {
      try {
        await apPunchesSqlService.saveRecord(makeRecord({ id: inId }), CHECK_SOURCE);
        return false;
      } catch (err) {
        return /Duplicate entry/i.test(describeError(err)) || err.code === 'ER_DUP_ENTRY';
      }
    });
    await checkAsync('getRecord on an unknown id returns null, never throws', async () => {
      return (await apPunchesSqlService.getRecord('no-such-id-xyz')) === null;
    });

    console.log('-'.repeat(70));
    console.log('listForEmployee / listRecords / listForEmployeeInRange / listInRange');
    console.log('-'.repeat(70));
    await checkAsync('listForEmployee returns both records for this employee, newest first', async () => {
      const list = await apPunchesSqlService.listForEmployee(EMP);
      return list.length >= 2 && list[0].serverTs >= list[1].serverTs && list.every((r) => r.empCode === EMP);
    });
    await checkAsync('listForEmployee respects a limit', async () => {
      const list = await apPunchesSqlService.listForEmployee(EMP, { limit: 1 });
      return list.length === 1;
    });
    await checkAsync('listRecords includes this employee\'s rows among the real table\'s contents', async () => {
      const list = await apPunchesSqlService.listRecords({ limit: 20000 });
      const ids = list.map((r) => r.id);
      return ids.includes(inId) && ids.includes(outId);
    });
    await checkAsync('listForEmployeeInRange finds rows on the exact shift_date, real indexed query', async () => {
      const list = await apPunchesSqlService.listForEmployeeInRange(EMP, SHIFT_DATE, SHIFT_DATE);
      return list.length === 2;
    });
    await checkAsync('listForEmployeeInRange excludes a date range that does not cover the shift_date', async () => {
      const list = await apPunchesSqlService.listForEmployeeInRange(EMP, '2099-04-11', '2099-04-20');
      return list.length === 0;
    });
    await checkAsync('listInRange (company-wide) finds this employee\'s rows too', async () => {
      const list = await apPunchesSqlService.listInRange(SHIFT_DATE, SHIFT_DATE);
      return list.some((r) => r.empCode === EMP);
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('punches') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
