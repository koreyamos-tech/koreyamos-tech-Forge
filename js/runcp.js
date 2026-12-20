// Running critical power (CP), kept current from training, plus race predictions.
// Pure module: no DOM, no storage — runs and state in, a result out (tests: node tests/runcp.test.mjs).
//
// Why: Stryd's auto-CP mostly moves when you do near-maximal efforts, so between tests it goes stale. Forge combines:
//   1. Hard efforts (the gold standard): the 2-parameter model  work = CP·t + W′  fitted to your best 3–20 min powers
//      (Monod & Scherrer; Jones & Vanhatalo). Used only when the curve shows real hard efforts, or a run is a CP test.
//   2. Heart-rate trend (keeps it current between tests): on steady stretches of ordinary runs, the power you produce
//      at the same heart rate rises as you get fitter and falls when you lose fitness. CP moves with that ratio from the
//      last solid anchor (a test or your own setting), a little at a time.
//   3. A floor: holding P for d seconds proves CP ≥ P − W′/d, so long steady efforts can only push CP up.
// Old efforts count less after 6 weeks (like Stryd's depreciation) and drop out after 120 days.

export const DURS = [60, 120, 180, 300, 420, 540, 600, 720, 900, 1200, 1800, 2400, 3600];
const DAY = 864e5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------------------------------------------------------------- from a 1 Hz recording (Forge's own runs; the relay has a copy)
export function mmpOf(p, durs = DURS) {
  const out = {};
  if (!p?.length) return out;
  const cs = [0]; for (let i = 0; i < p.length; i++) cs.push(cs[i] + (p[i] || 0));
  for (const d of durs) {
    if (d > p.length) break;
    let best = 0; for (let i = d; i < cs.length; i++) best = Math.max(best, cs[i] - cs[i - d]);
    out[d] = Math.round(best / d);
  }
  return out;
}
// Strava streams come with a time stream (samples can be seconds apart): one value per second, a gap over 5 s is a stop
// (power 0 there, so an effort can't span it).
export function perSecond(time, vals, maxGap = 5) {
  if (!vals?.length) return [];
  if (!time?.length) return vals.map((x) => (x > 0 ? x : 0));
  const n = Math.min(time.length, vals.length), T = Math.min(Math.round(time[n - 1]) + 1, 6 * 3600);
  const out = new Array(Math.max(T, 0)).fill(0);
  for (let i = 0; i < n; i++) {
    const s = Math.round(time[i]); let e = i + 1 < n ? Math.round(time[i + 1]) : s + 1;
    if (e - s > maxGap) e = s + 1;
    const x = vals[i] > 0 ? vals[i] : 0;
    for (let k = Math.max(s, 0); k < e && k < T; k++) out[k] = x;
  }
  return out;
}
// What the estimate needs from one run: its best powers and its steady stretches.
export function runFacts({ time, watts, hr, v }) {
  const p = perSecond(time, watts);
  return { mmp: mmpOf(p), blocks: steadyBlocks(p, perSecond(time, hr), perSecond(time, v)) };
}
// A watch run's record (rows [t, dist m, power, hr, ...], missing = -1) → the same.
export function trackFacts(rows) {
  if (!rows?.length) return { mmp: {}, blocks: [] };
  const time = rows.map((r) => r[0]), v = rows.map((r, i) => {
    if (!i) return 0; const dt = r[0] - rows[i - 1][0], dd = r[1] - rows[i - 1][1];
    return dt > 0 && dt <= 5 && r[1] >= 0 && rows[i - 1][1] >= 0 ? dd / dt : 0;
  });
  return runFacts({ time, watts: rows.map((r) => r[2]), hr: rows.map((r) => r[3]), v });
}

// Steady 5-minute stretches between minute 10 and 45 (power varies < 8%), with heart rate and speed.
export function steadyBlocks(p, hr, v, { from = 600, to = 2700, len = 300 } = {}) {
  const out = [];
  for (let s = from; s + len <= Math.min(p.length, to); s += len) {
    const P = p.slice(s, s + len), H = (hr || []).slice(s, s + len).filter((x) => x > 60);
    if (H.length < len * 0.8 || P.some((x) => !x)) continue;
    const m = P.reduce((a, x) => a + x, 0) / len, sd = Math.sqrt(P.reduce((a, x) => a + (x - m) ** 2, 0) / len);
    if (m < 60 || sd / m > 0.08) continue;
    const V = (v || []).slice(s, s + len).filter((x) => x > 0.5);
    out.push({ p: Math.round(m), hr: Math.round(H.reduce((a, x) => a + x, 0) / H.length), v: V.length > len / 2 ? +(V.reduce((a, x) => a + x, 0) / V.length).toFixed(2) : null });
  }
  return out;
}

// ---------------------------------------------------------------- power–duration model
// Up to 40 min: CP + W′/t. Longer: the fraction of CP you can hold falls with log-time — fitted to published race data
// (half marathon ≈ 95% CP at 1.6 h; marathon ≈ 91% at 2.5 h and ≈ 79% at 6 h, Smyth & Muniz-Pumares 2020).
export function fractionFor(t) {
  if (t <= 2400) return 1;
  const x = Math.log2(t / 2400);
  return 1 - 0.02195 * x - 0.01398 * x * x;
}
export const powerFor = (t, cp, tau = 60) => cp * (fractionFor(t) + tau / t);

// Seconds to cover a distance: speed = RE × (W/kg) (Stryd's running effectiveness), so time and power solve together.
export function predict(meters, { cp, tau = 60, re = 1, kg = 80 }) {
  if (!cp || !kg) return null;
  let t = meters / 3;
  for (let i = 0; i < 40; i++) t = meters / ((re * powerFor(t, cp, tau)) / kg);
  const p = powerFor(t, cp, tau);
  return { secs: Math.round(t), watts: Math.round(p), pct: +(p / cp).toFixed(3) };
}
export const RACES = [['5k', '5K', 5000], ['10k', '10K', 10000], ['half', 'Half marathon', 21097.5], ['marathon', 'Marathon', 42195]];

// ---------------------------------------------------------------- the estimate
const isTest = (r) => r.test || /\b(cp|critical power)\b.*\btest\b|\b3\s*[/+&]\s*(9|12)\b|\b(9|12)\s*[/+&]\s*3\b/i.test(r.name || '');

// Same run recorded twice (Stryd + Peloton, watch + phone): keep the one with more data.
function dedupe(runs) {
  const out = [];
  for (const r of [...runs].sort((a, b) => (b.blocks?.length || 0) - (a.blocks?.length || 0) || (b.secs || 0) - (a.secs || 0))) {
    if (!out.some((o) => Math.abs(o.at - r.at) < 10 * 60e3)) out.push(r);
  }
  return out.sort((a, b) => a.at - b.at);
}

// Least-squares line through work (J) vs time (s): slope = CP, intercept = W′.
function fit2p(pts) {
  const n = pts.length; if (n < 2) return null;
  const xs = pts.map((q) => q.d), ys = pts.map((q) => q.w * q.d);
  const mx = xs.reduce((a, x) => a + x, 0) / n, my = ys.reduce((a, y) => a + y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (!sxx) return null;
  const cp = sxy / sxx, wp = my - cp * mx, r2 = syy ? (sxy * sxy) / (sxx * syy) : 0;
  return { cp, wp, r2 };
}

// runs: [{ id, at (ms), name, secs, mmp: { [secs]: W }, blocks: [{ p, hr, v }], test? }]
// state: { cp, tau?, anchor?: { cp, at, pref } }   →   result (see bottom)
export function estimateCp(allRuns, state, { now = Date.now(), kg = 80 } = {}) {
  const cp0 = state.cp;
  const runs = dedupe((allRuns || []).filter((r) => r && r.at <= now && now - r.at < 120 * DAY));
  const age = (r) => (now - r.at) / DAY;
  const keep = (r) => (age(r) <= 42 ? 1 : 1 - 0.0015 * (age(r) - 42));       // depreciation after 6 weeks
  const best = (d, maxAge = 120) => {
    let b = null;
    for (const r of runs) {
      const w = r.mmp?.[d]; if (!w || age(r) > maxAge) continue;
      const e = w * keep(r); if (!b || e > b.w) b = { d, w: e, raw: w, at: r.at, name: r.name, id: r.id };
    }
    return b;
  };
  const evidence = [];

  // 1) Hard efforts: a CP test in the last 6 weeks, or a curve that shows genuine hard efforts.
  let hard = null;
  const tests = runs.filter((r) => isTest(r) && age(r) <= 42).sort((a, b) => b.at - a.at);
  if (tests.length) {
    // 3/9 (Stryd's) or 3/12 test: the all-out pieces are the best 3 minutes and the best 9 (or 12) minutes of the run.
    const t = tests[0], ld = /\b12\b/.test(t.name || '') ? 720 : 540;
    const short = t.mmp?.[180] && { d: 180, w: t.mmp[180] }, long = t.mmp?.[ld] && { d: ld, w: t.mmp[ld] };
    if (short && long) {
      const cp = (long.w * long.d - short.w * short.d) / (long.d - short.d), wp = (short.w - cp) * short.d;
      if (cp > 50 && wp > 0) hard = { cp, wp, at: t.at, basis: `your CP test on ${fmtDate(t.at)} (${short.d / 60} min at ${short.w} W, ${long.d / 60} min at ${long.w} W)`, test: true };
    }
  }
  if (!hard) {
    // Envelope of 2-point estimates: a short hard effort (3–5 min) with a long one (9–20 min), both clearly hard.
    for (const sd of [180, 300]) for (const ld of [540, 600, 720, 900, 1200]) {
      const s = best(sd, 42), l = best(ld, 42);
      if (!s || !l) continue;
      const cp = (l.w * l.d - s.w * s.d) / (l.d - s.d), tau = (s.w - cp) * s.d / cp;
      if (!(tau >= 20 && tau <= 150 && s.w >= 1.1 * l.w && s.w >= 1.08 * cp0 && l.w >= 0.95 * cp0)) continue;
      if (!hard || cp > hard.cp) hard = { cp, wp: tau * cp, at: Math.max(s.at, l.at), basis: `your hardest efforts in the last 6 weeks (${sd / 60} min at ${Math.round(s.w)} W, ${ld / 60} min at ${Math.round(l.w)} W)` };
    }
  }

  // 2) Heart-rate trend: power at a reference heart rate, per run.
  const blocks = runs.flatMap((r) => (r.blocks || []).map((b) => ({ ...b, run: r })));
  let rec = null, refHr = null, slope = null, perRun = [];
  if (blocks.length >= 3) {
    refHr = median(blocks.map((b) => b.hr));
    // dHR/dW from the data when it spans a wide enough power range, otherwise a typical value (~28 bpm from 75% CP to CP).
    const ps = blocks.map((b) => b.p), spread = Math.max(...ps) - Math.min(...ps);
    const reg = fit2p(blocks.map((b) => ({ d: b.p, w: b.hr / b.p })));     // reuse: slope of hr vs p
    const prior = 112 / (cp0 || 250);
    slope = reg && reg.cp > 0.1 && reg.cp < 1.5 && spread > 0.15 * (cp0 || 250) && blocks.length >= 20 && reg.r2 > 0.3 ? reg.cp : prior;
    perRun = runs.filter((r) => r.blocks?.length).map((r) => ({ at: r.at, name: r.name, pref: median(r.blocks.map((b) => b.p + (refHr - b.hr) / slope)) }));
    const recent = perRun.filter((x) => now - x.at <= 21 * DAY);
    if (recent.length >= 3) rec = median(recent.map((x) => x.pref));
  }

  // Anchor: the last solid CP (a test/hard-effort fit, or your own setting) and the heart-rate power at that time.
  let anchor = state.anchor && state.anchor.pref && now - state.anchor.at < 150 * DAY ? state.anchor : null;
  const prefNear = (t) => median(perRun.filter((x) => Math.abs(x.at - t) <= 14 * DAY).map((x) => x.pref));
  let newAnchor = null;
  if (hard && (!anchor || hard.at > anchor.at)) newAnchor = { cp: Math.round(hard.cp), at: hard.at, pref: prefNear(hard.at) ?? rec, why: 'test' };
  else if (!anchor && rec) newAnchor = { cp: cp0, at: now, pref: rec, why: 'start' };
  if (newAnchor?.pref) anchor = newAnchor;

  let est = null, method = null, basis = '', confidence = 0;
  if (hard && (!state.anchor || hard.at > state.anchor.at)) {
    est = hard.cp; method = 'test'; basis = hard.basis; confidence = hard.test ? 0.9 : 0.8;
  } else if (rec && anchor?.pref) {
    const ratio = clamp(rec / anchor.pref, 0.92, 1.08);
    est = anchor.cp * ratio; method = 'hr'; confidence = 0.6;
    const n = perRun.filter((x) => now - x.at <= 21 * DAY).length;
    basis = `heart rate vs power on your last ${n} runs: at ${Math.round(refHr)} bpm you now hold ${Math.round(rec)} W vs ${Math.round(anchor.pref)} W ${anchor.why === 'test' ? 'after your last hard efforts' : 'when this CP was set'} (${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)}%)`;
  }
  // 3) Floor from long steady efforts (assumes a generous W′ of 90 s × CP).
  let floor = 0, floorWhy = '';
  for (const d of [1200, 1800, 2400, 3600]) {
    const b = best(d, 42); if (!b) continue;
    const f = b.w / (1 + 90 / d);
    if (f > floor) { floor = f; floorWhy = `holding ${Math.round(b.w)} W for ${d / 60} minutes on ${fmtDate(b.at)}`; }
  }
  if (floor > (est ?? 0) && floor > cp0) { est = floor; method = 'floor'; basis = floorWhy; confidence = Math.max(confidence, 0.7); }

  // Running effectiveness (speed per W/kg) for race predictions.
  const res = blocks.filter((b) => b.v && now - b.run.at <= 60 * DAY).map((b) => b.v / (b.p / kg));
  const re = res.length >= 3 ? +clamp(median(res), 0.8, 1.2).toFixed(3) : null;
  const tau = hard ? clamp(hard.wp / hard.cp, 20, 150) : state.tau || 60;

  const lastRun = runs.length ? runs[runs.length - 1].at : null;
  const out = { cp: cp0, change: 0, ready: false, method, basis, confidence, anchor: newAnchor, rec: rec && Math.round(rec), re, tau: Math.round(tau), refHr: refHr && Math.round(refHr),
    runs: runs.length, withPower: runs.filter((r) => r.mmp && Object.keys(r.mmp).length).length, lastRun,
    stale: !lastRun || now - lastRun > 21 * DAY, curve: DURS.map((d) => best(d)).filter(Boolean).map((b) => ({ d: b.d, w: Math.round(b.w), at: b.at })) };
  if (est == null) { out.need = runs.length ? 'A few more runs with your Stryd and a heart-rate strap or watch (3 in the last 3 weeks), or a CP test.' : 'Runs with your Stryd on Strava (power + heart rate).'; return out; }
  // Heart-rate changes move CP at most 3% per update; tests and floors move it all the way (within 15%).
  const cap = method === 'hr' ? 0.03 : 0.15;
  const next = Math.round(clamp(est, cp0 * (1 - cap), cp0 * (1 + cap)));
  out.cp = next; out.change = next - cp0;
  out.ready = Math.abs(out.change) >= Math.max(2, cp0 * 0.01);
  return out;
}

function fmtDate(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// Apply a result to the stored state (returns new state; caller saves). Heart-rate updates at most every 5 days.
export function applyEstimate(state, res, now = Date.now()) {
  const s = { ...state, log: [...(state.log || [])] };
  if (res.anchor) s.anchor = res.anchor;
  if (res.re) s.re = res.re;
  if (res.tau) s.tau = res.tau;
  s.checkedAt = now;
  const lastAuto = s.log.find((l) => l.auto);
  const tooSoon = res.method === 'hr' && lastAuto && now - lastAuto.at < 5 * DAY;
  if (!res.ready || tooSoon) return { state: s, changed: false };
  s.log.unshift({ at: now, from: state.cp, to: res.cp, method: res.method, basis: res.basis, auto: true });
  s.log = s.log.slice(0, 30);
  s.cp = res.cp;
  // A test resets the anchor's CP to what it measured; a heart-rate move keeps the old anchor so changes don't compound.
  return { state: s, changed: true };
}
