# Attendance & Payroll / AttendX — Progress Report

Tumi baire chhile, ei shomoy-e autonomously kaj kore giye total 15-ta commit korechi, ordering-e. Kono push/merge-to-main/deploy hoyni. Branch: `feature/attendance-payroll`.

## ⚠ Round 3 — NOTUN APPROACH ("copy, rebuild na") — eita ekta BOHUT boro scope, ekhono chalche

Tomar shesh message-ta ("AMI DEMO-R SOB KICHU HUBOHU CHAI") ager shob message-er cheye onek, onek boro — ekta full bridge architecture + WI console-er shomporno feature-parity rebuild (notun demo file, WI_Attendance_Payroll_Console.html, ja ami ekhono shuru-i kori ni) + shared payroll engine extraction + pixel-diff test infrastructure, ekshathe. Eta honest bhabe bolchi: eta ekta multi-day professional engineering project-er scope, ekta single session-e "100% PASS, shob kichu" porjonto pouche jawa realistic na. Ami থামini — kaj kore jacchi, commit kore jacchi, ar EKHANE PASS/FAIL table-e thik jauga ache seta sposhto likhchi, "shob hoye geche" na bole.

**Ja PROVEN + kaj korche (eita boro breakthrough):**
- Demo-r NIJER HTML/CSS/JS (`docs/attendance-payroll/Alcove_AttendX_Employee_App.html`) byte-for-byte extract kore `public/attendx-demo/`-e rakha hoyeche (demo.css, demo-body.html, demo-engine.js) — ekta class/size/color/icon/label/flow-o bodlano hoyni.
- `src/attendancePayroll/apBridgeService.js` — server-side templating: demo-engine.js serve korar age, ME/EMPS/PUNCHES/LEAVES/HOL/HOLT (ei 6-ta global) real server data diye bhore deoya hoy, demo-r kono FUNCTION (evalDay/summ/coLedger/getDays/cycleStart/calendar/punchSheet/confirmPunch/odrSend/genSes/face module) na chuye.
- **Keno client-side bridge na, server-side templating** — EMPS/HOL/HOLT demo-r code-e plain literal (localStorage theke kokhono poreni), ar LEAVES-er moto localStorage-backed global-o SHOB EKই script-er top-e synchronously restore hoy, alada script asar age-i. Tai real data bhorar ekমাত্র upay: script browser-e pouchanor AGE, ei literal-gulo server-e replace kore deoya.
- Live test kore dekhano hoyeche (screenshot soho): real employee login kore, real demo dashboard-e nijer real naam/avatar/department dekha geche.
- `POLICY.demoMode` (demo-r nijer "Demo only · simulate match" button-er flag) ekhon `AP_LOCAL_STORE=1` chhara shob somoy `false` — security-critical piece-ta gate kora.
- Test: `check-attendance-payroll-bridge.js` 21/21, `check-attendance-payroll-phase3.js`-e notun route test soho. Full gate 68/68 clean, proti commit-er age.
- Commit: `b4a8528` (bridge core), `23050e7` (demoMode gate), `01e687a` (RV+SITES), `b65bd1f` (ODA/ODR+FACES)

**Ja EKHONO BAKI (boro, sposhto PASS/FAIL hishebe niche):** dekho "Round 3 parity table" section-e.

### ⚠ EKTA JINIS tomar nijer DUI rule-er modhye conflict kore — flag korchi, scope question na, ekta security/safety decision

Rule 6 bole: `confirmPunch` (ar onyanyo engine function) bodlabe na. Rule 8 bole: real punch save real server-e jabe. Kintu demo-r NIJER `confirmPunch()` punch-ta ENTIRELY BROWSER-E save kore (`PUNCHES.push(p);savePunches();`) — kono server verification chara. Ei project-er ONEK age-er (ei AttendX feature-er shuru-r) nijer rule/handover-e bola chhilo: biometric face-match-er REAL decision shudhu SERVER-e hobe (DPDP Act 2023 compliance) — live face descriptor kokhono client-e trust kora jabe na, shudhu server re-verify kore. Demo-r nijer client-only trust model eta follow kore na (eta ekta DEMO, real security-er dorkar chhilo na).

**Tai `confirmPunch()`-ke na chhuye, real punch save-o server-side verify korano — duto-i ekshathe EKebare possible na.** Ami ekhono kono dikke decide kori ni — ei NIRDIST point-ta tomar nijer call, "kon demo feature banabo" moto scope question na, eta ekta security-model decision:
- **(a)** Demo-r client-trust model-i rakho AttendX bridge-e (punch "save" hobe browser-e-i, server verification chhara) — simpler, kintu real security guarantee kome jay ei ekta flow-e.
- **(b)** `confirmPunch()`-er ঠিক SAVE POINT-ta (`PUNCHES.push(p);savePunches();` — eta function-er ekebare SHESH 2-ta line) ekta REAL server call-e redirect koro (already-built, secure `POST /api/attendx/punch` use kore) — eta `confirmPunch`-er বডি-r ekta choto অংশ bodlano hobe, rule 6-er letter technically bhangbe, kintu project-er nijer older security rule rokkha hobe.

Ami **(b)**-ke recommend korchi (security-first), kintu eta tomar decision — ei ekta point chhara, baki shob kaj continue korchi.

### Round 3 parity table (tomar nijer 13-point spec onujayi, A/B/C/D)

| # | Item | Status | Note |
|---|---|---|---|
| A.1 | Employee app HTML/CSS/JS hubohu copy | 🟡 PARTIAL | Shell+CSS+engine byte-for-byte copied ar serve hocche. Login flow-ta demo-te nei bole purono UI-r login screen-i real entry point (necessary adaptation, demo-r nijer kono logic na). |
| A.1 | Data globals real | 🟡 PARTIAL (14/16, baki 2-ta deliberately deferred + 1-ta architectural mismatch) | ME/EMPS/PUNCHES/LEAVES/HOL/HOLT/RV/SITES/ODA/ODR/FACES(status)/**DEPTS/LADJ/POLICY(7 real field)** real. **HRUSERS/WISH/AUDIT** deliberately demo fixture-i rakha — ei tinta purapuri WI-console-only view (HR team access, greeting templates, Audit Trail page) — AttendX employee app kono screen-e kokhono porena, tai Part B-r age bridge kora-r kono value nei, Part B-tei hobe. **COAPP** architectural mismatch (niche dekho) — bridge kora hoyni, deliberately. |
| A.2 | Purono AttendX UI file unused report | ✅ DONE | `public/js/attendx.js`-er home/attendance/analytics/etc. screens, `public/css/attendx.css`, `src/views/attendx.html` — shob UNUSED ekhon (delete kori ni). Login screen active ache (A.1 dekho). |
| B.3-5 | WI console section (demo-r sob view, WI-styled) | ❌ NOT STARTED | `WI_Attendance_Payroll_Console.html` ekhono porini/analyze kori ni. Eta Part A-r SAME size-er (ba boro) ekta ALADA major undertaking. |
| C.6 | apBridge.js (data bridge, engine function untouched) | 🟡 PARTIAL (READ 11 global + WRITE: leave/WFH, punch, ODR — shob proven; ODA/SITES baki) | READ direction (server→demo): 11-ta global. WRITE direction: LEAVES (leave/WFH apply) — **ekhon GENUINELY fixed** (dekho "Round 4" section-er "ODA/ODR write-path DONE" — age-er "proven" dabi bhul chhilo, ekta real `before`-snapshot bug-er karone kono leave kokhono server-e jayni, ei round-e dhora pore fix kora hoyeche, live Playwright-e re-verified). **Punch write-path DONE** — SECURITY-FIRST decision onujayi `confirmPunch()`/`faceLoop()`-e minimal, approved change. **ODR write-path EKHON DONE** — `saveOdr`-er declaration style minimal change kore (const arrow → function) window-expose kora hoyeche, `apBridgeWrite.js`-e `wrapSaveOdr()` diye real `POST /api/attendx/outdoor-requests`-e jay, live Playwright-e proven (real record created, server id soho). ODA (access grant/revoke)/SITES (office location edit) write-path ekhono **Part B-r opekkhay** — oigulo HR/console-side action, employee app kokhono call kore na. |
| C.7 | Shared engine module (app+console+payroll ek thake) | ❌ NOT STARTED | Server-er REAL payroll/report calculation (`attendanceEngine.js`, Phase 4-e banano, already-tested) ALADA ache demo-r own JS engine theke. Eigulo ek kora (ba ekta merge/reconcile kora) boro, risky refactor — ekhono shuru kori ni. |
| C.8 | Demo-only button/genSes/seed AP_LOCAL_STORE-e gate | 🟡 PARTIAL | "Demo only · simulate match" button gate kora (✅). genSes-based fake-session fallback (kono real punch na thakle purono/historical date-e demo-moto filler dekhano) — eta engine FUNCTION-er nijer behavior, chhoya jabe na (rule 6 r rule 8-r modhye ekta genuine tension) — real punch thakle shomoy REAL-i dekhay, na thakle filler. |
| D.9 | Fixture mode (demo = asol app same data) | 🟡 PARTIAL | A.1-er "11/~16 globals real" dekho — jotokkhon sob global bridge na hoy, demo (static file) ar real app EKDOM same data dekhabe na. |
| D.10 | Employee app pixel-diff screenshot (<0.5%) | ❌ NOT STARTED | Playwright pixel-diff automation banano hoyni. Ekhon porjonto shudhu manual screenshot+visual check (home dashboard) kora hoyeche. |
| D.11 | Console feature-parity check + WI-style screenshot | ❌ NOT STARTED | B depend kore. |
| D.12 | Click-flow parity (punch, leave, WFH, outdoor, cycle switch, calendar, Att.Card, Analytics, comp-off, HOD approve, Shift Rules, Face Reg, Payroll Run, Salary Master) | ❌ NOT STARTED (home dashboard-i shudhu verify kora) | Write-path (C.6) na thakle punch/leave real-e create hobe na bridge-kora UI theke — eta blocking dependency. |
| D.13 | PROGRESS_REPORT parity table, PASS na howa porjonto fix | 🟡 ONGOING | Eita-i sheta table — update hote thakbe proti commit-er por. |

**Next kaj (ami nijer theke continue korchi, order):** RV (shift rules) ar SITES (office locations) bridge kora — eigulo CRITICAL, karon ei duto chhara punch/attendance calculation real company-r rule onujayi hobe na. Tarpor write-path bridge (C.6), tarpor ODA/ODR/FACES/DEPTS, tarpor D.10-er pixel-diff infra, tarpor Part B (WI console).

## Round 4 — SECURITY-FIRST confirmPunch + AttendX phone-only fix

### SECURITY-FIRST decision resolved (Round 3-er flagged conflict-er upor tomar decision)

Tumi decide korecho: **(b)** — `confirmPunch()`-er save point real server call-e redirect, plus ekta niyom update: demo JS-e MINIMUM change kora jabe shudhu security/bridge-er jonno dorkar hole, screen-e dekha jay emon kichu (design/size/text/flow) na bodle, ar protibar ei "Demo JS changes" list-e log kore.

**Demo JS changes** (`public/attendx-demo/demo-engine.js`) — eka-i, ei file-e demo-r kono function-e kora ekmatro change, ar eta-i ekmatro "byte-for-byte untouched" rule-er approved exception:

| Function | Change | Keno |
|---|---|---|
| `faceLoop()` match-decision block | Age: local `fDist(r.descriptor, FACES[ME].d)` diye distance comparison + `fNearestOther` diye onno employee-r face-er shathe check, real-time ring/status feedback. Ekhon: shudhu live face descriptor capture kore (`CAM.match={descriptor:Array.from(r.descriptor),ms:...}`), kono local identity verdict chara — `fs1` step 'ok' hoy ekhono, kintu REAL matching decision-ta hoy server-e (`confirmPunch`-e), browser-e na. | Security: `FACES[ME].d` (real descriptor) kokhono client-e bridge kora hoy na (DPDP Act compliance, Round 3-tei decided) — tai local distance check kora-i jay na. Identity match ekhon shudhu server-e, real stored template-er against-e. |
| `confirmPunch()` | Age: synchronous, `PUNCHES.push(p);savePunches()` sathe sathe, kono server call chara. Ekhon: `async`. Demo-only simulate-match path (`CAM.match.demo===true`, AP_LOCAL_STORE-gated button) — hubohu same, synchronous, unchanged. REAL path: `POST /api/attendx/punch` call kore (descriptor, liveness, lat/lng/accuracyM, clientTimestamp soho) — server accept korle (`result.ok`) tobei demo-r EXISTING success UI (`.fdone` card, toast, `render()`) dekhay, server-er real `record` (face score/dist/mode/site) diye punch row banay. Reject hole demo-r EXISTING error convention reuse kore — `ring.className='fring bad'`, `st.textContent='⚠ '+server-er reason`, ar demo-r nijer "↻ Try again / Cancel" button markup (age-er `tries===40` timeout-case-e je pattern chhilo, hubohu shei-i) — notun kono design/class/text invent kora hoyni. | Security: punch shudhu server-e face distance (vs `POLICY.faceTh`), liveness, GPS geofence, ar server clock verify hole-i save hoy — client-er kono claim kokhono trust kora hoy na. Kono photo store hoy na (age-o hoto na). |
| `saveSites`/`saveOdr`/`saveOda` | Age: `const X=()=>{...}` (arrow function) — tin-ta-i, body shudhu `localStorage.setItem(...)`. Ekhon: `function X(){...}` — **SHUDHU declaration keyword bodlano, body byte-identical, kono screen-e kono change nei.** | Bridge: classic `<script>` tag-e `const`/arrow-function top-level binding kokhono `window.*` property hoy na, tai alada loaded `apBridgeWrite.js` theke eigulo wrap/override kora jay na — ekebare reachable na, ei technical constraint-ta age confirm kora hoyeche. `function` declaration automatically `window.*`-e expose hoy (`persist`/`savePunches`/`saveFaces`-er moto), tai ei minimal change-i ODA/ODR write-path bridge kora-r EKMATRO upay. |
| `V.policy()` Greeting templates preview (`const smp=emp(...)`) | Age: `const smp=emp(k==='bday'?'ALC1084':'ALC1108');` — hardcoded demo-only sample employee ID, `smp.name` crash korto jekhane `EMPS` real Employee Data diye replace hoyni (console-side, C14 group 6). Ekhon: `||EMPS[0]` fallback add kora, body/screen/text kichu change hoyni. | Crash guard: `go('policy')` C14 group 6-er own write-hook test-e REAL browser-e FIRST TIME render hoy (age kokhono exercise hoyni) — `EMPS` demo-local-i thake (real Employee Data-r sathe EKHONO replace hoyni, alada boro structural gap), tai `ALC1084`/`ALC1108` kokhono real console-e match kore na. `EMPS[0]` (always-exists demo employee) fallback die crash-ta আটকানো হয়েছে — kono design/text change na. |
| `faceLoop()`: face loss mid-capture → frames reset (incident 18:04 fix, 2026-12-10) | Age: `if(!r){if(!CAM.match){...}setTimeout(faceLoop,60);return}` — detection gap-e kichu reset hoto na, already-captured partial `CAM.frames` thakto. Ekhon: `if(!r){if(CAM.frames.length&&!CAM.match){CAM.frames=[];CAM.lastCapture=0}if(!CAM.match){...}setTimeout(faceLoop,60);return}` — ekta in-progress batch-e detection gap (face frame theke sore gele, onyo manush-ke hand off korle, ityadi) holei shei partial batch discard hoy, porer capture-ta notun, contiguous 3-frame window-e shuru hoy. | Security (defense-in-depth, client-side) — server-side `assessFrameIdentityConsistency` (`faceTemplateService.js`) real security boundary, kintu ekta detection gap NIJEI ekta suspicious signal (face shift/handoff) — age thekei proactively reset kore, server round-trip-er opekkha na kore. |
| C16 Device Management (2026-12) — notun `V.deviceMgmt` view + 10 helper function (dmStatusBadge/dmFiltered/dmToggleSel/dmSelectAllVisible/dmClearFilter/dmSwitchTab/dmReasonChange/dmOpenResetModal/dmOpenReset/dmOpenBulkReset), `NAV_C`-e notun `deviceMgmt` entry, `let DEVROWS=[];let BLOCKED=[];` (AUDIT-er moto real-server-only, kintu localStorage restore() kokhono na), `S`-e notun `dm:{...}` filter/selection state, `V.faces`-er Employees card header-e "Manage all devices →" link. | Notun feature (demo source-e eti kokhono chilo na — age thekei existing kono design/text/flow bodlay ni, shudhu notun addition). Real write (`dmConfirmReset`) `apConsoleBridgeWrite.js`-e, same "brand-new function, no original to wrap" convention Audit Trail-er moto. Demo source HTML (`Alcove_AttendX_Employee_App.html`/`WI_Attendance_Payroll_Console.html`) pore sync kora hobe — ekhon shudhu `demo-engine.js`/`apConsoleBridgeWrite.js`-e. |
| Bug fixes C2+C3 (2026-12) — `V.faces` Matching settings card: Liveness dropdown `width:170px`→`width:320px;max-width:100%`, Anti-spoof dropdown `width:170px`→`width:280px;max-width:100%`. Employees card subtitle: "Register from a clear front-facing photo or live camera · one face only · good light" → "...(HR upload)...". | Pure UI/text fix, no design/flow change beyond the fix itself — the two dropdowns were clipping their own longer option text ("AI liveness — no action needed (recommended)", "Enforce — block suspected spoofs") at 170px; the subtitle still said "or live camera" after registration became HR-upload-only. Confirmed via real-page screenshot at 1280px desktop and 390px phone width: both options now show in full, zero horizontal overflow either width. (C1, the "Registered" column showing "undefined · &lt;date&gt;", was a server-side-only fix in `apBridgeService.js`'s `buildFaces` — no demo-engine.js patch needed.) |
| Item B (2026-12) — WI `#wfSearch`-style search bars (new shared `empSearchBar`/`empSearchMatch` helpers) added to Face Registration (`faceRowHtml`/`faceListBody`/`faceListUpdate`), Shift assignment "Employee-wise shift" (`shiftEmpRowHtml`/`shiftEmpListBody`/`shiftEmpListUpdate`), "Who's in today" (`teamTodayRowHtml`/`teamTodayBody`/`teamTodayUpdate`), the HR/HOD approval inbox (`teamApprRowsHtml`/`teamApprUpdate`), the Outdoor Duty requests list (`accessOdrRowsHtml`/`accessOdrUpdate`), and the Reports employee-picker modal (`repEmpPick`'s `#rpQ`); Device Management's own ad-hoc search input restyled to the same `empSearchBar` component (no behavior change there — kept its existing full-`render()` trigger). Plus a small Device Management bug fix: a "Not bound" row no longer shows a Reset button (only Active/Blocked rows can be reset). | Pure UI/design fix — same visual/behavioral clone of WI's own Employee Data search bar (rounded-rect, icon-prefixed, no custom clear/Esc/highlight, matching WI's own real search bar exactly, confirmed not to invent any WI-absent feature). Every new search box uses a targeted DOM update (a dedicated `*Update()` rewriting only its own list container), never a full `render()`, so typing against a 400-500 employee list never loses input focus — the one established exception (Device Management) intentionally kept its own pre-existing trigger since that screen was explicitly scoped as "restyle only". Reset-button fix: resetting a device that was never bound is a no-op the UI shouldn't even offer. |
| Demo source email placeholder (2026-12, plugin false-positive fix, direct instruction) — the hardcoded real owner email in `HRUSERS`'s seed Owner row and in `S.hrEmail`'s localStorage fallback replaced with a generic non-identifying placeholder, in BOTH pristine source docs (`Alcove_AttendX_Employee_App.html`, `WI_Attendance_Payroll_Console.html`) and `demo-engine.js`. | A Bash/PowerShell security plugin (`cc-plugin-privacy`) was blocking every run of `check-attendance-payroll-demo-sync.js` — it matched Subhodeep's own real git-configured email sitting in the same file as `navigator.userAgent`/device-detection text and refused the call as a possible identity-exfiltration pattern (confirmed: the git-configured email matched this exact string). Purely cosmetic either way — the REAL owner-identity check (`sectionAccessService.isOwnerEmail`) reads `AP_OWNER_EMAIL` from env, completely independent of this hardcoded demo-seed string; confirmed by code read, not assumption. |
| Face Registration popup (`faceReg`/`fregProcess`/`fregSave`/`faceBulkSaveOne`, `fregSyncSave`, saveFaces cleanup, banner text) — ESS round 4 | Age: Save button `#frout`-er bhetore, consent-er por jaygay; Save-e `FACES[id]` + `localStorage['attendx_faces']`-te 96px face thumbnail rakhto; banner bolto "small profile thumbnail kept". Ekhon: consent-er niche ek row-e Cancel + Save (consent + photo na hole Save disabled); thumbnail kothao store hoy na (`thumb:''`, preview shudhu popup-e, Save/Cancel-e memory theke muche jay, purono localStorage thumbnail load-e clean); banner: "Only a 128-number face template is stored. No photo or thumbnail is stored." | UI/text/layout only; server/bridge/consent-check logic bodlay ni (`fregSave` consent guard + real wrapper jemon chhilo). Owner rule: photo/thumbnail kothao store hobe na. Lock: `check-attendance-payroll-face-reg-popup-ui.js`. |

**Live bug found and fixed BY this placeholder swap** (2026-12) — `S.hrEmail`'s "fallback" was secretly load-bearing: `hrUser()` is `HRUSERS.find(u=>u.email===S.hrEmail)`, and nothing anywhere ever seeded `localStorage.attendx_hruser` from the REAL logged-in session — so on a genuinely fresh browser (or a shared PC with a stale OTHER HR user's email still in localStorage), `S.hrEmail` fell back to this hardcoded literal, which only ever worked because it happened to equal the real owner's own real email (now matched by nothing, once placeholder'd — confirmed by the cascading test failures this caused). Fixed properly, not just reverted: `apConsoleBridgeService.js`'s `buildTemplatedConsoleScript` now templates `hrEmail:(()=>{...})()` to ALWAYS overwrite `localStorage.attendx_hruser` with the real requesting session's email (never just a fallback-if-empty) — same convention as every other templated field (`ME`/`EMPS`/`HRUSERS`). This closes the gap for every real user, not just this test's own Owner fixture. Confirmed: every actual write/read route already resolves "who did this" from `req.hrUser.email` (the real signed `hrAuth` session) — this client-side identity was always display-only for which buttons/views show, never a security boundary. Tests: `check-attendance-payroll-console-bridge.js` (3 new, backend templating), `check-attendance-payroll-console-write-bridge.js` (2 new, real-browser fresh-browser + stale-shared-PC-localStorage scenarios).
| Outdoor Access Bulk Assign (2026-12) — `odaGrant`/`odaPrev` removed; replaced with the same Bulk Assign component as Shift/Policy and Leave credit: search + Department filter + checkbox table (`odaFiltered`/`odaSelCount`/`odaSelectedCodes`/`odaToggleSel`/`odaSelectAllVisible`/`odaClearFilter`/`odaExistingFor`/`odaRowHtml`/`odaListBody`/`odaListUpdate`) + single/bulk "Grant" flow (`odaOpenApply`/`odaConfirmApply`) sharing one from/to/duty/place/reference across every selected employee, 10+ typed-count confirm gate, `S.oda={dept:'All',sel:{}}`. | Logic change, explicit sign-off given across the design-iteration messages. The real overlap check now also happens server-side (`outdoorAccessService.hasOverlap`/`bulkGrantAccess`, new `POST /outdoor-access/bulk-grant` route), per employee — one employee already covered by an existing grant is skipped with its own error, never blocking the rest of the batch (the old single-employee flow could only ever block the whole action). |
| Reports "Punch site" column + Site filter (2026-12) — `punchTable` promotes the site name from muted subtext under "Punch mode" to its own "Punch site" column; `V.reports`' Live punch audit report gains a Site filter dropdown (built from the distinct real site values actually present in `PUNCHES`) + Clear. `S.rf` gains `site:'All'`. | Pure UI/text fix (no logic/security/matching change - no separate OK needed per the demo-sync whitelist rule). Confirmed the underlying data was already correct and unchanged (`p.site` already carried the real server-resolved site name, including a frozen historical snapshot that correctly stays unchanged even if the site is later renamed) - this only changes how it's displayed/filtered. |
| LIVE BUG FIX: Outdoor Access "Grant access directly" collapse (2026-12) — the `<details>`/`<summary>` section silently collapsed on every Department filter/Clear/checkbox interaction. `S.oda` gains `formOpen:false`; the element now renders its real `open` attribute from that state with an `ontoggle` handler keeping it in sync. | Reported live with a screen recording. Root cause: every filter/checkbox handler calls `render()`, which rebuilds the `<details>` element from scratch - with no open-state tracked anywhere, a freshly-built `<details>` always defaults closed. Confirmed isolated to Outdoor Access (the only `<details>` element in the whole file - Shift/Policy and Leave credit are plain `<div class="card">`, never had this issue). New regression test added (confirmed to catch the bug by reverting the fix and re-running). |
| Attendance Report (Decision 2, 2026-12) — notun `S.ar:{dept,site,emps,view,loading,error}` state field; `V.reports` gains an `isAR` branch (console-only, `F.type==='AttendanceReport'`) that hides the Request-report filters/table and shows a new real-server-fetched card instead; notun global `AR_EMPLOYEES/AR_SITES/AR_ROWS/AR_EMPS_OUT/AR_DATELIST/AR_META_LOADED` + 15 notun function (`arQueryParams`/`arOnTypeChange`/`arLoadMeta`/`arFetchInner`/`arFetch`/`arSetView`/`arExport`/`arEmpPick`/`arEmpShown`/`arEmpList`/`arEmpTog`/`arEmpAll`/`arCard`/`arDailyTable`/`arMusterTable`) - Daily Detail/Monthly Muster toggle, Department/Site/Employee filter, CSV/XLSX export via a real hidden-anchor download, loading spinner + error card with Retry. | Notun feature (demo source-e eti kokhono chilo na), ar logic/data-flow change - Subhodeep-er nijer decision-2 message (type→filter→fetch→toggle→export, loading spinner+error, exact spec) ei kaj-er explicit sign-off. Real data server-e fetch hoy `GET/reports/attendance-summary/*` route diye (`reportsService`/`attendanceEngine` - payroll-er SAME engine, numbers always match) - kono client-side evalDay port na, CLAUDE.md-er "accepted exception" section-e keno likha ache. Real-page screenshot (Daily Detail + Monthly Muster, real seeded punch/employee data diye) confirmed. |
| Face B client-side capture (2026-12, direct instruction, explicit sign-off given on this exact diff) — notun `fullFrameJpeg640(video)` helper: ekta 640px-long-side JPEG q0.8 (~200KB) full-frame capture, exact SAME video frame/moment-e nেoya hoy jemon shei muhurte-r face-api descriptor sample-ta (per push, `faceLoop`-er capture block-e); notun `CAM.sfaceFrames` array (max 3, `CAM.frames`-er parallel), already-existing SOB `CAM.frames=[]` reset site-e add kora hoyeche (initial state, `punchSheet` reset, mid-capture-gap reset, calibration-mode reset, `requiresChallenge` reset, `requiresBetterLight` reset, final-reject reset) - kono notun reset-path invent kora hoyni, existing site-gulotei mirror kora hoyeche. `confirmPunch`'s real punch POST body-te `sfaceFrames` field add (shudhu 3-ta thakle pathano hoy, naile `undefined` - server nijei handle kore). | Logic/security-tier change (ki pathano hoy server-e, tai) - explicit sign-off deOya hoyeche ei diff-er upor, SATHE ekta correction: Subhodeep-er nijer direct instruction onujayi, 0/1/2 frame ba corrupt JPEG kokhono silent skip hoy na - server-e (`sfaceVerifyQueueService.flagMissingFrames`, `punchService.js`) eita shob somoy punch-ta "Under review" (reason `sface_frames_missing`) e flag kore, ager "silently skip Face B, zero behavior change" design-ta REVERSE kora hoyeche. Frame-gulo purely in-memory (client-e), kokhono disk/log/cache-e thake na, ekbar punch request-e pathano hoye gele gone - feeds server-side async SFace background re-check (`sfaceVerifyQueueService.js`), existing real-time face-api.js accept/reject decision-ta aggeo change hoyni, ekebare notun, parallel verification layer. `node --check` diye syntax-clean confirmed; demo-sync whitelist-e matching patch entry add kora hoyeche (`check-attendance-payroll-demo-sync.js`). |
| Flagged Punches console view + "N under review" badge (Face B, 2026-12) — notun `flaggedPunches` NAV_C entry (Owner/Full access only, same `PERM_VIEWS` omission convention as Device Management); notun `FLAGROWS`/`SFACE_UNDER_REVIEW_COUNT` globals, `flagKindLabel`/`flagGroupByEmp`/`V.flaggedPunches` (employee-grouped list — spoof/suspected/device/SFace-under-review/currently-blocked/cooldown, mirroring the pre-existing workforce.html Flagged Punches section's own grouping); `badgeN('flaggedPunches')` reads the real templated count for the hub tile's red badge. Real fetch (`GET /flagged-punches`) + real clear/block/unblock/clear-cooldown writes live in `apConsoleBridgeWrite.js` (`refreshFlaggedPunches`/`flagAction`), wired via `wrapGo()` same as Device Management/Audit Trail; `apConsoleBridgeService.js` templates `SFACE_UNDER_REVIEW_COUNT` from `punchFlagService.countSfaceUnderReview()`. | Notun feature (demo source-e eti kokhono chilo na) — no separate sign-off needed per the demo-sync whitelist's own two-tier rule (brand-new, additive-only screen reading already-approved routes, no change to any existing flow's behavior — same posture as C16 Device Management's "brand-new, no original to wrap" precedent). All 4 write actions reuse the EXACT routes the pre-existing workforce.html Flagged Punches section already calls — no new server logic. |

Test: `scripts/check-attendance-payroll-console-write-bridge.js`-e 7-ta notun real-browser/real-route test (templated badge count on first load + real hub tile badge, real `GET /flagged-punches` grouping a real seeded SFace-under-review punch under CW1, `flagAction` clear/block/unblock each via its own real route, the view re-rendering "CURRENTLY BLOCKED" after a real block) — 100/100. `check-attendance-payroll-demo-sync.js`'s whitelist-e 4-ta notun patch entry (NAV_C entry, globals, `badgeN` extension, the whole `V.flaggedPunches` block) — 88/88, byte-for-byte check clean.

| AttendX employee app "Under review" status (Face B, 2026-12, direct instruction, pure UI tier - confirmed with Subhodeep, no separate sign-off needed) — notun `sfaceChip(p)` helper shows ONLY a generic "Under review" badge (pending/match statuses render nothing extra); `photoM`'s punch-detail modal gets a new "Status" row + "HR is verifying this punch." line, shown only when `p.sface.status==='under_review'`; `punchLog`'s today's-punches list gets the same small badge inline. | Pure UI/text (no logic/security/matching change — a read-only display of an already server-decided status, same tier as the Punch site column). Per Subhodeep's own explicit condition: the employee NEVER sees score/distance/reason/threshold — `apBridgeService.js`'s `buildPunchesFor` (server-side, shared by both the employee app and console bridges) now sends `sface:{status}` ONLY, dropping `reason`/`dist`/etc. entirely from this templated global; HR's own fuller detail (reason/dist) stays exclusively on the separate owner/full-access-gated `GET /flagged-punches` route. |

Test: `scripts/check-attendance-payroll-bridge.js`-e 2-ta notun test (`buildPunchesFor`'s `sface` field is exactly `{status}` — no reason/dist/score leak — for a flagged punch, and `null` — never `undefined` — for a punch with no sface at all) — 51/51. `check-attendance-payroll-demo-sync.js`'s whitelist-e 3-ta notun patch entry (`sfaceChip` helper, `photoM`, `punchLog`) — 91/91, byte-for-byte check clean.

| FACE_SECURITY.md #4 — server-issued one-time nonce (request replay/tampering), 2026-12, direct instruction, sign-off given on the diff — new `src/attendancePayroll/attemptNonceService.js` (same `apStore` convention as `challengeTokenService.js`: single-use, 45s TTL, bound to the issuing employee) + new `GET /api/attendx/punch/nonce` route; consumed at the `attendxRoutes.js` ROUTE layer (`POST /punch`, before `punchService.recordPunch` is ever called) — never threaded through `recordPunch`'s own signature, so none of its many existing direct-call tests needed any change. One fresh nonce per REAL submission, not once per `punchSheet()` window (a `requiresChallenge`/`requiresBetterLight` resubmission is its own distinct real request). `demo-engine.js`'s `confirmPunch()` fetches a fresh nonce right before every real submission and includes it in the body. A missing/invalid/reused/expired nonce returns `{invalidNonce:true, error:"Network issue — please try again."}` — shown to the employee IMMEDIATELY (never hidden behind the sticky 2-try "Unauthorized face found" window a genuine face mismatch uses) and never counted as a real try (`CAM.tries` cancelled back out, same as `requiresBetterLight`). | Logic/security/punch-flow change (closes a real anti-replay gap on the actual authentication path) — explicit sign-off obtained on the diff before adding the patch entry, per the demo-sync whitelist's two-tier rule. Structurally never counts toward the face-mismatch/auto-block counters, since the nonce check runs before `recordPunch` (where all counting logic lives) is ever reached. |

Test: `scripts/check-attendance-payroll-phase3.js`-e 8-ta notun route-level test (nonce issuance shape, no/garbage/wrong-employee/expired nonce → 400 + `invalidNonce:true` + exact "Network issue" wording, a genuinely fresh nonce accepted, the SAME nonce replayed → rejected, 5 bad-nonce POSTs in a row leave the face-mismatch fail counter untouched) — 225/225. `scripts/check-attendance-payroll-face-punch-patience-ui.js`-e 2-ta notun real-headless-browser test (the real client fetches+sends the exact server-issued nonce; a nonce-fetch failure never crashes `confirmPunch()` and the `invalidNonce` message shows immediately with `CAM.tries` staying 0) — 9/9. `check-attendance-payroll-demo-sync.js`'s whitelist-e 3-ta notun patch entry (the nonce-fetch block, the `nonce` field on the punch body, the `invalidNonce` client branch) — 94/94, byte-for-byte check clean.

| FACE_SECURITY.md #5 (basic-only) — GPS accuracy minimum, 2026-12, direct instruction, sign-off given on the diff — new `policy.gpsMaxAccuracyM` (default 100m, Owner/Full-access editable via `POST /api/attendance/policy`, same `MISC_POLICY_FIELDS` whitelist as every other policy field, audited). Server: `punchService.js`'s `recordPunch` rejects outright — friendly retry, never counted as a real attempt — when `accuracyM` is worse than the ceiling, BEFORE any geofence check runs (closing the exact gap the existing `Math.min(accuracyM,50)` slack used to silently paper over); every attempt's `accuracyM` is logged via the shared rejection-audit mechanism (pass or fail) so the real per-site distribution can be reviewed during the pilot and the ceiling tuned from that data, per Subhodeep's own explicit condition. Client (`demo-engine.js`): `getLoc()`/`fvSync()` get a PRE-CHECK — a fix worse than `POLICY.gpsMaxAccuracyM` forces `mode=null` the same way an outside-geofence fix already does (reusing the SAME `allowed`/`tryAutoPunch` gate, never a second gate to keep in sync — so it's caught even when the office's own accuracy slack would otherwise have accepted it as "inside"), shows a distinct "Location not accurate enough" message with a Retry button on `#ploc`, and the same wording on the Face Verification status line (`#fvst`/`fvSync`) if a scan completes anyway. `confirmPunch()` also gets a `gpsInaccurate:true` branch mirroring `invalidNonce`'s shape exactly, for the real server's own response — shown immediately, never hidden behind the sticky 2-try window, `CAM.tries` cancelled back out. The real ceiling is bridged into `POLICY.gpsMaxAccuracyM` (`apBridgeService.js`), never a stale guessed literal — the server's own `punchService.js` check stays the sole authority regardless of any client bypass or stale value. | Logic/security/punch-flow change — explicit sign-off obtained on the diff (both the `confirmPunch()` branch and the `getLoc()`/`fvSync()` pre-check) before adding the patch entries, per the demo-sync whitelist's two-tier rule. Structurally never counts toward the face-mismatch/auto-block counters, same reasoning as #4's nonce check. |

Test: `scripts/check-attendance-payroll-phase3.js`-e 7-ta notun server-side test (`gpsMaxAccuracyM` defaults to 100; a worse-than-ceiling `accuracyM` → 400 + `gpsInaccurate:true` + exact "Location not accurate" wording, no punch row created; exactly-at-ceiling accepted; a bad-GPS rejection is logged with its real `accuracyM`/ceiling for pilot-tuning; 5 bad-GPS POSTs leave the face-mismatch fail counter untouched; `POST /policy` saves/validates `gpsMaxAccuracyM` within its 10-1000 range, Owner/Full-access only) — 233/233. `scripts/check-attendance-payroll-bridge.js`-e 1-ta notun test (the real `gpsMaxAccuracyM` ceiling bridges into `POLICY`, never the demo's own hardcoded 100 literal once a real value differs) — 58/58. `scripts/check-attendance-payroll-face-punch-patience-ui.js`-e 6-ta notun real-headless-browser test (a `gpsInaccurate:true` server response shows its own distinct wording immediately with `CAM.tries` staying 0; `getLoc()` forces `mode=null`/`gpsBad` even at genuinely-inside-geofence coordinates; `#ploc` shows the distinct wording with a Retry button; `tryAutoPunch()` never proceeds while `gpsBad` is true even with a real match+live liveness already present; `fvSync()` shows the distinct wording on `#fvst`; a genuinely good fix never sets `gpsBad`) — 15/15. `check-attendance-payroll-demo-sync.js`'s whitelist-e 4-ta notun patch entry (the `POLICY` literal, the `fvSync` branch, the whole `getLoc()` pre-check block, the `confirmPunch()` `gpsInaccurate` branch) — 98/98, byte-for-byte check clean.

Test: `scripts/check-attendance-payroll-console-write-bridge.js`-e 4-ta notun real-browser/real-route test (type select → fetch → real Daily Detail row, Monthly Muster toggle, Export CSV/XLSX real URL + real download event, sites-fetch failure → error card → Retry recovery) - 93/93, 3x consecutive clean. `check-attendance-payroll-demo-sync.js`'s whitelist-e 2-ta notun patch entry (`S.ar` state field + the whole `V.reports`/new-functions block) - 77/77, byte-for-byte check clean.

| Item A — Bulk photo registration (2026-12, Agent 2/UI worktree) — Face Registration's Employees card gains a "Bulk register →" link (`faceBulkOpen()`) next to "Manage all devices →"; a new `FBULK={items,running,open}` state + `faceBulkGuess/faceBulkChip/faceBulkRowHtml/faceBulkTableBody/faceBulkRenderTable/faceBulkProgress/faceBulkProgressUpdate/faceBulkPick/faceBulkAssign/faceBulkCheckOne/faceBulkCheckAll/faceBulkSaveOne/faceBulkRegisterAll/faceBulkCsvRows/faceBulkDownloadCsv` plus a new `V.faceBulk` screen: multi-photo select (native browser multi-file input - no ZIP this round, see below), auto-match by filename (code prefix) with manual per-row reassignment, the SAME quality/duplicate check single registration already uses (`fDetectBest`/`fNearestOther`, reused as-is - one face only, big-enough, ≥0.6 confidence, no collision with another real registered employee), a live progress readout, one "Register all passing" action (consent-gated, same local-mutation save shape as `fregSave`) and a CSV pass/fail report. `V.faces()` itself gains a one-line `if(FBULK.open)return V.faceBulk()` redirect rather than a real `go('faceBulk')` route change, since `'faceBulk'` is deliberately not a NAV_C/NAV_E id (a real view-change would be bounced back to `'hub'`/`'faces'` by `renderWI()`/`render()`'s own known-view guard on the very next render). | Pure UI/feature addition (no server/security logic change - standing permission per the demo-sync whitelist rule, no separate OK needed; a dual-template, face-api.js-AND-SFace server-side register-many endpoint, if the main session decides one is needed, is a separate, explicitly-flagged follow-up, not part of this patch). ZIP upload intentionally deferred - no client-side unzip library exists in this repo yet and CLAUDE.md's Tech rules require an explicit license/cost confirmation before adding one; native multi-file select covers the same need without a new dependency. Test: `scripts/check-attendance-payroll-bulk-face-ui.js` (42/42 - real headless browser against the real `demo-engine.js`, `fDetectBest` driven by a canned per-call result queue since its own inputSize-selection logic is already covered separately by `check-attendance-payroll-face-detection-ui.js`), wired into `run-pre-push-checks.js`'s `UI_CHECKS` pool. |

| Dual-template server endpoint, single + bulk (2026-12, main session, direct instruction — the Item A follow-up above, made mandatory before go-live) — new shared `facePhotoJpeg640(cv)` helper (long-side ≤640px JPEG q0.8, built from `fDetectBest`'s already-detected photo canvas), used by BOTH single registration (`fregProcess` sets `FREG.photo`) and bulk (`faceBulkCheckOne` sets `it.photo`) — "single ar bulk duto-i ek-i helper function use korbe", per direct instruction. `FREG`/`faceReg()` clear `FREG.photo` on each new registration so a stale photo can never leak into a later save. No new server route — `apConsoleBridgeWrite.js`'s `wrapFregSave`/new `wrapFaceBulkSaveOne` both now send `photoJpeg` to the EXISTING `POST /api/attendance/faces` (`faceTemplateService.registerFace`/`computeSfaceTemplateFromPhoto` already did dual-template + quality-gate + no-photo-storage — reused as-is). Bulk sends one employee at a time (`faceBulkRegisterAll`'s own existing sequential loop, unchanged) — never a worker pool. On a successful save, the server's new `sfaceOk` field (added to `registerFace`'s return record) is stamped onto `FREG.pending`/`it.pending` before the local save, so the UI reflects the real dual-template state immediately, with no page reload needed. Face Registration's Employees list (`faceRowHtml`/new `faceNeedsResface`) shows a "Re-register needed" tag for any real (non-demo) registration with no `sfaceOk` — true for every registration made before this task, since neither single nor bulk ever sent a photo to the server until now — plus a new "Needs re-register only" filter checkbox next to the search bar. `apBridgeService.js`'s `buildFaces` adds the real `sfaceOk` field (from `meta.sfaceTemplates`) so this reflects the true server state on every real page load too. | Logic/security/data-flow change (what gets sent to the server) — explicit sign-off given on this exact plan (single + bulk sharing one helper, photo never stored, same quality gate, tag + filter). No new attack surface: reuses the existing `POST /faces` route/function unchanged, still local-test-store-gated (`AP_LOCAL_STORE=1`), still never stores the photo itself (used once in-memory for the SFace embedding, then discarded both server-side (confirmed pre-existing) and client-side (`FREG.photo`/`it.photo` cleared right after the one in-flight request, win or lose) — never spread into the locally-persisted `FACES`/localStorage record. Test: `scripts/check-attendance-payroll-bulk-face-ui.js` and a new single-registration suite assert `photoJpeg` is sent, `sfaceOk` is stamped on success, and the "Re-register needed" tag/filter behave correctly; `check-attendance-payroll-demo-sync.js` whitelist gains the matching patch entries (2 edited, 4 new) — 105/105. |
| FACE_SECURITY.md #9 + #3 — punch-capture multi-face reject + desktop/virtual-camera block (2026-12-12/13, Agent 2/UI worktree, merged into `feature/attendance-payroll`, sign-off given 2026-12-13 with 3 conditions) — `faceLoop()` switched from `detectSingleFace` to `detectAllFaces` + a `length>1` reject (`'Only one face should be visible.'`, same discard-partial-batch-on-gap pattern as the 18:04 fix) — closes the real punch-CAPTURE gap (registration's own equivalent reject already existed); new `isMobileUA()`/`punchSheet()` desktop-punch block (`'Please punch from your mobile phone.'`) and `VCAM_SIGNATURES`/`isVirtualCam()`/`startCam()` virtual-camera label block, both exempt only via `POLICY.debugPunch` (the server-bridged `AP_LOCAL_STORE`+non-production flag — `attendx.js`'s own equivalent exemption was fixed in the same round to read this real flag via a new public `GET /api/attendx/debug-flags` route, instead of a wrong hostname-based check). | Logic/security/punch-flow change — explicit sign-off obtained on the diff before merging the whitelist entries, per the demo-sync whitelist's two-tier rule. Per the 3 sign-off conditions: (1) desktop block exempts only on the real local-dev flag, fail-closed (blocks) if the flag check itself fails; (2) server-side enforcement added alongside (`sfaceVerifyQueueService.js`'s Face-B queue flags "Under review"/`multi_face` on any live frame with 2+ faces; `attendxRoutes.js`'s `POST /punch` rejects a desktop User-Agent server-side, `desktopBlocked:true`) — the client checks are UX only, never the sole gate; (3) the exact 2 message strings above. Test: `scripts/check-attendance-payroll-sface-verify.js` (28/28, new multi_face case), `scripts/check-attendance-payroll-phase3.js` (239/239, new debug-flags route + desktop-UA-gate tests), `check-attendance-payroll-demo-sync.js` whitelist gains 3 new patch entries — 108/108. |
| ESS round 6 A1 (2026-12, direct instruction, UI labels/counts only) - Grace vs Late mutually exclusive: new day flag `gs` (grace shift), `summ().late` excludes grace-shift days (`lateAny` keeps punctuality), grace-shift late days read "Half Day (grace used up)" in insights/day sheet/day row/attendance list/team-today/legend. 13 whitelisted patches; no punch/face/server-trust logic. Screenshot proof: scripts/check-attendx-ess-fix-round-6-ui.js (HO1 vs SALES1). |

Test: `scripts/check-attendance-payroll-bridge.js` (26/26, +1 → ekhon 29/29 ODA/ODR fix-er por) — `confirmPunch`-er "byte-for-byte" check-ta split kore ekta separate, accurate label-e rakha hoyeche (ei ekta approved exception hishebe), file-er header comment-o update kora hoyeche.

### ODA/ODR write-path DONE (notun message-er "Shesh koro" onujayi) — plus ekta REAL, age-er LEAVES bug dhora porlo

Tumi bolecho: ODA/ODR ar blocked thakbe na, demo JS-e minimum change kore const/let global bridge-e expose korte dao. Upore-r "Demo JS changes" table-e `saveSites`/`saveOdr`/`saveOda`-r declaration-style change-ta likhe dilam. `apBridgeWrite.js`-e notun `wrapSaveOdr()` add kora hoyeche (`wrapPersist()`-er EXACT same pattern) — employee-r nijer outdoor-duty REQUEST (`odrSend()`) real-e `POST /api/attendx/outdoor-requests`-e jay ekhon. `saveOda`/`saveSites` EKHONO wrap kora hoyni — oigulo HR/console-side action (grant/revoke access, office location edit), Part B-r agey dorkar nei.

**Ei kaj korte giye ekta REAL, age-er-i existing bug dhora porlo** (ei kaj-er own scope na, kintu flag na kore egiye jawa thik hobe na): `wrapPersist()` (LEAVES-er write-path, "proven" bole age report kora hoyeche chhilo) ekta `before = idSet(LEAVES)` snapshot-o check korto — kintu `lvSubmit()` shob shomoy `LEAVES.push(...)` tarpor shei SAME call-stack-e `persist()` call kore (via `log()`), tai `before`-e notun record-ta AGE THEKEI thakto. Ei karone `!before.has(id)` kokhono true hoto na — **kono real leave kokhono actually server-e jayni ei bridge diye**, age-er claim ("duto different validation response diye confirm kora") bhul chhilo (hoyto kono alada test-flow diye check kora hoyeche chhilo, direct lvSubmit()-er through na). Live Playwright-e proven: fix-er AGE, ekta notun leave push korle KONO POST request-i jayni; fix-er POR, SAME push-e real `POST /api/attendx/leave-requests` fire hoy, real `400 "No working day falls in this date range"` response aashe (real backend validation). ODA/ODR-er jonno-o SAME bug pattern paoa geche (ami nijer notun `wrapSaveOdr()`-e-o prothome likhechilam) — duto-i fix kora hoyeche: `before` check SORIE felে, SHUDHU `knownLeaveIds`/`knownOdrIds` (ager call-er shesh-e update kora closure) use kore "notun ki na" thik kora hoy.

**Live verify (Playwright, real running server, AP_LOCAL_STORE=1, real employee AR000209 — Suman Kotal — via HR-er one-time-code, kono WhatsApp pathano hoyni):**
- LEAVES: notun leave push → real `POST /api/attendx/leave-requests` fire hoy → real `400` validation error (date range-e kono working day nei, expected, real backend logic).
- ODR: notun outdoor-duty request (odrForm()+odrSend() through real UI form field) → real `POST /api/attendx/outdoor-requests` → real `200`, server-generated id, real `empCode:"AR000209", empName:"Suman Kotal"` soho record ferot ashe. `GET /api/attendx/outdoor-requests` real-e ei record dekhay.

Test: `check-attendance-payroll-bridge.js` 29/29 (+3: saveOdr wrap, saveOda/saveSites untouched, ar notun "before"-bug regression guard duto wrapper-er jonno-i).

**C.6 (apBridge, engine untouched) ekhon status**: READ 11 global + WRITE LEAVES (genuinely fixed, age-er dabi bhul chhilo) + WRITE punch (security-first) + WRITE ODR (notun). ODA/SITES write-path EKHONO Part B-r opekkhay.

### AttendX phone-only fix ("FIX: AttendX shudhu mobile app" — notun direct instruction)

**Root cause**: Round 2-er "Decision 1" (desktop-e sidebar na dekhano) PRE-Round-3 custom UI-r jonno thik chhilo. Round 3-er "copy, don't rebuild" pivot-er por, real app ekhon demo-r OWN CSS/JS (byte-for-byte) — jeta nijei ekta real desktop sidebar layout implement kore (`@media max-width:768px`, demo-r nijer `const MQ=window.matchMedia('(max-width:768px)')`/`isM()`). Tai real browser window 768px-er beshi hole, real AttendX app-o oi desktop view dekhacchilo — demo code na chhuye eta fix kora jay na (rule 6), tai ekta outer wrapper lagbe.

**Samadhan — WI-r NIJER established pattern reuse kora**, notun kichu invent na kore: `server.js`-er `/workforce.html` ar `/login` route already ei EXACT shomoshya ager-i shomadhan korechilo (`MOBILE_USER_AGENT` + `?embedded=1` + `workforce-shell.html`/`login-shell.html`) — including ekta real-world-e paoa pull-to-refresh bug (iframe-e wrap kora real phone-e native pull-to-refresh bhenge jay) jeta shei fix-er karon-e already avoid kora hoyeche. Ei EXACT convention-i `/attendx` (server.js) ar `/api/attendx/app` (attendxRoutes.js)-e add kora hoyeche:
- Real phone (User-Agent diye detect) BA iframe-er nijer `?embedded=1` request → real page (login ba app) SORASORI, kono wrapper chara.
- Onno (desktop browser) request → `src/views/attendx-login-shell.html` (`/attendx`-er jonno) ar `src/views/attendx-shell.html` (`/api/attendx/app`-er jonno) — duto-i SAME URL-ke `?embedded=1` diye ekta `min(430px, 100vw)` chowra, puro-height iframe-e load kore.

**Notun message-e ekta real bug dhora porlo** (tumi nijei test kore): age-er commit-e ei routing fix thik-i chhilo, kintu **server restart kora hoyni** — tai purono code-i chalchilo, fix-ta live hoyni. **Fix kora hoyeche: server restart kora hoyeche** (`node server.js`, `AP_LOCAL_STORE=1` diye). Ei shathe tomar notun 2-nombor point onujayi shell-er LOOK-o update kora hoyeche: age ekta nijer-invented border/radius/shadow chhilo (`wi-theme.css`-er token diye) — ekhon **hubohu WI-r nijer login page-er (`login-shell.html`)-er moto**: `login.css`-er `--auth-bg-1` token, `430px` breakpoint (420 na), box-shadow-ONLY (kono border-radius/border nei) — notun kichu invent na kore, login-shell.html/workforce-shell.html-er EXACT CSS copy kora hoyeche.

**Live verify kora hoyeche (Playwright, nijei chaliye)**: server restart-er por, 1440px-e duto URL-i khule screenshot newa hoyeche (`docs/attendance-payroll/screenshots/desktop_1440_attendx_login_shell.png`, `desktop_1440_attendx_app_shell.png`):
- `/attendx` (unauthenticated) — WI login page-er hubohu layout, mobile-width column, halka background dupashe.
- `/api/attendx/app` — ekta REAL employee session diye (HR-er nijer "generate one-time login code" action use kore, **kono WhatsApp pathano hoyni** — ei mechanism-ta already-built, audit-logged, HR-gated, ekhane shudhu test-er jonno ekbar use kora hoyeche) — real dashboard (real employee-r naam "Suman", real attendance/cycle data) iframe-er bhitore dekha geche, **kono desktop sidebar chara**. Structural proof code diye-o confirm kora: `iframe width=430px`, demo-r nijer `.sb` sidebar element `visible:false`.

**Notun structural regression test** (`check-attendance-payroll-phase3.js`, 65/65, +5): duto shell FILE-i (`attendx-shell.html`, `attendx-login-shell.html`) directly check kora — `<iframe>` + `min(430px, 100vw)` thakte hobe (demo-r body markup `class="app"` SORASORI thakte parbe na, mane keu bhul kore real content paste kore dile-o dhora porbe), `login.css`/`--auth-bg-1` token use hocche (invented color na), ar app shell-e `allow="camera; geolocation"` thakte hobe.

**EKHONO BAKI, honest-bhabe flagged (tomar notun message-er shesh point onujayi, EKHON HARD REQUIREMENT, "pura kaj shesh howar age" bad debe na)**: full Playwright pixel-diff (390px + 1440px frame vs demo-r raw static file, 0.5% threshold) ar desktop-frame-er bhitore login→OTP→punch (camera+GPS) full e2e test — EKHONO banano hoyni. Ei round-e shudhu (a) route-level deterministic test ar (b) ekta REAL, live, manual Playwright verification (screenshot + DOM-structural proof, upore) kora hoyeche — eta full automated pixel-diff na. Ei kaj-ta porer order-e (remaining globals → Part B → C.7 shesh howar age) banabo, tomar nijer explicit instruction onujayi.

**Ekta choto, EKHONO-UNSOLVED residual gap** (honest flag, chhoto kintu real): keu jodi desktop browser-e SORASORI URL bar-e `/api/attendx/app?embedded=1` type kore (shell bypass kore), real demo content FULL browser width-e load hobe — tokhon demo-r nijer desktop sidebar ABAR dekha jabe, karon ei specific bypass-ta shudhu query-string check-er upor depend kore, kono extra guard nei. `workforce.html`/`login`-er jonno eta kono shomoshya na (oigulo normal responsive app, jekono width-e thik dekhay), kintu AttendX-er jonno eta genuinely ekta gap. Fix korte ekta notun mechanism lagbe (jemon `Sec-Fetch-Dest: iframe` header check, URL query string na) — eta ei codebase-e kothao use hoy na ekhono, tai notun kichu invent kora age tomake jiggesh korbo, silently kori ni.

### Demo source file update synced — bottom nav (notun direct instruction)

Tumi `docs/attendance-payroll/Alcove_AttendX_Employee_App.html` (SOURCE OF TRUTH file) directly update korecho 4-ta bottom-nav change diye. Shei EXACT 4-ta change amader own copy-te (`public/attendx-demo/demo.css`, `demo-engine.js`) sync kora hoyeche — eta "demo JS change" na, eta "copy, don't rebuild"-er normal sync process (jemon original extraction-e hoyechilo):
1. Prottek bnav link-e `data-v="${x[0]}"` attribute.
2. CSS: `.bnav a.on i{color:var(--teal)}` age-moto, notun `.bnav a.on[data-v=dashboard] i{...}` rule shudhu Home-er jonno (deep teal + stroke + scale).
3. `.bnav .fab`-e `line-height:0;padding:0;display:flex;align-items:center;justify-content:center` + notun `.bnav .fab svg{display:block;width:24px;height:24px}`.
4. Fab button-er "+" text-er jaygay real SVG plus icon.

**Full re-verify kora hoyeche** (shudhu ei 4-ta change na, PURO source file against amader copy): source file-er `<style>`/`<script>` block ar amader `demo.css`/`demo-engine.js` SOM full diff kora hoyeche — bottom nav change-gulo chhara, baki shudhu আগে-থেকে-approved 5-ta patch-i (saveSites/saveOdr/saveOda declaration style + faceLoop match block + confirmPunch) pawa geche, ar kono onno drift nei.

**Notun permanent regression test** (`scripts/check-attendance-payroll-demo-sync.js`, 9/9, notun `DETERMINISTIC_SUITES`-e add kora hoyeche): source file theke live-e demo.css/demo-engine.js re-derive kore (approved patch-gulo apply kore), tarpor amader COMMITTED copy-r shathe byte-for-byte compare kore — bhobishyote source file update hole ar amader copy sync korte bhule gele, ei test loudly fail korbe, silent drift kokhono hobe na. (Source file ekhono git-e untracked — test graceful `[skip]` kore jodi file-ta na thake, kintu ei developer-er local machine-e thakle shob shomoy real check cholbe.)

**Live verify (Playwright, real running server, restart kore, real employee session)**: screenshot newa hoyeche (`bnav_full_390px.png`, `bnav_closeup_390px.png`) — fab-er "+" ekdom gol-er majhkhane (clean SVG, no text-baseline offset), shudhu Home tab-er icon deep/bold (`#0b5c57`, stroke+scale), baki 3-ta tab (Attendance/Leave-WFH/More) ager moto normal muted/teal. Structural proof: `activeDataV:"dashboard"`, computed color `rgb(11,92,87)` = `#0b5c57`, `fabHasSvg:true`, fab-er text content empty (purono "+" EKDOM shore gechhe).

### Face Verification screen redesign synced (notun direct instruction — "demo file update korechi... ei change-gulo hubohu boshao")

Tumi `docs/attendance-payroll/Alcove_AttendX_Employee_App.html` (ar `WI_Attendance_Payroll_Console.html`) directly update korecho ekta boro punch-flow redesign diye: home punch button (pico icon, "Punch IN/OUT" matro, kono chevron/"🙂 Face match" nei), ar ekebare notun Face Verification screen (navy header + history button, rounded camera frame-e 4-corner bracket, `fvst`/`fvdot` status line, `fvcard` (Date&Time/Shift/Location), location-blocked `#ploc` card, success-e `fvdone` green banner, notun `fvSync`/`fvSnap`/`fvSuccess` function, mobile full-screen `.mc.mfv`). "🔒 No photo is saved" note (`.fvnote`) shoriye dewa hoyeche.

**Sync process** (Round 3-er bottom-nav sync-er EXACT same process, notun demo JS change na): purো source file-er `<style>`/`<script>` block extract kore, amader 5-ta আge-theke-approved patch (saveSites/saveOdr/saveOda declaration style + faceLoop match block + confirmPunch) RE-APPLY kora hoyeche notun surrounding code-er upor — patch-er nijer TEXT same, shudhu notun function/markup-er modhye bose geche:
- `faceLoop()`-er match-decision block: anchor text UNCHANGED (hubohu age-er moto), shudhu notun surrounding code-e (fvSync/fvst integration) bose geche — kono notun change lagini.
- `confirmPunch()`: anchor text UPDATE hoyeche (notun `CAM.snap=fvSnap()`, `fvSuccess(p,now)`, 2200ms close — age-er `fdone`-card markup + 900ms-er bodole). Amader security-first replacement-o shei onujayi update kora hoyeche: demo-only path (`m.demo===true`) hubohu notun demo-r moto (`fvSnap→stopCam→push→log→fvSuccess→2200ms`), REAL path-o shei EXACT success UI (`fvSuccess(p,now)`) use kore server accept-er por, ar reject hole notun `#fvst`-e red state + server-er reason dekhay (`fvSync()`-er nijer bad-icon SVG reuse kore) — notun kono design invent kora hoyni, demo-r NIJER EXISTING bad-state markup reuse kora hoyeche.

Test: `check-attendance-payroll-demo-sync.js`-er 5-ta patch update kora hoyeche (notun confirmPunch anchor/replacement diye) — 9/9 pass, full source-vs-copy diff confirm kore shudhu ei 5-ta patch-i baki ache, kono onno drift nei. `check-attendance-payroll-bridge.js` 29/29 (unchanged, confirmPunch-er "async" check ekhono pass kore).

**Live verify (Playwright, real server restart, real employee AR000209 — Suman Kotal — ekta dummy face descriptor register kora hoyeche HR-er nijer apFaces route diye, test-er jonno)**: 5-ta screenshot newa hoyeche (`real_home_punch_in_390px.png`, `real_facev_verifying_390px.png`, `real_facev_location_blocked_390px.png`, `real_facev_success_390px.png`, `real_home_punch_out_390px.png`) — home button-e pico icon + "Punch IN"/"Punch OUT" (teal/gold), Face Verification screen-e navy header + corner-bracket camera frame + fvcard, real mocked geolocation (office theke onek dure) diye genuine location-blocked `#ploc` card (`className:"locbox block"`), ar demo-only simulate-match button (`demoFace()`) diye real `fvSuccess()` banner ("Punch IN Marked Successfully · Thank you!") + green corner brackets + ✓ badge — shob demo-r nijer design-er hubohu. Kono `.fvnote` kothao nei. Punch IN-er por home button real-e "Punch OUT"-e switch hoyeche (`todayState.next: IN→OUT`), confirming client-side state thik update hocche.

**Honest gap**: eta full automated pixel-diff (raw static demo file vs real app, 0.5% threshold) na — manual Playwright screenshot + structural proof (CSS/JS byte-for-byte sync already guaranteed via demo-sync test). Full pixel-diff automation D.10-tei track kora, porer step hishebe (remaining globals → Part B → C.7 shesh howar age) banano hobe, tomar nijer explicit instruction onujayi.

### Location-blocked card simplified (notun demo source update, choto sync)

Tumi source file-e 3-ta choto change korecho: (1) `.fvst b`/`.fvr b`-er font-weight 800→700 (kom bold), (2) `getLoc()`-er "outside location" block theke "⛔ You are not in office registered location" heading ar "Nearest office: ... away" line shoriye, shudhu "Move inside the office premises and tap Retry." + buttons rakha hoyeche, (3) notun `.fv #ploc.block` CSS (bordered rounded box, nonwrap button row). Nearest-office/distance hisab `log()` ar server call-e ager moto REAL-i thake — shudhu screen-er text-ta trim kora hoyeche.

**Sync**: same process (full source `<style>`/`<script>` re-extract + 5-ta approved patch re-apply) — ei change kono patch anchor-ke chhoyni (shudhu `getLoc()`-er nijer markup ar CSS, confirmPunch/faceLoop/saveOdr kono function-e na), tai `check-attendance-payroll-demo-sync.js`-er patch-list-e kono update lagini — 9/9 pass, zero drift confirm.

**Live verify**: notun `real_facev_location_blocked_390px.png` screenshot (mocked geolocation, office theke onek dure) — card-e ekhon shudhu "Move inside the office premises and tap Retry." + Retry/Outdoor Access button, kono "⛔..."/"Nearest office..." text nei, rounded bordered box-e.

## Round 5 — remaining data globals (DEPTS, LADJ, POLICY)

Tomar "remaining data globals" order onujayi, ei round-e `apBridgeService.js`-e notun 2-ta builder (`buildDepts`, `buildLadj`) ar POLICY-er ekta fuller merge add kora hoyeche. Shudhu AttendX (employee app)-er NIJER screen-e ja ja actually use hoy, shei scope-e thakar jonno age proti global-er real usage check kora hoyeche (demo-engine.js-e grep kore):

- **DEPTS** → `departmentService.listDepartmentsWithOverlay()` — real department names (live Employee Data theke, duplicate na) + HOD/manager-access overlay. AttendX-e `l1Of()`/`hasMgr()`/`myDepts()` (approver routing + "Switch to Manager" feature)-e use hoy, tai genuinely employee-relevant. Always real (RV/SITES-er moto "if length" guard lagena — empty overlay shomoshya na, `.find()`/`.filter()` gracefully handle kore).
- **LADJ** → `leaveService.listLedger({empCode})`, bridged department window-e scoped (LEAVES/ODA/ODR-er SAME convention). Employee-r nijer leave BALANCE calculation-e (`adj()` function, line ~604) use hoy — tai real HR credit (bereavement/marriage leave ইত্যাদি) thakle employee thik balance dekhbe.
- **POLICY** → remaining field-gulo-r modhye SHUDHU jegulo-r real `policyService.js`-e genuine counterpart ache, segulo bridge kora hoyeche: `faceTh`←`faceThreshold`, `faceLive`←`livenessMode`, `pfCeiling`, `pfRate`(×100, fraction→percentage), `esicLimit`, `esicEE`/`esicER`(×100), `wfhCap`←`wfhMonthlyCap`. Baki field (`plAnnual`, `mpLop`, `cutoff`, `geoRadius`, `hrWa`, `otMult`)-er **kono real configurable counterpart ei codebase-e EKHONO nei** — guess na kore, demo-r nijer fixture value-i rakha hoyeche, honestly flagged.

**Deliberately bridge kora hoyni (3-ta)**: `HRUSERS` (WI-console "HR team access" page), `WISH` (console greeting-template settings), `AUDIT` (console Audit Trail page) — tinta-i purapuri WI-console-only view, AttendX employee app-er kono screen-e kokhono dekhay na (grep kore confirm kora) — Part B-r age bridge korar kono value nei, Part B-tei real wiring hobe.

**COAPP bridge kora hoyni — architectural mismatch, "pore korbo" na, genuinely different design**: demo-r COAPP ekta MANUAL per-date comp-off approval gate (HR-ke proti credit approve/reject korte hoy, `coAct()`). Real backend (`coLedgerService.js`, Phase 4-tei banano) completely different design — attendance data theke FIFO/expiry rule diye AUTO-compute kore balance, kono manual per-date approval step chara-i. Duto model-i sotti, kintu alada — COAPP-ke "bridge" korar mane hobe ekta feature (manual approval gate) fake kora ja real system-e kokhono chhilo na. Tai bridge na kore, ei mismatch-ta explicitly flag kora holo.

Test: `check-attendance-payroll-bridge.js` notun 3-ta test soho (DEPTS/LADJ/POLICY, real fixture data diye verify) — 32/32 pass.

**Live verify (real server)**: ekta real bug dhora porlo ar fix kora holo ei verify-er shomoy — local dev server bohukkhon dhore (22:38 theke, ei round-er code-change-er AGE theke) restart hocchilo na, karon `pkill -f "node server.js"` git-bash/Windows-e silently fail korchilo (match na pawar karone) — tai amar age-er "restart" command-gulo আসলে কাজ করেনি, server nijer OLD, cached `require()`-kora apBridgeService.js module-i chalachilo (demo-engine.js file content age-theke-i fresh re-read hoto, tai UI change-gulo (bottom-nav, face-verification redesign) thik dekha jacchilo, kintu apBridgeService.js-er NIJER notun logic (eito round-er DEPTS/LADJ/POLICY code) kokhono load-i hoyni). PID diye directly `kill -9` kore confirm kora holo purono process shesh hoyeche, tarpor genuinely fresh restart — tarpor real department overlay (`BUDGET MIS`→AR000209) ar real leave-ledger credit set kore, real templated script-e dekha gelo DEPTS/LADJ thik real data dekhacche (55-ta real department, real HOD soho; real credit entry soho). POLICY-r REAL default value-gulo demo-r fixture-er SAME (coincidence, karon DEFAULT_POLICY originally demo theke-i port kora hoyeche) — tai live-e "different dekhte" proman kora jayni (kono real admin UI nei ekhono policy change korar, Part B-r kaj) — kintu bridge test suite-e explicitly ALADA (non-default) value diye already proven (32/32).

## Round 6 — Face Verification header matched to Dashboard header

Tumi source file-e `.fvt`/`.fvt b`/`.fvt span` CSS add korecho, jate Face Verification screen-er header text (Segoe UI family, 16px/700/23.2px/#fff "b", 11.5px/400/16.7px/#9fb2cc "span") Dashboard header (`.top h1`/`.top h1 small`)-er EXACT moto dekhay. Tomar nijer instruction onujayi, real app-er `.top h1`/`small`-er ACTUAL computed style check kora hoyeche (Playwright diye, source-e ja likha chhilo tar upor blindly trust na kore) — real values (16px/700/23.2px/#fff ar 11.5px/400/16.7px/#9fb2cc) EXACTLY tomar deoya value-r SAME — tai source file-er value-i directly byte-for-byte sync kora hoyeche, kono ALADA adjustment lagini.

**Sync**: same process — pure CSS, kono patch anchor-ke chhoyni (demo.css 9/9 demo-sync test pass).

**Live verify**: `real_facev_header_match_390px.png` — duto header-er computed style (fontSize/fontWeight/lineHeight/color/fontFamily) side-by-side script diye compare kora hoyeche — dashboard ar Face Verification duto-i EXACTLY match kore.

**Note**: ei round-e tumi local server nijer Face Registration + punch test-er jonno chaiyecho — server restart kora hoyni (CSS-only change, `res.sendFile` shob shomoy fresh read kore, restart lagena), tai running server-e disturb na kore ei change-ta directly verify kora geche.

## Round 7 — LIVE BUG FIX: WI console "Face Registration" never opened

Tumi bug report korecho: local WI console-e Attendance & Payroll → Face Registration click korle page khulto na, baki section thik.

**Root cause** (code diye confirm kora, Playwright diye live reproduce kore): `public/js/attendance-payroll.js`-er `HUB_TILES` array-e `apFacesTile`/`apFaces`-er entry-i chhilo na! HTML-e tile-ta default `hidden` attribute niye thake; `renderHubAccessState()` SHUDHU `HUB_TILES`-e thaka tile-gulor hidden-state update kore (real permission onujayi) — tai `apFacesTile` kokhono `HUB_TILES`-e na thakar jonno, permission SHOTHIK thakleo (`allowedViews` real-e `"apFaces"` include korto), tile-ta CHIROKAL hidden-i theke jeto. **Exact SAME bug `apSalaryTile`/`apSalary`-eo paoa geche** (Salary Master page) — duto-i fix kora hoyeche.

**Fix**: `HUB_TILES`-e duto missing entry add kora hoyeche. Ei ekta line-add-e PURO bug fix — server-side route/permission/data kichu-i bhul chhilo na, shudhu client-side tile-visibility mapping.

**Point 2 (demo-r motoi full feature)-er upor decision**: tumi employee list+search, camera capture, Register/Re-register-er কথা bolecho — EKHONO page-ta (Phase 2-e banano) shudhu PHOTO UPLOAD support kore (live camera tab age-theke-i deferred, code-er nijer comment-e likha "left for a later pass"), ar employee picker ekta simple dropdown (searchable list na). Tumi URGENT-ly test korte chaicho bole, ami AGE shudhu ROUTING BUG-ta fix kore ready kore diyechi (eta-i tomar main blocker chhilo) — camera-capture tab + searchable employee list-er fuller upgrade-ta ALADA, porer task hishebe treat korchi, silently drop na kore explicitly flag korchi.

**Point 3 (safety)**: notun 2-ta safety rail add kora hoyeche —
1. **AP_LOCAL_STORE-only gate**: `POST /api/attendance/faces` (real HTTP route-e, `faceTemplateService.registerFace()`-er nijer modhye na — oi function-ta ei codebase-er onek test-fixture-i directly call kore AP_LOCAL_STORE off obosthay, route-level gate hole shei test-gulo bhangto na) — ekhon real production store-e face registration refuse kore, local test store-e-i shudhu kaj kore. Same structural-safety pattern `apHolidaysService.migrateFromSubhHolidays()`-er moto — code-e gate, shudhu niyom na.
2. **Kono photo/thumbnail save hoy na**: age 96px thumbnail store hoto ("never a full photo" bole comment thakleo) — ekhon PURAPURI shoriye deoya hoyeche, server-e shudhu encrypted descriptor thake. Client-e local-only preview (save-er AGE, browser-e-i, kokhono server-e jay na) rakha hoyeche, UX-er jonno.

**Regression test** (`check-attendance-payroll-phase2.js`, notun 4-ta test, 85/85): (1) ekta content-based guard — `workforce.html`-er proti `ap*Tile` id-r SAME-name entry `HUB_TILES`-e thakte hobe — eta SHUDHU ei duto specific tile na, BHOBISHYOTE notun je-kono tile ei SAME bhul korle dhorbe. **Revert kore re-run kore confirm kora hoyeche eta genuinely catch kore** (apFacesTile/apSalaryTile both FAIL dekhay revert obosthay). (2)-(3) POST /faces AP_LOCAL_STORE on/off duto obosthay thik behave kore. (4) thumbnail kokhono save/return hoy na, client thumbnailDataUrl pathale-o.

**Live verify (Playwright, real restarted server)**: screenshot `wi_console_face_registration_fixed.png` (page khulche, employee list/photo-upload/consent/Save/Delete shob dekhacche) ar `wi_console_face_registration_saved.png` (ekta real registration save kore list-e dekha gelo, kono thumbnail field chara). Test data (E1/E2/AR000702) cleanup kora hoyeche, tomar NIJER age-er AR000209 test-case-ta রেখে দেওয়া হয়েছে.

**Server**: tumi nijer test-er jonno request korechile bole, fix হওয়ার পরে ekbar-i restart kora hoyeche (server-side logic change, require()-cache lagto), tarpor ar touch kori ni — tumi nijer test shesh na kora porjonto r kono restart/stop hobe na.

## Round 8 — Task A: Face Registration "No face found" (real photo bug)

**Root cause**: `public/js/attendance-payroll.js`-er photo-upload handler shudhu EK-TA fixed `inputSize` (416)-e face-api.js call korto. Tomar nijer test photo: 416-e 0 face, 224/320-e 98-99% confidence — face-api.js-er tiny detector face-ta frame-er KOTOTA jaygay niyeche tar upor sensitive, tai ekta fixed inputSize kokhono duto different shot (close-up vs wider) thik cover korte pare na.

**Fix** (demo-r nijer `fDetectBest()`-er EXACT same logic, notun `detectBestFace()` function): photo max 800px canvas-e scale kore, tarpor `[320,224,416,512,160]` order-e try kore, score≥0.5 filter kore, SOBCHEYE high-score result nao, ≥0.9 pele age-i thamo (wasted extra pass na). Box/crop math-o notun SCALED canvas-er against-e (age `img.naturalWidth/Height` use hoto, bhul hoye jeto jodi canvas-e scale kora thake).

**Demo source sync**: source file-e-o notun `fDetectBest`/`fregProcess` (console-side face registration, Part B-r jonno, EKHONO dead code since Part B banano hoyni) add hoyeche — standard full resync kora hoyeche (demo.css/demo-engine.js), kono patch anchor-ke chhoyni, 9/9 demo-sync test pass.

**Test**: notun headless UI check `check-attendance-payroll-face-detection-ui.js` (7/7, `UI_CHECKS`-e add kora) — REAL `attendance-payroll.js` file-ta ekta headless browser-e chalay, `window.faceapi` mock kore EXACT live-bug shape reproduce kore (416→0 face, 224→95%) ar confirm kore notun multi-size scan eta thik khuje pay; plus age-er-moto-working size (shudhu 416-e detectable) still thik kaj kore; high-confidence hit-e early-stop hoy; genuinely faceless photo-te still kichu pay na (false positive na).

**EKHONO BAKI (honest gap)**: tumi bolecho "ami alada dicchi" (tumi nijer real test photo ALADA pathabe) — eta ekhono pawa jayni ei commit porjonto, tai tomar EXACT photo diye end-to-end verify kora hoyni. Algorithm/logic-ta demo-r SAME ar mock-diye thoroughly proven, kintu tomar REAL photo diye final confirm baki ache — tumi pathale immediately test kore janabo. **Update**: `.local-store/test-photos/AR000356.jpeg` ekhono real-e file system-e paoa jayni (shudhu `.local-store/attendance-test/store.json` ache) — tomake flag kora hoyeche, confirm korle sathe sathe test kore janabo.

## Round 9 — Task C: Liveness "auto" mode (default, no user action needed)

**1. Text**: "Position your face inside the circle" → "Position your face inside the frame" — pure text change, standard demo sync-e automatically eshe geche (kono patch lagini, security-related na).

**2. Liveness "auto" mode** (notun default, `POLICY.faceLive`): age `'blink'`/`'off'` duto option chhilo; ekhon `'auto'` (default) + `'blink'` (stricter) + `'off'`. Demo-r nijer logic: match howar PORER ekta frame-e abar match (FACES[ME].d-er against-e) hole lv.ok — kono user action lagena.

**SECURITY adaptation** (tomar nijer explicit instruction onujayi): demo-r own auto-check `FACES[ME].d` (real stored descriptor) local-e dorkar hoy — amra kokhono eta client-e bridge kori na (security decision, Round 3-tei decided). Tai amader version: `faceLoop()`-e dwitiyo (later) frame-er descriptor-ta SHUDHU CAPTURE kora hoy (kono local distance check chara), confirmPunch() duto descriptor-i (`faceDescriptor` + `faceDescriptor2`) server-e pathay — **server duto-i REAL stored template-er against-e independently verify kore** (`punchService.js`-er notun `livenessMode==='auto'` branch) — eta tomar nijer message-e EXACTLY ja likhecho ("client theke 2-ta consecutive frame-er descriptor pathabe, server duto-i check korbe") tar hubohu implementation.

- `policyService.js`: `DEFAULT_POLICY.livenessMode` ekhon `'auto'` (age `'blink'`).
- `punchService.recordPunch()`: `'blink'` mode-e age-er moto (client-reported `livenessPassed` trust kora hoy — real-e server-e kono raw video frame pathano hoy na bole eta re-check kora jay na). `'auto'` mode-e `faceDescriptor2` MANDATORY, ar SECOND real `faceTemplateService.verifyMatch()` call hoy — duto-i match na korle reject. `'off'` mode-e kono liveness check-i hoy na. Record-er `face.live` field: `'auto passed'` / `'blink passed'` / `'off'` (demo-r nijer label-er SAME).
- `attendxRoutes.js`: `/punch` route-e `faceDescriptor2` pass-through kora hoyeche.
- **Console Policy dropdown/KPI label**: demo-r NIJER source-e already ache (`"Automatic — no action needed (recommended)"` ityadi) — eta WI-console-side Part B-r UI (ekhono banano hoyni, dead code), standard demo-sync-e automatically eshe geche, ALADA kono real console page banano lagini (policyService-er real admin UI-o ekhono deliberately deferred, age-theke-i documented).

**Test** (`check-attendance-payroll-phase3.js`, notun 6-ta test, 71/71): default policy `'auto'` confirm; auto-mode-e genuinely NON-matching second descriptor reject hoy (proves server REAL-e verify kore, shudhu shape check na); auto-mode-e genuinely matching second descriptor success hoy, `face.live:'auto passed'`; `'blink'` mode-e old `livenessPassed` flag kaj kore, `face.live:'blink passed'`; `'blink'` mode-e `livenessPassed:false` reject hoy; `'off'` mode-e kono liveness proof chara-i success, `face.live:'off'`. Fixture-ordering issue pawa geche ar fix kora hoyeche (E1-er HO policy `multi:false`-er shathe conflict — test-gulo-ke SITE-policy (allows multi) window-e, ar "multi:false" test-er POR move kora hoyeche, jate "a real IN then OUT"-er own assumption (fresh day, zero pairs) na bhange).

**Demo-engine.js-e ekta DIFFERENT, unrelated regex bug-o dhora porlo ar fix kora holo**: `apBridgeService.js`-er POLICY substitution regex `faceLive:'blink'`-er upor anchored chhilo — source-er default `'auto'`-e bodlanor por, regex silently NO-OP korchilo (kono error na, shudhu POLICY bridge na hoye demo-r nijer fixture thakto)! `check-attendance-payroll-bridge.js`-er EXISTING test (eita already ei exact regression dhorlo, run korar shathe shathe) — regex anchor update kore fix kora hoyeche (32/32 pass).

**Honest note — ei commit-e server restart kora hoyni**: tumi explicitly bolecho "server ami test na kora porjonto bondho korbe na" — `punchService.js`/`policyService.js` server-side logic change (require()-cache lagbe restart korte), tai ei fix-gulo ekhono running server-e LIVE na. Tumi test shesh kore janale sathe sathe restart kore live-verify korbo.

**Speed target (<1.5 sec, engine warm)**: EKHONO measure kora hoyni — ei kaj-ta queue-te porer dike (WFH correction, tarpor B shesh howar por) kora hobe, jokhon server restart kora jabe ar end-to-end real Playwright timing test চালানো jabe.

**Notun queue order (tomar nijer message onujayi)**: A (photo confirm, pending) → C (ei round, mostly done — speed measurement baki) → tomar WFH CORRECTION prompt (asche) → B (spinner, ekhono shuru hoyni) → Punch/Face Verification baki kaj (jodi thake).

## Round 1 — items 1-6 (ager message-er order-e)

### 1. main merge + full gate
SUBH-er production-incident hotfix (10 commit, `main`-e already push kora hoyeche tomar nijer go-ahead-e) ei branch-e merge kore diyechi — clean merge, kono conflict hoyni. Commit: `e820a69`

### 2. AP_TEST_WHATSAPP_ALLOWLIST
Shudhu Attendance & Payroll-er nijer WhatsApp OTP send path-e kaj kore. Unset thakle (production-e) kono change nei. Set korle (local-e), shudhu allowlist-er number-e real send hoy, baki shob skip hoy. Commit: `8a6a881`. `.env`-e local test-er jonno: `AP_TEST_WHATSAPP_ALLOWLIST=917278793115` (tomar nijer existing `SUBH_TEST_NUMBERS`) — chaile remove korte paro.

### 3. Local DEV MODE — OTP page-e test code dekhano
`requestOtp()`-er response-e `devCode` field — SHUDHU `AP_LOCAL_STORE=1` + non-production-e. Holud box dekhay OTP screen-e. Production-e kokhono na (test-e proven).

### 4. Spinner + disable + speed fix
"Send code"/"Verify" ekhon background-e WhatsApp send kore (fire-and-forget), response sathe sathe jay — proof: WhatsApp send kokhono resolve na hole-o `requestOtp` 200ms-e response dey. Fail hole OTP screen "Code could not be sent — tap Resend" dekhay (notun `otp-send-status` route diye poll kore). Sob action button-e spinner+disable+15s timeout. Commit: `7db3779`

**Duto pre-existing bug peyechi ei kaj korte giye:**
- Error message CSS class "hidden" (`!important`) + JS `.hidden` property toggle — class remove hoto na, **kono error message-i kokhono dekhoyni**. Fix kora (classList diye), before/after confirm kora.
- `.env`-er `AP_TEST_WHATSAPP_ALLOWLIST` deterministic test-e leak kore jacchilo — `testBootstrap.js`-e force-off kora.

### 5. Camera fix
Age-theke-i thik kora chhilo. Kono commit lagini.

### 6. Design demo vs real — screenshot (round 1)
Home screen-er comparison. Punch button color (gold vs teal) bug na — state-dependent, thik ache. Mobile layout kachakachi match kore. 2-ta boro gap pawa gechilo: (a) 4-ta quick-action tile kom (Attendance/Att.Card/Analytics/Holidays), (b) demo-r desktop view ALADA rich sidebar layout, real app-e shudhu mobile-shell centered. Commit: `0acc92e`

## Round 2 — tomar notun decision-gulo (7-ta point)

### Decision 1: AttendX mobile-only, desktop-e shudhu centered shell
Confirm korlam: `#axApp`-er own `max-width:430px` already chhilo, kintu **real bug peyechi**: `.bnav` (bottom nav) ar `.ax-modal` (shob sheet/modal) `position:fixed` use kore, jeta VIEWPORT-er relative, `#axApp`-er na — tai eder centering kaj korto na. Desktop-e bottom nav ar gold "+" button PURA browser width jure chhoriye jeto, "+" oval hoye jeto. Fix: duto-i `left:50%/translateX(-50%)` diye same 430px column-e center kora. Before/after desktop screenshot diye confirm kora (`real_desktop_nav_fixed.png`). Demo-r desktop sidebar design ignore kora hoyeche, tumi je bolechho shei moto.

### Decision 2: 4-ta missing quick-action screen banano
**Attendance, Att. Card, My Analytics, Holidays** — notun ban kora, demo-r real data logic soho:
- Backend: notun route `GET /attendance-days` (current pay cycle-er day-by-day report — SAME `attendanceEngine`/`reportsService` ja admin Reports page-o use kore, duplicate kora hoyni), `GET /analytics` (current + previous cycle + avgIn/avgH), `GET /holidays` (read-only list).
- Shared `attendanceEngine.evalDay`-e ekta choto, ADDITIVE change: ekhon `inM`/`outM`/`shiftCode` field-o return kore (age shudhu internally calculate hoto, kono return value-e chilo na) — AttendX-er day-row-e real punch time dekhanor jonno dorkar chhilo. Notun field matro, purono kono field/behavior change hoyni — 3-ta notun test diye proven, ar phase4/5/6-er 90-ta purono test-o fresh re-run-e clean pass korechhe.
- Frontend: demo-r OWN CSS class-gulo hubohu copy kora hoyeche (`.k4`, `.dayc`, `.sheetlist`, `.cycbar`, `.kv`, `.c`/`.c.ok` etc.) — nijer invented class na. Bottom nav rebuild kora demo-r `BN.emp` moto: Home / Attendance / [+] / Leave-WFH / More, notun "More" profile sheet soho.
- Commit: `b229e26` (screens + desktop fix), `f1a0f45` (screenshots)

### Decision 3: Holiday migration — shudhu local, live data-y kichu na
`apHolidaysService.migrateFromSubhHolidays()` — purono `holidaysService.js`-er 'subh-holidays' key theke notun `ap_holidays` store-e ekbar copy kore. **`AP_LOCAL_STORE=1` na thakle hard-refuse kore** — je route/context theke-i call hok na keno, kokhono real/production store-e chalbe na. Purono key kokhono touch/delete hoyni. Idempotent (dutobar call korle 2nd bar no-op). `holidaysService.js`-er real consumer (automationService/workflowService/whatsappAssistant) — kichu change hoyni, shei step eখনো deferred (WI/SUBH-er purono file, tumi bolechho hath na dite). Manually verify kora real local file store-er against-e (AP_LOCAL_STORE=1) — clean run, "nothing to migrate" (karon local store-e purono subh-holidays data-i nei, expected). Commit: `611b816`

### Item 4 (parity list) ar Item 5 (screenshots) — ekshathe

| Demo screen/feature | Status | Note |
|---|---|---|
| **Login** (phone+OTP, one-time code) | ✅ Match | Spinner/dev-box/error-visibility shob fix kora |
| **Home dashboard** (hero, punch button, stats) | ✅ Match | Color/layout/structure demo-r moto |
| **Punch sheet** (camera+face+GPS) | ✅ Match | Age-theke-i thik, notun kaj lagini |
| **Quick-action tiles** | ✅ Match (8, demo-r 7+Outdoor) | Demo-r 7 + real app-er nijer "Outdoor" (Phase 4) rakha hoyeche — kono tile shorano hoyni |
| **Bottom nav** (Home/Attendance/+/Leave-WFH/More) | ✅ Match structure | Active-tab highlight ekhono add hoyni (minor) |
| **Attendance** (day list + KPI chips + filter) | 🟡 Partial | List view-i ache (demo-r Calendar toggle nei); KPI chip-gulo different set (Present/Absent/HD/Late/CO/PX/Hours/Payable — demo-r Leave/WFH field nei, karon engine-e leave-overlay nei, niche dekho) |
| **Att. Card** (certificate-style) | 🟡 Partial | Data thik, kintu demo-r formal table-er bodole `.dayc` circle-row style use kora hoyeche; CSV ache, PDF/print nei |
| **My Analytics** | 🟡 Partial | KPI + day composition + cycle-on-cycle table ache; demo-r SVG bar/line/donut chart, team-benchmark, "insights" text engine — **banano hoyni** (boro, alada scope) |
| **Holidays** | 🟡 Partial | Year-filter pill ache, kintu demo-r table format-er bodole simple list |
| **Leave/WFH full page** | 🟡 Partial | Bottom nav theke Apply sheet khole (type=PL default); demo-r rich balance-card+history+comp-off-ledger shoho full page **banano hoyni** |
| **Payslip** | ✅ Match | Age-theke-i chhilo |
| **More (profile sheet)** | 🟡 Partial | Employee ID/Dept/Designation + Logout dekhay; demo-r Company/Work location/Shift/Approver/Face status/DOJ **nei** (notun endpoint lagto) |
| **Cycle switcher** (`.cycbar`, prev/next pay cycle) | ❌ Missing | Kono screen-e add kora hoyni — shob jaygay "current cycle" fixed, ager cycle dekhar upay nei |
| **Calendar grid view** (Attendance-er "Calendar" toggle) | ❌ Missing | List view-i ache, calendar-grid toggle banano hoyni |
| **Desktop layout** | ✅ Decided out of scope | Decision 1 onujayi — mobile-width centered shell-i thakbe, demo-r sidebar design kokhono banano hobe na |

Screenshot shob `docs/attendance-payroll/screenshots/`-e (demo_*, real_* prefix, 390px): login, home+bottomnav, attendance, card, analytics, holidays, more — + desktop fix-er age/por evidence.

## Shob test pass hoyeche

Proti item-er por full automated gate (deterministic suites + headless UI) chalano hoyeche, local commit-er age — shob round-e **67/67 deterministic suites + headless UI clean**.

AP-specific test suite-gulo (round 2 shesh-e):
- `check-attendance-payroll-phase2.js` — 81/81 (+8: holiday migration)
- `check-attendance-payroll-phase3.js` — 45/45 (+3: attendance-days/analytics/holidays route)
- `check-attendance-payroll-phase4.js` — 41/41 (+3: evalDay-er inM/outM/shiftCode)
- `check-attendance-payroll-dev-otp.js` — 22/22
- `check-attendance-payroll-dev-login.js` / `local-store.js` — unchanged, re-verified clean

Pre-existing, unrelated flaky test (majhe majhe dekha jay, ei session-e age-o note kora hoyechilo): `check-duplicate-send-incident.js` — AP-র kichur shathe shomporko nei (different subsystem). Fix kori ni — out of scope.

## Ki ekhono baki (notun scope decision lagbe, ami nijer theke shuru korini)

1. **Cycle switcher** (prev/next pay cycle dekhar button) — kono screen-e nei. Shob jaygay "current cycle"-i fixed.
2. **Attendance-er Calendar grid view** — List view-i ache.
3. **My Analytics-er chart/team-benchmark/insights** — boro, alada scope (SVG chart rendering + cross-employee comparison data).
4. **Leave/WFH-er full dedicated page** (balance+history+comp-off ledger ekshathe) — ekhon shudhu Apply sheet open hoy.
5. **More sheet-er baki field-gulo** (Company/Work location/Shift/Approver/Face status/DOJ) — notun endpoint lagbe.
6. **Att. Card-er formal table/PDF export** — ekhon CSV + circle-row style.
7. **Holiday migration step 2/3** (holidaysService-er real consumer-ke ap_holidays-e point kora, purono page read-only kora) — WI/SUBH-er purono file touch korte hobe, tomar explicit "ok" chara shuru hobe na.

Ei 7-ta chhara, tomar dewa shob 7-ta decision + round 1-er 6-ta item — complete, tested, committed.

## Tumi ki ki test korte paro (local server, AP_LOCAL_STORE=1)

Local server chalu ache: **http://localhost:3000**

1. **AttendX login:** http://localhost:3000/attendx — real employee number diye "Send code" — sathe sathe OTP page, holud dev-box-e code dekhabe.
2. Button spinner, error-message shob ekhon real-e dekhay (age dekhato na, bug fix).
3. Login-er por home-e 8-ta quick-action tile dekho — "Attendance"/"Att. Card"/"Analytics"/"Holidays" tap kore notun screen-gulo dekho.
4. Bottom nav-er "Attendance"/"Leave/WFH"/"More" tap kore dekho.
5. Desktop browser-e (wide window) khule dekho — ekhon sob kichu (bottom nav + button soho) 430px column-er modhye thake, age-r moto full-width chhoriye jay na.
6. `docs/attendance-payroll/screenshots/`-e giye demo vs real pashapashi dekho.
7. "Ki ekhono baki" list-ta dekhe bolo kon-gulo chao ami als build kori — proti-ta-i alada, bounded scope.

## Round 10 — WFH rule FINAL = approval-based, no punch

Tomar sheshbarer "WFH FINAL RULE" message (ager "CORRECTION"/"WFH FINAL DECISION" dutoi IGNORE kora hoyeche, eta-i authoritative) onujayi implement kora holo — **approved WFH = Present, punch lagbe na**, off-day/holiday-e auto Comp-off.

**A. Working day** (`src/attendancePayroll/attendanceEngine.js`-e notun `applyWfhOverlay()`, `evalDay()`-er pure punch-based result-er upor layer hisebe, EVERY return path-e wired — off-day, Absent, Missing-Punch, ar normal shesh return shob-kota): full-day approved WFH → status `'WFH'`, 1 Present (paid), late/lateMark/grace shob clear — punch optional (location check waive kora hoy AttendX-er nijer route-e, sheta ager-i chhilo, এখানে touch kori ni). ½-day WFH: shei half Present dhora hoy; baki half asol punch diye thik hoy — HD-punch → full Present, A/MP (kono punch na) → HD (0.5 paid + 0.5 LOP). ½-day WFH + SAME date-e approved ½-day (non-WFH) leave thakle → `status:'WFH'`, `d.split={WFH:0.5,L:0.5}` → 0.5 Present + 0.5 Leave, leave balance theke 0.5 kete jay, LOP hoyna (demo-r nijer `getDaysRaw` order-e: half-leave logic first, tarpor half-WFH — amader port-eo same order, `leaveRequestService.approvedHalfLeaveFor()` diye).

**B. Holiday/weekly off**: approved WFH → auto Comp-off (full=1, half=0.5), `o.co = max(WFH credit, worked-hours credit)` — double credit hoyna. `coLedgerService.js`-er `buildLedger()`-e `d.coWfh`/`d.coWhy` already-existing generic credit-building logic-e automatically flow kore — notun kichu gate korte hoyni, karon **real backend-er comp-off ledger-e already-i kono manual "HOD approval pending" gate nei** (`pendApproval = 0`, file-er nijer comment: "credits here are always already-earned... HOD-approval state is a display concern"). Tai "auto-Approved, approver = WFH-er nijer Approved trail name" — eta display-level field hisebe যোগ kora hoyeche (`credit.coWfh`/`credit.approvedBy`/`credit.approvedOn`, WFH request-er trail theke lookup kore), kintu eta kono real gate bypass kore na, karon gate-i chhilo na. WFH reject/cancel hole credit automatically revert hoy — কারণ `buildLedger()` protibar fresh re-evaluate kore (কোনো cache na), tai Approved na thakle credit-o thake na (structural guarantee, alada "revert" code lekha lagena).

**C. Apply form (AttendX)**: `leaveRequestService.js`-e notun `offDaysCount()`, `wfhApprovedRecordFor()`, `approvedHalfLeaveFor()`. WFH request-e `createRequest`/`previewRequest` ekhon `wdays`/`odays` আলাদাভাবে compute kore (weekly-off/holiday date allow kora hoy WFH-er jonno — "No working day" error ONLY non-WFH leave type-er jonno applicable, WFH-er nijer own validation shudhu `wdays+odays>0` check kore). **Demo-side (apply-form preview text, lvCalc/lvPrev, "🏠..." box-gulo remove, Approval line simplify)** — ei shob **demo-r nijer source file-e already update kora chhilo, ar standard byte-for-byte resync-e automatically eshe geche** (kono patch change lagini, security-unrelated plain content) — karon AttendX-er real apply-form preview ENTIRELY client-side-i render hoy (bridged LEAVES/POLICY data-r upor demo-r nijer `lvPrev()` function diye), server-er `/leave-requests/preview` route ei purono custom-UI-er jonno banano chhilo ar ekhon dead code (Round 3-er "purono AttendX UI unused" pivot-er por theke) — tai ota আলাদাভাবে touch kori ni, shudhu REAL submit path (`createRequest`, jeta bridge-er maddhome real-e call hoy) e server-side wdays/odays compute thik kora hoyeche.

**D. Day-detail rule text**: "Approved WFH: ½-day = 0.5 / full = 1" — eta demo-r nijer static off-day rule-text string, standard resync-e already eshe geche.

**E. Test** (`check-attendance-payroll-phase4.js`, notun 13-ta test, 54/54): off-day full WFH → 1 Comp-off, approver name shoho; off-day half WFH → 0.5; Pending (not yet Approved) obostha-y kono credit na; working-day full WFH punch chara → status `'WFH'`, not late, `summ()`-e Present hisebe count; ½WFH+punch-chara(absent) → HD (0.5 LOP); ½WFH+HD-punch → full Present; ½WFH+½ML(same date) → split 0.5/0.5, ML balance thik -0.5 kome; Rejected WFH → kono credit na (approval-gate-er structural proof); wdays/odays shudhu off-day span-e wdays=0 thake (future cap logic — jodi kokhono banano hoy — eta use korbe). `summ()`-er notun `d.split` fractional counting ar `attPct` formula (`+ s.L + s.WFH`)-o alada unit-test kora hoyeche.

**Payroll LOP/payable**: `payrollService.js`/`coLedgerService.js` kono notun code change lagini — duto-i already `attendanceEngine.summ()`/`evalRange()`-er upor nirvor kore (duto generic function), tai WFH overlay automatically flow kore. `summ()`-er LOP formula re-verify kora hoyeche: full WFH day → 0 LOP; split day → 0 LOP (dutoi paid); ½WFH+HD-punch → full Present, 0 LOP; ½WFH+absent → HD-i thake, 0.5 LOP (ager moto-i).

**Gate**: full parallel gate (70 suite + headless UI) 3 CONSECUTIVE বার clean pass (notun test file change-er jonno standing rule onujayi) — kono flake/fail hoyni.

**Ja ei round-e EXPLICITLY kora hoyni (scope-er baire, flag kore rakhlam)**:
- Real monthly WFH cap ENFORCEMENT — demo-te `POLICY.wfhCap`/`wfhUsed()` client-side-i ache, real backend-e eta ekhono enforce kora hoy na (age-theke-i er documented gap, ei round notun kichu add kore ni, shudhu `wdays`/`odays` field-ta future cap logic-er jonno ready rakhlam).
- Comp-off ledger-er WFH-approver detail (`credit.approvedBy`) kono UI-te ekhono show hoy na — field-ta backend-e ache, future report/ledger-page jokhon banano hobe tokhon use korte parbe.
- Server restart kora hoyni ei commit-e (tumi explicitly kaj check korar আগে restart na korar কথা বলেছিলে — eta sei standing instruction).

Kichu dekhte/test korte giye kono sommosya pele, amake bolo — kaj thamiye rakhini, pura 13-ta commit-i committed obosthay ache tomar review-r jonno.

## Round 11 — GAP FIX 3/4/5 (Comp-off approval, WFH cap flag, ledger UI) + Office Locations investigation + full section sweep

**GAP FIX 3 — Comp-off HOD approval** (`coLedgerService.js`): worked-hours/OT comp-off credit ekhon demo-r `COAPP`-er moto real HOD approval-e jay — `'Pending'` (`st`) thake jotokhon na HOD explicit decide kore (notun `decideCoCredit(empCode, date, decision, by)`, route `POST /comp-off/:empCode/:date/decide`), othoba 4 din por auto-`'Approved'` hoy (approver = employee-r nijer reporting manager). Shudhu approved-WFH theke asha credit-i auto-`'Approved'` thake (WFH-er nijer Approved trail-er naam diye). **`rem` (usable balance) ekhon shudhu `st==='Approved'` hole-i positive** — age eta gate kora chhilo na (`rem: d.co` unconditionally), tai ei round-e eta-i real fix. 6-ta notun test (Pending→Approved→usable, Rejected→permanently unusable, auto-approve after 4 days, `pendApproval` count).

**GAP FIX 4 — WFH monthly cap, server-side, reject na kore flag** (`leaveRequestService.js`): demo-r `POLICY.wfhCap`/`wfhUsed()`-er moto, real `policyService.wfhMonthlyCap` (default 4) use kore — cap paar hole request REJECT hoy na, `record.capFlag = {cap, used, exceededBy}` shoho normally create hoy (`'Pending'`-i thake), HOD-er list-e ekta warning hisebe dekhay ("⚠ Exceeds monthly WFH cap by X day(s)"). Ei check `createRequest`-er VETOR-e computed, tai API direct call kore bypass kora jay na (`previewRequest`-eo identical flag return kore, submit-er age-i). Off-day WFH (odays) kokhono cap-e count hoyna, shudhu working-day (wdays). 9-ta notun test.

**GAP FIX 5 — Comp-off ledger UI**: ledger-e proti credit-er pashe ekhon approval status + approver naam + date dekhay — `"Approved · hod-co@test.local · 05 Jun 2026"` othoba `"With HOD"` (Pending) othoba `"Rejected · <naam>"`. Notun `#apCompOffList` container, `renderCompOffCreditsList()`.

**Office Locations "+Add"/"Edit"/"×" dead-button bug — investigated, root cause NOT confirmed**: tumi bolechile WI console-e Office Locations-er kono button kaj korche na. Ami ekta fully-isolated Playwright test baniye (real `workforce.html` + real `attendance-payroll.js`, mocked backend diye) puro navigation chain (menu → drawer → hub → tile → "+Add") drive korlam — **button thik-i kaj korlo** (sheet khullo, kono JS error elo na). Tomar diye deya shob hypothesis check korlam: `HUB_TILES`-e `apLocations` entry ache (Face Registration bug-er moto missing na), `canSee`-style kono permission-gate real port-e নেই-i (demo-te আছে, কিন্তু hub-tile level-ei gate hoy, button level-e na), kono duplicate ID nei, script-er kono synchronous exception-o nei (puro IIFE thik-i load hoy, shob `window.__ap*` hook assign hoy). **Mane**, real button-wiring code-e structural bug nei — live-e ja dekhechile shetar karon server/session-er kono real-time obostha-r upor depend kore, jeta ei isolated test-e replicate kora jayni. Eta confirm korte hoy: (a) exact browser console error/screenshot shei muhurte-r, othoba (b) server reachable thaka (ei round-e `localhost:3000` amar environment theke unreachable chhilo, tumi start korecho bole bolechile).

**Office Locations — demo parity gap-gulo fix kora holo** (real bug na, kintu tomar explicit ask): "Map ↗" link proti location-er pashe (`https://maps.google.com/?q=lat,lng`, demo-r exact format), radius input-e m/km toggle (type kora number ekhon m othoba km-e, save hobe metres-e, 20m–5km validation ager moto-i server-side), "📍" emoji "Use my current location"-e. GPS capture, 20m-5km validation, audit log — ei shob-i AGE theke thik chhilo, notun kichu lagini.

**PURO SECTION SWEEP — notun permanent regression test** (`scripts/check-attendance-payroll-section-sweep.js`, pre-push gate-e wired): real router diye all 17 Attendance & Payroll view khule, protiti button/link/select click kore — assert kore (a) kono notun JS error na, (b) kichu ekta hoy (DOM change/network request/navigation). **Result: 0 JS error, shob tile thik view khole.** Shudhu 4-ta "dead" button pawa geche — Payroll → Exports (Bank Advice/Salary Register/PF ECR/ESIC) — **eta regression na, Phase 6-er ekhono-na-banano payroll export feature** (kono backend route-i nei eder jonno) — original plan-e explicitly WB professional-tax slab sign-off-er jonno gated chhilo. Ei round-e eta build kori ni (scope-er baire, WFH-OTP sign-off lagbe).

**Test/gate**: phase4 suite 69/69 (notun 15-ta test: GAP FIX 3-er 6 + GAP FIX 4-er 9). Full parallel gate 3 CONSECUTIVE বার clean pass. **Note**: pratham gate run-e 8-ta onno (ei round-er changes-er sathe unrelated) suite `scripts/flaky-tests.md`-e flaky hisebe log hoyeche (solo retry-te pass kore geche) — doosra ar tritiyo run-e eki suite-gulo completely clean, mane ei round-e kono notun flakiness create hoyni, ekta transient CPU-contention (ami nijei-i parallel-e kichu ad hoc script chalachhilam) chhilo.

**Ja ei round-e kora hoyni (flag kore rakhlam)**:
- Task A (test photo re-confirm) ar Task C (speed measurement) — dutoi blocked, photo `.local-store/test-photos/AR000356.jpeg`-e ekhono paini, ar `localhost:3000` amar environment theke unreachable.
- Task B (loading spinners, `withBusy` helper) — ekhono start hoyni.
- Payroll Exports (Bank Advice/Salary Register/PF ECR/ESIC real CSV generation) — upore bola holo, explicit scope-er baire, sign-off lagbe.
- Server restart kora hoyni (tumi explicitly bolecho restart na korte, test na kora porjonto).

## Round 12 — CRITICAL SECURITY FIX: face punch identity + AI anti-spoof (Part A + B done; Part C NOT started yet)

Tumi ekta sotti-i critical security bug report korechile: (1) onno manusher photo dekhiye "Face verified" hoye jachhilo (1:1 identity bhanga), (2) photo/screen dekhiye punch hoye jachhilo (anti-spoof kichu chhilo na). Baki shob kaj (Task C speed measurement soho) thamiye eita age dhorechi, per tomar nijer explicit instruction. Eita 3 part-er kaj (A: identity, B: anti-spoof, C: device-binding/suspicious-punch-flag) — ei round-e A ar B **shesh ar tested**, C ekhono **shuru hoyni** (tumi nijei bolecho "A ar B-er por C koro").

### Root cause (keno onno face pass holo)

Duto independent, structural gap pawa geche — dutoi "demo/dev convenience" hisebe shuru hoye real production risk hoye theke gechilo:

1. **Client-side-i "Face Matched" label dekhano hoto, server-side real verify theke completely alada.** `demo-engine.js`-er `fvSync()` function purely local face-api.js detection (browser-e-i face detect hoyeche kina) + ekta client-side liveness heuristic-er upor "Face Matched Successfully" dekhato — eta KONODIN server-er real identity check-er result reflect korto na. Real server verify (`apBridgeService`-er `confirmPunch` → `/api/attendx/punch`) shudhu PUNCH confirm howar shomoy-e hoto, UI label-er shathe kono sync chhilo na — mane client-e "matched" dekhiye deoya ar server-e reject howa dutoi ekshathe hote parto (UX confusion), kintu eta nijei security bug na.
2. **REAL security bug**: `faceTemplateService.verifyMatch()` SINGLE FRAME-e match korto, threshold 0.5 ("Standard")-e. Ekta degraded image (jemon — phone/screen-er photo abar webcam diye recapture kora, ja fidelity kome dey) — tar 128-d descriptor noisier hoye jay, ar kichu kichu case-e **onno kono real employee-r template-er shathe chance-e 0.5 threshold-er niche pore jete parto**, specifically jokhon shudhu EKTA frame check hoto. Multi-frame verification na thakle, ekta lucky/noisy frame-i punch pass kore dite parto.

Duto fix: (a) threshold "Strict" 0.45-e namano holo, (b) single-frame → **3-frame STRICT verification**, protiti frame independently threshold+nearest-other check pass korte hobe (kono averaging/majority-vote na — ekta kharap frame-i puro punch reject kore).

### Part A — 1:1 Identity (DONE, tested)

- **`faceTemplateService.js`**: notun `verifyMatchStrict(empCode, liveDescriptors[], threshold)` — `>= 3` descriptor require kore, protiti INDEPENDENTLY distance+nearest-other check pass korte hobe. Purono `verifyMatch` (single-frame) rekhe deoya hoyeche kintu ekhon ar real punch flow-e use hoy na (shudhu legacy callers/preview-er jonno).
- **`policyService.js`**: `faceThreshold` 0.5 → **0.45**. `livenessMode` 'auto'/'blink'/'off' shob **REMOVE**, notun `'ai'` (default) / `'ai_strict'` — purono value store-e thakle `normalizeLivenessMode()` auto-upgrade kore `'ai'`-e (kokhono insecure value silently thake na).
- **CRITICAL: `apBridgeService.js`-er `demoModeAllowed` bug fix** — ei line-ta age `apStore.isLocalStoreEnabled()` SHUDHU check korto, `NODE_ENV==='production'` kokhono check kortoi na (while `employeeAuthService.devModeEnabled()` nijer moto SHOTIKARE duto-i AND kore check kore). Mane: production-e bhul kore `AP_LOCAL_STORE=1` set hoye gele "Demo only · simulate match" button (full-bypass, kono face/GPS check chara punch) real users-er client-e dekha jeto. Ekhon `apStore.isLocalStoreEnabled() && process.env.NODE_ENV !== 'production'` — real bridge test-e explicit regression test shoho lock kora holo.
- **`punchService.recordPunch`**: notun signature — `faceDescriptor`/`faceDescriptor2`/`livenessPassed` shob shore gelo, ekhon `faceDescriptors[]` (>=3) + `antiSpoofFrames[]` (Part B) require kore.
- **Test**: "onno manusher face → reject" (full match), "ekta frame-e match na → reject" (mixed 2 real+1 fake, no majority vote), "template chara → reject", "3-er kom frame → reject", ar bridge suite-e "demoMode production-e kokhono true na" — shob ✅.

### Part B — AI Anti-spoof (MiniFASNet ONNX) (DONE, tested)

- **Model**: `minivision-ai/Silent-Face-Anti-Spoofing` (original, **Apache-2.0 license**, GitHub API diye confirm kora) — ONNX conversion `yakhyo/face-anti-spoofing` (ei-o Apache-2.0) theke 2-ta real model download kora hoyeche: `models/anti-spoof/MiniFASNetV2.onnx` (scale 2.7x) ar `MiniFASNetV1SE.onnx` (scale 4.0x), file size GitHub release-er shathe exact match.
- **`onnxruntime-node@1.31.1`** — tumi explicitly anumoti dile ETA-i shudhu notun package, exact-pin kora (`--save-exact`). Onno kono notun dependency lagini — face-crop/resize purely CLIENT-SIDE `<canvas>` diye hoy (raw 80x80 RGBA pixel array server-e pathano hoy), tai server-e kono image-decode library (sharp/jimp) lagena.
- **`src/attendancePayroll/antiSpoofService.js`** (notun file): preprocessing exactly reference implementation-er moto — 80x80 input, CHW, **BGR** (canvas RGB-r R/B channel swap kora hoy, karon original model OpenCV/BGR source diye train hoyeche), raw 0-255 pixel (kono mean/std normalization na). 3-class logit → softmax → index 1 ("Real") probability = score. `assessLiveness(frames)` — protiti frame-er duto scale (2.7x+4.0x)-er average, tারপর 3+ frame-er overall average = final score.
- **`src/attendancePayroll/challengeTokenService.js`** (notun file): random left/right head-turn challenge, single-use token (30s TTL, Redis-backed, `ap-face-challenge:` prefix). `yawSwingMatchesDirection()` — client-submit kora per-frame yaw value (face-api.js landmark-based, `demo-engine.js`-er nijer `fLive()` function-er shathe convention match kore: positive=right, negative=left) check kore, threshold **0.12** (demo-r purono yaw-swing calibration theke reused — **tumi nijer phone-e test korar shomoy eita confirm/tune korte paro**, flag kore rakhlam).
- **`punchService.recordPunch`-er notun orchestration**: identity (3-frame strict) pass korar POR anti-spoof score check hoy — score `< livenessChallengeScore (0.4)` hole shoja REJECT ("Live face not detected"), `< livenessPassScore (0.7)` (ba policy `'ai_strict'`) hole **challenge required** (server random direction pathay, client fresh 3 frame + yaw diye abar submit kore), `>= 0.7` (ar `'ai_strict'` na) hole shoja PASS.
- **Punch record-e** `face.liveScore`, `face.livenessMode`, `face.challenge: {direction, passed}` save hoy — **kono photo/pixel/descriptor kokhono na**.
- **Test**: confidently-fake score → reject, kono challenge offer na; borderline score → challenge issue hoy; wrong-direction yaw → reject + token single-use proven (reuse-o fail); correct-direction yaw → punch complete; `'ai_strict'` → always challenge, high score hoy-o. **Real fake-camera-video "pass" ar printed-photo/screen-replay "reject" test — ei round-e kora HOYNI**, karon eta REAL ONNX inference lage real face crop diye, jeta ei deterministic suite-er bairer ekta ALADA, real-camera-driven test (Playwright + fake-camera video) hisebe korte hobe — scope-e likha chhilo, ei round-e miss hoye geche, **notun flag hisebe likhchi, porer round-e korbo**.

### Rate limit (Part C-er ekta chhoto ongsho, AGEI kora holo karon punchService rewrite-er shathe directly joRano)

Fail-5→10min (prothom message) **na**, tumi nijer SECOND, superseding message-e bolecho "10 bar fail → 5 min cooldown" — **shei number-i use kora hoyeche** (`FACE_FAIL_MAX=10`, `FACE_LOCK_MS=5min`), shudhu face-MISMATCH-er jonno (spoof/challenge-fail na, specifically "normal face mismatch" — tomar nijer wording). Test: 9 fail → lock na, 10th fail → lock, lock obosthay real matching face-o reject (never silently let through).

### Ja ei round-e EXPLICITLY kora hoyni (Part C, pura scope-e likha chhilo, flag kore rakhlam)

- **Device binding** (one employee = one device, buddy-punching block) — shuru hoyni. Investigate kore dekhechi: codebase-e "Mobile App Device"/"Reset" bole kono existing field/code **nei** (3-ta broadening grep search, zero match) — tumi bolechile eta onno app-er jonno hole na chhute notun "AttendX Device" card banate, tai ekhono eta confirm kora hoyni je eta genuinely notun. **Eta tomake report kora dorkar chhilo age, kori ni — ekhon likhchi: ami kono existing "Mobile App Device" field khuje pai ni, tumi jodi bhul bolo please janao.**
- Device change/reset flow, HR "Device change requests" list, "AttendX Device" card (WI console + employee app) — shuru hoyni.
- "Flagged punches" HR list (Clear/Block/Unblock) — shuru hoyni. (Spoof/challenge-fail rejection-gulo ekhon-i `attendance-payroll-punch-rejections` audit group-e log hoy — tai raw audit trail hisebe already dekha jay, kintu ekta dedicated HR-facing "Flagged punches" page/UI ekhono nei.)
- Per-day 3-spoof auto-block — shuru hoyni.
- Spinner UI (`withBusy`/AttendX-er nijer local helper) notun button-gulor jonno — shuru hoyni (karon notun button/UI-i ekhono banano hoyni, Part C-er shathe ashbe).
- `employeeAuthService.js`-er `deviceId`/epoch architecture already ache ar reusable (confirmed by reading) — `bumpEpoch`/`revokeEmployeeSessions` already-i "sob device-er token revoke kore" kaj kore, Part C-te eta reuse kora jabe directly.

### Gate

Full parallel gate (71 deterministic + UI suite) ekbar clean pass hoyeche is round-er changes-er shathe. **1-ta unrelated flake**: `check-whatsapp-engine.js`-er ekta pre-existing test (`findOwnerEmployeeRecord` — WhatsApp assistant, ei security fix-er shathe kono shomporko nei) ekbar timeout hoye flake korechilo (15s), solo retry-te pass. Eta already-ongoing, ei codebase-e age-o repeatedly dekha gechilo-emoni ekta environmental/CPU-contention flake (`scripts/flaky-tests.md`-e age-o 2 bar log hoye ache same suite-er jonno) — ei security round-er kono file touch kore ni eta, tai ei round-er changes-er sathe related na bole mone hochhe, kintu standing rule onujayi flag korlam, tumi aage dekhle bolo ami fix kori ki na.

**Ei round-e commit kora hoyni ekhono** — tumi test steps chaile, ba directly commit korte bolle, janao.

## Round 13 — MULTIPLE PUNCH rule (unlimited IN/OUT, first-IN/last-OUT) + demo-engine.js client contract fix

Tumi notun instruction diyechile: single-pair-per-day "Day done"/locked state puro remove korte hobe — ekdin-e jotokhushi IN/OUT allow, attendance calculate hobe shudhu **first IN** ar **last OUT** diye. Ei kaj korar shomoy-e ekta critical bug dhora porlo: Round 12-er security rewrite (Part A+B) server-side contract (`faceDescriptors[]`/`antiSpoofFrames[]`/`challengeToken`/`challengeYaws`) **real client (`demo-engine.js`)-e kokhono wire hoyni** — mane tumi nijer phone-e jei manual test korchile, shei real punch attempt-i broken chhilo. Eta flag kore jiggesh korlam, tumi "Fix demo-engine.js now" bollé — tai MULTIPLE PUNCH-er age eta age fix korlam.

### demo-engine.js client contract fix (blocking bug, fixed first)

`public/attendx-demo/demo-engine.js` (real employee-ke serve kora file) ekhono purono `{faceDescriptor, faceDescriptor2, livenessPassed}` shape pathato — server notun shape chaichhilo, tai **every real punch fail hocchilo**. Fix: `faceLoop`/`confirmPunch` rewrite kora holo — 3-ta alada-somoy-e capture kora frame (descriptor + 2-scale 80x80 anti-spoof crop, notun `faceAntiSpoofCrop()` helper diye), server-er active-challenge retry (`requiresChallenge` hole camera off na kore fresh frame abar capture kore resubmit) — shob `scripts/check-attendance-payroll-demo-sync.js`-er approved-patch mechanism diye, source file (`Alcove_AttendX_Employee_App.html`) touch na kore.

Ekta latent bug source file-er nijer `punchSheet()`-eo pawa gelo (`!todayState().open` check — ekhon collapsed-session model-e eta 2nd/3rd "Punch OUT" tap-ke bhul kore block korto) — **bridged copy-i** fix kora holo (`!todayState().i`), source file touch kora hoyni.

### MULTIPLE PUNCH rule — client-side (free, already ache source-e)

Source demo file (`Alcove_AttendX_Employee_App.html`) check kore dekha gelo — **client-side logic ta already fully implemented chhilo** (`sessionsFrom`/`fiLo`, `todayState`-er notun `next`/`nOut`, Home-screen "First IN"/"Last OUT"/"N punches ›" chip, `punchLog()` modal) — notun kore likhte hoyni, shudhu correct re-sync lagise.

### MULTIPLE PUNCH rule — server-side (`src/attendancePayroll/`)

- **`attendanceEngine.js`**: `evalDay`-er first line-e `ses=fiLo(ses)` — jekono session list (real punch ba test fixture) ekta first-IN/last-OUT session-e collapse hoy, calculation shuru hobar age. `getSessionsForDate` — real `ap_punches` theke directly first IN + shob-shesh OUT (first IN-er por-er) ber kore, ekta `{i,o}` session hisebe.
- **`punchService.js`**: `recordPunch`-er notun flow — আর কোনো "already punched in"/"multi:false blocks a second pair" block nei (point 1); 60-second same-type spam/duplicate debounce (point 6 — same-type punch 60s-er modhye hole notun row na kore purono record-e merge hoy); overnight shift-e OUT-er shiftDate IN-er nijer shiftDate follow kore (point 3).
- **`workforce.html`/`attendance-payroll.js`**: "Allow multiple IN/OUT" checkbox **remove** (point 5) — static info text + policy-summary line diye replace, `GRP.multi`/`policy.multi` field data-te thake kintu engine kokhono read/branch kore na (schema-te rekhe deoya holo, future-e dorkar porle).

### Test (full gate, 3x consecutive clean)

- `check-attendance-payroll-phase3.js`: **79/79** — notun test: 60s spam-merge, unlimited IN/OUT (2nd IN before OUT, 2nd OUT same day — shob accepted ekhon), overnight shiftDate carry-forward (notun `NIGHT1` shift fixture diye).
- `check-attendance-payroll-phase4.js`: **71/71** — purono "two sessions, multi-login: OT 9h" test stale hoye giyechilo (old multi-session-sum model), fix kore notun fiLo-collapse-er shothik value (OT 10h, 1 Comp-off) diye update kora holo; notun 2-ta test tomar point 7-er exact scenario-r jonno: `fiLo` direct unit test (IN-IN-OUT → first IN-i thake), ar "IN 09:50→OUT 09:55→OUT 18:40 = 8h50m, P" (accidental early OUT override hoye jay last real OUT diye).
- `check-attendance-payroll-demo-sync.js`: **13/13** (9 approved patch, notun 6-ta ei round-e — anti-spoof crop helper, CAM fields, punchSheet guard fix, tryAutoPunch, faceLoop/confirmPunch rewrite).
- `check-attendance-payroll-bridge.js`: **33/33**, kono change lage ni.
- `payrollService.js`/`coLedgerService.js`/`overviewService.js` — shob `evalDay`/`summ`-er output-i consume kore, kono nijer session logic nei, tai automatically notun rule inherit kore — kono code change lagini (confirmed by reading).

### Commit

`src/views/workforce.html`, `public/js/attendance-payroll.js`, `src/attendancePayroll/attendanceEngine.js`, `src/attendancePayroll/punchService.js`, `public/attendx-demo/demo-engine.js`, `scripts/check-attendance-payroll-demo-sync.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/check-attendance-payroll-phase4.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e **local commit only, push/deploy kora hoyni**.

## Round 14 — Punch button sequence (confirm) + EARLY OUT hint (new feature) + WORKED hours dashboard-vs-engine (verify)

Tumi 3-te kaj ek shathe diyechile, shob-i demo source (`Alcove_AttendX_Employee_App.html`) theke, hubohu AttendX + shared engine-e:

### 1. PUNCH BUTTON SEQUENCE — confirm + test

Already thik-i chhilo, kono code change lagini. Server-side: `punchService.todayState().next` = `state.firstIn ? 'OUT' : 'IN'` — IN-er por ar kokhono "Punch IN"-e ferena. Age ei rule-ta loose-e test hoto (`next === 'OUT' || next === 'IN'`); ekhon strict, exact test add kora holo (`check-attendance-payroll-phase3.js`): kono IN na thakle `next==='IN'`, ar IN+OUT+OUT-er por-o `next` still `'OUT'`.

### 2. EARLY OUT HINT — notun feature, source theke port kora

Source file (`Alcove_AttendX_Employee_App.html`) check korte giye dekha gelo — tumi eita already source-e likhe rekhechile (`tInfo()`-er `early` field + Home-screen-er `.hint-early` box). Kintu `public/attendx-demo/demo-engine.js`/`demo.css` (bridged copy) ekhono PURONO chhilo — source update hoyechilo, bridge resync hoyni. Fix: regenerate script (9+ approved patch, demo-sync checker-er nijer mechanism diye) চালিয়ে dutoi file notun kore re-derive kora holo source theke — kono notun code likhte hoyni, shudhu resync.

Behavior (confirmed, source-er `tInfo()` theke): aajker din-e, OUT shift end (`sh.e`)-er age hole AR ekhon shift-end+4 ghontar modhye hole — OUT TIME label → "LAST OUT", mstat-er niche holud `.hint-early` box dekhay. Porer (shift-end-er por-er) real OUT-e hint chole jay, label abar "OUT TIME"-e fire ashe. Off day-e hint kokhono na. Overnight shift-e end = porer diner time (already source-e handled).

Mid-kaj-e, ekbar ar notun kore ekbar — tumi source file-ta (dutoi, Employee App ar WI Console) externally aro update korechile — demo-sync checker nijei eta dhore ফেললো (sync fail hoye gelo background-e running test-e). Dubaar-i regenerate kore re-sync kora holo, shob suite abar clean confirm kora holo.

Notun test: `scripts/check-attendance-payroll-home-ui.js` (notun file, 15 checks) — ekta real headless Chromium (Playwright) diye, `demo-engine.js`-ke SOJASUJI serve kore, fake `Date` diye (`addInitScript`) deterministic "aaj"/"ekhon" set kore, `page.evaluate`-e `todayState()`/`tInfo()` real call kore (plain top-level function declaration bole eগুলো already `window`-e expose'd) — kono DOM scraping na. Cover kora hoyeche: punch button sequence (IN→OUT→OUT→OUT), early-OUT hint show/hide/expire (shift-end+4h window pass hole hint nijei chole jay), off-day-e hint na, ar raw WORKED (point 3). Revert-test-restore cycle diye proven je eita real regression dhorte pare (early-hint code revert kore 2-ta test fail kora dekhano holo, tarpor restore kora holo).

### 3. WORKED HOURS — DASHBOARD vs ENGINE — verify, kono fix lagini

Dutoi already thik, ar intentionally ALADA:
- **Home dashboard** (`todayState().worked`, client): raw first IN → last OUT span, shift start-e kokhono clip hoyna (`demo-engine.js`-er own code: `x.i` raw use kore, `max(x.i, sMin)` kichu nei).
- **Engine** (`attendanceEngine.evalDay`, server): `max(IN, shift start)` theke last OUT porjonto — `Math.max(0, x.o - Math.max(x.i, sMin))`. Late/P/HD shift req/half/grace diye, shift-end-er porer somoy shudhu OT rule (otCO) thakle comp-off-e jay.

Tomar ঠিক exact 2-ta udahoron notun test hisebe lock kora holo `check-attendance-payroll-phase4.js`-e: shift 09:00–18:30, IN 08:30, OUT 19:30 → engine work 10h30m (clipped), status P — ar dashboard-er raw 11h00m ta `check-attendance-payroll-home-ui.js`-e আলাদা confirm kora হয়েছে (dutoi number intentionally different, dutoi shothik).

### Test (full gate, 3x consecutive clean)

- `check-attendance-payroll-phase3.js`: **81/81** (notun 2-ta punch-button-sequence test).
- `check-attendance-payroll-phase4.js`: **72/72** (notun 1-ta worked-hours-clip test).
- `check-attendance-payroll-home-ui.js`: **notun file, 15/15** — `scripts/run-pre-push-checks.js`-er `UI_CHECKS`-e add kora holo.
- `check-attendance-payroll-demo-sync.js`: **13/13** (kono notun patch lagini — notun source content already-patched path diye flow kore gechhe).
- `check-attendance-payroll-bridge.js`: **33/33**, kono change lage ni.
- Full parallel gate (`node scripts/run-pre-push-checks.js`) **3 bar consecutive clean** — 1st run-e `check-duplicate-send-incident.js` ekbar flake korechilo (lone solo retry-e pass, already `scripts/flaky-tests.md`-e 2026-12-04 theke logged, ei session-er kono change-er shathe shomporkito na — unrelated pre-existing backlog item, not touched).

### Commit

`public/attendx-demo/demo-engine.js`, `public/attendx-demo/demo.css`, `scripts/check-attendance-payroll-phase3.js`, `scripts/check-attendance-payroll-phase4.js`, `scripts/check-attendance-payroll-home-ui.js` (notun file), `scripts/run-pre-push-checks.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e **local commit only, push/deploy kora hoyni**.

## Round 15 — WI Console Reports: Outdoor Duty type, employee multi-select, layout fix, HOD team-scoping (net-new feature)

Tumi diyechile WI console-er demo (`WI_Attendance_Payroll_Console.html`, `V.reports`) source of truth dhore 5-ta point. Real app-e Reports-er ei request-report feature-ta **age kichu chhilo na** (`reportsService.js`-e shudhu single-employee attendance report chhilo) — tai eita ekta net-new build, "update" na.

### 1. Request type — Outdoor Duty jog (ODR allReq()-e dhoke na)

`reportsService.js`-e notun `buildRequestRows()` — Leave/WFH applications + Outdoor-Duty requests ekta merged shape-e, demo-r `repReq()`-er hubohu: ODR label `"Outdoor Duty · <duty>"`, reason-e `(approved <from> – <to>)` jodi approved date alada hoy, HR remark soho. ODR server-e `outdoorRequestService`-er nijer `decideRequest()`-i thake (HR Desk-e alada) — ei report-e kono approve/reject action nei, shudhu read-only listing. Notun 3-ta route: `GET /reports/requests` (filtered listing), `GET /reports/requests/employees` (picker-er jonno scoped employee list), `GET /reports/requests/export` (CSV — `listRequestReport()` theke, SOB active filter mene — age ekdom-i chhilo na, tai "bug fix" na, notun feature).

### 2/3. Employee multi-select + layout fix

Client-e (`workforce.html`/`attendance-payroll.js`) notun "Request Report" section: type/status/employee(multi)/date-range filter, chip row (max 8 + "+N more" + "Clear all"), 3-ta report table (Leave/WFH/Outdoor Duty Application Report). Employee picker ekta notun `.wf-modal-overlay` sheet (`#apRepEmpOverlay`) — search (naam/ID), dept dropdown, "Select all shown", checkbox list, Clear/Cancel/Apply — demo-r `repEmpPick()` hubohu, WI-r existing `.wf-mail-compose` chrome reuse kore (notun component na). Layout fix: tumi exact je CSS diyechile (`.msel{width:100%;max-width:100%;min-width:0;box-sizing:border-box;overflow:hidden}` + span rule), oi exact values `.ap-msel`/`.ap-msel span` hisebe `attendance-payroll.css`-e add kora holo, `#apReportsView`-e scoped (file-er nijer rule 4 — kono existing selector touch na).

### 4. Permission + server — HOD team-scoping (tomar confirm kora design)

Demo-r role-based model (HR=shobai, manager=myTeam()) real app-er email-grant model-e map korar jonno tomake jiggesh korechilam — tumi confirm korle: **HOD = `departmentService`-er `hodEmpCode`**. Design: HR console user-er login email (`req.hrUser.email`) direct match kora hoy Employee_Master-er `email`/`emailPersonal` column-er shathe (same approach `findOwnerEmployeeRecord()`-er nijer comment-e "never generally safe" bole flag kora, kintu ekhane fail-direction SAFE — resolve na hole EMPTY team, kokhono "sobai" na), tarpor `departmentService.managerAccessDepartmentsFor(employeeId)` diye je department(gulo) head kore. `sectionAccessService`-er permission 'Owner' ba 'Full access' hole shobsomoy shobai dekhe (team-restrict kokhono na); onno jekono permission (Approvals only/Payroll only/View only) hole shudhu nijer department-er ACTIVE employee-ra (nijeke excluding, demo-r `myTeam()`-er moto) — kono department resolve na hole EMPTY team (restrictive default). Server-side enforce (`reportsService.listRequestReport`/`reportableEmployees`) — client-sent `empCodes` list-e HOD onno team-er ID pathale seta silently excluded hoy, kokhono trust kora hoyna.

### 5. Test (full gate, 3x consecutive clean)

- `check-attendance-payroll-phase5.js`: **20/20** (notun 8-ta check) — 12-jon fake team member + 1 outsider + ekta HOD fixture diye: ODR type filter count, 12-employee multi-select, CSV export row-count JSON-er shathe match, HOD team-only restriction (outsider explicitly include korleo bad dey), Full access shobai dekhe, employee-picker list-o shei same scoping mene. Regression-proof: team-scoping filter temporarily revert kore dekhano holo exactly 1-ta test fail kore (HOD restriction), tarpor restore.
- `check-attendance-payroll-reports-ui.js` (**notun file, 22/22**): 360px width + boro font (22px root) — employee box ar date-range field kono obosthatei visually overlap kore na, horizontal page-scroll hoyna, `.ap-msel` nijer overflow:hidden thik moto kaj kore (12-jon long-name employee select kore proven), picker search/select-all/clear/cancel shob thik.
- Ekta live bug nijei dhora porlo ei round-e: notun wiring code (`document.getElementById(...).addEventListener`, kono null-check chhara) `check-attendance-payroll-face-detection-ui.js`-er minimal harness-e crash korchilo (shei harness-e `#apReportsView` markup thake na) — fix kora holo ekta single `if (apReqRepTypeSel)` guard diye (file-er nijer existing convention), shob suite abar clean.
- `check-attendance-payroll-section-sweep.js` (full AP sweep, existing file, change hoyni) notun Reports button/overlay-o click kore dekhlo — kono notun JS error nei.
- Full parallel gate (`node scripts/run-pre-push-checks.js`) **3 bar consecutive clean**.

### Commit

`src/attendancePayroll/reportsService.js`, `src/attendancePayrollRoutes.js`, `src/views/workforce.html`, `public/js/attendance-payroll.js`, `public/css/attendance-payroll.css`, `scripts/check-attendance-payroll-phase5.js`, `scripts/check-attendance-payroll-reports-ui.js` (notun file), `scripts/run-pre-push-checks.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e **local commit only, push/deploy kora hoyni**.

## Round 16 — FACE PUNCH UX SIMPLIFY (demo update onujayi): default-e challenge nei, unified reject message, camera-black fix, global Matching settings UI

Tumi nijer demo source (`Alcove_AttendX_Employee_App.html`) age-i update kore diyechile ("demo update korechi") — ei round-e sei updated demo-r face-punch flow server + bridged client-e porano holo, 7-ta point onujayi.

### 1/2. Default-e kono active challenge na, borderline-e silent retry

Round 12/13-er purono contract-e DEFAULT (`'ai'`) mode-eo ekta borderline anti-spoof score-e active head-turn challenge issue hoto — kintu demo-r raw source-e KONO challenge/yaw-prompt UI kokhonoi chhilo na (targeted grep diye confirm kora), mane ekta borderline-score punch practically ek dead-end chhilo. Fix: `punchService.recordPunch`-e `'ai_strict'` mode-er active-challenge flow **hubohu same** thakche (shudhu reject message unify, niche dekho); DEFAULT `'ai'` mode-e ekhon kono challenge issue hoy na — borderline score hole notun, STATELESS `{ok:false, requiresMoreFrames:true}` signal pathano hoy (kono notun token/store na — shudhu `antiSpoofFrames.length < BORDERLINE_RETRY_FRAME_COUNT` (=5) diye decide hoy eta prothom attempt na retry). Client (`demo-engine.js`, bridged) `requiresMoreFrames` pele chuppchap **aro frame niye** (`CAM.frameTarget` 3→5) abar score kore, max ~3 sec-er moddhei — user kichu dekhte pay na, extra kono UI/prompt nei. Retry-r por-o fail hole normal reject.

### 3/4. Unified reject message + no-face message

`punchService.js`-e notun `UNAUTHORIZED_FACE_MESSAGE = "Unauthorized face found. Please check & try again."` — ekhon EVERY identity/liveness reject reason (onno manusher mukh, onno employee-r template-er kache, spoof/photo-screen-object, borderline-retry-o fail, `'ai_strict'`-er challenge-fail/expired) **ek-i message** dekhay employee-ke; internal audit log (`logRejection` → `settingsAuditLog`) real distinct reason tag-i rakhe (Part C-er "Flagged punches"-er jonno) — shudhu USER-FACING text unify hoyeche, audit granularity na. Operational message (not_registered/no_gps/no_open_in/rate_limited lockout/outside_location) deliberately UNCHANGED thakche — egulo identity-verdict na. Face na pele (kono face-i detect hoyni) shudhu "Position your face inside the frame" — eta error na, plain instruction.

### 5. Camera reject-er por black hoye jawa (bug fix)

Root cause: bridged `confirmPunch()`-e `stopCam()`/`fvSnap()` fetch-er por **unconditionally** chollto, `result.ok` check korar AGEI — mane REJECTED punch-eo live camera stream বন্ধ hoye jeto, success path-er moto kono frozen snapshot na dekhiye. Fix: `stopCam()`/`fvSnap()` ekhon shudhu SUCCESS branch-e chole; failure-e CAM state reset (`frames=[]`, `match=null`, `challenge=null`, `frameTarget=3`, etc.) kore `faceLoop()` abar call hoy — preview cholte thake, "↻ Try again"/"Cancel" button thik age-i moto.

### 6. Matching settings — GLOBAL card, Face Registration page-e bridge (Policy UI scope-e mid-turn clarification)

Tumi prothome bolechile "Policy UI ei round-e skip", porer message-e specific koro bole dile: full per-site Policy page na, shudhu existing Face Registration console page-e (`#apFacesView`) ekta minimal **GLOBAL** (site-wise na) "Matching settings" card bridge koro — duto field-i: "Match strictness" (`faceTh` → `faceThreshold`: Strict 0.45 recommended / Standard 0.5) ar "Liveness (anti-photo) check" (`livenessMode`: "AI liveness — no action needed (recommended)" = `'ai'` / "AI + head-turn challenge (strict)" = `'ai_strict'`) — **"Off" option NEI**, kokhonoi thakbe na. Notun `GET`/`POST /policy/matching` route (`src/attendancePayrollRoutes.js`), Face Registration-er exact same gate (`gateView(req,res,'apFaces')`, write:true for POST) — kono stricter tier na. **Per-site "Strict" scoping explicitly DEFERRED** — ei round-e kora hoyni, porer round-e.

### Test + Gate

- `scripts/check-attendance-payroll-phase3.js`: notun test-gulo soho **89/89** — default-mode `requiresMoreFrames` (fresh borderline, retry-still-borderline, retry-score-recovers), `'ai_strict'` always-challenge/wrong-direction/correct-direction (unchanged flow), notun `/policy/matching` GET/POST (403 gate, default values, invalid-input reject, save+reflect+restore).
- `demo-engine.js`/`demo.css` **regenerate kora hoyeche source theke** (hand-edit na) — `scripts/check-attendance-payroll-demo-sync.js`-er nijer approved-patch mechanism diye: 9-ta patch-er modhdhe 1-ta (faceLoop matching section) tomar demo-update-er shathe stale hoye giyechilo, exact span anchor-based `indexOf`/`slice` diye re-extract kore patch rebuild kora holo — checker **13/13 clean**.
- `scripts/check-attendance-payroll-bridge.js` (unrelated suite, regression check hisebe re-run) — **33/33**, is round-er change-e kono effect pore ni.
- `scripts/check-attendance-payroll-face-detection-ui.js` (**7/7**) ar `scripts/check-attendance-payroll-home-ui.js` (**15/15**) — duto-i check kora holo punch/camera flow touch kore kina, kono change lagloi na (ei duto suite ei round-er demo-engine.js change-er sathe directly touch kore na).
- Full parallel gate (`node scripts/run-pre-push-checks.js`, 73 deterministic + UI suite) — **3 bar consecutive clean** (438s/440s/402s).
- `scripts/flaky-tests.md`-e onek purono, unrelated entry ache (WhatsApp engine/gateway/integrations/mail-compose — ei round-e touch kora kono file-er sathe shomporko nei); ei round-e kono notun flake toiri hoyni, `check-duplicate-send-incident.js`-er already-documented restart-simulation flake-er timestamp/port ekbar refresh hoyeche ekta gate run-e (unrelated, commit-e include kora hocche na).

### Ja ei round-e kora hoyni (per-site Policy scoping — DEFERRED, tomar nijer wording)

Per-site "Strict" liveness scoping — ekhon shudhu GLOBAL. Porer round-e dorkar hole alada task hisebe korbo.

### Commit

`src/attendancePayroll/punchService.js`, `src/attendxRoutes.js`, `scripts/check-attendance-payroll-phase3.js`, `public/attendx-demo/demo-engine.js`, `scripts/check-attendance-payroll-demo-sync.js`, `src/views/workforce.html`, `src/attendancePayrollRoutes.js`, `public/js/attendance-payroll.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e **local commit only, push/deploy kora hoyni**.

## Round 17 — WI CONSOLE "COPY, REBUILD NA" Phase 1 (read-only embedded preview, live menu swap deferred)

Tomar correction: ager instruction "console logic demo-r, UI WI-r component diye" bhul chhilo — asol WI console (`WI_Attendance_Payroll_Console.html`) byte-for-byte serve korte hobe, Round 1-16-e rebuild kora native view-gulo na.

### Boro discovery: ekta-i shared demo engine

Direct `diff` diye confirm kora holo — `Alcove_AttendX_Employee_App.html` ar `WI_Attendance_Payroll_Console.html` **byte-identical, shudhu 2 lines** (`<title>` ar `const APP='ess'` vs `'console'`). Mane `public/attendx-demo/demo-engine.js`-e already `APP==='console'` branching ache (`NAV_C` vs `NAV_E`, `renderWI()`) — notun kore ekta tritio ~1800-line JS file extract/maintain korte hoyni, same engine file-i `APP` template kore reuse kora holo.

### Console bridge (`apConsoleBridgeService.js`, notun file)

Employee app-er `apBridgeService.js` ekta-i employee-scoped (nijer department window, max 20) — console-er jonno alada, full-roster/HOD-scoped/permission-aware bridge lagto. Shared helper-gulo (`buildRv, buildSites, buildOutdoor, buildFaces, jsLiteral, ENGINE_TEMPLATE_PATH, buildPunchesFor, buildLadj, buildDepts`) `apBridgeService.js` theke export kore reuse kora holo, employee-scoping logic duplicate na kore. `sectionAccessService`-er already-existing 5-tier permission model (Owner/Full/Approvals-only/Payroll-only/View-only) direct reuse hoyeche — `resolveConsoleEmployeeScope` Owner/Full-ke company-wide, baki-der `departmentService.managerAccessDepartmentsFor` diye nijer dept-e scope kore (HOD-er nijer record soho — `reportsService`-er exclude-self convention theke deliberate deviation). Salary shudhu Owner/Full access/Payroll only-r jonno (`SALARY_PERMISSIONS`) — baki-der gross 0 pathano hoy.

### Embedded-mode hook (`demo-engine.js`, hand-edit, demo-sync patch diye verify)

`demo.css`-er `.wih{display:none}` default-e `?embedded=1` URL flag-e shudhu `#wih`-e `wf-topbar` class SKIP kora hoy (`if(!EMBEDDED){...}` wrap `renderWI()`-e) — demo-r nijer fake header/hamburger/bot/avatar lukanor jonno **kono CSS change lagloi na**, shudhu ekta chhoto JS flag wrap. `scripts/check-attendance-payroll-demo-sync.js`-e 3-ta notun patch (total 12) — checker **16/16 clean**, raw source + patches theke re-derive kora `demo-engine.js` exact hand-edited version-er shathe byte-identical.

### Routes + shell (read-only preview, live menu-te mounted na)

`src/views/attendance-payroll-console.html` (notun shell, `attendx-demo.html`-er structure mirror) + 2-ta notun route (`GET /api/attendance/console-preview`, `GET /api/attendance/console-engine.js`), `gateOrReject`-e gated (any active section access — per-view data scoping ekhono Phase-2 gap, salary-i shudhu properly server-gated).

**Safety decision (tomake bola hoyeche, nijer judgement):** WI menu-r "Attendance & Payroll" entry EKHONO notun console-e swap kora hoyni — demo-r `localStorage.setItem`/`save*` call-gulo real server POST-e hook kora (employee app-er `apBridgeWrite.js`-er moto) ekhono hoyni, ekhon swap korle HR Save/Approve click korbe, "kaj korche" dekhabe, kintu kichu persist hobe na — silent data-loss risk, tumi baire thakte eta accept kora jay na. Tai Phase 1 shudhu **READ-ONLY preview route**, navigation-e link kora hoyni.

### Ager rebuilt native console view-gulo — DELETE kora hoyni, "unused (once swap hoy)" list

`apOverview, apLeave, apWfh, apOutdoor, apHods, apShifts, apLeaveAssign, apLocations, apHolidays, apFaces, apPolicy, apSalary, apPayroll, apReports, apOrg, apAudit, apSectionAccess` — Round 1-16-e rebuild kora, EKHONO live menu-tei active (kichu delete hoyni), kintu notun embedded-console swap hole eventually superseded hobe. Ekhon porjonto kono view delete kora hoyni, per tomar instruction.

### Test + Gate

- Notun `scripts/check-attendance-payroll-console-bridge.js` — **19/19** (access-gate, Owner/Full company-wide scope, Approvals-only HOD-restricted scope + own record included, non-HOD empty roster, salary true/false gating, HRUSERS mapping, full script-generation both tiers, route-level tests for both new routes) — `scripts/run-pre-push-checks.js`-e wired.
- `scripts/check-attendance-payroll-bridge.js` (unrelated, regression) — **33/33**, kono effect pore ni.
- Full parallel gate (74 deterministic + UI suite) — WI Console-er nijer isolated code-e **2 bar consecutive clean** (319s/331s); 3rd attempt-e (ei somoy-e Part C-er kaj-o workspace-e chhilo) `check-attendance-payroll-phase3.js`-e ekta fixture-collision bug dhora porlo (Round 18-er nijer notun PC-fixture-gulo accidentally `'Finance'` department diye add kora hoyechilo, ekta ager test break korlo) — fix kora holo, tarpor Round 17+18 combined code-e **notun 3 bar consecutive clean** (327s/314s/308s, Round 18-er nijer section dekho).

### Ja ei round-e kora hoyni (explicitly deferred, porer phase)

Full feature parity (demo-r baki shob view — dashboard, team, hrleave, hrwfh, faces, payroll, payslip, analytics, org, sites, card ityadi), write-hooks (localStorage→server POST, ~15 click-flow action-er jonno), Playwright pixel-diff acceptance infra (390px+1440px, <0.5% diff, screenshots), per-view data-scoping (bridge ekhon shob view-er data pathay, HR user-er nijer `allowedViews` onujayi filter kore na — salary bade), ar live-menu swap nijei.

## Round 18 — Part C: "ONNO SAFEGUARD" — AttendX Device binding + Flagged punches + 3-spoof-per-day auto-block

Tumi 2 ghonta baire giye explicit bolechile: "tumi dekhe nijer theke WI console er kaj chalu kore commit kore diyo..r Part C o complete kore diyo." Ei round Part C-r baki kaj (device binding core-ta ager session-e lekha hoye gechilo, test hoyni) complete + fully tested kora holo.

### 1. "AttendX Device" binding (`deviceBindingService.js`)

`employeeAuthService.js` ager-i `deviceId` carry korto (session-e) kintu kokhono COMPARE korto na — ei file-ta asol binding layer. Prothom-bar login-e auto-bind (HR step lagena, day-one onboarding). Pore-r login alada device theke hole **kokhono silently rebind na** — ekta pending "device change request" toiri hoy, session issue hoy na, Owner/Full access approve na kora porjonto. Approve korle notun device bind hoy AR purono device-r session revoke hoy (`employeeAuthService.revokeEmployeeSessions`, existing epoch-bump mechanism reuse) — reject korle kichu bodlay na. Shei-i new-device-theke repeat login ekta-i pending request reuse kore (dedup, spam na).

Login-time hook: `attendxRoutes.js`-er `/auth/verify-otp` ar `/auth/verify-one-time-code` — OTP verify success-er por, `issueSession`-er AGE, `checkDeviceAndMaybeBind` check hoy. Mismatch hole 403 + `changeRequested:true`, kono session issue hoy na.

**Known edge case (flag kora, fix kora hoyni):** `localStorage` na thakle (`public/js/attendx.js`-er `getDeviceId()`) proti login-i notun device mone hobe — normal phone browser-e issue na, ekta accepted gap.

### 2. "Flagged punches" + 3-spoof-per-day auto-block (`punchFlagService.js`, notun file)

`punchService.js`-er existing `FACE_FAIL_MAX`/`FACE_LOCK_MS` (10 mismatch → 5 min cooldown) **alada, untouched** — oita face MISMATCH-er jonno. Ei notun safeguard shudhu ANTI-SPOOF reject (`spoof_detected` + `spoof_borderline_after_retry`, duto call-site-i) count kore — eki real calendar DAY-e 3-ta hole employee-r punching outright BLOCK hoye jay, **block check shob kichu-r age** (`recordPunch`-er shuru-tei, face-registered check-er AGE-o) — blocked employee-r attempt immediately reject hoy, kono face/liveness work na kore-i. Block kokhono nijer theke clear hoy na (midnight reset NEI — security incident, HR-ke review korte hobe) — Owner/Full access explicitly Unblock korle-i abar punch korte parbe, ar Unblock shei diner running counter-o reset kore (immediately re-trigger na hoy). "Flagged punches" list — existing `attendance-payroll-punch-rejections` audit log-er SAME read, shudhu spoof-reason-e filter kora (notun parallel log na).

### 3. HR console routes (Owner/Full access ONLY — apFaces-er cheyeo narrower gate)

`attendancePayrollRoutes.js`-e `gateOwnerOrFullAccess` (device-binding-er jonno age-i banano) reuse kore 7-ta notun route: `GET/POST employee-access/:empCode/device`, `reset-device`, `punch-block`, `block-punch`, `unblock-punch`, `clear-punch-flag`, ar `GET/POST device-change-requests[/:id/decide]`.

### 4. HR console UI (`workforce.html` + `attendance-payroll.js` — Face Registration page)

"AttendX login" section-e notun "View device"/"Reset device" button (existing employee-picker reuse), ar duto notun list: "Device change requests" (Approve/Reject per request) ar "Flagged punches" (empCode diye grouped, Clear/Block/Unblock per employee) — existing `wf-rem-list`/`wf-site-alias-chip`/`withBusy` convention-i reuse, notun CSS lagena.

### Test + Gate

- `scripts/check-attendance-payroll-phase3.js`-e boro notun section-gulo add kora holo (file-i existing, employeeAuthService/punchService/attendxRoutes already share kore) — deviceBindingService (first-bind, same-device passthrough, mismatch-pending-dedup, reject-unchanged, approve-binds+revokes-old-session, resetBinding, unknown-id/already-decided/unknown-decision edge cases), punchFlagService (manual block/unblock, block-before-face-check order, 3-strike auto-block BOTH spoof call-sites, unblock-resets-counter, Flagged-punches-list-filter), AttendX `/auth/verify-otp` route-level device hook (first-login/same-device/mismatched-device, Set-Cookie header checked directly), ar shob notun HR route-er gating (Approvals-only 403, Full access through).
- **Live bug caught+fixed during this round**: notun test fixture-gulo (PC1-PC6) prothome `department:'Finance'` diye add kora hoyechilo — eta ekta PURONO test ("team-benchmark averages E1's OWN department colleagues... teamSize===3") break korlo, pure fixture-count collision. Fixed by giving PC1-PC6 nijeder own `'PartCDept'` — kono shared department-count assertion-e r kokhono touch korbe na.
- `check-attendance-payroll-phase3.js` — **142/142 clean** (ager 89 + Round 18-er notun ~53).
- Attendance & Payroll UI section-sweep (`check-attendance-payroll-section-sweep.js`) — notun 2-ta button (View device/Reset device) soho re-run, **PASS**, kono notun JS error nei (existing `apRevokeSessionsBtn`-er moto-i "dead-button candidate" — automated sweep-e employee select kora thake na bole, real bug na).
- Full parallel gate (74 deterministic + UI suite) — **3 bar consecutive clean** (327s/314s/308s).

### Ja ei round-e kora hoyni

Playwright/pixel-diff ei feature-r jonno relevant na. "Flagged punches" list ekhon existing audit log-er 200-cap read kore (`settingsAuditLog`-er own per-group cap) — ekta dedicated unbounded store na, boro-scale-e history truncate hote pare (deferred, minor).

### Commit

`src/attendancePayroll/deviceBindingService.js`, `src/attendancePayroll/punchFlagService.js`, `src/attendancePayroll/punchService.js`, `src/attendxRoutes.js`, `src/attendancePayrollRoutes.js`, `scripts/check-attendance-payroll-phase3.js`, `src/views/workforce.html`, `public/js/attendance-payroll.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e **local commit only, push/deploy kora hoyni**.

## Round 19 — FINAL DEVICE RULE (Round 18-er "pending request + approve/reject" design bodle dewa holo, tomar direct instruction)

Tumi nijer theke Round 18-er "device change request + HR approve/reject" design-ta **completely supersede** kore notun, shoroler FINAL DEVICE RULE dile: kono "Request device change" button/screen employee-side-e thakbe NA ar kokhono — onno device theke login mane sidha **block** (403, kono request/session issue na), HR-er "Flagged" list-e ekta entry, ar unblock korar ekmatro upay **already-banano Reset device button-i** (notun kichu na). Ek device duijon employee-r moddhe share-o kokhono hobe na (reverse index diye enforce).

### 1. `deviceBindingService.js` — fully rewritten

Purono `saveRequest/getRequest/listChangeRequests/decideChangeRequest` + `ap-device-change-request:*` store **shob remove**. Notun shape:
- `checkDeviceAndMaybeBind(empCode, deviceId)` — prothom-bar login hole auto-bind (age-i chhilo), **mismatch hole ekhon sidha block** (`{ok:false, error:'...contact HR to reset your device.'}`) — kono pending state toiri hoy na, shudhu `settingsAuditLog`-e ekta `login-blocked-new-device` entry log hoy.
- Notun reverse index: `ap-device-owner:<deviceId> → empCode` — same device-e দ্বিতীয় employee login korte gele-o sidha block (`login-blocked-device-in-use`), even nijer FIRST-EVER login-e.
- `resetBinding` **unchanged logic** (binding clear + reverse-index clear + `revokeEmployeeSessions` — purono device-r session sathe sathe revoke) — ekhon-i ekmatro un-block path.
- `listBlockedLoginAttempts(limit)` — notun, dutor type-i (`login-blocked-new-device` + `login-blocked-device-in-use`) merge kore HR-er "Flagged" list-er jonno.

### 2. Login-time routes (`attendxRoutes.js`)

`/auth/verify-otp` ar `/auth/verify-one-time-code` — `deviceCheck.error` direct pass-through kora hoy response-e (`403 {ok:false, error:...}`), kono `changeRequested` flag ar nei.

### 3. HR routes cleanup (`attendancePayrollRoutes.js`)

`GET /device-change-requests` ar `POST /device-change-requests/:id/decide` — dutoi **delete kora hoyeche** (dead route, kono UI r call kore na). `employee-access/:empCode/device` + `/reset-device` **ageri moto achche**, unchanged.

### 4. "Flagged" list merge (`punchFlagService.js`)

`listFlaggedPunches` ekhon spoof-reject + blocked-device-login duto-i merge kore pathay (`kind:'spoof'|'device'` tag soho) — notun parallel store na, existing audit groups-i read hoy.

### 5. HR console UI (`workforce.html` + `attendance-payroll.js`)

"Device change requests" section **sidha remove** kora hoyeche. "Flagged punches (anti-spoof)" renamed to shudhu **"Flagged"**, hint text-e spoof + device-login duto-i mention kora hoy. Per-employee row-e ekhon `kind` onujayi label dekhay ("spoof", "unrecognized device login", ba duto-i).

### 6. Login page red-box message (`public/js/attendx.js`, `src/views/attendx-demo.html`, `demo-engine.js`)

HR Reset device chaple purono device-r session revoke hoy — notun request-e 401 pay (`requireEmployeeAuth`), ekhon `attendx-demo.html`-er `s.onerror` ar `demo-engine.js`-er `confirmPunch`-er 401-check dutoi `/attendx?reason=device-reset` e redirect kore. `public/js/attendx.js`-e notun ekta chhoto IIFE — URL-e `reason=device-reset` thakle existing `.ax-err` red box-e "Your device was reset by HR. Please log in again." dekhay (notun CSS lagena, demo style-i). `demo-engine.js`-r `confirmPunch` patch-ta `scripts/check-attendance-payroll-demo-sync.js`-e notun approved patch (#13) hisebe add kora hoyeche.

### Test + Gate

- `scripts/check-attendance-payroll-phase3.js` — deviceBindingService-er pura test section rewrite (first-bind, same-device, device-in-use-by-another-employee block, mismatched-device block, resetBinding round-trip), login-hook route tests (403 + exact error text), `device-change-requests` route test-gulo remove kora holo (dead route). Ekta pre-existing "Flagged punches" assertion ektu too-broad chilo (merged list-e notun `kind:'device'` entry-r `reason` field thake na) — `kind==='spoof'` filter kore scope kora holo. **135/135 clean** (standalone).
- `scripts/check-attendance-payroll-demo-sync.js` — notun patch #13 soho **17/17 clean** (standalone) — re-derived `demo-engine.js` exact hand-edited copy-r shathe byte-identical.
- Full 74-suite parallel gate + 3-consecutive-clean run — ei round-e EKHONO baki (console UI port-er por ekshathe run hobe).

### Ja ei round-e kora hoyni (explicitly deferred)

FINAL DEVICE RULE-er point 5 ("Reset device card console COPY-te-o port hobe") — demo console copy (`attendance-payroll-console.html`/`apConsoleBridgeService.js`)-e Device + Flagged UI port kora ekhono baki, scope/impact-check-er jonno aage check-in kora hocche (notun real-write fetch, ager-i READ-ONLY console-e). Spinner pass (Leave/WFH Apply+Cancel, notun cancel endpoint), Outdoor Duty save-first-then-tap-WhatsApp redesign, Console Phase 2 write-hooks — shob-i ager plan moto still pending, ei round-e touch kora hoyni.

### Commit

`src/attendancePayroll/deviceBindingService.js`, `src/attendancePayroll/punchFlagService.js`, `src/attendxRoutes.js`, `src/attendancePayrollRoutes.js`, `public/js/attendx.js`, `public/attendx-demo/demo-engine.js`, `src/views/attendx-demo.html`, `src/views/workforce.html`, `public/js/attendance-payroll.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/check-attendance-payroll-demo-sync.js`, ei PROGRESS_REPORT.md — `feature/attendance-payroll`-e commit-er jonno ready, ekhono commit kora hoyni (full gate 3x baki).

## Round 20 — FACE PUNCH BUG FIX (AR000356 30+ sec punch korte parchilo na — TOP PRIORITY, tomar direct instruction)

Tumi pasted spec dile: no-face-e laal error, intermittent "Unauthorized face" flicker, match-er por abar error-e fire asha, ar purono "Liveness check failed… blink or turn your head" message. Shathe 6-point fix spec — DEBUG panel, purono message sorano, client detection+state, server best-of-N, registration, test.

### 1. Server-side — `faceTemplateService.js` best-of-N + multi-template

`verifyMatchStrict` (Round 12-er "every frame must independently match") **rename+rewrite** holo `verifyMatchBestOfN` — ekhon ANY ONE frame (≥3-er modhye) threshold clear korleo match hoy, baki frame noisy hoyeo matter kore na. Ekta single noisy laptop-webcam frame-e r pura batch reject hoy na — eita-i symptom (b)/(c)-er (flicker + match-tarpor-error cycle) root cause chhilo.

Multi-template storage (`MAX_TEMPLATES_PER_EMPLOYEE = 3`) — ekjon employee-r max 3-ta template (photo upload + live-capture angle), purono single-`templateEncrypted` record `normalizeMeta()` diye transparently notun `templates:[...]` array-e convert hoy (migration script lagena). `registerFace` ekhon notun template APPEND kore, capacity-e pouche gele shobcheye purono-ta (by `addedAt`) auto-replace kore. Matching employee-r shob template-er modhye BEST (lowest distance) ta nei.

`policyService.js`-er `faceThreshold` **0.45 → 0.5 (Standard)** e revert — Strict 0.45 ta best-of-N-er age-r strict-all-frame rule-er jonno chhilo, ekhon r dorkar nei.

### 2. Server-side — DEBUG payload (`punchService.js`)

`debugPunchEnabled()` = `apStore.isLocalStoreEnabled() && NODE_ENV!=='production'` (devLogin.js-er shathe same pattern, belt-and-braces). Shob reject/success response-e `debug` field add hoy (per-frame distance, nearestOtherDistance, matched, bestDistance, anti-spoof avg/min/per-frame score) — **shudhu ei gate thakle**, production-e kokhono na, even ekta empty field hisebeo na. `attendxRoutes.js`-er `/api/attendx/punch` route `res.json(result)` direct pass-through kore, tai zero route-change-e debug field client-e pouche jay.

### 3. Client-side — root-caused + fixed 3-ta symptom (`demo-engine.js`, 9-ta notun approved patch, #14-22)

- **(a) stale `camst` CSS class bug** — ekta server-reject-er por `camst` div-e 'bad' class lege thakto, tarpor porer no-face/too-close frame-gulo shudhu `textContent` update korto, `className` kokhono reset hoto na — tai mukh frame-e thakleo fvSync purono 'bad' class dekhe laal "Unable to verify" dekhiye dito. Fix: no-face/too-close/match — protyek branch-e EXPLICIT `st.className='camst'` reset, match hole o protibar reset (sticky).
- **Match sticky** — CAM.match true thakle no-face/too-close branch r status override kore na (age kore ফেলত), tai match-er por GPS-er jonno wait korar shomoy ekta transient no-face frame "✓ matched" display ke ar revert kore na.
- **(c) fOpts two-pass** — `scoreThreshold` 0.5→0.35 (beshi lenient), detection prothome inputSize 224, face na pele SHA 320-e retry (same frame).
- **Low-light hint** — detector confidence score < 0.6 hole neutral "Face not clear — move to better light" dekhay, laal error na. *(Scoping note: ei app-e real blur/exposure analysis nei, tai detector confidence-ke best-available proxy hisebe use kora hoyeche — exact blur-detection na, flag kore rakhlam.)*
- **(e) RETRY BUFFER (`CAM.rejectStreak`)** — user-er spec-e asha "CAM.best ≥ faceTh client-e check koro" **implement kora hoyni** — eta SECURITY-FIRST (Round 12)-er "real template kokhono client-e bridge hoy na" rule-er shathe directly conflict kore (client-e distance check korte hole template-i lagbe). Substitute: pratham consecutive server reject silently retry hoy ("Verifying…", laal flash na); SHUDHU dwitiyo consecutive reject-e real error dekhay. Same UX goal (ekta noisy frame-e laal flash na) SECURITY hole na kheye.
- **(f) DEBUG PANEL** — `debugNote`/`renderDebugPanel`/`debugServerNote`, `POLICY.debugPunch` diye gated (server-er `punchService.debugPunchEnabled()` theke bridge kora, `apBridgeService.js`). Client detection size/score + server-er real per-frame distance/nearest-other/anti-spoof score/reject reason — shob dekhay, employee-facing message (`UNAUTHORIZED_FACE_MESSAGE`) অপরিবর্তিত.

### 4. "Liveness check failed… blink or turn your head" — investigated, NOT found in the live flow

Exhaustive grep (server responses, served `demo-engine.js`, pristine source doc) — exact phrase kothao nei. `public/js/attendx.js`-e ekta KACHAKACHI wording pawa geche (`'✓ Face verified · blink once or turn your head slightly'`, line ~467) — kintu eita OLD native punch UI-r code, ja age-i (ei session-er age) confirm kora hoyeche je **unreachable**: `showMain()` (eta entry point) kothao call hoy na, ar `checkSession()` prottek valid session-ke sidha `/api/attendx/app` (bridged demo-engine.js)-e redirect kore. **Tomake jiggesh korchi**: ei message dekhar shomoy URL bar-ta exactly ki chhilo, ba eita kono installed-PWA shortcut/cached tab chhilo kina — code theke ar beshi nishchit hote parchi na.

### 5. Registration flow — SCOPED DOWN (explicit decision, not silently dropped)

Spec-er item 5-er "live camera capture-ke default tab banao" + "re-register-e kon template replace korbo choose korte dao" UI **ei pass-e kora hoyni** — backend-e auto-replace-oldest-template logic (MAX_TEMPLATES_PER_EMPLOYEE=3) already done, UI-side choice/tab-swap out of scope rakha holo (time/scope-er jonno), flag kore janachhi.

### Test + Gate

- `check-attendance-payroll-phase2.js` — **85/85** clean (listMeta-r schema-change assertion update kora holo notun `templates:[...]` array shape-er jonno).
- `check-attendance-payroll-phase3.js` — **135/135** clean. 4-ta test fix lagche: (1) "only ONE of 3 frames matches, reject" test — best-of-N semantics-er shathe obsolete, `faceTemplateService.verifyMatchBestOfN` direct call-e rewrite kora holo (recordPunch punch-record side-effect create kore na, tai pore-r test-gulo-r state contaminate hoy na); (2)/(3) cascading failure — oi test-i recordPunch call korto, best-of-N-e succeed kore E1-er ekta IN punch create kore felto, tai porer "outside office" + "todayState" test-gulo spam-duplicate-e merge hoye jachhilo — fix (1)-i eita-o solve kore dilo; (4) `faceThreshold === 0.45` assertion → `0.5`.
- `check-attendance-payroll-bridge.js` — **36/36** clean (3-ta notun test add holo `debugPunch`-er jonno, `demoMode`-er shathe EXACT same security-gate pattern: AP_LOCAL_STORE off → false, on → true, production → always false).
- `check-attendance-payroll-demo-sync.js` — **26/26** clean (9-ta notun approved patch #14-22, demo-engine.js re-derivation byte-identical).
- **Full 74-suite parallel gate — 3 CONSECUTIVE clean run** (380s/402s/381s), kono notun `flaky-tests.md` entry create hoyni.

### Ja ei round-e kora hoyni (explicitly deferred/scoped out)

Registration UI (live-camera-default-tab + replace-which-template choice) — §5 upore dekho. Console Phase 2, Outdoor Duty redesign, spinner pass — ager rounds-er moto still pending, ei round-e touch kora hoyni.

### Commit

`src/attendancePayroll/faceTemplateService.js`, `src/attendancePayroll/policyService.js`, `src/attendancePayroll/punchService.js`, `src/attendancePayrollRoutes.js`, `src/attendancePayroll/apBridgeService.js`, `public/attendx-demo/demo-engine.js`, `scripts/check-attendance-payroll-phase2.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/check-attendance-payroll-bridge.js`, `scripts/check-attendance-payroll-demo-sync.js`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na (spec-er explicit instruction).

## Round 21 — Live false-spoof-block incident → Anti-spoof CALIBRATION MODE → full demo-source RESYNC (direct instruction, urgent)

### Incident: AR000356 (tumi nijei) auto-blocked, Flagged list khali dekhachhilo

Live test-e tumi 3-bar genuine live face-e `spoof_detected` reject pele, `punchFlagService`-er 3-per-day auto-block trigger hoy ("Your attendance punching has been blocked. Please contact HR.") — ei auto-block (`SPOOF_BLOCK_THRESHOLD=3`) ekta SEPARATE, poorbe-approved safeguard (Round 18, "ONNO SAFEGUARD"), `punchService.js`-er 10-fail/5-min cooldown theke alada. Local store (`.local-store/attendance-test/store.json`) directly porhe root cause confirm kora holo: `ap-punch-spoof-count:AR000356:<today>`=3, `ap-punch-block:AR000356` set, kintu `ap-punch-face-lock:*`/`ap-punch-face-fail:*` KONOTAI chhilo na — mane cooldown na, REAL spoof-auto-block-i, tumi nijer guess (cooldown) thik chhilo na. **Real `punchFlagService.unblockEmployee` function diye-i** (kono direct Redis/file edit na) unblock kora holo, before/after state console-e print kore confirm kora holo.

**Dwitiyo, SEPARATE bug dhora porlo**: HR console-er Flagged-punches list EMPTY dekhachhilo eki shomoy-e tumi blocked chhile. Root cause: `listFlaggedPunches` nijer spoof "keno" ekta SHARED, company-wide, 200-entry-capped `settingsAuditLog` group (`attendance-payroll-punch-rejections`) theke porhe — ei group-e EVERY rejection reason (spoof na hoyeo) likhe, tai normal testing churn real spoof entry-ke log theke rotate kore felte pare, durable block flag (`ap-punch-block:*`) tobuo survive kore. Tumi nijei point 3-e eita fix korte bolecho ("Flagged list fix - current block record theke sorasori dekhabe") — ei fix EKHONO baki (Round 22+ e, calibration/message-separation-er por).

### Anti-spoof CALIBRATION MODE (notun feature, tomar 5-point spec onujayi)

Server: `punchService.recordCalibrationAttempt` — `AP_LOCAL_STORE=1` chhara hard-refuse (double-gated route-e-o), kono real punch record create kore na, `punchFlagService`/cooldown counter kokhono touch kore na — REAL `faceTemplateService.verifyMatchBestOfN`/`antiSpoofService.assessLiveness` call kore (kono second, drifting copy na), ekta numbers-only row (photo/descriptor NAI) `.local-store/attendance-test/calibration.csv`-e append kore. Route: `POST /api/attendx/punch/calibrate` (`employeeAuthService.requireEmployeeAuth`).

Client: debug-only (`POLICY.debugPunch` gate, server-er `punchService.debugPunchEnabled()` theke bridge kora — Round 20-tei already chhilo) label/condition picker (`#calLabel`: Normal punch / own face / own photo / other's photo, `#calCond`: free-text condition) punchSheet-e, `confirmPunch()`-er notun EARLY branch — `calLabel` set thakle real punch-er bodole `/punch/calibrate`-e POST kore, result toast-e dekhay, return kore (kono real confirmPunch flow-e dhoke na).

**Calibration fix na howa porjonto, LOCAL-e auto-block threshold 3→10** (production-e 3-i, unchanged) — `punchFlagService.spoofBlockThreshold()` ekhon `apStore.isLocalStoreEnabled()?10:3` (age-er constant `SPOOF_BLOCK_THRESHOLD=3` theke function-e convert, same module-load-na-cache pattern onno gate-gulor moto).

### Demo source resync (tomar nijer direct edit discover + merge)

Resync-er modhye verify korte giye dhora porlo: `demo-engine.js`-er 7-ta existing patch (`#5,6,7,8,14,16,17`-moto, exact numbering age-er) + `demo.css` byte-identity FAIL korchilo — root cause **tomar NIJER, intentional direct edit** `docs/attendance-payroll/Alcove_AttendX_Employee_App.html`-e ("FACE VERIFICATION MESSAGE SYSTEM": ekta dynamic `#fvst` status line (`fvSync()`, dataset-key no-duplicate-render), camera overlay (`#camst`) ekhon SHUDHU guidance text (kokhono error na), `.fsteps` chip-gulo CSS-e completely hidden, `getLoc()`-er `maximumAge:30000/timeout:12000` speed fix, home-screen-e silent location-permission prefetch) — ei file `git status`-e ENTIRELY untracked confirm kora holo (kono git baseline chhilo na, tai kono corruption na, purapuri tomar nijer hand-edit).

**Merge niyom onujayi** (tomar nijer instruction: UI/message/state → source, security/server logic → amar patch, dondo hole security age) — **20-ta notun patch** rebuild kora holo (age-er 24-ta theke), kichu merge/drop kora holo ei karon-e:
- `saveSites`/`saveOdr`/`saveOda`, `faceAntiSpoofCrop`, `renderWI` EMBEDDED-wrap (3-ta), `fNearestOther` debug-helpers, POLICY `debugPunch` field — **UNCHANGED, hubohu reuse** (anchor text source-e exactly same pawa gelo).
- CAM object-er security field-gulo (`frames/lastCapture/challenge/frameTarget/rejectStreak/dbg`) ar punchSheet-er CAM-reset — **MERGE kora holo ekta-i patch-e** (age 2-ta chained patch chhilo, notun source-e ekta-i step-e lagche).
- punchSheet-er "any IN today" OUT-guard fix (Round 13) — notun source-e EKHONO old `!todayState().open` guard-i pawa gelo (tomar edit ei part chhonyni) — fix abar re-apply kora holo, choto surgical patch hishebe.
- `confirmPunch()` — purono base-rewrite + 401 (FINAL DEVICE RULE) + debugServerNote + calibration branch patch-gulo **hubohu reuse** holo (anchor text-gulo confirm kora holo byte-identical), SHUDHU **reject-streak retry-buffer patch-ta REVISE kora holo**: age direct `$('#fvst')` write korto, kintu notun source-er `fvSync()` protibar 1s tick-e `#camst`-er 'bad' class/text theke `#fvst` re-derive kore — direct write ekhon porer tick-e silently clobber hoye jeto. Fix: real server error message EKHON `#camst`-e likhi (existing `camFail()` helper diye) + ekbar `fvSync()` call kori — `fvSync`-er nijer "camst bad" branch-i oi exact message-ta `#fvst`-e carry kore, kono direct write chara-i. Eta-i tomar point 1 ("Unauthorized/blocked message server response theke #fvst-e") shothik vabe fulfil kore, notun status-line mechanism-er shathe na legে.
- `tryAutoPunch` live.ok-gate-drop fix — **UNCHANGED, hubohu reuse**.
- `faceLoop()` — **PURO notun patch** (age-er 2-ta chained patch-er bodole ekta-i): notun source-er NIJER "live detection fix" (two-pass detection 224→320, low-light hint, stale-camst-class reset, `debugNote` call) + SECURITY-FIRST frame-capture-only logic (`FACES[ME].d` kokhono client-e thake na, identity/anti-spoof shob server-e `confirmPunch()`-e) merge kora holo — age-er patch-er "to" text-i reuse kora holo (byte-for-byte), SHUDHU `fOpts(224)`/`fOpts(320)` call `fOpts(224,.35)`/`fOpts(320,.35)`-e update kora holo, karon notun source-er `fOpts(s,th)` signature-i already 2-arg (age-er "fOpts scoreThreshold 0.5→0.35" patch, ja function DEFINITION bodlato, EKHON ar lage na, nijei drop kora holo — ei patch-i EKMATRO genuinely "ar lagbe na" bole DROP kora hoyeche, baki shob merge/reuse/small-fix).
- pdbg debug-div + calibration-picker insertion — **MERGE kora holo ekta-i patch-e** (age 2-ta chained, notun source-e ekta-i step-e).
- `demo.css` — kono patch mechanism nei (rule onujayi), source-er puro `<style>` block directly re-copy kora holo demo.css-e.

**Test**: `node scripts/check-attendance-payroll-demo-sync.js` → **24/24 pass** (0 fail), demo-engine.js byte-for-byte re-derivation confirm, demo.css byte-identity confirm. Calibration mode wiring cross-check kora holo: client `/punch/calibrate` POST shape (`faceDescriptors, antiSpoofFrames, label, condition`) ar server route/`recordCalibrationAttempt` response shape (`{ok, row:{faceMatched, livenessAvgScore, ...}, debug}`) exactly match kore.

**Full gate — 3 CONSECUTIVE clean run** (441s/395s/405s) — prothom run-e EKTA unrelated, PRE-EXISTING flaky (`check-integrations-ui.js` — "Together We Can" Sync-Now-button timing, 2026-11-21 theke already `flaky-tests.md`-e tracked, ei round-er kono change-er shathe shomporko nei) solo-retry-e pass kore gelo (flaky, broken na, push block kore na) — dwitiyo/tritiyo run-e kono issue-i hoyni.

### Ja ei round-e kora hoyni (explicitly deferred)

`listFlaggedPunches`-er current-block-record-theke-sorasori-dekhano fix, message-separation (cooldown vs block) final confirm, speed/spinner pass — tomar nijer ordering onujayi ("Tarpor tomar list") calibration data asha-r por. Console Phase 2 foundational pieces (departmentService/leaveRequestService/policyService/attendancePayrollRoutes/apBridgeService/apConsoleBridgeService/apBridgeWrite.js/attendxRoutes.js-er cancel-resubmit hunk) EKHONO UNCOMMITTED, deliberately আলাদা rakha holo ei commit theke (ei round-er scope na, "Tarpor Console Phase 2").

### Commit

`src/attendancePayroll/punchFlagService.js`, `src/attendancePayroll/punchService.js`, `src/attendxRoutes.js` (shudhu `apStore` require + `/punch/calibrate` route hunk — leave-requests cancel/resubmit hunk INTENTIONALLY unstaged, Console Phase 2-er jonno), `public/attendx-demo/demo-engine.js`, `public/attendx-demo/demo.css`, `scripts/check-attendance-payroll-demo-sync.js`, `scripts/flaky-tests.md`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na.

## Round 22 — Flagged list-e currently-blocked/cooldown-locked employee sorasori dekhano (Round 21-er flagged bug fix, commit `ca86683`)

Round 21-e point kora dui bug-er modhye dwitiyo-ta (Flagged-punches list empty dekhanor shomoy-o tumi actually blocked chhile) ei round-e fix hoyeche, already commit `ca86683` hisebe. Ei entry eikhane ager round theke undocumented chhilo bole ekhon likhchi — kono notun kaj na, already-committed-er record.

Root cause: `punchFlagService.listFlaggedPunches()` shudhu 2-ta capped, shared, append-only `settingsAuditLog` group theke porhto — tai ekta genuinely blocked/cooldown-locked employee-r explaining log entry rotate kore beriye gele, SHE list theke silently disappear korto, যদিও real block/lock state-ta tokhono active.

Fix: `apStore`-er direct-enumeration companion Redis SET pattern reuse kore (SCAN/KEYS primitive nei bole) — `ap-punch-block-ids`/`ap-punch-facelock-ids` notun SET, `getBlock()`/`getFaceLockInfo()` diye self-healing (ei change-er AGE-er existing record-o first read-e SET-e add hoye jay, kono migration script lage na). `listFlaggedPunches()` ekhon EVERY currently-blocked/cooldown-locked employee-ke directly, live record theke dekhay — shared audit log rotation ar kokhono miss korbe na.

Shathe: HR-er jonno notun "Clear cooldown" action (face-fail lock age-i tule deoya), ar employee-ke pathano block/cooldown message-er wording demo-r nijer status-line text-er shathe match kore (vague "a few minutes" na, real remaining minutes dekhay).

### Test + Gate

`check-attendance-payroll-phase3.js` — notun test add hoyeche SET-based enumeration + self-healing + Clear-cooldown action-er jonno. Full gate 3 consecutive clean run (386-525s each); ekta pre-existing, unrelated flake (`check-subh-panel-ui.js`-er Letter settings "Send test to me" button-er CPU-contention-sensitive loading-state timing assertion) `flaky-tests.md`-e already tracked, ei change-er shathe shomporko nei.

### Commit

`public/js/attendance-payroll.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/flaky-tests.md`, `src/attendancePayroll/punchFlagService.js`, `src/attendancePayroll/punchService.js`, `src/attendancePayrollRoutes.js` — commit `ca86683`, already pushed to `feature/attendance-payroll` locally (not origin/main, not deployed).

## Round 23 — Console Phase 2 (cancel/resubmit, setPol whitelist, delDept/Add-department hide, write-hook build-then-revert) + DEPARTMENT/HOD 100% employee-wise AUTO redesign (direct instruction, major pivot mid-round)

Tomar "write-hook list + cancel/resubmit Build now + delDept hide + setPol whitelist endpoint + wish defer & hide" instruction-er baki 4-ta item ei ekta commit-e jacche (gate 3x-i shobgulo ekshathe already pass kora hoyeche):

### Part A0 — cancel/resubmit + setPol whitelist (session-er age-r part, ekhon ei commit-er shathe gate+commit hocche)

- `leaveRequestService.js`-e notun `cancelRequest`/`resubmitRequest` (Pending→Cancelled, Rejected→Pending shudhu closed-pay-cycle na hole), `attendxRoutes.js`-e employee's-own-record-only ownership-check soho route, `apBridgeWrite.js`-e demo-r `cancelReq`/`resubmit` wrap (shudhu `k==='L'`, REGS/outdoor-duty branch kokhono real na — demo-r own dead-code branch).
- `policyService.js`-er `DEFAULT_POLICY`-e notun real field `plAnnual`/`otMultiplier`/`hrWhatsappNumber` (age `apBridgeService.js`/`apConsoleBridgeService.js`-e fixed literal chhilo, defaults EXACT shei literal-gulor shathe match kore, kono existing behavior bodlায় na) — `apBridgeService.js`/`apConsoleBridgeService.js` ekhon ei 3-ta field-o real store theke bridge kore. `cutoff`/`geoRadius`/`mpLop` deliberately out-of-scope (demo-r nijer UI-tei edit kora jay na).

### Part A — Console Phase 2 (delDept hide, Add department hide)

Tomar instruction-er "delDept hide + wish defer & hide" part: `apConsoleBridgeService.js`-e bridged `demo-engine.js`-er `delDept(i)`/addDept()` button-dutor onclick string-replace kore hide kora holo (exact `.split()/.join()` literal match, standalone script diye verify kora holo real file-er against) — console-only, employee-app bridge (`apBridgeService.js`) alada, touch kora hoyni (dedicated test diye confirm). "Add department" card-er jaygay ekta note: "Departments come from Employee Data." Wish/setWish — PROGRESS_REPORT-e "deferred" hisebe document kora holo (SUBH/WI-te already birthday message ache kina age check kora dorkar, ei round-e kora hoyni).

Tumi tarpor bolle: HOD clear + Manager access edit asol server-e wired thakuk (soft-clear, audit soho). Ei onujayi ekta REAL `setHod`(clear)/`setMgrAcc` write-hook (`apConsoleBridgeWrite.js`, notun route, HTML wiring, full test) banano holo, `departmentService.clearOverlay`/`setOverlay`-ke real-e wire kore.

### Part B — MAJOR PIVOT: DEPARTMENT + HOD 100% auto, employee-wise (department-wise na)

Ei write-hook complete howar por-i tumi ekta aro boro, notun instruction dile: "DEPARTMENT + HOD = 100% AUTO from HR database. Ami console-e manual kichu korbo na" — ebong AGE CHECK (read-only) korte bolle: Employee Data sheet-e HOD/manager kothay ache, column naam + udahoron dekhiye confirm na niye kono rule na banate.

**AGE CHECK (live, read-only Sheets API call, kono rule guess kora hoyni):** Employee_Master tab-e col 44 "HOD-1" (`COLS.reportingManager`), col 46 "DEPT HOD" (HOD-1-er shathe identical value protyek row-e), col 47 "HOD-1 ID" (matching employee code), col 48/49-e Reporting Doer ID/dwitiyo Reporting Manager. **Critical finding tomake AskUserQuestion diye dekhano holo**: HOD-1/DEPT HOD ekta PER-EMPLOYEE field, department-er single fact na — 53-ta real department-er modhye 20-ta (38%)-er own active employee-der modhye 2+ ta distinct HOD-1 ID value ache (extreme case: MDO DEPT.-er 14 employee-r modhye 6-ta distinct value), ar eta Company Location-er shathe-o correlate kore na.

Tumi final answer dile: **EMPLOYEE-WISE HOD** (department-wise single HOD na) — source = Employee Data "HOD-1 ID" (col AV/47), 100% auto:
1. Protyek employee-r L1 approver (leave/WFH/comp-off/outdoor) = tar nijer row-er HOD-1 ID-er employee.
2. Manager access auto: je keu ≥1 active employee-r HOD-1 ID, she AttendX manager access pay — tar scope = SHUDHU jader HOD-1 ID she (puro department na).
3. HOD-1 ID faka/inactive/sheet-e nei → employee-r approval HR-er kache (fallback), console-e "HOD missing" warning.
4. Console "Department HODs" READ-ONLY, auto — prottek dept-er niche oi dept-er real HOD-ra (naam+code+teamSize), headcount, missing count, "Source: Employee Data · Last synced". Kono edit/assign/clear button na.
5. Sheet read-only; `departmentService` manual overlay production-e ar use hoy na (purono data delete na, report-e list).
6. Bhul/confusing data (self-HOD, HOD-1 ID kono active employee-r na, cross-company HOD) report-e list.

**Ei round-er setHod/setMgrAcc write-hook REVERT kora holo** (tomar explicit instruction) — `apConsoleBridgeWrite.js` file delete, notun route remove, HTML/comment/test shob revert, dono affected test suite abar clean confirm kora holo revert-er por.

### Build

- Notun `src/attendancePayroll/hodService.js` — `hodOf`/`teamOf`/`isManager`/`listDepartmentHodSummary`/`listHodDataIssues`, shudhu real Employee Data theke, kono manual store na.
- `employeeService.js` — notun `COLS.hodEmpCode` (col 47, "HOD-1 ID"), `parseRow`-e `hodEmpCode` field, sheet range `A:AS` → `A:AV` (notun column cover korte).
- `apConsoleBridgeService.js`-er `resolveConsoleEmployeeScope` ar `reportsService.js`-er `resolveHodTeamEmpCodes` — department-name matching theke `hodService.teamOf()` (employee-wise)-e rewrite.
- `attendxRoutes.js`-er `/profile` route-er `approver` field — `hodService.hodOf()` theke real HOD-er naam, na peleo `'HR'` fallback (age chhilo `emp.reportingDoer`).
- `attendancePayrollRoutes.js`-e 3-ta notun READ-ONLY route: `GET /hods` (dept summary + lastSyncedAt), `GET /hods/issues` (confusing-data report), `GET /hods/legacy-overlays` (purono manual overlay — delete na, list).
- `departmentService.js` — "NO LONGER USED IN PRODUCTION" header note, notun `listAllOverlaysRaw()` (legacy report-er jonno), baki shob function (setOverlay/clearOverlay) UNCHANGED, kono consumer-i nei ar notun kore likhte hobe na bole.
- Console UI (`public/js/attendance-payroll.js`, `attendance-payroll-console.html` section) — "Department HODs" shompurno READ-ONLY rewrite: dept + HOD-ra (naam/code/teamSize) + headcount + "HOD missing" count + "Source: Employee Data · Last synced hh:mm" + "Refresh now" button. Kono Edit/Assign/Clear button nei.
- `src/views/workforce.html` — hint text update, notun design explain kore.

### Test

Existing department-name-based scoping test fixture-gulo `hodEmpCode` field diye rewrite kora holo (department matching theke employee-wise matching-e shift howar jonno): `check-attendance-payroll-console-bridge.js` (22/22), `check-attendance-payroll-phase5.js` (Reports-er HOD team-scoping, 20/20), `check-attendance-payroll-phase3.js` (notun `/profile` approver assertion add, 152/152). Notun dedicated suite `check-attendance-payroll-hods.js` (24/24) — `hodService.js`-er 5-ta function direct (multi-HOD department jemon MDO-style, clean single-HOD department, shob-missing department, self_hod/hod_not_found/cross_company_hod shob confusing-data case), ar 3-ta notun `/hods*` route (apHods gate + real computed data + legacy-overlay never-delete). `run-pre-push-checks.js`-er `DETERMINISTIC_SUITES`-e wire kora holo.

Baki shob existing attendance-payroll suite (phase1/2/4/6, bridge, local-store, dev-login, dev-otp, demo-sync, section-sweep, reports-ui — section-sweep-e notun read-only apHods page-o click-sweep kora holo, kono JS error nei) re-run kore clean confirm kora holo — department-overlay-based employee-app bridge (`apBridgeService.js`-er `buildDepts()`) deliberately UNCHANGED, ei round-e touch kora hoyni.

### Ja ei round-e kora hoyni (explicitly deferred/flagged)

- `apBridgeService.js`-er `buildDepts()` (employee-app demo bridge-er nijer internal `l1Of/hasMgr/myDepts` simulation) — ekhono purono department-overlay data use kore, employee-wise HOD redesign-e update kora hoyni (explicitly na-chawa scope, boro redesign lagbe demo-r nijer per-department data shape-er).
- Wish/setWish — PROGRESS_REPORT-e "deferred" hisebe document kora holo, age check (SUBH/WI-te birthday message ache kina) ekhono baki.

### Commit

`src/attendancePayroll/hodService.js` (new), `src/attendancePayroll/apConsoleBridgeService.js`, `src/attendancePayroll/apBridgeService.js`, `src/attendancePayroll/departmentService.js`, `src/attendancePayroll/reportsService.js`, `src/attendancePayroll/leaveRequestService.js`, `src/attendancePayroll/policyService.js`, `src/employeeService.js`, `src/attendxRoutes.js`, `src/attendancePayrollRoutes.js`, `public/js/attendance-payroll.js`, `public/attendx-demo/apBridgeWrite.js`, `src/views/workforce.html`, `src/views/attendance-payroll-console.html`, `scripts/check-attendance-payroll-hods.js` (new), `scripts/check-attendance-payroll-console-bridge.js`, `scripts/check-attendance-payroll-phase5.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/check-attendance-payroll-phase2.js`, `scripts/check-attendance-payroll-phase4.js`, `scripts/check-attendance-payroll-bridge.js`, `scripts/run-pre-push-checks.js`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean (376s/358s/372s, no notun flaky-tests.md entry), local commit-er jonno ready. Push/deploy na.

## Round 24 — URGENT: employee-app bridge (`apBridgeService.js`)-er `buildDepts()`/approver, server routing-er shathe hubohu same employee-wise HOD-1 ID-e fix (tomar notun ordered instruction-er item 1)

Tomar notun instruction order ("1. URGENT ... 2. Console Phase 2 write-hook status table ... 3. parity acceptance + WI menu diff") onujayi item 1 ager shob-kichur age, exclusively, ei round-e kora holo. Round 23-e Department/HOD employee-wise redesign server-side (`hodService.js`) ar console bridge (`apConsoleBridgeService.js`)-e already wire hoyechilo, kintu employee app-er NIJER bridge (`apBridgeService.js`)-er `buildDepts()` tখনও PURONO department-overlay logic use korto — deferred/flagged hisebe Round 23-er nijer entry-tei explicitly likhe rakha hoyechilo ("boro redesign lagbe demo-r nijer per-department data shape-er"). Ei round-e sheita-i kora holo.

### Problem

Demo engine (`demo-engine.js`, touch kora jay na, "copy don't rebuild" rule) nijer internal `l1Of`/`approverOf`/`hasMgr`/`myDepts`/`myTeam` shob department-NAME-keyed — `l1Of(id)` = `DEPTS.find(x=>x.name===emp(id).dept && x.mgr && x.hod && x.hod!==id)`. Exhaustive grep diye confirm kora holo `approverOf` SHUDHU `ME`-r jonno-i call hoy protyek display site-e (employee app-er "Approval: <naam>" line soho). Tai fix PURO DATA-templating diye-i shombhob, kono function body na chhuye.

### Fix

- `buildEmpsAndMgrMap(empCode)` — notun: `hodService.hodOf(me.employeeId)` (ME-r nijer real HOD) ar `hodService.teamOf(me.employeeId)` (ME manage korle tar real report-ra) call kore, EMPS window-e dorkar hole add kore (already thakle duplicate na). Per-employee `mgr` field (demo-r nijer kache completely dead/unused code, grep diye confirm) ekhon real `hodEmpCode` carry kore.
- `buildDepts(me, myHod, myReports)` — notun signature (age no-arg, `departmentService.listDepartmentsWithOverlay()` call korto): ME-r real report-der department name-gulo-r jonno "my team" DEPTS entry (`hod: me.employeeId, mgr: true`), tarpor ME-r NIJER department-er jonno "my approver" entry (`hod: myHod.employeeId or '', mgr: Boolean(myHod)`).
- **Self-guard-ordering trick**: "my team" entry-gulo list-e ME-r nijer approver entry-r AGE boshano holo — demo-r NIJER existing self-guard (`x.hod!==id`) tahole `l1Of(ME)` thik-i ME-r nijer separate approver entry-e fall-through kore (self-referential collision avoid hoy), jokhon `l1Of(aReport)` thik-i "my team" entry match kore — kono function body na chhuye-i eta shombhob hoyeche.
- HOD missing hole hod `''` thake → demo-r nijer `approverOf` already "HR (no HOD set)" dekhay (code unchanged, data-i thik kora holo).
- `apConsoleBridgeService.js`-er call site-o update holo (`buildDepts(me, myHod, myReports)` — HR console user-er nijer `me`/HOD/reports diye).

### Known, flagged limitation (out of scope ei round-e, documented code comment-e)

EMPS window-e same-department colleague (purono, onno purpose-e) kokhono-kokhono onno karo real report hole-o department-name coincidence-er karone `myTeam(ME)`-e bhul vabe dekhate pare — demo-r nijer single-level department-name-keyed data shape-er inherent structural gap, data-templating diye puro close kora jay na. Future dedicated team-view fix-er jonno flagged, ei round-er scope na.

### Test

`scripts/check-attendance-payroll-bridge.js` — fixture `reportingDoer` theke `hodEmpCode`-e rewrite (E1→E2 reports, E4→E1 cross-department real report, E2/E3 no-HOD), notun DEPTS/approver section: E1-er approver entry `hodService.hodOf('E1')`-er exact code-er shathe direct cross-check, E1-er "my team" Sales entry (cross-department real report, department-bound na eta prove kore), "Approval: HR" fallback (blank hod, kono guessed value na), ar E2-r nijer self-referential "Finance" case (own missing approver + own "my team" entry, same department name, correctly separate) — **41/41 pass**. `check-attendance-payroll-console-bridge.js` — `buildDepts` signature change-er por re-confirm, **22/22 pass**, kono regression na. `check-attendance-payroll-phase3.js`-er pre-existing `/profile` approver test (Round 23, `hodService.hodOf()` theke) re-confirm, **152/152 pass** — employee-app bridge-er DEPTS-encoded approver ar server-er `/profile` route-er `approver` field DUJONI EKI `hodService.hodOf()`/`teamOf()` call-e derive hoy, tai "employee app-e dekhano approver == server-er asol approver" — ekta single source of truth, kokhono diverge korte pare na (dui surface-er wording cosmetic-i alada: demo-r nijer "(HOD)"/"no HOD set" suffix vs server-er plain name/"HR" — byte-for-byte text match kora hoyni, karon eta genuinely different, intentional display wording, SHUDHU underlying person/HR-fallback-i identical thaka dorkar, ja test kora hoyeche).

### Regression

Baki shob attendance-payroll suite (phase1-6, hods, demo-sync, local-store, dev-login, dev-otp, bridge, console-bridge, section-sweep, home-ui, reports-ui, face-detection-ui) re-run kore clean confirm kora holo.

### Full gate — 3 CONSECUTIVE clean run (372s/368s/353s), kono flaky na, kono notun `flaky-tests.md` entry na.

### Ja ei round-e kora hoyni (item 2/3, pore order onujayi shuru hobe)

Console Phase 2 write-hook status table, baki write-hook-gulo complete kora, ar parity acceptance + WI menu mount diff — tomar instruction-er order onujayi item 1-er por-i shuru hobe.

### Commit

`src/attendancePayroll/apBridgeService.js`, `src/attendancePayroll/apConsoleBridgeService.js`, `scripts/check-attendance-payroll-bridge.js`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na.

## Round 25 — Console Phase 2 write-hook status table + first genuine gap fixed: `coAct` (comp-off credit Approve/Reject, real console UI)

Tomar instruction-er item 2 ("write-hook list-er status table dao, baki-gulo ei order-e shesh koro") onujayi, protyek listed write-hook (act, assignLeave, coAct, odrApprove/Reject/Notify, odaGrant/Revoke, saveShift/delShift/saveGrp/delGrp/setAssign/bulkShift/restore, addHol/delHol/renHol/typHol, addSite/delSite/setSite/setRad/setUnit/pinHere, fregSave/faceDel+Matching, addHr/setHrRole/toggleHr, doStep+exports, Salary Master port, Part C Device/Flagged UI port) real production console-e (`public/js/attendance-payroll.js` + `src/attendancePayrollRoutes.js`) actually wired kina direct verify kora holo (route grep + UI fetch-call grep, kono guess na) — **demo-bridge** (`apConsoleBridgeService.js`) na, karon oi file nijei nijer header comment-e explicit bole "Read-side only... write-side save hooks don't exist yet" — tai status table real production console-er against-i.

**Finding**: Phase 1-6-e already built onek write-hook-i already wired beriye elo (act/assignLeave/odrApprove-Reject/odaGrant-Revoke/saveShift-delShift-saveGrp-delGrp-setAssign-bulkShift/addHol-delHol-renHol-typHol/addSite-delSite-setSite-setRad-setUnit-pinHere/fregSave-faceDel+Matching/addHr/doStep+exports/Salary Master/Part C Device-Flagged UI — shob already real route + real UI call diye wired). `restore` demo-only browser-localStorage convenience, real console-e N/A (always live server theke read kore). Shudhu **3-ta genuine gap** pawa gelo: `coAct` (backend route `POST /comp-off/:empCode/:date/decide` already chhilo, kintu UI kokhono call-i korto na — comp-off register read-only chhilo), `odrNotify` (kono route/UI-i nei), ar `setHrRole`/`toggleHr` (backend `upsertAccess` support korte pare, kintu UI-te shudhu Add-new + hard Remove ache, kono existing-grantee role-edit ba disable-without-delete action nei).

### Fix — `coAct` (list-er order onujayi prothom genuine gap)

`public/js/attendance-payroll.js`-er `renderCompOffCreditsList` — shudhu `Pending` credit-er jonno Approve/Reject button (empCode+date diye identify kora hoy, credit-er nijer id nei), existing `data-ap-decide-leave`-style delegated-click pattern-i mirror kore. Click → `POST /comp-off/:empCode/:date/decide` (already-existing `coLedgerService.decideCoCredit`), success-e `refreshLeaveLedgerList()` diye list reload.

### Test

Notun headless UI check `scripts/check-attendance-payroll-comp-off-ui.js` — real `workforce.html` + mocked `/api/attendance/*` diye employee select, ekta Pending + ekta Approved credit mock kore: shudhu Pending credit-er jonno-i Approve/Reject button render hoy (Approved-er pashe kichu na), Approve click correct `empCode`/`date`/`{decision:"Approved"}` body-soho decide request pathay, kono notun JS error na. Revert-korে-re-run kore confirm kora holo test-ta genuinely regression catch kore (fix chara 5-ta assertion fail hoy). `run-pre-push-checks.js`-er `UI_CHECKS`-e wire kora holo.

### Full gate — 3 CONSECUTIVE clean run (373s/354s/381s), kono flaky na.

### Ja ei round-e kora hoyni (baki 2-ta genuine gap, order onujayi pore)

`odrNotify`, `setHrRole`/`toggleHr` — pore, ei-i order-e.

### Commit

`public/js/attendance-payroll.js`, `scripts/check-attendance-payroll-comp-off-ui.js` (new), `scripts/run-pre-push-checks.js`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na.

## Round 26 — `odrNotify` write-hook (2nd genuine gap, real console UI)

### Fix

Demo-r nijer `odrNotify(id)` — eta kono server-side send na, shudhu ekta pre-filled `wa.me` deep-link open kore (HR nijei tarpor "Send" tap korte hobe). Real console-e port:

- `src/attendancePayrollRoutes.js`-er `GET /outdoor-requests` — notun `empPhone` field protyek item-e, Employee Data-r real contact number theke LIVE join kore (request-time-e capture na, karon contact number change hote pare) — `whatsappGatewayFacade.normalizePhone` diye normalize (10/11-digit → `91XXXXXXXXXX`), nei hole `null`.
- `public/js/attendance-payroll.js` — decided (Approved/Rejected) outdoor request-er pashe "Notify" button (`empPhone` thakle), click korle real empName/from/to/apFrom/apTo/place/remark/status diye demo-r EXACT wording-er message generate kore `window.open('https://wa.me/...')` kore — kono server call na, kono automatic send na.

### Test

`check-attendance-payroll-phase4.js`-e notun 2-ta assertion: real contact number-wala employee-r `empPhone` correctly normalize hoy, contact-number-less employee-r `empPhone: null`. Notun headless UI check `scripts/check-attendance-payroll-odr-notify-ui.js` — shudhu decided+phone-wala request-e Notify button, phone-less request-e "No contact number on file", click korle correct wa.me URL + exact message wording (approved/rejected, requested-vs-approved range difference, remark). Dutoi revert-kore-re-run kore confirm kora holo genuinely regression catch kore.

### Full gate — 3 CONSECUTIVE clean run (447s/386s/455s)

Ei round-e `check-integrations-ui.js`-e 2-bar alada-alada specific assertion-e flake hoyeche (dui-bari-i ei session-er kono change-er shathe shomporkohin — Together We Can feature touch-i kora hoyni) — dui-bari-i standalone re-run-e 63/63 clean confirm kore `flaky-tests.md` theke remove kora holo (dismissal note soho). `flaky-tests.md` ekhon ei round-er jonno clean.

### Commit

`src/attendancePayrollRoutes.js`, `public/js/attendance-payroll.js`, `scripts/check-attendance-payroll-phase4.js`, `scripts/check-attendance-payroll-odr-notify-ui.js` (new), `scripts/run-pre-push-checks.js`, `scripts/flaky-tests.md`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na.

## Round 29 — Live calibration dropdown bug fix + calibration data analysis/cleanup + CALIBRATION-DRIVEN ANTI-SPOOF REDESIGN (direct instruction, major pivot)

### Fix 1 — calibration dropdown not showing (double-nested-iframe bug, desktop-browser-only)

Live report: punch screen-e calibration dropdown/debug panel dekhacche na, server restart + hard reload-er porou. Live Playwright reproduction diye root cause ber kora holo: `localhost:3000/attendx` (desktop UA) → `attendx-login-shell.html` → iframe `?embedded=1` → purono login SPA (`public/js/attendx.js`) → session confirm hole `checkSession()` `/api/attendx/app`-e redirect korto **`?embedded=1` chhara** → iframe-er UA desktop bole `attendxRoutes.js`-r `/app` route-r `isMobileDevice` check fail kore **ABAR** ekta shell (`attendx-shell.html`) serve korto, ekta nested iframe-in-iframe toiri hoye — shudhu desktop-browser testing-e manifest hoy, real phone-e kokhono na. Fix: `attendx.js`-r redirect-e `?embedded=1` add kora holo. Live Playwright reproduction-e verify kora holo: fix-er age 3 nested frame, fix-er por thik 2-ta, `POLICY.debugPunch`/`#calLabel` confirm present. Sathe, `src/attendxRoutes.js`-r `/app` route-e `Cache-Control: no-store` ar `attendx-demo.html`-r bootstrap script-e `?v=Date.now()` cache-busting (defense-in-depth) add kora holo.

### Fix 2 — test-isolation bug (CSV path), IMPACT CHECK-e flag kore user-ke janiye tarpor fix

Calibration test-run-er CALX/CALY/CALZ synthetic row REAL `.local-store/attendance-test/calibration.csv`-e likhe gechilo — `CALIBRATION_CSV_PATH` (`punchService.js`) hardcoded chhilo, baki shob store-r moto `apStore.js`-r test/live switch-er through na giye. Fix: notun `AP_CALIBRATION_CSV_PATH` env-var override, `scripts/testBootstrap.js`-e `os.tmpdir()`-er unique-per-process path set kora hoy. 4-ta CALX row real CSV theke soriye deoya holo. Verify kora holo test-suite run-er por-o real CSV-r 92 row-e kono change hoyni.

### Calibration data analysis + cleanup (user-er explicit decision onujayi)

20+ real calibration attempt (own face/own photo/other's photo, alada alada alo) analyze kora holo label/condition-wise min/avg/max (anti-spoof real score, match distance, detection score). Finding: own-face-in-low-light ar a convincing spoof-er liveness score catastrophically overlap kore (own face kokhono 0 pete pare low-light-e, spoof kokhono 0.804 pete pare) — ekta single threshold diye alada kora jay na. User-er decision onujayi: row 47-57 (distance range other_photo-r shathe mile) → `other_photo` hisebe relabel; row 73-84 (own_face+phone-photo, distance own-range-er shathe mile) → `own_photo` relabel; row 85 (transition artifact) → drop. Result: 92 clean row.

### THE REDESIGN (user-er point 4-er exact spec)

Purono single avg-score band (`livenessChallengeScore`/`livenessPassScore` + stateless frame-count retry) completely সরিয়ে notun logic (default `'ai'` mode-e, `'ai_strict'`-er hard-floor+active-challenge flow UNCHANGED thake):

1. **Frame quality gate** (`antiSpoofService.assessFrameQuality` — new, brightness/contrast per-frame, conservative starting cutoffs since kono brightness data kokhono log hoyni real CSV-e) — kharap alo/blur frame hole kono decision-i na, client silently retry kore (`requiresBetterLight:true`, `CAM.tries` counter barbe na — client-e `(CAM.tries||1)-1` diye cancel kora hoy).
2. **Per-frame MAJORITY vote** (`livenessMajorityThreshold=0.45`): submitted frame-gulor ≥ half (rounded up) nijer nijer ≥0.45 clear korle "live" dhora hoy — ek frame spike-e (ba ek frame dip-e) decision na.
3. **Shadow vs Enforce spoofMode** (default `'shadow'`): majority-vote fail hole shadow mode-e punch BLOCK HOY NA (face match + location still enforce thake), shudhu HR-er jonno `spoofSuspected:true` flag hoy (`record.face.spoofSuspected`, `punchFlagService.listFlaggedPunches()`-e notun `kind:'spoof_suspected', status:'suspected'` — existing definite-spoof `kind:'spoof'`-er theke alada, amber "◔ SUSPECTED" badge console-e). `'enforce'` mode-e same fail REAL reject + 3-per-day auto-block-e count hoy.
4. Head-turn active challenge default-e kokhono na — shudhu `'ai_strict'` (HR "Strict" policy) opt-in-e.

Client (`public/attendx-demo/demo-engine.js`): purono `requiresMoreFrames` branch soriye `requiresBetterLight` branch (counter cancel + warn ring + hint text + silent faceLoop retry) add kora holo. `scripts/check-attendance-payroll-demo-sync.js`-r patch #22 update kora holo notun comment+branch match korte.

### Simulation — cleaned 92-row CSV-e notun majority-vote logic re-run (user-er point 5)

Quality gate (brightness/contrast) simulate kora jায়নি — kono brightness/contrast kokhono CSV-te log hoyni (ei limitation already known/documented), shudhu majority-vote (threshold 0.45) simulate kora holo:

| Label / condition | Total | Majority PASS (live) | Majority FAIL (flagged suspected) |
|---|---|---|---|
| own_face / back-light | 10 | 10 | 0 |
| own_face / front-light | 3 | 3 | 0 |
| own_face / normal | 10 | 9 | 1 |
| own_face / (blank, very first 2 warm-up attempts) | 2 | 0 | 2 |
| own_face / low-light (+ "lowlight") | 31 | 7 | 24 |
| **own_face TOTAL** | **56** | **29 (52%)** | **27 (48%)** |
| own_photo / phone-photo | 12 | 1 | 11 |
| other_photo / low-light + phone-photo | 24 | 0 | 24 |

Mane: nijer bhalo-alo-r face (back-light/front-light/normal) 22/23 majority pass kore — matches expectation. Low-light own-face 31-r modhye 24-ta majority-vote FAIL kore — kintu SHADOW mode-e ei 24-i REAL PUNCH HISEBE SUCCEED kore (block hoy na), shudhu HR-flagged "suspected" hisebe log hoy — eita-i exact fix jeta AR000356-r auto-block incident address korche. Spoof side-e: other_photo 24/24 (100%) correctly suspected/reject hoy; own_photo 12-r modhye 1-ta majority-vote-e pass kore jay (residual gap — ekta single phone-photo attempt-er shob 3 frame-i uchcho score peyeche, likely bhalo lighting+angle-e spoof) — ei 1-ta risk flag kora holo, kintu shadow mode-e eta otherwise-o block hoto na, ar enforce mode-eo ei nirdishto attempt-ta miss hoto — user-ke explicitly janano holo, notun threshold change kora hoyni (user-er nijer "faceTh 0.50 thakbe, bodlabe na" ar "threshold AMAR OK-er por set korbe" instruction onujayi, ei redesign-er kono number change-i user-er fresh sign-off chhara kora hoyni).

### Test

`scripts/check-attendance-payroll-phase3.js` — notun/rewritten tests (169/169): quality-gate → `requiresBetterLight` (no reject, no counter); exact-majority (2/3) pass vs less-than-majority (1/3) fail boundary; shadow mode non-blocking + `listFlaggedPunches()`-e `spoof_suspected` entry; enforce mode blocking + 3-strike count; `'ai_strict'` mode UNCHANGED (hard floor + challenge, same `spoof_detected` reason) — PC4/CALX/CALY/CALZ auto-block ar calibration-mode-safety-net section-gulo notun design-er shathe match kore rewrite kora holo (mode switch `ai_strict` ↔ `ai`+`enforce`/`shadow` test-er moddhe, `assessFrameQuality` stub protidin section-e add kora holo). `check-attendance-payroll-demo-sync.js` (26/26), `check-attendance-payroll-bridge.js` (42/42), `check-attendance-payroll-console-bridge.js` (28/28) — shobgulo clean.

### Full gate — 3 CONSECUTIVE clean run (344s/494s/526s)

`check-subh-panel-ui.js` (x2, SAME pre-existing "Letter settings: Send test to me" timing checks — recurring, documented CPU-contention artifact, unrelated to ei session) ar `check-workflow-v2-phase6.js` (ekbar, transient Windows filesystem-read error, unrelated) flake hoyeche — protibar-i standalone re-run-e clean, `flaky-tests.md`-e dismissal note soho remove kora holo.

### Commit

`public/attendx-demo/demo-engine.js`, `public/js/attendance-payroll.js`, `public/js/attendx.js`, `src/attendxRoutes.js`, `src/views/attendx-demo.html`, `src/attendancePayroll/antiSpoofService.js`, `src/attendancePayroll/policyService.js`, `src/attendancePayroll/punchFlagService.js`, `src/attendancePayroll/punchService.js`, `scripts/testBootstrap.js`, `scripts/check-attendance-payroll-demo-sync.js`, `scripts/check-attendance-payroll-phase3.js`, `scripts/flaky-tests.md`, ei PROGRESS_REPORT.md — full gate 3x consecutive clean, local commit-er jonno ready. Push/deploy na.

## A5 — Face punch flicker fix (remaining part), 2026-12

Roadmap (`docs/attendance-payroll/ROADMAP.md`) onujayi A5-er bullet (a)/(b)/(c) check kora holo code
reading diye — already somoy-e thik implement kora chhilo (2-3 sec window = 1 attempt,
`CAM.tries<2`-e silent sticky retry, `CAM.tries>=2`-e-i "Unauthorized" message). Eita proof korar
jonno age-theke-thaka ekta headless Playwright test (`scripts/check-attendance-payroll-face-punch-patience-ui.js`,
real `demo-engine.js` browser-e drive kore, shudhu `startCam`/`faceLoop` stub kore detection bypass kore)
chalu korte giye 3-ta pre-existing harness bug paoya gelo ar fix kora holo — `window.CAM` kokhono real na
(classic `<script>`-e top-level `let` `window`-er property hoy na, bare `CAM` use korte hoy), geolocation
override silently no-op hochhilo (`navigator.geolocation` accessor-only, `Object.defineProperty` lagbe),
ar `page.setContent()`-e `addInitScript` kokhono fire hoy na (`page.goto()`-e real static server lagiye
fix kora holo, `check-subh-panel-ui.js`-r convention follow kore). Test-er mocked success record-e
`lat`/`lng`/`accuracyM`/`distanceM` missing chhilo (real `punchService.js` record shape-er shathe mile
na) — eta test-fixture bug, fix kora holo.

Test kaj korar por bullet (d)-er real root cause pawa gelo: `confirmPunch()`-er FINAL (2nd/window-
exhausted) reject branch-e, terminal "Unauthorized/Try again" UI dekhanor por-o capture loop restart
hochhilo (`CAM.loop=true;faceLoop();return`) — ar `CAM.done` shei-i branch-e `false`-e reset hochhilo,
tai ekta mohurter fresh match abar silently `confirmPunch()` trigger kore dichhilo, "Try again"/"Cancel"
state-ta overwrite kore — eta-i likely "Verified" dekhay kintu punch stuck-at-Cancel bug-er root cause.
Fix: oi branch-e `CAM.loop=false` set kora holo (loop restart na kore), `faceLoop()` (ja `tryAutoPunch`-er
EKMATRO caller, nijei `CAM.loop` diye gated) ar kokhono fire hobe na — tai silent re-submit ar hobe na.
`CAM.done=false` reset অপরিবর্তিত rakha holo, karon `fvSync()`-er nijer rendering-o `CAM.done`-e gated
(`if(!st||CAM.done)return`) — eta true rakle final "Unauthorized face found" message-i kokhono dekhano
jeto na (ekta first attempt-e eta regression hishebe dhora pore revert kora holo).

`check-attendance-payroll-face-punch-patience-ui.js`-e notun assertion add kora holo
(`CAM.loop===false` final reject-er por) — `git stash`/`pop` diye proven eta real regression dhorte pare
(revert kore re-run korle exactly oi 1-ta assertion-i fail kore, baki 6-ta pass thake).
`check-attendance-payroll-demo-sync.js`-r matching patch entry update kora holo.

### Test — full result
`check-attendance-payroll-face-punch-patience-ui.js`: 7/7 pass. `check-attendance-payroll-demo-sync.js`:
26/26 pass. `check-attendance-payroll-phase3.js`: 169/169 pass (server-side logic-e kono regression na,
change-ta purely client-side). `check-attendance-payroll-bridge.js`: 42/42. `check-attendance-payroll-console-bridge.js`:
28/28. Full gate (`run-pre-push-checks.js`): 78/78 deterministic suite + headless UI — 3 CONSECUTIVE
clean run (370s/364s/370s), kono flake dhora pore nai.

### Commit
`d64c263` — `public/attendx-demo/demo-engine.js`, `scripts/check-attendance-payroll-demo-sync.js`,
`scripts/check-attendance-payroll-face-punch-patience-ui.js` (notun file, age-theke scratch hishebe
chhilo). Local commit, push/deploy na. A5 group ekhon DONE — porer group: **D23** (device reset message).

## D23 / D23b — Device reset message + profile sheet fixes, 2026-12

**D23** (`/attendx?reason=device-reset` → login page-e "Your device was reset by HR. Please log in
again.") already-thake `public/js/attendx.js`-e correctly implement kora chhilo — `showDeviceResetMessageIfAny()`
(line 861-869) query-param check kore `#axPhoneErr`-e message set kore, tarpor `checkSession()` call
hoy; `checkSession()`-er 401 branch `showLogin()` call kore (ja `#axPhoneErr`-ke touch kore na) — tai
message-ta survive kore. Kono code change lagini, code reading diye confirm kora holo.

**D23b** — duita fix:
1. Approver text: `approverOf()`/`l1Name()`-er fallback `'HR (no HOD set)'` theke plain `'HR'`-e change
   kora holo (HOD-1 ID set thakle age-er moto `<name> (HOD)`-i thakbe) — roadmap-er exact spec onujayi
   "no HOD set" wording remove kora holo.
2. "Demo sign-in" button (AttendX profile sheet, `essMore()`) — production-e kokhono dekhano jabe na
   spec onujayi, notun `essProfileAuthBtn()` helper `POLICY.demoMode` (same flag `demoBtn()`-er "Demo
   only · simulate match" button already use kore, `apBridgeService.js`-e `NODE_ENV==='production'`-e
   false hoy) diye gate kora holo — demo mode-e age-er moto "Demo sign-in" thakbe, production-e real
   "Logout" button (`essLogout()`, `POST /api/attendx/auth/logout` — same real endpoint
   `public/js/attendx.js`-er `doLogout()` already use kore — call kore login shell-e ferot jay).
   WI console-er nijer "Demo sign-in" (`moveSheet()`, `APP==='console'`) ei scope-er baire — eta sales-
   demo-only page, kokhono real bridged data-r shathe serve hoy na, tai touch kora hoyni.

`check-attendance-payroll-demo-sync.js`-e 4-ta notun patch entry add kora holo (`l1Name`, `approverOf`,
`demoBtn`/`essProfileAuthBtn`+`essLogout`, `essMore()`-er button line) — patch-chain derivation sync-e
rakhte.

### Test
`check-attendance-payroll-phase2.js`: 93/93 (department-overlay test-er "no HOD set" description string
confirm kora holo server-side overlay state-er kotha bolche, client wording-er shathe unrelated).
`check-attendance-payroll-bridge.js`: 42/42. `check-attendance-payroll-phase3.js`: 169/169.
`check-attendance-payroll-demo-sync.js`: 30/30 (26 age-er + 4 notun patch). Full gate: 78/78 + headless
UI — 3 CONSECUTIVE clean run (440s/429s/384s).

### Commit
`6b7ac08` — `public/attendx-demo/demo-engine.js`, `scripts/check-attendance-payroll-demo-sync.js`.
Local commit, push/deploy na. D23 group ekhon DONE — porer group: **C14** (console write-hooks, 7
sub-group: shift rules → holidays → office locations → face+matching → access → policy → payroll).

User-er nijer threshold OK-er wait korchi na (user explicitly bolechen "complete koro, wait korona"), kintu kono NUMBER (faceTh, livenessMajorityThreshold, quality-gate cutoffs) ei commit-e change kora hoyni — shob EXACTLY user-er nijer 2026-12-08 decision message-er spec onujayi implement kora hoyeche. Ager pending order-e (A5 baki → D23 → C14 write-hook groups → C16 → D24 → C19→C20→C21 → A8) continue kora hocche.

## C14 group 1 — Shift Rules console write-hooks, 2026-12-08

Server-side routes (`/api/attendance/shift-rules/*`) already existed age theke (earlier
phase-e build kora) — ei group-er real kaj chhilo WI console-er demo-copy page-ta
(`apConsoleBridgeWrite.js`) oi real route-gulor shathe wire kora, same server-first +
spinner + afterWrite scoped refetch + audit convention-e (already-established pattern,
`wrapAct`/`wrapAssignLeave`/`wrapOdaGrant` theke) — notun kono server logic likhte hoyni.

6-ta write-hook add kora holo: `saveShift`, `delShift`, `saveGrp`, `delGrp`, `setAssign`,
`bulkShift` — protyekta original demo function-er exact field-reading+validation
duplicate kore (established convention, `wrapAssignLeave` already same kore), server-first
POST/DELETE pathay, tarpor confirm hole original local mutation chalay + ekta notun
`'rv'` collection (`GET /console-refresh/rv`, `apBridgeService.buildRv()` reuse kore)
diye scoped refetch kore — page-er RV kokhono optimistic local guess thake na, shob somoy
server-confirmed.

**saveShift-er embedded late-marks side-write** (shift-er "Late IN → Late mark" rule
change korle sibling policy-gulor `latePer` field-o change hote pare) — eta full existing
policy object + notun `latePer` diye `/shift-rules/policies` POST(s) hishebe, main shift
POST-er shathe ekshathe awaited, original function run howar AGE.

**`restore()` fix** (roadmap-e explicitly flagged bug): tar nijer unguarded localStorage
merge (`if(o.RV&&o.RV.length){RV=o.RV;syncRV()}`) silently real, server-bridged RV-ke
clobber korte parto SAME BROWSER-er stale demo localStorage data diye (public demo page-e
age kokhono visit korle). Fix: (1) page load-e ekbar immediate RV re-sync (boot-time
`restore()` call already clobber kore fele thakle seta undo kore, user kichu dekhar age),
(2) `restore` wrap kora holo — future protyek call (WI topbar-er "Refresh" button, cross-
tab storage event) -er por-o RV abar server theke re-sync hoy. Onno shob field (LEAVES/
POLICY/DEPTS/HOL/HOLT/COAPP/LADJ/HRUSERS/WISH/AUDIT) ei group-er scope-er baire — nijer
C14 group ashle fix hobe.

### Test
`check-attendance-payroll-console-write-bridge.js`-e 10-ta notun real click/call-driven
test (real server, real fake-Redis, real browser): shift create+edit, delShift blocked
(in-use) vs real delete, policy create, delGrp blocked (assigned) vs real delete, employee
assignment, bulk assign, ar `restore()`-er RV-clobber guard (bogus localStorage seed kore
proven discard hoy). `check-attendance-payroll-console-bridge.js`: 28/28.
`check-attendance-payroll-phase1.js`: 34/34. `check-attendance-payroll-phase2.js`: 93/93.
Full gate: 78/78 — 3 CONSECUTIVE clean run (493s/438s/410s). Ekta unrelated flake
(`check-whatsapp-gateway-v1-feed.js` — CPU-contention timing, unrelated subsystem, clean
standalone 49/49 re-run diye confirm kora holo) `flaky-tests.md`-e dismiss kora holo,
established convention onujayi.

### Commit
`d159e39` — `public/attendx-demo/apConsoleBridgeWrite.js`, `src/attendancePayrollRoutes.js`
(notun `'rv'` console-refresh collection), `scripts/check-attendance-payroll-console-write-bridge.js`,
`scripts/flaky-tests.md`. Local commit, push/deploy na. C14 group 1 (Shift Rules) DONE —
porer group: **C14 group 2** (Holidays — addHol/delHol/renHol/typHol).

## C14 group 2 — Holidays console write-hooks, 2026-12-09

Shift Rules group-er moto, server-side route (`/api/attendance/holidays`, `apHolidaysService`)
age theke chhilo — ei group-eo real kaj chhilo demo-copy page-ta (`apConsoleBridgeWrite.js`)
real route-gulor shathe wire kora, same server-first convention-e.

4-ta write-hook add kora holo: `addHol`, `delHol`, `renHol`, `typHol` — protyekta original demo
function-er exact validation duplicate kore (`addHol`-er required-fields + `isLocked(d)` +
already-exists check; `delHol`-er `isLocked(d)` check; `renHol`/`typHol`-er `!v||isLocked(d)`
check, nijer `render();return` fallback soho). `renHol`/`typHol` dutoi SHOB SOMOY name+type dutoi
field server-e pathay (ekta pathay change hocche, onnota local `HOL`/`HOLT` theke read kora) —
karon server-side `upsertHoliday` ekta genuine upsert, partial-patch support nei.

Server-side: `apBridgeService.js`-e notun `buildHolidays()` function extract kora holo
(`buildTemplatedEngineScript`-er age-er inline duplicate logic-ta reuse kore), ar notun `'hol'`
console-refresh collection add kora holo (`GET /console-refresh/hol`, same `gateView`-gated
pattern onno shob collection-er moto).

**Shift Rules group-er `restore()` fix extend kora holo** — HOL/HOLT-o ekhon RV-er moto
protected: boot-time ekbar immediate refetch + `wrapRestore()`-er por protyek future call-eo
re-sync. Baki field (LEAVES/POLICY/DEPTS/COAPP/LADJ/HRUSERS/WISH/AUDIT) ekhono scope-er baire —
nijer-nijer C14 group ashle ekta-ekta kore fix hobe.

### Test
`check-attendance-payroll-console-write-bridge.js`-e 6-ta notun real click/call-driven test:
addHol create (real server record verify), already-a-holiday client-side block (no POST sent),
renHol rename, typHol type-change, delHol real delete, ar restore()-er HOL/HOLT-clobber guard
(bogus localStorage seed kore proven discard hoy). Suite total 34/34.
`check-attendance-payroll-bridge.js`: 42/42 (apBridgeService.js refactor-er safety confirm).
Full gate: 78/78 + headless UI — 3 CONSECUTIVE clean run.

Ekta boro batch-er accumulated flaky-tests.md entry (6-ta unrelated suite, kono-ta-i
attendance-payroll-er na — Integrations/TogetherWeCan/mail-compose/poll-scheduler/dev-otp/
workflow-v2-phase4, shob CPU-contention timing artifact, standalone re-run-e shob clean)
ekshathe dismiss kora holo ei group-er shesh-e, `flaky-tests.md`-er nijer established
convention onujayi — alada commit-e (`e6edfc4`), ei group-er real code change-er shathe mix
kora hoyni.

### Commit
`2092176` — `src/attendancePayroll/apBridgeService.js`, `src/attendancePayrollRoutes.js`
(notun `'hol'` console-refresh collection), `public/attendx-demo/apConsoleBridgeWrite.js`,
`scripts/check-attendance-payroll-console-write-bridge.js`. Local commit, push/deploy na.
C14 group 2 (Holidays) DONE — porer group: **C14 group 3** (Office locations —
addSite/delSite/setSite/setRad/setUnit/pinHere).

## C14 group 3 — Office Locations console write-hooks, 2026-12-09

Server-side route (`/api/attendance/office-locations`, `officeLocationService` — id-SET
CRUD, 20m–5km radius validation) age theke chhilo — real kaj chhilo demo-copy page-ta real
route-er shathe wire kora.

Problem: demo-er SITES array positionally indexed (`setSite(i,...)`, `delSite(i)` — array
index, kono real id na), kintu real server record-er nijer `id` ache. Fix:
`apBridgeService.buildSites()`-e ekta `id` field add kora holo (n/lat/lng/r-er pashe, demo-er
kono function-e never read hoy) — eita diye array index-ke real server id-te map kora gelo.

5-ta write-hook add kora holo: `setSite`, `setRad`, `addSite`, `delSite`, `pinHere`.
`setRad`-er nijer 20m–5km bound-check duplicate kora holo (established convention).
`pinHere`-er jonno EKTA deliberate deviation: original function nijei geolocation call
kore — oi function-ke abar call korle DUBAR GPS read hoye jeto (jitter mismatch risk server-
saved value ar locally-rendered value-er majhe), tai wrap-ta nijei ekbar position pore,
server-first submit kore, tarpor original function-er success-callback-er IDENTICAL local
mutation directly kore (never origPinHere abar call kora). `setUnit` (m/km display toggle)
deliberately unwrapped thakche — eita pure client preference, server-e kono matching field-i
nei.

**`restore()` fix SITES-eo extend kora holo** (RV/HOL-er moto same pattern).

### Test
`check-attendance-payroll-console-write-bridge.js`-e 7-ta notun real test: setSite rename,
setRad valid save, setRad out-of-range blocked (no POST), addSite create, pinHere (stubbed
geolocation), delSite real delete, restore()-er SITES-clobber guard. Suite total 41/41.
Full gate: 78/78 — 3 CONSECUTIVE clean run. Kichu unrelated flake (`check-whatsapp-poll-
scheduler.js`, `check-subh-panel-ui.js`, `check-integrations-ui.js` ×2, `check-whatsapp-
engine.js`) — shob-i CPU-contention, pre-existing unrelated subsystem (TogetherWeCan/Letter
settings/poll scheduler), standalone re-run-e clean, `flaky-tests.md`-e dismiss kora holo
(user-directed 15-min cap, kono unrelated code fix kora hoyni).

**Preview URL** (localhost:3000, WI login-er por): `/api/attendance/console-preview` — C21
(WI menu mount) ekhono baki, roadmap onujayi.

**Ekhon asol server-e ki save hoy (cumulative, C14 group 1-3 + age-er round):** `act`
(leave/WFH decide), `coAct` (comp-off decide), `assignLeave` (leave credit), `odrApprove`/
`odrReject` (outdoor request decide), `odaGrant`/`odaRevoke` (outdoor access),
`saveShift`/`delShift`/`saveGrp`/`delGrp`/`setAssign`/`bulkShift` (Shift Rules),
`addHol`/`delHol`/`renHol`/`typHol` (Holidays), `setSite`/`setRad`/`addSite`/`delSite`/
`pinHere` (Office Locations) — shob real. `odrNotify` (client-only wa.me link), `setUnit`
(client-only display) — by design server-e kichu save hoy na. `cancelReq`/`resubmit`/
`photoM` — console-er NAV_C theke reachable-i na (employee-side only), unwired thakche.
Baki shob (Face+Matching/Access/Policy/Payroll) ekhono demo-local.

### Commit
`0a9d94d` — `src/attendancePayroll/apBridgeService.js`, `src/attendancePayrollRoutes.js`
(notun `'sites'` console-refresh collection), `public/attendx-demo/apConsoleBridgeWrite.js`,
`scripts/check-attendance-payroll-console-write-bridge.js`. Local commit, push/deploy na.
C14 group 3 (Office Locations) DONE — porer group: **C14 group 4** (Face + Matching
settings — fregSave/faceDel + faceTh/livenessMode/spoofMode).

## C14 group 4 — Face + Matching settings console write-hooks, 2026-12-09

Investigation-e ekta genuine pre-existing bug pawa gelo: demo-r Matching-settings
dropdown `faceLive` field-er value `'auto'`/`'blink'` dicchilo, kintu real server
(`policyService.js`)-er `livenessMode` enum shudhu `'ai'`/`'ai_strict'` accept kore —
mane bridged real policy value kokhono dropdown-er kono option-er shathe match hoy
na. Fix kora holo source-e-i: `demo-engine.js`-er `faceLive` canonical value ekhon
shob jaygay `'ai'`/`'ai_strict'` (dropdown options, KPI tile, `restore()`-er legacy-
value migration, dutoi bridge service-er POLICY templating regex). ROADMAP onujayi
notun `spoofMode` control-o add kora holo (shudhu `shadow`/`enforce`, "Off" kokhono
na), `policyService.spoofMode`-er shathe backed.

`POST /policy/matching`-e optional `spoofMode` field add kora holo (strict validate),
kintu already-shipped real WI "Matching settings" Save button
(`public/js/attendance-payroll.js`, shudhu `{faceThreshold, livenessMode}` pathay)
byte-for-byte unaffected thakar jonno field-ta fully optional rakha holo. `GET` route-o
`spoofMode` return kore ekhon.

`apConsoleBridgeWrite.js`-e `wrapSetPol()` — demo-r EKTA generic `setPol(k,v,t)`
function (Matching settings AR Policy page dutoi eta share kore) — eita round-e shudhu
`faceTh`/`faceLive`/`spoofMode` intercept kore, baki shob key ekhono original (demo-
local) function-e fall through kore (C14 group 6-e wire hobe). Prottek onchange-e full
current triple abar pathano hoy (server-er own all-3-required validation respect kore,
kono route change na kore).

`fregSave`/`faceDel` (face registration) — `fregSave` real `POST /faces`-e submit kore
(real route-ta AP_LOCAL_STORE=1 structural-safety gate-e ache, "ask before enabling
against real employee data" — eita touch kora hoyni, as-is thakche). `faceDel`
deliberately original function call korena — original function-ta shudhu modal open
kore, actual delete inline onclick string-e (`delete FACES[...]`)-e hoy, kono separate
named function nei wrap korar jonno. Tai ekta equivalent modal নিজেই banano holo,
real server-first `DELETE /faces/:empCode` (no AP_LOCAL_STORE gate) diye.

`refreshMatchingPolicy()` — `restore()`-er own unguarded localStorage merge-er por
`POLICY.faceTh/faceLive/spoofMode` re-sync kore (RV/HOL/SITES-er moto same clobber-
guard pattern).

### Test
`check-attendance-payroll-demo-sync.js`-e 4-ta notun patch (POLICY literal, restore()
migration, KPI tile, Matching-settings card) — byte-for-byte verified. `check-
attendance-payroll-phase3.js`-e spoofMode route validation + backward-compat test (2-
field-only caller still works). `check-attendance-payroll-console-write-bridge.js`-e:
fregSave real AP_LOCAL_STORE gate-e blocked hocche (no local mutation) eita proven,
faceDel real click diye real DELETE-e genuinely delete korche eita proven, setPol-er
3-ta field + restore-guard. Suite total 48/48. Full gate: 78/78 — **3 CONSECUTIVE
clean run** (418s/381s/410s).

**Preview URL** (localhost:3000, WI login-er por): `/api/attendance/console-preview` —
C21 (WI menu mount) ekhono baki, roadmap onujayi.

**Ekhon asol server-e ki save hoy (cumulative, C14 group 1-4 + age-er round):**

| Function | Real server save? |
|---|---|
| `act` (leave/WFH approve/reject/forward) | ✅ real |
| `coAct` (comp-off decide) | ✅ real |
| `assignLeave` (leave credit) | ✅ real |
| `odrApprove`/`odrReject` (outdoor request decide) | ✅ real |
| `odaGrant`/`odaRevoke` (outdoor access) | ✅ real |
| `saveShift`/`delShift`/`saveGrp`/`delGrp`/`setAssign`/`bulkShift` (Shift Rules) | ✅ real |
| `addHol`/`delHol`/`renHol`/`typHol` (Holidays) | ✅ real |
| `setSite`/`setRad`/`addSite`/`delSite`/`pinHere` (Office Locations) | ✅ real |
| `fregSave` (face registration) | ✅ real route wired, but currently BLOCKED by the AP_LOCAL_STORE structural-safety gate (production data not yet enabled — by design) |
| `faceDel` (remove face registration) | ✅ real |
| `setPol('faceTh'/'faceLive'/'spoofMode')` (Matching settings) | ✅ real |
| `odrNotify` (wa.me deep-link) | ⛔ client-only by design, no server field exists |
| `setUnit` (m/km display toggle) | ⛔ client-only by design, no server field exists |
| `setPol` — every OTHER key (wfhCap/plAnnual/pfCeiling/pfRate/esicLimit/esicEE/esicER/otMult/hrWa/cutoff/geoRadius/mpLop) | ❌ still demo-local, C14 group 6 |
| `cancelReq`/`resubmit`/`photoM` | ⛔ not reachable from console's NAV_C at all (employee-side only) |
| Access (addHr/setHrRole/toggleHr) | ❌ still demo-local, C14 group 5 |
| Payroll (doStep run/lock + exports) | ❌ still demo-local, C14 group 7 |

### Commit
`76133f7` — `demo-engine.js`, `check-attendance-payroll-demo-sync.js`, both bridge
services (POLICY regex), `attendancePayrollRoutes.js`, `apConsoleBridgeWrite.js`
(faceTh/faceLive/spoofMode write-hook). `ebfa9c4` — `apConsoleBridgeWrite.js`,
`check-attendance-payroll-console-write-bridge.js` (fregSave/faceDel write-hooks).
Local commits, push/deploy na. C14 group 4 (Face + Matching settings) DONE.

Mid-group, tumi 3-ta notun standing rule dao (ROADMAP.md-e likhe commit kora holo,
alada docs commit-e): **C19/C20 pakka niyom** (`85c449b`) — A&P section-er text size/
font/color/button/input/card/table/chip/spacing/desktop width WI-r baki section-er
EXACT shathe match hote hobe, demo-r nijer style/value kokhono na; C20-e screenshot
compare-e kono property na mile FAIL. **C15 REAL DATA ONLY** (`bef6842`) — console/
AttendX-e kono demo/sample data (ALC10xx, Priyanka Das etc.) production-e kokhono
dekhabe na, asol data na thakle demo diye fill na kore faka state dekhabe; local dev
store-er leftover demo/test record age backup + list + explicit OK chara delete na.
**Go-live checklist** (`d1c0605`) — C21 mount-er age transactional data (punches/
leave/outdoor/comp-off/face/device/calibration) faka thakbe, config data (shift rules/
holiday/policy/section access) thakbe, notun `scripts/ap-reset-transactional.js` (local
dev store only, backup-first, dry-run default) + console-e notun "Setup status" card.

Porer: **C15 REAL DATA ONLY audit** (user-er own scheduling decision — group 4 shesh
hoyeche, ei audit-ta EKHON shuru kora hobe, C14 group 5 shuru korar AGE, jate demo-seed
leakage ekbar-i catch kora jay baki shob group-er age baar baar recheck na kore).

## C19 — Full style-parity audit (gap list + first 3 fixes), 2026-12-13 (Agent 2/UI worktree)

Age-r round-e (`eab32e8`, prev commit `588b4e5`) shudhu 3-ta hardcoded/undefined-fallback
hex color fix kora hoyechilo (Flagged Punches tags + WFH cap note) — tumi explicitly bolecho
eta C19-r REAL scope na, "shudhu color na, font/button/input/card/spacing/desktop-width
shob-i WI-r baki section-er EXACT match hote hobe" (ROADMAP-er nijer PAKKA NIYOM). Tai ei
round-e shob 17-ta HUB_TILES section code-e porjonto porhe + real headless-Playwright
screenshot/computed-style diye Employee Data (`directoryView`)-ke reference dhore, ekta
PURO gap list baniye tারপর fix kora shuru holo.

### Gap list (Employee Data-r real `.wf-emp-list li`/`.kpi-card` (workforce.js's `kpiCard()`)
onujayi, computed-style diye verify kora — eyeball na)

| # | Finding | Konta affected | Severity |
|---|---|---|---|
| 1 | `button.plain`/`a.plain` (Edit/Approve/Reject/Notify/Revoke/Run/Refresh now) — `.plain`-er kono base CSS rule-i WI panel theke reachable chhilo na (shudhu `.wf-auto-actions button.plain`-er ekta narrow scoped override, ar attendx.css-er `.plain` — oigulo onno page, workforce.html load-i kore na). Real browser-e render hochhilo **raw native OS button** (grey, 2px outset bevel, system/serif font, `appearance:auto`) — WI-r nijer styled chip/button system-er pashe hঠাৎ bemanan. | apHods ("Refresh now"), apLocations ("Edit"/Map link), apLeaveAssign (comp-off Approve/Reject), apShifts (Edit shift/Edit policy), apLeave/apWfh (Approve/Reject), apOutdoor (Approve/Reject/Notify/Revoke), apPayroll (approve tier/Run step) — **7 section** | 🔴 Highest — most visible, most sections |
| 2 | `.ap-row` (list row container) — flat/flush list, shudhu ekta bottom-border separator, kono background/radius/shadow/spacing nei. Real WI-r prottek list row (`.wf-emp-list li`, Employee Data) nijer-i ekta floating rounded card — white surface, 1px border, `border-radius:20px` (`--wi-r-card`), soft shadow (`--wi-sh-card`), proti row-er majhe 9px gap. | apHods, apOverview, apLeave/apWfh, apOutdoor, apReports (day rows), apAudit, apSalary, apPayroll — **9 section** (`.ap-row` ekই class, ekbar fix-e shob jaygay fix) | 🔴 Highest — most visible, most sections |
| 3 | apOverview-er KPI tile (`kpiTileHtml()`) — bare `<div class="kpi-card">`, kono `.kpi-icon` nei. Real WI-r prottek kpi-card (Dashboard, Movement, Health Insurance — `workforce.js`-er `kpiCard()`) ekta `<button class="kpi-card tone-*">` jar nijer ekta round icon-circle (`.kpi-icon`, 34px) + body thake. Icon chhara card-ta onno rokom, ekta dhokano component-er moto lagche. | apOverview (7 status tile: Present/Half Day/Absent/Single punch/Weekly off/Holiday/Unassigned) | 🟠 Medium — 1 section, kintu khub visible (page-er top-e) |
| 4 | apReports-er `.ap-emp-chip-more`/`.ap-emp-chip-clear` (`<a>` tag) — `text-decoration`/`font-family` set kora chhilo na, default anchor underline thakar kotha. | apReports | 🟡 Low — micro, kintu easy fix |
| 5 | `.ap-section-title` (bare text sub-heading, e.g. "Data issues (Employee Data)") — WI-r real sub-section pattern (`.wf-field-section h4` — color:accent, weight 700, nijer-i ekta shadowed card-e thake) theke color (plain text vs accent) ar weight (800 vs 700) alada, ar `.ap-section-title` kono card-e wrap kora na (floating bare text). | apHods, apShifts, apOutdoor | 🟡 Low — open, NOT fixed ei round-e (card-wrap kora mane onek jaygay markup restructure, design call lagbe — eta flag kore rakha holo) |
| 6 | `.ap-req-table` (apReports-er request table) — pure note, GAP na: WI-r baki kono section-e EKTA REAL `<table>` component-i nei (grep kore confirm kora holo) — tai "parity"-r kono reference-i nei. Nijer font-size/color shob real `--wi-*` token diye already consistent. | apReports | ⚪ Not a gap — reference-i nei |
| — | Desktop centered max-width (`.wf-shell{max-width:1120px;margin:0 auto}`) ar font-family (`.wf-shell, .wf-shell *{font-family:var(--wi-font)}`) — DUTO-i already global, shob 17-ta AP view `.wf-shell`-er bhitore-i render hoy (notun kono ALADA container/max-width/font-family set kore na), tai eita AGE THEKEI match kora — sanity-check kora holo, kono fix lagbe na. | sob section | ⚪ Not a gap |
| — | Hub (`attendancePayrollView`) — nijer `wf-hub-tile`/`wf-dash-section-label`/`wf-page-head` shob real shared WI class, hub screenshot-e dekha gelo already WI-r baki hub-style-r shathe identical. Input/select (`wf-rem-field`), chip (`wf-site-alias-chip`) — shob jaygay already reused, nijer kono custom style invent kora hoyni. | sob section | ⚪ Not a gap |

### Fix 1 — `.ap-row` real card look (`public/css/attendance-payroll.css`)
Background/border/`border-radius:var(--wi-r-card,20px)`/`box-shadow:var(--wi-sh-card,...)`/
`margin-bottom:9px` add kora holo, bottom-border separator sorano holo — exact shei token-i
je `.wf-emp-list li` use kore. Ekta CSS rule change-e 9-ta section-er ap-row-i fix hoye
gelo. Before/after computed-style diye verify: `padding/borderRadius/boxShadow/marginBottom`
ekhon `#employeeList li`-r shathe byte-for-byte identical.

### Fix 2 — `.plain` button real style (`public/css/attendance-payroll.css`)
`background:none;border:none;font:inherit;color:var(--wi-primary)` (real WI-r established
"bare text action" convention, e.g. `.wf-action-needed-openchat`) — scoped
`section[id^="ap"] .plain` diye (handover rule 4 onujayi, kono global `.plain` na, attendx.css/
mail-er nijer `.plain`-ke na chhuye). Reject/danger action-ta (`data-ap-decision="Rejected"`,
already-existing markup attribute, notun kichu add kora hoyni) `--wi-red-700` diye color kora
holo, Flagged Punches-er nijer danger-tag convention-i reuse kore. Before: computed style-e
`border:"2px outset rgb(0,0,0)"`, `appearance:"auto"`, system font. After: `border:"0px
none"`, `color:"rgb(76,85,232)"` (=`#4C55E8`=`--wi-primary`), `font-weight:"700"`.

### Fix 3 — apOverview KPI tile icon (`public/js/attendance-payroll.js`'s `kpiTileHtml()`)
Bare `<div>` theke `<button disabled class="kpi-card tone-*">` — real `kpiCard()`-er shape
(icon + body, `clickable:false`-er shomoy jemon `disabled` pay, same convention — eita Avg.
Per Month-er moto onno real-value-wala-kintu-non-clickable tile-er shathe same treatment,
notun kono interaction add kora hoyni). Protita status-er nijer `tone-*` (active/notice/
inactive/probation/accent — shob GLOBAL, already-defined WI token, notun kono color invent
kora hoyni) ar ekta simple feather-style SVG icon (checkmark/clock/x/minus/calendar/star/
question-mark). Before: `.kpi-icon` DOM-e nei-i. After: real `.kpi-icon` (34px circle,
`border-radius:50%`) ekhon ache, Health Insurance-er nijer `.kpi-icon`-er shathe shape
identical.

### Fix 4 (micro) — apReports chip-link decoration (`public/css/attendance-payroll.css`)
`.ap-emp-chip-more`/`.ap-emp-chip-clear`-e `text-decoration:none;font-family:inherit;` add.

### Test
`scripts/check-attendance-payroll-section-sweep.js` (sob 17 view-e click kore, notun kono
JS error/off-screen-sheet/broken-tile check kore) — PASS, kono notun error na, dead-button
candidate-gulo (apHolidays "+ Add", apFaces 3-ta device button, apPayroll 3-ta export link)
sob PRE-EXISTING (behavior gap, style na, ei round-e touch kora hoyni). Full gate
(`node scripts/run-pre-push-checks.js`): **84 of 85 suite OK** — shudhu
`check-subh-panel-ui.js` fail (pdf.js canvas-render timeout, confirmed worktree-environment-
specific — main checkout-e identical code clean pass kore, flagged back to main session,
`scripts/flaky-tests.md`-e logged, eita C19/A&P-er sathe kono shomporko nei). Shob
attendance-payroll-* suite (phase1-6, bridge, console-bridge, demo-sync, hods, sql-client,
sface-verify, section-sweep, home-ui, reports-ui, comp-off-ui, odr-notify-ui, console-write-
bridge, salary-preview-ui, bulk-face-ui, registration-multi-face-ui, camera-security-ui) OK.

### Commit 1
`8dccec7` — `public/css/attendance-payroll.css`, `public/js/attendance-payroll.js`,
`docs/attendance-payroll/PROGRESS_REPORT.md`, `scripts/flaky-tests.md`. Local commit,
push/deploy na.

### Follow-up sweep — ar 4-ta section real screenshot diye verify (apLocations, apLeave,
apSalary, apPayroll)

Fix 1/2 commit korar por, ar ektu thoroughly check kora holo — ekta extended Playwright
mock diye 4-ta আরো section-er real screenshot (apLocations, apLeave, apSalary, apPayroll)
nilam, Fix 1/2 shotti-i kaj korche ki na sob jaygay chokhe dekhe confirm korar jonno:
- apLocations — "Map"/"Edit"/"+ Add" shob ekhon clean blue text-link, chip row-gulo proper
  floating card.
- apLeave — "Approve" blue, "Reject" red, row floating card — exact predicted fix.
- apSalary — form fields (Select/Gross salary/Effective from/Reason)/Save button already
  fine (wf-rem-field/real pill button reuse), kono notun gap nei.

**Fix 5 (notun, ei sweep-e dhora porlo) — Payroll Run-er 4-ta export link
(`public/css/attendance-payroll.css`)**: `#apPayrollView`-er "Bank Advice"/"Salary
Register"/"PF ECR"/"ESIC" (`workforce.html`) shob `<a class="wf-ai-action-btn outline">`
— eita WHOLE APP-e EKMATRO jaygay jekhane `.wf-ai-action-btn` ekta `<a>`-te boshano (baki
shob jaygay `<button>`), tai shared `.wf-ai-action-btn` (workforce.css)-er kono
`text-decoration:none` set kora chhilo na — eijonno ei 4-ta pill button-er niche ekta stray
underline dekha jachhilo. `#apPayrollView a.wf-ai-action-btn { text-decoration:none }` add
kora holo, shared global `.wf-ai-action-btn` selector-ke na chhuye (eijaygar-i scoped fix).
Before/after screenshot-e confirm: underline gone.

Gap #5-er original item (`.ap-section-title` card-wrap, apPayroll-er "Steps"/"Employee
payroll"/"Exceptions"/"Variance vs previous cycle" shei bare heading-i — eita screenshot-e
abar confirm holo) — EKHONO deliberately open, design decision lagbe (bare text
sub-heading-ke ekta real `.wf-field-section`-style card-e wrap kora kina), porer round-e.

### Test (follow-up)
`scripts/check-attendance-payroll-section-sweep.js` — PASS abar, dead-button list IDENTICAL
pre-existing (notun kichu add hoyni). Full gate: **84 of 85 OK abar** (shudhu
`check-subh-panel-ui.js`, same known worktree-environment exclusion, baar baar identical
failure — real regression na).

### Commit 2
`e5d69e6` — `public/css/attendance-payroll.css` (ekta notun scoped rule) +
`docs/attendance-payroll/PROGRESS_REPORT.md` (ei entry). Local commit, push/deploy na.

### Gap #5 fix — `.ap-section-title` card-wrap, EXACT match (not left cosmetic)

Age-r round-e Gap #5-ke "open, design decision lagbe" rekhe deya hoyechilo. Decision
elo: **EXACT-match bar-e jete hobe**, "cosmetic gap rekhe dawa" option explicitly
reject kora holo. Tai `.ap-section-title`-ke WI-r real `.wf-field-section h4`
pattern-er shathe 1:1 match kora holo:

- `public/css/attendance-payroll.css`: `.ap-section-title`-er font-size `0.8rem→0.82rem`,
  font-weight `800→700`, color `var(--wi-text)→var(--wi-primary-700,#3138B8)`, margin
  `18px 4px 6px→0 0 6px` (`.wf-field-section h4`-r computed style-er shathe byte-for-byte
  match). Notun `.ap-field-section{margin:0}` + `.ap-field-section + .ap-field-section
  {margin-top:14px}` helper add kora holo — consecutive wrapped card-gulor majhe consistent
  gap rakhar jonno (AP-r container-gulo `.wf-view-flow`-er gap-system use kore na, tai eita
  lagbe).
- `public/js/attendance-payroll.js`: 3-ta JS-generated call-site (apHods "Data issues
  (Employee Data)"/"Legacy manual overlay data", apReports-er `apReqRepGroupsHtml()` per-
  type group heading) — heading + nijer content ekshathe `<div class="wf-field-section
  ap-field-section"><h4 class="ap-section-title">...</h4>...</div>`-e wrap kora holo.
- `src/views/workforce.html`: baki **28-ta static** `.ap-section-title` usage (prothome
  mone hoyechilo 3-tai shob, kintu `workforce.html`-o grep kore dekha gelo onek beshi —
  original gap-list-e eita miss hoyechilo, ei round-e thik kora holo) — shob same pattern-e
  wrap: apOverview (1 — "Today, by employee"), apOutdoor (3), apShifts (4, nested "Roster
  (Sun → Sat)" heading-shoho policy-sheet-er bhitore), apFaces (5), apLeaveAssign (4),
  apSalary (3), apPayroll (5 — "Exports" card-e tar 4-ta `<a class="wf-ai-action-btn
  outline">` export link-shoho), apReports (3 — "Request Report"-er card sudhu heading +
  filter-grid + emp-chips + count/export-row porjonto wrap kora hoyeche, `#apReqRepGroups`
  deliberately bAIRE rakha hoyeche, karon tar bhitorer protita group already nijer alada
  `.wf-field-section` card — double-nested-card look এড়ানোর jonno).

Before: bare floating text, kono card nei, color plain text (`--wi-text`), weight 800.
After: real shadowed card (`border-radius:20px`, `box-shadow`, white surface) — heading
`<h4>` accent-color (`--wi-primary-700`), weight 700 — computed-style dump diye verify:
`fontSize:"13.12px"` (=0.82rem), `fontWeight:"700"`, `color:"rgb(49, 56, 184)"` (=`#3138B8`)
— `.wf-field-section h4`-r shathe exact match.

### 11-section real screenshot sweep (baki chhilo, ei round-e complete)

Age-r round-e 11-ta section (apWfh, apOutdoor, apShifts, apLeaveAssign, apHolidays,
apFaces, apPolicy, apReports, apOrg, apAudit, apSectionAccess) shudhu code-read diye
confirm kora hoyechilo, real screenshot baki chhilo — ei round-e shob-koটার real
Playwright screenshot nেoya holo (extended mock routes diye — shift-rules/leave-ledger/
leave-balances/comp-off/faces/flagged-punches/holidays/audit-groups/audit/section-access).
Result: **kono notun gap paoya jayni**. apPolicy ar apOrg ekhono "page being built in a
later phase" placeholder (genuinely kichu style korar nei). Baki shob section-i expected
card/row/chip/button pattern-e render korche, console-e kono notun JS error nei (pageerror/
console.error capture add kora hoyechilo script-e — ekta unrelated 404 resource chhara r
kichu dhora porini).

### Test (Gap #5 + 11-section sweep)
`scripts/check-attendance-payroll-section-sweep.js` — PASS, dead-button candidate list
IDENTICAL pre-existing (apHolidays "+ Add", apFaces 3 device button, apPayroll 3 export
link) — notun kono regression na. Full gate (`node scripts/run-pre-push-checks.js`):
**84 of 85 OK** — shudhu `check-subh-panel-ui.js` (identical worktree-environment pdf.js
timeout signature, `scripts/check-subh-panel-ui.js:481`, agei `scripts/flaky-tests.md`-e
logged, main checkout-e clean pass kore — real regression na).

### Commit 3
`368c54b` — `.ap-section-title` card-wrap (CSS + JS + workforce.html) + ei PROGRESS_REPORT
entry. Local commit, push/deploy na.

### Baki ja ache
C19 full style-parity audit-er shob identified gap ekhon fix kora hoyeche ebong shob
17-ta HUB_TILES view real screenshot diye verify kora hoyeche. Group-end requirement
(full gate 3 consecutive clean run) চলছে — final comprehensive report porer e পাঠানো
hobe.

## C20 — demo-copy console WI style-parity + Payroll Run Phase-2 guard, 2026-12-14 (Agent 2/UI worktree)

**Pivot (Subhodeep's ruling, verbatim-equivalent, relayed 2026-12-14):** C19-r shob 4-ta
commit (`8dccec7`, `e5d69e6`, `368c54b`, `b286416`) **OLD hand-built console**-e
(`src/views/workforce.html`'s `#attendancePayrollView` + `public/js/attendance-payroll.js`
+ `public/css/attendance-payroll.css`) chhilo — eta REAL target na, tai oigulo **merge
hobe na**, branch/worktree as-is thakbe, kono aro kaj hobe na oigulor upor (ghotona-kromee
bhenge na gele). Real production target holo onno, age-theke-thaka ekta "demo-copy" console
(`src/views/attendance-payroll-console.html`, route `/api/attendance/console-preview`) —
eta literally shei EI employee-facing AttendX demo (`public/attendx-demo/demo-engine.js`)
server-side templated (`src/attendancePayroll/apConsoleBridgeService.js`, `APP='console'`
flip + real/permission-scoped data), `public/attendx-demo/demo.css` + real HR write-hooks
(`console-bridge-write.js`) shoho. Ei round-e **shei console-e notun kore gap-audit + fix**.

### Architecture (demo-copy vs hand-built — keno fresh audit lagbe)
`demo.css`-r nijer `body.wi{...}` block (line 182-414) **already** ekta boro "WORKFORCE
INTELLIGENCE design system" copy kore enegeche (verbatim, byte-diffed against
`public/css/wi-theme.css`'r nijer `.wf-hub-tile` rule-shoho) — `.card`/`.btn`/`.inp`/`.kpi`/
`.wf-hub-tile`/`.wf-panel`/`.toast`/`.seg` shob already real `--wi-*` token diye re-styled.
Mane C19-r gap-list-er class name (`.plain`, `.ap-row`, `.ap-section-title`) **ei console-e
EXIST-i kore na** — shei naam-gula hand-built console-er nijer invented class, demo-engine.js
kokhono use kore na. Tai C19-r gap-list 1:1 "port" kora jayeni — **fresh audit lagse real
rendered markup/class dhore**, jemon directive-e bola hoyechilo.

### Audit method
Throwaway Playwright harness (scratchpad, kono tracked file na) — static server real
`src/views/attendance-payroll-console.html` (unmodified) + real `demo-engine.js`
(`APP='ess'` → `'console'` templated in-memory, shei EKTA line, server-side `apBridgeService`-
er nijer convention mirror kore) + real `demo.css` serve kore, `window.go(viewId)` diye
hub + 15 NAV_C sub-view (hods/shifts/payroll/reports/hrdash/org/holidays/flaggedPunches/
sectionaccess/blueprint/faces/policy/access/deviceMgmt/leaveassign) full-page screenshot.
Shathe ekta `compare.html` (2 `<iframe>` side-by-side: left = real `public/workforce.html`
(mocked `/api/**`), right = console) — ekই screenshot-e real WI shell pashে rakha holo,
narration na.

### Gap list (real, screenshot + CSS-source cross-check diye confirm kora — guess na)

| # | Finding | Root cause | Severity |
|---|---|---|---|
| 1 | Semantic status-color tokens (`--ok`/`--okl`/`--bad`/`--badl`/`--warn`/`--warnl`/`--info`/`--infol`/`--pur`/`--purl`/`--grey`/`--greyl`/`--cy`/`--cyl`) — `demo.css`'r `body.wi` block `--ink`/`--line`/`--muted`/`--accent`/`--shadow` ইত্যাদি redefine kore, kintu ei semantic tokens **kokhono** `--wi-*`-e remap hoy na. `.c.ok`/`.c.warn`/`.c.bad` (status chip — "Approved"/"Pending"/"Not registered"/"Late mark"/"Grace") shob জায়গায় demo-র nijer muted/brick palette-e render hochhilo, WI-r real vivid indigo/red/yellow/purple palette na. 19-ta NAV_C view-er majhe প্রায় প্রতিটায় কোনো না কোনো chip ache, tai systemic. | `public/attendx-demo/demo.css` line 1-6 (`:root`) | 🔴 Highest — systemic, shob section-e |
| 2 | `.oc.self{border:2px solid var(--gold)}` (Organisation view-er HOD highlight box) — `--gold:#c9a227` (brownish amber) kono WI token-e map hoy na, screenshot-e clearly gold border, WI-r real indigo `--wi-primary` na. | `public/attendx-demo/demo.css` `.oc.self` rule | 🟠 Medium — 1 view (Organisation), kintu khub visible |
| — | Desktop centered max-width (`.main`/`.wf-shell` 1120px) — ALREADY match kore (`.main` computed width 1120px @ 1600px viewport, real `.wf-shell`-o 1120px — direct measure kore confirm) — C19-er "desktop width" finding ei console-e apply kore na. | — | ⚪ Not a gap here |
| — | `.btn`/`.inp`/`.card`/`.kpi .v` tone text/`.toast`/`.seg` — shob already real `--wi-*` token direct reference kore (`var(--wi-red-700)` ityadi, `--bad`/`--warn` indirection *bypass* kore) — KPI number text (jemon "Late today") already shothik, amar prothom chokh-e mone hoyechilo gap kintu CSS source check-e confirm holo already-correct. | — | ⚪ False alarm, ruled out by source check |

### Fix — `public/attendx-demo/console-wi-theme.css` (notun file)
`demo.css` **kokhono edit kora hoyni** (byte-matched, `check-attendance-payroll-demo-sync.js`
protect kore) — instead notun scoped override file, `attendance-payroll-console.html`-e
`demo.css`-r thik pore ekta notun `<link>` (`/attendx-demo/console-wi-theme.css?v=1`, plain
static serve — `server.js`'s generic `express.static(public/)` mount, kono notun route lagini).
Fix: `body.wi{--ok:var(--wi-green);--okl:var(--wi-green-50);--bad:var(--wi-red-700);
--badl:var(--wi-red-50);--warn:var(--wi-yellow-700);--warnl:var(--wi-yellow-50);
--info:var(--wi-primary-700);--infol:var(--wi-primary-50);--pur:var(--wi-purple);
--purl:var(--wi-purple-50);--cy:var(--wi-cyan-700);--cyl:var(--wi-cyan-50);
--grey:var(--wi-faint);--greyl:var(--wi-border);--gold:var(--wi-primary)}` — ekbar-e
custom-property source override, shob consumer (`.c.*`, `.oc.self`, jekono onno jaygay
`var(--bad)` etc use kore) ekই patch-e cascade hoy, kono selector-by-selector hunt lagini,
layout/spacing kichu change hoyni (pure color swap). Before/after screenshot: Organisation
view-er HOD box border gold → real indigo (`#4C55E8`) — dramatically visible, confirmed.

### Test (gap fixes)
Playwright harness diye before/after dual-run — `--ok`/`--gold` computed value check
(`getComputedStyle(document.body).getPropertyValue('--gold')` → `#4C55E8`, age `#c9a227`
chhilo) + visual screenshot. `scripts/check-attendance-payroll-demo-sync.js` — PASS
(`demo.css`/`demo-engine.js` kono byte touch hoyni). `scripts/check-attendance-payroll-
console-bridge.js` — PASS (`/console-preview` route still real file sendFile kore, filename
change hoyni).

### Payroll Run Phase 2 guard (demo-local fake-save risk)
`apConsoleBridgeService.js`'s nijer header comment + `check-attendance-payroll-console-
write-bridge.js`'s real seeded write-hook test confirm kore: Leave/WFH/Comp-off/Outdoor/
Office-locations/Faces/Section-access-er real write-bridge ache ei console-e (Round 27+),
kintu **Payroll Run (`V.payroll`, 8-step wizard)-er kono real write-bridge nei** — Save/Run
click korle `S.payDone`/`S.locked` flip hoy, `toast()` fire hoy, CSV export hoy (shob client-
side demo-state), kintu kichu-i persist hoy na — silent-data-loss-er moto risk, jemon
Subhodeep flag korechilen.

**Salary Master — EXIST KORE NA ei console-e** (important correction): `grep -in "salary"
demo-engine.js` — shob hit CSV column label (`V.payroll`'s export function) othoba policy
descriptive text ("Salary structure: Basic 50% + Flexi 50%", `V.policy`), kono distinct
nav entry/view na (NAV_C-er 19-ta entry-r modhye "salary" bole kichu nei). "Salary Master"
ache, kintu shudhu **OLD hand-built console-e** (`public/js/attendance-payroll.js`'s `apSalary`
view, Round 25 table onujayi already write-hooked) — shei ekta alada, out-of-scope surface.

**Guard mechanism** (hide entirely from nav, placeholder na — simpler, lower-risk):
`public/attendx-demo/console-phase2-guard.js` (notun file, `<script>` tag diye
`console-engine.js`'r `onload`-er por load, `console-bridge-write.js`-r AGE, same ordering
convention) —
1. `canSee` override (`var orig=canSee;canSee=function(id){if(id==='payroll')return false;
   return orig(id)}`) — `canSee` ekta top-level `function` declaration (na `const`/`let`),
   tai `window.canSee` hishebe reachable/reassignable, confirmed via
   `check-attendance-payroll-console-write-bridge.js`'s nijer scoping-rule comment
   ("`act` IS a window property... EMPS/LEAVES ... are NOT").
2. **Side-effect fix** (na korle regression hoto): `NAV_C`-er `payroll` entry-i shudhu
   `g:'Payroll & Reports'` group-label carry kore, `reports`/`org`/`audit` oi label
   inherit kore shudhu `payroll`-r POR ashe bole — `payroll` hide korle label-i shei 3-ta
   view theke silently chole jeto. Fix: `g` field `payroll` theke `reports`-e move kora
   (NAV_C array mutate, `const` hoileo mutable).
3. `render()` abar call kora (guard-er por) — `demo-engine.js`'r nijer script-er SHESH line
   `render();` already ekbar call kore (script load-er shomoy, synchronous) — guard script
   TOR POR e load hoy (`onload` chain-e), tai first paint-e Payroll Run tile ekbar
   (sub-millisecond) dekha jete pare, guard-er nijer `render()` call-i সেটা thik kore.
4. `canSee`-r safety-net (`renderWI()`'r nijer line: `if(ok&&S.view!=='hub'&&!(NAV_C.some(
   ...)&&canSee(S.view)))S.view='hub'`) automatic `V.payroll()` call hote dey na — tai
   alada placeholder view likhte হয়নি, "hide entirely" option-i সহজ।

**Verification (screenshot):** Hub view-e "PAYROLL & REPORTS" group-er nicher 3-ta
(Reports/Organisation/Audit Trail) ache, **Payroll Run tile nei** — group label thik
thakche. `window.go('payroll')` call করলে o hub-ei fall back kore (wizard kokhono render hoy
na).

**Side-effect (noted, accepted — guessed wrong earlier, verified now):** "Payroll only"
permission role-er `PERM_VIEWS`-e `['hrdash','payroll','reports','org']` — `payroll` hide
hole-o oi user `hrdash`/`reports`/`org` 3-ta view-i dekhte pabe (na je "kichu-i dekhte pabe
na" — eta আগে ekta na-verify-kora guess chhilo, ekhon সরাসরি code check kore confirm
kora holo: graceful degradation, broken na).

### Commit (C20 items 1+2)
Files: `public/attendx-demo/console-wi-theme.css` (notun), `public/attendx-demo/console-
phase2-guard.js` (notun), `src/views/attendance-payroll-console.html` (2-ta additive
`<link>`/`<script>` tag), ei PROGRESS_REPORT entry.

## 3 ESS fixes, 2026-12-15 (direct instruction, item 1-2 standing UI permission)

| Function | Change | Keno |
|---|---|---|
| `V.org()` (employee's own "Organisation" screen) | Renamed "Reporting line", subtitle "Your leave, WFH & attendance requests go to your HOD". Hardcoded "HR Team" card removed entirely. Now shows the real chain from WI Active employee data (`DEPTS[].hod`, never hardcoded): HOD-of-HOD (`l1Of(up.id)`, only if the data has one) → HOD (Approver badge) → Self. No HOD set → plain "Reporting manager not set — contact HR" text instead of a fake HR-as-approver card. | Pure UI/text/flow fix — explicit standing permission given for this round's items 1-2 despite the file's own "minimum change only" default rule. Data-driven, not a new hardcode: `l1Of`/`DEPTS` were already the real source for the HOD shown lower in the old card, this only extends the same real lookup one level up and removes the one remaining hardcoded card. |

(Item 1, "Demo sign-in" button hidden outside demo mode — audited, already correct: `essProfileAuthBtn()`'s `POLICY.demoMode` check is already server-side templated in `apBridgeService.js` with the `NODE_ENV!=='production'` belt-and-braces guard added during the earlier "CRITICAL SECURITY FIX - Round 12" - no demo-engine.js change needed, confirmed by reading the one real serving route, `attendxRoutes.js`'s `GET /`, not guessed.)

Test: `scripts/check-attendance-payroll-demo-sync.js` gains 1 new patch entry for `V.org()`. `check-attendance-payroll-demo-sync.js` whitelist updated accordingly.

## Item 2 — Punch speed fix + regression guard, 2026-12-15 (direct instruction, explicit OK for the punch flow, standing rule: no security check weakened/removed)

11 new `demo-engine.js` patch entries (whitelist indices #114-#124), all inside the real tap-to-verified punch path (`punchSheet`/`startCam`/`faceLoop`/`getLoc`/`confirmPunch`/the idle-preload block). Every change is a **when/how it's fetched or scheduled** change, never a **what's checked** change — cross-frame consistency, the one-time nonce, multi-face reject, GPS accuracy/geofence, desktop block, and the server-side async SFace queue are byte-identical in substance to before.

| Function | Change | Keno |
|---|---|---|
| `CAM`/new `PPERF`/`pMark`/`pReport`/`pNext`/`startGpsWatch` state block | New `performance.mark`-based timing (`PPERF.m`: sheetOpen, gumResolve, modelReady, firstFrame, gpsReady, nonceReady, detectDone, serverResponse), console-reported only when `POLICY.debugPunch` (same gate as existing `debugNote`/`debugServerNote`, never production). New `pNext(fn,ms)` — a `requestAnimationFrame`-throttled drop-in for `setTimeout(fn,ms)`, same minimum-gap semantics. New `LAST_GPS`/`startGpsWatch()` — a continuously-updated background GPS watch. | Direct instruction: measure the real tap-to-verified path first, and schedule the per-frame retry loop off the paint clock instead of a timer, without changing any minimum delay. |
| `punchSheet(type)` | Now starts `PPERF={t0:performance.now(),m:{}}` on tap. Immediately (before building the modal DOM, before `getLoc()`) kicks off `CAM.gumPromise` (camera) and `CAM.noncePromise` (one-time nonce fetch) in parallel — neither awaited here. `if(!reg)` bail now calls new `stopGum()` first so an already-started camera isn't left open. | Direct instruction (3b): start the camera on the same user gesture as the tap, in parallel with GPS/nonce/model, not after the modal/location code has already run. |
| `startCam()` | Consumes `CAM.gumPromise` instead of starting a fresh `getUserMedia()` call (re-throws its stored error value into the same existing catch block — identical user-facing `NotAllowedError` etc. messages). Adds `pMark('gumResolve')`/`pMark('modelReady')`. | Same instruction — the prefetched stream from `punchSheet` is what actually saves the round-trip; this is just where it's picked up. |
| `faceLoop()` | Adds `pMark('firstFrame')` on the first real frame. Replaces its 5 `setTimeout(faceLoop,N)` retry calls with `pNext(faceLoop,N)` (same N each). Adds `pMark('detectDone')` where the 3-frame capture completes (`CAM.match` set). | Direct instruction (3d) — paint-aligned scheduling, not a timer; frame count / detection thresholds unchanged. |
| New `getLoc()`/`applyGpsFix(lat,lng,acc,gpsTs)` | `applyGpsFix` is the old `getCurrentPosition` success-callback body, extracted byte-identical (nearestSite/gpsBad/mode resolution, all UI). `getLoc()` now reuses `LAST_GPS` only if it's ≤8s old AND already passes `POLICY.gpsMaxAccuracyM` — calling `applyGpsFix` with it; otherwise unchanged, falls through to a real `getCurrentPosition()` call. | Direct instruction (3c) — a reused fix goes through the exact same accuracy/geofence check a fresh one would; this only skips the GPS hardware round-trip when a recent, already-good-enough fix is in hand, never the check itself. |
| `confirmPunch()` | Consumes `CAM.noncePromise` (set to `undefined` after use) on the first submission instead of a fresh sequential fetch; any later resubmission in the same window (challenge/requiresBetterLight/invalidNonce retry) still does a brand-new fetch, unchanged. Adds `pMark('serverResponse');pReport();` after the server responds. | Direct instruction (3c) — nonce prefetch runs parallel with camera/GPS; single-use/non-replayable property preserved (no retry path reuses a consumed nonce). |
| Idle-preload block (`if(APP==='ess')setTimeout(...)`) | Replaces the one-shot `getCurrentPosition` GPS preload with `startGpsWatch()` (same "only if permission already granted" guard — never prompts early). Adds a guarded `navigator.serviceWorker.register('/px-sw.js')` call. | Direct instruction (3a/3c) — warms a continuous GPS fix instead of one throwaway fix; registers the new cache-first service worker for face-api model/script fetches. |

New file: `public/px-sw.js` — a minimal service worker, cache-first-then-network-fill, narrowly scoped to the exact pinned face-api CDN URL prefix only (`https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15`); every other request (same-origin API calls, any other host) passes through untouched.

4 new `demo-engine.js` patch entries (whitelist indices #125-#128), all `APP==='ess'`-gated — HR/console mode is completely unchanged in every one of these (reads the exact same `p.face`/`p.sface` real data it always has).

| Function | Change | Keno |
|---|---|---|
| `punchLog()` | ESS: drops the `· face {score}%` sub-text and the live `sfaceChip` "Under review"/"Verifying…" badge; shows the new `essPunchNote(p)` ("Punch not accepted — contact HR") only when `p.voided`. Console: byte-identical to before. | Direct instruction (2026-12-15, privacy): an employee never sees their own face-match score or the live SFace verify status, at any stage — only HR's own explicit reject decision, after the fact. |
| `confirmPunch()` | ESS: both the demo-simulation branch's and the real path's `log()`/`toast()` drop `· face {score}%`. The real path's local punch object no longer reads `r.face.score`/`r.face.dist`/`r.face.livenessMode` off the server response (now sanitized server-side — see below — so those fields no longer exist on it). | Same instruction — coordinated with the server-side sanitizer; the client must stop referencing fields the server no longer sends. |
| `faceChip`/`sfaceChip` | New `faceChipEss` (plain "✓ Face match" checkmark, no score/distance/ms) + new `essPunchNote(p)` helper; `faceChip` dispatches `APP==='ess'?faceChipEss(p):faceChipFull(p)` (old implementation renamed, unchanged). `sfaceChip` returns `''` unconditionally for ESS. | Same instruction. |
| `photoM()` | ESS: drops the `· {ms} ms · liveness {live}` detail and the old "Status"/"HR is verifying this punch" block; shows `essPunchNote(p)` instead, only when `p.voided`. | Same instruction. |

Server-side counterpart (not a demo-sync patch, real files): `punchService.sanitizeRecordForEmployee()` strips `face`/`sface` from the live punch response (`attendxRoutes.js`'s `POST /punch`); `apBridgeService.js`'s `buildPunchesFor(empCodes, {forEss:true})` does the same for the page-load punch-history bridge and adds a new `voided` field; `attendanceEngine.js`'s `getSessionsForDate` excludes `voided` punches (the "attendance recompute" after an HR reject); `punchFlagService.js`'s under-review listings exclude already-voided punches. See `FACE_SECURITY.md`'s new "Employee-facing verify status" section for the full design.

Server-side: `punchService.js` gains a non-production-gated timing log on `recordPunch`'s real path (tap-to-server-done breakdown), and an audit of the synchronous path confirmed SFace stays in its existing async queue — no heavy work added to the sync path.

| Function | Change | Keno |
|---|---|---|
| `m2t`/`tStr` (shared time formatter, 2026-12-15, direct instruction) | Root cause of a live bug report (home screen showed "LAST OUT 17:57" on the tile but "Last OUT 05:56 pm" on the chip, for the SAME punch): `pMin`/`todayState`/`tInfo`'s own "now" calc all used `Math.round` on a raw-ms-to-minutes conversion, while `tStr` rendered the raw timestamp directly via `toLocaleTimeString` — a genuine 1-minute rounding mismatch, not just a format mismatch. Fixed: `pMin` and every live "now" calc now `Math.floor` (never round); new shared `t12fromHM(h,m)` produces one canonical "H:MM AM/PM" string (no leading zero, uppercase AM/PM); `m2t()` (minutes-since-midnight) and new `t12()` (raw timestamp) both funnel through it — `tStr` now just calls `t12`. Applied to every display site: home tiles/chips (`todayCard`/`mDash`), `punchLog()`, `photoM()`, the console's Today's-punches table, the two simulated-punch audit-log entries, and the early-OUT hint's shift-end time. | Direct instruction — one shared formatter everywhere, floor not round, 12-hour format site-wide; a fixed timestamp must render identically in every location. |
| Check-in/Check-out label rename (bundled with the above, same instruction) | Display-text only, no field/variable/API/DB-column name changed: "IN TIME"→"CHECK-IN", "OUT TIME"/"LAST OUT"→"CHECK-OUT"/"LAST CHECK-OUT", "Punch IN/OUT" button→"Check-in"/"Check-out", "First IN"/"Last OUT" chips→"First check-in"/"Last check-out", punchLog's "first IN"/"last OUT" note→"first check-in"/"last check-out", the locked-pill/toast "IN & OUT marked"→"Check-in & check-out marked", the early-OUT hint's "Punch OUT again… the last OUT is counted"→"Check out again… the last check-out is counted", and the on-screen (not exported-CSV) Attendance Report table header "First IN"/"Last OUT"→"First check-in"/"Last check-out". | Direct instruction. Export/CSV column names in `reportsService.js` deliberately left unchanged (flagged, not assumed) — those are downstream file-format contracts, out of scope for a display-text rename. |

19 new demo-sync whitelist entries (`check-attendance-payroll-demo-sync.js`, patches #129-147) — 151/151, byte-for-byte check clean. Regression test fix: `check-attendance-payroll-home-ui.js`'s own label/format assertions updated to match ("OUT TIME"→"CHECK-OUT" etc., the early-OUT hint's shift-end-time regex now expects 12-hour "6:30 PM" instead of 24-hour "18:30") — 15/15 passing.

New regression guard: `scripts/check-attendance-payroll-punch-perf-ui.js`, registered in `run-pre-push-checks.js`, asserting face models preload at app-load (not tap), `getUserMedia` is the first call in the tap handler, and GPS/nonce/model all start in parallel (never a further sequential await) — a new security/UX step added later that breaks this parallel shape fails this test loudly instead of silently regressing punch latency.

New `docs/attendance-payroll/FACE_SECURITY.md` section: "Punch performance budget" (tap→camera <0.7s, tap→verified <2s), written as a rule that any new check must join the parallel path, never a further sequential await.

## Agent 2 — Items D (remainder) + E (built from scratch), 2026-12-16, pilot-blocking

Picked up from WIP commit `1aa228d` (item D partial, untested). Coordinator
reversed the original order mid-task (E before D, both pilot-blocking, must
both be gate-clean before `pilot-candidate-1` is retagged) - E's own
"restart-safe queue" sub-piece (10-min forced-retry redesign) was already
done separately (`dd83f04`) and was NOT touched/redone here.

### Item E, part 1+3 — SFace missing-template detection + worker-pool preload

Root cause (AR000356 live incident, already written up earlier in this
file under "AR000356"/"SFace"): an employee registered before SFace
existed has a face-api descriptor but **no SFace descriptor at all** -
every SFace check for them structurally cannot pass, since there is
nothing to compare against. This was silently treated the same as a
genuine mismatch/flag, which is misleading HR.

| Change | File | Keno |
|---|---|---|
| `verifySfaceBestOfN`'s existing no-template error now also returns `noTemplate: true` | `src/attendancePayroll/faceTemplateService.js` | Gives the queue a structural signal to distinguish "nothing to compare against" from "compared and it didn't match". |
| `runVerification` checks `matchResult.noTemplate` and finalizes as `status:'no_template', reason:'sface_no_template'` instead of `under_review`/`sface_error` | `src/attendancePayroll/sfaceVerifyQueueService.js` | `punchFlagService` and the "N under review" badge both already key strictly on `status === 'under_review'` - no changes needed there, the new status is naturally never flagged/counted. |
| Boot-time `faceRecognitionWorkerPool.init().catch(() => {})`, same block as `sheetsAuth.warmSheetsClient()`/`employeeService.getEmployeeData()` | `server.js` | Confirmed REAL (not speculative) cold-start cost: `init()` is purely lazy (spawns `worker_threads` only on first `recognizeFace()` call), and each worker's own `warmUp()` does a real dummy ONNX inference to force-load both the YuNet and SFace models before reporting ready - a genuine first-job latency hit, unrelated to the missing-template bug but plausibly contributing to the same incident's timeout symptoms. Mirrors the exact existing "warm up in background, never block startup, never throw" pattern already used for Sheets/employee-data warmup. |

**Gap found, deliberately NOT fixed (out of scope per coordinator instruction):**
`sfaceVerifyQueueService.startTicking()` is exported but, confirmed via a
repo-wide grep, **never called anywhere** - including `server.js`. This
predates this round (`dd83f04` added the retry/timeout redesign inside
the tick loop but never wired a call to start it), so the periodic
sweep/retry/timeout backstop from that commit may never actually run in
production. Flagging for a human to pick up separately - not touched here
since the coordinator explicitly said the restart-safe queue piece is
done and should not be redone.

Test coverage: `scripts/check-attendance-payroll-sface-verify.js` gained
3 new assertions (SF3's no-template punch is accepted and marked
`no_template`/`sface_no_template`, never appears in Flagged Punches /
"N under review", and `verifySfaceBestOfN` itself reports
`noTemplate:true`) plus 2 new assertions for the preload (server.js
requires `faceRecognitionWorkerPool` and calls `.init().catch(...)` at
boot - static source checks only, `init()` itself is never actually
invoked in this suite, which would spawn real `worker_threads`/load real
ONNX models). 34/34 passed standalone.

### Item E, part 2 — "Needs face re-upload" surfacing

HR needs to see which employees have no SFace template, to ask them to
re-register (auto-generates an SFace descriptor from the new photo, via
the existing registration flow - confirmed in `faceTemplateService.js`).

Found that the demo-engine-based "AttendX" console
(`apConsoleBridgeService`/`apBridgeService.buildFaces`) already has this
**fully built and tested** - a "Re-register needed" tag plus a filter
checkbox on its own Face Registration screen, sourced from `sfaceOk`.
That work was NOT duplicated.

**Judgment call** (not product-specified, documenting per instruction):
the hand-built production console (`public/js/attendance-payroll.js` +
`attendancePayrollRoutes.js`'s `GET /faces`) was missing the equivalent,
so it was added there, on the SAME Face Registration screen
(`apFacesList`/`renderFacesList`) - matching the other console's own
precedent (same screen is where HR already manages face templates per
employee) rather than inventing a new screen. Deliberately visually
distinct from Flagged Punches (different color/wording, explicit "this is
not a security flag" text) since it is a data-migration gap, not a
suspected-spoof case.

- `GET /faces` now also returns `sfaceOk` per employee.
- `renderFacesList` shows a per-employee "Needs face re-upload" badge plus
  a summary hint line when any employee needs it.

Test coverage: `scripts/check-attendance-payroll-phase2.js` gained 3 new
assertions (sfaceOk:false/true for no-photo vs photo-backed registrations,
plus a static check that `renderFacesList` keys its badge off
`item.sfaceOk`). 116/116 passed standalone.

### Item D (remainder) — apConsoleBridgeWrite.js silent-catch cleanup

`1aa228d` already fixed the leave/comp-off/LADJ/ODA/holidays/office-
locations/shift-rules sites. This commit found and fixed every REMAINING
genuine write-wrapping silent `.catch(function () {})`, using the same
`onWriteFailure` pattern (console.error + "Couldn't save — please try
again" toast): `wrapPinHere`, `wrapFregSave`, `apConfirmFaceDel`,
`wrapSetPol` (both branches), `wrapSetHrRole`/`wrapToggleHr`/`wrapAddHr`,
`dmConfirmReset`, `flagAction`.

Deliberately left untouched (read-only refresh-after-already-successful-
write, per `1aa228d`'s own rule): `applyAuditFilter`, `wrapGo`'s 3
nav-refreshes, `wrapRestore`'s 6 refreshes, the 6 boot-time refreshes - a
failed refresh never means the write itself failed.

Verified via grep: 30 `catch(onWriteFailure)` sites total (21 from
`1aa228d` + 9 new), 17 remaining `catch(function () {})` sites (16
genuine read-only refreshes + 1 comment-text mention) - both counts now
locked in as permanent regression guards.

Test coverage: `scripts/check-attendance-payroll-console-write-bridge.js`
had **zero existing tests for `onWriteFailure`** despite testing other
parts of this file - added 2 genuine failure-injection behavioral tests
(forcing a real 500 on `addHol()`'s and `flagAction('CW1','clear')`'s
underlying routes and confirming the toast fires + nothing is locally or
server-side mutated on failure) plus the 30/17 static regression guards.
107/107 passed standalone; OK as part of the full gate.

### Test-infra judgment call — worktree-missing `AP_FACE_ENCRYPTION_KEY`

While gating, found 3 attendance-payroll suites crashed/flaked purely
because this worktree's `.env.local` lacks `AP_FACE_ENCRYPTION_KEY` (a
git worktree doesn't inherit untracked files from the main checkout) -
unlike several sibling suites that already self-provide a test-only key.
Fixed `check-attendance-payroll-console-write-bridge.js` (crashed
outright, needed for Item D's own new tests),
`check-attendance-payroll-bridge.js` (crashed outright on its
`sfaceOk` assertions), and `check-attendance-payroll-setup-status.js`
(flaked once in the full gate - see its entry in `scripts/flaky-tests.md`)
by adding the same `process.env.AP_FACE_ENCRYPTION_KEY = process.env
.AP_FACE_ENCRYPTION_KEY || '<test-only key>'` line already used by 2 other
suites. None of these are behavior changes - purely test-environment
self-sufficiency, zero risk, same existing convention.

### Full gate result

`node scripts/run-pre-push-checks.js`: 91 of 99 suites OK. The remaining
8 failures are confirmed pre-existing and unrelated to Items D/E (none
touch attendance-payroll/faces/server.js/apConsoleBridgeWrite.js):
`check-drive-templates.js` (null-reference in Drive-mock query capture),
`check-reminders.js`/`check-whatsapp-engine.js` (missing
`CLAUDE_MODEL_MAIN`/Google service-account credentials in this worktree),
`check-workflow-v2-lock.js`/`check-workflow-v2-phase3.js` (workflow-route
assertion failures, unrelated domain), `check-subh-panel-ui.js`/
`check-wi-regression-smoke-ui.js` (unrelated UI timeouts),
`check-attendance-payroll-org-ui.js` (the script file itself doesn't
exist - a stale `UI_CHECKS` entry, pre-existing). All consistent with
this worktree's incomplete `.env.local`/missing `service-account.json`
rather than anything changed in this round. Not fixed here - out of scope
for Items D/E; left for a human/later session to triage.

### Commits (on `worktree-agent-ade94eb7f960380a2`, on top of `1aa228d`)
- `6ccd195` — Item E (1+3): SFace missing-template detection fix + worker-pool cold-start preload
- `b894b56` — Item E (2): "Needs face re-upload" surfacing on the hand-built production console
- `d00d0b4` — Item D (remainder): apConsoleBridgeWrite.js silent-catch cleanup + test coverage
- `e53a10b` — Test infra: self-provide AP_FACE_ENCRYPTION_KEY in 2 more suites (worktree env gap)

Branch not merged - left for the user/a later session to review and merge.

Real-phone before/after timing: not measured by this agent (requires a physical Android device) — the user will run a timing check and report numbers back.

## Item 3 — real ESS Manager-mode approval wiring, 2026-12-16 (direct instruction)

A research pass against the real code (not the demo) found a complete, already-correct
per-employee HOD module, `hodService.js` (2026-12 redesign, built on `employeeService`'s own
`hodEmpCode` column — confirmed per-EMPLOYEE, not per-department), already solving "who is this
employee's real HOD" and already detecting the self-HOD / HOD-not-found data issues. What did
**not** exist: an HR-settable override for those unresolvable cases, and any real server-side
decide path for AttendX ESS's own "Switch to Manager" mode — that UI's `act()`/`coAct()` handlers
were pure in-memory demo mutations with zero `fetch()` call, built on a separately-dead,
hardcoded `DEPTS` concept, not `hodService` at all. A real HOD tapping Approve on their phone did
nothing server-side, for anyone, before this change.

New `src/attendancePayroll/effectiveApproverService.js` — the one new concept this item adds.
`effectiveApproverOf(empCode)` = an HR override (if one exists AND its target is a currently
ACTIVE employee) else `hodService.hodOf(empCode)`; never resolves to the employee themself
(treated identically to "no approver available", reason `'self'`). `teamOf(empCode)` is the
override-aware inverse — every active employee whose effective approver is this code — the real
scope for both the console's own HOD/HR queues and AttendX Manager mode's team inbox.
`listOverrideCandidates()` = `hodService.listHodDataIssues()`'s `self_hod`/`hod_not_found` cases
whose effective approver *still* doesn't resolve (so a broken override — its target went
inactive after being set — correctly keeps the employee flagged, not silently hidden; found by
this item's own test). Overrides are stored via `apStore.getClient()` (`ap-hod-override:`
prefix — SQL-backed once `AP_KV_SQL_ENABLED`/pilot mode is on, same convention as
`coLedgerService.js`'s own approval records), audited via `settingsAuditLog` under
`attendance-payroll-reporting-head-override` (visible in the existing `v_audit_readable` SQL
view).

New HR console routes (`attendancePayrollRoutes.js`, gated on the existing `apHods` view —
**no new console permission tier**, per direct instruction): `GET /hod-overrides` (current
overrides + remaining candidates), `POST /hod-overrides/:empCode` (set, write-gated), `DELETE
/hod-overrides/:empCode` ("Reset to HR data", write-gated).

New AttendX ESS routes (`attendxRoutes.js`, `employeeAuthService.requireEmployeeAuth` —
empCode-based identity, **not** the HR console's email-based tier, per direct instruction that
HODs approve from their own phone, never the console):

| Route | What |
|---|---|
| `GET /manager/team-requests` | `effectiveApproverService.teamOf(me)`; if empty, `{isManager:false}` with empty lists, no error. Otherwise the real team's Pending leave/WFH records (`leaveRequestService.listRecords`), Pending outdoor requests (`outdoorRequestService.listRecords`), and Pending comp-off credits (`coLedgerService.buildLedger(...).credits` per team member, filtered `st==='Pending'`) — all filtered to the override-aware team set, never the client's own claim. |
| `POST /manager/leave-requests/:id/decide` | Fetches the real record; 403 "You cannot approve your own request" if the owner is the caller; 403 "You are not the approver for this request" unless `effectiveApproverOf(owner).empCode === caller`; then calls the existing real `leaveRequestService.decideRequest(id, decision, caller)` — same balance/closed-cycle checks as the HR console path, unchanged. |
| `POST /manager/outdoor-requests/:id/decide` | Same two guards, then `outdoorRequestService.decideRequest(id, decision, {approvedFrom, approvedTo, remark, by: caller})` — the known `approvedFrom`/`approvedTo` param names vs. `apFrom`/`apTo` stored field names gotcha (flagged by this item's own research pass) confirmed correct by the new test. |
| `POST /manager/comp-off/:empCode/:date/decide` | Same two guards (against the target `:empCode` directly, no record fetch needed), then the existing real `coLedgerService.decideCoCredit(empCode, date, decision, caller)`. |

Self-approval is blocked twice over: structurally (`effectiveApproverOf` never names the employee
as their own approver) and explicitly (every decide route's own owner-equality check, for a
clear, specific error rather than a generic 403 if the two ever diverged).

Explicitly **not** built this round, confirmed out of scope by direct instruction: no change to
the HR console's own email-based permission tiers ("Approvals only" stays HR-only, unchanged,
no new per-HOD console restriction); `demo-engine.js`'s Manager-mode UI (`V.team()`/`act()`/
`coAct()`/`V.org()`) itself is **not yet rewired** to call these new real routes — it still reads
its own dead `DEPTS` concept for ESS today. That rewiring (console-mode stays local-demo
unchanged; ESS mode calls the 4 routes above) is the next piece of this item, plus a screenshot
of the HR console's new "Reporting Head Override" screen, both still pending.

New test suite: `scripts/check-attendance-payroll-manager-wiring.js` (29/29), registered in
`run-pre-push-checks.js`. Covers: effective-approver resolution (plain HOD, self-HOD, HOD-not-
found), override set/clear/reject-self/reject-inactive-target, override-aware `teamOf`, the HR
console override routes, the real team-requests inbox, and for all three decide routes —
non-approver → 403, self-approval → 403, the real effective approver's decision persisting
server-side and reflecting in the requester's own view, and an unresolvable employee's request
staying invisible to every Manager-mode inbox (decidable only from the HR console queue).

### Item 3, continued — the bridged `DEPTS`/approver actually becomes override-aware + real decide calls

A closer read of `apBridgeService.js` (not caught by the earlier research pass) found that the
bridged `DEPTS`/approver shown to a real ESS session was **already** built from `hodService`'s
real per-employee HOD data (a 2026-12 redesign, done in an earlier round) - `buildEmpsAndMgrMap`'s
own `myHod`/`myReports` feed `buildDepts`, which `demo-engine.js`'s existing `l1Of`/`hasMgr`/
`myDepts`/`myTeam`/`V.org` already correctly consume, untouched. What it did **not** do: thread
through an HR override at all - an employee HR had just fixed via the new Reporting Head Override
screen would still show their OLD (unresolvable) approver on their own phone, even though the
server-side decide routes above would already correctly enforce the NEW one. Fixed with a two-
line swap in `buildEmpsAndMgrMap`: `myHod`/`myReports` now come from
`effectiveApproverService.effectiveApproverOf`/`teamOf` instead of calling `hodService` directly
- `buildDepts` itself, and every demo-engine.js function that reads `DEPTS`, needed zero changes.
New test in `check-attendance-payroll-bridge.js`: an HR override on an employee with no real
HOD-1 ID immediately changes their bridged approver entry, not just raw `hodService` (60/60 →
60 passed after the fix, confirming zero regression on the existing hodService-only assertions
that still apply with no override set).

New `public/attendx-demo/apBridgeWrite.js` wrapping (NOT a `demo-engine.js` patch - this file is
project-owned, not the extracted-verbatim engine, so none of the demo-sync whitelist discipline
applies here): `wrapActCoAct()`, same "wrap the existing function declaration, call the real
route after the local optimistic update, `notifySyncFailed` on failure" shape as the existing
`wrapCancelResubmit()`. `act(k,id,st)` (k==='L' only - comp-off never goes through `act`, see
`allReq()`'s own header) now also calls `POST /api/attendx/manager/leave-requests/:id/decide`;
`coAct(key,st)` now also calls `POST /api/attendx/manager/comp-off/:empCode/:date/decide`. The
real effective-approver/self-approval enforcement lives entirely server-side in those routes
(never trusted from the client) - a decision this HOD isn't actually allowed to make still shows
as decided in their own optimistic local view (unchanged UI behavior) but is rejected server-side
and surfaces via the existing `notifySyncFailed` toast, same as every other write-path failure in
this file. Outdoor Duty requests are explicitly left OUT of Manager mode's own inbox/decide UI
this round - today's demo design decides those from the HR console only (`allReq()`'s own
comment: "approved/rejected by HR desk, not via act()") - the new `/api/attendx/manager/outdoor-
requests/:id/decide` route exists and is server-tested, ready to wire in if/when Outdoor Duty is
added to Manager mode's own UI, a separate product decision not made here.

9 new tests in `check-attendance-payroll-bridge.js` (63/63): the DEPTS-override test above, plus
`act`/`coAct` wrapping (gates on k==='L', hits the real manager-decide routes, not the self-
service ones), the `empCode|date` key-split, the failure-branch/`notifySyncFailed` coverage, and
the defensive no-op-when-undefined sandbox check extended to cover `act`/`coAct` explicitly.

Still pending from this item: the HR console's new "Reporting Head Override" screen UI itself
(the routes exist and are tested; no `demo-engine.js` console-mode view code yet), and the
screenshot for review.

## Item 3, continued - the HR console's "Reporting Head Override" screen, 2026-12-16

New `demo-engine.js` console-mode screen (Setup group, right after "Department HODs", nav id
`hodOverride`), following the same "real server data, fetched on navigation, no localStorage
restore" posture as Device Management/Flagged Punches (`HODOV_CANDIDATES`/`HODOV_LIST`/
`HODOV_EMPS`, declared alongside `DEVROWS`/`FLAGROWS` with the same header-comment convention),
and the same layout/search-bar conventions as `V.deviceMgmt` (`empSearchBar`, `.tw`/`.card`
table markup). Top alert card lists every employee `effectiveApproverService.
listOverrideCandidates()` still can't resolve (self-HOD or HOD-1-ID-not-found, minus anyone
whose override already fixes it); each row gets a plain `<select>` of every ACTIVE employee (same
"pick an employee" `<select>` pattern the old `V.hods`'s own `addDept()` already used) plus a
Save button. A second table lists every override HR has actually set, each with a "Reset to HR
data" button. `GET /api/attendance/hod-overrides` was extended to also return `employees:
[{empCode, name, department}]` - every ACTIVE employee, sorted by name - as a dedicated list for
this dropdown, deliberately NOT a reuse of the console's own templated `EMPS` array, since
`EMPS`'s own scope (department window / salary visibility) varies by HR permission tier and must
never gate who HR can pick as a reporting head.

`apConsoleBridgeWrite.js` additions (project-owned, not a `demo-engine.js` patch):
`refreshHodOverrides()` (wired into `wrapGo()` on navigating to `'hodOverride'`, same shape as
`refreshDeviceMgmt`/`refreshFlaggedPunches`), `hovSave(empCode)` (reads the row's own `<select>`,
`POST`s to `/api/attendance/hod-overrides/:empCode`, re-fetches on success - a rejected override,
e.g. a self-pick or an inactive target, surfaces via the shared `toast`/`runButtonAction` error
path, same as every other write in this file), `hovReset(empCode)` (`DELETE`s the same route).

4 new `demo-engine.js` patches added to the demo-sync whitelist (155/155 passing, including the
final byte-for-byte-identical check): the `HODOV_*` globals, the new `S.hov` search-filter state,
the new nav entry, and the `V.hodOverride` view + its two helpers. 1 new test in
`check-attendance-payroll-manager-wiring.js` (30/30) confirms the new `employees` field on `GET
/hod-overrides` lists active employees (with name/department) and excludes inactive ones.

Item 3 is now fully built end to end: effective-approver service, real AttendX Manager-mode
decide routes with server-side self-approval/non-approver 403s, the override-aware bridged
DEPTS data + real `act`/`coAct` decide calls, and this console screen for HR to actually set/
clear an override. Screenshot taken for review (see chat). Next: SQL write-path wiring, then the
final 3x gate and `pilot-candidate-1` retag.

## Item 3, 2 small follow-up gaps closed, 2026-12-16

A status review before starting SQL write-path wiring found 2 real gaps in the otherwise-complete
Item 3 work, both now fixed:

1. **ESS "Reporting line" subtitle was static**: `V.org`'s subtitle always read "Your leave, WFH &
   attendance requests go to your HOD" regardless of who the real approver actually is. Now reads
   "...go to {approver's real name}" when one resolves (override-aware, via the same `up=l1Of(ME)`
   the chain display already uses), or "...need a reporting head assigned" when none does - the
   existing "Reporting manager not set - contact HR" line in the chart body still covers that case
   too, so nothing is duplicated.
2. **No alert for an override whose TARGET later went inactive**: `effectiveApproverService.
   listOverrideCandidates()` only ever scanned `hodService.listHodDataIssues()`'s raw-sheet
   self-HOD/HOD-not-found cases - an employee whose own raw HOD-1 data is perfectly fine, but
   whose HR-set override now points at someone inactive, was never flagged anywhere for HR to
   notice, even though `effectiveApproverOf()` was already correctly resolving them to "no
   approver" (`reason: 'override_inactive'`). Fixed: `listOverrideCandidates()` now also scans
   `listOverrides()` for exactly this case and adds a new, distinct issue type
   (`type: 'override_inactive'`), deduped against the first loop so an employee is never listed
   twice. The console's `hovIssueLabel()` shows this as "Reporting head inactive - reassign",
   distinct from "Reports to themselves" / "Reporting head not found" - per the original spec,
   since HR is replacing a pick they already made, not making a first one.

New test in `check-attendance-payroll-manager-wiring.js` (31/31): overrides MW-EMP2 (whose own
raw HOD-1, MW-HOD1, is perfectly valid - never flagged by `listHodDataIssues()`) directly onto the
inactive MW-LEFTHOD fixture, confirms `listOverrideCandidates()` now surfaces it with the new
`override_inactive` type, then clears the override and confirms MW-EMP2's real MW-HOD1 approver
is restored (it's reused by later tests in the same file with its normal approver relationship).

2 new `demo-engine.js` patches added to the demo-sync whitelist (157/157 passing, including the
final byte-for-byte-identical check): the dynamic subtitle, and the new `hovIssueLabel` branch.

Agent 2 relaunched in its existing worktree (`worktree-agent-ade94eb7f960380a2`) to finish item D's
remainder (Shift Rules/HR-role/user-management silent-catch sites in `apConsoleBridgeWrite.js`)
and build item E (SFace-missing-template vs genuine-mismatch detection + a "Needs face re-upload"
surface for HR + a worker cold-start/preload investigation) - both now pilot-blocking per direct
instruction, order changed to E before D, must land before the `pilot-candidate-1` retag.

Next: SQL write-path wiring (punch-save, leave/WFH/outdoor/comp-off decide, rule-version change,
nightly recompute), then merge Agent 2's finished work, then the final 3x gate and retag.

## Real-SQL suite on `94d02f0` — 16/16 pass, 2026-12-16

Full `ap-new-sql-schema-setup.js` (9/9) + `ap-real-sql-suite-runner.js` (all 16 suites, including
`sql-comp-off`, `sql-daily-attendance-recompute`, `sql-device-bindings` 16/16, and `sql-views`) run
from the office network against real MySQL, `test_ap_` prefix only. All 16/16 passed clean, incl.
`phase3` at 488s (within its 900s per-suite cap). No SQL-side regressions. This run stays the valid
real-SQL baseline for `94d02f0` and everything built on top of it in this same session, since
nothing since then (Department HODs redesign, Reporting Head Override search/refresh fix) touches
any SQL code path — only `hodService.js` (pure in-memory Employee Data logic, no store I/O at all)
and the `demo-engine.js`/`apConsoleBridgeWrite.js` client bridge. A fresh real-SQL run is only
needed again once a future commit actually changes SQL-touching code.

## Department HODs console redesign + Reporting Head Override UX fixes, 2026-12-16 (direct instruction)

**Root cause, Department HODs showing only "HR DEPT" (4 members)**: the screen was reading from
`DEPTS`, server-templated by `apBridge.buildDepts(me, myHod, myReports)` — a function built for the
**employee app's own personal** "my department + my own direct reports' departments" fixture
(drives the real ESS app's already-correct, already override-aware Switch-to-Manager visibility
and Reporting line chain). For the HR console, `me` is the logged-in HR user's own resolved
employee record and `myReports` is only their own direct reports — so the console's screen only
ever showed the HR user's own department. Not a pilot-mode filter or a local-store subset, as
suspected — confirmed by reading `buildDepts`/`resolveConsoleEmployeeScope` directly.

Separately confirmed real HOD data is genuinely per-EMPLOYEE, not per-department
(`hodService.js`'s own header: 20 of 53 real departments have 2+ distinct real HODs, one has 6
across 14 employees) — a single "pick one HOD per department" dropdown structurally cannot grant
Manager-access/Switch-to-Manager visibility to every real approver in a multi-HOD department. Also
confirmed the OLD manual dropdown + Manager-access toggle (`setHod`/`setMgrAcc`/`addDept`/
`delDept`) never actually persisted anything server-side — pure in-memory `DEPTS` mutation, lost on
every reload, demo-fixture-only, never wired to any write route.

**Design chosen (direct instruction, after presenting the tradeoff)**: Department HODs becomes a
**read-only** screen, live from `hodService.listDepartmentHodSummary()` (already correct,
auto-derived, already used by the existing `/hods` route — previously built but never wired into
any console UI at all). "Manager access" / Switch to Manager in the real app stays 100%
auto-derived from `effectiveApproverService.isManager()` (already override-aware, unaffected by
this change) — no manual toggle, which can only ever drift out of sync with the real per-employee
data.

**Backend**: `hodService.listDepartmentHodSummary()` now also returns `blankCount` (HOD-1 ID never
set) and `issueCount` (HOD-1 ID set but resolves to no current ACTIVE employee) as explicit,
separate fields — `missingCount` kept, unchanged, as their sum, so no existing caller breaks. New
tests in `check-attendance-payroll-hods.js` (30/30) confirm the split for MDO/NoHod (blank-only)
and the `Weird` fixture's `GHOST` (set-but-unresolved, the red-badge case).

**Frontend (`demo-engine.js`, `apConsoleBridgeWrite.js`)**: new `HODDEPTS` state (real-server-only,
`GET /api/attendance/hods`, refreshed via `wrapGo` on navigating to `'hods'`, plus a manual
"Refresh now" button using the route's own already-documented `?refresh=1` force-refresh param).
New read-only `V.hods`: shared search bar (`empSearchBar`, same component as Device Management),
one row per active department with its real HOD(s) + team size, a "No HOD: N employees" amber badge
and an "N HOD data issue(s)" red badge (both link straight to Reporting Head Override), and the new
info text: *"HODs come from Employee Data and automatically get Manager access in AttendX. For
HODs themselves and employees without a HOD, set the approver in Reporting Head Override."* Old
`setHod`/`setMgrAcc`/`addDept`/`delDept` deleted (dead, never-persisted demo code).

**Reporting Head Override, 2 real UX bugs fixed**: (1) the search bar's `oninput` called a full
`render()` per keystroke — switched to a targeted `#hovCandList` DOM update (`hovListUpdate()`,
same convention as `faceListUpdate()`), so the input never lags or loses focus. (2) the search
bar + candidates table were only rendered when the *filtered* list was non-empty — so a stale
search string left over from resolving the last matching candidate could filter the fresh,
non-empty `HODOV_CANDIDATES` down to zero and hide the entire section, including the search bar
itself, with no way back short of a hard reload. Fixed: the section now shows whenever there are
ANY real unresolved candidates; an empty filtered result just shows a "No candidates match your
search" row. `hovSave`/`hovReset` now also clear `S.hov.q` and show a success toast
("Reporting head updated" / "Reset to HR data") on completion.

5 new `demo-engine.js` patches added to the demo-sync whitelist (162/162 passing, including the
final byte-for-byte-identical check).

Next: approval-rule verification tests (HOD's own request -> override approver; no-HOD employee ->
needs-assignment list; approver-without-Manager-access safety case — now closed by construction
since visibility is auto-derived, to be covered by a regression test instead of a runtime alert),
then the final 3x gate and `pilot-candidate-1` retag.

## Item C1 — false spoof reject, consistency-before-block, 2026-12-16 (direct instruction)

Local-test video review found the passive liveness check's majority-vote fail hard-blocking a
genuine real face on a single bad frame-set (angle, motion blur, a brief glare) in `spoofMode:
'enforce'`. Fix (`punchService.js`, commit `511edc3`): the first 2 consecutive suspected attempts
(per employee, short Redis-backed counter, `SPOOF_RECHECK_TTL_SECONDS=180`) now return
`requiresRecheck` with a soft "Checking again — hold steady…" message instead of the scary
identity-adjacent `LIVENESS_FAIL_MESSAGE`; only the 3rd consecutive suspected attempt in the same
episode returns the real block message. Scope: only the default `'ai'` mode's passive majority
vote — `'ai_strict'`'s active head-turn challenge is untouched.

**Critical constraint, verified not weakened**: every suspected attempt — recheck or final — is
still counted/audited exactly as before this change. The pre-existing 3-spoof-per-day auto-block,
the calibration-mode safety net, and the local-store-raised threshold are unchanged (caught twice
while building this: an earlier draft only counted the 3rd attempt, which would have silently
required 9 bad attempts instead of 3 to trip the daily block — fixed before it ever reached a
commit). Calibration mode bypasses the recheck softening entirely (always the real verdict,
never counts toward a block) since it's a controlled diagnostic, not a real employee's punch.
`check-attendance-payroll-phase3.js`: 262/262 passing, including a new "intervening genuinely-live
pass resets the counter" test and an explicit cleanup step acknowledging that 3 consecutive test
rejections also correctly trip the unrelated daily auto-block.

**Client-side (`demo-engine.js`)**: new `result.requiresRecheck` handler mirrors the existing
`requiresBetterLight` shape exactly — `CAM.tries` cancelled back out of the client's own
sticky-reject window, frames/match state cleared, the soft message shown, camera loop restarted
automatically. 1 new demo-sync patch added to the whitelist (162/162 passing, byte-for-byte
identical).

Still open from item C1: the 20-attempt real-face calibration table (needs the user's own device
testing) and confirming production's `spoofMode` behavior matches `AP_FORCE_SPOOF_ENFORCE_LOCAL`'s
semantics in the closing report. Items C2 (fake/demo data), C3 (verify speed), and C4 (label miss)
are still pending before the final 3x gate + `pilot-candidate-1` retag.

## Item C4 — "Punch IN/OUT" label miss, remaining ESS spots, 2026-12-16 (direct instruction)

6 genuinely employee-facing spots in `demo-engine.js` still said "Punch IN"/"Punch OUT" after the
earlier Check-in/Check-out rename: the Face Verification header subtitle, the "already marked"/
"first" toasts, both real/demo-path success toasts, the final success-overlay text, and the
"Punch / Apply" quick-actions sheet's punch item label. Fixed all 6 to the dynamic
`type==='IN'?'Check-in':'Check-out'` pattern already used elsewhere in the file (no new helper
function, matching the existing inline-ternary convention). Confirmed out of scope and left
unchanged, by design: the internal `log()` calls (write to the `AUDIT` trail, which `V.audit`'s
own comment states is "Owner/Full access only", never shown to the employee) and the HR console's
"Attendance (Punch IN/OUT) report" (explicitly `APP==='console'`-gated, an AttendX employee
session can never reach it).

New static gate test `check-attendance-payroll-ess-labels.js` (registered in
`run-pre-push-checks.js`): scans `demo-engine.js` for any `Punch IN/OUT/In/Out` occurrence outside
the 2 documented, allowlisted exceptions above — fails loudly on any new employee-facing miss.

3 new/modified `demo-engine.js` patches added to the demo-sync whitelist (164/164 passing,
byte-for-byte identical). **Process note**: building this patch update hit real breakage twice —
an initial batch-replacement script wrongly modified an existing patch's OLD string (not its NEW
string), silently corrupting the sequential patch chain in a way that the "anchor text is still
present" per-patch check caught immediately once re-run; a follow-up fix then duplicated 2 fixes
that had, it turned out, already landed via that same existing-patch modification, which the same
check caught again as a now-stale/redundant anchor. Both were root-caused and fixed before commit;
the final 164/164 clean run (including the full byte-for-byte identity check) is the actual proof
of correctness here, not just syntax validity.

## Item C2 — NO-FAKE-ATTENDANCE fix, 2026-12-16 (direct instruction, live incident AR000356)

You reported real-session attendance showing an Oct/Nov 2026 cycle with 23 Present days, LOP
4 ≈ ₹0, 209 Hours — plausible-looking but fabricated. Root cause, found by reading the code (not
guessed): `getDaysRaw()`'s synthetic session generator (`genSes`) ran unconditionally for ANY day
with no real punch, for ANY employee, with no gate distinguishing a real authenticated session
from the owner's own pure demo/preview source. Your own local store confirms this precisely — all
17 real AR000356 punch records are Dec 6-16, 2026; zero exist for Oct/Nov, yet the UI showed a
fully populated cycle for those months.

**Confirmed NOT the bug**: the server-side bridge (`apBridgeService.js`'s `buildTemplatedEngineScript`)
already correctly templates real ME/PUNCHES/LEAVES/HOL/HOLT/RV/SITES/ODA/ODR/FACES/DEPTS/LADJ/
PRIOR/POLICY for every real, authenticated session (`GET /api/attendance.../demo-engine.js`,
`employeeAuthService.requireEmployeeAuth`-gated) — this was never reachable without a real login,
`/dev-login` in your own test included.

**Fix**: new `POLICY.realData` (always `true` for every real session, injected unconditionally in
`apBridgeService.js` — not gated on local/production like `demoMode`, since it must suppress the
generator even during your own local real-session testing) gates `getDaysRaw`'s synthetic branch
off entirely for real sessions; a day with no real punch instead feeds an empty session into the
SAME real `evalDay()` every other day already uses, resolving to a genuine Absent. New
`POLICY.attendanceStartDate` (`AP_ATTENDANCE_START_DATE`, optional `YYYY-MM-DD`, malformed values
never trusted) additionally distinguishes "not tracked yet" from "genuinely absent" for a working
day before the company's own pilot/go-live date — a new `'NR'` status (`SC`/`SN`/`stChip` entries
added, `summ()`'s `attPct`/`base` calculation excludes it, never counted toward LOP/payable). A
REAL punch is never hidden by this, even if it predates the start date — confirmed by a dedicated
test.

**Also fixed (same root cause family)**: `POLICY.payrollReady` (hardcoded `false` in
`apBridgeService.js` — Payroll Phase 2 isn't built, so any ₹ figure shown today would be wrong)
hides the Home screen's Payslip quick-action, the "My Payslip" view (shows a clear "not live yet"
message if ever reached directly), and every LOP "≈ ₹X salary impact" estimate across Attendance
Card/Home KPI/Analytics insights — the LOP DAY COUNT itself stays real and visible throughout.

**New live-route local-store cleanup** (your own ask: "a live-route command, not a side script"):
`GET /api/attendance/local-store/reset` (Owner-only, same `localStoreResetService.resetLocalStore()`
the existing CLI script/test suite already prove correct — refuses without `AP_LOCAL_STORE=1`,
refuses when `AP_KV_SQL_ENABLED=1`, dry-run by default, `?confirm=yes` performs a real reset with a
full backup written first).

**Tests**: 5 new tests in `check-attendance-payroll-bridge.js` (POLICY.realData/attendanceStartDate/
payrollReady server-side injection, malformed-date fallback), 14 new tests appended to
`check-attendance-payroll-reset-transactional.js` (the new route: owner-only, both refusal guards,
dry-run default, real reset), and a new headless-browser suite
`check-attendance-payroll-no-fake-attendance-ui.js` (14/14) covering every status transition
(demo-default unchanged, real-no-start-date, NR-before/on/after-start-date boundary, real-punch-
never-hidden, summ() exclusion, payrollReady on/off). 14 new/modified `demo-engine.js` patches
added to the demo-sync whitelist (178/178 passing, byte-for-byte identical) — built this time using
only the append-new-patch method throughout (never modifying an existing patch's text), after the
Item C4 patch-chain lesson above; a genuine test-harness bug (missing `charset=utf-8` on the test
HTTP server's responses, corrupting non-ASCII currency symbols in one assertion) was also found and
fixed while building the UI suite.

Still open from item C2: hooking a real `pay()`/payroll-math correctness pass for `'NR'` days is
deliberately deferred (payslip is hidden this round, so the gap is moot until Payroll Phase 2,
flagged in code rather than silently left incorrect).

## Item C3 — verify-speed fix, 2026-12-16 (direct instruction)

You reported (laptop video): tap→camera ~1-2s (fine), "Verifying…" ~3-4s, "Face Matched" success
screen held another ~2-3s, total ~8s. Target: tap→verified <2s, success screen max 0.8s then auto-
home. Investigated using the existing client-side `pMark`/`PPERF` instrumentation
(`demo-engine.js`) plus reading the actual server punch flow (not guessed) - found 2 confirmed root
causes, both fixed without touching any security check:

1. **Server-side (the real "Verifying…" 3-4s cause)**: `punchService.js`'s Face B "adaptive wait" -
   the HTTP response to `POST /punch` deliberately blocks (`Promise.race`) for up to
   `SFACE_ADAPTIVE_WAIT_MS` waiting for the background SFace check, so the same response can carry
   the final verdict for the common fast case. This was `3000`ms - meaning the response itself could
   sit blocked for a full 3 seconds, directly matching your reported number. **This is a pure
   response-latency knob, never a security control** - the background SFace verify always runs
   fully regardless of this value; reducing it only changes how often the client gets the immediate
   verdict in the same response vs. seeing it update moments later as "pending". Cut to `500`ms
   (flagged as a deliberately conservative interim value - the real steady-state number depends on
   SFace per-frame timing on actual pilot hardware, ROADMAP B12's Xeon benchmark, not yet run).
2. **Client-side (the "Face Matched" screen hold)**: `fvSuccess`'s own `setTimeout` before auto-
   closing was hardcoded to `2200`ms in BOTH the real and demo-simulation punch paths - cut to `800`ms
   in both, matching your own target exactly.

**Confirmed NOT a bottleneck** (already correctly parallelized/optimized by earlier punch-speed
work, verified via `check-attendance-payroll-punch-perf-ui.js`'s own mocked-timing assertions,
re-run clean after this change): face-api model load (preloaded/memoized, never re-run at tap),
`getUserMedia()` (first call on tap, before the modal is even built), the one-time nonce fetch and
GPS fix (genuinely parallel with camera init, GPS reused from a warm background watch with zero
extra hardware round-trip). Cross-frame detection (`frameTarget:3`) was NOT touched - reducing it
would weaken the existing anti-spoof/identity check, which you explicitly said never to weaken.

**Before/after** (✅ = measured via this suite's own instrumented/mocked timing; the rest are
structural bounds from the fixed constants, not a real-phone measurement - that's still yours to do):

| Stage | Before | After | Source |
|---|---|---|---|
| Tap → camera/nonce/GPS all started | ~0ms gap (parallel) | unchanged | ✅ measured, `check-attendance-payroll-punch-perf-ui.js` |
| Tap → camera+nonce both resolved | tracks slower of the two (~300ms in the mocked test) | unchanged | ✅ measured, same suite |
| Server: adaptive SFace wait (worst case) | up to 3000ms | up to 500ms | constant change, `punchService.js` |
| "Face Matched" success-screen hold | 2200ms | 800ms | constant change, `demo-engine.js` (both paths) |
| **Worst-case total (client steps + full server wait + success hold)** | **~1s + 3000ms + 2200ms ≈ 6.2s+** (close to your own reported ~8s, plus real network/model time) | **~1s + 500ms + 800ms ≈ 2.3s** worst case; **much faster whenever SFace finishes quickly** | derived from the two fixed constants |

Tests: new static check in `check-attendance-payroll-punch-perf-ui.js` (success-screen hold ≤800ms,
never regresses to 2200ms, both call sites found) and a new regression guard in
`check-attendance-payroll-sface-verify.js` (`SFACE_ADAPTIVE_WAIT_MS <= 1000`). `FACE_SECURITY.md`'s
"Punch performance budget" section updated with the server-side component this item added. 2 new
`demo-engine.js` patches (180/180 demo-sync, byte-for-byte identical).

**Still open**: a real-phone measured number (the actual "tap→verified" wall-clock time on target
hardware) - this remains yours to do, as previously agreed; the fixes above are structural bounds,
not a substitute for that measurement.

All 4 items (C1/C4/C2/C3) are now done. 3x consecutive clean gate confirmed at `cab9a3a`,
`pilot-candidate-1` retagged there (local only, nothing pushed).

## Audit-to-SQL, durable retry, HR alert — 2026-12-16 (direct instruction, done in-session,
## before the final retag per your own explicit "aaj raate koro, retag-er age" instruction)

Your rule: "sob attendance-payroll audit event SQL-e jak - pilot_ap_ ar production ap_ dutotei,
pilot-gate na. Fire-and-forget na - SQL fail hole durable retry, 3 bar fail hole HR console alert.
Audit harabe na, user action fail korabe na." The earlier comp-off-only mirror (commit `dba0168`,
gated on `AP_PILOT_MODE=1`, pure fire-and-forget with no retry) is **superseded** by this - see
below.

**Root design**: `settingsAuditLog.js` (`src/aiAssistant/`) is shared by ~10 non-AP owner-settings
stores too - editing it directly was out of scope (per `apAuditSqlService.js`'s own header).
Instead, new `src/attendancePayroll/apAuditMirrorHook.js` WRAPS the exported
`settingsAuditLog.logSettingsAudit` reference from the outside (same "wrap the outer reference,
never the shared file's own body" convention `apBridgeWrite.js` already uses for demo-engine.js's
`persist()`/`saveOdr()`, just server-side at boot instead of client-side per page load) - every
call whose group starts with `attendance-payroll-` (confirmed: all ~22 real AP call sites already
use this prefix) also gets mirrored into SQL; every other group is completely untouched, zero
added latency. This covers EVERY AP audit event generically, not just comp-off - the earlier
comp-off-specific mirror call in `coLedgerService.js` is now redundant and was removed (would have
double-written otherwise).

**Durable retry**: new `src/attendancePayroll/sql/apAuditOutboxService.js` - every audit event
first gets a durable `audit_outbox` row (best-effort, fast, never blocks the real caller), then an
immediate delivery attempt (so the common/fast case never leaves a pending row at all). A failure
leaves the row `pending` for a background ticker (`apAuditMirrorHook.js`'s own
`startRetryTicker()`, every 2 minutes, overlap-guarded, started only in the always-on server) to
keep retrying. After 3 failed attempts a row is marked `failed` - never deleted, never silently
dropped - and counted by `countFailed()`. The mirror call itself is genuinely fire-and-forget from
the real caller's own point of view (not awaited) - found and fixed a real bug while testing this:
a SYNCHRONOUS throw from the mirror call (not just a rejected promise) would otherwise propagate
straight through a bare `.catch()` and fail the real caller's own await - fixed with an explicit
try/catch around the fire-and-forget dispatch.

**Not pilot-gated** - `apSqlClient`'s own `resolveTablePrefix()` already correctly resolves
whichever prefix (`pilot_ap_`/`ap_`/`test_ap_`) is configured; the earlier comp-off mirror's
`isPilotModeEnabled()` check was an unnecessary extra restriction, removed.

**HR console alert**: `GET /api/attendance/audit` (the existing Audit Trail route) now also
returns `outboxFailedCount` (best-effort, never breaks the real audit data if the outbox check
itself has an issue) - `apConsoleBridgeWrite.js`'s existing `refreshAudit()` captures it into a new
`AUDIT_OUTBOX_FAILED_COUNT` global (demo-engine.js), and `V.audit`'s own markup shows a red alert
banner above the audit table when it's above 0, same visual pattern as Reporting Head Override's
own unresolved-candidates alert.

**Real schema gap found and fixed**: `ap_audit` was DESIGNED in `001_schema.sql` (section 19) but
**never actually provisioned anywhere** by any runnable setup script - not even `test_ap_` - a
real, pre-existing gap (meaning the earlier comp-off-only mirror could never have actually written
a row to any real database). New `scripts/ap-audit-schema-setup.js` (prefix-generic from the
start - test_ap_/pilot_ap_/ap_ all safe, since both tables are brand new with zero existing data
at risk, unlike the 3 tables `ap-new-sql-schema-setup.js` deliberately keeps test_ap_-only) creates
`audit` + the new `audit_outbox` table. Added as a new pilot go-live checklist step
(`DEPLOY_NOTES.md`).

**Tests**: new `check-attendance-payroll-audit-mirror-hook.js` (11/11, fully deterministic/mocked -
prefix scoping, fire-and-forget incl. the synchronous-throw bug above, retry-ticker overlap guard,
idempotency), new real-SQL-only `check-attendance-payroll-sql-audit-outbox.js` (skips cleanly
without credentials, registered in `ap-real-sql-suite-runner.js`) covering the durable-retry/
3-failures/`countFailed()` behavior against a real `test_ap_audit_outbox`, a new success-path test
in `check-attendance-payroll-phase5.js` for `/audit`'s new `outboxFailedCount` field, and the 4 now-
obsolete comp-off-specific SQL-audit tests in `check-attendance-payroll-sql-write-path-remainder.js`
removed (behavior moved to the new generic hook). 2 new `demo-engine.js` patches (182/182 demo-sync,
byte-for-byte identical).

**Explicitly deferred to ROADMAP.md (C25)**: the pilot daily punch-timing summary log (p50/p90/max)
- per your own stated fallback ("same commit e, na hole after pilot") - kept out of this round so
its scope stayed focused.

**Still needed before this is live in pilot**: `scripts/ap-audit-schema-setup.js` has NOT been run
against `pilot_ap_` or `ap_` yet (only ever exercised against `test_ap_`, in CI) - the durable-retry
outbox means no audit data is ever lost either way, but the SQL mirror and its HR alert stay
perpetually behind until that one-time setup step runs.

## ESS UI theme layer, 2026-12-17 (direct instruction)

Colors/gradients/animations/icons only, copied byte-for-byte from the owner's own approved
`docs/attendance-payroll/design/attendx-full-demo.html` - no size/position/layout/spacing/logic
change anywhere, per direct instruction.

**Scope**: ESS only (`APP==='ess'`, employee + Manager mode). The HR console
(`APP==='console'`) uses a completely separate HTML shell
(`src/views/attendance-payroll-console.html` + `console-wi-theme.css`) and is structurally
untouched - `render()` already early-returns to `renderWI()` for `APP==='console'` before
reaching any of this round's edited lines, so every change below only ever executes in ESS mode.

**New file** `public/attendx-demo/ess-theme.css` - the navy/gold gradient + spinning `.ax-orb`
decorative rings + `.punch::before` breathing-ring animation + card/chip/quick-action color
rules, loaded by `src/views/attendx-demo.html` right after `demo.css` (never edits `demo.css`
itself). Includes a pure-CSS `body:has(#modal:not(.hidden))` rule that pauses the orb/punch
animations while the camera sheet (or any modal) is open, so the punch-speed budget is never
spent on decorative motion - no JS change needed.

**New route** `GET /api/attendx/ess-theme.css` in `src/attendxRoutes.js`, same no-auth static-asset
posture as the existing `/demo.css` route.

**`src/views/attendx-demo.html`**: added the new stylesheet `<link>`, and a static
`<div class="ax-orb ax-oh"></div>` inside `<header class="top">` (matches the reference file's own
static markup - not a `demo-engine.js` change).

**`public/attendx-demo/demo-engine.js`** (6 patches, ESS-only in practice):
1. `mDash()`'s `.mhero` hero card gains 3 orb divs (`ax-o3`,`ax-o1`,`ax-o2`, exact reference order).
2. Quick-action icons: Leave ✈ → plane line SVG (`#0A3E6E`), WFH 🏠 → house line SVG (`#0072BC`),
   Holidays 🎉 → star line SVG (`#D7262E`) - Attendance/Att. Card/Analytics/Payslip icons were
   already byte-identical to the reference, untouched.
3. Mobile dashboard title: `$('#title')` now shows `Alcove <span class="g">AttendX</span>` only
   when `isM()&&S.view==='dashboard'`, otherwise unchanged (`cur.l`) - every other view/role is
   unaffected.
4. Bottom nav (`BN.emp` only - `BN.mgr`/`BN.hr` stay exactly as the reference itself leaves them,
   plain emoji): ⌂▦✈☰ replaced with 22px `stroke="currentColor"` line SVGs.
5/6. The `pchip` face-match "✓" (both the today-card and mDash-hero occurrences) wrapped in
   `<span class="ok">✓</span>` for the theme's gold checkmark color.

**Tests**: `scripts/check-attendance-payroll-demo-sync.js` - 6 new approved-patch entries
(188/188, byte-for-byte identical). Full gate clean.

**Note on this commit's scope**: Late/Grace/OT Phase 5 (ROADMAP C23, the new report tabs) was
mid-flight in `demo-engine.js`/`reportsService.js`/`attendancePayrollRoutes.js`/
`attendanceEngine.js` when this theme work was prioritized ahead of it per direct instruction -
those files' C23 changes were deliberately kept out of this commit (temporarily removed from the
working copy via a hunk-level patch split while gating/committing the theme, then restored
uncommitted afterward) and remain paused, to resume separately.
