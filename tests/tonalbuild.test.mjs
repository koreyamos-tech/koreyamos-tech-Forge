// node tests/tonalbuild.test.mjs — workouts built by Forge for the Tonal: the right move for every lift, a rest after every set,
// his minutes, and enough change from one to the next. (The list below has names as Tonal writes them; his own comes from his account.)
import * as TB from '../js/gym/tonalbuild.js';
import * as G from '../js/gym/engine.js';
import { byId } from '../js/gym/exercises.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const NAMES = `Barbell Front Squat|Goblet Squat|Goblet Split Squat|Goblet Curtsy Lunge|Neutral Grip Deadlift|Barbell Deadlift|Barbell Sumo Deadlift|Barbell RDL|Neutral Grip RDL|Single Leg RDL|Staggered Stance RDL w/ Row|Barbell Bridge|Barbell Hip Thrust|Bulgarian Split Squat|Racked Split Squat|Split Squat|Reverse Lunge|Reverse Lunge w/ Biceps Curl|Alternating Lunge|Lateral Lunge|Glute Kickback|Hamstring Curl|Standing Calf Raise|Barbell Bench Press|Bench Press|Single Arm Bench Press|Incline Bench Press|Standing Chest Press|Half Kneeling Single Arm Chest Press|Pushup|Pike Pushup|Standing Chest Fly|Decline Chest Fly|Barbell Overhead Press|Seated Overhead Press|Standing Overhead Press|Half Kneeling Alternating Overhead Press|Lateral Raise|Single Arm Lateral Raise|Standing Facepull|Reverse Fly|Bent Over Reverse Fly|External Rotation|Seated Lat Pulldown|Neutral Lat Pulldown|Straight Arm Pulldown|X-Pulldown|Seated Row|Bent Over Row|Barbell Bent Over Row|Single Arm Bent Over Row|Half Kneeling Single Arm Row|Barbell Biceps Curl|Biceps Curl|Hammer Curl|Reverse Curl|Concentration Curl|Overhead Triceps Extension|Triceps Extension|Skull Crusher|Triceps Kickback|Close Grip Bench Press|Cable Crunch|Pallof Press|Pallof Press w/ Squat|Standing Rotational Chop|Half Kneeling Lift|Plank|Side Plank|Dead Bug|Bird Dog|Bird Dog Row|Russian Twist|Goblet Squat Pulse|Iso Split Squat Hold|Rest`.split('|');
const list = NAMES.map((name, i) => ({ id: 'm' + i, name, family: name === 'Rest' ? 'Rest' : 'x', reps: !/Plank|Rest/.test(name), alt: /Alternating|Russian|Dead Bug/.test(name), generic: false }));
list.push({ id: 'g1', name: 'Goblet Squat', family: 'Generic', reps: true, generic: true });
const map = TB.matchMoves(list), nm = (id) => map[id]?.name;
ok(nm('bb-front-squat') === 'Barbell Front Squat' && nm('db-goblet-squat') === 'Goblet Squat' && map['db-goblet-squat'].id !== 'g1' && nm('bb-deadlift') === 'Barbell Deadlift' && nm('bb-rdl') === 'Barbell RDL' && nm('db-rdl') === 'Neutral Grip RDL', 'the big lifts are the plain moves, never his own generic ones');
ok(nm('db-split-squat') === 'Split Squat' && nm('db-reverse-lunge') === 'Reverse Lunge' && nm('db-bent-row') === 'Bent Over Row' && nm('bb-row') === 'Barbell Bent Over Row' && nm('db-row') === 'Single Arm Bent Over Row' && nm('pallof') === 'Pallof Press' && nm('bird-dog') === 'Bird Dog', 'no combined moves (lunge with a curl, press with a squat)');
ok(new Set(Object.values(map).map((m) => m.id)).size === Object.keys(map).length && !Object.values(map).some((m) => /Pulse|Hold|Rest/.test(m.name)), 'every Tonal move used once; no holds, pulses or the rest itself');
ok(TB.restMove(list)?.name === 'Rest' && TB.restMove(list.slice(0, 5)) === null, 'Tonal’s Rest is found');
ok(Object.values(TB.matchMoves(null)).every((m) => m.id === null && m.name) && TB.matchMoves(null)['bb-rdl'].name === 'Barbell RDL', 'without the list: names to look for by hand');
// Days, lengths, a month of home weeks.
let over = [], none = [], few = [], legs = [], dup = [], seen = new Map(), heavy = [], built = [], rests = [], n = 0, big = [];
const t0 = Date.parse('2027-01-04T10:00:00');
for (const minutes of [30, 45, 60]) { built = []; for (let d = 0; d < 26; d++) {
  const split = ['pull', 'lowerA', null, 'lowerB', 'push', null, null][d % 7]; if (!split) continue; const now = t0 + d * 864e5; n++;
  const plan = G.buildWorkout({ profile: TB.place(minutes), goal: 'tri', split, minutes, sessions: TB.asSessions(built), prefs: { exclude: TB.without(map, split) }, bodyLb: 185, seed: 'd' + d, now }), ls = TB.lines(TB.fill(plan, minutes, map), map), min = TB.secsOf(ls) / 60;
  if (min < minutes * 0.88 || min > minutes * 1.12) over.push(`${split} ${minutes}: ${min.toFixed(0)}`);
  if (ls.some((l) => !l.id || !l.rest || !(l.reps || l.secs))) none.push(ls.map((l) => l.name).join()); if (ls.length < 3) few.push(split);
  if (/^lower/.test(split) && !(ls.some((l) => /Squat|Lunge/.test(l.name)) && ls.some((l) => /RDL|Deadlift|Bridge|Thrust/.test(l.name)))) legs.push(ls.map((l) => l.name).join());
  if (new Set(ls.map((l) => l.id)).size < ls.length) dup.push(split); const main = ls.filter((l) => l.anchor); rests.push(...main.map((l) => l.rest)); if (split === 'lowerA') { big.push(main[0]?.reps); if (/Goblet/.test(main[0]?.name)) legs.push('goblet first'); }
  const k = `${minutes}${split}${ls.map((l) => l.ex).sort()}`; if (d - (seen.get(k) ?? -99) < 14) dup.push('same again ' + split); seen.set(k, d); if (/^lower/.test(split)) heavy.push(main[0]?.rest);
  built.push({ at: now, split, ex: ls.map((l) => l.ex) }); } }
ok(!over.length, `${n} workouts last what they say, rests included ${over.slice(0, 6).join(' · ')}`);
ok(!none.length && !few.length, 'every lift has a Tonal move, reps or seconds, and a rest'); ok(!legs.length, `leg days have a squat or lunge and a hip hinge ${legs[0] || ''}`);
ok(!dup.length, `nothing twice in a workout, no workout twice in two weeks ${dup.slice(0, 3)}`); ok(Math.min(...rests) >= 90 && Math.min(...heavy) >= 120 && big.every((r) => r >= 4 && r <= 6), `main lifts rest ${Math.min(...rests)}–${Math.max(...rests)} s (leg days ${Math.min(...heavy)} or more), heavy legs in ${[...new Set(big)].sort()} reps`);
{ const plan = G.buildWorkout({ profile: TB.place(45), goal: 'tri', split: 'lowerA', minutes: 45, sessions: [], prefs: { exclude: TB.without(map, 'lowerA') }, bodyLb: 185, seed: 'x', now: t0 }), ls = TB.lines(plan, map), b = TB.blocks(ls);
  console.log(ls.map((l) => `  ${l.name}: ${l.sets} × ${l.reps || l.secs + ' s'}${l.uni ? ' a side' : ''}, rest ${TB.clock(l.rest)}${l.warm ? ', warm-up first' : ''}`).join('\n'));
  ok(b.every((x, i) => x.id === ls[i].id && x.rest === ls[i].rest && (x.secs || x.reps === ls[i].reps * (ls[i].alt ? 2 : 1))) && b[0].warm?.reps, 'what is sent is what is shown; both sides counted on alternating moves; a warm-up on the first lift'); }
ok(TB.splitFor('Legs', { id: '2027-01-05:S:lower' }) === 'lowerA' && TB.splitFor('Legs', { id: '2027-01-07:S:lower2' }) === 'lowerB' && TB.splitFor('Legs', { id: '2027-01-07:S:upper', as: 'lower2' }) === 'lowerB' && TB.splitFor('Legs', null, [{ split: 'lowerA' }]) === 'lowerB' && TB.splitFor('Core') === null, 'the plan’s leg days are Legs A and B; core is no built day');
ok(Object.keys(TB.WANT).every((id) => byId[id]), 'every lift in the table exists');
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
