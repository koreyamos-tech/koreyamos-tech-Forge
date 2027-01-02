// Gym strength engine: picks the day's focus, builds a timed workout for the chosen equipment profile,
// suggests weights from what you've logged, and adjusts the next set from how hard the last one felt.
// Pure functions — no page code — so the same rules run in the app and in tests.
//
// The evidence it follows (summarised in WHY below):
//  • Volume: ~10–20 hard sets per muscle per week; gains keep rising with volume but with diminishing returns
//    (Schoenfeld, Ogborn & Krieger 2017; Pelland et al. 2024/25 meta-regressions). Per-session sets per muscle capped.
//  • Effort: sets ending 0–3 reps short of failure grow muscle about equally; closer to failure costs more fatigue
//    (Refalo et al. 2023; Robinson et al. 2024). Ratings map to reps-in-reserve (Zourdos et al. 2016 RIR scale).
//  • Load: anything from ~5 to 30 reps builds muscle when taken close to failure (Schoenfeld et al. 2017, 2021).
//  • Rest: ~2–3 min on big lifts beats short rest (Schoenfeld et al. 2016; Singer et al. 2024).
//  • Long muscle lengths: exercises that load the stretched muscle tend to grow more (Maeo et al. 2021, 2023; Wolf et al. 2023).
//  • Endurance athletes: heavy 4–6-rep lower-body strength 2×/week improves cycling/running economy
//    (Rønnestad & Mujika 2014; Llanos-Lagos et al. 2024); concurrent training barely blunts size/strength but hurts
//    explosive strength, so plyometrics come first and volume stays modest (Schumann et al. 2022).
//  • Short sessions: pairing non-competing exercises saves time without hurting the work (Robbins et al. 2010).
//  • Variety (Korey: "I don't want the same thing over and over"): planned variation grows and strengthens as well as a
//    fixed menu, while random every-session swaps of the main lifts can cost strength (Fonseca 2014; Kassiano 2022);
//    varying exercises keeps motivation up with no loss of gains (Baz-Valle 2019). So: main lifts ("anchors") stay for
//    a block of 4 GYM weeks (≈ two offshore hitches — Tonal weeks at home don't count) so they can progress, then rotate
//    to another lift of the same pattern; everything else rotates every session. Rep schemes undulate across the week
//    (Williams 2017; Grgic 2017; Moesgaard 2022). The only deload is race week — less volume, same lifts (Bell 2023).
import { nextSet, LEFT } from './nextset.js';
import { EXERCISES, byId, canDo, isLegMove, bodyCore } from './exercises.js';

export const MUSCLES = ['Chest', 'Shoulders', 'Back', 'Biceps', 'Triceps', 'Forearms', 'Abs', 'Obliques', 'Glutes', 'Quads', 'Hamstrings', 'Calves'];

export const GOALS = {
  muscle: { label: 'Build muscle', big: { rep: [6, 10], rir: 2, sets: 3, rest: 150 }, compound: { rep: [8, 12], rir: 2, sets: 3, rest: 120 }, iso: { rep: [10, 15], rir: 1, sets: 3, rest: 75 }, weekly: 14, weeklyMax: 20, perSession: 8 },
  strength: { label: 'Strength', big: { rep: [3, 6], rir: 2, sets: 4, rest: 210 }, compound: { rep: [5, 8], rir: 2, sets: 3, rest: 150 }, iso: { rep: [8, 12], rir: 2, sets: 2, rest: 75 }, weekly: 10, weeklyMax: 16, perSession: 8 },
  tri: { label: '70.3', big: { rep: [4, 6], rir: 2, sets: 3, rest: 180 }, compound: { rep: [6, 10], rir: 2, sets: 3, rest: 120 }, iso: { rep: [10, 15], rir: 2, sets: 2, rest: 60 }, weekly: 8, weeklyMax: 14, perSession: 6 },
  endurance: { label: 'Endurance', big: { rep: [4, 6], rir: 2, sets: 3, rest: 180 }, compound: { rep: [6, 10], rir: 2, sets: 3, rest: 120 }, iso: { rep: [10, 15], rir: 2, sets: 2, rest: 60 }, weekly: 8, weeklyMax: 14, perSession: 6 },
};

export const SPLITS = {
  full: { label: 'Full body', muscles: ['Quads', 'Glutes', 'Hamstrings', 'Chest', 'Back', 'Shoulders'],
    slots: ['squat', 'hpush', 'vpull|hpull', 'hinge', 'vpush', 'hpull|vpull', 'lunge', 'lateral', 'biceps', 'triceps', 'core', 'calf'] },
  upper: { label: 'Upper body', muscles: ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps'],
    slots: ['hpush', 'vpull', 'vpush|hpush', 'hpull', 'lateral', 'biceps', 'triceps', 'fly', 'reardelt', 'core'] },
  // One leg workout, always weighted (Korey, Jan 1 2027: "Get rid of legs b and legs a workouts. I want just legs"): a heavy squat and hinge, then one leg at a time, hamstrings or hips, calves and core.
  lower: { label: 'Legs', muscles: ['Quads', 'Glutes', 'Hamstrings', 'Calves'],
    slots: ['squat', 'hinge', 'lunge', 'hamcurl|hips', 'calf', 'quadiso|hips', 'core', 'calf|hips'] },
  push: { label: 'Push', muscles: ['Chest', 'Shoulders', 'Triceps'],
    slots: ['hpush', 'vpush', 'hpush', 'lateral', 'triceps', 'fly', 'triceps', 'core'] },
  pull: { label: 'Pull', muscles: ['Back', 'Biceps'],
    slots: ['vpull', 'hpull', 'vpull|hpull', 'reardelt', 'biceps', 'biceps', 'core', 'carry'] },
};
// Plans, places and sessions saved before Jan 2027 say lowerA / lowerB (Legs A and Legs B): both are Legs now.
export const splitKey = (k) => (k === 'lowerA' || k === 'lowerB' ? 'lower' : k);

// Rep schemes by day on the 70.3 / endurance goals — undulating across the week instead of one scheme every day.
export const SCHEMES = {
  heavy: { label: 'Heavy', big: { rep: [4, 6], rir: 2, sets: 3, rest: 180 }, compound: { rep: [5, 6], rir: 2, sets: 3, rest: 150 }, iso: { rep: [8, 12], rir: 2, sets: 2, rest: 75 } },
  strhyp: { label: 'Strength + size', big: { rep: [6, 8], rir: 2, sets: 3, rest: 150 }, compound: { rep: [6, 10], rir: 2, sets: 3, rest: 120 }, iso: { rep: [10, 15], rir: 1, sets: 2, rest: 60 } },
  hyp: { label: 'Size', big: { rep: [8, 12], rir: 2, sets: 3, rest: 120 }, compound: { rep: [8, 12], rir: 2, sets: 3, rest: 90 }, iso: { rep: [12, 15], rir: 1, sets: 2, rest: 60 } },
};
// How long the rests are (Korey, Jan 1 2027: "Rest times are a touch too long for me"): prefs.restK takes that share of every rest between sets, to the
// next 5 s and never under 45. The time it saves goes into sets, so the workout still lasts what it says.
export const RESTS = [[1, 'Full'], [0.83, 'A bit shorter'], [0.7, 'Short']];
export const cutRest = (s, k = 1) => (!s || !k || k === 1 ? s : Math.max(Math.min(s, 45), Math.round((s * k) / 5) * 5));
const cutTiers = (t, k) => (!k || k === 1 ? t : { ...t, ...Object.fromEntries(['big', 'compound', 'iso'].map((x) => [x, { ...t[x], rest: cutRest(t[x].rest, k) }])) });
export const restsOf = (goal, split, k) => { const t = cutTiers((goal === 'tri' || goal === 'endurance') && SCHEMES[SPLIT_SCHEME[split]] || GOALS[goal], k); return [t.big.rest, t.compound.rest, t.iso.rest]; };
export const SPLIT_SCHEME = { lower: 'heavy', pull: 'strhyp', push: 'hyp', upper: 'strhyp' };

// Blocks count GYM weeks, not calendar weeks: Korey is two weeks offshore (gym) then two weeks home (Tonal), so a
// calendar block would split across Tonal stints. A gym week = a week (Mon–Sun) with 2+ gym sessions. Four gym weeks
// (≈ two hitches) make a block — main lifts hold for the block, then rotate. Home weeks don't move the count, so each
// hitch picks up where the last one stopped. No scheduled deload weeks (Korey: not until the week before the race) —
// see `raceWeek` in buildWorkout; a low-readiness day still gets a lighter session (`easy`).
const weekKey = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
export function blockOf(sessions = [], now = Date.now()) {
  const cur = weekKey(now), per = new Map();
  for (const s of sessions) { const k = weekKey(s.startedAt); if (k < cur) per.set(k, (per.get(k) || 0) + 1); }
  const idx = [...per.values()].filter((n) => n >= 2).length;
  return { n: Math.floor(idx / 4), week: (idx % 4) + 1, gymWeeks: idx };
}

export const WHY = [
  ['Sets per week', '10–20 hard sets per muscle per week. More keeps helping, with diminishing returns — Forge aims for the middle and stops adding once a muscle has had its week (Schoenfeld 2017; Pelland 2024/25).'],
  ['How hard', 'Finish most sets with 1–3 reps left. Going all the way to failure grows about the same muscle but costs more recovery (Refalo 2023; Robinson 2024). After each set you tell Forge how many more you could have done: that is how it knows.'],
  ['Reps', 'Anything from about 5 to 30 reps builds muscle when it’s close to failure. Big lifts sit at 6–10, isolation at 10–20 so joints stay happy (Schoenfeld 2017, 2021).'],
  ['Rest', 'Full is 2 to 3 minutes on big lifts and 60 to 90 s on small ones. “A bit shorter” takes a sixth off, which costs next to nothing, and the time goes into sets. Much shorter on squats and presses costs reps and growth (Schoenfeld 2016; Singer 2024). No supersets: finish one exercise before moving to the next, so you hold one spot in a small gym.'],
  ['Exercise choice', 'Exercises that load the muscle at a long length — RDLs, deep split squats, overhead triceps, incline curls, cable flyes, seated curls — are preferred (Maeo 2021, 2023; Wolf 2023).'],
  ['Endurance', 'Heavy 4–6-rep leg strength twice a week improves cycling and running economy without adding bulk (Rønnestad & Mujika 2014; Llanos-Lagos 2024). Jumps go first while you’re fresh and volume stays modest (Schumann 2022). No HIIT circuits in the gym — there’s no room offshore.'],
  ['Variety', 'Main lifts stay the same for a 4-week block so you can add weight, then switch to another lift of the same kind; everything else changes every session, both leg days keep the same main lifts with other lifts around them, and the same session never repeats within 6 weeks. Blocks count gym weeks only (about two hitches) — Tonal weeks at home don’t use them up, so each hitch carries on where the last stopped. Each day has its own rep scheme (legs 4–6 reps, pulls 6–8, pushes 8–12), and the only lighter week is the one before your race — fewer sets, same lifts; strength never stops (Fonseca 2014; Kassiano 2022; Baz-Valle 2019; Grgic 2017; Bell 2023).'],
  ['70.3', 'Heavy legs twice a week — 3 × 4–6 reps of squats, deadlifts/RDLs and split squats, 2 reps left in the tank — makes cycling and running cheaper (better economy) without adding bulk (Rønnestad & Mujika 2014; Blagrove 2018; Llanos-Lagos 2024). Jumps go first while fresh. Upper days lean on pulling (rows, pull-ups, pulldowns) for the swim and on core for holding position on the bike and late in the run. Lift after the endurance session, or 6 h+ apart, and keep heavy legs 48 h away from the long ride and long run.'],
  ['Weights', 'After each set: how many more could you have done? 2 left: the same again. 1 left: same weight, a rep fewer, because the next set is harder. 3+: one small step up — or more reps when the next weight up is too big a jump, which works as well (Plotkin 2022; Chaves 2024) — and bigger steps when you keep saying 3+. Nothing left takes a rep or two off, or 4% of the weight at the bottom of the range, and every rep you couldn’t do takes another 4% (Helms 2018). The scale stops at 3+ because close to the end people judge it to within a rep, further away they don’t (Refalo 2023; Zourdos 2021). Your sets also give an estimated max, and the next workout starts from that.'],
];

// After every set: how many more reps he could have done — 0, 1, 2 or 3+ (Korey, Dec 28 2026: "ask how many more reps could
// have been done in a one, two, 3+ format"), stored as `left` (3 = 3+). Reps he couldn't do: `goal` = what was planned,
// `reps` = what he got, `left` 0. `rating` stays beside it (max / right / easy): the words of older sessions, and what the
// progression rules below read.
export const LEFTS = [['0', 'nothing left'], ['1', 'one more'], ['2', 'two more'], ['3+', 'three or more']];
export const LEFTS_S = [['0 s', 'nothing left'], ['5 s', '5 s more'], ['10 s', '10 s more'], ['15+ s', '15 s or more']];
export const rateOf = (left, target = 2) => (left === 0 ? 'max' : left === 3 && target < 3 ? 'easy' : 'right');      // 3 left wanted (easy day, power): 3+ is right
// Older sessions: No more / Just right / Easy / Super easy, and before that good / hard / fail.
export const RATINGS = [['max', 'No more'], ['right', 'Just right'], ['easy', 'Easy'], ['xeasy', 'Super easy']];
const RIR = { max: 0, right: 2, easy: 4.5, xeasy: 7, good: 2.5, hard: 0.5, fail: 0 };
export const rateKey = (r) => ({ good: 'right', hard: 'max', fail: 'max' }[r] || r || 'right');
export const rateLabel = (r) => (RATINGS.find((x) => x[0] === rateKey(r)) || RATINGS[1])[1];
export const leftKey = (x) => x.left ?? { max: 0, right: 2, easy: 3, xeasy: 3 }[rateKey(x.rating)] ?? 2;
export const leftIn = (x) => (x.left != null ? LEFT[x.left] ?? 2 : RIR[x.rating] ?? 2);      // reps left, for the estimated max
export const missed = (x) => x.left === 0 && x.goal > x.reps;
// A watch set he gave no answer for: counted as 2 left, but not shown as if he had said so.
export const noAnswer = (x) => x.left == null && (!!x.na || x.ans === false || (!!x.watch && !x.ans));
export function setLabel(ex, x) {
  if (noAnswer(x)) return '';
  if (x.left == null) return rateLabel(x.rating);
  return missed(x) ? `${x.reps} of ${x.goal}` : `${(ex?.timed ? LEFTS_S : LEFTS)[x.left]?.[0] ?? '2'} left`;
}
const isMax = (x) => rateKey(x.rating) === 'max';
const isEasy = (x) => rateKey(x.rating) === 'easy' || rateKey(x.rating) === 'xeasy';
const isXeasy = (x) => rateKey(x.rating) === 'xeasy';
// With reps left known, the last (most tired) set at the working weight decides; older ratings count over all of them.
const lastOf = (l) => l[l.length - 1];
const heldUp = (l) => (lastOf(l).left != null ? !isMax(lastOf(l)) && !l.some(missed) : !l.some(isMax));
// Reps to build on: the lowest of the sets — but when he went up from set to set, what he did last.
const baseReps = (l) => { const z = lastOf(l), low = Math.min(...l.map((x) => x.reps)); return z.left != null && z.reps > l[0].reps ? z.reps - (z.left === 3 ? 0 : 1) : low; };
const wasEasy = (l) => (lastOf(l).left != null ? isEasy(lastOf(l)) : l.some(isEasy));

export const DEFAULT_EQUIP = ['dumbbells', 'bench', 'incline', 'barbell', 'rack', 'ghd', 'cable', 'pullup'];
// Someone's own gym (mix-ui.js): everything a normal gym has; they untick what theirs doesn't.
export const ownPlace = (startK = 1) => ({ id: 'own', name: 'Gym', equipment: [...DEFAULT_EQUIP].filter((e) => e !== 'ghd'), minutes: 45, dbMin: 5, dbMax: 75, dbStep: 5, cableStep: 10, barStep: 5, kb: [18, 26, 35, 44, 53, 62, 70], dbFirst: false, startK });
export function defaultState() {
  const p = (id, name) => ({ id, name, equipment: [...DEFAULT_EQUIP], minutes: 45, dbMin: 5, dbMax: 100, dbStep: 5, cableStep: 10, barStep: 5, kb: [18, 26, 35, 44, 53, 62, 70] });
  return { v: 1, profiles: [p('days', 'Offshore · days'), p('nights', 'Offshore · nights')], profilesAt: 0, activeProfile: 'days',
    prefs: { goal: 'muscle', exclude: [], favorite: [] }, prefsAt: 0, sessions: [] };
}

// ---------------------------------------------------------------- history → stats
const DAY = 864e5;
export const share = (s) => (s >= 0.9 ? 1 : s >= 0.5 ? 0.5 : 0);   // fractional set counting
export function workingSets(session) {
  const out = [];
  for (const b of session.blocks || []) for (const it of b.items) for (const s of it.done || []) if (s && !s.warmup && s.reps > 0) out.push([it.ex, s]);
  return out;
}
export function muscleSets(session) {
  const m = {};
  for (const [id, s] of workingSets(session)) {
    const ex = byId[id]; if (!ex) continue;
    for (const [k, v] of Object.entries(ex.muscles)) if (share(v)) m[k] = (m[k] || 0) + share(v);
  }
  return m;
}
export function weekSets(sessions, now = Date.now()) {
  const m = Object.fromEntries(MUSCLES.map((k) => [k, 0]));
  for (const s of sessions) if (now - s.startedAt < 7 * DAY) for (const [k, v] of Object.entries(muscleSets(s))) m[k] += v;
  return m;
}

// Load actually moved, for the estimate (per hand for dumbbells, bodyweight share for bodyweight lifts).
export function effLoad(ex, w, bodyLb) {
  if (ex.load === 'bw') return (ex.bw || 0.6) * bodyLb;
  if (ex.load === 'bwplus') return (ex.bw || 0.9) * bodyLb + (w || 0);
  return w || 0;
}
const e1rm = (load, reps, rir) => load * (1 + (reps + rir) / 30);   // Epley with reps in reserve
const loadFor = (est, reps, rir) => est / (1 + (reps + rir) / 30);
const repsFor = (est, load, rir) => Math.floor(30 * (est / load - 1) - rir);

export function exerciseStats(sessions, bodyLb) {
  const st = {};
  const sorted = [...sessions].sort((a, b) => a.startedAt - b.startedAt);
  for (const s of sorted) {
    const per = {};
    for (const [id, set] of workingSets(s)) {
      const ex = byId[id]; if (!ex) continue;
      const e = ex.timed ? null : e1rm(effLoad(ex, set.w, bodyLb), set.reps, leftIn(set));
      (per[id] ||= { t: s.startedAt, best: 0, sets: [] }).sets.push(set);
      if (e && e > per[id].best) per[id].best = e;
    }
    for (const [id, p] of Object.entries(per)) (st[id] ||= { hist: [] }).hist.push(p);
  }
  for (const [id, x] of Object.entries(st)) {
    const h = x.hist.filter((p) => p.best > 0);
    const last = x.hist[x.hist.length - 1];
    x.lastT = last.t; x.lastSets = last.sets; x.count = x.hist.length;
    if (h.length) {
      const latest = h[h.length - 1].best, prev = h.slice(-3, -1).map((p) => p.best);
      x.est = prev.length ? 0.65 * latest + 0.35 * (prev.reduce((a, b) => a + b, 0) / prev.length) : latest;
      if (Date.now() - h[h.length - 1].t > 21 * DAY) x.est *= 0.95;   // a few weeks off: start a little lighter
      x.best = Math.max(...h.map((p) => p.best));
      x.prevBest = h.length > 1 ? Math.max(...h.slice(0, -1).map((p) => p.best)) : null;
    }
  }
  return st;
}

// ---------------------------------------------------------------- weights
export function stepOf(ex, profile) {
  if (ex.load === 'bb') return profile.barStep || 5;
  if (ex.load === 'cable' || ex.load === 'machine') return profile.cableStep || 10;
  if (ex.load === 'kb') return 9;
  return profile.dbStep || 5;
}
// The weights there are for this lift: for nextSet, and sent to the watch.
export function weightsOf(ex, profile) {
  const step = stepOf(ex, profile);
  if (ex.load === 'kb') return { step, list: profile.kb?.length ? profile.kb : [18, 26, 35, 44, 53, 62, 70] };
  if (ex.load === 'bb') return { step, min: 45 };
  if (ex.load === 'db' || ex.load === 'db1') return { step, min: profile.dbMin || 5, max: profile.dbMax || 100 };
  return ex.load === 'bwplus' ? { step, min: 0, max: profile.dbMax || 100 } : { step, min: step };
}
export function roundW(ex, w, profile, dir = 0) {
  if (ex.load === 'bw') return 0;
  if (ex.load === 'kb') {
    const list = profile.kb?.length ? profile.kb : [18, 26, 35, 44, 53, 62, 70];
    return list.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
  }
  const step = stepOf(ex, profile);
  let r = (dir < 0 ? Math.floor : dir > 0 ? Math.ceil : Math.round)(w / step) * step;
  if (ex.load === 'bb') r = Math.max(45, r);
  else if (ex.load === 'db' || ex.load === 'db1') r = Math.min(profile.dbMax || 100, Math.max(profile.dbMin || 5, r));
  else if (ex.load === 'bwplus') r = Math.max(0, Math.min(profile.dbMax || 100, r));
  else r = Math.max(step, r);
  return r;
}
export function bump(ex, w, profile, steps) {
  if (ex.load === 'kb') {
    const list = profile.kb?.length ? profile.kb : [18, 26, 35, 44, 53, 62, 70];
    const i = list.indexOf(roundW(ex, w, profile));
    return list[Math.max(0, Math.min(list.length - 1, i + steps))];
  }
  return roundW(ex, (w || 0) + steps * stepOf(ex, profile), profile);
}

// ---- Learning when to push (Korey: "After so many just rights the app needs to learn when to push").
// Just right on every set at the same weight, session after session, means the weight isn't moving: after `after`
// such sessions Forge adds a step before the top of the rep range — but only when the estimate says he can still do
// the bottom of the range at the new weight (within one rep of it — so a 10 → 15 lb jump on a small lift waits for more reps), never on an
// easy/deload day, and not from bodyweight to the first added plate. `after` (2–4) is learned from how Korey's own
// weight increases went (all exercises, last 8 weeks — a push = a working weight above the last 3 sessions, each
// ≤ 21 days apart; it held unless a set at the new weight was No more or the next session dropped back below it):
// pushes that hold → 2 (also with too little history to judge); about half failing → 3; most failing → 4.
const topW = (sets) => Math.max(0, ...(sets || []).filter((x) => x.reps > 0).map((x) => x.w || 0));
const pushMemo = new WeakMap();
export function pushRecord(stats, now = Date.now()) {
  if (!stats) return { held: 0, failed: 0, after: 2 };
  const memo = pushMemo.get(stats);
  if (memo && Math.abs(memo.now - now) < 36e5) return memo.r;
  let held = 0, failed = 0;
  for (const [id, x] of Object.entries(stats)) {
    const ex = byId[id]; if (!ex || ex.timed || ex.load === 'bw') continue;
    const h = x.hist || [];
    for (let i = 1; i < h.length; i++) {
      if (now - h[i].t > 56 * DAY || h[i].t - h[i - 1].t > 21 * DAY) continue;
      const w1 = topW(h[i].sets);
      let before = 0;
      for (let j = i - 1; j >= Math.max(0, i - 3) && h[j + 1].t - h[j].t <= 21 * DAY; j--) before = Math.max(before, topW(h[j].sets));
      if (!(w1 > before) || before <= 0) continue;                // not a new working weight (or back from a lighter day)
      const next = h[i + 1] && h[i + 1].t - h[i].t <= 21 * DAY ? topW(h[i + 1].sets) : null;
      if (h[i].sets.filter((x) => (x.w || 0) === w1).some(isMax) || (next != null && next < w1)) failed++; else held++;
    }
  }
  const n = held + failed, rate = n ? held / n : 1;
  const after = n < 3 || rate >= 0.75 ? 2 : rate > 0.4 ? 3 : 4;
  const r = { held, failed, after };
  pushMemo.set(stats, { now, r });
  return r;
}
// Sessions in a row (newest back, ≤ 21 days apart) at weight w with every working set at w rated Just right (or not
// rated) and at least `lo` reps.
export function rightStreak(hist, w, lo) {
  let n = 0;
  for (let i = (hist || []).length - 1; i >= 0; i--) {
    const p = hist[i], at = p.sets.filter((x) => x.reps > 0 && (x.w || 0) === w);
    if (topW(p.sets) !== w || !at.length || at.some((x) => isMax(x) || isEasy(x) || x.reps < lo)) break;
    if (i < hist.length - 1 && hist[i + 1].t - p.t > 21 * DAY) break;
    n++;
  }
  return n;
}

// Weight and reps for a set aiming at `rir` reps in reserve within [lo, hi].
export function suggest(ex, lo, hi, rir, stats, profile, bodyLb, opts = {}) {
  const x = suggestAny(ex, lo, hi, rir, stats, profile, bodyLb, opts);
  // The GHD's hip and back extensions are leg work, so never with body weight alone: a dumbbell from the first set.
  if (ex.load !== 'bwplus' || !isLegMove(ex) || x.w > 0) return x;
  if (stats[ex.id]?.est) return { ...x, w: stepOf(ex, profile) };      // done with body weight before: the smallest one on top
  return { ...x, w: Math.max(stepOf(ex, profile), roundW(ex, (ex.start || 0.1) * bodyLb * 0.9 * (profile?.startK || 1), profile, -1)) };
}
function suggestAny(ex, lo, hi, rir, stats, profile, bodyLb, { noPush = false } = {}) {
  const s = stats[ex.id];
  if (ex.timed) {
    // The hardest-rated set decides: a hold that ran out on the second set isn't made longer or heavier.
    const last = s?.lastSets && (s.lastSets.find(isMax) || s.lastSets.find((x) => !isEasy(x)) || s.lastSets[0]);
    if (last && isMax(last)) { const down = last.reps < lo && ex.load !== 'bw'; return { w: down ? bump(ex, last.w, profile, -1) : last.w || 0, reps: Math.max(Math.min(lo, 20), Math.min(hi, last.reps - (down || last.left != null ? 0 : 5))), why: 'down' }; }
    if (last && noPush) return { w: last.w || 0, reps: Math.min(last.reps, hi + 20), why: 'hold' };
    const dS = last ? (isXeasy(last) ? 20 : isEasy(last) ? 10 : 0) : 0;
    // Just right: 5 s longer each time; at the top, a loaded hold gets heavier and a bodyweight one keeps growing (to +20 s).
    if (last && ex.load !== 'bw' && last.reps + dS >= hi && bump(ex, last.w, profile, 1) > last.w) return { w: bump(ex, last.w, profile, isXeasy(last) ? 2 : 1), reps: Math.round((lo + hi) / 2), why: 'up' };
    const secs = last ? Math.min(hi + 20, last.reps + (dS || 5)) : Math.round((lo + hi) / 2);
    const w = ex.load === 'bw' ? 0 : last ? last.w : roundW(ex, (ex.start || 0.2) * bodyLb * (profile?.startK || 1), profile, -1);
    return { w, reps: Math.max(10, secs), fresh: !s };
  }
  const mid = Math.round((lo + hi) / 2);
  if (!s?.est) {
    if (ex.load === 'bw' || ex.load === 'bwplus') return { w: 0, reps: mid, fresh: true };
    return { w: roundW(ex, (ex.start || 0.2) * bodyLb * 0.9 * (profile?.startK || 1), profile, -1), reps: mid, fresh: true };
  }
  // Double progression from last time: same weight with one more rep until the top of the range, then more weight.
  const all = s.lastSets?.filter((x) => x.reps > 0) || [];
  let lw = all.length ? Math.max(...all.map((x) => x.w || 0)) : 0;
  // Nothing left (or reps missed) on every set at the top weight, and he finished lighter with reps left: that weight counts.
  if (all.length && lastOf(all).left > 0 && (lastOf(all).w || 0) < lw && all.filter((x) => (x.w || 0) === lw).every((x) => x.left === 0)) lw = lastOf(all).w || 0;
  const last = all.filter((x) => (x.w || 0) === lw);          // judge progress on the working weight
  const recentEnough = Date.now() - s.lastT < 21 * DAY;
  if (last.length && recentEnough && ex.load !== 'bw') {
    const implied = loadFor(s.est, Math.round((lo + hi) / 2), rir) - (ex.load === 'bwplus' ? effLoad(ex, 0, bodyLb) : 0);
    const sameRange = (last[0].reps >= lo - 2 || last[0].left != null) && last[0].reps <= hi + (last[0].left != null ? 8 : 3);
    if (sameRange && (lw === 0 ? implied < stepOf(ex, profile) * 2 : Math.abs(implied - lw) / (ex.load === 'bwplus' ? effLoad(ex, lw, bodyLb) : lw) < 0.35)) {
      const ok = heldUp(last), xeasy = last.some(isXeasy), easy = wasEasy(last), told = lastOf(last).left != null;
      const topped = last.every((x) => x.reps >= hi);
      const r0 = baseReps(last);
      // Bigger moves from the ratings: Super easy → 2–3 steps (or what the estimate says, up to +25%),
      // Easy → 1–2 steps, Just right at the top of the range → 1 step, otherwise one more rep.
      if (ok && (xeasy || easy || topped)) {
        const steps = xeasy ? (topped ? 3 : 2) : easy ? (topped ? 2 : 1) : 1;
        let w = bump(ex, lw, profile, steps);
        // One step is a huge jump on very light weights (5 → 10 lb): build extra reps first, and never double on Just right.
        const next = bump(ex, lw, profile, 1), big = lw > 0 && ex.load !== 'bwplus' ? next / lw : 1;
        // 3+ on the last set too: the same rule as after a set — but rested, so a weight step is fine; more for each 3+ in a row.
        if (told && easy) {
          let run = 0; for (let k = last.length - 1; k >= 0 && last[k].left === 3; k--) run++;
          const n = nextSet({ w: lw, reps: r0, left: 3, run: big > 1.1 ? run - 1 : run, lo, hi, base: ex.load === 'bwplus' ? effLoad(ex, 0, bodyLb) : 0, target: 2, o: weightsOf(ex, profile) });
          // No more reps to add and still 3+ three workouts running: the big step after all — except tiny cuff lifts (`tiny`), which stay light.
          const ready = n.why === 'reps' && n.reps <= r0 && !ex.tiny && next > lw && (s.hist || []).slice(-3).filter((p) => p.sets.length && p.sets.every((x) => (x.w || 0) === lw && x.left === 3)).length === 3;
          return ready ? { w: next, reps: lo, why: 'up' } : { w: n.w, reps: n.reps, why: n.why === 'up' ? 'up' : 'rep' };
        }
        // The top of the range, but the next weight up would land under it (20 → 25 lb curls: up and back down every other workout).
        if (told && lw > 0 && next > lw && repsFor(s.est, effLoad(ex, next, bodyLb), 1) < lo) return { w: lw, reps: Math.min(hi + 5, r0 + 1), why: 'rep' };
        if (lw > 0 && next <= lw) return { w: lw, reps: Math.min(hi + 5, r0 + (xeasy ? 3 : easy ? 2 : 1)), why: 'rep' };   // heaviest there is: more reps
        if (big > 1.3) {
          w = next;
          // After three sessions at the extra reps take the step anyway — except tiny cuff lifts (`tiny`), which stay light.
          const ready = (s.hist || []).slice(-3).filter((p) => p.sets.length && p.sets.every((x) => (x.w || 0) === lw && x.reps >= hi + 3 && !isMax(x))).length === 3;
          if (!easy && !xeasy && (r0 < hi + 3 || (big > 1.5 && (ex.tiny || !ready)))) return { w: lw, reps: Math.min(hi + 3, r0 + 1), why: 'rep' };
        } else if (xeasy && lw > 0) w = Math.min(Math.max(w, roundW(ex, implied, profile, -1)), roundW(ex, lw * 1.25, profile, -1));
        return { w, reps: Math.max(lo, Math.min(hi, repsFor(s.est, effLoad(ex, w, bodyLb), rir), hi - 2)), why: 'up' };
      }
      // Just right again and again at this weight: push (when, learned from how earlier pushes went).
      const streak = rightStreak(s.hist, lw, lo), { after } = pushRecord(stats);
      if (ok && !noPush && lw > 0 && streak >= after && r0 >= lo) {
        const w = bump(ex, lw, profile, 1), can = repsFor(s.est, effLoad(ex, w, bodyLb), rir);
        if (w > lw && can >= lo - 1) return { w, reps: Math.max(lo, Math.min(hi, r0, can)), why: 'push', note: `${streak} session${streak > 1 ? 's' : ''} at ${lw} lb with reps left` };
      }
      if (ok) return { w: lw, reps: Math.max(lo, Math.min(hi, r0 + 1)), why: 'rep' };
      // Under the range — with reps left known, only when the first set already was: a rep missed on a tired last set is no reason
      // to go lighter next time (it went down a step and straight back up).
      if (r0 < lo && told && last[0].reps < lo && last[0].left === 0) {
        const n = nextSet({ w: lw, reps: last[0].reps, goal: last[0].goal || 0, left: 0, lo, hi, base: ex.load === 'bwplus' ? effLoad(ex, 0, bodyLb) : 0, target: 2, o: weightsOf(ex, profile) });
        return { w: n.w, reps: n.reps, why: 'down' };
      }
      if (r0 < lo && (!told || last[0].reps < lo)) return { w: bump(ex, lw, profile, r0 < lo - 2 ? -2 : -1), reps: lo, why: 'down' };
      // Reps missed at this weight two sessions running: a little lighter, then build again.
      const back = s.hist?.[s.hist.length - 2];
      if (last.some(missed) && back && s.lastT - back.t < 21 * DAY && back.sets.some((x) => (x.w || 0) === lw && missed(x)) && bump(ex, lw, profile, -1) < lw) {
        const w = Math.min(bump(ex, lw, profile, -1), roundW(ex, lw * 0.95, profile));
        return { w, reps: Math.max(lo, Math.min(hi, repsFor(s.est, effLoad(ex, w, bodyLb), rir))), why: 'down' };
      }
      return { w: lw, reps: Math.max(lo, Math.min(hi, told && last.some(missed) ? Math.max(r0, last[0].reps - (last[0].left >= 2 ? 0 : 1)) : r0)), why: 'hold' };
    }
  }
  if (ex.load === 'bw' || ex.load === 'bwplus') {
    const base = effLoad(ex, 0, bodyLb);
    const r0 = repsFor(s.est, base, rir);
    if (ex.load === 'bwplus' && r0 > hi + 2) {
      const w = roundW(ex, loadFor(s.est, mid, rir) - base, profile, -1);
      return { w, reps: Math.max(lo, Math.min(hi, repsFor(s.est, base + w, rir))) };
    }
    const lastR = last.length && recentEnough ? baseReps(last) : null;
    if (lastR != null && ex.load === 'bw') {
      const ok = heldUp(last), add = last.some(isXeasy) ? 4 : wasEasy(last) ? 2 : 1;
      // Jumps stay short and fast; other bodyweight lifts stop a little above the range (then it's time for a harder one).
      const top = ex.pattern === 'power' ? hi : hi + 5;
      return { w: 0, reps: Math.max(1, Math.min(top, ok ? lastR + add : lastR < lo ? lastR - 1 : lastR)), why: ok && lastR < top ? 'rep' : 'hold' };
    }
    return { w: 0, reps: Math.max(Math.max(1, lo - 3), Math.min(hi + 5, r0)) };
  }
  const w = roundW(ex, loadFor(s.est, mid, rir), profile, -1);
  const reps = Math.max(lo, Math.min(hi, repsFor(s.est, effLoad(ex, w, bodyLb), rir)));
  return { w, reps };
}

// After a logged set: weight and reps for the remaining sets of that exercise (the rule and its reasons: nextset.js).
export function adjustAfter(ex, item, set, profile, bodyLb) {
  const { lo, hi } = item;
  if (ex.pattern === 'power') return { w: set.w || 0, reps: set.reps, note: '' };      // jumps stay short and fast
  const k = (item.done || []).indexOf(set), bw = ex.load === 'bw', w = set.w || 0;
  let run = rateKey(set.rating) === 'xeasy' ? 1 : 0; for (let j = k - 1; j >= 0 && item.done[j]?.left === 3; j--) run++;
  const n = nextSet({ w, reps: set.reps, goal: set.goal || 0, left: leftKey(set), run, fresh: !!item.fresh && !(item.done || []).slice(0, Math.max(0, k)).some((x) => x?.left === 0), lo, hi,
    base: ex.load === 'bwplus' ? effLoad(ex, 0, bodyLb) : 0, target: item.rir ?? 2, bw, timed: !!ex.timed, o: weightsOf(ex, profile) });
  const u = ex.timed ? ' s' : '', d = n.reps - set.reps, reps = (x) => (ex.timed ? `${x} s` : `${x} rep${x === 1 ? '' : 's'}`), left = ex.timed ? '15 s or more left' : '3 or more left';
  const got = n.miss ? `you got ${set.reps}${u} of ${set.goal}` : leftKey(set) === 0 ? 'nothing left on that one' : `you had ${leftKey(set)} left`;
  const note = n.why === 'up' ? `+${n.w - w} lb${n.reps < set.reps ? `, ${reps(n.reps)}` : ''} — ${leftKey(set) === 3 ? `you had ${left}` : 'you’re above the rep range'}`
    : n.why === 'reps' ? (d > 0 ? `+${reps(d)} — you had ${left}${!bw && !ex.timed && w > 0 ? (bump(ex, w, profile, 1) > w ? ', and the next weight up is too big a jump' : ', and there is no heavier one') : ''}` : '')
      : n.why === 'less' ? `${bw ? '' : 'same weight, '}${reps(n.reps)} — ${got}`
        : n.why === 'down' ? `−${w - n.w} lb${n.reps !== (set.goal || set.reps) ? `, ${reps(n.reps)}` : ''} — ${got}` : '';
  return { w: n.w, reps: n.reps, note };
}

// ---------------------------------------------------------------- choosing the focus
// noLegs: why the legs wait today ('Legs is planned for tomorrow') → upper body only.
export function chooseSplit({ fatigue = {}, sessions = [], goal = 'muscle', minutes = 45, status, legDaysAgo, noLegs = '' }) {
  const cfg = GOALS[goal];
  const wk = weekSets(sessions);
  const ready = (m) => Math.max(0, 100 - (fatigue[m] || 0));
  const need = (m) => Math.max(0.08, Math.min(1, (cfg.weekly - (wk[m] || 0)) / cfg.weekly));
  const last = [...sessions].sort((a, b) => b.startedAt - a.startedAt)[0];
  if (status === 'red') return noLegs ? { split: 'upper', easy: true, reason: `Readiness is low, so this is a lighter session — upper body, since ${noLegs}.` } : { split: 'full', easy: true, reason: 'Readiness is low, so this is a lighter full-body session — fewer sets, more reps left in the tank.' };
  const legsReady = Math.min(ready('Quads'), ready('Glutes'), ready('Hamstrings'));
  if (!noLegs && legsReady >= 85 && (legDaysAgo ?? 99) >= 5) {
    return { split: minutes <= 25 ? 'full' : 'lower', reason: `Legs are ${Math.round(legsReady)}% recovered and haven’t been trained in ${legDaysAgo >= 99 ? 'a while' : Math.round(legDaysAgo) + ' days'} — leg day comes first.` };
  }
  const scored = Object.entries(SPLITS).map(([k, sp]) => {
    const per = sp.muscles.map((m) => (ready(m) / 100) ** 2 * need(m));
    let sc = per.reduce((a, b) => a + b, 0) / per.length;
    if (Math.min(...sp.muscles.map(ready)) < 50) sc *= 0.35;
    if (last && splitKey(last.split) === k && Date.now() - last.startedAt < 2 * DAY) sc *= 0.6;
    if (sp.auto === false || (noLegs && (k === 'full' || k === 'lower'))) sc = -1;
    if (k === 'full' && minutes <= 30) sc *= 1.15;
    return { k, sc, sp };
  }).sort((a, b) => b.sc - a.sc);
  const best = scored[0];
  const weakest = best.sp.muscles.map((m) => [m, wk[m] || 0]).sort((a, b) => a[1] - b[1])[0];
  return { split: best.k, reason: `${best.sp.label}: those muscles are ${Math.round(Math.min(...best.sp.muscles.map(ready)))}%+ recovered, and ${weakest[0].toLowerCase()} has ${fmtSets(weakest[1])} of ~${cfg.weekly} sets this week.${noLegs ? ` No legs: ${noLegs}.` : ''}` };
}
const fmtSets = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// ---------------------------------------------------------------- building the workout
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };

export function setSeconds(ex, reps, rest) {
  const work = ex.timed ? reps : reps * 3.5;
  return work * (ex.uni ? 2 : 1) + rest;
}

// The block's main lift for a slot: the lifts that fit (big lifts first), in a fixed order, stepped one along each block —
// so it changes every 4 weeks, never repeats two blocks running (when there's a choice), and is never the same lift as
// another day's anchor in the same block (`taken`).
// Mostly dumbbells: the Offshore · days gym is tight on space, so dumbbells lead there unless switched off (per gym).
export const dbLead = (p) => !!p && (p.equipment || []).includes('dumbbells') && (p.dbFirst ?? p.id === 'days');
const isDb = (ex) => /^db/.test(ex.load);
export function anchorFor(cands, key, n, taken = new Set()) {
  if (cands.some((e) => !e.acc)) cands = cands.filter((e) => !e.acc);   // newer library additions rotate as accessories only
  const bigs = cands.filter((e) => e.kind === 'big'), mid = cands.filter((e) => e.kind !== 'iso' && (e.load !== 'bw' || e.pattern === 'hamcurl'));
  const pool = (bigs.length >= 2 ? bigs : mid.length >= 2 ? mid : cands).slice().sort((x, y) => hash(key + x.id) - hash(key + y.id));
  for (let k = 0; k < pool.length; k++) { const e = pool[(n + k) % pool.length]; if (!taken.has(e.id) && !e.travel) return e; }
  return null;
}

export function buildWorkout(opts) {
  opts = { ...opts, split: splitKey(opts.split) };
  // Never the exact same session as one in the last 6 weeks: rebuild with fresh accessories (anchors stay) if it is.
  const recentSigs = new Set((opts.sessions || []).filter((s) => (opts.now || Date.now()) - s.startedAt < 42 * DAY).map(sigOf));
  let w, avoid = new Set();
  for (let k = 0; k < 4; k++) {
    w = buildOnce({ ...opts, avoid, seed: (opts.seed || '') + (k ? `#${k}` : '') });
    if (!recentSigs.has(sigOf(w))) break;
    avoid = new Set([...avoid, ...w.blocks.flatMap((b) => b.items.filter((i) => !i.anchor).map((i) => i.ex))]);   // steer the others elsewhere
  }
  return w;
}
export const sigOf = (w) => (w.blocks || []).flatMap((b) => b.items.map((i) => i.ex)).sort().join(',');

const HAM_SLOT = 'hamcurl|hinge';
// Core with weight (Korey, Jan 1 2027: "I want all core moves weighted", "Core body weight offshore is ok"): on the Tonal and at any place with a
// cable but the two offshore gyms. Without a cable, or with every weighted core move taken off, a plank is better than no core at all.
export const coreNeedsWeight = (place, never = []) => !!place && !['days', 'nights'].includes(place.id) && (place.equipment || []).includes('cable')
  && EXERCISES.some((e) => e.pattern === 'core' && !bodyCore(e) && !e.low && canDo(e, place.equipment) && !never.includes(e.id));
function buildOnce({ profile, goal = 'muscle', split, minutes, fatigue = {}, sessions = [], prefs = {}, bodyLb = 180, easy = false, seed = '', now = Date.now(), raceDate = null, scheme: schemeIn, avoid = new Set() }) {
  const cfg = GOALS[goal];
  const sp = SPLITS[split];
  const eq = profile.equipment || [];
  const stats = exerciseStats(sessions, bodyLb);
  const wk = weekSets(sessions);
  const used = new Set(), perSession = {};
  const dbf = dbLead(profile);
  const pace = paceOf(sessions, now), est = () => estimate({ blocks, pace });
  let budget = (minutes * 60) / pace + 60;      // (the last lift's last rest isn't taken)
  const short = minutes <= 45;
  let spent = 0;
  const items = [];
  // Same kind of day, newest first.
  const sameType = [...sessions].filter((s) => splitKey(s.split) === split).sort((a, b) => b.startedAt - a.startedAt);
  const inLast = (id, n) => sameType.slice(0, n).some((s) => (s.blocks || []).some((b) => b.items.some((i) => i.ex === id)));
  const usedSince = (id, days) => sessions.some((s) => now - s.startedAt < days * DAY && (s.blocks || []).some((b) => b.items.some((i) => i.ex === id)));
  // Rep scheme for the day (70.3 / endurance), and the block's deload week.
  const periodized = goal === 'tri' || goal === 'endurance';
  const scheme = schemeIn || (periodized ? SPLIT_SCHEME[split] : null);
  const tiers = cutTiers(scheme ? SCHEMES[scheme] : cfg, prefs.restK);
  const blk = blockOf(sessions, now);
  // The only planned deload: the last 7 days before the race (fewer sets, same lifts, a rep more in reserve) — strength
  // is kept, never dropped (Rønnestad 2010: one heavy session a week keeps the gains).
  const raceT = raceDate ? Date.parse(raceDate + 'T23:59:59') : NaN;
  const isDeload = raceT - now >= 0 && raceT - now <= 7 * DAY;
  // Race week: less total work, not just fewer sets per lift — but never under 30 min (Korey). aim = the minutes to fill.
  const aim = isDeload ? Math.max(Math.min(30, minutes), 0.75 * minutes) : minutes;      // (20 only when he asks for 20 himself, on the Tonal)
  if (isDeload) budget *= Math.min(1, aim / minutes);
  const loaded = coreNeedsWeight(profile, prefs.exclude);
  const fits = (pats) => EXERCISES.filter((ex) => pats.includes(ex.pattern) && canDo(ex, eq) && !(loaded && bodyCore(ex)) && !(prefs.exclude || []).includes(ex.id)
    && (!ex.goals || ex.goals.includes(goal) || (goal === 'tri' && ex.goals.includes('endurance')))
    && (ex.pattern !== 'power' || periodized) && ex.pattern !== 'hyrox');   // no HIIT / Hyrox stations offshore (Korey: no space)
  // Anchors: the first two lifting slots of the day keep one lift for the whole block.
  const anchorsOf = (sk) => {
    const out = [], taken = new Set();
    const list = SPLITS[sk].slots.slice(0, 2);
    list.forEach((slot, i) => {
      let c = fits(slot.split('|')); const all = c;
      // Dumbbell gym: a goblet squat is too light for the heavy slot, so split squats / step-ups lead leg day instead.
      if (dbf && slot === 'squat' && fits(['lunge']).some((e) => isDb(e) && !e.travel)) c = fits(['lunge']);
      if (dbf) { const d = c.filter((e) => isDb(e) && e.kind !== 'iso' && !e.travel && !e.low), nb = c.filter((e) => e.load !== 'bb'); c = d.length ? d : nb.length ? nb : c; }
      const key = `${profile.id}|${sk === 'lower' ? 'lowerA' : sk}|${i}`;      // (Legs keeps Legs A's main lifts, so the weights carry on)
      const a = anchorFor(c, key, blk.n, taken) || (dbf && anchorFor(all.filter((e) => e.load !== 'bb'), key, blk.n, taken))
        || anchorFor(all.filter((e) => e.acc && e.kind !== 'iso' && !e.low && (!dbf || e.load !== 'bb')), key, blk.n, taken)
        || anchorFor(all, key, blk.n, taken);   // small gyms: any lift that fits beats no main lift
      out.push(a); if (a) taken.add(a.id);
    });
    return out;
  };
  const anchors = periodized || goal === 'strength' || goal === 'muscle' ? anchorsOf(split) : [];

  let slots = [...sp.slots];
  // A split squat already leads leg day in a dumbbell gym: the later single-leg slot becomes a two-leg squat or a hamstring curl.
  if (dbf && slots[0] === 'squat' && anchors[0]?.pattern === 'lunge') slots = slots.map((x) => (x === 'lunge' ? 'squat' : x));
  // No leg muscle waits for weeks on a short day. A hip thrust as the block's hinge leaves the hamstrings out, so a lift for them comes right after
  // it; and calves that the last leg day had no room for come first of the rest (done where they always are, near the end).
  const hams = (ex) => (ex?.muscles.Hamstrings || 0) >= 0.5;
  if (split === 'lower' && anchors[1] && !hams(anchors[1])) slots.splice(2, 0, HAM_SLOT);
  const calfDue = split === 'lower' && sameType[0] && !(sameType[0].blocks || []).some((b) => b.items.some((i) => byId[i.ex]?.pattern === 'calf'));
  if (minutes >= 75) slots = [...slots, ...slots.slice(2)];   // long sessions: a second round of accessories
  // Arms are never squeezed out by the clock (Korey: "I haven't done any bicep work yet"): curls on pull and upper days,
  // triceps on push days (and upper days from 45 min), and whichever is longest ago on full-body days. The slot is filled
  // early so it gets its time, then goes back to its normal place in the order.
  const lastArm = (pat) => Math.max(0, ...sessions.filter((s) => (s.blocks || []).some((b) => b.items.some((i) => byId[i.ex]?.pattern === pat && i.done?.length))).map((s) => s.startedAt || 0));
  const arms = split === 'pull' ? ['biceps'] : split === 'push' ? ['triceps'] : split === 'upper' ? (minutes >= 45 ? ['biceps', 'triceps'] : ['biceps'])
    : split === 'full' ? [lastArm('triceps') < lastArm('biceps') ? 'triceps' : 'biceps'] : [];
  // Two hip hinges at most on a leg day, the main one included: a third is too much for the lower back.
  const hinged = (ex, its) => split === 'lower' && ex.pattern === 'hinge' && its.filter((i) => byId[i.ex].pattern === 'hinge').length >= 2;
  let queue = slots.map((slot, at) => ({ slot, at }));
  if (calfDue) { const k = queue.findIndex((q) => q.slot === 'calf'); queue.splice(2, 0, ...queue.splice(k, 1)); }
  // A little core in every session (Korey, Dec 30 2026: "Need to make sure core is worked a little bit in the workouts too"; it was in 1 to 8 of 24
  // half-hour ones): two sets, placed like the arms so the clock can't squeeze them out, done where its slot is, near the end.
  const trunk = slots.find((x) => x.split('|').includes('core'));
  const early = [...arms, ...(trunk ? [trunk] : [])].map((a) => ({ ...queue.find((q) => q.slot === a), must: true })).filter((q) => q.slot);
  if (early.length) {
    queue = queue.filter((q) => !early.some((e) => e.at === q.at));
    queue.splice(split === 'full' ? 3 : 2, 0, ...early);
  }
  let liftSlot = 0;
  const liftsIn = (n) => new Set([...sessions].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)).slice(0, n).flatMap((x) => (x.blocks || []).flatMap((b) => (b.items || []).map((i) => i.ex)))), lately = liftsIn(3), lastTime = liftsIn(1);
  // Few lifts, more sets of each (Korey: "don't have space to be bouncing around offshore"): 5 in half an hour, 6 in 45 min.
  const maxLifts = minutes <= 35 ? 5 : minutes <= 50 ? 6 : minutes <= 60 ? 7 : 99;

  for (const { slot, at, must } of queue) {
    if (items.length >= maxLifts && !must) continue;
    const pats = slot.split('|');
    // The GHD earns a place next to the hip and hamstring work, not only as a main lift.
    const ghd = pats.includes('hips') ? fits(['hinge']).filter((e) => e.equip.includes('ghd')) : [];
    const cands = [...fits(pats), ...ghd].filter((ex) => !used.has(ex.id) && !ex.travel && !(slot === 'core|carry' && ex.pattern === 'carry' && ex.kind === 'iso')   // no wrist curls or shrugs in the trunk slot
      && !(must && slot === 'biceps' && (ex.muscles.Biceps || 0) < 0.7)   // a guaranteed curl is a real curl, not a forearm lift
      && !(must && slot === trunk && ex.pattern !== 'core') && !(slot === HAM_SLOT && !hams(ex)) && !hinged(ex, items));
    const bigs = items.filter((i) => !i.must).length;
    const prim = (ex) => Object.entries(ex.muscles).filter(([, v]) => v >= 0.9).map(([m]) => m);
    const ai = must ? -1 : liftSlot++;
    const anchor = ai >= 0 && ai < 2 ? anchors[ai] : null;
    if (anchor && !cands.includes(anchor) && !used.has(anchor.id)) cands.push(anchor);
    if (!cands.length) continue;
    const scored = cands.map((ex) => {
      let s = 1 + hash(seed + ex.id) * 0.6;
      if (anchor) return { ex, s: ex.id === anchor.id ? 99 : s - 5 };
      if (ex.stretch) s += goal === 'muscle' ? 0.35 : 0.2;
      if (ex.top) s += 0.5; if (ex.low) s -= ex.pattern === 'hamcurl' ? 2.5 : 0.8;   // best-supported lifts more often (Korey: "most effective lifts")
      if (dbf && !pats.includes('core')) s += isDb(ex) ? (ex.low ? 0 : 1.6) : ex.load === 'bb' ? -4 : 0;
      const main = bigs < 3 && !must;
      if (main) s += ex.kind === 'big' ? (goal === 'muscle' ? 0.5 : 1) : ex.kind === 'compound' ? 0.4 : -0.6;
      if (ex.load === 'bw' && ex.pattern !== 'power' && ex.pattern !== 'hamcurl' && ex.pattern !== 'core') s -= 0.5;   // prefer lifts you can load
      // Rotate: not in the last 2 sessions of this kind, rarely in the last 4, a nudge for ones not done in 6 weeks.
      if (inLast(ex.id, 2)) s -= 3; else if (inLast(ex.id, 4)) s -= 1;
      if (!usedSince(ex.id, 42)) s += 0.3;
      if (avoid.has(ex.id)) s -= 4;
      // Core comes every day, so it turns over from day to day: not one of the last three, abs and obliques in turn, on the floor in a crowded gym.
      if (must && slot === trunk) { if (lately.has(ex.id)) s -= 3; if (lastTime.has(ex.id)) s -= 3; for (const m of prim(ex)) s -= 0.12 * (wk[m] || 0); if (dbf) s += !ex.equip.length || isDb(ex) ? 0.8 : ex.equip.includes('barbell') ? -1.5 : 0; }
      if ((prefs.favorite || []).includes(ex.id)) s += 1;
      for (const m of prim(ex)) { if ((fatigue[m] || 0) > 60) s -= 1; if ((wk[m] || 0) >= cfg.weeklyMax) s -= 2; }
      if (ex.uni && short) s -= 0.2;
      return { ex, s };
    }).sort((a, b) => b.s - a.s);
    // Per-session ceiling per muscle (direct sets): take the best lift that still has room, so a full muscle doesn't cost the slot.
    const roomOf = (e) => Math.min(...prim(e).map((m) => cfg.perSession - (perSession[m] || 0)), 99);
    const pick = scored[0].ex === anchor ? scored[0] : scored.find((c) => roomOf(c.ex) >= 2) || scored[0], ex = pick.ex;
    // Rotation penalties only reorder; they don't drop a slot that has nothing fresher (small gyms).
    if (pick.s < -6 && !must) continue;
    const tier = ex.kind === 'big' ? tiers.big : ex.kind === 'compound' ? tiers.compound : tiers.iso;
    const [lo, hi] = ex.rep && ex.kind === 'iso' ? ex.rep : ex.rep && (ex.load === 'bw' || ex.timed) ? ex.rep : tier.rep;
    let sets = tier.sets + (items.length === 0 && goal === 'muscle' && ex.kind !== 'iso' ? 1 : 0);
    if (easy || isDeload) sets = Math.max(2, sets - 1);
    if (minutes <= 35) sets = Math.min(sets, ai === 0 ? 3 : 2);   // half an hour without supersets: fewer sets each, so it's still three lifts or more
    sets = Math.min(sets, roomOf(ex));
    if (must) sets = 2; else if (sets < 2) continue;   // extra arm sets come from left-over time
    const rir = Math.min(3, tier.rir + (easy || isDeload ? 1 : 0));
    const rest = ex.pattern === 'power' ? 120 : tier.rest;
    const sug = suggest(ex, lo, hi, rir, stats, profile, bodyLb, { noPush: easy || isDeload });
    const warm = items.length === 0 && ex.kind !== 'iso' && !ex.timed && ex.load !== 'bw' ? warmSecs(ex, sug.w, sug.reps) || 1 : 0;
    let cost = warm + sets * setSeconds(ex, sug.reps, rest);
    const cap = budget + (minutes <= 35 && bigs === 2 ? 240 : 0);   // a third lift may use the set-up slack
    if (!must && spent + cost > cap) {
      // Squeeze in a shorter version if there's room for two sets.
      const two = warm + 2 * setSeconds(ex, sug.reps, rest);
      if (items.length >= 2 && spent + two <= cap) { sets = 2; cost = two; } else if (items.length >= 2) continue; else { sets = Math.max(2, sets - 1); cost = two; }
    }
    spent += cost;
    used.add(ex.id);
    for (const m of prim(ex)) perSession[m] = (perSession[m] || 0) + sets;
    items.push({ at, must: !!must, ex: ex.id, sets, lo, hi, rir, rest, warmup: !!warm, fresh: !!sug.fresh, ...(sug.why === 'push' ? { push: sug.note } : {}), anchor: !!anchor && anchor.id === ex.id, plan: Array.from({ length: sets }, () => ({ w: sug.w, reps: sug.reps })), done: [] });
  }

  // One exercise at a time, never supersets (Korey: "No supersets, don't have space to be bouncing around offshore").
  items.sort((a, b) => a.at - b.at);
  const keep = new Set(items.filter((i) => i.must || i.anchor).map((i) => i.ex));
  for (const i of items) { delete i.at; delete i.must; }
  const blocks = items.map((it) => ({ kind: 'single', items: [it], rest: it.rest }));

  // Time left over: another set on the main lifts first (up to 4), then on the rest (up to 3). Never on easy days; in race week up to its shorter length (aim).
  const fill = (stretch = 1) => {
    if (easy) return;
    const inPlan = blocks.map((b) => b.items[0]), order = [...inPlan.filter((i) => i.anchor), ...inPlan.filter((i) => !i.anchor && byId[i.ex].pattern !== 'power')], roof = minutes >= 75 ? 1.5 : 1;
    for (let more = true; more;) {
      more = false;
      for (const it of order) {
        const ex = byId[it.ex], mus = Object.entries(ex.muscles).filter(([, v]) => v >= 0.9).map(([m]) => m);
        if (it.sets >= (it.anchor ? (minutes <= 35 && stretch === 1 ? 3 : 4) : stretch > 1.2 ? 4 : 3) || mus.some((m) => (perSession[m] || 0) + 1 > cfg.perSession * Math.max(roof, stretch))) continue;
        it.sets++; it.plan.push({ ...it.plan[0] });
        if (est() > aim * 60 + (stretch > 1 ? (minutes <= 30 ? 145 : 90) : 45)) { it.sets--; it.plan.pop(); continue; }
        for (const m of mus) perSession[m] = (perSession[m] || 0) + 1;
        more = true; break;
      }
    }
  };
  fill();

  // Trim to the time you have: drop sets from the end first (never below 2), then whole exercises.
  const over = () => est() > aim * 60 + 90;
  for (let guard = 0; guard < 30 && over(); guard++) {
    const its = blocks.flatMap((b) => b.items).reverse();
    const most = Math.max(...its.map((i) => i.sets));
    const cut = most > 2 ? (its.find((i) => i.sets === most && byId[i.ex].kind === 'iso') || its.find((i) => i.sets === most)) : null;
    if (cut) { cut.sets -= 1; cut.plan.length = cut.sets; continue; }
    if (blocks.length > 2) { const k = blocks.findLastIndex((b) => !keep.has(b.items[0].ex)); if (k < 0) break; for (const m of Object.keys(byId[blocks[k].items[0].ex].muscles)) if (byId[blocks[k].items[0].ex].muscles[m] >= 0.9) perSession[m] -= blocks[k].items[0].sets; blocks.splice(k, 1); continue; }
    break;
  }
  fill();   // dropping a whole exercise can leave minutes over
  const floor = aim <= 30 ? 60 : 57;      // half an hour is his minimum ("no shorter"), not a target
  if (est() < aim * floor) fill(1.2);   // still more than 5% short: one set past the usual per-muscle ceiling
  if (est() < aim * floor && blocks.length >= maxLifts) fill(1.4);   // … a fourth set of the others before yet another lift
  // … and if the main lifts are full, up to three small lifts of the day's own kind (or calves / trunk) at the end.
  // An easy day is lighter, so shorter than the card — but never under half an hour (Korey: "no shorter"). Race week stays short.
  for (let k = 0; k < (minutes >= 75 || easy ? 6 : 3) && !isDeload && est() < (easy ? Math.min(30, minutes) : minutes) * (blocks.length > maxLifts && !easy ? 54 : easy ? 57 : floor); k++) {
    const own = [...new Set([...sp.slots.flatMap((x) => x.split('|')), 'core', ...(split === 'lower' || split === 'full' ? ['calf'] : [])])];
    const room = (ex) => Math.min(...Object.entries(ex.muscles).filter(([, v]) => v >= 0.9).map(([m]) => cfg.perSession * 1.2 - (perSession[m] || 0)), 99);
    const add = fits(own).filter((ex) => !used.has(ex.id) && !hinged(ex, blocks.map((b) => b.items[0])) && !ex.travel && ex.kind !== 'big' && ex.pattern !== 'power' && !(ex.pattern === 'carry' && ex.kind === 'iso') && room(ex) >= 2 && !(dbf && ex.load === 'bb'))
      .map((ex) => ({ ex, s: hash(seed + ex.id) * 0.6 + (ex.kind === 'iso' ? 1 : 0) + (blocks.some((b) => byId[b.items[0].ex].pattern === ex.pattern) ? -0.8 : 0) - (inLast(ex.id, 2) ? 2 : 0) - (ex.low ? 0.8 : 0) }))
      .sort((a, b) => b.s - a.s);
    let put = false;
    for (const { ex } of add.slice(0, 16)) {
      const tier = ex.kind === 'compound' ? tiers.compound : tiers.iso, [lo, hi] = ex.rep && (ex.kind === 'iso' || ex.load === 'bw' || ex.timed) ? ex.rep : tier.rep;
      const rir = Math.min(3, tier.rir + (easy ? 1 : 0)), sug = suggest(ex, lo, hi, rir, stats, profile, bodyLb, { noPush: easy });
      blocks.push({ kind: 'single', rest: tier.rest, items: [{ ex: ex.id, sets: 2, lo, hi, rir, rest: tier.rest, warmup: false, fresh: !!sug.fresh, ...(sug.why === 'push' ? { push: sug.note } : {}), anchor: false, plan: [0, 1].map(() => ({ w: sug.w, reps: sug.reps })), done: [] }] });
      if (est() > minutes * 60 + (minutes <= 30 ? 145 : 90)) { blocks.pop(); continue; }
      used.add(ex.id); for (const [m, v] of Object.entries(ex.muscles)) if (v >= 0.9) perSession[m] = (perSession[m] || 0) + 2;
      put = true; break;
    }
    if (!put) break;
    fill(1.2);
  }
  // Nothing more to add and still over 5% short (short rests on a long day): another set of what's there, so it lasts what it says.
  for (const x of [1.4, 1.7]) if (!easy && !isDeload && est() < aim * floor) fill(x);
  for (const b of blocks) if (b.items.length === 1) b.kind = 'single';

  return { goal, split, minutes, easy, scheme, deload: !!isDeload, block: blk, blocks, pace, estMin: Math.round(est() / 60) };
}

// How long a session really takes, from Start to the last set. (Korey: "My workouts aren't lasting what they say they should
// be", then "Yesterday 30 min … was only 19 min": 7 sets, 19:56 — exactly the sets, the rests on the timer and one warm-up.
// He changes exercises during the rest, so nothing is added for setting up.) w.pace: his own pace (paceOf).
const restIn = (b) => (b.items.length === 1 ? b.items[0].rest ?? b.rest : b.rest) || 0;      // what the rest timer uses
const workSecs = (ex, reps) => (ex.timed ? reps : reps * 3.5) * (ex.uni ? 2 : 1);
const warmSecs = (ex, w, reps) => warmups(ex, w, reps).reduce((t, x) => t + workSecs(ex, x.reps) + 60, 0);
export function estimate(w) {
  let t = 0;
  for (const b of w.blocks) {
    const rounds = Math.max(...b.items.map((i) => i.sets));
    for (let r = 0; r < rounds; r++) {
      for (const it of b.items) if (r < it.sets) t += workSecs(byId[it.ex], (it.plan[r] || it.plan[0] || { reps: it.lo || 8 }).reps) + (b.items.length > 1 ? b.between : 0);
      t += restIn(b);
    }
    const it = b.items[0];
    if (it?.warmup) t += warmSecs(byId[it.ex], it.plan[0]?.w, it.plan[0]?.reps);
  }
  if (w.blocks.length) t -= restIn(w.blocks[w.blocks.length - 1]);
  return t * (w.pace || 1);
}
// His own pace against that estimate: the middle one of his last 8 sessions (at least 3). Timed from set to set, and a gap
// of more than twice what the set and its rest take counts as an interruption; the walk to the treadmill before he ends the
// session doesn't count at all (his 26-min Push was 20 min of lifting). Kept within 20%.
const restOf = (ex, goal) => (ex.pattern === 'power' ? 120 : (GOALS[goal] || GOALS.muscle)[ex.kind === 'big' ? 'big' : ex.kind === 'compound' ? 'compound' : 'iso'].rest);
export function paceOf(sessions, now = Date.now()) {
  const r = [];
  for (const s of [...(sessions || [])].sort((a, b) => b.startedAt - a.startedAt)) {
    if (r.length >= 8 || now - s.startedAt > 90 * DAY) break;
    if (!s.startedAt || !s.endedAt) continue;
    const sets = []; let ok = true, warm = 0;
    for (const b of s.blocks || []) {
      const items = (b.items || []).map((it) => ({ it, ex: byId[it.ex], done: (it.done || []).filter((x) => x && !x.warmup && x.reps > 0) })).filter((x) => x.ex && x.done.length);
      if (items.length > 1 && b.kind !== 'single') ok = false;      // (old supersets aren't timed)
      for (const { it, ex, done } of ok ? items : []) {
      const rest = s.fromWatch && !s.rests ? restOf(ex, s.goal) : it.rest || b.rest || restOf(ex, s.goal);
      // Sessions before Dec 26 2026 don't say if the warm-up was done: the one planned counts.
      if (it.warmDone ?? (it.warmup || (s.fromWatch && !sets.length && ex.kind !== 'iso'))) warm += warmSecs(ex, done[0].w, done[0].reps);
      for (const x of done) sets.push({ t: x.t || 0, work: workSecs(ex, x.reps), rest });
      }
    }
    if (!ok || sets.length < 6 || sets.some((x) => !(x.t > s.startedAt))) continue;
    sets.sort((a, b) => a.t - b.t);
    let took = 0, est = 0, at = s.startedAt, need = 0, stamps = 0;
    sets.forEach((x, i) => {
      need += x.work + (i ? sets[i - 1].rest : warm);
      if (sets[i + 1]?.t === x.t) return;      // sets filled in afterwards share the next one's time: timed together
      est += need; took += Math.min((x.t - at) / 1000, 2 * need + (stamps ? 0 : 60)); at = x.t; need = 0; stamps++;
    });
    if (stamps < 4) continue;
    const x = took / est;
    if (x >= 0.6 && x <= 1.6) r.push(x);
  }
  if (r.length < 3) return 1;
  r.sort((a, b) => a - b);
  const k = r.length >> 1;
  return +Math.max(0.8, Math.min(1.2, r.length % 2 ? r[k] : (r[k - 1] + r[k]) / 2)).toFixed(2);
}

// Swap one exercise for another that does the same job with this equipment.
export function alternatives(id, profile, prefs = {}, usedIds = []) {
  const ex = byId[id];
  const main = Object.entries(ex.muscles).sort((a, b) => b[1] - a[1])[0][0];
  const loaded = coreNeedsWeight(profile, prefs.exclude);
  return EXERCISES.filter((o) => o.id !== id && canDo(o, profile.equipment || []) && !(loaded && bodyCore(o)) && !usedIds.includes(o.id) && !(prefs.exclude || []).includes(o.id)
    && (o.pattern === ex.pattern || (o.muscles[main] || 0) >= 0.9))
    .sort((a, b) => (b.pattern === ex.pattern) - (a.pattern === ex.pattern) || !!(a.low || a.travel) - !!(b.low || b.travel) || (dbLead(profile) ? isDb(b) - isDb(a) : 0) || (b.muscles[main] || 0) - (a.muscles[main] || 0));
}
export function makeItem(id, like, stats, profile, bodyLb, goal = 'muscle', light = false) {   // light: the day is easy / race week (no push)
  const ex = byId[id], cfg = GOALS[goal];
  const tier = ex.kind === 'big' ? cfg.big : ex.kind === 'compound' ? cfg.compound : cfg.iso;
  const [lo, hi] = ex.rep && (ex.kind === 'iso' || ex.load === 'bw' || ex.timed) ? ex.rep : tier.rep;
  const sets = like?.sets || tier.sets, rir = like?.rir ?? tier.rir;
  const sug = suggest(ex, lo, hi, rir, stats, profile, bodyLb, { noPush: !!light });
  return { ex: id, sets, lo, hi, rir, rest: like?.rest || tier.rest, warmup: !!like?.warmup && ex.kind !== 'iso' && ex.load !== 'bw', fresh: !!sug.fresh, ...(sug.why === 'push' ? { push: sug.note } : {}), plan: Array.from({ length: sets }, () => ({ w: sug.w, reps: sug.reps })), done: [] };
}
// Warm-ups ramp one way (Korey: "I don't like how the weights are going back and forth … 8 reps then 3 reps"):
// weight only goes up and reps only come down to the working reps — 8 @ 50%, then the working reps (max 5) @ 75%.
export function warmups(ex, w, reps = 5) {
  if (!w || ex.load === 'bw' || ex.timed) return [];
  const r2 = Math.max(3, Math.min(5, reps || 5));
  if (ex.load === 'bb') return [{ w: Math.max(45, Math.round((w * 0.5) / 5) * 5), reps: 8 }, { w: Math.max(45, Math.round((w * 0.75) / 5) * 5), reps: r2 }].filter((x, i, a) => x.w < w && (i === 0 || x.w > a[0].w));
  return [{ w: Math.round((w * 0.6) / 5) * 5 || 5, reps: 8 }];
}

// ---------------------------------------------------------------- summaries
export function summarize(session, bodyLb, priorSessions) {
  const sets = workingSets(session);
  let volume = 0;
  for (const [id, s] of sets) {
    const ex = byId[id]; if (!ex || ex.timed) continue;
    const hands = ex.load === 'db' ? 2 : 1;
    volume += (ex.load === 'bw' ? 0 : (s.w || 0) * hands) * s.reps;
  }
  const before = exerciseStats(priorSessions, bodyLb), after = exerciseStats([...priorSessions, session], bodyLb);
  const prs = [];
  for (const b of session.blocks) for (const it of b.items) {
    const a = after[it.ex], p = before[it.ex];
    if (a?.best && p?.best && a.best > p.best * 1.005) prs.push({ ex: it.ex, gain: Math.round((a.best / p.best - 1) * 100) });
  }
  return { secs: Math.round(((session.endedAt || Date.now()) - session.startedAt) / 1000), sets: sets.length, volume: Math.round(volume), muscles: muscleSets(session), prs };
}

// History entry (shared shape with rides) and the shape Today's plan/fatigue understand.
export function historyEntry(session, bodyLb) {
  const sum = session.summary || summarize(session, bodyLb, []);
  return { id: session.id, source: 'gym', sport: 'strength', name: session.name, split: session.split || null, light: !!session.light, startedAt: session.startedAt, summary: { secs: sum.secs, tss: 0, sets: sum.sets, volume: sum.volume, avgHr: session.avgHr || null, maxHr: session.maxHr || null }, muscleSets: sum.muscles };
}

// A new device starts with a blank plan of its own. However new it is, it never replaces one that has something in it (hitches, moves,
// skipped days …): `born` tells two plans apart, a plan he emptied himself keeps its own.
const blankPlan = (p) => !p || (!p.mix && ![p.edits, p.skip, p.locOverride].some((x) => x && Object.keys(x).length) && !(p.added || []).length && !(p.hitches || []).length && !(p.past || []).length && !p.raced);
const planLead = (a, b) => { const n = (a.planAt || 0) >= (b.planAt || 0) ? a : b, o = n === a ? b : a, id = (x) => x.plan?.born || x.plan?.since || ''; return blankPlan(n.plan) && !blankPlan(o.plan) && id(n) !== id(o) ? o : n; };
// ---------------------------------------------------------------- sync merge
export function mergeState(a, b) {
  if (!b) return a; if (!a) return b;
  const seen = new Map();
  for (const s of [...(a.sessions || []), ...(b.sessions || [])]) {
    const o = seen.get(s.id);
    const w = !o || (s.endedAt || 0) > (o.endedAt || 0) || (s.deleted && !o.deleted) ? s : o;
    // "Sent to Strava" sticks whichever copy wins, so no device sends it again.
    seen.set(s.id, !w.strava && (o?.strava || s.strava) ? { ...w, strava: o?.strava || s.strava } : w);
  }
  const sessions = [...seen.values()].sort((x, y) => y.startedAt - x.startedAt).slice(0, 400);
  const pa = (a.profilesAt || 0) >= (b.profilesAt || 0) ? a : b;
  // Each gym's newest edit wins on its own, so a device with an old copy can't undo equipment saved elsewhere.
  const po = pa === a ? b : a, profiles = (pa.profiles || []).map((p) => { const q = (po.profiles || []).find((x) => x.id === p.id); return q && (q.at || 0) > (p.at || 0) ? q : p; });
  const ac = (a.activeAt || 0) === (b.activeAt || 0) ? pa : (a.activeAt || 0) > (b.activeAt || 0) ? a : b;
  const activeProfile = profiles.some((p) => p.id === ac.activeProfile) ? ac.activeProfile : pa.activeProfile;
  const pr = (a.prefsAt || 0) >= (b.prefsAt || 0) ? a : b;
  const pl = planLead(a, b);
  return { v: 1, profiles, profilesAt: pa.profilesAt || 0, activeProfile, activeAt: Math.max(a.activeAt || 0, b.activeAt || 0), prefs: pr.prefs, prefsAt: pr.prefsAt || 0, plan: pl.plan, planAt: pl.planAt || 0, sessions };
}
