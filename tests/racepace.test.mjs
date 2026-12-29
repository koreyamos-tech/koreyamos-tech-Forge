// The race pacer (js/racepace.js): simulated races. Run: node tests/racepace.test.mjs
import { RacePacer, bestTime, checkGoal, planOf, planTime, effOf, restNorm, waysFor, shapeOf, WAYS, MI } from '../js/racepace.js';
import { fractionFor } from '../js/runcp.js';

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const f = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283 * rnd());
const K = 10000, CP = 212, EFF = 0.01167;   // Korey's Dec 2026 numbers: 209 W at 2.44 m/s, CP about 212

// A runner with his own real limits: he follows the target with some lag and wobble, and slows by 12% when the tank is empty.
function race({ dist = 10000, goal, cp = CP, tau = 60, eff = EFF, tcp = cp, teff = eff, hill = 0, long = 0, marks = 0, fast = 0, gap = 0, hr = null, hrMax = 0, slow = null, steady = false, nopod = false, own = null, way = null }) {
  const K = dist, P = new RacePacer({ dist: K, goal, eff, cp, tau, hrMax, steady, way }), full = tau * tcp, held = tcp * fractionFor(bestTime(K, { cp: tcp, tau, eff: teff }));
  let w = full, empty = false, d = 0, raw = 0, t = 0, o = { target: P.target }, pw = o.target, mk = 1, lo = 1e9, hi = 0, jump = 0, blown = 0, was = null, out = false; const states = {}, projs = [];
  while (d < K && t < (dist > 25000 ? 9 : 3) * 3600) {
    t++; let aim = o.target; if (d / K < fast) aim *= 1.07; pw += (aim - pw) / 8;
    let p = pw * (1 + 0.03 * gauss());
    if (own) p = own; if (slow && t > slow[0] && t <= slow[0] + slow[1]) { p = slow[2]; pw = Math.max(p, 60); }      // a walk, a descent, a stop
    if (w <= 0) empty = true; if (w > full * 0.25) empty = false; if (empty) { p = Math.min(p, held * 0.88); blown++; }
    w = p > held ? Math.max(0, w - (p - held)) : Math.min(full, w + (held - p) * ((full - w) / full));
    const v = teff * p * (1 + hill * Math.sin(d / 400)); d += v; raw += v * (1 + long);
    if (marks && d >= mk * marks) { P.mark(mk * marks); mk++; }
    o = P.tick({ t, raw, p: nopod || (gap && t > 1200 && t < 1200 + gap) ? null : Math.round(p), hr });
    if (was != null) jump = Math.max(jump, Math.abs(o.target - was)); was = o.target;
    if (d / K < 0.95) { lo = Math.min(lo, o.target); hi = Math.max(hi, o.target); } states[o.state] = (states[o.state] || 0) + 1; if (!o.reach) out = true; if (t % 60 === 0) projs.push(o.proj);
  }
  return { t, o, lo, hi, jump, blown, states, projs, out, P };
}
const G = 69 * 60;

ok(Math.abs(effOf([{ p: 209, v: 2.44 }, { p: 133, v: 1.38 }, { p: 226, v: 2.6 }, { p: 0, v: 3 }]) - 0.0115) < 0.0005, 'speed per watt from his steady running');
const best = bestTime(K, { cp: CP, eff: EFF });
ok(Math.abs(best - 4084) < 5, `best 10K at CP ${CP}: ${f(best)}`);
ok(['easy', 'good', 'limit', 'stretch', 'out'].join() === [75, 70, 68, 66.5, 62].map((m) => checkGoal({ dist: K, goal: m * 60, cp: CP, eff: EFF }).verdict).join(), 'a goal is judged against what he can hold');
const plan = planOf({ dist: K, goal: G, eff: EFF });
ok(plan.splits.length === 7 && plan.splits.at(-1).t === G && plan.segs[0].w < plan.segs[1].w && plan.segs.at(-1).w > plan.segs[1].w, `the plan ends on the goal, starts a touch easier and finishes stronger (${plan.segs.map((s) => s.w)} W)`);
ok(Math.abs(planTime(K, K, G) - G) < 0.5 && planTime(0, K, G) === 0 && planTime(5000, K, G) > G / 2, 'the clock along the course');
ok(Math.abs(restNorm(0.95) * (1 / 1.02) - 1 / 1.02 / 1.02) < 1e-9 || restNorm(0.95) < 1, 'the rest of the race is scaled to its own part of the plan');

let r = race({ goal: G });
ok(r.t <= G + 5 && r.t > best - 5 && !r.blown, `the right goal: ${f(r.t)} for ${f(G)}, never empty`);
ok(r.jump <= 1 && r.hi - r.lo <= 12, `the target drifts, it never jumps (${r.lo}–${r.hi} W)`);
r = race({ goal: G, hill: 0.08 }); ok(r.t <= G + 25 && !r.blown, `rolling hills: ${f(r.t)}`);
r = race({ goal: G, fast: 0.15 }); ok(r.states.ease > 300 && !r.blown && r.t <= G + 5, `starts 7% too fast: told to ease, still makes it (${f(r.t)})`);
r = race({ goal: G, teff: EFF * 0.97 }); ok(r.out && r.t < bestTime(K, { cp: CP, eff: EFF * 0.97 }) + 60, `headwind, out of reach: says so and runs the best left (${f(r.t)}, possible ${f(bestTime(K, { cp: CP, eff: EFF * 0.97 }))})`);
r = race({ goal: G, teff: EFF * 1.03 }); ok(r.t < G - 60 && !r.blown, `a fast day: uses it (${f(r.t)})`);
r = race({ goal: best * 0.95 }); ok(r.t < best + 30 && r.out, `a goal 5% too fast: best possible instead of blowing up (${f(r.t)} vs ${f(best)})`);
r = race({ goal: G, tcp: CP * 0.96 }); { const b = bestTime(K, { cp: CP * 0.96, eff: EFF }); ok(r.states.push > 100 && r.t < b + 40 && r.hi <= 1.12 * CP + 1, `a bad day (CP −4%): close to what was possible, no wild target (${f(r.t)} vs ${f(b)})`); }
const no = race({ goal: G, long: 0.015 }), yes = race({ goal: G, long: 0.015, marks: MI });
ok(Math.abs(yes.P.scale - 1 / 1.015) < 0.004 && yes.t <= G, `watch 1.5% long: the mile markers correct it (${f(yes.t)}, without them ${f(no.t)})`);
ok(!new RacePacer({ dist: K, goal: G, eff: EFF, cp: CP }).mark(MI), 'a marker tapped far from any marker does nothing');
r = race({ goal: G, gap: 90 }); ok(r.t <= G + 20 && Number.isFinite(r.o.target), `the pod drops out for 90 s: carries on (${f(r.t)})`);
r = race({ goal: G, hr: 180, hrMax: 183 }); ok(r.lo < race({ goal: G }).lo, 'heart rate at its ceiling early: a little less');
ok(race({ goal: G }).projs.slice(5).every((x) => Math.abs(x - G) < 90), 'the finish time it shows stays close to the truth on a normal day');
// Fable's review: what a real course does to it.
const H = 21097.5, HG = Math.round(bestTime(H, { cp: CP, eff: EFF }) * 1.005), after = (x, secs) => x.projs.slice(Math.ceil(secs / 60));
r = race({ dist: H, goal: HG, slow: [4800, 150, 70] }); const plainH = race({ dist: H, goal: HG });
ok(r.P.cpHeld > 0.97 * r.P.held0 && r.t < plainH.t + 170 && (r.states.ease || 0) < 60, `half with a 2½ min walk: loses the walk and nothing more (${f(r.t)} vs ${f(plainH.t)}), no EASE OFF for the rest of it`);
ok(Math.max(...after(r, 0)) < HG + 6 * 60, `and the finish time doesn't go wild (at most ${f(Math.max(...after(r, 0)))} for ${f(HG)})`);
r = race({ dist: H, goal: HG, slow: [3000, 240, 165] }); ok(r.P.cpHeld > 0.95 * r.P.held0 && r.t < plainH.t + 150, `a 4 min descent: not read as a bad day (${f(r.t)})`);
r = race({ goal: G, gap: 300 }); ok(Math.abs(r.t - G) < 40 && r.lo > 198, `the pod is gone for 5 min: the target stays right (${f(r.t)}, never under ${r.lo} W)`);
r = race({ goal: G, nopod: true, own: 185 }); ok(r.projs.slice(12).every((x) => Math.abs(x - r.t) < 90) && r.states.push > 1500, `no pod at all: the finish time and the word come from his pace (${f(r.t)}, said ${f(r.projs[20])})`);
r = race({ dist: 2 * MI, goal: 2 * MI * G / 10000, steady: true }); ok(r.hi <= 212 && r.o.tank > 0.6, `a 2-mile practice stays at race pace (${r.hi} W at most)`);
{ const P = new RacePacer({ dist: 42195, goal: 22000, eff: EFF, cp: CP }); P.tick({ t: 1, raw: 20 * MI, p: 170 }); ok(P.mark(20 * MI), 'mile 20 tapped'); P.tick({ t: 300, raw: 20.55 * MI, p: 170 }); ok(!P.mark(21 * MI) && Math.abs(P.d - 20.55 * MI) < 5, 'a stray tap between two markers does nothing'); P.tick({ t: 600, raw: 21.01 * MI, p: 170 }); ok(P.mark(21 * MI), 'the next one still works'); }
{ const P = new RacePacer({ dist: H, goal: HG, eff: EFF, cp: CP }); P.tick({ t: 600, raw: MI - 40, p: 190 }); P.mark(MI); ok(Math.abs(P.scale - 1) < 0.017, `one tap 40 m early moves the rest by ${((P.scale - 1) * 100).toFixed(1)}% at most`); }
// Fable on build 61: hills, a crowded start, a really bad day, no pod.
{
  const wave = (d) => Math.floor(d / 1000) % 2;      // 1 km up, 1 km down
  const hills = (dist, goal, obey) => { const P = new RacePacer({ dist, goal, eff: EFF, cp: CP }); let d = 0, t = 0, o = { target: P.target }, pw = P.target; const plan = dist / goal / EFF; while (d < dist && t < 3e4) { t++; const base = obey ? o.target : plan, up = !wave(d); pw += (base * (up ? 1.05 : 0.9) - pw) / 8; const v = EFF * pw * (up ? 0.94 : 1.1); d += v; o = P.tick({ t, raw: d, p: Math.round(pw), hr: 150 }); } return t; };
  for (const [n, dist] of [['10K', 10000], ['half', H]]) { const goal = bestTime(dist, { cp: CP, eff: EFF }) * 1.005, a = hills(dist, goal, true), b = hills(dist, goal, false); ok(a < b + 25, `${n} on rolling hills: following the watch is as good as running by feel (${f(a)} vs ${f(b)})`); }
  r = race({ goal: G, slow: [420, 330, 180] }); ok(r.t < G + 75, `10K, stuck in a crowd for 5½ min past the start: gets going again (${f(r.t)})`);
  const five = bestTime(5000, { cp: CP, eff: EFF }) * 1.005; r = race({ dist: 5000, goal: five, tcp: CP * 0.92 }); ok(r.hi <= 1.12 * CP + 1, `5K on a bad day: never asks for more than 112% of CP (${r.hi} W)`);
  r = race({ goal: G, nopod: true, own: 207 }); ok(r.t < G + 20 && (r.states.push || 0) < 400, `no pod, right on plan: it leaves him alone (${r.states.push || 0} s of PUSH)`);
}
// Any goal, any day: never worse than sensible, never a wild number.
let bad = 0; for (let i = 0; i < 120; i++) { const tcp = CP * (0.95 + 0.1 * rnd()), teff = EFF * (0.96 + 0.08 * rnd()), goal = best * (0.94 + 0.14 * rnd()), x = race({ goal, tcp, teff, hill: 0.06 * rnd(), long: 0.02 * rnd(), marks: rnd() < 0.5 ? MI : 0 }), b = bestTime(K, { cp: Math.min(CP, tcp), eff: teff }); if (!(x.t < Math.max(goal, b) * 1.035) || x.lo < 150 || x.hi > 1.13 * CP) { bad++; console.log('  ', f(goal), f(b), f(x.t), x.lo, x.hi, (tcp / CP).toFixed(2), (teff / EFF).toFixed(2)); } }
ok(!bad, `120 random race days: always within 3.5% of the goal or of what was possible (${bad} off)`);
// ---------------------------------------------------------------- going for it, steady, safe
{
  const s = { dist: K, cp: CP, tau: 60, eff: EFF }, now = waysFor(s), then = waysFor(s, 0.03), best = bestTime(K, s);
  ok(now.go < now.steady && now.steady < now.safe && Math.abs(now.steady / best - 1) < 0.004 && now.go > best * 0.97, `three finish times from what he can hold: ${f(now.go)}, ${f(now.steady)}, ${f(now.safe)}`);
  ok(Object.keys(now).every((k) => then[k] < now[k] * 0.98), 'stronger by race day: all three are quicker');
  for (const [k, goal] of Object.entries(now)) {
    const p = planOf({ ...s, goal, way: k }), sum = p.splits.reduce((t, x) => t + x.lap, 0), time = p.segs.reduce((t, x) => t + (x.to - x.from) / x.v, 0);
    ok(Math.abs(sum - goal) <= 4 && Math.abs(time - goal) < 4 && p.splits.at(-1).t === goal && p.segs.at(-1).to === K, `${k}: the parts and the splits add up to ${f(goal)} (${p.segs.map((x) => x.w).join(', ')} W)`);
    ok(Math.abs(planTime(K, K, goal, shapeOf(k)) - goal) < 0.01, `${k}: the clock ends on the goal`);
  }
  const w = (k) => planOf({ ...s, goal: now[k], way: k }).segs.map((x) => x.w); ok(w('go')[0] > w('steady')[0] && w('steady')[0] > w('safe')[0] && w('safe').every((x, i, a) => !i || x > a[i - 1]) && w('go').at(-1) - w('go')[0] <= 5, 'going for it is even from the first step, safe speeds up in every part');
  // Paced live: the runner who follows it gets there.
  for (const k of Object.keys(WAYS)) {
    const P = new RacePacer({ ...s, goal: now[k], way: k }); let d = 0, t = 0, o = { target: P.target }, half = 0; const ps = []; while (d < K && t < 9000) { t++; d += o.target * EFF; ps.push(o.target); o = P.tick({ t, raw: d, p: o.target }); if (!half && d >= K / 2) half = t; }
    ok(t <= now[k] * 1.012 && t >= now[k] * 0.97, `${k}: paced live ${f(t)} for ${f(now[k])}, halves ${f(half)} and ${f(t - half)}`); if (k === 'safe') ok(half > t - half, 'safe: the second half is the quicker one');
  }
  // Going for it on a day he can (2.5% more than Forge thinks): he gets it. On an ordinary day: it costs little against steady. On a bad one it lets go of the goal.
  const good = race({ goal: now.go, way: 'go', tcp: CP * 1.03 }), usual = race({ goal: now.go, way: 'go' }), st = race({ goal: now.steady, way: 'steady' }), poor = race({ goal: now.go, way: 'go', tcp: CP * 0.95 }), poorS = race({ goal: now.steady, way: 'steady', tcp: CP * 0.95 });
  ok(good.t <= now.go * 1.006, `going for it on a good day: ${f(good.t)} for ${f(now.go)}`); ok(usual.t < st.t * 1.015, `on an ordinary day ${f(usual.t)}, steady gives ${f(st.t)}`); ok(poor.t < poorS.t * 1.03, `on a bad day ${f(poor.t)}, steady gives ${f(poorS.t)}`);
  // The longer the race, the smaller the gamble: a runner who empties the tank and fades loses little against steady.
  for (const [n, dist, lim] of [['5K', 5000, 1.03], ['half', 21097.5, 1.03], ['marathon', 42195, 1.03]]) { const w2 = waysFor({ dist, cp: CP, tau: 60, eff: EFF }), g = race({ dist, goal: w2.go, way: 'go' }), t2 = race({ dist, goal: w2.steady, way: 'steady' }), h = race({ dist, goal: w2.go, way: 'go', teff: EFF * 0.97 }), h2 = race({ dist, goal: w2.steady, way: 'steady', teff: EFF * 0.97 }); ok(g.t < t2.t * lim && h.t < h2.t * lim, `${n}: going for it ${f(g.t)}, steady ${f(t2.t)}; on a slow course ${f(h.t)} and ${f(h2.t)}`); }
  const same = [new RacePacer({ ...s, goal: 4140 }), new RacePacer({ ...s, goal: 4140, way: 'steady' }), new RacePacer({ ...s, goal: 4140, way: 'nonsense' })]; let eq = true; for (let t = 1; t < 3000; t++) { const o = same.map((P) => P.tick({ t, raw: t * 2.4, p: 205 }).target); if (new Set(o).size > 1) eq = false; } ok(eq, 'steady is the pacing there was; without a way, the same');
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
