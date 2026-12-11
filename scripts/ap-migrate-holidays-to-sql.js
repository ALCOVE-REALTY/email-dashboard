// SUPERSEDED (2026-12, strategy-pivot round) - the approved plan is now
// a generic KV adapter (src/attendancePayroll/sql/apKvSqlClient.js), and
// holidays rides through it via apStore.js with no bespoke table of its
// own. This script is kept (not deleted) as a working reference for a
// per-store Redis->SQL migration shape, but is not the path holidays
// will actually take - see apHolidaysSqlService.js's own superseded
// notice and this round's final report.
//
// Attendance & Payroll - ONE-TIME migration: copies every real holiday
// record from the Redis-backed ap_holidays store
// (src/attendancePayroll/apHolidaysService.js) into the SQL
// ap_holidays/test_ap_holidays table (src/attendancePayroll/sql/
// apHolidaysSqlService.js, via apSqlClient.js) - the FIRST reference
// migration for the SQL driver/migration round. See
// docs/attendance-payroll/ROADMAP.md's "SQL driver" section for the
// overall plan this is one small, explicitly-scoped piece of.
//
// Additive, verified, never destructive, idempotent, logged - same
// safety properties as src/aiAssistant/migrationHelper.js's
// runAdditiveMigration (CLAUDE.md "Owner data safety" hard rules), but
// this is a Redis -> SQL move (a different store TYPE, not a same-store
// key rename), so it is its own small script rather than a call into
// that Redis-to-Redis helper: copy every record -> verify the copy ->
// ONLY THEN TTL (never delete) the old Redis keys, 30 days
// (migrationHelper.GRACE_PERIOD_SECONDS, reused for consistency), exactly
// as every other migration in this app does.
//
// Which store this script's SOURCE side (Redis) and TARGET side (SQL)
// actually point at is controlled entirely by env, the SAME way every
// other script in this app decides real-vs-test (never a separate flag
// of its own):
//   AP_LOCAL_STORE=1       - source reads from the local file-backed fake
//                             store (src/attendancePayroll/apStore.js),
//                             never real Upstash. Required by
//                             apSqlClient.js's own guard whenever
//                             AP_DB_TABLE_PREFIX=test_ap_.
//   AP_DB_TABLE_PREFIX     - test_ap_ (local/test) or ap_ (production) -
//                             resolved+guarded by apSqlClient.resolveTablePrefix()
//                             itself; this script never hand-builds a
//                             table name or second-guesses that guard.
//   AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE - the real MySQL connection,
//                             read by apSqlClient.js's own getPool() -
//                             never read or logged directly by this file.
//
// Usage:
//   node scripts/ap-migrate-holidays-to-sql.js --dry-run
//     Lists what WOULD happen (reads only) - writes nothing to SQL,
//     touches no Redis TTL. Safe against either prefix.
//   node scripts/ap-migrate-holidays-to-sql.js
//     Actually copies + verifies + TTLs the old Redis keys. Against
//     AP_DB_TABLE_PREFIX=test_ap_ this just runs (that combination
//     already requires AP_LOCAL_STORE=1, i.e. the local throwaway store -
//     never real production data). Against AP_DB_TABLE_PREFIX=ap_
//     (production) this REFUSES unless BOTH of the following are given,
//     on top of apSqlClient's own guard - an extra, louder, explicit
//     confirmation specific to this one script, never implied by the env
//     alone:
//       --confirm-production
//       AP_MIGRATE_PRODUCTION_CONFIRM=yes-migrate-production-holidays
//
// Idempotent: a date already present in the SQL table is left exactly as
// it is (never re-inserted, never overwritten, never throws) - safe to
// re-run after a partial failure or just to re-verify.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
const apHolidaysSqlService = require('../src/attendancePayroll/sql/apHolidaysSqlService');
const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
const apStore = require('../src/attendancePayroll/apStore');
const { GRACE_PERIOD_SECONDS } = require('../src/aiAssistant/migrationHelper');

const DRY_RUN = process.argv.includes('--dry-run');
const CONFIRM_PRODUCTION_FLAG = process.argv.includes('--confirm-production');
const PRODUCTION_CONFIRM_ENV_VALUE = 'yes-migrate-production-holidays';

// These two constants MUST match src/attendancePayroll/apHolidaysService.js's
// own private PREFIX/DATES_KEY exactly - that file is a pre-existing
// shared file this round deliberately does not edit (see this round's
// final report), so it has no exported way to hand these back to a
// caller. Verified by reading that file directly as of this script's own
// commit; if apHolidaysService.js's own key naming ever changes, this
// script's TTL step (only) would silently miss the real keys - everything
// else in this script (the actual copy+verify) goes through
// apHolidaysService's own public listHolidays()/getRecord(), which has no
// such coupling.
const REDIS_HOLIDAY_KEY_PREFIX = 'ap-holiday:';
const REDIS_HOLIDAY_DATES_SET = 'ap-holiday-dates';

function log(...args) { console.log(...args); }

// A failed TCP connect (wrong host/port, nothing listening, DNS miss) can
// surface as a Node AggregateError whose own top-level .message is an
// empty string - the real detail lives in .errors[]. Never includes a
// connection string/credential (those never appear in a mysql2 connect
// error's message/code to begin with - only host/port/error-code do).
function describeError(err) {
  if (err && err.name === 'AggregateError' && Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => (e && (e.code || e.message)) || String(e)).join('; ');
  }
  return (err && (err.code ? err.code + ' - ' : '') + (err.message || String(err))) || 'unknown error';
}

async function main() {
  let prefix;
  try {
    prefix = apSqlClient.resolveTablePrefix();
  } catch (err) {
    log('REFUSING: ' + err.message);
    process.exitCode = 1;
    return;
  }
  const isProduction = prefix === apSqlClient.PRODUCTION_PREFIX;

  log('='.repeat(70));
  log('AP holidays migration: Redis (ap_holidays) -> SQL (' + prefix + 'holidays)');
  log(DRY_RUN ? 'MODE: DRY RUN - read-only, nothing will be written anywhere.' : 'MODE: LIVE RUN - will write to SQL and then TTL the old Redis keys.');
  log('Target context: ' + (isProduction ? 'PRODUCTION (ap_)' : 'local/test (test_ap_)'));
  log('='.repeat(70));

  if (isProduction) {
    const envOk = process.env.AP_MIGRATE_PRODUCTION_CONFIRM === PRODUCTION_CONFIRM_ENV_VALUE;
    if (!CONFIRM_PRODUCTION_FLAG || !envOk) {
      log('REFUSING to run against PRODUCTION (AP_DB_TABLE_PREFIX=ap_) without explicit confirmation.');
      log('This would read the REAL production Upstash ap_holidays store' + (DRY_RUN ? ' (read-only, dry-run would write nothing either way)' : ' and write to the REAL production SQL ap_holidays table') + '.');
      log('To proceed, re-run with BOTH:');
      log('  --confirm-production');
      log('  AP_MIGRATE_PRODUCTION_CONFIRM=' + PRODUCTION_CONFIRM_ENV_VALUE);
      process.exitCode = 1;
      return;
    }
    log('Production confirmation given explicitly (--confirm-production + AP_MIGRATE_PRODUCTION_CONFIRM) - proceeding.');
  }

  // ---- 1. Read every record from the source (Redis-backed ap_holidays) ----
  const sourceList = await apHolidaysService.listHolidays();
  log('Source (Redis ap_holidays): ' + sourceList.length + ' record(s).');
  if (!sourceList.length) {
    log('Nothing to migrate - source is empty. Exiting cleanly.');
    return;
  }

  // ---- 2. See what's already in SQL (idempotency check) ----
  const alreadyInSql = await apHolidaysSqlService.listHolidays();
  const alreadyDates = new Set(alreadyInSql.map((r) => r.date));
  const toInsert = sourceList.filter((r) => !alreadyDates.has(r.date));
  const alreadyCount = sourceList.length - toInsert.length;

  log('Already present in SQL: ' + alreadyCount + ' record(s) - will be left untouched.');
  log('New to SQL: ' + toInsert.length + ' record(s).');
  for (const r of sourceList) {
    const already = alreadyDates.has(r.date);
    let tag;
    if (already) tag = '[skip, already in SQL]';
    else tag = DRY_RUN ? '[would insert]' : '[inserting]';
    log(tag + ' ' + r.date + ' - ' + r.name + ' (' + r.type + ')');
  }

  if (DRY_RUN) {
    log('='.repeat(70));
    log('Dry run complete - nothing was written to SQL, no Redis TTL was set.');
    log('Re-run without --dry-run (plus the production confirmation above, if applicable) to actually migrate.');
    return;
  }

  if (!toInsert.length) {
    log('Nothing new to insert (every source record already exists in SQL) - skipping the insert step.');
  } else {
    // ---- 3. Write the new records to SQL (one transaction, INSERT IGNORE for belt-and-braces idempotency) ----
    const checkSource = isProduction ? null : 'local-test';
    const { inserted } = await apHolidaysSqlService.bulkInsertForMigration(toInsert, checkSource);
    log('SQL insert: ' + inserted + ' row(s) actually inserted (INSERT IGNORE - a date already present at the DB level, even if missed by the pre-check above, is silently skipped, never double-inserted or thrown on).');
  }

  // ---- 4. Verify: re-read both sides, compare counts + sample records ----
  const verifySqlList = await apHolidaysSqlService.listHolidays();
  const verifySqlByDate = new Map(verifySqlList.map((r) => [r.date, r]));
  const missing = sourceList.filter((r) => !verifySqlByDate.has(r.date));
  if (missing.length) {
    log('VERIFICATION FAILED: ' + missing.length + ' source record(s) are missing from SQL after the insert: ' + missing.map((r) => r.date).join(', '));
    log('Refusing to TTL any Redis key - the old data is the only confirmed-complete copy right now.');
    process.exitCode = 1;
    return;
  }
  const sampleSize = Math.min(5, sourceList.length);
  const sampleIndexes = new Set([0, sourceList.length - 1]);
  while (sampleIndexes.size < sampleSize) sampleIndexes.add(Math.floor(Math.random() * sourceList.length));
  let sampleOk = true;
  for (const idx of sampleIndexes) {
    const src = sourceList[idx];
    const sql = verifySqlByDate.get(src.date);
    const matches = sql && sql.name === src.name && sql.type === src.type;
    log((matches ? '[ok] ' : '[MISMATCH] ') + 'sample verify ' + src.date + ' - source(' + src.name + ', ' + src.type + ') vs sql(' + (sql ? sql.name + ', ' + sql.type : 'MISSING') + ')');
    if (!matches) sampleOk = false;
  }
  if (!sampleOk) {
    log('VERIFICATION FAILED: at least one sampled record does not match between Redis and SQL.');
    log('Refusing to TTL any Redis key.');
    process.exitCode = 1;
    return;
  }
  log('Verification passed: all ' + sourceList.length + ' source record(s) are present and correct in SQL (count + sampled field check).');

  // ---- 5. Only now: TTL (never delete) the old Redis keys, 30-day grace period ----
  const redis = apStore.getClient();
  if (!redis) {
    log('WARNING: could not get a Redis client to TTL the old keys (store unavailable) - the SQL copy is still verified and complete; re-run this script later once the store is reachable to set the grace-period TTL.');
    return;
  }
  for (const r of sourceList) {
    await redis.expire(REDIS_HOLIDAY_KEY_PREFIX + r.date, GRACE_PERIOD_SECONDS);
  }
  await redis.expire(REDIS_HOLIDAY_DATES_SET, GRACE_PERIOD_SECONDS);
  log('Old Redis keys TTL\'d to ' + GRACE_PERIOD_SECONDS + 's (30 days) - NOT deleted. Re-running this script later refreshes the TTL back to a full 30 days rather than counting down further; that is expected, not a bug (the grace period exists so the old data is never gone immediately, not as a strict one-shot clock).');
  log('='.repeat(70));
  log('Migration complete.');
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', describeError(err));
  process.exitCode = 1;
});
