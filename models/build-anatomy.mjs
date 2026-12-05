import fs from 'fs';
import zlib from 'zlib';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const dir = 'repo/public/models/';
const atlas = JSON.parse(fs.readFileSync(dir + 'atlas.json'));
const chunks = atlas.chunks ? null : null;
const bufs = {};
const chunk = (i) => (bufs[i] ||= fs.readFileSync(`${dir}body-${i}.bin`));
const RULES = [
 ['Chest', /pectoralis/], ['Shoulders', /deltoid|supraspinatus/],
 ['Back', /latissimus|trapezius|rhomboid|teres major|teres minor|infraspinatus|erector|iliocostalis|longissimus|spinalis|multifid|quadratus lumborum|serratus posterior|levator scapulae|splenius/],
 ['Biceps', /biceps brachii|brachialis|coracobrachialis/], ['Triceps', /triceps|anconeus/],
 ['Forearms', /brachioradialis|carpi|digitorum superficialis|digitorum profundus|pronator|supinator|palmaris|pollicis longus|extensor digitorum(?! (longus|brevis))|extensor digiti minimi(?! of)|extensor indicis|abductor pollicis longus|extensor pollicis/],
 ['Abs', /rectus abdominis|pyramidalis/], ['Obliques', /oblique|transversus abdominis|serratus anterior/],
 ['Glutes', /gluteus|tensor fasciae/], ['Quads', /rectus femoris|vastus|sartorius/],
 ['Hamstrings', /biceps femoris|semitendinosus|semimembranosus|adductor magnus/], ['Calves', /gastrocnemius|soleus|plantaris/],
];
const groupOf = (p) => {
  const n = p.name.toLowerCase();
  if (p.system === 'skeletal') return /tooth|gingiva|ethmoid|sphenoid|vomer|palatine|lacrimal|malleus|incus|stapes|hyoid|intervertebral|disk|cartilage|concha|iliotibial|meniscus|ligament|membrane|cricoid|thyroid|arytenoid|epiglott/.test(n) ? null : 'Bone';
  if (p.system !== 'muscular') return null;
  if (/^(left|right) (inferior|superior) (oblique|rectus)$|rectus$|levator palpebrae/.test(n)) return null; // eye muscles
  const g = RULES.find(([, r]) => r.test(n))?.[0];
  if (g) return g;
  // Deep or internal muscles you'd never see on an écorché figure.
  if (/intercostal|diaphragm|arytenoid|cricothyroid|thyro-arytenoid|aryepiglott|palat|glossus|pharyn|uvula|levator(es)? costarum|rotator|transversus thoracis|interspinales|intertransvers|coccygeus|pubococcygeus|puborectalis|iliococcygeus|sphincter|perineal|obturator|gemellus|piriformis|quadratus femoris|psoas|iliacus|lumbrical|interosse|flexor accessorius|subclavius|subcostal|stapedius|tensor tympani|vocalis|scalene|longus colli|longus capitis|rectus capitis|semispinalis|digastric|stylohyoid|mylohyoid|geniohyoid|omohyoid|sternohyoid|thyrohyoid|sternothyroid|popliteus|tibialis posterior|flexor digitorum longus|flexor hallucis longus|quadratus plantae|adductor hallucis|flexor hallucis brevis|digiti minimi brevis|opponens/.test(n)) return null;
  return 'Other';
};
const RATIO = { Bone: 0.3, Other: 0.55 };
const out = {};
let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const p of atlas.parts) {
  const g = groupOf(p); if (!g) continue;
  const b = chunk(p.chunk);
  const pos = new Float32Array(b.buffer.slice(b.byteOffset + p.positions, b.byteOffset + p.positions + p.vertexCount * 12));
  const nor = new Int16Array(b.buffer.slice(b.byteOffset + p.normals, b.byteOffset + p.normals + p.vertexCount * 6));
  let idx = new Uint32Array(b.buffer.slice(b.byteOffset + p.indices, b.byteOffset + p.indices + p.indexCount * 4));
  const ratio = RATIO[g] ?? ((g === 'Obliques' || g === 'Back') ? 0.5 : 0.85);
  const target = Math.max(12, Math.floor((idx.length * ratio) / 3) * 3);
  const [simp] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.01, ['LockBorder']);
  idx = simp;
  const map = new Map(); const P = [], N = [], I = [];
  for (const v of idx) {
    if (!map.has(v)) { map.set(v, P.length / 3); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); N.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); }
    I.push(map.get(v));
  }
  const o = (out[g] ||= { P: [], N: [], I: [], names: [] });
  const base = o.P.length / 3;
  o.P.push(...P); o.N.push(...N); for (const i of I) o.I.push(i + base);
  o.names.push(p.name);
  for (let k = 0; k < P.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[k + a]); hi[a] = Math.max(hi[a], P[k + a]); }
}
// Pack: positions int16 over global bounds, normals int8, indices uint16 if possible else uint32
const header = { version: 1, source: 'BodyParts3D 4.0 (CC BY 4.0), DBCLS — simplified for Forge', bounds: [lo, hi], groups: [] };
const parts = [];
let off = 0, tris = 0;
const push = (arr) => { const buf = Buffer.from(arr.buffer); const pad = (4 - (buf.length % 4)) % 4; parts.push(buf, Buffer.alloc(pad)); const at = off; off += buf.length + pad; return at; };
for (const [g, o] of Object.entries(out)) {
  const n = o.P.length / 3;
  const q = new Int16Array(o.P.length);
  for (let i = 0; i < o.P.length; i++) { const a = i % 3; q[i] = Math.round(((o.P[i] - lo[a]) / (hi[a] - lo[a])) * 65535 - 32768); }
  const nn = new Int8Array(o.N.length); for (let i = 0; i < o.N.length; i++) nn[i] = Math.round(o.N[i] / 258);
  const big = n > 65535;
  const ii = big ? Uint32Array.from(o.I) : Uint16Array.from(o.I);
  header.groups.push({ name: g, count: n, index: o.I.length, big, pos: push(q), nor: push(nn), idx: push(ii), parts: o.names.length });
  tris += o.I.length / 3;
}
const body = Buffer.concat(parts);
const hj = Buffer.from(JSON.stringify(header)); const hpad = (4 - ((hj.length + 4) % 4)) % 4;
const file = Buffer.concat([Buffer.from(new Uint32Array([hj.length + hpad]).buffer), hj, Buffer.alloc(hpad, 32), body]);
fs.writeFileSync('anatomy.bin', file);
fs.writeFileSync('anatomy.bin.gz', zlib.gzipSync(file, { level: 9 }));
console.log('tris', tris, 'raw', (file.length / 1e6).toFixed(2), 'MB gz', (fs.statSync('anatomy.bin.gz').size / 1e6).toFixed(2), 'MB');
console.log(header.groups.map((g) => `${g.name}:${g.index / 3}`).join(' '));
console.log('bounds', lo, hi);
