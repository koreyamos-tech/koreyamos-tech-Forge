// Run workouts by type and length. Run: node tests/runs.test.mjs
import { TYPES, LENGTHS, runOptions, resolveRun } from '../js/runs.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const mins = (w) => w.steps.reduce((a, s) => a + s.d, 0) / 60;
const work = (w, lo, hi) => w.steps.filter((s) => s.p >= lo && s.p < hi).reduce((a, s) => a + s.d, 0) / 60;
const band = { endurance: [0.7, 0.8], tempo: [0.8, 0.9], sweetspot: [0.87, 0.93], threshold: [0.9, 1.0], vo2: [1.0, 1.16] };

for (const [t, name] of TYPES) for (const m of LENGTHS) {
  const o = runOptions(t, m);
  const bad = o.filter((w) => Math.abs(mins(w) - m) > Math.max(6, m * 0.15));
  if (bad.length) ok(false, `${name} ${m} min: ${bad.map((w) => `${w.name}=${mins(w).toFixed(0)}`).join(', ')}`);
  if (o.length !== 3 || new Set(o.map((w) => w.id)).size !== 3) ok(false, `${name} ${m}: three different options`);
  if (o.some((w) => resolveRun(w.id)?.name !== w.name)) ok(false, `${name} ${m}: id rebuilds the same workout`);
  if (t !== 'endurance' && o.some((w) => work(w, ...band[t]) < 8)) ok(false, `${name} ${m}: ≥ 8 min in its zone`);
}
ok(fails === 0, 'every type × length: 3 options, about the asked length, id round-trips, real time in the zone');
const e = runOptions('endurance', 60);
ok(e.every((w) => w.steps.every((s) => (s.p2 ?? s.p) <= 0.86)), 'endurance never goes past race power');
const v = runOptions('vo2', 45).map((w) => w.steps.filter((s) => s.label === 'Interval').length);
ok(v.every((n) => n >= 3), `VO2 has 3+ repeats (${v})`);
ok(runOptions('threshold', 50, -1)[0].variant === 'Easier' && runOptions('threshold', 50, 1)[0].variant === 'Harder' && runOptions('threshold', 50)[0].variant === 'Productive',
  'feedback picks which option leads');
ok(resolveRun('rx:nope:1:40') === null && resolveRun('gen:x') === null, 'unknown ids → null');
ok(/sweet spot/i.test(resolveRun('rx:sweetspot:1:50').why) && resolveRun('rx:power:1:50') === null, 'Sweet Spot replaced Power');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
