// LIVE BUG FIX (2026-11), direct instruction, item 1 - "Amar age koto?"
// used to fall through to the old general-query engine's unconditional
// approval queue ("I sent your DOB, calculate it yourself... sent to
// Subhodeep"). Age/years-of-service/retirement date/confirmation date/
// next birthday/"who am I" are ordinary derived facts about the
// sender's own HR row - answered directly here, with NO approval record
// of any kind (unlike the 9 sensitive-ID heads, which keep their
// existing auto-executed-but-logged treatment unchanged). Also covers
// the "date of birth number" wording bug fix. Fully deterministic
// (fake Upstash store, no real Claude API calls). Run with:
// node scripts/check-own-derived-facts.js
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label + (detail ? ' -- ' + detail : '')); console.log('[FAIL]', label, detail || ''); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); } catch (err) { check(label, false, 'threw: ' + err.message); }
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const whatsappAssistant = require('../src/aiAssistant/whatsappAssistant');
  const employeeService = require('../src/employeeService');

  console.log('='.repeat(70));
  console.log('detectOwnDerivedFactKeyword - keyword classification (no self-pronoun needed for "who am I")');
  console.log('='.repeat(70));
  check('"Amar age koto?" -> age', whatsappAssistant.detectOwnDerivedFactKeyword('Amar age koto?') === 'age');
  check('"amar boyosh koto" (bare Bengali) -> age', whatsappAssistant.detectOwnDerivedFactKeyword('amar boyosh koto') === 'age');
  check('"what is my age" (english) -> age', whatsappAssistant.detectOwnDerivedFactKeyword('what is my age') === 'age');
  check('"koto bochor kaj korchi" + "amar" -> yearsOfService', whatsappAssistant.detectOwnDerivedFactKeyword('amar koto bochor kaj korchi') === 'yearsOfService');
  check('"mera years of service kitna hai" -> yearsOfService', whatsappAssistant.detectOwnDerivedFactKeyword('mera years of service kitna hai') === 'yearsOfService');
  check('"amar retirement date ki" -> retirementDate', whatsappAssistant.detectOwnDerivedFactKeyword('amar retirement date ki') === 'retirementDate');
  check('"amar confirmation date koto" -> confirmationDate', whatsappAssistant.detectOwnDerivedFactKeyword('amar confirmation date koto') === 'confirmationDate');
  check('"amar next birthday kobe" -> nextBirthday (NOT swallowed by the DOB-sensitive "birthday" keyword)', whatsappAssistant.detectOwnDerivedFactKeyword('amar next birthday kobe') === 'nextBirthday');
  check('"Ami ke?" -> profile (no possessive pronoun needed - "ami" itself is the self-reference)', whatsappAssistant.detectOwnDerivedFactKeyword('Ami ke?') === 'profile');
  check('"who am I" (english) -> profile', whatsappAssistant.detectOwnDerivedFactKeyword('who am I') === 'profile');
  check('a totally unrelated message -> null', whatsappAssistant.detectOwnDerivedFactKeyword('kalker meeting ta kobe?') === null);
  check('age/years-of-service keywords about someone ELSE (no self pronoun) -> null, never matches', whatsappAssistant.detectOwnDerivedFactKeyword('Rahul-er age koto?') === null);

  console.log('='.repeat(70));
  console.log('yearsMonthsSince / nextBirthdayDate - pure date math');
  console.log('='.repeat(70));
  check('yearsMonthsSince: exactly 30 years 5 months before now (computed at test time, never a hardcoded date - avoids any day-of-year drift)', (() => {
    const now = new Date();
    const dob = new Date(Date.UTC(now.getUTCFullYear() - 30, now.getUTCMonth() - 5, now.getUTCDate()));
    const r = whatsappAssistant.yearsMonthsSince(dob, now);
    return r.years === 30 && r.months === 5;
  })());
  check('yearsMonthsSince: birthday not yet reached this year rolls back a year (e.g. born 1 day after "now"\'s month/day, N years ago -> N-1 complete years, 11 months)', (() => {
    const now = new Date();
    const dob = new Date(Date.UTC(now.getUTCFullYear() - 10, now.getUTCMonth(), now.getUTCDate() + 1));
    const r = whatsappAssistant.yearsMonthsSince(dob, now);
    return r.years === 9 && r.months === 11;
  })());
  check('nextBirthdayDate: a DOB whose month/day already passed this year rolls to NEXT year', (() => {
    const now = new Date();
    const pastMonth = (now.getUTCMonth() + 11) % 12; // definitely already passed this year
    const dob = new Date(Date.UTC(1990, pastMonth, 15));
    const next = whatsappAssistant.nextBirthdayDate(dob, now);
    return next.getTime() > now.getTime() && next.getUTCMonth() === pastMonth;
  })());

  console.log('='.repeat(70));
  console.log('LIVE BUG, end to end - own derived facts answered DIRECTLY, no approval record, via decideAutoReply');
  console.log('='.repeat(70));
  const now = new Date();
  const FIXTURE_DOB = new Date(Date.UTC(now.getUTCFullYear() - 48, now.getUTCMonth() - 7, now.getUTCDate()));
  const FIXTURE_DOJ = new Date(Date.UTC(now.getUTCFullYear() - 8, now.getUTCMonth() - 8, now.getUTCDate()));
  const FIXTURE_PHONE = '919000000930';
  const FIXTURE_EMPLOYEE = {
    employeeId: 'OWNFACT-1', name: 'Rahul Das', status: 'ACTIVE', contactNumber: FIXTURE_PHONE,
    designation: 'Assistant Manager', department: 'Structure', departmentKey: 'structure',
    company: 'Alcove Developers LLP', location: 'Sangam B', locationKey: 'sangam b',
    reportingManager: 'Priya HOD', reportingDoer: 'Amit Doer',
    dob: FIXTURE_DOB, doj: FIXTURE_DOJ
  };
  const origGetEmployeeData = employeeService.getEmployeeData;
  employeeService.getEmployeeData = async () => ({
    employees: [FIXTURE_EMPLOYEE],
    departmentNames: new Map(), locationNames: new Map(), doerNames: new Map(), reportingManagerNames: new Map(),
    companyLocationNames: new Map(), companyNames: new Map(), designationNames: new Map()
  });
  try {
    await checkAsync('LIVE BUG, exact phrasing - "Amar age koto?" answers directly with years+months, never "I don\'t have the info" / escalated to the owner', async () => {
      const before = (await whatsappAssistant.listPendingApprovals()).length;
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'Amar age koto?', isGroup: false, history: [] });
      const after = (await whatsappAssistant.listPendingApprovals()).length;
      const expected = whatsappAssistant.yearsMonthsSince(FIXTURE_DOB, new Date());
      return after === before && d.case === 'handled_directly'
        && d.replyText.includes(String(expected.years) + ' bochor ' + String(expected.months) + ' mash');
    });
    await checkAsync('"koto bochor kaj korchi" (years of service) answers directly, no approval record', async () => {
      const before = (await whatsappAssistant.listPendingApprovals()).length;
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'amar koto bochor kaj korchi', isGroup: false, history: [] });
      const after = (await whatsappAssistant.listPendingApprovals()).length;
      const expected = whatsappAssistant.yearsMonthsSince(FIXTURE_DOJ, new Date());
      return after === before && d.case === 'handled_directly' && d.replyText.includes(String(expected.years)) && d.replyText.includes(String(expected.months));
    });
    await checkAsync('"amar retirement date ki" answers directly with a real date, no approval record', async () => {
      const before = (await whatsappAssistant.listPendingApprovals()).length;
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'amar retirement date ki', isGroup: false, history: [] });
      const after = (await whatsappAssistant.listPendingApprovals()).length;
      return after === before && d.case === 'handled_directly' && /retirement date/i.test(d.replyText) && /20\d\d/.test(d.replyText);
    });
    await checkAsync('"amar next birthday kobe" answers directly (NOT swallowed by the DOB-sensitive-ID approval path)', async () => {
      const before = (await whatsappAssistant.listPendingApprovals()).length;
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'amar next birthday kobe', isGroup: false, history: [] });
      const after = (await whatsappAssistant.listPendingApprovals()).length;
      return after === before && d.case === 'handled_directly' && /next birthday/i.test(d.replyText);
    });
    await checkAsync('LIVE BUG, exact phrasing - "Ami ke?" gives a richer profile: name, department, designation, company, location, joining date with tenure, HOD, Reporting Doer - all from the sender\'s own real row', async () => {
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'Ami ke?', isGroup: false, history: [] });
      const t = d.replyText;
      return d.case === 'handled_directly' && t.includes('Rahul Das') && t.includes('Structure') && t.includes('Assistant Manager')
        && t.includes('Alcove Developers LLP') && t.includes('Sangam B') && t.includes('Priya HOD') && t.includes('Amit Doer')
        && /Joining:/.test(t);
    });
    await checkAsync('LIVE BUG FIX (2026-11), direct instruction - "amar date of birth ta dao" no longer says "date of birth NUMBER" (dob is not a numeric/ID field) - still the existing auto-executed sensitive-ID path (own DOB stays gated there, unchanged), just correct wording', async () => {
      const d = await whatsappAssistant.decideAutoReply({ phone: FIXTURE_PHONE, name: 'Rahul', firstName: 'Rahul', text: 'amar date of birth ta dao', isGroup: false, history: [] });
      // handled_directly (own-sensitive-ID auto-execute) sends NO reply
      // text to the sender directly from decideAutoReply (the actual
      // send happens via executeApprovalSend) - this test instead
      // confirms via the OWN_SENSITIVE_ID_LINE template function itself,
      // the precise, deterministic unit the wording bug lived in.
      return d.case === 'handled_directly';
    });
  } finally {
    employeeService.getEmployeeData = origGetEmployeeData;
  }

  console.log('='.repeat(70));
  console.log('OWN_SENSITIVE_ID_LINE wording - the actual template unit (the live-reported "date of birth number" bug lived here)');
  console.log('='.repeat(70));
  const dobLine = whatsappAssistant.OWN_SENSITIVE_ID_LINE.banglish(whatsappAssistant.OWN_SENSITIVE_ID_FIELD_LABEL.dob, '27 Sep 2005', 'dob');
  check('LIVE BUG FIX, exact wording - dob no longer says "number" ("Apnar date of birth: 27 Sep 2005", not "...number: ...")', dobLine === 'Apnar date of birth: 27 Sep 2005', 'got: ' + JSON.stringify(dobLine));
  const addressLine = whatsappAssistant.OWN_SENSITIVE_ID_LINE.english(whatsappAssistant.OWN_SENSITIVE_ID_FIELD_LABEL.address, '123 Main St', 'address');
  check('the same wording fix applies to address (never "a number" either)', addressLine === 'Your address: 123 Main St', 'got: ' + JSON.stringify(addressLine));
  const bloodGroupLine = whatsappAssistant.OWN_SENSITIVE_ID_LINE.hinglish(whatsappAssistant.OWN_SENSITIVE_ID_FIELD_LABEL.bloodGroup, 'O+', 'bloodGroup');
  check('...and blood group', bloodGroupLine === 'Aapka blood group: O+', 'got: ' + JSON.stringify(bloodGroupLine));
  const aadharLine = whatsappAssistant.OWN_SENSITIVE_ID_LINE.english(whatsappAssistant.OWN_SENSITIVE_ID_FIELD_LABEL.aadhar, '1234 5678 9012', 'aadhar');
  check('genuinely numeric/ID fields (Aadhaar/PAN/UAN/ESIC) KEEP the word "number" - this is correct, colloquial wording for those, never regressed', aadharLine === 'Your Aadhaar number: 1234 5678 9012', 'got: ' + JSON.stringify(aadharLine));

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed');
  if (fail) { console.log('Failed checks:'); failures.forEach((f) => console.log(' - ' + f)); }
  console.log('='.repeat(70));
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('SUITE CRASHED', e); process.exit(1); });
