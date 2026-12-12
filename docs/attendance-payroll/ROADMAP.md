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
    - `apStore.js`'s own routing diff (the `AP_KV_SQL_ENABLED=1` branch) is
      still not written into `apStore.js` itself (shared file) - see this
      round's final report (SubagentHandback) for the exact diff text.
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
