// How ready he'll be on race day (js/ahead.js): the plan played forward. Run: node tests/ahead.test.mjs
import * as AH from '../js/ahead.js';
import * as T from '../js/tri.js';
import * as P from '../js/plan.js';
import * as GD from '../js/guard.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const DAY = 864e5, at = (d, h = 12) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00`), today = '2026-12-29';
// n runs a week for w weeks, the longest `long` minutes.
const history = (n, w = 8, long = 42, sport = 'run') => Array.from({ length: w * n }, (_, i) => ({ sport, startedAt: at(today, 18) - (Math.floor(i / n) * 7 + 1 + (i % n) * (6 / n)) * DAY, summary: { secs: (i % n ? 32 : long) * 60, avgPower: 170, avgHr: 142 } }));
const look = ({ acts, type = '10k', end = '2027-03-14', now = today, hitches = [], skip = null, race = { dist: 10000, cp: 216, tau: 60, eff: 0.0117 }, fitFrom = null }) => {
  let plan = P.normalize({ ...P.defaultPlan(), since: '2026-12-01', raceType: type, race: T.isFit(type) ? null : { date: end, type }, hitches }); if (skip) for (const d of skip) plan = P.skipDay(plan, d, { today: now });
  const items = P.itemsIn(plan, now, T.isFit(type) ? end : P.addDays(end, -1), 'home');
  return AH.lookAhead({ acts, items, type, end, today: now, race, fit: { ctl: 40, atl: 42 }, minutesOf: (i) => ({ runE: 40, runI: 50, runQ: 55, runL: 50, E: 60, L: 90, Q: 60, brickB: 60, brickR: 20 }[i.role] || 45), loadOf: (i) => (i.kind === 'gym' || i.kind === 'tonal' ? 45 : 50) * (P.dayNum(end) - P.dayNum(i.date) < 7 && !T.isFit(type) ? 0.5 : 1),
    opts: (d) => ({ ftp: 190, cp: 216, raceDate: T.isFit(type) ? null : end, raceType: type, toGo: T.isFit(type) ? Math.max(0.1, T.blockAt(fitFrom, d).toGo) : null }), cap: (s, t) => GD.longRunCap(s, t)?.min }); };
{
  const v = look({ acts: history(3) }), n = T.analyze(history(3), { cp: 216, raceDate: '2027-03-14', raceType: '10k', now: at(today, 23) });
  ok(v.plan.overall >= 95 && v.own.overall < v.plan.overall - 15 && !v.same, `three runs a week: ${v.plan.overall}% with the plan, ${v.own.overall}% at that rate`);
  ok(v.gap?.k === 'often' && v.gap.goal === 5 && Math.abs(v.gap.v - 3) < 0.6, `what's missing most: runs a week (${v.gap.v} of ${v.gap.goal})`);
  const s = v.steps[0]; ok(s.was === 42 && s.top === 75 && s.by > '2027-01-08' && s.by < '2027-02-15', `the long run: ${s.was} to ${s.top} min by ${s.by}`); ok(v.peak === '2027-03-07' && Math.abs(v.weeks - 68 / 7) < 0.01, 'judged where the taper starts');
  ok(v.time.fast < v.time.mid && v.time.mid < v.time.slow && v.time.slow < v.time.now, 'a finish time with a range, quicker than today'); ok(v.time.mid / v.time.now > 0.955 && v.time.mid / v.time.now < 0.98, `about ${(100 * (1 - v.time.mid / v.time.now)).toFixed(1)}% quicker in ten weeks: what runners like him got in the trials`);
  ok(v.fitness.then > 40 && v.fitness.fresh > v.line[30].tsb, `fitness ${Math.round(v.fitness.now)} → ${Math.round(v.fitness.then)}, fresher on the day (${v.fitness.fresh.toFixed(0)}) than in the middle of it (${v.line[30].tsb.toFixed(0)})`); ok(v.line.length === v.days + 1 && v.line.at(-1).date === '2027-03-14', 'a value a day, up to race day'); ok(n.ready.overall > 0, 'today’s number is there');
}
{
  const v = look({ acts: history(5, 8, 60) }); ok(v.same && v.own.overall >= v.plan.overall - 3 && !v.gap, `training as planned: one number says it (${v.plan.overall}% and ${v.own.overall}%)`);
  const lateOn = look({ acts: history(3), now: '2026-12-29', end: '2027-01-14' }); ok(!lateOn.same && lateOn.own.overall <= lateOn.plan.overall, `three of five runs, 16 days to go: never “the way the plan asks” (${lateOn.plan.overall}% and ${lateOn.own.overall}%${lateOn.late ? ', too late to change much' : ''})`);
  const some = look({ acts: [...history(5, 8, 60)].filter((_, i) => i % 7 !== 3) }); ok(!some.late && (some.same || !!some.gap), `${Math.round(some.share.run * 100)}% of the runs, 11 weeks to go: never “too close to race day” (${some.same ? 'as planned' : `${some.own.overall}%, and what would help`})`);
  const few = look({ acts: history(3, 1) }); ok(few.own === null && few.share === null, 'one week of history: no second number'); const none = look({ acts: [] }); ok(none.own === null && none.plan.overall > 80, 'no history: only the plan');
  const half = look({ acts: history(2) }), three = look({ acts: history(3) }), five = look({ acts: history(5) }); ok([1, 2, 3, 4, 5].map((n) => look({ acts: history(n) }).own.overall).every((x, i, l) => !i || x >= l[i - 1]) && half.own.overall < five.own.overall, `more runs a week, readier: ${half.own.overall}, ${three.own.overall}, ${five.own.overall}%`);
}
{
  const a = look({ acts: history(3) }), b = look({ acts: history(3), skip: ['2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13', '2027-02-14', '2027-02-15', '2027-02-16', '2027-02-17', '2027-02-18', '2027-02-19', '2027-02-20', '2027-02-21', '2027-02-22', '2027-02-23'] }); ok(b.plan.overall < a.plan.overall && b.fitness.then < a.fitness.then, `two weeks skipped: ${a.plan.overall}% becomes ${b.plan.overall}%, fitness ${Math.round(a.fitness.then)} becomes ${Math.round(b.fitness.then)}`);
  const h = look({ acts: history(3), hitches: [{ id: 'h', start: '2027-01-06', end: '2027-01-20', shift: 'days' }] }); ok(h.plan.overall > 80, `a hitch in between: ${h.plan.overall}%`);
}
{
  const w = look({ acts: history(5, 10, 70), now: '2027-03-10', end: '2027-03-14' }); ok(w.resting && w.weeks === 0 && Math.abs(w.time.mid - w.time.now) < 1, 'race week: the training is in, no more speed promised');
  ok(look({ acts: history(3), now: '2027-03-14' }) === null && look({ acts: history(3), now: '2027-03-20' }) === null, 'on race day and after: nothing to look ahead to');
}
{
  const v = look({ acts: [...history(3), ...history(2, 8, 80, 'bike')], type: '703', end: '2027-05-16', race: { cp: 216 } }); ok(v.legs.join() === 'swim,bike,run' && ['swim', 'bike', 'run'].every((k) => v.plan[k] > 70) && v.own.swim === 0 && !v.time && v.cp.mid > 216, `70.3: every leg (${v.legs.map((k) => `${k} ${v.plan[k]}%`).join(', ')}), no finish time`);
  const f = look({ acts: history(3), type: 'fitrun', end: '2027-03-07', fitFrom: '2026-12-14', race: { cp: 216 } }); ok(f.plan.overall > 85 && !f.time && f.cp.high > f.cp.mid, `a fitness block: ${f.plan.overall}% at its end, CP 216 → ${f.cp.low} to ${f.cp.high} W`);
}
{
  const g = (w, d) => AH.gainOf(w, d); ok(g(0).mid === 0 && g(4).mid < g(11).mid && g(11).mid > 0.03 && g(11).mid < 0.04 && g(30).mid < 0.065 && g(11, 0.4).mid === 0 && g(11, 0.7).mid < g(11).mid, 'gains: none without time, about 3.5% in 11 weeks, less when runs are left out');
  const v = look({ acts: history(3), race: { dist: 10000, cp: 216, tau: 60, eff: 0.0117, goal: 3700 } }); ok(v.goal.then.ratio < v.goal.now.ratio && v.goal.best.ratio < v.goal.then.ratio, 'his goal gets easier as he gets stronger');
}
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
