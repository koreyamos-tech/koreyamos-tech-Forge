// Live Stryd power and pace that sit still (js/smooth.js; the watch does the same in Stryd.swift). Run: node tests/smooth.test.mjs
import { PowerSmoother, PaceSmoother, cleaned, rate, changePoint, shedFirst, stick } from '../js/smooth.js';
import { Emitter } from '../js/ble.js';
import { Session } from '../js/engine.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// A Stryd on a treadmill, one reading a second: steady ~168 W, then an interval (real readings).
const STEADY = [168,169,168,169,169,173,172,171,168,167,168,169,169,168,169,169,170,171,168,169,168,169,170,169,170,171,170,170,168,167,168,170,171,172,172,171,170,172,171,171,172,170,169,168,169,169,170,170,168,169,168,171,173,171,170,168,166,166,167,168,170,172,172,170,168,166,166,166,168,169,170,171,171,171,169,168,170,169,169,168,166,167,169,170,170,171,169,170,170,169,170,169,167,167,166,166,170,171,171,168,167,167,169,170,170,170,169,169,168,169,168,169,167,167,168,168,168,168,169,168];
const STEP = [160,160,160,161,162,166,173,197,209,218,218,215,214,215,215,216,217,220,222,226,230,233,235,239,238,237,237,236,238,239,239,241,240,240,239];

// Feed readings (arrival times given or 1 a second) and look at the shown number once a second, like the watch's tick.
function play(ws, secs, { at = (i) => i + 0.02, tick0 = 0.4 } = {}) {
  const f = new PowerSmoother(), ev = ws.map((w, i) => ({ t: at(i), w })).sort((a, b) => a.t - b.t), out = [];
  let k = 0;
  for (let now = tick0; now < ws.length + 1; now += 1) {
    while (k < ev.length && ev[k].t <= now) { f.add(ev[k].t, ev[k].w); k++; }
    out.push(f.shown(secs, now));
  }
  return out;
}
const changes = (o) => o.filter((v, i) => i > 0 && v !== o[i - 1]).length;

// --- the number sits still on steady running ---
for (const secs of [3, 5, 10]) {
  const o = play(STEADY, secs).slice(12);
  const lim = { 3: 14, 5: 8, 10: 6 }[secs];
  ok(changes(o) <= lim, `${secs} s: a steady 2 min changes the number ${changes(o)} times (≤ ${lim}; a plain 5 s average: ~40)`);
  ok(o.every((v) => Math.abs(v - 169) <= 4), `${secs} s: and it stays within 4 W of the true 169`);
}
// the old way, for the comparison in the message above: rounded 5 s mean with no slack
{
  const f = new PowerSmoother(); let n = 0, last = null;
  STEADY.forEach((w, i) => { f.add(i, w); const v = Math.round(f.smooth(5, i + 0.4)); if (i > 12 && v !== last) n++; last = v; });
  ok(n > 25, `without the slack the same 2 min changes it ${n} times`);
}

// --- a real change is followed at once, whatever the averaging time ---
for (const secs of [3, 5, 10]) {
  const o = play(STEP, secs);
  // the pod itself is inside 215 ± 8% from its 8th reading (t = 7); the screen must be there within 4 s
  const first = o.findIndex((v) => v != null && Math.abs(v - 215) <= 0.08 * 215);
  ok(first >= 0 && first <= 11, `${secs} s: interval start 160 → 215 W shows in the band ${first - 7} s after the pod's own reading`);
  ok(Math.abs(o[o.length - 1] - 239) <= 6, `${secs} s: and keeps following the rise (${o[o.length - 1]} at 239)`);
}
{
  const f = new PowerSmoother();
  [200, 201, 199, 200, 202, 200, 201, 170, 171, 169].forEach((w, i) => f.add(i, w));
  ok(f.changeAt === 7, 'three readings in a row 15% down: the average starts again at the first of them');
  ok(Math.round(f.smooth(10, 9.5)) === 170, 'so 10 s shows 170 right away (not 191)');
  const g = new PowerSmoother();
  [200, 204, 197, 202, 196, 203, 199, 205, 196, 204, 198, 203].forEach((w, i) => g.add(i, w));
  ok(g.changeAt === 0, 'ordinary ±2% wobble never restarts the average');
  ok(changePoint([{ t: 0, w: 200 }, { t: 1, w: 200 }, { t: 2, w: 215 }, { t: 3, w: 185 }, { t: 4, w: 215 }]) === null, 'up-down-up is not a change');
}

// --- after a change, the readings still on the way up don't hold the average back (10 s was 4–10% low for ~10 s) ---
{
  // jog 180 → 300 with a 3 s rise and a real pod's ±1% wobble
  const ws = [...Array(20).fill(0).map((_, i) => 180 + (i % 3) - 1), 215, 255, 285, ...Array(20).fill(0).map((_, i) => 299 + [0, 2, -2, 1, -1][i % 5])];
  for (const secs of [5, 10]) {
    const o = play(ws, secs);
    const low = o.slice(25, 40).filter((v) => v < 0.96 * 300).length;
    ok(low === 0 && o[24] >= 0.92 * 300, `${secs} s: 180 → 300 W is within 8% 2 s after the pod gets there (${o[24]}) and within 4% from 3 s (${o.slice(25, 30).join(', ')})`);
  }
  const dn = play([...ws.slice(23), 270, 225, 190, ...Array(15).fill(0).map((_, i) => 180 + (i % 3) - 1)], 10);
  ok(dn.slice(25, 38).every((v) => v <= 1.04 * 180), `10 s: and 300 → 180 is not left high (${dn.slice(25, 30).join(', ')})`);
  ok(shedFirst([215, 255, 285, 299], 13) && !shedFirst([299, 301, 297, 300], 18) && !shedFirst([215, 255, 285], 13), 'shedFirst: only while the newest 3 are all well past the first kept reading');
  ok(!shedFirst([200, 230, 231, 229, 230, 231, 229, 230, 231], 12), 'shedFirst: and only in the first 8 readings after a change');
}

// --- back after a Bluetooth dropout: nothing from before the gap is mixed in ---
{
  const f = new PowerSmoother();
  for (let i = 0; i < 20; i++) f.add(i, 300);
  ok(f.shown(10, 24.5) === 300 && f.shown(10, 26.5) === null, 'dropout: the number holds 6 s, then nothing');
  f.add(28, 180);
  ok(f.changeAt === 28 && f.shown(10, 28.4) === null, 'dropout: the first reading back restarts the average, and one reading alone shows nothing yet');
  f.add(29, 181);
  ok(f.shown(10, 29.4) === 181 || f.shown(10, 29.4) === 180, `dropout 8 s, 300 → 180: shows ${f.shown(10, 29.4)} with the second reading (it showed 276, 252)`);
  const g = new PowerSmoother();
  for (let i = 0; i < 20; i++) g.add(i, 300);
  g.add(40, 130);
  ok(g.shown(10, 43) === 130, 'dropout: a single reading is shown after 2.5 s if no second one comes');
  const h = new PowerSmoother();
  for (let i = 0; i < 20; i++) h.add(i, 300);
  h.add(23, 296); h.add(23.02, 297);
  ok(h.changeAt !== 23 && Math.abs(h.shown(10, 23.4) - 300) <= 2, 'a 3 s gap is not a dropout: the average carries on');
}

// --- the pod's rate: readings ÷ time, however Bluetooth bunches them ---
{
  const at = (ts) => ts.map((t) => ({ t, w: 200 }));
  const pairs = at(Array.from({ length: 30 }, (_, i) => Math.floor(i / 2) * 2 + (i % 2) * 0.02));
  ok(Math.abs(rate(pairs) - 1) < 0.08, `two readings every 2 s is still one a second (${rate(pairs).toFixed(2)}; it was 0.51, halving the window)`);
  const f = new PowerSmoother();
  pairs.forEach((r, i) => f.add(r.t, 200 + i));          // rising 1 W a reading
  ok(Math.abs(f.smooth(10, 28.5) - (229 - 4.5)) < 0.6, '10 s then averages 10 readings, not 5');
  ok(rate(at(Array.from({ length: 30 }, (_, i) => i))) === 1, 'one a second = 1');
  ok(Math.abs(rate(at([...Array.from({ length: 15 }, (_, i) => i), ...Array.from({ length: 15 }, (_, i) => i + 20)])) - 1) < 0.08, 'a 5 s dropout does not slow it');
  ok(Math.abs(rate(at(Array.from({ length: 40 }, (_, i) => i * 0.7))) - 1 / 0.7) < 0.01, 'a pod sending every 0.7 s = 1.43');
}

// --- late and bunched readings (Bluetooth foot → wrist) count once each ---
{
  // readings 20..23 are held back and all arrive at t = 23.5, in a ramp where weighting by arrival time goes wrong
  const ws = Array.from({ length: 30 }, (_, i) => 200 + (i >= 18 ? (i - 18) * 4 : 0));
  const f = new PowerSmoother(), g = new PowerSmoother();
  ws.slice(0, 25).forEach((w, i) => { f.add(i, w); g.add(i >= 20 && i <= 23 ? 23.5 + (i - 20) * 0.01 : i, w); });
  ok(Math.abs(f.smooth(5, 24.3) - g.smooth(5, 24.3)) < 0.01, 'a burst of late readings gives the same average as on-time ones');
  ok(Math.abs(rate(g.rs) - 1) < 0.15, 'and the pod still counts as one reading a second');
  ok(g.smooth(5, 29.9) != null && g.smooth(5, 30.1) === null, 'no power for 6 s → nothing shown (held until then)');
}

// --- glitches ---
{
  const c = cleaned([200, 201, 320, 199, 200].map((w, t) => ({ t, w })));
  ok(c.length === 4 && c.every((r) => r.w < 210), 'a lone spike is dropped');
  const h = cleaned([200, 201, 320].map((w, t) => ({ t, w })));
  ok(h[2].w === 201, 'a sudden newest reading is held until the next confirms it');
  const f = new PowerSmoother();
  [200, 200, 0, 200, 200].forEach((w, i) => f.add(i, w, true));
  ok(f.rs.length === 4 && Math.round(f.smooth(5, 4.5)) === 200, 'a lone 0 W while running is ignored');
  const s = new PowerSmoother();
  [200, 200, 200, 0, 0, 0, 0].forEach((w, i) => s.add(i, w, i < 4));
  ok(s.shown(10, 6.5) <= 5, 'a real stop shows as 0 within a few seconds, even on 10 s');
  ok(f.raw(1, 4.5) === 200 && f.raw(1, 5.8) === 200 && f.raw(1, 8) === null, 'raw: the last second, else the newest reading under 3 s old');
}

// --- the slack ---
// Live power (the default). His Dec 21 run, 90 s around an interval start, one reading a second.
{
  const RUN = [139, 142, 140, 146, 147, 138, 136, 136, 137, 140, 142, 141, 144, 140, 137, 140, 139, 133, 139, 139, 140, 143, 145, 143, 142, 142, 140, 142, 143, 144, 146, 147, 143, 140, 141, 143, 145, 152, 147, 146, 142, 139, 143, 145, 153, 170, 190, 208, 216, 216, 216, 215, 213, 213, 216, 218, 218, 213, 213, 215, 217, 219, 220, 220, 219, 220, 225, 231, 232, 233, 227, 222, 217, 212, 212, 211, 210, 208, 206, 209, 210, 212, 211, 212, 212, 214, 216, 217, 217, 220];
  const f = new PowerSmoother(), out = RUN.map((w, i) => { f.add(i, w); return f.shown(1, i + 0.05); });
  const off = out.map((v, i) => Math.abs(v - RUN[i]));
  ok(Math.max(...off) <= 5, `live: never more than ${Math.max(...off)} W off the pod, interval start included`);
  const at = (a, w) => a.findIndex((v, i) => i > 30 && v >= w);
  ok(at(out, 200) === at(RUN, 200), 'live: the interval start shows with the very reading that brings it');
  const g = new PowerSmoother(), st = STEADY.map((w, i) => { g.add(i, w); return g.shown(1, i + 0.05); });
  const ch = (a) => a.slice(1).filter((v, i) => v !== a[i]).length;
  ok(ch(st) <= 0.45 * ch(STEADY), `live: steady running changes the number ${ch(st)} times in 2 min (the pod itself ${ch(STEADY)})`);
  const h = new PowerSmoother(); [200, 201, 199, 200].forEach((w, i) => h.add(i, w)); h.add(4, 380);
  ok(Math.abs(h.shown(1, 4.1) - 200) <= 2, 'live: a lone spike is not shown'); h.add(5, 200); ok(Math.abs(h.shown(1, 5.1) - 200) <= 2, 'live: nor after it');
  h.add(6, 0); ok(h.shown(1, 6.1) > 190, 'live: one missed reading is not a stop'); h.add(7, 0); ok(h.shown(1, 7.1) === 0, 'live: a real stop shows 0 with the second');
  ok(h.shown(1, 13.1) === null, 'live: nothing after 6 s of silence'); h.add(20, 180); ok(h.shown(1, 20.1) === 180, 'live: back at once after a dropout');
}
ok(stick(null, 200.4) === 200 && stick(200, 201.9) === 200 && stick(200, 198.1) === 200, 'within ±2 W the number stays');
ok(stick(200, 203) === 201 && stick(200, 196) === 198, 'further off it is pulled along 2 W behind');
ok(stick(200, 240) === 240 && stick(300, 304.5) === 301, 'a big move jumps straight there; the slack is 1% over 200 W');

// --- pace ---
{
  const p = new PaceSmoother(); const seen = new Set(); let raw = new Set();
  // 2.00 m/s ± 1.5% (the pod's speed on a treadmill): raw pace moves between 13:12 and 13:36
  for (let i = 0; i < 120; i++) { const v = 2 * (1 + 0.015 * Math.sin(i * 1.7) * Math.cos(i * 0.31)); p.add(i, v); raw.add(Math.round(1609.344 / v)); if (i > 10) seen.add(p.shownPace(i + 0.3)); }
  ok(raw.size > 10 && seen.size <= 2 && [...seen].every((s) => s % 5 === 0 && Math.abs(s - 805) <= 5), `pace: ${raw.size} different raw values show as ${[...seen].map((s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`).join(' / ')}`);
  ok(p.shownPace(126) === null && p.shownSpeed(126) === null, 'pace: nothing after 6 s without speed');
  const q = new PaceSmoother(); for (let i = 0; i < 12; i++) q.add(i, 0.2);
  ok(q.shownPace(11.5) === null, 'pace: standing still shows nothing');
  // interval start: 2.0 → 3.0 m/s over 3 s (13:25 → 8:55 /mi)
  const run = (vs) => { const x = new PaceSmoother(); return vs.map((v, i) => { x.add(i, v); return x.shownPace(i + 0.3); }); };
  const up = run([...Array(15).fill(2.0), 2.3, 2.7, 3.0, ...Array(12).fill(3.0)]);
  ok(up[19] === 535 && up[18] <= 560, `pace: a new interval's pace shows 2 s after the pod gets there (it took 9 s): ${up.slice(17, 21).join(', ')} s/mi`);
  const down = run([...Array(15).fill(3.0), 2.6, 2.2, 2.0, ...Array(12).fill(2.0)]);
  ok(down[19] === 805, 'pace: and back down to the jog as fast');
  const stop = run([...Array(15).fill(2.5), 1.5, 0.6, 0.1, 0, 0, 0, 0]);
  ok(stop[17] === null && stop.slice(17).every((v) => v === null) && stop.slice(0, 17).every((v) => v <= 735), `pace: stopping shows nothing at once, never a crawl (${stop.slice(14, 19).map((v) => v ?? '--').join(', ')})`);
  const gap = new PaceSmoother(); for (let i = 0; i < 12; i++) gap.add(i, 3.0); gap.add(20, 2.0); gap.add(21, 2.0);
  ok(gap.shownPace(21.3) === 805, 'pace: back after a dropout starts again from the new speed');
  // walking 20:00 /mi with ±1% speed wobble: 5 s/mi is under 1% there, so the hold is 0.6% of pace
  let sd = 7; const rnd = () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296;
  const walk = run(Array.from({ length: 300 }, () => 1.34 * (1 + 0.012 * (rnd() + rnd() + rnd() - 1.5)))).slice(15);
  const wc = walk.filter((v, i) => i > 0 && v !== walk[i - 1]).length;
  ok(wc <= 6, `pace: walking pace changes ${wc} times in 5 min (14 with a flat 4 s/mi hold)`);
}

// --- the phone's own run screen uses it (bike power stays the plain 3 s average) ---
{
  const fake = () => Object.assign(new Emitter(), { state: 'connected', data: {}, canErg: false, setErg: async () => {} });
  const stryd = fake();
  const s = new Session({ workout: { id: 'r', name: 'r', sport: 'run', cat: 'Endurance', steps: [{ dur: 600, pct: 0.7 }] }, settings: { ftp: 200, cp: 250 }, trainer: null, stryd, hr: null });
  s._bind();
  const t0 = 1e9;
  const realNow = Date.now; let clock = t0; Date.now = () => clock;
  const shown = [];
  STEADY.slice(0, 60).forEach((w, i) => { clock = t0 + i * 1000; stryd.emit('data', { speed: 2 + 0.02 * Math.sin(i) }); stryd.emit('data', { power: w }); shown.push(s.power3(clock + 400)); });
  ok(changes(shown.slice(12)) <= 6 && Math.abs(shown[59] - 169) <= 4, `phone run: steady power changes the number ${changes(shown.slice(12))} times in 48 s`);
  ok(/^13:(20|25|30)$/.test(((x) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`)(1609.344 / s.paceSpeed(clock + 400))), 'phone run: pace in 5 s steps');
  ok(s.power3(clock + 7000) === 0, 'phone run: 0 once the pod has been silent for 6 s');
  Date.now = realNow;
  const trainer = fake();
  const b = new Session({ workout: { id: 't', name: 't', sport: 'bike', cat: 'Endurance', steps: [{ dur: 600, pct: 0.6 }] }, settings: { ftp: 200, cp: 250 }, trainer, stryd: null, hr: null });
  b._bind(); b._notePower(100, 1000); b._notePower(200, 2000);
  ok(b.power3(3000) === 150, 'bike: still the 3 s time-weighted average');
}

// Stopped: the number goes to 0, not held at the 2 W slack (review: 250 → 60 … 3 → 0 showed "2 W" for ever).
{ let s = 7; for (const v of [6, 5, 4, 3, 0, 0, 0]) s = stick(s, v); if (s !== 0) { fails++; console.log('FAIL stopped shows 0, got ' + s); } else console.log('PASS stopped shows 0'); }
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
