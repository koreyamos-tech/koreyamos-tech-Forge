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
  const under = (d) => f('good', { comp: 40, under: 55, over: 5, drift: 10 }, d), onT = (d) => f('good', { comp: 92, under: 4, over: 4, drift: 2 }, d);
  ok(T.feedbackBias([under(1), under(2)], now).run === 0 && T.feedbackBias([under(1), under(2), under(3), under(4)], now).run === -0.5, 'good feel but under target + big drift, again and again → back off gradually');
  ok(T.feedbackBias([onT(1), onT(2), onT(3), f('easy', { comp: 90, drift: 1 }, 4)], now).run === 0.5, 'on target, low drift → push gradually');
  ok(T.runVerdict({ comp: 40, under: 10, over: 50, drift: 3, cp: 240 }).lines.some((l) => /CP \(240 W\) may be set too low/.test(l)), 'over target with steady HR → CP may be low');
}
// ---------------------------------------------------------------- race types (Korey: "what type of race … adjust workouts")
{
  const P = await import('../js/plan.js');
  ok(Object.keys(T.RACES).length >= 10 && T.raceOf('nope') === T.RACES[703], 'race table; unknown type → 70.3');
  ok(T.phaseFor(13, 703) === 'build' && T.phaseFor(13, 'ironman') === 'specific' && T.phaseFor(7, '5k') === 'build' && T.phaseFor(5, '5k') === 'specific', 'phase windows follow the race type');
  ok(T.phaseFor(2.7, 'ironman') === 'taper' && T.phaseFor(2.7, 703) === 'specific' && T.phaseFor(0.5, 'sprint') === 'race', 'taper length follows the race type');
  ok(JSON.stringify(T.targetsFor(703, 'build')) === JSON.stringify(T.TARGETS.build), '70.3 targets unchanged');
  ok(T.targetsFor('ironman', 'specific').bike.long === 330 && T.targetsFor('ironman', 'base').bike.long < 330, 'Ironman long ride target 5.5 h, less in base');
  // Strength: shorter late in the build, never below 30 min, never zero.
  const mins = [];
  for (const type of Object.keys(T.RACES)) for (const ph of ['base', 'build', 'specific', 'taper', 'race']) for (const kd of [true, false]) for (const base of [30, 45, 60, 90]) mins.push(T.strengthMinutes(base, { type, phase: ph, keyDay: kd }));
  ok(Math.min(...mins) === 30, `strength never under 30 min (min ${Math.min(...mins)})`);
  ok(T.strengthMinutes(60, { type: 703, phase: 'base', keyDay: true }) === 60 && T.strengthMinutes(60, { type: 703, phase: 'build', keyDay: true }) === 40 && T.strengthMinutes(60, { type: 703, phase: 'specific' }) === 30, 'strength 60 → 40 (build key day) → 30 (race-specific)');
  ok(T.strengthMinutes(60, { type: '5k', phase: 'specific', keyDay: false }) === 40 && T.strengthMinutes(60, { type: '5k', phase: 'build', keyDay: true }) === 60, 'short races keep more strength');
  // Analysis: run race → no swim / bike / brick checks; ready = run only.
  const r5 = T.analyze(acts, { ftp: 250, cp: 260, raceDate: '2027-03-01', raceType: '5k', now });
  ok(!r5.checks.some((c) => /swim|bike|brick/.test(c.id)) && r5.ready.swim == null && r5.ready.overall === r5.ready.run, '5K: run-only checks and readiness');
  ok(r5.race.bike == null && r5.race.run[0] === Math.round(260 * 1.03), '5K race power 103–106% CP');
  const rIM = T.analyze(acts, { ftp: 250, cp: 260, raceDate: '2027-06-01', raceType: 'ironman', now });
  ok(rIM.race.bike[1] === Math.round(250 * 0.73) && /180 km/.test(rIM.checks.find((c) => c.id === 'bike-long')?.evidence || ''), 'Ironman: bike 68–73% FTP, 180 km bike');
  // Workouts follow the race type.
  const w5 = T.resolve('tri:run-race:50', { raceType: '5k', ramp: T.rampOf(3, '5k') });
  ok(/5K run power \d×4/.test(w5.name) && w5.steps.some((s) => s.p >= 1.04), `5K race-pace reps are short and hard (${w5.name})`);
  const wIM = T.resolve('tri:bike-long:300', { raceType: 'ironman' }), w70 = T.resolve('tri:bike-long:300', {});
  ok(Math.round(compile(wIM, 1).total / 60) === 300 && Math.round(compile(w70, 1).total / 60) === 240 && /Ironman long ride/.test(wIM.name), 'Ironman long ride may go to 5 h, 70.3 capped at 4 h');
  ok(/Marathon/.test(T.resolve('tri:run-race:60', { raceType: 'marathon' }).why), 'why text names the race');
  // Taper: long sessions shrink.
  const far = T.analyze(acts, { raceDate: '2027-04-01', raceType: 703, now }), tap = T.analyze(acts, { raceDate: '2026-12-30', raceType: 703, now });
  ok(tap.phase === 'taper' && tap.next['run-long'] < far.next['run-long'], `taper shortens the long run (${far.next['run-long']} → ${tap.next['run-long']})`);
  // Calendar week per race type; strength 4× in every one.
  const pl = (raceType, loc = 'home') => ({ ...P.defaultPlan(), raceType, locOverride: {} , hitches: [] });
  const week = (raceType, loc) => { const out = []; for (let i = 0; i < 7; i++) { const d = P.addDays('2026-12-14', i); out.push(...P.autoItems(pl(raceType), d, loc)); } return out; };
  for (const [type, loc] of [['703', 'home'], ['marathon', 'home'], ['5k', 'hitch'], ['bike', 'home'], ['duathlon', 'hitch']]) {
    const w = week(type, loc), str = w.filter((i) => i.kind === 'gym' || i.kind === 'tonal');
    ok(str.length === 4, `${type} ${loc}: strength 4× a week`);
  }
  // Korey: "can't swim offshore" — no swims on offshore days, whatever the race.
  for (const type of Object.keys(T.RACES)) ok(!week(type, 'hitch').some((i) => i.kind === 'swim'), `${type}: no swims offshore`);
  const mar = week('marathon', 'home');
  ok(mar.filter((i) => i.kind === 'run').length === 5 && !mar.some((i) => i.kind === 'swim') && mar.some((i) => i.ref === 'tri:run-int:auto'), 'marathon week: 5 runs, intervals, no swims');
  ok(week('5k', 'home').some((i) => i.ref === 'tri:run-int:auto'), '5K week: intervals');
  ok(!week('duathlon', 'home').some((i) => i.kind === 'swim') && week('duathlon', 'home').some((i) => i.role === 'brickR'), 'duathlon: no swims, keeps the brick');
  const bk = week('bike', 'home');
  ok(bk.filter((i) => i.kind === 'bike').length >= 5 && bk.some((i) => i.role === 'L'), 'bike event: mostly riding with a long ride');
  ok(week('703', 'home').filter((i) => i.keyDay).length === 2, 'leg days with key cardio are marked keyDay');
}

// Relative effort tips a workout's vote a little; it still takes 3 agreeing workouts to move anything.
{
  const DAY2 = 864e5, now2 = Date.now();
  const mk = (n, vs) => Array.from({ length: n }, (_, i) => ({ key: 'e' + i, sport: 'bike', feel: 'good', at: now2 - (n - i) * DAY2, reVs: vs }));
  ok(T.feedbackBias(mk(4, 1)).bike === 0, '"Good" rides with usual effort → no change');
  ok(T.feedbackBias(mk(4, 1.3)).bike < 0, '"Good" rides that kept costing more heart rate than usual → eases a little');
  ok(T.feedbackBias(mk(4, 0.8)).bike > 0, '"Good" rides with heart rate lower than usual → pushes a little');
  ok(T.feedbackBias(mk(2, 1.3)).bike === 0, 'two high-effort rides alone change nothing');
  ok(Math.abs(T.feedbackBias(mk(4, 1.3)).bike) <= 0.5, 'the nudge is small');
}

// "Hard is hard then that's ok" (Korey): votes are relative to what the workout was for (js/howwent.js voteOf).
{
  const DAY2 = 864e5, now2 = Date.now();
  const mk = (n, feel, int, o = {}, sport = 'bike') => Array.from({ length: n }, (_, i) => ({ key: 'h' + i, sport, feel, int, at: now2 - (n - i) * DAY2, ...o }));
  const held = { comp: 92, under: 4, over: 4, drift: 4 };
  ok(T.feedbackBias(mk(3, 'hard', 'hard', held)).bike === 0 && T.feedbackBias(mk(6, 'hard', 'hard', held)).bike === 0, '3 (or 6) Hards on threshold/VO2 sessions that held up → no easing');
  ok(T.feedbackBias(mk(3, 'hard', 'easy', held)).bike === -0.25, '3 Hards on easy rides → eases a quarter step');
  ok(T.feedbackBias(mk(3, 'hard', 'mod', held)).bike === 0 && T.feedbackBias(mk(6, 'hard', 'mod', held)).bike === -0.25, 'Hard on tempo is half a vote: 3 → nothing, 6 → a quarter step');
  ok(T.feedbackBias(mk(3, 'hard', 'hard', { comp: 40, under: 55, over: 5, drift: 10 })).bike === -0.25, '3 Hards on hard sessions that were a struggle → eases, as before');
  ok(T.feedbackBias(mk(3, 'good', 'hard', held)).bike === 0 && T.feedbackBias(mk(6, 'good', 'hard', held)).bike === 0.25, 'Good on hard sessions that held up: half up each — 6 in a row → a quarter step');
  ok(T.feedbackBias(mk(6, 'good', 'hard', held)).bike <= 0.25, 'no big jump from Good on hard days');
  ok(T.feedbackBias([...mk(2, 'hard', 'easy', held), { key: 'x', sport: 'bike', feel: 'fail', int: 'hard', at: now2 }]).bike === -0.25, 'one Couldn’t finish still eases a quarter at once');
  ok(T.feedbackBias(mk(3, 'easy', 'hard', held, 'run')).run === 0.25, 'Too easy unchanged: 3 → a quarter step up');
  ok(T.feedbackBias(mk(3, 'hard', undefined, held)).bike === -0.25, 'old entries (no int): Hard counts down as before');
  const st = T.feedbackState(mk(3, 'hard', 'easy', held), 'bike');
  ok(st.down === 3 && st.net === -3 && st.bias === -0.25, 'feedbackState: the sport’s tally ' + JSON.stringify(st));
}

// ---- intensity builds as the race gets closer (Korey: "as a race target gets closer training should reflect intensity")
{
  const rpTime = (w) => w.steps.filter((s) => /race power|run power/i.test(s.label)).reduce((t, s) => t + s.d, 0) / 60;
  const maxP = (w) => Math.max(...w.steps.map((s) => s.p));
  const at = (wk, type = '703') => T.rampOf(wk, type);
  ok(at(30).phase === 'base' && at(16).phase === 'build' && at(8).phase === 'specific' && at(2).phase === 'taper' && at(0.5).phase === 'race', '70.3 phases by weeks to go');
  ok(at(19).x < at(13).x && at(13).x < at(10).x && at(10).x < at(3).x, 'ramp rises toward the race: ' + [19, 13, 10, 3].map((w) => at(w).x).join(' < '));
  ok(T.rampOf(null).phase === 'base' && T.rampOf(null).x === 0, 'no race date → base, ramp 0');
  // 70.3 race-pace run: power and time at race power both climb base → build → specific; taper cuts time, keeps power.
  const rr = (wk, m) => T.resolve(`tri:run-race:${m}`, { raceType: '703', ramp: at(wk) });
  const b = rr(30, 50), mid = rr(15, 50), sp = rr(5, 60), tp = rr(2, 40), rw = rr(0.5, 30);
  ok(maxP(b) < maxP(mid) && maxP(mid) < maxP(sp) && Math.abs(maxP(sp) - 0.845) < 0.001, `race-pace power ${maxP(b)} → ${maxP(mid)} → ${maxP(sp)} (race power 0.845)`);
  ok(rpTime(b) < rpTime(mid) && rpTime(mid) < rpTime(sp), `time at race power ${rpTime(b)} → ${rpTime(mid)} → ${rpTime(sp)} min`);
  ok(maxP(tp) === maxP(sp) && rpTime(tp) < rpTime(sp), `taper keeps race power, less time (${rpTime(tp)} min)`);
  ok(/opener/.test(rw.name) && rpTime(rw) <= 10, 'race week: short opener ' + rw.name);
  for (const w of [b, mid, sp, tp, rw]) { const c = compile(w, 250); if (Math.abs(c.total / 60 - Math.round(c.total / 60)) > 0.01) ok(false, w.name + ' whole minutes'); }
  ok(Math.round(compile(sp, 250).total / 60) === 60 && Math.round(compile(b, 250).total / 60) === 50, 'race-pace runs keep their length');
  // Long run and long ride: more race-power time late in the plan.
  const lr = (wk) => rpTime(T.resolve('tri:run-long:90', { raceType: '703', ramp: at(wk) }));
  ok(lr(30) === 10 && lr(16) > 10 && lr(10) >= 20 && lr(3) >= 25 && lr(2) === 10, `long-run race-power finish ${[30, 16, 10, 3, 2].map(lr).join(' / ')} min`);
  const lb = (wk) => T.resolve('tri:bike-long:180', { raceType: '703', ramp: at(wk) });
  ok(rpTime(lb(30)) === 20 && rpTime(lb(13)) === 40 && rpTime(lb(6)) === 60 && rpTime(lb(2)) === 20, `long-ride race power ${[30, 13, 6, 2].map((w) => rpTime(lb(w))).join(' / ')} min`);
  for (const wk of [30, 13, 6, 2]) { const w = lb(wk); ok(Math.round(compile(w, 200).total / 60) === 180 && w.steps.every((s) => s.d > 0), `long ride ${wk} wk out is 180 min`); }
  ok(Math.round(compile(T.resolve('tri:bike-long:90', { raceType: '703', ramp: at(6) }), 200).total / 60) === 90, '90-min long ride fits its blocks');
  // Run-race intervals progress: 10K threshold in base → VO2 2/3/4 min through build/specific → short in taper.
  const ri = (wk, type, o = {}) => T.resolve('tri:run-int:50', { raceType: type, ramp: at(wk, type), ...o });
  const rep1 = (w) => w.steps.find((s) => /Interval|Threshold|Sweet Spot/.test(s.label))?.d / 60;
  ok(/Threshold/.test(ri(20, '10k').name) && /VO2/.test(ri(13, '10k').name), `10K: base ${ri(20, '10k').name}, build ${ri(13, '10k').name}`);
  ok(rep1(ri(13, '10k')) < rep1(ri(10, '10k')) && rep1(ri(10, '10k')) <= rep1(ri(5, '10k')), `10K VO2 reps get longer: ${[13, 10, 5].map((w) => rep1(ri(w, '10k'))).join(' → ')} min`);
  ok(/Sweet Spot/.test(ri(25, 'marathon').name) && /Threshold/.test(ri(15, 'marathon').name) && /Threshold/.test(ri(8, 'marathon').name), `marathon: ${ri(25, 'marathon').name} → ${ri(15, 'marathon').name} → ${ri(8, 'marathon').name}`);
  ok(ri(5, '10k').id === 'tri:run-int:50' && ri(5, '10k').sport === 'run' && !ri(5, '10k').variant && /race gets closer/.test(ri(5, '10k').why), 'run-int keeps its id, has a why');
  ok(rep1(ri(13, '10k', { bias: { run: 1 } })) > rep1(ri(13, '10k')), 'consistent easy feedback moves intervals a notch');
  ok(Math.round(compile(ri(5, '10k'), 250).total / 60) === 50, 'intervals keep their length');
  // Fable review fixes.
  const past = T.analyze(acts, { ftp: 200, cp: 250, raceDate: '2026-11-20', raceType: '703', now });
  ok(past.phase === 'base' && past.ramp.phase === 'base' && past.weeksToGo === null, 'a race date in the past counts as no date (base), not race week for ever');
  const today = T.analyze(acts, { ftp: 200, cp: 250, raceDate: '2026-12-17', raceType: '703', now: now + 3 * 3600e3 });
  ok(today.phase === 'race', 'race day itself is still race week');
  for (const wk of [30, 13, 6, 2]) for (const m of [55, 60, 75]) { const w = T.resolve(`tri:bike-race:${m}`, { raceType: '703', ramp: at(wk) }); const c = Math.round(compile(w, 200).total / 60); if (c !== m || w.steps.some((x) => x.d <= 0)) ok(false, `bike-race ${m} at ${wk} wk = ${c} min`); }
  ok(true, 'race-power rides fit 55–75 min in every phase');
  const rwi = T.resolve('tri:run-int:30', { raceType: 'marathon', ramp: at(0.5, 'marathon') });
  ok(/strides/.test(rwi.name) && Math.round(compile(rwi, 250).total / 60) === 30 && rpTime(rwi) <= 4, 'race-week intervals are short strides: ' + rwi.name);
  ok(b.desc.startsWith(`${Math.round(maxP(b) * 100)}% CP`), 'race-pace run description states the power it really uses: ' + b.desc.slice(0, 40));
  // Analysis passes the ramp and the race-pace length follows it.
  const ra = T.analyze(acts, { ftp: 200, cp: 250, raceDate: '2027-02-25', raceType: '703', now });
  ok(ra.ramp && ra.ramp.phase === ra.phase && ra.next['run-race'] === 60, `analysis ramp ${JSON.stringify(ra.ramp)}, race-pace run ${ra.next['run-race']} min`);
}

// Today-only flags: ':up' (Aggressive, green, 12–3 weeks out) = race-power blocks one step longer; ':rpN' = N minutes
// folded in from a missed quality session (max 30); both keep the session's length.
{
  const rp = (w) => w.steps.filter((x) => /race power/i.test(x.label || '')).map((x) => x.d / 60);
  const mins = (w) => Math.round(compile(w, 1).total / 60);
  const build = { ramp: { phase: 'build', f: 0.3, x: 0.5 }, raceType: '703' };
  const b0 = T.resolve('tri:bike-long:180', build), bu = T.resolve('tri:bike-long:180:up', build);
  ok(rp(b0).join() === '15,15' && rp(bu).join() === '20,20' && mins(bu) === 180, `long ride up: 2×15 → 2×20 (${rp(bu)})`);
  const spec = { ramp: { phase: 'specific', f: 0.5, x: 0.8 }, raceType: '703' };
  ok(rp(T.resolve('tri:bike-long:180:up', spec)).length === 4, 'race-specific: 3×20 → 4×20');
  const r0 = T.resolve('tri:run-long:100', build), ru = T.resolve('tri:run-long:100:up', build);
  ok(rp(ru)[0] === rp(r0)[0] + 10 && mins(ru) === 100, `long run up: +10 min at race power (${rp(r0)} → ${rp(ru)})`);
  const bf = T.resolve('tri:bike-long:180:rp10', build);
  ok(rp(bf).reduce((a, c) => a + c, 0) === 40 && mins(bf) === 180 && /made up from a missed quality session/.test(bf.desc), 'long ride +10 min race power folded in');
  ok(rp(T.resolve('tri:bike-long:180:rp50', build)).reduce((a, c) => a + c, 0) <= 60, 'folded minutes capped at 30');
  ok(rp(T.resolve('tri:run-long:100:rp10', build))[0] === rp(r0)[0] + 10, 'long run +10 folded in');
  ok(rp(T.resolve('tri:brick-bike:60:rp10', build))[0] === 25, 'brick ride +10 folded in');
  const e0 = T.resolve('tri:run-race:auto', build), ee = T.resolve('tri:run-race:auto:ease', build);
  ok(Math.max(...ee.steps.map((x) => x.p)) < Math.max(...e0.steps.map((x) => x.p)), 'race-pace run :ease is a notch easier');
}
// ':ease' on run intervals is one variant down at every feedback bias (the bias notch alone only moves at ±0.75).
{
  const st = (w) => JSON.stringify(w.steps);
  for (const type of ['703', '10k']) for (const run of [-1, -0.5, 0, 0.5, 0.75, 1]) for (const notchUp of [0.75, 0.5]) {
    const o = { raceType: type, ramp: T.rampOf(8, type), bias: { run, bike: run }, notchUp };
    const a = T.resolve('tri:run-int:auto', o), e = T.resolve('tri:run-int:auto:ease', o);
    ok(st(e) !== st(a), `${type} bias ${run} notchUp ${notchUp}: run intervals :ease one variant down (${a.name} → ${e.name})`);
  }
  // Base phase with "too hard" feedback: already the shortest version, nothing below it.
  const o = { raceType: '10k', ramp: T.rampOf(20, '10k'), bias: { run: -1 } };
  ok(st(T.resolve('tri:run-int:auto:ease', o)) === st(T.resolve('tri:run-int:auto', o)), 'already the shortest: :ease keeps it');
}

{ // ':base' = after the race, whatever today's phase is
  const race = { raceType: '10k', ramp: T.rampOf(0.3, '10k'), next: { 'run-long': 40 } }, base = { raceType: '10k', ramp: T.rampOf(null, '10k') };
  const a = T.resolve('tri:run-int:auto', race), b = T.resolve('tri:run-int:auto:base', race), c = T.resolve('tri:run-int:auto', base);
  ok(/strides/i.test(a.name) && b.name === c.name && JSON.stringify(b.steps) === JSON.stringify(c.steps), `in race week, a run after the race is a base run (${a.name} → ${b.name})`);
  ok(T.resolve('tri:run-long:auto:base', race).name !== T.resolve('tri:run-long:auto', race).name, 'and its long run is a normal one');
}
// ---- no race, just fitness: 12-week blocks (Korey, Dec 28 2026)
{
  const from = '2026-12-28', day = (n) => new Date(Date.parse(from + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), types = Object.keys(T.RACES).filter(T.isFit);
  ok(types.join() === 'fit,fitdu,fitrun,fitbike,fittri,own', 'the five ways to build fitness, and someone’s own mix: ' + types.join());
  const ph = (n, t = 'fit') => T.phaseFor(T.blockAt(from, day(n)).toGo, t);
  ok([0, 27, 28, 55, 56, 83, 84, 111, 112].map((n) => ph(n)).join() === 'base,base,build,build,specific,specific,base,base,build', '4 weeks base, 4 build, 4 peak, and round again');
  ok(T.blockAt(from, day(83)).week === 12 && T.blockAt(from, day(84)).week === 1 && T.blockAt(from, day(84)).n === 2, 'week 12, then week 1 of block 2');
  let bad = [], last = 0;
  for (const type of types) for (let n = 0; n < 200; n += 7) for (const id of ['tri:run-int:auto', 'tri:run-race:auto', 'tri:run-long:auto', 'tri:bike-long:auto', 'tri:bike-race:75', 'tri:run-easy:40', 'tri:brick-bike:60', 'tri:brick-run:20', 'tri:run-race:auto:ease', 'tri:run-long:auto:up', 'tri:run-long:auto:rp10']) {
    const b = T.blockAt(from, day(n)), w = T.resolve(id, { raceType: type, ramp: T.rampOf(b.toGo, type), next: { 'run-long': 80, 'bike-long': 120, 'run-race': 50, 'run-int': 50 }, runStep: 0 });
    if (!w || !w.steps?.length || w.steps.some((x) => !(x.d > 0) || !(x.p > 0.4 && x.p < 1.2))) bad.push(`${type} ${n} ${id}: broken`);
    else if (/\brace|taper|undefined|NaN|Fitness/i.test(`${w.name} ${w.desc} ${w.why} ${w.steps.map((x) => x.label).join(' ')}`)) bad.push(`${type} ${n} ${id}: ${w.name} | ${w.desc} | ${w.why}`);
  }
  ok(!bad.length, 'every workout builds and none talks about a race ' + bad.slice(0, 3).join(' || '));
  const load = (n) => { const w = T.resolve('tri:run-int:auto', { raceType: 'fit', ramp: T.rampOf(T.blockAt(from, day(n)).toGo, 'fit'), next: { 'run-int': 50 } }); return w.steps.filter((x) => x.p >= 0.9).reduce((t, x) => t + x.d / 60 * x.p ** 4, 0); };
  ok(load(77) > load(0) && load(21) > load(0), `the hard work grows: ${[0, 21, 49, 77].map((n) => load(n).toFixed(0)).join(' → ')}`);
  ok(T.strengthMinutes(45, { type: 'fit', phase: 'specific', keyDay: true }) === 45 && T.strengthMinutes(20, { type: 'fit' }) === 30, 'strength keeps its length, never under 30');
  for (const type of types) { const r = T.analyze([], { raceType: type, toGo: 6, where: 'home', now: Date.parse(from) }); if (r.phase !== 'build' || r.weeksToGo != null || r.next['run-long'] == null || /\brace\b|undefined/i.test(r.checks.map((c) => `${c.title} ${c.evidence} ${c.why}`).join(' '))) bad.push(type + ' ' + JSON.stringify(r.checks).slice(0, 300)); }
  ok(!bad.length, 'the analysis works without a race ' + bad.slice(0, 1));
  ok(T.phaseFor(0.5, '10k') === 'race' && T.phaseFor(0.5, 'fit') === 'specific', 'a race still tapers, a block never does');
}
{ let bad = []; for (let l = 1; l <= 10; l++) for (const k of ['swim-long', 'swim-css']) { const w = T.resolve(`tri:${k}:auto`, { raceType: 'fittri', swimLevel: l }); if (/70\.3|[Rr]ace|end your day/.test(w.name + w.desc + w.why)) bad.push(l + k); } ok(!bad.length, 'no race: swims don’t talk about one either ' + bad); }

// Intervals he can't finish: the next ones of that kind step down, whatever the easy runs say, and climb back when one goes right.
{ const D = 864e5, nw = Date.parse('2027-02-20T12:00:00Z'), f = (d, name, feel, int = 'hard') => ({ sport: 'run', at: nw - d * D, name, int, feel, comp: feel === 'fail' ? 55 : 95, under: feel === 'fail' ? 43 : 2, over: 2 }), easy = [1, 3, 5, 8].map((d) => ({ ...f(d, 'Easy run 40 min', 'easy', 'easy') }));
  const b = (l) => T.backOff([...l, ...easy], { now: nw }), o = (back, more = {}) => ({ raceType: '10k', ramp: T.rampOf(5, '10k'), runStep: 3, back, ...more }), nm = (id, x) => T.resolve(id, x), top = (w) => Math.max(...w.steps.filter((s) => !s.p2).map((s) => s.p));
  ok(b([f(4, 'VO2 5×4', 'fail')]).int === 1 && b([f(11, 'VO2 5×4', 'fail'), f(4, 'VO2 7×3', 'fail')]).int === 2 && b([f(11, 'VO2 5×4', 'fail'), f(4, 'VO2 7×3', 'good')]).int === 0 && b([f(4, '10K run power 5×6', 'fail')]).race === 1 && b([f(4, '10K run power 5×6', 'fail')]).int === 0, 'counted per kind of run');
  const i0 = nm('tri:run-int:50', o({ int: 0, race: 0 })), i1 = nm('tri:run-int:50', o({ int: 1, race: 0 })), i2 = nm('tri:run-int:50', o({ int: 2, race: 0 })), q0 = nm('tri:run-race:60', o({ int: 0, race: 0 })), q1 = nm('tri:run-race:60', o({ int: 0, race: 1 })), up = nm('tri:run-int:50:up', o({ int: 1, race: 0 }));
  ok(top(i1) < top(i0) && top(i2) < top(i1) && top(q1) < top(q0) - 0.03 && JSON.stringify(up.steps) === JSON.stringify(i1.steps), `a notch down each time, no green-day rep: ${i0.name} → ${i1.name} → ${i2.name}, ${q0.name} at ${top(q0)} → ${top(q1)}`);
  ok(T.daysTo('2027-03-21', new Date(2027, 2, 14, 0, 5).getTime()) === 7 && T.daysTo('2027-03-21', new Date(2027, 2, 14, 23, 50).getTime()) === 7 && T.daysTo('2027-03-21', new Date(2027, 2, 21, 20).getTime()) === 0, 'days to the race turn at midnight, across the clock change too'); }

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
