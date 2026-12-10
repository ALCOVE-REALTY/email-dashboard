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
  7. Payroll: doStep (run/lock) + exports (CSV, Payroll/Owner only, audit)
  (Done already: act, assignLeave, coAct, odrApprove/Reject/Notify, odaGrant/Revoke, cancel/resubmit, Add/Delete dept hidden, wish hidden.)

C15 — REAL DATA ONLY (direct instruction, 2026-12) — Console + AttendX kokhono demo/sample data production-e dekhabe na:
  1. Sob data asol source theke: employee list/naam/code/designation/dept/company/location/DOJ = Employee Data (Google Sheet, read-only); HOD = HOD-1 ID; leave/WFH/outdoor/comp-off/punch/holiday/shift/office location/face = server store. Count/KPI/badge sob ei asol data theke hisab, kono hardcoded/demo number na.
  2. Demo-r nijer seed (sample employee ALC10xx, Priyanka Das/Arindam Saha ityadi, genSes/random punch generator, sample LEAVES/ODR/ODA/COAPP/HOL/SITES/GROSS, demo payroll number) production-e KOKHONO load/dekhabe na — bridge (apBridgeService.js/apConsoleBridgeService.js)-e demo-r global seed shob replace kora ache kina recheck, kono leftover thakle soriye dao. Fixture/demo data shudhu automated test-e (temp store), kokhono real store-e na.
  3. Local dev store (.local-store/attendance-test/store.json)-e jodi purono demo/test record thake: age ekta backup copy (store.backup-<date>.json) banao, tarpor list dekhao kon-gulo demo/test mone hochhe — amar explicit OK-er por-i soriye dao, nijer theke delete na. Amar nijer hand-e kora real test record (AR000356-er punch, face registration, amar banano holiday/office location) untouched thakbe.
  4. Asol data na thakle (jemon kono leave application nei) demo/sample data dekhiye fill kora jabe na — porishkar faka state dekhao: "No leave applications yet." ityadi, prottek list/table-er nijer moto.
  5. Check koro: console-preview ar AttendX-e kono demo naam/code/sample number ekhono dekhacche kina — screenshot + grep diye confirm koro (apBridgeService.js/apConsoleBridgeService.js-er templated output-e kono demo literal thakle), report-e list kore dao.

C16 — Demo-copy console-e approved patch (demo design-e): Salary Master upload/edit (Payroll/Owner only), Device card (View/Reset), Flagged punches (Clear/Block/Unblock, cooldown + suspected soho).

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
  6. MySQL (2026-12, direct instruction) — live-er AGE `docs/attendance-payroll/sql/000_drop_test_ap_tables.sql` diye shob `test_ap_*` table drop korte hobe (alcove_attendance production database-e local/test kaj-er jonno banano, go-live-e r dorkar nei). Real `ap_*` table-e production data migration/load shudhu amar explicit OK + ekta real backup soho - kokhono nijer theke na.

C21 — WI menu "Attendance & Payroll" → demo-copy console mount-er exact diff (file, line) AMAKE DEKHABE — anumoti chara mount na. Tarpor hand-built console unused (delete na).

A8 — Shadow mode: DONE (Round 29). Pilot-er por 1-2 soptaho-r data diye final threshold report.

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
  - **Read-modify-write race fix — MANDATORY in the SQL switch-over (2026-12, direct
    instruction, found live while testing C14 group 6)**: `policyService.updatePolicy`
    was a plain read-whole-blob → merge patch → write-whole-blob-back with no locking -
    two concurrent single-field saves (exactly the Policy page's own group-6 write-hook,
    two `setPol()` calls fired close together) could silently lose one of them (whichever
    call's write landed first got overwritten by the second call's merge of the now-STALE
    state it had already read). Patched for NOW with an in-process promise-chain mutex in
    `policyService.js` (correct only because this app currently runs as a single Node
    process per deployment - confirmed no `cluster`/PM2/worker-fork anywhere in this
    codebase; Alcove Deploy's own container/replica count is outside this repo and not
    independently verifiable here - ASK Subhodeep to confirm single-instance before
    relying on this held true in production, and this in-process mutex stops working the
    moment that's no longer true, e.g. multiple replicas behind a load balancer). The SQL
    migration MUST replace every one of the same-class read-modify-write patterns found in
    this audit with a real DB transaction + row lock (`SELECT ... FOR UPDATE`) or an
    optimistic version column (`WHERE version = ?` on the UPDATE, retry on 0 rows affected)
    - never left as an in-process JS mutex once there's a real SQL driver (that only
    protects one process; a DB-level lock is what's actually correct under any number of
    app instances). Services found with this SAME pattern (not fixed yet, per instruction -
    fix goes into the SQL switch-over itself, not before):
    - `ruleVersionEngine.js` (`applyRV`/`applyObj`/`setAssignment`/`saveShift`/
      `savePolicy`/`bulkAssign`/`deleteShift`/`deletePolicy`/`deleteFromVersion`) - HIGH
      risk, same routine "admin saves several fields in a row" shape that just bit
      policyService.
    - `payrollService.js` (`runStep`) - HIGH risk, a payroll run's `approvals`/`steps`
      object read-modified-written per step; two approval tiers signed off close together
      could silently lose one sign-off.
    - `deviceBindingService.js` (`checkDeviceAndMaybeBind`) - HIGH risk, a genuine
      check-then-act race (read "is this device/employee already bound", decide, THEN
      bind) - a true security-control bypass risk, not just data loss, if two logins race.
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

Niyom: prottek commit-e related suite + full gate 1x; prottek group shesh-e full gate 3x. Port 3000 server stop/restart korbe na (lagle amake bolo); test-e alada port + temp store/temp CSV. Push/deploy na. Prottek group shesh-e chhoto report.
