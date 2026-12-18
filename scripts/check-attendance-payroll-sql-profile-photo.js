// Attendance & Payroll (AttendX ESS) - profile photo REAL SQL suite
// (2026-12, Owner decision #2 of the ESS live polish follow-up).
//
// HARD RULE, enforced structurally below, not just by convention: this
// suite may ONLY ever run against `test_ap_profile_photos` - refuses
// outright (exit 1, before opening any connection) unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_' AND AP_SQL_TEST_MODE=1, same
// pairing apSqlClient.js's own resolveTablePrefix() guard requires,
// re-checked here independently (same convention as every other
// check-attendance-payroll-sql-*.js suite, e.g.
// check-attendance-payroll-sql-device-bindings.js). SKIPS cleanly
// (exit 0) with no real AP_SQL_* credentials configured - never
// fabricates a result. This worktree has no .env/.env.local at all (see
// the worktree's own environment note), so this suite is EXPECTED to
// skip here - it exists ready to run for real once test_ap_ credentials
// are configured (by the Owner or the coordinating session), proving:
//   - scripts/ap-profile-photo-sql-setup.js's CREATE TABLE IF NOT EXISTS
//     is genuinely idempotent (run twice, both succeed, same columns).
//   - a real INSERT/SELECT/UPDATE(upsert)/DELETE round trip through
//     apProfilePhotoSqlService.js against the real table.
//
// Every row this suite writes is tagged by its own fixed, unique
// emp_code values (SQLCHKPHOTO1/2, clearly test-only) and cleaned up at
// both the START (in case a previous run crashed mid-test) and the END
// of this run - never a TRUNCATE.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const EMP_A = 'SQLCHKPHOTO1';
const EMP_B = 'SQLCHKPHOTO2';

async function main() {
  console.log('='.repeat(70));
  console.log('AP profile-photo SQL service - test_ap_profile_photos ONLY');
  console.log('='.repeat(70));

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_".');
    process.exitCode = 1;
    return;
  }
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_profile_photos connection configured (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - skipped, not failed.');
    skip('real test_ap_profile_photos integration checks (no credentials configured)');
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    return;
  }

  let resolvedPrefix;
  try { resolvedPrefix = apSqlClient.resolveTablePrefix(); }
  catch (err) { console.error('REFUSING:', err.message); process.exitCode = 1; return; }
  if (resolvedPrefix !== 'test_ap_') {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not test_ap_.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' - proceeding against ' + apSqlClient.tableName('profile_photos') + '.');

  const pool = apSqlClient.getPool();
  async function cleanup() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('profile_photos') + ' WHERE emp_code IN (:a, :b)', { a: EMP_A, b: EMP_B });
  }

  try {
    console.log('-'.repeat(70));
    console.log('ap-profile-photo-sql-setup.js - idempotent CREATE TABLE IF NOT EXISTS');
    console.log('-'.repeat(70));
    const setupSql = `CREATE TABLE IF NOT EXISTS \`${apSqlClient.tableName('profile_photos')}\` (
      emp_code    VARCHAR(20)  NOT NULL,
      mime        VARCHAR(20)  NOT NULL,
      photo       MEDIUMBLOB   NOT NULL,
      updated_at  DATETIME(3)  NOT NULL,
      updated_by  VARCHAR(190) NOT NULL,
      PRIMARY KEY (emp_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
    await checkAsync('running the setup SQL a FIRST time succeeds', async () => { await pool.query(setupSql); return true; });
    await checkAsync('running the EXACT SAME setup SQL a SECOND time (idempotency) also succeeds, no error', async () => { await pool.query(setupSql); return true; });
    await checkAsync('the table now exists with the expected columns (information_schema check)', async () => {
      const [rows] = await pool.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :t ORDER BY ORDINAL_POSITION',
        { t: apSqlClient.tableName('profile_photos') }
      );
      const cols = rows.map((r) => r.COLUMN_NAME);
      return ['emp_code', 'mime', 'photo', 'updated_at', 'updated_by'].every((c) => cols.includes(c));
    });

    await cleanup();

    console.log('-'.repeat(70));
    console.log('apProfilePhotoSqlService - real INSERT/SELECT/upsert/DELETE round trip');
    console.log('-'.repeat(70));
    const apProfilePhotoSqlService = require('../src/attendancePayroll/sql/apProfilePhotoSqlService');

    await checkAsync('getPhoto for an employee with no photo returns null', async () => {
      const r = await apProfilePhotoSqlService.getPhoto(EMP_A);
      return r === null;
    });
    await checkAsync('hasPhoto for an employee with no photo returns false', async () => {
      return (await apProfilePhotoSqlService.hasPhoto(EMP_A)) === false;
    });

    const photoBytes = Buffer.from('fake-jpeg-bytes-for-sql-test');
    await checkAsync('setPhoto writes a real row, readable back byte-for-byte', async () => {
      await apProfilePhotoSqlService.setPhoto(EMP_A, { mime: 'image/jpeg', buffer: photoBytes, updatedBy: EMP_A });
      const r = await apProfilePhotoSqlService.getPhoto(EMP_A);
      return r && r.mime === 'image/jpeg' && Buffer.compare(r.photo, photoBytes) === 0 && r.updatedBy === EMP_A;
    });
    await checkAsync('hasPhoto now returns true, without needing to read the blob', async () => {
      return (await apProfilePhotoSqlService.hasPhoto(EMP_A)) === true;
    });
    const newerPhotoBytes = Buffer.from('a-different-newer-photo');
    await checkAsync('setPhoto again (same emp_code) UPSERTS - one row, new bytes/mime, not a duplicate', async () => {
      await apProfilePhotoSqlService.setPhoto(EMP_A, { mime: 'image/webp', buffer: newerPhotoBytes, updatedBy: EMP_A });
      const r = await apProfilePhotoSqlService.getPhoto(EMP_A);
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM ' + apSqlClient.tableName('profile_photos') + ' WHERE emp_code = :e', { e: EMP_A });
      return r.mime === 'image/webp' && Buffer.compare(r.photo, newerPhotoBytes) === 0 && rows[0].n === 1;
    });
    await checkAsync('a second, different employee gets their OWN independent row', async () => {
      await apProfilePhotoSqlService.setPhoto(EMP_B, { mime: 'image/jpeg', buffer: Buffer.from('emp-b-photo'), updatedBy: EMP_B });
      const a = await apProfilePhotoSqlService.getPhoto(EMP_A);
      const b = await apProfilePhotoSqlService.getPhoto(EMP_B);
      return Buffer.compare(a.photo, newerPhotoBytes) === 0 && b.photo.toString() === 'emp-b-photo';
    });
    await checkAsync('deletePhoto removes the row; a second delete is a harmless no-op (removed:false)', async () => {
      const r1 = await apProfilePhotoSqlService.deletePhoto(EMP_A, EMP_A);
      const gone = await apProfilePhotoSqlService.getPhoto(EMP_A);
      const r2 = await apProfilePhotoSqlService.deletePhoto(EMP_A, EMP_A);
      return r1.removed === true && gone === null && r2.removed === false;
    });

    await cleanup();
  } catch (err) {
    fail++;
    failures.push('unexpected error: ' + err.message);
    console.log('[FAIL] unexpected error:', err.message);
    try { await cleanup(); } catch (_) { /* best effort */ }
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main().then(() => process.exit(fail ? 1 : 0)).catch((err) => { console.error('Unexpected error:', err); process.exit(1); });
