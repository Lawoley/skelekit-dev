// ClassRegister service worker — caches the app shell only.
// Record data lives in IndexedDB and is NEVER cached here.

const CACHE = 'classregister-shell-v3';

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

// Network-first for GET requests, with the cache as the offline fallback.
// No data requests exist (IndexedDB only), so nothing here can ever cache record data.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then((response) => {
      // Only cache same-origin OK responses
      if (response && response.ok && new URL(event.request.url).origin === self.location.origin) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request))
  );
});
