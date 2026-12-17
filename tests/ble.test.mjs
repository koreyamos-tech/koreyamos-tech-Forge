// Cadence sensor maths (CSC crank data) and the ride using a separate sensor's cadence. Run: node tests/ble.test.mjs
import { parseCSC, BleDevice, Emitter } from '../js/ble.js';
import { Session } from '../js/engine.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const dv = (bytes) => new DataView(new Uint8Array(bytes).buffer);

// crank only: flags 0x02, revs u16, time u16 (1/1024 s)
ok(JSON.stringify(parseCSC(dv([0x02, 10, 0, 0, 4]))) === JSON.stringify({ revs: 10, t: 1024 }), 'crank-only CSC parsed');
// wheel + crank: flags 0x03, wheel revs u32 + time u16 come first
ok(parseCSC(dv([0x03, 1, 0, 0, 0, 0, 0, 7, 0, 0, 8]))?.revs === 7, 'wheel + crank CSC skips the wheel data');
ok(parseCSC(dv([0x01, 1, 0, 0, 0, 0, 0])) === null, 'wheel-only CSC gives no cadence');

const b = new BleDevice('cad');
b._crankRpm(100, 0);
ok(b._crankRpm(103, 2048) === 90, '3 revs in 2 s = 90 rpm');
ok(b._crankRpm(1, 2048 + 1024 * 2 / 3 | 0) != null, 'rev counter wrap handled');
b._crank = { revs: 5, t: 65000 };
ok(b._crankRpm(6, (65000 + 683) % 65536) === 90, 'time wrap handled (1 rev in 0.667 s = 90 rpm)');

// the ride takes cadence from the sensor while it's connected, else from the trainer
const fake = (extra) => Object.assign(new Emitter(), { state: 'connected', data: {}, canErg: false, setErg: async () => {}, ...extra });
const trainer = fake(), cad = fake();
const w = { id: 't', name: 't', sport: 'bike', cat: 'Endurance', steps: [{ dur: 600, pct: 0.6 }] };
const s = new Session({ workout: w, settings: { ftp: 200, cp: 250 }, trainer, stryd: null, hr: null, cad });
s._bind();
trainer.emit('data', { power: 150, cadence: 70 }); cad.emit('data', { cadence: 92 });
ok(s.live.cadence === 92 && s.live.power === 150, 'sensor cadence wins, trainer power kept');
trainer.emit('data', { cadence: 71 });
ok(s.live.cadence === 92, 'trainer cadence ignored while the sensor is connected');
cad.state = 'disconnected';
trainer.emit('data', { cadence: 73 });
ok(s.live.cadence === 73, 'trainer cadence back when the sensor drops');

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
