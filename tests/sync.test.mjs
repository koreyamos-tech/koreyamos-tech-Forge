// node tests/sync.test.mjs — what a settings pull keeps from both devices (sync.mergeShared): feedback answers, Tonal
// classes seen, the swim level and today's swap.
import * as S from '../js/sync.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'} ${msg}`); if (!c) fails++; };

{
  const s = { fb: [{ key: 'a', at: 1, feel: 'good' }, { key: 'b', at: 3, feel: 'hard' }] };
  const remote = { fb: [{ key: 'b', at: 3, feel: 'easy' }, { key: 'c', at: 2, feel: 'fail' }] };
  ok(S.mergeShared(s, remote, false) === true, 'a merge that adds something says so');
  ok(s.fb.map((f) => f.key).join() === 'a,c,b', 'answers from both devices kept, in time order');
  ok(s.fb.find((f) => f.key === 'b').feel === 'hard', 'a clash: the newer document (here this device) wins');
  const s2 = { fb: [{ key: 'b', at: 3, feel: 'hard' }] };
  S.mergeShared(s2, remote, true);
  ok(s2.fb.find((f) => f.key === 'b').feel === 'easy', 'a clash: the relay’s answer wins when its copy is newer');
  ok(S.mergeShared(s2, remote, true) === false, 'nothing new → no change');
}
{
  const s = { tonalSeen: { x: '2026-12-01', y: '2026-12-10' } };
  S.mergeShared(s, { tonalSeen: { x: '2026-12-05', z: '2026-12-02', y: '2026-12-03' } });
  ok(s.tonalSeen.x === '2026-12-05' && s.tonalSeen.y === '2026-12-10' && s.tonalSeen.z === '2026-12-02', 'Tonal classes seen: union, latest date per class');
}
{
  const s = { swim: { level: 3, credit: 1, log: [{ at: 10, name: 'A' }] } };
  S.mergeShared(s, { swim: { level: 4, credit: 0, log: [{ at: 10, name: 'A' }, { at: 20, name: 'B' }] } });
  ok(s.swim.level === 4 && s.swim.log.length === 2, 'swim: level from the device with the newest swim, logs joined');
  const s2 = { swim: { level: 5, credit: 2, log: [{ at: 30, name: 'C' }] } };
  S.mergeShared(s2, { swim: { level: 4, credit: 0, log: [{ at: 20, name: 'B' }] } });
  ok(s2.swim.level === 5 && s2.swim.log.map((l) => l.at).join() === '20,30', 'swim: this device’s level stands when its swim is newer');
}
{
  const s = { todaySwap: { date: '2026-12-21', bike: 'b-end-60', at: 100 } };
  S.mergeShared(s, { todaySwap: { date: '2026-12-20', run: 'r-easy-40', at: 200 } });
  ok(s.todaySwap.bike === 'b-end-60', 'todaySwap: an older day never replaces today’s');
  S.mergeShared(s, { todaySwap: { date: '2026-12-21', at: 150 } });
  ok(!s.todaySwap.bike, 'todaySwap: a later change the same day wins ("Back to the plan" on the other phone)');
}
{
  const s = { fb: [{ key: 'a', at: 1 }] };
  { const a = { fb: [{ key: 'x', at: 1, ts: 9, undone: true }] }; S.mergeShared(a, { fb: [{ key: 'x', at: 1, ts: 5, rpe: 7, feel: 'hard' }] }, true); ok(a.fb[0].undone, 'an answer taken back here isn’t brought back by the relay’s copy'); const b = { fb: [{ key: 'x', at: 1, ts: 5, rpe: 7, feel: 'hard' }] }; S.mergeShared(b, { fb: [{ key: 'x', at: 1, ts: 9, undone: true }] }, false); ok(b.fb[0].undone, 'and one taken back elsewhere goes here too'); const c = { fb: [{ key: 'x', at: 1, ts: 12, rpe: 4, feel: 'good' }] }; S.mergeShared(c, { fb: [{ key: 'x', at: 1, ts: 9, undone: true }] }, true); ok(c.fb[0].rpe === 4, 'answered again after that: the new answer stands'); }
  ok(S.same({ plan: { goal: null, event: '2027-01-31' } }, { plan: { event: '2027-01-31' } }) && !S.same({ plan: { event: null } }, { plan: { event: '2027-01-31' } }) && !S.same([1, null], [1]), 'an empty setting is the same as none; a cleared one still differs from a set one');
  ok(S.mergeShared(s, {}) === false && s.fb.length === 1, 'a relay copy without these keys changes nothing');
}

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
