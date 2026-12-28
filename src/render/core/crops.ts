/** A single whole-cell boundary between modelled crops and the distant drawings.
 * Voxel and Toon use different meshes over the same planting and harvest state. */
import { BLOCK } from "../../content/blocks";
import { PLANT_KINDS } from "../../world/matter";
import { plantKind, PLANT_WORDS, cropAge } from "../../world/skin";
import { REGION_SIZE } from "./terrain";
import { swayPosition } from "./decode";
import { dot, float, floor, fract, hash3, int, modelWorldMatrix, vec3, vec4 } from "./tsl";
import type { LandRegion, N, QualityProfile, TerrainVertex } from "../types";

const WHEAT = ["wheat_short", "wheat_green", "wheat"] as const;
const CARROTS = ["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"] as const;
export const GROWTH = [...WHEAT, ...CARROTS] as const;
export const isRootCrop = (growth: Growth): boolean => growth.startsWith("carrot");
export type Growth = (typeof GROWTH)[number];
const STAGES = PLANT_KINDS.map((kind) => GROWTH.indexOf(kind as Growth));
export type CropCell = { x: number; y: number; z: number; light: number; stage: number; age: number; distance: number };

/** Keep full grain at arm's length, including on a low phone setting. The
 * detailed radius affects only the number of cubes in a Voxel stalk. */
const PHONE = {
  low:    { reach:  9, limit: 72, detail: 3 },
  medium: { reach: 12, limit: 88, detail: 3 },
  high:   { reach: 14, limit: 96, detail: 4 },
} as const;
const DESKTOP = {
  low:    { reach: 13, limit:  96, detail: 4 },
  medium: { reach: 17, limit: 160, detail: 5 },
  high:   { reach: 22, limit: 240, detail: 6 },
} as const;
export const cropBudget = (quality: Pick<QualityProfile, "tier" | "mobile">) =>
  (quality.mobile ? PHONE : DESKTOP)[quality.tier];

/** Three silhouettes cover eight wheat ages. Scale the blades first, then the green
 * stems. Only a harvestable plant gets the ripe mesh. */
export const wheatScale = (age: number): number => age < 3 ? 0.5 + age * 0.29 : age < 7 ? 0.61 + (age - 3) * 0.145 : 1;

/** Near crops and distant cards switch at exactly the same squared radius, including on terraces and across chunk edges.
 * Use half-integral block centres, so a radius in whole square metres never passes through a centre. */
export function nearCrop(regions: Iterable<LandRegion>, x: number, y: number, z: number, reach: number, limit: number): { cells: CropCell[]; radius2: number } {
  let radius2 = reach * reach;
  const cells: CropCell[] = [];
  for (const region of regions) {
    const plants = region.skin?.plants;
    if (!plants?.length || region.x > x + reach || region.z > z + reach || region.x + REGION_SIZE < x - reach || region.z + REGION_SIZE < z - reach) continue;
    for (let i = 0; i < plants.length; i += PLANT_WORDS) {
      const word = plants[i], stage = STAGES[plantKind(word)] ?? -1;
      if (stage < 0) continue;
      const a = (word & 31) + region.x, b = (word >>> 10) & 255, c = ((word >>> 5) & 31) + region.z;
      const distance = (a + 0.5 - x) ** 2 + (b + 0.5 - y) ** 2 + (c + 0.5 - z) ** 2;
      if (distance < radius2) cells.push({ x: a, y: b, z: c, light: plants[i + 1] & 65535, stage, age: cropAge(plants[i + 1]), distance });
    }
  }
  // Never leave a hole when the count is limited. Keep cards for the entire first ring that does not fit.
  if (cells.length > limit) {
    cells.sort((a, b) => a.distance - b.distance);
    radius2 = Math.floor(cells[limit].distance);
    while (cells.length && cells[cells.length - 1].distance >= radius2) cells.pop();
  }
  return { cells, radius2 };
}

/** Break the lines of identical ears when looking along a distant furrow.
 * Use the same offset for a root and its tip. The outermost stalk is at
 * least 0.1 blocks inside the drawing, so it stays inside its own plot. */
export function cropPosition(v: TerrainVertex, time: N): N {
  const world = modelWorldMatrix.mul(vec4(v.position, 1));
  const seed = hash3(vec3(world.x.mul(4), 0, world.z.mul(4)));
  const scatter = vec3(seed.sub(0.5), fract(seed.mul(43)).negate().mul(v.sway), fract(seed.mul(17)).sub(0.5));
  return swayPosition(v, time).add(scatter.mul(vec3(0.16, 0.09, 0.16)).mul(float(v.block.equal(int(BLOCK.wheat)))));
}

/** v.worldPosition is before sway. The card's foot is one texel below the integer Y. */
export function nearCropCard(v: TerrainVertex, range: N): N {
  const delta = floor(v.worldPosition.add(vec3(0, 1 / 16, 0))).add(0.5).sub(range.xyz);
  return v.block.equal(int(BLOCK.wheat)).or(v.block.equal(int(BLOCK.carrots))).and(dot(delta, delta).lessThan(range.w));
}
