// Attendance & Payroll - apSqlClient.js guard logic (2026-12). Fully
// deterministic: resolveTablePrefix()/tableName() are pure and never
// touch the network - getPool() (the only function that would ever open
// a real MySQL connection) is never called here, so this suite makes
// zero real DB calls, same as every other check-*.js script.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
function checkThrows(label, fn, matcher) {
  try {
    fn();
    fail++; failures.push(label + ' (did not throw)');
    console.log('[FAIL]', label, '- did not throw');
  } catch (err) {
    const ok = matcher ? matcher(err.message) : true;
    check(label, ok);
  }
}

const apStore = require('../src/attendancePayroll/apStore');
const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');

const realIsLocalStoreEnabled = apStore.isLocalStoreEnabled;
function withLocalStoreEnabled(value, fn) {
  apStore.isLocalStoreEnabled = () => value;
  try { fn(); } finally { apStore.isLocalStoreEnabled = realIsLocalStoreEnabled; }
}
function withPrefix(value, fn) {
  const prev = process.env.AP_DB_TABLE_PREFIX;
  if (value === undefined) delete process.env.AP_DB_TABLE_PREFIX; else process.env.AP_DB_TABLE_PREFIX = value;
  try { fn(); } finally {
    if (prev === undefined) delete process.env.AP_DB_TABLE_PREFIX; else process.env.AP_DB_TABLE_PREFIX = prev;
  }
}
function withPilotMode(value, fn) {
  const prev = process.env.AP_PILOT_MODE;
  if (value === undefined) delete process.env.AP_PILOT_MODE; else process.env.AP_PILOT_MODE = value;
  try { fn(); } finally {
    if (prev === undefined) delete process.env.AP_PILOT_MODE; else process.env.AP_PILOT_MODE = prev;
  }
}

console.log('='.repeat(70));
console.log('apSqlClient.js - AP_DB_TABLE_PREFIX guard (structural, never a prompt)');
console.log('='.repeat(70));

withPrefix(undefined, () => {
  checkThrows('no AP_DB_TABLE_PREFIX configured at all - refuses, never silently defaults',
    () => apSqlClient.resolveTablePrefix(),
    (msg) => /not configured/i.test(msg));
});

withPrefix('something_else_', () => {
  checkThrows('an invalid AP_DB_TABLE_PREFIX value (neither ap_ nor test_ap_) - refuses',
    () => apSqlClient.resolveTablePrefix(),
    (msg) => /must be exactly/i.test(msg));
});

withLocalStoreEnabled(true, () => {
  withPrefix('ap_', () => {
    checkThrows('AP_LOCAL_STORE=1 (local/test) + AP_DB_TABLE_PREFIX=ap_ (production) - refuses, never connects to production from local/test',
      () => apSqlClient.resolveTablePrefix(),
      (msg) => /production/i.test(msg) && /local\/test/i.test(msg));
  });
  withPrefix('test_ap_', () => {
    check('AP_LOCAL_STORE=1 (local/test) + AP_DB_TABLE_PREFIX=test_ap_ (matching) - resolves cleanly',
      apSqlClient.resolveTablePrefix() === 'test_ap_');
    check('tableName() applies the resolved prefix correctly',
      apSqlClient.tableName('punches') === 'test_ap_punches');
  });
});

withLocalStoreEnabled(false, () => {
  withPrefix('test_ap_', () => {
    checkThrows('NOT local/test (production-like) + AP_DB_TABLE_PREFIX=test_ap_ (test) - refuses, never lets a test prefix run in production',
      () => apSqlClient.resolveTablePrefix(),
      (msg) => /test/i.test(msg) && /production/i.test(msg));
  });
  withPrefix('ap_', () => {
    check('NOT local/test (production-like) + AP_DB_TABLE_PREFIX=ap_ (matching) - resolves cleanly',
      apSqlClient.resolveTablePrefix() === 'ap_');
    check('tableName() applies the resolved prefix correctly in production context too',
      apSqlClient.tableName('punches') === 'ap_punches');
  });
});

console.log('='.repeat(70));
console.log('AP_PILOT_MODE guard (2026-12, pilot - real usage against pilot_ap_*, never mixed with production ap_* or a disposable test_ap_* run)');
console.log('='.repeat(70));

withLocalStoreEnabled(false, () => {
  withPilotMode(undefined, () => {
    withPrefix('pilot_ap_', () => {
      checkThrows('AP_DB_TABLE_PREFIX=pilot_ap_ without AP_PILOT_MODE=1 - refuses (a pilot prefix is never inferred just from the string itself)',
        () => apSqlClient.resolveTablePrefix(),
        (msg) => /production/i.test(msg));
    });
  });
  withPilotMode('1', () => {
    withPrefix('ap_', () => {
      checkThrows('AP_PILOT_MODE=1 + AP_DB_TABLE_PREFIX=ap_ (production) - refuses, pilot can never resolve to the real production prefix',
        () => apSqlClient.resolveTablePrefix(),
        (msg) => /pilot/i.test(msg));
    });
    withPrefix('test_ap_', () => {
      checkThrows('AP_PILOT_MODE=1 + AP_DB_TABLE_PREFIX=test_ap_ - refuses, pilot can never resolve to the test prefix either',
        () => apSqlClient.resolveTablePrefix(),
        (msg) => /pilot/i.test(msg));
    });
    withPrefix('pilot_ap_', () => {
      check('AP_PILOT_MODE=1 + AP_DB_TABLE_PREFIX=pilot_ap_ (matching) - resolves cleanly',
        apSqlClient.resolveTablePrefix() === 'pilot_ap_');
      check('tableName() applies the pilot prefix correctly',
        apSqlClient.tableName('kv') === 'pilot_ap_kv');
    });
  });
});

withLocalStoreEnabled(true, () => {
  withPilotMode('1', () => {
    withPrefix('pilot_ap_', () => {
      checkThrows('AP_LOCAL_STORE=1 (local/test) and AP_PILOT_MODE=1 (pilot) both set - refuses outright, pilot must never be mistaken for a disposable test run',
        () => apSqlClient.resolveTablePrefix(),
        (msg) => /local\/test/i.test(msg) && /pilot/i.test(msg));
    });
  });
});

console.log('='.repeat(70));
console.log(pass + '/' + (pass + fail) + ' passed');
if (fail > 0) {
  console.log('FAILURES:');
  failures.forEach((f) => console.log(' -', f));
  process.exitCode = 1;
}
console.log('='.repeat(70));
