// node tests/stress.test.mjs — stress meter, everyday movement and how both go into strain.
import * as ST from '../js/stress.js';
import * as S from '../js/strain.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const day0 = new Date(2026, 11, 18); const D0 = day0.getTime();   // local midnight
const STEP = ST.STEP, H = 4;   // 4 buckets an hour
// Two days of buckets: yesterday (for the usual-movement median) and today.
const mk = () => ({ start: D0 - 864e5, step: STEP, hr: [], hrMin: [], kcal: [], hrv: [] });
const data = mk();
const fill = (dayStart, plan) => {
  const off = Math.round((dayStart - data.start) / STEP);
  for (const [h0, h1, hr, kcal] of plan) for (let i = h0 * H; i < h1 * H; i++) { data.hr[off + i] = hr; data.kcal[off + i] = kcal; }
};
const PLAN = [
  [0, 6, 50, 1],        // asleep
  [6, 8, 65, 3],        // calm morning
  [8, 9, 100, 30],      // brisk walk → active
  [9, 12, 68, 4],       // desk
  [12, 13, 150, 150],   // workout (in the workout list)
  [13, 14, 80, 6],      // just after the workout (first 30 min = recovery)
  [14, 16, 85, 3],      // stressful afternoon, sitting
  [16, 24, 66, 4],      // evening
];
fill(D0 - 864e5, PLAN); fill(D0, PLAN);
// HRV readings: a normal daytime spread over 14 days, then two low ones in the stressful afternoon.
for (let d = 1; d <= 14; d++) for (const h of [10, 15, 19]) data.hrv.push([D0 - d * 864e5 + h * 3600e3, 45 + ((d * 7 + h) % 11)]);
data.hrv.push([D0 + 14.5 * 3600e3, 22], [D0 + 15.25 * 3600e3, 24]);
data.hrv.sort((a, b) => a[0] - b[0]);
const workouts = [{ at: D0 + 12 * 3600e3, secs: 3600 }];
const rest = 55, max = 185, now = D0 + 23.9 * 3600e3;
const hrAt = (t) => data.hr[Math.floor((t - data.start) / STEP)] ?? null;
const base = ST.hrvBaseline(data.hrv, { now: D0, hrAt, rest });
ok(base && base.n >= 30 && Math.abs(Math.exp(base.mu) - 50) < 4, `daytime HRV normal ≈ ${base && Math.exp(base.mu).toFixed(0)} ms from ${base?.n} readings`);
const st = ST.stressDay(data, { dayStart: D0, rest, max, workouts, now, base });
const noHrvAt = (h) => ST.stressDay(data, { dayStart: D0, rest, max, workouts, now, base: null }).buckets[Math.round(h * H)];
const at = (h) => st.buckets[Math.round(h * H)];
ok(st.buckets.length === 96, '96 buckets for a full day');
ok(at(2).kind === 'rest' && at(2).s === 0, 'asleep (HR under resting) = rest, 0');
ok(at(7).kind === 'rest', `calm morning = rest (${at(7).s})`);
ok(at(8.5).kind === 'active' && at(12.5).kind === 'active', 'brisk walk and the workout are "active", not stress');
ok(at(13.25).kind === 'active' && at(13.75).kind !== 'active', 'first 30 min after the workout = recovery (active), then scored');
ok(at(10).kind === 'low', `desk = low (${at(10).s})`);
ok(at(14.5).kind === 'high' && at(14.5).hrv === 22 && at(14.5).s > noHrvAt(14.5).s, `stressful afternoon = high, more with low HRV (${noHrvAt(14.5).s} → ${at(14.5).s})`);
ok(st.mins.high >= 110 && st.mins.active >= 120, `time in high ${st.mins.high} min, active ${st.mins.active} min`);
ok(st.avg > 15 && st.avg < 45, `day average ${st.avg}`);
ok(st.load > 3 && st.load < 15, `stress load ${st.load} (≈ ${S.strainOf(st.load)} strain on its own)`);
ok(st.cur && st.cur.s != null && st.cur.t === st.buckets[95].t, `now = the newest scored bucket (${st.cur?.kind} ${st.cur?.s})`);
const noHrv = ST.stressDay(data, { dayStart: D0, rest, max, workouts, now, base: null });
ok(noHrv.buckets[Math.round(14.5 * H)].hrv == null && noHrv.avg <= st.avg + 2, 'works on heart rate alone when there is no HRV normal yet');
// Live, part-way through the day.
const noon = ST.stressDay(data, { dayStart: D0, rest, max, workouts, now: D0 + 11.1 * 3600e3, base });
ok(noon.buckets.length === 45 && noon.cur?.kind === 'low' && noon.mins.high === 0, `live at 11:06: ${noon.buckets.length} buckets so far, now ${noon.cur?.kind}`);
// Light movement while sitting is allowed for: same HR, more calories → lower score.
const d2 = { start: D0, step: STEP, hr: [80, 80], kcal: [2, 20], hrv: [] };
const m2 = ST.stressDay(d2, { dayStart: D0, rest, max, now: D0 + 30 * 60e3 });
ok(m2.buckets[1].s < m2.buckets[0].s, `puttering about lowers the score for the same heart rate (${m2.buckets[0].s} → ${m2.buckets[1].s})`);
ok(ST.stressDay(null, { dayStart: D0 }).avg === null && ST.stressDay({ start: D0, hr: [] }, { dayStart: D0, now: D0 + 3600e3 }).avg === null, 'no data → no score, no crash');
ok(/high/.test(ST.stressText(st)) && /No resting/.test(ST.stressText(ST.stressDay(null, {}))), 'card text: ' + ST.stressText(st));

// ---- everyday movement from active calories
const mv = ST.movementDay(data, { dayStart: D0, workouts, now });
ok(mv.kcal === 6 * 4 * 1 + 2 * 4 * 3 + 4 * 30 + 3 * 4 * 4 + 4 * 6 + 2 * 4 * 3 + 8 * 4 * 4, `active kcal outside the workout: ${mv.kcal} (workout's 600 kcal left out — it has its own load)`);
ok(mv.load > 5 && mv.load < 20, `movement load ${mv.load} ≈ ${S.strainOf(mv.load)} strain`);
ok(ST.kcalLoadPer(4) > 0.055 && ST.kcalLoadPer(4) < 0.07 && ST.kcalLoadPer(12) > 0.12 && ST.kcalLoadPer(40) === 0.15, 'per-kcal load rises with burn rate (walk ≈ 0.06, run ≈ 0.13, capped 0.15)');
const live = ST.movementDay(data, { dayStart: D0, workouts, now: D0 + 9 * 3600e3 });
ok(live.load < mv.load && live.kcal === 6 * 4 + 2 * 4 * 3 + 4 * 30, 'movement builds through the day');
const usual = ST.usualMovement(data, { today: D0, workoutsByDay: (d) => (d === D0 - 864e5 ? [{ at: d + 12 * 3600e3, secs: 3600 }] : []), now });
ok(Math.abs(usual - mv.load) < 0.2, `usual day's movement from earlier days = ${usual}`);

// ---- into strain
const extra = [{ key: 'move', name: 'Everyday movement', at: D0, load: mv.load, how: `${mv.kcal} active kcal` }, { key: 'stress', name: 'Stress', at: D0 + 1, load: st.load, how: 'x' }];
const ride = { key: 'r', sport: 'bike', at: D0 + 12 * 3600e3, secs: 3600, powerTss: 70, name: 'Ride' };
const without = S.day({ workouts: [ride], planned: 70 });
const withX = S.day({ workouts: [ride], planned: 70, extra, base: usual });
ok(withX.strain > without.strain && withX.rows.length === 3 && withX.rows.filter((r) => r.extra).length === 2, `strain with movement + stress ${withX.strain} > workouts only ${without.strain}`);
ok(withX.target.mid > without.target.mid, `target expects a usual day's movement too (${without.target.mid} → ${withX.target.mid})`);
ok(withX.rows.every((r) => r.adds >= 0) && Math.abs(withX.rows.reduce((a, r) => a + r.adds, 0) - withX.strain) < 0.3, 'each row says what it added');
ok(S.day({ extra: [{ key: 'move', load: 0 }] }).rows.length === 0, 'zero-load extras are left out');
ok(S.target({ planned: 0, base: 40 }).mid === S.strainOf(40) && S.target({ planned: 0, base: 5 }).mid === 6, 'rest day: at least 6, or a usual day of movement');

// ---- Fable fixes: workout calories never leak into everyday movement
{
  const one = (plan, wk, at = D0) => {
    const d = { start: at, step: STEP, hr: [], kcal: [] };
    for (const [h0, h1, k] of plan) for (let i = Math.round(h0 * H); i < Math.round(h1 * H); i++) { d.hr[i] = 70; d.kcal[i] = k; }
    return ST.movementDay(d, { dayStart: at, workouts: wk, now: at + 23.9 * 3600e3 });
  };
  const calm = [[0, 24, 2]];
  const baseLoad = one(calm, []).load;
  // 10:00–12:00 ride with 30 min stopped: Strava's moving time is 90 min, but kcal keep coming until 12:00.
  const ride = [[0, 10, 2], [10, 12, 180], [12, 24, 2]];
  const m1 = one(ride, [{ at: D0 + 10 * 3600e3, secs: 90 * 60 }]);
  ok(Math.abs(m1.load - (baseLoad - 2 * 8 * ST.kcalLoadPer(2 / 15))) < 0.5, `moving time shorter than the ride: busy buckets next to it count as the ride (load ${m1.load} vs calm ${baseLoad})`);
  const m1b = one(ride, [{ at: D0 + 10 * 3600e3, secs: 90 * 60, elapsed: 120 * 60 }]);
  ok(Math.abs(m1b.load - m1.load) < 0.01, 'elapsed time covers it too');
  // 14-min workout 10:08–10:22 straddling two buckets: no longer missed by the half-bucket rule.
  const m2 = one([[0, 10, 2], [10, 10.5, 40], [10.5, 24, 2]], [{ at: D0 + (10 * 60 + 8) * 60e3, secs: 14 * 60 }]);
  ok(m2.kcal === 94 * 2, `short workout across two buckets: both busy buckets are the workout's (${m2.kcal} kcal left = the calm 188)`);
  // A gym session with no duration still masks its time.
  const m3 = one([[0, 18, 2], [18, 18.75, 60], [18.75, 24, 2]], [{ at: D0 + 18 * 3600e3, secs: 0 }]);
  ok(Math.abs(m3.load - (baseLoad - 3 * ST.kcalLoadPer(2 / 15) * 2)) < 0.5, `workout with no duration masks ${ST.NO_SECS / 60} min (load ${m3.load})`);
}
// ---- Fable fixes: clock-change days (America/Chicago in the run below)
{
  const tz = process.env.TZ;
  if (tz === 'America/Chicago') {
    const fall = new Date(2026, 10, 1).getTime(), spring = new Date(2026, 2, 8).getTime();   // 25 h and 23 h days
    const d = { start: fall, step: STEP, hr: Array(110).fill(70), kcal: Array(110).fill(2) };
    ok(ST.stressDay(d, { dayStart: fall, rest: 55, max: 185, now: fall + 30 * 3600e3 }).buckets.length === 100, '25-hour day has 100 buckets (the last hour still counts)');
    const d2 = { start: spring, step: STEP, hr: Array(92).fill(70), kcal: Array(92).fill(2) };
    ok(ST.stressDay(d2, { dayStart: spring, rest: 55, max: 185, now: spring + 30 * 3600e3 }).buckets.length === 92, '23-hour day has 92 buckets');
    const seen = [];
    const tue = new Date(2026, 2, 10).getTime(), start = new Date(2026, 2, 5).getTime();
    ST.usualMovement({ start, step: STEP, hr: [], kcal: [] }, { today: tue, workoutsByDay: (t) => { seen.push(new Date(t).getDate()); return []; }, now: tue });
    ok(seen.join() === '9,8,7,6,5', `usual movement visits every earlier day across the clock change (${seen.join()})`);
  } else console.log('(clock-change checks run with TZ=America/Chicago)');
}

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
