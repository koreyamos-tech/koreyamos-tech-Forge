// Native iPhone app ↔ Forge on Apple Watch (ForgeWatch plugin, native/forge-watch; watch app in native/forge-watch-app).
// - The watch can be the heart-rate source for rides: WatchHrDevice looks like a BleDevice with role 'hr'.
// - The phone keeps the watch up to date with CP, FTP and the run workouts (and which one is on today's calendar).
import { Emitter } from './ble.js';
import { compile } from './workouts.js';
import { put } from './store.js';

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
export function watchContext({ settings, runs, todayId, swims = [], todaySwim = null, lift = null, todayDate = null, days = null, swimDays = null, race = null }) {
  return JSON.stringify({ v: 1, at: Date.now(), cp: settings.cp, ftp: settings.ftp, today: todayId || null, workouts: runs.map((w) => toWatchWorkout(w, settings.cp)),
    swims: swims.map(toWatchSwim), todaySwim: todaySwim || null, swimLevel: settings.swim?.level || 1, lift: lift || null, ...(race ? { race } : {}),
    ...(todayDate ? { todayDate } : {}), ...(days ? { days } : {}), ...(swimDays ? { swimDays } : {}),
    // What the phone has received from the watch: the watch sends again any finished workout not listed here.
    got: watchGotIds() });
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
// ---------------------------------------------------------------- finished workouts from the watch ("info")
// Everything the watch sends with transferUserInfo (finished runs, strength, swims, heart rate of a mirrored session)
// arrives as one plugin event, "info". When the phone app wasn't open, the plugin holds those events and hands them
// all to the FIRST listener that registers — which used to be the swim one, so a run and a strength session done on
// the watch alone were thrown away (Korey, Dec 2026: "didn't show today's workouts completed … body tab"). Now one
// listener takes every event and passes each part to its handler, holding parts whose handler isn't registered yet.
// Each part it handles is remembered (`watchGotIds`, sent back in the watch context as `got`), so the watch can send
// again anything the phone never got.
const infoHandlers = {};
const infoWaiting = [];
let infoSub = null;
const GOT_KEY = 'forge.watchGot.v1';
const gotMem = {};      // also in memory: with storage full, the watch still hears it while the app is open
const readGot = () => { try { return { ...(JSON.parse(localStorage.getItem(GOT_KEY)) || {}), ...gotMem }; } catch { return { ...gotMem }; } };
// The same id the watch gives it: kind:at (ms) — plus ":f" for a strength "how did it feel" answer sent on its own.
export function infoId(key, d) { return d && d.at != null ? `${key}:${Math.round(+d.at)}${d.feelOnly ? ':f' : ''}` : null; }
function markGot(id) {
  if (!id) return;
  const g = readGot(), cut = Date.now() - 15 * 864e5;
  g[id] = gotMem[id] = Date.now();
  for (const k of Object.keys(g)) if (g[k] < cut) delete g[k];
  put(GOT_KEY, JSON.stringify(g));      // makes room when storage is full: unsaved, the watch would show "not on iPhone yet" for days
}
// Ids of watch results received in the last 14 days (newest 80), for the watch context.
export function watchGotIds() {
  const g = readGot(), cut = Date.now() - 14 * 864e5;
  return Object.entries(g).filter(([, t]) => t >= cut).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([k]) => k);
}
// After a result is recorded the watch context goes out again (debounced) so the watch hears `got` at once.
let gotHook = null, gotTimer = null;
export function onWatchGot(fn) { gotHook = fn; }
function runInfo(key, json) {
  let d; try { d = JSON.parse(json); } catch { return true; }   // bad JSON: nothing to keep
  const cb = infoHandlers[key];
  if (!cb) return false;
  const id = infoId(key, d);
  // Already handled (the watch sent it again before it heard back): never apply twice.
  if (id && readGot()[id]) { ackSoon(); return true; }
  try { cb(d); markGot(id); ackSoon(); } catch (e) { console.warn('watch ' + key, e); }
  return true;
}
function ackSoon() { clearTimeout(gotTimer); gotTimer = setTimeout(() => { try { gotHook?.(); } catch (e) { console.warn(e); } }, 600); }
function dispatchInfo(m) {
  for (const key of ['gymDone', 'runDone', 'swimDone', 'liftHr', 'runTrack']) {
    if (typeof m?.[key] !== 'string') continue;
    if (!runInfo(key, m[key])) infoWaiting.push([key, m[key]]);
  }
}
// The phone keeps every finished workout on its disk until this page says it has it (an event sent while the app was
// asleep could get lost). Called when Forge opens or comes back, and after each event. An older app build has neither call.
let heldTimer = null;
export async function takeHeld() {
  const W = plugin();
  if (!W) return 0;
  let items; try { items = (await W.pending())?.items; } catch { return 0; }
  if (!Array.isArray(items) || !items.length) return 0;
  const parts = items.flatMap((m) => Object.entries(m));
  const waiting = new Set(infoWaiting.map(([, j]) => j));
  const done = [];
  for (const [k, j] of parts) {
    let d; try { d = JSON.parse(j); } catch { continue; }
    // A run's record stays on the phone's disk until its run is on Strava: this page's storage is small and may drop it.
    const st = k === 'runTrack' && trackState ? trackState(d.at) : null, id = infoId(k, d);
    if (st === 'done') { markGot(id); done.push(id); continue; }
    if (st === 'missing' && readGot()[id]) { try { infoHandlers.runTrack?.(d); } catch (e) { console.warn('run record', e); } continue; }
    if (!waiting.has(j) && st !== 'here') dispatchInfo({ [k]: j });
    if (id && !st && readGot()[id]) done.push(id);
  }
  const ids = done.filter(Boolean);
  if (ids.length) { try { await W.ack({ ids }); } catch { /* next time */ } }
  return ids.length;
}
const heldSoon = () => { clearTimeout(heldTimer); heldTimer = setTimeout(takeHeld, 1500); };
// Forge was opened or came back: the context goes out again even if nothing in it changed (the watch checks on it what
// the phone still misses), and a watch in reach is asked for it directly.
export async function askWatch() {
  const W = plugin();
  if (!W) return;
  lastSent = '';
  try { await W.askWatch(); } catch { /* older app build */ }
  await takeHeld();
}
async function onInfo(key, cb) {
  const W = plugin();
  if (!W) return () => {};
  infoHandlers[key] = cb;
  for (let i = infoWaiting.length - 1; i >= 0; i--) if (infoWaiting[i][0] === key) { const [k, j] = infoWaiting.splice(i, 1)[0]; runInfo(k, j); }
  if (!infoSub) infoSub = W.addListener('info', (m) => { dispatchInfo(m); heldSoon(); });
  await infoSub;
  return () => { if (infoHandlers[key] === cb) delete infoHandlers[key]; };
}
// Heart rate of a mirrored session the phone finished ({ liftHr: JSON {id, avgHr, maxHr} }).
export const onWatchLiftHr = (cb) => onInfo('liftHr', cb);
// A strength workout finished on the watch ({ gymDone: JSON {at, start, secs, id, name, avgHr, maxHr, feel, exercises, sets} }).
export const onWatchGym = (cb) => onInfo('gymDone', cb);
// A run finished on the watch ({ runDone: JSON {at, start, name, secs, miles, avgPower, avgHr, comp, under, over, drift} }).
export const onWatchRunDone = (cb) => onInfo('runDone', cb);
// A watch run second by second ({ runTrack: JSON {v, at, start, outdoor, rows} }; same `at` as its runDone), for Strava.
// state(at) → 'done' | 'here' | 'missing': does this page still need that record, and has it got it?
let trackState = null;
export const onWatchRunTrack = (cb, state = null) => { trackState = state; return onInfo('runTrack', cb); };
// A swim finished on the watch ({ swimDone: JSON {at, id, name, level, meters, secs, done, feel} }).
export const onWatchSwim = (cb) => onInfo('swimDone', cb);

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
      // The watch leaves `hr` out once its newest sample is 15 s old: the tile then shows "—", not the last number.
      if (m.hr == null) { if (m.t != null && !m.ended && !m.events) this.data.hr = null; return; }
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
