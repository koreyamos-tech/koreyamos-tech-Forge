// 70.3 (half-Ironman) readiness: compares the last six weeks of training (Strava — Stryd runs, Zwift/TrainerRoad
// rides, swims — plus Forge rides) with what the race asks for at this point of the season, ranks the gaps
// (limiters) and picks a workout for each. Pure functions, no page code: `node tests/tri.test.mjs`.
//
// Targets are coaching rules of thumb for an age-group 70.3 build, not lab science: frequency per sport,
// the longest session in each, bricks (a run soon after a ride), and some race-pace running. Race-day power
// ranges are starting points to refine in brick sessions.

import { resolveRun } from './runs.js';
import { LIFT } from './runpush.js';
import { FEEL_SCORE, voteOf, numbersOf } from './howwent.js';

const DAY = 864e5, MIN = 60;
export const RACE = { swim: 1900, bike: 90000, run: 21097 };
// Whole days from today to a date (0 = today): the plan's phase changes at midnight, not at noon.
export const daysTo = (iso, now = Date.now()) => { const n = new Date(now); return Math.round((Date.parse(iso + 'T12:00:00') - new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12).getTime()) / DAY); };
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
export const phaseLabel = (ph, type) => (ph === 'specific' && isFit(type) ? 'Peak' : PHASE_LABEL[ph]);

// Race types (Korey: "create a race target date and what type of race and have you adjust workouts to best prepare").
// dist: metres. spec: race-specific phase targets (base ≈ 70%, build ≈ 85% of them). weeks: how far out each phase
// starts (taper, specific, build). bike / run: race-day intensity as fractions of FTP / CP — coaching rules of thumb
// for age-groupers, starting points to refine in training. week: which weekly pattern the calendar uses (plan.js).
const tg = (swim, bike, run, brick, hrs) => ({ swim: { n: swim[0], long: swim[1] }, bike: { n: bike[0], long: bike[1] }, run: { n: run[0], long: run[1] }, brick, hrs });
export const RACES = {
  sprint:   { label: 'Sprint triathlon', short: 'Sprint', sports: ['swim', 'bike', 'run'], dist: { swim: 750, bike: 20000, run: 5000 }, week: 'tri',
    spec: tg([2, 900], [3, 75], [3, 50], 1, 6), weeks: [1, 6, 12], bike: [0.88, 0.93], run: [0.95, 1.0] },
  olympic:  { label: 'Olympic triathlon', short: 'Olympic', sports: ['swim', 'bike', 'run'], dist: { swim: 1500, bike: 40000, run: 10000 }, week: 'tri',
    spec: tg([3, 1700], [3, 120], [3, 75], 1, 7.5), weeks: [1.5, 8, 16], bike: [0.83, 0.88], run: [0.9, 0.95] },
  703:      { label: '70.3 (half Ironman)', short: '70.3', sports: ['swim', 'bike', 'run'], dist: { swim: 1900, bike: 90000, run: 21097 }, week: 'tri',
    spec: TARGETS.specific, weeks: [2.5, 12, 20], bike: [0.76, 0.8], run: [0.82, 0.87] },
  ironman:  { label: 'Ironman (full)', short: 'Ironman', sports: ['swim', 'bike', 'run'], dist: { swim: 3800, bike: 180000, run: 42195 }, week: 'tri',
    spec: tg([3, 3600], [3, 330], [3, 150], 1, 13), weeks: [3, 14, 24], bike: [0.68, 0.73], run: [0.75, 0.8] },
  duathlon: { label: 'Duathlon (run–bike–run)', short: 'Duathlon', sports: ['bike', 'run'], dist: { bike: 40000, run: 15000 }, week: 'du',
    spec: tg([0, 0], [3, 120], [4, 75], 1, 7), weeks: [1.5, 8, 14], bike: [0.83, 0.88], run: [0.9, 0.95] },
  '5k':     { label: '5K run', short: '5K', sports: ['run'], dist: { run: 5000 }, week: 'run',
    spec: tg([0, 0], [1, 60], [5, 60], 0, 5), weeks: [1, 6, 12], run: [1.03, 1.06] },
  '10k':    { label: '10K run', short: '10K', sports: ['run'], dist: { run: 10000 }, week: 'run',
    spec: tg([0, 0], [1, 60], [5, 75], 0, 5.5), weeks: [1, 8, 14], run: [0.98, 1.01] },
  half:     { label: 'Half marathon', short: 'Half', sports: ['run'], dist: { run: 21097 }, week: 'run',
    spec: tg([0, 0], [1, 60], [5, 110], 0, 6.5), weeks: [2, 10, 16], run: [0.9, 0.94] },
  marathon: { label: 'Marathon', short: 'Marathon', sports: ['run'], dist: { run: 42195 }, week: 'run',
    spec: tg([0, 0], [1, 60], [5, 180], 0, 8), weeks: [3, 12, 20], run: [0.83, 0.88] },
  bike:     { label: 'Long bike event (century / gran fondo)', short: 'Bike event', sports: ['bike'], dist: { bike: 160000 }, week: 'bike',
    spec: tg([0, 0], [4, 300], [1, 40], 0, 9), weeks: [1.5, 10, 16], bike: [0.65, 0.72] },
  // No race (Korey, Dec 28 2026: "an option to not have a race scheduled to just build fitness"). A race type like the
  // others so the week, the workouts and the analysis all work, but `fit`: no date, no taper, nothing counts down.
  // Training runs in 12-week blocks instead (blockAt), so it keeps getting harder instead of staying in base for ever.
  // bike / run = the power of the tempo blocks (upper tempo to sweet spot), where the others have race power.
  fit:      { label: 'Running and riding', short: 'Fitness', fit: true, sports: ['bike', 'run'], dist: {}, week: 'fit',
    spec: tg([0, 0], [3, 120], [4, 75], 0, 7), weeks: [0, 4, 8], bike: [0.84, 0.88], run: [0.88, 0.92] },
  fitdu:    { label: 'Duathlon', short: 'Fitness', fit: true, sports: ['bike', 'run'], dist: {}, week: 'du',
    spec: tg([0, 0], [3, 120], [4, 75], 1, 7), weeks: [0, 4, 8], bike: [0.84, 0.88], run: [0.88, 0.92] },
  fitrun:   { label: 'Running', short: 'Fitness', fit: true, sports: ['run'], dist: {}, week: 'run',
    spec: tg([0, 0], [1, 60], [5, 90], 0, 6), weeks: [0, 4, 8], run: [0.88, 0.92] },
  fitbike:  { label: 'Riding', short: 'Fitness', fit: true, sports: ['bike'], dist: {}, week: 'bike',
    spec: tg([0, 0], [4, 150], [1, 40], 0, 7), weeks: [0, 4, 8], bike: [0.84, 0.88] },
  fittri:   { label: 'Swimming, riding and running', short: 'Fitness', fit: true, sports: ['swim', 'bike', 'run'], dist: {}, week: 'fittri',
    spec: tg([2, 1500], [3, 120], [3, 75], 0, 7.5), weeks: [0, 4, 8], bike: [0.84, 0.88], run: [0.88, 0.92] },
};
// Someone's own mix (mix.js): the week comes from their answers, the rest is a fitness block like the others.
RACES.own = { label: 'My own mix', short: 'Fitness', fit: true, own: true, sports: ['bike', 'run'], dist: {}, week: 'own', spec: tg([0, 0], [1, 45], [2, 60], 0, 3), weeks: [0, 4, 8], bike: [0.84, 0.88], run: [0.88, 0.92] };
export const raceOf = (k) => RACES[k] || RACES[703];
export const isFit = (k) => !!RACES[k]?.fit;
// The 12-week block a date is in, counted from the Monday he started (YYYY-MM-DD): 4 weeks base, 4 build, 4 peak, then
// the next one from the new fitness. toGo = weeks left in it (what phaseFor / rampOf take in place of weeks to a race).
export const BLOCK_WEEKS = 12;
export function blockAt(from, date) {
  const d = from && date ? Math.max(0, Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / DAY)) : 0;
  const day = d % (BLOCK_WEEKS * 7);
  return { n: Math.floor(d / (BLOCK_WEEKS * 7)) + 1, week: Math.floor(day / 7) + 1, day, toGo: BLOCK_WEEKS - day / 7 };
}
const scaleT = (t, f) => ({ swim: { n: t.swim.n, long: Math.round(t.swim.long * f / 100) * 100 }, bike: { n: t.bike.n, long: Math.round(t.bike.long * f / 5) * 5 },
  run: { n: t.run.n, long: Math.round(t.run.long * f / 5) * 5 }, brick: t.brick * (f < 0.8 ? 0.5 : 1), hrs: Math.round(t.hrs * f * 2) / 2 });
// Targets for a race type and phase (taper and race week are judged against race-specific).
export function targetsFor(type, phase) {
  const R = raceOf(type);
  if (R === RACES[703]) return TARGETS[phase === 'taper' || phase === 'race' ? 'specific' : phase] || TARGETS.base;
  return phase === 'base' ? scaleT(R.spec, 0.7) : phase === 'build' ? scaleT(R.spec, 0.85) : R.spec;
}

export function phaseFor(weeksToGo, type = 703) {
  const [taper, spec, build] = raceOf(type).weeks;
  if (weeksToGo == null) return 'base';
  if (isFit(type)) return weeksToGo > build ? 'base' : weeksToGo > spec ? 'build' : 'specific';   // never a taper or a race week
  if (weeksToGo < 1) return 'race';
  if (weeksToGo < taper) return 'taper';
  if (weeksToGo <= spec) return 'specific';
  if (weeksToGo <= build) return 'build';
  return 'base';
}

// How close the race is, for intensity (Korey: "as a race target gets closer training should reflect intensity").
// phase + f = how far through that phase (0 at its start, 1 at its end). x = one number for the build-up:
// base 0, build 0.25 → 0.75, race-specific 0.85 → 1. Race-pace power rises from 3% under race power in base to race
// power in the race-specific phase, and the time spent at it grows; the taper keeps the intensity and cuts the time.
export function rampOf(weeksToGo, type = 703) {
  const phase = phaseFor(weeksToGo, type);
  const [taper, spec, build] = raceOf(type).weeks;
  const through = (from, to) => Math.max(0, Math.min(1, (from - weeksToGo) / Math.max(0.5, from - to)));
  const f = weeksToGo == null ? 0 : phase === 'build' ? through(build, spec) : phase === 'specific' ? through(spec, taper) : phase === 'base' ? (isFit(type) ? through(BLOCK_WEEKS, build) : 0) : 1;
  const x = phase === 'base' ? (isFit(type) ? 0.2 * f : 0) : phase === 'build' ? 0.25 + 0.5 * f : 0.85 + 0.15 * (phase === 'specific' ? f : 1);
  return { phase, f: +f.toFixed(2), x: +x.toFixed(2) };
}
export const RAMP_NOTE = {
  base: 'Base phase: a little under race power and less time at it — the engine comes first.',
  build: 'Build phase: the time at race power grows week by week and the power climbs to race power.',
  specific: 'Race-specific phase: the most race-power work of the plan, at full race power.',
  taper: 'Taper: less time, same intensity — stay sharp and arrive fresh.',
  race: 'Race week: a short opener to wake the legs up — nothing that costs anything.',
};
const FIT_NOTE = {
  base: 'Base weeks: shorter blocks, a little easier. The engine comes first.',
  build: 'Build weeks: the hard blocks get longer and a little harder each week.',
  specific: 'Peak weeks: the most hard work of the block.',
};

// How long strength sessions should be (Korey: "strength can be shortened to 30 min if needed to concentrate on cardio
// workouts for the race but no shorter … strength shall never be eliminated"). Race-specific / taper weeks of a long
// race, or a day that also carries a key cardio session late in the build, trim strength toward 30 min — never below.
export function strengthMinutes(base, { type = 703, phase = 'base', keyDay = false } = {}) {
  if (isFit(type)) return Math.max(30, base || 45);   // no race to save the legs for
  const long = ['703', 'ironman', 'half', 'marathon', 'bike'].includes(String(type));
  let m = base || 45;
  if (phase === 'race' || phase === 'taper') m = Math.min(m, 30);
  else if (phase === 'specific') m = Math.min(m, keyDay || long ? 30 : 40);
  else if (phase === 'build' && keyDay && long) m = Math.min(m, 40);
  return Math.max(30, m);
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

export function analyze(acts, { ftp = 200, cp = 250, raceDate = null, raceName = '', raceType = 703, where = 'home', now = Date.now(), swimLevel = 1, bias = {}, toGo = null, reps = [] } = {}) {
  const RT = raceOf(raceType), F = !!RT.fit, has = (s) => RT.sports.includes(s), km = (m) => `${+(m / 1000).toFixed(1)} km`;
  const since = now - WINDOW_DAYS * DAY, longSince = now - LONG_DAYS * DAY, wk = WINDOW_DAYS / 7;
  const recent = acts.filter((a) => a.startedAt >= since && a.startedAt <= now);
  const longWin = acts.filter((a) => a.startedAt >= longSince && a.startedAt <= now);
  // A race more than a day past counts as no race date (base), not as race week for ever.
  const wk0 = raceDate ? daysTo(raceDate, now) / 7 : null, weeksToGo = F ? toGo : wk0 != null && wk0 < 0 ? null : wk0;   // no race: weeks left in the 12-week block
  const phase = phaseFor(weeksToGo == null ? null : weeksToGo, raceType);
  const T = targetsFor(raceType, phase), ramp = rampOf(weeksToGo, raceType);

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
  const racePaceRuns = cp ? powered.filter((a) => pw(a) / cp >= (RT.run?.[0] || 0.82) - 0.02).length : 0;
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
  if (!has('swim')) { /* no swim in this race */ } else if (!sw.n) add({ id: 'swim-none', disc: 'swim', homeOnly: true, sev: 1, title: 'No swims in 6 weeks', evidence: 'Strava shows no swims since ' + new Date(since).toLocaleDateString([], { month: 'short', day: 'numeric' }) + '.',
    why: `${F ? '' : 'The swim is where a race can end before it starts. '}Two short swims a week build feel for the water faster than one long one.`, fix: ['tri:swim-tech:auto'] });
  else {
    if (sw.perWk < T.swim.n) add({ id: 'swim-freq', disc: 'swim', homeOnly: true, sev: 0.8 * (1 - sw.perWk / T.swim.n), title: `Swimming ${sw.perWk}× a week`, evidence: `${sw.n} swims in 6 weeks; aim for ${T.swim.n} a week.`,
      why: 'Swim skill fades fast — frequency beats length.', fix: ['tri:swim-aer:auto'] });
    if (sw.longM < T.swim.long) { const next = Math.min(T.swim.long, Math.max(1000, Math.round((sw.longM + 300) / 100) * 100));
      add({ id: 'swim-long', disc: 'swim', homeOnly: true, sev: 0.8 * (1 - sw.longM / T.swim.long), title: `Longest swim ${sw.longM} m`, evidence: `${F ? 'Build' : `Race swim is ${RT.dist.swim?.toLocaleString()} m; build`} to ${T.swim.long.toLocaleString()} m continuous.`,
        why: F ? 'Swimming longer without stopping is what makes the water feel easy.' : 'Knowing you can swim the whole distance without stopping keeps race-morning nerves down.', fix: ['tri:swim-long:auto'] }); }
  }
  // ---- bike
  const bk = disc.bike;
  if (has('bike') && bk.longMin < T.bike.long) { const next = Math.min(T.bike.long, Math.max(90, r5(bk.longMin + 20)));
    add({ id: 'bike-long', disc: 'bike', sev: 0.9 * (1 - bk.longMin / T.bike.long), title: bk.longMin ? `Longest ride ${fmtMin(bk.longMin)}` : 'No rides lately',
      evidence: `${RT.dist.bike ? `The ${km(RT.dist.bike)} bike` : 'Riding'} — build your long ride toward ${fmtMin(T.bike.long)}.`,
      why: 'Long rides train the body to burn fat, eat on the move and stay in position.', fix: [`tri:bike-long:${next}`] }); }
  if (has('bike') && bk.perWk < T.bike.n) add({ id: 'bike-freq', disc: 'bike', sev: 0.6 * (1 - bk.perWk / T.bike.n), title: `Riding ${bk.perWk}× a week`, evidence: `${bk.n} rides in 6 weeks; aim for ${T.bike.n} a week.`,
    why: `More riding is the biggest single fitness gain${F ? ' on the bike' : ' for the bike leg'}.`, fix: ['tri:bike-race:75'] });
  // ---- run
  const rn = disc.run;
  if (has('run') && rn.longMin < T.run.long) { const next = Math.min(T.run.long, Math.max(50, r5(rn.longMin + 10)));
    add({ id: 'run-long', disc: 'run', sev: 0.9 * (1 - rn.longMin / T.run.long), title: rn.longMin ? `Longest run ${fmtMin(rn.longMin)}` : 'No runs lately',
      evidence: `${RT.dist.run ? `The ${km(RT.dist.run)} run${has('bike') ? ' comes after the bike' : ''}` : 'Running'}. Build your long run toward ${fmtMin(T.run.long)}, about 10 min more each week.`,
      why: F ? 'The long run builds the durability everything else sits on.' : 'Run durability — holding form and power late — is what race day asks for.', fix: [`tri:run-long:${next}`] }); }
  if (has('run') && rn.perWk < T.run.n) add({ id: 'run-freq', disc: 'run', sev: 0.6 * (1 - rn.perWk / T.run.n), title: `Running ${rn.perWk}× a week`, evidence: `${rn.n} runs in 6 weeks; aim for ${T.run.n} a week.`,
    why: 'Frequent easy running builds durability with little injury risk.', fix: ['tri:run-easy:40'] });
  if (has('run') && powered.length >= 3 && !racePaceRuns && !(cp && reps.reduce((t, x) => t + (x.p / cp >= (RT.run?.[0] || 0.82) - 0.02 ? x.secs || 0 : 0), 0) >= 600)) add({ id: 'run-pace', disc: 'run', sev: 0.45 * early, title: F ? 'No tempo running' : 'No race-pace running', evidence: `Your runs average ${runShare}% of CP (Stryd); none at ${F ? '' : 'the ~'}${Math.round(RT.run[0] * 100)}–${Math.round(RT.run[1] * 100)}%${F ? ' or harder' : ' you’ll race at'}.`,
    why: F ? 'Easy running alone stops moving your CP. Harder blocks lift it.' : 'A little running at race power teaches the pace and makes it feel normal on the day.', fix: ['tri:run-race:50'] });
  if (efChange != null && efChange <= -5) add({ id: 'run-ef', disc: 'run', sev: 0.35, title: 'Running efficiency slipping', evidence: `Power per heartbeat on runs is down ${-efChange}% vs the weeks before (Stryd + heart rate).`,
    why: 'Usually fatigue, heat or poor sleep. Keep runs easy for a week and check sleep and readiness.', fix: ['tri:run-easy:40'] });
  // ---- bricks
  if (T.brick && bricksPerWk < T.brick) add({ id: 'brick', disc: 'brick', sev: 0.7 * (1 - bricksPerWk / T.brick) * brickW, title: bricks.length ? `${bricks.length} brick${bricks.length > 1 ? 's' : ''} in 6 weeks` : 'No brick workouts',
    evidence: `Nothing in 6 weeks had a run within an hour of a ride. Aim for ${T.brick >= 1 ? 'one a week' : 'one every two weeks'}.`,
    why: 'Running on tired cycling legs feels wrong until you practise it. Ride first, change, then run — two separate workouts.', fix: ['tri:brick-bike:60', 'tri:brick-run:20'] });
  // ---- overall volume (Race tab only — no single workout fixes it)
  if (hrsWk < T.hrs) add({ id: 'volume', disc: 'all', sev: 0.4 * (1 - hrsWk / T.hrs), title: `${hrsWk} h a week of endurance training`, evidence: `${phaseLabel(phase, raceType)} phase usually runs ${T.hrs}+ h a week (strength not counted).`,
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
  if (has('swim') && sw.n && sw.perWk >= T.swim.n) onTrack.push(`Swimming ${sw.perWk}× a week`);
  if (has('bike') && bk.longMin >= T.bike.long) onTrack.push(`Long ride ${fmtMin(bk.longMin)}`);
  if (has('run') && rn.longMin >= T.run.long) onTrack.push(`Long run ${fmtMin(rn.longMin)}`);
  if (has('bike') && bk.perWk >= T.bike.n) onTrack.push(`Riding ${bk.perWk}× a week`);
  if (has('run') && rn.perWk >= T.run.n) onTrack.push(`Running ${rn.perWk}× a week`);
  if (T.brick && bricksPerWk >= T.brick && bricks.length) onTrack.push(`${bricks.length} bricks`);
  if (efChange != null && efChange >= 3) onTrack.push(`Run efficiency up ${efChange}%`);

  // How ready each leg is right now (0–100): half how often you train it, half your longest session vs the target;
  // the run also counts bricks (running off the bike). Overall weights the legs by their share of race time.
  const part = (v, t) => Math.min(1, t ? v / t : 0);
  const ready = {
    swim: Math.round(100 * (0.5 * part(sw.perWk, T.swim.n) + 0.5 * part(sw.longM, T.swim.long))),
    bike: Math.round(100 * (0.5 * part(bk.perWk, T.bike.n) + 0.5 * part(bk.longMin, T.bike.long))),
    run: Math.round(100 * (0.4 * part(rn.perWk, T.run.n) + 0.4 * part(rn.longMin, T.run.long) + 0.2 * part(bricksPerWk, T.brick))),
  };
  if (!T.brick) ready.run = Math.round(100 * (0.5 * part(rn.perWk, T.run.n) + 0.5 * part(rn.longMin, T.run.long)));
  const wts = RT.week === 'tri' || RT.week === 'fittri' ? { swim: 0.15, bike: 0.5, run: 0.35 } : RT.week === 'du' || RT.week === 'fit' ? { swim: 0, bike: 0.55, run: 0.45 } : RT.week === 'run' ? { swim: 0, bike: 0, run: 1 } : { swim: 0, bike: 1, run: 0 };
  for (const k of ['swim', 'bike', 'run']) if (!has(k)) ready[k] = null;
  ready.overall = Math.round(wts.swim * (ready.swim || 0) + wts.bike * (ready.bike || 0) + wts.run * (ready.run || 0));
  // The next step for each long session: a little past your longest recent one, capped at the phase target.
  const next = {
    // Feedback moves these: rides/runs that felt easy lately add 15/10 min, hard or unfinished ones take it off.
    // No race: nothing is being saved for a day, so what he already does isn't cut back to the block's target.
    'bike-long': Math.min(Math.max(T.bike.long, 90, RT.fit ? Math.min(210, r5(0.9 * bk.longMin)) : 0), Math.max(75, r5(bk.longMin + 20 + Math.round(15 * (bias.bike || 0))))),
    'run-long': Math.min(Math.max(T.run.long + 10, RT.fit ? Math.min(120, r5(0.9 * rn.longMin)) : 0), Math.max(40, r5(rn.longMin + 10 + Math.round(10 * (bias.run || 0))))),
    'swim-long': Math.min(T.swim.long, Math.max(1000, Math.round((sw.longM + 300) / 100) * 100)),
    'run-race': phase === 'specific' ? 60 : phase === 'build' ? (ramp.f >= 0.5 ? 55 : 50) : 50,
    'run-int': 50,
  };
  // Taper: long sessions shrink (≈ 60% in the taper weeks, 40% in race week) — keep the intensity, drop the volume.
  const shrink = phase === 'taper' ? 0.6 : phase === 'race' ? 0.4 : 1;
  if (shrink < 1) for (const k of ['bike-long', 'run-long']) next[k] = Math.max(k === 'bike-long' ? 60 : 30, r5(next[k] * shrink));
  if (shrink < 1) { next['run-race'] = phase === 'race' ? 30 : 40; next['run-int'] = phase === 'race' ? 30 : 40; }
  return {
    next, ready, phase, ramp, weeksToGo: F || weeksToGo == null ? null : Math.max(0, Math.round(weeksToGo)), raceDate, raceName, raceType: String(raceType), raceInfo: RT, where, targets: T, disc, bricks, bricksPerWk, hrsWk,
    run: { powered: powered.length, racePaceRuns, medianPctCp: runShare, efChange }, checks, top, onTrack,
    race: raceTargets({ ftp, cp, type: raceType }),
  };
}

// Race-day starting points: bike 76–80% FTP (a typical age-group 70.3 intensity), run 82–87% CP off the bike.
export function raceTargets({ ftp, cp, type = 703 }) {
  const R = raceOf(type);
  return {
    bike: ftp && R.bike ? [Math.round(ftp * R.bike[0]), Math.round(ftp * R.bike[1])] : null,
    run: cp && R.run ? [Math.round(cp * R.run[0]), Math.round(cp * R.run[1])] : null,
    bikePct: R.bike || null, runPct: R.run || null,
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
  { rep: 400, n: 4,  rest: 30, cont: 1900, pace: 130, label: 'Long distance' },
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
// The same purposes for the other race types (Korey can pick any race on the Race tab).
function whyFor(kind, R, pace) {
  if (R === RACES[703]) return WHY[kind];
  const pct = (x) => `${Math.round(x[0] * 100)}–${Math.round(x[1] * 100)}`;
  if (R.fit) return {
    'bike-long': 'Long steady rides build the aerobic engine and fat-burning everything else sits on. The tempo blocks late teach you to hold power on tired legs.',
    'bike-race': `Tempo work at ${pct(R.bike || RACES.fit.bike)}% FTP: a lot of time at a strong, controlled effort for little fatigue.`,
    'brick-bike': 'Part 1 of a brick. Ending the ride at tempo leaves your legs tired for the run that follows, which is what a duathlon asks for.', 'brick-run': WHY['brick-run'],
    'run-long': `The long run builds the durability to keep form and power when you’re tired${pace ? '; the tempo finish trains it' : ''}.`,
    'run-race': `Tempo blocks at ${pct(R.run || RACES.fit.run)}% CP lift your CP almost as much as harder work and cost far less recovery.`,
    'run-easy': WHY['run-easy'],
  }[kind];
  const b = R.bike ? `${Math.round(R.bike[0] * 100)}–${Math.round(R.bike[1] * 100)}% FTP` : '', r = R.run ? `${Math.round(R.run[0] * 100)}–${Math.round(R.run[1] * 100)}% CP` : '';
  return {
    'bike-long': `Long steady rides build the aerobic engine and fat-burning for the ${R.short}${b ? `; the race-power blocks late teach you to hold ${b} when you’re already tired` : ''}. Practise eating and drinking here.`,
    'bike-race': `Time at race power (${b}) so it feels normal on race day and you learn to hold it smooth and seated.`,
    'brick-bike': WHY['brick-bike'], 'brick-run': WHY['brick-run'],
    'run-long': `The long run builds the durability to keep form and power late in the ${R.short}${pace ? '; the race-power finish rehearses holding pace tired' : ''}.`,
    'run-race': `Blocks at ${R.short} race power (${r}) teach the pace you’ll hold, so it feels controlled on race day rather than a guess.`,
    'run-easy': WHY['run-easy'],
  }[kind];
}
// A trailing ':ease' (e.g. 'tri:run-race:auto:ease') is the same workout one notch easier — what consistently "hard"
// feedback would give (run intervals one variant down, race-pace power −2%). The hard-session guard uses it.
// Flags after the third part of an id (Today only, from the hard-session guard and make-ups):
// ':ease' = a notch easier (as if feedback said "too hard" once more); ':up' = race-power blocks in a long ride / long
// run / brick one step longer, or one more rep in a quality run (Aggressive, green day); ':rpN' = N more minutes at race power in a long
// session (a missed quality session folded in, made up).
const flagsOf = (id) => String(id).split(':').slice(3);
export function resolve(id, opts = {}) {
  const fl = flagsOf(id);
  if (fl.includes('ease')) {
    const b = opts.bias || {};
    opts = { ...opts, ease: true, runStep: 0, bias: { ...b, run: (b.run || 0) - 1, bike: (b.bike || 0) - 1 } };
  }
  // ':base' = a day after the race (plan.js): base training, whatever today's phase is.
  if (fl.includes('base')) opts = { ...opts, ramp: rampOf(null, opts.raceType), next: ['taper', 'race'].includes(opts.ramp?.phase) ? {} : opts.next };
  const rpf = fl.find((f) => /^rp\d+$/.test(f));
  // He couldn't finish the last one of this kind: a notch down, no steps on top and no extra rep on a green day.
  const back = { 'run-int': opts.back?.int, 'run-race': opts.back?.race }[String(id).split(':')[1]] || 0;
  if (back) { opts = { ...opts, runStep: 0, bias: { ...opts.bias, run: Math.min(0, opts.bias?.run || 0) }, down: back }; fl.splice(0, fl.length, ...fl.filter((f) => f !== 'up')); }
  if (fl.includes('up') || rpf) opts = { ...opts, up: fl.includes('up'), plus: rpf ? Math.min(30, +rpf.slice(2)) : 0 };
  const w = resolveRaw(id, opts);
  const kind = String(id).split(':')[1], fit = !!opts.raceType && raceOf(opts.raceType).fit;
  if (w && fit && w.sport === 'swim') { w.desc = String(w.desc || '').replace(/ the 70\.3 needs[^.]*\./, '').replace('Race distance without stopping', 'A long way without stopping').replace(/;\s*$/, '.').replace(/up;?$/, 'up.'); w.why ||= 'Frequent short swims build feel for the water and confidence faster than occasional long ones, and they add aerobic work your legs don’t pay for. The level moves up as it gets comfortable.'; }
  if (w && !w.why) w.why = (opts.raceType ? whyFor(kind, raceOf(opts.raceType), true) : WHY[kind]) || (w.sport === 'swim' ? WHY.swim : '');
  return w;
}
// One more rep in a quality run: from step 2, or today's green-day push (':up'). Never both, never in the taper.
const morePush = (opts, ph) => ph !== 'taper' && ph !== 'race' && !opts.ease && (opts.up || (opts.runStep || 0) >= 2);
function resolveRaw(id, opts = {}) {
  if (!String(id).startsWith('tri:')) return null;
  const [, kind, arg] = String(id).split(':');
  if (kind.startsWith('swim')) return swim(String(id), opts);
  // ':auto' = the next step from the analysis (opts.next), else the defaults below.
  const min = arg === 'auto' ? +(opts.next?.[kind] || 0) : +arg || 0;
  const base = { id, generated: true, tri: true };
  // Race type (opts.raceType): names and race intensities follow it; 70.3 is the default.
  const RT = raceOf(opts.raceType), nm = RT.short, mid = (r, d) => (r ? +((r[0] + r[1]) / 2).toFixed(3) : d);
  const F = !!RT.fit, bP = mid(RT.bike, F ? 0.86 : 0.78), rP = mid(RT.run, F ? 0.9 : 0.85), rp = F ? 'Tempo' : `${nm} race power`, rpr = F ? 'Tempo' : `${nm} run power`;
  const nameOf = (x) => (F ? x[0].toUpperCase() + x.slice(1) : `${nm} ${x}`), at = F ? 'tempo' : 'race power';   // "Long run 1 h 10", not "Fitness long run"
  const pctTxt = (r) => (r ? `${Math.round(r[0] * 100)}–${Math.round(r[1] * 100)}%` : '');
  // How close the race is (opts.ramp from the analysis): race-pace power and the time at it build toward race day.
  const rp0 = opts.ramp || rampOf(null, opts.raceType), ph = rp0.phase, x = rp0.x ?? 0;
  const pAdj = ph === 'base' || ph === 'build' ? -0.03 * (1 - x) : 0;              // base −3% → race power
  const NOTE = F ? FIT_NOTE : RAMP_NOTE, note = NOTE[ph] ? ` ${NOTE[ph]}` : '';
  const bPx = +(bP + pAdj).toFixed(3), rPx = +(rP + pAdj).toFixed(3);
  if (kind === 'bike-long') {
    const cap = ['ironman', 'bike'].includes(String(opts.raceType)) ? 360 : 240;
    const m = Math.max(60, Math.min(cap, min || 120)), main = m - 15, bp = Math.min(bPx, 0.8);
    // Race-power blocks late in the ride: base 2×10 → build 2×15 / 2×20 → race-specific 3×20 → taper 2×10.
    let n = ph === 'specific' ? 3 : 2, len = ph === 'base' || ph === 'taper' || ph === 'race' ? 10 : ph === 'build' ? (rp0.f < 0.5 ? 15 : 20) : 20;
    if (opts.up) { if (len < 20) len += 5; else n++; }   // one step up the ladder: 2×15 → 2×20 → 3×20 → 4×20
    while (main - n * len - (n - 1) * 10 < 30 && (n > 1 || len > 10)) { if (len > 15) len -= 5; else n--; }
    // A missed quality session made up here: extra race-power minutes as one more block (only if 30 min steady remain).
    const plus = m >= 90 ? Math.min(opts.plus || 0, Math.max(0, main - n * len - (n - 1) * 10 - 10 - 30)) : 0;
    const extra = plus >= 5 ? [S(10, 0.66, 'Easy'), S(plus, bp, `${rp} (made up)`)] : [];
    const late = m >= 90 ? [S(main - n * len - (n - 1) * 10 - (extra.length ? 10 + plus : 0), 0.68, 'Endurance'), ...rep(n, [S(len, bp, rp), S(10, 0.66, 'Easy')]).slice(0, -1), ...extra] : [S(main, 0.68, 'Endurance')];
    return { ...base, sport: 'bike', cat: 'Endurance', name: nameOf(`long ride ${fmtMin(m)}`),
      desc: `${F ? `Steady Zone 2${m >= 90 ? ' with tempo blocks late, when you’re tired' : ''}. Eat and drink every 20 minutes.` : 'Steady Zone 2 with race-power blocks late, when you’re tired — like race day. Eat and drink every 20 minutes as you would racing.'}${m >= 90 ? note : ''}${extra.length ? ` Includes ${plus} extra minutes at ${at}, made up from a missed quality session.` : ''}`,
      steps: [R(10, 0.5, 0.68, 'Warm-up'), ...late, R(5, 0.6, 0.45, 'Cool-down')] };
  }
  if (kind === 'bike-race') {
    // Longer blocks as the race gets closer: base 12 min → build 15 → race-specific 20; race week a short opener.
    if (ph === 'race') return { ...base, sport: 'bike', cat: 'Tempo', name: `${nm} race-week opener`, desc: `Three short blocks at race power to wake the legs up.${note}`,
      steps: [R(10, 0.5, 0.7, 'Warm-up'), ...rep(3, [S(4, bP, rp), S(3, 0.55, 'Easy')]), R(5, 0.6, 0.45, 'Cool-down')] };
    const len = ph === 'base' ? 12 : ph === 'build' ? 15 : 20, m = Math.max(55, min || 75);
    let len2 = len, blocks = 2, pad = 0;
    for (;;) {   // shorter blocks if two don't fit (a 55-min ride in the race-specific phase)
      blocks = Math.max(2, Math.min(4, Math.floor((m - 15 + 5) / (len2 + 5)))); pad = m - 15 - (blocks * len2 + (blocks - 1) * 5);
      if (pad >= 0 || len2 <= 10) break;
      len2 -= 5;
    }
    return { ...base, sport: 'bike', cat: bP >= 0.86 ? 'Sweet Spot' : 'Tempo', name: F ? `Tempo ride ${blocks}×${len2}` : `${nm} race power ${blocks}×${len2}`,
      desc: F ? `${blocks} blocks of ${len2} min at ${Math.round(bPx * 100)}% FTP: strong but controlled, smooth and seated.${note}` : `Practise the power you’ll race at — ${Math.round(bPx * 100)}% FTP today (race power ${pctTxt(RT.bike || [0.76, 0.8])}) — smooth, seated, aero if you can.${note}`,
      steps: [R(10, 0.5, 0.7, 'Warm-up'), ...(pad >= 1 ? [S(pad, 0.65, 'Endurance')] : []), ...rep(blocks, [S(len2, bPx, rp), S(5, 0.6, 'Easy')]).slice(0, -1), R(5, 0.6, 0.45, 'Cool-down')] };
  }
  if (kind === 'brick-bike') {
    const m = Math.max(45, min || 60), fin0 = (ph === 'specific' && m >= 60 ? 20 : 15) + (opts.up ? 5 : 0);
    const fin = Math.max(10, Math.min(fin0 + (opts.plus || 0), m - 15 - 15)), plus = Math.max(0, fin - Math.min(fin0, m - 30));
    return { ...base, sport: 'bike', cat: 'Tempo', name: `Brick part 1 · ride ${m} min`, brick: 'bike',
      desc: `Finish at ${at}, then change and start Brick part 2 on the treadmill — aim to be running within 15 minutes.${plus >= 5 ? ` Includes ${plus} extra minutes at ${at}, made up from a missed quality session.` : ''}`,
      steps: [R(10, 0.5, 0.68, 'Warm-up'), S(m - 15 - fin, 0.7, 'Endurance'), S(fin, bPx, rp), S(5, 0.72, 'Hold steady — run next')] };
  }
  if (kind === 'brick-run') {
    const m = Math.max(10, min || 20);
    return { ...base, sport: 'run', cat: 'Tempo', name: `Brick part 2 · run ${m} min`, brick: 'run',
      desc: `Straight off the bike: the first minutes feel odd — short quick steps, settle, then hold ${at}.${note}`,
      steps: [S(5, Math.min(0.8, rPx - 0.05), 'Find your legs'), S(m - 5, rPx, rpr)] };
  }
  if (kind === 'run-long') {
    const m = Math.max(40, Math.min(180, min || 75));
    // Race-power finish: base 10 min → build 10–20 → race-specific 20–30 → taper 10 (never more than leaves 20 min steady).
    const want = (ph === 'build' ? r5(10 + 10 * rp0.f) : ph === 'specific' ? r5(20 + 10 * rp0.f) : 10) + (opts.up ? 10 : 0);
    const fin0 = Math.max(10, Math.min(want, m - 35)), fin = Math.max(10, Math.min(want + (opts.plus || 0), m - 35)), plus = fin - fin0;
    const tail = m >= 60 ? [S(m - 15 - fin, 0.77, 'Steady'), S(fin, Math.min(rPx, 0.88), F ? 'Tempo, stay relaxed' : 'Race power — stay relaxed')] : [S(m - 15, 0.77, 'Steady')];
    return { ...base, sport: 'run', cat: 'Endurance', name: nameOf(`long run ${fmtMin(m)}`),
      desc: `Distance builder. Easy and patient${F && m < 60 ? ' the whole way.' : `; the last ${m >= 60 ? fin : 10} minutes at ${at} teach you to hold form tired.`}${m >= 60 ? note : ''}${m >= 60 && plus >= 5 ? ` ${plus} of those minutes are made up from a missed ${F ? 'tempo' : 'race-pace'} session.` : ''}`,
      steps: [R(10, 0.6, 0.76, 'Warm-up'), ...tail, S(5, 0.65, 'Cool-down')] };
  }
  if (kind === 'run-race') {
    // Faster races get shorter reps with more rest: 5K pace 4 min / 2 min, 10K 6 / 2, slower races 10 / 2 — at race
    // power in the race-specific phase. Earlier the reps are shorter (×0.75 in base) and fewer, and a little under race power.
    const len0 = rP >= 1.02 ? 4 : rP >= 0.95 ? 6 : 10, gap = 2, maxN = rP >= 1.02 ? 6 : rP >= 0.95 ? 5 : 4;
    // Steps earned by the last quality runs (opts.runStep, js/runpush.js): +1% power each, with feedback at most +4%.
    const pw = +(ph === 'race' ? rP : rPx + Math.min(0.04, 0.02 * (opts.bias?.run || 0) + LIFT * (opts.runStep || 0)) - 0.02 * (opts.down || 0)).toFixed(3);   // race week: race power, nothing on top
    if (ph === 'race') {
      const len = rP >= 1.02 ? 2 : 3, m = Math.max(25, min || 30), wu = Math.max(8, m - 5 - (len + gap) * 3);
      return { ...base, sport: 'run', cat: 'Tempo', name: `${nm} race-week opener 3×${len}`,
        desc: `Three short reps at race power (${pctTxt(RT.run || [0.82, 0.87])} CP) to wake the legs up.${note}`,
        steps: [R(wu, 0.6, 0.78, 'Warm-up'), ...rep(3, [S(len, pw, rpr), S(gap, 0.7, 'Easy')]), S(5, 0.65, 'Cool-down')] };
    }
    const len = ph === 'taper' ? len0 : Math.max(2, Math.round(len0 * (0.75 + 0.25 * x)));
    const capN = ph === 'taper' ? 3 : Math.round(2 + (maxN - 2) * (0.4 + 0.6 * x));
    const m = Math.max(40, min || 50);
    let blocks = Math.max(2, Math.min(capN, maxN, Math.round((m - 15) / (len + gap))));
    while (blocks > 2 && m - 5 - (len + gap) * blocks + gap < 8) blocks--;
    const wu = Math.max(8, m - 5 - (len + gap) * blocks + gap);   // the last jog is the cool-down
    if (morePush(opts, ph) && (blocks + 1) * len <= 50) blocks++;   // one more rep makes the run that much longer
    return { ...base, sport: 'run', cat: rP >= 0.95 ? 'Threshold' : 'Tempo', name: F ? `Tempo run ${blocks}×${len}` : `${nm} run power ${blocks}×${len}`,
      desc: `${Math.round(pw * 100)}% CP${F ? '' : ` (race power ${pctTxt(RT.run || [0.82, 0.87])})`} in ${len}-minute blocks with short easy jogs.${note}`,
      steps: [R(wu, 0.6, 0.78, 'Warm-up'), ...rep(blocks, [S(len, pw, rpr), S(gap, 0.7, 'Easy')]).slice(0, -1), S(5, 0.65, 'Cool-down')] };
  }
  if (kind === 'run-int') {
    // Run-race intervals (Tuesday on a run-race week) progress with the plan. 5K/10K: threshold in base, then VO2
    // repeats that get longer through the build (2 → 3 → 4 min), the longest in the race-specific phase, short again
    // in the taper. Half/marathon: sweet spot in base, then threshold 6 → 8 → 12 min. Consistent feedback moves it a notch.
    const fast = F || rP >= 0.95, m = Math.max(30, min || 50);   // no race: threshold, then VO2 too — that lifts CP most
    if (ph === 'race') {   // race week: an easy run with a few short strides — the race-pace opener comes later in the week
      const wu = Math.max(10, Math.min(m, 30) - 5 - 4 * 3 + 2);
      return { ...base, sport: 'run', cat: 'Endurance', name: `Race-week strides 4×1`,
        desc: `Easy running with four 1-minute pick-ups at race power — keeps the legs sharp without tiring them.${note}`,
        why: 'Race week: the hard work is done. A few short pick-ups keep the legs feeling quick; anything more costs you on race day.',
        steps: [R(wu, 0.6, 0.76, 'Easy'), ...rep(4, [S(1, rP, rpr), S(2, 0.68, 'Easy')]).slice(0, -1), S(5, 0.65, 'Cool-down')] };
    }
    const stepOf = (f) => (f < 0.34 ? 0 : f < 0.67 ? 1 : 2);
    let [type, v] = ph === 'base' ? [fast ? 'threshold' : 'sweetspot', F ? stepOf(rp0.f) : 0] : ph === 'build' ? [fast ? 'vo2' : 'threshold', stepOf(rp0.f)]
      : ph === 'specific' ? [fast ? 'vo2' : 'threshold', 2] : [fast ? 'vo2' : 'threshold', 0];
    // ':ease' = one variant below what feedback picks (the bias notch only moves at ±0.75, so bias − 1 alone often
    // changed nothing).
    v = Math.min(2, v + biasNotch((opts.bias?.run || 0) + (opts.ease ? 1 : 0), opts.notchUp)) - (opts.ease ? 1 : 0) - (opts.down || 0);
    // Already the shortest version: less power instead (VO2 takes half the lift, so twice of it).
    const less = opts.down ? Math.min(opts.down, Math.max(0, -v)) * (type === 'vo2' ? 0.04 : 0.02) : 0;
    v = Math.max(0, v);
    const w = resolveRun(`rx:${type}:${v}:${m}`, { lift: LIFT * (opts.runStep || 0) - less, more: morePush(opts, ph) ? 1 : 0 });
    if (!w) return null;
    const { variant, why, ...rest } = w;
    return { ...rest, ...base, sport: 'run', desc: `${w.desc}${note}`,
      why: F ? `${why} Over a 12-week block these go from threshold to VO2 repeats that get longer.` : `${why} Forge moves these on as the race gets closer: ${fast ? 'threshold in base, then VO2 repeats that get longer' : 'sweet spot in base, then threshold blocks that get longer'}, shortest again in the taper.` };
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
// Every workout gets a feel: easy / good / hard / fail (couldn't finish). Korey's rule: feedback may adjust, but **no
// big jumps either way until it's built up consistently**. So the bias is gradual, −1…+1 in quarter steps, from the
// last 6 rated workouts per sport in 3 weeks: each casts a vote (js/howwent.js voteOf: +1 up, −1 down, ±0.5 half,
// 0 none), nothing moves until the votes add up to 3 one way (one great or awful day is noise), then each further
// agreeing vote adds a quarter step and each one pointing the other way takes one back — net 3 → ±0.25, 4 → ±0.5,
// 5 → ±0.75, 6 → ±1 (the full step). The one exception: a workout you couldn't finish eases a quarter step at once.
// Rides and runs vote relative to what they were for (Korey: "if hard is hard then that's ok"): "Hard" on a hard
// session that held up is no vote at all, on a tempo / race-pace session half a vote, on an easy one a full vote;
// "Good" on a hard session that went well is half a vote up. Entries saved before Dec 2026 (no `int`), Too easy and
// Couldn't finish score as before: the feel, plus runs' compliance and drift (runAdj), plus relative effort (effortAdj).
export { FEEL_SCORE, effortAdj, voteOf } from './howwent.js';
export const FEELS = [['easy', 'Too easy'], ['good', 'Good'], ['hard', 'Hard'], ['fail', 'Couldn’t finish']];
// The tally of one list of feedback entries: summed up / down votes of the last 6, net, and the bias they give.
export function tally(list) {
  const l = list.slice(-6);
  let up = 0, down = 0;
  for (const f of l) { const v = voteOf(f); if (v > 0) up += v; else down -= v; }
  const net = up - down, steps = (x) => Math.max(0, Math.floor(x - 2 + 1e-9)) * 0.25;
  let b = net > 0 ? steps(net) : net < 0 ? -steps(-net) : 0;
  if (b === 0 && l.length && l[l.length - 1].feel === 'fail') b = -0.25;
  return { up, down, net, bias: Math.max(-1, Math.min(1, b)) || 0, n: l.length };
}
// (cut: Forge stopped on the watch in the middle of it. That says nothing about him.)
const recentFb = (fb, now) => fb.filter((f) => f && !f.cut && now - f.at < 21 * DAY && FEEL_SCORE[f.feel] != null).sort((a, b) => a.at - b.at);
// Which quality run an answer was about: the race-power / tempo run, or the intervals (null = neither).
export const runKind = (f) => (f?.sport !== 'run' || f.test ? null : /run power \d|^Tempo run \d/i.test(f.name || '') ? 'race' : f.int === 'hard' && !/long run|brick|strides|opener|test\b/i.test(f.name || '') ? 'int' : null);
// Notches off the next one of each kind (0–2): one for every one of that kind he couldn't finish or fell well short of, one
// back for every one that went right. Its own count: easy runs that felt easy say nothing about intervals he can't finish
// (they used to outvote them, and the same workout came back week after week). since: a new CP starts it again.
export function backOff(fb = [], { now = Date.now(), since = 0 } = {}) {
  const out = { int: 0, race: 0 };
  for (const f of [...fb].filter((x) => x && !x.cut && x.at > since && x.at <= now && now - x.at < 28 * DAY && x.feel && x.feel !== 'skip').sort((a, b) => a.at - b.at)) {
    const k = runKind(f); if (!k) continue;
    const short = f.feel === 'fail' || numbersOf({ ...f, room: null, reVs: null, drift: null }).how === 'struggle';
    out[k] = Math.max(0, Math.min(2, out[k] + (short ? 1 : -1)));
  }
  return out;
}
export function feedbackBias(fb = [], now = Date.now()) {
  const recent = recentFb(fb, now);
  const score = (list) => tally(list).bias;
  return {
    all: score(recent), swim: score(recent.filter((f) => f.sport === 'swim')), bike: score(recent.filter((f) => f.sport === 'bike')),
    run: score(recent.filter((f) => f.sport === 'run')), row: score(recent.filter((f) => f.sport === 'row')), strength: score(recent.filter((f) => f.sport === 'strength')), n: recent.length,
  };
}
// One sport's tally (what "How it went" says Forge does with an answer).
export const feedbackState = (fb = [], sport, now = Date.now()) => tally(recentFb(fb, now).filter((f) => f.sport === sport));
// Whole-notch choices (quality-ride tier) only move once the bias is nearly full: consistent feedback, not a hunch.
// upAt: how full the "too easy" side must be to move a notch (0.75 = 5 agreeing answers; the Aggressive push setting
// passes 0.5 — one answer sooner). Easing always needs 0.75.
export const biasNotch = (b, upAt = 0.75) => (b >= upAt ? 1 : b <= -0.75 ? -1 : 0);

// What a finished run says, in plain words (run summary on the phone, and after a watch run). `keyed` tags each
// line (comp / cpLow / drift / hr) so a screen that also shows "How it went" (howwent.js, which says the compliance
// and drift in its own words) keeps only what that doesn't — the "CP may be set too low" hint.
export function runVerdict({ comp, under, over, drift, avgHr, cp } = {}) {
  const keyed = [];
  const add = (k, t) => keyed.push({ k, t });
  if (comp != null) {
    if (comp >= 75) add('comp', `On target ${comp}% of the time — well paced.`);
    else if ((under || 0) >= (over || 0)) add('comp', `Under the target ${under}% of the time — if that was effort, not the treadmill speed, the target is a stretch right now; Forge eases a notch if it keeps happening.`);
    else add('comp', `Over the target ${over}% of the time — hold back to the range; going harder doesn't build the engine faster and costs the next session.`);
    if ((over || 0) >= 50 && (drift == null || drift < 5)) add('cpLow', `You held above target with steady heart rate — your CP${cp ? ` (${cp} W)` : ''} may be set too low. Check it in Settings.`);
  }
  if (drift != null) {
    if (drift > 8) add('drift', `Heart rate drifted ${drift}% (power per beat fell in the second half) — heat, fuel, or the run was long for your current fitness. Forge holds the long run where it is.`);
    else if (drift > 5) add('drift', `Heart-rate drift ${drift}% — a little; normal on long or hot runs.`);
    else add('drift', `Heart-rate drift ${drift}% — aerobically solid.`);
  } else if (avgHr) add('hr', `Average heart rate ${avgHr} bpm (drift needs 20+ minutes of heart rate and power).`);
  return { lines: keyed.map((x) => x.t), keyed };
}
