// js/gaps.js (what's missing) and the rules a week of one's own is built by (js/mix.js, plan.js longestWait). Run: node tests/gaps.test.mjs
import * as G from '../js/gaps.js'; import * as M from '../js/mix.js'; import * as P from '../js/plan.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
const today = '2026-12-31', now = new Date(today + 'T18:00:00').getTime(), D = 864e5, a = (sport, d, min, km = 0, x = {}) => ({ sport, name: x.name || '', startedAt: now - d * D, summary: { secs: min * 60, distance: km * 1000, ...x } });
const mix = M.makeMix({ focus: 'both', cardio: ['run', 'bike', 'row'], days: 5, min: 45, long: 60, out: false, peloton: true }), race = { ...mix, race: { type: '10k', date: '2027-02-20' } }, by = (x, k) => x.parts.find((p) => p.k === k), lift = (d, groups = []) => ({ at: now - d * D, secs: 2400, groups });
// ---- every workout counts for what it builds, and a ride is not a run
let x = G.four({ mix: race, acts: [a('bike', 1, 60), a('row', 2, 30), a('run', 3, 30, 5)], lifts: [lift(1), lift(1.1), lift(5)] }, today, now);
ok(by(x, 'often').have === 0.25 && by(x, 'engine').have === 30 && by(x, 'strong').have === 0.5 && by(x, 'long').have === 5000, 'one run is one run; ride + row + run = 120 minutes; two lifts on one day are one day');
ok(G.four({ mix: race, acts: [], lifts: [] }, today, now).pct === 0 && G.four({ mix: race }, today, now).time === null, 'nothing at all: 0, and no made-up time');
x = G.four({ mix: race, acts: [a('run', 2, 60, 4.8, { name: 'Lunch Walk' }), a('run', 3, 60, 4)] , max: 180 }, today, now); ok(by(x, 'often').have === 0 && by(x, 'long').have === 0, 'a walk logged as a run is no run');
x = G.four({ mix: race, acts: [a('run', 1, 30, 5)], other: [{ sport: 'walk', startedAt: now - 2 * D, summary: { secs: 3600, distance: 4000, avgHr: 95 } }, { sport: 'walk', startedAt: now - 3 * D, summary: { secs: 3600, distance: 6000, avgHr: 125 } }, { sport: 'cardio', startedAt: now - 1 * D + 60e3, summary: { secs: 1740 } }], max: 180 }, today, now);
ok(by(x, 'engine').have === 22.5, 'a slow walk is no cardio, a brisk one is, the same half hour from two apps counts once');
// ---- the weakest comes first
x = G.four({ mix: race, acts: Array.from({ length: 12 }, (_, i) => a(i % 3 ? 'run' : 'bike', i * 2 + 1, 50, 8)), lifts: [lift(3, ['push']), lift(19, ['legs'])], score: { overall: 412, upper: 430, lower: 455, core: 310 } }, today, now);
ok(x.gap.k === 'strong' && x.str.behind.g === 'pull' && x.str.behind.days === null && x.str.low.k === 'core', 'strength is the gap, pull is furthest behind, core scores lowest');
ok(G.withOne({ mix: race, acts: [], lifts: [] }, today, { sport: 'run', min: 45 }, now) > 0, 'what one workout is worth');
// ---- weeks
const all = []; for (const type of [null, '5k', '10k', 'half', 'marathon']) for (const focus of ['both', 'cardio', 'strength']) for (const cardio of [['run', 'bike', 'row'], ['run', 'row'], ['run'], ['bike', 'row']]) for (const days of [3, 4, 5]) all.push({ focus, cardio, days, off: [], min: 30, long: 40, out: true, ...(type && cardio.includes('run') ? { race: { type } } : {}) });
const say = (l) => `${l.length}${l.length ? ' e.g. ' + JSON.stringify(l[0]) : ''}`, w = all.map((m) => [m, M.buildWeek(m)]), wrong = (f) => w.filter(([m, k]) => f(m, k)).map(([m]) => m), hard = (s) => ['runI', 'Q', 'rowQ', 'swimQ'].includes(s), legs = (d) => d.some((s) => s.startsWith('S:lower'));
ok(!wrong((m, k) => k.flat().filter(hard).length > 2).length, 'never more than two hard cardio days');
ok(!wrong((m, k) => m.days >= 4 && k.some((d) => d.some((s) => s.startsWith('row')) && (legs(d) || d.includes('S:upper')))).length, 'a row never sits with pull or legs: ' + say(wrong((m, k) => m.days >= 4 && k.some((d) => d.some((s) => s.startsWith('row')) && (legs(d) || d.includes('S:upper'))))));
ok(!wrong((m, k) => k.some((d, i) => legs(d) && k[(i + 1) % 7].some((s) => hard(s) || s === 'runL'))).length, 'legs never the day before a hard or a long one');
ok(!wrong((m, k) => m.race && !(k.flat().includes('runL') && (k.flat().filter((s) => !s.startsWith('S:')).length < 2 || k.flat().includes('runI')))).length, 'toward a race the long and the quick one are runs');
// ---- a better week starts on a Monday, a race turns the week from next Monday, and it goes back after
const old = { ...mix, v: undefined, week: [['Q'], ['S:lower'], [], ['runI', 'S:upper2'], [], ['runL'], ['rowE', 'S:upper']] }, nu = M.betterWeek(old, today); ok(M.weekFor(nu, '2027-01-03') === old.week && M.weekFor(nu, '2027-01-04') === nu.week && nu.week[6].includes('S:upper2') && M.betterWeek(nu, today) === nu, 'the better week from Monday, once');
const r = M.withRace(nu, { type: '10k', date: '2027-02-20', name: '' }, today); ok(r.race.from === '2027-01-04' && M.weekFor(r, '2027-01-02') === old.week && M.weekFor(r, '2027-01-13') === r.race.week && M.weekFor(r, '2027-02-22') === nu.week && r.race.week.flat().filter((s) => s.startsWith('run')).length === 3, 'three runs a week until the 10K, then the week as it was');
const gone = M.withRace(r, null, '2027-01-13'); ok(!gone.race && M.weekFor(gone, '2027-01-17') === r.race.week && M.weekFor(gone, '2027-01-18') === nu.week, 'race removed: this week stays, the next is the usual one');
ok(M.withRace(nu, { type: '10k', date: '2027-01-09' }, today).race.week === undefined, 'a race next week: too late to turn the week');
// ---- the long run grows from what was really run
ok(M.capped(60, 40) === 45 && M.capped(60, 58) === 60 && M.capped(90, 60) === 65 && M.capped(60, 0) === 30 && M.capped(60, null) === 60 && M.capped(30, 90) === 30, 'at most 10% or five minutes past the longest of the month');
// ---- push or pull that waited longest
const plan = { since: today, hitches: [], modes: { home: { tonal: true } }, edits: {}, added: [], tri: true, raceType: 'own', mix: { ...nu, was: undefined }, race: null }, thu = today, g = (p, d) => P.itemsOn(p, d, 'home').find((y) => y.kind === 'tonal')?.focus, day = (d, groups) => ({ [P.addDays(today, -d)]: [{ kind: 'tonal', name: 'x', at: now - d * D, groups }] });
ok(g(plan, thu) === 'Pull', 'Thursday is pull'); let c = P.compensate(structuredClone(plan), { today, fallback: 'home', acts: day(2, ['pull']), last: { push: '2026-12-05' } }); ok(g(c.plan, thu) === 'Push' && c.notes.some((n) => /instead of/.test(n)), 'push waited 26 days: it takes the day: ' + c.notes.filter((n) => /instead of/.test(n)).join());
const c2 = P.compensate(structuredClone(c.plan), { today, fallback: 'home', acts: day(2, ['pull']), last: { push: '2026-12-05' } }); ok(g(c2.plan, thu) === 'Push' && !c2.notes.some((n) => /instead of/.test(n)), 'and stays, without saying it twice');
c = P.compensate(structuredClone(plan), { today, fallback: 'home', acts: { ...day(2, ['pull']), ...day(5, ['push']) } }); ok(g(c.plan, thu) === 'Pull', 'both trained lately: nothing changes');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
