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
  if (!r.ok) throw Object.assign(new Error(j.error || `relay ${r.status}`), { status: r.status });
  return j;
}

// Korey: "Ignore all Peloton workouts — don't even bring them into the app." Anything Peloton uploaded to Strava
// (device "Peloton …", a peloton external id, or a "Peloton" title) is dropped before it's stored, so it never
// reaches history, the 70.3 analysis, load, fatigue, feedback or duplicate checks.
export const isPeloton = (a) => /peloton/i.test(`${a?.summary?.device || ''} ${a?.external || ''} ${a?.name || ''}`);
// Someone else's week can have them (js/mix.js): Peloton classes and rows then come in like any other workout.
let allow = { peloton: false, row: false, max: 0 };
export function setAllow(a) { const same = a.peloton === allow.peloton && a.row === allow.row && !!a.all === !!allow.all && !!a.max === !!allow.max; if (same && a.max !== allow.max) cachedNow = null; allow = a; if (!same) cachedNow = null; return !same; }
const wanted = (a) => (allow.peloton || !isPeloton(a)) && (allow.row || a.sport !== 'row');
// `max` (their highest heart rate) is only there for someone without a power meter of their own: a bike's or a watch's watts mean nothing next
// to a threshold nobody measured. The load is then Strava's relative effort, else heart rate, else time.
const plain = (a) => { if (!allow.max) return a; const s = a.summary || {}, h = (s.secs || 0) / 3600, x = s.avgHr ? s.avgHr / (0.89 * allow.max) : 0.68, tss = s.effort || (s.tssFrom === 'relative effort' ? s.tss : 0) || Math.round(h * x * x * 100);
  return { ...a, summary: { ...s, np: null, avgPower: null, IF: null, tss, tssFrom: s.effort ? 'relative effort' : s.avgHr ? 'heart rate' : 'time' } }; };
const noPeloton = (c) => (c && Array.isArray(c.activities) ? { ...c, activities: c.activities.filter(wanted).map(plain) } : c);
// Read for every activity on every screen: parsed once per stored version (150 upload ids and two months of activities
// parsed over and over blocked the phone for seconds).
const parsed = (key, make) => { let raw, val; return () => { const now = safe(() => localStorage.getItem(key), null); if (now !== raw || val === undefined) { raw = now; val = make(safe(() => JSON.parse(now), null)); } return val; }; };
let cachedNow = null;
export const cached = () => (cachedNow ||= parsed(CACHE, noPeloton))();

export async function status(s) { if (!ok(s)) return { connected: false }; return call(s, '/strava/status'); }

export async function connect(s) {
  const back = location.origin + location.pathname + '#settings';
  const { url } = await call(s, `/strava/start?return=${encodeURIComponent(back)}`);
  location.href = url;
}

export async function disconnect(s) { await call(s, '/strava/disconnect', {}); safe(() => { localStorage.removeItem(CACHE); localStorage.removeItem(HIST); }); }

export async function refresh(s, { force = false } = {}) {
  if (!ok(s)) return null;
  const c = cached();
  if (!force && c && Date.now() - c.at < 10 * 60e3) return c;
  const j = await call(s, `/strava/activities?days=63${allow.row ? '&rows=1' : ''}${allow.all ? '&other=1' : ''}`);
  const out = { at: Date.now(), athlete: j.athlete, activities: (j.activities || []).filter(wanted), ...(allow.all && j.other ? { other: j.other } : {}) };
  safe(() => localStorage.setItem(CACHE, JSON.stringify(out)));
  return out;
}

// Named after the workout ridden (its snapshot `wk` when there is one), with its description and steps.
export async function upload(s, ride, tcx, photo = null) {
  const wk = ride.wk || null, nums = `${ride.summary.tss} ${ride.sport === 'run' ? 'RSS' : 'TSS'} · NP ${ride.summary.np} W`;
  return call(s, '/strava/upload', { tcx, name: wk?.name || ride.name, externalId: `forge-${ride.id}`,
    description: [wk?.desc || '', wk?.steps || '', nums, '🐺 Forge'].filter(Boolean).join('\n'), ...(photo ? { photo } : {}) });
}

// A watch run's file (TCX from its second-by-second record; relay app-7: trainer flag + duplicate check by time).
export async function uploadRun(s, { tcx, fit, name, externalId, description, trainer, start, secs, tz, photo }) {
  return call(s, '/strava/upload', { tcx, fit, name, externalId, description, trainer, sport: 'Run', start, secs, tz, ...(photo ? { photo } : {}) });
}

// One run's power, heart rate and speed streams (relay app-8), for the run-CP estimate.
export async function streams(s, id) { return call(s, `/strava/streams?id=${encodeURIComponent(id)}`); }

// A gym session as a manual Weight Training activity (relay app-4+; an older relay answers "Not found").
// A strength session as a file with its sets (relay app-12; js/strengthfit.js).
export async function uploadSets(s, x) { return call(s, '/strava/upload', { ...x, sport: 'WeightTraining', trainer: true }); }
export async function uploadStatus(s, id) { return call(s, `/strava/upload-status?id=${encodeURIComponent(id)}`); }
export async function uploadGym(s, act) { return call(s, '/strava/manual', act); }

// Activities Forge itself created on Strava (watch runs): bare copies with no power or heart rate, so the watch run
// stays the record on this device and the copy is never shown or counted as a second workout.
const OWN = 'forge.stravaOwn.v1';
const ownIds = parsed(OWN, (l) => new Set(Array.isArray(l) ? l : []));
export function markOwn(id) { if (id == null) return; const l = [...ownIds()]; if (!l.includes(String(id))) safe(() => localStorage.setItem(OWN, JSON.stringify([...l, String(id)].slice(-200)))); }
export const isOwn = (a) => (a?.stravaId != null && ownIds().has(String(a.stravaId))) || /^forge-wr/.test(a?.external || '');

// ---- one workout, one entry ----
// The same session often reaches Strava twice (Stryd + Apple Watch, Zwift + Forge). Peloton copies are already gone.
// Two activities of the same sport whose times overlap for most of the shorter one are the same workout.
const span = (a) => [a.startedAt, a.startedAt + (a.summary?.secs || 0) * 1000];
export function sameWorkout(a, b) {
  if ((a.sport || 'bike') !== (b.sport || 'bike')) return false;
  const [s1, e1] = span(a), [s2, e2] = span(b);
  if (Math.abs(s1 - s2) < 3 * 60e3) return true;
  const overlap = Math.min(e1, e2) - Math.max(s1, s2);
  const shorter = Math.min(e1 - s1, e2 - s2);
  return shorter > 0 && overlap / shorter >= 0.6;
}
// Keep the copy with the best data: power beats heart rate beats nothing, then the longer one.
const richness = (a) => (a.sport === 'run' && /stryd/i.test(a.summary?.device || '') ? 8 : 0) + (a.summary?.np || a.summary?.avgPower ? 4 : 0) + (a.summary?.avgHr ? 2 : 0) + (a.summary?.secs || 0) / 1e6;

const GENERIC = /^(morning|lunch|afternoon|evening|night) (run|ride|walk)$/i;
export function dedupe(list) {
  list = list.map((a) => ({ ...a }));
  const kept = [];
  for (const a of [...list].sort((x, y) => richness(y) - richness(x))) {
    const twin = kept.find((k) => sameWorkout(k, a));
    if (twin) {
      (twin.alsoOn ||= []).push(a.summary?.device || 'Strava');
      // Keep Stryd's numbers but the more descriptive title ("Tempo intervals" beats "Night Run").
      if (GENERIC.test(twin.name) && !GENERIC.test(a.name)) twin.name = a.name;
      continue;
    }
    kept.push(a);
  }
  return kept.sort((a, b) => b.startedAt - a.startedAt);
}

// Strava activities that aren't copies of rides already recorded in Forge, with Strava's own duplicates merged.
export function extras(history) {
  const c = cached();
  if (!c) return [];
  const mine = history.filter((h) => h.source !== 'strava');
  // A watch run's file (forge-wr…) shows when nothing here stands for it (another device, or a run that has left
  // this phone's run log); Forge's plain run copies (by id) and its ride uploads never do.
  const fromStrava = c.activities.filter((a) => !(a.external && /^forge-(?!wr)/.test(a.external)) && !(a.stravaId != null && ownIds().has(String(a.stravaId))) && !mine.some((h) => sameWorkout(h, a)));
  return dedupe(fromStrava);
}

// Before the two months every screen uses: four months back, once (and again every 30 days), so the fitness number starts from what was really done
// (js/fitness.js). Kept small, and apart from the rest: nothing else looks at it.
const HIST = 'forge.strava.hist.v1', HDAY = 864e5;
const histNow = parsed(HIST, (x) => x);
const histKey = () => [allow.peloton, allow.row, !!allow.all].map(Number).join('');
export const older = () => { const h = histNow(); return h && h.k === histKey() ? h.list : []; };
export const histReady = () => histNow()?.k === histKey();
export async function history(s) {
  const c = histNow(); if (!ok(s) || (c && c.k === histKey() && Date.now() - c.at < 30 * HDAY)) return false;
  const j = await call(s, `/strava/activities?days=120${allow.row ? '&rows=1' : ''}${allow.all ? '&other=1' : ''}`), cut = Date.now() - 50 * HDAY;
  const list = [...(j.activities || []).filter(wanted).map(plain), ...(j.other || [])].filter((a) => a.startedAt < cut).map((a) => ({ at: a.startedAt, sport: a.sport, secs: a.summary?.secs || 0, distance: a.summary?.distance || 0, avgHr: a.summary?.avgHr || null, ...(a.summary?.tssFrom === 'relative effort' ? { effort: a.summary.tss } : a.summary?.tssFrom === 'power' ? { power: a.summary.tss } : {}) }));
  safe(() => localStorage.setItem(HIST, JSON.stringify({ at: Date.now(), k: histKey(), list }))); return list.length > 0;
}

// Walks, strength, yoga and classes that aren't one of the four sports: only for someone's own week, and only to count them (js/gaps.js).
export const others = () => (allow.all && cached()?.other) || [];

// Is this Forge ride already on Strava (e.g. your watch uploaded it)? Then don't upload a second copy.
export function alreadyOnStrava(ride) {
  const c = cached();
  return c?.activities.find((a) => (a.external === `forge-${ride.id}`) || sameWorkout(a, ride)) || null;
}
