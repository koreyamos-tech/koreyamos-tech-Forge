# The Body tab's figure: an athletic mannequin wearing the real muscles. Korey, Dec 2026: "that pathetic body map
# skeleton" — the old view showed the skull, finger bones and the spine through the abs.
#   python3 models/build-body.py "<Z-Anatomy>/Resources/Models/FBX/Regions of human body100.fbx"   (needs bpy, numpy, scipy)
# In:  models/lifter.bin.gz (muscles, already simplified by build-lifter.py) + the atlas's skin surface (same pose).
# Out: models/body.bin.gz — JSON header + quantized positions, normals, indices and a baked crease shade per vertex.
#   Skin = one closed smooth surface: the atlas skin for head, hands and feet; elsewhere a filled-in shape just under the
#   muscles, so gaps, joints and the midline read as body, not bone. Bones, face, hand and foot muscles are left out.
import bpy, bmesh, sys, os, json, gzip, struct
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
HERE = os.path.dirname(os.path.abspath(__file__))
VOX = 0.0028

raw = gzip.open(HERE + '/lifter.bin.gz').read()
hl = struct.unpack('<I', raw[:4])[0]; H = json.loads(raw[4:4 + hl]); base = 4 + hl
lo, hi = np.array(H['bounds'][0]), np.array(H['bounds'][1])
L = {k: np.array(v) for k, v in H['landmarks'].items()}
G = {}
for g in H['groups']:
    q = np.frombuffer(raw, np.int16, g['count'] * 3, base + g['pos']).reshape(-1, 3).astype(float)
    I = np.frombuffer(raw, np.uint32 if g['big'] else np.uint16, g['index'], base + g['idx']).reshape(-1, 3).astype(np.int64)
    G[g['name']] = ((q + 32768) / 65535 * (hi - lo) + lo, I)

# The obliques' flat sheet covers the abs in the atlas, so tired abs never showed: open it, the real abs lie just behind.
AP = G['Abs'][0]; at = cKDTree(AP[:, :2])
for name in ('Obliques', 'Tendon', 'Other'):
    P, I = G[name]; c = P[I].mean(1); d, i = at.query(c[:, :2]); G[name] = (P, I[~((d < 0.007) & (c[:, 2] > AP[i, 2] - 0.004) & (c[:, 2] > 0))])
P, I = G['Glutes']; c = P[I].mean(1); G['Glutes'] = (P, I[~((np.abs(c[:, 0]) < 0.08) & (c[:, 2] > L['hipL'][2]))])
P, I = G['Quads']; c = P[I].mean(1); G['Quads'] = (P, I[c[:, 2] > L['hipL'][2] - 0.008])   # its back edge only shows as specks

# ---- atlas skin
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[1])
SP, SI, n = [], [], 0
for o in bpy.data.objects:
    if o.type != 'MESH' or o.name.endswith('.j') or not (o.name.startswith('Nail plate') or any(m and m.name.startswith('Skin') for m in o.data.materials)): continue
    P = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices]); o.data.calc_loop_triangles()
    SP.append(np.c_[P[:, 0], P[:, 2], -P[:, 1]]); SI.append(np.array([t.vertices[:] for t in o.data.loop_triangles]) + n); n += len(P)
SP, SI = np.concatenate(SP), np.concatenate(SI)

# ---- voxel shapes
org = np.minimum(SP.min(0), lo) - 0.03
dim = np.ceil((np.maximum(SP.max(0), hi) + 0.03 - org) / VOX).astype(int)
def raster(P, I):
    a, b, c = P[I[:, 0]], P[I[:, 1]], P[I[:, 2]]
    n = np.maximum(1, np.ceil(np.max([np.linalg.norm(b - a, axis=1), np.linalg.norm(c - a, axis=1), np.linalg.norm(c - b, axis=1)], 0) / (VOX * 0.7)).astype(int))
    out = np.zeros(dim, bool)
    for k in np.unique(n):
        m = n == k; ij = np.array([(i, j) for i in range(k + 1) for j in range(k + 1 - i)]) / k
        Q = (a[m][:, None] * (1 - ij.sum(1))[None, :, None] + b[m][:, None] * ij[None, :, :1] + c[m][:, None] * ij[None, :, 1:]).reshape(-1, 3)
        v = ((Q - org) / VOX).astype(int); out[v[:, 0], v[:, 1], v[:, 2]] = True
    return out
def dist(mask): return ((nd.distance_transform_edt(~mask) - nd.distance_transform_edt(mask)) * VOX).astype(np.float32)   # <0 inside
def solid(shell, r):   # close gaps up to 2r, fill, come back
    d = nd.distance_transform_edt(~shell) * VOX
    f = nd.binary_fill_holes(d < r)
    return (nd.distance_transform_edt(f) * VOX) > r
sol = solid(raster(SP, SI), 0.006)
# Closing the gaps also webs the fingers together: there, keep only what is behind the nearest bit of skin.
tri = SP[SI]; fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); ln = np.linalg.norm(fn, axis=1); fn /= np.maximum(ln, 1e-12)[:, None]
hw = (tri[:, :, 0].mean(1) > 0.2) & (tri[:, :, 1].mean(1) < L['wristL'][1]) & (ln > 1e-9)
bc = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) / np.array([[3], [6], [6], [6]])
pts = np.einsum('kj,njd->nkd', bc, tri[hw]).reshape(-1, 3); pn = np.repeat(fn[hw], 4, 0)
v = np.argwhere(sol); c = org + (v + 0.5) * VOX; m = (np.abs(c[:, 0]) > 0.2) & (c[:, 1] < L['wristL'][1] - 0.02); v, c = v[m], c[m]
c = c * [1, 1, 1]; c[:, 0] = np.abs(c[:, 0])   # the atlas mirrors its left side inside out: judge both by the left
_, i = cKDTree(pts).query(c, 4); out_ = (((c[:, None] - pts[i]) * pn[i]).sum(2) > 0.0006).mean(1) > 0.8
print('hand voxels', len(v), 'webbing', int(out_.sum())); sol[tuple(v[out_].T)] = False
dS = dist(sol)
mus = np.zeros(dim, bool)
for name, (P, I) in G.items(): mus |= raster(P, I)
dM = dist(solid(mus, 0.022))

# Where the skin itself shows: head from the jaw up, hands from the wrist down, feet from the ankle down.
X, Y, Z = [org[i] + (np.arange(dim[i]) + 0.5) * VOX for i in range(3)]
st = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
c1 = L['Atlas (C1)']
def zone(x, y, z):
    head = st(y - 0.35 * np.maximum(0, c1[2] + 0.02 - z) + 0.42 * np.maximum(0, z - c1[2] - 0.02), c1[1] - 0.045, c1[1] - 0.012) * (np.abs(x) < 0.13)
    w = (L['wristL'] + L['wristR'] * [-1, 1, 1]) / 2; e = (L['elbowL'] + L['elbowR'] * [-1, 1, 1]) / 2; ax = (w - e) / np.linalg.norm(w - e)
    dx, dy, dz = np.abs(x) - w[0], y - w[1], z - w[2]; al = dx * ax[0] + dy * ax[1] + dz * ax[2]
    off = np.sqrt((dx - al * ax[0]) ** 2 + (dy - al * ax[1]) ** 2 + (dz - al * ax[2]) ** 2)   # the hand, not the thigh beside it
    hand = st(al, -0.035, 0.0) * (off < 0.13) * (np.abs(x) > 0.185)
    an = (L['ankleL'][1] + L['ankleR'][1]) / 2
    foot = 1 - st(y, an + 0.005, an + 0.05)
    return np.maximum(np.maximum(head, hand), foot)
W = zone(X[:, None, None], Y[None, :, None], Z[None, None, :]).astype(np.float32)
f = W * dS + (1 - W) * (dM + 0.0055)
f = nd.gaussian_filter(f, 0.9)

# ---- surface (naive surface nets: one vertex per crossing cell, averaged edge crossings)
def surface_nets(f):
    s = f < 0; nx, ny, nz = f.shape
    acc = np.zeros((nx - 1, ny - 1, nz - 1, 3), np.float32); cnt = np.zeros((nx - 1, ny - 1, nz - 1), np.float32); edges = []
    for ax in range(3):
        a = np.take(f, range(f.shape[ax] - 1), ax); b = np.take(f, range(1, f.shape[ax]), ax)
        e = np.argwhere((a < 0) != (b < 0)); va, vb = a[tuple(e.T)], b[tuple(e.T)]; t = va / (va - vb)
        p = e.astype(np.float32); p[:, ax] += t; o1, o2 = [k for k in range(3) if k != ax]
        q = []
        for d1, d2 in ((0, 0), (1, 0), (1, 1), (0, 1)):
            c = e.copy(); c[:, o1] -= d1; c[:, o2] -= d2; q.append(c)
            np.add.at(acc, tuple(c.T), p); np.add.at(cnt, tuple(c.T), 1)
        edges.append((np.stack(q, 1), (va < 0) == (ax != 1)))
    ids = np.full(cnt.shape, -1, np.int64); used = cnt > 0; ids[used] = np.arange(used.sum())
    V = acc[used] / cnt[used][:, None]; T = []
    for q, flip in edges:
        i = ids[q[..., 0], q[..., 1], q[..., 2]]; i[~flip] = i[~flip][:, ::-1]
        T += [i[:, [0, 1, 2]], i[:, [0, 2, 3]]]
    return org + (V + 0.5) * VOX, np.concatenate(T)
lab, k = nd.label(f < 0); big = np.bincount(lab.ravel())[1:].argmax() + 1
f = np.where((lab > 0) & (lab != big), VOX, f)   # one body, no stray scraps
HP, HI = surface_nets(f)

def bm_simplify(P, I, tris, smooth=0):
    me = bpy.data.meshes.new('m'); me.from_pydata(P.tolist(), [], I.tolist()); ob = bpy.data.objects.new('m', me)
    bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    if smooth:
        m = ob.modifiers.new('s', 'LAPLACIANSMOOTH'); m.iterations = smooth; m.lambda_factor = 0.6; bpy.ops.object.modifier_apply(modifier='s')
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / len(I)); bpy.ops.object.modifier_apply(modifier='d')
    me = ob.data; me.calc_loop_triangles()
    return np.array([v.co[:] for v in me.vertices]), np.array([t.vertices[:] for t in me.loop_triangles])
HP, HI = bm_simplify(HP, HI, 60000, 2)

# ---- muscles: everything but bone, and nothing on the head, hands and feet (the skin shows there)
parts = {}
for name, (P, I) in G.items():
    if name == 'Bone': continue
    w = zone(P[:, 0], P[:, 1], P[:, 2]); I = I[(w[I] < 0.5).all(1)]
    # Not what lies deep: only what comes to the surface, and no muscle that is nearly all hidden (it shows as specks).
    c = P[I].mean(1); v = ((c - org) / VOX).astype(int); d = dM[v[:, 0], v[:, 1], v[:, 2]]
    lab_ = connected_components(coo_matrix((np.ones(3 * len(I)), (I.ravel(), np.roll(I, 1, 1).ravel())), (len(P), len(P))), False)[1][I[:, 0]]
    shown = np.bincount(lab_, d > -0.006) / np.maximum(1, np.bincount(lab_))
    I = I[(d > -0.012) & (shown[lab_] > (0.1 if name in ('Other', 'Tendon') else 0.2))]
    u, inv = np.unique(I.ravel(), return_inverse=True); parts[name] = (P[u], inv.reshape(-1, 3))
parts['Skin'] = (HP, HI)

# ---- crease shade: how much solid body is around a point just off the surface
occ = nd.gaussian_filter((f < 0).astype(np.float32), 0.011 / VOX) * 0.45 + nd.gaussian_filter((np.minimum(f, nd.gaussian_filter(np.where(mus, -1.0, 1.0), 0.6) * VOX) < 0).astype(np.float32), 0.0045 / VOX) * 0.55
def normals(P, I):
    a = P[I]; fn = np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, I[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
def shade(P, N):
    v = ((P + N * 0.004 - org) / VOX - 0.5).T
    return np.clip(1.12 - 1.5 * np.maximum(0, nd.map_coordinates(occ, v, order=1) - 0.26), 0.35, 1)

# ---- build: a trained body rather than the atlas's slight one. Smooth widening, the same for muscle and skin.
def seg(P, a, b, r):
    d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1); q = a + t[:, None] * d
    return P - q, t, np.linalg.norm(P - q, axis=1)
hipY, shY = L['hipL'][1], L['shoulderL'][1]
def build(P):
    D = np.zeros_like(P); y = P[:, 1]
    kx = np.interp(y, [hipY - 0.1, hipY + 0.05, hipY + 0.17, shY - 0.2, shY - 0.02, shY + 0.08, shY + 0.16], [0, 0, -0.01, 0.075, 0.105, 0.04, 0])
    kz = np.interp(y, [hipY - 0.1, hipY + 0.17, shY - 0.14, shY + 0.02, shY + 0.14], [0, 0, 0.10, 0.06, 0])
    arm = np.zeros(len(P))
    for s in 'LR':
        for a, b, k in (('shoulder', 'elbow', 0.17), ('elbow', 'wrist', 0.12)):
            v, t, d = seg(P, L[a + s], L[b + s], 0)
            w = (1 - st(d, 0.062, 0.095))
            if a == 'shoulder': g = np.interp(t, [0, 0.12, 0.45, 0.9, 1], [0.5, 1, 1, 0.45, 0.35])
            else: g = np.interp(t, [0, 0.25, 0.7, 1], [0.5, 1, 0.35, 0])
            D += v * (k * g * w * ((t > 0) & (t < 1) | (a == 'shoulder')))[:, None]
            sideish = st(np.sign(L[a + s][0]) * P[:, 0], abs(L['shoulder' + s][0]) - 0.045, abs(L['shoulder' + s][0]) + 0.01)
            arm = np.maximum(arm, sideish)
        for a, b, k in (('hip', 'knee', 0.09), ('knee', 'ankle', 0.12)):
            v, t, d = seg(P, L[a + s], L[b + s], 0); same = np.sign(P[:, 0]) == np.sign(L[a + s][0])
            g = np.interp(t, [0, 0.35, 0.8, 1], [0, 1, 0.4, 0.1]) if a == 'hip' else np.interp(t, [0, 0.3, 0.75, 1], [0.1, 1, 0.15, 0])
            v = v.copy(); inner = np.sign(v[:, 0]) != np.sign(L[a + s][0]); v[inner, 0] *= 0.35
            D += v * (k * g * same * (1 - st(d, 0.12, 0.16)))[:, None]
    shx = abs(L['shoulderL'][0]) * 0.105 * np.sign(P[:, 0])
    D[:, 0] += (1 - arm) * kx * P[:, 0] + arm * shx
    D[:, 2] += (1 - arm) * kz * P[:, 2]
    return P + D

for k, (P, I) in list(parts.items()):
    sh = shade(P, normals(P, I)); Q = build(P); parts[k] = (Q, I, normals(Q, I), sh)

# ---- pack
A = np.concatenate([p[0] for p in parts.values()]); lo, hi = A.min(0) - 1e-4, A.max(0) + 1e-4
head = {'version': 1, 'source': 'Z-Anatomy (CC BY-SA 4.0) from BodyParts3D (DBCLS, CC BY-SA 2.1 JP) — skin closed, muscles filled out for Forge', 'bounds': [lo.tolist(), hi.tolist()], 'groups': []}
blobs, off = [], 0
def push(a):
    global off
    b = a.tobytes(); b += b'\0' * (-len(b) % 4); blobs.append(b); at = off; off += len(b); return at
for k, (P, I, N, sh) in parts.items():
    big = len(P) > 65535
    head['groups'].append({'name': k, 'count': len(P), 'index': int(I.size), 'big': big,
        'pos': push(np.round((P - lo) / (hi - lo) * 65535 - 32768).astype(np.int16)), 'nor': push(np.round(N * 127).astype(np.int8)),
        'ao': push(np.round(sh * 255).astype(np.uint8)), 'idx': push(I.ravel().astype(np.uint32 if big else np.uint16))})
hj = json.dumps(head).encode(); hj += b' ' * (-(len(hj) + 4) % 4)
gz = gzip.compress(struct.pack('<I', len(hj)) + hj + b''.join(blobs), 9, mtime=0)
open(HERE + '/body.bin.gz', 'wb').write(gz)
print('body.bin.gz', round(len(gz) / 1e6, 2), 'MB', [(g['name'], g['index'] // 3) for g in head['groups']])
