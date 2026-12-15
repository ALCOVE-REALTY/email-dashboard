// Attendance & Payroll - scripts/ap-cleanup-test-sql.js safety guard
// (2026-12-15, after a real finding: its table-discovery query had no
// TABLE_TYPE filter, so it also discovered this feature's own test_v_*
// SQL views and then attempted DELETE FROM on them, which MySQL refuses
// for a non-trivial view - ER_NON_UPDATEABLE_TABLE or similar).
//
// Deliberately a pure text/source scan, same shape as
// check-attendance-payroll-sql-test-mode-gating.js - no real MySQL
// connection, no credentials needed, instant, and still able to assert
// every property below since they are all properties of the SOURCE
// (the literal SQL text + the absence/presence of certain statements),
// never of a live database's actual contents. This suite cannot and
// does not exercise the real DELETE-against-a-live-database path (no
// AP_SQL_* credentials in this environment) - that remains a manual,
// office-network-only verification per docs/attendance-payroll/
// DEPLOY_NOTES.md.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const SCRIPT_PATH = path.join(__dirname, 'ap-cleanup-test-sql.js');
const src = fs.readFileSync(SCRIPT_PATH, 'utf8');

console.log('='.repeat(70));
console.log('ap-cleanup-test-sql.js - safety properties (source scan, no real DB)');
console.log('='.repeat(70));

// Pull out the actual discovery query's JS string literal and eval it, so
// what we assert against is the literal SQL text the script would really
// send to MySQL - not a guess about what the source "probably" says.
const discoveryLiteralMatch = src.match(/"SELECT TABLE_NAME[\s\S]*?ORDER BY TABLE_NAME"/);
check('discovery query literal found in source', Boolean(discoveryLiteralMatch));
const discoverySql = discoveryLiteralMatch ? eval(discoveryLiteralMatch[0]) : '';

// (d) Views must never be discovered/touched: the query must filter to
// real tables only. Confirms the 2026-12-15 fix (item C(d)) is in place.
check('discovery query filters to TABLE_TYPE = \'BASE TABLE\' (views are never discovered, so never DELETE-attempted)',
  /TABLE_TYPE\s*=\s*'BASE TABLE'/.test(discoverySql));

// (a) The LIKE pattern must send a single backslash before each
// underscore to MySQL (MySQL's own '\_' escape, so '_' is matched
// literally rather than as a single-char wildcard) - NOT a literal
// double backslash, which would arrive at MySQL as an escaped literal
// backslash followed by an unescaped '_' wildcard.
const likeMatch = discoverySql.match(/LIKE '([^']*)'/);
check('LIKE pattern present in discovery query', Boolean(likeMatch));
const likePattern = likeMatch ? likeMatch[1] : '';
check('LIKE pattern is exactly test\\_ap\\_% (single backslash per underscore) once it reaches MySQL - confirmed by evaluating the JS source, not assumed',
  likePattern === 'test\\_ap\\_%');
// Defensive, explicit character-code check (belt-and-braces on top of the
// string-equality check above) - a single backslash is charCode 92,
// occurring exactly twice (before each underscore), never charCode 92
// twice in a row (which would mean a literal double backslash reached
// MySQL instead of one escaped '_').
const backslashIndexes = [...likePattern].reduce((acc, ch, i) => (ch === '\\' ? acc.concat(i) : acc), []);
check('exactly 2 single backslash characters in the LIKE pattern (one per escaped underscore), never a doubled backslash',
  backslashIndexes.length === 2 && backslashIndexes.every((i) => likePattern[i + 1] === '_') && likePattern[backslashIndexes[0] - 1] !== '\\');

// (b) The discovery query's prefix must be a hardcoded literal, never
// built from process.env.AP_DB_TABLE_PREFIX at runtime - confirmed two
// ways: (i) the literal itself contains the real 'test_ap_' text, not a
// template/interpolation placeholder, and (ii) there is a separate, hard
// assert earlier in the file that refuses outright unless
// AP_DB_TABLE_PREFIX is exactly 'test_ap_', regardless of its actual
// runtime value - either property alone would satisfy the standing
// safety bar; this script has both.
check('discovery query\'s table-name prefix is a hardcoded literal ("test\\_ap\\_%"), never built from process.env.AP_DB_TABLE_PREFIX',
  !/\$\{[^}]*AP_DB_TABLE_PREFIX[^}]*\}/.test(discoveryLiteralMatch[0]) && !discoveryLiteralMatch[0].includes('process.env'));
check('a separate hard assert refuses to run unless AP_DB_TABLE_PREFIX is exactly "test_ap_", independent of the discovery query\'s own hardcoded literal',
  /prefix\s*!==\s*'test_ap_'/.test(src) && /return fail\(/.test(src));

// (c) Only row-level deletion is ever used - DROP TABLE / TRUNCATE must
// never appear anywhere in the file as an executable statement (only
// mentioned, if at all, in comments documenting what this script does
// NOT do).
const executableLines = src.split('\n').filter((line) => !line.trim().startsWith('//'));
const executableSrc = executableLines.join('\n');
check('DELETE FROM is used to clear rows', /pool\.query\(\s*'DELETE FROM/.test(executableSrc));
check('DROP TABLE never appears as an executable statement anywhere in the file',
  !/pool\.query\([^)]*DROP TABLE/i.test(executableSrc) && !/DROP TABLE/i.test(executableSrc.replace(/console\.(log|error)\([^)]*\)/g, '')));
check('TRUNCATE never appears as an executable statement anywhere in the file',
  !/pool\.query\([^)]*TRUNCATE/i.test(executableSrc) && !/TRUNCATE/i.test(executableSrc.replace(/console\.(log|error)\([^)]*\)/g, '')));

console.log('='.repeat(70));
console.log(pass + '/' + (pass + fail) + ' passed');
if (fail > 0) {
  console.log('FAILURES:');
  failures.forEach((f) => console.log(' -', f));
  process.exitCode = 1;
}
console.log('='.repeat(70));
