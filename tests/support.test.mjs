// The bike on a run-race week (js/support.js). Run: node tests/support.test.mjs
import { supportRide, supportZone } from '../js/support.js';

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const free = { status: 'green', phase: 'specific', guard: { act: 'ok', why: '' }, push: 'aggressive', daysToRace: 40 };

let r = supportRide(free);
ok(r.kind === 'hard' && r.zone === 'Sweet Spot' && r.mins === 60, `green, no hard run either side: a harder ride (${r.zone} ${r.mins})`);
ok(supportRide({ ...free, hitch: true }).mins === 45, 'offshore it is 45 min');
ok(supportRide({ ...free, phase: 'build' }).zone === 'VO2 Max' && supportZone('half', 'build') === 'Threshold' && supportZone('10k', 'base') === 'Sweet Spot', 'zone follows the phase and the race');
r = supportRide({ ...free, ranHard: 'yesterday', hardNext: 'race-pace run' });
ok(r.kind === 'easy' && r.mins === 60 && /You ran hard yesterday and tomorrow is your race-pace run/.test(r.why), `between two hard runs: easy, and says why (${r.why.slice(0, 70)}…)`);
ok(supportRide({ ...free, ranHard: 'yesterday' }).kind === 'easy' && supportRide({ ...free, hardNext: 'run intervals' }).kind === 'easy', 'the day after or before a hard run: easy even on green');
ok(supportRide({ ...free, status: 'amber', hardNext: 'run intervals' }).mins === 60, 'amber next to a hard run: 60 min easy too');
r = supportRide({ ...free, hardToday: 'race-pace run' });
ok(r.kind === 'easy' && /Your race-pace run is today too — run first/.test(r.why), 'a key run still to do today: easy, run first');
r = supportRide({ ...free, rodeHard: true });
ok(r.kind === 'steady' && /already did this week’s hard ride/.test(r.why), 'one hard ride a week');
ok(/^You picked a hard day/.test(supportRide({ ...free, picked: true }).why) && /^You picked an easy day/.test(supportRide({ ...free, status: 'red', picked: true }).why), 'your own pick is called that, not recovery');
ok(/^Race day/.test(supportRide({ ...free, daysToRace: 0 }).why), 'race day: only a warm-up or cool-down spin');
ok(supportRide({ ...free, status: 'amber' }).kind === 'steady', 'amber: steady, not hard');
ok(supportRide({ ...free, status: null }).kind === 'steady', 'no recovery reading: steady');
r = supportRide({ ...free, status: 'red' });
ok(r.kind === 'spin' && r.mins === 40, 'red: 40-min spin');
ok(supportRide({ ...free, phase: 'taper' }).kind === 'steady', 'taper: nothing hard on the bike');
ok(supportRide({ ...free, daysToRace: 3 }).kind === 'spin' && /rather rest/.test(supportRide({ ...free, daysToRace: 1 }).why), 'race week: spins; the day before, optional');
ok(supportRide({ ...free, daysToRace: -3 }).kind === 'hard', 'a race that has passed changes nothing');
ok(supportRide({ ...free, guard: { act: 'ease', why: 'You did VO2 intervals on the bike yesterday.' } }).kind === 'steady', 'the hard-session guard can hold it back');
ok(supportRide({ ...free, guard: { act: 'cap', why: '' } }).kind === 'hard', 'a cap still leaves the productive version');
ok(supportRide({ ...free, longNext: 110 }).kind === 'steady' && supportRide({ ...free, longNext: 75 }).kind === 'hard', 'steady the day before a really long run');
ok(supportRide({ ...free, push: 'conservative' }).kind === 'steady', 'Conservative: never hard');
r = supportRide({ ...free, extend: 90 });
ok(r.kind === 'steady' && r.mins === 90 && /long run you missed/.test(r.why), 'carries a missed long run: 90 min easy');
ok(supportRide({ ...free, extend: 90, status: 'red' }).kind === 'spin', '… but not on a red day');
r = supportRide({ ...free, afterRace: { k: 2, n: 3, legs: true, name: '10K', back: 'Wednesday' } });
ok(r.kind === 'spin' && /Day 2 after your 10K/.test(r.why) && /back Wednesday/.test(r.why), 'the days after a race: an easy spin, even on a green day');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
if (fails) process.exit(1);
