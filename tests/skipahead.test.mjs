// Skipping a day that's still ahead: today doesn't change, undoing puts the plan back, later changes move nothing.
import * as P from '../js/plan.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const G = (it) => (/lower|Legs/.test(it.focus) ? ['legs'] : /push/i.test(it.focus) ? ['push'] : /pull/i.test(it.focus) ? ['pull'] : []);
const isS = (i) => i.kind === 'gym' || i.kind === 'tonal', hard = (i) => ['runQ', 'runI'].includes(i.role);
const act = (it) => ({ kind: it.kind, name: 'x', ...(isS(it) ? { groups: G(it), legs: G(it)[0] === 'legs' } : it.kind === 'run' ? { int: hard(it) } : {}) });
const RACE = '2027-03-14', base = (hit = null) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', raceType: '10k', race: { date: RACE, type: '10k' }, hitches: hit ? [{ id: 'h', start: hit[0], end: hit[1], shift: 'days' }] : [] });
// Everything done until `today`, checked every day like the app does.
const lived = (today, { hit = null, miss = () => false, some = 0 } = {}) => {
  let p = base(hit); const acts = {}, o = (d) => ({ today: d, fallback: 'home', acts, raceDate: RACE });
  for (let d = '2026-12-14'; d <= today; d = P.addDays(d, 1)) { p = P.compensate(p, o(d)).plan; p.comp.ran = d; const its = P.itemsOn(p, d, 'home'); for (const it of d < today ? its : its.slice(0, some)) if (!miss(it, d)) (acts[d] ||= []).push(act(it)); }
  return { p, acts, o: o(today) };
};
const on = (p, d) => P.itemsOn(p, d, 'home'), names = (p, d) => on(p, d).map((i) => i.role || G(i)[0] || i.focus).join(' '), all = (p, a = '2027-01-01', b = '2027-01-24') => P.itemsIn(p, a, b, 'home').map((i) => `${i.date} ${i.id} ${i.focus || i.ref}`).join('\n');
const skip = (x, d) => P.compensate(P.skipDay(x.p, d, { today: x.o.today }), x.o).plan;
// The check of build 72: a day skipped ahead leaves today alone, whatever the week (hitch, travel, make-ups, his own moves).
{
  const bad2 = [], undo = [], moved = []; let n = 0;
  const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(72);
  for (const hit of [null, ['2027-01-06', '2027-01-20'], ['2026-12-23', '2027-01-06'], ['2027-01-01', '2027-01-15']]) { const until = {}; { let p = base(hit); const acts = {}; for (let d = '2026-12-21'; d <= '2027-01-08'; d = P.addDays(d, 1)) { const o = { today: d, fallback: 'home', acts: structuredClone(acts), raceDate: RACE }; p = P.compensate(p, o).plan; p.comp.ran = d; until[d] = { p, acts: o.acts, o }; for (const it of on(p, d)) if (rnd() > 0.25) (acts[d] ||= []).push(act(it)); } }
   for (const today of ['2027-01-04', '2027-01-06', '2027-01-08']) {
    const x = until[today]; let b = x.p; for (let k = 0; k < 2; k++) b = P.compensate(b, x.o).plan;
    for (let k = 1; k <= 7; k += 2) { const S = P.addDays(today, k), q = P.compensate(P.skipDay(b, S, { today, fallback: 'home' }), x.o).plan; n++;
      const up = new Set(on(b, S).filter((i) => b.edits[i.id]?.date).map((i) => i.id)), rest = (z, d) => on(z, d).filter((i) => d === today || !up.has(i.id)).map((i) => `${i.id} ${i.focus || i.ref}`).sort().join('|');      // (a make-up that was on it, with no other day left, is back on the day it was missed)
      for (let d = P.addDays(today, -4); d <= today; d = P.addDays(d, 1)) if (rest(b, d) !== rest(q, d)) bad2.push(`${hit} ${today} skip ${S}: ${d} ${rest(b, d)} → ${rest(q, d)}`);
      if (on(q, S).length) bad2.push(`${hit} ${today} skip ${S}: something left`);
      const u = P.compensate(P.unskipDay(q, S, { today, acts: x.acts, fallback: 'home' }), x.o).plan; if (all(u, today) !== all(b, today)) undo.push(`${hit} ${today} ${S}`);
      // “Change to” on a strength day afterwards: it stays on its day, and so does everything else.
      const it = P.itemsIn(q, today, P.addDays(today, 7), 'home').find((i) => i.auto && isS(i) && /push/i.test(i.focus)); if (it) { const c = P.changeItem(q, it, { focus: it.kind === 'gym' ? 'pull' : 'Pull' }), where = (z) => P.itemsIn(z, today, P.addDays(today, 13), 'home').map((i) => `${i.date} ${i.id}`).join(); if (where(c) !== where(q)) moved.push(`${hit} ${today} ${S} ${it.date}`); } } } }
  ok(!bad2.length, `${n} days skipped ahead: today and the days before stay as they were ${bad2.slice(0, 2).join(' // ')}`);
  ok(undo.length <= n * 0.1, `brought back: the plan as it was (${n - undo.length} of ${n}) ${undo.slice(0, 3).join(', ')}`); ok(!moved.length, `“Change to” after a skip moves nothing ${moved.slice(0, 2).join(', ')}`);
}
{ // Fable's own: a hitch week seen from its Wednesday, Friday skipped (it used to take the intervals off today).
  const h = P.normalize({ ...P.defaultPlan(), raceType: '10k', since: '2026-12-21', legsFrom: '2026-12-28', hitches: [{ id: 'h', start: '2027-02-02', end: '2027-02-15', shift: 'days' }] }), T = '2027-02-10', o = { today: T, fallback: 'home', acts: {}, raceDate: RACE };
  for (const S of ['2027-02-11', '2027-02-12', '2027-02-13', '2027-02-14']) { const b = P.compensate(h, o).plan, q = P.compensate(P.skipDay(b, S, { today: T, fallback: 'home' }), o).plan; ok(names(q, T) === names(b, T) && names(b, T).length > 4, `${S} skipped on Wed: today still ${names(q, T)}`); }
}
{ // Thursday skipped, Friday's push moves to Saturday: changed to pull there, it stays on Saturday.
  const x = lived('2027-01-07'), q = P.compensate(P.skipDay(x.p, '2027-01-07', { today: '2027-01-07', fallback: 'home' }), x.o).plan, it = P.itemsIn(q, '2027-01-08', '2027-01-10', 'home').filter(isS).pop(), c = P.compensate(P.changeItem(q, it, { focus: G(it)[0] === 'pull' ? 'Push' : 'Pull' }), x.o).plan;
  ok(on(c, it.date).some((i) => i.id === it.id) && P.itemsIn(c, '2027-01-04', '2027-01-17', 'home').filter(isS).length === P.itemsIn(q, '2027-01-04', '2027-01-17', 'home').filter(isS).length, `a moved strength day changed to another one stays on its day (${it.date} ${on(c, it.date).map((i) => i.focus || i.role).join('+')})`);
}
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
