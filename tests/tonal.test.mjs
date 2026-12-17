// Tonal class variety: no repeats too soon, still coach-led first, stable within a day. Run: node tests/tonal.test.mjs
import { pickTonalList } from '../js/today.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const coaches = ['c-ash', 'c-bea', 'c-cam', 'c-dan', 'c-eve'];
const lib = Array.from({ length: 30 }, (_, i) => ({
  id: `k${i}`, title: `Legs class ${i}`, type: 'Strength', style: '', tags: [], desc: '', level: 'INTERMEDIATE', min: 30,
  coachId: coaches[i % 5], published: `2026-${String(12 - Math.floor(i / 3)).padStart(2, '0')}-01`, regions: ['Quads'],
}));
lib.push({ id: 'custom', title: 'My custom legs', type: 'Custom', coachId: '00000000-x', min: 30, published: '2026-12-15', tags: [], desc: '' });
const iso = (d) => d.toISOString().slice(0, 10);

// 21 days of the same focus: Forge suggests, Korey does what was suggested every other day.
const seen = {}, done = [], picks = [];
for (let n = 0; n < 21; n++) {
  const day = iso(new Date(Date.UTC(2026, 11, 1 + n)));
  const a = pickTonalList(lib, done, false, { seen, day });
  const again = pickTonalList(lib, done, false, { seen, day });
  if (n === 3) ok(a.map((w) => w.id).join() === again.map((w) => w.id).join(), 'same list when asked twice on one day');
  const p = a[0];
  picks.push({ day, id: p.id, coach: p.coachId });
  seen[p.id] = day;
  if (n % 2 === 0) done.push({ name: p.title, start: day + 'T18:00:00Z' });
}
const ids = picks.map((p) => p.id);
console.log(ids.join(' '));
ok(new Set(ids).size === ids.length, `21 days, 21 different classes (${new Set(ids).size})`);
const coachRuns = picks.filter((p, i) => i && p.coach === picks[i - 1].coach).length;
ok(coachRuns <= 4, `coach changes most days (same coach twice in a row ${coachRuns}×)`);
ok(!ids.includes('custom'), 'custom (no-coach) workout never picked over coach-led classes');
ok(new Set(ids.slice(0, 7)).size === 7, 'first week: 7 different classes');
const newest = lib.slice(0, 8).map((w) => w.id);
ok(ids.slice(0, 7).filter((id) => newest.includes(id)).length >= 4, 'newer classes still favoured');

// a class done 10 days ago is not offered; one done 40 days ago can come back
const day = '2026-12-20';
const d10 = pickTonalList(lib, [{ name: 'Legs class 0', start: '2026-12-10T18:00:00Z' }], false, { day });
ok(!d10.some((w) => w.id === 'k0'), 'done 10 days ago → not offered');
const d40 = pickTonalList(lib, [{ name: 'Legs class 0', start: '2026-11-10T18:00:00Z' }], false, { day });
ok(d40.length === 5, 'done 40 days ago → allowed back');
// today's suggestion stays put even after it's recorded as seen
const t = pickTonalList(lib, [], false, { day })[0];
const t2 = pickTonalList(lib, [], false, { day, seen: { [t.id]: day, k1: '2026-12-18' } })[0];
ok(t2.id === t.id, 'today’s pick stays today’s pick');
// tiny library: still returns something rather than nothing
ok(pickTonalList(lib.slice(0, 2), [{ name: 'Legs class 0', start: '2026-12-19' }, { name: 'Legs class 1', start: '2026-12-19' }], false, { day }).length > 0, 'tiny library still gives a class');
// heavy (70.3 legs) still prefers strength-style over HIIT
const hiit = [...lib.slice(0, 6), { ...lib[6], id: 'h', title: 'Leg HIIT burn', published: '2026-12-16' }];
ok(pickTonalList(hiit, [], false, { heavy: true, day })[0].id !== 'h', 'heavy leg day: HIIT not first');

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
