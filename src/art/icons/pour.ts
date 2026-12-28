/**
 * Toon: the enamel of the land on an icon, worked out without a graphics card: the same pours, marks and inlays as on the
 * block one holds (src/render/styles/toon/carried.ts). At the size of a picture its tones stand further apart and its lines
 * are wider, or 40 pixels would show one flat colour.
 */
import { FIELD_REACH, LIP, NOISE_LAYER, PATTERN_SPAN, SET, layerOf, paintMarkLayer } from "../../render/styles/toon/marks";
import { BRASS, LOAM, PALE, POURS, RUST, SLATE, type Pour } from "../../render/styles/toon/pours";
import { quiet } from "./quiet";
import type { Skin } from "./skins";

type C3 = readonly [number, number, number];
const SIZE = 256, REACH = PATTERN_SPAN * FIELD_REACH;
/** Which of the 4 by 4 blocks of a pattern is worn, as in carried.ts. How far its tones stand apart, and how much wider a line is than in the land, in blocks. */
const PIECE = [2, 2] as const, FLECKS = [2, 3] as const, SPREAD = 1.5, BOLD = 0.012, LEVEL = 1.25;
const hex = (h: string): C3 => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a: C3, b: C3, k: number): C3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
/** Between deep (0), middle (1) and light (2), and a little beyond. */
const paint = (p: { light: C3; mid: C3; deep: C3 }, level: number): C3 => { const c = mix(mix(p.deep, p.mid, clamp(level)), p.light, clamp(level - 1)), k = 1 + clamp(level - 2) * 0.14 + Math.max(-1, Math.min(0, level)) * 0.3; return [c[0] * k, c[1] * k, c[2] * k]; };
const steps = (p: Pour) => ({ light: hex(p.light), mid: hex(p.mid), deep: hex(p.deep) });
const EARTH = [LOAM, SLATE, RUST, PALE].map((p) => paint(steps(p), LEVEL));

const layers = new Map<number, Uint8Array>();
const layerFor = (n: number): Uint8Array => { let l = layers.get(n); if (!l) layers.set(n, (l = paintMarkLayer(SIZE, n))); return l; };
export const forgetMarks = (): void => layers.clear();

/** `flat`: a top or an underside. Null for a drawing that is no pour, or one without marks (quiet.ts). */
export function pourSkin(name: string, flat: boolean): Skin | null {
  const own = POURS[name]; if (!own || quiet(name)) return null;
  const pour: Pour = flat ? { ...own, ...own.flat } : own, layer = layerOf(pour.mark ?? "plain"), marks = layer === NOISE_LAYER ? null : layerFor(layer);
  const p = steps(pour), accent = hex(pour.accent ?? pour.light), crystal = layer >= SET[0] && layer <= SET[1], sod = pour.mark === "sod", glow = pour.glow ?? 0, piece = pour.mark === "speckle" ? FLECKS : PIECE, brass = hex(BRASS.mid);
  /** How deep a place lies in one of the four fields, in blocks. */
  const field = (x: number, y: number, ch: number): number => {
    const u = ((x + piece[0]) / PATTERN_SPAN) * SIZE - 0.5, v = ((y + piece[1]) / PATTERN_SPAN) * SIZE - 0.5, a = Math.floor(u), b = Math.floor(v), fx = u - a, fy = v - b;
    const at = (i: number, j: number): number => marks![(((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE)) * 4 + ch];
    return (((at(a, b) * (1 - fx) + at(a + 1, b) * fx) * (1 - fy) + (at(a, b + 1) * (1 - fx) + at(a + 1, b + 1) * fx) * fy) / 255 - 0.5) * 2 * REACH;
  };
  const soft = (d: number): number => clamp(d / 0.02 + 0.5);
  return (x, y, out) => {
    // Rows of a picture run down, those of a pattern up.
    const v = 1 - y, f = marks ? [0, 1, 2, 3].map((ch) => field(x, v, ch)) : [-1, -1, -1, -1], dark = soft(f[0]), pale = soft(f[1]), inlay = soft(f[2]), line = soft(f[3] + BOLD);
    const bare = pour.mark === "loam" || (sod && v < LIP);
    let c: C3;
    if (bare) c = mix(mix(mix(EARTH[0], EARTH[1], dark), EARTH[2], pale), EARTH[3], Math.max(inlay, soft(f[3])));
    else {
      c = paint(p, LEVEL + (pale - dark) * (sod ? 0.62 : 0.42) * SPREAD);
      c = mix(c, crystal ? mix([accent[0] * 0.8, accent[1] * 0.8, accent[2] * 0.8], [Math.min(255, accent[0] * 1.25), Math.min(255, accent[1] * 1.25), Math.min(255, accent[2] * 1.25)], pale) : accent, inlay);
      const bezel = crystal ? (soft(f[2] + 0.045) - inlay) * 0.75 : 0;
      c = mix(c, [c[0] * 0.3, c[1] * 0.3, c[2] * 0.34], bezel);
      c = mix(c, [c[0] * 0.5, c[1] * 0.55, c[2] * 0.6], line * 0.85);
    }
    if (sod) c = mix(c, brass, soft(0.02 - Math.abs(v - LIP)));
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = 1; out[4] = crystal ? glow * inlay : glow;
  };
}
