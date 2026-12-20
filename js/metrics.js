// Ride/run math: NP, IF, TSS, compliance, virtual speed, TCX export.

export function normalizedPower(powers) {
  if (powers.length < 30) return avg(powers);
  let sum = 0, roll = 0, n = 0;
  for (let i = 0; i < powers.length; i++) {
    roll += powers[i];
    if (i >= 30) roll -= powers[i - 30];
    if (i >= 29) { sum += (roll / 30) ** 4; n++; }
  }
  return (sum / n) ** 0.25;
}

export const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function bestAvg(powers, win) {
  if (powers.length < win) return 0;
  let s = 0, best = 0;
  for (let i = 0; i < powers.length; i++) {
    s += powers[i];
    if (i >= win) s -= powers[i - win];
    if (i >= win - 1) best = Math.max(best, s / win);
  }
  return best;
}

// samples: [{ t, power, target, hr, cadence, speed, dist, step }]
// "In the zone": within ±15 W of the target (Korey's rule), judged on 3-second power so single-pedal-stroke spikes don't count.
export const IN_ZONE_W = 15;
// Runs (Korey's rule): within ±8% of the power target (a % of CP), also judged on 3-second power (±15% until Dec 2026).
export const RUN_BAND = 0.08;
export const RUN_PCT = Math.round(RUN_BAND * 100);
export const bandW = (sport, target) => (sport === 'run' ? Math.max(5, Math.round((target || 0) * RUN_BAND)) : IN_ZONE_W);
export function zoneState(power, target, tol = IN_ZONE_W) {
  if (!target) return 'free';
  const d = (power || 0) - target;
  return d > tol ? 'over' : d < -tol ? 'under' : 'in';
}

// tol (watts): compliance = share of work seconds whose 3 s power is within ±tol of target. Without it (runs):
// within ±RUN_BAND of target. Also: share of work seconds under / over the band, and heart-rate drift
// (aerobic decoupling: power per heartbeat in the first vs second half; > 5% = the effort cost more as it went on).
export function summarize(samples, ref, steps, tol) {
  const p = samples.map((s) => s.power || 0);
  const secs = samples.length;
  const np = normalizedPower(p);
  const IF = ref ? np / ref : 0;
  const tss = ref ? (secs * np * IF) / (ref * 3600) * 100 : 0;
  const hrs = samples.map((s) => s.hr).filter(Boolean);
  const cads = samples.map((s) => s.cadence).filter((c) => c > 0);
  let inBand = 0, work = 0, under = 0, over = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!s.target || s.target < ref * 0.75) continue;
    work++;
    const p3 = avg(samples.slice(Math.max(0, i - 2), i + 1).map((x) => x.power || 0));
    const band = tol || s.target * RUN_BAND;
    if (Math.abs(p3 - s.target) <= band) inBand += 1; else if (p3 < s.target) under += 1; else over += 1;
  }
  const drift = hrDrift(samples);
  const intervals = (steps || []).map((st) => {
    const ss = samples.filter((s) => s.step === st.i);
    if (!ss.length) return null;
    const pw = ss.map((s) => s.power || 0);
    return { i: st.i, label: st.label, secs: ss.length, target: Math.round(avg(ss.map((s) => s.target))), avg: Math.round(avg(pw)),
      hr: Math.round(avg(ss.map((s) => s.hr).filter(Boolean))) || null };
  }).filter(Boolean);
  return {
    secs, avgPower: Math.round(avg(p)), np: Math.round(np), IF: +IF.toFixed(2), tss: Math.round(tss),
    kj: Math.round(p.reduce((a, b) => a + b, 0) / 1000),
    avgHr: hrs.length ? Math.round(avg(hrs)) : null, maxHr: hrs.length ? Math.max(...hrs) : null,
    avgCad: cads.length ? Math.round(avg(cads)) : null,
    best1: Math.round(bestAvg(p, 60)), best5: Math.round(bestAvg(p, 300)), best20: Math.round(bestAvg(p, 1200)),
    compliance: work ? Math.round((inBand / work) * 100) : null,
    under: work ? Math.round((under / work) * 100) : null, over: work ? Math.round((over / work) * 100) : null, drift,
    distance: samples.length ? Math.round(samples[samples.length - 1].dist || 0) : 0,
    intervals,
  };
}

// Virtual road speed from power (m/s), like Zwift. Solves P = (Crr + grade)*m*g*v + 0.5*rho*CdA*v^3 (grade in %).
export function virtualSpeed(power, kg = 82, grade = 0) {
  if (!power || power <= 0) return 0;
  const m = kg + 9, g = 9.81, crr = 0.004, rho = 1.2, cda = 0.32, th = Math.atan(grade / 100);
  const f = (v) => (crr * Math.cos(th) + Math.sin(th)) * m * g * v + 0.5 * rho * cda * v ** 3 - power;
  let lo = 0, hi = 40;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

export function toTCX(ride) {
  const sport = ride.sport === 'run' ? 'Running' : 'Biking';
  const start = new Date(ride.startedAt);
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  // One lap per workout step that was actually ridden.
  const byStep = new Map();
  for (const s of ride.samples) { if (!byStep.has(s.step)) byStep.set(s.step, []); byStep.get(s.step).push(s); }
  let laps = '';
  for (const [, ss] of byStep) {
    const lapStart = new Date(start.getTime() + ss[0].t * 1000);
    const dist = (ss[ss.length - 1].dist || 0) - (ss[0].dist || 0);
    const hrs = ss.map((s) => s.hr).filter(Boolean);
    let pts = '';
    for (const s of ss) {
      const t = new Date(start.getTime() + s.t * 1000);
      pts += `<Trackpoint><Time>${iso(t)}</Time>` +
        (s.dist != null ? `<DistanceMeters>${s.dist.toFixed(1)}</DistanceMeters>` : '') +
        (s.hr ? `<HeartRateBpm><Value>${s.hr}</Value></HeartRateBpm>` : '') +
        (sport === 'Biking' && s.cadence != null ? `<Cadence>${Math.round(s.cadence)}</Cadence>` : '') +
        `<Extensions><ns3:TPX><ns3:Speed>${(s.speed || 0).toFixed(2)}</ns3:Speed>` +
        (sport === 'Running' && s.cadence ? `<ns3:RunCadence>${Math.round(s.cadence / 2)}</ns3:RunCadence>` : '') +
        `<ns3:Watts>${Math.round(s.power || 0)}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`;
    }
    laps += `<Lap StartTime="${iso(lapStart)}"><TotalTimeSeconds>${ss.length}</TotalTimeSeconds><DistanceMeters>${Math.max(0, dist).toFixed(1)}</DistanceMeters>` +
      (hrs.length ? `<AverageHeartRateBpm><Value>${Math.round(avg(hrs))}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${Math.max(...hrs)}</Value></MaximumHeartRateBpm>` : '') +
      `<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>${pts}</Track></Lap>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="${sport}"><Id>${iso(start)}</Id>${laps}<Notes>${esc(ride.name)} — Forge</Notes>
<Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>Forge</Name><UnitId>0</UnitId><ProductID>0</ProductID></Creator>
</Activity></Activities></TrainingCenterDatabase>`;
}

// A watch run's second-by-second record → TCX for Strava (map, splits, pace / heart-rate / cadence / power graphs).
// track = {start (ms), outdoor, rows: [[t s, dist m, power, hr, cadence spm, step, lat, lon, alt]]} (missing = -1,
// altitude -9999 when unknown; lat/lon/alt only with a GPS fix). One lap per workout step (step -1 = free running).
export function trackTCX(track, { name = 'Run' } = {}) {
  const rows = (track?.rows || []).filter((r) => Array.isArray(r) && r.length >= 6 && Number.isFinite(+r[0]));
  if (rows.length < 2) return null;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const at = (r) => track.start + r[0] * 1000;
  const val = (v) => (v != null && +v >= 0 ? +v : null);
  const laps = [];
  for (const r of rows) { const st = r[5]; if (!laps.length || laps[laps.length - 1].step !== st) laps.push({ step: st, rows: [] }); laps[laps.length - 1].rows.push(r); }
  let out = '', prev = [];
  for (const lap of laps) {
    const rs = lap.rows, hrs = rs.map((r) => val(r[3])).filter(Boolean);
    const d0 = val(rs[0][1]) ?? 0, d1 = val(rs[rs.length - 1][1]) ?? d0;
    let pts = '';
    for (const r of rs) {
      prev.push(r); if (prev.length > 6) prev.shift();
      const a = prev[0], dt = r[0] - a[0], dd = (val(r[1]) ?? 0) - (val(a[1]) ?? 0);
      const speed = dt > 0 && dd >= 0 ? dd / dt : 0;
      const hr = val(r[3]), cad = val(r[4]), pw = val(r[2]);
      const pos = r.length >= 8 && Math.abs(+r[6]) <= 90 && Math.abs(+r[7]) <= 180 && !(+r[6] === 0 && +r[7] === 0);
      pts += `<Trackpoint><Time>${iso(at(r))}</Time>` +
        (pos ? `<Position><LatitudeDegrees>${(+r[6]).toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${(+r[7]).toFixed(6)}</LongitudeDegrees></Position>` : '') +
        (pos && r.length >= 9 && +r[8] > -1000 ? `<AltitudeMeters>${(+r[8]).toFixed(1)}</AltitudeMeters>` : '') +
        (val(r[1]) != null ? `<DistanceMeters>${(+r[1]).toFixed(1)}</DistanceMeters>` : '') +
        (hr ? `<HeartRateBpm><Value>${Math.round(hr)}</Value></HeartRateBpm>` : '') +
        `<Extensions><ns3:TPX><ns3:Speed>${speed.toFixed(2)}</ns3:Speed>` +
        (cad ? `<ns3:RunCadence>${Math.round(cad / 2)}</ns3:RunCadence>` : '') +
        (pw != null ? `<ns3:Watts>${Math.round(pw)}</ns3:Watts>` : '') + `</ns3:TPX></Extensions></Trackpoint>`;
    }
    out += `<Lap StartTime="${iso(at(rs[0]))}"><TotalTimeSeconds>${Math.max(1, rs[rs.length - 1][0] - rs[0][0] + 1)}</TotalTimeSeconds><DistanceMeters>${Math.max(0, d1 - d0).toFixed(1)}</DistanceMeters>` +
      (hrs.length ? `<AverageHeartRateBpm><Value>${Math.round(avg(hrs))}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${Math.max(...hrs)}</Value></MaximumHeartRateBpm>` : '') +
      `<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>${pts}</Track></Lap>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Running"><Id>${iso(at(rows[0]))}</Id>${out}<Notes>${esc(name)} — Forge</Notes>
<Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>Forge (Apple Watch + Stryd)</Name><UnitId>0</UnitId><ProductID>0</ProductID></Creator>
</Activity></Activities></TrainingCenterDatabase>`;
}

// Heart-rate drift (%): power per beat in the first half vs the second half of the moving time (needs 20 min with HR).
export function hrDrift(samples) {
  const xs = samples.filter((s) => s.hr > 60 && (s.power || 0) > 0);
  if (xs.length < 1200) return null;
  const h = Math.floor(xs.length / 2);
  const ef = (a) => avg(a.map((s) => s.power)) / avg(a.map((s) => s.hr));
  const e1 = ef(xs.slice(0, h)), e2 = ef(xs.slice(h));
  return e1 ? Math.round(((e1 - e2) / e1) * 1000) / 10 : null;
}

// Progress lines for the finish overview of a ride or run (Korey: "same overview at the end of run and bike
// sessions" — calories and progress): this session against the same sport's earlier ones in `hist` (history
// entries {sport, startedAt, summary}). Returns [{text, up}] — up true = better, false = worse, null = neutral.
export function finishProgress(s, sport, hist, now = Date.now()) {
  const DAY = 864e5, out = [];
  const same = (hist || []).filter((h) => h.sport === sport && h.summary && now - h.startedAt < 90 * DAY && now - h.startedAt > 0);
  const best = (k) => Math.max(0, ...same.map((h) => h.summary[k] || 0));
  const word = sport === 'run' ? 'run' : 'ride';
  for (const [k, need, lbl] of [['best20', 1200, '20-min'], ['best5', 300, '5-min']]) {
    if (!s[k] || (s.secs || 0) < need) continue;
    const b = best(k);
    if (b > 0 && s[k] > b) { out.push({ text: `★ Best ${lbl} power in 90 days: ${s[k]} W (was ${b} W)`, up: true }); break; }
    if (k === 'best5' && b > 0) out.push({ text: `${lbl} best ${s[k]} W · your 90-day best ${b} W`, up: null });
    if (b > 0) break;
  }
  if (s.avgPower && s.avgHr) {
    const eff = s.avgPower / s.avgHr;
    const prev = same.filter((h) => h.summary.avgPower && h.summary.avgHr).sort((a, b) => b.startedAt - a.startedAt).slice(0, 5)
      .map((h) => h.summary.avgPower / h.summary.avgHr);
    if (prev.length) {
      const pct = Math.round((eff / (prev.reduce((a, b) => a + b, 0) / prev.length) - 1) * 100);
      out.push({ text: `${eff.toFixed(2)} W per heartbeat · ${pct === 0 ? `same as your last ${prev.length}` : `${pct > 0 ? '↑' : '↓'} ${Math.abs(pct)}% on your last ${prev.length}`}`, up: pct === 0 ? null : pct > 0 });
    }
  }
  const month = same.filter((h) => now - h.startedAt < 30 * DAY);
  if (month.length && (s.secs || 0) >= 600 && s.secs > Math.max(...month.map((h) => h.summary.secs || 0))) out.push({ text: `Longest ${word} in 30 days`, up: true });
  if (s.compliance != null) out.push({ text: `In the zone ${s.compliance}% of the work`, up: s.compliance >= 75 ? true : s.compliance < 50 ? false : null });
  if (!same.length) out.push({ text: `First ${word} in Forge in 90 days — the baseline for next time`, up: null });
  return out;
}
