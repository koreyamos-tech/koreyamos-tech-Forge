// Body tab: a 3D figure colored by muscle fatigue (Tonal muscle readiness + Forge rides/runs),
// with a time scrubber that shows colors fading as muscles recover.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';

import { MUSCLES, fatigueRGB } from './fatigue.js';
export * from './fatigue.js';

// ---------------------------------------------------------------- 3D anatomy
// A trained body wearing its real muscles (models/build-body.py: Z-Anatomy, CC BY-SA 4.0): a smooth dark mannequin with a
// proper head, hands and feet, no bones showing. Korey, Dec 2026, on the old one: "that pathetic body map skeleton".
// Fresh muscle is a cool neutral grey (Korey: the natural red tone looked too close to fatigued red); fatigue tints it
// (blue → green → yellow → orange → red) and makes it glow.
const MUSCLE_TONE = [0x8c, 0x95, 0xa3];
function tint(v) {
  if (v < 12) return MUSCLE_TONE;
  const c = fatigueRGB(v), t = Math.min(1, (v - 12) / 22);
  return MUSCLE_TONE.map((x, i) => Math.round(x + (c[i] - x) * t));
}

const MODEL_URL = new URL('../models/body.bin.gz', import.meta.url).href;
let modelPromise = null;
function loadBody() {
  return (modelPromise ||= (async () => {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`model ${res.status}`);
    if (!('DecompressionStream' in window)) throw new Error('this browser can’t unpack the model');
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const hlen = new Uint32Array(buf, 0, 1)[0], head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hlen)));
    const base = 4 + hlen, [lo, hi] = head.bounds, groups = {};
    for (const g of head.groups) {
      const q = new Int16Array(buf, base + g.pos, g.count * 3), pos = new Float32Array(g.count * 3), ao = new Uint8Array(buf, base + g.ao, g.count), col = new Uint8Array(g.count * 3);
      for (let i = 0; i < pos.length; i++) { const a = i % 3; pos[i] = ((q[i] + 32768) / 65535) * (hi[a] - lo[a]) + lo[a]; col[i] = ao[(i / 3) | 0]; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + g.nor, g.count * 3), 3, true));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));   // the shade in the creases, baked in
      geo.setIndex(new THREE.BufferAttribute(g.big ? new Uint32Array(buf, base + g.idx, g.index) : new Uint16Array(buf, base + g.idx, g.index), 1));
      groups[g.name] = geo;
    }
    return groups;
  })().catch((e) => { modelPromise = null; throw e; }));
}

export function createBody(canvas, onPick, onStatus) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 20);
  camera.position.set(1.3, 1.05, 3.8);

  scene.add(new THREE.HemisphereLight(0xe8eeff, 0x1a1512, 0.9));
  const key = new THREE.DirectionalLight(0xfff1e2, 2.7); scene.add(key);
  const fill = new THREE.DirectionalLight(0xc9d8ff, 0.75); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xff9a5c, 2.6); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x8fb8ff, 2.2); scene.add(rim2);
  // The lights turn with the view, so the back is lit as well as the front.
  const LIGHTS = [[key, -1.7, 2.6, 2.4], [fill, 2.2, 0.8, 1.6], [rim, 1.9, 1.6, -2.4], [rim2, -2.1, 1.8, -2.2]];
  function aimLights() {
    const a = Math.atan2(camera.position.x, camera.position.z), c = Math.cos(a), n = Math.sin(a);
    for (const [l, x, y, z] of LIGHTS) l.position.set(x * c + z * n, y, z * c - x * n);
  }

  const g = document.createElement('canvas'); g.width = g.height = 128;
  const gc = g.getContext('2d'); const grad = gc.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,106,43,0.32)'); grad.addColorStop(1, 'rgba(255,106,43,0)'); gc.fillStyle = grad; gc.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.6, 48), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(g), transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.004; scene.add(floor);

  const body = new THREE.Group(); scene.add(body);
  const meshes = {};
  let current = {}, picked = null, ready = false;

  onStatus?.('Loading anatomy…');
  loadBody().then((groups) => {
    const muscle = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.45, emissive: 0x000000, vertexColors: true });
    const matte = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r, vertexColors: true });
    const box = new THREE.Box3();
    for (const [name, geo] of Object.entries(groups)) {
      const m = name === 'Skin' ? matte(0x666d79, 0.6) : name === 'Tendon' ? matte(0x767e8b, 0.55)
        : muscle(MUSCLES.includes(name) ? 0x8c95a3 : 0x6d7582);   // muscles Forge doesn't track (neck, inner thigh, shins)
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
  controls.target.set(0, 0.89, 0);
  controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 0.9; controls.maxDistance = 6;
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

  // Far enough back for head to toe (1.76 m) and hand to hand to just fit.
  let framed = false;
  const fitDist = () => { const t = Math.tan((camera.fov * Math.PI) / 360); return Math.max(0.93 / t, 0.45 / (t * camera.aspect)) + 0.08; };
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      if (!framed) { framed = true; camera.position.sub(controls.target).setLength(fitDist()).add(controls.target); }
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
      const base = v < 12 ? 0 : 0.04 + (v / 100) * 0.26;
      const pulse = v > 70 ? 0.14 * (0.5 + 0.5 * Math.sin(t * 2.2)) : 0;
      m.emissiveIntensity = base + pulse + (picked === name ? 0.28 + 0.2 * Math.sin(t * 6) : 0);
    }
    controls.update(); aimLights();
    renderer.render(scene, camera);
  }
  frame();

  return {
    setFatigue,
    view(side) {
      controls.autoRotate = false;
      const d = fitDist();
      const a = side === 'back' ? Math.PI : 0;
      camera.position.set(Math.sin(a) * d, 1.05, Math.cos(a) * d);
      controls.update();
    },
    spin() { controls.autoRotate = !controls.autoRotate; return controls.autoRotate; },
    pause() { running = false; cancelAnimationFrame(raf); },
    resume() { if (!running) { running = true; frame(); } },
    highlight(name) { picked = name; },
  };
}
