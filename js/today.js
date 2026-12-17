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
    if (opts.length) strength = { group: opts[0].g, reason: `${opts[0].g} muscles are ${opts[0].r}% ready${isFinite(opts[0].d) ? ` and were last trained ${Math.round(opts[0].d)} days ago` : ''}.` };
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
// Ranked Tonal classes for a focus: coach-led first, then (for 70.3 heavy legs) strength-style classes over
// HIIT/burn ones, then newest. `skip` = class ids already offered elsewhere today.
export function pickTonalList(list, done, light, { heavy = false, skip = [] } = {}) {
  if (!Array.isArray(list) || !list.length) return [];
  const doneNames = new Set((done || []).map((w) => w.name));
  const lvl = { BEGINNER: 1, INTERMEDIATE: 2, ADVANCED: 3 };
  const pool = list.filter((w) => !doneNames.has(w.title) && !skip.includes(w.id) && w.min >= (light ? 10 : 22) && w.min <= (light ? 25 : 45));
  // Korey prefers coach-led classes over custom (no-coach) workouts.
  const isClass = (w) => (w.type !== 'Custom' && !/^0{8}-/.test(w.coachId || '')) ? 0 : 1;
  const txt = (w) => `${w.title} ${w.type} ${w.style} ${(w.tags || []).join(' ')} ${w.desc}`.toLowerCase();
  const heavyScore = (w) => (!heavy ? 0 : /hiit|burn|blast|sweat|cardio|tempo|endurance|circuit/.test(txt(w)) ? 2 : /strength|power|heavy|build|foundation|lift/.test(txt(w)) ? 0 : 1);
  pool.sort((a, b) => isClass(a) - isClass(b) || heavyScore(a) - heavyScore(b) || (light ? (lvl[a.level] || 2) - (lvl[b.level] || 2) : 0) || String(b.published).localeCompare(String(a.published)));
  return pool.slice(0, 5);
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
