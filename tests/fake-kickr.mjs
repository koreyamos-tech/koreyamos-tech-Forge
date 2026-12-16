// Simulated KICKR speaking Wahoo Direct Connect over TCP, written from the protocol description (not from dircon.js).
import net from 'net';
const U = (s) => `0000${s}-0000-1000-8000-00805f9b34fb`;
const ub = (u) => Buffer.from(u.replace(/-/g, ''), 'hex');
export function fakeKickr({ port = 0, ftms = true } = {}) {
  const services = ftms
    ? { [U('1826')]: [[U('2ad2'), 4], [U('2ad9'), 6]], [U('1818')]: [[U('2a63'), 4], ['a026e005-0a7d-4ab3-97fa-f1500f9feb8b', 6]] }
    : { [U('1818')]: [[U('2a63'), 4], ['a026e005-0a7d-4ab3-97fa-f1500f9feb8b', 6]] };
  const st = { writes: [], subs: new Set(), conns: 0, sockets: new Set() };
  const srv = net.createServer((sock) => {
    st.conns++; st.sockets.add(sock);
    let buf = Buffer.alloc(0);
    const sendRaw = (b) => { // split into ragged chunks to exercise reassembly
      let i = 0; while (i < b.length) { const n = 1 + Math.floor(Math.random() * 7); sock.write(b.subarray(i, i + n)); i += n; }
    };
    const msg = (id, seq, payload, code = 0) => sendRaw(Buffer.concat([Buffer.from([1, id, seq, code, payload.length >> 8, payload.length & 255]), payload]));
    const timer = setInterval(() => {
      if (st.subs.has(U('2ad2'))) { const p = Buffer.alloc(8); p.writeUInt16LE(0x44, 0); p.writeUInt16LE(3200, 2); p.writeUInt16LE(180, 4); p.writeInt16LE(st.erg || 150, 6); msg(6, 0, Buffer.concat([ub(U('2ad2')), p])); }
    }, 100);
    sock.on('close', () => { clearInterval(timer); st.sockets.delete(sock); st.subs.clear(); });
    sock.on('error', () => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        const len = (buf[4] << 8) | buf[5]; if (buf.length < 6 + len) break;
        const id = buf[1], seq = buf[2], p = buf.subarray(6, 6 + len); buf = buf.subarray(6 + len);
        const u = p.length >= 16 ? [...p.subarray(0, 16)].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5') : null;
        if (id === 1) msg(1, seq, Buffer.concat(Object.keys(services).map(ub)));
        else if (id === 2) { const cs = services[u]; if (!cs) msg(2, seq, Buffer.alloc(0), 3); else msg(2, seq, Buffer.concat([ub(u), ...cs.map(([c, pr]) => Buffer.concat([ub(c), Buffer.from([pr])]))])); }
        else if (id === 5) { if (p[16]) st.subs.add(u); else st.subs.delete(u); msg(5, seq, ub(u)); }
        else if (id === 4) {
          const v = [...p.subarray(16)]; st.writes.push({ u, v });
          if (u === U('2ad9') && v[0] === 0x05) st.erg = v[1] | (v[2] << 8);
          msg(4, seq, ub(u));
          if (u === U('2ad9') && st.subs.has(u)) msg(6, 0, Buffer.concat([ub(u), Buffer.from([0x80, v[0], 0x01])]));
        }
        else if (id === 3) msg(3, seq, Buffer.concat([ub(u), Buffer.from([1, 2])]));
        else msg(id, seq, Buffer.alloc(0), 1);
      }
    });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, st, port: srv.address().port, dropAll: () => st.sockets.forEach((s) => s.destroy()) })));
}
// Node transport with the same shape as the native plugin's
export const nodeTransport = {
  open: (t) => new Promise((res, rej) => {
    const s = net.connect(t.port, t.host, () => {
      let onData = () => {}, onClose = () => {};
      s.on('data', (d) => onData(new Uint8Array(d)));
      s.on('close', () => onClose());
      res({ send: (u8) => new Promise((ok) => s.write(Buffer.from(u8), ok)), close: () => s.destroy(), onData: (f) => { onData = f; }, onClose: (f) => { onClose = f; } });
    });
    s.once('error', rej);
  }),
};
