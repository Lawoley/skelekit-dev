// ClassRegister service worker — caches the app shell only.
// Record data lives in IndexedDB and is NEVER cached here.

const CACHE = 'classregister-shell-v5';

// Paths are relative to the service worker's location (apps/classregister/)
importScripts('../../kit/sw-shell.js');

// The files that are not modules. Every module the app imports, directly or through
// the kit, is found by following the import statements from ENTRY (kit/sw-shell.js),
// so this list never needs a kit module added to it.
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  '../../kit/shell.css',
];
const ENTRY = './app.js';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => self.skPrecacheShell(cache, SHELL, ENTRY))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Cache-first for the shell, refreshed in the background. Bad-network users
// open instantly from the phone; updates land for the next open. Record data
// lives in IndexedDB and is never cached here.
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
