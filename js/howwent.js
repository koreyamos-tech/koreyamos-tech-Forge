// "How it went" after a ride or run (Korey, Dec 2026: "a description after run and cycle of analysis and how it matches
// my rating of them if hard is hard then that's ok"). Pure, no page code: `node tests/howwent.test.mjs`.
//
//   analyse(x) → what the session was meant to feel like (`intended`: easy / mod / hard), how hard the numbers say it
//   was (`measured`), a short description (`text`), and — once the feel answer is in — how the answer lines up with
//   the numbers (`match`, `matchText`) and the vote it casts in T.feedbackBias (`vote`).
//   voteOf(f) → that vote for a saved feedback entry (−1…+1; feedbackBias sums them, 3 agreeing before anything moves).
//
// The vote is relative to what the workout was for: "Hard" on a threshold or VO2 session where the numbers held up is
// what it should feel like (no vote), on a tempo / race-pace session it's half a vote toward easing, on an easy one
// (or whenever the numbers say it was a struggle) a full vote, as before. "Good" on a hard session that went well is
// half a vote toward pushing — small, because Korey wants "no major jumps either direction until consistently built
// by feedback and other data". Too easy and Couldn't finish score as they always have.

// ---------------------------------------------------------------- how entries scored before (and still do)
// Entries saved before this (no `int`) and every Too easy / Couldn't finish answer: the feel, plus — for runs —
// compliance and drift (runAdj), plus relative effort (effortAdj). Up if ≥ 0.5, down if ≤ −0.25.
export const FEEL_SCORE = { easy: 1, good: 0.25, hard: -0.5, fail: -1 };
// Runs recorded by Forge (watch or phone) also carry how they went against the power target (±8%) and heart-rate
// drift. Under target a lot = it was too hard to hold; big drift = the effort cost more and more (too long or too
// hard); steady and on target = room to push.
export function runAdj(f) {
  if (f.sport !== 'run') return 0;
  let a = 0;
  if (f.comp != null) {
    // The band is ±8% (was ±15%): a tighter band leaves fewer seconds on target, so the bars sit lower.
    if (f.comp < 50 && (f.under || 0) > (f.over || 0)) a -= 0.5;
    else if (f.comp >= 75) a += 0.15;
  }
  if (f.drift != null) { if (f.drift > 8) a -= 0.35; else if (f.drift < 3) a += 0.1; }
  return a;
}
// Relative effort (strain.relativeEffort): heart rate vs the watts, against his usual. Small on purpose — it tips a
// workout's vote (a "Good" that cost much more than usual counts as hard-ish), and feedbackBias still needs 3 agreeing.
export function effortAdj(f) {
  if (f.reVs == null || (f.sport !== 'bike' && f.sport !== 'run')) return 0;
  if (f.reVs > 1.2) return -0.5;
  if (f.reVs < 0.85) return 0.3;
  return 0;
}
export function legacyVote(f) {
  if (FEEL_SCORE[f?.feel] == null) return 0;
  const s = FEEL_SCORE[f.feel] + runAdj(f) + effortAdj(f);
  return s >= 0.5 ? 1 : s <= -0.25 ? -1 : 0;
}

// ---------------------------------------------------------------- what it was meant to be
const CAT_INT = { Recovery: 'easy', Endurance: 'easy', Tempo: 'mod', 'Sweet Spot': 'mod', Threshold: 'hard', VO2: 'hard', 'VO2 Max': 'hard', VO2max: 'hard', Anaerobic: 'hard', Test: 'hard' };
// Plan roles (js/plan.js ROLE_NAME) when the workout itself isn't known. A quality ride (Q) can be anything from tempo
// to VO2, so it goes by the numbers.
const ROLE_INT = { R: 'easy', E: 'easy', L: 'easy', runE: 'easy', runL: 'easy', runQ: 'mod', brickB: 'mod', brickR: 'mod', runI: 'hard' };
export const INT_WORD = { easy: 'easy / steady', mod: 'moderately hard', hard: 'hard' };

// How hard it was by intensity: power against FTP (rides, normalized power) or CP (runs, average power), else
// average heart rate as a share of max. Whole-session numbers (warm-up and recoveries included), so the cut-offs sit
// below the zones themselves: rides < 0.76 easy, < 0.86 moderate; runs < 82% CP easy (steady runs sit at 75–82%),
// < 90% moderate; heart rate < 80% of max easy, < 87% moderate.
export function measuredInt({ sport, power, ref, IF, avgHr, hrMax } = {}) {
  const x = power && ref ? power / ref : sport !== 'run' && IF ? IF : null;
  if (x) {
    const [a, b] = sport === 'run' ? [0.82, 0.9] : [0.76, 0.86];
    return { int: x < a ? 'easy' : x < b ? 'mod' : 'hard', x: Math.round(x * 100) / 100, from: 'power' };
  }
  if (avgHr && hrMax) {
    const p = avgHr / hrMax;
    return { int: p < 0.8 ? 'easy' : p < 0.87 ? 'mod' : 'hard', x: Math.round(p * 100) / 100, from: 'heart rate' };
  }
  return null;
}

// What the numbers say about how it went: a struggle (stopped early, turned the intensity down, mostly under target —
// a point each; heart-rate drift over 8% — half a point), cost more than usual (heart rate > 1.2× his usual for the
// watts), light (heart rate < 0.85× usual, or on target ≥ 75% with drift under 3%), or ok. null = nothing measured.
export function numbersOf({ comp = null, under = null, over = null, drift = null, reVs = null, done = null, lowered = null, room = null } = {}) {
  const flags = [];
  let pts = 0;
  if (done != null && done < 0.9) { pts += 1; flags.push('early'); }
  if (lowered != null && lowered < 97) { pts += 1; flags.push('lowered'); }
  if (comp != null && comp < 50 && (under || 0) > (over || 0)) { pts += 1; flags.push('under'); }
  if (drift != null && drift > 8) { pts += 0.5; flags.push('drift'); }
  if (comp == null && drift == null && reVs == null && done == null && lowered == null && room == null) return { how: null, pts, flags };
  if (pts) return { how: 'struggle', pts, flags };
  // Work intervals 10+ beats below the usual cost of that power (js/runpush.js): light, whatever the whole-run average says.
  if (room != null && room >= 10) return { how: 'light', pts, flags: [...flags, 'room'] };
  if (reVs != null && reVs > 1.2) return { how: 'costly', pts, flags };
  const light = (reVs != null && reVs < 0.85) || (comp != null && comp >= 75 && drift != null && drift < 3);
  return { how: light ? 'light' : 'ok', pts, flags };
}

// ---------------------------------------------------------------- the vote a feedback entry casts
// f: a settings.fb entry — { sport, feel, int?, comp?, under?, over?, drift?, reVs?, done?, lowered? }.
export function voteOf(f) {
  if (!f || FEEL_SCORE[f.feel] == null) return 0;
  if (!f.int || f.feel === 'fail' || (f.sport !== 'bike' && f.sport !== 'run')) return legacyVote(f);
  const n = numbersOf(f);
  // Too easy as always — except when the numbers say it was a struggle (likely a wrong target): no vote either way.
  if (f.feel === 'easy') return n.how === 'struggle' ? 0 : legacyVote(f);
  if (f.feel === 'good') {
    if (n.how === 'struggle') return n.pts >= 1 ? -1 : -0.5;
    if (n.how === 'costly') return -1;
    if (n.how === 'light') return 1;
    return f.int === 'hard' ? 0.5 : 0;
  }
  // Hard
  if (n.how === 'struggle' || f.int === 'easy') return -1;
  if (n.how === 'costly') return f.int === 'hard' ? -0.5 : -1;
  // A 9 or 10 of 10 (js/effort.js) is more than intervals should take — a test aside, which is meant to be that.
  return f.int === 'hard' ? (f.rpe >= 9 && !f.test ? -0.5 : 0) : -0.5;
}

// ---------------------------------------------------------------- words
const FEEL_WORD = { easy: 'Too easy', good: 'Good', hard: 'Hard', fail: 'Couldn’t finish' };
const KIND = {
  Recovery: { bike: 'a recovery spin', run: 'an easy recovery run' },
  Endurance: { bike: 'an endurance ride', run: 'an easy run' },
  Tempo: { bike: 'a tempo ride', run: 'a tempo run' },
  'Sweet Spot': { bike: 'a sweet spot ride', run: 'a sweet spot run' },
  Threshold: { bike: 'a threshold session', run: 'a threshold session' },
  VO2: { bike: 'a VO2 session', run: 'a VO2 session' }, 'VO2 Max': { bike: 'a VO2 session', run: 'a VO2 session' }, VO2max: { bike: 'a VO2 session', run: 'a VO2 session' },
  Anaerobic: { bike: 'a short all-out interval session', run: 'a short all-out interval session' },
  Test: { bike: 'a test', run: 'a test' },
};
const BY_INT = { easy: 'an easy', mod: 'a moderately hard', hard: 'a hard' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const dur = (secs) => { const m = Math.round((secs || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}` : `${m} min`; };
const pctOff = (v) => Math.round(Math.abs(v - 1) * 100);

// What Forge does with this answer, in a few words (st = the sport's tally after it: { net, bias }).
function effectWords(v, st, sport, feel) {
  const noun = sport === 'run' ? 'runs' : 'rides';
  if (feel === 'fail') return st?.bias < 0 ? `upcoming ${noun} ease a little straight away` : `if it repeats, upcoming ${noun} ease`;
  if (v < 0 && st?.bias < 0) return `with the others lately, upcoming ${noun} now ease a little`;
  if (v <= -1) return `if it repeats, upcoming ${noun} ease`;
  if (v < 0) return 'nothing changes unless it keeps happening';
  if (v > 0 && st?.bias > 0) return `with the others lately, the next ${noun} step up a little`;
  if (v >= 1) {
    const need = st ? Math.ceil(3 - st.net - 1e-9) : 3;
    return need <= 1 ? 'one more like this and the next ones step up' : need === 2 ? 'two more like this and the next ones step up' : 'a few more like this and the next ones step up';
  }
  if (v > 0) return 'it builds over a few sessions';
  return 'nothing changes';
}

// x: { sport: 'bike'|'run', cat?/zone? (the workout's zone), role? (plan role), test?, secs, comp, under, over, drift,
//      avgHr, hrMax, power (NP for rides, average for runs), ref (FTP / CP), IF?, range? [lo, hi] W, re?, reVs?,
//      done? (share of the workout done), lowered? (intensity % if turned down), feel?, feelLabel?, state? { net, bias },
//      levels? (a zone ride whose rating also moved its level — shown next to it, so "nothing else changes"),
//      notCompleted? (feel 'fail' set by the zone-ride level rules, not by his answer — feelLabel is the rating he gave) }
export function analyse(x = {}) {
  const sport = x.sport === 'run' ? 'run' : 'bike';
  if (x.rep?.misread) x = { ...x, reVs: null, drift: null, avgHr: null };   // the watch misread the heart rate: none of it counts
  const m = measuredInt({ ...x, sport });
  const cat = x.cat || x.zone || null;
  let intended = CAT_INT[cat] || (x.test ? 'hard' : null), from = intended ? 'workout' : null;
  if (!intended && ROLE_INT[x.role]) { intended = ROLE_INT[x.role]; from = 'plan'; }
  if (!intended && x.role === 'Q') { intended = m?.int === 'hard' ? 'hard' : 'mod'; from = 'plan'; }
  if (!intended && m) { intended = m.int; from = m.from; }
  const rep = x.rep || null;
  const n = numbersOf({ ...x, room: rep?.room ?? null });
  const known = !!KIND[cat] || (x.test && 'Test');
  const kind = (x.race ? 'a race' : KIND[cat]?.[sport]) || (x.test ? 'a test' : intended ? `${BY_INT[intended]} ${sport === 'run' ? 'run' : 'ride'}` : `a ${sport === 'run' ? 'run' : 'ride'}`);
  const LV = ['easy', 'mod', 'hard', 'max'];
  const li = m ? LV.indexOf(m.int) + (n.how === 'struggle' || n.how === 'costly' ? 1 : n.how === 'light' ? -1 : 0) : null;
  const measured = { int: m?.int || null, x: m?.x ?? null, from: m?.from || null, how: n.how, flags: n.flags, level: li != null ? LV[Math.max(0, Math.min(3, li))] : null };

  // ---- the description: what it was, then how it went in numbers
  const { comp = null, under = null, over = null, drift = null, reVs = null, done = null, lowered = null } = x;
  const refName = sport === 'run' ? 'CP' : 'FTP';
  const lines = [];
  const what = `${cap(known ? kind.replace(/^(a|an) /, '') : sport === 'run' ? 'run' : 'ride')}: ${dur(x.secs)}`
    + (x.power ? ` at ${Math.round(x.power)} W${x.ref ? ` (${Math.round(x.power / x.ref * 100)}% of your ${refName})` : ''}` : '')
    + (x.avgHr ? `, average heart rate ${x.avgHr} bpm` : '')
    + (!known && m ? ` — ${m.int === 'easy' ? 'an easy' : m.int === 'mod' ? 'a moderate' : 'a hard'} effort${m.from === 'heart rate' ? ' by heart rate' : ''}` : '');
  lines.push(what + '.');
  // What the work itself cost: the average above has the warm-up and the easy jogs in it.
  if (rep) lines.push(`Work intervals: ${rep.p} W (${rep.pct}% of CP) at ${rep.hr} bpm once settled${rep.misread ? ` — ${rep.misread} beats below your usual for that power, too far to be real: the watch likely misread it, so it doesn’t count` : rep.room >= 10 ? ` — about ${rep.room} beats below what that power usually costs, so there’s room to push` : rep.room <= -10 ? ` — about ${-rep.room} beats above what that power usually costs` : ' — about what that power should cost'}.`);
  const parts = [];
  const under_ = n.flags.includes('under');
  if (comp != null) {
    const rng = x.range && x.range[0] && x.range[1] ? ` in the ${Math.round(x.range[0])}–${Math.round(x.range[1])} W range` : ' on target';
    if (under_) parts.push(`held${rng} only ${comp}% of the time, mostly under`);
    else if ((over || 0) >= 50 && comp < 75) parts.push(`above target ${over}% of the time`);
    else parts.push(`held${rng} ${comp}% of the time`);
  }
  if (drift != null) parts.push(drift <= 1 ? `heart rate held steady (drift ${drift}%)` : `heart rate drifted ${drift}%`);
  if (parts.length) {
    const verdict = n.how === 'struggle'
      ? (under_ ? 'the target was a stretch today' : n.flags.includes('drift') ? 'it cost more and more as it went on' : 'a tough one')
      : n.how === 'costly' ? 'it cost more than usual' : n.how === 'light' ? 'well in control' : drift != null && drift <= 5 ? 'steady' : 'solid';
    lines.push(`${cap(parts.join(', '))} — ${verdict}.`);
  }
  const extra = [];
  if (done != null && done < 0.9) extra.push(`Stopped at ${Math.round(done * 100)}% of the workout.`);
  if (lowered != null && lowered < 97) extra.push(`Intensity turned down to ${lowered}%.`);
  if (reVs != null && reVs >= 1.1) extra.push(`Heart rate ran ${pctOff(reVs)}% higher than usual for these watts.`);
  else if (reVs != null && reVs <= 0.9) extra.push(`Heart rate ran ${pctOff(reVs)}% lower than usual for these watts — room in hand.`);
  if (n.flags.includes('drift')) extra.push('Heat, fuel or the length for your current fitness are the usual causes.');
  else if ((over || 0) >= 50 && comp != null && comp < 75) extra.push('Hold back to the range — going harder doesn’t build the engine faster and costs the next session.');
  else if (under_ && sport === 'run') extra.push('If that was effort, not the treadmill speed, the target is a stretch right now.');
  lines.push(...extra.slice(0, Math.max(0, (rep ? 5 : 4) - lines.length)));
  const text = lines.join(' ');

  const out = { intended, intendedFrom: from, kind, measured, text, match: null, matchText: null, vote: null };
  if (!x.feel || x.feel === 'skip' || !FEEL_WORD[x.feel]) return out;

  // ---- how the answer lines up with the numbers
  const allOut = !!x.test || !!x.race || cat === 'Test';   // meant to be a 9 or 10
  const feel = x.feel, L = x.feelLabel || FEEL_WORD[feel], same = x.levels ? 'nothing else changes' : 'nothing changes';
  const vote = voteOf({ sport, feel, int: intended, comp, under, over, drift, reVs, done, lowered, room: rep?.room ?? null, rpe: x.rpe ?? null, test: allOut });
  const eff = effectWords(vote, x.state, sport, feel);
  const onT = comp != null && comp >= 75, steady = drift != null && drift <= 5, lowHr = reVs != null && reVs <= 0.9;
  const cheap = rep?.room >= 10;
  const goodList = [onT && 'on target', steady && 'steady heart rate', lowHr && `heart rate ${pctOff(reVs)}% lower than usual for the watts`].filter(Boolean);
  const goodClause = cheap ? `the work intervals settled at only ${rep.hr} bpm` : onT && steady ? 'you held target with steady heart rate' : onT ? 'you held target' : steady ? 'heart rate stayed steady'
    : lowHr ? `heart rate ran ${pctOff(reVs)}% lower than usual for the watts` : done != null && done >= 0.9 ? 'you finished it' : '';
  const bad = (() => {
    const b = [];
    if (under_) b.push(`you held only ${comp}% of target`);
    if (n.flags.includes('early')) b.push(`you stopped at ${Math.round(done * 100)}% of the workout`);
    if (n.flags.includes('lowered')) b.push(`you turned the intensity down to ${lowered}%`);
    if (n.flags.includes('drift')) return b.length ? `${b.join(' and ')} with big drift (${drift}%)` : `heart rate drifted ${drift}%`;
    return b.join(' and ');
  })();
  const hrUp = reVs != null && reVs >= 1.1 ? `heart rate ran ${pctOff(reVs)}% higher than usual for the watts` : '';
  let match, mt;
  if (feel === 'fail' && x.notCompleted) {
    // A zone ride the level rules counted as not completed (finished, but under 70% in the zone, stopped before 90% or
    // turned down) — he didn't say he couldn't finish, so say what counted it.
    const why = [done != null && done < 0.9 && `you stopped at ${Math.round(done * 100)}% of the workout`,
      comp != null && comp < 70 && `in the zone only ${comp}% of the work`, lowered != null && lowered < 97 && `you turned the intensity down to ${lowered}%`].filter(Boolean);
    match = 'struggle';
    mt = `${x.feelLabel ? `You said ${L}, but it` : 'It'} counts as not completed${why.length ? ` — ${why.join(' and ')}` : ''}, so ${eff}.`;
  } else if (feel === 'fail') {
    match = n.how === 'struggle' ? 'struggle' : (n.how === 'ok' || n.how === 'light') ? 'harder' : 'agree';
    mt = `You couldn’t finish${bad ? ` — ${bad}` : ''}. That happens now and then; ${eff}.`;
  } else if (n.how === 'struggle') {
    match = 'struggle';
    if (feel === 'hard') mt = `You said ${L} and the numbers agree it was a struggle — ${bad}. Counted toward easing; ${eff}.`;
    else if (feel === 'good') mt = `You said ${L}, but ${bad} — Forge counts the numbers too, so this leans toward easing${vote > -1 ? ' a little' : ''}; ${eff}.`;
    else mt = `You said ${L}, but the numbers say it was a struggle — ${bad}. Worth checking the target was right (trainer mode, treadmill speed); this one doesn’t move your workouts either way.`;
  } else if (feel === 'hard') {
    if (intended === 'hard') {
      match = 'agree';
      mt = n.how === 'costly'
        ? `You said ${L} on ${kind} — it should feel hard, but ${hrUp}, so it counts a little toward easing; ${eff}.`
        : x.rpe >= 9 && !allOut ? `You said ${L} on ${kind}${goodClause ? ` where ${goodClause}` : ''}. That’s more than it should take (about 7 or 8), so it leans a little toward easing; ${eff}.`
        : `You said ${L} and it was ${kind}${goodClause ? ` where ${goodClause}` : ''} — that’s what a hard session should feel like. On plan; ${same}.`;
    } else if (intended === 'mod') {
      match = n.how === 'costly' ? 'agree' : 'harder';
      mt = n.how === 'costly'
        ? `You said ${L} on ${kind}, and ${hrUp} — counted as a sign of fatigue; ${eff}.`
        : `You said ${L} on ${kind}${goodClause ? ` where ${goodClause}` : ''} — that should feel comfortably hard, not hard, so it leans a little toward easing; ${eff}.`;
    } else if (!intended) {
      // Nothing says what it was for (no zone, plan role, power or heart rate): no judgement on the answer.
      match = 'agree';
      mt = `You said ${L} — with no target, power or heart rate to check it against, Forge goes by your answer alone; ${eff}.`;
    } else {
      match = hrUp ? 'agree' : 'harder';
      mt = hrUp
        ? `You said ${L} on ${kind}, and your ${hrUp.replace(/^heart rate ran/, 'heart rate was')} — counted as a real sign of fatigue; ${eff}.`
        : `You said ${L} on ${kind}${goodClause ? `, though ${goodClause}` : ''} — an easy session shouldn’t feel hard, so Forge counts it as a sign of fatigue; ${eff}.`;
    }
  } else if (feel === 'good') {
    if (n.how === 'costly') {
      match = 'easier';
      mt = `You said ${L}, but ${hrUp} — Forge counts that too, so this leans toward easing a little; ${eff}.`;
    } else if (n.how === 'light') {
      match = 'agree';
      mt = `You said ${L} and ${goodClause} — there’s room to push; ${eff}.`;
    } else if (intended === 'hard') {
      match = 'agree';
      mt = `You said ${L} on ${kind}${goodClause ? ` and ${goodClause}` : ''} — you handled it well. A small nod toward pushing; ${eff}.`;
    } else {
      match = 'agree';
      mt = n.how ? `You said ${L} and the numbers agree${goodList.length ? ` (${goodList.join(', ')})` : ''} — right where it should be. ${cap(same)}.`
        : `You said ${L} — there’s no target or heart-rate drift to check that against. ${cap(same)}.`;
    }
  } else {   // Too easy
    if (n.how === 'costly') { match = 'easier'; mt = `You said ${L}, but ${hrUp}; ${eff}.`; }
    else { match = 'agree'; mt = n.how ? `You said ${L} and the numbers agree${goodList.length ? ` (${goodList.join(', ')})` : ''} — ${eff}.` : `You said ${L} — ${eff}.`; }
  }
  return { ...out, match, matchText: mt, vote };
}

export const MATCH_WORD = { agree: 'Matches the numbers', harder: 'Felt harder than the numbers', easier: 'Felt easier than the numbers', struggle: 'The numbers say it was a struggle' };
