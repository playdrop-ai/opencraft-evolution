/** A card from the shared mesh becomes two rails and four mortised rungs
 * in the detailed view. Other styles still see the original card. */
import { BLOCK } from "../../content/blocks";
import { makeState, type MeshBucket } from "../../contract";
import { QuadBuilder } from "../../world/quads";

// These extra variant bits exist only in the detailed draw buffer.
export const RAIL = 4, RUNG = 8;
export const LADDER_QUADS = 2 * 5 + 4 * 4; // no backs on rails, no ends on rungs
const CELL = ~((15 << 20) | (15 << 10) | 15);
const AO = [3, 3, 3, 3], LIGHT = [0, 0, 0, 0];

function templates(): MeshBucket[] {
  const pack = new QuadBuilder();
  return [0, 1, 2, 3].map((direction) => {
    pack.reset();
    const across = direction < 2 ? 2 : 0, depth = 2 - across, flipped = direction & 1;
    function timber(part: number, start: number, end: number, bottom: number, top: number): void {
      const lo = [0, bottom, 0], hi = [0, top, 0];
      lo[across] = start; hi[across] = end;
      const back = part === RAIL ? 0 : 1;
      lo[depth] = flipped ? 14 : back; hi[depth] = flipped ? 16 - back : 2;
      for (let face = 0; face < 6; face++) {
        const axis = face >> 1;
        if (part === RAIL ? axis === depth && (face & 1) !== flipped : axis === across) continue;
        const u = axis === 0 ? 2 : 0, v = axis === 1 ? 2 : 1;
        const p: number[][] = [];
        p[axis] = Array(4).fill(face & 1 ? lo[axis] : hi[axis]);
        p[u] = [lo[u], hi[u], hi[u], lo[u]];
        p[v] = [lo[v], lo[v], hi[v], hi[v]];
        pack.add(face, makeState(BLOCK.ladder, direction | part), 0, 0,
          p[0], p[1], p[2], p[u], p[v], AO, LIGHT);
      }
    }
    timber(RAIL, 2, 4, 0, 16);
    timber(RAIL, 12, 14, 0, 16);
    for (let y = 2; y < 16; y += 4) timber(RUNG, 4, 12, y, y + 1);
    return pack.finish();
  });
}

let cache: MeshBucket[] | undefined;
export function writeLadder(source: Uint32Array, at: number, data: Uint32Array, index: Uint32Array, quad: number): void {
  const tile = (cache ??= templates())[(source[at + 1] >> 10) & 3];
  const origin = source[at] & CELL, light = source[at + 2] & 65535;
  const x = origin & 1023, z = (origin >>> 10) & 1023, y = origin >>> 20;
  for (let offset = 0; offset < tile.data.length; offset += 4) {
    const first = quad * 16 + offset, xyz = tile.data[offset], word = tile.data[offset + 1], axis = (word >> 17) & 3;
    const pos = (origin & 0xfffff) + (xyz & 0xfffff);
    data[first] = pos | (Math.min(2047, y + (xyz >>> 20)) << 20);
    data[first + 1] = word;
    data[first + 2] = light;
    data[first + 3] = tile.data[offset + 3] + (axis === 0 ? z : x) + ((axis === 1 ? z : y) << 16);
  }
  for (let i = 0; i < tile.index.length; i++) index[quad * 6 + i] = quad * 4 + tile.index[i];
}
