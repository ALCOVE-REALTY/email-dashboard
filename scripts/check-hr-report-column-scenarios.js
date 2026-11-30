// Real-model scenario runner for UI fix (2026-11), direct instruction,
// item 2 - model-backed column-selection answers ("sob column", "Name ar
// designation", a pasted copy of the list, etc.), targeting
// hrReportService.extractColumnAnswer directly - the one new real model
// call this fix adds. Everything downstream (resolveWantsAllColumns/
// isSingleSelfTarget, applying selectedNumbers/removeNumbers to
// DEFAULT_COLUMN_KEYS) is deterministic code, already covered at zero
// cost by check-hr-report-service.js's own deps.extractColumnAnswer test
// seam. Mirrors check-hr-report-scenarios.js's own conventions exactly
// (RUN_REAL_MODEL gate, pre-flight budget check, real cost line).
//
// Run with: RUN_REAL_MODEL=1 node scripts/check-hr-report-column-scenarios.js
// (needs ANTHROPIC_API_KEY_TEST in .env.local). Optionally
// SCENARIO_FILTER=<substring> to scope it.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

async function main() {
  const testBootstrap = require('./testBootstrap');
  await testBootstrap.setupTestEnvironment();
  const hrReportService = require('../src/aiAssistant/hrReportService');

  const filter = process.env.SCENARIO_FILTER || '';

  // The real question text the sender would have just been asked - the
  // tool's own description explicitly says "see the previous outgoing
  // message in the conversation history", so a realistic scenario needs
  // it present, not an empty history.
  const COLUMN_QUESTION_HISTORY = [
    { direction: 'out', text: hrReportService.buildColumnQuestionText('banglish'), ts: Date.now() - 10000 }
  ];

  const SCENARIOS = [
    {
      name: 'item 2 LIVE BUG, exact phrasing - "Sobkota jeta bolle" ("all of what I said") is understood as wantsAll, never "genuinely unclear"',
      text: 'Sobkota jeta bolle',
      runs: 3,
      check: (r) => r && r.understood === true && r.wantsAll === true
    },
    {
      name: 'item 2 LIVE BUG, exact phrasing - "All of the columns" is understood as wantsAll',
      text: 'All of the columns',
      runs: 3,
      check: (r) => r && r.understood === true && r.wantsAll === true
    },
    {
      name: 'item 2 LIVE BUG, exact phrasing - "Name ar designation" resolves to exactly the Name (2) and Designation (3) columns, never wantsAll and never a 3rd column',
      text: 'Name ar designation',
      runs: 3,
      check: (r) => r && r.understood === true && r.wantsAll !== true && Array.isArray(r.selectedNumbers) && r.selectedNumbers.length === 2 &&
        r.selectedNumbers.includes(2) && r.selectedNumbers.includes(3)
    },
    {
      name: 'item 2 - "Name chara sob" ("everything except Name") resolves via removeNumbers naming Name (2), never selectedNumbers',
      text: 'Name chara sob',
      runs: 3,
      check: (r) => r && r.understood === true && Array.isArray(r.removeNumbers) && r.removeNumbers.includes(2)
    }
  ].filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()));

  if (testBootstrap.shouldSkipRealModel && testBootstrap.shouldSkipRealModel()) {
    console.log('RUN_REAL_MODEL is not set (or ANTHROPIC_API_KEY_TEST is missing) - this suite is real-model-only, nothing safe to run. Set RUN_REAL_MODEL=1 and ANTHROPIC_API_KEY_TEST in .env.local (optionally SCENARIO_FILTER=<substring>).');
    testBootstrap.printRealApiCostLine({ count: 0, costUsd: 0 });
    process.exit(0); // the fake Upstash HTTP server setupTestEnvironment started never closes itself - without this, the process just hangs
  }
  const totalCalls = SCENARIOS.reduce((n, s) => n + (s.runs || 1), 0);
  testBootstrap.preflightRealModelBudgetCheck(totalCalls, { label: SCENARIOS.length + ' HR-report column-answer scenario(s), ' + totalCalls + ' total call(s) (some run more than once for reliability)' });

  let pass = 0, fail = 0;
  const failures = [];
  for (const s of SCENARIOS) {
    const runs = s.runs || 1;
    let runPass = 0;
    const runDetails = [];
    for (let i = 0; i < runs; i++) {
      try {
        const result = await hrReportService.extractColumnAnswer(s.text, COLUMN_QUESTION_HISTORY);
        if (s.check(result)) { runPass++; }
        else { runDetails.push('run ' + (i + 1) + ' got: ' + JSON.stringify(result)); }
      } catch (err) {
        runDetails.push('run ' + (i + 1) + ' threw: ' + err.message);
      }
    }
    if (runPass === runs) {
      pass++;
      console.log('[ok] ' + s.name + (runs > 1 ? ' (' + runPass + '/' + runs + ')' : ''));
    } else {
      fail++; failures.push(s.name + ' (' + runPass + '/' + runs + ')');
      console.log('[FAIL] ' + s.name + ' (' + runPass + '/' + runs + ')');
      runDetails.forEach((d) => console.log('    ' + d));
    }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' scenarios passed');
  if (fail) { console.log('Failed:'); failures.forEach((f) => console.log(' - ' + f)); }
  testBootstrap.printRealApiCostLine({});
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('SUITE CRASHED', e); process.exit(1); });
