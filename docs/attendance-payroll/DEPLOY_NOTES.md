# Attendance & Payroll (WI) + AttendX — Deploy Notes

For Alcove's IT/deploy team. This feature is additive to the existing
Workforce Intelligence (WI) app — it does not change how the app as a
whole is built, started, or deployed. These notes cover only what's new
or needs attention for this feature specifically.

## Branch

`feature/attendance-payroll` — not merged to `main` yet. Do not deploy
this branch until told it has been reviewed and approved for go-live.

## Build / run

No build step. Same as the existing app:
```
npm install
npm start      # runs: node server.js
```

## Required environment variables (NAMES ONLY — values are set directly
on the server, never committed, never shared in chat/email)

Existing (already required for the rest of WI/SUBH — unchanged by this
feature):
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- `GOOGLE_SERVICE_ACCOUNT_JSON` (Employee Data / Sheets access)
- `PORT`
- `HR_OTP_SECRET`, `HR_SESSION_SECRET`
- `WHATSAPP_API_BASE`, `WHATSAPP_PRODUCT_ID`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TOKEN`
- `OPENAI_API_KEY`, `OPENAI_MODEL_FAST`, `OPENAI_MODEL_MAIN` (or the Claude equivalents: `ANTHROPIC_API_KEY`, `AI_PROVIDER`, `CLAUDE_MODEL_FAST`, `CLAUDE_MODEL_MAIN`)
- `SUBH_MEMORY_OWNER_EMAIL`, `SUBH_DRIVE_REFRESH_TOKEN`
- `KV_REST_API_URL`, `KV_REST_API_TOKEN` (the real production KV/"subh-store" — every `ap_*` data store below lives here too)

New, added for this feature:
- `AP_OWNER_EMAIL` — **optional** (live-incident fix, 2026-12). The one account with permanent "Owner" access to Attendance & Payroll, no stored grant row needed. If unset, falls back to WI's own existing owner identity (`hrAccountCommands.resolveAdminEmail()` — `HR_ADMIN_EMAIL` if set, else the hardcoded WI owner) via `sectionAccessService.getOwnerEmail()` — so the real WI owner always gets Owner access + sees the drawer menu item even with this unset. Set this only to grant Owner access to someone OTHER than the WI owner.
- `AP_EMP_SESSION_SECRET` — **required**. Signs AttendX's own employee session cookie (`ap_emp_session`), independent of `HR_SESSION_SECRET`. If unset, `POST /auth/verify-otp` and `/auth/verify-one-time-code` now fail cleanly with a 500 JSON error (live-incident fix, 2026-12 — previously this was an unhandled crash/hang) instead of silently succeeding — this is still a hard requirement for anyone to ever log in. Any long random string; a 48-byte base64 value (as used in production as of 2026-12-17) is fine — no fixed format required (hashed down internally if not the 32-byte-hex form `AP_FACE_ENCRYPTION_KEY`/`AP_SALARY_ENCRYPTION_KEY` below use).
- `AP_FACE_ENCRYPTION_KEY` — **required**. Encrypts stored face-match templates at rest (AES-256-GCM). Format: a 64-character lowercase hex string (32 random bytes) is used directly as the AES-256 key; any other non-empty string is still accepted (SHA-256-hashed down to 32 bytes internally, `cryptoUtil.js`'s `requireKey()`) but the 64-hex-char form is recommended as the unambiguous default. Generate one (PowerShell, run on your own machine — paste only the output into Alcove Deploy, never into chat):
  ```powershell
  $bytes = New-Object byte[] 32
  (New-Object System.Security.Cryptography.RNGCryptoServiceProvider).GetBytes($bytes)
  ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
  ```
  (or, from a Linux/macOS shell: `openssl rand -hex 32`). **Missing in production as of 2026-12-17 — must be set before any face registration/punch-verify can work at all** (every encrypt/decrypt call throws `AP_FACE_ENCRYPTION_KEY is not configured` otherwise).
- `AP_SALARY_ENCRYPTION_KEY` — **required**, same format/generation as `AP_FACE_ENCRYPTION_KEY` above (an independent key — generate a separate random value, never reuse the face key). Encrypts Salary Master revision history at rest (AES-256-GCM). Only Payroll-phase features fail without it; confirm it's also set in production (not yet confirmed as of 2026-12-17).
- `AP_OTP_SMS_ENABLED` — optional, defaults off. Only set to `1` once a real SMS provider is actually wired in; WhatsApp OTP is the active channel today.

**Pilot only (5-7 employee real pilot, SQL-backed — see "Database / migration" below):**
- `AP_KV_SQL_ENABLED` — set to `1` to route Attendance & Payroll's KV reads/writes through MySQL instead of Upstash, for the pilot.
- `AP_PILOT_MODE` — set to `1` during the pilot. Structurally refuses to resolve any table prefix other than `pilot_ap_` while this is set (`src/attendancePayroll/sql/apSqlClient.js`) — cannot accidentally touch production (`ap_*`) or test (`test_ap_*`) tables.
- `AP_DB_TABLE_PREFIX` — set to `pilot_ap_` during the pilot (`ap_` is production, `test_ap_` is local/test only — never set either of those here).
- `AP_SQL_HOST`, `AP_SQL_PORT`, `AP_SQL_USER`, `AP_SQL_PASSWORD`, `AP_SQL_DATABASE` — the real MySQL connection (same `alcove_attendance` database as production will eventually use, IT confirmed no separate database is provisioned — the `pilot_ap_` prefix is what keeps pilot data isolated, not a separate database). Decision (2026-12): the app connects as Subhodeep's own existing MySQL user (IT is not provisioning a separate app-only user) — `AP_SQL_PASSWORD` lives only in the server's own environment, never logged, printed, or committed anywhere. **If this password is ever changed, Alcove Deploy's own environment must be updated to match at the same time**, or every SQL-backed request starts failing.
- `AP_PILOT_EMPLOYEES` — **required** once `AP_PILOT_MODE=1`: comma-separated real employee codes (e.g. `E012,E034,E050`). While pilot mode is on, login (WhatsApp OTP / HR-generated one-time code) is refused for every employee NOT on this list, even though their Employee Data record is perfectly real and active (`src/attendancePayroll/employeeAuthService.js`). Leaving this unset/empty during the pilot means **no one can log in at all** — not a soft default, a hard structural gate.
- `AP_TEST_WHATSAPP_ALLOWLIST` — optional, recommended defense-in-depth for the pilot: comma-separated phone numbers (any format). When set, a real WhatsApp OTP send only reaches numbers on this list — anyone else is silently skipped (`{ok:true, skipped:true}`, never treated as a failure). Setting this to the same pilot employees' own numbers as `AP_PILOT_EMPLOYEES` is a second, independent guard against a WhatsApp OTP ever reaching someone outside the pilot group. Unset (default): zero behavior change, every real employee's number is sent to as normal.
- `AP_FACE_REG_ALLOWLIST` — **(pc-12+)** comma-separated emp codes allowed to have a face registered on the pilot (e.g. `AR000356`). Unset/empty = NO face registration at all on the pilot (HR/owner role is still required on top). No wildcard. Delete is never allowlist-gated. Takes effect on the next process restart/deploy.
- `AP_ATTENDANCE_START_DATE` — optional, `YYYY-MM-DD` (e.g. `2026-12-01`), recommended for the pilot: the date real attendance tracking actually starts. Any working day BEFORE this date with no real punch shows the employee "No attendance records before `<date>`" instead of a real Absent/LOP — without it, every pre-pilot working day with no punch is a genuine Absent (correct once tracking has truly started, but noisy/wrong for the period before go-live). A malformed value is never trusted — falls back to the no-start-date behavior rather than silently misparsing a bad date. A REAL punch is never hidden by this, even if it predates the start date. See `apBridgeService.js`'s own comment (item C2, 2026-12) for the live incident this fixed.

**Must NEVER be set in production — local developer testing only:**
- `AP_LOCAL_STORE` — when set to `1`, Attendance & Payroll's own data (shift rules, punches, leave, salary, etc.) is read/written to a local JSON file on disk instead of the real KV store, and a dev-only `/dev-login` bypass becomes reachable from localhost. This must be absent (or any value other than `1`) in every real deployment. The code double-checks this at request time as well, but it should never be relied on — simply never set this variable outside a developer's own machine.
- `AP_DEBUG_PUNCH` — set to `1` to see AttendX's punch-flow debug panel and face-calibration dropdown (per-attempt detection stats, calibration data submission). **Deliberately a separate flag from `AP_LOCAL_STORE`** (LIVE BUG FIX, 2026-12) — it used to auto-enable on `AP_LOCAL_STORE=1` alone, which surfaced the calibration UI on an ordinary local dev run with no intention of calibrating anything, and silently diverted that dev's real punch attempts into the calibration endpoint instead (visible as a punch screen stuck on "Verifying…" forever). Must be absent in every real deployment, same as `AP_LOCAL_STORE`. Note: the calibration *endpoint itself* still separately requires `AP_LOCAL_STORE=1` too (calibration data must never be written to the real production store) — `AP_DEBUG_PUNCH` only controls whether the UI is shown at all.
- Confirm `NODE_ENV=production` is set in the real deployment. This is a second, independent guard on both dev-only shortcuts above (the login bypass activates only when `AP_LOCAL_STORE=1` **and** `NODE_ENV` is not `production`; the debug panel activates only when `AP_DEBUG_PUNCH=1` **and** `NODE_ENV` is not `production`) — belt-and-braces, not a substitute for leaving either variable unset.
- `AP_VAPID_PUBLIC_KEY`, `AP_VAPID_PRIVATE_KEY`, `AP_VAPID_SUBJECT` (2026-12, Web Push) — required together for push notifications to be enabled at all (`pushService.isPushFeatureEnabled()`); with any one missing, push stays a silent no-op (no error, just no notifications sent/received). Generate with `npx web-push generate-vapid-keys` (the Owner runs this himself, never pasted into chat). `AP_VAPID_SUBJECT` is a `mailto:` address or URL identifying the sender to push services, not a secret.
- `AP_ESS_PROFILE_PHOTO_ENABLED` (2026-12, ESS profile photo) — optional, defaults off. Set to `1` once the `profile_photos` table exists for the target prefix (`ap-profile-photo-sql-setup.js`) to let employees upload/view their own profile photo in the AttendX app (`/api/attendx/photo` routes). Unset: the feature is fully hidden client-side, zero behavior change.

## Database / migration

Normal production use is entirely Upstash-Redis-backed (the same
`KV_REST_API_URL`/`KV_REST_API_TOKEN` above) — this feature's own data
lives under new `ap-*`-prefixed keys and needs no schema setup, the
first request that needs a given store creates it.

**Pilot only:** the 5-7 person real pilot runs on MySQL instead (see the
pilot env vars above), same `alcove_attendance` database IT provisioned,
isolated by the `pilot_ap_*` table prefix (never `ap_*`/`test_ap_*`).
Schema: `docs/attendance-payroll/sql/003_kv_schema_pilot.sql`
(`pilot_ap_kv`/`pilot_ap_sets`, created automatically by
`scripts/ap-pilot-sql-setup.js` the first time it's run from the office
network). Teardown once the pilot is migrated into real production:
`docs/attendance-payroll/sql/000_drop_pilot_ap_tables.sql` (separate,
explicit, never run automatically).

One migration step is still pending and gated on the owner's explicit
"ok" before it runs against real data: copying SUBH's existing holiday
list into this feature's own `ap_holidays` store (§6b of the handover).
It has not happened yet as of this branch. When it does, it will be a
copy-only operation (nothing in SUBH's existing holiday data is deleted
or modified), backed up to `docs/backups/` first.

### Real-SQL verification commands (office network only — `test_ap_*`)

These run against the disposable `test_ap_*` table prefix only (never
`pilot_ap_*`/`ap_*`), reading the real `AP_SQL_*` credentials from
`.env.local`. Each script independently refuses to run if its required
env vars aren't exactly right (`REFUSING: ...`). All four commands below
use the exact same 3 env vars, in the exact same order —
`AP_KV_SQL_ENABLED=1`, `AP_SQL_TEST_MODE=1`, `AP_DB_TABLE_PREFIX=test_ap_`
— so one copy-pasteable block works for every command here. Not every
script actually checks all 3 (the schema-setup and connectivity scripts
only gate on `AP_SQL_TEST_MODE`/`AP_DB_TABLE_PREFIX`; the suite runner
and cleanup script also gate on `AP_KV_SQL_ENABLED`) — setting the extra
var where it's unused is harmless, it's simply ignored.

**1. One-time schema setup** (`scripts/ap-new-sql-schema-setup.js` — idempotent, additive-only; run once before the suite runner against a fresh/incomplete database, safe to re-run any time after):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
node scripts/ap-new-sql-schema-setup.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_SQL_TEST_MODE,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

**2. One-off connectivity + round-trip check** (`scripts/ap-test-sql-connectivity.js`):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
node scripts/ap-test-sql-connectivity.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_SQL_TEST_MODE,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

**3. Full real-SQL suite run** (`scripts/ap-real-sql-suite-runner.js` — the runner itself also sets `AP_SQL_TEST_MODE` for each suite it spawns, and cleans `test_ap_*` before/after every suite automatically):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
node scripts/ap-real-sql-suite-runner.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_SQL_TEST_MODE,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

**4. Manual cleanup** (`scripts/ap-cleanup-test-sql.js` — the suite runner already cleans before/after every suite automatically, this is only for a manual/aborted run):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_SQL_TEST_MODE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
node scripts/ap-cleanup-test-sql.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_SQL_TEST_MODE,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

## Pilot go-live checklist (consolidated, 2026-12-15)

**`pilot-candidate-1` retag condition (2026-12-15, direct instruction — supersedes any
earlier condition that included Late/Grace/OT Phase 4-5):** retag only after ALL of —
punch-speed fix (item 1), the Under-review/face-score/queue-retry/Check-in-Check-out
bug-fix, the full real ESS Manager-mode approval wiring (effective-approver service +
routes + Reporting Head Override console screen), and SQL A7 (MySQL source-of-truth) —
are committed on `feature/attendance-payroll`, each with its own clean full gate, THEN
3 consecutive clean full gates in a row, THEN move the tag (local only, never pushed
without explicit instruction). Late/Grace/OT Phase 4 (comp-off approval workflow) and
Phase 5 (new report tabs/routes) are explicitly AFTER pilot, before the 5 Jan parallel
run — they do NOT gate this retag. **Done 2026-12-17** — tag points to `a8f1f01`
(includes items C1-C4, the fabricated-attendance fix, and the audit-to-SQL durable
retry mirror, all added after the original condition above was written).

**FINAL retag, before actual pilot deploy (2026-12-17, direct instruction):**
`feature/login-redesign` (a separate session's own branch) merges into
`feature/attendance-payroll` once ITS OWN gate passes — not yet done as of this
writing. After that merge: 3 consecutive clean full gates again, THEN move
`pilot-candidate-1` to the new tip. **The pilot deploy must happen from THAT final
tag, not from `a8f1f01` above** — do not deploy before this merge + retag completes.

1. **`pilot_ap_` KV tables**: run `node scripts/ap-pilot-sql-setup.js` once, from
   the actual production server (not a laptop — see the credential-safety
   note under "Required environment variables" above), with the pilot env
   vars below already set. Creates `pilot_ap_kv`/`pilot_ap_sets`
   automatically (schema: `docs/attendance-payroll/sql/003_kv_schema_pilot.sql`).
2. **`pilot_ap_` normalized tables + views + audit/outbox** (2026-12-17): run
   `node scripts/ap-pilot-full-schema-setup.js` once too, same server, same env
   vars — ONE command creates every table the real app actually writes to
   today: `pilot_ap_punches`/`pilot_ap_leave_requests`/
   `pilot_ap_leave_request_trail`/`pilot_ap_outdoor_requests`/
   `pilot_ap_daily_attendance`/`pilot_ap_audit`/`pilot_ap_audit_outbox`, plus
   the 4 reporting views (`pilot_v_daily_attendance`/`pilot_v_monthly_muster`/
   `pilot_v_leave_summary`/`pilot_v_audit_readable`). Idempotent (`CREATE TABLE
   IF NOT EXISTS`/`CREATE OR REPLACE VIEW`), hard-locked to `pilot_ap_` only
   (refuses `ap_`/`test_ap_` outright), never drops/truncates/overwrites
   existing data. Without this step: the audit-to-SQL mirror
   (`apAuditMirrorHook.js`) fails with `ER_NO_SUCH_TABLE` on every write —
   safely (durable-retry outbox, no audit data ever lost, Upstash stays
   authoritative either way) — but the SQL copy and the HR console's own "N
   audit entries failed to sync" alert stay perpetually behind, and the daily
   `pilot_ap_*` backup (`apPilotSqlBackupService.js`) keeps reporting these
   tables as missing instead of actually backing up real rows. See
   `docs/attendance-payroll/ROADMAP.md`'s "SQL wiring before go-live" section
   for exactly which tables are deliberately NOT created here yet (comp_off,
   device_bindings, face_registrations, holidays, etc. — still Upstash-only).
3. **Env vars** (server only, never in chat/email/commit): `AP_KV_SQL_ENABLED=1`,
   `AP_PILOT_MODE=1`, `AP_DB_TABLE_PREFIX=pilot_ap_`, `AP_PILOT_EMPLOYEES`
   (comma-separated real employee codes — **required**, no soft default),
   `AP_TEST_WHATSAPP_ALLOWLIST` (recommended defense-in-depth), the 5
   `AP_SQL_*` connection vars, and (pc-12+) `AP_FACE_REG_ALLOWLIST`
   (e.g. `AR000356`). Full description of each above under
   "Required environment variables".
4. **Merge + deploy**: merge the approved branch/tag into `main`
   (`git merge --ff-only <tag>` when the tag is a direct `main` ancestor —
   confirm with `git merge-base main <tag>` first), then Subhodeep runs
   `git push origin "pilot-candidate-N^{commit}:refs/heads/main"` (N = the tag number; **never** push the bare annotated tag name - `git push origin <tag>:main` is rejected for an annotated tag, the `^{commit}` peels it to the commit it points at; confirmed live with pc-11) and clicks **"Deploy now"** in the Alcove Deploy
   dashboard (see `CLAUDE.md`'s "Deployment" section) — both are explicit,
   manual, user-only actions, never automated.
   Post-deploy: `git fetch origin && git rev-parse origin/main` must equal `git rev-parse "pilot-candidate-N^{commit}"`, and the deploy log's `HEAD is now at <hash>` must match.
5. **Post-deploy checks**: confirm `NODE_ENV=production`; confirm
   `AP_LOCAL_STORE` and `AP_DEBUG_PUNCH` are **not** set anywhere in
   production (both must stay off structurally, per `FACE_SECURITY.md`/
   `punchService.debugPunchEnabled()`); confirm the deployed commit hash
   matches what was intended (`HEAD is now at <hash>` in the deploy log);
   confirm `pilot_ap_*` connectivity with
   **`scripts/ap-pilot-sql-connectivity-check.js`** (read-only - `SELECT
   1` + table/view existence + row counts, zero writes) before the pilot
   group's first real punch.
   **NEVER run the real-SQL verification commands (the `test_ap_*`
   commands above) against `pilot_ap_*` or `ap_*`** - those suites
   genuinely INSERT/UPDATE/DELETE real test data; pointed at the pilot's
   real tables they would corrupt/destroy real pilot employee data.
   `ap-real-sql-suite-runner.js` itself hard-refuses any prefix other
   than `test_ap_` as the very first thing it does (confirmed, not just
   documented), but the fix for "how do I confirm `pilot_ap_`
   connectivity" was always meant to be this separate, genuinely
   read-only script, never "swap the prefix and run the test suite" -
   an earlier version of this exact section said the latter; that was
   wrong and has been corrected here (2026-12-17).
   ```powershell
   $env:AP_PILOT_MODE='1'; $env:AP_DB_TABLE_PREFIX='pilot_ap_'; node scripts/ap-pilot-sql-connectivity-check.js
   ```
6. **Bulk face registration**: in the console, Faces section → bulk
   upload screen — register all pilot employees' photos (this also
   populates each employee's SFace template, since the real registration
   path always sends a photo — see `FACE_SECURITY.md`/`faceTemplateService.
   registerFace`'s own comment on `photoJpeg`).

### Known pilot limitations (accepted, with their own closing condition)

- **Comp-off credit data is NOT yet in MySQL** — `coLedgerService.js` still reads/writes
  comp-off credits (amount, expiry, FIFO usage) only via the real production Upstash
  store; `apCompOffSqlService.js` (the `ap_comp_off` table's CRUD layer) exists and is
  tested in isolation but is deliberately NOT wired into `coLedgerService.js` yet — see
  `ROADMAP.md`'s C24. **Accepted for the pilot on one condition**: every comp-off
  *decision* (who approved/rejected, when, for which employee/date) IS fully auditable
  in SQL from day one of the pilot — this now happens generically for EVERY
  attendance-payroll-* audit event (not comp-off specifically), via
  `apAuditMirrorHook.js`'s own wrap of `settingsAuditLog.logSettingsAudit`, queryable
  via `v_audit_readable`. This closes before the 5 Jan parallel run (`ROADMAP.md` C24),
  built alongside Late/Grace/OT Phase 4's own approval-workflow rebuild (C22) to avoid
  reworking the same code twice.
- **Audit-to-SQL mirror (2026-12-16) requires its own one-time schema setup** —
  for the pilot, `scripts/ap-pilot-full-schema-setup.js` (the single pilot_ap_
  script, go-live checklist step 2 above) creates the `audit`/`audit_outbox`
  tables along with everything else; `scripts/ap-audit-schema-setup.js`
  remains the prefix-generic version for test_ap_ (already used) and, later,
  production `ap_` (ROADMAP B8) — found live while building this: `ap_audit`
  was DESIGNED in `001_schema.sql` but never actually provisioned anywhere
  (test_ap_ included) by any prior runnable script, a real, pre-existing gap
  not introduced by this round. Run the relevant one once per environment
  BEFORE that environment's audit writes can land in SQL, or every audit
  mirror write will fail with `ER_NO_SUCH_TABLE` (safely, via the durable-
  retry outbox - no audit data is ever lost either way, since Upstash stays
  the always-authoritative write regardless - but the SQL copy and the HR
  console's own "N audit entries failed to sync" alert will stay perpetually
  behind until this runs). Not pilot-mode-gated or production-mode-gated at
  all - mirrors to whichever prefix `AP_DB_TABLE_PREFIX` resolves to, pilot
  and production alike.
- **Only 6 of the ~34 designed SQL tables are wired into real pilot data** —
  punches, leave_requests (+trail), outdoor_requests, daily_attendance, audit,
  audit_outbox. comp_off, device_bindings, face_registrations, holidays,
  section_access, shift/policy/rule_versions, and everything else stay
  Upstash-only for now — each has a real SQL service file built and tested in
  isolation, but genuinely NOT wired into any live read/write path yet. See
  `ROADMAP.md`'s "SQL wiring before go-live (25 Jan)" section for the
  itemized, corrected status of each (an earlier report's "built and merged"
  wording for some of these was wrong and has been fixed there). The daily
  Upstash backup (`fullStoreBackupService.js`) still covers all of this
  Upstash-only data as it always has — restorable even with zero SQL wiring.
- **Backup coverage, definitively (2026-12-17, resolving an earlier
  "11/11 passed" vs "no pilot_ap_ backup" apparent contradiction)**: that
  "11/11" was always the count of test ASSERTIONS in
  `scripts/check-attendance-payroll-pilot-sql-backup.js` (a fully mocked,
  deterministic suite), not 11 real tables with real pilot data actually
  backed up — the underlying code was always correct, it simply had no
  real `pilot_ap_*` tables to operate on until `ap-pilot-full-schema-
  setup.js` runs. The real, already-existing (not newly built) mechanism:
  `apPilotSqlBackupService.js` is already wired into the daily scheduler
  (`whatsappPollScheduler.js`), runs 02:00–05:00 IST, exports all 6
  `pilot_ap_*` normalized tables (the 11-table list is defensive — the
  other 5 names are pre-2026-12-17 design remnants that report
  "tableMissing" harmlessly) + `pilot_ap_kv`/`pilot_ap_sets` as JSON to
  the same shared Google Drive "Backup" folder `fullStoreBackupService.js`
  uses, with 30-day retention and up to 3 retries 30 min apart. **New
  2026-12-17**: an HR console "Action Needed" alert
  (`getBackupActionNeededItem`/`dismissBackupActionNeeded`, mirroring
  `fullStoreBackupService.js`'s own card exactly, kind
  `ap_pilot_sql_backup_failed`) now fires if all 3 nightly retries fail —
  this did not exist before tonight; only the general Upstash backup had
  one. All other Upstash-only AP data (device bindings, face registration
  metadata, holidays, comp-off) is already covered by
  `fullStoreBackupService.js`'s own full-keyspace Redis `SCAN` (confirmed
  by reading `exportFullStore()` — zero per-feature filtering anywhere),
  already scheduled daily, independent of any SQL wiring.
- **Payslip/salary-impact figures are hidden in the real ESS app** — `POLICY.
  payrollReady` is hardcoded `false` in `apBridgeService.js` (not an env var) for
  every real employee session: the Home screen's Payslip quick-action, the "My
  Payslip" view, and every LOP "≈ ₹X salary impact" estimate (Attendance Card,
  Home KPI, Analytics insights) are hidden/omitted — the LOP DAY COUNT itself
  stays real and visible. This is deliberate, not a bug: real gross-salary
  wiring (Payroll Phase 2) isn't built yet, so any ₹ figure shown today would be
  wrong. Flip `payrollReady` to `true` in `apBridgeService.js` once Payroll
  Phase 2 ships.

## Rollback

Since this feature is fully additive (new routes, new views, new Redis
key prefixes — no existing WI/SUBH route, view, or stored data is
modified), rolling back is a plain revert to the `main` branch /
previous deployed commit. No data cleanup is required: the new `ap-*`
Redis keys simply stop being read, and nothing pre-existing was ever
touched. The one exception is the holiday migration above — if that has
already been run in production at the time of a rollback, no action is
needed either way, since it is copy-only and never altered SUBH's own
holiday data.
