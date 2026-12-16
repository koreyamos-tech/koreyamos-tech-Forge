// The anatomical figure shared by the Body tab and the exercise demos: real muscles, tendons and bones from the
// Z-Anatomy atlas (CC BY-SA 4.0, derived from BodyParts3D © DBCLS, CC BY-SA 2.1 JP), simplified, grouped into Forge's
// 12 muscle groups and skinned to an 18-bone rig by models/build-lifter.py. Fetched once (~2 MB) and kept for offline use.
import * as THREE from './vendor/three.module.min.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const SCALE = 1.047;   // atlas figure is ~1.72 m; scale to ~1.80 m, the size the movements were laid out for
export const MODEL_PATH = 'models/lifter.bin.gz';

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
    const lm = Object.fromEntries(Object.entries(header.landmarks).map(([k, v]) => [k, V(...v).multiplyScalar(SCALE)]));
    loaded = true;
    return { groups, lm, rig: header.rig };
  })().catch((e) => { modelPromise = null; throw e; }));
}

