// Konto service worker — single-file shell. Records live in IndexedDB, never cached here.
const CACHE = 'konto-shell-v20';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // All-or-nothing: a half shell on a bad network is worse than none.
    const fetched = await Promise.all(SHELL.map(async (path) => {
      const url = new URL(path, self.location.href).href;
      const response = await fetch(url);
      if (!response || !response.ok) throw new Error('shell fetch failed: ' + path);
      return [url, response];
    }));
    for (const [url, response] of fetched) await cache.put(url, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first, refreshed in the background: repeat opens are instant offline,
// updates land for the next open.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
    const refresh = fetch(event.request).then((response) => {
      if (response && response.ok) cache.put(event.request, response.clone());
      return response;
    }).catch(() => null);
    if (cached) { event.waitUntil(refresh); return cached; }
    const fresh = await refresh;
    return fresh || cache.match('./index.html');
  })());
});
