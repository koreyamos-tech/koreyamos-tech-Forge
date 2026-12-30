// The ride catalog: enough of it, every ride as long as it says, no two alike, levels that make sense, and short efforts judged fairly.
import { LIBRARY, CATEGORIES, compile, plannedLoad, targetAt } from '../js/workouts.js';
import * as C from '../js/cycling.js';
import * as G from '../js/guard.js';
import * as M from '../js/metrics.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const bike = LIBRARY.filter((w) => w.sport === 'bike'), min = (w) => compile(w, 1).total / 60;
ok(bike.length >= 70, `${bike.length} rides (14 before)`);
ok(new Set(LIBRARY.map((w) => w.id)).size === LIBRARY.length && new Set(LIBRARY.map((w) => w.name.toLowerCase())).size === LIBRARY.length, 'every id and every name once, runs included (History finds a workout by its name)');
ok(bike.every((w) => CATEGORIES.includes(w.cat) && w.desc && w.steps.every((s) => s.d > 0 && Number.isInteger(s.d) && (s.w || (s.p > 0.3 && s.p < 2)))), 'every ride has a type, a description and sound steps');
const wrong = bike.filter((w) => { const n = w.name.match(/(?:^|\s)(\d{2,3})$/); return n && Math.abs(min(w) - +n[1]) > 0.02; });
ok(!wrong.length, 'a ride with minutes in its name lasts exactly that ' + wrong.map((w) => `${w.name} ${min(w)}`));
ok(bike.every((w) => Math.abs(min(w) - Math.round(min(w))) < 0.02), 'whole minutes');
// Sets in the name are the sets in the ride.
const setsBad = bike.filter((w) => { const n = w.name.match(/(\d+)×(\d+)(?: s)?$/); if (!n) return false; const secs = +n[2] * (/ s$/.test(w.name) ? 1 : 60), zone = C.zoneOf(w); const c = compile(w, 100).steps.filter((s) => s.pct >= 0.76); let runs = 0, d = 0, prev = -2; const ds = []; for (const s of c) { if (s.i !== prev + 1) { if (d) ds.push(d); d = 0; } d += s.d; prev = s.i; } if (d) ds.push(d); runs = ds.filter((x) => Math.abs(x - secs) <= 1).length; return zone && runs !== +n[1]; });
ok(!setsBad.length, 'N×M in a name is what is in it ' + setsBad.map((w) => w.name));
ok(new Set(bike.map((w) => JSON.stringify(w.steps.map((s) => [s.d, s.p, s.p2])))).size === bike.length, 'no two rides are the same');
ok(bike.every((w) => { const s = w.steps[0], last = w.steps[w.steps.length - 1]; return w.test || (s.p < 0.6 && (last.p2 ?? last.p) <= 0.5); }), 'every one starts and ends easy');
for (const [cat, n] of [['Endurance', 10], ['Tempo', 10], ['Sweet Spot', 10], ['Threshold', 10], ['VO2 Max', 10], ['Anaerobic', 4], ['Recovery', 4]]) { const l = bike.filter((w) => w.cat === cat), lv = l.map((w) => C.levelOf(w)); ok(l.length >= n && (cat === 'Recovery' || (Math.min(...lv) <= 2.5 && Math.max(...lv) >= 4)), `${cat}: ${l.length} rides, level ${Math.min(...lv)} to ${Math.max(...lv)}`); }
ok(bike.filter((w) => min(w) <= 30 && !w.test).length >= 10 && ['Tempo', 'Sweet Spot', 'Threshold', 'VO2 Max', 'Anaerobic', 'Endurance', 'Recovery'].every((c) => bike.some((w) => w.cat === c && min(w) <= 35)), 'every type has one of 35 minutes or less (offshore)');
// The hard-session rules: an easy ride never counts as a hard one, a VO2 / threshold ride does, and nothing in a name reads as a race.
const cls = (w) => G.classify({ sport: 'bike', source: 'strava', name: w.name, startedAt: 0, w, wk: { cat: w.cat, name: w.name }, summary: { secs: min(w) * 60, np: plannedLoad(w, 190).IF * 190, avgPower: 140, IF: plannedLoad(w, 190).IF } }, { ftp: 190, cp: 216 });
const easyHard = bike.filter((w) => ['Endurance', 'Recovery'].includes(w.cat) && cls(w).int), race = bike.filter((w) => /^(a |the |your )?race$/i.test(cls(w).what || ''));
ok(!easyHard.length, 'easy rides, sprints in them or not, are not hard sessions ' + easyHard.map((w) => w.name)); ok(!race.length, 'no ride is taken for a race ' + race.map((w) => w.name));
const soft = bike.filter((w) => ['b-thr-4x8', 'b-vo2-4x4', 'b-vo2-3015', 'b-vo2-5x5', 'b-ss-3x20', 'b-thr-2x20'].includes(w.id) && !cls(w).int); ok(!soft.length, 'the big ones are ' + soft.map((w) => w.name));
// Planned load = what the same ride scores when it is ridden exactly.
const exact = (w, ref) => { const c = compile(w, ref), out = []; for (let t = 0; t < c.total; t++) { const { step, watts } = targetAt(c, t); out.push({ t, power: watts, target: watts, step: step.i, hr: 140, dist: 0 }); } return M.summarize(out, ref, c.steps, M.IN_ZONE_W); };
const off = LIBRARY.filter((w) => !w.test && Math.abs(plannedLoad(w, 190).TSS - exact(w, 190).tss) > 1); ok(!off.length, 'planned load is what a ride scores ridden exactly ' + off.map((w) => w.name));
// Ridden well (a trainer takes ~2 s to reach new watts, legs on a BikeErg ~3 s), too weak, and a sprint over its target.
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
const ridden = (w, tau, wob, k = 1) => { const c = compile(w, 190), out = []; let p = 60; for (let t = 0; t < c.total; t++) { const { step, watts } = targetAt(c, t), aim = watts * (watts > 145 ? k : 1); p += (aim - p) * (1 - Math.exp(-1 / tau)); out.push({ t, power: Math.round(p + rnd() * wob), target: watts, step: step.i, hr: 140, dist: 0 }); } return M.summarize(out, 190, c.steps, M.IN_ZONE_W); };
const judged = bike.filter((w) => !w.test && ridden(w, 1.6, 5).compliance != null), lowT = judged.filter((w) => ridden(w, 1.6, 5).compliance < 85), lowB = judged.filter((w) => ridden(w, 2.6, 7).compliance < 70), weak = judged.filter((w) => compile(w, 190).steps.some((s) => s.pct >= 0.95) && ridden(w, 1.6, 5, 0.85).compliance >= 70);
ok(!lowT.length, 'ridden well on the KICKR: every ride 85% or more in the zone ' + lowT.map((w) => `${w.name} ${ridden(w, 1.6, 5).compliance}`)); ok(!lowB.length, 'on the BikeErg: every ride counts as completed (70%) ' + lowB.map((w) => `${w.name} ${ridden(w, 2.6, 7).compliance}`)); ok(!weak.length, 'ridden 15% too weak: none does ' + weak.map((w) => w.name));
const spr = bike.find((w) => w.id === 'b-ana-30-45'); ok(ridden(spr, 1.6, 5, 1.3).compliance >= 90, 'a sprint 30% over its target is a good sprint'); ok(ridden(bike.find((w) => w.id === 'b-thr-4x8'), 1.6, 5, 1.15).compliance < 10, 'a threshold block 15% over is still too hard');
const g = M.groupIntervals(exact(bike.find((w) => w.id === 'b-vo2-3015'), 190).intervals.filter((i) => i.secs >= 20 && i.target > 145)); ok(g.length === 1 && g[0].n === 39 && g[0].avg === 224, `39 repeats are one line in the table (${g[0].n} × ${g[0].label} at ${g[0].avg} W)`); ok(M.groupIntervals([1, 2]).length === 2, 'a short table stays as it is');
const p = bike.filter((w) => w.proof); ok(p.length >= 8 && p.every((w) => w.why === w.proof && w.proof.length < 330), `${p.length} rides say which trial they come from`);
ok(!bike.some((w) => /[·—!]/.test(w.name + w.desc + (w.proof || '')) && w.id.match(/^b-(rec|end-(30|45|cad|prog|spr|roll|kick|1)|tmp|ss-(rig|3x10|burst|1x|4x|ladder|3x15|5x|2x30|3x20)|thr-(rig|4|5|down|pyr|3x12|2x)|ou-(rig|3x12)|vo2-(3015|6|4|10|fast|ladder|surge|5x5)|ana)/)), 'plain words, no dashes or dots');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
