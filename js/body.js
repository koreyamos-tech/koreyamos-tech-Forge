// Body tab: a 3D figure colored by muscle fatigue (Tonal muscle readiness + Forge rides/runs),
// with a time scrubber that shows colors fading as muscles recover.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

export const MUSCLES = ['Chest', 'Shoulders', 'Back', 'Biceps', 'Triceps', 'Abs', 'Obliques', 'Glutes', 'Quads', 'Hamstrings', 'Calves'];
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
const STOPS = [[0, [0x5a, 0x62, 0x70]], [18, [0x3f, 0x8c, 0xff]], [40, [0x2f, 0xbf, 0x71]], [60, [0xf2, 0xc2, 0x30]], [80, [0xff, 0x8a, 0x3d]], [100, [0xff, 0x3b, 0x4b]]];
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

// ---------------------------------------------------------------- 3D figure
export function createBody(canvas, onPick) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0.7, 1.05, 3.75);

  scene.add(new THREE.HemisphereLight(0xe6eeff, 0x2a2d33, 1.8));
  const fill = new THREE.DirectionalLight(0xffffff, 0.9); fill.position.set(-1.5, 1.2, 3); scene.add(fill);
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 2.5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffb27a, 1.1); rim.position.set(-2.5, 2, -2.5); scene.add(rim);

  // Soft floor glow
  const g = document.createElement('canvas'); g.width = g.height = 128;
  const gc = g.getContext('2d'); const grad = gc.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,106,43,0.35)'); grad.addColorStop(1, 'rgba(255,106,43,0)'); gc.fillStyle = grad; gc.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.7, 48), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(g), transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.005; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);
  const skin = new THREE.MeshStandardMaterial({ color: 0x5c626e, roughness: 0.55, metalness: 0.1 });
  const sphere = new THREE.SphereGeometry(1, 40, 28);

  const part = (geo, mat, p, s = [1, 1, 1], r = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.scale.set(...s); m.rotation.set(...r); body.add(m); return m;
  };
  const limb = (a, b, rad) => { // capsule between two points
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(rad, Math.max(0.001, len - rad), 8, 20), skin);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    body.add(m); return m;
  };

  // Base figure
  part(sphere, skin, [0, 1.69, 0], [0.095, 0.115, 0.105]);
  limb([0, 1.52, 0], [0, 1.6, 0], 0.05);
  part(sphere, skin, [0, 1.27, 0], [0.19, 0.27, 0.12]);
  part(sphere, skin, [0, 0.97, 0], [0.165, 0.12, 0.105]);
  for (const s of [-1, 1]) {
    limb([s * 0.23, 1.43, 0], [s * 0.27, 1.15, 0], 0.045);
    limb([s * 0.27, 1.15, 0.01], [s * 0.3, 0.9, 0.04], 0.038);
    part(sphere, skin, [s * 0.305, 0.85, 0.045], [0.035, 0.05, 0.025]);
    limb([s * 0.09, 0.92, 0], [s * 0.1, 0.5, 0.01], 0.072);
    limb([s * 0.1, 0.5, 0], [s * 0.1, 0.1, -0.01], 0.05);
    part(new THREE.BoxGeometry(1, 1, 1), skin, [s * 0.1, 0.035, 0.04], [0.075, 0.05, 0.2]);
  }

  // Muscles
  const meshes = {};
  const mat = (name) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.4, metalness: 0.05, emissive: 0x000000 });
    m.userData.muscle = name; return m;
  };
  const muscle = (name, p, s, r = [0, 0, 0]) => {
    meshes[name] ||= { mat: mat(name), list: [] };
    const m = part(sphere, meshes[name].mat, p, s, r); m.userData.muscle = name; meshes[name].list.push(m); return m;
  };
  for (const s of [-1, 1]) {
    muscle('Chest', [s * 0.085, 1.37, 0.088], [0.088, 0.062, 0.045], [0, 0, s * -0.15]);
    muscle('Shoulders', [s * 0.232, 1.43, 0], [0.068, 0.072, 0.066]);
    muscle('Back', [s * 0.1, 1.27, -0.082], [0.1, 0.16, 0.045], [0, 0, s * 0.18]);
    muscle('Back', [s * 0.045, 1.06, -0.098], [0.04, 0.075, 0.025]);
    muscle('Biceps', [s * 0.258, 1.285, 0.032], [0.04, 0.085, 0.038], [0, 0, s * 0.14]);
    muscle('Triceps', [s * 0.258, 1.295, -0.035], [0.042, 0.092, 0.038], [0, 0, s * 0.14]);
    muscle('Obliques', [s * 0.15, 1.13, 0.045], [0.04, 0.095, 0.06]);
    muscle('Glutes', [s * 0.078, 0.93, -0.085], [0.082, 0.085, 0.062]);
    muscle('Quads', [s * 0.095, 0.72, 0.04], [0.066, 0.165, 0.055], [0.02, 0, s * 0.03]);
    muscle('Hamstrings', [s * 0.095, 0.72, -0.042], [0.06, 0.155, 0.05], [-0.02, 0, s * 0.03]);
    muscle('Calves', [s * 0.1, 0.35, -0.03], [0.046, 0.105, 0.045]);
    for (const y of [1.06, 1.14, 1.22]) muscle('Abs', [s * 0.036, y, 0.108], [0.032, 0.036, 0.018]);
  }
  muscle('Back', [0, 1.47, -0.06], [0.13, 0.06, 0.04]); // traps

  // Controls
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.9, 0);
  controls.enablePan = false; controls.enableDamping = true;
  controls.minDistance = 1.6; controls.maxDistance = 4.6;
  controls.minPolarAngle = 0.35; controls.maxPolarAngle = 1.9;
  controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  controls.update();

  // Tap to identify a muscle
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(Object.values(meshes).flatMap((x) => x.list))[0];
    onPick?.(hit ? hit.object.userData.muscle : null);
    highlight(hit ? hit.object.userData.muscle : null);
  });

  let current = {}, picked = null, t0 = performance.now(), running = true, raf = 0;
  function highlight(name) { picked = name; }

  function setFatigue(f) {
    current = f;
    for (const [name, { mat: m }] of Object.entries(meshes)) {
      const v = f[name] || 0;
      const [r, g2, b] = fatigueRGB(v);
      m.color.setRGB(r / 255, g2 / 255, b / 255, THREE.SRGBColorSpace);
      m.emissive.setRGB(r / 255, g2 / 255, b / 255, THREE.SRGBColorSpace);
      m.emissiveIntensity = v < 15 ? 0 : 0.08 + (v / 100) * 0.55;
    }
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    resize();
    const t = (performance.now() - t0) / 1000;
    // Hot muscles breathe; the picked one pulses brighter.
    for (const [name, { mat: m }] of Object.entries(meshes)) {
      const v = current[name] || 0;
      const base = v < 15 ? 0 : 0.08 + (v / 100) * 0.55;
      const pulse = v > 70 ? 0.18 * (0.5 + 0.5 * Math.sin(t * 2.4)) : 0;
      m.emissiveIntensity = base + pulse + (picked === name ? 0.35 + 0.25 * Math.sin(t * 6) : 0);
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
    highlight,
  };
}
