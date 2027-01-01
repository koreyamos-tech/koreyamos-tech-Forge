// A strength session as a FIT file with every set in it, so Strava fills its workout log and draws its muscle map
// (Korey, Dec 28 2026: "how does fitbod and tonal have backgrounds on Strava" — they send the sets; a plain manual
// activity with the sets typed in its description shows nothing). Tested by tests/strengthfit.test.mjs.
import { fitWriter, FIT_START } from './metrics.js';
import { byId } from './gym/exercises.js';

// Forge's exercises in the FIT file's own list: exercise category → { Forge id: exercise number in that category }.
const LIST = {
  0: { 'bb-bench': 1, 'db-bench': 6, 'db-incline': 9, 'bb-incline': 8, 'bb-pause-bench': 1, 'db-floor-press': 7, 'db-squeeze-press': 13, 'cable-chest-press': 20, 'db-neutral-bench': 13, 'cg-bench': 4 },
  1: { 'db-calf-raise': 16, 'legpress-calf': 19, 'bb-calf-raise': 17, 'db-seated-calf': 7, 'bb-calf-stretch': 17, 'bb-seated-calf': 7, 'pogo-hop': 18 },
  3: { 'farmer-carry': 7, 'suitcase-carry': 7, 'db-rack-carry': 7, 'db-farmer-hold': 3 },
  4: { 'cable-pull-through': 0, 'cable-lift': 1, 'woodchop': 2 },
  5: { 'ghd-back-ext': 41, 'pallof': 6, 'russian-twist': 46, 'bb-rollout': 3 },
  6: { 'leg-ext': 34, 'cable-leg-ext': 34, 'cable-crunch': 28, 'reverse-crunch': 46 },
  7: { 'db-incline-curl': 22, 'bayesian-curl': 7, 'db-curl': 46, 'db-hammer': 16, 'bb-curl': 3, 'db-spider-curl': 46, 'db-concentration': 44, 'cable-curl': 8, 'cable-hammer': 9, 'bb-reverse-curl': 31, 'db-preacher': 26, 'db-wrist-curl': 18, 'db-wrist-ext': 17 },
  8: { 'bb-rdl': 23, 'db-rdl': 4, 'bb-deadlift': 0, 'db-sl-rdl': 14, 'bb-sumo-deadlift': 15, 'db-bstance-rdl': 4 },
  9: { 'cable-fly': 0, 'db-fly': 2, 'db-incline-fly': 3, 'cable-high-fly': 0, 'cable-sa-fly': 0, 'cable-reverse-fly': 6, 'db-rear-fly': 11 },
  10: { 'bb-hip-thrust': 1, 'db-hip-thrust': 12, 'kb-swing': 23, 'sl-hip-thrust': 30 },
  11: { 'cable-kickback': 31, 'cable-hip-abd': 27, 'side-hip-raise': 22, 'dead-bug': 1, 'copenhagen-reps': 25 },
  13: { 'ghd-hip-ext': 25, 'ghd-sl-hip-ext': 23, 'ghd-hold': 27, 'bird-dog': 0, 'hollow-hold': 6 },
  14: { 'db-lateral': 34, 'cable-lateral': 14, 'db-lean-lateral': 11, 'db-bent-fly': 3 },
  15: { 'bb-good-morning': 2, 'ghd-ham-raise': 0, 'nordic': 0, 'cable-leg-curl': 1, 'seated-leg-curl': 1, 'db-leg-curl': 1, 'slider-leg-curl': 6, 'cable-seated-curl': 1 },
  16: { 'cable-hip-flex': 19, 'hanging-knee-raise': 0, 'hanging-leg-raise': 1 },
  17: { 'db-bulgarian': 18, 'db-reverse-lunge': 82, 'db-walking-lunge': 77, 'db-forward-lunge': 21, 'bb-reverse-lunge': 11, 'db-lateral-lunge': 25, 'bb-bulgarian': 7 },
  19: { 'plank': 43, 'side-plank': 66, 'copenhagen': 66 },
  20: { 'jump-squat': 37, 'box-jump': 33, 'split-jump': 0, 'skater-jump': 17 },
  21: { 'pullup': 38, 'chinup': 39, 'lat-pulldown': 13, 'cable-sa-pulldown': 13, 'straight-arm-pd': 20, 'wide-pullup': 26, 'pullup-negative': 38, 'cg-pulldown': 5, 'db-pullover': 8 },
  22: { 'pushup': 77, 'pushup-feet-up': 13, 'pushup-plus': 43, 'pike-pushup': 84, 'cg-pushup': 11 },
  23: { 'cable-face-pull': 5, 'db-row': 13, 'db-cs-row': 40, 'bb-row': 45, 'cable-row': 18, 'inverted-row': 35, 'bb-pendlay-row': 46, 'db-bent-row': 47, 'cable-sa-row': 20, 'cable-wide-row': 33, 'db-wide-cs-row': 40 },
  24: { 'db-shoulder-press': 17, 'bb-ohp': 14, 'db-standing-press': 15, 'bb-push-press': 3, 'db-arnold': 1, 'db-sa-press': 18, 'bb-seated-ohp': 16 },
  25: { 'db-y-raise': 21, 'db-t-raise': 17, 'side-er': 22, 'cable-er': 4 },
  26: { 'db-shrug': 5 },
  27: { 'ghd-situp': 38 },
  28: { 'bb-back-squat': 6, 'bb-front-squat': 8, 'db-goblet-squat': 37, 'legpress': 0, 'bb-pause-squat': 6, 'bb-box-squat': 7, 'db-front-squat': 27, 'db-heel-squat': 37, 'bb-half-squat': 12, 'db-step-up': 32, 'db-split-squat': 28, 'sl-box-squat': 57, 'reverse-nordic': 61, 'sissy-squat': 61, 'wall-sit': 20, 'wall-ball': 83, 'db-thruster': 101 },
  29: { 'burpee-broad-jump': 0 },
  30: { 'dips': 2, 'cable-oh-ext': 5, 'db-oh-ext': 15, 'cable-pushdown': 39, 'db-skull': 7, 'bb-skull': 13, 'db-kickback': 6, 'bench-dip': 0, 'cable-sa-oh-ext': 5 },
};
export const FIT_EX = Object.fromEntries(Object.entries(LIST).flatMap(([c, l]) => Object.entries(l).map(([id, n]) => [id, [+c, n]])));
const LB = 0.45359237, REP = 3;   // a rep takes about 3 s: only places the set's start, Strava gets the real end time

// x: a finished gym session (js/gym). tz: minutes ahead of UTC. → Uint8Array, or null (nothing to send).
export function strengthFIT(x, { tz = 0 } = {}) {
  if (!(x?.endedAt > x?.startedAt)) return null;
  const list = [];
  for (const b of x.blocks || []) for (const it of b.items || []) for (const d of it.done || []) {
    const ex = byId[it.ex], f = FIT_EX[it.ex]; if (!d || d.warmup || !(d.reps > 0) || !ex || !f) continue;
    list.push({ ex, f, d });
  }
  if (!list.length) return null;
  // When each set ended; one with no time of its own (or outside the session) goes between its neighbours.
  const n = list.length, span = x.endedAt - x.startedAt, ok = (t) => t >= x.startedAt && t <= x.endedAt;
  list.forEach((s, i) => { s.end = ok(s.d.t) ? s.d.t : x.startedAt + span * (i + 1) / (n + 1); });
  list.sort((a, b) => a.end - b.end);
  const T = (ms) => Math.round(ms / 1000) - FIT_START, t0 = T(x.startedAt), t1 = Math.max(t0 + 1, T(x.endedAt)), secs = t1 - t0;
  const { msg, bytes } = fitWriter(), hr = (v) => (v > 30 && v < 240 ? v : null);
  msg(0, 0, [[0, 'enum', 4], [1, 'u16', 255], [2, 'u16', 1], [3, 'u32z', 1], [4, 'u32', t0], [8, 'str', 'Forge', 16]]);   // file_id: activity
  msg(1, 21, [[253, 'u32', t0], [0, 'enum', 0], [1, 'enum', 0]]);   // timer start
  const rec = (t) => msg(2, 20, [[253, 'u32', t]]);   // only the time: no heart rate is kept second by second
  // Each set's time on the clock, from the last one back: sets ticked off together (caught up later) end up one before the other.
  let next = t1;
  for (let i = n - 1; i >= 0; i--) {
    const s = list[i]; s.dur = Math.max(1, Math.round(s.ex.timed ? s.d.reps : s.d.reps * REP * (s.ex.uni ? 2 : 1)));
    s.b = Math.max(t0 + 1, Math.min(T(s.end), next)); s.a = Math.max(t0, s.b - s.dur); next = s.a;
  }
  // Ticked off faster than they can be lifted, right at the start: from there on, one after the other (squeezed in if it must).
  let at = t0; for (const s of list) { s.a = Math.max(at, s.b - s.dur); s.b = at = Math.max(s.b, s.a + s.dur); }
  if (at > t1) { const all = list.reduce((t, s) => t + s.dur, 0); let u = 0; for (const s of list) { s.a = t0 + Math.floor(u / all * secs); u += s.dur; s.b = Math.max(s.a + 1, t0 + Math.floor(u / all * secs)); } }
  rec(t0);
  let prev = t0;
  list.forEach((s, i) => {
    const end = Math.max(prev, s.b), dur = s.ex.timed ? s.dur : Math.max(1, end - s.a);   // a hold's seconds are its result: never cut
    const lb = s.ex.load === 'bw' ? 0 : +s.d.w || 0;
    // set: weight as Forge shows it (one dumbbell of a pair), pounds on screen
    msg(3, 225, [[254, 'u32', end], [6, 'u32', Math.min(s.a, end)], [0, 'u32', dur * 1000], [3, 'u16', s.ex.timed ? null : s.d.reps], [4, 'u16', lb > 0 ? lb * LB * 16 : null],
      [7, 'u16', s.f[0]], [8, 'u16', s.f[1]], [9, 'u16', 2], [10, 'u16', i], [5, 'u8', 1]]);
    if (end > prev) rec(end);
    prev = end;
  });
  if (prev < t1) rec(t1);
  msg(1, 21, [[253, 'u32', t1], [0, 'enum', 0], [1, 'enum', 4]]);   // timer stop all
  msg(4, 19, [[254, 'u16', 0], [253, 'u32', t1], [2, 'u32', t0], [7, 'u32', secs * 1000], [8, 'u32', secs * 1000], [15, 'u8', hr(x.avgHr)], [16, 'u8', hr(x.maxHr)],
    [0, 'enum', 9], [1, 'enum', 1], [24, 'enum', 7], [25, 'enum', 10], [39, 'enum', 20]]);
  msg(5, 18, [[254, 'u16', 0], [253, 'u32', t1], [2, 'u32', t0], [5, 'enum', 10], [6, 'enum', 20], [7, 'u32', secs * 1000], [8, 'u32', secs * 1000],   // sport training, strength_training
    [16, 'u8', hr(x.avgHr)], [17, 'u8', hr(x.maxHr)], [25, 'u16', 0], [26, 'u16', 1], [0, 'enum', 8], [1, 'enum', 1], [28, 'enum', 0]]);
  msg(6, 34, [[253, 'u32', t1], [0, 'u32', secs * 1000], [1, 'u16', 1], [2, 'enum', 0], [3, 'enum', 26], [4, 'enum', 1], [5, 'u32', t1 + (Number.isFinite(+tz) ? Math.round(+tz) * 60 : 0)]]);
  return bytes();
}
