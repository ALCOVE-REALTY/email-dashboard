// AttendX service worker (2026-12) - MERGED by the coordinating session.
//
// This file combines two previously-separate halves, written on parallel
// branches specifically so this merge would be additive, not a rewrite:
//   - feature/ess-one-app: app-shell caching (install/activate/fetch) +
//     the message-driven SKIP_WAITING handshake.
//   - feature/push-notifications: `push` + `notificationclick` handling.
// Every top-level `addEventListener` is for a distinct event type, so the
// two halves coexist with zero collision.
//
// SCOPE: registered (by the client - see public/js/attendx-login.js) at
// the /attendx path, base-path aware (AX_BASE below is baked in via a
// server-side template substitution - see the route handler in server.js
// that serves this file - never a hardcoded root path).
//
// WHAT THIS CACHES (direct instruction - "shudhu shell, API response na"):
//   - The app shell: the /attendx HTML document itself, attendx.css,
//     attendx-login.css, attendx.js, attendx-login.js, demo.css,
//     ess-theme.css (Home's own iframe loads these two - precached here so
//     opening Home is also instant from cache), the Inter font files, the
//     Alcove logo, the manifest and this sw.js itself.
//   - NEVER /api/attendx/* (session-scoped, per-employee, always-fresh
//     data; the demo-engine.js bridge route is explicitly session-scoped
//     and must never be served from a shared cache) and never any other
//     /api/* call. The IndexedDB data cache (public/js/attendx-data-cache.js)
//     is the separate, explicit layer for that - this file has nothing to
//     do with it.
//
// VERSIONING: CACHE_VERSION is substituted server-side (see server.js's
// /attendx-sw.js route) with a short hash derived from assetVersions.js's
// own content hashes of every shell file - so ANY shell file change
// (even one byte) produces a brand-new cache name, which `activate` below
// then uses to evict every OLDER cache automatically. A deploy with no
// shell changes keeps the exact same cache name (no needless
// re-download/re-activation campaign for unrelated employees).
const CACHE_VERSION = '__AX_SW_VERSION__';
const CACHE_NAME = 'attendx-shell-' + CACHE_VERSION;
const AX_BASE = '__AX_BASE__'; // '' locally, '/p/<slug>' behind the reverse proxy - see src/basePath.js

const SHELL_ASSETS = [
  AX_BASE + '/attendx',
  AX_BASE + '/css/attendx.css',
  AX_BASE + '/css/attendx-login.css',
  AX_BASE + '/js/attendx.js',
  AX_BASE + '/js/attendx-login.js',
  AX_BASE + '/js/attendx-data-cache.js',
  AX_BASE + '/js/ess-keyboard.js',
  AX_BASE + '/api/attendx/demo.css',
  AX_BASE + '/api/attendx/ess-theme.css',
  AX_BASE + '/api/attendx/ess-viewport.css',
  // attendx-demo.html itself (the Home iframe's own document, served
  // dynamically at this URL by attendxRoutes.js's /app route) - NOT
  // per-employee templated (verified: no substitution happens on this
  // HTML, only basePath.sendHtml's asset-version query-string rewriting;
  // the real per-employee data lives entirely in the SEPARATE engine-
  // script bundle this document's own bootstrap fetches, which this
  // service worker correctly never caches). Despite living under /api/,
  // it is genuinely shell markup - without it precached, Home's iframe
  // could never even open its own document offline, no matter how warm
  // the IndexedDB engine-bundle cache was. The /app route itself still
  // 302s to /attendx with no real session at all - that one, uncached
  // network request path is unaffected.
  AX_BASE + '/api/attendx/app?embedded=1',
  AX_BASE + '/fonts/inter/inter-latin.woff2',
  AX_BASE + '/fonts/inter/inter-latin-ext.woff2',
  AX_BASE + '/img/alcove-logo-transparent.png',
  AX_BASE + '/attendx-manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // addAll() fails the whole install if ANY one request 404s - a single
      // missing/renamed asset must never silently leave the rest of the
      // shell stale. Caught individually instead, so one bad URL never
      // blocks every other asset from precaching.
      return Promise.all(SHELL_ASSETS.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
          console.warn('[attendx-sw] precache failed for', url, err && err.message);
        })
      ));
    })
    // BUG FOUND BY THIS SUITE'S OWN SW new-version-deploy test (2026-12):
    // this used to end with `.then(() => self.skipWaiting())` right here
    // (and the push-notifications half separately called it too), on the
    // belief that it only "advances this worker to installed, waiting".
    // That is wrong - skipWaiting() called during install does the
    // opposite: it makes this worker skip the waiting phase entirely and
    // activate as soon as install finishes, and combined with 'activate'
    // below calling self.clients.claim(), it takes over every ALREADY-OPEN
    // page immediately - exactly the jarring mid-session swap the task
    // brief explicitly said never to do ("notun version background e
    // download, next launch e (ba user idle hole) silently activate" -
    // never mid-session). deploy-simulation testing caught this
    // concretely: a second version's install was already fully in control
    // before the client ever sent its own SKIP_WAITING message. Fixed by
    // removing that call entirely from both halves - the ONLY path that
    // ever activates a new version now is the `message` listener below,
    // triggered solely by attendx-login.js's own SW-registration script at
    // a safe moment (visibilitychange-hidden or a 10-minute idle fallback -
    // see that file's own comments), for every install including the very
    // first. Push notifications do not need skipWaiting either: a push
    // event is handled by whichever worker is currently ACTIVE, and the
    // very first install of this file (no prior version to conflict with)
    // activates normally without ever needing to skip the waiting phase.
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names.filter((n) => n.startsWith('attendx-shell-') && n !== CACHE_NAME)
        .map((n) => caches.delete(n))
    )).then(() => self.clients.claim())
  );
});

function isShellRequest(url) {
  // Exact match against the precache list, OR same-origin GET for a
  // js/css/woff2/png under this app's own static paths - covers a shell
  // asset that picks up a NEW cache-busting ?v= query (assetVersions.js
  // bumps this on every content change) without needing this list
  // maintained byte-for-byte in lockstep with every future ?v=.
  const path = url.pathname;
  if (SHELL_ASSETS.some((a) => path === a.split('?')[0])) return true;
  if (path === AX_BASE + '/attendx') return true;
  return /\.(?:css|woff2?|png|svg|ico)$/i.test(path) &&
    (path.startsWith(AX_BASE + '/css/') || path.startsWith(AX_BASE + '/js/') ||
     path.startsWith(AX_BASE + '/fonts/') || path.startsWith(AX_BASE + '/img/') ||
     path.startsWith(AX_BASE + '/attendx-demo/'));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // never intercept a write
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never a cross-origin asset (CDN face-api.js etc.)

  // NEVER cache an API call or the per-employee templated engine script -
  // always a real network fetch, straight passthrough, exactly as if this
  // service worker did not exist for these requests. demo.css/ess-theme.css
  // (static CSS) and the Home iframe's own /app document (static markup,
  // no per-employee templating - see SHELL_ASSETS's own comment above) are
  // the three deliberate exceptions living under /api/ that ARE shell.
  const isShellPathUnderApi = url.pathname.indexOf('/api/attendx/demo.css') !== -1 ||
    url.pathname.indexOf('/api/attendx/ess-theme.css') !== -1 ||
    url.pathname.indexOf('/api/attendx/ess-viewport.css') !== -1 ||
    url.pathname.indexOf('/api/attendx/app') !== -1;
  if (url.pathname.indexOf(AX_BASE + '/api/') === 0 && !isShellPathUnderApi) return;

  if (!isShellRequest(url)) return;

  // Cache-first + background revalidate (stale-while-revalidate) - the
  // shell paints from cache instantly (native-app feel, direct
  // instruction), while a fresh copy is fetched in the background and
  // silently replaces the cache entry for the NEXT open (never hot-swaps
  // a page that's already open mid-session).
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req).then((res) => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      if (cached) {
        // Update the cache in the background; never block the response on it.
        network.catch(() => {});
        return cached;
      }
      const fresh = await network;
      return fresh || new Response('Offline and nothing cached for this asset yet.', { status: 503, statusText: 'Offline' });
    })
  );
});

// --- Web Push (feature/push-notifications half) ------------------------
//
// Base-path awareness: every URL this half touches (icon/badge paths, the
// deep-link `url`) is ALREADY base-path-correct by the time it reaches
// here - baked in server-side by pushService.js's own buildPayload() (see
// that file) - this half never needs to know the app's own base path.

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

// --- shared: SW-update handshake (feature/ess-one-app half) -------------
//
// Lets the client (attendx-login.js) ask this worker to activate a
// just-installed, waiting new version immediately - used only at a safe
// moment (next launch, or real page-idle - never mid-interaction) per
// direct instruction ("notun version background e download, next launch e
// (ba user idle hole) silently activate").
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
