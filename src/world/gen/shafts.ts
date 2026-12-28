/**
 * Shafts that fall from the grass down to the caves, one here and there. Daylight reaches the bottom, a pool there catches
 * whoever jumps, and a ledge winds up the wall, one block higher at every step: nobody has to stay down there.
 */
import { CHUNK, HEIGHT, SEA } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash2, hash3, noise3, rand2 } from "../hash";
import { newColumn } from "./climate";
import type { Layout } from "./layout";
import { CANYON, DESERT } from "./regions";
import type { Terrain } from "./terrain";

const B = BLOCK;
/** Side of the squares that may hold one shaft, how far its hall reaches from the middle, and the floor beside its pool. */
const GRID = 112, REACH = 8, FLOOR = 18;
/** The ledge lies on the ring of 24 cells three steps from the middle, so it comes round again 24 blocks higher. */
const RING = 3, ROUND = RING * 8;
/** Place of a cell on that ring, counted along it from one corner. */
const alongRing = (dx: number, dz: number): number => (dz === -RING ? dx + RING : dx === RING ? RING * 3 + dz : dz === RING ? RING * 5 - dx : RING * 7 - dz) % ROUND;

export interface Shaft { readonly x: number; readonly z: number; readonly region: number; readonly seed: number }
const probe = newColumn();
/** The shaft of a square, if the ground there is high enough over all water, level enough and free. */
export function shaftOf(layout: Layout, i: number, j: number, wetAt: (x: number, z: number) => number): Shaft | null {
  const s = layout.seed;
  if (rand2(s ^ 0x251, i, j) > 0.55) return null;
  const h = hash2(s ^ 0x252, i, j), x = i * GRID + 12 + (h % (GRID - 24)), z = j * GRID + 12 + ((h >>> 10) % (GRID - 24));
  if (x * x + z * z < 96 * 96 || !layout.isFree(x, z, 12) || wetAt(x, z) > 0) return null;
  let low = Infinity, high = 0;
  for (const [a, b] of [[7, 7], [-7, 7], [7, -7], [-7, -7], [0, 0]]) {
    const c = layout.column(x + a + 0.5, z + b + 0.5, probe);
    low = Math.min(low, c.height - c.wild); high = Math.max(high, c.height);
  }
  return low < SEA + 3 || high > 84 || high - low > 16 ? null : { x, z, region: probe.region, seed: h | 0 };
}

export function digShafts(layout: Layout, land: Terrain, x0: number, z0: number, wetAt: (x: number, z: number) => number): void {
  for (let j = Math.floor((z0 - REACH) / GRID); j * GRID < z0 + CHUNK + REACH; j++) for (let i = Math.floor((x0 - REACH) / GRID); i * GRID < x0 + CHUNK + REACH; i++) {
    // Where it would stand is known at once, and mostly that is somewhere else.
    const h = hash2(layout.seed ^ 0x252, i, j), x = i * GRID + 12 + (h % (GRID - 24)), z = j * GRID + 12 + ((h >>> 10) % (GRID - 24));
    if (x < x0 - REACH || x >= x0 + CHUNK + REACH || z < z0 - REACH || z >= z0 + CHUNK + REACH) continue;
    const shaft = shaftOf(layout, i, j, wetAt);
    if (shaft) dig(shaft, land, x0, z0);
  }
}

function dig(s: Shaft, { blocks, tops }: Terrain, x0: number, z0: number): void {
  const dry = s.region === DESERT || s.region === CANYON, wall = s.region === CANYON ? B.red_sandstone : dry ? B.sandstone : B.stone;
  for (let z = Math.max(z0, s.z - REACH); z <= Math.min(z0 + CHUNK - 1, s.z + REACH); z++) for (let x = Math.max(x0, s.x - REACH); x <= Math.min(x0 + CHUNK - 1, s.x + REACH); x++) {
    const dx = x - s.x, dz = z - s.z, ax = Math.abs(dx), az = Math.abs(dz), far = Math.max(ax, az), c = ((z - z0) << 4) | (x - x0), top = tops[c];
    const near = alongRing(Math.max(-RING, Math.min(RING, dx)), Math.max(-RING, Math.min(RING, dz))), pool = far < RING && ax + az < 4;
    for (let y = FLOOR - 2; y <= top; y++) {
      const i = (y << 8) | c, up = y - FLOOR, id = blocks[i], hard = id !== 0 && id !== B.water && id !== B.lava;
      if (up <= 0) {
        // A basin that holds its water, and round it the floor of the hall, whatever other cave runs by or lava lies below.
        if (far > RING && dx * dx + dz * dz > 56) continue;
        if (pool && up > -2) blocks[i] = B.water; else if (!hard) blocks[i] = wall;
        else if (up === 0 && !dry && far <= RING) blocks[i] = hash3(s.seed, x, 0, z) % 3 ? B.mossy_cobblestone : B.gravel;
        continue;
      }
      const step = far >= RING ? (((up - near) % ROUND) + ROUND) % ROUND : -1;
      // Two blocks thick, so that every piece holds on to the one before it, also where the wall is far away.
      if (far === RING && (step === 0 || step === ROUND - 1)) { if (!hard || !dry) blocks[i] = dry ? wall : hash3(s.seed, x, y, z) % 3 ? B.mossy_cobblestone : B.stone; continue; }
      let open = far <= RING;
      // The wall is rough, but never right behind the ledge.
      if (!open && far <= RING + 2 && step > 0 && step < ROUND - 1) open = noise3(s.seed, x / 5, y / 6, z / 5) > (far === RING + 1 ? 0.08 : 0.36) - (y > top - 4 ? 0.25 : 0);
      // At the foot it widens into a hall, through which other caves come in.
      if (!open) open = (dx * dx + dz * dz) / 56 + ((up - 1) * (up - 1)) / 30 < 1;
      if (open && y < HEIGHT) blocks[i] = 0;
    }
    let y = tops[c];
    while (y > 0 && (blocks[(y << 8) | c] === 0 || blocks[(y << 8) | c] === B.water || blocks[(y << 8) | c] === B.lava)) y--;
    tops[c] = y;
  }
}
