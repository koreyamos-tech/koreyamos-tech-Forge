// node tests/cycling.test.mjs — adaptive cycling engine (levels, generator, progression, FTP detection, phases)
const R = new URL('../js/', import.meta.url).href;
const C = await import(R + 'cycling.js');
const { LIBRARY } = await import(R + 'workouts.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const DAY = 864e5, NOW = Date.parse('2026-12-16T12:00:00Z');
const byId = (id) => LIBRARY.find((w) => w.id === id);

// workout levels
ok(C.levelOf(byId('b-ss-2x20')) > C.levelOf(byId('b-ss-3x12')), 'Sweet Spot 2×20 rates harder than 3×12');
ok(C.levelOf(byId('b-end-90')) > C.levelOf(byId('b-end-60')), 'longer endurance rates harder');
ok(C.levelOf(byId('b-vo2-5x3')) > C.levelOf(byId('b-hitch-vo2-25')), 'VO2 5×3 rates harder than 6×1');
ok(C.zoneOf(byId('b-ramp')) === null && C.zoneOf(LIBRARY.find((w) => w.sport === 'run')) === null, 'ramp test and runs have no zone level');
ok(LIBRARY.filter((w) => w.sport === 'bike' && !w.test).every((w) => { const l = C.levelOf(w); return l >= 1 && l <= 10; }), 'every library ride scores 1–10');

// generator
let worst = 0;
for (const z of ['Tempo', 'Sweet Spot', 'Threshold', 'VO2 Max', 'Anaerobic']) for (const L of [2, 3, 4, 5]) for (const mins of [60, 75, 90]) {
  const g = C.generate(z, L, mins);
  const tot = g.steps.reduce((a, s) => a + s.d, 0) / 60;
  worst = Math.max(worst, Math.abs(g.level - L));
  if (Math.abs(tot - mins) > 0.6) ok(false, `${z} L${L} ${mins}' fills ${tot} min`);
}
ok(worst <= 0.6, `generated workouts land within 0.6 of the asked level at 60–90 min (worst ${worst.toFixed(1)})`);
const thr = C.generate('Threshold', 5, 75);
ok(thr.steps.every((s) => s.d > 0 && s.p >= 0.3 && s.p <= 1.6) && thr.name.startsWith('Threshold'), `generated Threshold L5 75′: ${thr.name}`);
const res = C.resolveGenerated('gen:Sweet Spot:auto:60', { 'Sweet Spot': { v: 4, at: NOW } });
ok(res && res.zone === 'Sweet Spot' && Math.abs(res.level - 4.5) <= 0.6, `auto level = productive (${res.level})`);
ok(C.resolveGenerated('gen:Nope:3:60') === null, 'unknown zone resolves to null');

// progression
let lv = { ...C.initLevels(), Threshold: { v: 3.5, at: NOW } };
let u = C.updateLevels(lv, { zone: 'Threshold', level: 4, rating: 'moderate', completed: true }, NOW);
ok(u.change.to === 4 && u.levels.Threshold.v === 4, `moderate at L4 → 4.0, at most +0.5 per ride (got ${u.change.to})`);
ok(u.levels['Sweet Spot'].v > 2 && u.levels['VO2 Max'].v > 2, 'neighbouring zones lift a little');
u = C.updateLevels(u.levels, { zone: 'Threshold', level: 4.5, rating: 'hard', completed: false }, NOW);
ok(u.change.to < 4 && u.change.to >= 3.5, `failed workout lowers the level, at most 0.5 (${u.change.to})`);
u = C.updateLevels(C.initLevels(), { zone: 'VO2 Max', level: 9, rating: 'easy', completed: true }, NOW);
ok(u.change.to === 2.5, `one ride can't jump more than 0.5 (${u.change.to})`);
const old = { Threshold: { v: 5, at: NOW - 6 * 7 * DAY } };
ok(C.currentLevels(old, NOW).Threshold === 4.6, 'levels fade ~0.1/week after 2 weeks off');
const adj = C.adjustForFtp({ Threshold: { v: 5, at: NOW } }, 250, 260, NOW);
ok(adj.Threshold.v === 4.2, `FTP +4% lowers levels by ~0.8 (${adj.Threshold.v})`);
const d = C.difficultyFor({ Threshold: { v: 3, at: NOW } }, byId('b-thr-3x10'));
ok(d && d.label === 'Productive', `Threshold 3×10 vs level 3 = ${d?.label} (${d?.d})`);

// FTP detection
const ride = (daysAgo, o) => ({ sport: 'bike', startedAt: NOW - daysAgo * DAY, ref: 250, summary: { compliance: 95, best1: 300, best5: 270, best20: 240 }, ...o });
ok(C.detectFtp([], 250, NOW).ready === false, 'no rides → no suggestion');
let f = C.detectFtp([ride(3, { zone: 'Threshold', level: 5, rating: 'easy' }), ride(7, { zone: 'VO2 Max', level: 5, rating: 'moderate' }), ride(10, { zone: 'Threshold', level: 4, rating: 'easy' })], 250, NOW);
ok(f.ready && f.change > 0 && f.change <= 15, `easy threshold work → FTP up (${f.ftp}, ${f.basis})`);
f = C.detectFtp([ride(3, { zone: 'Threshold', level: 5, rating: 'all-out', summary: { compliance: 60, best20: 200 } }), ride(6, { zone: 'Threshold', level: 5, rating: 'very-hard', summary: { compliance: 65, best20: 200 } })], 250, NOW);
ok(f.ready && f.change < 0 && f.ftp >= 235, `failed threshold work → FTP down, capped at 6% (${f.ftp})`);
f = C.detectFtp([ride(2, { test: 'ramp', summary: { best1: 360 } })], 250, NOW);
ok(f.ready && f.ftp === 270, `ramp test → 75% of best minute (${f.ftp})`);
f = C.detectFtp([ride(4, { summary: { best20: 290, compliance: 90 } })], 250, NOW);
ok(f.ready && f.ftp === 265 && /20-minute/.test(f.basis), `a big 20-minute effort raises the floor (${f.ftp}: ${f.basis})`);
f = C.detectFtp([ride(80, { zone: 'Threshold', level: 5, rating: 'easy' })], 250, NOW);
ok(!f.ready, 'rides older than 8 weeks are ignored');

// phases
ok(C.phaseOn('2027-05-01', { event: '2027-05-01' }).phase === 'Race week', 'race week');
ok(C.phaseOn('2027-04-10', { event: '2027-05-01' }).phase === 'Specialty', '3 weeks out = Specialty');
ok(C.phaseOn('2027-02-27', { event: '2027-05-01' }).phase === 'Build', '9 weeks out = Build');
ok(C.phaseOn('2026-12-19', { event: '2027-05-01' }).phase === 'Base', '19 weeks out = Base');
const weeks = Array.from({ length: 12 }, (_, i) => C.phaseOn(new Date(Date.parse('2027-01-04') + i * 7 * DAY).toISOString().slice(0, 10), {}));
ok(weeks.filter((w) => w.recovery).length === 3, 'rolling cycle has a recovery week every 4th week');
ok(C.qualityZone('2027-01-25', {}, 0) === 'Endurance', 'recovery week quality day turns into Endurance');
