// Attendance & Payroll - ROADMAP C25: test suite for
// src/attendancePayroll/punchTimingSummaryService.js (pilot daily
// punch-timing summary - production-safe counterpart of
// punchService.js's own non-prod-only [punch-timing] console breakdown).
//
// Fully deterministic, zero real Upstash/MySQL calls - runs entirely
// against a throwaway local-file store (same AP_LOCAL_STORE_PATH +
// AP_LOCAL_STORE_TEST_GUARD=1 seam apStore.js itself defines, same
// convention as check-attendance-payroll-local-store.js), never the real
// .local-store/attendance-test/store.json file. checkNightlyCompute's
// own Redis-backed daily-state-machine branch is only proven to no-op
// cleanly with no Upstash credentials configured (matching its own early
// `if (!url || !token) return;` guard) - the window/retry/lock state-
// machine SHAPE itself is already covered by
// check-attendance-payroll-sql-daily-attendance-recompute.js/
// apCompOffNightlyGenerateService's own tests (identical copied shape);
// this suite is about THIS service's own sample-recording/aggregation
// math, not re-proving that shared shape a third time.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + (err && err.message)); console.log('[FAIL]', label, '- threw:', err && err.message); }
}

async function main() {
  console.log('='.repeat(70));
  console.log('Pilot daily punch-timing summary (ROADMAP C25) - throwaway local store only');
  console.log('='.repeat(70));

  const storePath = path.join(os.tmpdir(), 'ap-punch-timing-test-' + process.pid + '-' + Date.now() + '.json');
  process.env.AP_LOCAL_STORE_PATH = storePath;
  process.env.AP_LOCAL_STORE_TEST_GUARD = '1';
  process.env.AP_LOCAL_STORE = '1';
  // Never let a stray real Upstash/KV-SQL env var redirect this suite's
  // writes anywhere but the throwaway local file above.
  delete process.env.KV_REST_API_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.KV_REST_API_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.AP_KV_SQL_ENABLED;

  const svc = require('../src/attendancePayroll/punchTimingSummaryService');

  console.log('-'.repeat(70));
  console.log('istDateYmd - real IST-timezone date resolution, not server-local time');
  console.log('-'.repeat(70));
  // 23:45 UTC on 2026-12-16 is 05:15 IST on 2026-12-17 - a server running
  // in a non-IST timezone (or UTC) must still resolve "2026-12-17", never
  // the UTC calendar date.
  check('23:45 UTC Dec 16 resolves to IST Dec 17 (not the UTC date)', svc.istDateYmd(new Date('2026-12-16T23:45:00.000Z')) === '2026-12-17');
  check('00:00 UTC Jan 1 resolves to IST Jan 1 (well inside the same IST day)', svc.istDateYmd(new Date('2026-01-01T00:00:00.000Z')) === '2026-01-01');

  console.log('-'.repeat(70));
  console.log('recordSample + computeDailySummary - aggregation math');
  console.log('-'.repeat(70));
  const sampleDate = new Date('2026-12-10T06:00:00.000Z'); // well inside IST 2026-12-10, no midnight-boundary ambiguity
  const samples = [900, 1100, 950, 1800, 1050, 1200, 1000, 2500, 980, 1150]; // 10 values, deliberately unsorted
  for (const ms of samples) await svc.recordSample(ms, sampleDate);

  const ymd = svc.istDateYmd(sampleDate);
  check('istDateYmd resolves the recorded samples to 2026-12-10', ymd === '2026-12-10');

  await checkAsync('recording a non-positive/invalid ms is silently ignored (never throws, never counted)', async () => {
    await svc.recordSample(0, sampleDate);
    await svc.recordSample(-5, sampleDate);
    await svc.recordSample(null, sampleDate);
    const summaryBefore = await svc.computeDailySummary(ymd);
    return summaryBefore.count === samples.length; // still exactly 10, not 13
  });

  // computeDailySummary is itself destructive (clears the raw samples
  // once summarized) - the check above already called it once, so from
  // here on the suite re-seeds before each further computeDailySummary
  // call that needs the raw samples again.
  console.log('-'.repeat(70));
  console.log('computeDailySummary - re-seeded, single clean run');
  console.log('-'.repeat(70));
  const sampleDate2 = new Date('2026-12-11T06:00:00.000Z');
  const ymd2 = svc.istDateYmd(sampleDate2);
  for (const ms of samples) await svc.recordSample(ms, sampleDate2);
  const sorted = samples.slice().sort((a, b) => a - b); // [900,950,980,1000,1050,1100,1150,1200,1800,2500]

  await checkAsync('summary.count matches the number of samples recorded', async () => {
    const s = await svc.computeDailySummary(ymd2);
    return s.count === 10;
  });
  // p50 of 10 sorted values at idx ceil(0.5*10)-1 = 4 -> sorted[4] = 1050
  await checkAsync('summary.p50 is the correct median-ish percentile value', async () => {
    const s = await svc.getSummary(ymd2);
    return s.p50 === sorted[4];
  });
  // p90 of 10 sorted values at idx ceil(0.9*10)-1 = 8 -> sorted[8] = 1800
  await checkAsync('summary.p90 is the correct 90th-percentile value', async () => {
    const s = await svc.getSummary(ymd2);
    return s.p90 === sorted[8];
  });
  await checkAsync('summary.max is the single largest sample', async () => {
    const s = await svc.getSummary(ymd2);
    return s.max === sorted[sorted.length - 1];
  });
  await checkAsync('computeDailySummary PERSISTS the summary - getSummary reads it back after the fact', async () => {
    const s = await svc.getSummary(ymd2);
    return s && s.date === ymd2 && typeof s.computedAt === 'string';
  });
  await checkAsync('computeDailySummary CLEARS the raw samples once summarized - a second call on the same day sees 0 new samples (none re-recorded)', async () => {
    const s2 = await svc.computeDailySummary(ymd2);
    return s2.count === 0 && s2.p50 === null && s2.p90 === null && s2.max === null;
  });

  console.log('-'.repeat(70));
  console.log('getSummary - no data for a day that never recorded anything');
  console.log('-'.repeat(70));
  await checkAsync('getSummary returns null for a day with no persisted summary at all', async () => {
    const s = await svc.getSummary('2020-01-01');
    return s === null;
  });

  console.log('-'.repeat(70));
  console.log('checkNightlyCompute - safe no-op with no Upstash credentials configured');
  console.log('-'.repeat(70));
  await checkAsync('checkNightlyCompute resolves cleanly (never throws) with KV_REST_API_URL/TOKEN unset', async () => {
    await svc.checkNightlyCompute(new Date('2026-12-12T02:00:00.000Z')); // 2026-12-12T02:00Z = well inside the 01:00-05:00 IST window on 2026-12-12
    const state = await svc.getDailyState();
    return state === null; // getDailyState's own early-return (no url/token) - confirms the whole daily-state machine never engaged at all
  });

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed');
  if (failures.length) { console.log('Failures:'); failures.forEach((f) => console.log(' -', f)); }
  console.log('='.repeat(70));

  try { fs.unlinkSync(storePath); } catch (err) { /* already gone, fine */ }
  process.exitCode = fail ? 1 : 0;
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
