// Progress tab (Calendar → Progress): charts for training load, strength and cardio, plus personal records.
// Charts are small hand-made SVGs: 2 px lines, thin bars with a 2 px gap, a legend for 2+ series, tap/drag to read a
// value, and "Show as table" for every chart. Colours: the validated dark categorical slots (blue, orange, aqua).
import * as G from './progress.js';

const C = { one: '#cbeff8', blue: '#338ced', orange: '#e76624', aqua: '#00a888' };   // one = a chart with a single series
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dShort = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
const NS = 'http://www.w3.org/2000/svg';
const mk = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
function ticks(lo, hi, n = 3) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = []; for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6)); return out;
}

// spec: { xs: [labels or ms], xFmt, series: [{ name, color, ys, kind: 'line'|'bar', stack?, dots? }], yFmt, zero, h, ref? }
// Renders into host (replaces its content) and wires the read-out.
export function chart(host, spec) {
  const { xs, series, xFmt = String, yFmt = (v) => Math.round(v), h = 150, zero = false, ref = null, minY = null, maxY = null } = spec;
  host.innerHTML = '';
  host.classList.add('pc');
  const W = Math.max(260, host.clientWidth || 320), H = h, pad = { l: 34, r: 8, t: 8, b: 20 };
  const bars = series.filter((s) => s.kind === 'bar');
  const stackTop = xs.map((_, i) => bars.reduce((a, s) => a + (s.ys[i] || 0), 0));
  const vals = [...series.filter((s) => s.kind !== 'bar').flatMap((s) => s.ys), ...(bars.length ? stackTop : [])].filter((v) => v != null && Number.isFinite(v));
  if (!vals.some((v) => v !== 0)) { host.innerHTML = `<div class="pc-empty">${esc(spec.empty || 'No data yet.')}</div>`; return; }
  let lo = Math.min(...vals, ...(zero || bars.length ? [0] : []), ...(ref != null ? [ref] : [])), hi = Math.max(...vals, ...(ref != null ? [ref] : []));
  if (minY != null) lo = Math.min(lo, minY);
  if (maxY != null) hi = Math.max(hi, maxY);
  if (!bars.length && !zero) { const p = (hi - lo) * 0.12 || Math.abs(hi) * 0.05 || 1; lo -= p; hi += p; }
  if (hi === lo) hi = lo + 1;
  const tk = ticks(lo, hi); lo = Math.min(lo, tk[0]); hi = Math.max(hi, tk[tk.length - 1]);
  const n = xs.length, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const bw = bars.length ? Math.max(3, iw / n - 2) : 0;
  const X = (i) => pad.l + (bars.length ? (i + 0.5) * (iw / n) : n > 1 ? (i / (n - 1)) * iw : iw / 2);
  const Y = (v) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': spec.label || series.map((s) => s.name).join(', ') });
  for (const t of tk) { svg.append(mk('line', { x1: pad.l, x2: W - pad.r, y1: Y(t), y2: Y(t), class: 'pc-grid' })); const tx = mk('text', { x: pad.l - 5, y: Y(t) + 3.5, class: 'pc-ax', 'text-anchor': 'end' }); tx.textContent = yFmt(t); svg.append(tx); }
  if (ref != null) svg.append(mk('line', { x1: pad.l, x2: W - pad.r, y1: Y(ref), y2: Y(ref), class: 'pc-ref' }));
  // x labels: first, middle, last
  for (const i of [...new Set([0, Math.floor((n - 1) / 2), n - 1])]) { const tx = mk('text', { x: X(i), y: H - 5, class: 'pc-ax', 'text-anchor': i === 0 && !bars.length ? 'start' : i === n - 1 && !bars.length ? 'end' : 'middle' }); tx.textContent = xFmt(xs[i]); svg.append(tx); }
  // bars (stacked, 2 px gap between segments; rounded top on the top segment)
  const base = xs.map(() => 0);
  for (const s of bars) {
    s.ys.forEach((v, i) => {
      if (!v) return;
      const y0 = Y(base[i]), y1 = Y(base[i] + v); base[i] += v;
      const top = base[i] === stackTop[i];
      const hgt = Math.max(1, y0 - y1 - (base[i] - v > 0 ? 2 : 0));
      svg.append(mk('rect', { x: X(i) - bw / 2, y: y1, width: bw, height: hgt, rx: top ? Math.min(3, bw / 2) : 0, fill: s.color }));
    });
  }
  // lines
  for (const s of series.filter((x) => x.kind !== 'bar')) {
    let d = '', pen = false;
    s.ys.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; if (s.step && i < n - 1 && s.ys[i + 1] != null) d += `L${X(i + 1).toFixed(1)},${Y(v).toFixed(1)}`; });
    svg.append(mk('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(s.dash ? { 'stroke-dasharray': s.dash } : {}) }));
    if (s.dots) s.ys.forEach((v, i) => v != null && svg.append(mk('circle', { cx: X(i), cy: Y(v), r: 4, fill: s.color, stroke: 'var(--card)', 'stroke-width': 2 })));
  }
  // read-out: tap or drag
  const cross = mk('line', { y1: pad.t, y2: pad.t + ih, class: 'pc-cross', visibility: 'hidden' });
  svg.append(cross);
  const tip = document.createElement('div'); tip.className = 'pc-tip'; tip.hidden = true;
  const at = (e) => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    let best = 0; for (let i = 1; i < n; i++) if (Math.abs(X(i) - px) < Math.abs(X(best) - px)) best = i;
    return best;
  };
  const show = (e) => {
    const i = at(e);
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    tip.innerHTML = `<b>${esc(xFmt(xs[i], true))}</b>${series.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${s.ys[i] == null ? '—' : esc(yFmt(s.ys[i], true))}</b></div>`).join('')}`;
    tip.hidden = false;
    const left = (X(i) / W) * 100;
    tip.style.left = left > 60 ? '' : `${left}%`; tip.style.right = left > 60 ? `${100 - left}%` : '';
  };
  svg.addEventListener('pointerdown', show); svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) show(e); });
  svg.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; });
  host.append(svg, tip);
  if (series.length > 1) {
    const lg = document.createElement('div'); lg.className = 'pc-legend';
    lg.innerHTML = series.map((s) => `<span><i class="${s.kind === 'bar' ? 'sq' : ''}" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('');
    host.append(lg);
  }
  // table view
  const tb = document.createElement('button'); tb.className = 'linkbtn pc-tbtn'; tb.textContent = 'Show as table';
  const table = document.createElement('div'); table.className = 'pc-table'; table.hidden = true;
  table.innerHTML = `<table><thead><tr><th></th>${series.map((s) => `<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${xs.map((x, i) => `<tr><td>${esc(xFmt(x, true))}</td>${series.map((s) => `<td>${s.ys[i] == null ? '—' : esc(yFmt(s.ys[i], true))}</td>`).join('')}</tr>`).reverse().join('')}</tbody></table>`;
  tb.onclick = () => { table.hidden = !table.hidden; tb.textContent = table.hidden ? 'Show as table' : 'Hide table'; };
  host.append(tb, table);
}

// data: { loads: {date: load}, sessions, bodyLb, tonal: [...], gymEntries: [...], acts: [...], fitLog: [{at, ftp?, cp?}], ftp, cp }
export function renderProgress(root, data, state = {}) {
  const now = Date.now();
  const range = state.range || 90;
  const P = G.pmc(data.fit || data.loads, { days: range, now });
  const Q = G.shownDays(P), last = Q[Q.length - 1] || { ctl: 0, atl: 0, tsb: 0 }, ago = Q[Math.max(0, Q.length - 29)] || last;
  const fw = G.formWord(last.tsb);
  const L = G.liftStats(data.sessions, data.bodyLb, now);
  const vol = data.vol || G.weeklyVolume({ gym: data.gymEntries, tonal: data.tonal }, { weeks: 12, now });
  const months = data.months || G.monthlyCardio(data.acts, { months: 6, now });
  // Fitness reads true only with ~6 weeks of history before the day shown (and 4 more for "in 4 wk").
  const histWk = data.since ? Math.floor((now - Date.parse(data.since + 'T12:00:00')) / (7 * 864e5)) : 0;
  const building = !data.fit && histWk < 10;      // (with the run-up in data.fit it reads true from the start)
  const ftpS = G.thresholdSeries(data.fitLog, 'ftp', data.ftp, now), cpS = G.thresholdSeries(data.fitLog, 'cp', data.cp, now);
  const lift = L.main.find((p) => p.id === state.lift) || L.main[0];
  const sign = (v) => (v > 0 ? '+' : '') + Math.round(v);
  root.innerHTML = `
    <div class="card pg">
      <div class="fc-head"><span class="fc-title">Training load</span><span class="chips sm" id="pg-range">${[[42, '6 wk'], [90, '3 mo'], [180, '6 mo']].map(([d, t]) => `<button class="chip ${d === range ? 'on' : ''}" data-range="${d}">${t}</button>`).join('')}</span></div>
      <div class="pg-tiles">
        <div class="pg-tile"><span>Fitness</span><b>${Math.round(last.ctl)}</b><em>${building ? `building · ${histWk} wk of data` : `${sign(last.ctl - ago.ctl)} in 4 wk`}</em></div>
        <div class="pg-tile"><span>Fatigue</span><b>${Math.round(last.atl)}</b><em>last 7 days</em></div>
        <div class="pg-tile f-${fw.k}"><span>Form</span><b>${sign(last.tsb)}</b><em>${esc(fw.text.split(' — ')[0])}</em></div>
      </div>
      <p class="fine">${esc(fw.text)}. Fitness is your load over about 6 weeks, fatigue over about a week; form is fitness minus fatigue. Load comes from every ride, run, swim, gym session and Tonal workout (power, heart rate, sets and pounds) — the same numbers as the strain meter.${building ? ` Fitness needs about 10 weeks of history to read true — Forge only has ${histWk} so far, so it reads low for now and fills in as you train (Forge keeps its own record from here on).` : ''}</p>
      <div id="pg-load"></div>
      <div class="pg-sub">Form</div>
      <div id="pg-form"></div>
    </div>
    <div class="card pg">
      <div class="fc-title">Personal records</div>
      ${L.recentPRs.length ? `<ul class="pg-prs">${L.recentPRs.slice(0, 8).map((x) => `<li><span class="pg-d">${dShort(x.t)}</span> <b>${esc(x.name)}</b> — ${esc(x.text)}${x.type === 'reps' ? ` (was ${x.from})` : x.type === 'weight' ? ` (was ${x.from} lb)` : ` (was ${x.from})`}</li>`).join('')}</ul>` : '<div class="fine">No new records in the last 6 weeks — they show here as soon as you beat one.</div>'}
      ${L.main.length ? `<table class="pg-tab"><thead><tr><th>Lift</th><th>Best est. max</th><th>Heaviest</th><th>Since start</th></tr></thead><tbody>${L.main.slice(0, 10).map((p) => `<tr><td>${esc(p.name)}</td><td>${Math.round(p.best.e)} lb</td><td>${p.heavy ? `${p.heavy.w} × ${p.heavy.reps}` : '—'}</td><td>${p.change == null ? '—' : `${p.change > 0 ? '+' : ''}${p.change}%`}</td></tr>`).join('')}</tbody></table>
      <p class="fine">Estimated max = what you could lift once, worked out from your best set (weight × reps). Records come from Forge gym sessions and watch strength workouts.</p>` : '<div class="fine">Do a few gym sessions with Forge and your lifts and records show here.</div>'}
    </div>
    <div class="card pg">
      <div class="fc-title">Strength gains</div>
      ${L.main.length ? `<div class="chips wrap sm" id="pg-lifts">${L.main.slice(0, 8).map((p) => `<button class="chip ${p === lift ? 'on' : ''}" data-lift="${p.id}">${esc(p.name.replace(/^(Barbell|Dumbbell) /, '').replace(/^./, (c) => c.toUpperCase()))}</button>`).join('')}</div>
      <div class="pg-sub">${esc(lift.name)} · estimated max per session</div><div id="pg-lift"></div>` : ''}
      <div class="pg-sub">Pounds lifted per week</div><div id="pg-vol"></div>
    </div>
    <div class="card pg">
      <div class="fc-title">Cardio gains</div>
      <div class="pg-sub">FTP and CP</div><div id="pg-thr"></div>
      <p class="fine">Steps up when you accept a new FTP or change FTP / CP in Settings.</p>
      <div class="pg-sub">Best ride power, 20 min or longer, by month</div><div id="pg-ride"></div>
      <div class="pg-sub">Run economy — Stryd watts per heartbeat, by month</div><div id="pg-run"></div>
      <p class="fine">More watts for the same heart rate means your aerobic engine is growing. Runs of 20 min or more with power and heart rate.</p>
    </div>`;
  const pdate = (d, long) => new Date(d + 'T12:00:00').toLocaleDateString([], long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
  chart(root.querySelector('#pg-load'), { xs: P.map((d) => d.date), xFmt: pdate, label: 'Fitness and fatigue', series: [
    { name: 'Fitness', color: C.blue, ys: P.map((d) => d.ctl) }, { name: 'Fatigue', color: C.orange, ys: P.map((d) => d.atl) }], zero: true });
  chart(root.querySelector('#pg-form'), { xs: P.map((d) => d.date), xFmt: pdate, h: 110, ref: 0, label: 'Form', yFmt: (v, full) => (full && v > 0 ? '+' : '') + Math.round(v),
    series: [{ name: 'Form', color: C.one, ys: P.map((d) => d.tsb) }] });
  if (lift) chart(root.querySelector('#pg-lift'), { xs: lift.series.map((x) => x.t), xFmt: (t, long) => (long ? `${dShort(t)} · ${lift.series.find((x) => x.t === t)?.w} lb × ${lift.series.find((x) => x.t === t)?.reps}` : dShort(t)),
    yFmt: (v, full) => `${Math.round(v)}${full ? ' lb' : ''}`, label: `${lift.name} estimated max`, series: [{ name: 'Est. max', color: C.one, ys: lift.series.map((x) => x.e1rm), dots: true }] });
  const wk = (d, long) => `${long ? 'Week of ' : ''}${pdate(d)}`;
  chart(root.querySelector('#pg-vol'), { xs: vol.map((w) => w.week), xFmt: wk, label: 'Pounds lifted per week', empty: 'No strength sessions in the last 12 weeks.', yFmt: (v, full) => (full ? `${Math.round(v).toLocaleString()} lb` : v >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v)),
    series: [{ name: 'Gym', color: C.blue, kind: 'bar', ys: vol.map((w) => w.gym) }, { name: 'Tonal', color: C.aqua, kind: 'bar', ys: vol.map((w) => w.tonal) }] });
  // FTP / CP: sample weekly from the first log entry (or 12 weeks back) to today.
  const t0 = Math.min(now - 84 * 864e5, ...[...ftpS, ...cpS].map((p) => p.t)), wkXs = [];
  for (let t = t0; t <= now; t += 7 * 864e5) wkXs.push(t);
  if (wkXs[wkXs.length - 1] < now) wkXs.push(now);
  const valAt = (S, t) => { let v = null; for (const p of S) if (p.t <= t + 1) v = p.v; return v ?? S[0]?.v ?? null; };
  chart(root.querySelector('#pg-thr'), { xs: wkXs, xFmt: (t) => dShort(t), yFmt: (v, full) => `${Math.round(v)}${full ? ' W' : ''}`, label: 'FTP and CP',
    series: [{ name: 'FTP (bike)', color: C.blue, ys: wkXs.map((t) => valAt(ftpS, t)), step: true }, { name: 'CP (run)', color: C.orange, ys: wkXs.map((t) => valAt(cpS, t)), step: true }] });
  chart(root.querySelector('#pg-ride'), { xs: months.map((m) => m.label), yFmt: (v, full) => `${Math.round(v)}${full ? ' W' : ''}`, label: 'Best ride power by month', empty: 'No rides with power in the last 6 months yet.',
    series: [{ name: 'Best 20+ min power', color: C.one, kind: 'bar', ys: months.map((m) => m.ride) }] });
  chart(root.querySelector('#pg-run'), { xs: months.map((m) => m.label), yFmt: (v) => (+v).toFixed(2), label: 'Run watts per heartbeat by month', empty: 'No runs with Stryd power and heart rate yet.',
    series: [{ name: 'W per beat', color: C.one, ys: months.map((m) => m.runEf), dots: true }] });
  root.querySelector('#pg-range').onclick = (e) => { const b = e.target.closest('[data-range]'); if (b) { state.range = +b.dataset.range; renderProgress(root, data, state); } };
  const lb = root.querySelector('#pg-lifts');
  if (lb) lb.onclick = (e) => { const b = e.target.closest('[data-lift]'); if (b) { state.lift = b.dataset.lift; renderProgress(root, data, state); } };
}

// Someone's own week (js/easy.js): how much, how often and how heavy, in plain words. No watts, no form.
export function renderOwn(root, data) {
  const now = Date.now(), iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, monday = (t) => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  const weeks = Array.from({ length: 12 }, (_, k) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - 7 * (11 - k)); return { week: monday(d), n: 0, cardio: 0, lift: 0 }; }), at = Object.fromEntries(weeks.map((w) => [w.week, w]));
  for (const a of data.acts) { const w = at[monday(a.startedAt)]; if (!w) continue; const m = (a.summary?.secs || 0) / 60, s = a.sport === 'strength' || a.source === 'gym'; w.n++; w[s ? 'lift' : 'cardio'] += m; }
  for (const x of data.tonal) { const w = at[monday(Date.parse(x.start))]; if (!w) continue; w.n++; w.lift += (x.durationSec || 0) / 60; }
  const me = weeks[11], four = weeks.slice(7, 11), avg = four.reduce((t, w) => t + w.n, 0) / 4, hrs = (w) => (w.cardio + w.lift) / 60, any = weeks.some((w) => w.n);
  const L = G.liftStats(data.sessions, data.bodyLb, now), P = (data.own || []).map((x) => ({ date: x.d, ctl: x.v })), last = P.at(-1)?.ctl || 0, ago = P[Math.max(0, P.length - 29)]?.ctl || 0, up = Math.round(last - ago), vol = data.vol || [];
  root.innerHTML = `
    <div class="card pg"><div class="fc-title">This week</div>
      <div class="pg-tiles"><div class="pg-tile"><span>Workouts</span><b>${me.n}</b><em>${any ? `usually ${Math.round(avg)}` : ''}</em></div><div class="pg-tile"><span>Hours</span><b>${hrs(me).toFixed(1)}</b><em>${any ? `usually ${(four.reduce((t, w) => t + hrs(w), 0) / 4).toFixed(1)}` : ''}</em></div></div></div>
    <div class="card pg"><div class="fc-title">Training time, minutes a week</div><div id="po-time"></div></div>
    <div class="card pg"><div class="fc-title">Fitness</div><p class="fine">${last < 1 ? 'Starts to show after a week or two of training.' : up > 1 ? 'Going up. What you’re doing works.' : up < -1 ? 'Going down a little. Regular weeks bring it back.' : 'Holding steady.'}</p><div id="po-fit"></div></div>
    ${vol.some((w) => w.gym || w.tonal) ? '<div class="card pg"><div class="fc-title">Pounds lifted a week</div><div id="po-vol"></div></div>' : ''}
    ${L.main.length ? `<div class="card pg"><div class="fc-title">Your best lifts</div><table class="pg-tab"><thead><tr><th>Lift</th><th>Heaviest</th></tr></thead><tbody>${L.main.slice(0, 10).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.heavy ? `${p.heavy.w} lb × ${p.heavy.reps}` : '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  const day = (d, long) => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric', ...(long ? { weekday: 'short' } : {}) }), wk = (d, long) => `${long ? 'Week of ' : ''}${day(d)}`, $ = (s) => root.querySelector(s);
  chart($('#po-time'), { xs: weeks.map((w) => w.week), xFmt: wk, label: 'Minutes of training a week', empty: 'Your workouts show here as they come in.', series: [{ name: 'Cardio', color: C.blue, kind: 'bar', ys: weeks.map((w) => w.cardio) }, { name: 'Strength', color: C.aqua, kind: 'bar', ys: weeks.map((w) => w.lift) }] });
  chart($('#po-fit'), { xs: P.map((d) => d.date), xFmt: day, label: 'Fitness', zero: true, maxY: 20 * Math.ceil((Math.max(0, ...P.map((d) => d.ctl)) + 1) / 20), empty: 'Your workouts show here as they come in.', series: [{ name: 'Fitness', color: C.one, ys: P.map((d) => d.ctl) }] });
  if ($('#po-vol')) chart($('#po-vol'), { xs: vol.map((w) => w.week), xFmt: wk, label: 'Pounds lifted a week', yFmt: (v, full) => (full ? `${Math.round(v).toLocaleString()} lb` : v >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v)), series: [{ name: 'Pounds', color: C.one, kind: 'bar', ys: vol.map((w) => (w.gym || 0) + (w.tonal || 0)) }] });
}
