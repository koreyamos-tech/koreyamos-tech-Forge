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

// Returns { history, settingsChanged }.
export async function pull(s, history) {
  if (!ok(s)) return { history, settingsChanged: false, ok: true };
  let settingsChanged = false;
  try {
    const remote = await call(s, '/forge/settings');
    if (remote.updatedAt && remote.updatedAt > (s.syncedAt || 0) && !(s.localEditAt > remote.updatedAt)) {
      for (const k of ['ftp', 'cp', 'weight', 'location', 'autoPause', 'sounds', 'voice', 'cyc', 'push']) if (k in remote) s[k] = remote[k];
      s.syncedAt = remote.updatedAt; store.saveSettings(s); settingsChanged = true;
    } else if (!remote.updatedAt || (s.localEditAt && s.localEditAt > remote.updatedAt)) {
      await pushSettings(s);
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
