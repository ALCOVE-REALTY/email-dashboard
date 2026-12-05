# Attendance & Payroll / AttendX — Progress Report

Tumi 2-3 ghonta baire chhile, ei shomoy-e autonomously kaj kore giye sob kota item (1-6) shesh korechi, ordering-e. Kono push/merge-to-main/deploy hoyni. Branch: `feature/attendance-payroll`.

## Ki holo, kon order-e

### 1. main merge + full gate
SUBH-er production-incident hotfix (10 commit, `main`-e already push kora hoyeche tomar nijer go-ahead-e) ei branch-e merge kore diyechi — clean merge, kono conflict hoyni.
- Commit: `e820a69`

### 2. AP_TEST_WHATSAPP_ALLOWLIST
Shudhu Attendance & Payroll-er nijer WhatsApp OTP send path-e kaj kore (SUBH-er nijer send path-ke chhoye na). Unset thakle (ekhon production-e thakbe) kono change nei — shob employee-ke normal-i OTP jay. Set korle (local-e), shudhu allowlist-er number-e real send hoy, baki shob skip hoy (console-e log hoy, kintu dev-mode-er console OTP fallback thik-i kaj kore, tai login atke thake na).
- Commit: `8a6a881`
- `.env`-e local test-er jonno ekta value set ache (tomar nijer existing `SUBH_TEST_NUMBERS`): `AP_TEST_WHATSAPP_ALLOWLIST=917278793115`. Ei line-ta ami production deploy-e kokhono jabe na (ei repo-r `.env` file production-e separately configure hoy Alcove Deploy dashboard theke) — chaile local `.env` theke eta remove korte paro, kaj korbe thik-i, shudhu allowlist protection-ta off hoye jabe.

### 3. Local DEV MODE — OTP page-e test code dekhano
`requestOtp()`-er response-e ekta `devCode` field add korechi — SHUDHU takhon ashe jokhon `AP_LOCAL_STORE=1` AND `NODE_ENV` production na (same guard hishebe যেটা console-er "DEV OTP" line-o use kore). AttendX-er OTP screen-e ekta holud box dekhabe: "DEV MODE — test code: XXXXXX". Production-e eta kokhono ashbe na — test-e proven (production + AP_LOCAL_STORE unset dutotei `devCode === undefined` assert kora ache).

### 4. Spinner + disable + speed fix
Tomar report kora live bug: "Send code" ar "Verify" click korle kichu hoyni mone hoy, hotath porer page khule jay — karon `requestOtp()` REAL WhatsApp gateway call-er jonno wait korto response pathanor age. Ekhon:
- Real WhatsApp send BACKGROUND-e hoy (fire-and-forget), response sathe sathe jay. Proof: ekta test jekhane WhatsApp send-ta কখনো resolve-i kore na, tao `requestOtp` 200ms-er modhye response dey.
- Send fail hole, OTP screen nijei 1 second kore kore background status check kore ("otp-send-status" notun route), "Code could not be sent — tap Resend" dekhay.
- Sob action button (Send code, Verify, one-time-code Log in, Apply sheet-er Submit) — click korlei spinner ghore, text bodle jay ("Sending…"/"Verifying…"/"Submitting…"), button disable hoy. Kaj shesh ba error hole ager moto phire jay.
- 15 second-er beshi lagle (network slow), spinner bondho hoye "Network is slow — please try again." dekhay, button abar chalu hoy.
- Security kichu change hoyni: rate limit (3 wrong attempt → 10 min lock), 5 min expiry, 60s resend cooldown — shob ager moto.

**Measured timing** (local, warm cache): Verify → home screen full load (session + punch status + history + leave requests + leave balances, sob parallel-e) = ~0.2-0.9 second — already 1.5s target-er modhye. "Send code"-er real WhatsApp gateway call-er actual network delay (asol employee-ke kokhono na-WhatsApp korar constraint-er jonno) measure kora jায়ni — kintu fix-ta structural: EKHON r kono wait-i nei response pathanor age, tai gateway slow hole-o button r atke thakbe na.

**Duto pre-existing bug peyechi ei kaj korte giye, dutoi fix kore diyechi** (notun kichu na, kintu ei fix-er jonno dorkar chhilo):
- `axPhoneErr`/`axOtpErr`/`axOneTimeCodeErr`/`axPunchErr` — error message-gulo CSS class "hidden" (`!important`) carry korto, kintu JS shudhu `.hidden` property toggle korto — eta class remove korto na. Mane **kono error message-i kokhono dekhoyni** ekhon obdi (login page-e "Enter your mobile number" hok, ba wrong-code message hok) — screen-e kichu dekhabe na, শুধু page-tai stuck mone hoto। Ekhon classList diye fix kora, confirm kora (before/after dekhiyechi).
- `.env`-e `AP_TEST_WHATSAPP_ALLOWLIST` thaklei eta deterministic test-গুলো-teo leak kore jacchilo (`dotenv` shob test script-e load hoy), test-er nijer mocked gateway bypass hoye jacchilo. `testBootstrap.js`-e eta ekhon force-off kora hoy (ager theke-i `AP_LOCAL_STORE` ekhane force-off hoto, same convention).
- Commit: `7db3779`

### 5. Camera "Starting camera…" fix
Eta **age-theke-i thik kora chhilo** — notun kaj lagini. `public/js/attendx.js`-e already ache: 10 second timeout (face-api.js load ar camera dutotei), specific error message (permission denied / timeout / camera unavailable), ar Retry button. Kono commit lagini.

### 6. Design demo vs real — screenshot comparison
`docs/attendance-payroll/screenshots/`-e save kora ache (real login kore, HR-er "one-time code" diye, real home screen porjonto giye real screenshot niyechi — guess kori ni):
- `demo_mobile_390px.png` vs `real_home_mobile_390px.png`
- `demo_desktop.png` vs `real_home_desktop.png`
- `real_login_mobile_390px.png` (login screen)

**Findings:**
- Punch button-er color (gold vs teal) **bug na** — demo-r nijer CSS-e gold holo DEFAULT "Punch IN" state, teal holo "already punched out" state. Real app eta already thik-i port korechi (same gradient/shadow values). Ami prothome bhul bujhechilam, CSS porে confirm korechi eta thik ache.
- Mobile (390px)-e layout, card shape, spacing, punch button — shob demo-r kachakachi match kore.
- **Quick-action tiles mismatch:** demo-r mobile home SOBSHOMOY 7-ta tile dekhay (Leave/WFH/Attendance/Att. Card/Payslip/Analytics/Holidays, 2 row-e) — real app-e 4-ta ache (Leave/WFH/Outdoor/Payslip, 1 row-e). Attendance history, Attendance Card, My Analytics, Holidays — eigulor জন্য AttendX-e কোনো screen ekhono toiri hoyni। "Outdoor" real app-e ache (Phase 4-e build hoyeche) kintu demo-r tile list-e nei.
- **Desktop — boro finding:** demo-r desktop view mobile view stretch kora NOY — eta ALADA, onek richer layout (left sidebar nav, attendance calendar grid, "Action needed" card, leave progress bar, shift roster). Real AttendX-er desktop view shudhu mobile shell-take center kore dekhay, kono alada desktop layout nei. Handover doc nijei AttendX-ke "mobile-first app"/"nothing wider than 360px" bole describe korechhe — tai mone hocche eta kono miss-kora requirement na, AttendX শুরু theke-i mobile-only hishebe design kora hoyeche. Kintu eta ami nijer theke assume korini — niche "ki atke ache" section-e confirm korte bolchi.
- Commit: `0acc92e`

## Shob test pass hoyeche

Proti item-er por full automated gate (deterministic suites + headless UI check) chalano hoyeche, local commit-er age:
- Item 1 (merge)-er por: 67/67 suites pass (1-ta pre-existing flaky, unrelated — niche dekho)
- Item 2+3+4-er por: 67/67 suites pass
- Item 6-er por: 67/67 suites pass, clean (kono flaky-o na)

AP-specific notun/changed test suites, shob green:
- `check-attendance-payroll-phase3.js` — 42/42
- `check-attendance-payroll-dev-otp.js` — 22/22
- `check-attendance-payroll-dev-login.js` — 16/16 (unchanged, re-verified)
- `check-attendance-payroll-local-store.js` — 25/25 (unchanged, re-verified)

Pre-existing, unrelated flaky test (shudhu 1-bar dekha gechhe): `check-duplicate-send-incident.js` — ei whole session-e je 4-5 bar dekha gechhe, ager session-eo note kora hoyechilo. AP-র kono kichur shathe shomporko nei (different subsystem, on-disk persistence timing test). Fix kori ni — out of scope.

## Ki atke ache, ar keno

1. **AttendX desktop layout** — build kori ni. Karon boro: demo-r desktop view mobile view-er stretch na, ALADA sidebar-based dashboard. Eta banate hole notun design/layout decision lagbe, ar handover doc-e AttendX-ke "mobile-first" bola — tai eta ki AttendX-er scope-e chhilo kokhono, naki demo file-tar nijer ekta bonus/alternate view matro, seta tumi confirm korle thik hoy. Ami nijer theke build kori ni, karon eta ekta boro, separate decision — tomar explicit "ha koro" chara shuru korini.
2. **4-ta quick-action tile ekhono nei AttendX-e** — Attendance history, Attendance Card, My Analytics, Holidays. Eigulo nije-e notun screen banate hobe (shomoy lagbe, design lagbe). Jodi dorkar mone koro, bolo, ami phase-wise build korte pari — eita-o ekhon-i build kori ni, karon eta notun feature scope, quick CSS fix na.
3. **Holiday migration (§6b)** — ager plan-er ekta deferred item, এখনো run hoyni, karon real data-r upor change — tomar explicit "ok" chara kokhono chalabo na (ager-ei bola chhilo).

Ei 3-ta point chhara, item 1-6-er সবকিছু complete, tested, committed.

## Tumi ki ki test korte paro (local server, AP_LOCAL_STORE=1)

Local server chalu ache: **http://localhost:3000**

1. **AttendX login:** http://localhost:3000/attendx — phone number dao (real employee-r number), "Send code" chapo. Ekhon age-r moto hang na kore sathe sathe OTP page-e jabe. Holud box-e dev test code dekhabe (shudhu local dev mode-e).
2. Button-e click korle spinner ghurte dekhbe, "Sending…"/"Verifying…" text, button disabled thakbe.
3. Fakha number diye "Send code" chapo — ekhon "Enter your mobile number" error ta REALLY dekhabe (age dekhato na, bug fix hoyeche).
4. Wrong OTP code dile "Incorrect code. N attempt(s) left" error-o ekhon real-e dekhabe.
5. Login hoye gele home screen dekho — punch button gold (Punch IN), quick-action tile 4-ta (Leave/WFH/Outdoor/Payslip).
6. `docs/attendance-payroll/screenshots/` folder-e giye demo vs real screenshot pashapashi dekho, nijei compare koro.
7. HR console-er own-login (`/dev-login`, localhost-only) diye WI-তে dhuke Attendance & Payroll section-e giye dekho — Phase 1-6-er shob page already ache.

Kichu dekhte/test korte giye kono sommosya pele, amake bolo — kaj thamiye rakhini, pura 6-ta item-i committed obosthay ache tomar review-r jonno.
