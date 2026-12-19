// Native iPhone app: read Apple Health directly (ForgeHealth plugin, native/forge-health) and send it to the
// relay's /ingest as the same lists the "Forge Health" Shortcut sends. The website keeps using the Shortcut.
const SYNC_AT = 'forge.healthSyncAt';

function plugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (!cap?.isNativePlatform?.()) return null;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('ForgeHealth')) return null;
  return (cap.registerPlugin ? cap.registerPlugin('ForgeHealth') : cap.Plugins?.ForgeHealth) || null;
}

export const nativeHealth = () => !!plugin();
export const lastHealthSync = () => +localStorage.getItem(SYNC_AT) || 0;

const LISTS = ['hrv', 'rhr', 'resp', 'spo2', 'temp', 'vo2', 'sleepStart'];

// First sync sends 60 days, later ones the last 14 (the relay merges by day).
export async function syncAppleHealth(settings, { days } = {}) {
  const H = plugin();
  if (!H) throw new Error('Apple Health is only available in the Forge app');
  if (!settings.relayUrl || !settings.relayKey) throw new Error('set up the relay first (Settings → Tonal connection)');
  await H.authorize(); // Apple's permission sheet the first time; instant afterwards
  const data = await H.read({ days: days || (lastHealthSync() ? 14 : 60) });
  const { errors = [], ...lists } = data || {};
  if (!LISTS.some((k) => lists[k]?.length)) {
    throw new Error(errors.length
      ? `Apple Health said: ${errors[0]}`
      : 'no Health data came through. On the iPhone open Settings → Health → Data Access & Devices → Forge and tap Turn On All.');
  }
  const r = await fetch(`${settings.relayUrl.replace(/\/+$/, '')}/ingest`, {
    method: 'POST',
    headers: { 'X-Forge-Key': settings.relayKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(lists),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Relay error ${r.status}`);
  localStorage.setItem(SYNC_AT, String(Date.now()));
  return body;
}

// The day in 15-minute buckets, live (heart rate, active calories) + 14 days of HRV readings — for the all-day strain
// and the stress meter (js/stress.js). Asks Apple's permission once per app session (it only shows the sheet for new
// types: heart rate and active energy). null on the website or an app build without `today`.
let dayAuthed = false;
export async function readDay(days = 1) {
  const H = plugin();
  if (!H || typeof H.today !== 'function') return null;
  if (!dayAuthed) { await H.authorize(); dayAuthed = true; }
  const r = await H.today({ days });
  if (!r || !Array.isArray(r.hr)) return null;
  const fix = (a) => (a || []).map((x) => (x == null || x < 0 ? null : x));
  return { start: r.start, step: r.step || 900000, hr: fix(r.hr), hrMin: fix(r.hrMin), kcal: fix(r.kcal), hrv: r.hrv || [], rhr: r.rhr > 0 ? r.rhr : null, errors: r.errors || [], at: Date.now() };
}
