// node tests/howwent.test.mjs — "How it went" after a ride or run, and the vote a feel answer casts
// (Korey: "a description after run and cycle of analysis and how it matches my rating of them if hard is hard then that's ok").
import * as H from '../js/howwent.js';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// ---- what it was meant to be
{
  const i = (x) => H.analyse({ sport: 'bike', secs: 3600, ...x }).intended;
  ok(i({ cat: 'Recovery' }) === 'easy' && i({ cat: 'Endurance' }) === 'easy', 'recovery / endurance → easy');
  ok(i({ cat: 'Tempo' }) === 'mod' && i({ cat: 'Sweet Spot' }) === 'mod', 'tempo / sweet spot → moderately hard');
  ok(['Threshold', 'VO2 Max', 'VO2', 'Anaerobic', 'Test'].every((c) => i({ cat: c }) === 'hard') && i({ test: true }) === 'hard', 'threshold / VO2 / anaerobic / tests → hard');
  ok(i({ role: 'runE' }) === 'easy' && i({ role: 'runQ' }) === 'mod' && i({ role: 'runI' }) === 'hard', 'plan role when the workout isn’t known');
  ok(i({ power: 150, ref: 250 }) === 'easy' && i({ power: 205, ref: 250 }) === 'mod' && i({ power: 225, ref: 250 }) === 'hard', 'unknown ride → by IF (0.6 easy, 0.82 moderate, 0.9 hard)');
  ok(H.analyse({ sport: 'run', secs: 2400, power: 190, ref: 240 }).intended === 'easy' && H.analyse({ sport: 'run', secs: 2400, power: 210, ref: 240 }).intended === 'mod', 'unknown run → % of CP (79% easy, 88% moderate)');
  ok(H.analyse({ sport: 'run', secs: 2400, avgHr: 168, hrMax: 185 }).intended === 'hard' && H.analyse({ sport: 'run', secs: 2400, avgHr: 135, hrMax: 185 }).intended === 'easy', 'no power → heart rate as a share of max');
  ok(H.analyse({ sport: 'bike', secs: 600 }).intended === null, 'nothing known → no intended');
}

// ---- the main cases
const thr = { sport: 'bike', cat: 'Threshold', secs: 3720, comp: 96, under: 2, over: 2, drift: 4, avgHr: 152, hrMax: 185, power: 231, ref: 250, range: [270, 300] };
{
  const a = H.analyse({ ...thr, feel: 'hard', state: { net: 0, bias: 0 } });
  ok(a.match === 'agree' && a.vote === 0, 'Hard on a threshold session that held up → agree, no vote');
  ok(/270–300 W range 96% of the time/.test(a.text) && /drifted 4% — steady/.test(a.text), 'text: range, compliance, drift: ' + a.text);
  ok(/that’s what a hard session should feel like\. On plan; nothing changes\./.test(a.matchText), 'matchText: hard is hard: ' + a.matchText);
  const before = H.analyse(thr);
  ok(before.text === a.text && before.match === null && before.matchText === null && before.vote === null, 'before an answer: the description only');
}
{
  const easyHi = H.analyse({ sport: 'bike', cat: 'Endurance', secs: 3600, drift: 3, avgHr: 138, hrMax: 185, power: 150, ref: 250, reVs: 1.12, feel: 'hard', state: { net: -1, bias: 0 } });
  ok(easyHi.match === 'agree' && easyHi.vote === -1 && /12% higher than usual/.test(easyHi.matchText) && /real sign of fatigue; if it repeats, upcoming rides ease/.test(easyHi.matchText), 'Hard on an easy ride with heart rate up → a real sign of fatigue: ' + easyHi.matchText);
  const easyOk = H.analyse({ sport: 'bike', cat: 'Endurance', secs: 3600, drift: 3, avgHr: 132, power: 150, ref: 250, feel: 'hard' });
  ok(easyOk.match === 'harder' && easyOk.vote === -1, 'Hard on an easy ride with normal numbers → felt harder than the numbers, still a full vote toward easing');
}
{
  const g = H.analyse({ sport: 'run', cat: 'Threshold', secs: 2700, comp: 40, under: 52, over: 8, drift: 10, avgHr: 160, power: 215, ref: 240, feel: 'good' });
  ok(g.match === 'struggle' && g.vote === -1 && /held only 40% of target with big drift/.test(g.matchText) && /Forge counts the numbers too/.test(g.matchText), 'Good but held 40% with big drift → the numbers say it was a struggle: ' + g.matchText);
  const g2 = H.analyse({ sport: 'run', cat: 'Endurance', secs: 4500, comp: 85, drift: 9, power: 185, ref: 240, feel: 'good' });
  ok(g2.match === 'struggle' && g2.vote === -0.5 && /a little/.test(g2.matchText), 'Good with only big drift → half a vote toward easing');
}
{
  const e = H.analyse({ sport: 'run', cat: 'Endurance', secs: 2400, comp: 90, under: 5, over: 5, drift: 2, avgHr: 140, power: 185, ref: 240, feel: 'easy', state: { net: 1, bias: 0 } });
  ok(e.match === 'agree' && e.vote === 1 && /You said Too easy and the numbers agree \(on target, steady heart rate\) — two more like this and the next ones step up\./.test(e.matchText), 'Too easy and the numbers agree: ' + e.matchText);
  const e3 = H.analyse({ sport: 'run', cat: 'Endurance', secs: 2400, comp: 90, drift: 2, power: 185, ref: 240, feel: 'easy', state: { net: 3, bias: 0.25 } });
  ok(/the next runs step up a little/.test(e3.matchText), 'once the third agrees, it says the next ones step up: ' + e3.matchText);
}
{
  const u = H.analyse({ sport: 'bike', secs: 3300, avgHr: 150, hrMax: 185, power: 205, ref: 250, feel: 'good' });
  ok(u.intended === 'mod' && u.intendedFrom === 'power' && /a moderate effort/.test(u.text) && u.match === 'agree' && u.vote === 0, 'unknown workout: intended from IF, described as a moderate effort: ' + u.text);
  const hr = H.analyse({ sport: 'run', secs: 2400, avgHr: 168, hrMax: 185, feel: 'hard' });
  ok(hr.intendedFrom === 'heart rate' && /by heart rate/.test(hr.text) && hr.vote === 0, 'unknown, heart rate only: hard by heart rate, Hard is fine');
}
{
  const t = H.analyse({ sport: 'run', cat: 'Tempo', secs: 3000, comp: 82, under: 10, over: 8, drift: 4, power: 205, ref: 240, feel: 'hard' });
  ok(t.match === 'harder' && t.vote === -0.5 && /comfortably hard/.test(t.matchText), 'Hard on a tempo run → half a vote toward easing');
  const v = H.analyse({ sport: 'bike', cat: 'VO2 Max', secs: 3600, comp: 80, drift: 5, power: 215, ref: 250, feel: 'good' });
  ok(v.match === 'agree' && v.vote === 0.5 && /small nod toward pushing/.test(v.matchText), 'Good on a VO2 session that held up → half a vote toward pushing');
  const c = H.analyse({ ...thr, reVs: 1.3, feel: 'hard' });
  ok(c.match === 'agree' && c.vote === -0.5 && /30% higher than usual/.test(c.matchText), 'Hard on threshold but heart rate 30% over usual → half a vote toward easing');
  const f = H.analyse({ sport: 'bike', cat: 'VO2 Max', secs: 2000, comp: 45, under: 50, over: 5, done: 0.55, power: 200, ref: 250, feel: 'fail', state: { net: -1, bias: -0.25 } });
  ok(f.vote === -1 && /Stopped at 55%/.test(f.text) && /ease a little straight away/.test(f.matchText), 'Couldn’t finish: stopped early, eases at once: ' + f.matchText);
  const lab = H.analyse({ ...thr, feel: 'hard', feelLabel: 'Very hard' });
  ok(/^You said Very hard/.test(lab.matchText), 'a zone ride’s own rating words are used');
}
// No "failed", no jargon beyond W / % / bpm (and FTP / CP, which Korey sets himself).
{
  const all = [];
  for (const cat of ['Endurance', 'Tempo', 'Threshold', null]) for (const feel of ['easy', 'good', 'hard', 'fail'])
    for (const n of [{}, { comp: 96, drift: 2 }, { comp: 30, under: 60, over: 10, drift: 12 }, { reVs: 1.3 }, { reVs: 0.8, comp: 80, drift: 4 }, { done: 0.6 }]) {
      const a = H.analyse({ sport: 'bike', cat, secs: 3600, power: 200, ref: 250, avgHr: 150, hrMax: 185, feel, ...n });
      all.push(a.text, a.matchText);
    }
  ok(all.every((t) => t && !/fail|undefined|null|NaN/i.test(t)), 'no "failed" / undefined / NaN in any wording (' + all.length + ' strings)');
  ok(all.every((t) => !/\b(IF|TSS|RSS|NP|TRIMP|decoupling)\b/.test(t)), 'no jargon');
}

// ---- votes
{
  const v = (feel, int, n = {}) => H.voteOf({ sport: 'bike', feel, int, ...n });
  const good = { comp: 90, drift: 4 };
  ok(v('hard', 'hard', good) === 0 && v('hard', 'mod', good) === -0.5 && v('hard', 'easy', good) === -1, 'Hard: 0 on hard, −0.5 on moderate, −1 on easy');
  ok(v('hard', 'hard', { comp: 40, under: 55, over: 5 }) === -1 && v('hard', 'hard', { comp: 90, drift: 9 }) === -1 && v('hard', 'hard', { done: 0.7 }) === -1, 'Hard where the numbers say it was a struggle → full vote, even on a hard session');
  ok(v('good', 'hard', good) === 0.5 && v('good', 'mod', good) === 0 && v('good', 'easy', good) === 0, 'Good: half up on a hard session that held up, else nothing');
  ok(v('fail', 'hard', good) === -1 && v('easy', 'hard', good) === 1, 'Couldn’t finish / Too easy unchanged');
  ok(H.voteOf({ sport: 'run', feel: 'hard' }) === -1 && H.voteOf({ sport: 'run', feel: 'good', comp: 92, drift: 2 }) === 1, 'entries without int score as before');
  ok(H.voteOf({ sport: 'swim', feel: 'hard', int: 'hard' }) === -1, 'swims and strength score as before');
}

// Too easy while the numbers say it was a struggle: no vote (a wrong target, not a reason to push).
ok(H.voteOf({ feel: 'easy', sport: 'run', int: 'hard', comp: 30, under: 65, drift: 3, done: 1 }) === 0, 'Too easy + struggle: no vote');
ok(H.voteOf({ feel: 'easy', sport: 'run', int: 'hard', comp: 90, drift: 2, done: 1 }) === 1, 'Too easy on target: up as before');

// A zone ride counted as not completed by the level rules (finished, but 62% in the zone): worded from that, not
// "You couldn't finish".
{
  const a = H.analyse({ sport: 'bike', cat: 'Sweet Spot', secs: 1800, comp: 62, under: 20, over: 18, power: 210, ref: 250, done: 1, feel: 'fail', feelLabel: 'Hard (just right)', notCompleted: true, levels: true, state: { net: -1, bias: -0.25 } });
  ok(!/couldn’t finish/i.test(a.matchText) && /You said Hard \(just right\), but it counts as not completed — in the zone only 62% of the work/.test(a.matchText), `not completed by the numbers: ${a.matchText}`);
  const g = H.analyse({ sport: 'bike', cat: 'Threshold', secs: 2700, comp: 80, drift: 3, power: 240, ref: 250, done: 0.95, feel: 'fail', feelLabel: 'Couldn’t finish', levels: true });
  ok(/^You couldn’t finish\./.test(g.matchText) && !/stopped at/.test(g.matchText), `he said Couldn't finish: no invented "stopped at 60%" (${g.matchText})`);
}
// Nothing says what it was for: "Hard" is taken as said, not as "an easy session shouldn't feel hard".
{
  const a = H.analyse({ sport: 'bike', secs: 0, feel: 'hard' });
  ok(a.intended === null && !/easy session/.test(a.matchText) && /goes by your answer alone/.test(a.matchText), `unknown session, Hard: ${a.matchText}`);
}

// A race is meant to be a 9 or 10.
{ const x = { sport: 'run', cat: 'Threshold', secs: 3000, power: 210, ref: 216, comp: 90, under: 5, over: 5, feel: 'hard', feelLabel: '10 of 10', rpe: 10 }; const race = H.analyse({ ...x, race: true }), tr = H.analyse(x); ok(race.vote === 0 && !/more than it should/.test(race.matchText) && tr.vote === -0.5, `a 10 in a race is right, in training it’s too much: ${race.matchText}`); }

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
