// Native iPhone app ↔ Forge on Apple Watch (ForgeWatch plugin, native/forge-watch; watch app in native/forge-watch-app).
// - The watch can be the heart-rate source for rides: WatchHrDevice looks like a BleDevice with role 'hr'.
// - The phone keeps the watch up to date with CP, FTP and the run workouts (and which one is on today's calendar).
import { Emitter } from './ble.js';
import { compile } from './workouts.js';

function plugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : null;
  if (!cap?.isNativePlatform?.()) return null;
  if (cap.isPluginAvailable && !cap.isPluginAvailable('ForgeWatch')) return null;
  return (cap.registerPlugin ? cap.registerPlugin('ForgeWatch') : cap.Plugins?.ForgeWatch) || null;
}

export const watchLink = () => !!plugin();
export async function watchStatus() {
  const W = plugin();
  if (!W) return { supported: false };
  try { return await W.status(); } catch (e) { return { supported: false }; }
}

// A run workout in the watch's shape. Steps keep fractions of CP so the watch can turn them into watts.
export const toWatchWorkout = (w, cp) => ({
  id: w.id, name: w.name, cat: w.cat || '', desc: w.desc || '', mins: Math.round(compile(w, 1).total / 60),
  steps: w.steps.map((s) => ({ d: s.d, p: s.w ? s.w / cp : s.p, p2: s.w ? s.w / cp : (s.p2 ?? s.p), label: s.label || '' })),
});

// A swim in the watch's shape: steps are lengths of one stroke (free/breast/side, metres) or timed rests (seconds).
export const toWatchSwim = (w) => ({
  id: w.id, name: w.name, level: w.level || 1, mins: w.minutes, meters: w.meters, desc: w.desc || '',
  steps: w.steps.map((s) => ({ k: s.k, m: s.m || 0, s: s.s || 0, label: s.label || '', note: s.note || '' })),
});

// What the watch needs, as compact JSON.
// lift = today's gym workout in the watch's shape (gym.toWatchLift), or null.
// todayDate / days / swimDays: the next 7 days ('YYYY-MM-DD' → workout id) so the watch picks by its own date.
export function watchContext({ settings, runs, todayId, swims = [], todaySwim = null, lift = null, todayDate = null, days = null, swimDays = null }) {
  return JSON.stringify({ v: 1, at: Date.now(), cp: settings.cp, ftp: settings.ftp, today: todayId || null, workouts: runs.map((w) => toWatchWorkout(w, settings.cp)),
    swims: swims.map(toWatchSwim), todaySwim: todaySwim || null, swimLevel: settings.swim?.level || 1, lift: lift || null,
    ...(todayDate ? { todayDate } : {}), ...(days ? { days } : {}), ...(swimDays ? { swimDays } : {}) });
}

// Strength → "Do it on Apple Watch": the workout goes to the watch and Forge opens there in a strength workout.
export async function startWatchLift(lift) {
  const W = plugin();
  if (!W) throw new Error('Strength on the watch needs the Forge app');
  const st = await watchStatus();
  if (!st.paired) throw new Error('No Apple Watch is paired with this iPhone');
  if (!st.installed) throw new Error('Forge isn’t on your watch yet — open the Watch app on the iPhone → Forge → Install');
  await W.startLift({ lift: JSON.stringify({ at: Date.now(), lift }) });
}

// A strength session mirrored on phone + watch: the phone's state → the watch (message + application context).
export async function syncWatchLift(state) {
  const W = plugin();
  if (!W?.liftSync) return false;
  const r = await W.liftSync({ state: JSON.stringify(state) });
  return !!r?.sent;
}
// From the watch during a mirrored strength session: { mode:'lift', hr } every second, and { mode:'lift', events:[…] }.
export async function onWatchLift(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('live', (m) => { if (m.mode === 'lift') cb(m); });
  return () => sub?.remove?.();
}
// Heart rate of a mirrored session the phone finished ({ liftHr: JSON {id, avgHr, maxHr} }).
export async function onWatchLiftHr(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('info', (m) => { if (m.liftHr) { try { cb(JSON.parse(m.liftHr)); } catch (e) { /* bad JSON */ } } });
  return () => sub?.remove?.();
}

// A strength workout finished on the watch ({ gymDone: JSON {at, start, secs, id, name, avgHr, maxHr, feel, exercises, sets} }).
export async function onWatchGym(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('info', (m) => { if (m.gymDone) { try { cb(JSON.parse(m.gymDone)); } catch (e) { /* bad JSON */ } } });
  return () => sub?.remove?.();
}

// A run finished on the watch ({ runDone: JSON {at, start, name, secs, miles, avgPower, avgHr, comp, under, over, drift} }),
// queued like swims so it arrives even if the phone app was closed.
export async function onWatchRunDone(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('info', (m) => { if (m.runDone) { try { cb(JSON.parse(m.runDone)); } catch (e) { /* bad JSON */ } } });
  return () => sub?.remove?.();
}

// A swim finished on the watch ({ swimDone: JSON {at, id, name, level, meters, secs, done, feel} }). Sent with
// transferUserInfo, so it waits for the phone app and is delivered once.
export async function onWatchSwim(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('info', (m) => { if (m.swimDone) { try { cb(JSON.parse(m.swimDone)); } catch (e) { /* bad JSON */ } } });
  return () => sub?.remove?.();
}

// Run tab → start a run on the watch: Forge opens on the watch straight into it (workout null = just run, zones only).
export async function startWatchRun({ workout, outdoor, cp }) {
  const W = plugin();
  if (!W) throw new Error('Runs on the watch need the Forge app');
  const st = await watchStatus();
  if (!st.paired) throw new Error('No Apple Watch is paired with this iPhone');
  if (!st.installed) throw new Error('Forge isn’t on your watch yet — open the Watch app on the iPhone → Forge → Install');
  const start = JSON.stringify({ at: Date.now(), outdoor: !!outdoor, workout: workout ? toWatchWorkout(workout, cp) : null });
  await W.startRun({ start, outdoor: !!outdoor });
}

// Pause / resume a run on the watch, or start it past the watch's Stryd check ('pause' | 'resume' | 'start').
// Resolves false when the watch isn't in reach (or the app build is too old to know the command).
export async function watchRunControl(cmd) {
  const W = plugin();
  if (!W?.runControl) return false;
  try { return !!(await W.runControl({ cmd }))?.sent; } catch (e) { return false; }
}

// Live numbers from a run on the watch ({ mode:'run', t, hr, power, speed, dist, name, target, step, left },
// { hold, stryd } while on the Stryd check, { paused } while paused, or { ended, cancelled? }).
export async function onWatchRun(cb) {
  const W = plugin();
  if (!W) return () => {};
  const sub = await W.addListener('live', (m) => { if (m.mode === 'run') cb(m); });
  return () => sub?.remove?.();
}

let lastSent = '';
export async function sendWatchContext(json) {
  const W = plugin();
  if (!W) return false;
  const key = json.replace(/"at":\d+,/, '');
  if (key === lastSent) return false;
  try { const r = await W.setContext({ json }); if (r?.sent) lastSent = key; return !!r?.sent; } catch (e) { return false; }
}

// Heart rate from the watch, shaped like a BleDevice ('data' {hr}, 'status' events, state, name, kind).
export class WatchHrDevice extends Emitter {
  constructor() {
    super();
    this.role = 'hr'; this.kind = 'watch'; this.name = 'Apple Watch'; this.state = 'disconnected'; this.data = {};
    this._subs = []; this._timer = null; this._last = 0;
  }
  _set(state, msg) { this.state = state; this.emit('status', state, msg); }
  async request() {
    const W = plugin();
    if (!W) throw new Error('Apple Watch heart rate needs the Forge app');
    const st = await watchStatus();
    if (!st.paired) throw new Error('No Apple Watch is paired with this iPhone');
    if (!st.installed) throw new Error('Forge isn’t on your watch yet — open the Watch app on the iPhone → Forge → Install');
    this._set('connecting');
    this._subs.push(await W.addListener('live', (m) => {
      if (m.hr == null) return;
      this._last = Date.now();
      if (this.state !== 'connected') this._set('connected');
      this.data.hr = m.hr;
      this.emit('data', { hr: m.hr });
    }));
    await W.startRide();
    // The watch app needs a few seconds to start its workout; no heart rate for 25 s means it didn't.
    this._timer = setInterval(() => {
      const quiet = Date.now() - this._last;
      if (this.state === 'connecting' && quiet > 25e3 && this._last === 0) { this.disconnect(); this._set('disconnected', 'no heart rate from the watch — open Forge on the watch and tap Ride HR'); }
      else if (this.state === 'connected' && quiet > 8e3) this._set('reconnecting');
    }, 2000);
  }
  disconnect() {
    clearInterval(this._timer); this._timer = null;
    this._subs.forEach((s) => s?.remove?.()); this._subs = [];
    const W = plugin();
    if (W && this.state !== 'disconnected') W.stopRide().catch(() => {});
    this.state = 'disconnected';
  }
}
