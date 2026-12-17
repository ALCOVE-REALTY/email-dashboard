// Attendance & Payroll - SQL driver/migration round, strategy pivot: test
// suite for the GENERIC KV adapter, src/attendancePayroll/sql/
// apKvSqlClient.js, against test_ap_kv/test_ap_sets.
//
// Same hard rules as scripts/check-attendance-payroll-sql-holidays.js
// (read that file's own header first if touching this one) - this suite
// may ONLY ever run against the test_ap_ prefix, refuses outright before
// opening any connection otherwise, and SKIPS cleanly (never a
// misleading [FAIL]) when AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE aren't
// configured - the normal state in this sandboxed agent checkout, which
// has never had real MySQL credentials available to it (confirmed: ROADMAP.md
// notes this same local checkout's .env has neither KV_REST_API_* nor any
// AP_SQL_* configured). Every row is tagged check_source=
// 'agent-sql-kv-test' and uses key/set-key prefixes reserved to this
// suite only (never a real ap-*/subh-* key shape), cleaned up by that
// exact prefix at both START (in case a previous run crashed) and END.
//
// IMPORTANT HONESTY NOTE for whoever next runs this with real credentials
// configured: the concurrency sections below (two nx claims that MUST
// never both "win") are the one part of this whole round that genuinely
// needs a real, concurrent MySQL connection to prove anything - they
// were never executed against test_ap_kv itself in this agent's own
// sandbox (no credentials existed to do so). They WERE executed, and
// passed, against a disposable, ephemeral, local-only MySQL instance
// (not this repo's alcove_attendance database at all) as a one-off
// empirical check while writing apKvSqlClient.js - see this round's final
// report for those exact results. This committed script is what actually
// re-proves it against the real test_ap_ tables once real credentials are
// configured - treat a first real run of this file's own concurrency
// checks as the actual first confirmation in this repo's own database,
// not a formality.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0, skipped = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
function describeError(err) {
  if (err && err.name === 'AggregateError' && Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => (e && (e.code || e.message)) || String(e)).join('; ');
  }
  return (err && (err.code ? err.code + ' - ' : '') + (err.message || String(err))) || 'unknown error';
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + describeError(err) + ')'); console.log('[FAIL]', label, '- threw:', describeError(err)); }
}
function skip(label) { skipped++; console.log('[skip]', label); }

const KEY_PREFIX = 'agent-kv-test:';
const SET_PREFIX = 'agent-kv-test-set:';

async function main() {
  console.log('='.repeat(70));
  console.log('AP generic KV SQL adapter - test_ap_kv / test_ap_sets ONLY');
  console.log('='.repeat(70));

  const configuredPrefix = String(process.env.AP_DB_TABLE_PREFIX || '').trim();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const sqlTestModeOn = apSqlClient.isSqlTestModeEnabled();
  if (configuredPrefix && configuredPrefix !== 'test_ap_') {
    console.error('REFUSING: AP_DB_TABLE_PREFIX="' + configuredPrefix + '" - this suite only ever runs against "test_ap_". Unset it or set it to "test_ap_" before running this file.');
    process.exitCode = 1;
    return;
  }

  const haveCreds = Boolean(process.env.AP_SQL_HOST && process.env.AP_SQL_USER && process.env.AP_SQL_PASSWORD && process.env.AP_SQL_DATABASE);
  if (!configuredPrefix || !sqlTestModeOn || !haveCreds) {
    console.log('[skip] No real test_ap_kv/test_ap_sets connection configured in this environment (needs AP_DB_TABLE_PREFIX=test_ap_, AP_SQL_TEST_MODE=1, and AP_SQL_HOST/PORT/USER/PASSWORD/DATABASE) - this suite needs a genuine MySQL connection and refuses to fabricate a result, so it is skipped, not failed.');
    skip('real test_ap_kv/test_ap_sets integration checks (no credentials configured)');
    console.log('='.repeat(70));
    console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
    console.log('='.repeat(70));
    return;
  }

  const kv = require('../src/attendancePayroll/sql/apKvSqlClient');

  let resolvedPrefix;
  try {
    resolvedPrefix = apSqlClient.resolveTablePrefix();
  } catch (err) {
    console.error('REFUSING: apSqlClient itself refused to resolve a table prefix:', err.message);
    process.exitCode = 1;
    return;
  }
  if (resolvedPrefix !== apSqlClient.TEST_PREFIX) {
    console.error('REFUSING: resolved prefix is "' + resolvedPrefix + '", not "' + apSqlClient.TEST_PREFIX + '" - refusing to run any real query.');
    process.exitCode = 1;
    return;
  }
  console.log('Resolved prefix: ' + resolvedPrefix + ' (confirmed test-only) - proceeding with real queries against ' + apSqlClient.tableName('kv') + ' / ' + apSqlClient.tableName('sets') + '.');

  const pool = apSqlClient.getPool();
  async function cleanupTestRows() {
    await pool.query('DELETE FROM ' + apSqlClient.tableName('kv') + ' WHERE `key` LIKE :p', { p: KEY_PREFIX + '%' });
    await pool.query('DELETE FROM ' + apSqlClient.tableName('sets') + ' WHERE set_key LIKE :p', { p: SET_PREFIX + '%' });
  }

  try {
    await cleanupTestRows(); // in case a previous run crashed mid-test

    console.log('-'.repeat(70));
    console.log('get / set / del / mget');
    console.log('-'.repeat(70));
    await checkAsync('get on a missing key returns null', async () => (await kv.get(KEY_PREFIX + 'missing')) === null);
    await checkAsync('set then get round-trips the exact value', async () => {
      await kv.set(KEY_PREFIX + 'basic1', 'hello world');
      return (await kv.get(KEY_PREFIX + 'basic1')) === 'hello world';
    });
    await checkAsync('plain set overwrites unconditionally (no nx)', async () => {
      await kv.set(KEY_PREFIX + 'basic1', 'second value');
      return (await kv.get(KEY_PREFIX + 'basic1')) === 'second value';
    });
    await checkAsync('del returns 1 for an existing key, and it is gone after', async () => {
      const r = await kv.del(KEY_PREFIX + 'basic1');
      const after = await kv.get(KEY_PREFIX + 'basic1');
      return r === 1 && after === null;
    });
    await checkAsync('del returns 0 for a key that never existed', async () => (await kv.del(KEY_PREFIX + 'never')) === 0);
    await checkAsync('mget returns values/nulls in matching positions', async () => {
      await kv.set(KEY_PREFIX + 'mgetA', 'A');
      await kv.set(KEY_PREFIX + 'mgetB', 'B');
      const [a, missing, b] = await kv.mget(KEY_PREFIX + 'mgetA', KEY_PREFIX + 'mgetMissing', KEY_PREFIX + 'mgetB');
      return a === 'A' && missing === null && b === 'B';
    });

    console.log('-'.repeat(70));
    console.log('ex / lazy expiry (server-clock based)');
    console.log('-'.repeat(70));
    await checkAsync('a key set with ex=1 is readable immediately and gone ~1.3s later (swept by get)', async () => {
      await kv.set(KEY_PREFIX + 'ex1', 'will expire', { ex: 1 });
      const immediate = await kv.get(KEY_PREFIX + 'ex1');
      await new Promise((r) => setTimeout(r, 1300));
      const afterExpiry = await kv.get(KEY_PREFIX + 'ex1');
      return immediate === 'will expire' && afterExpiry === null;
    });

    console.log('-'.repeat(70));
    console.log('nx claim - no contention (sequential sanity)');
    console.log('-'.repeat(70));
    await checkAsync('nx set on a brand-new key wins', async () => (await kv.set(KEY_PREFIX + 'nxFresh', 'first', { nx: true })) === 'OK');
    await checkAsync('nx set on that SAME key again (not expired) loses, value unchanged', async () => {
      const r = await kv.set(KEY_PREFIX + 'nxFresh', 'second', { nx: true });
      const val = await kv.get(KEY_PREFIX + 'nxFresh');
      return r === null && val === 'first';
    });
    await checkAsync('nx set on an EXPIRED key reclaims it', async () => {
      await kv.set(KEY_PREFIX + 'nxExpiring', 'owner-A', { nx: true, ex: 1 });
      await new Promise((r) => setTimeout(r, 1300));
      const r = await kv.set(KEY_PREFIX + 'nxExpiring', 'owner-B', { nx: true });
      const val = await kv.get(KEY_PREFIX + 'nxExpiring');
      return r === 'OK' && val === 'owner-B';
    });

    console.log('-'.repeat(70));
    console.log('nx claim - REAL CONCURRENCY (the genuinely tricky part)');
    console.log('-'.repeat(70));
    for (let trial = 0; trial < 5; trial++) {
      const key = KEY_PREFIX + 'raceFresh' + trial;
      const N = 20;
      await checkAsync('trial ' + trial + ': exactly 1 of ' + N + ' simultaneous nx claims on a FRESH key wins', async () => {
        const results = await Promise.all(Array.from({ length: N }, (_, i) => kv.set(key, 'claimant-' + i, { nx: true })));
        const winners = results.filter((r) => r === 'OK');
        return winners.length === 1;
      });
    }
    for (let trial = 0; trial < 5; trial++) {
      const key = KEY_PREFIX + 'raceExpired' + trial;
      await kv.set(key, 'original-owner', { nx: true, ex: 1 });
      await new Promise((r) => setTimeout(r, 1300));
      const N = 20;
      await checkAsync('trial ' + trial + ': exactly 1 of ' + N + ' simultaneous nx RECLAIMS on an expired key wins', async () => {
        const results = await Promise.all(Array.from({ length: N }, (_, i) => kv.set(key, 'reclaimer-' + i, { nx: true })));
        const winners = results.filter((r) => r === 'OK');
        return winners.length === 1;
      });
    }

    console.log('-'.repeat(70));
    console.log('incr - sequential + concurrency (no lost updates)');
    console.log('-'.repeat(70));
    await checkAsync('incr on a missing key starts at 1', async () => (await kv.incr(KEY_PREFIX + 'incrNew')) === 1);
    await checkAsync('incr again returns 2', async () => (await kv.incr(KEY_PREFIX + 'incrNew')) === 2);
    for (let trial = 0; trial < 3; trial++) {
      const key = KEY_PREFIX + 'incrRace' + trial;
      const N = 25;
      await checkAsync('trial ' + trial + ': ' + N + ' concurrent incr() calls produce exactly {1..' + N + '}, no duplicates/gaps', async () => {
        const results = await Promise.all(Array.from({ length: N }, () => kv.incr(key)));
        const sortedUnique = Array.from(new Set(results)).sort((a, b) => a - b);
        const expected = Array.from({ length: N }, (_, i) => i + 1);
        return JSON.stringify(sortedUnique) === JSON.stringify(expected);
      });
    }

    console.log('-'.repeat(70));
    console.log('sadd / srem / smembers');
    console.log('-'.repeat(70));
    await checkAsync('sadd counts only newly-added members (incl. a dup within the same call)', async () => (await kv.sadd(SET_PREFIX + '1', 'x', 'y', 'y')) === 2);
    await checkAsync('sadd again with one old + one new member counts only the new one', async () => (await kv.sadd(SET_PREFIX + '1', 'x', 'z')) === 1);
    await checkAsync('smembers returns all 3 distinct members', async () => {
      const members = await kv.smembers(SET_PREFIX + '1');
      return members.length === 3 && ['x', 'y', 'z'].every((m) => members.includes(m));
    });
    await checkAsync('srem removes exactly the existing member, ignores a non-member', async () => {
      const removed = await kv.srem(SET_PREFIX + '1', 'y', 'not-there');
      const members = await kv.smembers(SET_PREFIX + '1');
      return removed === 1 && members.length === 2 && !members.includes('y');
    });
    await checkAsync('del() also clears a set under the same key name (matches real Redis DEL, which removes a key regardless of type)', async () => {
      await kv.sadd(SET_PREFIX + '2', 'a', 'b');
      const r = await kv.del(SET_PREFIX + '2');
      const after = await kv.smembers(SET_PREFIX + '2');
      return r === 1 && after.length === 0;
    });
  } finally {
    try {
      await cleanupTestRows();
    } catch (err) {
      console.error('WARNING: cleanup of test rows failed:', describeError(err), '- you may need to manually delete rows with key/set_key LIKE "' + KEY_PREFIX + '%"/"' + SET_PREFIX + '%" from test_ap_kv / test_ap_sets.');
    }
  }

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed, ' + skipped + ' skipped');
  if (fail > 0) {
    console.log('FAILURES:');
    failures.forEach((f) => console.log(' -', f));
    process.exitCode = 1;
  }
  console.log('='.repeat(70));
}

// A real mysql2 pool's open sockets otherwise keep the process alive
// forever after main() resolves (found live, 2026-12, normalized-stores
// round - this suite had never actually been run against a real
// connection before that round, since no real test_ap_* credentials
// were available until then; see that round's final report). An
// explicit exit after main() settles is the fix, not a workaround.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error('SUITE CRASHED:', describeError(err));
    process.exit(1);
  });
