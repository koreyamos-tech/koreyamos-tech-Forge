// Local storage: settings and ride summaries in localStorage, full second-by-second rides in IndexedDB.
const KEY = 'forge.settings.v1';
const HIST = 'forge.history.v1';

export const DEFAULTS = {
  ftp: 250, cp: 280, weight: 82,
  location: 'home',          // 'home' (KICKR) | 'hitch' (BikeErg)
  autoPause: true, sounds: true, voice: false,
  simulate: false,
  relayUrl: '', relayKey: '',
};

const safe = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

// Nothing saved on this device yet, when the app started.
export const isNew = safe(() => !localStorage.getItem(KEY), false);
// Until such a device has once read its relay, what's on the relay wins over what it was started with: `what` = 'gym' (plan, places) or
// 'set' (settings), each cleared when that has been read. (A device from before this has no mark and syncs as always.)
const JOIN = 'forge.join.v1', joins = () => safe(() => JSON.parse(localStorage.getItem(JOIN)), null) || [];
if (isNew) safe(() => localStorage.setItem(JOIN, JSON.stringify(['gym', 'set'])));
export const joining = (what) => joins().includes(what);
export const joined = (what) => safe(() => localStorage.setItem(JOIN, JSON.stringify(joins().filter((x) => x !== what))));
export function loadSettings() {
  return { ...DEFAULTS, ...safe(() => JSON.parse(localStorage.getItem(KEY)) || {}, {}) };
}
// Everything Forge keeps on this device shares about 5 MB. When a save doesn't fit, what can be fetched or read again makes
// room: the Tonal class list, the Health buckets, then the second-by-second run records, oldest first (the phone app still has
// the ones that aren't on Strava yet on its own disk). → was it saved?
export function put(key, value) {
  const set = () => { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } };
  if (set()) return true;
  const tracks = safe(() => Object.keys(localStorage).filter((k) => k.startsWith('forge.track.v1.')).sort(), []);
  for (const k of ['forge.tonallib.v3', 'forge.dayhealth.v1', ...tracks]) {
    if (k === key || safe(() => localStorage.getItem(k), null) == null) continue;
    localStorage.removeItem(k);
    if (set()) return true;
  }
  return false;
}
export function saveSettings(s) { return put(KEY, JSON.stringify(s)); }

export function loadHistory() { return safe(() => JSON.parse(localStorage.getItem(HIST)) || [], []); }
export function saveHistory(h) { return put(HIST, JSON.stringify(h)); }

let dbp;
function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('forge', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('rides', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
export async function putRide(ride) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const tx = d.transaction('rides', 'readwrite'); tx.objectStore('rides').put(ride); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  } catch (e) { console.warn('ride not stored', e); }
}
export async function getRide(id) {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const r = d.transaction('rides').objectStore('rides').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  } catch (e) { return null; }
}
export async function deleteRide(id) {
  try { const d = await db(); d.transaction('rides', 'readwrite').objectStore('rides').delete(id); } catch (e) {}
}

// In-progress ride survives an accidental reload or a Bluefy crash.
const LIVE = 'forge.live.v1';
export const saveLive = (o) => safe(() => localStorage.setItem(LIVE, JSON.stringify(o)));
export const loadLive = () => safe(() => JSON.parse(localStorage.getItem(LIVE)), null);
export const clearLive = () => safe(() => localStorage.removeItem(LIVE));
