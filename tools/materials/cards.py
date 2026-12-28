"""Plants as cut-outs. A sheet is one square picture of several cells; each cell is a blade, a flower or a twig full of leaves, built
from the photographed single leaves and blades. Overlaps are drawn back to front; the shade they throw on each other goes into the
occlusion only, never into the colour. Run through build.py, or alone like tiles.py.

A finished sheet holds: albedo, alpha (coverage), normal (to the viewer), thin (how much light comes through, 0..1), ao, and the
table of its cells: place in the picture (u0, v0, u1, v1, v from the top), size in metres, and where the stem holds on (x, y, 0..1 from bottom left)."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json
import numpy as np
import cv2
from lib import *
from geo import *


# ---------- single cut-outs ----------
def fill_out(c, a, solid=0.9):
    """Colour carried from the inside over the edge and beyond, so that no border shows the paper of the scan."""
    w = (a > solid).astype(np.float32)
    w = cv2.erode(w, np.ones((3, 3), np.uint8))
    if w.sum() < 9:
        w = (a > 0.5).astype(np.float32)
    out, have = c * w[..., None], w.copy()
    res, got = out.copy(), have.copy()
    for s in (1.5, 3, 6, 12, 24, 64, 160):
        b = cv2.GaussianBlur(out, (0, 0), s)
        k = cv2.GaussianBlur(have, (0, 0), s)
        t = np.clip(k * 20, 0, 1) * (1 - got)
        res += (b / np.maximum(k, 1e-6)[..., None]) * t[..., None]
        got += t
    mean = out.sum((0, 1)) / max(w.sum(), 1)
    return res + mean * (1 - np.clip(got, 0, 1))[..., None]


class Cut:
    """One thing cut out of a sheet of scans: colour, normal and coverage, standing upright, `length` metres from bottom to top."""

    def __init__(self, c, m, a, length):
        self.c, self.m, self.a, self.length = c, m, a, length
        self.h, self.w = a.shape

    @property
    def width(self):
        return self.length * self.w / self.h


def cuts(name, length, turn=0, least=4000, thr=0.5, lengths=None, flip=False, close=0):
    """All separate things of an ambientCG sheet, from the top left to the bottom right. `turn`: quarter turns against the clock that make them stand."""
    c = picture(part(name, "color"))
    a = picture(part(name, "alpha"), linear=False, gray=True)
    m = picture(part(name, "normal"), linear=False) * 2 - 1
    mask = (a > thr).astype(np.uint8)
    if close:
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((close, close), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    found = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] >= least]
    H = c.shape[0]
    found.sort(key=lambda i: (round(st[i, 1] / H * 3), st[i, 0]))
    tall = max((st[i, 2] if turn % 2 else st[i, 3]) for i in found)
    out = []
    for i in found:
        x, y, w, h = st[i, :4]
        p = 6
        x0, y0, x1, y1 = max(x - p, 0), max(y - p, 0), min(x + w + p, c.shape[1]), min(y + h + p, H)
        own = cv2.dilate((lab[y0:y1, x0:x1] == i).astype(np.uint8), np.ones((5, 5), np.uint8))
        ca, cm, cc = a[y0:y1, x0:x1] * own, m[y0:y1, x0:x1].copy(), c[y0:y1, x0:x1]
        cc = fill_out(cc, ca)
        for _ in range(turn % 4):
            cm = np.stack([-cm[..., 1], cm[..., 0], cm[..., 2]], -1)
        k = turn % 4
        cc, cm, ca = np.rot90(cc, k).copy(), np.rot90(cm, k).copy(), np.rot90(ca, k).copy()
        if flip:
            cc, cm, ca = cc[::-1, ::-1].copy(), (cm[::-1, ::-1] * np.array([-1, -1, 1], np.float32)).copy(), ca[::-1, ::-1].copy()
        out.append(Cut(cc, cm, ca, length * ca.shape[0] / tall))
    return out


def grade(cs, mean, keep=1.0, con=1.0):
    """Brings the mean colour of a family of cut-outs to `mean`; differences between them stay."""
    tot, w = np.zeros(3), 0.0
    for q in cs:
        s = (q.a > 0.8).astype(np.float32)
        tot += (q.c * s[..., None]).sum((0, 1))
        w += s.sum()
    k = np.asarray(mean, np.float32) / (tot / w)
    l = float(luma(np.asarray(mean, np.float32)))
    for q in cs:
        c = q.c * k.astype(np.float32)
        y = luma(c)[..., None]
        c = np.maximum(np.asarray(mean, np.float32) * y / l * (1 - keep) + c * keep, 0.001)
        q.c = (c * np.maximum(y / l, 1e-3) ** (con - 1)).astype(np.float32)
    return cs


def smooth_line(p, steps=8):
    """A curve through all points (Catmull and Rom)."""
    if len(p) < 3:
        return np.linspace(p[0], p[-1], steps)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for i in range(1, len(q) - 2):
        for t in np.linspace(0, 1, steps, endpoint=False):
            out.append(0.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t * t + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t ** 3))
    out.append(p[-1])
    return np.asarray(out, np.float32)


def save_sheet(name, cells, cols, rows, sizes, rough, note, anchors=None, n=N):
    """Cells are drawn sheets of n / cols by n / rows pixels, row by row from the top left."""
    W, H = n // cols, n // rows
    keys = ("albedo", "normal", "thin", "ao", "alpha")
    full = {k: np.zeros((n, n, 3) if k in ("albedo", "normal") else (n, n), np.float32) for k in keys}
    table = []
    for i, c in enumerate(cells):
        x, y = i % cols * W, i // cols * H
        e = np.zeros((H, W), np.float32)
        e[3:-3, 3:-3] = 1            # nothing touches the border of a cell, or neighbours would show in small mips
        for k in keys:
            full[k][y:y + H, x:x + W] = c[k] * e if k == "alpha" else c[k]
        table.append(dict(uv=[x / n, y / n, (x + W) / n, (y + H) / n], size=[round(float(v), 4) for v in sizes[i]], anchor=(anchors or [(0.5, 0.0)] * len(cells))[i]))
    d = os.path.join(WORK, "cards", name)
    os.makedirs(d, exist_ok=True)
    np.savez(os.path.join(d, "maps.npz"), **{k: v.astype(np.float16) for k, v in full.items()})
    s = (full["alpha"] > 0.5).astype(np.float32)
    mean = (full["albedo"] * s[..., None]).sum((0, 1)) / s.sum()
    json.dump(dict(name=name, cells=table, rough=rough, mean=[round(float(v), 4) for v in mean], cover=round(float(s.mean()), 3), note=note), open(os.path.join(d, "meta.json"), "w"), indent=1)
    # a picture to judge it by: soft light from the upper left before a pale sky
    l = np.array([-0.45, 0.55, 0.7], np.float32) / np.linalg.norm([-0.45, 0.55, 0.7])
    nl = np.clip((full["normal"] * l).sum(-1), 0, 1)
    c = full["albedo"] * (nl[..., None] * np.array([4.2, 3.95, 3.5], np.float32) + full["ao"][..., None] * np.array([0.75, 0.95, 1.3], np.float32)) * (0.35 + 0.65 * full["ao"][..., None]) * 1.1
    c = c / (1 + c * 0.6)
    a = full["alpha"][..., None]
    c = to_srgb(c * a + np.array([0.42, 0.52, 0.66], np.float32) * (1 - a))
    cv2.imwrite(os.path.join(d, "lit.jpg"), cv2.cvtColor((np.clip(c, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 93])
    print(f"{name}: {len(cells)} cells, covered {s.mean():.2f}, albedo {mean.round(3)}", flush=True)


# ---------- grass ----------
def blades(name, seed, long, wide, tones, note, dry=False):
    """Eight upright blades side by side, each as high as the sheet: a keel in the middle, veins along it, a long clean point. A cell is an eighth of
    the sheet across, but only `W` metres of the meadow, so that the veins have room; its size says so."""
    r = np.random.default_rng(seed)
    W, view = 0.018, long / 8
    k = view / W
    out = []
    for i in range(8):
        hp = Heap(view, long)
        # veins: fine lines along the blade, a pale keel
        x = np.linspace(-1, 1, 96, dtype=np.float32)[None]
        y = np.linspace(1, 0, 512, dtype=np.float32)[:, None]
        lines_ = np.interp(np.abs(x[0]) * 9, np.arange(10), r.uniform(0.82, 1.12, 10))[None]
        pic = (1 + 0.1 * np.cos(np.abs(x) * np.pi * 15)) * lines_ * (1 + 0.45 * np.exp(-(x / 0.07) ** 2)) * np.ones_like(y)
        pic = pic * (1 + 0.05 * cv2.GaussianBlur(r.normal(0, 1, (512, 96)).astype(np.float32), (1, 0), sigmaX=0.1, sigmaY=9) * 3)
        tone = np.asarray(tones[i % len(tones)], np.float32)
        foot = tone * (np.array([1.35, 1.2, 1.3]) if dry else np.array([1.9, 1.35, 1.9]))
        c = mix(np.broadcast_to(tone, (512, 96, 3)), foot.astype(np.float32), np.broadcast_to(smooth(0.22, 0.0, y), (512, 96)))
        if not dry:
            burnt = r.uniform(0.0, 0.14) if i % 2 else 0.02
            c = mix(c, np.array([0.24, 0.165, 0.075], np.float32), np.broadcast_to(smooth(1 - burnt * 1.6, 1 - burnt * 0.6, y + 0.02 * np.abs(x)), (512, 96)))
        c = c * pic[..., None] * (1 + 0.1 * (y - 0.5))[..., None]
        if dry:
            spot = cv2.GaussianBlur(r.normal(0, 1, (512, 96)).astype(np.float32), (0, 0), sigmaX=4, sigmaY=14) * 9
            c = c * (1 - 0.22 * np.clip(spot, 0, 1))[..., None]
        p = hp.picture(np.maximum(c, 0.002))
        rows, across = 90, 9
        t = np.linspace(0, 1, rows + 1)
        u = np.linspace(-1, 1, across)
        w = r.uniform(*wide) / 2 * (0.62 + 0.38 * np.clip(t / 0.3, 0, 1)) * np.clip(1 - t ** 2.4, 0, 1) ** 0.85 + 0.00012
        sway = r.normal(0, 0.0011) * np.sin(t * np.pi * r.uniform(0.7, 1.6)) + r.normal(0, 0.0006) * np.sin(t * 7 + r.uniform(0, 6))
        turns = np.interp(t, np.linspace(0, 1, 9), np.cumsum(r.normal(0, 0.42, 9))).astype(np.float32)[None]
        roll = cv2.GaussianBlur(turns, (0, 0), 4, borderType=cv2.BORDER_REPLICATE)[0] + r.normal(0, 0.9) * t if dry else r.normal(0, 0.35) * t
        fold = r.uniform(0.75, 1.15) if dry else r.uniform(0.35, 0.6)
        X = np.sin(np.abs(u) * fold * 1.2) / (fold * 1.2) * np.sign(u)
        Z = (1 - np.cos(np.abs(u) * fold * 1.2)) / (fold * 1.2) + 0.06 * np.abs(u)
        V = np.stack([sway[:, None] + w[:, None] * (X[None] * np.cos(roll)[:, None] - Z[None] * np.sin(roll)[:, None]), np.repeat(t[:, None], across, 1) * (long - 0.004) + 0.001,
                      w[:, None] * (X[None] * np.sin(roll)[:, None] + Z[None] * np.cos(roll)[:, None])], -1).reshape(-1, 3)
        V[:, 0] = np.clip(V[:, 0], -W * 0.47, W * 0.47) * k + view / 2
        uv = np.stack([np.repeat((u[None] + 1) / 2, rows + 1, 0), np.repeat(1 - t[:, None], across, 1)], -1).reshape(-1, 2)
        hp.add(Shape(V, ribbon_faces(rows, across), uv, 1, 0.45 if dry else 0.75, p))
        g = hp.draw(N // 8, N, samples=16, reach=0.01, back=(1.1, 1.05, 1.15))
        n = g["normal"] * np.array([k, 1, 1], np.float32)
        g["normal"] = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        out.append(cell_of(g, 0.9))
    save_sheet(name, out, 8, 1, [(W, long)] * 8, 0.62 if dry else 0.55, note)


def grass_blades():
    blades("grass_blades", 5, 0.34, (0.0055, 0.0095), [(0.058, 0.098, 0.025), (0.072, 0.112, 0.028), (0.05, 0.084, 0.022), (0.09, 0.122, 0.034)], "own")


# ---------- leaves on twigs ----------
def oak_leaves():
    leaves = nets(grade(cuts("LeafSet016", 0.115), (0.064, 0.096, 0.028), 0.7, 1.25), 256, 44, None, 2.4)
    made = [spray(leaves, 11 + i, 0.66, 0.112, (0.085, 0.105, 0.035), (0.115, 0.095, 0.07), 0.0045, 7, 0.05, wild=0.42, cup=(0.15, 0.6)) for i in range(4)]
    save_sheet("oak_leaves", [m[0] for m in made], 2, 2, [(0.66, 0.66)] * 4, 0.62, "leaves of LeafSet016 on twigs of our own", [(m[1], 0.0) for m in made])


def dyed(qs, colour, foot=None, con=1.0, reach=0.25):
    """Petals from photographed leaves: the veins stay, the colour is new. `foot`: colour at the base."""
    out = []
    for q in qs:
        l = luma(q.c)
        l = (l / max(float((l * (q.a > 0.8)).sum() / max((q.a > 0.8).sum(), 1)), 1e-4)) ** con
        c = np.asarray(colour, np.float32) * l[..., None]
        if foot is not None:
            y = np.linspace(1, 0, q.h, dtype=np.float32)[:, None]
            c = mix(c, np.broadcast_to(np.asarray(foot, np.float32), c.shape) * l[..., None], np.broadcast_to(smooth(reach, reach * 0.5, y), l.shape))
        out.append(Cut(c.astype(np.float32), q.m, q.a, q.length))
    return out


def birch_leaves():
    # the photographed leaf is longer; a birch leaf is widest in its lower third and runs out to a point
    shape = lambda y: np.interp(y, [0, 0.12, 0.3, 0.5, 0.7, 0.86, 1], [1.0, 1.4, 1.46, 1.14, 0.8, 0.6, 0.5]).astype(np.float32)
    leaves = nets(grade(cuts("LeafSet014", 0.05), (0.078, 0.112, 0.031), 0.75, 1.25), 224, 40, shape, 2.0)
    made = [spray(leaves, 41 + i, 0.52, 0.056, (0.1, 0.1, 0.035), (0.075, 0.045, 0.034), 0.0019, 5, 0.0118, 0.95, (0.35, 0.8), 0.5, 0.42, order=2, reach=0.8, cup=(0.05, 0.3), curl=(-0.2, 0.6), wild=0.5) for i in range(4)]
    save_sheet("birch_leaves", [m[0] for m in made], 2, 2, [(0.52, 0.52)] * 4, 0.6, "leaves of LeafSet014, cut to the shape of a birch, on twigs of our own", [(m[1], 0.0) for m in made])


def oak_boughs():
    """A whole bough of 1.5 m with some three hundred leaves of their true size, for crowns seen from ten metres on. A leaf is thirty pixels
    long there; what tells one from the next is that some are paler, some turned away and some in the shade of others."""
    leaves = nets(grade(cuts("LeafSet016", 0.115), (0.064, 0.096, 0.028), 0.7, 1.25), 96, 18, None, 1.2)
    made = [spray(leaves, 111 + i, 1.5, 0.108, (0.085, 0.105, 0.035), (0.095, 0.08, 0.06), 0.011, 5, 0.075, order=3, reach=0.7, cup=(0.15, 0.6), wild=0.62, spread=0.3, shade=0.22, first=8) for i in range(4)]
    save_sheet("oak_boughs", [m[0] for m in made], 2, 2, [(1.5, 1.5)] * 4, 0.66, "leaves of LeafSet016 on boughs of our own", [(m[1], 0.0) for m in made])


def birch_boughs():
    shape = lambda y: np.interp(y, [0, 0.12, 0.3, 0.5, 0.7, 0.86, 1], [1.0, 1.4, 1.46, 1.14, 0.8, 0.6, 0.5]).astype(np.float32)
    leaves = nets(grade(cuts("LeafSet014", 0.05), (0.078, 0.112, 0.031), 0.75, 1.25), 64, 12, shape, 1.0)
    made = [spray(leaves, 141 + i, 1.3, 0.058, (0.1, 0.1, 0.035), (0.075, 0.045, 0.034), 0.006, 4, 0.026, 0.95, (0.35, 0.8), 0.5, 0.42, order=3, reach=0.76, cup=(0.05, 0.3), curl=(-0.2, 0.6), wild=0.6, spread=0.3, shade=0.18, first=9) for i in range(4)]
    save_sheet("birch_boughs", [m[0] for m in made], 2, 2, [(1.3, 1.3)] * 4, 0.64, "leaves of LeafSet014 on boughs of our own", [(m[1], 0.0) for m in made])


def spruce_boughs():
    made = [spruce_branch(161 + i, 1.5, np.array([0.033, 0.058, 0.029]), arms=17, many=0.62, wide=1.9, shade=0.12) for i in range(4)]
    save_sheet("spruce_boughs", made, 2, 2, [(1.5, 1.5)] * 4, 0.75, "own needles")


def spruce_branch(seed, size, tone, px=N // 2, arms=8, many=1.0, wide=1.0, shade=0.03):
    """The end of a spruce bough: brown shoots, stiff needles all around them, last year's darker, the new tips pale.
    `arms`: twigs to each side, `many` and `wide`: how many needles, and how much broader where they are seen from afar."""
    r = np.random.default_rng(seed)
    hp = Heap(size, size)
    lines = []

    def arm(p, a, l, z, depth):
        P, v = [np.array(p, float)], a
        for i in range(6):
            v += r.normal(0, 0.055) + (0.03 * np.sign(a) if depth else 0)
            P.append(P[-1] + np.array([np.sin(v), np.cos(v), z + r.normal(0, 0.06)]) * l / 6)
        P = np.array(P)
        lines.append((P, depth))
        if depth < 2:
            n = arms if depth == 0 else max(int(l / 0.042), 1)
            for i in range(n):
                t = (i + 0.9 + r.uniform(-0.3, 0.3)) / (n + 0.7)
                q = np.array([np.interp(t * 6, range(7), P[:, c]) for c in range(3)])
                for side in ((-1, 1) if depth == 0 else ((-1) ** i,)):
                    if depth == 0 and r.random() < 0.08:
                        continue
                    arm(q, v * 0.4 + a * 0.6 + side * r.uniform(0.7, 1.05), (l * (0.16 + 0.4 * (1 - t)) if depth == 0 else l * 0.4 * (1.1 - t * 0.5)) * r.uniform(0.7, 1.15), r.normal(-0.05, 0.3), depth + 1)
    arm((0, 0, 0), r.normal(0, 0.03), size * 0.92, 0.0, 0)
    for side in (-1, 1):                                                         # a second bough lies behind the first
        arm((0, size * 0.05, -0.02), side * r.uniform(0.5, 0.7), size * r.uniform(0.5, 0.62), -0.12, 1)
    every = np.concatenate([p for p, _ in lines])
    f = min(1.0, (size / 2 - 0.028) / np.abs(every[:, 0]).max(), (size - 0.028) / every[:, 1].max())
    off = np.array([size / 2, 0, 0])
    for P, depth in lines:
        S = smooth_line((P * f + off).astype(np.float32), 6)
        hp.add(barked(r, S, 0.0024 - 0.0007 * depth, 0.0008, np.array([0.13, 0.08, 0.045]) * r.uniform(0.8, 1.2), 6, 0.1))
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(S, axis=0), axis=1))])
        n = int(L[-1] * (1750 if depth else 1300) * many)
        t = (np.arange(n) + r.random(n)) / n * L[-1]
        at = np.stack([np.interp(t, L, S[:, i]) for i in range(3)], -1)
        d = np.stack([np.interp(np.minimum(t + 0.006, L[-1]), L, S[:, i]) - np.interp(np.maximum(t - 0.006, 0), L, S[:, i]) for i in range(3)], -1)
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
        u = np.cross(d, (0, 0, 1.0)); u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-6)
        w = np.cross(u, d)
        a = np.arange(n) * 2.39996 + r.normal(0, 0.3, n)
        o = u * np.cos(a)[:, None] + w * (np.sin(a) * 0.55 + 0.12)[:, None]          # combed to both sides, few stand up
        o /= np.linalg.norm(o, axis=1, keepdims=True)
        end = np.clip((L[-1] - t) / 0.02, 0, 1)
        b = r.normal(0.98, 0.15, n) * (0.4 + 0.6 * end)
        q = d * np.cos(b)[:, None] + o * np.sin(b)[:, None]
        long = r.uniform(0.013, 0.021, n) * (0.7 + 0.3 * end)
        # a needle: three places along it, three across, bowed a little to the tip of the shoot
        s = np.cross(q, o); s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-6)
        up = np.cross(s, q)
        k = np.array([0, 0.4, 0.8, 1.0])
        broad = np.array([0.8, 1.0, 0.8, 0.2]) * 0.00092 * wide
        mid = at[:, None] + q[:, None] * (long[:, None] * k[None])[..., None] + d[:, None] * (long[:, None] * k[None] ** 2 * 0.2)[..., None]
        e = s[:, None] * broad[None, :, None]
        lift = up[:, None] * (broad[None, :, None] * 0.8)
        v = np.stack([mid - e, mid + lift, mid + e], 2).reshape(n, -1, 3).astype(np.float32)
        new = np.clip(1 - (L[-1] - t) / 0.03, 0, 1) * (0.8 if depth else 0.6)
        c = np.asarray(tone) * r.lognormal(0, 0.25, (n, 1)) * (1 + new[:, None] * np.array([1.1, 0.8, 0.2])) * (0.85 + 0.1 * depth)
        hp.many(v, ribbon_faces(3), c[:, None], 0.3)
    return cell_of(hp.draw(px, samples=24, reach=shade, back=(1, 1, 1)), 0.4)


def spruce_leaves():
    made = [spruce_branch(61 + i, 0.6, np.array([0.033, 0.058, 0.029])) for i in range(4)]
    save_sheet("spruce_leaves", made, 2, 2, [(0.6, 0.6)] * 4, 0.72, "own needles")


def grass_dry():
    blades("grass_dry", 6, 0.36, (0.0045, 0.0085), [(0.3, 0.232, 0.12), (0.25, 0.185, 0.09), (0.34, 0.27, 0.15), (0.21, 0.15, 0.075), (0.27, 0.225, 0.115)], "own", True)


def seed_heads():
    """Four grasses in seed: two loose panicles, a dense brush, a bearded ear that nods."""
    out = []
    W, H = 0.2, 0.8
    for c in range(4):
        r = np.random.default_rng(91 + c)
        hp = Heap(W, H)
        tone = np.array([(0.31, 0.225, 0.12), (0.26, 0.18, 0.1), (0.33, 0.255, 0.155), (0.36, 0.27, 0.14)][c])
        top = (0.72, 0.7, 0.66, 0.7)[c]
        t = np.linspace(0, 1, 16)
        nod = (0.012, -0.018, 0.004, 0.05)[c]
        P = np.stack([W / 2 + nod * t ** 3.2 + 0.004 * np.sin(t * 5 + c), 0.002 + t * top - abs(nod) * 0.25 * t ** 6, 0 * t], -1)
        S = smooth_line(P.astype(np.float32), 4)
        hp.add(barked(r, S, 0.0014, 0.0007, tone * np.array([0.95, 1.0, 0.9]), 6, 0.02))
        at = lambda u: np.array([np.interp(u, np.linspace(0, 1, len(S)), S[:, i]) for i in range(3)])
        way = lambda u: (lambda q: q / np.linalg.norm(q))(at(min(u + 0.02, 1)) - at(max(u - 0.02, 0)))
        for u, sd in ((0.18, 1), (0.42, -1)):                                      # two dry leaves on the stem
            l = r.uniform(0.13, 0.21)
            v = ribbons(at(u)[None], np.array([np.pi / 2 - sd * r.uniform(0.25, 0.45)]), np.array([0.0]), np.array([0.0]), np.array([l]), np.array([r.uniform(0.0045, 0.006)]), 14, 0.5, r.normal(0, 2.2), turn=np.array([-sd * r.uniform(0.5, 1.1)]))
            hp.many(v, ribbon_faces(14), (tone * 1.05)[None, None], 0.4)
        if c < 2:
            nodes = 11
            for i in range(nodes):
                u = 0.62 + 0.37 * i / (nodes - 1)
                for j in range(int(r.integers(2, 5)) if i < nodes - 2 else 2):
                    l = (0.075, 0.05)[c] * (1 - 0.75 * i / nodes) * r.uniform(0.6, 1.1)
                    a = r.uniform(0, 2 * np.pi)
                    d = way(u) + np.array([np.cos(a), 0, np.sin(a)]) * (0.75, 0.42)[c]
                    d /= np.linalg.norm(d)
                    e = at(u) + d * l + np.array([0, -0.18 * l, 0])
                    Q = np.array([at(u), at(u) + d * l * 0.55, e])
                    hp.add(barked(r, smooth_line(Q.astype(np.float32), 3), 0.00042, 0.00028, tone, 4, 0.0))
                    for k in range(max(int(l / 0.011), 1)):
                        q = Q[0] + (Q[2] - Q[0]) * (0.35 + 0.65 * (k + 1) / max(int(l / 0.011), 1))
                        ear(hp, r, q, d + np.array([0, 0.1, 0]) + r.normal(0, 0.25, 3), tone, r.uniform(0.0075, 0.011), 4, (0.007, 0.003)[c])
            ear(hp, r, at(1.0), way(1.0), tone, 0.01, 4, 0.006)
        else:
            n = (520, 46)[c - 2]
            for i in range(n):
                u = (0.8, 0.8)[c - 2] + 0.2 * i / n
                a = i * 2.39996 if c == 2 else (i % 2) * np.pi + r.normal(0, 0.5)
                o = np.array([np.cos(a), 0, np.sin(a)])
                fat = np.sin(np.pi * np.clip(0.1 + 0.88 * i / n, 0, 1)) ** 0.5
                ear(hp, r, at(u) + o * (0.0036 if c == 2 else 0.0024) * fat, way(u) * (0.75 if c == 2 else 1.5) + o, tone, 0.006 if c == 2 else 0.0125, 2 if c == 2 else 3, 0.0035 if c == 2 else 0.055)
        out.append(cell_of(hp.draw(N // 4, N, samples=24, reach=0.012, back=(1.05, 1.03, 1.05)), 0.35))
    save_sheet("seed_heads", out, 4, 1, [(W, H)] * 4, 0.7, "own")


def fern():
    """A wood fern: a long triangle, divided twice; every leaflet is cut in teeth and has a rib. The blade bows, the lowest pairs hang."""
    out = []
    W, H = 0.36, 0.72
    for c in range(2):
        r = np.random.default_rng(71 + c)
        hp = Heap(W, H)
        bend = (0.022, -0.03)[c]
        T = np.linspace(0, 1, 14)
        spine = np.stack([W / 2 - bend * 0.5 + bend * np.sin(T * 2.6) + bend * 0.9 * T ** 4, 0.004 + T * (H - 0.02), 0.05 * np.sin(T * 2.6)], -1)
        at = lambda t: np.array([np.interp(t, T, spine[:, i]) for i in range(3)])
        hp.add(barked(r, smooth_line(spine.astype(np.float32), 4), 0.0021, 0.0005, (0.125, 0.105, 0.042), 6, 0.03))
        n = 27
        green = np.array([0.058, 0.096, 0.024])
        for i in range(n):
            u = i / (n - 1)
            t = 0.2 + 0.785 * u ** 0.86
            l = 0.158 * (1 - u) ** 0.8 * (0.62 + 0.38 * min(u / 0.24, 1)) + 0.005
            for side in (-1, 1):
                a = side * (1.42 - 0.62 * u + r.normal(0, 0.07))
                p = at(t + (0.009 if side > 0 else 0) + r.normal(0, 0.002))
                Q, v, z = [p], a, r.uniform(-0.3, 0.35)
                roll, hang, sere = r.normal(0, 0.4), r.uniform(0.0, 0.055), r.uniform(0.75, 1.15) if r.random() < 0.3 else 2
                ll = l * r.uniform(0.84, 1.07)
                for _ in range(8):
                    v -= side * (0.045 - hang)
                    z -= 0.05
                    Q.append(Q[-1] + np.array([np.sin(v), np.cos(v), z]) * ll / 8)
                Q = np.array(Q)
                hp.add(barked(r, Q, 0.0008, 0.0003, (0.09, 0.11, 0.035), 4, 0.02))
                k = max(int(ll / 0.0056), 3)
                shade = r.lognormal(0, 0.2)
                for j in range(k):
                    s = (j + 0.6) / k
                    q = np.array([np.interp(s * 8, range(9), Q[:, e]) for e in range(3)])
                    dq = Q[min(int(s * 8) + 1, 8)] - Q[min(int(s * 8), 7)]
                    dq /= np.linalg.norm(dq)
                    small = (0.0172 * (ll / 0.158) ** 0.5) * r.uniform(0.88, 1.1) * (1 - s) ** 0.62 * (0.75 + 0.25 * min(s / 0.1, 1)) + 0.0022
                    for e in (-1, 1):
                        b = e * (1.12 - 0.3 * s) + r.normal(0, 0.05)
                        if r.random() < 0.012:
                            continue
                        d = np.array([dq[0] * np.cos(b) + dq[1] * np.sin(b), -dq[0] * np.sin(b) + dq[1] * np.cos(b), e * roll + r.normal(0, 0.16)])
                        # a leaflet: five teeth on each side, the rib paler
                        m = 6
                        y = np.linspace(0, 1, m * 2 + 1)
                        wide = 0.21 * np.sin(np.pi * np.clip(0.12 + y * 0.88, 0, 1)) ** 0.7 * (1 - 0.35 * y)
                        tooth = np.where(np.arange(len(y)) % 2 == 1, 1.18, 0.74)
                        xs = wide * tooth
                        pts = np.concatenate([np.stack([-xs, y + 0.05 * (tooth > 1), 0.25 * xs], -1), np.stack([0 * y, y, 0 * y], -1), np.stack([xs, y + 0.05 * (tooth > 1), 0.25 * xs], -1)])
                        pts[:, 2] -= 0.12 * pts[:, 1] ** 2
                        g = len(y)
                        f = [(z0 * g + h, (z0 + 1) * g + h, (z0 + 1) * g + h + 1) for z0 in (0, 1) for h in range(g - 1)] + [(z0 * g + h, (z0 + 1) * g + h + 1, z0 * g + h + 1) for z0 in (0, 1) for h in range(g - 1)]
                        tone = np.ones((3 * g, 1)); tone[g:2 * g] = 1.3
                        col = green * shade * r.lognormal(0, 0.1) * (1 + 0.35 * u) * tone * np.array([1 + 0.25 * s, 1 + 0.1 * s, 1])
                        if s > sere:
                            col = col * 0.35 + np.array([0.085, 0.05, 0.02]) * tone
                        hp.add(Shape(pts * small, np.array(f, np.int32), None, col, 0.85).moved(frame(d, np.array([r.normal(0, 0.12), r.normal(0, 0.12), 1.0])), q))
        out.append(cell_of(hp.draw(N // 2, N, samples=24, reach=0.03, back=(1.2, 1.08, 1.4))))
    save_sheet("fern", out, 2, 1, [(W, H)] * 2, 0.66, "own")


def flowers():
    """Two of each: dandelion, poppy, cornflower; then a dandelion clock and a poppy that opens."""
    W, H = 0.21, 0.42
    lobed = nets(grade(cuts("LeafSet026", 0.13, turn=1), (0.062, 0.1, 0.027), 0.85, 1.15), 256, 40)
    petal = nets(dyed(cuts("LeafSet024", 0.05)[:6], (0.58, 0.024, 0.011), (0.03, 0.006, 0.01), 0.6, 0.2), 192, 26)
    out = []

    class Plant:
        def __init__(self, seed):
            self.r, self.hp, self.pics = np.random.default_rng(seed), Heap(W, H), {}

        def stem(self, x, h, lean, tone, r0, r1, z=0.0):
            t = np.linspace(0, 1, 9)
            P = np.stack([W / 2 + x * (1 - t) + lean * t ** 1.6 + self.r.normal(0, 0.004) * np.sin(t * 6), 0.001 + h * t, z + 0.02 * np.sin(t * 2)], -1)
            self.hp.add(barked(self.r, smooth_line(P.astype(np.float32), 4), r0, r1, tone, 7, 0.03))
            return P

        def leaf(self, net, at, d, n, l, tone, cup, curl, thin=0.6, wave=0.1):
            q, pic = net
            if id(pic) not in self.pics:
                self.pics[id(pic)] = self.hp.picture(pic)
            v = q.bent(cup, curl, wave, int(self.r.integers(1e6)), self.r.normal(0, 0.1))
            self.hp.add(Shape(v, q.f, q.uv, tone, thin, self.pics[id(pic)]).moved(frame(np.asarray(d, float), np.asarray(n, float)), at, l))

        def strap(self, at, d, n, l, w, tone, bow=0.3, segs=6, fold=0.3, thin=0.6, taper=0.5):
            """A narrow leaf or petal along d, its face to n, bowing back."""
            v = ribbons(np.zeros((1, 3)), np.array([np.pi / 2]), np.array([0.0]), np.array([-bow]), np.array([l]), np.array([w]), segs, fold, 0.0, taper)[0]
            self.hp.add(Shape(v, ribbon_faces(segs), None, tone, thin).moved(frame(np.asarray(d, float), np.asarray(n, float)), at))

        def done(self):
            return cell_of(self.hp.draw(N // 4, N // 2, samples=32, reach=0.012, back=(1.12, 1.06, 1.15)), 0.5)
    face = lambda r, up=0.72: (lambda q: q / np.linalg.norm(q))(np.array([r.normal(0, 0.22), up, 0.75]))

    def ring(p, at, z, count, lift, make):
        """Things around a head that looks along z: `make(place, direction, face)`."""
        R = frame(np.array([0.05, 1, 0.1]), z)
        a0 = p.r.uniform(0, 6)
        for i in range(count):
            a = a0 + 2 * np.pi * (i + p.r.uniform(-0.25, 0.25)) / count
            o = R[:, 0] * np.cos(a) + R[:, 1] * np.sin(a)
            b = lift + p.r.normal(0, 0.07)
            make(at, o * np.cos(b) + z * np.sin(b), z * np.cos(b) - o * np.sin(b))

    def dandelion(seed, clock=False):
        p = Plant(seed)
        r = p.r
        for i in range(10):
            a = (i / 9 - 0.5) * 2.7 + r.normal(0, 0.1)
            t = r.uniform(0.75, 1.2)
            p.leaf(lobed[int(r.integers(len(lobed)))], (W / 2 + r.normal(0, 0.003), 0.002, r.uniform(-0.01, 0.02)), (np.sin(a), 0.25 + np.cos(a) * 0.8, r.normal(0.1, 0.3)), (r.normal(0, 0.3), 0.5, 1), r.uniform(0.075, 0.115), (t, t, t), 0.35, r.uniform(0.4, 1.0))
        for x, h in (((0.012, 0.345),) if clock else ((-0.02, 0.24), (0.024, 0.335)) if seed % 2 else ((0.03, 0.27), (-0.012, 0.315))):
            P = p.stem(0, h, x, (0.15, 0.135, 0.06), 0.0022, 0.0017)
            top, z = P[-1], face(r)
            if clock:
                v, f = tube(np.array([top - (0, 0.004, 0), top + (0, 0.002, 0)]), 0.003, 0.0036, 8)
                p.hp.add(Shape(v, f, None, (0.2, 0.15, 0.09), 0.1))
                k = 170                                                            # seeds on a ball, each a thread with an umbrella of hairs
                i = np.arange(k) + 0.5
                u, a = 1 - 2 * i / k, i * 2.39996
                d = np.stack([np.sqrt(1 - u * u) * np.cos(a), u, np.sqrt(1 - u * u) * np.sin(a)], -1)
                c = top + np.array([0, 0.002, 0])
                for q in d[d[:, 1] > -0.8]:
                    v, f = tube(np.array([c + q * 0.004, c + q * 0.0165]), 0.00018, 0.00014, 3)
                    p.hp.add(Shape(v, f, None, (0.5, 0.45, 0.36), 0.5))
                    v, f = tube(np.array([c + q * 0.0035, c + q * 0.0065]), 0.00045, 0.0002, 3)
                    p.hp.add(Shape(v, f, None, (0.12, 0.085, 0.05), 0.1))
                    s = np.cross(q, (0.3, 0.5, 0.8)); s /= np.linalg.norm(s)
                    w = np.cross(q, s)
                    for j in range(16):
                        b = j * 2 * np.pi / 16 + r.uniform(0, 0.4)
                        e = c + q * 0.0195 + (s * np.cos(b) + w * np.sin(b)) * 0.0062
                        v, f = tube(np.array([c + q * 0.0165, e]), 0.00017, 0.0001, 3)
                        p.hp.add(Shape(v, f, None, (0.72, 0.7, 0.66), 0.8))
                continue
            for lift, l in ((-0.5, 0.008), (0.9, 0.011)):
                ring(p, top, z, 13, lift, lambda at, d, n: p.strap(at, d, n, l, 0.0026, np.array([0.055, 0.085, 0.03]) * r.uniform(0.8, 1.2), 0.2))
            v, f = tube(np.array([top, top + z * 0.0055, top + z * 0.0088]), 0.0036, 0.0014, 9)
            p.hp.add(Shape(v, f, None, (0.62, 0.35, 0.015), 0.3))
            for count, l, lift in ((44, 0.0185, 0.1), (40, 0.0165, 0.35), (34, 0.014, 0.6), (28, 0.0112, 0.9), (22, 0.0088, 1.18), (16, 0.0068, 1.4), (10, 0.0058, 1.54)):
                ring(p, top + z * 0.003, z, count, lift, lambda at, d, n: p.strap(at, d, n, l * r.uniform(0.9, 1.06), 0.0021, np.array([0.8, 0.53 - lift * 0.09, 0.02]) * r.uniform(0.85, 1.08), 0.35, 5, 0.25, 0.6, 0.12))
        return p.done()

    def feather(p, at, d, n, l, tone):
        """A leaf cut into narrow lobes, and these again."""
        R = frame(np.asarray(d, float), np.asarray(n, float))
        t = np.linspace(0, 1, 7)
        rib = at + (R[:, 1][None] * t[:, None] - R[:, 2][None] * (t[:, None] ** 2) * 0.35) * l
        v, f = tube(rib, 0.0007, 0.0003, 4)
        p.hp.add(Shape(v, f, None, np.asarray(tone) * 1.3, 0.3))
        for i in range(8):
            u = 0.2 + 0.78 * i / 7
            q = np.array([np.interp(u, t, rib[:, j]) for j in range(3)])
            for s in (-1, 1):
                k = l * 0.4 * np.sin(np.pi * np.clip(0.2 + 0.72 * u, 0, 1)) * p.r.uniform(0.8, 1.15)
                e = R[:, 1] * 0.75 + R[:, 0] * s + p.r.normal(0, 0.12, 3)
                e /= np.linalg.norm(e)
                p.strap(q, e, R[:, 2], k, 0.0032, tone, 0.3, 5, 0.3, 0.6, 0.8)
                for w, b in ((0.35, 1), (0.55, -1)):
                    g = e * 0.8 + R[:, 0] * 0.55 * b
                    p.strap(q + e * k * w, g, R[:, 2], k * 0.38, 0.0022, tone, 0.3, 3, 0.3, 0.6, 0.8)
        p.strap(rib[-1] - R[:, 1] * 0.004, R[:, 1], R[:, 2], l * 0.14, 0.004, tone, 0.2)

    def poppy(seed, bud=False):
        p = Plant(seed)
        r = p.r
        green = np.array([0.066, 0.098, 0.036])
        for i in range(9):
            a = (i / 8 - 0.5) * 2.4 + r.normal(0, 0.12)
            feather(p, np.array([W / 2 + r.normal(0, 0.003), 0.002, r.uniform(-0.01, 0.015)]), (np.sin(a), 0.3 + np.cos(a), r.normal(0.1, 0.25)), (0, 0.4, 1), r.uniform(0.075, 0.12), green * r.uniform(0.8, 1.2))
        P = p.stem(0, 0.33 if seed % 2 else 0.365, 0.012 if seed % 2 else -0.02, (0.1, 0.12, 0.05), 0.0015, 0.0012)
        for u in (0.25, 0.45):
            q = np.array([np.interp(u, np.linspace(0, 1, len(P)), P[:, j]) for j in range(3)])
            s = r.choice((-1, 1))
            feather(p, q, (s * 0.8, 1, 0.2), (0, 0.3, 1), 0.07, green * r.uniform(0.9, 1.2))
        hair = []
        for j in range(130):                                                         # stiff hairs stand off the stem
            q = np.array([np.interp(r.random(), np.linspace(0, 1, len(P)), P[:, i]) for i in range(3)])
            u = r.random(); q = np.array([np.interp(u, np.linspace(0, 1, len(P)), P[:, i]) for i in range(3)])
            v, f = tube(np.array([q, q + (r.choice((-1, 1)) * 0.004, r.normal(0, 0.0006), 0)]), 0.00016, 0.0001, 3)
            p.hp.add(Shape(v, f, None, (0.25, 0.22, 0.15), 0.5))
        top, z = P[-1], face(r)
        cup, lift, l = ((0.25, 0.85, 0.034) if bud else (0.2, 0.32, 0.038))
        for count, up, b in ((2, 0.0, 0.94), (2, 0.18, 1.0)):
            a0 = [0.2, 1.7][int(up > 0)] + r.normal(0, 0.15)
            R = frame(np.array([0.05, 1, 0.1]), z)
            for i in range(count):
                a = a0 + np.pi * i
                o = R[:, 0] * np.cos(a) + R[:, 1] * np.sin(a)
                e = lift + up + r.normal(0, 0.06)
                net, pic = petal[int(r.integers(len(petal)))]
                wide = Leaf.__new__(Leaf); wide.__dict__.update(net.__dict__); wide.x = net.x * 1.55; wide.aspect = net.aspect * 1.55
                t = r.uniform(0.85, 1.12)
                p.leaf((wide, pic), top + z * 0.002, o * np.cos(e) + z * np.sin(e), z * np.cos(e) - o * np.sin(e), l * b, (t, t, t), cup, -0.55, 0.85, 0.16)
        v, f = tube(np.array([top, top + z * 0.004, top + z * 0.0095, top + z * 0.0105]), 0.003, 0.0046, 9)
        p.hp.add(Shape(v, f, None, (0.07, 0.085, 0.035), 0.1))
        for lift in (0.35, 0.7, 1.0):
            ring(p, top + z * 0.003, z, 26, lift, lambda at, d, n: p.strap(at, d, n, r.uniform(0.009, 0.0125), 0.0009, (0.018, 0.012, 0.016), 0.1, 3, 0.2, 0.1, 0.3))
        return p.done()

    def cornflower(seed):
        p = Plant(seed)
        r = p.r
        for x, h in ((-0.02, 0.29), (0.022, 0.365)) if seed % 2 else ((0.026, 0.25), (-0.016, 0.375)):
            P = p.stem(0, h, x, (0.12, 0.14, 0.085), 0.0016, 0.0013)
            for i in range(11):
                u = 0.03 + 0.8 * i / 11
                q = np.array([np.interp(u, np.linspace(0, 1, len(P)), P[:, j]) for j in range(3)])
                s = (-1) ** i
                p.strap(q, (s * r.uniform(0.35, 0.8), 1, r.normal(0.1, 0.3)), (0, 0.2, 1), r.uniform(0.055, 0.11) * (1 - 0.45 * u), 0.0052 * (1 - 0.35 * u), np.array([0.095, 0.12, 0.066]) * r.uniform(0.85, 1.15), r.uniform(0.3, 1.1), 9, 0.4, 0.55, 0.75)
            top, z = P[-1], face(r, 0.9)
            t = np.linspace(0, 1, 7)
            v, f = tube(top + z[None] * (t[:, None] * 0.0125), 0.0045, 0.0045, 12)
            prof = np.interp(np.arange(len(v)) // 12, range(7), (0.45, 0.85, 1.05, 1.1, 1.0, 0.85, 0.7))
            axis = np.repeat(top + z[None] * (t[:, None] * 0.0125), 12, 0)
            p.hp.add(Shape(axis + (v - axis) * prof[:, None], f, None, np.array([0.06, 0.075, 0.035]) * np.repeat(np.where(np.arange(7) % 2, 0.75, 1.2), 12)[:, None], 0.1))
            for k in range(4):
                ring(p, top + z * (0.001 + 0.0025 * k), z, 11, 0.75 + 0.12 * k, lambda at, d, n: p.strap(at + d * 0.0032, z * 0.9 + d * 0.3, n, 0.0052, 0.0034, np.array([0.075, 0.09, 0.042]) * r.uniform(0.8, 1.2), 0.1, 3, 0.4, 0.2, 0.7))
            head_ = top + z * 0.0115

            def floret(at, d, n):
                l = r.uniform(0.0185, 0.0235)
                V, F, C = [(0, 0, 0), (-0.05, 0.4, 0), (0.05, 0.4, 0)], [(0, 2, 1)], [0.6, 0.8, 0.8]
                m = 6
                for j in range(m):                                                    # a funnel that opens into pointed lobes
                    a = (j / (m - 1) - 0.5) * 1.5
                    V += [(np.sin(a) * 0.38, 0.4 + np.cos(a) * 0.34, 0.1 * abs(a)), (np.sin(a) * r.uniform(0.6, 0.72), 0.4 + np.cos(a) * r.uniform(0.55, 0.68), 0.05 + 0.16 * abs(a))]
                    C += [0.95, 1.2]
                for j in range(m - 1):
                    a = ((j + 0.5) / (m - 1) - 0.5) * 1.5
                    V.append((np.sin(a) * 0.45, 0.4 + np.cos(a) * 0.41, 0.1 * abs(a))); C.append(1.0)
                    i0, i1, nn = 3 + 2 * j, 5 + 2 * j, 3 + 2 * m + j
                    F += [(1 if j < (m - 1) / 2 else 2, i1, i0), (i0, nn, i0 + 1), (i0, i1, nn), (nn, i1, i1 + 1)]
                F += [(1, 2, 3 + 2 * ((m - 1) // 2) + 1)]
                c = np.array([0.055, 0.1, 0.62]) * np.array(C)[:, None] * r.uniform(0.8, 1.2)
                p.hp.add(Shape(np.array(V) * l, np.array(F, np.int32), None, c, 0.7).moved(frame(d, n), at))
            ring(p, head_, z, 11, 0.3, floret)
            ring(p, head_, z, 8, 0.65, floret)
            for lift in (0.8, 1.1, 1.35):
                ring(p, head_, z, 14, lift, lambda at, d, n: p.strap(at, d, n, r.uniform(0.008, 0.0115), 0.0013, np.array([0.13, 0.045, 0.34]) * r.uniform(0.7, 1.25), 0.4, 4, 0.2, 0.5, 0.4))
        return p.done()
    out = [dandelion(1), dandelion(2), poppy(3), poppy(4), cornflower(5), cornflower(6), dandelion(7, True), poppy(8, True)]
    save_sheet("flowers", out, 4, 2, [(W, H)] * 8, 0.6, "own, leaves of LeafSet026, petals of the poppy from LeafSet024")


def dead_bush():
    """Dry shrubs: crooked stems that fork again and again, their bark weathered grey, brown where it has come off."""
    out = []
    for c in range(4):
        r = np.random.default_rng(81 + c)
        sticks = []

        def grow(p, d, l, r0, depth):
            P, d = [np.array(p, float)], np.array(d, float)
            for _ in range(6):
                d = d + r.normal(0, 0.24, 3) * (1, 1, 0.6) + (0, 0.06, 0)
                d /= np.linalg.norm(d)
                P.append(P[-1] + d * l / 6)
            r1 = r0 * (0.6 if depth < 4 else 0.3)
            sticks.append((np.array(P), r0, r1, depth))
            if depth < 5 and l > 0.03:
                grow(P[-1], d, l * r.uniform(0.55, 0.8), r1, depth + 1)                  # it goes on, thinner
                for i in range(int(r.integers(1, 4))):
                    k = int(r.integers(2, 7))
                    a = r.uniform(0, 2 * np.pi)
                    side = np.cross(d, (np.cos(a), 0.2, np.sin(a)))
                    grow(P[k], d + side / max(np.linalg.norm(side), 1e-3) * r.uniform(0.5, 1.15), l * r.uniform(0.45, 0.78), (r0 + (r1 - r0) * k / 6) * r.uniform(0.55, 0.85), depth + 1)
        for i in range(4):
            grow((r.normal(0, 0.012), 0, r.normal(0, 0.01)), (r.normal(0, 0.55), 1, r.normal(0, 0.4)), 0.32, r.uniform(0.0055, 0.0085), 0)
        every = np.concatenate([p for p, *_ in sticks])
        f = min(1.0, 0.385 / np.abs(every[:, 0]).max(), 0.78 / every[:, 1].max())
        hp = Heap(0.8, 0.8)
        for P, r0, r1, depth in sticks:
            old = np.array([0.185, 0.165, 0.142]) if r.random() < 0.7 else np.array([0.16, 0.108, 0.07])
            S = smooth_line((P * f + (0.4, 0.001, 0)).astype(np.float32), 4)
            hp.add(barked(r, S, max(r0 * f, 0.0011), max(r1 * f, 0.0008), old * r.uniform(0.75, 1.2), 8 if depth < 2 else 5, 0.09))
        out.append(cell_of(hp.draw(N // 2, samples=24, reach=0.03, back=(1, 1, 1)), 0.4))
    save_sheet("dead_bush", out, 2, 2, [(0.8, 0.8)] * 4, 0.88, "own")


def biggest(f, n):
    """The triangles of the largest piece that hangs together; crumbs beside it go."""
    root = np.arange(n)
    while True:                                                                # every corner takes the smallest number of its triangle
        low = root.copy()
        m = root[f].min(1)
        for i in range(3):
            np.minimum.at(low, f[:, i], m)
        if (low == root).all():
            break
        root = low
    k = root[f[:, 0]]
    return f[k == np.bincount(k).argmax()]


def dead_leaves():
    """Sixteen single leaves, to lie on the ground or to fall: dry, matt, each curled its own way; some show their pale back."""
    made = nets(grade(cuts("LeafSet030", 0.12, turn=3), (0.17, 0.1, 0.05), 0.8, 1.3)[:16], 384, 60)
    out = []
    for i, (leaf, pic) in enumerate(made):
        r = np.random.default_rng(120 + i)
        hp = Heap(0.13, 0.13)
        l = luma(pic)
        pic = pic * ((l / np.maximum(cv2.GaussianBlur(l, (0, 0), 5), 1e-4)) ** 0.8)[..., None]                  # sharper veins
        p = hp.picture(pic)
        whole = biggest(leaf.f, len(leaf.uv))
        v = leaf.bent(r.uniform(0.15, 0.6), r.choice((-1, 1)) * r.uniform(0.3, 1.0), r.uniform(0.15, 0.45), int(r.integers(1e6)), r.normal(0, 0.15))
        # the stalk is too thin for the net: one of our own, from the lowest point of the blade
        b = v[np.unique(whole)]
        ys = np.arange(b[:, 1].min(), b[:, 1].min() + 0.2, 0.01)
        near = [b[np.abs(b[:, 1] - y) < 0.02] for y in ys]
        b = next((k for k in near if len(k) > 1 and np.ptp(k[:, 0]) > 0.035), b[b[:, 1].argsort()[:3]]).mean(0) + (0, 0.015, 0)
        a = r.normal(0, 0.35)
        stalk = smooth_line(np.array([b, b + np.array([np.sin(a * 0.3), -np.cos(a * 0.3), -0.1]) * 0.09, b + np.array([np.sin(a), -np.cos(a), 0.1]) * 0.17], np.float32), 4)
        s = 0.121 / max(v[:, 1].max() - stalk[:, 1].min(), np.abs(v[:, 0]).max() * 2)
        turned = i % 4 == 3
        w, f = tube(stalk, 0.0052, 0.0068, 6)
        flip, way = (-1, 1, -1) if turned else (1, 1, 1), rot(0, r.normal(0, 0.1), r.normal(0, 0.18))
        blade = Shape(v * flip, whole, leaf.uv, (1.35, 1.3, 1.4) if turned else 1, 0.35, p).moved(way, (0.065, 0.003, 0), s)
        foot = Shape(w * flip, f, None, np.array([0.11, 0.062, 0.032]) * r.uniform(0.7, 1.3), 0.05).moved(way, (0.065, 0.003, 0), s)
        there = np.concatenate([blade.v[np.unique(whole)], foot.v])
        for q in (blade, foot):
            q.v[:, 1] += 0.002 - there[:, 1].min()
            q.v[:, 0] += 0.065 - (there[:, 0].min() + there[:, 0].max()) / 2
            hp.add(q)
        out.append(cell_of(hp.draw(N // 4, samples=24, reach=0.02, back=(1.3, 1.25, 1.35)), 0.8))
    save_sheet("dead_leaves", out, 4, 4, [(0.13, 0.13)] * len(out), 0.8, "LeafSet030")


def cell_of(g, solid=0.6):
    """A drawing of Blender as a cell of a sheet: colours carried outwards beyond the rim, light through a leaf less where others lie over it."""
    a = np.clip(g["alpha"], 0, 1)
    n = g["normal"].copy()
    n[..., 2] = np.maximum(n[..., 2], 0.12)
    all_ = np.concatenate([g["albedo"], n, g["thin"][..., None], g["ao"][..., None]], -1)
    full = np.concatenate([fill_out(all_[..., i:i + 3] if i < 6 else np.repeat(all_[..., i:i + 1], 3, -1), a, solid)[..., :3 if i < 6 else 1] for i in (0, 3, 6, 7)], -1)
    k = smooth(0.5, 0.95, a)[..., None]
    m = all_ * k + full * (1 - k)
    m[..., 3:6] /= np.linalg.norm(m[..., 3:6], axis=-1, keepdims=True)
    return dict(albedo=np.maximum(m[..., :3], 0.002), normal=m[..., 3:6], thin=np.clip(m[..., 6] * (0.45 + 0.55 * m[..., 7]), 0, 1), ao=np.clip(m[..., 7], 0, 1), alpha=a)


def frame(d, n):
    """The turn that lays y along d and z as near to n as it can."""
    d = d / np.linalg.norm(d)
    s = np.cross(d, n)
    s /= max(np.linalg.norm(s), 1e-6)
    return np.stack([s, d, np.cross(s, d)], -1)


def barked(r, P, r0, r1, tone, sides=7, lumps=0.05):
    """A twig: its colour is uneven from place to place and darker below."""
    v, f = tube(P, r0, r1, sides, int(r.integers(1e6)), lumps)
    c = np.asarray(tone, np.float32) * np.clip(r.normal(1, 0.16, (len(v), 1)), 0.5, 1.6)
    return Shape(v, f, None, c, 0.0)


def spray(leaves, seed, size, leaf, tone, bark, r0, tips=6, every=0.035, side=0.9, sides=(0.6, 1.15), droop=0.15, stalk=0.12, px=N // 2, order=2, reach=0.66, cup=(0.1, 0.55), curl=(-0.2, 0.9), wild=0.55, spread=0.17, shade=0.05, first=5.5):
    """The end of a branch in the round: shoots in all directions, most of them near the plane of the picture, leaves on stalks of their own,
    each folded, bowed and turned its own way; at the tips they stand in a bunch. `leaves`: list of (Leaf, picture)."""
    r = np.random.default_rng(seed)
    shoots, jobs = [], []

    def grow(p, d, l, rad, depth):
        P, v = [np.array(p, float)], np.array(d, float)
        for _ in range(6):
            v = v + r.normal(0, 0.13, 3) + np.array([0, 0.05, -0.02 * depth])
            v /= np.linalg.norm(v)
            P.append(P[-1] + v * l / 6)
        P = np.array(P)
        shoots.append((P, rad, depth))
        S = smooth_line(P.astype(np.float32), 5)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(S, axis=0), axis=1))])
        at = lambda t: np.array([np.interp(t, L, S[:, i]) for i in range(3)])
        way = lambda t: (lambda q: q / max(np.linalg.norm(q), 1e-6))(at(min(t + 0.01, L[-1])) - at(max(t - 0.01, 0)))
        if depth < order:
            n = int(round((first if depth == 0 else 2.4) * r.uniform(0.85, 1.15)))
            for i in range(n):
                if r.random() > side:
                    continue
                t = L[-1] * (0.2 + 0.68 * (i + r.uniform(0, 0.7)) / n)
                w, k = way(t), (-1) ** i
                a = r.uniform(*sides)
                q = np.array([w[1], -w[0], 0]) * k
                q = q / max(np.linalg.norm(q), 1e-6) + np.array([0, 0, r.normal(0.1, 0.5)])
                grow(at(t), w * np.cos(a) + q / np.linalg.norm(q) * np.sin(a), l * r.uniform(0.4, 0.62) * (1 - 0.35 * t / L[-1]), rad * 0.62, depth + 1)
        t = L[-1] * (0.32 if depth == 0 else 0.16) + r.uniform(0, every)
        i = 0
        while t < L[-1] * 0.97:
            w = way(t)
            a = i * 2.4 + r.normal(0, 0.4)
            q = np.cross(w, (0, 0, 1.0)); q /= max(np.linalg.norm(q), 1e-6)
            o = q * np.cos(a) + np.cross(q, w) * np.sin(a) * 0.75
            b = r.uniform(0.7, 1.25)
            jobs.append((at(t), w * np.cos(b) + o * np.sin(b), r.uniform(0.62, 1.0)))
            t += every * r.uniform(0.7, 1.4)
            i += 1
        w = way(L[-1])
        for i in range(tips):
            a = i / tips * 2 * np.pi + r.normal(0, 0.3)
            q = np.cross(w, (0, 0, 1.0)); q /= max(np.linalg.norm(q), 1e-6)
            o = q * np.cos(a) + np.cross(q, w) * np.sin(a)
            b = r.uniform(0.35, 1.3)
            jobs.append((P[-1], w * np.cos(b) + o * np.sin(b), r.uniform(0.7, 1.08)))
    grow((0, 0, 0), (r.normal(0, 0.08), 1, 0), size * reach, r0, 0)
    tip = np.array([p + d / np.linalg.norm(d) * leaf * k * (1 + stalk) for p, d, k in jobs])
    lo, hi = tip.min(0), tip.max(0)
    f = min((size - 0.05) / (hi[0] - lo[0]), (size - 0.05) / hi[1], 1.15)
    off = np.array([size / 2 - (lo[0] + hi[0]) / 2 * f, 0, 0])
    hp = Heap(size, size)
    pics = {}
    for P, rad, depth in shoots:
        hp.add(barked(r, smooth_line((P * f + off).astype(np.float32), 5), rad, rad * 0.42, np.array(bark) * r.uniform(0.8, 1.2)))
    for p, d, k in jobs:
        q, pic = leaves[int(r.integers(len(leaves)))]
        if id(pic) not in pics:
            pics[id(pic)] = hp.picture(pic)
        l = leaf * k * min(f, 1.05) * r.uniform(0.85, 1.12)
        d = d / np.linalg.norm(d) + np.array([0, -droop, 0])
        d /= np.linalg.norm(d)
        n = np.array([0, 0.15, 1.0]) + r.normal(0, wild, 3)
        R = frame(d, n)
        p = p * f + off
        foot = p + d * l * stalk
        hp.add(barked(r, np.array([p, (p + foot) / 2 + (0, 0.001, 0), foot]), 0.0011, 0.0009, np.array(tone) * 1.1, 4))
        b = r.lognormal(0, spread)
        warm = r.normal(0.0, 0.07)
        old = 1.35 if r.random() < 0.06 else 1.0
        c = np.array([b * (1 + warm) * old, b, b * (1 - warm)], np.float32)
        v = q.bent(r.uniform(*cup), r.uniform(*curl), r.uniform(0, 0.13), int(r.integers(1e6)), r.normal(0, 0.25))
        hp.add(Shape(v, q.f, q.uv, c, 0.8, pics[id(pic)]).moved(R, foot, l))
    g = hp.draw(px, samples=24, reach=shade, back=(1.22, 1.08, 1.5))
    return cell_of(g), round(float(off[0] / size), 3)


def nets(cs, high=256, rows=44, shape=None, veins=0.0):
    """Leaves ready for `spray`: the net and the picture of each cut-out. `veins`: how much more the net of veins stands out than in the photo,
    since a leaf is only some eighty pixels long on its sheet."""
    out = []
    for q in cs:
        f = Leaf(q, rows)
        if shape:
            f.x = f.x * shape(f.y)
        c = q.c
        if veins:
            inner = cv2.erode((q.a > 0.5).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(q.h // 110, 2), borderValue=0)
            c = fill_out(c, inner.astype(np.float32))                      # the pale rim of the scan goes
            l = np.maximum(luma(c), 1e-3)
            k = q.h / 256
            fine = np.log(blur_flat(l, 1.2 * k) / blur_flat(l, 9 * k))
            c = c * np.exp(np.clip(fine, -0.35, 0.5) * veins * cv2.GaussianBlur(inner.astype(np.float32), (0, 0), 2))[..., None] * (1 + np.clip(fine, 0, 0.3) * veins * 0.5)[..., None] ** np.array([1.3, 0.6, 0.4], np.float32)
        out.append((f, cv2.resize(c.astype(np.float32), (max(int(q.w * high / q.h), 8), high), interpolation=cv2.INTER_AREA)))
    return out


def blur_flat(f, s):
    """Softened, for a picture that does not repeat."""
    return cv2.GaussianBlur(f.astype(np.float32), (0, 0), max(s, 0.3), borderType=cv2.BORDER_REPLICATE)


def ear(hp, r, p, d, tone, l=0.009, scales=4, awn=0.006):
    """A spikelet: pointed scales over each other, each with its bristle."""
    d = d / np.linalg.norm(d)
    for i in range(scales):
        side = (-1) ** i
        q = frame(d + r.normal(0, 0.06, 3), np.array([r.normal(0, 0.5), r.normal(0, 0.3), 1.0]))
        y = np.array([0, 0.25, 0.6, 1.0])
        w = np.array([0.35, 1.0, 0.75, 0.05]) * l * 0.15
        lift = np.array([0, 0.5, 0.9, 1.1]) * l * 0.12 * side
        V = np.concatenate([np.stack([lift - w, y * l, 0 * y], -1), np.stack([lift, y * l, w * 0.8], -1), np.stack([lift + w, y * l, 0 * y], -1)])
        F = [(z * 4 + h, (z + 1) * 4 + h, (z + 1) * 4 + h + 1) for z in (0, 1) for h in range(3)] + [(z * 4 + h, (z + 1) * 4 + h + 1, z * 4 + h + 1) for z in (0, 1) for h in range(3)]
        c = np.asarray(tone) * r.lognormal(0, 0.18) * np.repeat(np.array([[0.9], [1.25], [0.9]]), 4, 0) * np.tile(np.array([[0.75], [1.0], [1.1], [1.3]]), (3, 1))
        at = p + d * l * 0.17 * i
        hp.add(Shape(V, np.array(F, np.int32), None, c, 0.4).moved(q, at))
        if awn:
            tip = at + q @ np.array([lift[-1], l, 0])
            e = tip + (d + q[:, 0] * side * 0.22 + r.normal(0, 0.08, 3)) * awn * r.uniform(0.7, 1.2)
            v, f = tube(np.array([tip, (tip + e) / 2, e]), 0.00033, 0.00022, 3)
            hp.add(Shape(v, f, None, np.asarray(tone) * 1.15, 0.3))


ALL = {k: v for k, v in globals().items() if type(v).__name__ == "function" and v.__module__ == __name__ and v.__code__.co_argcount == 0}
if __name__ == "__main__":
    for k in sys.argv[1:] or ALL:
        ALL[k]()
