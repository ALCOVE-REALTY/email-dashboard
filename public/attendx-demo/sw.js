// AttendX Web Push PWA (2026-12, feature/push-notifications) - service
// worker. ONLY handles `push` + `notificationclick`, per direct
// instruction - NO offline caching/asset interception at all in this
// round (a cache layer here risks the exact "stale version stuck" bug
// class this app has hit before with other service workers - see
// public/px-sw.js, a neighboring SW that is ALSO deliberately narrow:
// cache-only for one external CDN origin, never this app's own pages).
// Nothing here ever calls `caches.open`/`event.respondWith` - a fetch for
// any page or asset passes straight through to the network exactly as if
// this file didn't exist.
//
// Base-path awareness: every URL this file touches (icon/badge paths, the
// deep-link `url`) is ALREADY base-path-correct by the time it reaches
// here - baked in server-side by pushService.js's own buildPayload() (see
// that file) - this file itself never needs to know the app's own base
// path.
self.addEventListener('install', () => {
  // Activate immediately rather than waiting for the previous SW (if any)
  // to lose its last client - this SW has no cached assets to ever
  // conflict over, so there is nothing to lose by taking over fast.
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (err) { data = {}; }
  const title = data.title || 'Alcove AttendX';
  const options = {
    body: data.body || '',
    icon: data.icon || '/attendx-demo/icons/icon-192.png',
    badge: data.badge || '/attendx-demo/icons/icon-192.png',
    // `tag` de-duplicates a repeat of the SAME logical notification (e.g.
    // the comp-off credited for the same date) - a second push with the
    // same tag REPLACES the first in the notification panel rather than
    // stacking, per direct instruction.
    tag: data.tag || undefined,
    renotify: Boolean(data.tag), // a replacement for the SAME tag still re-alerts (heads-up), not a silent swap
    requireInteraction: Boolean(data.requireInteraction),
    vibrate: data.vibrate || [120, 60, 120],
    data: { url: data.url || '/attendx', screen: data.screen || null, meta: data.meta || {} }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/attendx';
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Prefer an already-open AttendX tab (same-origin; its pathname
    // contains "/attendx" regardless of any deployment base-path prefix
    // in front of it) - focus it and relay the target screen via
    // postMessage (attendx-login.js/push-client.js listen for this),
    // NEVER a reload, per direct instruction.
    for (const client of allClients) {
      try {
        const clientUrl = new URL(client.url);
        if (clientUrl.pathname.indexOf('/attendx') !== -1) {
          client.postMessage({ type: 'ap-push-navigate', screen: data.screen, meta: data.meta });
          if ('focus' in client) await client.focus();
          return;
        }
      } catch (err) { /* malformed client URL - try the next one */ }
    }
    // Not open at all - open fresh, directly at the target (the URL
    // itself already carries ?pushScreen=/&pushMeta= - see
    // pushService.buildPayload - so the fresh page can relay the SAME
    // navigation once its own Home iframe is ready, no SW round-trip
    // needed for this path).
    if (self.clients.openWindow) await self.clients.openWindow(targetUrl);
  })());
});
