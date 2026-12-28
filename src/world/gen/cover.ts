/**
 * Everything small that grows: grass and flowers in patches, cane at the water, cactus, pumpkins, berries, mushrooms,
 * lilies and vines, and at the end the snow on all of it. Runs after trees and buildings, on the columns of one chunk.
 */
import { CHUNK, HEIGHT, SEA, makeState, stateId } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { SHAPE, ShapeCode } from "../blockinfo";
import { hash2, noise2, rand2 } from "../hash";
import { FACING_X, FACING_Z, opposite, withFacing, type Facing } from "../variants";
import type { Canvas } from "./canvas";
import { TOWER_ROUND, type Layout } from "./layout";
import { BEACH, BIRCH, CANYON, DESERT, FOREST, PEAKS, PLAINS, SWAMP, TAIGA } from "./regions";
import type { Terrain } from "./terrain";
import { isSoil, type GroundAt } from "./trees";

const B = BLOCK;
/** Side of the squares that may hold a pumpkin patch. */
const PUMPKIN_GRID = 60;

export function growCover(c: Canvas, layout: Layout, land: Terrain, groundAt: GroundAt, isWater: (x: number, y: number, z: number) => boolean): void {
  const seed = layout.seed, { blocks } = c, pumpkins = pumpkinsNear(layout, c.x0, c.z0);
  for (let n = 0; n < 256; n++) {
    const x = c.x0 + (n & 15), z = c.z0 + (n >> 4), y = land.tops[n], at = (y << 8) | n, ground = blocks[at];
    // Whatever was built or grew here goes before.
    if (y < 1 || y > HEIGHT - 6 || ground !== land.blocks[at]) continue;
    const over = blocks[at + 256], region = land.region[n], h = hash2(seed ^ 0xa1, x, z), dice = (h & 0xffff) / 65536, other = (h >>> 16) / 65536;
    if (over === B.water) {
      if (region === SWAMP && y >= SEA - 4 && blocks[((SEA - 1) << 8) | n] === B.water && blocks[(SEA << 8) | n] === 0 && dice < 0.13) blocks[(SEA << 8) | n] = B.lily_pad;
      continue;
    }
    if (over !== 0) continue;
    if (y === SEA - 1 && cane(c, x, y, z, ground, seed, isWater, region === BEACH ? 0.24 : ground === B.sand ? 0.4 : 0.62)) continue;
    let plant = 0;
    if (region === DESERT || region === CANYON) {
      if (ground !== B.sand && ground !== B.red_sand && ground !== B.coarse_dirt) continue;
      if (dice < (region === DESERT ? 0.006 : 0.003) && ground !== B.coarse_dirt) { cactus(c, x, y, z, groundAt, h); continue; }
      if (dice > 0.986) plant = B.dead_bush;
    } else if (isSoil(ground)) {
      if (pumpkins.length && pumpkins.some(([px, pz]) => (px - x) * (px - x) + (pz - z) * (pz - z) < 13) && other < 0.24 && ground !== B.mud) { blocks[at + 256] = withFacing(B.pumpkin, (h >>> 13 & 3) as Facing); continue; }
      plant = herb(seed, x, z, region, land.cold[n], ground, dice, other);
    }
    if (plant && layout.isFree(x, z, -3) && !(layout.inView(x, z) && other > 0.22)) blocks[at + 256] = plant;
  }
  vines(c, seed, land);
}

/** Grass grows thick and thin in slow waves. Flowers stand in drifts of one kind, about one in sight from anywhere, and here and there one alone. */
function herb(seed: number, x: number, z: number, region: number, cold: number, ground: number, dice: number, other: number): number {
  const wave = noise2(seed ^ 0xa2, x / 19, z / 19), drift = noise2(seed ^ 0xa3, x / 13, z / 13), bloom = noise2(seed ^ 0xaf, x / 23, z / 23);
  switch (region) {
    case PLAINS: {
      if (dice > 0.996 || (bloom > 0.64 && dice < bloom * 0.6)) { const kind = noise2(seed ^ 0xa4, x / 47, z / 47) + (other - 0.5) * 0.22; return kind > 0.14 ? B.dandelion : kind > -0.16 ? B.poppy : B.cornflower; }
      return dice < 0.2 + wave * 0.24 ? B.short_grass : 0;
    }
    case FOREST: case BIRCH: {
      if (bloom > 0.68 && dice < 0.24) return region === BIRCH ? (other < 0.6 ? B.dandelion : B.cornflower) : other < 0.55 ? B.poppy : B.dandelion;
      if (drift < -0.62 && dice < 0.09) return bush(other);
      if (dice > 0.994) return other < 0.5 ? B.brown_mushroom : B.red_mushroom;
      return dice < 0.1 + wave * 0.12 ? (other < 0.24 ? B.fern : B.short_grass) : 0;
    }
    case TAIGA: {
      if (cold > 200 && dice < 0.9) return dice < 0.03 ? B.fern : 0;
      if (drift < -0.5 && dice < 0.14) return bush(other);
      if (dice > 0.992) return B.brown_mushroom;
      return dice < 0.16 + wave * 0.14 ? (other < 0.72 ? B.fern : B.short_grass) : 0;
    }
    case PEAKS: return dice < 0.05 + wave * 0.06 ? B.short_grass : dice > 0.994 ? B.cornflower : 0;
    case SWAMP: return ground === B.mud && other < 0.6 ? 0 : dice > 0.985 ? (other < 0.5 ? B.red_mushroom : B.brown_mushroom) : dice < 0.2 + wave * 0.14 ? (other < 0.3 ? B.fern : B.short_grass) : 0;
    default: return 0;
  }
}
/** Berry bushes of every age; most of them carry something. */
const bush = (other: number): number => makeState(B.berry_bush, other < 0.45 ? 3 : other < 0.75 ? 2 : 1);

/** Two to four high, and only right beside the water, in drifts along the shore. `share` is thinner on sand, and thinnest on a beach. */
function cane(c: Canvas, x: number, y: number, z: number, ground: number, seed: number, isWater: (x: number, y: number, z: number) => boolean, share: number): boolean {
  if (!isSoil(ground) && ground !== B.sand && ground !== B.red_sand) return false;
  if (noise2(seed ^ 0xa5, x / 15, z / 15) < 0.12 || rand2(seed ^ 0xa6, x, z) > share) return false;
  if (!isWater(x + 1, y, z) && !isWater(x - 1, y, z) && !isWater(x, y, z + 1) && !isWater(x, y, z - 1)) return false;
  const tall = 2 + (hash2(seed ^ 0xa7, x, z) % 3);
  for (let h = 1; h <= tall; h++) if (c.get(x, y + h, z) !== 0) return h > 1; else c.set(x, y + h, z, B.sugar_cane);
  return true;
}
/** One to three high, with nothing beside any part of it: it would break. */
function cactus(c: Canvas, x: number, y: number, z: number, groundAt: GroundAt, h: number): void {
  for (let f = 0; f < 4; f++) if (groundAt(x + FACING_X[f], z + FACING_Z[f]).top > y) return;
  // Two side by side would hurt each other: only every second place, as on a chess board, can have one.
  if ((x + z) & 1) return;
  for (let k = 1; k <= 1 + ((h >>> 20) % 3); k++) c.set(x, y + k, z, B.cactus);
}
function pumpkinsNear(layout: Layout, x0: number, z0: number): [number, number][] {
  const out: [number, number][] = [], s = layout.seed;
  for (let j = Math.floor((z0 - 4) / PUMPKIN_GRID); j * PUMPKIN_GRID < z0 + CHUNK + 4; j++) for (let i = Math.floor((x0 - 4) / PUMPKIN_GRID); i * PUMPKIN_GRID < x0 + CHUNK + 4; i++) {
    if (rand2(s ^ 0xa8, i, j) > 0.3) continue;
    const h = hash2(s ^ 0xa9, i, j);
    out.push([i * PUMPKIN_GRID + 6 + (h % (PUMPKIN_GRID - 12)), j * PUMPKIN_GRID + 6 + ((h >>> 10) % (PUMPKIN_GRID - 12))]);
  }
  return out;
}

/** Vines hang from the outer leaves of the swamp oaks, up to five long, and never into the water. */
function vines(c: Canvas, seed: number, land: Terrain): void {
  for (let n = 0; n < 256; n++) {
    if (land.region[n] !== SWAMP) continue;
    const x = c.x0 + (n & 15), z = c.z0 + (n >> 4), h = hash2(seed ^ 0xaa, x, z);
    if (h % 100 > 42) continue;
    for (let y = Math.max(SEA, land.tops[n]) + 9; y > Math.max(SEA, land.tops[n]) + 2; y--) {
      if (c.get(x, y, z) !== 0) continue;
      const f = ((h >>> 8) & 3) as Facing;
      if (stateId(c.get(x + FACING_X[f], y, z + FACING_Z[f])) !== B.oak_leaves) continue;
      for (let k = 0; k <= (h >>> 12) % 5 && y - k > Math.max(SEA, land.tops[n]) + 1 && c.get(x, y - k, z) === 0; k++) c.set(x, y - k, z, withFacing(B.vines, opposite(f)));
      break;
    }
  }
}

/** Snow on whatever is highest in a column, and ice on still water. The rounds of the towers stay free: fires will stand on their plinths. */
export function snowOver(c: Canvas, layout: Layout, land: Terrain): void {
  const { blocks } = c, towers = layout.waylamps.filter((w) => Math.abs(w.x - c.x0 - 8) < 20 && Math.abs(w.z - c.z0 - 8) < 20);
  for (let n = 0; n < 256; n++) {
    const cold = land.cold[n], top = blocks[(land.tops[n] << 8) | n];
    if (cold <= 150 && top !== B.snow_block) continue;
    if (towers.some((w) => (w.x - c.x0 - (n & 15)) ** 2 + (w.z - c.z0 - (n >> 4)) ** 2 < TOWER_ROUND * TOWER_ROUND)) continue;
    let y = Math.min(HEIGHT - 2, land.tops[n] + 34);
    while (y > 0 && blocks[(y << 8) | n] === 0) y--;
    const id = stateId(blocks[(y << 8) | n]);
    if (blocks[((SEA - 1) << 8) | n] === B.water) {
      // The edge of the ice wanders, for the cold itself changes along a line as straight as a ruler. Under a bough that hangs over it there is ice too.
      const x = c.x0 + (n & 15), z = c.z0 + (n >> 4);
      if (cold + noise2(layout.seed ^ 0x7a, x / 26, z / 26) * 30 + noise2(layout.seed ^ 0x7b, x / 6, z / 6) * 7 > 198) blocks[((SEA - 1) << 8) | n] = B.ice;
    }
    if (SHAPE[id] === ShapeCode.Cube && id !== B.ice && id !== B.snow_block && y < HEIGHT - 1) blocks[((y + 1) << 8) | n] = B.snow_layer;
  }
}
