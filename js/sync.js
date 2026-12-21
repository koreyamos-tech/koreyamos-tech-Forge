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

export async function pushSettings(s) {
  if (!ok(s)) return;
  try { const r = await call(s, '/forge/settings', s); s.syncedAt = r.updatedAt; store.saveSettings(s); } catch (e) {}
}

// Lists that both devices add to, merged on every pull instead of one device's copy replacing the other's:
// feedback answers (`fb`, by key — the newer document's answer wins a clash), Tonal classes seen (`tonalSeen`, latest
// date per class), the swim level (`swim`: level/credit from the device with the newest swim, logs joined by time) and
// today's swap (`todaySwap`, the later date, then the later change `at`). remoteNewer = the relay's copy is the newer
// document. Changes `s` in place; → true when anything changed.
const SHARED = ['fb', 'tonalSeen', 'swim', 'todaySwap'];
export function mergeShared(s, remote, remoteNewer = false) {
  let changed = false;
  const put = (k, v) => { if (JSON.stringify(v) !== JSON.stringify(s[k])) { s[k] = v; changed = true; } };
  if (Array.isArray(remote.fb)) {
    const by = new Map();
    for (const f of [...(remoteNewer ? s.fb || [] : remote.fb), ...(remoteNewer ? remote.fb : s.fb || [])]) if (f && f.key) by.set(f.key, f);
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
    for (const l of [...(lead === mine ? remote.swim.log || [] : mine.log || []), ...(lead.log || [])]) if (l && l.at) log.set(l.at, l);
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
    const remote = await call(s, '/forge/settings');
    const newer = !!(remote.updatedAt && remote.updatedAt > (s.syncedAt || 0) && !(s.localEditAt > remote.updatedAt));
    // Answers, swims and swaps from both devices are kept whichever copy is newer.
    const merged = mergeShared(s, remote, newer);
    // This device has answers / swims / a swap the relay's copy lacks: send them on.
    // Only a relay that stores these (app-9, `keeps: 9`); an older one drops them, so sending would repeat every pull.
    const ahead = () => remote.keeps >= 9 && SHARED.some((k) => JSON.stringify(s[k] ?? null) !== JSON.stringify(remote[k] ?? null));
    if (newer) {
      for (const k of ['ftp', 'cp', 'weight', 'location', 'autoPause', 'sounds', 'voice', 'cyc', 'push']) if (k in remote) s[k] = remote[k];
      s.syncedAt = remote.updatedAt; store.saveSettings(s); settingsChanged = true;
      if (ahead()) await pushSettings(s);
    } else if (!remote.updatedAt || (s.localEditAt && s.localEditAt > remote.updatedAt)) {
      await pushSettings(s);
      settingsChanged = merged;
    } else if (merged || ahead()) {
      store.saveSettings(s); settingsChanged = merged;
      if (ahead()) await pushSettings(s);
    }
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
