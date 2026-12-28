import * as E from '../js/effort.js';
import { voteOf, analyse } from '../js/howwent.js';
import { workoutLoad } from '../js/strain.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
const row = (x) => Array.from({ length: 10 }, (_, i) => E.feelOf(i + 1, x)[0]).join('');
ok(row({ sport: 'run', int: 'hard' }) === 'eeeegghhhh', 'intervals: 1–4 easy, 5–6 good, 7+ hard (as it should be)');
ok(row({ sport: 'run', int: 'mod' }) === 'eeeggghhhh', 'tempo'); ok(row({ sport: 'run', int: 'easy', secs: 2400 }) === 'eggghhhhhh', 'an easy run that feels 5 was hard');
ok(row({ sport: 'run', int: 'easy', secs: 5400 }) === 'egggghhhhh', 'a long run may be a 5'); ok(row({ sport: 'strength' }) === 'eeeegggghh', 'strength'); ok(row({ sport: 'swim' }) === 'eeeggghhhh', 'swim');
for (const x of [{ sport: 'run', int: 'hard' }, { sport: 'bike', int: 'easy' }, { sport: 'bike', int: 'mod' }, { sport: 'strength' }, { sport: 'swim' }, {}]) { const o = { easy: 0, good: 1, hard: 2 }, a = Array.from({ length: 10 }, (_, i) => o[E.feelOf(i + 1, x)]); ok(a.every((v, i) => !i || v >= a[i - 1]), 'a higher number never reads as easier: ' + JSON.stringify(x)); }
const R = ['easy', 'moderate', 'hard', 'very-hard', 'all-out']; for (const int of ['easy', 'mod', 'hard']) { const a = Array.from({ length: 10 }, (_, i) => R.indexOf(E.ratingOf(i + 1, int))); ok(a[0] === 0 && a[9] === 4 && a.every((v, i) => !i || v >= a[i - 1]), `cycling rating climbs (${int}): ${a.join('')}`); }
ok(E.ratingOf(7, 'hard') === 'hard' && E.ratingOf(3, 'easy') === 'moderate', 'the expected effort is "just right"');
ok(E.gap(9, [7, 8]) === 1 && E.gap(5, [7, 8]) === -2 && E.gap(7, [7, 8]) === 0 && E.gap(7, null) === null && E.gap(null, [1, 2]) === null, 'points off what it should feel like');
const v = (rpe, int, more = {}) => voteOf({ sport: 'run', int, rpe, feel: E.feelOf(rpe, { sport: 'run', int, secs: 3000 }), ...more });
ok(v(7, 'hard') === 0 && v(8, 'hard') === 0 && v(9, 'hard') === -0.5 && v(10, 'hard') === -0.5, 'intervals at 7–8 are right; 9–10 lean toward easing');
ok(v(10, 'hard', { test: true }) === 0, 'a test is meant to be a 10'); ok(v(5, 'hard') === 0.5 && v(3, 'hard') === 1, 'intervals at 5 or 3 lean toward pushing'); ok(v(3, 'easy') === 0 && v(6, 'easy') === -1, 'an easy run at 6 leans toward easing');
const a = analyse({ sport: 'run', cat: 'Threshold', secs: 3000, comp: 88, under: 6, over: 6, drift: 3, feel: 'hard', rpe: 7, feelLabel: '7 of 10' }); ok(/You said 7 of 10/.test(a.matchText) && a.vote === 0, a.matchText);
const b = analyse({ sport: 'run', cat: 'Threshold', secs: 3000, comp: 80, under: 10, over: 10, drift: 4, feel: 'hard', rpe: 9, feelLabel: '9 of 10' }); ok(b.vote === -0.5 && /more than/.test(b.matchText), b.matchText);
const L = (o) => workoutLoad({ sport: 'swim', secs: 1800, ...o }).load; ok(L({ rpe: 8, exp: [4, 6], feel: 'hard' }) > L({ rpe: 5, exp: [4, 6], feel: 'good' }) && L({ rpe: 5, exp: [4, 6], feel: 'good' }) > L({ rpe: 2, exp: [4, 6], feel: 'easy' }), `a swim without heart rate is weighed by its effort: ${[2, 5, 8].map((r) => L({ rpe: r, exp: [4, 6], feel: 'good' })).join(' / ')}`);
const P = (o) => workoutLoad({ sport: 'run', secs: 3000, powerTss: 60, avgHr: 150, ...o }).load; ok(P({ rpe: 10, exp: [7, 8], feel: 'hard' }) <= P({}) * 1.2 + 0.1 && P({ rpe: 1, exp: [7, 8], feel: 'easy' }) >= P({}) * 0.85 - 0.1 && P({ rpe: 7, exp: [7, 8], feel: 'hard' }) === P({}), 'with power and heart rate it only nudges the strain');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
