// Horus — service worker : met l'application en cache pour un usage hors connexion.
const CACHE = 'horus-v10';
const ASSETS = ['./', 'index.html', 'styles.css', 'fiscalite.js', 'sync-config.js', 'compte.js', 'app.js', 'patrimoine.js', 'scanneur.js', 'chart.umd.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'telecharger.html', 'qrcode.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour recevoir les mises à jour), cache en secours hors connexion.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
