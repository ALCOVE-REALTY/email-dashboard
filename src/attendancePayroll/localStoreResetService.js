// Attendance & Payroll - go-live checklist item 3 (docs/attendance-payroll/
// ROADMAP.md): a backup-first, dry-run-default reset of the LOCAL dev file
// store (apStore.js's own store.json, used only when AP_LOCAL_STORE=1).
// Pure classify/apply logic lives here so scripts/ap-reset-transactional.js
// (the CLI) and its test suite share one implementation.
//
// What gets cleared (go-live checklist item 1 - "faka thakbe live-er din":
// test punches, leave/WFH/outdoor requests+access, comp-off approvals,
// face templates, device bindings, punch blocks/flags/cooldown, OTP/
// session state, office locations, payroll runs, salary revisions) vs what
// stays (item 2 - "thakbe, real config": rule versions/shift policy,
// holidays, policy settings, section access grants, departments). A value
// or set key that matches none of the CLEAR patterns below is kept by
// default - a future new store that forgets to register here is left
// alone rather than accidentally wiped.
//
// NOTE on the Attendance & Payroll audit trail: settingsAuditLog.js's
// 'attendance-payroll-*' groups are intentionally NOT routed through
// apStore.js even under AP_LOCAL_STORE=1 (confirmed by
// check-attendance-payroll-local-store.js section 5) - they always live in
// the real production Redis, shared with every other owner-settings
// feature. This module has no way to touch them, and must not try to.
const fs = require('fs');
const path = require('path');

const CLEAR_VALUE_PREFIXES = [
  'ap-punch:',
  'ap-punch-face-fail:',
  'ap-punch-face-lock:',
  'ap-punch-attempt-counted:',
  'ap-calibration-mode-active:',
  'ap-punch-nonce:',
  'ap-face-challenge:',
  'ap-leave-request:',
  'ap-leave-ledger:',
  'ap-outdoor-request:',
  'ap-outdoor-access:',
  'ap-co-approval:',
  'ap-face-template:',
  'ap-device-binding:',
  'ap-device-owner:',
  'ap-punch-block:',
  'ap-punch-spoof-count:',
  'ap-sface-verify:',
  'ap-otp:',
  'ap-emp-session-epoch:',
  'ap-onetime-code:',
  'ap-office-location:',
  'ap-payroll-run:',
  'ap-salary-revision:'
];

const CLEAR_SET_KEYS = new Set([
  'ap-punch-ids',
  'ap-punch-face-lock-empcodes',
  'ap-leave-request-ids',
  'ap-leave-ledger-ids',
  'ap-outdoor-request-ids',
  'ap-outdoor-access-ids',
  'ap-face-template-emp-codes',
  'ap-punch-blocked-empcodes',
  'ap-sface-verify-ids',
  'ap-office-location-ids',
  'ap-payroll-run-cycles',
  'ap-salary-emp-codes'
]);

function isClearValueKey(key) {
  return CLEAR_VALUE_PREFIXES.some((p) => key.startsWith(p));
}
function isClearSetKey(key) {
  return CLEAR_SET_KEYS.has(key);
}

function buildPlan(storeData) {
  const values = (storeData && storeData.values) || {};
  const sets = (storeData && storeData.sets) || {};
  const clearValueKeys = Object.keys(values).filter(isClearValueKey).sort();
  const keepValueKeys = Object.keys(values).filter((k) => !isClearValueKey(k)).sort();
  const clearSetKeys = Object.keys(sets).filter(isClearSetKey).sort();
  const keepSetKeys = Object.keys(sets).filter((k) => !isClearSetKey(k)).sort();
  return { clearValueKeys, keepValueKeys, clearSetKeys, keepSetKeys };
}

function applyPlan(storeData, plan) {
  const values = Object.assign({}, (storeData && storeData.values) || {});
  const sets = Object.assign({}, (storeData && storeData.sets) || {});
  plan.clearValueKeys.forEach((k) => { delete values[k]; });
  plan.clearSetKeys.forEach((k) => { delete sets[k]; });
  return { values, sets };
}

function readStoreFile(storePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return { values: raw.values || {}, sets: raw.sets || {} };
  } catch (err) {
    return { values: {}, sets: {} };
  }
}

function timestampForFilename(d) {
  return d.toISOString().replace(/[:.]/g, '-');
}

// options: { storePath, calibrationCsvPath, backupDir, dryRun, now }
// Returns { plan, dryRun, backupPath, calibrationBackupPath, calibrationCleared }.
// dryRun (or no options.dryRun at all) never writes anything - callers that
// want a real reset must pass dryRun: false explicitly.
function resetLocalStore(options) {
  const opts = options || {};
  const storeData = readStoreFile(opts.storePath);
  const plan = buildPlan(storeData);
  const calibrationExists = Boolean(opts.calibrationCsvPath && fs.existsSync(opts.calibrationCsvPath));
  const result = {
    plan,
    dryRun: opts.dryRun !== false,
    backupPath: null,
    calibrationBackupPath: null,
    calibrationCleared: false
  };
  if (result.dryRun) return result;

  const ts = timestampForFilename(opts.now || new Date());
  const backupDir = opts.backupDir || path.dirname(opts.storePath);
  fs.mkdirSync(backupDir, { recursive: true });

  const backupPath = path.join(backupDir, 'store.backup-' + ts + '.json');
  fs.writeFileSync(backupPath, JSON.stringify(storeData), 'utf8');
  result.backupPath = backupPath;

  const newStoreData = applyPlan(storeData, plan);
  fs.mkdirSync(path.dirname(opts.storePath), { recursive: true });
  fs.writeFileSync(opts.storePath, JSON.stringify(newStoreData), 'utf8');

  if (calibrationExists) {
    const calibrationBackupPath = path.join(backupDir, 'calibration.backup-' + ts + '.csv');
    fs.copyFileSync(opts.calibrationCsvPath, calibrationBackupPath);
    fs.unlinkSync(opts.calibrationCsvPath);
    result.calibrationBackupPath = calibrationBackupPath;
    result.calibrationCleared = true;
  }

  return result;
}

module.exports = {
  CLEAR_VALUE_PREFIXES, CLEAR_SET_KEYS,
  isClearValueKey, isClearSetKey,
  buildPlan, applyPlan, readStoreFile,
  resetLocalStore
};
