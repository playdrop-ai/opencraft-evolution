"""Stand-in photo materials for working on the shapes of the ground before (and beside) the real set of tools/materials.
Reads the scans in the folder that PHOTOS names, one folder a set, writes small pictures to captures/standin, which is never committed:
  <name>-c.jpg colour (sRGB, mean albedo set to the measured one), <name>-n.png normal x, y and height, <name>-r.jpg roughness, occlusion
Run: PHOTOS=<folder> python3 -I tools/ground/standin.py [names]"""
import json, os, sys
import numpy as np, cv2
SETS = os.environ.get("PHOTOS", "photos")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../captures/standin")
N = 1024
cv2.setNumThreads(4)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)
srgb = lambda c: (lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055))(np.clip(c, 0, 1)).astype(np.float32)
lum = lambda c: c @ np.array([0.2126, 0.7152, 0.0722], np.float32)

def read(set_, kind, grey=False):
    d = os.path.join(SETS, set_)
    names = {"c": ["Diffuse.jpg", f"{set_}_2K-JPG_Color.jpg"], "n": ["nor_gl.jpg", f"{set_}_2K-JPG_NormalGL.jpg"], "r": ["Rough.jpg", f"{set_}_2K-JPG_Roughness.jpg"],
             "a": ["AO.jpg", f"{set_}_2K-JPG_AmbientOcclusion.jpg"], "h": ["Displacement.jpg", f"{set_}_2K-JPG_Displacement.jpg"]}[kind]
    for f in names:
        p = os.path.join(d, f)
        if os.path.exists(p):
            a = cv2.imread(p, cv2.IMREAD_GRAYSCALE if grey else cv2.IMREAD_COLOR)
            if not grey: a = a[..., ::-1]
            if a.shape[0] != a.shape[1]:
                k = min(a.shape[:2]); a = a[:k, :k] if a.shape[0] < a.shape[1] else np.concatenate([a, a[:, ::1]], 1)[:a.shape[0], :a.shape[0]]
            return cv2.resize(a, (N, N), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return None

# name: set, metres a map spans, depth of its relief in metres, mean albedo (linear), colour kept, slow light taken out
LAYERS = {
    "grass": ("Grass004", 1.6, 0.05, (0.070, 0.092, 0.030), 0.9, 0.5), "under": ("leafy_grass", 2.0, 0.03, (0.098, 0.088, 0.045), 0.9, 0.7),
    "dirt": ("brown_mud_dry", 1.3, 0.05, (0.118, 0.083, 0.055), 0.95, 0.6), "coarse": ("dry_ground_rocks", 4.0, 0.12, (0.16, 0.117, 0.08), 0.8, 0.5),
    "floor": ("forest_ground_04", 3.15, 0.08, (0.085, 0.066, 0.047), 0.9, 0.5), "sand": ("sand_01", 1.5, 0.03, (0.36, 0.29, 0.205), 0.8, 0.7),
    "gravel": ("ganges_river_pebbles", 2.16, 0.07, (0.19, 0.175, 0.155), 0.8, 0.5), "snow": ("snow_02", 2.0, 0.05, (0.8, 0.82, 0.85), 0.5, 0.8),
    "rock": ("rock_face_03", 2.7, 0.25, (0.185, 0.178, 0.168), 0.32, 0.45), "pale": ("rock_boulder_dry", 1.8, 0.14, (0.40, 0.37, 0.32), 0.7, 0.4),
    "mossy": ("mossy_rock", 3.0, 0.15, (0.105, 0.112, 0.062), 0.85, 0.4), "sandstone": ("sandstone_cracks", 2.0, 0.06, (0.40, 0.27, 0.17), 0.85, 0.5),
    "bark_oak": ("Bark001", 1.2, 0.07, (0.135, 0.115, 0.092), 0.9, 0.5), "bark_spruce": ("pine_bark", 2.0, 0.07, (0.115, 0.078, 0.055), 0.8, 0.5),
    "planks_oak": ("weathered_brown_planks", 1.8, 0.02, (0.17, 0.115, 0.075), 0.9, 0.3), "planks_birch": ("raw_plank_wall", 1.87, 0.02, (0.36, 0.26, 0.16), 0.8, 0.3), "planks_spruce": ("dark_wooden_planks", 2.0, 0.02, (0.085, 0.066, 0.052), 0.9, 0.3),
    "cobble": ("cobblestone_floor_04", 1.5, 0.08, (0.19, 0.18, 0.155), 0.8, 0.4), "stone_brick": ("stone_brick_wall_001", 2.5, 0.06, (0.17, 0.16, 0.145), 0.5, 0.4), "brick": ("medieval_red_brick", 2.0, 0.03, (0.21, 0.105, 0.075), 0.85, 0.4),
    "thatch": ("thatch_roof_angled", 1.0, 0.05, (0.24, 0.18, 0.10), 1.0, 0.4),
}

def wrap_blur(a, s):
    k = int(s * 3); p = cv2.copyMakeBorder(a, k, k, k, k, cv2.BORDER_WRAP); return cv2.GaussianBlur(p, (0, 0), s)[k:-k, k:-k]

def make(name):
    set_, metres, depth, mean, sat, even = LAYERS[name]
    c = lin(read(set_, "c")); n = read(set_, "n"); r = read(set_, "r", True); ao = read(set_, "a", True); h = read(set_, "h", True)
    if ao is None: ao = np.clip(1 - np.clip(wrap_blur(h, 12) - h, 0, 1) * 3.2, 0.25, 1)
    l = lum(c); slow = wrap_blur(l, 110); c = c * ((slow.mean() / np.maximum(slow, 1e-4)) ** even)[..., None]
    c = c / np.maximum(ao, 0.4)[..., None] ** 0.35
    l = lum(c)[..., None]; c = np.clip(l + (c - l) * sat, 0.002, None)
    if name == "thatch": c = l * np.array([1.25, 0.95, 0.55]) ** 0.9
    c = c * (np.array(mean, np.float32) / c.reshape(-1, 3).mean(0))
    lo, hi = np.percentile(h, [0.5, 99.5]); h = np.clip((h - lo) / max(hi - lo, 1e-4), 0, 1)
    cv2.imwrite(f"{OUT}/{name}-c.jpg", (srgb(c) * 255 + 0.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90])
    cv2.imwrite(f"{OUT}/{name}-n.png", (np.dstack([h, n[..., 1], n[..., 0]]) * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_PNG_COMPRESSION, 3])
    cv2.imwrite(f"{OUT}/{name}-r.jpg", (np.dstack([ao * 0, ao, r]) * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90])
    print(name, "contrast", round(float(lum(c).std() / lum(c).mean()), 2), "rough", round(float(r.mean()), 2), flush=True)

def birch():
    """White bark is ours: the relief of the oak scan pressed flat, with the dark scars that run round the stem."""
    g = np.random.default_rng(5); c = cv2.imread(f"{OUT}/bark_oak-c.jpg")[..., ::-1].astype(np.float32) / 255; n = cv2.imread(f"{OUT}/bark_oak-n.png")[..., ::-1].astype(np.float32) / 255
    scars = np.zeros((N, N), np.float32)
    for _ in range(170):
        x, y, w, t = g.integers(N), g.integers(N), int(g.gamma(2.2, 24)) + 12, g.integers(1, 4)
        for ox in (-N, 0, N): cv2.ellipse(scars, (int(x + ox), int(y)), (w, int(t)), float(g.normal(0, 3)), 0, 360, 1.0, -1)
    for _ in range(5):
        x, y, s = g.integers(N), g.integers(N), int(g.integers(26, 60))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N): cv2.ellipse(scars, (int(x + ox), int(y + oy)), (int(s * 1.5), int(s * 0.7)), 0, 0, 360, 1.0, -1)
    noise = wrap_blur(g.standard_normal((N, N)).astype(np.float32), 3); noise /= noise.std(); wide = wrap_blur(g.standard_normal((N, N)).astype(np.float32), 60); wide /= wide.std()
    scars = np.clip(wrap_blur(scars, 1.6) + noise * 0.12 * (wrap_blur(scars, 6) > 0.05), 0, 1); l = lum(lin(c)); l = l / l.mean()
    base = (np.array([0.47, 0.44, 0.39]) * (0.82 + 0.18 * np.clip(l, 0, 1.6))[..., None] * (1 + wide * 0.07 + noise * 0.03)[..., None]).astype(np.float32); dark = np.array([0.045, 0.038, 0.033], np.float32)
    k = np.clip(scars * 0.92, 0, 1)[..., None]; c = base * (1 - k) + dark * k; c = c * (np.array([0.4, 0.375, 0.335]) / c.reshape(-1, 3).mean(0))
    h = np.clip(n[..., 2] * 0.35 + 0.5 - scars * 0.3, 0, 1); gx = (np.roll(scars, -1, 1) - np.roll(scars, 1, 1)); gy = (np.roll(scars, -1, 0) - np.roll(scars, 1, 0))
    nx = np.clip((n[..., 0] - 0.5) * 0.3 + 0.5 + gx * 0.25, 0, 1); ny = np.clip((n[..., 1] - 0.5) * 0.3 + 0.5 - gy * 0.25, 0, 1)
    cv2.imwrite(f"{OUT}/bark_birch-c.jpg", (srgb(c) * 255 + 0.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90]); cv2.imwrite(f"{OUT}/bark_birch-n.png", (np.dstack([h, ny, nx]) * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_PNG_COMPRESSION, 3])
    cv2.imwrite(f"{OUT}/bark_birch-r.jpg", (np.dstack([h * 0, 1 - scars * 0.35, 0.62 + scars * 0.3]) * 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 90]); print("bark_birch")

def rings():
    """The sawn end of a log, one block wide: rings, a few radial cracks, bark at the rim."""
    g = np.random.default_rng(9); y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N - 0.5
    wob = wrap_blur(g.standard_normal((N, N)).astype(np.float32), 40); wob /= wob.std(); a = np.arctan2(y, x); r = np.hypot(x + 0.03, y - 0.02) + wob * 0.006 + 0.006 * np.sin(a * 3 + 1) + 0.004 * np.sin(a * 7)
    t = r * 46 + wob * 0.4; f = t - np.floor(t); ring = np.clip((f - 0.55) / 0.4, 0, 1) * (f < 0.96); tone = np.random.default_rng(2).normal(1, 0.09, 80)[np.clip(np.floor(t).astype(int), 0, 79)].astype(np.float32)
    fine = wrap_blur(g.standard_normal((N, N)).astype(np.float32), 1.2); fine /= fine.std(); crack = np.zeros((N, N), np.float32)
    for _ in range(9):
        b, l0, l1 = g.uniform(0, 6.283), g.uniform(0, 0.12), g.uniform(0.2, 0.47); d = np.abs(np.angle(np.exp(1j * (a - b - wob * 0.03)))) * np.hypot(x, y); crack = np.maximum(crack, np.clip(1 - d / (0.0035 * np.clip((l1 - np.hypot(x, y)) / l1, 0, 1) + 1e-4), 0, 1) * (np.hypot(x, y) > l0))
    c = np.array([0.30, 0.205, 0.125], np.float32) * ((1 - ring * 0.42) * tone * (1 + fine * 0.05) * (1 - crack * 0.85) * (1 - np.clip((r - 0.36) / 0.1, 0, 1) * 0.25))[..., None]
    h = np.clip(0.7 - ring * 0.12 - crack * 0.6 + fine * 0.03, 0, 1); h2 = wrap_blur(h.astype(np.float32), 1.0); nx = 0.5 - (np.roll(h2, -1, 1) - np.roll(h2, 1, 1)) * 2.2; ny = 0.5 + (np.roll(h2, -1, 0) - np.roll(h2, 1, 0)) * 2.2
    cv2.imwrite(f"{OUT}/log_end-c.jpg", (srgb(c) * 255 + 0.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90]); cv2.imwrite(f"{OUT}/log_end-n.png", (np.clip(np.dstack([h, ny, nx]), 0, 1) * 255 + 0.5).astype(np.uint8)); cv2.imwrite(f"{OUT}/log_end-r.jpg", (np.dstack([h * 0, 1 - crack * 0.7, 0.75 + h * 0]) * 255).astype(np.uint8)); print("log_end")

if __name__ == "__main__":
    for k in sys.argv[1:] or LAYERS: make(k) if k in LAYERS else globals()[k]()
    if not sys.argv[1:]: birch(); rings()
