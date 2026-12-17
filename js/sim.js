// Simulated devices so the app can be tried in Safari (no Bluetooth) and tested without hardware.
import { Emitter } from './ble.js';

export class SimDevice extends Emitter {
  constructor(role, flavor, settings) {
    super();
    this.role = role;
    this.flavor = flavor; // 'kickr' | 'pm5' | 'stryd' | 'hr' | 'cad'
    this.settings = settings;
    this.kind = 'sim';
    this.name = { kickr: 'KICKR (simulated)', pm5: 'BikeErg PM5 (simulated)', stryd: 'Stryd (simulated)', hr: 'HR strap (simulated)', cad: 'Cadence (simulated)' }[flavor];
    this.canErg = flavor === 'kickr';
    this.state = 'disconnected';
    this.target = null;
    this.riderTarget = 150;
    this.data = {};
    this._p = 0; this._hr = 70; this._dist = 0; this._drift = 0;
  }

  async request() {
    this.state = 'connecting'; this.emit('status', 'connecting');
    await new Promise((r) => setTimeout(r, 300));
    this.state = 'connected'; this.emit('status', 'connected', this.name);
    this._timer = setInterval(() => this._tick(), 1000);
  }

  disconnect() { clearInterval(this._timer); this.state = 'disconnected'; this.emit('status', 'disconnected'); }

  async setErg(w) { this.target = w; this.grade = null; this.riderTarget = w; }
  async setSim() { return this.setGrade(0); }
  async setGrade(g) { this.target = null; this.grade = g; }
  setRiderTarget(w) { this.riderTarget = w; }

  _tick() {
    const ref = this.flavor === 'stryd' ? (this.settings.cp || 280) : (this.settings.ftp || 250);
    if (this.paused) { this._p = 0; this._emit(0); return; }
    const goal = this.riderTarget || 0;
    const noise = (a) => (Math.random() * 2 - 1) * a;
    if (this.flavor === 'kickr' && this.target != null) {
      this._p += (goal - this._p) * 0.45;
      this._emit(Math.max(0, Math.round(this._p * (1 + noise(0.025)))));
    } else {
      // A human holding a target: overshoots, drifts, fades late in hard efforts.
      this._drift += noise(0.012); this._drift *= 0.92;
      this._p += (goal * (1 + this._drift) - this._p) * 0.35;
      this._emit(Math.max(0, Math.round(this._p * (1 + noise(0.06)))));
    }
    void ref;
  }

  _emit(power) {
    const ref = this.flavor === 'stryd' ? (this.settings.cp || 280) : (this.settings.ftp || 250);
    const hrGoal = 62 + 112 * Math.min(1.3, power / ref);
    this._hr += (hrGoal - this._hr) * 0.04;
    const d = {};
    if (this.flavor === 'hr') { this._emitData({ hr: Math.round(this._hr) }); return; }
    if (this.flavor === 'cad') { this._emitData({ cadence: Math.round(91 + noise3()) }); return; }
    d.power = power;
    if (this.flavor === 'stryd') {
      const kg = this.settings.weight || 82;
      d.speed = power > 0 ? power / (1.04 * kg) : 0;
      d.cadence = power > 0 ? Math.round(168 + noise3()) : 0;
    } else {
      d.cadence = power > 0 ? Math.round(88 + noise3()) : 0;
    }
    if (this.flavor === 'pm5') d.hr = Math.round(this._hr);
    this._emitData(d);
  }
  _emitData(d) { Object.assign(this.data, d); this.emit('data', d); }
}

const noise3 = () => (Math.random() * 2 - 1) * 3;
