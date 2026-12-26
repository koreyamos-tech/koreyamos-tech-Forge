// node tests/guard.test.mjs — the hard-session guard: classifying workouts, the spacing rules, the Push setting, the
// night-hitch start, why Forge pushes, and the long-run cap.
import assert from 'node:assert/strict';
import * as G from '../js/guard.js';
import * as P from '../js/plan.js';

// "Now" = Thursday 2027-03-11, 7 am local.
const NOW = new Date(2027, 2, 11, 7, 0).getTime();
const at = (daysAgo, hour = 7) => new Date(2027, 2, 11 - daysAgo, hour, 0).getTime();
const ride = (daysAgo, hour, mins, cat, extra = {}) => ({ source: 'forge', sport: 'bike', name: `${cat} ride`, startedAt: at(daysAgo, hour), summary: { secs: mins * 60 }, wk: { cat }, ...extra });
const run = (daysAgo, hour, mins, cat, extra = {}) => ({ source: 'watch-run', sport: 'run', name: `${cat} run`, startedAt: at(daysAgo, hour), summary: { secs: mins * 60 }, wk: { cat }, ...extra });
const gym = (daysAgo, hour, split) => ({ source: 'gym', sport: 'strength', name: split, split, startedAt: at(daysAgo, hour), summary: { secs: 3000 } });
const ref = { ftp: 250, cp: 280, rest: 50, max: 185 };
const base = { now: NOW, ref, weeksToGo: 9, phase: 'build' };
const chk = (o) => G.check({ ...base, ...o });

// ---------------------------------------------------------------- classify
{
  assert.equal(G.classify(ride(1, 7, 60, 'VO2 Max'), ref).int, true, 'VO2 ride is hard intensity');
  assert.equal(G.classify(ride(1, 7, 60, 'VO2 Max'), ref).what, 'VO2 intervals');
  assert.equal(G.classify(ride(1, 7, 60, 'Threshold'), ref).int, true, 'a 60-min threshold ride has ≥ 20 min at threshold');
  assert.equal(G.classify(ride(1, 7, 30, 'Threshold'), ref).int, false, 'a 30-min threshold ride does not');
  assert.equal(G.classify(ride(1, 7, 60, 'Endurance'), ref).int, false, 'endurance is not hard');
  assert.equal(G.classify(ride(1, 7, 180, 'Endurance'), ref).vol, true, '3 h ride is hard volume');
  assert.equal(G.classify(run(1, 7, 95, 'Endurance'), ref).vol, true, '95-min run is hard volume');
  assert.equal(G.classify(run(1, 7, 80, 'Endurance'), ref).vol, false);
  // Steps: 3 × 8 min at race power on a run = 24 min ≥ 20 → hard; a brick run's 15 min is not.
  const S = (m, p, label) => ({ d: m * 60, p, label });
  const runQ = run(1, 7, 50, 'Tempo', { w: { steps: [S(12, 0.7, 'Warm-up'), S(8, 0.85, '70.3 run power'), S(2, 0.7, 'Easy'), S(8, 0.85, '70.3 run power'), S(2, 0.7, 'Easy'), S(8, 0.85, '70.3 run power'), S(5, 0.65, 'Cool-down')] } });
  assert.equal(G.classify(runQ, ref).int, true, 'race-pace run 3×8 is hard');
  assert.equal(G.classify(runQ, ref).what, 'race-pace work');
  const brick = run(1, 7, 20, 'Tempo', { w: { steps: [S(5, 0.8, 'Find your legs'), S(15, 0.85, '70.3 run power')] } });
  assert.equal(G.classify(brick, ref).int, false, 'brick run (15 min at race power) is not');
  // A long ride with race-power blocks stays a long (volume) day, not a second hard-intensity session.
  const lr = ride(1, 7, 180, 'Endurance', { w: { steps: [S(10, 0.6, 'Warm-up'), S(100, 0.68, 'Endurance'), S(20, 0.78, '70.3 race power'), S(10, 0.66, 'Easy'), S(20, 0.78, '70.3 race power'), S(5, 0.5, 'Cool-down')] } });
  assert.deepEqual([G.classify(lr, ref).int, G.classify(lr, ref).vol], [false, true]);
  // No zone: power vs FTP/CP, then heart rate (threshold and up only).
  assert.equal(G.classify({ source: 'strava', sport: 'bike', name: 'Morning ride', startedAt: at(1), summary: { secs: 3600, np: 240 } }, ref).int, true, 'NP 96% FTP for an hour');
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Run', startedAt: at(1), summary: { secs: 3600, avgPower: 190 } }, ref).int, false, 'easy Stryd run');
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Long run', startedAt: at(1), summary: { secs: 6000, avgHr: 150 } }, ref).int, false, 'heart rate alone never makes a long run race pace');
  // A run with no known workout counts as race pace only above 82% CP (a steady run sits at 75–82%).
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Run', startedAt: at(1), summary: { secs: 3600, avgPower: 225 } }, ref).int, false, '80% CP steady run');
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Run', startedAt: at(1), summary: { secs: 3600, avgPower: 235 } }, ref).int, true, '84% CP');
  // A brick run of 30 min or less is never a hard run: by its workout, its name, or a ride just before it.
  const brick25 = run(1, 9, 25, 'Tempo', { w: { brick: 'run', steps: [S(5, 0.8, 'Find your legs'), S(20, 0.86, '70.3 run power')] } });
  assert.equal(G.classify(brick25, ref).int, false, '25-min brick run with 20 min at race power');
  assert.equal(G.classify(run(1, 9, 25, 'Tempo', { name: 'Brick part 2 · run 25 min', w: { steps: [S(5, 0.8, 'Find your legs'), S(20, 0.86, '70.3 run power')] } }), ref).int, false);
  const offBike = { source: 'strava', sport: 'run', name: 'Run', startedAt: at(1, 9) + 70 * 60e3, summary: { secs: 25 * 60, avgPower: 250 } };
  assert.equal(G.classify(offBike, ref).int, true, 'alone, a hard 25-min run');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(1, 9, 60, 'Endurance'), offBike], status: 'amber', now: at(-1) }).act, 'ok', 'straight off the bike it is the brick run');
  // Races.
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Turkey Trot 10K race', startedAt: at(1), summary: { secs: 2700 } }, ref).what, 'a race');
  assert.equal(G.classify({ source: 'strava', sport: 'bike', name: '70.3 race power 2×15', startedAt: at(1), summary: { secs: 3600 } }, ref).what === 'a race', false, '"race power" is not a race');
  // Forge's own workout names and everyday titles with 5k / 10k in them are not races.
  for (const name of ['10K run power 4×6', '5K run power 5×3', 'Marathon run power 3×10', 'Morning 5k', '10K recovery jog', 'Evening 10k easy'])
    assert.notEqual(G.classify({ source: 'strava', sport: 'run', name, startedAt: at(1), summary: { secs: 2400, avgPower: 210 } }, ref).what, 'a race', `"${name}" is not a race`);
  assert.equal(G.classify({ source: 'strava', sport: 'run', name: 'Turkey Trot 10K', startedAt: at(1), summary: { secs: 2700 } }, ref).what, 'a race');
  assert.equal(G.classify(run(1, 7, 40, 'Endurance'), { ...ref, raceDate: P.iso(new Date(at(1))) }).int, true, 'a run on race day is the race');
  // Legs.
  assert.equal(G.classify(gym(1, 18, 'lowerA'), ref).legs, true);
  assert.equal(G.classify(gym(1, 18, 'push'), ref).legs, false);
  assert.equal(G.classify({ source: 'tonal', sport: 'strength', name: 'Power Legs', targetArea: 'Lower Body', startedAt: at(1) }, ref).legs, true);
  assert.equal(G.classify({ source: 'gym', sport: 'strength', startedAt: at(1), muscleSets: { Quads: 6, Glutes: 4, Chest: 2 } }, ref).legs, true, 'watch session without a split: by muscles');
}

// ---------------------------------------------------------------- the athlete wants a push: green, 3 days since the last hard session, build
{
  const acts = [ride(3, 18, 60, 'Threshold'), run(1, 7, 40, 'Endurance')];
  const r = chk({ kind: 'int', sport: 'bike', acts, status: 'green' });
  assert.equal(r.act, 'ok');
  const why = G.pushWhy({ ...base, acts, status: 'green' });
  assert.match(why, /^Pushing today: readiness is green/);
  assert.match(why, /3 days ago/);
  assert.match(why, /9 weeks to go/);
  assert.match(why, /build window, where extra work pays off/);
  assert.match(why, /drops a notch — that’s expected, not a failure/);
  console.log('  push:', why);
  // Not green / under 48 h / Conservative → no push wording.
  assert.equal(G.pushWhy({ ...base, acts, status: 'amber' }), '');
  assert.equal(G.pushWhy({ ...base, acts: [ride(1, 6, 60, 'Threshold')], status: 'green' }), '');
  assert.equal(G.pushWhy({ ...base, acts, status: 'green', push: 'conservative' }), '');
}
// Taper: no push wording, and Aggressive can't add a third session.
{
  const acts = [ride(3, 18, 60, 'Threshold')];
  assert.equal(G.pushWhy({ ...base, acts, status: 'green', phase: 'taper', weeksToGo: 1.5 }), '', 'no push in the taper');
  assert.equal(G.pushWhy({ ...base, acts, status: 'green', phase: 'race', weeksToGo: 0.5 }), '');
  const two = [ride(5, 7, 60, 'VO2 Max'), run(3, 7, 50, 'Threshold')];
  const r = chk({ kind: 'int', sport: 'bike', acts: two, status: 'amber', phase: 'taper', weeksToGo: 1.5, push: 'aggressive' });
  assert.equal(r.act, 'ease', 'Aggressive is Standard inside the taper');
}

// ---------------------------------------------------------------- S2: 48 h between hard sessions
{
  const r = chk({ kind: 'int', sport: 'bike', acts: [ride(1, 5, 60, 'VO2 Max')], status: 'green' });
  assert.equal(r.act, 'ease'); assert.equal(r.rule, 'S2');
  assert.equal(r.why, 'You did VO2 intervals on the bike yesterday. Hard sessions take about 48 h to absorb — back to back, the second one usually adds fatigue faster than fitness.');
  console.log('  S2:', r.why);
  // Same day or under 18 h: a run becomes easy, a ride comes down a notch (after a hard ride) or is capped (after a run).
  const late = [ride(1, 18, 60, 'Threshold')];      // ended 19:00 yesterday, 12 h ago
  assert.equal(chk({ kind: 'int', sport: 'run', acts: late, status: 'green' }).act, 'easy');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: late, status: 'green' }).why, 'You did threshold work on the bike yesterday, 12 h ago. Hard sessions take about 48 h to absorb, and running is harder on the legs than riding.');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: late, status: 'green' }).act, 'ease');
  const lateRun = chk({ kind: 'int', sport: 'bike', acts: [run(1, 18, 50, 'Threshold')], status: 'green' });
  assert.deepEqual([lateRun.act, lateRun.rule], ['cap', 'S2'], 'a ride after a hard run under 18 h: capped at productive, not two tiers');
  // 18–24 h, the next day: the run goes ahead (training at the same time on consecutive days doesn't flip it to easy).
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(1, 10, 60, 'Threshold')], status: 'green' }).act, 'ok', '20 h after a hard ride');
  // Same day counts even past 18 h (a ride just after midnight, a run that evening).
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(0, 0, 30, 'VO2 Max')], status: 'green', now: at(0, 23) }).act, 'easy', 'same day, 22 h');
  // "Yesterday" follows when it ended: a night ride from 23:00 to 00:30 belongs to today.
  const night = ride(1, 23, 90, 'VO2 Max');
  const nr = chk({ kind: 'int', sport: 'run', acts: [night], status: 'green', now: at(0, 20) });
  assert.equal(nr.act, 'easy'); assert.match(nr.why, /earlier today/);
  // Two calendar days ago (one full day between) passes, even under 48 h by the clock (Tue evening → Thu morning).
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [ride(2, 19, 60, 'Threshold')], status: 'amber' }).act, 'ok');
  // Something not yet finished (in the future) doesn't count.
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [ride(0, 9, 60, 'VO2 Max')], status: 'green' }).act, 'ok');
}
// Cross-sport (S3): a ride after a hard run 24–48 h ago is fine on green, eased otherwise; a run after a hard ride is fine.
{
  const acts = [run(1, 6, 50, 'Threshold')];      // ~25 h ago
  const g = chk({ kind: 'int', sport: 'bike', acts, status: 'green' });
  assert.equal(g.act, 'ok'); assert.equal(g.rule, 'S3'); assert.match(g.why, /readiness is green/);
  const a = chk({ kind: 'int', sport: 'bike', acts, status: 'amber' });
  assert.equal(a.act, 'cap'); assert.match(a.why, /isn’t green/); assert.match(a.why, /no harder than productive/);
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(1, 6, 60, 'Threshold')], status: 'amber' }).act, 'ok', 'run after a hard ride 25 h ago');
}
// Hard runs: 72 h apart on amber.
{
  const acts = [run(2, 6, 50, 'Threshold')];
  assert.equal(chk({ kind: 'int', sport: 'run', acts, status: 'amber' }).act, 'ease');
  assert.equal(chk({ kind: 'int', sport: 'run', acts, status: 'amber' }).rule, 'R72');
  assert.equal(chk({ kind: 'int', sport: 'run', acts, status: 'green' }).act, 'ok');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [run(3, 6, 50, 'Threshold')], status: 'amber' }).act, 'ok', '3 days ago');
}
// S4: never three hard days in a row.
{
  const acts = [ride(2, 9, 180, 'Endurance'), run(1, 8, 100, 'Endurance')];
  const r = chk({ kind: 'int', sport: 'bike', acts, status: 'green' });
  assert.equal(r.act, 'easy'); assert.equal(r.rule, 'S4');
  assert.match(r.why, /a long ride, then a long run/);
  assert.match(r.why, /gained nothing extra from the hard block and picked up most of the illnesses/);
  assert.equal(chk({ kind: 'vol', sport: 'run', acts, status: 'green' }).act, 'easy', 'long sessions count too');
}
// S1: two hard sessions in a rolling week, a third only on the bike on green.
{
  const acts = [ride(6, 18, 60, 'VO2 Max'), run(4, 7, 50, 'Threshold')];
  const r = chk({ kind: 'int', sport: 'run', acts, status: 'green' });
  assert.equal(r.act, 'ease'); assert.equal(r.rule, 'S1');
  assert.match(r.why, /2 hard sessions in the last 7 days \(Fri ride, Sun run\)/);
  assert.match(r.why, /Hard sessions take about 48 h to absorb; a third this week is more likely to dull your next key session than add fitness\.$/);
  const b = chk({ kind: 'int', sport: 'bike', acts, status: 'green' });
  assert.equal(b.act, 'ok'); assert.match(b.why, /third hard session in 7 days/);
  assert.equal(chk({ kind: 'int', sport: 'bike', acts, status: 'amber' }).act, 'ease');
  // A week ago today (7 calendar days) is outside the window.
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(7, 18, 60, 'VO2 Max'), run(4, 7, 50, 'Threshold')], status: 'green' }).act, 'ok');
  // Three already: no fourth, even on the bike on green — the easy version, not one notch off.
  const four = chk({ kind: 'int', sport: 'bike', acts: [...acts, ride(3, 7, 60, 'Threshold')], status: 'green' });
  assert.equal(four.act, 'easy'); assert.equal(four.rule, 'S1'); assert.match(four.why, /a fourth this week/);
}
// S5: heavy legs the day before a key run.
{
  const r = chk({ kind: 'int', sport: 'run', acts: [gym(1, 17, 'lowerA')], status: 'green' });
  assert.equal(r.act, 'ease'); assert.equal(r.rule, 'S5'); assert.match(r.why, /heavy legs yesterday/); assert.match(r.why, /run first/);
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [gym(1, 17, 'push')], status: 'green' }).act, 'ok', 'upper body is fine');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [gym(0, 5, 'lowerA')], status: 'green', now: at(0, 7) }).act, 'ok', 'not today’s own lift');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [gym(1, 17, 'lowerA')], status: 'green' }).act, 'ok', 'rides are not touched');
}

// ---------------------------------------------------------------- Push setting
{
  // Conservative: never a third; hard runs 72 h always; nights 1–3.
  const two = [ride(6, 18, 60, 'VO2 Max'), run(4, 7, 50, 'Threshold')];
  const c = chk({ kind: 'int', sport: 'bike', acts: two, status: 'green', push: 'conservative' });
  assert.equal(c.act, 'easy', 'Conservative: a third is the easy version'); assert.match(c.why, /Conservative: never a third hard session/);
  const c72 = chk({ kind: 'int', sport: 'run', acts: [run(2, 6, 50, 'Threshold')], status: 'green', push: 'conservative' });
  assert.equal(c72.act, 'ease'); assert.match(c72.why, /Conservative: hard runs always get 72 h/);
  // Aggressive: a third for rides on amber, for runs on green ≥ 72 h after the last hard run.
  const a = chk({ kind: 'int', sport: 'bike', acts: two, status: 'amber', push: 'aggressive' });
  assert.equal(a.act, 'ok'); assert.match(a.why, /^Aggressive: a third hard session this week, since readiness is amber/);
  console.log('  aggressive:', a.why);
  assert.equal(chk({ kind: 'int', sport: 'run', acts: two, status: 'green', push: 'aggressive' }).act, 'ok', 'run: last hard run 4 days ago');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [ride(6, 18, 60, 'VO2 Max'), run(2, 18, 50, 'Threshold')], status: 'green', push: 'aggressive' }).act, 'ease', 'run: last hard run under 72 h');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: two, status: 'amber', push: 'aggressive' }).act, 'ease', 'run on amber');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [...two, ride(3, 7, 60, 'Threshold')], status: 'green', push: 'aggressive' }).act, 'easy', 'never a fourth');
  // Floors hold under Aggressive.
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [ride(0, 1, 60, 'VO2 Max')], status: 'green', push: 'aggressive' }).act, 'ease', 'same day, same sport');
  assert.equal(chk({ kind: 'int', sport: 'run', acts: [run(1, 18, 50, 'Threshold')], status: 'green', push: 'aggressive' }).act, 'easy', '< 18 h run');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [ride(1, 9, 60, 'VO2 Max')], status: 'green', push: 'aggressive' }).act, 'ease', 'same sport the day before');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: [ride(2, 9, 180, 'Endurance'), run(1, 8, 100, 'Endurance')], status: 'green', push: 'aggressive' }).act, 'easy', '3 days in a row');
  assert.equal(chk({ kind: 'int', sport: 'bike', acts: two, status: 'amber', push: 'aggressive', phase: 'taper', weeksToGo: 1 }).act, 'ease', 'taper');
  const ag = G.longRunCap([run(5, 7, 60, 'Endurance')], NOW, { push: 'aggressive' });
  assert.deepEqual([ag.min, ag.warn], [70, true], 'Aggressive: the cap is a warning only');
  assert.match(ag.why, /Aggressive keeps the planned length/);
  assert.equal(G.pushMode('nonsense'), 'standard');
  assert.equal(G.PUSH_MODES.length, 3);
}

// ---------------------------------------------------------------- night-hitch start (R6)
{
  const hitchN = { id: 'h1', start: '2027-03-09', end: '2027-03-22', shift: 'nights', swapAt: '2027-03-16' };
  const hitchD = { id: 'h2', start: '2027-04-06', end: '2027-04-19', shift: 'days' };
  const plan = { ...P.defaultPlan(), hitches: [hitchN, hitchD] };
  const hd = (d) => G.hitchDay(d, { hitchOn: (x) => P.hitchOn(plan, x), shiftOn: (x) => P.shiftOn(plan, x) });
  assert.deepEqual(hd('2027-03-09'), { kind: 'nights', day: 1 });
  assert.deepEqual(hd('2027-03-10'), { kind: 'nights', day: 2 });
  assert.deepEqual(hd('2027-03-11'), { kind: 'nights', day: 3 });
  assert.deepEqual(hd('2027-03-16'), { kind: 'swap' }, 'first day on days after the swap');
  assert.equal(hd('2027-03-17'), null);
  assert.equal(hd('2027-04-06'), null, 'a days-start hitch is not eased');
  assert.equal(hd('2027-03-30'), null, 'home');
  const q = (hitch, o = {}) => chk({ kind: 'int', sport: 'bike', acts: [], status: 'green', hitch, ...o });
  assert.equal(q(hd('2027-03-09')).act, 'cap'); assert.equal(q(hd('2027-03-09')).rule, 'R6');
  assert.match(q(hd('2027-03-09')).why, /^First night on shift — your body clock is still adjusting \(offshore workers take 1–2 weeks to fully adapt to nights\)\. Full targets again from day 3\.$/);
  console.log('  R6:', q(hd('2027-03-10')).why);
  assert.equal(q(hd('2027-03-10')).act, 'cap', 'night 2 capped');
  assert.equal(q(hd('2027-03-11')).act, 'ok', 'night 3 not');
  assert.equal(q(hd('2027-03-16')).act, 'cap', 'the swap day');
  assert.equal(q(hd('2027-04-06')).act, 'ok', 'days start');
  assert.equal(q({ kind: 'nights', day: 3 }, { push: 'conservative' }).act, 'cap', 'Conservative: nights 1–3');
  assert.match(q({ kind: 'nights', day: 3 }, { push: 'conservative' }).why, /Conservative: the first 3 nights are eased/);
  assert.equal(q({ kind: 'nights', day: 2 }, { push: 'aggressive' }).act, 'ok', 'Aggressive: night 1 only');
  assert.equal(q({ kind: 'nights', day: 1 }, { push: 'aggressive' }).act, 'cap');
  // Never stacks: a session already eased by another rule isn't eased again, and it's never "easy".
  const s2 = q({ kind: 'nights', day: 1 }, { acts: [ride(1, 7, 60, 'VO2 Max')] });
  assert.equal(s2.act, 'ease'); assert.equal(s2.rule, 'S2', 'the first rule keeps it — one notch, not two');
  const s4 = q({ kind: 'nights', day: 1 }, { acts: [ride(2, 9, 180, 'Endurance'), run(1, 8, 100, 'Endurance')] });
  assert.equal(s4.act, 'easy'); assert.equal(s4.rule, 'S4');
  assert.equal(chk({ kind: 'vol', sport: 'run', acts: [], status: 'green', hitch: { kind: 'nights', day: 1 } }).act, 'ok', 'long sessions stay as planned');
}

// ---------------------------------------------------------------- run-race weeks: the one harder ride never eases a key run
{
  const acts = [ride(4, 7, 60, 'Sweet Spot'), run(5, 7, 50, 'VO2 Max')], o = { kind: 'int', sport: 'run', acts, status: 'green', phase: 'specific', push: 'standard' };
  assert.equal(chk(o).act, 'ease', 'other weeks: the ride is the second hard session'); assert.equal(chk({ ...o, runWeek: true }).act, 'ok', 'run week: it is not counted');
  assert.equal(chk({ ...o, runWeek: true, acts: [...acts, ride(3, 7, 60, 'VO2 Max')] }).act, 'ease', 'a second hard ride is');
  assert.notEqual(chk({ ...o, runWeek: true, acts: [run(1, 7, 50, 'VO2 Max')] }).act, 'ok', '48 h between hard runs still holds');
  assert.equal(chk({ ...o, runWeek: true, push: 'conservative' }).act, chk({ ...o, push: 'conservative' }).act, 'Conservative counts it');
}

// ---------------------------------------------------------------- a steady run with no known workout, by race
{
  // Korey, Dec 2026: 50 min at 176 W (83% of his CP) on Saturday, race-pace Monday, intervals Wednesday, race-pace day Friday.
  const free = (d, w) => ({ source: 'watch-run', sport: 'run', name: 'Watch run', startedAt: at(d), summary: { secs: 3012, avgPower: w } }), r10 = { ...ref, cp: 212, raceType: '10k' };
  assert.equal(G.classify(free(6, 176), r10).int, false, '10K: 83% of CP is a steady run'); assert.equal(G.classify(free(6, 192), r10).int, true, '10K: 90% is hard');
  assert.equal(G.classify(free(6, 176), { ...r10, raceType: '703' }).int, true, '70.3: 83% is race pace');
  const acts = () => [run(2, 18, 50, 'VO2 Max'), run(4, 13, 60, 'Threshold'), free(5, 176)], o = { kind: 'int', sport: 'run', status: 'amber', phase: 'specific', push: 'aggressive', runWeek: true };
  assert.equal(chk({ ...o, acts: acts(), ref: r10 }).act, 'ease', 'two hard runs behind him: a notch easier, not an easy run');
  assert.equal(chk({ ...o, acts: acts(), ref: { ...r10, raceType: '703' } }).act, 'easy');
  // The first week home: hard runs Friday, Tuesday and now Thursday are the plan's own spacing.
  const wk = [run(2, 18, 50, 'VO2 Max'), run(6, 7, 60, 'Threshold')], on = { ...o, status: 'green', acts: wk, ref: r10 };
  assert.equal(chk(on).act, 'ok', 'Fri, Tue, Thu on a run week: no notch off'); assert.equal(chk({ ...on, runWeek: false }).act, 'ease', 'elsewhere it still counts');
}

// ---------------------------------------------------------------- long-run cap (S6)
{
  const cap = G.longRunCap([run(5, 7, 75, 'Endurance'), run(10, 7, 40, 'Endurance'), ride(2, 7, 200, 'Endurance')], NOW);
  assert.equal(cap.min, 85, '75 × 1.1 = 82.5, rounded up to the next 5'); assert.equal(cap.longest, 75); assert.equal(cap.warn, false);
  assert.equal(cap.why, 'Your longest run in the last month was 75 min. Today’s long run is capped at about 85 min — runs more than about 10% longer than your recent longest carry noticeably higher injury risk.');
  assert.equal(G.longRunCap([run(3, 7, 60, 'Endurance')], NOW).min, 70, '60 → 70');
  assert.equal(G.longRunCap([run(3, 7, 80, 'Endurance')], NOW).min, 90, '80 → 90');
  // Days 31–60 still count at 80%: 120 min five weeks ago → 96 → 110 (not reset to 45 after a few weeks off).
  const mem = G.longRunCap([run(40, 7, 120, 'Endurance'), run(10, 7, 50, 'Endurance')], NOW);
  assert.deepEqual([mem.min, mem.longest], [110, 96]);
  assert.match(mem.why, /^Your longest run in the last month was 50 min, but you ran 120 min in the month before, so Forge counts 96 min\. Today’s long run is capped at about 110 min/);
  assert.equal(G.longRunCap([run(70, 7, 120, 'Endurance')], NOW), null, 'nothing in 60 days');
  assert.equal(G.longRunCap([], NOW), null);
  assert.equal(G.longRunCap([run(3, 7, 25, 'Endurance')], NOW).min, 45, 'floor 45 min');
  assert.equal(G.longRunCap([run(3, 7, 100, 'Endurance'), { source: 'strava', sport: 'run', startedAt: at(20), summary: { secs: 6600 } }], NOW).min, 125, 'Strava runs count');
  // Conservative: the strict rule — last 30 days only, rounded down.
  const c = G.longRunCap([run(5, 7, 75, 'Endurance')], NOW, { push: 'conservative' });
  assert.equal(c.min, 80); assert.match(c.why, /Conservative: the strict 10%/);
  assert.equal(G.longRunCap([run(40, 7, 120, 'Endurance')], NOW, { push: 'conservative' }), null);
}
console.log('guard ok');
