# Attendance & Payroll / AttendX — Progress Report

Tumi baire chhile, ei shomoy-e autonomously kaj kore giye du-round-e total 13-ta commit korechi, ordering-e. Kono push/merge-to-main/deploy hoyni. Branch: `feature/attendance-payroll`.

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

Kichu dekhte/test korte giye kono sommosya pele, amake bolo — kaj thamiye rakhini, pura 13-ta commit-i committed obosthay ache tomar review-r jonno.
