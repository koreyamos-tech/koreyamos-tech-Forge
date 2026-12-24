// Live Stryd numbers that sit still (Korey: "The Stryd pod live data is still inconsistent and bouncing too much").
// Pure — the watch does the same in Swift (native/forge-watch-app/ForgeWatch/Stryd.swift: PowerSmooth, PaceSmooth);
// keep the two alike. Test: node tests/smooth.test.mjs. Times are seconds on any steady clock.
//
// 1. Every reading counts once. Bluetooth from a foot to a wrist or a pocket comes late and in bursts, so readings
//    are averaged by count (the last `secs × the pod's rate`), not by how long each stood on the receiving end.
// 2. A real change is followed at once: three readings in a row well off the average start a new average there,
//    so 10 s is as quick at an interval start as 3 s.
// 3. The shown number has ±2 W of slack (1% over 200 W): it only moves when the average pulls it along.

export const POWER_HOLD = 6;     // no power for this long → nothing shown
const KEEP = 35;                 // seconds of readings kept
const near = (a, b) => Math.abs(a.t - b.t) < 3;   // neighbours only count when close in time (not across a gap)

/** Readings [{t, w}] with glitches out: a lone spike or dip (35%+ off two agreeing neighbours) is dropped, and a
 *  sudden newest reading is held at the one before until the next confirms it. */
export function cleaned(rs) {
  const out = [];
  for (let i = 0; i < rs.length; i++) {
    let w = rs[i].w;
    if (i > 0 && i + 1 < rs.length && near(rs[i], rs[i - 1]) && near(rs[i], rs[i + 1])) {
      const a = rs[i - 1].w, c = rs[i + 1].w;
      if (a > 0 && c > 0 && Math.abs(a - c) <= 0.25 * Math.max(a, c) && Math.abs(w - a) > 0.35 * a && Math.abs(w - c) > 0.35 * c) continue;
    } else if (i >= 2 && i + 1 === rs.length && near(rs[i], rs[i - 1]) && near(rs[i - 1], rs[i - 2])) {
      const a = rs[i - 1].w, b = rs[i - 2].w;
      if (a > 0 && b > 0 && Math.abs(a - b) <= 0.25 * Math.max(a, b) && Math.abs(w - a) > 0.35 * a) w = a;
    }
    out.push({ t: rs[i].t, w });
  }
  return out;
}

/** Readings per second the pod sends (about 1): readings ÷ time, each wait counted up to 2.5 s — so a dropout
 *  doesn't slow it and readings delivered late, in pairs or bursts, don't halve it. */
export function rate(rs) {
  let n = 0, sum = 0;
  for (let i = 1; i < rs.length; i++) { n++; sum += Math.min(2.5, rs[i].t - rs[i - 1].t); }
  if (n < 3 || sum < 3) return 1;
  return Math.min(4, Math.max(0.4, n / sum));
}

/** Where a real change began, or null: the last 3 cleaned readings (`c`, all since the last change) are all above or
 *  all below the up-to-8 before them by more than 6% (at least 6 W, and 2.5× how much those wobble themselves). */
export function changePoint(c) {
  if (c.length < 5) return null;
  const last = c.slice(-3);
  const old = c.slice(Math.max(0, c.length - 11), c.length - 3).filter((r) => last[0].t - r.t <= 15);
  if (old.length < 2) return null;
  const m = old.reduce((a, r) => a + r.w, 0) / old.length;
  const sd = Math.sqrt(old.reduce((a, r) => a + (r.w - m) ** 2, 0) / old.length);
  const th = Math.max(6, 0.06 * m, 2.5 * sd);
  return last.every((r) => r.w - m > th) || last.every((r) => m - r.w > th) ? last[0].t : null;
}

/** After a change the first kept values are still on the way up (or down) and would hold the average back for
 *  ~10 s. `vals` = the values since the change: while there are 4–8 and the newest 3 are all more than `margin`
 *  beyond the first, the first is let go (true → start from the second). */
export function shedFirst(vals, margin) {
  if (vals.length < 4 || vals.length > 8) return false;
  const f = vals[0], last = vals.slice(-3);
  return last.every((v) => v - f > margin) || last.every((v) => f - v > margin);
}

/** The number to show: `shown` stays while `value` is within ±max(2 W, 1%) of it, is pulled along at that distance
 *  when `value` goes further, and jumps straight to it on a big move (4× that). */
export function stick(shown, value) {
  if (value < 0.5) return 0;   // stopped: 0, not held at the slack distance (2 W)
  const d = Math.max(2, 0.01 * value);
  if (shown == null || Math.abs(value - shown) >= 4 * d) return Math.round(value);
  if (value - shown > d) return Math.round(value - d);
  if (shown - value > d) return Math.round(value + d);
  return shown;
}

/** Live power (the default; Korey: "The Stryd power is still not how I want it. It's not responsive enough"): the
 *  number follows the pod reading by reading. A reading within 2 W (1%) of it is ordinary wobble and moves it 40% of the
 *  way; one 6 W (3%) or more away is a real change and is taken whole; in between, in between. */
export function follow(live, w) {
  if (live == null || w === 0) return w;
  const off = Math.abs(w - live), lo = Math.max(2, 0.01 * live), hi = Math.max(6, 0.03 * live);
  return live + (0.4 + 0.6 * Math.max(0, Math.min(1, (off - lo) / (hi - lo)))) * (w - live);
}
/** The live number in whole watts: stays while `live` is within 1.5 W (0.75%) of it. */
export const settleLive = (shown, live) => (shown == null || live < 0.5 || Math.abs(live - shown) > Math.max(1.5, 0.0075 * live) ? Math.round(live) : shown);

export class PowerSmoother {
  constructor() { this.reset(); }
  reset() { this.rs = []; this.lastZero = false; this.lastAt = -Infinity; this.changeAt = -Infinity; this.disp = null; this.live = null; this.liveW = null; }
  /** A power reading from the pod. `moving`: the pod's speed says running (> 1 m/s). */
  add(t, w, moving = true) {
    w = Math.max(0, w);
    // A lone 0 W while still running is a missed reading, not a stop (a real stop shows one reading later).
    const lone = w === 0 && !this.lastZero && moving && t - this.lastAt < 3;
    this.lastZero = w === 0;
    // Back after a dropout (or the first reading): what came before says nothing about now — start again here.
    if (t - this.lastAt > POWER_HOLD) { this.changeAt = t; this.disp = null; this.live = null; this.liveW = null; }
    this.lastAt = t;
    if (lone) return;
    this.rs.push({ t, w });
    while (this.rs.length && t - this.rs[0].t > KEEP) this.rs.shift();
    const all = cleaned(this.rs);
    this.live = follow(this.live, w === 0 ? 0 : all[all.length - 1].w);   // `cleaned`: a sudden spike waits for the next reading
    this.liveW = settleLive(this.liveW, this.live);
    let c = all.filter((r) => r.t >= this.changeAt);
    const cp = changePoint(c);
    if (cp != null) { this.changeAt = cp; c = c.filter((r) => r.t >= cp); }
    if (c.length && shedFirst(c.map((r) => r.w), Math.max(6, 0.06 * c[0].w))) this.changeAt = c[1].t;
  }
  /** Average of the last `secs` of the pod's readings (since the last real change); null with no power for 6 s. */
  smooth(secs, now) {
    if (now - this.lastAt >= POWER_HOLD) return null;
    const all = cleaned(this.rs);
    let c = all.filter((r) => r.t >= this.changeAt && now - r.t <= secs + 3);
    if (!c.length) c = all.slice(-1);
    if (!c.length) return null;
    // One reading since a dropout: wait (up to 2.5 s) for a second before showing a number.
    if (c.length < 2 && now - this.changeAt < 2.5) return null;
    c = c.slice(-Math.max(2, Math.round(secs * rate(this.rs))));
    return c.reduce((a, r) => a + r.w, 0) / c.length;
  }
  /** The watts to show: live (`secs` ≤ 1), or an average of `secs` with some slack (see `stick`). */
  shown(secs, now) {
    if (secs <= 1) return now - this.lastAt >= POWER_HOLD ? null : this.liveW;
    const v = this.smooth(secs, now);
    this.disp = v == null ? null : stick(this.disp, v);
    return this.disp;
  }
  /** The pod's own readings over the last `secs`, unsmoothed (for the record); the latest one if none came. */
  raw(secs, now) {
    const c = this.rs.filter((r) => now - r.t <= secs);
    if (c.length) return Math.round(c.reduce((a, r) => a + r.w, 0) / c.length);
    const l = this.rs[this.rs.length - 1];
    return l && now - l.t < 3 ? l.w : null;
  }
}

const MILE = 1609.344;
/** Pace: the pod's speed over 10 s, shown in 5 s/mi steps that only change once pace is 4 s/mi (0.6% at walking
 *  paces) away. Like power, a real change of speed restarts the average, and a stop shows at once. */
export class PaceSmoother {
  constructor() { this.reset(); }
  reset() { this.vs = []; this.pace = null; this.start = -Infinity; }
  add(t, v) {
    const l = this.vs[this.vs.length - 1];
    if (!l || t - l.t > 6) this.start = t;        // back after a dropout: start again
    this.vs.push({ t, v });
    while (this.vs.length && t - this.vs[0].t > 12) this.vs.shift();
    let c = this.vs.filter((r) => r.t >= this.start).map((r) => r.v);
    // The last 3 speeds all 10%+ above, or all below, the up-to-8 before them: a new pace begins there.
    if (c.length >= 5) {
      const last = c.slice(-3), old = c.slice(Math.max(0, c.length - 11), c.length - 3);
      const m = old.reduce((a, x) => a + x, 0) / old.length;
      if (old.length >= 2 && (last.every((x) => x > 1.1 * m) || last.every((x) => x < 0.9 * m))) {
        this.start = this.vs[this.vs.length - 3].t; c = last;
      }
    }
    if (c.length && shedFirst(c, 0.06 * c[0])) this.start = this.vs[this.vs.length - c.length + 1].t;
  }
  /** m/s over the last 10 s (since the last change of pace); null when the pod has sent no speed for 6 s or the
   *  newest speed is under 0.5 m/s (stopped — no slower and slower paces on the way down). */
  speed(now) {
    const l = this.vs[this.vs.length - 1];
    if (!l || now - l.t >= 6 || l.v < 0.5) return null;
    const c = this.vs.filter((r) => r.t >= this.start && now - r.t <= 10);
    return c.length ? c.reduce((a, r) => a + r.v, 0) / c.length : l.v;
  }
  /** Seconds per mile to show; null when standing or walking very slowly (< 0.5 m/s) or without data. */
  shownPace(now) {
    const v = this.speed(now);
    if (v == null || v < 0.5) { this.pace = null; return null; }
    const p = MILE / v;
    if (this.pace == null || Math.abs(p - this.pace) >= Math.max(4, 0.006 * p)) this.pace = Math.round(p / 5) * 5;
    return this.pace;
  }
  /** The same as m/s (what the pace formatters take). */
  shownSpeed(now) { const p = this.shownPace(now); return p ? MILE / p : null; }
}
