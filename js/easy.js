// The layout for someone's own week (js/mix.js). First day of use: "the interface is too confusing to find things". So: five named tabs,
// nothing more than one tap deep, a Menu that lists everything the app does with a search box, and plain words. Only with a week of one's
// own (body.own); Korey's app keeps its four tabs. dress() puts both back and forth, everything here is told what to do by main.js.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  train: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>'),
  calendar: svg('<path d="M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8"/>'),
  health: svg('<path d="M3 12.5h4l2.5-6 4.5 12 2.5-6H21"/>'),
  history: svg('<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5M12 8v4.5l3 2"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
};
export const TABS = [['train', 'Today'], ['calendar', 'Week'], ['health', 'Body'], ['history', 'History'], ['menu', 'Menu']];
export const TAB_OF = { body: 'health', race: 'menu', run: 'train', settings: 'menu', lift: 'menu' };
const BACK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 3.5 6 10l6.5 6.5"/></svg>', back = (t) => `<div class="back"><button data-go="menu" aria-label="Back to Menu">${BACK}</button><h2>${t}</h2></div>`;
const NAV = {
  '#view-calendar .subnav': '<h2>Week</h2>', '#view-history .subnav': '<h2>History</h2>', '#view-race .subnav': back('Your plan'),
  '#view-health .subnav': '<button data-go="health" class="on" aria-current="page">Readiness</button><button data-go="body">Muscles</button>',
  '#view-body .subnav': '<button data-go="health">Readiness</button><button data-go="body" class="on" aria-current="page">Muscles</button>',
};

let dressed = false; const kept = {};
export const on = () => dressed;
// Puts the tabs and titles on (or back). True when something changed.
export function dress(own) {
  own = !!own; if (own === dressed) return false; dressed = own;
  const $ = (s) => document.querySelector(s), swap = (s, html) => { const e = $(s); if (!e) return; if (own) { kept[s] = e.innerHTML; e.innerHTML = html; } else if (kept[s] != null) { e.innerHTML = kept[s]; delete kept[s]; } };
  const shown = TABS.map(([v]) => v);
  swap('#tabs', TABS.map(([v, t]) => `<button data-view="${v}">${ICON[v]}<span>${t}</span></button>`).join('') + ['body', 'lift', 'race', 'run', 'settings'].filter((v) => !shown.includes(v)).map((v) => `<button data-view="${v}" class="tab-hidden"></button>`).join(''));
  for (const [s, html] of Object.entries(NAV)) swap(s, html);
  const wk = $('#week-chart'); if (wk) (own ? $('#ez-week') : $('.th')).append(wk);      // (the week under today's workouts, not over them)
  if (!own) only(null);
  return true;
}

// ---------------------------------------------------------------- settings, one part at a time
const PART = { me: ['Weight and sounds', '#settings'], tonal: ['Tonal', '#tonal-conn'], strava: ['Strava', '#strava-conn'], apple: ['Apple Health', '#health-setup'], data: ['Backup', '#data-card'] };
export function only(part) {
  const v = document.querySelector('#view-settings'), h = v?.querySelector('.back h2'); if (!v) return;
  if (part && PART[part]) { v.dataset.only = part; h.textContent = PART[part][0]; } else { delete v.dataset.only; h.textContent = 'Settings'; }
}
export const partOf = (sel) => Object.keys(PART).find((k) => PART[k][1] === sel) || null;

// ---------------------------------------------------------------- the menu
// s = { tonal, peloton, conn: { tonal, strava, apple } } with conn = { ok, say }. `w` = other words someone might look for.
export function rows(s) {
  const c = s.conn;
  return [
    ['Work out', [
      { k: 'add', t: 'Add a workout', s: 'Today or another day', w: 'extra new run ride cycle bike row swim strength tonal another different instead yoga walk hike stretch today tomorrow' },
      { k: 'lift', t: 'Build a strength workout', s: s.tonal ? 'For your Tonal, any muscles, any length' : 'Any muscles, any length', w: 'lift weights gym tonal push pull legs leg day core arms abs chest back shoulders glutes custom edit' },
      s.peloton && { k: 'classes', t: 'Your Peloton classes', s: 'Save the ones you like', w: 'class favorite saved link instructor ride tread row' },
    ]],
    ['Your plan', [
      { k: 'setup', t: 'Change your week', s: 'Days, cardio, focus and how long', w: 'schedule days off rest day edit this next age weight cardio running cycling rowing swimming minutes length strength focus set up setup plan goal' },
      { k: 'week', t: 'Skip or move a workout', s: 'On the Week page', w: 'calendar reschedule miss missed busy sick cancel swap change day today tomorrow cant train travel vacation delete remove edit undo this next last week' },
      { k: 'race', t: s.race ? 'Your race' : 'Train for a race', s: s.race || '5K to marathon', w: 'race ready event 10k half marathon duathlon goal fitness block' },
    ]],
    ['How you’re doing', [
      { k: 'health', t: 'Readiness and sleep', s: 'Your score, sleep and heart rate', w: 'recovery hrv resting heart rate score tired stress garmin watch rested no missing why low blank' },
      { k: 'body', t: 'Sore and fresh muscles', s: 'What’s recovered and what isn’t', w: 'body recovery fatigue muscle 3d legs back chest soreness' },
      { k: 'strain', t: 'Today’s strain', s: 'What today took out of you', w: 'load effort target calories movement' },
      { k: 'history', t: 'Workouts you’ve done', s: 'Every one, by day', w: 'history past log completed finished list last yesterday' },
      { k: 'progress', t: 'Your progress', s: 'Training time, lifting and records', w: 'charts graph stats trends fitness gains pr prs personal record improvement' },
    ]],
    ['Connections', [
      { k: 'tonal', t: 'Tonal', s: c.tonal.say, ok: c.tonal.ok, w: 'connect disconnect relay key address server login sync missing' },
      { k: 'strava', t: 'Strava', s: c.strava.say, ok: c.strava.ok, w: 'connect disconnect peloton garmin import upload share sync missing' },
      { k: 'apple', t: 'Apple Health', s: c.apple.say, ok: c.apple.ok, w: 'connect disconnect garmin sleep heart sync readiness watch permission no missing score' },
    ]],
    ['Settings and help', [
      { k: 'words', t: 'What the words mean', s: 'Readiness, strain, effort and more', w: `help explain glossary what is meaning ${WORDS.map(([a]) => a).join(' ')}` },
      { k: 'me', t: 'Weight and sounds', s: 'Beeps and spoken cues', w: 'settings volume voice mute quiet loud pounds body weight' },
      { k: 'data', t: 'Backup', s: 'Save or bring back your data', w: 'export import restore new phone delete' },
    ]],
  ].map(([g, l]) => [g, l.filter(Boolean)]);
}
const norm = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// runs, races, skipping, skipped → run, race, skip
const stems = (w) => { const m = /^(.{3,}?)(s|es|ed|ing)$/.exec(w); if (!m) return []; const b = w.replace(/(ing|ed)$/, '').replace(/s$/, ''), e = w.replace(/es$/, ''); return [...new Set([b, e, `${b}e`, b.replace(/(.)\1$/, '$1')])].filter((x) => x.length > 2 && x !== w); };
// Every word typed starts some word of the row; titles first.
export function find(s, q) {
  const ws = norm(q).split(' ').filter((x) => x && !FILLER.has(x)); if (!ws.length) return null;
  const has = (t, w) => norm(t).split(' ').some((x) => x.startsWith(w) || (x.length > 4 && w.startsWith(x)) || stems(w).includes(x)), all = rows(s).flatMap(([, l]) => l);
  const hit = all.map((r) => ({ r, n: ws.every((w) => has(r.t, w)) ? 3 : ws.every((w) => has(`${r.t} ${r.s}`, w)) ? 2 : ws.every((w) => has(`${r.t} ${r.s} ${r.w}`, w)) ? 1 : 0 })).filter((x) => x.n);
  return hit.sort((a, b) => b.n - a.n).map((x) => x.r);
}
const FILLER = new Set('a an the my i to of in on for and or is it do how where can what see show find go get me does mean am are with from at be not isnt doesnt wont has have'.split(' '));
const CHEV = '<svg class="chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 5 7 9.5 11.5 5"/></svg>';
const row = (r) => `<button class="lrow" data-ez="${r.k}"><div><b>${esc(r.t)}</b><span${r.ok === false ? ' class="ez-no"' : ''}>${esc(r.s)}</span></div>${CHEV}</button>`;
let state = null, open = null;
export function renderMenu(root, s, onOpen) {
  state = s; open = onOpen;
  if (!root.querySelector('#menu-q')) {
    root.innerHTML = '<h2 class="ez-t">Menu</h2><label class="ez-find"><span class="ez-vh">Find something</span><input id="menu-q" type="search" placeholder="Find something" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></label><div id="menu-l"></div>';
    root.querySelector('#menu-q').addEventListener('input', () => draw(root));
    root.querySelector('#menu-q').addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; e.preventDefault(); e.target.blur(); const b = e.target.value.trim() && root.querySelector('#menu-l [data-ez]'); if (b) open(b.dataset.ez); });      // (the keyboard's Search key: the first one)
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-ez]'); if (b) open(b.dataset.ez); });
  }
  draw(root);
}
export function clearFind(root) { const q = root.querySelector('#menu-q'); if (q) q.value = ''; }
function draw(root) {
  const hit = find(state, root.querySelector('#menu-q').value), l = root.querySelector('#menu-l');
  l.innerHTML = hit ? (hit.length ? `<div class="ez-g">${hit.map(row).join('')}</div>` : '<p class="ez-none">Nothing by that name. Try another word, like sleep, skip or Strava.</p>')
    : rows(state).map(([g, x]) => `<h3>${esc(g)}</h3><div class="ez-g">${x.map(row).join('')}</div>`).join('');
}

// ---------------------------------------------------------------- the words
const WORDS = [
  ['Readiness', '0 to 100, new each morning from last night’s sleep and your resting heart rate. 75 and up: go hard. 55 to 74: a normal day. Under 55: take it easier.'],
  ['Strain', '0 to 21: what the whole day took out of you, workouts and moving about. Forge sets a target each day. Reach it and you’ve done enough.'],
  ['Effort', '1 to 10: how hard a workout felt. 1 is barely moving, 5 is some work, 10 is everything you have.'],
  ['Easy', 'You could hold a conversation the whole way.'],
  ['Hard', 'Short hard parts with easy breaks between them. One hard day for each kind of cardio is plenty.'],
  ['Target pace', 'How fast to run outside, in minutes a mile. It comes from your own runs and heart rate and is on every run outside. Start at the slow end.'],
  ['Long', 'Easy, only longer. It builds how far you can go.'],
  ['Push, Pull, Legs', 'Push is chest, shoulders and triceps. Pull is back and biceps. Legs is legs and glutes.'],
  ['Missed', 'A workout you didn’t get to. Forge moves it to a free day when one fits. There’s nothing to catch up on.'],
  ['Fitness', 'Goes up slowly when you train most weeks, and down when you don’t.'],
];
export const wordsHtml = () => `<h2>What the words mean</h2>${WORDS.map(([a, b]) => `<div class="ez-w"><b>${esc(a)}</b><p>${esc(b)}</p></div>`).join('')}<div class="btnrow"><button class="btn ghost" data-close>Close</button></div>`;

// ---------------------------------------------------------------- readiness without last night
// The newest day that has a score, when today has none: { score, status, date }.
export const lastScore = (days) => [...(days || [])].filter((d) => d?.score != null).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
export const lastNight = (days) => [...(days || [])].filter((d) => d?.sleep != null || d?.rhr != null).map((d) => d.date).sort().at(-1) || null;
