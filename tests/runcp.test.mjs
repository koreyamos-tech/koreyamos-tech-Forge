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
// 3) Heart-rate trend: same heart rate, more power than at the anchor → up, at most 3% per update; suggested, not applied.
const base = (d, steady = 200) => run(d, { steady, hrAt: (p) => 100 + p * 0.25 });
const fitter = (d, steady = 200) => run(d, { steady, hrAt: (p) => 100 + (p - 15) * 0.25 });   // ~15 W more at the same HR
{
  // Where Forge started, 40 days ago, from the runs before it.
  const old = [base(41), base(44), base(47), base(50), base(53)];
  const start = R.estimateCp(old, { cp: 240 }, { now: NOW - 40 * DAY });
  assert.ok(start.anchor && start.anchor.refHr && start.anchor.slope, 'start anchor keeps its heart-rate reference');
  const st = { anchor: start.anchor };
  const runs = [...old, fitter(2), fitter(5), fitter(8), fitter(11), fitter(14)];
  const res = R.estimateCp(runs, { cp: 240, ...st }, { now: NOW });
  assert.equal(res.method, 'hr');
  assert.ok(res.change > 0 && res.cp <= Math.round(240 * 1.03), 'hr: capped at +3%: ' + res.cp);
  assert.ok(res.rec > 190, 'rec exposed: ' + res.rec);
  assert.ok(R.shouldSuggest(st, res, 240, NOW));
  // Accepted: logged, anchor kept (heart-rate changes don't re-base), and no second one within 5 days.
  const a = R.acceptEstimate(st, res, 240, NOW);
  assert.equal(a.log[0].to, res.cp); assert.equal(a.anchor.at, start.anchor.at); assert.equal(a.since, NOW);
  const res2 = R.estimateCp(runs, { cp: res.cp, ...a }, { now: NOW + DAY });
  assert.equal(res2.ready, false, 'no second heart-rate change within 5 days');
  // After 5 days the rest of the gap (capped again) may come; it measures from the same anchor, so it doesn't overshoot.
  const res3 = R.estimateCp(runs, { cp: res.cp, ...a }, { now: NOW + 6 * DAY });
  assert.ok(res3.cp <= Math.round(240 * 1.08) + 1, 'never past the anchor × 1.08: ' + res3.cp);
  // Undo: CP, anchor and since back; that number set aside for 14 days.
  const u = R.undoChange(a, a.log[0].at, res.cp, NOW + 60e3);
  assert.equal(u.cp, 240); assert.equal(u.state.since, undefined); assert.equal(u.state.anchor.at, start.anchor.at);
  assert.equal(R.shouldSuggest(u.state, R.estimateCp(runs, { cp: 240, ...u.state }, { now: NOW + 2 * DAY }), 240, NOW + 2 * DAY), false, 'undo sticks');
  assert.equal(R.undoChange(u.state, a.log[0].at, 240, NOW), null, 'undo twice does nothing');
  // Reading more runs later (backfill) doesn't move it: both sides use the anchor's own reference.
  const more = [...runs, base(43, 230), base(47, 170), fitter(4, 230), fitter(8, 170)];
  const res4 = R.estimateCp(more, { cp: 240, ...st }, { now: NOW });
  assert.ok(Math.abs(res4.cp - res.cp) <= 2, `backfill: ${res.cp} → ${res4.cp}`);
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
// 7) Regressions from the review.
{
  // Sub-max interval sessions (pieces at 90% of what all-out would be) don't lower CP, labelled or not.
  const subMax = (d, hard, name) => { const r = run(d, { hard, name }); for (const k of Object.keys(r.mmp)) r.mmp[k] = Math.round(r.mmp[k] * 0.9); return r; };
  for (const name of ['Threshold intervals', 'Easy run 12/3', 'Tempo 3/9 x2']) {
    const res = R.estimateCp([subMax(3, 180, name), subMax(8, 540, name), run(12)], { cp: 250 }, { now: NOW });
    assert.ok(res.cp >= 250, `${name}: no drop (${res.method} ${res.cp})`);
  }
  // A date in a title isn't a test; "3/12 test" uses the 12-minute piece.
  const t = run(4, { name: 'Stryd 3/12 test', hard: 180 }); t.mmp = { ...run(4, { hard: 720 }).mmp, 180: t.mmp[180] };
  const rt = R.estimateCp([t, run(10), run(15)], { cp: 240 }, { now: NOW });
  assert.equal(rt.method, 'test'); assert.ok(/12 min/.test(rt.basis), rt.basis);
  // Accept a test → its efforts don't count again; the anchor holds the CP actually set (capped), not the raw fit.
  const lowCp = 215;
  const rh = R.estimateCp([run(3, { hard: 180 }), run(10, { hard: 540 }), run(14), run(20)], { cp: lowCp }, { now: NOW });
  const ah = R.acceptEstimate({}, rh, lowCp, NOW);
  assert.equal(ah.anchor.cp, rh.cp); assert.equal(rh.cp, Math.round(lowCp * 1.15));
  const again = R.estimateCp([run(3, { hard: 180 }), run(10, { hard: 540 }), run(14), run(20)], { cp: rh.cp, ...ah }, { now: NOW + 7 * DAY });
  assert.ok(again.method !== 'test' && !(again.ready && again.change < 0), 'old efforts not reused: ' + again.method + ' ' + again.cp);
  // A floor accepted doesn't flip-flop with the heart-rate path.
  const fr = [run(3, { mins: 50, steady: 255 }), base(5), base(9), base(13)];
  const f1 = R.estimateCp(fr, { cp: 230 }, { now: NOW });
  assert.equal(f1.method, 'floor');
  const af = R.acceptEstimate({ anchor: f1.anchor }, f1, 230, NOW);
  for (const d of [1, 6, 12]) { const r = R.estimateCp(fr, { cp: f1.cp, ...af }, { now: NOW + d * DAY }); assert.equal(r.ready, false, `floor then day ${d}: ${r.method} ${r.cp}`); }
  // Your own CP in Settings stands: older evidence doesn't override it.
  const sy = R.setByYou({}, 230, 236, f1, NOW + DAY);
  const r5 = R.estimateCp(fr, { cp: 236, ...sy }, { now: NOW + 2 * DAY });
  assert.equal(r5.ready, false, 'set by you: ' + r5.method + ' ' + r5.cp);
  // "Not now" hides about the same number for 14 days; a clearly different one shows.
  const st = { dismiss: { cp: 250, at: NOW } };
  assert.equal(R.shouldSuggest(st, { ready: true, from: 240, cp: 251 }, 240, NOW + DAY), false);
  assert.equal(R.shouldSuggest(st, { ready: true, from: 240, cp: 258 }, 240, NOW + DAY), true);
  assert.equal(R.shouldSuggest(st, { ready: true, from: 240, cp: 251 }, 240, NOW + 15 * DAY), true);
  // Power not from a Stryd is left out; a Stryd copy of the same run wins.
  const w = run(3, { mins: 50, steady: 300 }); w.stryd = false;
  assert.notEqual(R.estimateCp([w], { cp: 230 }, { now: NOW }).method, 'floor');
  const sCopy = run(3, { mins: 20 }); sCopy.stryd = true; const other = run(3, { mins: 50, steady: 300 });
  assert.equal(R.estimateCp([other, sCopy], { cp: 230 }, { now: NOW }).runs, 1);
  assert.notEqual(R.estimateCp([other, sCopy], { cp: 230 }, { now: NOW }).method, 'floor');
  // Smart recording (a sample every 3 s) isn't read as stops.
  const ps = R.perSecond([0, 3, 6, 9, 12], [200, 200, 200, 200, 200]);
  assert.ok(ps.slice(0, 12).every((x) => x === 200), 'smart recording: ' + ps.join(','));
}
// Forge's own starting point (saved on the first look) doesn't hide efforts older than it.
{
  const runs = [run(3, { hard: 180 }), run(10, { hard: 540 }), run(14), run(20)];
  const first = R.estimateCp(runs, { cp: 230 }, { now: NOW });
  assert.ok(first.anchor && first.ready);
  const second = R.estimateCp(runs, { cp: 230, anchor: first.anchor }, { now: NOW + 60e3 });
  assert.ok(second.ready && second.method === 'test', 'still suggested on the next look: ' + second.method);
}
// A result worked out for another CP (you just typed a new one) is never offered or accepted.
{
  const res = R.estimateCp([run(3, { hard: 180 }), run(10, { hard: 540 }), run(14), run(20)], { cp: 230 }, { now: NOW });
  assert.ok(R.shouldSuggest({}, res, 230, NOW));
  assert.equal(R.shouldSuggest({}, res, 240, NOW), false, 'stale result not shown');
  assert.equal(R.acceptEstimate({}, res, 240, NOW), null, 'stale result not accepted');
}
// Heart rate that only wobbles day to day (no real change) rarely suggests anything.
{
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const gauss = () => { let u = 0; for (let i = 0; i < 12; i++) u += rnd(); return u - 6; };
  let shown = 0; const trials = 100;
  for (let k = 0; k < trials; k++) {
    const runs = []; for (let d = 80; d >= 0; d -= 3) { const hr = Math.round(150 + 3 * gauss()); runs.push({ id: 'r' + d, at: NOW - d * DAY, secs: 2700, mmp: {}, blocks: Array.from({ length: 6 }, () => ({ p: 200, hr, v: 2.7 })) }); }
    let st = {}, any = false;
    for (let day = 50; day >= 0; day--) { const now = NOW - day * DAY, res = R.estimateCp(runs.filter((r) => r.at <= now), { cp: 250, ...st }, { now }); if (res.anchor) st.anchor = res.anchor; if (R.shouldSuggest(st, res, 250, now)) any = true; }
    if (any) shown++;
  }
  // (3 bpm day-to-day scatter, a check every day for 50 days: about one stray suggestion a year is the price of noticing ~5% changes)
  assert.ok(shown / trials <= 0.2, `noise alone suggested a change in ${shown}% of trials`);
}
// A test accepted later keeps the heart-rate power from the test's own days, so fitness gained since still shows.
{
  const pre = [26, 29, 32, 35, 38].map((d) => base(d));
  const t = run(30, { name: 'CP test 3/9', hard: 180 }); t.mmp = { ...run(30, { hard: 540 }).mmp, 180: t.mmp[180] };
  const post = [2, 5, 8, 11, 14].map((d) => fitter(d));
  const runs = [...pre, t, ...post];
  const res = R.estimateCp(runs, { cp: 235 }, { now: NOW - 26 * DAY });
  assert.equal(res.method, 'test');
  const a = R.acceptEstimate({}, res, 235, NOW - 26 * DAY);
  assert.equal(a.anchor.prefAt, t.at, 'anchor measured at the test');
  const later = R.estimateCp(runs, { cp: res.cp, ...a }, { now: NOW });
  assert.equal(later.method, 'hr'); assert.ok(later.ready && later.change > 0, 'gain since the test suggested: ' + later.basis);
}
console.log('runcp tests passed');
