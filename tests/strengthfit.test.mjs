// A strength session as a FIT file: every set in it, right exercise, right weight, right time (js/strengthfit.js).
import { strengthFIT, FIT_EX } from '../js/strengthfit.js';
import { EXERCISES } from '../js/gym/exercises.js';
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };
// A small reader: header, definitions, data → [{ g: global number, f: { field: value } }].
function read(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), end = 14 + v.getUint32(4, true), defs = {}, out = []; let p = 14;
  while (p < end) {
    const h = u8[p++], l = h & 0xF;
    if (h & 0x40) { const g = v.getUint16(p + 2, true), n = u8[p + 4]; p += 5; defs[l] = { g, f: Array.from({ length: n }, () => { const x = [u8[p], u8[p + 1], u8[p + 2]]; p += 3; return x; }) }; continue; }
    const f = {}; for (const [num, size, type] of defs[l].f) { let n = 0; for (let i = 0; i < size; i++) n += u8[p + i] * 2 ** (8 * i); p += size; f[num] = type === 7 ? null : n === 2 ** (8 * size) - 1 ? null : n; }
    out.push({ g: defs[l].g, f });
  }
  return { out, whole: p === end && u8.length === end + 2 && String.fromCharCode(...u8.subarray(8, 12)) === '.FIT' };
}
const E0 = 631065600, T0 = Date.UTC(2026, 11, 28, 0, 0, 0), m = 60e3;
const x = { id: 's1', startedAt: T0, endedAt: T0 + 40 * m, avgHr: 118, maxHr: 151, blocks: [
  { items: [{ ex: 'bb-bench', done: [{ w: 135, reps: 8, t: T0 + 5 * m }, { w: 145, reps: 6, t: T0 + 9 * m }] }, { ex: 'pullup', done: [{ w: 25, reps: 5, t: T0 + 7 * m }, null] }] },
  { items: [{ ex: 'plank', done: [{ w: 0, reps: 45, t: T0 + 20 * m }] }, { ex: 'pushup', done: [{ w: 0, reps: 15 }] }, { ex: 'db-curl', done: [{ w: 25, reps: 12, t: T0 + 90 * m }, { w: 10, reps: 10, warmup: true, t: T0 + 3 * m }, { w: 25, reps: 0 }] }] }] };
const { out, whole } = read(strengthFIT(x, { tz: -360 })), sets = out.filter((r) => r.g === 225).map((r) => r.f), ses = out.filter((r) => r.g === 18).map((r) => r.f), act = out.find((r) => r.g === 34).f;
ok(whole, 'the file is whole: header, length, checksum');
ok(sets.length === 6, 'six working sets; the warm-up, the empty one and the one with no reps stay out: ' + sets.length);
ok(sets.map((s) => s[7] + '.' + s[8]).slice(0, 3).join() === '0.1,21.38,0.1', 'in the order they were done: bench, pull-up, bench');
ok(sets[0][3] === 8 && Math.abs(sets[0][4] / 16 / 0.45359237 - 135) < 0.1 && sets[0][9] === 2, '8 reps at 135 lb, shown in pounds');
ok(sets.every((s, i) => s[10] === i && s[5] === 1), 'numbered, all working sets');
ok(sets[0][254] + E0 === (T0 + 5 * m) / 1000 && sets[0][6] === sets[0][254] - 24, 'ends when it was logged, starts 3 s a rep before');
const pl = sets.find((s) => s[7] === 19), pu = sets.find((s) => s[7] === 22);
ok(pl[3] === null && pl[0] === 45000 && pl[4] === null, 'a plank has its 45 seconds, no reps and no weight');
ok(pu[4] === null && pu[3] === 15, 'a push-up has reps and no weight');
ok(sets.every((s, i) => (!i || s[6] >= sets[i - 1][254]) && s[254] + E0 >= T0 / 1000 && s[254] + E0 <= x.endedAt / 1000), 'sets never overlap and stay inside the session (one had a wrong time, one none)');
ok(ses.length === 1 && ses[0][5] === 10 && ses[0][6] === 20 && ses[0][7] === 2400000 && ses[0][16] === 118 && ses[0][17] === 151, 'one session: training / strength, 40 min, average 118 and top 151 bpm');
ok(act[5] - act[253] === -360 * 60, 'his local time is in it');
ok(strengthFIT({ ...x, blocks: [] }) === null && strengthFIT({ startedAt: 5, endedAt: 5 }) === null && strengthFIT(null) === null, 'nothing done: no file');
const r2 = read(strengthFIT({ ...x, avgHr: null, maxHr: null })).out.find((r) => r.g === 18).f; ok(r2[16] === null && r2[17] === null, 'no heart rate: left empty');
const miss = EXERCISES.filter((e) => !FIT_EX[e.id]).map((e) => e.id); ok(!miss.length, `every one of Forge’s ${EXERCISES.length} exercises has a match${miss.length ? ': missing ' + miss : ''}`);
const quick = read(strengthFIT({ ...x, blocks: [{ items: [{ ex: 'bb-bench', done: Array.from({ length: 9 }, (_, i) => ({ w: 100, reps: 8, t: T0 + 5 * m + i * 1000 })) }] }] })).out.filter((r) => r.g === 225);
ok(quick.length === 9 && quick.every((r) => r.f[0] >= 1000), 'sets logged one second apart (caught up later) still make a proper file');
const hold = read(strengthFIT({ ...x, blocks: [{ items: [{ ex: 'plank', done: [0, 5, 9].map((s) => ({ w: 0, reps: 60, t: T0 + 20 * m + s * 1000 })) }] }] })).out.filter((r) => r.g === 225).map((r) => r.f);
ok(hold.every((s) => s[0] === 60000) && hold[2][6] - hold[1][6] === 60 && hold[1][6] - hold[0][6] === 60, 'three 60 s planks ticked off together are three full minutes, one after the other');
const pile = (n, ex, reps, first, len) => read(strengthFIT({ ...x, endedAt: T0 + len * m, blocks: [{ items: [{ ex, done: Array.from({ length: n }, (_, i) => ({ w: 100, reps, t: T0 + (first + i * 5) * 1000 })) }] }] })).out.filter((r) => r.g === 225).map((r) => r.f);
const apart = (l) => l.every((s, i) => s[254] > s[6] && (!i || s[6] >= l[i - 1][254]));
{ const a = pile(3, 'plank', 60, 20, 40), b = pile(20, 'bb-bench', 8, 15, 6); ok(apart(a) && a.every((s) => s[254] - s[6] === 60 && s[0] === 60000), 'planks ticked off in the first minute: still one after the other, a minute each'); ok(apart(b) && b[19][254] + E0 <= T0 / 1000 + 360, 'twenty sets ticked off at once in a six-minute session: squeezed in, in order'); }
console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
