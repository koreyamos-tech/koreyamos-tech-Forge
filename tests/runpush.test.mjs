// node tests/runpush.test.mjs — runs that move on: heart rate on the work intervals, the steps, the CP test prompt.
import * as RP from '../js/runpush.js';
import * as T from '../js/tri.js';
import { numbersOf, analyse, voteOf } from '../js/howwent.js';
import { resolveRun, CP_TEST } from '../js/runs.js';
import { estimateCp, runFacts } from '../js/runcp.js';
import { compile } from '../js/workouts.js';
import { classify } from '../js/guard.js';
let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) fails++; };
const DAY = 864e5, now = Date.parse('2026-12-21T20:00:00Z');

// Korey's 10K run power 5×6 on Dec 21: warm-up, 5 × 6 min at 209 W with 2-min walks, heart rate lagging the power.
const sec = (parts) => parts.flatMap(([m, x]) => Array(m * 60).fill(x));
const P = [[17, 145], ...Array.from({ length: 5 }, () => [[6, 209], [2, 135]]).flat(), [3, 135]], p = sec(P);
const lag = (goal) => { let h = 92; return goal.map((g) => (h += (g - h) / 35)); };
const hr = lag(sec(P.map(([m, w]) => [m, w > 200 ? 130 : w > 140 ? 105 : 108])));
const reps = RP.repsOf(p, hr, 209);
ok(reps.length === 5 && reps.every((r) => Math.abs(r.secs - 360) <= 12 && Math.abs(r.p - 209) <= 3), `five reps found (${reps.map((r) => `${r.secs}s ${r.p}W ${r.hr}`).join(' · ')})`);
const whole = Math.round(hr.reduce((a, b) => a + b) / hr.length), room = RP.roomOf(reps, { cp: 209, hrMax: 180 });
ok(whole < 121 && room.hr >= 128 && room.hr <= 131, `whole-run average ${whole}, but the work intervals settled at ${room.hr}`);
ok(room.room >= 25, `about ${room.room} beats of room (usual ${room.usual})`);
ok(RP.roomOf(RP.repsOf(sec([[10, 150], [34, 192], [5, 150]]), sec([[10, 135], [34, 155], [5, 145]]), 209), { cp: 209, hrMax: 180 }).room < 10, 'Dec 13 (192 W at 155): no room claimed');
ok(RP.roomOf(RP.repsOf(sec([[10, 150], [2, 220], [3, 150], [2, 220]]), sec([[17, 120]]), 209), { cp: 209, hrMax: 180 }) === null, 'short reps say nothing about heart rate');
ok(RP.repsOf(sec([[50, 155]]), sec([[50, 130]]), 209).length === 0, 'an easy run has no work intervals');
{ const d = [...p]; for (let i = 1100; i < 1105; i++) d[i] = 0; ok(RP.repsOf(d, hr, 209).length === 5, 'a 5-second sensor dropout doesn’t split a rep'); }

// How it went goes by the intervals.
const x = { sport: 'run', cat: 'Threshold', secs: 3610, power: 174, ref: 209, avgHr: 118, hrMax: 180, comp: 95, under: 3, over: 2, drift: 3.2, rep: room, feel: 'good', state: { net: 1, bias: 0 } };
const an = analyse(x);
ok(/Work intervals: 20[89] W \(100% of CP\) at 1\d\d bpm once settled — about \d+ beats below/.test(an.text), an.text);
ok(an.vote === 1 && /work intervals settled at only/.test(an.matchText), an.matchText);
ok(!/Work intervals/.test(analyse({ ...x, rep: null }).text), 'no intervals: nothing said about them');
ok(numbersOf({ comp: 40, under: 60, over: 0, room: 30 }).how === 'struggle', 'missing the target is still a struggle, however low the heart rate');
ok(voteOf({ sport: 'run', feel: 'good', int: 'hard', comp: 80, drift: 4, reVs: 1.3, room: 20 }) === 1, 'a high whole-run cost doesn’t outvote cheap work intervals');

// Steps.
const e = (d, feel, o = {}) => ({ sport: 'run', int: 'hard', feel, at: now - d * DAY, comp: 85, under: 8, over: 7, drift: 4, name: '10K run power 5×6', ...o });
const step = (fb, o = {}) => RP.runStep(fb, { now, numbers: numbersOf, room: (y) => y.room ?? null, ...o });
ok(step([]).step === 0, 'nothing rated: no step');
ok(step([e(1, 'good', { room: 29 })]).step === 1, 'one good run with room → a step');
ok(step([e(8, 'good'), e(4, 'good')]).step === 1 && step([e(4, 'good')]).step === 0, 'two good runs → a step');
ok(step([e(8, 'hard'), e(4, 'hard')]).step === 1, 'hard sessions that felt hard and held up still move on');
ok(step([e(8, 'hard', { rpe: 9 }), e(4, 'hard', { rpe: 9 })]).v === 0 && step([e(12, 'easy'), e(4, 'hard', { rpe: 10 })]).v === 0.5 && step([e(8, 'hard', { rpe: 7 }), e(4, 'hard', { rpe: 8 })]).step === 1, 'a 9 holds, a 10 takes a little back, 7–8 moves on');
ok(step([e(8, 'hard', { int: 'mod' }), e(4, 'hard', { int: 'mod' })]).step === 0, 'a race-pace run that felt hard holds');
ok(step([e(12, 'easy'), e(8, 'easy'), e(4, 'fail')]).step === 1, 'couldn’t finish → a step back');
ok(step([e(12, 'easy'), e(8, 'easy'), e(4, 'good', { comp: 30, under: 65, over: 5 })]).step === 1, 'well under target → a step back, whatever was said');
const many = Array.from({ length: 8 }, (_, i) => e(30 - i * 3.5, 'easy'));
ok(step(many).step === 4 && step(many, { mode: 'standard' }).step === 2 && step(many, { mode: 'conservative' }).step === 0, 'capped at 4 / 2 / 0 by the Push setting');
ok(step(many, { since: now - 5 * DAY }).step === 0 || step(many, { since: now - 5 * DAY }).n === 0, 'a new CP starts again');
ok(step([e(24, 'easy'), e(20, 'easy')]).step === 1, 'two weeks without a quality run → a step back');
ok(step([e(3, 'easy', { int: 'easy' }), e(2, 'easy', { sport: 'bike' }), e(1, 'easy', { name: 'CP test 3/9' })]).n === 0, 'easy runs, rides and tests don’t count');

// What a step does to the workouts.
const work = (w, lab = /run power|Interval|Threshold/) => w.steps.filter((s) => lab.test(s.label)), top = (w) => Math.max(...work(w).map((s) => s.p));
const mins = (w) => Math.round(compile(w, 200).total / 60);
const o = (runStep, wk = 5, r = '10k', more = {}) => ({ raceType: r, ramp: T.rampOf(wk, r), runStep, ...more });
const r = [0, 1, 2, 3, 4].map((n) => T.resolve('tri:run-race:60', o(n)));
ok(r.every((w, i) => Math.abs(top(w) - top(r[0]) - i * 0.01) < 1e-6), `10K race run: ${r.map((w) => `${w.name} @ ${top(w)}`).join(' → ')}`);
ok(work(r[1]).length === work(r[0]).length && work(r[2]).length === work(r[0]).length + 1, 'one more rep from step 2');
ok(top(T.resolve('tri:run-race:60', o(4, 5, '10k', { bias: { run: 1 } }))) - top(r[0]) <= 0.0401, 'steps and feedback together: at most +4%');
ok(JSON.stringify(T.resolve('tri:run-race:60:up', o(2)).steps) === JSON.stringify(r[2].steps), 'the green-day rep and the step’s rep don’t stack');
ok(work(T.resolve('tri:run-race:60:up', o(0))).length === work(r[0]).length + 1, 'green day: one more rep');
ok(JSON.stringify(T.resolve('tri:run-race:60:ease', o(4)).steps) === JSON.stringify(T.resolve('tri:run-race:60:ease', o(0)).steps), 'eased by the guard: no steps on top');
for (const [wk, race] of [[0.9, '10k'], [0.4, '10k'], [2, '703'], [2, 'marathon']]) for (const up of ['', ':up']) ok(work(T.resolve('tri:run-race:40' + up, o(4, wk, race))).length === work(T.resolve('tri:run-race:40', o(0, wk, race))).length, `${race} ${wk} weeks out (${T.rampOf(wk, race).phase}): no extra reps${up}`);
let bad = 0;
for (const race of ['5k', '10k', 'half', 'marathon', '703', 'olympic', 'sprint', 'ironman']) for (const wk of [30, 14, 9, 5]) for (const id of ['run-race:60', 'run-int:50', 'run-race:60:up', 'run-int:50:up']) {
  const a = T.resolve(`tri:${id.replace(':up', '')}`, o(0, wk, race)), b = T.resolve(`tri:${id}`, o(4, wk, race));
  const over = b.steps.filter((s) => s.p >= 1.02 && !s.p2).reduce((t, s) => t + s.d / 60, 0);
  if (mins(b) > mins(a) + 25 || b.steps.some((s) => !(s.d > 0) || s.p > 1.12) || (/VO2/.test(b.name) && over > 24)) { bad++; console.log('  ', race, wk, id, a.name, mins(a), '→', b.name, mins(b), top(b)); }
}
ok(!bad, 'every race and phase at step 4: at most one rep longer, no target over 112% CP, VO2 at most 24 min');

// The CP test.
const t = resolveRun('rx:cptest');
ok(t.test === 'cp' && mins(t) >= 48 && mins(t) <= 56 && classify({ sport: 'run', name: t.name, cat: t.cat, w: t, summary: { secs: 3100 } }).int, `CP test ${mins(t)} min, counted as a hard session`);
const tp = CP_TEST.steps.flatMap((s) => Array(Math.round(s.d)).fill(Math.round(s.p * 209))).map((w, i, l) => w);
let at = 0; for (const s of CP_TEST.steps) { if (/3 min/.test(s.label)) tp.fill(265, at, at + s.d); if (/9 min/.test(s.label)) tp.fill(238, at, at + s.d); at += s.d; }
const facts = runFacts({ time: tp.map((_, i) => i), watts: tp, hr: tp.map(() => 150), v: tp.map(() => 2.5) }, 209);
const est = estimateCp([{ id: 'a', at: now - 3600e3, name: 'CP test 3/9', secs: tp.length, stryd: true, ...facts }], { cp: 209 }, { now });
ok(est.method === 'test' && est.cp > 215 && est.ready, `a real test moves CP: 209 → ${est.cp} (${est.basis})`);
const R = (d, rm) => ({ at: now - d * DAY, p: 209, pct: 100, hr: 160 - rm, room: rm });
ok(!RP.testDue({ now, rooms: [R(0, 29), R(11, 2)] })?.strong, 'one very cheap session says nothing: the watch misreads too');
ok(!RP.testDue({ now, rooms: [R(0, 12), R(3, 2)], tests: [now - 60 * DAY] })?.strong && RP.testDue({ now, rooms: [R(0, 12), R(3, 14)] }).strong, 'a small gap needs a second session');
ok(RP.testDue({ now, tests: [now - 50 * DAY], rooms: [] }) === null && /8 weeks/.test(RP.testDue({ now, tests: [now - 57 * DAY] }).why), 'eight weeks after the last test it’s due again');
ok(RP.testDue({ now, tests: [now - 5 * DAY], signal: { dir: 'test', why: 'abc' } })?.why === 'abc', 'the hard runs ask for one: told why');
ok(/7% more power/.test(RP.testDue({ now, tests: [now - 9 * DAY], trend: { real: true, pct: 0.07 } })?.why) && !RP.testDue({ now, tests: [now - 9 * DAY], trend: { real: true, pct: 0.07 }, signal: { dir: 'tired' } }) && !RP.testDue({ now, tests: [now - 9 * DAY], trend: { real: true, pct: 0.04 } }), 'a big gain on easy runs asks for one; a small one, or a tired runner, doesn’t');
ok(!RP.testDue({ now, tests: [now - 9 * DAY], rooms: [R(0, 12), R(3, 14)], signal: { usual: true } }), 'his own usual heart rate is known: the textbook one is left out');
{ const own = { at: (w) => 154 + 0.4 * (w - 212) }, a = RP.roomOf(reps, { cp: 209, hrMax: 180, own }), b = RP.roomOf(reps.map((x) => ({ ...x, hr: 143 })), { cp: 209, hrMax: 180, own }); ok(a.room === null && a.misread >= 20 && b.room >= 9 && b.room <= 12, `Dec 21 again, against his own usual: ${a.misread} beats under is a misread, 10 under is room`);
  const t = analyse({ sport: 'run', cat: 'Threshold', secs: 3610, power: 174, ref: 209, avgHr: 118, hrMax: 180, comp: 95, under: 3, over: 2, drift: 3.2, reVs: 0.6, rep: a, feel: 'good', state: { net: 1, bias: 0 } }); ok(/likely misread/.test(t.text) && !/lower than usual/.test(t.text + t.matchText) && t.vote <= 0.5, 'and it earns nothing: ' + t.text.slice(-150)); }
ok(step([e(4, 'good')], { since: now - 5 * DAY, start: 3 }).step === 3 && step([], { since: now - 20 * DAY, start: 3 }).step === 2 && step([], { since: now - 5 * DAY, start: 3, mode: 'standard' }).step === 2, 'steps carried over a raise count on, fade after two weeks off, and keep to the Push setting');
ok(RP.testDue({ now, rooms: [R(0, 29)], phase: 'taper' }) === null, 'never in the taper');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
