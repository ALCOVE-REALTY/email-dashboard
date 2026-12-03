// Task 6 (2026-11) - "Attendance Requests" page: a permanent record of
// every attendance-type request (leave, half-day, late, WFH, early
// leave, comp-off, duty change, regularisation, mixed) that comes
// through SUBH's existing HR-noting/confirmation flow, kept forever
// (never removed when a flow ends or expires) with a 5-step timeline:
// 1 Received -> 2 Approver named -> 3 Manager asked -> 4 Manager
// confirmed/denied -> 5 Employee informed.
//
// This is a NEW, additive log, not a replacement for the existing HR
// note-flow/confirmation state machine (whatsappAssistant.js) - it is
// written to from a small number of hook points in that machine (see
// recordStep1Received/recordStep2ApproverNamed/recordStep3ManagerAsked/
// recordStep4And5Decision, called from whatsappAssistant.js) and is
// otherwise completely independent: deleting every record here would
// not affect the real flow's own behavior at all, only this page's own
// history.
//
// Same Redis CRUD pattern as reminderService.js (one HASH per id, one
// SET of ids, no TTL - this data is explicitly meant to be permanent).
const { Redis } = require('@upstash/redis');

const PREFIX = 'attendance-request:';
const IDS_KEY = 'attendance-request-ids';
// One attendance-request id per live hrConfirmation id, so step 4/5
// (which only ever sees the confirmation, not the attendance-request
// itself) can find and update the right record.
const BY_CONFIRMATION_PREFIX = 'attendance-request-by-confirmation:';
// One attendance-request id per live note-flow phone (STEP 1/2, before a
// confirmation exists at all) - same purpose, for the block/escalation
// case which never reaches a confirmation.
const BY_NOTEFLOW_PHONE_PREFIX = 'attendance-request-by-noteflow-phone:';

function getClient() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new Redis({ url, token });
}
function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const REQUEST_TYPE_CATEGORIES = [
  // LIVE BUG FIX (2026-11), direct instruction - a distinct matter from
  // both "half-day" (leave for half a day) and "late coming" (a few
  // minutes/an hour late): the sender is joining only from the second
  // half of today's shift. Checked before "half.?day" below for clarity,
  // even though that pattern alone wouldn't match "second half" anyway
  // (no "day" immediately follows "half" in that phrase).
  { re: /second[- ]half|dwitiyo?\s*(ardhek|half)|2nd[- ]half/i, label: 'Second-half joining' },
  { re: /half.?[- ]?day/i, label: 'Half-day' },
  { re: /work[- ]from[- ]home|\bwfh\b|bari.*(theke|thaka).*kaj/i, label: 'WFH' },
  { re: /comp.?[- ]?off|working another day|workingday|off.?[- ]?day.*duty|duty.*off.?[- ]?day/i, label: 'Comp-off' },
  { re: /\blate\b|deri/i, label: 'Late' },
  { re: /early[- ]?leav|early[- ]?out/i, label: 'Early leave' },
  { re: /regulari[sz]/i, label: 'Regularisation' },
  // LIVE INCIDENT (2026-12), direct instruction - "official work at PCB"
  // has no literal "duty" in it, so it fell all the way through to
  // 'Other'. Checked BEFORE the generic 'Duty change' below - a company-
  // sent reason (official work/visit, outdoor duty, site visit) is a
  // distinct, more specific concept than an unspecified duty change,
  // same reasoning Early leave/Late already get their own labels for.
  { re: /official\s*(work|duty|visit)|outdoor\s*duty|site\s*visit/i, label: 'Official duty' },
  { re: /leave|chhutti|chuti/i, label: 'Leave' },
  { re: /duty/i, label: 'Duty change' }
];
function classifyRequestType(topicLabel, summary) {
  const text = String(topicLabel || '') + ' ' + String(summary || '');
  for (const c of REQUEST_TYPE_CATEGORIES) { if (c.re.test(text)) return c.label; }
  return 'Other';
}
// Direct instruction (2026-11), Commit 3 - "period (full day / 1st half /
// 2nd half)" for the follow-up "which request"/"still pending" fixed
// texts. Same regex-based, best-effort style as classifyRequestType/
// extractRequestDates just above (never the live classifier tool, same
// reasoning as that function's own comment) - good enough for a display
// label. A real model-based period classifier (no keyword list) is
// Commit 4's own explicit scope (duplicate-request matching needs it for
// real decisions, not just display) - this stays simple until then; the
// field name/shape is the same, so Commit 4 only ever REPLACES how this
// gets set, never what reads it.
const SECOND_HALF_RE = /\b(2nd|second)\b[^.]{0,15}half|half[^.]{0,15}\b(2nd|second)\b/i;
const FIRST_HALF_RE = /\b(1st|first)\b[^.]{0,15}half|half[^.]{0,15}\b(1st|first)\b/i;
const HALF_DAY_RE = /half.?[- ]?day/i;
function classifyRequestPeriod(topicLabel, summary) {
  const text = String(topicLabel || '') + ' ' + String(summary || '');
  if (SECOND_HALF_RE.test(text)) return '2nd half';
  if (FIRST_HALF_RE.test(text)) return '1st half';
  if (HALF_DAY_RE.test(text)) return '1st half'; // a bare "half day" with no 1st/2nd specified - a documented default, never a guess trusted for anything but this display label
  return 'full day';
}

// Best-effort date-phrase extraction from the sender's own free-text
// summary - this flow has no structured date field anywhere upstream
// (the classifier was never asked for one, and touching that live,
// heavily-tuned classification tool for a cosmetic date label is not
// worth the regression risk - see this file's own header comment). A
// recognizable "DD Mon"/"DD/MM"/"DD-DD Mon" pattern is shown verbatim;
// otherwise the request's own received date is shown instead, clearly
// never fabricated.
// Order matters: a "DD-DD Mon" range must be tried BEFORE the plain
// "DD-DD" numeric alternative, or the numeric one wins first and the
// month gets silently dropped (e.g. "22-24 Oct" matching only "22-24").
const DATE_PHRASE_RE = /\b(\d{1,2}[\s-]+\d{1,2}[\s-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:[\s-]+\d{2,4})?|\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)?[\s-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:[\s-]+\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s-]+\d{1,2}(?:st|nd|rd|th)?)\b/i;
function extractRequestDates(text, receivedAt) {
  const m = DATE_PHRASE_RE.exec(String(text || ''));
  if (m) return m[0];
  return new Date(receivedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

// Best-effort, never throws - this is a side-effect audit log hung off
// the real HR-note/confirmation flow; a Redis hiccup here must never
// break that flow (same "best effort" contract postOwnerNotification
// and the other fire-and-forget writes in whatsappAssistant.js use).
async function saveRecord(record) {
  const redis = getClient();
  if (!redis) return null;
  try {
    await redis.set(PREFIX + record.id, JSON.stringify(record));
    await redis.sadd(IDS_KEY, record.id);
    return record.id;
  } catch (err) { return null; }
}
async function getRecord(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(PREFIX + id);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) { return null; }
}
async function updateRecord(id, patch) {
  const existing = await getRecord(id);
  if (!existing) return null;
  const updated = Object.assign({}, existing, patch, { updatedAt: Date.now() });
  await saveRecord(updated);
  return updated;
}
async function listAllRecords() {
  const redis = getClient();
  if (!redis) return [];
  try {
    const ids = (await redis.smembers(IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => PREFIX + id));
    return raws.map((raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return null; } }).filter(Boolean);
  } catch (err) { return []; }
}

// ---------------- Step hooks (called from whatsappAssistant.js) ----------------

// Step 1 - called once from handleHrNotificationStart, the single real
// entry point for a BRAND NEW HR notification (a continuation re-enters
// via continueHrNoteFlow/resolveHrNoteThirdParty instead, never this
// function again) - so this never double-creates a record for the same
// flow. Approver not named yet at this point in most cases (card shows
// "Waiting for <sender> to name the approver"). `receivedAt` is the
// flow's own original creation time (threaded through every retry in the
// note-flow state machine as `createdAt`, so it is already the true
// "Received" instant, not re-derived here).
async function recordStep1Received({ phone, senderName, summary, topicLabel, receivedAt }) {
  const whatsapp = require('../whatsappService');
  // Task 1 (2026-11) LIVE BUG FIX: senderName can be the literal
  // placeholder "The sender" (whatsappAssistant's own generic fallback
  // for an owner-facing SENTENCE, e.g. "The sender mentioned X" - fine
  // there, never fine as a stored NAME shown on a card/export). Never
  // stored as employeeName - null falls through to the shared "Name ·
  // Number" display convention (senderDisplay/activeNameOrNumber)
  // everywhere this record is shown, same as every other WhatsApp-
  // derived list in this app already does for a stale/placeholder name.
  let employeeName = (senderName && senderName !== 'The sender') ? senderName : null;
  let employeeId = null, department = null;
  try {
    // LIVE INCIDENT (2026-11, direct instruction) - "use the same
    // identity everywhere so cards, flows and replies match." This used
    // to be its own plain contactNumber lookup here, which never knew
    // about SUBH_TEST_NUMBERS - a request from the owner's own TEST
    // number (not his real registered contactNumber) resolved to NO
    // employee at all here, even though the rest of the pipeline
    // (findEmployeeByPhone, used throughout whatsappAssistant.js)
    // already correctly resolves that same test number to the owner's
    // real record. Reuses that SAME function directly now, so this
    // card's own identity can never drift from what the real flow
    // already decided the sender is.
    const found = await require('./whatsappAssistant').findEmployeeByPhone(phone).catch(() => null);
    if (found && found.emp) { employeeName = found.emp.name; employeeId = found.emp.employeeId || null; department = found.emp.department || null; }
  } catch (err) { /* best effort - the sender's own classified name still shows */ }
  const id = newId();
  const normalizedPhone = whatsapp.normalizePhone(phone);
  const record = {
    id, employeeName, employeeId, department,
    requestType: classifyRequestType(topicLabel, summary),
    requestDates: extractRequestDates(summary, receivedAt),
    period: classifyRequestPeriod(topicLabel, summary),
    senderPhone: normalizedPhone,
    receivedAt,
    approverNamedAt: null, approverName: null, approverPhone: null,
    managerAskedAt: null, managerDecisionAt: null, managerDecision: null, employeeInformedAt: null,
    status: 'in_progress', lastReminderAt: null,
    linkedConfirmationId: null,
    createdAt: Date.now(), updatedAt: Date.now()
  };
  await saveRecord(record);
  const redis = getClient();
  if (redis) { try { await redis.set(BY_NOTEFLOW_PHONE_PREFIX + normalizedPhone, id); } catch (err) { /* best effort */ } }
  return id;
}
// Explicit-date task (2026-11) - called once whatsappAssistant.js's own
// date resolver (resolveHrNoteDate/formatHrNoteCalendarDate) has settled on
// a real calendar date for this flow (immediately, or after the sender
// answered the 'awaiting_date_choice' clarifying question) - overwrites
// Step 1's own best-effort regex guess (extractRequestDates) with the
// SAME real, resolved date STEP 4 shows the manager, never a second,
// independent guess. Additive/backward-compatible: a record this is never
// called for (every flow that predates this feature) simply keeps its
// original regex-guessed requestDates forever, exactly as before.
// LIVE INCIDENT (2026-11, direct instruction) - "requests whose date has
// passed... close automatically." requestDateEndTs (added here, additive
// - a record from before this fix simply has none and is never auto-
// closed on this criterion) is the real resolved date's own END-of-day
// instant, computed ONCE by the caller (whatsappAssistant.js's own
// resolveHrNoteDate output, which already has the real y/m/d - see that
// call site's own comment) - never re-parsed from the human-readable
// requestDatesDisplay string here, which can be a range/no-year "D Mon"
// phrase not safely reversible back into an exact instant.
async function recordDateResolved(phone, requestDatesDisplay, requestDateEndTs) {
  if (!requestDatesDisplay) return null;
  const whatsapp = require('../whatsappService');
  const redis = getClient();
  if (!redis) return null;
  const normalized = whatsapp.normalizePhone(phone);
  let id;
  try { id = await redis.get(BY_NOTEFLOW_PHONE_PREFIX + normalized); } catch (err) { return null; }
  if (!id) return null;
  await updateRecord(id, { requestDates: requestDatesDisplay, requestDatesResolved: true, requestDateEndTs: requestDateEndTs || null });
  return id;
}
// Step 2 - called from finalizeHrNoteThirdParty, the single point where
// a candidate approver has just been resolved (whether asked for
// separately or named upfront in the sender's very first message) -
// updates the SAME record Step 1 created, never a new one.
async function recordStep2ApproverNamed(phone, candidate) {
  const whatsapp = require('../whatsappService');
  const redis = getClient();
  if (!redis) return null;
  const normalized = whatsapp.normalizePhone(phone);
  let id;
  try { id = await redis.get(BY_NOTEFLOW_PHONE_PREFIX + normalized); } catch (err) { return null; }
  if (!id) return null;
  await updateRecord(id, {
    approverNamedAt: Date.now(), approverName: candidate.name,
    approverPhone: candidate.contactNumber ? whatsapp.normalizePhone(candidate.contactNumber) : null
  });
  return id;
}
// Step 3 - the manager has actually been messaged (a confirmation now
// exists) - links this record to the confirmation id so step 4/5 can
// find it later, and clears the noteflow-phone pointer (no longer in
// that stage).
async function recordStep3ManagerAsked(phone, confirmationId) {
  const whatsapp = require('../whatsappService');
  const redis = getClient();
  if (!redis) return;
  const normalized = whatsapp.normalizePhone(phone);
  let id;
  try { id = await redis.get(BY_NOTEFLOW_PHONE_PREFIX + normalized); } catch (err) { return; }
  if (!id) return;
  await updateRecord(id, { managerAskedAt: Date.now(), linkedConfirmationId: confirmationId });
  try {
    await redis.del(BY_NOTEFLOW_PHONE_PREFIX + normalized);
    await redis.set(BY_CONFIRMATION_PREFIX + confirmationId, id);
  } catch (err) { /* best effort */ }
}
// Direct instruction (2026-11) - the manager-facing text (first ask,
// reminders, unclear-retry) needs the record's own employeeId/requestType/
// period, which only live on THIS record, never on the hrConfirmation
// itself (see whatsappAssistant.js's own saveHrConfirmation call site -
// senderName/topicLabel/datePhrase only). Reuses the SAME reverse index
// recordStep3ManagerAsked just stamped, read-only, never creates one.
async function getRecordByConfirmationId(confirmationId) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const id = await redis.get(BY_CONFIRMATION_PREFIX + confirmationId);
    return id ? await getRecord(id) : null;
  } catch (err) { return null; }
}
// Block/escalation case (finalizeHrNoteThirdParty's own safety gate - no
// contact number on file, senior designation, never-auto, or
// confirmations disabled) - the flow never reaches a manager at all, so
// it's marked cancelled rather than left stuck "in progress" forever.
async function recordBlockedAtApprover(phone, reason) {
  const whatsapp = require('../whatsappService');
  const redis = getClient();
  if (!redis) return;
  const normalized = whatsapp.normalizePhone(phone);
  let id;
  try { id = await redis.get(BY_NOTEFLOW_PHONE_PREFIX + normalized); } catch (err) { return; }
  if (!id) return;
  await updateRecord(id, { status: 'cancelled', cancelReason: reason });
  try { await redis.del(BY_NOTEFLOW_PHONE_PREFIX + normalized); } catch (err) { /* best effort */ }
}
// Step 4+5 - the manager's decision has just been recorded and the
// result is being sent to the sender (attempted regardless of eventual
// delivery success, same leniency logInboxEvent already applies
// elsewhere - "attempted" is what this audit trail tracks).
async function recordStep4And5Decision(confirmationId, decision) {
  const redis = getClient();
  if (!redis) return;
  let id;
  try { id = await redis.get(BY_CONFIRMATION_PREFIX + confirmationId); } catch (err) { return; }
  if (!id) return;
  const now = Date.now();
  await updateRecord(id, { managerDecisionAt: now, managerDecision: decision, employeeInformedAt: now, status: 'completed' });
}

// ---------------- Derived status (for display/filtering) ----------------
// 'completed' is set directly by recordStep4And5Decision; 'cancelled' by
// recordBlockedAtApprover or an explicit owner Close; 'stale_closed' by
// closeStaleRecords (2026-11, direct instruction - "close automatically...
// never mentioned again") - a THIRD, distinct terminal state so the card
// can honestly say "Closed – no reply" rather than the owner-initiated
// "Cancelled" wording; everything else is derived here so "Expired" never
// needs its own background sweep.
const EXPIRE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
function derivedStatus(record) {
  if (record.status === 'completed' || record.status === 'cancelled' || record.status === 'stale_closed' || record.status === 'unconfirmed_hr_decide') return record.status;
  if (record.managerAskedAt && Date.now() - record.managerAskedAt > EXPIRE_AFTER_MS) return 'expired';
  return 'in_progress';
}
function currentStepLabel(record) {
  const status = derivedStatus(record);
  if (status === 'completed') return 'Employee informed';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'stale_closed') return 'Closed – no reply';
  if (status === 'unconfirmed_hr_decide') return 'Unconfirmed – HR to decide';
  if (status === 'expired') return 'Expired';
  if (!record.approverNamedAt) return 'Approver named';
  if (!record.managerAskedAt) return 'Manager asked';
  return 'Manager confirmed/denied';
}
// Three distinct waiting states, in step order - who the request is
// actually stuck on right now, and since when.
function waitingOnLabel(record) {
  const status = derivedStatus(record);
  if (status !== 'in_progress') return null;
  if (!record.approverNamedAt) return { who: 'sender', name: record.employeeName, since: record.receivedAt };
  if (!record.managerAskedAt) return { who: 'manager', name: record.approverName, since: record.approverNamedAt };
  return { who: 'manager', name: record.approverName, since: record.managerAskedAt };
}

// Direct instruction (2026-11), Commit 3 - every request this sender has
// that a genuine follow-up question ("ki holo?", "approve hoyeche?")
// could plausibly be about: anything still open (in_progress,
// unconfirmed_hr_decide) regardless of age, PLUS anything already
// decided (completed/cancelled) within a generous recent window (60
// days - comfortably covers "this cycle plus a bit", never unbounded
// history). Newest first, same convention as every other list here.
const FOLLOWUP_RECENT_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
async function listOpenOrRecentForSender(phone, now) {
  now = now || Date.now();
  const whatsapp = require('../whatsappService');
  const normalized = whatsapp.normalizePhone(phone);
  const all = await listAllRecords();
  return all
    .filter((r) => whatsapp.normalizePhone(r.senderPhone) === normalized)
    .filter((r) => {
      const status = derivedStatus(r);
      if (status === 'in_progress' || status === 'unconfirmed_hr_decide') return true;
      if ((status === 'completed' || status === 'cancelled') && now - r.receivedAt <= FOLLOWUP_RECENT_WINDOW_MS) return true;
      return false;
    })
    .sort((a, b) => b.receivedAt - a.receivedAt);
}
// Point 9c, direct instruction - "Log the follow-up on the card" - a
// small, capped append-only trail (never a separate store), same
// lightweight convention as this file's own history-free design
// elsewhere (nothing here keeps unbounded history on a single record).
const MAX_FOLLOWUPS_LOGGED = 10;
// `kind` (direct instruction, Commit 4) - defaults to 'status_question'
// (Commit 3's own follow-up questions); Commit 4 also logs
// 'repeat_message' (a pure duplicate, point 2) and 'period_updated'
// (point 4) through this SAME log, never a parallel one.
async function recordFollowUp(id, { at, remindedManager, kind } = {}) {
  const record = await getRecord(id);
  if (!record) return null;
  const entry = { at: at || Date.now(), remindedManager: Boolean(remindedManager), kind: kind || 'status_question' };
  const followUps = (record.followUps || []).concat([entry]).slice(-MAX_FOLLOWUPS_LOGGED);
  return updateRecord(id, { followUps, lastFollowUpAt: entry.at });
}
// A fresh manager reminder triggered by an employee follow-up is capped
// at "at most one such follow-up reminder per request per working day" -
// checked against the record's own last FOLLOW-UP-triggered reminder
// (lastFollowUpManagerReminderAt), deliberately separate from the normal
// Reminder 1/2 cadence's own remindedAt/reminder2At fields, since this is
// allowed to fire even after Reminder 2 already went out.
function canSendFollowUpManagerReminderToday(record, now) {
  if (!record.lastFollowUpManagerReminderAt) return true;
  const reminderService = require('./reminderService');
  const last = reminderService.istParts(new Date(record.lastFollowUpManagerReminderAt));
  const current = reminderService.istParts(new Date(now));
  return !(last.year === current.year && last.month === current.month && last.day === current.day);
}

// ---------------- Duplicate-request handling (2026-11, direct instruction, Commit 4) ----------------
// "one card per sender + date + period + type." Two periods are the
// SAME underlying request (a correction, point 4) when one of them is
// 'full day' (a full-day declaration narrows to/expands from either
// half without becoming a genuinely different request) - two DISJOINT
// halves ('1st half' vs '2nd half', point 3's own example) are real,
// separate requests, never merged.
function periodRelationship(oldPeriod, newPeriod) {
  if (oldPeriod === newPeriod) return 'same';
  if (oldPeriod === 'full day' || newPeriod === 'full day') return 'update';
  return 'different';
}
// Direct instruction, point 5 - "A closed / 'Closed – no reply' / 'HR to
// decide' card for the same date+period does not count as a duplicate."
// Only a record still genuinely active (in_progress) or one that reached
// a REAL decision (completed) counts - matches the raw STORED status,
// never the derived display label (so a 7+-day-old "Expired" in_progress
// record - a display-only state, see derivedStatus - still counts here,
// exactly as it should: it's still really in_progress underneath).
const DUPLICATE_COUNTING_STATUSES = ['in_progress', 'completed'];
async function findDuplicateOrUpdateCandidate(phone, thisRecordId, now) {
  const whatsapp = require('../whatsappService');
  const reminderService = require('./reminderService');
  const normalized = whatsapp.normalizePhone(phone);
  const thisRecord = await getRecord(thisRecordId);
  if (!thisRecord || !thisRecord.requestDateEndTs) return null; // no resolved date yet - nothing to match against (never guessed)
  const thisDay = reminderService.istParts(new Date(thisRecord.requestDateEndTs));
  const all = await listAllRecords();
  for (const r of all) {
    if (r.id === thisRecordId) continue;
    if (whatsapp.normalizePhone(r.senderPhone) !== normalized) continue;
    if (!DUPLICATE_COUNTING_STATUSES.includes(r.status)) continue;
    if (!r.requestDateEndTs) continue;
    const rDay = reminderService.istParts(new Date(r.requestDateEndTs));
    if (rDay.year !== thisDay.year || rDay.month !== thisDay.month || rDay.day !== thisDay.day) continue;
    const relationship = periodRelationship(r.period, thisRecord.period);
    if (relationship === 'same' || relationship === 'update') return { record: r, relationship };
  }
  return null;
}
// The just-created record for THIS message (recordStep1Received already
// ran unconditionally, before the date was even resolved - see
// whatsappAssistant.js's own comment on why) turns out to duplicate/
// update an EARLIER, still-relevant one. The throwaway record is closed
// and points at what it merged into (kept for audit, never deleted); the
// REAL card the owner sees is always the original, older one - a repeat
// message never creates a second card, and an update never orphans the
// original's own already-in-progress approver/manager flow.
async function mergeDuplicateIntoExisting(thisRecordId, existingRecord, relationship) {
  const thisRecord = await getRecord(thisRecordId);
  if (!thisRecord) return;
  await closeRealFlowState(thisRecord).catch(() => {});
  await updateRecord(thisRecordId, { status: 'cancelled', staleCloseReason: relationship === 'same' ? 'merged_duplicate' : 'merged_update', mergedIntoId: existingRecord.id });
  if (relationship === 'same') {
    await recordFollowUp(existingRecord.id, { kind: 'repeat_message' });
  } else {
    await updateRecord(existingRecord.id, { requestDates: thisRecord.requestDates, period: thisRecord.period, periodUpdatedAt: Date.now() });
    await recordFollowUp(existingRecord.id, { kind: 'period_updated' });
  }
}

// ---------------- Listing / filtering ----------------
function monthKeyOf(ts) {
  const d = new Date(ts);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
}
async function listForMonth(monthKey, { type, statusFilter } = {}) {
  const all = await listAllRecords();
  let rows = all.filter((r) => monthKeyOf(r.receivedAt) === monthKey);
  if (type && type !== 'all') rows = rows.filter((r) => r.requestType === type);
  rows = rows.map((r) => Object.assign({}, r, { derivedStatus: derivedStatus(r) }));
  if (statusFilter === 'in_progress') rows = rows.filter((r) => r.derivedStatus === 'in_progress');
  else if (statusFilter === 'completed') rows = rows.filter((r) => r.derivedStatus === 'completed');
  else if (statusFilter === 'hr_decide') rows = rows.filter((r) => r.derivedStatus === 'unconfirmed_hr_decide');
  // 'all' (default) - no further filtering, every status shown.
  rows.sort((a, b) => b.receivedAt - a.receivedAt);
  return rows;
}

// ---------------- Remind (owner-triggered, 24h cooldown) ----------------
const REMIND_COOLDOWN_MS = 24 * 60 * 60 * 1000;
// LIVE INCIDENT (2026-12), direct instruction - Sanjoy Kumar's 2 Dec card
// was blocked at the approver by the old Director rule (since removed -
// see whatsappAssistant.js's own comment at finalizeHrNoteThirdParty)
// before it ever reached a manager, so it has no linkedConfirmationId and
// Remind could never recover it. Shares the exact same send path
// (saveHrConfirmation + sendHrConfirmationMessageToManagerCombined)
// finalizeHrNoteThirdParty itself uses, so the manager sees exactly the
// normal confirmation ask it should have gotten originally - never a
// special-cased message. `approverOverride` ({name, phone}) is the
// owner's own "Add approver" pick, for a card that never had one named at
// all; absent that, the already-recorded Step 2 approverName/approverPhone
// is reused as-is.
async function sendManagerConfirmationNow(id, record, approverOverride) {
  const whatsapp = require('../whatsappService');
  const whatsappAssistant = require('./whatsappAssistant');
  let approverName = record.approverName;
  let approverPhone = record.approverPhone;
  if (approverOverride && approverOverride.phone) {
    approverPhone = whatsapp.normalizePhone(approverOverride.phone);
    approverName = approverOverride.name || approverName || approverPhone;
  }
  if (!approverPhone) return { ok: false, error: 'No approver on file for this request - add one first.' };
  const onNeverAuto = await whatsappAssistant.isNeverAuto(approverPhone);
  const confirmationsEnabled = await whatsappAssistant.isHrConfirmationsEnabled();
  if (onNeverAuto || !confirmationsEnabled) {
    const reason = onNeverAuto ? 'Approver is on Never auto-reply — HR to confirm directly' : 'HR confirmations setting off ache';
    await updateRecord(id, { status: 'cancelled', cancelReason: reason, approverName, approverPhone, approverNamedAt: record.approverNamedAt || Date.now() });
    return { ok: false, error: 'Could not send: ' + reason };
  }
  const found = await whatsappAssistant.findEmployeeByPhone(approverPhone).catch(() => null);
  const department = (found && found.emp && found.emp.department) || null;
  // resolveAttendanceTextFields (whatsappAssistant.js) always prefers THIS
  // record's own requestType/period/requestDates once linkedConfirmationId
  // points back here (see its own comment) - summary/topicLabel/datePhrase
  // below are only ever used for logs/owner notifications, not what the
  // manager actually reads, so a record with no original free-text summary
  // on file (never stored by this service - see this file's own header)
  // can still produce an accurate manager message built from its own
  // already-classified fields.
  const summaryText = (record.requestType || 'Attendance') + ' - ' + (record.requestDates || 'the requested date') + (record.period ? ' (' + record.period + ')' : '');
  const confirmationId = await whatsappAssistant.saveHrConfirmation({
    senderPhone: record.senderPhone, senderName: record.employeeName, summary: summaryText, summaryLocalized: summaryText, lang: 'english',
    thirdPartyPhone: approverPhone, thirdPartyName: approverName, thirdPartyDepartment: department,
    topicLabel: record.requestType || null, datePhrase: record.requestDates || null, originalMessageAt: record.receivedAt || Date.now(),
    status: 'awaiting_manager', createdAt: Date.now(), remindedAt: null, reminder2At: null, escalatedAt: null, reminderId: null
  });
  await updateRecord(id, {
    status: 'in_progress', cancelReason: null, approverName, approverPhone,
    approverNamedAt: record.approverNamedAt || Date.now(), managerAskedAt: Date.now(), linkedConfirmationId: confirmationId
  });
  const redis = getClient();
  if (redis) { try { await redis.set(BY_CONFIRMATION_PREFIX + confirmationId, id); } catch (err) { /* best effort */ } }
  const sent = await whatsappAssistant.sendHrConfirmationMessageToManagerCombined(approverPhone, false).catch((err) => ({ ok: false, error: err.message }));
  return sent || { ok: true };
}
async function remindRecord(id, approverOverride) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.lastReminderAt && Date.now() - record.lastReminderAt < REMIND_COOLDOWN_MS) {
    return { ok: false, error: 'A reminder was already sent for this request in the last 24 hours.' };
  }
  const whatsappAssistant = require('./whatsappAssistant');
  const status = derivedStatus(record);
  // Blocked at the approver stage (recordBlockedAtApprover's own shape -
  // cancelReason set, never a merge/manual-close) and never reached a
  // manager at all, OR the owner has just picked a first-ever approver via
  // "Add approver" - either way, send the confirmation that never went
  // out, rather than requiring a pre-existing linkedConfirmationId.
  const neverReachedManager = !record.managerAskedAt && !record.linkedConfirmationId
    && (approverOverride || (status === 'cancelled' && record.cancelReason));
  if (neverReachedManager) {
    const sent = await sendManagerConfirmationNow(id, record, approverOverride);
    if (sent && sent.ok) await updateRecord(id, { lastReminderAt: Date.now() });
    return sent;
  }
  if (status !== 'in_progress') return { ok: false, error: 'This request is not waiting on anyone right now.' };
  const waiting = waitingOnLabel(record);
  let sent;
  if (waiting && waiting.who === 'sender') {
    sent = await whatsappAssistant.resendPendingHrNoteFlowNudge(record.senderPhone).catch((err) => ({ ok: false, error: err.message }));
  } else if (record.linkedConfirmationId) {
    sent = await whatsappAssistant.sendHrConfirmationMessageToManager(record.linkedConfirmationId).catch((err) => ({ ok: false, error: err.message }));
  } else {
    return { ok: false, error: 'This request has not reached the manager yet - nothing to remind.' };
  }
  if (sent && sent.ok) await updateRecord(id, { lastReminderAt: Date.now() });
  return sent || { ok: false, error: 'Could not send the reminder.' };
}

// ---------------- Close (owner-triggered, manual) ----------------
// LIVE INCIDENT (2026-11, direct instruction) - "Close on this page does
// not clear the flow state SUBH's WhatsApp pipeline uses... make it ONE
// source of truth." This used to only ever update THIS audit record -
// attendanceRequestService is explicitly documented (see this file's own
// header) as "a NEW, additive log... otherwise completely independent"
// from the real HR-note-flow/confirmation state machine, so the real
// flow (PENDING_HR_NOTE_FLOW_PREFIX / the hrConfirmation record) stayed
// open, and the reply pipeline kept treating the sender as still having
// an unanswered question or a manager still being waited on - exactly
// the "Ar apni ager proshno-r uttor ekhono denni..." symptom reported.
// Closing a card here now ALSO closes whichever real state it's linked
// to, via the SAME functions the (separate) "Open flows" owner UI
// already uses for this - never a second, duplicated close
// implementation. Both calls are safe no-ops if that state is already
// gone (natural resolution, a prior close, or TTL expiry), so this is
// safe to attempt unconditionally regardless of the record's own current
// status.
// Shared by both the owner's manual Close and the automatic stale sweep
// below - the ONE place that actually closes the real underlying state,
// never duplicated.
async function closeRealFlowState(record) {
  const whatsappAssistant = require('./whatsappAssistant');
  if (record.linkedConfirmationId) {
    await whatsappAssistant.closeOpenHrConfirmation(record.linkedConfirmationId).catch(() => {});
  } else if (record.senderPhone) {
    await whatsappAssistant.closeOpenHrNoteFlow(record.senderPhone).catch(() => {});
  }
}
async function closeRecord(id) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  await closeRealFlowState(record);
  await updateRecord(id, { status: 'cancelled' });
  return { ok: true };
}
// ---------------- Stale auto-close (2026-11, direct instruction) ----------------
// "requests whose date has passed... or that have waited beyond the end
// of that working day for the employee's answer close automatically
// (status 'Closed – no reply') and are never mentioned again in
// replies." Two independent criteria, either one closes a record:
//   1. requestDateEndTs (the real resolved event date's own end-of-day
//      instant - see hrNoteResolvedEndOfDayTs in whatsappAssistant.js)
//      has passed. Only set for a record whose date was ever actually
//      resolved - a record with no resolved date is never auto-closed on
//      this criterion (never guessed).
//   2. Still waiting on the SENDER's own answer (waitingOnLabel.who ===
//      'sender' - approver not yet named) past the end of the IST
//      working day the wait began on.
// Reuses closeRealFlowState so a stale-closed record is REALLY closed in
// the pipeline too, never just relabeled here while the real flow stays
// open underneath (the same gap point 1's manual-Close fix addresses).
// Called from whatsappPollScheduler.js's own maintenance tick, same
// cheap-idempotent-check-every-tick philosophy as every other job there.
// Direct instruction (2026-11) - "one working-hours window everywhere":
// reuses whatsappAssistant's own isPastEndOfDayIst (09:30-19:00 IST)
// instead of this file's own separate 23:59 cutoff, so the employee-side
// "no reply by end of that working day" rule means the exact same "end
// of day" as every other piece of attendance-confirmation timing.
function isPastEndOfWorkingDay(ts, now) {
  return require('./whatsappAssistant').isPastEndOfDayIst(new Date(ts), new Date(now));
}
// `onlyIds` - test-only scoping seam (production/the scheduler always
// omits it, sweeping every record): lets a test check this sweep's logic
// against just ITS OWN fixture record(s) without risking a side effect
// on some OTHER, unrelated test's own attendance-request/HR-note-flow
// fixture elsewhere in this same huge shared-store test suite.
async function closeStaleRecords(now, onlyIds) {
  now = now || Date.now();
  const all = onlyIds ? (await Promise.all(onlyIds.map(getRecord))).filter(Boolean) : await listAllRecords();
  let closed = 0;
  for (const record of all) {
    if (derivedStatus(record) !== 'in_progress') continue;
    const waiting = waitingOnLabel(record);
    let reason = null;
    // Direct instruction (2026-11) - a request still waiting on the
    // MANAGER is never auto-closed just because the event date passed
    // (approval can come after the leave date) - it stays open until the
    // monthly attendance cutoff instead (see the cutoff sweep, a
    // separate follow-up). Only a request NOT waiting on the manager
    // (waiting on the sender, or already past that stage with no
    // manager wait recorded) still closes on date-passed.
    if (waiting && waiting.who === 'manager') {
      // Direct instruction (2026-11) - once this specific request's own
      // cutoff has passed, it moves to "Unconfirmed - HR to decide"
      // instead (see closeToHrDecideIfPastCutoff below) - never
      // stale_closed, since the owner still has a real decision to make.
      continue;
    } else if (record.requestDateEndTs && now > record.requestDateEndTs) {
      reason = 'date_passed';
    } else if (waiting && waiting.who === 'sender' && waiting.since && isPastEndOfWorkingDay(waiting.since, now)) {
      reason = 'no_reply_by_end_of_day';
    }
    if (!reason) continue;
    await closeRealFlowState(record);
    await updateRecord(record.id, { status: 'stale_closed', staleCloseReason: reason });
    closed++;
  }
  return { closed };
}

// ---------------- Monthly attendance cutoff (2026-11, direct instruction) ----------------
// "The cutoff is the first 24th on or after the event date (event on 10
// Dec -> 24 Dec; event on 27 Dec -> 24 Jan)." Takes the event's own
// already-resolved end-of-day instant (requestDateEndTs - a real,
// calendar-correct IST instant, never re-derived from a display string -
// see hrNoteResolvedEndOfDayTs's own comment in whatsappAssistant.js) and
// returns the cutoff as that SAME kind of instant (24th, 23:59 IST),
// reusing whatsappAssistant's own istWallClockToUtc rather than a second,
// separate IST-arithmetic implementation.
function attendanceCutoffTsForEventTs(eventEndTs) {
  const reminderService = require('./reminderService');
  const whatsappAssistant = require('./whatsappAssistant');
  const { year, month, day } = reminderService.istParts(new Date(eventEndTs));
  const cutoffMonth = day <= 24 ? month : month + 1;
  const cutoffYear = cutoffMonth > 12 ? year + 1 : year;
  const normalizedMonth = cutoffMonth > 12 ? cutoffMonth - 12 : cutoffMonth;
  return whatsappAssistant.istWallClockToUtc(cutoffYear, normalizedMonth, 24, 23, 59).getTime();
}
// Direct instruction (2026-11) - a request still waiting on the MANAGER
// past its own cutoff moves to "unconfirmed_hr_decide" (NOT stale_closed
// - this is still actionable, the owner decides Approved/Rejected
// manually from the Attendance Requests page's "HR to decide" filter).
// The underlying hrConfirmation also moves off 'awaiting_manager' (to
// 'hr_to_decide') so checkHrConfirmationNudges' own reminder/escalation
// sweep naturally stops touching it - never a second, separate "don't
// nudge this one any more" flag to keep in sync. A request with no
// resolved date at all (requestDateEndTs never set) has no cutoff to
// compute and is left untouched here, same "never guessed" rule
// closeStaleRecords' own date_passed check already follows.
async function closeToHrDecideIfPastCutoff(now, onlyIds) {
  now = now || Date.now();
  const all = onlyIds ? (await Promise.all(onlyIds.map(getRecord))).filter(Boolean) : await listAllRecords();
  let closed = 0;
  for (const record of all) {
    if (derivedStatus(record) !== 'in_progress') continue;
    const waiting = waitingOnLabel(record);
    if (!waiting || waiting.who !== 'manager' || !record.requestDateEndTs) continue;
    if (now <= attendanceCutoffTsForEventTs(record.requestDateEndTs)) continue;
    if (record.linkedConfirmationId) {
      await require('./whatsappAssistant').updateHrConfirmation(record.linkedConfirmationId, { status: 'hr_to_decide' }).catch(() => {});
    }
    await updateRecord(record.id, { status: 'unconfirmed_hr_decide' });
    closed++;
  }
  return { closed };
}
// The owner's own Approved/Rejected decision from the "HR to decide"
// filter - keyed by the ATTENDANCE record id (the page the owner is
// actually acting from), resolves the LINKED hrConfirmation via
// whatsappAssistant's own resolveHrToDecideConfirmation (single source of
// truth for the sender-facing wording/owner record), then reflects the
// same decision onto this record. informEmployee is the owner's own
// explicit per-decision choice, never automatic.
async function resolveHrToDecideRecord(id, decision, informEmployee) {
  const record = await getRecord(id);
  if (!record) return { ok: false, error: 'That request no longer exists.' };
  if (record.status !== 'unconfirmed_hr_decide') return { ok: false, error: 'That request is not waiting on an HR decision.' };
  const result = await require('./whatsappAssistant').resolveHrToDecideConfirmation(record.linkedConfirmationId, decision, informEmployee);
  if (!result.ok) return result;
  await updateRecord(id, { status: decision === 'approved' ? 'completed' : 'cancelled', hrDecidedAt: Date.now(), hrDecision: decision, employeeInformed: Boolean(informEmployee) });
  return { ok: true };
}
// Direct instruction (2026-11) - "on the morning of the 22nd, send me one
// summary: all requests still waiting for manager confirmation before
// THIS cutoff (employee, type, date, manager, days waiting)". Scoped to
// records whose cutoff is specifically the UPCOMING one (this month's
// 24th, since this only ever fires on the 22nd) - a request whose cutoff
// is further out (e.g. an event just after the 24th, cutoff next month)
// is correctly left out of today's summary, it'll get its own on ITS
// 22nd. A SET-NX lock per IST day (same convention as
// dailySnapshotScheduler.js's own claimDay) makes this safe to call from
// every tick without ever sending the summary twice in one day.
const CUTOFF_SUMMARY_LOCK_PREFIX = 'subh-attn-cutoff-summary:';
async function claimCutoffSummaryForToday(dayKey) {
  const redis = getClient();
  if (!redis) return true;
  try {
    const res = await redis.set(CUTOFF_SUMMARY_LOCK_PREFIX + dayKey, '1', { nx: true, ex: 3 * 24 * 60 * 60 });
    return res === 'OK';
  } catch (err) { return false; }
}
// `onlyIds` - same test-only scoping seam as closeStaleRecords/
// closeToHrDecideIfPastCutoff above (production/the scheduler always
// omits it): without it, a test here would also sweep up every OTHER
// test's own manager-waiting fixture elsewhere in this huge shared-store
// suite that happens to share a cutoff month/day.
async function sendCutoffApproachingSummaryIfDue(now, onlyIds) {
  now = now || Date.now();
  const reminderService = require('./reminderService');
  const { year, month, day } = reminderService.istParts(new Date(now));
  if (day !== 22) return { sent: false };
  const dayKey = String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  if (!(await claimCutoffSummaryForToday(dayKey))) return { sent: false };
  const all = onlyIds ? (await Promise.all(onlyIds.map(getRecord))).filter(Boolean) : await listAllRecords();
  const due = [];
  for (const record of all) {
    if (derivedStatus(record) !== 'in_progress') continue;
    const waiting = waitingOnLabel(record);
    if (!waiting || waiting.who !== 'manager' || !record.requestDateEndTs) continue;
    const cutoff = attendanceCutoffTsForEventTs(record.requestDateEndTs);
    const cutoffParts = reminderService.istParts(new Date(cutoff));
    if (cutoffParts.year === year && cutoffParts.month === month && cutoffParts.day === 24) due.push(record);
  }
  if (!due.length) return { sent: false, count: 0 };
  const lines = due.map((r) => {
    const w = waitingOnLabel(r);
    const firstName = r.employeeName ? String(r.employeeName).trim().split(/\s+/)[0] : r.senderPhone;
    const daysWaiting = Math.max(0, Math.round((now - (w.since || r.receivedAt)) / (24 * 60 * 60 * 1000)));
    return '- ' + firstName + ' (' + (r.requestType || 'attendance') + ', ' + (r.requestDates || '') + ', manager ' + (r.approverName || 'unknown') + ', waiting ' + daysWaiting + ' day(s))';
  });
  const linkLine = process.env.PUBLIC_BASE_URL ? ('\n\n' + process.env.PUBLIC_BASE_URL.replace(/\/$/, '') + '/workforce (SUBH -> Attendance requests -> "HR to decide" after the 24th)') : '';
  const text = due.length + ' attendance request(s) still await manager confirmation before this month\'s 24th cutoff:\n' + lines.join('\n') + linkLine;
  await require('./whatsappAssistant').alertOwnerDualChannel(text, '📋 SUBH: attendance requests nearing the monthly cutoff').catch(() => {});
  return { sent: true, count: due.length };
}

// ---------------- Backfill from existing flows in the store ----------------
// Best-effort reconstruction from whatever the real HR-confirmation
// store currently holds (open AND finished - confirmations are never
// auto-deleted) for any confirmation not already linked to a record
// here (i.e. everything created before this feature existed). STEP 1/2
// timing for a backfilled record is approximated from the confirmation's
// own originalMessageAt/createdAt (the earliest timestamps that survive
// on it) - never fabricated beyond what the real store actually has.
async function backfillFromExisting() {
  const whatsappAssistant = require('./whatsappAssistant');
  const whatsapp = require('../whatsappService');
  const employeeService = require('../employeeService');
  const redis = getClient();
  const [confirmations, openNoteFlows] = await Promise.all([
    whatsappAssistant.listAllHrConfirmations(),
    whatsappAssistant.listOpenHrNoteFlows()
  ]);
  const existing = await listAllRecords();
  const linkedConfirmationIds = new Set(existing.map((r) => r.linkedConfirmationId).filter(Boolean));
  const existingSenderPhones = new Set(existing.map((r) => r.senderPhone));
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const countsByMonth = {};
  let created = 0;
  const bump = (ts) => { const mk = monthKeyOf(ts); countsByMonth[mk] = (countsByMonth[mk] || 0) + 1; created++; };

  for (const c of confirmations) {
    if (linkedConfirmationIds.has(c.id)) continue;
    const normalized = whatsapp.normalizePhone(c.senderPhone);
    const emp = employees.find((e) => e.contactNumber && whatsapp.normalizePhone(e.contactNumber) === normalized);
    const receivedAt = c.originalMessageAt || c.createdAt || Date.now();
    const id = newId();
    const record = {
      id,
      // Task 1 (2026-11) LIVE BUG FIX: same "never store the literal
      // placeholder" rule as recordStep1Received - c.senderName can be
      // "The sender" too.
      employeeName: (emp && emp.name) || (c.senderName && c.senderName !== 'The sender' ? c.senderName : null),
      employeeId: (emp && emp.employeeId) || null, department: (emp && emp.department) || null,
      requestType: classifyRequestType(c.topicLabel, c.summary),
      requestDates: extractRequestDates(c.summary, receivedAt),
      period: classifyRequestPeriod(c.topicLabel, c.summary),
      senderPhone: normalized,
      receivedAt,
      approverNamedAt: c.createdAt || receivedAt, approverName: c.thirdPartyName || null, approverPhone: c.thirdPartyPhone || null,
      managerAskedAt: c.createdAt || receivedAt,
      managerDecisionAt: c.resolvedAt || null,
      managerDecision: c.status === 'confirmed' ? 'confirmed' : c.status === 'declined' ? 'declined' : null,
      employeeInformedAt: c.resolvedAt || null,
      status: (c.status === 'confirmed' || c.status === 'declined') ? 'completed' : (c.status === 'cancelled' ? 'cancelled' : 'in_progress'),
      lastReminderAt: null,
      linkedConfirmationId: c.id,
      backfilled: true,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    await saveRecord(record);
    if (redis) { try { await redis.set(BY_CONFIRMATION_PREFIX + c.id, id); } catch (err) { /* best effort */ } }
    bump(receivedAt);
  }

  // Open note-flows (STEP 1/2, pre-confirmation - "waiting for sender to
  // name the approver") never reach listAllHrConfirmations at all, so
  // they need their own backfill pass, skipped for any phone that
  // already has a record (either just backfilled above as a real
  // confirmation, or already tracked live since this feature shipped).
  for (const f of openNoteFlows) {
    const normalized = whatsapp.normalizePhone(f.phone);
    if (existingSenderPhones.has(normalized)) continue;
    const emp = employees.find((e) => e.contactNumber && whatsapp.normalizePhone(e.contactNumber) === normalized);
    const receivedAt = f.createdAt || Date.now();
    const id = newId();
    const record = {
      id,
      employeeName: (emp && emp.name) || null, employeeId: (emp && emp.employeeId) || null, department: (emp && emp.department) || null,
      requestType: classifyRequestType(f.topicLabel, f.summary),
      requestDates: extractRequestDates(f.summary, receivedAt),
      period: classifyRequestPeriod(f.topicLabel, f.summary),
      senderPhone: normalized,
      receivedAt,
      approverNamedAt: (f.candidate && f.candidate.name) ? receivedAt : null,
      approverName: (f.candidate && f.candidate.name) || null,
      approverPhone: (f.candidate && f.candidate.contactNumber) ? whatsapp.normalizePhone(f.candidate.contactNumber) : null,
      managerAskedAt: null, managerDecisionAt: null, managerDecision: null, employeeInformedAt: null,
      status: 'in_progress', lastReminderAt: null,
      linkedConfirmationId: null,
      backfilled: true,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    await saveRecord(record);
    if (redis) { try { await redis.set(BY_NOTEFLOW_PHONE_PREFIX + normalized, id); } catch (err) { /* best effort */ } }
    bump(receivedAt);
  }

  return { created, countsByMonth };
}

// ---------------- Export row-building ----------------
function exportColumns() {
  return ['Employee Name', 'Emp Code', 'Department', 'Request Type', 'Request Date(s)', 'Received On', 'Approver', 'Manager Decision', 'Decision On', 'Employee Informed On', 'Current Step', 'Status'];
}
function fmtDate(ts) {
  return ts ? new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';
}
function exportRows(records) {
  return records.map((r) => [
    r.employeeName || '—', r.employeeId || '—', r.department || '—', r.requestType, r.requestDates,
    fmtDate(r.receivedAt), r.approverName || '—',
    r.managerDecision ? (r.managerDecision === 'confirmed' ? 'Confirmed' : 'Denied') : 'Pending',
    fmtDate(r.managerDecisionAt), fmtDate(r.employeeInformedAt),
    currentStepLabel(r), derivedStatus(r)
  ]);
}

module.exports = {
  classifyRequestType, extractRequestDates,
  saveRecord, getRecord, updateRecord, listAllRecords,
  recordStep1Received, recordDateResolved, recordStep2ApproverNamed, recordStep3ManagerAsked, recordBlockedAtApprover, recordStep4And5Decision, getRecordByConfirmationId,
  derivedStatus, currentStepLabel, waitingOnLabel, monthKeyOf,
  listForMonth, remindRecord, closeRecord, closeStaleRecords, backfillFromExisting,
  exportColumns, exportRows,
  attendanceCutoffTsForEventTs, closeToHrDecideIfPastCutoff, resolveHrToDecideRecord, sendCutoffApproachingSummaryIfDue,
  classifyRequestPeriod, listOpenOrRecentForSender, recordFollowUp, canSendFollowUpManagerReminderToday,
  periodRelationship, findDuplicateOrUpdateCandidate, mergeDuplicateIntoExisting,
  REQUEST_TYPE_CATEGORIES
};
