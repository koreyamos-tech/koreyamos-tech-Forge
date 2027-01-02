// The screens for someone's own mix (js/mix.js): setting it up, what to do for a class or a run with another watch, saved Peloton
// classes, and the week on the plan page. Everything about Korey's own plan stays where it was.
import * as M from './mix.js';
import * as P from './plan.js';
import * as G from './gaps.js';
import * as FT from './fitness.js';

let H;                       // helpers from main.js
export function init(h) { H = h; }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], CARDIO_NAME = { run: 'Running', bike: 'Cycling', row: 'Rowing', swim: 'Swimming' };
const FOCUS = { strength: 'Strength', cardio: 'Cardio', both: 'Both' };
export const mixNow = () => { const p = H.plan(); return M.isMix(p) ? p.mix : null; };
export const isEff = M.isEff;

// Longest run of the last 30 days, minutes: 0 = trained, but no run; null = nothing to go by.
function longestRun() { const D = 864e5, now = Date.now(), l = H.acts().filter((a) => a.startedAt <= now && now - a.startedAt < 30 * D), runs = l.filter((a) => a.sport === 'run' && (a.summary?.secs || 0) >= 600); return runs.length ? Math.round(Math.max(...runs.map((a) => a.summary.secs)) / 60) : l.length >= 3 ? 0 : null; }
// What the sessions are built from today: how long she has been at it, and how each kind has felt.
const optsNow = () => { const m = mixNow() || H.plan().mix || {}, mon = P.mondayOf(P.iso()), week = m.since ? Math.max(0, Math.round((P.dayNum(mon) - P.dayNum(m.since)) / 7)) : 0; return { min: m.min, long: m.long, week, bias: H.bias(), longest: longestRun(), ...(M.toRace(m, P.iso()) > 0 ? { cap: M.RUN_RACES[m.race.type].cap } : {}), indoor: !!m.peloton && (m.out === false || !m.cardio?.includes('run')) }; };
export const effWorkout = (id) => M.resolve(id, optsNow());
export const loadOf = (w) => Math.round(w.steps.reduce((t, s) => { const p = s.p2 ? (s.p + s.p2) / 2 : s.p; return t + s.d * p * p; }, 0) / 36);
const paceNow = () => M.paces(H.acts(), { hrMax: H.hr().max });
const outside = (w, m) => w.sport === 'run' && (!m?.peloton || (w.eff.level === 'long' && m.out !== false));
const MACHINE = { run: 'Tread', bike: 'Bike', row: 'Row' };
const placeOf = (w, m) => (outside(w, m) ? 'Outside' : m?.peloton && MACHINE[w.sport] ? `Peloton ${MACHINE[w.sport]}` : { run: 'Run', bike: 'Bike', row: 'Rower', swim: 'Pool' }[w.sport]);
const effortTxt = (w) => `effort ${w.eff.rpe.join(' to ')} of 10`, hardTxt = (w) => (w.eff.level === 'hard' ? 'hard' : 'easy');
// A workout's name inside a sentence ("HIIT row" keeps its capitals).
const inText = (n) => (/^[A-Z]{2}/.test(n) ? n : n.toLowerCase());
export const infoOf = (w) => { const m = mixNow(); return { kind: `${placeOf(w, m)}, ${hardTxt(w)}`, name: w.name, meta: `${w.minutes} min, ${effortTxt(w)}`, why: w.why }; };
// Its target pace, on Today already (a run outside only).
const outPace = (w, m) => { const p = outside(w, m) && paceNow(), t = p && M.runTargets(w.eff.level, { type: w.eff.type, pace: p, reps: w.eff.reps })[0]; return t ? ` ${t}.` : ''; };
// … and short, on the line itself.
const paceShort = (w, m) => { const p = outside(w, m) && paceNow(), k = w.eff.level === 'long' ? 'long' : w.eff.type === 'tempo' ? 'tempo' : w.eff.level === 'hard' && w.eff.type !== 'hills' ? 'fast' : 'easy'; return !p ? '' : w.eff.type === 'hills' ? '' : w.eff.type === 'recovery' ? `, ${M.clock(p.easy[1])} a mile or slower` : `, ${k === 'tempo' || k === 'fast' ? `hard part${w.eff.reps === 1 ? '' : 's'} ` : ''}${M.clock(p[k][0])} to ${M.clock(p[k][1])} a mile`; };
// One of Today's lines.
export function slotOf(item, r) {
  const w = H.workout(r.ref || item.ref); if (!w) return null; const m = mixNow();
  return { legs: false, min: w.minutes, name: w.name, kind: `${placeOf(w, m)}, ${hardTxt(w)}${paceShort(w, m)}`.replace(', hard, hard', ', hard'), meta: `${w.desc} ${effortTxt(w).replace(/^e/, 'E')}.${outPace(w, m)}`, why: r.why || (item.taper ? taperWhy(item) : w.why), pic: H.graph(w, 72), go: outside(w, m) ? 'See the run' : m?.peloton && MACHINE[w.sport] ? 'Find the class' : 'See what to do', btn: `data-today-eff="${H.esc(item.id)}"` };
}
// Tired today: a hard one becomes an easy one, the same length.
export function todayRef(item, tired) {
  const w = H.workout(item.ref); if (!w) return { ref: item.ref, why: '' };
  if (tired && w.eff.level === 'hard') return { ref: `eff:${w.sport}:easy:${w.minutes}:recovery`, why: 'You’re not recovered today, so this one is easy. The hard one will be there next time.', eased: true };
  return { ref: item.ref, why: w.why };
}

// ---------------------------------------------------------------- a race in the week
export const raceNow = () => M.raceOf(mixNow());
export const raceSoon = () => { const d = raceNow() && M.toRace(mixNow(), P.iso()); return d > 0 && d <= 7; };
export const raceTitle = (r) => r.name || M.RUN_RACES[r.type].label;
const taperWhy = (item) => { const d = M.toRace(mixNow(), item.date), n = raceTitle(raceNow()); return d < 0 ? `Easy after your ${H.esc(n)}. Your legs are still paying it back.` : item.quality ? `Short and quick, so your legs are awake for the ${H.esc(n)} without getting tired.` : `Shorter on purpose: fresh legs for the ${H.esc(n)}.`; };
const mi = (x) => (x / 1609.344).toFixed(1).replace(/\.0$/, ''), hm = (s) => { const x = Math.round(s / 60); return x >= 60 ? `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}` : `${x} min`; };
const inDays = (d) => (d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d < 0 ? `${-d} ${d === -1 ? 'day' : 'days'} ago` : `In ${d} days`);
const readySaid = (p) => (p >= 85 ? 'You’re ready' : p >= 65 ? 'Nearly there' : p >= 40 ? 'You’ll get round it. Start slower than feels right' : 'Not much running yet. Plan on running and walking');
// ---------------------------------------------------------------- the gaps (js/gaps.js)
const counted = () => ({ mix: mixNow(), acts: H.acts(), lifts: H.lifts(), other: H.other(), max: H.hr().max, score: H.score() });
const fours = () => G.four(counted(), P.iso());
// Counted over four weeks: whole runs and days, not 0.8 a week.
const GAP = { long: 'Longest run', often: 'Runs', engine: 'Cardio', strong: 'Strength days' };
const one = (x) => (Math.round(x * 10) / 10).toString(), nameOf = (p) => (p.k === 'long' && p.kind && p.kind !== 'run' ? `Longest ${M.SPORT_NAME[p.kind].toLowerCase()}` : GAP[p.k]);
const haveOf = (p) => (p.unit === 'm' ? `${mi(p.have)} of ${mi(p.want)} mi` : p.unit === 'min' ? `${Math.round(p.have)} of ${p.want} min` : p.k === 'engine' ? `${one(p.have / 15)} of ${one(p.want / 15)} hours` : `${Math.round(p.have * 4)} of ${p.want * 4}`);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`), ASKS = { '5k': 'A 5K', '10k': 'A 10K', half: 'A half marathon', marathon: 'A marathon' };
// The gap in a plain sentence: what the last four weeks were, what it takes.
function gapSaid(p, x) {
  const who = x.race ? `${ASKS[x.race.type]} asks for` : 'Your plan has', n = Math.round(p.have * 4), kind = p.kind || 'run', K = M.SPORT_NAME[kind].toLowerCase();
  if (p.k === 'long') return p.have ? `Your longest ${K} in 4 weeks was ${p.unit === 'm' ? `${mi(p.have)} miles` : `${Math.round(p.have)} minutes`}. ${who} about ${p.unit === 'm' ? mi(p.want) : p.want}.` : `No ${K} in the last 4 weeks. ${who} one of about ${p.unit === 'm' ? `${mi(p.want)} miles` : `${p.want} minutes`}.`;
  if (p.k === 'often') return n ? `You ran ${times(n)} in the last 4 weeks. ${who} ${p.want} a week.` : `You haven’t run in 4 weeks. ${who} ${p.want} a week.`;
  if (p.k === 'engine') return `You do about ${Math.round(p.have)} minutes of cardio a week, everything together. ${who} ${p.want}.`;
  return `${n ? `Strength on ${n} ${n === 1 ? 'day' : 'days'}` : 'No strength'} in the last 4 weeks. ${x.race ? `${times(p.want).replace(/^./, (c) => c.toUpperCase())} a week makes running easier.` : `${who} ${p.want} a week.`}`;
}
const dayTxt = (d) => (d === P.iso() ? 'today' : d === P.addDays(P.iso(), 1) ? 'tomorrow' : P.parse(d).toLocaleDateString([], P.dayNum(d) - P.dayNum(P.iso()) > 6 ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'long' }));
const whatOf = (y) => { const str = y.kind === 'gym' || y.kind === 'tonal', w = str ? null : H.workout(y.ref); return str ? { name: `${P.sessionName(y)} workout`, sport: 'strength', min: 40 } : w ? { name: `${w.minutes} min ${inText(w.name)}`, sport: w.sport, min: w.minutes } : null; };
// The one thing to do about it: the next workout in the plan that works on the gap, and what doing it is worth.
function gapDo(p, x) {
  const today = P.iso(), d = x.race ? M.toRace(mixNow(), today) : null, l = H.coming(), y = l.find((z) => G.helpsWith(z, p.k)), w = y && whatOf(y), next = l[0], nw = next && whatOf(next);
  if (d === 1) return 'The race is tomorrow. Nothing more to do today: eat, drink, sleep.';
  if (d != null && d <= 7) return `Race week. Rest does more than training now, so don’t cram.${nw ? (next.date === today ? ` Just do today’s ${H.esc(nw.name)}.` : ` Next is ${dayTxt(next.date)}: ${H.esc(nw.name)}.`) : ''}`;
  if (H.didToday().some((z) => G.helpsWith(z, p.k))) return `You worked on it today. ${w ? `Next one: ${dayTxt(y.date)}, ${H.esc(w.name)}.` : 'Good.'}`;
  if (!w) return 'Add one: tap Do something else further down.';
  const to = G.withOne(counted(), today, w), up = p.k === 'often' || p.k === 'strong' ? ` That makes ${Math.round(p.have * 4) + 1} of ${p.want * 4}.` : to > x.pct ? ` It takes you from ${x.pct}% to ${to}%.` : '';
  return y.date === today ? `Do today’s ${H.esc(w.name)}.${up}` : `Your next chance is ${dayTxt(y.date)}: ${H.esc(w.name)}. Don’t skip it.`;
}
// Which part of strength is behind, in a sentence ('' when none is).
const PARTS = { legs: 'Legs', push: 'Push', pull: 'Pull' }, agoTxt = (d) => (d == null ? 'not in 4 weeks' : d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`);
const partSaid = (s) => (!s.days ? 'Not one strength workout in 4 weeks.' : s.behind ? `${PARTS[s.behind.g]} ${s.behind.g === 'legs' ? 'are' : 'is'} furthest behind: ${s.behind.days == null ? 'not once in 4 weeks' : `last trained ${s.behind.days} days ago`}.` : s.low ? `Tonal scores your ${s.low.k === 'core' ? 'core' : `${s.low.k} body`} lowest: ${s.low.v}.` : '');
// Strength is the weakest of the four: on a day with a run or a ride too it goes first (upper body only, not in race week).
export const liftFirst = () => { if (!mixNow() || raceSoon()) return false; const x = fours(); return x.gap?.k === 'strong'; };
const bar = (p) => `<i><u style="width:${Math.round(p.f * 100)}%"></u></i>`;
const gapRows = (l) => `<div class="gp n${l.length}">${l.map((p) => `<div class="gp-l"><span>${nameOf(p)}</span><b>${haveOf(p)}</b>${bar(p)}</div>`).join('')}</div>`;
// The biggest one with its number, what to do about it, and the others small under it. In race week it's too late to work on them: all four small.
function gapPart(x, d) {
  const p = x.gap, late = d != null && d >= 0 && d <= 7, slow = x.idle >= 3 && !late ? `<div class="gp-idle">${x.idle} days since your last workout.</div>` : '';
  if (!p) return `<div class="gp-h"><b>No gaps right now</b></div>${slow}<p class="gp-s">${x.race ? 'You’ve done what it asks for. Keep going, and don’t add more.' : 'You’re doing the plan. Keep it up.'}</p>${gapRows(x.parts)}`;
  if (late) return `<p class="gp-do">${gapDo(p, x)}</p>${gapRows(x.parts)}`;
  return `<div class="gp-h"><span>Your biggest gap, last 4 weeks</span><div><b>${nameOf(p)}</b><b>${haveOf(p)}</b></div>${bar(p)}</div>${slow}${p.k === 'strong' && partSaid(x.str) ? `<p class="gp-s">${partSaid(x.str)}</p>` : ''}<p class="gp-do">${gapDo(p, x)}</p>${gapRows(x.parts.filter((y) => y !== p))}`;
}
// ---------------------------------------------------------------- the fitness meter (js/fitness.js)
const fitNow = () => { if (!mixNow()) return H.hisFit(); const f = FT.fitness(H.work(), P.iso(), Date.now(), H.fitBase()); if (f) H.keepFit(f.base); return f; };
const hmin = (m) => { const x = m < 60 ? Math.round(m) : 5 * Math.round(m / 5), h = Math.floor(x / 60), r = x % 60; return h ? `${h} h${r ? ` ${r} min` : ''}` : `${x} min`; }, about = (m) => hmin(Math.max(10, 5 * Math.round(m / 5)));
const wk = (n) => `${n} workout${n === 1 ? '' : 's'}`, KIND = { up: 'Going up', down: 'Going down', level: 'Holding steady' };
// The next four in the plan within a week, with what each is worth. (Strength first today: then it's first here too.)
function nextUp() { if (!mixNow()) return H.hisNext(); const t = P.iso(), up = liftFirst(), rank = (y) => (up && y.date === t && (y.kind === 'gym' || y.kind === 'tonal') ? 0 : y.date === t ? 1 : 2), l = H.coming(); return [...l.filter((y) => rank(y) < 2).sort((a, b) => rank(a) - rank(b)), ...l.filter((y) => rank(y) === 2)].filter((y) => P.dayNum(y.date) - P.dayNum(P.iso()) <= 6).map((y) => { const a = H.ahead(y), w = whatOf(a.ref ? { ...y, ref: a.ref } : y); return w && a.load > 0 ? { d: y.date, name: w.name, load: a.load, item: y } : null; }).filter(Boolean).slice(0, 4); }
// Why it moved, in hers against what holding takes.
function whySaid(f) {
  const w = f.week, hold = `It takes about ${about(w.hold)} to hold your level.`;
  if (!w.n) return `No workout in ${w.idle} days. It takes about ${about(w.hold)} a week to hold your level.`;
  const did = `${wk(w.n)} in 7 days, ${hmin(w.min)}.`;
  if (f.kind === 'up') return w.harder ? `${did} You went harder than usual, and that counts for more.` : w.hold < 20 ? `${did} That’s more than before.` : `${did} ${hold}`;
  if (f.kind === 'down') return `${did} ${w.easier ? 'They were easier than usual, and that counts for less.' : hold}`;
  return `${did} That’s about what it takes to hold your level.`;
}
const capit = (s) => s.replace(/^./, (c) => c.toUpperCase());
const soon = () => (mixNow() ? raceSoon() : H.hisRace());
// What raises it: the next workouts, where they take it, and where skipping them does.
function raiseSaid(f, l, a) {
  if (soon()) return 'Race week. Let it dip a little: fresh legs beat a high number.';
  const off = f && Math.max(1, Math.round(f.score * 0.024));
  // (Something planned on a run-down day is an easy day in the words, never a rest day: the button to start it is right there.)
  if (f && H.low()) return l[0]?.d === P.iso() ? `You’re run down, so keep today easy or skip it. A day off only costs about ${off}.` : `Rest first. You’re run down today, and a day off costs about ${off}.`;
  const r = raceNow(), gone = r ? -M.toRace(mixNow(), P.iso()) : 0, easy = r && M.RUN_RACES[r.type].easy; if (gone > 0 && gone <= easy) return `Nothing yet. Easy days until ${dayTxt(P.addDays(r.date, easy + 1))}: your legs need them. Then it climbs again.`;
  if (!l.length) return mixNow() ? 'Nothing planned this week. Add a workout: tap Do something else further down.' : 'Nothing planned this week. Add something under Plan.';
  const t = l[0], first = t.d === P.iso() ? `Do today’s ${H.esc(t.name)}` : `Do ${dayTxt(t.d)}’s ${H.esc(t.name)}`, rest = l.length - 1, by = a.end === P.iso() ? 'tonight' : a.end === P.addDays(P.iso(), 1) ? 'tomorrow' : dayTxt(a.end);
  const s = f ? f.score : 0, go = a.to > s ? `you’re at ${a.to} ${by === 'tonight' || by === 'tomorrow' ? by : `by ${by}`}` : a.to === s ? `you hold ${a.to}` : `it only slips to ${a.to}`;
  return `${first}${rest ? ` and the ${rest === 1 ? 'one' : rest} after it` : ''}, and ${go}.${f && a.skip < Math.min(s, a.to) ? ` Skip ${rest ? 'them' : 'it'} and it drops to ${a.skip}.` : ''}`;
}
// Half a dial of ticks, lit up to where it stands; the small mark outside it is last week.
function dial(f) {
  const top = f?.scale === 1 ? Math.max(100, 20 * Math.ceil((f.score + 10) / 20)) : 100, N = 60, s = f ? (100 * f.score) / top : 0, was = f ? (100 * f.was) / top : 0, cx = 160, cy = 154, pt = (x, r) => { const a = Math.PI * (1 - x / 100); return [cx + r * Math.cos(a), cy - r * Math.sin(a)].map((v) => v.toFixed(1)).join(' '); };
  const tick = (k) => { const x = (100 * k) / N, big = k % 12 === 0; return `<path class="${x <= s && s ? 'on' : ''}" d="M${pt(x, big ? 116 : 122)}L${pt(x, 142)}"/>`; };
  return `<svg viewBox="0 0 320 164" aria-hidden="true">${Array.from({ length: N + 1 }, (_, k) => tick(k)).join('')}${f && f.was !== f.score ? `<path class="was" d="M${pt(was, 147)}L${pt(was, 156)}"/>` : ''}</svg>`;
}
const ARROW = { up: 'M8 13V3M3.5 7.5 8 3l4.5 4.5', down: 'M8 3v10M3.5 8.5 8 13l4.5-4.5', level: 'M3 8h10M8.5 3.5 13 8l-4.5 4.5' };
const trend = (f) => `<div class="fm-t ${f.kind}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ARROW[f.kind]}"/></svg><b>${KIND[f.kind]}</b>${f.d7 ? `<span>${Math.abs(f.d7)} since last week</span>` : ''}</div>`;
const shortDay = (d) => P.parse(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
// One line to be proud of, or the next thing in reach.
const four = (f) => (f.d28 >= 3 ? `Up ${f.d28} in 4 weeks` : '');
const lineOf = (f) => (f.high ? 'Your highest in 6 weeks' : f.kind === 'down' && soon() ? '' : f.scars?.under && !soon() && f.kind !== 'up' && f.score <= f.scars.under + 1 ? (f.score < f.scars.under ? 'The alpha is about to lose a scar' : `The alpha loses a scar under ${f.scars.under}`) : f.kind === 'down' ? 'A few workouts turn it around' : f.scale === 1 ? (f.scars?.next && !soon() && f.scars.next - f.score <= 3 ? (f.scars.next > f.score ? `Next scar at ${f.scars.next}` : 'Hold this a few days for the next scar') : four(f)) : f.next && f.next.n <= 6 ? `${f.next.n} more to “${f.next.name}”` : four(f) || f.level);
function meter() {
  const f = fitNow(), l = nextUp(), a = l.length ? FT.ahead(f || { today: P.iso(), end: 0, cur: 0 }, l) : null;
  return `<button class="fm" data-fit aria-label="Your fitness: ${f ? `${f.score}${f.scale === 1 ? '' : ' of 100'}, ${KIND[f.kind].toLowerCase()}` : 'no workouts yet'}. Open the details"><span class="fm-d">${dial(f)}<span>Fitness</span><b>${f ? f.score : '–'}</b></span>${f ? `${trend(f)}${lineOf(f) ? `<span class="fm-l">${lineOf(f)}</span>` : ''}` : '<span class="fm-l">It starts with your first workout.</span>'}</button>
    ${f ? `<div class="fm-w"><span>Why</span><p>${whySaid(f)}</p></div>` : ''}<div class="fm-w do"><span>${soon() ? 'This week' : 'To raise it'}</span><p>${raiseSaid(f, l, a)}</p></div>`;
}
export const hisMeter = () => { const f = fitNow(); return f ? meter() : ''; };
// What the scars stand for.
function scarPart(s, f) {
  const from = `${Math.round(s.from)} on ${shortDay(s.at)}`;
  return `<div class="fm-h">The alpha’s scars</div><p class="desc">${s.n ? `${s.n} of ${FT.SCARS}. ` : 'None yet. '}He gets stronger and weaker with you: a scar for every ${FT.SCAR}% your fitness goes up from ${from}, and it goes again when your fitness drops. Your average over a week counts. ${s.next ? `Next one at ${s.next}.` : 'He has them all.'}${!s.n ? '' : s.race ? ' Resting for a race, and the week after it, costs him none.' : s.under ? ` He loses one under ${s.under}.` : ''}</p>`;
}
// Tapped: six weeks as a line, what counted, what each coming workout brings, and how it works.
export function fitSheet() {
  const f = fitNow(), l = nextUp(), a = l.length ? FT.ahead(f || { today: P.iso(), end: 0, cur: 0 }, l) : null, row = (x, n, v) => `<div class="fm-r"><span>${x}</span><span>${n}</span><b>${v}</b></div>`, dd = (d) => (d === P.iso() ? 'Today' : P.parse(d).toLocaleDateString([], { weekday: 'short' })), pts = (v) => (v >= 0.5 ? `+${Math.round(v)}` : 'a little');
  let line = '';
  if (f && f.series.length > 10) {
    const s = f.series.slice(-42), lo = Math.max(0, Math.min(...s.map((x) => x.v)) - 4), hi = Math.max(...s.map((x) => x.v)) + 4, X = (k) => (6 + (308 * k) / (s.length - 1)).toFixed(1), Y = (v) => (104 - (96 * (v - lo)) / (hi - lo)).toFixed(1), e = s.at(-1);
    line = `<div class="fm-h">Last 6 weeks</div><svg class="fm-c" viewBox="0 0 320 112" role="img" aria-label="From ${Math.round(s[0].v)} to ${f.score} in 6 weeks"><path d="M${s.map((x, k) => `${X(k)} ${Y(x.v)}`).join('L')}"/><circle cx="${X(s.length - 1)}" cy="${Y(e.v)}" r="5"/></svg><div class="fm-x"><span>${shortDay(s[0].d)}: ${Math.round(s[0].v)}</span><span>${e.d === P.iso() ? 'Today' : 'Now'}: ${f.score}</span></div>`;
  }
  H.sheet(`<h2>Your fitness${f ? `: ${f.score}` : ''}</h2>${f ? `${trend(f)}<p class="desc">${whySaid(f)}</p>` : '<p class="desc">It starts with your first workout.</p>'}${line}
    ${f && f.week.n ? `<div class="fm-h">What counted, last 7 days</div>${f.week.list.map((w) => row(dd(w.d), `${H.esc(w.name || capit(w.sport))}<i>${hmin(w.min)}</i>`, pts(w.pts))).join('')}` : ''}
    <div class="fm-h">${soon() ? 'This week' : 'What raises it'}</div><p class="desc">${raiseSaid(f, l, a)}</p>${l.map((y, k) => row(dd(y.d), H.esc(capit(y.name)), a.pts[k] > 0 ? `+${a.pts[k]}` : 'a little')).join('')}
    ${f && f.d7 >= 7 ? '<p class="desc">That’s a fast climb. Don’t add more this week, your body needs time to catch up.</p>' : `<p class="desc">Longer and harder workouts raise it more. ${f ? `A day off costs about ${Math.max(1, Math.round(f.score * 0.024))}, so rest when you’re tired.` : ''} A whole week off costs about a sixth of it.</p>`}
    ${f?.scars ? scarPart(f.scars, f) : ''}
    <details class="fm-how"><summary class="fc-title">How it works${H.chev}</summary><p class="fine">Everything counts: runs, rides, rows, Tonal, classes and brisk walks, by how long and how hard they were. The newest weeks count most.</p>${f ? `<p class="fine">${fromSaid(f)}</p>` : ''}${f?.scale === 1 ? '<p class="fine">It’s the Fitness you see in History, Progress and the race forecast.</p>' : `<p class="fine">${FT.LEVELS.map(([n, x]) => `${n} ${x}`).join(', ')}. About two and a half hours of real training a week, kept up, gets you to 40.</p>`}<p class="fine">It’s worked out from your training. It isn’t a lab test, so watch where it’s going more than the number.</p></details>
    <div class="btnrow"><button class="btn" data-close>Done</button></div>`);
}
// Where it started from, for who wonders.
function fromSaid(f) {
  const c = f.since.cardio;
  return c && P.dayNum(P.iso()) - P.dayNum(c) < 42 ? `Forge knows your cardio since ${shortDay(c)}. It takes what came before to be about the same, and gets more exact with every workout.` : 'It started from your own history, so there’s nothing to wait for.';
}
// The race (or the plan) and the biggest gap in two short rows under the meter: all four, and what to do about them, are on the plan page.
function shortGap(x, d) {
  const r = raceNow(), row = (a, b, f) => `<div class="fr"><span>${a}</span><b>${b}</b><i><u style="width:${Math.max(2, Math.round(100 * f))}%"></u></i></div>`, p = x.gap, late = d != null && d >= 0 && d <= 7;
  const top = x.race ? row(`${H.esc(raceTitle(r))}, ${inDays(d).replace(/^./, (c) => c.toLowerCase())}`, `${x.pct}% ready`, x.pct / 100) : row('Your plan, last 4 weeks', `${x.pct}% done`, x.pct / 100);
  if (late) return `${top}<p class="fr-s">${gapDo(p || x.parts[0], x)}</p>`;
  if (!p) return `${top}<p class="fr-s">No gaps right now. ${x.race ? 'Keep going, and don’t add more.' : 'Keep it up.'}</p>`;
  const y = H.coming().find((z) => G.helpsWith(z, p.k)), w = y && whatOf(y), more = p.k === 'often' || p.k === 'strong', did = H.didToday().some((z) => G.helpsWith(z, p.k));
  const say = did ? 'You worked on it today.' : !w ? '' : `${y.date === P.iso() ? 'Today’s' : `${capit(dayTxt(y.date))}’s`} ${H.esc(w.name)} ${more ? `makes ${Math.round(p.have * 4) + 1} of ${p.want * 4}` : 'works on it'}.`, part = p.k === 'strong' ? partSaid(x.str) : '';
  return `${top}${row(`Biggest gap: ${nameOf(p).toLowerCase()}`, haveOf(p), p.f)}${part || say ? `<p class="fr-s">${[part, say].filter(Boolean).join(' ')}</p>` : ''}`;
}
// On Today, above the workout: how fit, which way it's going, why and what raises it; then the race and the biggest gap.
export function homeTop() {
  const m = mixNow(); if (!m) return ''; const r = raceNow(), d = r ? M.toRace(m, P.iso()) : null; if (d === 0) return '';      // (race day: the workout's place says it all)
  const x = fours();
  if (r && d < 0 && -d <= M.RUN_RACES[r.type].easy) return `${meter()}<div class="rd-t fr-d"><b>${H.esc(raceTitle(r))}</b><span>Done</span></div>`;
  return `${meter()}${x.any || x.race ? shortGap(x, d) : ''}`;
}
export function raceDay() {
  const r = raceNow(), x = fours(), R = M.RUN_RACES[r.type], pace = x.time ? M.clock(x.time[1] / (R.m / 1609.344)) : '';
  return `<div class="slot plain"><span class="sl-n">★</span><span><span class="name">${H.esc(raceTitle(r))}</span><span class="kind">Race day. Nothing else is planned.</span></span></div>
    <div class="note">Walk and jog for 10 minutes first. ${pace ? `Start at about ${pace} a mile, even if it feels too easy.` : 'Start slower than feels right.'} After halfway, speed up if you can. Have fun.</div>`;
}
// On the plan page: strength taken apart, and without a race the four gaps too (with one they're on the race's card).
function standCard(on) {
  const m = mixNow(), x = fours(), s = x.str, l = H.scores(), first = l[0], up = first && s.overall ? s.overall - first.overall : 0, row = (a, b) => `<div class="rd-l"><span>${a}</span><b>${b}</b></div>`; if (!x.any || (on && !s.since.length && !s.overall)) return '';
  const day = (d) => P.parse(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `<div class="card" id="own-stand">${on ? '' : `<div class="rd-t"><b>Where you stand</b></div>${x.gap ? `<p class="gp-s">${gapSaid(x.gap, x)}</p>` : ''}${gapPart(x, null)}`}
    ${s.since.length || s.overall ? `<div class="gp-h2">Strength, part by part</div>${partSaid(s) && x.gap?.k !== 'strong' ? `<p class="gp-s">${partSaid(s)}</p>` : ''}${s.since.map((y) => row(PARTS[y.g], agoTxt(y.days).replace(/^./, (c) => c.toUpperCase()))).join('')}${s.overall ? row('Tonal strength score', `${s.overall}${up ? `, ${up > 0 ? 'up' : 'down'} ${Math.abs(up)} since ${day(first.at)}` : ''}`) : ''}${s.reg.length ? row('Upper, lower, core', ['upper', 'lower', 'core'].map((k) => s.reg.find((r) => r.k === k)?.v ?? '–').join(', ')) : ''}` : ''}</div>`;
}
// On the plan page: the same with the numbers behind it, and the form to set, change or remove it.
export function raceCards() {
  const m = mixNow(), r = raceNow(), d = r ? M.toRace(m, P.iso()) : null, on = r && d >= 0, x = on ? fours() : null, R = on ? M.RUN_RACES[r.type] : null, t = P.iso(), row = (a, b) => `<div class="rd-l"><span>${a}</span><b>${b}</b></div>`;
  return `${on ? `<div class="card" id="own-ready"><div class="rd-t"><b>${H.esc(raceTitle(r))}</b><span>${inDays(d)}</span></div><p class="fine">${R.label === raceTitle(r) ? '' : `${R.label}, `}${P.parse(r.date).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      ${d ? `<div class="rd-r"><b>${x.pct}%</b><div><span>ready. ${readySaid(x.pct)}</span><div class="rd-bar"><i style="width:${Math.max(3, x.pct)}%"></i></div></div></div>
      ${x.gap && d > 7 ? `<p class="gp-s">${gapSaid(x.gap, x)}</p>` : ''}${gapPart(x, d)}` : ''}${x.time ? row('Your runs point to about', `${hm(x.time[0])} to ${hm(x.time[1])}`) + row('Start at about', `${M.clock(x.time[1] / (R.m / 1609.344))} a mile`) : ''}
      <p class="fine">Everything you do in 4 weeks counts for what it builds. Runs get your legs ready for the distance. Runs, rides, rows, classes and brisk walks all build your engine, minute for minute. Strength makes running easier. The last week gets lighter by itself.</p></div>` : ''}${standCard(on)}
    <details class="card" id="own-race" ${on ? '' : 'open'}><summary class="fc-title">${on ? 'Change your race' : 'Train for a race'}${H.chev}</summary><p class="fine">Your week stays yours. Forge only changes the days around the race.</p>
      <div class="chips wrap" id="or-type">${Object.entries(M.RUN_RACES).map(([k, y]) => `<button class="chip ${(on ? r.type : '10k') === k ? 'on' : ''}" data-rt="${k}" aria-pressed="${(on ? r.type : '10k') === k}">${y.label}</button>`).join('')}</div>
      <label class="field"><span>Date</span><input id="or-date" type="date" min="${t}" value="${on ? r.date : ''}"></label><label class="field"><span>Name, if you like</span><input id="or-name" maxlength="40" value="${on ? H.esc(r.name || '') : ''}" placeholder="New Year 10K"></label>
      <div class="btnrow"><button class="btn primary" id="or-save">Save</button>${on ? '<button class="btn ghost" id="or-off">Remove</button>' : ''}</div></details>`;
}
export function bindRace(root) {
  const f = root.querySelector('#own-race'); if (!f) return; let type = f.querySelector('.chip.on').dataset.rt;
  f.querySelector('#or-type').onclick = (e) => { const b = e.target.closest('[data-rt]'); if (!b) return; type = b.dataset.rt; f.querySelectorAll('[data-rt]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); };
  f.querySelector('#or-save').onclick = () => { const date = f.querySelector('#or-date').value; if (!date || date < P.iso()) { H.toast(date ? 'That day has passed' : 'Pick the date first'); return; } H.setRace({ type, date, name: f.querySelector('#or-name').value.trim() }); };
  f.querySelector('#or-off')?.addEventListener('click', () => H.setRace(null));
}

// ---------------------------------------------------------------- the workout
const classes = () => (H.cyc().classes ||= []);
const near = (x) => M.CLASS_MIN.reduce((k, c) => (Math.abs(c - x) < Math.abs(k - x) ? c : k));      // (a class length)
const lastTxt = (c) => (c.last ? `last picked ${P.parse(P.iso(new Date(c.last))).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : 'not picked yet');
export function effSheet(item, why = '') {
  let w = H.workout(item.useRef || item.ref); if (!w) return;
  const m = mixNow(), pel = !!m?.peloton && !!MACHINE[w.sport]; let out = outside(w, m);
  const key = 'd' + Date.now(), hb = H.hr(), T = M.TYPES[w.sport] || {}, kinds = w.eff.level === 'long' ? [] : Object.entries(T).filter(([, x]) => x.lv === w.eff.level && w.minutes <= (x.max || 999));
  const pick = () => M.classFor(classes(), { sport: w.sport, level: w.eff.level, min: w.minutes, type: w.eff.type });
  const draw = (root) => {
    const k = T[w.eff.type], L = k ? k.n : '', c = pel && !out ? pick() : null, ck = c && M.typeIn(w.sport, `${c.title || ''} ${c.url || ''}`), other = ck && w.eff.type && ck !== w.eff.type, t = w.sport === 'run' && out ? M.runTargets(w.eff.level, { type: w.eff.type, hrMax: hb.max, about: hb.about, pace: paceNow(), reps: w.eff.reps }) : [], pc = t.length ? paceNow() : null;
    const [wu] = w.steps, cd = w.steps.at(-1), mins = (d) => { const x = Math.round(d / 30) / 2; return `${x} min`; };
    root.innerHTML = `<h2>${H.esc(w.name)}</h2><div class="desc">${H.esc(w.desc)}</div>
      ${pel && w.sport === 'run' ? `<div class="seg small" id="eff-where" role="group" aria-label="Where"><button data-out="0" class="${out ? '' : 'on'}" aria-pressed="${!out}">Tread class</button><button data-out="1" class="${out ? 'on' : ''}" aria-pressed="${out}">Outside</button></div>` : ''}
      ${kinds.length > 1 ? `<div class="chips wrap eff-kinds" role="group" aria-label="Kind of class">${kinds.map(([id, x]) => `<button class="chip ${id === w.eff.type ? 'on' : ''}" data-kindof="${id}" aria-pressed="${id === w.eff.type}">${H.esc(x.n)}</button>`).join('')}</div>` : ''}
      ${H.graph(w, 110)}
      <p class="eff-line"><b>Effort ${w.eff.rpe.join(' to ')}</b> of 10</p>
      ${t.map((x) => `<p class="eff-line">${H.esc(x)}</p>`).join('')}${w.sport === 'run' && out ? `<p class="fine">${pc ? `The pace comes from your ${pc.out && pc.tread ? 'runs outside and on the Tread' : pc.tread ? 'Tread runs' : 'own runs'}${pc.hr ? ' and heart rate' : ''}${pc.tread && !pc.out ? ', a little slower for wind and hills' : ''}. It moves with you. If it feels too hard, slow down.` : 'Your target pace shows here after your first run.'}</p>` : ''}
      ${(out || !pel) && w.eff.level === 'hard' ? `<p class="eff-line">${w.eff.reps === 1 ? `${mins(wu.d)} easy, then ${mins(w.eff.on)} steady and hard, then ${mins(w.steps[2].d + cd.d)} easy` : `${mins(wu.d)} easy, then ${w.eff.reps} times ${mins(w.eff.on)} hard and ${mins(w.steps[2].d)} easy, then ${mins(cd.d)} easy`}</p>` : ''}
      ${pel && !out ? `${c ? `<div class="gym-l">${other ? 'One you saved, another kind' : 'One you saved'}</div><a class="card wcard eff-class" id="eff-open" href="${H.esc(c.url)}" target="_blank" rel="noopener noreferrer"><div class="name">${H.esc(c.title || w.name)}</div><div class="meta">${c.min ? `${c.min} min, ` : ''}${lastTxt(c)}. Opens in Peloton</div></a>` : ''}
        <div class="gym-l">${c ? 'Or find another' : 'What to look for'}</div><p class="eff-line">In the Peloton app: <b>${{ run: 'Running', bike: 'Cycling', row: 'Rowing' }[w.sport]}</b>, <b>${near(w.minutes)} min</b>, <b>${H.esc(L)}</b>${w.eff.level === 'long' && w.minutes - near(w.minutes) >= 5 ? `. Then ${w.minutes - near(w.minutes)} more minutes on your own, just as easy` : ''}</p>
        ${k?.also?.length ? `<p class="fine">Nothing you like? ${k.also.map(H.esc).join(' or ')} does the same job. If you can’t find it in the filters, type it in the search.</p>` : ''}
        <button class="linkbtn" id="eff-save">Save a class you like</button>` : ''}
      ${H.why(why, w.why)}
      <div class="fc-title" style="margin-top:14px">Done? How hard was it?</div><p class="fine">It comes in from Strava by itself. Tap a number here if it didn’t.</p>${H.feelButtons(key, true)}
      <div class="btnrow"><button class="btn ghost" data-close>Close</button></div>`;
  };
  H.sheet('', (root) => {
    draw(root);
    root.onclick = (e) => {
      const o = e.target.closest('[data-out]'); if (o) { out = o.dataset.out === '1'; draw(root); return; }
      const kd = e.target.closest('[data-kindof]')?.dataset.kindof; if (kd) { const nw = H.workout(`eff:${w.sport}:${w.eff.level}:${w.minutes}:${kd}`); if (nw) { w = nw; draw(root); } return; }
      if (e.target.closest('#eff-save')) { saveClassSheet({ sport: w.sport, level: w.eff.level === 'long' ? 'easy' : w.eff.level, min: w.minutes }, () => effSheet(item, why)); return; }
      if (e.target.closest('#eff-open')) { const c = pick(); if (c) { c.last = Date.now(); H.save(); } return; }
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
// Why the days are where they are, in a line each (from the studies in CLAUDE.md), only what this week really does.
function whyWeek(m, w) {
  const l = w.flat(), has = (re) => l.some((s) => re.test(s)), run = has(/^run/), other = has(/^(Q|E|L|row|swim)/), out = [];
  if (run && other) out.push('Runs stay runs. A ride or a row builds the same engine without the pounding, but only running gets your legs ready for running, so they never take the place of the long run or the quick one.');
  if (l.filter((s) => /^(runI|Q|rowQ|swimQ)$/.test(s)).length) out.push(`${l.filter((s) => /^(runI|Q|rowQ|swimQ)$/.test(s)).length === 2 ? 'Two hard cardio days, apart from each other' : 'One hard cardio day'}. The rest is easy on purpose: that is what lets the hard ones work.`);
  const turns = [has(/^runI$/) && 'intervals, hills and tempo on the run', has(/^Q$/) && 'intervals and climbs on the bike', has(/^rowQ$/) && m.min <= 30 && 'intervals and HIIT on the rower'].filter(Boolean);
  if (turns.length) out.push(`The hard ones take turns: ${turns.join(', ')}.${has(/^runI$/) ? ' Close to a race the runs get more like the race.' : ''}`);
  if (w.some((d) => d.some((s) => /^row/.test(s)) && d.includes('S:upper2'))) out.push('Rowing goes with push day, because a row already works your back and legs.');
  if (has(/^S:lower/)) out.push('Legs never come the day before a hard or a long one. Tired legs run slower for a day or two.');
  if (run && has(/^runL/)) out.push('The long run grows a little at a time, never more than 10% or 5 minutes past your longest of the last month. Bigger jumps are where injuries come from.');
  return out.length ? `<details class="mx-why"><summary>Why it looks like this${H.chev}</summary>${out.map((x) => `<p>${x}</p>`).join('')}</details>` : '';
}
export function weekCard() {
  const m = mixNow(); if (!m) return ''; const t = P.iso(), was = m.was && t <= m.was.to, to = was ? P.addDays(m.was.to, 1) : t, w = M.weekFor(m, to), race = raceNow()?.week === w;
  return `<div class="card" id="mix-card"><div class="fc-title">${was ? 'Your week from Monday' : race ? `Your week until the ${H.esc(raceTitle(raceNow()))}` : 'Your week'}</div><p class="fc-para">${{ both: 'Strength and cardio', strength: 'Strength first', cardio: 'Cardio first' }[m.focus]}, ${m.days} days a week, ${m.cardio.map((k) => CARDIO_NAME[k].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p>${was ? '<p class="fine">This week stays as it is.</p>' : ''}${weekHtml({ ...m, week: w })}${whyWeek(m, w)}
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
  const refs = (k) => (M.TYPES[k] ? [...Object.entries(M.TYPES[k]).map(([id, x]) => [x.lv, id]), ['long', '']] : [['easy', ''], ['hard', ''], ['long', '']]);
  return kinds.filter((k) => M.CARDIO[k]).flatMap((k) => refs(k).map(([lv, id]) => { const max = M.TYPES[k]?.[id]?.max, w0 = effWorkout(`eff:${k}:${lv}:auto`), ref = `eff:${k}:${lv}:${max && w0.minutes > max ? max : 'auto'}${id ? `:${id}` : ''}`, w = effWorkout(ref); return { name: w.name, meta: `${w.minutes} min, ${placeOf(w, m)}, ${hardTxt(w)}`, patch: { kind: k, ref, role: M.CARDIO[k][lv], quality: lv === 'hard' } }; }));
}
export const cardioKinds = () => mixNow()?.cardio || null;
