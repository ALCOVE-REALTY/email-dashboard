// Attendance & Payroll - real-SQL pilot-readiness suite runner (2026-12).
// Runs a named list of existing, normally-fake-Upstash check-*.js suites
// against REAL MySQL test_ap_* tables instead, one at a time (each as
// its own child process - no wrapper needed), reporting pass/fail +
// wall-clock duration + per-query latency (min/avg/max) for each.
// test_ap_kv/test_ap_sets are DELETE-cleaned (never DROP/TRUNCATE)
// before AND after every single suite, so leftover rows from an earlier
// suite (or an earlier run of the same suite) can never leak into the
// next one's assertions - real MySQL persists across process runs,
// unlike the fake in-memory Upstash store every suite normally gets a
// fresh copy of per process.
//
// LIVE FINDING (2026-12, first real run): an earlier version of this
// harness force-kept AP_LOCAL_STORE=1 for the whole run (via a wrapper
// script) so apSqlClient.js's own resolveTablePrefix() guard would
// accept "test_ap_". This broke every existing suite's own test that
// flips AP_LOCAL_STORE true/false to verify ITS OWN local-vs-production
// behavior (e.g. "refuses outside AP_LOCAL_STORE") - some of those tests
// expect AP_LOCAL_STORE to START false/unset, matching production.
// Fixed at the root: apSqlClient.js now has a dedicated, narrow
// AP_SQL_TEST_MODE flag that lets "test_ap_" resolve independent of
// AP_LOCAL_STORE entirely - AP_LOCAL_STORE is never touched here at all
// anymore, so every suite's own ambient-env-dependent test behaves
// exactly as it does in a normal (fake-store) run.
//
// Refuses outright unless AP_DB_TABLE_PREFIX=test_ap_, AP_KV_SQL_ENABLED=1,
// and the 5 real AP_SQL_* credentials are present - same structural
// guard every other real-SQL script in this app uses. Never touches
// pilot_ap_* or ap_* (production) - apSqlClient.js's own guard enforces
// this independently of this runner too.
//
// Run from the real office network:
//   $env:AP_KV_SQL_ENABLED='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
//   node scripts/ap-real-sql-suite-runner.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const { spawnSync } = require('child_process');
const path = require('path');

const SUITES = [
  'check-attendance-payroll-phase1.js',
  'check-attendance-payroll-phase2.js',
  'check-attendance-payroll-phase3.js',
  'check-attendance-payroll-phase4.js',
  'check-attendance-payroll-phase5.js',
  'check-attendance-payroll-phase6.js',
  'check-attendance-payroll-bridge.js',
  'check-attendance-payroll-console-bridge.js',
  'check-attendance-payroll-console-write-bridge.js',
  'check-attendance-payroll-hods.js',
  'check-attendance-payroll-sface-verify.js',
  'check-attendance-payroll-sql-comp-off.js',
  'check-attendance-payroll-sql-daily-attendance-recompute.js',
  'check-attendance-payroll-sql-device-bindings.js',
  'check-attendance-payroll-sql-face-registrations.js',
  'check-attendance-payroll-sql-views.js',
  'check-attendance-payroll-sql-audit-outbox.js'
];

// Per-suite timeout (2026-12-15, direct instruction, real-run finding):
// real MySQL round-trips (~30-35ms over the office network) add up fast on
// the largest suites (phase3 alone makes ~8800 SQL calls) - a single
// across-the-board 300s cap was tripping on wall-clock alone, not a real
// failure. DEFAULT_TIMEOUT_MS covers every suite not named here.
const DEFAULT_TIMEOUT_MS = 600 * 1000;
const SUITE_TIMEOUT_MS = {
  'check-attendance-payroll-phase3.js': 900 * 1000,
  'check-attendance-payroll-phase4.js': 900 * 1000,
  'check-attendance-payroll-sface-verify.js': 900 * 1000
};

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exit(1);
}

function runCleanup(childEnv) {
  const res = spawnSync(
    process.execPath,
    [path.join(__dirname, 'ap-cleanup-test-sql.js')],
    { cwd: path.join(__dirname, '..'), env: childEnv, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }
  );
  const ok = res.status === 0;
  if (!ok) {
    console.error('[FAIL] test_ap_* cleanup failed - see output below. Stopping (a failed cleanup must not silently continue).');
    console.error((res.stdout || '') + (res.stderr || ''));
    process.exit(1);
  }
  return ok;
}

function main() {
  const prefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const kvSqlOn = process.env.AP_KV_SQL_ENABLED === '1';
  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);

  if (prefix !== 'test_ap_') return fail('AP_DB_TABLE_PREFIX="' + prefix + '" - this runner only ever targets "test_ap_". Set AP_DB_TABLE_PREFIX=test_ap_.');
  if (!kvSqlOn) return fail('AP_KV_SQL_ENABLED is not "1" - set AP_KV_SQL_ENABLED=1.');
  if (!haveCreds) return fail('AP_SQL_HOST/AP_SQL_USER/AP_SQL_PASSWORD/AP_SQL_DATABASE are not all set - fill these in .env.local.');

  console.log('='.repeat(70));
  console.log('AP real-SQL suite run - test_ap_* only - ' + SUITES.length + ' suite(s)');
  console.log('='.repeat(70));

  // AP_LOCAL_STORE deliberately NEVER set here (see header comment above) -
  // only these 3 vars route apStore.getClient() to real SQL and let
  // test_ap_ validate, with zero effect on any suite's own ambient
  // AP_LOCAL_STORE-dependent tests.
  const childEnv = Object.assign({}, process.env, {
    AP_SQL_LOG_LATENCY: '1',
    AP_SQL_TEST_MODE: '1'
  });
  delete childEnv.AP_LOCAL_STORE;

  const results = [];

  for (const suite of SUITES) {
    console.log('--- cleaning test_ap_* before ' + suite + ' ---');
    runCleanup(childEnv);

    const suiteTimeoutMs = SUITE_TIMEOUT_MS[suite] || DEFAULT_TIMEOUT_MS;
    const startedAt = Date.now();
    const res = spawnSync(
      process.execPath,
      [path.join(__dirname, suite)],
      { cwd: path.join(__dirname, '..'), env: childEnv, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, timeout: suiteTimeoutMs }
    );
    const durationMs = Date.now() - startedAt;
    const out = (res.stdout || '') + (res.stderr || '');
    const latencies = [...out.matchAll(/\[ap-sql-latency\][^\n]*?(\d+(?:\.\d+)?)ms/g)].map((m) => Number(m[1]));
    const summaryLine = out.split('\n').reverse().find((l) => /passed|FAILED|CRASHED/i.test(l)) || '(no summary line found)';
    // spawnSync sets res.error.code==='ETIMEDOUT' and res.status=null when
    // the suite is killed for running past suiteTimeoutMs - distinct from a
    // real test failure (res.status!==0 with a clean exit): reported and
    // tabulated separately so a slow-but-passing suite is never confused
    // with one that actually failed its assertions.
    const timedOut = Boolean(res.error && res.error.code === 'ETIMEDOUT');
    const ok = res.status === 0 && !res.error;

    results.push({
      suite, ok, timedOut, durationMs, suiteTimeoutMs, queryCount: latencies.length,
      avgMs: latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
      minMs: latencies.length ? Math.min(...latencies) : null,
      maxMs: latencies.length ? Math.max(...latencies) : null,
      summaryLine: summaryLine.trim()
    });

    const label = timedOut ? '[TIMEOUT]' : (ok ? '[ok]  ' : '[FAIL]');
    console.log(label + ' ' + suite + ' - ' + durationMs + 'ms wall (cap ' + suiteTimeoutMs + 'ms), ' + latencies.length + ' SQL calls'
      + (timedOut ? ' - TIMEOUT (not a test failure) - raise this suite\'s entry in SUITE_TIMEOUT_MS if it is genuinely still running real work, not stuck'
        : (res.error ? ' - PROCESS ERROR: ' + res.error.message : '')) + ' - ' + summaryLine.trim());
    if (!ok) {
      console.log('  --- tail of output ---');
      console.log(out.split('\n').slice(-40).join('\n'));
      console.log('  --- end tail ---');
    }

    console.log('--- cleaning test_ap_* after ' + suite + ' ---');
    runCleanup(childEnv);
  }

  console.log('='.repeat(70));
  console.log('SUMMARY - ' + results.length + ' of ' + SUITES.length + ' suite(s) ran');
  console.log('='.repeat(70));
  console.table(results.map((r) => ({
    suite: r.suite, result: r.timedOut ? 'TIMEOUT' : (r.ok ? 'ok' : 'FAIL'), wallMs: r.durationMs, capMs: r.suiteTimeoutMs, sqlCalls: r.queryCount,
    avgLatencyMs: r.avgMs != null ? r.avgMs.toFixed(1) : '-',
    minMs: r.minMs != null ? r.minMs.toFixed(1) : '-',
    maxMs: r.maxMs != null ? r.maxMs.toFixed(1) : '-'
  })));

  const anyRealFail = results.some((r) => !r.ok && !r.timedOut);
  const anyTimeout = results.some((r) => r.timedOut);
  const anyFail = anyRealFail || anyTimeout;
  if (anyRealFail) console.log('RESULT: one or more suites FAILED against real SQL - see tails above.');
  else if (anyTimeout) console.log('RESULT: all suites that finished PASSED - but one or more hit their timeout cap (not a test failure) - see TIMEOUT lines above.');
  else console.log('RESULT: all ' + results.length + ' suites passed against real SQL.');
  console.log('test_ap_* has already been cleaned after the last suite above - no separate cleanup step needed.');
  process.exit(anyFail ? 1 : 0);
}

main();
