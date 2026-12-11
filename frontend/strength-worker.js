const PREFIX = 'solace-strength-';
const CACHE = PREFIX + (/* BUILD_VERSION */ null);
const ASSETS = new Set(/* BUILD_ASSETS */ []);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...ASSETS].map((path) => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !ASSETS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url.pathname);
    if (request.mode !== 'navigate') return cached ?? fetch(request);
    try {
      const response = await fetch(request);
      return response.ok ? response : cached ?? response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
