/* Offline shell. Bump CACHE when any asset below changes. */
const CACHE = 'kalorie-v5';
const ASSETS = [
  './', 'index.html', 'app.css', 'app.js', 'data/foods.json',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('kalorie-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Open Food Facts: always live, never cached by the SW (the app caches hits itself)
  if (url.hostname.endsWith('openfoodfacts.org')) return;

  // Same-origin: cache first, refresh in the background
  if (url.origin === location.origin) {
    e.respondWith(caches.match(request, { ignoreSearch: true }).then(hit => {
      const net = fetch(request).then(res => {
        if (res.ok) caches.open(CACHE).then(c => c.put(request, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});
