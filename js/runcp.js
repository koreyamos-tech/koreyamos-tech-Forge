// Running critical power (CP), kept current from training, plus race predictions.
// Pure module: no DOM, no storage — runs and state in, a result out (tests: node tests/runcp.test.mjs).
//
// Why: Stryd's auto-CP mostly moves when you do near-maximal efforts, so between tests it goes stale. Forge combines:
//   1. Hard efforts (the gold standard): the 2-parameter model  work = CP·t + W′  fitted to your best 3–20 min powers
//      (Monod & Scherrer; Jones & Vanhatalo). Used only when the curve shows real hard efforts, or a run is a CP test.
//   2. Heart-rate trend: on steady stretches of ordinary runs, the power you produce at the same heart rate rises as you
//      get fitter. It only backs up or questions what the hard runs say (js/cpsignal.js) — on its own it moves nothing
//      (Dec 28 2026, the research Korey asked for: his heart rate wanders 5 beats run to run and shifted 10 for weeks).
//   3. A floor: holding P for d seconds proves CP ≥ P − W′/d, so long steady efforts can only push CP up.
// Old efforts count less after 6 weeks (like Stryd's depreciation) and drop out after 120 days.

import { repsOf } from './runpush.js';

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
// (power 0 there, so an effort can't span it). A recording that samples every few seconds (smart recording) gets a
// gap allowance of 3 × its usual spacing, so its whole run isn't read as stops.
export function perSecond(time, vals, maxGap = 5) {
  if (!vals?.length) return [];
  if (!time?.length) return vals.map((x) => (x > 0 ? x : 0));
  const n = Math.min(time.length, vals.length), T = Math.min(Math.round(time[n - 1]) + 1, 6 * 3600);
  const steps = []; for (let i = 1; i < n; i++) steps.push(time[i] - time[i - 1]);
  maxGap = Math.max(maxGap, Math.min(30, 3 * (median(steps) || 1)));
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
// cp: also its work intervals with their settled heart rate (js/runpush.js).
export function runFacts({ time, watts, hr, v }, cp = 0) {
  const p = perSecond(time, watts), h = perSecond(time, hr), sp = perSecond(time, v);
  return { mmp: mmpOf(p), blocks: steadyBlocks(p, h, sp), ...(cp ? { reps: repsOf(p, h, cp, v?.length ? sp : null) } : {}) };
}
// A watch run's record (rows [t, dist m, power, hr, ...], missing = -1) → the same.
export function trackFacts(rows, cp = 0) {
  if (!rows?.length) return { mmp: {}, blocks: [] };
  const time = rows.map((r) => r[0]), v = rows.map((r, i) => {
    if (!i) return 0; const dt = r[0] - rows[i - 1][0], dd = r[1] - rows[i - 1][1];
    return dt > 0 && dt <= 5 && r[1] >= 0 && rows[i - 1][1] >= 0 ? dd / dt : 0;
  });
  return runFacts({ time, watts: rows.map((r) => r[2]), hr: rows.map((r) => r[3]), v }, cp);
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
// Forge only SUGGESTS a new CP; it changes when you tap "Use it" (acceptEstimate). State kept in settings.cyc.runCp:
//   { anchor: { cp, at, prefAt, pref, refHr, slope, why }, since, re, tau, log: [...], dismiss: { cp, at } }
// anchor = the last solid CP (a test, a long effort, your own setting, or where Forge started) and the heart-rate
//   reference it was measured with — the reference heart rate and slope are fixed in the anchor, so today's runs and the
//   anchor's runs are compared like for like however many runs have been read since.
// since  = when CP last changed (accepted, or set by you): hard and long efforts only count if they are newer, so old
//          ones aren't suggested again. Forge's own starting point doesn't set it.

// A named CP test only ("CP test", "Critical power test", "3/9 test", "3/12 test") or one of Forge's own test workouts.
// A date in a title ("Easy run 12/3") is not a test.
const isTest = (r) => !r.cut && (!!r.test || /\b(cp|critical\s*power)\s*test\b|\b(3\s*[/+&]\s*(9|12)|(9|12)\s*[/+&]\s*3)\s*(min(ute)?s?\s*)?test\b/i.test(r.name || ''));      // cut: Forge stopped before the test was over
const testLong = (r) => (/\b(3\s*[/+&]\s*12|12\s*[/+&]\s*3)\b/.test(r.name || '') ? 720 : 540);

// Same run recorded twice (Stryd + watch, two apps): keep the Stryd one, then the one with more data.
function dedupe(runs) {
  const out = [];
  const rank = (r) => (r.stryd === true ? 1e6 : 0) + (r.blocks?.length || 0) * 1e4 + (r.secs || 0);
  for (const r of [...runs].sort((a, b) => rank(b) - rank(a))) {
    if (!out.some((o) => Math.abs(o.at - r.at) < 10 * 60e3)) out.push(r);
  }
  return out.sort((a, b) => a.at - b.at);
}

// Least-squares line: slope + intercept (+ r²).
function fitLine(pts) {
  const n = pts.length; if (n < 2) return null;
  const mx = pts.reduce((a, q) => a + q.x, 0) / n, my = pts.reduce((a, q) => a + q.y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const q of pts) { sxy += (q.x - mx) * (q.y - my); sxx += (q.x - mx) ** 2; syy += (q.y - my) ** 2; }
  if (!sxx) return null;
  const k = sxy / sxx;
  return { k, b: my - k * mx, r2: syy ? (sxy * sxy) / (sxx * syy) : 0 };
}

// runs: [{ id, at (ms), name, secs, mmp: { [secs]: W }, blocks: [{ p, hr, v }], test?, stryd? (true / false / unknown) }]
// state: { cp, tau?, anchor?, since?, log? }   →   result (see bottom)
export function estimateCp(allRuns, state, { now = Date.now(), kg = 80 } = {}) {
  const cp0 = state.cp;
  // Power from something other than a Stryd (a watch's own estimate) is on another scale: left out.
  const runs = dedupe((allRuns || []).filter((r) => r && r.stryd !== false && r.at <= now && now - r.at < 120 * DAY));
  const since = state.since || 0;              // set when CP changes (accepted, or set by you); undone with it
  const age = (r) => (now - r.at) / DAY;
  const keep = (r) => (age(r) <= 42 ? 1 : 1 - 0.0015 * (age(r) - 42));       // depreciation after 6 weeks
  const best = (d, maxAge = 120, after = 0) => {
    let b = null;
    for (const r of runs) {
      const w = r.mmp?.[d]; if (!w || age(r) > maxAge || r.at <= after) continue;
      const e = w * keep(r); if (!b || e > b.w) b = { d, w: e, raw: w, at: r.at, name: r.name, id: r.id };
    }
    return b;
  };

  // 1) Hard efforts newer than the last change: a CP test, or a curve that shows genuine hard efforts.
  let hard = null;
  const tests = runs.filter((r) => isTest(r) && age(r) <= 42 && r.at > since).sort((a, b) => b.at - a.at);
  for (const t of tests) {
    // 3/9 (Stryd's) or 3/12 test: the all-out pieces are the best 3 minutes and the best 9 (or 12) minutes of the run.
    const ld = testLong(t), sw = t.mmp?.[180], lw = t.mmp?.[ld];
    if (!sw || !lw) continue;
    const cp = (lw * ld - sw * 180) / (ld - 180), tau = (sw - cp) * 180 / cp;
    // A real all-out test: the 3 minutes clearly harder than the long piece, a sensible W′, a CP within 20% of today's.
    if (!(cp > 50 && tau >= 20 && tau <= 150 && sw >= 1.05 * lw && cp >= 0.8 * cp0 && cp <= 1.2 * cp0)) continue;
    hard = { cp, wp: tau * cp, at: t.at, basis: `your CP test on ${fmtDate(t.at)} (3 min at ${sw} W, ${ld / 60} min at ${lw} W)`, test: true };
    break;
  }
  if (!hard) {
    // 2-point estimates from a short hard effort (3–5 min) and a long one (9–20 min), both clearly hard.
    // Without a test this can only RAISE CP (sessions that weren't all-out say nothing about a lower one). The highest
    // pair wins (a long effort that wasn't all-out reads low), but W′ must be ≥ 30 s × CP — a short effort that wasn't
    // all-out reads high with a small W′, and that is what this gate throws out.
    for (const sd of [180, 300]) for (const ld of [540, 600, 720, 900, 1200]) {
      const s = best(sd, 42, since), l = best(ld, 42, since);
      if (!s || !l) continue;
      const cp = (l.w * l.d - s.w * s.d) / (l.d - s.d), tau = (s.w - cp) * s.d / cp;
      if (!(tau >= 30 && tau <= 150 && s.w >= 1.1 * l.w && s.w >= 1.08 * cp0 && l.w >= 0.95 * cp0)) continue;
      if (!hard || cp > hard.cp) hard = { cp, wp: tau * cp, at: Math.max(s.at, l.at), from: Math.min(s.at, l.at), basis: `your hardest efforts since CP last changed (${sd / 60} min at ${Math.round(s.w)} W, ${ld / 60} min at ${Math.round(l.w)} W)` };
    }
    if (hard && hard.cp <= cp0) hard = null;
  }

  // 2) Heart-rate trend: power at a reference heart rate, per run — with the anchor's own reference when it has one, so
  //    both sides are measured alike. A fresh reference from all the data goes into the next anchor.
  const blocks = runs.flatMap((r) => (r.blocks || []).map((b) => ({ ...b, run: r })));
  const A0 = state.anchor && now - state.anchor.at < 150 * DAY ? state.anchor : null;
  let fresh = null;
  if (blocks.length >= 3) {
    // dHR/dW from the data when it spans a wide enough power range, otherwise a typical value (~28 bpm from 75% CP to CP).
    const ps = blocks.map((b) => b.p), spread = Math.max(...ps) - Math.min(...ps);
    const reg = fitLine(blocks.map((b) => ({ x: b.p, y: b.hr })));
    const prior = 112 / (cp0 || 250);
    fresh = { refHr: median(blocks.map((b) => b.hr)), slope: reg && reg.k > 0.1 && reg.k < 1.5 && spread > 0.15 * (cp0 || 250) && blocks.length >= 20 && reg.r2 > 0.3 ? reg.k : prior };
  }
  const prefsWith = (ref) => (ref ? runs.filter((r) => r.blocks?.length).map((r) => ({ at: r.at, pref: median(r.blocks.map((b) => b.p + (ref.refHr - b.hr) / ref.slope)) })) : []);
  // Median heart-rate power of the runs in the 3 weeks up to t, with how much it scatters (for "is this change real?").
  const win = (list, t) => {
    const w = list.filter((x) => x.at <= t + 36e5 && t - x.at <= 21 * DAY).map((x) => x.pref);
    if (w.length < 3) return null;
    const m = median(w), sd = Math.max(1, 1.4826 * median(w.map((x) => Math.abs(x - m))));
    return { m, n: w.length, sd };
  };
  const ref = A0?.refHr && A0?.slope ? { refHr: A0.refHr, slope: A0.slope } : fresh;
  const perRun = prefsWith(ref), freshRuns = ref === fresh ? perRun : prefsWith(fresh);
  const R = win(perRun, now), rec = R?.m ?? null, recN = R?.n || 0, freshRec = win(freshRuns, now)?.m ?? null;
  // The heart-rate power when the anchor was set, worked out again from the runs of the 3 weeks before it (so runs read
  // later count on both sides); the stored value when those runs are gone.
  let anchor = A0, newAnchor = null, AW = null;
  if (A0) {
    const fixRef = !A0.refHr || !A0.slope;                                          // set before there was a reference
    AW = win(perRun, A0.prefAt ?? A0.at);
    const p = AW?.m ?? (fixRef ? null : A0.pref);
    if (p) { anchor = { ...A0, pref: p }; if (fixRef && fresh) newAnchor = anchor = { ...anchor, ...fresh }; }
    else if (rec) { newAnchor = anchor = { ...A0, prefAt: now, pref: rec, ...ref }; AW = R; }   // set with no runs to compare: from now
  } else if (rec) { newAnchor = anchor = { cp: cp0, at: now, prefAt: now, pref: rec, ...ref, why: 'start' }; AW = R; }

  let est = null, method = null, basis = '', confidence = 0, evidenceAt = null, trend = null;
  if (hard) {
    est = hard.cp; method = 'test'; basis = hard.basis; confidence = hard.test ? 0.9 : 0.8; evidenceAt = hard.at;
  } else if (rec && anchor?.pref) {
    // Only a real change counts: 5+ runs in the last 3 weeks, and a gap of at least 3% that is also well beyond how much
    // runs scatter day to day (heart rate wobbles a few beats with heat, sleep, caffeine).
    const ratio = clamp(rec / anchor.pref, 0.92, 1.08);
    // scatter of one run, pooled from both windows (a small window's own estimate is unreliable), at least 2% of power;
    // the gap must be 2.5× the uncertainty of the two medians — daily checks over weeks would otherwise find chance gaps
    const sd = Math.max(R.sd, AW?.sd ?? 0, 0.02 * anchor.pref), nA = AW?.n ?? R.n;
    const noise = 2.5 * 1.25 * sd * Math.sqrt(1 / R.n + 1 / nA);
    const real = recN >= 5 && Math.abs(rec - anchor.pref) >= Math.max(0.03 * anchor.pref, noise);
    trend = { real, pct: ratio - 1 };
    est = cp0; method = 'hr'; confidence = 0.6;
    basis = `heart rate vs power on your last ${recN} runs: at ${Math.round(ref.refHr)} bpm you now hold ${Math.round(rec)} W vs ${Math.round(anchor.pref)} W ${anchor.why === 'test' ? 'after your last hard efforts' : 'when this CP was set'} (${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)}%${real ? '' : recN < 5 ? ', needs 5 runs in 3 weeks to count' : ', within day-to-day scatter'})`;
  }
  // 3) Floor from long steady efforts newer than the last change (assumes a generous W′ of 90 s × CP): only raises CP.
  let floor = 0, floorWhy = '', floorAt = null;
  for (const d of [1200, 1800, 2400, 3600]) {
    const b = best(d, 42, since); if (!b) continue;
    const f = b.w / (1 + 90 / d);
    if (f > floor) { floor = f; floorAt = b.at; floorWhy = `holding ${Math.round(b.w)} W for ${d / 60} minutes on ${fmtDate(b.at)}`; }
  }
  if (floor > (est ?? 0) && floor > cp0) { est = floor; method = 'floor'; basis = floorWhy; confidence = Math.max(confidence, 0.7); evidenceAt = floorAt; }

  // Running effectiveness (speed per W/kg) for race predictions.
  const res = blocks.filter((b) => b.v && now - b.run.at <= 60 * DAY).map((b) => b.v / (b.p / kg));
  const re = res.length >= 3 ? +clamp(median(res), 0.8, 1.2).toFixed(3) : null;
  const tau = hard ? clamp(hard.wp / hard.cp, 20, 150) : state.tau || 60;

  const lastRun = runs.length ? runs[runs.length - 1].at : null;
  const out = { from: cp0, cp: cp0, change: 0, ready: false, method, basis, confidence, anchor: newAnchor, rec: rec && Math.round(rec), re, tau: Math.round(tau),
    refHr: ref && Math.round(ref.refHr), evidenceAt, evidenceFrom: hard?.from || evidenceAt, trend,
    // for a new anchor (you accept, or set CP yourself): a fresh heart-rate reference and the power at that reference
    // around the evidence (a test's own days) and now
    fresh: fresh && { ...fresh, rec: freshRec, atEvidence: evidenceAt ? win(freshRuns, evidenceAt)?.m ?? freshRec : freshRec },
    runs: runs.length, withPower: runs.filter((r) => r.mmp && Object.keys(r.mmp).length).length, lastRun,
    stale: !lastRun || now - lastRun > 21 * DAY, curve: DURS.map((d) => best(d)).filter(Boolean).map((b) => ({ d: b.d, w: Math.round(b.w), at: b.at })) };
  if (est == null) { out.need = runs.length ? 'A few more runs with your Stryd and a heart-rate strap or watch (3 in the last 3 weeks), or a CP test.' : 'Runs with your Stryd on Strava (power + heart rate).'; return out; }
  // A test a hair under says CP is right (one test is good to 2–3%); a lower one counts from 3% under. Up it goes 5% at a time:
  // the rest of what the test showed follows two weeks later, without another test, while it is still fresh (6 weeks).
  const goal = Math.round(est); if (method === 'test' && est < cp0 && est >= 0.97 * cp0) { est = cp0; out.near = goal; }
  const next = Math.round(clamp(est, cp0 * 0.85, cp0 * 1.05));
  if (goal > next && est > cp0) out.goal = goal;
  out.cp = next; out.change = next - cp0;
  out.ready = Math.abs(out.change) >= Math.max(2, cp0 * 0.01);
  if (out.ready && out.change > 0 && state.capAt && now - state.capAt < 14 * DAY) { out.ready = false; out.waitUntil = state.capAt + 14 * DAY; }
  return out;
}

function fmtDate(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// Is this suggestion worth showing? Not if you said "Not now" to about the same number in the last 14 days.
export function shouldSuggest(state, res, cp, now = Date.now()) {
  if (!res?.ready || res.cp === cp || res.from !== cp) return false;   // worked out for another CP: stale
  const d = state?.dismiss;
  return !(d && now - d.at < 14 * DAY && Math.abs(res.cp - d.cp) < Math.max(2, cp * 0.02));
}

// You tapped "Use it": the new state (caller sets settings.cp = res.cp). A test or long effort becomes the new anchor
// at the CP actually set; a heart-rate change keeps the anchor (changes measured from one base never compound).
export function acceptEstimate(state, res, cp, now = Date.now()) {
  if (!res?.ready || res.from !== cp) return null;
  const s = { ...state, log: [...(state.log || [])] };
  if (res.anchor) s.anchor = res.anchor;
  const prev = { anchor: s.anchor || null, since: state.since || null, capAt: state.capAt || null };
  s.log.unshift({ at: now, from: cp, to: res.cp, method: res.method, basis: res.basis, prev });
  s.log = s.log.slice(0, 30);
  // Only part of what a test showed (5% at a time): it still counts for the next step.
  s.since = res.goal && res.evidenceAt ? Math.min(now, (res.evidenceFrom || res.evidenceAt) - 1) : now;
  if (res.goal && res.evidenceAt) s.capAt = now; else delete s.capAt;
  if (res.method !== 'hr') {
    s.anchor = res.fresh ? { cp: res.cp, at: now, prefAt: res.evidenceAt ?? now, pref: res.fresh.atEvidence ?? null, refHr: res.fresh.refHr, slope: res.fresh.slope, why: res.method }
      : { cp: res.cp, at: now, prefAt: now, pref: null, why: res.method };
  }
  delete s.dismiss;
  return s;
}

// Undo one accepted change (by its log time) while CP still has its value: CP, anchor and "since" go back, and that
// number is set aside for 14 days so it isn't suggested straight back. Returns { state, cp } or null.
export function undoChange(state, at, cp, now = Date.now()) {
  const i = (state.log || []).findIndex((l) => l.at === at);
  const l = state.log?.[i];
  if (!l || l.undone || l.method === 'you' || cp !== l.to) return null;
  const s = { ...state, log: state.log.map((x, k) => (k === i ? { ...x, undone: now } : x)) };
  if (l.prev) { s.anchor = l.prev.anchor || undefined; s.since = l.prev.since || undefined; s.capAt = l.prev.capAt || undefined; for (const k of ['anchor', 'since', 'capAt']) if (!s[k]) delete s[k]; }
  s.dismiss = { cp: l.to, at: now };
  return { state: s, cp: l.from };
}

// You set CP yourself (Settings): that's the new anchor, compared from today's runs on.
export function setByYou(state, from, to, res, now = Date.now()) {
  const s = { ...state, log: [{ at: now, from, to, method: 'you' }, ...(state.log || [])].slice(0, 30), since: now };
  const f = res?.fresh;
  delete s.capAt;
  s.anchor = f ? { cp: to, at: now, prefAt: now, pref: f.rec ?? null, refHr: f.refHr, slope: f.slope, why: 'you' } : { cp: to, at: now, prefAt: now, pref: null, why: 'you' };
  delete s.dismiss;
  return s;
}
