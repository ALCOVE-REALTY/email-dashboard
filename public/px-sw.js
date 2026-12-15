// AttendX punch-speed service worker (2026-12, direct instruction - punch
// speed 3a). Cache-first for the face-api model/script files ONLY - every
// other request (same-origin API calls, punch/leave/auth routes, any
// other host) passes straight through untouched, never intercepted, never
// cached, never seen by this worker's own cache logic at all. Registered
// from public/attendx-demo/demo-engine.js's idle preload block at site
// root scope (so it can control the real app shell at /attendx), but its
// own fetch handler is the real boundary - the early return below is what
// actually keeps this inert for everything except the one pinned CDN
// prefix (a path that already includes the face-api package version, so
// a version bump there naturally busts the cache with a brand-new URL -
// CACHE_NAME's own version suffix below prunes the old entries on
// activate, nothing stale ever lingers).
const CACHE_NAME = 'px-face-models-v1';
const CDN_PREFIX = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = e.request.url;
  if (e.request.method !== 'GET' || !url.startsWith(CDN_PREFIX)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(e.request);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res && res.ok) cache.put(e.request, res.clone());
    return res;
  })());
});
