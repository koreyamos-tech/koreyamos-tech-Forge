// 3D exercise demos: an anatomical figure (real muscles, tendons and bones from the Z-Anatomy atlas) rigged to an
// 18-bone skeleton, posed by two-bone IK from keyframed movements (moves.js) so hands stay on the bar and feet on the
// floor. Working muscles light up red (prime movers) and orange (helpers), in the style of strength-training anatomy
// plates. Model: Z-Anatomy (CC BY-SA 4.0), derived from BodyParts3D (© DBCLS, CC BY-SA 2.1 JP); rigged and simplified
// for Forge — see models/build-lifter.py. Loaded once (~2 MB) and cached for offline use on the rig.
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { MOVES } from './moves.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const D = Math.PI / 180;
const SCALE = 1.047;   // atlas figure is ~1.72 m; scale to ~1.80 m, the size the movements were laid out for

// ---------------------------------------------------------------- body dimensions (metres). Filled from the model's landmarks.
export const BODY = {
  hipV: [0.0894, -0.06, 0], spineV: [0, 0.105, -0.035], abdV: [0, 0.133, -0.015], shV: [0.178, 0.249, 0.016], neckV: [0, 0.324, 0.012],
  thigh: 0.443, shin: 0.373, footLen: 0.2, upper: 0.29, fore: 0.263, hand: 0.092, grip: 0.072,
};

// ---------------------------------------------------------------- model
const MODEL_URL = new URL('../../models/lifter.bin.gz', import.meta.url).href;
let modelPromise = null;
export function loadLifter() {
  return (modelPromise ||= (async () => {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`model ${res.status}`);
    if (!('DecompressionStream' in window)) throw new Error('this browser can’t unpack the model');
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const hlen = new Uint32Array(buf, 0, 1)[0];
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
    const base = 4 + hlen, [lo, hi] = header.bounds;
    const groups = {};
    for (const g of header.groups) {
      const q = new Int16Array(buf, base + g.pos, g.count * 3);
      const pos = new Float32Array(g.count * 3);
      for (let i = 0; i < pos.length; i++) { const a = i % 3; pos[i] = (((q[i] + 32768) / 65535) * (hi[a] - lo[a]) + lo[a]) * SCALE; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf.slice(base + g.nor, base + g.nor + g.count * 3)), 3, true));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint8Array(buf, base + g.ji, g.count * 4), 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buf.slice(base + g.jw, base + g.jw + g.count * 4)), 4, true));
      const idx = g.big ? new Uint32Array(buf.slice(base + g.idx, base + g.idx + g.index * 4)) : new Uint16Array(buf.slice(base + g.idx, base + g.idx + g.index * 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      groups[g.name] = geo;
    }
    const lm = Object.fromEntries(Object.entries(header.landmarks).map(([k, v]) => [k, V(...v).multiplyScalar(SCALE)]));
    return { groups, lm, rig: header.rig };
  })().catch((e) => { modelPromise = null; throw e; }));
}

// Rest frames of the 18 rig bones (world position + orientation in the atlas pose) and BODY from the landmarks.
function restRig(lm) {
  const mid = (a, b) => a.clone().add(b).multiplyScalar(0.5);
  const hipMid = mid(lm.hipL, lm.hipR);
  const pelvis = hipMid.clone().add(V(0, 0.06, 0));
  const L4 = V(0, lm['Vertebra L4'].y, lm['Vertebra L4'].z + 0.012), T12 = V(0, lm['Vertebra T12'].y, lm['Vertebra T12'].z + 0.02), C7 = V(0, lm['Vertebra C7'].y, lm['Vertebra C7'].z + 0.01);
  BODY.hipV = [lm.hipL.x, lm.hipL.y - pelvis.y, lm.hipL.z - pelvis.z];
  BODY.spineV = L4.clone().sub(pelvis).toArray();
  BODY.abdV = T12.clone().sub(L4).toArray();
  BODY.shV = lm.shoulderL.clone().sub(T12).toArray();
  BODY.neckV = C7.clone().sub(T12).toArray();
  BODY.thigh = lm.hipL.distanceTo(lm.kneeL); BODY.shin = lm.kneeL.distanceTo(lm.ankleL);
  BODY.upper = lm.shoulderL.distanceTo(lm.elbowL); BODY.fore = lm.elbowL.distanceTo(lm.wristL); BODY.hand = lm.wristL.distanceTo(lm.mcpL);
  const flat = (v) => V(v.x, 0, v.z).normalize();
  BODY.footLen = lm.ankleL.distanceTo(lm.ballL);
  const Z = V(0, 0, 1), I = new THREE.Quaternion();
  const R = {};
  const seg = (name, a, b, front) => { const o = new THREE.Object3D(); placeSeg(o, a, b, front); R[name] = { p: a.clone(), q: o.quaternion.clone() }; };
  R.pelvis = { p: pelvis, q: I.clone() }; R.abdomen = { p: L4, q: I.clone() }; R.chest = { p: T12, q: I.clone() }; R.head = { p: C7, q: I.clone() };
  for (const s of ['L', 'R']) {
    seg('thigh' + s, lm['hip' + s], lm['knee' + s], Z); seg('shin' + s, lm['knee' + s], lm['ankle' + s], Z);
    seg('foot' + s, lm['ankle' + s], lm['ankle' + s].clone().add(flat(lm['ball' + s].clone().sub(lm['ankle' + s]))), lm['knee' + s].clone().sub(lm['ankle' + s]).normalize());
    seg('upper' + s, lm['shoulder' + s], lm['elbow' + s], Z); seg('fore' + s, lm['elbow' + s], lm['wrist' + s], Z);
    seg('hand' + s, lm['wrist' + s], lm['mcp' + s], Z); seg('fingers' + s, lm['mcp' + s], lm['fingertip' + s], Z);
    R['fingersRel' + s] = R['hand' + s].q.clone().invert().multiply(R['fingers' + s].q);
  }
  return R;
}

// ---------------------------------------------------------------- geometry helpers
// Place a group so its local -y runs from a to b and local +z faces `front`.
const _x = V(), _y = V(), _z = V(), _m = new THREE.Matrix4();
function placeSeg(obj, a, b, front) {
  _y.subVectors(a, b).normalize();
  _z.copy(front).addScaledVector(_y, -front.dot(_y));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z).normalize();
  _m.makeBasis(_x, _y, _z);
  obj.quaternion.setFromRotationMatrix(_m);
  obj.position.copy(a);
}

// Two-bone IK: returns the middle joint for root s, target t, lengths a, b and a pole direction.
function ik(s, t, a, b, pole) {
  const d0 = V().subVectors(t, s);
  let d = d0.length();
  const u = d0.clone().normalize();
  d = Math.min(Math.max(d, Math.abs(a - b) + 1e-4), a + b - 1e-4);
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const p = pole.clone().addScaledVector(u, -pole.dot(u));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1);
  p.normalize();
  const mid = s.clone().addScaledVector(u, x).addScaledVector(p, h);
  const end = s.clone().addScaledVector(u, d);
  return { mid, end };
}

// ---------------------------------------------------------------- equipment
function buildEquipment(list, mats) {
  const root = new THREE.Group();
  let g = root;
  const steel = mats.steel, pad = mats.pad, dark = mats.dark;
  const box = (w, h, d, m, p, r) => { const x = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); x.position.set(...p); if (r) x.rotation.set(r[0] * D, r[1] * D, r[2] * D); x.castShadow = true; x.receiveShadow = true; g.add(x); return x; };
  const cyl = (r, h, m, p, rot) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 16), m); x.position.set(...p); if (rot) x.rotation.set(rot[0] * D, rot[1] * D, rot[2] * D); x.castShadow = true; g.add(x); return x; };
  const legs = (x0, x1, z0, z1, top) => { for (const x of [x0, x1]) for (const z of [z0, z1]) cyl(0.02, top, steel, [x, top / 2, z]); };
  const dyn = { cables: [] };
  for (const e of list) {
    g = root;
    if (e.t === 'bench') {
      // flat or inclined pad; seat end at z, back part tilts up at `angle`. ry turns it around the seat end.
      g = new THREE.Group(); g.position.set(e.x ?? 0, 0, e.z ?? 0.3); g.rotation.y = (e.ry || 0) * D; root.add(g);
      const y = e.y ?? 0.44, z0 = 0, len = e.len ?? 1.15;
      if (!e.angle) { box(0.28, 0.06, len, pad, [0, y, z0 - len / 2]); legs(-0.1, 0.1, z0 - 0.1, z0 - len + 0.1, y - 0.03); }
      else {
        box(0.28, 0.06, 0.42, pad, [0, y, z0 - 0.21]);
        const L = e.back ?? 0.8, a = e.angle * D;
        box(0.28, 0.06, L, pad, [0, y + Math.sin(a) * L / 2 + 0.02, z0 - 0.42 - Math.cos(a) * L / 2], [e.angle, 0, 0]);
        legs(-0.1, 0.1, z0 - 0.05, z0 - 0.5, y - 0.03);
        box(0.05, 0.05, 0.6, steel, [0, y * 0.45, z0 - 0.6], [-35, 0, 0]);
      }
    } else if (e.t === 'rack') {
      const z = e.z ?? -0.25, w = 0.62, h = 2.2;
      for (const x of [-w, w]) for (const dz of [0, -0.6]) box(0.06, h, 0.06, steel, [x, h / 2, z + dz]);
      box(w * 2 + 0.06, 0.06, 0.06, steel, [0, h, z]); box(w * 2 + 0.06, 0.06, 0.06, steel, [0, h, z - 0.6]);
      if (e.hooks) for (const x of [-w, w]) box(0.05, 0.05, 0.12, dark, [x, e.hooks, z + 0.06]);
      if (e.bar) { cyl(0.014, 2.0, steel, [0, e.bar, z], [0, 0, 90]); }
    } else if (e.t === 'cable') {
      // column at x, z; pulley at height h; weight stack moves with cable length
      const x = e.x ?? 0, z = e.z ?? -0.9, h = e.h ?? 1.9;
      box(0.08, 2.2, 0.08, steel, [x - 0.18, 1.1, z]); box(0.08, 2.2, 0.08, steel, [x + 0.18, 1.1, z]);
      box(0.44, 0.08, 0.3, steel, [x, 2.2, z]); box(0.5, 0.05, 0.45, dark, [x, 0.025, z]);
      const stack = new THREE.Group();
      for (let i = 0; i < 10; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.042, 0.16), i % 2 ? dark : mats.plate); p.position.y = 0.06 + i * 0.046; p.castShadow = true; stack.add(p); }
      stack.position.set(x, 0, z - 0.02); g.add(stack);
      cyl(0.045, 0.03, dark, [x, h, z + Math.sign(-z || 1) * 0.08], [90, 0, 0]);
      dyn.cables.push({ from: V(x, h, z + Math.sign(-z || 1) * 0.08), stack, top: stack.children.slice(5), who: e.who || 'both' });
    } else if (e.t === 'pullbar') {
      const y = e.y ?? 2.25, z = e.z ?? 0;
      cyl(0.016, 1.4, steel, [0, y, z], [0, 0, 90]);
      for (const x of [-0.7, 0.7]) box(0.06, y + 0.1, 0.06, steel, [x, (y + 0.1) / 2, z - 0.05]);
    } else if (e.t === 'ghd') {
      // pads at hip height on the front, foot plate behind; user faces +z
      const y = e.y ?? 0.95, z = e.z ?? 0.15;
      box(0.38, 0.12, 0.26, pad, [0, y, z]);
      cyl(0.07, 0.32, pad, [0, e.knee ? y - 0.02 : y - 0.12, z + (e.knee ? 0.0 : 0.02)], [0, 0, 90]);
      const fz = e.footZ ?? -0.95;
      box(0.4, 0.04, 0.26, dark, [0, e.footY ?? 0.32, z + fz]);
      cyl(0.055, 0.3, pad, [0, (e.footY ?? 0.32) + 0.17, z + fz + 0.07], [0, 0, 90]);
      box(0.06, 0.06, 1.3, steel, [0, 0.3, z - 0.45], [-12, 0, 0]);
      box(0.06, y, 0.06, steel, [0, y / 2, z]); box(0.7, 0.05, 0.06, steel, [0, 0.03, z]); box(0.7, 0.05, 0.06, steel, [0, 0.03, z - 1.0]);
    } else if (e.t === 'box') {
      box(e.w ?? 0.6, e.h ?? 0.5, e.d ?? 0.45, e.m === 'pad' ? pad : mats.wood, [e.x ?? 0, (e.h ?? 0.5) / 2, e.z ?? 0.45]);
    } else if (e.t === 'dip') {
      for (const x of [-0.27, 0.27]) { cyl(0.02, 0.55, steel, [x, e.y ?? 1.25, e.z ?? 0.05], [90, 0, 0]); box(0.05, e.y ?? 1.25, 0.05, steel, [x, (e.y ?? 1.25) / 2, (e.z ?? 0.05) - 0.27]); }
    } else if (e.t === 'legpress') {
      box(0.5, 0.08, 0.6, pad, [0, 0.42, -0.15], [0, 0, 0]);
      box(0.5, 0.08, 0.75, pad, [0, 0.72, -0.5], [-50, 0, 0]);
      box(0.12, 0.12, 2.0, steel, [0.4, 0.35, 0.3], [-25, 0, 0]); box(0.12, 0.12, 2.0, steel, [-0.4, 0.35, 0.3], [-25, 0, 0]);
      dyn.sled = box(0.62, 0.62, 0.05, dark, [0, 0.9, 0.85], [-30, 0, 0]);
    } else if (e.t === 'legext' || e.t === 'legcurl') {
      box(0.45, 0.1, 0.5, pad, [0, 0.5, -0.05]);
      box(0.45, 0.65, 0.1, pad, [0, 0.85, -0.38], [-8, 0, 0]);
      box(0.06, 0.5, 0.06, steel, [0, 0.25, -0.1]);
      dyn.roller = cyl(0.045, 0.3, pad, [0, 0.12, 0.5], [0, 0, 90]);
      dyn.rollerSide = e.t === 'legext' ? 1 : -1;
      if (e.t === 'legcurl') box(0.3, 0.08, 0.12, pad, [0, 0.66, 0.2]);
    } else if (e.t === 'wall') {
      box(1.6, 3.2, 0.08, mats.wall, [0, 1.6, e.z ?? 0.95]);
      cyl(0.18, 0.04, mats.plate, [0, 3.0, (e.z ?? 0.95) - 0.06], [90, 0, 0]);
    } else if (e.t === 'step') {
      box(0.5, 0.06, 0.25, mats.plate, [0, 0.03, e.z ?? 0.05]);
    } else if (e.t === 'mat') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(e.w ?? 0.7, 0.012, e.d ?? 1.9), mats.mat); m.position.set(0, 0.006, e.z ?? 0); m.receiveShadow = true; g.add(m);
    } else if (e.t === 'kneelpad') {
      box(0.4, 0.05, 0.3, pad, [0, 0.025, e.z ?? 0]);
    }
  }
  return { group: root, dyn };
}

// Hand-held loads.
function buildLoad(kind, mats) {
  const g = new THREE.Group();
  const add = (m) => { m.castShadow = true; g.add(m); return m; };
  if (kind === 'bb' || kind === 'bbEmpty') {
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.0, 12), mats.steel)).rotation.z = 90 * D;
    if (kind === 'bb') for (const s of [-1, 1]) {
      for (const [w, r] of [[0.05, 0.225], [0.03, 0.17]]) { const p = add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 28), mats.plate)); p.rotation.z = 90 * D; p.position.x = s * (0.72 + (r < 0.2 ? 0.045 : 0)); }
      const c = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 12), mats.steel)); c.rotation.z = 90 * D; c.position.x = s * 0.66;
    }
  } else if (kind === 'db') {
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 10), mats.steel)).rotation.z = 90 * D;
    for (const s of [-1, 1]) { const h = add(new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.07, 6), mats.dark)); h.rotation.z = 90 * D; h.position.x = s * 0.11; }
  } else if (kind === 'kb') {
    add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), mats.dark)).position.y = -0.13;
    const h = add(new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 8, 20, Math.PI), mats.dark)); h.position.y = -0.04; h.rotation.z = Math.PI;
  } else if (kind === 'ball') {
    add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), mats.ball));
  } else if (kind === 'handle' || kind === 'rope') {
    if (kind === 'rope') for (const s of [-1, 1]) { const r = add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 8), mats.rope)); r.position.x = s * 0.06; r.rotation.z = s * 70 * D; }
    else add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 10), mats.dark)).rotation.z = 90 * D;
  } else if (kind === 'latbar') {
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.1, 10), mats.steel)).rotation.z = 90 * D;
  }
  return g;
}

// ---------------------------------------------------------------- pose solving
const sides = ['L', 'R'];
const sgn = { L: 1, R: -1 };
const vecS = (a, s = 1) => V(a[0] * s, a[1], a[2]);
function torso(p) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((p.pitch || 0) * D, (p.yaw || 0) * D, (p.roll || 0) * D, 'YXZ'));
  const pelvisPos = V(...p.pelvis);
  const sp = p.spine || [0, 0, 0];
  const half = new THREE.Quaternion().setFromEuler(new THREE.Euler(sp[0] * D / 2, sp[2] * D / 2, sp[1] * D / 2, 'YXZ'));
  const qAbd = q.clone().multiply(half);
  const qChest = qAbd.clone().multiply(half);
  const spineJ = pelvisPos.clone().add(vecS(BODY.spineV).applyQuaternion(q));
  const chestJ = spineJ.clone().add(vecS(BODY.abdV).applyQuaternion(qAbd));
  return { q, qAbd, qChest, pelvisPos, spineJ, chestJ };
}
function resolve(spec, T) {
  if (Array.isArray(spec)) return V(...spec);
  if (spec.c) return T.chestJ.clone().add(V(...spec.c).applyQuaternion(T.qChest));
  if (spec.p) return T.pelvisPos.clone().add(V(...spec.p).applyQuaternion(T.q));
  return V();
}
const resolveDir = (spec, T) => (Array.isArray(spec) ? V(...spec) : spec.c ? V(...spec.c).applyQuaternion(T.qChest) : spec.p ? V(...spec.p).applyQuaternion(T.q) : V(0, 0, 1)).normalize();
const lerp = (a, b, t) => a + (b - a) * t;
const lerpArr = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
function lerpSpec(a, b, t, Ta, Tb) {
  if (a == null) return b; if (b == null) return a;
  const fa = Array.isArray(a) ? 'w' : Object.keys(a)[0], fb = Array.isArray(b) ? 'w' : Object.keys(b)[0];
  if (fa === fb) return fa === 'w' ? lerpArr(a, b, t) : { [fa]: lerpArr(a[fa], b[fb], t) };
  return resolve(a, Ta).lerp(resolve(b, Tb), t).toArray();
}
function blend(A, B, t) {
  if (t <= 0) return A; if (t >= 1) return B;
  const Ta = torso(A), Tb = torso(B);
  const out = { ...B };
  for (const k of ['pitch', 'yaw', 'roll', 'neck']) out[k] = lerp(A[k] || 0, B[k] || 0, t);
  out.pelvis = lerpArr(A.pelvis, B.pelvis, t);
  out.spine = lerpArr(A.spine || [0, 0, 0], B.spine || [0, 0, 0], t);
  for (const k of ['hand', 'foot', 'elbow', 'knee', 'toe', 'grip', 'thumb']) {
    if (!A[k] && !B[k]) continue;
    out[k] = {};
    for (const s of ['L', 'R', 'C']) { const a = A[k]?.[s], b = B[k]?.[s]; if (a == null && b == null) continue; out[k][s] = lerpSpec(a, b, t, Ta, Tb); }
  }
  return out;
}

// ---------------------------------------------------------------- the viewer
const MUSCLES = ['Chest', 'Shoulders', 'Back', 'Biceps', 'Triceps', 'Forearms', 'Abs', 'Obliques', 'Glutes', 'Quads', 'Hamstrings', 'Calves'];
const TINT = { rest: 0x93584f, primary: 0xe8321c, secondary: 0xf08a3c, other: 0x8a5249, tendon: 0xe9e1d3, bone: 0xe4d8c2 };

export function createDemo(canvas, { onPhase, onStatus } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171b);
  scene.fog = new THREE.Fog(0x15171b, 7, 14);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 40);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.enablePan = false; controls.minDistance = 1.4; controls.maxDistance = 6.5;
  controls.maxPolarAngle = 88 * D;
  // Studio lighting in the style of anatomy plates: warm key from the front-left, cool fill, warm rim to separate the muscle bellies.
  scene.add(new THREE.HemisphereLight(0xf4f1ec, 0x2a2220, 0.95));
  const key = new THREE.DirectionalLight(0xfff3e6, 2.5);
  key.position.set(-2.2, 4.2, 3); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.8, bottom: -1, near: 0.5, far: 12 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6); fill.position.set(2.5, 1.5, 2); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffcfa8, 1.3); rim.position.set(1, 2.5, -3.5); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4.5, 64), new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(9, 18, 0x30343b, 0x292c32); grid.position.y = 0.002; scene.add(grid);

  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0, ...o });
  const tissue = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.46, clearcoat: 0.45, clearcoatRoughness: 0.4, sheen: 0.5, sheenColor: new THREE.Color(0xffc8b8), sheenRoughness: 0.5, ...o });
  const mats = {
    muscle: Object.fromEntries(MUSCLES.map((m) => [m, tissue(TINT.rest)])),
    other: tissue(TINT.other), tendon: tissue(TINT.tendon, { roughness: 0.32, sheen: 0.2 }), bone: std(TINT.bone, { roughness: 0.68 }),
    steel: std(0xc8ccd2, { metalness: 0.85, roughness: 0.3 }), dark: std(0x2c2f35, { metalness: 0.4, roughness: 0.45 }),
    plate: std(0x1d1f23, { roughness: 0.6 }), pad: std(0x3a2a24, { roughness: 0.8 }), wood: std(0x8a6a48, { roughness: 0.85 }),
    rope: std(0x2b2b2b, { roughness: 0.9 }), ball: std(0x3d5a7a, { roughness: 0.8 }), wall: std(0x2a2e35, { roughness: 0.9 }), mat: std(0x2f3a33, { roughness: 1 }),
  };

  // Rig: 18 bones, flat (each bone's world transform is set directly from the IK solution).
  const RIG = ['pelvis', 'abdomen', 'chest', 'head', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
    'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'fingersL', 'fingersR'];
  const bones = RIG.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
  const B = Object.fromEntries(RIG.map((n, i) => [n, bones[i]]));
  const figure = new THREE.Group(); scene.add(figure);
  bones.forEach((b) => figure.add(b));
  let rest = null, ready = false;
  const J = {};   // world joint positions this frame (ankles, knees, wrists…) for equipment that follows the body
  loadLifter().then(({ groups, lm }) => {
    rest = restRig(lm);
    const inv = RIG.map((n) => new THREE.Matrix4().compose(rest[n].p, rest[n].q, V(1, 1, 1)).invert());
    const skeleton = new THREE.Skeleton(bones, inv);
    for (const [name, geo] of Object.entries(groups)) {
      const mat = name === 'Bone' ? mats.bone : name === 'Tendon' ? mats.tendon : mats.muscle[name] || mats.other;
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.castShadow = true; mesh.frustumCulled = false;
      figure.add(mesh);
    }
    ready = true; onStatus?.(null);
    if (move) apply(poseAt(pausedAt).pose);
  }).catch((e) => onStatus?.(`Couldn’t load the 3D anatomy (${e.message}).`));
  if (!modelPromise || !ready) onStatus?.('Loading 3D anatomy…');

  let equip = null, loads = [], cableLines = [], move = null, ex = null;
  let t0 = performance.now(), speed = 1, playing = true, raf = 0, lastPhase = '', pausedAt = 0;

  function setMove(exercise) {
    ex = exercise;
    move = MOVES[exercise.id] || MOVES._default;
    if (equip) scene.remove(equip.group);
    loads.forEach((l) => scene.remove(l.obj)); loads = [];
    cableLines.forEach((l) => scene.remove(l)); cableLines = [];
    equip = buildEquipment(move.scene || [], mats);
    scene.add(equip.group);
    for (const l of move.loads || []) { const obj = buildLoad(l.kind, mats); scene.add(obj); loads.push({ ...l, obj }); }
    for (const c of equip.dyn.cables) {
      const geo = new THREE.BufferGeometry().setFromPoints([V(), V()]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x0c0c0c }));
      line.frustumCulled = false; scene.add(line); cableLines.push(line); c.base = null;
    }
    // Prime movers red, helpers orange, the rest a muted muscle tone — as in strength-training anatomy plates.
    for (const [m, mat] of Object.entries(mats.muscle)) {
      const w = exercise.muscles?.[m] || 0;
      mat.color.setHex(w >= 0.9 ? TINT.primary : w >= 0.4 ? TINT.secondary : TINT.rest);
      mat.emissive.setHex(w >= 0.9 ? 0x5a0a00 : w >= 0.4 ? 0x3a1800 : 0x000000);
      mat.userData.w = w;
    }
    view(move.view || 'side');
    t0 = performance.now(); pausedAt = 0; lastPhase = '';
  }

  function view(name) {
    const c = move?.cam || {};
    const ty = c.y ?? 0.95, dist = c.d ?? 3.4;
    const az = { side: c.az ?? -62, front: 0, back: 180, top: -40, me: 180 + (c.az ?? -62) * 0.25 }[name] ?? -62;
    const el = name === 'top' ? 55 : name === 'me' ? 22 : c.el ?? 12;
    const a = az * D, e = el * D;
    controls.target.set(0, ty, c.z ?? 0);
    camera.position.set(Math.sin(a) * Math.cos(e) * dist, ty + Math.sin(e) * dist, (c.z ?? 0) + Math.cos(a) * Math.cos(e) * dist);
    controls.update();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }

  // Timeline: each step moves from the previous pose over `m` s, then holds `h` s.
  function poseAt(time) {
    const steps = move.steps;
    const total = steps.reduce((a, s) => a + (s.m || 0) + (s.h || 0), 0);
    let t = (time % total + total) % total;
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i], prev = steps[(i - 1 + steps.length) % steps.length];
      if (t < s.m) { const k = t / s.m; const e = s.ease === 'lin' ? k : s.ease === 'out' ? 1 - (1 - k) ** 2 : k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; return { pose: blend(prev.p, s.p, e), label: s.label, work: !!s.work, k: e, left: s.m - t, step: i }; }
      t -= s.m;
      if (t < (s.h || 0)) return { pose: s.p, label: s.hl || s.label, work: false, k: 1, left: s.h - t, step: i };
      t -= s.h || 0;
    }
    return { pose: steps[0].p, label: '', work: false, step: 0 };
  }

  const qa = new THREE.Quaternion(), tmpO = new THREE.Object3D();
  const setBone = (name, pos, q) => { B[name].position.copy(pos); B[name].quaternion.copy(q); };
  const segQ = (a, b, front) => { placeSeg(tmpO, a, b, front); return tmpO.quaternion.clone(); };
  // Which way each thumb points decides how the hand is turned (overhand, underhand, neutral).
  function thumbDir(P, s, T, h, other, fwdC, holding) {
    if (P.thumb?.[s]) return resolveDir(P.thumb[s], T);
    const medial = other.clone().normalize();
    const lateral = medial.clone().negate();
    const under = move.palm === 'under';
    const barLoad = (move.loads || []).some((l) => l.at === 'bar') || move.palm === 'over' || under;
    if (barLoad) return under ? lateral : medial;
    if (holding && P.grip?.[s]) {
      const g = resolveDir(P.grip[s], T);
      const want = under ? lateral : medial.clone().add(fwdC.clone().multiplyScalar(1.5));
      return g.dot(want) >= 0 ? g : g.negate();
    }
    if (holding && P.grip?.C) { const g = resolveDir(P.grip.C, T); return g.dot(fwdC) >= 0 ? g : g.negate(); }
    return fwdC.clone();
  }

  function apply(P) {
    const T = torso(P);
    const fwdP = V(0, 0, 1).applyQuaternion(T.q), fwdC = V(0, 0, 1).applyQuaternion(T.qChest);
    const qHead = T.qChest.clone().multiply(qa.setFromEuler(new THREE.Euler((P.neck || 0) * D, 0, 0)));
    const neckBase = T.chestJ.clone().add(vecS(BODY.neckV).applyQuaternion(T.qChest));
    setBone('pelvis', T.pelvisPos, T.q); setBone('abdomen', T.spineJ, T.qAbd); setBone('chest', T.chestJ, T.qChest); setBone('head', neckBase, qHead);
    const holding = { L: false, R: false };
    for (const l of move.loads || []) { if (l.at === 'L' || l.at === 'R') holding[l.at] = true; if (l.at === 'bar' || l.at === 'both') holding.L = holding.R = true; }
    for (const sc of move.scene || []) if (['pullbar', 'dip', 'rack'].includes(sc.t) && (sc.t !== 'rack' || sc.bar)) holding.L = holding.R = true;
    if (move.grip) Object.assign(holding, move.grip);
    const arms = {};
    for (const s of sides) {
      // legs
      const hip = T.pelvisPos.clone().add(vecS(BODY.hipV, sgn[s]).applyQuaternion(T.q));
      const ankleT = resolve(P.foot?.[s] ?? [sgn[s] * 0.12, 0.08, -0.02], T);
      const kp = P.knee?.[s] ? resolveDir(P.knee[s], T) : fwdP.clone().add(V(sgn[s] * 0.15, 0, 0));
      const L = ik(hip, ankleT, BODY.thigh, BODY.shin, kp);
      setBone('thigh' + s, hip, segQ(hip, L.mid, kp)); setBone('shin' + s, L.mid, segQ(L.mid, L.end, kp));
      let toe = P.toe?.[s] ? resolveDir(P.toe[s], T) : V(kp.x, 0, kp.z);
      if (toe.lengthSq() < 1e-4) toe = V(0, 0, 1);
      toe.normalize();
      const shinDir = L.mid.clone().sub(L.end).normalize();
      setBone('foot' + s, L.end, segQ(L.end, L.end.clone().addScaledVector(toe, BODY.footLen), shinDir));
      J['hip' + s] = hip; J['knee' + s] = L.mid; J['ankle' + s] = L.end;
      // arms (IK to the grip point in the palm)
      const sh = T.chestJ.clone().add(vecS(BODY.shV, sgn[s]).applyQuaternion(T.qChest));
      const gripT = resolve(P.hand?.[s] ?? { c: [sgn[s] * 0.22, -0.4, 0.02] }, T);
      const ep = P.elbow?.[s] ? resolveDir(P.elbow[s], T) : fwdC.clone().negate().add(V(sgn[s] * 0.25, -0.2, 0).applyQuaternion(T.qChest));
      const A = ik(sh, gripT, BODY.upper, BODY.fore + BODY.grip, ep);
      arms[s] = { sh, A, ep };
    }
    for (const s of sides) {
      const { sh, A, ep } = arms[s], o = sides.find((x) => x !== s);
      const h = A.end.clone().sub(A.mid).normalize();
      const wrist = A.mid.clone().addScaledVector(h, BODY.fore);
      const other = arms[o].A.end.clone().sub(A.end);
      if (other.lengthSq() < 1e-6) other.set(-sgn[s], 0, 0);
      let t = thumbDir(P, s, T, h, other, fwdC, holding[s]);
      t.addScaledVector(h, -t.dot(h)); if (t.lengthSq() < 1e-6) t = fwdC.clone(); t.normalize();
      const palm = h.clone().cross(t).multiplyScalar(sgn[s]).normalize();          // palm normal
      const armFront = ep.clone().negate();
      setBone('upper' + s, sh, segQ(sh, A.mid, armFront));
      const foreFront = armFront.clone().addScaledVector(h, -armFront.dot(h)).normalize().add(palm).normalize();   // half the forearm twist
      setBone('fore' + s, A.mid, segQ(A.mid, wrist, foreFront));
      const qHand = segQ(wrist, wrist.clone().addScaledVector(h, BODY.hand), palm);
      setBone('hand' + s, wrist, qHand);
      const mcp = wrist.clone().addScaledVector(h, BODY.hand);
      const curl = holding[s] ? (move.curl ?? 75) : 12;
      const qF = qHand.clone().multiply(rest ? rest['fingersRel' + s] : new THREE.Quaternion()).multiply(qa.setFromAxisAngle(V(1, 0, 0), -curl * D));
      setBone('fingers' + s, mcp, qF);
      J['wrist' + s] = wrist; J['elbow' + s] = A.mid; J['shoulder' + s] = sh;
      J['grip' + s] = { at: wrist.clone().addScaledVector(h, BODY.grip).addScaledVector(palm, 0.028), dir: h, front: palm, thumb: t };
    }
    figure.updateMatrixWorld(true);
    const grips = { L: J.gripL, R: J.gripR };
    // loads
    for (const l of loads) {
      const o = l.obj;
      if (l.at === 'bar') {
        const mid = grips.L.at.clone().add(grips.R.at).multiplyScalar(0.5);
        const ax = grips.L.at.clone().sub(grips.R.at).normalize();
        o.position.copy(mid).addScaledVector(grips.L.front, l.off ?? 0);
        o.quaternion.setFromUnitVectors(V(1, 0, 0), ax);
      } else if (l.at === 'L' || l.at === 'R') {
        const g = grips[l.at];
        o.position.copy(g.at);
        o.quaternion.setFromUnitVectors(V(1, 0, 0), g.thumb.clone());
        if (l.kind === 'kb') o.quaternion.setFromUnitVectors(V(0, -1, 0), g.dir);
      } else if (l.at === 'both') {
        const mid = grips.L.at.clone().add(grips.R.at).multiplyScalar(0.5);
        o.position.copy(mid);
        if (l.off) o.position.add(resolve({ c: l.off }, T).sub(T.chestJ));
        if (l.kind === 'db') o.quaternion.setFromUnitVectors(V(1, 0, 0), resolveDir(P.grip?.C ?? { c: [0, 1, 0] }, T));
        if (l.kind === 'kb') o.quaternion.setFromUnitVectors(V(0, -1, 0), grips.L.dir.clone().add(grips.R.dir).normalize());
      } else if (l.at === 'chest') {
        o.position.copy(resolve({ c: l.off }, T)); o.quaternion.copy(T.qChest);
      } else if (l.at === 'pelvis') {
        o.position.copy(resolve({ p: l.off }, T)); o.quaternion.copy(T.q);
      }
    }
    // cables from each pulley to the hand(s) or ankle; the weight stack rises as the cable is pulled out
    const ankleMid = J.ankleL.clone().add(J.ankleR).multiplyScalar(0.5);
    equip.dyn.cables.forEach((c, i) => {
      const who = c.who;
      const g = who === 'both' ? grips.L.at.clone().add(grips.R.at).multiplyScalar(0.5)
        : who === 'footL' ? J.ankleL.clone() : who === 'footR' ? J.ankleR.clone() : grips[who].at.clone();
      const pos = cableLines[i].geometry.attributes.position;
      pos.setXYZ(0, c.from.x, c.from.y, c.from.z); pos.setXYZ(1, g.x, g.y, g.z); pos.needsUpdate = true;
      const len = c.from.distanceTo(g);
      if (c.base == null || len < c.base) c.base = len;
      const lift = Math.max(0, Math.min(0.5, (len - c.base) * 0.6));
      c.top.forEach((p, j) => { p.position.y = 0.06 + (j + 5) * 0.046 + lift; });
    });
    if (equip.dyn.sled) {
      const toe = J.ankleL.clone().sub(J.kneeL).normalize();
      equip.dyn.sled.position.copy(ankleMid).addScaledVector(toe, 0.07).add(V(0, 0.06, 0));
    }
    if (equip.dyn.roller && P.rollerAt) {
      const shin = J.ankleL.clone().sub(J.kneeL).normalize();
      const front = V(0, shin.z, -shin.y);
      equip.dyn.roller.position.copy(ankleMid).addScaledVector(shin, -0.06).addScaledVector(front, 0.075 * equip.dyn.rollerSide);
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!canvas.isConnected || !canvas.offsetParent) { stop(); return; }   // sheet closed or canvas removed: stop drawing (saves battery)
    resize();
    const time = playing ? (now - t0) / 1000 * speed : pausedAt;
    if (playing) pausedAt = time;
    const st = poseAt(time);
    if (ready) apply(st.pose);
    // working muscles glow brighter during the effort phase
    const pulse = st.work ? 0.55 + 0.45 * Math.sin(now / 160) : 0.2;
    for (const mat of Object.values(mats.muscle)) if (mat.userData.w >= 0.4) mat.emissiveIntensity = pulse * (mat.userData.w >= 0.9 ? 1 : 0.7);
    if (st.label !== lastPhase) { lastPhase = st.label; onPhase?.(st.label || '', st.work); }
    controls.update();
    renderer.render(scene, camera);
  }
  function start() { if (!raf) raf = requestAnimationFrame(frame); }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  return {
    show(exercise) { setMove(exercise); start(); },
    play() { if (!playing) { playing = true; t0 = performance.now() - pausedAt * 1000 / speed; } },
    pause() { playing = false; },
    get playing() { return playing; },
    setSpeed(s) { const cur = pausedAt; speed = s; t0 = performance.now() - cur * 1000 / speed; },
    seek(t) { pausedAt = t; t0 = performance.now() - t * 1000 / speed; },
    get time() { return pausedAt; },
    view: (n) => view(n),
    ready: () => loadLifter(),
    start, stop,
    dispose() { stop(); renderer.dispose(); },
    _cam: (pos, target) => { controls.target.set(...target); camera.position.set(...pos); controls.update(); renderer.render(scene, camera); },
    _poseAt: (t) => { pausedAt = t; const st = poseAt(t); if (ready) apply(st.pose); renderer.render(scene, camera); return st; },
  };
}
