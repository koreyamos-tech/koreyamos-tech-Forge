// node tests/plan.test.mjs — calendar rules: offshore no-go Tuesdays (travel / shift swap) and making up missed sessions.
import * as P from '../js/plan.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const hitch = { id: 'h', start: '2027-01-06', end: '2027-01-19', shift: 'nights', swapAt: '2027-01-12' };
const isStr = (i) => i.kind === 'gym' || i.kind === 'tonal';
const legs = (i) => isStr(i) && /lower|Legs/.test(i.focus || '');
const KEY = (i) => P.KEY_ROLES.includes(i.role) || i.quality;
const week = (plan, mon) => Array.from({ length: 7 }, (_, i) => P.addDays(mon, i)).map((d) => ({ d, items: P.itemsOn(plan, d, 'home') }));

for (const rt of ['703', '10k', 'bike', 'duathlon']) {
  const plan = { ...P.defaultPlan(), raceType: rt, hitches: [hitch] };
  const w = week(plan, '2027-01-11');            // a full offshore week
  const all = w.flatMap((x) => x.items);
  const raw = { ...P.defaultPlan(), raceType: rt, hitches: [hitch], noGo: { hitch: [] } };
  const rawAll = week(raw, '2027-01-11').flatMap((x) => x.items);
  ok(!w[1].items.length, `${rt}: offshore Tuesday has nothing planned`);
  ok(all.filter(isStr).length === 4, `${rt}: strength still 4× that week`);
  ok(rawAll.filter(KEY).every((k) => all.some((i) => i.id === k.id)), `${rt}: every key session of the week still happens (${rawAll.filter(KEY).map((i) => i.role).join(', ')})`);
  ok(w.every((x) => x.items.filter(isStr).length <= 1 && x.items.filter(KEY).length <= 1), `${rt}: one strength and at most one key session a day`);
  ok(w.every((x, i) => !(x.items.some(legs) && w[i + 1]?.items.some(legs))), `${rt}: no leg days back to back`);
  ok(!all.some((i) => i.kind === 'swim'), `${rt}: no swims offshore`);
}
{
  const plan = { ...P.defaultPlan(), hitches: [hitch] };
  ok(P.isNoGo(plan, '2027-01-05', 'home'), 'the travel Tuesday before the hitch (it starts Wednesday) is a no-go day');
  ok(P.isNoGo(plan, '2027-01-19', 'home'), 'the last Tuesday of the hitch (travel home) is a no-go day');
  ok(!P.isNoGo(plan, '2027-01-26', 'home') && P.itemsOn(plan, '2027-01-26', 'home').length > 0, 'a home Tuesday is a normal training day');
  ok(P.shiftOn(plan, '2027-01-11') === 'nights' && P.shiftOn(plan, '2027-01-13') === 'days', 'nights → days swap mid-hitch');
  ok(P.itemsOn(plan, '2027-01-14', 'home').find((i) => i.kind === 'gym')?.profile === 'days', 'gym after the swap uses the day-shift gym');
  const added = P.addItem(plan, { date: '2027-01-12', kind: 'bike', ref: 'b-recovery-40' });
  ok(P.itemsOn(added, '2027-01-12', 'home').length === 1, 'you can still add a workout on a no-go day');
  const off = { ...plan, noGo: { hitch: [] } };
  ok(P.itemsOn(off, '2027-01-12', 'home').length > 0, 'no-go days can be switched off');
  ok(P.normalize({}).noGo.hitch[0] === 1, 'Tuesday is the default no-go day');
}

// Missed sessions.
{
  const plan = { ...P.defaultPlan(), raceType: '703', since: '2027-01-13', hitches: [hitch] };
  const wed = P.itemsOn(plan, '2027-01-13', 'home');
  const q = wed.find((i) => i.quality);
  console.log('  Wednesday:', wed.map(P.sessionName));
  // Wednesday: did the gym, missed the quality ride. Today = Thursday (the next quality ride is Monday).
  const acts = { '2027-01-13': wed.filter((i) => i !== q).map((i) => ({ kind: i.kind, name: 'x' })) };
  const r = P.compensate(plan, { today: '2027-01-14', fallback: 'home', acts });
  console.log('  notes:', r.notes);
  const moved = P.itemsIn(r.plan, '2027-01-14', '2027-01-20', 'home').find((i) => i.id === q.id);
  ok(moved && moved.madeUp === '2027-01-13', `missed quality ride moved to ${moved?.date}`);
  ok(moved && !P.itemsOn(r.plan, moved.date, 'home').some((i) => i.id !== moved.id && (P.KEY_ROLES.includes(i.role) || i.quality)), 'not stacked on another key session');
  ok(!P.isNoGo(r.plan, moved.date, 'home'), 'never moved onto a no-go day');
  ok(P.itemsIn(r.plan, '2027-01-13', '2027-01-13', 'home').every((i) => i.id !== q.id), 'gone from the day it was missed');
  const again = P.compensate(r.plan, { today: '2027-01-14', fallback: 'home', acts });
  ok(!again.notes.length, 'each missed session is looked at once');
  // The ride turns up late (Strava synced after the check): it goes back, and what it replaced comes back too.
  const late = P.compensate(r.plan, { today: '2027-01-14', fallback: 'home', acts: { '2027-01-13': wed.map((i) => ({ kind: i.kind, name: 'x' })) } });
  const back = P.itemsIn(late.plan, '2027-01-13', '2027-01-20', 'home');
  ok(back.find((i) => i.id === q.id)?.date === '2027-01-13' && P.itemsOn(late.plan, moved.date, 'home').length === P.itemsOn(plan, moved.date, 'home').length && late.notes.some((n) => /turned up/.test(n)), 'a session that turns up late is put back');
  // Late again: the make-up day (Fri) has passed with nothing done, then Wednesday's ride turns up — still put back.
  const late2 = P.compensate(r.plan, { today: '2027-01-16', fallback: 'home', acts: { '2027-01-13': wed.map((i) => ({ kind: i.kind, name: 'x' })), '2027-01-14': P.itemsOn(r.plan, '2027-01-14', 'home').map((i) => ({ kind: i.kind, name: 'x' })) } });
  ok(P.itemsIn(late2.plan, '2027-01-13', '2027-01-13', 'home').some((i) => i.id === q.id) && !late2.notes.some((n) => /already a make-up/.test(n)), 'a make-up whose day has passed is still put back when the session turns up');
  // Moving a make-up yourself gives back what it replaced.
  const before15 = P.itemsOn(plan, moved.date, 'home').length;
  const mv = P.moveItem(r.plan, moved, '2027-01-17');
  ok(P.itemsOn(mv, moved.date, 'home').length === before15 && !P.itemsIn(mv, '2027-01-17', '2027-01-17', 'home').find((i) => i.id === q.id)?.madeUp, 'moving a make-up brings back the session it replaced');
  ok(P.itemsOn(P.removeItem(r.plan, moved), moved.date, 'home').length === before15, 'removing a make-up brings back the session it replaced');
  // Something already done today: a make-up never goes onto today (it would take that session's place and its tick).
  {
    const hp = { ...P.defaultPlan(), raceType: '703', since: '2027-02-01' };
    const tue = P.itemsOn(hp, '2027-02-02', 'home'), wedI = P.itemsOn(hp, '2027-02-03', 'home');
    const qq = tue.find((i) => i.quality);
    const a2 = { '2027-02-02': tue.filter((i) => i !== qq).map((i) => ({ kind: i.kind, name: 'x' })), '2027-02-03': wedI.filter((i) => i.kind === 'bike').map(() => ({ kind: 'bike', name: 'Easy spin 6am' })) };
    const r5 = P.compensate(hp, { today: '2027-02-03', fallback: 'home', acts: a2 });
    const where = P.itemsIn(r5.plan, '2027-02-03', '2027-02-09', 'home').find((i) => i.id === qq.id);
    console.log('  done-today case:', r5.notes);
    ok(qq && wedI.some((i) => i.kind === 'bike') && (!where || where.date !== '2027-02-03'), 'nothing is made up onto today once a workout is done today');
  }
  // An easy session is let go.
  const easyDay = week(plan, '2027-01-11').find((x) => x.items.some((i) => i.role === 'E' || i.role === 'runE'));
  const e = easyDay.items.find((i) => i.role === 'E' || i.role === 'runE');
  const r2 = P.compensate({ ...plan, since: easyDay.d }, { today: P.addDays(easyDay.d, 1), fallback: 'home', acts: { [easyDay.d]: easyDay.items.filter((i) => i !== e).map((i) => ({ kind: i.kind === 'tonal' ? 'tonal' : i.kind, name: 'x' })) } });
  ok(r2.notes.some((n) => /easy/i.test(n) && /aren't made up/.test(n)) && !P.itemsIn(r2.plan, P.addDays(easyDay.d, 1), P.addDays(easyDay.d, 7), 'home').some((i) => i.id === e.id), 'a missed easy session is let go');
  // Close to the race: rest wins.
  const r3 = P.compensate(plan, { today: '2027-01-14', fallback: 'home', acts, raceDate: '2027-01-16' });
  ok(r3.notes.some((n) => /race/.test(n)), 'not made up 3 days before the race');
  // Nothing happens to sessions that were done.
  const done = { '2027-01-13': wed.map((i) => ({ kind: i.kind, name: 'x' })) };
  ok(!P.compensate(plan, { today: '2027-01-14', fallback: 'home', acts: done }).notes.length, 'done sessions are left alone');
}
// Brute force: miss everything on one day, make up the next morning — across home + hitch weeks, every race type.
{
  const bad = [];
  for (const raceType of ['703', '10k', 'bike', 'duathlon']) {
    const plan = { ...P.defaultPlan(), raceType, since: '2026-12-28', hitches: [{ id: 'h', start: '2027-01-06', end: '2027-01-19', shift: 'nights', swapAt: '2027-01-13' }] };
    for (let d = '2026-12-28'; d <= '2027-01-31'; d = P.addDays(d, 1)) {
      const today = P.addDays(d, 1);
      const acts = {};
      for (let x = P.addDays(today, -4); x < today; x = P.addDays(x, 1)) if (x !== d) acts[x] = P.itemsOn(plan, x, 'home').map((i) => ({ kind: i.kind, name: 'x' }));
      const r = P.compensate(plan, { today, fallback: 'home', acts });
      const legs = (x) => P.itemsOn(r.plan, x, 'home').some((i) => /lower|Legs/.test(i.focus || '') && (i.kind === 'gym' || i.kind === 'tonal'));
      const longOn = (x, role) => P.itemsOn(r.plan, x, 'home').some((i) => i.role === role);
      for (let x = today; x <= P.addDays(today, 6); x = P.addDays(x, 1)) {
        const its = P.itemsOn(r.plan, x, 'home');
        const mu = its.filter((i) => i.madeUp);
        if (!mu.length) continue;
        if (its.filter((i) => P.KEY_ROLES.includes(i.role) || i.quality).length > 1) bad.push(`${raceType} ${d}: two key sessions on ${x}`);
        if (mu.some((i) => /lower|Legs/.test(i.focus || '')) && (legs(P.addDays(x, -1)) || legs(P.addDays(x, 1)))) bad.push(`${raceType} ${d}: back-to-back legs at ${x}`);
        if (mu.some((i) => ['L', 'runL'].includes(i.role) && [-2, -1, 1, 2].some((k) => longOn(P.addDays(x, k), i.role)))) bad.push(`${raceType} ${d}: two long ${x} sessions 2 days apart`);
        if (P.isNoGo(r.plan, x, 'home')) bad.push(`${raceType} ${d}: made up onto a no-go day ${x}`);
        if (P.locationOn(r.plan, x, 'home') === 'hitch' && its.some((i) => i.kind === 'swim')) bad.push(`${raceType} ${d}: swim offshore ${x}`);
      }
    }
  }
  if (bad.length) console.log(bad.slice(0, 10).join('\n'));
  ok(!bad.length, `make-ups keep the rules (${bad.length} problems)`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
