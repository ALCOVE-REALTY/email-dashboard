# Punches / leave_requests / outdoor_requests / audit - SQL design sketch
(2026-12, strategy-pivot round, secondary priority - NOT implemented)

Per this round's own brief: the generic KV adapter (`ap_kv`/`ap_sets`,
`apKvSqlClient.js`) covers 14 of the 18 `ap_*Service` stores with zero
per-service code. These 4 are the genuinely high-volume/report-heavy
exception and need real per-service SQL code against the ALREADY-EXISTING
normalized tables in `001_schema.sql` - never the generic KV table. This
file is a design sketch only, written after reading the real service
files (`punchService.js`, `leaveRequestService.js`,
`outdoorRequestService.js`, `settingsAuditLog.js`) directly - **no code
for any of these 4 was written this round.** Given the priority order in
this round's own brief (steps 1-2 solid and tested FIRST), and given this
sandbox has no real MySQL connection to verify anything against (see the
final report), writing untested bespoke SQL service code for 4 stores
this complex would have produced exactly the "looks done, isn't" result
the brief explicitly warned against - a design sketch that's honest about
being unverified is worth more than code that looks finished.

## Why these 4 don't fit the generic KV table

`punchService.js` already shows the shape of the problem concretely: its
PUNCH RECORDS themselves go through the exact same `set(PREFIX+id, json)`
+ `sadd(IDS_KEY, id)` pattern the generic adapter targets - but
`listRecords()`/`listForEmployee()` then do an unbounded `smembers(IDS_KEY)`
+ `mget(...)` over EVERY punch ever made, in memory, every time. That's
workable at today's Redis-backed, low-volume scale; it is NOT a
reasonable long-term shape once punches, leave requests, outdoor
requests and audit entries accumulate into the tens/hundreds of
thousands of rows - there is no way to ask "all of employee X's punches
in October" without pulling every row first. `ap_punches` (already in
`001_schema.sql`) has `idx_punches_emp_shiftdate`/`idx_punches_server_ts`
specifically so that query is a real indexed `SELECT ... WHERE emp_code =
? AND shift_date BETWEEN ? AND ?`, not an application-side filter over
the whole table. Same reasoning for leave/outdoor requests (need
date-range + status + employee filtering for reports) and audit (needs
group + time-range filtering, and - per ROADMAP.md's own SQL driver
section - NO CAP, which a Redis capped list structurally cannot give).

## 1. Punches (`punchService.js` -> `ap_punches` + `ap_punch_face_locks`)

- **`ap_punches` is INSERT-ONLY** (handover §9, already the real rule
  today) - a SQL service here is simpler than the other 3 in one way:
  no update/decide/cancel path to design, just `recordPunch`'s own final
  `saveRecord` call becomes a plain `INSERT INTO ap_punches (...) VALUES
  (...)` using the columns `001_schema.sql` already has (they map
  1:1 onto `recordPunch`'s own real fields - confirmed by reading both).
  `getRecord(id)`/`listForEmployee(empCode, {limit})` become indexed
  `SELECT`s; `listRecords()` (used today for reports/exports) becomes a
  paginated/date-ranged `SELECT`, never a full unbounded table scan.
- **`ap_punch_face_locks`** (penalty-lock state - `getFaceLockInfo`/
  `recordFaceMismatch`/`clearFaceLock`) is itself small, keyed, with a
  TTL-like `locked_until` - this is actually config/session-shaped, NOT
  high-volume. Open design question, not resolved here: it could
  reasonably stay on the GENERIC KV adapter (`apStore.get/set/del` on a
  `FACE_LOCK_PREFIX+empCode` key, exactly as today) rather than getting
  its own bespoke table - punchService.js's OWN calibration-mode/attempt-
  dedup/face-mismatch-counter sub-stores (`CALIBRATION_MODE_PREFIX`,
  `ATTEMPT_DEDUP_PREFIX`, `FACE_FAIL_PREFIX`) are unambiguously
  KV-shaped and should definitely go through the generic adapter, not a
  new table - only the PUNCH RECORDS themselves are the high-volume part
  of this one file.
- Needs its own decision, not made here: whether `recordPunch`'s face-
  verify wait (already flagged in `apSqlClient.js`'s own comment -
  "a punch write must never hold a connection across an async
  face-verify wait") constrains the INSERT to happen strictly AFTER that
  wait completes (almost certainly yes, and already true today), and
  whether `ap_punches` really needs 20 connections reserved against a
  concurrent punch burst at shift-start/shift-end - a real load
  consideration this sandbox cannot measure.

## 2. Leave requests (`leaveRequestService.js` -> `ap_leave_requests` +
   `ap_leave_request_trail`)

- `createRequest`/`decideRequest`/`cancelRequest`/`resubmitRequest` map
  onto `ap_leave_requests` (status transitions - `Pending` ->
  `Approved`/`Rejected`/`Review`/`Cancelled`) as real `UPDATE ... WHERE
  id = ?` statements; `ap_leave_request_trail` (append-only, `(request_id,
  seq)` PK) replaces whatever in-record trail array the Redis version
  keeps - needs a fresh read of `createRequest`'s own record shape to
  confirm the trail's exact step names before writing this for real
  (not done here).
- The genuinely hard part of this store, NOT solved by "just use SQL":
  `workingDaysCount`/`offDaysCount`/`committedDaysExcluding`/
  `wfhMonthlyUsed`/`wfhCapFlagFor`/`availableBalanceFor` are all
  aggregate queries over a date range, filtered by employee + type +
  status, EXCLUDING one specific request id (for an edit-in-place
  re-check) - each of these needs its own real `SELECT SUM(...)
  WHERE emp_code = ? AND type = ? AND status IN (...) AND id != ? AND
  (from, to) overlaps (:rangeFrom, :rangeTo)` query, not a generic
  helper - get even one of these subtly wrong (an off-by-one on an
  inclusive date boundary, a wrong status set) and leave-balance numbers
  are silently wrong. This needs real care + real data to verify against
  (the committed `test_ap_leave_requests` check data, once reachable),
  not a guess written without a DB to run it against - left as a named,
  explicit gap, not attempted.

## 3. Outdoor requests (`outdoorRequestService.js` -> `ap_outdoor_requests`)

- The simplest of the 3 request-flow stores (no balance/cap math at
  all) - `createRequest`/`decideRequest` map directly onto
  `ap_outdoor_requests`'s own columns (`approved_from`/`approved_to`/
  `decided_by`/`decided_on`/`remark`/`oda_id` already mirror
  `decideRequest`'s own parameters 1:1). `ap_outdoor_access`'s own grant/
  revoke (`outdoorAccessService.js`, a SEPARATE file from
  `outdoorRequestService.js` despite the similar name - not audited as
  one of the "4 high-volume" stores in this round's brief, and genuinely
  lower-volume than requests themselves) is deliberately left out of
  this round's scope entirely - not designed, not implemented, flagged
  here only so it isn't silently assumed "done" alongside requests.

## 4. Audit (`settingsAuditLog.js` -> new `ap_audit` service, NOT apStore-based)

**Structurally different from the other 3**: `settingsAuditLog.js` uses
`redis.lpush`/`redis.ltrim`/`redis.lrange` - Redis LIST operations that
are NOT part of apStore.js's 8-method surface at all, and it is its own
independent client (confirmed by reading the file: always the real
production Upstash URL/token, completely untouched by `AP_LOCAL_STORE`).
So audit was never going to ride through the generic KV adapter either
way - it needs a genuinely new, small SQL module from scratch, mirroring
`logSettingsAudit(group, entry)`/`listSettingsAudit(group, limit)`'s own
exact signatures (so every existing `ap_*Service.js` call site is still
just a require()-swap once this is built) against the already-existing
`ap_audit` table:

```
logSettingsAudit(group, entry)
  -> INSERT INTO ap_audit (`at`, `group`, action, source, emp_code,
     before_json, after_json, extra_json)
     VALUES (NOW(3), :group, :action, :source, :empCode, :before, :after, :extra)

listSettingsAudit(group, limit)
  -> SELECT * FROM ap_audit WHERE `group` = :group ORDER BY `at` DESC
     LIMIT :limit   (idx_audit_group_at already exists for this)
```

Per ROADMAP.md's own SQL-driver note, this table deliberately has NO cap
(unlike the Redis version's `AP_AUDIT_MAX = 10000`) - full history is the
whole point of moving it to SQL. This is the smallest, least risky of the
4 to actually build next (closer in shape to holidays/the KV adapter than
to the leave-balance math above) - if only one of the 4 gets picked up
first in a later round, this is the one to start with.

## What this means for the "14 stores, zero code change" claim

Only 14 of the 18 `ap_*Service.js` files move with zero changes once
`apStore.js` grows its SQL branch - `punchService.js`,
`leaveRequestService.js`, and `outdoorRequestService.js` would each still
need a REAL code change of their own (their high-volume part moves to a
dedicated table/service; their config/session-shaped sub-stores, if any,
can stay on the generic adapter) - this was always true per the brief's
own framing ("4 genuinely high-volume/report-heavy stores... need real
per-service SQL code"), restated here precisely because it's easy to
misread "14 stores need zero changes" as "14 files, full stop" when 3 of
these 4 files are themselves PARTLY config-shaped and partly not.
`settingsAuditLog.js` is a 4th, separate file again (not one of the 18
`ap_*Service.js` files at all - it's shared across every owner-settings
store, AP and non-AP alike) with its own separate migration path.
