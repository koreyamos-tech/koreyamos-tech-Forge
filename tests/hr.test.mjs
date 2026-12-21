// Heart rate: strap packet parsing (0x2A37) and which reading a ride uses (fresh only; a strap beats the watch).
// Run: node tests/hr.test.mjs
import { parseHRM, Emitter } from '../js/ble.js';
import { Session, HR_FRESH_MS } from '../js/engine.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const dv = (bytes) => new DataView(new Uint8Array(bytes).buffer);

// ---- parsing
ok(parseHRM(dv([0x00, 72]))?.hr === 72, 'uint8 value');
ok(parseHRM(dv([0x01, 0x2c, 0x01])) === null, 'uint16 300 bpm rejected as impossible');
ok(parseHRM(dv([0x01, 150, 0]))?.hr === 150, 'uint16 value');
ok(parseHRM(dv([0x16, 140, 0x80, 0x02]))?.hr === 140, 'contact detected + RR interval: value read, RR ignored');
ok(parseHRM(dv([0x04, 0])) === null, 'contact supported but not detected → no reading');
ok(parseHRM(dv([0x04, 88])) === null, 'no skin contact: a repeated last value is not used');
ok(parseHRM(dv([0x06, 131]))?.hr === 131, 'contact supported and detected');
ok(parseHRM(dv([0x00, 0])) === null, '0 bpm → no reading');
ok(parseHRM(dv([0x01, 140])) === null, 'short uint16 packet → no reading');
ok(parseHRM(dv([0x00])) === null, 'empty packet → no reading');

// ---- a ride's heart rate
const fake = (extra) => Object.assign(new Emitter(), { state: 'connected', data: {}, canErg: false, setErg: async () => {}, ...extra });
const w = { id: 't', name: 't', sport: 'bike', cat: 'Endurance', steps: [{ dur: 600, pct: 0.6 }] };
const mk = (hr, trainer = fake({ kind: 'pm5' })) => {
  const s = new Session({ workout: w, settings: { ftp: 200, cp: 250 }, trainer, stryd: null, hr, cad: null });
  s._bind();   // not attach(): no 250 ms loop in a test
  return { s, trainer };
};

{ // watch alone: used while fresh, dropped once it goes quiet
  const watch = fake({ kind: 'watch' });
  const { s } = mk(watch);
  watch.emit('data', { hr: 130 });
  ok(s.live.hr === 130 && s.live.hrSrc === 'watch', 'watch heart rate shown');
  s._pickHr(Date.now() + HR_FRESH_MS - 500);
  ok(s.live.hr === 130, 'still shown just inside the fresh window');
  s._pickHr(Date.now() + HR_FRESH_MS + 500);
  ok(s.live.hr === null && s.live.hrSrc === null, 'a quiet watch stops counting (no stale number held)');
  s._record(0);
  ok(s.samples[0].hr === null, 'the ride record gets no heart rate for that second');
}
{ // watch + a strap paired to the PM5: the strap wins; back to the watch when the strap goes quiet
  const watch = fake({ kind: 'watch' });
  const { s, trainer } = mk(watch);
  watch.emit('data', { hr: 120 });
  trainer.emit('data', { hr: 131, cadence: 80 });
  ok(s.live.hr === 131 && s.live.hrSrc === 'trainer', 'strap on the PM5 beats the watch');
  watch.emit('data', { hr: 122 });
  ok(s.live.hr === 131, 'a newer watch reading does not take over from a fresh strap');
  s._hrIn.trainer.at -= HR_FRESH_MS + 1000;
  watch.emit('data', { hr: 124 });
  ok(s.live.hr === 124 && s.live.hrSrc === 'watch', 'watch takes over when the strap goes quiet');
}
{ // its own strap beats the PM5's
  const strap = fake({ kind: 'hr' });
  const { s, trainer } = mk(strap);
  trainer.emit('data', { hr: 140 });
  ok(s.live.hr === 140 && s.live.hrSrc === 'trainer', 'PM5 strap used before the own strap sends');
  strap.emit('data', { hr: 142 });
  ok(s.live.hr === 142 && s.live.hrSrc === 'strap', 'own strap wins once it sends');
  trainer.emit('data', { hr: 0 });
  ok(s.live.hr === 142, '0 bpm from the trainer ignored');
}

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
