// Muscle fatigue model shared by the Body tab and Today's plan (no 3D code here).
export const MUSCLES = ['Chest', 'Shoulders', 'Back', 'Biceps', 'Triceps', 'Forearms', 'Abs', 'Obliques', 'Glutes', 'Quads', 'Hamstrings', 'Calves'];
const TAU_H = 30;          // recovery time constant (hours): ~80% ready two days after a max session
const READY_AT = 20;       // fatigue % considered "ready"

// ---------------------------------------------------------------- fatigue model
// tonal: cached relay payload; rides: Forge history entries ({ sport, startedAt, summary:{ tss } })
export function fatigueNow(tonal, rides) {
  const now = Date.now();
  const f = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  const src = Object.fromEntries(MUSCLES.map((m) => [m, []]));
  if (tonal?.readiness) {
    const hrs = Math.max(0, (now - Date.parse(tonal.readinessAt || tonal.fetchedAt || now)) / 3600e3);
    for (const m of MUSCLES) {
      const r = tonal.readiness[m];
      if (typeof r === 'number') f[m] = (100 - r) * Math.exp(-hrs / TAU_H);
    }
  }
  // A Tonal workout newer than that reading (Tonal often sends none for hours) counts by itself, about a hard set per
  // muscle every 6 minutes — "Legs are fresh (95%)" three hours after a leg class.
  const readAt = tonal?.readiness ? Date.parse(tonal.readinessAt || tonal.fetchedAt || '') || 0 : 0;
  for (const w of tonal?.workouts || []) {
    const at = Date.parse(w.start), end = at + (w.durationSec || 0) * 1000, h = (now - end) / 3600e3;
    if (!(at > 0) || h > 120 || at > now || end <= readAt) continue;
    const add = (1 - 0.91 ** Math.max(3, Math.min(8, (w.durationSec || 1800) / 360))) * 100 * Math.exp(-Math.max(0, h) / TAU_H);
    // By each muscle's share when Tonal sends one: a chest class that brushes the legs isn't a leg day.
    const share = {}, top = Math.max(0, ...(Array.isArray(w.muscles) ? w.muscles : []).map((x) => +x.value || 0));
    if (top) for (const x of w.muscles) { const m = canon(x.group), k = (+x.value || 0) / top; if (m && k >= 0.25) share[m] = Math.max(share[m] || 0, k); }
    else for (const m of musclesOf(w)) share[m] = 1;
    for (const [m, k] of Object.entries(share)) if (m in f && add * k >= 2) f[m] = 100 * (1 - (1 - f[m] / 100) * (1 - (add * k) / 100));
  }
  const W = { bike: { Quads: 1, Glutes: 0.8, Hamstrings: 0.5, Calves: 0.4 }, run: { Calves: 1, Quads: 0.8, Hamstrings: 0.8, Glutes: 0.7 } };
  for (const r of rides || []) {
    const h = (now - r.startedAt) / 3600e3;
    if (h < 0 || h > 96) continue;
    const load = Math.min(70, (r.summary?.tss || 0) * 0.7) * Math.exp(-h / 24);
    for (const [m, w] of Object.entries(W[r.sport] || {})) {
      const add = load * w;
      if (add < 2) continue;
      f[m] = 100 * (1 - (1 - f[m] / 100) * (1 - add / 100));
    }
  }
  // Gym sessions logged in Forge: hard sets per muscle → fatigue (8 hard sets ≈ 50%, fading like Tonal's).
  for (const r of rides || []) {
    if (r.sport !== 'strength' || !r.muscleSets) continue;
    const h = (now - r.startedAt) / 3600e3;
    if (h < 0 || h > 120) continue;
    for (const [m, sets] of Object.entries(r.muscleSets)) {
      if (!(m in f)) continue;
      const add = (1 - 0.91 ** sets) * 100 * Math.exp(-h / TAU_H);
      if (add < 2) continue;
      f[m] = 100 * (1 - (1 - f[m] / 100) * (1 - add / 100));
    }
  }
  // Which recent workouts touched each muscle (for the tap card and the list).
  for (const w of (tonal?.workouts || []).slice(0, 8)) {
    if ((now - Date.parse(w.start)) / 3600e3 > 96) continue;
    for (const m of musclesOf(w)) src[m]?.push(w.name);
  }
  for (const r of rides || []) {
    if ((now - r.startedAt) / 3600e3 > 96) continue;
    for (const m of Object.keys(r.sport === 'strength' ? (r.muscleSets || {}) : (W[r.sport] || {}))) src[m]?.push(r.name);
  }
  return { f, src };
}

export function musclesOf(w) {
  if (Array.isArray(w.muscles) && w.muscles.length) {
    return w.muscles.slice().sort((a, b) => b.value - a.value).filter((m) => m.value > 0).map((m) => canon(m.group)).filter(Boolean);
  }
  const t = `${w.targetArea || ''} ${w.name || ''}`.toLowerCase();
  const out = new Set();
  if (/back|pull|row/.test(t)) out.add('Back');
  if (/bicep|arm|pull/.test(t)) out.add('Biceps');
  if (/chest|push|press/.test(t)) { out.add('Chest'); out.add('Triceps'); }
  if (/tricep/.test(t)) out.add('Triceps');
  if (/shoulder|delt/.test(t)) out.add('Shoulders');
  if (/core|abs/.test(t)) { out.add('Abs'); out.add('Obliques'); }
  if (/lower|leg|glute|squat|dead/.test(t)) ['Quads', 'Glutes', 'Hamstrings'].forEach((m) => out.add(m));
  if (/full/.test(t)) ['Chest', 'Back', 'Quads', 'Glutes', 'Shoulders'].forEach((m) => out.add(m));
  if (/upper/.test(t) && !out.size) ['Chest', 'Back', 'Shoulders'].forEach((m) => out.add(m));
  return [...out];
}

export const canon = (g) => {
  const s = String(g || '').toLowerCase();
  return MUSCLES.find((m) => s.startsWith(m.toLowerCase().slice(0, 4))) || ({ lats: 'Back', traps: 'Back', delts: 'Shoulders', deltoids: 'Shoulders', hams: 'Hamstrings' })[s] || null;
};

export const project = (f, hours) => Object.fromEntries(Object.entries(f).map(([m, v]) => [m, v * Math.exp(-hours / TAU_H)]));
export const hoursToReady = (v) => (v <= READY_AT ? 0 : TAU_H * Math.log(v / READY_AT));

// Fresh (cool grey — Korey: the old natural red muscle tone looked too close to fatigued red) → recovering → fatigued.
const STOPS = [[0, [0x8c, 0x95, 0xa3]], [18, [0x3f, 0x8c, 0xff]], [40, [0x2f, 0xbf, 0x71]], [60, [0xf2, 0xc2, 0x30]], [80, [0xff, 0x8a, 0x3d]], [100, [0xff, 0x3b, 0x4b]]];
export function fatigueRGB(v) {
  v = Math.max(0, Math.min(100, v));
  for (let i = 1; i < STOPS.length; i++) {
    if (v <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
      const t = (v - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * t));
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const fatigueCSS = (v) => `rgb(${fatigueRGB(v).join(',')})`;

