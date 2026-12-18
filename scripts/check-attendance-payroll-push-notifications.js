// AttendX Web Push PWA (2026-12, feature/push-notifications) - pure unit/
// integration suite for pushService.js's own notification logic. NEVER
// sends a real push (webPushClient.sendNotification is replaced with a
// recording mock BEFORE pushService.js is required - see webPushClient.js's
// own header for why this seam exists) and NEVER opens a real SQL
// connection (apPushSqlService's own exported functions are replaced with
// an in-memory fake store the same way, so this suite runs with zero
// external dependencies/credentials, every time, everywhere).
//
// Covers the two structural-safety invariants called out by name (direct
// instruction): a self-approval never notifies the approver about their
// own request, and a manager who does not actually manage an employee
// right now is never notified about that employee's request - both
// enforced by pushService.notifyNewRequest's own fresh
// effectiveApproverService.effectiveApproverOf() lookup, never a
// caller-supplied approver code (see that function's own comment).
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

// ---------------- Mocks, installed BEFORE pushService.js is required
// (Node caches modules by resolved path - these are the SAME object
// instances pushService.js itself will `require()` and call methods on
// via property access, e.g. `apPushSqlService.listEnabledForEmployee(...)`
// - never destructured at require time anywhere in that file, confirmed
// by reading it, which is exactly what makes this monkeypatch-before-
// require seam work). ----------------
const apPushSqlService = require('../src/attendancePayroll/sql/apPushSqlService');
const webPushClient = require('../src/attendancePayroll/webPushClient');
const effectiveApproverService = require('../src/attendancePayroll/effectiveApproverService');
const employeeService = require('../src/employeeService');

// In-memory fake subscription store - one row per (empCode, endpoint).
let fakeRows = [];
function resetFakeStore() { fakeRows = []; }
apPushSqlService.isPushFeatureEnabled = () => true; // every test below assumes the feature is ON (VAPID configured)
apPushSqlService.listEnabledForEmployee = async (empCode) => fakeRows.filter((r) => r.empCode === empCode && r.enabled);
apPushSqlService.disableByEndpoint = async (endpoint) => { const r = fakeRows.find((x) => x.endpoint === endpoint); if (r) r.enabled = false; };
apPushSqlService.markSendOk = async () => {};
apPushSqlService.upsertSubscription = async (row) => { fakeRows.push(Object.assign({ enabled: true, prefs: { requestUpdates: true, newRequests: true, dailyTeamSummary: true } }, row)); return fakeRows[fakeRows.length - 1]; };

// Sent-notification recorder - the real assertion surface for every test
// below (what was sent, to whom, with what title/body).
let sent = [];
webPushClient.sendNotification = async (subscription, body) => {
  sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(body) });
};
webPushClient.setVapidDetails = () => {};

// Fake org chart: EMP1 reports to MGR1; EMP2 reports to nobody resolvable
// (no_hod); MGR2 manages nobody (not EMP1's manager).
const APPROVER_MAP = { EMP1: 'MGR1', EMP2: null };
effectiveApproverService.effectiveApproverOf = async (empCode) => {
  const approver = APPROVER_MAP[empCode];
  if (!approver) return { empCode: null, name: null, source: 'none', reason: 'no_hod' };
  return { empCode: approver, name: approver, source: 'hod' };
};
employeeService.getEmployeeData = async () => ({
  employees: [
    { employeeId: 'EMP1', name: 'Rahul Sen', status: 'ACTIVE' },
    { employeeId: 'EMP2', name: 'Priya Das', status: 'ACTIVE' },
    { employeeId: 'MGR1', name: 'Arindam Saha', status: 'ACTIVE' },
    { employeeId: 'MGR2', name: 'Someone Else', status: 'ACTIVE' }
  ]
});

process.env.AP_PILOT_MODE = ''; // unit suite runs with no pilot restriction unless a specific test opts in

const pushService = require('../src/attendancePayroll/pushService');

function sub(empCode, endpointSuffix, prefs) {
  return { empCode, endpoint: 'https://push.example/' + empCode + '-' + endpointSuffix, p256dh: 'p256dh-' + empCode, auth: 'auth-' + empCode, enabled: true, prefs: prefs || { requestUpdates: true, newRequests: true, dailyTeamSummary: true } };
}

async function main() {
  console.log('='.repeat(70));
  console.log('AttendX push notifications - pushService unit/integration suite (no real DB, no real web-push)');
  console.log('='.repeat(70));

  // ---------------- Date formatting ----------------
  check('formatDateShort("2026-12-21") -> "21 Dec"', pushService.formatDateShort('2026-12-21') === '21 Dec');
  check('formatDateRange same-month -> "21–24 Dec"', pushService.formatDateRange('2026-12-21', '2026-12-24') === '21–24 Dec');
  check('formatDateRange cross-month -> "28 Dec – 3 Jan"', pushService.formatDateRange('2026-12-28', '2027-01-03') === '28 Dec – 3 Jan');
  check('formatDateRange single date collapses (comp-off, from===to)', pushService.formatDateRange('2026-12-25', '2026-12-25') === '25 Dec');

  // ---------------- notifyNewRequest: correct payload + correct recipient ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  await checkAsync('New leave request notifies the real approver (MGR1), never EMP1 (the requester)', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-24' });
    return sent.length === 1 && sent[0].endpoint.indexOf('MGR1') !== -1;
  });
  check('payload title is "New leave request" for a PL type', sent[0] && sent[0].payload.title === 'New leave request');
  check('payload body is "Rahul Sen · 21–24 Dec"', sent[0] && sent[0].payload.body === 'Rahul Sen · 21–24 Dec');
  check('payload tag de-duplicates same logical request (empCode+from)', sent[0] && sent[0].payload.tag === 'ap-new-request-EMP1-2026-12-21');
  check('payload screen targets manager-approvals (deep-link)', sent[0] && sent[0].payload.screen === 'manager-approvals');

  // ---------------- notifyNewRequest noun variants ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'WFH', from: '2026-12-21', to: '2026-12-21' });
  check('WFH request title is "New WFH request"', sent[0] && sent[0].payload.title === 'New WFH request');
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'OUTDOOR', from: '2026-12-21', to: '2026-12-21' });
  check('Outdoor request title is "New Outdoor duty request"', sent[0] && sent[0].payload.title === 'New Outdoor duty request');
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'CO', from: '2026-12-25', to: '2026-12-25' });
  check('Comp-off request title is "New comp-off request"', sent[0] && sent[0].payload.title === 'New comp-off request');

  // ---------------- STRUCTURAL SAFETY: self-approval never notifies ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP2', 'phone')); // EMP2 has no resolvable approver at all (no_hod)
  await checkAsync('An employee with no resolvable approver (no_hod) sends nothing (never themself as a fallback)', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP2', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 0;
  });

  // ---------------- STRUCTURAL SAFETY: non-reportee manager never notified ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR2', 'phone')); // MGR2 has a subscription but does NOT manage EMP1
  await checkAsync('MGR2 (not EMP1\'s real approver) never gets notified about EMP1\'s request', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 0; // MGR1 (the real approver) has no subscription row in THIS test, MGR2 must still get nothing
  });

  // ---------------- notifyRequestDecided ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'phone'));
  await pushService.notifyRequestDecided({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-24', decision: 'Approved' });
  check('Approved leave -> "Your leave for 21–24 Dec is approved"', sent[0] && sent[0].payload.title === 'Your leave for 21–24 Dec is approved');
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'phone'));
  await pushService.notifyRequestDecided({ empCode: 'EMP1', type: 'WFH', from: '2026-12-21', to: '2026-12-21', decision: 'Review' });
  check('Sent-back WFH -> "Your WFH for 21 Dec sent back — please check"', sent[0] && sent[0].payload.title === 'Your WFH for 21 Dec sent back — please check');
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'phone'));
  await pushService.notifyRequestDecided({ empCode: 'EMP1', type: 'OUTDOOR', from: '2026-12-21', to: '2026-12-21', decision: 'Rejected' });
  check('Rejected outdoor duty -> "Your outdoor duty for 21 Dec is rejected"', sent[0] && sent[0].payload.title === 'Your outdoor duty for 21 Dec is rejected');
  check('decided payload screen targets my-requests', sent[0] && sent[0].payload.screen === 'my-requests');

  // ---------------- notifyCompOffCredited ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'phone'));
  await pushService.notifyCompOffCredited({ empCode: 'EMP1', date: '2026-12-25', days: 0.5 });
  check('Half-day comp-off -> "½ day comp-off added for 25 Dec"', sent[0] && sent[0].payload.title === '½ day comp-off added for 25 Dec');
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'phone'));
  await pushService.notifyCompOffCredited({ empCode: 'EMP1', date: '2026-12-25', days: 1 });
  check('Full-day comp-off -> "1 day comp-off added for 25 Dec"', sent[0] && sent[0].payload.title === '1 day comp-off added for 25 Dec');

  // ---------------- Daily team summary payload ----------------
  const summaryPayload = pushService.buildDailyTeamSummaryPayload({ inCount: 8, leaveWfhCount: 2, notMarked: 1, dateYmd: '2026-12-18' });
  check('Daily summary -> "Team today: 8 in · 2 leave/WFH · 1 not marked"', summaryPayload.title === 'Team today: 8 in · 2 leave/WFH · 1 not marked');
  check('Daily summary screen targets manager-home', summaryPayload.screen === 'manager-home');

  // ---------------- prefs gating - a device that turned a type off never receives it ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone', { requestUpdates: true, newRequests: false, dailyTeamSummary: true }));
  await checkAsync('A device with newRequests OFF never gets a "new request" push, even though it is enabled/subscribed', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 0;
  });

  // ---------------- Reliability: 404/410 auto-disables, never retried ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'gone-device'));
  const originalSend = webPushClient.sendNotification;
  let sendAttempts = 0;
  webPushClient.sendNotification = async () => { sendAttempts++; const err = new Error('gone'); err.statusCode = 410; throw err; };
  await pushService.notifyRequestDecided({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21', decision: 'Approved' });
  check('a 410 response is never retried (exactly 1 attempt)', sendAttempts === 1);
  check('a 410 response auto-disables that subscription row', fakeRows[0].enabled === false);
  webPushClient.sendNotification = originalSend;

  // ---------------- Reliability: a transient failure is retried exactly once, then given up on silently ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('EMP1', 'flaky-device'));
  let transientAttempts = 0;
  webPushClient.sendNotification = async () => { transientAttempts++; throw new Error('ECONNRESET'); };
  let threw = false;
  try {
    await pushService.notifyRequestDecided({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21', decision: 'Approved' });
  } catch (err) { threw = true; }
  check('a transient (non-404/410) failure is retried exactly once (2 attempts total)', transientAttempts === 2);
  check('a push failure NEVER throws back to the caller (fire-and-forget, the real business action must never fail because of this)', threw === false);
  check('a transient failure (not 404/410) does NOT auto-disable the row', fakeRows[0].enabled === true);
  webPushClient.sendNotification = originalSend;

  // ---------------- Pilot-mode recipient gate ----------------
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  process.env.AP_PILOT_MODE = '1';
  process.env.AP_PILOT_EMPLOYEES = 'SOMEONE_ELSE';
  await checkAsync('Pilot mode ON, approver NOT in AP_PILOT_EMPLOYEES - nothing is sent', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 0;
  });
  process.env.AP_PILOT_EMPLOYEES = 'MGR1';
  await checkAsync('Pilot mode ON, approver IS in AP_PILOT_EMPLOYEES - sent normally', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 1;
  });
  process.env.AP_PILOT_MODE = '';
  process.env.AP_PILOT_EMPLOYEES = '';

  // ---------------- canSendTestNotification gate ----------------
  check('Owner (AR000356) can always send a test notification', pushService.canSendTestNotification('AR000356'));
  check('A non-owner, non-pilot employee cannot send a test notification', !pushService.canSendTestNotification('EMP1'));
  process.env.AP_PILOT_EMPLOYEES = 'EMP1';
  check('A pilot-listed employee can send a test notification', pushService.canSendTestNotification('EMP1'));
  process.env.AP_PILOT_EMPLOYEES = '';

  // ---------------- Feature-off posture: VAPID unconfigured => total silent no-op ----------------
  apPushSqlService.isPushFeatureEnabled = () => false;
  resetFakeStore(); sent = [];
  fakeRows.push(sub('MGR1', 'phone'));
  await checkAsync('Feature OFF (VAPID unconfigured) - notifyNewRequest is a silent no-op, never throws', async () => {
    await pushService.notifyNewRequest({ empCode: 'EMP1', type: 'PL', from: '2026-12-21', to: '2026-12-21' });
    return sent.length === 0;
  });
  apPushSqlService.isPushFeatureEnabled = () => true;

  console.log('\n' + pass + '/' + (pass + fail) + ' passed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  process.exitCode = fail === 0 ? 0 : 1;
}

main().catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; });
