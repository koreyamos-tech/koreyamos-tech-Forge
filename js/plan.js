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
export const KIND_LABEL = { tonal: 'Tonal', gym: 'Gym', bike: 'Ride', run: 'Run' };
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
  };
}
export const normalize = (p) => {
  const d = defaultPlan();
  if (!p || typeof p !== 'object') return d;
  return { ...d, ...p, modes: { home: { ...d.modes.home, ...p.modes?.home }, hitch: { ...d.modes.hitch, ...p.modes?.hitch } },
    hitches: Array.isArray(p.hitches) ? p.hitches : [], edits: p.edits || {}, added: Array.isArray(p.added) ? p.added : [] };
};

export const hitchOn = (plan, date) => plan.hitches.find((h) => h.start <= date && date <= h.end) || null;
// With offshore dates entered they decide; without any, every day follows the Home/Hitch switch on the Train tab.
export const locationOn = (plan, date, fallback = 'home') => (plan.hitches.length ? (hitchOn(plan, date) ? 'hitch' : 'home') : fallback);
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
const GYM_ROT = ['lower', 'upper', 'full'];
const TONAL_ROT = ['Legs', 'Push', 'Pull'];

// Auto items for one date (before your edits).
export function autoItems(plan, date, fallback) {
  const loc = locationOn(plan, date, fallback);
  const wd = weekday(date), wk = weekNo(date);
  const opts = strengthOptions(plan, loc);
  const hitch = hitchOn(plan, date);
  const out = [];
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
  const order = { gym: 0, tonal: 0, bike: 1, run: 2 };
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
  return p;
}

// ---------------------------------------------------------------- matching what you actually did
// acts: [{ kind:'bike'|'run'|'gym'|'tonal', date, name, ... }]. Each planned item claims one matching activity.
export function matchDay(items, acts) {
  const left = [...acts];
  const strength = (k) => k === 'gym' || k === 'tonal';
  const res = items.map((it) => {
    let i = left.findIndex((a) => a.kind === it.kind);
    if (i < 0 && strength(it.kind)) i = left.findIndex((a) => strength(a.kind));
    if (i < 0 && (it.kind === 'bike' || it.kind === 'run')) i = left.findIndex((a) => a.kind === 'bike' || a.kind === 'run');
    const act = i >= 0 ? left.splice(i, 1)[0] : null;
    return { item: it, act };
  });
  return { planned: res, extra: left };
}

export function addHitch(plan, { start, end, shift }) {
  const p = clone(plan);
  p.hitches = [...p.hitches.filter((h) => h.end < start || h.start > end), { id: 'h' + Date.now().toString(36), start, end, shift }].sort((a, b) => a.start.localeCompare(b.start));
  return p;
}
export const removeHitch = (plan, id) => ({ ...clone(plan), hitches: plan.hitches.filter((h) => h.id !== id) });
