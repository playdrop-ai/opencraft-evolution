"""The materials that cover faces, one function each, made from the photographs. Run through build.py, or alone:
    MATERIALS_PHOTOS=<sets> MATERIALS_WORK=<folder> python3 -I tiles.py [names]
Mean albedos are linear light, in the range measured for the real thing (soil 0.05 to 0.15, rock 0.1 to 0.5, bark 0.08 to 0.2)."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import cv2
from lib import *
from geo import *


def rows_of(h, near, spread=0.35):
    """Where the joints between boards or courses lie, in pixels from the top: the lowest lines of a height, about `near` of them."""
    n = h.shape[0]
    line = h.mean(1)
    line = line - np.convolve(np.concatenate([line[-n // 8:], line, line[:n // 8]]), np.ones(n // 8) / (n // 8), "same")[n // 8:-(n // 8)]
    step = n / near
    taken = []
    for y in np.argsort(line):
        if all(min(abs(y - t), n - abs(y - t)) > step * (1 - spread) for t in taken):
            taken.append(int(y))
        if len(taken) == near:
            break
    return sorted(taken)


def straighten(maps, joints):
    """Moves the joints to equal distances, the first one onto the top edge, so that a whole number of boards fits a block."""
    n = maps[0].shape[0]
    k = len(joints)
    ys = np.array(list(joints) + [joints[0] + n], np.float32)
    y = np.interp((np.arange(n) + 0.5) / n * k, np.arange(k + 1), ys + 0.5) - 0.5
    x = np.arange(n, dtype=np.float32)
    mx, my = np.meshgrid(x, y.astype(np.float32))
    out = []
    for m in maps:
        b = cv2.copyMakeBorder(m.astype(np.float32), 0, n, 0, 0, cv2.BORDER_WRAP)
        out.append(cv2.remap(b, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP).astype(np.float32))
    return out


def put_down(name, s, a, note, rough=None, h=None, normal=None, **extra):
    """Saves a material whose relief is that of the scan `s`."""
    h = s.h if h is None else h
    save(name, extra.pop("metres", s.metres), a, h, s.rough if rough is None else rough, normal=normal_from(s.gx, s.gy) if normal is None else normal, note=note, **extra)


def relief(s, more, metres=None):
    """The scan with a height of our own on top."""
    o = s.copy(lambda v: v)
    gx, gy = slope(more.astype(np.float32), metres or s.metres)
    o.h, o.gx, o.gy = s.h + more, s.gx + gx, s.gy + gy
    return o


def level(s, wide, much):
    """Takes back the broad forms of a scan, wider than `wide` pixels: a single swelling throws a shade that is found again in every repeat."""
    o = s.copy(lambda v: v)
    o.h, o.gx, o.gy = s.h - blur(s.h, wide) * much, s.gx - blur(s.gx, wide) * much, s.gy - blur(s.gy, wide) * much
    return o


def moss_on(s, a, rough, amount, metres, seed, thick=0.012, ragged=0.35):
    """Lays moss over a finished rock: `amount` 0..1 says where. Cushions rise, the rock is still seen between them."""
    m = Own("carpet", metres, relief=1.0)
    if metres > 1.2:
        m = Own("carpet", metres / 2).widen(2, seed=seed)
    ma = even(m.a, 60, 0.5)
    ma = set_mean(tint(ma, 0.55, (0.058, 0.074, 0.024)), (0.05, 0.063, 0.021))
    ma = contrast(ma, 1.15)
    old = smooth(-0.1, 0.5, fbm(N, 5, seed + 3, 5))[..., None]
    ma = ma * (1 - old * 0.6) + ma * np.array([1.6, 1.3, 1.1], np.float32) * old * 0.6
    edge = amount + (norm01(m.h) - 0.5) * 0.3 + fbm(N, 24, seed, 5, 0.6) * ragged
    k = smooth(0.42, 0.56, edge)
    # cushions: thick in their middle, falling to a round rim
    pad = norm01(cells(N, max(int(metres * 26), 8), seed + 5, dx=fbm(N, 20, seed + 6, 3) * 9, dy=fbm(N, 20, seed + 7, 3) * 9)[3], 0, 97) ** 0.5
    swell = blur(k, 4) * smooth(0.35, 1.0, blur(k, 9)) * thick * (0.55 + 0.6 * blur(pad, 1.5)) + m.h * 0.8 * k
    o = relief(s, swell, metres)
    rim = smooth(0.2, 0.42, edge) * (1 - k)                      # a dark film where it creeps on
    a = a * (1 - 0.35 * rim[..., None] * np.array([1.0, 0.8, 1.15], np.float32))
    return o, mix(a, ma * (0.62 + 0.45 * pad)[..., None], k), mix(rough, np.full_like(k, 0.95), k), k


# ---------- ground ----------
def grass_top():
    """A meadow seen from above: every blade a bent strip of its own. Tufts of coarse and of fine grass stand beside each other, longer and
    shorter, some of last year's straw between them, clover here and there, over earth and litter."""
    m = 2.0
    r = np.random.default_rng(21)
    hp = Heap(m, m, True)
    s = Scan("leafy_grass", m)
    a = set_mean(tint(even(s.a, 60, 0.8), 0.6, (0.1, 0.075, 0.042)), (0.1, 0.076, 0.042))
    soil_net(hp, s, a, 200, 0.6, 0.004)
    fresh = [(0.026, 0.06, 0.014), (0.05, 0.1, 0.022), (0.086, 0.146, 0.033), (0.135, 0.195, 0.05)]
    blue = [(0.034, 0.066, 0.03), (0.062, 0.105, 0.05), (0.1, 0.15, 0.075)]
    straw = [(0.22, 0.17, 0.085), (0.33, 0.255, 0.13), (0.42, 0.34, 0.19)]
    tufts(hp, r, 625, 40, (0.05, 0.14), (0.0034, 0.0078), fresh, 0.07, 0.035, vary=0.45)            # coarse tufts of a hand's breadth
    tufts(hp, r, 2025, 32, (0.03, 0.085), (0.0018, 0.0034), blue, 0.1, 0.024, vary=0.35)            # fine grass between them
    tufts(hp, r, 340, 16, (0.05, 0.13), (0.0022, 0.0044), straw, 0.4, 0.05, (-0.5, 0.1), 5, (0.0, 0.55), vary=0.4)
    for _ in range(40):
        cx, cy, wide = r.uniform(0, m), r.uniform(0, m), r.uniform(0.04, 0.12)
        for _ in range(int(r.integers(5, 26))):
            v, f, c = clover(r, r.uniform(0.009, 0.0155))
            t = r.uniform(0.8, 1.25)
            hp.add(Shape(v, f, None, c * np.array([0.045, 0.1, 0.025]) * t, 0.6).moved(rot(r.uniform(0, 6.3), r.normal(0, 0.35), r.normal(0, 0.35)), (cx + r.normal(0, wide), cy + r.normal(0, wide), r.uniform(0.02, 0.06))))
    g = hp.draw(N, samples=24, reach=0.04, back=(1.1, 1.05, 1.15))
    h = np.clip(g["height"], -0.01, 0.085)
    n = g["normal"] * np.array([0.8, 0.8, 1], np.float32)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # between the tufts little light comes down: the wide form of the grass is seen by it from far away
    wide = blur(h, 14)
    lie = np.clip((wide - blur(wide, 70)) / 0.012, -1, 1)
    a = even(g["albedo"], 120, 0.3)
    a = a / np.maximum(luma(a), 1e-4)[..., None] * np.minimum(luma(a), 0.36)[..., None] * (1 + 0.24 * lie)[..., None]
    ao = np.clip(g["ao"] * 1.15, 0, 1) ** 0.75 * (0.92 + 0.08 * lie)
    save("grass_top", m, set_mean(contrast(a, 1.15), (0.083, 0.099, 0.037)), h * 0.32, 0.84 - 0.12 * g["thin"], normal=n, ao=ao, note="own blades and clover, earth and litter from leafy_grass")


def marks(*spots):
    """A mask over places named by eye: x, y and the two half widths, in pixels of the finished tile."""
    k = np.zeros((N, N), np.float32)
    for x, y, w, h in spots:
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                cv2.ellipse(k, (x + ox, y + oy), (w, h), 0, 0, 360, 1.0, -1, cv2.LINE_AA)
    return k


def dirt():
    """Garden earth as it was photographed: crumbs, clods up to a walnut, small stones, a bit of straw. Only what would be found again is covered."""
    s = Scan("brown_mud_dry", 1.3)
    s = level(calm(s, 2.7, 11, (6, 18)), 9, 0.85)
    s = relief(s, fbm(N, 5, 119, 4, 0.5) * 0.011)
    a = unshade(s.a, s.ao, 0.3)
    # white bloom of salt goes, broad light and shade too; damp and dry places of a hand's breadth stay
    l, w = luma(a), blur(luma(a), 14)
    salt = smooth(1.05, 1.4, w / np.median(w)) * smooth(0.55, 0.35, (a.max(-1) - a.min(-1)) / np.maximum(a.max(-1), 1e-4))
    a = a * (1 - 0.4 * salt)[..., None]
    a = tint(a, 0.55, (0.118, 0.084, 0.056))                                     # its grey patches repeat, so all of it gets the brown of the rest
    a = even(a, 36, 0.85) * (1 + 0.16 * fbm(N, 4, 120, 6, 0.55))[..., None]
    l = luma(a)
    a = a * (np.minimum(1, np.percentile(l, 97) / l) ** 0.6)[..., None]
    a = set_mean(saturate(contrast(a, 1.06), 0.86), (0.118, 0.084, 0.056))
    put_down("dirt", s.deeper(1.15, 1.0), a, "brown_mud_dry", np.clip(s.rough * 0.15 + 0.82, 0.84, 1))


def coarse_dirt():
    """Stony path: broken stones of 1 to 7 cm, half sunk in fine brown rubble."""
    s = Scan("forest_ground_04", 3.15, 2048).cut_out(180, 620, 1300, 260, 3)
    s = s.copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA))
    s = calm(s, 3.1, 12, (9, 24), extra=marks((905, 830, 75, 215), (840, 700, 60, 60)))
    a = even(unshade(s.a, s.ao, 0.35), 60, 0.85)
    l = luma(a)
    a = a * (np.minimum(1, np.percentile(l, 95) / l) ** 0.5)[..., None]
    # the photo is a grey morning: the fine earth between the stones gets its brown back, the stones stay grey
    stone = smooth(-0.2, 0.9, norm01(blur(s.h - blur(s.h, 30), 1.5)) * 1.6 - (a[..., 0] - a[..., 2]) / np.maximum(l, 1e-3) * 1.1)
    a = mix(a * np.array([1.22, 1.0, 0.74], np.float32), a * np.array([1.12, 1.0, 0.86], np.float32), stone)
    a = set_mean(contrast(a, 1.12), (0.152, 0.116, 0.082))
    put_down("coarse_dirt", s, a, "forest_ground_04", np.clip(s.rough * 0.15 + 0.8, 0.8, 1))


def pebbles(seed, count, size, metres):
    """Single small stones and bits of shell that lie on sand, `size` in millimetres: height in metres, what is covered, and a number for each."""
    r = np.random.default_rng(seed)
    px = N / metres / 1000
    h, k, who = (np.zeros((N, N), np.float32) for _ in range(3))
    for _ in range(count):
        q = float(np.clip(r.lognormal(np.log(size[0]), 0.5), size[0] * 0.5, size[1])) * px / 2
        x, y, t, flat, tone = r.uniform(0, N), r.uniform(0, N), r.uniform(0, np.pi), r.uniform(0.55, 0.95), r.random()
        w = int(q * 1.6) + 3
        iy, ix = np.arange(int(y) - w, int(y) + w + 1), np.arange(int(x) - w, int(x) + w + 1)
        dx, dy = np.meshgrid(ix - x, iy - y)
        u, v = dx * np.cos(t) + dy * np.sin(t), (dy * np.cos(t) - dx * np.sin(t)) / flat
        a = np.arctan2(v, u)
        d = np.hypot(u, v) / (q * (1 + 0.12 * np.sin(a * 3 + tone * 40) + 0.07 * np.sin(a * 5 + tone * 90)))
        up = np.sqrt(np.clip(1 - d * d, 0, 1)) * q / px / 1000 * 0.8
        g = np.ix_(iy % N, ix % N)
        c = np.clip((1 - d) * q + 0.5, 0, 1)
        who[g] = np.where(c > 0.3, tone, who[g]); h[g] = np.maximum(h[g], up); k[g] = np.maximum(k[g], c)
    return h, k, who


def sand():
    """Dry beach sand: soft hollows where somebody walked days ago, low ripples that run on from side to side, grit and bits of shell."""
    m = 1.8
    s = calm(Scan("red_sand", m, 2048).cut_out(900, 200, N, 160, 5), 2.6, 3)
    s.metres = m
    rip, crest = wind(m, 0.085, 0.0034, 31, 0.3, 0.16, 0.1)
    fine, _ = wind(m, 0.032, 0.0006, 37, 0.45, 0.3, 0.2)
    soft = fbm(N, 6, 33, 3, 0.45)
    worn = 0.45 + 0.55 * smooth(-0.35, 0.3, fbm(N, 3, 36, 3))
    ph, pk, pw = pebbles(38, 520, (3.0, 11), m)
    s = relief(s.deeper(0.4), rip * worn + fine + soft * 0.013 + white(N, 7, 0.7) * 0.0001, m)
    s = relief(s, ph, m)
    l = grains(s, 5, 2.4, 0.03, 0.014)
    tone = np.array([0.4, 0.325, 0.222], np.float32)
    # dark heavy grains stay in the hollows of the ripples, coarse pale ones lie on the crests
    a = tone * (l * (1 + 0.2 * (crest - 0.5) * worn) * (1 + 0.1 * soft) * (1 + 0.1 * fbm(N, 4, 34, 6, 0.6)))[..., None]
    a = a * (1 + fbm(N, 6, 35, 5)[..., None] * np.array([0.02, 0.0, -0.03], np.float32))
    shell = np.where((pw > 0.7)[..., None], np.array([0.62, 0.57, 0.49], np.float32), np.where((pw > 0.4)[..., None], np.array([0.27, 0.235, 0.19], np.float32), np.array([0.16, 0.14, 0.12], np.float32)))
    a = mix(a, shell * (0.8 + 0.4 * ((pw * 17) % 1))[..., None], pk * 0.85)
    put_down("sand", s, set_mean(a, (0.39, 0.318, 0.218)), "the grain of red_sand in the colour of quartz sand, ripples and grit of our own", np.clip(0.92 - 0.06 * (l - 1) - 0.25 * pk, 0.55, 1), ao=np.clip(occlusion(s.h, m, 0.08), 0, 1))


def red_sand():
    """Desert sand: long high ripples, iron red, coarse pale grains on the crests, dark red dust behind them."""
    m = 2.2
    s = calm(Scan("red_sand", m, 2048).cut_out(300, 500, N, 160, 5), 2.6, 6)
    s.metres = m
    rip, crest = wind(m, 0.11, 0.0085, 41, -0.35, 0.15, 0.085)
    fine, c2 = wind(m, 0.045, 0.0009, 43, 0.5, 0.25, 0.17)
    wide = fbm(N, 4, 44, 3, 0.45)
    s = relief(s.deeper(0.45), rip + fine + wide * 0.018 + white(N, 8, 0.7) * 0.00014, m)
    l = grains(s, 6, 2.6, 0.03, 0.012)
    t = crest - 0.5
    a = np.array([0.3, 0.135, 0.068], np.float32) * (l * (1 + 0.34 * t) * (1 + 0.12 * fbm(N, 4, 45, 6, 0.6)))[..., None]
    a = a * (1 + (t + 0.4 * wide)[..., None] * np.array([0.0, 0.16, 0.26], np.float32))                      # paler and yellower on top
    g = np.random.default_rng(9).random((N, N)) > 0.9985
    a = np.where(g[..., None], a * np.array([1.3, 1.9, 2.6], np.float32), a)
    put_down("red_sand", s, set_mean(a, (0.3, 0.138, 0.072)), "red_sand, ripples of our own", np.where(g, 0.3, 0.92), ao=occlusion(s.h, m, 0.1))


def clay():
    """Grey river clay, damp: dense and smooth, crumbled where it was trodden, dark where the water stands in it."""
    m = 1.6
    s = Scan("sand_01", 2.0, 2048).cut_out(300, 1000, 1638, 240, 7)
    s = calm(s.copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA)), 2.6, 9, (8, 20))
    s.metres = m
    low = blur(s.h - blur(s.h, 60), 3)
    a = even(unshade(s.a, s.ao, 0.4), 40, 0.9)
    ochre = smooth(0.0, 0.55, fbm(N, 5, 51, 6, 0.55))[..., None]
    a = tint(a, 0.25, (0.2, 0.2, 0.19)) * (1 + ochre * np.array([0.08, 0.01, -0.11], np.float32))
    wet = smooth(0.25, -0.35, low / low.std() * 0.5 + fbm(N, 4, 60, 5) * 1.1)
    a = contrast(a, 1.25) * (1 - 0.27 * wet)[..., None]
    s = s.deeper(1.1)
    s.gx, s.gy = (mix(v, blur(v, 2.0) * 0.8, wet * 0.8) for v in (s.gx, s.gy))
    put_down("clay", s, set_mean(a, (0.168, 0.166, 0.157)), "sand_01, coloured as river clay", np.clip(0.86 - 0.4 * wet, 0.4, 0.92))


def mud():
    """Trodden wet earth: soft lumps pressed up between hollows, and in the hollows brown water that mirrors the sky."""
    m = 1.8
    s = Scan("brown_mud_dry", 1.3, 1024).turned(1, True)
    s = calm(s, 2.4, 13, (8, 20))
    soft = blur(s.h - blur(s.h, 70), 3.2)
    form = fbm(N, 6, 61, 4, 0.5)
    pressed = 1 - np.abs(fbm(N, 7, 62, 3, 0.45)) * 2.2                          # ridges squeezed up between two steps
    h = soft / soft.std() * 0.0035 + form * 0.02 + blur(np.clip(pressed, 0, 1), 4) * 0.011 + (s.h - blur(s.h, 3)) * 0.12
    level = float(np.percentile(h, 38))
    deep = np.clip((level - h) / 0.01, 0, 1)
    wet = smooth(level + 0.0007, level - 0.0007, h)
    film = np.exp(-np.clip(h - level, 0, 1) / 0.006)
    a = even(unshade(s.a, s.ao, 0.5), 60, 0.85)
    l = luma(a)
    a = a * np.minimum(1, np.percentile(l, 90) / l)[..., None]
    a = set_mean(contrast(saturate(a, 0.85), 0.8), (0.062, 0.044, 0.029)) * (1 - 0.38 * film)[..., None]
    a = mix(a, np.array([0.034, 0.026, 0.018], np.float32) * (1.25 - 0.5 * deep)[..., None], wet)
    h2 = blur(np.where(h < level, level, h), 0.8)
    n = normal_of(h2, m, 1.2)
    ripple = normal_of(fbm(N, 26, 64, 3) * 0.0004, m)
    n = mix(n, ripple, wet)
    save("mud", m, a, h2, np.clip(mix(0.66 - 0.36 * film, 0.045, wet), 0.045, 0.8), normal=n, note="brown_mud_dry, soaked and trodden")


def snow():
    """Settled snow after a windy night: soft drifts from a hand to a step wide, a grainy crust, single crystals that flash."""
    m = 2.0
    s = Scan("snow_02", m, 2048)
    # the photo is a thin cover with grass in its holes; only its cleanest square is used, for the grain
    l = luma(s.a)
    bad = cv2.integral(np.tile((np.abs(np.log(blur(l, 6) / blur(l, 80))) > 0.035).astype(np.float32), (2, 2)))
    q = 620 + 110
    spots = [(float(bad[y + q, x + q] - bad[y, x + q] - bad[y + q, x] + bad[y, x]), x, y) for y in range(0, 2048, 32) for x in range(0, 2048, 32)]
    _, x, y = min(spots)
    s = s.cut_out(x, y, 620, 110, 5)
    s = calm(s.copy(lambda v: np.tile(cv2.resize(v, (N // 2, N // 2), interpolation=cv2.INTER_AREA), (2, 2) + (1,) * (v.ndim - 2))), 2.3, 4, (5, 12))
    s.metres = m
    s.h = s.h - blur(s.h, 16)
    s.gx, s.gy = s.gx - blur(s.gx, 16), s.gy - blur(s.gy, 16)
    big, crest = wind(m, 0.5, 0.042, 73, 0.5, 0.6, 0.35)
    fine, c2 = wind(m, 0.085, 0.0048, 74, 0.55, 0.3, 0.16)
    drift = fbm(N, 3, 71, 4, 0.42) * 0.05
    lee = smooth(-0.15, 0.35, fbm(N, 3, 77, 3))
    lumps = np.clip(fbm(N, 34, 79, 4, 0.55) - 0.22, 0, 1) * 0.02 * smooth(0.1, 0.5, fbm(N, 5, 80, 3))         # blown together in crumbs here and there
    s = relief(s, blur(big, 6) + fine * lee + drift + lumps + white(N, 72, 0.8) * 0.00018 + fbm(N, 80, 78, 3, 0.7) * 0.0009, m)
    a = contrast(tint(even(s.a, 30, 0.9), 0.15, (0.8, 0.82, 0.86)), 1.1)
    low = norm01(-blur(s.h - blur(s.h, 50), 3))
    a = a * (1 - 0.1 * low[..., None] * np.array([1.2, 1.0, 0.7], np.float32)) * (1 + 0.035 * white(N, 75, 0.6))[..., None]
    glint = np.random.default_rng(76).random((N, N)) > 0.998
    put_down("snow", s, set_mean(a, (0.6, 0.626, 0.672)), "grain of snow_02, drifts of our own", np.where(glint, 0.16, np.clip(0.7 + 0.2 * s.rough, 0.55, 1)))


def ice():
    """Lake ice: black and clear, one looks into it. Cracks cross it in long arcs and stand in it like panes; bubbles froze in clouds; wind has
    left dry snow on it in thin patches with feathered rims."""
    m = 2.4
    r = np.random.default_rng(84)
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    wx, wy = fbm(N, 3, 85, 5, 0.5) * 60, fbm(N, 3, 86, 5, 0.5) * 60
    line, pane = np.zeros((N, N), np.float32), np.zeros((N, N), np.float32)
    # plates of all sizes: the borders of two nets of cells, each line of its own strength, some missing
    for f, seed, w in ((3, 87, 1.0), (7, 88, 0.55)):
        f1, f2, idd, b, _ = cells(N, f, seed, dx=wx + fbm(N, 14, seed + 40, 5, 0.6) * 7, dy=wy + fbm(N, 14, seed + 41, 5, 0.6) * 7, stretch=(1.0, 1.7))
        d = b * N / f
        much = smooth(-0.05, 0.35, fbm(N, 4, seed + 42, 4)) * w
        line = np.maximum(line, np.exp(-(d / 0.9) ** 2) * much)
        side = np.where(((idd * 31) % 1) > 0.5, 1.0, 0.25)                      # the pane leans under one of the two plates
        pane = np.maximum(pane, np.exp(-d / (9 + 26 * ((idd * 57) % 1))) * much * side * (0.35 + 0.65 * norm01(fbm(N, 26, seed + 43, 6, 0.7))))
        # bubbles, one over the other, in clouds
    air = np.zeros((N, N), np.float32)
    cloud = fbm(N, 4, 95, 5)
    for _ in range(9000):
        bx, by = r.integers(N), r.integers(N)
        if cloud[by, bx] < r.uniform(0.05, 0.4):
            continue
        q, k = float(np.clip(r.lognormal(-0.1, 0.6), 0.5, 5)), float(r.uniform(0.15, 0.75))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                if -12 < bx + ox < N + 12 and -12 < by + oy < N + 12:
                    c = (int((bx + ox) * 16), int((by + oy) * 16))
                    cv2.circle(air, c, int(q * 16), k * 0.7, -1, cv2.LINE_AA, 4)
    air = blur(air, 0.6)
    form = fbm(N, 4, 96, 7, 0.6) + 0.25 * fbm(N, 3, 99, 6, 0.6, freqy=12)
    grain = norm01(fbm(N, 90, 100, 4, 0.75))
    snow = smooth(0.34, 0.56, form + (grain - 0.5) * 0.34) * 0.8
    haze = smooth(-0.25, 0.3, form) * 0.35
    deep = np.array([0.034, 0.048, 0.057], np.float32) * (0.6 + 0.9 * norm01(fbm(N, 3, 89, 6, 0.55)))[..., None]
    a = mix(deep, np.array([0.17, 0.225, 0.25], np.float32), np.clip(pane * 0.7 + haze * 0.5, 0, 1))
    a = mix(a, np.array([0.42, 0.47, 0.5], np.float32), np.clip(air * 0.6 + line * 0.75, 0, 1))
    a = mix(a, np.array([0.62, 0.65, 0.69], np.float32) * (0.86 + 0.24 * grain)[..., None], snow * 0.92)
    scratch = lines(60, 97, (20, 160), (0.8, 1.3), 0.4)
    h = fbm(N, 3, 90, 4) * 0.004 - line * 0.0005 - scratch * 0.00015 + snow * (0.0016 + 0.0022 * grain)
    save("ice", m, a, h, np.clip(mix(0.05 + 0.25 * haze + 0.15 * line + scratch * 0.08, 0.85, snow), 0.05, 0.9), ao=np.ones((N, N), np.float32), note="own")


def gravel():
    s = Scan("ganges_river_pebbles", 2.16)
    a = even(unshade(s.a, s.ao, 0.35), 90, 0.5)
    l = luma(a)[..., None]
    warm = smooth(1.12, 1.45, a[..., 0] / np.maximum(a[..., 2], 1e-3) / 1.15)[..., None]     # a red brown stone is found again in every repeat
    a = mix(a, mix(l, a, 0.35), warm)
    a = set_mean(saturate(a, 0.75), (0.212, 0.2, 0.182))
    put_down("gravel", s, a, "ganges_river_pebbles", np.clip(0.5 + s.rough * 0.45, 0.45, 0.95))


# ---------- rock ----------
def stone():
    s = Scan("rock_face_03", 2.7)
    # the one long crack of the photo would draw a line through every wall, and the raised scab beside it stands out of every other place
    crack = np.zeros((N, N), np.float32)
    cv2.polylines(crack, [np.array([[968, 175], [940, 310], [912, 460], [892, 600], [868, 705], [812, 770]], np.int32) * N // 1024], False, 1.0, 34 * N // 1024)
    cv2.fillPoly(crack, [np.array([[330, 190], [500, 200], [500, 330], [505, 400], [480, 560], [300, 590], [260, 420], [330, 330]], np.int32) * N // 1024], 1.0)
    s = calm(s, 2.4, 5, (8, 18), extra=crack)
    s = relief(s, -(blur(s.h, 70) - s.h.mean()) * 0.7)
    a = even(unshade(s.a, s.ao, 0.4), 60, 0.85)
    a = set_mean(contrast(tint(a, 0.22, (0.21, 0.205, 0.195)), 1.12), (0.208, 0.2, 0.188))
    put_down("stone", s, a, "rock_face_03, the iron brown taken out", np.clip(s.rough * 0.35 + 0.58, 0.6, 0.97), upright=True)


def cobbles():
    s = Scan("cobblestone_floor_04", 1.5)
    green = smooth(0.004, 0.03, blur(s.a[..., 1] - np.maximum(s.a[..., 0], s.a[..., 2] * 1.1), 1.0))
    s = s.deeper(1.35, 1.25)
    a = even(unshade(s.a, s.ao, 0.3), 45, 0.95)
    l = luma(a)
    a = a * np.minimum(1, np.percentile(l, 96) / l)[..., None] ** 0.7
    dry = tint(a, 0.55, (0.205, 0.195, 0.178))
    joint = tint(a, 0.25, (0.1, 0.085, 0.062)) * 0.9
    a = mix(dry, joint, green * 0.85)
    # the photo is a little soft: grain of the rock photo in its light and in its relief
    g = Scan("rock_boulder_dry", 1.2)
    k = luma(g.a)
    k = k / blur(k, 7)
    top = norm01(blur(s.h, 3))
    a = a * (k ** (0.75 * top))[..., None]
    fine = height_from_slopes(g.gx, g.gy, 1.5)
    s = relief(s, (fine - blur(fine, 5)) * 0.55 * top)
    return s, set_mean(contrast(a, 1.08), (0.178, 0.168, 0.15)), np.clip(s.rough * 0.4 + 0.52, 0.5, 0.97)


def cobblestone():
    s, a, r = cobbles()
    put_down("cobblestone", s, a, "cobblestone_floor_04, the weeds in the joints dried", r)


def mossy_cobblestone():
    s, a, r = cobbles()
    joint = norm01(-blur(s.h - blur(s.h, 40), 4))
    where = fbm(N, 9, 101, 5)                                    # cushions the size of a hand or two, as many in every corner
    much = 0.75 * joint ** 1.1 + where / where.std() * 0.13
    s, a, r, k = moss_on(s, a * 0.92, r, 0.4 + (much - blur(much, 60)) * 1.35, 1.5, 102, 0.013, 0.5)
    put_down("mossy_cobblestone", s, a, "cobblestone_floor_04 under the owner's scan of moss", r)
    print(f"   moss on {k.mean():.2f}")


def crystals(freq, seed, parts, wob=0.5, stretch=(1.0, 1.0)):
    """Rock grown from a melt: every grain fills what its neighbours left. `parts`: (share, colour, spread of its brightness, roughness)."""
    k = N / freq
    dx, dy = fbm(N, freq // 2, seed + 1, 3) * k * wob, fbm(N, freq // 2, seed + 2, 3) * k * wob
    _, _, idd, border, v = cells(N, freq, seed, dx=dx, dy=dy, stretch=stretch)
    # neighbours of one kind grow together: the choice leans on a slow noise too
    pick = np.clip(idd, 0, 0.9999)
    tone = (idd * 7919.0) % 1.0
    col = np.zeros((N, N, 3), np.float32)
    rough = np.zeros((N, N), np.float32)
    kind = np.zeros((N, N), np.int32)
    at = 0.0
    for i, (share, c, spread, ro) in enumerate(parts):
        m = (pick >= at) & (pick < at + share)
        col[m] = np.asarray(c, np.float32) * (1 + (tone[m] - 0.5) * 2 * spread)[:, None]
        rough[m] = ro
        kind[m] = i
        at += share
    # cleavage: light differs a little across one grain
    col *= (1 + 0.12 * np.sin(v[..., 0] * 9 + tone * 40))[..., None]
    return col, rough, kind, border


def granite():
    """Pink feldspar, pale feldspar, grey quartz, black mica, grains of 4 to 12 mm; the pink ones are the largest."""
    s, l = rock_under(1, False, 3, laid=True)
    parts = [(0.16, (0.4, 0.26, 0.2), 0.2, 0.72), (0.34, (0.44, 0.4, 0.35), 0.18, 0.75), (0.34, (0.21, 0.2, 0.19), 0.25, 0.38), (0.16, (0.035, 0.032, 0.03), 0.5, 0.5)]
    grown_rock("granite", s, l, parts, 4.8, 111, (0.285, 0.222, 0.182), 0.6, "own crystals over rock_face_03", big=(0.42, (0.42, 0.262, 0.2), 15.0))


def diorite():
    """White and grey feldspar in blocky crystals of 6 to 15 mm, black hornblende between them, grains like coarse salt and pepper."""
    s, l = rock_under(3, True, 5)
    parts = [(0.3, (0.42, 0.41, 0.385), 0.16, 0.7), (0.24, (0.3, 0.295, 0.28), 0.18, 0.7), (0.17, (0.2, 0.2, 0.192), 0.2, 0.42), (0.23, (0.032, 0.034, 0.033), 0.5, 0.4), (0.06, (0.11, 0.1, 0.075), 0.3, 0.45)]
    grown_rock("diorite", s, l, parts, 9.0, 121, (0.235, 0.23, 0.22), 0.6, "own crystals over rock_face_03", (1.0, 1.35), big=(0.3, (0.4, 0.39, 0.365), 19.0))


def andesite():
    """Lava that cooled fast: a dense dark ground with blocky pale feldspars of two sizes and black needles."""
    s, l = rock_under(2, False, 7)
    pale = laths(131, 7000, (4, 10), (1.8, 4.0), s.metres)
    dark = laths(132, 4600, (3, 9), (1.2, 2.6), s.metres)
    # the large ones grew first: blocky, with corners, here and there
    f = int(round(s.metres * 1000 / 17))
    _, _, idd, border, v = cells(N, f, 135, dx=fbm(N, 60, 136, 3) * 5, dy=fbm(N, 60, 137, 3) * 5, stretch=(1.0, 1.6))
    large = smooth(0.1, 0.17, border) * (idd < 0.11)
    ground = np.array([0.098, 0.101, 0.103], np.float32) * (1 + 0.14 * white(N, 133, 0.7) + 0.1 * fbm(N, 60, 134, 3) + 0.16 * fbm(N, 5, 138, 5))[..., None]
    a = mix(ground, np.array([0.25, 0.246, 0.235], np.float32), pale * 0.75)
    a = mix(a, np.array([0.022, 0.023, 0.023], np.float32), dark * 0.85)
    a = mix(a, np.array([0.3, 0.292, 0.272], np.float32) * (0.75 + 0.5 * ((idd * 97) % 1))[..., None], large * 0.85)
    a = a * (l ** 0.7)[..., None]
    put_down("andesite", s, set_mean(a, (0.112, 0.113, 0.112)), "own crystals over rock_face_03", np.clip(0.84 - 0.2 * pale - 0.35 * dark - 0.25 * large + 0.1 * (s.rough - s.rough.mean()), 0.38, 0.97))


def limestone():
    s = calm(Scan("rock_boulder_dry", 1.8).turned(2), 2.4, 14, (9, 24), extra=marks((716, 640, 120, 110), (735, 520, 60, 60)))
    s = relief(s, -(blur(s.h, 70) - s.h.mean()) * 0.6)
    who, out, joint, lam = beds(141, 4, 0.1)
    a = even(unshade(s.a, s.ao, 0.45), 40, 0.8)
    a = tint(a, 0.5, (0.41, 0.375, 0.31)) * (1 + (who - 0.5) * 0.12)[..., None]
    groove = np.exp(-joint / (1.4 + 2.4 * norm01(fbm(N, 9, 147, 4)))) * smooth(-0.1, 0.35, fbm(N, 7, 146, 5))
    a = a * (1 - 0.3 * groove)[..., None]
    s = relief(s.deeper(1.35), blur(out, 5) * 0.003 - blur(groove, 0.9) * 0.006)
    put_down("limestone", s, set_mean(contrast(a, 0.95), (0.36, 0.33, 0.277)), "rock_boulder_dry, beds of our own", np.clip(s.rough * 0.3 + 0.64, 0.62, 0.97), upright=True)


def dark_stone():
    """Slate of the deep: rock pressed to sheets. The photo is squeezed across the sheets to a third."""
    f = calm(Scan("rock_face_03", 2.7, 2048).cut_out(200, 900, 1366, 220, 21).copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA)), 1.8, 22, (8, 18))
    flat = f.copy(lambda v: np.tile(cv2.resize(v, (N, N // 2), interpolation=cv2.INTER_AREA), (2, 1) + (1,) * (v.ndim - 2)))
    flat.gy = flat.gy * 1.7
    # both halves are the same photo: the lower one is moved sideways and mirrored
    half = N // 2
    for k in flat.FIELDS:
        v = getattr(flat, k)
        low = v[half:][:, ::-1]
        if k == "gx":
            low = -low
        v = np.concatenate([v[:half], np.roll(low, 330, 1)], 0)
        setattr(flat, k, v)
    seam = np.minimum(np.abs(np.arange(N) - half), np.minimum(np.arange(N), N - np.arange(N))).astype(np.float32)[:, None]
    other = flat.moved(170, half // 2)
    t = smooth(34, 4, seam + fbm(N, 9, 151, 4) * 34)
    s = blend(flat, other, np.broadcast_to(t, (N, N)).astype(np.float32))
    s.metres = 2.4
    s.h = blur(height_from_slopes(s.gx, s.gy, 2.4), 0.5)
    s = calm(s, 1.9, 23, (7, 16))
    s = relief(s, -(blur(s.h, 60) - s.h.mean()) * 0.6)
    lam = fbm(N, 2, 152, 6, 0.72, freqy=22)
    s = relief(s, lam * 0.007, 2.4)
    a = even(unshade(s.a, s.ao, 0.4), 50, 0.85)
    a = contrast(tint(a, 0.12, (0.068, 0.067, 0.067)), 1.25) * (1 + lam * 0.5)[..., None]
    # a warm film in some of the joints
    a = a * (1 + smooth(0.1, 0.6, fbm(N, 4, 154, 6, freqy=9))[..., None] * np.array([0.1, 0.02, -0.08], np.float32))
    put_down("dark_stone", s, set_mean(a, (0.066, 0.0655, 0.066)), "rock_face_03, squeezed to slate", np.clip(s.rough * 0.3 + 0.46, 0.42, 0.9), upright=True)


def beds(seed, count, wave=0.02, thin=0.35):
    """Layers of settled rock: a number for each, how far it stands out, the distance to its joint, and the slanting laminae the wind or
    the water left inside. Joints run level, but not straight, and thin out here and there."""
    r = np.random.default_rng(seed)
    t = np.cumsum(r.uniform(thin, 1.0, count) ** 1.6)
    t = np.concatenate([[0], t / t[-1]])
    y = np.arange(N, dtype=np.float32)[:, None] / N
    x = np.arange(N, dtype=np.float32)[None] / N
    y = np.mod(y + fbm(N, 2, seed + 1, 7, 0.55) * wave * 2.1 + fbm(N, 14, seed + 2, 5, 0.6) * wave * 0.15, 1)
    i = np.clip(np.searchsorted(t, y.ravel(), side="right").reshape(y.shape) - 1, 0, count - 1)
    a, b = t[i], t[i + 1]
    f = (y - a) / (b - a)
    joint = np.minimum(f, 1 - f) * (b - a) * N
    slant = (r.integers(1, 5, count) * r.choice((-1, 1), count))[i]
    bow = fbm(N, 3, seed + 3, 4)
    lam = np.sin(2 * np.pi * (y * 48 + x * slant * 7 + f * f * slant * 1.2 + bow * 1.6)) * 0.5 + np.sin(2 * np.pi * (y * 112 + x * slant * 16 + f * f * slant * 2.8 + bow * 3.6 + fbm(N, 9, seed + 4, 4) * 0.9)) * 0.35
    return r.random(count).astype(np.float32)[i], r.normal(0, 1, count).astype(np.float32)[i], joint.astype(np.float32), lam.astype(np.float32)


def sandstone_of(name, turned, mean, keep, tone, dull, note):
    """Beds of settled sand, worn back unevenly: hard ones stand out in ledges, soft ones lie back in their shade."""
    m = 2.0
    s = Own("gen_redrock", m)
    s = s.turned(*turned) if turned else s
    l = luma(s.a)
    soft = np.log(np.maximum(l, 1e-3)) - blur(np.log(np.maximum(l, 1e-3)), 26)
    # the dark strips under the ledges are deep, the lit rims above them stand out
    deep = blur(np.clip(-soft - 0.35, 0, 1.4), 1.2)
    rim = blur(np.clip(soft - 0.15, 0, 1), 1.6)
    wide = fbm(N, 3, 163, 4, 0.5, freqy=9) * 0.014
    h = s.h * 0.55 - deep * 0.02 + rim * 0.006 + wide
    s = s.copy(lambda v: v)
    s.h = h.astype(np.float32)
    s.gx, s.gy = slope(blur(s.h, 0.5), m)
    s = calm(s, 2.5, 8, (9, 22), high=False)
    grain = calm(Scan("sandstone_cracks", 2.0), 2.1, 9)
    a = even(s.a, 70, dull)
    a = tint(a, keep, tone)
    a = a * np.exp(0.3 * np.clip(deep, 0, 0.8))[..., None]                    # the light does the shade itself, half of the photo's goes
    g = luma(even(grain.a, 30, 0.9))
    a = a * ((g / g.mean()) ** 0.5 * (1 + 0.07 * white(N, 165, 0.6)))[..., None]
    s.gx, s.gy = s.gx + grain.gx * 0.55, s.gy + grain.gy * 0.55
    put_down(name, s, set_mean(a, mean), note, np.clip(0.86 + 0.08 * white(N, 166, 1.0), 0.75, 1), ao=occlusion(s.h, m, 0.08), upright=True)


def sandstone():
    sandstone_of("sandstone", (2, True), (0.4, 0.3, 0.188), 0.3, (0.41, 0.31, 0.195), 0.75, "beds from the owner's picture of red rock, bleached; grain of sandstone_cracks")


def red_sandstone():
    sandstone_of("red_sandstone", None, (0.26, 0.128, 0.077), 0.62, (0.265, 0.135, 0.083), 0.6, "beds from the owner's picture of red rock, less red; grain of sandstone_cracks")


def obsidian():
    """Volcanic glass: every blow has split a shell off it. The faces are nearly flat, lie aslant, meet in sharp ridges, and carry fine waves
    that run out from the point of the blow."""
    m = 1.6
    r = np.random.default_rng(181)
    px = m / N
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    x, y = x + fbm(N, 5, 185, 4, 0.5) * 22, y + fbm(N, 5, 186, 4, 0.5) * 22
    h = np.full((N, N), 0.05, np.float32)
    wave = np.zeros((N, N), np.float32)
    for i in range(150):
        q = 250 * (1 - i / 150) ** 2.2 * r.uniform(0.7, 1.1) + r.uniform(16, 40)
        if i < 36:
            cx, cy = r.uniform(0, N, 2)
        else:                                                               # later blows hit the ridges
            c = r.integers(0, N, (60, 2))
            top = h - blur(h, 9) if i % 12 == 0 else top
            cx, cy = c[np.argmax(top[c[:, 1], c[:, 0]])]
        dx, dy = (x - cx + N / 2) % N - N / 2, (y - cy + N / 2) % N - N / 2
        t = r.uniform(0, 2 * np.pi)
        u, v = dx * np.cos(t) + dy * np.sin(t), -dx * np.sin(t) + dy * np.cos(t)
        v = v * r.uniform(0.55, 1.5) + u * u / q * r.normal(0, 0.18)
        d2 = (u * u + v * v) / (q * q)
        base = float(blur(h, 6)[int(cy) % N, int(cx) % N]) if i >= 36 else r.uniform(0.02, 0.045)
        deep = q * px * r.uniform(0.025, 0.07)
        # a shell is steep where the blow fell and runs out flat
        b = base + (d2 - 0.8) * deep + u * px * r.uniform(0.06, 0.3) * smooth(1.8, 0.9, d2) + np.exp(-((u + q * 0.8) ** 2 + v * v) / (q * 0.3) ** 2) * q * px * 0.03
        hit = np.hypot(u + q * 0.95, v)
        fine = np.sin(hit / r.uniform(2.6, 4.2) + np.sin(hit / 37) * 2) * smooth(0.15, 0.7, hit / q) * smooth(2.2, 1.0, hit / q)
        slow = np.sin(np.sqrt(np.maximum(hit, 0)) * r.uniform(3.5, 5.5)) * smooth(0.0, 0.5, hit / q)
        on = (b < h) & (d2 < 3)
        h = np.where(on, b, h)
        wave = np.where(on, slow * 0.00022 * r.uniform(0.3, 1.0) + fine * 0.00003 * r.uniform(0, 1), wave)
    h = blur(h, 0.45) + wave
    dust = smooth(0.15, 0.75, fbm(N, 5, 183, 7, 0.7)) * smooth(0.0, 0.004, blur(h, 14) - h + 0.002)
    a = np.array([0.0115, 0.0115, 0.0135], np.float32) * (1 + 0.5 * smooth(0.1, 0.6, fbm(N, 3, 188, 6, 0.6, freqy=14)))[..., None] + dust[..., None] * np.array([0.03, 0.029, 0.028], np.float32)
    save("obsidian", m, a, h, np.clip(0.06 + dust * 0.5 + 0.04 * norm01(fbm(N, 40, 184, 4)), 0.05, 0.6), note="own")


def cut_wall(name, faces, metres, courses, wide, joint, seed, mortar, note, mossy=False, mean=(0.19, 0.185, 0.175)):
    """Dressed stones in a bond. Each face is a piece of a photographed rock, worked flat, with chipped edges, a length and a tone of its own."""
    n = N
    r = np.random.default_rng(seed)
    px = n / metres
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    wx, wy = fbm(n, 14, seed + 1, 4, 0.5) * 5, fbm(n, 14, seed + 2, 4, 0.5) * 5
    H = n / courses
    row = np.floor(y / H).astype(int)
    fy = y - row * H
    count = int(round(metres / wide))
    col, fx, W = np.zeros((n, n), int), np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for c in range(courses):
        cut = np.sort([((k + (0.5 if c % 2 else 0) + r.uniform(-0.15, 0.15)) * wide * px) % n for k in range(count)])
        j_ = np.searchsorted(cut, x[0], side="right") - 1
        lo = np.where(j_ < 0, cut[-1] - n, cut[j_])
        hi = np.where(j_ == count - 1, cut[0] + n, cut[(j_ + 1) % count])
        m = row[:, 0] == c
        col[m], fx[m], W[m] = (j_ % count)[None], (x[0] - lo)[None], (hi - lo)[None]
    chip = blur(np.maximum(0, fbm(n, 16, seed + 3, 3, 0.5) - 0.32), 1.5) * 34             # here and there a corner is gone
    d = np.minimum(np.minimum(fx, W - fx) + wx, np.minimum(fy, H - fy) + wy) - chip
    ex, ey = np.minimum(fx, W - fx), np.minimum(fy, H - fy)
    rc = 16.0
    corner = np.where((ex < rc) & (ey < rc), rc - np.hypot(rc - ex, rc - ey) + (wx + wy) * 0.5 - chip, 1e9)
    d = np.minimum(d, corner)
    j = joint * px / 2
    out = None
    ids = row * 64 + col
    for i in np.unique(ids):
        m = ids == i
        f = faces[int(r.integers(len(faces)))]
        f = f.moved(int(r.integers(n)), int(r.integers(n)))
        k = r.uniform(0.8, 1.17)
        warm = r.normal(0.01, 0.05)
        tilt = (r.normal(0, 0.0022), r.normal(0, 0.0022), r.normal(0, 0.0028))
        if out is None:
            out = f.copy(lambda v: np.zeros_like(v))
        for key in f.FIELDS:
            v = getattr(f, key)
            if key == "a":
                v = v * np.array([k * (1 + warm), k, k * (1 - warm)], np.float32)
            if key == "h":
                v = v - blur(v, 90) + tilt[2] + (fx / np.maximum(W, 1) - 0.5) * tilt[0] + (fy / H - 0.5) * tilt[1]
            getattr(out, key)[m] = v[m]
    body = smooth(j, j + 6.0, d)
    soft = smooth(j, j + 26, d)
    seat = -0.013 + mortar.h * 0.5 + white(n, seed + 11, 0.8) * 0.00035
    h = out.h * smooth(j + 1, j + 14, d) + (soft - 1) * 0.003
    h = mix(seat, h, body)
    a = mix(mortar.a * (1 + 0.12 * white(n, seed + 12, 0.6))[..., None], out.a * (0.86 + 0.14 * soft)[..., None], smooth(j - 1, j + 2.5, d))
    s = out.copy(lambda v: v)
    s.metres = metres
    s.h = h.astype(np.float32)
    s.rough = mix(np.full((n, n), 0.95, np.float32), out.rough, body)
    s.gx, s.gy = slope(s.h, metres)
    a = set_mean(a, mean)
    rough = s.rough
    if mossy:
        amount = 0.75 * smooth(30, 0, d) * smooth(-0.35, 0.35, fbm(n, 5, seed + 9, 5)) + 0.75 * fbm(n, 4, seed + 7, 5) + 0.08 + 0.12 * smooth(H * 0.5, H, fy)
        s, a, rough, k = moss_on(s, a * 0.9, rough, amount, metres, seed + 8, 0.011, 0.5)
        print(f"   moss on {k.mean():.2f}")
    put_down(name, s, a, note, np.clip(rough, 0.5, 1), rows=1, bond=1, upright=True)


def dressed():
    p, q = calm(Scan("rock_boulder_dry", 1.8), 1.8, 31, (8, 20)), calm(Scan("rock_face_03", 2.7), 1.8, 32, (8, 20))
    out = []
    for s, k in ((p, 0.6), (p.turned(1), 0.6), (q, 0.34), (q.turned(3, True), 0.34)):
        s = s.deeper(k)
        s.a = set_mean(contrast(tint(even(unshade(s.a, s.ao, 0.4), 50, 0.85), 0.6, (0.2, 0.196, 0.186)), 1.05), (0.2, 0.195, 0.184))
        s.rough = np.clip(s.rough * 0.35 + 0.55, 0.55, 0.95)
        out.append(s)
    m = calm(Scan("red_sand", 1.5), 2.2, 33).deeper(0.6)
    m.a = set_mean(contrast(tint(m.a, 0.15, (0.14, 0.13, 0.112)), 2.0), (0.135, 0.125, 0.107))
    return out, m


def stone_bricks():
    f, m = dressed()
    cut_wall("stone_bricks", f, 2.0, 8, 0.5, 0.012, 191, m, "stones cut from rock_boulder_dry and rock_face_03")


def mossy_stone_bricks():
    f, m = dressed()
    cut_wall("mossy_stone_bricks", f, 2.0, 8, 0.5, 0.012, 191, m, "stones cut from rock_boulder_dry and rock_face_03, the owner's scan of moss", True)


def bricks():
    s = Scan("medieval_red_brick", 2.0)
    a0 = even(unshade(np.clip(s.a, 0.001, 1), np.clip(s.ao, 0.1, 1), 0.3), 60, 0.85)
    l = luma(a0)
    pale = smooth(1.45, 2.0, blur(l, 5) / np.median(l))
    s.a = a0
    joints = rows_of(blur(s.h, 1), 30, 0.4)
    m = np.stack([s.gx, s.gy, s.rough, pale], -1)
    a, m, h = straighten([s.a, m, s.h], joints)
    a = np.clip(a, 0.001, 1)
    # courses darker than the others are brought back, pale patches are covered by whole bricks from two courses on
    v = luma(a).reshape(30, -1, N).mean((1, 2)) if N % 30 == 0 else np.array([q.mean() for q in np.array_split(luma(a), 30)])
    up = np.interp((np.arange(N) + 0.5) / N * 30 - 0.5, np.arange(-1, 31), np.concatenate([v[-1:], v, v[:1]])).astype(np.float32)
    a = a * ((v.mean() / up) ** 0.85)[:, None, None]
    two = int(round(N / 30 * 2))
    k = np.clip(blur(dilate((m[..., 3] > 0.3).astype(np.float32), 6), 3) * 1.3, 0, 1)
    for step in (two * 3, -two * 5):
        q = k * (1 - np.roll(k, step, 0))
        a, m, h = mix(a, np.roll(a, step, 0), q), mix(m, np.roll(m, step, 0), q), mix(h, np.roll(h, step, 0), q)
        k = k * np.roll(k, step, 0)
    low = smooth(0.35, 0.1, norm01(h - blur(h, 40)))
    a = saturate(a, 0.95)
    mortar = tint(a, 0.12, (0.17, 0.158, 0.14))
    a = mix(a, mortar / luma(mortar).mean() * 0.145, low * 0.8)
    a = set_mean(a, (0.232, 0.124, 0.086))
    gx, gy = slope(blur(-low * 0.0025, 0.8), 2.0)
    save("bricks", 2.0, a, h - low * 0.0025, np.clip(mix(m[..., 2] * 0.4 + 0.55, 0.95, low), 0.55, 0.98), normal=normal_from(m[..., 0] + gx, m[..., 1] + gy), note="medieval_red_brick", rows=15, upright=True)


# ---------- wood ----------
def bark(name, scan, metres, mean, keep, tone, across=2, relief=1.0, rough=(0.8, 0.2)):
    s = Scan(scan, metres, relief=relief)
    a = even(unshade(s.a, s.ao, 0.3), 110, 0.6)
    a = set_mean(tint(a, keep, tone), mean)
    save(name, metres, a, s.h, np.clip(rough[0] + rough[1] * s.rough, 0.5, 1), normal=s.normal, note=scan, upright=True)


def oak_bark():
    """The picture is twice as high as wide. Its mirror image stands beside it, half a height lower, and the two meet along a furrow."""
    s = Wide("Bark001", 1.6)
    s.h, s.gx, s.gy = s.h * 3.6, blur(s.gx, 0.7) * 1.45, blur(s.gy, 0.7) * 1.45
    q = s.turned(0, True).moved(70, int(N * 0.47))
    x = np.broadcast_to(np.arange(N, dtype=np.float32)[None], (N, N))
    far = np.abs((x + fbm(N, 4, 191, 5) * 40 + N / 4) % N - N / 2) - N / 4       # -1..1 around the two seams
    low = np.clip((q.h - s.h) / 0.02, -1, 1)
    t = smooth(-5, 5, far + low * 26 * np.exp(-(far / 60) ** 2))
    s = blend(s, q, t.astype(np.float32))
    s.a, s.h = pinned(s.a, s.h)
    s = calm(s, 1.85, 8, (10, 20), high=False)
    s.ao = occlusion(s.h, 1.6, 0.06)
    a = even(unshade(s.a, s.ao, 0.3), 45, 0.9)
    a = set_mean(contrast(tint(a, 0.6, (0.14, 0.118, 0.092)), 1.12), (0.13, 0.11, 0.086))
    save("oak_bark", 1.6, a, s.h, np.clip(0.86 + 0.14 * s.rough, 0.75, 1), normal=s.normal, ao=s.ao, note="Bark001", upright=True)


class Wide(Scan):
    """A scan twice as high as wide, laid side by side with itself. `metres` is the height."""

    def __init__(self, name, metres, n=N):
        self.name, self.metres = name, metres
        half = n // 2

        def two(kind, linear, gray=False):
            m = cv2.imread(part(name, kind), cv2.IMREAD_GRAYSCALE if gray else cv2.IMREAD_COLOR)
            m = (m if gray else cv2.cvtColor(m, cv2.COLOR_BGR2RGB)).astype(np.float32) / 255
            m = cv2.resize(to_linear(m) if linear else m, (half, n), interpolation=cv2.INTER_AREA)
            return np.concatenate([m, m], 1)
        self.a = two("color", True)
        m = two("normal", False) * 2 - 1
        z = np.maximum(m[..., 2], 0.12)
        self.gx, self.gy = -(m[..., 0] - m[..., 0].mean()) / z, -(m[..., 1] - m[..., 1].mean()) / z
        self.rough = two("rough", False, True)
        fine = height_from_slopes(self.gx, self.gy, metres)
        wide = blur(two("height", False, True), 1.5)
        sx, sy = slope(wide, metres)
        bx, by = blur(self.gx, 1.5), blur(self.gy, 1.5)
        k = self.fit = float((sx * bx + sy * by).sum() / (sx * sx + sy * sy).sum())
        self.h = blur(wide, 5) * k + fine - blur(fine, 5) if k > 0 else fine
        self.h -= np.median(self.h)
        self.ao = occlusion(self.h, metres, 0.06)


def planks(name, scan, boards, per_metre, mean, tone, keep, rough=(0.55, 0.35), con=1.0, ev=0.5, seed=1, alike=0.0, per_row=(1, 2), knots=2.3, pores=0.0, warm=(0, 0, 0)):
    """`boards` boards lie across the picture; they are moved to equal heights, so that `per_metre` of them fill a block. Every board is cut
    into pieces, each from another place of the same photographed board, with two nails at both ends. `alike` 0..1 takes back what sets one board
    apart from the next."""
    metres = boards / per_metre
    s = Scan(scan, metres)
    joints = rows_of(blur(s.h, 1), boards)
    m = np.stack([s.gx, s.gy, s.rough, s.ao], -1)
    a, m, h = straighten([s.a, m, s.h], joints)
    a = np.clip(a, 0.001, 1)
    r = np.random.default_rng(seed)
    who, far = ends_of_boards(seed, boards, per_row, metres)
    y = (np.arange(N, dtype=np.float32) + 0.5)[:, None] / N * boards
    inside = np.minimum(y - np.floor(y), np.ceil(y) - y) * N / boards           # pixels to the long joint
    # knots and stains that would be found again
    l = np.log(np.maximum(luma(a), 1e-3))
    d = blur(l, 6) - np.broadcast_to(l.mean(1, keepdims=True), l.shape)
    d = d * np.clip(inside / 6, 0, 1)
    spot = smooth(knots, knots + 0.6, np.abs(d) / d.std())
    share = blur(dilate((spot > 0.3).astype(np.float32), 8), 5)
    move = r.integers(0, N, who.max() + 1)
    X = np.arange(N)
    best = None
    for t in range(14):                                                     # of several shifts of a piece the one with the fewest marks
        off = r.integers(0, N, who.max() + 1)
        c = share[np.arange(N)[:, None], (X[None] + off[who]) % N]
        cost = np.bincount(who.ravel(), c.ravel(), who.max() + 1)
        if best is None:
            best, move = cost, off
        else:
            move, best = np.where(cost < best, off, move), np.minimum(best, cost)
    ix = (X[None] + move[who]) % N
    iy = np.arange(N)[:, None]
    a, m, h, share = a[iy, ix], m[iy, ix], h[iy, ix], share[iy, ix]
    a = even(unshade(a, np.clip(m[..., 3], 0.1, 1), 0.3), 60, ev)
    lw = luma(a)
    row = np.bincount(who.ravel(), lw.ravel(), who.max() + 1) / np.maximum(np.bincount(who.ravel(), minlength=who.max() + 1), 1)
    a = a * ((lw.mean() / row[who]) ** alike)[..., None]
    a = a * (1 - share * (1 - np.clip(lw.mean() / np.maximum(blur(luma(a), 5), 1e-4), 0.6, 1.8)) * 0.8)[..., None] if knots < 9 else a
    v = 1 + r.normal(0, 0.075, who.max() + 1)
    hue = r.normal(0, 1, who.max() + 1)
    a = a * v[who][..., None] * (1 + hue[who][..., None] * np.array([0.02, 0.0, -0.03], np.float32))
    a = contrast(tint(a, keep, tone), con)
    if pores:
        p = lines(5200, seed + 5, (5, 26), (0.9, 1.7), 0.02)
        a = a * (1 - pores * p)[..., None]
        h = h - p * 0.00035
    # the butt joint and the nails
    cut = smooth(1.7, 0.6, far + fbm(N, 50, seed + 7, 3) * 0.6)
    nail = np.zeros((N, N), np.float32)
    rust = np.zeros((N, N), np.float32)
    px = N / metres
    for b in range(boards):
        yy = np.unique(who[int((b + 0.5) * N / boards)])
        line = far[int((b + 0.5) * N / boards)]
        for x in [i for i in range(N) if line[i] <= line[(i + 1) % N] and line[i] < line[i - 1]]:
            for side in (-1, 1):
                for k in (0.24, 0.76):
                    cx, cy = (x + side * 0.018 * px + r.normal(0, 1)) % N, (b + k + r.normal(0, 0.02)) * N / boards
                    for ox in (-N, 0, N):
                        cv2.circle(nail, (int((cx + ox) * 16), int(cy * 16)), int(0.0034 * px * 16), 1.0, -1, cv2.LINE_AA, 4)
                        cv2.ellipse(rust, (int((cx + ox) * 16), int(cy * 16)), (int(0.02 * px * 16), int(0.0045 * px * 16)), 0, 0, 360, float(r.uniform(0.3, 1)), -1, cv2.LINE_AA, 4)
    rust = blur(rust, 2.2)
    a = a * (1 - 0.35 * rust[..., None] * np.array([0.7, 1.0, 1.1], np.float32))
    a = mix(a, np.array([0.06, 0.047, 0.04], np.float32), nail * 0.9)
    a = a * (1 - 0.85 * cut)[..., None]
    a = set_mean(a, mean)
    gx, gy = slope(blur(-cut * 0.004 - nail * 0.0007, 0.5), metres)
    v = normal_from(m[..., 0] + gx, m[..., 1] + gy)
    h = h - np.broadcast_to(blur(h, 60), h.shape) * 0.6 - cut * 0.004
    save(name, metres, a, h, np.clip(mix(rough[0] + rough[1] * m[..., 2], 0.55, nail), 0.35, 1), normal=v, ao=np.clip(m[..., 3] * (1 - 0.6 * cut), 0, 1), note=scan + ", cut into pieces", rows=per_metre)


def oak_planks():
    planks("oak_planks", "weathered_brown_planks", 13, 7, (0.235, 0.155, 0.088), (0.235, 0.155, 0.088), 0.45, ev=0.95, seed=61, alike=0.7, pores=0.4)


def birch_planks():
    planks("birch_planks", "weathered_brown_planks", 13, 7, (0.45, 0.35, 0.245), (0.45, 0.35, 0.245), 0.12, con=0.42, ev=0.97, seed=62, alike=0.6, knots=1.6)


def spruce_planks():
    planks("spruce_planks", "dark_wooden_planks", 9, 5, (0.165, 0.108, 0.063), (0.165, 0.108, 0.063), 0.5, ev=0.85, seed=63, alike=0.35, knots=2.0)


def spruce_bark():
    """Scaly bark, one scale over the other, grey outside and red brown where one has fallen."""
    m = 0.9
    s = closed(Own("flora4", m), 170, 11)
    s = calm(s, 2.3, 6, (8, 18))
    s.h, s.gx, s.gy = s.h * 1.5, s.gx * 1.35, s.gy * 1.35
    a = even(unshade(s.a, s.ao, 0.25), 70, 0.8)
    # a brown or a grey strip that runs all the way up is found again beside itself every 0.9 m
    up = cv2.GaussianBlur(np.tile(a.mean(0)[None], (1, 3, 1)), (0, 0), 22)[:, N:2 * N]
    a = a * (a.mean((0, 1)) / up) ** 0.95
    low = smooth(0.2, -0.6, (s.h - blur(s.h, 14)) / s.h.std())
    a = a * (1 + (low * 0.9 + 0.35 * smooth(0.0, 0.5, fbm(N, 6, 85, 5)))[..., None] * np.array([0.24, 0.0, -0.18], np.float32))
    a = saturate(contrast(a, 1.12), 1.05)
    save("spruce_bark", m, set_mean(a, (0.128, 0.1, 0.08)), s.h, np.clip(0.82 + 0.16 * s.rough, 0.7, 1), normal=s.normal, ao=occlusion(s.h, m, 0.03), note="the owner's scan of bark", upright=True)


def lines(count, seed, long, thick, tilt=0.0, spread=0.0, rows=None, bow=0.0):
    """Short level strokes with tapering ends, 0..1: lenticels, fibres, scratches."""
    r = np.random.default_rng(seed)
    f = np.zeros((N, N), np.float32)
    for _ in range(count):
        x, y = r.uniform(0, N), (r.choice(rows) + r.normal(0, spread)) % N if rows is not None else r.uniform(0, N)
        l, t = r.uniform(*long) * (1 if r.random() < 0.85 else 1.8), r.uniform(*thick)
        g = np.linspace(-1, 1, 14)
        a = r.normal(0, tilt)
        px, py = x + g * l / 2, y + g * l / 2 * np.tan(a) + (1 - g * g) * bow * r.normal()
        up = t * np.sqrt(np.clip(1 - np.abs(g) ** 2.4, 0, 1)) / 2 * r.uniform(0.7, 1.3, 14)
        dn = t * np.sqrt(np.clip(1 - np.abs(g) ** 2.4, 0, 1)) / 2 * r.uniform(0.7, 1.3, 14)
        poly = np.concatenate([np.stack([px, py - up], -1), np.stack([px, py + dn], -1)[::-1]])
        k = float(r.uniform(0.55, 1))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                q = poly + (ox, oy)
                if q[:, 0].max() > 0 and q[:, 0].min() < N and q[:, 1].max() > 0 and q[:, 1].min() < N:
                    cv2.fillPoly(f, [np.round(q * 16).astype(np.int32)], k, cv2.LINE_AA, 4)
    return f


def birch_bark():
    """White bark: chalky sheets with level pores, torn off in strips so that the tan layer below comes out, the torn rims rolled up; black, rough
    scars where branches were, with their wings hanging down, and grey weather on all of it."""
    m = 1.6
    r = np.random.default_rng(201)
    gy, gx = np.mgrid[0:N, 0:N].astype(np.float32)
    streak = fbm(N, 3, 202, 7, 0.62, freqy=40)
    fine = fbm(N, 22, 203, 5, 0.7, freqy=200)
    powder = fbm(N, 8, 204, 7, 0.66)
    chalk = norm01(fbm(N, 90, 215, 4, 0.75))
    # strips torn off, two layers deep
    tear = fbm(N, 2, 216, 7, 0.52, freqy=26) + fbm(N, 20, 217, 5, 0.65, freqy=90) * 0.16
    gone = smooth(0.335, 0.365, tear)
    deep = smooth(0.46, 0.54, tear + 0.1 * powder)
    white_side = cv2.distanceTransform((np.tile(gone, (3, 3))[N - 64:2 * N + 64, N - 64:2 * N + 64] < 0.5).astype(np.uint8), cv2.DIST_L2, 5)[64:-64, 64:-64]
    # a rim rolls up only where it hangs free: along its lower side
    free = smooth(-0.15, 0.25, slope(blur(gone, 3), 1.0)[1] * 0.004) * smooth(-0.2, 0.25, fbm(N, 7, 218, 4))
    roll = np.exp(-((white_side - 2.0) / 1.7) ** 2) * (1 - gone) * (0.06 + 0.94 * free)
    # pores: rows of dark dashes with raised lips, long and short
    rows = r.uniform(0, N, 60)
    pores = np.maximum(lines(330, 205, (14, 64), (1.8, 4.0), 0.012, 7, rows=rows, bow=1.2), lines(620, 206, (4, 14), (1.3, 2.6), 0.03, bow=0.4) * 0.85)
    pores = np.clip(pores * (0.75 + fbm(N, 60, 207, 3, freqy=20) * 0.9), 0, 1) * (1 - 0.55 * gone)
    halo = np.clip(blur(pores, 2.6) * 1.8 - pores, 0, 1)
    # scars
    wx, wy = fbm(N, 9, 211, 6, 0.6) * 26, fbm(N, 9, 212, 6, 0.6) * 18
    rag = fbm(N, 26, 213, 5, 0.68, freqy=44)
    scar = np.full((N, N), -9.0, np.float32)
    for i, (w, h) in enumerate(((66, 22), (14, 9), (36, 10), (24, 15), (84, 13), (16, 6), (30, 20), (12, 7), (46, 9), (19, 12), (10, 6), (54, 17), (13, 8))):
        cx, cy = N * ((i * 0.618 + r.uniform(0, 0.2)) % 1), N * ((i * 0.31 + r.uniform(0, 0.15)) % 1)
        hang = r.uniform(0.18, 0.6)
        dx, dy = (gx + wx - cx + N / 2) % N - N / 2, (gy + wy - cy + N / 2) % N - N / 2
        eye = 1 - (np.abs(dx) / (w * 0.42)) ** 1.2 - (np.abs(dy) / h) ** 1.2
        bow = dy - np.abs(dx) * hang + h * 0.2
        wing = 1 - np.abs(bow) / np.maximum(h * 0.5 * (1 - np.abs(dx) / (w * 1.7)), 0.4)
        wing = np.where(np.abs(dx) < w * 1.7, wing - 0.8 * np.abs(dx) / (w * 1.7), -9)
        scar = np.maximum(scar, np.maximum(eye, wing * 0.6))
    soot = blur(smooth(-0.9, 0.3, scar + rag * 1.2), 3) * 0.55
    scar = blur(smooth(-0.1, 0.2, scar + rag * 0.95 - 0.05), 0.6)
    grey = smooth(-0.1, 0.5, fbm(N, 3, 208, 7, 0.6, freqy=9))
    lichen = smooth(0.25, 0.5, fbm(N, 12, 219, 7, 0.72)) * smooth(0.0, 0.4, fbm(N, 3, 220, 4))
    val = 1 + 0.2 * streak + 0.14 * fine - 0.22 * smooth(0.0, 0.5, powder) + 0.12 * (chalk - 0.5)
    a = np.array([0.5, 0.485, 0.45], np.float32) * val[..., None]
    a = a * (1 - (0.34 * grey)[..., None] * np.array([1.0, 0.96, 0.9], np.float32))
    a = a * (1 + smooth(0.0, 0.5, fbm(N, 4, 209, 6, 0.6, freqy=16))[..., None] * np.array([0.05, -0.05, -0.14], np.float32))
    a = mix(a, np.array([0.2, 0.205, 0.17], np.float32) * (0.7 + 0.6 * chalk)[..., None], lichen * 0.6)
    tan = mix(np.array([0.42, 0.33, 0.25], np.float32), np.array([0.32, 0.19, 0.115], np.float32), deep) * (1 + 0.35 * fine + 0.3 * streak + 0.2 * (chalk - 0.5))[..., None]
    tan = mix(tan, np.array([0.42, 0.36, 0.29], np.float32) * val[..., None], grey * 0.7 * (1 - deep))      # older places have faded
    a = mix(a * (1 + 0.1 * roll)[..., None], tan, gone)
    a = a * (1 - 0.18 * halo)[..., None]
    a = mix(a, np.array([0.07, 0.055, 0.045], np.float32), pores * 0.88)
    a = a * (1 - soot)[..., None]
    o = Wide("Bark001", 1.6)
    dark = set_mean(contrast(tint(o.a, 0.3, (0.06, 0.052, 0.046)), 1.5), (0.045, 0.039, 0.033))
    a = mix(a, dark, scar)
    h = (1 - gone) * 0.0011 - deep * 0.0009 + roll * 0.0034 - pores * 0.0011 + halo * 0.0009 + (val - 1) * 0.0011 + fbm(N, 2, 214, 3, 0.4, freqy=4) * 0.006
    h = mix(h, h * 0.3 + 0.0022 + o.h * 5.0, scar)
    save("birch_bark", m, set_mean(a, (0.355, 0.335, 0.3)), blur(h, 0.5), np.clip(mix(0.66 + 0.12 * grey + pores * 0.2 + gone * 0.12, 0.95, scar), 0.55, 1), note="own, the scars from Bark001", upright=True)


def end_of(name, seed, wood, heart, late, spacing, bark_name, checks, pith=(0.03, -0.02), mott=1.0, rays=0.0, rim_=0.945):
    """A thick stem sawn through and squared, one metre across: round rings that run out over the edges, a thin rest of bark around it."""
    n = N
    r = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    x, y = (x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1
    # the pith is not in the middle; at the rim that no longer counts
    rim = (np.abs(x) ** 22 + np.abs(y) ** 22 + 1e-12) ** (1 / 22)
    x, y = x - pith[0], y - pith[1]
    rad = np.hypot(x, y)
    ang = np.arctan2(y, x)

    def around(k, s, o=4):
        """Noise on a circle, slowly changing outwards."""
        f = fbm(n, k, s, o)
        u = np.stack([(np.cos(ang) * 0.24 * (0.6 + rad * 0.4) + 0.5) * n, (np.sin(ang) * 0.24 * (0.6 + rad * 0.4) + 0.5) * n], -1).astype(np.float32)
        return cv2.remap(f, u[..., 0], u[..., 1], cv2.INTER_LINEAR)

    def polar(s, turns, out, sig=0.7):
        """Noise drawn along the radius (out small) or along the ring (out large)."""
        f = white(n, s, sig)
        return cv2.remap(f, ((ang / (2 * np.pi) + 0.5) * n * turns).astype(np.float32) % n, (rad * n * out).astype(np.float32) % n, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    # rings are never circles: they lean out on one side and dent where a branch or a wound was
    rr = rad * (1 + around(4, seed + 1) * 0.07) + around(11, seed + 2) * 0.01 + around(40, seed + 12, 2) * 0.0018
    # years of unequal width: good and bad ones follow each other in runs
    count = int(0.75 / spacing)
    run = np.convolve(r.normal(0, 1, count + 8), np.ones(5) / 5, "same")[4:-4] * 1.1 + r.normal(0, 0.28, count)
    w = np.exp(run * 0.75) * np.linspace(1.35, 0.75, count)
    t = np.concatenate([[0], np.cumsum(w) / w.sum()]) * 1.5
    i = np.clip(np.searchsorted(t, rr.ravel(), side="right").reshape(rr.shape) - 1, 0, count - 1)
    f = np.clip((rr - t[i]) / (t[i + 1] - t[i]), 0, 1)
    year = r.normal(0, 1, count).astype(np.float32)[i]
    much = np.clip(r.normal(0.75, 0.25, count), 0.2, 1.1).astype(np.float32)[i]
    dark = smooth(0.25, 0.97, f) * smooth(1.0, 0.975, f) * much
    g = r.random((n, n)).astype(np.float32)
    pore = (blur(g, 0.7) > 0.6) * smooth(0.5, 0.05, f)
    ray = smooth(0.9, 2.0, polar(seed + 3, 2, 0.05, 0.8)) * smooth(0.02, 0.2, rad)
    fibre = polar(seed + 4, 3, 0.12, 0.7)
    # the saw left arcs, all from one side
    saw = np.sin(np.hypot(x + 2.6, y + 1.1) * 190 + fbm(n, 5, seed + 21, 4) * 3) * smooth(-0.1, 0.4, fbm(n, 6, seed + 22, 5))
    stain = luma(even(Scan("rock_boulder_dry", 1.8).a, 100, 0.8))
    stain = blur(stain / stain.mean(), 2) ** (0.4 * mott)
    grey = smooth(-0.1, 0.55, fbm(n, 4, seed + 9, 6, 0.6))
    inside = smooth(0.62, 0.5, rr + around(4, seed + 4) * 0.12)
    c = mix(np.asarray(wood, np.float32), np.asarray(heart, np.float32), inside)
    c = c * (1 + year * 0.07)[..., None]
    c = mix(c, c * np.asarray(late, np.float32), dark)
    c = c * (1 - 0.22 * pore + 0.045 * fibre + rays * ray + 0.035 * saw)[..., None] * stain[..., None]
    c = mix(c, tint(c, 0.45) * 0.84, grey * 0.55)
    # drying cracks: wedges, open at the rim and closed near the pith; one of them is the widest
    crack = np.zeros((n, n), np.float32)
    first = r.uniform(-np.pi, np.pi)
    for q in range(checks):
        a0 = first + q * 2 * np.pi / checks + r.normal(0, 0.35)
        lo = r.uniform(0.02, 0.3) if q < 2 else r.uniform(0.3, 0.75)
        hi = 1.2 if q < 2 or r.random() < 0.6 else r.uniform(lo + 0.15, 0.9)
        top = (r.uniform(6, 10) if q == 0 else r.uniform(2.5, 5) if q == 1 else r.uniform(1.0, 2.6))
        wob = np.interp(rad, np.linspace(0, 1, 60), np.cumsum(r.normal(0, 0.011, 60))).astype(np.float32)
        d = np.abs(np.angle(np.exp(1j * (ang - a0 - wob)))).astype(np.float32) * rad * n / 2 + around(60, seed + 40 + q, 3) * 1.4
        wide = top * np.clip((rad - lo) / (0.95 - lo), 0, 1) ** 0.8 * smooth(hi, hi - 0.06, rad)
        crack = np.maximum(crack, smooth(0.7, -0.5, d - wide) * (rad > lo) * (wide > 0.25))
    pit = smooth(0.012, 0.004, rad)
    c = c * (1 - 0.88 * np.maximum(crack, pit * 0.6))[..., None]
    h = -crack * 0.011 - pit * 0.003 + dark * 0.0005 - pore * 0.0003 + fibre * 0.00012 + saw * 0.00016 + fbm(n, 4, seed + 7, 5) * 0.0022
    ro = 0.8 + 0.1 * dark
    # the bark around it: the photo of the bark, wound around the rim, ragged on both sides
    b = load(bark_name)
    u = ((ang / (2 * np.pi)) * n * 2).astype(np.float32) % n
    v = ((rim - 0.9) * n * 0.75).astype(np.float32) % n
    wound = lambda z: cv2.remap(z.astype(np.float32), u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    line = rim - rim_ + fbm(n, 9, seed + 8, 5) * 0.022 + fbm(n, 60, seed + 18, 3) * 0.006
    edge = smooth(-0.003, 0.003, line)
    bast = np.exp(-(np.clip(line + 0.012, -1, 0) / 0.006) ** 2) * (1 - edge)
    c = c * (1 - bast[..., None] * np.array([0.3, 0.45, 0.55], np.float32))
    ring = np.exp(-np.abs(line) / 0.004)
    c = mix(c, wound(b["albedo"]) * 0.85, edge) * (1 - 0.6 * ring)[..., None]
    h = mix(h, wound(b["height"]) * 0.4 - 0.001 - smooth(0.98, 1.0, rim) * 0.003, edge) - ring * 0.002
    save(name, 1.0, c, h, np.clip(mix(ro, 0.95, edge), 0.5, 1), note=f"own rings, stains from rock_boulder_dry, rim from {bark_name}")


def oak_end():
    end_of("oak_end", 221, (0.4, 0.29, 0.178), (0.3, 0.195, 0.112), (0.66, 0.58, 0.5), 0.0085, "oak_bark", 7, mott=0.75, rays=0.16, rim_=0.968)


def birch_end():
    end_of("birch_end", 231, (0.5, 0.385, 0.275), (0.455, 0.335, 0.232), (0.88, 0.83, 0.78), 0.0105, "birch_bark", 4, (-0.05, 0.03), 0.8, rays=0.05, rim_=0.984)


def spruce_end():
    end_of("spruce_end", 241, (0.47, 0.34, 0.205), (0.4, 0.262, 0.148), (0.6, 0.45, 0.33), 0.0135, "spruce_bark", 6, (0.04, 0.05), 0.6, rim_=0.975)


def combed(ang, seed, reach=26, grain=1.0):
    """Noise drawn out along the directions `ang`: hair, wool, silk."""
    r = np.random.default_rng(seed)
    g = blur(r.random((N, N)).astype(np.float32), grain) if grain else r.random((N, N)).astype(np.float32)
    y0, x0 = np.mgrid[0:N, 0:N].astype(np.float32)
    dx, dy = np.cos(ang).astype(np.float32), np.sin(ang).astype(np.float32)
    out = np.zeros((N, N), np.float32)
    at = lambda f, x, y: cv2.remap(f, np.mod(x, N).astype(np.float32), np.mod(y, N).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    for s in (-1, 1):
        x, y = x0.copy(), y0.copy()
        px, py = dx * s, dy * s
        for i in range(reach):
            w = 1 - i / reach
            out += at(g, x, y) * w
            ux, uy = at(dx, x, y), at(dy, x, y)
            f = np.where(ux * px + uy * py < 0, -1.0, 1.0)
            px, py = ux * f, uy * f
            x, y = x + px, y + py
    return norm01(out)


def wool():
    """A knitted cloth of thick, softly spun yarn: rows of loops like plaits, loose hair over all of it. Near white, so that a dye can be laid over it."""
    m, cols, rows = 0.5, 32, 44
    r = np.random.default_rng(251)
    hp = Heap(m, m, True, 0.05)
    hp.add(Shape([(-1, -1, -0.004), (2, -1, -0.004), (2, 2, -0.004), (-1, 2, -0.004)], [(0, 1, 2), (0, 2, 3)], None, (0.32, 0.29, 0.23)))
    W, H = m / cols, m / rows
    t = np.linspace(0, 1, 13)
    ply = np.linspace(0, 2 * np.pi, 11)
    wobx, woby = fbm(256, 6, 252, 4) * 0.0022, fbm(256, 6, 253, 4) * 0.0022
    V, C = [], []
    for j in range(rows):
        for i in range(cols):
            cx, cy = (i + 0.5) * W, (j + 0.5) * H
            ox, oy = wobx[int(cy / m * 255), int(cx / m * 255)], woby[int(cy / m * 255), int(cx / m * 255)]
            fat = r.normal(1, 0.06)
            for s in (-1, 1):
                # one leg of the V: from the middle below to the side above, over the loop of the row below
                x = cx + ox + s * W * (0.1 + 0.32 * np.sin(t * np.pi * 0.5) ** 1.2) + r.normal(0, 0.0003)
                y = cy + oy + H * (-0.95 + 1.75 * t)
                z = 0.0022 * np.sin(t * np.pi) ** 0.8 - 0.001 * t
                P = np.stack([x, y, z], -1)
                d = np.gradient(P, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
                u = np.cross(d, (0, 0, 1.0)); u /= np.linalg.norm(u, axis=1, keepdims=True)
                w = np.cross(u, d)
                tw = ply[None] + t[:, None] * 5.0 * s
                rad = W * 0.265 * fat * (1 + 0.13 * np.cos(3 * tw + r.uniform(0, 6)))
                V.append((P[:, None] + (u[:, None] * np.cos(ply)[None, :, None] + w[:, None] * np.sin(ply)[None, :, None]) * rad[..., None]).reshape(-1, 3))
                C.append(np.repeat((r.normal(1, 0.045) * (1 + 0.1 * np.cos(3 * tw)))[..., None], 3, -1).reshape(-1, 3))
    hp.many(np.array(V, np.float32), ribbon_faces(12, 11), np.array(C) * np.array([0.62, 0.575, 0.49]), 0.3)
    # hair that has come loose
    k = 15000
    at = np.stack([r.uniform(0, m, k), r.uniform(0, m, k), r.uniform(0.001, 0.0055, k)], -1)
    hp.many(ribbons(at, r.uniform(0, 6.3, k), r.normal(0.1, 0.3, k), r.normal(-0.2, 0.4, k), r.uniform(0.006, 0.02, k), r.uniform(0.0002, 0.00042, k), 6, 0.2, 0.0, turn=r.normal(0, 2.4, k)), ribbon_faces(6), np.array([0.72, 0.68, 0.6]) * r.lognormal(0, 0.1, (k, 1, 1)), 0.6)
    g = hp.draw(N, samples=24, reach=0.008, back=(1, 1, 1))
    fibre = white(N, 255, 0.7)
    a = g["albedo"] * (1 + 0.05 * fibre)[..., None]
    n = g["normal"] * np.array([0.8, 0.8, 1], np.float32)
    save("wool", m, set_mean(a * (1 + 0.1 * fbm(N, 5, 256, 5) + 0.06 * fbm(N, 3, 257, 5, 0.6, freqy=22))[..., None], (0.5, 0.465, 0.395)), np.clip(g["height"], -0.004, 0.006), np.full((N, N), 0.97, np.float32), normal=n / np.linalg.norm(n, axis=-1, keepdims=True), ao=np.clip(g["ao"], 0, 1) ** 0.8, note="own yarn")


def thatch():
    """A roof of reed from close by: a photo half a metre wide, laid in patches over twice the width, so that no place is found again."""
    m = 1.08
    s = Scan("thatch_roof_angled", 0.54).widen(2, 1024, seed=8, patches=9, freq=6).copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA))
    s = calm(s, 2.6, 9, (7, 18), high=False)
    a = even(unshade(s.a, s.ao, 0.3), 60, 0.8)
    old = smooth(-0.3, 0.45, fbm(N, 4, 273, 6))                                    # grey from the weather, golden where the rain does not reach
    a = mix(a * np.array([1.3, 1.02, 0.66], np.float32), tint(a, 0.4, (0.16, 0.145, 0.122)), (0.25 + 0.6 * old)[..., None] * np.ones(3, np.float32))
    a = contrast(a, 1.12)
    swell = fbm(N, 3, 274, 3, 0.45) * 0.022 + blur(np.clip(np.sin(2 * np.pi * (3 * np.arange(N)[:, None] / N + fbm(N, 3, 275, 4) * 0.35)), -0.2, 1), 6) * 0.007
    s = relief(s.deeper(1.1), swell, m)
    put_down("thatch", s, set_mean(a, (0.178, 0.144, 0.096)), "thatch_roof_angled, laid in patches", np.clip(0.78 + 0.18 * s.rough, 0.7, 1), upright=True)


def hay():
    """Pressed straw: stalks, split ones and dry blades, crossed and bent, deep shade between them."""
    m = 0.8
    r = np.random.default_rng(261)
    hp = Heap(m, m, True)
    hp.add(Shape([(-1, -1, -0.004), (2, -1, -0.004), (2, 2, -0.004), (-1, 2, -0.004)], [(0, 1, 2), (0, 2, 3)], None, (0.1, 0.07, 0.035)))
    straws(hp, r, 4200, (0.08, 0.3), (0.0022, 0.0055), STRAW, 0.0, 0.42, 0.03)
    straws(hp, r, 1500, (0.05, 0.2), (0.0018, 0.005), STRAW, 0.0, 0.9, 0.036, 0.16, 0.5)
    straws(hp, r, 2600, (0.01, 0.05), (0.001, 0.003), STRAW, 0.0, 1.5, 0.034, 0.2, 0.3, leaves=0.7)
    g = hp.draw(N, samples=20, reach=0.03, back=(1, 1, 1))
    a = even(g["albedo"], 60, 0.7) * (1 + 0.09 * white(N, 262, 0.6))[..., None]
    save("hay", m, set_mean(a, (0.335, 0.243, 0.115)), np.clip(g["height"], -0.004, 0.045) * 0.7, np.full((N, N), 0.72, np.float32), normal=g["normal"], ao=g["ao"], note="own straw")


def iron():
    """Wrought plate: rolled and scaled, scoured in one direction, rust that sits in the pits and has run down from them. `metal` is 1 for all of it: rust is dark and rough enough not to shine."""
    m = 1.6
    s, t = calm(closed(Own(1, m)), 2.0, 2, high=False), closed(Own(7, m), seed=9)
    l = luma(s.a)
    l = np.maximum(l / blur(l, 30), 0)
    # where the painted sheet of the scan is rusty; that is most of it, so only the heart of the rust is taken
    red = t.a[..., 0] / np.maximum(t.a[..., 2], 1e-3)
    red = blur(np.log(np.maximum(red, 0.1)), 0.8)
    where = fbm(N, 4, 274, 5, 0.55)
    src = red + where * 1.5
    src = smooth(0.0, 0.55, src - np.percentile(src, 80))
    run, w = np.zeros((N, N), np.float32), 0.0
    comb = np.clip(0.45 + fbm(N, 40, 275, 4, 0.6, freqy=3) * 1.5, 0, 1)
    for i in range(30):
        k = (1 - i / 30) ** 1.5
        run += np.roll(src, i * 5, 0) * k; w += k
    run = np.clip(blur(run / w, 1.0) * 1.5, 0, 1) * comb
    scour = lines(900, 277, (60, 420), (0.7, 1.4), 0.1) * 0.7 + lines(260, 278, (20, 160), (0.7, 1.6), 0.0, 1.5) * 0.6
    grain = norm01(fbm(N, 6, 279, 6, 0.75, freqy=160))
    a = np.array([0.175, 0.174, 0.172], np.float32) * (l ** 1.0 * (0.86 + 0.24 * grain) * (1 + 0.35 * scour) * (1 + 0.16 * fbm(N, 5, 276, 6)))[..., None]
    rust = set_mean(tint(t.a, 0.7, (0.13, 0.058, 0.03)), (0.13, 0.058, 0.03)) * (0.75 + 0.5 * norm01(fbm(N, 60, 280, 4, 0.7)))[..., None]
    a = mix(a, rust, np.clip(src * 0.92 + run * 0.4, 0, 0.95))
    h = fbm(N, 3, 281, 3, 0.4) * 0.0025 + (l - 1) * 0.0003 + src * (0.0003 + 0.0006 * norm01(fbm(N, 70, 282, 4, 0.7))) - scour * 0.00012
    save("iron", m, a, h, np.clip(mix(0.24 + 0.2 * norm01(fbm(N, 5, 283, 5)) + 0.12 * grain + 0.12 * (1 - np.clip(l, 0, 1)), 0.92, np.clip(src + run * 0.7, 0, 1)), 0.22, 1), note="the owner's scans 1 and 7", metal=1)


def leather():
    """Tanned hide: pebbled grain with pores, finer and coarser from place to place, creases where it was bent, dark with wear and grease, pale
    where it was rubbed."""
    m = 0.8
    dx, dy = fbm(N, 14, 282, 4) * 16, fbm(N, 14, 283, 4) * 16
    b1 = cells(N, 210, 281, 1.0, dx, dy, stretch=(1.0, 1.3))
    b2 = cells(N, 330, 289, 1.0, dx, dy)
    k = smooth(-0.15, 0.25, fbm(N, 4, 288, 4))
    pebble = mix(np.sqrt(np.clip(b1[3] * 2.4, 0, 1)), np.sqrt(np.clip(b2[3] * 2.4, 0, 1)) * 0.7 + 0.2, k)
    # the owner's scan of a worn brown skin gives the stains
    s = closed(Own(15, m), 130, 5)
    stain = luma(even(s.a, 90, 0.7)); stain = np.clip(stain / stain.mean(), 0.3, 2) ** 1.5
    crease = np.zeros((N, N), np.float32)
    for i, (f, way) in enumerate(((3, 0.0), (6, 0.35), (10, -0.3), (17, 0.1))):
        q = np.abs(fbm(N, f, 291 + i, 6, 0.55, freqy=f * 2))
        crease = np.maximum(crease, smooth(0.05 / (1 + i * 0.3), 0.0, q) * smooth(-0.4, 0.5, fbm(N, 6, 295 + i, 4)) * (1 - i * 0.18))
    folds = fbm(N, 3, 286, 4, freqy=6)
    high = smooth(-0.25, 0.4, folds)
    a = np.array([0.165, 0.083, 0.043], np.float32) * (0.45 + 0.62 * pebble)[..., None] * stain[..., None]
    a = a * (1 - 0.6 * crease)[..., None]
    a = mix(a, a * np.array([1.75, 1.6, 1.4], np.float32), high * pebble * 0.55)
    scuff = lines(150, 299, (20, 180), (0.8, 2.0), 0.9)
    a = a * (1 + 0.45 * scuff)[..., None]
    h = pebble * 0.0003 - blur(crease, 1.0) * 0.0014 + folds * 0.006 - scuff * 0.0001
    save("leather", m, set_mean(a, (0.15, 0.08, 0.044)), h, np.clip(0.66 - 0.28 * pebble * high - 0.05 * pebble + 0.2 * crease, 0.3, 0.9), ao=np.clip(0.62 + 0.38 * pebble - 0.45 * crease, 0, 1), note="own grain and creases, stains of the owner's scan 15")


def glass_smudge():
    """An overlay for panes: the height says how much dust and grease lies there (0 none, 1 much), the roughness how blind it is, the slopes how
    wavy the glass. Most of the pane is clean: a few per cent of haze, more towards places where rain dried."""
    r = np.random.default_rng(291)
    haze = smooth(0.0, 0.7, fbm(N, 3, 295, 6, 0.6)) * 0.12 + 0.02
    fine = np.clip(white(N, 296, 0.7) * 0.5 + 0.5, 0, 1)
    dust = np.zeros((N, N), np.float32)
    for _ in range(1500):
        x, y, q = r.uniform(0, N), r.uniform(0, N), float(np.clip(r.lognormal(-0.3, 0.6), 0.4, 3))
        cv2.circle(dust, (int(x * 16), int(y * 16)), int(q * 16), float(r.uniform(0.15, 0.6)), -1, cv2.LINE_AA, 4)
    # rain that dried: rings with a paler middle, and a few runs downwards
    rain = np.zeros((N, N), np.float32)
    for _ in range(900):
        x, y, q = r.uniform(0, N), r.uniform(0, N), float(np.clip(r.lognormal(0.6, 0.5), 0.9, 5))
        k = float(r.uniform(0.08, 0.3))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                c = (int((x + ox) * 16), int((y + oy) * 16))
                if -30 < x + ox < N + 30 and -30 < y + oy < N + 30:
                    ax = (int(q * 16), int(q * r.uniform(0.95, 1.25) * 16))
                    cv2.ellipse(rain, c, ax, 0, 0, 360, k, -1, cv2.LINE_AA, 4)
    run = smooth(0.32, 0.6, fbm(N, 36, 292, 4, 0.55, freqy=2)) * smooth(0.0, 0.5, fbm(N, 4, 297, 4)) * 0.22
    wipe = smooth(0.55, 0.95, combed((fbm(N, 2, 298, 2) * 2.5).astype(np.float32), 299, 34, 0.8)) * smooth(0.05, 0.5, fbm(N, 3, 300, 4)) * 0.16
    k = np.clip(haze * (0.7 + 0.6 * fine) + dust * 0.4 + blur(rain, 0.5) * 0.6 + run + wipe, 0, 1)
    wavy = fbm(N, 3, 294, 3) * 0.0012
    k = np.clip(k - np.percentile(k, 0.5), 0, 1)                               # height 0 is a clean pane
    print(f"   dirt {k.mean():.3f}")
    save("glass_smudge", 2.0, np.broadcast_to(np.array([0.36, 0.35, 0.32], np.float32), (N, N, 3)).copy(), k * 0.001, np.clip(0.03 + 0.5 * k, 0.03, 0.7), normal=normal_of(wavy, 2.0), ao=np.ones((N, N), np.float32), centre=False, note="own")


# ---------- ore ----------
BARE = -0.004


def ore_coal():
    """Lenses of coal along the bed: it splits in small blocks, half of their faces shine like glass, the rest is dull; dust and crumbs on the rim."""
    r = np.random.default_rng(301)
    s = seam(302, 4, (0.018, 0.062))
    big, one, e1 = broken(46, 303, (1.0, 1.5))
    small, two, e2 = broken(120, 306, (1.0, 1.3))
    grain = white(N, 309, 0.9)
    f = s + fbm(N, 30, 310, 6, 0.7) * 0.55 + (one - 0.5) * 0.22 + (two - 0.5) * 0.16
    crumbs = (s > -0.35) & (two + 0.35 * s > 0.93) & (e2 > 0.12)
    k = (f > 0.08) | crumbs
    h = bulge(k, 4) * (0.0012 + 0.0046 * big + 0.0017 * small) * np.where(f > 0.08, 1, 0.4) - np.exp(-e1 * 22) * 0.0016
    shine = (one * 0.6 + two * 0.4 > 0.46) & (f > 0.12)
    a = np.array([0.0215, 0.0208, 0.0212], np.float32) * (0.62 + 0.75 * two + 0.12 * grain)[..., None] * (1 - 0.45 * np.exp(-e1 * 18))[..., None]
    laid_ore("ore_coal", k, h, a, blur(np.where(shine, 0.2 + 0.15 * two, 0.74).astype(np.float32), 0.6))


def ore_iron():
    """Banded ironstone: beds of grey, half shining ore between beds of red earth, bent and broken; rust has soaked the rim."""
    r = np.random.default_rng(311)
    s = seam(312, 4, (0.02, 0.07), 0.07)
    y = np.mgrid[0:N, 0:N][0].astype(np.float32)
    big, one, e1 = broken(40, 313, (1.0, 1.9), 1.3)
    small, two, e2 = broken(104, 316, (1.0, 1.5), 1.2)
    f = s + fbm(N, 26, 319, 6, 0.7) * 0.5 + (one - 0.5) * 0.18 + (two - 0.5) * 0.14
    k = (f > 0.06) | ((s > -0.4) & (two + 0.35 * s > 0.94) & (e2 > 0.12))
    bed = np.sin(2 * np.pi * (44 * y / N + fbm(N, 5, 320, 5, 0.6, freqy=7) * 3.2) + (one - 0.5) * 2.2)
    grey = smooth(-0.15, 0.25, bed + fbm(N, 50, 317, 4, 0.7) * 0.7) * smooth(0.04, 0.3, f)
    shine = (one * 0.5 + two * 0.5 > 0.5).astype(np.float32)
    metal = np.array([0.108, 0.1, 0.1], np.float32) * (0.6 + 0.8 * two)[..., None]
    red = mix(np.array([0.105, 0.036, 0.022], np.float32), np.array([0.235, 0.098, 0.048], np.float32), norm01(fbm(N, 44, 318, 6, 0.75)))
    h = bulge(k, 5) * (0.0012 + 0.0042 * big + 0.0014 * small + 0.0012 * grey) * np.where(f > 0.06, 1, 0.4) - np.exp(-e1 * 20) * 0.0012 + white(N, 314, 0.8) * 0.00025 * (1 - grey)
    laid_ore("ore_iron", k, h, mix(red, metal, grey) * (1 - 0.4 * np.exp(-e1 * 18))[..., None], mix(np.full((N, N), 0.9, np.float32), 0.6 - 0.28 * blur(shine, 0.6), grey))


def ore_copper():
    """Native copper: torn sheets that branch into the rock, brown with tarnish, bright where rubbed, green where water came. The green is dull
    and rough, and by that no metal."""
    r = np.random.default_rng(321)
    s = seat(nests(r, 6, 0.8, (0.07, 0.15)), 322)
    fine = fbm(N, 46, 324, 5, 0.65)
    f = np.maximum(s, -1) * 1.15 + thread(13, 323) * 0.75 + thread(34, 329) * 0.35 + fine / fine.std() * 0.1
    k = f > 0.7
    k = cv2.morphologyEx(np.pad(k.astype(np.uint8), 8, mode="wrap"), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))[8:-8, 8:-8] > 0
    lump = norm01(fbm(N, 70, 330, 4, 0.6))
    h = bulge(k, 5) * (0.0022 + 0.0045 * lump * smooth(0.7, 1.5, f)) + fine * 0.0006
    bright = smooth(0.6, 0.92, norm01(blur(h, 1) - blur(h, 6)) + 0.1 * white(N, 328, 0.8))[..., None]
    a = np.array([0.2, 0.088, 0.055], np.float32) * (0.35 + 1.0 * norm01(fbm(N, 28, 326, 6, 0.7)))[..., None]
    a = mix(a, np.array([0.74, 0.36, 0.215], np.float32), bright * 0.6)
    g = smooth(0.1, 0.45, fbm(N, 14, 325, 6, 0.65) * 1.6 + (1 - bulge(k, 9)) * 0.6 - 0.12)
    green = mix(np.array([0.024, 0.1, 0.066], np.float32), np.array([0.125, 0.32, 0.24], np.float32), norm01(fbm(N, 60, 327, 5, 0.7)))
    laid_ore("ore_copper", k, h + g * 0.0006, mix(a, green, g * 0.94), mix(np.clip(0.5 - 0.2 * bright[..., 0], 0.25, 0.7), 0.95, g), 1)


def ore_gold():
    """Gold as it lies in the mountain: lenses of milky quartz, split and stained by rust, and in them crooked threads and flakes of gold. The
    quartz is rough in the map, so that only the gold counts as metal."""
    r = np.random.default_rng(331)
    s = np.maximum(seam(332, 4, (0.009, 0.036), 0.09, 0.3), seam(337, 5, (0.002, 0.011), 0.2, 0.2))
    big, one, e1 = broken(50, 335, (1.0, 1.4), 1.5)
    small, two, e2 = broken(128, 345, (1.0, 1.2), 1.2)
    f = s + fbm(N, 28, 333, 6, 0.7) * 0.6 + (one - 0.5) * 0.2
    k = (f > 0.05) | ((s > -0.4) & (two + 0.35 * s > 0.95) & (e2 > 0.12))
    cloudy = norm01(fbm(N, 22, 336, 6, 0.62))
    quartz = np.array([0.53, 0.505, 0.465], np.float32) * (0.62 + 0.3 * cloudy + 0.2 * two)[..., None] * (1 - 0.5 * np.exp(-e1 * 24))[..., None]
    rust = smooth(0.15, 0.75, fbm(N, 14, 338, 6, 0.65) * 1.5 + np.exp(-e1 * 14) * 0.45 + (1 - bulge(k, 7)) * 0.35)[..., None]
    quartz = quartz * (1 - rust * np.array([0.2, 0.46, 0.72], np.float32))
    h = bulge(k, 4) * (0.0012 + 0.0042 * big + 0.0014 * small) * np.where(f > 0.05, 1, 0.4) - np.exp(-e1 * 22) * 0.0012
    grain = fbm(N, 80, 343, 4, 0.7)
    t = thread(24, 342) * 0.8 + thread(52, 346) * 0.3 + np.clip(f, 0, 0.8) * 0.5 + grain / grain.std() * 0.13
    g = (t > np.percentile(t[f > 0.05], 70)) & (f > 0.05)
    top = bulge(g, 3)
    gold = np.array([1.0, 0.64, 0.23], np.float32) * (0.7 + 0.35 * norm01(fbm(N, 60, 344, 4)))[..., None]
    gk = np.clip(top * 1.5, 0, 1)
    laid_ore("ore_gold", k, h + top * 0.0026 + g * grain * 0.001, mix(quartz, gold, gk), mix(np.full((N, N), 0.92, np.float32), 0.27, gk), 1)


def ore_diamond():
    """Diamonds as they are found: single clear eight-sided stones, half sunk in dark crumbling rock, a few small ones around a large one."""
    r = np.random.default_rng(341)
    hp = Heap(2.0, 2.0, True, 0.06)
    for x, y, R in nests(r, 7, 0.86, (0.05, 0.1)):
        for i in range(int(r.integers(2, 5))):
            q = (0.021 if i == 0 else r.uniform(0.005, 0.014)) * r.uniform(0.8, 1.2)
            p, f = crystal("octa", r)
            tri = np.array(f)
            V = p[tri].reshape(-1, 3)
            a, d = r.uniform(0, 6.3), 0 if i == 0 else R * r.uniform(0.35, 1.0)
            c = np.array([0.42, 0.53, 0.57]) * np.repeat(r.uniform(0.45, 1.35, len(tri)), 3)[:, None] * (1 + r.normal(0, 0.03, 3))
            hp.add(Shape(V * q, np.arange(len(V)).reshape(-1, 3), None, c, 0.06).moved(rot(*r.uniform(0, 6.3, 3)), (x + np.cos(a) * d, y + np.sin(a) * d, q * r.uniform(0.0, 0.35))))
        # the rock that holds them, blue-grey and crumbling: a ragged patch, thinning out to its rim
        for _ in range(int(9000 * R)):
            b, d, s = r.uniform(0, 6.3), abs(r.normal(0, 0.55)) * R * 1.15, r.uniform(0.002, 0.0085)
            V2, F2 = chunk(r, s, s * r.uniform(0.6, 1.2), s * 0.6, 0.25)
            t = r.uniform(0.6, 1.5)
            hp.add(Shape(V2, F2, None, np.array([0.062, 0.067, 0.066]) * t, 0.88).moved(rot(*r.uniform(0, 6, 3)), (x + np.cos(b) * d * 1.3, y + np.sin(b) * d * 0.8, -s * 0.25)))
    ore_of("ore_diamond", hp, "own")


def ore_umbrite():
    """Our own stone: violet prisms that grow in bundles out of cracks, nearly black at their foot, pale at their points."""
    r = np.random.default_rng(351)
    hp = Heap(2.0, 2.0, True, 0.12)
    for x, y, R in nests(r, 6, 0.8, (0.06, 0.12)):
        way, l = r.uniform(0, np.pi), R * r.uniform(1.0, 1.7)
        for b in range(int(r.integers(4, 8))):
            t = r.uniform(-1, 1)
            bx, by = x + np.cos(way) * t * l * 0.6, y + np.sin(way) * t * l * 0.6
            lean = way + np.pi / 2 * r.choice((-1, 1)) + r.normal(0, 0.6)
            for i in range(int(r.integers(6, 13))):
                p, f = crystal("prism", r)
                tri = np.array(f)
                V = p[tri].reshape(-1, 3)
                q = R * r.uniform(0.045, 0.12)
                h = q * r.uniform(2.6, 5.5)
                k = np.clip(V[:, 2:3], 0, 1)
                face = np.repeat(r.uniform(0.65, 1.35, len(tri)), 3)[:, None]
                c = (np.array([0.018, 0.012, 0.032]) * (1 - k ** 1.6) + np.array([0.3, 0.205, 0.46]) * k ** 1.6) * face
                a, tip = lean + r.normal(0, 0.55), r.uniform(0.35, 1.25)
                # its axis leans out of the rock by `tip` towards `a`
                R_ = rot(a - np.pi / 2) @ rot(0, -tip) @ rot(r.uniform(0, 6.3))
                hp.add(Shape(V * (q, q, h), np.arange(len(V)).reshape(-1, 3), None, c, 0.13).moved(R_, (bx + r.normal(0, q * 0.8), by + r.normal(0, q * 0.8), -q * 0.5)))
    ore_of("ore_umbrite", hp, "own")


def forest_floor():
    """What lies under oaks and spruces: earth and crumbs, twigs, needles over all of it, dead leaves of several trees on top and half sunk in,
    each curled its own way."""
    from cards import Cut, cuts, grade, nets, barked, smooth_line
    m = 1.6
    r = np.random.default_rng(361)
    s = Scan("forest_ground_04", 3.15, 2048).cut_out(200, 700, 1040, 220, 17)
    s = calm(s.copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA)), 1.9, 18).deeper(0.45, 0.6)
    s.metres = m
    a = set_mean(saturate(even(unshade(s.a, s.ao, 0.35), 60, 0.9), 0.8), (0.05, 0.036, 0.024))
    hp = Heap(m, m, True)
    soil_net(hp, s, a, 260, 1.0, 0.002)
    kinds = []
    for name, long, tone, keep, most in (("LeafSet030", 0.125, (0.155, 0.092, 0.047), 0.8, 16), ("LeafSet016", 0.115, (0.15, 0.1, 0.055), 0.25, 6), ("LeafSet024", 0.075, (0.165, 0.098, 0.05), 0.2, 9), ("LeafSet014", 0.06, (0.17, 0.125, 0.055), 0.25, 6)):
        q = cuts(name, long, turn=3 if name == "LeafSet030" else 0)[:most]
        for (leaf, pic), c in zip(nets(grade(q, tone, keep, 1.15), 160, 24), q):
            kinds.append((leaf, hp.picture(pic), c.length, name))
    share = np.array([1.0 if k[3] == "LeafSet030" else 1.4 if k[3] == "LeafSet016" else 1.2 for k in kinds]); share /= share.sum()
    thick = smooth(-0.5, 0.25, fbm(N, 3, 362, 4))
    count = 4200
    for i in range(count):
        x, y = r.uniform(0, m, 2)
        if r.random() > 0.42 + 0.58 * thick[int((1 - y / m) * (N - 1)), int(x / m * (N - 1))]:
            continue
        leaf, pic, long, _ = kinds[int(r.choice(len(kinds), p=share))]
        up = i / count                                                          # the later the fresher
        old = np.clip(1.15 - up + r.normal(0, 0.3), 0, 1)
        l = long * r.uniform(0.6, 1.12)
        v = leaf.bent(r.uniform(-0.1, 0.55), r.choice((-1, 1)) * r.uniform(0.1, 1.1) * (1 - 0.6 * old), r.uniform(0, 0.35), int(r.integers(1e6)), r.normal(0, 0.2))
        t = r.lognormal(0, 0.2) * (1 - 0.62 * old)
        c = t * np.array([1 + r.normal(0.04, 0.06), 1, 1 - r.normal(0, 0.08) + 0.2 * old])
        side = np.diag([1, 1, 1.0]) if r.random() < 0.6 else np.diag([-1, 1, -1.0])
        R = rot(r.uniform(0, 6.3), r.normal(0, 0.2 * (1 - 0.6 * old)), r.normal(0, 0.24 * (1 - 0.6 * old))) @ side
        q = Shape(v - np.array([0, 0.5, 0], np.float32), leaf.f, leaf.uv, c, 0.3, pic).moved(R, (0, 0, 0), l)
        low = np.percentile(q.v[:, 2], 25)
        q.v += np.array([x, y, 0.002 + 0.024 * up * r.uniform(0.5, 1.2) - low], np.float32)
        hp.add(q)
    # needles: short ones of the spruce, brown and fallen, in every gap
    k = 6000
    at = np.stack([r.uniform(0, m, k), r.uniform(0, m, k), r.uniform(0.0, 0.03, k)], -1)
    tone = np.array([0.15, 0.082, 0.038]) * r.lognormal(-0.1, 0.35, (k, 1, 1)) * (1 + r.normal(0, 0.06, (k, 1, 3)))
    hp.many(ribbons(at, r.uniform(0, 6.3, k), r.normal(0, 0.15, k), r.normal(0, 0.2, k), r.uniform(0.012, 0.022, k), r.uniform(0.0013, 0.0018, k), 3, 0.5, 0.0, 0.3, 0.9, r.normal(0, 0.4, k)), ribbon_faces(3), tone, 0.1)
    # twigs with their bark, some broken short
    for i in range(130):
        l, a0 = r.uniform(0.03, 0.26), r.uniform(0, 6.3)
        t = np.linspace(0, 1, 6)[:, None]
        w = a0 + np.cumsum(r.normal(0, 0.16, 6))
        P = np.stack([np.cumsum(np.cos(w)), np.cumsum(np.sin(w)), 0 * w], -1) * l / 6 + (r.uniform(0, m), r.uniform(0, m), r.uniform(0.006, 0.028))
        w0 = r.uniform(0.0012, 0.0042) * (0.6 + l * 2)
        hp.add(barked(r, smooth_line(P.astype(np.float32), 3), w0, w0 * r.uniform(0.4, 0.9), np.array([(0.085, 0.065, 0.048), (0.12, 0.1, 0.08), (0.06, 0.042, 0.03)][int(r.integers(3))]), 6, 0.1))
    g = hp.draw(N, samples=20, reach=0.05, back=(1.1, 1.08, 1.1))
    a = saturate(even(g["albedo"], 90, 0.6), 0.86)
    l = luma(a)
    a = a * np.minimum(1, 0.22 / l)[..., None]
    n = g["normal"] * np.array([0.85, 0.85, 1], np.float32)
    save("forest_floor", m, set_mean(a, (0.088, 0.058, 0.034)), np.clip(g["height"], -0.02, 0.045) * 0.8, 0.9 - 0.1 * (g["thin"] > 0.2), normal=n / np.linalg.norm(n, axis=-1, keepdims=True), ao=np.clip(g["ao"], 0, 1) ** 1.1, note="leaves of LeafSet014, 016, 024 and 030, withered, on forest_ground_04; own needles and twigs")


# ---------- ore ----------


def soil_net(heap, s, a, n=220, deep=1.0, down=0.0):
    """The ground under what grows: a net of n x n places with the height and the colours of a scan, going on beyond the edges."""
    w = heap.w
    more = int(np.ceil(heap.margin / w * n)) + 1
    g = np.arange(-more, n + more + 1)
    gx, gy = np.meshgrid(g, g)
    h = cv2.resize(s.h, (n, n), interpolation=cv2.INTER_AREA) * deep - down
    z = h[(n - 1 - gy) % n, gx % n]
    v = np.stack([gx / n * w, gy / n * w, z], -1).reshape(-1, 3)
    k = len(g)
    i = (np.arange(k - 1)[:, None] * k + np.arange(k - 1)[None]).ravel()
    f = np.concatenate([np.stack([i, i + 1, i + k + 1], -1), np.stack([i, i + k + 1, i + k], -1)])
    uv = np.stack([gx / n, 1 - gy / n], -1).reshape(-1, 2)
    heap.parts.append(Shape(v, f, uv, 1, 0.0, heap.picture(a)))


def clover(r, size):
    """Three leaflets on one plane, each a little hollow, with the pale bow across them. Gives places, corners, colours (as factors)."""
    V, F, C = [], [], []
    for k in range(3):
        a0 = k * 2 * np.pi / 3 + r.normal(0, 0.12)
        t = np.linspace(-1, 1, 9)
        rim = np.stack([np.sin(t * 1.15) * 0.5, 0.5 + 0.46 * np.cos(t * 2.1) + 0.1 * np.exp(-(t / 0.25) ** 2) * -1.2], -1)
        rim[0] = rim[-1] = (0, 0.02)
        mid = np.stack([rim[:, 0] * 0.62, 0.02 + (rim[:, 1] - 0.02) * 0.66], -1)
        p = np.concatenate([[(0, 0.02)], mid, rim])
        z = np.abs(p[:, 0]) * 0.35 + r.normal(0, 0.03)
        c, s = np.cos(a0), np.sin(a0)
        o = len(V) and sum(len(q) for q in V)
        V.append(np.stack([p[:, 0] * c - p[:, 1] * s, p[:, 0] * s + p[:, 1] * c, z], -1) * size)
        tone = np.ones((len(p), 3)); tone[1:10] = (1.6, 1.45, 1.7); tone[0] = (1.1, 1.05, 1)
        C.append(tone)
        F += [(o, o + 1 + i, o + 2 + i) for i in range(8)] + [(o + 1 + i, o + 10 + i, o + 11 + i) for i in range(8)] + [(o + 1 + i, o + 11 + i, o + 2 + i) for i in range(8)]
    return np.concatenate(V), np.array(F, np.int32), np.concatenate(C)


def tufts(heap, r, count, per, long, wide, green, dry, radius=0.02, lie=(-0.7, 0.45), segs=5, up=(0.75, 1.45), vary=0.25):
    """Grass as it grows: blades in bundles, each bundle spreading from one foot and leaning one way. `green`: list of colours, `dry`: share of dead blades."""
    n = int(round(np.sqrt(count)))
    gx, gy = np.meshgrid(np.arange(n), np.arange(n))
    foot = (np.stack([gx, gy], -1).reshape(-1, 2) + r.uniform(0, 1, (n * n, 2))) / n * heap.w
    k = r.poisson(per, n * n)
    who = np.repeat(np.arange(n * n), k)
    m = len(who)
    lean, much = r.uniform(0, 2 * np.pi, n * n), r.uniform(0.2, 1.1, n * n)
    out = r.uniform(0, 2 * np.pi, m)
    d = np.stack([np.cos(out), np.sin(out)], -1) + np.stack([np.cos(lean), np.sin(lean)], -1)[who] * much[who][:, None] * 1.6 + r.normal(0, 0.55, (m, 2))
    yaw = np.arctan2(d[:, 1], d[:, 0]) + r.normal(0, 0.35, m)
    at = np.concatenate([foot[who] + np.stack([np.cos(out), np.sin(out)], -1) * (radius * np.sqrt(r.random(m)))[:, None], np.full((m, 1), -0.004)], 1)
    big = r.uniform(1 - vary, 1 + vary, n * n)[who]
    fine = r.random(n * n)[who]
    length = r.uniform(*long, m) * big
    width = (wide[0] + (wide[1] - wide[0]) * fine ** 2) * r.uniform(0.8, 1.2, m)
    v = ribbons(at, yaw, r.uniform(*up, m), r.uniform(*lie, m), length, width, segs, 0.4, r.normal(0, 0.5, m), turn=r.normal(0, 0.8, m))
    g = np.asarray(green, np.float32)
    mixk = np.clip(r.random(n * n)[who] * 0.6 + r.random(m) * 0.4, 0, 0.999) * (len(g) - 1)
    i = mixk.astype(int)
    c = g[i] * (1 - (mixk - i))[:, None] + g[np.minimum(i + 1, len(g) - 1)] * (mixk - i)[:, None]
    c = c * r.lognormal(0, 0.24, m)[:, None]
    dead = r.random(m) < dry
    c[dead] = np.array([0.3, 0.225, 0.11]) * r.uniform(0.55, 1.15, (int(dead.sum()), 1))
    t = np.linspace(0, 1, segs + 1, dtype=np.float32)
    # pale at the sheath, deepest in the middle, a yellower tip; some have dried from the tip
    tone = 0.78 + 0.35 * t
    col = c[:, None, :] * tone[None, :, None]
    burnt = (r.random(m) < 0.2) & ~dead
    b = np.clip((t - 0.72) / 0.2, 0, 1)[None, :, None] * burnt[:, None, None]
    col = col * (1 - b) + np.array([0.27, 0.19, 0.085]) * b
    col = np.repeat(col, 3, 1).reshape(m, -1, 3)
    heap.many(v, ribbon_faces(segs), col, 0.7)


def wind(metres, length, high, seed, turn=0.25, spread=0.24, narrow=0.17):
    """Wind ripples: a long back, a short lee side. Gives height in metres and 0..1, 1 on the crests. The narrower `narrow` and `spread`, the longer the crests run on."""
    ph, much = waves(metres, length, seed, spread, turn, narrow=narrow)
    p = np.where(ph < 0.68, smooth(0, 0.68, ph), 1 - smooth(0.68, 1.0, ph))
    much = smooth(0.1, 0.75, much) * (0.8 + 0.2 * smooth(0.6, 1.6, much))
    k = length / metres * N
    return blur((p - 0.5) * high * much, k * 0.045), blur((p - 0.5) * much, k * 0.03) + 0.5


def grains(s, seed, con, pale, dark):
    """The photographed grain of the red sand without its colour (mean 1), with single pale and dark grains in it."""
    l = luma(s.a)
    l = (l / blur(l, 12)) ** con
    r = np.random.default_rng(seed)
    g, big = r.random((N, N)).astype(np.float32), r.random((N, N)).astype(np.float32)
    l = l * (1 + r.normal(0, 0.075, (N, N)).astype(np.float32))
    return l * np.where(g < pale, 1.35, 1) * np.where(g > 1 - dark, 0.55, 1) * (1 - 0.35 * dilate((big > 0.99985).astype(np.float32), 1))


def laths(seed, count, long, thick, metres, turned=None):
    """Single straight crystals, `long` and `thick` in millimetres, lying in all directions: how much of one is at a place, and its tone."""
    k = 3
    r = np.random.default_rng(seed)
    big = np.zeros((N * k, N * k), np.float32)
    mm = N * k / metres / 1000
    for _ in range(count):
        x, y, a = r.uniform(0, N * k), r.uniform(0, N * k), r.uniform(0, np.pi) if turned is None else r.normal(turned, 0.5)
        l, w = r.uniform(*long) * mm / 2, r.uniform(*thick) * mm / 2
        c, s = np.cos(a), np.sin(a)
        slant = r.uniform(-0.6, 0.6) * w
        p = np.array([(-l + slant, -w), (l + slant, -w), (l - slant, w), (-l - slant, w)])
        p = np.stack([p[:, 0] * c - p[:, 1] * s + x, p[:, 0] * s + p[:, 1] * c + y], -1)
        tone = float(r.uniform(0.55, 1))
        for ox in ([0] + ([-N * k] if x > N * k - l - 2 else []) + ([N * k] if x < l + 2 else [])):
            for oy in ([0] + ([-N * k] if y > N * k - l - 2 else []) + ([N * k] if y < l + 2 else [])):
                cv2.fillPoly(big, [np.round((p + (ox, oy)) * 16).astype(np.int32)], tone, cv2.LINE_AA, 4)
    return cv2.resize(big, (N, N), interpolation=cv2.INTER_AREA)


def rock_under(turn, mirror, seed, metres=1.8, laid=False):
    """The relief and the weathering of the photographed rock without its landmarks, for the rocks that grew from a melt."""
    s = calm(Scan("rock_face_03", 2.7, 2048).cut_out(400 * seed % 2048, 700 * seed % 2048, 1366, 220, seed).copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_AREA)), 1.9, seed)
    s = calm(s.turned(turn, mirror), 2.1, seed + 1)
    if laid:
        s = quilt(s, seed)
    s.metres = metres
    s = relief(s, -(blur(s.h, 70) - s.h.mean()) * 0.6)
    w = even(unshade(s.a, s.ao, 0.45), 50, 0.9)
    l = luma(w)
    return s, blur(l / l.mean(), 1.0)


def grown_rock(name, s, l, parts, grain, seed, mean, weather, note, stretch=(1.0, 1.0), con=1.0, big=None):
    """`parts` are (share, colour, spread, roughness), `grain` the size in millimetres of the grains. Sharp borders, each mineral with a
    gloss of its own; where the weather sat in the photo the grains are dulled."""
    freq = int(round(s.metres * 1000 / grain / 1.15))
    col, rough, kind, border = crystals(freq, seed, parts, 0.75, stretch)
    if big:                                                                    # large grains that came first, with small ones caught in their rims
        share, c, size = big
        f2 = int(round(s.metres * 1000 / size / 1.15))
        c2, r2, k2, b2 = crystals(f2, seed + 7, [(share, c, 0.14, 0.7), (1 - share, (0, 0, 0), 0, 1)], 0.9, stretch)
        on = smooth(0.0, 0.05, b2 - 0.05 + 0.05 * white(N, seed + 9, 1.2)) * (k2 == 0) * (1 - 0.9 * ((kind == len(parts) - 1) & (b2 < 0.2)))
        on = blur(on.astype(np.float32), 0.5)
        col, rough = mix(col, c2, on), mix(rough, r2, on)
        border = np.where(on > 0.5, 1.0, border)
    tiny = white(N, seed + 3, 0.6)
    a = col * (1 + 0.05 * tiny)[..., None]
    a = a * (l ** weather)[..., None]
    dull = smooth(1.0, 0.7, l)
    a = set_mean(contrast(np.maximum(a, 0.004), con), mean)
    edge = np.exp(-border * freq / N * 10)
    s = relief(s, blur((-0.0002 * edge + (rough - rough.mean()) * 0.0007).astype(np.float32), 0.6))
    put_down(name, s, a, note, np.clip(mix(rough, 0.9, 0.25 + 0.5 * dull), 0.3, 0.97))
    return kind


def pinned(a, h, wide=11, deep=0.35):
    """Fills single small black holes in a photograph (where the reconstruction saw nothing) and leaves the long cracks."""
    l = np.log(np.maximum(luma(a), 1e-4))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (wide, wide))
    pad = wide * 2
    b = cv2.morphologyEx(cv2.copyMakeBorder(l, pad, pad, pad, pad, cv2.BORDER_WRAP), cv2.MORPH_CLOSE, k)[pad:-pad, pad:-pad]
    d = b - l
    n, lab, st, _ = cv2.connectedComponentsWithStats((d > deep).astype(np.uint8), connectivity=8)
    ok = (np.maximum(st[:, cv2.CC_STAT_WIDTH], st[:, cv2.CC_STAT_HEIGHT]) < wide * 1.3) & (np.arange(n) > 0)
    m = np.clip(blur(dilate(ok[lab].astype(np.float32), 1), 0.8) * 1.4, 0, 1)
    return a * np.exp(d * m)[..., None], mix(h, blur(h, wide * 0.6), m)


def ends_of_boards(seed, boards, per_row, metres):
    """Where boards end: for every row of the picture one or two joints, no two neighbours alike. Gives for each pixel the number of its
    piece and its distance to the nearest joint in pixels (left or right of it)."""
    r = np.random.default_rng(seed)
    x = np.arange(N, dtype=np.float32)
    who, far = np.zeros((N, N), np.int32), np.zeros((N, N), np.float32)
    last = None
    for b in range(boards):
        for _ in range(60):
            cut = np.sort(r.uniform(0, N, int(r.choice(per_row))))
            gap = np.diff(np.concatenate([cut, cut[:1] + N]))
            if gap.min() < N * 0.3 and len(cut) > 1:
                continue
            if last is None or min(abs((c - q + N / 2) % N - N / 2) for c in cut for q in last) > N * 0.09:
                break
        last = cut
        i = np.searchsorted(cut, x) % len(cut)
        d = np.min([np.abs((x - c + N / 2) % N - N / 2) for c in cut], 0)
        y0, y1 = int(round(b * N / boards)), int(round((b + 1) * N / boards))
        who[y0:y1], far[y0:y1] = (b * 7 + i)[None], d[None]
    return who, far


def closed(s, band=130, seed=3):
    """An older scan whose edges do not meet, closed to a repeat."""
    n = s.a.shape[0]
    k = n - band
    m = s.metres
    o = s.cut_out(0, 0, k, band, seed).copy(lambda v: np.ascontiguousarray(v))
    o = o.copy(lambda v: cv2.resize(v, (N, N), interpolation=cv2.INTER_CUBIC))
    o.metres = m
    return o


def straws(heap, r, count, long, wide, tones, yaw, spread, high, flat=0.12, bend=0.25, sides=6, split=0.2, leaves=0.25):
    """Straw in the round: hollow stalks with their knots, some split open, dry leaf blades between them. Lying in all layers up to `high`."""
    k = count
    at = np.stack([r.uniform(0, heap.w, k), r.uniform(0, heap.h, k), r.uniform(0, 1, k) ** 0.8 * high], -1)
    a = yaw + r.normal(0, spread, k)
    blade = r.random(k) < leaves
    l = r.uniform(*long, k)
    w = r.uniform(*wide, k)
    tone = np.asarray(tones, np.float32)[r.integers(0, len(tones), k)] * r.lognormal(0, 0.16, (k, 1))
    segs = 7
    t = np.linspace(0, 1, segs + 1)
    swing = r.normal(0, bend, k)
    kink = np.where(r.random(k) < 0.2, r.normal(0, 0.6, k), 0)
    b = a[:, None] + swing[:, None] * (t[None] - 0.5) + kink[:, None] * (t[None] > r.uniform(0.25, 0.75, k)[:, None])
    p = r.normal(0, flat, k)[:, None] + r.normal(0, flat * 0.6, k)[:, None] * (t[None] - 0.5)
    step = l[:, None] / segs
    x, y, z = np.cumsum(np.cos(b) * step, 1), np.cumsum(np.sin(b) * step, 1), np.cumsum(np.sin(p) * step, 1)
    P = np.stack([x - x.mean(1, keepdims=True), y - y.mean(1, keepdims=True), z - z.mean(1, keepdims=True)], -1) + at[:, None]
    side = np.stack([-np.sin(b), np.cos(b), 0 * b], -1)
    up = np.stack([0 * b, 0 * b, 0 * b + 1], -1)
    row = t[None, :, None]
    fade = 1 + r.normal(0, 0.18, (k, segs + 1, 1))
    for kind in (0, 1, 2):
        m = blade if kind == 0 else (~blade & (r.random(k) < split) if kind == 1 else None)
        if kind == 1:
            was = m
        if kind == 2:
            m = ~blade & ~was
        if not m.any():
            continue
        ang = np.linspace(-0.2 * np.pi, 1.2 * np.pi, sides) if kind == 2 else np.linspace(1.15 * np.pi, 1.85 * np.pi, 5) if kind == 1 else np.zeros(3)
        ca, sa = np.cos(ang), np.sin(ang)
        if kind == 0:
            ca, sa = np.array([-1.0, 0, 1.0]), np.array([0.18, 0, 0.18])
        ww = w[m] / 2 * (1.0 if kind == 2 else 1.25 if kind == 1 else 1.6)
        taper = (1 - 0.75 * np.clip(t - 0.4, 0, 1) / 0.6)[None, :, None] if kind == 0 else np.ones((1, segs + 1, 1))
        v = P[m][:, :, None] + side[m][:, :, None] * (ca[None, None, :, None] * (ww[:, None, None] * taper)[..., None]) + up[m][:, :, None] * (sa[None, None, :, None] * (ww[:, None, None] * taper)[..., None])
        c = tone[m][:, None, None] * fade[m][:, :, None] * (np.array([1.0, 0.97, 0.88]) if kind == 0 else np.array([0.82, 0.76, 0.62]) if kind == 1 else 1.0)
        c = np.broadcast_to(c, v.shape)
        q = len(ca)
        heap.many(v.reshape(len(v), -1, 3).astype(np.float32), ribbon_faces(segs, q), c.reshape(len(v), -1, 3), 0.2 if kind == 0 else 0.05)


STRAW = [(0.45, 0.335, 0.165), (0.5, 0.39, 0.215), (0.38, 0.27, 0.125), (0.42, 0.345, 0.2), (0.3, 0.205, 0.1), (0.36, 0.33, 0.15)]


def nests(r, per=7, share=0.72, size=(0.05, 0.13)):
    """Where ore sits in a map of 2 m: middle and radius of every nest."""
    out = []
    for j in range(per):
        for i in range(per):
            if r.random() < share:
                out.append(((i + r.uniform(0.15, 0.85)) * 2 / per, (j + r.uniform(0.15, 0.85)) * 2 / per, r.uniform(*size)))
    return out


def chunk(r, a, b, c, rag=0.16):
    """A broken block: a box with its corners pushed about, and one of them cut off."""
    v = np.array([(x, y, z) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)], float) * (1 + r.normal(0, rag, (8, 3)))
    f = [(0, 2, 1), (1, 2, 3), (4, 5, 6), (5, 7, 6), (0, 1, 4), (1, 5, 4), (2, 6, 3), (3, 6, 7), (0, 4, 2), (2, 4, 6), (1, 3, 5), (3, 7, 5)]
    v = np.array(v)[np.array(f)].reshape(-1, 3) * (a, b, c)                       # every face for itself, so that it can have a gloss of its own
    return v.astype(np.float32), np.arange(36, dtype=np.int32).reshape(-1, 3)


def ore_of(name, hp, note, metal=0, tone=None, low=0.0006, least=0.0):
    """Bakes a heap of ore. What lies over the rock (z = 0) is ore, all else is 4 mm below it, so that a shader takes `height > 0` as the place of
    the ore, also in small mips. The thinness of the shapes carries their roughness."""
    hp.add(Shape([(-1, -1, -0.02), (3, -1, -0.02), (3, 3, -0.02), (-1, 3, -0.02)], [(0, 1, 2), (0, 2, 3)], None, (0.2, 0.2, 0.2), 0.8))
    g = hp.draw(N, samples=24, reach=0.03, back=(1, 1, 1))
    in_ = (g["height"] > low).astype(np.float32)
    a = g["albedo"] if tone is None else tone(g["albedo"], in_)
    mean = (a * in_[..., None]).sum((0, 1)) / in_.sum()
    c, w = blur(a * in_[..., None], 3), blur(in_, 3)
    a = np.where(in_[..., None] > 0, a, np.where(w[..., None] > 0.02, c / np.maximum(w, 1e-3)[..., None], mean))
    n = np.where(in_[..., None] > 0, g["normal"], np.array([0, 0, 1], np.float32))
    h = np.where(in_ > 0, np.maximum(g["height"], 0.0008), BARE)
    save(name, 2.0, a, h, np.where(in_ > 0, g["thin"], 0.8), normal=n, ao=np.where(in_ > 0, g["ao"], 1), note=note, centre=False, **(dict(metal=1) if metal else {}))
    print(f"   covers {in_.mean():.2f}, colour {mean.round(3)}")


def crystal(kind, r):
    """Flat faces, each for itself: an octahedron (a diamond as it grows) or a six-sided prism with a point."""
    if kind == "octa":
        p = np.array([(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (0, 0, 1.05), (0, 0, -1.05)], float) * (1 + r.normal(0, 0.07, (6, 1)))
        f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
    else:
        a = np.arange(6) * np.pi / 3
        w = r.uniform(0.75, 1.2, 6)
        ring = np.stack([np.cos(a) * w, np.sin(a) * w], -1)
        tip = r.normal(0, 0.25, 2)
        p = np.concatenate([np.c_[ring * 0.8, np.zeros(6)], np.c_[ring, 0.74 + r.uniform(-0.05, 0.06, 6)], [(tip[0] * 0.4, tip[1] * 0.4, 1.0)]])
        f = [q for i in range(6) for q in ((i, (i + 1) % 6, 6 + (i + 1) % 6), (i, 6 + (i + 1) % 6, 6 + i), (6 + i, 6 + (i + 1) % 6, 12))]
    return p, f


def seat(nest, seed, long=1.5, warp=26):
    """How deep a place lies in a nest of ore: 1 in the middle, 0 on the rim, less outside. The nests are drawn out along the beds and ragged."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    x, y = x + fbm(N, 9, seed, 5, 0.6) * warp, y + fbm(N, 9, seed + 1, 5, 0.6) * warp
    out = np.full((N, N), -9.0, np.float32)
    r = np.random.default_rng(seed)
    for cx, cy, R in nest:
        a = r.normal(0.1, 0.35)
        dx, dy = (x - cx * N / 2 + N / 2) % N - N / 2, (y - cy * N / 2 + N / 2) % N - N / 2
        u, v = dx * np.cos(a) + dy * np.sin(a), dy * np.cos(a) - dx * np.sin(a)
        out = np.maximum(out, 1 - np.hypot(u / long, v * long ** 0.5) / (R * N / 2))
    return out


def seam(seed, per=4, wide=(0.012, 0.05), wave=0.055, gaps=0.35):
    """Ore that runs through the rock in seams along the beds, `per` of them over the 2 m of the map so that every block is crossed: 1 in the
    middle of a seam, 0 on its rim, less outside. They swell, thin out, break off and step where the rock has slipped."""
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N
    slip = np.zeros(N, np.float32)
    r = np.random.default_rng(seed)
    for c in r.uniform(0, 1, 4):                                                  # small faults that start and end within the tile
        d = r.uniform(0.012, 0.035) * r.choice((-1, 1))
        a = (x[0] - c) % 1
        slip += d * (a < 0.31)
    lean = fbm(N, 26, seed + 5, 3) * 0.012
    col = np.clip(((x + lean + y * 0.12) % 1 * N).astype(int), 0, N - 1)
    # the faults lean, so they do not meet across the upper edge: they fade out there
    v = y + fbm(N, 2, seed + 1, 6, 0.5) * wave * 2 + slip[col] * smooth(0.0, 0.12, np.minimum(y, 1 - y))
    f = v * per
    i = np.floor(f).astype(int) % per
    off = r.uniform(-0.22, 0.22, per).astype(np.float32)
    d = np.abs(f - np.floor(f) - 0.5 - off[i]) / per * 2.0                        # metres from the middle of the seam
    fat = wide[0] + (wide[1] - wide[0]) * norm01(fbm(N, 3, seed + 2, 5, 0.55)) ** 1.3
    fat = fat * smooth(-gaps, -gaps + 0.25, fbm(N, 4, seed + 3, 4, 0.5)) + 1e-4
    return np.maximum(1 - d / fat, -3).astype(np.float32)


def thread(freq, seed, freqy=None):
    """Branching lines: 1 on the line, falling to both sides."""
    f = fbm(N, freq, seed, 4, 0.55, freqy=freqy)
    return np.exp(-np.abs(f) / f.std() * 3.2)


def bulge(k, wide):
    """A sheet with this outline whose rim is round and `wide` pixels broad: 0..1."""
    w = np.pad(k.astype(np.uint8), 32, mode="wrap")
    d = cv2.distanceTransform(w, cv2.DIST_L2, 5)[32:-32, 32:-32]
    return np.sqrt(np.clip(1 - (1 - np.clip(d / wide, 0, 1)) ** 2, 0, 1)).astype(np.float32)


def laid_ore(name, k, h, a, ro, metal=0):
    """An ore made as a field of heights: `k` where it is, `h` metres above the rock there."""
    h = np.where(k, np.maximum(h, 0.0009), BARE).astype(np.float32)
    n = normal_of(np.maximum(h, -0.0004), 2.0)
    mean = a[k].mean(0)
    c, w = blur(a * k[..., None], 3), blur(k.astype(np.float32), 3)
    a = np.where(k[..., None], a, np.where(w[..., None] > 0.02, c / np.maximum(w, 1e-3)[..., None], mean))
    ao = np.where(k, occlusion(np.maximum(h, 0), 2.0, 0.03), 1)
    save(name, 2.0, a, h, np.where(k, ro, 0.8), normal=np.where(k[..., None], n, np.array([0, 0, 1], np.float32)), ao=ao, note="own", centre=False, **(dict(metal=1) if metal else {}))
    print(f"   covers {k.mean():.2f}, colour {mean.round(3)}")


def broken(freq, seed, stretch=(1.0, 1.0), lean=1.0):
    """A split face: pieces with straight edges, each at its own height and leaning its own way. Gives the relief 0..1, a number for each piece
    and the distance to the next one."""
    _, _, idd, border, v = cells(N, freq, seed, dx=fbm(N, freq // 2, seed + 1, 3) * 5, dy=fbm(N, freq // 2, seed + 2, 3) * 5, stretch=stretch)
    a, b = (idd * 391.7) % 1 - 0.5, (idd * 7717.3) % 1 - 0.5
    return 0.5 + (idd - 0.5) * 0.7 + (v[..., 0] * a + v[..., 1] * b) * lean, (idd * 1931.9) % 1, border


ALL = {k: v for k, v in globals().items() if callable(v) and getattr(v, "__module__", "") == __name__ and type(v).__name__ == "function" and v.__code__.co_argcount == 0}
if __name__ == "__main__":
    for k in sys.argv[1:] or ALL:
        ALL[k]()
