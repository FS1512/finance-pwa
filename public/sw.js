/* Offline-first service worker.
 * The build step (vite.config.ts) replaces the placeholders below with the real
 * list of emitted files and a content-based version, so every deploy refreshes the cache.
 * All URLs are resolved against the SW scope, so sub-path hosting (GitHub Pages) just works. */
const VERSION = '__VERSION__';
const PRECACHE = [/*__PRECACHE__*/];
const CACHE = 'fd-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const base = self.registration.scope;
      const urls = ['', ...PRECACHE].map((p) => new URL(p, base).href);
      await Promise.all(urls.map((u) => cache.add(u).catch(() => undefined)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('fd-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch GitHub API / external calls

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          return fresh;
        } catch (err) {
          const cache = await caches.open(CACHE);
          return (
            (await cache.match(new URL('index.html', self.registration.scope).href)) ||
            (await cache.match(new URL('', self.registration.scope).href)) ||
            Response.error()
          );
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (err) {
        return Response.error();
      }
    })()
  );
});
