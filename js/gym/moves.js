// Keyframed movements for every gym exercise. Coordinates in metres: y up, the figure faces +z, its left is +x.
// Targets: [x,y,z] = world, {c:[…]} = relative to the chest (moves with the torso), {p:[…]} = relative to the pelvis.
// pitch = lean forward (°, −90 = lying on the back, +90 = face down), spine = [bend forward, side, twist].
// Each step moves from the previous pose over m seconds, then holds h seconds; work = the effort phase.

const sym = (f) => ({ L: f(1), R: f(-1) });
const Hc = (x, y, z) => sym((s) => ({ c: [s * x, y, z] }));
const Hp = (x, y, z) => sym((s) => ({ p: [s * x, y, z] }));
const Hw = (x, y, z) => sym((s) => [s * x, y, z]);
const Fw = (x, y, z) => sym((s) => [s * x, y, z]);
const Dw = (x, y, z) => sym((s) => [s * x, y, z]);
const Dc = (x, y, z) => sym((s) => ({ c: [s * x, y, z] }));
const SIDES = ['hand', 'foot', 'knee', 'elbow', 'toe', 'grip'];
function P(...parts) {
  const o = {};
  for (const p of parts) for (const [k, v] of Object.entries(p || {})) o[k] = SIDES.includes(k) ? { ...(o[k] || {}), ...v } : v;
  return o;
}
const one = (side, v) => ({ [side]: v });

const STAND = {
  pelvis: [0, 0.98, 0], pitch: 0, spine: [0, 0, 0], neck: 0,
  foot: Fw(0.13, 0.075, 0), knee: Dw(0.12, 0, 1), toe: Dw(0.15, 0, 1),
  hand: Hc(0.2, -0.4, 0.03), elbow: Dc(0.15, -0.1, -1),
};
const WIDE = { foot: Fw(0.17, 0.075, 0.02), knee: Dw(0.35, 0, 1), toe: Dw(0.3, 0, 1) };
const ARMS_SIDE = { hand: Hc(0.21, -0.4, 0.04), grip: Dw(0, 0, 1) };
const DB_HANG = { hand: Hc(0.21, -0.4, 0.04), grip: Dw(0, 0, 1) };

// timelines
function downUp(top, bottom, o = {}) {
  return [
    { p: top, m: 0.01, h: o.ht ?? 0.6, label: o.ready || 'Brace' },
    { p: bottom, m: o.down ?? 2, h: o.hb ?? 0.25, label: o.downL || 'Lower · 2 s', hl: o.holdL },
    { p: top, m: o.up ?? 1, h: 0.2, label: o.upL || 'Drive up', work: true },
  ];
}
function upDown(start, end, o = {}) {
  return [
    { p: start, m: 0.01, h: o.hs ?? 0.4, label: o.ready || 'Stretch' },
    { p: end, m: o.up ?? 1, h: o.he ?? 0.4, label: o.upL || 'Lift', hl: o.holdL || 'Squeeze', work: true },
    { p: start, m: o.down ?? 2, h: 0, label: o.downL || 'Lower slowly · 2 s' },
  ];
}
const hold = (p, label) => [{ p, m: 0.01, h: 1.6, label }, { p: P(p, { pelvis: [p.pelvis[0], p.pelvis[1] - 0.01, p.pelvis[2]] }), m: 1.2, h: 0.4, label }, { p, m: 1.2, h: 0, label }];

const M = {};
const BENCH = { t: 'bench', y: 0.44, z: 0.32, len: 1.2 };

// ---------------------------------------------------------------- squat family
{
  const top = P(STAND, WIDE, { hand: Hc(0.38, 0.2, -0.13), elbow: Dc(0.3, -1, -0.5), neck: 0 });
  const bot = P(top, { pelvis: [0, 0.5, -0.22], pitch: 38, spine: [4, 0, 0], neck: -28 });
  M['bb-back-squat'] = { scene: [{ t: 'rack', z: -0.55, hooks: 1.35 }], loads: [{ kind: 'bb', at: 'bar' }], steps: downUp(top, bot, { downL: 'Sit down · 2 s', upL: 'Stand up' }), cam: { y: 0.9 } };
  const ftop = P(STAND, WIDE, { hand: Hc(0.19, 0.18, 0.15), elbow: Dc(0.25, 0.5, 1), neck: 0 });
  const fbot = P(ftop, { pelvis: [0, 0.5, -0.13], pitch: 20, spine: [2, 0, 0], neck: -12 });
  M['bb-front-squat'] = { scene: [{ t: 'rack', z: -0.55, hooks: 1.35 }], loads: [{ kind: 'bb', at: 'bar' }], steps: downUp(ftop, fbot, { downL: 'Sit down · 2 s', upL: 'Stand up tall' }) };
  const gtop = P(STAND, WIDE, { hand: Hc(0.045, 0.05, 0.2), elbow: Dc(0.4, -1, 0.3), grip: { C: { c: [0, 1, 0] } } });
  const gbot = P(gtop, { pelvis: [0, 0.48, -0.15], pitch: 25, spine: [4, 0, 0], neck: -18 });
  M['db-goblet-squat'] = { loads: [{ kind: 'db', at: 'both', off: [0, -0.06, 0.02] }], steps: downUp(gtop, gbot, { downL: 'Sit deep · 2 s', upL: 'Stand up' }) };
  const jtop = P(STAND, WIDE, { hand: Hc(0.2, -0.3, 0.25) });
  const jdip = P(jtop, { pelvis: [0, 0.66, -0.16], pitch: 30, hand: Hc(0.22, -0.32, -0.12), neck: -20 });
  const jair = P(jtop, { pelvis: [0, 1.32, 0], foot: Fw(0.15, 0.36, 0.0), toe: Dw(0.2, -1, 0.6), hand: Hc(0.25, 0.1, 0.3) });
  M['jump-squat'] = { steps: [
    { p: jtop, m: 0.01, h: 0.6, label: 'Ready' },
    { p: jdip, m: 0.6, h: 0.05, label: 'Quick dip' },
    { p: jair, m: 0.28, h: 0.05, label: 'Explode up', work: true, ease: 'out' },
    { p: jdip, m: 0.35, h: 0.3, label: 'Land soft' },
    { p: jtop, m: 0.6, h: 0.4, label: 'Reset' },
  ] };
  const wtop = P(STAND, WIDE, { hand: Hc(0.13, 0.05, 0.28), elbow: Dc(0.6, -1, 0) });
  const wbot = P(wtop, { pelvis: [0, 0.5, -0.18], pitch: 24, neck: -20 });
  const wthrow = P(wtop, { pelvis: [0, 1.0, 0], hand: Hc(0.12, 0.85, 0.18), foot: Fw(0.17, 0.12, 0.02), toe: Dw(0.3, -0.4, 1) });
  M['wall-ball'] = { scene: [{ t: 'wall', z: 0.95 }], loads: [{ kind: 'ball', at: 'both', off: [0, 0, 0.08] }], cam: { az: -70, y: 1.25, d: 4.4 }, steps: [
    { p: wtop, m: 0.01, h: 0.3, label: 'Ball at chest' },
    { p: wbot, m: 0.9, h: 0.1, label: 'Full squat' },
    { p: wthrow, m: 0.5, h: 0.2, label: 'Drive & throw', work: true, ease: 'out' },
    { p: wtop, m: 0.6, h: 0.2, label: 'Catch' },
  ] };
  const ttop = P(STAND, WIDE, { hand: Hc(0.22, 0.22, 0.12), elbow: Dc(0.6, -1, 0.4), grip: Dw(0, 0, 1) });
  const tbot = P(ttop, { pelvis: [0, 0.5, -0.17], pitch: 24, neck: -18 });
  const tover = P(ttop, { hand: Hc(0.17, 0.82, 0.02), elbow: Dc(1, -0.2, 0) });
  M['db-thruster'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 1.1, d: 3.8 }, steps: [
    { p: ttop, m: 0.01, h: 0.3, label: 'Dumbbells on shoulders' },
    { p: tbot, m: 1.2, h: 0.1, label: 'Front squat' },
    { p: tover, m: 0.8, h: 0.3, label: 'Stand & press — one move', work: true },
    { p: ttop, m: 0.9, h: 0, label: 'Back to shoulders' },
  ] };
}

// ---------------------------------------------------------------- hinge family
{
  const hang = (x) => ({ hand: Hw(x, 0.8, 0.08) });
  const rtop = P(STAND, hang(0.24), { elbow: Dw(0.3, 0, -1) });
  const rbot = P(rtop, { pelvis: [0, 0.9, -0.34], pitch: 72, spine: [3, 0, 0], neck: -20, hand: Hw(0.24, 0.47, 0.13), knee: Dw(0.1, 0, 1) });
  M['bb-rdl'] = { loads: [{ kind: 'bb', at: 'bar' }], steps: downUp(rtop, rbot, { downL: 'Hips back · 2 s', holdL: 'Hamstrings long', upL: 'Hips through' }) };
  const dtop = P(rtop, { hand: Hw(0.2, 0.8, 0.07), grip: Dw(1, 0, 0) });
  const dbot = P(rbot, { hand: Hw(0.2, 0.45, 0.13), grip: Dw(1, 0, 0) });
  M['db-rdl'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], steps: downUp(dtop, dbot, { downL: 'Hips back · 2 s', holdL: 'Hamstrings long', upL: 'Hips through' }) };
  const dlbot = P(STAND, { foot: Fw(0.12, 0.075, 0.0), pelvis: [0, 0.68, -0.25], pitch: 52, spine: [2, 0, 0], neck: -25, hand: Hw(0.24, 0.235, 0.08), elbow: Dw(0.3, 0, -1), knee: Dw(0.2, 0, 1) });
  M['bb-deadlift'] = { loads: [{ kind: 'bb', at: 'bar' }], steps: [
    { p: dlbot, m: 0.01, h: 0.7, label: 'Bar over mid-foot · brace' },
    { p: rtop, m: 1.3, h: 0.5, label: 'Push the floor away', work: true },
    { p: dlbot, m: 1.6, h: 0, label: 'Lower under control' },
  ] };
  const stop = P(STAND, { foot: { L: [0.1, 0.075, 0], R: [-0.12, 0.16, -0.12] }, toe: { R: [0, -0.5, 1] }, hand: Hw(0.2, 0.8, 0.07), grip: Dw(1, 0, 0), elbow: Dw(0.3, 0, -1) });
  const sbot = P(stop, { pelvis: [0, 0.9, -0.2], pitch: 80, neck: -15, foot: { R: [-0.12, 0.9, -1.02] }, knee: { R: [0, -1, 0], L: [0.1, 0, 1] }, toe: { R: [0, -1, 0] }, hand: Hw(0.2, 0.42, 0.24) });
  M['db-sl-rdl'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], uni: true, steps: downUp(stop, sbot, { downL: 'Reach back · 2 s', upL: 'Stand tall' }) };
  // GHD hip extension: face down over the hip pad, feet locked behind.
  const gTop = { pelvis: [0, 1.04, 0.2], pitch: 90, spine: [0, 0, 0], neck: -10, foot: Fw(0.1, 0.9, -0.69), knee: Dw(0, -1, 0), toe: Dw(0, -1, 0), hand: Hc(0.07, 0.13, 0.16), elbow: Dc(1, -0.3, 0) };
  const gBot = P(gTop, { pitch: 165, spine: [25, 0, 0], neck: 0, pelvis: [0, 1.02, 0.17] });
  M['ghd-hip-ext'] = { scene: [{ t: 'ghd', y: 0.95, z: 0.12, footY: 0.86 }], cam: { y: 0.95, az: -78, d: 3.7 }, steps: downUp(gTop, gBot, { downL: 'Round down · 2 s', upL: 'Squeeze glutes up' }) };
  // Hip thrust: upper back on the bench edge.
  const htop = { pelvis: [0, 0.55, 0.12], pitch: -90, neck: 35, foot: Fw(0.18, 0.075, 0.52), knee: Dw(0.2, 1, 0.3), toe: Dw(0.2, 0, 1), hand: Hp(0.3, -0.04, 0.16), elbow: Dw(0.5, 1, 0) };
  const hbot = P(htop, { pelvis: [0, 0.25, 0.07], pitch: -55, neck: 10 });
  M['bb-hip-thrust'] = { scene: [{ t: 'box', w: 1.1, h: 0.42, d: 0.36, z: -0.48, m: 'pad' }], loads: [{ kind: 'bb', at: 'pelvis', off: [0, -0.07, 0.15] }], cam: { y: 0.55, d: 3.2 }, steps: upDown(hbot, htop, { upL: 'Drive hips up', holdL: '1 s squeeze', downL: 'Lower · 2 s' }) };
  M['db-hip-thrust'] = { ...M['bb-hip-thrust'], loads: [{ kind: 'db', at: 'pelvis', off: [0, -0.06, 0.14] }], steps: upDown(P(hbot, { hand: Hp(0.14, -0.04, 0.14) }), P(htop, { hand: Hp(0.14, -0.04, 0.14) }), { upL: 'Drive through heels', holdL: 'Pause at the top', downL: 'Lower · 2 s' }) };
  // Cable pull-through: back to a low pulley, rope between the legs.
  const ptop = P(STAND, WIDE, { hand: Hw(0.04, 0.85, 0.12), elbow: Dw(0.2, 0, -1) });
  const pbot = P(ptop, { pelvis: [0, 0.86, -0.3], pitch: 65, neck: -20, hand: Hw(0.04, 0.42, -0.12) });
  M['cable-pull-through'] = { scene: [{ t: 'cable', z: -1.15, h: 0.2, who: 'both' }], loads: [{ kind: 'rope', at: 'both' }], steps: downUp(ptop, pbot, { downL: 'Hips back', upL: 'Snap hips through' }), cam: { az: -80 } };
  const ktop = P(STAND, WIDE, { hand: Hw(0.03, 1.38, 0.58), elbow: Dw(0.3, -1, 0) });
  const kbot = P(ktop, { pelvis: [0, 0.86, -0.3], pitch: 62, neck: -15, hand: Hw(0.03, 0.55, -0.16) });
  M['kb-swing'] = { loads: [{ kind: 'kb', at: 'both' }], steps: [
    { p: ktop, m: 0.01, h: 0.1, label: 'Float' },
    { p: kbot, m: 0.7, h: 0.05, label: 'Hike it back' },
    { p: ktop, m: 0.55, h: 0, label: 'Snap the hips', work: true, ease: 'out' },
  ] };
}

// ---------------------------------------------------------------- single leg
{
  const btop = P(STAND, DB_HANG, { foot: { L: [0.12, 0.075, 0.32], R: [-0.12, 0.52, -0.62] }, toe: { R: [0, -1, -0.4] }, knee: { R: [0, -0.4, 1] }, pelvis: [0, 0.92, -0.04], pitch: 6 });
  const bbot = P(btop, { pelvis: [0, 0.55, -0.1], pitch: 18, neck: -8, knee: { R: [0, -1, 0.4] } });
  M['db-bulgarian'] = { scene: [{ ...BENCH, z: -0.5, len: 0.9 }], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], uni: true, steps: downUp(btop, bbot, { downL: 'Sink deep · 2 s', upL: 'Drive through the front foot' }) };
  const ltop = P(STAND, DB_HANG);
  const lbot = P(ltop, { pelvis: [0, 0.55, -0.24], foot: { L: [0.12, 0.075, 0.18], R: [-0.12, 0.09, -0.72] }, toe: { R: [0, -0.7, 1] }, knee: { R: [0, -1, 0.3] }, pitch: 6 });
  M['db-reverse-lunge'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], uni: true, steps: downUp(ltop, lbot, { downL: 'Long step back', upL: 'Push back up' }) };
  M['db-walking-lunge'] = { ...M['db-reverse-lunge'], steps: downUp(ltop, lbot, { downL: 'Step and sink', upL: 'Drive forward' }) };
  const sbot = P(STAND, DB_HANG, { foot: { L: [0.12, 0.535, 0.38], R: [-0.12, 0.075, -0.08] }, knee: { L: [0.1, 0, 1] }, pelvis: [0, 0.9, -0.02], pitch: 15 });
  const stop = P(STAND, DB_HANG, { pelvis: [0, 1.42, 0.3], foot: { L: [0.12, 0.535, 0.38], R: [-0.12, 0.535, 0.32] } });
  M['db-step-up'] = { scene: [{ t: 'box', w: 0.5, h: 0.46, d: 0.4, z: 0.36, m: 'pad' }], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], uni: true, cam: { y: 1.15, d: 3.8 }, steps: upDown(sbot, stop, { ready: 'Whole foot on the box', upL: 'Drive through the heel', holdL: 'Stand tall', downL: 'Step down slowly' }) };
}

// ---------------------------------------------------------------- hamstrings / quads / calves
{
  const arms = { hand: Hc(0.07, 0.13, 0.16), elbow: Dc(1, -0.3, 0) };
  const gtop = { pelvis: [0, 1.42, 0.1], pitch: 0, neck: 0, foot: Fw(0.1, 0.96, -0.32), knee: Dw(0, 0, 1), toe: Dw(0, -1, 0), ...arms };
  const gbot = P(gtop, { pelvis: [0, 0.99, 0.56], pitch: 90, neck: -15, knee: Dw(0, -1, 0.2) });
  M['ghd-ham-raise'] = { scene: [{ t: 'ghd', y: 0.88, z: 0.12, knee: true, footY: 0.78, footZ: -0.52 }], cam: { y: 1.0, az: -80, d: 3.8 }, steps: downUp(gtop, gbot, { downL: 'Lower straight · 3 s', down: 3, upL: 'Curl up with hamstrings' }) };
  const ntop = { pelvis: [0, 0.5, 0.0], pitch: 0, neck: 0, foot: Fw(0.11, 0.07, -0.43), knee: Dw(0, -0.2, 1), toe: Dw(0, -1, -0.2), hand: Hc(0.12, 0.12, 0.18), elbow: Dc(0.6, -1, 0) };
  const nbot = P(ntop, { pelvis: [0, 0.24, 0.42], pitch: 68, neck: -20, hand: Hc(0.2, 0.0, 0.4), elbow: Dc(0.6, -0.4, -1) });
  M['nordic'] = { scene: [{ t: 'kneelpad', z: -0.15 }, { t: 'box', w: 0.5, h: 0.14, d: 0.16, z: -0.52, m: 'pad' }], cam: { y: 0.5, az: -84, d: 3.3 }, steps: downUp(ntop, nbot, { down: 3.5, downL: 'Lower as slowly as you can', holdL: 'Catch with your hands', upL: 'Push off, curl back up' }) };
  const ctop = P(STAND, { pitch: 18, pelvis: [0, 0.96, -0.08], hand: Hw(0.17, 1.05, 0.56), elbow: Dw(0.4, -1, -0.3), foot: { L: [0.12, 0.075, 0.0], R: [-0.12, 0.13, 0.12] }, knee: { R: [0, -0.3, 1] } });
  const cend = P(ctop, { foot: { R: [-0.12, 0.6, -0.3] }, toe: { R: [0, -1, 0.2] } });
  M['cable-leg-curl'] = { scene: [{ t: 'cable', z: 0.6, h: 0.15, who: 'footR' }], uni: true, grip: { L: true, R: true }, cam: { az: -88 }, steps: upDown(ctop, cend, { upL: 'Curl heel to glute', downL: 'Straighten slowly' }) };
  const seat = { pelvis: [0, 0.6, -0.12], pitch: 15, neck: -8, hand: Hp(0.26, -0.04, 0.12), elbow: Dw(0.3, 1, -0.3) };
  const lcTop = { ...seat, foot: Fw(0.11, 0.48, 0.78), knee: Dw(0, 1, 0.2), toe: Dw(0, 1, 0.3), rollerAt: 'ankle' };
  const lcEnd = P(lcTop, { foot: Fw(0.11, 0.2, 0.22), knee: Dw(0, 1, 0.3), toe: Dw(0, 0.2, 1) });
  M['seated-leg-curl'] = { scene: [{ t: 'legcurl' }], cam: { y: 0.7, az: -85, d: 3.2 }, steps: upDown(lcTop, lcEnd, { upL: 'Curl down hard', downL: 'Let the legs out · 2 s' }) };
  const leBot = { pelvis: [0, 0.62, -0.12], pitch: -12, neck: 8, hand: Hp(0.26, -0.04, 0.12), elbow: Dw(0.3, 1, -0.3), foot: Fw(0.11, 0.14, 0.3), knee: Dw(0, 0.2, 1), toe: Dw(0, 0, 1), rollerAt: 'ankle' };
  const leTop = P(leBot, { foot: Fw(0.11, 0.55, 0.72), toe: Dw(0, 1, 0.3), knee: Dw(0, 1, 0.1) });
  M['leg-ext'] = { scene: [{ t: 'legext' }], cam: { y: 0.7, az: -85, d: 3.2 }, steps: upDown(leBot, leTop, { upL: 'Kick up', holdL: '1 s squeeze', downL: 'Lower · 2 s' }) };
  const rnTop = { ...ntop, hand: Hc(0.2, -0.1, 0.32) };
  const rnBot = P(rnTop, { pelvis: [0, 0.45, -0.3], pitch: -42, neck: 20 });
  M['reverse-nordic'] = { scene: [{ t: 'kneelpad', z: -0.15 }], cam: { y: 0.6, az: -86, d: 3.2 }, steps: downUp(rnTop, rnBot, { down: 2.5, downL: 'Lean back · knees to head straight', upL: 'Pull back up with the quads' }) };
  // Single-leg calf raise on a step.
  const cbot = P(STAND, { pelvis: [0, 0.99, 0.03], foot: { L: [0.11, 0.105, 0.0], R: [-0.13, 0.3, -0.15] }, toe: { L: [0, 0.4, 1], R: [0, -0.6, 1] }, knee: { R: [0, -0.3, 1] }, hand: { L: { c: [0.21, -0.4, 0.04] }, R: [-0.45, 1.15, 0.25] }, grip: Dw(0, 0, 1) });
  const ctp = P(cbot, { pelvis: [0, 1.11, 0.06], foot: { L: [0.11, 0.21, 0.02] }, toe: { L: [0, -0.7, 1] } });
  M['db-calf-raise'] = { scene: [{ t: 'step', z: 0.08 }, { t: 'box', w: 0.1, h: 1.15, d: 0.1, x: -0.48, z: 0.25, m: 'pad' }], loads: [{ kind: 'db', at: 'L' }], uni: true, cam: { y: 0.8, az: 62, d: 3.2 }, steps: upDown(cbot, ctp, { ready: 'Full stretch at the bottom', upL: 'Rise onto the big toe', holdL: '1 s pause', downL: 'Lower into the stretch' }) };
  const lp = { pelvis: [0, 0.55, -0.22], pitch: -58, neck: 30, hand: Hp(0.26, -0.03, 0.1), elbow: Dw(0.3, 1, 0) };
  const lpTop = { ...lp, foot: Fw(0.15, 1.0, 0.56), knee: Dw(0.2, 1, 0.2), toe: Dw(0, 0.9, 0.5) };
  const lpBot = P(lpTop, { foot: Fw(0.15, 0.84, 0.27), knee: Dw(0.3, 0.4, 0.8) });
  M['legpress'] = { scene: [{ t: 'legpress' }], cam: { y: 0.8, az: -86, d: 3.6 }, steps: downUp(lpTop, lpBot, { downL: 'Lower · 2 s', upL: 'Press — don’t lock out hard' }) };
  const lcB = P(lpTop, { toe: Dw(0, 1.2, 0.2) });
  const lcT = P(lpTop, { foot: Fw(0.15, 1.08, 0.66), toe: Dw(0, 0.1, 1) });
  M['legpress-calf'] = { scene: [{ t: 'legpress' }], cam: { y: 0.8, az: -86, d: 3.6 }, steps: upDown(lcB, lcT, { ready: 'Deep stretch', upL: 'Push through the big toe', holdL: 'Pause', downL: 'Back into the stretch' }) };
}

// ---------------------------------------------------------------- lying presses (flat bench)
{
  const lie = { pelvis: [0, 0.575, 0.16], pitch: -90, neck: 0, foot: Fw(0.28, 0.075, 0.6), knee: Dw(0.35, 1, 0.3), toe: Dw(0.25, 0, 1) };
  const btop = { ...lie, hand: Hw(0.27, 1.1, -0.22), elbow: Dw(1, -0.3, 0.3) };
  const bbot = P(btop, { hand: Hw(0.27, 0.74, -0.13), elbow: Dw(1, -0.6, 0.35) });
  const flat = [{ ...BENCH, z: 0.36 }];
  M['bb-bench'] = { scene: [...flat, { t: 'rack', z: -0.55, hooks: 1.12 }], loads: [{ kind: 'bb', at: 'bar' }], cam: { y: 0.75, d: 3.3, az: -58 }, steps: downUp(btop, bbot, { ready: 'Shoulder blades back & down', downL: 'Bar to lower chest · 2 s', upL: 'Press up' }) };
  const cgt = P(btop, { hand: Hw(0.16, 1.1, -0.2) }), cgb = P(cgt, { hand: Hw(0.16, 0.74, -0.1), elbow: Dw(0.4, -1, 0.5) });
  M['cg-bench'] = { scene: M['bb-bench'].scene, loads: [{ kind: 'bb', at: 'bar' }], cam: M['bb-bench'].cam, steps: downUp(cgt, cgb, { downL: 'Elbows tucked · 2 s', upL: 'Press up' }) };
  const dtop = P(btop, { hand: Hw(0.15, 1.1, -0.23), grip: Dw(1, 0, 0) });
  const dbot = P(dtop, { hand: Hw(0.31, 0.71, -0.15), elbow: Dw(1, -0.7, 0.3) });
  M['db-bench'] = { scene: flat, loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: M['bb-bench'].cam, steps: downUp(dtop, dbot, { downL: 'Deep stretch · 2 s', upL: 'Press up and in' }) };
  const ftop = P(btop, { hand: Hw(0.11, 1.08, -0.24), grip: Dw(0, 0, 1), elbow: Dw(1, 0, 0) });
  const fbot = P(ftop, { hand: Hw(0.6, 0.72, -0.25), elbow: Dw(0.2, -1, 0) });
  M['db-fly'] = { scene: flat, loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.8, az: -30, d: 3.4 }, steps: downUp(ftop, fbot, { downL: 'Open wide · sink deep', upL: 'Hug the barrel', holdL: 'Big stretch' }) };
  const stop = P(btop, { hand: Hw(0.12, 1.12, -0.32), grip: Dw(0, 0, 1), elbow: Dw(0, 0.6, 0.8) });
  const sbot = P(stop, { hand: Hw(0.12, 0.72, -0.62) });
  M['db-skull'] = { scene: flat, loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: M['bb-bench'].cam, steps: downUp(stop, sbot, { downL: 'Lower beside your head', upL: 'Extend — elbows still' }) };
}

// ---------------------------------------------------------------- incline / seated
{
  const inc = (angle) => ({ t: 'bench', y: 0.44, z: 0.35, angle, back: 0.85 });
  const iSeat = { pelvis: [0, 0.57, 0.1], pitch: -58, neck: 10, foot: Fw(0.25, 0.075, 0.55), knee: Dw(0.35, 1, 0.5), toe: Dw(0.25, 0, 1) };
  const itop = { ...iSeat, hand: Hw(0.17, 1.43, -0.2), grip: Dw(1, 0, 0), elbow: Dw(1, -0.3, 0.3) };
  const ibot = P(itop, { hand: Hw(0.31, 1.0, -0.12), elbow: Dw(1, -0.6, 0) });
  M['db-incline'] = { scene: [inc(32)], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.95, d: 3.5 }, steps: downUp(itop, ibot, { downL: 'Lower · 2 s', upL: 'Press up' }) };
  const bt = P(itop, { hand: Hw(0.27, 1.43, -0.18) }), bb = P(bt, { hand: Hw(0.27, 1.02, -0.06) });
  M['bb-incline'] = { scene: [inc(32), { t: 'rack', z: -0.75, hooks: 1.5 }], loads: [{ kind: 'bb', at: 'bar' }], cam: { y: 0.95, d: 3.5 }, steps: downUp(bt, bb, { downL: 'Bar to upper chest · 2 s', upL: 'Press up' }) };
  // Seated shoulder press (bench almost upright)
  const sp = { pelvis: [0, 0.58, 0.16], pitch: -8, neck: 0, foot: Fw(0.25, 0.075, 0.55), knee: Dw(0.35, 1, 0.5), toe: Dw(0.25, 0, 1) };
  const sbot = { ...sp, hand: Hc(0.27, 0.27, 0.06), grip: Dw(1, 0, 0), elbow: Dc(1, -0.5, 0) };
  const stop = P(sbot, { hand: Hc(0.15, 0.82, 0.03) });
  M['db-shoulder-press'] = { scene: [inc(82)], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 1.1, d: 3.5, az: -40 }, steps: upDown(sbot, stop, { ready: 'Dumbbells at ear height', upL: 'Press straight up', holdL: 'Top', downL: 'Lower · 2 s' }) };
  // Incline curl (bench ~45°, arms hang behind the body)
  const icSeat = { pelvis: [0, 0.57, 0.12], pitch: -45, neck: 15, foot: Fw(0.25, 0.075, 0.6), knee: Dw(0.35, 1, 0.5), toe: Dw(0.25, 0, 1) };
  const icBot = { ...icSeat, hand: Hw(0.23, 0.32, -0.25), grip: Dw(1, 0, 0), elbow: Dw(0, -0.2, -1) };
  const icTop = P(icBot, { hand: Hw(0.23, 0.92, -0.06), elbow: Dw(0, -0.6, -1) });
  M['db-incline-curl'] = { scene: [inc(45)], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.85, d: 3.3, az: -70 }, steps: upDown(icBot, icTop, { ready: 'Arms hang — big stretch', upL: 'Curl', downL: 'Lower all the way · 2 s' }) };
  // Chest-supported row / rear-delt fly: lying face down on an incline (bench turned around).
  const cs = { pelvis: [0, 0.64, -0.36], pitch: 50, neck: -12, foot: Fw(0.12, 0.1, -0.87), knee: Dw(0.05, -1, -0.1), toe: Dw(0, -1, -0.25) };
  const csBot = { ...cs, hand: Hw(0.2, 0.42, 0.1), grip: Dw(0, 0, 1), elbow: Dw(0.4, 0.2, -1) };
  const csTop = P(csBot, { hand: Hw(0.22, 0.8, -0.12), elbow: Dw(0.3, 0.4, -1) });
  const sceneCS = [{ t: 'bench', y: 0.44, z: -0.77, angle: 40, back: 0.85, ry: 180 }];
  M['db-cs-row'] = { scene: sceneCS, loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.75, az: -75, d: 3.4 }, steps: upDown(csBot, csTop, { ready: 'Shoulders reach down', upL: 'Row elbows back', downL: 'Reach down · 2 s' }) };
  const rfBot = P(csBot, { hand: Hw(0.16, 0.42, 0.12), grip: Dw(0, 0, 1), elbow: Dw(1, 0, -0.2) });
  const rfTop = P(rfBot, { hand: Hw(0.66, 0.86, 0.02), elbow: Dw(0.2, 0.4, -1) });
  M['db-rear-fly'] = { scene: sceneCS, loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.85, az: -35, d: 3.6 }, steps: upDown(rfBot, rfTop, { upL: 'Sweep arms wide', downL: 'Lower slowly' }) };
}

// ---------------------------------------------------------------- standing presses / arms
{
  const otop = P(STAND, { hand: Hc(0.24, 0.84, 0.0), elbow: Dc(1, -0.2, 0.3) });
  const obot = P(STAND, { hand: Hc(0.24, 0.24, 0.17), elbow: Dc(0.4, -1, 0.8) });
  M['bb-ohp'] = { scene: [{ t: 'rack', z: -0.5, hooks: 1.38 }], loads: [{ kind: 'bb', at: 'bar' }], cam: { y: 1.15, d: 3.8 }, steps: upDown(obot, otop, { ready: 'Squeeze glutes, ribs down', upL: 'Press — head through at the top', holdL: 'Lockout', downL: 'Back to the collarbones' }) };
  const dsb = P(STAND, { hand: Hc(0.27, 0.27, 0.06), grip: Dw(1, 0, 0), elbow: Dc(1, -0.5, 0) });
  const dst = P(dsb, { hand: Hc(0.15, 0.83, 0.03) });
  M['db-standing-press'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 1.15, d: 3.8, az: -40 }, steps: upDown(dsb, dst, { ready: 'Ribs down', upL: 'Press straight up', downL: 'Lower · 2 s' }) };
  const lb = P(STAND, { hand: Hc(0.2, -0.38, 0.1), grip: Dw(0, 0, 1), elbow: Dc(1, 0, -0.4) });
  const lt = P(lb, { hand: Hc(0.69, 0.13, 0.1), elbow: Dc(0, 0.3, -1) });
  M['db-lateral'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 1.15, az: -18, d: 3.6 }, view: 'side', steps: upDown(lb, lt, { ready: 'Slight lean forward', upL: 'Lead with the elbows', holdL: 'Shoulder height', downL: 'Lower slowly · 2 s' }) };
  const cb = P(STAND, { pitch: 5, foot: { L: [0.16, 0.075, 0] }, hand: { L: { c: [-0.06, -0.37, 0.14] } }, elbow: { L: { c: [1, 0, -0.4] } } });
  const ct = P(cb, { hand: { L: { c: [0.68, 0.12, 0.02] } }, elbow: { L: { c: [0, 0.3, -1] } } });
  M['cable-lateral'] = { scene: [{ t: 'cable', x: -0.45, z: -0.2, h: 0.2, who: 'L' }], loads: [{ kind: 'handle', at: 'L' }], uni: true, cam: { y: 1.1, az: -15, d: 3.8 }, steps: upDown(cb, ct, { ready: 'Cable behind you', upL: 'Raise out to the side', downL: 'Slow return across the body' }) };
  const curlB = P(STAND, { hand: Hc(0.21, -0.4, 0.07), grip: Dw(1, 0, 0), elbow: Dc(0.1, -0.2, -1) });
  const curlT = P(curlB, { hand: Hc(0.2, 0.1, 0.26), elbow: Dc(0.1, -0.6, -1) });
  M['db-curl'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 1.1, d: 3.2 }, steps: upDown(curlB, curlT, { ready: 'Arms straight', upL: 'Curl — elbows still', downL: 'Lower slowly · 2 s' }) };
  M['db-hammer'] = { ...M['db-curl'], steps: upDown(P(curlB, { grip: Dw(0, 0.3, 1) }), P(curlT, { grip: Dw(0, 1, 0.3) }), { ready: 'Thumbs up', upL: 'Curl — elbows pinned', downL: 'Lower slowly · 2 s' }) };
  M['bb-curl'] = { loads: [{ kind: 'bb', at: 'bar' }], cam: { y: 1.1, d: 3.6 }, steps: upDown(P(curlB, { hand: Hc(0.22, -0.4, 0.08) }), P(curlT, { hand: Hc(0.22, 0.1, 0.26) }), { upL: 'Curl — no swing', holdL: 'Squeeze', downL: 'Lower · 2 s' }) };
  const fc = P(STAND, DB_HANG);
  const fcA = P(fc, { foot: { L: [0.13, 0.12, 0.15], R: [-0.13, 0.075, -0.12] }, toe: { L: [0.1, 0.3, 1] }, knee: { L: [0.1, 0.3, 1] }, pelvis: [0, 0.97, 0.01] });
  const fcB = P(fc, { foot: { R: [-0.13, 0.12, 0.15], L: [0.13, 0.075, -0.12] }, toe: { R: [-0.1, 0.3, 1] }, knee: { R: [-0.1, 0.3, 1] }, pelvis: [0, 0.97, 0.01] });
  M['farmer-carry'] = { loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], steps: [
    { p: fcA, m: 0.45, h: 0, label: 'Walk tall — short quick steps', work: true },
    { p: fc, m: 0.2, h: 0, label: 'Walk tall — short quick steps', work: true },
    { p: fcB, m: 0.45, h: 0, label: 'Walk tall — short quick steps', work: true },
    { p: fc, m: 0.2, h: 0, label: 'Walk tall — short quick steps', work: true },
  ] };
  const ohB = P(STAND, { hand: Hc(0.02, 0.4, -0.2), elbow: Dc(0.3, 1, 0.3), grip: { C: { c: [0, 1, 0] } } });
  const ohT = P(ohB, { hand: Hc(0.02, 0.88, 0.0), elbow: Dc(0.3, 1, 0.5) });
  M['db-oh-ext'] = { loads: [{ kind: 'db', at: 'both', off: [0, 0.04, 0] }], cam: { y: 1.2, d: 3.4, az: -75 }, steps: downUp(ohT, ohB, { downL: 'Lower behind your head', holdL: 'Stretch', upL: 'Extend overhead' }) };
}

// ---------------------------------------------------------------- cable stations
{
  const stag = { foot: { L: [0.14, 0.075, 0.22], R: [-0.14, 0.075, -0.25] }, toe: { R: [-0.1, 0, 1] } };
  // low-to-high fly between two columns
  const fb = P(STAND, stag, { pitch: 10, hand: Hw(0.55, 0.78, -0.12), grip: Dw(0, 0, 1), elbow: Dw(0.3, -1, -0.4) });
  const ft = P(fb, { hand: Hw(0.07, 1.28, 0.46), elbow: Dw(1, -0.5, 0) });
  M['cable-fly'] = { scene: [{ t: 'cable', x: 0.85, z: -0.35, h: 0.3, who: 'L' }, { t: 'cable', x: -0.85, z: -0.35, h: 0.3, who: 'R' }], loads: [{ kind: 'handle', at: 'L' }, { kind: 'handle', at: 'R' }], cam: { y: 1.1, az: -40, d: 4.0 }, steps: upDown(fb, ft, { ready: 'Arms stretched back', upL: 'Sweep up and together', holdL: 'Squeeze', downL: 'Open into the stretch · 2 s' }) };
  const fpB = P(STAND, stag, { pitch: -6, hand: Hw(0.07, 1.45, 0.7), elbow: Dw(1, 0.6, 0) });
  const fpT = P(fpB, { hand: Hw(0.24, 1.62, 0.12), elbow: Dw(1, 0.7, -0.4) });
  M['cable-face-pull'] = { scene: [{ t: 'cable', z: 1.1, h: 1.7, who: 'both' }], loads: [{ kind: 'rope', at: 'both' }], cam: { y: 1.3, az: -125, d: 3.9 }, steps: upDown(fpB, fpT, { upL: 'Rope to eyebrows, elbows high', holdL: 'Rotate thumbs back', downL: 'Arms long' }) };
  const rfB = P(STAND, { hand: { L: [-0.12, 1.42, 0.52], R: [0.12, 1.4, 0.5] }, elbow: Dw(1, 0, 0), grip: Dw(0, 0, 1) });
  const rfT = P(rfB, { hand: Hw(0.74, 1.42, 0.06), elbow: Dw(0.3, 0.3, -1) });
  M['cable-reverse-fly'] = { scene: [{ t: 'cable', x: -0.85, z: 0.85, h: 1.42, who: 'L' }, { t: 'cable', x: 0.85, z: 0.85, h: 1.42, who: 'R' }], loads: [{ kind: 'handle', at: 'L' }, { kind: 'handle', at: 'R' }], cam: { y: 1.25, az: -155, d: 4.0 }, steps: upDown(rfB, rfT, { upL: 'Sweep arms wide', holdL: 'Squeeze shoulder blades', downL: 'Cross back slowly' }) };
  const sapT = P(STAND, { pitch: 22, pelvis: [0, 0.97, -0.1], hand: Hc(0.2, 0.62, 0.42), elbow: Dc(0.3, -0.3, -1) });
  const sapB = P(sapT, { hand: Hc(0.2, -0.36, 0.18) });
  M['straight-arm-pd'] = { scene: [{ t: 'cable', z: 0.95, h: 1.95, who: 'both' }], loads: [{ kind: 'latbar', at: 'bar' }], cam: { y: 1.2, az: -85, d: 3.9 }, steps: upDown(sapT, sapB, { ready: 'Arms long overhead', upL: 'Sweep to your thighs', downL: 'Back up into the stretch' }) };
  const pdT = P(STAND, { pitch: 8, hand: Hc(0.1, 0.0, 0.27), elbow: Dc(0.1, -0.3, -1) });
  const pdB = P(pdT, { hand: Hc(0.1, -0.42, 0.16) });
  M['cable-pushdown'] = { scene: [{ t: 'cable', z: 0.62, h: 1.95, who: 'both' }], loads: [{ kind: 'rope', at: 'both' }], cam: { y: 1.2, az: -80 }, steps: upDown(pdT, pdB, { upL: 'Push down to lockout', holdL: 'Squeeze', downL: 'Elbows pinned, come up' }) };
  const oeB = P(STAND, stag, { pitch: 25, hand: Hc(0.05, 0.45, -0.1), elbow: Dc(0.3, 1, 0.3) });
  const oeT = P(oeB, { hand: Hc(0.05, 0.62, 0.52), elbow: Dc(0.3, 1, 0.1) });
  M['cable-oh-ext'] = { scene: [{ t: 'cable', z: -0.95, h: 1.55, who: 'both' }], loads: [{ kind: 'rope', at: 'both' }], cam: { y: 1.2, az: -82, d: 3.9 }, steps: upDown(oeB, oeT, { ready: 'Deep stretch behind the head', upL: 'Extend forward', downL: 'Back into the stretch · 2 s' }) };
  const bcB = P(STAND, stag, { hand: { L: [0.22, 0.95, -0.38] }, grip: { L: [1, 0, 0] }, elbow: { L: [0.1, -0.3, -1] } });
  const bcT = P(bcB, { hand: { L: [0.22, 1.32, -0.02] }, elbow: { L: [0.1, -1, -0.6] } });
  M['bayesian-curl'] = { scene: [{ t: 'cable', x: 0.22, z: -1.0, h: 0.4, who: 'L' }], loads: [{ kind: 'handle', at: 'L' }], uni: true, cam: { y: 1.1, az: -85, d: 3.6 }, steps: upDown(bcB, bcT, { ready: 'Arm behind you — stretch', upL: 'Curl', downL: 'Lower into the stretch' }) };
  const pa = P(STAND, WIDE, { hand: Hc(0.03, 0.04, 0.15), elbow: Dc(0.4, -1, -0.2) });
  const pb = P(pa, { hand: Hc(0.03, 0.06, 0.62) });
  M['pallof'] = { scene: [{ t: 'cable', x: -0.95, z: 0.25, h: 1.25, who: 'both' }], loads: [{ kind: 'handle', at: 'both' }], uni: true, cam: { y: 1.1, az: 0, d: 3.9 }, steps: upDown(pa, pb, { upL: 'Press out — don’t twist', holdL: 'Hold 2 s', downL: 'Back to chest' }) };
  const wcA = P(STAND, WIDE, { yaw: -32, pitch: 6, hand: Hw(0.0, 1.0, 0.0), elbow: Dw(0, -1, -1) });
  wcA.hand = { L: [-0.47, 1.72, 0.2], R: [-0.55, 1.68, 0.12] };
  const wcB = P(wcA, { yaw: 30, pitch: 22, hand: { L: [0.5, 0.6, 0.38], R: [0.42, 0.58, 0.4] } });
  M['woodchop'] = { scene: [{ t: 'cable', x: -0.8, z: -0.15, h: 1.95, who: 'both' }], loads: [{ kind: 'handle', at: 'both' }], uni: true, cam: { y: 1.15, az: -10, d: 4.2 }, steps: upDown(wcA, wcB, { upL: 'Rotate through the trunk', downL: 'Control back up' }) };
  // kneeling
  const kneel = { pelvis: [0, 0.5, 0.0], pitch: 0, neck: 0, foot: Fw(0.12, 0.07, -0.44), knee: Dw(0.05, -0.2, 1), toe: Dw(0, -1, -0.3) };
  const ccA = { ...kneel, pitch: 12, hand: Hc(0.07, 0.37, 0.12), elbow: Dc(0.4, -1, 0.3) };
  const ccB = P(ccA, { pitch: 35, spine: [48, 0, 0], neck: 15, pelvis: [0, 0.49, -0.02] });
  M['cable-crunch'] = { scene: [{ t: 'cable', z: 0.9, h: 1.9, who: 'both' }, { t: 'kneelpad', z: -0.15 }], loads: [{ kind: 'rope', at: 'both' }], cam: { y: 0.7, az: -85, d: 3.4 }, steps: upDown(ccA, ccB, { upL: 'Curl ribs to pelvis', downL: 'Uncurl slowly' }) };
  const lpT = { ...kneel, hand: Hw(0.34, 1.57, 0.18), elbow: Dw(1, -0.4, -0.3) };
  const lpB = P(lpT, { pitch: -10, hand: Hw(0.34, 1.07, 0.12), elbow: Dw(0.6, -1, -0.5) });
  M['lat-pulldown'] = { scene: [{ t: 'cable', z: 0.25, h: 2.25, who: 'both' }, { t: 'kneelpad', z: -0.15 }], loads: [{ kind: 'latbar', at: 'bar' }], cam: { y: 1.15, az: 150, d: 3.6 }, steps: upDown(lpT, lpB, { ready: 'Arms long — stretch the lats', upL: 'Elbows down to your sides', downL: 'Let it pull you up · 2 s' }) };
  const sa = P(kneel, { hand: { L: [-0.05, 1.6, 0.2] }, elbow: { L: [1, -0.3, -0.3] } });
  const saB = P(sa, { hand: { L: [0.3, 1.0, 0.04] }, elbow: { L: [0.3, -1, -0.5] }, spine: [0, 8, 0] });
  M['cable-sa-pulldown'] = { scene: [{ t: 'cable', x: -0.1, z: 0.25, h: 2.25, who: 'L' }, { t: 'kneelpad', z: -0.15 }], loads: [{ kind: 'handle', at: 'L' }], uni: true, cam: { y: 1.1, az: 150, d: 3.6 }, steps: upDown(sa, saB, { ready: 'Reach up and across', upL: 'Elbow to hip', downL: 'Reach back up' }) };
  // seated cable row on a low box
  const rowS = { pelvis: [0, 0.55, -0.32], pitch: 22, neck: -5, foot: Fw(0.14, 0.3, 0.6), knee: Dw(0.2, 1, 0.4), toe: Dw(0, 0.6, 1) };
  const rowA = { ...rowS, hand: Hw(0.07, 0.68, 0.55), elbow: Dw(0.4, -0.5, -1) };
  const rowB = P(rowA, { pitch: -4, hand: Hc(0.07, -0.05, 0.17), elbow: Dc(0.4, -0.3, -1) });
  M['cable-row'] = { scene: [{ t: 'cable', z: 1.1, h: 0.42, who: 'both' }, { t: 'box', w: 0.4, h: 0.4, d: 0.5, z: -0.35, m: 'pad' }, { t: 'box', w: 0.5, h: 0.2, d: 0.08, z: 0.74 }], loads: [{ kind: 'handle', at: 'both' }], cam: { y: 0.8, az: -80, d: 3.6 }, steps: upDown(rowA, rowB, { ready: 'Shoulders reach forward', upL: 'Row to the belly', holdL: 'Squeeze', downL: 'Let the shoulders go forward' }) };
}

// ---------------------------------------------------------------- bodyweight on bars / floor
{
  const hangBase = { foot: Fw(0.1, 0.38, -0.12), knee: Dw(0.05, 0, 1), toe: Dw(0, -1, 0.3) };
  const puB = { ...hangBase, pelvis: [0, 1.15, -0.04], pitch: -4, neck: 0, hand: Hw(0.33, 2.24, 0.0), elbow: Dw(1, -0.3, -0.3) };
  const puT = P(puB, { pelvis: [0, 1.6, -0.1], pitch: -12, neck: 10, foot: Fw(0.1, 0.8, -0.2), elbow: Dw(0.8, -1, -0.5) });
  M['pullup'] = { scene: [{ t: 'pullbar', y: 2.25, z: 0.0 }], cam: { y: 1.55, d: 4.4, az: -50 }, steps: upDown(puB, puT, { ready: 'Full hang', upL: 'Chest to the bar', downL: 'Lower to a full hang · 2 s' }) };
  M['chinup'] = { ...M['pullup'], steps: upDown(P(puB, { hand: Hw(0.18, 2.24, 0.0), elbow: Dw(0.3, -0.3, -1) }), P(puT, { hand: Hw(0.18, 2.24, 0.0), elbow: Dw(0.3, -1, -0.8) }), { ready: 'Palms toward you · full hang', upL: 'Chin over the bar', downL: 'Lower all the way · 2 s' }) };
  const krB = P(puB, { foot: Fw(0.1, 0.32, 0.0) });
  const krT = P(krB, { pitch: -30, pelvis: [0, 1.22, -0.08], foot: Fw(0.1, 1.02, 0.26), knee: Dw(0, 1, 0.6), toe: Dw(0, 0.3, 1) });
  M['hanging-knee-raise'] = { scene: M['pullup'].scene, cam: M['pullup'].cam, steps: upDown(krB, krT, { upL: 'Curl the pelvis up', downL: 'Lower without swinging' }) };
  const dT = { pelvis: [0, 1.36, -0.03], pitch: 6, neck: 0, foot: Fw(0.1, 0.75, -0.22), knee: Dw(0, 0, 1), toe: Dw(0, -1, 0), hand: Hw(0.27, 1.27, 0.05), elbow: Dw(0.2, 0, -1) };
  const dB = P(dT, { pelvis: [0, 1.04, -0.08], pitch: 20, foot: Fw(0.1, 0.45, -0.28) });
  M['dips'] = { scene: [{ t: 'dip', y: 1.25, z: 0.05 }], cam: { y: 1.2, d: 3.8, az: -70 }, steps: downUp(dT, dB, { downL: 'Lower until shoulders stretch', upL: 'Press up' }) };
  // push-up on dumbbells
  const puTop = { pelvis: [0, 0.486, -0.118], pitch: 63, neck: -10, foot: Fw(0.1, 0.07, -0.95), knee: Dw(0, -1, 0), toe: Dw(0, -1, 0.15), hand: Hw(0.24, 0.1, 0.37), grip: Dw(0, 0, 1), elbow: Dw(0.6, 0.4, -0.7) };
  const puBot = P(puTop, { pelvis: [0, 0.25, -0.04], pitch: 79 });
  M['pushup'] = { scene: [{ t: 'mat', z: -0.3 }], loads: [{ kind: 'db', at: 'L' }, { kind: 'db', at: 'R' }], cam: { y: 0.4, az: -78, d: 3.4 }, steps: downUp(puTop, puBot, { downL: 'Chest below the handles', upL: 'Push the floor away' }) };
  const pl = { pelvis: [0, 0.27, -0.14], pitch: 77, neck: -8, foot: Fw(0.1, 0.07, -1.05), knee: Dw(0, -1, 0), toe: Dw(0, -1, 0.15), hand: Hw(0.1, 0.06, 0.3), elbow: Dw(0.1, -1, -0.3), thumb: Dw(0, 0.6, 1) };
  M['plank'] = { scene: [{ t: 'mat', z: -0.3 }], cam: { y: 0.4, az: -80, d: 3.3 }, steps: hold(pl, 'Hold — glutes tight, ribs down') };
  const sp = { pelvis: [-0.07, 0.3, 0], pitch: 0, roll: -77, neck: 0, foot: { L: [-1.0, 0.07, 0.0], R: [-1.0, 0.17, -0.02] }, knee: Dw(0, 0, 1), toe: Dw(0, 0, 1), hand: { L: [0.36, 0.04, 0.22], R: { p: [-0.1, 0.0, 0.05] } }, elbow: { L: [0, -1, 0], R: [0, 1, -0.4] } };
  M['side-plank'] = { scene: [{ t: 'mat', z: 0 }], uni: true, view: 'front', cam: { y: 0.4, az: 0, d: 3.2 }, steps: hold(sp, 'Hold — hips high, straight line') };
  // burpee broad jump
  const bS = P(STAND, { hand: Hc(0.22, -0.35, 0.08) });
  const bDown = { pelvis: [0, 0.5, -0.2], pitch: 40, neck: -20, foot: Fw(0.15, 0.075, 0), knee: Dw(0.3, 0, 1), toe: Dw(0.2, 0, 1), hand: Hw(0.22, 0.06, 0.45), elbow: Dw(0.4, 0, -1) };
  const bPlank = { pelvis: [0, 0.48, -0.1], pitch: 64, neck: -10, foot: Fw(0.12, 0.07, -0.95), knee: Dw(0, -1, 0), toe: Dw(0, -1, 0.15), hand: Hw(0.24, 0.06, 0.4), elbow: Dw(0.6, 0.4, -0.7) };
  const bFloor = P(bPlank, { pelvis: [0, 0.14, -0.06], pitch: 86 });
  const bAir = P(STAND, { pelvis: [0, 1.15, 0.55], pitch: 15, foot: Fw(0.14, 0.35, 0.4), toe: Dw(0.2, -0.8, 1), hand: Hc(0.25, 0.1, 0.3) });
  const bLand = P(bDown, { pelvis: [0, 0.62, 0.65], foot: Fw(0.15, 0.075, 0.85), hand: Hc(0.22, -0.1, 0.35), pitch: 30 });
  M['burpee-broad-jump'] = { scene: [{ t: 'mat', z: 0 }], cam: { y: 0.7, az: -80, d: 4.4 }, steps: [
    { p: bS, m: 0.01, h: 0.3, label: 'Stand' },
    { p: bDown, m: 0.5, h: 0, label: 'Hands down' },
    { p: bPlank, m: 0.35, h: 0, label: 'Jump feet back' },
    { p: bFloor, m: 0.45, h: 0.1, label: 'Chest to the floor' },
    { p: bPlank, m: 0.45, h: 0, label: 'Push up', work: true },
    { p: bDown, m: 0.4, h: 0, label: 'Feet in' },
    { p: bAir, m: 0.35, h: 0, label: 'Jump forward', work: true, ease: 'out' },
    { p: bLand, m: 0.3, h: 0.3, label: 'Land soft' },
    { p: bS, m: 0.8, h: 0.2, label: 'Walk back & repeat' },
  ] };
  const bjS = P(STAND, { hand: Hc(0.22, -0.35, 0.08) });
  const bjDip = P(bjS, { pelvis: [0, 0.68, -0.15], pitch: 30, hand: Hc(0.22, -0.32, -0.12), neck: -20 });
  const bjAir = P(bjS, { pelvis: [0, 1.25, 0.32], foot: Fw(0.15, 0.62, 0.32), toe: Dw(0.2, -0.3, 1), hand: Hc(0.25, 0.1, 0.3), knee: Dw(0.2, 0.3, 1) });
  const bjLand = P(bjS, { pelvis: [0, 0.98, 0.42], foot: Fw(0.15, 0.575, 0.5), pitch: 25, hand: Hc(0.22, -0.1, 0.35) });
  const bjUp = P(bjS, { pelvis: [0, 1.48, 0.5], foot: Fw(0.13, 0.575, 0.5) });
  M['box-jump'] = { scene: [{ t: 'box', w: 0.7, h: 0.5, d: 0.5, z: 0.5 }], cam: { y: 1.0, az: -82, d: 4.4 }, steps: [
    { p: bjS, m: 0.01, h: 0.5, label: 'Ready' },
    { p: bjDip, m: 0.5, h: 0.05, label: 'Arms back, dip' },
    { p: bjAir, m: 0.3, h: 0, label: 'Jump', work: true, ease: 'out' },
    { p: bjLand, m: 0.22, h: 0.3, label: 'Land soft on the box' },
    { p: bjUp, m: 0.6, h: 0.4, label: 'Stand tall' },
    { p: bjS, m: 1.0, h: 0.3, label: 'Step down — don’t jump down' },
  ] };
  // inverted row
  const irB = { pelvis: [0, 0.48, 0.24], pitch: -75, neck: 20, foot: Fw(0.12, 0.075, 1.2), knee: Dw(0, 1, 0), toe: Dw(0, 1, 0.3), hand: Hw(0.3, 1.0, 0.0), elbow: Dw(1, -0.5, 0) };
  const irT = P(irB, { pelvis: [0, 0.43, 0.48], pitch: -61, elbow: Dw(0.5, -1, 0.3) });
  M['inverted-row'] = { scene: [{ t: 'rack', z: 0.0, bar: 1.0 }], cam: { y: 0.7, az: -85, d: 3.7 }, steps: upDown(irB, irT, { ready: 'Body straight, arms long', upL: 'Chest to the bar', downL: 'Lower · 2 s' }) };
  // one-arm dumbbell row: right knee and hand on the bench
  const drB = { pelvis: [0, 0.95, -0.18], pitch: 80, neck: -15, foot: { L: [0.28, 0.075, -0.05], R: [-0.16, 0.53, -0.62] }, knee: { L: [0.3, 0, 1], R: [0, -1, 0] }, toe: { L: [0.2, 0, 1], R: [0, -0.2, -1] }, hand: { L: [0.22, 0.44, 0.28], R: [-0.16, 0.54, 0.42] }, elbow: { L: [0.2, 0.5, -1], R: [-1, 0, -0.2] }, grip: { L: [0, 0, 1] } };
  const drT = P(drB, { hand: { L: [0.22, 0.86, 0.02] } });
  M['db-row'] = { scene: [{ ...BENCH, z: 0.55, len: 1.25 }], loads: [{ kind: 'db', at: 'L' }], uni: true, cam: { y: 0.8, az: -60, d: 3.5 }, steps: upDown(drB, drT, { ready: 'Let the shoulder reach down', upL: 'Row elbow to hip', downL: 'Lower into the stretch · 2 s' }) };
  // barbell row
  const brB = P(STAND, { pelvis: [0, 0.88, -0.26], pitch: 50, neck: -20, knee: Dw(0.15, 0, 1), hand: Hw(0.25, 0.43, 0.2), elbow: Dw(0.4, 0.3, -1) });
  const brT = P(brB, { hand: Hw(0.25, 0.8, 0.06) });
  M['bb-row'] = { loads: [{ kind: 'bb', at: 'bar' }], cam: { y: 0.85, az: -80 }, steps: upDown(brB, brT, { ready: 'Hinge to ~45°', upL: 'Pull to the belly button', downL: 'Lower · 2 s' }) };
  // GHD sit-up: sitting on the pad facing the foot rollers
  const suB = { pelvis: [0, 1.05, 0.16], yaw: 180, pitch: -90, neck: 10, foot: Fw(-0.1, 0.84, -0.58), knee: Dw(0, 1, 0), toe: Dw(0, 0.6, -1), hand: Hc(0.07, 0.13, 0.16), elbow: Dc(1, -0.3, 0) };
  const suT = P(suB, { pitch: 15, neck: -5, hand: Hc(0.18, 0.25, 0.35) });
  M['ghd-situp'] = { scene: [{ t: 'ghd', y: 0.95, z: 0.12, footY: 0.72 }], cam: { y: 1.0, az: -80, d: 3.8 }, steps: upDown(suB, suT, { ready: 'Lean back to parallel', upL: 'Sit up — reach for your feet', downL: 'Lower back with control' }) };
}

// Fallback: a gentle squat with no load.
M._default = { steps: downUp(P(STAND, WIDE), P(STAND, WIDE, { pelvis: [0, 0.6, -0.15], pitch: 25 })) };

export const MOVES = M;
