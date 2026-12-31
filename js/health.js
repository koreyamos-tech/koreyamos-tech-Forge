import * as STM from './stress.js';
// Health tab: readiness plus Apple Health trends (HRV, resting HR, sleep, breathing, oxygen, wrist temp, VO2 max)
// and training load, as small charts that share one date axis. Tap or drag on any chart to read a day.
// Data comes from the relay's /readiness (fed by the Forge app reading Apple Health, or the "Forge Health" Shortcut on the website).

const C = { // chart colours (validated categorical slots for the dark surface)
  blue: '#338ced', aqua: '#00a888', violet: '#9887ef', orange: '#e76624', red: '#eb6263',
  line: '#cbeff8', load: '#cbeff8', grid: '#20282b', surface: '#050606', mute: '#93a0a5', text: '#eef3f4', band: 'rgba(255,255,255,0.06)',
};
const STATUS = { green: ['var(--good)', 'Primed'], amber: ['var(--warn)', 'Normal'], red: ['var(--bad)', 'Run down'] };
const STAGES = [['deep', 'Deep', C.blue], ['core', 'Core', C.aqua], ['rem', 'REM', C.violet], ['awake', 'Awake', C.orange]];
const SVGNS = 'http://www.w3.org/2000/svg';
const DAY = 864e5;

const fmtDate = (key, o = { month: 'short', day: 'numeric' }) => new Date(key + 'T12:00:00').toLocaleDateString([], o);
const localKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const clockOf = (min) => { // minutes from midnight (negative = evening before) → "10:42 PM"
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  return `${(h % 12) || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
};
const hourLabel = (min) => { const h = ((Math.round(min / 60) % 24) + 24) % 24; return `${(h % 12) || 12} ${h < 12 ? 'AM' : 'PM'}`; };
const hm = (h) => (h == null ? '–' : `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : 0; };
const fix = (x, d = 0) => (x == null ? '–' : Number(x).toFixed(d));

function el(tag, attrs = {}, kids = []) {
  const svg = ['svg', 'g', 'path', 'rect', 'line', 'circle', 'text'].includes(tag);
  const n = svg ? document.createElementNS(SVGNS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v; else if (k === 'class') n.setAttribute('class', v); else n.setAttribute(k, v);
  }
  for (const c of [].concat(kids)) if (c != null) n.append(c);
  return n;
}

// ---- metric definitions ----
// Each panel: how to read a value for a day, the chart form, units and which direction is "better".
const PANELS = [
  { id: 'score', title: 'Readiness', kind: 'status', get: (d) => d.score, unit: '', dec: 0, domain: [0, 100],
    about: 'Your daily score: HRV 45%, resting heart rate 30% (both against your own last 30 days) and sleep 25% (last night two thirds, your 7-day average one third, against 7.5 h; naps count). A short night limits the score however good your HRV is: under 4 h scores red, under 5.5 h (last night or on average) can’t score green, and the limit is gone by 7 h. Breathing rate and wrist temperature can pull it down.' },
  { id: 'strain', title: 'Strain', kind: 'strain', get: (d) => (d.strain?.s > 0 ? d.strain.s : null), unit: '', dec: 1, domain: [0, 21],
    about: 'How much each day took out of you, 0 to 21: workouts, moving about and stress. The lighter block behind a day is the target it had, set by the plan and that morning’s readiness. A rest day is on target when you rest. Days from before Forge kept targets have none.' },
  { id: 'hrv', title: 'Heart rate variability', short: 'HRV', kind: 'trend', get: (d) => d.hrv, unit: 'ms', dec: 0, better: 1,
    about: 'Overnight average (Apple’s SDNN). Above your normal range means recovered; several days below it means fatigue or stress is building.' },
  { id: 'rhr', title: 'Resting heart rate', short: 'Resting HR', kind: 'trend', get: (d) => d.rhr, unit: 'bpm', dec: 0, better: -1,
    about: '5+ bpm above normal after hard training, travel, alcohol or a bug is a reason to go easy.' },
  { id: 'sleep', title: 'Sleep', kind: 'sleep', get: (d) => d.sleep, unit: 'h', dec: 1, better: 1, goal: 7.5,
    about: 'Time asleep from your Apple Watch, split into sleep stages. The dashed line is a 7.5 h goal. Your readiness score counts the hours, last night and the week’s average, plus naps. It doesn’t count stages: watches can’t measure those well enough.' },
  { id: 'timing', title: 'Sleep timing', kind: 'timing', get: (d) => (d.bed != null && d.wake != null ? d.bed : null),
    about: 'When you fell asleep and woke up. A steady schedule helps recovery as much as total hours.' },
  { id: 'resp', title: 'Breathing rate', short: 'Breathing', kind: 'trend', get: (d) => d.resp, unit: 'br/min', dec: 1, better: -1,
    about: 'Breaths per minute while asleep. It rarely moves — a jump of 1+ is often the first sign of getting sick.' },
  { id: 'spo2', title: 'Blood oxygen', kind: 'trend', get: (d) => d.spo2, unit: '%', dec: 1, better: 1,
    about: 'Overnight average. 95–100% is typical; a drop alongside other warning signs is worth watching.' },
  { id: 'temp', title: 'Wrist temperature', kind: 'diverge', get: (d) => (d.tempDev != null ? +(d.tempDev * 1.8).toFixed(2) : null), unit: '°F', dec: 1,
    about: 'Overnight wrist temperature against your normal. +1 °F or more, with a higher breathing rate or resting HR, often means illness.' },
  { id: 'vo2', title: 'VO₂ max', short: 'VO₂ max', kind: 'trend', get: (d) => d.vo2, unit: 'ml/kg/min', dec: 1, better: 1, sparse: true,
    about: 'Apple’s cardio fitness estimate from outdoor walks and runs. It moves slowly — watch the trend over months.' },
  { id: 'load', title: 'Training load', kind: 'load', get: (d) => d.load || null, unit: 'TSS', dec: 0,
    about: 'Daily stress score from Forge rides plus your Strava rides and runs. Compare it with HRV and sleep to see what your body handles.' },
];

// Someone's own week (js/easy.js): these first, the rest on a tap, training load in watts-talk never.
const OWN_FIRST = new Set(['score', 'sleep', 'rhr', 'strain']), OWN_NOT = new Set(['load']);

// ---- data shaping ----
function buildDays(data, activities, n, strain = {}) {
  const byDate = Object.fromEntries((data?.days || []).map((d) => [d.date, d]));
  const load = {};
  for (const a of activities || []) {
    const k = localKey(new Date(a.startedAt));
    load[k] = (load[k] || 0) + (a.summary?.tss || 0);
  }
  const end = new Date(); end.setHours(12, 0, 0, 0);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const k = localKey(new Date(end - i * DAY));
    out.push({ ...(byDate[k] || {}), date: k, load: load[k] ? Math.round(load[k]) : null, strain: strain[k] || null });
  }
  return out;
}
// Normal range: mean ± 1 SD over the 30 days before the most recent value.
function normal(all, get) {
  let last = -1;
  for (let i = all.length - 1; i >= 0; i--) if (get(all[i]) != null) { last = i; break; }
  if (last < 0) return null;
  const v = all.slice(Math.max(0, last - 30), last).map(get).filter((x) => x != null);
  if (v.length < 5) return null;
  const m = mean(v), s = sd(v);
  return { mean: m, lo: m - s, hi: m + s, n: v.length };
}
const rolling = (days, get, w = 7) => days.map((_, i) => {
  const v = days.slice(Math.max(0, i - w + 1), i + 1).map(get).filter((x) => x != null);
  return v.length >= Math.min(3, w) ? mean(v) : null;
});
function niceTicks(lo, hi, count = 3) {
  if (!(hi > lo)) { hi = lo + 1; lo -= 1; }
  const raw = (hi - lo) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) || 10 * mag;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const t = []; for (let x = a; x <= b + step / 1e6; x += step) t.push(+x.toFixed(6));
  return t;
}

// ---- chart drawing ----
const H_PLOT = 118, PAD = { l: 44, r: 10, t: 10, b: 22 };

function frame(w, n) {
  const pw = w - PAD.l - PAD.r, slot = pw / n;
  return { w, h: H_PLOT + PAD.t + PAD.b, pw, slot, x: (i) => PAD.l + (i + 0.5) * slot, bw: Math.max(1, Math.min(24, slot - 2)) };
}
// Column with a 4px rounded data end and a square base. dir = 1 grows up from y0, -1 grows down.
function colPath(cx, bw, yBase, yEnd) {
  const x0 = cx - bw / 2, x1 = cx + bw / 2, up = yEnd < yBase, hgt = Math.abs(yBase - yEnd);
  const r = Math.min(4, bw / 2, hgt);
  if (hgt < 0.5) return '';
  return up
    ? `M${x0},${yBase}V${yEnd + r}Q${x0},${yEnd} ${x0 + r},${yEnd}H${x1 - r}Q${x1},${yEnd} ${x1},${yEnd + r}V${yBase}Z`
    : `M${x0},${yBase}V${yEnd - r}Q${x0},${yEnd} ${x0 + r},${yEnd}H${x1 - r}Q${x1},${yEnd} ${x1},${yEnd - r}V${yBase}Z`;
}
// Floating bar, rounded both ends (sleep timing).
function pillPath(cx, bw, y0, y1) {
  const x0 = cx - bw / 2, r = Math.min(4, bw / 2, (y1 - y0) / 2);
  return `M${x0},${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bw - r}Q${x0 + bw},${y0} ${x0 + bw},${y0 + r}V${y1 - r}Q${x0 + bw},${y1} ${x0 + bw - r},${y1}H${x0 + r}Q${x0},${y1} ${x0},${y1 - r}Z`;
}

function axes(svg, f, ticks, y, fmtTick, days) {
  const g = el('g', { class: 'axis' });
  for (const t of ticks) {
    g.append(el('line', { x1: PAD.l, x2: f.w - PAD.r, y1: y(t), y2: y(t), stroke: C.grid, 'stroke-width': 1 }));
    g.append(el('text', { x: PAD.l - 6, y: y(t) + 3.5, 'text-anchor': 'end', text: fmtTick(t) }));
  }
  const n = days.length, picks = n <= 14 ? [0, Math.floor(n / 2), n - 1] : [0, Math.round(n / 3), Math.round((2 * n) / 3), n - 1];
  for (const i of [...new Set(picks)]) {
    const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
    const xx = i === 0 ? PAD.l : i === n - 1 ? f.w - PAD.r : f.x(i);
    g.append(el('text', { x: xx, y: f.h - 6, 'text-anchor': anchor, text: i === n - 1 ? 'Today' : fmtDate(days[i].date) }));
  }
  svg.append(g);
}

// Line through daily values, broken where a day is missing.
function linePath(pts) {
  let d = '', pen = false;
  for (const p of pts) { if (!p) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`; pen = true; }
  return d;
}

function drawPanel(p, days, all, w) {
  const n = days.length, f = frame(w, n);
  const svg = el('svg', { viewBox: `0 0 ${f.w} ${f.h}`, width: f.w, height: f.h, class: 'hchart', role: 'img' });
  const vals = days.map(p.get);
  const present = vals.filter((v) => v != null);
  const info = { f, rows: [] };

  if (p.kind === 'strain') {
    const y = (v) => PAD.t + H_PLOT * (1 - v / 21), g = el('g');
    axes(svg, f, [0, 7, 14, 21], y, (t) => String(t), days);
    days.forEach((d, i) => {
      const r = d.strain; if (!r) return;
      if (r.lo != null) { const wide = Math.min(f.slot - 1, f.bw + 4); g.append(el('rect', { x: f.x(i) - wide / 2, y: y(r.hi), width: wide, height: Math.max(2, y(r.rest ? 0 : r.lo) - y(r.hi)), fill: 'rgba(255,255,255,.13)' })); info.targets = true; }
      if (r.s > 0) g.append(el('path', { d: colPath(f.x(i), f.bw, y(0), y(r.s)), fill: r.state === 'hit' ? C.load : r.state === 'over' ? STATUS.amber[0] : C.mute, 'data-i': i, class: 'mark', ...(r.state ? {} : { opacity: 0.55 }) }));
      if (r.state === 'over') info.over = true;
    });
    svg.append(g);
  } else if (p.kind === 'status' || p.kind === 'load') {
    const max = p.domain ? p.domain[1] : Math.max(50, ...present) * 1.08;
    const ticks = p.domain ? [0, 50, 100] : niceTicks(0, max, 3);
    const top = ticks[ticks.length - 1];
    const y = (v) => PAD.t + H_PLOT * (1 - v / top);
    axes(svg, f, ticks, y, (t) => String(t), days);
    const g = el('g');
    days.forEach((d, i) => {
      const v = vals[i]; if (v == null || v <= 0) return;
      const fill = p.kind === 'status' ? (STATUS[d.status]?.[0] || C.mute) : C.load;
      g.append(el('path', { d: colPath(f.x(i), f.bw, y(0), y(v)), fill, 'data-i': i, class: 'mark' }));
    });
    svg.append(g);
  } else if (p.kind === 'trend') {
    const band = normal(all, p.get);
    const lo = Math.min(...present, band ? band.lo : Infinity), hi = Math.max(...present, band ? band.hi : -Infinity);
    const padv = Math.max((hi - lo) * 0.15, p.id === 'spo2' ? 0.5 : 1);
    const ticks = niceTicks(lo - padv, hi + padv, 3);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const y = (v) => PAD.t + H_PLOT * (1 - (v - y0) / (y1 - y0));
    axes(svg, f, ticks, y, (t) => String(+t.toFixed(1)), days);
    if (band) svg.append(el('rect', { x: PAD.l, width: f.pw, y: y(band.hi), height: Math.max(1, y(band.lo) - y(band.hi)), fill: C.band }));
    const avg = rolling(days, p.get);
    if (!p.sparse) {
      svg.append(el('path', { d: linePath(vals.map((v, i) => (v == null ? null : [f.x(i), y(v)]))), fill: 'none', stroke: C.line, 'stroke-opacity': 0.45, 'stroke-width': 1.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      svg.append(el('path', { d: linePath(avg.map((v, i) => (v == null ? null : [f.x(i), y(v)]))), fill: 'none', stroke: C.line, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      if (n <= 30) vals.forEach((v, i) => { if (v != null) svg.append(el('circle', { cx: f.x(i), cy: y(v), r: 2.5, fill: C.line, 'fill-opacity': 0.7 })); });
    } else {
      // Sparse measurements (VO2 max): join the readings that exist.
      const pts = vals.map((v, i) => (v == null ? null : [f.x(i), y(v)])).filter(Boolean);
      svg.append(el('path', { d: linePath(pts), fill: 'none', stroke: C.line, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      pts.forEach(([cx, cy]) => svg.append(el('circle', { cx, cy, r: 4, fill: C.line, stroke: C.surface, 'stroke-width': 2 })));
    }
    // End dot on the latest value.
    for (let i = n - 1; i >= 0; i--) if (vals[i] != null) { svg.append(el('circle', { cx: f.x(i), cy: y(vals[i]), r: 4, fill: C.line, stroke: C.surface, 'stroke-width': 2 })); break; }
    info.avg = avg; info.band = band; info.y = y;
  } else if (p.kind === 'sleep') {
    const staged = days.some((d) => d.deep != null);
    const max = Math.max(9, ...days.map((d) => (d.sleep || 0) + (d.awake || 0)));
    const ticks = niceTicks(0, max, 3), top = ticks[ticks.length - 1];
    const y = (v) => PAD.t + H_PLOT * (1 - v / top);
    axes(svg, f, ticks, y, (t) => `${t}h`, days);
    const g = el('g');
    days.forEach((d, i) => {
      if (d.sleep == null) return;
      const grp = el('g', { class: 'mark', 'data-i': i });
      if (staged && d.deep != null) {
        let acc = 0;
        const segs = STAGES.map(([k, , col]) => [d[k] || 0, col]).filter(([h]) => h > 0);
        segs.forEach(([h, col], si) => {
          const last = si === segs.length - 1;
          const yb = y(acc) - (si ? 1 : 0), yt = y(acc + h) + (last ? 0 : 1); // 2px surface gap between segments
          acc += h;
          if (yb - yt < 0.5) return;
          grp.append(last ? el('path', { d: colPath(f.x(i), f.bw, yb, yt), fill: col })
            : el('rect', { x: f.x(i) - f.bw / 2, width: f.bw, y: yt, height: yb - yt, fill: col }));
        });
      } else grp.append(el('path', { d: colPath(f.x(i), f.bw, y(0), y(d.sleep)), fill: C.line }));
      g.append(grp);
    });
    svg.append(g);
    svg.append(el('line', { x1: PAD.l, x2: f.w - PAD.r, y1: y(p.goal), y2: y(p.goal), stroke: C.mute, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
    svg.append(el('text', { x: f.w - PAD.r, y: y(p.goal) - 4, 'text-anchor': 'end', class: 'ref', text: `Goal ${p.goal} h` }));
    info.staged = staged;
  } else if (p.kind === 'timing') {
    const ds = days.filter((d) => d.bed != null && d.wake != null);
    const lo = Math.floor(Math.min(...ds.map((d) => d.bed)) / 60) * 60 - 30, hi = Math.ceil(Math.max(...ds.map((d) => d.wake)) / 60) * 60 + 30;
    const span = hi - lo, step = span > 900 ? 240 : 120;
    const ticks = []; for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
    const y = (m) => PAD.t + H_PLOT * ((m - lo) / span); // earlier at the top
    axes(svg, f, ticks, y, hourLabel, days);
    const g = el('g');
    days.forEach((d, i) => { if (d.bed != null && d.wake != null) g.append(el('path', { d: pillPath(f.x(i), f.bw, y(d.bed), y(d.wake)), fill: C.line, class: 'mark', 'data-i': i })); });
    svg.append(g);
  } else if (p.kind === 'diverge') {
    const m = Math.max(1, ...present.map(Math.abs)) * 1.1;
    const ticks = niceTicks(-m, m, 3);
    const t0 = ticks[0], t1 = ticks[ticks.length - 1];
    const y = (v) => PAD.t + H_PLOT * (1 - (v - t0) / (t1 - t0));
    axes(svg, f, ticks, y, (t) => (t > 0 ? `+${t}` : String(t)), days);
    svg.append(el('line', { x1: PAD.l, x2: f.w - PAD.r, y1: y(0), y2: y(0), stroke: C.mute, 'stroke-width': 1 }));
    const g = el('g');
    vals.forEach((v, i) => { if (v != null) g.append(el('path', { d: colPath(f.x(i), f.bw, y(0), y(v)), fill: v >= 0 ? C.red : C.blue, class: 'mark', 'data-i': i })); });
    svg.append(g);
  }

  // Crosshair + hit layer (the whole plot is the target; it snaps to the nearest day).
  const cross = el('line', { y1: PAD.t, y2: PAD.t + H_PLOT, stroke: C.text, 'stroke-opacity': 0.5, 'stroke-width': 1, visibility: 'hidden', class: 'cross' });
  svg.append(cross);
  const hit = el('rect', { x: PAD.l, y: 0, width: f.pw, height: PAD.t + H_PLOT, fill: 'transparent', class: 'hit' });
  svg.append(hit);
  info.cross = cross; info.hit = hit; info.svg = svg;
  return info;
}

// ---- tooltip & header text per panel ----
function tipRows(p, d, i, info) {
  const v = p.get(d);
  if (p.kind === 'status') return v == null ? [] : [[String(v), STATUS[d.status]?.[1] || '', STATUS[d.status]?.[0]]];
  if (p.kind === 'trend') {
    const rows = [];
    if (v != null) rows.push([`${fix(v, p.dec)} ${p.unit}`, p.short || p.title, C.line]);
    if (info.avg?.[i] != null && !p.sparse) rows.push([`${fix(info.avg[i], p.dec)} ${p.unit}`, '7-day average', C.line]);
    return rows;
  }
  if (p.kind === 'sleep') {
    if (d.sleep == null) return [];
    const rows = [[hm(d.sleep), 'Asleep', null]];
    if (d.nap >= 0.3) rows.push([hm(d.nap), 'Nap / second sleep', null]);
    if (d.deep != null) STAGES.forEach(([k, lab, col]) => d[k] != null && rows.push([hm(d[k]), lab, col]));
    return rows;
  }
  if (p.kind === 'timing') return d.bed == null ? [] : [[clockOf(d.bed), 'Fell asleep', C.line], [clockOf(d.wake), 'Woke up', C.line]];
  if (p.kind === 'diverge') return v == null ? [] : [[`${v > 0 ? '+' : ''}${v.toFixed(1)} °F`, 'vs your normal', v >= 0 ? C.red : C.blue]];
  if (p.kind === 'strain') { const r = d.strain || {}; return [[fix(r.s || 0, 1), r.state === 'hit' ? 'On target' : r.state === 'over' ? 'Well past target' : r.state === 'under' ? 'Under target' : 'Strain', r.state === 'hit' ? C.load : r.state === 'over' ? STATUS.amber[0] : C.mute], ...(r.lo != null ? [[r.rest ? `up to ${fix(r.hi, 1)}` : `${fix(r.lo, 1)} to ${fix(r.hi, 1)}`, r.rest ? 'Rest day' : 'Target', null]] : [])]; }
  if (p.kind === 'load') return v == null ? [[`0 TSS`, 'Rest day', null]] : [[`${v} TSS`, 'Training load', C.load]];
  return [];
}

function headline(p, days, all) {
  const last = [...days].reverse().find((d) => p.get(d) != null);
  if (p.kind === 'load') {
    const wk = days.slice(-7).reduce((a, d) => a + (d.load || 0), 0);
    const prev = days.slice(-35, -7);
    const avgWk = prev.length >= 14 ? (prev.reduce((a, d) => a + (d.load || 0), 0) / prev.length) * 7 : null;
    return { value: String(wk), unit: `${document.body.classList.contains('own') ? 'load' : 'TSS'} · last 7 days`, sub: avgWk != null ? `Your 4-week weekly average is ${Math.round(avgWk)}` : '' };
  }
  if (p.kind === 'strain') {
    const avg = (l) => (l.length ? l.reduce((a, d) => a + (d.strain?.s || 0), 0) / l.length : 0), done = all.slice(0, -1), wk = avg(done.slice(-7)), before = done.slice(-35, -7), was = avg(before), k = days.map((d) => d.strain?.state).filter(Boolean), hit = k.filter((x) => x !== 'under').length;
    return { value: fix(wk, 1), unit: 'a day, last 7 days', sub: [k.length ? `Target reached ${hit} of ${k.length} ${k.length === 1 ? 'day' : 'days'}` : '', was > 0 ? `The four weeks before: ${fix(was, 1)} a day` : ''].filter(Boolean).join('. ') };
  }
  if (!last) return { value: '–', unit: '', sub: '' };
  const daytime = p.id === 'rhr' || p.id === 'vo2';
  const when = last.date === localKey() ? (daytime ? 'Today' : 'Last night') : fmtDate(last.date, { weekday: 'short', month: 'short', day: 'numeric' });
  if (p.kind === 'timing') {
    const ds = days.filter((d) => d.bed != null).slice(-14);
    const sdBed = Math.round(sd(ds.map((d) => d.bed)));
    return { value: `${clockOf(last.bed)} → ${clockOf(last.wake)}`, unit: '', sub: ds.length >= 5 ? `14-day average ${clockOf(mean(ds.map((d) => d.bed)))} → ${clockOf(mean(ds.map((d) => d.wake)))} · bedtime varies ±${sdBed} min` : when };
  }
  if (p.kind === 'status') return { value: String(last.score), unit: STATUS[last.status]?.[1] || '', sub: when, dot: STATUS[last.status]?.[0] };
  if (p.kind === 'diverge') { const v = p.get(last); return { value: `${v > 0 ? '+' : ''}${v.toFixed(1)}`, unit: '°F vs normal', sub: when }; }
  if (p.kind === 'sleep') {
    const wk = days.slice(-7).map((d) => d.sleep).filter((x) => x != null);
    const st = last.deep != null ? ` · deep ${hm(last.deep)} · REM ${hm(last.rem)}` : '';
    return { value: hm(last.sleep), unit: '', sub: `${when}${st}${wk.length >= 4 ? ` · 7-day average ${hm(mean(wk))}` : ''}` };
  }
  const v = p.get(last), band = normal(all, p.get);
  let sub = when;
  if (band) {
    const diff = v - band.mean;
    const pct = Math.round((v / band.mean - 1) * 100);
    const inRange = v >= band.lo && v <= band.hi;
    const word = inRange ? 'within your normal range' : (diff > 0) === (p.better > 0) ? 'better than normal' : p.better ? 'worse than normal' : (diff > 0 ? 'above normal' : 'below normal');
    const delta = p.id === 'hrv' ? `${pct >= 0 ? '+' : ''}${pct}%` : `${diff >= 0 ? '+' : ''}${diff.toFixed(p.dec || (Math.abs(diff) < 1 ? 1 : 0))}`;
    sub = `${when} · ${delta} vs your ${fix(band.mean, p.dec)} — ${word}`;
  }
  return { value: fix(v, p.dec), unit: p.unit, sub };
}

function legendFor(p, info) {
  const item = (key, label) => el('span', { class: 'lg' }, [key, label]);
  const sw = (col, shape) => el('i', { class: `k ${shape}`, style: `--c:${col}` });
  if (p.kind === 'trend' && !p.sparse) return [item(sw(C.line, 'line faint'), 'Daily'), item(sw(C.line, 'line'), '7-day average'), info.band ? item(sw('rgba(255,255,255,.18)', 'box'), 'Your normal range') : null];
  if (p.kind === 'sleep' && info.staged) return STAGES.map(([, lab, col]) => item(sw(col, 'box'), lab));
  if (p.kind === 'status') return Object.values(STATUS).map(([col, lab]) => item(sw(col, 'box'), lab));
  if (p.kind === 'strain') return info.targets ? [item(sw(C.load, 'box'), 'On target'), item(sw(C.mute, 'box'), 'Under, or no target kept'), info.over ? item(sw(STATUS.amber[0], 'box'), 'Well past') : null, item(sw('rgba(255,255,255,.18)', 'box'), 'Target')] : [];
  if (p.kind === 'diverge') return [item(sw(C.red, 'box'), 'Warmer'), item(sw(C.blue, 'box'), 'Cooler')];
  return [];
}

// ---- public: render the whole tab ----
export function renderHealth(root, { data, activities, range = 30, error, relay, native, onSync, onRange, onSetup, showTable, stress, strain, own }) {
  root.textContent = '';
  const top = el('div', { class: 'hh-top' }, [
    el('div', { class: 'seg small hh-range' }, [14, 30, 90].map((n) => el('button', { 'data-d': n, class: n === range ? 'on' : null, text: n === 14 ? '2 weeks' : n === 30 ? '30 days' : '90 days' }))),
  ]);
  top.querySelector('.hh-range').onclick = (e) => { const b = e.target.closest('[data-d]'); if (b) onRange(+b.dataset.d); };

  if (!relay) {
    root.append(el('div', { class: 'card' }, [el('h3', { text: 'Apple Health' }), el('p', { class: 'help-p', text: own ? 'Connect Tonal first. Your sleep and heart rate use the same private link.' : 'Connect your relay in Settings first (Tonal connection). Apple Health data travels through the same private relay.' }),
      el('div', { class: 'btnrow' }, [el('button', { class: 'btn primary', 'data-act': 'setup', text: own ? 'Connect Tonal' : 'Open Settings' })])]));
    root.querySelector('[data-act=setup]').onclick = onSetup;
    return;
  }
  const all = buildDays(data, activities, 120, strain);
  const days = all.slice(-range);
  const hasHealth = (data?.days || []).length > 0;

  // Readiness summary
  const r = data?.readiness;
  const head = el('div', { class: 'card ready hh-ready' });
  if ((r?.none || r?.manual) && own?.late) {      // (nothing from last night: what to do about it, and the last score there was)
    head.append(el('div', { class: 'r-reasons' }, [el('b', { text: `${own.late.what}.` }), el('div', { text: `${own.late.how}.` })]));
  } else if (r) {
    const color = { green: 'var(--good)', amber: 'var(--warn)', red: 'var(--bad)', building: 'var(--z2)' }[r.status] || 'var(--mute)';
    head.append(
      el('div', { class: 'ring', style: `--c:${color};--p:${r.manual ? 0 : r.score ?? 0}` }, [el('span', { text: r.manual ? '–' : r.score ?? (r.none ? '–' : '…') })]),
      el('div', {}, [el('div', { class: 'r-title', text: `Readiness · ${r.date === localKey() ? 'today' : fmtDate(r.date)}${r.stale ? ' · not updated today' : ''}` }), el('div', { class: 'r-label', text: r.label }), ...(r.note ? [el('div', { class: 'r-from', text: r.note })] : [])]),
      el('div', { class: 'r-reasons' }, (r.reasons || []).map((x) => el('div', { text: x }))));
  } else {
    head.append(el('div', { class: 'r-reasons' }, [el('b', { text: 'No Apple Health data yet.' }), el('div', { text: native ? 'Tap Sync Apple Health. The first time, iPhone asks what Forge may read — tap Turn On All, then Allow. Forge pulls in the last 60 days.' : 'Set up the Forge Health Shortcut once (Settings → Apple Health). After that, one tap here pulls in the last 60 days.' })]));
  }
  const acts = el('div', { class: 'btnrow hh-acts' }, [
    el('button', { class: 'btn primary', 'data-act': 'sync', text: 'Sync Apple Health' }),
    el('button', { class: 'btn ghost', 'data-act': hasHealth ? 'table' : 'setup', text: hasHealth ? (showTable ? 'Show charts' : 'Show as table') : 'How to set up', hidden: own && (hasHealth || native) ? true : null }),
  ]);
  head.append(acts);
  if (error) head.append(el('div', { class: 'r-note', text: `Showing saved data — ${error}` }));
  else if (data?.lastIngest?.at) head.append(el('div', { class: 'r-note', text: `Last sync ${new Date(data.lastIngest.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` }));
  root.append(head);
  acts.onclick = (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'sync') onSync(); else if (a === 'setup') onSetup(); else if (a === 'table') showTableToggle();
  };
  function showTableToggle() { renderHealth(root, { data, activities, range, error, relay, native, onSync, onRange, onSetup, showTable: !showTable, stress, strain, own }); }

  if (r?.ill) root.append(el('div', { class: 'banner warn', text: 'Several warning signs at once (see above). Treat today as a rest day and check again tomorrow.' }));
  if (stress && (!own || own.all)) root.append(stressCard(stress, showTable));
  root.append(top);

  if (showTable) { root.append(table(days)); return; }

  const missing = [];
  const charts = [];
  for (const p of PANELS) {
    if (own && (OWN_NOT.has(p.id) || (!own.all && !OWN_FIRST.has(p.id)))) continue;
    const has = days.some((d) => p.get(d) != null);
    if (!has) { if (p.id !== 'load' && p.id !== 'score') missing.push(p.short || p.title); continue; }
    if (!hasHealth && p.id !== 'load') continue;
    const h = headline(p, days, all);
    const card = el('div', { class: 'card hh-card', 'data-p': p.id });
    card.append(
      el('div', { class: 'hh-h' }, [el('h3', { text: p.title }), el('button', { class: 'hh-info', 'aria-label': `About ${p.title}`, text: 'ⓘ' })]),
      el('div', { class: 'hh-val' }, [h.dot ? el('i', { class: 'dot', style: `background:${h.dot}` }) : null, el('b', { text: h.value }), h.unit ? el('span', { text: ` ${h.unit}` }) : null]),
      h.sub ? el('div', { class: 'hh-sub', text: h.sub }) : null,
      el('div', { class: 'hh-about', hidden: true, text: p.about }),
      el('div', { class: 'hh-plot' }),
    );
    card.querySelector('.hh-info').onclick = () => { const a = card.querySelector('.hh-about'); a.hidden = !a.hidden; };
    root.append(card);
    charts.push({ p, card });
  }
  if (hasHealth && own) { const b = el('button', { class: 'btn ghost', text: own.all ? 'Fewer charts' : 'More charts' }); b.onclick = own.onAll; root.append(el('div', { class: 'btnrow' }, [b])); }
  if (hasHealth && missing.length && !own) root.append(el('p', { class: 'fine', text: `Not coming in yet: ${missing.join(', ')}. ${native ? 'Check iPhone Settings → Health → Data Access & Devices → Forge has them turned on' : 'Check those fields in the Forge Health Shortcut'} (blood oxygen and wrist temperature need a recent Apple Watch).` }));
  if (!hasHealth) return;
  root.append(el('p', { class: 'fine', text: own ? 'The shaded band is your normal range. Tap a chart to read a day.' : 'Shaded band = your normal range (average ± 1 standard deviation over the previous 30 days). Tap or drag on any chart to read a day.' }));

  // Draw once the cards are in the page so we know the width.
  const infos = charts.map(({ p, card }) => {
    const plot = card.querySelector('.hh-plot');
    const info = drawPanel(p, days, all, Math.max(260, plot.clientWidth || 320));
    plot.append(info.svg);
    const lg = legendFor(p, info).filter(Boolean);
    if (lg.length) card.append(el('div', { class: 'hh-legend' }, lg));
    const tip = el('div', { class: 'hh-tip', hidden: true });
    plot.append(tip);
    return { p, card, info, tip, plot };
  });
  const show = (i, src) => {
    for (const c of infos) {
      const x = c.info.f.x(i);
      c.info.cross.setAttribute('x1', x); c.info.cross.setAttribute('x2', x); c.info.cross.setAttribute('visibility', 'visible');
      c.info.svg.querySelectorAll('.mark').forEach((m) => m.classList.toggle('hov', +m.dataset.i === i));
      if (c !== src) { c.tip.hidden = true; continue; }
      const rows = tipRows(c.p, days[i], i, c.info);
      c.tip.textContent = '';
      c.tip.append(el('div', { class: 'd', text: fmtDate(days[i].date, { weekday: 'short', month: 'short', day: 'numeric' }) }));
      if (!rows.length) c.tip.append(el('div', { class: 'r', text: 'No data' }));
      for (const [v, lab, col] of rows) c.tip.append(el('div', { class: 'r' }, [col ? el('i', { style: `background:${col}` }) : null, el('b', { text: v }), el('span', { text: lab })]));
      c.tip.hidden = false;
      const pw = c.plot.clientWidth, tw = c.tip.offsetWidth;
      c.tip.style.left = `${Math.max(0, Math.min(pw - tw, x - tw / 2))}px`;
    }
  };
  const hide = () => infos.forEach((c) => { c.info.cross.setAttribute('visibility', 'hidden'); c.tip.hidden = true; c.info.svg.querySelectorAll('.hov').forEach((m) => m.classList.remove('hov')); });
  for (const c of infos) {
    const at = (e) => {
      const box = c.info.svg.getBoundingClientRect();
      const sx = ((e.clientX - box.left) / box.width) * c.info.f.w;
      return Math.max(0, Math.min(days.length - 1, Math.floor((sx - PAD.l) / c.info.f.slot)));
    };
    c.info.hit.addEventListener('pointerdown', (e) => show(at(e), c));
    c.info.hit.addEventListener('pointermove', (e) => show(at(e), c));
    c.info.hit.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    // Keyboard: focus the chart, arrows move the day.
    c.info.svg.setAttribute('tabindex', '0');
    let k = days.length - 1;
    c.info.svg.addEventListener('focus', () => show(k, c));
    c.info.svg.addEventListener('blur', hide);
    c.info.svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') k = Math.max(0, k - 1); else if (e.key === 'ArrowRight') k = Math.min(days.length - 1, k + 1); else return;
      e.preventDefault(); show(k, c);
    });
    c.info.svg.setAttribute('aria-label', `${c.p.title} chart, last ${days.length} days. Use the arrow keys to read each day, or Show as table.`);
  }
  // Tapping outside any chart clears the crosshair.
  root.addEventListener('pointerdown', (e) => { if (!e.target.closest('.hit')) hide(); });
}

function table(days) {
  const cols = [
    ['Date', (d) => fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })],
    ['Ready', (d) => d.score ?? '–'], ['HRV', (d) => fix(d.hrv)], ['Rest HR', (d) => fix(d.rhr)],
    ['Sleep', (d) => hm(d.sleep)], ['Deep', (d) => hm(d.deep)], ['REM', (d) => hm(d.rem)], ['Awake', (d) => hm(d.awake)],
    ['Asleep', (d) => (d.bed != null ? clockOf(d.bed) : '–')], ['Woke', (d) => (d.wake != null ? clockOf(d.wake) : '–')],
    ['Breath', (d) => fix(d.resp, 1)], ['SpO₂', (d) => fix(d.spo2, 1)], ['Temp °F', (d) => (d.tempDev != null ? `${d.tempDev > 0 ? '+' : ''}${(d.tempDev * 1.8).toFixed(1)}` : '–')],
    ['VO₂', (d) => fix(d.vo2, 1)], ['Load', (d) => d.load ?? '–'], ['Strain', (d) => (d.strain?.s ? fix(d.strain.s, 1) : '–')], ['Target', (d) => (d.strain?.lo != null ? `${fix(d.strain.rest ? 0 : d.strain.lo, 0)}–${fix(d.strain.hi, 0)}` : '–')],
  ];
  const t = el('table', { class: 'hh-table' }, [
    el('thead', {}, [el('tr', {}, cols.map(([h]) => el('th', { text: h })))]),
    el('tbody', {}, [...days].reverse().map((d) => el('tr', {}, cols.map(([, f]) => el('td', { text: String(f(d)) }))))),
  ]);
  return el('div', { class: 'card hh-tablewrap' }, [t]);
}

// ---- stress today (js/stress.js does the maths; main.js passes { x: dayExtras(), native, connected, at, err }) ----
const ST_KINDS = [['rest', 'Rest'], ['low', 'Low'], ['med', 'Medium'], ['high', 'High'], ['active', 'Active']];
const ST_NAME = Object.fromEntries(ST_KINDS);
const fmtM = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m` : `${Math.round(m)}m`);
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ST = { levelOfLocal: (v) => STM.levelOf(v) || 'rest', textLocal: (st) => STM.stressText(st) };
function stressCard({ x, native, connected, at, err }, showTable) {
  const card = el('div', { class: 'card hh-card st-card', 'data-p': 'stress' });
  card.append(el('div', { class: 'hh-h' }, [el('h3', { text: 'Stress today' }), el('button', { class: 'hh-info', 'aria-label': 'About stress', text: 'ⓘ' })]));
  const about = el('div', { class: 'hh-about', hidden: true, text: 'How hard your heart is working while you’re not moving: heart rate above your resting rate and HRV below your own daytime normal (from your Apple Watch), 0–100. Rest ≤ 25, low ≤ 50, medium ≤ 75, high above. Workouts, the 30 minutes after them and brisk walking show as “active” and don’t count. Medium and high stress add a little to your strain, because they cost the body something too.' });
  card.querySelector('.hh-info').onclick = () => { about.hidden = !about.hidden; };
  card.append(about);
  if (!native) { card.append(el('p', { class: 'fine', text: 'The stress meter needs the Forge iPhone app — it reads your heart rate and HRV from Apple Health through the day.' })); return card; }
  if (!connected) { card.append(el('p', { class: 'fine', text: 'Tap Sync Apple Health above first. Then Forge reads your heart rate and active calories through the day.' })); return card; }
  const st = x?.stress;
  if (!st || st.avg == null) {
    card.append(el('p', { class: 'fine', text: err ? `Couldn’t read today from Apple Health: ${err}` : 'No heart-rate readings for today yet. Wear your Apple Watch; Forge updates every minute while it’s open. If this stays empty, check iPhone Settings → Health → Data Access & Devices → Forge has Heart Rate and Active Energy turned on.' }));
    return card;
  }
  const cur = st.cur, big = cur?.s ?? st.avg, kind = cur?.s != null ? cur.kind : ST.levelOfLocal(st.avg);
  card.append(
    el('div', { class: 'hh-val' }, [el('i', { class: `dot st-bg-${kind}` }), el('b', { text: String(big) }), el('span', { text: cur?.s != null ? ` ${ST_NAME[cur.kind]} · now` : cur?.kind === 'active' ? ' moving now — not counted' : ` ${ST_NAME[kind]} · today’s average` })]),
    el('div', { class: 'hh-sub', text: `Today’s average ${st.avg} (${ST_NAME[ST.levelOfLocal(st.avg)].toLowerCase()})${at ? ` · updated ${clock(at)}` : ''}` }),
  );
  // Time in each level: one stacked bar + labels.
  const tot = ST_KINDS.reduce((a, [k]) => a + (st.mins[k] || 0), 0) || 1;
  card.append(el('div', { class: 'st-split', role: 'img', 'aria-label': ST_KINDS.map(([k, n]) => `${n} ${fmtM(st.mins[k] || 0)}`).join(', ') },
    ST_KINDS.filter(([k]) => st.mins[k] >= 1).map(([k]) => el('i', { class: `st-bg-${k}`, style: `flex:${st.mins[k] / tot}` }))));
  card.append(el('div', { class: 'st-legend' }, ST_KINDS.map(([k, n]) => el('span', {}, [el('i', { class: `st-bg-${k}` }), el('b', { text: n }), el('span', { text: ` ${fmtM(st.mins[k] || 0)}` })]))));
  if (showTable) {
    const t = el('table', { class: 'hh-table' }, [el('tr', {}, ['Time', 'Stress', 'Level', 'Heart rate', 'Active kcal'].map((h) => el('th', { text: h })))]);
    for (const b of st.buckets.filter((b) => b.kind !== 'none')) t.append(el('tr', {}, [clock(b.t), b.s ?? '–', ST_NAME[b.kind], b.hr ? Math.round(b.hr) : '–', b.kcal ? Math.round(b.kcal) : '–'].map((v) => el('td', { text: String(v) }))));
    card.append(el('div', { class: 'hh-tablewrap' }, [t]));
  } else card.append(dayBars(st));
  card.append(el('p', { class: 'fine st-say', text: ST.textLocal(st) }));
  const wk = (x.week || []).filter((d) => d.avg != null);
  if (wk.length > 1) card.append(el('div', { class: 'st-week' }, wk.map((d) => el('span', { title: `${d.date}: average ${d.avg}${d.high ? `, ${d.high} min high` : ''}` }, [
    el('i', { class: `st-bg-${ST.levelOfLocal(d.avg)}`, style: `height:${Math.max(4, d.avg * 0.32)}px` }), el('b', { text: String(d.avg) }),
    el('span', { text: new Date(d.date + 'T12:00:00').toLocaleDateString([], { weekday: 'narrow' }) })]))));
  return card;
}
// The day as 96 quarter-hour bars from midnight: height = stress, colour = level; active time as short grey bars.
function dayBars(st) {
  const W = 320, Hh = 84, base = Hh - 16, n = Math.max(96, st.buckets.length), bw = W / n;   // 100 on a 25-hour day
  const svg = el('svg', { class: 'st-bars', viewBox: `0 0 ${W} ${Hh}`, role: 'img', 'aria-label': `Stress through the day, average ${st.avg}. Tap a bar to read it, or Show as table.` });
  for (const v of [25, 50, 75]) svg.append(el('line', { x1: 0, x2: W, y1: base - (v / 100) * (base - 4), y2: base - (v / 100) * (base - 4), class: 'st-grid' }));
  st.buckets.forEach((b, i) => {
    if (b.kind === 'none') return;
    const h = b.kind === 'active' ? 10 : Math.max(2, (b.s / 100) * (base - 4));
    svg.append(el('rect', { x: (i * bw + 0.3).toFixed(2), y: (base - h).toFixed(1), width: (bw - 0.6).toFixed(2), height: h.toFixed(1), rx: 1, class: `st-fill-${b.kind}`, 'data-i': i }));
  });
  for (const [h, lab] of [[0, '12a'], [6, '6a'], [12, '12p'], [18, '6p']]) svg.append(el('text', { x: h * 4 * bw + 1, y: Hh - 3, class: 'st-x', text: lab }));
  const wrap = el('div', { class: 'hh-plot st-plot' }, [svg]);
  const tip = el('div', { class: 'hh-tip', hidden: true });
  wrap.append(tip);
  const show = (e) => {
    const box = svg.getBoundingClientRect(), i = Math.max(0, Math.min(st.buckets.length - 1, Math.floor(((e.clientX - box.left) / box.width) * n)));
    const b = st.buckets[i]; if (!b) return;
    tip.textContent = '';
    tip.append(el('div', { class: 'd', text: `${clock(b.t)}–${clock(b.t + 15 * 60e3)}` }),
      el('div', { class: 'r' }, [el('b', { text: b.kind === 'none' ? 'No reading' : b.kind === 'active' ? 'Active' : `Stress ${b.s}` }), el('span', { text: b.kind === 'none' || b.kind === 'active' ? '' : ST_NAME[b.kind] })]),
      ...(b.hr ? [el('div', { class: 'r' }, [el('span', { text: `Heart rate ${Math.round(b.hr)}${b.hrv ? ` · HRV ${Math.round(b.hrv)} ms` : ''}${b.kcal >= 1 ? ` · ${Math.round(b.kcal)} kcal` : ''}` })])] : []));
    tip.hidden = false;
    const pw = wrap.clientWidth, tw = tip.offsetWidth, xx = ((i + 0.5) / n) * pw;
    tip.style.left = `${Math.max(0, Math.min(pw - tw, xx - tw / 2))}px`;
  };
  svg.addEventListener('pointerdown', show); svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') tip.hidden = true; });
  return wrap;
}
