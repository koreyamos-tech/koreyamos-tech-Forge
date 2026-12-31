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
// capacitor://localhost = the native Forge iPhone app (Capacitor's page origin).
const ALLOWED_ORIGINS = ['https://koreyamos-tech.github.io', 'capacitor://localhost', 'http://localhost:8765'];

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
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'forge-relay', version: 'app-18', tonalConfigured: !!(env.TONAL_EMAIL && env.TONAL_PASSWORD), stravaConfigured: !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET), stravaIdLooksRight: /^\d+$/.test(env.STRAVA_CLIENT_ID || '') });

    // Strava sends the browser back here after you approve Forge; no relay key on this hop, the one-time state proves it.
    if (url.pathname === '/strava/callback') return stravaCallback(url, env);

    if (!env.APP_KEY || req.headers.get('X-Forge-Key') !== env.APP_KEY) return json({ error: 'Wrong or missing relay key' }, 401);

    if (url.pathname === '/tonal') {
      if (!env.TONAL_EMAIL || !env.TONAL_PASSWORD) return json({ error: 'Tonal login not set on the relay' }, 500);
      const fresh = url.searchParams.get('fresh') === '1';
      const KV = env.HEALTH;
      const last = KV ? JSON.parse((await KV.get('tonal:last')) || 'null') : null;
      // Within 10 minutes, answer from the last good copy instead of asking Tonal again.
      if (!fresh && last && Date.now() - Date.parse(last.fetchedAt) < 10 * 60e3) return json(last);
      try {
        const data = await tonalSummary(env, ctx, last);
        if (KV) ctx.waitUntil(KV.put('tonal:last', JSON.stringify(data)));
        return json(data);
      } catch (e) {
        // Tonal unreachable: hand back the last good data (muscle readiness included) instead of nothing.
        if (last) return json({ ...last, stale: true, error: String(e.message || e) });
        return json({ error: String(e.message || e) }, 502);
      }
    }
    // ---- Apple Health readiness (needs a KV namespace bound as HEALTH) ----
    if (url.pathname === '/ingest' && req.method === 'POST') {
      // ?reply=text gives the Shortcut one readable line for its notification.
      const asText = url.searchParams.get('reply') === 'text';
      const answer = (o, status = 200) => (asText ? new Response(o.message || o.error, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } }) : json(o, status));
      if (!env.HEALTH) return answer({ error: 'Forge: HEALTH storage not bound on the relay' }, 500);
      let body;
      try { body = await req.json(); } catch (e) { return answer({ error: 'Forge: the Shortcut must send a JSON body (Request Body → JSON)' }, 400); }
      const { rows, diag } = parseHealthPayload(body);
      // One small JSON document holds every day; KV lists are eventually consistent, single keys read back reliably.
      const all = await healthAll(env);
      const now = new Date().toISOString();
      for (const row of rows) {
        all[row.date] = { ...(all[row.date] || {}), ...Object.fromEntries(Object.entries(row).filter(([k, v]) => v != null && k !== 'date')), updatedAt: now };
      }
      const keepDates = Object.keys(all).sort().slice(-400);
      const trimmed = Object.fromEntries(keepDates.map((k) => [k, all[k]]));
      diag.at = now; diag.saved = rows.length;
      await env.HEALTH.put('health:lastIngest', JSON.stringify(diag));
      if (!rows.length) return answer({ error: `Forge: nothing usable arrived. ${ingestMessage(diag, 0, null)}`, diag }, 400);
      await env.HEALTH.put('health:v1', JSON.stringify(trimmed));
      const r = readiness(rowsFrom(trimmed, 400));
      return answer({ ok: true, saved: rows.length, diag, readiness: r, message: ingestMessage(diag, rows.length, r) });
    }
    if (url.pathname === '/readiness') {
      if (!env.HEALTH) return json({ error: 'HEALTH storage not bound on the relay' }, 500);
      const want = clampN(parseInt(url.searchParams.get('days'), 10) || 14, 1, 400);
      const rows = rowsFrom(await healthAll(env), 400);
      const lastIngest = JSON.parse((await env.HEALTH.get('health:lastIngest')) || 'null');
      return json({ readiness: readiness(rows), days: readinessSeries(rows).slice(-want), lastIngest });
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
          return json({ connected: !!t, athlete: t?.athlete || null, manual: 9, streams: 1 });   // 6 = /strava/manual takes runs; 7 = /strava/upload takes watch-run files; 8 = … as FIT (app-9); 9 = strength sessions with their sets (app-12); streams = /strava/streams (app-8)
        }
        if (url.pathname === '/strava/disconnect' && req.method === 'POST') {
          const tk = await stravaToken(env).catch(() => null);
          if (tk) await fetch('https://www.strava.com/oauth/deauthorize', { method: 'POST', headers: { Authorization: `Bearer ${tk}` } }).catch(() => {});
          await env.HEALTH.delete('strava:tokens');
          return json({ ok: true });
        }
        if (url.pathname === '/strava/activities') {
          const days = Math.min(120, +url.searchParams.get('days') || 42);
          return json(await stravaActivities(env, days, url.searchParams.get('rows') === '1', url.searchParams.get('other') === '1'));
        }
        // app-8: one run's power, heart rate and speed (for Forge's run-CP estimate; the phone does the maths).
        if (url.pathname === '/strava/streams') {
          const id = url.searchParams.get('id') || '';
          if (!/^\d{1,20}$/.test(id)) return json({ error: 'Bad id' }, 400);
          return json(await stravaStreams(env, id));
        }
        if (url.pathname === '/strava/upload' && req.method === 'POST') {
          const body = await req.json();
          return json(await stravaUpload(env, body));
        }
        if (url.pathname === '/strava/upload-status') return json(await stravaUploadStatus(env, url.searchParams.get('id')));
        if (url.pathname === '/strava/manual' && req.method === 'POST') {
          const body = await req.json();
          return json(await stravaManual(env, body));
        }
        return json({ error: 'Not found' }, 404);
      } catch (e) { return json({ error: String(e.message || e) }, 502); }
    }

    // ---- Forge sync: rides and settings shared between browsers (Bluefy ↔ Safari) ----
    if (url.pathname.startsWith('/forge/')) {
      if (!env.HEALTH) return json({ error: 'Storage not bound on the relay' }, 500);
      const KV = env.HEALTH;
      if (url.pathname === '/forge/settings') {
        const merges = +url.searchParams.get('sv') >= 2, NEWER = ['cyc', 'push', 'fb', 'tonalSeen', 'swim', 'todaySwap'];
        if (req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (!body || typeof body !== 'object') return json({ error: 'Bad settings' }, 400);
          // app-9: also the cycling levels / plan (`cyc`), the Push setting, feedback answers, swim level, Tonal classes
          // seen and today's swap — before, only the first seven were kept, so those never reached another device.
          const keep = ['ftp', 'cp', 'weight', 'location', 'autoPause', 'sounds', 'voice', 'cyc', 'push', 'fb', 'tonalSeen', 'swim', 'todaySwap'];
          const clean = Object.fromEntries(keep.filter((k) => k in body).map((k) => [k, body[k]]));
          // app-10: a Forge that merges item by item says sv=2. An older one sends and copies the document whole, so its
          // copy never replaces the race plan, levels or answers stored here (and below it isn't given them).
          if (!merges) {
            const cur = JSON.parse((await KV.get('forge:settings')) || '{}');
            for (const k of NEWER) { delete clean[k]; if (k in cur) clean[k] = cur[k]; }
          }
          if (JSON.stringify(clean).length > 2e6) return json({ error: 'Settings too large' }, 413);
          clean.updatedAt = Date.now(); clean.keeps = 9;
          await KV.put('forge:settings', JSON.stringify(clean));
          return json(clean);
        }
        const doc = JSON.parse((await KV.get('forge:settings')) || '{}');
        if (!merges) for (const k of NEWER) delete doc[k];
        return json({ ...doc, keeps: 9 });
      }
      // Gym + calendar: equipment profiles, preferences, the training calendar and every logged strength session (merged, so Safari and Bluefy can both write).
      if (url.pathname === '/forge/gym') {
        const cur = JSON.parse((await KV.get('forge:gym')) || 'null');
        if (req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (!body || typeof body !== 'object' || !Array.isArray(body.sessions)) return json({ error: 'Bad gym data' }, 400);
          const merged = mergeGym(cur, body);
          await KV.put('forge:gym', JSON.stringify(merged));
          return json(merged);
        }
        return json(cur || {});
      }
      if (url.pathname === '/forge/rides') return json(JSON.parse((await KV.get('forge:rides')) || '[]'));
      if (url.pathname === '/forge/ride' && req.method === 'POST') {
        const ride = await req.json().catch(() => null);
        if (!ride || !/^r\d+$/.test(ride.id || '')) return json({ error: 'Bad ride' }, 400);
        await KV.put(`forge:ride:${ride.id}`, JSON.stringify(ride));
        const list = JSON.parse((await KV.get('forge:rides')) || '[]').filter((h) => h.id !== ride.id);
        list.unshift({ id: ride.id, name: ride.name, sport: ride.sport, startedAt: ride.startedAt, ref: ride.ref, workoutId: ride.workoutId || null, wk: ride.wk || null, summary: { ...ride.summary, intervals: undefined } });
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

    if (url.pathname === '/tonal/status' && env.HEALTH) {
      const tok = JSON.parse((await env.HEALTH.get('tonal:token')) || 'null');
      const last = JSON.parse((await env.HEALTH.get('tonal:last')) || 'null');
      return json({ auth: JSON.parse((await env.HEALTH.get('tonal:authLog')) || 'null'), tokenExpires: tok ? new Date(tok.exp).toISOString() : null, hasRefresh: !!tok?.refresh_token,
        lastData: last ? { fetchedAt: last.fetchedAt, readinessAt: last.readinessAt, workouts: last.workouts?.length, partial: last.partial } : null });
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

    // Workouts built in Forge for the Tonal, with the rests in them (Korey: "I want you to build the workouts with rest").
    // GET /tonal/moves: Tonal's own list, what Forge matches its lifts to. POST /tonal/workout: see tonalWorkout.
    if (url.pathname === '/tonal/moves' || (url.pathname === '/tonal/workout' && req.method === 'POST')) {
      if (!env.TONAL_EMAIL || !env.TONAL_PASSWORD) return json({ error: 'Tonal login not set on the relay' }, 500);
      try {
        if (url.pathname === '/tonal/moves') return json({ moves: (await tonalMoves(env, ctx)).filter((m) => m.active !== false).map(moveLine) });
        const r = await tonalWorkout(env, ctx, await req.json().catch(() => ({})));
        return json(r, r.error ? r.status || 400 : 200);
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

// Tonal sign-in. workers.dev ignores the Cache API, so the token used to live only in memory — and every time
// Cloudflare started a fresh copy of the Worker (often, many times a day) the relay logged in with the password
// again. Tonal's login service throttles or blocks repeated password logins, which is what made the Tonal
// connection drop. Now: token kept in KV until it really expires, renewed with the refresh token, and the
// password is only used when there is no refresh token at all. One sign-in at a time.
let memTok = null;        // { id_token, exp }
let signingIn = null;
const jwtExp = (t) => { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch (e) { return Date.now() + 8 * 3600e3; } };

async function token(env, ctx, force = false) {
  const fresh = (t) => t && t.id_token && t.exp - 5 * 60e3 > Date.now();
  if (!force && fresh(memTok)) return memTok.id_token;
  const KV = env.HEALTH;
  if (!force && KV) { const t = JSON.parse((await KV.get('tonal:token')) || 'null'); if (fresh(t)) { memTok = t; return t.id_token; } }
  signingIn ||= signIn(env).finally(() => { signingIn = null; });
  return (await signingIn).id_token;
}

async function signIn(env) {
  const KV = env.HEALTH;
  const saved = KV ? JSON.parse((await KV.get('tonal:token')) || 'null') : null;
  const post = (body) => fetch(AUTH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: CLIENT_ID, ...body }) });
  let r = null, how = 'refresh';
  if (saved?.refresh_token) r = await post({ grant_type: 'refresh_token', refresh_token: saved.refresh_token });
  // Only fall back to the password when the refresh token is refused — not when Tonal is throttling (429).
  if (!r || (!r.ok && r.status !== 429)) {
    how = 'password';
    r = await post({ username: env.TONAL_EMAIL, password: env.TONAL_PASSWORD, grant_type: 'password', scope: 'openid offline_access' });
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    const why = r.status === 429 || /too many|blocked/i.test(e.error_description || '') ? 'Tonal is limiting sign-ins right now — Forge keeps your last data and retries later'
      : r.status === 403 || r.status === 401 ? 'Tonal rejected the login — check TONAL_EMAIL / TONAL_PASSWORD in Cloudflare' : `Tonal sign-in failed (${r.status})`;
    if (KV) ctx_put(KV, 'tonal:authLog', { at: new Date().toISOString(), ok: false, how, status: r.status, error: e.error || null, description: (e.error_description || '').slice(0, 160) });
    // (Marked: nothing that asks Tonal several times in a row may go on signing in.)
    throw Object.assign(new Error(why), { status: r.status === 429 || /limiting/.test(why) ? 429 : 401, auth: true });
  }
  const t = await r.json();
  const tok = { id_token: t.id_token, exp: jwtExp(t.id_token), refresh_token: t.refresh_token || saved?.refresh_token || null, at: new Date().toISOString(), how };
  memTok = tok;
  if (KV) { await KV.put('tonal:token', JSON.stringify(tok)); ctx_put(KV, 'tonal:authLog', { at: tok.at, ok: true, how, exp: new Date(tok.exp).toISOString(), hasRefresh: !!tok.refresh_token }); }
  return tok;
}
const ctx_put = (KV, k, v) => KV.put(k, JSON.stringify(v)).catch(() => {});

async function api(env, ctx, path, headers = {}, send = null) {
  const opts = (tk) => ({ ...(send ? { method: send.method, body: JSON.stringify(send.body) } : {}), headers: { Authorization: `Bearer ${tk}`, ...(send ? { 'Content-Type': 'application/json' } : {}), ...headers } });
  let r = await fetch(API + path, opts(await token(env, ctx)));
  if (r.status === 401) r = await fetch(API + path, opts(await token(env, ctx, true)));
  if (!r.ok) {
    const why = send ? (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200) : '';
    throw Object.assign(new Error(`Tonal ${send ? 'workout' : path.split('/').slice(-1)[0]} failed (${r.status})${why ? `: ${why}` : ''}`), { status: r.status });
  }
  return send ? r.json().catch(() => ({})) : r.json();
}

const soft = (p) => p.then((v) => v, () => null);

let moveCache = null, moveCacheAt = 0;
async function movementCatalog(env, ctx) {
  if (moveCache && Date.now() - moveCacheAt < 24 * 3600e3) return moveCache;
  const all = await soft(api(env, ctx, '/movements'));
  if (Array.isArray(all)) { moveCache = Object.fromEntries(all.map((m) => [m.id, m.muscleGroups || []])); moveCacheAt = Date.now(); }
  return moveCache || {};
}

// ---------------- a workout for the Tonal, with rests ----------------
// Tonal has no public way in: these are the calls its own app makes for a custom workout (as open-source tools write them:
// pytonal-unofficial, ts-tonal-client). One row per set. A rest is a row too, with Tonal's own "Rest" move and seconds, so in a
// block with one lift it comes after every set, as when Rest is added inside a block in Tonal's app.
let listCache = null, listAt = 0;
async function tonalMoves(env, ctx) {
  if (listCache && Date.now() - listAt < 6 * 3600e3) return listCache;
  const all = await api(env, ctx, '/movements');
  if (!Array.isArray(all) || !all.length) throw new Error('Tonal sent no list of moves');
  listCache = all; listAt = Date.now();
  return all;
}
const moveLine = (m) => ({ id: m.id, name: m.name, family: m.family || '', groups: m.muscleGroups || [], reps: m.countReps !== false, alt: !!m.isAlternating, on: m.onMachine !== false, generic: !!m.isGeneric, acc: String(m.onMachineInfo?.accessory || '') });      // (app-18: acc = what goes on the arms for it: Handles, StraightBar, Rope, AnkleStraps, PilatesLoops)
const REST = (m) => /^rest$/i.test(m.name || '') || /^rest$/i.test(m.family || '');
function tonalRows(blocks, moves, rest, { level = true, warmRest = true } = {}) {
  const by = new Map(moves.map((m) => [m.id, m])), rows = [];
  const base = { burnout: false, spotter: false, eccentric: false, chains: false, flex: false, warmUp: false, dropSet: false, weightPercentage: 100, description: '' };
  blocks.forEach((b, bi) => {
    const m = by.get(b.id), warm = b.warm ? 1 : 0, rounds = b.sets + warm, last = bi === blocks.length - 1, rests = b.rest > 0 && rest ? rounds - (last ? 1 : 0) : 0, skip = warm && !warmRest ? 1 : 0;
    for (let r = 1; r <= rounds; r++) {
      const w = warm && r === 1, timed = m.countReps === false;
      rows.push({ movementId: b.id, ...base, blockStart: r === 1, blockNumber: bi + 1, setGroup: 1, round: r, repetition: r, repetitionTotal: rounds, warmUp: !!w, weightPercentage: w ? 60 : 100,
        ...(timed ? { prescribedDuration: b.secs || 30, prescribedResistanceLevel: 5 } : b.secs ? { prescribedDuration: b.secs } : { prescribedReps: w ? b.warm.reps || b.reps : b.reps }) });
      if (r <= rests && r > skip) rows.push({ movementId: rest.id, ...base, blockStart: false, blockNumber: bi + 1, setGroup: 2, round: r, repetition: r - skip, repetitionTotal: rests - skip,
        prescribedDuration: w ? Math.min(b.rest, b.warm.rest || 60) : b.rest, ...(level ? { prescribedResistanceLevel: 5 } : {}) });
    }
  });
  return rows;
}
// { title, blocks: [{ id, sets, reps | secs, rest, warm? }], id? } → saved in his Tonal account's custom workouts; id = one Forge
// put there before, changed in place. Tonal is asked first how long it takes (nothing saved), which also shows whether it takes
// the rests; afterwards the workout is read back and its rests are counted.
async function tonalWorkout(env, ctx, q) {
  const n = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi, title = String(q.title || '').trim().slice(0, 60), bs = Array.isArray(q.blocks) ? q.blocks : [];
  if (!/^Forge /.test(title) || !bs.length || bs.length > 14) return { error: 'Not a workout from Forge' };
  const moves = await tonalMoves(env, ctx), by = new Map(moves.map((m) => [m.id, m])), rest = moves.find((m) => /^rest$/i.test(m.name || '')) || moves.find(REST);
  for (const b of bs) {
    if (!by.has(b.id) || by.get(b.id).active === false) return { error: 'One of the moves isn’t on your Tonal any more. Swap it and send again.', code: 'move', move: b.id };
    if (!n(b.sets, 1, 10) || !(n(b.reps, 1, 60) || n(b.secs, 5, 300)) || !n(b.rest, 0, 300)) return { error: 'Sets, reps or rest are out of range' };
  }
  if (!rest) return { error: 'Tonal’s list has no Rest right now, so the rests can’t be put in.', code: 'norest', status: 502 };
  const send = (method, path, body) => api(env, ctx, path, {}, { method, body }), estimate = async (rows) => +(await send('POST', '/user-workouts/estimate', rows))?.duration || null;
  // Ways Tonal may want a rest: with the resistance level its other timed moves carry, or plain seconds; and in case a rest can't
  // stand in a round with a warm-up set, none after the warm-up. The first one it takes is used.
  const ways = [{}, { level: false }, { warmRest: false }, { level: false, warmRest: false }], refused = (e) => (e?.auth ? { error: e.status === 429 ? 'Tonal is limiting sign-ins right now. Nothing was saved. Try again in an hour.' : 'Tonal didn’t accept the sign-in, so nothing was saved. Check the Tonal email and password in Cloudflare.', code: 'auth', status: 502 } : { error: e?.status >= 500 || !e?.status ? 'Tonal isn’t answering right now. Nothing was saved. Try again in a few minutes.' : 'Tonal refused this workout. Nothing was saved.', code: e?.status >= 500 || !e?.status ? 'down' : 'refused', detail: String(e?.message || '').slice(0, 300), status: 502 });
  let rows = null, secs = null, why = null, way = 0;
  const next = async () => { for (rows = null; way < ways.length && !rows; way++) { const x = tonalRows(bs, moves, rest, ways[way]); try { secs = await estimate(x); rows = x; } catch (e) { why = e; if (e.status === 401 || e.status === 429) return; } } };
  await next();
  if (!rows) return refused(why);
  let asked = rows.filter((r) => r.movementId === rest.id); const dry = await soft(estimate(rows.filter((r) => r.movementId !== rest.id)));
  let restSum = asked.reduce((t, r) => t + r.prescribedDuration, 0);
  const counted = secs != null && dry != null ? secs - dry >= 0.5 * restSum : null;
  if (q.dry) return { ok: true, dry: true, secs, without: dry, rests: asked.length, counted };
  let id = null, name = title;
  // null: his list couldn't be read. Then nothing new is made (it could be there already).
  const mine = async () => { for (let k = 0; k < 2; k++) { const l = await soft(api(env, ctx, '/user-workouts', { 'pg-offset': '0', 'pg-limit': '100' })); if (Array.isArray(l)) return l; } return null; };
  const again = { error: 'Tonal isn’t answering right now. Send it again in a few minutes; it won’t be there twice.', code: 'down', status: 502 };
  // Into the one Forge sent before — by its id, or by its title (day and focus) when the answer to the first try got lost, so
  // sending again never makes a second one. (Tonal still answers for a workout he has deleted: only one on his list counts.)
  const list = await mine(); if (!list) return again;
  const young = (w) => !w.createdAt || Date.now() - Date.parse(w.createdAt) < 3 * 864e5, before = (q.id && list.find((w) => w.id === q.id)) || list.find((w) => w.title === title && young(w));
  const tries = async (call) => { for (;;) { try { return await call(); } catch (e) { why = e; if (!(e.status === 400 || e.status === 422) || way >= ways.length) throw e; await next(); if (!rows) throw e; asked = rows.filter((r) => r.movementId === rest.id); restSum = asked.reduce((t, r) => t + r.prescribedDuration, 0); } } };
  if (before) {
    let cur = null; try { cur = await api(env, ctx, `/user-workouts/${encodeURIComponent(before.id)}`); } catch (e) { if (e.auth) return refused(e); if (e.status !== 404 && e.status !== 410) return again; }
    if (cur && /^Forge /.test(cur.title || '')) {      // only ever one of Forge's own
      // (An earlier day's, not done, sent again for today: it gets today's name, unless another has it.)
      name = cur.title.startsWith(title) || list.some((w) => w.id !== before.id && w.title === title) ? cur.title : title;
      try { await tries(() => send('PUT', `/user-workouts/${encodeURIComponent(before.id)}`, { title: name, description: cur.description || '', coachId: cur.coachId || '00000000-0000-0000-0000-000000000000', level: cur.level || '', ...(cur.assetId ? { assetId: cur.assetId } : {}), sets: rows, createdSource: 'WorkoutBuilder' })); } catch (e) { if (e.auth) return refused(e); return { ...refused(e), error: e.status >= 500 || !e.status ? 'Tonal isn’t answering right now. Send it again in a few minutes.' : 'Tonal refused the change. What you sent before is still there.' }; }
      id = before.id;
    }
  }
  if (!id) {
    // Tonal wants every title once (last year's may still be there).
    const have = new Set(list.map((w) => w.title)); for (let k = 2; have.has(name); k++) name = `${title} (${k})`;
    try { id = (await tries(() => send('POST', '/user-workouts', { title: name, sets: rows, createdSource: 'WorkoutBuilder' }))).id || null; } catch (e) {
      // No clear answer: looked up before it's called a failure.
      if (e.status && e.status < 500) return refused(e);
    }
    id ||= (await mine() || []).find((w) => w.title === name)?.id || null;
    if (!id) return { error: 'Tonal gave no answer. Send it again in a few minutes; it won’t be there twice.', code: 'unknown', status: 502 };
  }
  const saved = await soft(api(env, ctx, `/user-workouts/${encodeURIComponent(id)}`)), sets = Array.isArray(saved?.sets) ? saved.sets : null;
  const got = sets && sets.filter((s) => s.movementId === rest.id), sum = (l) => l.reduce((t, s) => t + (+s.prescribedDuration || 0), 0);
  return { ok: true, id, title: name, secs: +saved?.duration || secs, rests: asked.length, sets: rows.length - asked.length, kept: got ? got.length === asked.length && sum(got) === restSum : null, counted };
}

async function tonalSummary(env, ctx, last) {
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
  // Both workout lists failed this time: keep the last good list rather than reporting no workouts.
  const workoutsFailed = !Array.isArray(summaries) && !Array.isArray(acts);
  if (workoutsFailed && last?.workouts) workouts = last.workouts;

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

  // Muscle readiness is what drives fatigue: if Tonal didn't send it this time, keep the last reading and say how old it is.
  const now = new Date().toISOString();
  const gotReady = readiness && typeof readiness === 'object' && Object.keys(readiness).length > 0;
  return {
    fetchedAt: now, firstName: me.firstName || null, workouts, strength: strength || last?.strength || null,
    readiness: gotReady ? readiness : last?.readiness || null,
    readinessAt: gotReady ? now : last?.readinessAt || last?.fetchedAt || null,
    partial: [!gotReady && 'muscle readiness', workoutsFailed && 'workouts'].filter(Boolean),
  };
}

// ---------------- Apple Health readiness ----------------
// Two ways in:
//  1. The "Forge Health" iPhone Shortcut sends raw samples for the last ~60 days as parallel lists:
//     hrv + hrvAt, rhr + rhrAt, resp + respAt, spo2 + spo2At, temp + tempAt, vo2 + vo2At,
//     and sleepStart + sleepEnd + sleepStage (+ sleepSource). The relay turns them into one row per day.
//  2. The older single-day form { hrv, rhr, sleep, respiratory } still works.
// (Health Auto Export's REST format, { data: { metrics: [...] } }, is also understood.)
// Times are kept as the phone's local wall-clock time ("naive" ms: Date.UTC of the local parts).
const HOUR = 3600e3;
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
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

function sleepHours(v) {
  const n = nums(v);
  if (!n.length) return null;
  let total = sum(n);
  // Guess the unit: seconds, minutes or hours.
  if (total > 1000) total /= 3600; else if (total > 24) total /= 60;
  return total > 0 && total < 20 ? +total.toFixed(2) : null;
}

// Plausible ranges; anything outside is a unit mix-up or junk and is dropped.
const LIMITS = { hrv: [5, 300], rhr: [25, 130], resp: [5, 40], spo2: [70, 100], temp: [30, 42], vo2: [10, 95] };
function fixUnit(k, x) {
  if (!Number.isFinite(x)) return null;
  if (k === 'spo2' && x > 0 && x <= 1) x *= 100;                 // 0.97 → 97 %
  if (k === 'temp' && x > 80 && x < 110) x = (x - 32) / 1.8;      // °F → °C
  const [a, b] = LIMITS[k];
  return x >= a && x <= b ? x : null;
}

// Legacy single-day form.
function normalizeHealth(d) {
  if (!d || typeof d !== 'object') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : chicagoDate();
  const m = (k, v) => mean(nums(v).map((x) => fixUnit(k, x)).filter((x) => x != null));
  const hrv = m('hrv', d.hrv), rhr = m('rhr', d.rhr), resp = m('resp', d.respiratory ?? d.resp);
  const spo2 = m('spo2', d.spo2), temp = m('temp', d.temp), vo2 = m('vo2', d.vo2);
  const sleep = sleepHours(d.sleepHours ?? d.sleep);
  if (hrv == null && rhr == null && sleep == null && resp == null) return null;
  return { date, hrv: r1(hrv), rhr: rhr != null ? Math.round(rhr) : null, sleep, resp: r1(resp), spo2: r1(spo2), temp: r2(temp), vo2: r1(vo2) };
}

// ---- parsing lists from the Shortcut ----
// One item per line (Shortcuts joins a list with newlines). Arrays are accepted too. Positions are kept so
// values and dates from the same samples stay paired.
function items(v) {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flatMap((x) => (Array.isArray(x) ? items(x) : [x]));
  const s = String(v);
  if (!s.trim()) return [];
  return s.split(/\r?\n/).map((x) => x.trim()).filter((x) => x !== '');
}
const numOf = (x) => (typeof x === 'number' ? x : parseFloat(String(x).replace(/[−]/g, '-').replace(/[^\d.\-]/g, '')));

const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// Returns the local wall-clock time as naive ms, or null. Handles ISO 8601, "Dec 15, 2026 at 10:42 PM",
// "15 Dec 2026 at 22:42", "12/15/26, 10:42 PM" and "Today/Yesterday at 6:10 AM".
function parseWhen(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).replace(/[   ]/g, ' ').trim();
  let y, mo, d, rest, m;
  if ((m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/))) {
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }
  if ((m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/)) && MON[m[1].slice(0, 3).toLowerCase()] != null) {
    mo = MON[m[1].slice(0, 3).toLowerCase()]; d = +m[2]; y = +m[3];
  } else if ((m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/)) && MON[m[2].slice(0, 3).toLowerCase()] != null) {
    d = +m[1]; mo = MON[m[2].slice(0, 3).toLowerCase()]; y = +m[3];
  } else if ((m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) {
    mo = +m[1] - 1; d = +m[2]; y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  } else if ((m = s.match(/\b(today|yesterday)\b/i))) {
    const t = Date.parse(chicagoDate()) - (/yesterday/i.test(m[1]) ? 864e5 : 0);
    const dt = new Date(t); y = dt.getUTCFullYear(); mo = dt.getUTCMonth(); d = dt.getUTCDate();
  } else return null;
  rest = s.slice(m.index + m[0].length);
  let h = 0, mi = 0, se = 0;
  const t = rest.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?\s?[Mm]\.?)?/);
  if (t) {
    h = +t[1]; mi = +t[2]; se = +(t[3] || 0);
    if (t[4]) h = (h % 12) + (/p/i.test(t[4]) ? 12 : 0);
  }
  if (!(mo >= 0 && mo < 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100)) return null;
  return Date.UTC(y, mo, d, h, mi, se);
}
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
// Evening samples (after 6 pm) belong to the night that ends the next morning.
const nightKey = (ms) => dayKey(ms + 6 * HOUR);

function stageOf(v) {
  if (v == null || v === '') return 'asleep';
  const s = String(v).trim();
  if (/^\d$/.test(s)) return ['inbed', 'asleep', 'awake', 'core', 'deep', 'rem'][+s] || 'asleep';
  if (/deep/i.test(s)) return 'deep';
  if (/\brem\b/i.test(s)) return 'rem';
  if (/core|light/i.test(s)) return 'core';
  if (/awake|wake/i.test(s)) return 'awake';
  if (/in\s*bed/i.test(s)) return 'inbed';
  return 'asleep';
}
const ASLEEP = new Set(['asleep', 'core', 'deep', 'rem']);

function unionMs(iv) {
  const a = iv.filter(([s, e]) => e > s).sort((x, y) => x[0] - y[0]);
  let total = 0, cs = null, ce = null;
  for (const [s, e] of a) {
    if (cs == null || s > ce) { if (cs != null) total += ce - cs; cs = s; ce = e; } else ce = Math.max(ce, e);
  }
  if (cs != null) total += ce - cs;
  return total;
}

// Sleep segments → one main sleep per night (the biggest cluster; gaps over 2 h split clusters). The day's other sleep of
// 20 min or more — a nap, or the second half of a split day sleep on nights — is kept as `nap` hours.
function sleepNights(segs) {
  // One sleep stays in one piece: everything with gaps of 2 h or less goes to the day of its middle (6 pm to 6 pm). By
  // each segment's own end, a day sleep that ran past 6 pm was cut in two, or counted on top of the next night's.
  const byNight = {}, runs = [];
  for (const g of [...segs].sort((a, b) => a.s - b.s)) {
    const r = runs[runs.length - 1];
    if (r && g.s - r.end <= 2 * HOUR) { r.items.push(g); r.end = Math.max(r.end, g.e); } else runs.push({ items: [g], start: g.s, end: g.e });
  }
  for (const r of runs) for (const g of r.items) (byNight[nightKey(r.end - r.start <= 16 * HOUR ? (r.start + r.end) / 2 : g.e)] ||= []).push(g);
  const out = {};
  for (const [night, all0] of Object.entries(byNight)) {
    // Watch + phone + sleep apps all write sleep: use the single source with the most staged sleep.
    let all = all0;
    const srcs = [...new Set(all0.map((g) => g.src || ''))];
    if (srcs.length > 1) {
      const score = (src) => {
        const g = all0.filter((x) => (x.src || '') === src);
        return unionMs(g.filter((x) => ['core', 'deep', 'rem'].includes(x.stage)).map((x) => [x.s, x.e])) * 10
          + unionMs(g.filter((x) => ASLEEP.has(x.stage)).map((x) => [x.s, x.e]));
      };
      const best = srcs.reduce((a, b) => (score(b) > score(a) ? b : a));
      all = all0.filter((x) => (x.src || '') === best);
    }
    let main = all.filter((g) => ASLEEP.has(g.stage));
    const fromBed = !main.length;
    if (fromBed) main = all.filter((g) => g.stage === 'inbed');
    if (!main.length) continue;
    main.sort((a, b) => a.s - b.s);
    const clusters = [];
    for (const g of main) {
      const c = clusters[clusters.length - 1];
      if (c && g.s - c.end <= 2 * HOUR) { c.items.push(g); c.end = Math.max(c.end, g.e); } else clusters.push({ items: [g], start: g.s, end: g.e });
    }
    const size = (c) => unionMs(c.items.map((g) => [g.s, g.e]));
    const best = clusters.reduce((a, b) => (size(b) > size(a) ? b : a));
    const ws = best.start, we = best.end;
    const inWin = (st) => all.filter((g) => g.stage === st && g.e > ws && g.s < we).map((g) => [Math.max(g.s, ws), Math.min(g.e, we)]);
    const total = size(best) / HOUR;
    if (total < 0.5 || total > 18) continue;
    const staged = ['core', 'deep', 'rem'].some((st) => inWin(st).length);
    const mid = Date.UTC(+night.slice(0, 4), +night.slice(5, 7) - 1, +night.slice(8, 10));
    out[night] = {
      sleep: r2(total), nap: fromBed ? 0 : r2(Math.min(4, clusters.filter((c) => c !== best && size(c) >= HOUR / 3).reduce((t, c) => t + size(c), 0) / HOUR)),
      deep: staged ? r2(unionMs(inWin('deep')) / HOUR) : null,
      core: staged ? r2(unionMs(inWin('core')) / HOUR) : null,
      rem: staged ? r2(unionMs(inWin('rem')) / HOUR) : null,
      awake: staged || inWin('awake').length ? r2(unionMs(inWin('awake')) / HOUR) : null,
      bed: Math.round((ws - mid) / 60e3), wake: Math.round((we - mid) / 60e3), // minutes from midnight of the wake-up day
      sleepFromBed: fromBed || undefined,
      win: [ws, we],
    };
  }
  return out;
}

// Health Auto Export (REST automation) → the same lists the Shortcut sends.
function fromAutoExport(metrics) {
  const MAP = { heart_rate_variability: 'hrv', resting_heart_rate: 'rhr', respiratory_rate: 'resp', blood_oxygen_saturation: 'spo2', apple_sleeping_wrist_temperature: 'temp', vo2_max: 'vo2' };
  const b = {};
  for (const m of metrics || []) {
    const k = MAP[m.name];
    if (k) { b[k] = (m.data || []).map((x) => x.qty ?? x.Avg ?? x.avg); b[k + 'At'] = (m.data || []).map((x) => x.date); continue; }
    if (m.name === 'sleep_analysis') {
      b.sleepStart = []; b.sleepEnd = []; b.sleepStage = []; b.sleepSource = [];
      for (const x of m.data || []) {
        if (x.startDate && x.endDate) { b.sleepStart.push(x.startDate); b.sleepEnd.push(x.endDate); b.sleepStage.push(x.value ?? 'asleep'); b.sleepSource.push(x.source || ''); }
        else if (x.sleepStart && x.sleepEnd) b.nights = [...(b.nights || []), x]; // already summarised per night
      }
    }
  }
  return b;
}

// Body from the Shortcut → { rows: one per day, diag }.
function parseHealthPayload(body) {
  const diag = { format: 'single day', fields: {} };
  if (Array.isArray(body?.days)) { const rows = body.days.map(normalizeHealth).filter(Boolean); return { rows, diag }; }
  let b = body || {};
  if (b.data?.metrics) { b = fromAutoExport(b.data.metrics); diag.format = 'Health Auto Export'; }
  const KEYS = ['hrv', 'rhr', 'resp', 'spo2', 'temp', 'vo2'];
  const sampleMode = KEYS.some((k) => b[k + 'At'] != null) || b.sleepStart != null || b.nights;
  if (!sampleMode) { const row = normalizeHealth(b); return { rows: row ? [row] : [], diag }; }
  if (diag.format === 'single day') diag.format = 'samples';

  const ser = {};
  let minT = Infinity, maxT = -Infinity;
  for (const k of KEYS) {
    const vs = items(b[k]), ts = items(b[k + 'At']);
    if (!vs.length && !ts.length) continue;
    const pts = [];
    for (let i = 0; i < Math.min(vs.length, ts.length); i++) {
      const t = parseWhen(ts[i]), v = fixUnit(k, numOf(vs[i]));
      if (t != null && v != null) { pts.push([t, v]); minT = Math.min(minT, t); maxT = Math.max(maxT, t); }
    }
    ser[k] = pts;
    diag.fields[k] = { values: vs.length, dates: ts.length, used: pts.length, eg: [String(vs[0] ?? '').slice(0, 30), String(ts[0] ?? '').slice(0, 40)] };
  }
  const ss = items(b.sleepStart), se = items(b.sleepEnd), sv = items(b.sleepStage), sr = items(b.sleepSource);
  const segs = [];
  for (let i = 0; i < Math.min(ss.length, se.length); i++) {
    const s = parseWhen(ss[i]), e = parseWhen(se[i]);
    if (s == null || e == null || e <= s || e - s > 16 * HOUR) continue;
    segs.push({ s, e, stage: stageOf(sv[i]), src: sr.length === ss.length ? sr[i] : '' });
    minT = Math.min(minT, s); maxT = Math.max(maxT, e);
  }
  if (ss.length || se.length) diag.fields.sleep = { values: ss.length, dates: se.length, stages: sv.length, used: segs.length, eg: [String(sv[0] ?? '').slice(0, 30), String(ss[0] ?? '').slice(0, 40)] };
  const nights = sleepNights(segs);
  for (const x of b.nights || []) { // Health Auto Export nightly summary
    const e = parseWhen(x.sleepEnd), s = parseWhen(x.sleepStart);
    if (e == null || s == null) continue;
    const k = nightKey(e), mid = Date.parse(k);
    const h = (v) => (Number.isFinite(+v) ? r2(+v) : null);
    nights[k] = { sleep: h(x.totalSleep ?? x.asleep), deep: h(x.deep), core: h(x.core), rem: h(x.rem), awake: h(x.awake), bed: Math.round((s - mid) / 60e3), wake: Math.round((e - mid) / 60e3), win: [s, e] };
    minT = Math.min(minT, s); maxT = Math.max(maxT, e);
  }

  const days = {};
  const row = (k) => (days[k] ||= { date: k });
  for (const [k, n] of Object.entries(nights)) { const { win, ...rest } = n; Object.assign(row(k), rest); }
  // Overnight values (HRV, breathing, oxygen, wrist temp) use samples taken during that night's sleep when there are any.
  const overnight = (pts, key) => {
    const g = {};
    for (const [t, v] of pts) (g[key(t)] ||= []).push([t, v]);
    const res = {};
    for (const [k, list] of Object.entries(g)) {
      const w = nights[k]?.win;
      const during = w ? list.filter(([t]) => t >= w[0] - 0.5 * HOUR && t <= w[1] + 0.5 * HOUR) : [];
      res[k] = { v: mean((during.length ? during : list).map((p) => p[1])), sleep: during.length > 0 };
    }
    return res;
  };
  const put = (k, res, round, flag) => { for (const [d, x] of Object.entries(res)) { row(d)[k] = round(x.v); if (flag) row(d)[flag] = x.sleep || undefined; } };
  if (ser.hrv) put('hrv', overnight(ser.hrv, nightKey), r1, 'hrvAsleep');
  if (ser.resp) put('resp', overnight(ser.resp, nightKey), r1);
  if (ser.spo2) put('spo2', overnight(ser.spo2, nightKey), r1);
  if (ser.temp) put('temp', overnight(ser.temp, nightKey), r2);
  const daily = (pts) => { const g = {}; for (const [t, v] of pts) (g[dayKey(t)] ||= []).push(v); return Object.fromEntries(Object.entries(g).map(([k, a]) => [k, { v: mean(a) }])); };
  if (ser.rhr) put('rhr', daily(ser.rhr), (x) => Math.round(x));
  if (ser.vo2) put('vo2', daily(ser.vo2), r1);

  let rows = Object.values(days).sort((a, b) => (a.date < b.date ? -1 : 1));
  // The oldest day in the window is usually cut off part-way — don't let it overwrite a complete day.
  if (rows.length > 3 && Number.isFinite(minT)) rows = rows.filter((r) => r.date !== dayKey(minT) && r.date !== nightKey(minT));
  diag.days = rows.length;
  diag.range = rows.length ? [rows[0].date, rows[rows.length - 1].date] : null;
  return { rows, diag };
}

function rowsFrom(all, days) {
  return Object.keys(all).sort().slice(-days).map((k) => ({ date: k, ...all[k] }));
}
async function healthAll(env) { return JSON.parse((await env.HEALTH.get('health:v1')) || '{}'); }

const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) || 0; };
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
const vals = (rows, k) => rows.map((r) => r[k]).filter((x) => x != null);

// Readiness for rows[i], judged against the 30 days before it.
function scoreDay(rows, i, withReasons) {
  const t = rows[i];
  const base = rows.slice(Math.max(0, i - 30), i);
  const hrvB = vals(base, 'hrv'), rhrB = vals(base, 'rhr'), respB = vals(base, 'resp'), tempB = vals(base, 'temp');
  const parts = [], reasons = [], flags = [];
  let cap = null;
  if (t.hrv != null && hrvB.length >= 5) {
    const l = hrvB.map(Math.log); const z = clampN((Math.log(t.hrv) - mean(l)) / Math.max(sd(l), 0.08), -2.5, 2.5);
    const usual = Math.round(Math.exp(mean(l)));
    parts.push([0.45, z]); reasons.push(`HRV ${Math.round(t.hrv)} ms vs your usual ${usual} (${t.hrv >= usual ? '+' : ''}${Math.round((t.hrv / usual - 1) * 100)}%)`);
  }
  if (t.rhr != null && rhrB.length >= 5) {
    const m = mean(rhrB); const z = clampN(-(t.rhr - m) / Math.max(sd(rhrB), 1.5), -2.5, 2.5);
    const dlt = t.rhr - Math.round(m);
    parts.push([0.3, z]); reasons.push(`Resting HR ${t.rhr} vs your usual ${Math.round(m)} (${dlt >= 0 ? '+' : ''}${dlt})`);
    if (t.rhr - m >= 5) flags.push('resting HR up');
  }
  if (t.sleep != null) {
    // Sleep: last night (naps and split sleep included) two thirds, the 7-day average one third — short nights add up,
    // and one good night doesn't clear them. Measured against 7.5 h, with no floor until about 3.5 h.
    const nap = t.nap || 0, h = t.sleep + nap;
    const wk = rows.slice(Math.max(0, i - 6), i + 1).filter((r) => r.sleep != null).map((r) => r.sleep + (r.nap || 0));
    const avg = wk.length >= 4 ? mean(wk) : null, off = (x, lo) => clampN(x - 7.5, lo, 1.5);
    parts.push([0.25, avg == null ? off(h, -4) : 0.65 * off(h, -4) + 0.35 * off(avg, -3)]);
    reasons.push(`Sleep ${t.sleep.toFixed(1)} h${nap >= 0.3 ? ` + ${nap.toFixed(1)} h nap` : ''}${avg != null ? ` (7-day average ${avg.toFixed(1)} h)` : ''}`);
    // A very short night caps the score: a good HRV can't make up for it (endurance and intervals drop about 6% on
    // average after 6 h or less). The cap slides — 54 up to 4 h, 74 at 5.5 h, gone by 7 h — so a few minutes or a short
    // nap never swings the day. Amber still trains as planned, red gets a version he can finish.
    const night = h < 5.5 ? 54 + (20 * Math.max(0, h - 4)) / 1.5 : 74 + (26 * (h - 5.5)) / 1.5, week = avg == null ? 100 : avg < 5.5 ? 74 : 74 + 26 * (avg - 5.5);
    const what = avg == null || night <= week ? `Only ${h.toFixed(1)} h of sleep` : `Averaging ${avg.toFixed(1)} h of sleep this week`, at = Math.round(Math.min(night, week));
    cap = [at, `${what} — ${at < 55 ? 'hard sessions drop to a version you can finish' : at < 75 ? `train as planned, but no extra push ${night <= week ? 'today' : 'until you catch up'}` : 'that holds the score down a little'}`];
  }
  if (!parts.length) return { date: t.date, score: null, status: 'building', label: `Building your baseline (${hrvB.length}/5 days of HRV)`, reasons };
  const w = parts.reduce((a, [wt]) => a + wt, 0);
  const z = parts.reduce((a, [wt, zz]) => a + wt * zz, 0) / w;
  let score = 70 + 15 * z;
  // Breathing rate climbing above normal is an early sign of illness or overreaching — it only ever lowers the score.
  if (t.resp != null && respB.length >= 5) {
    const m = mean(respB), dev = t.resp - m, zz = dev / Math.max(sd(respB), 0.4);
    if (zz > 1) { score -= Math.min(12, (zz - 1) * 6); reasons.push(`Breathing rate ${t.resp} vs your usual ${m.toFixed(1)} — elevated`); }
    if (dev >= 1) flags.push('breathing rate up');
  }
  let tempDev = null;
  if (t.temp != null && tempB.length >= 5) {
    tempDev = t.temp - mean(tempB);
    if (Math.abs(tempDev) >= 0.3) reasons.push(`Wrist temperature ${tempDev > 0 ? '+' : ''}${(tempDev * 1.8).toFixed(1)} °F vs your usual`);
    if (tempDev >= 0.5) flags.push('wrist temperature up');
  }
  // HRV trend: the last 7 days against the 30 before.
  const wkH = vals(rows.slice(Math.max(0, i - 6), i + 1), 'hrv');
  if (wkH.length >= 4 && hrvB.length >= 14) {
    const pct = Math.round((Math.exp(mean(wkH.map(Math.log)) - mean(hrvB.map(Math.log))) - 1) * 100);
    if (Math.abs(pct) >= 5) reasons.push(pct < 0 ? `HRV trend down ${-pct}% this week — fatigue may be building` : `HRV trend up ${pct}% this week — you’re absorbing training well`);
  }
  score = Math.round(clampN(score, 0, 100));
  if (cap && score > cap[0]) { score = cap[0]; reasons.unshift(cap[1]); }
  let status = score >= 75 ? 'green' : score >= 55 ? 'amber' : 'red';
  let label = { green: 'Primed — a good day for hard intervals', amber: 'Normal — train as planned', red: 'Run down — keep it easy or rest' }[status];
  const ill = flags.length >= 2;
  if (ill) { score = Math.min(score, 45); status = 'red'; label = 'Possible illness or heavy strain — rest or keep it very easy'; reasons.unshift(`Warning signs: ${flags.join(', ')}`); }
  const out = { date: t.date, score, status, label, tempDev: tempDev != null ? r2(tempDev) : null, ill: ill || undefined };
  if (withReasons) Object.assign(out, { reasons, baselineDays: hrvB.length });
  return out;
}

function readiness(rows) {
  if (!rows.length) return null;
  const today = rows[rows.length - 1];
  const ageDays = (Date.parse(chicagoDate()) - Date.parse(today.date)) / 864e5;
  return { ...scoreDay(rows, rows.length - 1, true), today, stale: ageDays > 1 };
}
// Every day with its own score, for the trend charts.
function readinessSeries(rows) {
  return rows.map((r, i) => { const s = scoreDay(rows, i, false); return { ...r, score: s.score, status: s.status, tempDev: s.tempDev, ill: s.ill }; });
}

const HEALTH_NAMES = { hrv: 'HRV', rhr: 'Resting HR', sleep: 'Sleep', resp: 'Breathing', spo2: 'Blood oxygen', temp: 'Wrist temp', vo2: 'VO2 max' };
function ingestMessage(diag, saved, r) {
  const parts = [];
  const bad = [];
  for (const [k, f] of Object.entries(diag.fields || {})) {
    parts.push(`${HEALTH_NAMES[k] || k} ${f.used}`);
    if ((f.values || f.dates) && !f.used) bad.push(`${HEALTH_NAMES[k] || k}: ${f.values} values, ${f.dates} dates, none readable`);
    else if (f.values !== f.dates && k !== 'sleep') bad.push(`${HEALTH_NAMES[k] || k}: ${f.values} values but ${f.dates} dates`);
  }
  let msg = `Forge saved ${saved} day${saved === 1 ? '' : 's'}${diag.range ? ` (${diag.range[0].slice(5)} to ${diag.range[1].slice(5)})` : ''}.`;
  if (parts.length) msg += ` Readings: ${parts.join(' · ')}.`;
  if (r?.score != null) msg += ` Readiness ${r.score} — ${r.label}.`;
  else if (r) msg += ` ${r.label}.`;
  if (bad.length) msg += ` Check: ${bad.join('; ')}.`;
  return msg;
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

const SPORT = { Ride: 'bike', VirtualRide: 'bike', EBikeRide: null, GravelRide: 'bike', MountainBikeRide: 'bike', Run: 'run', VirtualRun: 'run', TrailRun: 'run', Swim: 'swim', Rowing: 'row', VirtualRow: 'row' };
const OTHER = { Walk: 'walk', Hike: 'walk', Snowshoe: 'walk', WeightTraining: 'strength', Crossfit: 'strength', Pilates: 'strength', Yoga: 'strength', RockClimbing: 'strength', ...Object.fromEntries(['Elliptical', 'StairStepper', 'HighIntensityIntervalTraining', 'Rowing', 'VirtualRow', 'NordicSki', 'RollerSki', 'Soccer', 'Tennis', 'Pickleball', 'Racquetball', 'Squash', 'Badminton', 'Basketball', 'InlineSkate', 'IceSkate', 'Kayaking', 'Canoeing', 'Handcycle', 'Wheelchair'].map((k) => [k, 'cardio'])) };

async function stravaStreams(env, id) {
  const tk = await stravaToken(env);
  const r = await fetch(`${STRAVA_API}/activities/${id}/streams?keys=time,watts,heartrate,velocity_smooth&key_by_type=true`, { headers: { Authorization: `Bearer ${tk}` } });
  if (r.status === 404) return { id, none: true };
  if (!r.ok) throw new Error(`Strava streams failed (${r.status})`);
  const j = await r.json();
  return { id, time: j.time?.data || [], watts: j.watts?.data || [], hr: j.heartrate?.data || [], v: j.velocity_smooth?.data || [] };
}

// rows: only for an app that knows them (an older one counted a row as a ride).
async function stravaActivities(env, days, rows = false, more = false) {
  const tk = await stravaToken(env);
  const after = Math.floor(Date.now() / 1000 - days * 86400);
  const s = JSON.parse((await env.HEALTH.get('forge:settings')) || '{}');
  const ftp = s.ftp || 190, cp = s.cp || 212;
  const out = [], other = [];
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(`${STRAVA_API}/athlete/activities?after=${after}&per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${tk}` } });
    if (!r.ok) throw new Error(`Strava activities failed (${r.status})`);
    const list = await r.json();
    for (const a of list) {
      const sport = SPORT[a.sport_type || a.type];
      // ('light': an e-bike, golf, a plain "Workout": cardio only when the heart rate says so.)
      // app-17: everything else (a walk, a strength class, yoga) in a list of its own, only when asked for, so nothing else can take it for a ride.
      if ((!sport || (sport === 'row' && !rows)) && more) { const type = a.sport_type || a.type; other.push({ id: `s${a.id}`, name: a.name, sport: OTHER[type] || 'light', type, startedAt: Date.parse(a.start_date), summary: { secs: a.moving_time || a.elapsed_time || 0, distance: Math.round(a.distance || 0), avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null } }); }
      if (!sport || (sport === 'row' && !rows)) continue;
      const secs = a.moving_time || 0;
      const watts = a.weighted_average_watts || a.average_watts || null;
      const ref = sport === 'run' ? cp : ftp;
      let tss = null, IF = null, how = null;
      if (watts && secs) { IF = watts / ref; tss = Math.round((secs * IF * IF) / 36); how = 'power'; }
      else if (a.suffer_score) { tss = Math.round(a.suffer_score); how = 'relative effort'; }
      out.push({
        id: `s${a.id}`, stravaId: a.id, source: 'strava', name: a.name, sport, startedAt: Date.parse(a.start_date),
        external: a.external_id || null, ref,
        summary: { secs, elapsed: a.elapsed_time || secs, tss: tss ?? 0, IF: IF ? +IF.toFixed(2) : null, np: a.weighted_average_watts ? Math.round(a.weighted_average_watts) : null,
          avgPower: a.average_watts ? Math.round(a.average_watts) : null, avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
          distance: Math.round(a.distance || 0), tssFrom: how, device: a.device_name || null, ...(a.suffer_score ? { effort: Math.round(a.suffer_score) } : {}) },
      });
    }
    if (list.length < 100) break;
  }
  return { athlete: (JSON.parse((await env.HEALTH.get('strava:tokens')) || '{}')).athlete || null, activities: out.sort((a, b) => b.startedAt - a.startedAt), ...(more ? { other } : {}) };
}

// app-9: `fit` (base64) instead of `tcx` — a watch run as a FIT file, which carries the local time (Strava files a
// run with no GPS in UTC otherwise) and the watch's calories.
// app-7: a watch run's file too — `trainer` false for an outdoor run (true / absent = indoor, as rides always were),
// and with sport/start/secs the same duplicate check as a manual activity (Stryd / Apple Health copy already there).
// Strava is moving its API to a new address in 2027 (date not settled in Dec 2026; the old one still works): change it here.
const STRAVA_API = 'https://www.strava.com/api/v3';
// app-12: the wolf picture (`photo`, base64 JPEG) goes up with the workout when Strava allows it. Its reply to an upload
// carries `photo_metadata` — where to PUT a picture — only for apps it has given photo rights; without it nothing is
// tried. → 'sent' | 'no' (not allowed) | 'failed'. Never touches the workout itself.
// base64 → bytes with a plain loop: Uint8Array.from with a callback takes ten times the CPU, and the free plan gives 10 ms.
function bytesOf(b64) { const s = atob(b64), n = s.length, b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = s.charCodeAt(i); return b; }
async function stravaPhoto(j, photo) {
  const slot = (Array.isArray(j.photo_metadata) ? j.photo_metadata : []).find((m) => m && m.method === 'PUT' && /^https:\/\//.test(m.uri || '') && m.header?.['Content-Type'] === 'image/jpeg');
  if (!slot) return 'no';
  try {
    if (typeof photo !== 'string' || photo.length > 3e6 || !/^[A-Za-z0-9+/=]+$/.test(photo)) return 'failed';
    const b = bytesOf(photo);
    if (b[0] !== 0xFF || b[1] !== 0xD8) return 'failed';
    return (await fetch(slot.uri, { method: 'PUT', headers: slot.header, body: b })).ok ? 'sent' : 'failed';
  } catch { return 'failed'; }
}
// An upload Strava is still reading isn't in the activity list yet, so nothing else could see it: remembered here for six
// hours by the workout's start, and a second send of the same one (another device, a plain copy) is told to wait for it.
const pendKey = (sport, start) => `strava:pend:${sport}:${Math.round(+start / 1000)}`;
// → still being read: { pending, uploadId }; done since: that activity; couldn't be read, or nothing remembered: null.
async function pendingOf(env, sport, start) {
  const id = sport && start ? await env.HEALTH.get(pendKey(sport, start)).catch(() => null) : null; if (!id) return null;
  const r = await stravaUploadStatus(env, id).catch(() => null);
  return !r ? { ok: false, pending: true, uploadId: +id } : r.pending ? r : r.activityId ? { ok: true, duplicate: true, activityId: r.activityId } : null;
}
// What became of an upload (app-12): the app asks this instead of sending the file again.
async function stravaUploadStatus(env, id) {
  if (!/^\d+$/.test(String(id || ''))) throw new Error('Bad upload id');
  const r = await fetch(`${STRAVA_API}/uploads/${id}`, { headers: { Authorization: `Bearer ${await stravaToken(env)}` } }), j = await r.json().catch(() => ({}));
  if (r.status === 404) return { ok: false, gone: true };
  if (!r.ok) throw new Error(j.message || `Strava said ${r.status}`);
  return uploadResult(j);
}
function uploadResult(j) {
  if (j.error) {
    const dup = /duplicate/i.test(j.error), of = /activit(?:y|ies)\D*(\d+)/i.exec(j.error);
    return { ok: dup, duplicate: dup, error: dup ? null : j.error, activityId: j.activity_id || (dup && of ? +of[1] : null) };
  }
  return j.activity_id ? { ok: true, activityId: j.activity_id, status: j.status } : { ok: false, pending: true, uploadId: j.id || null, status: j.status };
}
async function stravaUpload(env, { tcx, fit, name, externalId, description, trainer, sport, start, secs, tz, photo }) {
  let fitBytes = null;
  if (fit) {
    if (typeof fit !== 'string' || fit.length > 8e6 || !/^[A-Za-z0-9+/=]+$/.test(fit)) throw new Error('Bad FIT file');
    fitBytes = bytesOf(fit);
    if (fitBytes.length < 16 || String.fromCharCode(...fitBytes.subarray(8, 12)) !== '.FIT') throw new Error('Bad FIT file');
  }
  if (!tcx && !fitBytes) throw new Error('No ride file');
  const tk = await stravaToken(env);
  if (sport && start && secs) {
    const hit = await findTwin(tk, SAME_SPORT[sport] || [sport], start, secs, tz);
    if (hit) return { ok: true, duplicate: true, activityId: hit.id, own: /^forge-/.test(hit.external_id || '') };
    const wait = await pendingOf(env, sport, start); if (wait) return wait;
  }
  const fd = new FormData();
  if (fitBytes) { fd.append('file', new Blob([fitBytes], { type: 'application/octet-stream' }), `${externalId || 'forge'}.fit`); fd.append('data_type', 'fit'); }
  else { fd.append('file', new Blob([tcx], { type: 'application/xml' }), `${externalId || 'forge'}.tcx`); fd.append('data_type', 'tcx'); }
  if (name) fd.append('name', name);
  if (description) fd.append('description', description);
  if (externalId) fd.append('external_id', externalId);
  // app-12: a strength session's file (every set in it): filed as Weight Training whatever Strava makes of the file.
  if (sport === 'WeightTraining') fd.append('sport_type', sport);
  fd.append('trainer', trainer === false ? '0' : '1');
  const r = await fetch(`${STRAVA_API}/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${tk}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  // 400 = this file won't do (the app sends the plain activity); anything else (busy, down, signed out) = try again later.
  if (r.status === 400) return { ok: false, error: j.message || 'Strava refused the file' };
  if (!r.ok) throw new Error(j.message || `Upload failed (${r.status})`);
  // Noted before the wait, not after: if the phone goes away meanwhile, this can be stopped before it gets there.
  const note = sport && start && j.id && !j.activity_id && !j.error ? pendKey(sport, start) : null;
  if (note) await env.HEALTH.put(note, String(j.id), { expirationTtl: 6 * 3600 }).catch(() => {});
  // Strava processes uploads for a few seconds; poll briefly for the activity id.
  for (let i = 0; i < (photo && j.photo_metadata ? 14 : 6) && !j.activity_id && !j.error; i++) {
    await new Promise((res) => setTimeout(res, 1500));
    const p = await fetch(`${STRAVA_API}/uploads/${j.id}`, { headers: { Authorization: `Bearer ${tk}` } }).then((x) => x.json());
    Object.assign(j, p);
  }
  if (note && (j.error || j.activity_id)) await env.HEALTH.delete(note).catch(() => {});
  if (j.error) return uploadResult(j);
  // Still being read by Strava: say so (a watch run's file keeps its record and is checked again).
  if (!j.activity_id) return { ok: !sport, pending: true, uploadId: j.id || null, status: j.status, ...(photo && j.photo_metadata ? { photo: await stravaPhoto(j, photo) } : {}) };
  return { ok: true, activityId: j.activity_id, status: j.status, ...(photo ? { photo: await stravaPhoto(j, photo) } : {}) };
}

// A workout with no GPS/power file (a Forge gym session): created as a manual Strava activity — Weight Training,
// name, start, time and the sets in the description. Not created twice: if Strava already has an activity of the
// same type starting within 5 minutes (a retry, another device, or Strava's own Apple Health import), that one is used.
// app-6: also a watch run (sportType Run, distance in metres, trainer = treadmill); any kind of run counts as its twin.
const SAME_SPORT = { Run: ['Run', 'VirtualRun', 'TrailRun'] };
// An activity of one of these Strava sport types already there for the same workout: same start (UTC or wall clock,
// ±5 min) or overlapping most of the shorter one. Looks ±14 h: a manual activity's UTC start depends on the Strava
// profile's time zone, which may not be the phone's (offshore / travel).
async function findTwin(tk, same, start, secs, tz) {
  const t0 = Math.floor(start / 1000);
  const L = Date.parse(new Date(start + (Number.isFinite(+tz) ? +tz : 0) * 60e3).toISOString().replace(/\.\d+Z$/, 'Z'));
  const near = await fetch(`${STRAVA_API}/athlete/activities?after=${t0 - 14 * 3600}&before=${t0 + 14 * 3600}&per_page=100`, { headers: { Authorization: `Bearer ${tk}` } });
  if (!near.ok) return null;
  const overlaps = (a) => { const s1 = Date.parse(a.start_date) / 1000, e1 = s1 + (a.elapsed_time || a.moving_time || 0), e0 = t0 + secs;
    const o = Math.min(e0, e1) - Math.max(t0, s1), sh = Math.min(secs, e1 - s1); return sh > 0 && o / sh >= 0.6; };
  return (await near.json()).find((a) => same.includes(a.sport_type || a.type)
    && (Math.abs(Date.parse(a.start_date) / 1000 - t0) <= 300 || Math.abs(Date.parse(a.start_date_local) - L) <= 300e3 || overlaps(a))) || null;
}

async function stravaManual(env, { name, sportType = 'WeightTraining', start, secs, description, tz, distance, trainer }) {
  if (!start || !secs) throw new Error('Missing start or duration');
  if (!/^[A-Za-z]+$/.test(sportType)) throw new Error('Bad sport type');
  const same = SAME_SPORT[sportType] || [sportType];
  const tk = await stravaToken(env);
  // start_date_local is the phone's wall clock (tz = minutes offset from getTimezoneOffset, sign flipped).
  const local = new Date(start + (Number.isFinite(+tz) ? +tz : 0) * 60e3).toISOString().replace(/\.\d+Z$/, 'Z');
  const hit = await findTwin(tk, same, start, secs, tz);
  if (hit) return { ok: true, duplicate: true, activityId: hit.id };
  const wait = await pendingOf(env, sportType, start); if (wait) return wait;
  const r = await fetch(`${STRAVA_API}/activities`, {
    method: 'POST', headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: String(name || 'Strength').slice(0, 120), sport_type: sportType, start_date_local: local, elapsed_time: Math.round(secs),
      description: String(description || '').slice(0, 4000), trainer: trainer === false ? 0 : 1,
      ...(+distance > 0 ? { distance: Math.round(+distance) } : {}) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `Strava said ${r.status}`);
  return { ok: true, activityId: j.id || null };
}

// A new device starts with a blank plan of its own. However new it is, it never replaces one that has something in it (hitches, moves,
// skipped days …): `born` tells two plans apart, a plan he emptied himself keeps its own.
const blankPlan = (p) => !p || (!p.mix && ![p.edits, p.skip, p.locOverride].some((x) => x && Object.keys(x).length) && !(p.added || []).length && !(p.hitches || []).length && !(p.past || []).length && !p.raced);
const planLead = (a, b) => { const n = (a.planAt || 0) >= (b.planAt || 0) ? a : b, o = n === a ? b : a, id = (x) => x.plan?.born || x.plan?.since || ''; return blankPlan(n.plan) && !blankPlan(o.plan) && id(n) !== id(o) ? o : n; };
// ---------------- Gym sync ----------------
// Same rules as mergeState in js/gym/engine.js: sessions are unioned by id (newest edit wins),
// profiles and preferences go to whichever side changed them last.
function mergeGym(a, b) {
  if (!a || !Array.isArray(a.sessions)) return b;
  const seen = new Map();
  for (const s of [...a.sessions, ...(b.sessions || [])]) {
    if (!s || typeof s.id !== 'string') continue;
    const o = seen.get(s.id);
    if (!o || (s.endedAt || 0) > (o.endedAt || 0) || (s.deleted && !o.deleted)) seen.set(s.id, s.strava || !o?.strava ? s : { ...s, strava: o.strava });
    else if (s.strava && !o.strava) seen.set(s.id, { ...o, strava: s.strava });   // "sent to Strava" is never lost (no double upload)
  }
  const sessions = [...seen.values()].sort((x, y) => y.startedAt - x.startedAt).slice(0, 400);
  const pa = (a.profilesAt || 0) >= (b.profilesAt || 0) ? a : b;
  // Each gym's newest edit wins on its own, so a device with an old copy can't undo equipment saved elsewhere.
  const po = pa === a ? b : a, profiles = (pa.profiles || []).map((p) => { const q = (po.profiles || []).find((x) => x.id === p.id); return q && (q.at || 0) > (p.at || 0) ? q : p; });
  const ac = (a.activeAt || 0) === (b.activeAt || 0) ? pa : (a.activeAt || 0) > (b.activeAt || 0) ? a : b;
  const activeProfile = profiles.some((p) => p.id === ac.activeProfile) ? ac.activeProfile : pa.activeProfile;
  const pr = (a.prefsAt || 0) >= (b.prefsAt || 0) ? a : b;
  const pl = planLead(a, b);   // training calendar: newest edit wins
  return { v: 1, profiles, profilesAt: pa.profilesAt || 0, activeProfile, activeAt: Math.max(a.activeAt || 0, b.activeAt || 0), prefs: pr.prefs, prefsAt: pr.prefsAt || 0, plan: pl.plan, planAt: pl.planAt || 0, sessions };
}
