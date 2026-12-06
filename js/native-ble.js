// In the native iPhone app (Capacitor), give Forge a navigator.bluetooth backed by Apple's Core Bluetooth
// through @capacitor-community/bluetooth-le. It implements just the Web Bluetooth calls ble.js uses,
// so the trainer/BikeErg/Stryd/HR drivers run unchanged in Safari-less native mode.

const uuid = (u) => {
  if (typeof u === 'number') return `0000${u.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
  const s = String(u).toLowerCase();
  return s.length === 4 ? `0000${s}-0000-1000-8000-00805f9b34fb` : s;
};
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const toDV = (hex) => {
  if (hex instanceof DataView) return hex;
  const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
  const u8 = new Uint8Array(clean.length / 2);
  for (let i = 0; i < u8.length; i++) u8[i] = parseInt(clean.substr(i * 2, 2), 16);
  return new DataView(u8.buffer);
};

class Emitter {
  constructor() { this._h = {}; }
  addEventListener(ev, fn) { (this._h[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); }
  _emit(ev, e) { (this._h[ev] || []).forEach((f) => f(e)); }
}

export function installNativeBluetooth() {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.()) return false;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('BluetoothLe')) return false;
  const BLE = cap.registerPlugin ? cap.registerPlugin('BluetoothLe') : cap.Plugins?.BluetoothLe;
  if (!BLE) return false;
  let ready = null;
  const init = () => (ready ||= BLE.initialize({}));
  const listeners = new Map();
  const listen = async (key, fn) => { await listeners.get(key)?.remove?.(); listeners.set(key, await BLE.addListener(key, fn)); };

  class Characteristic extends Emitter {
    constructor(dev, svc, ch) { super(); this.dev = dev; this.svc = svc; this.uuid = ch; this.value = null; }
    async startNotifications() {
      await listen(`notification|${this.dev.id}|${this.svc}|${this.uuid}`, (ev) => {
        this.value = toDV(ev?.value);
        this._emit('characteristicvaluechanged', { target: this });
      });
      await BLE.startNotifications({ deviceId: this.dev.id, service: this.svc, characteristic: this.uuid });
      return this;
    }
    async writeValueWithResponse(buf) {
      const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer || buf);
      await BLE.write({ deviceId: this.dev.id, service: this.svc, characteristic: this.uuid, value: toHex(u8) });
    }
    writeValue(buf) { return this.writeValueWithResponse(buf); }
  }

  class Service {
    constructor(dev, s) { this.dev = dev; this.uuid = s.uuid; this.chars = (s.characteristics || []).map((c) => c.uuid.toLowerCase()); }
    async getCharacteristic(u) {
      const id = uuid(u);
      if (!this.chars.includes(id)) throw new DOMException(`No characteristic ${id}`, 'NotFoundError');
      return new Characteristic(this.dev, this.uuid, id);
    }
  }

  class Device extends Emitter {
    constructor(d) {
      super();
      this.id = d.deviceId; this.name = d.name || d.localName || 'Device';
      const dev = this;
      this.gatt = {
        connected: false,
        async connect() {
          await BLE.connect({ deviceId: dev.id });
          await listen(`disconnected|${dev.id}`, () => { dev.gatt.connected = false; dev._emit('gattserverdisconnected', { target: dev }); });
          dev.gatt.connected = true;
          const { services } = await BLE.getServices({ deviceId: dev.id });
          dev._services = (services || []).map((s) => ({ ...s, uuid: s.uuid.toLowerCase() }));
          return dev.gatt;
        },
        disconnect() { BLE.disconnect({ deviceId: dev.id }).catch(() => {}); dev.gatt.connected = false; },
        async getPrimaryService(u) {
          const id = uuid(u);
          const s = (dev._services || []).find((x) => x.uuid === id);
          if (!s) throw new DOMException(`No service ${id}`, 'NotFoundError');
          return new Service(dev, s);
        },
      };
    }
  }

  const bluetooth = {
    native: true,
    async requestDevice(opts = {}) {
      await init();
      // Core Bluetooth scans for "any of these services"; name-prefix filters ride along via the PM5/KICKR services.
      const services = [...new Set((opts.filters || []).flatMap((f) => f.services || []).map(uuid))];
      if ((opts.filters || []).some((f) => /PM5/i.test(f.namePrefix || ''))) services.push('ce060000-43e5-11e4-916c-0800200c9a66');
      const optionalServices = [...new Set([...(opts.optionalServices || []), ...services].map(uuid))];
      try {
        const d = await BLE.requestDevice({ services: services.length ? services : undefined, optionalServices });
        return new Device(d);
      } catch (e) {
        const err = new Error(e?.message || 'Cancelled');
        if (/cancel/i.test(err.message)) err.name = 'NotFoundError';
        throw err;
      }
    },
  };
  try { Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true }); } catch (e) { navigator.bluetooth = bluetooth; }
  return true;
}
