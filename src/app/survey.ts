/** The local chart. Look down on the same tops used for rain. A scan never
 * asks the streamer for land, changes the explored area or grows a save. */
import type { WorldView } from "../contract";
import { BLOCK, blockDef, isRipe, type BlockDef } from "../content/blocks";

type Ground = Pick<WorldView, "get" | "top" | "isLoaded">;
const FAMILY: Record<BlockDef["family"], number> = {
  earth: 0xaa7851, sand: 0xe9d089, rock: 0x9e9c95, wood: 0xb07a49, leaf: 0x438046,
  plant: 0x77aa4f, seam: 0x91908b, glass: 0xb9dbda, cloth: 0xe6dbc7, metal: 0x868c94, liquid: 0x397fb3,
};
const INK: Record<string, number> = {
  grass_block: 0x9dbe60, forest_floor: 0x748848, snowy_grass: 0xe7eee7, snow_block: 0xf3f5ec, snow_layer: 0xf3f5ec,
  ice: 0xa1d8e6, red_sand: 0xc57545, red_sandstone: 0xb8613a, sandstone: 0xd9bd87, gravel: 0xaca39a, clay: 0xb8aea5,
  farmland: 0x84522f, mud: 0x65523c, stone_bricks: 0x817d76, mossy_stone_bricks: 0x647456, bricks: 0xb15340,
  cobblestone: 0x797974, mossy_cobblestone: 0x68785a, obsidian: 0x413950, dark_stone: 0x545557,
  oak_leaves: 0x4b8644, spruce_leaves: 0x336454, birch_leaves: 0x6c9e4a, birch_log: 0xe0c9a1, spruce_planks: 0x855432,
  red_wool: 0xc24635, blue_wool: 0x3b70b8, yellow_wool: 0xe8b73c, green_wool: 0x568348,
  hay_bale: 0xeaaf3b, thatch: 0xe0bc5d, pumpkin: 0xe38329, wheat: 0xe3b644, carrots: 0xf17829, bed: 0xb65143,
  torch: 0xffcd58, lantern: 0xffcd58, campfire: 0xf7a337, gold_block: 0xffcd50, diamond_block: 0x5ed0c9,
  lava: 0xf57529, glowspring: 0x3eb8b3, lily_pad: 0x489375, water: 0x438fc0,
};

/** One pixel per column. West and north serve as the sunward edges.
 * Work only on a fully loaded square so missing chunks never become coastline. */
export function survey(world: Ground, x0: number, z0: number, size: number): Uint8ClampedArray<ArrayBuffer> | null {
  const end = size - 1;
  if (!world.isLoaded(x0, z0) || !world.isLoaded(x0 + end, z0) ||
      !world.isLoaded(x0, z0 + end) || !world.isLoaded(x0 + end, z0 + end)) return null;
  const out = new Uint8ClampedArray(size * size * 4);
  const heights = new Uint8Array(size);
  for (let row = 0, i = 0; row < size; row++) {
    let west = 0;
    for (let col = 0; col < size; col++, i += 4) {
      const x = x0 + col, z = z0 + row;
      let y = world.top(x, z), state = world.get(x, y, z), block = blockDef(state);
      // Short grass and wildflowers would hide paths and turn the meadows noisy.
      if (block.shape === "plant" && block.key !== "berry_bush" && block.key !== "sugar_cane") {
        state = world.get(x, --y, z); block = blockDef(state);
      }
      let ink = block.shape === "crop" && !isRipe(state) ? 0x92a743 : INK[block.key] ?? FAMILY[block.family];
      if (block.id === BLOCK.water) {
        if (blockDef(world.get(x, y - 1, z)).id !== BLOCK.water) ink = 0x64b7c9;
        else if (blockDef(world.get(x, y - 3, z)).id === BLOCK.water) ink = 0x3478ae;
      }
      const north = row ? heights[col] : y;
      const slope = y - north + (col ? y - west : 0);
      const light = 1 + Math.max(-0.29, Math.min(0.2, slope * 0.115));
      out[i] = (ink >> 16) * light; out[i + 1] = ((ink >> 8) & 255) * light; out[i + 2] = (ink & 255) * light; out[i + 3] = 255;
      heights[col] = west = y;
    }
  }
  return out;
}
