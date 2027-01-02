// Network-first so updates show up right away; cached copy keeps workouts running on weak rig internet.
// Only page navigations fall back to index.html — scripts never get HTML in their place.
// Every new version saves the whole app (SHELL, ~2.9 MB) in the background, so nothing depends on which screens were opened.
// The 2 MB anatomy model lives in its own cache that survives app updates; Settings → "Ready for offshore" fetches it.
const CACHE = 'forge-v96';
const MODELS = 'forge-models-v1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/wolf.webp',
  'fonts/sofia-sans.woff2', 'fonts/sofia-sans-extra-condensed.woff2', 'img/face.webp', 'img/howl.webp', 'img/ice.webp', 'img/rock.webp', 'img/stare.webp', 'img/wait.webp',
  'img/scar1.webp', 'img/scar2.webp', 'img/scar3.webp', 'img/scar4.webp', 'img/scar5.webp', 'css/her.css', 'img/her/face.webp', 'img/her/howl.webp', 'img/her/ice.webp', 'img/her/rock.webp', 'img/her/stare.webp', 'img/her/wait.webp',
  'js/ble.js', 'js/body.js', 'js/calendar.js', 'js/card.js', 'js/cpsignal.js', 'js/strengthfit.js', 'js/dircon.js', 'js/easy.js', 'js/cycling.js', 'js/effort.js', 'js/engine.js', 'js/fatigue.js', 'js/health.js', 'js/lifter.js', 'js/main.js',
  'js/metrics.js', 'js/native-ble.js', 'js/native-health.js', 'js/native-watch.js', 'js/plan.js', 'js/ahead.js', 'js/fitness.js', 'js/mix.js', 'js/gaps.js', 'js/mix-ui.js', 'js/progress.js', 'js/racepace.js', 'js/progress-ui.js', 'js/history.js', 'js/sim.js', 'js/smooth.js', 'js/stones.js', 'js/store.js', 'js/strain.js', 'js/support.js', 'js/stress.js', 'js/runs.js', 'js/runpush.js', 'js/runcp.js', 'js/strava.js', 'js/sync.js', 'js/today.js', 'js/tri.js',
  'js/tonal.js', 'js/workouts.js', 'js/readiness.js', 'js/guard.js', 'js/howwent.js',
  'js/gym/demo3d.js', 'js/gym/engine.js', 'js/gym/exercises.js', 'js/gym/howto.js', 'js/gym/tonalbuild.js', 'js/gym/moves.js', 'js/gym/nextset.js', 'js/gym/ui.js',
  'js/vendor/OrbitControls.js', 'js/vendor/three.module.min.js',
];
const MODEL_FILES = ['models/lifter.bin.gz', 'models/body.bin.gz'];
const abs = (p) => new URL(p, self.registration.scope).href;
const cacheFor = (url) => (new URL(url).pathname.includes('/models/') ? MODELS : CACHE);

// Fetch each file and store it; report progress. Failures are counted, never thrown (rig internet drops out).
async function save(paths, report) {
  let done = 0, failed = 0;
  for (const p of paths) {
    try {
      const r = await fetch(abs(p), { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      await (await caches.open(cacheFor(abs(p)))).put(abs(p), r);
    } catch (e) { failed++; }
    done++; report?.({ done, total: paths.length, failed });
  }
  return { done, total: paths.length, failed };
}
async function status() {
  const have = async (p) => !!(await caches.match(abs(p)));
  const shell = (await Promise.all(SHELL.map(have))).filter(Boolean).length;
  const model = (await Promise.all(MODEL_FILES.map(have))).every(Boolean);
  return { version: CACHE, shell, shellTotal: SHELL.length, model };
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(save(SHELL).catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== MODELS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => {
  const port = e.ports[0]; if (!port) return;
  if (e.data?.type === 'offline-status') status().then((s) => port.postMessage(s));
  if (e.data?.type === 'offline-save') {
    e.waitUntil(save([...SHELL, ...MODEL_FILES], (p) => port.postMessage({ progress: p }))
      .then(async (r) => port.postMessage({ result: r, status: await status() })));
  }
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) { const copy = r.clone(); caches.open(cacheFor(e.request.url)).then((c) => c.put(e.request, copy)); return r; }
      const hit = await caches.match(e.request);
      return hit || r;
    } catch (err) {
      const hit = await caches.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      if (e.request.mode === 'navigate') return (await caches.match(abs('index.html'))) || (await caches.match(abs('./'))) || Response.error();
      return Response.error();
    }
  })());
});
