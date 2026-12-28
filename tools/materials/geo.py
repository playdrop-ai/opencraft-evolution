"""Real geometry for what no photograph gives: blades, leaves, needles, stalks and crystals as triangles, drawn from above by Blender (blend.py).
A `Heap` collects them in metres, x to the right, y up in the picture, z to the viewer. Its pictures close on all sides when `wrap` is set:
what crosses an edge comes in again on the other side."""
import os
import subprocess
import sys
import tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import cv2
from lib import *

BLENDER = os.environ.get("BLENDER", "/Applications/Blender.app/Contents/MacOS/Blender")


class Shape:
    """A bundle of triangles: places, corners, place in the picture, colour, thinness, number of the picture."""

    def __init__(self, v, f, uv=None, col=(1, 1, 1), thin=0.0, tex=-1):
        n = len(v)
        self.v, self.f = np.asarray(v, np.float32), np.asarray(f, np.int32)
        self.uv = np.zeros((n, 2), np.float32) if uv is None else np.asarray(uv, np.float32)
        self.col = np.broadcast_to(np.asarray(col, np.float32), (n, 3)).copy()
        self.thin = np.broadcast_to(np.asarray(thin, np.float32), (n,)).copy()
        self.tex = tex

    def moved(self, R=None, at=(0, 0, 0), scale=1.0, tone=None):
        v = self.v * np.asarray(scale, np.float32)
        if R is not None:
            v = v @ np.asarray(R, np.float32).T
        return Shape(v + np.asarray(at, np.float32), self.f, self.uv, self.col if tone is None else self.col * np.asarray(tone, np.float32), self.thin, self.tex)


class Heap:
    def __init__(self, w, h, wrap=False, margin=0.12):
        self.w, self.h, self.wrap, self.margin = w, h, wrap, margin
        self.parts, self.pictures = [], []

    def picture(self, a):
        self.pictures.append(np.asarray(a, np.float32))
        return len(self.pictures) - 1

    def add(self, s):
        if not self.wrap:
            self.parts.append(s)
            return
        lo, hi = s.v.min(0), s.v.max(0)
        for ox in (-self.w, 0, self.w):
            for oy in (-self.h, 0, self.h):
                if hi[0] + ox > -self.margin and lo[0] + ox < self.w + self.margin and hi[1] + oy > -self.margin and lo[1] + oy < self.h + self.margin:
                    self.parts.append(s if ox == oy == 0 else s.moved(at=(ox, oy, 0)))

    def many(self, v, f, col, thin, uv=None, tex=-1):
        """k pieces of one build at once: v (k, n, 3), f (m, 3), col (k, n, 3) or (k, 1, 3), thin a number, uv (n, 2)."""
        k, n = v.shape[:2]
        lo, hi = v.min(1), v.max(1)
        col = np.broadcast_to(col, (k, n, 3))
        for ox in ((-self.w, 0, self.w) if self.wrap else (0,)):
            for oy in ((-self.h, 0, self.h) if self.wrap else (0,)):
                m = np.ones(k, bool)
                if self.wrap:
                    m = (hi[:, 0] + ox > -self.margin) & (lo[:, 0] + ox < self.w + self.margin) & (hi[:, 1] + oy > -self.margin) & (lo[:, 1] + oy < self.h + self.margin)
                j = int(m.sum())
                if j:
                    q = (v[m] + np.array([ox, oy, 0], np.float32)).reshape(-1, 3)
                    ff = (f[None] + np.arange(j)[:, None, None] * n).reshape(-1, 3)
                    self.parts.append(Shape(q, ff, None if uv is None else np.tile(uv, (j, 1)), 1, thin, tex))
                    self.parts[-1].col = col[m].reshape(-1, 3).astype(np.float32)

    def draw(self, pw, ph=None, samples=24, reach=0.06, back=(1.25, 1.12, 1.45), threads=4):
        """Gives colour, coverage, normal, height, open sky, thinness, each ph x pw."""
        ph = ph or pw
        at = np.cumsum([0] + [len(p.v) for p in self.parts])
        cat = lambda k: np.concatenate([getattr(p, k) for p in self.parts])
        data = dict(v=cat("v"), f=np.concatenate([p.f + o for p, o in zip(self.parts, at)]), uv=cat("uv"), col=cat("col"), thin=cat("thin"),
                    mat=np.concatenate([np.full(len(p.f), p.tex, np.int32) for p in self.parts]), view=np.array([self.w, self.h, pw, ph], np.float32), samples=samples, reach=reach,
                    back=np.asarray(back, np.float32), **{f"tex_{i}": t for i, t in enumerate(self.pictures)})
        # texture places are given with v from the top, Blender counts from the bottom
        data["uv"] = np.stack([data["uv"][:, 0], 1 - data["uv"][:, 1]], -1)
        os.makedirs(WORK, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=WORK) as t:
            np.savez(os.path.join(t, "scene.npz"), **data)
            r = subprocess.run([BLENDER, "-b", "--factory-startup", "--disable-autoexec", "-P", os.path.join(HERE, "blend.py"), "--", os.path.join(t, "scene.npz"), t, str(threads)], capture_output=True, text=True)
            if not os.path.isfile(os.path.join(t, "more.exr")):
                raise SystemExit("Blender failed: " + r.stdout[-1500:] + r.stderr[-1500:])
            print("   " + ", ".join(l[5:] for l in r.stdout.splitlines() if l.startswith("DREW")), f"{len(data['f'])} triangles", flush=True)
            c, n, m = (cv2.imread(os.path.join(t, k + ".exr"), cv2.IMREAD_UNCHANGED).astype(np.float32) for k in ("colour", "normal", "more"))
        a = c[..., 3]
        un = lambda v: v[..., 2::-1] / np.maximum(a, 1e-3)[..., None]
        n = un(n) * 2 - 1
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-4)
        m = un(m)
        return dict(albedo=un(c), alpha=a, normal=n, height=m[..., 0] - 10, ao=np.clip(m[..., 1], 0, 1), thin=np.clip(m[..., 2], 0, 1))


# ---------- pieces ----------
def rot(yaw=0.0, pitch=0.0, roll=0.0):
    """Turned in the picture by yaw, tipped by pitch about x, rolled about its own y first."""
    cy, sy, cp, sp, cr, sr = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch), np.cos(roll), np.sin(roll)
    return np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]]) @ np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]]) @ np.array([[cr, 0, sr], [0, 1, 0], [-sr, 0, cr]])


def ribbon_faces(segs, across=3):
    """Corners of a ribbon of `segs` pieces, `across` places wide, rows first."""
    f = []
    for i in range(segs):
        for j in range(across - 1):
            a, b, c, d = i * across + j, i * across + j + 1, (i + 1) * across + j, (i + 1) * across + j + 1
            f += [(a, b, d), (a, d, c)]
    return np.array(f, np.int32)


def ribbons(at, yaw, up0, up1, length, width, segs=5, fold=0.35, twist=0.0, taper=0.75, foot=0.8, turn=None):
    """Blades, all arguments (k,): from `at` (k, 3) in the direction `yaw`, rising by the angle up0 at the foot and up1 at the tip, swinging sideways by `turn`. Gives (k, (segs+1)*3, 3)."""
    k = len(yaw)
    t = np.linspace(0, 1, segs + 1, dtype=np.float32)
    mid = (t[1:] + t[:-1]) / 2
    a = up0[:, None] + (up1 - up0)[:, None] * mid[None]
    step = (length / segs)[:, None]
    y = yaw[:, None] + (0 if turn is None else np.asarray(turn)[:, None]) * mid[None] + np.zeros((k, segs))
    px, py = (np.concatenate([np.zeros((k, 1)), np.cumsum(np.cos(a) * q * step, 1)], 1) for q in (np.cos(y), np.sin(y)))
    z = np.concatenate([np.zeros((k, 1)), np.cumsum(np.sin(a) * step, 1)], 1)
    an = up0[:, None] + (up1 - up0)[:, None] * t[None]
    y = yaw[:, None] + (0 if turn is None else np.asarray(turn)[:, None]) * t[None] + np.zeros((k, segs + 1))
    dx, dy = np.cos(y), np.sin(y)
    p = np.stack([px, py, z], -1) + at[:, None]
    tw = np.asarray(twist)[..., None] * t[None] if np.ndim(twist) else np.full((k, segs + 1), twist) * t[None]
    side = np.stack([-dy * np.cos(tw), dx * np.cos(tw), np.sin(tw)], -1)
    nor = np.stack([-dx * np.sin(an), -dy * np.sin(an), np.cos(an)], -1)
    w = (foot + (1 - foot) * np.clip(t / 0.25, 0, 1)) * (1 - np.clip((t - (1 - taper)) / taper, 0, 1) ** 1.6) + 0.03
    w = width[:, None] * w[None] / 2
    e = side * w[..., None]
    out = np.stack([p - e + nor * (w * fold)[..., None], p, p + e + nor * (w * fold)[..., None]], 2)
    return out.reshape(k, -1, 3).astype(np.float32)


def tube(P, r0, r1, sides=6, seed=0, lumps=0.0):
    """A round, tapering stick through the places P (n, 3)."""
    P = np.asarray(P, np.float32)
    n = len(P)
    d = np.gradient(P, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
    ref = np.where(np.abs(d[:, 2:3]) < 0.9, np.array([[0, 0, 1.0]]), np.array([[1.0, 0, 0]]))
    u = np.cross(d, ref); u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-6)
    w = np.cross(d, u)
    a = np.arange(sides) / sides * 2 * np.pi
    r = np.linspace(r0, r1, n)[:, None] * (1 + lumps * np.random.default_rng(seed).normal(0, 1, (n, sides)))
    v = P[:, None] + (u[:, None] * np.cos(a)[None, :, None] + w[:, None] * np.sin(a)[None, :, None]) * r[..., None]
    f = []
    for i in range(n - 1):
        for j in range(sides):
            p, q = i * sides + j, i * sides + (j + 1) % sides
            f += [(p, q, q + sides), (p, q + sides, p + sides)]
    return v.reshape(-1, 3).astype(np.float32), np.array(f, np.int32)


class Leaf:
    """The outline of a photographed leaf as a net of triangles, 1 high, the stem at (0, 0), y along the leaf. `q` is a Cut (cards.py)."""

    def __init__(self, q, rows=40, thr=0.5):
        h, w = q.a.shape
        self.aspect, self.length = w / h, q.length
        cols = max(int(round(rows * w / h)), 6)
        a = cv2.GaussianBlur(np.pad(q.a, 2), (0, 0), max(h / rows * 0.25, 0.5))[2:-2, 2:-2]
        gy, gx = np.mgrid[0:rows + 1, 0:cols + 1]
        X, Y = gx / cols, gy / rows
        s = cv2.remap(a.astype(np.float32), (X * (w - 1)).astype(np.float32), (Y * (h - 1)).astype(np.float32), cv2.INTER_LINEAR) - thr
        s[0], s[-1], s[:, 0], s[:, -1] = (np.minimum(e, -0.01) for e in (s[0], s[-1], s[:, 0], s[:, -1]))
        P, val = np.stack([X, Y], -1).reshape(-1, 2), s.ravel()
        at, pts, tri = {}, [], []

        def corner(i):
            if i not in at:
                at[i] = len(pts); pts.append(P[i])
            return at[i]

        def cut(i, j):
            k = (min(i, j), max(i, j))
            if k not in at:
                t = val[k[0]] / (val[k[0]] - val[k[1]])
                at[k] = len(pts); pts.append(P[k[0]] + (P[k[1]] - P[k[0]]) * t)
            return at[k]
        c1 = cols + 1
        for y in range(rows):
            for x in range(cols):
                i = y * c1 + x
                for t in ((i, i + c1, i + 1), (i + 1, i + c1, i + c1 + 1)) if (x + y) % 2 else ((i, i + c1, i + c1 + 1), (i, i + c1 + 1, i + 1)):
                    poly = []
                    for a_, b_ in zip(t, t[1:] + t[:1]):
                        if val[a_] > 0:
                            poly.append(corner(a_))
                        if (val[a_] > 0) != (val[b_] > 0):
                            poly.append(cut(a_, b_))
                    tri += [(poly[0], poly[m], poly[m + 1]) for m in range(1, len(poly) - 1)]
        uv = np.array(pts, np.float32)
        self.uv, self.f = uv, np.array(tri, np.int32)
        foot = q.a[int(h * 0.94):].sum(0)
        x0 = float((foot * np.arange(w)).sum() / max(foot.sum(), 1e-3) / w) if foot.sum() > 0 else 0.5
        self.x, self.y = (uv[:, 0] - x0) * self.aspect, 1 - uv[:, 1]

    def bent(self, fold=0.3, curl=0.3, wave=0.0, seed=0, side=0.0):
        """`fold`: how far the halves rise beside the rib, `curl`: how far the tip bows down (rad), `wave`: ripples of the rim."""
        r = np.random.default_rng(seed)
        x, y = self.x, self.y
        half = self.aspect / 2
        z = np.sqrt((x / half) ** 2 + 0.02) * half * fold
        z = z + wave * half * (np.abs(x) / half) ** 1.5 * np.sin(y * r.uniform(9, 15) + r.uniform(0, 6) + np.sign(x) * r.uniform(0, 3))
        x = x + side * y * y * 0.3
        if abs(curl) > 1e-3:
            a = curl * y
            yy = np.sin(a) / curl
            zz = -(1 - np.cos(a)) / curl
            return np.stack([x, yy + z * np.sin(a), zz + z * np.cos(a)], -1).astype(np.float32)
        return np.stack([x, y, z], -1).astype(np.float32)
