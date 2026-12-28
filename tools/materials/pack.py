"""Packs the finished maps for the game: python3 -I pack.py [names]   (all without names)

Into public/stuff/<1024|512>/ go two WebP pictures a layer:
  <name>.c.webp   colour, sRGB
  <name>.s.webp   four grey fields in one picture of twice the size, because WebP keeps grey at full sharpness and colour at half:
                  normal x (right) | normal y (up)
                  height or coverage | roughness (cards: light that comes through), occlusion, both at half size, the rest empty
WebP smears a little across every border, and a tile would show that as a fine line at each of its edges. So a rim of RIM pixels lies around
each field (RIM / 2 around the small ones): the tile carried on, on cards the edge drawn out. The loader cuts it off (`trim` in stuff-work.ts).
and src/render/styles/real/stuff-table.ts gets the numbers of all layers. A name keeps its layer: the order is that of LAYERS and CARDS."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json
import numpy as np
import cv2
from PIL import Image
from lib import *

ROOT = os.path.join(HERE, "..", "..")
OUT = os.path.join(ROOT, "public", "stuff")
TABLE = os.path.join(ROOT, "src", "render", "styles", "real", "stuff-table.ts")
# quality of the colour and of the grey picture; most layers do with the middle one
MIDDLE = (78, 52)
RIM = 8                 # the same number stands in stuff-work.ts
# how much the colour and the grey picture of each size give up of that: all textures and models a desktop loads have to fit into 30 MB
LESS = {1024: (7, 21), 512: (4, 4)}
QUALITY = json.load(open(os.path.join(HERE, "quality.json"))) if os.path.isfile(os.path.join(HERE, "quality.json")) else {}
ORDER = json.load(open(os.path.join(HERE, "layers.json")))


def byte(a):
    return np.clip(np.asarray(a, np.float32) * 255 + 0.5, 0, 255).astype(np.uint8)


def shrink(a, n):
    return a if a.shape[0] == n else cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA)


def rimmed(a, rim, card):
    return np.pad(a, [(rim, rim), (rim, rim)] + [(0, 0)] * (a.ndim - 2), mode="edge" if card else "wrap")


def grey(nx, ny, h, rough, ao, n, card):
    w, k = n + 2 * RIM, n // 2 + RIM
    f = np.full((2 * w, 2 * w), 0.5, np.float32)
    f[:w, :w], f[:w, w:], f[w:, :w] = rimmed(nx * 0.5 + 0.5, RIM, card), rimmed(ny * 0.5 + 0.5, RIM, card), rimmed(h, RIM, card)
    f[w:w + k, w:w + k], f[w:w + k, w + k:] = rimmed(shrink(rough, n // 2), RIM // 2, card), rimmed(shrink(ao, n // 2), RIM // 2, card)
    return byte(f)


def write(im, path, q):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(im).save(path, "WEBP", quality=q, method=6)
    return os.path.getsize(path)


def one(name, card):
    d = os.path.join(WORK, "cards" if card else "maps", name)
    m = {k: v.astype(np.float32) for k, v in np.load(os.path.join(d, "maps.npz")).items()}
    meta = json.load(open(os.path.join(d, "meta.json")))
    nz = np.maximum(m["normal"][..., 2], 0.05)
    sx, sy = m["normal"][..., 0] / nz, m["normal"][..., 1] / nz
    if card:
        h, r = m["alpha"], m["thin"]
    else:
        lo, hi = np.percentile(m["height"], [0.05, 99.95])
        h, r = np.clip((m["height"] - lo) / max(hi - lo, 1e-6), 0, 1), m["rough"]
        meta["low"], meta["high"] = float(lo), float(hi)
    qc, qs = QUALITY.get(name, MIDDLE)
    size = {}
    for n in (1024, 512):
        a = shrink(m["albedo"], n)
        x, y = shrink(sx, n), shrink(sy, n)
        l = np.sqrt(1 + x * x + y * y)
        lc, ls = LESS[n]
        s = write(byte(to_srgb(rimmed(a, RIM, card))), os.path.join(OUT, str(n), name + ".c.webp"), qc - lc)
        s += write(grey(x / l, y / l, shrink(h, n), r, m["ao"], n, card), os.path.join(OUT, str(n), name + ".s.webp"), qs - ls)
        size[n] = s
    return meta, size


def ts(v):
    return json.dumps(v, separators=(", ", ": "))


def table():
    """Written from the notes beside the maps, for every layer whose pictures are there."""
    out = ["/** Written by tools/materials/pack.py. Do not change by hand. */", "",
           "export interface TileFacts {", "  /** Layer in both arrays. */", "  layer: number;", "  /** Metres one repeat of the map spans. */", "  metres: number;",
           "  /** Metres between height 0 and height 1. */", "  depth: number;", "  /** The height, 0..1, that lies on the face of a block: half of the surface is above it. */", "  zero: number;",
           "  /** Mean colour in linear light. */", "  mean: readonly [number, number, number];", "  rough: number;",
           "  /** Boards or courses in a metre. A cut-out of the map has to begin at a multiple of 1 / rows metres down the picture, so that joints meet the edges of blocks. */", "  rows?: number;",
           "  /** The same along the courses: bricks repeat their bond every so many metres. */", "  bond?: number;",
           "  /** 1 for bare metal. */", "  metal?: number;", "  /** Has an up and a down and must not be turned: bark, courses, layers of rock. */", "  upright?: boolean;", "}", "",
           "export interface CardCell {", "  /** u0, v0, u1, v1 in the sheet, v from the top as in the picture. */", "  uv: readonly [number, number, number, number];",
           "  /** Width and height in metres. */", "  size: readonly [number, number];", "  /** Where the stem holds on: share of the width from the left and of the height from the bottom. */", "  anchor: readonly [number, number];", "}",
           "export interface CardFacts { layer: number; cells: readonly CardCell[]; mean: readonly [number, number, number]; rough: number; /** Covered share of the sheet. */ cover: number }", ""]
    have = lambda n: os.path.isfile(os.path.join(OUT, "1024", n + ".s.webp"))
    names = [n for n in ORDER["tiles"] if have(n)]
    out.append("export const TILES = {")
    for i, n in enumerate(names):
        m = json.load(open(os.path.join(HERE, "facts", n + ".json")))
        f = dict(layer=i, metres=round(m["metres"], 8), depth=round(m["high"] - m["low"], 5), zero=round(-m["low"] / max(m["high"] - m["low"], 1e-6), 3), mean=m["mean"], rough=m["rough"])
        for k in ("rows", "bond", "metal", "upright"):
            if m.get(k):
                f[k] = m[k]
        out.append(f"  {n}: {{ " + ", ".join(f"{k}: {ts(v)}" for k, v in f.items()) + " },")
    out += ["} as const satisfies Record<string, TileFacts>;", "", "export const CARDS = {"]
    for i, n in enumerate([n for n in ORDER["cards"] if have(n)]):
        m = json.load(open(os.path.join(HERE, "facts", n + ".json")))
        cells = ", ".join(f"{{ uv: {ts([round(v, 5) for v in c['uv']])}, size: {ts(c['size'])}, anchor: {ts(c['anchor'])} }}" for c in m["cells"])
        out.append(f"  {n}: {{ layer: {i}, mean: {ts(m['mean'])}, rough: {m['rough']}, cover: {m['cover']}, cells: [{cells}] }},")
    out += ["} as const satisfies Record<string, CardFacts>;", "", "export type TileName = keyof typeof TILES;", "export type CardName = keyof typeof CARDS;", ""]
    open(TABLE, "w").write("\n".join(out))


if __name__ == "__main__":
    want = sys.argv[1:]
    os.makedirs(os.path.join(HERE, "facts"), exist_ok=True)
    for card, names in ((False, ORDER["tiles"]), (True, ORDER["cards"])):
        for n in names:
            if (want and n not in want) or not os.path.isfile(os.path.join(WORK, "cards" if card else "maps", n, "maps.npz")):
                continue
            meta, size = one(n, card)
            json.dump(meta, open(os.path.join(HERE, "facts", n + ".json"), "w"), indent=1)
            print(f"{n}: {size[1024] // 1024} KB, for phones {size[512] // 1024} KB", flush=True)
    table()
    for n in ("1024", "512"):
        d = os.path.join(OUT, n)
        print(n, f"{sum(os.path.getsize(os.path.join(d, f)) for f in os.listdir(d)) / 1e6:.2f} MB in {len(os.listdir(d))} files")
