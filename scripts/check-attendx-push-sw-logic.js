// AttendX Web Push PWA (2026-12, feature/push-notifications) - service
// worker EVENT-HANDLER LOGIC suite. A real service worker only runs
// inside a ServiceWorkerGlobalScope, which Playwright/Chromium exposes
// but cannot easily drive push/notificationclick events into directly
// without a real, network-reachable push subscription (fragile/slow in a
// sandboxed CI-like environment) - per this round's own testing
// instructions ("can be tested via directly invoking the service worker's
// event handler logic / mocking clients.openWindow/clients.matchAll"),
// this suite instead loads public/attendx-demo/sw.js's REAL source
// (never a re-implementation) into a plain Node vm sandbox with a
// minimal, hand-built fake `self` (addEventListener/registration/clients)
// - exactly the same technique check-attendance-payroll-home-ui.js and
// check-attendx-ess-live-polish-ui.js already use for demo-engine.js
// itself (load the real source, drive it with fakes, assert on real
// behavior - never duplicate the logic under test into the test file).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
const failures = [];
function check(label, condition) {
  if (condition) { pass++; console.log('[ok]', label); }
  else { fail++; failures.push(label); console.log('[FAIL]', label); }
}

function loadSwInSandbox() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'attendx-demo', 'sw.js'), 'utf8');
  const handlers = {};
  const calls = { showNotification: [], openWindow: [], postMessage: [], focus: [], skipWaiting: 0, claim: 0 };
  const fakeClientsList = { value: [] }; // mutated per-test via sandbox.__setClients
  const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    registration: { showNotification: (title, options) => { calls.showNotification.push({ title, options }); } },
    clients: {
      matchAll: async () => fakeClientsList.value,
      openWindow: async (url) => { calls.openWindow.push(url); }
    },
    skipWaiting: () => { calls.skipWaiting++; }
  };
  self.clients.claim = async () => { calls.claim++; };
  // sw.js's own notificationclick handler does `new URL(client.url)` - a
  // vm.createContext() sandbox does NOT inherit the outer script's
  // globals (URL included), so without this explicit pass-through every
  // `new URL(...)` call inside the sandboxed sw.js would throw a
  // ReferenceError, silently swallowed by that handler's own try/catch
  // (per-client, "a malformed client URL - try the next one") - which
  // would make EVERY client look malformed and mask the very behavior
  // this suite exists to test. Caught by this suite's own first real run
  // (all 3 "matching open client" assertions failed until this line was
  // added) - a genuine test-harness gap, not a sw.js bug.
  const sandbox = { self, console, URL };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'sw.js' });
  return { handlers, calls, fakeClientsList };
}

function fakeClient(urlStr) {
  return {
    url: urlStr,
    focus: async function () { this._focused = true; },
    postMessage: function (msg) { this._lastMessage = msg; }
  };
}

function fakePushEvent(payloadObj) {
  let waited = null;
  return {
    data: { json: () => payloadObj },
    waitUntil: (p) => { waited = p; return p; },
    get _waited() { return waited; }
  };
}
function fakeNotificationClickEvent(notificationData, url) {
  let waited = null;
  let closed = false;
  return {
    notification: { data: notificationData, close: () => { closed = true; } },
    waitUntil: (p) => { waited = p; return p; },
    get _waited() { return waited; },
    get _closed() { return closed; }
  };
}

async function main() {
  console.log('='.repeat(70));
  console.log('AttendX service worker (public/attendx-demo/sw.js) - real-source event-handler logic suite');
  console.log('='.repeat(70));

  {
    const { handlers, calls } = loadSwInSandbox();
    check('sw.js registers a push handler', typeof handlers.push === 'function');
    check('sw.js registers a notificationclick handler', typeof handlers.notificationclick === 'function');
    check('sw.js registers an install handler that calls skipWaiting', typeof handlers.install === 'function');
    if (handlers.install) handlers.install({ waitUntil: () => {} });
    check('install handler actually called self.skipWaiting()', calls.skipWaiting === 1);
  }

  console.log('-'.repeat(70));
  console.log('push event -> showNotification with the real payload fields');
  console.log('-'.repeat(70));
  {
    const { handlers, calls } = loadSwInSandbox();
    const payload = {
      title: 'New leave request', body: 'Rahul Sen · 21–24 Dec',
      icon: '/p/workforce-intelligence/attendx-demo/icons/icon-192.png',
      badge: '/p/workforce-intelligence/attendx-demo/icons/icon-192.png',
      tag: 'ap-new-request-EMP1-2026-12-21', vibrate: [120, 60, 120],
      url: '/p/workforce-intelligence/attendx?pushScreen=manager-approvals&pushMeta=%7B%7D',
      screen: 'manager-approvals', meta: { empCode: 'EMP1' }
    };
    const event = fakePushEvent(payload);
    await handlers.push(event);
    await event._waited;
    check('showNotification called exactly once', calls.showNotification.length === 1);
    const shown = calls.showNotification[0];
    check('title matches the real payload title', shown.title === 'New leave request');
    check('body matches the real payload body', shown.options.body === payload.body);
    check('icon/badge are the base-path-correct URLs from the payload (sw.js never invents its own)', shown.options.icon === payload.icon && shown.options.badge === payload.badge);
    check('tag is carried through (duplicate de-dup, per direct instruction)', shown.options.tag === payload.tag);
    check('renotify is true when a tag is present (a replacement still re-alerts)', shown.options.renotify === true);
    check('vibrate pattern is carried through', JSON.stringify(shown.options.vibrate) === JSON.stringify([120, 60, 120]));
    check('data.url/screen/meta are stashed on the notification for notificationclick to read later', shown.options.data.url === payload.url && shown.options.data.screen === 'manager-approvals' && shown.options.data.meta.empCode === 'EMP1');
  }

  console.log('-'.repeat(70));
  console.log('push event - malformed/missing JSON payload degrades gracefully (never throws)');
  console.log('-'.repeat(70));
  {
    const { handlers, calls } = loadSwInSandbox();
    const event = { data: { json: () => { throw new Error('not json'); } }, waitUntil: (p) => p };
    let threw = false;
    try { await handlers.push(event); await event.waitUntil; } catch (err) { threw = true; }
    check('a malformed push payload never throws out of the handler', threw === false);
    check('still shows SOME notification (a safe default title/body), not nothing at all', calls.showNotification.length === 1 && calls.showNotification[0].title === 'Alcove AttendX');
  }

  console.log('-'.repeat(70));
  console.log('notificationclick - app ALREADY open (an /attendx client exists) -> focus + postMessage, no openWindow');
  console.log('-'.repeat(70));
  {
    const { handlers, calls, fakeClientsList } = loadSwInSandbox();
    const openClient = fakeClient('https://example.com/p/workforce-intelligence/attendx');
    fakeClientsList.value = [openClient];
    const event = fakeNotificationClickEvent({ url: '/p/workforce-intelligence/attendx?pushScreen=my-requests', screen: 'my-requests', meta: { from: '2026-12-21' } });
    await handlers.notificationclick(event);
    await event._waited;
    check('the notification is closed', event._closed === true);
    check('the matching /attendx client is focused', openClient._focused === true);
    check('the matching client receives an ap-push-navigate postMessage with the right screen', openClient._lastMessage && openClient._lastMessage.type === 'ap-push-navigate' && openClient._lastMessage.screen === 'my-requests');
    check('clients.openWindow is NEVER called when an open tab was found', calls.openWindow.length === 0);
  }

  console.log('-'.repeat(70));
  console.log('notificationclick - app NOT open (no matching client) -> clients.openWindow(targetUrl)');
  console.log('-'.repeat(70));
  {
    const { handlers, calls, fakeClientsList } = loadSwInSandbox();
    fakeClientsList.value = []; // nothing open at all
    const targetUrl = '/p/workforce-intelligence/attendx?pushScreen=manager-home&pushMeta=%7B%7D';
    const event = fakeNotificationClickEvent({ url: targetUrl, screen: 'manager-home', meta: {} });
    await handlers.notificationclick(event);
    await event._waited;
    check('clients.openWindow is called with the exact base-path-correct target URL from the payload', calls.openWindow.length === 1 && calls.openWindow[0] === targetUrl);
  }

  console.log('-'.repeat(70));
  console.log('notificationclick - an open client whose URL is unrelated to AttendX is ignored, falls back to openWindow');
  console.log('-'.repeat(70));
  {
    const { handlers, calls, fakeClientsList } = loadSwInSandbox();
    const unrelatedClient = fakeClient('https://example.com/p/workforce-intelligence/some-other-tool');
    fakeClientsList.value = [unrelatedClient];
    const targetUrl = '/p/workforce-intelligence/attendx?pushScreen=my-requests';
    const event = fakeNotificationClickEvent({ url: targetUrl, screen: 'my-requests', meta: {} }, targetUrl);
    await handlers.notificationclick(event);
    await event._waited;
    check('the unrelated client is never focused/messaged', !unrelatedClient._focused && !unrelatedClient._lastMessage);
    check('falls back to clients.openWindow since no real AttendX tab was found', calls.openWindow.length === 1);
  }

  console.log('\n' + pass + '/' + (pass + fail) + ' passed');
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
  process.exitCode = fail === 0 ? 0 : 1;
}

main().catch((err) => { console.error('Unexpected error:', err); process.exitCode = 1; });
