// Strength workouts built by Forge for the Tonal, with the rests in them (Korey, Dec 29 2026: "I want you to build the workouts
// with rest"). The gym engine makes the workout (heavy legs, the block's main lifts, his minutes, a rest after every set);
// this maps its lifts onto Tonal's own moves and writes what the relay sends (POST /tonal/workout). Tonal sets the weights.
// Tonal's list of moves (GET /tonal/moves) is his account's own: { id, name, family, groups, reps, alt, on, off, generic }.
import { EXERCISES, byId } from './exercises.js';

// Forge lift → the Tonal move that is it: patterns in order of preference, `not` = other moves that also match, `name` = what
// to look for by hand while Tonal's list isn't here. Lifts that aren't in here never come up on the Tonal.
const M = (name, want, not = null) => ({ name, want, not });
const ODD = /\b(iso(metric)?|hold|pulse|jump|hop|slam|explosive|aero|burpee|stretch|mobility|eccentric only)\b/i;
// Two moves in one ("RDL to High Pull", "Lat Pulldown w/ Crunch") are never one of Forge's lifts.
const TWO = /\bw\/|\bwith\b|\bto\b|\binto\b|\band\b|[+&]/i;
export const WANT = {
  'bb-front-squat': M('Barbell Front Squat', [/barbell front squat/, /front squat/], /split|heel|press/),
  'db-goblet-squat': M('Goblet Squat', [/^goblet squat$/, /goblet squat/], /split|curtsy|press|heel|sumo|lateral|curl/),
  'db-heel-squat': M('Heels Elevated Goblet Squat', [/heels? (elevated|raised).*squat/], /split/),
  'bb-back-squat': M('Barbell Back Squat', [/barbell back squat/, /back squat/], /split/),
  'db-front-squat': M('Racked Squat', [/^racked squat$/, /(racked|neutral).*squat/], /split|press|curl|lunge/),
  'bb-deadlift': M('Barbell Deadlift', [/^barbell deadlift$/, /barbell deadlift/, /neutral.*deadlift/, /deadlift/], /\brdl\b|romanian|sumo|single|suitcase|stiff|staggered|\brow\b|curl|rotation/),
  'bb-rdl': M('Barbell RDL', [/barbell (\brdl\b|romanian deadlift)/, /(neutral|handle).*(\brdl\b|romanian deadlift)/, /(\brdl\b|romanian deadlift)/], /single|staggered|b-?stance|kickstand|suitcase|rotation|\brow\b|curl/),
  'bb-sumo-deadlift': M('Barbell Sumo Deadlift', [/barbell sumo deadlift/, /sumo deadlift/], /\brow\b|curl|high pull/),
  'db-rdl': M('Neutral Grip RDL', [/(neutral|handle).*(\brdl\b|romanian deadlift)/, /(\brdl\b|romanian deadlift)/], /barbell|single|staggered|b-?stance|kickstand|suitcase|rotation|\brow\b|curl/),
  'db-sl-rdl': M('Single Leg RDL', [/single.?leg.*(\brdl\b|romanian|deadlift)/], /\brow\b|press|curl/),
  'db-bstance-rdl': M('Staggered Stance RDL', [/(staggered|b-?stance|kickstand).*(\brdl\b|romanian|deadlift)/], /\brow\b|press/),
  'bb-hip-thrust': M('Barbell Hip Thrust', [/barbell hip thrust/, /hip thrust/, /barbell (glute )?bridge/, /glute bridge/], /single|march|side|copenhagen|press|pullover|pillar|lateral/),
  'sl-hip-thrust': M('Single Leg Bridge', [/single.?leg.*(bridge|thrust)/], /press|pullover/),
  'bb-good-morning': M('Good Morning', [/good morning/]),
  'cable-pull-through': M('Pull Through', [/pull ?-?through/], /plank/),
  'db-bulgarian': M('Bulgarian Split Squat', [/bulgarian/, /rear.?foot.?elevated|\brfe/], /barbell|press|\brow\b|curl/),
  'bb-bulgarian': M('Barbell Bulgarian Split Squat', [/barbell.*(bulgarian|rear.?foot|\brfe)/]),
  'bb-reverse-lunge': M('Barbell Reverse Lunge', [/barbell reverse lunge/]),
  'db-split-squat': M('Split Squat', [/^split squat$/, /split squat/], /bulgarian|rear|rfe|press|\brow\b|curl|lateral/),
  'db-reverse-lunge': M('Reverse Lunge', [/^(racked |goblet )?reverse lunge$/, /reverse lunge/], /press|\brow\b|curl|rotation|knee/),
  'db-forward-lunge': M('Alternating Lunge', [/^(alternating|forward) lunge$/, /(alternating|forward|walking) lunge/], /reverse|lateral|side|curtsy|press|\brow\b|curl|rotation/),
  'db-lateral-lunge': M('Lateral Lunge', [/(lateral|side) lunge/], /press|\brow\b|curl|rotation/),
  'db-step-up': M('Step Up', [/step.?up/], /press|curl|lateral|cross/),
  'cable-kickback': M('Glute Kickback', [/(glute|hip).*kick ?back/, /standing hip extension/, /donkey kick/], /tricep/),
  'cable-hip-abd': M('Hip Abduction', [/hip abduction/]),
  'cable-hip-flex': M('Hip Flexion', [/hip flexion/, /knee drive/], /plank|lunge/),
  'cable-leg-curl': M('Hamstring Curl', [/\b(hamstring|leg) curl/], /bridge|slider|ball|single|walk/),
  'cable-leg-ext': M('Leg Extension', [/leg extension/]),
  'db-calf-raise': M('Single Leg Calf Raise', [/single.?leg.*calf raise/], /seated/),
  'bb-calf-raise': M('Standing Calf Raise', [/(barbell|standing).*calf raise/, /calf raise/], /seated|single/),
  'bb-seated-calf': M('Seated Calf Raise', [/seated.*calf raise/]),
  'bb-bench': M('Barbell Bench Press', [/barbell bench press/], /close|incline|decline/),
  'db-bench': M('Bench Press', [/^bench press$/, /bench press/], /barbell|close|single|incline|decline|alternating/),
  'bb-incline': M('Incline Barbell Bench Press', [/incline.*barbell|barbell.*incline/]),
  'db-incline': M('Incline Bench Press', [/incline.*press/], /barbell|single|alternating/),
  'cable-chest-press': M('Standing Chest Press', [/^standing chest press$/, /(standing|half kneeling|tall kneeling).*chest press/], /single|rotation|alternating/),
  pushup: M('Pushup', [/^push.?ups?$/, /push.?up/], /pike|\brow\b|close|diamond|plus|knee|decline|incline/),
  'cable-fly': M('Chest Fly', [/^(standing )?(chest )?fly$/, /chest fly/], /reverse|rear|decline|single|bench/),
  'cable-high-fly': M('Decline Chest Fly', [/(decline|high).*fly/], /reverse|rear|single/),
  'cable-sa-fly': M('Single Arm Chest Fly', [/single.?arm.*fly/], /reverse|rear/),
  'db-fly': M('Bench Chest Fly', [/(bench|lying|supine).*fly/], /reverse|rear|single/),
  'bb-ohp': M('Barbell Overhead Press', [/barbell.*overhead press/], /seated|tricep|split/),
  'db-shoulder-press': M('Seated Overhead Press', [/seated overhead press/], /barbell|single|alternating|tricep/),
  'db-standing-press': M('Standing Overhead Press', [/^(standing )?overhead press$/, /(standing|neutral).*overhead press/, /shoulder press/], /barbell|seated|single|alternating|tricep|squat|lunge/),
  'db-sa-press': M('Single Arm Overhead Press', [/single.?arm.*overhead press/, /half kneeling.*overhead press/], /squat|lunge|tricep/),
  'bb-push-press': M('Push Press', [/push press/], /single/),
  'db-arnold': M('Arnold Press', [/arnold/]),
  'db-lateral': M('Lateral Raise', [/^(standing )?lateral raise$/, /lateral raise/], /single|lunge|bent|front/),
  'cable-lateral': M('Single Arm Lateral Raise', [/single.?arm.*lateral raise/], /lunge/),
  'cable-face-pull': M('Facepull', [/^(standing )?face ?-?pulls?$/, /face ?-?pull/], /press/),
  'cable-reverse-fly': M('Reverse Fly', [/^(standing )?reverse fly$/, /reverse fly/, /rear delt/], /bent|single|lunge|\brow\b/),
  'db-bent-fly': M('Bent Over Reverse Fly', [/bent.?over.*(reverse fly|rear delt)/], /single/),
  'cable-er': M('External Rotation', [/external rotation/], /press|\brow\b/),
  'lat-pulldown': M('Seated Lat Pulldown', [/^(seated )?lat pull ?-?down$/, /(seated|wide).*pull ?-?down/, /lat pull ?-?down/], /straight|single|neutral|close|x-|alternating|reverse/),
  'cg-pulldown': M('Neutral Lat Pulldown', [/(neutral|close|reverse).*pull ?-?down/], /straight|single|alternating/),
  'cable-sa-pulldown': M('Single Arm Pulldown', [/single.?arm.*pull ?-?down/], /straight/),
  'straight-arm-pd': M('Straight Arm Pulldown', [/straight.?arm.*pull ?-?down/], /single/),
  'db-pullover': M('Pullover', [/pull ?-?over/], /bridge|press|crunch/),
  'cable-row': M('Seated Row', [/^(neutral |neutral grip )?seated \brow\b$/, /seated \brow\b/], /single|wide|alternating|barbell/),
  'cable-wide-row': M('Wide Grip Seated Row', [/wide.*(seated|cable) \brow\b/, /seated.*wide.*\brow\b/], /single|upright|bent|barbell/),
  'bb-row': M('Barbell Bent Over Row', [/barbell.*bent.?over \brow\b/, /barbell \brow\b/], /upright/),
  'db-bent-row': M('Bent Over Row', [/^(neutral |neutral grip )?bent.?over \brow\b$/, /bent.?over \brow\b/], /barbell|single|alternating/),
  'cable-sa-row': M('Single Arm Row', [/(half kneeling|standing|split).*single.?arm.*\brow\b/, /single.?arm.*\brow\b/], /bent|bench|squat|lunge|rotation|upright|high/),
  'db-row': M('Single Arm Bent Over Row', [/single.?arm.*bent.?over \brow\b/, /(bench|supported).*\brow\b/], /barbell|rotation/),
  'bb-curl': M('Barbell Biceps Curl', [/barbell.*curl/], /reverse|lunge|squat/),
  'db-curl': M('Biceps Curl', [/^(standing )?biceps? curl$/, /biceps? curl/], /barbell|hammer|single|reverse|squat|lunge|alternating/),
  'db-hammer': M('Hammer Curl', [/^(standing )?hammer curl$/, /hammer curl/], /squat|lunge|press/),
  'db-concentration': M('Concentration Curl', [/concentration curl/]),
  'bb-reverse-curl': M('Reverse Curl', [/reverse.*curl/], /squat|lunge/),
  'cg-bench': M('Close Grip Bench Press', [/close.?grip.*bench press/]),
  'cable-oh-ext': M('Overhead Triceps Extension', [/overhead triceps? extension/], /single/),
  'cable-sa-oh-ext': M('Single Arm Overhead Triceps Extension', [/single.?arm.*overhead.*triceps? extension/, /overhead.*single.?arm.*triceps? extension/]),
  'cable-pushdown': M('Triceps Extension', [/triceps? (push|press) ?-?down/, /^(standing |rope )?triceps? extension$/, /triceps? extension/], /overhead|lying|single|kneeling skull/),
  'bb-skull': M('Skull Crusher', [/skull ?-?crusher/], /single|press/),
  'db-kickback': M('Triceps Kickback', [/triceps? kick ?-?back/]),
  'cable-crunch': M('Kneeling Crunch', [/(cable|kneeling|resisted|weighted).*crunch/], /reverse|side|bicycle|twist/),
  pallof: M('Pallof Press', [/^(standing |half kneeling )?pallof press$/, /pallof/], /squat|lunge|lateral/),
  woodchop: M('Rotational Chop', [/(rotational|standing|half kneeling).*chop/, /\bchop\b/], /lift/),
  'hollow-hold': M('Hollow Body', [/^hollow body( hold)?$/, /^hollow hold$/], /rock/),
  plank: M('Plank', [/^(front |forearm )?plank$/, /^pillar bridge$/]),
  'side-plank': M('Side Plank', [/^(forearm )?side plank$/, /side plank/, /^lateral bridge$/], /\brow\b|rotation|clam/),
  'dead-bug': M('Dead Bug', [/^dead ?-?bug$/, /dead ?-?bug/], /press|pull|\brow\b/),
  'bird-dog': M('Bird Dog', [/^bird ?-?dog$/], /\brow\b/),
  'reverse-crunch': M('Reverse Crunch', [/reverse crunch/]),
  'russian-twist': M('Russian Twist', [/russian twist/]),
};

const norm = (s) => String(s || '').toLowerCase().replace(/[‐–—]/g, '-').replace(/\s+/g, ' ').trim();
export const isRest = (m) => norm(m?.family) === 'rest' || norm(m?.name) === 'rest';
export const restMove = (list) => (list || []).find((m) => isRest(m) && norm(m.name) === 'rest') || (list || []).find(isRest) || null;

// What a move needs on the arms, as Tonal names it, and what he doesn't have (Korey, Dec 31 2026: "I don't have Pilates loops for tonal. Remember that and
// rebuild my workouts"). Moves that need something he lacks don't exist here; a lift with another move for it gets that one. A move that hangs on a
// foot stays out as long as Tonal doesn't say what it needs (an older relay, no list, or nothing given for that one).
export const GEAR = { straightbar: 'Smart bar', rope: 'Rope', anklestraps: 'Ankle straps', pilatesloops: 'Pilates loops' };
// By the word in it, however it's spelled ("PilatesLoops", "Pilates Loop Set", "Smart Bar"): the key above, or '' for handles and nothing at all.
export const gearOf = (x) => { const s = String(x || '').toLowerCase(); return /loop/.test(s) ? 'pilatesloops' : /strap/.test(s) ? 'anklestraps' : /\brope|rope\b/.test(s) ? 'rope' : /bar(bell)?s?$|straight ?bar|smart ?bar|barbell/.test(s.trim()) ? 'straightbar' : ''; };
const FOOT = ['cable-kickback', 'cable-hip-abd', 'cable-hip-flex', 'cable-leg-curl', 'cable-leg-ext'];
// { forge id: Tonal move } — each Tonal move used once, the plainest name winning. No list: the names to look for, without ids.
export function matchMoves(list, no = []) {
  const out = {}, foot = (id) => no.some((k) => k === 'pilatesloops' || k === 'anklestraps') && FOOT.includes(id);
  if (!list?.length) { for (const [id, w] of Object.entries(WANT)) if (byId[id] && !foot(id)) out[id] = { id: null, name: w.name }; return out; }
  const free = list.filter((m) => m && m.id && m.name && !m.generic && !isRest(m) && !TWO.test(m.name) && !no.includes(gearOf(m.acc))), taken = new Set();
  // A lift with weight needs a move on the machine: next to "Resisted Step Up" Tonal can have a plain "Step Up" with nothing in his
  // hands. (Only when the list says so for enough of them.)
  const says = free.filter((m) => m.on !== false).length >= 20;
  for (const [id, w] of Object.entries(WANT)) {
    if (!byId[id]) continue; const onFoot = foot(id);
    let best = null; const air = byId[id].load === 'bw' || id === 'russian-twist', hold = /hold|plank/.test(id);
    w.want.forEach((re, k) => { if (best) return;
      const c = free.filter((m) => !taken.has(m.id) && (!onFoot || m.acc) && (hold || !ODD.test(m.name)) && (air || !says || m.on !== false) && re.test(norm(m.name)) && !(w.not && w.not.test(norm(m.name))));
      best = c.sort((a, b) => a.name.split(/\s+/).length - b.name.split(/\s+/).length || a.name.length - b.name.length || a.name.localeCompare(b.name))[0] || null; });
    if (best) { out[id] = best; taken.add(best.id); }
  }
  return out;
}

// The moves in a workout sent earlier (a `built` row) that need what isn't there: their names.
export function lacking(list, no = [], row = null) {
  if (!row || !no.length || !list?.length) return []; const foot = no.some((k) => k === 'pilatesloops' || k === 'anklestraps');
  return [...String(row.list || '').matchAll(/(.+?) \d+×\d+(?: s)?(?:, |$)/g)].map((x) => x[1]).filter((name, i) => { const acc = list.find((m) => m?.name === name)?.acc; return acc ? no.includes(gearOf(acc)) : foot && FOOT.includes(row.ex?.[i]); });
}

// The Tonal as a place for the engine: all it needs is there, and whatever has no Tonal move is never suggested.
export const EQUIP = [...new Set(EXERCISES.flatMap((e) => e.equip))];
export const place = (minutes) => ({ id: 'tonal', name: 'Home', equipment: EQUIP, minutes, dbFirst: false });
// The heavy leg day leads with a barbell when there is one: a goblet squat runs out of arms long before legs at 4–6 reps.
export const without = (map, split = null) => EXERCISES.filter((e) => !map[e.id] || (split === 'lowerA' && /goblet|heel-squat/.test(e.id) && (map['bb-front-squat'] || map['bb-back-squat']))).map((e) => e.id);

// The plan's strength days by Tonal focus. Legs: the week's second leg day is Legs B; on his own, the other one than last time.
export const SPLITS = { Legs: 'lowerA', Push: 'push', Pull: 'pull' };
export function splitFor(focus, item = null, built = []) {
  if (focus !== 'Legs') return SPLITS[focus] || null;
  if (item) return /lower2/.test(item.as || item.id || '') ? 'lowerB' : 'lowerA';
  const last = [...built].reverse().find((b) => /^lower/.test(b.split || ''));
  return last?.split === 'lowerA' ? 'lowerB' : 'lowerA';
}
// The ones built before, as sessions for the engine: its main lifts hold, the rest changes.
export const asSessions = (built = [], before = Infinity) => built.filter((b) => b.at < before).map((b) => ({ id: 't' + b.at, startedAt: b.at, split: b.split, goal: b.goal, blocks: (b.ex || []).map((ex) => ({ kind: 'single', rest: 90, items: [{ ex, sets: 0, plan: [], done: [] }] })) }));

// Short of moves for his minutes (Tonal has fewer leg moves than a gym): more sets of what's there, the smallest first. Not on an
// easy day or in race week.
export function fill(plan, minutes, map) {
  if (plan.easy || plan.deload) return plan;
  const items = plan.blocks.flatMap((b) => b.items);
  for (let k = 0; k < 20 && secsOf(lines(plan, map)) < minutes * 60 * 0.95; k++) {
    const it = items.filter((i) => i.sets < (i.anchor ? 5 : 4)).sort((a, b) => a.sets - b.sets || !!b.anchor - !!a.anchor)[0]; if (!it) break;
    it.sets++; it.plan.push({ ...it.plan[0] });
    if (secsOf(lines(plan, map)) > minutes * 60 * 1.06) { it.sets--; it.plan.pop(); break; }
  }
  return plan;
}

const r5 = (s) => Math.max(15, Math.round(s / 5) * 5);
export const WARM = { reps: 8, rest: 60 };
// One line per lift, as it's shown and sent. reps: a side when done one side at a time; Tonal counts both sides of an
// alternating move together.
export function lines(plan, map) {
  return plan.blocks.flatMap((b) => b.items.map((it) => {
    const ex = byId[it.ex], m = map[it.ex] || { id: null, name: ex.name }, reps = it.plan[0]?.reps || it.lo || 8, timed = m.reps === false || (!!ex.timed && m.reps == null);
    return { ex: it.ex, id: m.id, name: m.name, sets: it.sets, ...(timed ? { secs: ex.timed ? r5(reps) : Math.min(60, r5(reps * 3.5)) } : { reps: ex.timed ? 10 : reps }), rest: r5(it.rest || b.rest || 90),
      warm: !!it.warmup, anchor: !!it.anchor, uni: !!ex.uni, alt: !!m.alt };
  }));
}
// What goes to the relay: a block per lift, and a rest after every set but the very last.
export const blocks = (ls) => ls.map((l) => ({ id: l.id, sets: l.sets, ...(l.secs ? { secs: l.secs } : { reps: l.alt ? l.reps * 2 : l.reps }), rest: l.rest, ...(l.warm ? { warm: { reps: l.secs ? null : (l.alt ? 2 : 1) * WARM.reps, rest: WARM.rest } } : {}) }));
export const restSecs = (ls) => ls.reduce((t, l, i) => t + l.rest * (l.sets - (i === ls.length - 1 ? 1 : 0)) + (l.warm ? WARM.rest : 0), 0);
export const secsOf = (ls) => restSecs(ls) + ls.reduce((t, l) => t + (l.secs || l.reps * 3.5) * (l.uni ? 2 : 1) * (l.sets + (l.warm ? 1 : 0)), 0);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export const sig = (ls) => ls.map((l) => `${l.ex}*${l.sets}*${l.secs || l.reps}*${l.rest}`).join('|');
