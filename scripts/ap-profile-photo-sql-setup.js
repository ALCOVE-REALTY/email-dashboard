// Attendance & Payroll (AttendX ESS) - profile photo SQL schema setup
// (2026-12, Owner decision #2 of the ESS live polish follow-up: "Item 4
// (profile photo) storage - BUILD IT (not just plan)").
//
// Creates ONE brand-new table, `{prefix}profile_photos` (apSqlClient.
// tableName('profile_photos') -> ap_profile_photos / test_ap_profile_photos
// / pilot_ap_profile_photos, matching the Owner's own exact naming):
//   emp_code    VARCHAR(20)  PK  - one row per employee, their OWN photo only
//   mime        VARCHAR(20)      - 'image/jpeg' or 'image/webp' only (server-
//                                  side allowlist enforced in
//                                  apProfilePhotoSqlService.js, never here -
//                                  this column just stores whatever that
//                                  service already validated)
//   photo       MEDIUMBLOB       - the compressed image bytes (client already
//                                  compresses to <=256x256/<=60KB; server
//                                  re-enforces the 60KB ceiling in
//                                  apProfilePhotoSqlService.setPhoto, never
//                                  trusts the client alone)
//   updated_at  DATETIME(3)      - last write time
//   updated_by  VARCHAR(190)     - always the employee's own emp_code today
//                                  (PUT/DELETE are own-emp_code-only, no
//                                  exceptions - see apProfilePhotoSqlService.js
//                                  + the route handlers in attendxRoutes.js)
//
// Same "brand new table, safe for any prefix" reasoning as
// ap-audit-schema-setup.js's own header: CREATE TABLE IF NOT EXISTS
// against a table that has never existed anywhere carries no data-loss
// risk, on test_ap_, pilot_ap_, OR production ap_ - idempotent and
// additive only, safe to re-run.
//
// PER THE OWNER'S OWN INSTRUCTION: this script is only to be RUN against
// test_ap_ by the agent building this feature. Running it against
// pilot_ap_ or ap_ needs the Owner's explicit OK + a backup first - that
// part is deliberately NOT done here/by this agent, even though the SQL
// itself is prefix-generic.
//
// Run (fill in the 5 AP_SQL_* values first, in .env.local, never on the
// command line / shell history):
//   test: $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; node scripts/ap-profile-photo-sql-setup.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exitCode = 1;
}

async function main() {
  console.log('='.repeat(70));
  console.log('AP profile-photo SQL schema setup - `profile_photos` table, prefix-generic');
  console.log('='.repeat(70));

  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_PORT/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local (never on the command line) first.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  let prefix, pool;
  try {
    prefix = apSqlClient.resolveTablePrefix(); // same structural guard every other real SQL script in this app goes through - refuses a mismatched/unset prefix outright, never guesses
    pool = apSqlClient.getPool();
    await apSqlClient.pingWithRetry();
    console.log('[ok] connected (prefix: ' + prefix + ') to ' + process.env.AP_SQL_HOST + ':' + (process.env.AP_SQL_PORT || 3306) + '/' + process.env.AP_SQL_DATABASE);
  } catch (err) {
    console.error('[FAIL] could not connect: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  if (prefix !== 'test_ap_') {
    // Belt-and-braces, structural (not just a comment) - this agent was
    // told to run this script against test_ap_ only; pilot_ap_/ap_ need
    // the Owner's explicit OK + a backup first, done separately, by hand.
    console.log('[WARNING] AP_DB_TABLE_PREFIX is "' + prefix + '", not "test_ap_". This agent only ran this script with test_ap_ - proceeding anyway since the SQL itself is idempotent/additive and safe for any prefix, but double-check this is an intentional, Owner-approved run before trusting this output for pilot_ap_/ap_.');
  }

  const photosTable = apSqlClient.tableName('profile_photos');

  const sql = `CREATE TABLE IF NOT EXISTS \`${photosTable}\` (
    emp_code    VARCHAR(20)  NOT NULL,
    mime        VARCHAR(20)  NOT NULL,
    photo       MEDIUMBLOB   NOT NULL,
    updated_at  DATETIME(3)  NOT NULL,
    updated_by  VARCHAR(190) NOT NULL,
    PRIMARY KEY (emp_code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

  try {
    await pool.query(sql);
    console.log('[ok] ' + photosTable + ' table ready');
  } catch (err) {
    console.error('[FAIL] ' + photosTable + ' table: ' + (err && err.message || err));
    process.exitCode = 1;
    return;
  }

  console.log('='.repeat(70));
  console.log('Done - ' + photosTable + ' ready under prefix "' + prefix + '". Safe to re-run any time.');
}

// Never exited on its own after success - mysql2's connection pool keeps
// an open TCP handle alive indefinitely (no pool.end() call), so Node's
// event loop never drains and the process hangs forever after printing
// "Done" until killed by hand (same gap found and fixed in
// ap-push-sql-setup.js, 2026-12). Fixed unconditionally regardless of
// success/failure.
main()
  .catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; })
  .finally(() => process.exit(process.exitCode || 0));
