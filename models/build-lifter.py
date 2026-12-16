# Blender (bpy) pipeline: Z-Anatomy muscles + bones -> rigged, grouped, decimated figure for Forge's exercise demos.
# Output: lifter.bin (+ .gz): JSON header (rest joints, groups) + quantized positions, normals, indices, skin indices/weights.
# Coordinates in the output are three.js style: y up, figure faces +z, its left is +x (Blender: x, z, -y).
import bpy, re, sys, json, struct, gzip, math
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

# Run: python build-lifter.py <z-anatomy checkout> <output dir>  (bpy 4+/5 as a Python module; https://github.com/LluisV/Z-Anatomy)
Z = (sys.argv[1] if len(sys.argv) > 1 else '../z-anatomy') + '/Resources/Models/FBX/'
OUTDIR = (sys.argv[2] if len(sys.argv) > 2 else '.') + '/'
bpy.ops.wm.read_factory_settings(use_empty=True)

def imp(f):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=Z + f)
    return [o for o in bpy.data.objects if o not in before]

GROUPS = [
    ('Chest', r'pectoralis major|pectoralis minor'),
    ('Shoulders', r'deltoid|supraspinatus|infraspinatus|teres minor'),
    ('Back', r'latissimus|trapezius|rhomboid|teres major|erector|iliocostalis|longissimus|spinalis|multifid|quadratus lumborum|serratus posterior|levator scapulae|splenius|semispinalis'),
    ('Biceps', r'biceps brachii|brachialis|coracobrachialis'),
    ('Triceps', r'triceps|anconeus'),
    ('Forearms', r'brachioradialis|carpi|digitorum superficialis|digitorum profundus|pronator|supinator|palmaris|flexor pollicis longus|^extensor digitorum\.|extensor digiti minimi|extensor indicis|abductor pollicis longus|extensor pollicis'),
    ('Abs', r'rectus abdominis|pyramidalis'),
    ('Obliques', r'oblique muscle|abdominal oblique|transversus abdominis|serratus anterior'),
    ('Glutes', r'gluteus|gluteal|tensor fasciae'),
    ('Quads', r'rectus femoris|vastus|sartorius|quadriceps'),
    ('Hamstrings', r'biceps femoris|semitendinosus|semimembranosus|adductor magnus'),
    ('Calves', r'gastrocnemius|soleus|plantaris|calcaneal tendon'),
]
SKIP = re.compile(r'^(inferior|superior|lateral|medial) (rectus|oblique) muscle|tendinous ring|trochlea of|palpebrae|cross section|pubo-analis|fascia|bursa|septum|sheath|retinacul|ligament|capsule|meniscus|disc|eye|orbit|tarsal plate|tongue|glossus|palat|pharyn|laryn|arytenoid|cricoid|thyroid|epiglott|vocal|uvula|diaphragm|intercostal|subcostal|transversus thoracis|levatores|rotatores|interspinales|intertransvers|coccygeus|levator ani|sphincter|perine|obturator internus|gemell|quadratus femoris|psoas|iliacus|lumbrical|interosse|quadratus plantae|tympani|stapedius|auricular|scalene|longus colli|longus capitis|rectus capitis|obliquus capitis|digastric|stylohyoid|mylohyoid|geniohyoid|cremaster|dartos|tendinous intersection|linea|synovial|nasal|tarsal muscle', re.I)

mus = imp('MuscularSystem100.fbx')
bon = imp('SkeletalSystem100.fbx')
mats = lambda o: [m.name for m in o.data.materials if m]

# ---------------------------------------------------------------- rig bones (index order is the runtime order)
RIG = ['pelvis', 'abdomen', 'chest', 'head', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
       'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'fingersL', 'fingersR']
RI = {n: i for i, n in enumerate(RIG)}

def rig_of_bone(name):
    n = name.lower(); s = 'L' if n.endswith('.l') else 'R' if n.endswith('.r') else ''
    if re.search(r'femur|patella', n): return 'thigh' + s
    if re.search(r'tibia|fibula', n): return 'shin' + s
    if re.search(r'of foot|talus|calcaneus|cuboid|navicular|cuneiform|metatarsal', n): return 'foot' + s
    if 'humerus' in n: return 'upper' + s
    if re.search(r'radius|ulna', n): return 'fore' + s
    if re.search(r'phalanx of (second|third|fourth|fifth) finger of hand', n): return 'fingers' + s
    if re.search(r'of hand|metacarpal|capitate|hamate|lunate|pisiform|scaphoid|trapezi|triquetrum', n): return 'hand' + s
    if re.search(r'hip bone|sacrum|coccyx|vertebra l5', n): return 'pelvis'
    if re.search(r'vertebra l[1-4]', n): return 'abdomen'
    if re.search(r'vertebra t|rib|sternum|xiphoid|clavicle|scapula', n): return 'chest'
    return 'head'   # skull, mandible, cervical vertebrae

keep = {}
for o in mus:
    if o.type != 'MESH': continue
    n = o.name.lower()
    if SKIP.search(n) or n.startswith('('): continue
    ms = mats(o)
    if any(re.match(r'Fascia|Bursa|Ligament|Articular|Cartilage|Diaphragm|Ingestion|Phonation', m) for m in ms): continue
    g = next((g for g, r in GROUPS if re.search(r, n)), None)
    if g is None: g = 'Tendon' if ms and all(m.startswith('Tendon') for m in ms) else 'Other'
    keep.setdefault(g, []).append(o)
boneobjs = []
for o in bon:
    if o.type != 'MESH' or not any(m.startswith('Bone') for m in mats(o)): continue
    if re.search(r'tooth|teeth|dentine|hyoid|ossicle|malleus|incus|stapes|cartilage|sesamoid|sinus|concha|ethmoid|vomer|palatine|lacrimal', o.name, re.I): continue
    boneobjs.append(o)
keepset = set(o for v in keep.values() for o in v) | set(boneobjs)
wm = {o.name: o.matrix_world.copy() for o in keepset}
for o in keepset: o.parent = None; o.matrix_world = wm[o.name]
for o in list(bpy.data.objects):
    if o not in keepset: bpy.data.objects.remove(o, do_unlink=True)

def apply_tf(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
apply_tf(list(keepset))

def verts(o): return np.array([v.co[:] for v in o.data.vertices])
T = lambda p: np.array([p[0], p[2], -p[1]])          # Blender -> three
BO = {o.name: o for o in boneobjs}
def bv(name): return np.array([T(p) for p in verts(BO[name])])

def sphere_fit(P):
    A = np.c_[2 * P, np.ones(len(P))]; b = (P ** 2).sum(1)
    c, *_ = np.linalg.lstsq(A, b, rcond=None)
    return c[:3]

L = {}
for s, suf in (('L', '.l'), ('R', '.r')):
    sg = 1 if s == 'L' else -1
    F = bv('Femur' + suf)
    top = F[F[:, 1] > F[:, 1].max() - 0.07]
    med = top[np.abs(top[:, 0]) < np.percentile(np.abs(top[:, 0]), 45)]
    L['hip' + s] = sphere_fit(med)
    Tb = bv('Tibia' + suf)
    fb = F[F[:, 1] < F[:, 1].min() + 0.03]; tt = Tb[Tb[:, 1] > Tb[:, 1].max() - 0.03]
    L['knee' + s] = (fb.mean(0) + tt.mean(0)) / 2
    Fi = bv('Fibula' + suf)
    L['ankle' + s] = (Tb[Tb[:, 1].argmin()] + Fi[Fi[:, 1].argmin()]) / 2 + np.array([0, 0.012, 0])
    m1 = bv('First metatarsal bone' + suf); m5 = bv('Fifth metatarsal bone' + suf)
    L['ball' + s] = (m1[m1[:, 2].argmax()] + m5[m5[:, 2].argmax()]) / 2
    L['heel' + s] = bv('Calcaneus' + suf)[bv('Calcaneus' + suf)[:, 2].argmin()]
    H = bv('Humerus' + suf)
    ht = H[H[:, 1] > H[:, 1].max() - 0.06]
    ht = ht[np.abs(ht[:, 0]) < np.percentile(np.abs(ht[:, 0]), 55)]
    L['shoulder' + s] = sphere_fit(ht)
    hb = H[H[:, 1] < H[:, 1].min() + 0.03]
    L['elbow' + s] = hb.mean(0)
    L['wrist' + s] = (bv('Lunate bone' + suf).mean(0) * 0.6 + bv('Scaphoid bone' + suf).mean(0) * 0.4)
    m3 = bv('Third metacarpal bone' + suf)
    L['mcp' + s] = m3[m3[:, 1].argmin()]
    d3 = bv('Distal phalanx of third finger of hand' + suf)
    L['fingertip' + s] = d3[d3[:, 1].argmin()]
for v in ['Vertebra L4', 'Vertebra L1', 'Vertebra T12', 'Vertebra T9', 'Vertebra C7', 'Atlas (C1)', 'Sacrum']:
    P = bv(v); L[v] = P.mean(0)
L['skullTop'] = bv('Parietal bone.l')[bv('Parietal bone.l')[:, 1].argmax()]
print('LANDMARKS', json.dumps({k: [round(float(x), 4) for x in v] for k, v in L.items()}))

# ---------------------------------------------------------------- decimate + collect meshes
BUDGET = {'Other': 42000, 'Tendon': 9000, 'Back': 24000, 'Forearms': 14000, 'Obliques': 11000, 'Chest': 9000, 'Shoulders': 9000,
          'Glutes': 9000, 'Quads': 13000, 'Hamstrings': 9000, 'Calves': 8000, 'Biceps': 6000, 'Triceps': 6000, 'Abs': 4500}
BONE_RATIO = 0.13
import bmesh
def prep(ob, ratio):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()
    if ratio < 1:
        bpy.context.view_layer.objects.active = ob
        m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='dec')

out = {}   # group -> dict(P, N, I, J (bone idx x4), W)
def add(group, ob, rigid=None, wfun=None):
    me = ob.data; me.calc_loop_triangles() if hasattr(me, 'calc_loop_triangles') else None
    vs = np.array([T(v.co) for v in me.vertices], dtype=np.float32)
    ns = np.array([T(v.normal) for v in me.vertices], dtype=np.float32)
    matnames = [m.name if m else '' for m in me.materials]
    # split faces by material: tendon faces of muscles go to the Tendon group
    bykey = {}
    for t in me.loop_triangles:
        mn = matnames[t.material_index] if t.material_index < len(matnames) else ''
        key = 'Tendon' if (group not in ('Bone', 'Tendon') and mn.startswith('Tendon')) else group
        bykey.setdefault(key, []).append(t.vertices[:])
    if rigid is not None:
        J = np.zeros((len(vs), 4), np.uint8); J[:, 0] = rigid; W = np.zeros((len(vs), 4), np.float32); W[:, 0] = 1
    else:
        J, W = wfun(vs)
    for key, tris in bykey.items():
        tris = np.array(tris, dtype=np.int64)
        used, inv = np.unique(tris.ravel(), return_inverse=True)
        o = out.setdefault(key, {'P': [], 'N': [], 'I': [], 'J': [], 'W': [], 'n': 0})
        o['P'].append(vs[used]); o['N'].append(ns[used]); o['J'].append(J[used]); o['W'].append(W[used])
        o['I'].append(inv.reshape(-1, 3) + o['n']); o['n'] += len(used)

# bones: rigid, one rig bone each; also build KD-trees per rig bone for muscle weights
trees = {}
pts_by_rig = {}
for o in boneobjs:
    rb = rig_of_bone(o.name)
    pts_by_rig.setdefault(rb, []).append(np.array([T(v.co) for v in o.data.vertices]))
for rb, arrs in pts_by_rig.items():
    P = np.concatenate(arrs)
    if len(P) > 20000: P = P[np.random.default_rng(1).choice(len(P), 20000, replace=False)]
    kd = KDTree(len(P))
    for i, p in enumerate(P): kd.insert(p, i)
    kd.balance(); trees[rb] = kd
print('rig bones with geometry', sorted(trees))
for o in boneobjs:
    prep(o, BONE_RATIO)
    add('Bone', o, rigid=RI[rig_of_bone(o.name)])

ARM = re.compile(r'deltoid|biceps brachii|brachialis|coracobrachialis|triceps|anconeus|brachioradialis|carpi|digitorum superficialis|digitorum profundus|pronator|supinator|palmaris|pollicis|of hand|^extensor digitorum\.|extensor indicis|^extensor digiti minimi\.|supraspinatus|infraspinatus|teres minor|subscapularis|flexor digiti minimi brevis of hand|opponens digiti minimi\.', re.I)
LEG = re.compile(r'glute|tensor fasciae|piriformis|rectus femoris|vastus|sartorius|gracilis|adductor|pectineus|biceps femoris|semitendinosus|semimembranosus|gastrocnemius|soleus|plantaris|tibialis|fibularis|peroneus|extensor digitorum longus|extensor digitorum brevis|extensor hallucis|flexor digitorum longus|flexor digitorum brevis|flexor hallucis|of foot|hallucis|calcaneal|popliteus|quadriceps|patellar|iliotibial|obturator externus', re.I)
HEAD = re.compile(r'sternocleidomastoid|platysma|masseter|temporalis|orbicularis|zygomatic|frontal|occipit|nasalis|mentalis|buccinator|levator labii|depressor|risorius|procerus|corrugator|capitis|epicranius|auricul|levator anguli|pterygoid|omohyoid|sternohyoid|thyrohyoid|sternothyroid|epicranial|temporoparietalis|bucinator|nasolabialis', re.I)
HUMERAL = re.compile(r'pectoralis major|latissimus|teres major', re.I)
def allowed_for(name):
    side = 'L' if name.lower().endswith('.l') else 'R' if name.lower().endswith('.r') else None
    sides_ = [side] if side else ['L', 'R']
    if ARM.search(name): return ['chest'] + [b + s for s in sides_ for b in ('upper', 'fore', 'hand', 'fingers')]
    if LEG.search(name): return ['pelvis'] + [b + s for s in sides_ for b in ('thigh', 'shin', 'foot')]
    if HEAD.search(name): return ['chest', 'head']
    if HUMERAL.search(name): return ['pelvis', 'abdomen', 'chest'] + ['upper' + s for s in sides_]
    return ['pelvis', 'abdomen', 'chest', 'head']

def weights_for(names):
    names = [n for n in names if n in trees]
    def weights(vs):
        n = len(vs)
        D = np.zeros((n, len(names)), np.float32)
        for j, rb in enumerate(names):
            kd = trees[rb]
            D[:, j] = [kd.find(p)[2] for p in vs]
        w = 1.0 / np.maximum(D, 0.004) ** 4
        k = min(3, len(names))
        idx = np.argsort(-w, axis=1)[:, :k]
        top = np.take_along_axis(w, idx, 1); top /= top.sum(1, keepdims=True)
        J = np.zeros((n, 4), np.uint8); W = np.zeros((n, 4), np.float32)
        J[:, :k] = np.vectorize(lambda q: RI[names[q]])(idx); W[:, :k] = top
        return J, W
    return weights

for g, objs in keep.items():
    objs = [o for o in objs if o.name in bpy.data.objects]
    total = 0
    for o in objs:
        bm = bmesh.new(); bm.from_mesh(o.data); total += sum(len(f.verts) - 2 for f in bm.faces); bm.free()
    ratio = min(1, BUDGET.get(g, 6000) / max(1, total))
    for o in objs:
        prep(o, ratio)
        add(g, o, wfun=weights_for(allowed_for(o.name)))
    print('group', g, len(objs), 'objects', total, 'tris ->', round(ratio, 3))

# ---------------------------------------------------------------- pack
allP = np.concatenate([np.concatenate(o['P']) for o in out.values()])
lo = allP.min(0) - 1e-4; hi = allP.max(0) + 1e-4
header = {'version': 1, 'source': 'Z-Anatomy (CC BY-SA 4.0) from BodyParts3D (DBCLS, CC BY-SA 2.1 JP) — rigged and simplified for Forge',
          'bounds': [lo.tolist(), hi.tolist()], 'rig': RIG, 'landmarks': {k: [float(x) for x in v] for k, v in L.items()}, 'groups': []}
parts = []; off = 0
def push(a):
    global off
    b = a.tobytes(); pad = (4 - len(b) % 4) % 4
    parts.append(b + b'\0' * pad); at = off; off += len(b) + pad; return at
tot = 0
for g, o in out.items():
    P = np.concatenate(o['P']); N = np.concatenate(o['N']); I = np.concatenate(o['I']).ravel()
    J = np.concatenate(o['J']); W = np.concatenate(o['W'])
    q = np.round((P - lo) / (hi - lo) * 65535 - 32768).astype(np.int16)
    nn = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    n8 = np.round(nn * 127).astype(np.int8)
    w8 = np.round(W * 255).astype(np.int16); w8[:, 0] += 255 - w8.sum(1); w8 = w8.clip(0, 255).astype(np.uint8)
    big = len(P) > 65535
    ii = I.astype(np.uint32 if big else np.uint16)
    header['groups'].append({'name': g, 'count': int(len(P)), 'index': int(len(I)), 'big': bool(big),
                             'pos': push(q), 'nor': push(n8), 'idx': push(ii), 'ji': push(J.astype(np.uint8)), 'jw': push(w8)})
    tot += len(I) // 3
hj = json.dumps(header).encode(); hpad = (4 - (len(hj) + 4) % 4) % 4
blob = struct.pack('<I', len(hj) + hpad) + hj + b' ' * hpad + b''.join(parts)
open(OUTDIR + 'lifter.bin', 'wb').write(blob)
gz = gzip.compress(blob, 9); open(OUTDIR + 'lifter.bin.gz', 'wb').write(gz)
print('TOTAL tris', tot, 'raw MB', round(len(blob) / 1e6, 2), 'gz MB', round(len(gz) / 1e6, 2))
print('GROUPS', [(g['name'], g['count'], g['index'] // 3) for g in header['groups']])
