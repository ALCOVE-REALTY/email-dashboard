// Attendance & Payroll - SQL driver/migration round, normalized-stores
// pass: test suite for
// src/attendancePayroll/sql/apOutdoorRequestsSqlService.js.
//
// HARD RULE, enforced structurally below: only ever runs against
// test_ap_outdoor_requests - refuses outright (exit 1) unless
// AP_DB_TABLE_PREFIX=test_ap_ AND AP_SQL_TEST_MODE=1; SKIPS cleanly
// (exit 0) with no real AP_SQL_* credentials configured. Same convention
// as check-attendance-payroll-sql-holidays.js.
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

const CHECK_SOURCE = 'agent-sql-outdr-tst';
const EMP = 'SQLCHKOUTDR1';

async function main() {
  console.log('='.repeat(70));
  console.log('AP outdoor-requests SQL service - test_ap_outdoor_requests ONLY');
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
    console.log('[skip] No real test_ap_outdoor_requests connection configured - skipped, not failed.');
    skip('real test_ap_outdoor_requests integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  const svc = require('../src/attendancePayroll/sql/apOutdoorRequestsSqlService');

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('outdoor_requests') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('outdoor_requests') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanup();

    let reqId, rejId;
    console.log('-'.repeat(70));
    console.log('createRequest / getRecord / listRecords / listForEmployee');
    console.log('-'.repeat(70));
    await checkAsync('rejects an invalid date range (from > to)', async () => {
      const res = await svc.createRequest({ empCode: EMP, empName: 'Test Outdoor Emp', from: '2099-05-10', to: '2099-05-05', duty: 'Site visit', place: 'Salt Lake', reason: 'client meeting' }, CHECK_SOURCE);
      return res.ok === false && /valid date range/i.test(res.error);
    });
    await checkAsync('creates a Pending request', async () => {
      const res = await svc.createRequest({ empCode: EMP, empName: 'Test Outdoor Emp', from: '2099-05-05', to: '2099-05-07', duty: 'Site visit', place: 'Salt Lake', reason: 'client meeting' }, CHECK_SOURCE);
      if (!res.ok) return false;
      reqId = res.record.id;
      return res.record.status === 'Pending' && res.record.from === '2099-05-05' && res.record.to === '2099-05-07' && res.record.empName === 'Test Outdoor Emp';
    });
    await checkAsync('getRecord reads it back correctly', async () => {
      const rec = await svc.getRecord(reqId);
      return rec && rec.empCode === EMP && rec.duty === 'Site visit' && rec.place === 'Salt Lake' && rec.reason === 'client meeting';
    });
    await checkAsync('a second request for rejection-path testing', async () => {
      const res = await svc.createRequest({ empCode: EMP, empName: 'Test Outdoor Emp', from: '2099-06-01', to: '2099-06-01', duty: 'Vendor visit', place: 'Howrah' }, CHECK_SOURCE);
      rejId = res.record.id;
      return res.ok === true;
    });
    await checkAsync('listForEmployee returns both of this employee\'s requests, newest first', async () => {
      const list = await svc.listForEmployee(EMP);
      return list.length === 2 && list[0].reqOn >= list[1].reqOn;
    });
    await checkAsync('listRecords includes both among the real table\'s contents', async () => {
      const list = await svc.listRecords({ limit: 20000 });
      const ids = list.map((r) => r.id);
      return ids.includes(reqId) && ids.includes(rejId);
    });

    console.log('-'.repeat(70));
    console.log('decideRequest - Approved (with a narrowed range) and Rejected');
    console.log('-'.repeat(70));
    await checkAsync('approves with a narrower approved range + remark + odaId', async () => {
      const res = await svc.decideRequest(reqId, 'Approved', { approvedFrom: '2099-05-06', approvedTo: '2099-05-06', remark: 'only one day actually needed', by: 'hr@test', odaId: 'odaXYZ' });
      if (!res.ok) return false;
      return res.record.status === 'Approved' && res.record.apFrom === '2099-05-06' && res.record.apTo === '2099-05-06' &&
        res.record.remark === 'only one day actually needed' && res.record.by === 'hr@test' && res.record.odaId === 'odaXYZ' && typeof res.record.on === 'number';
    });
    await checkAsync('rejects the second request (no odaId/approved range set)', async () => {
      const res = await svc.decideRequest(rejId, 'Rejected', { by: 'hr@test', remark: 'not needed' });
      if (!res.ok) return false;
      return res.record.status === 'Rejected' && res.record.apFrom === null && res.record.apTo === null && res.record.odaId === null;
    });
    await checkAsync('a request that is already decided cannot be decided again', async () => {
      const res = await svc.decideRequest(reqId, 'Rejected', { by: 'hr@test' });
      return res.ok === false && /already been decided/i.test(res.error);
    });
    await checkAsync('decideRequest on an unknown id returns a clean error, never throws', async () => {
      const res = await svc.decideRequest('no-such-request-xyz', 'Approved', { by: 'hr@test' });
      return res.ok === false && /no longer exists/i.test(res.error);
    });
    await checkAsync('an invalid decision value is refused', async () => {
      const res = await svc.createRequest({ empCode: EMP, empName: 'Test Outdoor Emp', from: '2099-06-02', to: '2099-06-02' }, CHECK_SOURCE);
      const bad = await svc.decideRequest(res.record.id, 'Maybe', { by: 'hr@test' });
      return bad.ok === false && /invalid decision/i.test(bad.error);
    });
  } finally {
    try { await cleanup(); }
    catch (err) { console.error('WARNING: cleanup failed:', describeError(err), '- manually delete check_source=' + CHECK_SOURCE + ' rows from ' + apSqlClient.tableName('outdoor_requests') + '.'); }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) { console.log('FAILURES:'); failures.forEach((f) => console.log(' -', f)); process.exitCode = 1; }
  console.log('='.repeat(70));
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => { console.error('SUITE CRASHED:', describeError(err)); process.exit(1); });
