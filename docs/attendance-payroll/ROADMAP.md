Checklist niche dilam. Age eta docs/attendance-payroll/ROADMAP.md-e HUBOHU save koro (commit koro) — porer session/compaction-e ekhan theke porbe. Tarpor ei order-e kaj koro.

A5 — Face punch flicker fix (baki angsho):
- "2-3 sec window" = EK attempt: window-e client 3-5 frame batch kore 1-2 bar server-e pathabe; cooldown (10 fail) + spoof counter shudhu window shesh-e +1, window-er bhitorer silent retry gona na.
- Sticky match: match/verified hole ek-du kharap frame-e status bad-e jabe na; fvSync-e fs1→bad instant flip na.
- "Unauthorized face found…" shudhu ~2-3 sec sposhto mismatch-er por.
- Verified hole camera overlay guidance hide (ekhon "Verified" + "Face not clear" eksathe dekhay — bug). "Verified" dekhiye punch atke thake (Cancel-e) — fix.

D23 — Device reset message: /attendx?reason=device-reset pele login page-e "Your device was reset by HR. Please log in again." (demo style).

D23b — AttendX profile sheet: "Demo sign-in" button-er jaygay "Logout" (session clear → login page); "Demo sign-in" production-e kokhono na. Approver text: HOD-1 ID thakle "Approver: <naam> (HOD)", na thakle "Approver: HR" ("no HOD set" soriye).

C14 — Console write-hooks (apConsoleBridgeWrite.js, demo-copy console; existing API reuse; prottek group-e afterWrite scoped refetch + spinner + server permission + audit + test):
  1. Shift rules: saveShift, delShift, saveGrp, delGrp, setAssign, bulkShift, restore (effective-from version)
  2. Holidays: addHol, delHol, renHol, typHol
  3. Office locations: addSite, delSite, setSite, setRad, setUnit, pinHere
  4. Face: fregSave, faceDel (descriptor only) + Matching settings (faceTh, livenessMode ai/ai_strict, spoofMode shadow/enforce; "Off" nei)
  5. Access: addHr, setHrRole, toggleHr
  6. Policy: setPol — strict whitelist + type/range validation + audit (unknown key → 400)
  (Done already: act, assignLeave, coAct, odrApprove/Reject/Notify, odaGrant/Revoke, cancel/resubmit, Add/Delete dept hidden, wish hidden. Group 7 - Payroll doStep/exports - moved to "Phase 2 (post go-live) - Payroll" at the end of this file, per the 2026-12 go-live scope decision below.)

C15 — REAL DATA ONLY (direct instruction, 2026-12) — Console + AttendX kokhono demo/sample data production-e dekhabe na:
  1. Sob data asol source theke: employee list/naam/code/designation/dept/company/location/DOJ = Employee Data (Google Sheet, read-only); HOD = HOD-1 ID; leave/WFH/outdoor/comp-off/punch/holiday/shift/office location/face = server store. Count/KPI/badge sob ei asol data theke hisab, kono hardcoded/demo number na.
  2. Demo-r nijer seed (sample employee ALC10xx, Priyanka Das/Arindam Saha ityadi, genSes/random punch generator, sample LEAVES/ODR/ODA/COAPP/HOL/SITES/GROSS, demo payroll number) production-e KOKHONO load/dekhabe na — bridge (apBridgeService.js/apConsoleBridgeService.js)-e demo-r global seed shob replace kora ache kina recheck, kono leftover thakle soriye dao. Fixture/demo data shudhu automated test-e (temp store), kokhono real store-e na.
  3. Local dev store (.local-store/attendance-test/store.json)-e jodi purono demo/test record thake: age ekta backup copy (store.backup-<date>.json) banao, tarpor list dekhao kon-gulo demo/test mone hochhe — amar explicit OK-er por-i soriye dao, nijer theke delete na. Amar nijer hand-e kora real test record (AR000356-er punch, face registration, amar banano holiday/office location) untouched thakbe.
  4. Asol data na thakle (jemon kono leave application nei) demo/sample data dekhiye fill kora jabe na — porishkar faka state dekhao: "No leave applications yet." ityadi, prottek list/table-er nijer moto.
  5. Check koro: console-preview ar AttendX-e kono demo naam/code/sample number ekhono dekhacche kina — screenshot + grep diye confirm koro (apBridgeService.js/apConsoleBridgeService.js-er templated output-e kono demo literal thakle), report-e list kore dao.

C16 — Demo-copy console-e approved patch (demo design-e): Device card (View/Reset), Flagged punches (Clear/Block/Unblock, cooldown + suspected soho). (Salary Master upload/edit moved to "Phase 2 (post go-live) - Payroll" at the end of this file - Payroll/Owner only, out of go-live scope per the 2026-12 decision below.)

**DEVICE MANAGEMENT SPEC (2026-12, direct instruction, supersedes/expands the
plain "Device card (View/Reset)" line above)** - a real page, not just a
button on Face Registration:

- Jayga: Attendance & Payroll -> "Device Management" (Face Registration-er
  pashe, ba V.faces-e alada tab). Access: shudhu HR/Owner, Manager/HOD na
  (same `gateOwnerOrFullAccess` as every other device-binding action today).
- Table (real Active-data employees only, never demo names - column labels
  match the Active-data header exactly: Employee_No/Employee_Name/
  Department): Emp code | Nam | Department | Device (model/OS, derived from
  the login's own user-agent) | Bind kokhon | Last login | Status (Active /
  Not bound / Blocked attempt last 7 din).
- Search (code/nam) + filter (Department, Status) + multi-select checkbox.
- Reset device: single + bulk. Confirm popup-e kar kar reset tar list +
  reason dropdown (Phone change / Phone lost / Phone repair / Other + note)
  mandatory. Bulk 10 jon-er beshi hole count type kore confirm. Reset =
  binding null + purono session revoke (existing resetBinding +
  revokeEmployeeSessions reuse; bulk = ek ek kore, prottek-ta alada audit
  entry, never one combined entry for the whole batch).
- "Blocked attempts" tab: kokhon, kon employee, reason (another-device /
  device-claimed-by <emp code>), pashe Reset button.
- Audit: ke, kake, kokhon, keno (reason/note) - every reset action, single
  or bulk.
- Empty state: "No devices registered yet."
- Face Registration-er purono "Reset device" button thakbe + a new link
  "Manage all devices ->" pointing at this page.
- Test coverage required: single reset, bulk reset, reason-missing blocked,
  manager role denied (403), audit entries correct, blocked-attempts list
  correct.
- Flagged punches UI (Clear/Block/Unblock + cooldown) stays its own separate
  tab/section - unchanged scope from the original C16 line above.

D24 — AttendX spinner (local helper + demo .spin): Send code, Verify, Apply (leave/WFH), Submit, Cancel, Resubmit, Outdoor request — disable + spinner, error-e enable + message.

C19 — Attendance & Payroll section-er LOOK = WI software-er baki menu-r moto: scoped theme layer (.ap-section) — font family/size, text color, card, button, input/dropdown, table, chip, spacing WI token-e. Demo HTML/JS/structure/content bodlabe na. WI-r baki page-e effect na.

PAKKA NIYOM (direct instruction, 2026-12) — C19-e NICHER PROPERTY-GULO Attendance & Payroll section-e WI software-er baki section-er (jemon Employee Data, Mediclaim) SOB-THEKE EXACT same hote hobe, WI-r nijer CSS/token reuse kore (notun value banano na):
  - Text size: heading/body/label/small — shob size WI-r nijer scale theke (ekta notun size introduce kora na)
  - Font family + font-weight
  - Text color (shob shade — heading, body, muted/label, link, danger/warning)
  - Button: height, border-radius, padding (primary/secondary/sm/danger shob variant)
  - Input/dropdown: height, border-radius, padding, border color, focus state
  - Card: padding, border-radius, border/shadow
  - Table: row height, cell padding, header style
  - Chip/badge: size, padding, radius
  - Spacing: gap/margin scale (section-to-section, card-to-card, field-to-field)
  - Desktop width: max content width/container same as WI-r baki page
  Demo-r (Alcove_AttendX_Employee_App.html / WI_Attendance_Payroll_Console.html) nijer kono size/style/spacing VALUE eije section-e reuse hobe na — shudhu CONTENT/FEATURE/FLOW (field, button, column, label, filter, click-flow) demo theke copy hobe, LOOK na. Kono notun CSS value/size hand-likha jabe na — shob WI-r existing token/class theke.

C20 — Acceptance: (a) feature/content parity — prottek view-e demo-r sob field/button/column/label/filter ache, click-flow result same (leave approve, WFH approve, leave assign, shift edit + effective-from, holiday add, office location add, face register, section access, payroll run, reports export, outdoor approve); (b) style-check screenshot — prottek view-er screenshot WI-r EKTA EXISTING PAGE-ER (Employee Data/Mediclaim) PASHE rekhe size milie dekhano — text size/font/color/button/input/card/table/chip/spacing/desktop width milte hobe (C19-er pakka niyom-er prottek property); 390px + 1440px, dutoi, docs/attendance-payroll/screenshots/style-check/. Kono ekta property na mile sheta FAIL — ager moto "close enough" accept na, EXACT match na hole fix kore abar screenshot. PROGRESS_REPORT-e table (view, property, match/FAIL, screenshot path).

Go-live checklist (direct instruction, 2026-12) — C21 mount-er AGE, real production use shuru korar age ei checklist pura koro:
  1. Live-er din FAKA thakbe (kono demo/test record na): punches, LEAVES (leave/WFH), ODR/ODA (outdoor), COAPP/comp-off ledger, LADJ (manual leave adjust), face templates, device bindings, punch blocks/flags/cooldown, calibration CSV, AP test audit log, SITES (office locations).
  2. THAKBE (real config, faka na): shift rules/policy (RV/SH/GRP/ASG — HR rule doc theke real setup), holiday list (SUBH-r purono holidaysService theke migration), POLICY setting (faceTh/livenessMode/spoofMode + payroll constants), section access grants (ap_section_access).
  3. Local dev store-er jonno ekta notun script: scripts/ap-reset-transactional.js — age ekta full backup (store.backup-<datetime>.json) banabe, tarpor shudhu #1-er list clear korbe, #2 (config) untouched thakbe; --dry-run flag dile shudhu "ki muchbe" list dekhabe, kichu muchbe na. Production Redis-e ei script KOKHONO chalano jabe na — AP_LOCAL_STORE=1 na thakle refuse kore. Production go-live-er jonno eta diye na — production-er jonno ALADA checklist + amar explicit OK + alada real backup lagbe, ei script shudhu local dev store-er jonno.
  4. Ami explicit bolle-i local-e eta chalabe — chalanor AGE --dry-run-er output amake dekhate hobe, amar OK na pawa porjonto real run na.
  5. Go-live-er age console-e ekta notun "Setup status" card (HR-er nijer checklist dashboard, apFaces/apLocations/apShifts-er moto nijer own view): office location (≥1 ache kina), face registered count / total employee, leave opening balance upload hoyeche kina (Excel import — ekhono na thakle eta notun kore banao: columns emp code, PL, SL, CL ityadi; Payroll/Owner only access, settingsAuditLog-e audit), shift assign coverage (koto % employee-r real shift assignment ache).
  6. MySQL (2026-12, direct instruction) — live-er AGE `docs/attendance-payroll/sql/000_drop_test_ap_tables.sql` diye shob `test_ap_*` table drop korte hobe (alcove_attendance production database-e local/test kaj-er jonno banano, go-live-e r dorkar nei). Real `ap_*` table-e production data migration/load shudhu amar explicit OK + ekta real backup soho - kokhono nijer theke na. Pilot-er `pilot_ap_*` table-o (nijer schema: `003_kv_schema_pilot.sql`) — pilot-er real employee-der data ALADA kore (explicit OK + backup soho) `ap_*`-e migrate/re-register kora-r POR, `docs/attendance-payroll/sql/000_drop_pilot_ap_tables.sql` diye drop korte hobe, go-live-er AGE.
  7. Main-e merge-er AGE regression check (2026-12, direct instruction): (a) SUBH - WhatsApp reply flow + ID request flow (own Aadhaar/PAN exception) manually re-tested, not just the automated suites; (b) WI-r baki section-gulo (dashboard, mediclaim, interview panel, ityadi - AP-r baire shob) staging/local-e click-test kora, not assumed unaffected just because AP-r file change bole mone hocche; (c) `git diff main...feature/attendance-payroll --stat` (ba merge-base-theke) diye AP-r BAIRE (non `attendancePayroll`/`attendx` path) kono file change thakle shei list-ta amake dekhano, explicit - merge-er age, every time, not just once early in the branch's life.
     - **7(a) status (2026-12-14):** ID-request-flow (own Aadhaar/PAN exception) sub-part already has strong automated coverage - `scripts/check-whatsapp-own-id-live.js` (run via `npm run check:live`), real Google Sheets data against a real employee, exercises `whatsappAssistant.decideAutoReply(...)` across tamper-protection/never-auto-list/third-person-phrasing/language-variants/audit-log-leakage. Deliberately excluded from the blocking gate (live-data check, per this repo's own gate-hardening rule - its pass/fail can drift for reasons unrelated to the change). The full WhatsApp reply-flow itself (a real inbound message round-trip) remains genuinely manual-only - no automated substitute exists or is planned for that part.
     - **7(b) status (2026-12-14):** confirmed gap - before this round, zero automated UI coverage existed for Dashboard/Employee Data/Interview Panel (`check-data-access-ui.js` covers a different SUBH-Settings sub-page only). New suite `scripts/check-wi-regression-smoke-ui.js` fills it - added to `UI_CHECKS` in `scripts/run-pre-push-checks.js`, runs every gate from here on. Deliberately scoped as a SMOKE check, not feature-complete: asserts each view becomes visible, its key real data-driven elements render from mocked API data, and zero new JS errors - each of these 3 views would need its own multi-day suite (like `check-data-access-ui.js`'s own scope) for full feature coverage, which this round does not attempt. Mediclaim and any other non-AP sections not covered by this new suite still need a manual click-test before merge.
     - **7(c) status (2026-12-14):** `git diff main...feature/attendance-payroll --stat` run with AP-path exclusions (`attendancePayroll`/`attendx`/`attendance-payroll.css`/`attendance-payroll.js`/`attendx.js`/AP docs+scripts) - 34 files changed, 3702 insertions, 309 deletions. Genuinely shared/core files touched (reviewed, not just listed): `public/hrAssistant.js` (+8), `public/workforce.js` (+36), `src/employeeService.js` (+21), `src/aiAssistant/settingsAuditLog.js` (+14), `src/localDedupeStore.js` (+17), `server.js` (+34), `src/whatsappPollScheduler.js` (+7) - plus expected AP-adjacent new files (models/*.onnx, new AP views/CSS/JS, new `scripts/check-attendance-payroll-*`/`ap-*` scripts, `scripts/check-whatsapp-own-id-live.js`, `scripts/check-git-tracked-deps.js`, package.json/package-lock.json, CLAUDE.md, .gitattributes, .gitignore). This list must be re-shown fresh right before the actual merge (branch will keep moving) - this is a snapshot, not the final pre-merge diff.

C21 — WI menu "Attendance & Payroll" → demo-copy console mount-er exact diff (file, line) AMAKE DEKHABE — anumoti chara mount na. Tarpor hand-built console unused (delete na).

A8 — Shadow mode: DONE (Round 29). Pilot-er por 1-2 soptaho-r data diye final threshold report.

Go-live scope decision (2026-12, direct instruction) — "Speed-up decision": go-live
covers attendance + leave/WFH/OD + face punch (B soho, server-side SFace async
verify queue) + device binding + HR console, mounted in WI. Payroll (C14 group 7 +
C16's Salary Master upload/edit) moves to Phase 2, AFTER go-live - the first month's
payroll runs manually in Excel instead. SQL driver/migration runs IN PARALLEL with
the pilot (see "Parallel rules" in CLAUDE.md for the one-time SQL-only sub-agent
exception this authorized) and must finish before full go-live, not before the
pilot starts.

Pilot setup (2026-12, direct instruction) — "Pilot SQL KV adapter-e, ekhon-er store-e
na kore, pilot_ prefix diye": pilot runs on the SAME generic SQL KV adapter (apKvSqlClient.js)
every ap_*Service.js already talks to via apStore.js, not Redis/Upstash/subh-store at
all, so no later Redis->SQL migration is ever needed for the pilot's own small
dataset (its own first real dry run of the real migration path, once SQL is ready
for everyone else). Env vars to SET in the Alcove Deploy dashboard for the pilot
container (names + value TYPE only - never a secret value here):
  - `AP_KV_SQL_ENABLED=1` (routes apStore.js's getClient() to the SQL KV adapter)
  - `AP_PILOT_MODE=1` (new structural guard, apSqlClient.js - refuses ANY other
    prefix while set, and refuses to combine with AP_LOCAL_STORE=1)
  - `AP_DB_TABLE_PREFIX=pilot_ap_` (must be exactly this string)
  - `AP_SQL_HOST` / `AP_SQL_PORT` / `AP_SQL_USER` / `AP_SQL_PASSWORD` / `AP_SQL_DATABASE`
    (the real alcove_attendance MySQL connection - same 5 vars production will use,
    just pointed at the same DB with these pilot_ tables already created via
    `docs/attendance-payroll/sql/003_kv_schema_pilot.sql`)
  - `AP_LOCAL_STORE` must stay UNSET (pilot is real usage, not a disposable local/test
    run - the guard throws if both are set).
Before go-live: pilot's real employees are migrated/re-registered into the real
`ap_*` tables (separate, explicit-OK step, own backup), then
`000_drop_pilot_ap_tables.sql` removes the now-redundant `pilot_ap_*` tables - see
the Go-live checklist's MySQL item above.

Phase 2 (post go-live) — Payroll:
  1. C14 group 7: Payroll doStep (run/lock) + exports (CSV, Payroll/Owner only, audit).
  2. C16's Salary Master upload/edit (Payroll/Owner only) - the rest of C16 (Device
     card, Flagged punches) stays in go-live scope, unaffected by this move.
  3. Re-run the C19/C20 style-check + acceptance pass for these two views once built,
     same EXACT-match bar as every other view - not relaxed just because this runs
     later.
  4. Re-confirm WB professional-tax slab sign-off (per the payroll demo's own source
     comment warning) before this phase's own go-live, same as the original plan
     already required.

SQL driver — IT-er company SQL database connect howar por (2026-12, direct instruction,
shudhu Subhodeep DB details dile shuru, nijer theke na):
  - 18-ta `ap_*Service` writer (shift-rules, holidays, office-locations, face-templates,
    departments, leave-requests, leave-ledger, outdoor-requests, outdoor-access,
    co-approval, device-binding, employee-auth, policy, payroll-runs, salary,
    punch-rejections, punch-flags, section-access) ekhon `settingsAuditLog.js`
    (Upstash-backed, shared capped-list helper) diye audit likhche — eta SQL migration-er
    AGE porjonto UNCHANGED thakbe, migrate kora hoyni ei round-e.
  - DB migration-er somoy: AP audit group-gulo (`attendance-payroll-*` prefix,
    `settingsAuditLog.js`) SQL-e sorate hobe — notun `ap_audit` SQL table, NO CAP (ekhon
    Upstash-e 10,000-entry cap ache, SQL-e shei cap thakbe na, poorna history rakha
    jabe). Migration-er por Upstash-e r kono AP data thakbe na — AP-r SOB store (audit
    soho) SQL-e thakbe.
  - Eta additive migration rule (CLAUDE.md "Owner data safety") mene hobe: SQL-e copy
    + verify, tarpor-i Upstash key(s) delete (immediate delete na, ager moto 30-din TTL
    rakha safe).
  - MySQL connect + schema DONE (2026-12, direct instruction): `alcove_attendance`
    (IT-confirmed PRODUCTION database, Subhodeep's own user, scoped to this one database
    only) - full 34-table schema (18 `ap_*Service` store + `ap_audit`) created under the
    real `ap_` prefix, AND a byte-identical `test_ap_` prefixed copy in the SAME database
    (IT confirmed no separate test database will be provisioned) - see
    `docs/attendance-payroll/sql/` (001_schema.sql / 001_schema_test.sql + matching
    000/002/999 pairs). Production `ap_*` tables are intentionally EMPTY (schema only, 0
    rows) - no production data loaded yet. `test_ap_*` tables hold Subhodeep's own real
    check data (never demo/fabricated), tagged `check_source='local-test'`.
  - `src/attendancePayroll/sql/apSqlClient.js` - the driver module itself, NOT wired into
    any `ap_*Service.js` yet (that switch is a separate, later, explicitly-approved step).
    Reads `AP_DB_TABLE_PREFIX` from env (`test_ap_` for local/test, `ap_` for production)
    and structurally REFUSES to resolve a mismatched prefix for the running context
    (`AP_LOCAL_STORE=1` + `ap_` prefix = refuse; not-local-store + `test_ap_` prefix =
    refuse) - same "structural safety over prompts" convention as the rest of this app,
    never just a comment/trust-based rule.
  - **Connection pool sizing for 100-concurrent punches (2026-12, direct instruction,
    noted now for when the SQL switch actually happens - `apSqlClient.js`'s current
    `connectionLimit: 5` is a placeholder, never load-tested)**: the real deploy
    container is 2 dedicated cores / 1GB RAM (IT-confirmed 2026-12-10), but a MySQL
    connection itself is cheap on the APP side (a few hundred KB per pooled connection,
    not meaningfully competing with the ONNX models' own ~93MB RSS measured for the
    face-recognition worker) - the real constraint is query COUNT and HOLD TIME, not
    raw connection memory. Critically, **a punch's own DB write must never hold a
    connection across the SFace async-verify wait** (the queue design this round - see
    B below) - the punch route does one quick INSERT (pending status) and releases the
    connection immediately; the background worker does one quick UPDATE when its
    verify completes, also brief. With queries this short, a pool in the 15-25 range
    (not literally "1 per concurrent user") should comfortably absorb a 100-person
    burst without exhausting the app container - starting recommendation:
    **`connectionLimit: 20`** for production, revisited with a real load test once
    actual query shapes exist and once IT confirms the DB server's own
    `max_connections` ceiling (unconfirmed as of this note - ask before raising this
    much further). This is a planning note only; `apSqlClient.js` itself is not touched
    by this note (not wired into any service yet, per its own file header).
  - Local audit no-op, FOUND this round: `settingsAuditLog.js` always targets the REAL
    production Upstash (`KV_REST_API_URL`/`KV_REST_API_TOKEN`), independent of
    `AP_LOCAL_STORE` - this local checkout's `.env` has neither configured, so every AP
    audit call (all 18 groups) has been silently no-op'ing locally (confirmed by querying
    3 real groups - all empty). Once the SQL migration below actually happens,
    `settingsAuditLog`'s AP groups move to `test_ap_audit`/`ap_audit` (plain SQL rows, no
    external REST credentials needed) - audit will then work locally too, for free.
  - Production go-live will need a SEPARATE, least-privilege app DB user (e.g.
    `attendx_app`) requested from IT - the real app should run under a scoped service
    account, never Subhodeep's own personal admin-level MySQL user this round's work used.
  - Ei section shudhu documentation — baki SQL driver-er kaj (ap_*Service.js file-gulo
    actually SQL-e switch kora) ekhono likha hoyni; eta notun, alada, explicitly-approved
    step hisebe hobe.
  - **First reference migration: holidays (2026-12, "Parallel rules - SQL driver/
    migration ONLY" round, done by the explicitly-scoped parallel worktree agent, not
    the main session)** - `ap_holidays`/`test_ap_holidays` picked as the simplest of
    the 18 `ap_*Service` stores (one small table, a trivial `date` primary key, no
    joins, no derived math) to prove the pattern before the other 17 follow in later,
    separate rounds. Built, all NEW files (the pre-existing `src/attendancePayroll/
    apHolidaysService.js` itself was deliberately left untouched - a shared-file change,
    listed back to the main session instead of edited directly, per this round's own
    isolation rules):
    - `src/attendancePayroll/sql/apHolidaysSqlService.js` - a SQL-backed module mirroring
      `apHolidaysService.js`'s own public surface exactly (same function names/argument/
      return shapes, same closed-pay-cycle guard via `payCycleService`, same
      `settingsAuditLog` group) so the eventual cutover at `apHolidaysService.js`'s own
      call sites is a require()-swap, never a rewrite.
    - `scripts/ap-migrate-holidays-to-sql.js` - the one-time Redis -> SQL copy: reads
      every record from the real `apHolidaysService.listHolidays()`, inserts into SQL via
      a single transactional `INSERT IGNORE` (idempotent - a date already in SQL is left
      untouched, never re-inserted or thrown on), verifies (count + sampled field compare)
      BEFORE touching Redis at all, then TTLs (never deletes) the old `ap-holiday:*`/
      `ap-holiday-dates` Redis keys to `migrationHelper.GRACE_PERIOD_SECONDS` (30 days) -
      same additive/verified/never-destructive/idempotent/logged shape as
      `migrationHelper.runAdditiveMigration`, adapted for a Redis-to-SQL (not Redis-to-
      Redis) move. Supports `--dry-run` (reads both sides, writes nothing). Refuses to
      run against production (`AP_DB_TABLE_PREFIX=ap_`) without BOTH `--confirm-production`
      and `AP_MIGRATE_PRODUCTION_CONFIRM=yes-migrate-production-holidays` set explicitly,
      on top of `apSqlClient.js`'s own structural local/test-vs-production guard.
    - `scripts/check-attendance-payroll-sql-holidays.js` - runs ONLY against
      `test_ap_holidays` (refuses outright, before opening any connection, if
      `AP_DB_TABLE_PREFIX` is ever anything but `test_ap_`); every row it writes is
      tagged with its own reserved `check_source`/date range and cleaned up by that exact
      tag at both start and end - never a `TRUNCATE` (that table also holds Subhodeep's
      own real `check_source='local-test'` check data, which this suite must never
      touch). With no real `AP_SQL_HOST`/`PORT`/`USER`/`PASSWORD`/`DATABASE` configured
      (confirmed: NONE are configured in the isolated agent worktree this round's work
      was done in - no `.env`/`.env.local` exists there at all) it SKIPS cleanly
      (`[skip]`, exit 0), same convention as a real-model check with no test API key -
      never fabricates a result. Genuine integration coverage against a real
      `test_ap_holidays` connection still needs to be run once real `AP_SQL_*`
      credentials are available (by the main session, or by a future round once given).
    - `apSqlClient.js`'s `connectionLimit` bumped 5 -> 20 per this same section's own
      note above (done directly - the one pre-approved shared-file change).
    - Not done this round (shared-file changes, listed back rather than made directly):
      wiring `apHolidaysService.js`'s own call sites over to
      `apHolidaysSqlService.js` is still pending, explicitly deferred to the main
      session's own judgment on timing/approval.
  - **Strategy pivot: generic KV adapter (2026-12, owner-approved, done by the same
    explicitly-scoped parallel worktree agent)** - "SQL sub-agent-ke generic
    KV-adapter strategy-te redirect koro (ap_kv + version/transaction;
    punches/leave/outdoor/audit normalized). Holidays-er kaj ja hoyeche reuse."
    Replaces "one bespoke SQL table + service per `ap_*Service.js`" (too much
    per-store work for 14 of the 18 stores, which are genuinely config-shaped) with
    ONE generic key-value SQL backend implementing `apStore.js`'s exact 8-method
    interface (get/set/del/mget/incr/sadd/srem/smembers), so those 14 stores need
    ZERO code changes - they keep calling `apStore.getClient()` exactly as today.
    Only the 4 genuinely high-volume/report-heavy stores (punches, leave_requests,
    outdoor_requests, audit) still get real normalized per-service SQL code against
    the EXISTING tables in `001_schema.sql` - NOT through the generic KV table.
    - New: `docs/attendance-payroll/sql/003_kv_schema.sql` /
      `003_kv_schema_test.sql` - two tables, `ap_kv` (`key` PK, `value` LONGTEXT,
      `version`, `expires_at`, `updated_at`) and `ap_sets` (`(set_key, member)` PK,
      `added_at` for insertion-order `smembers()`). Drop statements added to the
      existing `000_drop_ap_tables.sql`/`000_drop_test_ap_tables.sql`.
    - New: `src/attendancePayroll/sql/apKvSqlClient.js` - the 8-method client,
      written by reading `apStore.js`'s own `makeLocalClient()` directly and
      matching its reference semantics (including its documented lazy-expiry/incr
      quirks) exactly. `set(key, value, {nx, ex})`'s nx claim is ONE atomic
      `INSERT ... ON DUPLICATE KEY UPDATE` (not an explicit transaction) -
      `expires_at IS NOT NULL AND expires_at <= NOW(3)` evaluated by MySQL itself,
      inside the same statement that performs the write, so there's no read-then-
      write window for a second claimant. `incr()` similarly avoids any explicit
      transaction, using the `LAST_INSERT_ID(expr)`-inside-`ON DUPLICATE KEY UPDATE`
      idiom to return the exact post-increment value atomically.
    - **Two real, live bugs found and fixed only because this was actually
      load-tested against a real (disposable, local-only, never
      `alcove_attendance`) MySQL instance, not just reasoned about in comments**:
      (1) `incr()`'s first version used `SELECT ... FOR UPDATE` + a separate
      INSERT-or-UPDATE in an explicit transaction - individually correct, but
      ~25-30 simultaneous `incr()` calls on one brand-new key reliably HUNG the
      whole connection pool (many concurrent gap locks from the locking read, each
      then blocking on the others' INSERT intention lock - a classic InnoDB
      multi-party insert deadlock that exhausted the pool faster than the deadlock
      detector could unwind it). Fixed by dropping the transaction entirely for the
      single-statement `LAST_INSERT_ID` idiom above. (2) mysql2 enables the
      `CLIENT_FOUND_ROWS` protocol flag BY DEFAULT, which made MySQL's own
      `affectedRows` for `INSERT ... ON DUPLICATE KEY UPDATE` report 1 for BOTH a
      fresh insert AND a no-op update, instead of the documented 0-for-no-change -
      silently making EVERY simultaneous nx claim on an already-held key "win".
      Fixed with `flags: '-FOUND_ROWS'` added to `apSqlClient.js`'s own pool config
      (confirmed harmless to `INSERT IGNORE`/`DELETE`'s own `affectedRows`, used
      elsewhere in this driver, which are unaffected by this flag either way).
    - Real concurrency proof (not just a skip-cleanly structural test): since this
      sandbox has no `AP_SQL_*` credentials either (same as the holidays round
      above), verification used a temporary, disposable, LOCAL-ONLY MySQL instance
      (`mysql-memory-server`, installed only in the agent's own scratch directory,
      never added to this repo's `package.json`) running the real
      `apKvSqlClient.js`/`apSqlClient.js` files unmodified. Results: 10 trials of 25
      simultaneous `set(key, v, {nx:true})` calls on one brand-new key, and 10
      trials of 25 simultaneous nx calls on one already-expired key, EVERY trial
      landing exactly 1 winner; 5 trials of 25-30 simultaneous `incr()` calls on one
      counter producing exactly `{1..N}` with no lost updates/duplicates, every
      time; plus the holidays-parity sequence (below) matching byte-for-byte.
    - New: `scripts/check-attendance-payroll-sql-kv.js` /
      `scripts/check-attendance-payroll-kv-holidays-parity.js` - same `test_ap_`-only
      structural guard + skip-cleanly-with-no-credentials convention as the
      holidays round's own SQL check script; these are what re-proves the above
      for real in THIS repo's own `test_ap_kv`/`test_ap_sets` once real credentials
      exist - not yet run against them in this sandbox (none were available), only
      against the disposable scratch instance described above.
      `check-attendance-payroll-kv-holidays-parity.js` specifically proves step 2 of
      this round's brief: replays `apHolidaysService.js`'s own exact Redis call
      sequence (through `apStore.js`'s 8-method shape) against both the existing
      local-file client and the new generic KV-SQL client, asserting identical
      results - with zero changes to `apHolidaysService.js` itself.
    - The earlier bespoke holidays-only work (`apHolidaysSqlService.js`,
      `scripts/ap-migrate-holidays-to-sql.js`,
      `scripts/check-attendance-payroll-sql-holidays.js`) is now SUPERSEDED, not
      deleted - each file carries its own superseded notice pointing here. Kept as
      a working reference for "what a bespoke per-store SQL service looks like",
      not because it's still the plan.
    - `src/attendancePayroll/sql/apSqlClient.js` changed (same file the holidays
      round itself already modified for the connection-limit bump - a new file from
      THIS SAME parallel round, never one of the 5 shared files, so editing it
      directly is in scope): pool config now also passes `flags: '-FOUND_ROWS'`
      (see live bug #2 above).
    - **NOT wired into `apStore.js` yet** - the exact diff `apStore.js` needs to
      actually route through `apKvSqlClient` (a new `AP_KV_SQL_ENABLED=1` branch,
      checked before the existing `isLocalStoreEnabled()` branch, purely additive -
      byte-identical default behavior otherwise) is written out in this round's own
      final report for the main session to review and apply - `apStore.js` is a
      shared file and was not edited directly, per this project's isolation rules.
    - **Punches / leave_requests / outdoor_requests / audit - DESIGN ONLY, not
      implemented** (secondary priority, explicitly not rushed) - see
      `docs/attendance-payroll/sql/004_normalized_stores_DESIGN_ONLY.md` for why
      each of these 4 doesn't fit the generic KV table (report-heavy/date-range/
      aggregate queries the KV table structurally can't support well), a per-store
      sketch of the real table/query mapping onto the already-existing
      `001_schema.sql` tables, and which parts (e.g. `leaveRequestService.js`'s own
      balance/cap-math aggregate queries) are flagged as genuinely needing real data
      to verify correctly rather than being guessed at with no DB to check against.
    - **DONE, real-verified (normalized-stores round 1-4/4)**: all 4 - punches,
      outdoor_requests, audit, leave_requests - are now built as real SQL services
      (`src/attendancePayroll/sql/apPunchesSqlService.js` /
      `apOutdoorRequestsSqlService.js` / `apAuditSqlService.js` /
      `apLeaveRequestsSqlService.js`), each real-verified against the actual
      `test_ap_*` tables. See each one's own commit for details. NOT wired into
      any `ap_*Service.js`/route yet - same isolation convention as holidays/KV.
  - **Merge-readiness pass (2026-12, same parallel worktree agent, after real
    `test_ap_*` MySQL credentials became available in this worktree's own
    `.env.local`)** - re-ran every one of this round's 7
    `check-attendance-payroll-{sql-*,kv-holidays-parity}.js` suites for the
    FIRST time against a real connection (previous rounds' own "0 skipped"
    results only applied to `check-attendance-payroll-sql-leave-requests.js`,
    which force-sets `AP_LOCAL_STORE=1` itself for its own roster/ledger
    fixture needs and so was the only suite that happened to pick up the real
    credentials already present in `.env.local` - every other suite still
    needs `AP_LOCAL_STORE=1` set in the ambient environment to actually
    connect, by design, same structural guard as always):
    - All 7 pass clean against real `test_ap_*` tables when run with
      `AP_LOCAL_STORE=1` set: holidays 16/16, generic KV 29/29 (incl. the
      real concurrent nx-claim/incr proofs, now against THIS repo's own
      `test_ap_kv`/`test_ap_sets`, not just the earlier disposable scratch
      MySQL instance), punches 11/11, outdoor-requests 11/11, audit 12/12,
      leave-requests 31/31 (1 skipped - pre-existing, unrelated
      `./imageDecodeService` gap, not this round's code), kv-holidays-parity
      8/8 (confirmed byte-identical between the local-file client and
      `apKvSqlClient` for real, not just against the earlier scratch instance).
    - **Real bug found + fixed**: `check-attendance-payroll-kv-holidays-
      parity.js` was the one suite in this round that never got the
      explicit `process.exit()` fix the other 6 suites already carry (a
      real mysql2 pool's open sockets keep the process alive forever after
      `main()` resolves) - it always LOOKED like a clean skip before (no
      real credentials were ever available to exercise this path until
      now), so the hang was never actually observed. Fixed with the same
      `main().then(() => process.exit(...)).catch(...)` pattern; re-
      verified clean exit under an explicit timeout.
    - One isolated, non-reproducing flake was observed once in
      `check-attendance-payroll-sql-leave-requests.js`
      (`wfhApprovedRecordFor` boundary case) during a run that happened to
      coincide with the kv-holidays-parity hang above still running in the
      background against the same MySQL instance - 9 of 10 total runs since
      (across this pass) were clean. Not logged to `scripts/flaky-tests.md`
      (that file is explicitly scoped to the full `run-pre-push-checks.js`
      gate, which this isolated-worktree SQL suite is not part of yet) -
      flagged here instead as a watch item for whoever wires this suite
      into the real gate.
    - **Schema gap confirmed, still open**: the real production `ap_punches`
      table (created earlier, before `frame_consistency_max` was added to
      `001_schema.sql` in the punches round) almost certainly still lacks
      that column for real in `alcove_attendance` - `001_schema.sql` itself
      already has the fix, but the matching `ALTER TABLE ap_punches ADD
      COLUMN frame_consistency_max DECIMAL(6,3) NULL` against the actual
      production table has NOT been run (same as the punches round's own
      commit already flagged) - needed before punches ever cuts over to SQL
      in production. Not applied here (production DDL, main session's own
      call + explicit sign-off).
    - `apStore.js`'s own routing diff (the `AP_KV_SQL_ENABLED=1` branch) -
      this worktree branched before that diff was merged into
      `feature/attendance-payroll` (it landed there separately, 2026-12-11,
      as part of the strategy-pivot/pilot-mode work above) - confirmed
      byte-identical to this round's own version once merged back
      (2026-12-12), so no separate apply was needed.
  - **Deploy = single container (IT confirmed 2026-12-10 for the current deployment;
    re-confirmation of whether this ever changes is PENDING with IT as of this same
    date - Subhodeep asked again specifically to be sure before anything below relies on
    it further)** - no replica/load balancer, auto-scaling off, as far as confirmed so
    far. This is what makes an in-process mutex correct for a read-modify-write that has
    no natural single-atomic-primitive fix (see `policyService.updatePolicy` below) -
    **the moment replica/auto-scaling is turned on, a real SQL transaction/lock becomes
    MANDATORY before that change ships** (an in-process mutex only protects one process;
    a second replica has its own separate memory and would race against the first
    exactly as if no mutex existed at all).
  - **Read-modify-write race fix (2026-12, direct instruction, found live while testing
    C14 group 6)**: `policyService.updatePolicy` was a plain read-whole-blob → merge
    patch → write-whole-blob-back with no locking - two concurrent single-field saves
    (exactly the Policy page's own group-6 write-hook, two `setPol()` calls fired close
    together) could silently lose one of them (whichever call's write landed first got
    overwritten by the second call's merge of the now-STALE state it had already read).
    Fixed with an in-process promise-chain mutex in `policyService.js` - correct only
    because merging an arbitrary field-patch into a JSON blob has no single atomic store
    primitive that covers the whole operation, and because this is confirmed
    single-container today.
    - `deviceBindingService.js` (`checkDeviceAndMaybeBind`) - HIGH/security risk, a
      genuine check-then-act race (read "is this device/employee already bound", decide,
      THEN bind) that could otherwise let two concurrent logins both pass the "not yet
      bound" check and defeat the anti-buddy-punching device lock. **Fixed differently
      from policyService (2026-12-10, direct instruction - "ekhon-i atomic koro,
      store-level set-if-not-exists / compare-and-set, jeta multi-instance-eo kaj kore,
      in-process mutex na")**: the device-owner reverse index (`ap-device-owner:<id>`)
      is now claimed with a STORE-LEVEL atomic `SET ... NX` (`claimDeviceOwner`, via
      `apStore`'s `set(key, value, {nx:true})`, backed by the real `@upstash/redis`
      client's own NX option) rather than an in-process mutex - this is correct
      regardless of how many app instances are running, since the atomicity lives in
      Redis itself, not in this process's memory, so it needed NO dependency on the
      single-container confirmation at all. Locked with a genuine concurrent-2-login
      regression test (`scripts/check-attendance-payroll-phase3.js` - two simultaneous
      first-logins to the same brand-new device from two different employees via
      `Promise.all`; exactly one must win, the other must be cleanly rejected, never
      both silently bound) - also required adding `nx` support to `apStore.js`'s local
      file-backed test store (mirroring real Redis SET...NX semantics) since the real
      `@upstash/redis` client and the repo's fake-Upstash test server already both
      support it.
    - `payrollService.js` (`runStep`) and `ruleVersionEngine.js` (`applyRV`, which
      `applyObj`/`setAssignment`/`saveShift`/`savePolicy`/`bulkAssign`/`deleteShift`/
      `deletePolicy`/`deleteFromVersion` all go through) - HIGH risk, same routine
      "admin saves several fields in a row" read-modify-write shape that just bit
      policyService. **NOT YET FIXED (2026-12-10, direct instruction)** - pending IT's
      answer on single-vs-multi-instance deployment; only a PLAN exists so far (below),
      no code change. Unlike deviceBindingService's binary claim-or-not shape, these two
      merge an arbitrary patch into a shared JSON blob (`runStep`'s per-cycle
      `approvals`/`steps` object; `applyObj`'s per-version `shifts`/`policies`/
      `assignments` sub-object) - there is no single NX call that covers the whole
      critical section, so the fix shape genuinely depends on the deployment answer:
      - **If still single-container**: the SAME in-process promise-chain mutex pattern
        as `policyService.updatePolicy` - straightforward, same file, same shape.
      - **If multi-instance by the time this lands**: an in-process mutex is wrong here
        for the same reason it would be wrong anywhere else - instead, wrap the whole
        read-modify-write in a short-lived STORE-LEVEL lock using the SAME
        `SET ... NX` primitive `claimDeviceOwner` already proved out (e.g.
        `ap-payroll-lock:<cycle>` / `ap-ruleversion-lock`, claimed with a small `ex`
        TTL so a crashed holder can't wedge the lock forever, released with `del` in a
        `finally`); a claim failure returns a clear "another save is in progress, try
        again" error rather than silently racing. For `ruleVersionEngine.js`
        specifically, `applyObj`'s OWN outer pre-read (`listVersions()` → `base`/
        `changedKeys`/`goneKeys`, computed BEFORE it ever calls `applyRV`) must move
        INSIDE the same lock as the eventual write - today that diff computation
        happens outside any critical section, so even a correctly-locked `applyRV`
        alone would not fully close the race for `applyObj`'s own callers; the fix is
        to acquire the lock first, then do the diff read AND the write together as one
        locked operation (restructuring `applyObj` to pass its diff logic as the
        `mutateFn` `applyRV` already accepts, run under the lock, rather than
        precomputing it outside).
      Either way, this remains an interim fix only - see the SQL migration note below,
      which applies here exactly as it does to every other entry on this list.
    The SQL migration MUST STILL replace every one of these interim fixes (in-process
    mutexes AND store-level NX claims alike, plus every remaining same-class
    read-modify-write pattern found in this audit, listed below) with a real DB
    transaction + row lock (`SELECT ... FOR UPDATE`) or an optimistic version column
    (`WHERE version = ?` on the UPDATE, retry on 0 rows affected) - neither an
    in-process mutex nor a Redis-level NX claim is a permanent substitute for a real
    transactional lock once this app is on SQL. Services with this SAME pattern still
    deferred to the SQL switch-over (lower urgency - not single-blob/security-TOCTOU
    shaped, so the single-container confirmation makes these safe to leave as-is for
    now):
    - `sectionAccessService.js` (`upsertAccess`), `leaveRequestService.js`
      (`decideRequest` and its sibling update functions), `outdoorRequestService.js`
      (decide), `outdoorAccessService.js` (revoke), `employeeAuthService.js` (OTP record
      attempts/lock updates), `faceTemplateService.js`, `salaryService.js`,
      `punchFlagService.js` (block/unblock/clear/void) - MEDIUM risk, each keyed by one
      record's own unique id rather than one shared blob, so a collision needs two
      concurrent actions on the literal SAME record (less routine than the HIGH-risk
      group above, but the same unprotected read-modify-write shape underneath).
    - `coLedgerService.js` (`decideCoCredit`) - LOW risk: it fully overwrites the decision
      record rather than merging fields, so a race only picks whichever call lands last
      (an acceptable "last HR action wins" outcome for a single decision field) - its
      audit-log `before` snapshot can be stale under a tight race, not the stored value.
    - NOT affected (verified): `leaveService.js` (`balancesFor`) and `coLedgerService.js`
      (`buildLedger`/`availableBalance`) - both are pure derived reads computed fresh from
      the full ledger every call, never a stored running total that gets read-modified-
      written.

Tech rules (PERMANENT, direct instruction, 2026-12) — ei project-e je kono notun
library/model/service/dependency add korar age:
  - FREE + commercial use allowed (MIT/Apache 2.0/BSD-class license) + nijer
    server-e (self-hosted) chole — eta chara kichu add kora jabe na.
  - Kono paid API, SaaS, per-call charge, subscription, trial, ba
    "non-commercial/research only" / "research use only" license — EKHONO,
    KONODIN na.
  - Add korar AGE: license + cost (free/paid, per-call/flat/subscription)
    explicit confirm kore Subhodeep-ke bolte hobe — tarpor-i add kora hobe,
    nijer theke na.
  - Example (2026-12 face-match benchmark-e eije niyom follow kora hoyeche):
    InsightFace-er pretrained weight (buffalo_l/s, ArcFace-R100, AdaFace)
    non-commercial research-use only bole BAD — SFace+YuNet (OpenCV Zoo,
    dual Apache 2.0 code+weight) ar AuraFace (Apache 2.0 weight, kintu
    bundled detector-ta non-commercial bole shei detector-ta shudhu YuNet
    diye swap kore use kora) — eider moto license-e explicit confirm kore-i
    ragbe.

CPU safety rule (PERMANENT, direct instruction, 2026-12 — a real laptop hang
during the LFW face-match benchmark, which had to be manually killed, is what
triggered this):
  - Kono job shuru korar AGE, jodi ETA/estimate 10 minute-er beshi CPU lagbe
    mone hoy, Subhodeep-ke age bolte hobe — explicit "ok" chara chalano jabe na.
  - Emon kono heavy job (benchmark extraction, large-scale analysis, etc.)
    SHUDHU low priority (BelowNormal/idle process priority), 1 worker (no
    parallelism), AND a resumable checkpoint diye-i chalano jabe — kono ekta
    condition miss hole shuru kora jabe na.
  - Full pre-push gate (`node scripts/run-pre-push-checks.js`) ar kono heavy
    background job (benchmark/extraction/large analysis) EKSATHE kokhono
    chalano jabe na — ekta cholle onnota wait korbe, CPU contention duto-i
    nosto kore (ekta ETA barhiye dey, arekta-r pass/fail flaky kore tole —
    etai 2026-12-10-e policy-race bug dhorar age confusion toiri korechilo).
  - A crash/kill mid-run-er por, output file(gulo) (jsonl/checkpoint) abar
    use korar age integrity check koro — ekta process hang/kill houar shomoy
    crash-cascade-e bogus "failed" record write hote pare (live example:
    headless browser crash hoar por extraction script-er error-catch loop
    legitimately-notprocessed shob baki file-er jonno fake
    "detected:false" record likhe geche, real detection-failure na) — eigulo
    na chenle future resume shei file-gulo-ke "already tried, failed" bole
    forever skip kore jabe, which is wrong.

Niyom: prottek commit-e related suite + full gate 1x; prottek group shesh-e full gate 3x. Port 3000 server stop/restart korbe na (lagle amake bolo); test-e alada port + temp store/temp CSV. Push/deploy na. Prottek group shesh-e chhoto report.

## Pending work list (updated 2026-12-11, direct instruction) — order + ETA

SQL sub-agent status check (2026-12-11): **4/4 normalized stores done**, each its
own commit in the agent's worktree, "real verified w/ adversarial tests" -
`punches` (round 1), `outdoor_requests` (round 2), `audit` (round 3),
`leave_requests` (round 4) - plus the earlier generic KV adapter + holidays
reference migration. Not yet merged into `feature/attendance-payroll` (main
session's own job per the parallel rules - merge → full gate → commit).

**Branch-cadence note (2026-12-12, direct instruction)**: items 1-4 below (the
4 Bulk Assign/Reports screens) are each their own individual item, not a
numbered C14 "group" - the standing "3 consecutive clean full gate" closure
rule is deferred for them specifically, to be done ONCE, together, right
before the merge/push/deploy step (not after each one). Every item still got
its own related-suite + 1x full-gate-clean commit, per the always-applicable
per-commit rule.

1. ✅ DONE (`42585ba`) - **Shift/Policy Bulk Assign** (search/filter/checkbox-
   table/bulk-action-bar/confirm-popup/result/per-employee-audit, replacing
   per-row auto-save dropdowns) + the outside-location message fix, committed
   together.
2. ✅ DONE (`f99864e`) - **Leave credit Bulk Assign** (PL/opening-balance
   only; BL/ML stay single-employee; "Add (credit)" vs "Set opening balance"
   mode).
3. ✅ DONE (`829321b`) - **Outdoor Access grant Bulk Assign**, real overlap
   checking moved server-side (`hasOverlap`/`bulkGrantAccess`).
4. ✅ DONE (`1480764`) - **Reports "Punch site" column + Site filter**
   (pure UI, promoted from subtext).
5. ✅ DONE - Device Management's "Not bound" row Reset-button hide, bundled
   into item 1's commit.

**Device Management flaky-test fix (2026-12-12, direct instruction - root
cause + fix, not assumed)**: `check-attendance-payroll-console-write-bridge.js`
had been flaking intermittently (dmConfirmReset's real-reset check, then also
addHr()'s own check) across several of the gate runs for items 1-4 above.
Root cause (same class, 2 separate instances): a direct Node-side store read
(`deviceBindingService.getBinding`/`sectionAccessService.getAccessRecord`,
bypassing the browser/HTTP entirely) can resolve the instant the server's own
write lands - this can be BEFORE the browser has even finished processing
that same request's HTTP response and run its own `.then()` chain (closing
the modal / pushing to local `HRUSERS`). A one-shot snapshot read of the
client-side state right after the (fast) server-side poll resolved was
checking a completion signal that hadn't actually completed yet - worse under
real CPU contention (more parallel Chromium instances as this test file
grew). Fixed by polling BOTH sides' own real state independently (same
`pollUntil` helper, 5s budget each), never a fixed sleep or a one-shot read.
Proven: 8 consecutive solo runs clean (88/88 each) + clean under the full
gate's own real parallel load, twice.

Next, in this order (direct instruction, 2026-12-12):

6. **Face B — async SFace verify queue** (server-side queue, adaptive ~3s
   wait vs. "Punch recorded - verifying…", background fail → "Under review" +
   HR Flagged + alert, no auto-void; dual-template registration already
   built). ETA ~2-3 days.
   - **HR alert for this feature (2026-12, direct instruction) is the
     Flagged Punches console page + a red "N under review" count badge in
     the console - NOT a WhatsApp message.** WhatsApp notification for a
     flagged/under-review punch is explicitly deferred to Phase 2 (a daily
     digest, not a per-punch message) - "WhatsApp ekhon na (Phase 2 daily
     digest-e likho)." Build no per-punch WhatsApp send path for Face B
     until Phase 2 scope is actually started.
7. **Item A — Bulk photo registration** (multi-photo/zip upload, per-photo
   quality check + preview table, dual template register, CSV pass/fail
   report, progress bar). ETA ~1 day.
8. **FACE_SECURITY.md go-live items** (from the threat-model doc, priority
   order already confirmed): #4 server one-time nonce (no more client-trusted
   `attemptId`), #9 multiple-face-in-frame reject ("Only one face please"),
   #3 virtual-camera/desktop-punch block, #2 step-up liveness challenge wired
   into default mode for the borderline score band only, #5 basic GPS minimum-
   accuracy reject. ETA ~1.5-2 days total.
   - **#4 nonce - DONE (2026-12)**: `src/attendancePayroll/attemptNonceService.js`
     (same apStore convention as `challengeTokenService.js`) + a new
     `GET /api/attendx/punch/nonce` route, consumed single-use at the
     ROUTE layer (`attendxRoutes.js`'s `POST /punch`, before
     `punchService.recordPunch` is ever called - never threaded through
     `recordPunch`'s own signature, so none of its many existing direct-call
     tests needed any change). One fresh nonce per REAL submission (not one
     per `punchSheet()` window) - a `requiresChallenge`/`requiresBetterLight`
     resubmission is its own distinct real request and must itself never be
     replayable either. Client wiring is in `demo-engine.js` only (confirmed,
     2026-12 direct instruction: AttendX hasn't gone live yet, so
     `public/js/attendx.js`'s own `/api/attendx/punch` POST code is confirmed
     dead - see the note right below).
   - **`public/js/attendx.js`'s home/punch/attendance/analytics screens -
     CONFIRMED DEAD CODE (2026-12)**: the file's own existing comment
     (`checkSession()`, ~line 96) already said so - once a session exists, the
     user is redirected straight to `/api/attendx/app` (the real demo-engine.js
     app) before ever reaching these screens. `/attendx`'s LOGIN screen
     (same file) is still the real, active entry point - only the
     post-login screens (including this file's own separate `/api/attendx/punch`
     POST call) are dead. Not deleted yet (no live users to risk, but also no
     urgency) - a real cleanup pass (remove the dead screens, keep the login
     view) is a separate, later task, not bundled into FACE_SECURITY work.
   - **#5 GPS accuracy minimum (basic-only) - DONE (2026-12)**: new
     `policy.gpsMaxAccuracyM` (default 100m, a real POLICY SETTING per direct
     instruction - not a hardcoded constant, Owner/Full-access editable via
     `POST /api/attendance/policy`, same `MISC_POLICY_FIELDS` whitelist/audit
     as every other policy field) - `punchService.js`'s `recordPunch` rejects
     outright (friendly retry, never counted as a real attempt) when
     `accuracyM` is worse than the ceiling, BEFORE any geofence check runs -
     closes the gap where the existing `Math.min(accuracyM,50)` slack used to
     silently accept a wildly inaccurate fix. Every attempt's `accuracyM` is
     logged via the shared rejection-audit mechanism (pass and fail) per
     Subhodeep's own explicit condition, so the real per-site distribution can
     be reviewed during the pilot and the ceiling tuned from that data, not
     guessed once and left alone. Client (`demo-engine.js` only, same scope
     decision as #4): `getLoc()`/`fvSync()` get a pre-check that warns the
     employee and disables auto-punch BEFORE the scan even completes (reusing
     the same `allowed`/`tryAutoPunch` gate an outside-geofence fix already
     uses), and `confirmPunch()` gets a `gpsInaccurate:true` branch mirroring
     `invalidNonce`'s shape for the real server response - the server stays
     the sole authority regardless of any client bypass or stale value. The
     remainder of #5 (impossible-speed-jump check + IP capture/cross-check) is
     still Pilot-er por, unchanged from FACE_SECURITY.md's own scoping.
9. **SQL sub-agent status + merge plan**: merge the SQL sub-agent's 4
   normalized stores + KV adapter into this branch (full gate before commit,
   per the parallel
   rules), `pilot_ap_kv`/`pilot_ap_sets` + normalized `pilot_` prefix tables,
   prefix guard (`pilot_` only in pilot env, `test_ap_` only in test,
   `ap_` only in production - wrong prefix refused), pilot env var list (see
   below), pilot_* drop script for before go-live. ETA ~1 day.
10. **D24** (AttendX spinners), **go-live reset script + Setup status card**,
    **daily backup** (Sheet export/JSON), **regression check** (SUBH reply/ID
    flow + WI's other sections, click-tested in staging/local; a
    `main`-branch diff review for any file outside Attendance & Payroll).
    ETA ~1 day combined.
11. **C19 → C20 → C21** (style parity + screenshot acceptance across 14+
    sub-views, then the real WI menu mount). ETA ~2-3 days.

**Pilot-minimum** (items that must be done before the pilot can start,
flagged separately per direct instruction): **1, 2, 3, 4, 5, 9, and the
regression-check half of item 10** - items 6/7/8 (bulk photo registration,
async SFace queue, the FACE_SECURITY go-live hardening) and C19/C20/C21 are
NOT required to start the pilot, since the pilot runs on the CURRENT
(face-api.js, synchronous, shadow-mode-as-is) punch flow with real pilot
employees - those items harden the punch flow for the FULL population launch,
not the 5-7-person pilot itself.

Total go-live-scope ETA from here (superseded by the parallel-work plan
below, kept here for the original serial-order reference): **~1.5-2 weeks**,
SQL-merge and C19/C20/C21's screenshot-acceptance work being the two most
unpredictable pieces.

## Safety tag + parallel work (2026-12-12, direct instruction)

**Local-only git tag `safe-before-parallel-2026-12-12`** (annotated, NOT
pushed) created at commit `1c897ae` (the Outdoor Access collapse-bug fix -
the last clean, committed, fully-gated work before this parallel batch
started) - a rollback point to come back to (with Subhodeep's explicit OK)
if anything in the parallel batch below goes wrong.

**Parallel rules broadened** (direct instruction, this entry widens
`CLAUDE.md`'s "Parallel rules — SQL driver/migration ONLY" section, which
until now was a one-time SQL-only exception to the project's blanket
no-sub-agents rule) - **3-way split for the employee-app go-live push**:

- **Main session (Claude, this session)** - owns every shared/server file
  (`punchService.js`, `apStore.js`, `attendancePayrollRoutes.js`/
  `attendxRoutes.js`, `apConsoleBridgeWrite.js`, `faceTemplateService.js`,
  and anything else both agents' work would otherwise collide on). Order:
  (1) finish the in-flight batch - Leave overlay fix in `attendanceEngine.js`
  + the new Attendance Report feature + the Outdoor Access bulk-grant
  collapse-bug fix (already committed `1c897ae` - carried here as the
  pre-parallel baseline, not re-done); (2) Face B - async SFace verify
  queue + punchService wiring + "Under review" + HR alert; (3)
  FACE_SECURITY.md server-side items only - #4 server one-time nonce, #5
  GPS minimum-accuracy reject, #2 step-up liveness (server side); (4) merge
  BOTH agents' work (SQL + UI) into this branch, regenerate the demo-sync
  patch whitelist, run the full gate, commit - main session only, per the
  rule below.
- **Agent 1 (SQL)** - already running in its own worktree/branch, under the
  pre-existing narrow exception (unchanged scope): SQL driver + migration
  only. 4/4 normalized stores done (see above); next is getting the KV
  adapter + all 4 normalized stores merge-ready, `test_ap_*` MySQL tables
  only (never production `ap_*`), a merge plan + diff summary handed to
  main session - the agent never merges itself.
- **Agent 2 (UI)** - NEW, its own worktree/branch: D24 (AttendX spinners),
  Bulk photo registration UI (Item A - if a new server API is needed, the
  agent writes the interface/contract and hands it to main session rather
  than adding server code itself), FACE_SECURITY.md client-side items only
  (#9 multi-face-in-frame reject, #3 virtual-camera label + desktop-punch
  block), then C19 style-parity work. Touches ONLY its own feature's hunk
  in `demo-engine.js` each time (never another feature's lines), one
  commit per feature, any shared-server-file need is listed back to main
  session rather than edited directly.

**Standing rules for this 3-way split** (direct instruction):
1. At most ONE CPU-heavy job (full gate / a benchmark / a face-model run)
   running anywhere across all 3 sessions at a time - an agent runs only
   its OWN related suite day-to-day; the FULL gate runs only in the main
   session, and only right before a merge.
2. **Merge happens in the main session only** - merge an agent's branch in
   → run the full gate → commit on a clean pass, or revert the merge on a
   failed gate. Neither agent ever merges into `feature/attendance-payroll`
   itself.
3. Off-limits to both agents, same as always: port 3000, the real
   `store.json`/production DB, `git push`, merging to `main`, deploying.
4. Each agent reports a short status twice a day (what's done, what's
   left, any blocker) - not a running narration, two checkpoints.
5. **C21 (the real WI menu mount) - its diff is shown to Subhodeep BEFORE
   it's applied**, not folded silently into a routine commit.

**Revised total ETA** (parallel, superseding the serial ~1.5-2 week figure
above): main session's own queue (Leave overlay + Attendance Report, Face
B, FACE_SECURITY server items, then the 2 merges + final gate) is
~4-5 days; Agent 2's queue (D24 + bulk photo UI + FACE_SECURITY client
items + C19) running concurrently is ~3-4 days; Agent 1's SQL merge-ready
handoff is largely already done, finishing in ~1 day. Critical path is
main session's own sequential work plus the 2 merge/gate passes at the
end (not fully parallelizable, since both agents' work lands through main
session one at a time) - **~5-6 days to the same go-live-scope finish
line**, down from ~1.5-2 weeks serial, with C19/C20/C21 screenshot-
acceptance remaining the least predictable single piece.

## Scale note - page-load templating cost at real headcount (2026-12, flagged per
direct instruction - "ekhon fix na", not a blocker for go-live, just written
down before it's forgotten)

`apBridgeService.buildPunchesFor`/`apConsoleBridgeService.buildTemplatedConsoleScript`
pull up to 500 punch records PER employee (`punchService.listForEmployee(empCode,
{ limit: 500 })`), for every employee in scope, on EVERY page load of the employee
app or the console - the console's own scope can be the FULL active roster (Owner/
Full access). At real headcount (500 employees x a month or more of real punch
history each, two punches/day), this is a meaningfully heavier per-request payload
and server-side JSON-stringify/regex-template cost than today's test fixtures ever
exercise - nothing has actually been measured against real production-scale data
yet, so this is a flagged risk, not a confirmed regression.

Before go-live, decide one of:
1. **Date-window the bridged punches** - only the current pay cycle + the
   previous one (matches how Reports/payroll already reason about "in force"
   data), rather than a flat `limit: 500`.
2. **Pagination/lazy-load** - template only a small recent window up front, with
   the demo's own existing views (Overview/calendar) lazy-fetching older months
   via a real route instead of expecting everything already in-memory.

Either option needs its own impact check before being built (it touches
`buildPunchesFor` and `buildConsoleEmps`'s callers, i.e. every view that reads
`PUNCHES` - `getDaysRaw`'s own `const real=PUNCHES.some(...)` check in particular
needs to keep working correctly for a date outside the bridged window). Tracked
here so it isn't rediscovered cold during a real go-live load test.

## FULL GO-LIVE LIST (2026-12-13, direct instruction - supersedes the 2026-12-11
"Pending work list" above as the live tracker; that list is kept as history, not
deleted)

Status snapshot at time of writing (confirmed via `git log` + source checks, not
just this doc's own prose, since several sections above had gone stale):
**already DONE and merged into `feature/attendance-payroll`** - C14 groups 1-6
(Shift Rules/Holidays/Office Locations/Face+Matching/Access/Policy write-hooks),
C15 (real-data-only + Audit Trail), C16 (Device Management), D23/D23b, D24
(AttendX spinners/background-sync surface), Item A (bulk photo registration),
Face B (async SFace verify queue, full client+server+Flagged-punches+"Under
review"), FACE_SECURITY #3/#4/#5(basic)/#9, the production `debug-flags` 404
hardening, dual-template SFace single+bulk registration, the 4 SQL normalized
stores + generic KV adapter + pilot SQL KV-adapter setup (merged, `AP_KV_SQL_ENABLED`
flag default OFF), Bulk Assign items 1-5, Attendance Report, Leave-overlay fix,
Outdoor Access collapse-bug fix. **`FACE_SECURITY.md`'s own Summary table was
checked and fixed this round (2026-12-13, done, not just flagged)**: #4 (nonce)
was actually DONE, table said MISSING - fixed. #1 (SFace) is genuinely NOT fully
done - the PRIMARY punch-accept/reject match is still face-api.js
(`verifyMatchBestOfN`/`policy.faceThreshold`); SFace only runs as the async Face B
secondary/background check so far - groundwork (dual-template registration, SFace
embedding compute) is banked, making the eventual full swap cheaper, but the swap
itself is still PLANNED, table corrected to say so precisely instead of claiming
done.

### A. Pilot-blocking (must finish before the 5-7 person pilot starts)

**Refreshed 2026-12-17** (direct instruction - this whole table had gone stale; every
"DONE" row below is backed by an actual commit hash, not re-asserted from memory).

| # | Item | Status | Owner | ETA |
|---|---|---|---|---|
| A1 | Worktree rebase (Agent 2/UI onto current `feature/attendance-payroll`) | **RESOLVED, moot (2026-12-18)** - verified by commit-message grep across all branches: C19/C20's real content already landed on `feature/attendance-payroll` long ago under different hashes (`5f6c369`/`597f108`) than the ones still sitting in the stale `worktree-agent-ui-2026-12-12` branch (`5972781`/`c6ce609`/etc, 100 commits behind `feature/attendance-payroll`, 8 ahead - true divergence, not a simple rebase). That worktree's own C21 commit (`52195af`, "analysis only, not implemented") is also superseded - C21 (WI menu -> `/api/attendance/console-preview`) is already implemented and live on `feature/attendance-payroll` (`public/workforce.js:497-503`), confirmed working in production via this session's base-path fix. **No rebase needed - the stale worktree/branch is a candidate to discard, not merge from** (not deleted without an explicit OK, since it may still hold other not-yet-landed work worth checking first) | Main | 0 - resolved |
| A2 | SQL real connectivity test - IT's actual MySQL, from the real office network (not just remote/test creds) | DONE 2026-12-15 - confirmed from the office network, round-trip write/read/delete against `test_ap_kv`/`test_ap_sets` clean, ~33ms avg latency laptop->DB | Main (+ IT) | 0 - done |
| A7 | MySQL source-of-truth: normalized SQL tables, `ap_daily_attendance` recompute wiring, SQL views, daily `pilot_ap_*` backup | **DONE for the 6 tables genuinely wired into live code** - `ap_daily_attendance` table+service (`3f1159f`), full normalized schema/4 views merged (`1ab4e71`), recompute-trigger wiring for punch (`a146134`)/leave+WFH (`bf1e341`)/outdoor+comp-off-decide+rule-version (`94d02f0`), audit-to-SQL mirror + durable retry (`a8f1f01`, 2026-12-16/17). Pilot schema for these 6 tables + 4 views: `scripts/ap-pilot-full-schema-setup.js` (2026-12-17, not yet run against real `pilot_ap_`). **comp_off/device_bindings/face_registrations/holidays SQL services exist (merged in `1ab4e71`) but are NOT wired into any real read/write path** - see the new "SQL wiring before go-live" section right below this table for the itemized, corrected status of each (an earlier report's "built and merged" phrasing for these was misleading - merged ≠ wired) | Main | done (6-table scope); see below for the rest |
| A3 | Pilot deploy - set the 6 `AP_*`/`pilot_ap_` env vars in the Alcove Deploy dashboard (names only, never a secret value from this session), confirm container boots against `pilot_ap_*` tables | NOT STARTED (depends on A2, done) | Subhodeep (env vars) + Main (verify) | 2-3 hrs |
| A4 | Pilot data backup - `pilot_ap_*` lives in MySQL now | **RESOLVED, contradiction cleared 2026-12-17**: `src/attendancePayroll/apPilotSqlBackupService.js` already exists, is already wired into the daily scheduler (`whatsappPollScheduler.js:797`), and already defensively attempts all 11 normalized table names - an earlier report's "11/11 passed" meant its OWN deterministic/mocked TEST SUITE passed 11 assertions (`check-attendance-payroll-pilot-sql-backup.js`), NOT that 11 real tables had real pilot data being backed up (they didn't exist under `pilot_ap_` at all until A7's schema-setup script, above). Once `ap-pilot-full-schema-setup.js` runs, this SAME existing backup code starts capturing the 6 wired tables' real rows automatically - no further code change needed. The OTHER Upstash-only data (device_bindings/face_registrations/holidays/comp_off - see the new section below) stays covered by the existing, already-scheduled, prefix-agnostic full-keyspace-SCAN backup (`src/aiAssistant/fullStoreBackupService.js`, confirmed by reading its own `exportFullStore()` - a true Redis SCAN, no per-feature filtering, so it backs up every AP key regardless of SQL wiring status) | Main | 0 - resolved, no code gap found |
| A5 | SUBH/WI regression check (per the Go-live checklist item 7: SUBH WhatsApp reply+ID flow manual retest; WI's other sections click-tested; `git diff main...feature/attendance-payroll --stat` outside the AP path shown to Subhodeep) | Still needs a FRESH re-run right before the actual `main` merge (standing rule, not a one-time checkbox) - last confirmed pass predates this session's own many commits | Main | 0.5 day, right before merge |
| A6 | Setup status card (office location count, face-registered %, shift-assign coverage) - recommended before trusting 5-7 real people's setup, not a hard blocker | **DONE (`60a5586`, `933d126`, 2026-12-18)** - card added to the demo-copy console hub (`hubHTML()`/`setupStatusCard()`, Owner/Full access only, matching `gateView 'apSetup'`'s own posture), lazy-fetched from the already-real `GET /setup-status`. Found+fixed 2 real bugs while building it: a reentrant `render()` call (triggered from within `hubHTML()` while `render()` was still mid-build) and a `render()`-crash-after-success-fetch state-corruption bug (`.finally()` fix). 18/18 new UI suite (`check-attendance-payroll-setup-status-ui.js`), demo-sync patch #202 | Main | 0 - done |
| A11 | Punch speed fix - parallel getUserMedia/GPS/nonce, model preload, regression-guard UI test | **DONE** - `3417834` (parallel punch flow), `cab9a3a` (item C3 follow-up: cut the 3s server-side SFace adaptive-wait + 2.2s success-screen hold) | Main | 0 - done |
| A12 | Bug-fix: SFace verify queue retry redesign, employee never sees verify status/face score, HR-reject -> ESS message + recompute, Check-in/Check-out label rename | **DONE** - `dd83f04` (queue retry redesign), `2a35fc0` (privacy fix - no verify status/score in ESS), `17c47ae` (Check-in/Check-out label rename + shared time formatter), `202193f` (item C4 follow-up - remaining missed labels) | Main | 0 - done |
| A13 | Full real ESS Manager-mode approval wiring | **DONE** - `a20901a` (effective-approver service + 4 real ESS routes + self-approval/effective-approver enforcement), `913a684` (override-aware bridged approver + real decide calls), `ff01270` (Reporting Head Override console screen), `0547822` (dynamic Reporting-line subtitle + override-inactive alert), `09de5c6` (fixed a silent write-failure swallow), `4a826d4` (Department HODs console redesign), `99cafd9` (HOD-inactive vs HOD-not-found distinction), `8b28bea` (end-to-end approval-rule tests) | Main | 0 - done |
| A14 | Live base-path bugs (production `/p/workforce-intelligence` prefix): WI menu A&P link, AttendX Home page, and the console's own bootstrap script-loads all used a plain JS property-write (`s.src=`/`location.href=`) or a plain `res.sendFile`, neither of which `basePath.js`'s attribute-rewriter/runtime-shim can reach | **DONE (2026-12-18)** - `6ce9f58` (fix, 5 locations + 1 proactively-found same-class bug), `34fd411` (new 3-guard static check + prod-like E2E suite, `check-attendance-payroll-base-path.js`), `767f80b` (fixed a pre-existing phase3 test gap the fix's own `res.sendFile`->`sendHtml` switch surfaced). 3x gate clean, tagged `pilot-candidate-4` | Main | 0 - done |

### A7-followup. SQL wiring before go-live (25 Jan) - itemized, corrected status
(2026-12-17, direct instruction: "ager report e 'built and merged' bola chhilo - sothik
status lekho" - each row below reflects an actual grep of every real require() site,
not a guess)

| Table/feature | SQL service file | Real app wiring status |
|---|---|---|
| `comp_off` (the CREDIT itself - amount/expiry/FIFO) | `apCompOffSqlService.js` | **Wired** (`a2459bf`, 2026-12-17, ROADMAP C24) - `coLedgerService.decideCoCredit` mirrors every decision into SQL; new nightly sweep (`apCompOffNightlyGenerateService.js`) generates the Pending row per earning day |
| `device_bindings` (+ `device_owners`) | `apDeviceBindingsSqlService.js` | Service exists, merged (`1ab4e71`), tested in isolation - **NOT wired** anywhere in real app code. Device bindings/resets stay Upstash-only |
| `face_registrations` (metadata ONLY - never the face template/photo, by design) | `apFaceRegistrationsSqlService.js` | Service exists, merged (`1ab4e71`), tested in isolation - **NOT wired** anywhere in real app code. Face registration metadata stays Upstash-only (the actual template/descriptor is NEVER meant to reach SQL at all, per `FACE_SECURITY.md`) |
| `holidays` | `apHolidaysSqlService.js` | Service exists, tested in isolation - **NOT wired** anywhere in real app code. Holiday master stays Upstash-only |
| `section_access` | (no SQL service built yet) | Not started. HR console access tiers stay Upstash-only |
| Shift/policy/rule-versions (`rule_versions`/`shifts`/`shift_policies`/`shift_assignments`) | (no SQL service built yet) | Not started. Shift Rules config stays Upstash-only |
| Payroll (`payroll_runs`/`payroll_steps`/`payroll_approvals`/`payroll_exceptions`/`payroll_employee_results`/`payroll_variance`), `otp_codes`, `onetime_codes`, `emp_session_epochs`, `punch_blocks`, `punch_face_locks`, `salary_revisions`, `leave_types`, `leave_ledger`, `co_approvals`, `office_locations`, `department_overlays_legacy` | (no SQL service built for most; design-only in `001_schema.sql`) | Not started / design-only. All stay Upstash-only |

None of the above is pilot-blocking by itself - `fullStoreBackupService.js`'s existing
full-keyspace Upstash backup already covers every one of these (confirmed, not assumed -
see A4 above), so none of this data is at risk of being lost even while unwired. Wiring
each is its own, separately-scoped future task, done once (and only once) there's a real
reason to query it from MySQL rather than Upstash - comp_off (C24) is the only one with
an actual deadline (before 5 Jan) today.

**`pilot-candidate-1` retag condition**: A11 + A12 + A13 + A7 (6-table scope) all
committed, each with its own clean full gate, THEN 3 consecutive clean full gates, THEN
move the tag (local only). **Done 2026-12-17** - tag points to `a8f1f01`. Late/Grace/OT
Phase 4-5 (section C below) are explicitly AFTER pilot, before the 5 Jan parallel run -
they do NOT gate this retag, and did not gate the actual retag above.

**Remaining before pilot actually goes live**: A3 (env vars, Subhodeep), A5 (fresh
regression check right before merge), A6 (optional), running
`ap-pilot-full-schema-setup.js` + `ap-pilot-sql-setup.js` against real `pilot_ap_`,
real-SQL suite run against `pilot_ap_`, bulk face registration, merge to `main` + deploy.
See `DEPLOY_NOTES.md`'s "Pilot go-live checklist" for the full ordered list.

### B. Not pilot-blocking, but needed before FULL go-live

| # | Item | Status | Owner | ETA |
|---|---|---|---|---|
| B1 | C19 (style-parity gap list + fix, per-view, no sign-off needed) → C20 (screenshot acceptance, exact-match bar) → C21 (WI menu mount, diff shown to Subhodeep before applying) | **DONE, different path than planned (2026-12-18)** - C19/C20 content merged to `feature/attendance-payroll` under `5f6c369`/`597f108` (not via the `worktree-agent-ui-2026-12-12` branch, which went stale/diverged - see A1); C21's WI menu mount is live (`public/workforce.js:497-503`), confirmed working in production via the base-path fix session | Main | 0 - done |
| B2 | FACE_SECURITY #2a - step-up challenge wired into default mode, borderline band only | **CLOSED/SUPERSEDED (2026-12-13)** - researched before coding, found the Round 29 majority-vote redesign already replaced the single avg-score band this plan needed; asked Subhodeep how to redefine "borderline" for the new model - decision: majority-vote + shadow/enforce flagging already IS the borderline handling, no new code. `FACE_SECURITY.md` updated to reflect this. | Main | 0 - closed |
| B3 | FACE_SECURITY #10 - Mask/sunglasses detection | MISSING | Main | 4-5 hrs |
| B4 | FACE_SECURITY #12 - Registration quality gate, 3-angle flow | PARTIAL | Main (or Agent 2 if C19 finishes first) | ~1 day |
| B5 | FACE_SECURITY #16 - Attack regression suite, index + finalize | PARTIAL (ongoing) | Main | 2-3 hrs |
| B6 | FACE_SECURITY #17 - Weekly metrics (minimal go-live version; real alerting is post-pilot) | MISSING | Main | 3 hrs |
| B7 | FACE_SECURITY.md Summary table refresh (#1/#2a/#4 stale rows) | DONE (2026-12-13) | Main | 0 - done |
| B8 | SQL full production switch - migrate pilot's real employees into real `ap_*` tables (separate explicit-OK step + backup), drop `pilot_ap_*` (`000_drop_pilot_ap_tables.sql`), wire the 18 `ap_*Service.js` modules' `require()`-swap to the SQL-backed versions, flip `AP_KV_SQL_ENABLED=1` for production | Adapter built+merged; NOT wired/switched; migration not run | Main (+ Agent 1/SQL if still active, else absorbed into Main) | 0.5-1 day + explicit OK |
| B9 | Leave opening balance Excel import (new upload endpoint: emp code/PL/SL/CL columns, Payroll/Owner-only, `settingsAuditLog` audit) - needs a license/cost check on an xlsx-parsing library first (Tech rules) | BACKEND DONE 2026-12-14 - `exceljs` already a vetted dependency (MIT, already used by `salaryFileService.js`/`reportExport.js` - no new library, no cost). Real columns are PL/ML/BL (the only types `leaveService.js`'s own ledger ever credits - SL/CL don't exist in this app's real leave-type catalog; "PL, SL, CL ityadi" read as the general shape, not literal codes). New `leaveOpeningBalanceFileService.js` + `leaveService.validateOpeningBalanceBatch`/`importOpeningBalanceBatch` (delta-against-real-balance, same idea as the console's existing single-employee "Set opening balance" action) + 3 new `/api/attendance/leave-opening-balance/*` routes, same Owner/Full access/Payroll only gate as that existing action (verbatim, not a new rule). `setupStatusService.js`'s Setup status card now tracks real coverage instead of the old `tracked:false` placeholder. New suite `check-attendance-payroll-leave-opening-balance.js` (20/20), `check-attendance-payroll-setup-status.js` updated. **UI trigger (upload button/modal) deliberately NOT built into the hand-built console** - per the 2026-12-14 console decision (hand-built console's commits on hold, demo-copy console is the real go-live target) building it there would be the same wasted-effort mistake C19 made; belongs in the demo-copy console instead, as follow-up | Main | 0.5-1 day |
| B10 | `ap-reset-transactional.js` (local dev store reset, backup-first, dry-run default) + Setup status card (if not already done at A6) | DONE 2026-12-14 - new `src/attendancePayroll/localStoreResetService.js` (pure classify/apply logic: 23 transactional key-prefixes/12 set-keys CLEARED - punches, leave/outdoor requests+access, leave ledger, comp-off approvals, face templates, device bindings, punch blocks/flags/spoof-count, sface-verify jobs, OTP/session/one-time-code, office locations, payroll runs, salary revisions; rule versions/holidays/policy/section access/departments KEPT, untouched) + `scripts/ap-reset-transactional.js` CLI (dry-run default, `--yes` for a real run, refuses outright unless `AP_LOCAL_STORE=1`, also refuses if `AP_KV_SQL_ENABLED=1` since that mode routes through SQL test tables instead of this JSON file - see item 6's own drop script for that case). Full backup (`store.backup-<datetime>.json`, unmodified) written before any delete; calibration CSV backed up (`calibration.backup-<datetime>.csv`) + cleared too. **Cannot touch the Attendance & Payroll audit trail** - confirmed via `check-attendance-payroll-local-store.js` that `settingsAuditLog.js`'s `attendance-payroll-*` groups are intentionally never routed through the local store even under `AP_LOCAL_STORE=1` (always real production Redis, shared with every other owner-settings feature) - there is no local copy of it to reset; the CLI prints this limitation on every run. New suite `check-attendance-payroll-reset-transactional.js` (43/43) - classification, dry-run writes nothing, real run backs up then strips only CLEAR keys, both CLI refusal paths, real store.json/calibration.csv proven untouched by the suite itself. Setup status card already done at B9 (`setupStatusService.js`). Manually dry-run against the real local store - 19 value keys + 8 set keys would clear, config kept, nothing deleted (dry-run only); real `--yes` run not executed - needs Subhodeep's explicit OK per go-live checklist item 4, not run on your own say-so | Main | 0.5-1 day |
| B11 | Deploy + rollback plan (how AP code reaches the Alcove Deploy container; rollback = revert commit / flip `AP_KV_SQL_ENABLED` off; confirm no port-3000/prod-store risk) | DONE 2026-12-14 - whole-app plan at `docs/DEPLOY_ROLLBACK.md`, one-command tooling (`scripts/mark-deploy.js` tags a confirmed-live commit, `scripts/deploy-rollback.js --yes` creates a single `git revert` commit back to it - dry-run default, never force-pushes/resets, never pushes/deploys itself). AP-specific note (fully additive, plain revert) already existed at `docs/attendance-payroll/DEPLOY_NOTES.md`. `AP_KV_SQL_ENABLED` flip-off remains the right move for an SQL-adapter-specific issue; this plan covers the general whole-app case | Main | 0.5 day |
| B12 | Xeon benchmark script for IT (CPU/RAM profile of the real punch pipeline - SFace+liveness - under simulated load, for container sizing) - scope to be confirmed with Subhodeep before building | DONE 2026-12-14 - scope confirmed first (50-100 concurrent, ~2min window, requires a real caller-supplied --image, never a bundled photo): `scripts/xeon-benchmark-face-pipeline.js`, exercises the real `faceRecognitionWorkerPool.recognizeFace` (YuNet+SFace) directly, fully standalone/offline (no server/Redis). Smoke-tested locally (short bounded run, 0 errors) - full 2min/75-concurrency run is IT's own, on their Xeon hardware | Main | 0.5 day |
| B13 | Parent `.env`/`.env.local`/`.env.example` cleanup check (stale/unused keys before go-live) | DONE 2026-12-14 - new `scripts/audit-env-keys.js` (one-time manual cleanup tool, not a regression gate - same class as `mark-deploy.js`/`deploy-rollback.js`/`xeon-benchmark-face-pipeline.js`), compares parent `../.env` (one directory above this repo) against project `.env`/`.env.local`/`.env.example` and the real `process.env.*` usage across `src`/`scripts`/`public`/`server.js`. **Never prints a credential value** - a value is only ever compared for equality in memory, output is key names and MATCH/DIFFERS booleans only. Findings (counts only, re-run the script yourself for the real key names before acting on any of them): 125 code-referenced keys undocumented in `.env.example` (pre-existing gap, `.env.example` only ever documented the newer AP-specific vars, not the app's whole pre-existing surface - out of scope to backfill all of them in this pass), 0 stale `.env.example` entries, 5 project-`.env`/`.env.local` keys never referenced in code (worth a manual look before removing), 20 keys shared between project and parent `.env` (most MATCH, several DIFFER - expected for per-environment values like `PORT`/`WHATSAPP_*`/Google OAuth creds that are legitimately different between local dev and whatever the parent file was last used for; not auto-"fixed" by this script, by design - a sync decision is yours to make per key), 8 parent-only keys not platform-injected (informational - parent `.env` may serve other personal projects, not a stale verdict by itself) | Main | 1-2 hrs |
| B14 | Final 3x consecutive clean full gate, right before merging `feature/attendance-payroll` → `main` (standing cadence rule, not new work - just the final checkpoint) | Standing rule, runs on go-live day | Main | ~20 min (3 gate runs) |
| B15 | FACE_SECURITY #2b (spoofMode → enforce), #5 remainder (speed-jump + geo-IP), #11 (appearance drift), #14 (twin near-match) | Explicitly deferred - "Pilot-er por", data-gated by the pilot's own shadow-mode results (A8) | Main | ~1 day, AFTER 1-2 weeks of pilot data |
| B16 | Adaptive template auto-add from a high-confidence verified punch (max 3 templates, conservative stricter-than-normal-match threshold) - not a pre-existing FACE_SECURITY item, a new idea raised 2026-12-15 during the AR000356 false-reject hardening round | HOLD, after pilot (2026-12-15 decision) - real production match-score data from the pilot is needed to set a conservative auto-add threshold safely, same data-gating logic as B15's drift/twin items | Main | ~1 day, AFTER pilot data exists |
| B17 | Remove the dead C21/Phase-1 hand-built hub (`#attendancePayrollView` + its 17 sub-views in `src/views/workforce.html`, the matching code in `public/workforce.js`, and `public/js/attendance-payroll.js` itself) - left in place, untouched, unreachable from the drawer since the 2026-12-18 WI-native-embed fix (`feature/ap-wi-native-embed`) replaced it with the real `#apConsoleView` iframe embed of the demo-copy console. Explicit decision (2026-12-18): do NOT delete now - cleanup only, no rush, do after pilot once the new embed has run live without issues | Not started, deliberately deferred | Main | 1-2 hrs, AFTER pilot (cleanup only, no functional risk either way) |

### C. After pilot, before the 5 Jan parallel run (2026-12-15, direct instruction)

| # | Item | Status | Owner | ETA |
|---|---|---|---|---|
| C22 | Late/Grace/OT Phase 4 - comp-off pending->HOD/HR approval workflow (nightly generation, 30-day validity from generation date, remove the 4-day auto-approve fallback) | **Done** (`a2459bf`, 2026-12-17) - `coLedgerService.resolveCoApproval`'s 4-day auto-approve fallback removed entirely (WFH-sourced credits keep their existing, unchanged auto-approval); `check-attendance-payroll-phase4.js`'s comp-off tests updated to assert "stays Pending indefinitely" | Main | Done |
| C23 | Late/Grace/OT Phase 5 - new report tabs (Late & Grace / Overtime / Working hours), server-route-backed like the existing Attendance Report | **Done** (`6fd0579`, 2026-12-18) - 3 new `reportsService.js` data+CSV function pairs, 6 new `apReports`-gated routes (view+export x3) reusing Attendance Report's own filter/scope plumbing, new console-only `demo-engine.js` tabs (own decoupled `S.lgr`/`LGR_*` state, never touching the Attendance Report's own state), 19/19 new `check-attendance-payroll-late-grace-ot-reports.js` suite (now wired into the gate) + 6 new console-write-bridge E2E checks, demo-sync patch-registered | Main | Done |
| C24 | A7's `ap_comp_off` SQL DATA mirror (the comp-off CREDIT itself - amount, expiry, FIFO usage - not just the decision audit trail, which already reaches SQL per the pilot-condition fix below) - `apCompOffSqlService.js` exists standalone (built, tested in isolation) but is NOT wired into `coLedgerService.js`'s real read/write paths yet. Must land before the 5 Jan parallel run (direct instruction, 2026-12-16): wiring this now naturally overlaps with C22's own approval-workflow rebuild (the "Pending -> Approved/Rejected" record IS the row this table needs), so building them together avoids reworking the same code twice | **Done** (`a2459bf`, 2026-12-17) - `coLedgerService.decideCoCredit` now mirrors every decision into SQL (generate-then-decide safety net); new nightly sweep `apCompOffNightlyGenerateService.js` (pilot-mode gated, wired into `whatsappPollScheduler.js`'s maintenance tick) generates a Pending `ap_comp_off` row per employee per comp-off-earning day and auto-decides WFH-sourced days Approved | Main | Done |
| C25 | Pilot daily punch-timing summary log (server-side p50/p90/max of real per-punch tap-to-verified ms, building on `punchService.js`'s existing non-production `[punch-timing]` per-attempt console breakdown and the `timing` object already captured in `recordPunch` but never logged/aggregated anywhere) - explicitly deferred out of the audit-to-SQL round (2026-12-16, direct instruction's own stated fallback: "same commit e, na hole after pilot") so that round's scope stayed focused and didn't risk its own quality under time pressure | **Done** (`7df8859`, 2026-12-17) - new `punchTimingSummaryService.js`, nightly job wired into `whatsappPollScheduler.js` (not pilot-mode gated, pure `apStore` calls). Also found + fixed a real pre-existing bug surfaced by this work's own test: `apStore.js`'s local client and `apKvSqlClient.js` both had `del(key)` clear only the string/kv namespace, never a same-named set, unlike real Redis `DEL` - fixed in both, with regression tests added to their existing suites | Main | Done |
| C26 | HR console "Login security" settings screen (`employeeAuthService.getLoginPolicy()`/`saveLoginPolicy(patch, byEmail)`, GET/POST route, 6 configurable fields - `resendCooldownSec`, `otpPerNumberPerHour`, `attemptsPerIpPer15Min`, `otpMaxWrongAttempts`, `otpValidityMin`, `providerTimeoutSec` - `LOGIN_POLICY_LIMITS` range validation, save toast) + Flagged list's `listLoginAlerts()` duplicate-phone-number alert (masked phone, empCodes, names), both Owner/Full-access only - explicitly deferred past the pilot (2026-12-17, direct instruction: "defaults enough" for the pilot's small employee count) | Not started - `employeeAuthService.js`'s current defaults are used as-is for the pilot | Main | ~2-3 hrs |

Explicitly does NOT gate the `pilot-candidate-1` retag (see A-section note above) - these
land after the pilot starts, before the 5 Jan parallel run.

**Full go-live ETA**: B1-B14 is ~5-6 days of engineering (B1 and B2-B7 run in
parallel, Agent 2 + Main), but go-live must still wait out the **1-2 week pilot
observation window** (A8's own requirement - real shadow-mode data needed before
flipping `spoofMode` to enforce and finalizing face thresholds for the full
population) and whatever time B8's SQL production migration + B2's step-up pass
need signed off. Engineering work can mostly finish DURING the pilot window, not
after it - so the pilot's own calendar length is the real pacing constraint, not
engineering throughput.

**Day-wise estimate (from today, 2026-12-13, assuming A2/IT access lands within
1-2 days):**
- **Pilot-ready: ~2026-12-16/17** (3-4 calendar days out) - gated on IT's SQL/
  office-network access (A2); everything else in bucket A is in our control and
  faster.
- **Pilot runs: ~2026-12-17 through ~2026-12-31** (1-2 weeks, per A8's own data-
  gating requirement) - B1-B14 engineering work happens DURING this window, in
  parallel with the pilot itself.
- **Full go-live: ~2027-01-02 to 2027-01-07**, assuming the pilot's own data
  looks clean and no new blocker surfaces. The two biggest sources of slip: (1)
  IT's SQL/office-network timing (A2) pushing the whole chain right, (2) C19/C20's
  screenshot-acceptance pass (B1) historically being the least predictable single
  piece of this project (explicit "exact match, no close-enough" bar, re-fix-and-
  re-screenshot on any miss).

This section itself to be kept updated (not re-written from scratch) as each
item above closes out, same convention as the rest of this file.
