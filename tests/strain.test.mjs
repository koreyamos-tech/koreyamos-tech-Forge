// node tests/strain.test.mjs
import * as S from '../js/strain.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

ok(S.strainOf(0) === 0 && S.strainOf(100) === 14 && S.strainOf(1e6) === 21, `scale: 0 → 0, 100 → ${S.strainOf(100)}, huge → 21`);
ok(Math.abs(S.loadOf(S.strainOf(60)) - 60) < 1, 'loadOf is the inverse');
const hr = S.hrLoad(60, 150, 55, 185);
ok(hr > 50 && hr < 110, `an hour at 150 bpm ≈ a solid aerobic session (${hr.toFixed(0)})`);
ok(S.hrLoad(60, 120, 55, 185) < hr, 'lower heart rate → less load');

const ride = S.workoutLoad({ sport: 'bike', secs: 3600, powerTss: 80 });
const rideHr = S.workoutLoad({ sport: 'bike', secs: 3600, powerTss: 80, avgHr: 150 });
ok(ride.load === 80 && ride.how === 'power', 'power only → its TSS');
ok(rideHr.how === 'power + heart rate' && rideHr.load !== 80, `power + heart rate averaged (${rideHr.load})`);
const lift = S.workoutLoad({ sport: 'strength', secs: 2700, sets: 20, volume: 15000 });
ok(lift.load > 45 && lift.load < 65, `20 sets, 15k lb ≈ a hard session (${lift.load}, ${lift.how})`);
ok(S.workoutLoad({ sport: 'strength', secs: 2700, sets: 20, volume: 15000, avgHr: 120 }).load > lift.load, 'heart rate adds to a lift');
ok(S.workoutLoad({ sport: 'strength', secs: 2700, sets: 20, volume: 20000 }).load > lift.load, 'more weight × reps → more strain');
ok(S.workoutLoad({ sport: 'strength', secs: 2400, volume: 12000 }).load === 42, 'Tonal without sets uses pounds lifted');
const base = { sport: 'run', secs: 2400, powerTss: 45 };
ok(S.workoutLoad({ ...base, feel: 'hard' }).load > S.workoutLoad({ ...base, feel: 'good' }).load && S.workoutLoad({ ...base, feel: 'easy' }).load < 45, 'how it felt moves strain');
ok(S.workoutLoad({ sport: 'swim', secs: 1200 }).load === 18, 'swim with nothing measured → time');

const g = S.target({ planned: 100, readiness: { score: 80, status: 'green' } });
const a = S.target({ planned: 100, readiness: { score: 55, status: 'amber' } });
const r = S.target({ planned: 100, readiness: { score: 40, status: 'red' } });
const ill = S.target({ planned: 100, readiness: { score: 45, status: 'red', ill: true } });
ok(g.mid > a.mid && a.mid > r.mid && r.mid > ill.mid, `readiness sets the target: green ${g.mid}, amber ${a.mid}, red ${r.mid}, ill ${ill.mid}`);
ok(g.hi - g.lo === 2, 'band is ±1');
ok(S.target({ planned: 0 }).mid === 6, 'rest day target 6');

const d = S.day({ planned: 100, readiness: { score: 80, status: 'green' }, workouts: [
  { at: 1, sport: 'bike', secs: 3600, powerTss: 70, name: 'Ride' }, { at: 2, sport: 'strength', secs: 2700, sets: 16, volume: 12000, name: 'Gym', feel: 'hard' }] });
ok(d.rows.length === 2 && d.rows[0].adds > d.rows[1].adds, `each workout adds less as strain climbs (${d.rows.map((x) => x.adds).join(', ')})`);
ok(Math.abs(d.rows.reduce((t, x) => t + x.adds, 0) - d.strain) < 0.15, 'contributions add up to the day');
ok(['under', 'in', 'over'].includes(d.standing.state), 'standing: ' + d.standing.text);
ok(S.standing(5, { lo: 12, hi: 14 }).need > 0 && S.standing(13, { lo: 12, hi: 14 }).state === 'in' && S.standing(17, { lo: 12, hi: 14 }).state === 'over', 'standing under / in / over');

// Relative effort: heart-rate load vs the power load, against his usual.
{
  const hb = { rest: 55, max: 185 };
  const steady = S.relativeEffort({ secs: 3600, avgHr: 135, powerTss: 50 }, hb);
  console.log('  relative effort, hour at 135 bpm / 50 TSS:', steady);
  ok(steady && steady.re > 30 && steady.re < 80, 'an endurance hour scores like its TSS');
  const usual = steady.ratio;
  ok(S.relativeEffort({ secs: 3600, avgHr: 135, powerTss: 50 }, { ...hb, usual }).k === 'ok', 'same watts, same heart rate → as usual');
  const hard = S.relativeEffort({ secs: 3600, avgHr: 150, powerTss: 50 }, { ...hb, usual });
  ok(hard.k === 'high' && hard.vs > 1.2, `same watts at +15 bpm → effort high (${hard.vs}× usual)`);
  const easy = S.relativeEffort({ secs: 3600, avgHr: 125, powerTss: 50 }, { ...hb, usual });
  ok(easy.k === 'low', `same watts at −10 bpm → room to push (${easy.vs}× usual)`);
  ok(S.relativeEffort({ secs: 3600, avgHr: 140 }, hb).k === 'hr', 'no power → heart-rate score only, no adjustment');
  ok(S.relativeEffort({ secs: 300, avgHr: 140, powerTss: 5 }, hb) === null, 'under 10 min → no score');
  const first = S.relativeEffort({ secs: 3600, avgHr: 150, powerTss: 55 }, hb);
  ok(first.k === 'new' && first.vs == null, 'no baseline yet → score shown, not judged (no vs, so no nudge)');
  ok(Math.abs(first.intensity - Math.sqrt(0.55)) < 0.01, `intensity from TSS per hour (${first.intensity})`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
