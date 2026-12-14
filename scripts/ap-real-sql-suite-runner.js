// Attendance & Payroll - real-SQL pilot-readiness suite runner (2026-12).
// Runs a named list of existing, normally-fake-Upstash check-*.js suites
// against REAL MySQL test_ap_* tables instead, one at a time (each as
// its own child process, via ap-real-sql-suite-wrapper.js), reporting
// pass/fail + wall-clock duration + per-query latency (min/avg/max) for
// each. Read-only in intent (the suites themselves write/delete their
// own fixtures as part of their normal assertions) - see
// ap-cleanup-test-sql.js for the separate, explicit end-of-run cleanup
// step this does NOT run automatically.
//
// Refuses outright unless AP_DB_TABLE_PREFIX=test_ap_, AP_KV_SQL_ENABLED=1,
// and the 5 real AP_SQL_* credentials are present - same structural
// guard every other real-SQL script in this app uses. Never touches
// pilot_ap_* or ap_* (production) - the wrapper's own guard enforces
// this independently per child process too.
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
  'check-attendance-payroll-sface-verify.js'
];

function fail(msg) {
  console.error('REFUSING: ' + msg);
  process.exit(1);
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

  const childEnv = Object.assign({}, process.env, { AP_SQL_LOG_LATENCY: '1' });
  const results = [];

  for (const suite of SUITES) {
    const startedAt = Date.now();
    const res = spawnSync(
      process.execPath,
      [path.join(__dirname, 'ap-real-sql-suite-wrapper.js'), suite],
      { cwd: path.join(__dirname, '..'), env: childEnv, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
    );
    const durationMs = Date.now() - startedAt;
    const out = (res.stdout || '') + (res.stderr || '');
    const latencies = [...out.matchAll(/\[ap-sql-latency\][^\n]*?(\d+(?:\.\d+)?)ms/g)].map((m) => Number(m[1]));
    const passMatch = out.match(/(\d+)\/(\d+) passed/) || out.match(/ALL (\d+) .* passed/);
    const summaryLine = out.split('\n').reverse().find((l) => /passed|FAILED|CRASHED/i.test(l)) || '(no summary line found)';
    const ok = res.status === 0;

    results.push({
      suite, ok, durationMs, queryCount: latencies.length,
      avgMs: latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
      minMs: latencies.length ? Math.min(...latencies) : null,
      maxMs: latencies.length ? Math.max(...latencies) : null,
      summaryLine: summaryLine.trim()
    });

    console.log((ok ? '[ok]  ' : '[FAIL]') + ' ' + suite + ' - ' + durationMs + 'ms wall, ' + latencies.length + ' SQL calls - ' + summaryLine.trim());
    if (!ok) {
      console.log('  --- tail of output ---');
      console.log(out.split('\n').slice(-25).join('\n'));
      console.log('  --- end tail ---');
    }
  }

  console.log('='.repeat(70));
  console.log('SUMMARY');
  console.log('='.repeat(70));
  console.table(results.map((r) => ({
    suite: r.suite, ok: r.ok, wallMs: r.durationMs, sqlCalls: r.queryCount,
    avgLatencyMs: r.avgMs != null ? r.avgMs.toFixed(1) : '-',
    minMs: r.minMs != null ? r.minMs.toFixed(1) : '-',
    maxMs: r.maxMs != null ? r.maxMs.toFixed(1) : '-'
  })));

  const anyFail = results.some((r) => !r.ok);
  console.log(anyFail ? 'RESULT: one or more suites FAILED against real SQL - see tails above.' : 'RESULT: all suites passed against real SQL.');
  console.log('Remember: run scripts/ap-cleanup-test-sql.js afterward to clear test_ap_* data.');
  process.exit(anyFail ? 1 : 0);
}

main();
