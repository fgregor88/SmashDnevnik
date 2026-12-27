// Lupina aplikacije za delo brez povezave. Deluje samo prek HTTPS (ali localhost).
const CACHE = 'smash-v2';
const SHELL = ['./', 'style.css', 'app.js', 'store.js', 'stats.js', 'fighters.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
  ...['barlow-condensed-latin-800-italic', 'barlow-condensed-latin-ext-800-italic', 'barlow-condensed-latin-600-normal',
    'barlow-condensed-latin-ext-600-normal', 'barlow-latin-500-normal', 'barlow-latin-ext-500-normal',
    'barlow-latin-700-normal', 'barlow-latin-ext-700-normal'].map(f => `fonts/${f}.woff2`)];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Najprej omrežje, da se nova različica pokaže takoj; po treh sekundah ali brez povezave predpomnilnik.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(r => setTimeout(r, 3000));
    const first = await Promise.race([net.catch(() => null), slow]);
    if (first) return first;
    return (await cache.match(e.request, { ignoreSearch: true })) ?? net;
  })());
});
