// Today's plan: one strength session + one cardio session, chosen from
// readiness (Apple Health), muscle fatigue (Tonal + Forge rides) and what was done recently.
const GROUPS = {
  Legs: ['Quads', 'Glutes', 'Hamstrings'],
  Push: ['Chest', 'Shoulders', 'Triceps'],
  Pull: ['Back', 'Biceps'],
  Core: ['Abs', 'Obliques'],
};
const LIB_QUERY = { Legs: 'quads,glutes', Push: 'chest,triceps', Pull: 'back,biceps', Core: 'abs' };
const LIB_OK = {
  Legs: ['Quads', 'Glutes', 'Hamstrings', 'Calves', 'Abs', 'Obliques'],
  Push: ['Chest', 'Shoulders', 'Triceps', 'Abs', 'Obliques'],
  Pull: ['Back', 'Biceps', 'Shoulders', 'Abs', 'Obliques', 'Forearms'],
  Core: ['Abs', 'Obliques'],
};

const daysSince = (t) => (t ? (Date.now() - t) / 864e5 : Infinity);
// Korey's rule: leg strength is non-negotiable, and it will sometimes share a day or sit next to
// cycling and running. Leg days are never skipped or pushed back just because of nearby cardio.

export function buildPlan({ fatigue, readiness, tonalWorkouts, history, location, library, musclesOf }) {
  const status = readiness?.status || 'unknown';
  const ready = (g) => 100 - Math.max(...GROUPS[g].map((m) => fatigue[m] || 0));
  const lastHit = (g) => {
    let t = 0;
    for (const w of tonalWorkouts || []) {
      const ms = musclesOf(w).slice(0, 3);
      if (GROUPS[g].some((m) => ms.includes(m))) t = Math.max(t, Date.parse(w.start));
    }
    return t;
  };
  const legsReady = ready('Legs');
  const why = [];

  // ---- Strength
  let strength;
  const legDayDue = legsReady >= 85 && daysSince(lastHit('Legs')) >= 5 && status !== 'red';
  if (status === 'red') {
    strength = { group: 'Core', light: true, reason: 'Readiness is low — keep strength light: a short core or mobility session.' };
  } else if (legDayDue) {
    strength = { group: 'Legs', reason: `Legs are ${legsReady}% ready and you haven’t had a Tonal leg day in ${isFinite(daysSince(lastHit('Legs'))) ? Math.round(daysSince(lastHit('Legs'))) + ' days' : 'over a month'}. Leg strength keeps muscle while you build distance.` };
  } else {
    const opts = ['Push', 'Pull', 'Core']
      .map((g) => ({ g, r: ready(g), d: daysSince(lastHit(g)) }))
      .filter((o) => o.r >= 80)
      .sort((a, b) => b.d - a.d || b.r - a.r);
    if (opts.length) strength = { group: opts[0].g, reason: `${opts[0].g} muscles are ${Math.round(opts[0].r)}% ready${isFinite(opts[0].d) ? ` and were last trained ${Math.round(opts[0].d)} days ago` : ''}.` };
    else strength = { group: 'Core', reason: 'Upper body is still recovering — core work keeps the day productive without digging deeper.' };
  }
  strength.pick = pickTonal(library?.[strength.group], tonalWorkouts, strength.light);

  // ---- Cardio (bike; Stryd plans your runs)
  const hitch = location === 'hitch';
  const recent = (cat) => Math.min(...(history || []).filter((h) => h.cat === cat).map((h) => daysSince(h.startedAt)), Infinity);
  let cardio;
  if (status === 'red' || legsReady < 40) {
    cardio = { id: 'b-recovery-40', reason: status === 'red' ? 'Your body is run down today — an easy spin helps recovery more than intervals.' : 'Legs are still heavy — keep the ride easy.' };
  } else if (status === 'amber' || status === 'unknown' || legsReady < 60) {
    cardio = { id: hitch ? 'b-ss-hitch-30' : 'b-end-60', reason: status === 'amber' ? 'Readiness is normal — steady aerobic work builds distance without digging a hole.' : 'Steady aerobic work for distance.' };
  } else {
    const rotation = hitch ? [['Sweet Spot', 'b-ss-hitch-30'], ['VO2 Max', 'b-hitch-vo2-25']] : [['Sweet Spot', 'b-ss-3x12'], ['Threshold', 'b-thr-3x10'], ['VO2 Max', 'b-vo2-5x3']];
    rotation.sort((a, b) => recent(b[0]) - recent(a[0]));
    cardio = { id: rotation[0][1], reason: `You’re ${readiness?.score ?? 'well'}${readiness?.score ? '/100' : ''} ready with fresh legs — a quality day. ${rotation[0][0]} is the one you’ve done least recently.` };
  }
  return { status, readiness, strength, cardio, why };
}

export function pickTonal(list, done, light, opts) { return pickTonalList(list, done, light, opts)[0] || null; }
// Ranked Tonal classes for a focus, with variety (Korey: "tonal classes don't need to be repeated too regularly"):
//  • never a class done in the last 28 days, and not one Forge already suggested in the last 7 (other than today's);
//  • coach-led first, then (for 70.3 heavy legs) strength-style over HIIT/burn, then light days by level;
//  • newer classes are preferred only loosely (tiers of 8), because old ones get retired from Tonal;
//  • classes done 4–8 weeks ago or suggested 1–3 weeks ago, and coaches seen lately, sink a little;
//  • ties rotate by day (a stable hash of date + class), so the order changes from day to day but not within a day.
// `skip` = class ids offered elsewhere today; `seen` = { classId: 'YYYY-MM-DD' last suggested }; `day` = today's date.
// `minMin` / `maxMin` (race weeks): Korey's strength floor is 30 min, so classes under ~28 min are left out, and late in
// a race build Forge prefers shorter classes (≤ 35 min) to save the legs for the key cardio sessions.
export function pickTonalList(list, done, light, { heavy = false, skip = [], seen = {}, day = '', minMin = null, maxMin = null } = {}) {
  if (!Array.isArray(list) || !list.length) return [];
  const now = day ? Date.parse(day + 'T12:00:00') : Date.now();
  const ago = (t) => (Number.isFinite(t) ? (now - t) / 864e5 : Infinity);
  const doneAgo = new Map();
  for (const w of done || []) {
    const d = ago(Date.parse(w.start || w.date || ''));
    const k = String(w.name || '').toLowerCase();
    if (!doneAgo.has(k) || d < doneAgo.get(k)) doneAgo.set(k, Number.isFinite(d) ? d : 0);   // undated = treat as recent
  }
  const seenAgo = (w) => (seen[w.id] ? ago(Date.parse(seen[w.id] + 'T12:00:00')) : Infinity);
  const isToday = (w) => !!day && seen[w.id] === day;
  const lvl = { BEGINNER: 1, INTERMEDIATE: 2, ADVANCED: 3 };
  const lo = minMin ?? (light ? 10 : 22), hi = Math.max(lo + 5, maxMin ?? (light ? 25 : 45));
  let fits = list.filter((w) => !skip.includes(w.id) && w.min >= lo && w.min <= hi);
  if (!fits.length && maxMin != null) fits = list.filter((w) => !skip.includes(w.id) && w.min >= lo && w.min <= 45);
  let pool = fits.filter((w) => isToday(w) || ((doneAgo.get(String(w.title).toLowerCase()) ?? Infinity) > 28 && seenAgo(w) > 7));
  if (pool.length < 3) pool = fits.filter((w) => (doneAgo.get(String(w.title).toLowerCase()) ?? Infinity) > 14);   // small library: relax
  if (!pool.length) pool = fits;
  // Korey prefers coach-led classes over custom (no-coach) workouts.
  const isClass = (w) => (w.type !== 'Custom' && !/^0{8}-/.test(w.coachId || '')) ? 0 : 1;
  const txt = (w) => `${w.title} ${w.type} ${w.style} ${(w.tags || []).join(' ')} ${w.desc}`.toLowerCase();
  const heavyScore = (w) => (!heavy ? 0 : /hiit|burn|blast|sweat|cardio|tempo|endurance|circuit/.test(txt(w)) ? 2 : /strength|power|heavy|build|foundation|lift/.test(txt(w)) ? 0 : 1);
  const byNew = [...pool].sort((a, b) => String(b.published).localeCompare(String(a.published)));
  const tier = new Map(byNew.map((w, i) => [w.id, Math.floor(i / 8)]));
  // Coaches suggested or done in the last 2 weeks (by class id → coach).
  const coachOf = new Map(list.map((w) => [w.id, w.coachId]));
  const recentCoach = {};
  for (const [id, d] of Object.entries(seen)) if (ago(Date.parse(d + 'T12:00:00')) <= 14 && d !== day && coachOf.get(id)) recentCoach[coachOf.get(id)] = (recentCoach[coachOf.get(id)] || 0) + 1;
  const hash = (x) => { let h = 2166136261; for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const score = (w) => {
    const dA = doneAgo.get(String(w.title).toLowerCase()) ?? Infinity, sA = seenAgo(w);
    return (isToday(w) ? -1000 : 0) + isClass(w) * 100 + heavyScore(w) * 10 + (light ? ((lvl[w.level] || 2) - 1) * 2 : 0)
      + tier.get(w.id) * 1.5 + (dA <= 56 ? 3 : 0) + (sA <= 21 ? 2 : 0) + Math.min(3, recentCoach[w.coachId] || 0) * 1.2
      + hash(`${day}|${w.id}`) * 2.5;
  };
  const sc = new Map(pool.map((w) => [w.id, score(w)]));
  return pool.sort((a, b) => sc.get(a.id) - sc.get(b.id)).slice(0, 5);
}

// Library candidates per group, cached for a day.
export async function loadLibrary(settings) {
  const KEY = 'forge.tonallib.v3';
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c && Date.now() - c.at < 864e5 && Object.values(c.lib || {}).some((l) => l.length)) return c.lib;
  } catch (e) {}
  const base = settings.relayUrl.replace(/\/+$/, '');
  const lib = {};
  await Promise.all(Object.entries(LIB_QUERY).map(async ([g, q]) => {
    const r = await fetch(`${base}/tonal/library?q=${encodeURIComponent(q)}&min=10&max=50`, { headers: { 'X-Forge-Key': settings.relayKey } });
    const j = await r.json().catch(() => ({}));
    // A failed fetch must not be cached for a day as "no classes" (that left Today saying "pick any workout").
    if (!r.ok || !Array.isArray(j.workouts)) throw new Error(j.error || `Tonal library ${r.status}`);
    lib[g] = (j.workouts || []).filter((w) => !/yoga|mobility|stretch|warm|pilates|barre|recover|boxing|cardio|meditat|flow/i.test(`${w.type} ${w.title}`))
      .filter((w) => w.regions.length && w.regions.every((m) => LIB_OK[g].includes(m)));
  }));
  if (Object.values(lib).some((l) => l.length)) try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), lib })); } catch (e) {}
  return lib;
}
