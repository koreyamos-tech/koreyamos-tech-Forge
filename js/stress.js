// Stress meter and all-day movement (Korey: "strain should build using calories built during the day and update real
// time … calculate a stress meter to add in health and build that into strain also"). Pure maths; main.js feeds it
// Apple Health's day in 15-minute buckets (native/forge-health `today`) and draws it. `node tests/stress.test.mjs`.
//
// Stress (0–100, levels like Garmin/Firstbeat: rest ≤ 25, low ≤ 50, medium ≤ 75, high > 75) is how hard the heart is
// working *while you're not moving*: heart rate above your resting heart rate, and HRV below your own daytime normal,
// both signs of the sympathetic ("fight or flight") side being switched on (HRV–stress reviews: Immanuel 2023;
// workday HRV stress: Föhr 2015). Movement raises heart rate too and is the classic confounder (Plarre 2011), so:
//   • workouts and the 30 min after them don't count (recovery, not stress) — shown as "active";
//   • a bucket with ≥ 25 active kcal (≈ a brisk walk) is "active";
//   • lighter movement is allowed for: 1 kcal/min of activity takes 6% of heart-rate reserve off before scoring.
// Heart-rate part: (HR − resting) / (max − resting), less the movement allowance; 2% of reserve → 0, 24% → 100 (sitting about 13 bpm over resting ≈ 30, low).
// HRV part (only when the watch took an HRV reading in or near the bucket): ln(SDNN) against your last 14 days of
// daytime readings — at your normal → 35, 1 SD below → 65, 2 SD below → 95. With both: 55% heart rate, 45% HRV.
//
// Into strain: stress costs the body something too — every minute above 50 adds load, up to 0.08 a minute at 100
// (four hours at 75 ≈ +2 strain). Movement outside workouts adds load from active calories, more per calorie the
// faster they burn (a slow walk ≈ 0.06 per kcal, running pace ≈ 0.14 — matched to heart-rate TRIMP).

export const STEP = 15 * 60e3;
export const ACTIVE_KCAL = 25;      // active kcal in 15 min that make a bucket "moving", not stress
export const AFTER_MIN = 30;        // minutes after a workout that are recovery, not stress
export const LEVELS = [['rest', 'Rest', 25], ['low', 'Low', 50], ['med', 'Medium', 75], ['high', 'High', 100]];
export const levelOf = (s) => (s == null ? null : s <= 25 ? 'rest' : s <= 50 ? 'low' : s <= 75 ? 'med' : 'high');
export const LEVEL_NAME = Object.fromEntries(LEVELS.map(([k, n]) => [k, n]));
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const num = (x) => (x == null || x < 0 || !Number.isFinite(+x) ? null : +x);

// Daytime HRV normal: ln(SDNN) mean and SD from the last `days` days, leaving out readings taken asleep or resting
// very low (hr below resting + 2 in that bucket, when known) since overnight HRV runs higher than daytime.
export function hrvBaseline(hrv = [], { now = Date.now(), days = 14, hrAt = () => null, rest = 55 } = {}) {
  const from = now - days * 864e5;
  const v = hrv.filter(([t, x]) => t >= from && t <= now && x > 0 && (hrAt(t) == null || hrAt(t) >= rest + 2)).map(([, x]) => Math.log(x));
  if (v.length < 5) return null;
  const mu = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length);
  return { mu, sd: Math.max(0.15, sd), n: v.length };
}

// How much of each bucket workouts cover (0–1), with `after` minutes added at the end. Elapsed time when known
// (Strava's moving time misses stops); no duration → NO_SECS. With `kcal`, a run of busy buckets (≥ ACTIVE_KCAL)
// that a workout touches, or right next to one (up to an hour each side), counts as that workout too (stops,
// warm-ups, a late watch); in a quiet bucket only the covered share goes.
export const NO_SECS = 45 * 60;
function workoutCover(start, n, workouts, after, kcal = null, off = 0) {
  const c = new Array(n).fill(0), touched = new Array(n).fill(false);
  for (const w of workouts || []) {
    if (!w.at) continue;
    const secs = Math.max(w.elapsed || 0, w.secs || 0) || NO_SECS;
    const a = w.at, b = w.at + secs * 1000 + after * 60e3;
    const i0 = Math.max(0, Math.floor((a - start) / STEP)), i1 = Math.min(n - 1, Math.floor((b - start) / STEP));
    for (let i = i0; i <= i1; i++) {
      const t = start + i * STEP, f = Math.max(0, Math.min(b, t + STEP) - Math.max(a, t)) / STEP;
      if (f > 0) { c[i] = Math.min(1, c[i] + f); touched[i] = true; }
    }
  }
  if (kcal) {
    const busy = (i) => (num(kcal[off + i]) || 0) >= ACTIVE_KCAL;
    for (let i = 0; i < n; i++) if (touched[i] && busy(i)) c[i] = 1;   // a busy bucket the workout touches is the workout's
    for (let i = 0; i < n; i++) {
      if (!touched[i] || (touched[i - 1] && touched[i + 1])) continue;
      for (const dir of [-1, 1]) for (let k = 1, j = i + dir; k <= 4 && j >= 0 && j < n && !touched[j] && busy(j); k++, j += dir) c[j] = 1;
    }
  }
  return c;
}
// Buckets in the local day starting at dayStart, up to now (a 23- or 25-hour day on a clock change).
function bucketsIn(dayStart, now) {
  const next = new Date(dayStart); next.setDate(next.getDate() + 1); next.setHours(0, 0, 0, 0);
  return Math.ceil((Math.min(now, next.getTime()) - dayStart) / STEP);
}

// One local day (dayStart = its midnight, ms) out of the plugin's data { start, step, hr[], kcal[], hrv[[t, ms]] }.
export function stressDay(data, { dayStart, rest = 55, max = 185, workouts = [], now = Date.now(), base = null } = {}) {
  const empty = { buckets: [], avg: null, cur: null, mins: { rest: 0, low: 0, med: 0, high: 0, active: 0 }, load: 0, measured: 0 };
  if (!data || !Array.isArray(data.hr) || max <= rest) return empty;
  const off = Math.round((dayStart - data.start) / STEP);
  const n = bucketsIn(dayStart, now);
  if (n <= 0) return empty;
  const work = workoutCover(dayStart, n, workouts, AFTER_MIN);
  const hrvIn = (t) => {   // the HRV reading in this bucket, else one within 15 min of it
    let best = null, bd = Infinity;
    for (const [ts, v] of data.hrv || []) { const d = ts < t ? t - ts : ts >= t + STEP ? ts - (t + STEP) : 0; if (d <= STEP && d < bd) { bd = d; best = v; } }
    return best;
  };
  const out = { ...empty, mins: { rest: 0, low: 0, med: 0, high: 0, active: 0 }, buckets: [] };
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = dayStart + i * STEP, j = off + i;
    const hr = num(data.hr[j]), kcal = num(data.kcal?.[j]) || 0;
    const mins = Math.min(15, Math.max(0, (Math.min(now, t + STEP) - t) / 60e3));
    if (work[i] > 0 || kcal >= ACTIVE_KCAL) { out.buckets.push({ t, s: null, kind: 'active', hr, kcal }); out.mins.active += mins; continue; }
    if (hr == null) { out.buckets.push({ t, s: null, kind: 'none', hr, kcal }); continue; }
    const rel = (hr - rest) / (max - rest) - 0.06 * (kcal / 15);
    const sHr = clamp01((rel - 0.02) / 0.22);
    const v = base ? hrvIn(t) : null;
    const sHrv = v ? clamp01(0.35 - 0.3 * ((Math.log(v) - base.mu) / base.sd)) : null;
    const s = Math.round(100 * (sHrv != null ? 0.55 * sHr + 0.45 * sHrv : sHr));
    const kind = levelOf(s);
    out.buckets.push({ t, s, kind, hr, kcal, hrv: v || null });
    out.mins[kind] += mins; sum += s * mins; out.measured += mins;
    out.load += Math.max(0, s - 50) / 50 * 0.08 * mins;
  }
  out.avg = out.measured ? Math.round(sum / out.measured) : null;
  // "Now": the newest scored bucket if it's within the last 45 min.
  for (let i = out.buckets.length - 1; i >= 0; i--) {
    const b = out.buckets[i];
    if (now - b.t > 45 * 60e3 + STEP) break;
    if (b.kind === 'active') { out.cur = { s: null, kind: 'active', t: b.t }; break; }
    if (b.s != null) { out.cur = { s: b.s, kind: b.kind, t: b.t }; break; }
  }
  out.load = Math.round(out.load * 10) / 10;
  out.highMins = Math.round(out.mins.med + out.mins.high);
  return out;
}

// Movement outside workouts, from active calories: load per kcal rises with how fast they burn (kcal/min r):
// k = 0.027 + 0.0088 r, at most 0.15 — a slow walk (≈ 4 kcal/min) ≈ 0.06/kcal, running (≈ 12) ≈ 0.13/kcal.
export const kcalLoadPer = (perMin) => Math.min(0.15, 0.027 + 0.0088 * Math.max(0, perMin));
export function movementDay(data, { dayStart, workouts = [], now = Date.now() } = {}) {
  if (!data || !Array.isArray(data.kcal)) return { load: 0, kcal: 0, hours: 0 };
  const off = Math.round((dayStart - data.start) / STEP);
  const n = bucketsIn(dayStart, now);
  if (n <= 0) return { load: 0, kcal: 0, hours: 0 };
  const work = workoutCover(dayStart, n, workouts, 0, data.kcal, off);
  let load = 0, kcal = 0, seen = 0;
  for (let i = 0; i < n; i++) {
    const k = num(data.kcal[off + i]);
    if (k != null || num(data.hr[off + i]) != null) seen++;
    if (!k || work[i] >= 1) continue;
    const own = k * (1 - work[i]);   // the part of the bucket outside workouts
    kcal += own; load += own * kcalLoadPer(k / 15);
  }
  return { load: Math.round(load * 10) / 10, kcal: Math.round(kcal), hours: seen / 4 };
}

// A usual day's movement load (median of earlier days with ≥ 12 h of data) — the strain target expects it.
export function usualMovement(data, { today, workoutsByDay = () => [], now = Date.now() } = {}) {
  if (!data?.kcal) return 0;
  const loads = [];
  const day = new Date(today); day.setHours(0, 0, 0, 0);
  for (;;) {
    day.setDate(day.getDate() - 1);   // by calendar day, so a 23-hour day isn't skipped
    if (day.getTime() < data.start - 3600e3) break;
    const m = movementDay(data, { dayStart: day.getTime(), workouts: workoutsByDay(day.getTime()), now });
    if (m.hours >= 12) loads.push(m.load);
  }
  if (!loads.length) return 0;
  loads.sort((a, b) => a - b);
  return loads[Math.floor(loads.length / 2)];
}

// Short words for the card.
export function stressText(st) {
  if (!st || st.avg == null) return 'No resting heart-rate readings yet today.';
  const now = st.cur?.kind === 'active' ? 'Moving right now — that isn’t counted as stress.' : st.cur?.s != null ? `Right now ${LEVEL_NAME[st.cur.kind].toLowerCase()} (${st.cur.s}).` : '';
  const hi = Math.round(st.mins.high), med = Math.round(st.mins.med);
  const tail = hi >= 60 ? 'A lot of high-stress time — breathe slowly for a few minutes, get outside, and protect tonight’s sleep.'
    : st.avg > 50 ? 'Your body has been under pressure today; easy movement and an early night help it reset.'
    : st.avg <= 25 ? 'Calm day so far.' : 'Normal day.';
  return `${now} ${hi || med ? `${med ? `${fmtMins(med)} medium` : ''}${med && hi ? ', ' : ''}${hi ? `${fmtMins(hi)} high` : ''} so far. ` : ''}${tail}`.trim();
}
export const fmtMins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)} min` : ''}` : `${Math.round(m)} min`);
