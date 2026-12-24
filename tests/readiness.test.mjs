// Readiness follows the shift's wake time: nights after 4:30 pm, days after 4:30 am, home once the sleep is in.
import * as R from '../js/readiness.js';
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const pad = (n) => String(n).padStart(2, '0');
const day = (i) => { const d = new Date(2026, 11, 1 + i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// 40 full days (Dec 1 … Jan 9), varied a little.
const rows = Array.from({ length: 40 }, (_, i) => ({ date: day(i), hrv: 50 + (i % 5) * 2, rhr: 52 + (i % 3), sleep: 7 + (i % 4) * 0.2, wake: 390, resp: 14.5 }));
const at = (s) => new Date(s);
const body = (extra = []) => ({ readiness: { score: 1, status: 'red', label: 'relay' }, days: [...rows, ...extra] });

// Home: once today's sleep is in, it's today's; before, yesterday's — never a sleepless partial row.
const full10 = { date: '2027-01-10', hrv: 58, rhr: 51, sleep: 7.8, wake: 400, resp: 14.4 };
const part10 = { date: '2027-01-10', hrv: 20, rhr: 70 };   // HRV from the evening only — no sleep yet
let r = R.pickReadiness(body([full10]), { now: at('2027-01-10T07:10'), mode: 'home' });
ok(r.from === '2027-01-10' && !r.noSleep, 'home: today once the sleep has synced');
r = R.pickReadiness(body([part10]), { now: at('2027-01-10T05:00'), mode: 'home' });
ok(r.from === '2027-01-09' && r.pending && /isn't in yet/.test(r.note), `home 5 am, sleep not in yet: yesterday's stands (${r.note})`);
r = R.pickReadiness(body(), { now: at('2027-01-10T00:30'), mode: 'home' });
ok(r.from === '2027-01-09' && !r.none, 'home just after midnight: yesterday\'s, not "no data"');
r = R.pickReadiness(body([part10]), { now: at('2027-01-10T10:30'), mode: 'home' });
ok(r.from === '2027-01-10' && r.noSleep && /No sleep recorded last night — from your HRV and resting heart rate only/.test(r.note) && !r.reasons.some((x) => /^Sleep/.test(x)), `home, sleep not read: today's HRV + resting HR (${r.note})`);
ok(r.score < R.pickReadiness(body([full10]), { now: at('2027-01-10T07:10'), mode: 'home' }).score && r.score >= 40, `low HRV / high resting HR lower the score without sleep, but not into easy-only territory (${r.score})`);
ok(r.score !== 12, 'the relay\'s own pick is replaced');
r = R.pickReadiness(body(), { now: at('2027-01-10T10:30'), mode: 'home' });
ok(r.none && r.score == null && r.status === 'none', 'home, nothing at all for today: no score (Today offers Easy / Normal / Hard)');

// Offshore nights: wake 4:30 pm.
const n10 = { date: '2027-01-10', hrv: 49, rhr: 55, sleep: 7.1, wake: 990, resp: 14.6 };
r = R.pickReadiness(body([n10]), { now: at('2027-01-10T14:00'), mode: 'nights' });
ok(r.from === '2027-01-09' && !r.noSleep && /next after 4:30 PM \(night shift\)/.test(r.note), `nights before 4:30 pm: the previous sleep (${r.note})`);
r = R.pickReadiness(body([n10]), { now: at('2027-01-10T16:45'), mode: 'nights' });
ok(r.from === '2027-01-10' && /ended today 4:30 PM/.test(r.note), `nights after 4:30 pm: today's day sleep (${r.note})`);
r = R.pickReadiness(body([n10, { date: '2027-01-11', hrv: 30 }]), { now: at('2027-01-11T02:00'), mode: 'nights' });
ok(r.from === '2027-01-10' && !r.noSleep, 'nights at 2 am: still the sleep that ended 4:30 pm yesterday');
r = R.pickReadiness(body(), { now: at('2027-01-10T17:00'), mode: 'nights' });
ok(r.none && /Nothing from the sleep that ends 4:30 PM yet/.test(r.note), `nights: day sleep not synced yet says so (${r.note})`);
// Sleep that ran past 6 pm is filed under the next day with a negative wake — still today's.
r = R.pickReadiness(body([{ date: '2027-01-11', hrv: 50, rhr: 53, sleep: 7, wake: -330 }]), { now: at('2027-01-10T19:00'), mode: 'nights' });
ok(r.from === '2027-01-11' && !r.noSleep && /ended today 6:30 PM/.test(r.note), `a sleep ending 6:30 pm counts for today (${r.note})`);

// Yesterday evening's sleep (filed under today, negative wake) is not today's day sleep.
r = R.pickReadiness(body([{ date: '2027-01-10', hrv: 50, rhr: 53, sleep: 7, wake: -350 }]), { now: at('2027-01-10T17:00'), mode: 'nights' });
ok(r.from !== '2027-01-10' || r.noSleep || r.none, `a sleep that ended yesterday 6:10 pm isn't today's (${r.note})`);
ok(r.none || r.noSleep, 'so it counts as not synced yet (keeps re-syncing)');
// Offshore days: wake 4:30 am.
const d10 = { ...full10, wake: 270 };
ok(R.pickReadiness(body([d10]), { now: at('2027-01-10T04:00'), mode: 'days' }).from === '2027-01-09', 'days before 4:30 am: last night\'s not read yet');
ok(R.pickReadiness(body([d10]), { now: at('2027-01-10T04:40'), mode: 'days' }).from === '2027-01-10', 'days after 4:30 am: last night\'s');
// His own wake time.
ok(R.pickReadiness(body([d10]), { now: at('2027-01-10T04:40'), mode: 'days', wake: { days: '05:15' } }).from === '2027-01-09', 'wake time can be changed');
ok(R.gateFor('home') === null && R.gateFor('nights') === '16:30' && R.gateFor('days', { days: 'bad' }) === '04:30', 'gates');
// No days list (old relay): the relay's own answer.
ok(R.pickReadiness({ readiness: { score: 61 } }, { mode: 'home' }).score === 61, 'falls back to the relay\'s readiness');

// Same score as the relay.
{
  const src = readFileSync(new URL('../relay/worker.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function scoreDay('), src.indexOf('function readiness('));
  const helpers = `const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
    const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) || 0; };
    const clampN = (x, a, b) => Math.max(a, Math.min(b, x)); const vals = (rows, k) => rows.map((r) => r[k]).filter((x) => x != null);
    const r2 = (x) => Math.round(x * 100) / 100;`;
  const relayScore = new Function(`${helpers}\n${fn}\nreturn scoreDay;`)();
  const all = [...rows, n10];
  let same = true;
  for (let i = 0; i < all.length; i++) if (JSON.stringify(relayScore(all, i, true)) !== JSON.stringify(R.scoreDay(all, i, true))) same = false;
  ok(same, 'scoreDay matches the relay\'s');
}
// Sleep in the score: last night (naps included) and the 7-day average, short nights keep costing, very short ones cap it.
{
  const good = { hrv: 62, rhr: 50, resp: 14.5, wake: 390 };   // HRV and resting HR both better than usual
  const sc = (sleep, { nap = 0, week = 7.3, body = good } = {}) => {
    const l = rows.map((r, i) => (i >= rows.length - 6 ? { ...r, sleep: week } : r));
    return R.scoreDay([...l, { date: '2027-01-10', ...body, sleep, nap }], l.length, true);
  };
  const avg = { hrv: 54, rhr: 53, resp: 14.5, wake: 390 };
  ok(sc(7.5).status === 'green', `good body, 7.5 h: green (${sc(7.5).score})`);
  ok(sc(7.5).score > sc(6.5).score && sc(6.5).score > sc(5.6).score && sc(5, { body: avg }).score > sc(4.1, { body: avg }).score, `each short night costs, also under 5 h (${[7.5, 6.5, 5.6].map((h) => sc(h).score)} / ${[5, 4.1].map((h) => sc(h, { body: avg }).score)})`);
  ok(sc(7.5).score > sc(7.5, { week: 5.8 }).score, `a short week costs after one good night (${sc(7.5).score} → ${sc(7.5, { week: 5.8 }).score})`);
  ok(sc(4.6).score === 62 && sc(4.6).status === 'amber' && sc(4.6).reasons.some((x) => /Only 4\.6 h of sleep/.test(x)), `under 5.5 h: never green, and says so (${sc(4.6).score})`);
  const steps = Array.from({ length: 61 }, (_, i) => sc(2 + i / 10).score);
  ok(steps.every((x, i) => !i || (x >= steps[i - 1] && x - steps[i - 1] <= 4)), `more sleep never scores lower, and 6 min never swings it by more than 4 (${steps.filter((_, i) => i % 10 === 0)})`);
  ok(sc(3.5, { nap: 0.5 }).status === 'red', 'a half-hour nap doesn’t turn a 3.5 h night amber');
  ok(sc(3.5).score <= 54 && sc(3.5).status === 'red', `under 4 h: red (${sc(3.5).score})`);
  ok(sc(6.2, { week: 5 }).status !== 'green' && sc(6.2, { week: 5 }).reasons.some((x) => /Averaging 5\.2 h/.test(x)), 'a week averaging under 5.5 h: never green');
  ok(sc(4.6, { nap: 1.5 }).score > 74 && sc(4.6, { nap: 1.5 }).reasons.some((x) => /4\.6 h \+ 1\.5 h nap/.test(x)), `a nap counts (${sc(4.6, { nap: 1.5 }).score})`);
}
// The relay keeps the day's other sleep (naps, split day sleep) as nap hours.
{
  const src = readFileSync(new URL('../relay/worker.js', import.meta.url), 'utf8');
  const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  const nights = new Function(`const HOUR = 3600e3; const r2 = (x) => Math.round(x * 100) / 100; ${cut('const dayKey', '\n')}\n${cut('const nightKey', '\n')}\n${cut('const ASLEEP', '\n')}\n${cut('function unionMs', '// Sleep segments')}\n${cut('function sleepNights', '// Health Auto Export')}\nreturn sleepNights;`)();
  const t = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m);
  const n = nights([{ s: t(22, 23), e: t(23, 5), stage: 'core' }, { s: t(23, 13), e: t(23, 14, 15), stage: 'core' }, { s: t(23, 16, 30), e: t(23, 16, 40), stage: 'core' }]);
  ok(n['2026-12-23']?.sleep === 6 && n['2026-12-23'].nap === 1.25 && n['2026-12-23'].wake === 300, `nap kept beside the main sleep, a 10-min doze ignored (${JSON.stringify(n['2026-12-23'] && { s: n['2026-12-23'].sleep, nap: n['2026-12-23'].nap })})`);
  const s = nights([{ s: t(23, 8), e: t(23, 12), stage: 'core' }, { s: t(23, 14, 30), e: t(23, 16, 30), stage: 'core' }]);
  ok(s['2026-12-23']?.sleep === 4 && s['2026-12-23'].nap === 2, 'night shift: a split day sleep adds up');
  ok(nights([{ s: t(22, 23), e: t(23, 6), stage: 'core' }])['2026-12-23'].nap === 0, 'no nap: 0, so an old one is cleared');
  // A day sleep (12 – 7 pm) and the next night (1 – 8 am) are two nights, not a night with a 4 h nap; one sleep across
  // 6 pm stays whole.
  const two = nights([{ s: t(22, 12), e: t(22, 15), stage: 'core' }, { s: t(22, 15), e: t(22, 19), stage: 'core' }, { s: t(23, 1), e: t(23, 8), stage: 'core' }]);
  ok(two['2026-12-22']?.sleep === 7 && two['2026-12-23']?.sleep === 7 && !two['2026-12-23'].nap, `a day sleep past 6 pm, then the next night: each its own day (${JSON.stringify(Object.fromEntries(Object.entries(two).map(([k, v]) => [k, [v.sleep, v.nap]])))})`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
if (fails) process.exit(1);
