// Which sleep today's readiness comes from, and its score (pure; node tests/readiness.test.mjs).
// Korey: "Recovery score needs to come from Apple's scheduled sleep schedule when sleep ends. Offshore nights
// shouldn't be read until 4:30 pm and offshore days at 4:30 am and at home whenever I wake up in the morning."
// Apple doesn't let apps read the Sleep Schedule itself, so the wake times are his (Settings → Apple Health).
// Before the wake time the reading is the last sleep (on nights at 2 am: the one that ended 4:30 pm yesterday). Korey:
// "if sleep isn't read just use health readings" — a day with HRV / resting HR but no sleep is scored on those; a day
// with nothing at all has no score (status 'none') and Today offers Easy / Normal / Hard as an option.
// scoreDay is the relay's (relay/worker.js) — keep the two the same.

export const DEFAULT_WAKE = { nights: '16:30', days: '04:30' };
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
const mins = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : null; };
export const gateFor = (mode, wake = {}) => (mode === 'nights' || mode === 'days' ? (mins(wake[mode]) != null ? wake[mode] : DEFAULT_WAKE[mode]) : null);
export const fmtClock = (hhmm) => { const m = mins(hhmm); const h = Math.floor(m / 60), mm = m % 60; return `${h % 12 || 12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`; };
const hasSleep = (r) => r && r.sleep != null;

// The day whose sleep counts now: today once the wake time has passed (home: no gate — once the sleep is in).
export function targetDay(now, gate) {
  const today = iso(now);
  if (!gate) return today;
  return now.getHours() * 60 + now.getMinutes() >= mins(gate) ? today : addDays(today, -1);
}

// body = the relay's /readiness answer ({ readiness, days }); mode = 'home' | 'days' | 'nights' for today.
export function pickReadiness(body, { now = new Date(), mode = 'home', wake = {} } = {}) {
  const rows = [...(body?.days || [])].filter((r) => r?.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!rows.length) return body?.readiness || null;
  const gate = gateFor(mode, wake);
  const T = targetDay(now, gate);
  const today = iso(now), h = now.getHours();
  // Home has no set wake time: until this morning's sleep is in (and before 10 am) yesterday's reading stands.
  const homeWait = !gate && h < 10;
  return pickFor(rows, T, { now, gate, mode, homeWait, today });
}

// A sleep's own day: the relay files a sleep that ended after 6 pm under the next day, with a negative wake.
const sleepDate = (r) => (r.wake != null && r.wake < 0 ? addDays(r.date, -1) : r.date);
function pickFor(rows, T, { now, gate, mode, homeWait, today }) {
  const shift = mode === 'nights' ? 'night shift' : mode === 'days' ? 'day shift' : '';
  const day = (d) => (d === today ? 'today' : d === addDays(today, -1) ? 'yesterday' : new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: 'short' }));
  let idx = rows.findIndex((r) => hasSleep(r) && sleepDate(r) === T);
  let noSleep = false, pending = false;
  if (idx < 0 && homeWait) {
    // Not up yet / sleep not synced: yesterday's reading, and keep checking.
    const prev = pickFor(rows, addDays(T, -1), { now, gate, mode, homeWait: false, today });
    if (prev && !prev.none) return { ...prev, pending: true, target: T, note: `Today's sleep isn't in yet — showing ${day(prev.from)}'s` };
    pending = true;
  }
  if (idx < 0) {
    // Korey: "if sleep isn't read just use health readings" — that day's HRV / resting HR without sleep.
    idx = rows.findIndex((r) => r.date === T && !hasSleep(r) && (r.hrv != null || r.rhr != null));
    noSleep = idx >= 0;
  }
  if (idx < 0) {
    return { date: T, score: null, status: 'none', none: true, pending, label: 'No Apple Health data for today yet', reasons: [], target: T, gate, mode,
      note: `Nothing from ${gate ? `the sleep that ends ${fmtClock(gate)}` : "last night's sleep"} yet — sync Apple Health, or pick how hard to go on Today` };
  }
  const row = rows[idx];
  let s = scoreDay(rows, idx, true);
  // Awake readings against an asleep baseline read low: without sleep the score can't, on its own, turn sessions
  // into easy ones (illness warning signs still can).
  if (noSleep && s.score != null && !s.ill) {
    const score = Math.max(40, Math.min(85, s.score));
    const status = score >= 75 ? 'green' : score >= 55 ? 'amber' : 'red';
    s = { ...s, score, status, label: { green: 'Primed — a good day for hard intervals', amber: 'Normal — train as planned', red: 'Run down — keep it easy or rest' }[status] };
  }
  const ended = row.wake != null ? ` ${fmtClock(`${Math.floor(((row.wake % 1440) + 1440) % 1440 / 60)}:${pad(((row.wake % 60) + 60) % 60)}`)}` : '';
  let note = noSleep ? `No sleep recorded ${T === today ? 'last night' : `for ${day(T)}`} — from your HRV and resting heart rate only (less certain)` : `From the sleep that ended ${day(sleepDate(row))}${ended}`;
  if (gate && T !== today) note += ` · next after ${fmtClock(gate)} (${shift})`;
  return { ...s, today: row, from: row.date, target: T, noSleep, gate, mode, note, stale: false };
}

// ---------------------------------------------------------------- the score (same as the relay's scoreDay)
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))) || 0; };
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
const vals = (rows, k) => rows.map((r) => r[k]).filter((x) => x != null);
const r2 = (x) => Math.round(x * 100) / 100;

export function scoreDay(rows, i, withReasons) {
  const t = rows[i];
  const base = rows.slice(Math.max(0, i - 30), i);
  const hrvB = vals(base, 'hrv'), rhrB = vals(base, 'rhr'), respB = vals(base, 'resp'), tempB = vals(base, 'temp');
  const parts = [], reasons = [], flags = [];
  let cap = null;
  if (t.hrv != null && hrvB.length >= 5) {
    const l = hrvB.map(Math.log); const z = clampN((Math.log(t.hrv) - mean(l)) / Math.max(sd(l), 0.08), -2.5, 2.5);
    const usual = Math.round(Math.exp(mean(l)));
    parts.push([0.45, z]); reasons.push(`HRV ${Math.round(t.hrv)} ms vs your usual ${usual} (${t.hrv >= usual ? '+' : ''}${Math.round((t.hrv / usual - 1) * 100)}%)`);
  }
  if (t.rhr != null && rhrB.length >= 5) {
    const m = mean(rhrB); const z = clampN(-(t.rhr - m) / Math.max(sd(rhrB), 1.5), -2.5, 2.5);
    const dlt = t.rhr - Math.round(m);
    parts.push([0.3, z]); reasons.push(`Resting HR ${t.rhr} vs your usual ${Math.round(m)} (${dlt >= 0 ? '+' : ''}${dlt})`);
    if (t.rhr - m >= 5) flags.push('resting HR up');
  }
  if (t.sleep != null) {
    // Sleep: last night (naps and split sleep included) two thirds, the 7-day average one third — short nights add up,
    // and one good night doesn't clear them. Measured against 7.5 h, with no floor until about 3.5 h.
    const nap = t.nap || 0, h = t.sleep + nap;
    const wk = rows.slice(Math.max(0, i - 6), i + 1).filter((r) => r.sleep != null).map((r) => r.sleep + (r.nap || 0));
    const avg = wk.length >= 4 ? mean(wk) : null, off = (x, lo) => clampN(x - 7.5, lo, 1.5);
    parts.push([0.25, avg == null ? off(h, -4) : 0.65 * off(h, -4) + 0.35 * off(avg, -3)]);
    reasons.push(`Sleep ${t.sleep.toFixed(1)} h${nap >= 0.3 ? ` + ${nap.toFixed(1)} h nap` : ''}${avg != null ? ` (7-day average ${avg.toFixed(1)} h)` : ''}`);
    // A very short night caps the score: a good HRV can't make up for it (endurance and intervals drop about 6% on
    // average after 6 h or less). The cap slides — 54 up to 4 h, 74 at 5.5 h, gone by 7 h — so a few minutes or a short
    // nap never swings the day. Amber still trains as planned, red gets a version he can finish.
    const night = h < 5.5 ? 54 + (20 * Math.max(0, h - 4)) / 1.5 : 74 + (26 * (h - 5.5)) / 1.5, week = avg == null ? 100 : avg < 5.5 ? 74 : 74 + 26 * (avg - 5.5);
    const what = avg == null || night <= week ? `Only ${h.toFixed(1)} h of sleep` : `Averaging ${avg.toFixed(1)} h of sleep this week`, at = Math.round(Math.min(night, week));
    cap = [at, `${what} — ${at < 55 ? 'hard sessions drop to a version you can finish' : at < 75 ? `train as planned, but no extra push ${night <= week ? 'today' : 'until you catch up'}` : 'that holds the score down a little'}`];
  }
  if (!parts.length) return { date: t.date, score: null, status: 'building', label: `Building your baseline (${hrvB.length}/5 days of HRV)`, reasons };
  const w = parts.reduce((a, [wt]) => a + wt, 0);
  const z = parts.reduce((a, [wt, zz]) => a + wt * zz, 0) / w;
  let score = 70 + 15 * z;
  if (t.resp != null && respB.length >= 5) {
    const m = mean(respB), dev = t.resp - m, zz = dev / Math.max(sd(respB), 0.4);
    if (zz > 1) { score -= Math.min(12, (zz - 1) * 6); reasons.push(`Breathing rate ${t.resp} vs your usual ${m.toFixed(1)} — elevated`); }
    if (dev >= 1) flags.push('breathing rate up');
  }
  let tempDev = null;
  if (t.temp != null && tempB.length >= 5) {
    tempDev = t.temp - mean(tempB);
    if (Math.abs(tempDev) >= 0.3) reasons.push(`Wrist temperature ${tempDev > 0 ? '+' : ''}${(tempDev * 1.8).toFixed(1)} °F vs your usual`);
    if (tempDev >= 0.5) flags.push('wrist temperature up');
  }
  const wkH = vals(rows.slice(Math.max(0, i - 6), i + 1), 'hrv');
  if (wkH.length >= 4 && hrvB.length >= 14) {
    const pct = Math.round((Math.exp(mean(wkH.map(Math.log)) - mean(hrvB.map(Math.log))) - 1) * 100);
    if (Math.abs(pct) >= 5) reasons.push(pct < 0 ? `HRV trend down ${-pct}% this week — fatigue may be building` : `HRV trend up ${pct}% this week — you’re absorbing training well`);
  }
  score = Math.round(clampN(score, 0, 100));
  if (cap && score > cap[0]) { score = cap[0]; reasons.unshift(cap[1]); }
  let status = score >= 75 ? 'green' : score >= 55 ? 'amber' : 'red';
  let label = { green: 'Primed — a good day for hard intervals', amber: 'Normal — train as planned', red: 'Run down — keep it easy or rest' }[status];
  const ill = flags.length >= 2;
  if (ill) { score = Math.min(score, 45); status = 'red'; label = 'Possible illness or heavy strain — rest or keep it very easy'; reasons.unshift(`Warning signs: ${flags.join(', ')}`); }
  const out = { date: t.date, score, status, label, tempDev: tempDev != null ? r2(tempDev) : null, ill: ill || undefined };
  if (withReasons) Object.assign(out, { reasons, baselineDays: hrvB.length });
  return out;
}
