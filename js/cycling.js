// Adaptive cycling: workout levels, progression levels, generated workouts, FTP detection and training phases.
// The ideas follow how adaptive platforms like TrainerRoad describe their system (workouts rated 1–10 within a zone,
// a fitness level per zone that moves with each ride and a post-ride "how did it feel" answer, FTP detected from
// training instead of tested, Base → Build → Specialty plans); the maths here is Forge's own and fully explainable:
//   • Workout level: time in zone, longest interval, intensity and work:rest, on per-zone scales.
//   • Progression level: moves toward the level you just handled, more if it felt easy, down if you failed it.
//   • FTP detection: recent ramp test > max-effort lower bounds (95% of 20 min, 2-point critical power) >
//     submaximal evidence (how threshold/VO2 work at your current FTP felt and how well you held it).
// Pure module: no DOM, no storage. Pure functions take state in and return new state.

export const ZONES = ['Endurance', 'Tempo', 'Sweet Spot', 'Threshold', 'VO2 Max', 'Anaerobic'];
// Intensity bands (fraction of FTP) and the per-zone scales that map a workout to 1–10.
// T: minutes of work at/above the zone floor for level 1 and 10; L: longest single interval (min) for level 1 and 10.
const Z = {
  Endurance: { lo: 0.56, hi: 0.76, mid: 0.67, T: [45, 210], L: [45, 210] },
  Tempo: { lo: 0.76, hi: 0.88, mid: 0.82, T: [20, 110], L: [10, 60] },
  'Sweet Spot': { lo: 0.88, hi: 0.95, mid: 0.905, T: [16, 100], L: [8, 50] },
  Threshold: { lo: 0.95, hi: 1.06, mid: 1.0, T: [10, 64], L: [4, 32] },
  'VO2 Max': { lo: 1.06, hi: 1.21, mid: 1.14, T: [6, 34], L: [1, 6] },
  Anaerobic: { lo: 1.21, hi: 2.5, mid: 1.4, T: [2, 14], L: [0.25, 2] },
};
export const ZONE_OF_CAT = { Recovery: 'Endurance', Endurance: 'Endurance', Tempo: 'Tempo', 'Sweet Spot': 'Sweet Spot', Threshold: 'Threshold', 'VO2 Max': 'VO2 Max', Anaerobic: 'Anaerobic' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;
const lerpN = (v, [a, b]) => clamp((v - a) / (b - a), 0, 1);

// ---------------------------------------------------------------- workout level
// Expand steps into work intervals (≥ 20 s at or above the zone floor), merging back-to-back hard steps.
function intervals(steps, lo) {
  const out = []; let cur = null;
  for (const s of steps) {
    const p = s.w ? null : (s.p + (s.p2 ?? s.p)) / 2;
    if (p != null && p >= lo) {
      if (cur) { cur.d += s.d; cur.pd += p * s.d; } else cur = { d: s.d, pd: p * s.d, rest: 0 };
    } else {
      if (cur) { out.push(cur); cur = null; }
      if (out.length) out[out.length - 1].rest += s.d;
    }
  }
  if (cur) out.push(cur);
  return out.filter((x) => x.d >= 20).map((x) => ({ min: x.d / 60, p: x.pd / x.d, restMin: x.rest / 60 }));
}

export function zoneOf(w) {
  if (!w || w.sport === 'run' || w.test) return null;
  if (w.zone) return w.zone;
  if (w.cat && ZONE_OF_CAT[w.cat]) return ZONE_OF_CAT[w.cat];
  for (const z of [...ZONES].reverse()) {
    const ints = intervals(w.steps, Z[z].lo), T = ints.reduce((a, x) => a + x.min, 0);
    if (z !== 'Endurance' && T >= Z[z].T[0] * 0.6) return z;
  }
  return 'Endurance';
}

export function levelOf(w, zone = zoneOf(w)) {
  if (!zone) return null;
  const z = Z[zone];
  if (zone === 'Endurance') {
    const mins = w.steps.reduce((a, s) => a + s.d, 0) / 60;
    const ints = intervals(w.steps, z.lo);
    const avgP = ints.length ? ints.reduce((a, x) => a + x.p * x.min, 0) / Math.max(1, ints.reduce((a, x) => a + x.min, 0)) : 0.5;
    return r1(clamp(1 + 9 * lerpN(mins, z.T) + (avgP - z.mid) * 15, 1, 10));
  }
  const ints = intervals(w.steps, z.lo);
  if (!ints.length) return 1;
  const T = ints.reduce((a, x) => a + x.min, 0);
  const L = Math.max(...ints.map((x) => x.min));
  const I = ints.reduce((a, x) => a + x.p * x.min, 0) / T;
  // Short rests make repeats harder (matters most for VO2 / anaerobic).
  const withRest = ints.slice(0, -1);
  const wr = withRest.length ? withRest.reduce((a, x) => a + x.min, 0) / Math.max(0.1, withRest.reduce((a, x) => a + x.restMin, 0)) : 1;
  const restAdj = zone === 'VO2 Max' || zone === 'Anaerobic' ? clamp((wr - 1) * 0.8, -0.8, 1.5) : clamp((wr - 3) * 0.15, -0.5, 0.6);
  const lvl = 1 + 9 * (0.6 * lerpN(T, z.T) + 0.4 * lerpN(L, z.L)) + clamp((I / z.mid - 1) * 22, -1.5, 1.5) + restAdj;
  return r1(clamp(lvl, 1, 10));
}

// ---------------------------------------------------------------- generated workouts
const m = (min) => Math.round(min * 60);
const S = (min, p, label) => ({ d: m(min), p, label });
const R = (min, p, p2, label) => ({ d: m(min), p, p2, label });
// Interval shapes each zone may use: lengths (min), intensities, and rest as a fraction of the interval.
const SHAPES = {
  Tempo: { len: [10, 12, 15, 20, 25, 30, 40, 50, 60], p: [0.78, 0.82, 0.86], rest: [0.2, 0.25], minRest: 3, maxRest: 5 },
  'Sweet Spot': { len: [8, 10, 12, 15, 20, 25, 30, 40, 45], p: [0.88, 0.9, 0.92, 0.94], rest: [0.25, 0.33], minRest: 3, maxRest: 6 },
  Threshold: { len: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30], p: [0.95, 0.98, 1.0, 1.02, 1.04], rest: [0.5, 0.4, 0.3], minRest: 2.5, maxRest: 6 },
  'VO2 Max': { len: [1, 1.5, 2, 2.5, 3, 4, 5], p: [1.1, 1.14, 1.18, 1.2], rest: [1, 0.8, 0.6], minRest: 1, maxRest: 4 },
  Anaerobic: { len: [0.25, 0.5, 0.75, 1, 1.5, 2], p: [1.3, 1.4, 1.5], rest: [3, 2.5, 2], minRest: 1, maxRest: 5 },
};
const WARM = (min) => [R(min * 0.6, 0.45, 0.65, 'Warm-up'), S(min * 0.4, 0.68, 'Warm-up')];
const COOL = (min) => [R(min, 0.6, 0.4, 'Cool-down')];
const fmtLen = (x) => (x < 1 ? `${Math.round(x * 60)} s` : `${x} min`);

// A workout in `zone` as close as possible to `level`, filling exactly `minutes`.
const GEN_CACHE = new Map();
export function generate(zone, level, minutes = 60) {
  level = r1(clamp(level, 1, 10)); minutes = clamp(Math.round(minutes), 25, 240);
  const key = `${zone}|${level}|${minutes}`;
  if (!GEN_CACHE.has(key)) GEN_CACHE.set(key, build(zone, level, minutes));
  return structuredClone(GEN_CACHE.get(key));
}
function build(zone, level, minutes) {
  const base = { sport: 'bike', zone, cat: zone, generated: true, id: `gen:${zone}:${r1(level)}:${minutes}` };
  if (zone === 'Endurance') {
    const steps = [...WARM(8), S(minutes - 13, 0.68, 'Endurance'), ...COOL(5)];
    // Endurance level is mostly duration; nudge intensity within Z2 toward the asked level.
    const w0 = { ...base, steps };
    const p = clamp(0.68 + (level - levelOf(w0, zone)) / 15, 0.62, 0.74);
    steps[2] = S(minutes - 13, r1(p * 100) / 100, 'Endurance');
    const w = { ...base, steps, name: `Endurance ${minutes} min`, desc: 'Steady Zone 2. Builds the aerobic engine without costing recovery.' };
    return { ...w, level: levelOf(w, zone) };
  }
  const sh = SHAPES[zone];
  const short = minutes < 45;
  const warm = short ? 8 : zone === 'Tempo' || zone === 'Sweet Spot' ? 10 : 12, cool = short ? 4 : 5;
  const avail = minutes - warm - cool;
  let best = null;
  for (const len of sh.len) for (const p of sh.p) for (const rf of sh.rest) {
    const rest = clamp(r1(len * rf), sh.minRest, sh.maxRest);
    for (let n = 1; n <= 20; n++) {
      const used = n * len + (n - 1) * rest;
      if (used > avail) break;
      const steps = [...WARM(warm)];
      for (let k = 0; k < n; k++) { steps.push(S(len, p, zone)); if (k < n - 1) steps.push(S(rest, 0.5, 'Recover')); }
      const pad = avail - used;
      if (pad > 0.2) steps.push(S(pad, pad > 6 ? 0.65 : 0.5, pad > 6 ? 'Endurance' : 'Easy'));
      steps.push(...COOL(cool));
      const lv = levelOf({ steps }, zone);
      // closest level; ties → fewer, longer intervals at a middle intensity (cleaner workouts)
      const score = Math.abs(lv - level) + n * 0.004 + Math.abs(p - Z[zone].mid) * 0.5 + (pad > 15 ? 0.15 : 0);
      if (!best || score < best.score) best = { score, steps, n, len, p, rest, lv };
    }
  }
  const name = `${zone} ${best.n}×${fmtLen(best.len)} @ ${Math.round(best.p * 100)}%`;
  const desc = `${best.n} × ${fmtLen(best.len)} at ${Math.round(best.p * 100)}% FTP with ${fmtLen(best.rest)} easy between.`;
  return { ...base, name, desc, steps: best.steps, level: best.lv };
}

// gen:<zone>:<level|auto>:<minutes> → workout (auto = your productive level now)
export function resolveGenerated(id, levels) {
  const [, zone, lv, mins] = String(id).split(':');
  if (!Z[zone]) return null;
  const target = lv === 'auto' || !lv ? recommendLevel(levels, zone, 'productive') : +lv;
  return generate(zone, target, +mins || 60);
}

// ---------------------------------------------------------------- progression levels
export const RATINGS = [
  ['easy', 'Easy', 'Could have done much more'],
  ['moderate', 'Moderate', 'Challenging but comfortable'],
  ['hard', 'Hard', 'Tough — just right'],
  ['very-hard', 'Very hard', 'Barely held it together'],
  ['all-out', 'All out', 'Couldn’t have done one more rep'],
];
export function initLevels() { return Object.fromEntries(ZONES.map((z) => [z, { v: z === 'Endurance' ? 3 : 2, at: 0 }])); }

// Levels fade slowly when a zone isn't trained (≈0.1 per week after two weeks off).
export function currentLevels(levels, now = Date.now()) {
  const out = {};
  for (const z of ZONES) {
    const e = levels?.[z] || { v: z === 'Endurance' ? 3 : 2, at: 0 };
    const weeks = e.at ? (now - e.at) / 6048e5 : 0;
    out[z] = r1(Math.max(1, e.v - Math.max(0, weeks - 2) * 0.1));
  }
  return out;
}

// After a ride: zone, workout level, rating, completed (held targets and didn't bail).
export function updateLevels(levels, { zone, level, rating, completed }, now = Date.now()) {
  if (!zone || level == null) return { levels, change: null };
  const cur = currentLevels(levels, now);
  const P = cur[zone];
  let next;
  // Korey's rule: adjust, but no big jumps either way from one ride — at most +0.5 or −0.5 of a level per ride,
  // so a real change takes a run of rides that agree.
  if (!completed) next = Math.max(P - 0.5, Math.min(P, level - 0.8));              // missed it: step back a little
  else {
    const gain = { easy: 0.8, moderate: 0.4, hard: 0.1, 'very-hard': -0.2, 'all-out': -0.4 }[rating] ?? 0;
    next = Math.max(P, level + gain);
    if (rating === 'all-out' && level > P) next = Math.min(next, P + 0.3);           // big stretch, barely made it
  }
  next = r1(clamp(Math.min(next, P + 0.5), 1, 10));
  const out = structuredClone(levels || initLevels());
  for (const z of ZONES) out[z] ||= { v: cur[z], at: 0 };
  out[zone] = { v: next, at: now };
  // Neighbouring zones move with it a little (threshold fitness lifts sweet spot, and so on).
  const i = ZONES.indexOf(zone);
  for (const j of [i - 1, i + 1]) {
    const nz = ZONES[j]; if (!nz || next <= P) continue;
    const nv = r1(Math.min(10, Math.max(cur[nz], cur[nz] + (next - P) * 0.4)));
    out[nz] = { v: nv, at: out[nz].at };
  }
  return { levels: out, change: { zone, from: P, to: next } };
}

// A higher FTP makes every workout harder, so levels come down (≈ one level per 5% of FTP).
export function adjustForFtp(levels, oldFtp, newFtp, now = Date.now()) {
  if (!oldFtp || !newFtp || oldFtp === newFtp) return levels;
  const pct = (newFtp - oldFtp) / oldFtp * 100;
  const cur = currentLevels(levels, now);
  return Object.fromEntries(ZONES.map((z) => [z, { v: r1(clamp(cur[z] - (z === 'Endurance' ? 0 : pct / 5), 1, 10)), at: levels?.[z]?.at || 0 }]));
}

// How a workout compares with your level in its zone.
export function difficultyFor(levels, w) {
  const zone = zoneOf(w), lv = w?.level ?? levelOf(w, zone);
  if (!zone || lv == null) return null;
  const d = lv - currentLevels(levels)[zone];
  const label = d <= 0 ? 'Achievable' : d <= 1 ? 'Productive' : d <= 1.6 ? 'Stretch' : d <= 2.5 ? 'Breakthrough' : 'Not recommended';
  return { zone, level: lv, mine: currentLevels(levels)[zone], d: r1(d), label };
}
export function recommendLevel(levels, zone, kind = 'productive') {
  const P = currentLevels(levels)[zone];
  return r1(clamp(P + ({ achievable: -0.3, productive: 0.5, stretch: 1.3 }[kind] ?? 0.5), 1, 10));
}

// ---------------------------------------------------------------- FTP detection
// rides: history entries (newest first or any order) with { sport, startedAt, ref, test, name, workoutId, zone,
// level, rating, summary: { best1, best5, best20, compliance, secs } }.
export function detectFtp(rides, ftp, now = Date.now()) {
  if (!ftp) return null;
  const DAY = 864e5;
  const recent = (rides || []).filter((r) => r.sport === 'bike' && r.summary && now - r.startedAt < 56 * DAY && now >= r.startedAt);
  const evidence = [];
  // 1) A ramp test in the last 4 weeks is the strongest single answer.
  const test = recent.filter((r) => r.test === 'ramp' && r.summary.best1 && now - r.startedAt < 28 * DAY).sort((a, b) => b.startedAt - a.startedAt)[0];
  // 2) Max-effort floors: FTP is at least 95% of any 20-minute best, and at least the 2-point critical power of hard 5/20 efforts.
  let floor = 0, floorWhy = '';
  for (const r of recent) {
    const { best5 = 0, best20 = 0 } = r.summary;
    if (best20 && best20 * 0.95 > floor) { floor = best20 * 0.95; floorWhy = `95% of your 20-minute best (${best20} W, ${new Date(r.startedAt).toLocaleDateString()})`; }
    if (best5 && best20 && best5 > best20 * 1.08 && best20 > 0.9 * (r.ref || ftp) && (r.rating === 'all-out' || r.rating === 'very-hard')) {
      const cp = (best20 * 1200 - best5 * 300) / 900;
      if (cp * 0.97 > floor) { floor = cp * 0.97; floorWhy = `critical power from all-out 5 and 20-minute efforts (${Math.round(cp)} W)`; }
    }
  }
  // 3) Submaximal: structured work above sweet spot, how well you held it and how it felt.
  const W = { 'Sweet Spot': 0.4, Threshold: 1, 'VO2 Max': 0.8, Anaerobic: 0.3 };
  const ADJ = { easy: 0.045, moderate: 0.025, hard: 0.005, 'very-hard': -0.01, 'all-out': -0.025 };
  let sw = 0, sv = 0;
  for (const r of recent) {
    const z = r.zone, w = W[z];
    if (!w || !r.rating || !r.ref) continue;
    const held = r.summary.compliance ?? 0;
    const adj = held < 70 ? -0.04 : ADJ[r.rating] ?? 0;
    // harder workouts tell more; older rides count less (half weight after 3 weeks)
    const wt = w * clamp((r.level || 3) / 5, 0.4, 1.6) * 0.5 ** ((now - r.startedAt) / (21 * DAY));
    sv += wt * r.ref * (1 + adj); sw += wt;
    evidence.push({ name: r.name, date: r.startedAt, rating: r.rating, held, implied: Math.round(r.ref * (1 + adj)) });
  }
  let est = null, basis = '', confidence = 0;
  if (test) {
    est = test.summary.best1 * 0.75; basis = `your ramp test on ${new Date(test.startedAt).toLocaleDateString()} (75% of ${test.summary.best1} W)`; confidence = 0.9;
  } else if (sw >= 1.2) {
    est = sv / sw; basis = `${evidence.length} recent structured ride${evidence.length > 1 ? 's' : ''} — how you held the targets and how they felt`;
    confidence = clamp(sw / 4, 0.3, 0.85);
  }
  if (floor > (est || 0) && floor > ftp) { est = floor; basis = floorWhy; confidence = Math.max(confidence, 0.7); }
  if (est == null) return { ftp, change: 0, ready: false, need: 'A few structured rides (sweet spot, threshold or VO2) with a rating after each — or a ramp test.', evidence };
  // Move at most 6% at a time unless a test says otherwise; round to whole watts.
  const cap = test ? 0.15 : 0.06;
  const next = Math.round(clamp(est, ftp * (1 - cap), ftp * (1 + cap)));
  const change = next - ftp;
  const worth = Math.abs(change) >= Math.max(4, ftp * 0.02);
  return { ftp: next, change, ready: worth, basis, confidence: r1(confidence), evidence: evidence.slice(0, 6) };
}

// ---------------------------------------------------------------- training phases (Base → Build → Specialty)
// cyc: { event?: 'YYYY-MM-DD', eventName?, volume: 'low'|'mid'|'high' }. Without an event, a rolling 12-week cycle.
const DAYMS = 864e5;
const isoDay = (s) => Date.parse(s + 'T12:00:00');
export function phaseOn(date, cyc = {}) {
  const t = isoDay(date);
  let phase, week, recovery;
  if (cyc.event && isoDay(cyc.event) >= t) {
    const wk = Math.floor((isoDay(cyc.event) - t + 72e5) / (7 * DAYMS));   // weeks to go (0 = race week)
    if (wk === 0) return { phase: 'Race week', week: 0, recovery: false, taper: true };
    if (wk <= 6) { phase = 'Specialty'; week = 7 - wk; }
    else if (wk <= 14) { phase = 'Build'; week = 15 - wk; }
    else { phase = 'Base'; week = ((wk - 15) % 12) + 1; }
    recovery = phase !== 'Specialty' ? (wk % 4 === 3) : wk === 3;
    return { phase, week, recovery, weeksToGo: wk, taper: wk <= 1 };
  }
  const n = Math.floor((t - isoDay('2026-01-05') + 72e5) / (7 * DAYMS));   // Monday-anchored (2 h of slack: summer time is an hour short)
  const c = ((n % 12) + 12) % 12;
  phase = c < 6 ? 'Base' : c < 10 ? 'Build' : 'Specialty';
  week = c < 6 ? c + 1 : c < 10 ? c - 5 : c - 9;
  recovery = c % 4 === 3;
  return { phase, week, recovery };
}
// Zones for the quality slots of each phase, in rotation.
const QZ = {
  Base: ['Sweet Spot', 'Tempo', 'Sweet Spot', 'Threshold'],
  Build: ['Threshold', 'VO2 Max', 'Sweet Spot', 'VO2 Max'],
  Specialty: ['VO2 Max', 'Threshold', 'Anaerobic', 'Threshold'],
  'Race week': ['Tempo'],
};
// For a 70.3 (cyc.tri): a long steady effort, so the quality rides stay around threshold — no anaerobic work.
const QZ_TRI = {
  Base: ['Sweet Spot', 'Tempo', 'Sweet Spot', 'Threshold'],
  Build: ['Threshold', 'Sweet Spot', 'VO2 Max', 'Threshold'],
  // Race-specific: threshold and sweet spot (no tempo — the long ride and brick carry the race-power work), so the
  // quality ride doesn't get easier as the race gets closer (with one quality ride a week, slots 0 and 2 are used).
  Specialty: ['Threshold', 'Sweet Spot', 'Sweet Spot', 'Threshold'],
  'Race week': ['Tempo'],
};
// phIn: a phase from the race plan (main.js ridePhase) — on the race week it replaces phaseOn (no recovery weeks).
export function qualityZone(date, cyc, qIdx, phIn = null) {
  const ph = phIn || phaseOn(date, cyc);
  if (ph.recovery || ph.taper && ph.weeksToGo === 0) return 'Endurance';
  const list = (cyc.tri ? QZ_TRI : QZ)[ph.phase] || QZ.Base;
  const wk = Math.floor(isoDay(date) / (7 * DAYMS));
  return list[(wk * 2 + qIdx) % list.length];
}
export const VOLUME_MIN = { low: { Q: 60, E: 60, L: 90 }, mid: { Q: 75, E: 75, L: 120 }, high: { Q: 90, E: 90, L: 150 } };
