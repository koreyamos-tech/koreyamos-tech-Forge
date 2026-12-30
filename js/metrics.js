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

// Short efforts (60 s and under) get a few seconds to reach the watts before they are judged: a quarter of the step, at most 5 s;
// 15 s and under is judged as a whole: 80% of the watts on average is a sprint done (legs need half of it to get there). And a sprint
// (30 s and under, well over FTP) can't be too hard: over its target counts as in. Without this a well-ridden 30/15 or sprint ride read as
// "not completed" and took his level down. st = the compiled step, into = seconds since it started.
export const settling = (st, into) => !!st && (st.d <= 15 || (st.d <= 60 && into < Math.min(5, st.d / 4)));
export const isSprint = (st) => !!st && st.d <= 30 && st.pct >= 1.3;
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
  let inBand = 0, work = 0, under = 0, over = 0, at = 0;
  const stepOf = tol ? new Map((steps || []).map((x) => [x.i, x])) : new Map();
  // The very short ones, each as a whole.
  if (stepOf.size) for (let i = 0, j; i < samples.length; i = j) {
    for (j = i + 1; j < samples.length && samples[j].step === samples[i].step; j++);
    const st = stepOf.get(samples[i].step), t = samples[i].target; if (!st || st.d > 15 || !(t >= ref * 0.75)) continue;
    work += j - i; if (avg(samples.slice(i, j).map((x) => x.power || 0)) >= t * 0.8) inBand += j - i; else under += j - i;
  }
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i], st = stepOf.get(s.step);
    if (!i || samples[i - 1].step !== s.step) at = i;
    if (!s.target || s.target < ref * 0.75 || settling(st, i - at)) continue;
    work++;
    const p3 = avg(samples.slice(Math.max(0, i - 2), i + 1).map((x) => x.power || 0));
    const band = tol || s.target * RUN_BAND;
    if (Math.abs(p3 - s.target) <= band || (p3 > s.target && isSprint(st))) inBand += 1; else if (p3 < s.target) under += 1; else over += 1;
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

// The table of a ride with many short intervals: the same one over and over in a row is one line ("13 × On").
export function groupIntervals(list, max = 14) {
  if (list.length <= max) return list;
  const out = [];
  for (const x of list) {
    const g = out[out.length - 1];
    if (g && g.label === x.label && Math.abs(g.target - x.target) <= 2 && Math.abs(g.secs - x.secs) <= 2) { g.all.push(x); continue; }
    out.push({ ...x, all: [x] });
  }
  return out.map(({ all, ...g }) => (all.length === 1 ? g : { ...g, n: all.length, avg: Math.round(avg(all.map((x) => x.avg))), hr: Math.round(avg(all.map((x) => x.hr).filter(Boolean))) || null }));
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
export function trackTCX(track, { name = 'Run', kcal = null } = {}) {
  const rows = (track?.rows || []).filter((r) => Array.isArray(r) && r.length >= 6 && Number.isFinite(+r[0]));
  if (rows.length < 2) return null;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const at = (r) => track.start + r[0] * 1000;
  const val = (v) => (v != null && +v >= 0 ? +v : null);
  const laps = [];
  for (const r of rows) { const st = r[5]; if (!laps.length || laps[laps.length - 1].step !== st) laps.push({ step: st, rows: [] }); laps[laps.length - 1].rows.push(r); }
  // The watch's calories, shared out by moving time per lap (else Strava works out its own from power with a cycling formula).
  const lapSecs = laps.map((l) => Math.max(1, l.rows[l.rows.length - 1][0] - l.rows[0][0] + 1));
  const moving = laps.map((l) => { let m = 1; for (let i = 1; i < l.rows.length; i++) { const d = l.rows[i][0] - l.rows[i - 1][0]; if (d <= 10) m += d; } return m; });
  const allMoving = moving.reduce((x, y) => x + y, 0);
  let kLeft = val(kcal) != null ? Math.round(kcal) : null;
  let out = '', prev = [];
  for (const [li, lap] of laps.entries()) {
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
    let lk = null;
    if (kLeft != null) { lk = li === laps.length - 1 ? kLeft : Math.min(kLeft, Math.round(kcal * moving[li] / allMoving)); kLeft -= lk; }
    out += `<Lap StartTime="${iso(at(rs[0]))}"><TotalTimeSeconds>${lapSecs[li]}</TotalTimeSeconds><DistanceMeters>${Math.max(0, d1 - d0).toFixed(1)}</DistanceMeters>` +
      (lk != null ? `<Calories>${lk}</Calories>` : '') +
      (hrs.length ? `<AverageHeartRateBpm><Value>${Math.round(avg(hrs))}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${Math.max(...hrs)}</Value></MaximumHeartRateBpm>` : '') +
      `<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>${pts}</Track></Lap>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Running"><Id>${iso(at(rows[0]))}</Id>${out}<Notes>${esc(name)} — Forge</Notes>
<Creator xsi:type="Device_t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Name>Forge (Apple Watch + Stryd)</Name><UnitId>0</UnitId><ProductID>0</ProductID></Creator>
</Activity></Activities></TrainingCenterDatabase>`;
}

// The same record as a FIT file (what Garmin / Zwift send). Strava files a run with no GPS in UTC unless the file says
// the local time (the TCX run of Dec 21 showed 1:00 PM for a 7:00 AM treadmill run), and works out its own calories
// from run power with a cycling formula (719 vs the watch's 460). FIT carries both: activity.local_timestamp and the
// session / lap total_calories. kcal = the watch's active calories; tz = minutes east of UTC (−getTimezoneOffset).
// Laps per workout step like the TCX; a gap over 10 s between rows is a pause (timer stop / start events).
const FIT_EPOCH = 631065600;   // 1989-12-31T00:00:00Z in Unix seconds
const FIT_CRC = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
export function fitCrc(bytes, crc = 0) {
  for (const b of bytes) {
    let t = FIT_CRC[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ t ^ FIT_CRC[b & 0xF];
    t = FIT_CRC[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ t ^ FIT_CRC[(b >> 4) & 0xF];
  }
  return crc;
}
// base types: [id, size, invalid]
const FT = { enum: [0x00, 1, 0xFF], u8: [0x02, 1, 0xFF], u16: [0x84, 2, 0xFFFF], s32: [0x85, 4, 0x7FFFFFFF], u32: [0x86, 4, 0xFFFFFFFF], u32z: [0x8C, 4, 0], str: [0x07, 0, 0] };
// A FIT file being written: msg(local type, global number, fields [[num, type, value]]) and bytes() with header and CRCs.
export const FIT_START = FIT_EPOCH;
export function fitWriter() {
  const out = []; let localDefs = {};
  const put = (n, size) => { for (let i = 0; i < size; i++) out.push((n / 2 ** (8 * i)) & 0xFF); };   // little endian, works past 2^31
  // value null = invalid; str: value = string, size padded
  const msg = (local, global, fields) => {
    const sig = global + ':' + fields.map((f) => f[0] + '/' + f[1] + '/' + (f[1] === 'str' ? f[3] : '')).join(',');
    if (localDefs[local] !== sig) {
      localDefs[local] = sig;
      out.push(0x40 | local, 0, 0); put(global, 2); out.push(fields.length);
      for (const f of fields) { const [id, size] = FT[f[1]]; out.push(f[0], f[1] === 'str' ? f[3] : size, id); }
    }
    out.push(local);
    for (const [, type, v, len] of fields) {
      if (type === 'str') { const b = new TextEncoder().encode(String(v || '')).slice(0, len - 1); for (let i = 0; i < len; i++) out.push(i < b.length ? b[i] : 0); continue; }
      const [, size, inv] = FT[type];
      let n = v == null || !Number.isFinite(+v) ? inv : Math.round(+v);
      if (type === 's32') { if (n !== inv) n = n < 0 ? n + 2 ** 32 : n; }
      else if (type === 'u32z') n = Math.max(1, Math.min(2 ** 32 - 1, n));   // 0 is the invalid value of a …z type
      else if (n !== inv) n = Math.max(0, Math.min(inv - 1, n));
      put(n, size);
    }
  };
  const bytes = () => {
    const hdr = [14, 0x20]; const pv = 2132; hdr.push(pv & 0xFF, pv >> 8);
    const n = out.length; hdr.push(n & 0xFF, (n >> 8) & 0xFF, (n >> 16) & 0xFF, (n >>> 24) & 0xFF, 0x2E, 0x46, 0x49, 0x54);
    const hc = fitCrc(hdr); hdr.push(hc & 0xFF, hc >> 8);
    const body = [...hdr, ...out]; const c = fitCrc(body); body.push(c & 0xFF, c >> 8);
    return Uint8Array.from(body);
  };
  return { msg, bytes };
}
export function trackFIT(track, { kcal = null, tz = 0 } = {}) {
  const rows0 = (track?.rows || []).filter((r) => Array.isArray(r) && r.length >= 6 && Number.isFinite(+r[0]));
  if (rows0.length < 2) return null;
  const val = (v) => (v != null && Number.isFinite(+v) && +v >= 0 ? +v : null);
  const ts = (r) => Math.round((track.start + r[0] * 1000) / 1000) - FIT_EPOCH;
  // One row per second (the newest of a second wins).
  const rows = [];
  for (const r of rows0) { if (rows.length && ts(rows[rows.length - 1]) === ts(r)) rows[rows.length - 1] = r; else if (!rows.length || ts(r) > ts(rows[rows.length - 1])) rows.push(r); }
  if (rows.length < 2) return null;
  const { msg, bytes } = fitWriter();
  const t0 = ts(rows[0]), tEnd = ts(rows[rows.length - 1]);
  const semi = (d) => Math.round(d * (2 ** 31 / 180));
  const hasPos = (r) => r.length >= 8 && Math.abs(+r[6]) <= 90 && Math.abs(+r[7]) <= 180 && !(+r[6] === 0 && +r[7] === 0);
  // Moving (timer) time: gaps over 10 s are pauses.
  const PAUSE = 10;
  let timer = 0; for (let i = 1; i < rows.length; i++) { const d = ts(rows[i]) - ts(rows[i - 1]); if (d <= PAUSE) timer += d; }
  timer = Math.max(1, timer);
  const sub = track.outdoor ? 0 : 1;   // sub_sport: generic / treadmill
  msg(0, 0, [[0, 'enum', 4], [1, 'u16', 255], [2, 'u16', 1], [3, 'u32z', 1], [4, 'u32', t0], [8, 'str', 'Forge', 16]]);   // file_id: activity, development
  msg(1, 21, [[253, 'u32', t0], [0, 'enum', 0], [1, 'enum', 0]]);   // event: timer start
  // laps by workout step
  const laps = [];
  for (const r of rows) { if (!laps.length || laps[laps.length - 1].step !== r[5]) laps.push({ step: r[5], rows: [] }); laps[laps.length - 1].rows.push(r); }
  const lapMsgs = []; let prev = [], kcalLeft = val(kcal) != null ? Math.round(kcal) : null, last = null;
  laps.forEach((lap, li) => {
    const rs = lap.rows;
    for (const r of rs) {
      if (last && ts(r) - ts(last) > PAUSE) { msg(1, 21, [[253, 'u32', ts(last)], [0, 'enum', 0], [1, 'enum', 4]]); msg(1, 21, [[253, 'u32', ts(r)], [0, 'enum', 0], [1, 'enum', 0]]); prev = []; }
      prev.push(r); if (prev.length > 6) prev.shift();
      const a = prev[0], dt = r[0] - a[0], dd = (val(r[1]) ?? 0) - (val(a[1]) ?? 0);
      const speed = dt > 0 && dd >= 0 ? dd / dt : (prev.length === 1 ? 0 : null);
      const cad = val(r[4]), pos = hasPos(r), alt = pos && r.length >= 9 && +r[8] > -1000 ? +r[8] : null;
      msg(2, 20, [[253, 'u32', ts(r)], [0, 's32', pos ? semi(+r[6]) : null], [1, 's32', pos ? semi(+r[7]) : null],
        [2, 'u16', alt != null ? (alt + 500) * 5 : null], [3, 'u8', val(r[3]) || null], [4, 'u8', cad ? Math.floor(cad / 2) : null],
        [53, 'u8', cad ? ((cad / 2) % 1) * 128 : null], [5, 'u32', val(r[1]) != null ? +r[1] * 100 : null],
        [6, 'u16', speed != null ? speed * 1000 : null], [7, 'u16', val(r[2])]]);
      last = r;
    }
    const s0 = ts(rs[0]), s1 = ts(rs[rs.length - 1]);
    let lt = 0; for (let i = 1; i < rs.length; i++) { const d = ts(rs[i]) - ts(rs[i - 1]); if (d <= PAUSE) lt += d; }
    const hand = li < laps.length - 1 ? ts(laps[li + 1].rows[0]) - s1 : 0;   // the second into the next lap; a pause there is not moving time
    lt = Math.max(1, lt + (hand <= PAUSE ? hand : 0));
    const d0 = val(rs[0][1]) ?? 0, d1 = val(rs[rs.length - 1][1]) ?? d0, prevEnd = li ? val(laps[li - 1].rows[laps[li - 1].rows.length - 1][1]) : null;
    const dist = Math.max(0, d1 - (prevEnd ?? d0));
    const hrs = rs.map((r) => val(r[3])).filter(Boolean), pws = rs.map((r) => val(r[2])).filter((v) => v != null);
    let lk = null;
    if (kcalLeft != null) { lk = li === laps.length - 1 ? kcalLeft : Math.round(kcal * lt / timer); lk = Math.max(0, Math.min(kcalLeft, lk)); kcalLeft -= lk; }
    lapMsgs.push({ s0, s1, lt, el: Math.max(1, s1 - s0 + (li < laps.length - 1 ? ts(laps[li + 1].rows[0]) - s1 : 1)), dist, lk, hrs, pws });
  });
  const lapF = (L, i) => [[254, 'u16', i], [253, 'u32', L.s1], [2, 'u32', L.s0], [7, 'u32', L.el * 1000], [8, 'u32', L.lt * 1000],
    [9, 'u32', L.dist * 100], [11, 'u16', L.lk], [13, 'u16', L.dist / L.lt * 1000], [15, 'u8', L.hrs.length ? avg(L.hrs) : null],
    [16, 'u8', L.hrs.length ? Math.max(...L.hrs) : null], [19, 'u16', L.pws.length ? avg(L.pws) : null], [20, 'u16', L.pws.length ? Math.max(...L.pws) : null],
    [0, 'enum', 9], [1, 'enum', 1], [24, 'enum', 0], [25, 'enum', 1], [39, 'enum', sub]];
  msg(1, 21, [[253, 'u32', tEnd], [0, 'enum', 0], [1, 'enum', 4]]);   // timer stop all
  lapMsgs.forEach((L, i) => msg(3, 19, lapF(L, i)));
  const dTot = val(rows[rows.length - 1][1]) ?? 0;
  const hrs = rows.map((r) => val(r[3])).filter(Boolean), pws = rows.map((r) => val(r[2])).filter((v) => v != null);
  msg(4, 18, [[254, 'u16', 0], [253, 'u32', tEnd], [2, 'u32', t0], [5, 'enum', 1], [6, 'enum', sub], [7, 'u32', (tEnd - t0 + 1) * 1000],
    [8, 'u32', timer * 1000], [9, 'u32', dTot * 100], [11, 'u16', val(kcal) != null ? kcal : null], [14, 'u16', dTot / timer * 1000],
    [16, 'u8', hrs.length ? avg(hrs) : null], [17, 'u8', hrs.length ? Math.max(...hrs) : null], [20, 'u16', pws.length ? avg(pws) : null],
    [21, 'u16', pws.length ? Math.max(...pws) : null], [25, 'u16', 0], [26, 'u16', lapMsgs.length], [0, 'enum', 8], [1, 'enum', 1], [28, 'enum', 0]]);
  const tzs = Number.isFinite(+tz) ? Math.round(+tz) * 60 : 0;
  msg(5, 34, [[253, 'u32', tEnd], [0, 'u32', timer * 1000], [1, 'u16', 1], [2, 'enum', 0], [3, 'enum', 26], [4, 'enum', 1], [5, 'u32', tEnd + tzs]]);
  return bytes();
}
export const toBase64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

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
