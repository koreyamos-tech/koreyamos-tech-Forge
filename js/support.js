// What the bike does on a run-race week (5K … marathon): the days without a run (pure; node tests/support.test.mjs).
// Korey: "think hard about how best to incorporate cycling into a run plan to subsidize the run … as long as recovery is
// good … cardio almost every day". What the research says and how it's used here:
// - Riding keeps or builds the aerobic side of running (run-only vs run + ride groups: no clear difference in VO2max or
//   run times over 4–10 weeks), but it never beats specific running → the intervals, race-pace run and long run always
//   stay runs; the bike takes the days between.
// - Coaches and athletes put an easy ride at about 1.75 × the time of the easy run it stands in for → 60 min, not 35.
// - Hard bike intervals added to normal running moved 5K / 10K times in small studies → one harder ride a week, only on
//   a green day, with no hard run the day before or after, and never in the taper.
// Next to a hard run the ride is easy: it's there for blood flow and aerobic time, not to spend the legs.

// The harder ride's zone by phase: what the runs do least of in that phase, and nothing that dulls race pace close in.
export function supportZone(raceType, phase) {
  if (phase === 'build') return raceType === 'half' || raceType === 'marathon' ? 'Threshold' : 'VO2 Max';
  return 'Sweet Spot';
}
// status = readiness ('green' | 'amber' | 'red' | null), picked = that status is your own pick (no reading), phase = race
// phase, hitch = offshore, ranHard = 'today' | 'yesterday' | null (a hard run done), hardToday = a key run still planned
// today, in words, hardNext = tomorrow's hard run in words or null, longNext = minutes of tomorrow's long run, rodeHard =
// a hard ride in the last 6 days, guard = the hard-session guard's answer for a hard ride today ({ act, why }), push =
// Push setting, daysToRace, extend = minutes from a long run that was let go (plan.extendRide).
// afterRace = { k, n, legs, back, name } on the easy days after a race (plan.restAfter), back = the day normal training is back.
// → { kind: 'spin' | 'easy' | 'steady' | 'hard', mins, zone?, why }
export function supportRide({ status = null, picked = false, raceType = '10k', phase = 'base', hitch = false, ranHard = null, hardToday = null, hardNext = null, longNext = 0, rodeHard = false, guard = null, push = 'aggressive', afterRace = null, daysToRace = null, extend = null } = {}) {
  if (daysToRace != null && daysToRace >= 0 && daysToRace <= 6) return { kind: 'spin', mins: 40, why: daysToRace === 0 ? 'Race day. The race is today’s work: this spin is only there to warm up or cool down. Skip it if you like.' : daysToRace === 1 ? 'The race is tomorrow: an easy spin just keeps the legs loose. Skip it if you’d rather rest.' : 'Race week: an easy spin keeps the legs turning without costing anything on race day.' };
  if (afterRace) return { kind: afterRace.k * 2 > afterRace.n && afterRace.n >= 7 ? 'easy' : 'spin', mins: afterRace.k * 2 > afterRace.n && afterRace.n >= 7 ? 60 : 40, why: `Day ${afterRace.k} after your ${afterRace.name}: easy on purpose. Spinning keeps the blood moving without any pounding. Normal training is back ${afterRace.back}.` };
  if (status === 'red') return { kind: 'spin', mins: 40, why: `${picked ? 'You picked an easy day' : 'Recovery is low today'}, so the ride is a 40-min easy spin: you keep the daily cardio and it costs nothing${hardNext ? ` before tomorrow’s ${hardNext}` : ''}.${extend ? ' The longer ride waits for a better day.' : ''}` };
  const next = ranHard || hardToday || hardNext;
  const around = hardToday && ranHard !== 'today' ? `Your ${hardToday} is today too — run first` : ranHard && hardNext ? `You ran hard ${ranHard} and tomorrow is your ${hardNext}` : ranHard ? `You ran hard ${ranHard}` : `Tomorrow is your ${hardNext}`;
  if (extend) return { kind: 'steady', mins: extend, why: `${extend} min easy instead of 60: it carries the endurance of the long run you missed, without the pounding.` };
  if (next) {
    return { kind: 'easy', mins: 60, why: `${around}, so this is an easy ride: aerobic time with no impact, legs left alone. Keep it easy even if you feel good — the hard work this week is on your feet.` };
  }
  const can = status === 'green' && push !== 'conservative' && !['taper', 'race'].includes(phase) && longNext < 90 && !rodeHard && guard && (guard.act === 'ok' || guard.act === 'cap');
  if (can) {
    const zone = supportZone(raceType, phase);
    return { kind: 'hard', zone, mins: hitch ? 45 : 60, why: `${picked ? 'You picked a hard day, and' : 'Recovery is good and'} there’s no hard run yesterday or tomorrow, so the bike does some hard work today: ${zone === 'VO2 Max' ? 'intervals that push your heart and lungs' : zone === 'Threshold' ? 'threshold work' : 'sweet spot, just under threshold'} — the same engine your running uses, without the pounding. One harder ride a week at most.` };
  }
  const why = status === 'green' ? (longNext >= 90 ? 'Tomorrow’s long run is a big one' : rodeHard ? 'You already did this week’s hard ride' : ['taper', 'race'].includes(phase) ? 'The taper keeps the hard work on your feet' : guard && guard.why ? guard.why.replace(/\.\s*$/, '') : 'Steady today') : status === 'amber' ? (picked ? 'You picked a normal day' : 'Recovery is normal, not high') : 'No recovery reading today';
  return { kind: 'steady', mins: 60, why: `${why}, so this is a steady endurance ride: aerobic fitness for your running without a 6th run’s pounding.` };
}
