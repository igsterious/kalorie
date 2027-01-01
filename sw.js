/* Offline shell. Bump CACHE when any asset below changes. */
const CACHE = 'kalorie-v10';
const ASSETS = [
  './', 'index.html', 'app.css', 'app.js', 'data/foods.json',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'
];

/* cache: 'reload' skips the browser's own HTTP cache (GitHub Pages lets it keep files for 10 minutes),
   so a new version is never installed with a file left over from the previous one */
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

/* vendor/ (the ~1 MB barcode reader) is cached only on phones that needed it, at their first scan.
   Carry it over to the new cache, so an update does not take scanning away while offline. */
async function carryVendor(oldKeys) {
  const now = await caches.open(CACHE);
  for (const k of oldKeys) {
    const old = await caches.open(k);
    for (const req of await old.keys()) {
      if (new URL(req.url).pathname.includes('/vendor/') && !(await now.match(req))) await now.put(req, await old.match(req));
    }
  }
}

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => ks.filter(k => k.startsWith('kalorie-') && k !== CACHE))   // never touch other sites' caches
    .then(old => carryVendor(old).catch(() => {}).then(() => Promise.all(old.map(k => caches.delete(k)))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Open Food Facts: always live, never cached by the SW (the app caches hits itself)
  if (url.hostname.endsWith('openfoodfacts.org')) return;

  // Same-origin: cache first, refresh in the background (no-cache: ask the server, never a stale browser copy)
  if (url.origin === location.origin) {
    e.respondWith(caches.match(request, { ignoreSearch: true }).then(hit => {
      const net = fetch(request, { cache: 'no-cache' }).then(res => {
        if (res.ok) caches.open(CACHE).then(c => c.put(request, res.clone()));
        return res;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});
