// Pinger's service worker: here so browsers offer "Install app". It caches nothing on purpose, so
// a new deploy is always what loads (a stale cache is what left a phone unstyled once).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
