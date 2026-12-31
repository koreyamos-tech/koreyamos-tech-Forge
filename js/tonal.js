// Tonal strength data via the private relay, plus the simple rules that let it shape bike/run choices.
const CACHE = 'forge.tonal.v1';

const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
export const cached = () => safe(() => JSON.parse(localStorage.getItem(CACHE)), null);

export async function fetchTonal(settings, { fresh = false } = {}) {
  if (!settings.relayUrl || !settings.relayKey) throw new Error('Add your relay address and key in Settings');
  const base = settings.relayUrl.replace(/\/+$/, '');
  const r = await fetch(`${base}/tonal${fresh ? '?fresh=1' : ''}`, { headers: { 'X-Forge-Key': settings.relayKey } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Relay error ${r.status}`);
  // Never let a partial answer wipe what we already know: keep the last muscle readiness and workouts.
  const prev = cached();
  if (!body.readiness && prev?.readiness) { body.readiness = prev.readiness; body.readinessAt = prev.readinessAt || prev.fetchedAt; }
  if (!body.readinessAt && body.readiness) body.readinessAt = body.fetchedAt;
  if (!body.workouts?.length && prev?.workouts?.length && body.partial?.includes('workouts')) body.workouts = prev.workouts;
  safe(() => localStorage.setItem(CACHE, JSON.stringify(body)));
  if (body.stale) throw Object.assign(new Error(body.error || 'Tonal didn’t answer — showing your last data'), { soft: true });
  return body;
}

// ---- workouts built in Forge for the Tonal (js/gym/tonalbuild.js) ----
// Tonal's own list of moves, kept a week on this device (an older one is used while there's no connection).
const MOVES = 'forge.tonalmoves.v1';
export const cachedMoves = () => { const x = safe(() => JSON.parse(localStorage.getItem(MOVES)), null); return x?.moves?.length ? x : null; };
async function relayTonal(settings, path, body = null) {
  if (!settings.relayUrl || !settings.relayKey) throw new Error('Add your relay address and key in Settings');
  const r = await fetch(settings.relayUrl.replace(/\/+$/, '') + path, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { 'X-Forge-Key': settings.relayKey, ...(body ? { 'Content-Type': 'application/json' } : {}) } })
    .catch(() => { throw new Error(body ? 'No answer. It may already be on your Tonal. Sending it again is safe: it won’t be there twice.' : 'no connection'); });
  const x = await r.json().catch(() => ({}));
  if (r.status === 404) throw Object.assign(new Error('Your relay doesn’t know this yet. It updates by itself in a minute or two.'), { old: true });
  if (!r.ok) throw Object.assign(new Error(x.error || `Relay error ${r.status}`), { code: x.code || null, move: x.move || null });
  return x;
}
export async function fetchMoves(settings, { fresh = false } = {}) {
  const c = cachedMoves();
  // (A list from before app-18 doesn't say what a move needs on the arms: asked for again after ten minutes, not after a week.)
  if (c && !fresh && Date.now() - c.at < (c.moves.some((m) => m.acc) ? 7 * 864e5 : 6e5)) return c.moves;
  const x = await relayTonal(settings, '/tonal/moves');
  if (!x.moves?.length) throw new Error('Tonal sent no list of moves');
  safe(() => localStorage.setItem(MOVES, JSON.stringify({ at: Date.now(), moves: x.moves })));
  memMoves = x.moves;
  return x.moves;
}
let memMoves = null;      // (also without room in storage)
export const moves = () => memMoves || cachedMoves()?.moves || null;
export const sendWorkout = (settings, w) => relayTonal(settings, '/tonal/workout', w);

export async function testRelay(settings) {
  const base = (settings.relayUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('fill in the Relay address first');
  if (!settings.relayKey) throw new Error('fill in the Relay key');
  const h = await fetch(`${base}/health`).then((r) => r.json()).catch(() => { throw new Error('that address isn’t your relay — check the Relay address'); });
  if (!h.ok) throw new Error('That address isn’t a Forge relay');
  if (!h.tonalConfigured) throw new Error('Relay is up, but the Tonal login secrets aren’t set yet');
  return fetchTonal(settings, { fresh: true });
}

const LEGS = /lower|leg|glute|quad|hamstring|full/i;
const READY_LEGS = ['Quads', 'Glutes', 'Hamstrings'];

function weekStart(d = new Date()) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
  return x.getTime();
}

export function insights(data) {
  if (!data) return null;
  const now = Date.now();
  const ws = weekStart();
  const workouts = data.workouts || [];
  const week = workouts.filter((w) => Date.parse(w.start) >= ws);
  const last = workouts[0] || null;
  const recentLegs = workouts.find((w) => now - Date.parse(w.start) < 36 * 3600e3 && LEGS.test(`${w.targetArea || ''} ${w.name || ''}`));
  let legReady = null;
  if (data.readiness && READY_LEGS.every((k) => typeof data.readiness[k] === 'number')) {
    legReady = Math.round(READY_LEGS.reduce((a, k) => a + data.readiness[k], 0) / READY_LEGS.length);
  }
  let advice = null;
  if ((legReady != null && legReady < 60) || recentLegs) {
    advice = {
      level: 'easy',
      text: recentLegs
        ? `Legs worked on Tonal ${ago(recentLegs.start)} — keep the bike or run easy today (Endurance or Recovery).`
        : `Tonal leg readiness is ${legReady}% — keep it easy today (Endurance or Recovery).`,
    };
  } else if (legReady != null && legReady >= 85) {
    advice = { level: 'go', text: `Legs are fresh (${legReady}% ready) — a good day for intervals.` };
  }
  return {
    last, week: { count: week.length, volume: week.reduce((a, w) => a + (w.volumeLb || 0), 0), minutes: Math.round(week.reduce((a, w) => a + (w.durationSec || 0), 0) / 60) },
    legReady, advice, strength: data.strength, fetchedAt: data.fetchedAt,
  };
}

export function ago(iso) {
  const h = (Date.now() - Date.parse(iso)) / 3600e3;
  if (h < 1 / 60) return 'just now';
  if (h < 1) return `${Math.round(h * 60)} min ago`;
  if (h < 24) return `${Math.round(h)} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

// ---------------- Apple Health readiness (same relay) ----------------
const RCACHE = 'forge.readiness.v1';
// Which sleep counts depends on the shift and the time of day (js/readiness.js), so it's picked on every read.
let pickR = null;
export const setReadinessPicker = (fn) => { pickR = fn; };
export const cachedReadiness = () => {
  const b = safe(() => JSON.parse(localStorage.getItem(RCACHE)), null);
  if (!b || !pickR) return b;
  try { return { ...b, readiness: pickR(b) || b.readiness }; } catch (e) { return b; }
};
export async function fetchReadiness(settings) {
  if (!settings.relayUrl || !settings.relayKey) throw new Error('Add your relay in Settings');
  const r = await fetch(`${settings.relayUrl.replace(/\/+$/, '')}/readiness?days=120`, { headers: { 'X-Forge-Key': settings.relayKey } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Relay error ${r.status}`);
  body.fetchedAt = new Date().toISOString();
  safe(() => localStorage.setItem(RCACHE, JSON.stringify(body)));
  return body;
}
