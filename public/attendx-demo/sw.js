// AttendX service worker (ESS "one app" native-speed rebuild, 2026-12).
//
// MERGE NOTE for the coordinating session: a separate, parallel
// feature/push-notifications branch adds its OWN sw.js at this exact same
// path (public/attendx-demo/sw.js, served at GET /attendx-push-sw.js) with
// `push` + `notificationclick` handlers only - no shell-caching logic at
// all. This file is the OTHER half: app-shell caching (install/activate/
// fetch). The two are deliberately written so a merge is a dumb
// concatenation, not a rewrite:
//   - Every top-level `addEventListener` below is additive (does not
//     replace any handler the push branch registers for a DIFFERENT event
//     type) - 'push'/'notificationclick' and 'install'/'activate'/'fetch'
//     can all coexist in one file with zero collision.
//   - The CACHE_VERSION/CACHE_NAME constants and SHELL_ASSETS list below
//     are the only things specific to this half - keep them, drop nothing
//     else on merge.
//   - This file intentionally has NO push/notificationclick code at all -
//     drop those two handlers in from the push branch's own sw.js
//     unchanged.
//
// SCOPE: registered (by the client - see public/js/attendx-login.js) at
// the /attendx path, base-path aware (window.__APP_BASE__ equivalent is
// baked into SHELL_ASSETS/NAV_URLS below via a server-side template
// substitution - see the route handler in server.js that serves this
// file - never a hardcoded root path).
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
  AX_BASE + '/api/attendx/demo.css',
  AX_BASE + '/api/attendx/ess-theme.css',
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
    // this used to end with `.then(() => self.skipWaiting())` right here,
    // believing (per the comment that used to be here) that it only
    // "advances this worker to installed, waiting". That is wrong -
    // skipWaiting() called during install does the opposite: it makes
    // this worker skip the waiting phase entirely and activate as soon as
    // install finishes, and combined with 'activate' below calling
    // self.clients.claim(), it takes over every ALREADY-OPEN page
    // immediately - exactly the jarring mid-session swap the task brief
    // explicitly said never to do ("notun version background e download,
    // next launch e (ba user idle hole) silently activate" - never mid-
    // session). deploy-simulation testing caught this concretely: a
    // second version's install was already fully in control before the
    // client ever sent its own SKIP_WAITING message. Fixed by removing
    // that call entirely - the ONLY path that ever activates a new
    // version now is the `message` listener below, triggered solely by
    // attendx-login.js's own SW-registration script at a safe moment
    // (visibilitychange-hidden or a 10-minute idle fallback - see that
    // file's own comments), for every install including the very first.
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

// Lets the client (attendx-login.js) ask this worker to activate a
// just-installed, waiting new version immediately - used only at a safe
// moment (next launch, or real page-idle - never mid-interaction) per
// direct instruction ("notun version background e download, next launch e
// (ba user idle hole) silently activate").
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
