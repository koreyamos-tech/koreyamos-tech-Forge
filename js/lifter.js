// The anatomical figure shared by the Body tab and the exercise demos: real muscles, tendons and bones from the
// Z-Anatomy atlas (CC BY-SA 4.0, derived from BodyParts3D © DBCLS, CC BY-SA 2.1 JP), simplified, grouped into Forge's
// 12 muscle groups and skinned to an 18-bone rig by models/build-lifter.py. Fetched once (~2 MB) and kept for offline use.
import * as THREE from './vendor/three.module.min.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const SCALE = 1.047;   // atlas figure is ~1.72 m; scale to ~1.80 m, the size the movements were laid out for
export const MODEL_PATH = 'models/lifter.bin.gz';

// The atlas lays the obliques' flat tendon sheet over the abs, so working abs never lit up in any demo. Drop the
// triangles that sit in front of them (the same cut models/build-body.py makes for the Body tab).
function openAbs(groups) {
  const A = groups.Abs?.getAttribute('position').array; if (!A) return;
  const R = 0.007 * SCALE, key = (x, y) => Math.floor(x / R) * 10007 + Math.floor(y / R), cells = new Map();
  for (let i = 0; i < A.length; i += 3) { const k = key(A[i], A[i + 1]); (cells.get(k) || cells.set(k, []).get(k)).push(i); }
  const covers = (x, y, z) => {                    // in front of (or on) the nearest abs point?
    let best = R * R, at = -1;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of cells.get(key(x + dx * R, y + dy * R)) || []) {
      const d = (A[i] - x) ** 2 + (A[i + 1] - y) ** 2; if (d < best) { best = d; at = i; }
    }
    return at >= 0 && z > 0 && z > A[at + 2] - 0.004 * SCALE;
  };
  for (const name of ['Obliques', 'Tendon', 'other', 'Other']) {
    const g = groups[name]; if (!g) continue;
    const P = g.getAttribute('position').array, I = g.index.array, keep = [];
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
      if (!covers((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3)) keep.push(I[i], I[i + 1], I[i + 2]);
    }
    g.setIndex(new THREE.BufferAttribute(I.constructor.from(keep), 1));
  }
}

// ---------------------------------------------------------------- model
const MODEL_URL = new URL('../models/lifter.bin.gz', import.meta.url).href;
let modelPromise = null, loaded = false;
export const lifterLoaded = () => loaded;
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
    openAbs(groups);
    const lm = Object.fromEntries(Object.entries(header.landmarks).map(([k, v]) => [k, V(...v).multiplyScalar(SCALE)]));
    loaded = true;
    return { groups, lm, rig: header.rig };
  })().catch((e) => { modelPromise = null; throw e; }));
}

