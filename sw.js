// Network-first so updates show up right away; cached copy keeps workouts running on weak rig internet.
const CACHE = 'forge-v4';
const CORE = ['./', 'index.html', 'css/app.css', 'js/main.js', 'js/ble.js', 'js/sim.js', 'js/workouts.js', 'js/engine.js', 'js/metrics.js', 'js/store.js', 'js/tonal.js', 'js/body.js', 'js/vendor/three.module.min.js', 'js/vendor/OrbitControls.js', 'icons/icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});
