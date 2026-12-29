// A week made from someone's own answers (Dec 29 2026; Korey: "Where the user could focus on strength or cardio and
// have selections for what type of cardio"): the focus, the kinds of cardio, how many days, which days are always off. Korey's own
// plans (races, fitness blocks, offshore) don't use any of this. Pure: no DOM, no clock.
//
// plan.mix = { focus: 'strength' | 'cardio' | 'both', cardio: ['run', 'row', 'bike', 'swim'], days, off: [weekday, Mon = 0], min, long, out,
//   week: 7 lists of slots }. The slots are the plan's own (plan.js): S:lower …, Q / E / L rides, runI / runE / runL, rowQ / rowE / rowL,
//   swimQ / swim / swimL. Its cardio is done away from Forge (a Peloton class, a run with another watch): `eff:<sport>:<level>:auto`.
export const CARDIO = { run: { hard: 'runI', easy: 'runE', long: 'runL' }, bike: { hard: 'Q', easy: 'E', long: 'L' }, row: { hard: 'rowQ', easy: 'rowE', long: 'rowL' }, swim: { hard: 'swimQ', easy: 'swim', long: 'swimL' } };
export const SPORT_NAME = { run: 'Run', bike: 'Ride', row: 'Row', swim: 'Swim' };
const HARD = ['runI', 'Q', 'rowQ', 'swimQ'], LONG = ['runL', 'L', 'rowL', 'swimL'];
export const isMix = (plan) => plan?.raceType === 'own' && Array.isArray(plan.mix?.week);
export const levelOf = (slot) => (HARD.includes(slot) ? 'hard' : LONG.includes(slot) ? 'long' : 'easy');
export const strengthDays = (mix) => (mix?.week || []).flat().filter((s) => s.startsWith('S:')).length;

// How many of each a week, by focus and days.
export function countsFor({ focus = 'both', days = 5 }) {
  const d = Math.max(2, Math.min(7, days));
  if (focus === 'strength') return { s: Math.min(5, Math.max(2, d - 1)), c: Math.min(3, Math.max(1, d - 2)) };
  if (focus === 'cardio') return { s: d >= 3 ? 2 : 1, c: Math.min(6, d) };
  return { s: Math.min(4, Math.max(2, Math.round(d * 0.6))), c: Math.min(6, Math.max(2, d - 1)) };
}
// The strength days, in the order they matter: legs, pull, push, legs again, …
const STR = [[], ['lower'], ['lower', 'upper'], ['lower', 'upper', 'upper2'], ['lower', 'upper', 'lower2', 'upper2'], ['lower', 'upper', 'lower2', 'upper2', 'upper']];
// The cardio sessions: at most two hard ones (one with strength first), one long, the rest easy; every kind chosen gets its turn.
function cardioFor({ focus, cardio, out }, n) {
  const kinds = cardio?.length ? cardio : ['run'], hard = focus === 'strength' ? (n >= 2 ? 1 : 0) : n >= 4 ? 2 : n >= 2 ? 1 : 0, long = n >= 3 ? 1 : 0, l = [];
  const longKind = kinds.includes('run') && out !== false ? 'run' : kinds[0], k0 = kinds.indexOf(longKind);
  if (long) l.push(CARDIO[longKind].long);
  const turn = [...kinds.slice(k0 + 1), ...kinds.slice(0, k0 + 1)];
  // Hard: running first when it's there (the most to gain), then what's left; easy: what has no session yet.
  // (As many sessions as kinds: each kind once.)
  const hardKinds = n <= kinds.length ? turn : [...(kinds.includes('run') ? ['run'] : []), ...(kinds.includes('bike') ? ['bike'] : []), ...turn.filter((k) => k !== 'run' && k !== 'bike')];
  for (let i = 0; i < hard; i++) l.push(CARDIO[hardKinds[i % hardKinds.length]].hard);
  const used = new Set(l.map(kindOf)), rest = [...turn.filter((k) => !used.has(k)), ...turn];
  for (let i = 0; l.length < n; i++) l.push(CARDIO[rest[i % rest.length]].easy);
  return l;
}
export const kindOf = (slot) => (slot.startsWith('row') ? 'row' : slot.startsWith('swim') ? 'swim' : slot === 'Q' || slot === 'E' || slot === 'L' ? 'bike' : 'run');

// Weeks picked by hand for a set of answers. The first is the one Korey saw and said yes to: hard run Tuesday, legs the
// day after it, the hard ride on Sunday with Monday's rest between the two, Friday spare.
const PICKED = { 'both/bike,row,run/5/0': [[], ['runI'], ['S:lower'], ['rowE', 'S:upper'], [], ['runL'], ['Q', 'S:upper2']] };

// The week: every way of putting the sessions on the days is scored. Never on a day that's always off; the spare days (more free
// days than training days) stay empty, one in the middle of the week if possible: that's where missed and moved sessions go.
export function buildWeek(mix) {
  const known = PICKED[[mix.focus, [...(mix.cardio || [])].sort().join(), mix.days, (mix.off || []).join()].join('/')]; if (known && mix.out !== false) return known.map((d) => [...d]);
  const off = mix.off || [], free = [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.includes(d)), days = Math.min(mix.days || 5, free.length), { s, c } = countsFor({ ...mix, days }), str = STR[Math.min(s, days, 5)], car = cardioFor(mix, Math.min(c, days));
  let best = null;
  const near = (a, b) => { const d = Math.abs(a - b); return d === 1 || d === 6; }, before = (a, b) => (b - a + 7) % 7 === 1;
  for (const on of choose(free, days)) for (const cd of perms(on, car.length)) {
    const at = {}; car.forEach((x, i) => (at[cd[i]] = x));
    let t = 0;
    const hard = cd.filter((_, i) => levelOf(car[i]) === 'hard'), long = cd.find((_, i) => levelOf(car[i]) === 'long');
    if (hard.length === 2) { if (near(hard[0], hard[1])) t += 30; t -= gap(hard[0], hard[1]) * 0.5; }
    if (long != null) { if (long < 5) t += 4; if (long === 6) t += 0.5; for (const h of hard) if (before(long, h)) t += 2.5; else if (before(h, long)) t += 3; }
    // Running days apart from each other.
    const runs = cd.filter((_, i) => kindOf(car[i]) === 'run'); for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) if (near(runs[i], runs[j])) t += 4;
    // Spare days: not the weekend, and in the middle of what's left.
    for (const d of free) if (!on.includes(d)) t += (d >= 5 ? 6 : 0) + (off.some((o) => near(o, d)) ? 2 : 0) + Math.abs(d - 4) * 0.4;
    // Never three days in a row off when it can be helped.
    let run = 0, most = 0; for (let k = 0; k < 14; k++) { run = on.includes(k % 7) ? 0 : run + 1; most = Math.max(most, Math.min(run, 7)); } t += Math.max(0, most - 1) * 4;
    if (best && t - 3 >= best.t) continue;
    for (const sd of perms(on, str.length)) {
      let u = t; const legs = sd.filter((_, i) => str[i].startsWith('lower'));
      if (on.some((d) => !at[d] && !sd.includes(d))) u += 25;                                    // a training day with nothing on it
      for (const l of legs) { for (const h of hard) if (before(l, h)) u += 30; if (long != null && before(l, long)) u += 20; if (at[l] === undefined) u -= 1; else if (levelOf(at[l]) !== 'hard') u += 1; else u += 0.5; }
      if (legs.length === 2 && near(legs[0], legs[1])) u += 30;
      if (long != null && sd.includes(long)) u += 3;
      for (const h of hard) if (sd.includes(h)) u += 0.6;
      // Pull and push apart, legs in the first half of the week.
      const pull = sd[str.indexOf('upper')], push = sd[str.indexOf('upper2')]; if (pull != null && push != null) u -= gap(pull, push) * 0.2;
      if (legs.length) u += Math.max(0, legs[0] - 2) * 0.3;
      u += sd.reduce((a, d, i) => a + d * i * 0.001, 0) + cd.reduce((a, d, i) => a + d * (i + 1) * 0.0001, 0);
      if (!best || u < best.t - 1e-9) best = { t: u, at, sd };
    }
  }
  const week = Array.from({ length: 7 }, (_, d) => (best?.at[d] ? [best.at[d]] : []));
  best?.sd.forEach((d, i) => week[d].push(`S:${str[i]}`));
  return week;
}
const gap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 7 - d); };
function* choose(l, n, i = 0, cur = []) { if (cur.length === n) { yield cur; return; } for (; i < l.length; i++) yield* choose(l, n, i + 1, [...cur, l[i]]); }
function perms(l, n) { const out = [], go = (cur) => { if (cur.length === n) { out.push(cur); return; } for (const x of l) if (!cur.includes(x)) go([...cur, x]); }; go([]); return out; }
export const makeMix = (a) => { const m = { focus: a.focus || 'both', cardio: (a.cardio || ['run']).filter((k) => CARDIO[k]), days: Math.max(2, Math.min(7, a.days || 5)), off: [...new Set(a.off || [])].sort(), min: a.min || 30, long: a.long || 40, out: a.out !== false, peloton: !!a.peloton }; return { ...m, week: buildWeek(m) }; };

// ---------------------------------------------------------------- what one of those sessions is
// Effort in words first (it works on any machine, with any watch), heart rate and pace when they're known. `steps` only draw the graph
// and estimate the load: fractions like every other workout's, never shown as watts.
export const CLASS_MIN = [10, 15, 20, 30, 45, 60];
const m = (x) => Math.round(x * 60);
const EASY_P = { run: 0.76, bike: 0.66, row: 0.66, swim: 0.66 };
export const EFFORT = {
  easy: { rpe: [3, 4], say: 'Easy enough to talk in full sentences the whole time.' },
  long: { rpe: [4, 5], say: 'Slow on purpose. You should still be able to talk at the end.' },
  hard: { rpe: [7, 8], say: 'The hard parts are a few words at a time. The easy parts are really easy.' },
};
const LEVEL_NAME = { easy: 'Easy', long: 'Long', hard: 'Hard' };
export const isEff = (id) => /^eff:/.test(String(id || ''));
// o: { min, long (minutes she started with), week (weeks since the start), bias: { run, bike, row } from how it has felt }
export function minutesFor(sport, level, o = {}) {
  const b = Math.max(-1, Math.min(1, o.bias?.[sport] || 0)), base = o.min || 30;
  if (level !== 'long') { const i = CLASS_MIN.reduce((k, x, j) => (Math.abs(x - base) < Math.abs(CLASS_MIN[k] - base) ? j : k), 0); return CLASS_MIN[Math.max(1, Math.min(CLASS_MIN.length - 1, i + (b >= 0.75 ? 1 : b <= -0.75 ? -1 : 0)))]; }
  // The long one grows a little every week, with an easier fourth week; slower or quicker by how it has felt.
  const onClass = (x) => (o.indoor ? CLASS_MIN.reduce((k, c) => (Math.abs(c - x) < Math.abs(k - x) ? c : k)) : x), w = Math.max(0, o.week || 0), up = w - Math.floor((w + 1) / 4), grow = (o.long || 40) * (1 + Math.min(up, 12) * (0.07 + 0.02 * b));
  return onClass(Math.max(20, Math.min(90, 5 * Math.round((grow * (w % 4 === 3 ? 0.8 : 1)) / 5))));
}
export function resolve(id, o = {}) {
  const [, sport, level, arg] = String(id).split(':'); if (!CARDIO[sport] || !EFFORT[level]) return null;
  const min = +arg > 0 ? Math.min(180, +arg) : minutesFor(sport, level, o), e = EASY_P[sport], steps = [];
  if (level === 'hard') {
    const wu = Math.max(5, Math.round(min * 0.22)), cd = Math.max(3, Math.round(min * 0.12)), body = min - wu - cd, on = body >= 24 ? 3 : 2, n = Math.max(3, Math.round(body / (on + 2)));
    steps.push({ d: m(wu), p: e - 0.12, p2: e, label: 'Warm up' }); for (let i = 0; i < n; i++) steps.push({ d: Math.round((m(body) / n) * (on / (on + 2))), p: 1.03, label: 'Hard' }, { d: Math.round((m(body) / n) * (2 / (on + 2))), p: e - 0.12, label: 'Easy' }); steps.push({ d: m(cd), p: e - 0.12, label: 'Cool down' });
    return pack({ reps: n, on: Math.round(((m(body) / n) * (on / (on + 2))) / 15) * 15 });
  }
  steps.push({ d: m(3), p: e - 0.12, p2: e, label: 'Ease in' }, { d: m(min - 5), p: e, label: LEVEL_NAME[level] }, { d: m(2), p: e - 0.1, label: 'Ease off' });
  return pack({});
  function pack(x) {
    const what = SPORT_NAME[sport].toLowerCase();
    return { id: String(id), generated: true, eff: { level, min, ...x }, sport, cat: LEVEL_NAME[level], name: `${LEVEL_NAME[level]} ${what}`, minutes: min, steps, desc: `${min} minutes. ${EFFORT[level].say}`,
      why: level === 'hard' ? 'A hard one. Hard sessions lift your fitness the most, so the days around them stay easy.' : level === 'long' ? 'The longest one of the week, slow. It builds the engine everything else runs on.' : 'Easy cardio adds fitness without costing the lifting or the hard days.' };
  }
}
// Heart rate and pace for a run with a watch. max = highest heart rate (known, or 208 − 0.7 × age, Tanaka 2001; `about` then).
export function runTargets(level, { hrMax = 0, about = false, pace = null } = {}) {
  const at = (x) => Math.round(hrMax * x), l = [];
  if (hrMax > 0) l.push(level === 'hard' ? `Heart rate ${about ? 'about ' : ''}${at(0.85)} to ${at(0.92)} by the end of the hard parts` : `Heart rate under ${about ? 'about ' : ''}${at(level === 'long' ? 0.77 : 0.75)}`);
  if (pace && level !== 'hard') l.push(`About ${clock(pace * 0.98)} to ${clock(pace * 1.05)} a mile, whatever keeps it easy`);
  return l;
}
export const clock = (s) => { const x = Math.round(s / 5) * 5; return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
// Her own easy pace, seconds a mile: the middle of her easy runs outside in the last six weeks (two at least, by heart rate where it's known).
export function easyPace(acts, { hrMax = 0, now = Date.now() } = {}) {
  const l = acts.filter((a) => a.sport === 'run' && now - a.startedAt < 42 * 864e5 && a.summary?.distance > 2000 && a.summary.secs > 900 && !/peloton/i.test(`${a.summary.device || ''} ${a.name || ''}`) && (!hrMax || !a.summary.avgHr || a.summary.avgHr <= hrMax * 0.8))
    .map((a) => a.summary.secs / (a.summary.distance / 1609.344)).filter((x) => x > 300 && x < 1500).sort((a, b) => a - b);
  return l.length < 2 ? null : Math.round(l.length % 2 ? l[(l.length - 1) / 2] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2);
}

// ---------------------------------------------------------------- Peloton: what to look for, and the classes she saved
// No sign-in with Peloton: its terms don't allow giving the password to other apps. She pastes a class's link once.
export const LOOK = { run: { easy: ['Endurance', 'Recovery', 'Walk + Run'], hard: ['Intervals', 'Hills', 'Tempo'], long: ['Endurance'] }, bike: { easy: ['Low Impact', 'Recovery', 'Endurance'], hard: ['Intervals', 'HIIT & Hills', 'Climb'], long: ['Endurance', 'Low Impact'] }, row: { easy: ['Endurance', 'Form', 'Low Impact'], hard: ['Intervals', 'HIIT'], long: ['Endurance'] } };
const WORDS = [['row', /\brow(ing)?\b/i], ['run', /\b(run(ning)?|tread|walk)\b/i], ['bike', /\b(rid(e|ing)|bike|cycling|spin)\b/i]];
const HARDW = /interval|hiit|climb|hill|tempo|tabata|speed|power zone max|\bpz ?max\b|sweat/i, EASYW = /low impact|recovery|cool ?down|warm ?up|form\b|beginner|endurance|walk|scenic/i;
export function parseClass(text) {
  const t = String(text || '').trim(), raw = t.match(/https?:\/\/[^\s"'<>]+/i)?.[0]; let url = null;
  try { const u = new URL(raw); if (u.protocol === 'https:' && /(^|\.)onepeloton\.(com|co\.uk|ca|de|com\.au)$/i.test(u.hostname)) url = u.href; } catch (e) {}
  if (!url) return null;
  const words = `${t.replace(raw, ' ')} ${decodeURIComponent(new URL(url).pathname).replace(/[-_/]+/g, ' ')}`, title = t.replace(raw, '').replace(/^(check out|join me (for|in)|i (just )?(took|love)|take)\b[^:]*:?/i, '').replace(/\s+/g, ' ').replace(/^["“”\s:,-]+|["“”\s:,-]+$/g, '').slice(0, 80);
  const min0 = +(words.match(/\b(\d{1,2}) ?min/i)?.[1] || 0), kind0 = WORDS.find(([, re]) => re.test(words))?.[0];
  // (Shared text without a real name: called by its length and kind.)
  if (!title || /^https?:|^(on|with|at) peloton\b/i.test(title)) return { url, title: `${min0 ? `${min0} min ` : ''}${kind0 ? SPORT_NAME[kind0].toLowerCase() : 'class'}`.replace(/^./, (c) => c.toUpperCase()), min: min0 || null, sport: kind0 || null, level: HARDW.test(words) ? 'hard' : EASYW.test(words) ? 'easy' : null };
  return { url, title, min: +(words.match(/\b(\d{1,2}) ?min/i)?.[1] || 0) || null, sport: WORDS.find(([, re]) => re.test(words))?.[0] || null, level: HARDW.test(words) ? 'hard' : EASYW.test(words) ? 'easy' : null };
}
// The one to suggest: right kind and effort, length within ten minutes, and the one she hasn't had for longest.
export function classFor(classes, { sport, level, min }) {
  const lv = level === 'long' ? 'easy' : level;
  return (classes || []).filter((c) => !c.gone && c.sport === sport && c.level === lv && Math.abs((c.min || min) - min) <= 10)
    .sort((a, b) => (a.last || 0) - (b.last || 0) || Math.abs((a.min || min) - min) - Math.abs((b.min || min) - min) || (a.at || 0) - (b.at || 0))[0] || null;
}
