// Attendance & Payroll - GENERIC KV SQL ADAPTER (2026-12, strategy pivot,
// owner-approved - Banglish: "SQL sub-agent-ke generic KV-adapter
// strategy-te redirect koro (ap_kv + version/transaction; punches/leave/
// outdoor/audit normalized). Holidays-er kaj ja hoyeche reuse.").
//
// Implements the EXACT 8-method surface apStore.js's own getClient()
// already hands to every ap_*Service.js file (get/set/del/mget/incr/
// sadd/srem/smembers) - against the two generic tables in
// docs/attendance-payroll/sql/003_kv_schema.sql (ap_kv/ap_sets) instead
// of a bespoke table per store. This is what lets 14 of the 18 AP stores
// (every "config-shaped" one - shift rules, holidays, office locations,
// face templates, departments, device-binding, employee-auth, policy,
// punch-flags, salary, section-access) move onto SQL with ZERO code
// changes of their own: once apStore.js grows a branch that returns THIS
// module's client instead of the Redis/local-file one (see this round's
// final report for the exact diff that change needs - apStore.js is a
// shared file, not edited here), every ap_*Service.js file just keeps
// calling apStore.getClient() exactly as it does today.
//
// Reference semantics: every method below was written by reading
// apStore.js's own makeLocalClient() directly (the file documents itself
// as the reference semantics for get/set-nx-ex/del/mget/incr/sadd/srem/
// smembers) and matching its behavior, including a couple of its own
// documented quirks (see incr()'s comment below) - NOT the real
// @upstash/redis client's behavior where the two happen to differ in
// some undocumented edge case neither this round nor the original
// feature ever had reason to pin down.
//
// NOT wired into apStore.js yet - only reachable today via this file's
// own require() and scripts/check-attendance-payroll-sql-kv.js /
// scripts/check-attendance-payroll-kv-holidays-parity.js. Opens no
// connection and has zero effect until one of those (or a later,
// explicitly-approved apStore.js change) requires it.
const apSqlClient = require('./apSqlClient');

const KV_TABLE = 'kv';     // -> apSqlClient.tableName('kv') = 'ap_kv' / 'test_ap_kv'
const SETS_TABLE = 'sets'; // -> apSqlClient.tableName('sets') = 'ap_sets' / 'test_ap_sets'

function kvTable() { return apSqlClient.tableName(KV_TABLE); }
function setsTable() { return apSqlClient.tableName(SETS_TABLE); }

// ---------------------------------------------------------------------
// get(key) -> string | null
//
// Mirrors makeLocalClient().get: a missing key is null; an expired key
// is null AND is actively swept (deleted), never just filtered - matches
// the local client's own "lazy expiry sweep... fired lazily, on a .get()
// of that EXACT key" comment. Expiry is judged by the DATABASE's own
// NOW(3) in the same query (never a value read into JS and compared
// against Date.now() afterward) so two app servers with clocks even a
// few seconds apart can never disagree about whether a key just expired.
// ---------------------------------------------------------------------
async function get(key) {
  const pool = apSqlClient.getPool();
  const table = kvTable();
  const [rows] = await pool.query(
    'SELECT `value`, (`expires_at` IS NOT NULL AND `expires_at` <= NOW(3)) AS is_expired FROM ' + table + ' WHERE `key` = :key',
    { key }
  );
  if (!rows.length) return null;
  if (rows[0].is_expired) {
    // Best-effort active sweep, matching the local client's own delete-
    // on-expired-read behavior. Never awaited-and-thrown on failure -
    // a sweep that loses a race to another reader/writer (or a
    // transient connection blip) is harmless: the row is already
    // correctly excluded from THIS read's result either way, and the
    // next reader will try the same sweep again.
    await pool.query(
      'DELETE FROM ' + table + ' WHERE `key` = :key AND `expires_at` IS NOT NULL AND `expires_at` <= NOW(3)',
      { key }
    ).catch(() => {});
    return null;
  }
  return rows[0].value;
}

// ---------------------------------------------------------------------
// set(key, value, opts) -> 'OK' | null
//
// opts = { nx, ex } - same shape apStore.js's own callers already pass.
//
// Plain set (no nx): always wins, always overwrites, `ex` (seconds) sets
// a fresh expiry or clears it if omitted - exactly like
// makeLocalClient().set's non-nx branch (`values[key] = { v: value, exp
// }`, unconditionally).
//
// nx claim (opts.nx === true) - THE genuinely tricky part this round was
// explicitly scoped to get right. Empirically verified (not just
// reasoned about) against a real, disposable local MySQL instance: 10
// trials of 25 simultaneous nx claims on one brand-new key, and 10
// trials of 25 simultaneous nx reclaims on one already-expired key,
// EVERY trial landing exactly 1 winner - see this round's final report
// for the exact setup and a live bug this same verification pass caught
// and fixed (mysql2's own CLIENT_FOUND_ROWS default, which silently made
// every nx claim "win" until disabled in apSqlClient.js's own pool
// config).
//
// Design: ONE atomic `INSERT ... ON DUPLICATE KEY UPDATE` statement, not
// the two-path "INSERT IGNORE for the fresh-key case, a short
// transaction for the already-expired-row case" the brief sketched as
// an acceptable shape - a single statement is strictly simpler to reason
// about and still fully correct under InnoDB:
//
//   - A row that doesn't exist yet: the INSERT branch fires, value/
//     version/expiry are the new ones, affectedRows = 1 -> won.
//   - A row that exists and is NOT expired (expires_at IS NULL, i.e. no
//     TTL was ever set on it - a plain apStore.set() would also land
//     here - or a future, not-yet-past expires_at): every column in the
//     UPDATE clause's IF(...) evaluates to its OWN CURRENT value (the
//     bare, unqualified column name on the ELSE branch refers to the
//     row's value BEFORE this statement, never the new candidate) - so
//     nothing actually changes, and MySQL/mysql2 report affectedRows =
//     0 for an "update" that changed no column -> lost, exactly as
//     intended.
//   - A row that exists and IS expired: the IF(...) condition is true,
//     every column takes the NEW candidate value, and `version` always
//     moves from N to N+1 (a value that can never equal N), so this
//     case can never land on the N=0-apparent-change edge case above -
//     affectedRows is always exactly 2 (a genuine, multi-column update)
//     -> won, the row is reclaimed.
//
// `expires_at IS NOT NULL AND expires_at <= NOW(3)` is evaluated by
// MySQL itself, against its own clock, inside the single statement that
// also performs the write - there is no separate read-then-write window
// for a second concurrent claimant to slip into. Two sessions racing the
// identical INSERT ... ON DUPLICATE KEY UPDATE on the same `key` value
// serialize on that row's (or, for a brand-new key, the relevant index
// gap's) lock: the second session's statement only begins evaluating
// once the first has fully committed (autocommit, one statement = one
// transaction here), so it is always judged against the FIRST session's
// already-applied result, never a stale pre-commit snapshot. This is
// what the real concurrency test proves empirically for N simultaneous
// claims on one key, not just this comment's own reasoning.
// ---------------------------------------------------------------------
async function set(key, value, opts) {
  const pool = apSqlClient.getPool();
  const table = kvTable();
  const nx = Boolean(opts && opts.nx);
  const exSeconds = opts && opts.ex ? Number(opts.ex) : null;
  const expiresAtInsertExpr = exSeconds ? 'DATE_ADD(NOW(3), INTERVAL :ex SECOND)' : 'NULL';
  const params = { key, value, ex: exSeconds };

  if (!nx) {
    await pool.query(
      'INSERT INTO ' + table + ' (`key`, `value`, `version`, `expires_at`, `updated_at`) ' +
      'VALUES (:key, :value, 1, ' + expiresAtInsertExpr + ', NOW(3)) ' +
      'ON DUPLICATE KEY UPDATE ' +
      '`value` = VALUES(`value`), ' +
      '`version` = `version` + 1, ' +
      '`expires_at` = ' + (exSeconds ? 'VALUES(`expires_at`)' : 'NULL') + ', ' +
      '`updated_at` = VALUES(`updated_at`)',
      params
    );
    return 'OK';
  }

  const [result] = await pool.query(
    'INSERT INTO ' + table + ' (`key`, `value`, `version`, `expires_at`, `updated_at`) ' +
    'VALUES (:key, :value, 1, ' + expiresAtInsertExpr + ', NOW(3)) ' +
    'ON DUPLICATE KEY UPDATE ' +
    '`value` = IF(`expires_at` IS NOT NULL AND `expires_at` <= NOW(3), VALUES(`value`), `value`), ' +
    '`version` = IF(`expires_at` IS NOT NULL AND `expires_at` <= NOW(3), `version` + 1, `version`), ' +
    '`expires_at` = IF(`expires_at` IS NOT NULL AND `expires_at` <= NOW(3), ' + expiresAtInsertExpr + ', `expires_at`), ' +
    '`updated_at` = IF(`expires_at` IS NOT NULL AND `expires_at` <= NOW(3), VALUES(`updated_at`), `updated_at`)',
    params
  );
  const won = result.affectedRows === 1 || result.affectedRows === 2;
  return won ? 'OK' : null;
}

// ---------------------------------------------------------------------
// del(key) -> 1 | 0
//
// Matches makeLocalClient().del exactly: deletes unconditionally (never
// gated on expiry - an expired-but-not-yet-swept row still counts as
// "existed", same as the local client's own
// `Object.prototype.hasOwnProperty.call(values, key)` check, which never
// consults isExpired() either).
// ---------------------------------------------------------------------
async function del(key) {
  const pool = apSqlClient.getPool();
  const table = kvTable();
  const [result] = await pool.query('DELETE FROM ' + table + ' WHERE `key` = :key', { key });
  return result.affectedRows > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------
// mget(...keys) -> (string|null)[]
//
// Matches makeLocalClient().mget: a missing OR expired key is null in
// the matching array position; unlike get(), this never actively sweeps
// (the local client's own mget doesn't delete expired entries either -
// it only filters them out of the returned array) - kept as the same
// read-only operation on both backends, not "fixed" here.
// ---------------------------------------------------------------------
async function mget(...keys) {
  if (!keys.length) return [];
  const pool = apSqlClient.getPool();
  const table = kvTable();
  const params = {};
  const placeholders = keys.map((k, i) => { const p = 'k' + i; params[p] = k; return ':' + p; }).join(', ');
  const [rows] = await pool.query(
    'SELECT `key`, `value`, (`expires_at` IS NOT NULL AND `expires_at` <= NOW(3)) AS is_expired FROM ' + table + ' WHERE `key` IN (' + placeholders + ')',
    params
  );
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return keys.map((k) => {
    const row = byKey.get(k);
    if (!row || row.is_expired) return null;
    return row.value;
  });
}

// ---------------------------------------------------------------------
// incr(key) -> number
//
// Matches makeLocalClient().incr, INCLUDING its own documented quirk:
// `current` resets to 0 if the existing entry is expired, but the
// entry's OLD `exp` (expiry) is carried forward UNCHANGED either way -
// `values[key] = { v: String(next), exp: entry ? entry.exp : null }`
// never resets exp to null just because the counter itself rolled over
// to 1. In practice this quirk is invisible to a caller: an incr() on an
// already-expired key produces a row that is STILL expired (its old,
// already-past expires_at is untouched), so the very next get()/mget()
// on it still returns null and (for get()) sweeps it - this is matched
// here exactly, not "fixed", since this generic adapter's job is
// bit-for-bit behavioral parity with the reference client, not a design
// review of it.
//
// DESIGN NOTE / LIVE FINDING (2026-12): the first version of this
// function used an explicit transaction - `SELECT ... FOR UPDATE`, then
// a separate INSERT-or-UPDATE, then commit - reasoned (in a comment,
// right here) to be correct, and it IS individually correct, but it was
// never actually load-tested until this round's own real-concurrency
// verification pass (see this round's final report) - run against a
// real, disposable local MySQL instance with ~25-30 simultaneous
// incr() calls on one brand-new key, it reliably HUNG the whole pool.
// Root cause: many concurrent `SELECT ... FOR UPDATE` calls against a
// row that doesn't exist yet each take an InnoDB GAP lock (there is no
// row to lock, so InnoDB locks the gap instead); gap locks don't
// conflict with EACH OTHER, so all of them succeed - but every one of
// those transactions then tries to INSERT into that same gap, and an
// INSERT's intention lock DOES conflict with another transaction's
// plain gap lock. With 20+ transactions all mutually holding a gap lock
// the others need to insert, this is a classic multi-party INnoDB
// insert deadlock - individually detectable and recoverable in a small
// test, but with the connection pool's own limited size (20) and every
// connection stuck in this same mutual wait, nothing ever freed up a
// connection for the detector's own retries to use either.
//
// Fixed by dropping the explicit transaction ENTIRELY in favor of the
// same "one atomic engine statement" shape set()'s nx path already
// uses, via a well-known MySQL idiom: `LAST_INSERT_ID(expr)` inside an
// `INSERT ... ON DUPLICATE KEY UPDATE` sets the CONNECTION's last-insert-
// id to `expr`'s value as part of that single statement, and the
// mysql2 driver hands that back directly as `result.insertId` - no
// separate read, no explicit transaction, no SELECT ... FOR UPDATE, and
// therefore none of the gap-lock pileup above. Verified empirically
// (not just reasoned about) to survive the identical 25-30-way
// concurrent-incr() scenario that hung the old version - see this
// round's final report.
// ---------------------------------------------------------------------
async function incr(key) {
  const pool = apSqlClient.getPool();
  const table = kvTable();
  const [result] = await pool.query(
    'INSERT INTO ' + table + ' (`key`, `value`, `version`, `expires_at`, `updated_at`) ' +
    'VALUES (:key, LAST_INSERT_ID(1), 1, NULL, NOW(3)) ' +
    'ON DUPLICATE KEY UPDATE ' +
    // `expires_at` is deliberately NOT referenced anywhere in this
    // UPDATE clause - leaving a column out of SET entirely is what
    // preserves whatever it already was, matching the local client's
    // `exp: entry.exp` carry-forward quirk documented above.
    '`value` = LAST_INSERT_ID(IF(`expires_at` IS NOT NULL AND `expires_at` <= NOW(3), 1, CAST(`value` AS SIGNED) + 1)), ' +
    '`version` = `version` + 1, ' +
    '`updated_at` = NOW(3)',
    { key }
  );
  return Number(result.insertId);
}

// ---------------------------------------------------------------------
// sadd(key, ...members) -> number of NEWLY added members
//
// Matches makeLocalClient().sadd: only genuinely new members (not
// already in the set - including a duplicate named twice in the SAME
// call) count toward the returned total. A single multi-row
// `INSERT IGNORE` against the (set_key, member) primary key gives this
// for free - MySQL silently skips any row (pre-existing OR a repeat
// within this same statement) that would violate the PK, and
// affectedRows only counts rows that were actually inserted.
// ---------------------------------------------------------------------
async function sadd(key, ...members) {
  if (!members.length) return 0;
  const pool = apSqlClient.getPool();
  const table = setsTable();
  const rowsSql = members.map(() => '(?, ?, NOW(3))').join(', ');
  const params = [];
  members.forEach((m) => { params.push(key, m); });
  const [result] = await pool.query(
    'INSERT IGNORE INTO ' + table + ' (set_key, member, added_at) VALUES ' + rowsSql,
    params
  );
  return result.affectedRows || 0;
}

// ---------------------------------------------------------------------
// srem(key, ...members) -> number actually removed
// ---------------------------------------------------------------------
async function srem(key, ...members) {
  if (!members.length) return 0;
  const pool = apSqlClient.getPool();
  const table = setsTable();
  const placeholders = members.map(() => '?').join(', ');
  const [result] = await pool.query(
    'DELETE FROM ' + table + ' WHERE set_key = ? AND member IN (' + placeholders + ')',
    [key, ...members]
  );
  return result.affectedRows || 0;
}

// ---------------------------------------------------------------------
// smembers(key) -> string[]
//
// Ordered by `added_at` (insertion order), matching the local client's
// own plain-JS-array insertion order - see this file's top-of-file
// comment and the schema file's own comment for why this matters (a
// bare PK-order scan would otherwise come back alphabetical-by-member,
// not insertion order). `member` is the tie-break for the rare case of
// two adds landing in the same DATETIME(3) millisecond.
// ---------------------------------------------------------------------
async function smembers(key) {
  const pool = apSqlClient.getPool();
  const table = setsTable();
  const [rows] = await pool.query(
    'SELECT member FROM ' + table + ' WHERE set_key = :key ORDER BY added_at ASC, member ASC',
    { key }
  );
  return rows.map((r) => r.member);
}

const rawExports = { get, set, del, mget, incr, sadd, srem, smembers };

// AP_SQL_LOG_LATENCY=1 (2026-12, real-SQL pilot-readiness test round) -
// opt-in, per-call timing for every method above, printed to stdout as
// it happens (never buffered/aggregated here - a driver script watching
// the output decides what to do with it). Zero effect, zero overhead
// shape-wise when unset (the exact same functions are exported
// unwrapped) - this never changes behavior or return values, only adds
// a console.log beside each real call.
function withLatencyLogging(fns) {
  if (process.env.AP_SQL_LOG_LATENCY !== '1') return fns;
  const wrapped = {};
  Object.keys(fns).forEach((name) => {
    wrapped[name] = async function (...args) {
      const startedAt = process.hrtime.bigint();
      try {
        return await fns[name](...args);
      } finally {
        const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
        console.log('[ap-sql-latency] ' + name + '(' + (args[0] != null ? JSON.stringify(String(args[0])) : '') + ') ' + ms.toFixed(1) + 'ms');
      }
    };
  });
  return wrapped;
}

module.exports = withLatencyLogging(rawExports);
