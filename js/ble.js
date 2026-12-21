// Bluetooth drivers: Wahoo KICKR (FTMS or legacy Wahoo ERG), Concept2 PM5 (BikeErg),
// Stryd footpod (Cycling Power + Running Speed/Cadence) and any standard heart-rate strap.
// All drivers emit the same 'data' shape: { power, cadence, hr, speed (m/s), distance (m) }.

const FTMS = 0x1826, FTMS_IBD = 0x2ad2, FTMS_CP = 0x2ad9;
const CPS = 0x1818, CPS_MEAS = 0x2a63;
const RSC = 0x1814, RSC_MEAS = 0x2a53;
const HRS = 0x180d, HR_MEAS = 0x2a37;
const CSC = 0x1816, CSC_MEAS = 0x2a5b;
const WAHOO_TRAINER = 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b';
const C2 = (n) => `ce06${n}-43e5-11e4-916c-0800200c9a66`;
const C2_ROWING = C2('0030');

export const hasBluetooth = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

export class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] ||= []).push(fn); return () => this.off(ev, fn); }
  off(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); }
  emit(ev, ...a) { (this._h[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); }
}

// GATT allows one operation at a time; queue every write.
class WriteQueue {
  constructor() { this.p = Promise.resolve(); }
  push(fn) { const run = this.p.then(fn, fn); this.p = run.catch(() => {}); return run; }
}

const ROLE_FILTERS = {
  trainer: {
    filters: [{ services: [FTMS] }, { namePrefix: 'KICKR' }, { namePrefix: 'PM5' }, { namePrefix: 'Wahoo' }, { services: [CPS] }],
    optionalServices: [FTMS, CPS, HRS, C2_ROWING, C2('0010'), C2('0020')],
  },
  run: {
    filters: [{ namePrefix: 'Stryd' }, { services: [RSC] }],
    optionalServices: [CPS, RSC],
  },
  hr: {
    filters: [{ services: [HRS] }],
    optionalServices: [HRS],
  },
  // A separate cadence sensor (or a power meter used only for its cadence), like Zwift's "Cadence" pairing.
  cad: {
    filters: [{ services: [CSC] }, { services: [CPS] }],
    optionalServices: [CSC, CPS],
  },
};

export class BleDevice extends Emitter {
  constructor(role) {
    super();
    this.role = role;
    this.device = null;
    this.kind = null;          // 'ftms' | 'wahoo' | 'cps' | 'pm5' | 'stryd' | 'hr' | 'cad'
    this.name = '';
    this.state = 'disconnected';
    this.canErg = false;
    this.q = new WriteQueue();
    this.target = null;        // last ERG watts, re-applied after reconnect
    this.grade = null;         // last slope (%) in Slope mode, re-applied after reconnect
    this._crank = null; this._lastCrankChange = 0;
    this._wantConnected = false;
    this.data = {};
  }

  _set(state, msg) { this.state = state; this.emit('status', state, msg); }
  _data(d) { Object.assign(this.data, d); this.emit('data', d); }

  async request() {
    return this.use(await navigator.bluetooth.requestDevice(ROLE_FILTERS[this.role]));
  }

  // Any Web Bluetooth–shaped device: a real one from requestDevice, or a KICKR over WiFi (dircon.js).
  async use(device) {
    this.device = device;
    this.wifi = !!device.wifi;
    this.name = this.device.name || 'Device';
    this.device.addEventListener('gattserverdisconnected', () => this._onDrop());
    this._wantConnected = true;
    await this._connect();
  }

  async _connect() {
    this._set('connecting');
    this._wahooSim = false;
    const server = await this.device.gatt.connect();
    this.server = server;
    if (this.role === 'hr') await this._setupHR(server);
    else if (this.role === 'run') await this._setupStryd(server);
    else if (this.role === 'cad') await this._setupCadence(server);
    else await this._setupTrainer(server);
    this._set('connected', this.name);
    if (this.target != null && this.canErg) this.setErg(this.target).catch(() => {});
    else if (this.grade != null && this.canErg) this.setGrade(this.grade).catch(() => {});
  }

  async _onDrop() {
    if (!this._wantConnected) { this._set('disconnected'); return; }
    this._set('reconnecting');
    for (let i = 0; i < 8 && this._wantConnected; i++) {
      await new Promise((r) => setTimeout(r, 1000 * Math.min(1 + i, 5)));
      try { await this._connect(); return; } catch (e) { /* retry */ }
    }
    this._set('disconnected', 'Lost connection');
  }

  disconnect() {
    this._wantConnected = false;
    try { this.device?.gatt?.disconnect(); } catch (e) {}
    this._set('disconnected');
  }

  async _svc(server, uuid) { try { return await server.getPrimaryService(uuid); } catch (e) { return null; } }
  async _notify(svc, uuid, fn) {
    const ch = await svc.getCharacteristic(uuid);
    ch.addEventListener('characteristicvaluechanged', (e) => fn(e.target.value));
    await ch.startNotifications();
    return ch;
  }

  // ---------- Trainer: PM5 first, then FTMS, then legacy Wahoo / plain power meter ----------
  async _setupTrainer(server) {
    const c2 = await this._svc(server, C2_ROWING);
    if (c2) return this._setupPM5(c2);

    const ftms = await this._svc(server, FTMS);
    if (ftms) {
      this.kind = 'ftms';
      await this._notify(ftms, FTMS_IBD, (dv) => this._data(parseIBD(dv)));
      try {
        this.cp = await ftms.getCharacteristic(FTMS_CP);
        this.cp.addEventListener('characteristicvaluechanged', () => {});
        await this.cp.startNotifications();
        await this._write(this.cp, [0x00]);       // request control
        await this._write(this.cp, [0x07]);       // start / resume
        this.canErg = true;
      } catch (e) { console.warn('FTMS control unavailable', e); this.canErg = false; }
      // Many KICKRs report cadence more reliably over CPS; use it only to fill cadence gaps.
      return;
    }

    const cps = await this._svc(server, CPS);
    if (!cps) throw new Error('No power service found on this device');
    this.kind = 'cps';
    await this._notify(cps, CPS_MEAS, (dv) => this._data(this._parseCPS(dv)));
    try {
      this.wahoo = await cps.getCharacteristic(WAHOO_TRAINER);
      await this.wahoo.startNotifications();
      await this._write(this.wahoo, [0x20, 0xee, 0xfc]); // unlock
      this.kind = 'wahoo';
      this.canErg = true;
    } catch (e) { this.canErg = false; }
  }

  async _setupPM5(svc) {
    this.kind = 'pm5';
    this.canErg = false; // BikeErg damper is manual; rider holds the target
    await this._notify(svc, C2('0031'), (dv) => {
      if (dv.byteLength >= 6) this._data({ distance: (dv.getUint8(3) | (dv.getUint8(4) << 8) | (dv.getUint8(5) << 16)) / 10 });
    });
    await this._notify(svc, C2('0032'), (dv) => {
      if (dv.byteLength < 7) return;
      const speed = dv.getUint16(3, true) / 1000;
      const cadence = dv.getUint8(5);
      const hr = dv.getUint8(6);
      const d = { speed, cadence };
      if (hr && hr !== 255) d.hr = hr;
      this._data(d);
    });
    await this._notify(svc, C2('0036'), (dv) => {
      if (dv.byteLength >= 5) this._data({ power: dv.getUint16(3, true) });
    });
  }

  // ---------- Stryd ----------
  async _setupStryd(server) {
    this.kind = 'stryd';
    const cps = await this._svc(server, CPS);
    if (cps) await this._notify(cps, CPS_MEAS, (dv) => { const d = this._parseCPS(dv); delete d.cadence; this._data(d); });
    const rsc = await this._svc(server, RSC);
    if (rsc) await this._notify(rsc, RSC_MEAS, (dv) => this._data(parseRSC(dv)));
    if (!cps && !rsc) throw new Error('This does not look like a Stryd');
  }

  // ---------- Heart rate ----------
  async _setupHR(server) {
    this.kind = 'hr';
    const s = await this._svc(server, HRS);
    if (!s) throw new Error('No heart-rate service');
    await this._notify(s, HR_MEAS, (dv) => { const d = parseHRM(dv); if (d) this._data(d); });
  }

  // ---------- Cadence sensor (CSC crank data, or a power meter's crank data) ----------
  async _setupCadence(server) {
    this.kind = 'cad';
    const csc = await this._svc(server, CSC);
    if (csc) {
      await this._notify(csc, CSC_MEAS, (dv) => {
        const c = parseCSC(dv);
        if (c) { const r = this._crankRpm(c.revs, c.t); if (r != null) this._data({ cadence: r }); }
      });
      return;
    }
    const cps = await this._svc(server, CPS);
    if (!cps) throw new Error('No cadence service found on this sensor');
    await this._notify(cps, CPS_MEAS, (dv) => { const d = this._parseCPS(dv); if (d.cadence != null) this._data({ cadence: d.cadence }); });
  }

  // Crank revolutions + event time (1/1024 s) → rpm; 0 after 2.5 s without a new revolution.
  _crankRpm(revs, t) {
    const now = performance.now();
    let out = null;
    if (this._crank) {
      const dRev = (revs - this._crank.revs + 65536) % 65536;
      const dt = ((t - this._crank.t + 65536) % 65536) / 1024;
      if (dRev > 0 && dt > 0) { out = Math.round((dRev / dt) * 60); this._lastCrankChange = now; }
      else if (now - this._lastCrankChange > 2500) out = 0;
    }
    this._crank = { revs, t };
    return out;
  }

  _write(ch, bytes) {
    const buf = new Uint8Array(bytes);
    return this.q.push(() => (ch.writeValueWithResponse ? ch.writeValueWithResponse(buf) : ch.writeValue(buf)));
  }

  // ---------- Control ----------
  async setErg(watts) {
    watts = Math.max(0, Math.round(watts));
    this.target = watts; this.grade = null;
    if (!this.canErg || this.state !== 'connected') return;
    if (this.kind === 'ftms') return this._write(this.cp, [0x05, watts & 255, (watts >> 8) & 255]);
    this._wahooSim = false;
    if (this.kind === 'wahoo') return this._write(this.wahoo, [0x42, watts & 255, (watts >> 8) & 255]);
  }

  // Flat-road "free ride" (ERG off).
  async setSim() { return this.setGrade(0); }

  // Slope mode: the trainer adds resistance like a hill of `pct` % (−10…+20). The KICKR Bike also tilts to match,
  // the same way it does in Zwift (it follows the FTMS simulation grade).
  //   FTMS 0x11 Indoor Bike Simulation: wind sint16 (0.001 m/s), grade sint16 (0.01 %), Crr uint8 (0.0001), Cw uint8 (0.01 kg/m).
  //   Wahoo legacy: 0x43 sim mode (weight kg×100, Crr×10000, Cw×1000) once, then 0x46 grade as (g+1)×32768 with g a
  //   fraction — from public reverse engineering of the Wahoo protocol; only used on old firmware without FTMS.
  async setGrade(pct) {
    pct = Math.max(-10, Math.min(20, Math.round(pct * 10) / 10));
    this.target = null; this.grade = pct;
    if (!this.canErg || this.state !== 'connected') return;
    if (this.kind === 'ftms') {
      const g = Math.round(pct * 100) & 0xffff;
      return this._write(this.cp, [0x11, 0, 0, g & 255, g >> 8, 40, 51]);
    }
    if (this.kind === 'wahoo') {
      if (!this._wahooSim) {
        const kg = Math.round((this.riderKg || 82) + 9) * 100;
        await this._write(this.wahoo, [0x43, kg & 255, kg >> 8, 40, 0, 0x02, 0x02]); // Crr 0.004, Cw 0.514
        this._wahooSim = true;
      }
      const v = Math.max(0, Math.min(65535, Math.round((pct / 100 + 1) * 32768)));
      return this._write(this.wahoo, [0x46, v & 255, v >> 8]);
    }
  }

  _parseCPS(dv) {
    const f = dv.getUint16(0, true);
    const out = { power: dv.getInt16(2, true) };
    let i = 4;
    if (f & 0x01) i += 1;
    if (f & 0x04) i += 2;
    if (f & 0x10) i += 6;
    if (f & 0x20 && dv.byteLength >= i + 4) {
      const r = this._crankRpm(dv.getUint16(i, true), dv.getUint16(i + 2, true));
      if (r != null) out.cadence = r;
    }
    return out;
  }
}

export function parseIBD(dv) {
  const f = dv.getUint16(0, true);
  let i = 2;
  const out = {};
  if (!(f & 0x0001)) { out.speed = dv.getUint16(i, true) / 100 / 3.6; i += 2; }
  if (f & 0x0002) i += 2;
  if (f & 0x0004) { out.cadence = dv.getUint16(i, true) / 2; i += 2; }
  if (f & 0x0008) i += 2;
  if (f & 0x0010) i += 3;
  if (f & 0x0020) i += 2;
  if (f & 0x0040) { out.power = dv.getInt16(i, true); i += 2; }
  if (f & 0x0080) i += 2;
  if (f & 0x0100) i += 5;
  if (f & 0x0200) { const hr = dv.getUint8(i); if (hr) out.hr = hr; i += 1; }
  return out;
}

// Heart Rate Measurement (0x2A37): flags bit 0 = the value is uint16 (else uint8), bits 1–2 = sensor contact
// (0b10 = the strap can tell and it is NOT touching the skin: the value is meaningless — many straps send 0 or keep
// repeating the last number). A reading without contact, a 0 or a short packet gives null (nothing sent, so the ride
// treats the strap as quiet). Energy expended and RR intervals that may follow aren't used.
export function parseHRM(dv) {
  if (dv.byteLength < 2) return null;
  const f = dv.getUint8(0);
  if ((f & 0x06) === 0x04) return null;
  if (f & 1 && dv.byteLength < 3) return null;
  const hr = f & 1 ? dv.getUint16(1, true) : dv.getUint8(1);
  return hr > 0 && hr < 250 ? { hr } : null;
}

// CSC Measurement (0x2A5B): flags, [wheel revs u32 + time u16], [crank revs u16 + time u16 (1/1024 s)].
export function parseCSC(dv) {
  const f = dv.getUint8(0);
  let i = 1;
  if (f & 0x01) i += 6;
  if (!(f & 0x02) || dv.byteLength < i + 4) return null;
  return { revs: dv.getUint16(i, true), t: dv.getUint16(i + 2, true) };
}

export function parseRSC(dv) {
  const f = dv.getUint8(0);
  const out = { speed: dv.getUint16(1, true) / 256, cadence: dv.getUint8(3) };
  let i = 4;
  if (f & 1) i += 2;
  if (f & 2 && dv.byteLength >= i + 4) out.distance = dv.getUint32(i, true) / 10;
  return out;
}
