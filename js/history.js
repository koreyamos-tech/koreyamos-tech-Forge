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
const ZONE_IF = { Recovery: 0.5, Endurance: 0.68, Tempo: 0.8, 'Sweet Spot': 0.9, Threshold: 0.95, VO2: 1.08, VO2max: 1.08, 'VO2 Max': 1.08, Anaerobic: 1.15 };
export function intensityOf(a, { ftp = 200, cp = 250, rest = 55, max = 185 } = {}) {
  const s = a.summary || {};
  const ref = a.sport === 'run' ? cp : ftp;
  // The workout is known: what it was built to train says more than the session's average power (warm-up, recoveries
  // and cool-down drag a threshold session's average down, a hot day pushes an easy one up).
  if (a.planCat && ZONE_IF[a.planCat]) return { x: ZONE_IF[a.planCat], from: 'workout' };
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
  const sport = a.source === 'gym' || a.sport === 'strength' ? 'strength' : a.sport, F = !!R.fit;   // no race: what it does for him, not for a race
  if (sport === 'strength') {
    const ms = a.muscleSets || {};
    const legs = LEG_MUSCLES.reduce((t, m) => t + (ms[m] || 0), 0);
    const all = Object.values(ms).reduce((t, v) => t + v, 0);
    if (all && legs / all >= 0.5) return { label: 'Leg strength', why: F ? 'Stronger legs make every ride and run cheaper' : `Stronger legs hold form late in the ${R.short} and cut injury risk` };
    if (all) return { label: 'Upper-body strength', why: F ? 'Posture and core: arms and back keep you upright when tired' : `Posture and core for the ${R.short} — arms and back keep you upright when tired` };
    return { label: 'Strength', why: F ? 'Strength and durability' : `Durability for the ${R.short}` };
  }
  if (sport === 'swim') return { label: 'Swim', why: F ? 'Swim skill and fitness' : `Skill and fitness toward the ${R.dist?.swim ? km(R.dist.swim) + ' ' : ''}swim` };
  const I = intensityOf(a, { ftp, cp, rest, max });
  const x = I?.x ?? 0.7, mins = (a.summary?.secs || 0) / 60;
  const longish = mins >= (sport === 'run' ? 75 : 120);
  // Someone's own week: by effort, in plain words, whatever the machine.
  if (R.own) return x >= 0.88 ? { label: 'Hard', why: 'Lifts your fitness the most' } : x >= 0.78 ? { label: 'Steady', why: 'Stronger and longer at a good clip' } : { label: mins >= 40 ? 'Long and easy' : 'Easy', why: 'Builds the base everything harder stands on' };
  const what = sport === 'run' ? 'run' : 'bike';
  // Bike for a run-only race still builds the engine without the pounding.
  if (sport === 'bike' && R.sports && !R.sports.includes('bike')) return { label: x >= 0.85 ? 'Hard aerobic' : 'Aerobic', why: F ? 'Aerobic fitness without running impact' : `Aerobic fitness for the ${R.short} without running impact` };
  if (x < 0.6) return { label: 'Recovery', why: 'Easy movement — helps you absorb the hard days' };
  if (x < 0.76) return { label: longish ? 'Long endurance' : 'Endurance', why: longish ? `Durability${leg(what)} — the base ${F ? 'everything' : 'the whole race'} sits on` : `Aerobic base${leg(what)}: more fat burning, easier long efforts` };
  if (x < 0.86) return F ? { label: 'Tempo', why: 'Muscular endurance: strong, controlled work' } : { label: 'Tempo · race effort', why: `Practises ${R.short} effort${leg(what)} — muscular endurance at race pace` };
  if (x < 0.97) return { label: 'Threshold', why: `Raises the ${what === 'run' ? 'power you can run at (CP)' : 'power you can hold (FTP)'}${F ? '' : ' — race pace feels easier'}` };
  return { label: 'VO2 max', why: `Raises your ceiling — everything below it${F ? '' : ', race pace included,'} gets easier` };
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

// ---------------------------------------------------------------- which workout it was
// Korey: "just a description of watch run doesn't cut it. It needs to list the name and description of the workouts."

// A watch run's workout. r = a runLog entry ({ workoutId?, name? } — older watch versions sent no id, a free run as
// "Run", a recovered run as "Watch run"); byId(id) / byName(name) look a Forge workout up; planned = the run workout
// the calendar had for that slot (or null). → { name, w, free, fromPlan }.
const FREE_NAMES = /^(run|free run|just run)$/i;
export function runIdentity(r, { byId = () => null, byName = () => null, planned = null, freeId = 'r-free' } = {}) {
  const name = String(r?.name || '').trim();
  const free = { name: 'Free run', w: null, free: true, fromPlan: false };
  if (r?.workoutId) {
    if (r.workoutId === freeId) return free;
    // The payload's own name wins: an ":auto" id resolves to today's version, which may be a different workout — it
    // is only used when it is still the one that was run.
    const w = byId(r.workoutId);
    if (w && (!name || w.name === name)) return { name: w.name || 'Run', w, free: false, fromPlan: false };
  }
  if (FREE_NAMES.test(name)) return free;
  if (name && !/^watch run$/i.test(name)) {
    const w = byName(name) || (planned && planned.name === name ? planned : null);
    return { name, w: w || null, free: false, fromPlan: false };
  }
  // Nothing says which workout it was (a run recovered from the watch's own record): the one planned for that slot.
  if (planned) return { name: planned.name, w: planned, free: false, fromPlan: true };
  return { name: 'Watch run', w: null, free: false, fromPlan: false };
}

// A strength session's exercises in one line: "Back squat 3×5 · RDL 3×8 · +2 more". nameOf(exId) → exercise name.
export function liftLine(session, nameOf = (id) => id, max = 6) {
  const rows = [];
  for (const b of session?.blocks || []) for (const it of b.items || []) {
    const sets = (it.done || []).filter((s) => s && !s.warmup && s.reps > 0);
    if (!sets.length) continue;
    const reps = sets.map((s) => s.reps), lo = Math.min(...reps), hi = Math.max(...reps);
    rows.push(`${nameOf(it.ex) || it.ex} ${sets.length}×${lo === hi ? lo : `${lo}–${hi}`}`);
  }
  return rows.length > max ? `${rows.slice(0, max).join(' · ')} · +${rows.length - max} more` : rows.join(' · ');
}

// A workout's steps in one line: "Warm-up 10 min · 3 × 10 min Threshold (2 min easy) · Cool-down 5 min".
// steps = [{ d: seconds, label? }]; repeated label pairs are folded.
const mins = (s) => (s >= 60 ? `${+(s / 60).toFixed(s % 60 ? 1 : 0)} min` : `${Math.round(s)} s`);
export function stepsLine(steps, max = 5) {
  // Neighbouring steps with the same label are one (a two-part warm-up).
  const st = [];
  for (const s of steps || []) {
    if (!s || !(s.d > 0)) continue;
    const p = st[st.length - 1];
    if (p && s.label && p.label === s.label && p.d !== s.d) p.d += s.d; else st.push({ d: s.d, label: s.label || '' });
  }
  const same = (a, b) => !!a && !!b && a.d === b.d && a.label === b.label;
  const out = [];
  for (let i = 0; i < st.length;) {
    // A repeated pair (work + recovery; the last recovery may be missing), then a repeated step, else the step.
    let n = 1;
    if (st[i + 1] && !same(st[i], st[i + 1])) {
      while (same(st[i], st[i + 2 * n]) && same(st[i + 1], st[i + 2 * n + 1])) n++;
      const tail = n >= 1 && same(st[i], st[i + 2 * n]) && same(st[i + 1], st[i + 2 * n - 1]);
      if (n > 1 || tail) {
        out.push(`${n + (tail ? 1 : 0)} × ${mins(st[i].d)}${st[i].label ? ` ${st[i].label}` : ''} (${mins(st[i + 1].d)} ${(st[i + 1].label || 'easy').toLowerCase()})`);
        i += 2 * n + (tail ? 1 : 0); continue;
      }
    }
    while (same(st[i], st[i + n])) n++;
    out.push(`${n > 1 ? `${n} × ` : ''}${st[i].label ? `${st[i].label} ` : ''}${mins(st[i].d)}`); i += n;
  }
  return out.length > max ? `${out.slice(0, max).join(' · ')} · +${out.length - max} more` : out.join(' · ');
}
