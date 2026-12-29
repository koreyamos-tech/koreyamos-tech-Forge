// Hard-session guard (Korey, Dec 2026: "consider workout recommendations if too many vo2 or endurance in a row could be
// harmful … considering race target and time left until races. Pushing is ok but explain it").
// Pure: classify a finished workout (hard intensity / hard volume / heavy legs), decide whether today's planned hard
// session should go ahead, and say why — in plain words, every time it eases off or pushes. `node tests/guard.test.mjs`.
// Research basis: reports "Workout intensity sequencing by race phase" — rules C1–C3 (classify), S1–S4 (spacing), S5
// (heavy legs), S6 (long-run spike, Frandsen 2025), R6 (night-hitch start), push logic (Push setting).

import { intensityOf } from './history.js';

const H = 3600e3, DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayNum = (iso) => Math.round(Date.parse(iso + 'T12:00:00Z') / DAY);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return dayOf(d.getTime()); };
const endOf = (a) => (a.startedAt || 0) + (a.summary?.secs || 0) * 1000;

// ---------------------------------------------------------------- Push setting (Race tab)
export const PUSH_MODES = [
  ['conservative', 'Conservative', 'Green days get the productive version, never a third hard session in 7 days, 72 h between hard runs, first 3 nights of a hitch capped at productive, long runs strictly within 10% of your last month’s longest.'],
  ['standard', 'Standard', 'Green → stretch. A third hard session in 7 days only on the bike on a green day. Runs move on up to 2 steps (+1% power each) as you handle them. First 2 nights capped at productive.'],
  ['aggressive', 'Aggressive', 'On green days 12 to 3 weeks out, longer race-power blocks in the long ride and long run, and one more rep in quality runs. Runs move on up to 4 steps (+1% power each) as you handle them. A third hard session for rides on green or amber (runs on green, 72 h after the last hard run). Only the first night capped. “Too easy” moves things a notch sooner. The long-run cap only warns.'],
];
export const pushMode = (p) => (PUSH_MODES.some(([k]) => k === p) ? p : 'standard');
const MODE_NAME = Object.fromEntries(PUSH_MODES.map(([k, n]) => [k, n]));
const inTaper = (phase) => phase === 'taper' || phase === 'race';
// Nights eased at the start of a night hitch, by setting.
export const NIGHT_DAYS = { conservative: 3, standard: 2, aggressive: 1 };

// ---------------------------------------------------------------- classify (C1–C3)
const LEG_SPLITS = new Set(['lower', 'lowerA', 'lowerB', 'legs', 'Legs']);
const LEG_MUSCLES = ['Quads', 'Glutes', 'Hamstrings', 'Calves'];
const ZONE = { recovery: 'Recovery', endurance: 'Endurance', tempo: 'Tempo', 'sweet spot': 'Sweet Spot', sweetspot: 'Sweet Spot', threshold: 'Threshold',
  test: 'VO2', vo2: 'VO2', vo2max: 'VO2', 'vo2 max': 'VO2', anaerobic: 'VO2', hiit: 'VO2' };
const catOf = (c) => (c ? ZONE[String(c).toLowerCase()] || null : null);
const RACE_NAME = /\b(race|5k|10k|half marathon|marathon|triathlon|duathlon|ironman|parkrun)\b/i;
// Not a race even with "5k" / "10k" / "marathon" in it: Forge's own workout names ("10K run power 4×6") and everyday
// titles ("Morning 5k", "10K recovery jog").
const NOT_RACE = /race[ -]?(power|pace|week|effort|sim|opener)|run power|opener|long run|long ride|tempo|interval|threshold|vo2|sweet spot|easy|recovery|jog|steady|brick|strides|workout|treadmill|morning|lunch|afternoon|evening|night/i;
// Race-pace minimums (C1): a block of race-pace work this long is as costly as a threshold session.
const RACE_MIN = { bike: 40, run: 20 };
// From how much of CP a run with no known workout counts as hard. A 70.3's race pace starts at 82%; for a run race that is
// a steady run (Forge's own "Moderate" zone, 80–90%), so only a run averaging near threshold counts (Korey's 50 min at
// 83% counted as hard and turned his race-pace day into an easy run).
const RUN_HARD = { '5k': 0.88, '10k': 0.88, half: 0.88, marathon: 0.86, fit: 0.86, fitdu: 0.86, fitrun: 0.86, fittri: 0.86, fitbike: 0.86 };

// What a finished activity was, for the guard. a = an allActivities entry (Forge ride/run, watch run, Strava, gym, swim)
// or a Tonal workout ({ source: 'tonal', targetArea }); a.w / a.steps = the workout's steps when known, a.wk / a.planCat /
// a.cat / summary.cyc.zone = the zone it was built for. ref = { ftp, cp, rest, max, raceDate }.
// → { int, vol, legs, sport, what } — int = hard intensity, vol = hard volume (long), legs = heavy lower-body strength.
export function classify(a, ref = {}) {
  const s = a.summary || {};
  const sport = a.source === 'gym' || a.source === 'tonal' || a.sport === 'strength' ? 'strength' : a.sport === 'run' ? 'run' : a.sport === 'swim' ? 'swim' : a.sport === 'row' ? 'row' : 'bike';
  const out = { int: false, vol: false, legs: false, sport, what: '' };
  if (sport === 'strength') {
    if (a.source === 'tonal') out.legs = /leg|lower/i.test(`${a.targetArea || ''} ${a.name || ''}`);
    else if (a.split && a.split !== 'watch') out.legs = LEG_SPLITS.has(a.split) && !a.light;   // a light (easy / deload) leg day isn't heavy
    else {
      const ms = a.muscleSets || {}, all = Object.values(ms).reduce((t, v) => t + v, 0), legs = LEG_MUSCLES.reduce((t, m) => t + (ms[m] || 0), 0);
      out.legs = all > 0 && legs / all >= 0.5;
    }
    out.what = out.legs ? 'heavy legs' : 'strength';
    return out;
  }
  if (sport === 'swim') { out.what = 'a swim'; return out; }
  if (sport === 'row') { out.what = 'a row'; const hr = s.avgHr && ref.max ? s.avgHr / ref.max : 0; out.int = /^eff:row:hard/.test(a.ref || '') || hr >= 0.85; return out; }
  const mins = (s.secs || 0) / 60;
  // The run off the bike in a brick (30 min or less) is part of the brick, never a hard session of its own.
  if (sport === 'run' && mins <= 30 && (a.brick === true || a.w?.brick === 'run' || a.wk?.brick === 'run' || /brick/i.test(`${a.name || ''} ${a.w?.name || ''}`))) return out;
  out.vol = mins >= (sport === 'run' ? 90 : 150);
  const race = a.race === true || (ref.raceDate && a.startedAt && dayOf(a.startedAt) === ref.raceDate && mins >= 15)
    || (a.source === 'strava' && RACE_NAME.test(a.name || '') && !NOT_RACE.test(a.name || ''));
  if (race) return { ...out, int: true, what: 'a race' };
  const cat = catOf(a.wk?.cat || a.planCat || a.cat || s.cyc?.zone);
  const longWhat = out.vol ? (sport === 'run' ? 'a long run' : 'a long ride') : '';
  // Built as an endurance session: race-power blocks inside a long ride / run are part of its volume, not a second
  // hard session (the long day already counts as a hard day).
  if (cat === 'Endurance' || cat === 'Recovery') return { ...out, what: longWhat };
  const steps = Array.isArray(a.w?.steps) ? a.w.steps : Array.isArray(a.steps) ? a.steps : null;
  const raceMin = RACE_MIN[sport];
  if (cat && steps) {
    let vo2 = 0, thr = 0, rp = 0;
    for (const st of steps) {
      if (!st || !(st.d > 0) || /warm|cool/i.test(st.label || '')) continue;
      const p = st.p2 != null ? (st.p + st.p2) / 2 : st.p, m = st.d / 60;
      if (p >= (sport === 'run' ? 1.0 : 1.06)) vo2 += m;
      else if (p >= 0.88) thr += m;
      else if (/race|run power/i.test(st.label || '') || (p >= (sport === 'run' ? 0.81 : 0.74))) rp += m;
    }
    if (vo2 >= 3) return { ...out, int: true, what: 'VO2 intervals' };
    if (thr >= 20) return { ...out, int: true, what: 'threshold work' };
    if (rp >= raceMin) return { ...out, int: true, what: 'race-pace work' };
    return { ...out, what: longWhat };
  }
  // Zone known, steps not: VO2 always counts; threshold / sweet spot and tempo by their likely time at it
  // (warm-up, recoveries and cool-down take about 30% of a session).
  const work = Math.max(0, mins - 15) * 0.7;
  if (cat === 'VO2') return { ...out, int: true, what: 'VO2 intervals' };
  if (cat === 'Threshold' || cat === 'Sweet Spot') return work >= 20 ? { ...out, int: true, what: 'threshold work' } : { ...out, what: longWhat };
  if (cat === 'Tempo') return work >= raceMin ? { ...out, int: true, what: 'race-pace work' } : { ...out, what: longWhat };
  // Nothing known about the workout: its power against FTP / CP, else heart rate — only a very hard average counts
  // (heart rate drifts up on long easy runs, and wrist readings lag, so it would make steady runs look like threshold).
  const I = intensityOf({ ...a, planCat: null }, ref);
  if (I) {
    const x = I.x, w = mins * 0.8;
    if (x >= 0.97 && mins >= 10) return { ...out, int: true, what: 'a hard effort' };
    const line = sport === 'run' ? RUN_HARD[ref.raceType] || 0.82 : 0.76;
    if (I.from === 'power' && x >= Math.max(0.86, sport === 'run' ? line : 0) && w >= 20) return { ...out, int: true, what: 'threshold work' };
    // Race pace from power alone: a run counts only above its line (steady runs sit below it).
    if (I.from === 'power' && (sport === 'run' ? x > line : x >= line) && w >= raceMin) return { ...out, int: true, what: 'race-pace work' };
  }
  return { ...out, what: longWhat };
}

// A session's classification, cached on the object it came from.
const memo = new WeakMap();
function cls(a, ref) {
  let c = memo.get(a);
  if (!c) { c = classify(a, ref); memo.set(a, c); }
  return c;
}
// A ride followed within 30 min by a run is one brick: long (hard volume) when the two together reach 150 min.
function withBricks(list, ref) {
  const out = list.map((a) => ({ a, c: { ...cls(a, ref) } }));
  // A short run straight off the bike is the brick's run, not a hard run of its own.
  for (const y of out) {
    if (y.c.sport !== 'run' || !y.c.int || y.c.what === 'a race' || (y.a.summary?.secs || 0) > 30 * 60) continue;
    if (out.some((x) => x.c.sport === 'bike' && y.a.startedAt >= endOf(x.a) - 5 * 60e3 && y.a.startedAt - endOf(x.a) <= 30 * 60e3)) { y.c.int = false; y.c.what = ''; }
  }
  for (const x of out) {
    if (x.c.sport !== 'bike' || x.c.vol) continue;
    const run = out.find((y) => y.c.sport === 'run' && y.a.startedAt >= endOf(x.a) - 5 * 60e3 && y.a.startedAt - endOf(x.a) <= 30 * 60e3);
    if (run && (x.a.summary?.secs || 0) + (run.a.summary?.secs || 0) >= 150 * 60) { x.c.vol = true; x.c.what = x.c.what || 'a long brick'; }
  }
  return out;
}

// ---------------------------------------------------------------- words
const SPORT_TXT = { bike: 'on the bike', run: 'on a run', swim: 'in the pool', strength: 'in the gym' };
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function whenTxt(now, t) {
  const dd = dayNum(dayOf(now)) - dayNum(dayOf(t));
  if (dd <= 0) return 'earlier today';
  if (dd === 1) return 'yesterday';
  if (dd < 7) return `on ${WD[new Date(t).getDay()]}`;
  return `${dd} days ago`;
}
const nameOf = (x) => (x.c.what === 'a race' || /^a (long|hard)/.test(x.c.what) ? `${x.c.what}${/^a long/.test(x.c.what) ? '' : ` ${SPORT_TXT[x.c.sport]}`}` : `${x.c.what || 'a hard session'} ${SPORT_TXT[x.c.sport]}`);
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// Stöggl & Sperlich compared whole plans, so the wording claims no more than this.
const ABSORB = 'Hard sessions take about 48 h to absorb';
const agoTxt = (h) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.floor(h / 24)} days ago`);
const weeksTxt = (w) => (w >= 2 ? `${Math.round(w)} weeks` : `${Math.max(1, Math.round(w * 7))} days`);

// ---------------------------------------------------------------- night-hitch start (R6)
// Which day of a body-clock change `date` is: the first nights of an offshore hitch (a hitch that starts on nights, or
// the nights after a days → nights swap), or the first day shift after a nights → days swap. hitchOn(date) → the
// hitch (or null when not offshore that day); shiftOn(date) → 'nights' | 'days' (use plan.js shiftOn, never hitch.shift).
// → { kind: 'nights', day } | { kind: 'swap' } | null. A hitch on day shift from the start has no change: null.
export function hitchDay(date, { hitchOn, shiftOn }) {
  const h = hitchOn(date);
  if (!h) return null;
  const s = shiftOn(date);
  if (s === 'nights') {
    let n = 1;
    for (let d = addDays(date, -1); n < 30; d = addDays(d, -1)) {
      const hd = hitchOn(d);
      if (!hd || (hd.id ?? hd) !== (h.id ?? h) || shiftOn(d) !== 'nights') break;
      n++;
    }
    return { kind: 'nights', day: n };
  }
  if (s === 'days') {
    const prev = addDays(date, -1), hp = hitchOn(prev);
    if (hp && (hp.id ?? hp) === (h.id ?? h) && shiftOn(prev) === 'nights') return { kind: 'swap' };
  }
  return null;
}

// ---------------------------------------------------------------- check (S1–S4, S5, R6)
// Should today's planned hard session go ahead? kind = 'int' (quality: VO2 / threshold / race pace) or 'vol' (long),
// sport = 'bike' | 'run', acts = finished activities (today's own planned item and anything not yet done left out),
// status = readiness 'green' | 'amber' | 'red', phase = race phase ('base' … 'taper' | 'race'), push = Push setting,
// hitch = hitchDay(today) or null, runWeek = a run-race week (its one harder ride supports the runs, js/support.js).
// → { act: 'ok' | 'cap' | 'ease' | 'easy', rule, why }: cap = no harder than productive (the reason may overlap with
// readiness, so it never takes a second tier off), ease = one tier down from what readiness chose (a load reason of its
// own), easy = the easy version. `why` names what happened and the reason from the research; '' when nothing fired.
export function check({ kind = 'int', sport = 'bike', now = Date.now(), acts = [], status = null, weeksToGo = null, phase = null, push = 'standard', hitch = null, runWeek = false, ref = {} } = {}) {
  const mode0 = pushMode(push);
  let mode = mode0;
  if (inTaper(phase) && mode === 'aggressive') mode = 'standard';   // the taper is a floor: no extra load
  const today = dayOf(now), tn = dayNum(today);
  const past = withBricks(acts.filter((a) => a && a.startedAt && endOf(a) <= now), ref);
  const hours = (x) => (now - endOf(x.a)) / H;
  // Calendar days back, by when the session ended (a night-shift session that ran past midnight belongs to the next day).
  const dd = (x) => tn - dayNum(dayOf(endOf(x.a)));
  const ints = past.filter((x) => x.c.int).sort((a, b) => b.a.startedAt - a.a.startedAt);
  const isRun = sport === 'run';
  const fired = [];
  const fire = (act, rule, why) => fired.push({ act, rule, why });

  // S4: never three hard days in a row — after two (hard intensity or long), today is easy. A floor.
  const hardOn = (n) => past.some((x) => dd(x) === n && (x.c.int || x.c.vol));
  if (hardOn(1) && hardOn(2)) {
    const names = [2, 1].map((n) => past.filter((x) => dd(x) === n && (x.c.int || x.c.vol)).map(nameOf)[0]);
    fire('easy', 'S4', `You trained hard the last two days (${names[0]}, then ${names[1]}). Never three hard days in a row: athletes who pushed through that kind of fatigue gained nothing extra from the hard block and picked up most of the illnesses.`);
  }
  if (kind === 'int') {
    // S2: hard-intensity sessions need about 48 h between them. Same day or under 18 h is a floor (any sport: a run
    // becomes easy; a ride comes down a notch after a hard ride, and no further than productive after a hard run).
    const recent = ints[0];
    if (recent && (hours(recent) < 18 || dd(recent) === 0)) {
      const same = recent.c.sport === sport;
      const when = dd(recent) === 0 ? 'earlier today' : `${whenTxt(now, endOf(recent.a))}, ${Math.max(1, Math.round(hours(recent)))} h ago`;
      const why = `You did ${nameOf(recent)} ${when}. ${ABSORB}${isRun ? ', and running is harder on the legs than riding' : ''}.`;
      fire(isRun ? 'easy' : same ? 'ease' : 'cap', 'S2', why);
    } else {
      const same = ints.find((x) => x.c.sport === sport && hours(x) < 48 && dd(x) <= 1);
      if (same) fire('ease', 'S2', `You did ${nameOf(same)} ${whenTxt(now, endOf(same.a))}. ${ABSORB} — back to back, the second one usually adds fatigue faster than fitness.`);
      else if (!isRun) {
        // S3: a ride may follow a hard session in another sport after 18 h — in full on a green day, else no harder
        // than productive (readiness already took its share).
        const other = ints.find((x) => x.c.sport !== sport && hours(x) < 48 && dd(x) <= 1);
        if (other && status === 'green') fire('ok', 'S3', `Your last hard session (${nameOf(other)}, ${whenTxt(now, endOf(other.a))}) was a day ago and readiness is green, so the ride goes ahead in full — cycling recovers faster than running.`);
        else if (other) fire('cap', 'S3', `You did ${nameOf(other)} ${whenTxt(now, endOf(other.a))} and readiness isn’t green, so the ride is no harder than productive — a hard ride can follow a hard session in another sport in full only on a green day.`);
      }
    }
    // Hard runs: 72 h apart on an amber day (Conservative: always).
    if (isRun) {
      const lastRun = ints.find((x) => x.c.sport === 'run' && hours(x) < 72 && dd(x) <= 2);
      if (lastRun && (status === 'amber' || mode === 'conservative')) {
        fire('ease', 'R72', `Your last hard run (${nameOf(lastRun)}, ${whenTxt(now, endOf(lastRun.a))}) was under 72 h ago${mode === 'conservative' && status !== 'amber' ? '' : ' and readiness is amber'}. Hard runs need more room than rides — a day later some runners still show leg fatigue.${mode === 'conservative' && status !== 'amber' ? ' Conservative: hard runs always get 72 h.' : ''}`);
      }
    }
    // S1: two hard-intensity sessions a rolling week by default; a third only when it can pay.
    // (A run-race week moved a day by a hitch isn't an extra one: Fri, Tue, Thu is its own spacing, so the same weekday last
    // week and the day after it don't count against a key run.)
    let week = ints.filter((x) => dd(x) <= (runWeek && isRun && mode !== 'conservative' ? 5 : 6));
    // A run-race week plans two key runs and one harder ride: that ride never takes a notch off a key run (S2 – S4 still
    // keep the days around it apart). A second hard ride counts as usual.
    if (runWeek && isRun && mode !== 'conservative') { const r = week.find((x) => x.c.sport === 'bike'); week = week.filter((x) => x !== r); }
    if (week.length >= 2) {
      const list = week.slice(0, 3).reverse().map((x) => `${WD[new Date(x.a.startedAt).getDay()].slice(0, 3)} ${x.c.sport === 'run' ? 'run' : x.c.sport === 'bike' ? 'ride' : x.c.sport}`).join(', ');
      const n = week.length;
      const base = `You’ve done ${n} hard sessions in the last 7 days (${list}). ${ABSORB}; a ${n === 2 ? 'third' : 'fourth'} this week is more likely to dull your next key session than add fitness.`;
      const runOk72 = !ints.some((x) => x.c.sport === 'run' && hours(x) < 72);
      // Never a fourth (any setting), and on Conservative never a third: the easy version, not one notch off.
      if (n >= 3 || mode === 'conservative') fire('easy', 'S1', base + (mode === 'conservative' && n === 2 ? ' Conservative: never a third hard session in 7 days.' : ''));
      else if (mode === 'aggressive' && ((!isRun && (status === 'green' || status === 'amber')) || (isRun && status === 'green' && runOk72))) {
        fire('ok', 'S1', `Aggressive: a third hard session this week, since readiness is ${status}${isRun ? ' and your last hard run was over 72 h ago' : ''}. Tiredness that clears in 2–3 days is the kind that pays off — if this one falls apart, the next drops a notch.`);
      } else if (!isRun && status === 'green') {
        fire('ok', 'S1', `This is your third hard session in 7 days. That’s allowed because it’s on the bike and readiness is green — no impact, and cycling recovers fast. Tiredness that clears in 2–3 days is the kind that pays off.`);
      } else fire('ease', 'S1', base);
    }
    // S5: heavy legs in the 24 h before a key run cost the session.
    if (isRun) {
      const legs = past.find((x) => x.c.legs && hours(x) < 24 && dayOf(x.a.startedAt) !== today);
      if (legs) fire('ease', 'S5', `You lifted heavy legs ${whenTxt(now, legs.a.startedAt)}, under 24 h ago — running is slower and costs more for a day after heavy lifting. Next time do the run first and lift after, or keep heavy legs 24 h+ before a key run.`);
    }
  }
  const sev = { ok: 0, cap: 1, ease: 2, easy: 3 };
  let res = fired.reduce((b, f) => (!b || sev[f.act] > sev[b.act] ? f : b), null);
  // R6: the first nights of a night hitch (and the first day after a nights → days swap): no harder than productive —
  // mild, never "easy", never on top of another ease.
  if (kind === 'int' && hitch && (!res || res.act === 'ok')) {
    const lim = NIGHT_DAYS[mode0];
    if (hitch.kind === 'swap') res = { act: 'cap', rule: 'R6', why: 'First day on days after the swap from nights — your body clock is turning round again. Full targets again tomorrow.' };
    else if (hitch.kind === 'nights' && hitch.day <= lim) {
      const tag = mode0 === 'standard' ? '' : ` ${MODE_NAME[mode0]}: ${lim === 1 ? 'only the first night is' : `the first ${lim} nights are`} eased.`;
      res = { act: 'cap', rule: 'R6', why: `${hitch.day === 1 ? 'First night' : `Night ${hitch.day}`} on shift — your body clock is still adjusting (offshore workers take 1–2 weeks to fully adapt to nights). Full targets again from ${lim === 1 ? 'tomorrow' : `day ${lim + 1}`}.${tag}` };
    }
  }
  if (!res) return { act: 'ok', rule: null, why: '' };
  return { act: res.act, rule: res.rule, why: res.why };
}

// ---------------------------------------------------------------- push (why Forge is pushing today)
const PHASE_PUSH = {
  base: 'base, where the engine for the build gets laid down',
  build: 'the build window, where extra work pays off',
  specific: 'the race-specific window, where race-pace work pays off most',
};
// The explanation for a stretch day. '' unless readiness is green, the last hard session was ≥ 48 h ago, the race isn't
// in its taper and the setting isn't Conservative.
export function pushWhy({ status, now = Date.now(), acts = [], weeksToGo = null, phase = null, push = 'standard', ref = {} } = {}) {
  if (status !== 'green' || inTaper(phase) || pushMode(push) === 'conservative') return '';
  const ints = withBricks(acts.filter((a) => a && a.startedAt && endOf(a) <= now), ref).filter((x) => x.c.int).sort((a, b) => b.a.startedAt - a.a.startedAt);
  const last = ints[0];
  const h = last ? (now - endOf(last.a)) / H : null;
  if (h != null && h < 48) return '';
  const ago = last ? dayNum(dayOf(now)) - dayNum(dayOf(last.a.startedAt)) : null;
  const lastTxt = last && ago < 7 ? `your last hard session (${nameOf(last)}) was ${ago >= 2 ? `${ago} days ago` : agoTxt(h)}` : 'no hard session in the last week';
  const race = weeksToGo != null && PHASE_PUSH[phase] ? `, and with ${weeksTxt(weeksToGo)} to go you’re in ${PHASE_PUSH[phase]}` : '';
  return `Pushing today: readiness is green, ${lastTxt}${race}. If it falls apart, the next one drops a notch — that’s expected, not a failure.`;
}

// ---------------------------------------------------------------- long-run cap (S6, Frandsen 2025)
// A long run is capped at 110% of the recent longest run (watch, Strava and phone runs), rounded up to the next 5 min.
// Recent longest = the longest of the last 30 days, or 80% of the longest in days 31–60 if that's more (a week or two
// off long runs shouldn't reset the build to 45 min — the 80% memory is a judgement call, not from the study).
// Conservative: the strict rule (last 30 days only, rounded down). Aggressive: warn only — the planned length stands.
// Floor 45 min; null with no runs in 60 days. → { min, longest, warn, why }
export function longRunCap(acts = [], now = Date.now(), { push = 'standard' } = {}) {
  const mode = pushMode(push);
  const mins = (from, to) => {
    const r = acts.filter((a) => a && a.sport === 'run' && a.startedAt >= now - from * DAY && a.startedAt < now - to * DAY && a.summary?.secs > 0);
    return r.length ? Math.round(Math.max(...r.map((a) => a.summary.secs)) / 60) : 0;
  };
  const recent = mins(30, 0), older = mode === 'conservative' ? 0 : mins(60, 30);
  const base = Math.max(recent, Math.round(older * 0.8));
  if (!base) return null;
  const raw = base * 1.1;
  const min = Math.max(45, mode === 'conservative' ? Math.floor(raw / 5) * 5 : Math.ceil(raw / 5) * 5);
  const from = recent >= Math.round(older * 0.8) ? `Your longest run in the last month was ${recent} min.` : `Your longest run in the last month was ${recent ? `${recent} min` : 'none'}, but you ran ${older} min in the month before, so Forge counts ${base} min.`;
  const warn = mode === 'aggressive';
  const tail = warn
    ? `Today’s is longer than the usual cap of about ${min} min. Aggressive keeps the planned length — just know runs more than about 10% past your recent longest carry noticeably higher injury risk, so keep the pace easy.`
    : `Today’s long run is capped at about ${min} min — runs more than about 10% longer than your recent longest carry noticeably higher injury risk.${mode === 'conservative' ? ' Conservative: the strict 10%.' : ''}`;
  return { min, longest: base, warn, why: `${from} ${tail}` };
}
