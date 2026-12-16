// Attendance & Payroll (WI) - AttendX employee app "Reporting line" screen
// (direct instruction, 2026-12): the old V.org() always showed a hardcoded
// "HR Team" card at the top, even for employees whose department genuinely
// has no HOD. This suite confirms the real fix: the fake HR Team card is
// gone, the chain is built ONLY from real WI data (DEPTS[].hod via l1Of),
// a genuine two-level HOD-of-HOD shows both levels, and a department with
// no HOD shows "Reporting manager not set - contact HR" instead of a fake
// approver card.
//
// Drives the REAL public/attendx-demo/demo-engine.js file (not a
// re-implementation) in a real headless browser, same pattern as
// check-attendance-payroll-home-ui.js - V.org() is a plain top-level
// function declaration (already window-exposed), called directly after
// overriding ME/DEPTS as page globals, no DOM scraping needed.
// Run with `node scripts/check-attendance-payroll-org-ui.js`.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

let PORT;
function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/demo-engine.js') {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'demo-engine.js'), 'utf8'));
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html><body><div id="uav" class="chipu"><span class="nm"></span></div><script src="/demo-engine.js"></script></body></html>');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function orgHtml(page, empId, deptsOverride) {
  return page.evaluate(({ empId, deptsOverride }) => {
    ME = empId;
    if (deptsOverride) DEPTS = deptsOverride;
    return V.org();
  }, { empId, deptsOverride });
}

async function main() {
  const server = await startServer();
  PORT = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', () => {}); // top-level init code throws harmlessly in this minimal shell (documented in home-ui's own suite) - unrelated to V.org()
  await page.goto('http://127.0.0.1:' + PORT + '/');

  console.log('='.repeat(70));
  console.log('Reporting line (V.org, real ESS employee view, S.role==="emp")');
  console.log('='.repeat(70));

  // ALC1042 (Arindam Saha, Finance) reports to ALC1001 (Finance's real HOD,
  // per DEPTS' own seed data) - one real level, no synthetic override.
  const h1 = await orgHtml(page, 'ALC1042');
  check('no hardcoded "HR Team" card anywhere in the real one-HOD case', !h1.includes('HR Team'));
  check('title is "Reporting line"', h1.includes('<h3>Reporting line</h3>'));
  check('subtitle names the REAL HOD by name (dynamic, 2026-12-16 fix - not the old static "...go to your HOD")', h1.includes('Your leave, WFH &amp; attendance requests go to Rajarshi Basu') || h1.includes('Your leave, WFH & attendance requests go to Rajarshi Basu'));
  check('the real HOD (Rajarshi Basu) appears with the Approver badge', h1.includes('Rajarshi Basu') && h1.includes('>Approver<'));
  check('no "Reporting manager not set" text when a real HOD exists', !h1.includes('Reporting manager not set'));

  // ALC1084 (Moumita Roy, HR dept) - DEPTS' own seed has HR's hod:'' (no
  // HOD at all) - the genuine no-manager case.
  const h2 = await orgHtml(page, 'ALC1084');
  check('no hardcoded "HR Team" card in the no-HOD case either', !h2.includes('HR Team'));
  check('no-HOD case shows the real fallback text, never a fake approver card', h2.includes('Reporting manager not set') && h2.includes('contact HR'));
  check('no-HOD case never shows a stray "Approver" badge (nothing to approve-badge)', !h2.includes('>Approver<'));

  // Synthetic 2-level chain: ALC1001 (Finance's own HOD) is made to
  // themselves report to ALC1096 (Sales & CRM's real HOD, per DEPTS) by
  // overriding DEPTS so Finance's hod is unchanged but ALC1001's OWN dept
  // ("Finance") now also exists as a distinct higher department pointing
  // to ALC1096 - mirrors this test file's own documented convention
  // (home-ui's suite overrides PUNCHES/Date the same way) of overriding a
  // page global directly rather than guessing the real seed has 2 levels
  // (it doesn't, confirmed by reading DEPTS before writing this test).
  const deptsWithTwoLevels = [
    { name: 'Finance', hod: 'ALC1001', mgr: true },
    { name: 'Projects', hod: 'ALC1001', mgr: true },
    { name: 'Design', hod: 'ALC1001', mgr: true },
    { name: 'Sales & CRM', hod: 'ALC1096', mgr: true },
    { name: 'HR', hod: '', mgr: false }
  ];
  // ALC1001's own dept field is 'Finance' in the real seed (self-referential
  // as that dept's own HOD) - l1Of('ALC1001') would correctly return null
  // there (the self-reference guard). To exercise the real HOD-of-HOD
  // rendering branch without touching any employee's own dept field, this
  // override instead re-points ALC1001's EMPS entry at a synthetic 'Senior
  // Mgmt' department (same employee object, shallow-copied) whose own hod
  // is ALC1096 - so l1Of('ALC1001') genuinely resolves to ALC1096.
  const h3 = await page.evaluate(({ depts }) => {
    ME = 'ALC1042';
    DEPTS = depts.concat([{ name: 'Senior Mgmt', hod: 'ALC1096', mgr: true }]);
    const original = EMPS.find((e) => e.id === 'ALC1001');
    const savedDept = original.dept;
    original.dept = 'Senior Mgmt';
    const html = V.org();
    original.dept = savedDept; // restore immediately - EMPS is shared global state across every test in this file
    return html;
  }, { depts: deptsWithTwoLevels });
  check('two-level chain: no "HR Team" card', !h3.includes('HR Team'));
  check('two-level chain: both the HOD-of-HOD (Ananya Sen, ALC1096) and the direct HOD (Rajarshi Basu) appear', h3.includes('Rajarshi Basu') && h3.includes('Ananya Sen'));
  check('two-level chain: exactly 2 Approver badges (HOD-of-HOD + HOD), not 1', (h3.match(/>Approver</g) || []).length === 2);

  await browser.close();
  server.close();

  console.log('='.repeat(70));
  console.log(pass + '/' + (pass + fail) + ' passed' + (fail ? ', ' + fail + ' FAILED' : ''));
  if (failures.length) { console.log('Failed checks:'); failures.forEach((f) => console.log(' -', f)); }
  process.exit(fail ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
