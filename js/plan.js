// Training calendar: a rolling plan generated from a weekly pattern, offshore (hitch) dates and which strength
// options are switched on at home and offshore, plus your own moves, changes, removals and additions.
// Pure functions — no page code — so the same rules run in the app and in tests.

export const DAY = 864e5;
import { isMix, kindOf, levelOf, strengthDays, slotsOn, typeOn, raceOf, toRace, RUN_RACES, TYPES } from './mix.js';
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const weekday = (s) => (dayNum(s) + 3) % 7;           // Monday = 0 … Sunday = 6
export const weekNo = (s) => Math.floor((dayNum(s) + 3) / 7);
export const mondayOf = (s) => addDays(s, -weekday(s));

export const STRENGTH = ['tonal', 'gym'];
export const KIND_LABEL = { tonal: 'Tonal', gym: 'Gym', bike: 'Ride', run: 'Run', swim: 'Swim', row: 'Row' };
export const TONAL_FOCUS = { Legs: 'Legs', Push: 'Push', Pull: 'Pull', Core: 'Core' };

export function defaultPlan() {
  return {
    v: 1,
    since: iso(),                                    // first day the plan counts "missed" workouts
    hitches: [],                                     // [{ id, start:'YYYY-MM-DD', end:'YYYY-MM-DD', shift:'days'|'nights' }]
    // Which strength options the plan may use in each place. Korey: Tonal at home, the gym offshore.
    modes: { home: { tonal: true, gym: false }, hitch: { tonal: false, gym: true } },
    edits: {},                                       // auto item id → { date?, removed?, kind?, ref?, focus?, minutes? }
    added: [],                                       // items you added yourself
    tri: true,                                       // the week follows the 70.3 pattern (swim/bike/run/brick + strength 4×)
    // Korey: "Tuesdays are usually no go days. Travel to and from work and swapover from nights to days." Weekdays
    // (Mon = 0) with nothing planned when offshore — or travelling to / from a hitch that day. Home Tuesdays are fine.
    noGo: { hitch: [1] },
  };
}
export const normalize = (p) => {
  const d = defaultPlan();
  if (!p || typeof p !== 'object') return d;
  return { ...d, ...p, modes: { home: { ...d.modes.home, ...p.modes?.home }, hitch: { ...d.modes.hitch, ...p.modes?.hitch } },
    hitches: Array.isArray(p.hitches) ? p.hitches : [], edits: p.edits || {}, added: Array.isArray(p.added) ? p.added.filter((a) => !(a.fill && a.madeUp)) : [],      // (an app from before Dec 30 2026 makes up an undone extra: it isn't owed)
    tri: p.tri !== false,
    noGo: { hitch: Array.isArray(p.noGo?.hitch) ? p.noGo.hitch : d.noGo.hitch }, ...(p.skip && typeof p.skip === 'object' && !Array.isArray(p.skip) ? { skip: p.skip } : { skip: undefined }) };
};

export const hitchOn = (plan, date) => plan.hitches.find((h) => h.start <= date && date <= h.end) || null;
// With offshore dates entered they decide; without any, every day follows the Home/Hitch switch on the Train tab.
// The Home / Offshore switch on the Train tab overrides the hitch dates for that day (plan.locOverride[date]).
export const locationOn = (plan, date, fallback = 'home') => plan.locOverride?.[date] || (plan.hitches.length ? (hitchOn(plan, date) ? 'hitch' : 'home') : fallback);
export const strengthOptions = (plan, loc) => STRENGTH.filter((k) => plan.modes?.[loc]?.[k]);
// The shift on a date: a hitch can swap from nights to days part-way (hitch.swapAt = first day of the new shift).
export const shiftOn = (plan, date) => { const h = hitchOn(plan, date); if (!h) return null; return h.swapAt && date >= h.swapAt ? (h.shift === 'nights' ? 'days' : 'nights') : h.shift; };
// No-go day: one of plan.noGo.hitch's weekdays (Tuesday) while offshore, or the travel day right before a hitch
// starts / after it ends. The Home switch for that day (locOverride) lifts it. Workouts you add yourself still go there.
// (A day someone's own week always has off, mix.js, is one too, wherever they are.)
export const isOwn = (plan) => isMix(plan);
export const isRestDay = (plan, date) => typeAt(plan, date).raceType === 'own' && !!plan.mix?.off?.includes(weekday(date));
export const noGoDays = (plan) => (Array.isArray(plan.noGo?.hitch) ? plan.noGo.hitch : [1]);
// A day Korey skipped (plan.skip[date] = the day he said so) is one too, wherever he is.
export const skipped = (plan, date) => !!plan.skip?.[date];
export function isNoGo(plan, date, fallback) {
  if (skipped(plan, date) || isRestDay(plan, date)) return true;
  if (plan.locOverride?.[date] === 'home' || !noGoDays(plan).includes(weekday(date))) return false;
  if (locationOn(plan, date, fallback) === 'hitch') return true;
  return !!plan.hitches?.length && (!!hitchOn(plan, addDays(date, 1)) || !!hitchOn(plan, addDays(date, -1)));
}

// Weekly pattern (Mon … Sun). S = strength, Q = quality ride, E/L = steady ride, R = recovery spin.
// Home: Tonal 3×/week with KICKR quality twice, a long ride Saturday, Sunday off.
// Offshore: gym 3×/week, short BikeErg sessions between, Sunday off — 12-hour shifts leave little else.
const PATTERN = {
  home: [['S', 'E'], ['Q'], ['S', 'R'], ['Q'], ['S'], ['L'], []],
  hitch: [['S', 'R'], ['Q'], ['S'], ['Q'], ['S'], ['E'], []],
};
const RIDES = {
  home: { Q: ['b-ss-3x12', 'b-thr-3x10', 'b-vo2-5x3'], E: ['b-end-60'], L: ['b-end-90'], R: ['b-recovery-40'] },
  hitch: { Q: ['b-ss-hitch-30', 'b-hitch-vo2-25'], E: ['b-end-60'], L: ['b-end-60'], R: ['b-recovery-40'] },
};
// 70.3 week. Strength 4×: heavy legs on the two hard days, after the endurance session (hard days hard, easy
// days easy) and 48 h+ before the long ride and run; upper body (pull-heavy for the swim) on the easier days.
// Home has the pool, so 3 swims; offshore (BikeErg, treadmill, gym, 12-hour shifts) swaps swims for a short run.
// Saturday's run straight after the ride is a brick — two separate workouts, change in between.
// Slots: S:<focus> strength · Q quality ride (adaptive) · E easy ride · L long ride · swim/swimQ/swimL ·
//        runE / runQ / runL · brickB / brickR.
const TRI = {
  home: [['S:upper', 'swim'], ['Q', 'S:lower'], ['E', 'swimQ'], ['runQ', 'S:lower2'], ['S:upper2', 'swimL'], ['L', 'brickR'], ['runL']],
  hitch: [['S:upper', 'runE'], ['Q', 'S:lower'], ['E'], ['runQ', 'S:lower2'], ['S:upper2'], ['brickB', 'brickR'], ['runL']],
};
// Other race types (plan.raceType, chosen on the Race tab) use the same slots with a week built for that race:
// duathlon = the tri week without swims (two runs in their place); run races = 5 runs (easy, intervals, race pace,
// easy, long) + the bike on the two days without a run (js/support.js decides how hard: Korey wants cardio almost every
// day, with cycling carrying the run plan when recovery is good); a long bike event = two quality rides, steady rides, a long ride, one easy run.
// Strength stays 4× in every one of them (Korey: "strength shall never be eliminated").
const DU = {
  home: [['S:upper', 'runE'], ['Q', 'S:lower'], ['E'], ['runQ', 'S:lower2'], ['S:upper2', 'runE'], ['L', 'brickR'], ['runL']],
  hitch: [['S:upper', 'runE'], ['Q', 'S:lower'], ['E'], ['runQ', 'S:lower2'], ['S:upper2'], ['brickB', 'brickR'], ['runL']],
};
const RUNW = {
  home: [['S:upper', 'runE'], ['runI', 'S:lower'], ['E'], ['runQ', 'S:lower2'], ['S:upper2', 'runE'], ['E'], ['runL']],
  hitch: [['S:upper', 'runE'], ['runI', 'S:lower'], ['E'], ['runQ', 'S:lower2'], ['S:upper2', 'runE'], ['E'], ['runL']],
};
const BIKEW = {
  home: [['S:upper', 'E'], ['Q', 'S:lower'], ['E'], ['Q', 'S:lower2'], ['S:upper2'], ['L'], ['runE']],
  hitch: [['S:upper', 'E'], ['Q', 'S:lower'], ['E'], ['Q', 'S:lower2'], ['S:upper2'], ['L'], ['runE']],
};
// No race, just fitness (tri.js `fit` types): the same shape without race practice — no brick runs, and Thursday's race-pace
// run is intervals. Running alone uses the run week, riding alone the bike week.
const FITW = {
  home: [['S:upper', 'runE'], ['Q', 'S:lower'], ['E'], ['runI', 'S:lower2'], ['S:upper2', 'runE'], ['L'], ['runL']],
  hitch: [['S:upper', 'runE'], ['Q', 'S:lower'], ['E'], ['runI', 'S:lower2'], ['S:upper2', 'runE'], ['L'], ['runL']],
};
const FITTRI = {
  home: [['S:upper', 'swim'], ['Q', 'S:lower'], ['E', 'swimQ'], ['runI', 'S:lower2'], ['S:upper2', 'swimL'], ['L'], ['runL']],
  hitch: FITW.hitch,
};
const WEEKS = { own: { home: [[], [], [], [], [], [], []], hitch: [[], [], [], [], [], [], []] }, tri: TRI, du: DU, run: RUNW, bike: BIKEW, fit: FITW, fittri: FITTRI };
const WEEK_OF = { own: 'own', fit: 'fit', fitdu: 'du', fitrun: 'run', fitbike: 'bike', fittri: 'fittri',  sprint: 'tri', olympic: 'tri', 703: 'tri', ironman: 'tri', duathlon: 'du', '5k': 'run', '10k': 'run', half: 'run', marathon: 'run', bike: 'bike' };
export const weekKind = (plan) => WEEK_OF[plan?.raceType] || 'tri';
// The race type a date was planned with: after a change, the days before it keep the week they had (plan.past, settle).
const typeAt = (plan, date) => (plan.past || []).find((x) => date <= x.to) || plan;
// Run-race intervals on Tuesday: tri.js `run-int` builds them for the race and how close it is (fast races VO2,
// longer ones threshold; they get longer through the build and shorter in the taper).
const RUN_INT = 'tri:run-int:auto';
// ---------------------------------------------------------------- the days after a race
// plan.race = { date, type } (mirrored from the Race tab), plan.raced = the one before it once a new one is set;
// `missed` = nothing was done that day, so there's nothing to recover from. Easy days after it: about one for every 3 km
// raced (Daniels' rule of thumb): a 10K 3, a half 7, a marathon 14. No heavy legs in the first half of them. Cardio and
// strength carry on (Korey: cardio almost every day, strength never dropped): easy runs, easy rides, upper body.
const EASY_AFTER = { '5k': 2, '10k': 3, half: 7, marathon: 14, sprint: 2, olympic: 4, duathlon: 4, 703: 7, ironman: 14, bike: 4 };
export function restAfter(plan, date) {
  if (plan.tri === false) return null;
  for (const r of [plan.race, plan.raced]) {
    if (!r?.date || r.missed || date <= r.date) continue;
    const k = dayNum(date) - dayNum(r.date), n = EASY_AFTER[r.type] || 3;
    if (k <= n) return { k, n, legs: k <= Math.ceil(n / 2), race: r, back: addDays(r.date, n + 1) };
  }
  return null;
}
// One of the week's sessions on such a day. Long races: no running for 3 days, the bike instead.
const upperFor = (it) => ({ ...it, focus: TRI_FOCUS[/:S:lower2$/.test(it.id) ? 'upper' : 'upper2'][it.kind === 'gym' ? 0 : 1] });
function easyAfter(it, rest, loc) {
  const { k, n } = rest;
  if (isStr(it)) return rest.legs && isLegs(it) ? { ...upperFor(it), keyDay: false, rest: k } : { ...it, keyDay: false };
  if (it.role === 'brickR') return null;
  const { tri, ...x } = it;
  if (it.kind === 'bike' || (it.kind === 'run' && n >= 7 && k <= 3)) return { ...x, kind: 'bike', role: 'E', quality: false, ref: RIDES[loc].E[0], rest: k };
  return it.kind === 'run' ? { ...it, role: 'runE', ref: `tri:run-easy:${k === 1 ? 30 : 40}`, rest: k } : it;
}
// Key cardio sessions: strength on the same day is trimmed toward 30 min late in a build (tri.strengthMinutes).
export const KEY_ROLES = ['Q', 'L', 'runQ', 'runI', 'runL', 'brickB', 'rowQ', 'rowL'];
// Which key session matters most for the race, most important first — what a missed day gets back first (Korey: "if I miss
// a day make sure the most important cardio is selected for the following day"). 10K: intervals and the long run build
// the engine far out; close to the race it's the race-pace run. Longer races live off the long session.
export function keyOrder(raceType, phase) {
  const wk = WEEK_OF[raceType] || 'tri', late = phase === 'specific' || phase === 'taper' || phase === 'race';
  if (wk === 'own') return ['runI', 'Q', 'rowQ', 'runL', 'L', 'rowL', 'runQ'];
  if (wk === 'bike') return ['L', 'Q', 'runL', 'runQ', 'runI'];
  if (wk === 'fit' || wk === 'fittri') return ['runL', 'L', 'runI', 'Q', 'brickB', 'runQ'];
  if (raceType === 'fitrun') return ['runI', 'runL', 'runQ'];
  if (wk !== 'run') return ['L', 'brickB', 'runL', 'runQ', 'Q', 'runI'];
  if (raceType === 'half' || raceType === 'marathon') return phase === 'build' || late ? ['runL', 'runQ', 'runI'] : ['runL', 'runI', 'runQ'];
  if (raceType === '5k') return late ? ['runI', 'runQ', 'runL'] : ['runI', 'runL', 'runQ'];
  return late ? ['runQ', 'runI', 'runL'] : phase === 'build' ? ['runI', 'runQ', 'runL'] : ['runI', 'runL', 'runQ'];
}
const TRI_REF = { swim: 'tri:swim-tech:auto', swimQ: 'tri:swim-aer:auto', swimL: 'tri:swim-long:auto', runE: 'tri:run-easy:40', runQ: 'tri:run-race:auto', runL: 'tri:run-long:auto',
  L: 'tri:bike-long:auto', brickB: 'tri:brick-bike:60', brickR: 'tri:brick-run:20' };
// Strength focus per slot: gym split / Tonal focus.
// Offshore the two leg days are different sessions (Tue heavy = lowerA, Thu jumps + single-leg = lowerB) and Fri is push.
const TRI_FOCUS = { lower: ['lowerA', 'Legs'], lower2: ['lowerB', 'Legs'], upper: ['pull', 'Pull'], upper2: ['push', 'Push'] };
const GYM_ROT = ['lower', 'upper', 'full'];
const TONAL_ROT = ['Legs', 'Push', 'Pull'];

// Auto items for one date (before your edits): the week's pattern, with a no-go day's sessions moved to the best
// other day of that week (key sessions first; an easy session with no room left is let go).
// Cached by what the weeks depend on (gym.planState() hands out a fresh object on every call). Items are copied out
// so a caller changing one can't change the cache.
const weekCache = new Map();
// From this Monday on, a leg day moved off a no-go day also keeps clear of the leg days of the weeks around it: before, a
// week that ended a hitch put one on Sunday, with legs on the Friday before and the Tuesday after. Earlier weeks stay as
// they were shown (moving them now would ask for finished work again): plan.legsFrom = the Monday after this version
// first opened (main.js startLegs), so an update installed in the middle of a week doesn't change that week.
const LEGS_FROM = '2026-12-28';
export function autoItems(plan, date, fallback) {
  const lived = Object.entries(plan.edits || {}).filter(([, e]) => e.lived).map(([id, e]) => id + e.lived);
  const sig = JSON.stringify([fallback, plan.hitches, plan.modes, plan.locOverride, plan.noGo, plan.skip || null, plan.tri, plan.raceType, plan.past || null, plan.race || null, plan.raced || null, plan.legsFrom || null, lived, ...(plan.mix ? [plan.mix] : []), ...(plan.skip && Object.keys(plan.skip).length ? [plan.skipSeen || null, ownPicks(plan), Object.entries(plan.edits || {}).filter(([, e]) => e.date || e.removed || e.stay).map(([id, e]) => id + (e.stay || ''))] : [])]);
  let c = weekCache.get(sig);
  if (!c) { if (weekCache.size > 6) weekCache.delete(weekCache.keys().next().value); weekCache.set(sig, (c = {})); }
  const mon = mondayOf(date);
  return ((c[mon] ||= nearRaceWeek(plan, weekAuto(plan, mon, fallback), fallback))[date] || []).map((it) => ({ ...it }));
}
// The race's own week, once it's laid out: race day has no strength (its session goes to an earlier free day, 3 days or
// more before, or is dropped) and the two days before it no legs (the half of the upper body the days around don't have).
// A hitch ending that week used to put legs on race day, and then call them missed.
function nearRaceWeek(plan, out, fallback) {
  const race = plan.race?.date, days = Object.keys(out).sort();
  if (!race || plan.tri === false || !days.some((d) => { const k = dayNum(race) - dayNum(d); return k >= 0 && k <= 2; })) return out;
  const own = (y) => y.auto && !plan.edits?.[y.id]?.lived, on = (d) => (out[d] || []).filter(isStr);
  const asUpper = (y, d) => { const by = [-1, 1].flatMap((n) => on(addDays(d, n))).map((z) => String(z.focus).toLowerCase()); return { ...y, focus: TRI_FOCUS[by.includes('push') ? 'upper' : 'upper2'][y.kind === 'gym' ? 0 : 1] }; };
  for (const k of [2, 1]) { const d = addDays(race, -k); if (out[d]) out[d] = out[d].map((y) => (isStr(y) && isLegs(y) && own(y) ? asUpper(y, d) : y)); }
  for (const y of (out[race] || []).filter((z) => isStr(z) && own(z))) {
    out[race] = out[race].filter((z) => z !== y);
    const free = days.filter((d) => d < race && !isNoGo(plan, d, fallback) && !on(d).length), far = free.filter((d) => dayNum(race) - dayNum(d) >= 3), put = (z, d) => fitTo({ ...z, date: d, autoDate: d }, plan, d, fallback);
    // As it is, 3 days or more before; legs with no room for legs, or nothing that early free: upper body on the best day left.
    const as = far.filter((d) => !isLegs(y) || ![-1, 1].some((k) => on(addDays(d, k)).some(isLegs))).pop(), up = as ? null : far.pop() || free[0];
    let f = as ? put(y, as) : up ? put(y, up) : null; if (f && up && isLegs(f)) f = asUpper(f, up);
    if (f) out[f.date] = [...out[f.date], { ...f, keyDay: out[f.date].some(isKey) }];
  }
  return out;
}
function weekAuto(plan, mon, fallback, depth = 3) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  if (days.some((d) => skipped(plan, d))) return days.some((d) => skipped(plan, d) && plan.skipSeen?.[d]) ? skipWeek(plan, mon, fallback, depth) : weekAuto72(plan, mon, fallback, depth);
  const out = {};
  for (const d of days) out[d] = rawItems(plan, d, fallback);
  const blocked = days.filter((d) => isNoGo(plan, d, fallback));
  if (!blocked.length && !days.some((d) => out[d].some((y) => plan.edits?.[y.id]?.lived && plan.edits[y.id].lived !== d))) return out;
  // What's already done stays on the day it was done (`lived`, see settle); the rest is laid out around it.
  const queue = [], aside = [], done = [], lived = (y) => plan.edits?.[y.id]?.lived;
  for (const d of days) for (const y of out[d].filter(lived)) { out[d] = out[d].filter((z) => z !== y); (days.includes(lived(y)) && !blocked.includes(lived(y)) ? done : aside).push(y); }
  for (const d of blocked) { queue.push(...out[d]); out[d] = []; }
  for (const y of done) {
    const d = lived(y), x = { ...(fitTo({ ...y, date: d }, plan, d, fallback) || { ...y, date: d }), ...(d !== y.date ? { autoDate: d } : {}), ...(blocked.includes(y.date) ? { noGoFrom: y.date } : {}) };
    // It has the place of the day's other strength session, or of its easy ride or run.
    const gone = out[d].filter((z) => (isStr(y) ? isStr(z) : isKey(y) && !isStr(z) && !isKey(z) && z.kind !== 'swim' && !/^brick/.test(z.role || '')));
    if (d !== y.date) { out[d] = out[d].filter((z) => !gone.includes(z)); queue.push(...gone); }
    out[d].push(x);
  }
  const open = days.filter((d) => !blocked.includes(d));
  const wide = mon >= (plan.legsFrom || LEGS_FROM), edge = edgesOf(plan, mon, fallback, depth, wide);
  queue.sort((a, b) => prio(a) - prio(b));
  while (queue.length) {
    let it = queue.shift();
    const place = (y) => bestDay(plan, y, open, { ...edge, ...out }, fallback, y.date, { swapStrength: true, legs3: wide });
    let r = place(it);
    // No good day for a leg session: upper body instead, never two strength sessions on one day.
    if (wide && isLegs(it) && r?.pen >= 100) { const u = upperOn(it, place, out); if (u && u.r.pen < r.pen) ({ it, r } = u); }
    if (!r) continue;
    const x = fitTo({ ...it, date: r.date, autoDate: r.date, noGoFrom: it.noGoFrom || (blocked.includes(it.date) ? it.date : undefined) }, plan, r.date, fallback);
    if (!x) continue;
    if (r.replace) { out[r.date] = out[r.date].filter((y) => y !== r.replace); queue.push(r.replace); queue.sort((a, b) => prio(a) - prio(b)); }
    out[r.date].push(x);
  }
  // A quality ride pushed off a no-go day onto the day before a hard run swaps places with it: the run goes first, on
  // the fresh legs after the off day, and the ride the day after (a ride can follow a hard run in the other sport; the
  // hard-session guard caps it at productive when readiness isn't green). Legs rules unchanged: both days stay key days,
  // and the swap is skipped if heavy legs sit the day before the run.
  for (const d of open) {
    const n = addDays(d, 1);
    if (!open.includes(n)) continue;
    const q = out[d].find((y) => y.kind === 'bike' && y.quality && y.noGoFrom);
    const r = out[n].find((y) => y.kind === 'run' && (y.role === 'runQ' || y.role === 'runI') && !y.noGoFrom);
    if (!q || !r || (out[addDays(d, -1)] || edge[addDays(d, -1)] || []).some(isLegs)) continue;
    if (out[d].some((y) => y !== q && isKey(y)) || out[n].some((y) => y !== r && isKey(y))) continue;
    const q2 = fitTo({ ...q, date: n, autoDate: n }, plan, n, fallback), r2 = fitTo({ ...r, date: d, autoDate: d, noGoSwap: q.noGoFrom }, plan, d, fallback);
    if (!q2 || !r2) continue;
    out[d] = [...out[d].filter((y) => y !== q), r2];
    out[n] = [...out[n].filter((y) => y !== r), q2];
  }
  // Run-race weeks: run intervals pushed off a no-go day onto the day before the race-pace run would make two hard
  // runs back to back. The race-pace run's day swaps with a later day of the week that has only an easy run (its
  // strength going along, so heavy legs stay on the hard day), when the legs rules still hold: no heavy legs the day
  // before a key session or next to another leg day, no key session the day after (`noGoSpace` on the run).
  for (const d of open) {
    const n = addDays(d, 1);
    if (!open.includes(n) || !out[d].some((y) => y.role === 'runI' && y.noGoFrom)) continue;
    const q = out[n].find((y) => y.role === 'runQ');
    if (!q) continue;
    const ok = (o) => days.every((x, i) => {
      const rest = restAfter(plan, x);
      if (rest && (o[x] || []).some((y) => isKey(y) || (rest.legs && isLegs(y)))) return false;
      const its = o[x] || [], next = o[days[i + 1]] || edge[addDays(x, 1)] || [], prev = o[days[i - 1]] || edge[addDays(x, -1)] || [];
      return !(its.some(isLegs) && (next.some(isKey) || next.some(isLegs) || prev.some(isLegs))) && !(its.some((y) => y.role === 'runQ') && (next.some(isKey) || prev.some(isKey)));
    });
    // (The first free day that also keeps three leg days out of five; without one, just the first.)
    const later = open.filter((x) => x > n);
    for (const [m, strict] of [...(wide ? later.map((x) => [x, true]) : []), ...later.map((x) => [x, false])]) {
      const cardio = out[m].filter((y) => !isStr(y)), stays = out[n].filter((y) => lived(y));
      if (cardio.some((y) => isKey(y) || y.kind !== 'run')) continue;
      // The easy run that was to come here is already done on the other day: only the race-pace run (and its legs) moves.
      if (stays.length && !cardio.length) {
        const go = out[n].filter((y) => !stays.includes(y) && (y === q || isLegs(y))), free = !go.some(isLegs) || !out[m].some(isStr);
        const one = { ...out, [n]: out[n].filter((y) => !go.includes(y)), [m]: [...out[m], ...go.map((y) => fitTo({ ...y, date: m, autoDate: m, ...(y === q ? { noGoSpace: out[d].find((z) => z.role === 'runI').noGoFrom } : {}) }, plan, m, fallback))] };
        if (!free || one[m].some((y) => !y) || !ok(one)) continue;
        Object.assign(out, { [n]: one[n], [m]: one[m] });
        break;
      }
      if (!cardio.length) continue;
      const tryOut = { ...out, [n]: out[m].map((y) => fitTo({ ...y, date: n, autoDate: n }, plan, n, fallback)), [m]: out[n].map((y) => fitTo({ ...y, date: m, autoDate: m, ...(y === q ? { noGoSpace: out[d].find((z) => z.role === 'runI').noGoFrom } : {}) }, plan, m, fallback)) };
      if (tryOut[n].some((y) => !y) || tryOut[m].some((y) => !y) || !ok(tryOut) || (strict && tryOut[m].some(isLegs) && threeLegs({ ...edge, ...tryOut }, m))) continue;
      Object.assign(out, { [n]: tryOut[n], [m]: tryOut[m] });
      break;
    }
  }
  // The swap can take the week's other leg day along: a moved one that now makes three in five is placed again.
  if (wide) for (const d of open) {
    const y = out[d].find((z) => isLegs(z) && z.noGoFrom); if (!y || !threeLegs({ ...edge, ...out }, d)) continue;
    out[d] = out[d].filter((z) => z !== y);
    const place = (z) => bestDay(plan, z, open, { ...edge, ...out }, fallback, y.noGoFrom, { legs3: true });
    let it = y, r = place(y);
    if (!r || r.pen >= 100 || threeLegs({ ...edge, ...out }, r.date)) { const u = upperOn(y, place, out); if (u) ({ it, r } = u); }
    const x = r && fitTo({ ...it, date: r.date, autoDate: r.date }, plan, r.date, fallback); if (x) out[r.date].push(x); else out[d].push(y);
  }
  // Strength on a day that now has a key cardio session is trimmed like any key day (tri.strengthMinutes).
  for (const d of open) { const key = out[d].some(isKey); for (const it of out[d]) if (isStr(it) && it.fixedFocus) it.keyDay = key; }
  for (const y of aside) out[y.date].push(y);
  return out;
}
// Skipped on build 71 or 72 (no skipSeen): the week keeps the layout those builds gave it, or the update would lay out again what he
// has already trained around (Fable, 855 weeks). This is that build's weekAuto, word for word; it can go once such skips are over.
const oldSkips = (plan) => { const l = Object.entries(plan.skip || {}).filter(([d]) => !plan.skipSeen?.[d]); return l.length ? Object.fromEntries(l) : undefined; };
const ownPicks = (plan) => (Object.keys(plan.skip || {}).length ? Object.entries(plan.edits || {}).filter(([, e]) => (e.focus || e.picked) && !(e.madeUp || e.shiftedBy) || e.picked).map(([id]) => id).sort() : []);
function weekAuto72(plan, mon, fallback, depth = 3) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const out = {};
  for (const d of days) out[d] = rawItems(plan, d, fallback);
  const blocked = days.filter((d) => isNoGo(plan, d, fallback));
  if (!blocked.length && !days.some((d) => out[d].some((y) => plan.edits?.[y.id]?.lived && plan.edits[y.id].lived !== d))) return out;
  // What's already done stays on the day it was done (`lived`, see settle); the rest is laid out around it.
  const queue = [], aside = [], done = [], lived = (y) => plan.edits?.[y.id]?.lived;
  for (const d of days) for (const y of out[d].filter(lived)) { out[d] = out[d].filter((z) => z !== y); (days.includes(lived(y)) && !blocked.includes(lived(y)) ? done : aside).push(y); }
  for (const d of blocked) { queue.push(...out[d]); out[d] = []; }
  for (const y of done) {
    const d = lived(y), x = { ...(fitTo({ ...y, date: d }, plan, d, fallback) || { ...y, date: d }), ...(d !== y.date ? { autoDate: d } : {}), ...(blocked.includes(y.date) ? { noGoFrom: y.date } : {}) };
    // It has the place of the day's other strength session, or of its easy ride or run.
    const gone = out[d].filter((z) => (isStr(y) ? isStr(z) : isKey(y) && !isStr(z) && !isKey(z) && z.kind !== 'swim' && !/^brick/.test(z.role || '')));
    if (d !== y.date) { out[d] = out[d].filter((z) => !gone.includes(z)); queue.push(...gone); }
    out[d].push(x);
  }
  const open = days.filter((d) => !blocked.includes(d));
  // A skipped day's sessions only go to days still ahead when he skipped it (and so does what they push out of its place).
  const own = ownPicks(plan), floor = new Map(blocked.filter((d) => skipped(plan, d)).flatMap((d) => queue.filter((y) => y.date === d).map((y) => [y.id, plan.skip[d]])));
  // (A long run not less than 5 days after last week's: it would only be an easy run, longAgain.)
  const openFor = (y) => (floor.has(y.id) ? open.filter((d) => d >= floor.get(y.id) && !(y.role === 'runL' && dayNum(d) - dayNum(mon) < 4)) : open);
  // The days either side of the week, for the back-to-back rules (next Monday also gets a no-go Tuesday's key sessions).
  const prevSun = addDays(mon, -1), nextMon = addDays(mon, 7), nextTue = addDays(mon, 8);
  // (A day skipped in another week changes that week, not this one.)
  const others = plan.skip ? { ...plan, skip: undefined } : plan;
  const edge = { [prevSun]: isNoGo(others, prevSun, fallback) ? [] : rawItems(plan, prevSun, fallback),
    [nextMon]: [...rawItems(plan, nextMon, fallback), ...(isNoGo(others, nextTue, fallback) ? rawItems(plan, nextTue, fallback).filter(isKey) : [])] };
  const wide = mon >= (plan.legsFrom || LEGS_FROM);
  if (wide) {
    const pm = addDays(mon, -7), pw = depth > 0 ? weekAuto(plan, pm, fallback, depth - 1) : null;
    for (let i = 0; i < 7; i++) { const x = addDays(pm, i), its = pw ? (pw[x] || []).filter((y) => !y.off) : isNoGo(plan, x, fallback) ? [] : rawItems(plan, x, fallback); edge[x] = i === 6 ? its : its.filter(isLegs); }
    // Next week as its pattern has it; legs on a no-go day there usually move to that Monday.
    for (let i = 0; i < 5; i++) {
      const x = addDays(nextMon, i), legs = rawItems(plan, x, fallback).filter(isLegs), at = isNoGo(others, x, fallback) ? nextMon : x;
      if (legs.length && !isNoGo(others, at, fallback)) edge[at] = [...(edge[at] || []).filter((y) => !isLegs(y)), ...legs];
    }
  }
  queue.sort((a, b) => prio(a) - prio(b));
  while (queue.length) {
    let it = queue.shift();
    const place = (y) => bestDay(plan, y, openFor(y), { ...edge, ...out }, fallback, y.date, { swapStrength: true, legs3: wide });
    let r = place(it);
    if (floor.has(it.id) && r?.replace && isStr(r.replace)) {
      const u = r.replace, to = bestDay(plan, u, open.filter((d) => d >= floor.get(it.id) && d !== r.date), { ...edge, ...out }, fallback, r.date);
      if (own.includes(u.id) || !to || to.pen >= 100 || Math.abs(dayNum(to.date) - dayNum(u.date)) > 2) { const r2 = bestDay(plan, it, openFor(it), { ...edge, ...out }, fallback, it.date, { legs3: wide }); if (r2 && r2.pen < 100) r = r2; }
    }
    // No good day for a leg session: upper body instead, never two strength sessions on one day.
    if (wide && isLegs(it) && r?.pen >= 100) { const u = upperOn(it, place, out); if (u && u.r.pen < r.pen) ({ it, r } = u); }
    // No room for it after a skipped day: `off` (not shown), and settle looks further than this week.
    if (floor.has(it.id) && !(r?.pen < 100)) { if (isKey(it) || isStr(it)) aside.push({ ...it, off: true }); continue; }
    if (!r) continue;
    const x = fitTo({ ...it, date: r.date, autoDate: r.date, noGoFrom: it.noGoFrom || (blocked.includes(it.date) ? it.date : undefined) }, plan, r.date, fallback);
    if (!x) continue;
    if (r.replace) { if (floor.has(it.id)) floor.set(r.replace.id, floor.get(it.id)); out[r.date] = out[r.date].filter((y) => y !== r.replace); queue.push(r.replace); queue.sort((a, b) => prio(a) - prio(b)); }
    out[r.date].push(x);
  }
  // A quality ride pushed off a no-go day onto the day before a hard run swaps places with it: the run goes first, on
  // the fresh legs after the off day, and the ride the day after (a ride can follow a hard run in the other sport; the
  // hard-session guard caps it at productive when readiness isn't green). Legs rules unchanged: both days stay key days,
  // and the swap is skipped if heavy legs sit the day before the run.
  for (const d of open) {
    const n = addDays(d, 1);
    if (!open.includes(n)) continue;
    const q = out[d].find((y) => y.kind === 'bike' && y.quality && y.noGoFrom);
    const r = out[n].find((y) => y.kind === 'run' && (y.role === 'runQ' || y.role === 'runI') && !y.noGoFrom);
    if (!q || !r || (out[addDays(d, -1)] || edge[addDays(d, -1)] || []).some(isLegs)) continue;
    if (out[d].some((y) => y !== q && isKey(y)) || out[n].some((y) => y !== r && isKey(y))) continue;
    const q2 = fitTo({ ...q, date: n, autoDate: n }, plan, n, fallback), r2 = fitTo({ ...r, date: d, autoDate: d, noGoSwap: q.noGoFrom }, plan, d, fallback);
    if (!q2 || !r2) continue;
    out[d] = [...out[d].filter((y) => y !== q), r2];
    out[n] = [...out[n].filter((y) => y !== r), q2];
  }
  // Run-race weeks: run intervals pushed off a no-go day onto the day before the race-pace run would make two hard
  // runs back to back. The race-pace run's day swaps with a later day of the week that has only an easy run (its
  // strength going along, so heavy legs stay on the hard day), when the legs rules still hold: no heavy legs the day
  // before a key session or next to another leg day, no key session the day after (`noGoSpace` on the run).
  for (const d of open) {
    const n = addDays(d, 1);
    if (!open.includes(n) || !out[d].some((y) => y.role === 'runI' && y.noGoFrom)) continue;
    const q = out[n].find((y) => y.role === 'runQ');
    if (!q) continue;
    const ok = (o) => days.every((x, i) => {
      const rest = restAfter(plan, x);
      if (rest && (o[x] || []).some((y) => isKey(y) || (rest.legs && isLegs(y)))) return false;
      const its = o[x] || [], next = o[days[i + 1]] || edge[addDays(x, 1)] || [], prev = o[days[i - 1]] || edge[addDays(x, -1)] || [];
      return !(its.some(isLegs) && (next.some(isKey) || next.some(isLegs) || prev.some(isLegs))) && !(its.some((y) => y.role === 'runQ') && (next.some(isKey) || prev.some(isKey)));
    });
    // (The first free day that also keeps three leg days out of five; without one, just the first.)
    const later = open.filter((x) => x > n);
    for (const [m, strict] of [...(wide ? later.map((x) => [x, true]) : []), ...later.map((x) => [x, false])]) {
      const cardio = out[m].filter((y) => !isStr(y)), stays = out[n].filter((y) => lived(y));
      if (cardio.some((y) => isKey(y) || y.kind !== 'run')) continue;
      // The easy run that was to come here is already done on the other day: only the race-pace run (and its legs) moves.
      if (stays.length && !cardio.length) {
        const go = out[n].filter((y) => !stays.includes(y) && (y === q || isLegs(y))), free = !go.some(isLegs) || !out[m].some(isStr);
        const one = { ...out, [n]: out[n].filter((y) => !go.includes(y)), [m]: [...out[m], ...go.map((y) => fitTo({ ...y, date: m, autoDate: m, ...(y === q ? { noGoSpace: out[d].find((z) => z.role === 'runI').noGoFrom } : {}) }, plan, m, fallback))] };
        if (!free || one[m].some((y) => !y) || !ok(one)) continue;
        Object.assign(out, { [n]: one[n], [m]: one[m] });
        break;
      }
      if (!cardio.length) continue;
      const tryOut = { ...out, [n]: out[m].map((y) => fitTo({ ...y, date: n, autoDate: n }, plan, n, fallback)), [m]: out[n].map((y) => fitTo({ ...y, date: m, autoDate: m, ...(y === q ? { noGoSpace: out[d].find((z) => z.role === 'runI').noGoFrom } : {}) }, plan, m, fallback)) };
      if (tryOut[n].some((y) => !y) || tryOut[m].some((y) => !y) || !ok(tryOut) || (strict && tryOut[m].some(isLegs) && threeLegs({ ...edge, ...tryOut }, m))) continue;
      Object.assign(out, { [n]: tryOut[n], [m]: tryOut[m] });
      break;
    }
  }
  // The swap can take the week's other leg day along: a moved one that now makes three in five is placed again.
  if (wide) for (const d of open) {
    const y = out[d].find((z) => isLegs(z) && z.noGoFrom); if (!y || !threeLegs({ ...edge, ...out }, d)) continue;
    out[d] = out[d].filter((z) => z !== y);
    const place = (z) => bestDay(plan, z, openFor(z), { ...edge, ...out }, fallback, y.noGoFrom, { legs3: true });
    let it = y, r = place(y);
    if (!r || r.pen >= 100 || threeLegs({ ...edge, ...out }, r.date)) { const u = upperOn(y, place, out); if (u) ({ it, r } = u); }
    const x = r && fitTo({ ...it, date: r.date, autoDate: r.date }, plan, r.date, fallback); if (x) out[r.date].push(x); else out[d].push(y);
  }
  // A week with a skipped day has less room: from the day he skipped it on, no heavy legs the day before a key session or next to
  // another leg day, no hard run (or ride) within 48 h of another. What breaks that goes to a day where it fits (legs also as
  // upper body), else it's `off`, for settle to place.
  const skips = blocked.filter((d) => skipped(plan, d)), lo = skips.map((d) => plan.skip[d]).sort().pop();
  const at = (x) => out[x] || edge[x] || [], fits = (y, d) => {
    const by = [...at(addDays(d, -1)), ...at(addDays(d, 1))].filter((z) => z.id !== y.id), its = at(d).filter((z) => z.id !== y.id);
    if (isLegs(y)) return !at(addDays(d, 1)).some(isKey) && !by.some(isLegs) && !its.some(isStr);
    if (isStr(y)) return !its.some(isStr);
    return !isKey(y) || (!its.some(isKey) && (!HARD_INT(y) || ![...by, ...its].some((z) => HARD_INT(z) && z.kind === y.kind)));
  };
  const strict = (y, d) => isLegs(y) || HARD_INT(y) || (floor.has(y.id) && !fits(y, d));
  if (skips.length && plan.tri !== false) for (const d of open.filter((x) => x >= lo)) for (const y of [...out[d]].sort((a, b) => floor.has(b.id) - floor.has(a.id))) {
    if (lived(y) || !strict(y, d) || fits(y, d)) continue;
    out[d] = out[d].filter((z) => z !== y);
    const put = (z) => { const r = bestDay(plan, z, open.filter((x) => x >= lo && fits(z, x)), { ...edge, ...out }, fallback, d, { legs3: wide }); return r && r.pen < 100 && !(r.replace && isStr(z)) ? r : null; };
    let it = y, r = put(y); if (!r && isLegs(y)) { const u = upperOn(y, put, out); if (u) ({ it, r } = u); }
    const x = r && fitTo({ ...it, date: r.date, autoDate: r.date, noGoFrom: undefined }, plan, r.date, fallback);
    if (!x) { aside.push({ ...y, off: true }); continue; }
    if (r.replace) out[r.date] = out[r.date].filter((z) => z !== r.replace);
    out[r.date].push(x);
  }
  // Strength on a day that now has a key cardio session is trimmed like any key day (tri.strengthMinutes).
  for (const d of open) { const key = out[d].some(isKey); for (const it of out[d]) if (isStr(it) && it.fixedFocus) it.keyDay = key; }
  for (const y of aside) (out[y.date] || out[days[0]]).push(y);
  return out;
}
// The days around a week, as the back-to-back rules need them.
function edgesOf(plan, mon, fallback, depth, wide) {
  // The days either side of the week, for the back-to-back rules (next Monday also gets a no-go Tuesday's key sessions).
  const prevSun = addDays(mon, -1), nextMon = addDays(mon, 7), nextTue = addDays(mon, 8);
  // (A day skipped in another week changes that week, not this one.)
  const others = plan.skip ? { ...plan, skip: undefined } : plan, kept = plan.skip ? { ...plan, skip: oldSkips(plan) } : plan;      // (kept: skips of build 72 still count, as they did)
  const edge = { [prevSun]: isNoGo(others, prevSun, fallback) ? [] : rawItems(plan, prevSun, fallback),
    [nextMon]: [...rawItems(plan, nextMon, fallback), ...(isNoGo(others, nextTue, fallback) ? rawItems(plan, nextTue, fallback).filter(isKey) : [])] };
  if (wide) {
    const pm = addDays(mon, -7), pw = depth > 0 ? weekAuto(kept, pm, fallback, depth - 1) : null;
    for (let i = 0; i < 7; i++) { const x = addDays(pm, i), its = pw ? (pw[x] || []).filter((y) => !y.off) : isNoGo(kept, x, fallback) ? [] : rawItems(plan, x, fallback); edge[x] = i === 6 ? its : its.filter(isLegs); }
    // Next week as its pattern has it; legs on a no-go day there usually move to that Monday.
    for (let i = 0; i < 5; i++) {
      const x = addDays(nextMon, i), legs = rawItems(plan, x, fallback).filter(isLegs), at = isNoGo(others, x, fallback) ? nextMon : x;
      if (legs.length && !isNoGo(others, at, fallback)) edge[at] = [...(edge[at] || []).filter((y) => !isLegs(y)), ...legs];
    }
  }
  return edge;
}
// A week with skipped days: the week as he saw it when he skipped (skipSeen: what had been moved, dealt again or added by then),
// then the skipped day's sessions go to the best days left after the day he skipped it on, one skip after the other. Nothing on
// that day itself, or before it, ever changes ("Skipping a later day rewrites today", the check of build 72), and what he changes
// later doesn't lay the week out again. Rules for what moves: no heavy legs the day before a key session or next to other legs, no
// hard run (or ride) within 48 h of another, never two of a kind on a day. What has no place is `off` (not shown): settle looks
// further than this week.
function skipWeek(plan, mon, fallback, depth) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i)), mine = days.filter((d) => skipped(plan, d) && plan.skipSeen?.[d]).sort((a, b) => plan.skip[a].localeCompare(plan.skip[b]) || a.localeCompare(b));
  const bare = { ...plan, skip: Object.fromEntries(Object.entries(plan.skip).filter(([d]) => !mine.includes(d))) }, out = weekAuto(bare, mon, fallback, depth);
  const wide = mon >= (plan.legsFrom || LEGS_FROM), edge = edgesOf(plan, mon, fallback, depth, wide), off = [], ed = (y) => plan.edits?.[y.id] || {}, closed = days.filter((d) => isNoGo(bare, d, fallback));
  for (const s of mine) {
    closed.push(s);
    const seen = plan.skipSeen?.[s], away = (y) => !!(ed(y).date || ed(y).removed) && (!seen || !!seen[y.id]), as = (y) => (seen?.[y.id]?.f ? { ...y, focus: seen[y.id].f } : y);
    const guests = Object.entries(seen || {}).filter(([, g]) => g.d).map(([id, g]) => ({ id, date: g.d, kind: g.k, role: g.r, quality: g.q, focus: g.f, guest: true }));
    // The days as he sees them; what isn't this layout's to move is a guest.
    const view = () => { const v = {}, ids = new Set(); for (const [d, l] of [...Object.entries(edge), ...Object.entries(out)]) v[d] = l.filter((y) => !away(y)).map((y) => { ids.add(y.id); return as(y); }); for (const g of guests) if (!ids.has(g.id)) (v[g.date] ||= []).push(g); return v; };
    let v = view(); const at = (x) => v[x] || [];
    const fits = (y, d) => {
      const prev = at(addDays(d, -1)), next = at(addDays(d, 1)), its = at(d);
      if (isLegs(y)) return !next.some(isKey) && ![...prev, ...next].some(isLegs);
      if (!isKey(y)) return true;
      return !its.some(isKey) && !prev.some(isLegs) && !(y.role === 'runL' && dayNum(d) - dayNum(mon) < 4) && (!HARD_INT(y) || ![...prev, ...next].some((z) => HARD_INT(z) && z.kind === y.kind));      // (a long run less than 5 days after last week's would only be an easy one, longAgain)
    };
    const stays = (y) => ed(y).lived === s || ed(y).stay === s || away(y), fixed = (y) => y.guest || !!ed(y).lived;
    const queue = out[s].filter((y) => !stays(y)); out[s] = out[s].filter(stays);
    const open = days.filter((d) => d > plan.skip[s] && !closed.includes(d));
    queue.sort((a, b) => prio(as(a)) - prio(as(b)));
    // Someone's own week: the whole day moves to the free one; what can't stand there goes the way of a missed one (mixMakeUp).
    if (isMix(plan)) {
      const E = open.find((d) => !at(d).length && queue.every((y) => mixFits(at, as(y), d)));
      for (const y of queue) { const x = E && fitTo({ ...y, date: E, autoDate: E, noGoFrom: s }, plan, E, fallback); if (x) out[E].push(x); else if (isKey(y) || isStr(y)) off.push({ ...y, date: s, off: true }); }
      continue;
    }
    for (let n = 0; queue.length && n < 20; n++) {
      const src = queue.shift(), from = src.date; let it = as(src), up = false; v = view();
      const place = (y, o = {}) => { const r = bestDay(plan, y, open.filter((d) => fits(y, d)), v, fallback, from, { legs3: wide, keep: fixed, ...o }); return r && r.pen < 100 ? r : null; };
      let r = place(it, { swapStrength: true });
      // Legs take an upper-body day only when that one finds a day close by, and not one he had set himself.
      if (r?.replace && isStr(r.replace)) { const u = r.replace, to = bestDay(plan, u, open.filter((d) => d !== r.date), v, fallback, r.date); if (fixed(u) || seen?.[u.id]?.own || !to || to.pen >= 100 || Math.abs(dayNum(to.date) - dayNum(u.date)) > 2) r = place(it); }
      if (!r && isLegs(it)) { const u = upperOn(it, (y) => place(y), v); if (u) { ({ it, r } = u); up = true; } }
      const { noGoSwap, noGoSpace, ...own } = up ? it : src, x = r && fitTo({ ...own, date: r.date, autoDate: r.date, noGoFrom: s }, plan, r.date, fallback);
      if (!x) { if (isKey(it) || isStr(it)) off.push({ ...src, date: s, off: true }); continue; }
      if (r.replace) { const q = out[r.date].find((y) => y.id === r.replace.id); out[r.date] = out[r.date].filter((y) => y !== q); queue.push(q); queue.sort((a, b) => prio(as(a)) - prio(as(b))); }
      out[r.date].push(x);
    }
  }
  for (const d of days) { const key = out[d].some(isKey); for (const it of out[d]) if (isStr(it) && it.fixedFocus) it.keyDay = key; }
  for (const y of off) out[y.date].push(y);
  return out;
}

// ---------------------------------------------------------------- placing a session on another day
const isStr = (it) => it.kind === 'gym' || it.kind === 'tonal';
const isKey = (it) => !isStr(it) && (KEY_ROLES.includes(it.role) || !!it.quality);
const isLegs = (it) => isStr(it) && /lower|Legs/.test(it.focus || '');
export const legsItem = isLegs, keyItem = isKey;
// Dealt again because a strength day was missed: that day's date, or null.
export const dealtFor = (p, it) => { const by = it.asBy?.replace(/!$/, ''); return by ? p.edits[by]?.madeUp || p.edits[by]?.date || by.split(':')[0] : null; };
const prio = (it) => (isKey(it) ? 0 : isLegs(it) ? 1 : isStr(it) ? 2 : it.kind === 'swim' ? 3 : 4);
// A leg session as upper body on its best day: push or pull, not the one the day before or after already has.
function upperOn(it, place, out) {
  const up = upperFor(it), r = place(up); if (!r || r.pen >= 100) return null;
  const on = [-1, 1].flatMap((k) => (out[addDays(r.date, k)] || []).filter(isStr).map((y) => String(y.focus).toLowerCase())), other = TRI_FOCUS[/^push$/i.test(up.focus) ? 'upper' : 'upper2'][up.kind === 'gym' ? 0 : 1];
  return { it: on.includes(up.focus.toLowerCase()) && !on.includes(other.toLowerCase()) ? { ...up, focus: other } : up, r };
}
// Would legs on day d make three leg days within five? (out = {date: items}; d counts as one.)
function threeLegs(out, d) {
  const on = [-4, -3, -2, -1, 0, 1, 2, 3, 4].filter((k) => k === 0 || (out[addDays(d, k)] || []).some(isLegs));
  return on.some((k, i) => i >= 2 && k - on[i - 2] <= 4);
}
// The best day for `it` among `days` (out = {date: items}): no two key sessions on one day or back to back, no heavy
// legs the day before a key session or right after another leg day, one strength session a day, a key session
// takes an easy session's place (returned as `replace`). Easy sessions only go where there's no other cardio — or
// nowhere (null: let go). Closer to the original day wins ties.
function bestDay(plan, it, days, out, fallback, near, { swapStrength = false, dayW = 0.5, keep = null, one = false, legs3 = true } = {}) {
  let best = null;
  for (const d of days) {
    const loc = locationOn(plan, d, fallback);
    if (it.kind === 'swim' && loc === 'hitch') continue;
    if (isStr(it) && !strengthOptions(plan, loc).length) continue;
    const its = out[d] || [], prev = out[addDays(d, -1)] || [], next = out[addDays(d, 1)] || [];
    const cardio = its.filter((y) => !isStr(y));
    let pen = Math.abs(dayNum(d) - dayNum(near)) * dayW + its.length * 5, replace = null;
    // The easy days after a race take no hard session, and no heavy legs at first.
    const rest = restAfter(plan, d);
    if (rest && (isKey(it) || (isLegs(it) && rest.legs))) pen += 150;
    if (isStr(it)) {
      const other = its.find(isStr);
      // A leg day may take an upper-body session's place on a key day (that one moves on to a free day).
      if (other && swapStrength && isLegs(it) && !isLegs(other)) { pen += 20; replace = other; }
      else if (other) pen += 100;
      if (isLegs(it)) {
        if (next.some(isKey)) pen += 60;
        if (prev.some(isLegs) || next.some(isLegs)) pen += 40;
        if (legs3 && threeLegs(out, d)) pen += 45;
        if (its.some(isKey)) pen -= 10;            // hard days hard
      }
    } else if (isKey(it)) {
      if (cardio.some(isKey)) pen += 100;
      else {
        const easy = cardio.find((y) => y.kind !== 'swim' && !/^brick/.test(y.role || '') && !keep?.(y));
        if (easy) replace = easy; else if (cardio.length) pen += one ? 100 : 10;      // one: a single cardio session a day
      }
      if (prev.some(isKey) || next.some(isKey)) pen += 25;
      if (prev.some(isLegs)) pen += 15;
    } else if (it.kind === 'swim') {
      if (its.some((y) => y.kind === 'swim')) pen += 100; else pen += cardio.length * 10;
    } else if (cardio.length) pen += 100;
    if (!best || pen < best.pen) best = { date: d, pen, replace };
  }
  if (!best) return null;
  if (best.pen >= 100 && !isKey(it) && !isStr(it)) return null;   // no room for an easy session: let it go
  return best;
}
// The same session for another day: gym ↔ Tonal by what that place has, nights/days gym, the place's ride.
function fitTo(it, plan, date, fallback) {
  const loc = locationOn(plan, date, fallback);
  if (it.kind === 'swim' && loc === 'hitch') return null;
  if (isStr(it)) {
    const opts = strengthOptions(plan, loc);
    if (!opts.length) return null;
    if (!opts.includes(it.kind)) {
      const kind = loc === 'hitch' ? (opts.includes('gym') ? 'gym' : opts[0]) : (opts.includes('tonal') ? 'tonal' : opts[0]);
      // Its own slot's pair first: Tonal has one legs focus, the gym two different leg days.
      const slot = TRI_FOCUS[String(it.id || '').split(':S:')[1]], pair = [slot, ...Object.values(TRI_FOCUS)].filter(Boolean).find(([g, t]) => (it.kind === 'gym' ? g : t) === it.focus);
      const i = (it.kind === 'gym' ? GYM_ROT : TONAL_ROT).indexOf(it.focus);
      const focus = pair ? pair[kind === 'gym' ? 0 : 1] : i >= 0 ? (kind === 'gym' ? GYM_ROT : TONAL_ROT)[i] : it.focus;
      it = { ...it, kind, focus };
    }
    if (it.kind === 'gym') it = { ...it, profile: isMix(plan) ? 'own' : shiftOn(plan, date) === 'nights' ? 'nights' : 'days' };
    else { const { profile, ...rest } = it; it = rest; }
  } else if (it.kind === 'bike' && !it.tri && RIDES[loc]?.[it.role] && !RIDES[loc][it.role].includes(it.ref)) {
    const list = RIDES[loc][it.role]; it = { ...it, ref: list[weekNo(date) % list.length] };
  }
  return it;
}

// The week pattern's items for one date.
function rawItems(plan, date, fallback) {
  const loc = locationOn(plan, date, fallback);
  const wd = weekday(date), wk = weekNo(date);
  const opts = strengthOptions(plan, loc);
  const hitch = hitchOn(plan, date);
  const out = [];
  const type = typeAt(plan, date);
  if (type.tri !== false) {
    const own = isMix(plan) && weekKind(type) === 'own', W = own ? slotsOn(plan.mix, date) : WEEKS[weekKind(type)][loc][wd];
    const key = W.some((x) => KEY_ROLES.includes(x.as || x));
    for (const w of W) {
      const slot = w.slot || w;
      const id = `${date}:${slot}`;
      if (slot.startsWith('S:')) {
        if (!opts.length) continue;
        const [gymF, tonalF] = TRI_FOCUS[slot.slice(2)];
        // Home = Tonal, offshore = the gym (no alternating on the 70.3 week).
        const kind = loc === 'hitch' ? (opts.includes('gym') ? 'gym' : opts[0]) : (opts.includes('tonal') ? 'tonal' : opts[0]);
        out.push(kind === 'gym'
          ? { id, date, kind, focus: gymF, fixedFocus: true, profile: own ? 'own' : shiftOn(plan, date) === 'nights' ? 'nights' : 'days', keyDay: key, auto: true }
          : { id, date, kind, focus: tonalF, fixedFocus: true, keyDay: key, auto: true });
      } else if (own) {
        // Done away from Forge (a class, a run with another watch): mix.js says what to look for.
        const as = w.as || slot, kind = kindOf(as), lv = levelOf(as); if (kind === 'swim' && loc === 'hitch') continue;
        out.push({ id, date, kind, ref: `eff:${kind}:${lv}:${w.min || 'auto'}${TYPES[kind] ? `:${typeOn(plan.mix, date, kind, lv, !!w.race)}` : ''}`, role: as, quality: lv === 'hard', auto: true, ...(w.race ? { taper: true } : {}) });
      } else if (slot === 'Q' || slot === 'E') {
        const list = RIDES[loc][slot];
        out.push({ id, date, kind: 'bike', ref: slot === 'Q' ? list[wk % list.length] : list[0], quality: slot === 'Q', role: slot, auto: true });
      } else {
        const kind = slot.startsWith('swim') ? 'swim' : slot === 'L' || slot === 'brickB' ? 'bike' : 'run';
        // Once the race is over the plan is back in base (tri.js ':base'), also when looked at from before it.
        const ref = (slot === 'runI' ? RUN_INT : TRI_REF[slot]) + (kind !== 'swim' && plan.race?.date && date > plan.race.date ? ':base' : '');
        out.push({ id, date, kind, ref, role: slot, tri: true, auto: true });
      }
    }
    const rest = restAfter(plan, date);
    if (rest) { const one = out.map((y) => easyAfter(y, rest, loc)).filter(Boolean); return one.filter((y, i) => !(y.kind === 'bike' && one.findIndex((z) => z.kind === 'bike') < i)); }
    return out;
  }
  let sIdx = PATTERN[loc].slice(0, wd).flat().filter((x) => x === 'S').length;
  let qIdx = PATTERN[loc].slice(0, wd).flat().filter((x) => x === 'Q').length;
  for (const slot of PATTERN[loc][wd]) {
    const id = `${date}:${slot}`;
    if (slot === 'S') {
      if (!opts.length) continue;
      const n = wk * 3 + sIdx++;
      // Both switched on: the place's usual option, alternating with the other.
      const primary = loc === 'hitch' ? (opts.includes('gym') ? 'gym' : opts[0]) : (opts.includes('tonal') ? 'tonal' : opts[0]);
      const kind = opts.length > 1 && n % 2 ? opts.find((k) => k !== primary) : primary;
      out.push(kind === 'gym'
        ? { id, date, kind, focus: GYM_ROT[n % 3], profile: shiftOn(plan, date) === 'nights' ? 'nights' : 'days', auto: true }
        : { id, date, kind, focus: TONAL_ROT[n % 3], auto: true });
    } else {
      const list = RIDES[loc][slot];
      const ref = slot === 'Q' ? list[(wk * 2 + qIdx++) % list.length] : list[0];
      out.push({ id, date, kind: 'bike', ref, quality: slot === 'Q', role: slot, auto: true });
    }
  }
  return out;
}

const weekOff = (plan, date, fallback) => autoItems(plan, date, fallback).filter((y) => y.off).map(({ off, ...y }) => y);
// Every item whose (possibly moved) date falls in [from, to].
export function itemsIn(plan, from, to, fallback) {
  const out = [];
  // Look a month either side so moved items land where they were moved to.
  for (let d = addDays(from, -31); d <= addDays(to, 31); d = addDays(d, 1)) {
    for (const it of autoItems(plan, d, fallback)) {
      const e = plan.edits[it.id];
      if (e?.removed || (it.off && !e?.date)) continue;
      // e.rp: race-power minutes folded in from a missed quality session (tri.resolve ':rpN') — only a tri: workout
      // takes the flag (a library or generated workout picked in its place would no longer resolve).
      const rpRef = e?.rp && String(e.ref || it.ref || '').startsWith('tri:');
      // e.extend: minutes of an easy ride made longer to carry a long run that was let go (extendRide).
      const ext = e?.extend && !e.ref && it.role === 'E';
      // A make-up, or a session shifted to make room for one, is still the plan's own (its ref / focus only follow the
      // place it moved to) until Korey changes the workout himself (e.picked).
      const byApp = e && !e.picked && (e.madeUp || e.shiftedBy);
      const own = byApp ? it.auto : e && !(e.kind || e.ref || e.focus);
      // A moved session is always the one for the place it's in now (a hitch entered later turns Tonal into the gym, a
      // night shift the days gym into the nights one), unless Korey picked the workout.
      const fit = e?.date && e.date !== it.date && (byApp || own) ? fitTo({ ...it, date: e.date }, plan, e.date, fallback) : null;
      const here = fit ? { ...it, kind: fit.kind, focus: fit.focus, profile: fit.profile, ref: fit.ref } : it;
      const len = ext && Math.min(e.extend, locationOn(plan, e.date || it.date, fallback) === 'hitch' ? 75 : 90);
      const x = e ? { ...here, ...e, ...(fit ? { kind: here.kind, focus: here.focus, profile: here.profile, ref: here.ref } : {}), ...(rpRef ? { ref: `${e.ref || it.ref}:rp${e.rp}` } : {}), ...(ext ? { extend: len, ref: `gen:Endurance:auto:${len}` } : {}), auto: own, moved: !!e.date && e.date !== it.date && !e.pin, origin: it.date } : it;
      // A long run right after one that was made up late in the week is an easy run (longAgain).
      if (e?.short && it.role === 'runL' && own) { x.role = 'runE'; x.ref = TRI_REF.runE; }
      // Another kind of training from today, the day after hard intervals (calmAfter).
      if (e?.calm && own && it.kind === 'run') { x.role = 'runE'; x.ref = TRI_REF.runE; x.quality = false; }
      // Dealt again after a missed strength day: the freshest muscles first (redeal).
      if (e?.as && !e.picked && !e.focus && isStr(x)) x.focus = TRI_FOCUS[e.as][x.kind === 'gym' ? 0 : 1];
      // A missed leg day made up as upper body (makeUp).
      if (e?.upper && !e.picked && isLegs(x)) x.focus = TRI_FOCUS[e.upper][x.kind === 'gym' ? 0 : 1];
      if (x.date >= from && x.date <= to) out.push(x);
    }
  }
  for (const a of plan.added) if (!a.removed && a.date >= from && a.date <= to) out.push({ ...a, added: true });
  // Strength that shares its day with a key ride or run after a move is trimmed like any key day.
  const keyDays = new Set(out.filter(isKey).map((y) => y.date));
  for (const y of out) if (isStr(y) && y.fixedFocus) y.keyDay = keyDays.has(y.date);
  // Endurance first, lifting after (or later in the day) so the key ride/run is done fresh.
  const order = { bike: 0, run: 1, swim: 2, gym: 3, tonal: 3 };
  // An easy ride on the day of a key run comes after it.
  const ord = (y) => (y.kind === 'bike' && y.role === 'E' && out.some((z) => z.date === y.date && z.kind === 'run' && isKey(z)) ? 1.5 : order[y.kind] ?? 3);
  return out.sort((a, b) => a.date.localeCompare(b.date) || ord(a) - ord(b));
}
export const itemsOn = (plan, date, fallback) => itemsIn(plan, date, date, fallback);

// ---------------------------------------------------------------- editing (each returns a new plan)
const clone = (p) => structuredClone(p);
// Sessions shifted to make room for make-up `id` go back where they were — all of them or none: once one of them was
// done on its new day, or its old day has passed, putting only the rest back could stack two hard runs. (An easy
// or upper-body session whose old day has passed goes back to it as missed.) Nothing goes back to today once something
// was done today: it would be ticked off by that workout. done(id) → was that session done. What Korey did to a shifted
// session himself (removed it, picked another workout) stays. False when they stay.
// The day a session has without any edit.
function homeOf(p, id, fallback) {
  const d0 = id.split(':')[0]; if (!/^\d{4}-/.test(d0)) return null;
  for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) if (autoItems(p, addDays(d0, k), fallback).some((y) => y.id === id)) return addDays(d0, k);
  return d0;
}
function unshift(p, id, today, { done = null, doneToday = false, fallback = 'home' } = {}) {
  const ids = Object.keys(p.edits).filter((k) => p.edits[k].shiftedBy === id), gave = Object.keys(p.edits).filter((k) => p.edits[k].gave?.to === id);
  const easy = (k) => /:(E|runE|S:upper2?)$/.test(k);
  const did = (k, e) => !!e.lived || (done ? (e.date || '') <= today && done(k) : (e.date || '') < today || (doneToday && e.date === today));
  if (ids.some((k) => { const e = p.edits[k]; return did(k, e) || ((e.from || '') < today && !easy(k)) || (doneToday && e.from === today); })) return false;
  // Shifted twice, the day before the first shift can be over by now: a key session or leg day stays where it is.
  if (ids.some((k) => { let b = p.edits[k].before; while (b?.shiftedBy === id) b = b.before; return !easy(k) && (b?.date || homeOf(p, k, fallback)) < today; })) return false;
  if (gave.some((k) => { const e = p.edits[k]; return did(k, e) || e.gave.was < today || (doneToday && e.gave.was === today); })) return false;
  for (const k of gave) { const { gave: g, ...rest } = p.edits[k]; p.edits[k] = { ...rest, date: g.was }; }   // a make-up that had moved over for it
  for (const k of ids) {
    const e = p.edits[k], own = e.picked ? Object.fromEntries(['kind', 'ref', 'focus', 'profile', 'minutes'].filter((f) => e[f] !== undefined).map((f) => [f, e[f]])) : {};
    // Shifted twice: back to where the earlier make-up had put it.
    let was = e.before; while (was?.shiftedBy === id) was = was.before;
    const b = { ...(was || {}), ...own, ...(e.removed && !e.replacedBy ? { removed: true } : {}) };
    if (Object.keys(b).length) p.edits[k] = b; else delete p.edits[k];
  }
  return true;
}
// The easy sessions a make-up took the place of come back.
function giveBack(p, id) {
  for (const [k, e] of Object.entries(p.edits)) if (e.replacedBy === id) { const { removed, replacedBy, ...rest } = e; if (Object.values(rest).some((v) => v !== undefined)) p.edits[k] = rest; else delete p.edits[k]; }
  p.added = p.added.map((a) => { if (a.replacedBy !== id) return a; const { removed, replacedBy, ...rest } = a; return rest; });
}
// A make-up you move or remove yourself stops being a make-up: the session it took the place of comes back — unless other
// sessions are still shifted around it (then their days are taken; Today offers a ride for a day left without cardio).
function release(p, id) {
  if (!Object.values(p.edits).some((e) => e.shiftedBy === id)) giveBack(p, id);
}
export function moveItem(plan, item, date) {
  const p = clone(plan);
  release(p, item.id);
  if (item.added) p.added = p.added.map((a) => { if (a.id !== item.id) return a; const { madeUp, before, ...rest } = a; return { ...rest, date }; });
  else p.edits[item.id] = { ...p.edits[item.id], date: date === (item.origin || item.autoDate || item.id.split(':')[0]) ? undefined : date, madeUp: undefined, before: undefined, easier: undefined, tries: undefined, shiftedBy: undefined, from: undefined, gave: undefined };
  if (p.edits[item.id] && !Object.values(p.edits[item.id]).some((v) => v !== undefined)) delete p.edits[item.id];
  return p;
}
export function changeItem(plan, item, patch) {
  const p = clone(plan);
  // Legs after all: the note that they were swapped goes too.
  if (patch.focus && p.edits[item.id]?.legsDid && p.comp?.log) p.comp.log = p.comp.log.filter((x) => !x.text.startsWith(`${wdName(item.date)}'s leg day is upper body instead`));
  if (item.added) p.added = p.added.map((a) => { if (a.id !== item.id) return a; const { support, ...rest } = a; return { ...(patch.ref || patch.kind ? rest : a), ...patch }; });
  else {
    // A different workout drops the race-power minutes folded into this one (they were for the planned session).
    const { rp, folded, extend, extendFor, ...rest } = p.edits[item.id] || {};
    const own = rest.madeUp || rest.shiftedBy ? { picked: true } : {};
    p.edits[item.id] = { ...(patch.ref || patch.kind ? rest : p.edits[item.id]), ...patch, ...(patch.focus ? { upper: undefined, legsDid: undefined, as: undefined, asBy: undefined } : {}), ...own };
  }
  return p;
}
export function removeItem(plan, item, { today = iso(), doneToday = false, fallback = 'home' } = {}) {
  const p = clone(plan);
  if (item.madeUp) { unshift(p, item.id, today, { doneToday, fallback }); } release(p, item.id);
  if (item.added) p.added = p.added.filter((a) => a.id !== item.id);
  else p.edits[item.id] = { ...p.edits[item.id], removed: true };
  return p;
}
// Korey: "add a button to skip day on calendar. And adjust plan accordingly". The day gets nothing (isNoGo); its key sessions go
// to the best days left that week, strength to a free one, easy ones where there's room (weekAuto), the rest as for a missed
// day (settle). What he had added there goes too, and comes back with the day.
// The sessions of that week that aren't where, or what, the week's own layout has them: { id: { d day, f focus, k kind, r role,
// q quality, own: he set it himself } | { x: 1 } (taken off) }.
function seenNow(plan, date, fallback) {
  const mon = mondayOf(date), a = addDays(mon, -1), z = addDays(mon, 7), out = {}, own = (e) => !!e.picked || (!!e.focus && !(e.madeUp || e.shiftedBy));
  for (const y of itemsIn(plan, a, z, fallback)) { const e = plan.edits[y.id]; if (y.added || e?.date || e?.focus || e?.as || e?.upper || e?.picked || e?.short || e?.calm) out[y.id] = { d: y.date, k: y.kind, ...(y.focus ? { f: y.focus } : {}), ...(y.role ? { r: y.role } : {}), ...(y.quality ? { q: true } : {}), ...(e && own(e) ? { own: true } : {}) }; }
  for (const [id, e] of Object.entries(plan.edits)) if (!out[id] && (e.removed || e.date) && id.slice(0, 10) >= addDays(a, -7) && id.slice(0, 10) <= addDays(z, 7)) out[id] = { x: 1 };
  return out;
}
export function skipDay(plan, date, { today = iso(), fallback } = {}) {
  const p = clone(plan);
  p.skip = { ...(p.skip || {}), [date]: today };
  p.skipSeen = { ...(p.skipSeen || {}), [date]: seenNow(plan, date, fallback) };
  p.added = p.added.map((a) => (a.date === date && !a.removed ? { ...a, removed: true, skipped: date } : a));
  // (Near days: the plan check looks at what he had moved there.)
  if (!nearSkip(date, today)) for (const [k, e] of Object.entries(p.edits)) if (e.date === date && !e.removed) { const { date: _, ...b } = e; if (Object.keys(b).length) p.edits[k] = b; else delete p.edits[k]; }
  return p;
}
const SKIP_AS = /:skip!$/;
export function unskipDay(plan, date, { today = iso(), acts = {}, fallback } = {}) {
  const p = clone(plan), { [date]: _, ...rest } = p.skip || {}, at = new Map(itemsIn(plan, addDays(today, -21), addDays(today, 28), fallback).map((y) => [y.id, y.date]));
  p.skip = rest;      // (its skipSeen goes with the next check, which still needs to know the week as it was)
  p.comp = { ...(p.comp || {}), had: plan.edits };
  // What the skip had changed goes back as it was, unless it's trained, over or changed since.
  const over = (k) => { const x = at.get(k); return !!x && (x < today || (x === today && doneOn(plan, k, x, acts, fallback))); }, was = p.skipUndo?.[date];
  if (was) { for (const [k, [b, a]] of Object.entries(was)) if (!over(k) && JSON.stringify(p.edits[k] || null) === JSON.stringify(a)) { if (b) p.edits[k] = b; else delete p.edits[k]; } const { [date]: _u, ...u } = p.skipUndo; p.skipUndo = u; if (!Object.keys(u).length) delete p.skipUndo; }
  p.comp = { ...(p.comp || {}), legs: { ...(p.comp?.legs || {}), [date]: legDays(plan, date, { today, fallback, acts }) } };      // (keepLegs)
  p.added = p.added.map((a) => { if (a.skipped !== date) return a; const { removed, skipped: _s, ...b } = a; return b; });
  if (p.comp?.log) p.comp.log = p.comp.log.filter((x) => x.skip !== date);
  // Legs trained the day before meanwhile: a key session that would come back to this day stays where the skip had put it.
  const eve = addDays(date, -1);
  if (eve <= today && itemsOn(plan, eve, fallback).some((y) => isLegs(y) && doneOn(plan, y.id, eve, acts, fallback))) {
    let any = false; for (const y of itemsOn(p, date, fallback)) { const x = at.get(y.id); if (isKey(y) && y.kind !== 'swim' && y.auto && x > date && !over(y.id)) { p.edits[y.id] = { ...(p.edits[y.id] || {}), date: x }; any = true; } }
    // Then the week's other hard and strength sessions stay where the skip had them too, or two would meet.
    if (any) for (const y of itemsIn(p, addDays(date, 1), addDays(mondayOf(date), 6), fallback)) { const x = at.get(y.id); if ((isKey(y) || isStr(y)) && y.kind !== 'swim' && y.auto && x && x !== y.date && x > today && !over(y.id) && !p.edits[y.id]?.date) p.edits[y.id] = { ...(p.edits[y.id] || {}), date: x }; }
  }
  // What was dealt for skipped days comes off the days still ahead (the check deals the others again); what's trained or over keeps it.
  for (const [k, e] of Object.entries(p.edits)) if (SKIP_AS.test(e.asBy || '')) { const { as, asBy, asOld, ...b } = e, x = at.get(k) || e.date || k.split(':')[0], c = x < today || (x === today && (date !== today || doneOn(plan, k, x, acts, fallback))) ? { ...b, as } : { ...b, ...(asOld || {}) }; if (Object.keys(c).length) p.edits[k] = c; else delete p.edits[k]; }
  return p;
}
// What skipping a day did, from the plan before and after: `text` in full (the plan's log), `short` for the message.
export function skipSaid(before, after, date, { today = iso(), fallback, name = sessionName, done = () => false } = {}) {
  const from = mondayOf(addDays(date, -7)), to = addDays(date, 20), was = itemsIn(before, from, to, fallback).filter((y) => y.date >= today && !done(y)), now = new Map(itemsIn(after, from, to, fallback).filter((y) => y.date >= today).map((y) => [y.id, y]));
  const on = (x) => (rel && x === today ? 'today' : rel && x === addDays(today, 1) ? 'tomorrow' : wdDay(x, today)), uniq = (l) => [...new Set(l)];
  const all = was.map((y) => ({ y, z: now.get(y.id) || null, own: y.date === date })).filter((m) => (m.own ? m.z?.date !== date : !m.z || m.z.date !== m.y.date));
  const say = (l) => [...uniq(l.filter((m) => m.z).map((m) => m.z.date).sort()).map((x) => `${cap(on(x))}: ${uniq(l.filter((m) => m.z?.date === x).map((m) => name(m.z))).join(', ')}.`), ...(l.some((m) => !m.z) ? [`Let go: ${uniq(l.filter((m) => !m.z).map((m) => name(m.y))).join(', ')}.`] : [])].join(' ');
  let rel = false;      // (the log is read on other days too)
  const ids = new Set(was.map((y) => y.id)), more = [...now.values()].filter((y) => !ids.has(y.id) && !y.added).length;      // (a missed one that's made up now)
  const own = all.filter((m) => m.own), rest = all.length - own.length + more, text = `${cap(on(date))} skipped. ${all.length ? say(all) : 'Nothing else changes.'}`; rel = true; const head = `${cap(on(date))} skipped.`;
  return { text, short: `${head} ${own.length ? say(own) : rest ? '' : 'Nothing else changes.'}${rest ? ` ${rest} other session${rest > 1 ? 's' : ''} changed to fit.` : ''}`.replace(/  +/g, ' ').trim() };
}
// The order to offer strength in on a day (the + list, "Change to", "Add a strength session"): Korey: "Says built by freshest
// first but when you pull up to build legs is first when it should be push". What the plan trains that day comes first, then
// the group that will have waited longest by then: done sessions and those planned before that day count. Trained the day
// before, or coming the day after, goes behind; so do legs the day before a key session. → [{ g, days, planned, why }]
const groupsOf = (it) => { const f = String(it.focus || ''); return /lower|legs/i.test(f) ? ['legs'] : /^push$/i.test(f) ? ['push'] : /^pull$/i.test(f) ? ['pull'] : /^upper$/i.test(f) ? ['push', 'pull'] : /^full/i.test(f) ? ['legs', 'push', 'pull'] : []; };
export function freshOrder(p, date, { today = iso(), fallback, acts = {}, last = {}, skip = null } = {}) {
  const past = { legs: null, push: null, pull: null }, put = (g, x) => { if (g in past && (!past[g] || x > past[g])) past[g] = x; };
  for (const g of GROUPS) if (last[g] && last[g] < date) put(g, last[g]);
  const all = itemsIn(p, addDays(today < date ? today : date, -21), addDays(date, 1), fallback).filter((y) => isStr(y) && y.id !== skip), on = (x) => all.filter((y) => y.date === x);
  for (let x = addDays(today < date ? today : date, -21); x < date; x = addDays(x, 1)) {
    const got = (acts[x] || []).filter((a) => a.kind === 'gym' || a.kind === 'tonal');
    if (got.length) for (const g of got.some((a) => a.groups?.length) ? got.flatMap((a) => a.groups || []) : on(x).flatMap(groupsOf)) put(g, x);
    else if (x >= today) for (const g of on(x).flatMap(groupsOf)) put(g, x);
  }
  const here = on(date), plans = here.filter((y) => y.auto).flatMap(groupsOf), next = on(addDays(date, 1)).flatMap(groupsOf), key = itemsIn(p, addDays(date, 1), addDays(date, 1), fallback).some(isKey);
  return GROUPS.map((g) => {
    const days = past[g] ? dayNum(date) - dayNum(past[g]) : 60, planned = here.some((y) => groupsOf(y).includes(g));
    const why = planned ? 'already planned this day' : days <= 1 ? 'trained the day before' : next.includes(g) ? 'planned the day after' : g === 'legs' && key ? 'hard session the day after' : '';
    return { g, days, planned, why, rank: plans.includes(g) ? -1000 : (why && !planned ? 100 : 0) - days };
  }).sort((a, b) => a.rank - b.rank).map(({ rank, ...x }) => x);
}
export function addItem(plan, item) {
  const p = clone(plan);
  p.added.push({ id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...item });
  return p;
}
// Undo every move/change/removal from a date on (keeps what you added, what's done, and the days that are over). A
// make-up group with a session already done or behind you stays whole: half of it would put two hard runs back to back.
export function resetFrom(plan, date, { acts = {}, fallback } = {}) {
  const p = clone(plan);
  const at = new Map(itemsIn(p, addDays(date, -14), addDays(date, 35), fallback).map((y) => [y.id, y.date]));
  const day = (id) => at.get(id) || p.edits[id]?.date || id.split(':')[0];
  const over = (id) => at.has(id) && (day(id) < date || (day(id) === date && doneOn(p, id, date, acts, fallback)));
  const group = (id) => { const e = p.edits[id] || {}; return e.shiftedBy || e.replacedBy || id; };
  // A session a new schedule put on a day that was already over (Forge moved it here) stays too: it never had its chance.
  const kept = (id) => { const e = p.edits[id]; if (!e.madeUp || !byForge(e) || !at.has(id) || day(id) < date) return false; const h = homeOf(p, id, fallback); return h < date && h !== e.madeUp; };
  const lived = new Set(Object.keys(p.edits).filter((id) => over(id) || p.edits[id].lived || kept(id)).map(group));
  for (const id of Object.keys(p.edits)) if ((day(id) >= date || id.split(':')[0] >= date) && !over(id) && !lived.has(group(id)) && !p.edits[id].pin) {
    // A make-up of Forge's own goes with it, but the session it was for is looked at again (it stayed "already looked at").
    const e = p.edits[id];
    for (const x of [e.madeUp && id, e.extendFor?.id, ...(e.folded || []).map((f) => f.id)].filter(Boolean)) for (const k of Object.keys(p.comp?.done || {})) if (k.startsWith(`${x}@`)) delete p.comp.done[k];
    delete p.edits[id];
  }
  for (const x of [...Object.values(p.edits), ...p.added]) if (x.replacedBy && !p.edits[x.replacedBy]) { delete x.removed; delete x.replacedBy; }
  for (const [id, e] of Object.entries(p.edits)) if (!Object.values(e).some((v) => v !== undefined)) delete p.edits[id];
  // Skipped days from here on are normal days again.
  if (p.skip) for (const d of Object.keys(p.skip)) if (d >= date) { p.skip = Object.fromEntries(Object.entries(p.skip).filter(([k]) => k !== d)); p.added = p.added.map((a) => { if (a.skipped !== d) return a; const { removed, skipped: _s, ...b } = a; return b; }); }
  // Checked again at once, without the notes about moves that are gone.
  if (p.comp) { p.comp.log = (p.comp.log || []).filter((x) => !isChange(x.text)); delete p.comp.ran; }
  return p;
}
// Drop edits and added items more than ~10 weeks old so the stored plan stays small.
export function prune(plan, today = iso()) {
  const p = clone(plan), cut = addDays(today, -70);
  for (const id of Object.keys(p.edits)) if (id.split(':')[0] < cut) delete p.edits[id];
  p.added = p.added.filter((a) => a.date >= cut);
  if (p.skip) p.skip = Object.fromEntries(Object.entries(p.skip).filter(([d]) => d >= cut));
  if (p.skipSeen) { p.skipSeen = Object.fromEntries(Object.entries(p.skipSeen).filter(([d]) => p.skip?.[d])); if (!Object.keys(p.skipSeen).length) delete p.skipSeen; }
  if (p.skipUndo) { p.skipUndo = Object.fromEntries(Object.entries(p.skipUndo).filter(([d]) => p.skip?.[d])); if (!Object.keys(p.skipUndo).length) delete p.skipUndo; }
  p.hitches = p.hitches.filter((h) => h.end >= addDays(today, -180));
  if (p.locOverride) for (const d of Object.keys(p.locOverride)) if (d < addDays(today, -28)) delete p.locOverride[d];   // settle keeps past days' places here
  if (p.past) { p.past = p.past.filter((x) => x.to >= cut); if (!p.past.length) delete p.past; }
  return p;
}

// ---------------------------------------------------------------- matching what you actually did
// acts: [{ kind:'bike'|'run'|'gym'|'tonal', date, name, ... }]. Each planned item claims one matching activity.
export function matchDay(items, acts) {
  // (A run Forge had to cut short after a small part of it, `part`, ticks nothing off: main.js partRun.)
  const left = acts.filter((a) => !a.part), part = acts.filter((a) => a.part);
  const strength = (k) => k === 'gym' || k === 'tonal';
  const cardio = (k) => k === 'bike' || k === 'run' || k === 'row';
  const res = items.map((it) => ({ item: it, act: null }));
  // Same kind first for every item, then stand-ins (Tonal for gym, a ride for a run): on a long-ride + brick-run day
  // where only the run was done, the run claims the run, and the ride shows as missed.
  // (The day's own session before one that's already a make-up from another day.)
  // (An extra to fill the strain target comes last, and only a workout of its own kind started after he added it does it.)
  const own = res.filter((r) => !r.item.fill), turn = [...own.filter((r) => !r.item.madeUp), ...own.filter((r) => r.item.madeUp), ...res.filter((r) => r.item.fill)];
  const fits = (it, a) => !it.fill || (a.kind === it.kind && !(a.at < it.at));
  const take = (ok) => { for (const r of turn) { if (r.act) continue; const i = left.findIndex((a) => fits(r.item, a) && ok(r.item, a)); if (i >= 0) r.act = left.splice(i, 1)[0]; } };
  // Two of a kind on one day: the hard one done is the hard one planned, an easy one the easy one (a.int, from the guard's
  // classify — a race-pace run used to tick off the day's easy run, and the race-pace run then counted as missed).
  take((it, a) => a.kind === it.kind && a.int === true && HARD_INT(it));
  take((it, a) => a.kind === it.kind && a.int === false && !HARD_INT(it));
  take((it, a) => a.kind === it.kind);
  take((it, a) => (strength(it.kind) && strength(a.kind)) || (cardio(it.kind) && cardio(a.kind) && !(it.kind === 'run' && HARD_INT(it) && a.int === false)));   // an easy spin isn't the intervals
  return { planned: res, extra: [...left, ...part] };
}

// ---------------------------------------------------------------- making up missed sessions
// Korey: "If I miss a day training adjust schedule to compensate and correct itself for the best efficiency."
// Once a day (after the activities have loaded), every planned session of the last few days with nothing done is
// looked at once, the most important cardio first (keyOrder): key sessions (quality / long / race-pace / intervals /
// brick ride), strength and home swims move to the best day in the next 5 — today when the rules allow — taking an easy
// session's place if needed, never stacking two key sessions, no heavy legs before a key day, never onto a no-go day.
// On a run-race week a missed key run may also shift the coming ones a day or two so the hard runs keep their 48 h
// (replanRun). Not made up: easy sessions (no value catching up junk miles), a session whose next one is within 3 days
// anyway, one that was already a make-up (the most important run gets one more try), anything 3 days before the race.
// acts: { date: [act] } as matchDay takes them. Returns { plan, notes } — notes in plain words for a toast/card.
export const ROLE_NAME = { Q: 'quality ride', E: 'easy ride', L: 'long ride', R: 'recovery spin', runE: 'easy run', runQ: 'race-pace run', runI: 'run intervals',
  runL: 'long run', brickB: 'brick ride', brickR: 'brick run', swim: 'swim', swimQ: 'swim', swimL: 'long swim', rowQ: 'hard row', rowE: 'easy row', rowL: 'long row' };
const FOCUS_NAME = { lower: 'legs', lowerA: 'heavy legs', lowerB: 'legs', Legs: 'legs', upper: 'upper body', pull: 'pull', Pull: 'pull', push: 'push', Push: 'push', full: 'full body', Core: 'core' };
// No race: Thursday's run is tempo, not race pace (main.js raceTabLabel sets it with the race type).
export const WORDS = { power: 'race power' };
// Someone's own week says it the way its pages do.
const OWN_NAME = { Q: 'hard ride', runI: 'hard run', L: 'long ride' }, KOREY_NAME = Object.fromEntries(Object.keys(OWN_NAME).map((k) => [k, ROLE_NAME[k]]));
export function setOwn(on) { Object.assign(ROLE_NAME, on ? OWN_NAME : KOREY_NAME); }
export function setFit(on) { ROLE_NAME.runQ = on ? 'tempo run' : 'race-pace run'; WORDS.power = on ? 'tempo' : 'race power'; }
export const sessionName = (it) => (isStr(it) ? `${it.kind === 'tonal' ? 'Tonal' : 'gym'} ${FOCUS_NAME[it.focus] || 'strength'}` : ROLE_NAME[it.role] || KIND_LABEL[it.kind]?.toLowerCase() || 'workout');
const wdDay = (d, today) => (Math.abs(dayNum(d) - dayNum(today)) < 7 ? wdName(d) : parse(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));
const wdName = (d) => parse(d).toLocaleDateString('en-US', { weekday: 'short' });
// "intervals" is plural.
const plural = (t) => t.replace(/(intervals(?: \(already a make-up\))?) was missed/g, '$1 were missed').replace(/intervals moves to/g, 'intervals move to').replace(/intervals is (back|now|on)/g, 'intervals are $1');
const dayName = (d, today) => (d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : wdName(d));
const wdDate = (d) => parse(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
// minutesOf(item) → a planned session's minutes (main.js compiles the workout), for "is this weekend day really long".
// roomOf(item, n) → how many of n more race-power minutes the long session can really take (main.js resolves it with
// and without the extra; tri.resolve keeps 30 min steady), for the fold-in. Without it the full amount is assumed.
// phase: the race phase now ('base' … 'taper'), for which session matters most.
// What a note says it changed (the rest is only "let go"), for the toast and the Calendar card.
export const isChange = (note) => /moved to|turned up|back on|grows to|goes into|easy run instead|upper body instead|comes off:|the plan adapts|^New schedule|^Plan fixed/.test(note);
const doneOn = (p, id, date, acts, fallback) => matchDay(itemsOn(p, date, fallback), acts[date] || []).planned.some((y) => y.item.id === id && y.act);
// Make-ups still open whose own day now shows the session done (the activity arrived late).
const lateOwn = (p, { today, fallback, acts }) => itemsIn(p, addDays(today, -10), addDays(today, 7), fallback).filter((it) => {
  if (!it.madeUp || it.madeUp >= today || (it.date <= today && doneOn(p, it.id, it.date, acts, fallback))) return false;
  const { madeUp, ...own } = it, its = itemsOn(p, madeUp, fallback), got = acts[madeUp] || [];
  const act = matchDay([...its, own], got).planned.at(-1).act; if (!act) return false;
  // Another session's workout stays that one's — unless a hard run had been taken for an easy or long one.
  const had = matchDay(its, got).planned.find((r) => r.act === act);
  return !had || (HARD_INT(it) && act.int === true && !HARD_INT(had.item));
});
// A make-up called missed (compensate put the runs it had shifted back) that was done after all: [id, edit].
const lateMade = (p, { fallback, acts }) => Object.entries(p.edits).filter(([id, e]) => e.put && doneOn(p, id, e.date, acts, fallback));
// ---------------------------------------------------------------- a changed schedule
// Korey: "add hitch issue". Make-ups and the sessions shifted for them sit on fixed days, chosen for the schedule of
// that moment; a hitch entered (or moved, or deleted), other no-go days, the Home switch or another race type changes the
// week under them. comp.where = the schedule the plan was last checked with; when it's different now, `settle`:
//  1. leaves the days that are over as they were lived — a hitch entered late never plans done work again;
//  2. takes back the coming moves if the days around them changed, and hands them over to be placed again (`loose`);
//  3. does the same for sessions the new week puts on a day that's already over.
const WHERE = ['hitches', 'modes', 'locOverride', 'noGo', 'skip', 'tri', 'raceType', 'past', 'race', 'raced', 'legsFrom'];
// Skipped days count as seen once their whole week can be dealt (its Sunday within 10 days): one further ahead is laid out by the
// week itself, and looked at when it comes near. An older version of the app leaves `skip` out: then none was seen.
const nearSkip = (x, today) => addDays(mondayOf(x), 6) <= addDays(today, 10);
const skipsOf = (p, today, near) => { const l = Object.entries(p.skip || {}).filter(([x]) => nearSkip(x, today) === near); return l.length ? Object.fromEntries(l) : null; };
// (Everything but the skipped days, in a fixed order.)
const bareWhere = (w) => JSON.stringify([...WHERE.filter((k) => k !== 'skip').map((k) => w[k] ?? null), w.fallback]);
const seenWhere = (p, w, today) => ({ ...w, skip: { ...(skipsOf(p, today, false) || {}), ...(w.skip || {}) } });
const whereOf = (p, fallback, today) => ({ ...Object.fromEntries(WHERE.map((k) => [k, clone(p[k] ?? null)])), skip: skipsOf(p, today, true), fallback });
const isEasy = (it) => !isStr(it) && !isKey(it) && (it.kind === 'run' || it.kind === 'bike' || it.kind === 'row');
const newSchedule = (t) => `New schedule: ${t.replace(/ (was|were) missed( again)? — /, ' — ')}`;
const byForge = (e) => !!(e.madeUp || e.shiftedBy) && !e.picked && !e.removed;
const sameDays = (a, b, from, to, f) => { for (let x = from; x <= to; x = addDays(x, 1)) if (f(a, x) !== f(b, x)) return false; return true; };
// Run-race weeks have one cardio session a day (Korey, Dec 2026: "Today's workouts have dual runs and a workout. This
// seems a bit much"). What breaks that, or the spacing, in the coming days: `easy` = easy runs / rides sharing a day with
// another cardio session, `key` = a run Forge placed that sits with or next to another hard run, or a long run less than
// 5 days from the next one. Sessions Korey put on a day himself don't count.
function crowded(p, today, fallback, raceDate = null) {
  const out = { easy: [], key: false };
  // A session Forge put on what is a day off now, in any week.
  out.off = Object.values(p.edits).some((e) => byForge(e) && (e.date || '') >= today && isNoGo(p, e.date, fallback));
  if (p.tri === false || weekKind(p) !== 'run') return out;
  const all = itemsIn(p, today, addDays(today, 13), fallback).filter((y) => !isStr(y) && !y.added), ed = (y) => p.edits[y.id] || {};
  const mine = (y) => !y.auto || (ed(y).date && !byForge(ed(y)) && !ed(y).pin);
  const gap = (a, b) => Math.abs(dayNum(a.date) - dayNum(b.date));
  for (const y of all) {
    const same = all.filter((z) => z !== y && z.date === y.date);
    if (isEasy(y)) { if (same.length && !mine(y) && (same.some((z) => !isEasy(z)) || byForge(ed(y)) || !out.easy.some((z) => z.date === y.date))) out.easy.push(y); }
    else if (byForge(ed(y)) && all.some((z) => z !== y && !isEasy(z) && (gap(z, y) === 0 || (HARD_INT(z) && HARD_INT(y) && gap(z, y) < 2) || (z.role === 'runL' && y.role === 'runL' && gap(z, y) < 5)))) out.key = true;
    if (!isEasy(y) && byForge(ed(y)) && nearRace(raceDate, y.date)) out.key = true;
  }
  return out;
}
// A long run done late in the week (a make-up): one planned less than 5 days after it is an easy run instead.
function longAgain(p, { today, fallback, acts }) {
  if (p.tri === false || weekKind(p) !== 'run') return [];
  const notes = [];
  // One made short for a long run that turns out to have been another run is a long run again.
  const was = Object.keys(p.edits).filter((id) => p.edits[id].short && (p.edits[id].date || id.split(':')[0]) >= today);
  for (const id of was) { const { short, ...rest } = p.edits[id]; if (Object.keys(rest).length) p.edits[id] = rest; else delete p.edits[id]; }
  for (const y of itemsIn(p, today, addDays(today, 4), fallback)) {
    if (y.role !== 'runL' || !y.auto || y.madeUp) continue;
    for (let x = addDays(y.date, -4); x < y.date && x <= today; x = addDays(x, 1)) {
      const ran = matchDay(itemsOn(p, x, fallback), acts[x] || []).planned.find((z) => z.act && z.item.role === 'runL' && z.item.id !== y.id && z.act.kind === 'run');
      if (!ran) continue;
      p.edits[y.id] = { ...(p.edits[y.id] || {}), short: true };
      if (!was.includes(y.id)) notes.push(`${cap(dayName(y.date, today))}'s long run is an easy run instead: ${x === today ? "today's" : `${wdName(x)}'s`} long run covers this week.`);
      break;
    }
  }
  for (const id of was) if (!p.edits[id]?.short) { const y = itemsIn(p, today, addDays(today, 7), fallback).find((z) => z.id === id); if (y) notes.push(`${cap(dayName(y.date, today))}'s long run is back at its full length.`); }
  return notes;
}
// Race ↔ just fitness (or another race) in the middle of a week: the new week can put its intervals right after the ones he has
// just done for the old one. That run is an easy one.
function calmAfter(p, { today, fallback, acts }) {
  const was = Object.keys(p.edits).filter((id) => p.edits[id].calm && (p.edits[id].date || id.split(':')[0]) >= today), last = (p.past || []).at(-1), notes = [];
  for (const id of was) { const { calm, ...rest } = p.edits[id]; if (Object.keys(rest).length) p.edits[id] = rest; else delete p.edits[id]; }
  if (!last || last.to < addDays(today, -1) || ((last.raceType ?? null) === (p.raceType ?? null) && last.tri === (p.tri !== false))) return notes;
  for (const y of itemsIn(p, today, addDays(today, 1), fallback)) {
    if (y.kind !== 'run' || !HARD_INT(y) || !y.auto || y.madeUp || p.edits[y.id]?.picked || doneOn(p, y.id, y.date, acts, fallback)) continue;
    const d = [y.date, addDays(y.date, -1)].find((x) => (acts[x] || []).some((a) => a.kind === 'run' && a.int === true)); if (!d) continue;
    p.edits[y.id] = { ...(p.edits[y.id] || {}), calm: true };
    if (!was.includes(y.id)) notes.push(`${wdName(y.date)}'s ${ROLE_NAME[y.role]} ${/s$/.test(ROLE_NAME[y.role]) ? 'are' : 'is'} an easy run instead: you ran hard on ${wdName(d)}.`);
  }
  return notes;
}
// Legs trained the day before a planned leg day (a session of his own, or the builder's Auto): that leg day is done, so the
// planned one is upper body. Korey: "Why do I have leg workouts back to back" — Lower body on Sunday, Legs A on Monday.
// acts[d][].legs: true = that session trained the legs (main.js).
function legsAgain(p, { today, fallback, acts }) {
  const notes = [], did = (d) => (acts[d] || []).some((a) => a.legs === true);
  const was = Object.keys(p.edits).filter((id) => p.edits[id].legsDid);
  for (const id of was) if (p.edits[id].legsDid >= addDays(today, -3) && !did(p.edits[id].legsDid)) {      // (older activities aren't looked up any more)
    // (One made up or moved since stays upper body: its new day was chosen for that.)
    const { legsDid, upper, ...rest } = p.edits[id]; if (rest.date) rest.upper = upper;
    if (Object.keys(rest).length) p.edits[id] = rest; else delete p.edits[id];
  }
  const near = itemsIn(p, today, addDays(today, 5), fallback);
  for (const y of near) {
    const e = p.edits[y.id] || {}, d = addDays(y.date, -1);
    if (y.date > addDays(today, 1) || !isLegs(y) || !y.auto || e.focus || e.picked || e.legsDid || (e.date && !byForge(e) && !e.pin) || !did(d)) continue;
    if (y.date === today && doneOn(p, y.id, today, acts, fallback)) continue;
    // Not the same half of the upper body as the next one.
    const next = near.find((z) => isStr(z) && !isLegs(z) && z.date > y.date && dayNum(z.date) - dayNum(y.date) <= 3);
    p.edits[y.id] = { ...e, upper: next ? (/push/i.test(next.focus) ? 'upper' : 'upper2') : e.upper || (/:S:lower2$/.test(y.id) ? 'upper' : 'upper2'), legsDid: d };
    // (Weekdays, not "today": the note stays on the Calendar for days.)
    notes.push(`${wdName(y.date)}'s leg day is upper body instead: you did legs on ${wdName(d)}.`);
  }
  return notes;
}
// After a skipped day, the coming days as they now stand (make-ups and moves the week's own layout doesn't see): legs right
// before a key session or next to other legs become upper body, the same half of the upper body two days running becomes the
// other, and a second hard run within 48 h or a second strength session on one day is let go. What Korey placed himself stays.
// Leg days in the week of `x`: done, or still to come.
const legDays = (p, x, { today, fallback, acts }) => itemsIn(p, mondayOf(x), addDays(mondayOf(x), 6), fallback).filter((y) => isLegs(y) && (y.date > today || doneOn(p, y.id, y.date, acts, fallback) || (y.date === today && !liftedOn(acts, today)))).length;
// A day brought back: the leg day's own session can have been trained as upper body by then. The week keeps the leg days it had,
// on a coming upper-body day where legs fit.
function keepLegs(p, x, was, { today, fallback, acts, from = today }) {
  if (p.tri === false) return;
  for (let k = legDays(p, x, { today, fallback, acts }); k < was; k++) {
    const its = itemsIn(p, addDays(mondayOf(x), -4), addDays(mondayOf(x), 10), fallback), on = its.reduce((o, y) => ((o[y.date] ||= []).push(y), o), {}), near = (d, n) => (on[addDays(d, n)] || []);
    const y = its.filter((z) => z.date >= from && z.date <= addDays(mondayOf(x), 6) && isStr(z) && !isLegs(z) && groupOf(z) && !hisOwn(p, z) && !(z.date === today && liftedOn(acts, today)) && !near(z.date, 1).some(isKey) && !near(z.date, -1).some(isLegs) && !near(z.date, 1).some(isLegs) && !threeLegs(on, z.date))
      .sort((a, b) => near(b.date, 0).some(isKey) - near(a.date, 0).some(isKey) || a.date.localeCompare(b.date))[0];
    if (!y) return; dealAs(p, y, 'lower');
  }
}
// The longest each muscle group waits, from the last three weeks to three weeks ahead.
function waits(p, { today, fallback, acts = {}, last = {} }) {
  const end = addDays(today, 21), from = addDays(today, -21), out = {}, on = {};
  for (const y of itemsIn(p, from, end, fallback)) if (isStr(y)) (on[y.date] ||= []).push(y);
  for (const g of GROUPS) {
    let at = last[g] && last[g] < today && last[g] > from ? last[g] : null, mx = 0;
    for (let x = from; x <= end; x = addDays(x, 1)) {
      const got = (acts[x] || []).filter((a) => a.kind === 'gym' || a.kind === 'tonal'), hit = got.length ? (got.some((a) => a.groups?.length) ? got.some((a) => a.groups?.includes(g)) : (on[x] || []).some((y) => groupOf(y) === g)) : x >= today && (on[x] || []).some((y) => groupOf(y) === g);
      if (hit) { if (at && x >= today) mx = Math.max(mx, dayNum(x) - dayNum(at)); at = x; }
    }
    out[g] = Math.max(mx, dayNum(end) - dayNum(at || from));
  }
  return out;
}
// Placed, picked or changed by Korey himself.
const hisOwn = (p, y) => { const e = p.edits[y.id] || {}; return !y.auto || !!e.picked || (!!(e.focus || e.date) && !byForge(e) && !e.pin); };
// Another muscle group for a strength day because of a skipped one; what was dealt before is kept for when it comes back.
const dealAs = (p, y, v, asBy) => { const { as: a, asBy: b, asOld, focus, ...e } = p.edits[y.id] || {}, o = asOld || (a && !SKIP_AS.test(b || '') ? { as: a, asBy: b } : null); p.edits[y.id] = asBy ? { ...e, as: v, asBy, ...(o ? { asOld: o } : {}) } : { ...e, as: v }; };
// Push and pull shared out over the coming two weeks' upper-body days, so neither waits long after a skipped day (legs stay).
function evenUpper(p, day, { today, fallback, acts = {}, last = {}, from = today }) {
  if (p.tri === false || isMix(p)) return;
  const end = addDays(today, 21), all = itemsIn(p, addDays(today, -21), end, fallback).filter(isStr), at = { push: [], pull: [] };
  const free = all.filter((y) => y.date >= from && (y.date > today || (y.date === today && !liftedOn(acts, today))) && y.date <= addDays(today, 13) && !hisOwn(p, y) && at[groupOf(y)]).slice(0, 7), N = dayNum;
  if (free.length < 2) return;
  for (let x = addDays(today, -21); x <= today; x = addDays(x, 1)) { const got = (acts[x] || []).filter((a) => a.kind === 'gym' || a.kind === 'tonal'); if (got.length) for (const g of new Set(got.some((a) => a.groups?.length) ? got.flatMap((a) => a.groups || []) : all.filter((y) => y.date === x).map(groupOf))) at[g]?.push(N(x)); }
  for (const g of ['push', 'pull']) if (!at[g].length) at[g].push(last[g] && last[g] < today ? Math.max(N(last[g]), N(today) - 21) : N(today) - 7);
  for (const y of all) if (y.date >= today && !free.includes(y) && !liftedOn(acts, y.date)) at[groupOf(y)]?.push(N(y.date));
  const cost = (c) => { let t = 0; for (const [i, g] of ['push', 'pull'].entries()) { const l = [...at[g], ...free.filter((_, k) => ((c >> k) & 1) === i).map((y) => N(y.date))].sort((a, b) => a - b); l.push(N(end) + 1); for (let k = 1; k < l.length; k++) { const gap = l[k] - l[k - 1]; if (l[k] >= N(today)) t += gap > 7 ? (gap - 7) ** 2 : k === l.length - 1 ? 0 : gap <= 1 ? 40 : gap === 2 ? 4 : 0; } } return t; };
  const now = free.reduce((t, y, k) => t + (groupOf(y) === 'pull' ? 1 << k : 0), 0), bits = (c) => { let n = 0; for (; c; c >>= 1) n += c & 1; return n; };
  let best = { c: now, t: cost(now) };
  for (let c = 0; c < 1 << free.length; c++) { const t = cost(c) + bits(c ^ now) * 1.5; if (t < best.t - 1e-9) best = { c, t }; }
  free.forEach((y, k) => { const g = (best.c >> k) & 1 ? 'pull' : 'push'; if (g !== groupOf(y)) dealAs(p, y, g === 'push' ? 'upper2' : 'upper', `${day}:skip!`); });
}
function tidySkip(p, day, { today, fallback, acts, from = today, back = false }) {      // from: nothing before it changes; back: the day is in the plan again (no tag)
  if (p.tri === false) return;
  const asBy = back ? undefined : `${day}:skip!`, end = addDays(today, 11), half = { push: 'upper2', pull: 'upper' };
  const mine = (y) => hisOwn(p, y), as = (y, v) => dealAs(p, y, v, asBy);
  const seen = new Set();
  for (let n = 0; n < 12; n++) {
    const its = itemsIn(p, addDays(today, -1), addDays(end, 1), fallback).filter((y) => y.date >= today || doneOn(p, y.id, y.date, acts, fallback)), on = (x) => its.filter((y) => y.date === x), by = (y) => [...on(addDays(y.date, -1)), ...on(addDays(y.date, 1))];
    const can = its.filter((y) => y.date >= from && y.date <= end && !mine(y) && !seen.has(y.id) && !doneOn(p, y.id, y.date, acts, fallback)).reverse();
    const main = (y) => isStr(y) && !!groupOf(y), other = { push: 'pull', pull: 'push' };
    const two = can.find((y) => main(y) && on(y.date).some((z) => z !== y && main(z))); if (two) { seen.add(two.id); p.edits[two.id] = { ...(p.edits[two.id] || {}), removed: true, pin: true }; continue; }
    const one = (y) => isKey(y) && y.kind !== 'swim' && !/^brick/.test(y.role || ''), key2 = can.find((y) => one(y) && byForge(p.edits[y.id] || {}) && on(y.date).some((z) => z !== y && one(z))); if (key2) { seen.add(key2.id); p.edits[key2.id] = { ...(p.edits[key2.id] || {}), removed: true, pin: true }; continue; }
    const legs = can.find((y) => isLegs(y) && ((!back && on(addDays(y.date, 1)).some(isKey)) || by(y).some(isLegs)));      // (back: the week's own layout around a hitch can have legs there)
    if (legs) { seen.add(legs.id); const near = by(legs).map(groupOf); as(legs, half[near.includes('push') && !near.includes('pull') ? 'pull' : near.includes('pull') ? 'push' : 'pull']); continue; }
    const same = can.find((y) => { const g = groupOf(y); return other[g] && by(y).some((z) => groupOf(z) === g) && !by(y).some((z) => groupOf(z) === other[g]); });
    // (Brought back, and a leg day of this week was trained as upper body meanwhile: legs, where they fit.)
    const wk = same && back ? itemsIn(p, mondayOf(same.date), addDays(mondayOf(same.date), 6), fallback).filter((y) => isLegs(y) && (y.date >= today || doneOn(p, y.id, y.date, acts, fallback))).length : 9;
    if (same && wk < 2 && !by(same).some(isLegs) && !on(addDays(same.date, 1)).some(isKey)) { seen.add(same.id); as(same, 'lower'); continue; }
    if (same) { seen.add(same.id); as(same, half[other[groupOf(same)]]); continue; }
    const hard = can.find((y) => HARD_INT(y) && [...by(y), ...on(y.date)].some((z) => z !== y && HARD_INT(z) && z.kind === y.kind));
    if (hard) { seen.add(hard.id); p.edits[hard.id] = { ...(p.edits[hard.id] || {}), removed: true, pin: true }; continue; }
    break;
  }
}
// Easy cardio that shares its day moves to the nearest coming day without any, else it's let go for the week.
function oneADay(p, { today, fallback, doneToday, acts, still = false }) {
  for (const y of crowded(p, today, fallback).easy) {
    if (doneOn(p, y.id, y.date, acts, fallback) || (still && y.date === today)) continue;
    const other = itemsOn(p, y.date, fallback).find((z) => !isStr(z) && z.id !== y.id);
    if (!other) continue;
    const e = p.edits[y.id] || null, gap = (x) => Math.abs(dayNum(x) - dayNum(y.date));
    const x = Array.from({ length: 7 }, (_, i) => addDays(today, i)).filter((d) => !(d === today && doneToday) && !isNoGo(p, d, fallback) && !itemsOn(p, d, fallback).some((z) => !isStr(z))).sort((a, b) => gap(a) - gap(b))[0];
    p.edits[y.id] = x ? { ...(e || {}), date: x, shiftedBy: other.id, from: y.date, before: e } : { ...(e || {}), removed: true, replacedBy: other.id };
  }
}
// Is the schedule around today different from the one the last check saw (or a coming make-up on a no-go day, or two
// runs on one day)?
export function placeChanged(plan, { today = iso(), fallback, raceDate = null }) {
  const c = crowded(plan, today, fallback, raceDate);
  if (plan.comp?.tight !== today && (c.key || c.easy.length || c.off)) return true;
  const cw = plan.comp?.where; if (!cw) return false;
  const w = seenWhere(plan, cw, today); const nw = whereOf(plan, fallback, today); if (bareWhere(cw) === bareWhere(nw) && JSON.stringify(cw.skip || null) === JSON.stringify(nw.skip)) return false;
  return !sameDays([{ ...plan, ...w }, w.fallback], [plan, fallback], addDays(today, -4), addDays(today, 13), ([p, fb], x) => JSON.stringify([skipped(p, x), isNoGo(p, x, fb), locationOn(p, x, fb), shiftOn(p, x), autoItems(p, x, fb)]));
}
// Changes p; returns { loose: [{ item, d, re }], lead, notes }.
function settle(p, { today, fallback, acts, raceDate }) {
  const none = { loose: [], lead: null, notes: [] };
  if (!placeChanged(p, { today, fallback, raceDate })) return none;
  const w = seenWhere(p, p.comp.where || whereOf(p, fallback, today), today), old = { ...clone(p), ...clone(w), ...(p.comp.had ? { edits: clone(p.comp.had) } : {}) }, fb = w.fallback;
  const start = mondayOf(addDays(today, -6)), end = addDays(today, 14), trained = (acts[today] || []).length > 0;
  const loose = [], notes = [];
  const over = (x) => x < today || (x === today && trained);
  const flip = Object.keys(p.skip || {}).filter((x) => skipped(p, x) && !skipped(old, x) && x >= today).sort(), unflip = Object.keys(old.skip || {}).filter((x) => !skipped(p, x) && x >= today).sort();
  // Nothing changed but days skipped: the week isn't laid out again around what's done, only what was on those days moves.
  // (One brought back too, as long as nothing up to today was laid out by the skip.)
  const shown = ([q, f], x) => itemsOn(q, x, f).map((y) => `${y.id} ${y.focus || ''}`).sort().join(), todayOff = flip.includes(today);
  const plain = flip.length + unflip.length > 0 && !!p.comp.where && bareWhere(p.comp.where) === bareWhere(whereOf(p, fallback, today)) && (!unflip.length || (!unflip.includes(today) && sameDays([old, fb], [p, fallback], start, today, shown)));
  // Another race type: the days that are over keep their week (its sessions have other ids, so pins can't).
  if (old.raceType !== p.raceType || (old.tri === false) !== (p.tri === false)) {
    const to = trained ? today : addDays(today, -1), last = (p.past || []).at(-1)?.to || '';
    if (to > last) p.past = [...(p.past || []), { to, raceType: old.raceType ?? null, tri: old.tri !== false }];
  }
  // 1. Days that are over keep the place they had (today too, if you trained on what is now a no-go day).
  if (!plain) for (let x = start; x <= today; x = addDays(x, 1)) {
    const no = isNoGo(old, x, fb), now = isNoGo(p, x, fallback), at = locationOn(old, x, fb);
    if (skipped(p, x)) continue;
    if (x === today ? trained && now && !no : no !== now || at !== locationOn(p, x, fallback)) p.locOverride = { ...(p.locOverride || {}), [x]: no ? 'hitch' : now ? 'home' : at };
  }
  const had = new Map(itemsIn(old, addDays(start, -7), end, fb).map((y) => [y.id, y.date]));
  const did = (id) => had.has(id) && had.get(id) <= today && doneOn(old, id, had.get(id), acts, fb);
  // (Today skipped after part of it was done: that part stays.)
  if (plain) { if (todayOff) for (const [id, x] of had) if (x === today && did(id) && !p.added.some((a) => a.id === id)) p.edits[id] = { ...(p.edits[id] || {}), stay: today }; }
  // (What an earlier change pinned is worked out afresh.)
  else for (const [id, e] of Object.entries(p.edits)) if ((e.pin || e.lived) && (e.lived || e.date || id.split(':')[0]) >= start) { const { pin, lived, date, removed, ...rest } = e, r = pin ? rest : { ...rest, ...(date ? { date } : {}), ...(removed ? { removed } : {}) }; if (Object.keys(r).length) p.edits[id] = r; else delete p.edits[id]; }
  if (!plain) for (const e of Object.values(p.edits)) delete e.stay;
  if (!plain) for (const id of had.keys()) if (id.split(':')[0] >= start && over(had.get(id)) && did(id) && !p.added.some((a) => a.id === id)) p.edits[id] = { ...(p.edits[id] || {}), lived: had.get(id) };
  // (Upper body because of a skipped day: that's what was trained.)
  if (!plain) { const now = new Map(itemsIn(p, start, today, fallback).map((y) => [y.id, y])); for (const y of itemsIn(old, start, today, fb)) { const e = p.edits[y.id], z = now.get(y.id), g = groupOf(y); if ((e?.lived || (y.date === today && z?.date === today && !flip.includes(today) && !unflip.includes(today))) && z && isStr(y) && g && groupOf(z) !== g && !e?.focus && !e?.picked) p.edits[y.id] = { ...(e || {}), as: g === 'legs' ? 'lower' : g === 'push' ? 'upper2' : 'upper', ...(e?.upper ? { upper: undefined } : {}) }; } }
  // 2. Forge's own coming moves. They stay when nothing around them changed (only gym ↔ Tonal: itemsIn follows that).
  const live = Object.entries(p.edits).filter(([id, e]) => (byForge(e) ? (e.date || '') >= today : e.extendFor || e.folded) && had.has(id) && had.get(id) >= today && !did(id));
  const last = live.reduce((m, [id]) => (had.get(id) > m ? had.get(id) : m), today);
  const ids = ([q, f], x) => `${isNoGo(q, x, f)} ${itemsOn(q, x, f).map((y) => y.id).sort()}`;
  const same = sameDays([old, fb], [p, fallback], today, addDays(today, 4), ids);
  const back = new Map();
  let lead = null;
  // A plan that breaks the rules as it stands (left by an older version, say) is taken back whatever changed.
  const bad = crowded(p, today, fallback, raceDate), force = !plain && (bad.key || bad.off);
  const wet = live.some(([id]) => locationOn(p, had.get(id), fallback) === 'hitch' && itemsOn(p, had.get(id), fallback).some((y) => y.id === id && y.kind === 'swim'));
  // Only a day skipped or brought back: the moves on that day (and what was shifted along with them), not the whole week's.
  const only = plain || !wet && !(crowded(old, today, fb, raceDate).key || crowded(old, today, fb, raceDate).off) && !!p.comp.where && bareWhere(p.comp.where) === bareWhere(whereOf(p, fallback, today));
  if (only) {
    const hit = new Set(live.filter(([id, e]) => { const x = had.get(id); return (skipped(p, x) && !skipped(old, x)) || (e.madeUp && skipped(old, e.madeUp) && !skipped(p, e.madeUp)); }).map(([id]) => id));
    for (let k = -1; k !== hit.size;) { k = hit.size; for (const [id, e] of live) if (hit.has(e.shiftedBy) || (!plain && live.some(([z, f]) => hit.has(z) && f.shiftedBy === id))) hit.add(id); }
    live.splice(0, live.length, ...live.filter(([id]) => hit.has(id) && !(plain && had.get(id) === today && !todayOff)));
  }
  if (live.length && (wet || force || !sameDays([old, fb], [p, fallback], today, addDays(last, 2), ids))) {
    const gone = new Set(live.map(([id]) => id));
    for (const [id, e] of live) {
      if (byForge(e)) {
        if (e.madeUp) back.set(id, { d: e.madeUp, was: e.date, tries: e.tries, put: plain && skipped(p, e.madeUp) }); else if (plain && !gone.has(e.shiftedBy)) back.set(id, { d: e.date, was: e.date, put: true }); else { back.set(id, { was: e.date }); if (!gone.has(e.shiftedBy)) lead = e.shiftedBy; }
        let b = e.before; while (b && (b.shiftedBy || b.madeUp)) b = b.before;
        if (b) { const { pin, lived, ...rest } = b; b = pin ? null : rest; }
        if (b && Object.keys(b).length) p.edits[id] = b; else delete p.edits[id];
        continue;
      }
      // A session that carries one that was let go (a longer ride, extra race-power minutes): that one gets a new chance.
      const { extend, extendFor, folded, rp, ...rest } = e;
      if (Object.values(rest).some((v) => v !== undefined)) p.edits[id] = rest; else delete p.edits[id];
      for (const f of [...(extendFor ? [extendFor] : []), ...(folded || [])]) back.set(f.id, { d: f.from });
    }
    const was0 = clone(p.edits);
    // The easy sessions they had pushed out come back, on the days still ahead.
    const easy = (e, day) => { if (!e.replacedBy || day < today || (plain && (day === today || !gone.has(e.replacedBy)))) return e; const { removed, replacedBy, ...rest } = e; return rest; };
    for (const [id, e] of Object.entries(p.edits)) { const r = easy(e, e.date || id.split(':')[0]); if (r === e) continue; if (Object.keys(r).length) p.edits[id] = r; else delete p.edits[id]; }
    p.added = p.added.map((a) => easy(a, a.date));
    // (Not onto today, by the week's own layout.)
    if (plain && !todayOff) for (const y of itemsOn(p, today, fallback)) if (!had.has(y.id) && gone.has(was0[y.id]?.replacedBy)) p.edits[y.id] = was0[y.id];
  }
  for (const e of Object.values(p.edits)) delete e.put;
  // Your own moves onto a day that is now off go back to the week; what you added yourself stays, with a word about it.
  const off = (x) => x >= today && isNoGo(p, x, fallback) && (!isNoGo(old, x, fb) || (skipped(p, x) && !skipped(old, x)));
  for (const [id, e] of Object.entries(p.edits)) {
    if (e.removed || !off(e.date || '') || did(id)) continue;
    const { date, madeUp, shiftedBy, from, before, tries, easier, ...rest } = e;
    if (Object.keys(rest).length) p.edits[id] = rest; else delete p.edits[id];
    back.set(id, { d: madeUp, was: date, mine: true });
  }
  for (const a of p.added) if (!a.removed && off(a.date)) notes.push(newSchedule(`${cap(dayName(a.date, today))} is now a day off. The ${sessionName(a)} you added is still there: move or remove it under Plan.`));
  // 3. Where everything is now. Was one that came back to a day that's over done there after all (not by another's workout)?
  // (Skipped after part of today was done: what was left of today isn't over.)
  const gone = (id, was) => over(was) && !(was === today && skipped(p, today) && !skipped(old, today) && !did(id));
  const there = (y) => matchDay([y], matchDay(itemsOn(p, y.date, fallback).filter((z) => z.id !== y.id && !back.has(z.id)), acts[y.date] || []).extra).planned[0].act;
  for (const y of itemsIn(p, addDays(start, -7), end, fallback)) {
    const e = p.edits[y.id], was = had.get(y.id);
    if (plain || y.added || back.has(y.id) || e?.date || y.date === was || y.date < start) continue;
    if (was && gone(y.id, was) && (did(y.id) || over(y.date) || only)) p.edits[y.id] = { ...(e || {}), date: was, pin: true };   // done or missed there: it stays there
  }
  for (const y of itemsIn(p, addDays(start, -7), end, fallback)) {
    if (y.added) continue;
    const e = p.edits[y.id], b = back.get(y.id), was = had.get(y.id);
    if (b) {
      // (Only days ahead skipped: what falls back on today isn't added to it.)
      // (One that was there because another had taken its own day needs a new day, not that one.)
      const past = b.put || (plain && !todayOff ? y.date <= today : over(y.date));
      if (past && !there(y)) loose.push({ item: y, d: b.d || y.date, re: { was: b.was, tries: b.tries, kept: !b.d } });
      else if (b.mine && !past) notes.push(newSchedule(`${cap(dayName(b.was, today))} is now a day off, so the ${sessionName(y)} you moved there is on ${dayName(y.date, today)}.`));
      continue;
    }
    if (plain || e?.date || y.date === was || y.date < start || !over(y.date)) continue;
    if (was && !gone(y.id, was)) loose.push({ item: y, d: was, re: { was, kept: true } });       // never had its chance
    else p.edits[y.id] = { ...(e || {}), removed: true, pin: true };                           // was never on that day's screen
  }
  // A skipped day's key session or strength without a day left that week: placed like one that was missed, or let go.
  for (let x = today; x <= end; x = addDays(x, 1)) if (skipped(p, x) && !skipped(old, x)) for (let k = 0; k < 7; k++) for (const y of weekOff(p, addDays(mondayOf(x), k), fallback)) if (!p.edits[y.id]?.date && !p.edits[y.id]?.removed && !loose.some((z) => z.item.id === y.id)) loose.push({ item: y, d: x, re: { was: had.get(y.id), kept: true } });
  // A hard run done yesterday or today, and the week after it changed: the coming hard runs keep their 48 h from it.
  if (!lead && !same) for (const x of [addDays(today, -1), today]) for (const { item, act } of matchDay(itemsOn(p, x, fallback), acts[x] || []).planned) if (act && item.kind === 'run' && HARD_INT(item)) lead = item.id;
  // One brought back: the others are dealt again without it (unskipDay took their dealing off).
  for (const [id, e] of Object.entries(p.edits)) if (e.removed && e.replacedBy && unflip.includes(id.split(':')[0]) && !itemsOn(p, id.split(':')[0], fallback).some((z) => z.id === e.replacedBy)) { const { removed, replacedBy, ...b } = e; if (Object.keys(b).length) p.edits[id] = b; else delete p.edits[id]; if (plain && itemsOn(p, today, fallback).some((y) => y.id === id)) p.edits[id] = e; }
  if (unflip.length) flip.push(...Object.keys(p.skip || {}).filter((x) => x >= today && nearSkip(x, today) && !flip.includes(x)).sort());
  if (flip.length) for (const m of loose) m.re.skip = true;
  return { loose, lead, notes, flip, unflip, fixed: sameDays([old, fb], [{ ...p, edits: old.edits }, fallback], today, end, ids) };
}
// Did a session the plan called missed turn up since? Then today's check runs again.
// (Or a long run was cut short for a run that wasn't the long one.)
const shortWrong = (plan, o) => Object.values(plan.edits).some((e) => e.short) && (() => { const p = clone(plan), n = (q) => Object.keys(q.edits).filter((id) => q.edits[id].short).join(); longAgain(p, o); return n(p) !== n(plan); })();
// (Or legs trained next to a planned leg day.)
const legsWrong = (plan, o) => { const p = clone(plan), k = (q) => Object.keys(q.edits).filter((id) => q.edits[id].legsDid).sort().join(); legsAgain(p, o); return k(p) !== k(plan); };
export const turnedUp = (plan, o) => lateOwn(plan, o).length > 0 || shortWrong(plan, o) || legsWrong(plan, o) || extraMakeUps(plan, o).length > 0 || dealtWrong(plan, o).length > 0 || offPlan(plan, o).length > 0 || lateMade(plan, o).some(([, e]) => e.put.at === o.today);
// The race's `missed` mark against what's known now (ran(race) → was it run?): true = the check has to run again.
export const raceWrong = (plan, { today = iso(), ran }) => [plan.race, plan.raced].some((r) => r?.date && r.date < today && dayNum(today) - dayNum(r.date) <= 4 && !!r.missed === !!ran(r));
export function compensate(plan, { today = iso(), fallback, acts = {}, raceDate = null, phase = 'base', lookback = 4, minutesOf = null, roomOf = null, raced = null, last = {}, still = false } = {}) {
  if (raceDate && raceDate < today) raceDate = null;      // a race that has passed limits nothing
  let p = clone(plan);
  p.comp = { ...(p.comp || {}), done: { ...(p.comp?.done || {}) }, log: [...(p.comp?.log || [])] };
  // Build 72 on another device looked at the plan last (`mine` = our last check): he has trained by its layout of the skipped weeks.
  if (p.skipSeen && p.comp.mine && p.comp.ran && p.comp.ran !== p.comp.mine) { delete p.skipSeen; delete p.skipUndo; }
  const notes = [];
  // The race of the last days: run, or not (then there's nothing to recover from and the normal week stays).
  for (const k of ['race', 'raced']) {
    const r = p[k]; if (!r?.date || r.date >= today || dayNum(today) - dayNum(r.date) > lookback) continue;
    const { missed, ...was } = r;
    p[k] = (raced ? raced(r) : (acts[r.date] || []).some((a) => ['run', 'bike', 'swim'].includes(a.kind))) ? was : { ...was, missed: true };
  }
  // The schedule changed (a hitch entered, moved or deleted …): what was placed for the old one is placed again.
  const re = settle(p, { today, fallback, acts, raceDate });
  notes.push(...re.notes);
  const from = [addDays(today, -lookback), p.since || '0000-00-00'].sort()[1];
  // Was a planned session done on the day it now sits on?
  // (`still`: a coming day was skipped or brought back. Today stays as it is, so nothing is put on it or taken off it, like a day that's done.)
  if ((re.flip?.length || re.unflip?.length) && !re.unflip?.includes(today)) still = true;
  const done = (id) => doneOn(p, id, p.edits[id]?.date || id.split(':')[0], acts, fallback), doneToday = still || (acts[today] || []).length > 0, had = { done, doneToday, fallback };
  // Sessions still shifted for a make-up that's gone (an older version of the app took it off and left them) go back.
  for (const id of new Set(Object.values(p.edits).map((e) => e.shiftedBy).filter(Boolean))) if (!p.edits[id]?.madeUp && !p.edits[id]?.date && !p.edits[id]?.lived
    && !itemsIn(p, addDays(today, -lookback), today, fallback).some((y) => y.id === id && doneOn(p, id, y.date, acts, fallback))) { if (unshift(p, id, today, had)) giveBack(p, id); }      // (shifted for one that's done: they keep their 48 h)
  // A make-up called missed was done after all: the runs it had shifted keep their 48 h — if nothing happened since.
  for (const [id, e] of lateMade(p, { fallback, acts })) {
    const { put, ...rest } = e, same = (k) => (/:S:/.test(k) && (p.edits[k]?.madeUp || p.edits[k]?.as)) || JSON.stringify(p.edits[k] || null) === JSON.stringify(put.now[k] || null);
    p.edits[id] = rest;
    if (put.at !== today || doneToday || !Object.keys(put.was).every(same)) continue;
    for (const [k, v] of Object.entries(put.was)) { const { as, asBy } = p.edits[k] || {}; p.edits[k] = as && /:S:/.test(k) ? { ...v, as, asBy } : v; }      // (what a strength day trains now stays)
    const y = itemsIn(p, today, addDays(today, 7), fallback).find((z) => z.id === put.key);
    notes.push(`${cap(wdName(e.date))}'s ${sessionName(itemsOn(p, e.date, fallback).find((z) => z.id === id))} turned up after all${y ? ` — the ${sessionName(y)} is on ${dayName(y.date, today)} again, so the hard runs keep 48 h between them` : ''}.`);
  }
  // A made-up session whose original day now shows it done (the activity arrived late) goes back where it was.
  for (const it of lateOwn(p, { today, fallback, acts })) {
    const p0 = p, was = isStr(it) ? nameThen(p, it, fallback) : sessionName(it);
    p = undoMakeUp(p, it, today, had, fallback); if (isStr(it)) p = undeal(p, it, { today, fallback, acts, raceDate, doneToday, last });
    notes.push(isStr(it) && otherThan(groupOf(itemThen(p0, it, fallback)), it.madeUp, acts) ? `A strength session from ${wdName(it.madeUp)} synced late, so ${wdName(it.date)}'s make-up comes off.` : `${cap(wdName(it.madeUp))}'s ${was} turned up after all — taken off ${wdName(it.date)}.`);
  }
  for (const it of dealtWrong(p, { today, fallback, acts })) {
    p = undeal(p, it, { today, fallback, acts, raceDate, doneToday, last });
    notes.push(`${otherThan(groupOf(it), it.date, acts) ? `A strength session from ${wdName(it.date)} synced late` : `${cap(wdName(it.date))}'s ${sessionName(it)} turned up after all`} — the coming strength days are set by what you trained.`);
  }
  // A strength make-up the week no longer needs.
  for (const it of extraMakeUps(p, { today, fallback, acts })) {
    p = undoMakeUp(p, it, today, had, fallback);
    // What's left is dealt by what was really trained, so nothing goes without.
    const left = redeal(p, it, it.madeUp, { today, fallback, raceDate, doneToday, acts, last }, 'age'); if (left) p = left.plan;
    notes.push(`${cap(wdName(it.date))}'s ${sessionName(it)} (made up from ${wdName(it.madeUp)}) comes off: the week has its ${numWord(strDays(p))} strength sessions${left?.told ? ` — now ${left.told}` : ''}.`);
  }
  // The same for one folded into a long session: the extra race-power minutes come off again.
  for (const [id, e] of Object.entries(p.edits)) {
    for (const f of e.folded || []) {
      if (f.from >= today) continue;
      const its = itemsOn(p, f.from, fallback);
      if (!matchDay(its, acts[f.from] || []).planned.some((x) => x.item.id === f.id && x.act)) continue;
      const left = e.folded.filter((g) => g !== f), { folded, rp, ...rest } = e;
      if (left.length) p.edits[id] = { ...rest, folded: left, rp: Math.min(30, left.reduce((t, g) => t + g.min, 0)) };
      else if (Object.keys(rest).length) p.edits[id] = rest; else delete p.edits[id];
      notes.push(`${cap(wdName(f.from))}'s ${f.name} turned up after all — the extra race-power minutes come off the ${f.into}.`);
      break;
    }
    // And a ride made longer to carry a long run (extendRide).
    const x = e.extendFor;
    if (x && x.from < today && matchDay(itemsOn(p, x.from, fallback), acts[x.from] || []).planned.some((y) => y.item.id === x.id && y.act)) {
      const { extend, extendFor, ...rest } = p.edits[id];
      if (Object.values(rest).some((v) => v !== undefined)) p.edits[id] = rest; else delete p.edits[id];
      notes.push(`${cap(wdName(x.from))}'s long run turned up after all — the easy ride goes back to its normal length.`);
    }
  }
  const missed = re.loose.filter((m) => !isEasy(m.item)), loose = new Set(re.loose.map((m) => m.item.id));
  for (let d = from; d < today; d = addDays(d, 1)) {
    const { planned } = matchDay(itemsOn(p, d, fallback).filter((y) => !loose.has(y.id)), acts[d] || []);
    for (const { item, act } of planned) {
      const key = `${item.id}@${d}`;
      if (act || item.fill || p.comp.done[key]) continue;      // (an extra to fill the strain target is never owed)
      p.comp.done[key] = today;
      missed.push({ item, d });
    }
  }
  // A race run since: what was missed before it isn't made up in the days after it.
  const ran = restAfter(p, today)?.race;
  if (ran) for (const m of missed.filter(({ item, d }) => d <= ran.date && isKey(item))) {
    missed.splice(missed.indexOf(m), 1);
    if (m.d < ran.date) notes.push(`${cap(wdName(m.d))}'s ${sessionName(m.item)} was missed — let go: the race was this week's hard session.`);
  }
  // Most important first, so it gets the first pick of the days (today above all); then in the order they were missed.
  const order = keyOrder(p.raceType, phase);
  const rank = ({ item }) => { if (!isKey(item)) return 50; const i = order.indexOf(item.quality ? 'Q' : item.role); return i < 0 ? 20 : i; };
  missed.sort((a, b) => rank(a) - rank(b) || a.d.localeCompare(b.d));
  const o = { today, fallback, raceDate, doneToday, acts, minutesOf, roomOf, order, lead: re.lead, last, still };
  const left = [...missed];
  if (p.tri !== false && weekKind(p) === 'run') {
    const r = replanRun(p, missed.filter(({ item }) => ['runI', 'runQ', 'runL'].includes(item.role)), o);
    p = r.plan; notes.push(...r.notes);
    for (const m of r.handled) left.splice(left.indexOf(m), 1);
  }
  for (const { item, d, re } of left) {
    // Put back on its own day meanwhile (a make-up let go gives the sessions it shifted their days back).
    if (!re && !itemsOn(p, d, fallback).some((y) => y.id === item.id)) continue;
    if (item.madeUp && isKey(item)) {
      const q = clone(p), moved = Object.entries(p.edits).filter(([k, e]) => e.shiftedBy === item.id && KEY_ROLES.includes(k.split(':')[1]));
      if (moved.length && unshift(q, item.id, today, had)) {
        giveBack(q, item.id);
        // Kept, so it can be shifted again if the make-up's activity only arrives later today.
        const was = Object.fromEntries(Object.entries(p.edits).filter(([, e]) => e.shiftedBy === item.id || e.replacedBy === item.id || e.gave?.to === item.id));
        q.edits[item.id] = { ...q.edits[item.id], put: { at: today, key: moved[0][0], was, now: Object.fromEntries(Object.keys(was).map((k) => [k, q.edits[k] || null])) } };
        // One whose own day has passed was never on that day's screen: not "missed" there. An upper-body one is made up.
        for (const [k, e] of Object.entries(was)) {
          const x = itemsIn(q, addDays(today, -10), addDays(today, 10), fallback).find((z) => z.id === k)?.date; if (!x || x >= today) continue;
          q.comp.done[`${k}@${x}`] = today;
          const y = e.shiftedBy && !done(k) && itemsOn(q, x, fallback).find((z) => z.id === k);
          if (y && isStr(y)) left.push({ item: y, d: x });
        }
        p = q;
        const y = itemsIn(p, today, addDays(today, 7), fallback).find((z) => z.id === moved[0][0]);
        notes.push(`${cap(wdName(d))}'s ${sessionName(item)} (already a make-up) was missed too — let go${y ? `; the ${sessionName(y)} is back on ${dayName(y.date, today)}` : ''}.`);
        continue;
      }
    }
    const r = makeUp(p, item, d, { ...o, re }); p = r.plan;
    if (!re) notes.push(r.note); else if (re.was !== p.edits[item.id]?.date || !re.was) notes.push(newSchedule(r.note));
  }
  // (After the missed runs: they can move a leg day along.)
  for (const it of offPlan(p, { today, fallback, acts })) {
    p.comp.done[`${it.id}!${it.date}`] = today;
    const did = [...new Set((acts[it.date] || []).flatMap((a) => a.groups || []))].map((g) => GROUP_TXT[g]).join(' + '), q = redeal(p, it, it.date, { today, fallback, raceDate, doneToday, acts, last }, 'swap');
    if (q) { p = q.plan; for (const [k, e] of Object.entries(p.edits)) if (e.asBy === it.id) p.edits[k] = { ...e, asBy: `${it.id}!` }; notes.push(`You trained ${did} on ${wdName(it.date)} instead of ${GROUP_TXT[groupOf(it)]} — the plan adapts, freshest muscles first: ${q.told}.`); }
  }
  // Strength dealt again: where a moved run had put the legs before that no longer holds.
  if (notes.some((n) => /the plan adapts, freshest/.test(n))) for (let i = 0; i < notes.length; i++) notes[i] = notes[i].replace(/; leg days? (is|are) [^.;]+/, '');
  // A day skipped: the strength days around it are dealt again, by how long each muscle group has waited — never for fewer leg days.
  for (const x of re.flip || []) {
    if (isMix(p) || !nearSkip(x, today) || (!re.unflip?.length && p.skip?.[x] < today)) continue;
    const id = `${x}:skip`, q = redeal(p, { id, date: x, kind: 'tonal', focus: 'Legs', auto: true }, x, { today, fallback, raceDate, doneToday: true, acts, last }, 'age');      // (doneToday: today stays as it is)
    const legs = (z) => itemsIn(z, today, addDays(mondayOf(x), 6), fallback).filter(isLegs).length;
    if (!q || legs(q.plan) < legs(p)) continue;
    // Nor when a muscle group would wait longer for it, over 8 days (redeal looks 11 days ahead).
    const wq = waits(q.plan, { today, fallback, acts, last }), wp = waits(p, { today, fallback, acts, last }); if (GROUPS.some((g) => wq[g] > 8 && wq[g] > wp[g])) continue;
    // (`asOld`: what was dealt before, for when the day comes back.)
    for (const [k, e] of Object.entries(q.plan.edits)) { const b = p.edits[k]; if (e.asBy === id) q.plan.edits[k] = { ...e, asBy: `${id}!`, ...(b?.asOld ? { asOld: b.asOld } : b?.as && !SKIP_AS.test(b.asBy || '') ? { asOld: { as: b.as, asBy: b.asBy } } : {}) }; }
    p = q.plan;
  }
  // An easy run or ride that lost its day to the new schedule fills a day left without cardio.
  for (const { item, d } of re.loose.filter((m) => isEasy(m.item))) {
    const x = Array.from({ length: 7 }, (_, i) => addDays(today, i)).find((y) => !(y === today && doneToday) && !isNoGo(p, y, fallback) && !itemsOn(p, y, fallback).some((z) => !isStr(z)));
    if (x) p.edits[item.id] = { ...(p.edits[item.id] || {}), date: x, madeUp: d, before: p.edits[item.id] || null };
  }
  // One that found no day isn't left on a day that's over: back to the day it was missed, or off the plan.
  for (const { item, d, re: r } of re.loose) {
    if (p.edits[item.id]?.date) continue;
    p.edits[item.id] = { ...(p.edits[item.id] || {}), ...(r.kept || d >= today ? { removed: true } : { date: d }), pin: true };
    if (!r.kept) p.comp.done[`${item.id}@${d}`] = today;
  }
  notes.push(...longAgain(p, o), ...calmAfter(p, o), ...longestWait(p, { today, fallback, acts, last, doneToday }));
  oneADay(p, o);
  const swapped = legsAgain(p, o);
  if (swapped.length) for (let i = 0; i < notes.length; i++) notes[i] = notes[i].replace(/; leg days? (is|are) [^.;]+/, '');      // where the legs were going to be
  notes.push(...swapped);
  // (One skipped days ago that only now comes near: nothing before its own week changes any more.)
  const later = (x) => !re.unflip?.length && p.skip?.[x] < today, ctx = (x) => ({ today, fallback, acts, last, from: later(x) ? [mondayOf(x), addDays(today, 1)].sort()[1] : addDays(today, 1) });
  for (const x of re.flip || []) if (nearSkip(x, today)) { const c = ctx(x); tidySkip(p, x, c); evenUpper(p, x, c); tidySkip(p, x, c); }
  const ahead = still ? addDays(today, 1) : today;
  for (const x of re.unflip || []) if (nearSkip(x, today)) tidySkip(p, x, { today, fallback, acts, from: ahead, back: true });
  for (const x of re.unflip || []) if (nearSkip(x, today)) keepLegs(p, x, p.comp.legs?.[x] || 0, { today, fallback, acts, from: ahead });
  delete p.comp.legs; delete p.comp.had;
  if (p.skipSeen) { p.skipSeen = Object.fromEntries(Object.entries(p.skipSeen).filter(([d]) => p.skip?.[d])); if (!Object.keys(p.skipSeen).length) delete p.skipSeen; }
  if (p.skipUndo) { p.skipUndo = Object.fromEntries(Object.entries(p.skipUndo).filter(([d]) => p.skip?.[d])); if (!Object.keys(p.skipUndo).length) delete p.skipUndo; }
  p.comp.where = whereOf(p, fallback, today);
  delete p.comp.tight;
  if (placeChanged(p, { today, fallback, raceDate })) p.comp.tight = today;      // nothing better today: looked at again tomorrow
  // Nothing about the schedule changed: the plan itself was put right.
  if (re.fixed) notes.forEach((t, i) => { notes[i] = t.replace(/^New schedule: /, 'Plan fixed: '); });
  // Keep the "already looked at" marks for 3 weeks.
  for (const [k, v] of Object.entries(p.comp.done)) if (v < addDays(today, -21)) delete p.comp.done[k];
  notes.forEach((t, i) => { notes[i] = plural(t); });
  // Placed again for a new schedule: the earlier notes about where things moved no longer hold.
  if (notes.some((n) => /^(New schedule|Plan fixed)/.test(n) && isChange(n))) p.comp.log = p.comp.log.filter((x) => !isChange(x.text));
  p.comp.log = [...notes.map((text) => ({ at: today, text })), ...p.comp.log].slice(0, 12);
  // A skipped day is looked at twice at once: a make-up it leaves unneeded shouldn't come off tomorrow.
  if (re.flip?.length || re.unflip?.length) { const x = compensate(p, { today, fallback, acts, raceDate, phase, lookback, minutesOf, roomOf, raced, last, still }); for (const d of re.flip || []) if (nearSkip(d, today)) tidySkip(x.plan, d, ctx(d));
    // What it changed, for when the day comes back (unskipDay).
    const one = re.flip?.length === 1 && !re.unflip?.length && p.skip?.[re.flip[0]] === today ? re.flip[0] : null, q = x.plan;
    if (one) { const u = {}; for (const k of new Set([...Object.keys(plan.edits), ...Object.keys(q.edits)])) if (JSON.stringify(plan.edits[k] || null) !== JSON.stringify(q.edits[k] || null)) u[k] = [plan.edits[k] || null, q.edits[k] || null]; if (Object.keys(u).length) q.skipUndo = { ...(q.skipUndo || {}), [one]: u }; }
    return { plan: x.plan, notes: [...notes, ...x.notes.filter((t) => !notes.includes(t))] }; }
  return { plan: p, notes };
}
// Hard sessions for the make-up spacing (research report "Workout intensity sequencing by race phase", S2/S4/P6):
// hard intensity = the quality ride, race-pace run and run intervals; a hard day also counts a long session that's
// really long (run ≥ 90 min, ride or brick ≥ 150 min — as the guard's classify counts them).
const HARD_INT = (y) => !isStr(y) && (['Q', 'runQ', 'runI', 'rowQ'].includes(y.role) || !!y.quality);
const LONG_ROLES = ['L', 'runL', 'brickB', 'brickR', 'rowL'];
const refMin = (y) => { const m = +String(y.ref || '').split(':')[2]; return m > 0 ? m : null; };
// Is a day's long session long enough to be a hard day? Unknown minutes count as long (the safe side).
function longDay(its, minutesOf) {
  const mins = (y) => (minutesOf ? minutesOf(y) : null) ?? refMin(y);
  const bike = its.filter((y) => ['L', 'brickB', 'brickR'].includes(y.role)), run = its.filter((y) => y.role === 'runL');
  const sum = (l) => (l.some((y) => mins(y) == null) ? Infinity : l.reduce((t, y) => t + mins(y), 0));
  return (bike.length > 0 && sum(bike) >= 150) || (run.length > 0 && sum(run) >= 90);
}
// Which days from..to have a hard-intensity session (date → its sports) / a hard day: done ones before today (a planned
// item matched by an activity, or an activity main.js marked `int` / `vol` with the guard's classify), done + still
// planned today, planned after.
function hardDays(p, from, to, { today, fallback, acts, skip, minutesOf }) {
  const int = new Map(), day = new Set();
  const addInt = (x, sport) => { if (!int.has(x)) int.set(x, new Set()); int.get(x).add(sport); day.add(x); };
  for (let x = from; x <= to; x = addDays(x, 1)) {
    const its = itemsOn(p, x, fallback).filter((y) => (skip?.has ? !skip.has(y.id) : y.id !== skip));
    const a = acts[x] || [];
    const { planned } = matchDay(its, a);
    const longs = [];
    for (const { item: y, act } of planned) {
      if (x < today && !act) continue;
      if (HARD_INT(y) && !(act && act.int === false)) addInt(x, y.kind);
      if (LONG_ROLES.includes(y.role)) { if (act && typeof act.vol === 'boolean') { if (act.vol) day.add(x); } else longs.push(y); }
    }
    if (longs.length && longDay(longs, minutesOf)) day.add(x);
    if (x <= today) for (const e of a) { if (e.int) addInt(x, e.kind); if (e.vol) day.add(x); }
  }
  return { int, day };
}
// Nothing is made up on the race or the 3 days before it.
const nearRace = (race, x, n = 3) => !!race && dayNum(race) - dayNum(x) <= n && dayNum(x) - dayNum(race) <= 1;
// No day keeps a missed quality session spaced: its purpose goes into the week's long session in the same sport
// instead — +10 min at race power (up to 30 in all), shown on that session. Else it's let go.
function foldIn(p, item, d, was, { today, fallback, doneToday, roomOf = null, raceDate = null }) {
  const LONG = item.kind === 'run' ? ['runL'] : ['L', 'brickB'];
  const t = itemsIn(p, today, addDays(today, 6), fallback).find((y) => LONG.includes(y.role) && !y.added && String(y.ref || '').startsWith('tri:') && !(y.date === today && doneToday) && !nearRace(raceDate, y.date));
  const e = t ? p.edits[t.id] || {} : null;
  const want = t ? Math.min(10, 30 - (e.rp || 0)) : 0;
  // Only what the long session has room for (a short long ride / run or a brick may have none), in whole 5 min.
  const add = want > 0 && roomOf ? Math.min(want, Math.floor(Math.max(0, roomOf(t, want) || 0) / 5) * 5) : want;
  if (!t || add < 5) return { plan: p, note: `${cap(was)} wasn't made up: no day this week keeps 48 h from your other hard sessions, ${t && want > 0 ? `${wdName(t.date)}'s ${sessionName(t)} has no room for more race-power time, ` : ''}and doubling up stacks fatigue without adding fitness.` };
  const into = sessionName(t);
  const folded = [...(e.folded || []), { from: d, id: item.id, min: add, name: sessionName(item), into }];
  const q = { ...p, edits: { ...p.edits, [t.id]: { ...e, folded, rp: Math.min(30, folded.reduce((s, f) => s + f.min, 0)) } } };
  return { plan: q, note: `${cap(was)} was missed — no day this week keeps 48 h from your other hard sessions, so it goes into ${t.date === today ? 'today' : `${wdName(t.date)}`}'s ${into} instead: +${add} min at ${WORDS.power}.` };
}
// A long run that finds no day: its endurance goes into the next easy ride instead (the bike is the cheapest place for
// aerobic time — runners who swapped easy running for riding kept their race times): 90 min at home, 75 offshore or
// the day before the next long run.
function extendRide(p, item, d, { today, fallback, doneToday }) {
  const int = (x) => itemsOn(p, x, fallback).some((y) => HARD_INT(y));
  const t = itemsIn(p, today, addDays(today, 6), fallback).find((y) => y.kind === 'bike' && y.role === 'E' && y.auto && !y.added && !p.edits[y.id]?.extend && !(y.date === today && doneToday) && !int(addDays(y.date, 1)));
  if (!t) return null;
  const min = locationOn(p, t.date, fallback) === 'hitch' || itemsOn(p, addDays(t.date, 1), fallback).some((y) => y.role === 'runL') ? 75 : 90;
  return { plan: { ...p, edits: { ...p.edits, [t.id]: { ...p.edits[t.id], extend: min, extendFor: { id: item.id, from: d } } } }, date: t.date, min };
}
// Run-race weeks (5K … marathon): fit the missed key run(s) back in, the way a no-go Tuesday is handled — the most
// important goes on the next day it can, and a coming hard run may shift a day or two (its leg day too) so every hard
// run keeps 48 h, a long run is never squeezed between two hard runs, and each day keeps its cardio: easy sessions that
// lose their day move to the one that came free, a ride first where both neighbours are hard runs. Every combination
// of days is scored; dropping a session costs more the more it matters, so it's let go only when nothing fits.
function replanRun(p, list, o) {
  const { today, fallback, raceDate, doneToday, acts, minutesOf, roomOf, order } = o;
  const none = { plan: p, notes: [], handled: [] };
  const rk = (role) => { const i = order.indexOf(role); return i < 0 ? 2 : i; };
  // Taper and race week: makeUp's rules (nothing within 3 days of the race), no reshuffling.
  if (!(list.length || o.lead) || (raceDate && dayNum(raceDate) - dayNum(today) <= 10)) return none;
  const miss = [], notes = [], handled = [];
  const T = dayNum(today);
  const soon = itemsIn(p, today, addDays(today, 6), fallback);
  for (const m of list) {
    const { item, d } = m;
    if (item.added || miss.length >= 2) continue;
    // A make-up missed again: one more try for the race's most important run, then it's let go (makeUp says so).
    if (item.madeUp && (rk(item.role) > 0 || p.edits[item.id]?.tries || T - dayNum(item.madeUp) > 6)) continue;
    const nx = soon.find((y) => y.id !== item.id && y.role === item.role);
    if (nx && dayNum(nx.date) - T <= (item.role === 'runL' ? 5 : 3)) continue;   // the next one covers it (makeUp says so)
    miss.push({ ...m, first: item.madeUp || d });
    handled.push(m);
  }
  // o.lead: nothing was missed, but the runs shifted for a make-up already done need their 48 h under the new schedule.
  if (!miss.length && !o.lead) return none;
  // A coming make-up that matters less than what was just missed gives way: it's placed again (or let go) with it.
  const again = miss.length === 1 ? soon.filter((y) => y.madeUp && !p.edits[y.id]?.picked && !y.added && ['runI', 'runQ', 'runL'].includes(y.role) && y.id !== miss[0].item.id && !(y.date === today && doneToday) && rk(y.role) > rk(miss[0].item.role)).slice(0, 1) : [];
  for (const y of again) miss.push({ item: y, d: y.madeUp, first: y.madeUp, was: y.date });
  const N = 6, win = Array.from({ length: N + 1 }, (_, i) => addDays(today, i));
  const far = itemsIn(p, addDays(today, -3), addDays(today, 13), fallback);
  const mine = new Set(miss.map((m) => m.item.id));
  const ed = (y) => p.edits[y.id] || {};
  const own = (y) => y.auto && !y.added && !y.madeUp && (!y.moved || ed(y).shiftedBy);   // not placed by Korey
  const at = (y) => dayNum(y.date) - T;
  const RUNS = ['runI', 'runQ', 'runL'];
  const minsOf = (y) => (minutesOf ? minutesOf(y) : null) ?? refMin(y);
  const isInt = (role) => role !== 'runL';
  // Coming key runs of the next 4 days may shift; the rest of the week, and anything Korey placed, stays.
  const mov = far.filter((y) => at(y) >= (doneToday ? 1 : 0) && at(y) <= 4 && RUNS.includes(y.role) && own(y) && !mine.has(y.id)).slice(0, 3);
  const movIds = new Set(mov.map((y) => y.id)), flex = new Set([...movIds, ...again.map((y) => y.id)]);
  const open = win.filter((x) => !isNoGo(p, x, fallback) && !restAfter(p, x) && !(x === today && doneToday)
    && !far.some((y) => y.date === x && !isStr(y) && !movIds.has(y.id) && !mine.has(y.id) && (isKey(y) || !own(y) || y.kind === 'swim'))
    && !(raceDate && dayNum(raceDate) - dayNum(x) <= 6)).map((x) => dayNum(x) - T);
  // What's fixed around them: done days before today (and today, if something is done), planned days after.
  const h = hardDays(p, addDays(today, -7), addDays(today, 13), { today, fallback, acts, skip: mine, minutesOf });
  const fixInt = new Map(), fixDay = new Set(), fixLong = [];
  for (const [x, sp] of h.int) { const k = dayNum(x) - T; if (k < 0 || !far.some((y) => y.date === x && flex.has(y.id) && HARD_INT(y)) || (acts[x] || []).some((a) => a.int)) fixInt.set(k, sp); }
  for (const x of h.day) { const k = dayNum(x) - T; if (k < 0 || fixInt.has(k) || !far.some((y) => y.date === x && flex.has(y.id))) fixDay.add(k); }
  for (const y of far) if (y.role === 'runL' && !movIds.has(y.id) && !mine.has(y.id) && (at(y) >= 0 || matchDay(far.filter((z) => z.date === y.date), acts[y.date] || []).planned.some((x) => x.item.id === y.id && x.act))) fixLong.push(at(y));
  const roleAt = new Map(far.filter((y) => at(y) >= 0 && RUNS.includes(y.role) && !movIds.has(y.id) && !mine.has(y.id)).map((y) => [at(y), y.role]));
  // Strength in the window: leg days follow the hard days (same days, reshuffled), never the day before a key session or
  // next to another leg day.
  const str = far.filter((y) => isStr(y) && at(y) >= (doneToday ? 1 : 0) && at(y) <= N && own(y));
  const legsFix = new Set(far.filter((y) => isLegs(y) && !str.includes(y) && (at(y) >= 0 || matchDay(far.filter((z) => z.date === y.date), acts[y.date] || []).planned.some((x) => x.item.id === y.id && x.act))).map(at));
  const lastDay = str.length ? at(str.at(-1)) : 0;
  // Leg days for a set of key days: which of the strength days carry the leg sessions (null: no legal way).
  const three = (l) => { const s = [...new Set(l)].sort((a, b) => a - b); return s.some((k, i) => i >= 2 && k - s[i - 2] <= 4); };
  const legsFor = (keys) => {
    const days = str.map(at), legs = str.map((y, i) => i).filter((i) => isLegs(str[i]));
    const bad = (k) => keys.has(k + 1) || legsFix.has(k - 1) || legsFix.has(k + 1);
    let best = null;
    const go = (i, used) => {
      if (i === legs.length) { const c = used.reduce((t, k, n) => t + (k === days[legs[n]] ? 0 : keys.has(k) ? 1 : 2) + (mondayOf(addDays(today, k)) === mondayOf(addDays(today, days[legs[n]])) ? 0 : 3), 0)
        + (three([...legsFix, ...used]) ? 12 : 0); if (!best || c < best.c) best = { c, days: [...used] }; return; }
      for (const k of days) if (!used.includes(k) && !bad(k) && used.every((u) => Math.abs(u - k) >= 2)) go(i + 1, [...used, k]);
    };
    go(0, []);
    return best && { ...best, legs };
  };
  let best = null;
  const score = (pos) => {
    const all = [...pos.entries()].filter(([, k]) => k != null).map(([y, k]) => ({ y, k, role: y.role }));
    const days = new Set(all.map((x) => x.k));
    if (days.size !== all.length) return;
    let c = 0;
    const ints = [...all.filter((x) => isInt(x.role)).map((x) => x.k)], runInts = [...fixInt].filter(([, sp]) => sp.has('run')).map(([k]) => k);
    const hard = new Set([...fixDay, ...ints, ...all.filter((x) => x.role === 'runL' && (minsOf(x.y) ?? 0) >= 90).map((x) => x.k)]);
    for (const k of ints) if (runInts.some((r) => Math.abs(r - k) < 2) || ints.some((r) => r !== k && Math.abs(r - k) < 2)) return;
    for (const { k } of all) if ([[-2, -1], [-1, 1], [1, 2]].some(([a, b]) => hard.has(k) && hard.has(k + a) && hard.has(k + b))) return;
    const every = new Set([...ints, ...runInts]), longs = [...fixLong, ...all.filter((x) => x.role === 'runL').map((x) => x.k)];
    for (const k of longs) {
      if (longs.some((l) => l !== k && Math.abs(l - k) < 5)) return;
      if (k < 0 && !every.has(k + 1)) continue;
      if (every.has(k - 1) && every.has(k + 1)) return;            // never squeezed between two hard runs
      if (every.has(k + 1)) c += 28;                               // tired legs for the hard run after it
      if (every.has(k - 1)) c += 8;
    }
    // The same kind of hard run at least 3 days apart; a third hard run within 7 days costs.
    for (const x of all.filter((y) => isInt(y.role))) if ([...roleAt, ...all.filter((y) => y !== x).map((y) => [y.k, y.role])].some(([k, r]) => r === x.role && Math.abs(k - x.k) < 3)) return;
    const e = [...every].sort((a, b) => a - b);
    for (let i = 2; i < e.length; i++) if (e[i] - e[i - 2] < 7 && ints.some((k) => k >= e[i - 2] && k <= e[i])) c += 5;
    const legs = legsFor(new Set([...days, ...roleAt.keys()]));
    if (!legs) return;
    c += legs.c;
    for (const x of all) if (legsFix.has(x.k - 1)) c += x.k > 0 ? 24 : 12;   // heavy legs the day before (that can't move)
    for (const m of miss) { const k = pos.get(m.item), r = rk(m.item.role); c += k == null ? [60, 36, 24][r] : k * [6, 4, 3][r] + (fixInt.has(k - 1) || fixInt.has(k + 1) ? 3 : 0); }
    for (const y of mov) { const s = Math.abs(pos.get(y) - at(y)); if (s) c += 6 + 3 * s; }
    if (miss.length && open.includes(0) && !days.has(0)) c += 10;                 // the day after a missed day gets a key session
    if (!best || c < best.c) best = { c, pos: new Map(pos), legs };
  };
  const cand = [...miss.map((m) => ({ y: m.item, ks: [...open.filter((k) => k < N), null] })), ...mov.map((y) => ({ y, ks: open.filter((k) => Math.abs(k - at(y)) <= 2) }))];
  if (cand.some((x) => !x.ks.length)) return none;
  const walk = (i, pos) => { if (i === cand.length) { score(pos); return; } for (const k of cand[i].ks) { if (k != null && [...pos.values()].includes(k)) continue; pos.set(cand[i].y, k); walk(i + 1, pos); pos.delete(cand[i].y); } };
  walk(0, new Map());
  if (!best) return none;
  // ---- apply
  const q = clone(p), day = (k) => addDays(today, k);
  const placed = miss.filter((m) => best.pos.get(m.item) != null), lead = placed[0]?.item.id || o.lead;
  const strip = (e) => (e ? (({ before, ...r }) => r)(e) : null);
  // An easy ride made longer (extend) keeps its length: no plain workout in its place.
  const fitPatch = (y, x) => { const f = fitTo({ ...y, date: x }, p, x, fallback); return f && { ...(f.kind !== y.kind ? { kind: f.kind } : {}), ...(f.focus !== y.focus ? { focus: f.focus } : {}), ...(f.profile !== y.profile ? { profile: f.profile } : {}), ...(f.ref !== y.ref && !/:rp\d/.test(y.ref || '') && !y.extend ? { ref: f.ref } : {}) }; };
  const shift = (y, k) => {
    if (at(y) === k) return true;
    const x = day(k), f = fitPatch(y, x); if (!f) return false;
    const e = p.edits[y.id];
    q.edits[y.id] = { ...(e || {}), ...f, date: x, shiftedBy: lead, from: y.date, before: e ? (e.shiftedBy ? e : strip(e)) : null };
    return true;
  };
  const shifted = [];
  if (placed.length || o.lead) {
    for (const m of placed) {
      const { item, d, first } = m, k = best.pos.get(item), x = day(k), f = fitPatch(item, x);
      if (!f) return none;
      const near = [-1, 1].map((n) => day(k + n)).find((y) => h.int.has(y) && !h.int.get(y).has('run'));
      const nb = near ? `${wdName(near)}'s ${sessionName(itemsOn(p, near, fallback).find(HARD_INT) || { role: 'Q' })}` : null;
      const e = p.edits[item.id];
      q.edits[item.id] = { ...(e || {}), ...f, date: x, madeUp: first, ...(isInt(item.role) && nb ? { easier: nb } : { easier: undefined }), ...(m.was && x !== m.was ? { gave: { to: lead, was: m.was } } : {}), ...((item.madeUp && !m.was) || m.re?.tries ? { tries: 1 } : {}), before: item.madeUp ? e?.before || null : e ? strip(e) : null };
      m.to = x;
    }
    // A make-up that gave way for good goes back to its own day; the sessions shifted for it now belong to this one.
    for (const y of again) if (best.pos.get(y) == null) {
      for (const e of [...Object.values(q.edits), ...q.added]) { if (e.shiftedBy === y.id) e.shiftedBy = lead; if (e.replacedBy === y.id) e.replacedBy = lead; }
      const b = p.edits[y.id].before; if (b) q.edits[y.id] = b; else delete q.edits[y.id];
    }
    for (const y of mov) { const k = best.pos.get(y); if (k !== at(y)) { if (!shift(y, k)) return none; shifted.push({ y, x: day(k) }); } }
    // Leg days follow; the other strength takes the days they left.
    const lg = best.legs, legDay = new Map(lg.legs.map((i, n) => [i, lg.days[n]]));
    const freeDays = str.map(at).filter((k) => !lg.days.includes(k));
    const others = str.map((y, i) => i).filter((i) => !legDay.has(i));
    // Those already on a day that stays theirs keep it.
    const stay = others.filter((i) => freeDays.includes(at(str[i])));
    const rest = freeDays.filter((k) => !stay.some((i) => at(str[i]) === k));
    const go = [...legDay, ...others.filter((i) => !stay.includes(i)).map((i, n) => [i, rest[n]])];
    for (const [i, k] of go) if (k != null && at(str[i]) !== k) { if (!shift(str[i], k)) return none; if (isLegs(str[i])) (shifted.legs ||= []).push(day(k)); }
    // Easy cardio: the days that now hold a key run give theirs up; days a key run left get one of those.
    const keyDays = new Set([...best.pos.values()].filter((k) => k != null));
    const easy = far.filter((y) => at(y) >= 0 && at(y) <= N && !isStr(y) && !isKey(y) && y.kind !== 'swim' && own(y) && keyDays.has(at(y)));
    const vac = [...mov, ...again].map((y) => at(y)).filter((k) => !keyDays.has(k) && !far.some((y) => at(y) === k && !isStr(y) && !movIds.has(y.id)));
    const int = new Set([...fixInt.keys(), ...[...best.pos].filter(([y, k]) => k != null && isInt(y.role)).map(([, k]) => k)]);
    for (const k of vac.sort((a, b) => (int.has(b - 1) && int.has(b + 1)) - (int.has(a - 1) && int.has(a + 1)))) {
      if (!easy.length) break;
      const tight = int.has(k - 1) && int.has(k + 1), i = Math.max(0, easy.findIndex((y) => (tight ? y.kind === 'bike' : at(y) !== k)));
      const [y] = easy.splice(i, 1); shift(y, k);
    }
    for (const y of easy) q.edits[y.id] = { ...(p.edits[y.id] || {}), removed: true, replacedBy: lead };
  }
  let out = q;
  if (!placed.length && shifted.length) notes.push(newSchedule(`${cap(shifted.map(({ y, x }) => `the ${sessionName(y)} is on ${dayName(x, today)}`).join(' and '))}, so the hard runs keep 48 h between them.`));
  for (const m of miss) {
    const name = sessionName(m.item), was = `${cap(wdName(m.d))}'s ${name}`, again = m.item.madeUp ? ' again' : '';
    if (m.was && !placed.length) continue;
    if (m.was && m.to) { if (m.to !== m.was) notes.push(`${was} (a make-up) is moved to ${dayName(m.to, today)} to make room.`); continue; }
    if (m.to) {
      const mv = m === placed[0] ? shifted : [];
      const tail = mv.length ? ` ${cap(mv.map(({ y, x }) => `${dayName(y.date, today)}'s ${sessionName(y)} moves to ${dayName(x, today)}`).join(' and '))}${mv.some(({ y, x }) => x < y.date) ? ', so the hard run gets the fresher legs and both still fit' : ' so the hard runs keep 48 h between them'}${shifted.legs ? `; leg day${shifted.legs.length > 1 ? 's are' : ' is'} ${shifted.legs.sort().map((x) => dayName(x, today)).join(' and ')}` : ''}.` : '';
      if (!m.re) notes.push(`${was} was missed${again} — moved to ${dayName(m.to, today)}.${tail}`);
      else if (m.to !== m.re.was || tail) notes.push(newSchedule(`${was} is now planned for ${dayName(m.to, today)}.${tail}`));
      continue;
    }
    if (m.item.role === 'runL') {
      const r = extendRide(out, m.item, m.d, o);
      if (r) out = r.plan;
      const say = m.re ? newSchedule : (t) => t;
      notes.push(say(`${was} ${m.was ? '(a make-up) gives way' : `was missed${again}`} — no good day left for it this week${r ? `, so ${r.date === today ? "today's" : `${wdName(r.date)}'s`} easy ride grows to ${r.min} min to keep the endurance` : ", so it's let go; the next one carries on"}.`));
    } else { const r = foldIn(out, m.item, m.d, `${wdName(m.d)}'s ${name}`, o); out = r.plan; notes.push(m.re ? newSchedule(r.note) : r.note); }
  }
  return { plan: out, notes, handled };
}
// Days of the week from Monday `mon` with strength: done, or still planned (without the sessions in `skip`).
// Strength days a week: four in Korey's plans, what the week has in someone's own.
const strDays = (p) => (isMix(p) ? strengthDays(p.mix) : 4), numWord = (n) => ['no', 'one', 'two', 'three', 'four', 'five'][n] || n;
const liftedOn = (acts, x) => (acts[x] || []).some((a) => a.kind === 'gym' || a.kind === 'tonal');
// A core session he added isn't one of the four: it trains neither legs, push nor pull, and a Push make-up was let go for it.
const coreExtra = (y) => !!y.added && /^core$/i.test(y.focus || '');
function liftDays(p, mon, { today, fallback, acts = {} }, skip) {
  const all = itemsIn(p, mon, addDays(mon, 6), fallback).filter(isStr), its = all.filter((y) => !skip.has(y.id) && !coreExtra(y));
  const onlyCore = (x) => { const l = all.filter((y) => y.date === x); return l.length > 0 && l.every(coreExtra) && !(acts[x] || []).some((a) => (a.kind === 'gym' || a.kind === 'tonal') && a.groups?.length); };
  return Array.from({ length: 7 }, (_, k) => addDays(mon, k)).filter((x) => (liftedOn(acts, x) && !onlyCore(x)) || (x >= today && its.some((y) => y.date === x))).length;
}
// Upper-body make-ups still to come that would be a fifth session this week: he lifted on his own meanwhile, or the make-up
// called missed turned up late. (Not one he changed himself; legs stay.)
function extraMakeUps(p, o) {
  if (p.tri === false) return [];
  const { today, fallback, acts = {} } = o, mon = mondayOf(today), skip = new Set(), out = [];
  for (const it of itemsIn(p, today, addDays(mon, 6), fallback).filter((y) => y.madeUp && isStr(y) && !isLegs(y) && (y.added || byForge(p.edits[y.id] || {})) && !(y.date === today && liftedOn(acts, today))).sort((a, b) => b.date.localeCompare(a.date))) {
    skip.add(it.id);
    if (liftDays(p, mon, o, skip) >= strDays(p)) out.push(it); else skip.delete(it.id);
  }
  return out;
}
// Strength missed with the next one like it close by, or a strength make-up missed too: a free day of the same week (no
// strength on it yet), so the week keeps its four. Korey: "make up on free days" — it used to be let go. Legs become upper
// body: the next leg day is near, and never two days of legs running. → { plan, note }, or null when the week has no free
// day left or has its four anyway (a session of his own counts).
function onFreeDay(p, item, d, { today, fallback, raceDate, doneToday, acts = {} }) {
  if (p.tri === false) return null;
  const mon = mondayOf(d), week = Array.from({ length: 7 }, (_, k) => addDays(mon, k)), lifted = (x) => liftedOn(acts, x);
  const near = itemsIn(p, addDays(mon, -1), addDays(mon, 7), fallback).filter((y) => y.id !== item.id), on = (x) => near.filter((y) => y.date === x), planned = (x) => x >= today && on(x).some(isStr);
  if (today > addDays(mon, 6) || week.filter((x) => lifted(x) || planned(x)).length >= strDays(p)) return null;
  const days = week.filter((x) => x >= today && !lifted(x) && !planned(x) && !(x === today && doneToday) && !isNoGo(p, x, fallback) && !nearRace(raceDate, x, 3) && strengthOptions(p, locationOn(p, x, fallback)).length);
  const half = (y) => (/push/i.test(y.focus || '') ? 'push' : /pull/i.test(y.focus || '') ? 'pull' : ''), legs = isLegs(item);
  let best = null;
  for (const x of days) {
    const by = [-1, 1].flatMap((k) => on(addDays(x, k)).filter(isStr).map(half));
    for (const f of legs ? ['push', 'pull'] : [half(item)]) {
      const pen = (dayNum(x) - dayNum(today)) * 0.5 + (on(x).some(isKey) ? 3 : 0) + (f && by.includes(f) ? 4 : 0);
      if (!best || pen < best.pen) best = { x, f, pen };
    }
  }
  const fit = best && fitTo({ ...item, date: best.x }, p, best.x, fallback);
  if (!fit) return null;
  const old = p.edits[item.id] || null, patch = { date: best.x, madeUp: item.madeUp || d, ...(legs ? { upper: best.f === 'push' ? 'upper2' : 'upper' } : {}), ...Object.fromEntries(['kind', 'focus', 'profile', 'ref'].filter((k) => fit[k] !== item[k]).map((k) => [k, fit[k]])) };
  const before = item.added ? (item.madeUp ? item.before : { date: item.date, kind: item.kind, focus: item.focus, profile: item.profile, ref: item.ref }) : item.madeUp ? old?.before || null : old;
  const q = item.added ? { ...p, added: p.added.map((a) => (a.id === item.id ? { ...a, ...patch, before } : a)) } : { ...p, edits: { ...p.edits, [item.id]: { ...old, ...patch, before } } };
  const to = best.x === today ? 'today' : best.x === addDays(today, 1) ? 'tomorrow' : wdName(best.x);
  return { plan: q, note: `${cap(wdName(d))}'s ${sessionName(item)} was missed${item.madeUp ? ' again' : ''} — moved to ${to}${legs ? ' as upper body, since the next leg day is close' : ''}.` };
}
// Korey: "muscles shouldn't be neglected because of a plan. Adapt the plan. If I miss upper body the following day should have
// upper body and vice versa for any other muscle group." After a missed strength day the strength days left this week (and a
// free one, so the week keeps its four) are dealt again: every way to spread legs, push and pull over them is scored, the
// missed group first, then no group left waiting. Never legs two days running, three in five or the day before a key session (then
// they wait); one of the week's two leg days may go for it. The days stay; only what is trained changes (edits[id].as, asBy = the missed one). Without room for a fifth day (the
// week has its four, or is over) the coming days still swap. → { plan, note } or null (nothing better).
const GROUPS = ['legs', 'push', 'pull'], GROUP_TXT = { legs: 'Legs', push: 'Push', pull: 'Pull' };
const groupOf = (it) => (isLegs(it) ? 'legs' : /^push$/i.test(it.focus || '') ? 'push' : /^pull$/i.test(it.focus || '') ? 'pull' : null);
function redeal(p, item, d, { today, fallback, raceDate, doneToday, acts = {}, last = {} }, mode = '') {      // 'age': no make-up, only how long each group waited; 'swap': no make-up, the missed group next
  let miss = groupOf(item); const mine = p.edits[item.id] || {}, own = miss;
  if (p.tri === false || !miss || !item.auto || mine.picked || mine.focus) return null;
  const sun = addDays(mondayOf(d), 6), inWeek = today <= sun, end = inWeek ? sun : addDays(today, 6), at = {};
  for (const y of itemsIn(p, addDays(today, -21), addDays(today, 11), fallback)) if (y.id !== item.id) (at[y.date] ||= []).push(y);
  const on = (x) => at[x] || [], lifts = (x) => on(x).filter(isStr), N = dayNum, days = Array.from({ length: N(end) - N(today) + 1 }, (_, k) => addDays(today, k));
  const open = (x) => !liftedOn(acts, x) && !(x === today && doneToday) && !nearRace(raceDate, x, 3);
  // Days whose strength may change: the plan's own, not one Korey picked or moved, not one already swapped for legs done.
  const free = (y) => { const e = p.edits[y.id]; return y.auto && !!groupOf(y) && (!e || !(e.picked || e.focus || e.legsDid || e.minutes || (e.date && !byForge(e)))); };
  // (A core session he added that day doesn't make it another day.)
  const main = (x) => lifts(x).filter((y) => !coreExtra(y));
  const slots = days.filter((x) => open(x) && main(x).length === 1 && free(main(x)[0])).map((x) => ({ x, y: main(x)[0], g: groupOf(main(x)[0]) }));
  const extra = inWeek && !mode && liftDays(p, mondayOf(d), { today, fallback, acts }, new Set([item.id])) < strDays(p) ? days.filter((x) => open(x) && !lifts(x).length && !isNoGo(p, x, fallback) && strengthOptions(p, locationOn(p, x, fallback)).length) : [];
  if (!slots.length && !extra.length) return null;
  // What was trained when: done days (by the muscles worked, else by the plan), fixed days, and the days after.
  const past = { legs: [], push: [], pull: [] };
  for (let x = addDays(today, -21); x <= today; x = addDays(x, 1)) {
    const got = (acts[x] || []).filter((a) => a.kind === 'gym' || a.kind === 'tonal'); if (!got.length) continue;
    // (A session Forge can't place — "Tonal workout", core only — counts as the one that was planned.)
    const gs = got.some((a) => a.groups?.length) ? got.flatMap((a) => a.groups || []) : lifts(x).map(groupOf);
    for (const g of new Set(gs)) past[g]?.push(N(x));
  }
  // Not when he trained it on his own just before or since, or when a make-up just came off: then only freshness counts.
  // (last: when he trained a group longer ago than the activities passed in.)
  for (const g of GROUPS) if (!past[g].length) past[g].push(last[g] && last[g] < today ? Math.max(N(last[g]), N(today) - 21) : N(today) - 14);
  // Upper body missed again on a day that had been dealt, or the other half waiting 3 days longer: that half goes first.
  const age = (g) => Math.max(...past[g].filter((n) => n <= N(today))), other = miss === 'push' ? 'pull' : miss === 'pull' ? 'push' : null;
  if (other && age(miss) - age(other) >= (mine.as || mine.madeUp ? 1 : 3)) miss = other;
  const due = mode !== 'age' && !past[miss].some((n) => n >= N(d) - 2 && n <= N(today));
  for (let x = today; x <= addDays(today, 11); x = addDays(x, 1)) if (!liftedOn(acts, x) && !slots.some((s) => s.x === x)) for (const y of lifts(x)) { const g = groupOf(y); if (g) past[g].push(N(x)); }
  const base = N([...slots.map((s) => s.x), ...extra].sort()[0]), key = (x) => on(x).some(isKey), want = slots.filter((s) => s.g === 'legs').length + (extra.length && own === 'legs' ? 1 : 0);
  const legsYet = past.legs.some((n) => n >= N(mondayOf(today)) && n <= N(end));      // (else this week's last leg day would go: legs waited 12 days after three misses running)
  let best = null;
  for (const ex of [...extra, null]) {      // null: no make-up, only the days there are
    const S = [...slots, ...(ex ? [{ x: ex, g: own, extra: true }] : [])].sort((a, b) => a.x.localeCompare(b.x));
    for (let c = 0; c < 3 ** S.length; c++) {
      const g = S.map((_, i) => GROUPS[Math.floor(c / 3 ** i) % 3]), nLegs = g.filter((z) => z === 'legs').length; if (!S.length || nLegs > want) continue;
      let pen = (want - nLegs) * 9 + (want && !nLegs && !legsYet ? 8 : 0) + (ex ? (N(ex) - base) * 0.3 + (key(ex) ? 1 : 0) : extra.length ? 14 : 0), ok = true;
      S.forEach((s, i) => {
        const same = !s.extra && s.g === g[i]; if (!same && !s.extra) pen += 0.5;
        if (g[i] === 'legs' && !same) { if (key(addDays(s.x, 1)) || restAfter(p, s.x)?.legs) ok = false; if (!key(s.x)) pen += 1.5; }
      });
      if (!ok) continue;
      const first = S.findIndex((_, i) => g[i] === miss); if (due) { const wait = first < 0 ? 5 : N(S[first].x) - base; pen += wait ? 10 + wait * 4 : 0; }      // the very next strength day, over keeping both leg days
      for (const z of GROUPS) {
        const seq = [...past[z], ...S.filter((_, i) => g[i] === z).map((s) => N(s.x))].sort((a, b) => a - b), fresh = new Set(z === 'legs' ? S.filter((s, i) => g[i] === 'legs' && (s.extra || s.g !== 'legs')).map((s) => N(s.x)) : []);
        for (let i = 1; i < seq.length && ok; i++) {
          const gap = seq[i] - seq[i - 1]; if (seq[i] < N(today)) continue;
          if (z === 'legs' && (gap <= 1 || (i >= 2 && seq[i] - seq[i - 2] <= 4 && [0, 1, 2].some((k) => fresh.has(seq[i - k]))))) ok = false;      // nor three leg days in five
          pen += gap > 7 ? (gap - 7) ** 2 * (seq[i] > N(end) ? 0.75 : 1.5) : z === 'legs' ? (gap === 2 ? 1.5 : 0) : gap <= 1 ? 40 : gap === 2 ? 4.5 : gap === 3 ? 0.5 : 0;
        }
      }
      if (ok && (!best || pen < best.pen - 1e-9)) best = { pen, S, g, ex };
    }
  }
  if (!best) return null;
  // The free days left would only train the same muscles two days running: better let go.
  if (!best.ex && best.S.every((s, i) => s.g === best.g[i])) return extra.length ? { plan: p, note: `${cap(wdName(d))}'s ${sessionName(item)} was missed${item.madeUp ? ' again' : ''} — let go: another one this week would train the same muscles two days running.` } : null;
  const q = clone(p), leg = (y) => (/:S:lower2$/.test(y.id) || /lowerB/.test(y.focus || '') ? 'lower2' : 'lower');
  const spare = [...best.S.filter((s, i) => !s.extra && s.g === 'legs' && best.g[i] !== 'legs').map((s) => leg(s.y)), ...(own === 'legs' ? [leg(item)] : [])], told = [];
  best.S.forEach((s, i) => {
    const g = best.g[i]; if (!s.extra && s.g === g) return;
    const as = g === 'legs' ? spare.shift() || 'lower' : g === 'push' ? 'upper2' : 'upper'; told.push([s.x, g, '']);
    if (!s.extra) {
      const { upper, as: _a, asBy: _b, ...e } = q.edits[s.y.id] || {};
      // Back to what the plan had there: not a change any more.
      if (Object.keys(e).length) q.edits[s.y.id] = e; else delete q.edits[s.y.id];
      const own = main(s.x)[0] && itemsOn(q, s.x, fallback).find((y) => y.id === s.y.id);
      if (!own || groupOf(own) !== g) q.edits[s.y.id] = { ...e, as, asBy: item.id };
      return;
    }
    const fit = fitTo({ ...item, date: s.x }, p, s.x, fallback) || item, { upper, legsDid, as: _a, asBy: _b, ...old } = mine;
    q.edits[item.id] = { ...old, as, date: s.x, madeUp: item.madeUp || d, ...Object.fromEntries(['kind', 'profile', 'ref'].filter((k) => fit[k] !== item[k]).map((k) => [k, fit[k]])), before: item.madeUp ? mine.before || null : p.edits[item.id] || null };
  });
  // The missed group itself, when it isn't what changes: "Legs Thu as planned" — or next week, when its days can't take it.
  const at1 = best.S.findIndex((_, i) => best.g[i] === miss), later = at1 < 0 && past[miss].filter((n) => n > N(today)).sort((a, b) => a - b)[0];
  if (at1 >= 0 && !told.some((t) => t[1] === miss)) told.push([best.S[at1].x, miss, ' as planned']);
  if (later && later - N(today) < 7) told.push([addDays(today, later - N(today)), miss, ' as planned']);
  if (best.S[0]?.x === today && !told.some((t) => t[0] === today)) told.push([today, best.g[0], ' as planned']);
  const said = told.sort((a, b) => a[0].localeCompare(b[0])).map(([x, g, t]) => `${GROUP_TXT[g]} ${x === today ? 'today' : x === addDays(today, 1) ? 'tomorrow' : wdName(x)}${t}`).join(', ');
  const legDays = best.g.filter((z) => z === 'legs').length, someLegs = legDays || legsYet;
  return { plan: q, note: `${cap(wdName(d))}'s ${sessionName(item)} was missed${item.madeUp ? ' again' : ''} — the plan adapts, freshest muscles first: ${said}${legDays < want && own !== 'legs' ? (someLegs ? ' (one leg day less this week)' : ' (no leg day this week)') : ''}${!best.ex && extra.length ? '. No fourth session this week: the free days left would train the same muscles two days running' : ''}.`, told: said };
}
// Strength days this week on which he trained something else than planned (Pull planned, legs done): what was planned is still
// waiting, so the coming days are dealt again. Once per day.
const otherThan = (g, d, acts = {}) => { const gs = (acts[d] || []).filter((a) => a.kind === 'gym' || a.kind === 'tonal').flatMap((a) => a.groups || []); return !!g && gs.length > 0 && !gs.includes(g); };
function offPlan(p, { today, fallback, acts = {} }) {
  if (isMix(p)) return [];
  if (p.tri === false) return [];
  return itemsIn(p, mondayOf(today), today, fallback).filter((y) => {
    if (!isStr(y) || !y.auto || !groupOf(y) || p.comp?.done?.[`${y.id}!${y.date}`]) return false;
    return otherThan(groupOf(y), y.date, acts);
  });
}
// The missed session turned up after all: what was dealt for it goes back to the plan. Once part of the deal has been trained,
// or another miss was dealt since, there is no way back: the coming days are dealt by what was really trained instead.
function undeal(p, it, o) {
  const { today, acts = {}, fallback } = o, linked = itemsIn(p, addDays(today, -10), addDays(today, 14), fallback).filter((y) => y.auto && p.edits[y.id]?.as && y.id !== it.id);
  const mine = linked.filter((y) => p.edits[y.id].asBy === it.id), over = (y) => y.date < today || (y.date === today && liftedOn(acts, today));
  for (const y of mine) if (!over(y)) {
    // (A make-up keeps what it was given: its day was chosen for that — a leg day's own legs could land next to other legs.)
    const { as, asBy, ...e } = p.edits[y.id]; if (e.madeUp) e.as = as; if (Object.keys(e).length) p.edits[y.id] = e; else delete p.edits[y.id];
  }
  if (!mine.some(over) && !linked.some((y) => !over(y) && !mine.includes(y)) && !(p.edits[it.id]?.as)) return p;
  const q = redeal(p, it, it.madeUp || it.date, o, 'age')?.plan || p;
  for (const [k, e] of Object.entries(q.edits)) if (e.asBy === it.id) q.edits[k] = { ...e, asBy: `${it.id}!` };      // looked at, once
  return q;
}
// Dealt again for a session that had no make-up of its own (no free day left) and was done after all.
const dealtWrong = (p, o) => itemsIn(p, addDays(o.today, -10), addDays(o.today, 1), o.fallback).filter((y) => isStr(y) && !p.edits[y.id]?.madeUp && y.date < o.today && Object.entries(p.edits).some(([k, e]) => k !== y.id && e.asBy === y.id && (e.date || homeOf(p, k, o.fallback)) >= o.today) && doneOn(p, y.id, y.date, o.acts || {}, o.fallback));
// The name a moved session had on the day it was missed (it can be dealt another group since).
export const itemThen = (p, it, fallback = 'home') => { const q = it.madeUp && !it.added ? { ...p, edits: { ...p.edits, [it.id]: p.edits[it.id]?.before || undefined } } : p; if (q !== p && !q.edits[it.id]) delete q.edits[it.id]; return itemsOn(q, it.madeUp || it.date, fallback).find((y) => y.id === it.id) || it; };
export const nameThen = (p, it, fallback) => sessionName(itemThen(p, it, fallback));
// Someone's own week (mix.js): what's missed or skipped goes to a free day of the same week — the spare one — or it's let go; nothing is
// piled up, nothing goes into next week. Legs that can't stand on the free day (right before a hard or long one) change places with an
// upper-body day. A missed push or pull with no day left: next week starts with it. Hard cardio may take an easy one's place.
const mixFits = (at, y, x) => { const prev = at(addDays(x, -1)), next = at(addDays(x, 1)); return isLegs(y) ? !next.some(isKey) && ![...prev, ...next].some(isLegs) : isStr(y) || (!prev.some(isLegs) && (!HARD_INT(y) || ![...prev, ...next].some(HARD_INT))); };
// Someone's own week: the next upper-body day trains what has waited longest. Push or pull that went a week or more without training, four days longer than the
// other, takes the other's place, and the other takes the next one of its own. Never something moved, picked or changed by hand, and not on a phone that has no
// strength from more than a week ago (then nobody knows how long it waited).
function longestWait(p, { today, fallback, acts = {}, last = {}, doneToday }) {
  if (!isMix(p)) return []; const as = { push: 'upper2', pull: 'upper' }, lastOf = (g) => [last[g] || '', ...Object.keys(acts).filter((d) => d <= today && acts[d].some((a) => (a.groups || []).includes(g)))].sort().at(-1), wait = (g) => (lastOf(g) ? dayNum(today) - dayNum(lastOf(g)) : 99);
  if (!Object.keys(last).length && !Object.keys(acts).some((d) => dayNum(today) - dayNum(d) >= 7 && acts[d].some((a) => a.groups?.length))) return [];
  const up = itemsIn(p, doneToday ? addDays(today, 1) : today, addDays(mondayOf(today), 13), fallback).filter((y) => isStr(y) && ['push', 'pull'].includes(groupOf(y))), y = up[0]; if (!y || !y.auto || y.madeUp || hisOwn(p, y) || p.edits[y.id]?.as) return [];
  const g = groupOf(y), o = g === 'push' ? 'pull' : 'push'; if (wait(o) < 7 || wait(o) - wait(g) < 4) return [];
  p.edits[y.id] = { ...(p.edits[y.id] || {}), as: as[o] }; const z = up[1]; if (z && groupOf(z) === o && z.auto && !z.madeUp && !hisOwn(p, z) && !p.edits[z.id]?.as) p.edits[z.id] = { ...(p.edits[z.id] || {}), as: as[g] };
  return [`${cap(o)} ${dayName(y.date, today)} instead of ${g}: ${lastOf(o) ? `it was last trained ${wait(o)} days ago` : 'it hasn’t been trained lately'}.`];
}
function mixMakeUp(p, item, d, { today, fallback, doneToday, acts = {}, re = null }) {
  const was = `${wdName(d)}'s ${sessionName(item)}`, on = (x) => (x === d ? '' : x === today ? 'today' : x === addDays(today, 1) ? 'tomorrow' : wdName(x)), out = (note, q = p) => ({ plan: q, note }), gone = 'was missed';
  // Done a day early or late, as something the plan didn't have that day.
  const same = (a) => (isStr(item) ? (a.kind === 'gym' || a.kind === 'tonal') && (!a.groups?.length || !groupOf(item) || a.groups.includes(groupOf(item))) : a.kind === item.kind);
  if (!re) for (const x of [addDays(d, 1), addDays(d, -1), addDays(d, 2)]) if (x <= today && matchDay(itemsOn(p, x, fallback), acts[x] || []).extra.some(same)) return out(`${cap(was)} is done: you did it on ${wdName(x)}.`);
  if (item.madeUp) return out(`${cap(was)} (already moved once) ${gone} too, so it's let go.`);
  // A race: what was missed in its last week stays missed, and nothing is moved into that week, onto the day itself or into the easy days after.
  const R = RUN_RACES[raceOf(p.mix)?.type], close = (x) => { if (!R) return false; const n = toRace(p.mix, x); return n >= -R.easy && n <= (!isStr(item) ? 7 : isLegs(item) ? R.legs : 2); };
  if (R && (item.taper || close(d))) return out(`${cap(was)} ${gone}. Rest does more for you around a race, so it's let go.`);
  if (!isStr(item) && !isKey(item)) return out(`${cap(was)} ${gone}. Easy ones aren't made up.`);
  const sun = addDays(mondayOf(d), 6), at = (x) => itemsOn(p, x, fallback).filter((y) => y.id !== item.id && !(x < today && !doneOn(p, y.id, x, acts, fallback))), days = [];
  for (let x = re?.skip ? addDays(today, 1) : today; x <= sun; x = addDays(x, 1)) if (!isNoGo(p, x, fallback) && !(x === today && doneToday) && !close(x)) days.push(x);
  const move = (q, y, x, more = {}) => { const f = fitTo({ ...y, date: x }, q, x, fallback) || y; return { ...q, edits: { ...q.edits, [y.id]: { ...q.edits[y.id], date: x, ...more, before: q.edits[y.id] || null, ...(f.focus !== y.focus && !q.edits[y.id]?.as ? { focus: f.focus } : {}) } } }; };
  const free = days.filter((x) => !at(x).length), e = free.find((x) => mixFits(at, item, x));
  if (e) return out(`${cap(was)} ${gone} — moved to ${on(e)}, a free day.`, move(p, item, e, { madeUp: d }));
  if (isLegs(item)) for (const u of days) {
    const y = at(u).find((z) => isStr(z) && !isLegs(z) && z.auto && !p.edits[z.id]), to = y && free.find((x) => x !== u);
    if (to && mixFits((x) => at(x).filter((z) => z.id !== y.id), item, u)) return out(`${cap(was)} ${gone} — legs ${on(u)} instead, and ${sessionName(y)} moves to ${on(to)}.`, move(move(p, item, u, { madeUp: d }), y, to, { shiftedBy: item.id, from: u }));
  }
  if (!isStr(item) && HARD_INT(item)) for (const x of days) {
    const y = at(x).find((z) => !isStr(z)); if (!y || isKey(y) || !y.auto || !mixFits(at, item, x)) continue;
    const q = move(p, item, x, { madeUp: d }); return out(`${cap(was)} ${gone} — ${on(x)} instead of the ${sessionName(y)}.`, { ...q, edits: { ...q.edits, [y.id]: { ...q.edits[y.id], removed: true, replacedBy: item.id } } });
  }
  const g = groupOf(item);
  if (isStr(item) && (g === 'push' || g === 'pull')) {
    const ups = itemsIn(p, addDays(sun, 1), addDays(sun, 7), fallback).filter((y) => isStr(y) && ['push', 'pull'].includes(groupOf(y)) && y.auto && !hisOwn(p, y)), other = g === 'push' ? 'pull' : 'push', as = { push: 'upper2', pull: 'upper' };
    if (ups.length >= 2 && groupOf(ups[0]) !== g && today <= ups[0].date) { const q = clone(p); for (const [y, v] of [[ups[0], g], [ups.find((z) => groupOf(z) === g) || ups[1], other]]) q.edits[y.id] = { ...(q.edits[y.id] || {}), as: as[v] }; return out(`${cap(was)} ${gone} — no free day left this week, so next week starts with ${g}.`, q); }
  }
  return out(`${cap(was)} ${gone} — no free day left this week, so it's let go.`);
}
function makeUp(p, item, d, { today, fallback, raceDate, doneToday, acts = {}, minutesOf = null, roomOf = null, re = null, last = {} }) {
  if (isMix(p)) return mixMakeUp(p, item, d, { today, fallback, doneToday, acts, re });
  const name = sessionName(item), was = `${wdName(d)}'s ${name}`;
  const keep = (note) => ({ plan: p, note });
  const fo = { today, fallback, raceDate, doneToday, acts, last }, freeDay = () => (isStr(item) && !re ? redeal(p, item, d, fo) || onFreeDay(p, item, d, fo) : null);
  if (item.madeUp) return freeDay() || keep(`${cap(was)} (already a make-up) was missed too — let go; the plan carries on.`);
  if (!isKey(item) && !isStr(item) && !(item.kind === 'swim' && item.role !== 'swim')) return keep(`${cap(was)} was missed — easy sessions aren't made up; the key ones matter more.`);
  if (raceDate && dayNum(raceDate) - dayNum(today) <= 3) return keep(`${cap(was)} was missed — not made up this close to the race; rest wins.`);
  // The window: the next 5 days, up to the next session of the same kind (that one covers it if it's within 3 days).
  if (isStr(item) && !re) { const dealt = redeal(p, item, d, fo); if (dealt) return dealt; }
  // Four strength sessions this week anyway, one of his own among them: a missed upper-body one isn't a fifth.
  if (isStr(item) && !isLegs(item) && !re && p.tri !== false && today <= addDays(mondayOf(d), 6) && liftDays(p, mondayOf(d), { today, fallback, acts }, new Set([item.id])) >= strDays(p)) return keep(`${cap(was)} was missed — the week has its ${numWord(strDays(p))} strength sessions anyway, so it's let go.`);
  const horizon = addDays(today, 5);
  const ahead = itemsIn(p, today, addDays(horizon, 1), fallback);
  const same = (y) => (isStr(item) ? isStr(y) && isLegs(y) === isLegs(item) : y.role === item.role || (item.quality && y.quality));
  const nx = ahead.find((y) => y.id !== item.id && same(y));
  // Long sessions need more room: two long runs (or rides) a couple of days apart cost more than they give.
  const LONG = ['L', 'runL', 'brickB'];
  if (nx && dayNum(nx.date) - dayNum(today) <= (LONG.includes(item.role) ? 5 : 3) && !isStr(item)) return keep(`${cap(was)} was missed — the next one is ${wdDate(nx.date)}, so it isn't doubled up.`);
  // One that lost its day to a new schedule still counts: only a leg day right next to another keeps it off.
  if (nx && isStr(item) && dayNum(nx.date) - dayNum(today) <= (re ? 0 : isLegs(item) ? 3 : 1)) return freeDay() || keep(`${cap(was)} was missed — the next ${isLegs(item) ? 'leg' : 'upper-body'} session is ${nx.date === today ? 'today' : nx.date === addDays(today, 1) ? 'tomorrow' : wdDate(nx.date)}.`);
  // Before a race: nothing on the last 3 days, no long session in the last 6.
  const late = (x) => nearRace(raceDate, x, LONG.includes(item.role) ? 6 : 3), run = p.tri !== false && weekKind(p) === 'run';
  const days = [];
  // (A skip never puts anything on the day he skips on.)
  for (let x = re?.skip ? addDays(today, 1) : today; x <= horizon && (!nx || x < addDays(nx.date, -1) || isStr(item)); x = addDays(x, 1)) if (!isNoGo(p, x, fallback) && !late(x) && !(x === today && doneToday) && !(isKey(item) ? restAfter(p, x) : isLegs(item) && restAfter(p, x)?.legs)) days.push(x);
  // A missed hard session never doubles up: never on a day with another hard session, not the day before or after one
  // in the same sport (≥ 48 h), never a third hard day in a row. Next to a hard session in the other sport is allowed,
  // a notch easier (`easier`; Today applies it). No such day → folded into the week's long session (foldIn).
  let near = null;
  if (HARD_INT(item)) {
    const h = hardDays(p, addDays(today, -2), addDays(horizon, 2), { today, fallback, acts, skip: item.id, minutesOf });
    const run3 = (x) => [[-2, -1], [-1, 1], [1, 2]].some(([a, b]) => h.day.has(addDays(x, a)) && h.day.has(addDays(x, b)));
    near = (x) => [-1, 1].map((k) => addDays(x, k)).filter((y) => h.int.has(y));
    const spaced = days.filter((x) => !h.int.has(x) && !run3(x) && near(x).every((y) => !h.int.get(y).has(item.kind)));
    if (!spaced.length) return foldIn(p, item, d, was, { today, fallback, doneToday, roomOf, raceDate });
    days.splice(0, days.length, ...spaced);
  }
  const out = {};
  for (const y of itemsIn(p, today, addDays(horizon, 1), fallback)) (out[y.date] ||= []).push(y);
  // (Moved for a skipped day: never the day after planned legs.)
  if ((re?.skip || isMix(p)) && isKey(item) && item.kind !== 'swim') days.splice(0, days.length, ...days.filter((x) => !(out[addDays(x, -1)] || []).some(isLegs)));
  // Run weeks: yesterday only counts for what was done — a missed session leaves today free for its own make-up.
  const yd = addDays(today, -1), y0 = itemsOn(p, yd, fallback);
  out[yd] = run ? matchDay(y0, acts[yd] || []).planned.filter((x) => x.act).map((x) => x.item) : y0;
  // The leg days further out count too (three in five).
  for (let k = -4; k <= -2; k++) { const x = addDays(today, k); out[x] = matchDay(itemsOn(p, x, fallback), acts[x] || []).planned.filter((z) => z.act && isLegs(z.item)).map((z) => z.item); }
  for (const y of itemsIn(p, addDays(horizon, 2), addDays(horizon, 4), fallback)) if (isLegs(y)) (out[y.date] ||= []).push(y);
  // (The session itself, still on a day that's over, isn't one of them.)
  for (const x of Object.keys(out)) out[x] = out[x].filter((y) => y.id !== item.id);
  // Never a leg day next to another leg day.
  const legsOn = (x) => (out[x] || []).some((y) => isLegs(y));
  const ok = isLegs(item) ? days.filter((x) => !legsOn(addDays(x, -1)) && !legsOn(addDays(x, 1))) : days;
  // Run weeks: key cardio goes on the next day it can; strength just needs a sensible day.
  let r = ok.length ? bestDay(p, item, ok, out, fallback, today, { ...(run && isKey(item) ? { dayW: 6 } : {}), keep: (y) => y.added || !y.auto, one: run }) : null;
  // A leg day with no good day of its own (three in five, or the day before a key session): it takes the day of a coming
  // upper-body session, which moves on; else it's made up as upper body.
  let swap = null, upper = null;
  if (isLegs(item) && (!r || r.pen >= 100 || threeLegs(out, r.date) || (out[addDays(r.date, 1)] || []).some(isKey))) {
    const free = (x) => days.filter((z) => z !== x && !(out[z] || []).some(isStr));
    for (const x of ok) {
      const u = (out[x] || []).find((y) => isStr(y) && !isLegs(y) && y.auto && !p.edits[y.id]);
      if (!u || threeLegs(out, x) || (out[addDays(x, 1)] || []).some(isKey) || restAfter(p, x)?.legs) continue;
      const to = free(x).length ? bestDay(p, u, free(x), out, fallback, x) : null;
      if (to && to.pen < 100) { swap = { u, from: x, to: to.date }; r = { date: x, pen: 0, replace: null }; break; }
    }
    if (!swap) {
      const u = free(null).length ? upperOn(item, (y) => bestDay(p, y, free(null), out, fallback, today), out) : null;
      if (u) { r = u.r; upper = /^push$/i.test(u.it.focus) ? 'upper2' : 'upper'; } else if (re?.skip && r && (out[addDays(r.date, 1)] || []).some(isKey)) return keep(`${cap(was)} was missed — no day for legs that isn't right before a key session, so it's let go.`); else if (r && threeLegs(out, r.date)) return keep(`${cap(was)} was missed — legs again before the next leg day would be three in five days, so it's let go.`);
    }
  }
  if ((!r || r.pen >= 100) && near) return foldIn(p, item, d, was, { today, fallback, doneToday, roomOf, raceDate });
  if (!r || r.pen >= 100) return keep(`${cap(was)} was missed — no free day for it before the next one, so it's let go.`);
  const fit = fitTo({ ...item, date: r.date }, p, r.date, fallback);
  if (!fit) return keep(`${cap(was)} was missed — it can't be done where you are this week.`);
  // Next to a hard session in the other sport: a notch easier (named, for Today's why).
  const nb = near ? near(r.date).map((y) => `${wdName(y)}'s ${sessionName(itemsOn(p, y, fallback).find(HARD_INT) || { role: (acts[y] || []).find((e) => e.int)?.kind === 'run' ? 'runQ' : 'Q' })}`)[0] : null;
  const patch = { date: r.date, madeUp: d, ...(upper ? { upper } : {}), ...(nb ? { easier: nb } : {}), ...(fit.kind !== item.kind ? { kind: fit.kind } : {}), ...(fit.focus !== item.focus ? { focus: fit.focus } : {}),
    ...(fit.profile !== item.profile ? { profile: fit.profile } : {}), ...(fit.ref !== item.ref ? { ref: fit.ref } : {}) };
  // Keep what it was, so it can be put back if the session turns up after all (Strava late, watch synced later).
  const before = item.added ? { date: item.date, kind: item.kind, focus: item.focus, profile: item.profile, ref: item.ref } : (p.edits[item.id] || null);
  let q = item.added ? { ...p, added: p.added.map((a) => (a.id === item.id ? { ...a, ...patch, before } : a)) } : { ...p, edits: { ...p.edits, [item.id]: { ...p.edits[item.id], ...patch, before } } };
  let tail = '';
  if (r.replace) {
    q = r.replace.added ? { ...q, added: q.added.map((a) => (a.id === r.replace.id ? { ...a, removed: true, replacedBy: item.id } : a)) } : { ...q, edits: { ...q.edits, [r.replace.id]: { ...q.edits[r.replace.id], removed: true, replacedBy: item.id } } };
    tail = ` (in place of the ${sessionName(r.replace)})`;
  }
  if (swap) {
    q = { ...q, edits: { ...q.edits, [swap.u.id]: { date: swap.to, shiftedBy: item.id, from: swap.from, before: null } } };
    tail = ` — the ${sessionName(swap.u)} goes to ${dayName(swap.to, today)}`;
  }
  if (upper) return { plan: q, note: `${cap(was)} was missed — upper body ${r.date === today ? 'today' : r.date === addDays(today, 1) ? 'tomorrow' : `on ${wdName(r.date)}`} instead, so the leg days keep their distance.` };
  return { plan: q, note: `${cap(was)} was missed — moved to ${r.date === today ? 'today' : r.date === addDays(today, 1) ? 'tomorrow' : wdName(r.date)}${tail}${nb ? `, a notch easier since it sits next to ${nb} — Today takes it down a notch on the day` : ''}.` };
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function undoMakeUp(plan, it, today, had, fallback) {
  const p = clone(plan);
  const back = unshift(p, it.id, today, had);
  if (it.added) p.added = p.added.map((a) => { if (a.id !== it.id) return a; const { before, madeUp, easier, ...rest } = a; return { ...rest, ...(before || {}) }; });
  else if (p.edits[it.id]?.before) p.edits[it.id] = p.edits[it.id].before; else delete p.edits[it.id];
  // Shifted sessions that have had their day stay, so the easy one they pushed out does too.
  if (back) {
    giveBack(p, it.id);
    // Easy cardio back on a day that has passed wasn't on that day's screen: not "missed".
    for (const [k, e] of Object.entries(plan.edits)) if ((e.shiftedBy === it.id || e.replacedBy === it.id) && !/:S:/.test(k)) { const x = p.edits[k]?.date || k.split(':')[0]; if (x < today) p.comp.done[`${k}@${x}`] ||= today; }
  }
  else if (it.date >= today && !itemsOn(p, it.date, fallback).some((y) => !isStr(y))) {
    // The day the make-up leaves keeps some cardio: one of the easy sessions it pushed out.
    const k = Object.keys(p.edits).find((id) => p.edits[id].replacedBy === it.id);
    if (k) { const { removed, replacedBy, ...rest } = p.edits[k]; p.edits[k] = { ...rest, date: it.date }; }
  }
  return p;
}

// A hitch that swaps shift part-way: the swap is on the no-go day nearest the middle (Korey's swap-over Tuesday);
// the new shift starts the day after it. No no-go day inside → the middle day.
export function swapDayFor(plan, start, end) {
  const mid = Math.round((dayNum(start) + dayNum(end)) / 2);
  let best = null;
  for (let d = addDays(start, 2); d <= addDays(end, -2); d = addDays(d, 1)) if (noGoDays(plan).includes(weekday(d)) && (!best || Math.abs(dayNum(d) - mid) < Math.abs(dayNum(best) - mid))) best = d;
  return best ? addDays(best, 1) : addDays(start, Math.round((dayNum(end) - dayNum(start) + 1) / 2));
}
export function addHitch(plan, { start, end, shift, swapAt }) {
  const p = clone(plan);
  const h = { id: 'h' + Date.now().toString(36), start, end, shift, ...(swapAt && swapAt > start && swapAt <= end ? { swapAt } : {}) };
  p.hitches = [...p.hitches.filter((x) => x.end < start || x.start > end), h].sort((a, b) => a.start.localeCompare(b.start));
  return p;
}
export const removeHitch = (plan, id) => ({ ...clone(plan), hitches: plan.hitches.filter((h) => h.id !== id) });
