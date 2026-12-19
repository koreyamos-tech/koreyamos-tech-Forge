// Body tab: a 3D figure colored by muscle fatigue (Tonal muscle readiness + Forge rides/runs),
// with a time scrubber that shows colors fading as muscles recover.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

import { MUSCLES, fatigueRGB } from './fatigue.js';
import { loadLifter } from './lifter.js';
export * from './fatigue.js';

// ---------------------------------------------------------------- 3D anatomy
// The same real-muscle figure as the exercise demos (js/lifter.js: Z-Anatomy, CC BY-SA 4.0), standing in the atlas pose.
// Fresh muscle is a cool neutral grey (Korey: the natural red tone looked too close to fatigued red); fatigue tints it
// (blue → green → yellow → orange → red) and makes it glow.
const MUSCLE_TONE = [0x8c, 0x95, 0xa3];
function tint(v) {
  if (v < 12) return MUSCLE_TONE;
  const c = fatigueRGB(v), t = Math.min(1, (v - 12) / 22);
  return MUSCLE_TONE.map((x, i) => Math.round(x + (c[i] - x) * t));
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
  loadLifter().then(({ groups }) => {
    const tissue = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.46, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.4,
      sheen: 0.5, sheenColor: new THREE.Color(0xdfe6ee), sheenRoughness: 0.5, emissive: 0x000000, ...o });
    const box = new THREE.Box3();
    for (const [name, geo] of Object.entries(groups)) {
      const m = name === 'Bone' ? new THREE.MeshStandardMaterial({ color: 0xe4d8c2, roughness: 0.68 })
        : name === 'Tendon' ? tissue(0xe9e1d3, { roughness: 0.32, sheen: 0.2 })
        : tissue(MUSCLES.includes(name) ? 0x8c95a3 : 0x7d8593);   // untracked muscles (neck, inner thigh, shins) stay grey too
      const mesh = new THREE.Mesh(geo, m);
      mesh.userData.muscle = MUSCLES.includes(name) ? name : null;
      body.add(mesh);
      meshes[name] = { mat: m, mesh };
      geo.computeBoundingBox(); box.union(geo.boundingBox);
    }
    // stand on the floor, centred
    const c = box.getCenter(new THREE.Vector3());
    body.position.set(-c.x, -box.min.y, -c.z);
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
      const [er, eg, eb] = v < 12 ? [0, 0, 0] : fatigueRGB(v);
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
