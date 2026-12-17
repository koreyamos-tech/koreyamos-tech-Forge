// node tests/tri.test.mjs — 70.3 limiter analysis and its workouts.
import * as T from '../js/tri.js';
import { compile } from '../js/workouts.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const now = Date.parse('2026-12-17T12:00:00');
const day = (d, h = 18) => now - d * 864e5 + (h - 12) * 3600e3;
const a = (sport, d, min, o = {}) => ({ sport, startedAt: day(d, o.h ?? 18), name: o.name || sport, summary: { secs: min * 60, distance: o.m || 0, avgPower: o.w || null, avgHr: o.hr || null } });
// Like Korey's last 6 weeks: rides 60–75 min ~1.5/wk, treadmill runs 30–72 min ~2.5/wk at ~75% CP, no swims, no bricks.
const acts = [];
for (let w = 0; w < 6; w++) {
  acts.push(a('bike', w * 7 + 1, 60), a('run', w * 7 + 2, 45, { w: 190, hr: 152 }), a('run', w * 7 + 4, 40, { w: 188, hr: 150 }));
  if (w % 2) acts.push(a('bike', w * 7 + 5, 75));
  if (w === 3) acts.push(a('run', w * 7 + 6, 72, { w: 185, hr: 149 }));
}
const r = T.analyze(acts, { ftp: 200, cp: 250, now });
ok(r.phase === 'base' && r.weeksToGo === null, 'no race date → base phase');
ok(r.top[0].id === 'swim-none', 'top limiter at home: no swims');
ok(r.top.map((c) => c.disc).join() === 'swim,bike,brick', 'one per sport, long ride ahead of bricks in base: ' + r.top.map((c) => c.id).join());
ok(r.checks.some((c) => c.id === 'brick'), 'brick gap found');
ok(r.checks.some((c) => c.id === 'run-pace'), 'no race-pace running found (runs ~75% CP)');
ok(r.disc.bike.longMin === 75 && r.disc.run.longMin === 72, 'longest ride 75 / run 72');
const off = T.analyze(acts, { ftp: 200, cp: 250, now, where: 'nights' });
ok(!off.top.some((c) => c.disc === 'swim') && off.top.length === 3, 'offshore: no swims suggested: ' + off.top.map((c) => c.id).join());
const race = T.analyze(acts, { ftp: 200, cp: 250, now, raceDate: '2027-03-10' });
ok(race.phase === 'specific' && race.weeksToGo === 12, 'race in 12 wk → race-specific: ' + race.phase + ' ' + race.weeksToGo);
ok(race.top.find((c) => c.disc === 'bike').fix[0] === 'tri:bike-long:95', 'next long ride is +20 min: ' + race.top.find((c) => c.disc === 'bike').fix[0]);
ok(T.phaseFor(30) === 'base' && T.phaseFor(16) === 'build' && T.phaseFor(2) === 'taper' && T.phaseFor(0.5) === 'race', 'phases');
// bricks: run within 60 min of ride end counts, 90 min later does not
const b1 = [a('bike', 3, 60, { h: 17 }), { ...a('run', 3, 20, { h: 18 }), startedAt: day(3, 17) + 60 * 60e3 + 25 * 60e3 }];
const b2 = [a('bike', 3, 60, { h: 17 }), { ...a('run', 3, 20, { h: 18 }), startedAt: day(3, 17) + 60 * 60e3 + 90 * 60e3 }];
ok(T.findBricks(b1).length === 1 && T.findBricks(b1)[0].gapMin === 25, 'brick with 25 min to change counts');
ok(T.findBricks(b2).length === 0, 'run 90 min later is not a brick');
// with swims + bricks + long sessions the gaps close
const good = [...acts];
for (let w = 0; w < 6; w++) good.push(a('swim', w * 7 + 3, 40, { m: 1600 }), a('swim', w * 7 + 6, 45, { m: 2000, h: 7 }));
good.push(a('bike', 8, 130, { h: 8 }), { ...a('run', 8, 25), startedAt: day(8, 8) + 130 * 60e3 + 15 * 60e3 }, a('bike', 22, 60, { h: 8 }), { ...a('run', 22, 20), startedAt: day(22, 8) + 60 * 60e3 + 10 * 60e3 }, a('bike', 15, 60, { h: 8 }), { ...a('run', 15, 20), startedAt: day(15, 8) + 60 * 60e3 + 10 * 60e3 });
const g = T.analyze(good, { ftp: 200, cp: 250, now });
ok(!g.checks.some((c) => c.disc === 'swim'), 'swimming 2×/wk with 2,000 m → no swim gap');
ok(!g.checks.some((c) => c.id === 'bike-long') && !g.checks.some((c) => c.id === 'brick'), 'long ride 2h10 + 3 bricks → no bike-long/brick gap');
ok(g.onTrack.length >= 3, 'on track: ' + g.onTrack.join(', '));
// workouts resolve and compile
for (const id of ['tri:bike-long:150', 'tri:bike-race:75', 'tri:brick-bike:60', 'tri:brick-run:20', 'tri:run-long:85', 'tri:run-race:50', 'tri:run-easy:40']) {
  const w = T.resolve(id), c = compile(w, w.sport === 'run' ? 250 : 200);
  const expect = +id.split(':')[2];
  ok(w && Math.round(c.total / 60) === expect, `${id} → ${w.name}, ${Math.round(c.total / 60)} min`);
}
ok(T.resolve('tri:brick-bike:60').sport === 'bike' && T.resolve('tri:brick-run:20').sport === 'run', 'brick = separate ride and run workouts');
for (const id of T.SWIM_IDS) { const s = T.resolve(id); ok(s.sport === 'swim' && s.sets.length >= 3, `${id} → ${s.name}`); }
ok(T.raceTargets({ ftp: 200, cp: 250 }).bike.join() === '152,160' && T.raceTargets({ ftp: 200, cp: 250 }).run.join() === '205,218', 'race targets');
ok(r.ready.swim === 0 && r.ready.bike > 30 && r.ready.bike < 70 && r.ready.run > 50, 'ready bars: ' + JSON.stringify(r.ready));
ok(g.ready.swim === 100 && g.ready.overall > r.ready.overall, 'ready rises with swims/bricks: ' + JSON.stringify(g.ready));

// ---- swim levels (beginner → 70.3) and feedback
{
  const l1 = T.swimWorkout('tech', 1), l10 = T.swimWorkout('long', 10);
  ok(l1.steps.every((s) => s.k === 'rest' || s.m <= 50) && l1.meters <= 600, `level 1 is 25–50 m pieces, ${l1.meters} m total`);
  ok([1, 5, 10].every((lv) => ['tech', 'aer', 'long'].every((k) => T.swimWorkout(k, lv).steps.every((s) => ['free', 'breast', 'side', 'rest'].includes(s.k)) && !/kick|drill|board|pull buoy/i.test(T.swimWorkout(k, lv).sets.join(' ')))), 'only freestyle, breaststroke, sidestroke');
  ok(l10.steps.some((s) => s.m === 1900) && l10.meters >= 2000, `level 10 long swim has 1,900 m non-stop (${l10.meters} m)`);
  for (const k of ['tech', 'aer', 'long']) for (let lv = 1; lv <= 10; lv++) { const w = T.swimWorkout(k, lv); if (!(w.minutes > 5 && w.minutes < 80 && w.sets.length >= 3 && w.steps.length >= 4)) ok(false, `${k} L${lv}: ${w.minutes} min`); }
  ok(T.resolve('tri:swim-tech:auto', { swimLevel: 4 }).level === 4 && T.resolve('tri:swim-css').level === 1 && T.resolve('tri:swim-long:7').level === 7, 'swim ids resolve by level');
  let st = { level: 3, credit: 0 };
  st = T.swimAdapt(st, { feel: 'good' }).state; ok(st.level === 3 && st.credit === 1, 'one good → same level');
  st = T.swimAdapt(st, { feel: 'good' }).state; ok(st.level === 3 && st.credit === 2, 'two goods → still same level (gradual)');
  st = T.swimAdapt(st, { feel: 'good' }).state; ok(st.level === 4 && st.credit === 0, 'three goods → up one');
  st = T.swimAdapt(st, { feel: 'easy' }).state; ok(st.level === 4, 'one too easy alone → no jump');
  st = T.swimAdapt(st, { feel: 'easy' }).state; ok(st.level === 5, 'two too easy → up one');
  st = T.swimAdapt(st, { feel: 'fail' }).state; ok(st.level === 5 && st.debt === 2, 'one couldn’t finish → repeat, no drop');
  st = T.swimAdapt(st, { feel: 'good', done: 0.5 }).state; ok(st.level === 4, 'second unfinished (half done) → down one');
  st = T.swimAdapt({ level: 6, credit: 2 }, { feel: 'hard' }).state; ok(st.level === 6 && st.credit === 0 && st.debt === 1, 'hard clears up-points, never jumps');
  const fb = (sport, feel, d) => ({ at: now - d * 864e5, sport, feel });
  const b = T.feedbackBias([fb('run', 'easy', 1), fb('run', 'easy', 3), fb('bike', 'hard', 2), fb('bike', 'fail', 4), fb('run', 'easy', 20)], now);
  ok(b.run === 0.25 && b.bike === 0, 'feedback builds slowly — 3 easy runs = a quarter step, 2 hard rides = nothing yet: ' + JSON.stringify(b));
  ok(T.feedbackBias([fb('bike', 'easy', 1)], now).bike === 0 && T.feedbackBias([fb('bike', 'easy', 1), fb('bike', 'easy', 2)], now).bike === 0, 'one or two easy rides → no change');
  ok(T.feedbackBias([fb('bike', 'fail', 1)], now).bike === -0.25, 'couldn’t finish → eases a quarter step at once');
  const six = [1, 2, 3, 4, 5, 6].map((d) => fb('run', 'easy', d));
  ok(T.feedbackBias(six, now).run === 1 && T.feedbackBias(six.slice(0, 5), now).run === 0.75 && T.feedbackBias(six.slice(0, 4), now).run === 0.5, 'consistent feedback builds to the full step');
  ok(T.feedbackBias([...six.slice(0, 4), fb('run', 'hard', 0.5), fb('run', 'hard', 0.2)], now).run === 0, 'mixed answers cancel out');
  ok(T.biasNotch(0.5) === 0 && T.biasNotch(0.75) === 1 && T.biasNotch(-1) === -1, 'quality-ride notch only when nearly full');
  const rr = T.analyze(acts, { ftp: 250, cp: 300, raceDate: '2027-07-31', now, swimLevel: 6 });
  ok(rr.disc.swim.longM === 200 && rr.ready.swim > 0, 'swim level counts toward swim readiness: ' + rr.ready.swim);
  const r0 = T.analyze(acts, { ftp: 250, cp: 300, raceDate: '2027-07-31', now }), rb = T.analyze(acts, { ftp: 250, cp: 300, raceDate: '2027-07-31', now, bias: { run: -1, bike: 1 } });
  ok(rb.next['run-long'] < r0.next['run-long'] && rb.next['bike-long'] > r0.next['bike-long'], 'easy feedback lengthens the long sessions: ' + JSON.stringify([r0.next, rb.next]));
  ok(T.resolve('tri:run-long:auto', { next: rb.next }).steps.reduce((t, x) => t + x.d, 0) === rb.next['run-long'] * 60, 'auto run-long uses next');
}

{
  const now = Date.now(), f = (feel, o, d) => ({ at: now - d * 864e5, sport: 'run', feel, ...o });
  const under = (d) => f('good', { comp: 50, under: 45, over: 5, drift: 10 }, d), onT = (d) => f('good', { comp: 92, under: 4, over: 4, drift: 2 }, d);
  ok(T.feedbackBias([under(1), under(2)], now).run === 0 && T.feedbackBias([under(1), under(2), under(3), under(4)], now).run === -0.5, 'good feel but under target + big drift, again and again → back off gradually');
  ok(T.feedbackBias([onT(1), onT(2), onT(3), f('easy', { comp: 90, drift: 1 }, 4)], now).run === 0.5, 'on target, low drift → push gradually');
  ok(T.runVerdict({ comp: 50, under: 10, over: 40, drift: 3, cp: 240 }).lines.some((l) => /CP \(240 W\) may be set too low/.test(l)), 'over target with steady HR → CP may be low');
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
