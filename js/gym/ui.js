// Gym strength sessions: equipment profiles, workout builder, live session with rest timer and set ratings.
import { put } from '../store.js';
import { EXERCISES, EQUIPMENT, PATTERNS, byId, canDo } from './exercises.js';
import * as G from './engine.js';
import * as P from '../plan.js';
import { howTo } from './howto.js';

const KEY = 'forge.gym.v1', LIVE = 'forge.gym.live.v1';
const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mmss = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const restTxt = (s) => (s >= 60 ? `${Math.floor(s / 60)}${s % 60 ? ':' + String(s % 60).padStart(2, '0') : ''} min` : `${s} s`);
const DUR = [30, 45, 60, 75, 90];   // never under 30 min (Korey: strength can shrink to 30, no shorter)

let H;                 // helpers from main.js
let state = load();
const ui = { split: 'auto', minutes: null, seed: 0, plan: null, planKey: '', eqWas: null };   // eqWas: { id, equipment } before this visit's ticks, for Undo
let live = safe(() => JSON.parse(localStorage.getItem(LIVE)), null);
if (live) for (const b of live.blocks || []) for (const it of b.items) { live.seq ||= 0; if (it.u == null) it.u = 'x' + ++live.seq; it.done = (it.done || []).map((d, k) => d || { ...(it.plan[k] || { w: 0, reps: 0 }), rating: 'right', inferred: true }); }
let tick = null;

function load() {
  const s = safe(() => JSON.parse(localStorage.getItem(KEY)), null);
  return s && s.profiles?.length ? s : G.defaultState();
}
// Saved on this phone? (Makes room when the storage is full; the watch's results are confirmed only after this.)
export const persist = () => put(KEY, JSON.stringify(state));
function save({ sync = true } = {}) {
  persist();
  if (sync) pushSoon();
}
const stored = () => state.profiles.find((p) => p.id === state.activeProfile) || state.profiles[0];
const profile = stored;
// Equipment is saved the moment it is ticked. Each gym carries its own edit time (`at`), so the newest edit of each wins on every device.
function setEquipment(ids, equipment) {
  const now = Date.now(), eq = EQUIPMENT.map(([k]) => k).filter((k) => equipment.includes(k));
  state.profiles = state.profiles.map((x) => (ids.includes(x.id) ? { ...x, equipment: eq, at: now } : x));
  state.profilesAt = now; save();
}
// Picking a gym is not an edit: it must never make this device's copy of the equipment look newer than another's.
// Undo is for the ticks just made, not ones from hours ago.
const undoable = (p) => ui.eqWas?.id === p.id && Date.now() - ui.eqWas.t < 6e5;
function setActive(id) { state.activeProfile = id; state.activeAt = Date.now(); ui.eqWas = null; }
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
async function push() { try { const m = await relay('/forge/gym', state); if (m?.sessions) { state = G.mergeState(state, m); save({ sync: false }); } } catch (e) {} }
// Did the last pull reach the relay (or is there no relay)? Missed-session checks wait for it.
let pullOkFlag = false;
export const pullOk = () => pullOkFlag;
export async function pull() {
  pullOkFlag = false;
  try {
    const remote = await relay('/forge/gym');
    pullOkFlag = true;
    if (!remote?.sessions) { if (state.sessions.length || state.profilesAt) push(); return false; }
    const before = JSON.stringify(state);
    state = G.mergeState(state, remote);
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
export function historyEntries() { return sessions().map((s) => G.historyEntry(s, bodyLb())); }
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
  const c = G.chooseSplit({ fatigue: H.fatigue(), sessions: sessions(), goal: state.prefs.goal, minutes, status: H.readiness()?.status, legDaysAgo: legDaysAgo(), noLegs: safe(() => H.noLegs?.(), '') || '' });
  return { ...c, minutes, profile: p, label: G.SPLITS[c.split].label, goal: G.GOALS[state.prefs.goal].label };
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
  const sp = split && G.SPLITS[split] ? split : sug.split;
  const plan = G.buildWorkout({ profile: p, goal: state.prefs.goal, split: sp, minutes: Math.max(30, minutes || p.minutes || 45), fatigue: H.fatigue(), sessions: sessions(), prefs: state.prefs,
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
  const s = { id, name: x.name || 'Strength · Apple Watch', split: (mineToo && sent.plan.split) || 'watch', goal: state.prefs.goal, profileId: (mineToo && sent.profileId) || state.activeProfile, startedAt: Math.round(x.start || x.at - (x.secs || 0) * 1000),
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
// A session's name on Strava: the workout ("Legs A · heavy", "Pull"), without the gym it was done in.
export function stravaName(x) {
  const lab = G.SPLITS[x.split]?.label;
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
    tz: -new Date(x.startedAt).getTimezoneOffset(), description: `${lines.join('\n')}\n${tail} · from Forge` };
}
export function markStrava(id, info) {
  const x = state.sessions.find((y) => y.id === id); if (!x) return;
  x.strava = { id: info.activityId || null, at: Date.now(), ...(info.duplicate ? { duplicate: true } : {}) };
  save();
}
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

// Training calendar state lives with the gym data so it syncs through the same relay route.
export function planState() {
  if (!state.plan) { state.plan = P.defaultPlan(); safe(() => localStorage.setItem(KEY, JSON.stringify(state))); }
  return P.normalize(state.plan);
}
export function setPlan(p) { state.plan = P.prune(p); state.planAt = Date.now(); save(); }
export const profiles = () => state.profiles.map((p) => ({ id: p.id, name: p.name, minutes: p.minutes }));
// Point the builder at a calendar day: its gym (days/nights), focus and length.
export function prepare({ profile: pid, split, minutes } = {}) {
  if (pid && state.profiles.some((p) => p.id === pid) && state.activeProfile !== pid) { setActive(pid); save({ sync: false }); }
  ui.split = split && G.SPLITS[split] ? split : 'auto';
  ui.minutes = minutes || null;
}
// The race date (Race tab): strength's only deload is the 7 days before it.
export function setRaceDate(d) { ui.raceDate = d || null; }
export const splitLabel = (k) => G.SPLITS[k]?.label || k;
export const SPLIT_KEYS = Object.keys(G.SPLITS);

function currentPlan(force) {
  const p = profile();
  const minutes = Math.max(30, ui.minutes || p.minutes || 45);
  const sug = suggestion(null, ui.minutes);
  const split = ui.split === 'auto' ? sug.split : ui.split;
  const key = [p.id, p.equipment.join(','), G.dbLead(p), state.prefs.goal, split, minutes, ui.seed, state.prefs.exclude.join(','), sessions().length, ui.raceDate, new Date().toDateString()].join('|');
  if (!force && ui.plan && ui.planKey === key) return { plan: ui.plan, sug };
  ui.plan = G.buildWorkout({ profile: p, goal: state.prefs.goal, split, minutes, fatigue: H.fatigue(), sessions: sessions(), prefs: state.prefs,
    bodyLb: bodyLb(), easy: ui.split === 'auto' && sug.easy, seed: new Date().toDateString() + ui.seed, raceDate: ui.raceDate });
  ui.planKey = key;
  return { plan: ui.plan, sug };
}

export function renderBuilder(el) {
  if (!el) return;
  const p = profile();
  const minutes = Math.max(30, ui.minutes || p.minutes || 45);
  const { plan, sug } = currentPlan();
  const stats = G.exerciseStats(sessions(), bodyLb());
  const chip = (on, attrs, label) => `<button class="chip ${on ? 'on' : ''}" ${attrs}>${label}</button>`;
  const ready = H.readiness();
  el.innerHTML = `
    ${live ? `<div class="banner warn"><b>Workout in progress:</b> ${esc(live.name)} · ${G.workingSets(live).length} sets logged.<div class="btnrow"><button class="btn primary" data-g="resume">Resume</button></div></div>` : ''}
    ${ready?.ill ? '<div class="banner warn">Your readiness shows several warning signs (possible illness). A walk or easy spin may be the better call today.</div>' : ''}
    <div class="card gym-opts">
      <div class="gym-l">Gym <button class="linkbtn" data-g="edit-profile">Gym details</button></div>
      <div class="chips wrap">${state.profiles.map((x) => chip(x.id === p.id, `data-profile="${esc(x.id)}"`, esc(x.name))).join('')}${chip(false, 'data-g="new-profile"', '+ New')}</div>
      <div class="gym-l">Equipment · ${p.equipment.length} of ${EQUIPMENT.length}<span>${chip(false, 'data-g="eq-all"', 'All')} ${chip(false, 'data-g="eq-none"', 'None')}</span></div>
      <div class="chips wrap gym-eqs" id="gym-eqs">${EQUIPMENT.map(([k, lab]) => `<button class="chip ${p.equipment.includes(k) ? 'on' : ''}" data-eq="${k}" aria-pressed="${p.equipment.includes(k)}">${p.equipment.includes(k) ? '✓ ' : ''}${esc(lab)}</button>`).join('')}</div>
      <div class="gym-why" id="gym-saved">${undoable(p) ? `<b>✓ Saved to ${esc(p.name)}.</b>` : `Saved for ${esc(p.name)}.`} Changes save by themselves.</div>
      ${p.equipment.includes('dumbbells') ? `<div class="chips wrap"><button class="chip ${G.dbLead(p) ? 'on' : ''}" data-g="db-lead" aria-pressed="${G.dbLead(p)}">${G.dbLead(p) ? '✓ ' : ''}Mostly dumbbells</button></div>
      <div class="gym-why">${G.dbLead(p) ? 'For tight spaces: main lifts use dumbbells and barbell lifts rarely come up.' : 'Off: barbells, cables and dumbbells are mixed.'}</div>` : ''}
      ${undoable(p) ? `<div class="chips wrap" id="gym-save">${state.profiles.filter((x) => x.id !== p.id && !sameSet(x.equipment, p.equipment)).map((x) => `<button class="chip" data-copy-to="${esc(x.id)}">Use the same for ${esc(x.name)}</button>`).join('')}
        <button class="linkbtn" data-g="eq-undo">Undo changes</button></div>` : ''}
      <div class="gym-l">Never suggest${state.prefs.exclude.length ? ` · ${state.prefs.exclude.length}` : ''} <button class="linkbtn" data-g="never">Choose exercises</button></div>
      ${state.prefs.exclude.length ? `<div class="chips wrap gym-never">${state.prefs.exclude.map((id) => `<button class="chip x" data-unexclude="${esc(id)}" aria-label="Allow ${esc(byId[id]?.name || id)} again">${esc(byId[id]?.name || id)} ✕</button>`).join('')}</div>`
        : '<div class="gym-why">Exercises you never want in a workout. Tap “Choose exercises”, or ⊘ on any exercise below.</div>'}
      <div class="gym-l">Goal</div>
      <div class="seg small" id="gym-goal">${Object.entries(G.GOALS).map(([k, g]) => `<button data-goal="${k}" class="${k === state.prefs.goal ? 'on' : ''}">${g.label}</button>`).join('')}</div>
      <div class="gym-l">Time</div>
      <div class="chips wrap">${DUR.map((d) => chip(d === minutes, `data-min="${d}"`, `${d} min`)).join('')}</div>
      <div class="gym-l">Focus</div>
      <div class="chips wrap">${chip(ui.split === 'auto', 'data-split="auto"', `Auto · ${G.SPLITS[sug.split].label}`)}${Object.entries(G.SPLITS).map(([k, s]) => chip(ui.split === k, `data-split="${k}"`, s.label)).join('')}</div>
      ${ui.split === 'auto' ? `<div class="gym-why">${esc(sug.reason)}</div>` : ''}
    </div>
    <div class="card gym-plan">
      <div class="gp-head"><div><b>${G.SPLITS[plan.split].label}</b> · ${G.GOALS[plan.goal].label}${plan.easy ? ' · lighter' : ''}<div class="meta">${plan.blocks.reduce((a, b) => a + b.items.length, 0)} exercises · about ${plan.estMin} min</div>
        ${plan.block ? `<div class="meta">${plan.scheme ? `${G.SCHEMES[plan.scheme].label} day · ` : ''}gym week ${plan.block.week} of 4 in this block — ★ main lifts stay till the block ends, the rest change every session${plan.deload ? ' · <b>race week: lighter</b>' : ''}</div>` : ''}</div>
        <button class="chip" data-g="reshuffle">↻ New mix</button></div>
      ${plan.blocks.length ? plan.blocks.map((b, bi) => blockHTML(b, bi, stats)).join('') : '<div class="empty">Nothing fits this equipment and focus. Add equipment or pick another focus.</div>'}
      <div class="btnrow"><button class="btn ghost" data-g="add">+ Add exercise</button></div>
      <button class="btn primary wide gym-start" data-g="start" ${plan.blocks.length ? '' : 'disabled'}>Start workout</button>
      ${H.watchLink?.() && plan.blocks.length ? '<button class="btn wide" data-g="watch" style="margin-top:8px">⌚ Start on Apple Watch + phone</button>' : ''}
    </div>
    <details class="card gym-science"><summary>Why these sets, reps and rest?</summary>${G.WHY.map(([h, t]) => `<p><b>${h}.</b> ${t}</p>`).join('')}</details>`;

  el.onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.profile) {
      if (t.dataset.profile !== state.activeProfile) setActive(t.dataset.profile);
      ui.minutes = null; save(); renderBuilder(el); return;
    }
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
      state.prefs.exclude = state.prefs.exclude.filter((x) => x !== id); state.prefsAt = Date.now(); save(); renderBuilder(el);
      H.toast(`${byId[id]?.name || id} can be suggested again`); return;
    }
    if (t.dataset.goal) { state.prefs.goal = t.dataset.goal; state.prefsAt = Date.now(); save(); renderBuilder(el); return; }
    if (t.dataset.min) { ui.minutes = +t.dataset.min; renderBuilder(el); return; }
    if (t.dataset.split) { ui.split = t.dataset.split; renderBuilder(el); return; }
    const g = t.dataset.g;
    if (g === 'reshuffle') { ui.seed++; renderBuilder(el); }
    else if (g === 'eq-all' || g === 'eq-none') {
      const p = stored(); ui.eqWas = { id: p.id, equipment: undoable(p) ? ui.eqWas.equipment : p.equipment, t: Date.now() };
      setEquipment([p.id], g === 'eq-all' ? EQUIPMENT.map(([x]) => x) : []); renderBuilder(el);
    }
    else if (g === 'db-lead') {   // saved to this gym at once, like the equipment
      const now = Date.now(), on = !G.dbLead(stored());
      state.profiles = state.profiles.map((x) => (x.id === stored().id ? { ...x, dbFirst: on, at: now } : x)); state.profilesAt = now;
      save(); renderBuilder(el);
    }
    else if (g === 'eq-undo') { const w = ui.eqWas; ui.eqWas = null; if (w) setEquipment([w.id], w.equipment); renderBuilder(el); }
    else if (g === 'never') neverSheet(() => renderBuilder(el));
    else if (g === 'never-one') {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Never again?'; t.classList.add('x'); return; }
      const bi = +t.dataset.b, ii = +t.dataset.i, it = plan.blocks[bi].items[ii];
      excludeAndReplace(plan, bi, ii);
      renderBuilder(el); H.toast(`${byId[it.ex].name} won’t be suggested again (undo under Never suggest)`);
    }
    else if (g === 'edit-profile') editProfile(stored(), el);
    else if (g === 'new-profile') { const np = { ...structuredClone(profile()), id: 'p' + Date.now(), name: 'New gym' }; editProfile(np, el, true); }
    else if (g === 'start') start(plan);
    else if (g === 'watch') { if (H.mirrorLift) start(plan); else H.startLiftOnWatch?.(toWatchLift(plan, { profile: p })); }
    else if (g === 'resume') openLive();
    else if (g === 'add') addSheet((id) => { const it = G.makeItem(id, null, G.exerciseStats(sessions(), bodyLb()), p, bodyLb(), plan.goal, !!(plan.easy || plan.deload)); plan.blocks.push({ kind: 'single', items: [it], rest: it.rest }); plan.estMin = Math.round(G.estimate(plan) / 60); renderBuilder(el); });
    else if (g === 'howto') howToSheet(t.dataset.ex);
    else if (g === 'swap') swapSheet(plan, +t.dataset.b, +t.dataset.i, () => renderBuilder(el));
    else if (g === 'remove') {
      const b = plan.blocks[+t.dataset.b]; b.items.splice(+t.dataset.i, 1);
      if (!b.items.length) plan.blocks.splice(+t.dataset.b, 1); else if (b.items.length === 1) b.kind = 'single';
      plan.estMin = Math.round(G.estimate(plan) / 60); renderBuilder(el);
    }
  };
}

function blockHTML(b, bi, stats) {
  const head = b.kind === 'pair' ? `<div class="gp-block-h">Superset — alternate the two, rest ${restTxt(b.rest)} after each round</div>`
    : b.kind === 'circuit' ? `<div class="gp-block-h">Finisher circuit · ${b.items[0].sets} rounds · ${restTxt(b.rest)} rest between rounds</div>` : '';
  return `<div class="gp-block ${b.kind}">${head}${b.items.map((it, ii) => {
    const ex = byId[it.ex], p0 = it.plan[0], st = stats[it.ex];
    const tag = it.fresh ? '<span class="gtag new">first time · first set calibrates</span>'
      : it.push ? `<span class="gtag new">↑ pushing — ${esc(it.push)}</span>`
      : st?.lastSets?.length ? `<span class="gtag">last: ${esc(st.lastSets.filter((x) => !x.warmup).slice(0, 1).map((x) => `${ex.load === 'bw' ? '' : x.w + ' lb × '}${x.reps}`).join(''))}</span>` : '';
    return `<div class="gp-item">
      <div class="gp-name">${b.kind !== 'single' ? `<span class="gp-lab">${String.fromCharCode(65 + bi)}${ii + 1}</span>` : ''}${it.anchor ? '<span title="Main lift for this block">★ </span>' : ''}${esc(ex.name)}</div>
      <div class="gp-meta">${it.sets} × ${ex.timed ? `${it.lo}–${it.hi} s` : `${it.lo}–${it.hi}`} · ${wDisp(ex, p0.w)} × ${repsDisp(ex, p0.reps)}${b.kind === 'single' ? ` · rest ${restTxt(it.rest)}` : ''}${it.warmup ? ' · warm-up sets included' : ''}</div>
      ${tag}
      <button class="howto-b" data-g="howto" data-ex="${it.ex}" aria-label="How to do ${esc(ex.name)}">▶ How to do it · 3D</button>
      <div class="gp-acts"><button class="chip" data-g="swap" data-b="${bi}" data-i="${ii}" aria-label="Swap ${esc(ex.name)}">⇄ Swap</button><button class="chip" data-g="remove" data-b="${bi}" data-i="${ii}" aria-label="Remove ${esc(ex.name)} today">✕</button><button class="chip" data-g="never-one" data-b="${bi}" data-i="${ii}" aria-label="Never suggest ${esc(ex.name)}">⊘</button></div>
    </div>`;
  }).join('')}</div>`;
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
      if (b.dataset.d === 'play') { if (demo.playing) demo.pause(); else { demo.play(); demo.start(); } b.textContent = demo.playing ? '❚❚' : '▶'; b.setAttribute('aria-label', demo.playing ? 'Pause' : 'Play'); }
      if (b.dataset.d === 'slow') { const on = b.getAttribute('aria-pressed') !== 'true'; demo.setSpeed(on ? 0.5 : 1); b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); }
    };
  });
}

function swapSheet(plan, bi, ii, done) {
  const it = plan.blocks[bi].items[ii];
  const used = plan.blocks.flatMap((b) => b.items.map((x) => x.ex));
  const alts = G.alternatives(it.ex, profile(), state.prefs, used).slice(0, 20);
  H.sheet(`<h2>Swap ${esc(byId[it.ex].name)}</h2>
    <div class="desc">Same job, with your ${esc(profile().name)} equipment.</div>
    <div class="list">${alts.map((a) => `<button class="card wcard" data-alt="${a.id}"><div class="name">${esc(a.name)}</div><div class="meta">${PATTERNS[a.pattern]} · ${Object.entries(a.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(', ')}${a.stretch ? ' · long-length' : ''}</div></button>`).join('') || '<div class="empty">No other option with this equipment.</div>'}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-never>Don’t suggest ${esc(byId[it.ex].name)} again</button><button class="btn" data-close>Cancel</button></div>`, (root) => {
    root.onclick = (e) => {
      const a = e.target.closest('[data-alt]');
      if (a) { plan.blocks[bi].items[ii] = G.makeItem(a.dataset.alt, it, G.exerciseStats(sessions(), bodyLb()), profile(), bodyLb(), plan.goal, !!(plan.easy || plan.deload)); H.closeSheet(); done(); return; }
      if (e.target.closest('[data-never]')) {
        excludeAndReplace(plan, bi, ii);
        H.closeSheet(); H.toast(`${byId[it.ex].name} won’t be suggested again (undo under Never suggest)`); done();
      }
    };
  });
}

// Never suggest an exercise again, and put the best alternative in its place in this plan.
function excludeAndReplace(plan, bi, ii) {
  const it = plan.blocks[bi].items[ii];
  state.prefs.exclude = [...new Set([...state.prefs.exclude, it.ex])]; state.prefsAt = Date.now(); save();
  const used = plan.blocks.flatMap((b) => b.items.map((x) => x.ex));
  const alt = G.alternatives(it.ex, profile(), state.prefs, used).find((x) => !x.travel);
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
  for (const ex of EXERCISES) (groups[ex.pattern] ||= []).push(ex);
  const eq = profile().equipment;
  const body = (q) => Object.entries(groups).map(([pat, list]) => {
    const l = list.filter((ex) => !q || ex.name.toLowerCase().includes(q));
    return l.length ? `<h3 class="gs-h">${PATTERNS[pat]}</h3><div class="chips wrap">${l.map((ex) => {
      const off = state.prefs.exclude.includes(ex.id);
      return `<button class="chip ${off ? 'x' : ''} ${canDo(ex, eq) ? '' : 'dim'}" data-tog="${ex.id}" aria-pressed="${off}">${off ? '⊘ ' : ''}${esc(ex.name)}</button>`;
    }).join('')}</div>` : '';
  }).join('') || '<div class="empty">No exercise matches.</div>';
  H.sheet(`<h2>Never suggest</h2>
    <div class="desc">Tap an exercise to keep it out of every workout, in every gym. Tap it again to allow it back. Faded ones need equipment this gym doesn’t have.</div>
    <input class="never-q" id="never-q" type="search" placeholder="Search exercises" autocomplete="off">
    <div id="never-list">${body('')}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn primary" data-close>Done</button></div>`, (root) => {
    const list = root.querySelector('#never-list'), q = root.querySelector('#never-q');
    q.oninput = () => { list.innerHTML = body(q.value.trim().toLowerCase()); };
    root.onclick = (e) => {
      const b = e.target.closest('[data-tog]');
      if (b) {
        const id = b.dataset.tog, off = state.prefs.exclude.includes(id);
        state.prefs.exclude = off ? state.prefs.exclude.filter((x) => x !== id) : [...state.prefs.exclude, id];
        state.prefsAt = Date.now(); save();
        list.innerHTML = body(q.value.trim().toLowerCase()); done(); return;
      }
      if (e.target.closest('[data-close]')) done();
    };
  });
}

function addSheet(pick, usedIds = []) {
  const eq = profile().equipment;
  const avail = EXERCISES.filter((ex) => canDo(ex, eq) && !usedIds.includes(ex.id) && !state.prefs.exclude.includes(ex.id));
  // Search by name, muscle or movement ("calves", "row", "curl").
  const hit = (ex, q) => !q || `${ex.name} ${PATTERNS[ex.pattern]} ${Object.entries(ex.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(' ')}`.toLowerCase().includes(q);
  const body = (q) => Object.keys(PATTERNS).map((pat) => {
    const l = avail.filter((ex) => ex.pattern === pat && hit(ex, q));
    return l.length ? `<h3 class="gs-h">${PATTERNS[pat]}</h3><div class="chips wrap">${l.map((ex) => `<button class="chip" data-add="${ex.id}">${esc(ex.name)}</button>`).join('')}</div>` : '';
  }).join('') || '<div class="empty">No exercise matches with this equipment.</div>';
  H.sheet(`<h2>Add an exercise</h2><div class="desc">All ${avail.length} your ${esc(profile().name)} equipment allows.</div>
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
  H.sheet(`<h2>${isNew ? 'New gym' : 'Edit gym'}</h2>
    <form class="form gym-prof" onsubmit="return false">
      <label class="stack">Name<input name="name" value="${esc(p.name)}" maxlength="40"></label>
      ${isNew ? `<div class="gym-l">Equipment</div>
      <div class="gym-eq">${EQUIPMENT.map(([k, lab]) => `<label class="row inline"><input type="checkbox" name="eq" value="${k}" ${has(k) ? 'checked' : ''}> ${lab}</label>`).join('')}</div>` : '<div class="gym-why">Pick equipment on the Strength screen.</div>'}
      <label>Usual session length <span class="unit">minutes</span><input name="minutes" type="number" inputmode="numeric" min="30" max="120" value="${p.minutes}"></label>
      <label>Lightest dumbbell <span class="unit">lb</span><input name="dbMin" type="number" inputmode="numeric" min="1" max="50" value="${p.dbMin}"></label>
      <label>Heaviest dumbbell <span class="unit">lb</span><input name="dbMax" type="number" inputmode="numeric" min="10" max="200" value="${p.dbMax}"></label>
      <label>Dumbbell jumps <span class="unit">lb between sizes</span><input name="dbStep" type="number" inputmode="decimal" min="1" max="10" step="0.5" value="${p.dbStep}"></label>
      <label>Cable stack jumps <span class="unit">lb per pin</span><input name="cableStep" type="number" inputmode="decimal" min="1" max="25" step="0.5" value="${p.cableStep}"></label>
      <label>Smallest barbell jump <span class="unit">lb (2.5 plates = 5)</span><input name="barStep" type="number" inputmode="decimal" min="1" max="20" step="0.5" value="${p.barStep}"></label>
    </form>
    <div class="btnrow" style="margin-top:14px"><button class="btn primary" data-save>Save</button><button class="btn" data-close>Cancel</button>${!isNew && state.profiles.length > 1 ? '<button class="btn ghost" data-del style="color:var(--bad)">Delete gym</button>' : ''}</div>`, (root) => {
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
      setActive(np.id); state.profilesAt = Date.now(); ui.minutes = null; save();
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
  H.toast('Strength started on your watch — it’s live here too: edit sets or tap ▶ How to');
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
  const p = profile(), exercises = [], idx = {}, sets = [];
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
  return { id: live.id, name: live.name, mins: live.minutes || 45, exercises, sets, mirror: true, restEnd: live.restEnd || null,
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
    const el = document.getElementById('lift-hr'); if (el) el.textContent = `♥ ${m.hr}`;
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
  if (hr && (!live.hrAt || Date.now() - live.hrAt > 10e3)) hr.textContent = '⌚ ♥ --';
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
    <div class="ride-top">
      <button class="icon" data-l="close" aria-label="Minimise">⌄</button>
      <div class="ride-title"><div>${esc(live.name)}</div><div class="sub"><span id="lift-elapsed">${mmss((Date.now() - live.startedAt) / 1000)}</span> · ${done}/${total} sets${live.watch ? ` · <span id="lift-hr" class="lift-hr">${live.hr && Date.now() - live.hrAt < 10e3 ? `♥ ${live.hr}` : '⌚ ♥ --'}</span>` : ''}</div></div>
      <button class="btn ghost small" data-l="finish">Finish</button>
    </div>
    <div class="lift-body">${live.blocks.map((b, bi) => liveBlock(b, bi)).join('')}
      <div class="btnrow lift-foot"><button class="btn ghost" data-l="add">+ Add exercise</button><button class="btn primary" data-l="finish">Finish workout</button></div>
    </div>
    <div class="lift-rest" id="lift-rest" hidden>
      <div class="rt-top"><span>Rest</span><span class="rt-time">0:00</span></div>
      <div class="rt-bar"><i></i></div>
      <div class="rt-next" id="rt-next"></div>
      <div class="btnrow"><button class="btn ghost" data-l="rest-15">−15 s</button><button class="btn ghost" data-l="rest+30">+30 s</button><button class="btn" data-l="rest-skip">Skip rest</button></div>
    </div>`;
  const nx = document.getElementById('rt-next');
  if (nx && live.restEnd) nx.innerHTML = nextLabel();
  tickLive();
  el.onclick = onLiveClick;
  el.onchange = onLiveChange;
  const cur = el.querySelector('.lb.focus');
  if (cur && live._scroll) { cur.scrollIntoView({ block: 'start', behavior: 'smooth' }); live._scroll = false; }
}

function nextLabel() {
  for (let bi = live.focus; bi < live.blocks.length; bi++) {
    const n = nextIn(live.blocks[bi]); if (!n) continue;
    const ex = byId[n.it.ex], p = n.warm ? n.it.warm[n.k] : n.it.plan[n.k] || n.it.plan[n.it.plan.length - 1];
    return `Next: <b>${esc(ex.name)}</b> · ${n.warm ? `warm-up${n.it.warm.length > 1 ? ` ${n.k + 1} of ${n.it.warm.length}` : ''} (light)` : `set ${n.k + 1}`} · ${ex.load === 'bw' ? '' : wDisp(ex, p.w) + ' × '}${repsDisp(ex, p.reps)}`;
  }
  return 'Last set done — tap Finish when you’re ready.';
}

function liveBlock(b, bi) {
  const n = nextIn(b);
  const focus = bi === live.focus;
  const setsDone = b.items.reduce((a, i) => a + i.done.length, 0), setsAll = b.items.reduce((a, i) => a + i.sets, 0);
  const title = b.items.map((i) => byId[i.ex]?.name || 'Exercise').join(' + ');
  if (!focus) {
    return `<button class="card lb ${n ? '' : 'complete'}" data-l="focus" data-b="${bi}"><div class="lb-h"><span>${b.kind === 'pair' ? 'Superset · ' : b.kind === 'circuit' ? 'Circuit · ' : ''}${esc(title)}</span><span class="meta">${n ? `${setsDone}/${setsAll}` : '✓'}</span></div></button>`;
  }
  return `<div class="card lb focus">
    ${b.kind !== 'single' ? `<div class="gp-block-h">${b.kind === 'pair' ? `Superset — do one set of each, then rest ${restTxt(b.rest)}` : `Circuit — move straight through, rest ${restTxt(b.rest)} after each round`}</div>` : ''}
    ${b.items.map((it, ii) => liveItem(b, bi, it, ii, n)).join('')}
  </div>`;
}

function liveItem(b, bi, it, ii, n) {
  const ex = byId[it.ex];
  const isCur = (k, warm) => n && n.it === it && n.k === k && !!n.warm === !!warm;
  const row = (k, p, warm) => {
    const d = warm ? (k < (it.warmDone || 0) ? p : null) : it.done[k];
    const lab = warm ? `W${k + 1}` : String(k + 1);
    if (d) {
      return `<div class="sr done ${warm ? 'warm' : ''}"><span class="sn">${lab}</span><span class="sv">${ex.load === 'bw' ? '' : `${wDisp(ex, d.w)} × `}${repsDisp(ex, d.reps)}</span>
        ${warm ? '<span class="rate">warm-up</span>' : `<button class="rate r-${G.rateKey(d.rating)}" data-l="rerate" data-b="${bi}" data-i="${ii}" data-k="${k}">${ex.pattern === 'power' && d.left == null ? '✓' : G.setLabel(ex, d) || (ex.timed ? 'time left?' : 'reps left?')}</button>`}</div>`;
    }
    if (isCur(k, warm)) {
      const step = G.stepOf(ex, profile());
      const showW = ex.load !== 'bw';
      return `<div class="sr cur ${warm ? 'warm' : ''}"><span class="sn">${lab}</span>
        ${showW ? `<div class="stp"><button data-l="w-" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" aria-label="Lighter">−</button><input inputmode="decimal" data-f="w" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" value="${p.w}" aria-label="Weight in pounds"><span class="u">${ex.load === 'bwplus' ? '+lb' : 'lb'}</span><button data-l="w+" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" aria-label="Heavier ${step} lb">+</button></div>` : '<span class="bwtag">bodyweight</span>'}
        <div class="stp"><button data-l="r-" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" aria-label="Fewer">−</button><input inputmode="numeric" data-f="reps" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" value="${p.reps}" aria-label="${ex.timed ? 'Seconds' : 'Reps'}"><span class="u">${ex.timed ? 's' : 'reps'}</span><button data-l="r+" data-b="${bi}" data-i="${ii}" data-k="${k}" data-w="${warm ? 1 : 0}" aria-label="More">+</button></div>
        <button class="btn primary sdone" data-l="${warm ? 'warmdone' : 'done'}" data-b="${bi}" data-i="${ii}" data-k="${k}">✓</button></div>`;
    }
    return `<div class="sr todo ${warm ? 'warm' : ''}"><span class="sn">${lab}</span><span class="sv">${ex.load === 'bw' ? '' : `${wDisp(ex, p.w)} × `}${repsDisp(ex, p.reps)}</span></div>`;
  };
  const note = live.notes[`${bi}.${ii}`];
  return `<div class="li">
    <div class="li-h"><div><div class="li-name">${b.kind !== 'single' ? `<span class="gp-lab">${String.fromCharCode(65 + bi)}${ii + 1}</span>` : ''}${esc(ex.name)}</div>
      <div class="meta">${it.sets} × ${ex.timed ? `${it.lo}–${it.hi} s` : `${it.lo}–${it.hi} reps`} · aim for ${it.rir === 0 ? 'failure' : `${it.rir} rep${it.rir === 1 ? '' : 's'} left`}${b.kind === 'single' ? ` · rest ${restTxt(it.rest)}` : ''}</div></div>
      <div class="li-hb"><button class="chip howto-b" data-l="howto" data-b="${bi}" data-i="${ii}" aria-label="How to do ${esc(ex.name)}">▶ How to</button>${it.done.length < it.sets ? `<button class="chip" data-l="swap" data-b="${bi}" data-i="${ii}" aria-label="Swap ${esc(ex.name)}">⇄ Swap</button>` : ''}</div></div>
    ${ex.cue ? `<div class="li-cue">${esc(ex.cue)}</div>` : ''}
    ${it.fresh && !it.done.length ? '<div class="li-note">First time with this one — pick a weight you could do for a few more reps than shown, then say how many you had left. Forge finds your weight from there.</div>' : ''}
    ${note ? `<div class="li-note">${esc(note)}</div>` : ''}
    <div class="sets">${(it.warm || []).map((p, k) => row(k, p, true)).join('')}${it.plan.slice(0, it.sets).map((p, k) => row(k, p, false)).join('')}</div>
    <div class="li-acts"><button class="linkbtn" data-l="addset" data-b="${bi}" data-i="${ii}">+ Set</button>${it.sets > it.done.length ? `<button class="linkbtn" data-l="dropset" data-b="${bi}" data-i="${ii}">− Set</button>` : ''}</div>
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
  if (a === 'add') { addSheet((id) => { live.blocks.push({ kind: 'single', rest: 90, items: [G.makeItem(id, null, G.exerciseStats(sessions(), bodyLb()), profile(), bodyLb(), live.goal, !!live.light)] }); live.focus = live.blocks.length - 1; uids(); saveLive(); renderLive(); }, live.blocks.flatMap((b) => b.items.map((i) => i.ex))); return; }
  const { b, it, ex, k, warm } = target(t);
  if (a === 'howto') { howToSheet(it.ex); return; }
  if (a === 'w-' || a === 'w+' || a === 'r-' || a === 'r+') {
    const p = warm ? it.warm[k] : it.plan[k];
    if (a[0] === 'w') p.w = Math.max(0, G.bump(ex, p.w, profile(), a === 'w+' ? 1 : -1));
    else p.reps = Math.max(1, p.reps + (a === 'r+' ? (ex.timed ? 5 : 1) : (ex.timed ? -5 : -1)));
    saveLive(); renderLive(); return;
  }
  if (a === 'warmdone') { it.warmDone = (it.warmDone || 0) + 1; startRest(b, it, true); saveLive(); renderLive(); return; }
  // Jumps stop while they're fast, never near the end: nothing to ask.
  if (a === 'done') { if (ex.pattern === 'power') logSet(b, it, ex, k, {}); else leftSheet(ex, it.plan[k].reps, (ans) => logSet(b, it, ex, k, ans)); return; }
  if (a === 'rerate') {
    const d = it.done[k]; if (ex.pattern === 'power') return;
    leftSheet(ex, d.goal || d.reps, (ans) => { const reps = d.goal || d.reps; delete d.goal; delete d.na; Object.assign(d, { reps, ans: true }, ans, { rating: G.rateOf(ans.left, it.rir) }); reAdjust(it, ex, +t.dataset.b, +t.dataset.i); saveLive(); renderLive(); }, d);
    return;
  }
  if (a === 'addset') { it.sets += 1; it.plan[it.sets - 1] = { ...(it.plan[it.sets - 2] || it.plan[0]) }; saveLive(); renderLive(); return; }
  if (a === 'dropset') { if (it.sets > it.done.length) { it.sets -= 1; it.plan.length = it.sets; } saveLive(); renderLive(); return; }
  if (a === 'swap') {
    const used = live.blocks.flatMap((x) => x.items.map((i) => i.ex));
    const alts = G.alternatives(it.ex, profile(), state.prefs, used).slice(0, 20);
    H.sheet(`<h2>Swap ${esc(ex.name)}</h2><div class="desc">Machine taken, something hurts, or just not feeling it? These do the same job${it.done.length ? ` — your ${it.done.length} finished set${it.done.length > 1 ? 's stay' : ' stays'} logged` : ''}:</div>
      <div class="list">${alts.map((x) => `<button class="card wcard" data-alt="${x.id}"><div class="name">${esc(x.name)}</div><div class="meta">${PATTERNS[x.pattern]} · ${Object.entries(x.muscles).filter(([, v]) => v >= 0.5).map(([m]) => m).join(', ')}</div></button>`).join('') || '<div class="empty">No other option with this equipment.</div>'}</div>
      <label class="row inline" style="margin-top:12px"><input type="checkbox" id="swap-never"> Don’t suggest ${esc(ex.name)} again</label>
      <div class="btnrow" style="margin-top:12px"><button class="btn ghost" data-skip>Skip it today</button><button class="btn" data-close>Cancel</button></div>`, (root) => {
      root.onclick = (ev) => {
        const x = ev.target.closest('[data-alt]'), skip = ev.target.closest('[data-skip]');
        if (!x && !skip) return;
        if (root.querySelector('#swap-never')?.checked) { state.prefs.exclude = [...new Set([...state.prefs.exclude, it.ex])]; state.prefsAt = Date.now(); save(); }
        const idx = b.items.indexOf(it);
        const left = it.sets - it.done.length;
        const repl = x ? G.makeItem(x.dataset.alt, { ...it, sets: left, warmup: false }, G.exerciseStats(sessions(), bodyLb()), profile(), bodyLb(), live.goal, !!live.light) : null;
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
  H.sheet(`<h2>${ex.timed ? 'How much longer could you hold it?' : 'How many more could you do?'}</h2><div class="desc">With good form. This picks your next set.</div>
    <div class="rate-grid">${opts.map(([n, sub], i) => `<button class="rate-b left-${i} ${was === i ? 'on' : ''}" data-left="${i}"><b>${n}</b><span>${sub}</span></button>`).join('')}</div>
    ${got.length ? `<div class="left-l">Couldn’t do all ${goal}${ex.timed ? ' s' : ''}? Tap what you got:</div><div class="chips wrap left-got">${got.slice(0, first).map(chip).join('')}${got.length > first ? '<button class="chip" data-more>fewer…</button>' : ''}</div>` : ''}`, (root) => {
    root.onclick = (e) => {
      const l = e.target.closest('[data-left]'), g = e.target.closest('[data-got]'), m = e.target.closest('[data-more]');
      if (m) { m.outerHTML = got.slice(first).map(chip).join(''); return; }
      if (l) { H.closeSheet(); cb({ left: +l.dataset.left }); } else if (g) { H.closeSheet(); cb({ left: 0, reps: +g.dataset.got, goal }); }
    };
  });
}

function logSet(b, it, ex, k, ans) {
  const p = it.plan[k];
  const set = { w: ex.load === 'bw' ? 0 : p.w, reps: p.reps, rating: ans.left == null ? 'right' : G.rateOf(ans.left, it.rir), t: Date.now(), ...ans };
  it.done[k] = set;
  reAdjust(it, ex, live.blocks.indexOf(b), b.items.indexOf(it));
  startRest(b, it, false);
  saveLive(); renderLive();
}
// Remaining sets follow the last rated set (and anything you changed by hand).
function reAdjust(it, ex, bi, ii) {
  const last = it.done[it.done.length - 1]; if (!last) return;
  const nx = G.adjustAfter(ex, it, last, profile(), bodyLb());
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
  if (!opts.fromWatch) endOnWatch();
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
    if (!G.workingSets(live).length) { live = null; saveLive(); closeLive(); H.onChange?.(); return { skipped: true }; }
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
    if (!its.length) { const it = { ...G.makeItem(id, null, G.exerciseStats(sessions(), bodyLb()), profile(), bodyLb(), live.goal, !!live.light), sets: n, warmup: false }; it.plan = Array.from({ length: n }, () => ({ ...(it.plan[0] || { w: 0, reps: 8 }) })); live.blocks.push({ kind: 'single', rest: it.rest, items: [it] }); }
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
  H.sheet(`<h2>${esc(s.name)}</h2>
    <div class="desc">${new Date(s.startedAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
    <div class="t-row gs-sum"><div class="t-stat"><div class="k">Time</div><div class="v">${Math.round(sum.secs / 60)} min</div></div><div class="t-stat"><div class="k">Sets</div><div class="v">${sum.sets}</div></div><div class="t-stat"><div class="k">Lifted</div><div class="v">${sum.volume >= 1000 ? (sum.volume / 1000).toFixed(1) + 'k' : sum.volume} lb</div></div></div>
    ${sum.prs?.length ? `<div class="advice go">New bests (estimated max): ${sum.prs.map((p) => `${esc(byId[p.ex]?.name)} +${p.gain}%`).join(' · ')}</div>` : ''}
    <div class="gym-l">Muscles worked (hard sets)</div><div class="chips wrap">${musc.map(([m, v]) => `<span class="chip">${m} ${Number.isInteger(v) ? v : v.toFixed(1)}</span>`).join('')}</div>
    <div class="gs-sets">${s.blocks.flatMap((b) => b.items).filter((it) => it.done.length).map((it) => { const ex = byId[it.ex] || { name: 'Exercise', load: '' }; return `<div class="gs-ex"><b>${esc(ex.name)}</b><div class="meta">${it.done.map((d) => `${ex.load === 'bw' ? '' : (ex.load === 'bwplus' && !d.w ? 'BW' : d.w) + '×'}${repsDisp(ex, d.reps)}${d.rating && ex.pattern !== 'power' && G.setLabel(ex, d) ? ` <i class="r-${G.rateKey(d.rating)}">${G.setLabel(ex, d).toLowerCase()}</i>` : ''}`).join(' · ')}</div></div>`; }).join('')}</div>
    ${opts.ask && H.feelAsk ? H.feelAsk({ key: 'f' + s.id, sport: 'strength', name: s.name, at: s.startedAt }) : ''}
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
export function focusAuto() { ui.split = 'auto'; }
