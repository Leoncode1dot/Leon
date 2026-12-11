# Skog och pistkanter ur Meta/WRI:s trädhöjdskarta (High Resolution Canopy Height Maps, CC BY 4.0).
#
# Indata: chm_inner1m.npy = trädhöjd i hela meter på spelets 1 m-rutnät (x öster, z söder),
#         byggd ur ruta 120012030 i s3://dataforgood-fb-data/forests/v1/alsgedi_global_v6_float/chm/
#         (se README i denna mapp). Data ~0,5 m upplösning, Web Mercator, avrundas här till 1 m.
# Utdata: land.png  - röd kanal (skog) ersätts med krontäckning ur trädhöjden (10 m/px)
#         trad.png  - 90:e percentilen av trädhöjden per 10 m-ruta (värde = meter * 6)
#         are.json  - varje backe och länk får uppmätta kanter (eA/eB, meter från mittlinjen) per punkt
#                     och em = '0'-'3' per punkt (bit 1: sida A uppmätt, bit 2: sida B uppmätt).
#                     Omätta sidor (öppen fjällterräng, byn) får en uppskattad bredd som tidigare.
import json, sys, numpy as np
from PIL import Image

CHM, ARE, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
C = np.load(CHM)                       # (9600, 14610) uint8, meter
H, W = C.shape
TREE = 3                               # träd = krona minst 3 m hög
tree = C >= TREE

# ---------- skog på 10 m-rutnätet ----------
LW, LH = 1461, 960
blk = C[:LH * 10, :LW * 10].reshape(LH, 10, LW, 10)
# skogen räknas från 2 m: låg fjällbjörk vid trädgränsen ska finnas kvar; pistkanterna mäts mot 3 m
cover = (blk >= 2).mean(axis=(1, 3))
hp90 = np.percentile(blk.transpose(0, 2, 1, 3).reshape(LH, LW, 100), 90, axis=-1)
land = np.array(Image.open(ARE.replace('are.json', 'land.png')).convert('RGB'))
water = land[..., 2] == 255
# en gran med 2-2,5 m kronradie täcker ungefär 45 % av en 6,5 m-ruta: täckning 0,6 räknas som full skog
forest = np.clip(cover / 0.6, 0, 1)
forest[water] = 0
land[..., 0] = np.round(forest * 255).astype(np.uint8)
Image.fromarray(land).save(OUT + '/land.png', optimize=True)
th = np.clip(np.round(hp90), 0, 42).astype(np.uint8) * 6
th[cover < 0.02] = 0
Image.fromarray(th).save(OUT + '/trad.png', optimize=True)
print('skog: täckning > 0', (cover > 0).mean().round(3), 'medelhöjd i skog', hp90[cover > 0.3].mean().round(1))

# ---------- pistkanter ----------
MAXD, RUN3 = 100, 3                    # sök 100 m åt varje håll; 3 m träd i rad = skogskant


def at(x, z):
    i = np.clip(np.round(x - 0.5).astype(int), 0, W - 1); j = np.clip(np.round(z - 0.5).astype(int), 0, H - 1)
    return tree[j, i]


def measure(pts):
    P = np.array(pts, float); n = len(P)
    d = np.zeros_like(P)
    d[1:-1] = P[2:] - P[:-2]; d[0] = P[1] - P[0]; d[-1] = P[-1] - P[-2]
    d /= np.maximum(1e-6, np.hypot(d[:, 0], d[:, 1]))[:, None]
    N = np.stack([-d[:, 1], d[:, 0]], 1)               # sida A = +N
    s = np.arange(-MAXD, MAXD + 1)
    prof = at(P[:, None, 0] + N[:, None, 0] * s[None], P[:, None, 1] + N[:, None, 1] * s[None])   # (n, 2*MAXD+1)
    eA = np.full(n, np.nan); eB = np.full(n, np.nan)
    for k in range(n):
        p = prof[k]; c = MAXD
        # skogsandel i närheten: i öppen fjällterräng går kanten inte att mäta
        x, z = P[k]
        i0, i1 = int(max(0, x - 60)), int(min(W, x + 60)); j0, j1 = int(max(0, z - 60)), int(min(H, z + 60))
        if tree[j0:j1, i0:i1].mean() < 0.08: continue
        if p[c]:
            # mittlinjen ligger i skog: närmaste öppna punkt inom 12 m
            ok = [o for o in range(1, 13) if not p[c + o] or not p[c - o]]
            if not ok: continue
            o = ok[0]; c = c + o if not p[c + o] else c - o
        def edge(step):
            # kanten = början på minst 3 m sammanhängande träd följt av tät skog (7 av 10 m),
            # annars är det enstaka träd eller gles fjällbjörk och sökningen fortsätter
            run = 0
            for q in range(c, c + step * (MAXD + 1), step):
                if q < 0 or q >= len(p): return None
                run = run + 1 if p[q] else 0
                if run >= RUN3:
                    q0 = q - step * (RUN3 - 1); w = p[q0:q0 + 10] if step > 0 else p[max(0, q0 - 9):q0 + 1]
                    if len(w) == 10 and w.mean() >= 0.7: return abs(q0 - MAXD)
            return None
        a, b = edge(1), edge(-1)
        if a is not None: eA[k] = a
        if b is not None: eB[k] = b
    return eA, eB


def smooth(e, est):
    n = len(e); m = ~np.isnan(e); out = np.full(n, float(est))
    if m.sum() == 0: return out, m
    v = e.copy()
    # median över 7 punkter (56 m) tar bort enstaka träd och glipor
    for k in np.where(m)[0]:
        w = e[max(0, k - 3):k + 4]; w = w[~np.isnan(w)]; v[k] = np.median(w)
    # korta luckor (< 6 punkter) fylls linjärt mellan uppmätta värden, längre får uppskattningen
    idx = np.where(m)[0]
    for a, b in zip(idx, idx[1:]):
        if 1 < b - a <= 6: v[a + 1:b] = np.interp(np.arange(a + 1, b), [a, b], [v[a], v[b]]); m[a + 1:b] = True
    out[m] = v[m]
    # mjuk övergång mellan uppmätt och uppskattat
    o2 = out.copy()
    for k in range(n): o2[k] = out[max(0, k - 1):k + 2].mean()
    return np.clip(o2, 4, 60), m


def est_w(r):
    if r.get('width'): return min(70, max(12, r['width'])) / 2
    return {'green': 34, 'blue': 38, 'red': 36, 'black': 32, 'free': 26}.get(r.get('color'), 30) / 2


def fit(obj, pts, est):
    eA, eB = measure(pts)
    a, ma = smooth(eA, est); b, mb = smooth(eB, est)
    em = ''.join(str(int(x) + 2 * int(y)) for x, y in zip(ma, mb))
    return [int(round(v)) for v in a], [int(round(v)) for v in b], em


d = json.load(open(ARE))
tot = meas = 0; widths = []
for r in d['runs']:
    est = est_w(r)
    r['eA'], r['eB'], r['em'] = fit(r, r['pts'], est)
    r['extraE'] = [list(fit(r, e, est * 0.85)) for e in r.get('extra', [])]
    tot += len(r['em']); meas += sum(c == '3' for c in r['em'])
    widths += [a + b for a, b, c in zip(r['eA'], r['eB'], r['em']) if c == '3']
for l in d['links']:
    l['eA'], l['eB'], l['em'] = fit(l, l['pts'], 11)
d['meta']['src']['chm'] = 'Meta & World Resources Institute, High Resolution Canopy Height Maps (CC BY 4.0)'
d['meta']['pisteEdges'] = dict(points=tot, bothMeasured=meas, medianMeasuredWidth=float(np.median(widths)) if widths else None)
json.dump(d, open(OUT + '/are.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('pistpunkter', tot, 'båda kanter uppmätta', meas, round(meas / tot, 3), 'medianbredd (uppmätt)', np.median(widths) if widths else None)
