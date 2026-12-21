// Service worker: lets the installed app start offline after the first visit.
// - Page navigations: network first (so new builds show up), cached copy when offline.
// - Hashed build files: cache first. Models, icons, fonts: cached copy, refreshed in the background.
const CACHE = 'mou-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        (await caches.open(CACHE)).put('/', res.clone());
        return res;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }

  // /assets/ files carry a content hash: cache first. Everything else (models, icons, fonts):
  // serve the cached copy at once and refresh it in the background.
  const immutable = sameOrigin && url.pathname.startsWith('/assets/');
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const refresh = fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
      return res;
    });
    if (hit) {
      if (!immutable) e.waitUntil(refresh.catch(() => {}));
      return hit;
    }
    return refresh;
  })());
});
