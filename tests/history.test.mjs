import assert from 'node:assert/strict';
import * as H from '../js/history.js';

const race = { short: '70.3', sports: ['swim', 'bike', 'run'], dist: { swim: 1900, bike: 90000, run: 21100 } };
const ride = (np, mins = 60) => ({ sport: 'bike', summary: { np, secs: mins * 60 } });

// Intensity → effect
assert.equal(H.effectOf(ride(130), { ftp: 200, race }).label, 'Endurance');
assert.equal(H.effectOf(ride(130, 150), { ftp: 200, race }).label, 'Long endurance');
assert.match(H.effectOf(ride(130, 150), { ftp: 200, race }).why, /90 km bike/);
assert.equal(H.effectOf(ride(160), { ftp: 200, race }).label, 'Tempo · race effort');
assert.equal(H.effectOf(ride(185), { ftp: 200, race }).label, 'Threshold');
assert.equal(H.effectOf(ride(210), { ftp: 200, race }).label, 'VO2 max');
assert.equal(H.effectOf(ride(100), { ftp: 200, race }).label, 'Recovery');
// Run uses CP
assert.equal(H.effectOf({ sport: 'run', summary: { avgPower: 240, secs: 3000 } }, { cp: 250, race }).label, 'Threshold');
assert.match(H.effectOf({ sport: 'run', summary: { avgPower: 240, secs: 3000 } }, { cp: 250, race }).why, /CP/);
// No power: zone, then heart rate
assert.equal(H.effectOf({ sport: 'bike', summary: { secs: 3600, cyc: { zone: 'Sweet Spot' } } }, { ftp: 200, race }).label, 'Threshold');
assert.equal(H.intensityOf({ sport: 'run', summary: { avgHr: 120, secs: 1800 } }, { rest: 55, max: 185 }).from, 'heart rate');
// Strength by muscles
assert.equal(H.effectOf({ source: 'gym', muscleSets: { Quads: 6, Glutes: 4, Back: 2 } }, { race }).label, 'Leg strength');
assert.equal(H.effectOf({ source: 'gym', muscleSets: { Back: 6, Chest: 4, Quads: 1 } }, { race }).label, 'Upper-body strength');
assert.equal(H.effectOf({ sport: 'strength' }, { race }).label, 'Strength');
// Bike for a run race
assert.match(H.effectOf(ride(150), { ftp: 200, race: { short: '10K', sports: ['run'], dist: { run: 10000 } } }).why, /without running impact/);
// Swim
assert.match(H.effectOf({ sport: 'swim', summary: { secs: 1800 } }, { race }).why, /1\.9 km swim/);

// Fitness gain ≈ load/42.5, fatigue ≈ load/7.5
const g = H.gainOf(100);
assert.ok(g.fitness > 2.2 && g.fitness < 2.5, 'fitness ' + g.fitness);
assert.ok(g.fatigue > 12 && g.fatigue < 14, 'fatigue ' + g.fatigue);

// Week start (Monday)
assert.equal(H.weekStart('2026-12-19'), '2026-12-14');   // Saturday → Monday
assert.equal(H.weekStart('2026-12-14'), '2026-12-14');
assert.equal(H.weekStart('2026-12-20'), '2026-12-14');   // Sunday → same week

const w = H.weekSummary([{ sport: 'run', secs: 1800, load: 40, planned: true }, { sport: 'strength', secs: 2400, load: 30, planned: false }], 3);
assert.deepEqual([w.sessions, w.done, w.planned, w.secs, w.load], [2, 1, 3, 4200, 70]);

console.log('history tests passed');

// ---- which workout it was
{
  const lib = [{ id: 'r-thr', name: 'Threshold 3×8', sport: 'run' }];
  const o = { byId: (id) => lib.find((w) => w.id === id) || null, byName: (n) => lib.find((w) => w.name === n) || null };
  const planned = { id: 'tri:brick', name: '70.3 brick run' };
  // New payload: id wins, also over a stale name
  // New payload: id + matching name → that workout
  assert.deepEqual(H.runIdentity({ workoutId: 'r-thr', name: 'Threshold 3×8' }, o), { name: 'Threshold 3×8', w: lib[0], free: false, fromPlan: false });
  assert.equal(H.runIdentity({ workoutId: 'r-thr' }, o).w, lib[0]);
  // An ":auto" id that now resolves to another workout: the payload's name stands, without the other one's steps
  const auto = { byId: () => ({ id: 'tri:run-long:auto', name: '70.3 long run 1 h 30' }), byName: () => null };
  assert.deepEqual(H.runIdentity({ workoutId: 'tri:run-long:auto', name: '70.3 long run 1 h 20' }, auto), { name: '70.3 long run 1 h 20', w: null, free: false, fromPlan: false });
  assert.equal(H.runIdentity({ workoutId: 'r-free', name: 'Free run' }, o).free, true);
  // Unknown id → its name
  assert.equal(H.runIdentity({ workoutId: 'gone', name: 'Old workout' }, o).name, 'Old workout');
  assert.equal(H.runIdentity({ workoutId: 'gone', name: 'Old workout' }, o).w, null);
  // Old payloads: "Run" = free run, never the planned one; a real name → library by name
  for (const n of ['Run', 'Free run', 'Just run']) assert.deepEqual(H.runIdentity({ name: n }, { ...o, planned }), { name: 'Free run', w: null, free: true, fromPlan: false });
  assert.equal(H.runIdentity({ name: 'Threshold 3×8' }, o).w, lib[0]);
  assert.equal(H.runIdentity({ name: '70.3 brick run' }, { ...o, planned }).w, planned);
  assert.equal(H.runIdentity({ name: '70.3 brick run' }, { ...o, planned }).fromPlan, false);
  // Recovered / nameless: the planned workout, flagged; nothing planned → "Watch run"
  assert.deepEqual(H.runIdentity({ name: 'Watch run' }, { ...o, planned }), { name: '70.3 brick run', w: planned, free: false, fromPlan: true });
  assert.equal(H.runIdentity({}, { ...o, planned }).fromPlan, true);
  assert.deepEqual(H.runIdentity({ name: 'Watch run' }, o), { name: 'Watch run', w: null, free: false, fromPlan: false });
  assert.equal(H.runIdentity(null).name, 'Watch run');

  // Strength: exercises in one line (warm-ups and empty sets left out)
  const sess = { blocks: [{ items: [
    { ex: 'sq', done: [{ warmup: true, reps: 8, w: 95 }, { reps: 5, w: 185 }, { reps: 5, w: 185 }, { reps: 5, w: 185 }] },
    { ex: 'rdl', done: [{ reps: 8, w: 135 }, { reps: 6, w: 135 }, null] },
    { ex: 'skip', done: [] }] }, { items: [{ ex: 'plank', done: [{ reps: 1 }] }] }] };
  const nm = (id) => ({ sq: 'Back squat', rdl: 'RDL' })[id];
  assert.equal(H.liftLine(sess, nm), 'Back squat 3×5 · RDL 2×6–8 · plank 1×1');
  assert.equal(H.liftLine(sess, nm, 2), 'Back squat 3×5 · RDL 2×6–8 · +1 more');
  assert.equal(H.liftLine(null), '');

  // Steps in one line
  const S = (min, label) => ({ d: min * 60, label });
  assert.equal(H.stepsLine([S(6, 'Warm-up'), S(4, 'Warm-up'), S(10, 'Threshold'), S(5, 'Recover'), S(10, 'Threshold'), S(5, 'Recover'), S(10, 'Threshold'), S(5, 'Cool-down')]),
    'Warm-up 10 min · 3 × 10 min Threshold (5 min recover) · Cool-down 5 min');
  assert.equal(H.stepsLine([S(10, 'Warm-up'), S(8, 'Threshold'), S(2, 'Easy'), S(8, 'Threshold'), S(2, 'Easy'), S(5, 'Cool-down')]), 'Warm-up 10 min · 2 × 8 min Threshold (2 min easy) · Cool-down 5 min');
  assert.equal(H.stepsLine([S(5, 'Warm-up'), S(30, 'Easy'), S(5, 'Cool-down')]), 'Warm-up 5 min · Easy 30 min · Cool-down 5 min');
  assert.equal(H.stepsLine([{ d: 20, label: 'Stride' }, { d: 60, label: 'Jog' }, { d: 20, label: 'Stride' }, { d: 60, label: 'Jog' }]), '2 × 20 s Stride (1 min jog)');
  assert.equal(H.stepsLine([]), '');
  assert.equal(H.stepsLine(Array.from({ length: 9 }, (_, i) => S(1, 'Ramp ' + i)), 3), 'Ramp 0 1 min · Ramp 1 1 min · Ramp 2 1 min · +6 more');
}
// The workout's own zone decides the effect when it is known; measured power only when it isn't.
{
  const thr = { sport: 'run', summary: { avgPower: 236, secs: 2700 } };   // 0.98 of CP on average
  assert.equal(H.effectOf(thr, { cp: 240, race }).label, 'VO2 max');
  assert.equal(H.effectOf({ ...thr, planCat: 'Threshold' }, { cp: 240, race }).label, 'Threshold');
  assert.equal(H.intensityOf({ ...thr, planCat: 'Threshold' }, { cp: 240 }).from, 'workout');
  assert.equal(H.effectOf({ sport: 'bike', planCat: 'VO2 Max', summary: { np: 150, secs: 3000 } }, { ftp: 200, race }).label, 'VO2 max');
  assert.equal(H.effectOf({ sport: 'bike', planCat: 'Endurance', summary: { np: 190, secs: 3600 } }, { ftp: 200, race }).label, 'Endurance');
  // A category with no zone (a test) falls back to what was measured
  assert.equal(H.effectOf({ sport: 'bike', planCat: 'Test', summary: { np: 185, secs: 1800 } }, { ftp: 200, race }).label, 'Threshold');
}
console.log('history: workout identity ok');
