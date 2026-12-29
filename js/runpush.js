// Runs that move on (Korey, Dec 2026: "I do need to be pushed more. Stryd running plans weren't pushing me enough. No
// progress was really being made" — two months of runs at the same 193–198 W). Pure: `node tests/runpush.test.mjs`.
//
//   repsOf(p, hr, cp)  → the work intervals of a run, each with its heart rate once it has settled. Korey: "That was an
//                        interval run though so consider heart rate average on intervals" — a whole-run average counts
//                        the warm-up and the jogs, so 118 bpm looked like an easy run when the reps were at 130.
//   roomOf(reps, …)    → how many beats below the usual heart rate for that power the reps were (+ = room to push).
//   runStep(fb, …)     → 0–4: each quality run done well moves the next one on (+1% power a step, one more rep from
//                        step 2); a struggle takes one back.
const DAY = 864e5;
export const MAX_STEP = { conservative: 0, standard: 2, aggressive: 4 };
export const LIFT = 0.01;

// p, hr: one value per second. A rep = 2½ min or longer at ≥ 80% CP (10 s average; a dip under 10 s doesn't end it).
// v (optional): speed per second → each rep's own, after its first 20 s (the race pacer's metres per watt).
export function repsOf(p, hr, cp, v = null) {
  if (!p?.length || !(cp > 0)) return [];
  const out = [], on = [];
  let sum = 0;
  for (let i = 0; i < p.length; i++) { sum += p[i] || 0; if (i >= 10) sum -= p[i - 10] || 0; on.push(sum / Math.min(10, i + 1) >= 0.8 * cp); }
  const close = (a, b) => {
    if (b - a < 150) return;
    // Heart rate takes 1–2 min to catch up with the power: only what comes after 90 s says what the rep cost.
    const P = p.slice(a, b), H = (hr || []).slice(a + 90, b).filter((x) => x > 60);
    const V = v ? v.slice(a + 20, b).filter((x) => x > 0.5) : [];
    out.push({ secs: b - a, p: Math.round(P.reduce((t, x) => t + (x || 0), 0) / P.length), ...(v ? { v: V.length > (b - a) / 2 ? +(V.reduce((t, x) => t + x, 0) / V.length).toFixed(3) : null } : {}), hr: H.length >= (b - a - 90) * 0.6 ? Math.round(H.reduce((t, x) => t + x, 0) / H.length) : null });
  };
  let a = null, off = 0;
  for (let i = 0; i < on.length; i++) {
    if (on[i]) { if (a == null) a = i; off = 0; } else if (a != null && ++off >= 10) { close(a, i - off + 1); a = null; off = 0; }
  }
  if (a != null) close(a, on.length - off);
  return out;
}

// Settled heart rate usually sits near 89% of max at CP and falls about 6 points of max per 10% less power. Only reps
// of 4 min or more settle, 10 min of them in all. → { hr, p, pct, usual, room } or null.
// own: his usual heart rate at a power, from his own earlier runs (cpsignal.js ownUsual) — used when there is one. 18+
// beats under that isn't fitness, it's the watch misreading (Dec 21 2026: 130 bpm, four days later 154 for the same run).
export function roomOf(reps, { cp, hrMax, own = null } = {}) {
  const l = (reps || []).filter((r) => r.secs >= 240 && r.hr);
  const secs = l.reduce((t, r) => t + r.secs, 0);
  if (secs < 600 || !(cp > 0) || !(hrMax > 0)) return null;
  const avg = (k) => l.reduce((t, r) => t + r[k] * r.secs, 0) / secs;
  const p = avg('p'), hr = avg('hr'), x = p / cp, usual = own ? own.at(p) : hrMax * (0.89 - 0.62 * (1 - Math.min(1.05, x)));
  const out = { hr: Math.round(hr), p: Math.round(p), pct: Math.round(x * 100), usual: Math.round(usual), room: Math.round(usual - hr), ...(own ? { own: true } : {}) };
  return own && out.room >= 18 ? { ...out, room: null, misread: out.room } : out;
}
export const ROOM = 10;   // beats: less than this is day-to-day noise

export const isCpTest = (name) => /\bcp test\b/i.test(name || '');
// What one rated run says: up to a whole step on, or one back. e = a settings.fb entry; room = roomOf(...)?.room;
// n = howwent.numbersOf(e).
export function stepVote(e, n, room = null) {
  if (e.feel === 'fail' || n.how === 'struggle') return -1;
  if (n.how === 'costly') return 0;
  const spare = room != null && room >= ROOM;
  if (e.feel === 'easy' || (e.feel === 'good' && spare)) return 1;
  if (e.feel === 'good') return 0.5;
  // 9 or 10 of 10 is more than intervals should take (a test aside): hold, or a little back.
  if (e.feel === 'hard' && e.rpe >= 9 && !e.test) return e.rpe >= 10 ? -0.5 : 0;
  // Hard is what a hard session should be: still on plan. A race-pace run that felt hard holds where it is.
  return e.feel === 'hard' && e.int === 'hard' ? 0.5 : 0;
}
// since = when CP last changed: a new CP already moves every target, so the steps start again from it.
// start: steps carried over a new CP that those same runs earned (cpsignal.js carryStep).
export function runStep(fb, { now = Date.now(), since = 0, start = 0, mode = 'aggressive', numbers, room = () => null } = {}) {
  const max = MAX_STEP[mode] ?? 2;
  const l = (fb || []).filter((e) => e && e.sport === 'run' && (e.int === 'mod' || e.int === 'hard') && e.feel && e.feel !== 'skip'
    && !e.cut && !isCpTest(e.name) && e.at > since && e.at <= now && now - e.at < 42 * DAY).sort((a, b) => a.at - b.at);
  let v = Math.min(max, start || 0), last = start ? since : null;
  for (const e of l) {
    if (last && e.at - last > 14 * DAY) v = Math.max(0, v - 1);   // two weeks without a quality run
    v = Math.max(0, Math.min(max, v + stepVote(e, numbers(e), room(e))));
    last = e.at;
  }
  if (last && now - last > 14 * DAY) v = Math.max(0, v - 1);
  return { step: Math.floor(v + 1e-9), v, max, n: l.length };
}

// Is a CP test due? Every target hangs off CP, and nothing but a hard effort can show it's set too low.
// tests = times of tests / hard efforts; rooms = [{ at, room, hr, p, pct }] newest first. → { why, strong } or null.
// signal, trend: what the hard runs (cpsignal.js) and the easy ones (runcp.js) say; with those, rooms (the textbook usual) is
// left out. Every 8 weeks otherwise.
export function testDue({ now = Date.now(), tests = [], rooms = [], phase = null, signal = null, trend = null } = {}) {
  if (phase === 'taper' || phase === 'race') return null;
  if (signal?.dir === 'test') return { strong: true, why: signal.why };
  if (signal?.dir === 'tired') return null;   // legs first, test later
  if (trend?.real && trend.pct >= 0.06) return { strong: true, why: `On your easy runs you now make ${Math.round(trend.pct * 100)}% more power at the same heart rate than when this CP was set. Heart rate alone can’t prove it: heat, sleep and the watch move it too. A test can.` };
  if (signal?.usual) rooms = [];
  const last = Math.max(0, ...tests), recent = rooms.filter((r) => r.at > last && now - r.at < 28 * DAY);
  const spare = recent.filter((r) => r.room >= ROOM), r = spare[0];
  // Two in the last three: a single day, however cheap, can be cool air or a watch that misreads.
  if (r && recent.slice(0, 3).filter((x) => x.room >= ROOM).length >= 2) {
    return { strong: true, why: `Your last work intervals at ${r.p} W (${r.pct}% of CP) settled at ${r.hr} bpm — about ${r.room} beats below what that power usually costs. Either your CP is set too low, or the watch read your heart rate low. A test settles it.` };
  }
  const days = last ? Math.floor((now - last) / DAY) : null;
  if (days != null && days < 56) return null;
  return { strong: false, why: `${days ? `Your last hard effort was ${Math.round(days / 7)} weeks ago` : 'Forge has no all-out running effort on record'}. Every run target comes from CP, and steady running can’t show it has gone up.` };
}
