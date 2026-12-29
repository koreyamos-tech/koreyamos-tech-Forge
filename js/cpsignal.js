// When ordinary hard runs say the running critical power (CP) should move (Korey, Dec 28 2026: "update my critical power
// with watts and heart rate combined and when to up it"). Pure: node tests/cpsignal.test.mjs. The report behind it:
// "Raising critical power from heart rate" — in short:
//   · Watts prove it, effort (1–10) is the referee, heart rate can stop a raise but never sizes one: day to day it wanders
//     about 5 beats, and 3% more CP is worth about 2. All three pooled over several runs, never one good day.
//   · Low heart rate with HIGH effort is tiredness, not fitness: CP holds. A big lasting drop alone asks for a test.
//   · A test, a race or an all-out effort still moves CP at once (runcp.js); this only covers the weeks between.
import { valid } from './effort.js';
import { MAX_STEP } from './runpush.js';

const DAY = 864e5, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const RULE = { days: 28, need: 3, gap: 28, proof: 42, up: 0.02, most: 0.04, effort: -1, hr: 1, alarm: -7, misread: 18 };

// A run's settled work intervals as one point: { at, p, hr, secs }, or null (reps of 5 min+, 10 min of them: in shorter ones
// the heart rate is still climbing). cp: only work near it, the kind that is judged below.
const NEAR = [0.93, 1.055];
export function settled(r, cp = 0) {
  const l = (r?.reps || []).filter((x) => x.secs >= 285 && x.p > 0 && (!cp || (x.p >= NEAR[0] * cp && x.p <= NEAR[1] * cp))), secs = l.reduce((t, x) => t + x.secs, 0); if (secs < 600) return null;
  const h = l.filter((x) => x.hr), hs = h.reduce((t, x) => t + x.secs, 0);
  return { at: r.at, secs, p: l.reduce((t, x) => t + x.p * x.secs, 0) / secs, hr: hs >= 600 ? h.reduce((t, x) => t + x.hr * x.secs, 0) / hs : null, hp: hs ? h.reduce((t, x) => t + x.p * x.secs, 0) / hs : null };
}
// His own usual heart rate at a power, from the work intervals of his last runs before `before`: { at(p), n } or null.
// (The textbook 89% of max at CP can be 10 beats off for one person, which looked like room to push, or none.)
export function ownUsual(runs, { before = Infinity, cp, last = 6, days = 90 } = {}) {
  if (!(cp > 0)) return null;
  const old = [...(runs || [])].filter((x) => x.at < before && (before === Infinity || before - x.at < days * DAY)).sort((a, b) => b.at - a.at);
  const take = (near) => {
    const seen = [], pts = [];
    for (const r of old) {
      if (seen.some((t) => Math.abs(t - r.at) < 30 * 60e3)) continue;   // the same run from two places
      const s = settled(r, near); if (!s?.hr) continue;
      seen.push(r.at); pts.push(s); if (pts.length >= last) break;
    }
    return pts;
  };
  // The same kind of work first (near CP); with too little of that, any steady work, moved to this power by the slope.
  let pts = take(cp); if (pts.length < 4) pts = take(0);
  if (pts.length < 4) return null;
  const k = 85 / cp, base = median(pts.map((s) => s.hr - k * (s.hp - cp)));   // beats a watt: about 0.4 at 216 W
  return { at: (p) => base + k * (p - cp), n: pts.length };
}

// runs: [{ at, reps }] (runcp.js runFacts). fb: rated runs [{ sport, at, rpe?, feel, exp?, how (numbersOf), name }].
// since: when CP last changed · lastUp: when it last went up · summed: how much runs alone have raised it since the last
// test (0.02 = 2%) · trend: easy runs' power at the same heart rate vs when CP was set ({ real, pct }) · hold: no change now.
// proven: when CP was last proven (a test, whatever it said): the runs before it are settled. raised: when runs alone last raised it.
// → { dir: 'up' | 'down' | 'test' | 'tired' | null, pct, n, need, hr, effort, rpe, miss, list, wait?, why }
export function runSignal({ runs = [], fb = [], cp, since = 0, proven = 0, lastUp = 0, raised = 0, summed = 0, trend = null, hold = false, now = Date.now(), R = RULE } = {}) {
  const from = Math.max(since, proven, now - R.days * DAY), usual = ownUsual(runs, { before: from, cp }), list = [], gaveUp = [];
  // One number for nearly every run, hard or easy, says nothing about this one.
  const marks = [...fb].filter((e) => e.sport === 'run' && valid(e.rpe) && e.at <= now).sort((a, b) => b.at - a.at).slice(0, 10), kinds = new Set(marks.map((e) => e.int || ''));
  const flat = marks.length >= 6 && kinds.size > 1 && marks.some((e) => marks.filter((x) => +x.rpe === +e.rpe).length >= 0.8 * marks.length);
  for (const e of [...fb].sort((a, b) => a.at - b.at)) {
    if (e.sport !== 'run' || !(e.at > from) || e.at > now || e.test || e.race || e.cut || !e.feel || e.feel === 'skip') continue;
    const short = e.feel === 'fail' || e.how === 'struggle', near = runs.filter((x) => Math.abs(x.at - e.at) < 30 * 60e3).map((x) => (x.reps || []).filter((y) => y.secs >= 285 && y.p >= 0.85 * cp)).sort((a, b) => b.length - a.length)[0] || [];
    // Held at first and gone at the end, and it felt like it: the last reps 2% or more under the first, at a 9 or 10.
    const faded = near.length >= 3 && +e.rpe >= 9 && (near[near.length - 1].p + near[near.length - 2].p) / 2 <= 0.98 * near[0].p, miss = short || faded;
    if (short && now - e.at < 14 * DAY && e.int === 'hard') gaveUp.push(e);
    // Only its work near CP: a brisk warm-up isn't part of the judgement.
    const r = runs.filter((x) => Math.abs(x.at - e.at) < 30 * 60e3).map((x) => settled(x, cp) || (miss && settled(x))).filter(Boolean).sort((a, b) => (b.hr ? 1 : 0) - (a.hr ? 1 : 0))[0];
    const pct = r ? r.p / cp : null;
    // Threshold-type work only: 14 min or more near CP, in reps of 5 min+ (VO2 repeats say nothing about it).
    // (Fell short: whatever was done counts, down to 85%.)
    if (!r || pct > NEAR[1] || pct < (miss ? 0.85 : NEAR[0]) || (r.secs < 840 && !miss)) continue;
    // What that power should feel like when CP is right: 7 at 99% of CP, a point more for 4% more. An answer in words (from
    // before the number, or an older watch app) says how it compared, not how many points: Good = as it should.
    const should = 7 + clamp((pct - 0.99) * 25, -1.5, 1.5), said = valid(e.rpe), rpe = said ? +e.rpe : should + ({ easy: -1.5, good: 0, hard: 1, fail: 3 }[e.feel] ?? 0), d = r.hr && usual ? r.hr - usual.at(r.hp) : null;
    list.push({ at: e.at, name: e.name || '', p: Math.round(r.p), pct, rpe, said, eff: rpe - should, hr: r.hr ? Math.round(r.hr) : null, d, off: d != null && Math.abs(d) >= R.misread, miss, fail: e.feel === 'fail' });
  }
  const good = list.filter((x) => !x.miss), beats = good.filter((x) => x.d != null && !x.off).map((x) => x.d), bad = list.filter((x) => x.miss && now - x.at < 14 * DAY);
  const n = good.length, need = R.need, told = good.filter((x) => x.said), rpe = told.length ? Math.round(mean(told.map((x) => x.rpe)) * 10) / 10 : null, effort = mean(good.map((x) => x.eff)), hr = beats.length >= 2 ? mean(beats) : null, last = good[n - 1];
  const out = { dir: null, pct: 0, n, need, hr: hr == null ? null : Math.round(hr * 10) / 10, effort: effort == null ? null : Math.round(effort * 10) / 10, rpe, miss: list.length - n, usual: !!usual, flat, list, why: '' };
  const say = (dir, why, pct = 0) => ({ ...out, dir, why, pct });
  const days = `your last ${n} hard runs`;
  if (hold) return out;
  if (bad.length >= 2 && bad.every((x) => x.fail || x.eff >= 1)) return say('down', `two hard runs in 14 days fell short${bad.every((x) => x.said) ? ` and felt like ${bad.map((x) => x.rpe).join(' and ')} of 10` : ''}`, -R.up);
  // Failing without the heart rate of a tired day: the number may be too high. Only a test can say.
  if (gaveUp.length >= 2 && !(hr != null && hr <= -3)) return say('test', `You couldn’t finish ${gaveUp.length} hard runs in two weeks. Either you’re worn out or your CP is set too high. Take a couple of easy days, then a test settles it.`);
  if (n >= 2 && hr != null && hr <= -3 && effort >= 1) return say('tired', `Heart rate is ${Math.round(-hr)} beats under your usual, but the runs feel harder than they should. That’s tiredness, not fitness, so your CP stays.`);
  if (bad.length || !n) return out;
  if (n < need) return out;
  const fell = trend?.real && trend.pct < 0, light = effort <= R.effort && last.eff <= 0.5;
  // Heart rate is there and isn't above his usual, and the easy runs don't say the opposite.
  if (light && !flat && told.length >= 2 && hr != null && hr <= R.hr && !fell) {
    const why = `on ${days} you held ${Math.round(mean(good.map((x) => x.pct)) * 100)}% of CP, it felt like ${rpe} of 10, and your heart rate was ${hr <= -1 ? `${Math.round(-hr)} beat${Math.round(-hr) === 1 ? '' : 's'} under` : 'at'} your usual`;
    // Twice in a row on runs alone: proof first.
    if (raised && now - raised >= R.gap * DAY && now - raised < R.proof * DAY) return say('test', `Your runs raised CP ${Math.round((now - raised) / DAY / 7)} weeks ago and say it’s higher again: ${why}. Time to prove it.`);
    if (summed >= R.most - 0.005) return say('test', `Your runs have already raised CP ${Math.round(summed * 100)}% since your last all-out effort, and they say it’s higher again: ${why}. Time to prove it.`);
    if (lastUp && now - lastUp < R.gap * DAY) return { ...out, wait: lastUp + R.gap * DAY, why };
    return say('up', why, R.up);
  }
  // A big gap over five runs and two weeks or more, felt no harder than usual: too much for a wandering heart rate, no proof either.
  const span = good.length ? last.at - good[0].at : 0;
  if (beats.length >= 5 && span >= 14 * DAY && hr <= R.alarm && effort < 0.5) return say('test', `On ${days} your heart rate sat ${Math.round(-hr)} beats under your usual for those watts. Either you’re fitter or the watch reads low. A test settles it.`);
  return out;
}

// The estimate (runcp.js) with the runs' own signal on top: a test or an all-out effort always comes first.
export function withSignal(res, sig, cp) {
  if (!res || res.ready || !sig || (sig.dir !== 'up' && sig.dir !== 'down')) return res;
  const change = Math.sign(sig.pct) * Math.max(2, Math.round(Math.abs(sig.pct) * cp));
  return { ...res, from: cp, cp: cp + change, change, ready: true, method: 'runs', basis: sig.why, confidence: 0.6, evidenceAt: null, waitUntil: undefined };
}
// How much runs alone have raised CP since it was last proven (a test, an all-out or long effort) or set by hand.
// log: newest first; proven: a test since then counts too, even one that said CP was right.
export function summedUp(log, proven = 0) {
  let k = 1;
  for (const l of log || []) { if (l.undone) continue; if (l.at <= proven || (l.method !== 'runs' && l.method !== 'hr')) break; k *= l.to / l.from; }
  return Math.max(0, k - 1);
}
// What CP's own log says (newest first, undone changes skipped): when it last changed, when it last went up, when runs alone
// last raised it, and the steps that carried over. The log is synced (settings.cyc.cpLog), so every device keeps the same limits.
export function changesOf(log, cp) {
  const l = (log || []).filter((x) => !x.undone), a = l[0];
  if (!a || a.to !== cp) return null;   // changed somewhere that doesn't keep this log
  return { since: a.at, up: l.find((x) => x.to > x.from)?.at || 0, raised: a.method === 'runs' && a.to > a.from ? a.at : 0, start: a.carry || 0 };
}
// The steps already earned (runpush.js) carry over a raise that came from those same runs: the watts he's on don't drop
// back, and the next hard run is 1 to 2% more than the last.
// (From step 2 a run has one more rep: that stays too.)
// more: 1 = a raise from the runs themselves; 0 = from a test, which already says what he can hold.
export const carryStep = (v, pct, mode, more = 1) => clamp(Math.max((v || 0) >= 2 ? 2 : 0, (v || 0) - pct * 100 + more), 0, MAX_STEP[mode] ?? 2);
