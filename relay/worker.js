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
    env = stravaKeys(env);
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Headers': 'X-Forge-Key, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'forge-relay', tonalConfigured: !!(env.TONAL_EMAIL && env.TONAL_PASSWORD), stravaConfigured: !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET), stravaIdLooksRight: /^\d+$/.test(env.STRAVA_CLIENT_ID || '') });

    // Strava sends the browser back here after you approve Forge; no relay key on this hop, the one-time state proves it.
    if (url.pathname === '/strava/callback') return stravaCallback(url, env);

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
    // ---- Apple Health readiness (needs a KV namespace bound as HEALTH) ----
    if (url.pathname === '/ingest' && req.method === 'POST') {
      if (!env.HEALTH) return json({ error: 'HEALTH storage not bound on the relay' }, 500);
      let body;
      try { body = await req.json(); } catch (e) { return json({ error: 'Body must be JSON' }, 400); }
      const days = Array.isArray(body.days) ? body.days : [body];
      const saved = [];
      // One small JSON document holds every day; KV lists are eventually consistent, single keys read back reliably.
      const all = JSON.parse((await env.HEALTH.get('health:v1')) || '{}');
      for (const d of days) {
        const row = normalizeHealth(d);
        if (!row) continue;
        all[row.date] = { ...(all[row.date] || {}), ...Object.fromEntries(Object.entries(row).filter(([, v]) => v != null)), updatedAt: new Date().toISOString() };
        saved.push(all[row.date]);
      }
      const keepDates = Object.keys(all).sort().slice(-120);
      const trimmed = Object.fromEntries(keepDates.map((k) => [k, all[k]]));
      if (saved.length) await env.HEALTH.put('health:v1', JSON.stringify(trimmed));
      if (!saved.length) return json({ error: 'No usable values (send hrv, rhr and/or sleep)' }, 400);
      return json({ ok: true, saved: saved.length, today: saved[saved.length - 1], readiness: readiness(rowsFrom(trimmed, 45)) });
    }
    if (url.pathname === '/readiness') {
      if (!env.HEALTH) return json({ error: 'HEALTH storage not bound on the relay' }, 500);
      const rows = await healthRows(env, 45);
      return json({ readiness: readiness(rows), days: rows.slice(-14) });
    }

    // ---- Strava ----
    if (url.pathname.startsWith('/strava/')) {
      if (!env.HEALTH) return json({ error: 'Storage not bound on the relay' }, 500);
      if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET) return json({ error: 'Strava app keys not set on the relay yet' }, 500);
      try {
        if (url.pathname === '/strava/start') {
          const state = crypto.randomUUID();
          const back = url.searchParams.get('return') || 'https://koreyamos-tech.github.io/koreyamos-tech-Forge/';
          await env.HEALTH.put(`strava:state:${state}`, back, { expirationTtl: 900 });
          const auth = new URL('https://www.strava.com/oauth/authorize');
          auth.search = new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, response_type: 'code', approval_prompt: 'auto',
            scope: 'read,activity:read_all,activity:write', redirect_uri: `${url.origin}/strava/callback`, state }).toString();
          return json({ url: auth.toString() });
        }
        if (url.pathname === '/strava/status') {
          const t = JSON.parse((await env.HEALTH.get('strava:tokens')) || 'null');
          return json({ connected: !!t, athlete: t?.athlete || null });
        }
        if (url.pathname === '/strava/disconnect' && req.method === 'POST') {
          const tk = await stravaToken(env).catch(() => null);
          if (tk) await fetch('https://www.strava.com/oauth/deauthorize', { method: 'POST', headers: { Authorization: `Bearer ${tk}` } }).catch(() => {});
          await env.HEALTH.delete('strava:tokens');
          return json({ ok: true });
        }
        if (url.pathname === '/strava/activities') {
          const days = Math.min(120, +url.searchParams.get('days') || 42);
          return json(await stravaActivities(env, days));
        }
        if (url.pathname === '/strava/upload' && req.method === 'POST') {
          const body = await req.json();
          return json(await stravaUpload(env, body));
        }
        return json({ error: 'Not found' }, 404);
      } catch (e) { return json({ error: String(e.message || e) }, 502); }
    }

    // ---- Forge sync: rides and settings shared between browsers (Bluefy ↔ Safari) ----
    if (url.pathname.startsWith('/forge/')) {
      if (!env.HEALTH) return json({ error: 'Storage not bound on the relay' }, 500);
      const KV = env.HEALTH;
      if (url.pathname === '/forge/settings') {
        if (req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (!body || typeof body !== 'object') return json({ error: 'Bad settings' }, 400);
          const keep = ['ftp', 'cp', 'weight', 'location', 'autoPause', 'sounds', 'voice'];
          const clean = Object.fromEntries(keep.filter((k) => k in body).map((k) => [k, body[k]]));
          clean.updatedAt = Date.now();
          await KV.put('forge:settings', JSON.stringify(clean));
          return json(clean);
        }
        return json(JSON.parse((await KV.get('forge:settings')) || '{}'));
      }
      if (url.pathname === '/forge/rides') return json(JSON.parse((await KV.get('forge:rides')) || '[]'));
      if (url.pathname === '/forge/ride' && req.method === 'POST') {
        const ride = await req.json().catch(() => null);
        if (!ride || !/^r\d+$/.test(ride.id || '')) return json({ error: 'Bad ride' }, 400);
        await KV.put(`forge:ride:${ride.id}`, JSON.stringify(ride));
        const list = JSON.parse((await KV.get('forge:rides')) || '[]').filter((h) => h.id !== ride.id);
        list.unshift({ id: ride.id, name: ride.name, sport: ride.sport, startedAt: ride.startedAt, ref: ride.ref, summary: { ...ride.summary, intervals: undefined } });
        list.sort((a, b) => b.startedAt - a.startedAt);
        await KV.put('forge:rides', JSON.stringify(list.slice(0, 500)));
        return json({ ok: true, count: list.length });
      }
      if (url.pathname === '/forge/ride') {
        const r = await KV.get(`forge:ride:${url.searchParams.get('id')}`);
        return r ? new Response(r, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }) : json({ error: 'Not found' }, 404);
      }
      if (url.pathname === '/forge/ride-delete' && req.method === 'POST') {
        const { id } = await req.json().catch(() => ({}));
        await KV.delete(`forge:ride:${id}`);
        const list = JSON.parse((await KV.get('forge:rides')) || '[]').filter((h) => h.id !== id);
        await KV.put('forge:rides', JSON.stringify(list));
        return json({ ok: true });
      }
      return json({ error: 'Not found' }, 404);
    }

    // Read-only passthrough for debugging Tonal data shapes, e.g. /tonal/raw?path=/users/{uid}/workout-summaries/ID
    if (url.pathname === '/tonal/raw') {
      try {
        const me = await api(env, ctx, '/users/userinfo');
        const path = (url.searchParams.get('path') || '').replace('{uid}', me.id);
        if (!path.startsWith('/') || path.includes('..')) return json({ error: 'Bad path' }, 400);
        return json(await api(env, ctx, path));
      } catch (e) { return json({ error: String(e.message || e) }, 502); }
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
        // Newest first: older classes get retired from the Tonal app, so recent ones are the ones you can actually find.
        list.sort((a, b) => String(b.published).localeCompare(String(a.published)));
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

let moveCache = null, moveCacheAt = 0;
async function movementCatalog(env, ctx) {
  if (moveCache && Date.now() - moveCacheAt < 24 * 3600e3) return moveCache;
  const all = await soft(api(env, ctx, '/movements'));
  if (Array.isArray(all)) { moveCache = Object.fromEntries(all.map((m) => [m.id, m.muscleGroups || []])); moveCacheAt = Date.now(); }
  return moveCache || {};
}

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

  // Muscles each recent workout hit: every movement's volume shared across its muscle groups
  // (first-listed group = primary mover).
  const moves = await movementCatalog(env, ctx);
  await Promise.all(workouts.slice(0, 8).map(async (w) => {
    const s = await soft(api(env, ctx, `/users/${uid}/workout-summaries/${w.id}`));
    if (!s || !Array.isArray(s.movementSets)) return;
    const vol = {};
    for (const m of s.movementSets) {
      const groups = moves[m.movementId] || [];
      const weights = [1, 0.5, 0.3, 0.2];
      groups.forEach((g, i) => { vol[g] = (vol[g] || 0) + (m.totalVolume || 0) * (weights[i] ?? 0.2); });
    }
    const top = Math.max(1, ...Object.values(vol));
    w.muscles = Object.entries(vol).map(([group, v]) => ({ group, value: Math.round((v / top) * 100) })).sort((a, b) => b.value - a.value);
    w.movements = s.movementSets.map((m) => ({ name: m.movementName, volumeLb: m.totalVolume, groups: moves[m.movementId] || [] }));
  }));

  const strength = Array.isArray(scores)
    ? Object.fromEntries(scores.map((s) => [String(s.strengthBodyRegion || s.bodyRegionDisplay || '').toLowerCase(), s.score]))
    : null;

  return { fetchedAt: new Date().toISOString(), firstName: me.firstName || null, workouts, strength, readiness: readiness || null };
}

// ---------------- Apple Health readiness ----------------
function chicagoDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Shortcuts sends numbers as "48.5", "48.5 ms", lists separated by newlines/commas, or durations like "7 hr 12 min".
function nums(v) {
  if (v == null || v === '') return [];
  if (typeof v === 'number') return [v];
  if (Array.isArray(v)) return v.flatMap(nums);
  const s = String(v);
  const hm = s.match(/(\d+(?:\.\d+)?)\s*h(?:r|our)?s?\b(?:\D+(\d+(?:\.\d+)?)\s*m)?/i);
  if (hm && !/ms\b/i.test(s)) return [(+hm[1]) * 3600 + (+(hm[2] || 0)) * 60]; // as seconds
  return s.split(/[\n,;]+/).map((x) => parseFloat(x.replace(/[^\d.\-]/g, ''))).filter((x) => Number.isFinite(x));
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sum = (a) => (a.length ? a.reduce((x, y) => x + y, 0) : null);

function sleepHours(v) {
  const n = nums(v);
  if (!n.length) return null;
  let total = sum(n);
  // Guess the unit: seconds, minutes or hours.
  if (total > 1000) total /= 3600; else if (total > 24) total /= 60;
  return total > 0 && total < 20 ? +total.toFixed(2) : null;
}

function normalizeHealth(d) {
  if (!d || typeof d !== 'object') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : chicagoDate();
  const hrv = mean(nums(d.hrv).filter((x) => x > 5 && x < 300));
  const rhr = mean(nums(d.rhr).filter((x) => x > 25 && x < 130));
  const sleep = sleepHours(d.sleepHours ?? d.sleep);
  const resp = mean(nums(d.respiratory).filter((x) => x > 5 && x < 40));
  if (hrv == null && rhr == null && sleep == null) return null;
  return { date, hrv: hrv != null ? +hrv.toFixed(1) : null, rhr: rhr != null ? Math.round(rhr) : null, sleep, resp: resp != null ? +resp.toFixed(1) : null };
}

function rowsFrom(all, days) {
  return Object.keys(all).sort().slice(-days).map((k) => ({ date: k, ...all[k] }));
}
async function healthRows(env, days) {
  return rowsFrom(JSON.parse((await env.HEALTH.get('health:v1')) || '{}'), days);
}

const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) || 0; };
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));

function readiness(rows) {
  if (!rows.length) return null;
  const today = rows[rows.length - 1];
  const ageDays = (Date.parse(chicagoDate()) - Date.parse(today.date)) / 864e5;
  const base = rows.slice(0, -1).slice(-30);
  const hrvB = base.map((r) => r.hrv).filter((x) => x != null);
  const rhrB = base.map((r) => r.rhr).filter((x) => x != null);
  const parts = [], reasons = [];
  if (today.hrv != null && hrvB.length >= 5) {
    const l = hrvB.map(Math.log); const z = clampN((Math.log(today.hrv) - mean(l)) / Math.max(sd(l), 0.08), -2.5, 2.5);
    const usual = Math.round(Math.exp(mean(l)));
    parts.push([0.5, z]); reasons.push(`HRV ${Math.round(today.hrv)} ms vs your usual ${usual} (${today.hrv >= usual ? '+' : ''}${Math.round((today.hrv / usual - 1) * 100)}%)`);
  }
  if (today.rhr != null && rhrB.length >= 5) {
    const m = mean(rhrB); const z = clampN(-(today.rhr - m) / Math.max(sd(rhrB), 1.5), -2.5, 2.5);
    parts.push([0.3, z]); reasons.push(`Resting HR ${today.rhr} vs your usual ${Math.round(m)} (${today.rhr - Math.round(m) >= 0 ? '+' : ''}${today.rhr - Math.round(m)})`);
  }
  if (today.sleep != null) {
    const z = clampN((today.sleep - 7.5) / 1.0, -2.5, 1.5);
    parts.push([0.2, z]); reasons.push(`Sleep ${today.sleep.toFixed(1)} h`);
  }
  if (!parts.length) return { date: today.date, score: null, status: 'building', label: `Building your baseline (${hrvB.length}/5 days)`, reasons, stale: ageDays > 1 };
  const w = parts.reduce((a, [wt]) => a + wt, 0);
  const z = parts.reduce((a, [wt, zz]) => a + wt * zz, 0) / w;
  const score = Math.round(clampN(70 + 15 * z, 0, 100));
  const status = score >= 75 ? 'green' : score >= 55 ? 'amber' : 'red';
  const label = { green: 'Primed — a good day for hard intervals', amber: 'Normal — train as planned', red: 'Run down — keep it easy or rest' }[status];
  return { date: today.date, score, status, label, reasons, today, baselineDays: hrvB.length, stale: ageDays > 1 };
}

// ---------------- Strava ----------------
// Strava's Client ID is a short number and the secret is 40 hex characters — accept them even if entered in swapped fields.
function stravaKeys(env) {
  const a = (env.STRAVA_CLIENT_ID || '').trim(), b = (env.STRAVA_CLIENT_SECRET || '').trim();
  if (!/^\d+$/.test(a) && /^\d+$/.test(b)) return { ...env, STRAVA_CLIENT_ID: b, STRAVA_CLIENT_SECRET: a };
  return { ...env, STRAVA_CLIENT_ID: a, STRAVA_CLIENT_SECRET: b };
}
async function stravaCallback(url, env) {
  const page = (msg, back) => new Response(`<!doctype html><meta name=viewport content="width=device-width"><body style="font:16px -apple-system,sans-serif;background:#121316;color:#eee;padding:32px">${msg}${back ? `<p><a style="color:#ff8a3d" href="${back}">Back to Forge</a></p><script>setTimeout(()=>location.href=${JSON.stringify(back)},1500)</script>` : ''}</body>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const state = url.searchParams.get('state') || '';
  const back = await env.HEALTH.get(`strava:state:${state}`);
  if (!back) return page('This Strava link expired. Start again from Forge → Settings → Strava.');
  await env.HEALTH.delete(`strava:state:${state}`);
  if (url.searchParams.get('error')) return page('Strava connection was cancelled.', back);
  const scope = url.searchParams.get('scope') || '';
  const r = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, code: url.searchParams.get('code'), grant_type: 'authorization_code' }),
  });
  const t = await r.json();
  if (!r.ok) return page(`Strava didn’t accept the connection (${t.message || r.status}).`, back);
  await env.HEALTH.put('strava:tokens', JSON.stringify({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, scope,
    athlete: t.athlete ? { id: t.athlete.id, name: `${t.athlete.firstname || ''} ${t.athlete.lastname || ''}`.trim() } : null }));
  const u = new URL(back); u.searchParams.set('strava', 'connected');
  return page('✓ Strava connected to Forge.', u.toString());
}

async function stravaToken(env) {
  const t = JSON.parse((await env.HEALTH.get('strava:tokens')) || 'null');
  if (!t) throw new Error('Strava not connected');
  if (t.expires_at - 120 > Date.now() / 1000) return t.access_token;
  const r = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: t.refresh_token }),
  });
  const n = await r.json();
  if (!r.ok) throw new Error(`Strava token refresh failed (${n.message || r.status}) — reconnect in Settings`);
  await env.HEALTH.put('strava:tokens', JSON.stringify({ ...t, access_token: n.access_token, refresh_token: n.refresh_token, expires_at: n.expires_at }));
  return n.access_token;
}

const SPORT = { Ride: 'bike', VirtualRide: 'bike', EBikeRide: null, GravelRide: 'bike', MountainBikeRide: 'bike', Run: 'run', VirtualRun: 'run', TrailRun: 'run' };

async function stravaActivities(env, days) {
  const tk = await stravaToken(env);
  const after = Math.floor(Date.now() / 1000 - days * 86400);
  const s = JSON.parse((await env.HEALTH.get('forge:settings')) || '{}');
  const ftp = s.ftp || 190, cp = s.cp || 212;
  const out = [];
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?after=${after}&per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${tk}` } });
    if (!r.ok) throw new Error(`Strava activities failed (${r.status})`);
    const list = await r.json();
    for (const a of list) {
      const sport = SPORT[a.sport_type || a.type];
      if (!sport) continue;
      const secs = a.moving_time || 0;
      const watts = a.weighted_average_watts || a.average_watts || null;
      const ref = sport === 'run' ? cp : ftp;
      let tss = null, IF = null, how = null;
      if (watts && secs) { IF = watts / ref; tss = Math.round((secs * IF * IF) / 36); how = 'power'; }
      else if (a.suffer_score) { tss = Math.round(a.suffer_score); how = 'relative effort'; }
      out.push({
        id: `s${a.id}`, stravaId: a.id, source: 'strava', name: a.name, sport, startedAt: Date.parse(a.start_date),
        external: a.external_id || null, ref,
        summary: { secs, tss: tss ?? 0, IF: IF ? +IF.toFixed(2) : null, np: a.weighted_average_watts ? Math.round(a.weighted_average_watts) : null,
          avgPower: a.average_watts ? Math.round(a.average_watts) : null, avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
          distance: Math.round(a.distance || 0), tssFrom: how, device: a.device_name || null },
      });
    }
    if (list.length < 100) break;
  }
  return { athlete: (JSON.parse((await env.HEALTH.get('strava:tokens')) || '{}')).athlete || null, activities: out.sort((a, b) => b.startedAt - a.startedAt) };
}

async function stravaUpload(env, { tcx, name, externalId, description }) {
  if (!tcx) throw new Error('No ride file');
  const tk = await stravaToken(env);
  const fd = new FormData();
  fd.append('file', new Blob([tcx], { type: 'application/xml' }), `${externalId || 'forge'}.tcx`);
  fd.append('data_type', 'tcx');
  if (name) fd.append('name', name);
  if (description) fd.append('description', description);
  if (externalId) fd.append('external_id', externalId);
  fd.append('trainer', '1');
  const r = await fetch('https://www.strava.com/api/v3/uploads', { method: 'POST', headers: { Authorization: `Bearer ${tk}` }, body: fd });
  const j = await r.json();
  if (!r.ok) throw new Error(j.message || `Upload failed (${r.status})`);
  // Strava processes uploads for a few seconds; poll briefly for the activity id.
  for (let i = 0; i < 6 && !j.activity_id && !j.error; i++) {
    await new Promise((res) => setTimeout(res, 1500));
    const p = await fetch(`https://www.strava.com/api/v3/uploads/${j.id}`, { headers: { Authorization: `Bearer ${tk}` } }).then((x) => x.json());
    Object.assign(j, p);
  }
  if (j.error) {
    const dup = /duplicate/i.test(j.error);
    return { ok: dup, duplicate: dup, error: dup ? null : j.error, activityId: j.activity_id || null };
  }
  return { ok: true, activityId: j.activity_id || null, status: j.status };
}
