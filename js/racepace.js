// Race pacer (Korey, Dec 25 2026: "a race pace live pace controller during the race. Referencing my training. Putting in a
// goal and figuring out the best pacing throughout the race that keeps me on track").
// Pure module, no DOM (tests: node tests/racepace.test.mjs). The watch runs the same code in Swift
// (native/forge-watch-app/ForgeWatch/RacePacer.swift) — keep the two alike; tests/racepace-parity.sh compares them on the Mac.
//
// The idea: power is the effort he can hold, the clock is the score. Speed = eff × watts (eff: metres per second per watt,
// from his own steady running), so goal time → speed → watts. What he can hold for the race = the power–duration model
// Forge already uses (runcp.powerFor: CP, W′ and the slow fade past 40 min).
//   Plan: even effort, a touch under for the first tenth, the rest of the tank in the last tenth. Even pacing is what
//   holds up in the research on 5–42 km races (Tucker 2006, Lima-Silva 2010, Santos-Lozano 2014); starting fast is what
//   wrecks slower runners' second half.
//   Live: every second it re-solves the race — distance left, time left, what's left in the tank — and moves the target a
//   little. It spreads what was lost over the whole rest of the race, never sprints after it, and never asks for more
//   than he can hold to the line. Out of reach → it paces the best time still possible and says so.

import { fractionFor, powerFor } from './runcp.js';

export const MI = 1609.344;
// Effort by how far into the race (fraction of the distance → factor on the average).
export const SHAPE = [[0.1, 0.985], [0.7, 1], [0.9, 1.005], [1, 1.02]];
// Three ways to run it (Korey, Dec 29 2026: "Add going for it, steady, and safe options and figure out pacing from those"):
// how the effort is spread, and the finish time against the best his training says he can do (`time`). Going for it isn't a
// fast start: that's what costs slower runners the second half. It's goal power from the first step with nothing kept back. The
// longer the race, the less there is to gamble with (an empty tank at half way of a marathon costs far more than it can win):
// `over` = how far past his limit the pacer lets him go on, for as long as he holds it.
export const WAYS = {
  go: { time: (d) => (d <= 12000 ? 0.98 : d <= 25000 ? 0.99 : 0.995), over: (d) => (d <= 12000 ? 0.045 : d <= 25000 ? 0.025 : 0), shape: [[0.1, 0.995], [0.8, 1], [1, 1.01]] },
  steady: { time: () => 1, shape: SHAPE },
  safe: { time: () => 1.03, shape: [[0.2, 0.97], [0.5, 0.99], [0.8, 1.01], [1, 1.03]] },
};
export const shapeOf = (way) => WAYS[way]?.shape || SHAPE;
// A finish time to the 10 seconds (30 past an hour, a minute past two).
export const roundTime = (s) => { const k = s >= 7200 ? 60 : s >= 3600 ? 30 : 10; return Math.round(s / k) * k; };
// Each way's finish time, from what he can hold on the day (gain = how much stronger he's likely to be by then, 0.03 = 3%).
export function waysFor({ dist, cp, tau = 60, eff }, gain = 0) {
  const best = bestTime(dist, { cp: cp * (1 + gain), tau, eff }); if (!best) return null;
  return Object.fromEntries(Object.entries(WAYS).map(([k, w]) => [k, roundTime(best * w.time(dist))]));
}
export const BAND = 0.03;            // on target within ± 3%
const CHASE = 1.04;                  // before the last fifth: at most this much over the plan to win time back
const PRIOR = 300;                   // seconds of racing that weigh as much as his training speed-per-watt
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// The factor at a distance, and what scales the rest of the race so its average effort comes out right.
export const shapeAt = (x, sh = SHAPE) => (sh.find(([to]) => x < to) || sh[sh.length - 1])[1];
export function restNorm(x, sh = SHAPE) {
  let from = clamp(x, 0, 0.999), w = 0, t = 0;
  for (const [to, f] of sh) { if (to <= from) continue; w += to - from; t += (to - from) / f; from = to; }
  return t / w;
}

// ---------------------------------------------------------------- from training
// Metres per second per watt on steady running: the median of his recent steady blocks ({ p watts, v m/s }).
export function effOf(blocks) {
  const r = (blocks || []).filter((b) => b && b.p > 80 && b.v > 1.2 && b.v < 7).map((b) => b.v / b.p).filter((e) => e > 0.006 && e < 0.025);
  return r.length ? median(r) : null;
}
// The same from his runs ({ at, name, reps [{secs, p, v, hr}], blocks [{p, v}] }) of the last 60 days: work intervals near
// race power first (easy jogging gives fewer metres per watt), then steady running, then `re` (running effectiveness ÷ kg).
// → { eff, from: 'reps' | 'steady' | 're', rep: the best rep to show }
export function effFromRuns(runs, { cp, now = Date.now(), re = null, kg = 80 }) {
  const near = (runs || []).filter((r) => now - r.at < 60 * 864e5 && r.stryd !== false).sort((a, b) => b.at - a.at);
  const reps = near.flatMap((r) => (r.reps || []).filter((x) => x.v && x.secs >= 150 && x.p >= 0.88 * cp && x.p <= 1.12 * cp).map((x) => ({ ...x, at: r.at, name: r.name })));
  if (reps.length >= 2) { const e = effOf(reps.slice(0, 20)); if (e) return { eff: e, from: 'reps', rep: reps.filter((x) => x.secs >= 240)[0] || reps[0], n: reps.length }; }
  const steady = near.flatMap((r) => (r.blocks || []).filter((b) => b.v && b.p >= 0.7 * cp)), e = steady.length >= 2 ? effOf(steady) : null;
  if (e) return { eff: e, from: 'steady', rep: null, n: steady.length };
  return re && kg ? { eff: re / kg, from: 're', rep: null, n: 0 } : null;
}
// Seconds for a distance at the most he can hold.
export function bestTime(dist, { cp, tau = 60, eff }) {
  if (!(dist > 0 && cp > 0 && eff > 0)) return null;
  let t = dist / (cp * eff);
  for (let i = 0; i < 40; i++) t = dist / (eff * powerFor(t, cp, tau));
  return t;
}
// Is the goal real? ratio = watts it needs / watts he can hold that long.
export function checkGoal({ dist, goal, cp, tau = 60, eff }) {
  const best = bestTime(dist, { cp, tau, eff });
  if (!best || !(goal > 0)) return null;
  const need = dist / goal / eff, can = powerFor(goal, cp, tau), ratio = need / can;
  const verdict = ratio <= 0.96 ? 'easy' : ratio <= 0.99 ? 'good' : ratio <= 1.015 ? 'limit' : ratio <= 1.045 ? 'stretch' : 'out';
  return { best: Math.round(best), need: Math.round(need), can: Math.round(can), ratio, verdict, pct: need / cp };
}
// The plan: watts by distance, and the clock at each mark (every km or mile, and the finish).
export function planOf({ dist, goal, eff, way = null }, unit = MI) {
  const sh = shapeOf(way), avg = dist / goal / eff, n = restNorm(0, sh);
  const segs = sh.map(([to, f], i) => ({ from: Math.round((i ? sh[i - 1][0] : 0) * dist), to: Math.round(to * dist), w: Math.round(avg * f * n), v: avg * f * n * eff }));
  const marks = []; for (let m = unit; m < dist - 0.05 * unit; m += unit) marks.push(m); marks.push(dist);
  return { avg: Math.round(avg), segs, splits: marks.map((m, i) => { const t = planTime(m, dist, goal, sh); return { n: i + 1, m, t: Math.round(t), lap: Math.round(t - (i ? planTime(marks[i - 1], dist, goal, sh) : 0)) }; }) };
}
// The clock the plan has at a distance.
export function planTime(d, dist, goal, sh = SHAPE) {
  const x = clamp(d / dist, 0, 1), n = restNorm(0, sh); let from = 0, t = 0;
  for (const [to, f] of sh) { if (x <= from) break; t += (Math.min(x, to) - from) / (f * n); from = to; }
  return t * goal;
}

// ---------------------------------------------------------------- the race, second by second
export class RacePacer {
  // steady = a practice at race pace: it keeps to the plan and never empties the tank.
  constructor({ dist, goal, eff, cp, tau = 60, hrMax = 0, steady = false, way = null }) {
    Object.assign(this, { dist, goal, eff0: eff, cp, tau, hrMax, steady, over: WAYS[way]?.over?.(dist) || 0, sh: shapeOf(way) });
    // Ahead of the plan: from here on what's left may be used (later the longer the race).
    this.open = dist <= 12000 ? 0.6 : dist <= 25000 ? 0.7 : 0.8;
    this.blind = 0; this.dWas = 0;                                       // metres covered while the pod was gone (no power for them)
    this.trail = [];                                                    // [seconds, metres] of the last 2 minutes: the pace when there's no power
    this.drops = 0; this.dropAt = -1e9;                                  // how often today turned out less than Forge thought
    this.raw = 0; this.scale = 1; this.baseRaw = 0; this.base = 0;     // course distance: watch distance, corrected at the markers
    this.t = 0; this.work = 0; this.workT = 0; this.w = tau * cp;       // joules above CP left
    this.cpHeld = cp * fractionFor(Math.max(goal, bestTime(dist, { cp, tau, eff }) || goal));
    this.held0 = this.cpHeld;
    this.recent = [];                                                   // [seconds, watts] of the last 2 minutes
    this.target = this.planW(0); this.state = 'hold'; this.off = 0; this.offWas = 'hold'; this.hot = 0; this.low = 0; this.proj = goal;
  }
  get d() { return Math.min(this.dist, this.base + (this.raw - this.baseRaw) * this.scale); }
  // Metres per second per watt: his training, with what this race has shown so far (hills and wind even out over it).
  get eff() { return this.workT > 60 && this.work > 0 ? clamp((this.eff0 * PRIOR + (Math.max(0, this.d - this.blind) / this.work) * this.workT) / (PRIOR + this.workT), this.eff0 * 0.88, this.eff0 * 1.12) : this.eff0; }
  planW(x) { return (this.dist / this.goal / this.eff) * shapeAt(x, this.sh) * restNorm(0, this.sh); }
  // The most he can average for the time still to run.
  hold(left) { return this.cpHeld + this.w / Math.max(left, 60); }
  // At a course marker (km or mile): the watch reads a little long (or short) — from here on it's corrected.
  // The room for that grows from the last marker he tapped, so a stray tap between two markers does nothing. The
  // correction comes from the whole race so far (with 1 km of "it's right"), so one tap a few metres off hardly counts.
  mark(m) {
    if (!this.near(m)) return false;                                    // not the marker he's at
    this.scale = clamp((m + 1000) / (this.raw + 1000), 0.95, 1.05);
    this.base = m; this.baseRaw = this.raw; this.dWas = this.d; this.trail = [];
    return true;
  }
  near(m) { return m > this.base && Math.abs(m - this.d) <= 0.04 * (m - this.base) + 60; }
  // One reading: t = race clock (s), raw = watch distance (m), p = watts (null: pod gone), hr.
  tick({ t, raw, p, hr = null }) {
    const dt = clamp(t - this.t, 0, 5); this.t = t; if (raw > this.raw) this.raw = raw;
    if (p > 0 && dt > 0) {
      this.work += p * dt; this.workT += dt;
      const full = this.tau * this.cp;
      this.w = p > this.cpHeld ? Math.max(0, this.w - (p - this.cpHeld) * dt) : Math.min(full, this.w + (this.cpHeld - p) * ((full - this.w) / full) * dt);
      this.recent.push([t, p]);
    }
    while (this.recent.length && t - this.recent[0][0] > 120) this.recent.shift();
    const d = this.d; if (!(p > 0) && dt > 0) this.blind += Math.max(0, d - this.dWas); this.dWas = d;
    this.trail.push([t, d]); while (t - this.trail[0][0] > 120) this.trail.shift();
    const x = d / this.dist, left = Math.max(0, this.dist - d), eff = this.eff;
    if (left <= 0) return this.out({ done: true, left: 0, gap: this.goal - t });
    const plan = this.planW(x), clock = this.goal - t;
    const need = clock > 1 ? (left / clock / eff) * shapeAt(x, this.sh) * restNorm(x, this.sh) : Infinity;
    const can = this.hold(left / (eff * this.cpHeld));
    // A stretch goal gets its chance: up to 2.5% over what Forge thinks he can hold for the first 40%, unless today says no.
    // (Going for it: the goal's power all the way, a little over what he should be able to hold (WAYS.go.over), for as long as he
    // holds it. The first time he can't, it's as for the others.)
    const top = this.drops ? can : this.over ? Math.max(can * 1.025, Math.min(plan, can * (1 + this.over))) : x < 0.4 ? can * 1.025 : can;
    let aim;
    const run = this.mean(120, 0.8 * this.target, 60), blind = !this.recent.length;
    if (this.steady) aim = Math.min(plan, top);
    else if (x >= 0.95) aim = top;                                // the last 5%: what's left
    else if (x < 0.1) aim = Math.min(plan, top);                                       // never chase early
    else if (need <= plan) aim = x < this.open || blind ? Math.min(plan, Math.max(need, 0.985 * can)) : Math.max(Math.min(plan, can), Math.min(0.985 * can, plan * 1.03));   // ahead: keep the plan, late on use what's there (a safe goal stays a safe goal)
    else aim = Math.min(need, top, x < 0.8 ? plan * CHASE : Infinity);                 // behind: spread it over what's left
    // Never more than 112% of CP; on a day that has shown less, no more than a little over what he has been running.
    aim = Math.min(aim, 1.12 * this.cp, this.drops >= 2 && run && x < 0.95 ? run * 1.03 : Infinity);
    // Heart rate at its ceiling for 2 minutes with a quarter of the race to go: a little less.
    this.hot = this.hrMax > 0 && hr >= 0.98 * this.hrMax && x < 0.75 ? this.hot + dt : 0;
    if (this.hot > 120) aim *= 0.98;
    // Four minutes under it (three in a 5K) and losing ground: today he can hold less than Forge thought. Meet him part-way,
    // again each minute. Walking through an aid station (under 80% of the target) or a way down (few watts, good pace) says
    // nothing about that; a crowded start looks the same, so the first time it comes back quickly once he holds the target.
    const easyNow = 0.8 * this.target, p10 = this.mean(10), pace = this.speed(120), wait = this.dist <= 6000 ? 180 : 240;
    if (this.state !== 'push' || x < 0.1 || x >= 0.95) this.low = 0; else if (p10 >= easyNow && pace > 0 && pace < 0.96 * eff * this.target) this.low += dt;
    if (this.low > wait) {
      const m = this.mean(120, easyNow);
      if (m && m < this.cpHeld) { this.cpHeld -= 0.35 * (this.cpHeld - m); this.w *= 0.8; if (t - this.dropAt > 150) this.drops++; this.dropAt = t; }
      this.low = wait - 60;
    } else if (this.state !== 'push') this.cpHeld += (this.held0 - this.cpHeld) * dt / (this.state === 'ease' ? 180 : this.drops <= 1 ? 180 : 900);
    this.target += clamp(aim - this.target, -0.25 * dt, 0.25 * dt);                    // it drifts, it never jumps
    // Too much or too little (20 s average) for 6 s changes the word; 1% slack at the edge. No power (pod gone): his pace over the
    // last minute against the pace the target gives, with 2% more room.
    const sp = p10 ? 0 : this.speed(60), e = p10 ? this.mean(20) / this.target - 1 : sp ? sp / (eff * this.target) - 1 : 0, edge = (s) => BAND + (p10 ? 0 : 0.02) + (this.state === s ? -0.01 : 0.01);
    const s = e > edge('ease') ? 'ease' : e < -edge('push') ? 'push' : 'hold';
    if (s === this.state || s !== this.offWas) this.off = 0; else this.off += dt;
    this.offWas = s; if (this.off >= 6 || s === 'hold') { this.state = s; if (s === 'hold') this.off = 0; }
    // Finish at the power of the last two minutes' running (half a minute of it at least), or what he can hold when that's
    // less; without power, at his pace.
    const now = this.mean(120, 0.8 * this.target, 30), far = this.recent.length ? 0 : this.speed(120);
    // (His watts now belong to this part of the plan: the start is run a little under the average, the end over it.)
    const v = now ? eff * Math.min(now / (shapeAt(x, this.sh) * restNorm(x, this.sh)), can) : far || eff * Math.min(this.target, can), proj = t + left / v;
    this.best = t + left / (eff * top);                                 // the best finish still possible
    this.proj = t < 60 ? this.goal : this.proj + (proj - this.proj) * Math.min(1, dt / 20);
    return this.out({ done: false, left, gap: planTime(d, this.dist, this.goal, this.sh) - t });
  }
  mean(secs, floor = 0, least = 1) { let s = 0, n = 0; for (const [at, p] of this.recent) if (this.t - at < secs && p >= floor) { s += p; n++; } return n >= least ? s / n : null; }
  // Metres per second over the last `secs` (0: not enough yet).
  speed(secs) { const a = this.trail.find(([at]) => this.t - at <= secs), b = this.trail.at(-1); return a && b[0] - a[0] >= 30 ? Math.max(0, (b[1] - a[1]) / (b[0] - a[0])) : 0; }
  // reach: can the goal still be made, give or take 0.6% (25 s in a 10K)? tank: 0 – 1 of W′ left.
  out({ done, left, gap }) {
    return { done, d: this.d, left, target: Math.round(this.target), lo: Math.round(this.target * (1 - BAND)), hi: Math.round(this.target * (1 + BAND)),
      state: this.state, proj: Math.round(done ? this.t : this.proj), best: Math.round(done ? this.t : this.best), gap: Math.round(gap), tank: this.w / (this.tau * this.cp), reach: done ? gap >= 0 : this.best <= this.goal + Math.max(20, 0.006 * this.goal) };
  }
}
