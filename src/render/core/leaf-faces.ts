/**
 * The open sides of leaf blocks, read back from the shared region meshes. They hold exactly the faces the eye can see,
 * with their light, so a style that grows leaves on a crown never grows them on a block that is gone.
 */
import type * as THREE from "three/webgpu";
import { BLOCK } from "../../content/blocks";

/** Kind of crown by block: 1 oak, 2 birch, 3 spruce. */
export const LEAF: Record<number, number> = { [BLOCK.oak_leaves]: 1, [BLOCK.birch_leaves]: 2, [BLOCK.spruce_leaves]: 3 };
export const NORMAL = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/** The one-quad stand-in that pooled meshes carry while they wait for a region. */
export const spare = (g: THREE.BufferGeometry): boolean => {
  const index = g.getIndex(), data = g.getAttribute("position")?.array;
  return !index || !data || (index.count === 6 && ((data[1] as number) & 0xffff) === 1);
};

/**
 * One entry per open leaf face:
 *  0: x bits 0-4 | z bits 5-9 | y bits 10-16 | face bits 17-19 | kind bits 20-21 | exposed edges bits 22-25
 *  1: light bits 0-15 | direction out of the crown, x, y, z in five bits each from bit 16
 */
export function readLeaves(g: THREE.BufferGeometry): Uint32Array {
  const data = g.getAttribute("position").array as Uint32Array, index = g.getIndex()!.array, faces: number[] = [], bulge = new Map<number, [number, number, number]>();
  const cell = (x: number, y: number, z: number): number => (y + 1) * 1296 + (z + 1) * 36 + x + 1;
  for (let i = 0; i < index.length; i += 6) {
    const w1 = data[index[i] * 4 + 1], kind = LEAF[w1 & 1023], face = (w1 >>> 16) & 7;
    if (!kind || face > 5) continue;
    const at = (index[i] - ((w1 >>> 22) & 3)) * 4, lo = data[at], hi = data[at + 8], n = NORMAL[face];
    let x0 = (lo & 1023) >> 4, z0 = ((lo >>> 10) & 1023) >> 4, y0 = lo >>> 24, x1 = (hi & 1023) >> 4, z1 = ((hi >>> 10) & 1023) >> 4, y1 = hi >>> 24;
    // A face on the far side of its block belongs to the cell before it.
    if (n[0]) { if (face === 0) x0--; x1 = x0 + 1; } else if (n[1]) { if (face === 2) y0--; y1 = y0 + 1; } else { if (face === 4) z0--; z1 = z0 + 1; }
    const light = data[at + 2] & 0xffff, masks = (data[at + 2] >>> 16) & 15;
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      faces.push(x | (z << 5) | (y << 10) | (face << 17) | (kind << 20) | (masks << 22), light, cell(x, y, z));
      const b = bulge.get(cell(x, y, z)) ?? [0, 0, 0]; b[0] += n[0]; b[1] += n[1]; b[2] += n[2]; bulge.set(cell(x, y, z), b);
    }
  }
  // The open sides of a cell and its neighbours, summed, point away from the middle of the crown.
  const out = new Uint32Array((faces.length / 3) * 2), five = (v: number): number => Math.round((v * 0.5 + 0.5) * 31);
  for (let i = 0, o = 0; i < faces.length; i += 3, o += 2) {
    const own = faces[i + 2]; let x = 0, y = 0, z = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const s = bulge.get(own + a * 1296 + b * 36 + c); if (s) { x += s[0]; y += s[1]; z += s[2]; } }
    const n = NORMAL[(faces[i] >>> 17) & 7], len = Math.hypot(x, y, z) || 1; x = x / len + n[0] * 0.45; y = y / len + n[1] * 0.45; z = z / len + n[2] * 0.45;
    const l = Math.hypot(x, y, z) || 1;
    out[o] = faces[i]; out[o + 1] = (faces[i + 1] | (five(x / l) << 16) | (five(y / l) << 21) | (five(z / l) << 26)) >>> 0;
  }
  return out;
}
