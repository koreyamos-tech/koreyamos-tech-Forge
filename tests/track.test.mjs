// node tests/track.test.mjs — a watch run's second-by-second record → TCX for Strava (metrics.trackTCX).
import assert from 'node:assert/strict';
import { trackTCX, trackFIT, fitCrc, toBase64 } from '../js/metrics.js';
const start = Date.UTC(2026, 11, 20, 13, 0, 0);
// [t, dist, power, hr, cad, step, lat, lon, alt]
const rows = [];
for (let t = 0; t < 600; t++) {
  const step = t < 300 ? 0 : 1;
  const r = [t, t * 3, 250, t < 5 ? -1 : 150, 172, step];
  if (t !== 100) r.push(29.76 + t * 1e-5, -95.36 - t * 1e-5, t === 50 ? -9999 : 12.3);   // t=100: no GPS fix; t=50: no altitude
  rows.push(r);
}
rows.push([700, 1900, -1, 151, -1, 1]);   // after a 100 s pause, no power or cadence
const x = trackTCX({ start, outdoor: true, rows }, { name: 'Threshold <3×8> & more' });
assert.ok(x.startsWith('<?xml'));
assert.match(x, /<Activity Sport="Running"><Id>2026-12-20T13:00:00Z<\/Id>/);
assert.equal((x.match(/<Lap /g) || []).length, 2, 'a lap per workout step');
assert.equal((x.match(/<Trackpoint>/g) || []).length, 601);
assert.equal((x.match(/<Position>/g) || []).length, 599, 'no position where there was no fix');
assert.equal((x.match(/<AltitudeMeters>/g) || []).length, 598, 'no altitude where it was unknown');
assert.match(x, /<LatitudeDegrees>29\.760000<\/LatitudeDegrees><LongitudeDegrees>-95\.360000<\/LongitudeDegrees>/);
assert.match(x, /<ns3:RunCadence>86<\/ns3:RunCadence>/, 'cadence in strides (spm / 2)');
assert.match(x, /<ns3:Watts>250<\/ns3:Watts>/);
assert.match(x, /<Time>2026-12-20T13:11:40Z<\/Time><DistanceMeters>1900\.0<\/DistanceMeters><HeartRateBpm><Value>151<\/Value><\/HeartRateBpm><Extensions><ns3:TPX><ns3:Speed>[\d.]+<\/ns3:Speed><\/ns3:TPX>/, 'pause shows as a time gap; missing power/cadence left out');
assert.ok(!/<HeartRateBpm><Value>-1/.test(x) && !/Watts>-1/.test(x), 'missing values never written as -1');
assert.match(x, /Threshold &lt;3×8&gt; &amp; more — Forge/);
assert.match(x, /<Lap StartTime="2026-12-20T13:00:00Z"><TotalTimeSeconds>300<\/TotalTimeSeconds><DistanceMeters>897\.0<\/DistanceMeters>/);
// Treadmill: no GPS columns at all → no positions, distance + speed still there.
const tm = trackTCX({ start, outdoor: false, rows: rows.map((r) => r.slice(0, 6)) });
assert.ok(!/<Position>/.test(tm) && /<DistanceMeters>/.test(tm) && /<ns3:Speed>3\.00<\/ns3:Speed>/.test(tm));
// Nothing to send.
assert.equal(trackTCX({ start, rows: [[0, 0, 1, 1, 1, -1]] }), null);
assert.equal(trackTCX(null), null);
// The watch's calories go into the TCX laps (Strava otherwise works them out from power with a cycling formula).
const xk = trackTCX({ start, rows: rows.map((r) => r.slice(0, 6)) }, { kcal: 461 });
assert.deepEqual([...xk.matchAll(/<Calories>(\d+)<\/Calories>/g)].map((m) => +m[1]), [231, 230]);
// FIT (relay app-9): header, CRCs, local time and calories. Fully decoded with Garmin's SDK in the scratchpad (fitchk).
const f = trackFIT({ start, outdoor: false, rows: rows.map((r) => r.slice(0, 6)) }, { kcal: 460, tz: -360 });
assert.equal(String.fromCharCode(...f.subarray(8, 12)), '.FIT');
assert.equal(f[0], 14);
assert.equal(f[4] | (f[5] << 8) | (f[6] << 16), f.length - 16, 'data size in the header');
assert.equal(fitCrc(f.subarray(0, 14)), 0, 'header CRC');
assert.equal(fitCrc(f), 0, 'file CRC');
const le32 = (i) => f[i] | (f[i + 1] << 8) | (f[i + 2] << 16) | (f[i + 3] * 2 ** 24);
// activity message: last data record before the CRC — its local_timestamp is the end time 6 h earlier than UTC.
const endUtc = Math.round((start + 700 * 1000) / 1000) - 631065600;
assert.equal(le32(f.length - 2 - 4 - 0), endUtc - 6 * 3600, 'local_timestamp = UTC end + tz');
assert.ok(toBase64(f).length > 1000 && /^[A-Za-z0-9+/=]+$/.test(toBase64(f)));
assert.equal(trackFIT({ start, rows: [[0, 0, 1, 1, 1, -1]] }), null);
console.log('track ok');
