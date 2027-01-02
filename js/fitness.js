// The fitness meter at the top of Today for a week of one's own (Jan 1 2027: a meter front and center, whether it goes up or down, why, and what
// raises it). The usual training model: every workout's load (js/strain.js: heart rate, effort, sets and pounds, or time), the last six weeks, the
// recent days most (a 42-day running average). Shown from 0 to 100: twice that average, so 40 is about two and a half hours of real training a week, kept up.
// The scale and its names are a judgement; the direction, and what a workout adds, are the model's. Pure: no DOM, no clock of its own.
const D = 864e5, K = 1 - Math.exp(-1 / 42), SPAN = 45, SEED = 21;
export const SCALE = 2, LEVELS = [[0, 'Just starting'], [20, 'Getting going'], [40, 'Fit'], [60, 'Very fit'], [80, 'Race sharp']];
const iso = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const add = (d, n) => iso(Date.parse(d + 'T12:00:00') + n * D), between = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / D);
const shown = (v) => Math.max(0, Math.min(100, Math.round(SCALE * v)));
// The same hour from two apps (a watch and a bike) is one workout: the one that says more about it.
export function once(work) {
  const out = [];
  for (const w of work.filter((x) => x.at && x.min >= 5).sort((a, b) => a.at - b.at)) {
    const k = out.findIndex((x) => Math.min(x.at + x.min * 6e4, w.at + w.min * 6e4) - Math.max(x.at, w.at) >= 0.6 * Math.min(x.min, w.min) * 6e4);
    if (k < 0) out.push(w); else if (w.load > out[k].load) out[k] = w;
  }
  return out;
}
const CARDIO = new Set(['run', 'bike', 'row', 'swim', 'cardio']);
const median = (l) => { const s = [...l].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
// work = [{ at, sport, name, min, load }]. null = nothing in the last six weeks.
// base = where the number was at the end of a day some six weeks ago ({ d, v }, kept in the settings and moved along every day: f.base). The number runs
// on from it, so it only moves by training and by time. Without one (the first time, or after two months away) it starts from the average of the first
// three weeks Forge knows; again when older workouts turn up (Strava or Tonal connected later).
export function fitness(work, today, now = Date.now(), base = null) {
  const l = once(work.filter((w) => w.at <= now)), from = add(today, 1 - SPAN), by = {}, seen = l.filter((w) => iso(w.at) >= from); if (!seen.length) return null;
  for (const w of l) by[iso(w.at)] = (by[iso(w.at)] || 0) + w.load;
  const first = l[0], cardio = l.find((w) => CARDIO.has(w.sport)), strong = l.find((w) => w.sport === 'strength'), c = cardio ? iso(cardio.at) : null, s = strong ? iso(strong.at) : null, older = (known, seenOn) => seenOn && seenOn < (known || base.on);
  let b = base && Number.isFinite(base.v) && base.d >= add(today, -62) && base.d <= add(today, -14) && !older(base.c, c) && !older(base.s, s) ? base : null;
  if (!b) { const l3 = Array.from({ length: SEED }, (_, k) => by[add(from, k)] || 0); b = { d: add(from, -1), v: l3.reduce((t, x) => t + x, 0) / SEED, c, s, on: today }; }
  const n = between(b.d, today), days = Array.from({ length: n }, (_, k) => add(b.d, k + 1)); let v = b.v;
  const val = days.map((d) => (v += ((by[d] || 0) - v) * K));
  // A day that isn't over doesn't count against it: until today's workout is done, it's yesterday's number.
  const r = by[today] ? n - 1 : n - 2, cur = val[r], ago = (k) => val[Math.max(0, r - k)], d7 = SCALE * (cur - ago(7));
  // Up or down takes most of a workout more or less than holding it does, and a point: every other day is four workouts one week and three the next.
  const dead = Math.max(1, 0.75 * median(seen.map((w) => w.load)) * K * SCALE), kind = d7 >= dead ? 'up' : d7 <= -dead ? 'down' : 'level';
  const lo = days[r - 6], hi = days[r], week = seen.filter((w) => iso(w.at) >= lo && iso(w.at) <= hi), min = week.reduce((t, w) => t + w.min, 0), load = week.reduce((t, w) => t + w.load, 0);
  const all = seen.reduce((t, w) => t + w.min, 0), rate = all >= 60 ? seen.reduce((t, w) => t + w.load, 0) / all : 1, need = ago(7) * 7, hold = need / Math.max(0.3, rate);
  const known = between(iso(first.at), today), score = shown(cur), lv = LEVELS.filter(([x]) => x <= score).at(-1), next = LEVELS.find(([x]) => x > score), keep = days.indexOf(add(today, -42));
  const settle = cardio && between(c, today) < 28 ? c : !cardio && known < 28 ? iso(first.at) : null;
  return { score, was: kind === 'level' ? score : shown(ago(7)), kind, cardio: !!cardio, d7: kind === 'level' ? 0 : Math.max(1, Math.round(Math.abs(d7))) * Math.sign(d7), d28: known >= 35 && !settle && r >= 28 ? score - shown(ago(28)) : null, high: !settle && known >= 35 && cur >= Math.max(...val.slice(Math.min(SEED - 1, r), r + 1)) - 1e-9 && kind === 'up',
    level: lv[1], next: next ? { n: next[0] - score, name: next[1] } : null, settle, series: days.slice(0, r + 1).map((d, k) => ({ d, v: SCALE * val[k] })), base: keep >= 0 ? { ...b, d: days[keep], v: Math.round(val[keep] * 1e4) / 1e4 } : b,
    week: { n: week.length, min, hold, harder: load > need && min <= hold, easier: load < need && min >= hold, idle: between(iso(l.at(-1).at), today), list: week.map((w) => ({ ...w, d: iso(w.at), pts: SCALE * w.load * K * (1 - K) ** between(iso(w.at), hi) })).sort((a, b) => b.at - a.at) }, end: val[n - 1], cur, open: !by[today], today };
}
// What's still to come, [{ d, load }]: what it says on the last of those days with all of it and with none (a day without a workout still shows the
// day before), and what each one brings (whole points that add up).
export function ahead(f, list) {
  const l = list.filter((x) => x.d >= f.today).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); if (!l.length) return null; const end = l.at(-1).d, n = between(f.today, end);
  const skip = f.end * (1 - K) ** n, full = l.map((x) => SCALE * x.load * K * (1 - K) ** between(x.d, end)), sum = full.reduce((a, b) => a + b, 0), to = shown(skip + sum / SCALE), no = shown(n ? skip / (1 - K) : f.open ? f.cur : skip), cut = Math.min(1, (to - no) / (sum || 1)), raw = full.map((x) => x * cut), pts = raw.map(Math.floor);
  for (let left = to - no - pts.reduce((a, b) => a + b, 0), i = 0, o = raw.map((x, k) => [x - Math.floor(x), k]).sort((a, b) => b[0] - a[0]); left > 0 && i < o.length; i++, left--) pts[o[i][1]]++;
  return { end, to, skip: no, pts };
}
