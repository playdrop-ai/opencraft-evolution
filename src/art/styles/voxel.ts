/**
 * Voxel: every texel of a drawing is a little cube, 16 x 16 to a face. The drawing gives its colour and its height; here
 * each cube gets a hair of its own tone, one of five heights, and the difference to its four neighbours.
 */
import { voxelLeaves } from "./voxel-leaves";
import { voxelFitting } from "./voxel-props";
import { LAND_NAMES } from "../layers";
import type { ArrayMap } from "../maps";
import { chain, shrinkColor, shrinkData } from "../mips";
import { rnd } from "../noise";
import { BLOCKS, type BlockDef } from "../../content/blocks";
import { facesOf, VARIANTS } from "../shown";
import { tileOf } from "../tiles";
import { bled, cutNames } from "../tiles/pack";
import { SIDE } from "../tiles/tile";

export const VOXEL_TEXELS = SIDE;
export const VOXEL_STEPS = 4;

/** color: sRGB, alpha coverage. relief: height, rough, glow, metal. steps: neighbour height at the left, right, upper and lower side (128 level). */
export interface VoxelFace { color: Uint8Array; relief: Uint8Array; steps: Uint8Array }
export type VoxelArt = Record<"color" | "relief" | "steps", ArrayMap>;

const ROUGH: Readonly<Record<BlockDef["family"], number>> = { earth: 0.95, sand: 0.92, rock: 0.84, wood: 0.72, leaf: 0.66, plant: 0.7, seam: 0.8, glass: 0.12, cloth: 0.96, metal: 0.38, liquid: 0.2 };
/** Drawings that are smoother than the rest of their family, and those that shine like metal. */
const SMOOTH: Readonly<Record<string, number>> = { ice: 0.18, obsidian: 0.22, glow_crystal: 0.2, snow: 0.8, clay: 0.75, amber_glass: 0.12, mud: 0.6, diamond_block: 0.2, coal_block: 0.55 };
const METAL = /^(iron|(iron|gold|copper)_block|iron_bars)$/, VEIN = /^(iron|copper|gold)_ore$/;

let families: Map<string, BlockDef["family"]> | null = null;
/** Family of the block that shows a drawing. */
export function familyOf(name: string): BlockDef["family"] {
  if (!families) { families = new Map(); for (const b of BLOCKS) if (b.id) for (let v = 0; v < VARIANTS; v++) for (const s of facesOf(b, v)) if (!families.has(s.tile)) families.set(s.tile, b.family); }
  return families.get(name) ?? "wood";
}

// A few adjacent cubes make a tuft or a clod. Larger shapes keep their readable
// stair steps after the individual cubes are too small to resolve. Only the tops
// reach the face of the gameplay block. Each other step cuts farther into it.
const SOIL = new Set(["grass_top", "grass_side", "litter_top", "litter_side", "dirt", "coarse_dirt", "mud"]);
const STRATA = new Set(["stone", "granite", "diorite", "andesite", "dark_stone", "limestone"]);

function terrace(x: number, y: number, level: number, isSoil: boolean): number {
  const patch = rnd(x >> 1, y >> (isSoil ? 1 : 0), isSoil ? 961 : 128);
  const ledge = isSoil ? (patch > 0.7 ? 1 : patch < 0.14 ? -1 : 0) : (patch > 0.82 ? 1 : 0);
  return Math.max(0, Math.min(VOXEL_STEPS, level + ledge + (isSoil && level === 2 && patch > 0.4 ? 1 : 0)));
}

export function voxelFace(name: string, card: boolean): VoxelFace {
  const fitting = voxelFitting(name), t = fitting?.tile ?? voxelLeaves(name) ?? tileOf(name, 0), n = SIDE * SIDE, color = bled(t), relief = new Uint8Array(n * 4), steps = new Uint8Array(n * 4), level = new Float32Array(n);
  const soil = SOIL.has(name), roughRock = STRATA.has(name);
  const rough = SMOOTH[name] ?? ROUGH[familyOf(name)], leaf = familyOf(name) === "leaf", calm = /^(sand|red_sand|snow|clay|ice)$/.test(name);
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const solid = t.alpha[i] > 127 || familyOf(name) === "glass";
    // Sand and snow lie smooth: only two heights, or a beach would look like broken paving.
    level[i] = !solid ? 0 : calm ? (t.high[i] > 110 ? 3 : 2.65) : Math.round((t.high[i] / 255) * VOXEL_STEPS);
    if (solid && (soil || roughRock)) level[i] = terrace(x, y, level[i], soil);
    // Packed paths have worn high spots, with no ankle-deep pits under the walkers.
    if (name === "coarse_dirt") level[i] = Math.max(level[i], 2);
    const own = 1 + (rnd(x, y, 907) - 0.5) * 0.045, bright = Math.max(t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]) / 255;
    for (let c = 0; c < 3; c++) color[i * 4 + c] = Math.max(0, Math.min(255, Math.round(color[i * 4 + c] * own)));
    if (leaf) color[i * 4 + 3] = t.alpha[i] > 127 ? 255 : 0;
    const spread = VEIN.test(name) ? Math.max(t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]) - Math.min(t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]) : 0;
    const metal = fitting?.metal[i] || METAL.test(name) ? 0.85 : spread > 34 ? 0.7 : 0;
    relief.set([Math.round((level[i] / VOXEL_STEPS) * 255), Math.round((metal ? 0.34 : rough) * 255), Math.round(t.glow[i] * (0.6 + bright * 0.4)), Math.round(metal * 255)], i * 4);
  }
  // A plant ends at the edge of its card; everything else goes on.
  const at = (x: number, y: number): number => (card && (x < 0 || y < 0 || x >= SIDE || y >= SIDE) ? 0 : level[((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)]);
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const d = (o: number): number => 128 + Math.round(((o - level[i]) / VOXEL_STEPS) * 127);
    steps.set([d(at(x - 1, y)), d(at(x + 1, y)), d(at(x, y - 1)), d(at(x, y + 1))], i * 4);
  }
  return { color, relief, steps };
}

/** All drawings of the land as three texture arrays. Quick enough to do at once: a few hundredths of a second. */
export function voxelArt(names: readonly string[] = LAND_NAMES): VoxelArt {
  const cut = cutNames(), faces = names.map((name) => voxelFace(name, familyOf(name) === "plant")), empty = (name: string, srgb: boolean): ArrayMap =>
    ({ name: `voxel-${name}`, size: SIDE, layers: names.length, srgb, filter: "nearest", clamp: true, levels: [] });
  const maps: VoxelArt = { color: empty("color", true), relief: empty("relief", false), steps: empty("steps", false) };
  for (const key of ["color", "relief", "steps"] as const) {
    const chains = faces.map((f, i) => chain(f[key], SIDE, key === "color" ? shrinkColor : shrinkData, key === "color" && cut.has(names[i])));
    maps[key].levels = chains[0].map((_, k) => { const size = chains[0][k].length, out = new Uint8Array(size * names.length); chains.forEach((c, i) => out.set(c[k], i * size)); return out; });
  }
  return maps;
}
