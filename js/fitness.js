// The fitness meter at the top of Today for a week of one's own (Jan 1 2027: a meter front and center, whether it goes up or down, why, and what
// raises it). The usual training model: every workout's load (js/strain.js: heart rate, effort, sets and pounds, or time), the last six weeks, the
// recent days most (a 42-day running average). Shown from 0 to 100: twice that average, so 40 is about two and a half hours of real training a week, kept up.
// The scale and its names are a judgement; the direction, and what a workout adds, are the model's. Pure: no DOM, no clock of its own.
const D = 864e5, K = 1 - Math.exp(-1 / 42), SPAN = 45;
export const SCALE = 2, LEVELS = [[0, 'Just starting'], [20, 'Getting going'], [40, 'Fit'], [60, 'Very fit'], [80, 'Race sharp']];
const iso = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const add = (d, n) => iso(Date.parse(d + 'T12:00:00') + n * D), between = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / D);
const shown = (v, k = SCALE) => Math.max(0, Math.min(k === SCALE ? 100 : 999, Math.round(k * v)));
// The same hour from two apps (a watch and a bike) is one workout: the one that says more about it.
export function once(work) {
  const out = [];
  for (const w of work.filter((x) => x.at && x.min >= 5).sort((a, b) => a.at - b.at)) {
    const k = out.findIndex((x) => Math.min(x.at + x.min * 6e4, w.at + w.min * 6e4) - Math.max(x.at, w.at) >= 0.6 * Math.min(x.min, w.min) * 6e4);
    if (k < 0) out.push(w); else if (w.load > out[k].load) out[k] = w;
  }
  return out;
}
const median = (l) => { const s = [...l].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
// work = [{ at, sport, name, min, load }]. null = nothing in the last six weeks.
// base = where the number was at the end of a day some six weeks ago ({ d, v }, kept in the settings and moved along every day: f.base). The number runs
// on from it, so it only moves by training and by time. Without one (the first time, or after two months away) it runs through everything known, four
// months of Strava and Tonal's weeks (`start`); again when older workouts turn up.
// There is no waiting (Jan 1 2027: start from the history, calibrate along the way):
// cardio, or strength, from before the first one Forge knows is taken to have been like the (up to four) weeks after it. Worked out once and kept with
// the base (u), or it would move the number by itself; it weighs less every day. (Strength first seen well inside the 45 days Tonal shows really began then.)
const BACK = 120, LIFT = (w) => w.sport === 'strength', byDay = (l) => { const m = {}; for (const w of l) m[iso(w.at)] = (m[iso(w.at)] || 0) + w.load; return m; };
function start(l, today) {
  const kind = (x) => { if (!x.length) return null; const f = iso(x[0].at), by = byDay(x), n = Math.min(28, between(f, today) + 1); let t = 0; for (let k = 0; k < n; k++) t += by[add(f, k)] || 0; return { f, by, u: t / Math.max(7, n) }; };
  const C = kind(l.filter((w) => !LIFT(w))), S = kind(l.filter(LIFT)); if (S && between(S.f, today) < 30) S.u = 0; const all = [C, S].filter(Boolean), d = add(today, -46), from = [add(today, -BACK), all.map((x) => x.f).sort()[0]].sort()[1]; let v = all.reduce((t, x) => t + x.u, 0);
  for (let x = from; x <= d; x = add(x, 1)) v += (all.reduce((t, k) => t + (x < k.f ? k.u : k.by[x] || 0), 0) - v) * K;      // (known for less than that: as it has been since)
  return { d, v, c: C?.f || null, s: S?.f || null, u: [C?.u || 0, S?.u || 0], on: today };
}
// Where the number runs on from: the one kept, or a new start.
export function begin(l, today, base = null) {
  const cardio = l.find((w) => !LIFT(w)), strong = l.find(LIFT), older = (w, known) => w && iso(w.at) < (known || base.on);
  return base && Number.isFinite(base.v) && Array.isArray(base.u) && base.d >= add(today, -62) && base.d <= add(today, -14) && !older(cardio, base.c) && !older(strong, base.s) ? base : l.length ? start(l, today) : null;
}
// series = the same average worked out elsewhere ([{ date, ctl }], up to today), shown as it is with scale 1: his own, where History, Progress and the
// race forecast show that number already.
export function fitness(work, today, now = Date.now(), base = null, { series = null, scale = SCALE } = {}) {
  const l = once(work.filter((w) => w.at <= now)), from = add(today, 1 - SPAN), seen = l.filter((w) => iso(w.at) >= from); if (!seen.length) return null; const by = byDay(l);
  const b = begin(l, today, base), cardio = l.some((w) => !LIFT(w)), S = (v) => shown(v, scale);
  const guess = (d) => (b.c && d < b.c ? b.u[0] : 0) + (b.s && d < b.s ? b.u[1] : 0);      // what isn't known of the weeks it runs over
  const days = series ? series.map((x) => x.date) : Array.from({ length: between(b.d, today) }, (_, k) => add(b.d, k + 1)), n = days.length; let v = b.v;
  const val = series ? series.map((x) => x.ctl) : days.map((d) => (v += ((by[d] || 0) + guess(d) - v) * K));
  // A day that isn't over doesn't count against it: until today's workout is done, it's yesterday's number.
  const r = by[today] ? n - 1 : n - 2, cur = val[r], ago = (k) => val[Math.max(0, r - k)], d7 = scale * (cur - ago(7));
  // Up or down takes most of a workout more or less than holding it does, and a point: every other day is four workouts one week and three the next.
  const dead = Math.max(1, 0.75 * median(seen.map((w) => w.load)) * K * scale), kind = d7 >= dead ? 'up' : d7 <= -dead ? 'down' : 'level';
  const lo = days[r - 6], hi = days[r], week = seen.filter((w) => iso(w.at) >= lo && iso(w.at) <= hi), min = week.reduce((t, w) => t + w.min, 0), load = week.reduce((t, w) => t + w.load, 0);
  const all = seen.reduce((t, w) => t + w.min, 0), rate = all >= 60 ? seen.reduce((t, w) => t + w.load, 0) / all : 1, need = ago(7) * 7, hold = need / Math.max(0.3, rate);
  const usual = seen.some((w) => iso(w.at) < lo);      // (a first workout isn't harder than usual: there is no usual yet)
  const known = between(b.c || b.s, today), score = S(cur), lv = LEVELS.filter(([x]) => x <= score).at(-1), next = LEVELS.find(([x]) => x > score), keep = days.indexOf(add(today, -42));
  return { score, was: kind === 'level' ? score : S(ago(7)), kind, cardio, scale, d7: kind === 'level' ? 0 : Math.max(1, Math.round(Math.abs(d7))) * Math.sign(d7), d28: known >= 35 && r >= 28 ? score - S(ago(28)) : null, high: known >= 42 && cur >= Math.max(...val.slice(0, r + 1)) - 1e-9 && kind === 'up',
    level: lv[1], next: next ? { n: next[0] - score, name: next[1] } : null, since: { cardio: b.c, strength: b.s }, known, series: days.slice(0, r + 1).map((d, k) => ({ d, v: scale * val[k] })), base: keep >= 0 ? { ...b, d: days[keep], v: Math.round(val[keep] * 1e4) / 1e4 } : b,
    week: { n: week.length, min, hold, harder: usual && load > need && min <= hold, easier: usual && load < need && min >= hold, idle: between(iso(l.at(-1).at), today), list: week.map((w) => ({ ...w, d: iso(w.at), pts: scale * w.load * K * (1 - K) ** between(iso(w.at), hi) })).sort((a, b) => b.at - a.at) }, end: val[n - 1], cur, avg: val.slice(Math.max(0, r - 6), r + 1).reduce((t, x) => t + x, 0) / Math.min(7, r + 1), open: !by[today], today };
}
// What's still to come, [{ d, load }]: what it says on the last of those days with all of it and with none (a day without a workout still shows the
// day before), and what each one brings (whole points that add up).
export function ahead(f, list) {
  const SC = f.scale || SCALE, S = (v) => shown(v, SC);
  const l = list.filter((x) => x.d >= f.today).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); if (!l.length) return null; const end = l.at(-1).d, n = between(f.today, end);
  const skip = f.end * (1 - K) ** n, full = l.map((x) => SC * x.load * K * (1 - K) ** between(x.d, end)), sum = full.reduce((a, b) => a + b, 0), to = S(skip + sum / SC), no = S(n ? skip / (1 - K) : f.open ? f.cur : skip), cut = Math.min(1, (to - no) / (sum || 1)), raw = full.map((x) => x * cut), pts = raw.map(Math.floor);
  for (let left = to - no - pts.reduce((a, b) => a + b, 0), i = 0, o = raw.map((x, k) => [x - Math.floor(x), k]).sort((a, b) => b[0] - a[0]); left > 0 && i < o.length; i++, left--) pts[o[i][1]]++;
  return { end, to, skip: no, pts };
}
// The alpha's scars (Korey, Jan 1 2027: "as my fitness goes up a certain percent the alpha gets more scars", Jan 2: "he should lose scars if I lose fitness.
// Think stronger or weaker"): one for every 5% over where he was the day it began, five in all, and it goes again when the fitness that earned it does.
// The week's average counts, then and now: three workouts a week swing the number by 5% inside every week. A scar goes 2 points under what earned it, so it
// doesn't come and go on the line. was = { from, at, n }. keep = nothing is taken away now (a list is still loading, race week).
// (All of that first day is where he starts, the highest of it: lists arrive one after the other.)
export const SCAR = 5, SCARS = 5, SLACK = 2;
export function scars(f, was, today, keep = false) {
  if (!f || !(f.avg > 0)) return was || null;
  const o = was && was.from > 0 && !(was.at === today && !was.n && f.avg > was.from) ? was : { from: Math.round(f.avg * 10) / 10, at: today, n: 0 }, up = 100 * (f.avg / o.from - 1) + 1e-9, at = (p) => Math.ceil(f.scale * o.from * (1 + p / 100) - 1e-9);
  let n = o.n; while (n < SCARS && up >= SCAR * (n + 1)) n++; while (n > 0 && !keep && up < SCAR * n - SLACK) n--;
  return { from: o.from, at: o.at, n, up: Math.round(up), next: n < SCARS ? at(SCAR * (n + 1)) : null, under: n ? at(SCAR * n - SLACK) : null, won: n > o.n, lost: n < o.n };
}
