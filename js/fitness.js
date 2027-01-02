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
// work = [{ at, sport, name, min, load }]. null = nothing in the last six weeks.
export function fitness(work, today, now = Date.now()) {
  const l = once(work.filter((w) => w.at <= now)), from = add(today, 1 - SPAN), by = {}, seen = l.filter((w) => iso(w.at) >= from); if (!seen.length) return null;
  for (const w of seen) by[iso(w.at)] = (by[iso(w.at)] || 0) + w.load;
  // What came before those weeks isn't known for everything (Tonal goes back about that far), so it starts from the average of the first three.
  const days = Array.from({ length: SPAN }, (_, k) => add(from, k)); let v = days.slice(0, SEED).reduce((t, d) => t + (by[d] || 0), 0) / SEED;
  const val = days.map((d) => (v += ((by[d] || 0) - v) * K));
  // A day that isn't over doesn't count against it: until today's workout is done, it's yesterday's number.
  const r = by[today] ? SPAN - 1 : SPAN - 2, cur = val[r], ago = (n) => val[r - n], d7 = SCALE * (cur - ago(7)), first = l[0], cardio = l.find((w) => CARDIO.has(w.sport));
  const lo = days[r - 6], hi = days[r], week = seen.filter((w) => iso(w.at) >= lo && iso(w.at) <= hi), min = week.reduce((t, w) => t + w.min, 0), load = week.reduce((t, w) => t + w.load, 0);
  const all = seen.reduce((t, w) => t + w.min, 0), rate = all >= 60 ? seen.reduce((t, w) => t + w.load, 0) / all : 1, need = ago(7) * 7, hold = need / Math.max(0.3, rate);
  const known = between(iso(first.at), today), score = shown(cur), was = shown(ago(7)), kind = d7 >= 1 ? 'up' : d7 <= -1 ? 'down' : 'level', lv = LEVELS.filter(([n]) => n <= score).at(-1), next = LEVELS.find(([n]) => n > score);
  const settle = cardio && between(iso(cardio.at), today) < 28 ? iso(cardio.at) : !cardio && known < 28 ? iso(first.at) : null;
  return { score, was, kind, cardio: !!cardio, d7: kind === 'level' ? 0 : Math.max(1, Math.round(Math.abs(d7))) * Math.sign(d7), d28: known >= 35 && !settle ? score - shown(ago(28)) : null, high: !settle && known >= 35 && cur >= Math.max(...val.slice(SEED - 1, r + 1)) - 1e-9 && kind === 'up',
    level: lv[1], next: next ? { n: next[0] - score, name: next[1] } : null, settle, series: days.slice(0, r + 1).map((d, k) => ({ d, v: SCALE * val[k] })),
    week: { n: week.length, min, hold, harder: load > need && min <= hold, easier: load < need && min >= hold, idle: between(iso(l.at(-1).at), today), list: week.map((w) => ({ ...w, d: iso(w.at), pts: SCALE * w.load * K * (1 - K) ** between(iso(w.at), hi) })).sort((a, b) => b.at - a.at) }, end: val[SPAN - 1], today };
}
// What's still to come, [{ d, load }]: where it ends up with all of it and with none, and what each one brings (whole points that add up).
export function ahead(f, list) {
  const l = list.filter((x) => x.d >= f.today).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); if (!l.length) return null; const end = l.at(-1).d, n = between(f.today, end);
  const skip = f.end * (1 - K) ** n, raw = l.map((x) => SCALE * x.load * K * (1 - K) ** between(x.d, end)), to = shown(skip + raw.reduce((a, b) => a + b, 0) / SCALE), no = shown(skip), pts = raw.map(Math.floor);
  for (let left = to - no - pts.reduce((a, b) => a + b, 0), i = 0, o = raw.map((x, k) => [x - Math.floor(x), k]).sort((a, b) => b[0] - a[0]); left > 0 && i < o.length; i++, left--) pts[o[i][1]]++;
  return { end, to, skip: no, pts };
}
