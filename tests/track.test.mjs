// node tests/track.test.mjs — a watch run's second-by-second record → TCX for Strava (metrics.trackTCX).
import assert from 'node:assert/strict';
import { trackTCX } from '../js/metrics.js';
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
console.log('track ok');
