// Runs every FULLY DETERMINISTIC check-*.js suite plus the headless UI
// checks, and nothing else - used by the committed git pre-push hook
// (githooks/pre-push, installed via `npm run prepare` -> install-git-
// hooks.js) to block a push when any of them fails, and also runnable
// by hand any time with `npm run check:all` / `node scripts/run-pre-push-checks.js`.
//
// Deliberately EXCLUDES every real-model suite (check-subh-language.js,
// check-whatsapp-scenarios.js, check-automation-nlu.js,
// check-workflow-nlu.js) - those cost real Claude API calls per run and
// stay in the manual report-gate ("IMPACT CHECK" rule in CLAUDE.md),
// never in a hook that fires on every push. Keep this list in sync with
// scripts/*.js: a new check-*.js suite that is genuinely deterministic
// (zero real Claude/Drive/Sheets calls, zero dependency on live data)
// belongs here; a real-model one never does, and neither does a page-
// speed/performance or live-data diagnostic script - see the GATE
// SCOPE paragraph below.
//
// PARALLEL (2026-11, direct instruction - "make the hook faster") - every
// suite below starts its OWN isolated in-memory fake Upstash store
// (scripts/testBootstrap.js, a fresh random-port server per process) and
// each headless UI check binds a random port too - confirmed by reading
// before parallelizing, not assumed - so all of them are safe to run
// CONCURRENTLY as separate child processes, never sharing state.
// Previously sequential (~370s observed); check-whatsapp-engine.js alone
// is ~260-280s and dominates the critical path - direct instruction,
// confirmed: keep its FULL 930 checks in the hook (never a trimmed
// subset, to avoid any silent coverage gap in exactly the file that has
// caught the most live bugs historically), accepting ~4.5 min rather
// than a true 3-minute target that would require cutting it down.
//
// CONCURRENCY CAP + FLAKE HANDLING (2026-11, direct instruction) - every
// headless-Playwright suite below (UI_CHECKS) now runs through a bounded
// pool of UI_CONCURRENCY at a time, never all of them at once: a real,
// reproducible flake was hit (a Settings tile reporting permanently
// hidden) that traced to CPU contention from many concurrent headless
// Chromium instances, not a code bug in any one suite. The deterministic
// (non-browser) suites stay fully parallel - they spawn no browser and
// were never implicated. On top of the cap, ANY suite (deterministic or
// UI) that fails its first run is re-run ALONE, once: a pass on that
// lone retry means it's flaky, not broken - it does not block the push,
// but its name and failure output are written to scripts/flaky-tests.md
// (and shown in this gate's own summary) so it gets looked at and fixed
// rather than silently re-flaking forever (CLAUDE.md standing rule: every
// entry there must be fixed before starting any new work). A suite that
// fails BOTH the first run and the solo retry is a real failure and
// blocks the push exactly as before.
//
// GATE SCOPE (2026-11, direct instruction) - this gate blocks a push, so
// it must only ever contain checks with a real pass/fail verdict against
// a fixed, mocked state: no fixed sleeps, no wall-clock thresholds, no
// live-data dependencies. Page-open-speed/performance checks
// (scripts/check-subh-pages-open-speed.js) and any live-data diagnostic
// are NOT suitable for that (a speed check's own "pass" is a number
// against a budget, which is a measurement to report, not a fixed state
// to gate a push on) - they run separately via `npm run check:perf` /
// `npm run check:live`, reporting their numbers without ever blocking a
// push. A new check belongs in THIS file only if it asserts a real,
// deterministic pass/fail against mocked/fake state.
//
// `npm run check:live` (2026-12, direct instruction) -
// scripts/check-whatsapp-own-id-live.js is the first script in this slot:
// the "own Aadhaar/PAN" section used to live inside check-whatsapp-engine.js
// but was moved out after it flaked once under full gate parallelism (its
// setup does a REAL Google Sheets read against the real employee directory
// - there is no mocked equivalent, since the whole point is testing the
// real phone-match gate against real data). Confirmed via an immediate
// solo re-run passing clean with zero code changes: live-data contention
// under gate concurrency, not a real/flaky bug. A future live-data
// diagnostic goes here too, never folded back into check:all.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// Capped, never all of them at once (see CONCURRENCY CAP comment above).
const UI_CONCURRENCY = 4;
const FLAKY_LOG_PATH = path.join(__dirname, 'flaky-tests.md');

const DETERMINISTIC_SUITES = [
  'check-git-tracked-deps.js',
  'check-asset-versions.js',
  'check-data-access.js',
  'check-whatsapp-document-send.js',
  'check-pdf-report-pagination.js',
  'check-value-normalization.js',
  'check-data-quality-spelling-variants.js',
  'check-own-derived-facts.js',
  'check-hr-report-service.js',
  'check-redis-health.js',
  'check-kv-instrumentation.js',
  'check-hr-login.js',
  'check-system-health-monitor.js',
  'check-company-details.js',
  'check-ai-usage-log.js',
  'check-letter-settings.js',
  'check-drive-templates.js',
  'check-drive-template-fields.js',
  'check-drive-template-generation.js',
  'check-reminders.js',
  'check-automation.js',
  'check-workflow.js',
  'check-workflow-v2-lock.js',
  'check-workflow-v2-phase3.js',
  'check-workflow-v2-phase4.js',
  'check-workflow-v2-phase5.js',
  'check-workflow-v2-wa-mediator-guard.js',
  'check-workflow-v2-phase6.js',
  'check-workflow-v2-phase7.js',
  'check-mail-compose.js',
  'check-whatsapp-engine.js',
  'check-whatsapp-poll-scheduler.js',
  'check-duplicate-send-incident.js',
  'check-whatsapp-gateway-v1.js',
  'check-whatsapp-gateway-v1-receive.js',
  'check-whatsapp-gateway-facade.js',
  'check-whatsapp-gateway-v1-feed.js',
  'check-full-store-backup.js',
  'check-settings-audit-log.js',
  'check-migration-helper.js',
  'check-settings-health.js',
  'check-settings-history.js',
  'check-together-we-can.js',
  'check-hi-insurance-queue.js',
  'check-holidays.js',
  'check-attendance-payroll-phase1.js',
  'check-attendance-payroll-phase2.js',
  'check-attendance-payroll-phase3.js',
  'check-attendance-payroll-punch-attempt-audit.js',
  'check-attendance-payroll-face-registration-gate.js',
  'check-attendance-payroll-phase4.js',
  'check-attendance-payroll-phase5.js',
  'check-attendance-payroll-phase6.js',
  'check-attendance-payroll-manager-wiring.js',
  'check-attendance-payroll-setup-status.js',
  'check-attendance-payroll-pilot-sql-backup.js',
  'check-attendance-payroll-local-store.js',
  'check-attendance-payroll-dev-login.js',
  'check-attendance-payroll-dev-otp.js',
  'check-attendx-login.js',
  'check-attendance-payroll-bridge.js',
  'check-attendance-payroll-console-bridge.js',
  'check-attendance-payroll-demo-sync.js',
  'check-attendance-payroll-ess-labels.js',
  'check-attendance-payroll-audit-mirror-hook.js',
  'check-attendance-payroll-hods.js',
  'check-attendance-payroll-leave-opening-balance.js',
  'check-attendance-payroll-reset-transactional.js',
  'check-attendance-payroll-late-grace-ot.js',
  'check-attendance-payroll-late-grace-ot-reports.js',
  'check-attendance-payroll-sql-client.js',
  'check-attendance-payroll-sql-test-mode-gating.js',
  'check-attendance-payroll-sql-cleanup-safety.js',
  'check-attendance-payroll-sql-comp-off.js',
  'check-attendance-payroll-sql-daily-attendance-recompute.js',
  'check-attendance-payroll-sql-device-bindings.js',
  'check-attendance-payroll-sql-face-registrations.js',
  'check-attendance-payroll-sql-views.js',
  'check-attendance-payroll-sql-write-path-punch.js',
  'check-attendance-payroll-sql-write-path-leave.js',
  'check-attendance-payroll-sql-write-path-remainder.js',
  'check-attendance-payroll-sface-verify.js'
];
// Headless Playwright UI checks (also deterministic/mocked - no real
// Claude/Drive calls, no live data). check-integrations-ui.js (2026-11,
// new feature) covers the new "Integrations"/"Together We Can" page - a
// different surface from check-subh-panel-ui.js's SUBH assistant panel,
// kept as its own separate script rather than growing that already very
// large file. check-subh-pages-open-speed.js is deliberately NOT in this
// list (or anywhere in this gate) - see the GATE SCOPE comment above and
// package.json's check:perf script.
const UI_CHECKS = ['check-subh-panel-ui.js', 'check-integrations-ui.js', 'check-mail-compose-ui.js', 'check-hi-insurance-queue-ui.js', 'check-workflow-v2-lock-ui.js', 'check-workflow-v2-phase3-ui.js', 'check-workflow-v2-phase4-ui.js', 'check-workflow-v2-phase5-ui.js', 'check-workflow-v2-wa-mediator-guard-ui.js', 'check-workflow-v2-phase6-ui.js', 'check-workflow-v2-phase7-ui.js', 'check-sheet-link-reload.js', 'check-data-access-ui.js', 'check-whatsapp-document-send-ui.js', 'check-sheet-close-button-position-ui.js', 'check-attendance-payroll-face-detection-ui.js', 'check-attendance-payroll-section-sweep.js', 'check-attendance-payroll-home-ui.js', 'check-attendance-payroll-no-fake-attendance-ui.js', 'check-attendance-payroll-org-ui.js', 'check-attendance-payroll-setup-status-ui.js', 'check-attendance-payroll-reports-ui.js', 'check-attendance-payroll-comp-off-ui.js', 'check-attendance-payroll-odr-notify-ui.js', 'check-attendance-payroll-console-write-bridge.js', 'check-attendance-payroll-salary-preview-ui.js', 'check-attendance-payroll-bulk-face-ui.js', 'check-attendance-payroll-registration-multi-face-ui.js', 'check-attendance-payroll-camera-security-ui.js', 'check-attendx-login-ui.js', 'check-attendance-payroll-punch-perf-ui.js', 'check-wi-regression-smoke-ui.js', 'check-attendance-payroll-base-path.js', 'check-attendance-payroll-ap-wi-embed-ui.js', 'check-attendx-ess-fix-round-4-ui.js', 'check-attendance-payroll-face-reg-popup-ui.js', 'check-attendx-ess-fix-round-5-ui.js', 'check-attendx-ess-fix-round-6-ui.js', 'check-attendx-ess-fix-round-6-signin-ui.js'];

// A non-zero exit does not always mean the suite's own checks failed - a
// known, pre-existing, harmless Node/libuv issue on Windows
// ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)", src\win\
// async.c) can crash the process during its OWN post-exit teardown,
// AFTER every real check has already run and printed its own summary
// line. Only ever treated as a pass when that exact signature is present
// AND the suite's own summary shows every check passing - any other
// non-zero exit, or a summary showing a real failure, still fails
// normally. Two summary shapes are recognized: the headless-UI-check
// convention ("N/N passed") and the plain check-*.js convention this
// crash was also observed hitting (2026-11) - "N passed, M failed", only
// treated as a full pass when M is exactly 0.
function isHarmlessWindowsTeardownCrash(output, status) {
  if (!/Assertion failed:.*UV_HANDLE_CLOSING/.test(output)) return false;
  const uiSummary = output.match(/(\d+)\/(\d+) passed/);
  if (uiSummary) return uiSummary[1] === uiSummary[2];
  const detSummary = output.match(/(\d+) passed, (\d+) failed/);
  if (detSummary) return detSummary[2] === '0';
  return false;
}

// Runs one suite as its own child process, resolving once it exits -
// never rejects (a spawn error is reported the same way a failing suite
// would be, so one bad suite can never crash the whole parallel batch).
function runOne(scriptName) {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, scriptName);
    // Cost (2026-11, direct instruction - "the pre-push hook must make
    // zero real API calls, ever") - every check-*.js script now defaults
    // to skipping real-model calls UNLESS RUN_REAL_MODEL=1 is explicitly
    // set (testBootstrap.js's own gate) - this explicitly clears it
    // regardless of what the invoking shell happens to have set, so the
    // gate can never spend real money no matter what's configured.
    const env = Object.assign({}, process.env);
    delete env.RUN_REAL_MODEL;
    // 2026-12-15, direct instruction, after a real incident: a suite's own
    // gating bug once let AP_LOCAL_STORE's ambient (persisted-in-.env.local)
    // truthiness stand in for a deliberate real-SQL opt-in. Defense in depth
    // on top of the per-suite fix (check-attendance-payroll-sql-test-mode-
    // gating.js) - no ordinary gate run can ever touch real MySQL, no matter
    // what .env/.env.local/the invoking shell happen to have set.
    delete env.AP_SQL_TEST_MODE;
    delete env.AP_KV_SQL_ENABLED;
    // 2026-12-18, direct instruction, after the followUpExample check's
    // live-Google-fetch bug (scripts/check-workflow-v2-phase3.js, fixed
    // same day) - a suite that's supposed to be fully offline/deterministic
    // can silently pass on a warm cache and only fail the day that cache is
    // cold. Every child gets a preloaded guard (scripts/lib/testNetworkGuard.js)
    // that default-denies any outbound connection except loopback, so a
    // hidden real network dependency fails loudly and immediately instead
    // of flaking. No allowlisted extra host by default - this is never the
    // real-SQL runner, which sets its own NETWORK_GUARD_ALLOWED_HOSTS if it
    // opts into this same guard.
    delete env.NETWORK_GUARD_ALLOWED_HOSTS;
    // check-whatsapp-engine.js is a deliberate, pre-existing exception, not
    // an accidental gap (confirmed 2026-12-18, direct instruction, after the
    // guard above first caught it): ~40 of its own checks intentionally read
    // the real Employee Data Google Sheet to validate name-disambiguation
    // logic against the actual, current roster (real people's names appear
    // directly in its own check descriptions) - a deliberate real-roster
    // test, not the flaky-cache bug class the guard targets. This suite
    // never exercises a real WhatsApp send (whatsapp.sendWhatsAppMessage is
    // monkey-patched/fetch-mocked throughout) or a real Drive upload
    // (deliberately avoided - see its own "never attempting a real network
    // download or a real Google Drive upload" comment), so only the 2 hosts
    // Sheets reads actually need are allowlisted here, nothing broader.
    // NOTE: www.googleapis.com is also Drive's own host (no distinct
    // hostname to separate them) - safe here only because this one script
    // has no reachable real-Drive-write code path, not because the guard
    // can tell the two apart.
    if (scriptName === 'check-whatsapp-engine.js') {
      env.NETWORK_GUARD_ALLOWED_HOSTS = 'sheets.googleapis.com,www.googleapis.com,oauth2.googleapis.com';
    }
    env.NODE_OPTIONS = ((env.NODE_OPTIONS || '') + ' --require ' + path.join(__dirname, 'lib', 'testNetworkGuard.js')).trim();
    const child = spawn(process.execPath, [scriptPath], { env });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('error', (err) => {
      resolve({ scriptName, passed: false, output: output + '\n' + err.message, status: null });
    });
    child.on('close', (status) => {
      const passed = status === 0 || isHarmlessWindowsTeardownCrash(output, status);
      resolve({ scriptName, passed, output, status });
    });
  });
}

// Runs `items` through `worker`, never more than `limit` in flight at
// once - the UI_CHECKS concurrency cap (see this file's own header
// comment). Preserves each result at its original index regardless of
// finish order, so the caller's own per-suite bookkeeping (pending set,
// OK/FAIL line) still lines up with the right suite name.
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function runNext() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
  return results;
}

// Replaces/appends this suite's own section in scripts/flaky-tests.md -
// one section per suite (a stale one for the same suite is replaced
// rather than growing forever), each with a timestamp and the failing
// run's own output tail. See this file's header comment + CLAUDE.md's
// own standing rule: every entry here must be fixed before new work
// starts.
function recordFlaky(scriptName, output) {
  const marker = '## ' + scriptName;
  const section = marker + '\n' +
    'Flaked on ' + new Date().toISOString() + ' - failed once, passed on a lone solo retry.\n' +
    '```\n' + output.split('\n').slice(-40).join('\n').trim() + '\n```\n';
  let existing = '';
  try { existing = fs.readFileSync(FLAKY_LOG_PATH, 'utf8'); } catch (err) { /* no file yet */ }
  if (!existing) {
    existing = '# Flaky tests\n\nSuites that failed once but passed on an immediate lone solo re-run during the\n' +
      'pre-push gate (scripts/run-pre-push-checks.js) - the push was NOT blocked, but every\n' +
      'entry here is a real, non-deterministic test (or app) bug that must be fixed before\n' +
      'any new work starts (CLAUDE.md standing rule). Remove a suite\'s own section once it\n' +
      'stops flaking.\n\n';
  }
  // Replace this suite's own section if one already exists (## header up
  // to the next ## header or end of file), otherwise append a new one.
  const re = new RegExp('(^|\\n)## ' + scriptName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n[\\s\\S]*?(?=\\n## |$)');
  const updated = re.test(existing) ? existing.replace(re, '\n' + section.trim() + '\n') : existing.trim() + '\n\n' + section;
  fs.writeFileSync(FLAKY_LOG_PATH, updated.trim() + '\n');
}

async function main() {
  const suites = DETERMINISTIC_SUITES.concat(UI_CHECKS);
  const pending = new Set(suites);
  const start = Date.now();
  process.stdout.write('Running ' + DETERMINISTIC_SUITES.length + ' deterministic suites fully in parallel + ' +
    UI_CHECKS.length + ' headless UI suites (max ' + UI_CONCURRENCY + ' at a time): ' + suites.join(', ') + '\n');

  // Progress heartbeat every 30s (direct instruction) - so a push never
  // looks hung during the ~4-5 min this takes; cleared once every suite
  // has resolved.
  const heartbeat = setInterval(() => {
    const elapsed = Math.round((Date.now() - start) / 1000);
    process.stdout.write('  ... still running (' + elapsed + 's): ' + Array.from(pending).join(', ') + '\n');
  }, 30000);

  function runAndReport(suite) {
    return runOne(suite).then((r) => {
      pending.delete(suite);
      process.stdout.write((r.passed ? '  OK   ' : '  FAIL ') + suite + '\n');
      return r;
    });
  }

  const [detResults, uiResults] = await Promise.all([
    Promise.all(DETERMINISTIC_SUITES.map(runAndReport)),
    runPool(UI_CHECKS, UI_CONCURRENCY, runAndReport)
  ]);
  clearInterval(heartbeat);

  // FLAKE HANDLING (2026-11, direct instruction) - any suite that failed
  // its first run gets ONE lone solo re-run (never pooled/parallel with
  // anything else, so this retry is never itself a victim of the same
  // contention). A pass on that retry means flaky, not broken: logged to
  // scripts/flaky-tests.md and called out in the summary, but does not
  // block the push. Still-failing-twice is a real failure, same as ever.
  let results = detResults.concat(uiResults);
  const firstFailures = results.filter((r) => !r.passed);
  const flaky = [];
  if (firstFailures.length) {
    console.log('-'.repeat(70));
    console.log(firstFailures.length + ' suite(s) failed their first run - re-running each alone, once:');
    for (const r of firstFailures) {
      process.stdout.write('  retrying ' + r.scriptName + ' ... ');
      const retry = await runOne(r.scriptName);
      if (retry.passed) {
        console.log('passed (flaky)');
        recordFlaky(r.scriptName, r.output);
        flaky.push(r.scriptName);
      } else {
        console.log('still failed');
      }
      results = results.map((x) => (x.scriptName === r.scriptName ? retry : x));
    }
  }

  const failed = results.filter((r) => !r.passed);
  console.log('='.repeat(70));
  const elapsedTotal = Math.round((Date.now() - start) / 1000);
  if (flaky.length) {
    console.log(flaky.length + ' suite(s) were flaky (failed once, passed on solo retry - see scripts/flaky-tests.md, must be fixed before new work starts):');
    flaky.forEach((name) => console.log(' - ' + name));
  }
  if (!failed.length) {
    console.log('ALL ' + results.length + ' deterministic suites + headless UI check passed (' + elapsedTotal + 's).');
    console.log('='.repeat(70));
    process.exit(0);
  }
  console.log(failed.length + ' of ' + results.length + ' suite(s) FAILED (' + elapsedTotal + 's):');
  failed.forEach((r) => console.log(' - ' + r.scriptName));
  console.log('='.repeat(70));
  failed.forEach((r) => {
    console.log('--- ' + r.scriptName + ' output (tail) ---');
    console.log(r.output.split('\n').slice(-40).join('\n'));
    console.log('='.repeat(70));
  });
  process.exit(1);
}

main();
