/**
 * How each look paints a drawing on an icon. A skin gives the colour at a place of the drawing, both 0..1 from the left
 * and from the top: Pixel shows the texels as they are, Voxel makes a small cube of each, Toon shows the picture it
 * has in the land, Real lets them melt into a rough surface.
 */
import type { StyleId } from "../../contract";
import { enlarged } from "../styles/toon";
import { paintedByToon } from "../styles/toon-own";
import { forgetMarks } from "./pour";
import { quietPicture } from "./quiet";
import { bled } from "../tiles/pack";
import { light, SIDE, type Tile } from "../tiles/tile";
import { fbm } from "../noise";

/** Red, green, blue 0..255, how much is there 0..1, own light 0..1. */
export type Spot = [number, number, number, number, number];
export type Skin = (x: number, y: number, out: Spot) => void;

const texel = (c: number): number => (c <= 0 ? 0 : c >= 1 ? SIDE - 1 : Math.floor(c * SIDE));
const there = (t: Tile, i: number): number => t.alpha[i] / 255;

const plain = (t: Tile): Skin => (x, y, out) => {
  const i = texel(y) * SIDE + texel(x);
  out[0] = t.rgb[i * 3]; out[1] = t.rgb[i * 3 + 1]; out[2] = t.rgb[i * 3 + 2]; out[3] = there(t, i); out[4] = t.glow[i] / 255;
};

/** Every texel is the front of a cube. Where the next one lies lower, or is missing, its rim catches the light or falls into shade. */
const cubes = (t: Tile): Skin => {
  const step = (x: number, y: number): number => { const i = Math.max(0, Math.min(SIDE - 1, y)) * SIDE + Math.max(0, Math.min(SIDE - 1, x)); return x < 0 || y < 0 || x >= SIDE || y >= SIDE || t.alpha[i] < 100 ? -1 : Math.round((t.high[i] / 255) * 4); };
  return (x, y, out) => {
    const a = texel(x), b = texel(y), i = b * SIDE + a, fx = x * SIDE - a, fy = y * SIDE - b, own = step(a, b), rim = 0.2;
    const lit = (fy < rim && step(a, b - 1) < own ? 0.26 : 0) + (fx < rim && step(a - 1, b) < own ? 0.13 : 0) - (fy > 1 - rim && step(a, b + 1) < own ? 0.26 : 0) - (fx > 1 - rim && step(a + 1, b) < own ? 0.16 : 0);
    const deep = Math.min(0, own - 2) * 0.05, k = 1 + (lit + deep) * (1 - t.glow[i] / 255);
    for (let c = 0; c < 3; c++) out[c] = Math.min(255, t.rgb[i * 3 + c] * k + (lit > 0 ? 14 : 0));
    out[3] = there(t, i); out[4] = t.glow[i] / 255;
  };
};

const BIG = 64;
const brushed = (t: Tile, own: Uint8Array | null = null): Skin => {
  const p = own ?? enlarged(t, BIG, false);
  return (x, y, out) => {
    const px = Math.max(0, Math.min(BIG - 1.001, x * BIG - 0.5)), py = Math.max(0, Math.min(BIG - 1.001, y * BIG - 0.5)), a = Math.floor(px), b = Math.floor(py), fx = px - a, fy = py - b, n = [0, 0, 0, 0];
    for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) for (let c = 0, i = ((b + dy) * BIG + a + dx) * 4; c < 4; c++) n[c] += p[i + c] * w;
    out[0] = n[0]; out[1] = n[1]; out[2] = n[2]; out[3] = Math.min(1, n[3] / 128); out[4] = Math.max(0, (n[3] - 132) / 123);
  };
};

/** The texels run into each other, lie high and low, and carry a fine grain. A rim is cut smooth, as Toon cuts it. */
const rough = (t: Tile): Skin => {
  const cut = t.alpha.some((a) => a < 250) ? brushed(t) : null, shape: Spot = [0, 0, 0, 0, 0];
  const rgb = bled(t), at = (x: number, y: number, c: number): number => {
    const px = Math.max(0, Math.min(SIDE - 1.001, x * SIDE - 0.5)), py = Math.max(0, Math.min(SIDE - 1.001, y * SIDE - 0.5)), a = Math.floor(px), b = Math.floor(py);
    const s = (f: number): number => f * f * (3 - 2 * f), fx = s(px - a), fy = s(py - b), v = (i: number): number => (c < 4 ? rgb[i * 4 + c] : c === 4 ? t.glow[i] : t.high[i]), i = b * SIDE + a;
    return (v(i) * (1 - fx) + v(i + 1) * fx) * (1 - fy) + (v(i + SIDE) * (1 - fx) + v(i + SIDE + 1) * fx) * fy;
  };
  return (x, y, out) => {
    const e = 0.45 / SIDE, rise = (at(x - e, y, 5) - at(x + e, y, 5)) * 0.5 + (at(x, y - e, 5) - at(x, y + e, 5)), grain = fbm(x * 22, y * 22, 22, 22, 7, 3), glow = at(x, y, 4) / 255;
    const k = 1 + (Math.max(-0.3, Math.min(0.3, -rise / 420)) + (grain - 0.5) * 0.34) * (1 - glow);
    for (let c = 0; c < 3; c++) out[c] = Math.min(255, at(x, y, c) * k);
    if (cut) cut(x, y, shape);
    out[3] = cut ? shape[3] : 1; out[4] = glow;
  };
};

const SKINS: Record<StyleId, (t: Tile, name: string) => Skin> = { pixel: plain, voxel: cubes, toon: (t, name) => brushed(t, quietPicture(name, BIG) ?? paintedByToon(name, BIG)), real: rough };
const made = new Map<string, Skin>();
/** Kept between two pictures: a furnace and a slab wear drawings that many others wear too. */
export function skinOf(style: StyleId, name: string, tile: () => Tile): Skin {
  const key = `${style}/${name}`; let s = made.get(key);
  if (!s) made.set(key, (s = SKINS[style](tile(), name)));
  return s;
}
export const forgetSkins = (): void => { made.clear(); forgetMarks(); };
/** The middle tone of a drawing, for whatever is painted behind it. */
export function toneOf(t: Tile): [number, number, number] {
  let n = 0; const sum = [0, 0, 0];
  for (let i = 0; i < SIDE * SIDE; i++) if (t.alpha[i] > 100 && light({ r: t.rgb[i * 3], g: t.rgb[i * 3 + 1], b: t.rgb[i * 3 + 2] }) > 20) { n++; for (let c = 0; c < 3; c++) sum[c] += t.rgb[i * 3 + c]; }
  return n ? [sum[0] / n, sum[1] / n, sum[2] / n] : [128, 128, 128];
}
