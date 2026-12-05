// Forge private relay — a Cloudflare Worker.
// Holds the Tonal login (as Worker secrets, never in this repo) and hands Forge a trimmed
// summary of recent strength work. Tonal has no public API; this uses the same private API
// the Tonal app uses, so it can break if Tonal changes it.
//
// Secrets to set in Cloudflare (Settings → Variables and Secrets, type "Secret"):
//   TONAL_EMAIL     your Tonal login email
//   TONAL_PASSWORD  your Tonal password
//   APP_KEY         any long random phrase; type the same phrase into Forge → Settings → Relay key

const AUTH_URL = 'https://tonal.auth0.com/oauth/token';
const CLIENT_ID = 'ERCyexW-xoVG_Yy3RDe-eV4xsOnRHP6L'; // Tonal app's public Auth0 client
const API = 'https://api.tonal.com/v6';
const ALLOWED_ORIGINS = ['https://koreyamos-tech.github.io', 'http://localhost:8765'];
const TOKEN_KEY = 'https://forge-relay.internal/tonal-token';
const DATA_KEY = 'https://forge-relay.internal/tonal-summary-v1';

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Headers': 'X-Forge-Key',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'forge-relay', tonalConfigured: !!(env.TONAL_EMAIL && env.TONAL_PASSWORD) });

    if (!env.APP_KEY || req.headers.get('X-Forge-Key') !== env.APP_KEY) return json({ error: 'Wrong or missing relay key' }, 401);

    if (url.pathname === '/tonal') {
      if (!env.TONAL_EMAIL || !env.TONAL_PASSWORD) return json({ error: 'Tonal login not set on the relay' }, 500);
      const fresh = url.searchParams.get('fresh') === '1';
      const cache = caches.default;
      if (!fresh) { const hit = await cache.match(DATA_KEY); if (hit) return json(await hit.json()); }
      try {
        const data = await tonalSummary(env, ctx);
        ctx.waitUntil(cache.put(DATA_KEY, new Response(JSON.stringify(data), { headers: { 'Cache-Control': 'max-age=900' } })));
        return json(data);
      } catch (e) {
        return json({ error: String(e.message || e) }, 502);
      }
    }
    if (url.pathname === '/tonal/library') {
      if (!env.TONAL_EMAIL || !env.TONAL_PASSWORD) return json({ error: 'Tonal login not set on the relay' }, 500);
      try {
        const all = await api(env, ctx, '/workouts');
        const q = (url.searchParams.get('q') || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
        const maxMin = +url.searchParams.get('max') || 999, minMin = +url.searchParams.get('min') || 0;
        const list = (Array.isArray(all) ? all : []).filter((w) => !w.live && w.publishState !== 'draft').map((w) => ({
          id: w.id, title: w.title, desc: w.shortDescription || '', min: Math.round((w.duration || 0) / 60), level: w.level || null,
          area: w.targetArea || null, regions: w.bodyRegions || [], type: w.trainingType || w.type || null, style: w.style || null,
          tags: w.tags || [], accessories: w.accessories || [], coachId: w.coachId || null, published: w.publishedAt || null,
          exclude: w.muscleGroupsForExclusion || [],
        })).filter((w) => w.min >= minMin && w.min <= maxMin)
          .filter((w) => !q.length || q.every((term) => JSON.stringify([w.title, w.desc, w.area, w.regions, w.tags, w.type]).toLowerCase().includes(term)));
        return json({ count: list.length, workouts: list.slice(0, 200) });
      } catch (e) { return json({ error: String(e.message || e) }, 502); }
    }
    return json({ error: 'Not found' }, 404);
  },
};

// workers.dev ignores the Cache API, so also keep the token in memory while the Worker stays warm.
let memToken = null, memExp = 0;

async function token(env, ctx, force = false) {
  const cache = caches.default;
  if (!force && memToken && Date.now() < memExp) return memToken;
  if (!force) { const hit = await cache.match(TOKEN_KEY); if (hit) return (await hit.json()).id_token; }
  const r = await fetch(AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: env.TONAL_EMAIL, password: env.TONAL_PASSWORD, client_id: CLIENT_ID, grant_type: 'password', scope: 'offline_access' }),
  });
  if (!r.ok) throw new Error(`Tonal sign-in failed (${r.status}). Check TONAL_EMAIL / TONAL_PASSWORD.`);
  const t = await r.json();
  memToken = t.id_token; memExp = Date.now() + 8 * 3600e3;
  // ID tokens last ~10 h; keep 8 h.
  ctx.waitUntil(cache.put(TOKEN_KEY, new Response(JSON.stringify({ id_token: t.id_token }), { headers: { 'Cache-Control': 'max-age=28800' } })));
  return t.id_token;
}

async function api(env, ctx, path, headers = {}) {
  let tk = await token(env, ctx);
  let r = await fetch(API + path, { headers: { Authorization: `Bearer ${tk}`, ...headers } });
  if (r.status === 401) { tk = await token(env, ctx, true); r = await fetch(API + path, { headers: { Authorization: `Bearer ${tk}`, ...headers } }); }
  if (!r.ok) throw new Error(`Tonal ${path.split('/').slice(-1)[0]} failed (${r.status})`);
  return r.json();
}

const soft = (p) => p.then((v) => v, () => null);

async function tonalSummary(env, ctx) {
  const me = await api(env, ctx, '/users/userinfo');
  const uid = me.id;
  const [summaries, acts, scores, readiness] = await Promise.all([
    soft(api(env, ctx, `/users/${uid}/activity-summaries`)),
    soft(api(env, ctx, `/users/${uid}/workout-activities`, { 'pg-offset': '0', 'pg-limit': '30' })),
    soft(api(env, ctx, `/users/${uid}/strength-scores/current`)),
    soft(api(env, ctx, `/users/${uid}/muscle-readiness/current`)),
  ]);

  const since = Date.now() - 45 * 864e5;
  let workouts = [];
  if (Array.isArray(summaries) && summaries.length) {
    workouts = summaries.filter((s) => !s.deletedAt && s.completed !== false).map((s) => ({
      id: s.id, name: s.name || 'Tonal workout', start: s.UTCTimestamp || s.timestamp, durationSec: s.duration,
      volumeLb: s.totalVolume, reps: s.totalReps, targetArea: s.targetArea || null, type: s.workoutType || null,
    }));
  } else if (Array.isArray(acts)) {
    workouts = acts.filter((a) => a.completed !== false).map((a) => ({
      id: a.id, name: 'Tonal workout', start: a.beginTime, durationSec: a.totalDuration,
      volumeLb: a.totalVolume, reps: a.totalReps, targetArea: null, type: a.workoutType || null,
    }));
  }
  workouts = workouts.filter((w) => Date.parse(w.start) >= since).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));

  const strength = Array.isArray(scores)
    ? Object.fromEntries(scores.map((s) => [String(s.strengthBodyRegion || s.bodyRegionDisplay || '').toLowerCase(), s.score]))
    : null;

  return { fetchedAt: new Date().toISOString(), firstName: me.firstName || null, workouts, strength, readiness: readiness || null };
}
