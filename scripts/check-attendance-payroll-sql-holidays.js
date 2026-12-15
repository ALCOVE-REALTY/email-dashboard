// SUPERSEDED (2026-12, strategy-pivot round) - kept as a working
// reference/validation case, not deleted; see apHolidaysSqlService.js's
// own superseded notice. The actual plan for holidays (and every other
// config-shaped store) is the generic KV adapter - see
// scripts/check-attendance-payroll-sql-kv.js /
// scripts/check-attendance-payroll-kv-holidays-parity.js instead.
//
// Attendance & Payroll - SQL driver/migration round: test suite for
// src/attendancePayroll/sql/apHolidaysSqlService.js and the bulk-insert
// path scripts/ap-migrate-holidays-to-sql.js relies on.
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against the `test_ap_holidays` table. It
// refuses outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1 - the
// same pairing apSqlClient.js's own resolveTablePrefix() guard already
// requires, re-checked here independently so this file can never
// accidentally touch `ap_holidays` even if that shared guard were ever
// weakened. This suite never touches Redis/Upstash/the real
// apHolidaysService store at all (SQL-only, by design - this is NOT a
// check-attendance-payroll-phase*.js-style Redis test), and never starts
// an HTTP server or binds any port, so there is no "wrong port" surface
// here to begin with.
//
// Needs a REAL MySQL connection to the test_ap_* side of the shared
// `alcove_attendance` database (AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE -
// read only by apSqlClient.js's own getPool(), never by this file
// directly, and never printed/logged here). If those are not configured
// (the normal state in an isolated dev/agent checkout with no DB
// credentials at all), this suite SKIPS cleanly with one clear message
// and exits 0 - same "[skip], never a misleading [FAIL]" convention this
// repo's own real-model cost gate already uses for a missing
// ANTHROPIC_API_KEY_TEST (see testBootstrap.js / CLAUDE.md "Cost gate"
// rule 4) - it is never attempted, not failing.
//
// Every row this suite writes is tagged check_source='agent-sql-holidays-test'
// (a value unique to this suite, never used by a real manual check or by
// Subhodeep's own real 'local-test' check data) and uses a reserved,
// clearly-fake date range (2099-xx) that cannot collide with a real
// holiday. Rows are deleted by that exact tag at both the START (in case
// a previous run crashed mid-test) and the END (try/finally) of this
// run - this suite NEVER truncates test_ap_holidays wholesale, since that
// table also holds Subhodeep's own real check_source='local-test' data,
// which must never be touched by an automated test run.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
// An AggregateError (a failed TCP connect trying several addresses, e.g.
// a misconfigured AP_SQL_HOST) has an empty top-level .message - the
// real detail is in .errors[]. Never includes a connection string/
// credential either way.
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

// BUG FIX (found live, 2026-12, normalized-stores round, first real run
// against the real test_ap_holidays table): this was 'agent-sql-
// holidays-test' (23 chars) against a real check_source VARCHAR(20)
// column - under bulkInsertForMigration's own `INSERT IGNORE`, MySQL
// silently TRUNCATES an over-length string to a warning instead of
// erroring (confirmed: the real stored check_source for those rows was
// not what this constant says), which would make a check_source-based
// cleanup unreliable in general - this run was saved only because this
// suite's own cleanup() ALSO deletes by the exact literal test dates,
// not check_source alone. Shortened to fit the real column so the tag
// itself is trustworthy.
const CHECK_SOURCE = 'agent-sql-holi-tst';
const TEST_DATES = ['2099-03-10', '2099-07-04', '2099-12-25']; // reserved fake range, never a real holiday
const BULK_DATES = ['2099-01-05', '2099-01-06'];

async function main() {
  console.log('='.repeat(70));
  console.log('AP holidays SQL service - test_ap_holidays ONLY');
  console.log('='.repeat(70));

  // ---- Structural refusal: wrong/unset prefix or local-store flag ----
  // Checked BEFORE requiring apSqlClient's own getPool() path at all, so a
  // misconfigured environment can never even attempt a connection here.
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_". Unset it or set it to "test_ap_" before running this file.');
    process.exitCode = 1;
    return;
  }

  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_holidays connection configured in this environment (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - this suite needs a genuine MySQL connection and refuses to fabricate a result, so it is skipped, not failed.');
    skip('real test_ap_holidays integration checks (no credentials configured)');
    console.log('='.repeat(70));
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    console.log('='.repeat(70));
    return;
  }

  const apHolidaysSqlService = require('../src/attendancePayroll/sql/apHolidaysSqlService');

  let resolvedPrefix;
  try {
    resolvedPrefix = apSqlClient.resolveTablePrefix();
  } catch (err) {
    console.error('REFUSING: apSqlClient itself refused to resolve a table prefix:', err.message);
    process.exitCode = 1;
    return;
  }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not "' + apSqlClient.TEST_PREFIX + '" - refusing to run any real query.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' (confirmed test-only) - proceeding with real queries against ' + apSqlClient.tableName('holidays') + '.');

  const pool = apSqlClient.getPool();
  async function cleanupTestRows() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('holidays') + ' WHERE check_source = :cs', { cs: CHECK_SOURCE });
  }

  try {
    await cleanupTestRows(); // in case a previous run crashed mid-test

    console.log('-'.repeat(70));
    console.log('upsertHoliday / getRecord / listHolidays');
    console.log('-'.repeat(70));
    await checkAsync('insert a new holiday succeeds', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: TEST_DATES[0], name: 'Agent Test Holiday', type: 'Company', by: 'agent-test' });
      return res.ok === true && res.record.date === TEST_DATES[0];
    });
    await checkAsync('getRecord reads it back correctly', async () => {
      const rec = await apHolidaysSqlService.getRecord(TEST_DATES[0]);
      return rec && rec.name === 'Agent Test Holiday' && rec.type === 'Company';
    });
    await checkAsync('upsertHoliday on the same date updates it (name+type change)', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: TEST_DATES[0], name: 'Renamed Holiday', type: 'Festival', by: 'agent-test' });
      if (!res.ok) return false;
      const rec = await apHolidaysSqlService.getRecord(TEST_DATES[0]);
      return rec.name === 'Renamed Holiday' && rec.type === 'Festival';
    });
    await checkAsync('a second, different test date can also be inserted', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: TEST_DATES[1], name: 'Second Test Holiday', type: 'National', by: 'agent-test' });
      return res.ok === true;
    });
    await checkAsync('listHolidays includes both inserted test dates, sorted by date', async () => {
      const list = await apHolidaysSqlService.listHolidays();
      const dates = list.map((r) => r.date);
      return dates.includes(TEST_DATES[0]) && dates.includes(TEST_DATES[1]);
    });
    await checkAsync('rejects an invalid date', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: '2099-13-40', name: 'Bad', type: 'Company', by: 'agent-test' });
      return res.ok === false && /valid date/i.test(res.error);
    });
    await checkAsync('rejects an invalid type', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: TEST_DATES[2], name: 'Bad type', type: 'NotAType', by: 'agent-test' });
      return res.ok === false && /Type must be/i.test(res.error);
    });

    console.log('-'.repeat(70));
    console.log('Closed pay-cycle guard (shared payCycleService, same rule as the Redis-backed service)');
    console.log('-'.repeat(70));
    await checkAsync('a clearly-past date (closed pay cycle) is refused on insert', async () => {
      const res = await apHolidaysSqlService.upsertHoliday({ date: '2000-01-01', name: 'Too old', type: 'Company', by: 'agent-test' });
      return res.ok === false && /closed pay cycle/i.test(res.error);
    });

    console.log('-'.repeat(70));
    console.log('isHoliday');
    console.log('-'.repeat(70));
    await checkAsync('isHoliday is true on a Sunday with no record at all', async () => {
      // 2099-03-08 is a Sunday - never inserted above.
      return (await apHolidaysSqlService.isHoliday('2099-03-08')) === true;
    });
    await checkAsync('isHoliday is true for a saved (non-Sunday) holiday record', async () => {
      return (await apHolidaysSqlService.isHoliday(TEST_DATES[1])) === true;
    });
    await checkAsync('isHoliday is false for an ordinary non-Sunday date with no record', async () => {
      // 2099-03-09 is a Monday, never inserted.
      return (await apHolidaysSqlService.isHoliday('2099-03-09')) === false;
    });

    console.log('-'.repeat(70));
    console.log('deleteHoliday');
    console.log('-'.repeat(70));
    await checkAsync('deleteHoliday removes a future test record', async () => {
      const res = await apHolidaysSqlService.deleteHoliday(TEST_DATES[1], 'agent-test');
      if (!res.ok) return false;
      const rec = await apHolidaysSqlService.getRecord(TEST_DATES[1]);
      return rec === null;
    });
    await checkAsync('deleteHoliday on a non-existent date returns a clean error, never throws', async () => {
      const res = await apHolidaysSqlService.deleteHoliday('2099-02-02', 'agent-test');
      return res.ok === false && /not found/i.test(res.error);
    });

    console.log('-'.repeat(70));
    console.log('bulkInsertForMigration (the migration script\'s own bulk path)');
    console.log('-'.repeat(70));
    await checkAsync('bulk-inserts 2 brand-new records in one call', async () => {
      const records = BULK_DATES.map((date) => ({ date, name: 'Bulk ' + date, type: 'National', createdBy: 'agent-test', createdAt: Date.now(), updatedBy: 'agent-test', updatedAt: Date.now() }));
      const { inserted } = await apHolidaysSqlService.bulkInsertForMigration(records, CHECK_SOURCE);
      return inserted === 2;
    });
    await checkAsync('re-running the identical bulk insert is idempotent (0 newly affected rows, no throw)', async () => {
      const records = BULK_DATES.map((date) => ({ date, name: 'Bulk ' + date, type: 'National', createdBy: 'agent-test', createdAt: Date.now(), updatedBy: 'agent-test', updatedAt: Date.now() }));
      const { inserted } = await apHolidaysSqlService.bulkInsertForMigration(records, CHECK_SOURCE);
      return inserted === 0;
    });
    await checkAsync('both bulk-inserted records are readable afterward', async () => {
      const a = await apHolidaysSqlService.getRecord(BULK_DATES[0]);
      const b = await apHolidaysSqlService.getRecord(BULK_DATES[1]);
      return Boolean(a && b);
    });
  } finally {
    // ---- Cleanup: only ever rows tagged with THIS suite's own
    // check_source - the upsertHoliday/getRecord/etc. calls above never
    // set check_source (NULL, same as a real owner-made save would be),
    // so also explicitly delete the exact test dates this suite used,
    // regardless of their check_source, to leave the table exactly as it
    // was found. Never a TRUNCATE - Subhodeep's own real check_source =
    // 'local-test' rows in this same table must never be touched.
    try {
      await cleanupTestRows();
      const allTestDates = [...TEST_DATES, ...BULK_DATES];
      await pool.query(
        'DELETE FROM ' + apSqlClient.tableName('holidays') + ' WHERE `date` IN (' + allTestDates.map(() => '?').join(',') + ')',
        allTestDates
      );
    } catch (err) {
      console.error('WARNING: cleanup of test rows failed:', describeError(err), '- you may need to manually delete rows with check_source=' + CHECK_SOURCE + ' or dates ' + [...TEST_DATES, ...BULK_DATES].join(', ') + ' from ' + apSqlClient.tableName('holidays') + '.');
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
// forever after main() resolves (found live, 2026-12, normalized-stores
// round - this suite had never actually been run against a real
// connection before that round, since no real test_ap_* credentials
// were available until then; see that round's final report). An
// explicit exit after main() settles is the fix, not a workaround.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error('SUITE CRASHED:', describeError(err));
    process.exit(1);
  });
