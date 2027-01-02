// Gym strength sessions: equipment profiles, workout builder, live session with rest timer and set ratings.
import { joining, joined } from '../store.js';
import { put } from '../store.js';
import * as TB from './tonalbuild.js';
import { EXERCISES, EQUIPMENT, PATTERNS, byId, canDo, bodyLeg, bodyCore } from './exercises.js';
import * as G from './engine.js';
import * as P from '../plan.js';
import { howTo } from './howto.js';
import { stone } from '../stones.js';

const KEY = 'forge.gym.v1', LIVE = 'forge.gym.live.v1';
const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mmss = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const restTxt = (s) => (s >= 60 ? `${Math.floor(s / 60)}${s % 60 ? ':' + String(s % 60).padStart(2, '0') : ''} min` : `${s} s`);
const DUR = [30, 45, 60, 75, 90];   // never under 30 min (Korey: strength can shrink to 30, no shorter)

let H;                 // helpers from main.js
let state = load();
// split / minutes: today's own (from the plan, or picked for the day), over what the place has saved. open: which folds are open.
const ui = { split: null, minutes: null, planned: false, tonal: false, seed: 0, plan: null, planKey: '', eqWas: null, open: new Set(['plan']) };   // eqWas: { id, equipment } before this visit's ticks, for Undo
let live = safe(() => JSON.parse(localStorage.getItem(LIVE)), null);
if (live) for (const b of live.blocks || []) for (const it of b.items) { live.seq ||= 0; if (it.u == null) it.u = 'x' + ++live.seq; it.done = (it.done || []).map((d, k) => d || { ...(it.plan[k] || { w: 0, reps: 0 }), rating: 'right', inferred: true }); }
let tick = null;

function load() {
  const s = safe(() => JSON.parse(localStorage.getItem(KEY)), null);
  return s && s.profiles?.length ? s : G.defaultState();
}
// Saved on this phone? (Makes room when the storage is full; the watch's results are confirmed only after this.)
// The session in progress too: sets the watch sent into it are nowhere else once it's told they are here.
export const persist = () => put(KEY, JSON.stringify(state)) && (!live || put(LIVE, JSON.stringify(live)));
function save({ sync = true } = {}) {
  persist();
  if (sync) pushSoon();
}
const stored = () => state.profiles.find((p) => p.id === state.activeProfile) || state.profiles[0];
const profile = stored;
// Equipment is saved the moment it is ticked. Each gym carries its own edit time (`at`), so the newest edit of each wins on every device.
function setEquipment(ids, equipment) {
  savePlace({ equipment: EQUIPMENT.map(([k]) => k).filter((k) => equipment.includes(k)) }, ids);
}
// ---- What each place keeps (Korey, Dec 28 2026: "save preferences similar to how fitbod lets you build for a location"):
// equipment, mostly dumbbells, time, focus, goal and the never-suggest list, each saved to that place the moment it's
// changed. A place that never had its own goal or list follows the shared ones from before (state.prefs).
function savePlace(patch, ids = [profile().id]) {
  const now = Date.now(), wait = unseen();
  state.profiles = state.profiles.map((x) => (ids.includes(x.id) ? { ...x, ...patch, ...(wait ? {} : { at: now }) } : x));
  if (wait) { early.push({ ids, patch, t: now }); put(EARLY, JSON.stringify(early)); } else state.profilesAt = now;
  save(); H?.onPlace?.();
}
// A change made before this phone has seen the other one's copy (Wi-Fi still connecting): stamped now, this older copy
// of the place, and this list of places, would replace the newer one as a whole. So the change waits with its own time
// and goes on top of what the first pull brings, unless that place was changed elsewhere later.
const EARLY = 'forge.gym.early.v1';
let early = safe(() => JSON.parse(localStorage.getItem(EARLY)), null) || [], seen = false;
const unseen = () => { const s = H?.settings?.() || {}; return !seen && !!s.relayUrl && !!s.relayKey; };
function applyEarly() {
  seen = true;
  if (!early.length) return false;
  for (const e of early) {
    let hit = false;
    state.profiles = state.profiles.map((x) => { if (!e.ids.includes(x.id) || (x.at || 0) > e.t) return x; hit = true; return { ...x, ...e.patch, at: e.t }; });
    if (hit) state.profilesAt = Math.max(state.profilesAt || 0, e.t);
  }
  early = []; safe(() => localStorage.removeItem(EARLY));
  return true;
}
const goalOf = (p) => (G.GOALS[p?.goal] ? p.goal : state.prefs.goal);
const neverOf = (p) => (Array.isArray(p?.exclude) ? p.exclude : state.prefs.exclude || []);
const prefsOf = (p) => ({ ...state.prefs, goal: goalOf(p), exclude: neverOf(p), restK: restK() });
// Rests between sets: his are a bit shorter than the book's; a week of one's own starts with the full ones. The same at every place.
const restK = () => state.prefs.restK || (P.isOwn(state.plan) ? 1 : 0.83);
const addedItem = (id, place, goal, light) => { const it = G.makeItem(id, null, G.exerciseStats(sessions(), bodyLb()), place, bodyLb(), goal, light); return { ...it, rest: G.cutRest(it.rest, restK()) }; };
const restRow = (goal, split) => { const k = restK(), [a, b, c] = G.restsOf(goal, split, k); return setRow('rest', 'Rest between sets', G.RESTS.find((x) => x[0] === k)?.[1] || `${Math.round(k * 100)}%`, `<div class="chips wrap">${G.RESTS.map(([v, n]) => chip(v === k, `data-rest="${v}"`, n)).join('')}</div><div class="gym-why">Now ${restTxt(a)} after the main lifts, ${b === c ? '' : `${restTxt(b)} after the other big ones, `}${restTxt(c)} after the small ones. Shorter rests mean more sets in the same time. Counts at every place.</div>`); };
const saveRest = (v) => { state.prefs = { ...state.prefs, restK: +v }; state.prefsAt = Date.now(); ui.tsend = null; save(); };
const focusOf = (p) => (G.SPLITS[G.splitKey(p?.split)] ? G.splitKey(p.split) : 'auto');
const neverAgain = (id, p = profile()) => savePlace({ exclude: [...new Set([...neverOf(p), id])] }, [p.id]);
export const placeName = (n) => String(n || '').replace(/ · /g, ' ');
const goalName = (k) => (k === 'tri' ? (H.raceShort?.() === 'Fitness' ? 'Endurance' : `${H.raceShort?.() || '70.3'} race`) : G.GOALS[k].label);   // 'Fitness' = no race
// Picking a gym is not an edit: it must never make this device's copy of the equipment look newer than another's.
// Undo is for the ticks just made, not ones from hours ago.
const undoable = (p) => ui.eqWas?.id === p.id && Date.now() - ui.eqWas.t < 6e5;
function setActive(id) { state.activeProfile = id; state.activeAt = Date.now(); ui.eqWas = null; }
// The place a running workout was started for: its plates and dumbbells, not those of the place the Lift screen shows now.
const livePlace = () => (live && state.profiles.find((x) => x.id === live.profileId)) || profile();
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const sessions = () => state.sessions.filter((s) => !s.deleted && s.endedAt);
const bodyLb = () => Math.round((H.settings().weight || 82) * 2.20462);
const wDisp = (ex, w) => (ex.load === 'bw' ? 'bodyweight' : ex.load === 'bwplus' ? (w ? `+${w} lb` : 'bodyweight') : `${w} lb${ex.load === 'db' ? ' each' : ''}`);
const repsDisp = (ex, r) => (ex.timed ? `${r} s` : `${r}${ex.uni ? '/side' : ''}`);

// ---------------------------------------------------------------- sync through the relay
let pushT;
function pushSoon() { clearTimeout(pushT); pushT = setTimeout(push, 1500); }
async function relay(path, body) {
  const s = H.settings();
  if (!s.relayUrl || !s.relayKey) return null;
  const r = await fetch(s.relayUrl.replace(/\/+$/, '') + path, { method: body ? 'POST' : 'GET', headers: { 'X-Forge-Key': s.relayKey, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`relay ${r.status}`);
  return r.json();
}
// (A new device reads before it writes, however slow the relay: nothing goes out until it has read once.)
async function push() { if (joining('gym')) { await pull(); if (joining('gym')) return; } try { const m = await relay('/forge/gym', state); if (m?.sessions) { state = G.mergeState(state, m); save({ sync: applyEarly() }); } } catch (e) {} }
// Did the last pull reach the relay (or is there no relay)? Missed-session checks wait for it.
let pullOkFlag = false;
export const pullOk = () => pullOkFlag;
export async function pull() {
  pullOkFlag = false;
  try {
    const remote = await relay('/forge/gym');
    pullOkFlag = true;
    if (!remote?.sessions) { if (remote) joined('gym'); if (applyEarly()) save({ sync: false }); if (remote && (state.sessions.length || state.profilesAt || state.planAt)) push(); return false; }      // (no relay set: nothing to send to)
    // The first time this device reads its relay: what's there already wins over what it was started with.
    if (joining('gym')) for (const [k, has] of [['planAt', remote.plan], ['prefsAt', remote.prefs], ['profilesAt', remote.profiles], ['activeAt', remote.activeProfile]]) if (has && remote[k]) state[k] = 0;
    joined('gym');
    const before = JSON.stringify(state);
    state = G.mergeState(state, remote); applyEarly();
    save({ sync: false });
    // An edit made while the relay couldn't be reached goes up now.
    if (state.profiles.some((p) => (p.at || 0) > (remote.profiles?.find((q) => q.id === p.id)?.at || 0))) pushSoon();
    if (JSON.stringify(state) !== before) { H.onChange?.(); return true; }
  } catch (e) {}
  return false;
}

// ---------------------------------------------------------------- for the rest of Forge
export const allSessions = () => sessions();
export const bodyWeightLb = () => bodyLb();
// "Pull · Offshore · days" reads "Pull, Offshore days" (and sessions from when there was a Legs A and a Legs B read "Legs").
export function titleOf(name) {
  const n = String(name || '').replace(/^Legs [AB] · [^·]+(?= ·|$)/, 'Legs'), p = state.profiles.find((x) => x.name && n.endsWith(' · ' + x.name));
  return p ? `${n.slice(0, -(p.name.length + 3)).replace(/ · /g, ', ')}, ${placeName(p.name)}` : n.replace(/ · /g, ', ');
}
export function historyEntries() { return sessions().map((s) => ({ ...G.historyEntry(s, bodyLb()), name: titleOf(s.name) })); }
// Gym sessions in the shape Today's plan understands ({ name, start, muscles:[{group,value}] }).
export function asTonalLike() {
  return sessions().map((s) => ({ name: s.name, start: new Date(s.startedAt).toISOString(), muscles: Object.entries(G.muscleSets(s)).map(([group, value]) => ({ group, value })) }));
}
function legDaysAgo() {
  const t = Math.max(0, ...sessions().filter((s) => { const m = G.muscleSets(s); return (m.Quads || 0) + (m.Glutes || 0) + (m.Hamstrings || 0) >= 4; }).map((s) => s.startedAt),
    ...(H.tonalWorkouts?.() || []).filter((w) => /leg|lower|glute|squat/i.test(`${w.targetArea} ${w.name}`)).map((w) => Date.parse(w.start) || 0));
  return t ? (Date.now() - t) / 864e5 : 99;
}
// min: the minutes picked in the builder. Without it, the gym's own — a 30-min day must not make the next days 30 too.
export function suggestion(pid, min = null) {
  const p = state.profiles.find((x) => x.id === pid) || profile();
  const minutes = Math.max(30, min || p.minutes || 45);
  const c = G.chooseSplit({ fatigue: H.fatigue(), sessions: sessions(), goal: goalOf(p), minutes, status: H.readiness()?.status, legDaysAgo: legDaysAgo(), noLegs: safe(() => H.noLegs?.(), '') || '' });
  return { ...c, minutes, profile: p, label: G.SPLITS[c.split].label, goal: G.GOALS[goalOf(p)].label };
}

// ---------------------------------------------------------------- strength on Apple Watch
// A planned workout in the watch's shape: the exercises, then every set in the order you do them (warm-ups first,
// supersets/circuits round by round) with the default weight and reps and the rest that follows it. The watch shows
// those defaults first; you can move weight and reps up or down, and the rest timer starts when you mark a set done.
// The answer after a set (reps left 0–3, and the plan when he couldn't do it all), carried between watch and phone.
const told = (x) => (x.left != null && x.left >= 0 && x.left <= 3 ? { left: Math.round(+x.left), ...(x.goal > 0 ? { goal: Math.round(+x.goal) } : {}) } : {});
// What the watch needs to work out the next set by itself (NextSet.swift): the weights there are, reps left wanted, bodyweight part.
function ruleOf(ex, it, p, bw) {
  const o = G.weightsOf(ex, p);
  return { rir: it.rir ?? 2, ...(ex.pattern === 'power' ? { ask: false } : {}), ...(it.fresh ? { fresh: true } : {}), ...(ex.load === 'bwplus' ? { body: Math.round(G.effLoad(ex, 0, bw) * 10) / 10 } : {}),
    ...(ex.load === 'bw' ? {} : { wMin: o.min ?? 0, ...(o.max ? { wMax: o.max } : {}), ...(o.list ? { wList: o.list } : {}) }) };
}
// Last time and best ever for an exercise, for the watch's end-of-workout overview (it compares today's sets with them).
function progressOf(exId, stats, bw) {
  const x = stats[exId], ex = byId[exId];
  if (!x || !ex || ex.timed) return {};
  const fmt = (st) => (ex.load === 'bw' ? `${st.reps} reps` : `${st.w}×${st.reps}`);
  const e = (st) => G.effLoad(ex, st.w, bw) * (1 + (st.reps + G.leftIn(st)) / 30);
  const top = (x.lastSets || []).reduce((a, st) => (!a || e(st) > e(a) ? st : a), null);
  const lastBest = x.hist?.[x.hist.length - 1]?.best || null;
  return { ...(top ? { prev: fmt(top) } : {}), ...(lastBest ? { prevE1: Math.round(lastBest * 10) / 10 } : {}),
    ...(x.best ? { bestE1: Math.round(x.best * 10) / 10 } : {}), base: Math.round(G.effLoad(ex, 0, bw) * 10) / 10 };
}
export function toWatchLift(plan, { id, name, profile: p = profile() } = {}) {
  const exercises = [], idx = {}, stats = G.exerciseStats(sessions(), bodyLb()), bw = bodyLb();
  const exOf = (exId, it) => {
    if (idx[exId] != null) return idx[exId];
    const ex = byId[exId];
    idx[exId] = exercises.length;
    exercises.push({ id: exId, name: ex.name, unit: ex.load === 'db' ? 'lb each' : ex.load === 'bwplus' ? '+lb' : 'lb', step: G.stepOf(ex, p) || 5,
      bw: ex.load === 'bw', timed: !!ex.timed, lo: it.lo, hi: it.hi, cue: ex.cue || '', ...progressOf(exId, stats, bw), ...ruleOf(ex, it, p, bw) });
    return idx[exId];
  };
  const sets = [];
  for (const b of plan.blocks) {
    for (const it of b.items) {
      if (!it.warmup) continue;
      for (const w of G.warmups(byId[it.ex], it.plan[0]?.w, it.plan[0]?.reps)) sets.push({ e: exOf(it.ex, it), w: w.w, reps: w.reps, rest: 60, warm: true });
    }
    const rounds = Math.max(...b.items.map((i) => i.sets));
    for (let r = 0; r < rounds; r++) {
      b.items.forEach((it, ii) => {
        if (r >= it.sets) return;
        const pl = it.plan[r] || it.plan[it.plan.length - 1];
        const lastInRound = b.items.slice(ii + 1).every((o) => r >= o.sets);
        const rest = b.kind === 'single' ? it.rest : lastInRound ? b.rest : b.between;
        sets.push({ e: exOf(it.ex, it), w: byId[it.ex].load === 'bw' ? 0 : pl.w, reps: pl.reps, rest: Math.round(rest || 0), warm: false });
      });
    }
  }
  if (sets.length) sets[sets.length - 1].rest = 0;
  return { id: id || 'lift' + new Date().toDateString().replace(/\W/g, ''), name: name || `${G.SPLITS[plan.split]?.label || 'Strength'} · ${p.name}`,
    mins: plan.estMin || plan.minutes || 45, exercises, sets };
}
// Today's gym item for the watch (built without touching the Strength screen's own state).
export function watchLiftFor({ profileId, split, minutes } = {}) {
  const p = state.profiles.find((x) => x.id === profileId) || stored();
  const sug = suggestion(p.id);
  const sp = split && G.SPLITS[G.splitKey(split)] ? G.splitKey(split) : sug.split;
  const plan = G.buildWorkout({ profile: p, goal: goalOf(p), split: sp, minutes: Math.max(30, minutes || p.minutes || 45), fatigue: H.fatigue(), sessions: sessions(), prefs: prefsOf(p),
    bodyLb: bodyLb(), easy: !split && sug.easy, seed: new Date().toDateString() + ui.seed, raceDate: ui.raceDate });
  const lift = toWatchLift(plan, { profile: p });
  // Kept so a strength workout the watch starts from this can open as the very same session on the phone.
  safe(() => localStorage.setItem(WATCH_PLAN, JSON.stringify({ id: lift.id, profileId: p.id, plan, at: Date.now() })));
  return lift;
}
const WATCH_PLAN = 'forge.gym.watchplan.v1';
// The workout on the Strength screen right now (for "Do it on Apple Watch").
export function watchLiftNow() { const { plan } = currentPlan(); return toWatchLift(plan, { profile: profile() }); }

// A session done on the watch ({ at, start, id, name, avgHr, maxHr, feel, exercises:[{id, lo, hi}], sets:[{e, w, reps, rating, t, warm}] })
// becomes a normal gym session: one block per exercise, ratings default to Good, sets count toward fatigue and weights.
export function addWatchSession(x) {
  const id = 'gw' + Math.round(x.at);
  if (state.sessions.some((s) => s.id === id)) return null;
  const items = [], byEx = {};
  // The rests the watch's timer used: from the plan it was sent (for his pace, paceOf).
  const sent = safe(() => JSON.parse(localStorage.getItem(WATCH_PLAN) || 'null')), rests = sent && sent.id === x.id ? Object.fromEntries(sent.plan.blocks.flatMap((b) => b.items.map((i) => [i.ex, i.rest]))) : null;
  for (const st of x.sets || []) {
    if (st.warm) continue;
    const exd = x.exercises?.[st.e]; if (!exd || !byId[exd.id]) continue;
    let it = byEx[exd.id];
    if (!it) { it = byEx[exd.id] = { ex: exd.id, sets: 0, lo: exd.lo || 6, hi: exd.hi || 12, rir: 2, rest: rests?.[exd.id] || 90, plan: [], done: [] }; items.push(it); }
    const set = { w: byId[exd.id].load === 'bw' ? 0 : +st.w || 0, reps: Math.max(1, Math.round(+st.reps || 0)), rating: G.rateKey(st.rating), t: st.t || x.at, ...told(st), ...(x.lv && st.left == null ? { na: true } : {}) };
    it.done.push(set); it.plan.push({ w: set.w, reps: set.reps }); it.sets += 1;
  }
  if (!items.length) return null;
  const mineToo = sent && sent.id === x.id && items.filter((it) => rests?.[it.ex]).length >= items.length / 2;      // the plan this phone sent: which day it was (leg days, no repeats) and which gym
  const s = { id, name: x.name || 'Strength · Apple Watch', split: (mineToo && sent.plan.split) || 'watch', goal: goalOf(state.profiles.find((p) => p.id === ((mineToo && sent.profileId) || state.activeProfile))), profileId: (mineToo && sent.profileId) || state.activeProfile, startedAt: Math.round(x.start || x.at - (x.secs || 0) * 1000),
    endedAt: Math.round(x.at), avgHr: x.avgHr || null, maxHr: x.maxHr || null, fromWatch: true, ...(rests && items.every((it) => rests[it.ex]) ? { rests: true } : {}), blocks: items.map((it) => ({ kind: 'single', rest: it.rest, items: [it] })) };
  s.summary = G.summarize(s, bodyLb(), sessions());
  state.sessions = [s, ...state.sessions];
  save();
  H.onChange?.();
  return s;
}
// ---- Strava (Korey: "make Forge send to Strava") ----
// Gym sessions of the last 3 days not on Strava yet, oldest first.
// Sessions tracked on the watch are also in Apple Health; they wait 20 min after the end, so if Strava imports that
// copy itself, the relay finds it and doesn't make a second one (`stravaWait` = ms until the next one is due).
const WATCH_WAIT = 20 * 60e3;
const watchTracked = (x) => x.fromWatch || x.mirrored;
const stravaCand = (now) => sessions().filter((x) => !x.strava && now - x.startedAt < 3 * 864e5 && G.workingSets(x).length && (x.endedAt - x.startedAt) >= 5 * 60e3);
export function stravaPending(now = Date.now()) {
  return stravaCand(now).filter((x) => !watchTracked(x) || now - x.endedAt >= WATCH_WAIT).sort((a, b) => a.startedAt - b.startedAt);
}
export function stravaWait(now = Date.now()) {
  const w = stravaCand(now).filter((x) => watchTracked(x) && now - x.endedAt < WATCH_WAIT).map((x) => x.endedAt + WATCH_WAIT - now);
  return w.length ? Math.min(...w) : null;
}
// Not on Strava yet, no wait (Korey: "Forge needs true ability to send to Strava when I want it to"): a manual push.
export function stravaUnsent(now = Date.now(), days = 30) {
  return sessions().filter((x) => !x.strava && now - x.startedAt < days * 864e5 && G.workingSets(x).length && (x.endedAt - x.startedAt) >= 5 * 60e3).sort((a, b) => a.startedAt - b.startedAt);
}
// Sessions still in that 20-min wait, with when each is due (shown under the Strava switch, so it doesn't look lost).
export function stravaWaiting(now = Date.now()) {
  return stravaCand(now).filter((x) => watchTracked(x) && now - x.endedAt < WATCH_WAIT).map((x) => ({ x, due: x.endedAt + WATCH_WAIT }));
}
// A session's name on Strava: the workout ("Legs", "Pull"), without the gym it was done in.
export function stravaName(x) {
  const lab = G.SPLITS[G.splitKey(x.split)]?.label;
  if (lab) return lab;
  let n = String(x.name || '').trim();
  for (const p of state.profiles) if (p.name && n.endsWith(' · ' + p.name)) n = n.slice(0, -(p.name.length + 3));
  return n;
}
// The manual Strava activity for a session: Weight Training, its time, and every exercise's working sets.
export function stravaActivity(x) {
  const lines = [];
  for (const b of x.blocks || []) for (const it of b.items || []) {
    const ex = byId[it.ex], done = (it.done || []).filter(Boolean); if (!ex || !done.length) continue;
    const sets = done.map((d) => (ex.load === 'bw' ? `${d.reps}${ex.timed ? 's' : ''}` : `${d.w}×${d.reps}`)).join(', ');
    lines.push(`${ex.name}: ${sets}${ex.load === 'bw' && !ex.timed ? ' reps' : ''}`);
  }
  const sm = x.summary || G.summarize(x, bodyLb(), []);
  const tail = [`${sm.sets} sets`, sm.volume ? `${Math.round(sm.volume).toLocaleString()} lb lifted` : '', x.avgHr ? `avg heart rate ${x.avgHr}` : ''].filter(Boolean).join(' · ');
  return { name: stravaName(x) || 'Strength', sportType: 'WeightTraining', start: x.startedAt, secs: Math.round((x.endedAt - x.startedAt) / 1000),
    tz: -new Date(x.startedAt).getTimezoneOffset(), description: `${lines.join('\n')}\n${tail}\n🐺 Forge` };
}
export function markStrava(id, info) {
  const x = state.sessions.find((y) => y.id === id); if (!x) return;
  x.strava = { id: info.activityId || null, at: Date.now(), ...(info.duplicate ? { duplicate: true } : {}), ...(info.had ? { had: true } : {}) };
  delete x.stravaUp; save();
}
// Where a session's Strava file stands ({ stravaUp: the upload Strava is reading, stravaN: looks at it,
// stravaFails / stravaFailAt, fitBad: send it plain }).
export function noteStravaFile(id, o) { const x = state.sessions.find((y) => y.id === id); if (x) { Object.assign(x, o); save(); } return x; }
export const sessionById = (id) => state.sessions.find((x) => x.id === id && !x.deleted) || null;
// The finished session that was running at time t (a watch session folded into the phone's).
export const sessionAround = (t) => (t ? state.sessions.find((x) => !x.deleted && x.startedAt - 5 * 60e3 <= t && (x.endedAt || 0) + 5 * 60e3 >= t) || null : null);
export function showSessionAsk(id) { const s = sessions().find((x) => x.id === id); if (s) showSummary(s, { ask: true }); }

// ---------------------------------------------------------------- builder (Train tab → Strength)
export function init(helpers) { H = helpers; }
// Switch the strength goal once (e.g. to '70.3' when the 70.3 week starts); later changes on the Strength screen stick.
export function goalOnce(goal, flag) {
  if (!G.GOALS[goal] || state.prefs[flag]) return false;
  state.prefs.goal = goal; state.prefs[flag] = true; state.prefsAt = Date.now(); save(); return true;
}

// Someone's own setup (mix-ui.js): what the lifting is for, and how heavy the very first weights are (Forge only knows body weight then).
export const START_K = { new: 0.55, some: 0.75, lots: 1 };
export const goalNow = () => state.prefs.goal;
export function setLift(goal, lift) {
  if (G.GOALS[goal]) { state.prefs.goal = goal; state.prefs.triGoalSet = true; }
  if (START_K[lift]) {
    const had = state.profiles.find((p) => p.id === 'own');
    state.profiles = had ? state.profiles.map((p) => (p === had ? { ...p, startK: START_K[lift], at: Date.now() } : p)) : [{ ...G.ownPlace(START_K[lift]), at: Date.now() }, ...state.profiles];
    state.profilesAt = Date.now(); setActive('own');
  }
  state.prefsAt = Date.now(); save();
}
// Training calendar state lives with the gym data so it syncs through the same relay route.
export function planState() {
  if (!state.plan) { state.plan = { ...P.defaultPlan(), born: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }; safe(() => localStorage.setItem(KEY, JSON.stringify(state))); }
  return P.normalize(state.plan);
}
// own = false: Forge's own upkeep (the week's race, the daily check). On a device that has no plan of its own yet that isn't an edit,
// so a real plan coming from the relay always replaces it.
export function setPlan(p, own = true) { state.plan = P.prune(p); if (own || state.planAt) state.planAt = Date.now(); save(); }
export const profiles = () => state.profiles.map((p) => ({ id: p.id, name: p.name, minutes: p.minutes }));
// Point the builder at a place, and at a calendar day's focus and length when the plan has a gym session (planned).
export function prepare({ profile: pid, split, minutes, planned = false, tonal = false, today = false } = {}) {
  ui.tday = today;      // the Tonal opened from Today: today's session, whatever focus Home has saved
  if (pid && state.profiles.some((p) => p.id === pid) && state.activeProfile !== pid) { setActive(pid); save({ sync: false }); }
  ui.split = split && (split === 'auto' || G.SPLITS[G.splitKey(split)]) ? G.splitKey(split) : null;
  ui.minutes = minutes || null; ui.planned = planned; ui.tonal = tonal;
}
// The race date (Race tab): strength's only deload is the 7 days before it.
export function setRaceDate(d) { ui.raceDate = d || null; }
export const splitLabel = (k) => (G.SPLITS[G.splitKey(k)]?.label || k).replace(' · ', ', ');
export const SPLIT_KEYS = Object.keys(G.SPLITS);

const splitNow = () => ui.split || focusOf(profile());
function currentPlan(force) {
  const p = profile(), prefs = prefsOf(p), want = splitNow();
  const minutes = Math.max(30, ui.minutes || p.minutes || 45);
  const sug = suggestion(null, ui.minutes);
  const split = want === 'auto' ? sug.split : want;
  const key = [p.id, p.equipment.join(','), G.dbLead(p), prefs.goal, prefs.restK, split, minutes, ui.seed, prefs.exclude.join(','), sessions().length, ui.raceDate, new Date().toDateString()].join('|');
  if (!force && ui.plan && ui.planKey === key) return { plan: ui.plan, sug };
  ui.plan = G.buildWorkout({ profile: p, goal: prefs.goal, split, minutes, fatigue: H.fatigue(), sessions: sessions(), prefs,
    bodyLb: bodyLb(), easy: (want === 'auto' || (!ui.split && !ui.planned)) && sug.easy, seed: new Date().toDateString() + ui.seed, raceDate: ui.raceDate });
  ui.planKey = key;
  return { plan: ui.plan, sug };
}

const CHEV = '<svg class="chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5 7 9.5 11.5 5"/></svg>';
const fold = (k) => `data-fold="${esc(k)}" ${ui.open.has(k) ? 'open' : ''}`;
const chip = (on, attrs, label) => `<button class="chip ${on ? 'on' : ''}" ${attrs}>${label}</button>`;
const setRow = (k, name, val, body) => `<details class="set-row" ${fold(k)}><summary><span>${name}</span><b>${val}</b>${CHEV}</summary><div>${body}</div></details>`;
const placeLine = (p) => `${G.dbLead(p) ? 'Mostly dumbbells' : p.equipment.length === EQUIPMENT.length ? 'All equipment' : 'Mixed'}, ${Math.max(30, p.minutes || 45)} min, ${p.equipment.length} piece${p.equipment.length === 1 ? '' : 's'} of gear`;
// Where to train: the home Tonal (when the plan does strength on it) and every gym. The one in use is lit.
function placeRows(on) {
  const row = (attrs, name, sub, lit) => `<button class="pl-row${lit ? ' on' : ''}" ${attrs}>${esc(name)}<span>${esc(sub)}</span></button>`;
  return `${H.tonal ? row('data-g="tonal"', 'Home', `Tonal, ${tonalPrefs().minutes} min`, on === 'tonal') : ''}${state.profiles.filter((x) => !P.isOwn(state.plan) || !/^(days|nights)$/.test(x.id)).map((x) => row(`data-profile="${esc(x.id)}"`, placeName(x.name), `${G.dbLead(x) ? 'mostly dumbbells' : x.equipment.length === EQUIPMENT.length ? 'all equipment' : `${x.equipment.length} pieces`}, ${Math.max(30, x.minutes || 45)} min`, x.id === on)).join('')}
    <button class="linkbtn" data-g="new-profile">Add a place</button>`;
}
function focusHtml(p, sug) {
  const now = splitNow();
  return `<div class="chips wrap">${chip(now === 'auto', 'data-split="auto"', 'Auto')}${Object.entries(G.SPLITS).map(([k]) => chip(now === k, `data-split="${k}"`, splitLabel(k))).join('')}</div>
    <div class="gym-why">${now === 'auto' ? `Auto trains the freshest muscles: ${esc(G.SPLITS[sug.split].label.split(' · ')[0].toLowerCase())} today. ${esc(sug.reason)}` : ui.planned ? 'From your plan. Another pick counts for today only.' : 'Every workout here has this focus. Auto spreads the work over all your muscles.'}</div>`;
}
export function renderBuilder(el) {
  if (!el) return;
  if (ui.tonal && H.tonal) { renderTonalPlace(el); return; }
  const p = profile(), goal = goalOf(p), never = neverOf(p), minutes = Math.max(30, ui.minutes || p.minutes || 45);
  const { plan, sug } = currentPlan();
  const stats = G.exerciseStats(sessions(), bodyLb());
  const ready = H.readiness(), [title, kind] = G.SPLITS[plan.split].label.split(' · '), n = plan.blocks.reduce((a, b) => a + b.items.length, 0);
  el.innerHTML = `
    <div class="lb-top"><h1 class="${title.length > 7 ? 'long' : ''}">${title}</h1><div>${kind ? `${kind[0].toUpperCase()}${kind.slice(1)}, ` : ''}about ${plan.estMin} min</div></div>
    ${live ? `${liveBanner()}` : ''}
    ${ready?.ill ? '<div class="banner warn">Your readiness shows several warning signs (possible illness). A walk or easy spin may be the better call today.</div>' : ''}
    <details class="place gym-opts" ${fold('place')}><summary><span><b>${esc(placeName(p.name))}</b><span>${esc(placeLine({ ...p, minutes }))}</span></span>${CHEV}</summary><div class="place-b">
      ${placeRows(p.id)}
      <div class="gym-l">Saved for ${esc(placeName(p.name))}<button class="linkbtn" data-g="edit-profile">Name and weights</button></div>
      ${setRow('time', 'Time', `${minutes} min${ui.minutes && ui.minutes !== p.minutes ? ' today' : ''}`, `<div class="chips wrap">${DUR.map((d) => chip(d === minutes, `data-min="${d}"`, `${d} min`)).join('')}</div>${ui.minutes && ui.minutes !== p.minutes ? `<div class="gym-why">Your plan asks for ${ui.minutes} min today. ${esc(placeName(p.name))} is saved as ${Math.max(30, p.minutes || 45)} min.</div>` : ''}`)}
      ${setRow('focus', 'Focus', splitNow() === 'auto' ? `Auto, ${G.SPLITS[sug.split].label.split(' · ')[0].toLowerCase()} today` : splitLabel(splitNow()), focusHtml(p, sug))}
      ${setRow('goal', 'Goal', goalName(goal), `<div class="chips wrap" id="gym-goal">${Object.keys(G.GOALS).map((k) => chip(k === goal, `data-goal="${k}"`, goalName(k))).join('')}</div>`)}
      ${restRow(goal, splitNow() === 'auto' ? sug.split : splitNow())}
      ${setRow('gear', 'Equipment', `${p.equipment.length} of ${EQUIPMENT.length}`, `<div class="chips wrap gym-eqs" id="gym-eqs">${EQUIPMENT.map(([k, lab]) => `<button class="chip ${p.equipment.includes(k) ? 'on' : ''}" data-eq="${k}" aria-pressed="${p.equipment.includes(k)}">${esc(lab)}</button>`).join('')}</div>
        <div class="gp-acts"><button class="linkbtn" data-g="eq-all">All</button><button class="linkbtn" data-g="eq-none">None</button>${undoable(p) ? '<button class="linkbtn" data-g="eq-undo">Undo changes</button>' : ''}</div>
        ${undoable(p) ? `<div class="chips wrap" id="gym-save">${state.profiles.filter((x) => x.id !== p.id && !sameSet(x.equipment, p.equipment)).map((x) => `<button class="chip" data-copy-to="${esc(x.id)}">Use the same for ${esc(placeName(x.name))}</button>`).join('')}</div>` : ''}`)}
      ${p.equipment.includes('dumbbells') ? setRow('db', 'Mostly dumbbells', G.dbLead(p) ? 'Yes' : 'No', `<div class="chips">${chip(G.dbLead(p), 'data-g="db-lead" data-on="1"', 'Yes')}${chip(!G.dbLead(p), 'data-g="db-lead" data-on="0"', 'No')}</div><div class="gym-why">${G.dbLead(p) ? 'For tight spaces: main lifts use dumbbells and barbell lifts rarely come up.' : 'Barbells, cables and dumbbells are mixed.'}</div>`) : ''}
      ${setRow('never', 'Never suggest', never.length ? `${never.length} exercise${never.length === 1 ? '' : 's'}` : 'Nothing', `${never.length ? `<div class="chips wrap gym-never">${never.map((id) => `<button class="chip x" data-unexclude="${esc(id)}" aria-label="Allow ${esc(byId[id]?.name || id)} again">${esc(byId[id]?.name || id)} ✕</button>`).join('')}</div>` : ''}<button class="linkbtn" data-g="never">Choose exercises</button>`)}
      <div class="gym-why" id="gym-saved">Changes save by themselves, for ${esc(placeName(p.name))} only.</div>
    </div></details>
    <details class="plan-fold gym-plan" ${fold('plan')}><summary><span>${n} exercise${n === 1 ? '' : 's'}${plan.easy ? ', a lighter day' : ''}</span>${CHEV}</summary>
      ${plan.blocks.length ? plan.blocks.map((b, bi) => blockHTML(b, bi, stats)).join('') : '<div class="empty">Nothing fits this equipment and focus. Add equipment or pick another focus.</div>'}
      <div class="gp-acts gp-more"><button class="linkbtn" data-g="add">Add an exercise</button><button class="linkbtn" data-g="reshuffle">New mix</button></div>
      ${plan.block ? `<p class="fine">${plan.deload ? 'Race week: lighter. ' : ''}${plan.scheme ? `${G.SCHEMES[plan.scheme].label} day, week` : 'Week'} ${plan.block.week} of 4 in this block. Main lifts (★) stay until the block ends, the rest change every session.</p>` : ''}
    </details>
    <button class="go gym-start" data-g="start" ${plan.blocks.length ? '' : 'disabled'}>Start</button>
    ${H.watchLink?.() ? '<p class="fine">Opens on your Apple Watch too.</p>' : ''}
    <details class="card gym-science" ${fold('why')}><summary class="fc-title">Why these sets, reps and rest?${CHEV}</summary>${G.WHY.map(([h, t]) => `<p><b>${h}.</b> ${t}</p>`).join('')}</details>`;
  keepFolds(el);
  el.onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (placeClick(t, el)) return;
    if (t.dataset.eq) {
      const p = stored(), k = t.dataset.eq;
      ui.eqWas = { id: p.id, equipment: undoable(p) ? ui.eqWas.equipment : p.equipment, t: Date.now() };
      setEquipment([p.id], p.equipment.includes(k) ? p.equipment.filter((x) => x !== k) : [...p.equipment, k]);
      renderBuilder(el); return;
    }
    if (t.dataset.copyTo) {
      setEquipment([t.dataset.copyTo], stored().equipment); renderBuilder(el);
      H.toast(`${state.profiles.find((x) => x.id === t.dataset.copyTo)?.name} now has the same equipment`); return;
    }
    if (t.dataset.unexclude) {
      const id = t.dataset.unexclude;
      savePlace({ exclude: neverOf(profile()).filter((x) => x !== id) }); renderBuilder(el);
      H.toast(`${byId[id]?.name || id} can be suggested again`); return;
    }
    if (t.dataset.goal) { savePlace({ goal: t.dataset.goal }); renderBuilder(el); return; }
    // The time is the place's from now on. The plan's shorter days still get theirs, but not over what he just picked.
    if (t.dataset.min) { const m = +t.dataset.min; ui.minutes = ui.planned ? m : null; savePlace({ minutes: m }); renderBuilder(el); return; }
    // On a day the plan has a focus for, another one is for today; else it's the place's, until he puts it back on Auto.
    if (t.dataset.rest) { saveRest(t.dataset.rest); renderBuilder(el); el.querySelector(`[data-rest="${t.dataset.rest}"]`)?.focus?.({ preventScroll: true }); return; }
    if (t.dataset.split) { if (ui.planned) ui.split = t.dataset.split; else { ui.split = null; savePlace({ split: t.dataset.split }); } renderBuilder(el); return; }
    const g = t.dataset.g;
    if (g === 'reshuffle') { ui.seed++; renderBuilder(el); }
    else if (g === 'eq-all' || g === 'eq-none') {
      const p = stored(); ui.eqWas = { id: p.id, equipment: undoable(p) ? ui.eqWas.equipment : p.equipment, t: Date.now() };
      setEquipment([p.id], g === 'eq-all' ? EQUIPMENT.map(([x]) => x) : []); renderBuilder(el);
    }
    else if (g === 'db-lead') { savePlace({ dbFirst: t.dataset.on === '1' }); renderBuilder(el); }
    else if (g === 'eq-undo') { const w = ui.eqWas; ui.eqWas = null; if (w) setEquipment([w.id], w.equipment); renderBuilder(el); }
    else if (g === 'never') neverSheet(() => renderBuilder(el));
    else if (g === 'never-one') {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to be sure'; t.classList.add('x'); return; }
      const bi = +t.dataset.b, ii = +t.dataset.i, it = plan.blocks[bi].items[ii];
      excludeAndReplace(plan, bi, ii);
      renderBuilder(el); H.toast(`${byId[it.ex].name} won’t come up here again (undo under Never suggest)`);
    }
    else if (g === 'edit-profile') editProfile(stored(), el);
    else if (g === 'start') start(plan);
    else if (g === 'resume') openLive();
    else if (g === 'add') addSheet((id) => { const it = addedItem(id, p, plan.goal, !!(plan.easy || plan.deload)); plan.blocks.push({ kind: 'single', items: [it], rest: it.rest }); plan.estMin = Math.round(G.estimate(plan) / 60); renderBuilder(el); });
    else if (g === 'howto') howToSheet(t.dataset.ex);
    else if (g === 'swap') swapSheet(plan, +t.dataset.b, +t.dataset.i, () => renderBuilder(el));
    else if (g === 'remove') {
      const b = plan.blocks[+t.dataset.b]; b.items.splice(+t.dataset.i, 1);
      if (!b.items.length) plan.blocks.splice(+t.dataset.b, 1); else if (b.items.length === 1) b.kind = 'single';
      plan.estMin = Math.round(G.estimate(plan) / 60); renderBuilder(el);
    }
  };
}

// Folds keep their state when the screen is drawn again.
function keepFolds(el) { el.querySelectorAll('details[data-fold]').forEach((d) => d.addEventListener('toggle', () => { if (d.open) ui.open.add(d.dataset.fold); else ui.open.delete(d.dataset.fold); })); }
function placeClick(t, el) {
  if (t.dataset.profile) {
    if (t.dataset.profile !== state.activeProfile) setActive(t.dataset.profile);
    ui.minutes = null; ui.tonal = false; if (!ui.planned) ui.split = null; save(); renderBuilder(el); return true;
  }
  if (t.dataset.g === 'tonal') { ui.tonal = true; renderBuilder(el); return true; }
  if (t.dataset.g === 'new-profile') { const np = { ...structuredClone(profile()), id: 'p' + Date.now(), name: 'New place' }; editProfile(np, el, true); return true; }
  return false;
}

const liveBanner = () => `<div class="banner warn"><b>Workout in progress:</b> ${esc(titleOf(live.name))}, ${G.workingSets(live).length} sets logged.<div class="btnrow"><button class="btn primary" data-g="resume">Resume</button></div></div>`;
// ---- Home = the Tonal: coach-led classes by focus and length (H.tonal from main.js), its own time and focus saved.
// type: 'mine' = built by Forge with the rests in it (Korey, Dec 29 2026), 'class' = a coach's class.
export const tonalPrefs = () => ({ minutes: 45, focus: 'auto', type: 'mine', built: [], no: ['pilatesloops', 'anklestraps'], ...(state.prefs.tonal || {}) });      // (no: what isn't there for the Tonal, TB.GEAR)
// (The ones done before today: one only sent isn't last time's workout.)
// How long today (Korey, Dec 30 2026: "one day if I feel good I could request 60 min. If I'm tired 20 min"): his pick for one day, kept with the other Tonal
// settings so his phone and the website agree. The plan itself never goes under 30, and tomorrow it's the plan's length again. null = the plan's.
const LENS = [20, 30, 45, 60, 75];
export const tonalLen = () => { const t = tonalPrefs().today; return t && t.on === P.iso() && t.min > 0 ? t.min : null; };
const doneBuilt = (day0 = new Date().setHours(0, 0, 0, 0)) => tonalPrefs().built.filter((b) => b.at < day0 && (!H?.tonal || H.tonal.done(b)));
export const tonalSplit = (focus) => TB.splitFor(focus);
export const useTonalMine = () => saveTonal({ type: 'mine' });
export const tonalMine = (focus) => tonalPrefs().type !== 'class' && !!TB.SPLITS[focus];
function saveTonal(patch) { state.prefs = { ...state.prefs, tonal: { ...tonalPrefs(), ...patch } }; state.prefsAt = Date.now(); save(); }
// Today's (or the picked) focus as a workout for the Tonal. Kept while nothing it depends on changes, so a swap stays.
let tb = null;      // { key, plan, split, map, note }
function tonalPlan() {
  const pf = tonalPrefs(), t = H.tonal.today(), auto = pf.focus === 'auto' || !!ui.tday, focus = auto ? t.focus : pf.focus, item = auto ? t.item : null;
  const list = H.tonal.moves(), today = new Date().toDateString(), day0 = new Date().setHours(0, 0, 0, 0), split = TB.splitFor(focus), planned = Math.max(30, (auto && t.minutes) || pf.minutes), want = tonalLen(), minutes = want || planned, more = want > planned;
  const never = [...new Set([...(state.prefs.exclude || []), ...(pf.never || [])])], goal = goalOf(profile());
  const key = [split, minutes, more, ui.tseed || 0, never.join(','), today, list ? list.map((m) => m.id).join('').length + list.length : 0, !!list?.some((m) => m.acc), pf.no.join(), ui.raceDate, goal, restK()].join('|');
  if (tb?.key === key) return tb;
  const map = TB.matchMoves(list, pf.no), place = TB.place(minutes);
  // His swaps and what he left out go along to another length (not to "Another workout", another day or another focus).
  const ek = [today, split, ui.tseed || 0].join('|'), ed = ui.tedit?.k === ek ? ui.tedit : (ui.tedit = { k: ek, swaps: {}, gone: [] });
  const plan = G.buildWorkout({ profile: place, goal, split, minutes, fatigue: H.fatigue(), sessions: TB.asSessions(doneBuilt(day0), day0), prefs: { exclude: [...never, ...ed.gone, ...TB.without(map, split)], restK: restK() }, bodyLb: bodyLb(),
    // Longer than the plan's: he feels good, so what he asked for, not the easy day's or race week's cut of it (lenBar says so).
    easy: auto && !!t.light && !more, seed: `${today}tonal${ui.tseed || 0}`, raceDate: more ? null : ui.raceDate });
  for (const [from, to] of Object.entries(ed.swaps)) {
    const bl = plan.blocks.find((x) => x.items.some((i) => i.ex === from)); if (!bl || !map[to] || never.includes(to)) continue;
    plan.blocks = plan.blocks.filter((x) => x === bl || !x.items.some((i) => i.ex === to)); const k = bl.items.findIndex((i) => i.ex === from);
    bl.items[k] = G.makeItem(to, bl.items[k], G.exerciseStats([], bodyLb()), place, bodyLb(), plan.goal, !!(plan.easy || plan.deload));
  }
  TB.fill(plan, minutes, map);
  return (tb = { key, plan, split, map, focus, minutes, planned, why: auto ? t.why : '' });
}
// Right under the headline: the lengths, the plan's one among them, and one line on what fits today.
function lenBar(planned, cls = false) {
  const now = tonalLen() || planned, f = H.tonal.feel?.() || {}, n = ui.raceDate ? P.dayNum(ui.raceDate) - P.dayNum(P.iso()) : -1;
  const say = now !== planned ? `Only for today. Your plan has ${planned}.${now > planned && n >= 0 && n <= 7 ? ` Your race is ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}, so the plan keeps lifting short on purpose.` : cls ? '' : now < 30 ? ' The main lifts with fewer sets. It still counts as a strength day.' : now > planned ? ' The same main lifts, with more work around them.' : ''}`
    : f.low ? `Readiness ${f.score}. A short one is plenty today.` : f.high && !(n >= 0 && n <= 7) ? `Readiness ${f.score}. A good day for a longer one.` : `Your plan has ${planned} today.`;
  return `<div class="tn-len"><div class="gym-l">Minutes today</div><div class="chips" role="group" aria-label="Minutes today">${[...new Set([...LENS, planned])].sort((a, b) => a - b).map((d) => `<button class="chip ${d === now ? 'on' : ''}" data-len="${d}" aria-pressed="${d === now}" aria-label="${d} minutes">${d}</button>`).join('')}</div><div class="gym-why" aria-live="polite">${say}</div></div>`;
}
const tonalTitle = (split) => `Forge ${splitLabel(split).split(',')[0]}, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
function renderTonalMine(el) {
  const pf = tonalPrefs(), b = tonalPlan(), ls = TB.lines(b.plan, b.map), day0 = new Date().setHours(0, 0, 0, 0), n = splitLabel(b.split);
  // One he sent for a day he then skipped or missed is still on his Tonal: sending today's puts it in that one's place, not next to it.
  const last = [...pf.built].reverse(), sent = last.find((x) => x.at >= day0 && G.splitKey(x.split) === b.split && x.id), left = !sent && last.find((x) => x.id && x.at < day0 && x.at >= day0 - 6 * 864e5 && G.splitKey(x.split) === b.split && !H.tonal.done(x)), over = sent && H.tonal.done(sent), lost = TB.lacking(H.tonal.moves(), pf.no, over ? null : sent || left),      // (over: he did it anyway)
     same = sent && sent.sig === TB.sig(ls) && !lost.length, ready = !!H.tonal.moves(), S = ui.tsend || {};
  const total = Math.round(TB.secsOf(ls) / 60), reps = (l) => (l.secs ? `${l.secs} s` : `${l.reps}${l.uni ? ' a side' : ''}`);
  el.innerHTML = `
    <div class="lb-top"><h1 class="${n.length > 7 ? 'long' : ''}">${esc(n)}</h1><div>Built for your Tonal, about ${total} min with the rests</div></div>
    ${live ? liveBanner() : ''}
    ${lenBar(b.planned)}
    ${tonalFold(pf, b.focus, b.minutes)}
    ${b.why ? `<p class="fine">${esc(b.why)}</p>` : ''}
    ${ls.map((l, i) => `<details class="gp-item" ${fold('tn:' + l.ex)}><summary><b>${l.anchor ? '★ ' : ''}${esc(l.name)}</b><span>${l.sets} × ${reps(l)}</span><i class="w">rest ${TB.clock(l.rest)}</i>${CHEV}</summary><div class="gp-b">
      <div class="gp-s"><div class="stones">${Array.from({ length: l.sets }, () => stone(46)).join('')}</div><div>${l.warm ? `Warm-up first: ${l.secs ? reps(l) : `${TB.WARM.reps}${l.uni ? ' a side' : ''}`} at 60% of the weight, rest ${TB.clock(TB.WARM.rest)}.<br>` : ''}${l.sets} sets of ${reps(l)}, ${TB.clock(l.rest)} rest after each. Tonal sets the weight.</div></div>
      <div class="gp-acts"><button class="linkbtn" data-tn="howto" data-ex="${l.ex}" aria-label="How to do ${esc(l.name)}">How to</button><button class="linkbtn" data-tn="swap" data-i="${i}" aria-label="Swap ${esc(l.name)}">Swap</button><button class="linkbtn" data-tn="remove" data-i="${i}" aria-label="Remove ${esc(l.name)} today">Remove</button></div>
    </div></details>`).join('')}
    ${S.err ? `<p class="fine tn-err" role="alert">${esc(S.err)}</p>` : same ? `<p class="fine tn-ok">On your Tonal as “${esc(sent.title)}”, under Custom.${sent.kept === false ? ' Tonal didn’t keep every rest, so check them there before you start.' : sent.kept ? ` All ${sent.rests} rests are in it.` : ''}</p>` : lost.length ? `<p class="fine tn-err">“${esc((sent || left).title)}” on your Tonal has ${lost.length === 1 ? 'a move' : `${lost.length} moves`} you don’t have the gear for (${esc(lost.join(', '))}). Send this one and it takes its place.</p>` : sent ? '<p class="fine">You changed it since you sent it.</p>' : left ? `<p class="fine">“${esc(left.title)}” is still on your Tonal, not done. Sending this one replaces it.</p>` : ''}
    ${ls.length ? '' : '<p class="fine">None of the moves on your Tonal’s list fit this day. Take a coach’s class today.</p>'}
    ${ready ? '' : `<p class="fine">${H.tonal.movesErr() ? `Tonal’s list of moves didn’t load (${esc(H.tonal.movesErr())}). You can still build this by hand in the Tonal app.` : 'Getting Tonal’s list of moves…'}</p>`}
    <button class="go" data-tn="send" ${!ready || S.busy || same || !ls.length ? 'disabled' : ''}>${S.busy ? 'Sending…' : same ? 'On your Tonal ✓' : sent ? 'Send the change' : 'Send to my Tonal'}</button>
    <div class="btnrow tn-more"><button class="linkbtn" data-tn="another">Another workout</button><button class="linkbtn" data-tn="class">Coach’s class instead</button></div>`;
  keepFolds(el);
  const again = () => renderBuilder(el);
  el.onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (placeClick(t, el) || tonalClick(t, el)) return;
    const a = t.dataset.tn, i = +t.dataset.i, at = (k) => { let n2 = -1; for (const bl of b.plan.blocks) for (const [j] of bl.items.entries()) if (++n2 === k) return [b.plan.blocks.indexOf(bl), j]; return null; };
    if (t.dataset.g === 'resume') { openLive(); return; }
    if (a && a !== 'howto') { if (ui.tsend?.busy) { H.toast('One moment, it’s being sent'); return; } ui.tsend = null; }
    if (a === 'howto') howToSheet(t.dataset.ex);
    else if (a === 'swap') { const [bi, ii] = at(i), was = b.plan.blocks[bi].items[ii].ex, ed = ui.tedit; swapSheet(b.plan, bi, ii, () => { const to = b.plan.blocks[bi]?.items[ii]?.ex; if (ed && to && to !== was) { const from = Object.keys(ed.swaps).find((x) => ed.swaps[x] === was) || was; if (from === to) delete ed.swaps[from]; else ed.swaps[from] = to; } again(); }, { p: TB.place(b.minutes), exclude: [...(pf.never || []), ...TB.without(b.map)], name: (id) => b.map[id]?.name, where: 'Tonal' }); }
    else if (a === 'remove') { if (ls.length < 2) { H.toast('That’s the last one in it.'); return; } const [bi, ii] = at(i), ex = b.plan.blocks[bi].items[ii].ex, ed = ui.tedit; if (ed) { const from = Object.keys(ed.swaps).find((x) => ed.swaps[x] === ex); if (from) delete ed.swaps[from]; ed.gone.push(ex, ...(from ? [from] : [])); } b.plan.blocks.splice(bi, 1); again(); }
    else if (a === 'another') { ui.tseed = (ui.tseed || 0) + 1; again(); }
    else if (a === 'class') { saveTonal({ type: 'class' }); again(); H.onPlace?.(); }
    else if (a === 'send') sendTonal(b, ls, sent || left, again);
  };
}
async function sendTonal(b, ls, sent, again) {
  ui.tsend = { busy: true }; again();
  try {
    const r = await H.tonal.send({ title: tonalTitle(b.split), blocks: TB.blocks(ls), ...(sent ? { id: sent.id } : {}) });
    const row = { at: Date.now(), split: b.split, goal: b.plan.goal, title: r.title, id: r.id, ex: ls.map((l) => l.ex), sig: TB.sig(ls), rests: r.rests, kept: r.kept, list: ls.map((l) => `${l.name} ${l.sets}×${l.secs ? `${l.secs} s` : l.reps}`).join(', ') };
    saveTonal({ built: [...tonalPrefs().built.filter((x) => x.id !== r.id), row].slice(-24) });
    ui.tsend = null; H.toast(r.kept === false ? 'It’s on your Tonal, but check the rests there' : `“${r.title}” is on your Tonal`);
  } catch (e) {
    // One of the moves has gone from Tonal's list: a fresh list, and the workout is built again with what's there.
    const gone = e.code === 'move' && ls.find((l) => l.id === e.move);
    if (gone) H.tonal.refresh();
    ui.tsend = { err: gone ? `“${gone.name}” isn’t on your Tonal any more, so Forge builds this again without it. Have a look, then send it.` : e.message || 'It didn’t go through.' };
  }
  again();
}
// The Home settings, the same for both kinds.
function tonalFold(pf, focus, min = pf.minutes) {
  return `<details class="place gym-opts" ${fold('place')}><summary><span><b>Home</b><span>Tonal, ${min === pf.minutes ? `about ${min} min` : `about ${min} min today`}</span></span>${CHEV}</summary><div class="place-b">
      ${placeRows('tonal')}
      <div class="gym-l">Saved for Home</div>
      ${setRow('type', 'Workouts', pf.type === 'class' ? 'Coach’s classes' : 'Built by Forge', `<div class="chips wrap">${chip(pf.type !== 'class', 'data-ttype="mine"', 'Built by Forge')}${chip(pf.type === 'class', 'data-ttype="class"', 'Coach’s classes')}</div><div class="gym-why">Built by Forge: your lifts for the day with a rest after every set, sent to your Tonal. Core days are always a class.</div>`)}
      ${setRow('time', 'Time', `${pf.minutes} min`, `<div class="chips wrap">${[30, 45, 60].map((d) => chip(d === pf.minutes, `data-min="${d}"`, `${d} min`)).join('')}</div>`)}
      ${setRow('focus', 'Focus', pf.focus === 'auto' ? `Auto, ${focus.toLowerCase()} today` : ui.tday && focus !== pf.focus ? `${focus} from today’s plan` : esc(pf.focus), `<div class="chips wrap">${chip(pf.focus === 'auto', 'data-split="auto"', 'Auto')}${H.tonal.focuses.map((f) => chip(pf.focus === f, `data-split="${esc(f)}"`, esc(f))).join('')}</div>`)}
      ${pf.type === 'class' ? '' : restRow(goalOf(profile()), TB.splitFor(focus) || 'lower')}
      ${setRow('gear', 'For your Tonal you have', pf.no.length ? `No ${esc(pf.no.map((k) => TB.GEAR[k]?.toLowerCase()).filter(Boolean).join(' or '))}` : 'Everything', `<div class="chips wrap">${Object.entries(TB.GEAR).map(([k, n]) => chip(!pf.no.includes(k), `data-gear="${k}"`, n)).join('')}</div><div class="gym-why">Lit is what you have. Moves and classes that need anything else never come up.</div>`)}
      <div class="gym-why">Changes save by themselves, for Home only.</div>
    </div></details>`;
}
function tonalClick(t, el) {
  if (t.dataset.gear) {
    if (ui.tsend?.busy) { H.toast('One moment, it’s being sent'); return true; }
    const no = tonalPrefs().no, k = t.dataset.gear; ui.tsend = null; saveTonal({ no: no.includes(k) ? no.filter((x) => x !== k) : [...no, k] }); renderBuilder(el); el.querySelector(`[data-gear="${k}"]`)?.focus?.({ preventScroll: true }); H.onPlace?.(); return true;
  }
  if (t.dataset.rest) {
    if (ui.tsend?.busy) { H.toast('One moment, it’s being sent'); return true; }
    saveRest(t.dataset.rest); renderBuilder(el); el.querySelector(`[data-rest="${t.dataset.rest}"]`)?.focus?.({ preventScroll: true }); H.onPlace?.(); return true;
  }
  if (t.dataset.len) {
    if (ui.tsend?.busy) { H.toast('One moment, it’s being sent'); return true; }
    const planned = Math.max(30, ((tonalPrefs().focus === 'auto' || ui.tday) && H.tonal.today().minutes) || tonalPrefs().minutes), min = +t.dataset.len; ui.tsend = null;
    saveTonal({ today: min === planned ? null : { on: P.iso(), min } }); renderBuilder(el); el.querySelector(`[data-len="${min}"]`)?.focus?.({ preventScroll: true }); H.onPlace?.(); return true;
  }
  const p = t.dataset.min ? { minutes: +t.dataset.min } : t.dataset.split ? { focus: t.dataset.split } : t.dataset.ttype ? { type: t.dataset.ttype } : null;
  if (!p) return false;
  if (ui.tsend?.busy) { H.toast('One moment, it’s being sent'); return true; }
  if (p.focus) ui.tday = false;
  ui.tsend = null; saveTonal(p); renderBuilder(el); if (p.type || p.minutes) H.onPlace?.();
  return true;
}
function renderTonalPlace(el) {
  const pf0 = tonalPrefs(); if (tonalMine(pf0.focus === 'auto' || ui.tday ? H.tonal.today().focus : pf0.focus)) { renderTonalMine(el); return; }
  const pf = tonalPrefs(), len = tonalLen(), planned = Math.max(30, ((pf.focus === 'auto' || ui.tday) && H.tonal.today().minutes) || pf.minutes), T = H.tonal.classes(pf.focus, len || pf.minutes, !!len || !!state.prefs.tonal?.minutes), first = T.list[0];
  el.innerHTML = `
    <div class="lb-top"><h1 class="${T.focus.length > 7 ? 'long' : ''}">${esc(T.focus)}</h1><div>On your Tonal, ${first?.min || pf.minutes} min</div></div>
    ${live ? liveBanner() : ''}
    ${lenBar(planned, true)}
    ${len && first && Math.abs(first.min - len) > 8 ? `<p class="fine">No ${esc(T.focus.toLowerCase())} class near ${len} min right now. The closest is ${first.min} min.${TB.SPLITS[T.focus] ? ` Forge can build you one of ${len} instead.` : ''}</p>` : ''}
    ${tonalFold(pf, T.focus, len || pf.minutes)}
    ${T.why ? `<p class="fine">${esc(T.why)}</p>` : ''}
    ${T.list.map((w, i) => `<button class="gp-item pl-class" data-class="${esc(w.id)}"><b>${esc(w.title)}</b><span>${w.min} min, ${esc(String(w.level || '').toLowerCase() || 'any level')}${w.regions?.length ? `: ${esc(w.regions.slice(0, 3).join(', '))}` : ''}</span></button>`).join('') || `<p class="fine">${T.loading ? 'Finding Tonal classes…' : len ? `No ${esc(T.focus.toLowerCase())} class near ${len} min. Try another length, or let Forge build one.` : `No class to show. Pick any ${esc(T.focus.toLowerCase())} class on Tonal.`}</p>`}
    ${first ? '<button class="go" data-class="' + esc(first.id) + '">Open the class</button>' : ''}
    ${TB.SPLITS[T.focus] ? '<div class="btnrow tn-more"><button class="linkbtn" data-ttype="mine">Build one with rests instead</button></div>' : ''}`;
  keepFolds(el);
  el.onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (placeClick(t, el) || tonalClick(t, el)) return;
    if (t.dataset.g === 'resume') { openLive(); return; }
    if (t.dataset.class) H.tonal.open(T.list.find((w) => w.id === t.dataset.class));
  };
}

// One line per exercise; it opens for the sets, last time and what to do with it.
function blockHTML(b, bi, stats) {
  return b.items.map((it, ii) => {
    const ex = byId[it.ex], p0 = it.plan[0], st = stats[it.ex], a = `data-b="${bi}" data-i="${ii}"`;
    const w = ex.load === 'bw' ? '<i class="w">body</i>' : ex.load === 'bwplus' && !p0.w ? '<i class="w">body</i>' : `<i>${ex.load === 'bwplus' ? '+' : ''}${p0.w}</i>`;
    const last = st?.lastSets?.filter((x) => !x.warmup)[0], lastTxt = last ? `Last time ${ex.load === 'bw' ? '' : `${last.w} × `}${repsDisp(ex, last.reps)}${last.left != null && !G.missed(last) ? `, ${G.setLabel(ex, last)}` : ''}` : '';
    return `<details class="gp-item" ${fold('ex:' + it.ex)}><summary><b>${it.anchor ? '★ ' : ''}${esc(ex.name)}</b><span>${it.sets} × ${repsDisp(ex, p0.reps)}</span>${w}${CHEV}</summary><div class="gp-b">
      <div class="gp-s"><div class="stones">${Array.from({ length: it.sets }, () => stone(46)).join('')}</div><div>${it.fresh ? `<span class="new">${ex.load === 'bw' ? 'First time with this one' : 'First time: the first set finds your weight'}</span>` : it.push ? `<span class="new">Pushing: ${esc(it.push)}</span>` : lastTxt}<br>${ex.load === 'bw' ? 'Bodyweight' : ex.load === 'db' ? 'lb each hand' : ex.load === 'bwplus' ? 'lb added' : 'lb'}, ${it.lo}–${it.hi} ${ex.timed ? 's' : 'reps'}, rest ${restTxt(it.rest)}${it.warmup ? ', warm-ups included' : ''}</div></div>
      <div class="gp-acts"><button class="linkbtn" data-g="howto" data-ex="${it.ex}" aria-label="How to do ${esc(ex.name)}">How to</button><button class="linkbtn" data-g="swap" ${a} aria-label="Swap ${esc(ex.name)}">Swap</button><button class="linkbtn" data-g="remove" ${a} aria-label="Remove ${esc(ex.name)} today">Remove</button><button class="linkbtn" data-g="never-one" ${a} aria-label="Never suggest ${esc(ex.name)}">Never again</button></div>
    </div></details>`;
  }).join('');
}

// ---------------------------------------------------------------- how-to: 3D demo + written technique
// One WebGL viewer for the whole app: its canvas moves into each sheet, so the 2 MB anatomy model and the GPU
// context are set up once. The viewer stops drawing by itself when the sheet closes.
let demo = null, demoCanvas = null, demoLoad = null;
const VIEWS = [['side', 'Side'], ['front', 'Front'], ['back', 'Back'], ['me', 'Your view']];
function howToSheet(id) {
  const ex = byId[id]; if (!ex) return;
  const h = howTo(id);
  const prime = Object.entries(ex.muscles).filter(([, w]) => w >= 0.9).map(([m]) => m);
  const help = Object.entries(ex.muscles).filter(([, w]) => w >= 0.4 && w < 0.9).map(([m]) => m);
  const list = (a, tag = 'ol') => `<${tag}>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</${tag}>`;
  H.sheet(`<h2>${esc(ex.name)}</h2>
    <div class="demo">
      <div class="demo-stage" id="demo-stage"><div class="demo-phase" id="demo-phase"></div><div class="demo-status" id="demo-status"></div><div class="demo-hint">Drag to turn · pinch to zoom</div></div>
      <div class="demo-ctl">
        <button class="chip" data-d="play" id="demo-play" aria-label="Pause">❚❚</button>
        <button class="chip" data-d="slow" id="demo-slow" aria-pressed="false">½ speed</button>
        <span class="demo-views">${VIEWS.map(([k, l], i) => `<button class="chip ${i ? '' : 'on'}" data-view="${k}">${l}</button>`).join('')}</span>
      </div>
      <div class="demo-legend">${prime.length ? `<span><i class="sw p"></i><b>Main muscles:</b> ${esc(prime.join(', '))}</span>` : ''}${help.length ? `<span><i class="sw s"></i><b>Helpers:</b> ${esc(help.join(', '))}</span>` : ''}</div>
    </div>
    <div class="howto">
      <h3>Setup</h3>${list(h.s)}
      <h3>The movement</h3>${list(h.d)}
      <p><b>Breathing.</b> ${esc(h.b)}</p>
      <h3>Common mistakes</h3>${list(h.x, 'ul')}
      ${ex.cue ? `<p class="howto-cue"><b>Coach’s cue:</b> ${esc(ex.cue)}</p>` : ''}
    </div>
    <p class="fine">3D anatomy: Z-Anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS (CC BY-SA 2.1 JP). Muscles in red do most of the work; orange ones help. The figure shows the pace to aim for — lower slower than you lift.</p>
    <div class="btnrow"><button class="btn" data-close>Done</button></div>`, (root) => {
    const stage = root.querySelector('#demo-stage'), phase = root.querySelector('#demo-phase'), status = root.querySelector('#demo-status');
    if (!demoCanvas) { demoCanvas = document.createElement('canvas'); demoCanvas.className = 'demo-canvas'; }
    stage.prepend(demoCanvas);
    const setPhase = (label, work) => { const el = document.getElementById('demo-phase'); if (el) { el.textContent = label; el.classList.toggle('work', !!work); } };
    const setStatus = (msg) => { const el = document.getElementById('demo-status'); if (el) { el.textContent = msg || ''; el.hidden = !msg; } };
    status.hidden = true;
    demoLoad ||= import('./demo3d.js').then((m) => { demo = m.createDemo(demoCanvas, { onPhase: (l, w) => setPhase(l, w), onStatus: (m2) => setStatus(m2) }); return demo; })
      .catch((e) => { demoLoad = null; throw e; });
    demoLoad.then((d) => { if (!demoCanvas.isConnected) return; d.setSpeed(1); d.play(); d.show(ex); })
      .catch(() => setStatus('The 3D demo couldn’t start in this browser. The written steps below still apply.'));
    phase.textContent = '';
    root.onclick = (e) => {
      const b = e.target.closest('[data-d],[data-view]'); if (!b || !demo) return;
      if (b.dataset.view) { demo.view(b.dataset.view); root.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b)); return; }
      if (b.dataset.d === 'play') { if (demo.playing) demo.pause(); else { demo.play(); demo.start(); } b.textContent = demo.playing ? '❚❚' : '▶\uFE0E'; b.setAttribute('aria-label', demo.playing ? 'Pause' : 'Play'); }
      if (b.dataset.d === 'slow') { const on = b.getAttribute('aria-pressed') !== 'true'; demo.setSpeed(on ? 0.5 : 1); b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); }
    };
  });
}

// on: another place than the gym in use (the Tonal): { p, exclude, name, where }.
function swapSheet(plan, bi, ii, done, on = null) {
  const it = plan.blocks[bi].items[ii], pl = on?.p || profile(), nm = (id) => on?.name(id) || byId[id].name;
  const used = plan.blocks.flatMap((b) => b.items.map((x) => x.ex));
  const alts = G.alternatives(it.ex, pl, on ? { exclude: on.exclude } : prefsOf(pl), used).slice(0, 20);
  H.sheet(`<h2>Swap ${esc(nm(it.ex))}</h2>
    <div class="desc">Same job, with what ${on ? `your ${on.where}` : esc(placeName(pl.name))} has.</div>
    <div class="list">${alts.map((a) => `<button class="card wcard" data-alt="${a.id}"><div class="name">${esc(nm(a.id))}</div><div class="meta">${PATTERNS[a.pattern]} · ${Object.entries(a.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(', ')}${a.stretch ? ' · long-length' : ''}</div></button>`).join('') || '<div class="empty">No other option with this equipment.</div>'}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-never>Don’t suggest ${esc(nm(it.ex))} again</button><button class="btn" data-close>Cancel</button></div>`, (root) => {
    root.onclick = (e) => {
      const a = e.target.closest('[data-alt]');
      if (a) { plan.blocks[bi].items[ii] = G.makeItem(a.dataset.alt, it, G.exerciseStats(on ? [] : sessions(), bodyLb()), pl, bodyLb(), plan.goal, !!(plan.easy || plan.deload)); H.closeSheet(); done(); return; }
      if (on && e.target.closest('[data-never]')) {
        // Never on the Tonal: the workout is built again without it.
        saveTonal({ never: [...new Set([...(tonalPrefs().never || []), it.ex])] });
        H.closeSheet(); H.toast(`${nm(it.ex)} won’t come up on your Tonal again`, { label: 'Undo', fn: () => { saveTonal({ never: (tonalPrefs().never || []).filter((x) => x !== it.ex) }); done(); } }); done(); return;
      }
      if (e.target.closest('[data-never]')) {
        excludeAndReplace(plan, bi, ii);
        H.closeSheet(); H.toast(`${byId[it.ex].name} won’t come up here again (undo under Never suggest)`); done();
      }
    };
  });
}

// Never suggest an exercise again, and put the best alternative in its place in this plan.
function excludeAndReplace(plan, bi, ii) {
  const it = plan.blocks[bi].items[ii];
  neverAgain(it.ex);
  const used = plan.blocks.flatMap((b) => b.items.map((x) => x.ex));
  const alt = G.alternatives(it.ex, profile(), prefsOf(profile()), used).find((x) => !x.travel);
  if (alt) plan.blocks[bi].items[ii] = G.makeItem(alt.id, it, G.exerciseStats(sessions(), bodyLb()), profile(), bodyLb(), plan.goal, !!(plan.easy || plan.deload));
  else {
    const b = plan.blocks[bi]; b.items.splice(ii, 1);
    if (!b.items.length) plan.blocks.splice(bi, 1); else if (b.items.length === 1) b.kind = 'single';
  }
  plan.estMin = Math.round(G.estimate(plan) / 60);
}

// Every exercise in the library, grouped by movement; tap to never see it again (or to allow it back).
function neverSheet(done) {
  const groups = {};
  for (const ex of EXERCISES) if (!bodyLeg(ex)) (groups[ex.pattern] ||= []).push(ex);
  const eq = profile().equipment;
  const body = (q) => Object.entries(groups).map(([pat, list]) => {
    const l = list.filter((ex) => !q || ex.name.toLowerCase().includes(q));
    return l.length ? `<h3 class="gs-h">${PATTERNS[pat]}</h3><div class="chips wrap">${l.map((ex) => {
      const off = neverOf(profile()).includes(ex.id);
      return `<button class="chip ${off ? 'x' : ''} ${canDo(ex, eq) ? '' : 'dim'}" data-tog="${ex.id}" aria-pressed="${off}">${off ? '⊘ ' : ''}${esc(ex.name)}</button>`;
    }).join('')}</div>` : '';
  }).join('') || '<div class="empty">No exercise matches.</div>';
  H.sheet(`<h2>Never suggest</h2>
    <div class="desc">Tap an exercise to keep it out of your workouts at ${esc(placeName(profile().name))}. Tap it again to allow it back. Faded ones need equipment this place doesn’t have.</div>
    <input class="never-q" id="never-q" type="search" placeholder="Search exercises" autocomplete="off">
    <div id="never-list">${body('')}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn primary" data-close>Done</button>${state.profiles.length > 1 ? '<button class="btn ghost" data-all>Use this list everywhere</button>' : ''}</div>`, (root) => {
    const list = root.querySelector('#never-list'), q = root.querySelector('#never-q');
    q.oninput = () => { list.innerHTML = body(q.value.trim().toLowerCase()); };
    root.onclick = (e) => {
      const b = e.target.closest('[data-tog]');
      if (b) {
        const id = b.dataset.tog, was = neverOf(profile());
        savePlace({ exclude: was.includes(id) ? was.filter((x) => x !== id) : [...was, id] });
        list.innerHTML = body(q.value.trim().toLowerCase()); done(); return;
      }
      const all = e.target.closest('[data-all]');
      if (all) { savePlace({ exclude: neverOf(profile()) }, state.profiles.map((x) => x.id)); all.textContent = '✓ In every place'; done(); return; }
      if (e.target.closest('[data-close]')) done();
    };
  });
}

function addSheet(pick, usedIds = []) {
  const at = document.getElementById('lift')?.hidden === false ? livePlace() : profile(), eq = at.equipment;
  const loaded = G.coreNeedsWeight(at, neverOf(at)), avail = EXERCISES.filter((ex) => canDo(ex, eq) && !(loaded && bodyCore(ex)) && !usedIds.includes(ex.id) && !neverOf(at).includes(ex.id));
  // Search by name, muscle or movement ("calves", "row", "curl").
  const hit = (ex, q) => !q || `${ex.name} ${PATTERNS[ex.pattern]} ${Object.entries(ex.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(' ')}`.toLowerCase().includes(q);
  const body = (q) => Object.keys(PATTERNS).map((pat) => {
    const l = avail.filter((ex) => ex.pattern === pat && hit(ex, q));
    return l.length ? `<h3 class="gs-h">${PATTERNS[pat]}</h3><div class="chips wrap">${l.map((ex) => `<button class="chip" data-add="${ex.id}">${esc(ex.name)}</button>`).join('')}</div>` : '';
  }).join('') || '<div class="empty">No exercise matches with this equipment.</div>';
  H.sheet(`<h2>Add an exercise</h2><div class="desc">All ${avail.length} you can do at ${esc(placeName(profile().name))}.</div>
    <input class="never-q" id="add-q" type="search" placeholder="Search by name or muscle" autocomplete="off">
    <div id="add-list">${body('')}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn" data-close>Cancel</button></div>`, (root) => {
    const list = root.querySelector('#add-list'), q = root.querySelector('#add-q');
    q.oninput = () => { list.innerHTML = body(q.value.trim().toLowerCase()); };
    root.onclick = (e) => { const a = e.target.closest('[data-add]'); if (a) { H.closeSheet(); pick(a.dataset.add); } };
  });
}

function editProfile(p, el, isNew) {
  const has = (k) => p.equipment.includes(k);
  H.sheet(`<h2>${isNew ? 'New place' : 'Name and weights'}</h2>
    <form class="form gym-prof" onsubmit="return false">
      <label class="stack">Name<input name="name" value="${esc(p.name)}" maxlength="40"></label>
      ${isNew ? `<div class="gym-l">Equipment</div>
      <div class="gym-eq">${EQUIPMENT.map(([k, lab]) => `<label class="row inline"><input type="checkbox" name="eq" value="${k}" ${has(k) ? 'checked' : ''}> ${lab}</label>`).join('')}</div>` : ''}
      <label>Usual session length <span class="unit">minutes</span><input name="minutes" type="number" inputmode="numeric" min="30" max="120" value="${p.minutes}"></label>
      <label>Lightest dumbbell <span class="unit">lb</span><input name="dbMin" type="number" inputmode="numeric" min="1" max="50" value="${p.dbMin}"></label>
      <label>Heaviest dumbbell <span class="unit">lb</span><input name="dbMax" type="number" inputmode="numeric" min="10" max="200" value="${p.dbMax}"></label>
      <label>Dumbbell jumps <span class="unit">lb between sizes</span><input name="dbStep" type="number" inputmode="decimal" min="1" max="10" step="0.5" value="${p.dbStep}"></label>
      <label>Cable stack jumps <span class="unit">lb per pin</span><input name="cableStep" type="number" inputmode="decimal" min="1" max="25" step="0.5" value="${p.cableStep}"></label>
      <label>Smallest barbell jump <span class="unit">lb (2.5 plates = 5)</span><input name="barStep" type="number" inputmode="decimal" min="1" max="20" step="0.5" value="${p.barStep}"></label>
    </form>
    <div class="btnrow" style="margin-top:14px"><button class="btn primary" data-save>Save</button><button class="btn" data-close>Cancel</button>${!isNew && state.profiles.length > 1 ? '<button class="btn ghost" data-del style="color:var(--bad)">Delete this place</button>' : ''}</div>`, (root) => {
    root.onclick = (e) => {
      if (e.target.closest('[data-del]')) {
        if (e.target.dataset.armed !== '1') { e.target.dataset.armed = '1'; e.target.textContent = 'Tap again to delete'; return; }
        state.profiles = state.profiles.filter((x) => x.id !== p.id); setActive(state.profiles[0].id); state.profilesAt = Date.now(); save(); H.closeSheet(); renderBuilder(el); return;
      }
      if (!e.target.closest('[data-save]')) return;
      const f = root.querySelector('form');
      const num = (n, a, b, d) => { const v = +f[n].value; return Number.isFinite(v) && v >= a && v <= b ? v : d; };
      const np = { ...p, at: Date.now(), name: f.name.value.trim() || p.name, equipment: isNew ? [...f.querySelectorAll('[name=eq]:checked')].map((x) => x.value) : p.equipment,
        minutes: num('minutes', 30, 120, p.minutes), dbMin: num('dbMin', 1, 50, p.dbMin), dbMax: num('dbMax', 10, 200, p.dbMax), dbStep: num('dbStep', 1, 10, p.dbStep),
        cableStep: num('cableStep', 1, 25, p.cableStep), barStep: num('barStep', 1, 20, p.barStep) };
      state.profiles = isNew ? [...state.profiles, np] : state.profiles.map((x) => (x.id === p.id ? np : x));
      setActive(np.id); state.profilesAt = Date.now(); ui.minutes = null; ui.tonal = false; save(); H.onPlace?.();
      H.closeSheet(); renderBuilder(el); H.toast(`${np.name} saved · ${np.equipment.length} pieces of equipment`);
    };
  });
}

// ---------------------------------------------------------------- live session
function start(plan, { profile: p = profile(), startedAt = Date.now() } = {}) {
  const blocks = structuredClone(plan.blocks);
  // Warm-up sets for the first loaded lift.
  for (const b of blocks) for (const it of b.items) if (it.warmup) it.warm = G.warmups(byId[it.ex], it.plan[0].w, it.plan[0].reps).map((x) => ({ ...x, warmup: true }));
  live = { id: 'g' + startedAt, name: `${G.SPLITS[plan.split].label} · ${p.name}`, split: plan.split, goal: plan.goal, profileId: p.id, minutes: plan.minutes, light: !!(plan.easy || plan.deload),
    startedAt, blocks, restEnd: null, restFor: null, focus: 0, notes: {} };
  uids();
  // Korey: "make sure watch heart rate starts when starting strength session" + "phone and watch gym screens should
  // communicate real time": the same session opens on the watch (heart rate, sets, weights, ratings both ways).
  if (H.mirrorLift) { live.watch = true; H.mirrorLift.start(liftState()).catch((e) => { live && (live.watch = false); saveLive(); H.toast(`Watch: ${e.message || e}`); }); }
  saveLive(); openLive();
}
// The watch started strength by itself (want = {id, t}): open the same workout here, timed from the watch's start.
// The watch's "STRENGTH · TODAY" is the plan watchLiftFor saved under that id; the heart-rate feed (no id) gets the
// Strength screen's plan; an unknown workout, or one the phone has already logged a session for since, is left alone.
function startForWatch(want) {
  if (!H.mirrorLift) return;
  // A phone session left open since earlier isn't this workout: it is saved as it was (or dropped, if empty). It used to go
  // to the watch — yesterday's Pull on his wrist, and a session 21 hours long.
  if (live) {
    const ended = Math.max(live.startedAt, ...live.blocks.flatMap((b) => b.items.flatMap((i) => (i.done || []).map((d) => d?.t || 0))));
    if ((+want.t || Date.now()) - ended > 45 * 60e3) {
      const old = live.name;
      if (G.workingSets(live).length) { finish({ fromWatch: true, at: ended }); H.toast(`${old} was still open — saved as it was`); } else { live = null; saveLive(); closeLive(); }
    }
  }
  if (live) { live.watch = true; saveLive(); H.mirrorLift.start(liftState()).catch(() => {}); return; }
  const t = Math.min(Date.now(), +want.t || Date.now());
  if (state.sessions.some((x) => !x.deleted && (x.endedAt || x.startedAt) > t - 5 * 60e3)) return;
  let plan = null, p = profile();
  if (want.id) {
    const saved = safe(() => JSON.parse(localStorage.getItem(WATCH_PLAN) || 'null'));
    if (!saved || saved.id !== want.id || !saved.plan?.blocks?.length) return;
    plan = saved.plan; p = state.profiles.find((x) => x.id === saved.profileId) || p;
  } else plan = currentPlan().plan;
  if (!plan?.blocks?.length) return;
  start(plan, { profile: p, startedAt: t });
  live.wantId = want.id || null; saveLive();
  H.toast('Strength started on your watch — it’s live here too: edit sets or tap How to');
}
let syncT = null, quietSave = false, pgCache = {};
// Every exercise in the live session gets its own id (u): watch refs name it, so a swap, skip or added exercise on
// the phone can't move a set the watch sent (or queued) onto another exercise.
function uids() { if (!live) return; live.seq ||= 0; for (const b of live.blocks) for (const it of b.items) if (it.u == null) it.u = 'x' + ++live.seq; }
function saveLive() {
  safe(() => (live ? localStorage.setItem(LIVE, JSON.stringify(live)) : localStorage.removeItem(LIVE)));
  // Every change on the phone goes to the watch (debounced), except edits that came from the watch itself.
  if (live?.watch && H.mirrorLift && !quietSave) { clearTimeout(syncT); syncT = setTimeout(() => live?.watch && H.mirrorLift.sync(liftState()).catch(() => {}), 250); }
}

// ---------------------------------------------------------------- the phone session as the watch sees it
// Same order as toWatchLift (warm-ups, then rounds), every set with a ref ("block.item.set", warm-ups "block.item.wN"),
// what's done, and the rest timer. The watch shows it and sends back what's done/changed there by ref.
function liftState({ ended = false, discard = false } = {}) {
  uids();
  const p = livePlace(), exercises = [], idx = {}, sets = [];
  // Progress figures don't change during a session: worked out once.
  if (pgCache.id !== live.id) { const st = G.exerciseStats(sessions(), bodyLb()), bw = bodyLb(); pgCache = { id: live.id, fn: (id) => progressOf(id, st, bw) }; }
  const exOf = (it) => {
    if (idx[it.ex] != null) return idx[it.ex];
    const ex = byId[it.ex]; idx[it.ex] = exercises.length;
    exercises.push({ id: it.ex, name: ex.name, unit: ex.load === 'db' ? 'lb each' : ex.load === 'bwplus' ? '+lb' : 'lb', step: G.stepOf(ex, p) || 5,
      bw: ex.load === 'bw', timed: !!ex.timed, lo: it.lo, hi: it.hi, cue: ex.cue || '', ...pgCache.fn(it.ex), ...ruleOf(ex, it, p, bodyLb()) });
    return idx[it.ex];
  };
  live.blocks.forEach((b, bi) => {
    b.items.forEach((it, ii) => (it.warm || []).forEach((w, k) => sets.push({ e: exOf(it), w: w.w, reps: w.reps, rest: 60, warm: true, ref: `${it.u}.w${k}`,
      ...(k < (it.warmDone || 0) ? { d: { w: w.w, reps: w.reps, rating: 'right' } } : {}) })));
    const rounds = Math.max(0, ...b.items.map((i) => i.sets));
    for (let r = 0; r < rounds; r++) {
      b.items.forEach((it, ii) => {
        if (r >= it.sets) return;
        const pl = it.plan[r] || it.plan[it.plan.length - 1] || { w: 0, reps: it.lo || 8 }, d = it.done[r];
        const lastInRound = b.items.slice(ii + 1).every((o) => r >= o.sets);
        const rest = b.kind === 'single' ? it.rest : lastInRound ? b.rest : b.between;
        sets.push({ e: exOf(it), w: byId[it.ex].load === 'bw' ? 0 : pl.w, reps: pl.reps, rest: Math.round(rest || 0), warm: false, ref: `${it.u}.${r}`,
          // a = answered: a set done on the phone is always rated there (the rate sheet); a watch set once it was rated.
          ...(d ? { d: { w: d.w, reps: d.reps, rating: G.rateKey(d.rating), ...told(d), ...(!d.inferred && (!d.watch || d.ans) ? { a: true } : {}) } } : {}) });
      });
    }
  });
  if (sets.length) sets[sets.length - 1].rest = 0;
  // next = the set the phone shows as current (its open block), last = the newest set done on either side — the
  // watch shows the same set and rates the right one.
  const fb = live.blocks[live.focus] && nextIn(live.blocks[live.focus]) ? live.focus : live.blocks.findIndex((b) => nextIn(b));
  const n = fb >= 0 ? nextIn(live.blocks[fb]) : null;
  let last = null, lastT = 0;
  for (const b of live.blocks) for (const it of b.items) it.done.forEach((d, k) => { if (d && (d.t || 0) >= lastT) { lastT = d.t || 0; last = `${it.u}.${k}`; } });
  return { id: live.id, name: live.name, mins: live.minutes || 45, exercises, sets, mirror: true, n: Date.now(), restEnd: live.restEnd || null,
    ...(n ? { next: n.warm ? `${n.it.u}.w${n.k}` : `${n.it.u}.${n.k}` } : {}), ...(last ? { last } : {}),
    ...(ended ? { ended: true } : {}), ...(discard ? { discard: true } : {}) };
}
const byRef = (ref) => {
  const m = /^(x\d+)\.(w?)(\d+)$/.exec(ref || ''); if (!m || !live) return null;
  for (const [bi, b] of live.blocks.entries()) {
    const ii = b.items.findIndex((it) => it.u === m[1]);
    if (ii >= 0) { const it = b.items[ii]; return { b, it, ex: byId[it.ex], warm: !!m[2], k: +m[3], bi, ii }; }
  }
  return null;
};
// What the watch sends: heart rate every second, and (batched, in order) sets done, weight/rep changes and ratings.
export function watchLiftEvent(m) {
  // A strength workout started on the watch asks for the same session here (live, editable, How-to demos): start
  // today's plan as a mirrored session — the watch takes it over and sends the sets it already did.
  const want = (m.events || []).find((e) => e.ev === 'want');
  if (want && Date.now() - (+want.t || 0) < 3 * 3600e3) startForWatch(want);
  if (!live || (m.id && m.id !== live.id && !m.events)) return false;
  if (m.hr) {
    live.hr = m.hr; live.hrAt = Date.now(); live.hrN = (live.hrN || 0) + 1; live.hrSum = (live.hrSum || 0) + m.hr; live.hrMax = Math.max(live.hrMax || 0, m.hr);
    const el = document.getElementById('lift-hr'); if (el) el.textContent = `♥\uFE0E ${m.hr}`;
  }
  let changed = false, sync = false;
  for (const e of m.events || []) {
    if (e.id !== live.id) continue;
    if (e.ev === 'edit') {
      for (const x of e.sets || []) { const t = byRef(x.ref); if (!t) continue; const p = t.warm ? t.it.warm?.[t.k] : t.it.plan[t.k]; if (p && !(t.warm ? t.k < (t.it.warmDone || 0) : t.it.done[t.k])) { p.w = +x.w; p.reps = +x.reps; changed = true; } }
    } else if (e.ev === 'done') {
      const t = byRef(e.ref); if (!t) continue;
      const at = +e.t || Date.now();
      if (t.warm) { if (t.k >= (t.it.warmDone || 0) && t.k < (t.it.warm || []).length) { t.it.warmDone = t.k + 1; if (!m.final) startRest(t.b, t.it, true, at); changed = sync = true; } continue; }
      if (t.k >= t.it.sets) continue;   // a set the phone removed meanwhile
      const old = t.it.done[t.k];
      if (old && !old.inferred) {
        // Already here, but its answer got lost on the way (the watch's own record at the end has it).
        if (old.watch && !old.ans && e.left != null && e.left >= 0) { Object.assign(old, { ans: true, rating: G.rateKey(e.rating), ...(e.goal > 0 && e.reps > 0 ? { reps: +e.reps } : {}) }, told(e)); reAdjust(t.it, t.ex, t.bi, t.ii); changed = sync = true; }
        continue;
      }
      // An earlier set's message got lost (the phone app was reloading, or out of reach): fill it from the plan so the
      // session has no gaps — the watch's own record replaces it if it arrives (finishFromWatch sends every set).
      for (let j = t.it.done.length; j < t.k; j++) { const pl = t.it.plan[j] || { w: +e.w, reps: +e.reps }; t.it.done[j] = { w: t.ex.load === 'bw' ? 0 : pl.w, reps: pl.reps, rating: 'right', t: at, watch: true, inferred: true }; }
      t.it.plan[t.k] = { w: +e.w, reps: +e.reps };
      t.it.done[t.k] = { w: t.ex.load === 'bw' ? 0 : +e.w, reps: +e.reps, rating: G.rateKey(e.rating), t: at, watch: true, ...told(e), ...(e.left != null ? { ans: true } : {}) };
      reAdjust(t.it, t.ex, t.bi, t.ii); if (!m.final && !old) startRest(t.b, t.it, false, at); changed = sync = true;
    } else if (e.ev === 'rest') {
      // +30 s / −15 s / skip on the watch's rest screen.
      live.restEnd = e.restEnd && e.restEnd > Date.now() ? +e.restEnd : null;
      if (live.restEnd) live.restFor = Math.max(live.restFor || 0, (live.restEnd - Date.now()) / 1000);
      live._cd = null; changed = true;
    } else if (e.ev === 'rate') {
      const t = byRef(e.ref); if (!t || t.warm || !t.it.done[t.k]) continue;
      // left −1: the answer taken back (tapped again). Reps he couldn't do come with it (reps + goal).
      const d = t.it.done[t.k]; d.rating = G.rateKey(e.rating); d.ans = !(e.left < 0);
      if (d.goal && e.goal == null) d.reps = d.goal;
      delete d.left; delete d.goal; if (e.goal != null && e.reps > 0) d.reps = +e.reps; Object.assign(d, told(e));
      reAdjust(t.it, t.ex, t.bi, t.ii); changed = sync = true;
    }
  }
  if (changed) {
    quietSave = !sync; saveLive(); quietSave = false;   // done/rate → the phone's next weights go back to the watch
    if (!document.getElementById('lift').hidden) renderLive();
  }
  return true;
}
export const hasLive = () => !!live;

// The next thing to do in a block: warm-ups first, then rounds across the block's exercises.
function nextIn(b) {
  for (const it of b.items) if (it.warm && (it.warmDone || 0) < it.warm.length) return { it, warm: true, k: it.warmDone || 0 };
  const rounds = Math.max(...b.items.map((i) => i.sets));
  for (let r = 0; r < rounds; r++) for (const it of b.items) if (r < it.sets && it.done.length <= r) return { it, k: r };
  return null;
}

export function openLive() {
  if (!live) return;
  const el = document.getElementById('lift');
  el.hidden = false;
  H.keepAwake();
  renderLive();
  clearInterval(tick);
  tick = setInterval(tickLive, 250);
}
function closeLive() { clearInterval(tick); tick = null; document.getElementById('lift').hidden = true; H.releaseWake?.(); }

function tickLive() {
  if (!live) return;
  const el = document.getElementById('lift-elapsed');
  if (el) el.textContent = mmss((Date.now() - live.startedAt) / 1000);
  const hr = document.getElementById('lift-hr');
  if (hr && (!live.hrAt || Date.now() - live.hrAt > 10e3)) hr.textContent = '♥\uFE0E --';
  const r = document.getElementById('lift-rest');
  if (!r) return;
  if (!live.restEnd) { r.hidden = true; return; }
  const left = (live.restEnd - Date.now()) / 1000;
  r.hidden = false;
  r.querySelector('.rt-time').textContent = mmss(left);
  r.querySelector('.rt-bar i').style.width = `${Math.max(0, Math.min(100, (1 - left / live.restFor) * 100))}%`;
  if (left <= 3.2 && left > 0 && !live._cd?.[Math.ceil(left)]) { (live._cd ||= {})[Math.ceil(left)] = 1; H.beep(660, 0.08); }
  if (left <= 0) {
    // Not sent to the watch: it ends the same rest on its own clock and gives its own alert.
    live.restEnd = null; live._cd = null; quietSave = true; saveLive(); quietSave = false;
    H.beep(988, 0.25, 0.25); setTimeout(() => H.beep(1318, 0.3, 0.25), 260);
    try { navigator.vibrate?.([200, 100, 200]); } catch (e) {}
    H.say('Rest over. Next set.');
    r.hidden = true;
  }
}

function renderLive() {
  const el = document.getElementById('lift');
  const total = live.blocks.reduce((a, b) => a + b.items.reduce((x, i) => x + i.sets, 0), 0);
  const done = live.blocks.reduce((a, b) => a + b.items.reduce((x, i) => x + i.done.length, 0), 0);
  // Focus the first unfinished block unless the user opened another.
  if (live.focus == null || !live.blocks[live.focus]) live.focus = 0;
  if (!nextIn(live.blocks[live.focus]) && live.auto !== false) { const n = live.blocks.findIndex((b) => nextIn(b)); if (n >= 0) live.focus = n; }
  el.innerHTML = `
    <img class="wolf" src="img/face.webp" alt="">
    <div class="ride-top">
      <button class="icon" data-l="close" aria-label="Minimise">${CHEV}</button>
      <div class="ride-title"><div>${esc(live.name.split(' · ')[0])}</div><div class="sub"><span id="lift-elapsed">${mmss((Date.now() - live.startedAt) / 1000)}</span>, ${done} of ${total} sets${live.watch ? `, <span id="lift-hr" class="lift-hr">${live.hr && Date.now() - live.hrAt < 10e3 ? `♥\uFE0E ${live.hr}` : '♥\uFE0E --'}</span>` : ''}</div></div>
      <button class="btn ghost small" data-l="finish">Finish</button>
    </div>
    <div class="lift-body">${live.blocks.map((b, bi) => (bi === live.focus ? liveBlock(b, bi) : '')).join('')}${live.blocks.map((b, bi) => (bi === live.focus ? '' : liveBlock(b, bi))).join('')}
      <div class="btnrow lift-foot"><button class="btn ghost" data-l="add">Add an exercise</button><button class="btn" data-l="finish">Finish workout</button></div>
    </div>
    <div class="lift-rest" id="lift-rest" hidden>
      <div class="rt-top"><span class="rt-time">0:00</span><div class="rt-next" id="rt-next"></div></div>
      <div class="rt-bar"><i></i></div>
      <div class="btnrow"><button class="btn" data-l="rest-15">−15 s</button><button class="btn" data-l="rest+30">+30 s</button><button class="btn" data-l="rest-skip">Skip rest</button></div>
    </div>`;
  const nx = document.getElementById('rt-next');
  if (nx && live.restEnd) nx.innerHTML = nextLabel();
  tickLive();
  el.onclick = onLiveClick;
  el.onchange = onLiveChange;
  if (live._scroll) { el.querySelector('.lift-body').scrollTo({ top: 0 }); live._scroll = false; }
}

function nextLabel() {
  for (let bi = live.focus; bi < live.blocks.length; bi++) {
    const n = nextIn(live.blocks[bi]); if (!n) continue;
    const ex = byId[n.it.ex], p = n.warm ? n.it.warm[n.k] : n.it.plan[n.k] || n.it.plan[n.it.plan.length - 1];
    return `Next: ${n.warm ? `warm-up${n.it.warm.length > 1 ? ` ${n.k + 1} of ${n.it.warm.length}` : ''}` : `set ${n.k + 1} of ${n.it.sets}`}<br><b>${ex.load === 'bw' ? '' : wDisp(ex, p.w) + ' × '}${repsDisp(ex, p.reps)}</b><br>${esc(ex.name)}`;
  }
  return 'Last set done. Tap Finish when you’re ready.';
}

function liveBlock(b, bi) {
  const n = nextIn(b);
  const focus = bi === live.focus;
  const setsDone = b.items.reduce((a, i) => a + i.done.length, 0), setsAll = b.items.reduce((a, i) => a + i.sets, 0);
  const title = b.items.map((i) => byId[i.ex]?.name || 'Exercise').join(' + ');
  if (!focus) return `<button class="lb ${n ? '' : 'complete'}" data-l="focus" data-b="${bi}"><span>${esc(title)}</span><span class="meta">${n ? `${setsDone} of ${setsAll}` : '✓'}</span></button>`;
  return `<div class="lb focus">${b.items.map((it, ii) => liveItem(b, bi, it, ii, n)).join('')}</div>`;
}

// The set to do now, as big as it gets; under it every set as a column: ice = done (tap to change the answer), stone = to come.
function liveItem(b, bi, it, ii, n) {
  const ex = byId[it.ex], here = n && n.it === it, at = (k, warm) => `data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}"`;
  const val = (p) => (ex.load === 'bw' ? p.reps : (p.w || 1) * (1 + p.reps / 30)), all = [...(it.warm || []), ...it.plan.slice(0, it.sets), ...it.done], top = Math.max(1, ...all.filter(Boolean).map(val));
  const num = (p) => (ex.load === 'bw' ? repsDisp(ex, p.reps) : `${p.w}×${p.reps}`);
  const row = (k, p, warm) => {
    const d = warm ? (k < (it.warmDone || 0) ? p : null) : it.done[k], cur = here && n.k === k && !!n.warm === !!warm;
    const body = (x, lit) => `<b>${num(x)}</b>${stone(26 + 66 * (val(x) / top), lit)}`;
    if (d && warm) return `<div class="sr done warm">${body(d, 'ice')}<span>warm-up</span></div>`;
    if (d) return `<button class="sr done rate r-${G.rateKey(d.rating)}" data-l="rerate" ${at(k)} aria-label="Set ${k + 1}, change the answer">${body(d, 'ice')}<span>${ex.pattern === 'power' && d.left == null ? '✓' : G.setLabel(ex, d) || (ex.timed ? 'time left?' : 'reps left?')}</span></button>`;
    return `<div class="sr ${cur ? 'cur' : 'todo'}${warm ? ' warm' : ''}">${body(p, cur ? 'mid' : '')}<span>${cur ? 'now' : warm ? 'warm-up' : ''}</span></div>`;
  };
  const p = here ? (n.warm ? it.warm[n.k] : it.plan[n.k]) : null, step = G.stepOf(ex, livePlace()), len = p ? String(p.w).length : 0;
  const big = p ? `<div class="big">${ex.load === 'bw' ? '<div class="bw">Bodyweight</div>' : `<input class="${len > 4 ? 'xl' : len > 3 ? 'long' : ''}" style="width:${Math.max(len, 3)}ch" inputmode="decimal" data-f="w" ${at(n.k, n.warm)} value="${p.w}" aria-label="Weight in pounds">`}
      <div class="r"><span>×</span><input style="width:${String(p.reps).length}ch" inputmode="numeric" data-f="reps" ${at(n.k, n.warm)} value="${p.reps}" aria-label="${ex.timed ? 'Seconds' : 'Reps'}"></div></div>
    <div class="step2">${ex.load === 'bw' ? '<span></span>' : `<div class="stp"><button data-l="w-" ${at(n.k, n.warm)} aria-label="Lighter">−</button><button data-l="w+" ${at(n.k, n.warm)} aria-label="Heavier ${step} lb">+</button><span class="u">${ex.load === 'bwplus' ? 'lb added' : ex.load === 'db' ? 'lb each' : 'lb'}</span></div>`}
      <div class="stp r"><span class="u">${ex.timed ? 'seconds' : ex.uni ? 'a side' : 'reps'}</span><button data-l="r-" ${at(n.k, n.warm)} aria-label="Fewer">−</button><button data-l="r+" ${at(n.k, n.warm)} aria-label="More">+</button></div></div>
    <button class="sdone" data-l="${n.warm ? 'warmdone' : 'done'}" ${at(n.k)}>${n.warm ? 'Warm-up done' : 'Done'}</button>` : '';
  const note = live.notes[`${bi}.${ii}`], cols = (it.warm || []).length + it.sets;
  return `<div class="li">
    <div class="li-h"><div class="li-name">${esc(ex.name)}</div>
      <div class="meta">${here && !n.warm ? `Set ${n.k + 1} of ${it.sets}: ` : here ? `Warm-up ${n.k + 1} of ${it.warm.length}, light. Then ` : ''}${it.lo}–${it.hi} ${ex.timed ? 's' : 'reps'}, aim for ${it.rir === 0 ? 'nothing left' : `${it.rir} left`}</div>
      <div class="li-hb"><button class="linkbtn howto-b" data-l="howto" data-b="${bi}" data-i="${ii}" aria-label="How to do ${esc(ex.name)}">How to</button>${it.done.length < it.sets ? `<button class="linkbtn" data-l="swap" data-b="${bi}" data-i="${ii}" aria-label="Swap ${esc(ex.name)}">Swap</button>` : ''}</div></div>
    ${it.fresh && !it.done.length && ex.load !== 'bw' ? '<div class="li-note">First time. Pick a weight you could do for a few more reps than shown.</div>' : ''}
    ${note ? `<div class="li-note">${esc(note)}</div>` : ''}
    ${big}
    <div class="sets${cols < 5 ? ' few' : ''}">${(it.warm || []).map((x, k) => row(k, x, true)).join('')}${it.plan.slice(0, it.sets).map((x, k) => row(k, x, false)).join('')}</div>
    <div class="li-acts"><button class="linkbtn" data-l="addset" data-b="${bi}" data-i="${ii}">Add a set</button>${it.sets > it.done.length ? `<button class="linkbtn" data-l="dropset" data-b="${bi}" data-i="${ii}">Drop a set</button>` : ''}</div>
    ${ex.cue ? `<div class="li-cue">${esc(ex.cue)}</div>` : ''}
  </div>`;
}

function target(t) { const b = live.blocks[+t.dataset.b]; const it = b.items[+t.dataset.i]; return { b, it, ex: byId[it.ex], k: +t.dataset.k, warm: t.dataset.w === '1' }; }
function onLiveChange(e) {
  const f = e.target.dataset.f; if (!f) return;
  const { it, k, warm } = target(e.target);
  const p = warm ? it.warm[k] : it.plan[k];
  const v = parseFloat(String(e.target.value).replace(',', '.'));
  if (Number.isFinite(v) && v >= 0) p[f] = f === 'reps' ? Math.round(v) : Math.round(v * 2) / 2;
  saveLive();
}
function onLiveClick(e) {
  const t = e.target.closest('[data-l]'); if (!t) return;
  const a = t.dataset.l;
  if (a === 'close') { closeLive(); H.onChange?.(); return; }
  if (a === 'finish') { finish(); return; }
  if (a === 'focus') { live.focus = +t.dataset.b; live.auto = false; live._scroll = true; renderLive(); return; }
  if (a === 'rest-15') { live.restEnd -= 15000; saveLive(); return; }
  if (a === 'rest+30') { live.restEnd += 30000; live.restFor += 30; saveLive(); return; }
  if (a === 'rest-skip') { live.restEnd = null; saveLive(); tickLive(); return; }
  if (a === 'add') { addSheet((id) => { live.blocks.push({ kind: 'single', rest: 90, items: [addedItem(id, livePlace(), live.goal, !!live.light)] }); live.focus = live.blocks.length - 1; uids(); saveLive(); renderLive(); }, live.blocks.flatMap((b) => b.items.map((i) => i.ex))); return; }
  const { b, it, ex, k, warm } = target(t);
  if (a === 'howto') { howToSheet(it.ex); return; }
  if (a === 'w-' || a === 'w+' || a === 'r-' || a === 'r+') {
    const p = warm ? it.warm[k] : it.plan[k];
    if (a[0] === 'w') p.w = Math.max(0, G.bump(ex, p.w, livePlace(), a === 'w+' ? 1 : -1));
    else p.reps = Math.max(1, p.reps + (a === 'r+' ? (ex.timed ? 5 : 1) : (ex.timed ? -5 : -1)));
    saveLive(); renderLive(); return;
  }
  if (a === 'warmdone') { it.warmDone = (it.warmDone || 0) + 1; startRest(b, it, true); saveLive(); renderLive(); return; }
  // Jumps stop while they're fast, never near the end: nothing to ask.
  if (a === 'done') { const at = Date.now(); if (ex.pattern === 'power') logSet(b, it, ex, k, {}, at); else leftSheet(ex, it.plan[k].reps, (ans) => logSet(b, it, ex, k, ans, at)); return; }
  if (a === 'rerate') {
    const d = it.done[k]; if (ex.pattern === 'power') return;
    leftSheet(ex, d.goal || d.reps, (ans) => { const reps = d.goal || d.reps; delete d.goal; delete d.na; Object.assign(d, { reps, ans: true }, ans, { rating: G.rateOf(ans.left, it.rir) }); reAdjust(it, ex, +t.dataset.b, +t.dataset.i); saveLive(); renderLive(); }, d);
    return;
  }
  if (a === 'addset') { it.sets += 1; it.plan[it.sets - 1] = { ...(it.plan[it.sets - 2] || it.plan[0]) }; saveLive(); renderLive(); return; }
  if (a === 'dropset') { if (it.sets > it.done.length) { it.sets -= 1; it.plan.length = it.sets; } saveLive(); renderLive(); return; }
  if (a === 'swap') {
    const used = live.blocks.flatMap((x) => x.items.map((i) => i.ex));
    const alts = G.alternatives(it.ex, livePlace(), prefsOf(livePlace()), used).slice(0, 20);
    H.sheet(`<h2>Swap ${esc(ex.name)}</h2><div class="desc">Machine taken, something hurts, or just not feeling it? These do the same job${it.done.length ? ` — your ${it.done.length} finished set${it.done.length > 1 ? 's stay' : ' stays'} logged` : ''}:</div>
      <div class="list">${alts.map((x) => `<button class="card wcard" data-alt="${x.id}"><div class="name">${esc(x.name)}</div><div class="meta">${PATTERNS[x.pattern]} · ${Object.entries(x.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(', ')}</div></button>`).join('') || '<div class="empty">No other option with this equipment.</div>'}</div>
      <label class="row inline" style="margin-top:12px"><input type="checkbox" id="swap-never"> Don’t suggest ${esc(ex.name)} again</label>
      <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-skip>Skip it today</button><button class="btn" data-close>Cancel</button></div>`, (root) => {
      root.onclick = (ev) => {
        const x = ev.target.closest('[data-alt]'), skip = ev.target.closest('[data-skip]');
        if (!x && !skip) return;
        if (root.querySelector('#swap-never')?.checked) neverAgain(it.ex, livePlace());
        const idx = b.items.indexOf(it);
        const left = it.sets - it.done.length;
        const repl = x ? G.makeItem(x.dataset.alt, { ...it, sets: left, warmup: false }, G.exerciseStats(sessions(), bodyLb()), livePlace(), bodyLb(), live.goal, !!live.light) : null;
        if (it.done.length) { it.sets = it.done.length; it.plan.length = it.sets; if (repl) b.items.splice(idx + 1, 0, repl); }
        else if (repl) b.items[idx] = repl; else b.items.splice(idx, 1);
        if (!b.items.length) live.blocks.splice(live.blocks.indexOf(b), 1);
        live.notes[`${live.blocks.indexOf(b)}.${idx}`] = '';
        uids(); H.closeSheet(); saveLive(); renderLive();
      };
    });
  }
}

// After a set: how many more could he have done — 0, 1, 2, 3+ — or, when he couldn't do them all, how many he got.
// cb({ left }) or cb({ left: 0, reps, goal }). `had`: the set being changed.
function leftSheet(ex, goal, cb, had) {
  const opts = ex.timed ? G.LEFTS_S : G.LEFTS, was = had && had.left != null && !G.missed(had) ? had.left : null, by = ex.timed ? 5 : 1;
  const got = []; for (let r = goal - by; r >= 1 && got.length < 40; r -= by) got.push(r);
  const chip = (r) => `<button class="chip ${had && G.missed(had) && had.reps === r ? 'on' : ''}" data-got="${r}">${r}${ex.timed ? ' s' : ''}</button>`, first = got.length <= 7 ? 7 : 6;
  const hit = had && G.missed(had);
  H.sheet(`<h2>${ex.timed ? 'How much longer could you hold it?' : 'How many more could you do?'}</h2><div class="desc">With good form. This picks your next set.</div>
    <div class="rate-grid">${opts.map(([n, sub], i) => `<button class="rate-b left-${i} ${was === i ? 'on' : ''}" data-left="${i}" aria-label="${esc(sub)}"><b>${n.replace(' s', '')}</b>${stone([44, 74, 104, 134][i])}</button>`).join('')}</div>
    ${got.length ? `<button class="btn" data-miss style="width:100%;margin-top:14px" ${hit ? 'hidden' : ''}>I couldn’t finish the set</button><div data-got-box ${hit ? '' : 'hidden'}><div class="left-l">You planned ${goal}${ex.timed ? ' s' : ''}. How many did you get?</div><div class="chips wrap left-got">${got.slice(0, first).map(chip).join('')}${got.length > first ? '<button class="chip" data-more>fewer…</button>' : ''}</div></div>` : ''}`, (root) => {
    root.onclick = (e) => {
      const l = e.target.closest('[data-left]'), g = e.target.closest('[data-got]'), m = e.target.closest('[data-more]');
      if (m) { m.outerHTML = got.slice(first).map(chip).join(''); return; }
      const miss = e.target.closest('[data-miss]'); if (miss) { miss.hidden = true; root.querySelector('[data-got-box]').hidden = false; return; }
      if (l) { H.closeSheet(); cb({ left: +l.dataset.left }); } else if (g) { H.closeSheet(); cb({ left: 0, reps: +g.dataset.got, goal }); }
    };
  });
}

// `at`: when he tapped Done. The rest runs from there, not from his answer.
function logSet(b, it, ex, k, ans, at = Date.now()) {
  const p = it.plan[k];
  const set = { w: ex.load === 'bw' ? 0 : p.w, reps: p.reps, rating: ans.left == null ? 'right' : G.rateOf(ans.left, it.rir), t: at, ...ans };
  it.done[k] = set;
  reAdjust(it, ex, live.blocks.indexOf(b), b.items.indexOf(it));
  startRest(b, it, false, at);
  saveLive(); renderLive();
}
// Remaining sets follow the last rated set (and anything you changed by hand).
function reAdjust(it, ex, bi, ii) {
  const last = it.done[it.done.length - 1]; if (!last) return;
  const nx = G.adjustAfter(ex, it, last, livePlace(), bodyLb());
  for (let j = it.done.length; j < it.sets; j++) it.plan[j] = { w: nx.w, reps: nx.reps };
  live.notes[`${bi}.${ii}`] = it.done.length < it.sets && nx.note ? `Next set: ${nx.note}.` : '';
}
function startRest(b, it, warm, at = Date.now()) {
  const idx = b.items.indexOf(it);
  const endOfRound = idx === b.items.length - 1 || b.items.slice(idx + 1).every((o) => o.done.length >= o.sets);
  const secs = warm ? 60 : b.kind === 'single' ? it.rest : endOfRound ? b.rest : b.between;
  const blockDone = !nextIn(b);
  const allDone = !live.blocks.some((x) => nextIn(x));
  if (allDone) { live.restEnd = null; return; }
  if (blockDone) { live.focus = live.blocks.findIndex((x) => nextIn(x)); live.auto = true; live._scroll = true; }
  // A set done on the watch while the phone was out of reach arrives late: its rest runs from when it was done.
  const end = at + secs * 1000;
  if (end <= Date.now() + 1000) { if (at < Date.now() - 5000) { live.restEnd = null; return; } }
  live.restFor = secs; live.restEnd = end; live._cd = null;
}

function endOnWatch(discard = false) { if (live?.watch && H.mirrorLift) { clearTimeout(syncT); H.mirrorLift.sync(liftState({ ended: true, discard })).catch(() => {}); } }
function finish(opts = {}) {
  const n = G.workingSets(live).length;
  if (!n) {
    H.sheet(`<h2>No sets logged</h2><div class="desc">Discard this workout?</div><div class="btnrow"><button class="btn primary" data-discard>Discard</button><button class="btn" data-close>Keep going</button></div>`, (root) => {
      root.onclick = (e) => { if (e.target.closest('[data-discard]')) { endOnWatch(true); live = null; saveLive(); H.closeSheet(); closeLive(); H.onChange?.(); } };
    });
    return;
  }
  endOnWatch();      // ended on the watch too: or the open session stays in everything the watch is sent, and its next one takes it for its own
  // Ended on the watch: at the watch's time, not when this page heard of it (a lift grew by the whole run after it).
  const lastSet = Math.max(live.startedAt, ...live.blocks.flatMap((b) => b.items.flatMap((i) => (i.done || []).map((d) => d?.t || 0))));
  const s = { ...live, endedAt: opts.at > 0 ? Math.min(Date.now(), Math.max(lastSet, Math.round(opts.at))) : Date.now() };
  if (live.hrN >= 20) { s.avgHr = Math.round(live.hrSum / live.hrN); s.maxHr = live.hrMax; }
  if (opts.avgHr) { s.avgHr = opts.avgHr; s.maxHr = opts.maxHr || s.maxHr; }
  delete s.seq; delete s.wantId;
  delete s.restEnd; delete s.restFor; delete s.focus; delete s.notes; delete s._cd; delete s.auto; delete s._scroll;
  if (live.watch) s.mirrored = true;
  delete s.watch; delete s.hr; delete s.hrAt; delete s.hrN; delete s.hrSum; delete s.hrMax;
  for (const b of s.blocks) for (const it of b.items) { it.done = it.done.filter(Boolean).map(({ inferred, ...d }) => d); if (it.warm?.length) it.warmDone = Math.min(it.warmDone || 0, it.warm.length); else delete it.warmDone; delete it.warm; delete it.u; }
  s.summary = G.summarize(s, bodyLb(), sessions());
  state.sessions = [s, ...state.sessions];
  live = null; saveLive(); save();
  closeLive();
  H.onChange?.();
  if (opts.fromWatch) return s;
  showSummary(s, { ask: true });
  return s;
}
// The mirrored session ended on the watch ({gymDone} with the phone session's id): any sets not seen yet are
// applied, then the phone session finishes — one session, not two. Returns the session (or null if not ours).
export function finishFromWatch(x) {
  if (live && x.id === live.id) {
    watchLiftEvent({ final: true, events: (x.sets || []).filter((st) => st.ref).map((st) => ({ id: live.id, ev: 'done', ref: st.ref, w: st.w, reps: st.reps, rating: st.rating, t: st.t, ...told(st) })) });
    // Forge stopped on the watch in the middle (`cut`): its sets are in, and the session goes on here.
    if (x.cut) { if (x.avgHr && (live.hrN || 0) < 20) { live.hrN = 20; live.hrSum = x.avgHr * 20; live.hrMax = Math.max(live.hrMax || 0, x.maxHr || 0); } saveLive(); return { cut: true, name: live.name }; }
    if (!G.workingSets(live).length) { endOnWatch(true); live = null; saveLive(); closeLive(); H.onChange?.(); return { skipped: true }; }
    return finish({ fromWatch: true, at: x.at, avgHr: x.avgHr, maxHr: x.maxHr });
  }
  const s = state.sessions.find((y) => y.id === x.id);
  if (s) { if (x.avgHr) { s.avgHr = x.avgHr; s.maxHr = x.maxHr || null; s.summary = G.summarize(s, bodyLb(), sessions().filter((y) => y.startedAt < s.startedAt)); save(); } return { skipped: true }; }
  return null;
}
// Heart rate from the watch after the phone finished the session. The watch measured the whole session (the phone
// only saw the messages that reached it), so its numbers win.
export function patchSessionHr({ id, avgHr, maxHr }) {
  const s = state.sessions.find((y) => y.id === id); if (!s || !avgHr) return;
  s.avgHr = avgHr; s.maxHr = maxHr || s.maxHr || null; s.summary = G.summarize(s, bodyLb(), sessions().filter((y) => y.startedAt < s.startedAt)); save(); H.onChange?.();
}
// A finished phone session that ran mirrored at the same time as this separate watch session.
export function overlapsMirrored(x) {
  const st = x.start || x.at - (x.secs || 0) * 1000;
  return state.sessions.find((s) => s.mirrored && !s.deleted && s.startedAt < x.at && (s.endedAt || s.startedAt) > st - 5 * 60e3) || null;
}
// A strength workout done on the watch as its own session (it opened before the phone's start reached it) while
// the phone runs one: its sets go into the phone's session by exercise, and its heart rate too — one session.
// Only when it is the same workout: a phone session left open since yesterday swallowed today's watch workout ("Watch sets
// added … (0)"). Sets that have no place in the phone's plan are added to it.
export function mergeWatchSets(x) {
  if (!live || !x.sets?.length) return null;
  const from = x.start || x.at - (x.secs || 0) * 1000, items = () => live.blocks.flatMap((b) => b.items), mine = items();
  const last = Math.max(live.startedAt, ...mine.flatMap((i) => (i.done || []).map((d) => d?.t || 0)));
  if (from < live.startedAt - 15 * 60e3 || from > last + 45 * 60e3) return null;
  const work = x.sets.filter((st) => !st.warm && byId[x.exercises?.[st.e]?.id]).map((st) => x.exercises[st.e].id);
  if (!work.length || work.filter((id) => mine.some((i) => i.ex === id)).length < work.length / 2) return null;
  for (const id of new Set(work)) {
    const n = work.filter((y) => y === id).length, its = items().filter((i) => i.ex === id), room = its.reduce((t, i) => t + i.sets - (i.done || []).filter(Boolean).length, 0);
    if (!its.length) { const it = { ...addedItem(id, livePlace(), live.goal, !!live.light), sets: n, warmup: false }; it.plan = Array.from({ length: n }, () => ({ ...(it.plan[0] || { w: 0, reps: 8 }) })); live.blocks.push({ kind: 'single', rest: it.rest, items: [it] }); }
    else for (let k = room; k < n; k++) { const it = its[its.length - 1]; it.sets++; it.plan.push({ ...(it.plan[it.plan.length - 1] || { w: 0, reps: 8 }) }); }
  }
  uids();
  const events = [];
  const claimed = new Set();
  for (const st of x.sets) {
    const exd = x.exercises?.[st.e]; if (!exd) continue;
    for (const b of live.blocks) for (const it of b.items) {
      if (it.ex !== exd.id || events.some((e) => e._st === st)) continue;
      if (st.warm) { const k = (it.warm || []).findIndex((_, j) => j >= (it.warmDone || 0) && !claimed.has(`${it.u}.w${j}`)); if (k >= 0) { claimed.add(`${it.u}.w${k}`); events.push({ _st: st, id: live.id, ev: 'done', ref: `${it.u}.w${k}`, w: st.w, reps: st.reps, t: st.t }); } continue; }
      let k = 0; while (k < it.sets && (it.done[k] || claimed.has(`${it.u}.${k}`))) k++;
      if (k < it.sets) { claimed.add(`${it.u}.${k}`); events.push({ _st: st, id: live.id, ev: 'done', ref: `${it.u}.${k}`, w: st.w, reps: st.reps, rating: st.rating, t: st.t, ...told(st) }); }
    }
  }
  uids();
  watchLiftEvent({ final: true, events: events.map(({ _st, ...e }) => e) });
  if (x.avgHr && (live.hrN || 0) < 20) { live.hrN = 20; live.hrSum = x.avgHr * 20; live.hrMax = Math.max(live.hrMax || 0, x.maxHr || 0); saveLive(); }
  return { merged: events.length };
}

// The watch had asked for its workout to be opened here too, but the request came late: the workout is over. The phone's
// copy goes; → true when it did.
export function dropWanted(x) {
  // (Sets ticked here meanwhile are the ones the watch has too — unless there are more of them.)
  if (!live || !live.wantId || live.wantId !== x.id || G.workingSets(live).length > (x.sets || []).filter((s) => !s.warm).length) return false;
  endOnWatch(true); live = null; saveLive(); closeLive(); H.onChange?.();
  return true;
}

export function showSummary(s, opts = {}) {
  const sum = s.summary || G.summarize(s, bodyLb(), sessions().filter((x) => x.startedAt < s.startedAt));
  const musc = Object.entries(sum.muscles).sort((a, b) => b[1] - a[1]);
  H.sheet(`<h2>${esc(titleOf(s.name))}</h2>
    <div class="desc">${new Date(s.startedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
    <div class="t-row gs-sum"><div class="t-stat"><div class="k">Time</div><div class="v">${Math.round(sum.secs / 60)} min</div></div><div class="t-stat"><div class="k">Sets</div><div class="v">${sum.sets}</div></div><div class="t-stat"><div class="k">Lifted</div><div class="v">${sum.volume >= 1000 ? (sum.volume / 1000).toFixed(1) + 'k' : sum.volume} lb</div></div></div>
    ${sum.prs?.length ? `<div class="advice go">New bests (estimated max): ${sum.prs.map((p) => `${esc(byId[p.ex]?.name)} +${p.gain}%`).join(' · ')}</div>` : ''}
    <div class="gym-l">Muscles worked (hard sets)</div><div class="chips wrap">${musc.map(([m, v]) => `<span class="chip">${m} ${Number.isInteger(v) ? v : v.toFixed(1)}</span>`).join('')}</div>
    <div class="gs-sets">${s.blocks.flatMap((b) => b.items).filter((it) => it.done.length).map((it) => { const ex = byId[it.ex] || { name: 'Exercise', load: '' }; return `<div class="gs-ex"><b>${esc(ex.name)}</b><div class="meta">${it.done.map((d) => `${ex.load === 'bw' ? '' : (ex.load === 'bwplus' && !d.w ? 'BW' : d.w) + '×'}${repsDisp(ex, d.reps)}${d.rating && ex.pattern !== 'power' && G.setLabel(ex, d) ? ` <i class="r-${G.rateKey(d.rating)}">${G.setLabel(ex, d).toLowerCase()}</i>` : ''}`).join(' · ')}</div></div>`; }).join('')}</div>
    ${opts.ask && H.feelAsk ? H.feelAsk({ key: 'f' + s.id, sport: 'strength', name: titleOf(s.name), at: s.startedAt }) : ''}
    ${H.stravaRow ? H.stravaRow({ gym: s.id }) : ''}
    <div class="btnrow" style="margin-top:14px"><button class="btn primary" data-close>Done</button>${opts.canDelete ? '<button class="btn ghost" data-del style="color:var(--bad)">Delete workout</button>' : ''}</div>`, (root) => {
    if (opts.ask) H.bindFeel?.(root, () => { const c = root.querySelector('.survey'); if (c) c.innerHTML = '<h3>Thanks — added to today’s strain</h3>'; });
    root.onclick = (e) => {
      const d = e.target.closest('[data-del]'); if (!d) return;
      if (d.dataset.armed !== '1') { d.dataset.armed = '1'; d.textContent = 'Tap again to delete'; return; }
      const x = state.sessions.find((y) => y.id === s.id); if (x) { x.deleted = true; x.endedAt = Date.now(); }
      save(); H.closeSheet(); H.onChange?.(); H.toast('Workout deleted');
    };
  });
}
export function openSessionById(id) { const s = sessions().find((x) => x.id === id); if (s) showSummary(s, { canDelete: true }); }
