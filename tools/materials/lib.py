"""Shared helpers of the material workshop: seamless noise, colour, normals, shading of previews, and the file every
material ends in. Python 3 with numpy and opencv. All fields are square, seamless arrays; row 0 is the top of the picture.

A finished material is a folder `<work>/maps/<name>` with `maps.npz`:
  albedo  float16 (n, n, 3)  linear light, 0..1
  height  float32 (n, n)     metres, 0 = middle
  normal  float16 (n, n, 3)  x right, y up in the picture, z out of the surface
  rough   float16 (n, n)     0..1 as artists use it (alpha = rough * rough)
  ao      float16 (n, n)     share of the sky that is seen
  alpha   float16 (n, n)     only for cards and ore: how much of the thing is there
"""
import os
os.environ.setdefault("OPENCV_IO_ENABLE_OPENEXR", "1")
import json
import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get("MATERIALS_WORK", os.path.join(HERE, "work"))  # git ignores it
PHOTOS = os.environ.get("MATERIALS_PHOTOS", "")
SCANS = os.environ.get("MATERIALS_SCANS", "")     # the owner's older scans: scan_<n>_d.jpg colour, scan_<n>_n.jpg normal x, y and roughness
N = 1024
cv2.setNumThreads(4)


# ---------- colour ----------
def to_linear(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(c):
    c = np.clip(np.asarray(c, np.float32), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055).astype(np.float32)


def luma(c):
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722


def picture(path, n=None, linear=True, gray=False):
    a = cv2.imread(path, cv2.IMREAD_GRAYSCALE if gray else cv2.IMREAD_COLOR)
    if a is None:
        raise SystemExit("cannot read " + path)
    if not gray:
        a = cv2.cvtColor(a, cv2.COLOR_BGR2RGB)
    a = a.astype(np.float32) / 255
    a = to_linear(a) if linear else a
    if n and a.shape[:2] != (n, n):
        a = cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA if a.shape[0] >= n else cv2.INTER_CUBIC)
    return a


def part(name, kind):
    """The file of one map of a set: Poly Haven and ambientCG name them differently."""
    d = os.path.join(PHOTOS, name)
    names = dict(color=("Diffuse", "Color"), normal=("nor_gl", "NormalGL"), rough=("Rough", "Roughness"), ao=("AO", "AmbientOcclusion"),
                 height=("Displacement", "Displacement"), alpha=("", "Opacity"))[kind]
    for f in (f"{names[0]}.jpg", f"{name}_2K-JPG_{names[1]}.jpg"):
        if os.path.isfile(os.path.join(d, f)):
            return os.path.join(d, f)
    return None


class Scan:
    """One photographed material: colour in linear light, slopes, height in metres, roughness and occlusion, all n x n and seamless.
    A displacement picture says nothing about metres; its scale is the one whose slopes fit the normal map best."""

    def __init__(self, name, metres, n=N, relief=1.0):
        self.name, self.metres = name, metres
        self.a = picture(part(name, "color"), n)
        m = picture(part(name, "normal"), n, linear=False) * 2 - 1
        x, y = m[..., 0] - m[..., 0].mean(), m[..., 1] - m[..., 1].mean()
        z = np.maximum(m[..., 2], 0.12)
        self.gx, self.gy = -x / z * relief, -y / z * relief
        self.rough = picture(part(name, "rough"), n, linear=False, gray=True)
        fine = height_from_slopes(self.gx, self.gy, metres)
        d = part(name, "height")
        if d:
            wide = blur(picture(d, n, linear=False, gray=True), 1.5)
            sx, sy = slope(wide, metres)
            bx, by = blur(self.gx, 1.5), blur(self.gy, 1.5)
            k = float((sx * bx + sy * by).sum() / max((sx * sx + sy * sy).sum(), 1e-9))
            self.fit = k
            self.h = blur(wide, 5) * k + fine - blur(fine, 5) if k > 0 else fine
        else:
            self.h, self.fit = fine, 0
        self.h -= np.median(self.h)
        ao = part(name, "ao")
        self.ao = picture(ao, n, linear=False, gray=True) if ao else occlusion(self.h, metres)

    @property
    def normal(self):
        return normal_from(self.gx, self.gy)

    FIELDS = ("a", "gx", "gy", "rough", "ao", "h")

    def copy(self, f):
        """The same material with `f` done to every field."""
        o = object.__new__(Scan)
        o.name, o.metres, o.fit = self.name, self.metres, self.fit
        for k in self.FIELDS:
            setattr(o, k, f(getattr(self, k)))
        return o

    def turned(self, quarters=1, mirror=False):
        """Turned against the clock, so that the same photo does not show the same marks in two materials."""
        o = self.copy(lambda v: v[:, ::-1] if mirror else v)
        if mirror:
            o.gx = -o.gx
        for _ in range(quarters % 4):
            o = o.copy(lambda v: np.rot90(v))
            o.gx, o.gy = -o.gy, o.gx
        return o.copy(lambda v: np.ascontiguousarray(v))

    def moved(self, dx, dy):
        return self.copy(lambda v: np.roll(v, (dy, dx), (0, 1)))

    def deeper(self, k, slopes=None):
        o = self.copy(lambda v: v)
        o.h, o.gx, o.gy = self.h * k, self.gx * (slopes or k), self.gy * (slopes or k)
        return o

    def cut_out(self, x, y, n, band, seed=1):
        """A square of n pixels from a finer map, closed to a repeat again: the `band` beyond it is laid over the opposite side along a ragged line."""
        m = self.a.shape[0]
        g = np.arange(n + band)
        ix = np.ix_((y + g) % m, (x + g) % m)
        big = self.copy(lambda v: v[ix])

        def close(o, side):
            """Lays the strip beyond the far side over the near one. The cut between them runs where both look most alike."""
            take = (lambda v, a, b: v[:, a:b]) if side else (lambda v, a, b: v[a:b])
            err = 0.0
            for f, k in ((np.log(np.maximum(luma(o.a), 1e-3)), 1.0), (o.gx, 0.6), (o.gy, 0.6), (o.h - o.h.mean(), 0.5 / max(float(o.h.std()), 1e-6))):
                err = err + np.abs(take(f, 0, band) - take(f, n, n + band)) * k
            w = cheapest(err if side else err.T)
            w = w if side else w.T
            return o.copy(lambda v: np.concatenate([mix(take(v, n, n + band), take(v, 0, band), w), take(v, band, n)], 1 if side else 0))
        o = close(close(big, True), False)
        o.metres = self.metres * n / m
        return o

    def widen(self, k, n=N, seed=5, patches=7, freq=5):
        """The material over k times as many metres: the map lies there k by k times, in patches that each begin somewhere else in it."""
        m = n // k
        r = np.random.default_rng(seed)
        small = self.copy(lambda v: np.tile(cv2.resize(v, (m, m), interpolation=cv2.INTER_AREA), (k, k) + (1,) * (v.ndim - 2)))
        best, out = None, None
        for i in range(patches):
            w = fbm(n, freq, seed * 17 + i, 4)
            s = small.moved(int(r.integers(m)), int(r.integers(m)))
            if best is None:
                best, out = w, s
                continue
            t = smooth(-0.02, 0.02, w - best)
            out = blend(out, s, t)
            best = np.maximum(w, best)
        out.metres = self.metres * k
        return out


class Own(Scan):
    """One of the owner's older scans, 1024 pixels: colour, and normal x, normal y and roughness in one picture. `gen_...` are the owner's
    pictures without a scan of the relief."""

    def __init__(self, number, metres, n=N, relief=1.0):
        made = str(number).startswith("gen_")
        self.name, self.metres, self.fit = str(number) if made else f"scan_{number}", metres, 0
        self.a = picture(os.path.join(SCANS, f"{number}.jpg" if made else f"scan_{number}_d.jpg"), n)
        f = os.path.join(SCANS, f"scan_{number}_n.jpg")
        if os.path.isfile(f):
            m = picture(f, n, linear=False)
            x, y = m[..., 0] * 2 - 1, m[..., 1] * 2 - 1
            x, y = x - x.mean(), y - y.mean()
            z = np.sqrt(np.clip(1 - x * x - y * y, 0.03, 1))
            self.gx, self.gy, self.rough = -x / z * relief, -y / z * relief, m[..., 2]
            self.h = height_from_slopes(self.gx, self.gy, metres)
        else:       # colour only: what is darker lies deeper
            g = np.log(np.maximum(luma(self.a), 1e-3))
            h = sum((blur(g, a) - blur(g, b)) * w for a, b, w in ((0.6, 2, 0.4), (2, 6, 0.8), (6, 18, 0.8)))
            self.h = np.tanh(h / (h.std() * 2.2)) * 0.006 * relief
            self.gx, self.gy = slope(self.h, metres)
            self.rough = np.full((n, n), 0.9, np.float32)
        self.h = self.h - np.median(self.h)
        self.ao = occlusion(self.h, metres, 0.08)


def normal_from(gx, gy):
    v = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    return (v / np.linalg.norm(v, axis=-1, keepdims=True)).astype(np.float32)


def blend(p, q, t):
    """Two materials, t of the second."""
    o = p.copy(lambda v: v)
    for k in p.FIELDS:
        setattr(o, k, mix(getattr(p, k), getattr(q, k), t))
    return o


def cheapest(err, soft=1.3):
    """A cut from the top to the bottom of a strip along the smallest differences: 0 left of it, 1 right of it, over a few pixels."""
    h, w = err.shape
    e = cv2.GaussianBlur(err.astype(np.float32), (0, 0), 1.0) + 1e-3
    away = np.abs(np.arange(w) - (w - 1) / 2) / (w / 2)
    e = e + (away[None] ** 6).astype(np.float32) * 9                         # not along the rims of the strip
    best = np.zeros(h, int)
    c = e.copy()
    for y in range(1, h):
        p = c[y - 1]
        c[y] += np.minimum(p, np.minimum(np.r_[1e9, p[:-1]], np.r_[p[1:], 1e9]))
    x = int(np.argmin(c[-1]))
    for y in range(h - 1, -1, -1):
        best[y] = x
        if y:
            lo = max(x - 1, 0)
            x = lo + int(np.argmin(c[y - 1][lo:x + 2]))
    d = np.arange(w)[None] - best[:, None]
    return np.clip(d / (2 * soft) + 0.5, 0, 1).astype(np.float32)


def heal(s, mask, seed=1, tries=160, reach=12):
    """Covers what `mask` marks. Every spot gets one whole piece of the same material from elsewhere, the one whose surroundings fit best, and
    the two meet along a ragged line where the higher one lies over the lower. So nothing goes soft, as it would if several were mixed."""
    n = mask.shape[0]
    r = np.random.default_rng(seed)
    bad = dilate((mask > 0.25).astype(np.uint8), 4)
    if not bad.any():
        return s
    o = s.copy(lambda v: v.copy())
    wide = blur(s.h, 30)
    l = np.log(np.maximum(luma(s.a), 1e-3))
    see = np.stack([blur(l, 1.5), blur(s.gx, 1.5) * 0.7, blur(s.gy, 1.5) * 0.7, (s.h - wide) / max(float((s.h - wide).std()), 1e-6) * 0.12], -1)
    clean = cv2.integral(np.tile(bad, (2, 2)))
    left = bad.copy()
    rag = fbm(n, max(n // 24, 4), seed + 5, 4, 0.6)
    while left.any():
        ys, xs = np.nonzero(left)
        # one spot: what hangs together, seen across the edges of the tile
        y0, x0 = ys[0], xs[0]
        turned = np.roll(left, (n // 2 - y0, n // 2 - x0), (0, 1))
        _, lab, st, _ = cv2.connectedComponentsWithStats(turned, connectivity=8)
        i = lab[n // 2, n // 2]
        bx, by, bw, bh = st[i, :4]
        bw, bh = min(bw, n // 3), min(bh, n // 3)                                 # a long one is covered piece by piece
        if st[i, 2] > bw or st[i, 3] > bh:
            by = min(max(by, n // 2 - bh // 2), by + st[i, 3] - bh); bx = min(max(bx, n // 2 - bw // 2), bx + st[i, 2] - bw)
        pad = reach + 6
        gy, gx = np.arange(by - pad, by + bh + pad), np.arange(bx - pad, bx + bw + pad)
        spot = np.zeros((len(gy), len(gx)), np.uint8)
        spot[pad:pad + bh, pad:pad + bw] = (lab[by:by + bh, bx:bx + bw] == i)
        iy, ix = (gy - n // 2 + y0) % n, (gx - n // 2 + x0) % n
        far = cv2.distanceTransform(1 - spot, cv2.DIST_L2, 5)
        ring = ((far > 0) & (far < reach + 5) & (bad[np.ix_(iy, ix)] == 0)).astype(np.float32)
        ring = ring if ring.sum() > 20 else (far > 0).astype(np.float32)
        here = see[np.ix_(iy, ix)]
        best = None
        for _ in range(tries):
            dy, dx = r.integers(0, n, 2)
            if min(dy, n - dy) < len(gy) * 0.7 and min(dx, n - dx) < len(gx) * 0.7:
                continue
            ty, tx = (iy[0] + dy) % n, (ix[0] + dx) % n
            dirt = clean[ty + len(gy), tx + len(gx)] - clean[ty, tx + len(gx)] - clean[ty + len(gy), tx] + clean[ty, tx]
            there = see[np.ix_((iy + dy) % n, (ix + dx) % n)]
            d = there - here
            d[..., 0] -= (d[..., 0] * ring).sum() / ring.sum() * 0.7
            c = float((np.abs(d).sum(-1) * ring).sum() / ring.sum()) + dirt / len(gy) / len(gx) * 6
            if best is None or c < best[0]:
                best = (c, dy, dx)
        _, dy, dx = best
        a, b = np.ix_(iy, ix), np.ix_((iy + dy) % n, (ix + dx) % n)
        high = np.clip((s.h - wide)[b] - (o.h - wide)[a], -1e9, 1e9) / max(float((s.h - wide).std()), 1e-6)
        t = far / reach - np.clip(high, -1.5, 1.5) * 0.22 * (far > 1) - rag[a] * 0.9 * (far > 1)
        k = np.clip((0.55 - t) * reach / 2.2 + 0.5, 0, 1) * (far < reach + 4)
        k = cv2.GaussianBlur(np.maximum(k, spot).astype(np.float32), (0, 0), 0.7)
        lift = float((((l[a] - l[b]) * ring).sum() / ring.sum())) * 0.7
        new = {f: getattr(s, f)[b] for f in s.FIELDS}
        new["a"] = new["a"] * np.exp(lift)
        new["h"] = (s.h - wide)[b] + wide[a]
        for f in s.FIELDS:
            v = getattr(o, f)
            v[a] = mix(v[a], new[f], k)
        l[a] = mix(l[a], l[b] + lift, k)
        left[a] = np.where((spot > 0) | (far < 1.5), 0, left[a]) if st[i, 2] <= bw and st[i, 3] <= bh else np.where(spot > 0, 0, left[a])
    return o


def calm(s, k=2.0, seed=1, sizes=(7, 16), high=True, tries=160, extra=None):
    """Takes the landmarks out of a photograph: single spots much paler, darker, higher or lower than the rest are what the eye finds
    again in every repeat. Parts of the same photo from elsewhere cover them. `extra`: a mask of further places to cover."""
    m = np.zeros(s.h.shape, np.float32) if extra is None else extra.astype(np.float32)
    l = np.log(np.maximum(luma(s.a), 1e-3))
    for f in [l] + ([s.h] if high else []):
        for q in sizes:
            d = blur(f, q) - blur(f, q * 6)
            m = np.maximum(m, smooth(k, k + 0.5, np.abs(d - np.median(d)) / d.std()))
    o = heal(s, m, seed, tries)
    slow = smooth(0, 1, blur(dilate((m > 0.25).astype(np.float32), 12), 12))      # the wide swelling under a covered spot goes too
    wide = blur(o.h, 40)
    o.h = o.h - wide + mix(wide, blur(o.h, 90), slow)
    return o


def quilt(s, seed=1, patches=6, freq=3, turn=True):
    """The same material laid anew: patches of the photo, each from another place and turned another way, meet along ragged lines where
    the higher one covers the lower. Bands and slopes that ran through the whole photo are gone."""
    r = np.random.default_rng(seed)
    n = s.h.shape[0]
    flat = s.copy(lambda v: v)
    flat.h = s.h - blur(s.h, 60)
    best, out = None, None
    for i in range(patches):
        q = (flat.turned(int(r.integers(4)), bool(r.integers(2))) if turn else flat).moved(int(r.integers(n)), int(r.integers(n)))
        w = fbm(n, freq, seed * 31 + i, 6, 0.55) + q.h / max(float(q.h.std()), 1e-6) * 0.012
        if best is None:
            best, out = w, q
            continue
        out = blend(out, q, smooth(-0.012, 0.012, w - best))
        best = np.maximum(w, best)
    out.metres = s.metres
    return out


def even(a, sigma, k):
    """Takes `k` of the slow changes in brightness out: they are light of the day of the photo, and they show the repeat."""
    l = luma(a)
    b = blur(l, sigma)
    return a * ((b.mean() / np.maximum(b, 1e-4)) ** k)[..., None]


def unshade(a, ao, k=0.5, floor=0.3):
    """A photograph holds the shade of its hollows already. Takes a part of it out, or it would be there twice."""
    return a / np.maximum(ao, floor)[..., None] ** k


def tint(a, keep, tone=None):
    """Keeps a share of the colours and turns the rest to the hue of `tone` at the same brightness."""
    l = luma(a)[..., None]
    t = np.ones(3, np.float32) if tone is None else np.asarray(tone, np.float32) / float(luma(np.asarray(tone, np.float32)))
    return np.maximum(l * t + (a - l * (a.reshape(-1, 3).mean(0) / luma(a.reshape(-1, 3).mean(0)))) * keep, 0.001)


def set_mean(a, mean, mask=None):
    """Brings the mean of a linear picture to `mean`, keeping its contrast in stops."""
    m = a.reshape(-1, 3).mean(0) if mask is None else (a * mask[..., None]).sum((0, 1)) / max(mask.sum(), 1e-6)
    return a * (np.asarray(mean, np.float32) / np.maximum(m, 1e-5))


def saturate(a, k):
    l = luma(a)[..., None]
    return np.maximum(l + (a - l) * k, 0)


def contrast(a, k, pivot=None):
    """Contrast in stops around the mean, all three channels alike."""
    l = np.maximum(luma(a), 1e-5)
    p = np.exp(np.log(l).mean()) if pivot is None else pivot
    return a * ((l / p) ** (k - 1))[..., None]


# ---------- seamless filters ----------
def blur(a, sigma):
    """Gaussian blur that wraps around the edges."""
    if sigma <= 0:
        return a.astype(np.float32)
    n = a.shape[0]
    pad = min(n, int(sigma * 3.5) + 2)
    if sigma > 24:
        # wide blurs through the spectrum
        f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.rfftfreq(n)[None] ** 2
        g = np.exp(-2 * np.pi ** 2 * sigma ** 2 * f)
        if a.ndim == 2:
            return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(np.float32)
        return np.stack([np.fft.irfft2(np.fft.rfft2(a[..., i]) * g, s=a.shape[:2]) for i in range(a.shape[2])], -1).astype(np.float32)
    b = cv2.copyMakeBorder(a.astype(np.float32), pad, pad, pad, pad, cv2.BORDER_WRAP)
    b = cv2.GaussianBlur(b, (0, 0), sigma)
    return b[pad:-pad, pad:-pad]


def dilate(a, r):
    pad = int(r) + 1
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * int(r) + 1,) * 2)
    b = cv2.dilate(cv2.copyMakeBorder(a, pad, pad, pad, pad, cv2.BORDER_WRAP), k)
    return b[pad:-pad, pad:-pad]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def norm01(a, lo=0.5, hi=99.5):
    p, q = np.percentile(a, [lo, hi])
    return np.clip((a - p) / max(q - p, 1e-9), 0, 1).astype(np.float32)


def mix(a, b, t):
    if np.ndim(a) == 3 or np.ndim(b) == 3 or (np.ndim(a) == 1 and np.ndim(t) == 2):
        t = np.asarray(t)[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


# ---------- seamless noise ----------
def perlin(n, freq, seed, freqy=None):
    """Gradient noise, `freq` cells across the picture, about -1..1."""
    fx = int(freq)
    fy = int(freqy or freq)
    r = np.random.default_rng(seed)
    ang = r.random((fy, fx)) * 2 * np.pi
    gx, gy = np.cos(ang).astype(np.float32), np.sin(ang).astype(np.float32)
    x = np.arange(n, dtype=np.float32) * fx / n
    y = np.arange(n, dtype=np.float32) * fy / n
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi
    u = (xf * xf * xf * (xf * (xf * 6 - 15) + 10))[None]
    v = (yf * yf * yf * (yf * (yf * 6 - 15) + 10))[:, None]

    def g(ix, iy, dx, dy):
        i = np.ix_(iy % fy, ix % fx)
        return gx[i] * dx[None] + gy[i] * dy[:, None]
    a, b = g(xi, yi, xf, yf), g(xi + 1, yi, xf - 1, yf)
    c, d = g(xi, yi + 1, xf, yf - 1), g(xi + 1, yi + 1, xf - 1, yf - 1)
    return ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) * 1.5


def fbm(n, freq, seed, octaves=6, gain=0.5, freqy=None, ridged=False, lac=2):
    out = np.zeros((n, n), np.float32)
    amp, tot, fy = 1.0, 0.0, freqy or freq
    f = freq
    for i in range(octaves):
        if max(f, fy) > n / 2:
            break
        p = perlin(n, round(f), seed * 131 + i, round(fy))
        out += amp * ((1 - np.abs(p) * 2) if ridged else p)
        tot += amp
        amp *= gain
        f *= lac
        fy *= lac
    return out / tot


def white(n, seed, sigma=0.0):
    a = np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32)
    if sigma:
        a = blur(a, sigma)
        a /= a.std()
    return a


def waves(metres, length, seed, spread=0.24, turn=0.25, n=N, narrow=0.17):
    """Parallel waves as wind and water make them, with forks and gaps: noise of one wavelength and one direction.
    Gives the phase of the wave (0..1, rising upwards in the picture) and its strength (mean 1, 0 where crests end)."""
    f = np.fft.fftfreq(n) * n
    fx, fy = f[None], -f[:, None]
    k0 = metres / length
    q = np.hypot(fx, fy)
    an = np.arctan2(fx, fy) - turn
    an = (an + np.pi) % (2 * np.pi) - np.pi
    w = np.exp(-0.5 * ((q - k0) / (k0 * narrow)) ** 2) * np.exp(-0.5 * (an / spread) ** 2)
    z = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).standard_normal((n, n))) * w)
    return (np.angle(z) / (2 * np.pi) % 1).astype(np.float32), (np.abs(z) / np.abs(z).mean()).astype(np.float32)


def cells(n, freq, seed, jitter=1.0, dx=None, dy=None, freqy=None, stretch=(1.0, 1.0)):
    """Worley cells. Returns distance to the nearest and second nearest point (in cells), the id of the nearest (0..1 random),
    the distance to the border between the two, and the vector to the nearest point."""
    fx, fy = int(freq), int(freqy or freq)
    r = np.random.default_rng(seed)
    px = 0.5 + (r.random((fy, fx)) - 0.5) * jitter
    py = 0.5 + (r.random((fy, fx)) - 0.5) * jitter
    rnd = r.random((fy, fx)).astype(np.float32)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    x = np.mod((x + (0 if dx is None else dx)) / n, 1) * fx
    y = np.mod((y + (0 if dy is None else dy)) / n, 1) * fy
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    f1 = np.full((n, n), 9e9, np.float32)
    f2 = np.full((n, n), 9e9, np.float32)
    idd = np.zeros((n, n), np.float32)
    v1 = np.zeros((n, n, 2), np.float32)
    v2 = np.zeros((n, n, 2), np.float32)
    rad = 2
    for j in range(-rad, rad + 1):
        for i in range(-rad, rad + 1):
            cx, cy = (xi + i) % fx, (yi + j) % fy
            ddx = (xi + i + px[cy, cx] - x) * stretch[0]
            ddy = (yi + j + py[cy, cx] - y) * stretch[1]
            d = ddx * ddx + ddy * ddy
            near = d < f1
            second = (~near) & (d < f2)
            f2 = np.where(near, f1, np.where(second, d, f2))
            v2 = np.where(near[..., None], v1, np.where(second[..., None], np.stack([ddx, ddy], -1), v2))
            f1 = np.where(near, d, f1)
            v1 = np.where(near[..., None], np.stack([ddx, ddy], -1), v1)
            idd = np.where(near, rnd[cy, cx], idd)
    e = v2 - v1
    border = np.abs(((v1 + v2) * 0.5 * e).sum(-1)) / np.maximum(np.sqrt((e * e).sum(-1)), 1e-6)
    return np.sqrt(f1), np.sqrt(f2), idd, border.astype(np.float32), v1.astype(np.float32)


# ---------- relief ----------
def slope(h, metres):
    """dh/dx (right) and dh/dy (up) of a height in metres."""
    n = h.shape[0]
    t = metres / n
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * t)
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) / (2 * t)
    return gx, gy


def normal_of(h, metres, k=1.0):
    gx, gy = slope(h, metres)
    v = np.stack([-gx * k, -gy * k, np.ones_like(gx)], -1)
    return (v / np.linalg.norm(v, axis=-1, keepdims=True)).astype(np.float32)


def height_from_slopes(gx, gy, metres):
    """The height whose slopes are nearest to the given ones (Frankot and Chellappa), seamless."""
    n = gx.shape[0]
    wx = np.fft.fftfreq(n)[None] * 2 * np.pi * n / metres
    wy = -np.fft.fftfreq(n)[:, None] * 2 * np.pi * n / metres
    d = wx ** 2 + wy ** 2
    d[0, 0] = 1
    h = np.fft.ifft2((-1j * wx * np.fft.fft2(gx) - 1j * wy * np.fft.fft2(gy)) / d)
    h = np.real(h)
    return (h - h.mean()).astype(np.float32)


def occlusion(h, metres, reach=0.12, dirs=12, steps=10, strength=1.0):
    """Share of the open sky over each point of a height, by walking to the horizon in a few directions."""
    n = h.shape[0]
    t = metres / n
    out = np.zeros((n, n), np.float32)
    far = reach / t
    for i in range(dirs):
        a = (i + 0.5) * 2 * np.pi / dirs
        top = np.zeros((n, n), np.float32)
        for s in range(1, steps + 1):
            r = max(1.0, far * (s / steps) ** 1.8)
            dx, dy = int(round(np.cos(a) * r)), int(round(np.sin(a) * r))
            if dx == 0 and dy == 0:
                continue
            d = np.hypot(dx, dy) * t
            top = np.maximum(top, (np.roll(h, (-dy, -dx), (0, 1)) - h) / d)
        s2 = top / np.sqrt(1 + top * top)
        out += 1 - s2 * s2
    return np.clip(out / dirs, 0, 1) ** strength


def relight(m, metres, sun=35.0, azimuth=135.0, tiles=1, view=None, sky=(0.42, 0.55, 0.8), exposure=1.0, shadows=True):
    """A quick picture of a material lying flat under a sun, seen from straight above. For judging, not for the game."""
    a = np.asarray(m["albedo"], np.float32)
    h = np.asarray(m["height"], np.float32)
    nn = np.asarray(m["normal"], np.float32)
    ro = np.asarray(m["rough"], np.float32)
    ao = np.asarray(m["ao"], np.float32)
    n = a.shape[0]
    e, z = np.radians(sun), np.radians(azimuth)
    l = np.array([np.cos(e) * np.cos(z), np.cos(e) * np.sin(z), np.sin(e)], np.float32)
    lit = np.ones((n, n), np.float32)
    if shadows:
        t = metres / n
        for s in range(1, 90):
            r = s * 1.15
            dx, dy = l[0] / np.hypot(l[0], l[1]) * r, -l[1] / np.hypot(l[0], l[1]) * r
            up = r * t * np.tan(e)
            o = np.roll(h, (-int(round(dy)), -int(round(dx))), (0, 1))
            lit = np.minimum(lit, np.clip(1 - (o - h - up) / (t * 0.8 + up * 0.06), 0, 1))
            if up > h.max() - h.min():
                break
    nl = np.clip((nn * l).sum(-1), 0, 1) * lit
    v = np.array([0, 0, 1], np.float32)
    hv = (l + v) / np.linalg.norm(l + v)
    nh = np.clip((nn * hv).sum(-1), 0, 1)
    al = np.clip(ro, 0.05, 1) ** 2
    d = al ** 2 / (np.pi * (nh ** 2 * (al ** 2 - 1) + 1) ** 2)
    spec = d * 0.04 * 0.25 / np.maximum(0.25, 0.5)
    sunc = np.array([1.0, 0.93, 0.82], np.float32) * 4.2
    skyc = np.array(sky, np.float32) * 1.05
    up = 0.5 + 0.5 * nn[..., 2]
    c = a * (nl[..., None] * sunc / np.pi * 1.0 + (ao * up)[..., None] * skyc / np.pi * 1.6) + (spec * nl)[..., None] * sunc * 0.5
    c = c * 1.55 * exposure
    c = c * (1 + c / 16) / (1 + c)      # a soft shoulder
    c = to_srgb(c * 1.35)
    if tiles > 1:
        c = np.tile(c, (tiles, tiles, 1))
    return (np.clip(c, 0, 1) * 255).astype(np.uint8)


def save(name, metres, albedo, height, rough, normal=None, ao=None, alpha=None, reach=0.12, note="", centre=True, **extra):
    """Finishes one material. Height is centred if wanted; normal and occlusion come from the height when they are not given."""
    d = os.path.join(WORK, "maps", name)
    os.makedirs(d, exist_ok=True)
    height = np.asarray(height, np.float32)
    if centre:
        height = height - np.median(height)
    if normal is None:
        normal = normal_of(height, metres)
    if ao is None:
        ao = occlusion(height, metres, reach)
    n = height.shape[0]
    rough = np.broadcast_to(np.asarray(rough, np.float32), (n, n))
    m = dict(albedo=np.clip(albedo, 0.002, 0.95).astype(np.float16), height=height.astype(np.float32), normal=np.asarray(normal).astype(np.float16),
             rough=np.clip(rough, 0.03, 1).astype(np.float16), ao=np.clip(ao, 0, 1).astype(np.float16))
    if alpha is not None:
        m["alpha"] = np.clip(alpha, 0, 1).astype(np.float16)
    bad = [k for k, v in m.items() if not np.isfinite(v).all()]
    assert not bad, f"{name}: holes in {bad}"
    np.savez(os.path.join(d, "maps.npz"), **m)
    lo, hi = np.percentile(height, [0.2, 99.8])
    mean = np.asarray(m["albedo"], np.float32).reshape(-1, 3).mean(0)
    json.dump(dict(name=name, metres=metres, low=float(lo), high=float(hi), mean=[round(float(v), 4) for v in mean], rough=round(float(np.mean(m["rough"].astype(np.float32))), 3),
                   note=note, **extra), open(os.path.join(d, "meta.json"), "w"), indent=1)
    cv2.imwrite(os.path.join(d, "albedo.jpg"), cv2.cvtColor((to_srgb(m["albedo"]) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 93])
    cv2.imwrite(os.path.join(d, "lit.jpg"), cv2.cvtColor(relight(m, metres), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 93])
    print(f"{name}: {metres} m, height {lo * 1000:.0f}..{hi * 1000:.0f} mm, albedo {mean.round(3)}, rough {m['rough'].astype(np.float32).mean():.2f}, ao {m['ao'].astype(np.float32).mean():.2f}", flush=True)
    return m


def load(name):
    return dict(np.load(os.path.join(WORK, "maps", name, "maps.npz")))
