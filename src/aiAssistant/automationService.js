// SUBH Automated Tasks - owner-only recurring HR mailings/WhatsApp notices, built from
// the approved sample (WI-Redesign-Kit/reference/subh-automation-sample.html): the owner
// describes a task in plain language, SUBH turns it into a structured plan the owner
// reviews and confirms, and the task then runs itself on a schedule against LIVE data -
// no AI at run time, only at authoring time. Redis-backed, same get/set/SET-of-ids
// pattern as reminderService.js (never a rewrite of that file, just the same convention
// applied to a new store).
//
// Every date-sensitive function here takes `now` as an explicit parameter and never
// calls `new Date()` internally - same testability convention as reminderService.js,
// lets scripts/check-automation.js simulate a clock instead of waiting on real time.
const { Redis } = require('@upstash/redis');
// New WhatsApp gateway (2026-11, direct instruction, Commit 5) - this
// file only ever SENDS (never polls/lists), so its require target moves
// to the facade outright; old gateway behavior is byte-for-byte
// unchanged (the facade passes straight through until WHATSAPP_GATEWAY=new).
const whatsapp = require('../whatsappGatewayFacade');
const whatsappAssistant = require('./whatsappAssistant');
const employeeService = require('../employeeService');
const workforceAnalytics = require('../workforceAnalytics');
const gmailService = require('../gmailService');
const pdfReport = require('../pdfReport');
const tableExcelReport = require('../tableExcelReport');
const sheetsAuth = require('../sheetsAuth');
const redisHealth = require('../redisHealth');
const aiUsageLog = require('./aiUsageLog');
// TASK 1 (2026-11), direct instruction - parity port from workflowService.js:
// "Sheet options" (onlyWhere/afterSend), "Outside emails", and "Working day"
// (skipToNextWorkingDay). holidaysService is the single source of truth for
// the holiday check (isHoliday/isSunday) - never a second holiday store.
const holidaysService = require('./holidaysService');

const AUTOMATION_PREFIX = 'subh-automation:';
const AUTOMATION_IDS_KEY = 'subh-automation-ids';
const RUN_LOCK_PREFIX = 'subh-automation-lock:';
const RUN_LOCK_TTL_SECONDS = 5 * 60;
// Same "a reply queued longer ago than this is too late to send unattended"
// principle as whatsappAssistant.js's CATCHUP_STALE_THRESHOLD_MS - a run
// due more than 30 minutes ago waits for an explicit Send/Skip instead of
// firing silently into stale data.
const MISSED_RUN_THRESHOLD_MS = 30 * 60 * 1000;

let client;
let clientChecked = false;
function getClient() {
  if (clientChecked) return client;
  clientChecked = true;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || null;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || null;
  client = url && token ? new Redis({ url, token }) : null;
  return client;
}
function isAvailable() { return Boolean(getClient()); }

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------------- CRUD (byte-for-byte reminderService.js's own pattern) ----------------
async function saveAutomation(record) {
  const redis = getClient();
  if (!redis) return null;
  await redisHealth.guardedWrite(async () => {
    await redis.set(AUTOMATION_PREFIX + record.id, JSON.stringify(record));
    await redis.sadd(AUTOMATION_IDS_KEY, record.id);
  });
  return record.id;
}
async function getAutomation(id) {
  const redis = getClient();
  if (!redis) return null;
  try {
    const raw = await redis.get(AUTOMATION_PREFIX + id);
    return raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
  } catch (err) { return null; }
}
async function listRawAutomations() {
  const redis = getClient();
  if (!redis) return [];
  return redisHealth.guardedRead(async () => {
    // LIVE BUG FIX (2026-10-30): SMEMBERS can resolve to null instead of []
    // (confirmed once already for this same Redis client - see
    // reminderService.js's own listRawReminders comment) - `ids.length`
    // on that crashed the whole read, surfacing as a generic "Data storage
    // is having trouble reading" banner instead of just an empty list.
    const ids = (await redis.smembers(AUTOMATION_IDS_KEY)) || [];
    if (!ids.length) return [];
    const raws = await redis.mget(...ids.map((id) => AUTOMATION_PREFIX + id));
    const out = [];
    const missingIds = [];
    raws.forEach((raw, i) => {
      if (!raw) { missingIds.push(ids[i]); return; }
      try { out.push(typeof raw === 'string' ? JSON.parse(raw) : raw); } catch (err) { missingIds.push(ids[i]); }
    });
    if (missingIds.length) await redis.srem(AUTOMATION_IDS_KEY, ...missingIds);
    return out;
  }, []);
}
async function deleteAutomation(id) {
  const redis = getClient();
  if (!redis) return;
  await redisHealth.guardedWrite(async () => {
    await redis.del(AUTOMATION_PREFIX + id);
    await redis.srem(AUTOMATION_IDS_KEY, id);
  });
}

function newAutomation({ subject, originalAsk, plan, excludedKeys, schedule, now, createdBy }) {
  const id = newId();
  const record = {
    id, subject: subject || 'Automated task', originalAsk: originalAsk || '',
    plan, excludedKeys: excludedKeys || [], schedule,
    status: 'pending_approval',
    nextRunAt: null, pendingMissedRun: null, lastRun: null, history: [], runLock: null,
    createdAt: now.toISOString(), updatedAt: now.toISOString(), createdBy: createdBy || null
  };
  record.nextRunAt = computeNextRun(schedule, now);
  return record;
}

// ---------------- Data sources ----------------
// Column heads exposed per built-in employee source - deliberately NEVER
// includes aadhar/pan (or anything else sensitive) at all, so no future
// column-picker call can accidentally surface them even if asked to list
// "every available column". No salary/bank fields exist on this data at
// all (confirmed against employeeService.js's own parsed field set).
const EMP_COLUMNS = [
  'Employee_No', 'Employee_Name', 'Designation', 'Department', 'Location', 'Company',
  'DOJ', 'Confirmation Date', 'DOB', 'Tenure', 'Total Experience', 'Employment Type', 'Status',
  'Reporting DOER', 'Reporting Manager', 'Official Email', 'Personal Email', 'Contact No'
];
const EMP_DATE_COLUMNS = new Set(['DOJ', 'Confirmation Date', 'DOB']);
const EMP_ANNUAL_COLUMNS = new Set(['DOB']); // birthday-style: compare month/day only, wrapped to the run's own year
const EMP_PERSON_COLS = [['reportingDoer', 'Reporting DOER'], ['reportingManager', 'Reporting Manager'], ['self', 'The employee (own email/phone)']];

// Deliberately carries ONLY the whitelisted columns below - never the raw
// employee record (which also holds aadhar/pan/emergency-contact/address
// fields) - this object is what ends up serialized straight into API
// responses (preview/understanding), so anything attached here is
// effectively exposed to the browser.
function empRow(e) {
  return {
    'Employee_No': e.employeeId, 'Employee_Name': e.name, 'Designation': e.designation,
    'Department': e.department, 'Location': e.location, 'Company': e.company,
    'DOJ': e.doj, 'Confirmation Date': e.doj ? workforceAnalytics.probationCompletionDate(e.doj) : null,
    'DOB': e.dob, 'Tenure': e.tenure, 'Total Experience': e.totalExperience,
    'Employment Type': e.employmentType, 'Status': e.status,
    'Reporting DOER': e.reportingDoer, 'Reporting Manager': e.reportingManager,
    'Official Email': e.email, 'Personal Email': e.emailPersonal, 'Contact No': e.contactNumber,
    // TASK 1(c) (2026-11) - letter Title (Mr./Ms.) derivation needs the
    // real Gender column; not added to EMP_COLUMNS (never a pickable
    // condition/recipient column in the Automated Task/Workflow UI).
    'Gender': e.gender
  };
}
async function empRows() {
  const { employees } = await employeeService.getEmployeeData();
  return employees.map(empRow);
}
function rowKey(row) { return row['Employee_No'] || row['Name'] || row['Email'] || JSON.stringify(row).slice(0, 40); }
function rowName(row) { return row['Employee_Name'] || row['Name'] || '—'; }

// Built-in sources - `conds`/`match` here are only the DEFAULT filters a
// fresh selection of this source starts with; the owner (or SUBH's own
// plan) can add/remove/edit them freely afterward.
const SOURCES = {
  master: { label: 'Employee Master', kind: 'emp', cols: EMP_COLUMNS, rows: empRows, defaultConds: [{ col: 'Status', op: 'isnot', val: 'INACTIVE' }] },
  confirmations: { label: 'Probation Confirmations', kind: 'emp', cols: EMP_COLUMNS, rows: empRows, defaultConds: [{ col: 'Confirmation Date', op: 'inMonth' }, { col: 'Employment Type', op: 'is', val: 'Probation' }] },
  birthdays: { label: 'Birthdays', kind: 'emp', cols: EMP_COLUMNS, rows: empRows, defaultConds: [{ col: 'DOB', op: 'inMonth' }, { col: 'Status', op: 'isnot', val: 'INACTIVE' }] },
  // No exit-date field exists in the real data (confirmed) - direct
  // instruction: approximate with current status, no month filter.
  exits: { label: 'Exits (currently inactive)', kind: 'emp', cols: EMP_COLUMNS, rows: empRows, defaultConds: [{ col: 'Status', op: 'is', val: 'INACTIVE' }] },
  none: { label: 'No data — just a message', kind: 'emp', cols: [], rows: async () => [], defaultConds: [] }
  // 'sheet' is handled separately below (its columns/rows depend on the
  // specific pasted sheet, not a fixed built-in shape).
};
function sourceKind(source) { return source === 'sheet' ? 'sheet' : 'emp'; }
function sourceDef(plan) {
  if (plan.source === 'sheet') return { label: 'Custom Google Sheet', kind: 'sheet', cols: plan.sheetColumns || [], rows: () => loadSheetRows(plan), defaultConds: [] };
  return SOURCES[plan.source] || SOURCES.none;
}

// ---------------- Google Sheet loading ----------------
// Read-only scope only (sheetsAuth.getSheetsReadOnlyClient - physically
// cannot write), never a copy of the data at rest (only sheetId/tab/header
// list are ever persisted in the automation record - see newAutomation's
// own plan shape), and no caching anywhere in this file: every Preview,
// Send test and real run reads the sheet fresh, so rows/columns added or
// removed between runs are always reflected (direct instruction).
function parseSheetId(url) {
  const m = String(url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : null;
}
function quoteSheetRange(tab, a1) { return "'" + String(tab).replace(/'/g, "''") + "'!" + a1; }
// TASK 1 (2026-11) - needed only for the new "After sending, update"
// write-back (writeAfterSendCell below) - byte-for-byte the same as
// workflowService.js's own wfColLetter.
function colLetter(idx) {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
function isPermissionError(err) { return /permission|forbidden|403|does not have access/i.test(String((err && err.message) || '')); }
// Task 9 (2026-10-31) - button-speed fix: a sensible timeout plus exactly
// one automatic retry on a first-try transient failure, the same
// single-retry convention whatsapp.sendWhatsAppMessage already uses, so a
// brief Google API blip shows up as one extra second of waiting instead of
// an outright error. A permission error is never retried - the second
// attempt would fail identically and only adds a needless wait.
const SHEETS_CALL_TIMEOUT_MS = 10000;
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((resolve, reject) => setTimeout(() => reject(new Error((label || 'Google Sheets request') + ' timed out')), ms))
  ]);
}
async function callSheetsWithRetry(fn, label) {
  try {
    return await withTimeout(fn(), SHEETS_CALL_TIMEOUT_MS, label);
  } catch (err) {
    if (isPermissionError(err)) throw err;
    return withTimeout(fn(), SHEETS_CALL_TIMEOUT_MS, label);
  }
}
// Tries the same "D-Mon-YY(YY)" shape employeeService.js's own sheets use,
// then a plain ISO/locale fallback - a sheet is free-form, so this is
// deliberately more permissive than employeeService's own strict parser.
function parseFlexibleDate(raw) {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date) return raw;
  const s = String(raw).trim();
  const dmy = s.match(/^(\d{1,2})-([A-Za-z]{3,})-(\d{2,4})$/);
  if (dmy) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const mi = months.indexOf(dmy[2].slice(0, 3).toLowerCase());
    if (mi >= 0) {
      let y = Number(dmy[3]); if (dmy[3].length === 2) y = y <= 49 ? 2000 + y : 1900 + y;
      const d = new Date(Date.UTC(y, mi, Number(dmy[1])));
      return isNaN(d.getTime()) ? null : d;
    }
  }
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) { const d = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3])); return isNaN(d.getTime()) ? null : d; }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
}
// Reads the WHOLE file's tabs at once (file name + every tab's headers and
// row count) - what the Create/Edit page's "Load" button shows, and what
// parseAutomationAsk is given as context so it can understand "the
// Addition sheet" / column names that are real for THIS file.
async function loadSheetInfo(sheetUrl) {
  const sheetId = parseSheetId(sheetUrl);
  if (!sheetId) return { ok: false, error: 'Link not valid - paste a real Google Sheets link.' };
  if (!sheetsAuth.hasServiceAccount()) return { ok: false, error: 'Google Sheets access is not configured on this server.' };
  const sheets = sheetsAuth.getSheetsReadOnlyClient();
  let meta;
  try {
    meta = await callSheetsWithRetry(() => sheets.spreadsheets.get({ spreadsheetId: sheetId, fields: 'properties.title,sheets.properties' }), 'Sheet metadata');
  } catch (err) {
    if (isPermissionError(err)) return { ok: false, error: 'No access - share the sheet as Viewer with ' + (sheetsAuth.getServiceAccountEmail() || 'the service account shown above') + '.' };
    return { ok: false, error: 'Could not open that sheet - check the link and try again. (' + err.message + ')' };
  }
  const fileName = (meta.data.properties && meta.data.properties.title) || 'Untitled spreadsheet';
  const tabProps = (meta.data.sheets || []).map((s) => s.properties).filter(Boolean);
  // Task 9 (2026-10-31) - button-speed fix: each tab's header/row-count
  // read is fully independent of every other tab's, so they are fetched
  // in PARALLEL, not one at a time. Found live: this sequential loop was
  // the entire reason the "Load" button was slow - a 22-tab real sheet
  // took ~14.5s sequentially (each tab ~0.5-1.4s) vs. ~1.5s in parallel,
  // confirmed by direct timing before and after this change.
  const tabs = await Promise.all(tabProps.map(async (t) => {
    let headers = [], rowCount = 0;
    try {
      const res = await callSheetsWithRetry(() => sheets.spreadsheets.values.get({ spreadsheetId: sheetId, range: quoteSheetRange(t.title, 'A1:ZZ5000'), valueRenderOption: 'FORMATTED_VALUE' }), 'Tab "' + t.title + '"');
      const values = res.data.values || [];
      headers = (values[0] || []).map((h) => String(h || '').trim()).filter(Boolean);
      rowCount = values.slice(1).filter((r) => r.some((c) => String(c || '').trim())).length;
    } catch (err) { /* this one tab couldn't be read (e.g. a chart-only tab) - list it empty rather than failing the whole load */ }
    return { title: t.title, headers, rowCount };
  }));
  if (!tabs.length) return { ok: false, error: 'Could not read any tabs from that sheet.' };
  return { ok: true, sheetId, fileName, tabs };
}
// Live header read for ONE tab only - used at run time (Preview/test/real
// run) both to validate the plan still has everything it depends on, and
// to pick up new/removed columns for a "whole sheet" table. Cheap (one
// header-row read), and deliberately separate from loadSheetRows so a
// dependency check never needs the full row fetch to already have run.
async function getSheetLiveHeaders(plan) {
  if (!plan.sheetId || !plan.sheetTab) return { ok: false, error: 'No sheet/tab is selected for this task.' };
  try {
    const sheets = sheetsAuth.getSheetsReadOnlyClient();
    const res = await callSheetsWithRetry(() => sheets.spreadsheets.values.get({ spreadsheetId: plan.sheetId, range: quoteSheetRange(plan.sheetTab, 'A1:ZZ1'), valueRenderOption: 'FORMATTED_VALUE' }), 'Sheet headers');
    const headers = (res.data.values && res.data.values[0] || []).map((h) => String(h || '').trim()).filter(Boolean);
    if (!headers.length) return { ok: false, error: 'Tab "' + plan.sheetTab + '" is empty or has no header row.' };
    return { ok: true, headers };
  } catch (err) {
    if (isPermissionError(err)) return { ok: false, error: 'Lost access to the sheet - share it as Viewer with ' + (sheetsAuth.getServiceAccountEmail() || 'the service account') + ' again.' };
    if (/unable to parse range|not found/i.test(String(err.message || ''))) return { ok: false, error: 'Tab "' + plan.sheetTab + '" was renamed or removed from the sheet.' };
    return { ok: false, error: 'Could not read the sheet right now (' + err.message + ').' };
  }
}
// Every column this plan actually depends on to run correctly - a filter,
// a sort, a per-row recipient column, or (only when specific columns were
// chosen, never for a "whole sheet" table) the table columns themselves.
// Checked against the LIVE header list before every run; see
// buildMessages's `blocked` path.
function sheetPlanDependencies(plan) {
  const needed = new Set();
  (plan.conds || []).forEach((c) => needed.add(c.col));
  if (plan.sort && plan.sort.col) needed.add(plan.sort.col);
  if (plan.rec === 'column' && plan.recCol && plan.recCol !== 'self') needed.add(plan.recCol);
  if (!plan.sheetUseAllColumns) (plan.tableColumns || []).forEach((c) => needed.add(c));
  // TASK 1 (2026-11) - "Sheet options" (onlyWhere/afterSend), parity with
  // workflowService.js's own workflowSheetPlanDependencies wrapper, added
  // directly here since Automated Tasks has no separate wrapper file.
  const so = plan.sheetOptions || {};
  if (so.onlyWhere && so.onlyWhere.column) needed.add(so.onlyWhere.column);
  if (so.afterSend && so.afterSend.column) needed.add(so.afterSend.column);
  return Array.from(needed);
}
function checkSheetDependencies(plan, liveHeaders) {
  const liveSet = new Set(liveHeaders);
  for (const col of sheetPlanDependencies(plan)) {
    if (!liveSet.has(col)) return { ok: false, reason: 'column "' + col + '" is missing from the sheet (renamed or removed)' };
  }
  return { ok: true };
}
async function loadSheetRows(plan) {
  if (!plan.sheetId || !plan.sheetTab) return [];
  const sheets = sheetsAuth.getSheetsReadOnlyClient();
  const res = await callSheetsWithRetry(() => sheets.spreadsheets.values.get({ spreadsheetId: plan.sheetId, range: quoteSheetRange(plan.sheetTab, 'A1:ZZ10000'), valueRenderOption: 'FORMATTED_VALUE' }), 'Sheet rows');
  const values = res.data.values || [];
  if (values.length < 2) return [];
  const headers = values[0].map((h) => String(h || '').trim()).filter(Boolean);
  const dateCols = new Set(headers.filter((h) => /date/i.test(h)));
  return values.slice(1).filter((r) => r.some((c) => String(c || '').trim())).map((r) => {
    const row = {};
    headers.forEach((h, i) => {
      const raw = r[i] == null ? '' : String(r[i]).trim();
      // The sheet's own FORMATTED_VALUE text is kept alongside the parsed
      // Date (needed for filtering/sorting) so display defaults back to
      // "exactly as shown in the sheet" rather than a reformatted date -
      // see cellText's sheet-source branch.
      if (dateCols.has(h)) { row[h] = parseFlexibleDate(raw); row['__raw__' + h] = raw; }
      else row[h] = raw;
    });
    return row;
  });
}
// TASK 1 (2026-11), direct instruction - "After sending, update" write-
// back needs the ABSOLUTE sheet row number for each matched row (1-based,
// header row is row 1) - loadSheetRows itself deliberately never tracks
// this (no existing caller needs it). A fresh, read-only re-read of the
// SAME primary sheet/tab, built to produce byte-identical per-row objects
// to loadSheetRows's own (so rowKey() of a row here and of the SAME row
// as matchedRows produced it can ever agree) - parity port of
// workflowService.js's own loadSheetRowNumberMap. `__rowNumber__` is
// tracked OUTSIDE the row object (in the returned Map, not as a field on
// it) so it never changes what rowKey() sees.
async function loadSheetRowNumberMap(plan) {
  const map = new Map();
  if (!plan.sheetId || !plan.sheetTab) return map;
  const sheets = sheetsAuth.getSheetsReadOnlyClient();
  const res = await callSheetsWithRetry(() => sheets.spreadsheets.values.get({ spreadsheetId: plan.sheetId, range: quoteSheetRange(plan.sheetTab, 'A1:ZZ10000'), valueRenderOption: 'FORMATTED_VALUE' }), 'Sheet rows (row numbers)');
  const values = res.data.values || [];
  if (values.length < 2) return map;
  const headers = values[0].map((h) => String(h || '').trim()).filter(Boolean);
  const dateCols = new Set(headers.filter((h) => /date/i.test(h)));
  values.slice(1).forEach((r, i) => {
    if (!r.some((c) => String(c || '').trim())) return;
    const row = {};
    headers.forEach((h, idx) => {
      const raw = r[idx] == null ? '' : String(r[idx]).trim();
      if (dateCols.has(h)) { row[h] = parseFlexibleDate(raw); row['__raw__' + h] = raw; }
      else row[h] = raw;
    });
    map.set(rowKey(row), i + 2);
  });
  return map;
}
// Writes the "After sending, update <column>" cell(s) - ONLY ever called
// with row numbers whose message already sent successfully ("write only
// after confirmed success" - see runAutomation below). `headers` is the
// SAME live header read buildMessages already did for this run - never a
// second network read just to locate the column. Never auto-creates a
// missing column on the owner's own arbitrary sheet - a configured column/
// date-column that isn't actually in the sheet is reported to the caller
// (which notifies the owner) rather than silently restructuring their
// sheet. Parity port of workflowService.js's own writeAfterSendCell.
async function writeAfterSendCell(plan, headers, rowNumbers, afterSend, now) {
  if (!rowNumbers || !rowNumbers.length || !afterSend || !afterSend.column) return;
  const colIdx = headers.indexOf(afterSend.column);
  if (colIdx === -1) throw new Error('column "' + afterSend.column + '" was not found in the sheet');
  const dateColIdx = afterSend.alsoWriteDate ? headers.indexOf('Sent On') : -1;
  const data = [];
  const uniqueRowNumbers = [...new Set(rowNumbers)];
  uniqueRowNumbers.forEach((rn) => {
    data.push({ range: quoteSheetRange(plan.sheetTab, colLetter(colIdx) + rn), values: [[afterSend.value == null ? '' : String(afterSend.value)]] });
    if (dateColIdx !== -1) data.push({ range: quoteSheetRange(plan.sheetTab, colLetter(dateColIdx) + rn), values: [[now.toISOString().slice(0, 10)]] });
  });
  // The main status write still goes out even when "Also write today's
  // date" was requested but no "Sent On" column exists to write it into -
  // the owner's explicit "Sent" mark is the more important of the two. The
  // missing-date-column problem is still surfaced (thrown AFTER the real
  // write below) so the caller can tell the owner, rather than this
  // failing silently forever.
  const sheets = sheetsAuth.getSheetsWriteClient();
  await callSheetsWithRetry(() => sheets.spreadsheets.values.batchUpdate({ spreadsheetId: plan.sheetId, requestBody: { valueInputOption: 'RAW', data } }), 'Sheet write-back');
  if (afterSend.alsoWriteDate && dateColIdx === -1) {
    throw new Error('wrote "' + afterSend.column + '", but no "Sent On" column exists in the sheet to also write today\'s date');
  }
}
function sheetDateColumns(columns) { return new Set((columns || []).filter((h) => /date/i.test(h))); }
function sheetPersonCols(columns) {
  const opts = [['self', 'This row (Email / Phone column)']];
  (columns || []).forEach((c) => { if (!/^(email|phone|e-?mail|contact|mobile)/i.test(c) && !/date/i.test(c)) opts.push([c, c]); });
  return opts;
}
// Generic fuzzy text match (tab names, header names) - exact, then
// substring either direction (catches "addition" <-> "Additions"), then a
// short Levenshtein fallback for a genuine typo. Never used for people's
// names (employeeService's own matchers own that, with their own
// active/ambiguous rules) - this is for a plain single label only.
function levenshteinDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}
// Known synonym groups for common HR column concepts that are genuinely
// different abbreviations of the SAME field, not spelling variants an
// edit-distance/substring check could ever bridge - "Employee_No" and
// "Emp ID" share no real substring and differ by more letters than any
// sane typo-tolerance allows (live bug fix, 2026-10-30, direct
// instruction). Each inner array is one concept, checked with its own
// normalization (underscores/dots -> spaces, collapsed, lowercase)
// BETWEEN the exact and substring checks below - adds a case neither of
// them can catch, never changes what either already matches.
const COLUMN_SYNONYM_GROUPS = [
  ['employee no', 'employee number', 'employee id', 'employee code', 'emp no', 'emp id', 'emp code']
];
function normalizeColumnHintForSynonyms(s) {
  return String(s || '').trim().toLowerCase().replace(/[_.]/g, ' ').replace(/\s+/g, ' ');
}
function resolveFuzzyOneOf(hint, candidates) {
  const h = String(hint || '').trim().toLowerCase();
  if (!h || !candidates.length) return null;
  const direct = candidates.find((c) => c.toLowerCase() === h);
  if (direct) return direct;
  const hNorm = normalizeColumnHintForSynonyms(hint);
  const hintGroup = COLUMN_SYNONYM_GROUPS.find((g) => g.includes(hNorm));
  if (hintGroup) {
    const synonymMatch = candidates.find((c) => hintGroup.includes(normalizeColumnHintForSynonyms(c)));
    if (synonymMatch) return synonymMatch;
  }
  const substr = candidates.find((c) => { const cl = c.toLowerCase(); return cl.includes(h) || h.includes(cl); });
  if (substr) return substr;
  let best = null, bestDist = Infinity;
  for (const c of candidates) {
    const cl = c.toLowerCase();
    const maxDist = Math.max(cl.length, h.length) >= 6 ? 2 : 1;
    const dist = levenshteinDistance(h, cl);
    if (dist <= maxDist && dist < bestDist) { best = c; bestDist = dist; }
  }
  return best;
}

// ---------------- Conditions / matching (deterministic - ported 1:1 from
// the approved sample's own testCond/matchedRows, same operator set and
// semantics, so authoring-time preview and run-time behavior can never
// drift apart - this is the ONE place either ever calls into). ----------------
function colIsDate(plan, col) {
  return plan.source === 'sheet' ? sheetDateColumns(plan.sheetColumns).has(col) : EMP_DATE_COLUMNS.has(col);
}
function colIsAnnual(plan, col) {
  return plan.source === 'sheet' ? false : EMP_ANNUAL_COLUMNS.has(col);
}
function dayOnly(d) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); }
function rowDateForRun(plan, row, col, runAt) {
  const v = row[col];
  if (!(v instanceof Date)) return null;
  return colIsAnnual(plan, col) ? new Date(Date.UTC(runAt.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate())) : v;
}
// Period relative to the run date - 'this'/'next'/'prev' month, used by
// inMonth/inNextMonth/inPrevMonth. An annual column (DOB) has to be
// wrapped to the TARGET month's own year, not always the run's own year
// (rowDateForRun's wrap), or "next month" could land in the past relative
// to the run date whenever the run falls in December.
function periodTargetMonth(period, runAt) {
  const y = runAt.getUTCFullYear(), m = runAt.getUTCMonth();
  if (period === 'next') { const nm = m + 1; return { year: y + Math.floor(nm / 12), month: ((nm % 12) + 12) % 12 }; }
  if (period === 'prev') { const pm = m - 1; return { year: y + Math.floor(pm / 12), month: ((pm % 12) + 12) % 12 }; }
  return { year: y, month: m };
}
function rowDateForTargetYear(plan, row, col, targetYear) {
  const v = row[col];
  if (!(v instanceof Date)) return null;
  return colIsAnnual(plan, col) ? new Date(Date.UTC(targetYear, v.getUTCMonth(), v.getUTCDate())) : v;
}
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function monthNumberFromVal(val) {
  if (typeof val === 'number') return val >= 1 && val <= 12 ? val : null;
  const s = String(val || '').trim().toLowerCase();
  if (/^\d+$/.test(s)) { const n = Number(s); return n >= 1 && n <= 12 ? n : null; }
  const idx = MONTH_NAMES.findIndex((m) => m === s || (s.length >= 3 && m.startsWith(s)));
  return idx >= 0 ? idx + 1 : null;
}
function testCond(plan, row, cond, runAt) {
  const v = row[cond.col];
  if (cond.op === 'empty') return v == null || v === '';
  if (cond.op === 'notempty') return !(v == null || v === '');
  if (colIsDate(plan, cond.col)) {
    if (cond.op === 'inMonth' || cond.op === 'inNextMonth' || cond.op === 'inPrevMonth') {
      const period = cond.op === 'inNextMonth' ? 'next' : cond.op === 'inPrevMonth' ? 'prev' : 'this';
      const target = periodTargetMonth(period, runAt);
      const dt = rowDateForTargetYear(plan, row, cond.col, target.year);
      return Boolean(dt) && dt.getUTCMonth() === target.month && dt.getUTCFullYear() === target.year;
    }
    if (cond.op === 'inSpecificMonth') {
      const mn = monthNumberFromVal(cond.val);
      const dt = rowDateForRun(plan, row, cond.col, runAt); // year is irrelevant here - only the month component is compared
      return Boolean(mn) && Boolean(dt) && dt.getUTCMonth() === mn - 1;
    }
    const dt = rowDateForRun(plan, row, cond.col, runAt);
    if (!dt) return false;
    if (cond.op === 'today') return +dayOnly(dt) === +dayOnly(runAt);
    if (cond.op === 'nextN') { const diff = (dayOnly(dt) - dayOnly(runAt)) / 86400000; return diff >= 0 && diff <= (Number(cond.val) || 0); }
    if (cond.op === 'before') return cond.val ? dt < new Date(cond.val + 'T00:00:00Z') : false;
    if (cond.op === 'after') return cond.val ? dt > new Date(cond.val + 'T23:59:59Z') : false;
    return false;
  }
  const a = String(v == null ? '' : v).toLowerCase();
  const b = String(cond.val == null ? '' : cond.val).toLowerCase().trim();
  if (cond.op === 'is') return a === b;
  if (cond.op === 'isnot') return a !== b;
  if (cond.op === 'contains') return b ? a.includes(b) : true;
  return false;
}
// Sorting - any column, ascending/descending; a date column can sort by
// its full value or just day-of-month (e.g. a birthday list sorted
// 1 -> 31 regardless of birth year). Never mutates the array it's given.
function compareForSort(a, b, sort) {
  const va = a[sort.col], vb = b[sort.col];
  let ka, kb;
  if (va instanceof Date || vb instanceof Date) {
    const da = va instanceof Date ? va : null, db = vb instanceof Date ? vb : null;
    if (sort.mode === 'dayOfMonth') { ka = da ? da.getUTCDate() : -1; kb = db ? db.getUTCDate() : -1; }
    else { ka = da ? da.getTime() : -Infinity; kb = db ? db.getTime() : -Infinity; }
  } else {
    ka = va == null ? '' : String(va).toLowerCase();
    kb = vb == null ? '' : String(vb).toLowerCase();
  }
  if (ka < kb) return sort.dir === 'desc' ? 1 : -1;
  if (ka > kb) return sort.dir === 'desc' ? -1 : 1;
  return 0;
}
async function matchedRows(plan, excludedKeys, runAt) {
  if (plan.source === 'none') return [];
  const src = sourceDef(plan);
  const rows = await src.rows();
  const ex = new Set(excludedKeys || []);
  const kept = rows.filter((r) => !ex.has(rowKey(r)));
  const conds = plan.conds || [];
  let result = !conds.length ? kept : kept.filter((r) => (plan.match === 'any' ? conds.some((c) => testCond(plan, r, c, runAt)) : conds.every((c) => testCond(plan, r, c, runAt))));
  if (plan.sort && plan.sort.col) result = result.slice().sort((a, b) => compareForSort(a, b, plan.sort));
  return result;
}

// ---------------- Recipient resolution ----------------
async function findEmployeeByName(name) {
  if (!name) return null;
  const { employees } = await employeeService.getEmployeeData();
  const target = String(name).trim().toLowerCase();
  return employees.find((e) => e.name.trim().toLowerCase() === target) || null;
}
// Returns { name, email, phone } or null (nobody to resolve to). `plan`
// distinguishes an employee-sourced row (reportingDoer/reportingManager/
// self are real fields on the SAME row) from a sheet row (recCol names
// one of the sheet's own columns, resolved by matching that value against
// the real employee list by name - same fallback the sample's own
// `personContact` uses for a sheet's "Trainer" column).
async function personContact(plan, row, recCol) {
  if (recCol === 'self') {
    if (plan.source === 'sheet') {
      const emailCol = Object.keys(row).find((k) => /^(email|e-?mail)/i.test(k));
      const phoneCol = Object.keys(row).find((k) => /^(phone|contact|mobile)/i.test(k));
      return { name: rowName(row), email: emailCol ? row[emailCol] : '', phone: phoneCol ? row[phoneCol] : '' };
    }
    return { name: row['Employee_Name'], email: row['Official Email'], phone: row['Contact No'] };
  }
  if (plan.source !== 'sheet') {
    const field = recCol === 'reportingDoer' ? 'Reporting DOER' : 'Reporting Manager';
    const nm = row[field];
    if (!nm) return null;
    const emp = await findEmployeeByName(nm);
    return { name: nm, email: emp ? emp.email : '', phone: emp ? emp.contactNumber : '' };
  }
  const nm = row[recCol];
  if (!nm) return null;
  const emp = await findEmployeeByName(nm);
  return emp ? { name: emp.name, email: emp.email, phone: emp.contactNumber } : { name: nm, email: '', phone: '' };
}
function contactOk(contact, mediator) {
  if (!contact) return false;
  return mediator === 'mail' ? /\S+@\S+\.\S+/.test(contact.email || '') : /^\d{10}$/.test(String(contact.phone || '').replace(/\D/g, '').slice(-10));
}

// ---------------- Message building (deterministic - shared by preview,
// test-send, and the real scheduled run). Row placeholders are
// intentionally limited to exactly {Employee_No}/{Employee_Name}/
// {Designation} per spec - a field a given row doesn't have is left as the
// literal placeholder text, never blanked or guessed. {Current_Month}/
// {Current_Year} are run-date based (not row based), so they fill even in
// combined-list mode where `row` is null. `runAt` is optional so every
// existing direct call (e.g. scripts/check-automation.js) keeps working
// unchanged - the two new placeholders just stay literal without it.
function fillPlaceholders(str, row, runAt) {
  return String(str || '').replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'Current_Month') return runAt ? runAt.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) : m;
    if (k === 'Current_Year') return runAt ? String(runAt.getUTCFullYear()) : m;
    if (!row) return m;
    const map = { Employee_No: row['Employee_No'] || row['Employee No'], Employee_Name: rowName(row), Designation: row['Designation'] };
    const v = map[k];
    return v == null || v === '' ? m : String(v);
  });
}
// Per-column date display format (optional, set via the plan's own
// columnFormats map) - 'DD Mon' for day+month only (no year, e.g. a
// birthday table), 'DD-MM-YYYY' or 'DD Month YYYY'. No entry for a column
// keeps the original default (DD Mon YYYY) so an existing automation's
// output never changes just because this feature exists.
// 'DD-MM-ReportedYear' is for an annual column (DOB) shown as if it fell in
// the YEAR OF THE PERIOD BEING REPORTED, not the real birth year - a
// current-month run shows the run's own year, a next-month run shows next
// month's year (which is next calendar year every December), a previous-
// month run shows last month's year, and a specific-month filter shows
// that month's next real occurrence's year. Never hard-codes a year -
// reportedPeriodYear() below derives it fresh from the plan + run date
// every single time.
const DATE_FORMATS = {
  'DD Mon': (d) => String(d.getUTCDate()).padStart(2, '0') + ' ' + d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
  'DD-MM-YYYY': (d) => String(d.getUTCDate()).padStart(2, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + d.getUTCFullYear(),
  'DD Month YYYY': (d) => String(d.getUTCDate()).padStart(2, '0') + ' ' + d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) + ' ' + d.getUTCFullYear(),
  'DD-MM-ReportedYear': (d, reportedYear) => String(d.getUTCDate()).padStart(2, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + reportedYear
};
// The year to show for 'DD-MM-ReportedYear' - derived from the plan's own
// period condition (inMonth/inNextMonth/inPrevMonth/inSpecificMonth), the
// exact same period the matcher itself used to decide which rows qualify
// for this run, so the displayed year can never disagree with "which
// month's data this actually is".
function reportedPeriodYear(plan, runAt) {
  const cond = (plan.conds || []).find((c) => ['inMonth', 'inNextMonth', 'inPrevMonth', 'inSpecificMonth'].includes(c.op));
  if (!cond) return runAt.getUTCFullYear();
  if (cond.op === 'inSpecificMonth') {
    const mn = monthNumberFromVal(cond.val);
    if (!mn) return runAt.getUTCFullYear();
    const y = runAt.getUTCFullYear();
    return (mn - 1) >= runAt.getUTCMonth() ? y : y + 1; // the next real occurrence of that month at/after the run
  }
  const period = cond.op === 'inNextMonth' ? 'next' : cond.op === 'inPrevMonth' ? 'prev' : 'this';
  return periodTargetMonth(period, runAt).year;
}
function cellText(row, col, plan, runAt) {
  const v = row[col];
  if (v instanceof Date) {
    const fmt = plan && plan.columnFormats && DATE_FORMATS[plan.columnFormats[col]];
    if (fmt) return fmt(v, runAt ? reportedPeriodYear(plan, runAt) : v.getUTCFullYear());
    // A sheet's own date column defaults to EXACTLY what the sheet itself
    // displays (direct instruction) - only an explicit columnFormats entry
    // above overrides that. Built-in employee date columns (DOJ/DOB/...)
    // keep their own long-standing default below.
    if (plan && plan.source === 'sheet' && row['__raw__' + col] !== undefined) return row['__raw__' + col] || '—';
    return v.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return v == null || v === '' ? '—' : String(v);
}
// Bakes every requested column into its own final DISPLAY STRING once,
// right when a message's table is built - Preview/send-test/the real run
// all read this SAME pre-formatted object afterward (never re-deriving
// the format independently), which is what actually guarantees the three
// can never show different text for the same run.
function formatTableRow(row, columns, plan, runAt) {
  const out = {};
  columns.forEach((c) => { out[c] = cellText(row, c, plan, runAt); });
  return out;
}
function tableRowsText(list, cols) { return list.map((r) => cols.map((c) => c + ': ' + (r[c] == null || r[c] === '' ? '—' : r[c])).join('\n')).join('\n\n'); }
function tableRowsHtml(list, cols) {
  return '<table border="1" cellpadding="4" style="border-collapse:collapse">' +
    '<tr>' + cols.map((c) => '<th>' + escapeHtml(c) + '</th>').join('') + '</tr>' +
    list.map((r) => '<tr>' + cols.map((c) => '<td>' + escapeHtml(r[c] == null || r[c] === '' ? '—' : r[c]) + '</td>').join('') + '</tr>').join('') + '</table>';
}
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// Task 10 (2026-11) - ext defaults to 'pdf' for every existing caller;
// the automation attachment is the only one that ever passes 'xlsx'.
function pdfFileName(subject, who, runAt, ext) {
  const base = (subject || 'Report').replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-');
  const month = runAt.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }).replace(' ', '-');
  return (base + (who ? '-' + who.replace(/\s+/g, '-') : '') + '-' + month + '.' + (ext || 'pdf'));
}

// Builds every message this run would send - STRICT ISOLATION: each
// message's `row`/`table` is exactly ONE row (or the owner's own combined
// list, when group==='list'), and `to` is resolved from THAT row alone -
// never a shared template filled with a different row's data, and never
// more than one recipient's own data inside a single message meant for
// someone else. Returns { sent: [...], skipped: [...] }; a skipped entry
// always names WHO was skipped and WHY (no valid contact / no HOD linked),
// never silent.
async function buildMessages(automation, runAt) {
  let plan = automation.plan;
  let liveSheetHeaders = null;
  if (plan.source === 'sheet') {
    const live = await getSheetLiveHeaders(plan);
    if (!live.ok) return { sent: [], skipped: [], rows: [], blocked: { reason: live.error } };
    liveSheetHeaders = live.headers;
    const dep = checkSheetDependencies(plan, liveSheetHeaders);
    if (!dep.ok) return { sent: [], skipped: [], rows: [], blocked: { reason: dep.reason } };
    // "Same as the sheet" (no columns specifically chosen) follows the
    // sheet AS IT IS RIGHT NOW - a new column joins the table in the
    // sheet's own order, a removed one disappears - never the stale list
    // captured back when the sheet was first loaded. A task with chosen
    // columns/filters/sort/a recipient column ignores new columns (its own
    // explicit tableColumns are untouched - checked above instead).
    if (plan.sheetUseAllColumns) plan = Object.assign({}, plan, { tableColumns: liveSheetHeaders });
  }
  let rows = await matchedRows(plan, automation.excludedKeys, runAt);
  // TASK 1 (2026-11), direct instruction - "Sheet options" row filter
  // ("Only rows where <column> = <value>"), parity with workflowService.js's
  // own sheetOptions.onlyWhere (applied at the exact same point: right
  // after matchedRows, before anything else - preview/test/real run all
  // go through this ONE buildMessages call, so they can never disagree).
  // Same case-insensitive/trimmed semantics as the existing 'is' operator
  // in testCond above - additive only, never applied when unset.
  const onlyWhere = plan.sheetOptions && plan.sheetOptions.onlyWhere;
  if (onlyWhere && onlyWhere.column) {
    const needle = String(onlyWhere.value == null ? '' : onlyWhere.value).toLowerCase().trim();
    rows = rows.filter((r) => String(r[onlyWhere.column] == null ? '' : r[onlyWhere.column]).toLowerCase().trim() === needle);
  }
  const sent = [];
  const skipped = [];
  // TASK 1 (2026-11), direct instruction - "After sending, update"
  // write-back needs each message's own covered sheet row number(s),
  // tracked on the message itself (sheetRowNumbers below) so runAutomation
  // can collect them AFTER confirming each send actually succeeded - parity
  // with workflowService.js's own sheetRowNumberByKey/sheetRowNumbers.
  // Only ever read (one extra network call) when afterSend is genuinely
  // configured - a pure no-op for every task that doesn't use this.
  const afterSend = plan.sheetOptions && plan.sheetOptions.afterSend;
  const sheetRowNumberByKey = (afterSend && afterSend.column && plan.source === 'sheet') ? await loadSheetRowNumberMap(plan) : null;
  function push(contact, row, tableRows, who, key) {
    const name = (contact && contact.name) || '—';
    if (!contactOk(contact, plan.mediator)) {
      skipped.push({ who: name, reason: 'no valid ' + (plan.mediator === 'mail' ? 'email' : 'phone') + (row ? ' (for ' + rowName(row) + ')' : ''), key: key || null });
      return;
    }
    const rowsForWriteback = tableRows || (row ? [row] : []);
    const sheetRowNumbers = sheetRowNumberByKey
      ? rowsForWriteback.map((r) => sheetRowNumberByKey.get(rowKey(r))).filter((n) => n != null)
      : [];
    const rawTable = plan.table && plan.tableColumns && plan.tableColumns.length ? rowsForWriteback : null;
    sent.push({
      to: name, addr: plan.mediator === 'mail' ? contact.email : contact.phone,
      subject: fillPlaceholders(plan.mailSubject, row, runAt),
      body: fillPlaceholders(plan.body, row, runAt),
      table: rawTable ? rawTable.map((r) => formatTableRow(r, plan.tableColumns, plan, runAt)) : null,
      tableColumns: plan.tableColumns || [], tablePlacement: plan.tablePlacement || 'body',
      who: who || null, key: key || null, sheetRowNumbers
    });
  }
  if (plan.rec === 'column') {
    for (const r of rows) {
      const key = rowKey(r);
      const contact = await personContact(plan, r, plan.recCol);
      if (!contact) { skipped.push({ who: rowName(r), reason: 'no ' + (plan.recCol === 'self' ? 'contact' : plan.recCol) + ' linked', key }); continue; }
      push(contact, r, null, rowName(r), key);
    }
  } else {
    const { employees } = await employeeService.getEmployeeData();
    const people = employees.filter((e) => (plan.selectedEmployeeIds || []).includes(e.employeeId)).map((e) => ({ name: e.name, email: e.email, phone: e.contactNumber }));
    // Named recipients can also be raw email addresses not in the HR
    // master (e.g. an external stakeholder) - added alongside, never
    // instead of, the resolved employee list.
    (plan.selectedRawEmails || []).forEach((email) => people.push({ name: email, email, phone: '' }));
    // TASK 1 (2026-11), direct instruction - "Outside emails", parity with
    // workflowService.js's own plan.outsideEmails: a SEPARATE UI box from
    // the above, but the identical merge behavior - always ADDED alongside
    // the resolved employee list, never replacing it.
    (plan.outsideEmails || []).forEach((email) => { if (email) people.push({ name: email, email, phone: '' }); });
    if (plan.group === 'each' && plan.source !== 'none') {
      for (const r of rows) for (const p of people) push(p, r, null, rowName(r), rowKey(r));
    } else {
      for (const p of people) push(p, null, plan.source === 'none' ? null : rows, null, null);
    }
  }
  // Each row tagged with its own stable key, so a frontend "× exclude this
  // one" toggle always refers to a real, reusable identity (employeeId, or
  // the sheet's own row key) rather than a possibly-ambiguous display name.
  const taggedRows = rows.map((r) => Object.assign({ _key: rowKey(r) }, r));
  return { sent, skipped, rows: taggedRows, liveSheetHeaders };
}

// ---------------- Schedule math (ported 1:1 from the sample's own
// nextRun() - same "day-of-month clamped to the target month's own last
// day" rule, so "the 31st" on a 30-day month runs on the 30th, and 29 Feb
// on a non-leap year runs on 28 Feb). ----------------
function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
// Task 9a (2026-11) LIVE BUG FIX: schedule.date/time are an IST wall-clock
// instant (every time in this feature is IST, per the UI) - this used to
// build the candidate with Date.UTC(..., h, mi) directly, treating "12:00"
// as 12:00 UTC instead of 12:00 IST, a +5:30 error that showed up as
// "Schedule shows 12:00 but Summary says next run ... 17:30" (12:00 +
// 5:30 = 17:30). month0 is 0-based, same convention Date.UTC itself uses.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
function istWallClockToUtc(year, month0, day, hour, minute) {
  return new Date(Date.UTC(year, month0, day, hour, minute, 0) - IST_OFFSET_MS);
}
// The real current IST calendar date/time, as plain numbers (month is
// 1-based here, matching the Intl field it comes from - callers that
// need Date.UTC's own 0-based month subtract 1, same as istWallClockToUtc's
// own month0 parameter already does elsewhere in this file).
function istParts(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')), hour: Number(get('hour')), minute: Number(get('minute')) };
}
// Task 11 (2026-11) - schedule repeat options expanded from
// none/monthly/yearly/custom(months only) to once/daily/weekly/monthly/
// yearly/custom(days|weeks|months), shared by Automated Tasks and
// Workflows (both call only this function/ensureNotTooSoon - see their
// own schedule math comments for why that single choke point matters).
// "none" is the legacy stored value for what the UI now calls "Once" -
// kept accepted here forever so an already-saved task/workflow keeps
// working unchanged; every NEW save writes "once" instead (see the UI/
// draftPlanFromParsed below).
//
// Two independent stepping engines, chosen by repeat type:
// - MONTH-STEPPING (monthly/yearly/custom+unit=months) - unchanged from
//   before: a day-of-month anchor, clamped to each target month's own
//   real last day, advanced by whole months.
// - DAY-STEPPING (daily/weekly/custom+unit=days|weeks) - walks forward
//   one calendar day at a time from the anchor date, optionally filtered
//   to a specific weekday SET (weekly; custom+weeks with chips) and/or a
//   fixed day interval (custom+days), so a weekday filter and an N-unit
//   stride compose naturally without two separate algorithms.
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function addDaysToUtcDateParts(y, m, d, days) {
  const dt = new Date(Date.UTC(y, m, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
}
function istWeekdayIndex(y, m, d) { return new Date(Date.UTC(y, m, d)).getUTCDay(); }
function daysBetweenUtcDateParts(y1, m1, d1, y2, m2, d2) {
  return Math.round((Date.UTC(y2, m2, d2) - Date.UTC(y1, m1, d1)) / 86400000);
}
function computeNextRun(schedule, now) {
  if (!schedule || !schedule.date || !schedule.time) return null;
  const [h, mi] = schedule.time.split(':').map(Number);
  const base = new Date(schedule.date + 'T00:00:00Z');
  const anchorDay = base.getUTCDate();
  const repeat = schedule.repeat;

  // Once (and the legacy "none") - a true one-off: fires only if the
  // anchor date/time is still ahead of `now`, never repeats after.
  if (!repeat || repeat === 'none' || repeat === 'once') {
    const cand = istWallClockToUtc(base.getUTCFullYear(), base.getUTCMonth(), anchorDay, h, mi);
    return cand.getTime() >= now.getTime() ? cand.toISOString() : null;
  }

  // MONTH-STEPPING: monthly, yearly, custom+months. Resolves to ONE OR
  // MORE candidate days per stepped month - a plain single day-of-month
  // (the common case, unchanged), every day in schedule.monthDays
  // (Task 12, 2026-11 - "twice a month" style schedules, e.g. the 1st AND
  // 15th), or the real last day of that month (schedule.lastDayOfMonth -
  // "last day/working day of the month"; this app has no holiday
  // calendar, so "working day" is approximated as the plain calendar
  // last day). Each month's OWN candidates are tried earliest-first
  // before advancing to the next stepped month, so "1st and 15th" visits
  // both every month rather than skipping one.
  const monthStep = repeat === 'monthly' ? 1
    : repeat === 'yearly' ? 12
    : (repeat === 'custom' && schedule.unit === 'months') ? Math.max(1, Number(schedule.every) || 1)
    : 0;
  if (monthStep) {
    function candidateDaysFor(y, m) {
      if (schedule.lastDayOfMonth) return [lastDayOfMonth(y, m)];
      if (Array.isArray(schedule.monthDays) && schedule.monthDays.length) {
        return Array.from(new Set(schedule.monthDays.map((d) => Math.min(Math.max(1, Number(d) || 1), lastDayOfMonth(y, m))))).sort((a, b) => a - b);
      }
      return [Math.min(anchorDay, lastDayOfMonth(y, m))];
    }
    // y/m track the intended IST calendar month/year directly, advanced by
    // plain month arithmetic - never re-derived from `cand` itself (an
    // IST-shifted UTC instant), which for an early-IST-morning time
    // (00:00-05:29) can land on the PREVIOUS UTC calendar day/month and
    // would otherwise corrupt the "advance by N months" step.
    let y = base.getUTCFullYear(), m = base.getUTCMonth();
    let guard = 0;
    while (guard++ < 1200) {
      for (const day of candidateDaysFor(y, m)) {
        const cand = istWallClockToUtc(y, m, day, h, mi);
        if (cand.getTime() >= now.getTime()) return cand.toISOString();
      }
      const nm = m + monthStep;
      y = y + Math.floor(nm / 12);
      m = ((nm % 12) + 12) % 12;
    }
    return null;
  }

  // DAY-STEPPING: daily, weekly, custom+days, custom+weeks.
  const usesWeekdayFilter = (repeat === 'weekly' || (repeat === 'custom' && schedule.unit === 'weeks')) &&
    Array.isArray(schedule.weekdays) && schedule.weekdays.length > 0;
  const weekdaySet = usesWeekdayFilter ? new Set(schedule.weekdays.map((w) => WEEKDAY_NAMES.indexOf(w)).filter((i) => i >= 0)) : null;
  // "Every N weeks" only means something once a weekday filter narrows
  // candidates to specific days - plain "weekly" is every=1 implicitly,
  // always satisfied. Measured in whole weeks (7-day blocks) elapsed
  // since the anchor date, so it works regardless of which weekday(s)
  // were picked.
  const weekStride = (repeat === 'custom' && schedule.unit === 'weeks') ? Math.max(1, Number(schedule.every) || 1) : 1;
  // No weekday filter at all: a flat day interval - daily (1), custom
  // days (N), or custom weeks with no specific weekday chosen (N*7, i.e.
  // "every N weeks on the SAME weekday as the anchor").
  const flatDayStep = repeat === 'daily' ? 1
    : (repeat === 'custom' && schedule.unit === 'days') ? Math.max(1, Number(schedule.every) || 1)
    : (repeat === 'custom' && schedule.unit === 'weeks' && !usesWeekdayFilter) ? 7 * Math.max(1, Number(schedule.every) || 1)
    : 0;
  if (!weekdaySet && !flatDayStep) return null; // an unrecognised/incomplete repeat - never silently guess a cadence
  let y = base.getUTCFullYear(), m = base.getUTCMonth(), d = anchorDay;
  let cand = istWallClockToUtc(y, m, d, h, mi);
  let guard = 0;
  const GUARD_MAX = 3700; // ~10 years of daily stepping - a generous but finite search
  while (guard++ < GUARD_MAX) {
    const qualifies = weekdaySet
      ? (weekdaySet.has(istWeekdayIndex(y, m, d)) && Math.floor(daysBetweenUtcDateParts(base.getUTCFullYear(), base.getUTCMonth(), anchorDay, y, m, d) / 7) % weekStride === 0)
      : true;
    if (qualifies && cand.getTime() >= now.getTime()) return cand.toISOString();
    const step = weekdaySet ? 1 : flatDayStep; // stepping by 1 day lets the weekday filter itself pick the right days; a flat interval jumps straight by N
    const next = addDaysToUtcDateParts(y, m, d, step);
    y = next.y; m = next.m; d = next.d;
    cand = istWallClockToUtc(y, m, d, h, mi);
  }
  return null;
}
// Task 9d (2026-11) - Save's own re-check: a schedule accepted a little
// while ago (e.g. during "Ask SUBH" extraction) can have drifted to
// within a couple of minutes of firing, or past, by the time the owner
// actually taps Save - nudges the comparison instant 2 minutes into the
// future so computeNextRun's own advance-if-passed loop also catches
// "technically still ahead, but not by enough to trust" as if it had
// already passed. Returns the same ISO string unchanged when nothing
// needed to move, so callers can tell the two cases apart by simple
// string inequality.
const SAVE_MIN_LEAD_MS = 2 * 60 * 1000;
function ensureNotTooSoon(schedule, now) {
  const nextRunAt = computeNextRun(schedule, now);
  if (!nextRunAt) return nextRunAt;
  if (new Date(nextRunAt).getTime() - now.getTime() >= SAVE_MIN_LEAD_MS) return nextRunAt;
  return computeNextRun(schedule, new Date(now.getTime() + SAVE_MIN_LEAD_MS));
}

// TASK 1 (2026-11), direct instruction - "Working day" (schedule.
// skipToNextWorkingDay), parity port of workflowService.js's own
// advanceNextRunToWorkingDay/computeWorkflowNextRun/ensureWorkflowNotTooSoon
// (byte-for-byte the same approach, using this file's OWN istParts/
// istWallClockToUtc directly since they already live here - no cross-file
// call needed the way workflowService.js's copy requires). computeNextRun
// itself stays completely UNCHANGED (still the single source of the real
// repeat-cadence math) - these wrap it, never modify it, so every EXISTING
// caller of computeNextRun/ensureNotTooSoon (every one already in this
// file, plus workforceRoutes.js's automation resume route, deliberately
// left as-is for the exact same reason workflowService.js's own resume
// route still calls the plain, non-skip-aware version too) keeps behaving
// exactly as before.
const WORKING_DAY_ADVANCE_GUARD = 14; // same finite bound as workflowService.js's own copy
function automationIstDateStringOf(date) {
  const p = istParts(date);
  return String(p.year).padStart(4, '0') + '-' + String(p.month).padStart(2, '0') + '-' + String(p.day).padStart(2, '0');
}
async function advanceNextRunToWorkingDay(nextRunAtIso) {
  if (!nextRunAtIso) return nextRunAtIso;
  let dt = new Date(nextRunAtIso);
  let guard = 0;
  while (guard++ < WORKING_DAY_ADVANCE_GUARD) {
    const nonWorking = await holidaysService.isHoliday(automationIstDateStringOf(dt));
    if (!nonWorking) return dt.toISOString();
    const p = istParts(dt);
    dt = istWallClockToUtc(p.year, p.month - 1, p.day + 1, p.hour, p.minute);
  }
  return dt.toISOString();
}
// The ONE place an automated task's own nextRunAt is computed when
// skipToNextWorkingDay matters - wraps computeNextRun (untouched) and,
// ONLY when schedule.skipToNextWorkingDay is explicitly true, advances
// past a Sunday/holiday. Off/absent (today's default, and every already-
// saved task) returns computeNextRun's own value completely unchanged -
// no holiday lookup even attempted.
async function computeAutomationNextRun(schedule, now) {
  const base = computeNextRun(schedule, now);
  if (!base || !schedule || !schedule.skipToNextWorkingDay) return base;
  return advanceNextRunToWorkingDay(base);
}
const AUTOMATION_SAVE_MIN_LEAD_MS = SAVE_MIN_LEAD_MS;
async function ensureAutomationNotTooSoon(schedule, now) {
  const nextRunAt = await computeAutomationNextRun(schedule, now);
  if (!nextRunAt) return nextRunAt;
  if (new Date(nextRunAt).getTime() - now.getTime() >= AUTOMATION_SAVE_MIN_LEAD_MS) return nextRunAt;
  return computeAutomationNextRun(schedule, new Date(now.getTime() + AUTOMATION_SAVE_MIN_LEAD_MS));
}

// ---------------- Sending ----------------
async function sendOneMessage(automation, msg, runAt) {
  const plan = automation.plan;
  try {
    if (plan.mediator === 'mail') {
      if (plan.table && msg.table && msg.table.length && msg.tablePlacement === 'pdf') {
        // Task 10 (2026-11) - "Attachment as" PDF/Excel: same {title,
        // subtitle, columns, rows} shape either way (tableExcelReport.js
        // is the deliberate Excel sibling of pdfReport.js's own builder),
        // so only which builder/content-type/extension is picked changes.
        const tableRows = msg.table.map((r) => msg.tableColumns.map((c) => r[c]));
        const isExcel = plan.attachmentFormat === 'excel';
        const buffer = isExcel
          ? await tableExcelReport.buildTableExcelBuffer({ title: automation.subject, subtitle: runAt.toDateString(), columns: msg.tableColumns, rows: tableRows })
          : await pdfReport.buildTablePdfBuffer({ title: automation.subject, subtitle: runAt.toDateString(), columns: msg.tableColumns, rows: tableRows, landscape: true });
        const contentType = isExcel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf';
        await gmailService.sendMailWithAttachment({ to: msg.addr, cc: plan.cc || undefined, subject: msg.subject, text: msg.body, attachment: { filename: pdfFileName(automation.subject, msg.who, runAt, isExcel ? 'xlsx' : 'pdf'), contentType, content: buffer } });
      } else {
        const html = msg.table && msg.table.length ? '<p>' + escapeHtml(msg.body).replace(/\n/g, '<br>') + '</p>' + tableRowsHtml(msg.table, msg.tableColumns) : null;
        if (html) await gmailService.sendMailWithHtml({ to: msg.addr, subject: msg.subject, text: msg.body + (msg.table ? '\n\n' + tableRowsText(msg.table, msg.tableColumns) : ''), html });
        else await gmailService.sendMail({ to: msg.addr, subject: msg.subject, text: msg.body });
      }
    } else {
      // WhatsApp + PDF is blocked at the UI level (no send-media capability
      // on the gateway today) - a table here can only ever be tablePlacement
      // 'body', rendered as plain text.
      const text = msg.body + (msg.table && msg.table.length ? '\n\n' + tableRowsText(msg.table, msg.tableColumns) : '');
      if (!whatsappAssistant.isRealSendAllowedFor(msg.addr)) return { to: msg.to, status: 'draft_mode' };
      const result = await whatsapp.sendWhatsAppMessage(msg.addr, text);
      if (!result.ok) return { to: msg.to, status: 'failed', error: result.error };
    }
    return { to: msg.to, status: 'sent' };
  } catch (err) {
    return { to: msg.to, status: 'failed', error: err.message };
  }
}

// ---------------- Run (locked, idempotent) ----------------
async function acquireRunLock(id, now) {
  const redis = getClient();
  if (!redis) return true; // no store configured (local dev) - never block a run over this
  const key = RUN_LOCK_PREFIX + id;
  try {
    const got = await redis.set(key, String(now.getTime()), { nx: true, ex: RUN_LOCK_TTL_SECONDS });
    return got === 'OK' || got === true;
  } catch (err) { return true; } // fail open - a lock-check failure must never silently block a real scheduled send
}
async function releaseRunLock(id) {
  const redis = getClient();
  if (!redis) return;
  try { await redis.del(RUN_LOCK_PREFIX + id); } catch (err) { /* best effort */ }
}

// Runs ONE automation right now against current data. `isTest` restricts
// sending to `testTo` only (used by the "Send test to me" button) and
// never touches the task's own history/nextRunAt/lastRun.
// Task 11 (2026-11) - a "once" (or legacy "none") schedule never fires
// again once its one occurrence is used up - computeNextRun then
// correctly returns null, and the task/workflow should visibly show as
// finished rather than sitting as "Active" forever with no next run.
function isOneShotSchedule(schedule) {
  return !schedule || !schedule.repeat || schedule.repeat === 'none' || schedule.repeat === 'once';
}
async function runAutomation(id, { isTest = false, testTo = null } = {}, now = new Date()) {
  const automation = await getAutomation(id);
  if (!automation) return { ok: false, error: 'Automation not found.' };
  if (!(await acquireRunLock(id, now))) return { ok: false, error: 'Already running.' };
  try {
    const runAt = now;
    const { sent, skipped, blocked, liveSheetHeaders } = await buildMessages(automation, runAt);
    // A sheet this task depends on is unreachable, missing a tab, or
    // missing a column the plan actually uses - never send, never mark the
    // task failed/paused. A real run alerts the owner with the exact
    // reason and keeps the schedule moving (same philosophy as the
    // missed-run rule below); a test/preview-style call just reports it.
    if (blocked) {
      if (!isTest) {
        await whatsappAssistant.postOwnerNotification('⚠️ Automated task "' + automation.subject + '" could not run: ' + blocked.reason + '.').catch(() => {});
        automation.history = [{ runAt: runAt.toISOString(), sentCount: 0, skippedCount: 0, results: [], note: 'Blocked: ' + blocked.reason }, ...(automation.history || [])].slice(0, 20);
        automation.nextRunAt = await computeAutomationNextRun(automation.schedule, new Date(runAt.getTime() + 1000));
        automation.updatedAt = runAt.toISOString();
        await saveAutomation(automation);
      }
      // PERF FIX (2026-11), direct instruction - same `item` addition as
      // the success path below, since this branch also mutates/saves the
      // automation (nextRunAt moves on even when blocked).
      return { ok: false, error: blocked.reason, item: automation };
    }
    if (isTest) {
      const target = testTo;
      const results = [];
      for (const m of sent.slice(0, 1)) {
        results.push(await sendOneMessage(automation, { ...m, to: target, addr: target }, runAt));
      }
      return { ok: true, sentCount: results.filter((r) => r.status === 'sent').length, skippedCount: 0, results };
    }
    // LIVE INCIDENT (2026-11-28), direct instruction - advance nextRunAt
    // FIRST, durably, BEFORE any message is sent - this used to be
    // computed and saved only AFTER the whole send loop finished, so a
    // crash or KV write failure between "every message sent" and "this
    // save lands" left nextRunAt looking exactly as due as it was before
    // the run - the next scheduler tick would see this automation as due
    // again and re-send to every recipient. saveAutomation already
    // throws on a genuine write failure (guardedWrite) - that now
    // propagates here, BEFORE any send, so the run aborts cleanly and
    // this automation is simply retried whole, next tick, never partially
    // run with an unmoved schedule.
    automation.nextRunAt = await computeAutomationNextRun(automation.schedule, new Date(runAt.getTime() + 1000));
    automation.updatedAt = runAt.toISOString();
    await saveAutomation(automation);
    const results = [];
    // TASK 1 (2026-11), direct instruction - "After sending, update":
    // collected ONLY from messages whose send ACTUALLY succeeded - "write
    // only after confirmed success", same discipline workflowService.js's
    // own afterSendRowNumbers follows (and, further back, the one
    // insuranceService.js's markAdditionsSent/writeStatusCells already use
    // for the Health Insurance queue).
    const afterSendRowNumbers = [];
    for (const m of sent) {
      const result = await sendOneMessage(automation, m, runAt);
      results.push(result);
      if (result.status === 'sent' && m.sheetRowNumbers && m.sheetRowNumbers.length) afterSendRowNumbers.push(...m.sheetRowNumbers);
      // Small gap between sends - same "never hammer the gateway/Gmail"
      // principle as whatsappService.js's own send queue.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    const afterSend = automation.plan.sheetOptions && automation.plan.sheetOptions.afterSend;
    if (afterSendRowNumbers.length && afterSend && afterSend.column && liveSheetHeaders) {
      try {
        await writeAfterSendCell(automation.plan, liveSheetHeaders, afterSendRowNumbers, afterSend, runAt);
      } catch (err) {
        await whatsappAssistant.postOwnerNotification('⚠️ Automated task "' + automation.subject + '" sent, but could not update the sheet afterwards: ' + err.message).catch(() => {});
      }
    }
    const sentCount = results.filter((r) => r.status === 'sent').length;
    const skippedCount = skipped.length + results.filter((r) => r.status !== 'sent').length;
    automation.history = [{ runAt: runAt.toISOString(), sentCount, skippedCount, results: results.concat(skipped.map((s) => ({ to: s.who, status: 'skipped', error: s.reason }))) }, ...(automation.history || [])].slice(0, 20);
    automation.lastRun = { at: runAt.toISOString(), sentCount, skippedCount };
    automation.pendingMissedRun = null;
    automation.updatedAt = runAt.toISOString();
    // nextRunAt already advanced and saved BEFORE the send loop above -
    // never recomputed here, which would just be the same value again
    // anyway (same schedule/runAt inputs) but at the cost of implying
    // it's still safe to compute it AFTER sending, which is exactly the
    // ordering this incident fix removes.
    if (!automation.nextRunAt && isOneShotSchedule(automation.schedule)) automation.status = 'completed';
    // "Same as the sheet" tasks: once per REAL change, tell the owner the
    // table's own columns shifted, then adopt the new baseline so the same
    // change never gets reported twice.
    if (automation.plan.source === 'sheet' && automation.plan.sheetUseAllColumns && liveSheetHeaders) {
      const known = new Set(automation.plan.sheetColumns || []);
      const liveSet = new Set(liveSheetHeaders);
      const added = liveSheetHeaders.filter((h) => !known.has(h));
      const removed = (automation.plan.sheetColumns || []).filter((h) => !liveSet.has(h));
      if (added.length || removed.length) {
        const parts = [];
        if (added.length) parts.push('new column' + (added.length > 1 ? 's' : '') + ' ' + added.map((h) => '"' + h + '"').join(', ') + ' added');
        if (removed.length) parts.push('column' + (removed.length > 1 ? 's' : '') + ' ' + removed.map((h) => '"' + h + '"').join(', ') + ' removed');
        await whatsappAssistant.postOwnerNotification('ℹ️ Tab "' + automation.plan.sheetTab + '" (task "' + automation.subject + '"): ' + parts.join('; ') + ' - the table now follows the sheet.').catch(() => {});
        automation.plan.sheetColumns = liveSheetHeaders;
      }
    }
    await saveAutomation(automation);
    // PERF FIX (2026-11), direct instruction - the updated item (already
    // in hand, already saved) rides along on this same response so the
    // "Run now" button's own success handler can patch just its one card
    // in place instead of re-fetching the whole list for a one-row change.
    return { ok: true, sentCount, skippedCount, results, item: automation };
  } finally {
    await releaseRunLock(id);
  }
}

// Called from whatsappPollScheduler.js's existing autosendInterval tick -
// not a new scheduler. For every active task whose nextRunAt is due:
// - due within the last 30 minutes -> runs it normally, for real.
// - due MORE than 30 minutes ago (a missed run - the server was down,
//   redeployed, etc.) -> direct correction: the task stays 'active' and is
//   NOT auto-sent; `pendingMissedRun` is set so the owner can Send/Skip it
//   explicitly, an alert fires once, and nextRunAt is advanced to its next
//   normal occurrence regardless of that decision - a stuck missed-run
//   prompt can never block the following scheduled run.
// 'pending_approval' tasks are never touched here at all - only the
// explicit "Approve first run" route flips them to 'active', and even
// then no send happens until nextRunAt naturally arrives.
async function runDueAutomations(now = new Date()) {
  const all = await listRawAutomations();
  let ran = 0, missed = 0;
  for (const a of all) {
    if (a.status !== 'active' || !a.nextRunAt) continue;
    const dueMs = now.getTime() - new Date(a.nextRunAt).getTime();
    if (dueMs < 0) continue;
    if (dueMs > MISSED_RUN_THRESHOLD_MS) {
      if (a.pendingMissedRun && a.pendingMissedRun.scheduledFor === a.nextRunAt) continue; // already flagged, waiting on the owner
      a.pendingMissedRun = { scheduledFor: a.nextRunAt, discoveredAt: now.toISOString() };
      a.nextRunAt = await computeAutomationNextRun(a.schedule, new Date(now.getTime() + 1000));
      a.updatedAt = now.toISOString();
      await saveAutomation(a);
      await whatsappAssistant.postOwnerNotification('⚠️ Automated task "' + a.subject + '" missed its scheduled run (' + new Date(a.pendingMissedRun.scheduledFor).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' }) + ') - open Automated Tasks to Send or Skip it.').catch(() => {});
      missed++;
      continue;
    }
    await runAutomation(a.id, {}, now);
    ran++;
  }
  return { ran, missed };
}
async function resolveMissedRun(id, action, now = new Date()) {
  const automation = await getAutomation(id);
  if (!automation || !automation.pendingMissedRun) return { ok: false, error: 'No missed run pending.' };
  if (action === 'send') {
    const result = await runAutomation(id, {}, now);
    return result;
  }
  automation.history = [{ runAt: automation.pendingMissedRun.scheduledFor, sentCount: 0, skippedCount: 0, results: [], note: 'Missed run skipped by owner' }, ...(automation.history || [])].slice(0, 20);
  automation.pendingMissedRun = null;
  automation.updatedAt = now.toISOString();
  if (!automation.nextRunAt && isOneShotSchedule(automation.schedule)) automation.status = 'completed';
  await saveAutomation(automation);
  // PERF FIX (2026-11), direct instruction - same reasoning as runAutomation's
  // own `item` addition above, for the missed-run "Skip" path.
  return { ok: true, skipped: true, item: automation };
}

// ---------------- Plan extraction (mirrors reminderService.js's own
// parseReminderCommand EXACTLY: raw fetch to the Messages API,
// tool_choice:'auto' with one tool offered since CLAUDE_MODEL_MAIN rejects
// a truly forced choice, MAIN tier). The model only extracts RAW
// intent/strings - which real department/person this resolves to is
// validated in code afterward against the real directory, and no
// date/time arithmetic is ever trusted to the model (dayOfMonth/timeRaw
// are resolved the same way resolveReminderDateTime resolves reminders). ----------------
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_ANTHROPIC_VERSION = '2023-06-01';
const MODEL = process.env.CLAUDE_MODEL_MAIN;

function automationPlanTool(departmentNames, sheetContext) {
  const sheetHint = sheetContext && sheetContext.tabs && sheetContext.tabs.length
    ? ' A Google Sheet is currently loaded ("' + (sheetContext.fileName || 'the sheet') + '") with these tabs and their real columns: ' +
      sheetContext.tabs.map((t) => '"' + t.title + '" (' + (t.headers || []).join(', ') + ')').join('; ') + '. When the ask clearly refers to this sheet or one of its tabs, use source="sheet".'
    : '';
  return {
    type: 'function',
    function: {
      name: 'automation_plan',
      description: 'Read an HR manager\'s description of a recurring automated task and extract its structured intent. Never invent a department, person, column name, tab name or data field that isn\'t given in context - if genuinely unclear or unsupported, list it in `unclear` instead of guessing.' + sheetHint,
      parameters: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: ['master', 'confirmations', 'birthdays', 'exits', 'sheet', 'none'], description: '"confirmations" for probation/confirmation-due mentions, "birthdays" for birthday/jonmodin mentions, "exits" for exit/resignation mentions, "master" for "all employees", "sheet" if they mention a Google Sheet/spreadsheet/tab/loaded list (see the loaded sheet above, if any), "none" for a fixed reminder with no employee data involved (e.g. a recurring notice to specific named people only).' },
          sheetTabHint: { type: 'string', description: 'Only when source=sheet and more than one tab is loaded - which tab they mean, as named or clearly implied (e.g. "Addition sheet" -> "Addition"). Matched spelling-tolerantly against the real tab names afterward - never invented.' },
          sheetFilterHints: {
            type: 'array',
            items: { type: 'object', properties: { columnHint: { type: 'string' }, op: { type: 'string', enum: ['is', 'isnot', 'contains', 'empty', 'notempty'] }, val: { type: 'string' } }, required: ['columnHint', 'op'] },
            description: 'Only for source=sheet, only if a filter on the sheet\'s own data was explicitly asked for (e.g. "only Status Pending ones" -> {columnHint:"Status", op:"is", val:"Pending"}). Omit entirely when nothing was said - the sheet\'s whole list is used by default, never a guessed filter.'
          },
          when: { type: 'string', enum: ['inMonth', 'inNextMonth', 'inPrevMonth', 'nextN', 'today', 'specificMonth'], description: 'Period relative to the run date. Defaults to inMonth (this month). "next month"/"shamne mash" -> inNextMonth. "previous/last month" -> inPrevMonth. "next N days" -> nextN. "today"/"ajke" -> today. A named month regardless of year (e.g. "every March") -> specificMonth.' },
          nextNDays: { type: 'number', description: 'Only when when=nextN - how many days ahead.' },
          specificMonth: { type: 'string', description: 'Only when when=specificMonth - the month name or number (1-12) mentioned.' },
          department: { type: 'string', description: 'Only if a SPECIFIC department was named AND it matches one of these real department names exactly: ' + departmentNames.join(', ') + '. Omit otherwise - never invent or guess-match a close department name.' },
          rec: { type: 'string', enum: ['column', 'selected'], description: '"column" when each matching row should go to a ROLE (their HOD/Reporting Manager/themself), "selected" when specific named people should receive it.' },
          recCol: { type: 'string', enum: ['reportingDoer', 'reportingManager', 'self'], description: 'Only when rec=column. "reportingDoer" for "HOD"/"Reporting DOER" mentions, "reportingManager" for "Reporting Manager" mentions, "self" for "the employee themself"/"wish them"/"tader ke".' },
          peopleNames: { type: 'array', items: { type: 'string' }, description: 'Only when rec=selected - the exact name(s) or raw email address(es) mentioned, as given (not expanded/guessed). A name is validated against the real directory afterward; anything that already looks like an email address is used as-is.' },
          group: { type: 'string', enum: ['each', 'list'], description: '"each" for one separate message per row (default when rec=column), "list" for one combined message (default when rec=selected).' },
          mediator: { type: 'string', enum: ['mail', 'wa'], description: 'Defaults to mail unless WhatsApp is explicitly mentioned.' },
          dayOfMonth: { type: 'number', description: 'The day-of-month mentioned (e.g. "1 tarikh" -> 1), 1-31, when exactly ONE specific day is named for repeat="monthly" or "custom"+customUnit="months". Omit if not stated (defaults to the 1st) or if monthDays/lastDayOfMonth applies instead - never set together with either of those.' },
          monthDays: { type: 'array', items: { type: 'number' }, description: 'ONLY for repeat="monthly" or "custom"+customUnit="months", when MORE THAN ONE specific day of the month is named (e.g. "mashe duibar 1 ar 15 tarikh" - twice a month, the 1st and 15th -> [1, 15]). Omit entirely when only one day (use dayOfMonth) or no day at all was named.' },
          lastDayOfMonth: { type: 'boolean', description: 'ONLY for repeat="monthly" or "custom"+customUnit="months" - true when the ask explicitly means the LAST day of the month ("mash er sesh din", "last day of the month", "last working day of the month" - this app has no holiday/weekend calendar, so "last working day" is approximated as the plain calendar last day). Omit dayOfMonth/monthDays when this is true.' },
          timeRaw: { type: 'string', description: 'HH:MM in 24-hour time (e.g. "10 tay"/"10 AM" -> "10:00"). Omit entirely if not stated (defaults to 10:00).' },
          repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly', 'yearly', 'custom'], description: 'Defaults to "monthly" unless stated otherwise. "once" for a single one-time run ("ekbar"/"only once"/"15 tarikh-e ekbar" - a specific date with no recurrence implied). "daily" for "every day"/"roj". "weekly" for a specific weekday or weekdays repeating every single week ("proti Monday"/"proti shomobar"/"shoptaher prothom din" - the first day of the week, Sunday by the common South Asian convention/"every Mon and Thu") - also set weekdayHints. "yearly" for "every year". "custom" for any other explicit interval ("every N days/weeks/months", e.g. "proti 15 din"; "ek din por por"/"every other day" -> every day-based unit 2; "every alternate <weekday>" -> every weeks-unit 2 + that weekday in weekdayHints) - also set customEvery/customUnit (and weekdayHints too if customUnit is "weeks" AND specific weekday(s) were named).' },
          weekdayHints: { type: 'array', items: { type: 'string', enum: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] }, description: 'Required when repeat is "weekly" - one or more weekdays named (e.g. "proti shomobar" -> ["monday"], "every Mon and Thu" -> ["monday","thursday"], "shoptaher prothom din" -> ["sunday"]). Only set for repeat="custom" when customUnit is "weeks" AND specific weekday(s) were ALSO named (e.g. "every 2 weeks on Monday", "every alternate Saturday" -> every=2 + ["saturday"]) - omit for a plain "every N weeks" with no weekday named. Never set for any other repeat value.' },
          customEvery: { type: 'number', description: 'Required when repeat is "custom" - the N in "every N days/weeks/months" (e.g. "proti 15 din" -> 15, "ek din por por"/"every other day" -> 2 with customUnit="days", "every alternate Saturday" -> 2 with customUnit="weeks"). Omit otherwise.' },
          customUnit: { type: 'string', enum: ['days', 'weeks', 'months'], description: 'Required when repeat is "custom" - the unit customEvery refers to, exactly as implied by the ask (din/days -> "days", saptaho/week -> "weeks", mash/month -> "months"). Omit otherwise.' },
          startDateRaw: { type: 'string', description: 'ONLY for repeat="daily"/"weekly"/"custom" with customUnit "days" or "weeks" - set ONLY when an explicit START date was named for when the recurrence should begin (e.g. "10 November theke proti shomobar" - starting 10 November, every Monday). "today", "tomorrow", or an exact "YYYY-MM-DD" transcribed from what was literally said - NEVER compute a relative date like "next Monday" yourself. Omit entirely when no explicit start was mentioned (defaults to starting today).' },
          unsupportedScheduleNote: { type: 'string', description: 'ONLY when the schedule described genuinely cannot be represented by any of the fields above (e.g. "the 3rd Monday of every month", "every quarter on the 2nd Friday") - a short, specific note naming what was asked AND the closest option this app actually supports (e.g. "a plain weekly repeat on Monday, or a specific day of the month"). Never silently guess a close-but-wrong schedule or drop the request - always say so here instead, and leave every other schedule field unset.' },
          wantsPdf: { type: 'boolean', description: 'true only if a PDF/attachment was explicitly mentioned.' },
          wantsTable: { type: 'boolean', description: 'true if a list/table of records should be included in the message (e.g. "birthday list", "DOB column", "share a table") - look for a named column or the word list/table.' },
          tableColumnHints: { type: 'array', items: { type: 'string' }, description: 'Only when wantsTable - the column name(s) mentioned or clearly implied (e.g. "DOB", "department", "name"), exactly as given. Validated against the real column set afterward - never invented.' },
          sortColumnHint: { type: 'string', description: 'Only if sorting/ordering was explicitly mentioned (e.g. "sorted", "A-Z", "ascending") - the column to sort by, as given.' },
          sortDirection: { type: 'string', enum: ['asc', 'desc'], description: 'Only if sortColumnHint is set. "A-Z"/"ascending"/"1 to 31" -> asc (default). "Z-A"/"descending" -> desc.' },
          columnDateFormats: {
            type: 'array',
            items: { type: 'object', properties: { columnHint: { type: 'string' }, format: { type: 'string', enum: ['DD Mon', 'DD-MM-YYYY', 'DD Month YYYY', 'DD-MM-ReportedYear'] } }, required: ['columnHint', 'format'] },
            description: 'Only if a specific display was requested for a date column - "no year mentioned"/"only day and month" -> DD Mon; a literal day-month-year numeric format -> DD-MM-YYYY; the full month name with year -> DD Month YYYY; for an annual date (like DOB) shown as if it fell in THIS RUN\'S own reported period (e.g. "year shown as 2026"/"as if this year"/a worked example like "24-07-1998 ke 24-07-2026 dekhabe") -> DD-MM-ReportedYear, never a literal year the model picks itself.'
          },
          subjectHint: { type: 'string', description: 'A short mail-subject-style phrase for what this task is about, in English.' },
          // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
          // emails"/"Working day" parity port, descriptions copied nearly
          // verbatim from workflowService.js's own identically-named fields
          // so the two features understand these concepts the same way.
          skipToNextWorkingDay: { type: 'boolean', description: 'true only when the ask explicitly says the schedule itself should move to the next working day whenever it would otherwise fall on a Sunday/holiday (e.g. "Sunday hole porer working day e cholbe", "if it lands on a holiday, run the next working day instead"). Omit/false otherwise - never assumed.' },
          outsideEmailsRaw: { type: 'array', items: { type: 'string' }, description: 'Only when rec=selected - any literal outside/external email address(es) explicitly named to also receive the message (e.g. a vendor\'s/insurer\'s own email), exactly as given. Omit entirely when none is mentioned - never invent one.' },
          sheetOnlyWhereColumnHint: { type: 'string', description: 'Only for source=sheet - a simple row filter naming or clearly implying ONE existing loaded column that must equal one value, applied on top of any other filter already described (e.g. "only pending rows" when a real "Status" column is loaded -> "Status"). Matched against the real loaded columns afterward - omit entirely when no such column genuinely exists among them, never guess one that isn\'t there.' },
          sheetOnlyWhereValue: { type: 'string', description: 'Required when sheetOnlyWhereColumnHint is set - the value that column must equal, exactly as stated (e.g. "Pending").' },
          sheetAfterSendColumnHint: { type: 'string', description: 'Only for source=sheet - when the ask says to update/mark ONE existing loaded column AFTER successfully sending (e.g. "mark them Sent after", "pathanor por Status ta Sent kore debe" -> "Status"). Matched against the real loaded columns afterward - omit entirely when no such column genuinely exists among them, never guess one that isn\'t there.' },
          sheetAfterSendValue: { type: 'string', description: 'Required when sheetAfterSendColumnHint is set - the value to write, exactly as stated (e.g. "Sent").' },
          sheetAfterSendAlsoWriteDate: { type: 'boolean', description: 'Only when sheetAfterSendColumnHint is set - true only if the ask also explicitly says to write today\'s date (e.g. into a "Sent On" column). Omit/false otherwise.' },
          unclear: { type: 'array', items: { type: 'string' }, description: 'Short, specific descriptions of anything genuinely required but not stated or not resolvable from real data (e.g. "which people or data this is about", "who should receive it", "a department name that doesn\'t match any real department", "a column named X that doesn\'t exist in the data"). Empty array if everything needed is resolved.' }
        },
        required: ['unclear']
      }
    }
  };
}
async function parseAutomationAsk(text, sheetContext) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || !MODEL) return { unclear: ['SUBH\'s language model is not configured on this server'] };
  const { departmentNames } = await employeeService.getEmployeeData();
  const deptList = Array.from(departmentNames.values());
  const toolDef = automationPlanTool(deptList, sheetContext).function;
  const resp = await fetch(CLAUDE_API_URL, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': CLAUDE_ANTHROPIC_VERSION, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 1024,
      // PERF/COST FIX (2026-11), direct instruction - prompt caching, the
      // one lever of the 3 found with zero accuracy risk: this tool
      // definition is ~90% of the whole request and identical call-to-call
      // whenever the department list and loaded sheet haven't changed
      // (the common case - re-asking/refining within the same editing
      // session). cache_control here marks "cache everything up through
      // this tool" - a cache hit on a later call bills its cached
      // portion at 0.1x normal input price instead of 1x (aiUsageLog.js's
      // own estimateCostUsd already prices cacheReadTokens/cacheWriteTokens
      // this way - built for exactly this, never wired up until now).
      // Output/accuracy are completely unaffected - caching only changes
      // how input tokens are billed and fetched, never what the model
      // sees or returns.
      tools: [{ name: toolDef.name, description: toolDef.description, input_schema: toolDef.parameters, cache_control: { type: 'ephemeral' } }],
      tool_choice: { type: 'auto' },
      system: [{ type: 'text', text: 'Parse an HR manager\'s description of a recurring automated HR task (mail/WhatsApp to HODs, confirmations, birthdays, a custom Google Sheet, etc). The built-in data sources are: Employee Master (all employees), Probation Confirmations, Birthdays, Exits (currently inactive employees), or no data at all (a fixed message) - plus any Google Sheet named in the tool description above, if one is loaded. Banglish/Hinglish/English are all expected. Pay close attention to: the period meant relative to the run date (this/next/previous month, next N days, the exact run day, or a fixed month regardless of year); whether a list/table of records with specific columns is wanted (for a sheet, "the same list"/no mention at all means ALL of its columns, in the sheet\'s own order); any requested filter or sort order; and any requested display format for a date column (e.g. no year shown). Never guess a column, tab or person that isn\'t given - list it in unclear instead.', cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: text }]
    })
  });
  if (!resp.ok) throw new Error('automation_plan parse API error ' + resp.status);
  const data = await resp.json();
  aiUsageLog.recordUsage({
    feature: 'workflow/task', model: MODEL,
    inputTokens: data.usage && data.usage.input_tokens, outputTokens: data.usage && data.usage.output_tokens,
    cacheWriteTokens: data.usage && data.usage.cache_creation_input_tokens, cacheReadTokens: data.usage && data.usage.cache_read_input_tokens,
    isTest: Boolean(process.env.AI_USAGE_IS_TEST)
  }).catch(() => {});
  const block = (data.content || []).find((b) => b && b.type === 'tool_use');
  return block ? block.input : { unclear: ['Could not understand that - please try rephrasing'] };
}

// Resolves a free-text column hint (as extracted by the model) against the
// real, available column list for this source - whole-word/substring match
// only, NEVER a guess at a close-but-different column. Returns the real
// column name or null.
function resolveColumnName(hint, availableCols) {
  const h = String(hint || '').trim().toLowerCase();
  if (!h) return null;
  const direct = availableCols.find((c) => c.toLowerCase() === h);
  if (direct) return direct;
  const synonyms = {
    name: 'Employee_Name', employeename: 'Employee_Name', dob: 'DOB', birthday: 'DOB', birthdate: 'DOB',
    department: 'Department', dept: 'Department', designation: 'Designation', doj: 'DOJ', joiningdate: 'DOJ',
    email: 'Official Email', officialemail: 'Official Email', phone: 'Contact No', contact: 'Contact No',
    confirmationdate: 'Confirmation Date', tenure: 'Tenure', status: 'Status', location: 'Location', company: 'Company',
    // Live bug fix (2026-10-30), direct instruction: "Emp ID"/"Employee
    // Code"/"Emp Code"/"Employee Id"/"Employee Number" are all the SAME
    // field under a different name, not spelling variants - never
    // reliably bridged by the partial/substring check below alone.
    empid: 'Employee_No', employeeid: 'Employee_No', empno: 'Employee_No', employeeno: 'Employee_No',
    empcode: 'Employee_No', employeecode: 'Employee_No', employeenumber: 'Employee_No'
  };
  const syn = synonyms[h.replace(/[^a-z]/g, '')];
  if (syn && availableCols.includes(syn)) return syn;
  const partial = availableCols.find((c) => c.toLowerCase().includes(h) || h.includes(c.toLowerCase()));
  return partial || null;
}

// Turns a raw parsed intent (above) into a full, concrete draft plan -
// resolving peopleNames/department/columns against the REAL directory and
// data (never trusting the model's own spelling), same "code does the real
// lookup, the model only points at it" split reminderService.js's own
// resolveReminderDateTime follows. Mirrors the sample's own applyPlan().
async function draftPlanFromParsed(parsed, now, sheetContext) {
  if (parsed.unclear && parsed.unclear.length) return { ok: false, unclear: parsed.unclear };
  const { employees, departmentNames } = await employeeService.getEmployeeData();
  const source = parsed.source || 'master';
  const isSheet = source === 'sheet';
  const unclear = [];

  // Which tab (sheet source only) - everything else about sheet columns
  // depends on knowing this first. Never guesses: no sheet loaded, or an
  // unresolved/ambiguous tab name, always goes to `unclear` naming the
  // real tabs to choose from.
  let sheetTab = null, sheetHeaders = [];
  if (isSheet) {
    const tabs = (sheetContext && sheetContext.tabs) || [];
    if (!tabs.length) {
      unclear.push('which Google Sheet to use - load one with the Load button above first');
    } else if (tabs.length === 1) {
      sheetTab = tabs[0].title; sheetHeaders = tabs[0].headers || [];
    } else if (parsed.sheetTabHint) {
      const match = resolveFuzzyOneOf(parsed.sheetTabHint, tabs.map((t) => t.title));
      if (match) { sheetTab = match; sheetHeaders = (tabs.find((t) => t.title === match) || {}).headers || []; }
      else unclear.push('which tab you mean ("' + parsed.sheetTabHint + '" doesn\'t match any tab - choose from: ' + tabs.map((t) => t.title).join(', ') + ')');
    } else {
      unclear.push('which tab you mean (choose from: ' + tabs.map((t) => t.title).join(', ') + ')');
    }
    if (sheetTab && !sheetHeaders.length) unclear.push('tab "' + sheetTab + '" has no columns to work with (empty header row)');
  }
  const availableCols = isSheet ? sheetHeaders : EMP_COLUMNS;
  function resolveAnyColumn(hint) { return isSheet ? resolveFuzzyOneOf(hint, availableCols) : resolveColumnName(hint, availableCols); }

  const conds = [];
  const dateCol = { confirmations: 'Confirmation Date', birthdays: 'DOB' }[source];
  if (dateCol) {
    if (parsed.when === 'nextN') conds.push({ col: dateCol, op: 'nextN', val: parsed.nextNDays || 7 });
    else if (parsed.when === 'today') conds.push({ col: dateCol, op: 'today' });
    else if (parsed.when === 'inNextMonth') conds.push({ col: dateCol, op: 'inNextMonth' });
    else if (parsed.when === 'inPrevMonth') conds.push({ col: dateCol, op: 'inPrevMonth' });
    else if (parsed.when === 'specificMonth') {
      const mn = monthNumberFromVal(parsed.specificMonth);
      if (mn) conds.push({ col: dateCol, op: 'inSpecificMonth', val: mn });
      else unclear.push('which month you mean ("' + parsed.specificMonth + '" isn\'t a month I recognise)');
    } else conds.push({ col: dateCol, op: 'inMonth' });
  }
  if (source === 'confirmations') conds.push({ col: 'Employment Type', op: 'is', val: 'Probation' });
  if (source === 'birthdays' || source === 'master') conds.push({ col: 'Status', op: 'isnot', val: 'INACTIVE' });
  if (source === 'exits') conds.push({ col: 'Status', op: 'is', val: 'INACTIVE' });
  if (parsed.department) {
    const match = Array.from(departmentNames.values()).find((d) => d.toLowerCase() === String(parsed.department).toLowerCase());
    if (match) conds.push({ col: 'Department', op: 'is', val: match });
  }
  // Sheet filters - generic column/operator/value conditions on the
  // sheet's own data (e.g. "only Status Pending ones"). Never a default
  // filter when nothing was asked - the whole list is used instead.
  if (isSheet && sheetTab && parsed.sheetFilterHints && parsed.sheetFilterHints.length) {
    for (const f of parsed.sheetFilterHints) {
      const col = resolveAnyColumn(f.columnHint);
      if (col) conds.push({ col, op: f.op, val: f.val });
      else unclear.push('a column named "' + f.columnHint + '" to filter by (not found in tab "' + sheetTab + '")');
    }
  }
  // TASK 1 (2026-11), direct instruction - "Sheet options" (onlyWhere/
  // afterSend), parity port of workflowService.js's own resolution
  // (workflowService.js:1687-1690) - same resolveAnyColumn column lookup
  // every other sheet-column hint on this page already uses. A hint that
  // doesn't match any real column is simply left unresolved (omitted,
  // never pushed to `unclear`) - this whole feature is additive/optional,
  // so a miss here must never block an otherwise-good plan (same posture
  // workflowService.js's own identical comment documents).
  let onlyWhere = null, afterSend = null;
  if (isSheet && sheetTab) {
    const onlyWhereCol = parsed.sheetOnlyWhereColumnHint ? resolveAnyColumn(parsed.sheetOnlyWhereColumnHint) : null;
    const afterSendCol = parsed.sheetAfterSendColumnHint ? resolveAnyColumn(parsed.sheetAfterSendColumnHint) : null;
    onlyWhere = onlyWhereCol ? { column: onlyWhereCol, value: String(parsed.sheetOnlyWhereValue || '').trim() } : null;
    afterSend = afterSendCol ? { column: afterSendCol, value: String(parsed.sheetAfterSendValue || '').trim(), alsoWriteDate: Boolean(parsed.sheetAfterSendAlsoWriteDate) } : null;
  }
  let rec = parsed.rec || null, recCol = parsed.recCol || null, selectedEmployeeIds = [], selectedRawEmails = [];
  const unresolvedPeople = [];
  const ambiguousPeople = [];
  const EMAIL_RE = /^\S+@\S+\.\S+$/;
  if (parsed.peopleNames && parsed.peopleNames.length) {
    for (const nm of parsed.peopleNames) {
      if (EMAIL_RE.test(String(nm || '').trim())) { selectedRawEmails.push(String(nm).trim()); continue; }
      // Same whole-word name resolution tools.js's own resolveEmployeeByName
      // uses for every other Claude-facing name lookup in this app - the
      // model often extracts a shortened form ("Hema" for "Hema HOD"), so
      // an exact full-name match is too strict and would wrongly call a
      // real, unambiguous person "not found". Still never guesses: 0
      // matches or 2+ matches both go to `unclear` instead of picking one.
      // Falls back to the SAME typo-tolerant fuzzy match employeeService's
      // own fuzzyMatchEmployeesByName is documented for - ONLY once the
      // whole-word match finds nothing - so a genuine spelling variant
      // ("khusboo" for "Khushboo") still resolves without ever loosening
      // the exact-match case above.
      let pool = employees.filter((e) => employeeService.matchesWholeWordName(e.name, nm));
      if (!pool.length) pool = employeeService.fuzzyMatchEmployeesByName(employees, nm);
      const active = pool.filter((e) => e.status === 'ACTIVE');
      const matches = active.length ? active : pool;
      if (matches.length === 1) selectedEmployeeIds.push(matches[0].employeeId);
      else if (matches.length === 0) unresolvedPeople.push(nm);
      else ambiguousPeople.push({ name: nm, candidates: matches.map((e) => e.name).join(', ') });
    }
    if ((selectedEmployeeIds.length || selectedRawEmails.length) && !rec) rec = 'selected';
  }
  unclear.push(
    ...unresolvedPeople.map((n) => 'a person named "' + n + '" (not found in the directory)'),
    ...ambiguousPeople.map((a) => 'which "' + a.name + '" you mean (' + a.candidates + ')')
  );
  if (!rec) unclear.push('who should receive it (their HOD/Reporting Manager/themself, or named people)');
  // TASK 1 (2026-11), direct instruction - "Outside emails", parity port
  // of workflowService.js's own outsideEmailsRaw resolution
  // (workflowService.js:1673) - only when rec=selected, same gating as
  // selectedRawEmails above.
  const outsideEmails = rec === 'selected' ? (parsed.outsideEmailsRaw || []).map((e) => String(e || '').trim()).filter((e) => EMAIL_RE.test(e)) : [];

  // Table columns. A sheet automation shares its data by definition, so it
  // defaults to a table of ALL of the chosen tab's own columns, in the
  // sheet's own order ("same heads r format a") - naming specific columns
  // narrows it to only those, in the order named. Employee sources keep
  // their own existing "wantsTable + named columns" behavior unchanged.
  let table = ['confirmations', 'master'].includes(source);
  let tableColumns = ['Employee_No', 'Employee_Name', 'Designation', 'Department'];
  let sheetUseAllColumns = false;
  if (isSheet && sheetTab) {
    table = true;
    if (parsed.tableColumnHints && parsed.tableColumnHints.length) {
      const resolved = [];
      for (const hint of parsed.tableColumnHints) {
        const col = resolveAnyColumn(hint);
        if (col) resolved.push(col); else unclear.push('a column named "' + hint + '" (not found in tab "' + sheetTab + '")');
      }
      if (resolved.length) { tableColumns = resolved; sheetUseAllColumns = false; }
    } else {
      tableColumns = sheetHeaders.slice();
      sheetUseAllColumns = true;
    }
  } else if (parsed.wantsTable) {
    if (parsed.tableColumnHints && parsed.tableColumnHints.length) {
      const resolved = [];
      for (const hint of parsed.tableColumnHints) {
        const col = resolveAnyColumn(hint);
        if (col) resolved.push(col); else unclear.push('a column named "' + hint + '" (not found in the data)');
      }
      if (resolved.length) { table = true; tableColumns = resolved; }
    } else {
      table = true;
    }
  }

  // Sorting - resolved against the full real column set (a sort column
  // doesn't have to be one of the displayed table columns). dayOfMonth
  // mode is derived automatically for the DOB column (a birthday list
  // sorts 1->31 regardless of birth year) rather than trusted to the
  // model, which is right about WHAT to sort by far more reliably than
  // this particular nuance of HOW.
  let sort = null;
  if (parsed.sortColumnHint && (!isSheet || sheetTab)) {
    const col = resolveAnyColumn(parsed.sortColumnHint);
    if (col) sort = { col, dir: parsed.sortDirection === 'desc' ? 'desc' : 'asc', mode: col === 'DOB' ? 'dayOfMonth' : 'full' };
    else unclear.push('a column named "' + parsed.sortColumnHint + '" to sort by (not found in the data)');
  }

  // Per-column date display format - only applied to a column that both
  // resolves AND is actually a date column; otherwise silently ignored
  // (a cosmetic nicety, not worth failing the whole plan over).
  let columnFormats = null;
  if (parsed.columnDateFormats && parsed.columnDateFormats.length && (!isSheet || sheetTab)) {
    const dateColsForSource = isSheet ? sheetDateColumns(availableCols) : EMP_DATE_COLUMNS;
    for (const { columnHint, format } of parsed.columnDateFormats) {
      const col = resolveAnyColumn(columnHint);
      if (col && dateColsForSource.has(col) && DATE_FORMATS[format]) { columnFormats = columnFormats || {}; columnFormats[col] = format; }
    }
  }

  // Task 12 (2026-11) - "AI understands, code speaks" for schedules too:
  // the model flags a genuinely unrepresentable pattern here (e.g. "the
  // 3rd Monday of every month") with its own suggestion for the closest
  // supported option, rather than this app ever guessing a close-but-
  // wrong schedule or silently dropping the request. Checked first, and
  // alone, so it is never muddied by a secondary "which day" unclear item
  // below for the same ask.
  if (parsed.unsupportedScheduleNote) unclear.push(String(parsed.unsupportedScheduleNote));

  // Task 11 (2026-11) - repeat now has 6 top-level values (the old
  // "none"/"daily" model-facing values are gone - "once" and "daily" are
  // each first-class now, never remapped into "custom" the way "daily"
  // used to be). weekdayHints/customEvery/customUnit are only consulted
  // for the repeat values that actually use them.
  const repeat = ['once', 'daily', 'weekly', 'monthly', 'yearly', 'custom'].includes(parsed.repeat) ? parsed.repeat : 'monthly';
  let every, unit, weekdays;
  if (repeat === 'custom') {
    unit = ['days', 'weeks', 'months'].includes(parsed.customUnit) ? parsed.customUnit : null;
    every = Number(parsed.customEvery) > 0 ? Math.round(Number(parsed.customEvery)) : null;
    if (!unit || !every) unclear.push('how often the custom repeat should run (every how many days/weeks/months)');
  }
  if (repeat === 'weekly' || (repeat === 'custom' && unit === 'weeks')) {
    const resolved = (parsed.weekdayHints || []).filter((w) => WEEKDAY_NAMES.includes(w));
    if (resolved.length) weekdays = resolved;
    else if (repeat === 'weekly') unclear.push('which day(s) of the week to repeat on');
    // custom+weeks with no weekday named is valid on its own (falls back
    // to "every N weeks on the same weekday as the first run" - see
    // computeNextRun) - only "weekly" itself REQUIRES at least one.
  }
  // Task 12 (2026-11) - month-based repeats can now also name MULTIPLE
  // specific days ("mashe duibar 1 ar 15 tarikh" -> monthDays [1, 15]) or
  // the month's own last day ("mash er sesh din") - resolved in code
  // (validated against the real 1-31 range / computeNextRun's own
  // lastDayOfMonth helper), never trusted to the model's own date
  // arithmetic. lastDayOfMonth wins over monthDays over the plain
  // dayOfMonth when more than one is somehow set at once.
  const isMonthBasedRepeat = repeat === 'once' || repeat === 'monthly' || repeat === 'yearly' || (repeat === 'custom' && unit === 'months');
  let lastDayOfMonthFlag = false, monthDays = null;
  if (isMonthBasedRepeat && repeat !== 'once') {
    lastDayOfMonthFlag = Boolean(parsed.lastDayOfMonth);
    if (!lastDayOfMonthFlag && Array.isArray(parsed.monthDays) && parsed.monthDays.length) {
      const validDays = parsed.monthDays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
      if (validDays.length) monthDays = Array.from(new Set(validDays)).sort((a, b) => a - b);
    }
  }
  // Task 12 (2026-11) - an explicit START date for a day-based repeat
  // ("10 November theke proti shomobar" - starting 10 Nov, every Monday).
  // The model only ever transcribes "today"/"tomorrow"/an exact
  // "YYYY-MM-DD" (same posture as reminderService.js's own dateRaw) -
  // never asked to compute a relative date itself; an unparseable value
  // is a specific, named unclear item, never silently ignored.
  let explicitStart = null;
  if (!isMonthBasedRepeat && parsed.startDateRaw) {
    const raw = String(parsed.startDateRaw).trim().toLowerCase();
    const nowIstForStart = istParts(now);
    if (raw === 'today') explicitStart = { year: nowIstForStart.year, month0: nowIstForStart.month - 1, day: nowIstForStart.day };
    else if (raw === 'tomorrow') { const t = addDaysToUtcDateParts(nowIstForStart.year, nowIstForStart.month - 1, nowIstForStart.day, 1); explicitStart = { year: t.y, month0: t.m, day: t.d }; }
    else {
      const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) explicitStart = { year: Number(m[1]), month0: Number(m[2]) - 1, day: Number(m[3]) };
      else unclear.push('the exact start date for this repeat (could not understand "' + parsed.startDateRaw + '")');
    }
  }
  if (unclear.length) return { ok: false, unclear };
  const group = parsed.group || (rec === 'selected' ? 'list' : 'each');
  const mediator = parsed.mediator === 'wa' ? 'wa' : 'mail';
  const day = Math.min(31, Math.max(1, Number(parsed.dayOfMonth) || 1));
  const time = /^\d{1,2}:\d{2}$/.test(parsed.timeRaw || '') ? parsed.timeRaw : '10:00';
  const [schH, schMi] = time.split(':').map(Number);
  const nowIst = istParts(now);
  // Month-based repeats (once/monthly/yearly/custom+months) anchor on a
  // DAY-OF-MONTH, resolved here exactly as before: this month's
  // occurrence when it's still at least 5 minutes away, otherwise next
  // month's (Task 9c's own live bug fix - never the model's own guess).
  // lastDayOfMonth/monthDays schedules use the SAME month-advance logic,
  // just comparing against computeNextRun's own actual first candidate
  // for that month instead of a single fixed day. Day-based repeats
  // (daily/weekly/custom+days/custom+weeks) have no day-of-month concept
  // at all - the anchor is simply TODAY (or an explicit startDateRaw,
  // resolved above), and computeNextRun's own forward search finds the
  // real first qualifying instant from there.
  const isMonthBased = isMonthBasedRepeat;
  let scheduleDate;
  if (isMonthBased && (monthDays || lastDayOfMonthFlag)) {
    // 2+ candidate days in the SAME month (monthDays) means picking "the
    // earliest" to test against the 5-minute buffer, the way the plain
    // single-day case below does, is unsafe - an EARLIER day can have
    // already passed while a LATER one this same month is still ahead
    // (the exact "1st and 15th, asked on the 4th" case). Asking
    // computeNextRun itself (seeded with the current IST month) to find
    // the real first occurrence sidesteps that - one source of truth,
    // never a second, approximate implementation of the same search.
    const probe = computeNextRun({ date: new Date(Date.UTC(nowIst.year, nowIst.month - 1, 1)).toISOString().slice(0, 10), time, repeat, every, unit, monthDays, lastDayOfMonth: lastDayOfMonthFlag }, now);
    const probeIst = istParts(new Date(probe));
    scheduleDate = new Date(Date.UTC(probeIst.year, probeIst.month - 1, probeIst.day));
  } else if (isMonthBased) {
    let targetYear = nowIst.year, targetMonth0 = nowIst.month - 1; // 0-based, matches Date.UTC's own convention
    let clampedDay = Math.min(day, lastDayOfMonth(targetYear, targetMonth0));
    let candidateUtc = istWallClockToUtc(targetYear, targetMonth0, clampedDay, schH, schMi);
    if (candidateUtc.getTime() - now.getTime() < 5 * 60 * 1000) {
      const nm = targetMonth0 + 1;
      targetYear += Math.floor(nm / 12);
      targetMonth0 = ((nm % 12) + 12) % 12;
      clampedDay = Math.min(day, lastDayOfMonth(targetYear, targetMonth0));
    }
    scheduleDate = new Date(Date.UTC(targetYear, targetMonth0, clampedDay));
  } else if (explicitStart) {
    scheduleDate = new Date(Date.UTC(explicitStart.year, explicitStart.month0, explicitStart.day));
  } else {
    scheduleDate = new Date(Date.UTC(nowIst.year, nowIst.month - 1, nowIst.day));
  }
  const subjectTemplates = { confirmations: 'Probation Confirmation of {Employee_Name}', birthdays: recCol ? '' : 'Birthday List', master: 'Notice', exits: 'Exits update', sheet: 'Reminder', none: 'Reminder' };
  const bodyTemplates = {
    confirmations: 'Dear Sir/Madam,\n\nKindly confirm the probation confirmation of {Employee_Name}.',
    birthdays: recCol === 'self' ? 'Wishing you a very happy birthday, {Employee_Name}! 🎂' : 'Dear All,\n\nPlease find this month\'s birthday list.',
    master: 'Dear {Employee_Name},\n\n', exits: 'Dear Sir/Madam,\n\nPlease find the current exits list.',
    sheet: 'Dear {Employee_Name},\n\nThis is a reminder.', none: 'Dear Sir/Madam,\n\n' + (parsed.subjectHint || 'Please note.')
  };
  return {
    ok: true,
    plan: Object.assign({
      source,
      sheetUrl: isSheet ? ((sheetContext && sheetContext.sheetUrl) || null) : null,
      sheetId: isSheet ? ((sheetContext && sheetContext.sheetId) || null) : null,
      sheetTab: isSheet ? sheetTab : null,
      sheetColumns: isSheet ? sheetHeaders : null,
      sheetUseAllColumns,
      conds, match: 'all', sort, columnFormats,
      group, rec, recCol: recCol || (source === 'none' ? null : 'reportingDoer'),
      selectedEmployeeIds, selectedRawEmails, cc: null, mediator,
      mailSubject: subjectTemplates[source] || parsed.subjectHint || 'Notice',
      body: bodyTemplates[source] || 'Dear {Employee_Name},\n\n',
      table, tableColumns, tablePlacement: parsed.wantsPdf ? 'pdf' : 'body', attachmentFormat: 'pdf'
    },
    // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
    // emails" parity port. Omitted ENTIRELY (never set to a truthy-but-
    // empty object/array) when nothing resolved - workflowService.js's
    // OWN draftWorkflowPlanFromParsed delegates to this function as its
    // "base" plan and only ever ADDS its own sheetOptions/outsideEmails
    // conditionally on TOP of it (never overwriting with null) - so a
    // truthy-but-empty object here would leak through as if Workflow
    // itself had set it, even when it hadn't (confirmed live:
    // scripts/check-workflow-v2-phase7.js's own "sheetOptions is simply
    // absent" lock broke before this fix).
    (onlyWhere || afterSend) ? { sheetOptions: { onlyWhere, afterSend } } : null,
    outsideEmails.length ? { outsideEmails } : null),
    schedule: { date: scheduleDate.toISOString().slice(0, 10), time, repeat, every, unit, weekdays, monthDays, lastDayOfMonth: lastDayOfMonthFlag || undefined, skipToNextWorkingDay: Boolean(parsed.skipToNextWorkingDay) },
    subject: parsed.subjectHint || { confirmations: 'Confirmation mail to HODs', birthdays: 'Birthday wishes', master: 'Notice to employees', exits: 'Exits update', sheet: (isSheet && sheetTab ? 'Data from ' + sheetTab : 'Reminder'), none: 'Reminder' }[source]
  };
}

module.exports = {
  isAvailable, newAutomation, saveAutomation, getAutomation, listRawAutomations, deleteAutomation,
  SOURCES, EMP_COLUMNS, EMP_PERSON_COLS, sourceDef, sourceKind,
  loadSheetInfo, getSheetLiveHeaders, sheetPlanDependencies, checkSheetDependencies, resolveFuzzyOneOf, resolveColumnName, sheetPersonCols, sheetDateColumns,
  testCond, matchedRows, personContact, contactOk, findEmployeeByName, rowKey, rowName, empRow,
  buildMessages, fillPlaceholders, computeNextRun, ensureNotTooSoon, isOneShotSchedule,
  runAutomation, runDueAutomations, resolveMissedRun,
  parseAutomationAsk, draftPlanFromParsed, automationPlanTool,
  MISSED_RUN_THRESHOLD_MS, WEEKDAY_NAMES,
  // TASK 1 (2026-11), direct instruction - "Sheet options"/"Outside
  // emails"/"Working day" parity port exports (routes + the deterministic
  // test suite need these directly).
  loadSheetRowNumberMap, writeAfterSendCell, colLetter,
  computeAutomationNextRun, ensureAutomationNotTooSoon, advanceNextRunToWorkingDay,
  // PHASE 3 (2026-11, Workflow Automation extension) - additive exports
  // only, never wired into this file's OWN calling behaviour (Automated
  // Tasks keeps using computeNextRun/ensureNotTooSoon exactly as before -
  // these two were already purely-functional, stateless IST date-math
  // helpers; exposing them just lets workflowService.js reuse the SAME
  // IST wall-clock<->UTC conversion for its own "advance to next working
  // day" logic instead of re-deriving the +5:30 offset a second time).
  istWallClockToUtc, istParts
};
