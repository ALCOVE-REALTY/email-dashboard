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
- `AP_OWNER_EMAIL` — the one account with permanent "Owner" access to Attendance & Payroll, no stored grant row needed.
- `AP_EMP_SESSION_SECRET` — signs AttendX's own employee session cookie (`ap_emp_session`), independent of `HR_SESSION_SECRET`.
- `AP_FACE_ENCRYPTION_KEY` — encrypts stored face-match templates at rest (AES-256-GCM).
- `AP_SALARY_ENCRYPTION_KEY` — encrypts Salary Master revision history at rest (AES-256-GCM), independent of the face key.
- `AP_OTP_SMS_ENABLED` — optional, defaults off. Only set to `1` once a real SMS provider is actually wired in; WhatsApp OTP is the active channel today.

**Pilot only (5-7 employee real pilot, SQL-backed — see "Database / migration" below):**
- `AP_KV_SQL_ENABLED` — set to `1` to route Attendance & Payroll's KV reads/writes through MySQL instead of Upstash, for the pilot.
- `AP_PILOT_MODE` — set to `1` during the pilot. Structurally refuses to resolve any table prefix other than `pilot_ap_` while this is set (`src/attendancePayroll/sql/apSqlClient.js`) — cannot accidentally touch production (`ap_*`) or test (`test_ap_*`) tables.
- `AP_DB_TABLE_PREFIX` — set to `pilot_ap_` during the pilot (`ap_` is production, `test_ap_` is local/test only — never set either of those here).
- `AP_SQL_HOST`, `AP_SQL_PORT`, `AP_SQL_USER`, `AP_SQL_PASSWORD`, `AP_SQL_DATABASE` — the real MySQL connection (same `alcove_attendance` database as production will eventually use, IT confirmed no separate database is provisioned — the `pilot_ap_` prefix is what keeps pilot data isolated, not a separate database). Decision (2026-12): the app connects as Subhodeep's own existing MySQL user (IT is not provisioning a separate app-only user) — `AP_SQL_PASSWORD` lives only in the server's own environment, never logged, printed, or committed anywhere. **If this password is ever changed, Alcove Deploy's own environment must be updated to match at the same time**, or every SQL-backed request starts failing.
- `AP_PILOT_EMPLOYEES` — **required** once `AP_PILOT_MODE=1`: comma-separated real employee codes (e.g. `E012,E034,E050`). While pilot mode is on, login (WhatsApp OTP / HR-generated one-time code) is refused for every employee NOT on this list, even though their Employee Data record is perfectly real and active (`src/attendancePayroll/employeeAuthService.js`). Leaving this unset/empty during the pilot means **no one can log in at all** — not a soft default, a hard structural gate.
- `AP_TEST_WHATSAPP_ALLOWLIST` — optional, recommended defense-in-depth for the pilot: comma-separated phone numbers (any format). When set, a real WhatsApp OTP send only reaches numbers on this list — anyone else is silently skipped (`{ok:true, skipped:true}`, never treated as a failure). Setting this to the same pilot employees' own numbers as `AP_PILOT_EMPLOYEES` is a second, independent guard against a WhatsApp OTP ever reaching someone outside the pilot group. Unset (default): zero behavior change, every real employee's number is sent to as normal.

**Must NEVER be set in production — local developer testing only:**
- `AP_LOCAL_STORE` — when set to `1`, Attendance & Payroll's own data (shift rules, punches, leave, salary, etc.) is read/written to a local JSON file on disk instead of the real KV store, and a dev-only `/dev-login` bypass becomes reachable from localhost. This must be absent (or any value other than `1`) in every real deployment. The code double-checks this at request time as well, but it should never be relied on — simply never set this variable outside a developer's own machine.
- `AP_DEBUG_PUNCH` — set to `1` to see AttendX's punch-flow debug panel and face-calibration dropdown (per-attempt detection stats, calibration data submission). **Deliberately a separate flag from `AP_LOCAL_STORE`** (LIVE BUG FIX, 2026-12) — it used to auto-enable on `AP_LOCAL_STORE=1` alone, which surfaced the calibration UI on an ordinary local dev run with no intention of calibrating anything, and silently diverted that dev's real punch attempts into the calibration endpoint instead (visible as a punch screen stuck on "Verifying…" forever). Must be absent in every real deployment, same as `AP_LOCAL_STORE`. Note: the calibration *endpoint itself* still separately requires `AP_LOCAL_STORE=1` too (calibration data must never be written to the real production store) — `AP_DEBUG_PUNCH` only controls whether the UI is shown at all.
- Confirm `NODE_ENV=production` is set in the real deployment. This is a second, independent guard on both dev-only shortcuts above (the login bypass activates only when `AP_LOCAL_STORE=1` **and** `NODE_ENV` is not `production`; the debug panel activates only when `AP_DEBUG_PUNCH=1` **and** `NODE_ENV` is not `production`) — belt-and-braces, not a substitute for leaving either variable unset.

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
env vars aren't exactly right (`REFUSING: ...`) — note the two scripts
below use **different** gating vars (`AP_LOCAL_STORE` vs.
`AP_KV_SQL_ENABLED`), each matching how that script resolves
`test_ap_` without touching the other prefixes' own guards.

**1. One-off connectivity + round-trip check** (`scripts/ap-test-sql-connectivity.js` — gates on `AP_LOCAL_STORE=1`):
```powershell
$env:AP_LOCAL_STORE='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; $env:AP_PILOT_MODE=$null
node scripts/ap-test-sql-connectivity.js
Remove-Item Env:\AP_LOCAL_STORE,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

**2. Full real-SQL suite run** (`scripts/ap-real-sql-suite-runner.js` — gates on `AP_KV_SQL_ENABLED=1`, **not** `AP_LOCAL_STORE`; the runner itself sets the narrower `AP_SQL_TEST_MODE` flag internally for each suite it spawns):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'; $env:AP_PILOT_MODE=$null
node scripts/ap-real-sql-suite-runner.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

**3. Manual cleanup** (`scripts/ap-cleanup-test-sql.js` — same gating var as #2; the suite runner already cleans before/after every suite automatically, this is only for a manual/aborted run):
```powershell
$env:AP_KV_SQL_ENABLED='1'; $env:AP_DB_TABLE_PREFIX='test_ap_'
node scripts/ap-cleanup-test-sql.js
Remove-Item Env:\AP_KV_SQL_ENABLED,Env:\AP_DB_TABLE_PREFIX -ErrorAction SilentlyContinue
```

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
