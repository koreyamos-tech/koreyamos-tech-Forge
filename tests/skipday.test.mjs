// Skipping a day on the calendar (plan.js skipDay, settle, tidySkip), and the order strength is offered in (freshOrder).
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
{
  const x = lived('2027-01-05'), q = skip(x, '2027-01-07'), was = on(x.p, '2027-01-07');
  ok(was.some((i) => i.role === 'runQ') && on(q, '2027-01-07').length === 0 && P.isNoGo(q, '2027-01-07', 'home'), 'a skipped day has nothing on it');
  const run = P.itemsIn(q, '2027-01-05', '2027-01-10', 'home').find((i) => i.role === 'runQ'); ok(!!run && run.date > '2027-01-07', `its race-pace run is on another day (${run?.date})`);
  ok(P.itemsIn(q, '2027-01-04', '2027-01-10', 'home').filter(isS).length === 4, 'the week keeps its four strength sessions');
  const said = P.skipSaid(x.p, q, '2027-01-07', { today: '2027-01-05', fallback: 'home' }); ok(/^Thu skipped\. /.test(said.short) && /race-pace run/.test(said.short) && !/undefined|null/.test(said.text), 'and says where things went: ' + said.short);
  ok(all(P.compensate(P.unskipDay(q, '2027-01-07'), x.o).plan) === all(x.p), 'undone: the plan as it was');
  ok(all(P.resetFrom(q, '2027-01-05', { acts: x.acts, fallback: 'home' })) === all(P.resetFrom(x.p, '2027-01-05', { acts: x.acts, fallback: 'home' })), '“Undo my changes” takes it back too');
  ok(!P.compensate(q, { ...x.o, today: '2027-01-08', acts: { ...x.acts, '2027-01-05': on(q, '2027-01-05').map(act), '2027-01-06': on(q, '2027-01-06').map(act) } }).notes.some((n) => /missed/.test(n)), 'a skipped day is never called missed');
  ok(P.normalize(JSON.parse(JSON.stringify(q))).skip['2027-01-07'] === '2027-01-05' && !P.prune(q, '2027-06-01').skip['2027-01-07'], 'kept with the plan, and dropped when it is long over');
}
{ // What he added himself, and a session he moved there.
  const x = lived('2027-01-05'); let p = P.addItem(x.p, { date: '2027-01-06', kind: 'tonal', focus: 'Push', minutes: 45 }); p = P.moveItem(p, on(p, '2027-01-08').find((i) => i.role === 'runE'), '2027-01-06');
  let q = P.compensate(P.skipDay(p, '2027-01-06', { today: '2027-01-05' }), x.o).plan; ok(on(q, '2027-01-06').length === 0, 'what he had put there himself goes too');
  q = P.addItem(q, { date: '2027-01-06', kind: 'tonal', focus: 'Core', minutes: 30 }); ok(names(q, '2027-01-06') === 'Core', 'something added afterwards stays'); q = P.unskipDay(q, '2027-01-06'); ok(on(q, '2027-01-06').some((i) => i.added && i.focus === 'Push'), 'and what he had added comes back with the day');
}
{ // Today, with the run already done.
  const x = lived('2027-01-07', { some: 1 }), q = skip(x, '2027-01-07'); ok(names(q, '2027-01-07') === 'runQ' && on(x.p, '2027-01-07').length === 2, 'today, after the run: what is done stays, the rest goes');
}
{ // Days near a hitch and every weekday, some weeks with misses: the rules hold.
  let n = 0; const broken = {}, keep = (k, w) => { (broken[k] ||= []).push(w); };
  for (const hit of [null, ['2027-01-06', '2027-01-20'], ['2026-12-23', '2027-01-06']]) for (const t of [4, 5, 7, 8]) for (const m of [0, 3]) {
    let k = 0; const x = lived(`2027-01-0${t}`, { hit, miss: () => m > 0 && ++k % m === 0 }), today = x.o.today;
    for (let a = 0; a < 7; a++) {
      const S = P.addDays(today, a), q = skip(x, S), w = `${today} skip ${S} ${hit || ''} ${m}`; n++;
      if (on(q, S).length) keep('left on the day', w);
      const V = (p) => { const v = []; for (let d = today; d <= P.addDays(today, 10); d = P.addDays(d, 1)) { const A = on(p, d), B = on(p, P.addDays(d, 1)); if (A.filter(isS).length > 1) v.push('two strength'); if (A.filter((i) => !isS(i)).length > 1) v.push('two cardio'); if (A.some(P.legsItem) && B.some(P.legsItem)) v.push('legs back to back'); if (A.some(P.legsItem) && B.some(P.keyItem)) v.push('legs before a key session'); if (A.some(hard) && B.some(hard)) v.push('hard runs back to back'); } return v; };
      const was = V(x.p); for (const v of V(q)) if (!was.includes(v)) keep(v, w);
    }
  }
  ok(!Object.keys(broken).length, `${n} skipped days: nothing left on them, never two of a kind on a day, legs apart and never before a key session, hard runs 48 h apart ${JSON.stringify(broken).slice(0, 300)}`);
}
{ // From the check of it: an older app's data, undo later on, two skips, what sat on other days, far ahead, no tri week.
  const isL = (p, a, b) => P.itemsIn(p, a, b, 'home').filter(P.legsItem).length, strengthNow = (p, a, b) => P.itemsIn(p, a, b, 'home').filter(isS).map((i) => `${i.date} ${G(i)[0]}`).join(', ');
  const x = lived('2027-01-05', { some: 1 }), old = structuredClone(x.p); delete old.comp.where.skip;
  const s1 = P.skipDay(old, '2027-01-05', { today: '2027-01-05' }); ok(P.placeChanged(s1, x.o), 'data from the version before: the skip is noticed'); const q1 = P.compensate(s1, x.o).plan;
  ok(names(q1, '2027-01-05') === 'runI' && P.itemsIn(q1, '2027-01-05', '2027-01-11', 'home').filter((i) => i.role === 'runI').length === 1, 'and the run done today isn’t planned again'); ok(!P.placeChanged(q1, x.o) && !P.placeChanged(old, x.o), 'then it is quiet');
  let n = 0, off = 0, legsLost = 0;
  for (const hit of [null, ['2027-01-06', '2027-01-20'], ['2026-12-23', '2027-01-06']]) for (const t of [4, 7]) for (const k of [1, 2, 4]) {
    const y = lived(`2027-01-0${t}`, { hit }), S = P.addDays(y.o.today, k); let a = skip(y, S), b = y.p; const acts = structuredClone(y.acts), D = P.addDays(y.o.today, 1), o = { ...y.o, today: D, acts };
    for (const it of on(a, y.o.today)) (acts[y.o.today] ||= []).push(act(it)); const did = strengthNow(a, y.o.today, y.o.today);
    if (S < D) continue; a = P.compensate(a, o).plan; const before = strengthNow(a, y.o.today, y.o.today); a = P.compensate(P.unskipDay(a, S, { today: D, acts, fallback: 'home' }), o).plan; n++;
    if (strengthNow(a, y.o.today, y.o.today) !== did || before !== did) off++; if (isL(a, y.o.today, P.addDays(y.o.today, 14)) < isL(b, y.o.today, P.addDays(y.o.today, 14)) - 1) legsLost++;
  }
  ok(!off && !legsLost, `undone a day later (${n}): what was trained stays what it was, no leg days lost`);
  let wrong = 0, m = 0; for (const [t, a, b] of [[4, 5, 6], [4, 7, 8], [5, 7, 9], [6, 8, 9], [7, 8, 10]]) { const y = lived(`2027-01-0${t}`), A = `2027-01-${String(a).padStart(2, '0')}`, B = `2027-01-${String(b).padStart(2, '0')}`; let p = P.compensate(P.skipDay(skip(y, A), B, { today: y.o.today }), y.o).plan; for (const z of [A, B]) p = P.compensate(P.unskipDay(p, z, { today: y.o.today, acts: y.acts, fallback: 'home' }), y.o).plan; m++; if (strengthNow(p, y.o.today, '2027-01-17') !== strengthNow(y.p, y.o.today, '2027-01-17') || Object.values(p.edits).some((e) => /skip!$/.test(e.asBy || ''))) wrong++; }
  ok(!wrong, `two skips undone in the order they were made (${m}): the muscles as they were, nothing left behind`);
  const z = lived('2027-01-05', { miss: (i, d) => d === '2027-01-03' && i.role === 'runL' }), mk = P.itemsIn(z.p, '2027-01-05', '2027-01-09', 'home').find((i) => i.madeUp && i.role === 'runL'); if (mk) { const S = mk.date === '2027-01-06' ? '2027-01-07' : '2027-01-06', q = skip(z, S); ok(P.itemsIn(q, '2027-01-05', '2027-01-12', 'home').some((i) => i.id === mk.id), `a long run made up on ${mk.date} stays when ${S} is skipped`); } else ok(false, 'a made-up long run to try it with');
  const far = lived('2027-01-04'), F = '2027-01-20', mv = P.moveItem(far.p, P.itemsOn(far.p, '2027-01-24', 'home').find((i) => i.role === 'runL'), F), q2 = P.compensate(P.skipDay(mv, F, { today: '2027-01-04' }), far.o).plan; ok(!on(q2, F).length && on(q2, '2027-01-24').some((i) => i.role === 'runL') && !P.placeChanged(q2, far.o), 'over two weeks ahead: what he had moved there goes back to its own day');
  ok(P.placeChanged(q2, { ...far.o, today: '2027-01-14' }), 'and it is looked at when it comes near');
  const no = P.normalize({ ...P.defaultPlan(), tri: false, since: '2026-12-01' }), no1 = P.compensate(no, { today: '2027-01-04', fallback: 'home', acts: {} }).plan, no2 = P.compensate(P.skipDay(no1, '2027-01-07', { today: '2027-01-04' }), { today: '2027-01-04', fallback: 'home', acts: {} }).plan; ok(isL(no2, '2027-01-05', '2027-01-24') >= isL(no1, '2027-01-05', '2027-01-24') - 1, 'the plain weekly pattern keeps its leg days');
  ok(!/oday|omorrow/.test(P.skipSaid(x.p, q1, '2027-01-05', { today: '2027-01-05', fallback: 'home' }).text), 'the log has weekdays, not “today”');
}
{ // A day brought back later: its easy ride too, and the leg day that was swapped; offshore the long run isn't lost; a far skip leaves today alone.
  const x = lived('2027-01-05', { miss: (i, d) => d === '2027-01-03' && i.role === 'runL' }), a = skip(x, '2027-01-06'), b = P.compensate(P.unskipDay(a, '2027-01-06', { today: '2027-01-05', acts: x.acts, fallback: 'home' }), x.o).plan;
  ok(names(x.p, '2027-01-06') === names(b, '2027-01-06'), `brought back on its own button: ${names(b, '2027-01-06') || 'nothing'} is there again`);
  const h = lived('2027-01-04', { hit: ['2026-12-31', '2027-01-20'] }), q = skip(h, '2027-01-10'), L = P.itemsIn(q, '2027-01-04', '2027-01-11', 'home').find((i) => i.role === 'runL'); ok(!L || L.date >= '2027-01-08', `offshore, Sunday skipped: the long run ${L ? `on ${L.date}` : 'is let go'}, not midweek as an easy one`);
  const f = lived('2027-01-10'), g = skip(f, '2027-01-19'); let z = g; const acts = structuredClone(f.acts); let same = true;
  for (let d = '2027-01-10'; d <= '2027-01-15'; d = P.addDays(d, 1)) { const was = names(z, d); z = P.compensate(z, { ...f.o, today: d, acts }).plan; if (names(z, d) !== was) same = false; for (const it of on(z, d)) (acts[d] ||= []).push(act(it)); }
  ok(same, 'a skip nine days ahead never changes what a day has on the day itself');
}
{ // Into a hitch, brought back two days later: the week keeps its leg days.
  const h = lived('2027-01-05', { hit: ['2027-01-06', '2027-01-20'] }); let z = skip(h, '2027-01-07'); const acts = structuredClone(h.acts), n = (p) => P.itemsIn(p, '2027-01-04', '2027-01-10', 'home').filter(P.legsItem).length, was = n(z);
  for (let d = '2027-01-05'; d < '2027-01-07'; d = P.addDays(d, 1)) { for (const it of on(z, d)) (acts[d] ||= []).push(act(it)); z = P.compensate(z, { ...h.o, today: P.addDays(d, 1), acts }).plan; }
  z = P.compensate(P.unskipDay(z, '2027-01-07', { today: '2027-01-07', acts, fallback: 'home' }), { ...h.o, today: '2027-01-07', acts }).plan; ok(n(z) === was && was === 2 && !z.comp.legs, `brought back two days later: still ${n(z)} leg days that week`);
}
{ // The order the lists have.
  const x = lived('2027-01-05'), o = { ...x.o, last: {} }, F = (d, e = {}) => P.freshOrder(x.p, d, { ...o, ...e });
  for (const d of ['2027-01-05', '2027-01-07', '2027-01-08', '2027-01-11']) ok(F(d)[0].g === G(on(x.p, d).find(isS))[0] && F(d)[0].why === 'already planned this day', `${d}: what the plan trains comes first (${F(d).map((y) => y.g).join(', ')})`);
  const free = F('2027-01-06'); ok(free[0].g !== 'legs' && free.at(-1).g === 'legs' && free.at(-1).why === 'trained the day before', `a free day between leg days: not legs (${free.map((y) => `${y.g} ${y.days}`).join(', ')})`);
  const p = P.normalize({ ...P.defaultPlan(), tri: true, raceType: '10k', modes: { home: { tonal: false, gym: false }, hitch: { tonal: false, gym: false } } });
  const y = P.freshOrder(p, '2027-01-06', { today: '2027-01-05', fallback: 'home', acts: { '2027-01-04': [{ kind: 'tonal', groups: ['pull'] }], '2027-01-02': [{ kind: 'gym', groups: ['legs'] }] }, last: { push: '2026-12-20' } }); ok(y.map((z) => z.g).join() === 'push,pull,legs' && y[0].days === 17 && y[2].why === 'hard session the day after', 'else the one that waited longest, legs behind when a hard run is next: ' + y.map((z) => `${z.g} ${z.days}`).join(', '));
}
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
