// node tests/progress.test.mjs — Progress tab maths: training load, lift records, weekly volume, cardio trends.
import * as G from '../js/progress.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const DAY = 864e5, now = Date.parse('2026-12-18T12:00:00');
const iso = (t) => new Date(t).toISOString().slice(0, 10);

// Load: 60 a day for 120 days → fitness ≈ 60·(1−e^(−120/42)) ≈ 57, fatigue ≈ 60, form ≈ −3. Then 10 days off.
const loads = {};
for (let i = 130; i >= 11; i--) loads[iso(now - i * DAY)] = 60;
const p = G.pmc(loads, { days: 90, now });
const mid = p.find((d) => d.date === iso(now - 11 * DAY)), last = p[p.length - 1];
console.log('  steady:', mid, ' after 10 days off:', last);
ok(p.length === 90, '90 days of points');
ok(mid.ctl > 50 && mid.ctl < 60 && mid.atl > 58 && mid.tsb < 0, 'steady training: fitness ~57, fatigue ~60, form slightly negative');
ok(last.atl < 15 && last.ctl > 40 && last.tsb > 20, 'rest: fatigue drops fast, fitness slowly, form turns positive');
ok(G.formWord(20).k === 'fresh' && G.formWord(-20).k === 'build' && G.formWord(0).k === 'neutral', 'form in words');

// Lifts: back squat 3 sessions, heavier each time; a rep PR; bench once.
const sess = (d, sets) => ({ id: 'g' + d, startedAt: now - d * DAY, blocks: [{ items: sets.map(([ex, w, reps]) => ({ ex, done: [{ w, reps, rating: 'right' }] })) }] });
const sessions = [
  sess(30, [['bb-back-squat', 135, 5], ['db-bench', 40, 10]]),
  sess(20, [['bb-back-squat', 145, 5]]),
  sess(10, [['bb-back-squat', 145, 7]]),
  sess(3, [['bb-back-squat', 155, 5], ['db-bench', 40, 12]]),
];
const L = G.liftStats(sessions, 190, now);
const sq = L.lifts.find((x) => x.id === 'bb-back-squat');
console.log('  squat:', { best: Math.round(sq.best.e), heavy: sq.heavy, change: sq.change, prs: sq.prs.map((x) => x.text) });
ok(sq && sq.sessions === 4 && sq.heavy.w === 155 && Math.round(sq.best.e) === Math.round(155 * (1 + 5 / 30)), 'squat records: heaviest 155, best est. max from 155×5');
ok(sq.prs.length === 3 && sq.change > 0, 'a PR each time after the first, gain since the start');
ok(L.main[0].id === 'bb-back-squat', 'main lift chart starts with the squat');
ok(L.recentPRs.some((x) => x.name.includes('bench') || x.id === 'db-bench'), 'bench rep PR (12 at 40 lb) is a recent PR');

// A session that beats the record several times lists one record with its best set, not the first one past it;
// a lift's first session (rising sets) sets the baseline without records.
const multi = (d, ex, sets) => ({ id: 'm' + d, startedAt: now - d * DAY, blocks: [{ items: [{ ex, done: sets.map(([w, reps]) => ({ w, reps, rating: 'right' })) }] }] });
const L2 = G.liftStats([multi(9, 'bb-back-squat', [[135, 5]]), multi(2, 'bb-back-squat', [[140, 5], [150, 5], [160, 5]]), multi(5, 'bb-deadlift', [[95, 5], [105, 5], [115, 5]])], 190, now);
const sq2 = L2.lifts.find((x) => x.id === 'bb-back-squat'), dl2 = L2.lifts.find((x) => x.id === 'bb-deadlift');
console.log('  one session, three heavier sets:', sq2.prs.map((x) => x.text), ' first session:', dl2?.prs.map((x) => x.text));
ok(sq2.prs.length === 1 && sq2.prs[0].text === 'est. max 187 lb' && sq2.prs[0].from === 158, 'the record shows the session’s best (est. max 187, was 158) — one line per session');
ok(dl2 && dl2.prs.length === 0, 'first session of a lift sets the baseline — no records');

// Weekly volume: gym + Tonal.
const vol = G.weeklyVolume({ gym: [{ startedAt: now - 2 * DAY, summary: { volume: 8000 } }], tonal: [{ start: new Date(now - 9 * DAY).toISOString(), volumeLb: 12000 }] }, { weeks: 4, now });
console.log('  volume:', vol);
ok(vol.length === 4 && vol.reduce((a, w) => a + w.gym, 0) === 8000 && vol.reduce((a, w) => a + w.tonal, 0) === 12000, 'weekly volume counts gym and Tonal');

// Cardio.
const ftp = G.thresholdSeries([{ at: now - 60 * DAY, ftp: 180 }, { at: now - 20 * DAY, ftp: 190 }], 'ftp', 195, now);
ok(ftp.length === 3 && ftp[2].v === 195, 'FTP series ends at today’s FTP');
const acts = [
  { sport: 'bike', startedAt: now - 70 * DAY, summary: { secs: 3600, np: 170 } },
  { sport: 'bike', startedAt: now - 5 * DAY, summary: { secs: 3600, np: 182 } },
  { sport: 'bike', startedAt: now - 4 * DAY, summary: { secs: 600, np: 260 } },
  { sport: 'run', startedAt: now - 70 * DAY, summary: { secs: 2400, avgPower: 190, avgHr: 155 } },
  { sport: 'run', startedAt: now - 5 * DAY, summary: { secs: 2400, avgPower: 195, avgHr: 150 } },
];
const m = G.monthlyCardio(acts, { months: 4, now });
console.log('  months:', m.map((x) => `${x.label} ride ${x.ride} runEf ${x.runEf}`).join(' | '));
ok(m.at(-1).ride === 182 && m.at(-1).runEf === 1.3, 'this month: best 20+ min ride 182 W (10-min effort ignored), run 1.30 W/bpm');
// Kept history: inside the fetched window the fresh value wins (a deleted workout drops out); older days keep the
// larger; a day only in the kept record survives the 63-day fetch.
const km = G.mergeKept({ '2026-09-01': 50, '2026-12-10': 40, '2026-10-01': 10 }, { '2026-12-10': 0, '2026-12-12': 30, '2026-10-01': 25 }, { cutoff: now - 40 * DAY, now });
ok(km.all['2026-09-01'] === 50 && km.all['2026-10-01'] === 25 && !km.all['2026-12-10'] && km.all['2026-12-12'] === 30 && km.since === '2026-09-01', 'kept history: old days kept, window days follow the fresh data');
const mm = G.mergeKept({ '2026-08': { ride: 210, rideN: 3, runEf: 1.2, runN: 4, hrs: 20 } }, { '2026-08': { ride: 190, rideN: 1, runEf: 1.4, runN: 1, hrs: 3 } }, { cutoff: now - 40 * DAY, now, period: 'month', combine: G.combineMonth });
ok(mm.all['2026-08'].ride === 210 && mm.all['2026-08'].runEf === 1.2, 'a month partly out of the fetch keeps its fuller record');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
