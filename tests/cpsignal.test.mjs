// When hard runs move CP: watts, heart rate and effort together (js/cpsignal.js).
import { runSignal, withSignal, ownUsual, summedUp, carryStep, RULE } from '../js/cpsignal.js';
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
ok(S(easy3.slice(0, 2)).dir === null && S(easy3.slice(0, 2), { trend: { real: true, pct: 0.05 } }).dir === 'up', 'two runs aren’t enough, unless the easy runs agree');
ok(S(easy3, { trend: { real: true, pct: -0.05 } }).dir === null, 'the easy runs say the opposite: hold');
ok(S([[3, 214, 160, 6], [10, 214, 159, 6], [17, 214, 158, 6]]).dir === null, 'felt easier but heart rate 5 above usual: hold');
ok(S([[3, 214, 153, 7], [10, 214, 152, 7], [17, 214, 154, 7]]).dir === null, 'felt as it should (7): CP is right');
ok(S([[3, 214, 153, 9], [10, 214, 152, 5], [17, 214, 154, 4]]).dir === null, 'the last one was a 9: hold');
ok(S([[3, 214, null, 6], [10, 214, null, 5], [17, 214, null, 5]]).dir === null, 'no heart rate: effort alone never moves it');
ok(S([[3, 214, 131, 6], [10, 214, 152, 6], [17, 214, 153, 6]]).dir === 'up' && S([[3, 214, 131, 6], [10, 214, 131, 6], [17, 214, 153, 6]]).dir === null, 'a heart rate 23 beats under is a misread, not proof');
ok(S([[2, 223, 156, 7], [9, 223, 156, 7], [16, 223, 156, 7]]).dir === 'up', 'a 7 at 103% of CP counts like a 6 at 99%');
r = S([[3, 214, 149, 9], [8, 214, 148, 8]]); ok(r.dir === 'tired' && /tiredness, not fitness/.test(r.why), 'low heart rate, high effort: ' + r.why);
r = S([[3, 214, 145, 7], [8, 214, 146, 7], [14, 214, 146, 7], [20, 214, 145, 7]]); ok(r.dir === 'test' && /A test settles it/.test(r.why), 'heart rate 8 under for four runs, effort normal → a test, not a raise: ' + r.why);
const fail = { feel: 'fail', how: 'struggle' }; r = S([[3, 205, 160, 10, 5, 360, fail], [9, 206, 161, 9, 5, 360, { how: 'struggle' }]]); ok(r.dir === 'down' && r.pct === -0.02, 'two failed in 14 days → down 2%: ' + r.why);
ok(withSignal({ ready: false }, r, cp).cp === 212, '216 → 212 W'); ok(S([[3, 205, 160, 10, 5, 360, fail], [20, 206, 161, 10, 5, 360, fail]]).dir === null, 'one failed run, or two far apart, never lowers it');
ok(S([...easy3, [6, 205, 158, 9, 5, 360, fail]]).dir === null, 'three easy and one failed: hold');
r = S(easy3, { lastUp: now - 20 * DAY }); ok(r.dir === null && r.wait === now - 20 * DAY + RULE.gap * DAY, 'at most one raise in 28 days'); ok(S(easy3, { lastUp: now - 29 * DAY }).dir === 'up', 'then again');
r = S(easy3, { summed: 0.04 }); ok(r.dir === 'test' && /4%/.test(r.why), 'two raises without a test: now prove it. ' + r.why);
ok(S(easy3, { hold: true }).dir === null, 'taper, race week: nothing moves'); ok(S(easy3, { since: now - 12 * DAY }).n === 2, 'runs from before the last change don’t count again');
ok(S([[3, 214, 152, 6, 7, 180], [10, 214, 151, 6, 7, 180], [17, 214, 153, 6, 7, 180]]).n === 0 && S([[3, 190, 142, 5, 1, 1800]]).n === 0, '3-minute repeats and a long run at 88% say nothing about CP');
ok(S(easy3.map((x) => [...x.slice(0, 4), 5, 360, { rpe: null, feel: 'good' }])).dir === 'up', 'old answers without a number still count (Good = 6)');
ok(S(easy3.map((x) => [...x.slice(0, 4), 5, 360, { test: true }])).n === 0, 'tests aren’t judged as training runs');
{ const l = [{ from: 216, to: 220, method: 'runs' }, { from: 220, to: 225, method: 'runs', undone: 5 }, { from: 212, to: 216, method: 'runs' }, { from: 200, to: 212, method: 'test' }]; ok(Math.abs(summedUp(l) - 220 / 212 + 1) < 1e-9 && summedUp([]) === 0, 'raises since the last test add up; undone ones don’t'); }
ok(carryStep(4, 0.02, 'aggressive') === 3 && carryStep(0.5, 0.02, 'aggressive') === 0 && carryStep(4, 0.02, 'standard') === 2 && carryStep(4, 0.02, 'conservative') === 0, 'steps earned carry over the raise: 4% on 216 W becomes 3% on 220 W, never less watts');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
