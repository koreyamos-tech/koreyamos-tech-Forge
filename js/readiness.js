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
  // T's sleep: row T, or a sleep that ended in T's evening (the relay files it under T + 1 with a negative wake).
  const isT = (r) => r.date === T || (r.date === addDays(T, 1) && r.wake < 0);
  let idx = rows.findIndex((r) => isT(r) && hasSleep(r));
  // Korey: "if sleep isn't read just use health readings" — that day's HRV / resting HR / breathing without sleep.
  const noSleep = idx < 0;
  if (noSleep) idx = rows.findIndex((r) => r.date === T && (r.hrv != null || r.rhr != null));
  const shift = mode === 'nights' ? 'night shift' : mode === 'days' ? 'day shift' : '';
  if (idx < 0) {
    // Nothing for today at all: no score — Today offers Easy / Normal / Hard instead.
    return { date: T, score: null, status: 'none', none: true, label: 'No Apple Health data for today yet', reasons: [], target: T, gate, mode,
      note: gate && T !== iso(now) ? `Nothing from the sleep that ended ${fmtClock(gate)} yesterday` : `Nothing from ${gate ? `the sleep that ends ${fmtClock(gate)}` : "last night's sleep"} yet — sync Apple Health, or pick how hard to go on Today` };
  }
  const row = rows[idx];
  const s = scoreDay(rows, idx, true);
  const day = (d) => (d === iso(now) ? 'today' : d === addDays(iso(now), -1) ? 'yesterday' : new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: 'short' }));
  const ended = row.wake != null ? ` ${fmtClock(`${Math.floor(((row.wake % 1440) + 1440) % 1440 / 60)}:${pad(((row.wake % 60) + 60) % 60)}`)}` : '';
  const sleepDay = row.wake != null && row.wake < 0 ? addDays(row.date, -1) : row.date;
  let note = noSleep ? `No sleep recorded ${day(row.date) === 'today' ? 'last night' : `for ${day(row.date)}`} — from your HRV and resting heart rate only` : `From the sleep that ended ${day(sleepDay)}${ended}`;
  if (gate && T !== iso(now)) note += ` · next after ${fmtClock(gate)} (${shift})`;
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
    const z = clampN((t.sleep - 7.5) / 1.0, -2.5, 1.5);
    const wk = vals(rows.slice(Math.max(0, i - 6), i + 1), 'sleep');
    parts.push([0.25, z]); reasons.push(`Sleep ${t.sleep.toFixed(1)} h${wk.length >= 4 ? ` (7-day average ${mean(wk).toFixed(1)} h)` : ''}`);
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
  let status = score >= 75 ? 'green' : score >= 55 ? 'amber' : 'red';
  let label = { green: 'Primed — a good day for hard intervals', amber: 'Normal — train as planned', red: 'Run down — keep it easy or rest' }[status];
  const ill = flags.length >= 2;
  if (ill) { score = Math.min(score, 45); status = 'red'; label = 'Possible illness or heavy strain — rest or keep it very easy'; reasons.unshift(`Warning signs: ${flags.join(', ')}`); }
  const out = { date: t.date, score, status, label, tempDev: tempDev != null ? r2(tempDev) : null, ill: ill || undefined };
  if (withReasons) Object.assign(out, { reasons, baselineDays: hrvB.length });
  return out;
}
