// AttendX Web Push PWA (2026-12, feature/push-notifications) - the ONLY
// file in this app that ever touches the `web-push` npm package directly.
// Deliberately a thin, swappable seam:
//   - lazily require()'s 'web-push' only inside sendNotification/
//     setVapidDetails themselves, never at module load time - so a process
//     that never actually sends a push (push feature off, VAPID unset)
//     never even needs the package resolvable, and a fresh require() of
//     pushService.js never throws MODULE_NOT_FOUND just from being loaded.
//   - every call goes through THIS module's own exported object
//     (webPushClient.sendNotification(...), never a destructured reference
//     captured at require time) so a test can simply replace
//     `webPushClient.sendNotification` with a mock function before
//     exercising pushService.js - no real network call, no real `web-push`
//     package needed to run the unit/integration suite.
//
// IMPORTANT (direct instruction, before this agent may run
// `npm install web-push`): the Owner must approve that install first. This
// file is written assuming the package WILL be present once approved and
// installed; until then, sendNotification's own lazy require throws, which
// pushService.js's own send path already catches and treats as a
// transient failure (never a hard crash) - the rest of the app keeps
// working normally either way, same "silently off" posture as
// isPushFeatureEnabled() itself.
let webpush = null;
function getWebPush() {
  if (!webpush) webpush = require('web-push');
  return webpush;
}

function setVapidDetails(subject, publicKey, privateKey) {
  getWebPush().setVapidDetails(subject, publicKey, privateKey);
}

// subscription: { endpoint, keys: { p256dh, auth } }, payload: a JSON
// string (web-push itself expects a string/Buffer body, never an object).
// options: passed straight through to web-push (TTL/urgency/headers).
function sendNotification(subscription, payload, options) {
  return getWebPush().sendNotification(subscription, payload, options);
}

// Owner-run, one-off CLI helper (never called by the app itself) -
// documented in pushService.js's own header for the exact command.
function generateVAPIDKeys() {
  return getWebPush().generateVAPIDKeys();
}

module.exports = { setVapidDetails, sendNotification, generateVAPIDKeys };
