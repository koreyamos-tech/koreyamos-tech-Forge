// What the next set should be, from the set just done (pure; the watch's NextSet.swift is the same rule, tests/nextset-parity.sh).
// Korey: "ask how many more reps could have been done in a one, two, 3+ format. And if I couldn't do all the reps have the app
// learn from how many I did and adjust accordingly either with weight or reps."
//
// Why these numbers:
// - 1–3 reps left is where strength grows with the least fatigue (Robinson 2025; Refalo 2022), so 2 left = the same again, 1 left = the same weight.
// - Close to failure people are right to within a rep (Refalo 2023: 0.65 off at 1–3 left); far from it they are not (Zourdos 2021)
//   and they mostly say too few (Halperin 2021: by about 1). So the scale stops at 3+, and 3+ counts as 4 — and as more each time
//   it is said again on the next set (`run`): the steps get bigger from the second time on, the estimate from the third.
// - The next set is about a rep harder at the same weight, so one 3+ at a weight he knows is a small thing: one step when that
//   is 5% or less, else a rep more (a 65 → 70 lb dumbbell after one 3+ ended with nothing left and went straight back down).
// - Nothing left → 4% lighter, and 4% more for every rep missed (Helms 2018, load set from effort after every set).
// - More reps works as well as more weight (Plotkin 2022; Chaves 2024): when the next weight up is too big a jump, or there is
//   no weight to change, the reps move instead.
export const LEFT = [0, 1, 2, 4];      // answer 0 / 1 / 2 / 3+ → reps left in the estimate

// o: { step, min, max, list } — the weights there are (list: kettlebells)
export function near(o, w, dir = 0) {
  if (o.list?.length) return o.list.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
  const s = o.step || 5, q = w / s, r = (dir < 0 ? Math.floor(q + 1e-9) : dir > 0 ? Math.ceil(q - 1e-9) : Math.floor(q + 0.5)) * s;
  return Math.min(o.max ?? Infinity, Math.max(o.min ?? 0, r));
}
export function step(o, w, n) {
  if (o.list?.length) { const i = o.list.indexOf(near(o, w)); return o.list[Math.max(0, Math.min(o.list.length - 1, i + n))]; }
  return near(o, (w || 0) + n * (o.step || 5));
}
const fewer = (r) => Math.max(1, r > 4 ? r - 2 : r - 1);

// x: { w, reps, goal, left (0–3, 3 = 3+), run (sets of this lift just before that were 3+ too), fresh (never done before), lo, hi, base (bodyweight part of the load),
//      target (reps left the plan wants), bw, timed, o }
// → { w, reps, why: hold | up | reps | less | down, miss }
export function nextSet({ w = 0, reps, goal = 0, left, run = 0, fresh = false, lo, hi, base = 0, target = 2, bw = false, timed = false, o = {} }) {
  const easy = left === 3 && target < 3, miss = left === 0 && goal > reps ? goal - reps : 0;
  const up = bw ? w : step(o, w, 1), down = bw ? w : step(o, w, -1);
  if (timed) {
    // Seconds: 0 / 5 / 10 / 15+ left. A loaded hold changes its weight, a bodyweight one its time.
    if (easy) return !bw && up > w ? { w: up, reps, why: 'up', miss } : { w, reps: reps + 10, why: 'reps', miss };
    if (left > 0 || left === 3) return { w, reps, why: 'hold', miss };
    if (!bw && down < w && (miss || reps - 5 < lo)) return { w: down, reps: Math.max(10, goal || reps), why: 'down', miss };
    return { w, reps: Math.max(10, reps - 5), why: 'less', miss };
  }
  const clamp = (r) => Math.max(lo, Math.min(hi, r));
  if (bw) {
    if (easy) return { w, reps: Math.max(reps, Math.min(hi + 5, reps + 2)), why: 'reps', miss };
    return left > 0 ? { w, reps, why: 'hold', miss } : { w, reps: fewer(reps), why: 'less', miss };
  }
  const L = (y) => base + y, est = L(w) * (1 + (reps + LEFT[left] + (left === 3 ? 4 * Math.min(2, Math.max(0, run - 1) + (fresh ? 1 : 0)) : 0)) / 30);
  const can = (y, l) => Math.floor(30 * (est / L(y) - 1) - l + 1e-6);      // reps at weight y with l left
  if (easy) {
    const more = (top) => ({ w, reps: Math.max(reps, Math.min(top, reps + 2)), why: 'reps', miss });
    if (up <= w) return more(hi + 5);                              // the heaviest there is
    if (base > 0 && w === 0 && reps < hi) return more(hi);         // pull-ups: fill the range before hanging weight on
    const light = run > 0 || fresh, jump = L(w) > 0 ? (up - w) / L(w) : 0;
    if (jump > 0.05 + 1e-6 && !light && reps < hi) return { w, reps: reps + 1, why: 'reps', miss };
    if (L(w) > 0 && can(up, 1) < lo) return more(hi + 5);          // the next weight up is too big a jump: reps until he can do it there
    // About 2.5% heavier (at least one step); 7.5%, 12.5% … when he keeps saying 3+, one more on a lift he has never done.
    const nw = L(w) > 0 ? Math.max(up, near(o, L(w) * (1.025 + 0.05 * (Math.min(2, run) + (fresh ? 1 : 0))) - base, -1)) : up;
    return { w: nw, reps: L(w) > 0 ? clamp(Math.min(reps, can(nw, 1))) : clamp(reps), why: 'up', miss };
  }
  const short = Math.max(miss, lo - reps - left);                  // reps missing: of the plan, or to reach the range at all
  if (left > 0 && short <= 0) {
    // Above the range: up a step, when he can do the bottom of the range there (20 → 25 lb curls came straight back down).
    if (reps >= hi + 2 && up > w && can(up, 1) >= lo) return { w: up, reps: clamp(Math.min(hi - 2, can(up, 1))), why: 'up', miss };
    // 1 left: a rep fewer, or the next set ends with nothing left (75% of sets then end 1–3 short instead of 61%, weights climb as fast).
    if (left === 1 && reps > lo) return { w, reps: reps - 1, why: 'less', miss };
    return { w, reps: reps < lo ? Math.min(lo, reps + left - 1) : reps, why: 'hold', miss };
  }
  // Nothing left: one or two reps fewer at the same weight while that stays in the range and near the plan — else lighter.
  // (Korey wanted "smaller steps": the weight only moves when the reps can't.)
  const want = clamp(Math.max(goal, reps)), aim = !miss && reps > lo ? Math.max(lo, reps - 2) : reps - 2;
  if (aim >= lo && want - aim <= 3) return { w, reps: Math.min(hi, aim), why: 'less', miss };
  if (down >= w) return left > 0 ? { w, reps, why: 'hold', miss } : { w, reps: fewer(reps), why: 'less', miss };   // nothing lighter
  const cut = Math.min(0.2, 0.04 * (1 + Math.max(0, short))), ideal = L(w) * (1 - cut) - base, nw = Math.min(down, near(o, ideal));
  // A big step down (small dumbbells): the reps make up for it. Not far enough down (the empty bar, pull-ups without weight, more
  // than 20% missed): only the reps he can do there.
  const fit = Math.min(want, can(nw, 1)), low = bw || step(o, nw, -1) >= nw;
  return { w: nw, reps: L(nw) < L(ideal) * 0.95 ? clamp(Math.max(want, can(nw, 2))) : L(nw) > L(ideal) + 1e-6 ? (low ? Math.max(1, fit) : clamp(fit)) : want, why: 'down', miss };
}
