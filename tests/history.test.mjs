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
