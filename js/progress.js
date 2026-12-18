// Progress (Calendar → Progress): training load, strength records and gains, cardio gains. Pure — no DOM.
// Korey: "keep stats of PRs and graphs of strength and cardio gains on a separate tab under history showing training
// load and strength plus fitness".
import { byId } from './gym/exercises.js';
import { workingSets, effLoad } from './gym/engine.js';

const DAY = 864e5;
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (d, n) => iso(Date.parse(d + 'T12:00:00') + n * DAY);
const r1 = (x) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- training load (fitness / fatigue / form)
// The standard performance-management model: fitness = 42-day exponentially weighted daily load, fatigue = 7-day,
// form = yesterday's fitness − fatigue. Load is Forge's strain load (≈ TSS; strength from sets and pounds).
export function pmc(loads, { days = 90, now = Date.now(), warm = 120 } = {}) {
  const end = iso(now), start = addDays(end, -(days + warm - 1));
  const kC = 1 - Math.exp(-1 / 42), kA = 1 - Math.exp(-1 / 7);
  let ctl = 0, atl = 0;
  const out = [];
  for (let d = start, i = 0; d <= end; d = addDays(d, 1), i++) {
    const tsb = ctl - atl, load = loads[d] || 0;
    ctl += (load - ctl) * kC; atl += (load - atl) * kA;
    if (i >= warm) out.push({ date: d, load: r1(load), ctl: r1(ctl), atl: r1(atl), tsb: r1(tsb) });
  }
  return out;
}
// What form means, in words (ranges as commonly used with this model).
export function formWord(tsb) {
  if (tsb > 15) return { k: 'fresh', text: 'Very fresh — good for racing; fitness slowly fades if it stays here' };
  if (tsb > 5) return { k: 'fresh', text: 'Fresh — ready for a hard day or a race' };
  if (tsb >= -10) return { k: 'neutral', text: 'Balanced — keep training as planned' };
  if (tsb >= -30) return { k: 'build', text: 'Building — productive training, fatigue is expected' };
  return { k: 'deep', text: 'Very tired — big load; watch readiness and sleep' };
}

// ---------------------------------------------------------------- strength: records and gains
// Estimated max (1RM) by Epley, from the weight and reps alone (ratings don't inflate records).
export const epley = (load, reps) => (reps > 0 ? load * (1 + reps / 30) : 0);

export function liftStats(sessions = [], bodyLb = 180, now = Date.now()) {
  const per = {};
  for (const s of [...sessions].filter((x) => !x.deleted).sort((a, b) => a.startedAt - b.startedAt)) {
    const day = {};
    for (const [id, set] of workingSets(s)) {
      const ex = byId[id]; if (!ex || ex.timed) continue;
      const load = effLoad(ex, set.w, bodyLb), e = epley(load, set.reps);
      const p = (per[id] ||= { id, name: ex.name, kind: ex.kind, load: ex.load, sessions: 0, series: [], best: null, heavy: null, reps: {}, prs: [] });
      const d = (day[id] ||= { t: s.startedAt, e: 0, w: 0, reps: 0, vol: 0 });
      d.vol += (set.w || 0) * set.reps;
      if (e > d.e) Object.assign(d, { e, w: set.w || 0, reps: set.reps });
      // Records, in order: best estimated max, heaviest weight, most reps at a weight.
      if (!p.best || e > p.best.e + 0.01) { if (p.best) p.prs.push({ t: s.startedAt, type: 'e1rm', text: `est. max ${Math.round(e)} lb`, from: Math.round(p.best.e) }); p.best = { e, w: set.w || 0, reps: set.reps, t: s.startedAt }; }
      if (ex.load !== 'bw' && (!p.heavy || (set.w || 0) > p.heavy.w)) { if (p.heavy && set.w) p.prs.push({ t: s.startedAt, type: 'weight', text: `heaviest ${set.w} lb × ${set.reps}`, from: p.heavy.w }); p.heavy = { w: set.w || 0, reps: set.reps, t: s.startedAt }; }
      const key = ex.load === 'bw' ? 'bw' : String(set.w || 0), prev = p.reps[key];
      if (!prev || set.reps > prev.reps) { if (prev) p.prs.push({ t: s.startedAt, type: 'reps', text: `${set.reps} reps at ${ex.load === 'bw' ? 'bodyweight' : `${set.w} lb`}`, from: prev.reps }); p.reps[key] = { reps: set.reps, t: s.startedAt }; }
    }
    for (const [id, d] of Object.entries(day)) { per[id].sessions++; per[id].series.push({ t: d.t, e1rm: Math.round(d.e), w: d.w, reps: d.reps, vol: d.vol }); }
  }
  const list = Object.values(per);
  for (const p of list) {
    // One PR line per session per lift (the best of what was beaten that day).
    const byT = new Map();
    for (const x of p.prs) { const o = byT.get(x.t); if (!o || ['e1rm', 'weight', 'reps'].indexOf(x.type) < ['e1rm', 'weight', 'reps'].indexOf(o.type)) byT.set(x.t, x); }
    p.prs = [...byT.values()];
    const s = p.series, first = s.slice(0, 3), last = s.slice(-3);
    const avg = (a) => a.reduce((x, y) => x + y.e1rm, 0) / a.length;
    p.change = s.length >= 4 ? Math.round(((avg(last) - avg(first)) / avg(first)) * 100) : null;   // % since the start
    p.lastT = s.length ? s[s.length - 1].t : 0;
  }
  // Main lifts to chart: the big ones (and compounds) done most often, recent first.
  const rank = (p) => (p.kind === 'big' ? 2 : p.kind === 'compound' ? 1 : 0) * 100 + p.sessions * 5 - (now - p.lastT) / (14 * DAY);
  const main = list.filter((p) => p.sessions >= 2 && p.load !== 'bw').sort((a, b) => rank(b) - rank(a));
  const recentPRs = list.flatMap((p) => p.prs.map((x) => ({ ...x, id: p.id, name: p.name }))).filter((x) => now - x.t < 42 * DAY).sort((a, b) => b.t - a.t);
  return { lifts: list, main, recentPRs };
}

// Weekly strength volume (pounds moved, Monday weeks): Forge gym sessions + Tonal workouts, last `weeks` weeks.
export function weeklyVolume({ gym = [], tonal = [] } = {}, { weeks = 12, now = Date.now() } = {}) {
  const monday = (t) => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d.getTime()); };
  const thisWk = monday(now), out = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ week: addDays(thisWk, -7 * i), gym: 0, tonal: 0 });
  const add = (t, k, v) => { const w = out.find((x) => x.week === monday(t)); if (w) w[k] += v; };
  for (const g of gym) add(g.startedAt, 'gym', g.summary?.volume || 0);
  for (const t of tonal) add(Date.parse(t.start), 'tonal', t.volumeLb || 0);
  return out.map((w) => ({ ...w, gym: Math.round(w.gym), tonal: Math.round(w.tonal) }));
}

// ---------------------------------------------------------------- cardio gains
// FTP / CP over time from the change log ({at, ftp?, cp?}), ending at today's values.
export function thresholdSeries(log = [], key, current, now = Date.now()) {
  const pts = log.filter((x) => x && x[key] != null).sort((a, b) => a.at - b.at).map((x) => ({ t: x.at, v: x[key] }));
  if (current != null && (!pts.length || pts[pts.length - 1].v !== current)) pts.push({ t: now, v: current });
  else if (pts.length) pts.push({ t: now, v: pts[pts.length - 1].v });
  return pts;
}
// Monthly bests and efficiency from rides and runs ({sport, startedAt, summary:{secs, np, avgPower, avgHr}}):
// ride = best average power over 20+ min; run = Stryd power per heartbeat (W/bpm × 100) — the same pace for
// fewer beats is aerobic fitness.
export function monthlyCardio(acts = [], { months = 6, now = Date.now() } = {}) {
  const key = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const out = [];
  const d0 = new Date(now); d0.setDate(1);
  for (let i = months - 1; i >= 0; i--) { const d = new Date(d0.getFullYear(), d0.getMonth() - i, 1); out.push({ month: key(d.getTime()), label: d.toLocaleDateString([], { month: 'short' }), ride: null, rideN: 0, runEf: null, runN: 0, hrs: 0 }); }
  const ef = {};
  for (const a of acts) {
    const m = out.find((x) => x.month === key(a.startedAt)); if (!m) continue;
    const s = a.summary || {}, p = s.np || s.avgPower;
    if (a.sport === 'bike' || a.sport === 'run' || a.sport === 'swim') m.hrs += (s.secs || 0) / 3600;
    if (a.sport === 'bike' && p && (s.secs || 0) >= 20 * 60) { m.ride = Math.max(m.ride || 0, Math.round(p)); m.rideN++; }
    if (a.sport === 'run' && s.avgPower && s.avgHr && (s.secs || 0) >= 20 * 60) (ef[m.month] ||= []).push(s.avgPower / s.avgHr);
  }
  for (const m of out) { const e = ef[m.month]; if (e?.length) { m.runEf = Math.round((e.reduce((a, b) => a + b, 0) / e.length) * 100) / 100; m.runN = e.length; } m.hrs = r1(m.hrs); }
  return out;
}
