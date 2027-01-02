// Strain: how much today's training took out of you, on a 0–21 scale (like WHOOP's), and a target for the day from
// readiness + what's planned. Pure maths; main.js feeds it workouts and draws the meter.
//
// Each workout becomes a "load" (≈ TSS: an hour at threshold ≈ 100):
//   • power — the workout's TSS/RSS (rides and Stryd runs);
//   • heart rate — Banister TRIMP from average HR between resting and max HR (scaled to TSS-like units);
//     with both power and heart rate, Forge takes the average of the two;
//   • strength — sets and pounds lifted (1.6 per hard set + 1.5 per 1,000 lb; Tonal without sets: 3.5 per 1,000 lb),
//     plus half the heart-rate load on top when the watch recorded it;
//   • nothing measured — time (0.75 a minute, swims 0.9);
//   • then how it felt: Too easy ×0.85, Good ×1, Hard ×1.15, Couldn't finish ×1.2.
// The day's strain is 21 × (1 − e^(−load/91)), from the day's total load: 50 ≈ 9, 100 ≈ 14, 200 ≈ 18.7. Like WHOOP,
// it gets harder to add the higher it is.

const K = 91;
export const MAX = 21;
export const strainOf = (load) => Math.round(MAX * (1 - Math.exp(-Math.max(0, load || 0) / K)) * 10) / 10;
export const loadOf = (strain) => -K * Math.log(1 - Math.min(20.9, Math.max(0, strain)) / MAX);
export const FEEL_X = { easy: 0.85, good: 1, hard: 1.15, fail: 1.2 };

export function hrLoad(mins, avgHr, rest = 55, max = 185) {
  if (!avgHr || !mins || max <= rest) return null;
  const hrr = Math.max(0, Math.min(1, (avgHr - rest) / (max - rest)));
  return mins * hrr * 0.64 * Math.exp(1.92 * hrr) * 0.6;
}

// Relative effort (Korey: "a relative effort after cardio workouts … and adjust a little off that"), like Strava's:
// the heart-rate load of a ride or run (same units as TSS). Next to the power load it says what the workout cost:
// ratio = heart-rate load ÷ power load. `usual` is his own typical ratio for that sport (median of recent ones), so a
// watch that reads high or a max HR set a bit off doesn't skew it — only a change from his normal counts.
// vs > 1.2 → cost more than usual for those watts (tired, hot, or the target's high); vs < 0.85 → cost less (room to push).
export function relativeEffort({ secs, avgHr, powerTss } = {}, { rest = 55, max = 185, usual = null } = {}) {
  const re = hrLoad((secs || 0) / 60, avgHr, rest, max);
  if (re == null || (secs || 0) < 10 * 60) return null;
  const ratio = powerTss ? Math.round((re / powerTss) * 100) / 100 : null;
  // Intensity of the session (IF² = TSS per hour / 100): heart-rate load grows faster than power load as the effort
  // rises, so "usual" must come from sessions of a similar intensity (effortOf in main.js).
  const intensity = powerTss ? Math.round(Math.sqrt(powerTss / (secs / 3600) / 100) * 100) / 100 : null;
  // No baseline yet (fewer than 4 similar sessions): show the score, don't judge it — a watch or max-HR offset
  // would otherwise read as "high" or "low" and nudge the plan.
  const vs = ratio != null && usual ? Math.round((ratio / usual) * 100) / 100 : null;
  const k = ratio == null ? 'hr' : vs == null ? 'new' : vs > 1.2 ? 'high' : vs < 0.85 ? 'low' : 'ok';
  const pct = vs != null ? Math.round(Math.abs(vs - 1) * 100) : 0;
  const text = {
    hr: 'From heart rate only — no power to compare it with.',
    new: 'Forge is still learning your usual heart rate for these watts at this intensity — it starts comparing after a few more like this.',
    high: `Heart rate worked ${pct}% harder than usual for these watts — tired, hot, or the target is a touch high. If it keeps happening Forge eases the next ones a little.`,
    low: `Heart rate stayed ${pct}% lower than usual for these watts — there’s room to push. If it keeps happening Forge nudges the next ones up a little.`,
    ok: 'Heart rate matched the watts like usual — the effort was right where it should be.',
  }[k];
  return { re: Math.round(re), ratio, intensity, vs, k, text };
}

// w: { sport: 'bike'|'run'|'swim'|'strength', secs, powerTss?, effort? (Strava relative effort), avgHr?, sets?, volume?, feel? }
export function workoutLoad(w, { rest = 55, max = 185 } = {}) {
  const mins = (w.secs || 0) / 60;
  const hr = hrLoad(mins, w.avgHr, rest, max);
  let load, how;
  if (w.sport === 'strength') {
    const lift = w.sets ? 1.6 * w.sets + 1.5 * (w.volume || 0) / 1000 : w.volume ? 3.5 * w.volume / 1000 : mins * 0.9;
    load = lift + 0.5 * (hr || 0);
    how = [w.sets ? `${w.sets} sets` : '', w.volume ? `${Math.round(w.volume).toLocaleString()} lb` : '', hr ? 'heart rate' : '', !w.sets && !w.volume ? 'time' : ''].filter(Boolean).join(' + ');
  } else if (w.powerTss && hr) { load = (w.powerTss + hr) / 2; how = 'power + heart rate'; }
  else if (w.powerTss) { load = w.powerTss; how = 'power'; }
  else if (hr) { load = hr; how = 'heart rate'; }
  else if (w.effort) { load = w.effort; how = 'Strava effort'; }
  else if (w.rpe) { load = mins * 0.2 * w.rpe; how = 'time and effort'; }   // session RPE × minutes (Foster), in TSS units
  else { load = mins * (w.sport === 'swim' ? 0.9 : 0.75); how = 'time'; }
  // How it felt scales what was measured: with an effort of 1–10, by the points off what the session should feel like.
  const off = w.rpe && w.exp ? (w.rpe > w.exp[1] ? w.rpe - w.exp[1] : w.rpe < w.exp[0] ? w.rpe - w.exp[0] : 0) : null;
  const x = how === 'time and effort' ? 1 : off != null ? Math.max(0.85, Math.min(1.2, 1 + 0.06 * off)) * (w.feel === 'fail' ? 1.1 : 1) : FEEL_X[w.feel] ?? 1;
  if (w.rpe) how += ` · effort ${w.rpe}`;
  else if (w.feel && FEEL_X[w.feel]) how += ` · felt ${w.feel === 'fail' ? 'too much' : w.feel === 'easy' ? 'easy' : w.feel}`;
  return { load: Math.round(load * x * 10) / 10, how };
}

// Today's target. planned = the day's planned load (calendar items, done or not), readiness = { score, status, ill }.
// Readiness pushes (Korey: "I need to be pushed"): green → 10% past the plan, amber → 95%, red → 80%; only possible
// illness or a score under 35 caps the day at an easy 8. The band is ±1 around the middle.
// base = a usual day's everyday movement (load from active calories outside workouts), which now counts in the strain
// too — so the target adds it on top of the plan.
export function target({ planned = 0, readiness = null, base = 0 } = {}) {
  const r = readiness || {};
  const sick = !!r.ill || (r.score != null && r.score < 35);
  let mid, why;
  if (planned <= 0) {
    mid = Math.max(sick ? 4 : 6, sick ? 0 : strainOf(base));
    why = sick ? 'Rest day and your body’s run down — gentle movement only.' : 'Rest day — walk, stretch, easy movement.';
  } else if (sick) {
    mid = Math.min(8, strainOf(planned + base));
    why = r.ill ? 'Possible illness — keep today light whatever the plan says.' : (r.manual ? `${r.tag} — keep today light.` : `Readiness ${r.score} is very low — keep today light.`);
  } else {
    const f = r.status === 'green' ? 1.1 : r.status === 'amber' ? 0.95 : r.status === 'red' ? 0.8 : 1;
    mid = strainOf(planned * f + base);
    why = r.status === 'green' ? `${r.tag || `Readiness ${r.score}`} — ready to push: 10% past today’s plan.`
      : r.status === 'amber' ? `${r.tag || `Readiness ${r.score}`} — middling: about today’s plan.`
      : r.status === 'red' ? `${r.tag || `Readiness ${r.score}`} — low: today’s plan at the easy end.`
      : 'Today’s plan (no readiness reading yet).';
  }
  const lo = Math.max(0, Math.round((mid - 1) * 10) / 10), hi = Math.min(MAX, Math.round((mid + 1) * 10) / 10);
  return { lo, hi, mid: Math.round(mid * 10) / 10, why };
}

// Where the day stands: strain so far vs the target band.
export function standing(strain, t) {
  if (strain < t.lo) {
    const need = Math.max(0, loadOf(t.lo) - loadOf(strain));
    return { state: 'under', text: `${(t.lo - strain).toFixed(1)} to reach your target`, need: Math.round(need) };
  }
  if (strain <= t.hi) return { state: 'in', text: 'In your target — good day’s work', need: 0 };
  return { state: 'over', text: strain - t.hi > 2 ? 'Well past target — keep the rest of today easy and sleep well' : 'Just past target — that’s fine, recover tonight', need: 0 };
}

// The whole day: workouts → loads, strain, target, standing. `extra` = rows that already carry their load (everyday
// movement from active calories, stress — js/stress.js), added in time order like workouts.
export function day({ workouts = [], planned = 0, readiness = null, rest = 55, max = 185, extra = [], base = 0 } = {}) {
  const rows = [...workouts.map((w) => ({ ...w, ...workoutLoad(w, { rest, max }) })), ...extra.filter((x) => x.load > 0).map((x) => ({ ...x, extra: true }))];
  let run = 0;
  for (const r of rows.sort((a, b) => a.at - b.at)) { const before = strainOf(run); run += r.load; r.adds = Math.round((strainOf(run) - before) * 10) / 10; }
  const strain = strainOf(run);
  const t = target({ planned, readiness, base });
  return { strain, load: Math.round(run), target: t, standing: standing(strain, t), rows };
}

// Where today ends if what's left is done (Korey: "how to fill up my strain target if today's workouts don't get me there"): load so far,
// left = the workouts still to do, move = the everyday movement still to come. need / want / room = load to the bottom, middle and top of the target.
export function reach({ load = 0, left = 0, move = 0, target: t }) {
  const end = load + left + move, strain = strainOf(end), to = (v) => Math.max(0, loadOf(v) - end);
  return { end, strain, short: strain < t.lo - 0.25, gap: Math.max(0, Math.round((t.lo - strain) * 10) / 10), need: to(t.lo), want: to(t.mid), room: to(t.hi) };
}
// Of a list of { load }: the smallest that gets into the target without going over the top, else the one that comes closest from below.
export function pickFill(list, r) {
  const l = [...list].sort((a, b) => a.load - b.load), hit = l.find((x) => x.load >= r.need && x.load <= Math.max(r.room, r.need * 1.15));
  return hit || l.filter((x) => x.load <= r.room).pop() || null;
}
// What it adds, and where the day ends with it.
export const withFill = (r, load) => { const to = strainOf(r.end + load); return { adds: Math.round((to - r.strain) * 10) / 10, to, there: r.end + load >= r.need + r.end - 0.5 }; };
// His own strength sessions as load a minute (the plan's guess is high for short ones): the middle of the last 8, three at least.
export function liftRate(list) {
  const v = list.filter((x) => x.secs >= 900 && x.load > 0).slice(-8).map((x) => x.load / (x.secs / 60)).sort((a, b) => a - b);
  return v.length < 3 ? null : Math.max(0.4, Math.min(1.6, v[Math.floor(v.length / 2)]));
}

// ---------------------------------------------------------------- days on target
// A day's record { s, lo, hi, rest }: strain, the target it had, and whether it was a day to rest (nothing planned, or run down). Resting on a rest day
// is on target; a training day is from the bottom of the target up to 2 over the top. Well past it is not: more isn't better.
export function dayState(r) {
  if (!r || r.race || r.s == null || r.hi == null) return null;      // (a race has no target)
  if (r.rest) return r.s <= r.hi + 0.05 ? 'hit' : 'over';
  return r.s < r.lo - 0.05 ? 'under' : r.s <= r.hi + 2 ? 'hit' : 'over';
}
// Over a list of dates: { hit, of } of the days with a record. Past it counts as reached (the wolf howls then too). Today counts once it is reached (the wolf howls: `reached`), not while
// it is still being trained, nor a day off he rests on.
export function tally(rec, dates, today, reached = null) {
  let hit = 0, of = 0;
  for (const d of dates) { const k = dayState(rec[d]); if (!k || d > today || (d === today && !(reached ?? (k !== 'under' && !rec[d].rest)))) continue; of++; if (k !== 'under') hit++; }
  return { hit, of };
}
// The climb: n columns up to where the target starts. Each is 'ice' (done), 'mid' (what today's workouts still bring) or '' (the gap).
export const climb = (s, to, lo, n = 16) => Array.from({ length: n }, (_, i) => { const v = lo * (i + 1) / n - 0.05; return { at: i / (n - 1), lit: s >= v ? 'ice' : to >= v ? 'mid' : '' }; });
