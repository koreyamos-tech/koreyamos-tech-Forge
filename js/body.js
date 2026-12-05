// Body tab: a 3D figure colored by muscle fatigue (Tonal muscle readiness + Forge rides/runs),
// with a time scrubber that shows colors fading as muscles recover.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

export const MUSCLES = ['Chest', 'Shoulders', 'Back', 'Biceps', 'Triceps', 'Forearms', 'Abs', 'Obliques', 'Glutes', 'Quads', 'Hamstrings', 'Calves'];
const TAU_H = 30;          // recovery time constant (hours): ~80% ready two days after a max session
const READY_AT = 20;       // fatigue % considered "ready"

// ---------------------------------------------------------------- fatigue model
// tonal: cached relay payload; rides: Forge history entries ({ sport, startedAt, summary:{ tss } })
export function fatigueNow(tonal, rides) {
  const now = Date.now();
  const f = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  const src = Object.fromEntries(MUSCLES.map((m) => [m, []]));
  if (tonal?.readiness) {
    const hrs = Math.max(0, (now - Date.parse(tonal.fetchedAt || now)) / 3600e3);
    for (const m of MUSCLES) {
      const r = tonal.readiness[m];
      if (typeof r === 'number') f[m] = (100 - r) * Math.exp(-hrs / TAU_H);
    }
  }
  const W = { bike: { Quads: 1, Glutes: 0.8, Hamstrings: 0.5, Calves: 0.4 }, run: { Calves: 1, Quads: 0.8, Hamstrings: 0.8, Glutes: 0.7 } };
  for (const r of rides || []) {
    const h = (now - r.startedAt) / 3600e3;
    if (h < 0 || h > 96) continue;
    const load = Math.min(70, (r.summary?.tss || 0) * 0.7) * Math.exp(-h / 24);
    for (const [m, w] of Object.entries(W[r.sport] || {})) {
      const add = load * w;
      if (add < 2) continue;
      f[m] = 100 * (1 - (1 - f[m] / 100) * (1 - add / 100));
    }
  }
  // Which recent workouts touched each muscle (for the tap card and the list).
  for (const w of (tonal?.workouts || []).slice(0, 8)) {
    if ((now - Date.parse(w.start)) / 3600e3 > 96) continue;
    for (const m of musclesOf(w)) src[m]?.push(w.name);
  }
  for (const r of rides || []) {
    if ((now - r.startedAt) / 3600e3 > 96) continue;
    for (const m of Object.keys(W[r.sport] || {})) src[m].push(r.name);
  }
  return { f, src };
}

export function musclesOf(w) {
  if (Array.isArray(w.muscles) && w.muscles.length) {
    return w.muscles.slice().sort((a, b) => b.value - a.value).filter((m) => m.value > 0).map((m) => canon(m.group)).filter(Boolean);
  }
  const t = `${w.targetArea || ''} ${w.name || ''}`.toLowerCase();
  const out = new Set();
  if (/back|pull|row/.test(t)) out.add('Back');
  if (/bicep|arm|pull/.test(t)) out.add('Biceps');
  if (/chest|push|press/.test(t)) { out.add('Chest'); out.add('Triceps'); }
  if (/tricep/.test(t)) out.add('Triceps');
  if (/shoulder|delt/.test(t)) out.add('Shoulders');
  if (/core|abs/.test(t)) { out.add('Abs'); out.add('Obliques'); }
  if (/lower|leg|glute|squat|dead/.test(t)) ['Quads', 'Glutes', 'Hamstrings'].forEach((m) => out.add(m));
  if (/full/.test(t)) ['Chest', 'Back', 'Quads', 'Glutes', 'Shoulders'].forEach((m) => out.add(m));
  if (/upper/.test(t) && !out.size) ['Chest', 'Back', 'Shoulders'].forEach((m) => out.add(m));
  return [...out];
}

const canon = (g) => {
  const s = String(g || '').toLowerCase();
  return MUSCLES.find((m) => s.startsWith(m.toLowerCase().slice(0, 4))) || ({ lats: 'Back', traps: 'Back', delts: 'Shoulders', deltoids: 'Shoulders', hams: 'Hamstrings' })[s] || null;
};

export const project = (f, hours) => Object.fromEntries(Object.entries(f).map(([m, v]) => [m, v * Math.exp(-hours / TAU_H)]));
export const hoursToReady = (v) => (v <= READY_AT ? 0 : TAU_H * Math.log(v / READY_AT));

// Fresh → recovering → fatigued. Low fatigue fades to the figure's neutral tone.
const STOPS = [[0, [0xc9, 0xc3, 0xbb]], [18, [0x3f, 0x8c, 0xff]], [40, [0x2f, 0xbf, 0x71]], [60, [0xf2, 0xc2, 0x30]], [80, [0xff, 0x8a, 0x3d]], [100, [0xff, 0x3b, 0x4b]]];
export function fatigueRGB(v) {
  v = Math.max(0, Math.min(100, v));
  for (let i = 1; i < STOPS.length; i++) {
    if (v <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
      const t = (v - a) / (b - a);
      return ca.map((c, k) => Math.round(c + (cb[k] - c) * t));
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const fatigueCSS = (v) => `rgb(${fatigueRGB(v).join(',')})`;

// ---------------------------------------------------------------- 3D anatomy
// Model: BodyParts3D 4.0 (© DBCLS, CC BY 4.0), simplified and grouped into Tonal's muscle groups.
async function loadAnatomy(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model ${res.status}`);
  let buf;
  if ('DecompressionStream' in window) buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  else throw new Error('this browser can’t unpack the model');
  const hlen = new Uint32Array(buf, 0, 1)[0];
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
  const base = 4 + hlen;
  const [lo, hi] = header.bounds;
  const out = {};
  for (const g of header.groups) {
    const q = new Int16Array(buf, base + g.pos, g.count * 3);
    const pos = new Float32Array(g.count * 3);
    for (let i = 0; i < pos.length; i++) { const a = i % 3; pos[i] = ((q[i] + 32768) / 65535) * (hi[a] - lo[a]) + lo[a]; }
    const nor = new Int8Array(buf, base + g.nor, g.count * 3);
    const idx = g.big ? new Uint32Array(buf, base + g.idx, g.index) : new Uint16Array(buf, base + g.idx, g.index);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(nor), 3, true));
    geo.setIndex(new THREE.BufferAttribute(g.big ? new Uint32Array(idx) : new Uint16Array(idx), 1));
    geo.computeBoundingSphere();
    out[g.name] = geo;
  }
  return out;
}

// Clay-white sculpture for fresh tissue; fatigue heats it up.
const CLAY = [0xc9, 0xc3, 0xbb];
function tint(v) {
  if (v < 12) return CLAY;
  const c = fatigueRGB(v), t = Math.min(1, (v - 12) / 25);
  return CLAY.map((x, i) => Math.round(x + (c[i] - x) * t));
}

export function createBody(canvas, onPick, onStatus) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
  camera.position.set(0.9, 1.05, 3.9);

  scene.add(new THREE.HemisphereLight(0xf2f4ff, 0x30261f, 1.25));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.6); key.position.set(1.6, 2.8, 2.4); scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.8); fill.position.set(-2, 1.2, 1.5); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffb27a, 1.6); rim.position.set(-1.5, 2.2, -2.6); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x9fc4ff, 1.0); rim2.position.set(2, 1.5, -2.5); scene.add(rim2);

  const g = document.createElement('canvas'); g.width = g.height = 128;
  const gc = g.getContext('2d'); const grad = gc.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,106,43,0.32)'); grad.addColorStop(1, 'rgba(255,106,43,0)'); gc.fillStyle = grad; gc.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.6, 48), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(g), transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.004; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);
  const meshes = {};
  let current = {}, picked = null, ready = false;

  onStatus?.('Loading anatomy…');
  loadAnatomy('models/anatomy.bin.gz').then((geos) => {
    for (const [name, geo] of Object.entries(geos)) {
      const isBone = name === 'Bone';
      const m = new THREE.MeshPhysicalMaterial({
        color: isBone ? 0xd9cfbf : 0xc9c3bb, roughness: isBone ? 0.7 : 0.42, metalness: 0,
        clearcoat: isBone ? 0 : 0.35, clearcoatRoughness: 0.5, sheen: isBone ? 0 : 0.4, sheenColor: new THREE.Color(0xffe0d0), sheenRoughness: 0.6,
        emissive: 0x000000,
      });
      const mesh = new THREE.Mesh(geo, m);
      mesh.userData.muscle = MUSCLES.includes(name) ? name : null;
      body.add(mesh);
      meshes[name] = { mat: m, mesh };
    }
    ready = true;
    setFatigue(current);
    onStatus?.(null);
  }).catch((e) => onStatus?.(`Couldn’t load the anatomy model (${e.message}).`));

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.95, 0);
  controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 0.9; controls.maxDistance = 4.8;
  controls.minPolarAngle = 0.3; controls.maxPolarAngle = 2.0;
  controls.autoRotate = true; controls.autoRotateSpeed = 1.0;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  controls.update();

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!ready || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(Object.values(meshes).map((x) => x.mesh))[0];
    const name = hit?.object.userData.muscle || null;
    picked = name; onPick?.(name);
  });

  function setFatigue(f) {
    current = f;
    if (!ready) return;
    for (const name of MUSCLES) {
      const m = meshes[name]?.mat; if (!m) continue;
      const v = f[name] || 0;
      const [r, g2, b] = tint(v);
      m.color.setRGB(r / 255, g2 / 255, b / 255, THREE.SRGBColorSpace);
      const [er, eg, eb] = fatigueRGB(v);
      m.emissive.setRGB(er / 255, eg / 255, eb / 255, THREE.SRGBColorSpace);
    }
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }

  let running = true, raf = 0; const t0 = performance.now();
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    resize();
    const t = (performance.now() - t0) / 1000;
    if (ready) for (const name of MUSCLES) {
      const m = meshes[name]?.mat; if (!m) continue;
      const v = current[name] || 0;
      const base = v < 12 ? 0 : 0.05 + (v / 100) * 0.4;
      const pulse = v > 70 ? 0.14 * (0.5 + 0.5 * Math.sin(t * 2.2)) : 0;
      m.emissiveIntensity = base + pulse + (picked === name ? 0.28 + 0.2 * Math.sin(t * 6) : 0);
    }
    controls.update();
    renderer.render(scene, camera);
  }
  frame();

  return {
    setFatigue,
    view(side) {
      controls.autoRotate = false;
      const d = camera.position.distanceTo(controls.target);
      const a = side === 'back' ? Math.PI : 0;
      camera.position.set(Math.sin(a) * d, 1.0, Math.cos(a) * d);
      controls.update();
    },
    spin() { controls.autoRotate = !controls.autoRotate; return controls.autoRotate; },
    pause() { running = false; cancelAnimationFrame(raf); },
    resume() { if (!running) { running = true; frame(); } },
    highlight(name) { picked = name; },
  };
}
