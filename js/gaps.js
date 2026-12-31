// What someone with a week of their own has going for them and what's missing (Dec 31 2026: the biggest weakness has to be seen on
// Today, and every exercise counts towards readiness without a ride counting as a run). Four things, and every workout counts for
// what it builds: the longest run (only running gets legs ready for running), how often they run, all cardio together (a run, a ride, a row, a swim,
// a brisk walk, a class: minute for minute), and strength days. The last four weeks. Pure: no DOM, no clock of its own.
// What the studies say and don't: cycling can stand in for part of the running (Menges 2026: 7 trials, no difference, wide margins; Mallol 2020: two hard
// bike sessions a week improved the 10K of women who run for fun), specific training still does a bit more (Foster 1995), a taper on the bike kept the 5K
// time where a running taper improved it (Houmard 1994), strength 2 to 3 times a week makes running 2 to 8% cheaper (Blagrove 2018). The weights are a judgement.
import { RUN_RACES, raceOf, toRace, weekFor, kindOf, levelOf, SPORT_NAME } from './mix.js';
const D = 864e5, WEEKS = 4, WALK = /\b(walk|hike|stroll)/i;
export const WEIGHT = { long: 0.35, engine: 0.3, often: 0.2, strong: 0.15 };
const S = (a) => a.summary || {}, day = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// Called a run but walked (by its name, or slower than 11 minutes a km).
const walked = (a) => WALK.test(a.name || '') || (S(a).distance > 0 && S(a).secs > 0 && S(a).distance / S(a).secs < 1.5);
// (No distance, or one nobody runs, under 2:50 a km: a GPS slip. Then from the time.)
export const metres = (a) => (S(a).distance > 0 && !(S(a).secs / S(a).distance < 0.17) ? S(a).distance : (S(a).secs || 0) * 2.1);
// A walk counts as cardio when it's brisk: 60% of the highest heart rate, or 3 miles an hour when no heart rate came with it.
const brisk = (a, max) => (S(a).avgHr && max ? S(a).avgHr >= 0.6 * max : (S(a).distance || 0) / (S(a).secs || 1) >= 1.34);
// d = { mix, acts, lifts: [{ at, secs, groups: ['legs' | 'push' | 'pull'] }], score: Tonal's { overall, upper, lower, core }, other: [{ sport: 'walk' | 'strength' | 'cardio' | 'light', startedAt, summary }], max }
export function lately(d, now = Date.now()) {
  const on = (t) => t <= now && now - t < 7 * WEEKS * D, acts = (d.acts || []).filter((a) => on(a.startedAt)), other = (d.other || []).filter((a) => on(a.startedAt));
  const lifting = (a) => (d.lifts || []).some((x) => Math.min(x.at + (x.secs || 0) * 1000, a.startedAt + S(a).secs * 1000) - Math.max(x.at, a.startedAt) >= 0.6 * Math.min(x.secs || 0, S(a).secs || 0) * 1000 && x.secs > 0),
    runs = acts.filter((a) => a.sport === 'run' && !walked(a) && (S(a).secs || 0) >= 600), far = runs.reduce((b, a) => (!b || metres(a) > metres(b) ? a : b), null);
  const cardio = [...acts.filter((a) => ['run', 'bike', 'row', 'swim'].includes(a.sport) && (a.sport !== 'run' || !walked(a) || brisk(a, d.max))), ...other.filter((a) => (a.sport === 'cardio' || (a.sport === 'walk' && brisk(a, d.max)) || (a.sport === 'light' && d.max && S(a).avgHr >= 0.6 * d.max)) && !lifting(a))]
    .filter((a) => (S(a).secs || 0) >= 600).sort((a, b) => a.startedAt - b.startedAt);
  // The same hour from two apps counts once.
  let secs = 0, end = 0; for (const a of cardio) { const s = Math.max(a.startedAt, end), e = a.startedAt + S(a).secs * 1000; if (e > s) { secs += (e - s) / 1000; end = e; } }
  const lift = new Set([...(d.lifts || []).filter((x) => on(x.at) && (x.secs || 0) >= 600).map((x) => day(x.at)), ...other.filter((a) => a.sport === 'strength' && (S(a).secs || 0) >= 900).map((a) => day(a.startedAt))]);
  const kinds = {}; for (const a of cardio) if (['run', 'bike', 'row', 'swim'].includes(a.sport)) (kinds[a.sport] ||= { n: 0, min: 0 }).n++, (kinds[a.sport].min += Math.round(S(a).secs / 60));
  const lasts = [...(d.acts || []).map((a) => a.startedAt), ...(d.lifts || []).map((x) => x.at), ...(d.other || []).map((a) => a.startedAt)].filter((t) => t <= now);
  return { runs, far, runDays: new Set(runs.map((a) => day(a.startedAt))).size, min: secs / 60 / WEEKS, lift: lift.size, kinds, last: lasts.length ? Math.max(...lasts) : null, any: acts.length + other.length + lift.size };
}
// The four with how far along each is (0 to 1), the one that would help most first. With a race: what its distance asks for. Without: their own plan.
export function four(d, today, now = Date.now()) {
  const x = lately(d, now), r = raceOf(d.mix), race = r && toRace(d.mix, today) >= 0 ? r : null, R = race && RUN_RACES[race.type], week = weekFor(d.mix, today).flat(), cardio = week.filter((s) => !s.startsWith('S:')), l = [];
  const add = (k, have, want, more = {}) => { if (want > 0) l.push({ k, have, want, f: Math.min(1, have / want), w: WEIGHT[k], ...more }); }, longS = cardio.find((s) => levelOf(s) === 'long');
  if (R) { add('long', x.far ? metres(x.far) : 0, R.long, { unit: 'm' }); add('often', x.runDays / WEEKS, R.wk); add('engine', x.min, R.engine); add('strong', x.lift / WEEKS, Math.max(2, Math.min(3, week.filter((s) => s.startsWith('S:')).length))); }
  else {
    const kind = longS && kindOf(longS), one = kind && (d.acts || []).filter((a) => a.sport === kind && a.startedAt <= now && now - a.startedAt < 7 * WEEKS * D && !(kind === 'run' && walked(a))).reduce((b, a) => Math.max(b, (S(a).secs || 0) / 60), 0);
    if (longS) add('long', one, d.mix.long || 40, { unit: 'min', kind }); add('often', x.runDays / WEEKS, cardio.filter((s) => kindOf(s) === 'run').length);
    add('engine', x.min, cardio.reduce((t, s) => t + (levelOf(s) === 'long' ? d.mix.long || 40 : d.mix.min || 30), 0)); add('strong', x.lift / WEEKS, week.filter((s) => s.startsWith('S:')).length);
  }
  const W = l.reduce((t, p) => t + p.w, 0) || 1, parts = l.map((p) => ({ ...p, w: p.w / W })).sort((a, b) => a.f - b.f || b.w - a.w);      // (the weakest first, not the one the race cares about most)
  return { pct: Math.round(100 * parts.reduce((t, p) => t + p.w * p.f, 0)), parts, gap: parts[0] && parts[0].f < 0.9 ? parts[0] : null, race, R, longM: x.far ? metres(x.far) : 0, longMin: x.far ? Math.round(S(x.far).secs / 60) : 0, time: R ? timeFor(d.acts || [], R, now) : null, idle: x.last ? Math.round((Date.parse(day(now)) - Date.parse(day(x.last))) / D) : null, any: x.any, str: strength(d, week, x, now) };
}
// Inside strength: which part is furthest behind. By when legs, push and pull were last trained (only what the week has), and Tonal's own score by region.
const PART = { 'S:lower': 'legs', 'S:lower2': 'legs', 'S:upper': 'pull', 'S:upper2': 'push' };
function strength(d, week, x, now) {
  const has = [...new Set(week.map((s) => PART[s]).filter(Boolean))], ago = (g) => { const t = Math.max(0, ...(d.lifts || []).filter((l) => l.at <= now && (l.groups || []).includes(g)).map((l) => l.at)); return t && now - t < 7 * WEEKS * D ? Math.round((Date.parse(day(now)) - Date.parse(day(t))) / D) : null; };
  // (Classes and workouts that don't say which muscles: then nobody knows what's behind.)
  const told = !x.lift || (d.lifts || []).some((l) => l.at <= now && now - l.at < 7 * WEEKS * D && l.groups?.length), since = (told ? has : []).map((g) => ({ g, days: ago(g) })).sort((a, b) => (b.days ?? 99) - (a.days ?? 99)), sc = d.score || {}, reg = ['upper', 'lower', 'core'].filter((k) => sc[k] > 0).map((k) => ({ k, v: Math.round(sc[k]) })).sort((a, b) => a.v - b.v);
  return { days: x.lift, since, behind: x.lift && since[0] && (since[0].days ?? 99) >= 8 ? since[0] : null, reg, low: reg.length === 3 && reg[0].v < 0.9 * ((reg[1].v + reg[2].v) / 2) ? reg[0] : null, overall: sc.overall > 0 ? Math.round(sc.overall) : null };
}
// The time their own runs point to (Riegel 1981: time grows with distance to the power 1.06; good up to a half marathon, Vickers 2016). Training runs aren't
// races, so up to 5% quicker. From runs of at least 40% of the distance; when there are none, the longest one.
function timeFor(acts, R, now) {
  const l = acts.filter((a) => a.sport === 'run' && !walked(a) && a.startedAt <= now && now - a.startedAt < 56 * D && S(a).distance >= 3000 && S(a).secs >= 900 && S(a).secs / S(a).distance > 0.17), far = l.filter((a) => S(a).distance >= 0.4 * R.m), use = far.length ? far : l.sort((a, b) => S(b).distance - S(a).distance).slice(0, 1);
  const t = use.map((a) => S(a).secs * (R.m / S(a).distance) ** 1.06).sort((a, b) => a - b)[0]; return t ? [t * 0.95, t] : null;
}
// The same, had this one been done today: what doing it is worth.
export function withOne(d, today, w, now = Date.now()) {
  const act = { id: 'then', sport: w.sport, startedAt: now, name: '', summary: { secs: w.min * 60, distance: 0 } };
  return four(w.sport === 'strength' ? { ...d, lifts: [...(d.lifts || []), { at: now, secs: w.min * 60 }] } : { ...d, acts: [...(d.acts || []), act] }, today, now).pct;
}
// Which of the four a planned session works on.
export const helpsWith = (item, k) => (item.kind === 'gym' || item.kind === 'tonal' ? k === 'strong' : k === 'engine' ? !!SPORT_NAME[item.kind] : k === 'often' ? item.kind === 'run' : k === 'long' && levelOf(item.role || '') === 'long');
