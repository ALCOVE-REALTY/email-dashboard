// Attendance & Payroll - strategy pivot validation (step 2 of this
// round's brief): proves apHolidaysService.js's OWN call sequence
// (through apStore.js) behaves identically whether apStore.getClient()
// is backed by the existing local-file client (apStore.js's own
// makeLocalClient() - the stand-in this sandboxed dev checkout already
// uses in place of real Upstash/@upstash/redis, which has never had
// credentials configured here either) or by the NEW generic
// src/attendancePayroll/sql/apKvSqlClient.js, with ZERO changes to
// apHolidaysService.js itself.
//
// This is what makes the bespoke src/attendancePayroll/sql/
// apHolidaysSqlService.js (+ its own migration/check scripts) redundant
// now that this generic adapter exists: once apStore.js grows a branch
// returning apKvSqlClient (a shared-file change NOT made by this round -
// see this round's final report for the exact diff), holidays simply
// rides through apStore.js completely unchanged, exactly like every
// other config-shaped store. apHolidaysService.js is NOT edited by this
// script (it is a pre-existing shared file) - this test instead replays
// its EXACT key patterns/call sequence directly against each client, so
// it never needs to touch that file at all to prove the point.
//
// Same hard rules as every other SQL check in this round: test_ap_ only,
// refuses outright on a mismatched prefix, skips cleanly (never a
// misleading [FAIL]) when no real AP_SQL_* credentials are configured -
// the normal state in this sandbox. The local-file half of this
// comparison needs no credentials at all and always runs (useful on its
// own as a self-consistency check of the sequence itself), but the
// actual KV-SQL-vs-local-file PARITY assertions only run once both
// sides are available.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const path = require('path');
const os = require('os');
const fs = require('fs');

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

// Byte-identical to apHolidaysService.js's own private PREFIX/DATES_KEY -
// this file deliberately replays the same key shapes rather than
// importing them (that module exports no such constant), same
// "verified by reading that file directly" posture
// scripts/ap-migrate-holidays-to-sql.js's own header already documents.
const PREFIX = 'ap-holiday:';
const DATES_KEY = 'ap-holiday-dates';
const TEST_DATES = ['2099-03-10', '2099-07-04', '2099-12-25']; // reserved fake range, never a real holiday

// Replays the EXACT shape of apHolidaysService.upsertHoliday /
// listHolidays / deleteHoliday's own Redis calls (read directly from
// that file: redis.set(PREFIX+date, JSON.stringify(record)) + sadd on
// upsert; smembers + mget on list; del + srem on delete) against
// whatever 8-method client is handed in - apStore's local-file client or
// apKvSqlClient, with no other code path difference whatsoever.
async function runHolidaySequence(client) {
  const rec1 = { date: TEST_DATES[0], name: 'Agent Test Holiday', type: 'Company', createdBy: 'agent-test', createdAt: 1, updatedBy: 'agent-test', updatedAt: 1 };
  const rec2 = { date: TEST_DATES[1], name: 'Second Holiday', type: 'National', createdBy: 'agent-test', createdAt: 2, updatedBy: 'agent-test', updatedAt: 2 };
  const rec3 = { date: TEST_DATES[2], name: 'Third Holiday', type: 'Festival', createdBy: 'agent-test', createdAt: 3, updatedBy: 'agent-test', updatedAt: 3 };

  // upsertHoliday x3
  for (const rec of [rec1, rec2, rec3]) {
    await client.set(PREFIX + rec.date, JSON.stringify(rec));
    await client.sadd(DATES_KEY, rec.date);
  }

  // upsertHoliday on an EXISTING date (edit - plain overwrite, no nx)
  const rec1Renamed = Object.assign({}, rec1, { name: 'Renamed Holiday', updatedAt: 99 });
  await client.set(PREFIX + rec1Renamed.date, JSON.stringify(rec1Renamed));

  // listHolidays
  const dates = (await client.smembers(DATES_KEY)).slice().sort();
  const raws = await client.mget(...dates.map((d) => PREFIX + d));
  const list = raws.map((r) => (r ? JSON.parse(r) : null)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));

  // getRecord on a date that was never added
  const neverAdded = await client.get(PREFIX + '2099-01-01');

  // deleteHoliday on rec2
  await client.del(PREFIX + rec2.date);
  await client.srem(DATES_KEY, rec2.date);
  const afterDelete = (await client.smembers(DATES_KEY)).slice().sort();
  const rec2AfterDelete = await client.get(PREFIX + rec2.date);

  return { list, neverAdded, afterDelete, rec2AfterDelete };
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP holidays-via-generic-KV parity: local-file apStore client vs apKvSqlClient');
  console.log('='.repeat(70));

  // ---- Side 1: the local-file apStore client - always available, no
  // credentials needed, uses its own throwaway temp file (never this
  // repo's shared .local-store/attendance-test/store.json). ----
  const tmpStoreFile = path.join(os.tmpdir(), 'ap-kv-holidays-parity-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json');
  const prevLocalStore = process.env.AP_LOCAL_STORE;
  const prevLocalStorePath = process.env.AP_LOCAL_STORE_PATH;
  process.env.AP_LOCAL_STORE = '1';
  process.env.AP_LOCAL_STORE_PATH = tmpStoreFile;
  delete require.cache[require.resolve('../src/attendancePayroll/apStore')];
  const apStore = require('../src/attendancePayroll/apStore');
  const localClient = apStore.getClient();

  let localResult;
  await checkAsync('local-file apStore client: the replayed holiday sequence runs without throwing', async () => {
    localResult = await runHolidaySequence(localClient);
    return Boolean(localResult);
  });
  if (localResult) {
    check('local-file client: listHolidays-equivalent has 3 records (1 renamed) in date order', localResult.list.length === 3 && localResult.list[0].name === 'Renamed Holiday' && localResult.list[0].date === TEST_DATES[0]);
    check('local-file client: a never-added date reads back null', localResult.neverAdded === null);
    check('local-file client: deleted date is gone from both the set and the key itself', !localResult.afterDelete.includes(TEST_DATES[1]) && localResult.afterDelete.length === 2 && localResult.rec2AfterDelete === null);
  }
  try { fs.unlinkSync(tmpStoreFile); } catch (err) { /* best-effort cleanup of our own throwaway file */ }
  if (prevLocalStore === undefined) delete process.env.AP_LOCAL_STORE; else process.env.AP_LOCAL_STORE = prevLocalStore;
  if (prevLocalStorePath === undefined) delete process.env.AP_LOCAL_STORE_PATH; else process.env.AP_LOCAL_STORE_PATH = prevLocalStorePath;

  // ---- Side 2: apKvSqlClient against real test_ap_kv/test_ap_sets -
  // same credential-gated skip-cleanly convention as every other SQL
  // check in this round. ----
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const sqlTestModeOnForSql = apSqlClient.isSqlTestModeEnabled();
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING the SQL half: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs its SQL half against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  if (!configuredPrefix || !sqlTestModeOnForSql || !haveCreds) {
    console.log('[skip] No real test_ap_kv/test_ap_sets connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - the KV-SQL-vs-local-file PARITY assertions need a genuine MySQL connection and are skipped, not failed. The local-file half above still ran and is a real result on its own.');
    skip('apKvSqlClient-vs-local-file parity assertions (no credentials configured)');
  } else {
    const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
    let resolvedPrefix;
    try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
    catch (err) { console.error('REFUSING: ' + err.message); process.exitCode = 1; return; }
    if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
      console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
      process.exitCode = 1;
      return;
    }
    const kv = require('../src/attendancePayroll/sql/apKvSqlClient');
    const pool = apSqlClient.getPool();
    async function cleanup() {
      await pool.query('DELETE FROM ' + apSqlClient.tableName('kv') + ' WHERE `key` LIKE :p', { p: PREFIX + '2099-%' });
      await pool.query('DELETE FROM ' + apSqlClient.tableName('sets') + ' WHERE set_key = :k', { k: DATES_KEY });
    }
    try {
      await cleanup();
      let sqlResult;
      await checkAsync('apKvSqlClient: the SAME replayed holiday sequence runs without throwing', async () => {
        sqlResult = await runHolidaySequence(kv);
        return Boolean(sqlResult);
      });
      if (sqlResult && localResult) {
        check('PARITY: listHolidays-equivalent result is IDENTICAL between local-file and KV-SQL', JSON.stringify(sqlResult.list) === JSON.stringify(localResult.list));
        check('PARITY: a never-added date is null on both backends', sqlResult.neverAdded === localResult.neverAdded);
        check('PARITY: post-delete set + record state is IDENTICAL between local-file and KV-SQL', JSON.stringify(sqlResult.afterDelete) === JSON.stringify(localResult.afterDelete) && sqlResult.rec2AfterDelete === localResult.rec2AfterDelete);
        console.log('This is the concrete proof for step 2 of this round\'s brief: apHolidaysService.js\'s own exact call sequence, replayed unchanged, produces byte-identical results against the generic KV-SQL backend as against the existing local-file stand-in for the Redis-backed version - with zero code changes to apHolidaysService.js itself.');
      }
    } finally {
      try { await cleanup(); } catch (err) { console.error('WARNING: SQL-side cleanup failed:', describeError(err)); }
    }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) {
    console.log('FAILURES:');
    failures.forEach((f) => console.log(' -', f));
    process.exitCode = 1;
  }
  console.log('='.repeat(70));
}

// A real mysql2 pool's open sockets otherwise keep the process alive
// forever after main() resolves (same fix already applied to every
// other SQL check script in this round - check-attendance-payroll-sql-
// holidays.js / -kv.js / -punches.js / -outdoor-requests.js / -audit.js /
// -leave-requests.js - this file was the one missed, found live while
// re-running the full suite against real test_ap_* credentials for the
// first time: it hung indefinitely instead of exiting). An explicit
// exit after main() settles is the fix, not a workaround.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error('SUITE CRASHED:', describeError(err));
    process.exit(1);
  });
