// Workout library. Bike targets are fractions of FTP; run targets are fractions of Stryd Critical Power.
// A step: { d: seconds, p: fraction, p2?: end fraction for ramps, w?: absolute watts, label? }

const m = (min) => Math.round(min * 60);
const S = (min, p, label) => ({ d: m(min), p, label });
const R = (min, p, p2, label) => ({ d: m(min), p, p2, label });
const rep = (n, steps) => Array.from({ length: n }, () => steps.map((s) => ({ ...s }))).flat();

const warm = (min = 10) => [R(min * 0.6, 0.45, 0.65, 'Warm-up'), S(min * 0.4, 0.68, 'Warm-up')];
const cool = (min = 5) => [R(min, 0.6, 0.4, 'Cool-down')];
const runWarm = (min = 10) => [R(min, 0.6, 0.78, 'Warm-up')];
const runCool = (min = 5) => [S(min, 0.65, 'Cool-down')];

export const CATEGORIES = ['Endurance', 'Tempo', 'Sweet Spot', 'Threshold', 'VO2 Max', 'Anaerobic', 'Recovery', 'Test'];

const bike = [
  { id: 'b-recovery-40', name: 'Spin Out', cat: 'Recovery', desc: 'Easy legs. Use after a heavy Tonal leg day or a hard run.',
    steps: [R(5, 0.4, 0.5, 'Warm-up'), S(30, 0.52, 'Easy spin'), ...cool(5)] },
  { id: 'b-end-60', name: 'Long Haul 60', cat: 'Endurance', desc: 'Steady Zone 2. Builds the aerobic engine without costing recovery.',
    steps: [...warm(10), S(45, 0.68, 'Endurance'), ...cool(5)] },
  { id: 'b-end-90', name: 'Long Haul 90', cat: 'Endurance', desc: 'Longer Zone 2 with a few cadence lifts to stay sharp.',
    steps: [...warm(10), S(20, 0.68), S(5, 0.72, 'High cadence 95+'), S(20, 0.68), S(5, 0.72, 'High cadence 95+'), S(25, 0.68), ...cool(5)] },
  { id: 'b-tempo-2x20', name: 'Tempo 2×20', cat: 'Tempo', desc: 'Sustained, comfortably hard. Good duathlon bike-leg pacing.',
    steps: [...warm(10), S(20, 0.8, 'Tempo'), S(5, 0.55, 'Recover'), S(20, 0.8, 'Tempo'), ...cool(5)] },
  { id: 'b-ss-3x12', name: 'Sweet Spot 3×12', cat: 'Sweet Spot', desc: 'The most time-efficient FTP builder. Steady pressure, smooth pedaling.',
    steps: [...warm(10), ...rep(3, [S(12, 0.9, 'Sweet spot'), S(4, 0.55, 'Recover')]), ...cool(5)] },
  { id: 'b-ss-2x20', name: 'Sweet Spot 2×20', cat: 'Sweet Spot', desc: 'Long sweet-spot blocks. Sit still and hold it.',
    steps: [...warm(10), S(20, 0.89, 'Sweet spot'), S(5, 0.55, 'Recover'), S(20, 0.91, 'Sweet spot'), ...cool(5)] },
  { id: 'b-ss-hitch-30', name: 'Rig Sweet Spot 30', cat: 'Sweet Spot', desc: 'Short enough for a hitch day. Works well on the BikeErg.',
    steps: [R(5, 0.5, 0.7, 'Warm-up'), ...rep(2, [S(8, 0.88, 'Sweet spot'), S(2, 0.55, 'Recover')]), S(5, 0.5, 'Cool-down')] },
  { id: 'b-thr-3x10', name: 'Threshold 3×10', cat: 'Threshold', desc: 'Right at FTP. Raises the ceiling for every other zone.',
    steps: [...warm(12), ...rep(3, [S(10, 1.0, 'Threshold'), S(5, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-ou-3x9', name: 'Over-Unders', cat: 'Threshold', desc: 'Surge above FTP, settle just below. Teaches you to clear fatigue under load.',
    steps: [...warm(10), ...rep(3, [...rep(3, [S(2, 0.95, 'Under'), S(1, 1.08, 'Over')]), S(5, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-vo2-5x3', name: 'VO2 5×3', cat: 'VO2 Max', desc: 'Hard 3-minute efforts. Breathing should be maxed by minute two.',
    steps: [...warm(12), ...rep(5, [S(3, 1.2, 'VO2'), S(3, 0.5, 'Recover')]), ...cool(5)] },
  { id: 'b-vo2-3030', name: '30/30s', cat: 'VO2 Max', desc: '3 sets of 8 × 30 s on / 30 s off. Hyrox-friendly repeatability.',
    steps: [...warm(10), ...rep(3, [...rep(8, [S(0.5, 1.3, 'On'), S(0.5, 0.5, 'Off')]), S(5, 0.5, 'Set break')]), ...cool(5)] },
  { id: 'b-hitch-vo2-25', name: 'Rig VO2 25', cat: 'VO2 Max', desc: 'Quick BikeErg session: 6 × 1 min hard. Fits between shift and sleep.',
    steps: [R(6, 0.5, 0.7, 'Warm-up'), ...rep(6, [S(1, 1.25, 'Hard'), S(1.5, 0.5, 'Easy')]), S(4, 0.5, 'Cool-down')] },
  { id: 'b-openers', name: 'Race Openers', cat: 'Tempo', desc: 'Day before a duathlon. Wakes the legs without tiring them.',
    steps: [...warm(10), ...rep(3, [S(1, 1.05, 'Opener'), S(2, 0.55, 'Easy')]), ...rep(3, [S(0.25, 1.4, 'Spin up'), S(1.75, 0.55, 'Easy')]), ...cool(5)] },
  { id: 'b-ramp', name: 'Ramp FTP Test', cat: 'Test', test: 'ramp',
    desc: 'Starts easy, adds 20 W every minute until you can’t hold it. FTP = 75% of your best minute. Tap End when you fail.',
    steps: [S(5, 0.5, 'Warm-up'), ...Array.from({ length: 30 }, (_, k) => ({ d: 60, w: 100 + 20 * k, label: `Ramp ${k + 1}` }))] },
];

const run = [
  { id: 'r-easy-40', name: 'Easy 40', cat: 'Endurance', desc: 'Conversational. Stryd Easy zone (65–80% CP).',
    steps: [...runWarm(5), S(30, 0.76, 'Easy'), ...runCool(5)] },
  { id: 'r-long-75', name: 'Long Run 75', cat: 'Endurance', desc: 'Distance builder. Stay patient at the end.',
    steps: [...runWarm(10), S(60, 0.77, 'Steady'), ...runCool(5)] },
  { id: 'r-mod-3x10', name: 'Moderate 3×10', cat: 'Tempo', desc: 'Stryd Moderate zone. Duathlon run-leg rhythm.',
    steps: [...runWarm(10), ...rep(3, [S(10, 0.86, 'Moderate'), S(2, 0.7, 'Easy')]), ...runCool(5)] },
  { id: 'r-thr-3x8', name: 'Threshold 3×8', cat: 'Threshold', desc: 'Right under CP. Comfortably hard, controlled breathing.',
    steps: [...runWarm(12), ...rep(3, [S(8, 0.97, 'Threshold'), S(2, 0.7, 'Easy')]), ...runCool(5)] },
  { id: 'r-cp-6x3', name: 'CP Intervals 6×3', cat: 'VO2 Max', desc: 'Stryd Interval zone (100–115% CP).',
    steps: [...runWarm(12), ...rep(6, [S(3, 1.06, 'Interval'), S(2, 0.65, 'Jog')]), ...runCool(5)] },
  { id: 'r-strides', name: 'Easy + Strides', cat: 'Recovery', desc: 'Easy run finished with 6 quick strides.',
    steps: [...runWarm(5), S(20, 0.75, 'Easy'), ...rep(6, [S(0.33, 1.2, 'Stride'), S(1, 0.65, 'Walk/Jog')]), ...runCool(3)] },
];

// ---------------------------------------------------------------- the rest of the ride catalog
// Dec 30 2026, Korey: "Need a lot more rides about 5x as much" and "do the research on most effective rides". What the trials say:
// • No interval length is clearly the best in trained cyclists (Norte 2024, meta-analysis): a spread of good rides, not ten copies of one.
// • Recreational cyclists, 7 weeks: 4×8 min gained 11%, 4×4, 4×16 and easy riding 4 to 6% (Seiler 2013, 35 riders).
// • 30/15s against 5-min efforts at the same effort: VO2max +8.7 vs +2.6% (Rønnestad 2015, 16 riders); 20-min power +4.7 vs −1.4% (2020, 18 elite).
// • Long threshold-type blocks (5–7 × 10–14 min): threshold power +4.5 vs +2.1% after short intervals (Rønnestad 2025, 22 riders).
// • Efforts of 4 min and longer beat sprints for time trials by about 2% (Rosenblat 2020, six studies); more sprints in a session add nothing
//   (Hutchinson 2026, 93 trials): sprint rides stay short.
// • Runners: riding instead of running did as well for running performance (Menges 2026, seven small trials). 5-min efforts on the bike took 64 s off
//   a 5K off the bike (Etxebarria 2014, 7 triathletes); six 10-s sprints with 30 s rest 3% off a 3K in two weeks (Kavaliauskas 2015).
// • Sprints inside easy rides: more aerobic enzymes, no faster time trial (Gunnarsson 2019, 13 men).
// • Changing the power inside an interval gives more time near VO2max in the session (Bossi 2020); nobody has shown more fitness from it.
// • Low cadence: no strong evidence (Hansen & Rønnestad 2017): one ride, and it says so.
// • Easy rides: about 52 min gets 80% of the gain; hard sessions get there in far less (Mattioni Maturana 2026).
// The trials rode as hard as each rider could hold: the shares of FTP here are Forge's own translation.
// `proof` = this very session was in a trial (one plain sentence, shown as "Why this workout"). Every ride lasts exactly `total` minutes:
// the warm-up takes what the work leaves, up to 15 min, and the rest is easy riding after it.
const sets = (n, work, rest) => Array.from({ length: n }, (_, i) => [...work.map((x) => ({ ...x })), ...(i < n - 1 ? [rest] : [])]).flat();
const mins = (steps) => steps.reduce((t, x) => t + x.d, 0) / 60;
const ride = (id, name, cat, total, work, desc, more = {}) => {
  const cl = total <= 30 ? 4 : 5, left = total - mins(work) - cl, wu = Math.min(15, left), pad = left - wu;
  return { id, name, cat, desc, ...more, steps: [...warm(wu), ...work, ...(pad > 0.01 ? [S(pad, 0.6, 'Easy')] : []), ...cool(cl)] };
};
const easy = (min) => S(min, 0.55, 'Recover');
bike.push(
  // Recovery
  ride('b-rec-20', 'Spin Out 20', 'Recovery', 20, [S(10, 0.5, 'Easy spin')], 'Twenty minutes of nothing hard. Better than sitting when the legs are heavy.'),
  ride('b-rec-30', 'Spin Out 30', 'Recovery', 30, [S(19, 0.52, 'Easy spin')], 'Half an hour easy. If it feels like training, turn it down.'),
  ride('b-rec-fast-35', 'Light and Fast 35', 'Recovery', 35, sets(5, [S(1, 0.55, 'Quick feet, 100+ rpm')], S(3, 0.5, 'Easy spin')), 'Easy watts with five quick-feet minutes. Loosens the legs without loading them.'),
  // Endurance
  ride('b-end-30', 'Steady 30', 'Endurance', 30, [S(20, 0.68, 'Endurance')], 'Zone 2 in half an hour, for the days when that is all there is.'),
  ride('b-end-45', 'Steady 45', 'Endurance', 45, [S(32, 0.68, 'Endurance')], 'Steady Zone 2. You should be able to talk the whole way.'),
  ride('b-end-cad-45', 'Cadence Steps 45', 'Endurance', 45, sets(2, [S(4, 0.66, '80 rpm'), S(4, 0.66, '90 rpm'), S(4, 0.66, '100 rpm')], S(4, 0.6, 'Your own cadence')), 'The same easy watts at three cadences. Smooth feet, quiet upper body.'),
  ride('b-end-prog-60', 'Progression 60', 'Endurance', 60, [S(15, 0.62, 'Easy'), S(15, 0.67, 'Endurance'), S(15, 0.73, 'Upper Zone 2')], 'Three steps up through Zone 2. The last one is work, but still steady.'),
  ride('b-end-spr-60', 'Steady with Sprints 60', 'Endurance', 60, sets(5, [S(0.5, 1.7, 'Sprint')], S(9, 0.66, 'Endurance')), 'An easy hour with a hard 30 seconds every ten minutes or so. The sprints are short on purpose: the ride stays easy.',
    { proof: 'Eight weeks of steady hours with a 30-second sprint every ten minutes built more aerobic enzymes in the legs than the same hours without (13 trained men). A 45-minute time trial improved no more for it, so take it as variety.' }),
  ride('b-end-roll-75', 'Rolling Hills 75', 'Endurance', 75, sets(6, [S(5, 0.73, 'Up')], S(5, 0.62, 'Down')), 'Zone 2 that rolls instead of sitting still. Goes by quicker than 75 minutes flat.'),
  ride('b-end-kick-90', 'Strong Finish 90', 'Endurance', 90, [S(55, 0.67, 'Endurance'), S(15, 0.82, 'Tempo')], 'An easy ride that ends with 15 minutes of tempo on tired legs. Good practice for the end of a race.'),
  ride('b-end-spr-90', 'Steady with Sprints 90', 'Endurance', 90, sets(3, [...sets(3, [S(0.5, 1.7, 'Sprint')], S(3.5, 0.55, 'Easy'))], S(12, 0.68, 'Endurance')), 'Zone 2 with three groups of three 30-second sprints.'),
  ride('b-end-120', 'Long Haul 120', 'Endurance', 120, [S(50, 0.66, 'Endurance'), S(5, 0.72, 'High cadence 95+'), S(45, 0.67, 'Endurance')], 'Two hours of Zone 2. Eat and drink from the first half hour.'),
  ride('b-end-150', 'Long Haul 150', 'Endurance', 150, [S(60, 0.66, 'Endurance'), S(10, 0.75, 'Upper Zone 2'), S(60, 0.66, 'Endurance')], 'Two and a half hours. The point is to still be steady in the last half hour.'),
  ride('b-end-180', 'Long Haul 180', 'Endurance', 180, [S(80, 0.65, 'Endurance'), S(10, 0.74, 'Upper Zone 2'), S(70, 0.65, 'Endurance')], 'Three hours. Save it for a free day at home.'),
  // Tempo
  ride('b-tmp-rig-30', 'Rig Tempo 30', 'Tempo', 30, sets(2, [S(9, 0.8, 'Tempo')], easy(2)), 'Two steady blocks in half an hour. Works well on the BikeErg.'),
  ride('b-tmp-1x30', 'Unbroken Tempo 1×30', 'Tempo', 45, [S(30, 0.79, 'Tempo')], 'One unbroken half hour. Find the rhythm and leave it alone.'),
  ride('b-tmp-build-45', 'Tempo Builder 45', 'Tempo', 45, [S(10, 0.77, 'Tempo'), S(10, 0.81, 'Tempo'), S(10, 0.86, 'Strong tempo')], 'Half an hour that gets a little harder every ten minutes.'),
  ride('b-tmp-3x10', 'Tempo 3×10', 'Tempo', 50, sets(3, [S(10, 0.82, 'Tempo')], easy(3)), 'Comfortably hard in short blocks. A good first tempo ride.'),
  ride('b-tmp-burst-60', 'Tempo with Bursts 60', 'Tempo', 60, sets(3, rep(4, [S(2.75, 0.8, 'Tempo'), S(0.25, 1.25, 'Burst')]), easy(4)), 'Tempo with a 15-second burst every three minutes, then straight back to the pace. That part is the training.'),
  ride('b-tmp-gear-60', 'Big Gear 5×6', 'Tempo', 60, sets(5, [S(6, 0.82, '60 rpm, big gear')], S(3, 0.55, 'Your own cadence')), 'Tempo at 60 rpm. The research on slow pedaling is mixed, so take it as variety, not as a shortcut. Skip it if your knees complain.'),
  ride('b-tmp-3x15', 'Tempo 3×15', 'Tempo', 70, sets(3, [S(15, 0.82, 'Tempo')], easy(4)), 'Forty-five minutes of steady pressure.'),
  ride('b-tmp-2x30', 'Tempo 2×30', 'Tempo', 80, sets(2, [S(30, 0.8, 'Tempo')], easy(5)), 'An hour of tempo with one break. Eat something at the break.'),
  ride('b-tmp-3x20', 'Tempo 3×20', 'Tempo', 85, sets(3, [S(20, 0.82, 'Tempo')], easy(5)), 'The long tempo ride. The third block shows what the first two cost.'),
  // Sweet spot
  ride('b-ss-rig-40', 'Rig Sweet Spot 40', 'Sweet Spot', 40, sets(3, [S(8, 0.9, 'Sweet spot')], easy(2)), 'Three blocks that fit between a shift and sleep.'),
  ride('b-ss-3x10', 'Sweet Spot 3×10', 'Sweet Spot', 50, sets(3, [S(10, 0.9, 'Sweet spot')], easy(3)), 'Half an hour just under threshold. Hard enough to count, easy enough to repeat this week.'),
  ride('b-ss-burst-55', 'Sweet Spot with Bursts 55', 'Sweet Spot', 55, sets(3, rep(5, [S(1.75, 0.89, 'Sweet spot'), S(0.25, 1.2, 'Burst')]), easy(4)), 'A 15-second burst every two minutes, then settle again without backing off.'),
  ride('b-ss-1x40', 'Unbroken Sweet Spot 1×40', 'Sweet Spot', 60, [S(40, 0.88, 'Sweet spot')], 'Forty minutes, no breaks. Start as if it were too easy.'),
  ride('b-ss-4x10', 'Sweet Spot 4×10', 'Sweet Spot', 65, sets(4, [S(10, 0.91, 'Sweet spot')], easy(3)), 'Forty minutes in four even blocks.'),
  ride('b-ss-ladder-65', 'Sweet Spot Ladder 65', 'Sweet Spot', 65, [S(6, 0.94, 'Sweet spot'), easy(3), S(10, 0.92, 'Sweet spot'), easy(3), S(14, 0.89, 'Sweet spot'), easy(3), S(10, 0.92, 'Sweet spot')], 'Six, ten, fourteen, ten minutes. The longer the block, the lower the watts.'),
  ride('b-ss-3x15', 'Sweet Spot 3×15', 'Sweet Spot', 70, sets(3, [S(15, 0.9, 'Sweet spot')], easy(4)), 'Forty-five minutes of sweet spot. The step between 3×10 and 3×20.'),
  ride('b-ss-5x10', 'Sweet Spot 5×10', 'Sweet Spot', 75, sets(5, [S(10, 0.92, 'Sweet spot')], easy(2.5)), 'Five long blocks that never go over the edge.',
    { proof: 'Blocks of 10 to 14 minutes at this kind of effort raised threshold power 4.5%, against 2.1% after short hard intervals (22 riders, one hard week of each).' }),
  ride('b-ss-2x30', 'Sweet Spot 2×30', 'Sweet Spot', 80, sets(2, [S(30, 0.88, 'Sweet spot')], easy(5)), 'An hour of work in two pieces. For when 2×20 has become normal.'),
  ride('b-ss-3x20', 'Sweet Spot 3×20', 'Sweet Spot', 85, sets(3, [S(20, 0.9, 'Sweet spot')], easy(5)), 'The full hour of sweet spot. A big ride: plan an easy day after it.'),
  ride('b-ss-4x16', 'The 4×16', 'Sweet Spot', 90, sets(4, [S(16, 0.93, 'Sweet spot')], easy(3)), 'Sixty-four minutes near the top of sweet spot. The longest hard ride in here.',
    { proof: 'One of the three rides in the trial that found 4×8 best. Seven weeks of this gained about 6%: half of what 4×8 did, with twice the hard minutes.' }),
  // Threshold
  ride('b-thr-rig-30', 'Rig Threshold 30', 'Threshold', 30, sets(3, [S(5, 0.98, 'Threshold')], easy(2)), 'Fifteen minutes at the edge in half an hour.'),
  ride('b-ou-rig-35', 'Rig Over-Unders 35', 'Threshold', 35, sets(2, rep(3, [S(2, 0.95, 'Under'), S(1, 1.08, 'Over')]), easy(3)), 'The short version: go over, then recover while still working.'),
  ride('b-thr-4x6', 'Threshold 4×6', 'Threshold', 50, sets(4, [S(6, 1.0, 'Threshold')], easy(3)), 'Right at FTP in pieces you can finish well.'),
  ride('b-thr-5x5', 'Threshold 5×5', 'Threshold', 50, sets(5, [S(5, 1.02, 'Threshold')], easy(2.5)), 'A touch over FTP with short rests. The fourth one is the ride.'),
  ride('b-thr-down-55', 'Threshold 12-10-8', 'Threshold', 55, [S(12, 0.96, 'Threshold'), easy(4), S(10, 1.0, 'Threshold'), easy(4), S(8, 1.04, 'Threshold')], 'Each block is shorter and harder than the one before. Finish faster than you started.'),
  ride('b-thr-4x8-1', 'First 4×8', 'Threshold', 60, sets(4, [S(8, 0.97, 'Threshold')], easy(3)), 'The same four blocks as The 4×8, just under FTP and with a minute more rest. The way in.'),
  ride('b-thr-4x8', 'The 4×8', 'Threshold', 55, sets(4, [S(8, 1.04, 'Just over threshold')], easy(2)), 'Four times eight minutes just over FTP with two minutes easy. Hold back in the first one.',
    { proof: 'The best of the lot in recreational riders: twice a week for seven weeks gained about 11%. Four times 4 minutes, four times 16 and easy riding alone gained 4 to 6% (35 riders, all going as hard as they could hold).' }),
  ride('b-thr-pyr-60', 'Threshold Pyramid 60', 'Threshold', 60, [S(4, 1.03, 'Threshold'), easy(3), S(6, 1.0, 'Threshold'), easy(3), S(8, 0.98, 'Threshold'), easy(3), S(6, 1.0, 'Threshold'), easy(3), S(4, 1.03, 'Threshold')], 'Four, six, eight, six, four minutes. The top is the longest, not the hardest.'),
  ride('b-thr-3x12', 'Threshold 3×12', 'Threshold', 65, sets(3, [S(12, 0.98, 'Threshold')], easy(5)), 'Thirty-six minutes at threshold. The step after 3×10.'),
  ride('b-ou-3x12', 'Over-Unders 3×12', 'Threshold', 65, sets(3, rep(4, [S(2, 0.95, 'Under'), S(1, 1.08, 'Over')]), easy(5)), 'Twelve-minute blocks that never settle. Hard, and worth it.'),
  ride('b-thr-2x20', 'Threshold 2×20', 'Threshold', 65, sets(2, [S(20, 0.96, 'Threshold')], easy(6)), 'The classic. Two honest twenties.'),
  ride('b-thr-4x10', 'Threshold 4×10', 'Threshold', 70, sets(4, [S(10, 0.99, 'Threshold')], easy(4)), 'Forty minutes at threshold. Only on good legs.'),
  // VO2 max
  ride('b-vo2-3015-30', 'Rig 30/15s 30', 'VO2 Max', 30, sets(2, rep(9, [S(0.5, 1.18, 'On'), S(0.25, 0.55, 'Off')]), S(3, 0.5, 'Set break')), 'Two short sets of 30 seconds on, 15 off. The rest is too short on purpose: that keeps your breathing high.',
    { proof: 'A shorter version of the 30/15 sessions that beat 5-minute intervals in trials from one Norwegian group. This short version was not tested itself.' }),
  ride('b-vo2-6x2', 'VO2 6×2', 'VO2 Max', 40, sets(6, [S(2, 1.18, 'VO2')], S(2, 0.5, 'Recover')), 'Two minutes hard, two easy. A way in to the longer ones.'),
  ride('b-vo2-4x3', 'VO2 4×3', 'VO2 Max', 40, sets(4, [S(3, 1.14, 'VO2')], S(3, 0.5, 'Recover')), 'Four three-minute efforts. The step before 5×3.'),
  ride('b-vo2-10x1', 'Ten by One', 'VO2 Max', 40, sets(10, [S(1, 1.2, 'Hard')], S(1, 0.5, 'Easy')), 'A minute on, a minute off, ten times. Simple and quick.'),
  ride('b-vo2-3015-2', '30/15s, 2 sets', 'VO2 Max', 45, sets(2, rep(13, [S(0.5, 1.18, 'On'), S(0.25, 0.55, 'Off')]), S(3, 0.5, 'Set break')), 'Thirteen times 30 on, 15 off, twice. The way up to three sets.',
    { proof: 'Two of the three sets from the trials where 30/15s beat 5-minute intervals.' }),
  ride('b-vo2-4020', '40/20s', 'VO2 Max', 45, sets(3, rep(7, [S(2 / 3, 1.18, 'On'), S(1 / 3, 0.5, 'Off')]), S(3, 0.5, 'Set break')), 'Three sets of seven: 40 seconds on, 20 off.'),
  ride('b-vo2-4x4', 'The 4×4', 'VO2 Max', 45, sets(4, [S(4, 1.1, 'VO2')], S(3, 0.5, 'Recover')), 'Four minutes hard, four times. By the end of each one you should not want to talk.',
    { proof: 'In recreational riders it gained about 5 to 6% in seven weeks: half of what 4×8 did, in half the hard minutes. The one to pick when time is short.' }),
  ride('b-vo2-fast-45', 'Fast Start 4×4', 'VO2 Max', 45, sets(4, [S(1, 1.25, 'Fast start'), S(1.5, 1.1, 'Settle'), S(1.5, 1.06, 'Hold')], S(3, 0.5, 'Recover')), 'Each four minutes starts hard and settles. Gets your breathing up sooner than an even pace.'),
  ride('b-vo2-ladder-50', 'VO2 Ladder 50', 'VO2 Max', 50, [S(1, 1.25, 'VO2'), S(1, 0.5, 'Recover'), S(2, 1.18, 'VO2'), S(2, 0.5, 'Recover'), S(3, 1.13, 'VO2'), S(3, 0.5, 'Recover'), S(4, 1.09, 'VO2'), S(3, 0.5, 'Recover'), S(3, 1.13, 'VO2'), S(3, 0.5, 'Recover'), S(2, 1.18, 'VO2')], 'One, two, three, four, three, two minutes. The shorter the step, the harder it is.'),
  ride('b-vo2-3015', '30/15s, 3 sets', 'VO2 Max', 55, sets(3, rep(13, [S(0.5, 1.18, 'On'), S(0.25, 0.55, 'Off')]), S(3, 0.5, 'Set break')), 'Three sets of 13 times 30 seconds on, 15 off. Pick watts you can still hold in the last set.',
    { proof: 'At the same effort this raised VO2 max 8.7%, against 2.6% for four times 5 minutes (16 trained riders, 10 weeks). In elite riders 20-minute power rose 4.7% in three weeks, against −1.4% with the 5-minute ones.' }),
  ride('b-vo2-surge-60', 'Surging 5×5', 'VO2 Max', 60, sets(5, [...rep(2, [S(0.5, 1.25, 'Surge'), S(1, 1.06, 'Settle')]), S(0.5, 1.25, 'Surge'), S(1.5, 1.0, 'Hold')], S(3, 0.5, 'Recover')), 'Five-minute efforts with three surges in each. Hard to pace alone, easy to follow on the screen.',
    { proof: 'Riders spent more of the session near their VO2 max with surges like these than at an even pace with the same average (14 riders). Whether that adds up to more fitness has not been tested.' }),
  ride('b-vo2-5x5', 'VO2 5×5', 'VO2 Max', 60, sets(5, [S(5, 1.07, 'VO2')], S(3, 0.5, 'Recover')), 'Twenty-five minutes over threshold. The big one: only fresh, and not next to a hard run.',
    { proof: 'Triathletes who did six sessions of 5-minute efforts on the bike ran their 5K off the bike about a minute faster (7 men). Those who did sprints instead did not clearly get faster. Small groups, so a hint, not proof.' }),
  // Anaerobic
  ride('b-ana-run-20', 'Runner’s Sprints 20', 'Anaerobic', 20, sets(6, [S(1 / 6, 1.8, 'Sprint')], S(0.5, 0.5, 'Easy')), 'Six 10-second sprints with only 30 seconds between them. The watts are the least you should do: go as hard as you can.',
    { proof: 'Two weeks of these took 3% off runners’ 3K time (32 runners in four groups, about 25 miles a week). Only the group with these short rests got clearly faster.' }),
  ride('b-ana-rig-25', 'Rig Sprints 25', 'Anaerobic', 25, sets(6, [S(1 / 3, 1.6, 'Sprint')], S(1.5, 0.5, 'Easy')), 'Six 20-second sprints. More of them would not add fitness, so stop there.'),
  ride('b-ana-2010-30', '20/10s', 'Anaerobic', 30, sets(2, rep(8, [S(1 / 3, 1.5, 'On'), S(1 / 6, 0.4, 'Off')]), S(4, 0.5, 'Set break')), 'Two rounds of eight times 20 seconds on, 10 off. Four minutes each, and they are long ones.'),
  ride('b-ana-30-45', 'Sprints 6×30 s', 'Anaerobic', 45, sets(6, [S(0.5, 1.7, 'Sprint')], S(4, 0.5, 'Easy')), 'Thirty seconds as hard as you can, four minutes to get over it. The watts are the least you should do.',
    { proof: 'Across 93 trials, sprint sessions like this raised VO2 max about 8% in untrained people. Doing more sprints in a session added nothing.' }),
  ride('b-ana-1min-50', 'One-Minute Repeats 50', 'Anaerobic', 50, sets(2, sets(4, [S(1, 1.35, 'Hard')], S(2, 0.55, 'Easy')), S(5, 0.5, 'Set break')), 'Two sets of four hard minutes with two easy between. Start the first one slower than you want to.'),
);

bike.forEach((w) => { w.sport = 'bike'; if (w.proof) w.why = w.proof; });
run.forEach((w) => (w.sport = 'run'));
export const LIBRARY = [...bike, ...run];

// Expand to absolute watts with start times.
export function compile(workout, ref) {
  let t = 0;
  const steps = workout.steps.map((s, i) => {
    const from = s.w ?? Math.round(s.p * ref);
    const to = s.w ?? Math.round((s.p2 ?? s.p) * ref);
    const st = { i, start: t, d: s.d, from, to, label: s.label || '', pct: s.w ? s.w / ref : s.p, pct2: s.w ? s.w / ref : (s.p2 ?? s.p) };
    t += s.d;
    return st;
  });
  return { steps, total: t };
}

export function targetAt(compiled, t) {
  const s = compiled.steps.find((x) => t >= x.start && t < x.start + x.d) || compiled.steps[compiled.steps.length - 1];
  const f = s.d ? Math.min(1, Math.max(0, (t - s.start) / s.d)) : 0;
  return { step: s, watts: Math.round(s.from + (s.to - s.from) * f) };
}

// Planned stress score and intensity factor (from the plan, not the ride).
// (Kept per workout and threshold: the strain suggestions look through every ride.)
const LOADS = new WeakMap();
export function plannedLoad(workout, ref = 250) {
  let m = LOADS.get(workout.steps); if (!m) LOADS.set(workout.steps, m = new Map());
  const k = `${ref}|${workout.test || ''}`; if (!m.has(k)) m.set(k, loadOf(workout, ref));
  return { ...m.get(k) };
}
function loadOf(workout, ref) {
  let sum4 = 0, secs = 0;
  // Ramp tests: assume you fail around 133% of FTP (the 1-minute step that sets 75% = FTP).
  const steps = workout.test === 'ramp'
    ? workout.steps.filter((s) => !s.w || s.w <= ref * 1.33)
    : workout.steps;
  // The average over 30 s, as a finished ride is counted (metrics.js normalizedPower): sprints and 30/15s came out up to 60% too high.
  const last = []; let roll = 0, n = 0;
  for (const s of steps) {
    for (let k = 0; k < s.d; k++) {
      const p = s.w ? s.w / ref : s.p + ((s.p2 ?? s.p) - s.p) * (k / s.d);
      const i = secs % 30; if (secs >= 30) roll -= last[i]; last[i] = p; roll += p; secs++;
      if (secs >= 30) { sum4 += (roll / 30) ** 4; n++; }
    }
  }
  const IF = n ? (sum4 / n) ** 0.25 : secs ? roll / secs : 0;
  return { IF, TSS: Math.round((secs * IF * IF) / 36), secs };
}

export function zoneColor(pct, sport = 'bike') {
  if (sport === 'run') {
    if (pct < 0.8) return 'var(--z2)';
    if (pct < 0.9) return 'var(--z3)';
    if (pct < 1.0) return 'var(--z4)';
    if (pct < 1.15) return 'var(--z5)';
    return 'var(--z6)';
  }
  if (pct < 0.56) return 'var(--z1)';
  if (pct < 0.76) return 'var(--z2)';
  if (pct < 0.91) return 'var(--z3)';
  if (pct < 1.06) return 'var(--z4)';
  if (pct < 1.21) return 'var(--z5)';
  return 'var(--z6)';
}

export const fmtDur = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
};
