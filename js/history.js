// History tab (Korey, Dec 2026: "there needs to be a history tab that shows completed workouts and how it helped
// training"). Pure helpers: what a finished workout trained (its effect, in words, for the race he's training for),
// how much fitness it added, and the week's summary. UI is renderHistoryTab in main.js.

const DAY = 864e5;
const r1 = (x) => Math.round(x * 10) / 10;

// Fitness (CTL, 42-day) and fatigue (ATL, 7-day) a session's load adds on its day — the same model as Progress.
export function gainOf(load) {
  const kC = 1 - Math.exp(-1 / 42), kA = 1 - Math.exp(-1 / 7);
  return { fitness: r1((load || 0) * kC), fatigue: r1((load || 0) * kA) };
}

// How hard a ride / run was against FTP / CP: intensity factor from normalized or average power, else from the
// zone a Forge workout was built for, else from heart rate (as a share of reserve).
const ZONE_IF = { Recovery: 0.5, Endurance: 0.68, Tempo: 0.8, 'Sweet Spot': 0.9, Threshold: 0.98, VO2: 1.08, VO2max: 1.08, Anaerobic: 1.15 };
export function intensityOf(a, { ftp = 200, cp = 250, rest = 55, max = 185 } = {}) {
  const s = a.summary || {};
  const ref = a.sport === 'run' ? cp : ftp;
  const p = s.np || s.avgPower;
  if (p && ref) return { x: p / ref, from: 'power' };
  const z = s.cyc?.zone || a.cat;
  if (z && ZONE_IF[z]) return { x: ZONE_IF[z], from: 'workout' };
  if (s.avgHr && max > rest) {
    const hrr = (s.avgHr - rest) / (max - rest);           // ~0.6 easy, ~0.8 threshold, 0.9+ hard
    return { x: Math.max(0.4, Math.min(1.15, 0.2 + hrr)), from: 'heart rate' };
  }
  return null;
}

// What the session trained, in a short label + why it matters for the race. race = { short, sports, dist:{swim,bike,run} }.
const km = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${m} m`);
const LEG_MUSCLES = ['Quads', 'Glutes', 'Hamstrings', 'Calves'];
export function effectOf(a, { ftp, cp, rest, max, race = null } = {}) {
  const R = race || { short: 'race', sports: ['swim', 'bike', 'run'], dist: {} };
  const leg = (k) => (R.dist?.[k] ? ` for the ${km(R.dist[k])} ${k}` : '');
  const sport = a.source === 'gym' || a.sport === 'strength' ? 'strength' : a.sport;
  if (sport === 'strength') {
    const ms = a.muscleSets || {};
    const legs = LEG_MUSCLES.reduce((t, m) => t + (ms[m] || 0), 0);
    const all = Object.values(ms).reduce((t, v) => t + v, 0);
    if (all && legs / all >= 0.5) return { label: 'Leg strength', why: `Stronger legs hold form late in the ${R.short} and cut injury risk` };
    if (all) return { label: 'Upper-body strength', why: `Posture and core for the ${R.short} — arms and back keep you upright when tired` };
    return { label: 'Strength', why: `Durability for the ${R.short}` };
  }
  if (sport === 'swim') return { label: 'Swim', why: `Skill and fitness toward the ${R.dist?.swim ? km(R.dist.swim) + ' ' : ''}swim` };
  const I = intensityOf(a, { ftp, cp, rest, max });
  const x = I?.x ?? 0.7, mins = (a.summary?.secs || 0) / 60;
  const longish = mins >= (sport === 'run' ? 75 : 120);
  const what = sport === 'run' ? 'run' : 'bike';
  // Bike for a run-only race still builds the engine without the pounding.
  if (sport === 'bike' && R.sports && !R.sports.includes('bike')) return { label: x >= 0.85 ? 'Hard aerobic' : 'Aerobic', why: `Aerobic fitness for the ${R.short} without running impact` };
  if (x < 0.6) return { label: 'Recovery', why: 'Easy movement — helps you absorb the hard days' };
  if (x < 0.76) return { label: longish ? 'Long endurance' : 'Endurance', why: longish ? `Durability${leg(what)} — the base the whole race sits on` : `Aerobic base${leg(what)}: more fat burning, easier long efforts` };
  if (x < 0.86) return { label: 'Tempo · race effort', why: `Practises ${R.short} effort${leg(what)} — muscular endurance at race pace` };
  if (x < 0.97) return { label: 'Threshold', why: `Raises the ${what === 'run' ? 'power you can run at (CP)' : 'power you can hold (FTP)'} — race pace feels easier` };
  return { label: 'VO2 max', why: `Raises your ceiling — everything below it, race pace included, gets easier` };
}

// Monday of the week a date (ISO) falls in.
export function weekStart(iso) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A week's summary: done of planned, hours, load, per sport hours. rows = [{ date, sport, secs, load, planned: bool }],
// plannedCount = planned sessions in that week up to today.
export function weekSummary(rows, plannedCount) {
  const done = rows.filter((r) => r.planned).length;
  const secs = rows.reduce((t, r) => t + (r.secs || 0), 0);
  const load = Math.round(rows.reduce((t, r) => t + (r.load || 0), 0));
  const by = {};
  for (const r of rows) by[r.sport] = (by[r.sport] || 0) + (r.secs || 0);
  return { sessions: rows.length, done, planned: plannedCount, secs, load, by };
}
