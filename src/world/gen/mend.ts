/**
 * Takes away crumbs of ground that hang in the air: 3D noise and caves leave one here and there, mostly a single block.
 * A chunk cannot see that alone, so this second look at the land reads the bare chunks around it.
 */
import { HEIGHT, SEA } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { LAVA_LEVEL, firm, type Terrain } from "./terrain";

/** A piece with more cells than this holds on to something, or is a rock worth looking at. */
const CRUMB = 14;
/** How far outside the chunk a crumb may begin that still reaches into it. */
const RING = 3;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]] as const;
const { water: WATER, lava: LAVA } = BLOCK;
/** Marks of the cells known to belong to something big, for the chunk and as far around it as a search can come. */
const SPAN = 16 + 2 * (RING + CRUMB), big = new Uint8Array(SPAN * SPAN * HEIGHT);
const markAt = (x: number, y: number, z: number): number => (y * SPAN + z + RING + CRUMB) * SPAN + x + RING + CRUMB;

/** `around` are the nine bare chunks from (-1,-1) to (1,1), in rows. Returns the middle one, or a mended copy of it. */
export function mend(around: readonly Terrain[]): Terrain {
  const own = around[4], at = (x: number, y: number, z: number): number => around[((z >> 4) + 1) * 3 + (x >> 4) + 1].blocks[(y << 8) | ((z & 15) << 4) | (x & 15)];
  let land = own, high = 0;
  for (const t of own.tops) if (t > high) high = t;
  big.fill(0, 0, Math.min(big.length, (high + CRUMB + 2) * SPAN * SPAN));
  const xs = new Int16Array(CRUMB + 6), ys = new Int16Array(CRUMB + 6), zs = new Int16Array(CRUMB + 6);
  for (let k = 0; k < 9; k++) {
    const { blocks, ceilings } = around[k], x0 = ((k % 3) - 1) * 16, z0 = (Math.floor(k / 3) - 1) * 16;
    for (let q = 0; q < ceilings.length; q++) {
      const i0 = ceilings[q], x = x0 + (i0 & 15), z = z0 + ((i0 >> 4) & 15), y = i0 >> 8;
      if (x < -RING || x >= 16 + RING || z < -RING || z >= 16 + RING || y > high) continue;
      // Most ceilings carry a hill: more rock straight above than a crumb has cells.
      let up = 1; while (up <= CRUMB && y + up < HEIGHT && firm(blocks[i0 + (up << 8)])) up++;
      if (up > CRUMB) continue;
      // Follow the piece until it proves to be big, or ends.
      if (big[markAt(x, y, z)]) continue;
      let n = 1, inside = false, whole = false;
      xs[0] = x; ys[0] = y; zs[0] = z;
      for (let m = 0; m < n && !whole; m++) for (const [dx, dy, dz] of SIDES) {
        const a = xs[m] + dx, b = ys[m] + dy, d = zs[m] + dz;
        if (!firm(at(a, b, d))) continue;
        if (n > CRUMB || big[markAt(a, b, d)]) { whole = true; break; }
        let known = false;
        for (let i = 0; i < n && !known; i++) known = xs[i] === a && ys[i] === b && zs[i] === d;
        if (!known) { xs[n] = a; ys[n] = b; zs[n] = d; n++; }
      }
      if (whole) { for (let i = 0; i < n; i++) big[markAt(xs[i], ys[i], zs[i])] = 1; continue; }
      for (let i = 0; i < n; i++) inside ||= xs[i] >= 0 && xs[i] < 16 && zs[i] >= 0 && zs[i] < 16;
      if (!inside) continue;
      if (land === own) land = { ...own, blocks: own.blocks.slice(), tops: own.tops.slice() };
      // What stood in a lake becomes a part of it, up to its level and no higher: water beside or over a cell is that lake.
      let level = -1;
      for (let i = 0; i < n; i++) if (ys[i] < SEA && ys[i] > level && SIDES.some(([dx, dy, dz]) => dy >= 0 && at(xs[i] + dx, ys[i] + dy, zs[i] + dz) === WATER)) level = ys[i];
      for (let i = 0; i < n; i++) if (xs[i] >= 0 && xs[i] < 16 && zs[i] >= 0 && zs[i] < 16) land.blocks[(ys[i] << 8) | (zs[i] << 4) | xs[i]] = ys[i] <= level ? WATER : ys[i] <= LAVA_LEVEL ? LAVA : 0;
    }
  }
  if (land !== own) for (let c = 0; c < 256; c++) { let y = land.tops[c]; while (y > 0 && !firm(land.blocks[(y << 8) | c])) y--; land.tops[c] = y; }
  return land;
}
