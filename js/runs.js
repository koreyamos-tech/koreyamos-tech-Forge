// Run workouts made to order: pick a type (Endurance, Tempo, Power, Threshold, VO2) and a length, get three
// options — easier, productive, harder. Targets are fractions of Stryd Critical Power, in Stryd's zones:
// Easy < 80% CP, Moderate 80–90%, Threshold 90–100%, Interval 100–115%. "Power" = 70.3 race power (82–87% CP).
// Pure: `node tests/runs.test.mjs`. Ids look like `rx:<type>:<0|1|2>:<minutes>` and are rebuilt from the id.

const sec = (min) => Math.round(min * 60);
const S = (min, p, label) => ({ d: sec(min), p, label });
const R = (min, p, p2, label) => ({ d: sec(min), p, p2, label });
const rep = (n, steps) => Array.from({ length: n }, () => steps.map((s) => ({ ...s }))).flat();

export const TYPES = [
  ['endurance', 'Endurance'], ['tempo', 'Tempo'], ['power', 'Power'], ['threshold', 'Threshold'], ['vo2', 'VO2'],
];
export const TYPE_NAME = Object.fromEntries(TYPES);
export const VARIANTS = ['Easier', 'Productive', 'Harder'];
export const LENGTHS = [30, 40, 50, 60, 75, 90];

const WHY = {
  endurance: 'Easy aerobic running builds the engine and the durability for the 21 km without costing recovery for the key sessions.',
  tempo: 'Moderate-zone running (80–90% CP) raises the power you can hold comfortably for a long time.',
  power: '70.3 race power (82–87% CP): the pace you’ll hold off the bike, so it feels controlled on race day.',
  threshold: 'Threshold work (90–100% CP) lifts your CP — the ceiling every other zone hangs from.',
  vo2: 'Short hard repeats (100–115% CP) raise your top end, which makes race power feel easier.',
};

// n repeats of (work + rest) in the time between warm-up and cool-down: work shrinks (to ≥ 1.5 min) when the run is
// short, and leftover time on a long run becomes easy running before the main set.
function blocks(left, work, rest, lo, hi, p, label, restP, restLabel) {
  let n = Math.max(lo, Math.min(hi, Math.floor((left + rest) / (work + rest))));
  let w = work;
  if (n * w + (n - 1) * rest > left) w = Math.max(1.5, Math.floor(((left - (n - 1) * rest) / n) * 2) / 2);
  const used = n * w + (n - 1) * rest, extra = Math.round(left - used);
  const set = rep(n, [S(w, p, label), S(rest, restP, restLabel)]).slice(0, -1);
  return { n, w, steps: [...(extra >= 2 ? [S(extra, 0.74, 'Easy')] : []), ...set] };
}

function build(type, v, min) {
  const wu = min >= 60 ? 12 : 10, cd = 5;
  const warm = [R(wu, 0.6, 0.78, 'Warm-up')], cool = [S(cd, 0.65, 'Cool-down')];
  const left = min - wu - cd;
  if (type === 'endurance') {
    const main = min - 5 - cd;
    if (v === 0) return { name: `Easy run ${min} min`, steps: [R(5, 0.6, 0.74, 'Warm-up'), S(main, 0.74, 'Easy'), ...cool], desc: 'Conversational the whole way.' };
    if (v === 1) return { name: `Steady run ${min} min`, steps: [R(5, 0.6, 0.76, 'Warm-up'), S(main, 0.77, 'Steady'), ...cool], desc: 'Top of the Easy zone — relaxed but purposeful.' };
    const fin = Math.min(15, Math.max(8, Math.round(main * 0.2)));
    return { name: `Steady + race-power finish ${min} min`, steps: [R(5, 0.6, 0.76, 'Warm-up'), S(main - fin, 0.77, 'Steady'), S(fin, 0.85, '70.3 run power'), ...cool],
      desc: 'Steady, then the last minutes at race power — holding form when tired.' };
  }
  if (type === 'tempo') {
    const [work, rest, p] = [[8, 2, 0.84], [10, 2, 0.86], [15, 3, 0.87]][v];
    const b = blocks(left, work, rest, 2, 6, p, 'Moderate', 0.7, 'Easy');
    return { name: `Tempo ${b.n}×${b.w}`, steps: [...warm, ...b.steps, ...cool],
      desc: `${b.n} blocks of ${b.w} min in the Moderate zone (${Math.round(p * 100)}% CP) with ${rest}-min easy jogs.` };
  }
  if (type === 'power') {
    if (v === 2) {
      const block = Math.max(12, Math.min(45, left)), extra = Math.round(left - block);
      return { name: `70.3 run power ${block} min continuous`, steps: [...warm, ...(extra >= 2 ? [S(extra, 0.74, 'Easy')] : []), S(block, 0.85, '70.3 run power'), ...cool],
        desc: 'One continuous block at race power — patience and form.' };
    }
    const [work, rest] = [[5, 1.5], [10, 2]][v];
    const b = blocks(left, work, rest, 2, 6, 0.85, '70.3 run power', 0.7, 'Easy');
    return { name: `70.3 run power ${b.n}×${b.w}`, steps: [...warm, ...b.steps, ...cool],
      desc: `Race power (82–87% CP) in ${b.w}-minute blocks with short easy jogs.` };
  }
  if (type === 'threshold') {
    const [work, rest, p] = [[6, 2, 0.95], [8, 2, 0.97], [12, 3, 0.97]][v];
    const b = blocks(left, work, rest, 2, 5, p, 'Threshold', 0.65, 'Jog');
    return { name: `Threshold ${b.n}×${b.w}`, steps: [...warm, ...b.steps, ...cool],
      desc: `${b.n} × ${b.w} min at ${Math.round(p * 100)}% CP with ${rest}-min jogs.` };
  }
  if (type === 'vo2') {
    const [work, rest, p] = [[2, 2, 1.05], [3, 2, 1.06], [4, 3, 1.08]][v];
    const b = blocks(left, work, rest, 3, 8, p, 'Interval', 0.62, 'Jog');
    return { name: `VO2 ${b.n}×${b.w}`, steps: [...warm, ...b.steps, ...cool],
      desc: `${b.n} hard repeats of ${b.w} min at ${Math.round(p * 100)}% CP; jog easy between.` };
  }
  return null;
}

export function resolveRun(id) {
  const [pre, type, v, min] = String(id).split(':');
  if (pre !== 'rx' || !TYPE_NAME[type]) return null;
  const vi = Math.max(0, Math.min(2, +v || 0)), m = Math.max(25, Math.min(120, +min || 45));
  const b = build(type, vi, m);
  return b && { id: `rx:${type}:${vi}:${m}`, sport: 'run', generated: true, cat: TYPE_NAME[type], variant: VARIANTS[vi], why: WHY[type], ...b };
}

// The three options for a type and length; `bias` (−1…+1, run feedback) leads with the easier or harder one.
export function runOptions(type, min, bias = 0) {
  const all = [0, 1, 2].map((v) => resolveRun(`rx:${type}:${v}:${min}`)).filter(Boolean);
  if (bias <= -0.75) return [all[0], all[1], all[2]];
  if (bias >= 0.75) return [all[2], all[1], all[0]];
  return [all[1], all[0], all[2]];
}
