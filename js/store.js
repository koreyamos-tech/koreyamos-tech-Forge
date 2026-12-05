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

export function loadSettings() {
  return { ...DEFAULTS, ...safe(() => JSON.parse(localStorage.getItem(KEY)) || {}, {}) };
}
export function saveSettings(s) { safe(() => localStorage.setItem(KEY, JSON.stringify(s))); }

export function loadHistory() { return safe(() => JSON.parse(localStorage.getItem(HIST)) || [], []); }
export function saveHistory(h) { safe(() => localStorage.setItem(HIST, JSON.stringify(h))); }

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
