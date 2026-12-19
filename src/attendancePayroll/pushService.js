// AttendX Web Push PWA (2026-12, feature/push-notifications, branch based
// on pilot-candidate-6) - direct instruction: "push/delivery - PWA Web
// Push, like any other professional app: a real popup on the phone, sits
// in the notification panel, tapping it opens the app at that screen."
//
// This is the ONE orchestration module for the whole feature (subscribe/
// unsubscribe, building every notification payload, sending with retry +
// auto-disable, the daily team-summary scheduler, the installable-PWA
// manifest). Storage lives in sql/apPushSqlService.js (its own file, same
// split as every other AP feature - e.g. profile photo's
// apProfilePhotoSqlService.js). The actual `web-push` package is only ever
// touched through webPushClient.js (its own file, so it's trivially
// mockable in tests without the real package installed - see that file's
// own header). Client-side pieces (SW registration, permission-ask UI,
// More-screen toggle) live in public/attendx-demo/push-client.js and
// public/attendx-demo/sw.js - kept out of this file and out of
// demo-engine.js's own big body on purpose, to minimize merge conflicts
// with the separate Manager Panel agent's own large, ongoing changes to
// that same file (only a couple of one-line hooks were added there - see
// that file's own comments at the hook sites).
//
// VAPID KEYS - generate once, give the Owner the exact command (never run
// by this agent, never printed/logged by this file):
//   npx web-push generate-vapid-keys
// Then set these 3 env vars on the real deploy platform (Alcove Deploy) -
// NEVER in this repo, NEVER printed/logged/committed by any file here:
//   AP_VAPID_PUBLIC_KEY, AP_VAPID_PRIVATE_KEY, AP_VAPID_SUBJECT (the
//   Owner's own real contact address, in mailto: form - set directly by
//   the Owner on the deploy platform, never hardcoded in this repo)
// isPushFeatureEnabled() (apPushSqlService.js) is the ONE gate every path
// below checks first - any of the 3 missing => the whole feature silently
// no-ops everywhere (app works completely normally otherwise), per direct
// instruction.
const apPushSqlService = require('./sql/apPushSqlService');
const webPushClient = require('./webPushClient');
const effectiveApproverService = require('./effectiveApproverService');
const employeeService = require('../employeeService');
const payCycleService = require('./payCycleService');
const basePath = require('../basePath');

function isPushFeatureEnabled() {
  return apPushSqlService.isPushFeatureEnabled();
}

// Background jobs (the nightly comp-off sweep, the daily team-summary
// scheduler) have no `req` to read X-Forwarded-Prefix from - basePath.js's
// own basePathFor() already falls back to the deployment-wide BASE_PATH
// env var whenever there is no header to read (see that file), so passing
// it a req-shaped object with no .get() reuses that SAME fallback/
// validation logic instead of duplicating it here. A route-triggered
// notification (new request / decided) DOES have a real req, but every
// one of those is reached through server middleware anyway on the SAME
// single-deployment-prefix BASE_PATH - there is no per-request prefix
// variance to lose by not threading req through here.
function backgroundBasePath() {
  return basePath.basePathFor({});
}

// Public key only - safe to expose to any authenticated employee (it is
// not a secret, the whole point of VAPID is the PUBLIC key is handed to
// the browser's PushManager.subscribe() call). Never the private key,
// never logged.
function getVapidPublicKey() {
  return isPushFeatureEnabled() ? process.env.AP_VAPID_PUBLIC_KEY : null;
}

let vapidConfigured = false;
function ensureVapidConfigured() {
  if (vapidConfigured || !isPushFeatureEnabled()) return;
  webPushClient.setVapidDetails(process.env.AP_VAPID_SUBJECT, process.env.AP_VAPID_PUBLIC_KEY, process.env.AP_VAPID_PRIVATE_KEY);
  vapidConfigured = true;
}

// ---------------- PWA manifest (base-path aware - `base` is the SAME
// value basePath.basePathFor(req) already resolves, computed once per
// request by the caller and passed in here, never re-derived) ----------------
function buildWebManifest(base) {
  const b = base || '';
  return {
    name: 'Alcove AttendX',
    short_name: 'AttendX',
    description: 'Alcove Realty - Attendance & Leave',
    start_url: b + '/attendx',
    scope: b + '/attendx',
    display: 'standalone',
    // ESS PWA POLISH (2026-12, feature/ess-pwa-polish-2, item 2) - both
    // theme_color AND background_color are now the SAME #06294A, the
    // gradient's own start stop (see attendx-login.css's `.top` background
    // and this app's splash screen) - previously theme_color was
    // #0A3E6E (the gradient's MIDPOINT), which is why the OS-level system
    // splash screen (auto-built by Android/iOS from these two manifest
    // values, before any of this app's own JS even runs) visibly jumped
    // color the instant this app's own content/splash painted over it.
    theme_color: '#06294A',
    background_color: '#06294A',
    icons: [
      { src: b + '/attendx-demo/icons/icon-48.png', sizes: '48x48', type: 'image/png', purpose: 'any maskable' },
      { src: b + '/attendx-demo/icons/icon-72.png', sizes: '72x72', type: 'image/png', purpose: 'any maskable' },
      { src: b + '/attendx-demo/icons/icon-96.png', sizes: '96x96', type: 'image/png', purpose: 'any maskable' },
      { src: b + '/attendx-demo/icons/icon-144.png', sizes: '144x144', type: 'image/png', purpose: 'any maskable' },
      { src: b + '/attendx-demo/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: b + '/attendx-demo/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  };
}

// ---------------- Subscribe / unsubscribe / prefs (routes layer calls
// these directly - see attendxRoutes.js's own /push/* routes) ----------------
async function subscribe({ empCode, endpoint, p256dh, auth, userAgent, prefs }) {
  if (!isPushFeatureEnabled()) return { ok: false, error: 'Push notifications are not available right now.' };
  const row = await apPushSqlService.upsertSubscription({ empCode, endpoint, p256dh, auth, userAgent, prefs });
  return { ok: true, subscription: row };
}
async function unsubscribe({ endpoint }) {
  if (!endpoint) return { ok: false, error: 'endpoint is required' };
  return apPushSqlService.removeByEndpoint(endpoint);
}
async function updatePrefs({ empCode, endpoint, prefs }) {
  return apPushSqlService.updatePrefs(empCode, endpoint, prefs);
}

// ---------------- Pilot-mode recipient gate (direct instruction - "Pilot
// mode e sudhu AP_PILOT_EMPLOYEES der", same env vars/shape as
// employeeAuthService.js's own pilot gate, duplicated here on purpose
// rather than importing a private helper from that file - this module
// stays a fully standalone, separately-ownable file, per the Owner's own
// "keep notification code in its own module, minimal footprint in shared
// files" instruction). ----------------
function isPilotModeEnabled() {
  return process.env.AP_PILOT_MODE === '1';
}
function pilotAllowlist() {
  return String(process.env.AP_PILOT_EMPLOYEES || '').split(',').map((s) => s.trim()).filter(Boolean);
}
function isEmployeeAllowedForPush(empCode) {
  if (!isPilotModeEnabled()) return true;
  return pilotAllowlist().includes(empCode);
}

// Owner/pilot gate for the ACTUAL "Send test notification" send (POST
// /push/test's own server-side enforcement) - real sends, gated behind an
// explicit tap each time (never automatic), per direct instruction. Left
// UNCHANGED by the Owner's review-fix below on purpose (that fix is
// explicitly the BUTTON'S OWN VISIBILITY only, never this - the actual
// notification-sending scope here - per direct instruction not to touch
// AP_PILOT_EMPLOYEES's use anywhere else in this feature).
const OWNER_EMP_CODE = 'AR000356';
function canSendTestNotification(empCode) {
  return empCode === OWNER_EMP_CODE || pilotAllowlist().includes(empCode);
}

// Owner review fix (2026-12): the "Send test notification" button's own
// VISIBILITY (never the send enforcement above, which stays untouched) is
// now gated on the real WI Owner ONLY - pilot employees must not see this
// button at all. Reuses sectionAccessService's own already-built
// isOwnerEmail() (AP_OWNER_EMAIL override, else
// hrAccountCommands.resolveAdminEmail() fallback - see that file's own
// header for why that combination, not this file's own OWNER_EMP_CODE
// constant, is "the real owner" concept the Owner means here) rather than
// inventing a second owner notion in this file. The employee-app session
// carries only empCode (no email - a completely separate, phone/OTP
// login system from WI's own email-keyed one), so empCode is resolved to
// this employee's own directory email first.
async function canSeeTestNotificationButton(empCode) {
  const sectionAccessService = require('./sectionAccessService');
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  return Boolean(emp && emp.email && sectionAccessService.isOwnerEmail(emp.email));
}

// ---------------- Low-level send, one subscription row at a time
// ---------------- RELIABILITY (direct instruction):
//   - 404/410 (gone for good) -> auto-disable, never retried.
//   - any other failure -> retried ONCE, then given up on silently (logged,
//     never thrown back to the caller - a push send must never fail the
//     real business action, e.g. approving a leave request, that triggered
//     it).
async function sendToSubscriptionRow(row, payload) {
  ensureVapidConfigured();
  const body = JSON.stringify(payload);
  const subscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
  const options = { TTL: 60 * 60, urgency: 'high' };
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await webPushClient.sendNotification(subscription, body, options);
      await apPushSqlService.markSendOk(row.endpoint).catch(() => {});
      return { ok: true };
    } catch (err) {
      const statusCode = err && err.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await apPushSqlService.disableByEndpoint(row.endpoint).catch(() => {});
        return { ok: false, error: 'gone', disabled: true };
      }
      if (attempt === 2) {
        console.error('[attendance-payroll] push send failed (gave up after 1 retry) for emp', row.empCode, '-', err && err.message);
        return { ok: false, error: err && err.message };
      }
      // one transient retry, no backoff - a single push send is already a
      // best-effort, fire-and-forget side effect, never worth delaying the
      // real request/response it rides along with.
    }
  }
}

// Sends to every ENABLED subscription row for empCode whose own `prefs`
// has prefKey truthy (a device that turned a specific notification type
// off never receives it, even though the row stays enabled for other
// types). prefKey is required - there is no "send regardless of
// preference" path, by design.
async function sendToEmployee(empCode, payload, prefKey) {
  if (!isPushFeatureEnabled()) return { ok: true, sent: 0, skipped: 'feature-disabled' };
  if (!isEmployeeAllowedForPush(empCode)) return { ok: true, sent: 0, skipped: 'not-in-pilot' };
  const rows = (await apPushSqlService.listEnabledForEmployee(empCode).catch(() => []))
    .filter((r) => r.prefs && r.prefs[prefKey]);
  let sent = 0;
  for (const row of rows) {
    const result = await sendToSubscriptionRow(row, payload);
    if (result && result.ok) sent++;
  }
  return { ok: true, sent, candidates: rows.length };
}

// ---------------- Display formatting (server-side equivalent of
// demo-engine.js's own fd()/fdy() - independent, tiny, no shared code
// touched) ----------------
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function formatDateShort(ymd) {
  if (!ymd) return '';
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return d + ' ' + MONTH_SHORT[m - 1];
}
function formatDateRange(fromYmd, toYmd) {
  if (!fromYmd) return '';
  if (!toYmd || toYmd === fromYmd) return formatDateShort(fromYmd);
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm] = toYmd.split('-').map(Number);
  if (fy === ty && fm === tm) return fd + '–' + formatDateShort(toYmd); // "21–24 Dec"
  return formatDateShort(fromYmd) + ' – ' + formatDateShort(toYmd); // "28 Dec – 3 Jan"
}
const REQUEST_NOUN = { PL: 'leave', ML: 'leave', BL: 'leave', WFH: 'WFH', OUTDOOR: 'Outdoor duty', CO: 'comp-off' };
function requestNounFor(type) { return REQUEST_NOUN[type] || 'leave'; }
const REQUEST_LABEL = { PL: 'leave', ML: 'leave', BL: 'leave', WFH: 'WFH', OUTDOOR: 'outdoor duty', CO: 'comp-off' };

async function nameOf(empCode) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const emp = (employees || []).find((e) => e.employeeId === empCode);
  return emp ? emp.name : empCode;
}

// ---------------- Manager-facing: "New request" (direct instruction's
// example: "New leave request · Rahul Sen · 21–24 Dec") ----------------
// Resolves the approver ITSELF via effectiveApproverService, fresh, every
// time - NEVER accepts a caller-supplied approver empCode. Structural
// safety (not just a caller-side check): a self-approval can never notify
// anyone (effectiveApproverOf never resolves an employee to themself - see
// that file's own comment), and a manager who doesn't actually manage this
// employee right now can never be notified either, by the SAME real
// source of truth every other Manager-mode surface in this app already
// uses for "who approves this".
async function notifyNewRequest({ empCode, type, from, to }) {
  if (!isPushFeatureEnabled()) return { ok: true, skipped: 'feature-disabled' };
  const approver = await effectiveApproverService.effectiveApproverOf(empCode).catch(() => ({ empCode: null }));
  if (!approver || !approver.empCode || approver.empCode === empCode) return { ok: true, skipped: 'no-approver' };
  const name = await nameOf(empCode);
  const noun = requestNounFor(type);
  const title = 'New ' + noun + ' request';
  const body = name + ' · ' + formatDateRange(from, to);
  const payload = buildPayload({
    title, body,
    tag: 'ap-new-request-' + empCode + '-' + from,
    url: '/attendx',
    screen: 'manager-approvals',
    meta: { empCode, type }
  });
  return sendToEmployee(approver.empCode, payload, 'newRequests');
}

// ---------------- Employee-facing: "Request decided" ----------------
// `id` (Owner review fix, 2026-12) is the real LEAVES/outdoor-request row
// id - OPTIONAL, since the comp-off CREDIT decide route (a separate
// empCode+date ledger entry, never a LEAVES row) has none to give. Carried
// through into the payload's own `meta` purely so the client's
// notificationclick deep-link (push-client.js/demo-engine.js's own
// openPushRequestDetail) can open THAT SPECIFIC request's own detail
// sheet, instead of just the generic My Requests list - never read or
// trusted for anything server-side beyond this.
const DECISION_TEXT = { Approved: 'is approved', Rejected: 'is rejected', Review: 'sent back — please check' };
async function notifyRequestDecided({ empCode, type, from, to, decision, id }) {
  if (!isPushFeatureEnabled()) return { ok: true, skipped: 'feature-disabled' };
  const label = REQUEST_LABEL[type] || 'leave';
  const decisionText = DECISION_TEXT[decision] || ('is ' + String(decision || '').toLowerCase());
  const title = 'Your ' + label + ' for ' + formatDateRange(from, to) + ' ' + decisionText;
  const payload = buildPayload({
    title, body: '',
    tag: 'ap-request-decided-' + empCode + '-' + from,
    url: '/attendx',
    screen: 'my-requests',
    meta: { type, from, to, decision, id: id == null ? null : id }
  });
  return sendToEmployee(empCode, payload, 'requestUpdates');
}

// ---------------- Employee-facing: Comp-off credited ----------------
async function notifyCompOffCredited({ empCode, date, days }) {
  if (!isPushFeatureEnabled()) return { ok: true, skipped: 'feature-disabled' };
  const amount = days === 1 ? '1 day' : days === 0.5 ? '½ day' : (days + ' day(s)');
  const title = amount + ' comp-off added for ' + formatDateShort(date);
  const payload = buildPayload({
    title, body: '',
    tag: 'ap-co-credited-' + empCode + '-' + date,
    url: '/attendx',
    screen: 'my-requests',
    meta: { date, days }
  });
  return sendToEmployee(empCode, payload, 'requestUpdates');
}

// ---------------- Manager-facing: Daily team summary (10:30 AM IST,
// working days only) ----------------
function buildDailyTeamSummaryPayload(counts) {
  // weekOff (Owner review fix, 2026-12) is OPTIONAL/falsy-safe on purpose -
  // every existing caller that doesn't pass it (or passes 0) gets the
  // exact same title string as before this fix, byte for byte.
  const weekOffPart = counts.weekOff ? ' · ' + counts.weekOff + ' week off' : '';
  const title = 'Team today: ' + counts.inCount + ' in · ' + counts.leaveWfhCount + ' leave/WFH' + weekOffPart + ' · ' + counts.notMarked + ' not marked';
  return buildPayload({
    title, body: '',
    tag: 'ap-daily-team-summary-' + counts.dateYmd,
    url: '/attendx',
    screen: 'manager-home',
    meta: { dateYmd: counts.dateYmd }
  });
}
async function notifyDailyTeamSummaryForManager(managerEmpCode, counts) {
  if (!isPushFeatureEnabled()) return { ok: true, skipped: 'feature-disabled' };
  const payload = buildDailyTeamSummaryPayload(counts);
  return sendToEmployee(managerEmpCode, payload, 'dailyTeamSummary');
}

// Real "as of right now" team counts - punch records + approved leave/WFH
// for today, NOT attendanceEngine.evalDay (which evaluates as though the
// day is already complete - wrong signal for a 10:30 AM mid-day summary).
//
// weekOff (Owner review fix, 2026-12): the "is today a working day"
// question for EACH team member is answered from THAT member's own real
// shift/holiday/weekly-off assignment (attendanceEngine.evalToday, the
// SAME per-employee source of truth every other AttendX screen already
// reads) - never the manager's own shift. A member on their own personal
// week off or a holiday that doesn't apply to the manager now lands in a
// distinct "week off" bucket instead of being lumped into the generic
// "not marked" count (which should mean "today was a working day for
// them and they genuinely haven't punched/applied leave yet"). The
// MANAGER's own "is today a working day at all" gate (whether this
// summary is sent in the first place) is unchanged - still decided solely
// by sendDailyTeamSummariesNow's own attendanceEngine.evalToday(managerEmpCode, ...)
// call, never by this function.
async function computeTeamTodaySummary(teamEmpCodes, todayYmd) {
  const punchService = require('./punchService');
  const leaveRequestService = require('./leaveRequestService');
  const attendanceEngine = require('./attendanceEngine');
  const [allPunches, allLeave] = await Promise.all([
    punchService.listRecords().catch(() => []),
    leaveRequestService.listRecords().catch(() => [])
  ]);
  const teamSet = new Set(teamEmpCodes);
  const inSet = new Set(
    allPunches.filter((p) => teamSet.has(p.empCode) && p.type === 'IN' && p.shiftDate === todayYmd).map((p) => p.empCode)
  );
  const leaveSet = new Set(
    allLeave.filter((l) => teamSet.has(l.empCode) && l.status === 'Approved' && l.from <= todayYmd && l.to >= todayYmd).map((l) => l.empCode)
  );
  // A lookup failure (no shift ever assigned, etc.) defaults to "not off"
  // here - the same conservative fallback every other evalToday caller in
  // this app already uses - it simply falls through to the existing in/
  // leave/not-marked buckets below, never a new failure mode.
  const offFlags = await Promise.all(
    teamEmpCodes.map((code) => attendanceEngine.evalToday(code, todayYmd).then((r) => Boolean(r && r.off)).catch(() => false))
  );
  const offSet = new Set();
  teamEmpCodes.forEach((code, i) => { if (offFlags[i]) offSet.add(code); });

  let inCount = 0, leaveWfhCount = 0, weekOff = 0, notMarked = 0;
  for (const code of teamEmpCodes) {
    if (inSet.has(code)) inCount++;
    else if (leaveSet.has(code)) leaveWfhCount++;
    else if (offSet.has(code)) weekOff++;
    else notMarked++;
  }
  return { inCount, leaveWfhCount, weekOff, notMarked, dateYmd: todayYmd };
}

// Every manager (anyone effectiveApproverService resolves a non-empty team
// for) - whether the summary is SENT AT ALL today is decided ONLY by that
// manager's own assigned shift (attendanceEngine.evalToday's own off/
// holiday flag, the SAME real shift data every other screen already reads
// - never a second, hand-rolled "is Sunday" guess); this send/don't-send
// gate is unchanged by the Owner review fix below. The COUNTS that go
// into the summary text, however, are computed per-member against each
// team member's OWN shift/holiday/week-off (see computeTeamTodaySummary's
// own comment) - a team member whose personal week off or holiday doesn't
// apply to the manager no longer gets lumped into "not marked".
async function sendDailyTeamSummariesNow(now) {
  if (!isPushFeatureEnabled()) return { sent: 0, skipped: true };
  const attendanceEngine = require('./attendanceEngine');
  const apHolidaysService = require('./apHolidaysService');
  const todayYmd = payCycleService.ymd(now);
  if (await apHolidaysService.isHoliday(todayYmd).catch(() => false)) return { sent: 0, skipped: true, reason: 'org-holiday' };

  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const activeCodes = (employees || []).filter((e) => e.status === 'ACTIVE').map((e) => e.employeeId);
  let sent = 0;
  for (const empCode of activeCodes) {
    try {
      const team = await effectiveApproverService.teamOf(empCode);
      if (!team.length) continue;
      if (!isEmployeeAllowedForPush(empCode)) continue;
      const todayForManager = await attendanceEngine.evalToday(empCode, todayYmd).catch(() => null);
      if (todayForManager && todayForManager.off) continue; // manager's own holiday/weekly-off - skip entirely
      const counts = await computeTeamTodaySummary(team.map((e) => e.employeeId), todayYmd);
      const result = await notifyDailyTeamSummaryForManager(empCode, counts);
      if (result && result.sent) sent += result.sent;
    } catch (err) {
      console.error('[attendance-payroll] daily team summary failed for manager', empCode, err && err.message);
    }
  }
  return { sent };
}

// ---------------- Idempotent-once-per-day scheduler (same state-machine
// shape as apCompOffNightlyGenerateService.js's own checkNightlyGenerate -
// see that file's own comment for why: IST window + max attempts + retry
// gap + a run-lock, own distinct Redis keys so this job's schedule never
// collides with any other daily job's). Window: 10:25-10:45 IST (the
// Owner's own "10:30 AM IST" target, with a small window either side so a
// slightly-delayed scheduler tick still catches it the same morning).
const DAILY_STATE_KEY = 'ap-push-daily-summary-state';
const DAILY_WINDOW_START_HOUR = 10, DAILY_WINDOW_START_MIN = 25;
const DAILY_WINDOW_END_HOUR = 10, DAILY_WINDOW_END_MIN = 45;
const DAILY_MAX_ATTEMPTS = 3;
const DAILY_RETRY_GAP_MS = 5 * 60 * 1000;
const DAILY_RUN_LOCK_KEY = 'ap-push-daily-summary-run-lock';
const DAILY_RUN_LOCK_TTL_SECONDS = 10 * 60;

function istNow(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: get('year') + '-' + get('month') + '-' + get('day'), hour: Number(get('hour')), minute: Number(get('minute')) };
}
function freshDailyState(date) { return { date, status: 'pending', attempts: [], result: null }; }
function getStateRedisParams() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  return { url, token };
}
async function getDailyState() {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return null;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const raw = await redis.get(DAILY_STATE_KEY);
  if (!raw) return null;
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; }
}
async function saveDailyState(state) {
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  await redis.set(DAILY_STATE_KEY, JSON.stringify(state));
}
function inWindow(hour, minute) {
  const mins = hour * 60 + minute;
  const startMins = DAILY_WINDOW_START_HOUR * 60 + DAILY_WINDOW_START_MIN;
  const endMins = DAILY_WINDOW_END_HOUR * 60 + DAILY_WINDOW_END_MIN;
  return mins >= startMins && mins < endMins;
}

// Gated on real SQL being configured for subscriptions (apSqlClient's own
// pilot-mode convention, same posture as apCompOffNightlyGenerateService's
// own checkNightlyGenerate - this job reads subscription rows from real
// SQL, so it must never even attempt that before pilot mode is actually
// on) AND isPushFeatureEnabled() (VAPID configured) - either missing is a
// silent no-op, never an error.
async function checkDailyTeamSummary(now = new Date()) {
  const apSqlClient = require('./sql/apSqlClient');
  if (!apSqlClient.isPilotModeEnabled()) return;
  if (!isPushFeatureEnabled()) return;
  const { url, token } = getStateRedisParams();
  if (!url || !token) return;
  const { date, hour, minute } = istNow(now);
  let state = await getDailyState();
  const isNewDay = !state || state.date !== date;
  if (isNewDay) state = freshDailyState(date);

  if (state.status === 'pending' && (hour > DAILY_WINDOW_END_HOUR || (hour === DAILY_WINDOW_END_HOUR && minute >= DAILY_WINDOW_END_MIN))) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  if (isNewDay) await saveDailyState(state);
  if (state.status !== 'pending' || !inWindow(hour, minute)) return;

  if (state.attempts.length >= DAILY_MAX_ATTEMPTS) {
    state.status = 'failed_final';
    await saveDailyState(state);
    return;
  }
  const lastAttempt = state.attempts[state.attempts.length - 1];
  if (lastAttempt && (now.getTime() - new Date(lastAttempt.at).getTime()) < DAILY_RETRY_GAP_MS) return;

  const { Redis } = require('@upstash/redis');
  const redis = new Redis({ url, token });
  const gotLock = await redis.set(DAILY_RUN_LOCK_KEY, '1', { nx: true, ex: DAILY_RUN_LOCK_TTL_SECONDS }).catch(() => null);
  if (!(gotLock === 'OK' || gotLock === true)) return;
  try {
    let fresh = await getDailyState();
    if (!fresh || fresh.date !== date) fresh = freshDailyState(date);
    if (fresh.status !== 'pending') return;
    if (fresh.attempts.length >= DAILY_MAX_ATTEMPTS) { fresh.status = 'failed_final'; await saveDailyState(fresh); return; }
    const freshLast = fresh.attempts[fresh.attempts.length - 1];
    if (freshLast && (now.getTime() - new Date(freshLast.at).getTime()) < DAILY_RETRY_GAP_MS) return;
    const attemptAt = now.toISOString();
    try {
      const result = await sendDailyTeamSummariesNow(now);
      fresh.status = 'done';
      fresh.result = result;
      fresh.attempts.push({ at: attemptAt, ok: true, error: null });
    } catch (err) {
      fresh.attempts.push({ at: attemptAt, ok: false, error: err.message });
    }
    await saveDailyState(fresh);
  } finally {
    await redis.del(DAILY_RUN_LOCK_KEY).catch(() => {});
  }
}

// ---------------- Notification payload shape (shared by every notify*
// above) - small, no sensitive reason/health text in the body (direct
// instruction), tag-deduplicated, heads-up/high-visibility, short
// vibration. `url`/`screen` are consumed by sw.js's own notificationclick
// handler (see that file) to route the tap to the right in-app screen -
// `url` is the real fallback navigation target (when the app isn't open at
// all), `screen` is the logical in-SPA target the open-app case navigates
// to via postMessage, never a reload. ----------------
function buildPayload({ title, body, tag, url, screen, meta }) {
  const base = backgroundBasePath();
  return {
    title,
    body: body || '',
    icon: base + '/attendx-demo/icons/icon-192.png',
    badge: base + '/attendx-demo/icons/icon-192.png',
    tag,
    requireInteraction: false,
    vibrate: [120, 60, 120],
    // The deep-link target, ALREADY base-path-correct here (sw.js's own
    // notificationclick handler never needs to know the base path itself -
    // see that file's own header) - a query string carries the logical
    // `screen`/`meta` too, for the "app wasn't open at all" case (sw.js
    // opens this exact URL fresh; push-client.js/attendx-login.js read it
    // back off location.search on boot - see those files).
    url: base + (url || '/attendx') + '?pushScreen=' + encodeURIComponent(screen || '') + '&pushMeta=' + encodeURIComponent(JSON.stringify(meta || {})),
    screen,
    meta: meta || {}
  };
}

module.exports = {
  isPushFeatureEnabled, getVapidPublicKey, buildWebManifest,
  subscribe, unsubscribe, updatePrefs,
  isEmployeeAllowedForPush, canSendTestNotification, canSeeTestNotificationButton, OWNER_EMP_CODE,
  sendToEmployee, sendToSubscriptionRow,
  notifyNewRequest, notifyRequestDecided, notifyCompOffCredited,
  notifyDailyTeamSummaryForManager, computeTeamTodaySummary, sendDailyTeamSummariesNow,
  checkDailyTeamSummary, getDailyState,
  formatDateShort, formatDateRange, buildPayload, buildDailyTeamSummaryPayload
};
