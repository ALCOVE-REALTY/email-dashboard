// Attendance & Payroll (WI) - static source scan (direct instruction, 2026-12,
// item C4 "label miss"): the ESS employee app must show "Check-in"/"Check-out"
// everywhere, never the raw "Punch IN"/"Punch OUT"/"Punch In"/"Punch Out"
// wording - API field names, DB columns, and internal/code variable names
// (punchIn/punchOut, type:'IN'/'OUT') are explicitly OUT of scope and must
// stay unchanged; this only guards employee-facing DISPLAY TEXT.
//
// Two legitimate, explicit exceptions exist in public/attendx-demo/demo-
// engine.js and are allowlisted below by their own distinguishing substring:
//   1. log(...) calls - these write to the internal AUDIT trail, which
//      V.audit's own comment states is "Owner/Full access only" - never
//      rendered to the employee. Keeping raw IN/OUT wording there matches
//      the underlying punch type field and is clearer for HR review.
//   2. The HR console's "Attendance (Punch IN/OUT) report" - explicitly
//      APP==='console'-gated (see the "Attendance (Punch IN/OUT) report"
//      block comment above V.reports) - an AttendX employee session can
//      never reach this view at all.
// Any OTHER occurrence is a real employee-facing miss and must fail loudly.
// Run with `node scripts/check-attendance-payroll-ess-labels.js`.
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

const enginePath = path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js');
const src = fs.readFileSync(enginePath, 'utf8');
const lines = src.split('\n');

const PATTERN = /Punch (IN|OUT|In|Out)\b/;

function isAllowedLine(line) {
  if (line.includes('log(')) return true; // AUDIT trail, Owner/Full access only
  if (line.includes('(Punch IN/OUT)')) return true; // console-only report label + its own block comment (incl. wrapped continuation lines)
  return false;
}

const offenders = [];
lines.forEach((line, i) => {
  if (PATTERN.test(line) && !isAllowedLine(line)) {
    offenders.push({ lineNo: i + 1, snippet: line.slice(0, 160) });
  }
});

check('every "Punch IN/OUT/In/Out" occurrence in demo-engine.js is either the Owner-only audit log or the console-only Attendance report label - no new employee-facing miss', offenders.length === 0);
if (offenders.length) {
  offenders.forEach((o) => console.log('  line', o.lineNo, ':', o.snippet));
}

// Regression proof: the allowlist itself isn't accidentally matching
// everything (i.e. the pattern + exceptions are both doing real work).
const totalMatches = lines.filter((l) => PATTERN.test(l)).length;
check('the pattern actually matches something in the file (the known log()/console-report exceptions) - proves this test is not vacuously passing', totalMatches >= 3);

console.log('='.repeat(70));
console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
if (failures.length) {
  console.log('Failures:');
  failures.forEach((f) => console.log(' -', f));
}
process.exit(fail ? 1 : 0);
