// Live Stryd power and pace that sit still (js/smooth.js; the watch does the same in Stryd.swift). Run: node tests/smooth.test.mjs
import { PowerSmoother, PaceSmoother, cleaned, rate, changePoint, stick } from '../js/smooth.js';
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
  ok(g.changeAt === -Infinity, 'ordinary ±2% wobble never restarts the average');
  ok(changePoint([{ t: 0, w: 200 }, { t: 1, w: 200 }, { t: 2, w: 215 }, { t: 3, w: 185 }, { t: 4, w: 215 }]) === null, 'up-down-up is not a change');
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

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
