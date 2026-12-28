// How hard it was, 1 to 10, after every run, ride, swim and strength session (Korey, Dec 28 2026: "add perceived effort
// from 1-10 after each workout"). One question everywhere, in place of Too easy / Good / Hard. Pure: node tests/effort.test.mjs
//
// The number alone says little (a 7 is right for intervals and wrong for an easy run), so it's read against what that kind
// of session should feel like (`expected`, Borg's CR10: 2 easy, 5 hard-ish, 7 very hard, 10 all there is) and becomes the
// feel answer the rest of Forge learns from (`feelOf`). The number is kept with it (settings.fb: rpe, exp).

export const WORD = [null, 'Barely moving', 'Very easy', 'Easy', 'Comfortable', 'Some work', 'Working', 'Hard', 'Very hard', 'Nearly all out', 'Everything I had'];
export const valid = (r) => Number.isFinite(+r) && +r >= 1 && +r <= 10;

// [low, high] for a session done as planned. int = easy / mod / hard (howwent.js `intended`), cat = the workout's zone.
export function expected({ sport, int = null, cat = null, secs = 0, test = false } = {}) {
  if (sport === 'strength') return [6, 8];
  if (sport === 'swim') return [4, 6];
  if (test || cat === 'Test') return [9, 10];
  if (int === 'easy') return cat === 'Recovery' ? [1, 3] : (secs || 0) >= (sport === 'run' ? 75 : 120) * 60 ? [3, 5] : [2, 4];
  if (int === 'mod') return [5, 6];
  if (int === 'hard') return /^VO2|Anaerobic/.test(cat || '') ? [7, 9] : [7, 8];
  return null;
}
// The answer the learning works with: easy (room to push), good, hard. "Couldn't finish" is its own button.
export function feelOf(rpe, x = {}) {
  const r = Math.round(+rpe), e = expected(x);
  if (x.sport === 'strength') return r <= 4 ? 'easy' : r <= 8 ? 'good' : 'hard';
  if (x.sport === 'swim') return r <= 3 ? 'easy' : r <= 6 ? 'good' : 'hard';
  if (x.int === 'easy') return r <= 1 ? 'easy' : r <= e[1] ? 'good' : 'hard';
  if (x.int === 'mod') return r <= 3 ? 'easy' : r <= 6 ? 'good' : 'hard';
  if (x.int === 'hard') return r <= 4 ? 'easy' : r <= 6 ? 'good' : 'hard';
  return r <= 3 ? 'easy' : r <= 6 ? 'good' : 'hard';
}
// For a zone ride: the rating that moves its cycling level (cycling.js RATINGS).
export function ratingOf(rpe, int = 'hard') {
  const r = Math.round(+rpe), cut = int === 'easy' ? [1, 3, 5, 7] : int === 'mod' ? [3, 5, 7, 9] : [4, 6, 8, 9];
  return ['easy', 'moderate', 'hard', 'very-hard', 'all-out'][cut.filter((c) => r > c).length];
}
// Points above (+) or below (−) what the session should have felt like; 0 inside it, null when that isn't known.
export const gap = (rpe, exp) => (!valid(rpe) || !exp ? null : +rpe > exp[1] ? +rpe - exp[1] : +rpe < exp[0] ? +rpe - exp[0] : 0);
