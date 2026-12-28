/**
 * The one drawing model behind all four styles. A painter describes a surface at a point as a `Dab`: which material,
 * how light or dark, how high, how much it glows. Each style then turns the same dabs into its own kind of texture,
 * so a block keeps its identity when the player switches styles.
 */
import { clamp, smooth } from "./noise";

export type Family = "earth" | "sand" | "rock" | "wood" | "leaf" | "plant" | "seam" | "glass" | "cloth" | "metal" | "liquid";

/** One physical material inside a surface: a tone ramp plus how it reflects light. */
export interface Ink {
  /** sRGB hex, darkest to lightest. */
  tones: readonly [string, string, string, string];
  accent: string;
  family: Family;
  rough: number; metal: number; relief: number;   // 0..1
}

/** One painted point. Painters fill it; nothing else is returned, because this runs for millions of texels. */
export interface Dab {
  ink: number;      // index into the surface's inks
  tone: number;     // 0..1 along the ink's ramp
  accent: number;   // 0..1 share of the ink's accent color
  height: number;   // 0..1
  glow: number;     // 0..1 share of the block's emitted light
  alpha: number;    // coverage for cutouts, opacity for glass
  rough: number;    // offset added to the ink's roughness
}
export const newDab = (): Dab => ({ ink: 0, tone: 0.5, accent: 0, height: 0.5, glow: 0, alpha: 1, rough: 0 });
export function resetDab(d: Dab): void {
  d.ink = 0; d.tone = 0.5; d.accent = 0; d.height = 0.5; d.glow = 0; d.alpha = 1; d.rough = 0;
}

/** What the painter should know about the target: coarse styles need thicker lines and no fine grain. */
export interface Brush {
  /** Thinnest feature worth drawing, in tiles. One texel for pixel and voxel. */
  min: number;
  /** Softness of edges, in tiles. */
  soft: number;
  /** True when fine marks (fibres, pits, veins) should be drawn. */
  fine: boolean;
  /** Tile period in blocks: 1 or 2. */
  span: number;
}
/** u runs right, v runs up, both in blocks: 0..span. */
export type Painter = (d: Dab, u: number, v: number, b: Brush) => void;

/** 1 on a line of the given width, 0 away from it. `min` is the thinnest line the style can show. */
export function line(dist: number, width: number, min = 0, soft = 0): number {
  const half = (width > min ? width : min) * 0.5;
  return 1 - smooth(half - soft, half + soft + 1e-6, dist < 0 ? -dist : dist);
}
/** 1 where dist is negative, that is inside a shape. */
export const inside = (dist: number, soft = 0) => 1 - smooth(-soft, soft + 1e-6, dist);
export const addTone = (d: Dab, x: number) => { d.tone = clamp(d.tone + x); };
