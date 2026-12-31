// Calendar tab: last week plus the coming weeks, offshore days shaded, every planned and finished workout.
// Tap a workout to start, move, change or remove it; "+" adds one to a day.
import * as P from './plan.js';
import { stone } from './stones.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDay = (s, o) => P.parse(s).toLocaleDateString([], o);
// "Gym · Offshore days" → "Gym, Offshore days"; a gym session's name without the place it was done in.
const plain = (t) => esc(String(t || '').replace(/ · /g, ', '));
const actName = (a) => esc(a.kind === 'gym' ? String(a.name).split(/ · |, /)[0] : a.name);
const ui = { weeks: 5 };
let C;   // context from main.js

// ctx: { plan(), setPlan(p), fallback(), acts(from,to) → {date:[act]}, describe(item) → {kind,name,meta},
//        options(kind, loc) → [{ref|focus, name, meta}], onStart(item), onOpenAct(act), sheet, closeSheet, toast, onChange }
export function renderCalendar(root, ctx) {
  C = ctx;
  const plan = C.plan();
  const today = P.iso();
  const from = P.mondayOf(P.addDays(today, -7));
  const to = P.addDays(from, ui.weeks * 7 - 1);
  const items = P.itemsIn(plan, from, to, C.fallback());
  const acts = C.acts(from, today);
  const byDate = {}, ghosts = {};
  for (const it of items) { (byDate[it.date] ||= []).push(it); if (it.madeUp && it.madeUp !== it.date) (ghosts[it.madeUp] ||= []).push(it); }
  let load = {}; try { load = C.loads?.(from, to) || {}; } catch (e) { console.warn(e); }
  const top = Math.max(90, ...Object.values(load)), bar = (d) => stone(8 + 54 * ((load[d] || 0) / top), d === today ? 'ice' : '');
  const own = !!C.cardio?.() && !plan.hitches.length, shown = own && ui.weeks === 5 ? 3 : ui.weeks, weeks = [];      // (a week of one's own: last, this and next week; more on a tap)
  for (let w = 0; w < shown; w++) {
    const mon = P.addDays(from, w * 7);
    const days = [];
    for (let d = 0; d < 7; d++) days.push(dayHTML(P.addDays(mon, d), today, byDate, acts, plan, ghosts, bar));
    const sun = P.addDays(mon, 6);
    const off = [mon, P.addDays(mon, 3), sun].some((d) => P.locationOn(plan, d, C.fallback()) === 'hitch');
    const when = w === 0 ? 'Last week' : w === 1 ? 'This week' : w === 2 ? 'Next week' : '';
    const html = `<div class="cal-week"><div class="cal-wh"><b>${when && w ? when : ''}</b><span>${fmtDay(mon, { month: 'short', day: 'numeric' })} – ${fmtDay(sun, { month: P.parse(sun).getMonth() === P.parse(mon).getMonth() ? undefined : 'short', day: 'numeric' })}${weekNote(plan, mon, sun, off)}</span></div>${days.join('')}</div>`;
    weeks.push(w ? html : `<details class="cal-last" ${ui.last ? 'open' : ''}><summary>Last week<svg class="chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5 7 9.5 11.5 5"/></svg></summary>${html}</details>`);
  }
  const loc = P.locationOn(plan, today, C.fallback());
  const opts = P.strengthOptions(plan, loc);
  root.innerHTML = `
    ${own ? `<div class="ez-g cal-own"><button class="lrow" data-c="week"><div><b>Change your week</b><span>Days, cardio, focus and how long</span></div><svg class="chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5 7 9.5 11.5 5"/></svg></button></div><p class="ez-say">Tap a workout to open, move or change it.</p>` : `<div class="cal-top">
      <div><b>${loc === 'hitch' ? 'Offshore' : 'Home'}</b> today, strength: ${opts.length ? opts.map((k) => P.KIND_LABEL[k]).join(' + ') : 'off'}
        <div class="meta">${plan.hitches.length ? nextHitchText(plan, today) : C.cardio?.() ? `Cardio: ${C.cardio().map((k) => P.KIND_LABEL[k].toLowerCase()).join(', ')}` : 'No offshore dates yet — add your hitch so the plan switches to the gym and BikeErg on those days.'}</div></div>
      <button class="linkbtn" data-c="setup">Offshore dates and equipment</button>
    </div>`}
    ${compCard(plan, today, own)}
    ${weeks.join('')}
    <div class="btnrow cal-foot"><button class="btn ghost" data-c="more">Show ${ui.weeks < 13 ? (own ? 'more weeks' : '4 more weeks') : 'fewer weeks'}</button><button class="btn ghost" data-c="reset">Undo my changes from today on</button></div>
    <p class="fine">${C.cardio?.() ? 'A hard day turns easy when you haven’t recovered. What you miss or skip goes to a free day.' : `Strength days follow your switches: ${['home', 'hitch'].map((l) => `${l === 'home' ? 'home' : 'offshore'} → ${P.strengthOptions(plan, l).map((k) => P.KIND_LABEL[k]).join(' + ') || 'none'}`).join(', ')}. Today’s ride adjusts to your readiness; Stryd still plans your runs.`}</p>`;
  root.querySelector('.cal-last')?.addEventListener('toggle', (e) => { ui.last = e.target.open; });
  root.onclick = (e) => {
    const t = e.target.closest('[data-c]'); if (!t) return;
    const c = t.dataset.c;
    if (c === 'setup') setupSheet();
    else if (c === 'week') C.onWeek();
    else if (c === 'more') { ui.weeks = ui.weeks < 13 ? ui.weeks + 4 : 5; renderCalendar(root, C); }
    else if (c === 'reset') {
      if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again — puts the plan back as generated'; return; }
      save(P.resetFrom(C.plan(), today, { acts: C.acts(P.addDays(today, -14), today), fallback: C.fallback() })); C.toast('Plan reset from today on');
    } else if (c === 'item') itemSheet(items.find((x) => x.id === t.dataset.id));
    else if (c === 'add') addSheet(t.dataset.date);
    else if (c === 'skip') skipDay(t.dataset.date);
    else if (c === 'unskip') undoSkip(t.dataset.date);
    else if (c === 'act') { const a = (acts[t.dataset.date] || [])[+t.dataset.i]; if (a) C.onOpenAct(a); }
  };
}

function save(p) { C.setPlan(p); C.onChange(); }
// Korey: "add a button to skip day on calendar. And adjust plan accordingly". One tap: the day is off, the plan is laid out
// around it (P.skipDay, then the plan check), and the message says where things went, with Undo. The same Undo stays on the day.
let last = null;      // { date, before, after }: undone exactly as long as nothing else changed since
export function skipDay(date, ctx) {
  if (ctx) C = ctx;
  const before = C.plan(), today = P.iso(), acts = C.acts(today, today)[today] || [], did = new Set(date === today ? P.matchDay(P.itemsOn(before, today, C.fallback()), acts).planned.filter((x) => x.act).map((x) => x.item.id) : []);
  save(P.skipDay(before, date, { today, fallback: C.fallback() }));
  const p = structuredClone(C.plan()), name = (y) => plain2(C.describe(y).name || P.sessionName(y)), said = P.skipSaid(before, p, date, { today, fallback: C.fallback(), name, done: (y) => did.has(y.id) });
  // The plan's log says it in one line (not also as a "new schedule").
  p.comp = { ...(p.comp || {}), log: [{ at: today, text: said.text, skip: date }, ...(p.comp?.log || []).filter((x) => !(x.at === today && /^New schedule/.test(x.text)) && !(x.skip && (x.skip === date || !P.skipped(p, x.skip)))).map((x) => (x.skip ? { ...x, text: `${x.text.split('. ')[0].replace(/\.$/, '')}.` } : x))].slice(0, 12) };
  C.setPlan(p); last = { date, before, after: JSON.stringify(C.plan()) };
  C.redraw(); C.toast(said.short, { label: 'Undo', fn: () => undoSkip(date) }, true);
}
export function undoSkip(date, ctx) {
  if (ctx) C = ctx;
  save(last?.date === date && last.after === JSON.stringify(C.plan()) ? last.before : P.unskipDay(C.plan(), date, { today: P.iso(), acts: C.acts(P.addDays(P.iso(), -1), P.iso()), fallback: C.fallback() })); last = null;
  C.toast(`${fmtDay(date, { weekday: 'long' })} is back in the plan`, null, true);
}
const plain2 = (t) => String(t || '').replace(/ · /g, ', ');
// What a schedule change just moved (P.compensate's new notes), for the toast.
function moved(seen) {
  const n = (C.plan().comp?.log || []).filter((x) => /^New schedule: /.test(x.text) && !seen.has(x.text)).map((x) => x.text.replace(/^New schedule: /, ''));
  return n.length ? `. ${n[0]}${n.length > 1 ? ` (+${n.length - 1} more under ${C.cardio?.() ? 'Week' : 'Plan'})` : ''}` : '';
}

// What the plan changed by itself for missed sessions (P.compensate), the last week of it.
function compCard(plan, today, own) {
  const log = (plan.comp?.log || []).filter((x) => x.at >= P.addDays(today, -6));
  if (!log.length) return '';
  const moved = log.filter((x) => x.skip || P.isChange(x.text)), gone = log.filter((x) => !moved.includes(x));
  const line = (x) => `<div class="meta">${esc(x.text)}</div>`;
  if (own) return moved.length ? `<div class="cal-comp"><b>Forge changed your plan</b>${moved.map(line).join('')}</div>` : '';      // (what it let go needs no reading)
  return `<div class="cal-comp"><b>Plan adjusted${log.some((x) => x.skip || /^(New schedule|Plan fixed)/.test(x.text)) ? '' : ' for missed sessions'}</b>${moved.map(line).join('')}
    ${gone.length ? `<details><summary class="meta">${gone.length} let go${moved.length ? '' : ' — nothing needed moving'} · why</summary>${gone.map(line).join('')}</details>` : ''}</div>`;
}
const shiftName = (s) => (s === 'nights' ? 'nights' : 'days');
// Why a no-go day has nothing on it.
export function noGoWhy(plan, date, fallback = C?.fallback?.()) {
  if (P.skipped(plan, date)) return 'Skipped';
  if (P.isRestDay(plan, date)) return 'Your day off';
  const h = P.hitchOn(plan, date);
  if (!h && P.locationOn(plan, date, fallback) === 'hitch') return 'Offshore rest day';   // no hitch dates: the Offshore switch
  if (!h) return P.hitchOn(plan, P.addDays(date, 1)) ? 'Travel to work' : 'Travel home';
  if (h.start === date) return 'Travel to work';
  if (h.end === date) return 'Travel home';
  if (h.swapAt && P.addDays(h.swapAt, -1) === date) return `Shift swap to ${shiftName(P.shiftOn(plan, h.swapAt))}`;
  return 'Offshore rest day';
}

function weekNote(plan, mon, sun, off) {
  const h = plan.hitches.find((x) => x.start <= sun && x.end >= mon);
  if (!off || !h) return '';
  const a = P.shiftOn(plan, h.start > mon ? h.start : mon), b = P.shiftOn(plan, h.end < sun ? h.end : sun);
  return `, offshore ${a === b ? shiftName(a) : `${shiftName(a)}, then ${shiftName(b)}`}`;
}
function nextHitchText(plan, today) {
  const cur = P.hitchOn(plan, today);
  if (cur) return `${P.shiftOn(plan, today) === 'nights' ? 'Night' : 'Day'} shift${cur.swapAt > today ? `, ${shiftName(P.shiftOn(plan, cur.swapAt))} from ${fmtDay(cur.swapAt, { weekday: 'short', month: 'short', day: 'numeric' })}` : ''}`;
  const nx = plan.hitches.find((h) => h.start > today);
  return nx ? `Next hitch ${fmtDay(nx.start, { weekday: 'short', month: 'short', day: 'numeric' })} – ${fmtDay(nx.end, { month: 'short', day: 'numeric' })}` : 'No upcoming hitch entered.';
}

const isStrength = (it) => it.kind === 'gym' || it.kind === 'tonal';
function dayHTML(date, today, byDate, acts, plan, ghosts, bar) {
  const past = date < today, isToday = date === today;
  const off = P.locationOn(plan, date, C.fallback()) === 'hitch';
  const nogo = P.isNoGo(plan, date, C.fallback());
  const wd = (d) => fmtDay(d, { weekday: 'short' });
  const race = C.race?.()?.date === date ? C.race() : null;
  const its = race ? [] : byDate[date] || [];      // race day: the race is all there is
  const done = past || isToday ? (acts[date] || []) : [];
  const m = P.matchDay(its, done);
  // Before the plan started, past days show only what you actually did.
  const planned = past && date < (plan.since || '') ? m.planned.filter((x) => x.act) : m.planned;
  const extra = m.extra;
  const rows = planned.map(({ item, act }) => {
    const d = C.describe(item);
    const state = act ? 'done' : past && !item.fill ? 'missed' : '';
    return `<button class="cal-it k-${item.kind} ${state}" data-c="item" data-id="${esc(item.id)}">
      <span class="ci-n">${esc(d.name)}</span><span class="ci-k">${plain(d.kind)}</span><span class="ci-m">${act ? (act.kind !== item.kind && (act.kind === 'bike' || act.kind === 'run') ? `did a ${act.kind === 'bike' ? 'ride' : 'run'} instead: ${actName(act)}` : `✓ ${actName(act)}`) : past ? (item.fill ? 'not done' : 'missed') : plain(d.meta)}${item.rest && !past && !act ? (item.kind === 'gym' || item.kind === 'tonal' ? ', legs rest after the race' : ', easy after the race') : ''}${item.madeUp && item.madeUp !== item.date ? `, ${item.madeUp < today ? 'made up' : 'moved'} from ${wd(item.madeUp)}` : P.dealtFor(plan, item) ? ', changed: freshest first' : item.added ? ', added' : item.moved ? ', moved' : item.noGoFrom ? `, moved off ${wd(item.noGoFrom)}` : item.noGoSwap ? ', run first' : item.noGoSpace ? ', moved for spacing' : ''}</span></button>`;
  });
  if (race) rows.unshift(`<div class="cal-it k-run"><span class="ci-n">★ ${esc(race.name)}</span><span class="ci-k">Race day</span></div>`);
  const extras = extra.map((a) => `<button class="cal-it k-${a.kind} done extra" data-c="act" data-date="${date}" data-i="${(acts[date] || []).indexOf(a)}">
      <span class="ci-n">✓ ${actName(a)}</span><span class="ci-k">${esc(P.KIND_LABEL[a.kind] || a.kind)}</span><span class="ci-m">${plain(a.meta)}</span></button>`);
  // A missed session the plan moved: a faded line where it was.
  const gone = (ghosts[date] || []).filter((it) => !planned.some((x) => x.item.id === it.id)).map((it) => `<div class="cal-it ghost"><span class="ci-n">${esc(isStrength(it) ? P.nameThen(plan, it, C.fallback()) : P.sessionName(it))}</span><span class="ci-k">${esc(P.KIND_LABEL[(isStrength(it) ? P.itemThen(plan, it, C.fallback()) : it).kind] || '')}</span><span class="ci-m">${date < today ? 'missed → ' : ''}moved to ${wd(it.date)}</span></div>`);
  const skip = P.skipped(plan, date), day = fmtDay(date, { weekday: 'long', month: 'short', day: 'numeric' });
  const empty = skip ? (rows.length ? '' : `<div class="cal-rest nogo">${past ? 'Skipped' : 'Skipped, nothing planned'}</div>`) : nogo && !rows.length ? `<div class="cal-rest nogo">${esc(noGoWhy(plan, date))}, no training planned${past ? '' : '. + adds one if you have time'}</div>`
    : !rows.length && !extras.length && !gone.length ? `<div class="cal-rest">${past ? '—' : 'Rest'}</div>` : '';
  return `<div class="cal-day ${off ? 'off' : ''} ${nogo ? 'nogo' : ''} ${isToday ? 'today' : ''} ${past ? 'past' : ''}">
    <div class="cal-d"><b>${P.parse(date).getDate()}</b><span>${isToday ? 'Today' : fmtDay(date, { weekday: 'short' })}</span></div>
    <div class="cal-its">${rows.join('')}${gone.join('')}${extras.join('')}${empty}</div>
    ${past ? '<span></span>' : `<div class="cal-acts"><button class="cal-add" data-c="add" data-date="${date}" aria-label="Add a workout on ${day}">+</button>${race ? '' : skip ? `<button class="cal-skip on" data-c="unskip" data-date="${date}" aria-label="Undo skipping ${day}">Undo</button>` : (nogo && !rows.length) || (isToday && !planned.some((x) => !x.act)) ? '' : `<button class="cal-skip" data-c="skip" data-date="${date}" aria-label="Skip ${day}">Skip</button>`}</div>`}
    <div class="cal-bar">${bar(date)}</div>
  </div>`;
}

function dayChoices(fromDate) {
  const today = P.iso();
  const out = [];
  for (let i = 0; i < 35; i++) {
    const d = P.addDays(today, i);
    out.push(`<button class="chip ${d === fromDate ? 'on' : ''}" data-move="${d}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' })}</button>`);
  }
  return out.join('');
}

// Options in a sheet; with `group` on them (76 rides) the groups are chips on top and one group shows at a time. data-opt stays the place in the whole list.
const groupsOf = (opts) => [...new Set(opts.map((o) => o.group).filter(Boolean))];
const optsHtml = (opts, g = null) => { const gs = groupsOf(opts), on = gs.includes(g) ? g : gs[0];
  return `<div data-opts>${gs.length > 1 ? `<div class="chips">${gs.map((x) => `<button class="chip ${x === on ? 'on' : ''}" data-og="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}<div class="list cal-opts">${opts.map((o, i) => (gs.length > 1 && o.group !== on ? '' : `<button class="card wcard" data-opt="${i}"><div class="name">${esc(o.name)}</div><div class="meta">${esc(o.meta || '')}</div></button>`)).join('')}</div></div>`; };
const pickGroup = (e, opts) => { const b = e.target.closest('[data-og]'); if (!b) return false; b.closest('[data-opts]').outerHTML = optsHtml(opts, b.dataset.og); return true; };

function itemSheet(item) {
  if (!item) return;
  const d = C.describe(item);
  const today = P.iso();
  const loc = P.locationOn(C.plan(), item.date, C.fallback());
  const opts = C.options(item.kind, loc, item.date, item);
  const canStart = item.date <= P.addDays(today, 0) && item.date >= P.addDays(today, -1);
  C.sheet(`<div class="tag">${esc(d.kind)} · ${fmtDay(item.date, { weekday: 'long', month: 'short', day: 'numeric' })}${loc === 'hitch' ? ' · offshore' : ''}</div>
    <h2>${esc(d.name)}</h2><div class="desc">${esc(d.meta)}${d.why ? `<br>${esc(d.why)}` : ''}${item.madeUp && item.madeUp !== item.date ? `<br>Made up for the session you missed on ${fmtDay(item.madeUp, { weekday: 'long' })}.` : item.noGoFrom && !item.moved && P.isNoGo(C.plan(), item.noGoFrom, C.fallback()) ? `<br>Moved off ${fmtDay(item.noGoFrom, { weekday: 'long' })} (${esc(noGoWhy(C.plan(), item.noGoFrom).toLowerCase())}).` : item.noGoSwap && !item.moved && P.isNoGo(C.plan(), item.noGoSwap, C.fallback()) ? `<br>Moved a day earlier: with ${fmtDay(item.noGoSwap, { weekday: 'long' })} off, the run goes first on fresh legs and the quality ride the day after.` : item.noGoSpace && !item.moved && P.isNoGo(C.plan(), item.noGoSpace, C.fallback()) ? `<br>Moved later in the week: with ${fmtDay(item.noGoSpace, { weekday: 'long' })} off, the run intervals moved up a day, so this run moves too — two hard runs back to back would cost both.` : ''}</div>
    ${item.date >= today ? `<div class="btnrow">${canStart || item.date === today ? `<button class="btn primary" data-s="start">${item.kind === 'tonal' ? 'Show on Today' : 'Start'}</button>` : ''}<button class="btn" data-s="today" ${item.date === today ? 'hidden' : ''}>Do it today</button></div>
    <div class="gym-l">Move to</div><div class="chips wrap cal-days">${dayChoices(item.date)}</div>
    ${opts.length ? `<div class="gym-l">Change to</div>${optsHtml(opts, opts.find((o) => o.patch?.ref === item.ref)?.group)}` : ''}
    <div class="btnrow" style="margin-top:14px"><button class="btn ghost" data-s="remove" style="color:var(--bad)">Remove from plan</button><button class="btn" data-close>Close</button></div>`
    : `<div class="btnrow"><button class="btn" data-close>Close</button></div>`}`, (root) => {
    root.onclick = (e) => {
      if (pickGroup(e, opts)) return;
      const mv = e.target.closest('[data-move]');
      if (mv) { save(P.moveItem(C.plan(), item, mv.dataset.move)); C.closeSheet(); C.toast(`Moved to ${fmtDay(mv.dataset.move, { weekday: 'long' })}`); return; }
      const op = e.target.closest('[data-opt]');
      if (op) { const o = opts[+op.dataset.opt]; save(P.changeItem(C.plan(), item, o.patch)); C.closeSheet(); C.toast(`Changed to ${o.name}`); return; }
      const s = e.target.closest('[data-s]')?.dataset.s;
      if (s === 'start') { C.closeSheet(); C.onStart(item); }
      if (s === 'today') { save(P.moveItem(C.plan(), item, today)); C.closeSheet(); C.toast('Moved to today'); }
      if (s === 'remove') { save(P.removeItem(C.plan(), item, { today, doneToday: !!C.doneToday?.(), fallback: C.fallback() })); C.closeSheet(); C.toast('Removed from the plan'); }
    };
  });
}

export function openAdd(date, ctx) { if (ctx) C = ctx; addSheet(date); }
function addSheet(date) {
  const loc = P.locationOn(C.plan(), date, C.fallback());
  const kinds = [...P.strengthOptions(C.plan(), loc), ...(C.cardio?.() || ['bike', 'run', ...(loc === 'home' ? ['swim'] : [])])];
  const nogo = P.isNoGo(C.plan(), date, C.fallback());
  const off = P.skipped(C.plan(), date), sug = nogo && !off ? C.noGoSuggest(date) : [];
  const render = (kind) => {
    const opts = C.options(kind, loc, date);
    return `<h2>Add on ${fmtDay(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
      ${off ? '<div class="desc">You skipped this day. What you add here is on top: the rest of the plan stays as it is.</div>' : nogo && !sug.length ? `<div class="desc">${esc(noGoWhy(C.plan(), date))}, so nothing is planned. What you add here is on top.</div>` : nogo ? `<div class="desc">${esc(noGoWhy(C.plan(), date))} — a no-go day, so nothing is planned. If you have time, these fit best:</div>
      <div class="list cal-opts">${sug.map((o, i) => `<button class="card wcard sug" data-sug="${i}"><div class="name">${esc(o.name)}</div><div class="meta">${esc(o.meta || '')}</div></button>`).join('')}</div><div class="gym-l">Or pick anything</div>` : ''}
      <div class="seg small" id="cal-kind">${kinds.map((k) => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${P.KIND_LABEL[k]}</button>`).join('')}</div>
      ${P.strengthOptions(C.plan(), loc).length ? '' : `<div class="desc">Strength is switched off ${loc === 'hitch' ? 'offshore' : 'at home'} — turn it on under Offshore dates &amp; equipment.</div>`}
      ${optsHtml(opts)}
      <div class="btnrow" style="margin-top:12px"><button class="btn" data-close>Cancel</button></div>`;
  };
  let kind = kinds[0];
  C.sheet(render(kind), (root) => {
    root.onclick = (e) => {
      if (pickGroup(e, C.options(kind, loc, date))) return;
      const k = e.target.closest('[data-k]');
      if (k) { kind = k.dataset.k; root.innerHTML = render(kind); return; }
      const sg = e.target.closest('[data-sug]');
      if (sg) { const o = sug[+sg.dataset.sug]; save(o.apply(C.plan())); C.closeSheet(); C.toast(`Added ${o.name}`); return; }
      const op = e.target.closest('[data-opt]');
      if (op) { const o = C.options(kind, loc, date)[+op.dataset.opt]; save(P.addItem(C.plan(), { date, kind, ...o.patch })); C.closeSheet(); C.toast(`Added ${o.name}`); }
    };
  });
}

// Offshore dates and which strength options the plan uses where.
export function setupSheet(ctx) {
  if (ctx) C = ctx;
  const draw = () => {
    const plan = C.plan();
    const today = P.iso();
    const sw = (loc, k) => `<label class="row inline"><input type="checkbox" data-mode="${loc}.${k}" ${plan.modes[loc][k] ? 'checked' : ''}> ${P.KIND_LABEL[k]}</label>`;
    return `<h2>Offshore dates and equipment</h2>
      <div class="gym-l">Strength the plan can use</div>
      <div class="cal-modes"><div><b>At home</b>${sw('home', 'tonal')}${sw('home', 'gym')}</div><div><b>Offshore</b>${sw('hitch', 'tonal')}${sw('hitch', 'gym')}</div></div>
      <div class="desc">Switch one off and the calendar stops planning it there. Both on: they alternate.</div>
      <div class="gym-l">Hitches</div>
      <div class="cal-hitches">${plan.hitches.filter((h) => h.end >= P.addDays(today, -30)).map((h) => `<div class="cal-h"><span>${fmtDay(h.start, { weekday: 'short', month: 'short', day: 'numeric' })} → ${fmtDay(h.end, { weekday: 'short', month: 'short', day: 'numeric' })} · ${h.swapAt ? `${shiftName(h.shift)} → ${shiftName(P.shiftOn(plan, h.swapAt))} (swap ${fmtDay(P.addDays(h.swapAt, -1), { weekday: 'short', month: 'short', day: 'numeric' })})` : shiftName(h.shift)}</span><button class="chip" data-delh="${h.id}" aria-label="Delete this hitch">✕</button></div>`).join('') || '<div class="desc">None yet.</div>'}</div>
      <form class="form inner cal-hform" onsubmit="return false">
        <label class="stack">First day offshore<input type="date" name="start" value="${P.addDays(today, 1)}"></label>
        <div class="gym-l">Length</div>
        <div class="chips wrap" id="cal-len">${[7, 14, 21, 28].map((n) => `<button type="button" class="chip ${n === 14 ? 'on' : ''}" data-len="${n}">${n} days</button>`).join('')}</div>
        <div class="gym-l">Shift</div>
        <div class="seg small" id="cal-shift"><button type="button" data-shift="days" class="on">Days</button><button type="button" data-shift="nights">Nights</button><button type="button" data-shift="nights>days">Nights → days</button><button type="button" data-shift="days>nights">Days → nights</button></div>
        <div class="desc">A swap happens on the no-go day nearest the middle of the hitch.</div>
      </form>
      <div class="gym-l">No-training days offshore</div>
      <div class="chips" id="cal-nogo">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n, i) => `<button type="button" class="chip ${P.noGoDays(plan).includes(i) ? 'on' : ''}" data-nogo="${i}">${n}</button>`).join('')}</div>
      <div class="desc">Nothing is planned on these days while offshore, or on the travel day before / after a hitch when it falls on one. Their sessions move to the best other day that week. At home they're normal days. You can still add a workout with +.</div>
      <div class="btnrow" style="margin-top:12px"><button class="btn primary" data-addh>Add hitch</button><button class="btn" data-close>Done</button></div>
      <p class="fine">Offshore days use your gym (Offshore days or Offshore nights, set up under Lift) and the BikeErg. Days outside a hitch are home days.</p>`;
  };
  let len = 14, shift = 'days';
  C.sheet(draw(), (root) => {
    root.onchange = (e) => {
      const m = e.target.dataset.mode; if (!m) return;
      const [loc, k] = m.split('.');
      const p = structuredClone(C.plan()); p.modes[loc][k] = e.target.checked; save(p);
    };
    root.onclick = (e) => {
      const l = e.target.closest('[data-len]');
      if (l) { len = +l.dataset.len; root.querySelectorAll('[data-len]').forEach((x) => x.classList.toggle('on', x === l)); return; }
      const s = e.target.closest('[data-shift]');
      if (s) { shift = s.dataset.shift; root.querySelectorAll('[data-shift]').forEach((x) => x.classList.toggle('on', x === s)); return; }
      const ng = e.target.closest('[data-nogo]');
      if (ng) {
        const p = structuredClone(C.plan()), i = +ng.dataset.nogo, cur = P.noGoDays(p);
        p.noGo = { ...(p.noGo || {}), hitch: cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort() };
        save(p); ng.classList.toggle('on', p.noGo.hitch.includes(i)); return;
      }
      const dh = e.target.closest('[data-delh]');
      if (dh) { save(P.removeHitch(C.plan(), dh.dataset.delh)); root.innerHTML = draw(); len = 14; shift = 'days'; return; }
      if (e.target.closest('[data-addh]')) {
        const start = root.querySelector('[name=start]').value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { C.toast('Pick the first day offshore'); return; }
        const end = P.addDays(start, len - 1), [first, then] = shift.split('>');
        const seen = new Set((C.plan().comp?.log || []).map((x) => x.text));
        save(P.addHitch(C.plan(), { start, end, shift: first, swapAt: then ? P.swapDayFor(C.plan(), start, end) : undefined }));
        C.toast(`Hitch added: ${fmtDay(start, { month: 'short', day: 'numeric' })} – ${fmtDay(P.addDays(start, len - 1), { month: 'short', day: 'numeric' })}${moved(seen)}`);
        root.innerHTML = draw(); len = 14; shift = 'days';
      }
    };
  });
}
