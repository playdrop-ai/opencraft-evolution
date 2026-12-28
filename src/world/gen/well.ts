/**
 * The Well: a round hall under the camp, in every world, with the deep lamp on an island in a ring of warm glowspring.
 * An old lid of umbrite, as wide as the camp floor over it, closes the shaft. Everything lies far below the surface, so the land above is untouched.
 * The walls are bedrock, which no pick opens, except for one bricked-up doorway: nobody can be locked in.
 */
import { makeState, type Vec3 } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { rand2 } from "../hash";
import { V_DIMMED, V_HEAD, facingToward, withFacing } from "../variants";
import type { Canvas } from "./canvas";

const B = BLOCK;
/** Heights and radii in blocks. The middle of the hall is x 0, z 0, straight under the middle of the camp. */
export const WELL = {
  /** Top solid cell of the hall floor. */
  floor: 12,
  radius: 18, height: 17.5, wall: 1.8,
  moatIn: 5.4, moatOut: 9.4,
  shaft: 3.2, lidLow: 37, lidHigh: 39,
  pillar: 8, pillarTop: 19,
};
/** Nothing of the Well lies farther out or higher up than this. */
export const WELL_REACH = 21, WELL_TOP = WELL.lidHigh;

export interface DeepSite {
  /** The cell of the lamp itself. */
  x: number; y: number; z: number;
  /** Empty cells on top of the four pillars. */
  braziers: readonly Vec3[];
  /** Middle of the camp floor above, where the way down begins. */
  plate: Vec3;
  /** The foot of the old bed in the hall, and the chest beside it. The names are those of src/sim/world-port.ts. */
  hammock: Vec3; basket: Vec3;
  /** The umbrite lid that closes the shaft. */
  lid: { low: number; high: number };
}
export function planWell(campY: number): DeepSite {
  const { floor, pillar: r, pillarTop, lidLow, lidHigh } = WELL;
  return {
    x: 0, y: floor + 2, z: 0,
    braziers: [[r, r], [-r, r], [-r, -r], [r, -r]].map(([x, z]) => ({ x, y: pillarTop + 1, z })),
    plate: { x: 0, y: campY, z: 0 },
    hammock: { x: -13, y: floor + 1, z: 0 }, basket: { x: -13, y: floor + 1, z: 2 },
    lid: { low: lidLow, high: lidHigh },
  };
}

export function buildWell(c: Canvas, site: DeepSite): void {
  const { floor, radius, height, wall, moatIn, moatOut, shaft, lidLow, lidHigh, pillarTop } = WELL;
  c.columns(site.x, site.z, WELL_REACH, (x, z, dx, dz) => {
    const d = Math.sqrt(dx * dx + dz * dz), ax = Math.abs(dx), az = Math.abs(dz);
    if (d >= radius + wall) return;
    const way = ax < 1.5 || az < 1.5, moat = d >= moatIn && d < moatOut && !way, inside = d < radius;
    // Eight ribs of dark stone carry the dome and give the eye a scale.
    const rib = ax < 0.8 || az < 0.8 || Math.abs(ax - az) < 0.8;
    // A bricked-up doorway on the far side from the hammock. Any pick opens it, from either side.
    const door = dx > 0 && az < 1.5;
    for (let y = floor - 6; y <= floor; y++) {
      if (!inside || y < floor - 4) c.set(x, y, z, B.bedrock);
      else if (moat) c.set(x, y, z, y === floor ? 0 : B.glowspring);
      else c.set(x, y, z, y === floor ? paving(x, z, d, way) : B.stone_bricks);
    }
    for (let y = floor + 1; y <= lidHigh; y++) {
      const h = y - floor - 1, near = (d * d) / (radius * radius) + (h * h) / (height * height);
      if (d < shaft && y >= floor + height - 3) {
        const lid = y >= lidLow;
        c.set(x, y, z, !lid ? 0 : ax <= 1 && az <= 1 ? B.umbrite_ore : B.bedrock);
      } else if (near < 1) c.set(x, y, z, rib && near > 0.86 && !(door && h < 4) ? B.dark_stone : 0);
      else if (door && h < 3) c.set(x, y, z, B.stone_bricks);
      else if ((d * d) / ((radius + wall) * (radius + wall)) + (h * h) / ((height + wall) * (height + wall)) < 1 || d < shaft + wall) c.set(x, y, z, B.bedrock);
    }
    // The island steps up to the lamp.
    if (d < 1.6) c.set(x, floor + 1, z, B.stone_bricks); else if (d < 2.7) c.set(x, floor + 1, z, B.stone_brick_slab);
    for (const b of site.braziers) {
      const bx = Math.abs(x - b.x), bz = Math.abs(z - b.z);
      if (bx + bz <= 1) for (let y = floor + 1; y < pillarTop; y++) c.set(x, y, z, B.dark_stone);
      if (bx <= 1 && bz <= 1) c.set(x, pillarTop, z, B.stone_bricks);
    }
  });
  c.set(site.x, site.y, site.z, B.waylamp_dark);
  // Somebody camped here before the light went out, and left the lamps standing.
  const { hammock: h, basket: k } = site, dead = makeState(B.lantern, V_DIMMED);
  c.set(h.x, h.y, h.z, withFacing(B.bed, facingToward(-1, 0))); c.set(h.x - 1, h.y, h.z, withFacing(B.bed, facingToward(-1, 0), V_HEAD));
  c.set(k.x, k.y, k.z, withFacing(B.chest, facingToward(1, 0)));
  for (const [x, z] of [[-12, -3], [-12, 4], [12, -3], [12, 4]]) c.set(x, floor + 1, z, dead);
}
/** The floor: brick, with old and cracked stones in it, crossed by two paths and ringed twice. */
function paving(x: number, z: number, d: number, way: boolean): number {
  const ring = Math.floor(d);
  if (ring === 9 || ring === 5) return B.dark_stone;
  if (way || ring === 13) return B.andesite;
  return rand2(0x3e11, x, z) < 0.16 ? B.mossy_stone_bricks : B.stone_bricks;
}
