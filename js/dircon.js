// Wahoo "Direct Connect" (DIRCON): KICKRs with WiFi/Ethernet carry their Bluetooth services over a TCP socket.
// This file speaks the protocol and wraps it in the same Web Bluetooth shape ble.js already drives
// (device.gatt.connect → getPrimaryService → getCharacteristic → startNotifications / writeValueWithResponse),
// so FTMS and Wahoo ERG work over WiFi with no driver changes.
//
// Discovery: Bonjour service "_wahoo-fitness-tnp._tcp" (TXT: ble-service-uuids, mac-address, serial-number).
// Framing: 6-byte header [version=1, message id, sequence, response code, length hi, length lo] + payload.
//   0x01 discover services   → payload: 16-byte service UUIDs
//   0x02 discover chars      → req: service UUID; resp: service UUID + (char UUID + properties byte)*
//   0x03 read                → req: char UUID; resp: char UUID + value
//   0x04 write               → req: char UUID + value
//   0x05 enable notify       → req: char UUID + 0x01/0x00
//   0x06 notification (unsolicited, from the trainer) → char UUID + value
// Sockets come from a transport: the native iPhone app's ForgeWifi plugin (Network.framework), or Node's net in tests.

export const SERVICE_TYPE = '_wahoo-fitness-tnp._tcp';
export const DEFAULT_PORT = 36866;
const MSG = { services: 1, chars: 2, read: 3, write: 4, notify: 5, notification: 6 };
const ERR = ['ok', 'unknown message', 'unexpected error', 'service not found', 'characteristic not found', 'operation not supported', 'write failed', 'unknown protocol'];
const PROP = { read: 1, write: 2, notify: 4 };

// ---------------------------------------------------------------- UUIDs (16 raw bytes, big-endian, like the BLE base UUID string)
export const fullUuid = (u) => {
  if (typeof u === 'number') return `0000${u.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
  const s = String(u).toLowerCase().replace(/^0x/, '');
  return s.length <= 4 ? `0000${s.padStart(4, '0')}-0000-1000-8000-00805f9b34fb` : s;
};
export const uuidBytes = (u) => { const h = fullUuid(u).replace(/-/g, ''); const b = new Uint8Array(16); for (let i = 0; i < 16; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };
export const bytesUuid = (b, o = 0) => { const h = Array.from(b.subarray(o, o + 16), (x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

// ---------------------------------------------------------------- framing
export function encode(id, seq, payload = new Uint8Array(0), code = 0) {
  const out = new Uint8Array(6 + payload.length);
  out.set([1, id, seq & 255, code, (payload.length >> 8) & 255, payload.length & 255]);
  out.set(payload, 6);
  return out;
}
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

// TCP delivers bytes in arbitrary chunks; collect them and hand out whole messages.
export class Parser {
  constructor(onMsg) { this.buf = new Uint8Array(0); this.onMsg = onMsg; }
  push(chunk) {
    this.buf = cat(this.buf, chunk);
    while (this.buf.length >= 6) {
      const len = (this.buf[4] << 8) | this.buf[5];
      if (this.buf.length < 6 + len) break;
      const m = { version: this.buf[0], id: this.buf[1], seq: this.buf[2], code: this.buf[3], payload: this.buf.slice(6, 6 + len) };
      this.buf = this.buf.slice(6 + len);
      this.onMsg(m);
    }
  }
}

// ---------------------------------------------------------------- Web Bluetooth–shaped wrapper
class Emitter {
  constructor() { this._h = {}; }
  addEventListener(ev, fn) { (this._h[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); }
  _emit(ev, e) { (this._h[ev] || []).forEach((f) => { try { f(e); } catch (x) { console.error(x); } }); }
}
const notFound = (what) => { const e = new Error(`No ${what}`); e.name = 'NotFoundError'; return e; };

class Characteristic extends Emitter {
  constructor(dev, service, uuid, props) { super(); this.dev = dev; this.service = service; this.uuid = uuid; this.properties = props; this.value = null; }
  async startNotifications() { await this.dev._req(MSG.notify, cat(uuidBytes(this.uuid), [1])); this.dev._subs.set(this.uuid, this); return this; }
  async stopNotifications() { this.dev._subs.delete(this.uuid); await this.dev._req(MSG.notify, cat(uuidBytes(this.uuid), [0])).catch(() => {}); return this; }
  async readValue() { const p = await this.dev._req(MSG.read, uuidBytes(this.uuid)); this.value = new DataView(p.slice(16).buffer); return this.value; }
  async writeValueWithResponse(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
    await this.dev._req(MSG.write, cat(uuidBytes(this.uuid), u8));
  }
  writeValue(buf) { return this.writeValueWithResponse(buf); }
  _notify(bytes) { this.value = new DataView(bytes.slice().buffer); this._emit('characteristicvaluechanged', { target: this }); }
}

class Service {
  constructor(dev, uuid, chars) { this.dev = dev; this.uuid = uuid; this._chars = chars; }
  async getCharacteristic(u) {
    const id = fullUuid(u), c = this._chars.find((x) => x.uuid === id);
    if (!c) throw notFound(`characteristic ${id}`);
    return (this.dev._charObjs[id] ||= new Characteristic(this.dev, this, id, c.props));
  }
}

// target: { name, host?, port? } as returned by discover(); transport: { open(target) → socket }
// socket: { send(u8) → Promise, close(), onData(fn(u8)), onClose(fn(err)) }
export class DirconDevice extends Emitter {
  constructor(target, transport) {
    super();
    this.target = target; this.transport = transport;
    this.name = target.name || 'KICKR (WiFi)'; this.id = `wifi:${target.name || target.host}`;
    this.wifi = true;
    this._seq = 0; this._pending = new Map(); this._subs = new Map(); this._charObjs = {}; this._services = [];
    const dev = this;
    this.gatt = {
      connected: false,
      connect: () => dev._open(),
      disconnect: () => dev._close(),
      getPrimaryService: async (u) => {
        const id = fullUuid(u), s = dev._services.find((x) => x.uuid === id);
        if (!s) throw notFound(`service ${id}`);
        return new Service(dev, id, s.chars);
      },
    };
  }

  async _open() {
    this._close(true);
    this._parser = new Parser((m) => this._onMsg(m));
    const sock = this.sock = await this.transport.open(this.target);
    sock.onData((u8) => { if (sock === this.sock) this._parser.push(u8); });
    sock.onClose(() => { if (sock === this.sock) this._dropped(); });
    this.gatt.connected = true;
    this._subs.clear(); this._charObjs = {};
    // Walk the GATT table once, like a Bluetooth connect does.
    const p = await this._req(MSG.services);
    const uuids = []; for (let i = 0; i + 16 <= p.length; i += 16) uuids.push(bytesUuid(p, i));
    this._services = [];
    for (const uuid of uuids) {
      let chars = [];
      try {
        const c = await this._req(MSG.chars, uuidBytes(uuid));
        for (let i = 16; i + 17 <= c.length; i += 17) chars.push({ uuid: bytesUuid(c, i), props: c[i + 16] });
      } catch (e) { chars = []; }
      this._services.push({ uuid, chars });
    }
    return this.gatt;
  }

  _close(quiet) {
    const s = this.sock; this.sock = null;
    for (const p of this._pending.values()) { clearTimeout(p.t); p.reject(new Error('Disconnected')); }
    this._pending.clear();
    if (s) { try { s.close(); } catch (e) {} }
    const was = this.gatt.connected; this.gatt.connected = false;
    if (was && !quiet) this._emit('gattserverdisconnected', { target: this });
  }
  _dropped() { if (!this.sock) return; this.sock = null; this._close(); }

  _req(id, payload = new Uint8Array(0)) {
    if (!this.sock) return Promise.reject(new Error('Not connected'));
    const seq = this._seq = (this._seq + 1) & 255;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this._pending.delete(seq); reject(new Error('KICKR didn’t answer over WiFi')); }, 5000);
      this._pending.set(seq, { id, resolve, reject, t });
      this.sock.send(encode(id, seq, payload)).catch((e) => { clearTimeout(t); this._pending.delete(seq); reject(e); });
    });
  }

  _onMsg(m) {
    if (m.id === MSG.notification) {
      if (m.payload.length < 16) return;
      this._subs.get(bytesUuid(m.payload, 0))?._notify(m.payload.subarray(16));
      return;
    }
    const p = this._pending.get(m.seq);
    if (!p || p.id !== m.id) return;
    clearTimeout(p.t); this._pending.delete(m.seq);
    if (m.code) p.reject(new Error(`KICKR: ${ERR[m.code] || `error ${m.code}`}`)); else p.resolve(m.payload);
  }
}

// ---------------------------------------------------------------- native iPhone transport (ForgeWifi Capacitor plugin)
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s || ''), (c) => c.charCodeAt(0));

export function nativeWifi() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (!cap?.isNativePlatform?.()) return null;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('ForgeWifi')) return null;
  const W = cap.registerPlugin ? cap.registerPlugin('ForgeWifi') : cap.Plugins?.ForgeWifi;
  if (!W) return null;
  const socks = new Map();
  let hooked = null;
  const hook = () => (hooked ||= Promise.all([
    W.addListener('data', (e) => socks.get(e.id)?.data(unb64(e.data))),
    W.addListener('closed', (e) => { const s = socks.get(e.id); socks.delete(e.id); s?.closed(e.error); }),
  ]));
  return {
    // KICKRs announcing Direct Connect on this WiFi network.
    async discover(seconds = 4) {
      const { devices = [] } = await W.browse({ type: SERVICE_TYPE, seconds });
      return devices.map((d) => ({ name: d.name, txt: d.txt || {} }));
    },
    async open(target) {
      await hook();
      const { id } = await W.connect(target.host ? { host: target.host, port: target.port || DEFAULT_PORT } : { name: target.name, type: SERVICE_TYPE });
      let onData = () => {}, onClose = () => {};
      socks.set(id, { data: (u8) => onData(u8), closed: (err) => onClose(err) });
      return {
        send: (u8) => W.send({ id, data: b64(u8) }),
        close: () => { socks.delete(id); W.close({ id }).catch(() => {}); },
        onData: (fn) => { onData = fn; },
        onClose: (fn) => { onClose = fn; },
      };
    },
  };
}
