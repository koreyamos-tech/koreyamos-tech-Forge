// Workout library. Bike targets are fractions of FTP; run targets are fractions of Stryd Critical Power.
// A step: { d: seconds, p: fraction, p2?: end fraction for ramps, w?: absolute watts, label? }

const m = (min) => Math.round(min * 60);
const S = (min, p, label) => ({ d: m(min), p, label });
const R = (min, p, p2, label) => ({ d: m(min), p, p2, label });
const rep = (n, steps) => Array.from({ length: n }, () => steps.map((s) => ({ ...s }))).flat();

const warm = (min = 10) => [R(min * 0.6, 0.45, 0.65, 'Warm-up'), S(min * 0.4, 0.68, 'Warm-up')];
const cool = (min = 5) => [R(min, 0.6, 0.4, 'Cool-down')];
const runWarm = (min = 10) => [R(min, 0.6, 0.78, 'Warm-up')];
const runCool = (min = 5) => [S(min, 0.65, 'Cool-down')];

export const CATEGORIES = ['Endurance', 'Tempo', 'Sweet Spot', 'Threshold', 'VO2 Max', 'Recovery', 'Test'];

const bike = [
  { id: 'b-recovery-40', name: 'Spin Out', cat: 'Recovery', desc: 'Easy legs. Use after a heavy Tonal leg day or a hard run.',
    steps: [R(5, 0.4, 0.5, 'Warm-up'), S(30, 0.52, 'Easy spin'), ...cool(5)] },
  { id: 'b-end-60', name: 'Long Haul 60', cat: 'Endurance', desc: 'Steady Zone 2. Builds the aerobic engine without costing recovery.',
    steps: [...warm(10), S(45, 0.68, 'Endurance'), ...cool(5)] },
  { id: 'b-end-90', name: 'Long Haul 90', cat: 'Endurance', desc: 'Longer Zone 2 with a few cadence lifts to stay sharp.',
    steps: [...warm(10), S(20, 0.68), S(5, 0.72, 'High cadence 95+'), S(20, 0.68), S(5, 0.72, 'High cadence 95+'), S(25, 0.68), ...cool(5)] },
  { id: 'b-tempo-2x20', name: 'Tempo 2×20', cat: 'Tempo', desc: 'Sustained, comfortably hard. Good duathlon bike-leg pacing.',
    steps: [...warm(10), S(20, 0.8, 'Tempo'), S(5, 0.55, 'Recover'), S(20, 0.8, 'Tempo'), ...cool(5)] },
  { id: 'b-ss-3x12', name: 'Sweet Spot 3×12', cat: 'Sweet Spot', desc: 'The most time-efficient FTP builder. Steady pressure, smooth pedaling.',
    steps: [...warm(10), ...rep(3, [S(12, 0.9, 'Sweet spot'), S(4, 0.55, 'Recover')]), ...cool(5)] },
  { id: 'b-ss-2x20', name: 'Sweet Spot 2×20', cat: 'Sweet Spot', desc: 'Long sweet-spot blocks. Sit still and hold it.',
    steps: [...warm(10), S(20, 0.89, 'Sweet spot'), S(5, 0.55, 'Recover'), S(20, 0.91, 'Sweet spot'), ...cool(5)] },
  { id: 'b-ss-hitch-30', name: 'Rig Sweet Spot 30', cat: 'Sweet Spot', desc: 'Short enough for a hitch day. Works well on the BikeErg.',
    steps: [R(5, 0.5, 0.7, 'Warm-up'), ...rep(2, [S(8, 0.88, 'Sweet spot'), S(2, 0.55, 'Recover')]), S(5, 0.5, 'Cool-down')] },
  { id: 'b-thr-3x10', name: 'Threshold 3×10', cat: 'Threshold', desc: 'Right at FTP. Raises the ceiling for every other zone.',
    steps: [...warm(12), ...rep(3, [S(10, 1.0, 'Threshold'), S(5, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-ou-3x9', name: 'Over-Unders', cat: 'Threshold', desc: 'Surge above FTP, settle just below. Teaches you to clear fatigue under load.',
    steps: [...warm(10), ...rep(3, [...rep(3, [S(2, 0.95, 'Under'), S(1, 1.08, 'Over')]), S(5, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-vo2-5x3', name: 'VO2 5×3', cat: 'VO2 Max', desc: 'Hard 3-minute efforts. Breathing should be maxed by minute two.',
    steps: [...warm(12), ...rep(5, [S(3, 1.2, 'VO2'), S(3, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-vo2-3030', name: '30/30s', cat: 'VO2 Max', desc: '3 sets of 8 × 30 s on / 30 s off. Hyrox-friendly repeatability.',
    steps: [...warm(10), ...rep(3, [...rep(8, [S(0.5, 1.3, 'On'), S(0.5, 0.5, 'Off')]), S(5, 0.5, 'Set break')]), ...cool(5)] },
  { id: 'b-hitch-vo2-25', name: 'Rig VO2 25', cat: 'VO2 Max', desc: 'Quick BikeErg session: 6 × 1 min hard. Fits between shift and sleep.',
    steps: [R(6, 0.5, 0.7, 'Warm-up'), ...rep(6, [S(1, 1.25, 'Hard'), S(1.5, 0.5, 'Easy')]), S(4, 0.5, 'Cool-down')] },
  { id: 'b-openers', name: 'Race Openers', cat: 'Tempo', desc: 'Day before a duathlon. Wakes the legs without tiring them.',
    steps: [...warm(10), ...rep(3, [S(1, 1.05, 'Opener'), S(2, 0.55, 'Easy')]), ...rep(3, [S(0.25, 1.4, 'Spin up'), S(1.75, 0.55, 'Easy')]), ...cool(5)] },
  { id: 'b-ramp', name: 'Ramp FTP Test', cat: 'Test', test: 'ramp',
    desc: 'Starts easy, adds 20 W every minute until you can’t hold it. FTP = 75% of your best minute. Tap End when you fail.',
    steps: [S(5, 0.5, 'Warm-up'), ...Array.from({ length: 30 }, (_, k) => ({ d: 60, w: 100 + 20 * k, label: `Ramp ${k + 1}` }))] },
];

const run = [
  { id: 'r-easy-40', name: 'Easy 40', cat: 'Endurance', desc: 'Conversational. Stryd Easy zone (65–80% CP).',
    steps: [...runWarm(5), S(30, 0.76, 'Easy'), ...runCool(5)] },
  { id: 'r-long-75', name: 'Long Run 75', cat: 'Endurance', desc: 'Distance builder. Stay patient at the end.',
    steps: [...runWarm(10), S(60, 0.77, 'Steady'), ...runCool(5)] },
  { id: 'r-mod-3x10', name: 'Moderate 3×10', cat: 'Tempo', desc: 'Stryd Moderate zone. Duathlon run-leg rhythm.',
    steps: [...runWarm(10), ...rep(3, [S(10, 0.86, 'Moderate'), S(2, 0.7, 'Easy')]), ...runCool(5)] },
  { id: 'r-thr-3x8', name: 'Threshold 3×8', cat: 'Threshold', desc: 'Right under CP. Comfortably hard, controlled breathing.',
    steps: [...runWarm(12), ...rep(3, [S(8, 0.97, 'Threshold'), S(2, 0.7, 'Easy')]), ...runCool(5)] },
  { id: 'r-cp-6x3', name: 'CP Intervals 6×3', cat: 'VO2 Max', desc: 'Stryd Interval zone (100–115% CP).',
    steps: [...runWarm(12), ...rep(6, [S(3, 1.06, 'Interval'), S(2, 0.65, 'Jog')]), ...runCool(5)] },
  { id: 'r-strides', name: 'Easy + Strides', cat: 'Recovery', desc: 'Easy run finished with 6 quick strides.',
    steps: [...runWarm(5), S(20, 0.75, 'Easy'), ...rep(6, [S(0.33, 1.2, 'Stride'), S(1, 0.65, 'Walk/Jog')]), ...runCool(3)] },
];

bike.forEach((w) => (w.sport = 'bike'));
run.forEach((w) => (w.sport = 'run'));
export const LIBRARY = [...bike, ...run];

// Expand to absolute watts with start times.
export function compile(workout, ref) {
  let t = 0;
  const steps = workout.steps.map((s, i) => {
    const from = s.w ?? Math.round(s.p * ref);
    const to = s.w ?? Math.round((s.p2 ?? s.p) * ref);
    const st = { i, start: t, d: s.d, from, to, label: s.label || '', pct: s.w ? s.w / ref : s.p, pct2: s.w ? s.w / ref : (s.p2 ?? s.p) };
    t += s.d;
    return st;
  });
  return { steps, total: t };
}

export function targetAt(compiled, t) {
  const s = compiled.steps.find((x) => t >= x.start && t < x.start + x.d) || compiled.steps[compiled.steps.length - 1];
  const f = s.d ? Math.min(1, Math.max(0, (t - s.start) / s.d)) : 0;
  return { step: s, watts: Math.round(s.from + (s.to - s.from) * f) };
}

// Planned stress score and intensity factor (from the plan, not the ride).
export function plannedLoad(workout, ref = 250) {
  let sum4 = 0, secs = 0;
  // Ramp tests: assume you fail around 133% of FTP (the 1-minute step that sets 75% = FTP).
  const steps = workout.test === 'ramp'
    ? workout.steps.filter((s) => !s.w || s.w <= ref * 1.33)
    : workout.steps;
  for (const s of steps) {
    for (let k = 0; k < s.d; k += 5) {
      const f = s.d ? k / s.d : 0;
      const p = s.w ? s.w / ref : s.p + ((s.p2 ?? s.p) - s.p) * f;
      sum4 += p ** 4 * Math.min(5, s.d - k); secs += Math.min(5, s.d - k);
    }
  }
  const IF = secs ? (sum4 / secs) ** 0.25 : 0;
  return { IF, TSS: Math.round((secs * IF * IF) / 36), secs };
}

export function zoneColor(pct, sport = 'bike') {
  if (sport === 'run') {
    if (pct < 0.8) return 'var(--z2)';
    if (pct < 0.9) return 'var(--z3)';
    if (pct < 1.0) return 'var(--z4)';
    if (pct < 1.15) return 'var(--z5)';
    return 'var(--z6)';
  }
  if (pct < 0.56) return 'var(--z1)';
  if (pct < 0.76) return 'var(--z2)';
  if (pct < 0.91) return 'var(--z3)';
  if (pct < 1.06) return 'var(--z4)';
  if (pct < 1.21) return 'var(--z5)';
  return 'var(--z6)';
}

export const fmtDur = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
};
