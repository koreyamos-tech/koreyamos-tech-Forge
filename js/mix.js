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
// For a running race: the long run, the quick one and easy runs up to what the distance asks for; the other machines keep at least one day, and the second hard
// one is theirs (the same work for the heart and lungs without the landing).
function cardioFor({ focus, cardio, out, race }, n) {
  const R = RUN_RACES[race?.type], others = (cardio || []).filter((k) => k !== 'run').sort((a, b) => (b === 'bike') - (a === 'bike'));
  if (R && cardio?.includes('run')) {
    const runs = others.length ? Math.min(R.wk, n <= 2 ? n : n - 1) : n, l = ['runL', 'runI', ...Array(Math.max(0, runs - 2)).fill('runE')].slice(0, runs);
    for (let i = 0; l.length < n; i++) l.push(CARDIO[others[i % others.length]][i === 0 && n >= 4 && focus !== 'strength' ? 'hard' : 'easy']); return l;
  }
  const kinds = cardio?.length ? cardio : ['run'], hard = focus === 'strength' ? (n >= 2 ? 1 : 0) : n >= 4 ? 2 : n >= 2 ? 1 : 0, long = n >= 3 ? 1 : 0, l = [];
  const longKind = kinds.includes('run') && out !== false ? 'run' : kinds[0], k0 = kinds.indexOf(longKind);
  if (n === 1 && kinds.includes('run')) return ['runE'];
  if (long) l.push(CARDIO[longKind].long);
  const turn = [...kinds.slice(k0 + 1), ...kinds.slice(0, k0 + 1)];
  // Hard: running first when it's there (the most to gain), then what's left; easy: what has no session yet.
  // (As many sessions as kinds: each kind once.)
  const hardKinds = n <= kinds.length && long ? turn : [...(kinds.includes('run') ? ['run'] : []), ...(kinds.includes('bike') ? ['bike'] : []), ...turn.filter((k) => k !== 'run' && k !== 'bike')];
  for (let i = 0; i < hard; i++) l.push(CARDIO[hardKinds[i % hardKinds.length]].hard);
  const used = new Set(l.map(kindOf)), rest = [...turn.filter((k) => !used.has(k)), ...turn];
  for (let i = 0; l.length < n; i++) l.push(CARDIO[rest[i % rest.length]].easy);
  return l;
}
export const kindOf = (slot) => (slot.startsWith('row') ? 'row' : slot.startsWith('swim') ? 'swim' : slot === 'Q' || slot === 'E' || slot === 'L' ? 'bike' : 'run');

// Weeks picked by hand for a set of answers. The first is the one Korey saw and said yes to: hard run Tuesday, legs the
// day after it, the hard ride on Sunday with Monday's rest between the two, Friday spare.
// (Dec 31 2026: rowing with push instead of pull: a row already works the back.)
const PICKED = { 'both/bike,row,run/5/0': [[], ['runI'], ['S:lower'], ['rowE', 'S:upper2'], [], ['runL'], ['Q', 'S:upper']] };

// The week: every way of putting the sessions on the days is scored. Never on a day that's always off; the spare days (more free
// days than training days) stay empty, one in the middle of the week if possible: that's where missed and moved sessions go.
export function buildWeek(mix) {
  const known = PICKED[[mix.focus, [...(mix.cardio || [])].sort().join(), mix.days, (mix.off || []).join()].join('/')]; if (known && mix.out !== false && !mix.race) return known.map((d) => [...d]);
  const off = mix.off || [], free = [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.includes(d)), days = Math.min(mix.days || 5, free.length), { s, c } = countsFor({ ...mix, days }), str = STR[Math.min(s, days, 5)], car = cardioFor(mix, Math.min(c, days)), turns = othersOf(mix, car).includes('row') ? (car.length === 1 ? 0 : car.findLastIndex((x) => kindOf(x) !== 'run')) : -1, rowing = (i) => i >= 0 && (kindOf(car[i]) === 'row' || i === turns);
  let best = null; const cds = [];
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
    cds.push({ on, cd, at, hard, long, runs, t });
  }
  // The best cardio layouts first: once the rest can't win any more, done (seven days took most of a second, on a phone a few).
  const ways = new Map(), sds = (on) => { const k = on.join(); if (!ways.has(k)) ways.set(k, perms(on, str.length)); return ways.get(k); };
  cds.sort((a, b) => a.t - b.t);
  for (const { on, cd, at, hard, long, runs, t } of cds) {
    if (best && t - 3 >= best.t) break;
    for (const sd of sds(on)) {
      let u = t; const legs = sd.filter((_, i) => str[i].startsWith('lower'));
      if (on.some((d) => !at[d] && !sd.includes(d))) u += 25;                                    // a training day with nothing on it
      for (const l of legs) { for (const h of hard) if (before(l, h)) u += 30; if (long != null && before(l, long)) u += 20; if (at[l] === undefined) u -= 1; else if (levelOf(at[l]) !== 'hard') u += 1; else u += 0.5; }
      if (legs.length === 2 && near(legs[0], legs[1])) u += 30;
      if (long != null && sd.includes(long)) u += 3;
      for (const h of hard) if (sd.includes(h)) u += 0.6;
      // A row works the back and the legs: on a push day, not with pull or legs. And no run of any kind right after legs when it can be helped.
      sd.forEach((d, i) => { if (str[i] !== 'upper2' && rowing(cd.indexOf(d))) u += 6; }); for (const l of legs) for (const r of runs) if (before(l, r)) u += 1.5;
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
// ---------------------------------------------------------------- a race in someone's own week
// mix.race = { type, date, name }: the week stays theirs (their days, their machines), only the days around the race change. Asked for the
// first evening a race was set: it had put them on the owner's power plan. m = metres, easy = easy days after it (Daniels: one for every 3 km),
// legs = no leg day this close to it, long = the longest run worth having behind you, wk = runs a week, engine = minutes of cardio a week, all kinds together (gaps.js; 150 is what the health
// guidelines ask of everyone, the others are a judgement).
export const RUN_RACES = { '5k': { label: '5K', m: 5000, easy: 2, legs: 4, long: 5000, wk: 2, engine: 100, cap: 60 }, '10k': { label: '10K', m: 10000, easy: 3, legs: 5, long: 8000, wk: 3, engine: 150, cap: 75 }, half: { label: 'Half marathon', m: 21097, easy: 7, legs: 6, long: 16000, wk: 3, engine: 200, cap: 120 }, marathon: { label: 'Marathon', m: 42195, easy: 14, legs: 8, long: 29000, wk: 4, engine: 270, cap: 170 } };
const dn = (s) => Math.floor(Date.parse(`${s}T12:00:00Z`) / 864e5);
export const raceOf = (mix) => (RUN_RACES[mix?.race?.type] && /^\d{4}-\d\d-\d\d$/.test(mix.race.date || '') ? mix.race : null);
export const toRace = (mix, date) => { const r = raceOf(mix); return r ? dn(r.date) - dn(date) : null; };
const wdOf = (n) => (((n + 3) % 7) + 7) % 7, iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);      // (day 0 = a Thursday)
// The week that counts on a date: `mix.week`; the one before it until `was.to` (a better week starts on a Monday, never in the middle of one); toward a race
// `race.week` from `race.from` until the race's own week is over.
export function weekFor(mix, date) {
  const n = dn(date), mon = n - wdOf(n), r = raceOf(mix); if (mix.was?.week && date <= mix.was.to) return mix.was.week;
  return r?.week && r.from && mon >= dn(r.from) && mon <= dn(r.date) ? r.week : mix.week || [];
}
// A race goes into the week: with ten days or more before it from next Monday, the week itself turns toward running. Changed later: this week stays as it is.
export function withRace(mix, race, today) {
  const { race: had, ...m } = mix; if (!race) return had?.week && weekFor(mix, today) === had.week ? { ...m, was: { week: had.week, to: iso(dn(today) - wdOf(dn(today)) + 6) } } : m;
  const mon = dn(today) - wdOf(dn(today)), { week: _w, from: _f, ...r } = race, week = mix.cardio?.includes('run') && dn(r.date) - mon - 7 >= 10 ? buildWeek({ ...m, race: r }) : null, same = week && had?.week && JSON.stringify(had.week) === JSON.stringify(week);
  return { ...m, ...(had?.week && !same && weekFor(mix, today) === had.week ? { was: { week: had.week, to: iso(mon + 6) } } : {}), race: week ? { ...r, week, from: same ? had.from : iso(mon + 7) } : r };
}
// Weeks from before the rules got better: the new one starts next Monday, with the same answers.
export function betterWeek(mix, today) {
  if (!Array.isArray(mix?.week) || mix.v === V) return mix; const n = dn(today), week = buildWeek({ ...mix, race: null }), m = { ...mix, v: V };
  const out = JSON.stringify(week) === JSON.stringify(mix.week) ? m : { ...m, week, was: { week: mix.week, to: iso(n - wdOf(n) + 6) } }; return raceOf(mix) && toRace(mix, today) > 0 ? withRace(out, mix.race, today) : out;
}
const V = 2;
// Machines they chose that have no day in the week take turns with the one that does, a week each.
// (One cardio day a week: they all take turns, running too.)
function othersOf(mix, list) { const has = new Set(list.map(kindOf)); return (mix.cardio || []).filter((k) => (k !== 'run' || (list.length === 1 && !mix.race)) && !has.has(k)); }
function turned(mix, week, n) {
  const list = week.flat().filter((s) => !s.startsWith('S:')), miss = othersOf(mix, list), at = list.length === 1 && !mix.race ? 0 : list.findLastIndex((s) => kindOf(s) !== 'run'); if (!miss.length || at < 0) return week;
  const k = Math.floor((n - wdOf(n) + 3) / 7) % (miss.length + 1); if (!k) return week; let i = -1;
  return week.map((d) => d.map((s) => (s.startsWith('S:') || ++i !== at ? s : CARDIO[miss[k - 1]][levelOf(s)])));
}
// The slots of one day: strings as in mix.week, or { slot, as, min, race } where the race changed it (`as` = the slot it is now).
export function slotsOn(mix, date) {
  const n = dn(date), on = (x) => turned(mix, weekFor(mix, iso(x)), x)[wdOf(x)] || [], base = on(n), r = raceOf(mix); if (!r) return base;
  const R = RUN_RACES[r.type], d = dn(r.date) - n, far = R.m > 15000, m0 = mix.min || 30, r5 = (x) => 5 * Math.round(x / 5), easy = (s, min = 30) => ({ slot: s, as: CARDIO[kindOf(s)].easy, min: Math.min(m0, min), race: 1 });
  if (d === 0 || d === 1) return [];
  if (d < 0) { const k = -d; if (k > R.easy) return base; if (k === 1 && R.m > 5000) return [];
    return base.map((s) => (s.startsWith('S:') ? (k < 2 || (s.startsWith('S:lower') && k <= R.easy) ? null : s) : levelOf(s) === 'easy' ? s : easy(s))).filter(Boolean); }
  if (d > (far ? 14 : 7)) return base;
  if (d > 7) return base.filter((s) => !(s.startsWith('S:lower') && d <= R.legs)).map((s) => (!s.startsWith('S:') && levelOf(s) === 'long' ? { slot: s, as: s, min: Math.max(40, r5((mix.long || 60) * (R.m > 30000 ? 0.6 : 0.7))), race: 1 } : s));
  // Race week. One short hard run three to five days out keeps the legs awake; everything else is easy, and no legs in the gym.
  // (On a day they train anyway: a race week never gets more training days than a normal one. Always a run: Houmard 1994.)
  const has = (x) => on(dn(r.date) - x), sharp = [4, 3, 5].find((x) => has(x).includes('runI')) || [4, 3, 5].find((x) => has(x).length) || [4, 3, 5].find((x) => !(mix.off || []).includes(wdOf(dn(r.date) - x)));
  const out = base.map((s) => { if (s.startsWith('S:')) return d <= 2 || (s.startsWith('S:lower') && d <= R.legs) ? null : s;
    if (d === sharp) return null; const lv = levelOf(s); if (d === 2) return easy(s, 20);
    return lv === 'long' && d === 7 ? { slot: s, as: s, min: Math.max(30, r5((mix.long || 40) * (far ? 0.5 : 0.75))), race: 1 } : lv === 'easy' ? s : easy(s); }).filter(Boolean);
  return d === sharp ? [{ slot: 'runI', as: 'runI', min: 20, race: 1 }, ...out] : out;
}
export const makeMix = (a) => { const m = { focus: a.focus || 'both', cardio: (a.cardio || ['run']).filter((k) => CARDIO[k]), days: Math.max(2, Math.min(7, a.days || 5)), off: [...new Set(a.off || [])].sort(), min: a.min || 30, long: a.long || 40, out: a.out !== false, peloton: !!a.peloton }; return { ...m, v: V, week: buildWeek(m) }; };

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
  const onClass = (x) => (o.indoor ? CLASS_MIN.reduce((k, c) => (Math.abs(c - x) < Math.abs(k - x) ? c : k)) : x), w = Math.max(0, o.week || 0), up = w - Math.floor((w + 1) / 4), grow = (o.long || 40) * (1 + Math.min(up, 12) * ((o.cap ? 0.09 : 0.07) + 0.02 * b));
  const plan = onClass(Math.max(20, Math.min(o.cap || 90, 5 * Math.round((grow * (w % 4 === 3 ? 0.8 : 1)) / 5)))); return sport === 'run' ? capped(plan, o.longest) : plan;
}
// Never much longer than the longest run of the last 30 days: 10%, or 5 minutes (5,200 runners, 588,000 runs: beyond 10% the risk of an injury went up by half
// and more, Frandsen 2025). longest: minutes; 0 = other training but no runs, so back to 30; null = nothing known yet, their own answer counts.
export const capped = (min, longest) => (longest == null ? min : Math.min(min, longest < 25 ? 30 : Math.max(5 * Math.floor((longest * 1.1) / 5), 5 * Math.floor(longest / 5) + 5)));
// ---- which kind of class (Dec 30 2026: "tomorrow just says hard. Can you specify like intervals, hills, endurance")
// The names are the ones Peloton gives its classes (its site, Dec 2026: running has Intervals, Hills, Tempo, Speed, Progression, Endurance, Recovery, HIIT and
// Walk + Run; cycling Intervals, Climb, Low Impact, Power Zone; rowing Intervals, HIIT, Tabata, Endurance, Form & Drills. No Low Impact on the rower).
// also = what does the same job when there's none to like; max = Peloton has them only short.
export const TYPES = {
  run: { intervals: { lv: 'hard', n: 'Intervals', also: ['HIIT', 'Speed'] }, hills: { lv: 'hard', n: 'Hills', also: ['HIIT & Hills'] }, tempo: { lv: 'hard', n: 'Tempo', also: ['Progression', 'Speed'] }, endurance: { lv: 'easy', n: 'Endurance', also: ['Recovery'] }, recovery: { lv: 'easy', n: 'Recovery', also: ['Walk + Run'], max: 30 } },
  bike: { intervals: { lv: 'hard', n: 'Intervals', also: ['HIIT & Hills'] }, climb: { lv: 'hard', n: 'Climb', also: ['HIIT & Hills'] }, lowimpact: { lv: 'easy', n: 'Low Impact', also: ['Power Zone Endurance'] }, recovery: { lv: 'easy', n: 'Recovery', also: ['Low Impact'], max: 30 } },
  row: { intervals: { lv: 'hard', n: 'Intervals', also: ['HIIT'] }, hiit: { lv: 'hard', n: 'HIIT', also: ['Tabata'], max: 30 }, endurance: { lv: 'easy', n: 'Endurance', also: ['Scenic'] }, form: { lv: 'easy', n: 'Form & Drills', also: ['Beginner'], max: 30 } },
};
const TYPE0 = { run: { hard: 'intervals', easy: 'endurance' }, bike: { hard: 'intervals', easy: 'lowimpact' }, row: { hard: 'intervals', easy: 'endurance' } };
const SAY = {
  intervals: { say: 'Hard bursts with easy breaks. A few words at a time in the bursts, really easy in between.', why: 'Intervals raise your top end, so every slower pace gets easier.' },
  hills: { say: 'Climbs with easy breaks. Short steps, push through your legs, and let the pace drop.', why: 'Hills make your legs strong for running and get your heart going without having to run fast.' },
  climb: { say: 'Heavy resistance with easy breaks. Slower legs, steady push.', why: 'Climbs build strong legs and a big engine without the pounding of running.' },
  tempo: { rpe: [6, 7], say: 'One steady, hard pace you could hold for about an hour. Not a sprint.', why: 'Tempo teaches you to hold a hard pace. It is the closest thing to racing.' },
  hiit: { rpe: [8, 9], say: 'Short bursts as hard as you can, then a real break.', why: 'Short and very hard: a lot of work for your heart in little time.' },
  endurance: { why: 'Easy and even builds the engine everything else runs on, without costing the lifting or the hard days.' },
  lowimpact: { say: 'Smooth and easy, mostly in the saddle. You can talk in full sentences.', why: 'Easy cardio adds fitness without costing the lifting or the hard days.' },
  recovery: { rpe: [2, 3], say: 'Very easy, just to loosen up. If it feels too slow, it is right.', why: 'It gets the blood moving so you’re fresh for the next hard one.' },
  form: { say: 'Easy, with drills for your stroke.', why: 'A better stroke makes every other row count more, and it is easier on your back.' },
};
// The kind for a day, so the hard ones take turns: far from a race hills and intervals, the last six weeks tempo and intervals, its own week intervals; without
// a race all three. The bike does what the run doesn't that week. No hills or climbs the day after legs. (Which kind is best isn't settled: race pace and faster
// intervals gave the same 10K, Muñoz 2015; flat intervals a little more than uphill ones, Ferley 2013. So: some of each, the closest to racing last.)
export function typeOn(mix, date, sport, level, easier = false) {
  if (!TYPES[sport]) return ''; const n = dn(date), wk = Math.floor((n - wdOf(n) + 3) / 7), d = toRace(mix, date), w = d > 0 ? Math.ceil(d / 7) : 0, sore = (weekFor(mix, iso(n - 1))[wdOf(n - 1)] || []).some((s) => s.startsWith('S:lower'));
  if (level === 'long') return sport === 'bike' ? 'lowimpact' : 'endurance';
  if (level === 'easy') return sport === 'row' ? (wk % 4 === 0 ? 'form' : 'endurance') : easier && d <= 2 ? 'recovery' : TYPE0[sport].easy;
  // A second hard one of the same sport that week takes the other kind; p goes on in weeks that come every other week too (machines taking turns).
  const wd = wdOf(n), idx = weekFor(mix, date).slice(0, wd).flat().filter((s) => !s.startsWith('S:') && levelOf(s) === 'hard' && kindOf(s) === sport).length, p = (wk + (wk >> 1)) % 2;
  const run = w === 1 ? 'intervals' : w ? ((w + idx) % 2 ? 'intervals' : w <= 6 ? 'tempo' : 'hills') : ['intervals', 'hills', 'tempo'][(wk + idx) % 3];
  if (sport === 'run') return run === 'hills' && sore ? 'intervals' : run;
  if (sport === 'row') return (p + idx) % 2 ? 'hiit' : 'intervals';
  const alongside = mix.cardio?.includes('run') ? (w === 1 ? 'intervals' : w ? (w % 2 ? 'intervals' : w <= 6 ? 'tempo' : 'hills') : ['intervals', 'hills', 'tempo'][wk % 3]) : '';
  return !sore && ((alongside === 'hills' ? 0 : alongside === 'tempo' ? 1 : p) + idx) % 2 ? 'climb' : 'intervals';
}
// id: eff:<sport>:<level>:<minutes or auto>:<kind of class>; without the last one (older) the usual one of its level.
export function resolve(id, o = {}) {
  const [, sport, level, arg, kind] = String(id).split(':'); if (!CARDIO[sport] || !EFFORT[level]) return null;
  const min = +arg > 0 ? (level === 'long' && sport === 'run' ? capped(Math.min(180, +arg), o.longest) : Math.min(180, +arg)) : minutesFor(sport, level, o), e = EASY_P[sport], steps = [];
  const T = TYPES[sport], lv = level === 'long' ? 'easy' : level, type = !T ? '' : T[kind]?.lv === lv && min <= (T[kind].max || 999) ? kind : TYPE0[sport][lv], S = SAY[type] || {}, E = EFFORT[level];
  if (level === 'hard') {
    // Work and rest in minutes, and how hard: hills and climbs longer, tempo in a few long blocks, HIIT short.
    const wu = Math.max(5, Math.round(min * 0.22)), cd = Math.max(3, Math.round(min * 0.12)), body = min - wu - cd, [on, off, p, what] = type === 'tempo' ? [body >= 20 ? 9 : Math.max(5, body - 2), 2, 0.93, 'Steady hard'] : type === 'hills' || type === 'climb' ? [body >= 24 ? 4 : 3, 2, 0.99, 'Climb'] : type === 'hiit' ? [1, 1, 1.12, 'All out'] : [body >= 24 ? 3 : 2, 2, 1.03, 'Hard'], n = Math.max(type === 'tempo' ? 1 : 3, Math.round(body / (on + off)));
    steps.push({ d: m(wu), p: e - 0.12, p2: e, label: 'Warm up' }); for (let i = 0; i < n; i++) steps.push({ d: Math.round((m(body) / n) * (on / (on + off))), p, label: what }, { d: Math.round((m(body) / n) * (off / (on + off))), p: e - 0.12, label: 'Easy' }); steps.push({ d: m(cd), p: e - 0.12, label: 'Cool down' });
    return pack({ reps: n, on: Math.round(((m(body) / n) * (on / (on + off))) / 15) * 15 });
  }
  const p = type === 'recovery' ? e - 0.12 : e; steps.push({ d: m(3), p: p - 0.12, p2: p, label: 'Ease in' }, { d: m(min - 5), p, label: level === 'long' ? 'Long' : T?.[type]?.n || 'Easy' }, { d: m(2), p: p - 0.1, label: 'Ease off' });
  return pack({});
  function pack(x) {
    const what = SPORT_NAME[sport].toLowerCase(), n = T?.[type]?.n, name = !n ? `${LEVEL_NAME[level]} ${what}` : level === 'long' ? `Long ${type === 'endurance' ? 'endurance ' : ''}${what}` : `${n.replace(/ [A-Z][a-z]+/g, (w) => w.toLowerCase())} ${what}`;
    return { id: String(id), generated: true, eff: { level, min, type, rpe: (level !== 'long' && S.rpe) || E.rpe, ...x }, sport, cat: LEVEL_NAME[level], name, minutes: min, steps, desc: `${min} minutes. ${(level !== 'long' && S.say) || E.say}`,
      why: level === 'long' ? 'The longest one of the week, slow. It builds the engine everything else runs on.' : S.why || (level === 'hard' ? 'A hard one. Hard sessions lift your fitness the most, so the days around them stay easy.' : 'Easy cardio adds fitness without costing the lifting or the hard days.') };
  }
}
// Heart rate and pace for a run with a watch. max = highest heart rate (known, or 208 − 0.7 × age, Tanaka 2001; `about` then). pace = paces() below.
// (The heart rate is the one that goes with the pace, by the same rule the pace comes from: two lines that can't both be met help nobody.)
export function runTargets(level, { hrMax = 0, about = false, pace = null, type = '', reps = 0 } = {}) {
  const at = (x) => Math.round(hrMax * x), of = (x) => at(0.64 * x + 0.37), part = reps === 1 ? 'part' : 'parts', l = [], r = pace && ((a) => `${clock(a[0])} to ${clock(a[1])}`);
  if (r) {
    l.push(type === 'hills' ? `Target pace ${r(pace.easy)} a mile on the flat. Up the hills go by effort, not by pace` : type === 'tempo' ? `Target pace ${r(pace.tempo)} a mile in the hard ${part}, ${r(pace.easy)} the rest` : level === 'hard' ? `Target pace ${r(pace.fast)} a mile in the hard parts, ${r(pace.easy)} or slower in between`
      : type === 'recovery' ? `Target pace ${clock(pace.easy[1])} a mile or slower` : level === 'long' ? `Target pace ${r(pace.long)} a mile. Start at the slow end` : `Target pace ${r(pace.easy)} a mile. Slower is fine`);
  }
  if (hrMax > 0) l.push(type === 'tempo' ? `Heart rate ${about ? 'about ' : ''}${of(SHARE.tempo[1])} to ${of(SHARE.tempo[0])} in the hard ${part}` : level === 'hard' ? `Heart rate ${about ? 'about ' : ''}${at(0.88)} to ${at(0.95)} by the end of the hard parts` : `Heart rate under ${about ? 'about ' : ''}${of(type === 'recovery' ? SHARE.easy[1] : level === 'long' ? SHARE.long[0] : SHARE.easy[0])}`);
  return l;
}
// What the runs say can be held outside, seconds a mile, quick end first (Jan 1 2027: runs outside need a target pace, and most of the running is on a
// Tread). Every run of the last three months, on the Tread too: its speed costs so much oxygen (Daniels), its heart rate says what share of her best
// that was (Swain 1994: %HRmax = 0.64 × %VO2max + 37), the middle of what they point to is her ceiling, and each kind of run is a share of it (close to
// Daniels' easy, threshold and interval). Without a heart rate a run is taken for what it was called. Runs outside count twice; a Tread's pace outside is
// 2% slower (wind, turns, small hills: a judgement). Hilly and walked ones say nothing about pace on the flat.
const cost = (v) => -4.6 + 0.182258 * v + 0.000104 * v * v, speed = (o) => (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * (o + 4.6))) / (2 * 0.000104), MILE = 1609.344;
// (Easy tops out where Daniels' easy heart rate does, 79 to 80% of the highest.)
const SHARE = { easy: [0.67, 0.59], long: [0.66, 0.58], tempo: [0.84, 0.78], fast: [0.96, 0.9] };
export function paces(acts, { hrMax = 0, now = Date.now() } = {}) {
  const l = []; let tread = 0, out = 0, hr = 0;
  for (const a of acts) {
    const s = a.summary || {}, v = s.secs > 0 ? (60 * (s.distance || 0)) / s.secs : 0, words = `${s.device || ''} ${a.name || ''}`; if (a.sport !== 'run' || a.startedAt > now || now - a.startedAt > 91 * 864e5 || s.secs < 600 || s.distance < 1500 || v < 95 || v > 340 || /\b(walk|hike|hill|climb|incline|bootcamp)/i.test(words)) continue;
    const on = /peloton|tread/i.test(words), of = s.avgHr && hrMax ? (100 * s.avgHr / hrMax - 37) / 64 : /interval|hiit|tempo|speed|race|progression/i.test(words) ? 0.78 : 0.68; if (of < 0.5 || of > 0.97) continue;
    const top = cost(v * (on ? 0.98 : 1)) / of; if (top < 18 || top > 75) continue; if (on) tread++; else out++; if (s.avgHr && hrMax) hr++; l.push(top); if (!on) l.push(top);
  }
  if (!l.length) return null; l.sort((a, b) => a - b); const top = l.length % 2 ? l[l.length >> 1] : (l[l.length / 2 - 1] + l[l.length / 2]) / 2, at = (x) => (60 * MILE) / speed(top * x);
  return { ...Object.fromEntries(Object.entries(SHARE).map(([k, [a, b]]) => [k, [at(a), at(b)]])), tread, out, hr, runs: tread + out };
}
export const clock = (s) => { const x = Math.round(s / 5) * 5; return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
// ---------------------------------------------------------------- Peloton: what to look for, and the classes she saved
// No sign-in with Peloton: its terms don't allow giving the password to other apps. She pastes a class's link once.
const WORDS = [['row', /\brow(ing)?\b/i], ['run', /\b(run(ning)?|tread|walk)\b/i], ['bike', /\b(rid(e|ing)|bike|cycling|spin)\b/i]];
// The kind of class from its name.
const KINDW = { run: [['hills', /hill|incline/i], ['tempo', /tempo|progression|race pace/i], ['intervals', /interval|hiit|speed|tabata/i], ['recovery', /recovery|walk/i], ['endurance', /endurance|easy|zone 2/i]], bike: [['climb', /climb|hill/i], ['intervals', /interval|hiit|tabata|sweat/i], ['recovery', /recovery/i], ['lowimpact', /low impact|endurance|zone 2/i]], row: [['hiit', /hiit|tabata/i], ['intervals', /interval/i], ['form', /form|drill/i], ['endurance', /endurance|recovery|low impact|scenic/i]] };
export const typeIn = (sport, words) => (KINDW[sport] || []).find(([, re]) => re.test(words || ''))?.[0] || null;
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
// The one to suggest: right machine and effort, length within ten minutes, the same kind of class first (then one whose name says nothing), and the one not picked
// for longest.
export function classFor(classes, { sport, level, min, type = '' }) {
  const far = (c) => { const k = typeIn(sport, `${c.title || ''} ${c.url || ''}`); return !type || k === type ? 0 : k ? 2 : 1; };
  const lv = level === 'long' ? 'easy' : level;
  return (classes || []).filter((c) => !c.gone && c.sport === sport && c.level === lv && Math.abs((c.min || min) - min) <= 10)
    .sort((a, b) => far(a) - far(b) || (a.last || 0) - (b.last || 0) || Math.abs((a.min || min) - min) - Math.abs((b.min || min) - min) || (a.at || 0) - (b.at || 0))[0] || null;
}
