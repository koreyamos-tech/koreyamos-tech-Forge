import { fakeKickr, nodeTransport } from './fake-kickr.mjs';
const R = new URL('../js/', import.meta.url).href;
const { DirconDevice, Parser, encode } = await import(R + 'dircon.js');
const { BleDevice } = await import(R + 'ble.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// parser: two messages glued + split
{ const got = []; const p = new Parser((m) => got.push(m)); const a = encode(4, 7, new Uint8Array([9, 9])), b = encode(6, 0, new Uint8Array(20)); const all = new Uint8Array([...a, ...b]); p.push(all.subarray(0, 3)); p.push(all.subarray(3, 13)); p.push(all.subarray(13)); ok(got.length === 2 && got[0].seq === 7 && got[1].payload.length === 20, 'parser reassembles split/glued messages'); }

for (const ftms of [true, false]) {
  const k = await fakeKickr({ ftms });
  const dev = new BleDevice('trainer');
  const data = []; const status = [];
  dev.on('data', (d) => data.push(d)); dev.on('status', (s) => status.push(s));
  await dev.use(new DirconDevice({ name: 'KICKR TEST', host: '127.0.0.1', port: k.port }, nodeTransport));
  ok(dev.state === 'connected' && dev.wifi, `${ftms ? 'FTMS' : 'legacy Wahoo'}: connected over WiFi as ${dev.kind}`);
  ok(dev.canErg, `${ftms ? 'FTMS' : 'legacy'}: ERG available`);
  await dev.setErg(235); await wait(400);
  const w = k.st.writes.map((x) => x.v);
  if (ftms) {
    ok(JSON.stringify(w.slice(0, 2)) === '[[0],[7]]', 'FTMS: request control + start sent');
    ok(w.some((v) => v[0] === 5 && (v[1] | (v[2] << 8)) === 235), 'FTMS: ERG 235 W written');
    ok(data.some((d) => d.power === 235 && d.cadence === 90), `FTMS: live power/cadence flowing (${JSON.stringify(data.at(-1))})`);
    // drop the WiFi link: BleDevice must reconnect and re-apply ERG
    const before = k.st.conns; k.dropAll(); await wait(3500);
    ok(status.includes('reconnecting') && dev.state === 'connected' && k.st.conns > before, 'reconnects after WiFi drop');
    ok(k.st.writes.slice(-1)[0].v[0] === 5, 're-applies ERG target after reconnect');
  } else {
    ok(w.some((v) => v[0] === 0x20) && w.some((v) => v[0] === 0x42 && (v[1] | (v[2] << 8)) === 235), 'legacy: unlock + Wahoo ERG 235 W written');
  }
  // Slope mode: 4.5 % hill (KICKR Bike tilts to the FTMS simulation grade)
  await dev.setGrade(4.5); await wait(300);
  const last = k.st.writes.slice(-2).map((x) => x.v);
  if (ftms) ok(JSON.stringify(last[1]) === JSON.stringify([0x11, 0, 0, 0xc2, 0x01, 40, 51]), `FTMS: grade 4.5 % sent as simulation params ${JSON.stringify(last[1])}`);
  else ok(last[0][0] === 0x43 && last[1][0] === 0x46 && (last[1][1] | (last[1][2] << 8)) === Math.round(1.045 * 32768), `legacy: sim mode + grade 4.5 % ${JSON.stringify(last)}`);
  await dev.setGrade(-2); await wait(200);
  if (ftms) { const v = k.st.writes.at(-1).v; ok(((v[3] | (v[4] << 8)) << 16 >> 16) === -200, 'FTMS: downhill −2 % encodes as signed −200'); }
  await dev.setErg(200); await wait(200);
  ok(k.st.writes.at(-1).v[0] === (ftms ? 5 : 0x42), 'back to ERG after Slope');
  dev.disconnect(); await wait(100);
  ok(k.st.sockets.size === 0, 'disconnect closes the socket');
  k.srv.close();
}
// nobody home
{ const dev = new DirconDevice({ name: 'x', host: '127.0.0.1', port: 1 }, nodeTransport); let err; try { await dev.gatt.connect(); } catch (e) { err = e; } ok(!!err, 'connect to a dead address fails cleanly: ' + err?.code); }
