// Strava through the private relay: connect, recent rides/runs (with load estimates), and ride upload.
const CACHE = 'forge.strava.v1';
const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
const base = (s) => (s.relayUrl || '').replace(/\/+$/, '');
const ok = (s) => !!(s.relayUrl && s.relayKey);

async function call(s, path, body) {
  const r = await fetch(base(s) + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Forge-Key': s.relayKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `relay ${r.status}`);
  return j;
}

export const cached = () => safe(() => JSON.parse(localStorage.getItem(CACHE)), null);

export async function status(s) { if (!ok(s)) return { connected: false }; return call(s, '/strava/status'); }

export async function connect(s) {
  const back = location.origin + location.pathname + '#settings';
  const { url } = await call(s, `/strava/start?return=${encodeURIComponent(back)}`);
  location.href = url;
}

export async function disconnect(s) { await call(s, '/strava/disconnect', {}); safe(() => localStorage.removeItem(CACHE)); }

export async function refresh(s, { force = false } = {}) {
  if (!ok(s)) return null;
  const c = cached();
  if (!force && c && Date.now() - c.at < 10 * 60e3) return c;
  const j = await call(s, '/strava/activities?days=42');
  const out = { at: Date.now(), athlete: j.athlete, activities: j.activities };
  safe(() => localStorage.setItem(CACHE, JSON.stringify(out)));
  return out;
}

export async function upload(s, ride, tcx) {
  return call(s, '/strava/upload', { tcx, name: ride.name, externalId: `forge-${ride.id}`,
    description: `${ride.sport === 'run' ? 'Run' : 'Ride'} from Forge · ${ride.summary.tss} ${ride.sport === 'run' ? 'RSS' : 'TSS'} · NP ${ride.summary.np} W` });
}

// Strava activities that aren't copies of rides already recorded in Forge.
export function extras(history) {
  const c = cached();
  if (!c) return [];
  const mine = history.filter((h) => h.source !== 'strava');
  return c.activities.filter((a) => !(a.external && /^forge-/.test(a.external)) && !mine.some((h) => Math.abs(h.startedAt - a.startedAt) < 3 * 60e3));
}
