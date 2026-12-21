const { getSheetsReadOnlyClient, hasServiceAccount } = require('./sheetsAuth');
const analytics = require('./workforceAnalytics');
const { logRefreshFailure } = require('./refreshLog');
const cacheBus = require('./cacheBus');

const SHEET_ID = process.env.HR_SHEET_ID || '1I1vJJy5vXDMysBvXkXREImNZORr6ko1OMvPoNo984RI';
const TAB_NAME = 'Employee_Master';
const DATA_START_ROW = 5; // row 1: title, row 2: blank, row 3: column numbers, row 4: headers
const CACHE_TTL_MS = 2 * 60 * 1000;

// 0-based column indexes within Employee_Master, from the real header row (row 4).
const COLS = {
  employeeId: 1,       // New Emp. No.
  name: 2,              // Person Accountable (confirmed = employee name)
  designation: 3,
  department: 4,
  groupD: 5,             // Group - D
  gender: 6,
  location: 7,
  // Task 2 (2026-10-31) LIVE BUG FIX: `company` used to point at column 8,
  // which the real header row (confirmed directly against the sheet) is
  // "Company Location", not "Company" - column 9 is the actual "Company"
  // column, never read before this fix. Every other column index here was
  // already correct against the real headers (only this one was off),
  // and movementTracker.js's own Company Transfers report never reads
  // this field anyway - it logs whatever value the sheet's own onEdit
  // webhook posts to /api/internal/company-check, entirely independent of
  // this mapping, so that report's behavior is unaffected either way.
  companyLocation: 8,
  company: 9,
  reportingDoer: 11,     // Reporting DOER (there are 4 other manager-ish columns in the
                         // sheet - Reporting Manager x2, HOD-1, DEPT HOD - this is the
                         // one actually requested for the dashboard)
  reportingManager: 44,  // sheet column literally named "HOD-1" - shown here under the
                         // "Reporting Manager" heading per user request
  // hodEmpCode (Attendance & Payroll employee-wise HOD redesign, 2026-12,
  // direct instruction, after a live AGE CHECK) - "HOD-1 ID", the sheet's
  // own employee-code companion to "HOD-1"/"DEPT HOD" (both carry the
  // identical NAME, confirmed live - this is the matching CODE). This is
  // a PER-EMPLOYEE field (this employee's own HOD), not a per-department
  // one - confirmed live that 20 of 53 real departments have 2+ distinct
  // HOD-1 ID values among their own active employees, so treating it as
  // "this department's one HOD" would be silently wrong for over a third
  // of real departments. Deliberately NOT reusing reportingManager/
  // reportingDoer above (direct instruction) - those stay exactly as they
  // already are, for their own existing, unrelated callers (HR data
  // queries, dashboards, the AttendX profile "Approver" field).
  hodEmpCode: 47,
  doj: 12,
  tenure: 14,            // sheet computes this itself, taken as-is
  totalExperience: 15,   // Total Yrs. of Exp. - total career experience, distinct from Tenure (time at this company)
  dob: 16,
  uan: 21,
  esiNumber: 23,
  bloodGroup: 25,
  email: 26,             // Email ID- Official
  emailPersonal: 27,
  aadhar: 28,
  pan: 29,
  contactNumber: 30,
  emergencyContactName: 31,
  emergencyContactNumber: 32,
  permanentAddress: 35,
  presentAddress: 36,
  employmentType: 37,
  status: 38
};

const MONTH_ABBR = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

function parseSheetDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/);
  if (!m) return null;
  const [, d, mon, yRaw] = m;
  const monthIndex = MONTH_ABBR[mon.toLowerCase()];
  if (monthIndex === undefined) return null;
  let year = Number(yRaw);
  if (yRaw.length === 2) year = year <= 49 ? 2000 + year : 1900 + year;
  const date = new Date(Date.UTC(year, monthIndex, Number(d)));
  return isNaN(date.getTime()) ? null : date;
}

function cleanValue(value) {
  return String(value == null ? '' : value).trim();
}

// LIVE BUG FIX (2026-11), direct instruction - two values differing only
// by case/spacing/minor punctuation ("THE CURVE" vs "The Curve", "Dept."
// vs "Dept", "Sangam-B" vs "Sangam B") are the SAME real value and must
// never be treated as distinct (merge rows, never ask the sender to
// disambiguate between them). Hyphens fold to a space (a compound word
// stays two words); dots/brackets are dropped entirely (trailing
// punctuation, not a word separator) - matches the user's own examples
// exactly. This is the ONE shared normalize-for-matching helper for
// every people/HR-sheet value comparison in this codebase (see its
// export below and every other file now importing it instead of its own
// ad-hoc comparison).
function normalizeKey(value) {
  return cleanValue(value).toLowerCase().replace(/-/g, ' ').replace(/[.()[\]]/g, '').replace(/\s+/g, ' ').trim();
}

function parseRow(row, index) {
  const employeeId = cleanValue(row[COLS.employeeId]);
  const name = cleanValue(row[COLS.name]);
  if (!employeeId && !name) return null; // skip blank/spacer rows

  const department = cleanValue(row[COLS.department]);
  const location = cleanValue(row[COLS.location]);

  return {
    rowNumber: DATA_START_ROW + index,
    employeeId,
    name,
    designation: cleanValue(row[COLS.designation]),
    designationKey: normalizeKey(cleanValue(row[COLS.designation])),
    department,
    departmentKey: normalizeKey(department),
    groupD: cleanValue(row[COLS.groupD]),
    gender: cleanValue(row[COLS.gender]),
    location,
    locationKey: normalizeKey(location),
    companyLocation: cleanValue(row[COLS.companyLocation]),
    companyLocationKey: normalizeKey(cleanValue(row[COLS.companyLocation])),
    company: cleanValue(row[COLS.company]),
    companyKey: normalizeKey(cleanValue(row[COLS.company])),
    reportingDoer: cleanValue(row[COLS.reportingDoer]),
    reportingDoerKey: normalizeKey(cleanValue(row[COLS.reportingDoer])),
    reportingManager: cleanValue(row[COLS.reportingManager]),
    reportingManagerKey: normalizeKey(cleanValue(row[COLS.reportingManager])),
    hodEmpCode: cleanValue(row[COLS.hodEmpCode]),
    doj: parseSheetDate(row[COLS.doj]),
    tenure: cleanValue(row[COLS.tenure]),
    totalExperience: cleanValue(row[COLS.totalExperience]),
    dob: parseSheetDate(row[COLS.dob]),
    uan: cleanValue(row[COLS.uan]),
    esiNumber: cleanValue(row[COLS.esiNumber]),
    bloodGroup: cleanValue(row[COLS.bloodGroup]),
    email: cleanValue(row[COLS.email]),
    emailPersonal: cleanValue(row[COLS.emailPersonal]),
    aadhar: cleanValue(row[COLS.aadhar]),
    pan: cleanValue(row[COLS.pan]),
    contactNumber: cleanValue(row[COLS.contactNumber]),
    emergencyContactName: cleanValue(row[COLS.emergencyContactName]),
    emergencyContactNumber: cleanValue(row[COLS.emergencyContactNumber]),
    permanentAddress: cleanValue(row[COLS.permanentAddress]),
    presentAddress: cleanValue(row[COLS.presentAddress]),
    employmentType: cleanValue(row[COLS.employmentType]),
    status: cleanValue(row[COLS.status]).toUpperCase()
  };
}

// Department/Location names have real-world case inconsistencies (e.g.
// "HORTICULTURE" vs "Horticulture"). Group by normalized key, but display
// whichever original spelling is most common for that key.
// LIVE BUG FIX (2026-11), direct instruction - the key is now computed
// fresh via normalizeKey(emp[field]) rather than read from a precomputed
// `emp[field+'Key']` property: identical result for a real parsed sheet
// row (parseRow already sets every *Key field this way), but also correct
// for any other employee-shaped object that has no precomputed *Key
// field at all (e.g. a plain test fixture) - this function is now called
// from outside employeeService.js too (hrReportService.js's own
// classifyPlaceHint/grouping fix), which can't assume that field exists.
function buildDisplayNames(employees, field) {
  const variantCounts = new Map();
  for (const emp of employees) {
    const raw = emp[field];
    const key = normalizeKey(raw);
    if (!key) continue;
    const variants = variantCounts.get(key) || new Map();
    variants.set(raw, (variants.get(raw) || 0) + 1);
    variantCounts.set(key, variants);
  }
  const display = new Map();
  for (const [key, variants] of variantCounts.entries()) {
    let best = null;
    let bestCount = -1;
    for (const [variant, count] of variants.entries()) {
      if (count > bestCount) {
        best = variant;
        bestCount = count;
      }
    }
    display.set(key, best);
  }
  return display;
}

let cache = {
  employees: null,
  fetchedAt: 0,
  gen: -1,
  departmentNames: new Map(),
  locationNames: new Map(),
  reportingManagerNames: new Map(),
  doerNames: new Map(),
  companyLocationNames: new Map(),
  companyNames: new Map(),
  designationNames: new Map()
};
let inFlight = null;
let inFlightGen = -1;

async function fetchRawRows() {
  const sheets = getSheetsReadOnlyClient();
  // Widened A:AS -> A:AV (2026-12, direct instruction) to reach "HOD-1 ID"
  // (col AV, COLS.hodEmpCode) for the employee-wise HOD redesign - still
  // far short of the full A:BC range, which has columns this app never uses.
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: `'${TAB_NAME}'!A${DATA_START_ROW}:AV`
  });
  return res.data.values || [];
}

function refreshCache() {
  // Collapse concurrent callers into a single in-flight fetch instead of
  // hammering the Sheets API when several report requests land at once.
  // A fetch that started before the sheet last changed is not reused: it
  // may return the pre-edit rows (see cacheBus.js).
  if (inFlight && inFlightGen === cacheBus.current()) return inFlight;

  const gen = cacheBus.current();
  inFlightGen = gen;
  const p = (async () => {
    const rows = await fetchRawRows();
    const employees = rows.map(parseRow).filter(Boolean);
    cache = {
      employees,
      fetchedAt: Date.now(),
      gen,
      departmentNames: buildDisplayNames(employees, 'department'),
      locationNames: buildDisplayNames(employees, 'location'),
      reportingManagerNames: buildDisplayNames(employees, 'reportingManager'),
      doerNames: buildDisplayNames(employees, 'reportingDoer'),
      // LIVE BUG FIX (2026-11), direct instruction - Company Location/
      // Company/Designation get the SAME case/space/punctuation-variant
      // merging as Department/Location/Doer/HOD above, so two spellings of
      // the same real value never produce a duplicate filter/grouping
      // option anywhere that reads from these maps.
      companyLocationNames: buildDisplayNames(employees, 'companyLocation'),
      companyNames: buildDisplayNames(employees, 'company'),
      designationNames: buildDisplayNames(employees, 'designation')
    };
    return cache;
  })();
  inFlight = p;

  return p.finally(() => {
    if (inFlight === p) inFlight = null;
  });
}

// A floor under forceRefresh itself — if a fetch just happened moments ago
// (e.g. a rapid double-click, or another instance's request), that result
// is already fresh enough; re-hitting the Sheets API again immediately
// only burns quota for no real benefit.
const MIN_FORCED_REFRESH_INTERVAL_MS = 3000;

async function getEmployeeData({ forceRefresh = false } = {}) {
  const now = Date.now();
  // Filled before the sheet last changed = no cache: wait for a live read.
  const hasCache = Boolean(cache.employees) && cache.gen === cacheBus.current();
  const isStale = !hasCache || now - cache.fetchedAt >= CACHE_TTL_MS;
  const justFetched = hasCache && now - cache.fetchedAt < MIN_FORCED_REFRESH_INTERVAL_MS;

  if (!hasCache) {
    return refreshCache();
  }
  if (forceRefresh && !justFetched) {
    // Explicitly requested fresh data (e.g. the Refresh button, or a page
    // load) — actually wait for the live result instead of firing it in
    // the background and handing back what's now stale data.
    return refreshCache();
  }
  if (isStale) {
    refreshCache().catch((err) => logRefreshFailure('employees', err));
  }
  return cache;
}

function getConfigStatus() {
  return {
    ok: hasServiceAccount(),
    missing: hasServiceAccount() ? [] : ['GOOGLE_SERVICE_ACCOUNT_JSON (or local service-account.json)']
  };
}

// The Company Name dropdown on Generate Letter's forms - a separate tab
// (row 1 is just the "Company" header) from Employee_Master, own tiny
// cache rather than piggybacking on the employee cache above since it's
// a completely different range/shape.
const COMPANY_LIST_TAB = 'MASTER';
const COMPANY_LIST_RANGE = `'${COMPANY_LIST_TAB}'!Q2:Q`;
let companyListCache = { companies: null, fetchedAt: 0, gen: -1 };
let companyListInFlight = null;
let companyListInFlightGen = -1;

function refreshCompanyListCache() {
  if (companyListInFlight && companyListInFlightGen === cacheBus.current()) return companyListInFlight;
  const gen = cacheBus.current();
  companyListInFlightGen = gen;
  const p = (async () => {
    const sheets = getSheetsReadOnlyClient();
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: COMPANY_LIST_RANGE });
    const companies = (res.data.values || [])
      .map((r) => (r[0] || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    companyListCache = { companies, fetchedAt: Date.now(), gen };
    return companyListCache;
  })();
  companyListInFlight = p;
  return p.finally(() => {
    if (companyListInFlight === p) companyListInFlight = null;
  });
}

async function getCompanyList() {
  const hasCache = Boolean(companyListCache.companies) && companyListCache.gen === cacheBus.current();
  const isStale = !hasCache || Date.now() - companyListCache.fetchedAt >= CACHE_TTL_MS;
  if (!hasCache) return (await refreshCompanyListCache()).companies;
  if (isStale) refreshCompanyListCache().catch((err) => logRefreshFailure('company-list', err));
  return companyListCache.companies;
}

// "0" in the sheet's Group - D column means White collar - the other two
// values already read as real labels ("Group-D", "Blue"). Shared by the
// Employee Data list/PDF routes and the HR Assistant's list/group tools -
// moved here (rather than duplicated in workforceRoutes.js and tools.js)
// so both filter identically.
function formatCollar(value) {
  return value === '0' ? 'White' : value;
}

// DOB with the current year substituted in - a birthday list is always
// about this year's upcoming date, not the real birth year. Single
// source for the app's Birthday List Export PDF (on-screen print and the
// server-side Send Mail PDF) and the HR Assistant's birthdays_this_month
// tool, so all three render the exact same date string for the same
// person.
function formatDobCurrentYear(dob, now = new Date()) {
  if (!dob) return '—';
  const thisYear = new Date(Date.UTC(now.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate()));
  return thisYear.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// UI fix (2026-12), direct instruction, item 3 - sortable key for an
// annually-recurring date (birthday, work anniversary), counted from
// `now`'s month forward so a date in the month right after `now` always
// sorts before one 10 months away, with the real day-of-month breaking
// ties within the same month: "02 Dec" sorts before "15 Jan" when `now`
// is November - the normal "upcoming dates" reading, never raw calendar-
// month order (which would wrongly put January before December here),
// and never the date's own YEAR (which sorting by the raw dob/doj value
// does, scattering a birthday/anniversary list by birth/joining year
// instead of the actual date).
function annualDaySortKey(date, now = new Date()) {
  const monthsFromNow = (date.getUTCMonth() - now.getUTCMonth() + 12) % 12;
  return monthsFromNow * 100 + date.getUTCDate();
}
// "02 Dec" - day+month only, the year dropped entirely (the recurring
// annual date, not any one specific year's occurrence).
function formatDayMonth(date) {
  if (!date) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

// Exact column set/order of the app's own Birthday List report (on-screen
// Export PDF and the Send Mail PDF) - shared so the HR Assistant's card,
// View Report popup, WhatsApp list and PDF download all use this same
// array instead of a second, independently-typed copy that could drift.
const BIRTHDAY_REPORT_COLUMNS = ['Employee Code', 'Name', 'Designation', 'Department', 'Collar', 'Location', 'Date'];

// This month's birthdays, filtered and sorted exactly like the app's own
// Birthday List report: NOTICE PERIOD counts (only INACTIVE is excluded by
// default), ordered by day of the month then name A-Z. `now` is only ever
// the real server date here - every caller (the Send Mail route, the HR
// Assistant's tool) passes the target month via `now`'s month, not a
// separate parameter, so this one predicate can't drift between callers.
// { includeInactive } is an HR Assistant-only widening the app's own
// report never offers (e.g. "including people who've left") - leaving it
// off keeps this function's default behaviour identical to the report.
function getBirthdayEmployees(employees, now = new Date(), { includeInactive = false } = {}) {
  return employees
    .filter((e) => (includeInactive || e.status !== 'INACTIVE') && e.dob && e.dob.getUTCMonth() === now.getUTCMonth())
    .sort((a, b) => {
      const dayDiff = a.dob.getUTCDate() - b.dob.getUTCDate();
      if (dayDiff !== 0) return dayDiff;
      return (a.name || '').localeCompare(b.name || '');
    });
}

// One employee's row for BIRTHDAY_REPORT_COLUMNS, in that exact order -
// shared by the Send Mail PDF and the HR Assistant's card/PDF so the same
// person renders identically in both places.
function birthdayRowFor(e, departmentNames, now = new Date()) {
  return [
    e.employeeId,
    e.name,
    e.designation || '—',
    (departmentNames && departmentNames.get(e.departmentKey)) || e.department || '—',
    formatCollar(e.groupD) || '—',
    e.location || '—',
    formatDobCurrentYear(e.dob, now)
  ];
}

// The Birthday List PDF's subtitle line, exactly as the Send Mail route
// has always built it ("October 2026 · 33 employees · Generated 15 Oct
// 2026") - shared so the HR Assistant's PDF download reads identically to
// the app's own export, not a differently-worded approximation.
function birthdaySubtitle(count, now = new Date()) {
  const monthName = now.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  return monthName + ' ' + now.getUTCFullYear() + ' · ' + count + ' employee' + (count === 1 ? '' : 's') +
    ' · Generated ' + now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// The one shared filter predicate behind /api/workforce/employees, its PDF
// export, and the HR Assistant's list_employees/group_employees tools -
// every one of them filters the exact same way.
//
// department/designation/location/reportingManager/reportingDoer/collar/
// employmentType are all substring + case-insensitive matches (not exact),
// since an AI (or a person) guessing the free-text value stored in the
// sheet rarely gets it byte-for-byte right - "HR" needs to match "HR
// DEPT", "Ajay" needs to match "Ajay Kumar Shroff", "engineer" needs to
// match "JR. ENGINEER"/"SENIOR ENGINEER - BBS & BILLING" etc. An exact
// match on any of these is a silent-wrong-answer trap: it doesn't error,
// it just returns zero rows that look like a real "there are none"
// answer. department/location/reportingManager/reportingDoer match against
// the already-normalized *Key field (built from the exact same
// normalizeKey used to build the display-name maps, so "HO-Marketing" and
// "HO-MARKETING" - real case variants that exist side by side in this
// sheet - are treated as the same value, not two different ones).
//
// gender is deliberately kept an EXACT (case-insensitive) match, not
// substring: "male" is itself a substring of "female", so naively
// applying the same technique here would make a search for men silently
// include women. Its real values (Male/Female) are short and unambiguous
// enough that an exact case-insensitive match already catches every
// reasonable guess. status is also kept exact - its values are a small,
// schema-enforced enum (ACTIVE/INACTIVE/NOTICE PERIOD), not free text.
//
// Tenure/Total Yrs. of Exp. come out of the sheet as a free-text duration
// like "6 Year 22 Days" or "26 Year 8 Months 25 Days" - not a number - so
// tenureYearsMin/Max and experienceYearsMin/Max below parse it into
// decimal years on the fly rather than needing a separate numeric column.
function parseYearsFromDuration(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const years = Number((s.match(/(\d+)\s*Year/i) || [])[1] || 0);
  const months = Number((s.match(/(\d+)\s*Months?/i) || [])[1] || 0);
  const days = Number((s.match(/(\d+)\s*Days?/i) || [])[1] || 0);
  if (!years && !months && !days) return null;
  return Math.round((years + months / 12 + days / 365) * 100) / 100;
}

// Plain substring isn't enough for a person's name - a real middle name
// ("Pawan Kumar Dhanuka") sits between the two words someone actually
// typed ("Pawan Dhanuka"), so a literal contiguous substring match
// misses it. This checks that every word in the query appears somewhere
// in the target, in any order, which still requires a real match (it's
// not a fuzzy/typo-tolerant match) while tolerating a middle name or
// swapped word order.
function containsAllWords(haystack, needle) {
  const h = String(haystack || '').toLowerCase();
  const words = String(needle || '').toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => h.includes(w));
}

// containsAllWords' own per-word .includes() is itself a substring check,
// which is exactly wrong for resolving ONE specific person by name - a
// real incident showed "Ayan" matching "Sayan Das" this way. This instead
// requires every query word to equal a WHOLE word in the target (never
// merely be contained in one), so "Ayan" matches "Ayan Das"/"Das Ayan"
// (first name alone, full name, any word order) but never "Sayan Das".
// containsAllWords itself is left exactly as-is (used for deliberately
// permissive list filtering elsewhere, e.g. query_employees' partial-name
// search - a different, legitimate use case this function is not meant
// to replace) - this is only for call sites resolving a name to a single
// real employee.
function matchesWholeWordName(fullName, query) {
  const nameWords = String(fullName || '').toLowerCase().split(/\s+/).filter(Boolean);
  const queryWords = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return queryWords.length > 0 && queryWords.every((qw) => nameWords.includes(qw));
}

// Task 5 (2026-11) LIVE BUG FIX: "X's under/team" questions used to only
// ever filter by the Reporting Manager column - for a Director (someone
// who appears in the Reporting DOER column but is rarely anyone's own
// *direct* Reporting Manager), that silently returned zero matches (the
// live bug: "Yashaswi Shroff-er under-e kono kormi pawa jayni" for a real
// Director with real people under her). A name is a Director here if it
// matches ANY employee's reportingDoer field by whole word - used by
// both the WhatsApp HR-query pipeline (filterEmployeesForHrQuery) and the
// owner chat box's query_employees/get_direct_reports tools to decide
// whether "under X" should search reportingDoer instead of
// reportingManager, and whether to also report the direct-reports
// subset separately.
function isDirectorName(employees, name) {
  if (!name) return false;
  return employees.some((e) => e.reportingDoer && matchesWholeWordName(e.reportingDoer, name));
}

// Task 11 (2026-11) LIVE BUG FIX: a joining-month named without a year
// ("who joined in October?") used to match that month in EVERY year on
// file - correct for a birthday (dobMonth/dobYear, untouched, since a
// birthday recurs every year by definition) but wrong for a one-time
// joining-date event, where the live bug surfaced as "October-e total 10
// jon" (several different years' Octobers silently summed) instead of the
// real October-2026 count of 3. A bare month means the most RECENT such
// month has already happened: this year if it falls in/before the current
// month, otherwise last year. Pure (nowMonth/nowYear passed in, never
// read from the real clock here) so it's directly testable with a fixed
// date - shared by both the owner chat box's query_employees (tools.js)
// and the WhatsApp HR-query pipeline (whatsappAssistant.js), which must
// never disagree about what a bare month resolves to.
function resolveBareDojYear(month, nowMonth, nowYear) {
  return Number(month) <= Number(nowMonth) ? Number(nowYear) : Number(nowYear) - 1;
}

// ---------------- Typo-tolerant ("fuzzy") name matching ----------------
// ONLY ever used as a FALLBACK after matchesWholeWordName finds nothing -
// never a replacement for it (a real exact match must always win). Built
// for real Indian-name spelling variants seen live: Kishore/Kishor,
// Ayon/Ayan, Shubho/Subho, Sourav/Saurav, Biswas/Bishwas - every one of
// these is a 1-character edit (insertion/substitution), so a small
// Levenshtein distance per WORD (not per whole name) catches them without
// being so loose it matches unrelated names. Per-word (not whole-string)
// matching is also what makes a missing/extra middle name ("Kishore
// Daga" vs "Kishor Kumar Daga") and first-name/surname-in-any-order both
// work: every query word only needs to fuzzy-match SOME word in the
// candidate's full name, not a fixed position.
function levenshteinDistance(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prevRow = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const row = [i];
    for (let j = 1; j <= n; j++) {
      row[j] = a[i - 1] === b[j - 1]
        ? prevRow[j - 1]
        : 1 + Math.min(prevRow[j - 1], prevRow[j], row[j - 1]);
    }
    prevRow = row;
  }
  return prevRow[n];
}
// A tighter threshold for short words (a distance of 2 on a 4-letter word
// is nearly a different word) - scales up slightly for longer ones, where
// the same absolute distance is a smaller relative change.
function fuzzyWordsMatch(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const maxDistance = Math.max(a.length, b.length) >= 6 ? 2 : 1;
  return levenshteinDistance(a, b) <= maxDistance;
}
// Returns every employee where EVERY query word fuzzy-matches some word in
// their full name (exact word matches count too - a query can mix an
// exact first name with a misspelled surname), sorted best-first: more
// exact-word matches first, then active/notice-period before inactive.
// Never returns anything when matchesWholeWordName would already have -
// callers must only reach this after that returns empty.
function fuzzyMatchEmployeesByName(employees, query) {
  const queryWords = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!queryWords.length) return [];
  const scored = [];
  for (const emp of employees) {
    const nameWords = String(emp.name || '').toLowerCase().split(/\s+/).filter(Boolean);
    let exactCount = 0;
    let allMatched = true;
    for (const qw of queryWords) {
      if (nameWords.includes(qw)) { exactCount++; continue; }
      if (!nameWords.some((nw) => fuzzyWordsMatch(qw, nw))) { allMatched = false; break; }
    }
    if (allMatched) scored.push({ emp, exactCount, isCurrent: emp.status !== 'INACTIVE' });
  }
  scored.sort((a, b) => (b.exactCount - a.exactCount) || (Number(b.isCurrent) - Number(a.isCurrent)));
  return scored.map((s) => s.emp);
}

function matchesFilters(emp, query) {
  if (query.status && emp.status !== String(query.status).toUpperCase()) return false;
  // "Anyone but Inactive" - distinct from an exact status match above, for
  // filters (some Insights points) that mean to include Notice Period
  // alongside Active rather than pin down to exactly one status.
  if (query.statusNot && emp.status === String(query.statusNot).toUpperCase()) return false;
  if (query.department && !emp.departmentKey.includes(normalizeKey(query.department))) return false;
  if (query.designation && !(emp.designation || '').toLowerCase().includes(String(query.designation).toLowerCase())) {
    return false;
  }
  // A dedicated, more precise substring than `q` below (which also matches
  // designation/department/location/email/ID) - for when the caller
  // specifically means "search by name", e.g. the general query tool.
  if (query.name && !containsAllWords(emp.name, query.name)) return false;
  if (query.location && !emp.locationKey.includes(normalizeKey(query.location))) return false;
  if (query.reportingManager && !containsAllWords(emp.reportingManager, query.reportingManager)) return false;
  if (query.collar && !formatCollar(emp.groupD).toLowerCase().includes(String(query.collar).toLowerCase())) return false;
  // Task 15 (2026-11) - Company Distribution's own drill-down into the
  // Directory. LIVE BUG FIX (2026-11), direct instruction - now compared
  // via companyKey (same normalizeKey treatment as department/location
  // above), so a bucket's canonical filterValue (companyAnalytics' own
  // displayNames) still matches every row for that company, including
  // ones spelled with a different case/punctuation in the raw sheet.
  if (query.company && emp.companyKey !== normalizeKey(query.company)) return false;
  if (query.gender && (emp.gender || '').toLowerCase() !== String(query.gender).toLowerCase()) return false;
  if (query.reportingDoer && !containsAllWords(emp.reportingDoer, query.reportingDoer)) return false;
  if (query.employmentType && !(emp.employmentType || '').toLowerCase().includes(String(query.employmentType).toLowerCase())) {
    return false;
  }
  if (query.dateFrom) {
    const from = new Date(query.dateFrom);
    if (!emp.doj || isNaN(from.getTime()) || emp.doj < from) return false;
  }
  if (query.dateTo) {
    const to = new Date(query.dateTo);
    if (!emp.doj || isNaN(to.getTime()) || emp.doj > to) return false;
  }
  if (query.q) {
    const needle = String(query.q).toLowerCase();
    const haystack = [emp.employeeId, emp.name, emp.email, emp.department, emp.designation, emp.location]
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  if (query.ageMin || query.ageMax) {
    if (!emp.dob) return false;
    const age = analytics.calcAge(emp.dob, new Date());
    if (query.ageMin && age < Number(query.ageMin)) return false;
    if (query.ageMax && age > Number(query.ageMax)) return false;
  }
  // dobMonth (1-12) / dobYear - birth-month and exact-birth-year matches on
  // DOB, for Insights' birthday/retirement-this-month points (calcAge's
  // ageMin/ageMax above is birthday-aware "current age", not a fixed match
  // on the birth year itself, so it can't express "turning 58 this month").
  if (query.dobMonth) {
    if (!emp.dob || emp.dob.getUTCMonth() !== Number(query.dobMonth) - 1) return false;
  }
  if (query.dobYear) {
    if (!emp.dob || emp.dob.getUTCFullYear() !== Number(query.dobYear)) return false;
  }
  // dojMonth/dojYear - the same any-month/any-year idea as dobMonth/dobYear
  // above, but for joining date. dateFrom/dateTo already covers an exact
  // range (e.g. one calendar year); this covers "everyone who ever joined
  // in October", across any year, which a range can't express in one shot.
  if (query.dojMonth) {
    if (!emp.doj || emp.doj.getUTCMonth() !== Number(query.dojMonth) - 1) return false;
  }
  if (query.dojYear) {
    if (!emp.doj || emp.doj.getUTCFullYear() !== Number(query.dojYear)) return false;
  }
  if (query.missingContact === '1' && emp.contactNumber) return false;
  if (query.tenureYearsMin || query.tenureYearsMax) {
    const years = parseYearsFromDuration(emp.tenure);
    if (years === null) return false;
    if (query.tenureYearsMin && years < Number(query.tenureYearsMin)) return false;
    if (query.tenureYearsMax && years > Number(query.tenureYearsMax)) return false;
  }
  if (query.experienceYearsMin || query.experienceYearsMax) {
    const years = parseYearsFromDuration(emp.totalExperience);
    if (years === null) return false;
    if (query.experienceYearsMin && years < Number(query.experienceYearsMin)) return false;
    if (query.experienceYearsMax && years > Number(query.experienceYearsMax)) return false;
  }
  return true;
}

function filterEmployees(employees, query) {
  return employees.filter((e) => matchesFilters(e, query || {}));
}

// Every free-text field a caller might guess wrong - the same set that got
// substring/case-insensitive tolerance above. Used only for the
// "did this specific value mean anything at all" diagnostic below, not by
// filterEmployees itself.
const GUESSABLE_FILTER_FIELDS = ['department', 'designation', 'location', 'reportingManager', 'reportingDoer', 'collar', 'employmentType'];

function distinctValuesFor(field, employees, names) {
  const mapFor = { department: 'departmentNames', location: 'locationNames', reportingManager: 'reportingManagerNames', reportingDoer: 'doerNames' }[field];
  if (mapFor && names && names[mapFor]) {
    const keyField = field + 'Key';
    return [...new Set(employees.map((e) => names[mapFor].get(e[keyField]) || e[field]).filter(Boolean))].sort();
  }
  if (field === 'collar') return ['White', 'Blue', 'Group-D'];
  return [...new Set(employees.map((e) => e[field]).filter(Boolean))].sort();
}

// Ranks a field's real values by relevance to what was actually typed, so
// a long list (e.g. 238 distinct designations) doesn't have to be dumped
// in full - values containing the guess score highest, then values
// sharing a word with it, falling back to the plain alphabetical list if
// nothing overlaps at all.
function rankByRelevance(guess, values, limit) {
  const needle = String(guess || '').toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  const scored = values.map((v) => {
    const vLower = v.toLowerCase();
    let score = vLower.includes(needle) ? 10 : 0;
    words.forEach((w) => { if (vLower.includes(w)) score += 1; });
    return { v, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const ranked = scored.filter((s) => s.score > 0).map((s) => s.v);
  return (ranked.length ? ranked : values).slice(0, limit);
}

// For each guessable field present in `query`, checks whether that value
// alone (ignoring every other filter) matches ANY employee in the whole
// dataset. If it matches none, the value itself is almost certainly not a
// real stored value (a typo, a shortened guess, or a field that doesn't
// exist) rather than a genuine "zero employees happen to match" result -
// the caller should say so plainly instead of reporting 0 as a confident
// count, and can show `validValues` so the person (or the model) can
// self-correct. `names` is the {departmentNames, locationNames,
// reportingManagerNames, doerNames} bundle getEmployeeData() already
// returns.
function findUnmatchedFilters(employees, query, names) {
  const unmatched = [];
  GUESSABLE_FILTER_FIELDS.forEach((field) => {
    const value = query && query[field];
    if (!value) return;
    const anyMatch = employees.some((e) => matchesFilters(e, { [field]: value }));
    if (!anyMatch) {
      const validValues = distinctValuesFor(field, employees, names);
      unmatched.push({ field, value, validValues: rankByRelevance(value, validValues, 20) });
    }
  });
  return unmatched;
}

// Direct instruction (2026-10-26, live incident) - the owner's LOGIN
// email (req.hrUser.email, a shared/role address like
// "manager.hr@alcoverealty.in") is never safe to exact-match against the
// directory's own `email` column to find the owner's OWN employee record:
// that shared address can legitimately be a DIFFERENT real employee's own
// listed email (confirmed live - it is literally Radha Biswas
// Bhattacharjee's own "Email ID- Official" value, not Subhodeep's). The
// owner's own, personally-distinguishing email is a separate, already-
// established source of truth (hrAccountCommands.js's resolveAdminEmail,
// used for an unrelated "send test email" command) - reused here as the
// ONE place that gets to say which directory row is "the owner", so it
// can never silently drift to someone else's record.
async function findOwnerEmployeeRecord() {
  const { resolveAdminEmail } = require('./hrAccountCommands');
  const ownerEmail = resolveAdminEmail();
  // module.exports.* (not the bare local) so a test can stub the directory - same behaviour in production.
  const { employees } = await module.exports.getEmployeeData();
  return employees.find((e) => e.email && e.email.toLowerCase() === ownerEmail) || null;
}

module.exports = {
  getEmployeeData,
  findOwnerEmployeeRecord,
  getConfigStatus,
  normalizeKey,
  buildDisplayNames,
  getCompanyList,
  filterEmployees,
  findUnmatchedFilters,
  formatCollar,
  formatDobCurrentYear,
  annualDaySortKey,
  formatDayMonth,
  BIRTHDAY_REPORT_COLUMNS,
  getBirthdayEmployees,
  birthdayRowFor,
  birthdaySubtitle,
  parseYearsFromDuration,
  containsAllWords,
  matchesWholeWordName,
  isDirectorName,
  resolveBareDojYear,
  fuzzyMatchEmployeesByName,
  CACHE_TTL_MS,
  // Data access "+Add head"/"New head found" (2026-11, direct
  // instruction) - dataAccessService.js needs to know which live sheet
  // column indexes are ALREADY a known head (the 28 static ones below),
  // so it can diff the sheet's real header row against them. SHEET_ID/
  // TAB_NAME/DATA_START_ROW exported for the same reason (reading row
  // DATA_START_ROW-1, the real header row, from this SAME sheet/tab -
  // never a second, possibly-drifting copy of these constants).
  COLS,
  SHEET_ID,
  TAB_NAME,
  DATA_START_ROW
};
