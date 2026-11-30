// Real-model scenario runner for UI fix (2026-11), direct instruction,
// items 1 and 5 - own-record derived facts (age/years of service/etc.)
// and the bare-follow-up clarifying question. Both are deterministic
// (keyword/regex detection + code-computed values) - the ONLY real-model
// involvement in either path is detectLangSmart's own language detection,
// already exercised everywhere else in this codebase. These scenarios
// confirm decideAutoReply's own END-TO-END wiring picks the right
// language for a live-sounding message in each new path, not a NEW
// extraction surface the way check-hr-report-scenarios.js/check-hr-
// report-column-scenarios.js test real new model fields.
//
// Run with: RUN_REAL_MODEL=1 node scripts/check-whatsapp-followup-scenarios.js
// (needs ANTHROPIC_API_KEY_TEST in .env.local). Optionally
// SCENARIO_FILTER=<substring> to scope it.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

async function main() {
  const testBootstrap = require('./testBootstrap');
  await testBootstrap.setupTestEnvironment();
  const whatsappAssistant = require('../src/aiAssistant/whatsappAssistant');
  const hrReportService = require('../src/aiAssistant/hrReportService');

  const filter = process.env.SCENARIO_FILTER || '';
  const FOLLOWUP_TEST_PHONE = '910000005701';
  // Radha Biswas Bhattacharjee - real, ACTIVE, reused from check-whatsapp-
  // engine.js's own official-tier tests (the established real-employee
  // fixture this file already relies on elsewhere).
  const REAL_EMPLOYEE_PHONE = '919230964121';

  const SCENARIOS = [
    {
      name: 'item 1 - a live-sounding Banglish "Amar age koto?" is answered directly from the sender\'s own DOB, in Banglish (never "I don\'t have the info"/"sent to Subhodeep")',
      runs: 3,
      setup: async () => REAL_EMPLOYEE_PHONE,
      run: async (phone) => whatsappAssistant.decideAutoReply({ phone, name: 'Tester', firstName: 'Tester', text: 'Amar age koto?', isGroup: false, history: [] }),
      // Accepts EITHER the real "boyosh ekhon ..." answer OR the "no data
      // on file" reply (if this employee's DOB happens to be missing from
      // the live sheet) - both are correct deterministic outcomes of the
      // SAME code path; this scenario is about language detection/routing
      // (the one real-model-dependent part), never about the sheet
      // happening to have complete data for this one employee.
      // handleOwnDerivedFactRequest's own case value is 'handled_directly'
      // (never 'acknowledged') - confirmed against the real output of this
      // exact scenario, which was already answering correctly. The
      // positive "boyosh" match alone already proves the fix (the old
      // live bug's reply never contained real age text at all) - there is
      // no separate "mentions Subhodeep" check here, since the ONE-PER-DAY
      // identity disclosure prefix ("Ami SUBH, Subhodeep-er HR
      // Assistant...") legitimately contains "Subhodeep" on its own and
      // has nothing to do with the old escalation bug.
      check: (d) => d && d.case === 'handled_directly' && Boolean(d.replyText) &&
        (/boyosh/i.test(d.replyText) || d.replyText.includes('data file-e nei'))
    },
    {
      name: 'item 5 - a live-sounding bare "tahole" WITH a recent last report on file gets the fixed clarifying question, correctly detected as Banglish',
      runs: 3,
      setup: async () => {
        await hrReportService.saveLastReportSelection(FOLLOWUP_TEST_PHONE, { targetsFilters: [{}], columnKeys: ['name', 'designation'], lang: 'banglish', format: 'pdf', groupKeys: [], sortColumnKey: null, sortDirection: null, filterOnlyPersonalKeys: [], landscape: true, style: null });
        return FOLLOWUP_TEST_PHONE;
      },
      run: async (phone) => whatsappAssistant.decideAutoReply({ phone, name: 'Tester', firstName: 'Tester', text: 'tahole', isGroup: false, history: [{ direction: 'in', text: 'Civil dept-er staff list dao', ts: Date.now() - 60000 }, { direction: 'out', text: '[report document sent]', ts: Date.now() - 50000 }] }),
      check: (d) => d && d.case === 'acknowledged' && Boolean(d.replyText) && d.replyText.includes(whatsappAssistant.BARE_FOLLOWUP_CLARIFY_TEXT.banglish)
    }
  ].filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()));

  if (testBootstrap.shouldSkipRealModel && testBootstrap.shouldSkipRealModel()) {
    console.log('RUN_REAL_MODEL is not set (or ANTHROPIC_API_KEY_TEST is missing) - this suite is real-model-only, nothing safe to run. Set RUN_REAL_MODEL=1 and ANTHROPIC_API_KEY_TEST in .env.local (optionally SCENARIO_FILTER=<substring>).');
    testBootstrap.printRealApiCostLine({ count: 0, costUsd: 0 });
    process.exit(0); // the fake Upstash HTTP server setupTestEnvironment started never closes itself - without this, the process just hangs
  }
  const totalCalls = SCENARIOS.reduce((n, s) => n + (s.runs || 1), 0);
  testBootstrap.preflightRealModelBudgetCheck(totalCalls, { label: SCENARIOS.length + ' follow-up/own-record scenario(s), ' + totalCalls + ' total call(s) (some run more than once for reliability)' });

  let pass = 0, fail = 0;
  const failures = [];
  for (const s of SCENARIOS) {
    const runs = s.runs || 1;
    let runPass = 0;
    const runDetails = [];
    for (let i = 0; i < runs; i++) {
      try {
        const phone = await s.setup();
        const result = await s.run(phone);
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
