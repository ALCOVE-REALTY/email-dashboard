// Attendance & Payroll - pilot_ap_* MySQL daily backup (2026-12, pilot-
// blocking task 2). Fully deterministic: apSqlClient.getPool() and
// subhDriveAuth's Drive client are both monkey-patched with fakes (same
// convention as check-full-store-backup.js's own fake Drive) - zero real
// MySQL or Drive calls. Run with
// `node scripts/check-attendance-payroll-pilot-sql-backup.js`.
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}
async function checkAsync(label, fn) {
  try { check(label, await fn()); }
  catch (err) { fail++; failures.push(label + ' (threw: ' + err.message + ')'); console.log('[FAIL]', label, '- threw:', err.message); }
}
function checkThrows(label, fn, matcher) {
  try {
    fn();
    fail++; failures.push(label + ' (did not throw)');
    console.log('[FAIL]', label, '- did not throw');
  } catch (err) {
    check(label, matcher ? matcher(err.message) : true);
  }
}
async function checkAsyncThrows(label, fn, matcher) {
  try {
    await fn();
    fail++; failures.push(label + ' (did not throw)');
    console.log('[FAIL]', label, '- did not throw');
  } catch (err) {
    check(label, matcher ? matcher(err.message) : true);
  }
}

// Always async and always awaited at every call site (including purely
// synchronous bodies) - fn() may itself be async, and restoring the env
// var in `finally` before an inner awaited call finishes would silently
// undo the very env state that call depends on.
async function withEnv(name, value, fn) {
  const prev = process.env[name];
  if (value === undefined) delete process.env[name]; else process.env[name] = value;
  try { return await fn(); } finally {
    if (prev === undefined) delete process.env[name]; else process.env[name] = prev;
  }
}

async function main() {
  await require('./testBootstrap').setupTestEnvironment();
  const apSqlClient = require('../src/attendancePayroll/sql/apSqlClient');
  const subhDriveAuth = require('../src/subhDriveAuth');
  const svc = require('../src/attendancePayroll/apPilotSqlBackupService');

  console.log('='.repeat(70));
  console.log('assertPilotContext - structural guard, never a prompt (apSqlClient.resolveTablePrefix drives it)');
  console.log('='.repeat(70));
  await withEnv('AP_PILOT_MODE', undefined, async () => {
    await withEnv('AP_DB_TABLE_PREFIX', 'pilot_ap_', async () => {
      checkThrows('AP_PILOT_MODE unset - refuses outright', () => svc.assertPilotContext(), (msg) => /AP_PILOT_MODE/.test(msg));
    });
  });
  await withEnv('AP_PILOT_MODE', '1', async () => {
    await withEnv('AP_DB_TABLE_PREFIX', 'ap_', async () => {
      checkThrows('AP_PILOT_MODE=1 but AP_DB_TABLE_PREFIX=ap_ (production prefix) - refuses', () => svc.assertPilotContext());
    });
    await withEnv('AP_DB_TABLE_PREFIX', 'pilot_ap_', async () => {
      check('AP_PILOT_MODE=1 + AP_DB_TABLE_PREFIX=pilot_ap_ - resolves cleanly, never throws', (() => { svc.assertPilotContext(); return true; })());
    });
  });

  console.log('='.repeat(70));
  console.log('exportPilotTables - reads the real pilot_ap_kv/pilot_ap_sets table names via a fake pool, zero real MySQL');
  console.log('='.repeat(70));
  const origGetPool = apSqlClient.getPool;
  const FAKE_KV_ROWS = [{ key: 'ap:k1', value: '"v1"', version: 1, expires_at: null, updated_at: new Date(), check_source: null }];
  const FAKE_SET_ROWS = [{ set_key: 'ap:s1', member: 'm1', added_at: new Date(), check_source: null }];
  const queriesSeen = [];
  // A7 item 6 (2026-12, MySQL source-of-truth round) - exportPilotTables()
  // now also queries every normalized table (pilot_ap_punches,
  // pilot_ap_comp_off, etc. - see that function's own comment). None of
  // these actually exist under the pilot_ap_ prefix today (only
  // pilot_ap_kv/pilot_ap_sets do) - the fake pool below reproduces that
  // REAL situation by throwing the exact error shape a real mysql2 pool
  // throws for a genuinely missing table (errno 1146/code
  // ER_NO_SUCH_TABLE), so exportPilotTables()'s own per-table
  // selectAllOrMissing try/catch is exercised for real, never bypassed.
  function fakeNoSuchTableError(sql) {
    const err = new Error("Table '" + sql + "' doesn't exist (fake pool)");
    err.code = 'ER_NO_SUCH_TABLE';
    err.errno = 1146;
    return err;
  }
  function installFakePool() {
    apSqlClient.getPool = () => ({
      query: async (sql) => {
        queriesSeen.push(sql);
        if (sql.includes('pilot_ap_kv')) return [FAKE_KV_ROWS];
        if (sql.includes('pilot_ap_sets')) return [FAKE_SET_ROWS];
        if (/^SELECT \* FROM pilot_ap_/.test(sql)) throw fakeNoSuchTableError(sql);
        throw new Error('fake pool: unexpected query ' + sql);
      }
    });
  }
  function restoreRealPool() { apSqlClient.getPool = origGetPool; }

  await withEnv('AP_PILOT_MODE', '1', () => withEnv('AP_DB_TABLE_PREFIX', 'pilot_ap_', async () => {
    installFakePool();
    try {
      await checkAsync('exportPilotTables returns both tables’ real rows, queried by their pilot_ap_ names', async () => {
        const backup = await svc.exportPilotTables();
        return backup.kv.length === 1 && backup.kv[0].key === 'ap:k1' &&
          backup.sets.length === 1 && backup.sets[0].set_key === 'ap:s1' &&
          backup.summary.kvCount === 1 && backup.summary.setsCount === 1 &&
          queriesSeen.some((q) => q.includes('pilot_ap_kv')) && queriesSeen.some((q) => q.includes('pilot_ap_sets'));
      });
      await checkAsync('A7 item 6 - every normalized table is attempted and reported, a genuinely missing pilot_ap_ table never crashes the backup', async () => {
        const backup = await svc.exportPilotTables();
        const NORMALIZED = ['punches', 'leave_requests', 'leave_request_trail', 'outdoor_requests', 'holidays', 'audit', 'daily_attendance', 'comp_off', 'device_bindings', 'device_owners', 'face_registrations', 'profile_photos', 'push_subscriptions'];
        return NORMALIZED.every((name) =>
          Array.isArray(backup.normalized[name]) && backup.normalized[name].length === 0 &&
          backup.summary[name] && backup.summary[name].tableMissing === true && backup.summary[name].count === 0
        );
      });
    } finally { restoreRealPool(); }
  }));

  await checkAsyncThrows('exportPilotTables refuses outside pilot mode, even with a working fake pool installed', async () => {
    installFakePool();
    try { await svc.exportPilotTables(); } finally { restoreRealPool(); }
  }, (msg) => /AP_PILOT_MODE/.test(msg));

  console.log('='.repeat(70));
  console.log('runBackupNow / checkDailyBackup - fake pool + fake Drive, same shared "Backup" folder/manifest pattern as fullStoreBackupService');
  console.log('='.repeat(70));
  const origIsAuthenticated = subhDriveAuth.isAuthenticated;
  const origGetDriveClient = subhDriveAuth.getDriveClient;
  const driveFolders = [];
  const driveFiles = [];
  let fakeFolderCounter = 0, fakeFileCounter = 0;
  function installFakeDrive() {
    subhDriveAuth.isAuthenticated = () => true;
    subhDriveAuth.getDriveClient = () => ({
      files: {
        list: async (opts) => {
          const nameMatch = /name = '([^']*)'/.exec(opts.q || '');
          const parentMatch = /'([^']*)' in parents/.exec(opts.q || '');
          const found = driveFolders.filter((f) => f.name === (nameMatch && nameMatch[1]) && f.parentId === (parentMatch && parentMatch[1]));
          return { data: { files: found.map((f) => ({ id: f.id, name: f.name })) } };
        },
        create: async (opts) => {
          const res = opts.resource || {};
          if (res.mimeType === 'application/vnd.google-apps.folder') {
            const id = 'fake-pilot-backup-folder-' + (++fakeFolderCounter);
            driveFolders.push({ id, name: res.name, parentId: (res.parents || [])[0] });
            return { data: { id } };
          }
          let content = '';
          if (opts.media && opts.media.body) { for await (const chunk of opts.media.body) content += chunk.toString('utf8'); }
          const id = 'fake-pilot-backup-file-' + (++fakeFileCounter);
          driveFiles.push({ id, name: res.name, parentId: (res.parents || [])[0], content });
          return { data: { id, webViewLink: 'https://drive.google.com/file/d/' + id + '/view' } };
        },
        get: async (opts) => {
          const file = driveFiles.find((f) => f.id === opts.fileId);
          if (!file) throw new Error('fake Drive: no such file ' + opts.fileId);
          if (opts.alt === 'media') return { data: file.content || '' };
          return { data: { id: file.id, name: file.name, parents: [file.parentId] } };
        },
        delete: async (opts) => {
          const idx = driveFiles.findIndex((f) => f.id === opts.fileId);
          if (idx === -1) throw new Error('fake Drive: no such file ' + opts.fileId);
          driveFiles.splice(idx, 1);
          return { data: {} };
        }
      }
    });
  }
  function restoreRealDrive() { subhDriveAuth.isAuthenticated = origIsAuthenticated; subhDriveAuth.getDriveClient = origGetDriveClient; }

  await withEnv('AP_PILOT_MODE', '1', () => withEnv('AP_DB_TABLE_PREFIX', 'pilot_ap_', async () => {
    installFakePool();
    installFakeDrive();
    try {
      await checkAsync('runBackupNow exports + uploads, filename is "ap-pilot-"-prefixed, manifest records it', async () => {
        const result = await svc.runBackupNow();
        if (!result.driveFileId || !result.filename.startsWith('ap-pilot-')) return false;
        const manifest = await svc.listManifest(5);
        return manifest.some((e) => e.fileId === result.driveFileId && e.filename === result.filename);
      });

      console.log('-'.repeat(70));
      console.log('checkDailyBackup - outside pilot mode is an instant no-op (never touches Redis/manifest/state)');
      console.log('-'.repeat(70));
      await withEnv('AP_PILOT_MODE', undefined, () => checkAsync('checkDailyBackup is a safe no-op when AP_PILOT_MODE is unset', async () => {
        const before = await svc.getDailyState();
        await svc.checkDailyBackup(new Date('2026-12-14T03:00:00+05:30'));
        const after = await svc.getDailyState();
        return JSON.stringify(before) === JSON.stringify(after);
      }));

      console.log('-'.repeat(70));
      console.log('checkDailyBackup - inside the 02:00-05:00 IST window runs a real attempt and marks the day done');
      console.log('-'.repeat(70));
      await checkAsync('inside window: first tick runs the backup, state -> done, with a real result', async () => {
        await svc.checkDailyBackup(new Date('2026-12-14T03:00:00+05:30'));
        const state = await svc.getDailyState();
        return state && state.date === '2026-12-14' && state.status === 'done' && state.attempts.length === 1 && state.attempts[0].ok === true && Boolean(state.result && state.result.driveFileId);
      });
      await checkAsync('inside window: a SECOND tick the same day never runs a second attempt (already done)', async () => {
        await svc.checkDailyBackup(new Date('2026-12-14T04:00:00+05:30'));
        const state = await svc.getDailyState();
        return state.status === 'done' && state.attempts.length === 1;
      });

      console.log('-'.repeat(70));
      console.log('checkDailyBackup - a fresh day, checked AFTER the window has already closed, finalizes failed_final with zero attempts');
      console.log('-'.repeat(70));
      await checkAsync('a brand-new day checked at 10:00 IST (window already passed) - failed_final, never attempted', async () => {
        await svc.checkDailyBackup(new Date('2026-12-15T10:00:00+05:30'));
        const state = await svc.getDailyState();
        return state && state.date === '2026-12-15' && state.status === 'failed_final' && state.attempts.length === 0;
      });

      console.log('-'.repeat(70));
      console.log('getBackupActionNeededItem/dismissBackupActionNeeded (2026-12-17) - HR console alert, mirrors fullStoreBackupService\'s own shape');
      console.log('-'.repeat(70));
      await checkAsync('failed_final with zero attempts (window missed entirely) still surfaces a card, own kind/category, correct data', async () => {
        const card = await svc.getBackupActionNeededItem();
        return Boolean(card) && card.kind === 'ap_pilot_sql_backup_failed' && card.category === 'automations' && card.data.date === '2026-12-15' && card.data.attempts === 0;
      });
      await checkAsync('card never crashes/throws when lastAttempt is null (zero attempts) - ts falls back to the window-end time', async () => {
        const card = await svc.getBackupActionNeededItem();
        return Boolean(card) && typeof card.ts === 'number' && !Number.isNaN(card.ts) && card.data.lastError === null;
      });
      await checkAsync('a healthy "done" day (Drive working, inside window) shows no card at all', async () => {
        await svc.checkDailyBackup(new Date('2026-12-16T03:00:00+05:30')); // fresh day, Drive still mocked as working
        const state = await svc.getDailyState();
        const card = await svc.getBackupActionNeededItem();
        return state.status === 'done' && card === null;
      });
      await checkAsync('re-create a failed_final day for the dismiss tests below', async () => {
        subhDriveAuth.isAuthenticated = () => false; // make the next day's attempts fail
        await svc.checkDailyBackup(new Date('2026-12-17T10:00:00+05:30')); // window already passed - failed_final, 0 attempts
        const state = await svc.getDailyState();
        return state.date === '2026-12-17' && state.status === 'failed_final';
      });
      await checkAsync('dismissBackupActionNeeded clears the card without touching the underlying state fields', async () => {
        const before = await svc.getDailyState();
        const result = await svc.dismissBackupActionNeeded();
        const after = await svc.getDailyState();
        const cardAfter = await svc.getBackupActionNeededItem();
        return result.ok === true && cardAfter === null
          && after.status === before.status && after.date === before.date && after.attempts.length === before.attempts.length;
      });
    } finally {
      restoreRealPool();
      restoreRealDrive();
    }
  }));

  console.log('='.repeat(70));
  console.log('profile_photos/push_subscriptions (Owner-approved additions, 2026-12) - real rows captured + a full backup-restore round trip');
  console.log('='.repeat(70));
  const FAKE_PHOTO_ROWS = [{ emp_code: 'AR000356', photo: Buffer.from('fake-jpeg-bytes'), mime: 'image/jpeg', updated_at: new Date() }];
  const FAKE_PUSH_ROWS = [{ id: 1, emp_code: 'AR000356', endpoint: 'https://fcm.example/fake-endpoint', endpoint_hash: 'deadbeef', p256dh: 'p', auth: 'a', enabled: 1, prefs: '{}' }];
  function installFakePoolWithNewTables() {
    apSqlClient.getPool = () => ({
      query: async (sql) => {
        queriesSeen.push(sql);
        if (sql.includes('pilot_ap_kv')) return [FAKE_KV_ROWS];
        if (sql.includes('pilot_ap_sets')) return [FAKE_SET_ROWS];
        if (sql.includes('pilot_ap_profile_photos')) return [FAKE_PHOTO_ROWS];
        if (sql.includes('pilot_ap_push_subscriptions')) return [FAKE_PUSH_ROWS];
        if (/^SELECT \* FROM pilot_ap_/.test(sql)) throw fakeNoSuchTableError(sql);
        throw new Error('fake pool: unexpected query ' + sql);
      }
    });
  }
  await withEnv('AP_PILOT_MODE', '1', () => withEnv('AP_DB_TABLE_PREFIX', 'pilot_ap_', async () => {
    installFakePoolWithNewTables();
    installFakeDrive();
    try {
      let exportedFileId = null;
      await checkAsync('exportPilotTables captures real rows for both new tables once they exist (not tableMissing)', async () => {
        const backup = await svc.exportPilotTables();
        return backup.normalized.profile_photos.length === 1 && backup.normalized.profile_photos[0].emp_code === 'AR000356' &&
          backup.summary.profile_photos.tableMissing === false && backup.summary.profile_photos.count === 1 &&
          backup.normalized.push_subscriptions.length === 1 && backup.normalized.push_subscriptions[0].endpoint_hash === 'deadbeef' &&
          backup.summary.push_subscriptions.tableMissing === false && backup.summary.push_subscriptions.count === 1;
      });
      await checkAsync('BACKUP-RESTORE round trip: runBackupNow uploads a JSON file to (fake) Drive, reading it back yields the SAME real rows for both new tables', async () => {
        const result = await svc.runBackupNow();
        exportedFileId = result.driveFileId;
        const file = driveFiles.find((f) => f.id === exportedFileId);
        if (!file) return false;
        const restored = JSON.parse(file.content);
        return restored.normalized.profile_photos.length === 1 && restored.normalized.profile_photos[0].emp_code === 'AR000356' &&
          restored.normalized.push_subscriptions.length === 1 && restored.normalized.push_subscriptions[0].endpoint_hash === 'deadbeef';
      });
    } finally { restoreRealPool(); restoreRealDrive(); }
  }));

  console.log('='.repeat(70));
  console.log('RESULT:', pass, 'passed,', fail, 'failed');
  if (failures.length) { console.log('Failures:', failures.join(' | ')); process.exitCode = 1; }
}

main().catch((err) => { console.error('Fatal error:', err); process.exitCode = 1; })
  .finally(() => process.exit(fail ? 1 : 0));
