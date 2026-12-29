// The screens for someone's own mix (js/mix.js): setting it up, what to do for a class or a run with another watch, saved Peloton
// classes, and the week on the plan page. Everything about Korey's own plan stays where it was.
import * as M from './mix.js';
import * as P from './plan.js';

let H;                       // helpers from main.js
export function init(h) { H = h; }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], CARDIO_NAME = { run: 'Running', bike: 'Cycling', row: 'Rowing', swim: 'Swimming' };
const FOCUS = { strength: 'Strength', cardio: 'Cardio', both: 'Both' };
export const mixNow = () => { const p = H.plan(); return M.isMix(p) ? p.mix : null; };
export const isEff = M.isEff;

// What the sessions are built from today: how long she has been at it, and how each kind has felt.
const optsNow = () => { const m = mixNow() || H.plan().mix || {}, mon = P.mondayOf(P.iso()), week = m.since ? Math.max(0, Math.round((P.dayNum(mon) - P.dayNum(m.since)) / 7)) : 0; return { min: m.min, long: m.long, week, bias: H.bias(), indoor: !!m.peloton && (m.out === false || !m.cardio?.includes('run')) }; };
export const effWorkout = (id) => M.resolve(id, optsNow());
export const loadOf = (w) => Math.round(w.steps.reduce((t, s) => { const p = s.p2 ? (s.p + s.p2) / 2 : s.p; return t + s.d * p * p; }, 0) / 36);
const outside = (w, m) => w.sport === 'run' && (!m?.peloton || (w.eff.level === 'long' && m.out !== false));
const MACHINE = { run: 'Tread', bike: 'Bike', row: 'Row' };
const placeOf = (w, m) => (outside(w, m) ? 'Outside' : m?.peloton && MACHINE[w.sport] ? `Peloton ${MACHINE[w.sport]}` : { run: 'Run', bike: 'Bike', row: 'Rower', swim: 'Pool' }[w.sport]);
const effortTxt = (w) => `effort ${M.EFFORT[w.eff.level].rpe.join(' to ')} of 10`;
export const infoOf = (w) => { const m = mixNow(); return { kind: placeOf(w, m), name: w.name, meta: `${w.minutes} min, ${effortTxt(w)}`, why: w.why }; };
// One of Today's lines.
export function slotOf(item, r) {
  const w = H.workout(r.ref || item.ref); if (!w) return null; const m = mixNow();
  return { legs: false, min: w.minutes, name: w.name, kind: placeOf(w, m), meta: `${w.desc} ${effortTxt(w).replace(/^e/, 'E')}.`, why: r.why || w.why, pic: H.graph(w, 72), go: outside(w, m) ? 'See the run' : m?.peloton && MACHINE[w.sport] ? 'Find the class' : 'See what to do', btn: `data-today-eff="${H.esc(item.id)}"` };
}
// Tired today: a hard one becomes an easy one, the same length.
export function todayRef(item, tired) {
  const w = H.workout(item.ref); if (!w) return { ref: item.ref, why: '' };
  if (tired && w.eff.level === 'hard') return { ref: `eff:${w.sport}:easy:${w.minutes}`, why: 'You’re not recovered today, so this one is easy. The hard one will be there next time.', eased: true };
  return { ref: item.ref, why: w.why };
}

// ---------------------------------------------------------------- the workout
const classes = () => (H.cyc().classes ||= []);
const near = (x) => M.CLASS_MIN.reduce((k, c) => (Math.abs(c - x) < Math.abs(k - x) ? c : k));      // (a class length)
const lastTxt = (c) => (c.last ? `last picked ${P.parse(P.iso(new Date(c.last))).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : 'not picked yet');
export function effSheet(item, why = '') {
  const w = H.workout(item.useRef || item.ref); if (!w) return;
  const m = mixNow(), pel = !!m?.peloton && !!MACHINE[w.sport]; let out = outside(w, m);
  const key = 'd' + Date.now(), hb = H.hr(), L = M.LOOK[w.sport]?.[w.eff.level] || [];
  const draw = (root) => {
    const c = pel && !out ? M.classFor(classes(), { sport: w.sport, level: w.eff.level, min: w.minutes }) : null, t = w.sport === 'run' && out ? M.runTargets(w.eff.level, { hrMax: hb.max, about: hb.about, pace: M.easyPace(H.acts(), { hrMax: hb.max }) }) : [];
    const [wu] = w.steps, cd = w.steps.at(-1), mins = (d) => { const x = Math.round(d / 30) / 2; return `${x} min`; };
    root.innerHTML = `<h2>${H.esc(w.name)}</h2><div class="desc">${H.esc(w.desc)}</div>
      ${pel && w.sport === 'run' ? `<div class="seg small" id="eff-where" role="group" aria-label="Where"><button data-out="0" class="${out ? '' : 'on'}" aria-pressed="${!out}">Tread class</button><button data-out="1" class="${out ? 'on' : ''}" aria-pressed="${out}">Outside</button></div>` : ''}
      ${H.graph(w, 110)}
      <p class="eff-line"><b>Effort ${M.EFFORT[w.eff.level].rpe.join(' to ')}</b> of 10</p>
      ${t.map((x) => `<p class="eff-line">${H.esc(x)}</p>`).join('')}
      ${(out || !pel) && w.eff.level === 'hard' ? `<p class="eff-line">${mins(wu.d)} easy, then ${w.eff.reps} times ${mins(w.eff.on)} hard and ${mins(w.steps[2].d)} easy, then ${mins(cd.d)} easy</p>` : ''}
      ${pel && !out ? `${c ? `<div class="gym-l">One you saved</div><a class="card wcard eff-class" id="eff-open" href="${H.esc(c.url)}" target="_blank" rel="noopener noreferrer"><div class="name">${H.esc(c.title || w.name)}</div><div class="meta">${c.min ? `${c.min} min, ` : ''}${lastTxt(c)}. Opens in Peloton</div></a>` : ''}
        <div class="gym-l">${c ? 'Or find another' : 'What to look for'}</div><p class="eff-line">In the Peloton app: <b>${{ run: 'Running', bike: 'Cycling', row: 'Rowing' }[w.sport]}</b>, <b>${near(w.minutes)} min</b>, ${L.map((x) => `<b>${H.esc(x)}</b>`).join(' or ')}</p>
        <button class="linkbtn" id="eff-save">Save a class you like</button>` : ''}
      ${H.why(why, w.why)}
      <div class="fc-title" style="margin-top:14px">Done? How hard was it?</div><p class="fine">It comes in from Strava by itself. Tap a number here if it didn’t.</p>${H.feelButtons(key, true)}
      <div class="btnrow"><button class="btn ghost" data-close>Close</button></div>`;
  };
  H.sheet('', (root) => {
    draw(root);
    root.onclick = (e) => {
      const o = e.target.closest('[data-out]'); if (o) { out = o.dataset.out === '1'; draw(root); return; }
      if (e.target.closest('#eff-save')) { saveClassSheet({ sport: w.sport, level: w.eff.level === 'long' ? 'easy' : w.eff.level, min: w.minutes }, () => effSheet(item, why)); return; }
      if (e.target.closest('#eff-open')) { const c = M.classFor(classes(), { sport: w.sport, level: w.eff.level, min: w.minutes }); if (c) { c.last = Date.now(); H.save(); } return; }
      const f = e.target.closest('[data-rpe]'); if (f) { H.closeSheet(); logDone(w, +f.dataset.rpe); }
    };
  });
}
// Done, and not on Strava (yet): counts right away; its Strava copy replaces it when it arrives.
function logDone(w, rpe) {
  const at = Date.now(), l = (H.cyc().did ||= []); l.push({ at, sport: w.sport, secs: w.minutes * 60, name: w.name, ref: w.id, rpe }); H.cyc().did = l.slice(-200); H.save();
  H.feel({ key: 'd' + at, sport: w.sport, name: w.name, rpe, at, secs: w.minutes * 60 }); H.redraw();
}
export const didActs = () => (H?.cyc().did || []).map((d) => ({ id: 'd' + d.at, source: 'forge-did', sport: d.sport, name: d.name, ref: d.ref, startedAt: d.at - d.secs * 1000, summary: { secs: d.secs, tss: Math.round((d.secs / 60) * d.rpe * 0.18), distance: 0 } }));

export function saveClassSheet(as = {}, back = null) {
  let c = { sport: as.sport || 'bike', level: as.level || 'easy', min: as.min || 30, url: '', title: '' }, read = false;
  const kinds = Object.keys(MACHINE).filter((k) => !mixNow() || mixNow().cardio.includes(k)), chips = (l, v, k) => `<div class="chips wrap">${l.map(([x, t]) => `<button class="chip ${x === v ? 'on' : ''}" data-${k}="${x}" aria-pressed="${x === v}">${t}</button>`).join('')}</div>`;
  const draw = (root) => { root.innerHTML = `<h2>Save a class</h2><div class="desc">In the Peloton app open a class you like, tap Share, then Copy Link. Paste it here once and Forge suggests it when it fits the day.</div>
      <label class="field"><span>Link</span><input id="cl-url" type="url" inputmode="url" autocomplete="off" placeholder="Paste the link" value="${H.esc(c.url)}"></label>
      <label class="field"><span>Name</span><input id="cl-title" maxlength="80" placeholder="30 min Pop Ride" value="${H.esc(c.title)}"></label>
      <div class="gym-l">Kind</div>${chips(kinds.map((k) => [k, CARDIO_NAME[k]]), c.sport, 'sport')}
      <div class="gym-l">How hard</div>${chips([['easy', 'Easy'], ['hard', 'Hard']], c.level, 'level')}
      <div class="gym-l">Length</div>${chips([10, 15, 20, 30, 45, 60].map((x) => [x, `${x} min`]), c.min, 'min')}
      <div class="btnrow" style="margin-top:14px"><button class="btn primary" id="cl-save" ${c.url ? '' : 'disabled'}>Save</button><button class="btn ghost" id="cl-back">${back ? 'Back' : 'Close'}</button></div>
      ${classes().filter((x) => !x.gone).length ? `<div class="gym-l">Saved</div>${classes().filter((x) => !x.gone).map((x) => `<div class="cl-row"><span><b>${H.esc(x.title || CARDIO_NAME[x.sport])}</b><span class="meta">${CARDIO_NAME[x.sport]}, ${x.level}${x.min ? `, ${x.min} min` : ''}</span></span><button class="linkbtn" data-gone="${H.esc(x.id)}">Remove</button></div>`).join('')}` : ''}`; };
  H.sheet('', (root) => {
    draw(root);
    root.oninput = (e) => {
      if (e.target.id === 'cl-title') { c.title = e.target.value; return; }
      if (e.target.id !== 'cl-url') return;
      const x = M.parseClass(e.target.value); if (!x) { c.url = ''; root.querySelector('#cl-save').disabled = true; return; }
      c = { ...c, url: x.url, title: c.title || x.title, ...(x.sport ? { sport: x.sport } : {}), ...(x.level ? { level: x.level } : {}), ...(x.min ? { min: x.min } : {}) }; read = true; draw(root);
    };
    root.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
      if (d.sport || d.level || d.min) { Object.assign(c, d.sport ? { sport: d.sport } : d.level ? { level: d.level } : { min: +d.min }); draw(root); return; }
      if (d.gone) { const x = classes().find((y) => String(y.id) === d.gone); if (x) { x.gone = Date.now(); H.save(); } draw(root); return; }
      if (b.id === 'cl-back') { if (back) back(); else H.closeSheet(); return; }
      if (b.id === 'cl-save' && c.url) { const l = classes(), had = l.find((y) => y.url === c.url); if (had) { delete had.gone; Object.assign(had, c); } else l.push({ id: Date.now().toString(36), at: Date.now(), ...c }); H.save(); H.toast('Saved. Forge suggests it when it fits the day'); if (back) back(); else H.closeSheet(); }
    };
  });
}

// ---------------------------------------------------------------- the week, and setting it up
const slotName = (s) => (s.startsWith('S:') ? { lower: 'Legs', lower2: 'Legs', upper: 'Pull', upper2: 'Push' }[s.slice(2)] : `${{ hard: 'Hard', easy: 'Easy', long: 'Long' }[M.levelOf(s)]} ${M.SPORT_NAME[M.kindOf(s)].toLowerCase()}`);
export const weekHtml = (mix) => `<div class="mx-week">${mix.week.map((l, d) => `<div class="mx-d${l.length ? '' : ' off'}"><b>${DAYS[d]}</b><span>${l.length ? l.map(slotName).join(', ') : (mix.off || []).includes(d) ? 'Always off' : 'Off, or whatever moved'}</span></div>`).join('')}</div>`;
export function weekCard() {
  const m = mixNow(); if (!m) return '';
  return `<div class="card" id="mix-card"><div class="fc-title">Your week</div><p class="fc-para">${{ both: 'Strength and cardio', strength: 'Strength first', cardio: 'Cardio first' }[m.focus]}, ${m.days} days a week, ${m.cardio.map((k) => CARDIO_NAME[k].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p>${weekHtml(m)}
    <p class="fine">A day you miss or skip goes to the free one. Every fourth week the long one is shorter.</p><div class="btnrow"><button class="btn" data-mix="setup">Change</button>${m.peloton ? '<button class="btn ghost" data-mix="classes">Your Peloton classes</button>' : ''}</div></div>`;
}
export function setupSheet({ first = false } = {}) {
  const now = H.plan().mix || {}, modes = H.plan().modes?.home || {};
  const a = { focus: now.focus || 'both', cardio: now.cardio ? [...now.cardio] : ['run', 'bike'], days: now.days || 5, off: now.off ? [...now.off] : [], min: now.min || 30, long: now.long || 30, peloton: !!now.peloton, out: now.out !== false, tonal: first ? false : !!modes.tonal, gym: first ? false : !!modes.gym, lift: now.lift || 'some', age: now.age || '', lb: first ? '' : H.lb() };
  const one = (k, l) => `<div class="chips wrap">${l.map(([v, t]) => `<button class="chip ${a[k] === v ? 'on' : ''}" data-one="${k}" data-v="${v}" aria-pressed="${a[k] === v}">${t}</button>`).join('')}</div>`, many = (k, l) => `<div class="chips wrap">${l.map(([v, t]) => `<button class="chip ${a[k].includes(v) ? 'on' : ''}" data-many="${k}" data-v="${v}" aria-pressed="${a[k].includes(v)}">${t}</button>`).join('')}</div>`, yes = (l) => `<div class="chips wrap">${l.map(([k, t]) => `<button class="chip ${a[k] ? 'on' : ''}" data-yes="${k}" aria-pressed="${a[k]}">${t}</button>`).join('')}</div>`;
  const why = () => (!a.cardio.length ? 'Pick at least one kind of cardio.' : 7 - a.off.length < a.days ? `${a.days} training days don’t fit with ${a.off.length} day${a.off.length === 1 ? '' : 's'} always off.` : !a.tonal && !a.gym ? 'Pick what you lift with.' : '');
  const draw = (root) => {
    const bad = why(), y = root.scrollTop, m = bad ? null : M.makeMix(a);
    root.innerHTML = `<h2>${first ? 'Set up your training' : 'Your training'}</h2><div class="desc">${H.racing?.() && !mixNow() ? `Saving this replaces your ${H.esc(H.racing())} plan with a week of your own. Your race is kept, and you can go back to it under Plan.` : 'Change any of it later, whenever you like.'}</div>
      ${first ? '<button class="linkbtn" id="mx-have">I already use Forge on another device</button>' : ''}
      <div class="gym-l">Focus</div>${one('focus', Object.entries(FOCUS))}
      <div class="gym-l">Cardio</div>${many('cardio', Object.entries(CARDIO_NAME))}
      <div class="gym-l">Days a week</div>${one('days', [3, 4, 5, 6, 7].map((x) => [x, x]))}
      <div class="gym-l">Always off</div>${many('off', DAYS.map((t, i) => [i, t]))}
      <div class="gym-l">Cardio workouts last about</div>${one('min', [20, 30, 45, 60].map((x) => [x, `${x} min`]))}
      <div class="gym-l">Your longest one lately</div>${one('long', [20, 30, 40, 60, 75].map((x) => [x, `${x} min`]))}
      <div class="gym-l">You lift with</div>${yes([['tonal', 'Tonal'], ['gym', 'Weights or a gym']])}
      ${a.gym ? `<div class="gym-l">Lifting experience</div>${one('lift', [['new', 'New to it'], ['some', 'Some'], ['lots', 'A lot']])}<p class="fine">Sets how heavy your first weights are. After that Forge goes by your sets.</p>` : ''}
      <div class="gym-l">Classes</div>${yes([['peloton', 'I use Peloton']])}
      ${a.cardio.includes('run') && a.peloton ? `<div class="gym-l">Long runs</div>${one('out', [[true, 'Outside'], [false, 'On the Tread']])}` : ''}
      <div class="mx-two"><label class="field"><span>Age</span><input id="mx-age" type="number" inputmode="numeric" min="13" max="95" value="${H.esc(a.age)}" placeholder="for heart rate"></label><label class="field"><span>Weight, lb</span><input id="mx-lb" type="number" inputmode="decimal" min="80" max="400" value="${H.esc(a.lb)}"></label></div>
      <div class="gym-l">Your week</div>${bad ? `<p class="fine tn-err" role="alert">${bad}</p>` : weekHtml(m)}
      <div class="btnrow" style="margin-top:14px"><button class="btn primary" id="mx-save" ${bad ? 'disabled' : ''}>${first ? 'Start' : 'Save'}</button>${first ? '' : '<button class="btn ghost" data-close>Cancel</button>'}</div>`;
    root.scrollTop = y;
  };
  H.sheet('', (root) => {
    if (first) H.lock();
    draw(root);
    root.oninput = (e) => { if (e.target.id === 'mx-age') a.age = e.target.value; if (e.target.id === 'mx-lb') { a.lb = e.target.value; a.lbEdited = true; } };
    root.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset, num = (v) => (v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v);
      if (d.one) a[d.one] = num(d.v); else if (d.many) { const v = num(d.v), l = a[d.many]; a[d.many] = l.includes(v) ? l.filter((x) => x !== v) : [...l, v]; if (d.many === 'cardio') a.cardio = Object.keys(CARDIO_NAME).filter((k) => a.cardio.includes(k)); } else if (d.yes) a[d.yes] = !a[d.yes];
      else if (b.id === 'mx-have') { H.closeSheet(); H.haveForge(); return; } else if (b.id === 'mx-save') { if (why()) return; H.closeSheet(); H.apply({ ...M.makeMix(a), lift: a.lift, ...(+a.age >= 13 && +a.age <= 95 ? { age: +a.age } : {}) }, a); return; } else return;
      draw(root);
    };
  });
}
// Her cardio in the "Add" and "Change to" lists: every kind she does, easy, hard or long.
export function optionsFor(kind, all = false) {
  const m = mixNow(); if (!m) return null; const kinds = all ? [kind, ...m.cardio.filter((k) => k !== kind)] : [kind];
  return kinds.filter((k) => M.CARDIO[k]).flatMap((k) => ['easy', 'hard', 'long'].map((lv) => { const ref = `eff:${k}:${lv}:auto`, w = effWorkout(ref); return { name: w.name, meta: `${w.minutes} min, ${placeOf(w, m)}`, patch: { kind: k, ref, role: M.CARDIO[k][lv], quality: lv === 'hard' } }; }));
}
export const cardioKinds = () => mixNow()?.cardio || null;
