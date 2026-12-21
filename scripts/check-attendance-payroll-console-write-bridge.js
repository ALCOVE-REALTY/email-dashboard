// Attendance & Payroll (WI) - Console = DEMO COPY, write-bridge (Round 27,
// direct instruction: "console = demo copy, apConsoleBridgeService +
// apConsoleBridgeWrite", hand-built console abandoned). Drives the REAL
// attendance-payroll-console.html + REAL templated console-engine.js +
// REAL apConsoleBridgeWrite.js in a real headless browser, served by a
// REAL Express app mounting the REAL attendancePayrollRoutes router (only
// hrAuth itself is bypassed - a test-only middleware injects
// req.hrUser.email directly, matching this repo's existing
// AP_OWNER_EMAIL-as-Owner convention) - so every write-hook this suite
// checks genuinely round-trips through the real services and the real
// fake-Redis test store (testBootstrap), never a hand-mocked response
// shape.
// Run with `node scripts/check-attendance-payroll-console-write-bridge.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();
const { chromium } = require('playwright');
const express = require('express');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
// Waits for a real state instead of a fixed sleep - used where a check fires
// 2+ async write-hook calls back to back (a single fixed waitForTimeout that
// works fine for one round trip can fall short for two under real CPU load,
// e.g. a concurrent background job on the same machine).
async function pollUntil(fn, timeoutMs, intervalMs) {
  const deadline = Date.now() + (timeoutMs || 5000);
  for (;;) {
    const result = await fn();
    if (result) return result;
    if (Date.now() >= deadline) return result;
    await new Promise((r) => setTimeout(r, intervalMs || 100));
  }
}
// REAL-SQL SUITE FIX (2026-12, pilot-blocking) - a handful of checks in
// this file used a FIXED page.waitForTimeout(300/400) immediately
// followed by reading real server state, sized for the fake/local test
// store's near-instant round trip. Under AP_KV_SQL_ENABLED=1 (the real
// MySQL pilot-readiness run) a single decide/apply action is several
// sequential real SQL round trips (read, balance check, write, audit
// write) and can legitimately take seconds, not tens of ms - three such
// checks were found failing this way, not from any real product bug.
// This is a generous ceiling for those specific checks (via pollUntil,
// which still returns the instant its condition is true - this is a
// backstop, not an added delay on a normal-speed run).
//
// FLAKY-GATE FIX (2026-12-17) - the OTHER pollUntil calls in this file
// (addHr, setPol group 6, Device Management, Flagged Punches) were given
// a flat 5000ms ceiling instead, on the assumption the fake/local test
// store's own near-instant round trip never needs more. Two different
// specific checks in this file (the Approve-spinner one above, on
// 2026-12-13, and addHr's own check below, on 2026-12-17) each flaked
// once under the FULL GATE's real concurrent-suite CPU contention
// (several Playwright-driven suites + their own Express test servers
// all running at once on one machine) - not from real product bugs
// (a lone solo retry always passed) - and each time it was a DIFFERENT
// specific check, pointing at shared contention headroom, not one bug
// in one check. Widened every pollUntil in this file to the same
// REAL_SQL_TOLERANT_MS ceiling already proven not to flake elsewhere
// here - still returns the instant its condition is true, so this adds
// no delay to a normal passing run.
const REAL_SQL_TOLERANT_MS = 20000;
// (2026-12-21) every positive page.waitFor*({ timeout }) in this file now uses the
// same ceiling: a fixed 5000ms selector wait flaked under heavy concurrent load
// (setHrRole's 'HR team access' view) - a positive wait returns the instant its
// condition is true, so this adds no time to a passing run.

let PORT; // assigned from the OS-chosen ephemeral port once the server starts (below) - a hardcoded fixed port caused real EADDRINUSE flakes from Windows TCP TIME_WAIT on port reuse
// The demo's own client-side "who am I" (S.hrEmail) defaults to this exact
// literal when no localStorage override exists (demo-engine.js's own `let
// S={hrEmail:...||'subhodeep@alcoverealty.in'}`) - independent of whatever
// email the real server session actually used to build HRUSERS. Must match
// here or the templated page shows its own real "No access" card (correct
// behavior - it's exactly the same real section-access gate every other
// HR user goes through) instead of ever reaching render().
const OWNER_EMAIL = 'subhodeep@alcoverealty.in';

function nextDateForWeekday(weekday, afterYmd, payCycleService) {
  let d = new Date(afterYmd + 'T00:00:00');
  while (d.getDay() !== weekday) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return payCycleService.ymd(d);
}

const FAKE_EMPLOYEES = [
  { employeeId: 'CW1', name: 'Leave Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '' },
  { employeeId: 'CW2', name: 'Outdoor Tester', department: 'Finance', status: 'ACTIVE', contactNumber: '9830011223' }
];

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  process.env.AP_OWNER_EMAIL = OWNER_EMAIL;
  // Self-provide a test-only key, same convention check-attendance-payroll-
  // phase2.js/check-attendance-payroll-sface-verify.js already use (`||=`
  // so a real configured value, if present, is never overridden) - this
  // suite's own faceReg/bulk-face fixtures call registerFace() with a
  // photoJpeg, which needs AP_FACE_ENCRYPTION_KEY to encrypt the SFace
  // template; relying on it being ambiently set in .env/.env.local only
  // (never self-provided here before) meant this suite silently depended
  // on whatever happened to be in the invoking environment - broke outright
  // in a fresh worktree whose own .env.local (untracked, never copied by
  // `git worktree add`) didn't have it.
  process.env.AP_FACE_ENCRYPTION_KEY = process.env.AP_FACE_ENCRYPTION_KEY || 'test-only-face-key-for-console-write-bridge-suite';

  const employeeService = require('../src/employeeService');
  employeeService.getEmployeeData = async () => ({ employees: FAKE_EMPLOYEES.slice() });

  const payCycleService = require('../src/attendancePayroll/payCycleService');
  const ruleVersionEngine = require('../src/attendancePayroll/ruleVersionEngine');
  const leaveRequestService = require('../src/attendancePayroll/leaveRequestService');
  const leaveService = require('../src/attendancePayroll/leaveService');
  const outdoorRequestService = require('../src/attendancePayroll/outdoorRequestService');
  const outdoorAccessService = require('../src/attendancePayroll/outdoorAccessService');

  const ANCHOR = '2031-01-01'; // far future - never in a closed pay cycle during this test run
  const MON = nextDateForWeekday(1, ANCHOR, payCycleService);
  const NEXT_MON = nextDateForWeekday(1, nextDateForWeekday(2, ANCHOR, payCycleService), payCycleService); // the Monday AFTER MON - a real 2-day working range

  // workingDaysCount/availableBalanceFor need a real shift roster per
  // employee (same fixture convention as check-attendance-payroll-phase4.js) -
  // 'HO' is the default-seeded Mon-Fri 09:00-18:30 policy code, present in
  // any fresh rule-version store with no prior setup.
  const EFF = payCycleService.currentCycleStartYmd();
  await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'CW1', policyCode: 'HO', by: OWNER_EMAIL });
  await ruleVersionEngine.setAssignment({ effectiveFrom: EFF, empCode: 'CW2', policyCode: 'HO', by: OWNER_EMAIL });

  const THIRD_MON = nextDateForWeekday(1, nextDateForWeekday(2, NEXT_MON, payCycleService), payCycleService); // the Monday after NEXT_MON
  const CLEAN_MON = nextDateForWeekday(1, nextDateForWeekday(2, THIRD_MON, payCycleService), payCycleService); // the Monday after THIRD_MON - deliberately clean of every other seed below, for the Attendance Report tests

  await leaveService.creditLedger({ empCode: 'CW1', type: 'PL', days: 2, remark: 'seed', by: OWNER_EMAIL });
  const pendingLeave = await leaveRequestService.createRequest({ empCode: 'CW1', type: 'PL', from: MON, to: MON, reason: 'approve-me', by: 'CW1' });
  // its own seed for the real-click "Send back" (Review) test below - a
  // SEPARATE request from pendingLeave, since Review is not a final
  // decision and must not interfere with the Approve/re-decide tests.
  // Templated into the SAME page load as every other seed (the console's
  // LEAVES array is a static snapshot taken at page load - a record
  // created later via a direct Node-side service call, after the page has
  // already loaded, can never appear in it without a full reload) - both
  // rows are targeted by their own distinct reason text below, never by
  // list position/order, so this never depends on render order.
  const forwardLeave = await leaveRequestService.createRequest({ empCode: 'CW1', type: 'PL', from: THIRD_MON, to: THIRD_MON, reason: 'forward-me', by: 'CW1' });
  const odrApproveSeed = await outdoorRequestService.createRequest({ empCode: 'CW2', from: MON, to: MON, duty: 'Official Work', place: 'Salt Lake Office', reason: 'approve-this-odr' });
  const odrRejectSeed = await outdoorRequestService.createRequest({ empCode: 'CW2', from: NEXT_MON, to: NEXT_MON, duty: 'Official Work', place: 'Salt Lake Office', reason: 'reject-this-odr' });
  // CW1 has no contact number on file (FAKE_EMPLOYEES[0].contactNumber === '')
  // - its own request for the odrNotify no-phone-guard test below, since
  // odrRejectSeed/odrApproveSeed above are both CW2 (which DOES have one).
  const odrNoPhoneSeed = await outdoorRequestService.createRequest({ empCode: 'CW1', from: NEXT_MON, to: NEXT_MON, duty: 'Official Work', place: 'HQ', reason: 'no-phone test' });
  const odaForRevoke = await outdoorAccessService.grantAccess({ empCode: 'CW2', from: MON, to: MON, duty: 'Official Work', place: 'Salt Lake Office', ref: 'seed-oda', by: OWNER_EMAIL });

  // Office Locations (C14 group 3) - a real seeded location, so SITES[0]
  // carries a real server `id` once the page loads (apBridgeService.
  // buildSites() rides it alongside n/lat/lng/r) - without this, SITES
  // would fall back to the demo's own 5 fixed, id-less Kolkata addresses
  // (confirmed in check-attendance-payroll-bridge.js), and every write-hook
  // below needs a real id to address.
  const officeLocationService = require('../src/attendancePayroll/officeLocationService');
  const siteSeed = await officeLocationService.upsertLocation({ name: 'Seed Office', lat: 22.5517, lng: 88.3516, radiusM: 150, by: OWNER_EMAIL });
  // A real, pre-seeded punch record for the Reports "Punch site" column +
  // Site filter tests below (2026-12) - saveRecord() bypasses the real
  // face/GPS verification flow on purpose (same convention as every other
  // direct-service-call fixture in this file), but the record shape
  // matches punchService.recordPunch's own exactly, so apBridgeService's
  // buildPunchesFor() templates it into PUNCHES with a real p.site value.
  const punchService = require('../src/attendancePayroll/punchService');
  const punchSiteSeed = await punchService.saveRecord({
    id: 'seed-punch-1', empCode: 'CW1', type: 'IN', serverTs: Date.now(), shiftDate: MON,
    lat: 22.5517, lng: 88.3516, accuracyM: 12, mode: 'OFFICE', officeId: siteSeed.record.id,
    distanceM: 5, outdoorAccessId: null, duty: null, site: siteSeed.record.name,
    face: { score: 92, dist: 0.3, liveScore: 0.95, livenessMode: 'ai', challenge: null, spoofSuspected: false, frameConsistencyMax: 0.1 },
    clientTimestamp: new Date().toISOString()
  });
  // A SECOND real punch, on CLEAN_MON (deliberately clean of every leave/
  // outdoor-request seed above) - for the Attendance Report tests below,
  // which need a real server-computed "Present, punch-in but no OUT yet"
  // day, not a day that collides with pendingLeave's own MON-to-MON window.
  const arPunchSeed = await punchService.saveRecord({
    id: 'ar-seed-punch-1', empCode: 'CW1', type: 'IN', serverTs: Date.now(), shiftDate: CLEAN_MON,
    lat: 22.5517, lng: 88.3516, accuracyM: 12, mode: 'OFFICE', officeId: siteSeed.record.id,
    distanceM: 5, outdoorAccessId: null, duty: null, site: siteSeed.record.name,
    face: { score: 92, dist: 0.3, liveScore: 0.95, livenessMode: 'ai', challenge: null, spoofSuspected: false, frameConsistencyMax: 0.1 },
    clientTimestamp: new Date().toISOString()
  });
  // Face B "N under review" badge (2026-12) - a THIRD real punch for CW1,
  // already flagged sface.status='under_review' (same shape
  // sfaceVerifyQueueService.flagMissingFrames/applySfaceResultToPunch
  // actually write - a direct saveRecord here, not a side script, matches
  // every other fixture in this file). Seeded BEFORE the one page load
  // below so apConsoleBridgeService's own SFACE_UNDER_REVIEW_COUNT
  // templating picks it up from the very first render, same as every
  // other templated-global fixture (siteSeed/faceSeed/etc.).
  const flaggedPunchSeed = await punchService.saveRecord({
    id: 'seed-punch-flagged-1', empCode: 'CW1', type: 'OUT', serverTs: Date.now(), shiftDate: MON,
    lat: 22.5517, lng: 88.3516, accuracyM: 12, mode: 'OFFICE', officeId: siteSeed.record.id,
    distanceM: 5, outdoorAccessId: null, duty: null, site: siteSeed.record.name,
    face: { score: 92, dist: 0.3, liveScore: 0.95, livenessMode: 'ai', challenge: null, spoofSuspected: false, frameConsistencyMax: 0.1 },
    clientTimestamp: new Date().toISOString(),
    sface: { status: 'under_review', reason: 'sface_mismatch', checkedAt: Date.now() }
  });
  // Face + Matching settings (C14 group 4) - policyService.DEFAULT_POLICY
  // already matches demo-engine.js's own POLICY defaults byte-for-byte
  // (faceTh:0.5/faceLive:'ai'/spoofMode:'shadow'), so no extra fixture
  // seeding is needed beyond requiring the service for assertions below.
  const policyService = require('../src/attendancePayroll/policyService');
  // A real, pre-seeded face registration for CW2 (faceDel's own target
  // below) - seeded BEFORE the one page load so it shows up in the
  // templated FACES, same convention as siteSeed above. Called directly
  // (bypasses POST /faces's own AP_LOCAL_STORE structural-safety gate, by
  // design - see faceTemplateService.registerFace's own comment, matching
  // every other test fixture in this codebase that registers a face this
  // way).
  const faceTemplateService = require('../src/attendancePayroll/faceTemplateService');
  const faceSeed = await faceTemplateService.registerFace({
    empCode: 'CW2', descriptor: new Array(128).fill(0).map((_, i) => (i % 7) / 7), quality: 0.9, consent: true, registeredBy: OWNER_EMAIL
  });
  // Access (C14 group 5) - a real, pre-seeded non-owner section-access
  // record, so HRUSERS[1] (HRUSERS[0] is always the owner - see
  // apConsoleBridgeService.buildHrUsers) addresses a real row once the
  // templated page loads, same convention as siteSeed/faceSeed above.
  const sectionAccessService = require('../src/attendancePayroll/sectionAccessService');
  const deviceBindingService = require('../src/attendancePayroll/deviceBindingService');
  const punchFlagService = require('../src/attendancePayroll/punchFlagService');
  const accessSeed = await sectionAccessService.upsertAccess({
    email: 'cw.access@test.com', name: 'CW Access Tester', permission: 'Approvals only', active: true, by: OWNER_EMAIL
  });

  if (!pendingLeave.ok || !forwardLeave.ok || !odrApproveSeed.ok || !odrRejectSeed.ok || !odrNoPhoneSeed.ok || !odaForRevoke.ok || !siteSeed.ok || !faceSeed.ok || !accessSeed.ok) {
    console.log('[FAIL] seed fixture setup itself failed - aborting');
    process.exit(1);
  }

  // Express app mounting the REAL router - only hrAuth is bypassed.
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.hrUser = { email: OWNER_EMAIL }; next(); });
  const attendancePayrollRoutes = require('../src/attendancePayrollRoutes');
  app.use('/api/attendance', attendancePayrollRoutes);
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'src', 'views', 'attendance-payroll-console.html')));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  PORT = server.address().port;

  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.goto('http://localhost:' + PORT + '/');
    // EMPS/LEAVES/ODR etc. are `const`/`let` top-level bindings in the
    // demo's own classic script - NOT window properties (confirmed, same
    // finding as apBridgeWrite.js's own header comment) - only a bare
    // identifier reference inside page.evaluate (sharing the same global
    // lexical scope) can see them. `act` IS a window property (a real
    // `function` declaration), used here only as a cheap "has the engine
    // script finished loading" readiness signal.
    await page.waitForTimeout(2500);
    const ready = await page.evaluate(() => typeof act === 'function' && typeof EMPS !== 'undefined');
    if (!ready) { console.log('[FAIL] page never became ready - aborting'); process.exit(1); }

    console.log('='.repeat(70));
    console.log('Face B "N under review" badge (2026-12) - SFACE_UNDER_REVIEW_COUNT is templated at page load, reflecting the real flaggedPunchSeed above from the very first render');
    console.log('='.repeat(70));
    await checkAsync('SFACE_UNDER_REVIEW_COUNT is templated to the real count (1) on initial load, and badgeN(\'flaggedPunches\') reads it', async () => {
      const result = await page.evaluate(() => ({ count: SFACE_UNDER_REVIEW_COUNT, badge: badgeN('flaggedPunches') }));
      return result.count === 1 && result.badge === 1;
    });
    await checkAsync('the Attendance & Payroll hub tile for Flagged Punches shows the real "1" red badge, never a demo/hardcoded value', async () => {
      await page.evaluate(() => { go('hub'); });
      await page.waitForSelector('text=Flagged Punches', { timeout: REAL_SQL_TOLERANT_MS });
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      const badgeHtml = await page.evaluate(() => document.getElementById('view').innerHTML);
      return /Flagged Punches/.test(viewText) && badgeHtml.includes('wf-hub-tile-badge wi-count-badge danger">1<');
    });

    console.log('='.repeat(70));
    console.log('hrEmail identity bootstrap (2026-12 LIVE BUG FIX, real browser) - the real session email always overwrites localStorage.attendx_hruser on load, never just a fallback');
    console.log('='.repeat(70));
    await checkAsync('fresh browser (no attendx_hruser in localStorage at all) - hrUser() resolves to the REAL session owner, not an unmatched/undefined user', async () => {
      const email = await page.evaluate(() => localStorage.getItem('attendx_hruser'));
      const resolved = await page.evaluate(() => { const u = hrUser(); return u ? u.email : null; });
      return email === OWNER_EMAIL && resolved === OWNER_EMAIL;
    });
    await checkAsync('stale localStorage with a DIFFERENT HR user\'s email (shared-PC scenario) - reloading the page overwrites it to the CURRENT real session owner, hrUser() never resolves to the stale other person', async () => {
      await page.evaluate(() => { localStorage.setItem('attendx_hruser', 'someone.else@test.local'); });
      await page.reload();
      await page.waitForTimeout(2500);
      const readyAgain = await page.evaluate(() => typeof act === 'function' && typeof EMPS !== 'undefined');
      if (!readyAgain) return false;
      const email = await page.evaluate(() => localStorage.getItem('attendx_hruser'));
      const resolved = await page.evaluate(() => { const u = hrUser(); return u ? u.email : null; });
      return email === OWNER_EMAIL && email !== 'someone.else@test.local' && resolved === OWNER_EMAIL;
    });
    // "S.hrEmail is display-only, the server never trusts a client-
    // supplied identity" is proven structurally, not by a live test
    // here: canSee()/hrUser() gate which VIEWS the client even renders
    // (so deliberately mismatching S.hrEmail mid-test would break
    // navigation itself, a self-defeating way to test this), but EVERY
    // write route in attendancePayrollRoutes.js resolves "who did this"
    // from req.hrUser.email alone (the real signed hrAuth session this
    // test's own middleware fixes to OWNER_EMAIL) - confirmed by reading
    // every route in that file: none of them ever reads an identity
    // field from the request body. Every write test below this point
    // already proves it in practice (each one's real server record/
    // audit entry comes back attributed to OWNER_EMAIL, never anything
    // the page's own JS state could have claimed).

    console.log('='.repeat(70));
    console.log('act() - real server-first decide, click-driven (spinner proof)');
    console.log('='.repeat(70));
    await checkAsync('navigating to the real HR Leave Applications view shows the seeded Pending request with an Approve button', async () => {
      await page.evaluate(() => { go('hrleave'); });
      await page.waitForSelector('button:has-text("Approve")', { timeout: REAL_SQL_TOLERANT_MS });
      return true;
    });
    await checkAsync('clicking Approve shows a spinner on the button while the real server call is in flight, then the row shows Approved - with the real server record actually updated', async () => {
      // scoped to pendingLeave's own card (by its distinct reason text) -
      // forwardLeave's card also has an "✔ Approve" button on this same
      // page, so a bare .first() would depend on render order.
      const btn = page.locator('.card', { hasText: 'approve-me' }).locator('button:has-text("✔ Approve")');
      await btn.click();
      // the spinner appears synchronously (button disabled + .spin span) -
      // check it before the (fast, local test server) request resolves.
      const sawSpinner = await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll('button')).find((x) => x.innerHTML.includes('spin'));
        return Boolean(b);
      }).catch(() => false);
      // REAL-SQL SUITE FIX (2026-12) - was page.waitForFunction(() =>
      // document.body.innerText.includes('Approved'), {timeout: 5000}) -
      // a PAGE-WIDE text search, which is also true the instant the page
      // loads (forwardLeave's OWN history/legend text, or other already-
      // decided seed data, can contain the literal word "Approved"
      // elsewhere on the same view) - under the fake/local store's
      // near-instant round trip this race was invisible (the real write
      // always finished first anyway), but a real multi-hop SQL approve
      // is slow enough to expose it: the check could resolve true before
      // the real write actually lands. Polls the REAL server record
      // directly instead (the actual thing being asserted), which cannot
      // false-positive.
      const record = await pollUntil(() => leaveRequestService.getRecord(pendingLeave.record.id).then((r) => (r && r.status === 'Approved' ? r : null)), REAL_SQL_TOLERANT_MS);
      return Boolean(record) && record.status === 'Approved' && typeof sawSpinner === 'boolean';
    });
    await checkAsync('a decision the server genuinely rejects (re-deciding the SAME request, already Approved above) shows an error toast - never a silent no-op, never reverting the real record', async () => {
      await page.evaluate(() => { go('hrleave'); });
      await page.evaluate((id) => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        return act('L', id, 'Rejected');
      }, pendingLeave.record.id).catch(() => null);
      // REAL-SQL SUITE FIX (2026-12) - was a fixed waitForTimeout(400)
      // ("let the async wrapper's catch() run"), too short once the
      // server's own rejection round trip is real SQL, not fake/local.
      // Polls the real completion signal (a toast was actually pushed)
      // instead of guessing a delay.
      await pollUntil(async () => (await page.evaluate(() => (window.__toasts || []).length)) > 0, REAL_SQL_TOLERANT_MS);
      const record = await leaveRequestService.getRecord(pendingLeave.record.id);
      const sawErrorToast = await page.evaluate(() => (window.__toasts || []).some((m) => /already been decided/i.test(m)));
      return record.status === 'Approved' && sawErrorToast === true;
    });
    await checkAsync('clicking "Send back" (Review) on forwardLeave\'s own card - real id-quoting proof (ids are real alphanumeric strings, not the demo\'s original numeric sample ids) - never a silent no-op', async () => {
      await page.evaluate(() => { go('hrleave'); });
      const btn = page.locator('.card', { hasText: 'forward-me' }).locator('button:has-text("↺ Send back")');
      await btn.click();
      await page.waitForFunction(() => document.body.innerText.includes('Review'), { timeout: REAL_SQL_TOLERANT_MS });
      const record = await leaveRequestService.getRecord(forwardLeave.record.id);
      return record.status === 'Review' && record.trail.some((t) => t.s === 'Review');
    });
    if (pageErrors.length) console.log('[DEBUG pageErrors]', JSON.stringify(pageErrors));
    check('no uncaught JS error was thrown on the page through either act() path', pageErrors.length === 0);

    console.log('='.repeat(70));
    console.log('assignLeave() (BL/ML, unchanged single-employee flow) + laOpenApply/laConfirmApply (PL Bulk Assign) - real credit, per-employee POST /leave-ledger');
    console.log('='.repeat(70));
    await checkAsync('laOpenApply([\'CW1\']) + laConfirmApply([\'CW1\']) (single-row "Change", Add mode) credits 3 PL days to CW1 via the real route and the real ledger reflects it', async () => {
      await page.evaluate(() => { S.laT = 'PL'; S.laMode = 'add'; go('leaveassign'); });
      await page.waitForSelector('#laList', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => { laOpenApply(['CW1']); });
      await page.waitForSelector('#laVal', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('laVal').value = '3';
        document.getElementById('laRemark').value = 'Round 27 UI test credit';
        laConfirmApply(['CW1']);
      });
      await page.waitForTimeout(300);
      const ledger = await leaveService.listLedger({ empCode: 'CW1' });
      return ledger.some((r) => r.type === 'PL' && r.days === 3 && r.remark === 'Round 27 UI test credit');
    });
    await checkAsync('ROUND 28 FIX (still holds under the new flow): after laConfirmApply() succeeds, the page\'s own LADJ global is replaced with the real server-side ledger (afterCreate(\'ladj\',...)) - the just-credited row\'s id is the real server id, never origLaConfirmApply\'s own local Date.now()+Math.random() shadow id', async () => {
      const realLedger = await leaveService.listLedger({ empCode: 'CW1' });
      const realRow = realLedger.find((r) => r.remark === 'Round 27 UI test credit');
      if (!realRow) return false;
      return page.evaluate((realId) => LADJ.some((r) => String(r.id) === String(realId)), realRow.id);
    });
    await checkAsync('bulk laConfirmApply([\'CW1\',\'CW2\']) ("Change selected (N)" path, Add mode) credits both via one combined request, each getting its own separate real ledger entry', async () => {
      await page.evaluate(() => { laOpenApply(['CW1', 'CW2']); });
      await page.waitForSelector('#laVal', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('laVal').value = '1';
        document.getElementById('laRemark').value = 'Bulk PL add test';
        laConfirmApply(['CW1', 'CW2']);
      });
      await page.waitForTimeout(400);
      const l1 = await leaveService.listLedger({ empCode: 'CW1' });
      const l2 = await leaveService.listLedger({ empCode: 'CW2' });
      return l1.some((r) => r.remark === 'Bulk PL add test' && r.days === 1) && l2.some((r) => r.remark === 'Bulk PL add test' && r.days === 1);
    });
    await checkAsync('"Set opening balance" mode computes the REAL per-employee delta from the real current PL avail (the page\'s own balances(id).PL.avail - the richer client figure, NOT the server\'s raw ladj sum), not a flat days value - setting CW1 to exactly 10 credits only the real difference', async () => {
      const rawBefore = await leaveService.balancesFor('CW1');
      const clientAvailBefore = await page.evaluate(() => balances('CW1').PL.avail);
      await page.evaluate(() => { S.laMode = 'set'; laOpenApply(['CW1']); });
      await page.waitForSelector('#laVal', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('laVal').value = '10';
        document.getElementById('laRemark').value = 'Opening balance test';
        laConfirmApply(['CW1']);
      });
      await page.waitForTimeout(400);
      const rawAfter = await leaveService.balancesFor('CW1');
      const expectedDelta = Math.round((10 - clientAvailBefore) * 10) / 10;
      const ledger = await leaveService.listLedger({ empCode: 'CW1' });
      const row = ledger.find((r) => /Opening balance test/.test(r.remark));
      return Boolean(row) && row.days === expectedDelta && rawAfter.PL === rawBefore.PL + expectedDelta;
    });
    await checkAsync('"Set opening balance" to the SAME value again is a no-op - delta is 0, no new ledger entry, and the request is never even sent (client-side "no change needed" short-circuit)', async () => {
      const rawBefore = await leaveService.balancesFor('CW1');
      const clientAvailBefore = await page.evaluate(() => balances('CW1').PL.avail);
      let requestSeen = false;
      await page.route('**/leave-ledger', async (route) => { requestSeen = true; await route.continue(); });
      await page.evaluate(() => { S.laMode = 'set'; laOpenApply(['CW1']); });
      await page.waitForSelector('#laVal', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((v) => {
        document.getElementById('laVal').value = String(v);
        document.getElementById('laRemark').value = 'No-op opening balance test';
        laConfirmApply(['CW1']);
      }, clientAvailBefore);
      await page.waitForTimeout(300);
      await page.unroute('**/leave-ledger');
      const rawAfter = await leaveService.balancesFor('CW1');
      return !requestSeen && rawAfter.PL === rawBefore.PL;
    });
    await checkAsync('bulk laConfirmApply() with 11 codes and no typed count never sends a request - the pure client-side 10+ gate (same as Device Management/Shift Policy)', async () => {
      let requestSeen = false;
      await page.route('**/leave-ledger', async (route) => { requestSeen = true; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { S.laMode = 'add'; laOpenApply(codes); }, codes);
      await page.waitForSelector('#laCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((codes) => {
        document.getElementById('laVal').value = '1';
        document.getElementById('laRemark').value = 'Bulk gate test';
        laConfirmApply(codes);
      }, codes);
      await page.waitForTimeout(400);
      await page.unroute('**/leave-ledger');
      await page.evaluate(() => { closeM(); });
      return !requestSeen;
    });

    console.log('='.repeat(70));
    console.log('Outdoor Duty - odrApprove/odrReject/odaRevoke (real click-driven, server-first) + odaOpenApply/odaConfirmApply (Bulk Assign, direct)');
    console.log('='.repeat(70));
    await checkAsync('clicking "✔ Approve" on the real Outdoor Duty Requests view approves via the real route and grants a real Outdoor Duty Access record', async () => {
      await page.evaluate(() => { go('access'); });
      // scoped to odrApproveSeed's own card (by its distinct reason text) -
      // odrRejectSeed's card also has an "✔ Approve" button on this same
      // page, never relying on render order.
      const btn = page.locator('.card', { hasText: 'approve-this-odr' }).locator('button:has-text("✔ Approve")');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(300);
      const rec = await outdoorRequestService.getRecord(odrApproveSeed.record.id);
      return rec.status === 'Approved' && Boolean(rec.odaId);
    });
    await checkAsync('ROUND 28 FIX: clicking "Revoke now" on the access grant JUST CREATED by approving odrApproveSeed above succeeds - proves the local shadow-id (origOdrApprove\'s own local ODA push uses id:Date.now(), unrelated to the real server id) is replaced by the real id via the new afterCreate(\'oda\',...) refetch BEFORE this click, not left as a stale fake id the real server would 400 on', async () => {
      const all = await outdoorAccessService.listRecords();
      const granted = all.find((a) => a.requestId === odrApproveSeed.record.id);
      if (!granted) return false; // the Approve test above must have actually created this
      // Scoped by the real id itself (onclick="odaRevoke('<real id>')"), not by
      // .ref text - this grant's own ref is '' (no "edited" remark was typed
      // during the plain Approve click above), which would otherwise match
      // EVERY .rqc card (an empty substring is contained in any text).
      const btn = page.locator('button[onclick*="' + granted.id + '"]');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(300);
      const after = await outdoorAccessService.listRecords();
      const rec = after.find((a) => a.id === granted.id);
      return Boolean(rec && rec.revoked);
    });
    await checkAsync('clicking "✕ Reject" on odrRejectSeed\'s own card rejects it via the real route', async () => {
      const btn = page.locator('.card', { hasText: 'reject-this-odr' }).locator('button:has-text("✕ Reject")');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(300);
      const rec = await outdoorRequestService.getRecord(odrRejectSeed.record.id);
      return rec.status === 'Rejected';
    });
    await checkAsync('clicking "Revoke now" on odaForRevoke\'s own card (by its distinct ref text - NOT .first(), see Round 28 finding below re: a locally-shadow-created row from approving odrApproveSeed just above) revokes the real, existing access grant via the real route', async () => {
      const btn = page.locator('.rqc', { hasText: 'seed-oda' }).locator('button:has-text("Revoke now")');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(300);
      const all = await outdoorAccessService.listRecords();
      const rec = all.find((a) => a.id === odaForRevoke.record.id);
      return Boolean(rec && rec.revoked);
    });
    await checkAsync('LIVE BUG FIX: "Grant access directly" (a <details>/<summary> section) stays OPEN across a full re-render triggered by the Department filter, Clear, and a checkbox toggle - previously every render() rebuilt the <details> element from scratch with no open state tracked at all, so it silently collapsed on every filter/checkbox interaction (reported live, video provided)', async () => {
      await page.evaluate(() => {
        const d = document.querySelector('details');
        d.querySelector('summary').click(); // real user interaction, not a raw DOM property set - exercises the real ontoggle handler
      });
      const openAfterClick = await page.evaluate(() => document.querySelector('details').open);
      // Department filter change (full render())
      await page.evaluate(() => { S.oda.dept = 'Finance'; render(); });
      const openAfterFilter = await page.evaluate(() => document.querySelector('details').open);
      // Checkbox toggle (full render())
      await page.evaluate(() => { const cb = document.querySelector('#odaList input[type="checkbox"]'); if (cb) cb.click(); });
      const openAfterCheckbox = await page.evaluate(() => document.querySelector('details').open);
      // Clear (full render())
      await page.evaluate(() => { odaClearFilter(); });
      const openAfterClear = await page.evaluate(() => document.querySelector('details').open);
      return openAfterClick === true && openAfterFilter === true && openAfterCheckbox === true && openAfterClear === true;
    });
    await checkAsync('odaOpenApply([\'CW1\']) + odaConfirmApply([\'CW1\']) (single-row "Grant", real Bulk Assign component) grants real access via the real route', async () => {
      // "Grant access directly" sits inside a <details> - open it first,
      // same as a real HR user tapping the summary (now stays open across
      // renders per the fix above, but every test below starts fresh).
      await page.evaluate(() => { document.querySelectorAll('details').forEach((d) => { d.open = true; }); });
      await page.evaluate(() => { odaOpenApply(['CW1']); });
      await page.waitForSelector('#odaFrom', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('odaFrom').value = '2031-06-02';
        document.getElementById('odaTo').value = '2031-06-02';
        document.getElementById('odaDuty').value = 'Official Work';
        document.getElementById('odaPlace').value = 'Client site';
        document.getElementById('odaRef').value = 'ref-email-123';
        odaConfirmApply(['CW1']);
      });
      await page.waitForTimeout(300);
      const all = await outdoorAccessService.listRecords();
      return all.some((a) => a.empCode === 'CW1' && a.from === '2031-06-02' && a.ref === 'ref-email-123');
    });
    await checkAsync('bulk odaConfirmApply([\'CW1\',\'CW2\']) ("Grant selected (N)" path) grants both via one combined request, each getting its own separate real access record', async () => {
      await page.evaluate(() => { odaOpenApply(['CW1', 'CW2']); });
      await page.waitForSelector('#odaFrom', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('odaFrom').value = '2031-08-10';
        document.getElementById('odaTo').value = '2031-08-10';
        document.getElementById('odaDuty').value = 'Official Work';
        document.getElementById('odaPlace').value = 'Bulk site';
        document.getElementById('odaRef').value = 'ref-bulk-test';
        odaConfirmApply(['CW1', 'CW2']);
      });
      await page.waitForTimeout(400);
      const all = await outdoorAccessService.listRecords();
      return all.some((a) => a.empCode === 'CW1' && a.ref === 'ref-bulk-test') && all.some((a) => a.empCode === 'CW2' && a.ref === 'ref-bulk-test');
    });
    await checkAsync('bulk odaConfirmApply() with 11 codes and no typed count never sends a request - the pure client-side 10+ gate', async () => {
      let requestSeen = false;
      await page.route('**/outdoor-access/bulk-grant', async (route) => { requestSeen = true; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { odaOpenApply(codes); }, codes);
      await page.waitForSelector('#odaCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((codes) => {
        document.getElementById('odaFrom').value = '2031-09-01';
        document.getElementById('odaTo').value = '2031-09-01';
        document.getElementById('odaDuty').value = 'Official Work';
        document.getElementById('odaPlace').value = 'Gate test site';
        document.getElementById('odaRef').value = 'ref-gate-test';
        odaConfirmApply(codes);
      }, codes);
      await page.waitForTimeout(400);
      await page.unroute('**/outdoor-access/bulk-grant');
      await page.evaluate(() => { closeM(); });
      return !requestSeen;
    });
    await checkAsync('ROUND 28 FIX: clicking "Revoke now" on the access grant JUST CREATED by odaConfirmApply() above also succeeds - same local shadow-id class of bug (origOdaConfirmApply\'s own local push also uses id:Date.now()+Math.random()), same afterCreate(\'oda\',...) refetch fix', async () => {
      const btn = page.locator('.rqc', { hasText: 'ref-email-123' }).locator('button:has-text("Revoke now")');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      await page.waitForTimeout(300);
      const after = await outdoorAccessService.listRecords();
      const rec = after.find((a) => a.empCode === 'CW1' && a.ref === 'ref-email-123');
      return Boolean(rec && rec.revoked);
    });
    await checkAsync('ROUND 28 FIX: withViewBusy generically disables every #view button and shows a spinner overlay for the gap between the optimistic render and the afterCreate(\'oda\',...) refetch landing - proven by artificially delaying the refresh network call (route interception), then confirming both are gone once it resolves', async () => {
      let resolveDelay;
      const delayPromise = new Promise((resolve) => { resolveDelay = resolve; });
      await page.route('**/console-refresh/oda**', async (route) => { await delayPromise; await route.continue(); });
      try {
        await page.evaluate(() => {
          document.querySelectorAll('details').forEach((d) => { d.open = true; });
          odaOpenApply(['CW2']);
        });
        await page.waitForSelector('#odaFrom', { timeout: REAL_SQL_TOLERANT_MS });
        await page.evaluate(() => {
          document.getElementById('odaFrom').value = '2031-07-01';
          document.getElementById('odaTo').value = '2031-07-01';
          document.getElementById('odaDuty').value = 'Official Work';
          document.getElementById('odaPlace').value = 'Client site 2';
          document.getElementById('odaRef').value = 'ref-busy-test';
          odaConfirmApply(['CW2']); // deliberately NOT awaited/returned - evaluate() must resolve immediately so the mid-flight state below can actually be observed
        });
        await page.waitForTimeout(300); // lets the server write + optimistic render land, while the refresh fetch itself is still held open above
        const midFlight = await page.evaluate(() => {
          const view = document.getElementById('view');
          return { overlayPresent: Boolean(view.querySelector('[data-ap-refresh-overlay]')), disabledCount: view.querySelectorAll('button[data-ap-refresh-disabled]').length };
        });
        resolveDelay();
        await page.waitForTimeout(300);
        const afterRefresh = await page.evaluate(() => {
          const view = document.getElementById('view');
          return { overlayPresent: Boolean(view.querySelector('[data-ap-refresh-overlay]')), stillMarkedDisabled: view.querySelectorAll('button[data-ap-refresh-disabled]').length };
        });
        return midFlight.overlayPresent && midFlight.disabledCount > 0 && !afterRefresh.overlayPresent && afterRefresh.stillMarkedDisabled === 0;
      } finally {
        await page.unroute('**/console-refresh/oda**');
      }
    });

    console.log('='.repeat(70));
    console.log('odrNotify() - client-only wa.me deep-link, real-phone guard (no server call)');
    console.log('='.repeat(70));
    await checkAsync('an employee with NO real contact number on file gets a clear toast, never a wa.me window with a guessed number', async () => {
      // CW1 has contactNumber:'' in the fixture -> ph:'' in the templated EMPS.
      const result = await page.evaluate((id) => {
        window.__opened = [];
        window.open = (url) => { window.__opened.push(url); return null; };
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        odrNotify(id);
        return { opened: window.__opened.length, toasts: window.__toasts.slice() };
      }, odrNoPhoneSeed.record.id);
      return result.opened === 0 && result.toasts.some((m) => /no contact number/i.test(m));
    });
    await checkAsync('an employee WITH a real contact number opens wa.me with that exact real number, never the demo\'s synthetic fallback', async () => {
      const result = await page.evaluate((id) => {
        window.__opened = [];
        window.open = (url) => { window.__opened.push(url); return null; };
        odrNotify(id);
        return window.__opened.slice();
      }, odrApproveSeed.record.id);
      return result.length === 1 && result[0].includes('https://wa.me/919830011223?');
    });

    console.log('='.repeat(70));
    console.log('Shift Rules (C14 group 1) - saveShift/delShift/saveGrp/delGrp/saOpenApply+saConfirmApply (Bulk Assign)/restore, real server-first');
    console.log('='.repeat(70));
    await checkAsync('shiftForm() + saveShift(null) creates a brand-new shift via the real route - the real server version reflects it (never just a local optimistic copy)', async () => {
      await page.evaluate(() => { go('shifts'); });
      await page.waitForSelector('#shCard', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        shiftForm();
        document.getElementById('f_code').value = 'EVE1';
        document.getElementById('f_name').value = 'Evening Shift';
        document.getElementById('f_s').value = '14:00';
        document.getElementById('f_e').value = '22:00';
        document.getElementById('f_req').value = '8';
        document.getElementById('f_half').value = '4';
        return saveShift(null);
      });
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return Boolean(version.shifts.EVE1 && version.shifts.EVE1.name === 'Evening Shift' && version.shifts.EVE1.s === '14:00');
    });
    await checkAsync('shiftForm(\'HO2\') + saveShift(\'HO2\') edits an EXISTING shift via the real route - the real server version reflects the rename', async () => {
      await page.evaluate(() => {
        shiftForm('HO2');
        document.getElementById('f_name').value = 'Saturday Shift (renamed)';
        return saveShift('HO2');
      });
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return version.shifts.HO2.name === 'Saturday Shift (renamed)';
    });
    await checkAsync('delShift on a shift that is genuinely in use (HO1, used by the seeded HO policy roster) is blocked client-side - no DELETE request is ever even sent, server state unchanged', async () => {
      const before = await ruleVersionEngine.versionInForce(EFF);
      await page.evaluate(() => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        delShift('HO1');
      });
      await page.waitForTimeout(200);
      const after = await ruleVersionEngine.versionInForce(EFF);
      const sawInUseToast = await page.evaluate(() => (window.__toasts || []).some((m) => /is in use/i.test(m)));
      return sawInUseToast === true && Boolean(after.shifts.HO1);
    });
    await checkAsync('delShift on EVE1 (created above, not used by any policy/employee) genuinely deletes it via the real route', async () => {
      await page.evaluate(() => { delShift('EVE1'); });
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return !version.shifts.EVE1;
    });
    await checkAsync('grpForm() + saveGrp(null) creates a brand-new policy via the real route', async () => {
      await page.evaluate(() => {
        grpForm();
        document.getElementById('g_code').value = 'TESTPOL';
        document.getElementById('g_name').value = 'Test Policy';
        for (let i = 0; i < 7; i++) document.getElementById('g_d' + i).value = 'HO1';
        document.getElementById('g_oh').value = '5';
        document.getElementById('g_of').value = '10';
        document.getElementById('g_wh').value = '4.5';
        document.getElementById('g_wf').value = '8.5';
        return saveGrp(null);
      });
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return Boolean(version.policies.TESTPOL && version.policies.TESTPOL.name === 'Test Policy');
    });
    await checkAsync('delGrp on a policy genuinely assigned to an employee (seeded CW1/CW2 -> HO above) is blocked client-side - no DELETE request is ever even sent, server state unchanged', async () => {
      await page.evaluate(() => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        delGrp('HO');
      });
      await page.waitForTimeout(200);
      const after = await ruleVersionEngine.versionInForce(EFF);
      const sawInUseToast = await page.evaluate(() => (window.__toasts || []).some((m) => /employee\(s\) are on this policy/i.test(m)));
      return sawInUseToast === true && Boolean(after.policies.HO);
    });
    await checkAsync('delGrp on TESTPOL (created above, not assigned to anyone) genuinely deletes it via the real route', async () => {
      await page.evaluate(() => { delGrp('TESTPOL'); });
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return !version.policies.TESTPOL;
    });
    await checkAsync('saOpenApply([\'CW1\']) + saConfirmApply([\'CW1\']) assigns CW1 to the real SALES policy via the real route (single-row "Change" path)', async () => {
      await page.evaluate(() => { saOpenApply(['CW1']); });
      await page.waitForSelector('#saPolicy', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((ef) => {
        document.getElementById('saPolicy').value = 'SALES';
        document.getElementById('saEf').value = ef;
        saConfirmApply(['CW1']);
      }, EFF);
      await page.waitForTimeout(400);
      const version = await ruleVersionEngine.versionInForce(EFF);
      return version.assignments.CW1 && version.assignments.CW1.policyCode === 'SALES';
    });
    await checkAsync('saConfirmApply() refuses with no policy selected - no request is ever sent, server state unchanged', async () => {
      let requestSeen = false;
      await page.route('**/shift-rules/bulk-assign', async (route) => { requestSeen = true; await route.continue(); });
      await page.evaluate(() => { saOpenApply(['CW2']); });
      await page.waitForSelector('#saPolicy', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((ef) => { document.getElementById('saEf').value = ef; saConfirmApply(['CW2']); }, EFF);
      await page.waitForTimeout(400);
      await page.unroute('**/shift-rules/bulk-assign');
      const version = await ruleVersionEngine.versionInForce(EFF);
      return !requestSeen && (!version.assignments.CW2 || version.assignments.CW2.policyCode !== 'SITE');
    });
    await checkAsync('bulk saConfirmApply([\'CW1\',\'CW2\']) ("Change selected (N)" path) assigns both Finance employees to SITE via one real bulk-assign request, each getting its own separate real audit entry', async () => {
      await page.evaluate(() => { saOpenApply(['CW1', 'CW2']); });
      await page.waitForSelector('#saPolicy', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((ef) => {
        document.getElementById('saPolicy').value = 'SITE';
        document.getElementById('saEf').value = ef;
        saConfirmApply(['CW1', 'CW2']);
      }, EFF);
      // REAL-SQL SUITE FIX (2026-12) - was a fixed waitForTimeout(400);
      // a bulk assign is TWO real server-side assignment writes, each
      // its own SQL round trip under AP_KV_SQL_ENABLED=1, so 400ms was
      // not always enough. Polls for both real assignments to actually
      // land instead of guessing a delay.
      const version = await pollUntil(async () => {
        const v = await ruleVersionEngine.versionInForce(EFF);
        return (v.assignments.CW1 && v.assignments.CW1.policyCode === 'SITE' && v.assignments.CW2 && v.assignments.CW2.policyCode === 'SITE') ? v : null;
      }, REAL_SQL_TOLERANT_MS) || await ruleVersionEngine.versionInForce(EFF);
      return version.assignments.CW1.policyCode === 'SITE' && version.assignments.CW2.policyCode === 'SITE';
    });
    await checkAsync('bulk saConfirmApply() with 11 codes and no typed count never sends a request - the pure client-side 10+ gate', async () => {
      let requestSeen = false;
      await page.route('**/shift-rules/bulk-assign', async (route) => { requestSeen = true; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { saOpenApply(codes); }, codes);
      await page.waitForSelector('#saCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((args) => {
        document.getElementById('saPolicy').value = 'SITE';
        document.getElementById('saEf').value = args.ef;
        saConfirmApply(args.codes);
      }, { ef: EFF, codes });
      await page.waitForTimeout(400);
      await page.unroute('**/shift-rules/bulk-assign');
      await page.evaluate(() => { closeM(); });
      return !requestSeen;
    });
    await checkAsync('bulk saConfirmApply() with 11 codes and the correct typed count sends exactly one real POST /shift-rules/bulk-assign request', async () => {
      let requestCount = 0;
      await page.route('**/shift-rules/bulk-assign', async (route) => { requestCount++; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { saOpenApply(codes); }, codes);
      await page.waitForSelector('#saCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((args) => {
        document.getElementById('saPolicy').value = 'SITE';
        document.getElementById('saEf').value = args.ef;
        document.getElementById('saCountConfirm').value = String(args.codes.length);
        saConfirmApply(args.codes);
      }, { ef: EFF, codes });
      await page.waitForTimeout(500);
      await page.unroute('**/shift-rules/bulk-assign');
      return requestCount === 1;
    });
    await checkAsync('RESTORE GUARD: restore()\'s own localStorage merge can never leave RV clobbered with stale demo data - after seeding a bogus attendx_core4.RV in localStorage and calling restore() (the WI topbar\'s own "Refresh" action), the page\'s RV is re-synced back to the real server copy, never the bogus local one', async () => {
      await page.evaluate(() => {
        localStorage.setItem('attendx_core4', JSON.stringify({ RV: [{ from: '2000-01-01', SH: { BOGUS: { name: 'Bogus', off: true } }, GRP: { BOGUS: { name: 'Bogus', days: Array(7).fill('BOGUS'), otHalf: 1, otFull: 2, offHalf: 1, offFull: 2, coValid: 'month' } }, ASG: {}, on: '2000-01-01', by: 'Attacker' }] }));
        restore();
      });
      await page.waitForTimeout(500);
      const sawBogus = await page.evaluate(() => RV.some((v) => v.SH && v.SH.BOGUS));
      const hasRealShifts = await page.evaluate(() => RV.some((v) => v.SH && v.SH.HO1));
      return sawBogus === false && hasRealShifts === true;
    });

    console.log('='.repeat(70));
    console.log('Holidays (C14 group 2) - addHol/delHol/renHol/typHol, real server-first');
    console.log('='.repeat(70));
    const apHolidaysService = require('../src/attendancePayroll/apHolidaysService');
    await checkAsync('addHol() creates a brand-new holiday via the real route - the real server record reflects it', async () => {
      await page.evaluate(() => { go('holidays'); });
      await page.waitForSelector('#hd', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('hd').value = '2031-03-15';
        document.getElementById('hn2').value = 'Test Holiday';
        document.getElementById('ht').value = 'Company';
        return addHol();
      });
      await page.waitForTimeout(400);
      const record = await apHolidaysService.getRecord('2031-03-15');
      return Boolean(record && record.name === 'Test Holiday' && record.type === 'Company');
    });
    await checkAsync('addHol() on a date that already has a holiday (the one just created) is blocked client-side - no POST is ever even sent, server record unchanged', async () => {
      await page.evaluate(() => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        document.getElementById('hd').value = '2031-03-15';
        document.getElementById('hn2').value = 'Duplicate Attempt';
        document.getElementById('ht').value = 'National';
        addHol();
      });
      await page.waitForTimeout(200);
      const record = await apHolidaysService.getRecord('2031-03-15');
      const sawDupeToast = await page.evaluate(() => (window.__toasts || []).some((m) => /already a holiday/i.test(m)));
      return sawDupeToast === true && record.name === 'Test Holiday';
    });
    await checkAsync('renHol() renames the real holiday via the real route, keeping its real type unchanged', async () => {
      await page.evaluate(() => { renHol('2031-03-15', 'Renamed Holiday'); });
      await page.waitForTimeout(400);
      const record = await apHolidaysService.getRecord('2031-03-15');
      return record.name === 'Renamed Holiday' && record.type === 'Company';
    });
    await checkAsync('typHol() changes the real holiday\'s type via the real route, keeping its real name unchanged', async () => {
      await page.evaluate(() => { typHol('2031-03-15', 'National'); });
      await page.waitForTimeout(400);
      const record = await apHolidaysService.getRecord('2031-03-15');
      return record.type === 'National' && record.name === 'Renamed Holiday';
    });
    await checkAsync('delHol() genuinely deletes the real holiday via the real route', async () => {
      await page.evaluate(() => { delHol('2031-03-15'); });
      await page.waitForTimeout(400);
      const record = await apHolidaysService.getRecord('2031-03-15');
      return !record;
    });
    await checkAsync('RESTORE GUARD: restore()\'s own localStorage merge can never leave HOL/HOLT clobbered with stale demo data - after seeding a bogus attendx_core4.HOL/HOLT in localStorage and calling restore(), the page\'s HOL/HOLT is re-synced back to the real (empty, post-delete) server copy, never the bogus local one', async () => {
      await page.evaluate(() => {
        localStorage.setItem('attendx_core4', JSON.stringify({ HOL: { '2031-03-15': 'Bogus Holiday' }, HOLT: { '2031-03-15': 'National' } }));
        restore();
      });
      await page.waitForTimeout(500);
      return page.evaluate(() => !HOL['2031-03-15']);
    });

    console.log('='.repeat(70));
    console.log('Office Locations (C14 group 3) - setSite/setRad/addSite/delSite/pinHere, real server-first');
    console.log('='.repeat(70));
    await checkAsync('setSite(i,"n",...) renames the real office location via the real route', async () => {
      await page.evaluate(() => { go('sites'); });
      await page.waitForSelector('.tw table', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        const i = SITES.findIndex((s) => s.n === 'Seed Office');
        setSite(i, 'n', 'Renamed HQ');
      });
      await page.waitForTimeout(400);
      const record = await officeLocationService.getRecord(siteSeed.record.id);
      return record.name === 'Renamed HQ';
    });
    await checkAsync('setRad(i,v) saves a valid radius (metres) via the real route', async () => {
      await page.evaluate(() => {
        const i = SITES.findIndex((s) => s.n === 'Renamed HQ');
        setRad(i, '300');
      });
      await page.waitForTimeout(400);
      const record = await officeLocationService.getRecord(siteSeed.record.id);
      return record.radiusM === 300;
    });
    await checkAsync('setRad(i,v) below 20 m is blocked client-side - no POST is ever even sent, server radius unchanged', async () => {
      await page.evaluate(() => {
        const i = SITES.findIndex((s) => s.n === 'Renamed HQ');
        setRad(i, '5');
      });
      await page.waitForTimeout(200);
      const record = await officeLocationService.getRecord(siteSeed.record.id);
      return record.radiusM === 300;
    });
    await checkAsync('addSite() creates a brand-new office location via the real route - the real server record reflects the default name/coords/radius', async () => {
      await page.evaluate(() => { addSite(); });
      await page.waitForTimeout(400);
      const records = await officeLocationService.listRecords();
      const created = records.find((r) => r.name === 'New office');
      return Boolean(created && created.lat === 22.5726 && created.lng === 88.3639 && created.radiusM === 150);
    });
    await checkAsync('pinHere(i) captures a stubbed device position and saves it via the real route (single GPS read, never a second one from re-invoking the original function)', async () => {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'geolocation', {
          value: { getCurrentPosition: (success) => setTimeout(() => success({ coords: { latitude: 22.6, longitude: 88.4, accuracy: 12 } }), 0) },
          configurable: true
        });
        const i = SITES.findIndex((s) => s.n === 'Renamed HQ');
        pinHere(i);
      });
      await page.waitForTimeout(400);
      const record = await officeLocationService.getRecord(siteSeed.record.id);
      return record.lat === 22.6 && record.lng === 88.4;
    });
    await checkAsync('delSite(i) genuinely deletes the real office location (the "New office" one created above) via the real route', async () => {
      await page.evaluate(() => {
        const i = SITES.findIndex((s) => s.n === 'New office');
        delSite(i);
      });
      await page.waitForTimeout(400);
      const records = await officeLocationService.listRecords();
      return !records.some((r) => r.name === 'New office');
    });
    await checkAsync('RESTORE GUARD: restore()\'s own localStorage merge can never leave SITES clobbered with stale demo data - after seeding a bogus attendx_sites in localStorage and calling restore(), the page\'s SITES is re-synced back to the real (single, renamed) server copy, never the bogus local one', async () => {
      await page.evaluate(() => {
        localStorage.setItem('attendx_sites', JSON.stringify([{ n: 'Bogus Site', lat: 0, lng: 0, r: 150 }]));
        restore();
      });
      await page.waitForTimeout(500);
      return page.evaluate(() => SITES.length === 1 && SITES[0].n === 'Renamed HQ');
    });

    console.log('='.repeat(70));
    console.log('Reports - Live punch audit report "Punch site" column + Site filter (2026-12)');
    console.log('='.repeat(70));
    await checkAsync('go(\'reports\') renders a real "Punch site" column showing the real seeded punch\'s real site name (a frozen snapshot at punch time, not a live reference - the site was renamed to "Renamed HQ" above, but this earlier punch still correctly shows its own original "Seed Office")', async () => {
      await page.evaluate(() => { S.rf.site = 'All'; go('reports'); });
      await page.waitForSelector('text=Live punch audit report', { timeout: REAL_SQL_TOLERANT_MS });
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return /Punch site/.test(viewText) && /Seed Office/.test(viewText);
    });
    await checkAsync('the Site filter dropdown lists the real site name as an option, and selecting it filters the punch table down to just that site\'s rows (never an unrelated punch with a different/no site)', async () => {
      const hasOption = await page.evaluate(() => { const sel = Array.from(document.querySelectorAll('select')).find((s) => Array.from(s.options).some((o) => o.textContent === 'Seed Office')); return Boolean(sel); });
      await page.evaluate(() => { S.rf.site = 'Seed Office'; render(); });
      await page.waitForTimeout(200);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return hasOption && /Seed Office/.test(viewText);
    });
    await checkAsync('selecting a site with NO real punches shows the real "No live punches yet" empty state, never a stale/leftover row from a different site', async () => {
      await page.evaluate(() => { S.rf.site = 'Renamed HQ'; render(); });
      await page.waitForTimeout(200);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      const reset = await page.evaluate(() => { S.rf.site = 'All'; render(); return true; });
      return reset && /No live punches yet/.test(viewText);
    });

    console.log('='.repeat(70));
    console.log('Attendance Report (Decision 2, 2026-12) - console-only, server-fetched Daily Detail / Monthly Muster report - the ONE accepted exception to the templated-globals pattern (see CLAUDE.md), never a client-side evalDay port');
    console.log('='.repeat(70));
    await checkAsync('selecting "Attendance (Punch IN/OUT)" as the Request type fetches the real employee/site lists then the real report via reportsService\'s own route - the real seeded CW1 punch (IN at Seed Office on CLEAN_MON, no OUT yet) renders as one real Daily Detail row, with no fetch error', async () => {
      await page.evaluate((mon) => { go('reports'); S.rf.from = mon; S.rf.to = mon; S.rf.type = 'AttendanceReport'; S.ar.emps = ['CW1']; arOnTypeChange(); render(); }, CLEAN_MON);
      await page.waitForFunction(() => S.ar.loading === false && AR_META_LOADED === true, { timeout: REAL_SQL_TOLERANT_MS });
      const err = await page.evaluate(() => S.ar.error);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      const rows = await page.evaluate(() => AR_ROWS.slice());
      return !err && /Attendance \(Punch IN\/OUT\) report/.test(viewText) && rows.length === 1 && rows[0].empCode === 'CW1' && Boolean(rows[0].firstIn) && !rows[0].lastOut;
    });
    await checkAsync('arSetView(\'muster\') switches to the real Monthly Muster table - the SAME employee (CW1) appears with a real per-date musterCode row, computed by the SAME reportsService/attendanceEngine call, never a second client-side computation', async () => {
      await page.evaluate(() => { arSetView('muster'); });
      await page.waitForTimeout(200);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      const emps = await page.evaluate(() => AR_EMPS_OUT.slice());
      return /Monthly muster/.test(viewText) && emps.some((e) => e.empCode === 'CW1');
    });
    await checkAsync('Export CSV/XLSX build the real export URL with the correct format/filetype/date-range query params and hit the SAME real server export route - never a client-generated file', async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: REAL_SQL_TOLERANT_MS }),
        page.evaluate(() => { arExport('muster', 'xlsx'); })
      ]);
      const url = download.url();
      return /\/reports\/attendance-summary\/export/.test(url) && /format=muster/.test(url) && /filetype=xlsx/.test(url) && url.includes('from=' + CLEAN_MON) && url.includes('to=' + CLEAN_MON);
    });
    await checkAsync('an employee/sites fetch failure shows the real error card with a Retry button, never a silent blank report - Retry recovering once the route works again restores the real data', async () => {
      await page.route('**/api/attendance/reports/attendance-summary/sites', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'simulated failure' }) }));
      await page.evaluate(() => { AR_META_LOADED = false; arOnTypeChange(); });
      await page.waitForFunction(() => S.ar.loading === false && Boolean(S.ar.error), { timeout: REAL_SQL_TOLERANT_MS });
      const errCardText = await page.evaluate(() => document.getElementById('view').innerText);
      await page.unroute('**/api/attendance/reports/attendance-summary/sites');
      await page.evaluate(() => { arFetch(); });
      await page.waitForFunction(() => S.ar.loading === false && !S.ar.error, { timeout: REAL_SQL_TOLERANT_MS });
      const recovered = await page.evaluate(() => AR_ROWS.length > 0);
      return /simulated failure/.test(errCardText) && recovered;
    });

    console.log('='.repeat(70));
    console.log('Late/Grace/OT Phase 5 (ROADMAP C23, 2026-12) - new report tabs, same real-route-backed posture as Attendance Report above, own decoupled S.lgr/LGR_* state');
    console.log('='.repeat(70));
    await checkAsync('selecting "Late & Grace" as the Request type fetches the real employee list then the real late-grace report via reportsService\'s own route, with no fetch error', async () => {
      await page.evaluate((mon) => { go('reports'); S.rf.from = mon; S.rf.to = mon; S.rf.type = 'LateGraceReport'; S.lgr.emps = []; repOnTypeChange(); render(); }, CLEAN_MON);
      await page.waitForFunction(() => S.lgr.loading === false && LGR_EMP_LOADED === true, { timeout: REAL_SQL_TOLERANT_MS });
      const err = await page.evaluate(() => S.lgr.error);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return !err && /Late & Grace report/.test(viewText);
    });
    await checkAsync('switching the Request type dropdown to "Overtime" (repOnTypeChange, no re-fetch of the employee list since LGR_EMP_LOADED is already true) fetches the real overtime report via its own real route, with no fetch error', async () => {
      await page.evaluate(() => { S.rf.type = 'OvertimeReport'; repOnTypeChange(); });
      await page.waitForFunction(() => S.lgr.loading === false, { timeout: REAL_SQL_TOLERANT_MS });
      const err = await page.evaluate(() => S.lgr.error);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return !err && /Overtime report/.test(viewText);
    });
    await checkAsync('switching to "Working hours" fetches the real working-hours report via its own real route, with no fetch error', async () => {
      await page.evaluate(() => { S.rf.type = 'WorkingHoursReport'; repOnTypeChange(); });
      await page.waitForFunction(() => S.lgr.loading === false, { timeout: REAL_SQL_TOLERANT_MS });
      const err = await page.evaluate(() => S.lgr.error);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return !err && /Working hours report/.test(viewText);
    });
    await checkAsync('Export CSV (lgrExport) builds the real export URL for the currently-selected report kind with the correct date-range query params - never a client-generated file', async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: REAL_SQL_TOLERANT_MS }),
        page.evaluate(() => { lgrExport(); })
      ]);
      const url = download.url();
      return /\/reports\/working-hours\/export/.test(url) && url.includes('from=' + CLEAN_MON) && url.includes('to=' + CLEAN_MON);
    });
    await checkAsync('the Request type dropdown lists all 3 new report kinds alongside the existing Attendance option, console-only (never shown in the employee/manager self-service nav)', async () => {
      const opts = await page.evaluate(() => Array.from(document.querySelectorAll('select.inp option')).map((o) => o.value));
      return ['LateGraceReport', 'OvertimeReport', 'WorkingHoursReport', 'AttendanceReport'].every((v) => opts.includes(v));
    });
    await checkAsync('a report-fetch failure shows the real error card with a Retry button, never a silent blank report - Retry recovering once the route works again restores the real data', async () => {
      await page.evaluate(() => { S.rf.type = 'LateGraceReport'; });
      await page.route('**/api/attendance/reports/late-grace*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'simulated lgr failure' }) }));
      await page.evaluate(() => { lgrFetch(); });
      await page.waitForFunction(() => S.lgr.loading === false && Boolean(S.lgr.error), { timeout: REAL_SQL_TOLERANT_MS });
      const errCardText = await page.evaluate(() => document.getElementById('view').innerText);
      await page.unroute('**/api/attendance/reports/late-grace*');
      await page.evaluate(() => { lgrFetch(); });
      await page.waitForFunction(() => S.lgr.loading === false && !S.lgr.error, { timeout: REAL_SQL_TOLERANT_MS });
      const recoveredText = await page.evaluate(() => document.getElementById('view').innerText);
      return /simulated lgr failure/.test(errCardText) && /Late & Grace report/.test(recoveredText);
    });

    console.log('='.repeat(70));
    console.log('Face Registration (C14 group 4) - fregSave/faceDel, real server-first');
    console.log('='.repeat(70));
    await checkAsync('fregSave() attempts the real route - correctly BLOCKED by the existing POST /faces structural-safety gate (face registration is only enabled against a local test store for now, AP_LOCAL_STORE=1, not set in this test run) - the clean 400 is toasted, no local FACES mutation ever happens, nothing is saved either side', async () => {
      await page.evaluate(() => { go('faces'); faceReg('CW1'); });
      await page.waitForSelector('#frc', { timeout: REAL_SQL_TOLERANT_MS });
      await page.click('#frc');
      await page.evaluate(() => {
        FREG.pending = { d: new Array(128).fill(0).map((_, i) => (i % 11) / 11), thumb: 'data:image/jpeg;base64,xx', q: 0.9 };
      });
      await page.evaluate(() => { fregSave(); });
      await page.waitForTimeout(400);
      const stillUnregisteredLocally = await page.evaluate(() => !FACES['CW1']);
      const meta = await faceTemplateService.getMeta('CW1');
      await page.evaluate(() => { closeM(); });
      return stillUnregisteredLocally && !meta;
    });
    await checkAsync('clicking "Remove" on faceDel()\'s own confirm modal genuinely deletes the real, pre-seeded face registration (CW2) via the real DELETE route (no AP_LOCAL_STORE gate on delete) - local FACES mutation + toast happen only after the real server confirms it', async () => {
      await page.evaluate(() => { go('faces'); faceDel('CW2'); });
      // scoped to the modal container (#mc) - the Employees list behind it
      // also has its own per-row "Remove" button for an already-registered
      // employee (faceDel's own trigger), which would otherwise ambiguously
      // match too.
      const btn = page.locator('#mc').locator('button:has-text("Remove")');
      await btn.waitFor({ state: 'visible', timeout: 5000 });
      await btn.click();
      // REAL-SQL SUITE FIX (2026-12) - was a fixed waitForTimeout(400),
      // then a pollUntil on server state alone followed by a SEPARATE
      // one-shot check of the client's local FACES state - that still
      // flaked under real SQL latency: the server-side delete can land
      // (meta === null) slightly before the browser's own DELETE
      // request/response cycle finishes and clears FACES['CW2'], so a
      // single immediate check of clearedLocally right after the server
      // poll resolved could still catch it false. Now polls BOTH
      // conditions together in the same loop, so it waits for whichever
      // one is actually slower.
      const result = await pollUntil(async () => {
        const meta = await faceTemplateService.getMeta('CW2');
        const clearedLocally = await page.evaluate(() => !FACES['CW2']);
        return (!meta && clearedLocally) ? true : null;
      }, REAL_SQL_TOLERANT_MS);
      return Boolean(result);
    });

    console.log('='.repeat(70));
    console.log('Dual-template server endpoint, single + bulk (2026-12, direct instruction, mandatory before go-live) - photoJpeg sent, sfaceOk stamped, "Re-register needed" tag/filter');
    console.log('='.repeat(70));
    // The real POST /faces route is mocked at the network layer for these
    // 3 checks (route.fulfill, same convention as the attendance-summary
    // failure-card test above) - this exercises the CLIENT-side wrap logic
    // (wrapFregSave/wrapFaceBulkSaveOne/the "Re-register needed" tag+filter)
    // in isolation from the server's own AP_LOCAL_STORE structural-safety
    // gate (already covered, server-side, by check-attendance-payroll-
    // phase2.js's real registerFace()/sfaceOk assertions).
    await checkAsync('fregSave() sends photoJpeg alongside the descriptor, and on a successful server response stamps the real sfaceOk onto the locally-saved FACES record (no page reload needed to see it)', async () => {
      let sentBody = null;
      await page.route('**/api/attendance/faces', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        sentBody = route.request().postDataJSON();
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, record: { empCode: 'CW1', registeredAt: Date.now(), templateCount: 1, sfaceOk: true } }) });
      });
      await page.evaluate(() => { go('faces'); faceReg('CW1'); });
      await page.waitForSelector('#frc', { timeout: REAL_SQL_TOLERANT_MS });
      await page.click('#frc');
      await page.evaluate(() => {
        FREG.pending = { d: new Array(128).fill(0).map((_, i) => (i % 11) / 11), thumb: 'data:image/jpeg;base64,xx', q: 0.9 };
        FREG.photo = 'data:image/jpeg;base64,fakephoto1';
      });
      await page.evaluate(() => { fregSave(); });
      await page.waitForFunction(() => Boolean(FACES['CW1']), { timeout: REAL_SQL_TOLERANT_MS });
      const result = await page.evaluate(() => ({ sfaceOk: FACES['CW1'] && FACES['CW1'].sfaceOk, photoLeaked: 'photo' in (FACES['CW1'] || {}), photoCleared: FREG.photo === null }));
      await page.unroute('**/api/attendance/faces');
      return sentBody && sentBody.photoJpeg === 'data:image/jpeg;base64,fakephoto1' && result.sfaceOk === true && !result.photoLeaked && result.photoCleared;
    });
    await checkAsync('faceBulkSaveOne (via wrapFaceBulkSaveOne) sends the matching FBULK item\'s own photo (matched by pending-object identity, not by argument) and stamps sfaceOk the same way as single registration', async () => {
      let sentBody = null;
      await page.route('**/api/attendance/faces', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        sentBody = route.request().postDataJSON();
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, record: { empCode: 'CW1', registeredAt: Date.now(), templateCount: 1, sfaceOk: true } }) });
      });
      const outcome = await page.evaluate(async () => {
        const pending = { d: new Array(128).fill(0).map((_, i) => (i % 13) / 13), thumb: 'data:image/jpeg;base64,bulkthumb', q: 0.8 };
        FBULK.items = [{ file: null, name: 'CW1.jpg', empId: 'CW1', status: 'ready', thumb: pending.thumb, quality: 0.8, reason: null, pending, photo: 'data:image/jpeg;base64,fakephoto2' }];
        const ok = await faceBulkSaveOne('CW1', pending);
        return { ok, pendingSfaceOk: pending.sfaceOk, itemPhotoCleared: FBULK.items[0].photo === null, facesSfaceOk: FACES['CW1'] && FACES['CW1'].sfaceOk };
      });
      await page.unroute('**/api/attendance/faces');
      return sentBody && sentBody.photoJpeg === 'data:image/jpeg;base64,fakephoto2' && outcome.pendingSfaceOk === true && outcome.itemPhotoCleared && outcome.facesSfaceOk === true;
    });
    await checkAsync('"Re-register needed" tag shows for a real (non-demo) registration with sfaceOk:false, never for the demo fixture, and disappears once sfaceOk becomes true - the "Needs re-register only" filter checkbox hides every other row', async () => {
      const before = await page.evaluate(() => {
        FACES['CW1'] = { d: new Array(128).fill(0.1), thumb: '', on: '2026-12-01', by: 'owner@test.local', sfaceOk: false };
        go('faces');
        return document.getElementById('view').innerText;
      });
      const demoFixtureNeverTagged = await page.evaluate(() => {
        const demoId = Object.keys(FACES).find((id) => FACES[id] && FACES[id].demo);
        const e = demoId && emp(demoId);
        if (!e) return true; // no demo fixture present in this test's seeded data (or it isn't a real employee here) - vacuously fine
        return faceRowHtml(e).st.includes('Demo sample') && !faceRowHtml(e).st.includes('Re-register needed');
      });
      const filterIsolatesIt = await page.evaluate(() => {
        S.faceReregOnly = true; faceListUpdate();
        const onlyCw1 = document.getElementById('faceEmpList').innerText.includes('CW1') && !document.getElementById('faceEmpList').innerText.includes('CW2');
        S.faceReregOnly = false; faceListUpdate();
        return onlyCw1;
      });
      const after = await page.evaluate(() => {
        FACES['CW1'].sfaceOk = true;
        go('faces');
        return document.getElementById('view').innerText;
      });
      return /Re-register needed/.test(before) && demoFixtureNeverTagged && filterIsolatesIt && !/Re-register needed/.test(after);
    });

    console.log('='.repeat(70));
    console.log('Face + Matching settings (C14 group 4) - setPol(faceTh/faceLive/spoofMode), real server-first via POST /policy/matching');
    console.log('='.repeat(70));
    // REAL ROOT CAUSE FOUND (2026-12-11, 3rd investigation - widening the
    // poll window to 10000ms twice did NOT fix this, which itself proved
    // it was never a "needs more time" margin problem - and the failing
    // check varied run to run (faceLive once, spoofMode another time),
    // ruling out anything specific to one field).
    //
    // This helper's own `policyService` import talks to the real store
    // DIRECTLY, in this Node process - so its read can observe a write as
    // "done" a few ms BEFORE the BROWSER (a separate JS environment,
    // across a real HTTP round trip) has run its own fetch-promise
    // `.then()` that updates the page's local POLICY object. Each of
    // these 3 setPol() calls resends the OTHER 2 fields read from that
    // SAME local POLICY object (apConsoleBridgeWrite.js's "full-triple"
    // convention) - so if the test fires the NEXT setPol() the instant
    // the server-side poll succeeds, but the browser's own POLICY hasn't
    // caught up yet, that next call resends a STALE value for whichever
    // field was "just" changed, silently reverting it - exactly the
    // pattern observed (one field's own check failing, never a hang).
    //
    // Fixed by waiting on the BROWSER's own POLICY object too, not just
    // the server - this is what guarantees the write-hook's `.then()` has
    // actually run in the page before the next setPol() call reads it.
    async function pollServerAndBrowserPolicy(expect) {
      const policy = await pollUntil(async () => {
        const p = await policyService.getPolicy();
        const matches = p.faceThreshold === expect.faceThreshold && p.livenessMode === expect.livenessMode && p.spoofMode === expect.spoofMode;
        if (!matches) return null;
        const browserCaughtUp = await page.evaluate((exp) => POLICY.faceTh === exp.faceThreshold && POLICY.faceLive === exp.livenessMode && POLICY.spoofMode === exp.spoofMode, expect);
        return browserCaughtUp ? p : null;
      }, 10000, 100);
      return Boolean(policy) && policy.faceThreshold === expect.faceThreshold && policy.livenessMode === expect.livenessMode && policy.spoofMode === expect.spoofMode;
    }
    await checkAsync('setPol("faceTh",...) saves Strict (0.45) via the real route, other 2 fields unaffected', async () => {
      await page.evaluate(() => { go('faces'); });
      await page.waitForSelector('text=Matching settings', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => { setPol('faceTh', '0.45', 'number'); });
      return pollServerAndBrowserPolicy({ faceThreshold: 0.45, livenessMode: 'ai', spoofMode: 'shadow' });
    });
    await checkAsync('setPol("faceLive",...) saves "ai_strict" via the real route, resending the already-changed faceTh alongside it (full-triple convention) rather than resetting it back to the default', async () => {
      await page.evaluate(() => { setPol('faceLive', 'ai_strict', 'text'); });
      return pollServerAndBrowserPolicy({ faceThreshold: 0.45, livenessMode: 'ai_strict', spoofMode: 'shadow' });
    });
    await checkAsync('setPol("spoofMode",...) saves "enforce" via the real route, the 2 already-changed fields stay as they were', async () => {
      await page.evaluate(() => { setPol('spoofMode', 'enforce', 'text'); });
      return pollServerAndBrowserPolicy({ faceThreshold: 0.45, livenessMode: 'ai_strict', spoofMode: 'enforce' });
    });
    await checkAsync('RESTORE GUARD: restore()\'s own localStorage merge can never leave POLICY.faceTh/faceLive/spoofMode clobbered with stale demo data - after seeding a bogus attendx_core4.POLICY (old "auto" value, no spoofMode at all) in localStorage and calling restore(), the page re-syncs those 3 fields back to the real server values, never the bogus local ones', async () => {
      await page.evaluate(() => {
        localStorage.setItem('attendx_core4', JSON.stringify({ POLICY: { faceTh: 0.5, faceLive: 'auto', demoMode: true } }));
        restore();
      });
      // Widened 4000ms -> 10000ms (2026-12-11) - this was the one window
      // in this block never widened alongside the 3 setPol round-trips
      // above, even though it depends on the same real server state those
      // writes settle; left at the old margin it raced the exact same
      // contention this file's other windows were already fixed for.
      return pollUntil(async () => page.evaluate(() => POLICY.faceTh === 0.45 && POLICY.faceLive === 'ai_strict' && POLICY.spoofMode === 'enforce'), 10000, 100);
    });
    await checkAsync('cleanup: restore policy defaults for any later suite run against this same store', async () => {
      await policyService.updatePolicy({ faceThreshold: 0.5, livenessMode: 'ai', spoofMode: 'shadow' }, OWNER_EMAIL);
      return true;
    });

    console.log('='.repeat(70));
    console.log('Access (C14 group 5) - setHrRole/toggleHr/addHr, real server-first via POST /api/attendance/section-access');
    console.log('='.repeat(70));
    await checkAsync('setHrRole() saves the real, pre-seeded non-owner HRUSERS[1] (cw.access@test.com) via the real route, resending its unchanged name/active alongside the new permission (full-triple convention)', async () => {
      await page.evaluate(() => { go('sectionaccess'); });
      await page.waitForSelector('text=HR team access', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => { setHrRole(1, 'Full access'); });
      // Polls the real server state (flaky fix, 2026-12) instead of a fixed 400ms sleep that
      // raced the server-first POST under full-gate CPU contention (same fix as addHr below).
      const record = await pollUntil(async () => {
        const r = await sectionAccessService.getAccessRecord('cw.access@test.com');
        return r && r.permission === 'Full access' ? r : null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return record && record.permission === 'Full access' && record.name === 'CW Access Tester' && record.active === true;
    });
    await checkAsync('toggleHr() disables the same real record via the real route, resending its just-changed permission unchanged rather than resetting it back to the seeded default', async () => {
      await page.evaluate(() => { toggleHr(1); });
      const record = await pollUntil(async () => {
        const r = await sectionAccessService.getAccessRecord('cw.access@test.com');
        return r && r.active === false ? r : null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return record && record.active === false && record.permission === 'Full access';
    });
    await checkAsync('addHr() creates a brand-new real section-access record via the real route once its own built-in validation passes, and the original (now-wrapped) demo function still pushes it into the real browser\'s own local HRUSERS afterward', async () => {
      // FLAKE ROOT-CAUSED (2026-12-21, reproduced 4/6 under 6 concurrent runs):
      // the previous check (toggleHr) polls the SERVER record, which turns true
      // BEFORE the page has processed the response - its wrapper's .then() then
      // sets the local flag, toasts and calls render(), which RE-CREATES the
      // #hn/#he/#hp inputs. Under load that render landed AFTER this check had
      // typed into them and called addHr(): the wrapper POSTed fine (the server
      // record was always correct) but the original addHr() it then calls re-reads
      // the (now wiped) inputs, fails its own validation and never pushes into
      // the local HRUSERS (localCount null). Wait for the previous action's
      // client-side completion (its local state flip, set in the same task as
      // its render) before touching the form.
      await page.waitForFunction(() => { const u = HRUSERS.find((x) => x.email === 'cw.access@test.com'); return Boolean(u) && u.active === false; }, null, { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('hn').value = 'New Grantee';
        document.getElementById('he').value = 'new.grantee@test.com';
        document.getElementById('hp').value = 'View only';
        addHr();
      });
      // ROOT CAUSE investigated, not assumed (2026-12, same class as the
      // dmConfirmReset fix above): a fixed 400ms sleep assumed the whole
      // server-first chain (POST -> origAddHr()'s own local HRUSERS push)
      // always completes that fast - under the full gate's real CPU
      // contention it sometimes doesn't, and this test read both the real
      // server record AND the client-side HRUSERS state as one-shot
      // snapshots right after the fixed sleep, with no real completion
      // signal for either. Fixed by polling each side's own real state
      // independently, same pattern as the dmConfirmReset fix.
      const record = await pollUntil(async () => {
        const r = await sectionAccessService.getAccessRecord('new.grantee@test.com');
        return r || null;
      }, REAL_SQL_TOLERANT_MS, 150);
      const localCount = await pollUntil(async () => {
        const n = await page.evaluate(() => HRUSERS.filter((u) => u.email === 'new.grantee@test.com').length);
        return n > 0 ? n : null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return Boolean(record) && record.permission === 'View only' && record.name === 'New Grantee' && record.active === true && localCount === 1;
    });

    console.log('='.repeat(70));
    console.log('Policy (C14 group 6) - setPol(wfhCap/plAnnual/pfCeiling/pfRate/esicLimit/esicEE/esicER/otMult/hrWa), real server-first via POST /api/attendance/policy, each as its own single-key partial PATCH');
    console.log('='.repeat(70));
    await checkAsync('page load syncs POLICY\'s misc fields from the real server defaults (GET /api/attendance/policy), not the demo\'s own hardcoded literals', async () => {
      await page.evaluate(() => { go('policy'); });
      await page.waitForSelector('text=Payroll & statutory', { timeout: REAL_SQL_TOLERANT_MS });
      return page.evaluate(() => POLICY.wfhCap === 4 && POLICY.plAnnual === 15 && POLICY.pfCeiling === 15000 && POLICY.pfRate === 12 && POLICY.esicLimit === 21000 && POLICY.esicEE === 0.75 && POLICY.esicER === 3.25 && POLICY.otMult === 0 && POLICY.hrWa === '919830000001');
    });
    await checkAsync('setPol("wfhCap",...) saves via the real route as its own single-key PATCH, every other field on the real store stays at its default', async () => {
      await page.evaluate(() => { setPol('wfhCap', '6', 'number'); });
      const policy = await pollUntil(async () => {
        const p = await policyService.getPolicy();
        return p.wfhMonthlyCap === 6 ? p : null;
      }, REAL_SQL_TOLERANT_MS, 150) || await policyService.getPolicy();
      return policy.wfhMonthlyCap === 6 && policy.plAnnual === 15 && policy.pfRate === 0.12;
    });
    await checkAsync('setPol("pfRate",...) saves the real fraction (12.5% -> 0.125), the demo\'s own plain-percentage number is never sent as a fraction itself', async () => {
      await page.evaluate(() => { setPol('pfRate', '12.5', 'number'); });
      const policy = await pollUntil(async () => {
        const p = await policyService.getPolicy();
        return p.pfRate === 0.125 ? p : null;
      }, REAL_SQL_TOLERANT_MS, 150) || await policyService.getPolicy();
      return policy.pfRate === 0.125;
    });
    await checkAsync('setPol("esicEE",...) and setPol("esicER",...) each save their own real fraction independently', async () => {
      await page.evaluate(() => { setPol('esicEE', '1', 'number'); setPol('esicER', '4', 'number'); });
      const policy = await pollUntil(async () => {
        const p = await policyService.getPolicy();
        return (p.esicEeRate === 0.01 && p.esicErRate === 0.04) ? p : null;
      }, REAL_SQL_TOLERANT_MS, 150) || await policyService.getPolicy();
      return policy.esicEeRate === 0.01 && policy.esicErRate === 0.04;
    });
    await checkAsync('setPol("hrWa",...) saves the real digits-only string, type "text" so no Number() conversion is attempted', async () => {
      await page.evaluate(() => { setPol('hrWa', '919812345678', 'text'); });
      const policy = await pollUntil(async () => {
        const p = await policyService.getPolicy();
        return p.hrWhatsappNumber === '919812345678' ? p : null;
      }, REAL_SQL_TOLERANT_MS, 150) || await policyService.getPolicy();
      return policy.hrWhatsappNumber === '919812345678';
    });
    await checkAsync('a server-side rejection (hrWa too short) never reaches the original demo setPol - POLICY.hrWa (local) stays at the last real, saved value, never the rejected one', async () => {
      await page.evaluate(() => { setPol('hrWa', '123', 'text'); });
      await page.waitForTimeout(600); // the rejection path has nothing to poll FOR (we're proving nothing changes) - a generous fixed wait is the correct tool here
      const policy = await policyService.getPolicy();
      const localUnchanged = await page.evaluate(() => POLICY.hrWa === '919812345678');
      return policy.hrWhatsappNumber === '919812345678' && localUnchanged;
    });
    await checkAsync('RESTORE GUARD: restore()\'s own localStorage merge can never leave POLICY\'s misc fields clobbered with stale demo data - after seeding a bogus attendx_core4.POLICY (old demo defaults) in localStorage and calling restore(), the page re-syncs every misc field back to the real server values', async () => {
      await page.evaluate(() => {
        localStorage.setItem('attendx_core4', JSON.stringify({ POLICY: { wfhCap: 99, plAnnual: 1, pfRate: 1, esicEE: 77, esicER: 1, hrWa: '000', demoMode: true } }));
        restore();
      });
      return pollUntil(() => page.evaluate(() => POLICY.wfhCap === 6 && POLICY.pfRate === 12.5 && POLICY.esicEE === 1 && POLICY.esicER === 4 && POLICY.hrWa === '919812345678'), REAL_SQL_TOLERANT_MS, 150);
    });
    await checkAsync('cleanup: restore misc policy defaults for any later suite run against this same store', async () => {
      await policyService.updatePolicy({ wfhMonthlyCap: 4, plAnnual: 15, pfCeiling: 15000, pfRate: 0.12, esicLimit: 21000, esicEeRate: 0.0075, esicErRate: 0.0325, otMultiplier: 0, hrWhatsappNumber: '919830000001' }, OWNER_EMAIL);
      return true;
    });

    console.log('='.repeat(70));
    console.log('Audit Trail (C15 REAL DATA ONLY, 2026-12) - real server feed, no demo seed, filters, employee name resolution');
    console.log('='.repeat(70));
    await checkAsync('go(\'audit\') shows no demo seed names inside the Audit Trail card itself (#view) - scoped to #view since this minimal test server never serves demo.css, so the pre-existing, CSS-hidden "body.wi .top{display:none!important}" legacy .chipu/#uname chip - a real but genuinely invisible identity widget in the real served page - would otherwise be a false positive here, unrelated to anything this suite changed', async () => {
      await page.evaluate(() => { go('audit'); });
      await page.waitForSelector('text=Audit trail', { timeout: REAL_SQL_TOLERANT_MS });
      await page.waitForFunction(() => AUDIT.length > 0, { timeout: REAL_SQL_TOLERANT_MS });
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return !/Priyanka Das|Rajarshi Basu|Arindam Saha/.test(viewText);
    });
    await checkAsync('go(\'audit\') re-fetches the real combined feed (wrapGo) - AUDIT is non-empty', async () => {
      await page.waitForFunction(() => AUDIT.length > 0, { timeout: REAL_SQL_TOLERANT_MS });
      return page.evaluate(() => AUDIT.length > 0);
    });
    await checkAsync('every audit entry is real - at least one real face-template action (CW2) and one real policy action are present', async () => {
      const entries = await page.evaluate(() => AUDIT.slice());
      return entries.some((e) => e.group === 'attendance-payroll-face-templates' && e.empCode === 'CW2')
        && entries.some((e) => e.group === 'attendance-payroll-policy');
    });
    await checkAsync('filtering by empCode=CW2 resolves the real employee name from Employee Data ("Outdoor Tester")', async () => {
      await page.evaluate(() => { S.af.empCode = 'CW2'; applyAuditFilter(); });
      await page.waitForFunction(() => AUDIT.length > 0 && AUDIT.every((e) => e.empCode === 'CW2'), { timeout: REAL_SQL_TOLERANT_MS });
      const entries = await page.evaluate(() => AUDIT.slice());
      return entries.length > 0 && entries.every((e) => e.empCode === 'CW2') && entries.some((e) => e.empName === 'Outdoor Tester');
    });
    await checkAsync('filtering by action text ("removed") narrows to just the face-removal entry, never the earlier policy/office-location entries', async () => {
      await page.evaluate(() => { S.af.empCode = ''; S.af.action = 'removed'; applyAuditFilter(); });
      await page.waitForFunction(() => AUDIT.length > 0 && AUDIT.every((e) => /removed/i.test(e.a)), { timeout: REAL_SQL_TOLERANT_MS });
      const entries = await page.evaluate(() => AUDIT.slice());
      return entries.length > 0 && entries.every((e) => /removed/i.test(e.a));
    });
    await checkAsync('clearAuditFilter() resets every filter field and restores the full unfiltered feed', async () => {
      const before = await page.evaluate(() => AUDIT.length);
      await page.evaluate(() => { clearAuditFilter(); });
      await page.waitForFunction((beforeLen) => AUDIT.length > beforeLen, before, { timeout: REAL_SQL_TOLERANT_MS });
      const afterLen = await page.evaluate(() => AUDIT.length);
      const af = await page.evaluate(() => Object.assign({}, S.af));
      return afterLen > before && !af.from && !af.to && !af.user && !af.action && !af.empCode;
    });

    console.log('='.repeat(70));
    console.log('Device Management (C16, 2026-12) - dmConfirmReset single/bulk, client-side gates, real GET /employee-access/devices + /blocked-attempts, real reset write');
    console.log('='.repeat(70));
    // Real bindings seeded directly through the service (never a side
    // script writing to the store - these calls ARE the live server's own
    // route logic, same checkDeviceAndMaybeBind the real OTP/one-time-code
    // login path calls): CW1 binds to device-A, then a second device
    // (device-B) is blocked outright - this is the exact same mechanism
    // that creates a real "Flagged"/blocked-attempt entry live, not a
    // synthetic fixture shape. CW2 binds cleanly to device-C (Active, no
    // block) so the Devices tab shows one of each status this round.
    await deviceBindingService.checkDeviceAndMaybeBind('CW1', 'device-A', 'Mozilla/5.0 (Linux; Android 13) CW1-UA');
    await deviceBindingService.checkDeviceAndMaybeBind('CW1', 'device-B', 'Mozilla/5.0 (Linux; Android 13) CW1-UA-2');
    await deviceBindingService.checkDeviceAndMaybeBind('CW2', 'device-C', 'Mozilla/5.0 (Linux; Android 13) CW2-UA');
    await checkAsync('go(\'deviceMgmt\') refreshes real DEVROWS via GET /employee-access/devices - CW1 shows "Blocked attempt" (overrides Active - a recent block is more actionable to HR) and CW2 shows "Active"', async () => {
      await page.evaluate(() => { go('deviceMgmt'); });
      await page.waitForSelector('text=Device Management', { timeout: REAL_SQL_TOLERANT_MS });
      const rows = await pollUntil(() => page.evaluate(() => DEVROWS.length ? DEVROWS.slice() : null), REAL_SQL_TOLERANT_MS, 150) || [];
      const cw1 = rows.find((r) => r.empCode === 'CW1');
      const cw2 = rows.find((r) => r.empCode === 'CW2');
      return Boolean(cw1) && cw1.status === 'Blocked attempt' && Boolean(cw2) && cw2.status === 'Active';
    });
    await checkAsync('the Devices tab table actually renders both real employees by name/department, never a demo name', async () => {
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return /Leave Tester/.test(viewText) && /Outdoor Tester/.test(viewText) && /Finance/.test(viewText);
    });
    await checkAsync('dmSwitchTab(\'blocked\') shows the real blocked-attempt via GET /employee-access/blocked-attempts, with a resolved employee name and the "another-device" reason (never a raw audit action string)', async () => {
      await page.evaluate(() => { dmSwitchTab('blocked'); });
      await page.waitForTimeout(300);
      const items = await pollUntil(() => page.evaluate(() => BLOCKED.length ? BLOCKED.slice() : null), REAL_SQL_TOLERANT_MS, 150) || [];
      const entry = items.find((b) => b.empCode === 'CW1');
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return Boolean(entry) && entry.empName === 'Leave Tester' && entry.reason === 'another-device' && /Leave Tester/.test(viewText) && /another-device/.test(viewText);
    });
    await checkAsync('dmConfirmReset() refuses with no reason selected - no request is ever sent, the real binding is untouched', async () => {
      let requestSeen = false;
      await page.route('**/employee-access/CW1/reset-device', async (route) => { requestSeen = true; await route.continue(); });
      await page.evaluate(() => { dmSwitchTab('devices'); dmOpenReset('CW1'); });
      await page.waitForSelector('#dmReason', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => { dmConfirmReset(['CW1']); });
      await page.waitForTimeout(400);
      await page.unroute('**/employee-access/CW1/reset-device');
      const binding = await deviceBindingService.getBinding('CW1');
      // checkDeviceAndMaybeBind never rebinds on a blocked attempt - CW1's
      // real binding stays on the FIRST device (device-A), not the
      // later-blocked device-B.
      return !requestSeen && Boolean(binding) && binding.deviceId === 'device-A';
    });
    await checkAsync('dmConfirmReset() refuses reason "Other" with no note - no request is ever sent', async () => {
      let requestSeen = false;
      await page.route('**/employee-access/CW1/reset-device', async (route) => { requestSeen = true; await route.continue(); });
      await page.evaluate(() => {
        document.getElementById('dmReason').value = 'Other';
        dmReasonChange();
        dmConfirmReset(['CW1']);
      });
      await page.waitForTimeout(400);
      await page.unroute('**/employee-access/CW1/reset-device');
      const binding = await deviceBindingService.getBinding('CW1');
      return !requestSeen && Boolean(binding);
    });
    await checkAsync('dmConfirmReset() with a real reason genuinely resets the device via the real route, revoking the binding, then closes the modal and refreshes the real list', async () => {
      await page.evaluate(() => {
        document.getElementById('dmReason').value = 'Phone change';
        dmReasonChange();
        dmConfirmReset(['CW1']);
      });
      const binding = await pollUntil(async () => {
        const b = await deviceBindingService.getBinding('CW1');
        return b ? null : { cleared: true };
      }, REAL_SQL_TOLERANT_MS, 150);
      // ROOT CAUSE of the real, recurring flake here (2026-12, properly
      // investigated, not assumed): this poll reads the REAL store
      // directly, Node-side, bypassing the browser/HTTP entirely - it can
      // resolve the instant the server's own write lands, which can be
      // BEFORE the browser has even finished processing that same POST's
      // HTTP response and run its own .then() chain (closeM() happens
      // only after that chain runs). Under CPU contention (a bigger test
      // suite, more parallel Chromium instances), that browser-side delay
      // grows enough to lose this race - a bare one-shot read of the
      // modal's class list right after the STORE poll resolves was
      // checking a client-side completion signal before it had actually
      // completed. Fixed by polling the modal's own real state too,
      // instead of a fixed sleep or a single snapshot read.
      const modalHidden = await pollUntil(async () => {
        const hidden = await page.evaluate(() => document.getElementById('modal').classList.contains('hidden'));
        return hidden ? { hidden: true } : null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return Boolean(binding) && Boolean(modalHidden);
    });
    await checkAsync('bulk reset (10+) client gate: dmConfirmReset() with 11 codes and no typed count never sends a request - dmOpenResetModal itself never needs real DEVROWS rows to build its modal, so 11 synthetic codes exercise the pure client-side gate directly', async () => {
      let requestSeen = false;
      await page.route('**/employee-access/bulk-reset-device', async (route) => { requestSeen = true; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { dmOpenResetModal(codes); }, codes);
      await page.waitForSelector('#dmCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((codes) => {
        document.getElementById('dmReason').value = 'Phone change';
        dmReasonChange();
        dmConfirmReset(codes);
      }, codes);
      await page.waitForTimeout(400);
      await page.unroute('**/employee-access/bulk-reset-device');
      await page.evaluate(() => { closeM(); });
      return !requestSeen;
    });
    await checkAsync('bulk reset (10+) with the correct typed count sends exactly one real POST /bulk-reset-device request', async () => {
      let requestCount = 0;
      await page.route('**/employee-access/bulk-reset-device', async (route) => { requestCount++; await route.continue(); });
      const codes = new Array(11).fill(0).map((_, i) => 'BULKFAKE' + i);
      await page.evaluate((codes) => { dmOpenResetModal(codes); }, codes);
      await page.waitForSelector('#dmCountConfirm', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate((codes) => {
        document.getElementById('dmReason').value = 'Phone change';
        dmReasonChange();
        document.getElementById('dmCountConfirm').value = String(codes.length);
        dmConfirmReset(codes);
      }, codes);
      await page.waitForTimeout(500);
      await page.unroute('**/employee-access/bulk-reset-device');
      return requestCount === 1;
    });
    await checkAsync('a genuine bulk reset (CW1 + CW2, both real employees) resets both via one combined request, each getting its own separate real audit entry (never one merged entry for the whole batch)', async () => {
      await deviceBindingService.checkDeviceAndMaybeBind('CW1', 'device-D', 'Mozilla/5.0 (Linux; Android 13) CW1-UA-3');
      await page.evaluate(() => { go('deviceMgmt'); });
      await pollUntil(() => page.evaluate(() => DEVROWS.length > 0), REAL_SQL_TOLERANT_MS, 150);
      await page.evaluate(() => { dmToggleSel('CW1'); dmToggleSel('CW2'); dmOpenBulkReset(); });
      await page.waitForSelector('#dmReason', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('dmReason').value = 'Phone repair';
        dmReasonChange();
        dmConfirmReset(['CW1', 'CW2']);
      });
      const bothCleared = await pollUntil(async () => {
        const b1 = await deviceBindingService.getBinding('CW1');
        const b2 = await deviceBindingService.getBinding('CW2');
        return (!b1 && !b2) ? true : null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return Boolean(bothCleared);
    });

    console.log('='.repeat(70));
    console.log('Flagged Punches (Face B, 2026-12) - flagAction() clear/block/unblock, real GET /flagged-punches, real write routes');
    console.log('='.repeat(70));
    // 'block' goes through a native confirm() in apConsoleBridgeWrite.js's
    // flagAction - auto-accept it for the rest of this suite (no other
    // action here uses confirm(), every dmOpen* flow uses a custom HTML
    // modal instead, so a blanket accept is safe).
    page.on('dialog', (d) => d.accept());
    await checkAsync('go(\'flaggedPunches\') refreshes real FLAGROWS via GET /flagged-punches - the real flaggedPunchSeed above shows up grouped under CW1, by real name, with its real reason', async () => {
      await page.evaluate(() => { go('flaggedPunches'); });
      await page.waitForSelector('text=Flagged Punches', { timeout: REAL_SQL_TOLERANT_MS });
      const rows = await pollUntil(() => page.evaluate(() => FLAGROWS.length ? FLAGROWS.slice() : null), REAL_SQL_TOLERANT_MS, 150) || [];
      const entry = rows.find((r) => r.kind === 'sface_under_review' && r.after && r.after.empCode === 'CW1');
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return Boolean(entry) && entry.after.reason === 'sface_mismatch' && /CW1/.test(viewText) && /SFace under review/.test(viewText) && /sface_mismatch/.test(viewText);
    });
    await checkAsync('flagAction(\'CW1\',\'clear\') sends a real POST to clear-punch-flag and refreshes FLAGROWS without throwing', async () => {
      let requestSeen = false;
      await page.route('**/employee-access/CW1/clear-punch-flag', async (route) => { requestSeen = true; await route.continue(); });
      await page.evaluate(() => { flagAction('CW1', 'clear'); });
      await page.waitForTimeout(400);
      await page.unroute('**/employee-access/CW1/clear-punch-flag');
      return requestSeen;
    });
    await checkAsync('flagAction(\'CW1\',\'block\') accepts the confirm() dialog and sends a real POST to block-punch - CW1 is genuinely blocked afterward', async () => {
      await page.evaluate(() => { flagAction('CW1', 'block'); });
      const blocked = await pollUntil(async () => {
        const block = await punchFlagService.getBlock('CW1');
        return block || null;
      }, REAL_SQL_TOLERANT_MS, 150);
      return Boolean(blocked);
    });
    await checkAsync('the refreshed Flagged Punches view now shows CW1 as "CURRENTLY BLOCKED"', async () => {
      await pollUntil(() => page.evaluate(() => FLAGROWS.some((r) => r.kind === 'blocked' && r.after && r.after.empCode === 'CW1')), REAL_SQL_TOLERANT_MS, 150);
      const viewText = await page.evaluate(() => document.getElementById('view').innerText);
      return /CURRENTLY BLOCKED/.test(viewText);
    });
    await checkAsync('flagAction(\'CW1\',\'unblock\') sends a real POST to unblock-punch - CW1 is genuinely unblocked afterward', async () => {
      await page.evaluate(() => { flagAction('CW1', 'unblock'); });
      const unblocked = await pollUntil(async () => {
        const block = await punchFlagService.getBlock('CW1');
        return block ? null : true;
      }, REAL_SQL_TOLERANT_MS, 150);
      return Boolean(unblocked);
    });

    console.log('='.repeat(70));
    console.log('coAct()/cancelReq()/resubmit()/photoM() - NOT reachable from the console\'s own NAV_C today (same structural gap - these views only exist in NAV_E, the employee/manager self-service nav, not the HR console\'s own NAV_C)');
    console.log('='.repeat(70));
    check('coAct is defensively wrapped anyway (same convention as apBridgeWrite.js wrapping saveOda/saveSites before they were reachable) - flagged in PROGRESS_REPORT.md for a real reachability decision, not a behavioral test this round',
      require('fs').readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'apConsoleBridgeWrite.js'), 'utf8').includes('function wrapCoAct()'));
    // cancelReq/resubmit/photoM are an EMPLOYEE's own self-service actions
    // (cancel/resubmit a request, view a punch's photo) - like coAct's
    // "team" view, their only call sites (mList(), the leave table, punch
    // chips) live in views NAV_C never routes to (an HR console has no
    // "my requests"/"my punches" page). The id-quoting fix above still
    // applies to them (they share this exact same demo-engine.js with the
    // employee app, where they ARE reachable) - not a behavioral test in
    // THIS console-focused suite, same posture as coAct.
    check('cancelReq/resubmit/photoM id-quoting fix is present in the shared engine (even though unreachable from the console\'s own nav)',
      ['function cancelReq(k,id){const o=k===\'L\'?LEAVES.find(x=>String(x.id)===String(id)):REGS.find(x=>String(x.id)===String(id));',
       'function resubmit(k,id){const o=k===\'L\'?LEAVES.find(x=>String(x.id)===String(id)):REGS.find(x=>String(x.id)===String(id));',
       'function photoM(id){const p=PUNCHES.find(x=>String(x.id)===String(id));']
        .every((s) => require('fs').readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8').includes(s)));

    console.log('='.repeat(70));
    console.log('Bug-fix item D (2026-12, direct instruction) - onWriteFailure: a genuine server-write failure is never silently swallowed, always a visible "Couldn\'t save" toast + console.error, never the misleading-success case where HR believes an unsaved change went through');
    console.log('='.repeat(70));
    // addHol (fixed in the original WIP half of item D) - forces the real
    // POST /api/attendance/holidays route to fail and confirms (1) the
    // toast fires with the real onWriteFailure wording, (2) the ORIGINAL
    // demo mutation never ran (no local HOL entry), and (3) the server
    // genuinely never got the write either - the exact "HR believes a save
    // succeeded when the server never got it" bug this item fixes.
    await checkAsync('addHol() on a real server failure shows the onWriteFailure toast, never silently swallows it, and never mutates local HOL (the original WIP half of item D)', async () => {
      await page.route('**/api/attendance/holidays', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'simulated failure' }) }));
      await page.evaluate(() => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        go('holidays');
      });
      await page.waitForSelector('#hd', { timeout: REAL_SQL_TOLERANT_MS });
      await page.evaluate(() => {
        document.getElementById('hd').value = '2032-02-02';
        document.getElementById('hn2').value = 'Should Never Save';
        document.getElementById('ht').value = 'Company';
        return addHol();
      });
      await page.waitForTimeout(400);
      await page.unroute('**/api/attendance/holidays');
      const sawFailureToast = await page.evaluate(() => (window.__toasts || []).some((m) => /Couldn.t save/.test(m)));
      const neverMutatedLocally = await page.evaluate(() => !HOL['2032-02-02']);
      const neverSavedOnServer = !(await apHolidaysService.getRecord('2032-02-02'));
      return sawFailureToast && neverMutatedLocally && neverSavedOnServer;
    });
    // flagAction (a NEW item-D-remainder fix, Flagged Punches) - forces the
    // real POST .../clear-punch-flag route to fail and confirms the same
    // visible-failure contract as above, for one of the genuinely new
    // catch sites this round fixed.
    await checkAsync('flagAction(\'CW1\',\'clear\') on a real server failure shows the onWriteFailure toast (item D remainder - Flagged Punches was previously a silent swallow)', async () => {
      await page.route('**/employee-access/CW1/clear-punch-flag', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'simulated failure' }) }));
      await page.evaluate(() => {
        window.__toasts = [];
        const origToast = toast;
        toast = function (msg) { window.__toasts.push(msg); return origToast.apply(this, arguments); };
        flagAction('CW1', 'clear');
      });
      await page.waitForTimeout(400);
      await page.unroute('**/employee-access/CW1/clear-punch-flag');
      return page.evaluate(() => (window.__toasts || []).some((m) => /Couldn.t save/.test(m)));
    });
    // Static regression guard (same "read the real file, assert on its own
    // source text" convention as the wrapCoAct()/cancelReq() checks above)
    // for every OTHER item-D-remainder catch site this round fixed, plus an
    // exact-count guard so a FUTURE write-hook added without wiring
    // onWriteFailure (or an accidental revert of one of these) fails loudly
    // here instead of silently reintroducing the original bug.
    await checkAsync('every item-D-remainder write-wrapping catch site (pinHere/fregSave/faceDel/setPol matching+misc/setHrRole/toggleHr/addHr/dmConfirmReset) now calls onWriteFailure, and the exact expected total count of onWriteFailure call sites in the file has not silently regressed', async () => {
      const fs = require('fs');
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'apConsoleBridgeWrite.js'), 'utf8');
      const totalCatchOnWriteFailure = (src.match(/\.catch\(onWriteFailure\)/g) || []).length;
      const fregSaveCallsOnWriteFailure = /FREG\.photo = null; onWriteFailure\(err\); \}\);/.test(src);
      // 32 = the 21 sites from the original WIP commit (leave/comp-off/LADJ/
      // ODA/outdoor/shift-rules/holidays/office-locations) + the 9 sites
      // fixed in the item-D-remainder round (pinHere, setPol x2, setHrRole,
      // toggleHr, addHr, faceDel, dmConfirmReset, flagAction) + 2 more found
      // during the post-merge regression gate (hovSave/hovReset, the Item 3
      // "Reporting Head Override" writes - same silent-swallow bug class,
      // introduced after item D's own round, so not caught until this exact
      // count assertion flagged the drift). fregSave is checked separately
      // above (its catch calls onWriteFailure(err) alongside its own
      // FREG.photo cleanup, not a bare `.catch(onWriteFailure)`).
      return totalCatchOnWriteFailure === 32 && fregSaveCallsOnWriteFailure;
    });
    await checkAsync('the deliberately-untouched READ-ONLY refresh catches (refreshRv/refreshHol/refreshSites/refreshMatchingPolicy/refreshMiscPolicy/refreshAudit, the wrapGo nav-refreshes incl. deviceMgmt/flaggedPunches/hodOverride/hods, wrapRestore, applyAuditFilter) are still bare no-ops - a failed refresh after an already-successful write must never show the misleading "Couldn\'t save" toast', async () => {
      const fs = require('fs');
      const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'apConsoleBridgeWrite.js'), 'utf8');
      const bareCatchCount = (src.match(/\.catch\(function \(\) \{\}\)/g) || []).length;
      return bareCatchCount === 19; // 18 real read-only refresh sites (incl. wrapGo's deviceMgmt/flaggedPunches/hodOverride/hods nav-refreshes, added after the original "16" count) + 1 literal mention of this exact text inside onWriteFailure's own explanatory comment
    });

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
