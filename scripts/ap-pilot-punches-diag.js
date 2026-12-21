// Attendance & Payroll - pilot punches READ-ONLY diagnosis (2026-12-21).
//
// Question this answers: the Owner checked in on the LIVE site
// (installed PWA, AR000356) and pilot_ap_punches showed 0 rows. Where did the
// punch go? This script ONLY runs SELECTs - no INSERT/UPDATE/DELETE/DDL
// exists anywhere in this file. It never prints a credential, a token, or
// any KV VALUE (only key NAMES that contain "punch" and their timestamps).
//
// Same guards/pattern as ap-pilot-sql-connectivity-check.js: requires
// AP_PILOT_MODE=1 + AP_DB_TABLE_PREFIX=pilot_ap_ + the 5 AP_SQL_* values from
// .env.local (never on the command line), refuses AP_LOCAL_STORE=1.
//
// Run:  $env:AP_PILOT_MODE='1'; $env:AP_DB_TABLE_PREFIX='pilot_ap_'; node scripts/ap-pilot-punches-diag.js [EMP_CODE]
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

function fail(msg) { console.error('REFUSING: ' + msg); process.exitCode = 1; }

async function main() {
  const empCode = String(process.argv[2] || 'AR000356').trim();
  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  if (process.env.AP_LOCAL_STORE === '1') return fail('AP_LOCAL_STORE=1 is set - unset it.');
  if (process.env.AP_PILOT_MODE !== '1') return fail('set AP_PILOT_MODE=1.');
  if (prefix !== 'pilot_ap_') return fail('AP_DB_TABLE_PREFIX must be pilot_ap_.');
  if (!(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE)) return fail('AP_SQL_* values are not all set in .env.local.');

  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const pool = apSqlClient.getPool();
  await apSqlClient.pingWithRetry();
  console.log('[ok] connected (database "' + process.env.AP_SQL_DATABASE + '") - read-only run for ' + empCode);

  const q = async (label, sql, params) => {
    try { const [rows] = await pool.query(sql, params || {}); return rows; }
    catch (err) { console.log('[FAIL] ' + label + ': ' + (err && err.message || err)); return null; }
  };

  console.log('-'.repeat(70));
  console.log('1) Every table/view in this database with "punch" in its name (any prefix):');
  const names = await q('information_schema', "SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '%punch%' ORDER BY TABLE_NAME");
  for (const r of (names || [])) {
    const c = await q('count ' + r.name, 'SELECT COUNT(*) AS n FROM `' + r.name + '`');
    console.log('   ' + r.name + ' (' + r.type + ') - ' + (c ? c[0].n : '?') + ' row(s)');
  }

  const punches = apSqlClient.tableName('punches');
  console.log('-'.repeat(70));
  console.log('2) ' + punches + ' (the SQL mirror target):');
  const tot = await q('count', 'SELECT COUNT(*) AS n, MAX(server_ts) AS latest FROM `' + punches + '`');
  if (tot) console.log('   rows: ' + tot[0].n + ', latest server_ts: ' + tot[0].latest);
  const mine = await q('mine', 'SELECT COUNT(*) AS n, MAX(server_ts) AS latest FROM `' + punches + '` WHERE emp_code = :e', { e: empCode });
  if (mine) console.log('   rows for ' + empCode + ': ' + mine[0].n + ', latest: ' + mine[0].latest);
  const last = await q('latest rows', 'SELECT id, emp_code, type, server_ts, shift_date, mode FROM `' + punches + '` ORDER BY server_ts DESC LIMIT 5');
  for (const r of (last || [])) console.log('   latest: ' + r.id + ' ' + r.emp_code + ' ' + r.type + ' ' + r.server_ts + ' shift ' + r.shift_date + ' ' + r.mode);

  const dailyT = apSqlClient.tableName('daily_attendance');
  console.log('-'.repeat(70));
  console.log('3) ' + dailyT + ' for ' + empCode + ' (computed nightly - NOT proof of a punch):');
  const d = await q('daily', 'SELECT COUNT(*) AS n, MAX(computed_at) AS latest_update FROM `' + dailyT + '` WHERE emp_code = :e', { e: empCode });
  if (d) console.log('   rows: ' + d[0].n + ', latest computed_at: ' + d[0].latest_update);

  const kv = apSqlClient.tableName('kv');
  const sets = apSqlClient.tableName('sets');
  console.log('-'.repeat(70));
  console.log('4) KV adapter (' + kv + ') - key NAMES containing "punch" only, never values:');
  const kvc = await q('kv count', 'SELECT COUNT(*) AS n, MAX(updated_at) AS latest FROM `' + kv + '` WHERE `key` LIKE :p', { p: '%punch%' });
  if (kvc) console.log('   punch-ish keys: ' + kvc[0].n + ', latest updated_at: ' + kvc[0].latest);
  const kvl = await q('kv latest', 'SELECT `key` AS k, updated_at FROM `' + kv + '` WHERE `key` LIKE :p ORDER BY updated_at DESC LIMIT 8', { p: '%punch%' });
  for (const r of (kvl || [])) console.log('   ' + r.k + '  @ ' + r.updated_at);
  const kvAll = await q('kv recent', 'SELECT COUNT(*) AS n, MAX(updated_at) AS latest FROM `' + kv + '`');
  if (kvAll) console.log('   all keys: ' + kvAll[0].n + ', most recent write anywhere in KV: ' + kvAll[0].latest);
  const setc = await q('sets count', 'SELECT set_key AS k, COUNT(*) AS n FROM `' + sets + '` GROUP BY set_key');
  for (const r of (setc || [])) console.log('   set ' + String(r.k).slice(0, 60) + ': ' + r.n + ' member(s) (names/counts only, members not printed)');

  console.log('='.repeat(70));
  console.log('Done - read-only, zero writes. No credentials or KV values printed.');
}

main().catch((err) => { console.error('Unexpected error:', (err && err.message) || err); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 200)); // explicit exit - the pool otherwise keeps node alive (known hang class in this project)
