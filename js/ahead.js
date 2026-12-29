// How ready he'll be on race day (Korey, Dec 29 2026: "Can you make a how ready i will be under the race readiness and
// anything you can think else to add"). Pure module, no DOM: `node tests/ahead.test.mjs`.
//
// Nothing is guessed that the app already knows how to work out: the plan's own sessions are played forward day by day into his
// real training (the long runs grow the way tri.analyze makes them grow), and the same readiness is worked out again on the
// day the taper starts, against what the race asks for. Once if he does the plan, once at the rate he trained the last
// four weeks. Fitness and freshness are the 42- and 7-day model Progress uses, with the planned load.
//
// The finish time needs one thing the app can't know: how much faster training makes him. What runners like him got in
// controlled 10K trials: 2.9% (SD 2.4) on a fixed plan and 6.2% (2.8) on one adjusted to recovery in 12 weeks (Nuuttila
// 2022), 3.5% (3.0) and 5.0% (3.3) in 10 weeks (Muñoz 2014); 8-week trials 0.5 to 3.5%. So the middle is about 3.5% for
// 11 weeks of training, less per week the longer it goes on, from a third of that to nearly twice as much. No bonus for the
// taper (it's in those race times).

import * as T from './tri.js';
import { bestTime, checkGoal } from './racepace.js';

const DAY = 864e5, SPORTS = ['swim', 'bike', 'run'];
const noon = (d) => Date.parse(d + 'T12:00:00'), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const addDays = (d, n) => iso(noon(d) + n * DAY);
const between = (a, b) => Math.round((noon(b) - noon(a)) / DAY);

// The day the work is done: where the taper starts (a race), or the block's last day (just fitness).
export const peakOf = (end, type) => (T.isFit(type) ? end : addDays(end, -Math.round(T.raceOf(type).weeks[0] * 7)));

// The sessions of `items` ({ date, kind, role }) added to his real ones, as if done. share = { run: 0.7 } does only that part of a
// sport's sessions, evenly. minutesOf(item) = how long one lasts; the long ones take their next step from the training up to then.
// opts(date) = what tri.analyze needs on that date.
export function playForward(acts, items, { opts, minutesOf, share = null, cap = null }) {
  const sim = acts.slice(), long = { swim: [], bike: [], run: [] }, left = {}, end = {};
  for (const it of [...items].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!SPORTS.includes(it.kind)) continue;
    // (Each kind of session on its own: he misses long runs as often as easy ones.)
    if (share && share[it.kind] != null) { const k = `${it.kind} ${it.role || ''}`; left[k] = (left[k] ?? 0.5) + share[it.kind]; if (left[k] < 1 - 1e-9) continue; left[k] -= 1; }
    const key = { runL: 'run-long', L: 'bike-long', swimL: 'swim-long' }[it.role];
    let next = key ? T.analyze(sim, { ...opts(it.date), now: noon(it.date) - 6 * 36e5 }).next[key] : null;
    // The long run never jumps (the guard's cap, about 10% over the longest of the last month): what Today would make of it.
    if (key === 'run-long' && cap) next = Math.min(next, Math.max(30, cap(sim, noon(it.date) - 6 * 36e5) || next));
    const min = it.kind === 'swim' ? minutesOf(it) || 35 : next || minutesOf(it) || 45, m = it.kind === 'swim' ? next || Math.round(min * 28) : 0;
    // A brick run starts when the ride ends; else sessions follow each other.
    const at = Math.max(noon(it.date) - 4 * 36e5, (end[it.date] || 0) + 10 * 60e3); end[it.date] = at + min * 60e3;
    sim.push({ sport: it.kind, startedAt: at, planned: true, summary: { secs: min * 60, ...(m ? { distance: m } : {}) } });
    if (key) long[it.kind].push({ date: it.date, v: it.kind === 'swim' ? m : min });
  }
  return { sim, long };
}
// How much of what the coming weeks plan he did in the last four, per sport (null: less than two weeks of history).
export function shareOf(acts, items, today) {
  const t = noon(today), from = t - 28 * DAY, mine = acts.filter((a) => SPORTS.includes(a.sport));
  const first = mine.reduce((m, a) => Math.min(m, a.startedAt), Infinity);
  if (!(first < t - 14 * DAY)) return null;
  const wk = Math.min(28, Math.max(14, (t - first) / DAY)) / 7, out = {};
  for (const s of SPORTS) {
    const plan = items.filter((i) => i.kind === s && i.date > today && i.date <= addDays(today, 28)), days = Math.min(28, ...(items.length ? [between(today, items.reduce((m, i) => (i.date > m ? i.date : m), today))] : [28]));
    if (!plan.length || days < 7) continue;
    out[s] = clamp((mine.filter((a) => a.sport === s && a.startedAt >= from && a.startedAt <= t + DAY / 2).length / wk) / (plan.length / (days / 7)), 0, 1);
  }
  return Object.keys(out).length ? out : null;
}
// How much faster by then: { low, mid, high } as fractions. weeks = training weeks left (without the taper); done = the part of
// the plan's runs he does (under 40% of them keeps what he has, no more).
export function gainOf(weeks, done = 1) {
  const m = 0.064 * (1 - Math.exp(-Math.max(0, weeks) / 14)) * clamp((done - 0.4) / 0.6, 0, 1);
  return { low: m * 0.3, mid: m, high: m * 1.9 };
}
// Fitness and fatigue carried on with the planned load per day, from this morning's values: one entry a day, `tsb` = how
// fresh he is that morning (Progress' form).
export function carryOn({ ctl, atl }, loads, from, to) {
  const kC = 1 - Math.exp(-1 / 42), kA = 1 - Math.exp(-1 / 7), out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const tsb = ctl - atl, L = loads[d] || 0; ctl += (L - ctl) * kC; atl += (L - atl) * kA; out.push({ date: d, ctl, atl, tsb }); }
  return out;
}

// Everything the race page shows. acts = his swims, rides and runs; items = the plan's sessions still to come, up to the day
// before `end` (race day, or the day after a fitness block); fit = { ctl, atl } this morning, loadOf(item) = a planned session's
// load, race = { dist, cp, tau, eff, goal } for a run race. → null when there's nothing to look ahead to.
export function lookAhead({ acts, items, type, end, today, opts, minutesOf, loadOf, fit = null, loadToday = 0, race = null, cap = null }) {
  const days = between(today, end); if (!(days > 0)) return null;
  const peak = peakOf(end, type), RT = T.raceOf(type), at = peak > today ? peak : today, legs = RT.sports;
  const train = items.filter((i) => i.date < at || (i.date === at && T.isFit(type))), judge = (sim) => T.analyze(sim, { ...opts(at), now: noon(at) });
  const plan = playForward(acts, train, { opts, minutesOf, cap }), P = judge(plan.sim), share = shareOf(acts, items, today);
  const own = share ? judge(playForward(acts, train, { opts, minutesOf, share, cap }).sim) : null;
  const weeks = Math.max(0, between(today, peak)) / 7, done = share?.run ?? 1, now = T.analyze(acts, { ...opts(today), now: noon(today) + 11 * 36e5 });
  const out = { days, peak, weeks, legs, resting: peak <= today, plan: P.ready, own: own?.ready || null, share, targets: P.targets };
  // Doing (nearly) what the plan asks: one number says it. (Close to the race both numbers meet whatever he does: `late`.)
  const near = !!own && own.ready.overall >= P.ready.overall - 3;
  out.same = near && legs.every((s) => (share[s] ?? 1) >= 0.9); out.late = near && !out.same && weeks <= 3;
  // What gets him there: the long session's way up, and sessions a week.
  out.steps = legs.map((s) => {
    const goal = s === 'swim' ? P.targets.swim.long : P.targets[s].long, was = s === 'swim' ? now.disc.swim.longM : now.disc[s].longMin, l = plan.long[s], top = Math.min(goal, l.reduce((m, x) => Math.max(m, x.v), was)), hit = l.find((x) => x.v >= top);
    return { sport: s, was, top, by: top > was && hit ? hit.date : null, goal, wk: now.disc[s].perWk, wkPlan: P.disc[s].perWk, wkGoal: P.targets[s].n };
  });
  out.hard = train.filter((i) => ['runI', 'runQ', 'Q'].includes(i.role) || i.quality).length;
  // At his own rate, what's missing most on the day: the part of the score lost to it.
  if (own && !out.same && !out.late) {
    const gaps = legs.flatMap((s) => { const d = own.disc[s], t = own.targets[s], w = (own.ready[s] == null ? 0 : { swim: 0.15, bike: 0.5, run: 0.35 }[s]); return [{ sport: s, k: 'often', v: d.perWk, goal: t.n, lost: w * (1 - Math.min(1, d.perWk / t.n)) }, { sport: s, k: 'long', v: s === 'swim' ? d.longM : d.longMin, goal: t.long, lost: w * (1 - Math.min(1, (s === 'swim' ? d.longM : d.longMin) / t.long)) }]; }).sort((a, b) => b.lost - a.lost);
    out.gap = gaps[0].lost > 0.01 ? gaps[0] : null;
  }
  if (fit) {
    // A long session's load goes by how long it will be by then.
    const grown = (i) => { const x = { runL: 'run', L: 'bike' }[i.role], v = x && plan.long[x].find((z) => z.date === i.date)?.v, m = v && minutesOf(i); return m ? clamp(v / m, 0.4, 3) : 1; };
    // From the taper on, sessions as they'll be then: their length goes by the training he'll have done.
    const nx = {}, then = (d) => { if (d < at) return null; const k = T.phaseFor(between(d, end) / 7, type); return (nx[k] ||= T.analyze(plan.sim, { ...opts(d), now: noon(d) }).next); };
    const loads = {}; for (const i of items) loads[i.date] = (loads[i.date] || 0) + loadOf(i, T.isFit(type) ? null : then(i.date)) * grown(i);
    loads[today] = Math.max(loads[today] || 0, loadToday);
    out.line = carryOn(fit, loads, today, end); const last = out.line.at(-1), top = out.line.reduce((m, x) => Math.max(m, x.ctl), 0);
    out.fitness = { now: fit.ctl, then: last.ctl, top, fresh: last.tsb };
  }
  if (legs.includes('run') && race?.cp > 0) {
    const g = gainOf(weeks, 1), o = gainOf(weeks, done); out.cp = { now: race.cp, low: Math.round(race.cp * (1 + g.low)), mid: Math.round(race.cp * (1 + g.mid)), high: Math.round(race.cp * (1 + g.high)) };
    if (race.dist && race.eff) {
      const t = (x) => bestTime(race.dist, { cp: race.cp * (1 + x), tau: race.tau, eff: race.eff });
      out.time = { now: t(0), mid: t(g.mid), fast: t(g.high), slow: t(g.low), own: t(o.mid) };
      if (race.goal) out.goal = { t: race.goal, now: checkGoal(race), then: checkGoal({ ...race, cp: race.cp * (1 + g.mid) }), best: checkGoal({ ...race, cp: race.cp * (1 + g.high) }) };
    }
  }
  return out;
}
