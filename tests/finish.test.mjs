// node tests/finish.test.mjs — progress lines on the ride/run finish overview (metrics.finishProgress).
import assert from 'node:assert/strict';
import { finishProgress } from '../js/metrics.js';
const now = Date.UTC(2026, 11, 19, 12), D = 864e5;
const h = (days, sport, summary) => ({ id: 'r' + days, sport, startedAt: now - days * D, summary });
const hist = [h(2, 'ride', { secs: 3600, best5: 300, best20: 260, avgPower: 220, avgHr: 140 }),
  h(9, 'ride', { secs: 2700, best5: 310, best20: 255, avgPower: 210, avgHr: 140 }),
  h(120, 'ride', { secs: 9000, best5: 400, best20: 350, avgPower: 250, avgHr: 140 }),   // older than 90 days: ignored
  h(3, 'run', { secs: 1800, avgPower: 240, avgHr: 150 })];
let p = finishProgress({ secs: 4000, best5: 305, best20: 270, avgPower: 230, avgHr: 140, compliance: 82 }, 'ride', hist, now);
assert.match(p[0].text, /Best 20-min power in 90 days: 270 W \(was 260 W\)/); assert.equal(p[0].up, true);
assert.ok(p.some((x) => /W per heartbeat · ↑ 7% on your last 2/.test(x.text) && x.up === true), JSON.stringify(p));
assert.ok(p.some((x) => x.text === 'Longest ride in 30 days'));
assert.ok(p.some((x) => x.text === 'In the zone 82% of the work' && x.up === true));
// Not a best: the 5-min line is neutral and no 20-min line claims a record.
p = finishProgress({ secs: 900, best5: 290, avgPower: 200, avgHr: 150, compliance: 40 }, 'ride', hist, now);
assert.ok(!p.some((x) => /★/.test(x.text)));
assert.ok(p.some((x) => /5-min best 290 W · your 90-day best 310 W/.test(x.text)));
assert.ok(p.some((x) => /↓/.test(x.text) && x.up === false));
assert.ok(p.some((x) => /In the zone 40%/.test(x.text) && x.up === false));
// A sport with no earlier sessions: a baseline line.
p = finishProgress({ secs: 1200, avgPower: 250, avgHr: 150 }, 'row', hist, now);
assert.ok(p.some((x) => /baseline/.test(x.text)));
console.log('finish ok');
