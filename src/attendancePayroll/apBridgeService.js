// AttendX "copy, don't rebuild" bridge (your own direct instruction,
// 2026-12). The demo's own engine (docs/attendance-payroll/
// Alcove_AttendX_Employee_App.html, extracted verbatim to
// public/attendx-demo/demo-engine.js) is served completely UNCHANGED -
// every function (evalDay, summ, coLedger, getDays, cycleStart, calendar,
// punchSheet, confirmPunch, odrSend, the face module, etc.) is byte-for-
// byte the demo's own code. The ONLY thing this file does is fill a few
// of the demo's own top-level DATA globals (ME, EMPS, PUNCHES, LEAVES,
// HOL/HOLT so far - more to follow) with real server data before the
// script is sent to the browser - never a function body.
//
// Why server-side templating, not a client-side bridge script: EMPS/HOL/
// HOLT are plain `const`/`let` array-or-object LITERALS in the demo's own
// source - they are never read from localStorage at all (only LEAVES/
// POLICY/DEPTS/RV/COAPP/HOL/HOLT/LADJ/HRUSERS/WISH/AUDIT go through
// persist()/restore(), and even those run synchronously at the very top
// of the SAME script, before any separately-loaded script could inject
// data in time). The only way to "fill the demo's own globals with real
// data" without touching a single function is to substitute these
// specific literal declarations with real JSON before the script ever
// reaches the browser - same effect as the demo's own restore(), just
// applied server-side instead of via localStorage.
const fs = require('fs');
const path = require('path');
const employeeService = require('../employeeService');
const punchService = require('./punchService');
const leaveRequestService = require('./leaveRequestService');
const apHolidaysService = require('./apHolidaysService');
const payCycleService = require('./payCycleService');

const ENGINE_TEMPLATE_PATH = path.join(__dirname, '..', '..', 'public', 'attendx-demo', 'demo-engine.js');

const TEAM_WINDOW_MAX = 20;

function jsLiteral(value) {
  // Demo source is plain JS (not JSON) but every value we substitute here
  // is itself a JSON-safe literal (string/number/boolean/null/array/object) -
  // JSON.stringify produces valid JS source for all of these.
  return JSON.stringify(value);
}

async function buildEmpsAndMgrMap(empCode) {
  const { employees } = await employeeService.getEmployeeData().catch(() => ({ employees: [] }));
  const me = (employees || []).find((e) => e.employeeId === empCode);
  const dept = me ? me.department : null;
  const colleagues = (employees || [])
    .filter((e) => e.status === 'ACTIVE' && (dept == null || e.department === dept))
    .slice(0, TEAM_WINDOW_MAX);
  if (me && !colleagues.some((e) => e.employeeId === me.employeeId)) colleagues.unshift(me);

  // Employee-wise HOD (2026-12 redesign, direct instruction - see
  // hodService.js's own header). ME's own real approver, and - if ME
  // manages anyone - ME's own real reports, must both be PRESENT in EMPS
  // (emp(id) is a plain EMPS.find lookup) for the demo's own l1Of()/
  // approverOf()/myTeam() to be able to resolve/list them at all - added
  // here regardless of department, since a real HOD-1 ID relation is
  // never bounded by a shared department (unlike the same-department
  // colleague window above, which is kept exactly as-is for its OWN,
  // unrelated existing purposes - team-overlap leave check, benchmark
  // averaging, Reports' department filter - never repurposed as a
  // stand-in for "my team" any more; see buildDepts's own header for how
  // these two are combined for l1Of/hasMgr/myDepts/myTeam).
  // Item 3 (2026-12, direct instruction): the effective approver - an HR
  // override if one exists (for the self-HOD/hod-not-found cases
  // hodService's own data can't resolve), else hodService's real HOD-1
  // ID data, exactly as before - never the raw HOD-1 ID alone, so an
  // employee HR has overridden sees the SAME approver here as AttendX
  // Manager mode's own server-side decide routes actually enforce.
  const effectiveApproverService = require('./effectiveApproverService');
  const myEff = me ? await effectiveApproverService.effectiveApproverOf(me.employeeId).catch(() => ({ empCode: null })) : { empCode: null };
  const myHod = myEff.empCode ? (employees || []).find((e) => e.employeeId === myEff.empCode) || null : null;
  const myReports = me ? await effectiveApproverService.teamOf(me.employeeId).catch(() => []) : [];
  const seen = new Set(colleagues.map((e) => e.employeeId));
  if (myHod && !seen.has(myHod.employeeId)) { colleagues.push(myHod); seen.add(myHod.employeeId); }
  myReports.forEach((r) => { if (!seen.has(r.employeeId)) { colleagues.push(r); seen.add(r.employeeId); } });

  const salaryService = require('./salaryService');
  const todayYmd = payCycleService.ymd(new Date());
  const cycleStart = payCycleService.ymd(payCycleService.cycleStartForDate(new Date()));
  const ruleVersionEngine = require('./ruleVersionEngine');

  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round) - same
  // batched-mget (salary) + fetch-once-and-thread (policy/ruleVersions)
  // pattern as apConsoleBridgeService.buildConsoleEmps's own identical fix.
  const colleagueCodes = colleagues.map((e) => e.employeeId);
  const grossByEmp = await salaryService.grossInForceBatch(colleagueCodes, cycleStart).catch(() => new Map());
  const allRuleVersions = await ruleVersionEngine.listVersions().catch(() => []);

  const emps = await Promise.all(colleagues.map(async (e) => {
    const gross = grossByEmp.has(e.employeeId) ? grossByEmp.get(e.employeeId) : null;
    const policy = await ruleVersionEngine.policyOf(e.employeeId, todayYmd, allRuleVersions).catch(() => null);
    return {
      id: e.employeeId,
      name: e.name || e.employeeId,
      desig: e.designation || '',
      dept: e.department || '',
      site: e.companyLocation || '',
      ou: e.companyLocation || '',
      co: e.company || '',
      gross: gross != null ? gross : 0,
      // mgr (2026-12 - employee-wise HOD redesign) - this employee's own
      // real HOD-1 ID (hodService's own source field), never the old
      // fuzzy reportingDoer-NAME match any more. NOT read by any
      // demo-engine.js function today (confirmed - DEPTS/l1Of below is
      // what's actually read for approver/manager logic) - kept here
      // only because EMPS already carried a `mgr` field and real,
      // exact-code data costs nothing to keep accurate.
      mgr: e.hodEmpCode || e.employeeId,
      // seed/late ONLY ever matter for the demo's own genSes() fallback -
      // used exclusively for a date with no real punch at all (see
      // getDaysRaw's own `const real=PUNCHES.some(...)` check, which the
      // demo's own code already prefers real data for whenever it
      // exists). Deterministic per employee (not random per page load),
      // never read for any date that has a real punch.
      seed: String(e.employeeId).split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 100,
      late: 0.15,
      ot: Boolean(policy && policy.otCO),
      tds: 0,
      doj: e.doj ? payCycleService.ymd(new Date(e.doj)) : '2020-01-01',
      dob: '1990-01-01'
    };
  }));
  return { emps, me, myHod, myReports };
}

async function buildPunchesFor(empCodes, opts) {
  const forEss = Boolean(opts && opts.forEss);
  const all = [];
  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): ONE
  // listRecords() fetch (the full punches table, already sorted desc by
  // serverTs) instead of one listForEmployee() call PER employee (each
  // of which was independently re-fetching and re-sorting the exact
  // same full table). Per-employee .slice(0,500) below replicates
  // listForEmployee's own `{limit:500}` cap exactly - same data, same
  // cap, same order, one store round-trip instead of N.
  const everyRecord = await punchService.listRecords().catch(() => []);
  for (const empCode of empCodes) {
    const rows = everyRecord.filter((r) => r.empCode === empCode).slice(0, 500);
    for (const r of rows) {
      all.push({
        id: r.id, emp: r.empCode, type: r.type,
        date: payCycleService.ymd(new Date(r.serverTs)), sd: r.shiftDate,
        ts: new Date(r.serverTs).toISOString(),
        lat: r.lat, lng: r.lng, acc: r.accuracyM,
        dist: r.distanceM, inside: r.mode === 'OFFICE', wfh: r.mode === 'WFH',
        mode: r.mode, odaId: r.outdoorAccessId, duty: r.duty, site: r.site,
        // Bug-fix (2026-12-15, direct instruction, privacy): an employee
        // must NEVER see their own face-match score/distance or the live
        // SFace verify status (not even bare "under_review"/"pending") -
        // those are HR/audit-only forensic signals. forEss strips both to
        // null/none here, at the single shared page-load bridge both the
        // ESS app and the HR console template from; the console call site
        // (apConsoleBridgeService.js) passes no opts, so HR's own view is
        // completely unchanged. `voided` is new either way - lets the ESS
        // client render "Punch not accepted" after an HR reject.
        face: forEss ? { demo: false } : { score: r.face ? r.face.score : null, dist: r.face ? r.face.dist : null, ms: 0, live: r.face ? r.face.live : 'passed', demo: false },
        device: 'Mobile', src: 'Face match + GPS',
        sface: forEss ? null : (r.sface ? { status: r.sface.status } : null),
        voided: Boolean(r.voided)
      });
    }
  }
  return all;
}

// RV - the demo's own versioned {SH (shifts), GRP (policies), ASG
// (assignments)} snapshot array. The REAL ruleVersionEngine.js was
// itself ported from this exact demo (see its own header comment) - its
// listVersions() already returns {shifts,policies,assignments,from,...}
// in the SAME shape, just different key names, so this is a rename, not
// a re-derivation.
async function buildRv() {
  const ruleVersionEngine = require('./ruleVersionEngine');
  const versions = await ruleVersionEngine.listVersions();
  return versions.map((v) => ({
    from: v.from,
    SH: v.shifts,
    GRP: v.policies,
    ASG: Object.fromEntries(Object.entries(v.assignments || {}).map(([empCode, a]) => [empCode, { grp: a.policyCode, sh: a.shiftOverride }])),
    on: new Date(v.changedAt).toISOString().slice(0, 10),
    by: v.changedBy || 'System'
  }));
}

// HOL/HOLT - the real holiday master (apHolidaysService / ap_holidays) in
// the demo's own {date:name}/{date:type} shape - the one source of truth,
// shared by the employee app's own templating above AND the WI console's
// write-hook afterWrite refetch (C14 group 2 - attendancePayrollRoutes.js's
// console-refresh/hol).
async function buildHolidays() {
  const holidays = await apHolidaysService.listHolidays().catch(() => []);
  const hol = {}; const holt = {};
  holidays.forEach((h) => { hol[h.date] = h.name; holt[h.date] = h.type; });
  return { hol, holt };
}

// SITES - the real office locations (officeLocationService, Phase 2),
// never the demo's own 5 fixed Kolkata addresses. Critical for the punch
// flow's own geofencing to mean anything real.
async function buildSites() {
  const officeLocationService = require('./officeLocationService');
  const records = await officeLocationService.listRecords().catch(() => []);
  // `id` rides alongside the demo's own n/lat/lng/r fields - never read by
  // any demo function (setSite/setRad/addSite/delSite/pinHere/nearestSite
  // all confirmed to only touch n/lat/lng/r/ru), but needed by the C14
  // group 3 console write-hooks to address a real server record (SITES is
  // positionally indexed in the demo's own data shape, with no id of its
  // own otherwise).
  return records.map((r) => ({ id: r.id, n: r.name, lat: r.lat, lng: r.lng, r: r.radiusM }));
}

// ODA (approved outdoor-duty access) / ODR (outdoor-duty requests) - real
// outdoorAccessService/outdoorRequestService data, scoped to the bridged
// department window (same empCodes as EMPS/PUNCHES/LEAVES above).
async function buildOutdoor(empCodes) {
  const outdoorAccessService = require('./outdoorAccessService');
  const outdoorRequestService = require('./outdoorRequestService');
  const allAccess = await outdoorAccessService.listRecords().catch(() => []);
  const oda = allAccess.filter((a) => empCodes.includes(a.empCode)).map((a) => ({
    id: a.id, emp: a.empCode, from: a.from, to: a.to, duty: a.duty, place: a.place, ref: a.ref,
    by: a.by, on: payCycleService.ymd(new Date(a.on)), revoked: a.revoked ? { at: payCycleService.ymd(new Date(a.revoked.at)), by: a.revoked.by } : null
  }));
  const allRequests = await outdoorRequestService.listRecords().catch(() => []);
  const odr = allRequests.filter((r) => empCodes.includes(r.empCode)).map((r) => ({
    id: r.id, emp: r.empCode, from: r.from, to: r.to, duty: r.duty, place: r.place, reason: r.reason,
    status: r.status, reqOn: new Date(r.reqOn).toISOString().slice(0, 16).replace('T', ' '),
    apFrom: r.apFrom, apTo: r.apTo, remark: r.remark
  }));
  return { oda, odr };
}

// FACES - registration STATUS only (registered: yes/no, since-when) -
// deliberately NEVER the real encrypted template/descriptor/thumbnail.
// The demo's own client-side face comparison (FACES[ME].d against a live
// descriptor, entirely in the browser) is exactly the design this whole
// project's own earlier handover explicitly rejected for the real app
// (DPDP Act 2023 - "the server re-verifies, a live descriptor is used
// in-memory and discarded, never trusted from the client"). Real face
// verification for an actual punch SAVE must still go through the
// existing, already-secure, server-side punchService/faceTemplateService
// path - wiring THAT redirect is the write-path bridge (not built in this
// increment - see PROGRESS_REPORT.md's own parity table, item C.6).
// DEPTS - per-ME, employee-wise view (2026-12 redesign, direct
// instruction after the AGE CHECK found Employee Data's own HOD-1 ID is
// a PER-EMPLOYEE fact, not a single per-department one - see
// hodService.js's own header; the old manual departmentService overlay
// this used to read is no longer used in production at all). The demo's
// own l1Of()/hasMgr()/myDepts()/myTeam()/approverOf() are ALL
// department-NAME-keyed (DEPTS.find/some/filter by `name`, never touched
// here - "copy, don't rebuild") - this can only ever make ONE "winner"
// HOD resolve per literal department name within one templated script.
// Built correctly for the ONE person this whole page is for (`me`),
// per direct instruction + its own test ("employee app's shown approver
// == server's real approver"):
//   - ME's own team (if ME manages anyone, effectiveApproverService.teamOf
//     via `myReports` - override-aware, not raw hodService): one entry PER
//     DISTINCT real department name among ME's real reports, hod=ME,
//     mgr=true - this is what makes hasMgr(ME)/myDepts(ME)/myTeam(ME)
//     correctly reflect ME's real, employee-wise (and override-aware)
//     reports, never a whole department.
//   - ME's own approver (effectiveApproverService.effectiveApproverOf via
//     `myHod` - override-aware, not raw hodService): one entry named
//     ME's own real department, hod=ME's own real HOD-1 ID, or no HOD
//     at all (empty string) when none resolves - the demo's OWN existing
//     approverOf()/l1Of() text ("HR (no HOD set)") already matches the
//     "Approval: HR" fallback asked for here, with zero function-body
//     changes needed.
//   - Listed AFTER ME's own team entries, deliberately: the demo's own
//     l1Of() already guards against self-approval (`x.hod!==id`), so
//     when ME's own department happens to share a name with one of
//     THEIR reports' departments, a report's own l1Of() correctly
//     matches ME's "my team" entry first (name match, hod=ME, hod!==
//     reportId - passes), while l1Of(ME) itself safely skips that same
//     entry (hod===ME===id, blocked by the demo's own guard) and falls
//     through to ME's own, separate approver entry.
//   - KNOWN, FLAGGED LIMITATION: a colleague in the bridged EMPS window
//     (the unrelated same-department colleague list in
//     buildEmpsAndMgrMap, kept for ITS OWN purposes) who is genuinely
//     someone ELSE's report (not ME's) can still appear in myTeam(ME) if
//     their own department name happens to coincide with one of ME's
//     "my team" entries above - a real, narrow gap inherent to the
//     demo's single-level, department-name-keyed data shape (one winner
//     HOD per literal name) that templating alone can't fully close;
//     out of scope for this round (buildDepts/approverOf only, per
//     direct instruction) - flagged for a future, dedicated team-view
//     fix rather than silently left unmentioned.
async function buildDepts(me, myHod, myReports) {
  if (!me) return [];
  const entries = [];
  const reportDeptNames = new Set((myReports || []).map((r) => String(r.department || '').trim()).filter(Boolean));
  reportDeptNames.forEach((name) => entries.push({ name, hod: me.employeeId, mgr: true }));
  entries.push({ name: String(me.department || '').trim(), hod: (myHod && myHod.employeeId) || '', mgr: Boolean(myHod) });
  return entries;
}

// PRIOR - real leave opening balances, keyed by employee code (direct
// instruction, 2026-12, "PRIOR fallback {PL:2} bondho"). No opening-
// balance import exists yet (handover item 7, still pending) - every
// real employee gets an explicit empty {} entry so demo-engine.js's own
// `PRIOR[empId]||{PL:2}` fallback (its single ALC1042:{PL:3} demo
// fixture, never touched - see this file's own header) can NEVER fire
// for a real employee code: an empty {} here is still truthy, so
// balances()'s own `pr[t]||0` correctly reads every leave type as a real
// 0 until item 7 lands and fills in a real per-employee value here.
function buildPrior(empCodes) {
  const prior = {};
  empCodes.forEach((c) => { prior[c] = {}; });
  return prior;
}

// LADJ - real HR-credited leave ledger adjustments (leaveService.js),
// scoped to this employee's own bridged department window (same reasoning
// as LEAVES/ODA/ODR above). Read-only here - LADJ.push() (HR crediting a
// new adjustment) is a WI-console action (Part B, not yet built), not
// something the employee app itself ever calls.
async function buildLadj(empCodes) {
  const leaveService = require('./leaveService');
  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): ONE
  // listLedger({}) call (no empCode -> the full ledger table, same
  // function, same sort order) instead of one call PER employee, each
  // independently re-fetching the exact same full table and filtering
  // server-side for just one empCode. Filtered in JS here instead.
  const want = new Set(empCodes);
  const allRows = await leaveService.listLedger({}).catch(() => []);
  const rows = allRows.filter((r) => want.has(r.empCode));
  return rows.map((r) => ({
    id: r.id, emp: r.empCode, type: r.type, days: r.days, remark: r.remark,
    by: r.by, on: payCycleService.ymd(new Date(r.at))
  }));
}

async function buildFaces(empCodes) {
  const faceTemplateService = require('./faceTemplateService');
  const faces = {};
  // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): ONE
  // batched mget (getMetaBatch) instead of one getMeta() call PER
  // employee.
  const metaByEmp = await faceTemplateService.getMetaBatch(empCodes).catch(() => new Map());
  for (const empCode of empCodes) {
    const meta = metaByEmp.get(empCode) || null;
    if (meta) {
      // by/q feed demo-engine.js's V.faces row() meta text ("<by> ·
      // <date> · quality <q>%") - before this, neither was ever set here,
      // so that text always rendered "undefined · <date>" (bug C1, 2026-12).
      const latestTemplate = meta.templates && meta.templates.length
        ? meta.templates[meta.templates.length - 1]
        : null;
      // sfaceOk (2026-12, direct instruction - dual-template server
      // endpoint work, mandatory before go-live) - true once a REAL SFace
      // embedding has been computed from an uploaded photo (single or
      // bulk registration), never just because a face-api template
      // exists. Feeds demo-engine.js's "Re-register needed" tag/filter so
      // HR can find every employee registered before this wiring existed
      // (who has a working face-api template but no server-side SFace
      // verification template at all) and have them re-register.
      faces[empCode] = {
        demo: false,
        on: payCycleService.ymd(new Date(meta.registeredAt)),
        by: meta.registeredBy || 'HR',
        q: latestTemplate && latestTemplate.quality != null ? latestTemplate.quality : null,
        sfaceOk: Array.isArray(meta.sfaceTemplates) && meta.sfaceTemplates.length > 0
      };
    }
  }
  return faces;
}

// Real-backed demo globals (ME/EMPS/PUNCHES/LEAVES/HOL/HOLT/RV/SITES/ODA/
// ODR/FACES/DEPTS/LADJ/PRIOR/POLICY/HRUSERS) are all templated with real
// server data above - but the demo's own client-side persist()/restore()
// pair, plus two standalone per-key restores (SITES/ODA's own inline
// try/catch, sitting right after each one's own declaration) and a
// cross-tab 'storage' event re-read of FACES, would otherwise silently
// overwrite that real data with whatever a browser's own stale
// localStorage happens to hold from an earlier demo visit - live bug
// found 2026-12 (SITES/ODA only), then widened per direct instruction
// ("shob variable check koro, shudhu SITES/ODA na" - check every
// variable, not just SITES/ODA) and found to ALSO affect LEAVES/POLICY/
// DEPTS/HOL/HOLT/RV/LADJ/HRUSERS/AUDIT (all folded back in from the same
// `attendx_core4` blob by restore() on every single page load) and
// PUNCHES (restore()'s own separate `rd()` re-read). COAPP/WISH are the
// only two fields in that blob with no real server equivalent at all
// (explicitly deferred/local-only - see apConsoleBridgeService.js's own
// "Wish/setWish lukano" comment) - restore() is narrowed to touch ONLY
// these two going forward, never any of the real-backed fields above.
// "Server-templated real data always wins" (direct instruction) - applied
// as the LAST step on every templated copy (console + employee app),
// after every individual var substitution above:
//   1. restore() is narrowed to COAPP/WISH only.
//   2. SITES'/ODA's own standalone inline restores (outside restore(),
//      never reached by the declaration-replacing regexes above - this is
//      the exact original live bug) are removed outright.
//   3. The 'storage' event listener's own FACES-specific re-read (a
//      second, independent path to the same bug class, reachable only
//      with another browser tab open) is removed the same way.
//   4. Every stale key this used to read is explicitly deleted on load
//      (direct instruction, "purono stale localStorage key muche dao") -
//      so a browser that visited an earlier demo build never has a stale
//      value sitting around to confuse a future debugging session, even
//      though steps 1-3 above already make them inert either way.
function neutralizeLocalStorageOverrides(src) {
  src = src.split(
    "try{const sv=JSON.parse(localStorage.getItem('attendx_sites')||'null');if(Array.isArray(sv)&&sv.length)SITES=sv}catch(_){}"
  ).join('');
  src = src.split(
    "try{const ov=JSON.parse(localStorage.getItem('attendx_oda')||'null');if(Array.isArray(ov))ODA=ov}catch(_){}"
  ).join('');
  src = src.split(
    "function restore(){try{const o=JSON.parse(localStorage.getItem('attendx_core4')||'null');if(!o)return;if(o.LEAVES){LEAVES=o.LEAVES;LID=Math.max(LID,...LEAVES.map(l=>+l.id||0))}if(o.POLICY){Object.assign(POLICY,o.POLICY);if(POLICY.faceLive!=='ai'&&POLICY.faceLive!=='ai_strict'){POLICY.faceLive='ai'}POLICY.faceLiveV2=1}if(o.DEPTS)DEPTS=o.DEPTS;if(o.HOL)HOL=o.HOL;if(o.HOLT)HOLT=o.HOLT;if(o.RV&&o.RV.length){RV=o.RV;syncRV()}if(o.COAPP)COAPP=o.COAPP;if(o.LADJ)LADJ=o.LADJ;if(o.HRUSERS)HRUSERS=o.HRUSERS;if(o.WISH)WISH=o.WISH;if(o.AUDIT)AUDIT=o.AUDIT}catch(_){}\n" +
    " const rd=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k)||'null');return Array.isArray(v)?v:d}catch(_){return d}};SITES=rd('attendx_sites',SITES);ODA=rd('attendx_oda',ODA);ODR=rd('attendx_odr',ODR);PUNCHES=rd('attendx_punches',PUNCHES)}"
  ).join(
    "function restore(){try{const o=JSON.parse(localStorage.getItem('attendx_core4')||'null');if(!o)return;if(o.COAPP)COAPP=o.COAPP;if(o.WISH)WISH=o.WISH}catch(_){}}"
  );
  src = src.split(
    "window.addEventListener('storage',e=>{if(e.key&&e.key.startsWith('attendx_')&&e.key!=='attendx_me'&&e.key!=='attendx_hruser'){if(e.key==='attendx_faces'){try{FACES=JSON.parse(e.newValue||'{}')}catch(_){}}restore();render()}});"
  ).join(
    "window.addEventListener('storage',e=>{if(e.key&&e.key.startsWith('attendx_')&&e.key!=='attendx_me'&&e.key!=='attendx_hruser'){restore();render()}});"
  );
  src = src.split("restore();if(!emp(ME))ME='ALC1042';").join(
    "try{['attendx_sites','attendx_oda','attendx_odr','attendx_punches','attendx_faces'].forEach(function(k){localStorage.removeItem(k)})}catch(_){}\nrestore();if(!emp(ME))ME='ALC1042';"
  );
  return src;
}

// Builds the templated engine script for ONE logged-in employee -
// substitutes ME/EMPS/PUNCHES/LEAVES/HOL/HOLT/RV/SITES/ODA/ODR/FACES/
// DEPTS/LADJ/PRIOR/POLICY with real data (RV/SITES only when something
// real is actually configured, else the demo's own fixture is kept so
// the engine never gets an empty/nonsensical array) - see this
// function's own inline comments for which fields of each, and
// PROGRESS_REPORT.md's own parity table for the full history.
async function buildTemplatedEngineScript(empCode) {
  // ESS LIVE POLISH item 2 (2026-12, Owner decision #3) - Server-Timing
  // instrumentation. Real wall-clock durations (process.hrtime.bigint(),
  // monotonic, never Date.now()) around the SAME three phases the perf-fix
  // comment below already documents - never a NEW sequential await, just
  // timestamps bracketing work that already happens. "sheets"/"sql" can't
  // be honestly split further: the Promise.all batch below is a genuine
  // mix of Sheets/SQL/KV-backed calls that all run CONCURRENTLY (that's
  // the whole point of the fix) - timing each sub-call separately while
  // they overlap would double-count wall-clock time, not add real
  // information. So this reports the real phases instead: empsMap (the one
  // sequential Sheets-backed directory/manager-chain fetch before the
  // batch), parallel (the concurrent Sheets+SQL+KV batch itself - this is
  // what the item 2 fix changed from sequential to Promise.all), substitute
  // (pure in-process string templating, no I/O), and total.
  const t0 = process.hrtime.bigint();
  const msSince = (from) => Number(process.hrtime.bigint() - from) / 1e6;

  let src = fs.readFileSync(ENGINE_TEMPLATE_PATH, 'utf8');

  const { emps, me, myHod, myReports } = await buildEmpsAndMgrMap(empCode);
  const tEmpsMap = process.hrtime.bigint();
  const empCodes = emps.map((e) => e.id);
  // PERF FIX (2026-12, ESS live polish item 2 - root cause of the reported
  // "12-15s blank screen after OTP verify") - every one of these used to be
  // its own sequential `await` (buildPunchesFor, leaveRequestService.
  // listRecords, buildHolidays, buildRv, buildSites, buildOutdoor,
  // buildFaces, buildDepts, buildLadj, policyService.getPolicy - ~10 real
  // Sheets/SQL/KV round-trips back to back), even though NONE of them
  // depends on another's result here - only on empCodes/me/myHod/myReports,
  // already resolved above. Measured directly (scripts/check-attendx-
  // bridge-perf.js, against the local test store): the old sequential form
  // takes roughly as long as the SUM of every call; this parallel form
  // takes roughly as long as the SLOWEST single call. Same "parallel-start,
  // never a further sequential await" rule FACE_SECURITY.md's own punch-
  // performance-budget section already states for the punch flow - applied
  // here to the login->Home bridge instead. Same data, same per-call
  // fallbacks, same values substituted into src below - a pure concurrency
  // change, zero behavior change.
  const wantLeaveCodesAx = new Set(empCodes);
  const policyService = require('./policyService');
  const [
    punches,
    allLeaveRowsAx,
    { hol, holt },
    rv,
    sites,
    { oda, odr },
    faces,
    depts,
    ladj,
    realPolicy
  ] = await Promise.all([
    buildPunchesFor(empCodes, { forEss: true }),
    // N+1 FIX (2026-12, pilot-blocking - real-SQL latency round): ONE
    // listRecords() fetch instead of one listForEmployee() call PER
    // employee - see buildPunchesFor's own comment above for the same
    // pattern applied to punches.
    leaveRequestService.listRecords().catch(() => []),
    buildHolidays(),
    // Both fall back to the demo's own fixture (never inject an empty/null
    // array - RV=[]/SITES=[] would make the demo's own rv()/nearestSite()
    // throw or behave nonsensically) when there's genuinely nothing real
    // configured yet, or the fetch itself fails.
    buildRv().catch(() => []),
    buildSites().catch(() => []),
    buildOutdoor(empCodes).catch(() => ({ oda: [], odr: [] })),
    buildFaces(empCodes).catch(() => ({})),
    buildDepts(me, myHod, myReports).catch(() => []),
    buildLadj(empCodes).catch(() => []),
    policyService.getPolicy().catch(() => policyService.DEFAULT_POLICY)
  ]);
  const tParallel = process.hrtime.bigint();
  const leaveRows = allLeaveRowsAx.filter((l) => wantLeaveCodesAx.has(l.empCode));
  const leaves = leaveRows.map((l) => ({
    id: l.id, emp: l.empCode, type: l.type, ses: l.session, from: l.from, to: l.to, days: l.days,
    reason: l.reason, plan: l.workPlan,
    status: l.status, applied: payCycleService.ymd(new Date(l.appliedAt)),
    trail: (l.trail || []).map((t) => ({ s: t.s, by: t.by, at: new Date(t.at).toLocaleString('en-IN') }))
  }));
  const prior = buildPrior(empCodes);

  // ME - the one real employee this whole page is for. Never read from
  // localStorage at all now (a cleaner, more robust substitute for the
  // demo's own IIFE, which only ever existed to read a DEMO-chosen user
  // out of localStorage for its own "switch employee" picker).
  src = src.replace(
    /let ME=\(\(\)=>\{[\s\S]*?\}\)\(\);/,
    'let ME=' + jsLiteral(empCode) + ';'
  );
  // EMPS - ends right before the next real statement, `const UPPER=`.
  src = src.replace(
    /const EMPS=\[[\s\S]*?\];\nconst UPPER=/,
    'const EMPS=' + jsLiteral(emps) + ';\nconst UPPER='
  );
  // PUNCHES - a single line in the source (its own restore is inline,
  // not via the shared persist()/restore() pair).
  src = src.replace(
    /let PUNCHES=\[\];try\{PUNCHES=JSON\.parse\(localStorage\.getItem\('attendx_punches'\)\|\|'\[\]'\)\}catch\(_\)\{\}/,
    'let PUNCHES=' + jsLiteral(punches) + ';'
  );
  // LEAVES - real for this employee + department colleagues; every OTHER
  // demo fixture employee (outside this department) keeps no leave rows
  // at all once EMPS itself is narrowed to just this department above,
  // so there is nothing stale left over to show.
  src = src.replace(
    /let LEAVES=\[[\s\S]*?\];/,
    'let LEAVES=' + jsLiteral(leaves) + ';'
  );
  // HOL/HOLT - the real holiday master (apHolidaysService / ap_holidays),
  // never the demo's own fixed 2026 sample list.
  src = src.replace(
    /let HOLT=\{[\s\S]*?\};let HOL=\{[\s\S]*?\};/,
    'let HOLT=' + jsLiteral(holt) + ';let HOL=' + jsLiteral(hol) + ';'
  );
  // RV - the real, versioned shift/policy/assignment snapshot
  // (ruleVersionEngine.js) - CRITICAL for shift timing/late/grace/comp-
  // off math to reflect the real company's own rules rather than the
  // demo's own HO/SALES/SITE sample. Skipped (keeps the demo's own
  // fixture) only if nothing real exists yet at all.
  if (rv.length) {
    src = src.replace(
      /let RV=\[\{from:'2000-01-01',SH:clone\(SH0\),GRP:clone\(GRP0\),ASG:clone\(ASG0\),on:'2026-04-01',by:'System'\}\];/,
      'let RV=' + jsLiteral(rv) + ';'
    );
  }
  // SITES - the real office locations (officeLocationService) - CRITICAL
  // for the punch flow's own geofencing to check against real addresses,
  // not the demo's 5 fixed Kolkata sites. Skipped (keeps the demo's own
  // fixture) only if no real office location is configured yet at all.
  if (sites.length) {
    src = src.replace(
      /let SITES=\[\{n:'The Curve[\s\S]*?\}\];/,
      'let SITES=' + jsLiteral(sites) + ';'
    );
  }
  // ODA/ODR - real outdoor-duty access/requests (outdoorAccessService/
  // outdoorRequestService), scoped to this employee's own bridged
  // department window - same reasoning as LEAVES above (every OTHER demo
  // fixture employee outside this department has nothing stale left to
  // show once EMPS itself is narrowed).
  src = src.replace(
    /let ODA=\[[\s\S]*?\];\nlet ODR=/,
    'let ODA=' + jsLiteral(oda) + ';\nlet ODR='
  );
  src = src.replace(
    /let ODR=\[[\s\S]*?\}\];\ntry\{const rv=JSON\.parse\(localStorage\.getItem\('attendx_odr'\)\|\|'null'\);if\(Array\.isArray\(rv\)\)ODR=rv\}catch\(_\)\{\}/,
    'let ODR=' + jsLiteral(odr) + ';'
  );
  // FACES - registration STATUS only, never a real template/descriptor -
  // see buildFaces's own header for why.
  src = src.replace(
    /let FACES=\{\};try\{FACES=JSON\.parse\(localStorage\.getItem\('attendx_faces'\)\|\|'\{\}'\)\}catch\(_\)\{FACES=\{\}\}/,
    'let FACES=' + jsLiteral(faces) + ';'
  );
  // DEPTS - real department/HOD/manager-access, 100% Employee-Data-derived
  // via hodService.js (never the old, unused departmentService.js overlay).
  // Always real, like EMPS/LEAVES/PUNCHES above - see buildDepts's own header.
  src = src.replace(
    /let DEPTS=\[\{name:'Finance',hod:'ALC1001',mgr:true\},\{name:'Projects',hod:'ALC1001',mgr:true\},\{name:'Design',hod:'ALC1001',mgr:true\},\{name:'Sales & CRM',hod:'ALC1096',mgr:true\},\{name:'HR',hod:'',mgr:false\}\];/,
    'let DEPTS=' + jsLiteral(depts) + ';'
  );
  // LADJ - real HR-credited leave ledger adjustments (leaveService.js),
  // scoped to the same bridged department window as LEAVES/ODA/ODR.
  src = src.replace(
    /let LADJ=\[\{id:1,emp:'ALC1113',type:'BL',days:4,remark:'Bereavement – father \(event 04 Nov 2026\)',by:'HR Admin',on:'2026-11-06'\},\{id:2,emp:'ALC1108',type:'ML',days:4,remark:'Own marriage on 13 Dec 2026 – one-time credit',by:'HR Admin',on:'2026-11-25'\}\];/,
    'let LADJ=' + jsLiteral(ladj) + ';'
  );
  // PRIOR - real leave opening balances (see buildPrior's own header for
  // why every real employee gets an explicit empty {} entry here).
  src = src.replace(
    /const PRIOR=\{ALC1042:\{PL:3\}\};/,
    'const PRIOR=' + jsLiteral(prior) + ';'
  );
  // POLICY - your own direct instruction (C.8 + "remaining globals"):
  // demoMode is gated to AP_LOCAL_STORE as before (the demo's own "Demo
  // only · simulate match" button / random seed-based fake punch
  // generation must only ever be reachable there). Of the OTHER fields,
  // only the ones with a genuine real-server equivalent (policyService.js)
  // are bridged - faceTh/faceLive (used server-side for the real punch
  // verify too) and the payroll constants (pf/esic/wfhCap), scaled from
  // policyService's own fraction shape (0.12) to the demo's own percentage-
  // number shape (12). Console Phase 2 write-hooks (2026-12) added real
  // fields for plAnnual/otMult/hrWa too (policyService.DEFAULT_POLICY's
  // own comment explains why their defaults match these exact literals
  // byte-for-byte) - `mpLop`/`cutoff`/`geoRadius` still have NO real
  // configurable field anywhere in this codebase (flagged, not guessed;
  // the demo's own cutoff input is `disabled`, geoRadius/mpLop have no
  // setPol() UI at all) - they stay the demo's own fixture values.
  // FACE_SECURITY.md #5 (GPS accuracy minimum, 2026-12) - gpsMaxAccuracyM IS
  // a real field too (the client-side pre-check in getLoc()/fvSync() reads
  // this to warn the employee before they even attempt the scan), so it's
  // always the current real ceiling, never a stale guess - the server's own
  // punchService.js check stays the sole AUTHORITY regardless (a bypassed/
  // stale client value can never let a bad fix through server-side).
  const apStore = require('./apStore');
  // policyService already required above (realPolicy is now fetched as
  // part of the parallel Promise.all batch, PERF FIX 2026-12) - reused here
  // only for its DEFAULT_POLICY constant, not re-required.
  // CRITICAL SECURITY FIX (2026-12 - see PROGRESS_REPORT.md "Round 12"):
  // this used to be ONLY `apStore.isLocalStoreEnabled()`, so if
  // AP_LOCAL_STORE ever got set to '1' in a real deployment (a leftover env
  // var, a copy-paste from a .env file - that mistake is exactly what this
  // line can never be trusted to rule out on its own), the "Demo only ·
  // simulate match" button would render in PRODUCTION, bypassing every real
  // face/anti-spoof/GPS check entirely with a single tap. Every other
  // local-dev-only gate in this feature (employeeAuthService.devModeEnabled)
  // already combines BOTH checks - this one didn't, and that gap is the
  // most likely explanation for how a punch succeeded with no real face
  // check at all. NODE_ENV==='production' now always wins, exactly like
  // every other dev-only gate in this feature.
  const demoModeAllowed = apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
  // debugPunch (FACE PUNCH BUG FIX, 2026-12) - bridges the exact same real
  // gate punchService.debugPunchEnabled() already enforces server-side (the
  // server never even INCLUDES a `debug` field in its response unless this
  // is true) - gates the client's own debug panel the same way demoMode
  // gates "Demo only · simulate match": never present outside AP_DEBUG_PUNCH
  // + non-production, not even as a hidden/disabled element.
  //
  // localTest (REGRESSION FIX, 2026-12, direct instruction - found live) -
  // a SEPARATE flag, bridging apStore.isLocalStoreEnabled() directly
  // (AP_LOCAL_STORE=1), deliberately independent of debugPunch/
  // AP_DEBUG_PUNCH. Briefly, incorrectly conflated onto the same
  // debugPunch flag when the calibration-panel fix landed, which silently
  // blocked the desktop-punch/virtual-camera exemptions for an ordinary
  // local dev run (AP_LOCAL_STORE=1, AP_DEBUG_PUNCH unset) - a real
  // regression, confirmed live. gates ONLY those two local-dev
  // conveniences (punchSheet's mobile-UA check, startCam's virtual-camera
  // check) - never the debug/calibration panel, which stays on
  // debugPunch alone.
  const debugPunchAllowed = punchService.debugPunchEnabled();
  // Same belt-and-braces NODE_ENV!=='production' guard as demoModeAllowed
  // just above (and for the exact same reason, per that fix's own
  // comment) - AP_LOCAL_STORE alone must never be trusted on its own.
  const localTestAllowed = apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production';
  // realPolicy - fetched above as part of the parallel Promise.all batch
  // (PERF FIX 2026-12), no longer a separate sequential await here.
  // NO-FAKE-ATTENDANCE FIX (item C2, 2026-12, direct instruction, live
  // incident AR000356) - realData:true is injected for EVERY real,
  // authenticated employee session, unconditionally (never gated on local/
  // production like demoModeAllowed above) - it's what tells getDaysRaw()
  // to never run the synthetic session generator for a day with no real
  // punch, regardless of environment. attendanceStartDate (AP_ATTENDANCE_
  // START_DATE, a simple deployment-time constant - no HR-editable UI yet,
  // same posture as mpLop/cutoff/geoRadius's own already-accepted gap)
  // additionally distinguishes "genuinely absent" from "not tracked yet"
  // for a working day before the company's own pilot/go-live date. A
  // malformed env value is never trusted - falls back to null (no start-
  // date distinction, every pre-punch working day is treated as a real
  // Absent) rather than silently misparsing a bad date.
  const startDateRaw = process.env.AP_ATTENDANCE_START_DATE;
  const attendanceStartDate = startDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(startDateRaw) ? startDateRaw : null;
  // payrollReady:false (Payroll Phase 2 isn't built yet, direct instruction,
  // 2026-12) - hides the Payslip quick-action + every LOP "≈ ₹" salary-
  // impact estimate in the real ESS app (the LOP DAY COUNT itself stays
  // real and visible - only the monetary estimate, which needs real gross-
  // salary wiring this codebase doesn't have yet, is hidden). A hardcoded
  // literal, not an env var - flip to true once Payroll Phase 2 ships.
  const payrollReady = false;
  // ESS LIVE POLISH item 4 (2026-12, Owner decision #2) - photoEnabled:
  // the ONE flag gating the whole profile-photo feature (old localStorage
  // stand-in AND the new real SQL-backed wiring) out of the live build,
  // off by default. Deliberately NOT forced off by NODE_ENV (unlike
  // demoModeAllowed/debugPunchAllowed above) - this is a real feature,
  // meant to eventually go live in production too, once the Owner
  // explicitly sets AP_ESS_PROFILE_PHOTO_ENABLED=1 there. The ONE place
  // this env var is read - apProfilePhotoSqlService.isProfilePhotoFeatureEnabled()
  // is the single source of truth every other caller (the route handlers
  // in attendxRoutes.js/attendancePayrollRoutes.js) goes through too.
  const apProfilePhotoSqlService = require('./sql/apProfilePhotoSqlService');
  const photoEnabled = apProfilePhotoSqlService.isProfilePhotoFeatureEnabled();
  src = src.replace(
    /let POLICY=\{faceTh:0\.5,faceLive:'ai',demoMode:true,debugPunch:false,localTest:false,spoofMode:'shadow',plAnnual:15,mpLop:1,pfCeiling:15000,pfRate:12,esicLimit:21000,esicEE:0\.75,esicER:3\.25,cutoff:24,geoRadius:150,wfhCap:4,hrWa:'919830000001',otMult:0,gpsMaxAccuracyM:100,realData:false,attendanceStartDate:null,payrollReady:true,photoEnabled:false\};/,
    'let POLICY={faceTh:' + jsLiteral(realPolicy.faceThreshold) + ',faceLive:' + jsLiteral(realPolicy.livenessMode) +
      ',demoMode:' + demoModeAllowed + ',debugPunch:' + debugPunchAllowed + ',localTest:' + localTestAllowed + ',spoofMode:' + jsLiteral(realPolicy.spoofMode) + ',plAnnual:' + jsLiteral(realPolicy.plAnnual) + ',mpLop:1,pfCeiling:' + jsLiteral(realPolicy.pfCeiling) +
      ',pfRate:' + jsLiteral(realPolicy.pfRate * 100) + ',esicLimit:' + jsLiteral(realPolicy.esicLimit) +
      ',esicEE:' + jsLiteral(realPolicy.esicEeRate * 100) + ',esicER:' + jsLiteral(realPolicy.esicErRate * 100) +
      ',cutoff:24,geoRadius:150,wfhCap:' + jsLiteral(realPolicy.wfhMonthlyCap) + ',hrWa:' + jsLiteral(realPolicy.hrWhatsappNumber) + ',otMult:' + jsLiteral(realPolicy.otMultiplier) +
      ',gpsMaxAccuracyM:' + jsLiteral(realPolicy.gpsMaxAccuracyM) +
      ',realData:true,attendanceStartDate:' + jsLiteral(attendanceStartDate) + ',payrollReady:' + payrollReady + ',photoEnabled:' + photoEnabled + '};'
  );

  src = neutralizeLocalStorageOverrides(src);

  // ESS LIVE POLISH item 2 (2026-12, Owner decision #3) - see the timing
  // comment at the top of this function for what each phase means and why
  // "sheets"/"sql" aren't split further. All durations in ms, measured with
  // process.hrtime.bigint() (monotonic - immune to system clock adjustment).
  const timing = {
    empsMap: msSince(t0),
    parallel: Number(tParallel - tEmpsMap) / 1e6,
    substitute: msSince(tParallel),
    total: msSince(t0)
  };

  return {
    script: src, me, emps, demoModeAllowed,
    rvBridged: rv.length > 0, sitesBridged: sites.length > 0,
    odaCount: oda.length, odrCount: odr.length, facesCount: Object.keys(faces).length,
    deptsCount: depts.length, ladjCount: ladj.length,
    timing
  };
}

module.exports = {
  buildTemplatedEngineScript, buildEmpsAndMgrMap, buildPunchesFor, buildDepts, buildLadj, buildPrior,
  buildRv, buildSites, buildOutdoor, buildFaces, buildHolidays, jsLiteral, ENGINE_TEMPLATE_PATH,
  neutralizeLocalStorageOverrides
};
