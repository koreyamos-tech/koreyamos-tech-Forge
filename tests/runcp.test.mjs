// node tests/runcp.test.mjs — run CP kept current from training (js/runcp.js).
import assert from 'node:assert/strict';
import * as R from '../js/runcp.js';
const DAY = 864e5, NOW = Date.UTC(2026, 11, 20, 12);
const CP = 250, TAU = 60;
// A run as 1 Hz arrays: warm-up, an optional all-out piece, steady running at `steady` W with heart rate from a line.
function run(daysAgo, { mins = 45, steady = 200, hrAt = (p) => 100 + p * 0.25, hard = null, name = 'Run' } = {}) {
  const p = [], hr = [], v = [];
  for (let t = 0; t < mins * 60; t++) {
    let w = t < 300 ? 150 : steady;
    if (hard && t >= 300 && t < 300 + hard) w = Math.round(R.powerFor(hard, CP, TAU));
    p.push(w + ((t * 7) % 5) - 2); hr.push(Math.round(hrAt(w))); v.push(w / 75);
  }
  const time = p.map((_, i) => i);
  return { id: name + daysAgo + (hard || ''), at: NOW - daysAgo * DAY, name, secs: mins * 60, ...R.runFacts({ time, watts: p, hr, v }) };
}

// perSecond: samples 2 s apart fill both seconds; a gap over 5 s is a stop (0).
assert.deepEqual(R.perSecond([0, 2, 4, 20], [100, 200, 300, 400]), [100, 100, 200, 200, 300, ...new Array(15).fill(0), 400]);
// trackFacts: speed from distance, missing power = 0.
const rows = Array.from({ length: 1200 }, (_, t) => [t, t * 3, t === 50 ? -1 : 240, 150, 170, 0]);
const tf = R.trackFacts(rows);
assert.equal(tf.mmp[600], 240);
assert.ok(tf.blocks.length >= 1 && Math.abs(tf.blocks[0].v - 3) < 0.01, 'speed from distance');

// 1) Hard efforts in the last 6 weeks (3 min + 9 min all-out) → CP measured, CP 230 rises (within 15%).
{
  const runs = [run(3, { hard: 180 }), run(10, { hard: 540 }), run(14), run(20)];
  const res = R.estimateCp(runs, { cp: 230 }, { now: NOW });
  assert.equal(res.method, 'test');
  assert.ok(Math.abs(res.cp - CP) <= 4, `hard efforts → ~${CP}: ${res.cp}`);
  assert.ok(res.ready && res.change > 0);
  assert.ok(Math.abs(res.tau - TAU) <= 10, 'W′ in seconds of CP: ' + res.tau);
}
// 2) A named CP test (3/9) wins.
{
  const t = run(5, { name: 'CP test 3/9', hard: 180 });
  const nine = run(5, { hard: 540 });
  t.mmp = { ...nine.mmp, 180: t.mmp[180] };
  const res = R.estimateCp([t, run(12), run(18)], { cp: 240 }, { now: NOW });
  assert.equal(res.method, 'test'); assert.equal(res.confidence, 0.9);
  assert.ok(/CP test/.test(res.basis), res.basis);
}
// 3) Heart-rate trend: same heart rate, more power than at the anchor → up, at most 3% per update.
{
  const anchor = { cp: 240, at: NOW - 40 * DAY, pref: 190, why: 'start' };
  const fitter = (d) => run(d, { steady: 200, hrAt: (p) => 100 + (p - 15) * 0.25 });   // ~15 W more at the same HR
  const res = R.estimateCp([fitter(2), fitter(6), fitter(11)], { cp: 240, anchor }, { now: NOW });
  assert.equal(res.method, 'hr');
  assert.ok(res.change > 0 && res.cp <= Math.round(240 * 1.03), 'hr: capped at +3%: ' + res.cp);
  assert.ok(res.rec > 190, 'rec exposed: ' + res.rec);
  // Applied once, then not again within 5 days.
  const a = R.applyEstimate({ cp: 240, anchor }, res, NOW);
  assert.ok(a.changed && a.state.cp === res.cp && a.state.log[0].auto);
  const res2 = R.estimateCp([fitter(2), fitter(6), fitter(11)], a.state, { now: NOW + DAY });
  assert.equal(R.applyEstimate(a.state, res2, NOW + DAY).changed, false, 'no second heart-rate move within 5 days');
}
// 4) Not enough data → says what it needs, no change.
{
  const res = R.estimateCp([run(4)], { cp: 240 }, { now: NOW });
  assert.equal(res.ready, false); assert.ok(res.need);
  assert.equal(R.estimateCp([], { cp: 240 }, { now: NOW }).need.length > 0, true);
}
// 5) A long steady effort proves a floor: 40 min at 255 W → CP ≥ ~246 from 230.
{
  const res = R.estimateCp([run(3, { mins: 50, steady: 255 })], { cp: 230 }, { now: NOW });
  assert.equal(res.method, 'floor'); assert.ok(res.cp >= 240 && res.cp <= 255, 'floor: ' + res.cp);
}
// 6) Predictions: longer races are slower per km and at a lower share of CP.
{
  const p5 = R.predict(5000, { cp: 250, kg: 75, re: 1 }), pm = R.predict(42195, { cp: 250, kg: 75, re: 1 });
  assert.ok(p5.secs > 900 && p5.secs < 1800, '5K ' + p5.secs);
  assert.ok(pm.secs / 42.195 > p5.secs / 5 && pm.pct < p5.pct);
}
console.log('runcp tests passed');
