// Strength variety on the 70.3 week, offshore gym alternating with Tonal at home every two weeks.
// Run: node tests/gym.test.mjs
import worker from '../relay/worker.js';
import { MUSCLES, mergeState, defaultState, buildWorkout, blockOf, sigOf, DEFAULT_EQUIP, adjustAfter, suggest, exerciseStats, RATINGS, rateKey, rateLabel, pushRecord, rightStreak, setLabel, rateOf, leftIn, makeItem, estimate, paceOf, warmups, chooseSplit, alternatives, SPLITS, ownPlace } from '../js/gym/engine.js';
import { byId, EXERCISES, PATTERNS, canDo, bodyLeg, bodyCore } from '../js/gym/exercises.js';
import { HOWTO } from '../js/gym/howto.js';
import { MOVES } from '../js/gym/moves.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const DAY = 864e5;
const profile = { id: 'days', equipment: [...DEFAULT_EQUIP, 'kettlebell', 'box'], minutes: 45, dbMin: 5, dbMax: 100, dbStep: 5, cableStep: 10, barStep: 5 };
const t0 = new Date(2027, 0, 4, 18).getTime();   // a Monday evening
const DAYS = [[0, 'pull'], [1, 'lower'], [3, 'lower'], [4, 'push']];
const sessions = [], log = [];
for (let wk = 0; wk < 24; wk++) {
  const offshore = Math.floor(wk / 2) % 2 === 0;       // 2 weeks gym, 2 weeks home (Tonal — no gym sessions)
  if (!offshore) continue;
  for (const [d, split] of DAYS) {
    const now = t0 + (wk * 7 + d) * DAY;
    const w = buildWorkout({ profile, goal: 'tri', split, minutes: 45, sessions, prefs: { exclude: [] }, bodyLb: 185, seed: new Date(now).toDateString(), now });
    const blk = blockOf(sessions, now);
    log.push({ wk, d, split, now, w, blk, ids: w.blocks.flatMap((b) => b.items.map((i) => i.ex)), anchors: w.blocks.flatMap((b) => b.items.filter((i) => i.anchor).map((i) => i.ex)) });
    sessions.push({ startedAt: now, split, blocks: w.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((p) => ({ w: p.w, reps: p.reps, rating: 'good' })) })) })) });
  }
}
const all = log.flatMap((x) => x.ids);
ok(!all.some((id) => byId[id].pattern === 'hyrox') && log.every((x) => x.w.blocks.every((b) => b.kind !== 'circuit')), 'no HIIT / Hyrox circuits offshore');
for (const goal of ['tri', 'muscle', 'strength', 'endurance']) for (const minutes of [30, 45, 60]) for (const split of ['full', 'upper', 'lower', 'push', 'pull']) for (const profile of defaultState().profiles) { const w = buildWorkout({ profile, goal, split, minutes }); if (w.blocks.some((b) => b.kind !== 'single' || b.items.length !== 1) || w.estMin > minutes + 3 || w.blocks.length < 3) ok(false, `one exercise at a time: ${goal} ${split} ${minutes} ${profile.id} (${w.blocks.length} lifts, ${w.estMin} min)`); }
ok(true, 'no supersets: one exercise at a time');
// Both leg days are the one Legs workout (Jan 1 2027): the same main lifts, the lifts around them change, and always with weight.
const pairs = log.filter((x) => x.split === 'lower' && x.d === 1).map((a) => [a, log.find((x) => x.split === 'lower' && x.wk === a.wk && x.d === 3)]);
ok(pairs.every(([a, b]) => a.anchors.join() === b.anchors.join()) && pairs.every(([a, b]) => a.ids.filter((id) => b.ids.includes(id) && !a.anchors.includes(id)).length <= 1) && pairs.filter(([a, b]) => a.ids.some((id) => b.ids.includes(id) && !a.anchors.includes(id))).length <= 4, 'the week’s two leg days: same main lifts, other lifts around them');
ok(!SPLITS.lowerA && !SPLITS.lowerB && SPLITS.lower.label === 'Legs' && buildWorkout({ profile, goal: 'tri', split: 'lowerB', minutes: 45 }).split === 'lower', 'one Legs; a plan that still says Legs A or B builds it');
// Anchors: steady within a block, different in the next block.
const byBlock = {};
for (const x of log.filter((x) => x.split === 'lower')) (byBlock[x.blk.n] ||= []).push(x.anchors.join('+'));
console.log('Legs main lifts by block:', Object.entries(byBlock).map(([n, a]) => `${n}: ${[...new Set(a)].join(' / ')}`).join(' | '));
ok(Object.values(byBlock).every((a) => new Set(a).size === 1), 'main lifts stay the same within a block');
const seq = Object.keys(byBlock).sort((a, b) => a - b).map((n) => byBlock[n][0]);
ok(seq.every((a, i) => i === 0 || a !== seq[i - 1]), `main lifts change every block (${seq.join(' → ')})`);
// Block counts gym weeks only: 24 calendar weeks, 12 of them offshore → 3 blocks.
ok(Object.keys(byBlock).length === 3, `blocks count gym weeks, not home weeks (${Object.keys(byBlock).length} blocks in 12 gym weeks)`);
// No scheduled deload weeks — only the week before the race is lighter (Korey).
const sets = (w) => w.blocks.reduce((a, b) => a + b.items.reduce((c, i) => c + i.sets, 0), 0);
ok(log.every((x) => !x.w.deload), 'no deload weeks in normal training');
{ const now = t0 + 300 * DAY, race = new Date(now + 4 * DAY), rd = `${race.getFullYear()}-${String(race.getMonth() + 1).padStart(2, '0')}-${String(race.getDate()).padStart(2, '0')}`;
  const o = { profile, goal: 'tri', split: 'lower', minutes: 45, sessions, prefs: { exclude: [] }, bodyLb: 185, seed: 'x', now };
  const normal = buildWorkout(o), rw = buildWorkout({ ...o, raceDate: rd }), far = buildWorkout({ ...o, raceDate: '2099-01-01' });
  ok(rw.deload && sets(rw) < sets(normal) && rw.blocks.length >= 3, `race week: lighter but still strength (${sets(normal)} → ${sets(rw)} sets)`);
  ok(!far.deload, 'race far away: no deload'); }
// Accessories rotate: a non-anchor lift isn't repeated in back-to-back sessions of the same kind.
let rep = 0, chk = 0;
for (const split of ['pull', 'push', 'lower']) {
  const xs = log.filter((x) => x.split === split);
  for (let i = 1; i < xs.length; i++) { const prev = new Set(xs[i - 1].ids); for (const id of xs[i].ids) if (!xs[i].anchors.includes(id) && byId[id].pattern !== 'power' && byId[id].pattern !== 'core') { chk++; if (prev.has(id)) rep++; } }
}
ok(rep / chk < 0.15, `accessories rotate session to session (${rep}/${chk} repeats)`);
// Never the identical session within 6 weeks.
const dup = log.filter((x, i) => log.some((y, j) => j < i && x.now - y.now < 42 * DAY && sigOf(y.w) === sigOf(x.w)));
if (dup.length) console.log('dups:', dup.map((x) => `wk${x.wk} ${x.split}: ${x.ids}`));
ok(!dup.length, `no identical session within 6 weeks (${dup.length})`);
// Rep schemes differ by day.
const sch = Object.fromEntries(DAYS.map(([, s]) => [s, log.find((x) => x.split === s).w.scheme]));
ok(sch.lower === 'heavy' && sch.pull === 'strhyp' && sch.push === 'hyp', `rep scheme per day ${JSON.stringify(sch)}`);
const firstA = log.find((x) => x.split === 'lower').w.blocks.flatMap((b) => b.items).find((i) => i.anchor);
ok(firstA.lo >= 4 && firstA.hi === 6, `heavy legs main lift 4–6 reps (${firstA.lo}–${firstA.hi})`);
// Offshore · days is dumbbell-led (Korey: "significantly more dumbbell lifts bc of limited space"); nights stays mixed.
{
  const share = (profile) => {
    const ss = [], items = [], mains = [];
    for (let w = 0; w < 12; w++) for (const [d, split] of DAYS) {
      const now = Date.now() - (84 - w * 7 - d) * DAY;
      const x = buildWorkout({ profile, goal: 'tri', split, minutes: 45, sessions: ss, prefs: { exclude: [] }, bodyLb: 185, seed: new Date(now).toDateString(), now });
      const its = x.blocks.flatMap((b) => b.items); items.push(...its); mains.push(...its.filter((i) => i.anchor));
      ss.push({ startedAt: now, split, blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((p) => ({ w: p.w, reps: p.reps, rating: 'right' })) })) })) });
    }
    const lift = items.filter((i) => byId[i.ex].load !== 'bw');
    const pct = (l, k) => l.filter((i) => byId[i.ex].load.startsWith(k)).length / l.length;
    return { db: pct(lift, 'db'), bb: pct(lift, 'bb'), mainBb: mains.filter((i) => byId[i.ex].load === 'bb').length };
  };
  const [dp, np] = defaultState().profiles, a = share(dp), b = share(np), off = share({ ...dp, dbFirst: false }), on = share({ ...np, dbFirst: true });
  ok(a.db > 0.7 && a.bb < 0.03 && a.mainBb === 0, `days gym: ${Math.round(a.db * 100)}% of weighted lifts are dumbbells, no barbell main lifts`);
  ok(b.db < 0.6 && b.bb > 0.2 && off.bb > 0.2, `nights (or switched off) stays mixed: ${Math.round(b.db * 100)}% dumbbells`);
  ok(on.db > 0.7, 'nights can be switched to mostly dumbbells');
  // Bug check before build 54: leg days that came out short, all-lunge leg days, small gyms, weak picks, light weights.
  const run = (profile, minutes) => { const ss = []; for (let w = 0; w < 12; w++) for (const [d, split] of DAYS) { const now = Date.now() - (84 - w * 7 - d) * DAY, x = buildWorkout({ profile, goal: 'tri', split, minutes, sessions: ss, prefs: { exclude: [] }, bodyLb: 185, seed: new Date(now).toDateString(), now });
    ss.push({ split, x, its: x.blocks.flatMap((b) => b.items), startedAt: now, blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((p) => ({ w: p.w, reps: p.reps, rating: 'right' })) })) })) }); } return ss; };
  const h = run(dp, 60), legs = h.filter((s) => /^lower/.test(s.split));
  ok(legs.every((s) => s.x.estMin >= 50), `days gym: 60-minute leg days fill the time (shortest ${Math.min(...legs.map((s) => s.x.estMin))})`);
  ok(h.filter((s) => s.split === 'lower').every((s) => s.its.filter((i) => byId[i.ex].pattern === 'lunge').length < 2), 'Legs has one single-leg lift, not two, where one leads');
  ok(h.flatMap((s) => s.its).filter((i) => ['db-leg-curl', 'bench-dip'].includes(i.ex)).length <= 2, 'weak lifts stay rare in the dumbbell gym');
  ok(legs.every((s) => !s.its.some((i) => ['db-shrug', 'db-wrist-curl', 'db-wrist-ext'].includes(i.ex))), 'no wrist curls or shrugs on leg day');
  const nb = run({ ...dp, equipment: dp.equipment.filter((k) => !['bench', 'incline'].includes(k)) }, 45).filter((s) => /^lower/.test(s.split));
  ok(nb.every((s) => s.its.filter((i) => i.anchor).length === 2), 'no bench: both leg days still have two main lifts');
  const prog = (id, lo, hi, n) => { const ex = byId[id], ss = [], out = []; for (let k = 0; k < n; k++) { const s = suggest(ex, lo, hi, 2, exerciseStats(ss, 180), dp, 180); out.push(s); ss.push({ startedAt: Date.now() - (n - k) * 1.5 * DAY, blocks: [{ items: [{ ex: id, done: [0, 1].map(() => ({ w: s.w, reps: s.reps, rating: 'right' })) }] }] }); } return out; };
  ok(prog('side-er', 12, 20, 12).every((s) => s.w === 5), 'a 5 lb cuff lift never doubles on Just right');
  // Bug check of build 55: short leg days, long sessions, jumps, holds, the GHD, barbell main lifts in the dumbbell gym.
  const np5 = defaultState().profiles[1];
  for (const p of [dp, np5]) for (const m of [30, 40, 60, 75, 90]) {
    const r = run(p, m);
    ok(r.every((x) => x.its.filter((i) => i.anchor).length === 2 && x.x.estMin >= m * (m > 75 ? 0.82 : 0.93) && x.x.estMin <= m + 2 && x.x.blocks.every((b) => b.kind === 'single' && b.items[0].plan.length === b.items[0].sets)), `${p.id} ${m} min: two main lifts and the time filled (${Math.min(...r.map((x) => x.x.estMin))}–${Math.max(...r.map((x) => x.x.estMin))})`);
    if (m === 60) ok(r.flatMap((x) => x.its).filter((i) => byId[i.ex].equip.includes('ghd')).length >= 6, `${p.id}: the GHD gets used`);
  }
  // "I haven't done any bicep work yet": arms are never squeezed out by the clock, and the main lifts stay.
  const patOf = (x) => x.blocks.flatMap((b) => b.items).map((i) => byId[i.ex].pattern);
  for (const goal of ['tri', 'muscle']) for (const p of [dp, np5]) for (const split of ['pull', 'upper', 'push', 'full']) for (const m of [30, 40, 45, 60]) {
    const ss = [], bad = [];
    for (let k = 0; k < 10; k++) {
      const now = Date.now() - (40 - k * 4) * DAY, x = buildWorkout({ profile: p, goal, split, minutes: m, sessions: ss, prefs: { exclude: [] }, bodyLb: 185, seed: 's' + k, now }), pt = patOf(x), its = x.blocks.map((b) => b.items[0]);
      const need = split === 'push' ? ['triceps'] : split === 'full' ? [] : split === 'upper' && m >= 45 ? ['biceps', 'triceps'] : ['biceps'];
      if (!need.every((n) => pt.includes(n)) || !pt.some((q) => /ceps/.test(q)) || its.filter((i) => i.anchor).length < 2 || its.some((i) => i.sets < 2 || 'must' in i || 'at' in i) || x.estMin > m + 3 || (split === 'full' && m >= 40 && !pt.some((q) => /pull/.test(q)))) bad.push(`${k}:${its.map((i) => i.ex)} ${x.estMin}`);
      ss.push({ split, startedAt: now, blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((q) => ({ w: q.w, reps: q.reps, rating: 'right' })) })) })) });
    }
    if (split === 'full') for (const a of ['biceps', 'triceps']) ok(ss.filter((q) => patOf(q).includes(a)).length >= 4, `${goal} ${p.id} full ${m}: ${a} take turns`);
    ok(!bad.length, `${goal} ${p.id} ${split} ${m} min: arm work every time, main lifts kept ${bad.slice(0, 2).join(' / ')}`);
  }
  ok(prog('jump-squat', 5, 8, 14).every((x) => x.reps <= 8), 'jumps never turn into long sets');
  const few = run({ ...dp }, 45) && buildWorkout({ profile: dp, goal: 'tri', split: 'lower', minutes: 45, sessions: [], prefs: { exclude: ['db-rdl', 'db-sl-rdl', 'db-hip-thrust'] }, bodyLb: 185, seed: 'x' });
  ok(!few.blocks.some((b) => b.items[0].anchor && byId[b.items[0].ex].load === 'bb'), 'dumbbell gym: excluding lifts never brings a barbell main lift');
  const hold = (a, b) => suggest(byId['db-farmer-hold'], 20, 45, 2, exerciseStats([{ startedAt: Date.now() - DAY, blocks: [{ items: [{ ex: 'db-farmer-hold', done: [a, b] }] }] }], 180), dp, 180);
  const h1 = hold({ w: 60, reps: 40, rating: 'easy' }, { w: 60, reps: 40, rating: 'max' }); ok(h1.w === 60 && h1.reps < 40, `a hold that ran out isn't made harder (${h1.w} × ${h1.reps}s)`);
  const h2 = hold({ w: 100, reps: 45, rating: 'right' }, { w: 100, reps: 45, rating: 'right' }); ok(h2.w === 100 && h2.reps > 45, 'heaviest dumbbell: hold longer instead');
  const pu = prog('pullup', 5, 6, 8).map((s) => s.w); ok(pu.every((w, i) => !i || w >= pu[i - 1]) && pu[7] > 5, `weighted pull-ups keep climbing (${pu})`);
  const fh = prog('db-farmer-hold', 20, 45, 6); ok(fh[1].reps > fh[0].reps && fh[5].w > fh[0].w, 'holds get longer, then heavier');
}
{ // No leg work with body weight alone (Korey, Jan 1 2027), in any workout, swap or place; core and push-ups stay; the GHD's extensions start with a dumbbell.
  const wrong = [], body = []; for (const p of defaultState().profiles) for (const goal of ['tri', 'muscle', 'endurance']) for (const split of ['lower', 'full', 'upper', 'push', 'pull']) for (const m of [30, 45, 60]) for (let k = 0; k < 8; k++) for (const i of buildWorkout({ profile: p, goal, split, minutes: m, bodyLb: 185, seed: 'b' + k }).blocks.flatMap((b) => b.items)) { const e = byId[i.ex]; if (bodyLeg(e) || (e.load === 'bwplus' && e.pattern === 'hinge' && !i.plan.every((x) => x.w > 0))) wrong.push(`${split} ${e.name}`); if (e.load === 'bw') body.push(e.pattern); }
  const sw = Object.keys(byId).flatMap((id) => alternatives(id, { ...profile, equipment: [...profile.equipment, 'rack', 'barbell', 'ghd'] })).filter(bodyLeg);
  ok(!wrong.length && !sw.length, 'leg work always has weight, in every workout and swap ' + wrong.slice(0, 3)); ok(body.includes('core'), 'bodyweight core stays');
  // Core (the same day): with weight at home and at any place with a cable, body weight is fine in the two offshore gyms; a bird dog nowhere.
  const off = [], bodyOff = new Set(), twice = []; for (const p of [...defaultState().profiles, { id: 'tonal', equipment: [...new Set(EXERCISES.flatMap((e) => e.equip))] }, ownPlace(1)]) for (const m of [30, 45, 60]) { const ss = []; let prev = null; for (let k = 0; k < 30; k++) { const at = Date.now() - (60 - k * 2) * DAY, split = ['pull', 'lower', 'push', 'full', 'upper'][k % 5], x = buildWorkout({ profile: p, goal: 'tri', split, minutes: m, sessions: ss, bodyLb: 185, seed: 'o' + k, now: at }), c = x.blocks.flatMap((b) => b.items).filter((i) => byId[i.ex].pattern === 'core'), home = !['days', 'nights'].includes(p.id);
    if (!c.length) off.push('none ' + p.id); for (const i of c) { if (['bird-dog', 'copenhagen', 'copenhagen-reps', 'ghd-hold'].includes(i.ex)) off.push(i.ex); if (bodyCore(byId[i.ex])) { if (home) off.push(`${p.id} ${i.ex}`); else bodyOff.add(p.id); } } if (c[0]?.ex === prev) twice.push(`${p.id} ${m} ${prev}`); prev = c[0]?.ex; ss.push({ startedAt: at, split, blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((q) => ({ ...q, rating: 'right' })) })) })) }); } }
  ok(!off.length && bodyOff.size === 2, 'core has weight at home, body weight is fine offshore, no bird dog anywhere ' + off.slice(0, 3)); ok(!twice.length, 'not the same core move two workouts running ' + twice.slice(0, 3));
  ok(!alternatives('cable-crunch', ownPlace(1)).some(bodyCore) && alternatives('cable-crunch', defaultState().profiles[0]).some(bodyCore) && buildWorkout({ profile: { ...ownPlace(1), equipment: ['dumbbells', 'bench'] }, goal: 'tri', split: 'push', minutes: 45 }).blocks.some((b) => byId[b.items[0].ex].pattern === 'core'), 'swaps follow the same rule; without a cable there is still core');
  ok(byId['box-jump'] && byId.pushup && !bodyLeg(byId.pushup) && !bodyLeg(byId.plank) && bodyLeg(byId.nordic) && bodyLeg(byId['jump-squat']), 'push-ups and planks are no leg moves; old sessions still know the jumps');
  const np = defaultState().profiles[1], legs = []; for (let k = 0; k < 16; k++) { const at = Date.now() - (60 - k * 3) * DAY, x = buildWorkout({ profile: np, goal: 'tri', split: 'lower', minutes: 45, sessions: legs, bodyLb: 185, seed: 'c' + k, now: at }); legs.push({ startedAt: at, split: 'lower', calf: x.blocks.some((b) => byId[b.items[0].ex].pattern === 'calf'), blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((q) => ({ ...q, rating: 'right' })) })) })) }); }
  ok(legs.every((x, k) => !k || x.calf || legs[k - 1].calf), 'calves at least every other leg day');
  const gap = []; for (const p of defaultState().profiles) for (const goal of ['tri', 'muscle', 'strength']) for (const m of [30, 45]) { const ss = []; let h = 0, c = 0; for (let k = 0; k < 24; k++) { const at = Date.now() - (84 - k * 3.5) * DAY, x = buildWorkout({ profile: p, goal, split: 'lower', minutes: m, sessions: ss, bodyLb: 185, seed: 'g' + k, now: at }), e = x.blocks.map((b) => byId[b.items[0].ex]); h = e.some((q) => (q.muscles.Hamstrings || 0) >= 0.5) ? 0 : h + 1; c = e.some((q) => q.pattern === 'calf') ? 0 : c + 1; if (e.filter((q) => q.pattern === 'hinge').length > 2) gap.push('three hinges'); if (h > 1 || c > 1) gap.push(`${p.id} ${goal} ${m} ${k}: ${h} ${c}`); ss.push({ startedAt: at, split: 'lower', blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((q) => ({ ...q, rating: 'right' })) })) })) }); } }
  ok(!gap.length, 'hamstrings and calves are never left out two leg days running, in half an hour too, and never three hip hinges in one ' + gap.slice(0, 4));
  const g0 = (reps, rating) => suggest(byId['ghd-hip-ext'], 8, 12, 2, exerciseStats([{ startedAt: Date.now() - DAY, blocks: [{ items: [{ ex: 'ghd-hip-ext', done: [0, 1].map(() => ({ w: 0, reps, rating })) }] }] }], 180), np, 180).w; ok(g0(6, 'max') === 5 && suggest(byId['ghd-hip-ext'], 8, 12, 2, {}, np, 180).w === 20, 'the GHD after body weight alone: the smallest dumbbell, never more after missed reps'); }
// Variety overall: how many different exercises in 12 gym weeks.
console.log('different exercises used:', new Set(all).size, 'of', Object.keys(byId).length);
ok(new Set(all).size >= 35, 'lots of different exercises across 12 gym weeks');
ok(log.every((x) => x.w.estMin <= 47), 'sessions fit 45 min');
{ // Shorter rests (Korey, Jan 1 2027): every rest cut, the minutes the same, more sets, the same main lifts; nothing set = the full ones.
  const E = await import('../js/gym/engine.js'), wrong = []; let more = 0, n = 0; for (const p of defaultState().profiles) for (const goal of ['tri', 'muscle', 'strength']) for (const split of ['lower', 'push', 'pull', 'upper', 'full']) for (const m of [30, 45, 60]) { const mk = (restK) => buildWorkout({ profile: p, goal, split, minutes: m, bodyLb: 185, seed: 'r', now: t0, prefs: { exclude: [], ...(restK ? { restK } : {}) } }), a = mk(), b = mk(0.83), sets = (x) => x.blocks.reduce((t, y) => t + y.items[0].sets, 0), main = (x) => x.blocks.flatMap((y) => y.items).filter((i) => i.anchor).map((i) => i.ex).join(), rest = (x) => Math.max(...x.blocks.map((y) => y.items[0].rest));
    n++; more += sets(b) - sets(a); if (rest(b) >= rest(a) || b.blocks.some((y) => y.items[0].rest < 45) || Math.abs(b.estMin - m) > Math.max(2, 0.06 * m) || main(a) !== main(b) || sets(b) < sets(a) - 1 || sigOf(mk(1)) !== sigOf(a)) wrong.push(`${p.id} ${goal} ${split} ${m}: ${a.estMin}/${b.estMin} min, ${sets(a)}/${sets(b)} sets`); }
  ok(!wrong.length && more / n > 1, `shorter rests: the same minutes and main lifts, ${(more / n).toFixed(1)} more sets ${wrong.slice(0, 3).join(' | ')}`); ok(E.cutRest(180, 0.83) === 150 && E.cutRest(60, 0.7) === 45 && E.cutRest(40, 0.7) === 40 && E.cutRest(0, 0.7) === 0, 'never under 45 s'); }
// Small gym (nights: dumbbells + bench only) still builds full sessions.
const small = { ...profile, id: 'nights', equipment: ['dumbbells', 'bench'] };
const ws = buildWorkout({ profile: small, goal: 'tri', split: 'lower', minutes: 45, sessions, prefs: { exclude: [] }, bodyLb: 185, now: t0 + 200 * DAY });
ok(ws.blocks.length >= 4, `small gym still gets a full Legs (${ws.blocks.flatMap((b) => b.items.map((i) => i.ex))})`);
// ---------------------------------------------------------------- set ratings (Korey: No more / Just right / Easy / Super easy)
{
  ok(RATINGS.map((r) => r[1]).join('|') === 'No more|Just right|Easy|Super easy', 'four ratings in order');
  ok(rateKey('good') === 'right' && rateKey('fail') === 'max' && rateLabel('hard') === 'No more', 'old ratings still read');
  const ex = byId['db-bench'], item = { lo: 8, hi: 12, plan: [{ w: 50, reps: 10 }] }, B = 190;
  const after = (rating, reps = 10) => adjustAfter(ex, item, { w: 50, reps, rating }, profile, B);
  const xe = after('xeasy'), e = after('easy'), r = after('right'), m = after('max', 6), m2 = after('max', 9);
  console.log('  50 lb × 10 →', { xeasy: xe.w, easy: e.w, right: r.w, 'max@6': m.w, 'max@9': m2.w });
  ok(xe.w === 55 && e.w === 50 && e.reps === 11, 'in-session small steps: Easy a rep more, Super easy one 5 lb step');
  const bb = byId['bb-front-squat'] || byId[Object.keys(byId).find((k) => byId[k].load === 'bb')], it2 = { lo: 4, hi: 6, plan: [{ w: 185, reps: 5 }] };
  const sq = (rating, reps = 5) => adjustAfter(bb, it2, { w: 185, reps, rating }, profile, B).w;
  console.log('  185 × 5 →', { xeasy: sq('xeasy'), easy: sq('easy'), 'max@2': sq('max', 2) });
  ok(sq('xeasy') >= 190 && sq('xeasy') <= 200 && sq('easy') === 190 && sq('max', 2) === 165, 'old ratings follow the new rule: front squat 185 → 200 / 190; 2 reps of a 4–6 lift → 165');
  const pu = adjustAfter({ ...byId['db-bench'], load: 'bw' }, { lo: 6, hi: 10 }, { w: 0, reps: 8, rating: 'xeasy' }, profile, B);
  ok(pu.reps === 10, 'bodyweight: Super easy +2 reps');
  ok(r.w === 50 && m2.w === 50 && m.w < 50, 'Just right holds; No more holds in range, drops below it');
  // Reps left after the set (Korey: "one, two, 3+", and "if I couldn't do all the reps have the app learn from how many I did").
  { const L = (left, reps = 10, o = {}) => ({ w: 50, reps, left, rating: rateOf(left), ...o }), go = (x, it = item, e2 = ex) => { const { w, reps, note } = adjustAfter(e2, it, x, profile, B); return { w, reps, note, s: `${w}×${reps}` }; };
    const a = [0, 1, 2, 3].map((l) => go(L(l))), miss1 = go(L(0, 9, { goal: 10 })), miss4 = go(L(0, 6, { goal: 10 }));
    console.log('  50 × 10, 0 / 1 / 2 / 3+ left →', a.map((x) => x.s).join(' | '), '; got 9 of 10 →', miss1.s, '; got 6 of 10 →', miss4.s, '\n   ', [a[0], a[3], miss1, miss4].map((x) => x.note).join('\n    '));
    ok(a[2].s === '50×10' && !a[2].note && a[1].s === '50×9' && /1 left/.test(a[1].note), '2 left: the same again; 1 left: a rep fewer');
    ok(a[3].s === '50×11' && /too big a jump/.test(a[3].note) && go(L(3, 12)).w === 55, '3+ left: a rep more while 5 lb is a big jump, 55 lb from the top of the range');
    ok(a[0].s === '50×8' && /nothing left/.test(a[0].note), 'nothing left: same weight, two reps fewer');
    ok(miss1.w === 45 && miss4.w === 40 && /you got 6 of 10/.test(miss4.note), 'reps missed: lighter, more so the more were missed');
    const lat = { lo: 10, hi: 15 }, lr = byId['db-lateral'] || byId[Object.keys(byId).find((k) => /lateral/.test(k) && byId[k].load === 'db')], up = go({ ...L(3, 12), w: 15 }, lat, lr); ok(up.s === '15×13' && go({ ...L(3, 20), w: 15 }, lat, lr).w === 15 && /too big a jump/.test(up.note), `light dumbbells: more reps, not 15 → 20 lb (${up.s})`);
    const sq2 = (x) => go({ w: 185, ...x }, { lo: 4, hi: 6 }, bb).s; ok(sq2({ reps: 5, left: 0 }) === '185×4' && sq2({ reps: 4, left: 0 }) === '180×4' && sq2({ reps: 5, left: 3 }) === '190×5' && sq2({ reps: 3, goal: 5, left: 0 }) === '165×5', `front squat 4–6 (${[sq2({ reps: 5, left: 0 }), sq2({ reps: 4, left: 0 }), sq2({ reps: 5, left: 3 }), sq2({ reps: 3, goal: 5, left: 0 })].join(', ')})`);
    const twice = { lo: 4, hi: 6, done: [{ w: 185, reps: 5, left: 3 }, { w: 190, reps: 5, left: 3, rating: 'easy' }] }; ok(adjustAfter(bb, twice, twice.done[1], profile, B).w === 200, '3+ again on the next set: a bigger step (7.5%)');
    { const it = { ex: 'bb-bench', lo: 6, hi: 8, rir: 2, fresh: true, done: [] }; let p = { w: 65, reps: 7 }; const seen = []; for (let j = 0; j < 4; j++) { const x = { ...p, left: 3, rating: 'easy' }; it.done.push(x); seen.push(p.w); p = adjustAfter(byId['bb-bench'], it, x, profile, B); } ok(seen.at(-1) >= 85, `a first guess far too light catches up within the workout (${seen.join(' ')})`); }
    ok(go({ w: 185, reps: 5, left: 3 }, { lo: 4, hi: 6, rir: 3 }, bb).s === '185×5' && rateOf(3, 3) === 'right', 'an easy day wants 3 left: 3+ keeps the weight');
    const jump = byId[Object.keys(byId).find((k) => byId[k].pattern === 'power')]; ok(go({ w: 0, reps: 4, left: 3 }, { lo: 3, hi: 5 }, jump).reps === 4, 'jumps never grow into sets of ten');
    ok(setLabel(ex, L(3)) === '3+ left' && setLabel(ex, L(0, 6, { goal: 10 })) === '6 of 10' && setLabel(ex, { rating: 'right' }) === 'Just right' && setLabel(ex, { rating: 'right', watch: true }) === '' && setLabel({ timed: true }, L(1, 30)) === '5 s left', 'the words next to a set, old ones included');
    ok(leftIn({ left: 3 }) === 4 && leftIn({ left: 1 }) === 1 && leftIn({ rating: 'easy' }) === 4.5 && leftIn({ rating: 'right' }) === 2, 'reps left in the estimated max');
    // The next workout. sets: [w, reps, left, goal]
    const W = (days, id, sets) => ({ startedAt: Date.now() - days * DAY, blocks: [{ items: [{ ex: id, done: sets.map(([w, reps, left, goal]) => ({ w, reps, left, rating: rateOf(left), ...(goal ? { goal } : {}) })) }] }] });
    const nxt = (id, lo, hi, ...ss) => { const q = suggest(byId[id], lo, hi, 2, exerciseStats(ss, B), profile, B); return `${q.w}×${q.reps}`; };
    const T = { tired: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 10, 2], [50, 10, 1], [50, 10, 1]])), empty: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 10, 1], [50, 10, 1], [50, 10, 0]])), easy: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 10, 3], [55, 9, 3], [55, 9, 3]])), settled: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 6, 0, 10], [40, 10, 2], [40, 10, 1]])),
      first: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 10, 3], [50, 10, 1], [50, 10, 1]])), stuck: nxt('db-bench', 8, 12, W(6, 'db-bench', [[50, 10, 1], [50, 9, 0, 10]]), W(3, 'db-bench', [[50, 10, 1], [50, 9, 0, 10]])), once: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 10, 1], [50, 9, 0, 10]])), light: nxt(lr.id, 10, 15, W(3, lr.id, [[15, 12, 3], [15, 14, 3]])) };
    console.log('  next workout →', JSON.stringify(T));
    ok(T.tired === '50×11' && T.empty === '50×10' && /^[56][05]×/.test(T.easy) && +T.easy.split('×')[0] > 55 - 1, '1–2 left: a rep more; nothing left at the end: the same again; 3+ to the end: heavier');
    ok(T.settled === '40×11' && T.first === '50×11', 'he finished lighter: start there; 3+ on the first set alone is no reason to jump');
    ok(T.once === '50×9' && T.stuck.startsWith('45×'), 'reps missed twice running at a weight: a little lighter');
    ok(+T.light.split('×')[0] === 15, `small dumbbells: reps first, next time too (${T.light})`);
    // Found by review: a rep missed on a tired last set isn't a lighter next workout; reps that rose during the workout count.
    const more = { tiredMiss: nxt('bb-bench', 6, 10, W(3, 'bb-bench', [[185, 8, 2], [185, 7, 1], [185, 5, 0, 6]])), kb: nxt('kb-swing', 10, 15, W(3, 'kb-swing', [[44, 10, 2], [44, 10, 1], [44, 9, 0, 10]])), firstMiss: nxt('bb-bench', 6, 10, W(3, 'bb-bench', [[185, 4, 0, 8], [185, 4, 0, 8]])), rose: nxt('db-bench', 8, 12, W(3, 'db-bench', [[50, 8, 3], [50, 10, 3], [50, 11, 2]])) };
    console.log('  ', JSON.stringify(more)); ok(more.tiredMiss === '185×8' && more.kb === '44×10' && +more.firstMiss.split('×')[0] === 150 && more.rose === '50×11', 'a miss on the last set holds the weight; on the first set it comes down');
    // Weighted pull-ups after a big miss, with nothing left to take off: only the reps he can do; the bar alone the same.
    const pull = byId[Object.keys(byId).find((k) => byId[k].load === 'bwplus')]; const pm = go({ w: 5, reps: 5, goal: 8, left: 0 }, { lo: 6, hi: 10 }, pull), bar = go({ w: 50, reps: 4, goal: 8, left: 0 }, { lo: 6, hi: 10 }, byId['bb-bench']); ok(pm.w === 0 && pm.reps <= 6 && bar.w === 45 && bar.reps <= 6, `not the full plan again after a miss (${pm.s}, ${bar.s})`);
    ok(go({ w: 45, reps: 4, left: 2 }, { lo: 6, hi: 10 }, byId['bb-bench']).s === '45×5', 'nothing lighter and reps left: no fewer');
    // Small dumbbells don't jump to a weight he can't do and back, workout after workout (curl, 20 ↔ 25 lb).
    { const id = 'db-curl', clock = Date.now, REAL = Date.now(); let sm = [], turns = 0, prev = 0, dir = 0; const log = [];
      for (let k = 0; k < 24; k++) { const t = REAL - (24 - k) * 3.5 * DAY; Date.now = () => t; const q = suggest(byId[id], 8, 12, 2, exerciseStats(sm, B), profile, B), it = { ex: id, lo: 8, hi: 12, rir: 2, done: [] }; let p = q;
        for (let j = 0; j < 3; j++) { const cap = Math.max(1, Math.floor(30 * (30 * 1.004 ** k * (1 - 0.025 * j) / p.w - 1))), reps = Math.min(p.reps, cap), left = Math.min(3, cap - reps); const x = { w: p.w, reps, left, rating: rateOf(left), ...(reps < p.reps ? { goal: p.reps } : {}) }; it.done.push(x); if (k > 5) { const d = Math.sign(x.w - prev); if (d && dir && d !== dir) turns++; if (d) dir = d; } prev = x.w; p = adjustAfter(byId[id], it, x, profile, B); }
        log.push(it.done.map((x) => `${x.w}×${x.reps}`).join(' ')); sm = [...sm, { startedAt: t, blocks: [{ items: [it] }] }]; } Date.now = clock;
      console.log('  curl, 30 lb max:', log.slice(6).join(' | ')); ok(turns <= 2, `small dumbbells settle (${turns} turns in 18 workouts)`); }
    // Tiny lifts never double in the middle of a workout.
    const ty = byId[Object.keys(byId).find((k) => byId[k].tiny)]; const tn = go({ w: 5, reps: 18, left: 3 }, { lo: 12, hi: 20 }, ty); ok(tn.w === 5 && tn.reps > 18, `${ty.id}: more reps, not 5 → 10 lb (${tn.s})`);
    { const big = nxt(lr.id, 10, 15, ...[12, 9, 6, 3].map((d) => W(d, lr.id, [[10, 20, 3], [10, 20, 3], [10, 20, 3]]))); ok(+big.split('×')[0] === 15, `but no dead end: 3+ three workouts running takes the step (${big})`); }
    // First time on a lift: failed at 44, then 35 felt easy → not straight back to 44.
    { const it = { ex: 'kb-swing', lo: 10, hi: 15, rir: 2, fresh: true, done: [{ w: 44, reps: 10, goal: 13, left: 0, rating: 'max' }, { w: 35, reps: 13, left: 3, rating: 'easy' }] }; const q = adjustAfter(byId['kb-swing'], it, it.done[1], profile, B); ok(q.w === 35 && q.reps === 14, `a weight he just missed isn't tried again at once (${q.w}×${q.reps})`); }
    ok(setLabel(ex, { rating: 'right', ans: false }) === '' && /no heavier one/.test(go({ w: 100, reps: 10, left: 3 }).note) , 'an answer taken back is no answer; at the heaviest dumbbell the note says so');
    // 12 weeks of someone 2.5% stronger every week who answers honestly: weights follow, few sets missed, no see-saw.
    { const ex3 = bb, truth = (wk) => 230 * 1.025 ** wk; let sm = [], miss = 0, n = 0, saw = 0; const tops = [], clock = Date.now, REAL = Date.now();
      for (let k = 0; k < 24; k++) { const t = REAL - (24 - k) * 3.5 * DAY; Date.now = () => t; const q = suggest(ex3, 4, 6, 2, exerciseStats(sm, B), profile, B), it = { ex: bb.id, lo: 4, hi: 6, rir: 2, done: [] }; let p = sm.length ? q : { w: 165, reps: 5 }, dir = 0;
        for (let j = 0; j < 3; j++) { const max = Math.floor(30 * (truth(k / 2) * (1 - 0.025 * j) / p.w - 1)), got = Math.max(1, Math.min(p.reps, max)), left = Math.max(0, Math.min(3, max - got)), set = { w: p.w, reps: got, left, rating: rateOf(left), ...(got < p.reps ? { goal: p.reps } : {}) }; it.done.push(set); n++; if (set.goal) miss++; const nx = adjustAfter(ex3, it, set, profile, B); const d2 = Math.sign(nx.w - p.w); if (d2 && dir && d2 !== dir) saw++; if (d2) dir = d2; p = nx; }
        tops.push(it.done[0].w); sm = [...sm, { startedAt: t, blocks: [{ items: [it] }] }]; }
      Date.now = clock; const need = truth(11.5) / (1 + 7 / 30); console.log(`  12 weeks, 2.5% stronger a week: front squat ${tops.join(' ')} (5 reps with 2 left at the end = ${Math.round(need)} lb); missed ${miss} of ${n} sets, turned round ${saw}`);
      ok(tops.at(-1) >= need * 0.92 && tops.at(-1) <= need * 1.06 && miss / n < 0.1 && saw <= 8, 'weights keep up with a lifter who gets stronger, with few missed sets'); } }
  // Next session: double progression moves faster.
  const sess = (rating, reps = 10) => [{ startedAt: Date.now() - 3 * DAY, blocks: [{ items: [{ ex: 'db-bench', done: [1, 2, 3].map(() => ({ w: 50, reps, rating })) }] }] }];
  const next = (rating, reps) => suggest(ex, 8, 12, 2, exerciseStats(sess(rating, reps), B), profile, B);
  const nx = next('xeasy', 10), ne = next('easy', 10), nr = next('right', 10), nrTop = next('right', 12), nm = next('max', 6);
  console.log('  next session →', { xeasy: nx.w, easy: ne.w, right: `${nr.w}×${nr.reps}`, rightTop: nrTop.w, max: nm.w });
  ok(nx.w >= 60 && ne.w >= 55 && nr.w === 50 && nr.reps === 11 && nrTop.w === 55 && nm.w < 50, 'next session: Super easy +2 steps, Easy +1, Just right +1 rep (or +5 lb at the top), No more below range drops');
  // Learning when to push (Korey: "After so many just rights the app needs to learn when to push").
  const S = (daysAgo, ex2, w, reps, rating = 'right') => ({ startedAt: Date.now() - daysAgo * DAY, blocks: [{ items: [{ ex: ex2, done: [1, 2, 3].map(() => ({ w, reps, rating })) }] }] });
  const bbx = byId['bb-bench'], bbSug = (sessions, o) => suggest(bbx, 8, 12, 2, exerciseStats(sessions, B), profile, B, o);
  const two = [S(10, 'bb-bench', 135, 9), S(3, 'bb-bench', 135, 10)];
  const p2 = bbSug(two);
  ok(p2.w === 140 && p2.why === 'push' && p2.reps >= 8 && p2.reps <= 10 && /2 sessions at 135 lb with reps left/.test(p2.note), `two Just-right sessions at 135 → push to 140 (${p2.w}×${p2.reps}, ${p2.note})`);
  const one = bbSug([S(3, 'bb-bench', 135, 10)]);
  ok(one.w === 135 && one.why === 'rep', 'one Just-right session: one more rep, no push yet');
  ok(bbSug([S(10, 'bb-bench', 135, 10, 'max'), S(3, 'bb-bench', 135, 10)]).w === 135, 'a No more in between resets the streak');
  ok(bbSug([S(40, 'bb-bench', 135, 10), S(3, 'bb-bench', 135, 10)]).why !== 'push', 'sessions weeks apart are not a streak');
  ok(bbSug(two, { noPush: true }).w === 135, 'no push on an easy / deload day');
  // A step the estimate says he can't do yet (50 → 55 lb dumbbells at 9–10 reps, 10 → 15 lb laterals) waits for more reps.
  ok(suggest(ex, 8, 12, 2, exerciseStats([S(10, 'db-bench', 50, 9), S(3, 'db-bench', 50, 10)], B), profile, B).w === 50, 'a 10% dumbbell jump waits for more reps');
  const lat = byId['db-lateral'];
  ok(suggest(lat, 8, 12, 2, exerciseStats([S(10, 'db-lateral', 10, 10), S(3, 'db-lateral', 10, 10)], B), profile, B).w === 10, 'laterals 10 lb never jump +50% at 10 reps');
  const pux = byId.pullup;
  if (pux) ok(suggest(pux, 6, 10, 2, exerciseStats([S(10, 'pullup', 0, 8), S(3, 'pullup', 0, 8)], B), profile, B).why !== 'push', 'bodyweight pull-ups: no push to the first plate');
  // How many sessions to wait is learned from how his weight increases held (other lifts, last 8 weeks).
  const lifts = ['db-row', 'db-shoulder-press', 'db-curl', 'db-rdl'];
  const held = lifts.flatMap((id, i) => [S(37 + i, id, 40, 10), S(30 + i, id, 45, 10), S(23 + i, id, 45, 10)]);
  const r2 = pushRecord(exerciseStats(held, B));
  ok(r2.after === 2 && r2.held === 4, `4 of 4 increases held → wait for 2 (${JSON.stringify(r2)})`);
  const half = lifts.flatMap((id, i) => [S(37 + i, id, 40, 10), S(30 + i, id, 45, 7, i < 2 ? 'max' : 'right'), S(23 + i, id, 45, 8)]);
  const r3 = pushRecord(exerciseStats([...half, ...two], B));
  ok(r3.after === 3, `half the increases ended in No more → wait for 3 (${JSON.stringify(r3)})`);
  ok(bbSug([...half, ...two]).w === 135, 'so two Just-right sessions are not enough then');
  ok(bbSug([...half, S(17, 'bb-bench', 135, 9), ...two]).w === 140, '…three are');
  const most = lifts.flatMap((id, i) => [S(37 + i, id, 40, 10), S(30 + i, id, 45, 7, i < 3 ? 'max' : 'right'), S(23 + i, id, 40, 10)]);
  ok(pushRecord(exerciseStats(most, B)).after === 4, 'most increases failed → wait for 4');
  const yoyo = lifts.flatMap((id, i) => [50, 45, 50, 45, 50].map((w, k) => S(45 - k * 4 - i, id, w, 10)));
  ok(pushRecord(exerciseStats(yoyo, B)).held + pushRecord(exerciseStats(yoyo, B)).failed <= 4, 'weight going back and forth is not a string of pushes');
  ok(pushRecord(undefined).after === 2, 'no stats: default');
  {
    const st2 = exerciseStats([S(10, 'bb-bench', 135, 8), S(3, 'bb-bench', 135, 9)], B), like = { sets: 3, rir: 3, rest: 180 };
    ok(makeItem('bb-bench', like, st2, profile, B, 'muscle').push, 'swap on a normal day with the day scheme\'s rir 3 can still push');
    ok(!makeItem('bb-bench', like, st2, profile, B, 'muscle', true).push && !makeItem('bb-bench', null, st2, profile, B, 'muscle', true).push, 'swap / add on an easy or race-week day never pushes');
  }
  // No runaway: 20 sessions of finishing the plan with every set Just right on bench climbs a step every few sessions, not every one.
  {
    const ss = [], realNow = Date.now, t0 = realNow() - 90 * DAY; const ws = [];
    for (let i = 0; i < 20; i++) {
      const t = t0 + i * 4 * DAY; Date.now = () => t;
      const g = suggest(bbx, 8, 12, 2, exerciseStats(ss, B), profile, B);
      ws.push(g.w); ss.push({ startedAt: t, blocks: [{ items: [{ ex: 'bb-bench', done: [1, 2, 3].map(() => ({ w: g.w, reps: g.reps, rating: 'right' })) }] }] });
    }
    Date.now = realNow;
    const ups = ws.filter((w, i) => i && w > ws[i - 1]).length;
    ok(ups <= 8 && ws.every((w, i) => !i || w - ws[i - 1] <= 5), `bench climbs at most a step at a time, ${ups} steps in 20 sessions (${ws.join(' ')})`);
  }
}
{ // Equipment: each gym's newest edit wins, on the phone and on the relay (Korey: "I'm having to update it every strength builder time").
  const at = (id, eq, t, o) => ({ ...o, profilesAt: t, profiles: o.profiles.map((p) => (p.id === id ? { ...p, equipment: eq, at: t } : p)) });
  const eqOf = (s, id) => s.profiles.find((p) => p.id === id).equipment.join();
  const base = defaultState(), phone = at('nights', ['dumbbells'], 100, at('days', ['barbell', 'rack'], 90, base));
  const oldWeb = { ...base, activeProfile: 'nights', profilesAt: 500 };            // an old copy that only switched gyms, later
  let kv = null; const env = { APP_KEY: 'k', HEALTH: { get: async () => kv, put: async (_, v) => { kv = v; } } };
  const post = async (b) => (await worker.fetch(new Request('https://r/forge/gym', { method: 'POST', headers: { 'X-Forge-Key': 'k' }, body: JSON.stringify(b) }), env, { waitUntil() {} })).json();
  await post(phone); const viaRelay = await post(oldWeb);
  for (const [n, m] of [['app', mergeState(phone, oldWeb)], ['app, other way round', mergeState(oldWeb, phone)], ['relay', viaRelay]])
    ok(eqOf(m, 'days') === 'barbell,rack' && eqOf(m, 'nights') === 'dumbbells', `${n}: an old copy can't undo saved equipment (${eqOf(m, 'days')} / ${eqOf(m, 'nights')})`);
  const two = mergeState(at('days', ['cable'], 200, phone), at('nights', ['pullup'], 210, phone));
  ok(eqOf(two, 'days') === 'cable' && eqOf(two, 'nights') === 'pullup', 'days edited on one device and nights on another: both kept');
  ok(mergeState({ ...phone, activeProfile: 'days', activeAt: 9 }, { ...phone, activeProfile: 'nights', activeAt: 5 }).activeProfile === 'days', 'last gym picked wins');
}
{ // The library: every exercise complete, and the newer ones never change a block's main lifts.
  const bad = EXERCISES.filter((e) => !HOWTO[e.id]?.s?.length || !HOWTO[e.id].d?.length || !HOWTO[e.id].x?.length || !MOVES[e.id]?.steps?.length || !PATTERNS[e.pattern] || !e.cue
    || !Object.values(e.muscles).some((v) => v >= 0.5) || Object.keys(e.muscles).some((m) => !MUSCLES.includes(m)) || (!['bw', 'bwplus'].includes(e.load) && !(e.start > 0)) || !(e.rep?.[0] < e.rep?.[1] || !e.rep));
  ok(!bad.length, `all ${EXERCISES.length} exercises have a how-to, a demo, a cue, muscles and a start weight${bad.length ? ': ' + bad.map((e) => e.id) : ''}`);
  ok(new Set(EXERCISES.map((e) => e.id)).size === EXERCISES.length && new Set(EXERCISES.map((e) => e.name)).size === EXERCISES.length, 'no exercise is listed twice');
  const stars = log.flatMap((s) => s.anchors);
  ok(!stars.some((id) => byId[id]?.acc), `no new exercise became a main lift (${new Set(stars).size} main lifts seen)`);
  ok(!log.some((s) => s.ids.some((id) => byId[id].travel)), 'nothing that needs walking room is ever planned');
  const his = EXERCISES.filter((e) => canDo(e, DEFAULT_EQUIP));
  ok(his.length >= 140, `${his.length} of them work with his equipment`);      // (canDo: no leg moves with body weight alone)
}
// ---------------------------------------------------------------- "My workouts aren't lasting what they say they should be"
{
  const DAY = 864e5, p0 = defaultState().profiles[0], all = [...new Set(EXERCISES.flatMap((e) => e.equip))], id = (re) => EXERCISES.find((e) => re.test(e.name)).id;
  const did = (l, goal = 'muscle') => l.map(([re, reps, w], i) => { const it = makeItem(id(re), { sets: reps.length, warmup: i === 0 }, {}, p0, 180, goal); return { kind: 'single', rest: it.rest, items: [{ ...it, sets: reps.length, plan: reps.map((r) => ({ w, reps: r })) }] }; });
  // His real sessions: Dec 27 2026 (19:56) and the lifting in the Dec 25 one (26 min with the walk to the treadmill).
  const lower = did([[/^Bulgarian split squat/i, [10, 10, 10], 20], [/^Dumbbell Romanian/i, [10, 10], 40], [/^Heels-raised goblet/i, [10, 10], 35]]);
  const push = did([[/^Dumbbell bench press/i, [10, 10], 45], [/^Seated dumbbell shoulder press/i, [10, 10], 30], [/^Incline dumbbell press/i, [11, 11], 40], [/skull crusher/i, [13, 13], 20]]);
  const mL = estimate({ blocks: lower }) / 60; ok(Math.abs(mL - 19.93) < 0.6, `the estimate is what he did: Lower body ${mL.toFixed(1)} (19.9 min)`);
  // A session as ui.js saves it, set by set: k = how long he takes against the timer, tail = seconds until he taps Finish.
  const save = (blocks, st, { k = 1, tail = 40, warm = 1, pause = 0, old = false, goal = 'muscle', split } = {}) => {
    let t = st, rest = 0, n = 0;
    const out = blocks.map((b) => ({ ...b, items: b.items.map((i) => { const ex = byId[i.ex], work = (r) => (ex.timed ? r : r * 3.5) * (ex.uni ? 2 : 1);
      if (i.warmup && warm) for (const x of warmups(ex, i.plan[0].w, i.plan[0].reps)) t += (work(x.reps) + 60) * 1000 * k;
      return { ...i, ...(i.warmup && !old ? { warmDone: warm } : {}), done: i.plan.map((q) => { t += (rest + work(q.reps)) * 1000 * k + (++n === 4 ? pause * 1000 : 0); rest = i.rest; return { ...q, rating: 'right', t }; }) }; }) }));
    return { startedAt: st, endedAt: t + tail * 1000, goal, split, blocks: out };
  };
  const now = Date.parse('2027-01-20T12:00:00Z'), three = (o, b = push) => paceOf([1, 2, 3].map((d) => save(b, now - d * 2 * DAY, o)), now), near = (a, b) => Math.abs(a - b) < 0.015;
  ok(paceOf([], now) === 1 && paceOf([save(push, now - DAY, { k: 0.8 }), save(push, now - 2 * DAY, { k: 0.8 })], now) === 1, 'no pace from two sessions');
  ok(near(three({}), 1) && near(three({ old: true }), 1) && near(three({ warm: 0 }), 1), 'on the timer: pace 1, with the warm-up done, skipped, or not known (old sessions)');
  ok(near(three({ tail: 45 * 60 }), 1) && near(three({ tail: 400 }), 1), 'the walk to the treadmill, or a session left open, isn\'t lifting time');
  ok(three({ pause: 15 * 60 }) < 1.2 && near(paceOf([save(push, now - DAY, { pause: 1200 }), save(push, now - 3 * DAY), save(push, now - 5 * DAY)], now), 1), 'a phone call in the middle isn\'t a slow pace');
  ok(near(three({ k: 0.9 }), 0.9) && near(three({ k: 1.1 }), 1.1) && three({ k: 0.65 }) === 0.8, 'quicker or slower than the timer: learned, at most 20%');
  ok(paceOf([1, 2, 3].map((d) => { const s = save(push, now - d * DAY); for (const b of s.blocks) for (const i of b.items) for (const x of i.done) x.t = s.endedAt; return s; }), now) === 1, 'sets without their own times teach nothing');
  // A lift added by hand counts the rest its timer uses.
  const sq = makeItem(id(/^Barbell back squat/i), null, {}, p0, 180, 'tri'); ok(estimate({ blocks: [...push, { kind: 'single', rest: 90, items: [sq] }, ...lower] }) === estimate({ blocks: [...push, { kind: 'single', rest: sq.rest, items: [sq] }, ...lower] }), 'an added lift counts its own rest');
  ok(estimate({ blocks: [] }) === 0 && estimate({ blocks: [{ rest: 90, items: [{ ex: sq.ex, sets: 2, plan: [], lo: 5 }] }] }) > 0, 'no lifts, or one without a plan: no crash');
  // Four weeks of sessions, done by the timer or quicker / slower: what the card says is what they take.
  const out = [], short = [], bad = []; let lifts = 0, bar = 0; const most = {};
  for (const goal of ['muscle', 'tri']) for (const [pid, eq, dbLead] of [['days', DEFAULT_EQUIP, true], ['nights', all, false]]) for (const m of [30, 40, 45, 60]) for (const k of [1, 0.88, 1.12]) {
    let ss = [];
    for (let d = 0; d < 28; d++) {
      if (d % 7 > 4) continue;
      const at = now + d * DAY, split = ['lower', 'push', 'lower', 'pull', 'full'][d % 7], w = buildWorkout({ profile: { ...p0, id: pid, equipment: eq, dbLead }, goal, split, minutes: m, bodyLb: 180, seed: 's' + d, now: at, sessions: ss });
      const s = save(w.blocks, at, { k, goal, split, tail: 0 }), real = (s.endedAt - at) / 60e3;
      if (d >= 7) { out.push(real / m); if (real < m * 0.92 || real > m * (m <= 30 ? 1.1 : 1.08) || Math.abs(w.estMin - real) > 2.5) short.push(`${goal} ${pid} ${split} ${m} ×${k}: ${real.toFixed(0)} (says ${w.estMin})`); }
      if (!w.blocks.every((b) => b.kind === 'single' && b.items.length === 1 && b.items[0].sets >= 2 && b.items[0].sets <= 4 && b.items[0].plan.length === b.items[0].sets) || new Set(w.blocks.map((b) => b.items[0].ex)).size !== w.blocks.length || w.blocks.some((b) => byId[b.items[0].ex].travel)) bad.push(`${pid} ${split} ${m}`);
      most[m] = Math.max(most[m] || 0, w.blocks.length);
      if (dbLead) { lifts += w.blocks.length; bar += w.blocks.filter((b) => byId[b.items[0].ex].load === 'bb').length; }
      ss = [s, ...ss];
    }
  }
  ok(!bad.length, `one lift at a time, none twice ${bad.slice(0, 3)}`);
  ok(most[30] <= 5 && most[40] <= 7 && most[45] <= 7 && most[60] <= 9, `few lifts, more sets: at most ${JSON.stringify(most)}`);
  ok(bar < lifts * 0.015, `days gym: ${bar} barbell lifts in ${lifts}`);
  ok(short.length <= out.length * 0.02 && Math.min(...out) >= 0.86, `sessions last what they say: ${Math.round(Math.min(...out) * 100)}–${Math.round(Math.max(...out) * 100)}% of the minutes, ${short.length} of ${out.length} off by more than 8% ${short.slice(0, 4).join(' / ')}`);
  // Easy days: at least half an hour, lighter than the normal day; race week stays shorter.
  const ez = []; for (const [eq, dbLead] of [[DEFAULT_EQUIP, true], [all, false]]) for (const goal of ['muscle', 'tri']) for (const split of ['lower', 'push', 'pull', 'upper']) for (const m of [30, 40, 45]) for (let k = 0; k < 5; k++) { const w = buildWorkout({ profile: { ...p0, equipment: eq, dbLead }, goal, split, minutes: m, bodyLb: 180, seed: 'e' + k, now, sessions: [], easy: true }), full = buildWorkout({ profile: { ...p0, equipment: eq, dbLead }, goal, split, minutes: m, bodyLb: 180, seed: 'e' + k, now, sessions: [] }), n = (x) => x.blocks.reduce((t, b) => t + b.items[0].sets, 0); ez.push({ m, more: n(w) - n(full), heavy: w.blocks.filter((b) => byId[b.items[0].ex].kind !== 'iso').reduce((t, b) => t + b.items[0].sets, 0) - full.blocks.filter((b) => byId[b.items[0].ex].kind !== 'iso').reduce((t, b) => t + b.items[0].sets, 0), r: estimate({ blocks: w.blocks }) / 60, main: Math.max(...w.blocks.map((b) => b.items[0].sets)), t: `${goal} ${split} ${m} ${w.estMin}` }); }
  ok(ez.every((x) => x.r >= 28 && x.main <= 3) && ez.every((x) => x.more <= (x.m > 30 ? 1 : 4)) && ez.reduce((t, x) => t + x.heavy, 0) / ez.length <= -1, `easy days: never under half an hour (${Math.min(...ez.map((x) => x.r)).toFixed(0)}–${Math.max(...ez.map((x) => x.r)).toFixed(0)} min), at most 3 sets a lift, ${(-ez.reduce((t, x) => t + x.heavy, 0) / ez.length).toFixed(1)} fewer sets of the big lifts (at most ${Math.max(...ez.map((x) => x.more))} more in all)`);
  ok(paceOf([1, 2, 3].map((d) => { const s = save(push, now - d * DAY); for (const b of s.blocks) for (const i of b.items) { const L = i.done.at(-1).t; for (const x of i.done) x.t = L; } return s; }), now) === 1, 'sets filled in afterwards don\'t read as a quick pace');
  const light = buildWorkout({ profile: p0, goal: 'tri', split: 'push', minutes: 45, bodyLb: 180, seed: 'x', now, sessions: [], easy: true }), full = buildWorkout({ profile: p0, goal: 'tri', split: 'push', minutes: 45, bodyLb: 180, seed: 'x', now, sessions: [] }), n = (w) => w.blocks.reduce((t, b) => t + b.items[0].sets, 0);
  ok(n(light) < n(full), `an easy day has fewer sets (${n(light)} vs ${n(full)})`);
}
// ---------------------------------------------------------------- Auto looks at the plan, not only at tired muscles
{
  const base = { sessions: [], goal: 'tri', minutes: 30, legDaysAgo: 9 };
  ok(chooseSplit(base).split === 'lower', 'legs due: Auto picks legs');
  const no = chooseSplit({ ...base, noLegs: 'a leg day is planned for tomorrow' }); ok(['push', 'pull', 'upper'].includes(no.split) && /No legs: a leg day is planned for tomorrow/.test(no.reason), `legs planned tomorrow: ${no.split}`);
  ok(chooseSplit({ ...base, status: 'red', noLegs: 'you did legs yesterday' }).split === 'upper' && chooseSplit({ ...base, status: 'red' }).split === 'full', 'a low day after legs: light upper body');
}
// ---------------------------------------------------------------- Fable on build 63
{
  const { fatigueNow } = await import('../js/fatigue.js'), now = Date.now(), H = 3600e3, iso = (h) => new Date(now - h * H).toISOString(), full = Object.fromEntries(MUSCLES.map((m) => [m, 95]));
  const legsOf = (t) => { const f = fatigueNow(t, []).f; return 100 - (f.Quads + f.Glutes + f.Hamstrings) / 3; }, w = { name: 'Lower Body Burn', targetArea: 'Lower Body', start: iso(3), durationSec: 2400 };
  ok(legsOf({ readiness: full, readinessAt: iso(14), workouts: [w] }) < 65 && legsOf({ readiness: full, readinessAt: iso(14), workouts: [] }) > 90, 'a Tonal leg class newer than Tonal\'s own reading tires the legs');
  ok(legsOf({ readiness: full, readinessAt: iso(1), workouts: [w] }) > 90, '… one the reading already knows isn\'t counted twice');
  ok(Object.values(fatigueNow({ readiness: null, workouts: [{ name: 'No time' }, { ...w, start: iso(-2) }] }, []).f).every((x) => x === 0), 'no start time, or one in the future: ignored');
  const chest = { name: 'Chest', start: iso(3), durationSec: 2700, muscles: [['Chest', 100], ['Triceps', 60], ['Quads', 3], ['Glutes', 3], ['Abs', 5]].map(([group, value]) => ({ group, value })) }, fc = fatigueNow({ readiness: full, readinessAt: iso(40), workouts: [chest] }, []).f;
  ok(fc.Chest > 35 && fc.Triceps > 15 && fc.Triceps < fc.Chest && fc.Quads < 5 && fc.Abs < 5, `a chest class tires the chest, not the legs (chest ${fc.Chest.toFixed(0)}, quads ${fc.Quads.toFixed(0)})`);
  // Half an hour is a floor.
  const p0 = defaultState().profiles[0], low = []; for (const goal of ['tri', 'muscle']) for (const split of ['lower', 'push', 'pull', 'upper']) for (let k = 0; k < 12; k++) { const x = buildWorkout({ profile: { ...p0, dbLead: true }, goal, split, minutes: 30, bodyLb: 180, seed: 'f' + k, now, sessions: [] }); low.push(estimate({ blocks: x.blocks }) / 60); }
  ok(low.filter((x) => x >= 29.9).length >= low.length * 0.9 && Math.min(...low) >= 29 && Math.max(...low) <= 32.6, `"30 min" is at least 30 (${Math.min(...low).toFixed(1)}–${Math.max(...low).toFixed(1)}, ${low.filter((x) => x < 29.9).length} of ${low.length} under)`);
}
{ // Race week is lighter than usual but never under half an hour, whatever length was asked for.
  const E = await import('../js/gym/engine.js'), nw = Date.parse('2027-03-18T10:00:00'), low = [], lighter = []; for (const split of ['pull', 'push', 'lower', 'upper']) for (const minutes of [30, 35, 40, 45, 60]) { const o = { profile, goal: 'tri', split, minutes, sessions: [], prefs: { exclude: [] }, bodyLb: 185, seed: 'x', now: nw }, w = E.estimate(E.buildWorkout({ ...o, raceDate: '2027-03-21' })) / 60, n = E.estimate(E.buildWorkout(o)) / 60; low.push(w); if (minutes >= 40) lighter.push(n - w); }
  ok(Math.min(...low) >= 29.5 && Math.min(...lighter) > 3, `race week: at least 30 min (${Math.min(...low).toFixed(1)}–${Math.max(...low).toFixed(1)}), and lighter than a normal week from 40 min up`); }
// A little core in every session (Korey, Dec 30 2026): every day kind, gym, length and goal, in a season of sessions; both main lifts stay, and not the same move day after day.
{
  const E = await import('../js/gym/engine.js'), { byId } = await import('../js/gym/exercises.js'), st = defaultState(), t0 = Date.parse('2027-03-18T10:00:00'), no = [], noMain = [], again = [], off = [];
  for (const goal of ['tri', 'muscle']) for (const p of st.profiles) for (const m of [30, 40, 45, 60]) { const ss = []; let prev = null; for (let w = 0; w < 5; w++) for (const [d, split] of [[0, 'pull'], [1, 'lower'], [3, 'lower'], [4, 'push'], [5, 'upper']]) {
    const at = t0 - (35 - w * 7 - d) * 864e5, x = buildWorkout({ profile: p, goal, split, minutes: m, sessions: ss, prefs: { exclude: [] }, bodyLb: 185, seed: `c${w}${d}`, now: at }), its = x.blocks.flatMap((b) => b.items), c = its.filter((i) => byId[i.ex].pattern === 'core'), tag = `${goal} ${p.id} ${m} ${split}`;
    if (!c.length || c.some((i) => i.sets < 2)) no.push(tag); if (its.filter((i) => i.anchor).length < 2) noMain.push(tag); if (c[0] && c[0].ex === prev) again.push(tag); prev = c[0]?.ex; const e = E.estimate(x) / 60; if (e < m * 0.93 || e > m + 3.5) off.push(`${tag} ${e.toFixed(0)}`);
    ss.push({ id: 'c' + at, startedAt: at, endedAt: at + m * 6e4, split, goal, profileId: p.id, blocks: x.blocks.map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, done: i.plan.map((q, z) => ({ ...q, t: at + z * 1e5, left: 2, rating: 'right' })) })) })) }); } }
  ok(!no.length, 'core, two sets or more, in every session ' + no.slice(0, 4)); ok(!noMain.length, 'and both main lifts still in ' + noMain.slice(0, 4)); ok(!again.length, 'never the same core move two sessions running ' + again.slice(0, 4)); ok(!off.length, 'and it lasts what it says ' + off.slice(0, 5));
  const none = buildWorkout({ profile: st.profiles[0], goal: 'tri', split: 'push', minutes: 45, sessions: [], prefs: { exclude: Object.values(byId).filter((e) => e.pattern === 'core').map((e) => e.id) }, bodyLb: 185, seed: 'x', now: t0 }); ok(none.blocks.length >= 4 && !none.blocks.some((b) => byId[b.items[0].ex].pattern === 'core'), 'every core move on his never-suggest list: none, and still a whole session');
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
