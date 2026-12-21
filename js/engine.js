// Workout engine: runs the clock, drives ERG targets, merges live device data and records 1 Hz samples.
import { Emitter } from './ble.js';
import { compile, targetAt } from './workouts.js';
import { virtualSpeed } from './metrics.js';
import { saveLive } from './store.js';
import { PowerSmoother, PaceSmoother } from './smooth.js';

// A phone run shows the Stryd's power the way the watch does by default: 10 s, steadied (js/smooth.js).
const RUN_AVG = 10;

// ?speed=N fast-forwards the clock (testing only).
const SPEED = Math.max(1, +new URLSearchParams(globalThis.location?.search || '').get('speed') || 1);

// Heart rate: each source's newest reading is used only while it is fresh. A source that stops sending (strap off the
// skin, watch out of reach) used to keep its last number on the screen, in the HR line and in every second of the ride
// record (avg/max HR, relative effort, TRIMP, W per beat) for as long as the silence lasted.
// With two sources a chest strap wins over the Apple Watch (optical wrist heart rate lags a strap by several seconds at
// an effort change, and the watch's own samples arrive a few seconds apart): a strap of its own, else the watch loses to
// a strap paired to the trainer / PM5. `live.hrSrc` says which one is shown: 'strap' | 'trainer' | 'watch'.
export const HR_FRESH_MS = 6000;

export class Session extends Emitter {
  constructor({ workout, settings, trainer, stryd, hr, cad }) {
    super();
    this.workout = workout;
    this.settings = settings;
    this.sport = workout.sport;
    this.ref = this.sport === 'run' ? settings.cp : settings.ftp;
    this.compiled = compile(workout, this.ref);
    this.trainer = trainer; this.stryd = stryd; this.hr = hr; this.cad = cad || null;
    this.state = 'ready';          // ready | running | paused | done
    this.pauseReason = null;
    this.elapsed = 0;              // active seconds
    this.samples = [];
    this.bias = 100;               // intensity %
    this.mode = 'erg';             // 'erg' (trainer holds the target) | 'slope' (you ride a hill; grade %)
    this.grade = 0;
    this.live = { power: 0, cadence: 0, hr: null, hrSrc: null, speed: 0 };
    this._hrIn = {};               // 'dev' (the heart-rate device) / 'trainer' → { v, at } newest reading
    this.pw = [];                  // [time, watts] of every power reading in the last few seconds → 3 s average
    this.runPw = new PowerSmoother();   // runs: the Stryd's power and pace, steadied like on the watch
    this.runPace = new PaceSmoother();
    this.dist = 0;
    this._zeroSince = null;
    this._lastTarget = null;
    this._lastStep = -1;
    this.startedAt = null;
    this.id = null;
  }

  get primary() { return this.sport === 'run' ? this.stryd : this.trainer; }
  get canErg() { return this.sport === 'bike' && !!this.trainer?.canErg; }
  get canGrade() { return this.canErg && typeof this.trainer.setGrade === 'function'; }
  get erg() { return this.mode === 'erg'; }

  attach() {
    this._bind();
    this._timer = setInterval(() => this._loop(), 250);
    this._last = performance.now();
    this._applyTarget(true);
  }

  // Swap in devices connected after the workout opened (or after a resume).
  rebind({ trainer, stryd, hr, cad }) {
    (this._offs || []).forEach((f) => f());
    this.trainer = trainer; this.stryd = stryd; this.hr = hr; this.cad = cad || null;
    this._bind();
    this._applyTarget(true);
  }

  _bind() {
    const src = this.primary;
    this._offs = [];
    if (src) this._offs.push(src.on('data', (d) => {
      if (d.power != null) { this.live.power = d.power; this._notePower(d.power); }
      if (d.cadence != null && !this._ownCad()) this.live.cadence = d.cadence;
      if (d.speed != null) { this.live.speed = d.speed; if (this.sport === 'run') this.runPace.add(Date.now() / 1000, d.speed); }
      if (d.distance != null) this.live.deviceDist = d.distance;
      if (d.hr != null) this._noteHr('trainer', d.hr);
    }));
    if (this.hr) this._offs.push(this.hr.on('data', (d) => { if (d.hr != null) this._noteHr('dev', d.hr); }));
    // A separate cadence sensor (bike only) wins over the trainer's / PM5's cadence while it's connected.
    if (this.cad && this.sport === 'bike') this._offs.push(this.cad.on('data', (d) => { if (d.cadence != null) this.live.cadence = d.cadence; }));
  }

  _noteHr(src, v, now = Date.now()) {
    if (!(v > 0 && v < 250)) return;
    this._hrIn[src] = { v, at: now };
    this._pickHr(now);
  }

  _pickHr(now = Date.now()) {
    const fresh = (x) => x && now - x.at <= HR_FRESH_MS ? x : null;
    const dev = fresh(this._hrIn.dev), tr = fresh(this._hrIn.trainer);
    const watch = this.hr?.kind === 'watch';
    const pick = watch ? (tr ? [tr, 'trainer'] : dev ? [dev, 'watch'] : null) : (dev ? [dev, 'strap'] : tr ? [tr, 'trainer'] : null);
    this.live.hr = pick ? pick[0].v : null;
    this.live.hrSrc = pick ? pick[1] : null;
  }

  _ownCad() { return this.sport === 'bike' && this.cad?.state === 'connected'; }

  detach() { clearInterval(this._timer); (this._offs || []).forEach((f) => f()); }

  targetNow() {
    const { step, watts } = targetAt(this.compiled, Math.min(this.elapsed, this.compiled.total - 0.001));
    const scaled = this.workout.test ? watts : Math.round(watts * this.bias / 100);
    return { step, watts: scaled };
  }

  start() {
    if (this.state !== 'ready') return;
    this.state = 'running';
    this.startedAt = Date.now();
    this.id = 'r' + this.startedAt;
    this.emit('state', this.state);
    this._applyTarget(true);
  }

  pause(reason = 'manual') {
    if (this.state !== 'running') return;
    this.state = 'paused'; this.pauseReason = reason;
    if (this.canErg && this.erg) this.trainer.setErg(Math.round(this.ref * 0.5)).catch(() => {});
    if (this.primary?.kind === 'sim') this.primary.paused = reason === 'manual';
    this.emit('state', this.state);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'running'; this.pauseReason = null; this._zeroSince = null;
    if (this.primary?.kind === 'sim') this.primary.paused = false;
    this._applyTarget(true);
    this.emit('state', this.state);
  }

  skip() {
    const { step } = this.targetNow();
    const next = this.compiled.steps[step.i + 1];
    if (!next) return this.finish();
    // Skipped time is not counted as ridden; jump the clock to the next step.
    this.elapsed = next.start;
    this._applyTarget(true);
    this.emit('tick');
  }

  setBias(delta) { this.bias = Math.max(50, Math.min(130, this.bias + delta)); this._applyTarget(true); this.emit('tick'); }

  // ERG ⇄ Slope. In Slope the target still shows; you hold it with gears/cadence against the hill.
  setMode(mode) {
    if (!this.canErg) return;
    this.mode = mode === 'slope' && this.canGrade ? 'slope' : 'erg';
    this._applyTarget(true);
    this.emit('tick');
  }
  toggleErg() { this.setMode(this.erg ? 'slope' : 'erg'); }

  setGrade(pct) {
    this.grade = Math.max(-10, Math.min(20, Math.round(pct * 2) / 2));
    if (this.mode !== 'slope') return this.setMode('slope');
    this._applyTarget(true);
    this.emit('tick');
  }

  finish() {
    if (this.state === 'done') return;
    this.state = 'done';
    if (this.canErg) this.trainer.setErg(Math.round(this.ref * 0.45)).catch(() => {});
    this.detach();
    this.emit('state', this.state);
  }

  // Shown power = a true 3-second average (Korey: "use 3 second average on updating watts as shown power"), time-weighted
  // over every reading the trainer / PM5 / Stryd sent — each value counts for as long as it stood — in ERG and Slope,
  // riding or paused. A PM5 sends one number per stroke and a KICKR about 4 a second, so a plain mean of readings
  // would lean towards whichever sends more often.
  _notePower(p, now = Date.now()) {
    if (this.sport === 'run') this.runPw.add(now / 1000, p, (this.live.speed || 0) > 1);
    this.pw.push([now, Math.max(0, p)]);
    while (this.pw.length > 2 && this.pw[1][0] <= now - 3000) this.pw.shift();
  }
  power3(now = Date.now()) {
    // Runs (Korey: "The Stryd pod live data is still inconsistent and bouncing too much"): every reading counted once
    // over 10 s, a real change followed at once, ±2 W of slack in the number; 0 when the pod has been silent for 6 s.
    if (this.sport === 'run' && this.runPw.rs.length) return this.runPw.shown(RUN_AVG, now / 1000) ?? 0;
    const pw = this.pw, from = now - 3000;
    if (!pw.length) return Math.round(this.live.power || 0);
    let sum = 0, dur = 0;
    for (let i = 0; i < pw.length; i++) {
      const a = Math.max(pw[i][0], from), b = i + 1 < pw.length ? pw[i + 1][0] : now;
      if (b > a) { sum += pw[i][1] * (b - a); dur += b - a; }
    }
    return Math.round(dur > 0 ? sum / dur : pw[pw.length - 1][1]);
  }

  // Runs: pace as m/s, from the Stryd's speed over 10 s in steady 5 s/mi steps (null without speed).
  paceSpeed(now = Date.now()) { return this.runPace.shownSpeed(now / 1000); }

  _applyTarget(force) {
    const { watts } = this.targetNow();
    if (this.primary?.setRiderTarget) this.primary.setRiderTarget(watts);
    if (!this.canErg) return;
    if (this.mode === 'slope') {
      if (force || this.grade !== this._lastGrade) { this._lastGrade = this.grade; this._lastTarget = null; this.trainer.setGrade(this.grade).catch((e) => console.warn('grade write failed', e)); }
      return;
    }
    this._lastGrade = null;
    if (this.state === 'paused') return;
    if (force || watts !== this._lastTarget) {
      this._lastTarget = watts;
      this.trainer.setErg(watts).catch((e) => console.warn('ERG write failed', e));
    }
  }

  _loop() {
    const now = performance.now();
    const dt = (now - this._last) / 1000;
    this._last = now;
    this._pickHr();   // a source gone quiet stops counting (shown "–", recorded as no heart rate)
    const moving = (this.live.power || 0) > 0 || (this.live.cadence || 0) > 0;

    if (this.state === 'ready' && (this.live.power || 0) > 20) this.start();

    if (this.state === 'running' && this.settings.autoPause) {
      if (!moving) { this._zeroSince ??= now; if (now - this._zeroSince > 4000) this.pause('auto'); }
      else this._zeroSince = null;
    }
    if (this.state === 'paused' && this.pauseReason === 'auto' && (this.live.power || 0) > 20) this.resume();

    if (this.state !== 'running') { this.emit('tick'); return; }

    const before = Math.floor(this.elapsed);
    this.elapsed += Math.min(dt, 2) * SPEED;
    const after = Math.floor(this.elapsed);
    for (let s = before; s < after && s < this.compiled.total; s++) this._record(s);

    if (this.elapsed >= this.compiled.total) { this.finish(); return; }

    const { step } = this.targetNow();
    if (step.i !== this._lastStep) { this._lastStep = step.i; this.emit('step', step); }
    const remain = step.start + step.d - this.elapsed;
    this.emit('remain', remain, step);
    this._applyTarget(false);
    this.emit('tick');
  }

  _record(sec) {
    const { step, watts } = targetAt(this.compiled, Math.min(sec, this.compiled.total - 0.001));
    const target = this.workout.test ? watts : Math.round(watts * this.bias / 100);
    const power = Math.max(0, Math.round(this.live.power || 0));
    let speed;
    if (this.sport === 'bike') {
      speed = this.trainer?.kind === 'pm5' && this.live.speed ? this.live.speed : virtualSpeed(power, this.settings.weight, this.mode === 'slope' ? this.grade : 0);
    } else speed = this.live.speed || 0;
    if (this.trainer?.kind === 'pm5' && this.sport === 'bike' && this.live.deviceDist != null) {
      this._pmStart ??= this.live.deviceDist;
      this.dist = Math.max(this.dist, this.live.deviceDist - this._pmStart);
    } else this.dist += speed;
    this.samples.push({ t: this.samples.length, power, target, hr: this.live.hr || null, cadence: Math.round(this.live.cadence || 0), speed, dist: this.dist, step: step.i, ...(this.mode === 'slope' ? { grade: this.grade } : {}) });
    if (this.samples.length % 10 === 0) this.persist();
  }

  persist() {
    saveLive({ workoutId: this.workout.id, startedAt: this.startedAt, elapsed: this.elapsed, samples: this.samples,
      bias: this.bias, dist: this.dist, mode: this.mode, grade: this.grade, savedAt: Date.now() });
  }

  restore(live) {
    this.startedAt = live.startedAt; this.id = 'r' + live.startedAt;
    this.elapsed = live.elapsed; this.samples = live.samples || []; this.bias = live.bias || 100; this.dist = live.dist || 0;
    this.mode = live.mode || 'erg'; this.grade = live.grade || 0;
    this.state = 'paused'; this.pauseReason = 'manual';
  }
}
