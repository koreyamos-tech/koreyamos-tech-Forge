// Training calendar: a rolling plan generated from a weekly pattern, offshore (hitch) dates and which strength
// options are switched on at home and offshore, plus your own moves, changes, removals and additions.
// Pure functions — no page code — so the same rules run in the app and in tests.

export const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const weekday = (s) => (dayNum(s) + 3) % 7;           // Monday = 0 … Sunday = 6
export const weekNo = (s) => Math.floor((dayNum(s) + 3) / 7);
export const mondayOf = (s) => addDays(s, -weekday(s));

export const STRENGTH = ['tonal', 'gym'];
export const KIND_LABEL = { tonal: 'Tonal', gym: 'Gym', bike: 'Ride', run: 'Run', swim: 'Swim' };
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
  };
}
export const normalize = (p) => {
  const d = defaultPlan();
  if (!p || typeof p !== 'object') return d;
  return { ...d, ...p, modes: { home: { ...d.modes.home, ...p.modes?.home }, hitch: { ...d.modes.hitch, ...p.modes?.hitch } },
    hitches: Array.isArray(p.hitches) ? p.hitches : [], edits: p.edits || {}, added: Array.isArray(p.added) ? p.added : [], tri: p.tri !== false };
};

export const hitchOn = (plan, date) => plan.hitches.find((h) => h.start <= date && date <= h.end) || null;
// With offshore dates entered they decide; without any, every day follows the Home/Hitch switch on the Train tab.
// The Home / Offshore switch on the Train tab overrides the hitch dates for that day (plan.locOverride[date]).
export const locationOn = (plan, date, fallback = 'home') => plan.locOverride?.[date] || (plan.hitches.length ? (hitchOn(plan, date) ? 'hitch' : 'home') : fallback);
export const strengthOptions = (plan, loc) => STRENGTH.filter((k) => plan.modes?.[loc]?.[k]);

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
// easy, long) + one easy ride; a long bike event = two quality rides, steady rides, a long ride, one easy run.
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
const WEEKS = { tri: TRI, du: DU, run: RUNW, bike: BIKEW };
const WEEK_OF = { sprint: 'tri', olympic: 'tri', 703: 'tri', ironman: 'tri', duathlon: 'du', '5k': 'run', '10k': 'run', half: 'run', marathon: 'run', bike: 'bike' };
export const weekKind = (plan) => WEEK_OF[plan?.raceType] || 'tri';
// Fast run races get VO2 intervals on Tuesday; longer ones threshold (rx: ids from runs.js).
const RUN_INT = { '5k': 'rx:vo2:0:45', '10k': 'rx:vo2:0:50', half: 'rx:threshold:0:50', marathon: 'rx:threshold:0:55' };
// Key cardio sessions: strength on the same day is trimmed toward 30 min late in a build (tri.strengthMinutes).
export const KEY_ROLES = ['Q', 'L', 'runQ', 'runI', 'runL', 'brickB'];
const TRI_REF = { swim: 'tri:swim-tech:auto', swimQ: 'tri:swim-aer:auto', swimL: 'tri:swim-long:auto', runE: 'tri:run-easy:40', runQ: 'tri:run-race:auto', runL: 'tri:run-long:auto',
  L: 'tri:bike-long:auto', brickB: 'tri:brick-bike:60', brickR: 'tri:brick-run:20' };
// Strength focus per slot: gym split / Tonal focus.
// Offshore the two leg days are different sessions (Tue heavy = lowerA, Thu jumps + single-leg = lowerB) and Fri is push.
const TRI_FOCUS = { lower: ['lowerA', 'Legs'], lower2: ['lowerB', 'Legs'], upper: ['pull', 'Pull'], upper2: ['push', 'Push'] };
const GYM_ROT = ['lower', 'upper', 'full'];
const TONAL_ROT = ['Legs', 'Push', 'Pull'];

// Auto items for one date (before your edits).
export function autoItems(plan, date, fallback) {
  const loc = locationOn(plan, date, fallback);
  const wd = weekday(date), wk = weekNo(date);
  const opts = strengthOptions(plan, loc);
  const hitch = hitchOn(plan, date);
  const out = [];
  if (plan.tri !== false) {
    const W = WEEKS[weekKind(plan)][loc][wd];
    const key = W.some((x) => KEY_ROLES.includes(x));
    for (const slot of W) {
      const id = `${date}:${slot}`;
      if (slot.startsWith('S:')) {
        if (!opts.length) continue;
        const [gymF, tonalF] = TRI_FOCUS[slot.slice(2)];
        // Home = Tonal, offshore = the gym (no alternating on the 70.3 week).
        const kind = loc === 'hitch' ? (opts.includes('gym') ? 'gym' : opts[0]) : (opts.includes('tonal') ? 'tonal' : opts[0]);
        out.push(kind === 'gym'
          ? { id, date, kind, focus: gymF, fixedFocus: true, profile: hitch?.shift === 'nights' ? 'nights' : 'days', keyDay: key, auto: true }
          : { id, date, kind, focus: tonalF, fixedFocus: true, keyDay: key, auto: true });
      } else if (slot === 'Q' || slot === 'E') {
        const list = RIDES[loc][slot];
        out.push({ id, date, kind: 'bike', ref: slot === 'Q' ? list[wk % list.length] : list[0], quality: slot === 'Q', role: slot, auto: true });
      } else {
        const kind = slot.startsWith('swim') ? 'swim' : slot === 'L' || slot === 'brickB' ? 'bike' : 'run';
        const ref = slot === 'runI' ? RUN_INT[plan.raceType] || 'rx:threshold:0:50' : TRI_REF[slot];
        out.push({ id, date, kind, ref, role: slot, tri: true, auto: true });
      }
    }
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
        ? { id, date, kind, focus: GYM_ROT[n % 3], profile: hitch?.shift === 'nights' ? 'nights' : 'days', auto: true }
        : { id, date, kind, focus: TONAL_ROT[n % 3], auto: true });
    } else {
      const list = RIDES[loc][slot];
      const ref = slot === 'Q' ? list[(wk * 2 + qIdx++) % list.length] : list[0];
      out.push({ id, date, kind: 'bike', ref, quality: slot === 'Q', role: slot, auto: true });
    }
  }
  return out;
}

// Every item whose (possibly moved) date falls in [from, to].
export function itemsIn(plan, from, to, fallback) {
  const out = [];
  // Look a month either side so moved items land where they were moved to.
  for (let d = addDays(from, -31); d <= addDays(to, 31); d = addDays(d, 1)) {
    for (const it of autoItems(plan, d, fallback)) {
      const e = plan.edits[it.id];
      if (e?.removed) continue;
      const x = e ? { ...it, ...e, auto: !(e.kind || e.ref || e.focus), moved: !!e.date && e.date !== it.date, origin: it.date } : it;
      if (x.date >= from && x.date <= to) out.push(x);
    }
  }
  for (const a of plan.added) if (a.date >= from && a.date <= to) out.push({ ...a, added: true });
  // Endurance first, lifting after (or later in the day) so the key ride/run is done fresh.
  const order = { bike: 0, run: 1, swim: 2, gym: 3, tonal: 3 };
  return out.sort((a, b) => a.date.localeCompare(b.date) || (order[a.kind] ?? 3) - (order[b.kind] ?? 3));
}
export const itemsOn = (plan, date, fallback) => itemsIn(plan, date, date, fallback);

// ---------------------------------------------------------------- editing (each returns a new plan)
const clone = (p) => structuredClone(p);
export function moveItem(plan, item, date) {
  const p = clone(plan);
  if (item.added) p.added = p.added.map((a) => (a.id === item.id ? { ...a, date } : a));
  else p.edits[item.id] = { ...p.edits[item.id], date: date === item.origin || date === item.id.split(':')[0] ? undefined : date };
  if (p.edits[item.id] && !Object.values(p.edits[item.id]).some((v) => v !== undefined)) delete p.edits[item.id];
  return p;
}
export function changeItem(plan, item, patch) {
  const p = clone(plan);
  if (item.added) p.added = p.added.map((a) => (a.id === item.id ? { ...a, ...patch } : a));
  else p.edits[item.id] = { ...p.edits[item.id], ...patch };
  return p;
}
export function removeItem(plan, item) {
  const p = clone(plan);
  if (item.added) p.added = p.added.filter((a) => a.id !== item.id);
  else p.edits[item.id] = { ...p.edits[item.id], removed: true };
  return p;
}
export function addItem(plan, item) {
  const p = clone(plan);
  p.added.push({ id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...item });
  return p;
}
// Undo every move/change/removal from a date on (keeps what you added).
export function resetFrom(plan, date) {
  const p = clone(plan);
  for (const id of Object.keys(p.edits)) if (id.split(':')[0] >= date) delete p.edits[id];
  return p;
}
// Drop edits and added items more than ~10 weeks old so the stored plan stays small.
export function prune(plan, today = iso()) {
  const p = clone(plan), cut = addDays(today, -70);
  for (const id of Object.keys(p.edits)) if (id.split(':')[0] < cut) delete p.edits[id];
  p.added = p.added.filter((a) => a.date >= cut);
  p.hitches = p.hitches.filter((h) => h.end >= addDays(today, -180));
  if (p.locOverride) for (const d of Object.keys(p.locOverride)) if (d < addDays(today, -7)) delete p.locOverride[d];
  return p;
}

// ---------------------------------------------------------------- matching what you actually did
// acts: [{ kind:'bike'|'run'|'gym'|'tonal', date, name, ... }]. Each planned item claims one matching activity.
export function matchDay(items, acts) {
  const left = [...acts];
  const strength = (k) => k === 'gym' || k === 'tonal';
  const cardio = (k) => k === 'bike' || k === 'run';
  const res = items.map((it) => ({ item: it, act: null }));
  // Same kind first for every item, then stand-ins (Tonal for gym, a ride for a run): on a long-ride + brick-run day
  // where only the run was done, the run claims the run, and the ride shows as missed.
  const take = (ok) => { for (const r of res) { if (r.act) continue; const i = left.findIndex((a) => ok(r.item, a)); if (i >= 0) r.act = left.splice(i, 1)[0]; } };
  take((it, a) => a.kind === it.kind);
  take((it, a) => (strength(it.kind) && strength(a.kind)) || (cardio(it.kind) && cardio(a.kind)));
  return { planned: res, extra: left };
}

export function addHitch(plan, { start, end, shift }) {
  const p = clone(plan);
  p.hitches = [...p.hitches.filter((h) => h.end < start || h.start > end), { id: 'h' + Date.now().toString(36), start, end, shift }].sort((a, b) => a.start.localeCompare(b.start));
  return p;
}
export const removeHitch = (plan, id) => ({ ...clone(plan), hitches: plan.hitches.filter((h) => h.id !== id) });
