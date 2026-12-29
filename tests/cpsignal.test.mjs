// When hard runs move CP: watts, heart rate and effort together (js/cpsignal.js).
import { runSignal, withSignal, ownUsual, summedUp, carryStep, changesOf, RULE } from '../js/cpsignal.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const DAY = 864e5, now = Date.parse('2026-12-28T20:00:00Z'), cp = 216;
const reps = (p, hr, n = 5, secs = 360) => Array.from({ length: n }, () => ({ secs, p, hr }));
const run = (d, p, hr, n, secs) => ({ at: now - d * DAY, reps: reps(p, hr, n, secs) });
const fb = (d, rpe, o = {}) => ({ sport: 'run', at: now - d * DAY, rpe, feel: rpe <= 6 ? 'good' : 'hard', how: 'ok', name: '10K run power 5×6', ...o });
const old = [34, 41, 48, 55, 62].map((d, i) => run(d, 212, 154 + (i % 3) - 1));   // his usual: 154 at 212 W
const S = (l, o = {}) => runSignal({ runs: [...old, ...l.map((x) => run(x[0], x[1], x[2], x[4], x[5]))], fb: l.map((x) => fb(x[0], x[3], x[6] || {})), cp, now, ...o });
const u = ownUsual(old, { cp }); ok(Math.round(u.at(212)) === 154 && u.at(230) > 159 && u.at(230) < 163, 'his own usual heart rate, and a bit more at more watts'); ok(ownUsual(old.slice(0, 3), { cp }) === null, 'three runs are too few to know it');

const easy3 = [[3, 214, 152, 6], [10, 214, 151, 6], [17, 214, 153, 6]]; let r = S(easy3);
ok(r.dir === 'up' && r.pct === 0.02 && r.n === 3, 'three runs on target, a point easier, heart rate not above usual → up 2%: ' + r.why);
{ const x = withSignal({ ready: false, cp, from: cp }, r, cp); ok(x.cp === 220 && x.change === 4 && x.method === 'runs' && x.ready, '216 → 220 W'); ok(withSignal({ ready: true, method: 'test', cp: 230 }, r, cp).cp === 230, 'a test always comes first'); }
ok(S(easy3.slice(0, 2)).dir === null && S(easy3.slice(0, 2), { trend: { real: true, pct: 0.05 } }).dir === null, 'two runs aren’t enough, whatever the easy runs say');
ok(S(easy3, { trend: { real: true, pct: -0.05 } }).dir === null, 'the easy runs say the opposite: hold');
ok(S([[3, 214, 160, 6], [10, 214, 159, 6], [17, 214, 158, 6]]).dir === null, 'felt easier but heart rate 5 above usual: hold');
ok(S([[3, 214, 153, 7], [10, 214, 152, 7], [17, 214, 154, 7]]).dir === null, 'felt as it should (7): CP is right');
ok(S([[3, 214, 153, 9], [10, 214, 152, 5], [17, 214, 154, 4]]).dir === null, 'the last one was a 9: hold');
ok(S([[3, 214, null, 6], [10, 214, null, 5], [17, 214, null, 5]]).dir === null, 'no heart rate: effort alone never moves it');
ok(S([[3, 214, 131, 6], [10, 214, 152, 6], [17, 214, 153, 6]]).dir === 'up' && S([[3, 214, 131, 6], [10, 214, 131, 6], [17, 214, 153, 6]]).dir === null, 'a heart rate 23 beats under is a misread, not proof');
ok(S([[2, 223, 156, 7], [9, 223, 156, 7], [16, 223, 156, 7]]).dir === 'up', 'a 7 at 103% of CP counts like a 6 at 99%');
r = S([[3, 214, 149, 9], [8, 214, 148, 8]]); ok(r.dir === 'tired' && /tiredness, not fitness/.test(r.why), 'low heart rate, high effort: ' + r.why);
r = S([[2, 214, 145, 7], [6, 214, 145, 7], [11, 214, 146, 7], [16, 214, 146, 7], [21, 214, 145, 7]]); ok(r.dir === 'test' && /A test settles it/.test(r.why), 'heart rate 8 under for five runs over three weeks, effort normal → a test, not a raise: ' + r.why); ok(S([[2, 214, 145, 7], [4, 214, 145, 7], [6, 214, 146, 7], [8, 214, 146, 7], [10, 214, 145, 7]]).dir === null, 'the same in ten days could be the watch or the room');
const fail = { feel: 'fail', how: 'struggle' }; r = S([[3, 205, 160, 10, 5, 360, fail], [9, 206, 161, 9, 5, 360, { how: 'struggle' }]]); ok(r.dir === 'down' && r.pct === -0.02, 'two failed in 14 days → down 2%: ' + r.why);
ok(withSignal({ ready: false }, r, cp).cp === 212, '216 → 212 W'); ok(S([[3, 205, 160, 10, 5, 360, fail], [20, 206, 161, 10, 5, 360, fail]]).dir === null, 'one failed run, or two far apart, never lowers it');
ok(S([...easy3, [6, 205, 158, 9, 5, 360, fail]]).dir === null, 'three easy and one failed: hold');
r = S(easy3, { lastUp: now - 20 * DAY }); ok(r.dir === null && r.wait === now - 20 * DAY + RULE.gap * DAY, 'at most one raise in 28 days'); ok(S(easy3, { lastUp: now - 29 * DAY }).dir === 'up', 'then again');
r = S(easy3, { lastUp: now - 30 * DAY, raised: now - 30 * DAY }); ok(r.dir === 'test' && /4 weeks ago/.test(r.why), 'a second raise on runs alone within 6 weeks: proof first. ' + r.why); ok(S(easy3, { lastUp: now - 43 * DAY, raised: now - 43 * DAY, summed: 0.02 }).dir === 'up', 'after 6 weeks it may go up again');
r = S(easy3, { summed: 0.04 }); ok(r.dir === 'test' && /4%/.test(r.why), 'two raises without a test: now prove it. ' + r.why);
ok(S(easy3, { hold: true }).dir === null, 'taper, race week: nothing moves'); ok(S(easy3, { since: now - 12 * DAY }).n === 2, 'runs from before the last change don’t count again');
ok(S([[3, 214, 152, 6, 7, 180], [10, 214, 151, 6, 7, 180], [17, 214, 153, 6, 7, 180]]).n === 0 && S([[3, 190, 142, 5, 1, 1800]]).n === 0, '3-minute repeats and a long run at 88% say nothing about CP');
const word = (feel, hr = 152) => S(easy3.map((x) => [x[0], x[1], hr, null, 5, 360, { rpe: null, feel }]));
ok(word('good').dir === null && word('good').effort === 0 && word('good').rpe === null && S([[3, 214, 152, 6]]).rpe === 6, 'old answers in words: Good means as it should be, so nothing moves'); ok(word('easy').dir === null, 'Too easy three times still isn’t a number: no raise without two real ones');
ok(S([[3, 214, 152, 6], [10, 214, 152, 5], [17, 214, 152, null, 5, 360, { rpe: null, feel: 'easy' }]]).dir === 'up', 'two numbers and one Too easy agree');
ok(S(easy3, { proven: now - 2 * DAY }).n === 0 && S(easy3, { proven: now - 12 * DAY }).n === 2, 'a test settles what came before it, even one that changed nothing');
ok(S([[3, 231, 158, 7, 5, 240], [10, 231, 158, 7, 5, 240], [17, 231, 158, 7, 5, 240]]).n === 0, 'VO2 5×4 at 107% isn’t threshold work'); ok(S([[3, 214, 152, 6, 3, 303]]).n === 1, '3×5 counts, even with a rep a few seconds short');
{ const mixed = [...[30, 33, 36, 39, 42, 45].map((d) => run(d, 190, 130, 1, 2400)), ...old]; ok(Math.round(ownUsual(mixed, { cp }).at(212)) === 154, 'his usual at threshold comes from threshold work, not from steady runs'); ok(ownUsual(mixed.slice(0, 6), { cp }) != null, 'with none of that, from the steady runs'); }
ok(S(easy3.map((x) => [...x.slice(0, 4), 5, 360, { test: true }])).n === 0, 'tests aren’t judged as training runs');
{ const l = [{ at: 9, from: 216, to: 220, method: 'runs' }, { at: 8, from: 220, to: 225, method: 'runs', undone: 5 }, { at: 7, from: 212, to: 216, method: 'runs', carry: 1.5 }, { at: 6, from: 200, to: 212, method: 'test' }]; ok(Math.abs(summedUp(l) - 220 / 212 + 1) < 1e-9 && summedUp([]) === 0, 'raises since the last test add up; undone ones don’t'); ok(Math.abs(summedUp(l, 8) - 220 / 216 + 1) < 1e-9, 'a test in between that changed nothing ends the count');
  const c = changesOf(l, 220); ok(c.since === 9 && c.up === 9 && c.raised === 9 && c.start === 0, 'the log says when it changed'); const v = changesOf([{ ...l[0], undone: 10 }, ...l.slice(1)], 216); ok(v.since === 7 && v.start === 1.5 && v.up === 7, 'undone: back to the change before it, steps and all'); ok(changesOf(l, 230) === null && changesOf(null, 216) === null, 'a CP the log doesn’t know: say so'); }
ok(carryStep(4, 0.02, 'aggressive') === 3 && carryStep(2.4, 0.02, 'aggressive') === 2 && carryStep(0.5, 0.02, 'aggressive') === 0 && carryStep(4, 0.02, 'standard') === 2 && carryStep(4, 0.02, 'conservative') === 0, 'steps earned carry over the raise: 4% on 216 W becomes 3% on 220 W, never less watts');
{ const add = (extra, w = 216, k = 3, sec = 480) => runSignal({ runs: [...old, ...[3, 10, 17].map((d) => ({ at: now - d * DAY, reps: [...extra, ...reps(w, 153, k, sec)] }))], fb: [3, 10, 17].map((d) => fb(d, 6)), cp, now });
  ok(add([{ secs: 720, p: 177, hr: 135 }]).dir === 'up' && add([{ secs: 900, p: 177, hr: 135 }, { secs: 600, p: 177, hr: 140 }]).dir === 'up', 'a brisk warm-up or cool-down doesn’t water down the work'); ok(add([{ secs: 1500, p: 194, hr: 145 }], 225, 2, 360).n === 0, '12 minutes near CP and a long steady stretch isn’t threshold work'); }
{ const runs = (l) => [...old, ...l.map(([d]) => ({ at: now - d * DAY, reps: [...reps(214, 158, 3), ...reps(203, 166, 2)] }))], f = (l, rpe) => l.map(([d]) => fb(d, rpe, { int: 'hard', feel: 'hard' }));
  ok(runSignal({ runs: runs([[2], [9]]), fb: f([[2], [9]], 10), cp, now }).dir === 'down' && runSignal({ runs: runs([[2], [9]]), fb: f([[2], [9]], 7), cp, now }).dir === null, 'faded 5% at the end and called it a 10, twice: fell short; the same fade at a 7 was easing off'); }
{ const v = (d, o = {}) => ({ sport: 'run', at: now - d * DAY, name: 'VO2 5×4', int: 'hard', feel: 'fail', how: 'struggle', ...o }); r = runSignal({ runs: old, fb: [v(2), v(9)], cp, now }); ok(r.dir === 'test' && /set too high/.test(r.why), 'intervals he can’t finish, twice in two weeks: a test. ' + r.why); ok(runSignal({ runs: old, fb: [v(2), v(20)], cp, now }).dir === null, 'once isn’t enough'); }
{ const same = (n) => [1, 2, 4, 5, 6, 8, 9].map((d) => ({ sport: 'run', at: now - d * DAY, int: 'easy', rpe: n, feel: 'good', name: 'Easy run' })), hard = easy3.map((x) => ({ ...fb(x[0], 6), int: 'hard' })), all = [...old, ...easy3.map((x) => run(x[0], x[1], x[2]))];
  const a = runSignal({ runs: all, fb: [...same(6), ...hard], cp, now }), b = runSignal({ runs: all, fb: [...same(3), ...hard], cp, now }); ok(a.dir === null && a.flat && b.dir === 'up' && !b.flat, 'a 6 after everything, easy runs too, says nothing; a 6 among 3s does'); }
ok(carryStep(4, 0.01, 'aggressive', 0) === 3 && carryStep(4, 0.05, 'aggressive', 0) === 2 && carryStep(1, 0.02, 'aggressive', 0) === 0, 'after a test the steps carry too, so a higher CP never means an easier run');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
