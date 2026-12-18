// AttendX "copy, don't rebuild" bridge - WI CONSOLE variant (your own
// direct instruction, 2026-12 - "WI CONSOLE copy, rebuild na"). The
// console demo (docs/attendance-payroll/WI_Attendance_Payroll_Console.html)
// is byte-for-byte the SAME engine as the employee app demo
// (Alcove_AttendX_Employee_App.html) - confirmed via a direct diff: the
// two files differ in exactly 2 lines (<title> and `const APP='ess'` vs
// `'console'`). So this file does NOT template a second copy of
// demo-engine.js - it templates the EXACT SAME public/attendx-demo/
// demo-engine.js, just with APP flipped to 'console' and the data globals
// filled from a FULL, permission-scoped roster instead of one employee's
// own small department window (apBridgeService.js's own job, for the
// employee app - reused here wherever the shape is identical, never
// duplicated).
//
// Read-side only (this increment) - see PROGRESS_REPORT.md's own parity
// table for exactly what is and isn't bridged, and why the live WI menu
// has NOT been swapped to this yet (the write-side save hooks for the
// console's own HR actions - shift/policy save, holiday add, leave
// approve/reject, etc. - don't exist yet; mounting this as the live
// Attendance & Payroll destination before they do would let an HR user
// click Save/Approve and see it "work" in the UI with nothing actually
// persisted - a silent-data-loss risk, not shipped this round). Console
// Phase 2 (2026-12) hid the two department actions that will never be
// real (delDept/addDept). A setHod(clear)/setMgrAcc write-hook was also
// built that round and then REVERTED - Department HOD was being
// redesigned as 100% auto-derived from Employee Data instead of a
// manually-edited overlay, so a manual clear/toggle action no longer fit
// the design. That redesign is now DONE (2026-12-16, see
// PROGRESS_REPORT.md "Department HODs console redesign") - the demo's
// own delDept/addDept/setHod/setMgrAcc and the old manual-picker V.hods
// are deleted entirely (not just hidden), so the hide-patch below is
// gone too; DEPTS itself stays bridged (still used by the real app's
// Switch-to-Manager/reporting-line display and V.hrdash's own
// department-wise table).
const fs = require('fs');
const employeeService = require('../employeeService');
const hodService = require('./hodService');
const sectionAccessService = require('./sectionAccessService');
const reportsService = require('./reportsService');
const payCycleService = require('./payCycleService');
const apHolidaysService = require('./apHolidaysService');
const policyService = require('./policyService');
const apBridge = require('./apBridgeService');
const { normalizePhone } = require('../whatsappGatewayFacade');

const { jsLiteral, ENGINE_TEMPLATE_PATH, neutralizeLocalStorageOverrides } = apBridge;

// Only these 3 permission tiers may ever see salary (gross pay) figures -
// Approvals only / View only never do, in the console exactly like every
// other screen/report/API in this feature (sectionAccessService's own
// PERMISSION_VIEWS already encodes the identical rule for apSalary).
const SALARY_PERMISSIONS = new Set(['Owner', 'Full access', 'Payroll only']);

async function resolveOwnEmployee(hrEmail, employees) {
  const normalized = String(hrEmail || '').trim().toLowerCase();
  if (!normalized) return null;
  return (employees || []).find((e) =>
    (e.email && e.email.toLowerCase() === normalized) || (e.emailPersonal && e.emailPersonal.toLowerCase() === normalized)) || null;
}

// Full employee scope for the console: Owner/Full access see every
// ACTIVE employee company-wide; every other permission tier is
// restricted to the HR user's OWN real team (every active employee whose
// own Employee Data "HOD-1 ID" is them - hodService.teamOf, 2026-12
// employee-wise HOD redesign, replacing the old department-overlay rule)
// - no one reporting to them -> an empty roster (restrictive default,
// never "show everyone"). Unlike reportsService.reportableEmployees
// (built for a "my reportees" list), the HOD's OWN record is included
// here - a console employee roster/shift-assignment screen should show
// the HOD themselves too.
async function resolveConsoleEmployeeScope(access, hrEmail) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const active = (employees || []).filter((e) => e.status === 'ACTIVE');
  const fullAccess = access.isOwner || access.permission === 'Owner' || access.permission === 'Full access';
  if (fullAccess) return { list: active, me: await resolveOwnEmployee(hrEmail, employees) };
  const me = await resolveOwnEmployee(hrEmail, employees);
  if (!me) return { list: [], me: null };
  const team = await hodService.teamOf(me.employeeId);
  if (!team.length) return { list: [], me };
  const teamIds = new Set(team.map((e) => e.employeeId));
  const list = active.filter((e) => e.employeeId === me.employeeId || teamIds.has(e.employeeId));
  return { list, me };
}

async function buildConsoleEmps(list, includeSalary) {
  const salaryService = require('./salaryService');
  const ruleVersionEngine = require('./ruleVersionEngine');
  const todayYmd = payCycleService.ymd(new Date());
  const cycleStart = payCycleService.ymd(payCycleService.cycleStartForDate(new Date()));
  const nameToId = new Map(list.map((e) => [String(e.name || '').trim().toLowerCase(), e.employeeId]));
  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round):
  // - salary: ONE batched mget (grossInForceBatch) instead of one
  //   grossInForce() call PER employee.
  // - policy: ONE listVersions() fetch, threaded into every policyOf()
  //   call below (its own cachedVersions param, same pattern as
  //   reportsService's evalRange fix) instead of each employee's
  //   policyOf() independently re-fetching the same, date-scoped-only,
  //   request-wide-constant version list.
  const empCodes = list.map((e) => e.employeeId);
  const grossByEmp = includeSalary ? await salaryService.grossInForceBatch(empCodes, cycleStart).catch(() => new Map()) : new Map();
  const allRuleVersions = await ruleVersionEngine.listVersions().catch(() => []);
  return Promise.all(list.map(async (e) => {
    const gross = includeSalary ? (grossByEmp.has(e.employeeId) ? grossByEmp.get(e.employeeId) : null) : null;
    const policy = await ruleVersionEngine.policyOf(e.employeeId, todayYmd, allRuleVersions).catch(() => null);
    const mgrId = (e.reportingDoer && nameToId.get(String(e.reportingDoer).trim().toLowerCase())) || e.employeeId;
    return {
      id: e.employeeId, name: e.name || e.employeeId, desig: e.designation || '', dept: e.department || '',
      site: e.companyLocation || '', ou: e.companyLocation || '', co: e.company || '',
      gross: gross != null ? gross : 0, mgr: mgrId,
      seed: String(e.employeeId).split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 100,
      late: 0.15, ot: Boolean(policy && policy.otCO), tds: 0,
      doj: e.doj ? payCycleService.ymd(new Date(e.doj)) : '2020-01-01', dob: '1990-01-01',
      // Console Phase 2 "odrNotify"/"Wish" write-hook (direct instruction) -
      // the demo's own `phoneOf(e)=e.ph||<synthetic fallback>` must never
      // silently fall back to a GUESSED number for a real console send -
      // `ph` is the real, normalized Employee Data contact number, or ''
      // when none is on file (phoneOf's own console-patched copy below
      // never falls back when this is empty - see the `phoneOf` replace).
      ph: normalizePhone(e.contactNumber || '') || ''
    };
  }));
}

// HRUSERS - the console's own "who can open this section" list, real
// (sectionAccessService) instead of the demo's 5 fixture rows. `role`
// here is the demo's own field name but holds the SAME permission
// strings ('Owner'/'Full access'/'Approvals only'/'Payroll only'/
// 'View only') sectionAccessService already uses - a direct passthrough,
// never a second enum.
async function buildHrUsers(employees) {
  const records = await sectionAccessService.listAccessRecords().catch(() => []);
  const ownerEmail = sectionAccessService.getOwnerEmail() || '';
  const ownerEmp = ownerEmail ? await resolveOwnEmployee(ownerEmail, employees) : null;
  const owner = ownerEmail ? [{ email: ownerEmail, name: (ownerEmp && ownerEmp.name) || 'Owner', role: 'Owner', active: true }] : [];
  return owner.concat(records.map((r) => ({ email: r.email, name: r.name || r.email, role: r.permission, active: r.active !== false })));
}

async function buildTemplatedConsoleScript(hrEmail) {
  const access = await sectionAccessService.resolveAccess(hrEmail).catch(() => ({ permission: null, active: false, isOwner: false, allowedViews: [] }));
  if (!access.active) return { ok: false, error: 'No access to Attendance & Payroll' };

  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const { list, me } = await resolveConsoleEmployeeScope(access, hrEmail);
  const includeSalary = SALARY_PERMISSIONS.has(access.permission);
  const emps = await buildConsoleEmps(list, includeSalary);
  const empCodes = emps.map((e) => e.id);

  const punches = await apBridge.buildPunchesFor(empCodes).catch(() => []);
  const ladj = await apBridge.buildLadj(empCodes).catch(() => []);
  const prior = apBridge.buildPrior(empCodes);
  const { oda, odr } = await apBridge.buildOutdoor(empCodes).catch(() => ({ oda: [], odr: [] }));
  const faces = await apBridge.buildFaces(empCodes).catch(() => ({}));
  // DEPTS (2026-12 employee-wise HOD redesign - see apBridgeService.js's
  // own buildDepts header) - `me` here is this HR user's OWN resolved
  // employee record (resolveConsoleEmployeeScope above), same "per-ME"
  // scoping the employee app bridge uses; an HR user with no own
  // Employee Data record (`me` null) simply gets no DEPTS entries -
  // buildDepts already handles that gracefully.
  const myHod = me ? await hodService.hodOf(me.employeeId).catch(() => null) : null;
  const myReports = me ? await hodService.teamOf(me.employeeId).catch(() => []) : [];
  const depts = await apBridge.buildDepts(me, myHod, myReports).catch(() => []);
  const rv = await apBridge.buildRv().catch(() => []);
  const sites = await apBridge.buildSites().catch(() => []);
  const hrUsers = await buildHrUsers(employees).catch(() => []);

  const leaveRequestService = require('./leaveRequestService');
  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): ONE
  // listRecords() fetch (the full leave-requests table) instead of one
  // listForEmployee() call PER employee, each independently re-fetching
  // and re-scanning the exact same full table. Filtered in JS instead.
  const wantLeaveCodes = new Set(empCodes);
  const allLeaveRows = await leaveRequestService.listRecords().catch(() => []);
  const leaveRows = allLeaveRows.filter((l) => wantLeaveCodes.has(l.empCode));
  const leaves = leaveRows.map((l) => ({
    id: l.id, emp: l.empCode, type: l.type, ses: l.session, from: l.from, to: l.to, days: l.days,
    reason: l.reason, plan: l.workPlan, status: l.status, applied: payCycleService.ymd(new Date(l.appliedAt)),
    trail: (l.trail || []).map((t) => ({ s: t.s, by: t.by, at: new Date(t.at).toLocaleString('en-IN') }))
  }));

  const holidays = await apHolidaysService.listHolidays().catch(() => []);
  const hol = {}; const holt = {};
  holidays.forEach((h) => { hol[h.date] = h.name; holt[h.date] = h.type; });

  const realPolicy = await policyService.getPolicy().catch(() => policyService.DEFAULT_POLICY);

  // Face B "N under review" badge (2026-12) - a plain live count, templated
  // like every other real-data field here (LEAVES/ODR/etc.) rather than
  // fetched, so the red badge is on-screen the instant the hub loads - the
  // Flagged Punches page itself (FLAGROWS) still does its own live fetch on
  // open, same as Device Management/Audit Trail, since it needs the full
  // list, not just a count.
  const punchFlagService = require('./punchFlagService');
  const sfaceUnderReviewCount = await punchFlagService.countSfaceUnderReview().catch(() => 0);

  let src = fs.readFileSync(ENGINE_TEMPLATE_PATH, 'utf8');

  // APP/ME - this is always the console variant; ME is "whoever this HR
  // user is as an employee" (if they have an Employee Data record at
  // all - most do), falling back to the first employee in their own
  // scoped roster, never a hardcoded demo id.
  src = src.replace(/const APP='ess';/, "const APP='console';");
  const meId = (me && me.employeeId) || (emps[0] && emps[0].id) || '';
  src = src.replace(/let ME=\(\(\)=>\{[\s\S]*?\}\)\(\);/, 'let ME=' + jsLiteral(meId) + ';');

  // hrEmail (2026-12, live bug fix) - the demo's own "who's logged in"
  // identity (HRUSERS.find(u=>u.email===S.hrEmail), used ONLY for which
  // buttons/views this page SHOWS - every real write/read route already
  // re-checks req.hrUser.email from the real signed hrAuth session,
  // independent of this) used to rely on localStorage.attendx_hruser
  // ALONE, falling back to a hardcoded literal only when it was empty -
  // nothing ever seeded that key from the REAL session, so it silently
  // broke for anyone whose browser never had it set (a first-ever visit)
  // or who shared a PC with a stale OTHER HR user's email still in it.
  // The real session email (this function's own `hrEmail` param, already
  // authenticated by hrAuth.requireHrAuth before this ever runs) now
  // ALWAYS overwrites localStorage on load - never just a fallback - so a
  // fresh browser, a stale/shared-PC value, or switching accounts on the
  // same browser all correctly show the CURRENT real user, every load.
  src = src.replace(
    /hrEmail:\(\(\)=>\{try\{return localStorage\.getItem\('attendx_hruser'\)\|\|'owner@yourcompany\.example'\}catch\(_\)\{return 'owner@yourcompany\.example'\}\}\)\(\)/,
    'hrEmail:(()=>{try{localStorage.setItem(\'attendx_hruser\',' + jsLiteral(hrEmail) + ')}catch(_){}return ' + jsLiteral(hrEmail) + '})()'
  );

  src = src.replace(/const EMPS=\[[\s\S]*?\];\nconst UPPER=/, 'const EMPS=' + jsLiteral(emps) + ';\nconst UPPER=');
  src = src.replace(
    /let PUNCHES=\[\];try\{PUNCHES=JSON\.parse\(localStorage\.getItem\('attendx_punches'\)\|\|'\[\]'\)\}catch\(_\)\{\}/,
    'let PUNCHES=' + jsLiteral(punches) + ';'
  );
  src = src.replace(/let LEAVES=\[[\s\S]*?\];/, 'let LEAVES=' + jsLiteral(leaves) + ';');
  src = src.replace(
    /let HOLT=\{[\s\S]*?\};let HOL=\{[\s\S]*?\};/,
    'let HOLT=' + jsLiteral(holt) + ';let HOL=' + jsLiteral(hol) + ';'
  );
  if (rv.length) {
    src = src.replace(
      /let RV=\[\{from:'2000-01-01',SH:clone\(SH0\),GRP:clone\(GRP0\),ASG:clone\(ASG0\),on:'2026-04-01',by:'System'\}\];/,
      'let RV=' + jsLiteral(rv) + ';'
    );
  }
  if (sites.length) {
    src = src.replace(/let SITES=\[\{n:'The Curve[\s\S]*?\}\];/, 'let SITES=' + jsLiteral(sites) + ';');
  }
  src = src.replace(/let ODA=\[[\s\S]*?\];\nlet ODR=/, 'let ODA=' + jsLiteral(oda) + ';\nlet ODR=');
  src = src.replace(
    /let ODR=\[[\s\S]*?\}\];\ntry\{const rv=JSON\.parse\(localStorage\.getItem\('attendx_odr'\)\|\|'null'\);if\(Array\.isArray\(rv\)\)ODR=rv\}catch\(_\)\{\}/,
    'let ODR=' + jsLiteral(odr) + ';'
  );
  src = src.replace(
    /let FACES=\{\};try\{FACES=JSON\.parse\(localStorage\.getItem\('attendx_faces'\)\|\|'\{\}'\)\}catch\(_\)\{FACES=\{\}\}/,
    'let FACES=' + jsLiteral(faces) + ';'
  );
  src = src.replace(
    /let DEPTS=\[\{name:'Finance',hod:'ALC1001',mgr:true\},\{name:'Projects',hod:'ALC1001',mgr:true\},\{name:'Design',hod:'ALC1001',mgr:true\},\{name:'Sales & CRM',hod:'ALC1096',mgr:true\},\{name:'HR',hod:'',mgr:false\}\];/,
    'let DEPTS=' + jsLiteral(depts) + ';'
  );
  src = src.replace(
    /let LADJ=\[\{id:1,emp:'ALC1113',type:'BL',days:4,remark:'Bereavement – father \(event 04 Nov 2026\)',by:'HR Admin',on:'2026-11-06'\},\{id:2,emp:'ALC1108',type:'ML',days:4,remark:'Own marriage on 13 Dec 2026 – one-time credit',by:'HR Admin',on:'2026-11-25'\}\];/,
    'let LADJ=' + jsLiteral(ladj) + ';'
  );
  src = src.replace(
    /const PRIOR=\{ALC1042:\{PL:3\}\};/,
    'const PRIOR=' + jsLiteral(prior) + ';'
  );
  // "Wish/setWish lukano (deferred)" (direct instruction) - the demo's own
  // birthday/work-anniversary WhatsApp wish button has no real write-hook
  // yet (and no confirmed check of whether SUBH/WI already sends these
  // elsewhere) - hidden in the console's own copy only, exact-literal
  // string replace, employee app bridge (apBridgeService.js) untouched.
  src = src.replace(
    "function wishBtn(e,t){return WISHED[wKey(e.id,t)]?`<button class=\"btn sm\" disabled title=\"Already wished today\">✓ Wished</button>`:`<button class=\"btn sm ok\" onclick=\"wish('${e.id}','${t}')\">${t==='bday'?'🎂':'🏆'} Wish</button>`}",
    "function wishBtn(e,t){return ''}"
  );
  // "odrNotify (WhatsApp allowlist)" (direct instruction) - the demo's own
  // phoneOf() falls back to a SYNTHETIC, deterministically-guessed number
  // when an employee has no `ph` set - fine for a self-contained demo, but
  // a real console must never let a WhatsApp deep-link go out to a number
  // nobody actually verified. Console-only patch: no fallback at all - an
  // employee with no real contact number on file gets phoneOf(e)==='' (the
  // write-bridge's own odrNotify wrapper below turns this into a clear
  // "no contact number on file" toast instead of opening wa.me with no
  // number). Employee app bridge (`ph` is never used there) is unaffected.
  src = src.replace(
    "const phoneOf=e=>e.ph||('919830'+e.id.slice(3).padStart(6,'0'));",
    "const phoneOf=e=>e.ph||'';"
  );
  src = src.replace(
    /let HRUSERS=\[[\s\S]*?\];/,
    'let HRUSERS=' + jsLiteral(hrUsers) + ';'
  );
  src = src.replace(
    /let SFACE_UNDER_REVIEW_COUNT=0;/,
    'let SFACE_UNDER_REVIEW_COUNT=' + jsLiteral(sfaceUnderReviewCount) + ';'
  );
  src = src.replace(
    // LIVE BUG, found and fixed while adding Console Phase 2's plAnnual/
    // otMult/hrWa real fields (2026-12): this regex was missing
    // `debugPunch:false,`, added to the SAME shared demo-engine.js POLICY
    // literal by the earlier FACE PUNCH BUG FIX - since then this replace
    // has never matched at all, so the WI Console's own templated script
    // silently kept serving the demo's stale fixture POLICY values
    // (faceTh:0.5, wfhCap:4, etc.) regardless of real configuration. No
    // test ever exercised this substitution directly until now, which is
    // how it went uncaught. `debugPunch` itself is simply dropped from
    // the console's own replacement below - the WI Console has no debug
    // panel to gate, same as before this fix.
    // FACE_SECURITY.md #5 (2026-12) - the shared demo-engine.js POLICY literal
    // gained a new gpsMaxAccuracyM field; this regex must track that literal
    // EXACTLY (same lesson as the debugPunch staleness this check already
    // guards above) or the whole substitution silently stops matching again.
    // CAUGHT LIVE (2026-12, check-attendance-payroll-console-bridge.js) - the
    // regression fix that split debugPunch into debugPunch+localTest added
    // `localTest:false,` to the shared literal without updating THIS regex,
    // so this replace silently stopped matching for a while - the Console
    // kept serving demo-engine.js's own raw fixture POLICY values instead of
    // the real ones below, with no test catching it until this one did.
    // Neither debugPunch nor localTest is emitted in the replacement string
    // below (same as before) - the Console is always HR-facing/desktop, so
    // both fields are correctly absent (falsy) there, never bridged.
    // NO-FAKE-ATTENDANCE FIX (item C2, 2026-12, direct instruction, live
    // incident AR000356) - realData:true applies here too: the Console
    // renders real employees' calendars/attendance via this SAME shared
    // getDaysRaw(), so HR must never see a fabricated "Present" day for a
    // period before an employee's own real punch history starts, same as
    // the AttendX ESS bridge (apBridgeService.js's own comment). attendance
    // StartDate (AP_ATTENDANCE_START_DATE) and payrollReady:false (Payroll
    // Phase 2 not built) are bridged identically to that same file, for
    // the same reasons - kept duplicated here (not a shared helper) only
    // because this file already duplicates the rest of its own POLICY-
    // building logic inline, matching its established pattern.
    // photoEnabled (ESS LIVE POLISH item 4, 2026-12) - the shared
    // demo-engine.js source's POLICY literal grew a trailing
    // `,photoEnabled:false` field; this regex anchors on the FULL literal
    // text so it must be kept in lockstep with every change to that line
    // in BOTH bridge services (apBridgeService.js's own copy, and this
    // one) - a stale regex here silently no-ops the whole substitution,
    // exactly the bug class this file's own test already exists to catch.
    /let POLICY=\{faceTh:0\.5,faceLive:'ai',demoMode:true,debugPunch:false,localTest:false,spoofMode:'shadow',plAnnual:15,mpLop:1,pfCeiling:15000,pfRate:12,esicLimit:21000,esicEE:0\.75,esicER:3\.25,cutoff:24,geoRadius:150,wfhCap:4,hrWa:'919830000001',otMult:0,gpsMaxAccuracyM:100,realData:false,attendanceStartDate:null,payrollReady:true,photoEnabled:false\};/,
    'let POLICY={faceTh:' + jsLiteral(realPolicy.faceThreshold) + ',faceLive:' + jsLiteral(realPolicy.livenessMode) +
      ',demoMode:false,spoofMode:' + jsLiteral(realPolicy.spoofMode) + ',plAnnual:' + jsLiteral(realPolicy.plAnnual) + ',mpLop:1,pfCeiling:' + jsLiteral(realPolicy.pfCeiling) +
      ',pfRate:' + jsLiteral(realPolicy.pfRate * 100) + ',esicLimit:' + jsLiteral(realPolicy.esicLimit) +
      ',esicEE:' + jsLiteral(realPolicy.esicEeRate * 100) + ',esicER:' + jsLiteral(realPolicy.esicErRate * 100) +
      ',cutoff:24,geoRadius:150,wfhCap:' + jsLiteral(realPolicy.wfhMonthlyCap) + ',hrWa:' + jsLiteral(realPolicy.hrWhatsappNumber) + ',otMult:' + jsLiteral(realPolicy.otMultiplier) +
      ',gpsMaxAccuracyM:' + jsLiteral(realPolicy.gpsMaxAccuracyM) +
      ',realData:true,attendanceStartDate:' + jsLiteral(
        process.env.AP_ATTENDANCE_START_DATE && /^\d{4}-\d{2}-\d{2}$/.test(process.env.AP_ATTENDANCE_START_DATE) ? process.env.AP_ATTENDANCE_START_DATE : null
      ) + ',payrollReady:false,photoEnabled:' + require('./sql/apProfilePhotoSqlService').isProfilePhotoFeatureEnabled() + '};'
  );

  // SITES/ODA localStorage bug fix, widened to every real-backed variable
  // (direct instruction, 2026-12 - "server-templated real data shob shomoy
  // jitbe") - see apBridgeService.js's own neutralizeLocalStorageOverrides
  // header comment for the full explanation; applied identically here so
  // the console's own templated copy never lets a stale browser
  // localStorage override the real data above either.
  src = neutralizeLocalStorageOverrides(src);

  return {
    ok: true, script: src, access, empCount: emps.length, includeSalary,
    rvBridged: rv.length > 0, sitesBridged: sites.length > 0, hrUsersCount: hrUsers.length
  };
}

module.exports = {
  buildTemplatedConsoleScript, resolveConsoleEmployeeScope, buildConsoleEmps, buildHrUsers, SALARY_PERMISSIONS
};
