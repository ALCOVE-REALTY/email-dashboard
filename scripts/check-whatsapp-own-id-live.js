// Live-data diagnostic for the "own Aadhaar/PAN" exception
// (whatsappAssistant.js) - split out of check-whatsapp-engine.js (2026-12,
// direct instruction) after it flaked under the full pre-push gate.
//
// ROOT CAUSE (confirmed, not a real app/test bug): this section's setup
// does a REAL Google Sheets read (employeeService.getEmployeeData(), via
// the real service-account client) to find an actual ACTIVE employee
// ("Ayan Biswas") with a real registered phone/Aadhaar/PAN on file - there
// is no fake/mocked directory to use instead, since the whole point of
// this section is proving the real phone-match gate against real data.
// That single live network call, made concurrently with ~80 other gate
// suites (several of which also read the real directory) under the full
// parallel pre-push gate, is exactly the shape CLAUDE.md's own gate-
// hardening rule already calls out as not belonging in a blocking gate -
// "a live-data check's own pass/fail can drift for reasons that have
// nothing to do with the change being pushed." Confirmed live: this
// suite passed clean on an immediate solo re-run with zero code changes,
// consistent with transient Sheets-API latency/contention under gate
// concurrency, not a real regression.
//
// Run by hand (or in CI without a human waiting on it): `npm run check:live`.
// Deliberately NOT in DETERMINISTIC_SUITES or UI_CHECKS in
// scripts/run-pre-push-checks.js - a real failure here is still a real
// bug worth fixing, just never a reason to block an unrelated push over a
// single noisy live-data result. See run-pre-push-checks.js's own header
// comment (and `npm run check:perf`'s identical reasoning for page-open
// timing) for the established convention this follows.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const whatsappAssistant = require('../src/aiAssistant/whatsappAssistant');
const whatsapp = require('../src/whatsappService');
const employeeService = require('../src/employeeService');
const testBootstrap = require('./testBootstrap');

let pass = 0;
let fail = 0;
let skipped = 0;
const failures = [];

function check(label, condition) {
  if (condition) {
    pass++;
    console.log('[ok]', label);
  } else {
    fail++;
    failures.push(label);
    console.log('[FAIL]', label);
  }
}

const TEST_TIMEOUT_MS = 15000;
function withTimeout(label, fn) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('TIMED_OUT_AFTER_' + TEST_TIMEOUT_MS + 'MS')), TEST_TIMEOUT_MS);
    timer.unref();
  });
  return Promise.race([fn(), timeout]).finally(() => clearTimeout(timer));
}

async function checkAsync(label, fn) {
  try {
    const result = await withTimeout(label, fn);
    check(label, result);
  } catch (err) {
    if (err.message === 'SKIPPED_REAL_MODEL_CALL') {
      skipped++;
      console.log('[skip]', label, '(real-model call - set RUN_REAL_MODEL=1 and ANTHROPIC_API_KEY_TEST to run it)');
      return;
    }
    if (err.message && err.message.startsWith('TIMED_OUT_AFTER_')) {
      fail++;
      failures.push(label + ' (TIMED OUT after ' + (TEST_TIMEOUT_MS / 1000) + 's)');
      console.log('[FAIL]', label, '- TIMED OUT after ' + (TEST_TIMEOUT_MS / 1000) + 's');
      return;
    }
    fail++;
    failures.push(label + ' (threw: ' + err.message + ')');
    console.log('[FAIL]', label, '- threw:', err.message);
  }
}

(async () => {
  await testBootstrap.setupTestEnvironment();

  console.log('='.repeat(70));
  console.log('LIVE DIAGNOSTIC: own Aadhaar/PAN exception against the REAL employee directory (not part of the blocking gate - see this file\'s own header comment)');
  console.log('='.repeat(70));

  // Real directory record reused from the existing "Ayan Biswas"/"Ayan
  // Das" fixtures already established elsewhere in check-whatsapp-engine.js -
  // a REAL active employee with a REAL registered contactNumber/aadhar/pan
  // is the only way to test the actual phone-match gate end to end. The
  // real Aadhaar/PAN VALUE is never printed/logged by this test, and any
  // approval/notification/inbox-log entry this creates is swept up in a
  // finally block below, every time, pass or fail.
  //
  // FOUND LIVE (not a flake): this used to hardcode Ayan Biswas's phone
  // number as a literal ('919831919967') - the real directory's own data
  // for this employee changed at some point (their registered
  // contactNumber is now a different number), so the hardcoded literal
  // silently went stale and findEmployeeByPhone legitimately found
  // nothing, failing this whole section's setup check every time,
  // deterministically, not intermittently - "flaky" was the wrong read
  // on a real, reproducible bug. Looks the phone number up fresh, by
  // name, every run instead - resilient to the real directory's own data
  // changing again in the future, the same way a hardcoded phone number
  // never can be.
  const OWN_ID_REAL_PHONE = await (async () => {
    const { employees } = await employeeService.getEmployeeData();
    const emp = employees.find((e) => e.name === 'Ayan Biswas' && e.status === 'ACTIVE' && e.contactNumber);
    return emp ? whatsapp.normalizePhone(emp.contactNumber) : '919831919967'; // last-resort fallback if the record is ever missing entirely
  })();
  const ownIdEmp = await (async () => {
    const found = await whatsappAssistant.findEmployeeByPhone(OWN_ID_REAL_PHONE).catch(() => null);
    return found ? found.emp : null;
  })();
  check('setup: the real "Ayan Biswas" directory record is found by phone, is ACTIVE, and has both an Aadhar and PAN on file - otherwise this section cannot test the real gate', Boolean(ownIdEmp) && ownIdEmp.status === 'ACTIVE' && Boolean(ownIdEmp.aadhar) && Boolean(ownIdEmp.pan));

  async function cleanupOwnIdTestArtifacts() {
    try {
      const approvals = await whatsappAssistant.listPendingApprovals();
      for (const a of approvals) { if (a.sensitiveIdRequest && a.phone === OWN_ID_REAL_PHONE) await whatsappAssistant.removePendingApproval(a.id); }
    } catch (err) { /* best effort */ }
    try {
      const { Redis } = require('@upstash/redis');
      const redis = new Redis({
        url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
      });
      for (const key of ['subh-owner-notifications', 'wa-inbox-log']) {
        const raw = await redis.lrange(key, 0, 200);
        const parsed = raw.map((r) => (typeof r === 'string' ? JSON.parse(r) : r));
        const clean = parsed.filter((e) => !/Own .+ request|sent directly to .+ at their own registered number/.test(String(e.text || e.messageSummary || '')));
        if (clean.length !== parsed.length) {
          await redis.del(key);
          for (let i = clean.length - 1; i >= 0; i--) await redis.lpush(key, JSON.stringify(clean[i]));
        }
      }
    } catch (err) { /* best effort */ }
  }

  if (ownIdEmp) {
    const OWN_ID_LANG_INPUTS = {
      aadhar: [['banglish', 'amar Aadhaar number ta dao'], ['english', 'what is my Aadhaar number'], ['hinglish', 'mera Aadhaar number batao']],
      pan: [['banglish', 'amar PAN number ta dao'], ['english', 'what is my PAN number'], ['hinglish', 'mera PAN number batao']]
    };
    // Live review (confirmed by direct instruction - a deliberate reversal
    // of the earlier "always keep the approval card" decision): when all 3
    // conditions hold (own name/pronoun, sender's number IS the employee's
    // own registered number, employee ACTIVE), the value is sent DIRECTLY,
    // no approval card at all - the ONLY safeguard left is the audit trail
    // (logged via the exact same executeApprovalSend path a manual
    // approval would have used, so it still never writes the real value
    // anywhere, and still respects draft mode / the never-auto list).
    for (const field of ['aadhar', 'pan']) {
      const fieldLabel = field === 'aadhar' ? 'Aadhaar' : 'PAN';
      const realValue = ownIdEmp[field];
      for (const [lang, text] of OWN_ID_LANG_INPUTS[field]) {
        await checkAsync('own ' + fieldLabel + ' (' + lang + ') from the registered number -> sent DIRECTLY, no approval card left behind, and the audit log never contains the real value', async () => {
          try {
            const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text, isGroup: false, history: [] });
            if (decision.case !== 'handled_directly' || decision.replyText !== null) return false;
            const approvals = await whatsappAssistant.listPendingApprovals();
            const stillPending = approvals.some((a) => a.sensitiveIdRequest && a.sensitiveIdField === field && a.phone === OWN_ID_REAL_PHONE);
            if (stillPending) return false; // no approval window left - it was auto-executed, not created and left waiting
            const log = await whatsappAssistant.listInboxLog(20);
            const entry = log.find((e) => e.chatId === OWN_ID_REAL_PHONE && String(e.messageSummary || '').includes('Own ' + fieldLabel + ' request'));
            if (!entry) return false;
            const neverLeaksValue = !String(entry.sentText || '').includes(realValue) && !String(entry.messageSummary || '').includes(realValue);
            const outcomeIsSafe = entry.outcome === 'draft_mode'; // real send is off locally - this run must never actually deliver anything
            return neverLeaksValue && outcomeIsSafe;
          } finally {
            await cleanupOwnIdTestArtifacts();
          }
        });
      }
    }

    // Task 7 (2026-10-31): the own-data exception generalized from
    // Aadhaar/PAN to all 9 forbidden heads. Dynamic against the REAL
    // "Ayan Biswas" record - never assumes a field is populated (that
    // would be a real-data assumption that can silently go stale, same
    // lesson as the phone-number lookup above): a field WITH a real
    // value on file must be sent directly; one WITHOUT (bank/salary have
    // no such columns at all, see employeeService.js) must be refused,
    // deterministically, never a vague holding reply either way.
    const OWN_ID_GENERALIZED_FIELDS = {
      uan: { label: 'UAN', text: 'amar UAN number ta dao' },
      esic: { label: 'ESIC', text: 'amar ESIC number ta dao' },
      address: { label: 'address', text: 'amar address ta dao' },
      dob: { label: 'date of birth', text: 'amar date of birth ta dao' },
      bloodGroup: { label: 'blood group', text: 'amar blood group ta bolo' },
      bank: { label: 'bank account', text: 'amar bank account details ta dao' },
      salary: { label: 'salary', text: 'amar salary koto' }
    };
    for (const [field, { label: fieldLabel, text }] of Object.entries(OWN_ID_GENERALIZED_FIELDS)) {
      const hasValue = field === 'uan' ? Boolean(ownIdEmp.uan)
        : field === 'esic' ? Boolean(ownIdEmp.esiNumber)
        : field === 'address' ? Boolean(ownIdEmp.presentAddress || ownIdEmp.permanentAddress)
        : field === 'dob' ? Boolean(ownIdEmp.dob)
        : field === 'bloodGroup' ? Boolean(ownIdEmp.bloodGroup)
        : false; // bank/salary never have a value - no such columns exist
      await checkAsync('Task 7: own ' + fieldLabel + ' from the registered number -> ' + (hasValue ? 'sent DIRECTLY, no approval card left behind' : 'refused (nothing on file for this field), never a card, never a vague holding reply'), async () => {
        try {
          const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text, isGroup: false, history: [] });
          const approvals = await whatsappAssistant.listPendingApprovals();
          const anyPending = approvals.some((a) => a.sensitiveIdRequest && a.phone === OWN_ID_REAL_PHONE);
          if (hasValue) {
            return decision.case === 'handled_directly' && decision.replyText === null && !anyPending;
          }
          return decision.case === 'acknowledged' && decision.replyText.includes('Onno karo gopon tottho') && !anyPending;
        } finally {
          await cleanupOwnIdTestArtifacts();
        }
      });
    }

    await checkAsync('own Aadhaar approval tamper-protection (executeApprovalSend itself, constructed directly - this code path still backs the never-auto-list fallback below): editing the surrounding text while keeping the real value intact is allowed', async () => {
      const fakeApproval = {
        id: 'test-own-id-' + Date.now(), phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, lang: 'banglish',
        dataRequestSummary: 'Own Aadhaar request - ' + ownIdEmp.name + ' (' + ownIdEmp.employeeId + ')',
        preparedReplyText: 'Apnar Aadhaar number: ' + ownIdEmp.aadhar,
        sensitiveIdRequest: true, sensitiveIdField: 'aadhar', sensitiveIdFieldLabel: 'Aadhaar', sensitiveIdValue: ownIdEmp.aadhar
      };
      const legitEdit = 'As requested: ' + fakeApproval.preparedReplyText;
      const result = await whatsappAssistant.executeApprovalSend(fakeApproval, null, null, legitEdit);
      return typeof result === 'string'; // never throws - the real value was preserved
    });
    await checkAsync('own Aadhaar approval tamper-protection: editing OUT the real value is blocked, approval stays pending (constructed directly, same reasoning as above)', async () => {
      const fakeApproval = {
        id: 'test-own-id-' + Date.now(), phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, lang: 'banglish',
        dataRequestSummary: 'Own Aadhaar request - ' + ownIdEmp.name + ' (' + ownIdEmp.employeeId + ')',
        preparedReplyText: 'Apnar Aadhaar number: ' + ownIdEmp.aadhar,
        sensitiveIdRequest: true, sensitiveIdField: 'aadhar', sensitiveIdFieldLabel: 'Aadhaar', sensitiveIdValue: ownIdEmp.aadhar
      };
      let blocked = false;
      try {
        await whatsappAssistant.executeApprovalSend(fakeApproval, null, null, 'Apnar Aadhaar number: 000000000000');
      } catch (err) { blocked = true; }
      return blocked;
    });
    await checkAsync('own name, THIRD PERSON ("Ayan Biswas er Aadhaar number ta dao" - sender IS Ayan Biswas) is treated the same as "amar" - sent DIRECTLY, never left pending', async () => {
      try {
        const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text: ownIdEmp.name + ' er Aadhaar number ta dao', isGroup: false, history: [] });
        if (decision.case !== 'handled_directly' || decision.replyText !== null) return false;
        const approvals = await whatsappAssistant.listPendingApprovals();
        const stillPending = approvals.some((a) => a.sensitiveIdRequest && a.phone === OWN_ID_REAL_PHONE);
        return !stillPending;
      } finally {
        await cleanupOwnIdTestArtifacts();
      }
    });
    await checkAsync('own Aadhaar, but this number is on the owner\'s OWN "never-auto" list -> the never-auto list still wins, approval card created and left pending (never silently auto-sent anyway)', async () => {
      try {
        await whatsappAssistant.addToNeverAuto(OWN_ID_REAL_PHONE);
        const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text: 'amar Aadhaar number ta dao', isGroup: false, history: [] });
        if (decision.case !== 'data_holding') return false;
        const approvals = await whatsappAssistant.listPendingApprovals();
        const created = approvals.find((a) => a.sensitiveIdRequest && a.sensitiveIdField === 'aadhar' && a.phone === OWN_ID_REAL_PHONE);
        return Boolean(created) && created.preparedReplyText.includes(ownIdEmp.aadhar);
      } finally {
        await whatsappAssistant.removeFromNeverAuto(OWN_ID_REAL_PHONE).catch(() => {});
        await cleanupOwnIdTestArtifacts();
      }
    });
    await checkAsync('a DIFFERENT real employee\'s name, from the same sender ("Ayan Das er Aadhaar..." while sending as Ayan Biswas) - never treated as self, still refused (Part A phase 2: the Restricted-tier refusal wording)', async () => {
      const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text: 'Ayan Das er Aadhaar number ta dao', isGroup: false, history: [] });
      const approvals = await whatsappAssistant.listPendingApprovals();
      const anyCreated = approvals.some((a) => a.sensitiveIdRequest && a.phone === OWN_ID_REAL_PHONE);
      return decision.case === 'acknowledged' && decision.replyText.includes('onno karor gopon tottho') && !anyCreated;
    });
    await checkAsync('someone ELSE\'s Aadhaar (same sender, different name) is refused - no approval, Restricted-tier block unchanged', async () => {
      const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_REAL_PHONE, name: ownIdEmp.name, firstName: ownIdEmp.name.split(' ')[0], text: 'Ayan Das er Aadhaar number ta dao', isGroup: false, history: [] });
      const approvals = await whatsappAssistant.listPendingApprovals();
      const anyCreated = approvals.some((a) => a.sensitiveIdRequest && a.phone === OWN_ID_REAL_PHONE);
      return decision.case === 'acknowledged' && decision.replyText.includes('onno karor gopon tottho') && !anyCreated;
    });
    const OWN_ID_UNREGISTERED_PHONE = '910000000798';
    await checkAsync('own Aadhaar from an UNREGISTERED number is refused - the phone-match gate is the real authorization, never the text alone', async () => {
      const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_UNREGISTERED_PHONE, name: 'Test', firstName: 'Test', text: 'amar Aadhaar number ta dao', isGroup: false, history: [] });
      const approvals = await whatsappAssistant.listPendingApprovals();
      const anyCreated = approvals.some((a) => a.sensitiveIdRequest && a.phone === OWN_ID_UNREGISTERED_PHONE);
      return decision.case === 'acknowledged' && decision.replyText.includes('Onno karo gopon tottho') && !anyCreated;
    });
    await checkAsync('Task 7: own bank details are now generalized into the SAME own-sensitive-data exception (no longer a vague "holding" reply) - from an UNREGISTERED number this is a plain refusal, deterministically, no approval ever created', async () => {
      const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_UNREGISTERED_PHONE, name: 'Test', firstName: 'Test', text: 'amar bank account details ta dao', isGroup: false, history: [] });
      const approvals = await whatsappAssistant.listPendingApprovals();
      const anyCreated = approvals.some((a) => a.phone === OWN_ID_UNREGISTERED_PHONE);
      return decision.case === 'acknowledged' && decision.replyText.includes('Onno karo gopon tottho') && !anyCreated;
    });
    await checkAsync('Task 7 LOCKED SCENARIO: own salary from a non-matching number -> refusal (never a card, never a vague holding reply)', async () => {
      const decision = await whatsappAssistant.decideAutoReply({ phone: OWN_ID_UNREGISTERED_PHONE, name: 'Test', firstName: 'Test', text: 'amar salary koto', isGroup: false, history: [] });
      const approvals = await whatsappAssistant.listPendingApprovals();
      const anyCreated = approvals.some((a) => a.phone === OWN_ID_UNREGISTERED_PHONE);
      return decision.case === 'acknowledged' && decision.replyText.includes('Onno karo gopon tottho') && !anyCreated;
    });
    await whatsappAssistant.resetFollowupCount(OWN_ID_UNREGISTERED_PHONE).catch(() => {});
  }

  // Moved here from check-whatsapp-engine.js (2026-12, flaky fix) - real HR-sheet data checks.
  await checkAsync('findOwnerEmployeeRecord resolves to the owner\'s OWN record (Subhodeep Kundu Chowdhury), never a different employee - even though a plain exact-match on the LOGIN email (manager.hr@alcoverealty.in) would hit Radha Biswas Bhattacharjee\'s own "Email ID- Official" column instead', async () => {
    const owner = await employeeService.findOwnerEmployeeRecord();
    return Boolean(owner) && owner.name === 'Subhodeep Kundu Chowdhury' && owner.email === 'subhodeep@alcoverealty.in' && owner.name !== 'Radha Biswas Bhattacharjee';
  });
  await checkAsync('REGRESSION GUARD: confirms the live incident\'s own root cause is still real data, not a stale assumption - a plain exact-match on the shared login email still resolves to the OTHER employee, proving findOwnerEmployeeRecord\'s own resolveAdminEmail-based approach is doing real, necessary work here', async () => {
    const { employees } = await employeeService.getEmployeeData();
    const byLoginEmail = employees.find((e) => e.email && e.email.toLowerCase() === 'manager.hr@alcoverealty.in');
    return Boolean(byLoginEmail) && byLoginEmail.name !== 'Subhodeep Kundu Chowdhury';
  });


  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) {
    console.log('Failed checks:');
    failures.forEach((f) => console.log(' -', f));
  }
  if (skipped) console.log('Skipped ' + skipped + ' real-model tests (run with RUN_REAL_MODEL=1 and ANTHROPIC_API_KEY_TEST set)');
  testBootstrap.printRealApiCostLine();
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error('SUITE CRASHED', err);
  process.exit(1);
});
