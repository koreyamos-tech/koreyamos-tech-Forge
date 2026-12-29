// Sync rides and settings through the private relay so Bluefy (workouts) and Safari (viewing) match.
import * as store from './store.js';

const PENDING = 'forge.unsynced.v1';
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

const pending = () => safe(() => JSON.parse(localStorage.getItem(PENDING)) || [], []);
const setPending = (a) => safe(() => localStorage.setItem(PENDING, JSON.stringify([...new Set(a)])));

export async function pushRide(s, ride) {
  if (!ok(s)) { setPending([...pending(), ride.id]); return false; }
  try { await call(s, '/forge/ride', ride); setPending(pending().filter((x) => x !== ride.id)); return true; }
  catch (e) { setPending([...pending(), ride.id]); return false; }
}

export async function deleteRide(s, id) { if (ok(s)) { try { await call(s, '/forge/ride-delete', { id }); } catch (e) {} } }

export async function getRemoteRide(s, id) {
  if (!ok(s)) return null;
  try { const r = await call(s, `/forge/ride?id=${encodeURIComponent(id)}`); await store.putRide(r); return r; } catch (e) { return null; }
}

// ---------------------------------------------------------------- settings: merged item by item, never copied whole
// Each device remembers what the relay last held (`base`, this device only). An item changed here since then is kept and
// sent on; one changed on the other device is taken; both changed → the later edit wins. So an edit made offline (the
// race moved with no signal) survives another device syncing first, and a device that never had a race can't wipe one.
const BASE = 'forge.syncbase.v1';
const DOC = ['ftp', 'cp', 'weight', 'location', 'autoPause', 'sounds', 'voice', 'cyc', 'push'];
// The same whatever order the keys are in (the two devices add them in different orders), and whether an empty one is there
// as null or not at all (else the two send each other the same settings on every open, for ever).
const stable = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? `[${v.map((x) => stable(x ?? null)).join()}]`
  : `{${Object.keys(v).filter((k) => v[k] != null).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}`) : JSON.stringify(v ?? null));
export const same = (a, b) => stable(a) === stable(b);
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const blank = (x) => x == null || x === '';
const loadBase = (s) => { const b = safe(() => JSON.parse(localStorage.getItem(BASE)), null); return b && b.relay === base(s) ? b.doc : null; };
const saveBase = (s, remote) => safe(() => localStorage.setItem(BASE, JSON.stringify({ relay: base(s), doc: Object.fromEntries(DOC.filter((k) => k in remote).map((k) => [k, remote[k]])) })));

// One item. b = what both had last (undefined + !known = never synced: an empty side never replaces a filled one).
function pick(l, r, b, known, remoteWins) {
  if (same(l, r)) return l;
  if (known) {
    if (same(l, b)) return r;
    if (same(r, b)) return l;
  } else if (blank(r)) return l; else if (blank(l)) return r;
  return remoteWins ? r : l;
}
function mergeObj(l, r, b, known, remoteWins, deep = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const kb = known ? b?.[k] : undefined;
    const v = deep[k] && (isObj(l[k]) || isObj(r[k])) ? deep[k](l[k] || {}, r[k] || {}, kb, known, remoteWins) : pick(l[k], r[k], kb, known, remoteWins);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
// A cycling level carries when it was earned (`at`): the later one stands.
const mergeLevels = (l, r) => Object.fromEntries([...new Set([...Object.keys(l), ...Object.keys(r)])].map((z) => [z, !l[z] ? r[z] : !r[z] ? l[z] : (r[z].at || 0) > (l[z].at || 0) ? r[z] : l[z]]));
const mergeCyc = (l, r, b, known, remoteWins) => mergeObj(l, r, b, known, remoteWins, { levels: mergeLevels, plan: mergeObj });
// Changes `s` in place; → true when anything here changed.
export function mergeDoc(s, remote, base_, remoteWins) {
  let changed = false;
  for (const k of DOC) {
    if (!(k in remote)) continue;
    const known = !!base_ && k in base_;
    const v = k === 'cyc' && isObj(s.cyc) && isObj(remote.cyc) ? mergeCyc(s.cyc, remote.cyc, base_?.cyc, known, remoteWins) : pick(s[k], remote[k], base_?.[k], known, remoteWins);
    if (!same(v, s[k])) { s[k] = v; changed = true; }
  }
  return changed;
}

// Read the relay's copy, merge, and send ours back only when it holds something the relay's doesn't. One at a time.
// `sv=2` tells the relay (app-10) this Forge merges; older ones aren't given the race plan, which they'd copy whole.
let line = Promise.resolve();
const syncSettings = (s) => (line = line.then(() => syncOnce(s), () => syncOnce(s)));
async function syncOnce(s) {
  const remote = await call(s, '/forge/settings?sv=2');
  // An answer older than what this device last sent (the relay's storage can lag a few seconds) says nothing new.
  const stale = !!remote.updatedAt && remote.updatedAt < (s.syncedAt || 0);
  let changed = false;
  if (store.joining('set')) { if (remote.updatedAt) s.localEditAt = 0; store.joined('set'); }
  if (remote.updatedAt && !stale) {
    const newer = remote.updatedAt > (s.syncedAt || 0) && !(s.localEditAt > remote.updatedAt);
    const doc = mergeDoc(s, remote, loadBase(s), newer), lists = mergeShared(s, remote, newer);
    changed = doc || lists;
    s.syncedAt = remote.updatedAt; saveBase(s, remote);
  }
  // Only what this relay stores counts as missing there: an older one drops the rest, and would be sent it for ever.
  const keeps = remote.keeps >= 9 ? [...DOC, ...SHARED] : DOC.filter((k) => k !== 'cyc' && k !== 'push');
  const behind = !remote.updatedAt || keeps.some((k) => s[k] !== undefined && !same(s[k], remote[k]));
  if (changed) store.saveSettings(s);
  if (behind) {
    const r = await call(s, '/forge/settings?sv=2', s);
    s.syncedAt = r.updatedAt; saveBase(s, r); store.saveSettings(s);
  }
  return changed;
}

export async function pushSettings(s) {
  if (!ok(s)) return;
  try { await syncSettings(s); } catch (e) {}   // no signal: `base` still shows what's unsent, so the next sync sends it
}

// Lists that both devices add to, merged on every pull instead of one device's copy replacing the other's:
// feedback answers (`fb`, by key — the later answer, `ts`, wins a clash, one taken back included; without times the newer document's), Tonal classes seen (`tonalSeen`, latest
// date per class), the swim level (`swim`: level/credit from the device with the newest swim, logs joined by time) and
// today's swap (`todaySwap`, the later date, then the later change `at`). remoteNewer = the relay's copy is the newer
// document. Changes `s` in place; → true when anything changed.
const SHARED = ['fb', 'tonalSeen', 'swim', 'todaySwap'];
export function mergeShared(s, remote, remoteNewer = false) {
  let changed = false;
  const put = (k, v) => { if (!same(v, s[k])) { s[k] = v; changed = true; } };
  if (Array.isArray(remote.fb)) {
    const by = new Map();
    for (const f of [...(remoteNewer ? s.fb || [] : remote.fb), ...(remoteNewer ? remote.fb : s.fb || [])]) if (f && f.key && !((by.get(f.key)?.ts || 0) > (f.ts || 0))) by.set(f.key, f);
    put('fb', [...by.values()].sort((a, b) => a.at - b.at).slice(-120));
  }
  if (remote.tonalSeen && typeof remote.tonalSeen === 'object') {
    const seen = { ...(s.tonalSeen || {}) };
    for (const [id, d] of Object.entries(remote.tonalSeen)) if (!seen[id] || d > seen[id]) seen[id] = d;
    put('tonalSeen', seen);
  }
  if (remote.swim && typeof remote.swim === 'object') {
    const last = (x) => Math.max(0, ...((x?.log) || []).map((l) => l.at || 0));
    const mine = s.swim || { level: 1, credit: 0, log: [] };
    const lead = last(remote.swim) > last(mine) || (last(remote.swim) === last(mine) && remoteNewer) ? remote.swim : mine;
    const log = new Map();
    for (const l of [...(lead === mine ? remote.swim.log || [] : mine.log || []), ...(lead.log || [])]) {
      if (!l || !l.at) continue;
      // Sent to Strava, as either device knows it: a copy without the mark mustn't send the swim again.
      const mark = l.strava || log.get(l.at)?.strava;
      log.set(l.at, mark ? { ...l, strava: mark } : l);
    }
    put('swim', { ...lead, log: [...log.values()].sort((a, b) => a.at - b.at).slice(-200) });
  }
  if (remote.todaySwap && typeof remote.todaySwap === 'object') {
    const a = s.todaySwap, b = remote.todaySwap;
    const later = !a || (b.date || '') > (a.date || '') || ((b.date || '') === (a.date || '') && ((b.at || 0) > (a.at || 0) || ((b.at || 0) === (a.at || 0) && remoteNewer)));
    if (later) put('todaySwap', b);
  }
  return changed;
}

// Returns { history, settingsChanged }.
export async function pull(s, history) {
  if (!ok(s)) return { history, settingsChanged: false, ok: true };
  let settingsChanged = false;
  try {
    settingsChanged = await syncSettings(s);
  } catch (e) {}
  let merged = history, ridesOk = false;
  try {
    const list = await call(s, '/forge/rides');
    const have = new Set(history.map((h) => h.id));
    merged = [...history, ...list.filter((h) => !have.has(h.id))].sort((a, b) => b.startedAt - a.startedAt);
    store.saveHistory(merged);
    ridesOk = true;
    // Upload rides recorded here that the relay doesn't have yet (including ones from before sync existed).
    const remoteIds = new Set(list.map((h) => h.id));
    const toPush = [...new Set([...pending(), ...history.filter((h) => !remoteIds.has(h.id)).map((h) => h.id)])];
    for (const id of toPush) {
      const ride = await store.getRide(id);
      if (ride) await pushRide(s, ride); else setPending(pending().filter((x) => x !== id));
    }
  } catch (e) {}
  return { history: merged, settingsChanged, ok: ridesOk };
}
