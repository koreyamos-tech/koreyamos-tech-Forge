// 70.3 (half-Ironman) readiness: compares the last six weeks of training (Strava — Stryd runs, Zwift/TrainerRoad
// rides, swims — plus Forge rides) with what the race asks for at this point of the season, ranks the gaps
// (limiters) and picks a workout for each. Pure functions, no page code: `node tests/tri.test.mjs`.
//
// Targets are coaching rules of thumb for an age-group 70.3 build, not lab science: frequency per sport,
// the longest session in each, bricks (a run soon after a ride), and some race-pace running. Race-day power
// ranges are starting points to refine in brick sessions.

const DAY = 864e5, MIN = 60;
export const RACE = { swim: 1900, bike: 90000, run: 21097 };
export const WINDOW_DAYS = 42;      // frequency and volume
export const LONG_DAYS = 56;        // longest session
export const BRICK_GAP_MIN = 60;    // a run that starts within an hour of the ride ending counts (time to change and set up the treadmill)

// Per phase: sessions a week (n), longest session (bike/run minutes, swim metres), bricks a week, endurance hours a week.
export const TARGETS = {
  base:     { swim: { n: 2, long: 1500 }, bike: { n: 3, long: 120 }, run: { n: 3, long: 70 },  brick: 0.5, hrs: 7 },
  build:    { swim: { n: 2, long: 1900 }, bike: { n: 3, long: 150 }, run: { n: 3, long: 85 },  brick: 0.5, hrs: 8 },
  specific: { swim: { n: 3, long: 2200 }, bike: { n: 3, long: 180 }, run: { n: 3, long: 100 }, brick: 1,   hrs: 9 },
};
export const PHASE_LABEL = { base: 'Base', build: 'Build', specific: 'Race-specific', taper: 'Taper', race: 'Race week' };

export function phaseFor(weeksToGo) {
  if (weeksToGo == null) return 'base';
  if (weeksToGo < 1) return 'race';
  if (weeksToGo < 2.5) return 'taper';
  if (weeksToGo <= 12) return 'specific';
  if (weeksToGo <= 20) return 'build';
  return 'base';
}

const secsOf = (a) => a.summary?.secs || 0;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const r5 = (x) => Math.round(x / 5) * 5;
export const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(Math.round(m % 60)).padStart(2, '0')}` : ''}` : `${Math.round(m)} min`);

// Rides followed by a run that starts within BRICK_GAP_MIN of the ride's end.
export function findBricks(acts) {
  const rides = acts.filter((a) => a.sport === 'bike'), runs = acts.filter((a) => a.sport === 'run' && secsOf(a) >= 600);
  const out = [];
  for (const r of rides) {
    const end = r.startedAt + secsOf(r) * 1000;
    const run = runs.find((x) => x.startedAt >= end - 5 * 60e3 && x.startedAt - end <= BRICK_GAP_MIN * 60e3);
    if (run) out.push({ ride: r, run, gapMin: Math.max(0, Math.round((run.startedAt - end) / 60e3)) });
  }
  return out;
}

export function analyze(acts, { ftp = 200, cp = 250, raceDate = null, raceName = '', where = 'home', now = Date.now(), swimLevel = 1, bias = {} } = {}) {
  const since = now - WINDOW_DAYS * DAY, longSince = now - LONG_DAYS * DAY, wk = WINDOW_DAYS / 7;
  const recent = acts.filter((a) => a.startedAt >= since && a.startedAt <= now);
  const longWin = acts.filter((a) => a.startedAt >= longSince && a.startedAt <= now);
  const weeksToGo = raceDate ? (Date.parse(raceDate + 'T12:00:00') - now) / (7 * DAY) : null;
  const phase = phaseFor(weeksToGo == null ? null : Math.round(weeksToGo));
  const T = TARGETS[phase === 'taper' || phase === 'race' ? 'specific' : phase];

  const disc = {};
  for (const s of ['swim', 'bike', 'run']) {
    const list = recent.filter((a) => a.sport === s);
    const longList = longWin.filter((a) => a.sport === s);
    const longest = longList.reduce((b, a) => ((s === 'swim' ? a.summary?.distance || 0 : secsOf(a)) > (b ? (s === 'swim' ? b.summary?.distance || 0 : secsOf(b)) : -1) ? a : b), null);
    disc[s] = {
      n: list.length, perWk: +(list.length / wk).toFixed(1), hrsWk: +(list.reduce((t, a) => t + secsOf(a), 0) / 3600 / wk).toFixed(1),
      longest, longMin: longest ? Math.round(secsOf(longest) / MIN) : 0, longM: longest ? Math.round(longest.summary?.distance || 0) : 0,
      target: T[s],
    };
  }
  const bricks = findBricks(recent);
  const bricksPerWk = +(bricks.length / wk).toFixed(2);
  const hrsWk = +(disc.swim.hrsWk + disc.bike.hrsWk + disc.run.hrsWk).toFixed(1);

  // Running intensity (Stryd power through Strava): any run averaging ≥ 82% of CP counts as race pace or harder.
  const powered = recent.filter((a) => a.sport === 'run' && (a.summary?.np || a.summary?.avgPower));
  const pw = (a) => a.summary.np || a.summary.avgPower;
  const racePaceRuns = cp ? powered.filter((a) => pw(a) / cp >= 0.82).length : 0;
  const runShare = powered.length && cp ? Math.round(median(powered.map((a) => pw(a) / cp)) * 100) : null;
  // Efficiency (power per heartbeat) on runs: last 3 weeks vs the 5 before.
  const ef = (from, to) => median(acts.filter((a) => a.sport === 'run' && a.summary?.avgHr && (a.summary?.avgPower || a.summary?.np) && a.startedAt >= from && a.startedAt < to)
    .map((a) => (a.summary.avgPower || a.summary.np) / a.summary.avgHr));
  const efNow = ef(now - 21 * DAY, now + 1), efBefore = ef(now - 56 * DAY, now - 21 * DAY);
  const efChange = efNow && efBefore ? Math.round((efNow / efBefore - 1) * 100) : null;

  const checks = [];
  const add = (c) => checks.push({ sev: +clamp01(c.sev).toFixed(2), ...c });
  const early = phase === 'base' ? 0.5 : 1;   // race-specific work matters less in base
  const brickW = phase === 'base' ? 0.4 : 1;

  // ---- swim
  const sw = disc.swim;
  // A swim level you've moved past counts as your longest non-stop swim (Strava swims don't say how far you went without stopping).
  const swLv = Math.max(1, Math.min(10, Math.round(swimLevel) || 1)), swCan = swLv > 1 ? SWIM_LEVELS[swLv - 1].cont : 0;
  if (swCan > sw.longM) sw.longM = swCan;
  if (!sw.n) add({ id: 'swim-none', disc: 'swim', homeOnly: true, sev: 1, title: 'No swims in 6 weeks', evidence: 'Strava shows no swims since ' + new Date(since).toLocaleDateString([], { month: 'short', day: 'numeric' }) + '.',
    why: 'The 1.9 km swim is where a race can end before it starts. Two short swims a week build feel for the water faster than one long one.', fix: ['tri:swim-tech:auto'] });
  else {
    if (sw.perWk < T.swim.n) add({ id: 'swim-freq', disc: 'swim', homeOnly: true, sev: 0.8 * (1 - sw.perWk / T.swim.n), title: `Swimming ${sw.perWk}× a week`, evidence: `${sw.n} swims in 6 weeks; aim for ${T.swim.n} a week.`,
      why: 'Swim skill fades fast — frequency beats length.', fix: ['tri:swim-aer:auto'] });
    if (sw.longM < T.swim.long) { const next = Math.min(T.swim.long, Math.max(1000, Math.round((sw.longM + 300) / 100) * 100));
      add({ id: 'swim-long', disc: 'swim', homeOnly: true, sev: 0.8 * (1 - sw.longM / T.swim.long), title: `Longest swim ${sw.longM} m`, evidence: `Race swim is 1,900 m; build to ${T.swim.long.toLocaleString()} m continuous.`,
        why: 'Knowing you can swim the whole distance without stopping keeps race-morning nerves down.', fix: ['tri:swim-long:auto'] }); }
  }
  // ---- bike
  const bk = disc.bike;
  if (bk.longMin < T.bike.long) { const next = Math.min(T.bike.long, Math.max(90, r5(bk.longMin + 20)));
    add({ id: 'bike-long', disc: 'bike', sev: 0.9 * (1 - bk.longMin / T.bike.long), title: bk.longMin ? `Longest ride ${fmtMin(bk.longMin)}` : 'No rides lately',
      evidence: `The 90 km bike takes most people 2½–3½ h. Build your long ride toward ${fmtMin(T.bike.long)}.`,
      why: 'Long rides train the body to burn fat, eat on the move and stay in position — the 60–75 min rides you do now don’t get there.', fix: [`tri:bike-long:${next}`] }); }
  if (bk.perWk < T.bike.n) add({ id: 'bike-freq', disc: 'bike', sev: 0.6 * (1 - bk.perWk / T.bike.n), title: `Riding ${bk.perWk}× a week`, evidence: `${bk.n} rides in 6 weeks; aim for ${T.bike.n} a week.`,
    why: 'The bike is the longest leg; a third weekly ride is the biggest single fitness gain for the whole race.', fix: ['tri:bike-race:75'] });
  // ---- run
  const rn = disc.run;
  if (rn.longMin < T.run.long) { const next = Math.min(T.run.long, Math.max(50, r5(rn.longMin + 10)));
    add({ id: 'run-long', disc: 'run', sev: 0.9 * (1 - rn.longMin / T.run.long), title: rn.longMin ? `Longest run ${fmtMin(rn.longMin)}` : 'No runs lately',
      evidence: `The 21.1 km run comes after 3 h on the bike. Build your long run toward ${fmtMin(T.run.long)}, about 10 min more each week.`,
      why: 'Run durability — holding form and power late — is what the half-marathon off the bike asks for.', fix: [`tri:run-long:${next}`] }); }
  if (rn.perWk < T.run.n) add({ id: 'run-freq', disc: 'run', sev: 0.6 * (1 - rn.perWk / T.run.n), title: `Running ${rn.perWk}× a week`, evidence: `${rn.n} runs in 6 weeks; aim for ${T.run.n} a week.`,
    why: 'Frequent easy running builds durability with little injury risk.', fix: ['tri:run-easy:40'] });
  if (powered.length >= 3 && !racePaceRuns) add({ id: 'run-pace', disc: 'run', sev: 0.45 * early, title: 'No race-pace running', evidence: `Your runs average ${runShare}% of CP (Stryd); none at the ~82–87% you’ll race at.`,
    why: 'A little running at race power teaches the pace and makes it feel normal on the day.', fix: ['tri:run-race:50'] });
  if (efChange != null && efChange <= -5) add({ id: 'run-ef', disc: 'run', sev: 0.35, title: 'Running efficiency slipping', evidence: `Power per heartbeat on runs is down ${-efChange}% vs the weeks before (Stryd + heart rate).`,
    why: 'Usually fatigue, heat or poor sleep. Keep runs easy for a week and check sleep and readiness.', fix: ['tri:run-easy:40'] });
  // ---- bricks
  if (bricksPerWk < T.brick) add({ id: 'brick', disc: 'brick', sev: 0.7 * (1 - bricksPerWk / T.brick) * brickW, title: bricks.length ? `${bricks.length} brick${bricks.length > 1 ? 's' : ''} in 6 weeks` : 'No brick workouts',
    evidence: `Nothing in 6 weeks had a run within an hour of a ride. Aim for ${T.brick >= 1 ? 'one a week' : 'one every two weeks'}.`,
    why: 'Running on tired cycling legs feels wrong until you practise it. Ride first, change, then run — two separate workouts.', fix: ['tri:brick-bike:60', 'tri:brick-run:20'] });
  // ---- overall volume (Race tab only — no single workout fixes it)
  if (hrsWk < T.hrs) add({ id: 'volume', disc: 'all', sev: 0.4 * (1 - hrsWk / T.hrs), title: `${hrsWk} h a week of swim/bike/run`, evidence: `${PHASE_LABEL[phase]} phase usually runs ${T.hrs}+ h a week (strength not counted).`,
    why: 'Add time gradually — about 10% a week — mostly as easy aerobic work.', fix: [] });

  checks.sort((a, b) => b.sev - a.sev);
  // Top of the home screen: the three biggest gaps with a workout, one per sport, swims only at home.
  const seen = new Set(), top = [];
  for (const c of checks) {
    if (c.sev < 0.15 || !c.fix.length || seen.has(c.disc) || (c.homeOnly && where !== 'home')) continue;
    seen.add(c.disc); top.push(c);
    if (top.length === 3) break;
  }
  const onTrack = [];
  if (sw.n && sw.perWk >= T.swim.n) onTrack.push(`Swimming ${sw.perWk}× a week`);
  if (bk.longMin >= T.bike.long) onTrack.push(`Long ride ${fmtMin(bk.longMin)}`);
  if (rn.longMin >= T.run.long) onTrack.push(`Long run ${fmtMin(rn.longMin)}`);
  if (bk.perWk >= T.bike.n) onTrack.push(`Riding ${bk.perWk}× a week`);
  if (rn.perWk >= T.run.n) onTrack.push(`Running ${rn.perWk}× a week`);
  if (bricksPerWk >= T.brick && bricks.length) onTrack.push(`${bricks.length} bricks`);
  if (efChange != null && efChange >= 3) onTrack.push(`Run efficiency up ${efChange}%`);

  // How ready each leg is right now (0–100): half how often you train it, half your longest session vs the target;
  // the run also counts bricks (running off the bike). Overall weights the legs by their share of race time.
  const part = (v, t) => Math.min(1, t ? v / t : 0);
  const ready = {
    swim: Math.round(100 * (0.5 * part(sw.perWk, T.swim.n) + 0.5 * part(sw.longM, T.swim.long))),
    bike: Math.round(100 * (0.5 * part(bk.perWk, T.bike.n) + 0.5 * part(bk.longMin, T.bike.long))),
    run: Math.round(100 * (0.4 * part(rn.perWk, T.run.n) + 0.4 * part(rn.longMin, T.run.long) + 0.2 * part(bricksPerWk, T.brick))),
  };
  ready.overall = Math.round(0.15 * ready.swim + 0.5 * ready.bike + 0.35 * ready.run);
  // The next step for each long session: a little past your longest recent one, capped at the phase target.
  const next = {
    // Feedback moves these: rides/runs that felt easy lately add 15/10 min, hard or unfinished ones take it off.
    'bike-long': Math.min(Math.max(T.bike.long, 90), Math.max(75, r5(bk.longMin + 20 + Math.round(15 * (bias.bike || 0))))),
    'run-long': Math.min(T.run.long + 10, Math.max(40, r5(rn.longMin + 10 + Math.round(10 * (bias.run || 0))))),
    'swim-long': Math.min(T.swim.long, Math.max(1000, Math.round((sw.longM + 300) / 100) * 100)),
    'run-race': phase === 'specific' || phase === 'taper' ? 60 : 50,
  };
  return {
    next, ready, phase, weeksToGo: weeksToGo == null ? null : Math.max(0, Math.round(weeksToGo)), raceDate, raceName, where, targets: T, disc, bricks, bricksPerWk, hrsWk,
    run: { powered: powered.length, racePaceRuns, medianPctCp: runShare, efChange }, checks, top, onTrack,
    race: raceTargets({ ftp, cp }),
  };
}

// Race-day starting points: bike 76–80% FTP (a typical age-group 70.3 intensity), run 82–87% CP off the bike.
export function raceTargets({ ftp, cp }) {
  return {
    bike: ftp ? [Math.round(ftp * 0.76), Math.round(ftp * 0.8)] : null,
    run: cp ? [Math.round(cp * 0.82), Math.round(cp * 0.87)] : null,
  };
}

// ---------------------------------------------------------------- workouts for the fixes
// Bike targets are fractions of FTP, run targets fractions of CP (same step shape as workouts.js).
const S = (min, p, label) => ({ d: Math.round(min * 60), p, label });
const R = (min, p, p2, label) => ({ d: Math.round(min * 60), p, p2, label });
const rep = (n, steps) => Array.from({ length: n }, () => steps.map((s) => ({ ...s }))).flat();

// ---------------------------------------------------------------- swim: levels 1–10, beginner → 70.3
// Korey is new to swimming, so swims are built from a level, not a distance: level 1 is 25 m at a time with long rests;
// each level lengthens the longest rep and the non-stop swim until level 10
// swims 1,900 m without stopping. After every swim "How did that feel?" moves the level (swimAdapt).
// cont = longest non-stop swim in that level's long session; rep/n/rest = the main set; pace = seconds per 100 m (estimate).
export const SWIM_LEVELS = [null,
  { rep: 25,  n: 6,  rest: 40, cont: 50,   pace: 210, label: 'First lengths' },
  { rep: 25,  n: 10, rest: 30, cont: 75,   pace: 200, label: 'Beginner' },
  { rep: 50,  n: 6,  rest: 40, cont: 100,  pace: 190, label: 'Beginner' },
  { rep: 50,  n: 8,  rest: 30, cont: 150,  pace: 180, label: 'Getting there' },
  { rep: 100, n: 5,  rest: 40, cont: 200,  pace: 170, label: 'Improver' },
  { rep: 100, n: 7,  rest: 30, cont: 300,  pace: 160, label: 'Improver' },
  { rep: 150, n: 6,  rest: 30, cont: 500,  pace: 150, label: 'Steady swimmer' },
  { rep: 200, n: 5,  rest: 30, cont: 800,  pace: 140, label: 'Steady swimmer' },
  { rep: 300, n: 4,  rest: 30, cont: 1200, pace: 135, label: 'Distance' },
  { rep: 400, n: 4,  rest: 30, cont: 1900, pace: 130, label: '70.3 ready' },
];
// Korey wants three strokes only — freestyle, breaststroke and sidestroke. No kickboards, no drills.
// Freestyle is the race stroke; breaststroke and sidestroke are the easy ones for warming up, recovering and
// (at low levels) keeping moving in the non-stop swim instead of stopping.
export const STROKES = { free: 'Freestyle', breast: 'Breaststroke', side: 'Sidestroke' };
const STROKE_PACE = { free: 1, breast: 1.15, side: 1.2 };
const SW = (k, m, label, note = '') => ({ k, m, label: label || STROKES[k], note });
const REST = (s) => ({ k: 'rest', s, label: 'Rest' });
// A block of reps → steps for the watch (each rep, then rest), and one line of text for the phone.
function block(out, lines, n, step, rest, text) {
  for (let i = 0; i < n; i++) { out.push({ ...step }); if (rest) out.push(REST(rest)); }
  lines.push(text);
}
const reps = (n, m) => (n > 1 ? `${n} × ${m} m` : `${m} m`);
export const SWIM_KINDS = { tech: 'Mixed strokes', aer: 'Freestyle reps', long: 'Non-stop swim' };
export function swimWorkout(kind, level) {
  const lv = Math.max(1, Math.min(10, Math.round(level) || 1)), L = SWIM_LEVELS[lv];
  const steps = [], sets = [];
  const wu = lv <= 3 ? [4, 25] : lv <= 6 ? [4, 50] : [2, 150];
  const wr = lv <= 3 ? 30 : 20;
  block(steps, sets, wu[0], SW('breast', wu[1], 'Warm-up · breaststroke'), wr, `${reps(...wu)} breaststroke, easy, ${wr} s rest`);
  let name, desc;
  if (kind === 'tech') {
    // Freestyle reps with sidestroke between them as the easy stroke.
    const n = Math.max(3, Math.round(L.n / 2)), sm = lv <= 4 ? 25 : 50;
    for (let i = 0; i < n; i++) {
      steps.push(SW('free', L.rep, 'Freestyle')); steps.push(REST(L.rest));
      steps.push(SW('side', sm, 'Sidestroke · easy')); steps.push(REST(20));
    }
    sets.push(`${n} rounds: ${L.rep} m freestyle, ${L.rest} s rest, then ${sm} m sidestroke easy, 20 s rest`);
    block(steps, sets, 2, SW('breast', lv <= 4 ? 25 : 50, 'Breaststroke · steady'), 30, `${reps(2, lv <= 4 ? 25 : 50)} breaststroke steady, 30 s rest`);
    name = `Swim L${lv} · mixed strokes`; desc = 'Freestyle reps with sidestroke and breaststroke as the easy strokes — time in the water without stopping for long.';
  } else if (kind === 'aer') {
    block(steps, sets, L.n, SW('free', L.rep, 'Freestyle · steady'), L.rest, `${reps(L.n, L.rep)} freestyle steady, ${L.rest} s rest — same pace on every one`);
    if (lv >= 5) block(steps, sets, 4, SW('free', 25, 'Freestyle · strong'), 30, '4 × 25 m freestyle strong, 30 s rest');
    name = `Swim L${lv} · freestyle reps`; desc = 'Freestyle repeats with short rests build swim fitness faster than struggling through one long swim.';
  } else {
    const c = L.cont, prev = SWIM_LEVELS[Math.max(1, lv - 1)].cont;
    const bu = Math.min(150, Math.max(25, Math.round(prev / 2 / 25) * 25));
    if (lv >= 3) block(steps, sets, 2, SW('free', bu, 'Freestyle · easy'), 45, `${reps(2, bu)} freestyle easy, 45 s rest`);
    const switchOk = lv <= 6;
    block(steps, sets, 1, SW('free', c, `Non-stop ${c} m`, switchOk ? 'Freestyle; switch to breaststroke or sidestroke to recover — just don’t stop' : 'Freestyle the whole way'), 90,
      `${c} m without stopping — freestyle${switchOk ? '; switch to breaststroke or sidestroke when you need a breather, then back to freestyle' : ' all the way'}. Rest 90 s after`);
    const back = Math.min(200, Math.max(25, Math.round(c / 2 / 25) * 25));
    if (c < 1200) block(steps, sets, 2, SW('free', back, 'Freestyle · steady'), 40, `${reps(2, back)} freestyle steady, 40 s rest`);
    name = `Swim L${lv} · ${c.toLocaleString()} m non-stop`; desc = lv >= 9 ? 'Race distance without stopping — lift your eyes to sight every 6–8 strokes like open water.' : 'The longest swim for your level. Doing it comfortably moves you up; the 70.3 needs 1,900 m.';
  }
  const cd = lv <= 3 ? 50 : 100;
  steps.push(SW('breast', cd, 'Cool-down · breaststroke')); sets.push(`${cd} m breaststroke or sidestroke, easy`);
  const meters = steps.reduce((t, x) => t + (x.m || 0), 0);
  const secs = steps.reduce((t, x) => t + (x.s || (x.m * L.pace / 100) * (STROKE_PACE[x.k] || 1)), 0);
  return { id: `tri:swim-${kind}:${lv}`, sport: 'swim', cat: 'Swim', kind, level: lv, levelLabel: L.label, name, desc, meters, minutes: Math.round(secs / 60), steps, sets };
}
// "How did that feel?" after a swim — gradual, never a jump on one answer (Korey's rule). Points up: Too easy +2,
// Good +1; up one level at 3 (two easy, easy + good, or three goods). Points down: Couldn't finish (or under 70% of it
// done) +2, Hard +1; down one level at 3 (e.g. couldn't finish twice, or couldn't finish + hard). A good or easy swim
// clears the down points; a hard one or a fail clears the up points. Levels only ever move one at a time.
export function swimAdapt(state, { feel, done = 1 }) {
  const st = { level: 1, credit: 0, debt: 0, ...(state || {}) };
  const was = st.level;
  const failed = feel === 'fail' || done < 0.7;
  if (failed || feel === 'hard') { st.credit = 0; st.debt = (st.debt || 0) + (failed ? 2 : 1); }
  else if (feel === 'easy' || feel === 'good') { st.debt = 0; st.credit = (st.credit || 0) + (feel === 'easy' ? 2 : 1); }
  if (st.credit >= 3) { st.level = Math.min(10, st.level + 1); st.credit = 0; }
  if (st.debt >= 3) { st.level = Math.max(1, st.level - 1); st.debt = 0; }
  const msg = st.level > was ? `Swim level ${was} → ${st.level}`
    : st.level < was ? `Swim level ${was} → ${st.level} — consolidating, that’s normal`
    : st.credit ? `Swim level ${st.level} — ${3 - st.credit === 1 ? 'one more good swim' : 'a couple more good swims'} moves you up`
    : st.debt ? `Swim level ${st.level} — repeat it; Forge only eases off if it keeps being too much`
    : `Swim level ${st.level} — repeat it until it feels good`;
  return { state: st, msg };
}
// Old ids (before levels) still resolve.
function swim(id, opts = {}) {
  const [, kind, arg] = id.split(':');
  const k = { 'swim-base': 'tech', 'swim-css': 'aer', 'swim-tech': 'tech', 'swim-aer': 'aer', 'swim-long': 'long' }[kind];
  if (!k) return null;
  const lv = arg && +arg >= 1 && +arg <= 10 ? +arg : opts.swimLevel || 1;
  const w = swimWorkout(k, lv);
  return { ...w, id };
}

// What each 70.3 workout is for (shown under "Why" when you tap a workout).
export const WHY = {
  'bike-long': 'The 90 km bike is about 45% of your race time. Long steady rides build the aerobic engine and fat-burning that carry you through it, and the race-power blocks late teach you to hold 76–80% FTP when you’re already tired. Practise eating and drinking here.',
  'bike-race': 'Time at race power (76–80% FTP) so it feels normal and you learn to hold it smooth and seated — going harder than this on the bike is the classic way to wreck the run.',
  'brick-bike': 'Part 1 of a brick. Ending the ride at race power leaves your legs in the state they’ll be in at T2, so the run that follows trains what race day actually feels like.',
  'brick-run': 'Part 2 of a brick. Running on legs that just rode is its own skill — the first minutes feel heavy and odd; doing it weekly makes it normal. It’s a separate workout so you can change and set up the treadmill.',
  'run-long': 'The 21 km run is where most age-groupers lose the most time. The long run builds the durability to keep your form and power late; the race-power finish rehearses holding pace tired.',
  'run-race': 'Blocks at 70.3 run power (82–87% CP) teach the pace you’ll hold off the bike, so it feels controlled on race day rather than a guess.',
  'run-easy': 'Easy running adds aerobic volume and keeps your legs used to impact without costing recovery for the key sessions.',
  swim: 'The swim is the shortest leg but the one that can end your day. Frequent short swims build feel for the water and confidence faster than occasional long ones; the level moves up as it gets comfortable.',
};
export function resolve(id, opts = {}) {
  const w = resolveRaw(id, opts);
  if (w && !w.why) w.why = WHY[String(id).split(':')[1]] || (w.sport === 'swim' ? WHY.swim : '');
  return w;
}
function resolveRaw(id, opts = {}) {
  if (!String(id).startsWith('tri:')) return null;
  const [, kind, arg] = String(id).split(':');
  if (kind.startsWith('swim')) return swim(String(id), opts);
  // ':auto' = the next step from the analysis (opts.next), else the defaults below.
  const min = arg === 'auto' ? +(opts.next?.[kind] || 0) : +arg || 0;
  const base = { id, generated: true, tri: true };
  if (kind === 'bike-long') {
    const m = Math.max(60, Math.min(240, min || 120)), main = m - 15;
    const late = m >= 90 ? [S(main - 40, 0.68, 'Endurance'), S(15, 0.78, '70.3 race power'), S(10, 0.66, 'Easy'), S(15, 0.78, '70.3 race power')] : [S(main, 0.68, 'Endurance')];
    return { ...base, sport: 'bike', cat: 'Endurance', name: `70.3 long ride ${fmtMin(m)}`,
      desc: 'Steady Zone 2 with race-power blocks late, when you’re tired — like race day. Eat and drink every 20 minutes as you would racing.',
      steps: [R(10, 0.5, 0.68, 'Warm-up'), ...late, R(5, 0.6, 0.45, 'Cool-down')] };
  }
  if (kind === 'bike-race') {
    const m = Math.max(55, min || 75), blocks = Math.max(2, Math.min(4, Math.round((m - 15) / 20)));
    return { ...base, sport: 'bike', cat: 'Tempo', name: `70.3 race power ${blocks}×15`,
      desc: 'Practise the power you’ll race at (76–80% FTP) — smooth, seated, aero if you can.',
      steps: [R(10, 0.5, 0.7, 'Warm-up'), ...rep(blocks, [S(15, 0.78, '70.3 race power'), S(5, 0.6, 'Easy')]), R(5, 0.6, 0.45, 'Cool-down')] };
  }
  if (kind === 'brick-bike') {
    const m = Math.max(45, min || 60);
    return { ...base, sport: 'bike', cat: 'Tempo', name: `Brick part 1 · ride ${m} min`, brick: 'bike',
      desc: 'Finish at race power, then change and start Brick part 2 on the treadmill — aim to be running within 15 minutes.',
      steps: [R(10, 0.5, 0.68, 'Warm-up'), S(m - 30, 0.7, 'Endurance'), S(15, 0.78, '70.3 race power'), S(5, 0.72, 'Hold steady — run next')] };
  }
  if (kind === 'brick-run') {
    const m = Math.max(10, min || 20);
    return { ...base, sport: 'run', cat: 'Tempo', name: `Brick part 2 · run ${m} min`, brick: 'run',
      desc: 'Straight off the bike: the first minutes feel odd — short quick steps, settle, then hold race power.',
      steps: [S(5, 0.78, 'Find your legs'), S(m - 5, 0.85, '70.3 run power')] };
  }
  if (kind === 'run-long') {
    const m = Math.max(40, Math.min(180, min || 75));
    const tail = m >= 60 ? [S(m - 25, 0.77, 'Steady'), S(10, 0.84, 'Race power — stay relaxed')] : [S(m - 15, 0.77, 'Steady')];
    return { ...base, sport: 'run', cat: 'Endurance', name: `70.3 long run ${fmtMin(m)}`,
      desc: 'Distance builder. Easy and patient; the last 10 minutes at race power teach you to hold form tired.',
      steps: [R(10, 0.6, 0.76, 'Warm-up'), ...tail, S(5, 0.65, 'Cool-down')] };
  }
  if (kind === 'run-race') {
    const m = Math.max(40, min || 50), blocks = Math.max(2, Math.min(4, Math.round((m - 15) / 12))), wu = Math.max(8, m - 5 - 12 * blocks);
    return { ...base, sport: 'run', cat: 'Tempo', name: `70.3 run power ${blocks}×10`,
      desc: 'Race power (82–87% CP) in 10-minute blocks with short easy jogs.',
      steps: [R(wu, 0.6, 0.78, 'Warm-up'), ...rep(blocks, [S(10, 0.85 + 0.02 * (opts.bias?.run || 0), '70.3 run power'), S(2, 0.7, 'Easy')]), S(5, 0.65, 'Cool-down')] };
  }
  if (kind === 'run-easy') {
    const m = Math.max(20, min || 40);
    return { ...base, sport: 'run', cat: 'Endurance', name: `Easy run ${m} min`, desc: 'Conversational, Stryd Easy zone (under 80% CP).',
      steps: [R(5, 0.6, 0.74, 'Warm-up'), S(m - 5, 0.75, 'Easy')] };
  }
  return null;
}

// Swim sessions to pick from (calendar / Race tab).
export const SWIM_IDS = ['tri:swim-tech:auto', 'tri:swim-aer:auto', 'tri:swim-long:auto'];

// ---------------------------------------------------------------- learning from "How did that feel?"
// Every workout gets a feel: easy / good / hard / fail (couldn't finish); Forge-recorded runs add how they went
// against the power target and heart-rate drift (runAdj). Korey's rule: feedback may adjust, but **no big jumps
// either way until it's built up consistently**. So the bias is gradual, −1…+1 in quarter steps, from the last 6
// rated workouts per sport in 3 weeks: nothing moves until 3 of them agree (one great or awful day is noise), then
// each further agreeing workout adds a quarter step and each one pointing the other way takes one back —
// 3 agreeing → ±0.25, 4 → ±0.5, 5 → ±0.75, 6 → ±1 (the full step). "Good" means the level is right and doesn't
// push either way. The one exception: a workout you couldn't finish eases a quarter step straight away.
const FEEL_SCORE = { easy: 1, good: 0.25, hard: -0.5, fail: -1 };
export const FEELS = [['easy', 'Too easy'], ['good', 'Good'], ['hard', 'Hard'], ['fail', 'Couldn’t finish']];
export function feedbackBias(fb = [], now = Date.now()) {
  const recent = fb.filter((f) => f && now - f.at < 21 * DAY && FEEL_SCORE[f.feel] != null).sort((a, b) => a.at - b.at);
  const score = (list) => {
    const l = list.slice(-6);
    if (!l.length) return 0;
    const s = l.map((f) => FEEL_SCORE[f.feel] + runAdj(f));
    const up = s.filter((x) => x >= 0.5).length, down = s.filter((x) => x <= -0.25).length;
    let b = 0;
    if (up > down) b = Math.max(0, up - down - 2) * 0.25;
    else if (down > up) b = -Math.max(0, down - up - 2) * 0.25;
    if (b === 0 && l[l.length - 1].feel === 'fail') b = -0.25;
    return Math.max(-1, Math.min(1, b));
  };
  return {
    all: score(recent), swim: score(recent.filter((f) => f.sport === 'swim')), bike: score(recent.filter((f) => f.sport === 'bike')),
    run: score(recent.filter((f) => f.sport === 'run')), strength: score(recent.filter((f) => f.sport === 'strength')), n: recent.length,
  };
}
// Whole-notch choices (quality-ride tier) only move once the bias is nearly full: consistent feedback, not a hunch.
export const biasNotch = (b) => (b >= 0.75 ? 1 : b <= -0.75 ? -1 : 0);

// Runs recorded by Forge (watch or phone) also carry how they went against the power target (±15%) and heart-rate
// drift; that moves a run's score along with how it felt. Under target a lot = it was too hard to hold;
// big drift = the effort cost more and more (too long or too hard); steady and on target = room to push.
function runAdj(f) {
  if (f.sport !== 'run') return 0;
  let a = 0;
  if (f.comp != null) {
    if (f.comp < 60 && (f.under || 0) > (f.over || 0)) a -= 0.5;
    else if (f.comp >= 85) a += 0.15;
  }
  if (f.drift != null) { if (f.drift > 8) a -= 0.35; else if (f.drift < 3) a += 0.1; }
  return a;
}
// What a finished run says, in plain words (run summary on the phone, and after a watch run).
export function runVerdict({ comp, under, over, drift, avgHr, cp } = {}) {
  const lines = [];
  if (comp != null) {
    if (comp >= 85) lines.push(`On target ${comp}% of the time — well paced.`);
    else if ((under || 0) >= (over || 0)) lines.push(`Under the target ${under}% of the time — if that was effort, not the treadmill speed, the target is a stretch right now; Forge eases a notch if it keeps happening.`);
    else lines.push(`Over the target ${over}% of the time — hold back to the range; going harder doesn't build the 70.3 engine faster and costs the next session.`);
    if ((over || 0) >= 40 && (drift == null || drift < 5)) lines.push(`You held above target with steady heart rate — your CP${cp ? ` (${cp} W)` : ''} may be set too low. Check it in Settings.`);
  }
  if (drift != null) {
    if (drift > 8) lines.push(`Heart rate drifted ${drift}% (power per beat fell in the second half) — heat, fuel, or the run was long for your current fitness. Forge holds the long run where it is.`);
    else if (drift > 5) lines.push(`Heart-rate drift ${drift}% — a little; normal on long or hot runs.`);
    else lines.push(`Heart-rate drift ${drift}% — aerobically solid.`);
  } else if (avgHr) lines.push(`Average heart rate ${avgHr} bpm (drift needs 20+ minutes of heart rate and power).`);
  return { lines };
}
