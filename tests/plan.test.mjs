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

// Offshore week with Tuesday off: the race-pace run goes first (Wednesday, fresh legs after the off day), the quality
// ride the day after; the legs rules still hold.
for (const rt of ['703', 'duathlon']) {
  const plan = { ...P.defaultPlan(), raceType: rt, hitches: [hitch] };
  for (const mon of ['2027-01-04', '2027-01-11']) {
    const w = week(plan, mon);
    const wed = w[2].items, thu = w[3].items;
    ok(wed.some((i) => i.role === 'runQ' && i.noGoSwap) && thu.some((i) => i.quality && i.noGoFrom), `${rt} ${mon}: race-pace run Wednesday, quality ride Thursday`);
    ok(!w[1].items.some(legs) && !w[1].items.some(KEY), `${rt} ${mon}: nothing heavy the day before the run`);
    ok(w.every((x, i) => !(x.items.some(legs) && w[i + 1]?.items.some(KEY))), `${rt} ${mon}: no heavy legs the day before a key session`);
  }
  // At home nothing moves.
  const hw = week({ ...P.defaultPlan(), raceType: rt }, '2027-02-01');
  ok(hw[1].items.some((i) => i.quality) && hw[3].items.some((i) => i.role === 'runQ'), `${rt}: home week keeps Tue ride, Thu run`);
}
// Run-race week offshore: Tuesday's intervals move to Wednesday, so the race-pace run moves off Thursday (two hard runs
// back to back) to the week's next easy-run day, its strength going along.
for (const rt of ['10k', '5k', 'half', 'marathon']) {
  const plan = { ...P.defaultPlan(), raceType: rt, hitches: [hitch] };
  for (const mon of ['2027-01-04', '2027-01-11']) {
    const w = week(plan, mon);
    const iI = w.findIndex((x) => x.items.some((i) => i.role === 'runI')), iQ = w.findIndex((x) => x.items.some((i) => i.role === 'runQ'));
    ok(iI >= 0 && iQ >= 0 && Math.abs(iQ - iI) >= 2, `${rt} ${mon}: intervals ${w[iI]?.d}, race-pace run ${w[iQ]?.d} — not back to back`);
    ok(w[iQ].items.some((i) => i.role === 'runQ' && i.noGoSpace), `${rt} ${mon}: the moved run says why`);
    ok(w.every((x, i) => !(x.items.some(legs) && w[i + 1]?.items.some(KEY))), `${rt} ${mon}: no heavy legs the day before a key session`);
    ok(w.filter((x) => x.items.some((i) => i.kind === 'gym' || i.kind === 'tonal')).length >= 4, `${rt} ${mon}: strength still 4×`);
  }
  const hw = week({ ...P.defaultPlan(), raceType: rt }, '2027-02-01');
  ok(hw[1].items.some((i) => i.role === 'runI') && hw[3].items.some((i) => i.role === 'runQ'), `${rt}: home week keeps Tue intervals, Thu race pace`);
}
// Missed sessions.
{
  // Offshore, the swap-back week: Wednesday's race-pace run missed (the gym done), today Thursday (quality ride today,
  // brick Saturday). Friday sits next to Thursday's ride — a hard session in the other sport — so the run goes there,
  // a notch easier, and Today applies it.
  const plan = { ...P.defaultPlan(), raceType: '703', since: '2027-01-13', hitches: [hitch] };
  const wed = P.itemsOn(plan, '2027-01-13', 'home');
  const q = wed.find((i) => i.role === 'runQ');
  console.log('  Wednesday:', wed.map(P.sessionName));
  const acts = { '2027-01-13': wed.filter((i) => i !== q).map((i) => ({ kind: i.kind, name: 'x' })) };
  const r = P.compensate(plan, { today: '2027-01-14', fallback: 'home', acts });
  console.log('  notes:', r.notes);
  const fri = P.itemsIn(r.plan, '2027-01-14', '2027-01-20', 'home').find((i) => i.id === q.id && i.madeUp);
  ok(fri?.date === '2027-01-15' && /quality ride/.test(fri.easier || ''), `missed race-pace run made up the next day after the ride, a notch easier (${fri?.date}, ${fri?.easier})`);
  ok(r.notes.some((n) => /a notch easier since it sits next to Thu's quality ride — Today takes it down a notch on the day/.test(n)), 'and the note says so');
  const again = P.compensate(r.plan, { today: '2027-01-14', fallback: 'home', acts });
  ok(!again.notes.length, 'each missed session is looked at once');
}
{
  // A missed long run (long sessions keep their own rules): Sunday's long run, today Monday.
  const plan = { ...P.defaultPlan(), raceType: '703', since: '2027-01-10', hitches: [hitch] };
  const sun = P.itemsOn(plan, '2027-01-10', 'home');
  const q = sun.find((i) => i.role === 'runL');
  const acts = { '2027-01-10': sun.filter((i) => i !== q).map((i) => ({ kind: i.kind, name: 'x' })) };
  const today = '2027-01-11';
  const r = P.compensate(plan, { today, fallback: 'home', acts });
  console.log('  notes:', r.notes);
  const moved = P.itemsIn(r.plan, today, '2027-01-16', 'home').find((i) => i.id === q.id);
  ok(moved && moved.madeUp === '2027-01-10', `missed long run moved to ${moved?.date}`);
  ok(moved && !P.itemsOn(r.plan, moved.date, 'home').some((i) => i.id !== moved.id && (P.KEY_ROLES.includes(i.role) || i.quality)), 'not stacked on another key session');
  ok(!P.isNoGo(r.plan, moved.date, 'home'), 'never moved onto a no-go day');
  ok(P.itemsIn(r.plan, '2027-01-10', '2027-01-10', 'home').every((i) => i.id !== q.id), 'gone from the day it was missed');
  const again = P.compensate(r.plan, { today, fallback: 'home', acts });
  ok(!again.notes.length, 'each missed session is looked at once');
  // The run turns up late (Strava synced after the check): it goes back, and what it replaced comes back too.
  const all = { '2027-01-10': sun.map((i) => ({ kind: i.kind, name: 'x' })) };
  const late = P.compensate(r.plan, { today, fallback: 'home', acts: all });
  const back = P.itemsIn(late.plan, '2027-01-10', '2027-01-16', 'home');
  ok(back.find((i) => i.id === q.id)?.date === '2027-01-10' && P.itemsOn(late.plan, moved.date, 'home').length === P.itemsOn(plan, moved.date, 'home').length && late.notes.some((n) => /turned up/.test(n)), 'a session that turns up late is put back');
  // Late again: the make-up day has passed with nothing done, then Sunday's run turns up — still put back.
  const a2 = { ...all };
  for (let x = today; x < moved.date; x = P.addDays(x, 1)) a2[x] = P.itemsOn(r.plan, x, 'home').map((i) => ({ kind: i.kind, name: 'x' }));
  const late2 = P.compensate(r.plan, { today: P.addDays(moved.date, 1), fallback: 'home', acts: a2 });
  ok(P.itemsIn(late2.plan, '2027-01-10', '2027-01-10', 'home').some((i) => i.id === q.id) && !late2.notes.some((n) => /already a make-up/.test(n)), 'a make-up whose day has passed is still put back when the session turns up');
  // Moving a make-up yourself gives back what it replaced.
  const beforeN = P.itemsOn(plan, moved.date, 'home').length;
  const mv = P.moveItem(r.plan, moved, '2027-01-15');
  ok(P.itemsOn(mv, moved.date, 'home').length === beforeN && !P.itemsIn(mv, '2027-01-15', '2027-01-15', 'home').find((i) => i.id === q.id)?.madeUp, 'moving a make-up brings back the session it replaced');
  ok(P.itemsOn(P.removeItem(r.plan, moved), moved.date, 'home').length === beforeN, 'removing a make-up brings back the session it replaced');
}
{
  // Home week: a missed Tuesday quality ride with Thursday's race-pace run. Checked Wednesday: Wednesday (the next day,
  // next to a hard session in the other sport) a notch easier. Checked Thursday: never on Thursday (same day as the
  // run); Friday only when the weekend isn't two long days (no 3 hard days in a row); else +10 min race power in
  // Saturday's long ride.
  const hp = { ...P.defaultPlan(), raceType: '703', since: '2027-02-01' };
  const tue = P.itemsOn(hp, '2027-02-02', 'home');
  const qq = tue.find((i) => i.quality);
  ok(P.itemsOn(hp, '2027-02-04', 'home').some((i) => i.role === 'runQ'), 'home week: race-pace run on Thursday');
  const a = { '2027-02-02': tue.filter((i) => i !== qq).map((i) => ({ kind: i.kind, name: 'x' })) };
  const rw = P.compensate(hp, { today: '2027-02-03', fallback: 'home', acts: a });
  const ww = P.itemsIn(rw.plan, '2027-02-03', '2027-02-09', 'home').find((i) => i.id === qq.id && i.madeUp);
  ok(ww?.date === '2027-02-03' && ww.easier === "Thu's race-pace run", `checked Wed: made up Wed, a notch easier (${ww?.date})`);
  const rt = P.compensate(hp, { today: '2027-02-04', fallback: 'home', acts: a });
  const wt = P.itemsIn(rt.plan, '2027-02-04', '2027-02-09', 'home');
  ok(!wt.some((i) => i.id === qq.id && i.madeUp), 'checked Thu, long weekend: not made up on its own (Fri would make Thu–Sat three hard days)');
  const sat = wt.find((i) => i.role === 'L');
  ok(sat?.rp === 10 && sat.ref === 'tri:bike-long:auto:rp10' && sat.auto, `its race-power minutes go into Saturday's long ride (${sat?.ref})`);
  ok(rt.notes.some((n) => /so it goes into Sat's long ride instead: \+10 min at race power/.test(n)), 'and the note says so');
  // Only what the long session has room for: none → let go with the reason; 5 → "+5 min" (main.js roomOf resolves it).
  const r0 = P.compensate(hp, { today: '2027-02-04', fallback: 'home', acts: a, roomOf: () => 0 });
  ok(!P.itemsIn(r0.plan, '2027-02-06', '2027-02-06', 'home').find((i) => i.role === 'L')?.rp && r0.notes.some((n) => /wasn't made up: .*has no room for more race-power time/.test(n)), 'no room in the long ride: not folded, and the note says why');
  const r5 = P.compensate(hp, { today: '2027-02-04', fallback: 'home', acts: a, roomOf: (it, n) => Math.min(n, 7) });
  const s5 = P.itemsIn(r5.plan, '2027-02-06', '2027-02-06', 'home').find((i) => i.role === 'L');
  ok(s5?.rp === 5 && s5.ref === 'tri:bike-long:auto:rp5' && r5.notes.some((n) => /\+5 min at race power/.test(n)), `room for 7: folds 5 and says +5 (${s5?.ref})`);
  // "Change to" another workout on the folded long ride: the extra minutes go (a library workout can't take ':rp').
  const ch = P.changeItem(rt.plan, sat, { kind: 'bike', ref: 'b-end-90' });
  const sc = P.itemsIn(ch, '2027-02-06', '2027-02-06', 'home').find((i) => i.id === sat.id);
  ok(sc.ref === 'b-end-90' && !sc.rp && !ch.edits[sat.id].folded, `changed to a library ride: ref stays b-end-90 (${sc.ref})`);
  const old = { ...rt.plan, edits: { ...rt.plan.edits, [sat.id]: { ...rt.plan.edits[sat.id], ref: 'b-end-90' } } };
  ok(P.itemsIn(old, '2027-02-06', '2027-02-06', 'home').find((i) => i.id === sat.id).ref === 'b-end-90', 'an old edit with both a library ref and rp still resolves');
  // A short weekend (long ride 2 h, long run 75 min): Friday isn't a third hard day, so it's made up Friday, a notch easier.
  const minutesOf = (i) => ({ L: 120, runL: 75, brickR: 20 })[i.role] ?? null;
  const rs = P.compensate(hp, { today: '2027-02-04', fallback: 'home', acts: a, minutesOf });
  const ws = P.itemsIn(rs.plan, '2027-02-04', '2027-02-09', 'home').find((i) => i.id === qq.id && i.madeUp);
  ok(ws?.date === '2027-02-05' && ws.easier, `short weekend: made up Friday, a notch easier (${ws?.date})`);
  // Never next to the same sport: a missed Tue quality ride with a hard ride done Wednesday stays off Thu.
  {
    const bp = { ...P.defaultPlan(), raceType: 'bike', since: '2027-02-01' };
    const t2 = P.itemsOn(bp, '2027-02-02', 'home'), q3 = t2.find((i) => i.quality);
    const r3 = P.compensate(bp, { today: '2027-02-04', fallback: 'home', acts: { '2027-02-02': t2.filter((i) => i !== q3).map((i) => ({ kind: i.kind, name: 'x' })), '2027-02-03': [{ kind: 'bike', name: 'Hard group ride', int: true }] } });
    const w3 = P.itemsIn(r3.plan, '2027-02-04', '2027-02-09', 'home').find((i) => i.id === q3.id && i.madeUp);
    ok(!w3 || w3.date !== '2027-02-04', `not the day after a hard ride (${w3?.date || 'let go / folded'})`);
  }
  // It turns up late: the extra minutes come off Saturday again.
  const late = P.compensate(rt.plan, { today: '2027-02-05', fallback: 'home', acts: { '2027-02-02': tue.map((i) => ({ kind: i.kind, name: 'x' })) } });
  ok(!P.itemsIn(late.plan, '2027-02-06', '2027-02-06', 'home').find((i) => i.role === 'L')?.rp && late.notes.some((n) => /extra race-power minutes come off the long ride/.test(n)), 'folded session turns up late: extra minutes come off');
  // A done activity counts as hard when main.js marks it (the guard's classify): a hard extra ride on Friday blocks
  // a make-up on Saturday's neighbours too.
  const plan2 = { ...P.defaultPlan(), raceType: 'bike', since: '2027-02-01' };
  const tue2 = P.itemsOn(plan2, '2027-02-02', 'home'), q2 = tue2.find((i) => i.quality);
  const r2 = P.compensate(plan2, { today: '2027-02-03', fallback: 'home', acts: { '2027-02-02': tue2.filter((i) => i !== q2).map((i) => ({ kind: i.kind, name: 'x' })), '2027-02-03': [{ kind: 'run', name: 'Track session', int: true }] } });
  const w2 = P.itemsIn(r2.plan, '2027-02-03', '2027-02-09', 'home').find((i) => i.id === q2.id && i.madeUp);
  ok(!w2 || !['2027-02-03', '2027-02-04'].includes(w2.date), `a hard activity done today (marked int) keeps the make-up 48 h away (${w2?.date || 'let go'})`);
}
{
  const plan = { ...P.defaultPlan(), raceType: '703', since: '2027-01-13', hitches: [hitch] };
  const wed = P.itemsOn(plan, '2027-01-13', 'home');
  const q = wed.find((i) => i.role === 'runQ');
  const acts = { '2027-01-13': wed.filter((i) => i !== q).map((i) => ({ kind: i.kind, name: 'x' })) };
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
  let made = 0, easier = 0, folded = 0;
  for (const raceType of ['703', '10k', 'bike', 'duathlon', 'fit', 'fitrun', 'fittri', 'fitdu']) {
    const plan = { ...P.defaultPlan(), raceType, since: '2026-12-28', hitches: [{ id: 'h', start: '2027-01-06', end: '2027-01-19', shift: 'nights', swapAt: '2027-01-13' }] };
    for (let d = '2026-12-28'; d <= '2027-01-31'; d = P.addDays(d, 1)) {
      const today = P.addDays(d, 1);
      const acts = {};
      for (let x = P.addDays(today, -4); x < today; x = P.addDays(x, 1)) if (x !== d) acts[x] = P.itemsOn(plan, x, 'home').map((i) => ({ kind: i.kind, name: 'x' }));
      const r = P.compensate(plan, { today, fallback: 'home', acts });
      for (const n of r.notes) { if (/moved to/.test(n) && /(quality ride|race-pace run|run intervals) was missed/.test(n)) made++; if (/a notch easier/.test(n)) easier++; if (/goes into/.test(n)) folded++; }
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
        // A made-up hard session: never on a day with another hard session, never the day before / after one in the
        // same sport (48 h), next to one in the other sport only marked a notch easier, never a third hard day in a
        // row (a long ride / long run counts — minutes unknown here; a 60 + 20 brick doesn't). The missed day d counts
        // as nothing done.
        const HI = (i) => !isStr(i) && (['Q', 'runQ', 'runI'].includes(i.role) || i.quality);
        const on = (y, f, self) => y !== d && P.itemsOn(r.plan, y, 'home').some((i) => i.id !== self && f(i));
        const hardDay = (y, self) => y !== d && (on(y, HI, self) || on(y, (i) => i.role === 'L' || i.role === 'runL', self));
        for (const m of mu.filter(HI)) {
          if (on(x, HI, m.id)) bad.push(`${raceType} ${d}: made-up ${m.role || 'quality'} on ${x} on the same day as another hard session`);
          if ([-1, 1].some((k) => on(P.addDays(x, k), (i) => HI(i) && i.kind === m.kind, m.id))) bad.push(`${raceType} ${d}: made-up ${m.role || 'quality'} on ${x} within 48 h of a hard ${m.kind} session`);
          if ([-1, 1].some((k) => on(P.addDays(x, k), HI, m.id)) && !m.easier) bad.push(`${raceType} ${d}: made-up ${m.role || 'quality'} on ${x} next to a hard session, not marked easier`);
          if ([[-2, -1], [-1, 1], [1, 2]].some(([a, b]) => hardDay(P.addDays(x, a), m.id) && hardDay(P.addDays(x, b), m.id))) bad.push(`${raceType} ${d}: made-up ${m.role || 'quality'} makes 3 hard days in a row at ${x}`);
        }
        // Folded in: never more than 30 extra minutes.
        if (its.some((i) => (i.rp || 0) > 30)) bad.push(`${raceType} ${d}: more than 30 min folded into ${x}`);
      }
    }
  }
  if (bad.length) console.log(bad.slice(0, 10).join('\n'));
  ok(!bad.length, `make-ups keep the rules (${bad.length} problems)`);
  console.log(`  brute force: ${made} hard sessions made up, ${easier} of them a notch easier, ${folded} folded into a long session`);
}
// ---------------------------------------------------------------- run-race weeks: missed key runs (replanRun)
const INT = (i) => i.role === 'runI' || i.role === 'runQ';
const LEGS = (i) => isStr(i) && /lower|Legs/.test(i.focus || '');
const doneAll = (plan, from, to, skip = []) => { const a = {}; for (let x = from; x <= to; x = P.addDays(x, 1)) if (!skip.includes(x)) a[x] = P.itemsOn(plan, x, 'home').map((i) => ({ kind: i.kind, name: 'x', int: INT(i) })); return a; };
const names = (plan, d) => P.itemsOn(plan, d, 'home').map((i) => i.role || i.focus).join('+');
{
  ok(P.keyOrder('10k', 'specific').join() === 'runQ,runI,runL' && P.keyOrder('10k', 'base')[0] === 'runI' && P.keyOrder('marathon', 'build')[0] === 'runL' && P.keyOrder('703', 'build')[0] === 'L', 'which key session matters most follows the race and the phase');
  const hp = { ...P.defaultPlan(), raceType: '10k', since: '2027-01-25' };
  const go = (plan, missed, today, o = {}) => P.compensate(plan, { today, fallback: 'home', phase: 'specific', minutesOf: (i) => (i.role === 'runL' ? 75 : null), acts: doneAll(plan, '2027-01-25', P.addDays(today, -1), missed), ...o });
  // Tuesday (intervals + legs) missed at home: intervals today (Wed), race pace Thu → Fri with its leg day, the easy ride between them.
  const tue = go(hp, ['2027-02-02'], '2027-02-03');
  console.log('  notes:', tue.notes);
  const W = (p) => ['2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07'].map((d) => names(p, d));
  ok(W(tue.plan).join(' ').startsWith('runI'), `missed intervals go on the next day (${W(tue.plan).join(' | ')})`);
  ok(/^E\+/.test(names(tue.plan, '2027-02-04')) && /^runQ/.test(names(tue.plan, '2027-02-05')) && P.itemsOn(tue.plan, '2027-02-05', 'home').some(LEGS), 'the race-pace run shifts a day with its leg day; the ride goes between the two hard runs');
  ok(/moved to today\. Tomorrow's race-pace run moves to Fri so the hard runs keep 48 h/.test(tue.notes[0]), 'and the note says so');
  ok(P.itemsOn(tue.plan, '2027-02-05', 'home').find(LEGS).keyDay === true && P.itemsOn(tue.plan, '2027-02-04', 'home').find(isStr).keyDay === false, 'strength trimming follows the key day');
  ok(P.itemsIn(tue.plan, '2027-02-03', '2027-02-07', 'home').every((i) => i.auto), 'shifted sessions still adapt (not "you picked this")');
  // It turns up late, before anything else happened: the week goes back exactly as it was.
  const late = go(tue.plan, [], '2027-02-03', { acts: doneAll(hp, '2027-01-25', '2027-02-02') });
  ok(late.notes.some((n) => /turned up after all/.test(n)) && W(late.plan).join('|') === W(hp).join('|'), `late activity: the week is back as it was (${W(late.plan).join(' | ')})`);
  // The make-up is missed too: let go, and the race-pace run is back on its own day — the most important one next.
  const thu = go(tue.plan, ['2027-02-02', '2027-02-03'], '2027-02-04');
  ok(/^runQ/.test(names(thu.plan, '2027-02-04')) && thu.notes.some((n) => /race-pace run is back on today/.test(n)), `missed again: the race-pace run is back on today (${names(thu.plan, '2027-02-04')})`);
  // Changing or removing by hand.
  const mk = P.itemsOn(tue.plan, '2027-02-03', 'home').find((i) => i.madeUp);
  ok(W(P.removeItem(tue.plan, mk, { today: '2027-02-03' }))[2].startsWith('runE'), 'removing the make-up gives the week back');
  const sh = P.itemsOn(tue.plan, '2027-02-05', 'home').find((i) => i.role === 'runQ');
  ok(P.itemsOn(P.changeItem(tue.plan, sh, { kind: 'run', ref: 'r-easy-30' }), '2027-02-05', 'home').find((i) => i.id === sh.id).auto === false, 'a shifted run you change is yours');
  // Thursday missed: race pace the next day. Missed again: one more try, then let go.
  const fri = go(hp, ['2027-02-04'], '2027-02-05');
  ok(names(fri.plan, '2027-02-05').startsWith('runQ') && !fri.notes[0].includes('moves to'), `missed race pace goes on the next day, nothing else moves (${names(fri.plan, '2027-02-05')})`);
  const sat = go(fri.plan, ['2027-02-04', '2027-02-05'], '2027-02-06');
  ok(names(sat.plan, '2027-02-06').startsWith('runQ') && sat.notes.some((n) => /missed again — moved to today/.test(n)), 'the most important run gets one more try');
  const sun = go(sat.plan, ['2027-02-04', '2027-02-05', '2027-02-06'], '2027-02-07');
  ok(names(sun.plan, '2027-02-07').startsWith('runL') && sun.notes.some((n) => /missed too — let go/.test(n)), 'then it is let go');
  // Offshore: Sunday's long run missed after a week with Wednesday intervals → Monday, never squeezed between hard runs.
  const off = { ...hp, hitches: [{ id: 'h', start: '2027-01-27', end: '2027-02-16', shift: 'days' }] };
  const mon = go(off, ['2027-02-07'], '2027-02-08');
  ok(names(mon.plan, '2027-02-08').startsWith('runL'), `offshore: the long run goes on Monday (${names(mon.plan, '2027-02-08')})`);
  // Monday already done when it's looked at: Thursday sits between Wed intervals and Fri race pace → not there; a ride grows instead.
  const a2 = doneAll(off, '2027-01-25', '2027-02-08', ['2027-02-07']);
  const wk2 = P.compensate(off, { today: '2027-02-08', fallback: 'home', phase: 'specific', acts: a2, minutesOf: (i) => (i.role === 'runL' ? 75 : null) });
  const L = P.itemsIn(wk2.plan, '2027-02-09', '2027-02-14', 'home');
  const ext = L.find((i) => i.extend);
  console.log('  notes:', wk2.notes);
  ok(!L.some((i) => i.madeUp) && ext?.extend === 75 && ext.ref === 'gen:Endurance:auto:75' && ext.auto, `no good day: its endurance goes into the easy ride (${ext?.date} ${ext?.ref})`);
  const back = P.compensate(wk2.plan, { today: '2027-02-09', fallback: 'home', phase: 'specific', acts: doneAll(off, '2027-01-25', '2027-02-08') });
  ok(!P.itemsIn(back.plan, '2027-02-09', '2027-02-14', 'home').some((i) => i.extend) && back.notes.some((n) => /normal length/.test(n)), '… and back to normal when the long run turns up');
  // The make-up is missed too, but the app is opened after Thursday's training: nothing moves onto a day already trained.
  const sync = (plan, miss, today, now, o = {}) => P.compensate(plan, { today, fallback: 'home', phase: 'specific', minutesOf: (i) => (i.role === 'runL' ? 75 : null), acts: { ...doneAll(plan, '2027-01-25', P.addDays(today, -1), miss), ...now }, ...o });
  const thuDone = { '2027-02-04': P.itemsOn(tue.plan, '2027-02-04', 'home').map((i) => ({ kind: i.kind, name: 'x', int: INT(i) })) };
  const cardio = (p) => W(p).map((x) => x.split('+').filter((y) => !/Legs|Push|Pull|lower|push|pull/.test(y)).join('+')).join('|');      // (strength is dealt again after a miss)
  const eve = sync(tue.plan, ['2027-02-02', '2027-02-03'], '2027-02-04', thuDone);
  ok(cardio(eve.plan) === cardio(tue.plan) && !eve.notes.some((n) => /back on/.test(n)), `opened after training: the race-pace run stays on Friday (${W(eve.plan).join(' | ')})`);
  const eve2 = P.compensate(tue.plan, { today: '2027-02-04', fallback: 'home', phase: 'specific', acts: { ...doneAll(hp, '2027-01-25', '2027-02-02'), ...thuDone } });
  ok(names(eve2.plan, '2027-02-05').startsWith('runQ') && names(eve2.plan, '2027-02-04') === names(tue.plan, '2027-02-04'), 'Tuesday turns up after Thursday\'s training: Friday keeps the race-pace run');
  // The make-up was done, its activity arrives later on Thursday: the race-pace run goes back to Friday (48 h).
  const wedDone = doneAll(tue.plan, '2027-01-25', '2027-02-03', ['2027-02-02']);
  ok(!P.turnedUp(thu.plan, { today: '2027-02-04', fallback: 'home', acts: doneAll(tue.plan, '2027-01-25', '2027-02-03', ['2027-02-02', '2027-02-03']) }) && P.turnedUp(thu.plan, { today: '2027-02-04', fallback: 'home', acts: wedDone }), 'a session that turns up makes today\'s check run again');
  const re = P.compensate(thu.plan, { today: '2027-02-04', fallback: 'home', phase: 'specific', acts: wedDone });
  ok(cardio(re.plan) === cardio(tue.plan) && re.notes.some((n) => /turned up after all — the race-pace run is on tomorrow again/.test(n)) && !P.turnedUp(re.plan, { today: '2027-02-04', fallback: 'home', acts: wedDone }), `the make-up arrives late: back to 48 h (${re.notes})`);
  // What he does to a shifted session himself stays when the week goes back.
  const gone = P.removeItem(tue.plan, sh, { today: '2027-02-03' }), backT = { acts: doneAll(hp, '2027-01-25', '2027-02-02') };
  ok(!P.itemsIn(go(gone, [], '2027-02-03', backT).plan, '2027-02-03', '2027-02-07', 'home').some((i) => i.role === 'runQ'), 'a shifted run you removed stays removed');
  const pick = P.changeItem(tue.plan, sh, { kind: 'run', ref: 'r-easy-30' });
  ok(P.itemsOn(go(pick, [], '2027-02-03', backT).plan, '2027-02-04', 'home').find((i) => i.id === sh.id)?.ref === 'r-easy-30', 'a workout you picked stays picked');
  // Reset from today takes the make-up along with what it shifted.
  ok(W(P.resetFrom(tue.plan, '2027-02-03')).join('|') === W(hp).join('|'), 'reset from today: the week as planned');
  // Sunday's long run and Monday's intervals missed: Tuesday is for the intervals, not the long run's make-up.
  const m1 = go(hp, ['2027-01-31'], '2027-02-01'), t1 = go(m1.plan, ['2027-01-31', '2027-02-01'], '2027-02-02');
  ok(names(m1.plan, '2027-02-01').startsWith('runI') && names(t1.plan, '2027-02-02').startsWith('runI') && t1.notes.some((n) => /long run \(a make-up\) gives way/.test(n)), `the more important run goes first (${t1.notes})`);
  // Race week: nothing made up on the race or the 3 days before it.
  for (const [m, t] of [['2027-03-02', '2027-03-03'], ['2027-02-28', '2027-03-02']]) {
    const rw = P.compensate(hp, { today: t, fallback: 'home', phase: 'taper', raceDate: '2027-03-07', acts: doneAll(hp, '2027-02-20', P.addDays(t, -1), [m]), minutesOf: (i) => (i.role === 'runL' ? 75 : null) });
    ok(!P.itemsIn(rw.plan, '2027-03-04', '2027-03-08', 'home').some((i) => i.madeUp || i.rp), `race week, ${m} missed: nothing made up near the race`);
  }
  ok(names(P.moveItem(hp, P.itemsOn(hp, '2027-02-04', 'home').find((i) => i.role === 'runQ'), '2027-02-03'), '2027-02-03') === 'runQ+E', 'a key run moved onto a ride day comes first');
  // Close to the race nothing is reshuffled.
  ok(!go(hp, ['2027-02-02'], '2027-02-03', { raceDate: '2027-02-10' }).notes.some((n) => /moves to/.test(n)), 'nothing shifts in the last 10 days');
}
// ---------------------------------------------------------------- the schedule changes after the plan was adjusted (settle)
{
  const hp = { ...P.defaultPlan(), raceType: '10k', since: '2027-01-25' }, fallback = 'home';
  const day = (plan, d) => P.itemsOn(plan, d, fallback).map((i) => ({ kind: i.kind, name: 'x', int: INT(i) }));
  const o = (today, acts) => ({ today, fallback, phase: 'specific', acts, minutesOf: (i) => (i.role === 'runL' ? 75 : null) });
  // Live through the days up to `today` (missed ones left out), the check run every morning.
  const live = (plan, today, missed = []) => { let p = plan; const acts = {}; for (let d = '2027-01-25'; d < today; d = P.addDays(d, 1)) { p = P.compensate(p, o(d, acts)).plan; acts[d] = missed.includes(d) ? [] : day(p, d); } return { p: P.compensate(p, o(today, acts)).plan, acts }; };
  const wk = (p, from, n = 7) => Array.from({ length: n }, (_, k) => names(p, P.addDays(from, k)) || '-').join(' | ');
  const change = (p, today, acts) => { ok(P.placeChanged(p, { today, fallback }), '  the change is noticed'); const r = P.compensate(p, o(today, acts)); ok(!P.placeChanged(r.plan, { today, fallback }) && JSON.stringify(P.compensate(r.plan, o(today, acts)).plan.edits) === JSON.stringify(r.plan.edits), '  … and settled in one go'); return r; };

  // Sunday's long run was moved to Tuesday; then a hitch from Tuesday is entered: Tuesday is off, the long run goes today.
  let a = live(hp, '2027-02-01', ['2027-01-31']);
  ok(names(a.p, '2027-02-02').startsWith('runL'), 'before: the long run is made up on Tuesday');
  let r = change(P.addHitch(a.p, { start: '2027-02-02', end: '2027-02-15', shift: 'days' }), '2027-02-01', a.acts);
  ok(names(r.plan, '2027-02-02') === '' && names(r.plan, '2027-02-01').startsWith('runL') && names(r.plan, '2027-02-03').startsWith('runI') && /^New schedule: Sun's long run is now planned for today/.test(r.notes[0]) && P.isChange(r.notes[0]), `hitch entered: nothing on the Tuesday off (${wk(r.plan, '2027-02-01')}) ${r.notes}`);
  ok(!r.plan.comp.log.some((x) => /moved to tomorrow/.test(x.text)), 'the earlier note about Tuesday is gone');
  // … and deleted again: back to a home week, nothing doubled.
  r = change(P.removeHitch(r.plan, r.plan.hitches[0].id), '2027-02-01', a.acts);
  ok(wk(r.plan, '2027-02-01') === wk(a.p, '2027-02-01'), `deleted again: the week is as before (${wk(r.plan, '2027-02-01')})`);

  // Tuesday's intervals and legs done at home, the hitch from Wednesday entered on Wednesday: they aren't asked for again.
  a = live(hp, '2027-02-03');
  r = change(P.addHitch(a.p, { start: '2027-02-03', end: '2027-02-16', shift: 'days' }), '2027-02-03', a.acts);
  ok(names(r.plan, '2027-02-02') === 'runI+Legs' && !P.itemsIn(r.plan, '2027-02-03', '2027-02-08', fallback).some((i) => i.role === 'runI') && P.itemsOn(r.plan, '2027-02-04', fallback).some((i) => i.kind === 'gym') && !r.notes.length, `days that are over stay as they were (${wk(r.plan, '2027-02-01')})`);

  // On Tuesday morning, before training: Tuesday turns into a travel day, its leg day goes to Wednesday; Monday stays.
  a = live(hp, '2027-02-02');
  r = change(P.addHitch(a.p, { start: '2027-02-03', end: '2027-02-16', shift: 'days' }), '2027-02-02', a.acts);
  ok(wk(r.plan, '2027-02-01') === 'runE+Pull | - | runI+lowerA | runE+push | runQ+lowerB | E | runL', `today turned into a day off (${wk(r.plan, '2027-02-01')})`);

  // A make-up already done keeps its 48 h: Tuesday missed, intervals done Wednesday, then a hitch from Friday.
  a = live(hp, '2027-02-04', ['2027-02-02']);
  r = change(P.addHitch(a.p, { start: '2027-02-05', end: '2027-02-18', shift: 'nights' }), '2027-02-04', a.acts);
  ok(!names(r.plan, '2027-02-04').includes('runQ') && P.itemsOn(r.plan, '2027-02-05', fallback).some((i) => i.role === 'runQ') && P.itemsOn(r.plan, '2027-02-05', fallback).find(isStr)?.kind === 'gym' && P.itemsOn(r.plan, '2027-02-05', fallback).find(isStr)?.profile === 'nights' && P.itemsOn(r.plan, '2027-02-05', fallback).find(isStr)?.focus === 'lowerB', `moved sessions follow the place: gym, nights (${wk(r.plan, '2027-02-01')})`);

  // Your own move onto a day that is now off goes back to the week, with a word about it; what you added stays.
  a = live(hp, '2027-02-01');
  let m = P.moveItem(a.p, P.itemsOn(a.p, '2027-02-04', fallback).find((i) => i.role === 'runQ'), '2027-02-09');
  m = P.addItem(m, { date: '2027-02-09', kind: 'gym', focus: 'push' });
  r = change(P.addHitch(m, { start: '2027-02-05', end: '2027-02-18', shift: 'days' }), '2027-02-01', a.acts);
  ok(P.itemsOn(r.plan, '2027-02-09', fallback).every((i) => i.added) && names(r.plan, '2027-02-04').startsWith('runQ') && r.notes.some((n) => /is now a day off, so the race-pace run you moved there is on Thu/.test(n)) && r.notes.some((n) => /The gym push you added is still there/.test(n)), `your own moves (${r.notes})`);

  // A hitch weeks away changes nothing now.
  a = live(hp, '2027-02-03', ['2027-02-02']);
  const far = P.addHitch(a.p, { start: '2027-03-03', end: '2027-03-16', shift: 'days' });
  ok(!P.placeChanged(far, { today: '2027-02-03', fallback }) && wk(far, '2027-02-01') === wk(a.p, '2027-02-01'), 'a hitch weeks away: nothing moves now');
}
// ---------------------------------------------------------------- one cardio session a day (Korey, Dec 25: "dual runs and a workout")
{
  // His week: offshore, the race-pace run done on Monday, last Sunday's long run left on Friday by an older version.
  const o = (acts, today = '2026-12-25') => ({ today, fallback: 'hitch', phase: 'specific', acts, minutesOf: (i) => (i.role === 'runL' ? 70 : null) });
  let p = { ...P.defaultPlan(), raceType: '10k', since: '2026-12-17', locOverride: { '2026-12-22': 'home' }, hitches: [{ id: 'h', start: '2026-12-16', end: '2026-12-29', shift: 'days' }],
    edits: { '2026-12-24:runQ': { date: '2026-12-21' }, '2026-12-20:runL': { date: '2026-12-25', madeUp: '2026-12-20', before: null } } };
  const acts = { '2026-12-21': [{ kind: 'gym' }, { kind: 'run', int: true }], '2026-12-23': [{ kind: 'gym' }, { kind: 'run', int: true }] };
  p.comp = { done: Object.fromEntries(P.itemsIn(p, '2026-12-17', '2026-12-24', 'hitch').map((i) => [`${i.id}@${i.date}`, i.date])), log: [], ran: '2026-12-25' };
  const runs = (q, d) => P.itemsOn(q, d, 'hitch').filter((i) => !isStr(i)).map((i) => i.role).join('+');
  ok(runs(p, '2026-12-25') === 'runE+runL' || runs(p, '2026-12-25') === 'runL+runE', `before: two runs today (${runs(p, '2026-12-25')})`);
  ok(P.placeChanged(p, { today: '2026-12-25', fallback: 'hitch' }), 'it is noticed, also when today was already checked');
  const r = P.compensate(p, o(acts));
  ok(runs(r.plan, '2026-12-25') === 'runE' && runs(r.plan, '2026-12-27') === 'runL' && P.itemsOn(r.plan, '2026-12-25', 'hitch').filter(isStr).length === 1, `one run and the strength session; the long run stays on Sunday (${runs(r.plan, '2026-12-25')})`);
  ok(/^Plan fixed: /.test(r.notes[0]) && P.isChange(r.notes[0]) && !P.placeChanged(r.plan, { today: '2026-12-25', fallback: 'hitch' }), `and says so, once (${r.notes})`);
  // The plan in his screenshot: Monday's version put the long run on Friday, then an update made Friday the race-pace day.
  {
    const s = { ...p, locOverride: undefined, edits: { '2026-12-20:runL': { date: '2026-12-25', madeUp: '2026-12-20', before: null }, '2026-12-25:runE': { removed: true, replacedBy: '2026-12-20:runL' } } };
    ok(runs(s, '2026-12-25').split('+').sort().join() === 'runL,runQ' && runs(s, '2026-12-24') === '', `the screenshot: long run and race-pace run on Friday, Thursday empty (${runs(s, '2026-12-25')})`);
    const f = P.compensate(s, o(acts));
    ok(runs(f.plan, '2026-12-25') === 'runQ' && P.itemsOn(f.plan, '2026-12-25', 'hitch').filter(isStr).map((i) => i.focus).join() === 'push' && runs(f.plan, '2026-12-27') === 'runL', `fixed: the planned run, and Thursday's missed Push goes first (${runs(f.plan, '2026-12-25')})`);
  }
  // Monday had an easy run and the race-pace run planned; the hard run he did is the race-pace one, not the easy one.
  const mon = P.matchDay(P.itemsOn(p, '2026-12-21', 'hitch'), acts['2026-12-21']).planned.filter((x) => !isStr(x.item));
  ok(mon.find((x) => x.item.role === 'runQ').act && !mon.find((x) => x.item.role === 'runE').act && !P.matchDay(P.itemsOn(p, '2026-12-21', 'hitch'), [{ kind: 'run', int: false }]).planned.find((x) => x.item.role === 'runQ').act, 'the hard run done ticks off the hard run planned');
  // A key run moved by hand onto an easy day: the easy session takes another day, and comes back when the run does.
  const hp = { ...P.defaultPlan(), raceType: '10k', since: '2027-02-01' }, h = (q, t = '2027-02-01') => P.compensate(q, { ...o({}, t), fallback: 'home' }).plan;
  const q = P.itemsOn(hp, '2027-02-04', 'home').find((i) => i.role === 'runQ');
  const m = h(P.moveItem(h(hp), q, '2027-02-05')), wk = (x) => ['01', '02', '03', '04', '05', '06', '07'].map((d) => P.itemsOn(x, `2027-02-${d}`, 'home').filter((i) => !isStr(i)).map((i) => i.role).join('+')).join(' ');
  ok(wk(m) === 'runE runI E runE runQ E runL', `moved by hand: they swap (${wk(m)})`);
  const b = h(P.moveItem(m, P.itemsOn(m, '2027-02-05', 'home').find((i) => i.role === 'runQ'), '2027-02-04'));
  ok(wk(b) === wk(hp), `moved back: the week as it was (${wk(b)})`);
  // Two sessions Korey put on one day himself stay.
  const e = P.itemsOn(hp, '2027-02-05', 'home').find((i) => i.role === 'runE');
  ok(/runE/.test(wk(h(P.moveItem(h(hp), e, '2027-02-04'))).split(' ')[3]) && /runQ/.test(wk(h(P.moveItem(h(hp), e, '2027-02-04'))).split(' ')[3]), 'an easy run you put on a key day yourself stays');
  // The 70.3 week keeps its double days.
  const tri = { ...P.defaultPlan(), raceType: '703', since: '2027-02-01' };
  ok(P.itemsOn(h(tri), '2027-02-06', 'home').filter((i) => !isStr(i)).length === 2, '70.3 weeks keep two-session days');
}
// ---------------------------------------------------------------- review of build 59
{
  const fb = 'hitch', korey = () => ({ ...P.defaultPlan(), raceType: '10k', since: '2026-12-10', hitches: [{ id: 'h', start: '2026-12-16', end: '2026-12-29', shift: 'days' }] });
  const mk = (plan, d) => P.itemsOn(plan, d, fb).map((i) => ({ kind: i.kind, int: INT(i) })), o = (today, acts, x = {}) => ({ today, fallback: fb, phase: 'specific', acts, minutesOf: (i) => (i.role === 'runL' ? 70 : null), ...x });
  const live = (from, to, missed = [], plan = korey()) => { let p = plan; const acts = {}; for (let d = from; d < to; d = P.addDays(d, 1)) { p = P.compensate(p, o(d, acts)).plan; if (!missed.includes(d)) acts[d] = mk(p, d); } return { p: P.compensate(p, o(to, acts)).plan, acts }; };
  const wk = (p, from, n = 7) => Array.from({ length: n }, (_, k) => names(p, P.addDays(from, k)) || '-').join(' | ');
  // "Undo my changes from today on" the day after a made-up hard run: what's done and what was shifted for it stay.
  let a = live('2026-12-17', '2026-12-25', ['2026-12-23']);
  const at = (p) => Array.from({ length: 6 }, (_, k) => P.itemsOn(p, P.addDays('2026-12-23', k), fb).map((i) => i.id).join('+')).join(' | '), was = at(a.p);
  const reset = P.compensate(P.resetFrom(a.p, '2026-12-25', { acts: a.acts, fallback: fb }), o('2026-12-25', a.acts)).plan;
  ok(at(reset) === was && !P.itemsOn(reset, '2026-12-25', fb).some(INT), `reset keeps the 48 h after a hard run done (${at(reset)})`);
  // … and still undoes his own moves.
  const mv = P.moveItem(a.p, P.itemsOn(a.p, '2026-12-28', fb).find((i) => i.role === 'runE'), '2026-12-30');
  ok(P.itemsOn(P.resetFrom(mv, '2026-12-25', { acts: a.acts, fallback: fb }), '2026-12-28', fb).some((i) => i.role === 'runE'), 'reset undoes your own moves');
  // The long run done late in the week (the old screen asked for it): Sunday's is an easy one.
  let p = { ...korey(), edits: { '2026-12-20:runL': { date: '2026-12-25', madeUp: '2026-12-20', before: null } } };
  let r = P.compensate(p, o('2026-12-26', { '2026-12-23': [{ kind: 'run', int: true }], '2026-12-25': [{ kind: 'run', int: false }, { kind: 'run', int: true }, { kind: 'gym' }] }));
  ok(P.itemsOn(r.plan, '2026-12-27', fb).some((i) => i.role === 'runE') && r.notes.some((n) => /easy run instead: Fri's long run covers this week/.test(n)), `no two long runs in three days (${r.notes})`);
  // A hitch start corrected late: finished days keep their sessions, and it settles.
  a = live('2026-12-14', '2026-12-26');
  const days = (q) => Array.from({ length: 11 }, (_, k) => P.addDays('2026-12-15', k)).map((d) => P.matchDay(P.itemsOn(q, d, fb), a.acts[d] || []).planned.filter((x) => x.act).map((x) => x.item.id).sort().join()).join('|'), d0 = days(a.p);
  let q = a.p; for (const f of [(x) => P.removeHitch(x, x.hitches[0].id), (x) => P.addHitch(x, { start: '2026-12-17', end: '2026-12-30', shift: 'days' })]) q = P.compensate(P.prune(f(q), '2026-12-26'), o('2026-12-26', a.acts)).plan;
  ok(days(q) === d0 && !P.placeChanged(P.prune(q, '2026-12-28'), { today: '2026-12-28', fallback: fb }), 'hitch dates corrected late: the days that are over stay');
  // Another race type: the days before it keep their week.
  const t = P.compensate({ ...a.p, raceType: '703' }, o('2026-12-26', a.acts)).plan;
  ok(names(t, '2026-12-18') === names(a.p, '2026-12-18') && names(t, '2026-12-23') === names(a.p, '2026-12-23') && P.itemsOn(t, '2027-01-02', fb).some((i) => i.role === 'L'), 'a new race type changes the coming weeks, not the past');
  // A race that has passed limits nothing.
  const hp = { ...P.defaultPlan(), raceType: '10k', since: '2027-01-25' };
  ok(go59(hp).some((n) => /run intervals were missed — moved to today/.test(n)), 'after the race, missed key runs are made up again');
  function go59(plan) { return P.compensate(plan, { today: '2027-02-03', fallback: 'home', phase: 'base', raceDate: '2027-01-23', acts: doneAll(plan, '2027-01-25', '2027-02-02', ['2027-02-02']) }).notes; }
  // An easy spin on a race-pace day isn't the race-pace run; a hard ride may stand in.
  const day = P.itemsOn(korey(), '2026-12-25', fb);
  ok(!P.matchDay(day, [{ kind: 'bike', int: false }]).planned.find((x) => x.item.role === 'runQ').act && P.matchDay(day, [{ kind: 'bike', int: true }]).planned.find((x) => x.item.role === 'runQ').act, 'an easy ride doesn’t tick off a hard run');
}
// Brute force: random misses over months of run-race weeks (home + hitches, late activities), the app opened daily.
{
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const bad = [];
  let checked = 0;
  for (const [n, raceType] of ['10k', '10k', 'half', '5k'].entries()) {
    let p = P.normalize({ ...P.defaultPlan(), raceType, since: '2027-01-04' });
    if (n) for (let s = P.addDays('2027-01-06', n * 3), k = 0; k < 2; k++, s = P.addDays(s, 29)) p = P.addHitch(p, { start: s, end: P.addDays(s, 13), shift: 'nights', swapAt: k ? P.swapDayFor(p, s, P.addDays(s, 13)) : null });
    const long = raceType === 'half' ? 100 : 75, acts = {}, pend = [];
    for (let t = '2027-01-05'; t < '2027-03-10'; t = P.addDays(t, 1)) {
      const y = P.addDays(t, -1), all = P.itemsOn(p, y, 'home').map((i) => ({ kind: i.kind, name: 'x', int: INT(i), vol: i.role === 'runL' && long >= 90 }));
      const x = rnd();
      if (x > 0.22) acts[y] = all; else if (x < 0.06) pend.push([P.addDays(t, 1), y, all]); else if (x < 0.1) acts[y] = all.filter(() => rnd() < 0.5);
      for (const q of pend.splice(0)) if (q[0] <= t) acts[q[1]] = q[2]; else pend.push(q);
      const r = P.compensate(p, { today: t, fallback: 'home', acts, phase: ['base', 'build', 'specific'][n % 3], minutesOf: (i) => (i.role === 'runL' ? long : null) });
      p = r.plan;
      if (!r.notes.length) continue;
      const on = (k) => { const d = P.addDays(t, k), its = P.itemsOn(p, d, 'home'); return k < 0 ? P.matchDay(its, acts[d] || []).planned.filter((z) => z.act).map((z) => z.item) : its; };
      const O = Array.from({ length: 10 }, (_, i) => on(i - 1)), say = (m, k) => bad.push(`${raceType} ${t} +${k}: ${m} · ${r.notes.join(' / ')}`);
      for (let k = 0; k <= 7; k++) {
        const [a, b, c] = [O[k], O[k + 1], O[k + 2]], cardio = b.filter((i) => !isStr(i));
        checked++;
        if (cardio.length > 1) say('two cardio sessions', k);
        if (!cardio.length && !P.isNoGo(p, P.addDays(t, k), 'home')) say('a day without cardio', k);
        if (b.some(INT) && (a.some(INT) || c.some(INT))) say('hard runs back to back', k);
        if (b.some(LEGS) && c.some((i) => P.KEY_ROLES.includes(i.role))) say('heavy legs the day before a key run', k);
        if (b.some(LEGS) && c.some(LEGS)) say('leg days back to back', k);
        if (b.some((i) => i.role === 'runL') && a.some(INT) && c.some(INT)) say('long run squeezed between hard runs', k);
        if (b.length && P.isNoGo(p, P.addDays(t, k), 'home')) say('on a no-go day', k);
      }
    }
  }
  if (bad.length) console.log(bad.slice(0, 6).join('\n'));
  ok(!bad.length, `run weeks: random misses keep every rule and a day's cardio (${checked} days, ${bad.length} problems)`);
}
// ---------------------------------------------------------------- leg days across weeks, and the days after a race
{
  const LEGS = (i) => (i.kind === 'gym' || i.kind === 'tonal') && /lower|Legs/.test(i.focus || ''), STR = (i) => i.kind === 'gym' || i.kind === 'tonal', KEY = (i) => !STR(i) && (P.KEY_ROLES.includes(i.role) || i.quality);
  const span = (n) => (L) => L.some((d, i) => i >= 2 && P.dayNum(d) - P.dayNum(L[i - 2]) <= n), three = span(4);
  const mk = (o) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', raceType: '10k', ...o });
  const korey = mk({ hitches: [{ id: 'h', start: '2026-12-16', end: '2026-12-29', shift: 'nights', swapAt: '2026-12-23' }] });
  const legsOf = (p, a, b) => P.itemsIn(p, a, b, 'home').filter(LEGS).map((i) => i.date);
  ok(legsOf(korey, '2026-12-28', '2027-01-08').join() === '2026-12-28,2027-01-01,2027-01-05,2027-01-07', 'first week home: legs Mon, Fri, Tue, Thu (was Fri, Sun on the long run, Tue)');
  ok(legsOf(korey, '2026-12-21', '2026-12-27').join() === '2026-12-21,2026-12-25', 'weeks before the change stay as they were shown');
  let bad = 0, n = 0, str = 0;
  for (const raceType of ['5k', '10k', 'half', '703', 'duathlon']) for (let s = 0; s < 28; s++) for (const len of [6, 13, 14, 20]) {
    const st = P.addDays('2027-01-04', s), p = mk({ raceType, hitches: [{ id: 'h', start: st, end: P.addDays(st, len), shift: 'days' }] }); n++;
    if (three(legsOf(p, P.addDays(st, -7), P.addDays(st, len + 14)))) bad++;
    for (let w = P.mondayOf(st), k = 0; k < 4; k++, w = P.addDays(w, 7)) if (P.itemsIn(p, w, P.addDays(w, 6), 'home').filter(STR).length !== 4) str++;
  }
  ok(!bad && !str, `never three leg days in five, strength still 4× a week (${n} schedules, ${bad} + ${str} off)`);

  // After the race: easy days, then the normal week. Saturday race.
  const sat = '2027-02-06', D = (k) => P.addDays(sat, k), p = mk({ race: { date: sat, type: '10k' } });
  const day = (q, k) => P.itemsOn(q, D(k), 'home');
  ok([1, 2, 3].every((k) => !day(p, k).some(KEY) && day(p, k).some((i) => !STR(i))), '10K: 3 easy days after it, cardio every day');
  ok(!day(p, 1).some(LEGS) && !day(p, 2).some(LEGS) && day(p, 3).some(LEGS), 'no heavy legs the first 2 days');
  ok(day(p, 1)[0].ref === 'tri:run-easy:30' && day(p, 1)[0].id === `${D(1)}:runL`, 'the long run the day after becomes 30 min easy');
  ok(day(p, 5).some((i) => i.role === 'runQ' && /:base$/.test(i.ref)), 'then the race-pace run is back, as base training');
  ok(P.itemsIn(p, D(-7), D(0), 'home').every((i) => !i.rest && !/:base/.test(i.ref || '')), 'nothing changes before the race');
  for (const [type, k] of [['5k', 2], ['half', 7], ['marathon', 14], ['703', 7], ['bike', 4]]) {
    const q = mk({ raceType: type, race: { date: sat, type } }), its = (d) => P.itemsOn(q, D(d), 'home');
    ok(Array.from({ length: k }, (_, i) => i + 1).every((d) => !its(d).some(KEY)) && P.itemsIn(q, D(k + 1), D(k + 4), 'home').some(KEY) && [0, 7].every((w) => P.itemsIn(q, D(2 + w), D(8 + w), 'home').filter(STR).length === 4), `${type}: ${k} easy days, strength still 4× a week`);
  }
  ok(!P.itemsIn(mk({ raceType: 'marathon', race: { date: sat, type: 'marathon' } }), D(1), D(3), 'home').some((i) => i.kind === 'run'), 'marathon: the bike instead of running for 3 days');
  // A week with a day off after the race (hitch, travel Tuesday).
  const h = mk({ race: { date: sat, type: '10k' }, hitches: [{ id: 'h', start: '2027-02-10', end: '2027-02-23', shift: 'days' }] });
  ok(!P.itemsIn(h, D(1), D(3), 'home').some(KEY) && !P.itemsOn(h, D(3), 'home').length && !P.itemsIn(h, D(1), D(2), 'home').some(LEGS), 'race, then a hitch: easy days and the travel day stay clear');
  // Next race set: the days after the last one still hold.
  const nx = mk({ raceType: 'half', race: { date: '2027-05-01', type: 'half' }, raced: { date: sat, type: '10k' } });
  ok(!P.itemsIn(nx, D(1), D(3), 'home').some(KEY) && P.itemsOn(nx, D(5), 'home').some((i) => i.role === 'runQ' && !/:base/.test(i.ref)), 'the next race set at once: the easy days stay, then it trains for the new one');

  // The daily check after it.
  const run = (d, o = {}) => ({ kind: 'run', name: 'Run', ...o }), acts = {};
  for (let k = -12; k <= 0; k++) acts[D(k)] = P.itemsOn(p, D(k), 'home').filter((i) => !(k === -2 && i.role === 'runQ')).map((i) => ({ kind: i.kind, name: 'x', int: ['runI', 'runQ'].includes(i.role) }));
  acts[sat] = [run(sat, { name: 'River 10K', int: true })];
  const c = P.compensate(p, { today: D(1), fallback: 'home', acts, raceDate: sat, phase: 'base' });
  ok([1, 2, 3].every((k) => !P.itemsOn(c.plan, D(k), 'home').some(KEY)) && c.notes.some((t) => /the race was this week's hard session/.test(t)), `a race-pace run missed before it isn't made up after it (${c.notes[0]})`);
  ok(!c.plan.race.missed, 'the race was run');
  const c2 = P.compensate(p, { today: D(1), fallback: 'home', acts: { ...acts, [sat]: [] }, raceDate: sat, phase: 'base' });
  ok(c2.plan.race.missed && P.itemsIn(c2.plan, D(1), D(5), 'home').some(KEY), 'no race that day: nothing to recover from, the normal week stays');
  const legs = P.compensate(p, { today: D(1), fallback: 'home', acts: { ...acts, [D(-2)]: [run(D(-2))] }, raceDate: sat, phase: 'base' });
  ok(!P.itemsIn(legs.plan, D(1), D(2), 'home').some(LEGS), 'a missed leg day isn’t made up on tired legs');
}
// ---------------------------------------------------------------- review of build 60
{
  const S = (i) => i.kind === 'gym' || i.kind === 'tonal', L = (i) => S(i) && /lower|Legs/.test(i.focus || ''), K = (i) => !S(i) && (P.KEY_ROLES.includes(i.role) || i.quality);
  const mk = (o = {}) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', raceType: '10k', ...o }), on = (p, d) => P.itemsOn(p, d, 'home'), names = (p, d) => on(p, d).map((i) => i.role || i.focus).join('+');
  const doneOf = (p, from, to, skip = []) => { const a = {}; for (let d = from; d < to; d = P.addDays(d, 1)) if (!skip.includes(d)) a[d] = on(p, d).map((i) => ({ kind: i.kind, name: 'x', int: ['runI', 'runQ'].includes(i.role) })); return a; };
  const step = (p, d, acts, o = {}) => P.compensate(p, { today: d, fallback: 'home', acts, phase: 'build', ...o });
  // Legs made up on Sunday, Monday done, then a hitch from Wednesday is entered: never two strength sessions on a day.
  let p = mk(), acts = doneOf(p, '2026-12-28', '2027-01-07');
  let r = step(p, '2027-01-08', acts);
  ok(P.itemsIn(r.plan, '2027-01-08', '2027-01-15', 'home').filter(S).length >= 5 && r.notes.some((n) => /legs was missed/.test(n)), `a missed Thursday leg day (${r.notes})`);
  { const legs = P.itemsIn(r.plan, '2027-01-04', '2027-01-15', 'home').filter(L).map((i) => i.date); ok(!legs.some((d, i) => i >= 2 && P.dayNum(d) - P.dayNum(legs[i - 2]) <= 4), `… isn't made up into three leg days in five (${legs})`); }
  for (const hs of ['2027-01-12', '2027-01-13']) for (const day of ['2027-01-11', '2027-01-12']) {
    let q = mk({ legsFrom: '2026-12-28', edits: { '2027-01-07:S:lower2': { date: '2027-01-10', madeUp: '2027-01-07', before: null } } }); const a = doneOf(q, '2026-12-28', '2027-01-07'); for (const d of ['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11']) if (d < day || d === '2027-01-11') a[d] = on(q, d).map((i) => ({ kind: i.kind, name: 'x' }));
    q = step(q, day, a).plan; const h = step(P.addHitch(q, { start: hs, end: P.addDays(hs, 13), shift: 'days' }), day, a).plan;
    const bad = Array.from({ length: 12 }, (_, k) => P.addDays(day, k)).filter((d) => on(h, d).filter(S).length > 1 || (P.isNoGo(h, d, 'home') && on(h, d).length));
    ok(!bad.length, `a hitch from ${hs} entered on ${day}: one strength session a day (${bad})`);
  }
  // Tue, Wed and Thu missed: the race-pace run stays in the week.
  p = mk({ since: '2027-03-01' }); acts = doneOf(p, '2027-02-20', '2027-03-02');
  for (const d of ['2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05']) { r = step(p, d, acts); p = r.plan; }
  ok(P.itemsIn(p, '2027-03-05', '2027-03-07', 'home').some((i) => i.role === 'runQ'), `three days missed: the race-pace run is still ahead (${['2027-03-05', '2027-03-06', '2027-03-07'].map((d) => names(p, d)).join(' | ')})`);
  // A late hitch moved Tuesday's legs to Wednesday; "Undo my changes" on Wednesday keeps them there.
  p = mk({ since: '2027-02-01' }); acts = doneOf(p, '2027-02-01', '2027-02-16'); p = step(p, '2027-02-16', acts).plan;
  p = step(P.addHitch(p, { start: '2027-02-17', end: '2027-03-02', shift: 'days' }), '2027-02-16', acts).plan;
  const re = step(P.resetFrom(p, '2027-02-17', { acts, fallback: 'home' }), '2027-02-17', acts);
  ok(on(p, '2027-02-17').some(L) && on(re.plan, '2027-02-17').some(L) && !re.notes.some((n) => /missed/.test(n)), `reset after a late hitch: the leg day stays, nothing done is called missed (${re.notes})`);
  // The race: run or not is the app's word (raced); a changed answer runs the check again.
  p = mk({ race: { date: '2027-02-06', type: '10k' } }); acts = { ...doneOf(p, '2027-01-25', '2027-02-06'), '2027-02-06': [{ kind: 'bike', name: 'easy' }] };
  const no = step(p, '2027-02-07', acts, { raced: () => false, raceDate: '2027-02-06' });
  ok(no.plan.race.missed && on(no.plan, '2027-02-07').some(K), 'an easy ride on a race day that didn’t happen: no easy days');
  ok(P.raceWrong(no.plan, { today: '2027-02-07', ran: () => true }) && !P.raceWrong(no.plan, { today: '2027-02-07', ran: () => false }) && !P.raceWrong(no.plan, { today: '2027-02-12', ran: () => true }), 'the race turns up late: the check runs again');
  const yes = step(no.plan, '2027-02-07', acts, { raced: () => true, raceDate: '2027-02-06' });
  ok(!yes.plan.race.missed && [7, 8, 9].every((d) => !on(yes.plan, `2027-02-0${d}`).some(K)), 'and the easy days are there');
  // The leg rule starts on plan.legsFrom: a week already shown keeps its days.
  const wk = (o) => Array.from({ length: 7 }, (_, k) => names(mk({ hitches: [{ id: 'h', start: '2026-12-16', end: '2026-12-29', shift: 'days' }], ...o }), P.addDays('2026-12-28', k))).join('|');
  ok(wk({ legsFrom: '2027-01-04' }) !== wk({ legsFrom: '2026-12-28' }) && /pull/.test(wk({ legsFrom: '2027-01-04' }).split('|')[0]), 'updated in the middle of a week: that week stays as it was');
  // A tri long ride that moves stays the long ride.
  const tri = mk({ raceType: '703' }), lr = P.itemsOn(tri, '2027-01-09', 'home').find((i) => i.role === 'L');
  ok(P.itemsOn(P.moveItem(tri, lr, '2027-01-08'), '2027-01-08', 'home').some((i) => i.ref === lr.ref), 'a long ride moved to another day stays the long ride');
}
// ---------------------------------------------------------------- Fable on build 61
{
  const S = (i) => i.kind === 'gym' || i.kind === 'tonal', L = (i) => S(i) && /lower|Legs/.test(i.focus || '');
  const mk = (o = {}) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', legsFrom: '2026-12-28', raceType: '10k', ...o }), on = (p, d) => P.itemsOn(p, d, 'home');
  const wk = (p, d, n = 7) => Array.from({ length: n }, (_, k) => on(p, P.addDays(d, k)).map((i) => (i.role || i.focus) + (i.madeUp ? '*' : '')).join('+') || '-').join(' | ');
  const doneOf = (p, from, to, skip = []) => { const a = {}; for (let d = from; d < to; d = P.addDays(d, 1)) if (!skip.includes(d)) a[d] = on(p, d).map((i) => ({ kind: i.kind, name: 'x', int: ['runI', 'runQ'].includes(i.role) })); return a; };
  const step = (p, d, acts) => P.compensate(p, { today: d, fallback: 'home', acts, phase: 'specific' });
  // Offshore Thursday evening, everything done, the hitch gets a day longer: Friday keeps its race-pace run.
  const h = { id: 'h', start: '2027-01-13', end: '2027-01-26', shift: 'days' }; let p = mk({ hitches: [h] }), acts = {};
  for (let d = '2027-01-04'; d <= '2027-01-21'; d = P.addDays(d, 1)) { p = step(p, d, acts).plan; acts[d] = doneOf(p, d, P.addDays(d, 1))[d]; }
  const was = on(p, '2027-01-22').some((i) => i.role === 'runQ'); let r = step({ ...p, hitches: [{ ...h, end: '2027-01-27' }] }, '2027-01-21', acts);
  ok(was && on(r.plan, '2027-01-22').some((i) => i.role === 'runQ') && !P.itemsIn(r.plan, '2027-01-22', '2027-01-24', 'home').some((i) => i.rp), `hitch changed on Thursday evening: Friday's race-pace run stays (${wk(r.plan, '2027-01-21', 4)})`);
  // "Undo my changes": Forge's own make-up is placed again, not lost.
  p = mk(); acts = doneOf(p, '2026-12-28', '2027-01-12'); r = step(p, '2027-01-13', acts); const made = (q) => P.itemsIn(q, '2027-01-13', '2027-01-17', 'home').filter((i) => i.madeUp && i.role).map((i) => i.role).join();
  const un = P.resetFrom(r.plan, '2027-01-13', { acts, fallback: 'home' }), again = step(un, '2027-01-13', acts); ok(made(r.plan) === 'runI' && made(un) === '' && made(again.plan) === 'runI', `undo, then the missed intervals are placed again (${wk(again.plan, '2027-01-11')})`);
  // A leg day made up as upper body stays that when he moves it, until he picks something else.
  p = mk({ edits: { '2027-01-28:S:lower2': { date: '2027-01-31', madeUp: '2027-01-28', upper: 'upper2', before: null } } }); const u = on(p, '2027-01-31').find(S), mv = P.moveItem(p, u, '2027-01-30');
  ok(u.focus === 'Push' && on(mv, '2027-01-30').find(S).focus === 'Push' && on(P.changeItem(mv, on(mv, '2027-01-30').find(S), { focus: 'Legs' }), '2027-01-30').find(S).focus === 'Legs', 'upper body made up for legs: still upper body after he moves it');
  // A hard run done on a day that also held a long-run make-up is the hard run.
  p = mk({ edits: { '2027-01-10:runL': { date: '2027-01-14', madeUp: '2027-01-10', before: null } } }); const it = on(p, '2027-01-14'), m = (int) => P.matchDay(it, [{ kind: 'run', name: 'x', int }]).planned.find((x) => x.act)?.item.role;
  ok(m(true) === 'runQ' && m(undefined) === 'runQ' && m(false) === 'runL', 'two runs on a day: the hard one is the race-pace run, an unknown one the day\'s own');
  // Called missed because it had been taken for the long run: back in its place, and Sunday's long run is a long run again.
  const wrong = mk({ edits: { '2027-01-10:runL': { date: '2027-01-14', madeUp: '2027-01-10', before: null }, '2027-01-14:runQ': { date: '2027-01-17', madeUp: '2027-01-14', before: null }, '2027-01-17:runL': { short: true } }, comp: { done: { '2027-01-14:runQ@2027-01-14': '2027-01-15', '2027-01-10:runL@2027-01-10': '2027-01-11' }, log: [], ran: '2027-01-15' } });
  acts = doneOf(mk(), '2027-01-04', '2027-01-15', ['2027-01-10']); acts['2027-01-14'] = [{ kind: 'run', name: '10K run power 5×6', int: true }, { kind: 'tonal', name: 'Legs' }];
  const o = { today: '2027-01-15', fallback: 'home', acts }; r = step(wrong, '2027-01-15', acts);
  ok(P.turnedUp(wrong, o) && !P.turnedUp(r.plan, o) && !P.itemsIn(r.plan, '2027-01-15', '2027-01-17', 'home').some((i) => i.role === 'runQ') && on(r.plan, '2027-01-17').some((i) => i.role === 'runL'), `taken for the wrong run: put right (${wk(r.plan, '2027-01-14', 4)})`);
}
// ---------------------------------------------------------------- "Why do I have leg workouts back to back" (Dec 28 2026)
{
  const S = (i) => i.kind === 'gym' || i.kind === 'tonal', L = (i) => S(i) && /lower|Legs/.test(i.focus || ''), on = (p, d) => P.itemsOn(p, d, 'home');
  const mk = (o = {}) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', legsFrom: '2026-12-28', raceType: '10k', ...o });
  const doneOf = (p, d) => on(p, d).map((i) => ({ kind: i.kind, name: 'x', int: ['runI', 'runQ'].includes(i.role), ...(S(i) ? { legs: L(i) } : {}) }));
  const legs = { kind: 'gym', name: 'Lower body', legs: true }, step = (p, d, acts) => P.compensate(p, { today: d, fallback: 'home', acts, phase: 'specific' });
  // Tuesday is a leg day; he did legs on Monday (off the plan).
  let p = mk(), acts = {}; for (let d = '2027-01-11'; d < '2027-01-19'; d = P.addDays(d, 1)) { p = step(p, d, acts).plan; acts[d] = doneOf(p, d); }
  const T = '2027-01-19', M = '2027-01-18'; ok(on(p, T).some(L), 'a planned leg day'); acts[M] = [...acts[M], legs];
  const o = { today: T, fallback: 'home', acts }; let r = step(p, T, acts);
  ok(!on(r.plan, T).some(L) && on(r.plan, T).filter(S).length === 1 && r.notes.some((n) => /^Tue's leg day is upper body instead: you did legs on Mon\./.test(n)), `legs yesterday: upper body today (${on(r.plan, T).map((i) => i.focus || i.role)})`);
  ok(P.turnedUp(p, o) && !P.turnedUp(r.plan, o) && step(r.plan, T, acts).notes.length === 0, 'checked again when the leg session arrives, then never again');
  const eve = step(p, M, acts); ok(!on(eve.plan, T).some(L) && eve.notes.some((n) => /^Tue's leg day/.test(n)), 'legs today: tomorrow changes at once');
  // The session is deleted, or he wants the legs after all.
  const gone = step(r.plan, T, { ...acts, [M]: acts[M].filter((a) => a !== legs) }); ok(on(gone.plan, T).some(L), 'that session deleted: the leg day is back');
  const own = P.changeItem(r.plan, on(r.plan, T).find(S), { focus: 'Legs' }), kept = step(own, T, acts); ok(on(kept.plan, T).some(L) && !P.turnedUp(kept.plan, o), 'legs picked by hand stay legs');
  ok(!on(kept.plan, T).find(S).legsDid && !kept.plan.comp.log.some((x) => /leg day is upper body/.test(x.text)), '… and are no longer marked as swapped, nor in the notes');
  const later = step(r.plan, P.addDays(T, 9), {}); ok(!on(later.plan, T).some(L), 'nine days on, that day still reads upper body');
  // The upper body it became is missed, made up a day later, and only then the leg session is deleted: still not legs.
  const W = P.addDays(T, 1), late = step(r.plan, W, { ...acts, [T]: doneOf(r.plan, T).filter((a) => a.kind === 'run') }), made = P.itemsIn(late.plan, W, P.addDays(W, 5), 'home').find((i) => S(i) && i.madeUp);
  if (made) { const z = step(late.plan, W, { ...acts, [M]: acts[M].filter((a) => a !== legs), [T]: doneOf(r.plan, T).filter((a) => a.kind === 'run') }).plan; ok(!L(P.itemsIn(z, W, P.addDays(W, 5), 'home').find((i) => i.id === made.id)), 'made up as upper body, the leg session deleted afterwards: stays upper body'); } else ok(false, 'case not reached');
  ok(on(step(p, T, { ...acts, [M]: [...doneOf(p, M), { kind: 'gym', name: 'Push', legs: false }] }).plan, T).some(L), 'an extra upper-body session changes nothing');
  // Random weeks with leg sessions of his own: never legs planned the day after legs, four strength sessions stay, and it settles.
  let bad = [], loops = 0, lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let x = seed * 7919; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    let q = mk(rnd() < 0.5 ? { hitches: [{ id: 'h', start: '2027-01-13', end: '2027-01-26', shift: rnd() < 0.5 ? 'days' : 'nights' }] } : {}); const a = {};
    for (let d = '2027-01-04'; d < '2027-02-05'; d = P.addDays(d, 1)) {
      const before = on(q, d).filter(S).length, st = step(q, d, a); q = st.plan; if (P.turnedUp(q, { today: d, fallback: 'home', acts: a })) loops++;
      const y = P.addDays(d, -1); if ((a[y] || []).some((z) => z.legs) && on(q, d).some((i) => L(i) && i.auto)) bad.push(`${seed} ${d}`);
      if (on(q, d).filter(S).length < before && !st.notes.some((n) => /comes off: the week has its four/.test(n))) lost++;
      a[d] = rnd() < 0.12 ? [] : doneOf(q, d); if (rnd() < 0.15 && !a[d].some((z) => z.legs)) a[d] = [...a[d], legs];
    }
  }
  ok(!bad.length && !loops && !lost, `60 random months: legs never planned the day after legs (${bad.length}), no loops (${loops}), no strength lost (${lost}) ${bad.slice(0, 3)}`);
}
// ---------------------------------------------------------------- missed strength: "Yes make up on free days" (Dec 28 2026)
{
  const S = (i) => i.kind === 'gym' || i.kind === 'tonal', L = (i) => S(i) && /lower|Legs/.test(i.focus || ''), on = (p, d) => P.itemsOn(p, d, 'home');
  const mk = (o = {}) => P.normalize({ ...P.defaultPlan(), since: '2026-12-01', legsFrom: '2026-12-28', raceType: '10k', ...o });
  const doneOf = (p, d, str = true) => on(p, d).filter((i) => str || !S(i)).map((i) => ({ kind: i.kind, name: 'x', int: ['runI', 'runQ'].includes(i.role), ...(S(i) ? { legs: L(i) } : {}) }));
  const step = (p, d, acts, o = {}) => P.compensate(p, { today: d, fallback: 'home', acts, phase: 'specific', ...o }), add = P.addDays;
  const wk = (p, mon) => Array.from({ length: 7 }, (_, k) => on(p, add(mon, k)).filter(S).map((i) => i.focus + (i.madeUp ? '*' : '')).join('+') || '-').join(' ');
  // Runs a week from Monday `mon`; `miss` = days whose strength isn't done. → the plan, what was lifted per day, the notes.
  const run = (mon, miss, o = {}, extra = {}, n = 7) => { let p = mk(o); const acts = {}, notes = [], lifts = []; for (let d = add(mon, -8); d < mon; d = add(d, 1)) { p = step(p, d, acts).plan; acts[d] = doneOf(p, d); } for (let k = 0; k < n; k++) { const d = add(mon, k), r = step(p, d, acts, o.opt); p = r.plan; notes.push(...r.notes); acts[d] = [...doneOf(p, d, !miss.includes(d)), ...(extra[d] || [])]; lifts.push(acts[d].filter((a) => a.kind === 'gym' || a.kind === 'tonal').length); } return { p, acts, notes, lifts }; };
  const M = '2027-01-18', total = (r) => r.lifts.reduce((t, x) => t + x, 0);
  for (const [name, d] of [['Mon', M], ['Tue', add(M, 1)], ['Thu', add(M, 3)], ['Fri', add(M, 4)]]) { const r = run(M, [d]); ok(total(r) === 4 && Math.max(...r.lifts) === 1, `home, ${name}'s strength missed: still 4 that week (${wk(r.p, M)}) ${r.notes[0] || ''}`); }
  const H = { hitches: [{ id: 'h', start: '2027-01-13', end: '2027-01-26', shift: 'days' }] }; for (const d of [M, add(M, 2), add(M, 3), add(M, 4)]) { const r = run(M, [d], H); if (!on(mk(H), d).some(S)) continue; ok(total(r) === 4 && r.lifts[1] === 0, `offshore, ${d.slice(5)} missed: still 4, nothing on the Tuesday off (${wk(r.p, M)})`); }
  // The make-up is missed too: another free day while the week has one, then it's let go.
  const two = run(M, [add(M, 4), add(M, 5)]); ok(two.lifts[6] === 1 && two.notes.some((n) => /missed again — the plan adapts, freshest muscles first: Push today/.test(n)), `missed Friday and again Saturday: Sunday (${wk(two.p, M)})`);
  const all = run(M, [add(M, 4), add(M, 5), add(M, 6)], {}, {}, 9); ok(all.lifts.slice(7).every((x) => x <= 1), `missed all weekend: next week still one a day (${all.notes.slice(-2).join(' / ')})`);
  // Four already with a session of his own; a leg day becomes upper body when the next one is near; it turns up late after all.
  const own = run(M, [add(M, 4)], {}, { [add(M, 2)]: [{ kind: 'gym', name: 'own', legs: false }] }); ok(total(own) === 4 && !P.itemsIn(own.p, add(M, 5), add(M, 6), 'home').some(S), `four that week anyway: nothing added (${wk(own.p, M)})`);
  const leg = run(M, [add(M, 4)], {}, {}, 6), x = P.itemsIn(leg.p, add(M, 5), add(M, 6), 'home').find((i) => i.madeUp); if (on(mk(), add(M, 4)).some(L)) ok(x && !L(x), 'legs missed close to the next leg day: made up as upper body');
  const r1 = run(M, [add(M, 4)], {}, {}, 5), a2 = { ...r1.acts }, sat = step(r1.p, add(M, 5), a2), mv = P.itemsIn(sat.plan, add(M, 5), add(M, 6), 'home').find((i) => S(i) && i.madeUp); a2[add(M, 4)] = [...a2[add(M, 4)], { kind: 'tonal', name: 'late', legs: false }];
  ok(mv && P.turnedUp(sat.plan, { today: add(M, 5), fallback: 'home', acts: a2 }) && !P.itemsIn(step(sat.plan, add(M, 5), a2).plan, add(M, 5), add(M, 6), 'home').some((i) => S(i) && i.madeUp), 'Friday\'s session turns up late: the make-up comes off');
  ok(!P.itemsIn(step(r1.p, add(M, 5), r1.acts, { raceDate: add(M, 7) }).plan, add(M, 5), add(M, 6), 'home').some((i) => i.madeUp), 'two days before a race: nothing made up');
  // Fable: a make-up called missed syncs late; a session of his own after the make-up was placed. Never a fifth.
  { const t = run(M, [add(M, 4), add(M, 5)], {}, {}, 6), sun = step(t.p, add(M, 6), t.acts), a = { ...t.acts, [add(M, 5)]: [...t.acts[add(M, 5)], { kind: 'tonal', name: 'late', legs: false }] }, o = { today: add(M, 6), fallback: 'home', acts: a };
    ok(on(sun.plan, add(M, 6)).some(S) && P.turnedUp(sun.plan, o) && !on(step(sun.plan, add(M, 6), a).plan, add(M, 6)).some(S) && !P.turnedUp(step(sun.plan, add(M, 6), a).plan, o), 'Saturday\'s make-up syncs on Sunday: Sunday\'s comes off'); }
  { const t = run(M, [add(M, 1)], {}, {}, 2), W = add(M, 2), ride = { ...t.acts, [W]: [{ kind: 'bike', name: 'x', int: false }] }, wed = step(t.p, W, ride), x = P.itemsIn(wed.plan, W, add(M, 6), 'home').find((i) => S(i) && i.madeUp), a = { ...ride, [W]: [...ride[W], { kind: 'gym', name: 'own', legs: false }] }, after = step(wed.plan, W, a);
    ok(x && P.itemsIn(after.plan, add(M, 3), add(M, 6), 'home').filter(S).length === 2 && (x.date === W || after.notes.some((n) => /comes off: the week has its four/.test(n))), `his own session on Wednesday: the make-up comes off (${wk(after.plan, M)}) ${after.notes[0] || ''}`); }
  // A make-up comes off because he lifted on his own: what's left goes by what he trained.
  for (const [did, next] of [['pull', 'Push'], ['push', 'Pull']]) { const t = run(M, [add(M, 1)], {}, {}, 2), W = add(M, 2), ride = { ...t.acts, [W]: [{ kind: 'bike', name: 'x', int: false }] }, wed = step(t.p, W, ride), a = { ...ride, [W]: [...ride[W], { kind: 'gym', name: 'own', legs: false, groups: [did] }] }, after = step(wed.plan, W, a); ok(on(after.plan, add(M, 4)).find(S)?.focus === next && !P.turnedUp(after.plan, { today: W, fallback: 'home', acts: a }), `own ${did} on Wednesday: Friday is ${next} (${wk(after.plan, M)})`); }
  // "If I miss upper body the following day should have upper body and vice versa for any other muscle group."
  const first = (r, from) => { for (let x = from; x <= add(M, 6); x = add(x, 1)) { const y = on(r.p, x).find(S); if (y) return `${x.slice(8)} ${y.focus}`; } return '-'; }, F = (r) => wk(r.p, M);
  ok(first(run(M, [add(M, 2)], H), add(M, 3)) === '21 pull', `offshore, Pull missed Wednesday: Thursday is Pull, Push moves on (${F(run(M, [add(M, 2)], H))})`);
  ok(first(run(M, [M], H), add(M, 1)) === '20 lowerA' && run(M, [M], H).lifts[1] === 0, `offshore, legs missed Monday: Wednesday is legs, Tuesday stays off (${F(run(M, [M], H))})`);
  ok(first(run(M, [add(M, 3)]), add(M, 4)) === '22 Legs', `home, legs missed Thursday: Friday is legs, Push Saturday (${F(run(M, [add(M, 3)]))})`);
  ok(first(run(M, [add(M, 4)]), add(M, 5)) === '23 Push', 'home, Push missed Friday: Saturday is Push');
  // Upper body goes first also when the next day was a leg day: one leg day less that week, and it says so. Legs wait only for a hard run or another leg day.
  const pull = run(M, [M]); ok(first(pull, add(M, 1)) === '19 Pull' && total(pull) === 4 && P.itemsIn(pull.p, M, add(M, 6), 'home').filter(L).length === 1 && pull.notes.some((n) => /one leg day less this week/.test(n)), `home, Pull missed Monday: Tuesday is Pull (${F(pull)})`);
  const pushT = run(M, [add(M, 3)], H); ok(first(pushT, add(M, 4)) === '22 push' && total(pushT) === 4, `offshore, Push missed Thursday: Friday is Push (${F(pushT)})`);
  const legT = run(M, [add(M, 1)]); ok(!on(legT.p, add(M, 2)).some(L) && on(legT.p, add(M, 3)).some(L), `home, legs missed Tuesday: not the day before Thursday's race-pace run, but that Thursday (${F(legT)})`);
  // What he really trained counts, not what was planned: Push done on a Pull day → Pull is next.
  { const q = run(M, [], H, {}, 3), a = { ...q.acts, [add(M, 2)]: [{ kind: 'gym', name: 'x', legs: false, groups: ['push'] }], [add(M, 3)]: [] }, t = step(q.p, add(M, 4), a); ok(t.notes.some((n) => /Pull/.test(n)) || P.itemsIn(t.plan, add(M, 4), add(M, 6), 'home').some((i) => i.focus === 'pull'), `Push trained Wednesday, Thursday missed: Pull before another Push (${P.itemsIn(t.plan, add(M, 4), add(M, 6), 'home').filter(S).map((i) => i.date.slice(8) + ' ' + i.focus)})`); }
  // Hands off what he chose, and it goes back when the session turns up before anything was trained.
  { const q = run(M, [], H, {}, 2), own = P.changeItem(q.p, on(q.p, add(M, 3)).find(S), { focus: 'push' }), a = { ...q.acts, [add(M, 2)]: [] }, t = step(own, add(M, 3), a); ok(on(t.plan, add(M, 3)).find(S).focus === 'push', 'a day he picked himself keeps its focus'); }
  { const q = run(M, [], H, {}, 2), a = { ...q.acts, [add(M, 2)]: doneOf(q.p, add(M, 2), false) }, t = step(q.p, add(M, 3), a), late = { ...a, [add(M, 2)]: doneOf(q.p, add(M, 2)) }, o = { today: add(M, 3), fallback: 'home', acts: late }, b = step(t.plan, add(M, 3), late); ok(on(t.plan, add(M, 3)).find(S).focus === 'pull' && P.turnedUp(t.plan, o) && wk(b.plan, M) === wk(q.p, M) && !P.turnedUp(b.plan, o), `turned up late: the week is back as it was (${wk(b.plan, M)})`); }
  ok(P.dealtFor(run(M, [add(M, 2)], H, {}, 4).p, on(run(M, [add(M, 2)], H, {}, 4).p, add(M, 3)).find(S)) === add(M, 2), 'a changed day knows what it was changed for');
  // Two misses running (his Dec 28 plan): the half that waited longest goes first, and never the same one two days running.
  { const t = run(M, [M, add(M, 1)], {}, {}, 7), seq = Array.from({ length: 7 }, (_, k) => on(t.p, add(M, k)).find(S)?.focus || '-').slice(2); ok(!seq.some((x, i) => i && x !== '-' && x === seq[i - 1]), `home, Monday and Tuesday missed (${F(t)})`);
    const h = run(M, [add(M, 2), add(M, 3)], H, {}, 7); ok(['Pull', 'pull'].includes(on(h.p, add(M, 4)).find(S)?.focus), `offshore, Pull missed twice: Friday is Pull (${F(h)})`); }
  // The missed session syncs after another day was missed too: set by what was trained, no legs two days running.
  { const t = run(M, [M, add(M, 1)], {}, {}, 2), a = { ...t.acts, [M]: [{ kind: 'run', name: 'x', int: false }, { kind: 'tonal', name: 'late', legs: false, groups: ['pull'] }] }, w = step(t.p, add(M, 2), a), days = Array.from({ length: 5 }, (_, k) => on(w.plan, add(M, k + 2)).find(S)); ok(!days.some((x, i) => i && x && days[i - 1] && L(x) && L(days[i - 1])) && days[0]?.focus === 'Push' && w.notes.some((n) => /Mon's Tonal pull turned up after all/.test(n)) && !P.turnedUp(w.plan, { today: add(M, 2), fallback: 'home', acts: a }), `Monday's Pull syncs late, Tuesday missed: Wednesday is Push (${wk(w.plan, M)})`); }
  // Three misses running (Tue to Thu): the week keeps a leg day, and the note names today's session.
  { const t = run(M, [add(M, 1), add(M, 2), add(M, 3)], {}, {}, 4), w = step(t.p, add(M, 4), t.acts), days = [4, 5, 6].map((k) => on(w.plan, add(M, k)).find(S)); ok(days.some((x) => x && L(x)) && new Set(days.map((x) => x?.focus)).size === 3 && w.notes.some((n) => /freshest muscles first: \w+ today/.test(n)), `Tuesday to Thursday missed: legs, pull and push are all left (${wk(w.plan, M)})`); }
  // Another group than planned synced late: no "Pull turned up".
  { const t = run(M, [M], {}, {}, 1), T = add(M, 1), w = step(t.p, T, t.acts), a = { ...t.acts, [M]: [{ kind: 'run', name: 'x', int: false }, { kind: 'tonal', name: 'late', legs: true, groups: ['legs'] }] }, z = step(w.plan, T, a); ok(z.notes.some((n) => /^A strength session from Mon synced late/.test(n)) && !z.notes.some((n) => /pull turned up/i.test(n)) && z.notes.some((n) => /^You trained Legs on Mon instead of Pull/.test(n)) && on(z.plan, T).find(S).focus === 'Pull', `Legs synced late on a missed Pull day (${z.notes.join(' // ').slice(0, 200)})`); }
  // Something else trained than planned: what was planned is next, said once.
  { const q = run(M, [], H, {}, 2), W = add(M, 2), a = { ...q.acts, [W]: [{ kind: 'run', name: 'x', int: true }, { kind: 'gym', name: 'own', legs: false, groups: ['push'] }] }, o = { today: add(M, 3), fallback: 'home', acts: a }, t = step(q.p, add(M, 3), a);
    ok(P.turnedUp(q.p, o) && on(t.plan, add(M, 3)).find(S).focus === 'pull' && t.notes.some((n) => /^You trained Push on Wed instead of Pull — the plan adapts, freshest muscles first: Pull today/.test(n)) && !P.turnedUp(t.plan, o) && !step(t.plan, add(M, 3), a).notes.length, `Push trained on the Pull day: Pull is next (${wk(t.plan, M)})`); }
  { const q = run(M, [M], {}, {}, 1), T = add(M, 1), t = step(q.p, T, q.acts), a = { ...q.acts, [T]: [{ kind: 'run', name: 'x', int: true }, { kind: 'tonal', name: 'legs', legs: true, groups: ['legs'] }] }, w = step(t.plan, add(M, 2), a), days = Array.from({ length: 5 }, (_, k) => on(w.plan, add(M, k + 2)).find(S)); ok(days[0]?.focus === 'Pull' && !L(days[0]), `Pull missed, legs done on its new day: Pull the day after (${wk(w.plan, M)})`); }
  // Two weeks away from strength: the group that waited longest starts, also from what main.js knows of older sessions.
  { const q = run(M, Array.from({ length: 7 }, (_, k) => add(M, k)), {}, {}, 7), t = step(q.p, add(M, 7), q.acts); ok(on(t.plan, add(M, 7)).find(S)?.focus === 'Pull', `a whole week missed: Monday is Pull (${wk(t.plan, add(M, 7))})`);
    const fresh = mk({ since: M }), T = add(M, 1), next = (last) => on(P.compensate(fresh, { today: T, fallback: 'home', phase: 'specific', acts: { [M]: [{ kind: 'run', name: 'x', int: false }] }, last }).plan, T).find(S)?.focus; ok(next({ pull: '2027-01-11', push: '2027-01-12', legs: '2027-01-14' }) === 'Pull' && next({ pull: '2027-01-11', push: '2026-12-30', legs: '2027-01-14' }) === 'Push', 'older sessions count: Push untrained for three weeks goes before the missed Pull'); }
  // A strength session Forge can't place counts as the one planned.
  { const q = run(M, [], H, {}, 3), a = { ...q.acts, [add(M, 2)]: [{ kind: 'tonal', name: 'Tonal workout', legs: false, groups: [] }], [add(M, 3)]: [] }, t = step(q.p, add(M, 4), a); ok(on(t.plan, add(M, 4)).find(S).focus === 'push', 'an unnamed session on the Pull day is a pull session: the missed Push is next'); }
  // Random months: one strength a day, none on days off, never legs after legs, it settles, and a week with a free day left gets its four.
  let twice = 0, off = 0, legs = 0, loops = 0, short = [], weeks = 0;
  for (let seed = 1; seed <= 24; seed++) {
    let z = seed * 104729, gone = null; const rnd = () => ((z = (z * 1103515245 + 12345) % 2147483648) / 2147483648); let p = mk(rnd() < 0.5 ? H : {}); const acts = {}, lifted = {};
    for (let d = '2027-01-04'; d < '2027-02-15'; d = add(d, 1)) {
      const r = step(p, d, acts); p = r.plan; if (P.turnedUp(p, { today: d, fallback: 'home', acts })) loops++;
      if (r.notes.some((n) => /same muscles two days running/.test(n))) gone = P.mondayOf(d);
      const its = on(p, d).filter(S); if (its.length > 1) twice++; if (its.length && P.isNoGo(p, d, 'home')) off++;
      if (its.some((i) => L(i) && i.auto) && (acts[add(d, -1)] || []).some((a) => a.legs)) legs++;
      const does = rnd() > 0.2; acts[d] = doneOf(p, d, does); if (rnd() < 0.1) acts[d] = acts[d].filter((a) => a.kind !== 'run' && a.kind !== 'bike'); lifted[d] = its.length && does ? 1 : 0;
      if (P.mondayOf(d) === add(d, -6)) { weeks++; const w = Array.from({ length: 7 }, (_, k) => add(d, k - 6)), n = w.reduce((t, y) => t + (lifted[y] || 0), 0); // a missed day was followed by a day it could have gone to
        const lastMiss = w.filter((y) => !lifted[y] && on(p, y).length >= 0).length; if (n < 4 && lifted[d] === 0 && !its.length && !P.isNoGo(p, d, 'home') && gone !== P.mondayOf(d)) short.push(`${seed} ${d} ${n}`); }
    }
  }
  ok(!twice && !off && !legs && !loops, `24 random months: one strength a day (${twice}), none on days off (${off}), no legs after legs (${legs}), settles (${loops})`);
  ok(short.length === 0, `no week ends short with its Sunday still free (${short.length} of ${weeks}) ${short.slice(0, 5).join(' / ')}`);
}
// Every race weekday, race type and hitch ending: never strength on race day, never legs in the two days before, one session a day, four a week where the days allow it.
{ let bad = [], few = [], n = 0; for (const type of ['10k', '703', 'half', 'duathlon']) for (let rd = 0; rd < 7; rd++) for (let he = -1; he < 7; he++) { const mon = '2027-03-15', race = P.addDays(mon, rd), pl = P.normalize({ ...P.defaultPlan(), since: '2027-01-04', legsFrom: '2027-01-04', raceType: type, race: { date: race, type }, hitches: he < 0 ? [] : [{ id: 'h', start: '2027-02-24', end: P.addDays(mon, he), shift: 'nights' }] });
  const at = (k) => P.itemsOn(pl, P.addDays(race, k), 'home').filter((y) => y.kind === 'gym' || y.kind === 'tonal'); n++;
  const wk = Array.from({ length: 7 }, (_, i) => P.itemsOn(pl, P.addDays(mon, i), 'home').filter((y) => y.kind === 'gym' || y.kind === 'tonal'));
  if (at(0).length || at(-1).some((y) => P.legsItem(y)) || at(-2).some((y) => P.legsItem(y)) || wk.some((d) => d.length > 1)) bad.push(`${type} race day ${rd} hitch ends ${he}`); if (wk.flat().length < 4 && Array.from({ length: rd }, (_, i) => P.addDays(mon, i)).some((d, i) => !wk[i].length && !P.isNoGo(pl, d, 'home'))) few.push(`${type} ${rd}/${he}: ${wk.map((d) => d.length).join('')}`); }
  ok(!bad.length, `${n} race weeks: nothing on race day, no legs right before ${bad.slice(0, 5).join(' · ')}`); ok(!few.length, `four sessions, or every open day before the race used ${few.length} ${few.slice(0, 6).join(' · ')}`); }
// A run Forge had to cut short after a small part (part) ticks nothing off; the whole one after it does.
{ const it = [{ id: 'a', kind: 'run', role: 'runI' }], m = P.matchDay(it, [{ kind: 'run', part: true, name: 'cut' }]), n = P.matchDay(it, [{ kind: 'run', part: true }, { kind: 'run', name: 'again' }]);
  ok(!m.planned[0].act && m.extra.length === 1 && n.planned[0].act?.name === 'again', 'a small part of a run is not that run'); }
// From a race to just fitness in the middle of a week (and between races): no intervals the day after the ones just done.
{ let bad = [], eased = 0, n = 0; for (const [from, to] of [['10k', 'fit'], ['10k', 'fitrun'], ['fit', '10k'], ['10k', 'duathlon'], ['703', '10k'], ['half', 'fit']]) for (const off of [false, true]) for (let k = 0; k < 7; k++) {
    const mon = '2027-02-15', today = P.addDays(mon, k), y = P.addDays(today, -1); n++;
    const base = P.normalize({ ...P.defaultPlan(), since: '2027-01-04', legsFrom: '2027-01-04', raceType: from, hitches: off ? [{ id: 'h', start: '2027-02-10', end: '2027-02-24', shift: 'days' }] : [] }), acts = {};
    for (let d = P.addDays(today, -6); d < today; d = P.addDays(d, 1)) acts[d] = P.itemsOn(base, d, 'home').map((x) => ({ kind: x.kind, name: x.role || x.focus, int: ['runI', 'runQ', 'Q'].includes(x.role), legs: false }));
    const a = P.compensate(base, { today, fallback: 'home', acts, phase: 'build' }).plan, b = P.compensate({ ...a, raceType: to, comp: { ...a.comp, ran: null } }, { today, fallback: 'home', acts, phase: 'build' });
    const hard = (x) => x.kind === 'run' && ['runI', 'runQ'].includes(x.role), ran = (acts[y] || []).some((x) => x.kind === 'run' && x.int);
    if (ran && P.itemsOn(b.plan, today, 'home').some(hard)) bad.push(`${from}→${to} ${off ? 'offshore' : 'home'} day ${k}`); eased += Object.values(b.plan.edits).filter((e) => e.calm).length; }
  ok(!bad.length && eased > 0, `${n} mid-week switches: no hard run the day after one (${eased} made easy) ${bad.join(' · ')}`); }
// Race week after a hitch: strength four times, none on race day, no legs in the two days before.
{ for (const [race, hitches] of [['2027-03-21', [{ id: 'h', start: '2027-02-24', end: '2027-03-16', shift: 'nights' }]], ['2027-03-21', []], ['2027-03-20', []]]) { const pl = P.normalize({ ...P.defaultPlan(), since: '2027-01-04', legsFrom: '2027-01-04', raceType: '10k', race: { date: race, type: '10k' }, hitches }), mon = P.mondayOf(race);
  const wk = Array.from({ length: 7 }, (_, i) => P.itemsOn(pl, P.addDays(mon, i), 'home').filter((y) => y.kind === 'gym' || y.kind === 'tonal')), at = P.dayNum(race) - P.dayNum(mon); ok(wk.flat().length === 4 && !wk[at].length && ![at - 1, at - 2].some((k) => wk[k].some((y) => P.legsItem(y))) && wk.every((d) => d.length < 2), `race week ${race}: ${wk.map((d) => d.map((y) => y.focus).join('+') || '–').join(' ')}`); } }

// An extra to fill the strain target (Dec 30 2026): never made up, done only by its own kind started after it, and it leaves the day's own sessions alone.
{
  const it = { id: 'a1', date: '2027-01-06', kind: 'bike', ref: 'b-end-45', fill: true, at: 1000, added: true }, own = { id: '2027-01-06:E', date: '2027-01-06', kind: 'bike', role: 'E' }, m = (items, acts) => P.matchDay(items, acts).planned.map((x) => !!x.act).join();
  ok(m([it], [{ kind: 'bike', at: 500 }]) === 'false' && m([it], [{ kind: 'bike', at: 2000 }]) === 'true', 'an extra is done by a ride started after it was added, not by the morning’s'); ok(m([it], [{ kind: 'run', at: 2000 }]) === 'false', 'and not by a run'); ok(m([it, own], [{ kind: 'bike', at: 2000 }]) === 'false,true', 'the plan’s own ride comes first');
  const pl = P.normalize({ ...P.defaultPlan(), since: '2027-01-01', added: [{ ...it }, { id: 'a2', date: '2027-01-09', kind: 'tonal', focus: 'Core', fill: true, madeUp: '2027-01-06' }, { id: 'a3', date: '2027-01-09', kind: 'bike', ref: 'b-end-60', madeUp: '2027-01-05' }] }); ok(pl.added.map((a) => a.id).join() === 'a1,a3', 'one an older app made up goes; his own make-ups stay');
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
