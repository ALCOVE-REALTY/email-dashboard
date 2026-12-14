// Attendance & Payroll - go-live checklist item 3 (docs/attendance-payroll/
// ROADMAP.md): reset the LOCAL dev file store before go-live, so test
// punches/leaves/outdoor requests/face templates/device bindings/etc. don't
// linger into the real launch, while real config (shift rules, holidays,
// policy, section access, departments) stays untouched.
//
// Usage:
//   node scripts/ap-reset-transactional.js
//     DRY RUN (default, no flag needed) - prints exactly what would be
//     cleared and what would be kept. Changes nothing.
//
//   node scripts/ap-reset-transactional.js --yes
//     Actually resets: writes a full backup of the CURRENT store
//     (store.backup-<datetime>.json, both config and transactional data,
//     untouched) into .local-store/attendance-test/, then clears only the
//     transactional keys (config keys are never touched), and backs up +
//     clears the calibration CSV if one exists.
//
// Safety (go-live checklist item 3/4, direct instruction):
//   - Refuses outright unless AP_LOCAL_STORE=1 - this script must NEVER
//     run against production Redis, and has no code path that could (it
//     only ever reads/writes the local JSON file apStore.js resolves to).
//   - Refuses if AP_KV_SQL_ENABLED=1 - that mode routes the "local" store
//     through SQL test_ap_kv/test_ap_sets tables instead of this JSON
//     file, which this script never touches; use
//     docs/attendance-payroll/sql/000_drop_test_ap_tables.sql instead.
//   - --yes only after Subhodeep has seen the dry-run output and said OK -
//     this script itself never gates that; it is a human process rule.
//
// What this script CANNOT touch: the Attendance & Payroll audit trail
// (settingsAuditLog.js's 'attendance-payroll-*' groups) always lives in
// the real production Redis, by design, even under AP_LOCAL_STORE=1 (see
// check-attendance-payroll-local-store.js) - there is no local copy of it
// to reset.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const apStore = require('../src/attendancePayroll/apStore');
const resetService = require('../src/attendancePayroll/localStoreResetService');

function printPlan(plan, storePath, calibrationCsvPath) {
  console.log('Local store file: ' + storePath);
  console.log('\nWould CLEAR ' + plan.clearValueKeys.length + ' value key(s):');
  plan.clearValueKeys.forEach((k) => console.log('  - ' + k));
  console.log('\nWould CLEAR ' + plan.clearSetKeys.length + ' set key(s):');
  plan.clearSetKeys.forEach((k) => console.log('  - ' + k));
  console.log('\nKEPT (real config, untouched) - ' + plan.keepValueKeys.length + ' value key(s), ' + plan.keepSetKeys.length + ' set key(s):');
  plan.keepValueKeys.forEach((k) => console.log('  - ' + k));
  plan.keepSetKeys.forEach((k) => console.log('  - ' + k));
  const calibrationExists = fs.existsSync(calibrationCsvPath);
  console.log('\nCalibration CSV (' + calibrationCsvPath + '): ' + (calibrationExists ? 'exists - would be backed up then cleared' : 'does not exist, nothing to do'));
  console.log('\nNOTE: the Attendance & Payroll audit trail (settingsAuditLog.js groups starting with "attendance-payroll-") always lives in the real production Redis, by design, even under AP_LOCAL_STORE=1 - this script cannot and does not touch it.');
}

function main() {
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');

  if (!apStore.isLocalStoreEnabled()) {
    console.error('Refusing: AP_LOCAL_STORE=1 is not set. This script only ever resets the LOCAL dev file store - it must never run against production Redis. Set AP_LOCAL_STORE=1 in your .env first.');
    process.exit(1);
    return;
  }
  if (apStore.isKvSqlEnabled()) {
    console.error('Refusing: AP_KV_SQL_ENABLED=1 is set - the "local" store is routed through SQL test_ap_kv/test_ap_sets tables in that mode, not store.json, and this script only ever touches the JSON file. Use docs/attendance-payroll/sql/000_drop_test_ap_tables.sql for the SQL test tables instead (ROADMAP item 6).');
    process.exit(1);
    return;
  }

  const storePath = apStore.getLocalStorePath();
  const backupDir = path.dirname(storePath);
  const calibrationCsvPath = process.env.AP_CALIBRATION_CSV_PATH || path.join(backupDir, 'calibration.csv');

  const result = resetService.resetLocalStore({
    storePath, calibrationCsvPath, backupDir, dryRun: !yes
  });

  printPlan(result.plan, storePath, calibrationCsvPath);

  if (!yes) {
    console.log('\nDRY RUN - nothing deleted. Show this output to Subhodeep and get an explicit OK before re-running with --yes (go-live checklist item 4).');
    return;
  }

  console.log('\nFull backup written: ' + result.backupPath);
  if (result.calibrationCleared) console.log('Calibration CSV backed up to: ' + result.calibrationBackupPath + ' and cleared.');
  console.log(
    '\nReset complete - ' + result.plan.clearValueKeys.length + ' value key(s) and ' +
    result.plan.clearSetKeys.length + ' set key(s) removed. Config (rule versions, holidays, policy, section access, departments) untouched.'
  );
}

main();
