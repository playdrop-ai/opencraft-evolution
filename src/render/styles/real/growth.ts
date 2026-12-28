/**
 * Finds the places where grass and leaves grow by reading the shared region meshes. They hold exactly the faces the eye
 * can see, with their light, so blades never stand on a block that is gone and an edit shows up at once.
 */
import type * as THREE from "three/webgpu";
import type { WorldView } from "../../../contract";
import { BLOCK, blockDef } from "../../../content/blocks";
import { NORMAL, readLeaves, spare } from "../../core/leaf-faces";
import { WEAR } from "./rims";

export { readLeaves };

/** Turf cells take 4 words, leaf faces 2. See `readTurf` and `readLeaves` for the bits. `solid` is kept for `readFaces`, which only near plots need. */
export interface Plot { x: number; z: number; stamp: string; turf: Uint32Array; leaves: Uint32Array; solid: THREE.BufferGeometry | null; faces?: Uint32Array; canopy?: Uint16Array }

/** Where blades grow: 1 a meadow, 3 a few tufts through the snow. */
const TURF: Record<number, number> = { [BLOCK.grass_block]: 1, [BLOCK.snowy_grass]: 3 };
const SIZE = 32;

const mix16 = (a: number, b: number, k: number): number => {
  let out = 0;
  for (let s = 0; s < 16; s += 4) out |= Math.round(((a >> s) & 15) * (1 - k) + ((b >> s) & 15) * k) << s;
  return out;
};

export class Growth {
  readonly plots = new Map<string, Plot>();
  /** Goes up when any plot changed. */
  version = 0;
  private ground: THREE.Object3D | undefined;

  constructor(private readonly scene: THREE.Object3D) {}

  /** Reads changed regions, nearest first, at most `budget` of them. Returns true while some are still waiting. */
  update(world: WorldView | null, x: number, z: number, reach: number, budget: number): boolean {
    this.ground ??= this.scene.getObjectByName("terrain");
    if (!this.ground) return false;
    const seen = new Map<string, { x: number; z: number; far: number; solid?: THREE.BufferGeometry; cut?: THREE.BufferGeometry }>();
    for (const o of this.ground.children as THREE.Mesh[]) {
      const g = o.geometry, solid = o.name === "terrain-opaque";
      if (!(solid || o.name === "terrain-cutout") || spare(g)) continue;
      const gx = Math.max(o.position.x - x, 0, x - o.position.x - SIZE), gz = Math.max(o.position.z - z, 0, z - o.position.z - SIZE), far = Math.hypot(gx, gz);
      if (far > reach) continue;
      const key = `${o.position.x},${o.position.z}`, entry = seen.get(key) ?? { x: o.position.x, z: o.position.z, far };
      if (solid) entry.solid = g; else entry.cut = g;
      seen.set(key, entry);
    }
    for (const key of this.plots.keys()) if (!seen.has(key)) { this.plots.delete(key); this.version++; }
    const due = [...seen].filter(([key, e]) => this.plots.get(key)?.stamp !== `${e.solid?.id},${e.cut?.id}`).sort((a, b) => a[1].far - b[1].far);
    // Where edges are shaped the list must follow the ground at once, so what changed close by never waits.
    let close = 0; while (close < due.length && due[close][1].far < 16) close++;
    for (const [key, e] of due.slice(0, Math.max(budget, close))) {
      this.plots.set(key, { x: e.x, z: e.z, stamp: `${e.solid?.id},${e.cut?.id}`, turf: e.solid ? readTurf(e.solid, world, e.x, e.z) : new Uint32Array(0), leaves: e.cut ? readLeaves(e.cut) : new Uint32Array(0), solid: e.solid ?? null });
      this.version++;
    }
    return due.length > budget;
  }
}

/** Faces of a plot, read when somebody first asks. */
export const facesOf = (p: Plot): Uint32Array => (p.faces ??= p.solid ? readFaces(p.solid) : new Uint32Array(0));

/** Lowest leaves over each column of a plot: height shifted left by two bits, plus the kind of tree. 0 under the open sky. */
export function canopyOf(p: Plot): Uint16Array {
  if (p.canopy) return p.canopy;
  const out = (p.canopy = new Uint16Array(1024));
  for (let i = 0; i < p.leaves.length; i += 2) {
    const w = p.leaves[i]; if (((w >>> 17) & 7) !== 3) continue;
    const at = (((w >>> 5) & 31) << 5) | (w & 31), v = (((w >>> 10) & 127) << 2) | ((w >>> 20) & 3); if (!out[at] || v < out[at]) out[at] = v;
  }
  return out;
}

/**
 * All faces of blocks that wear, one entry of four words per block and side.
 *  0: x bits 0-4 | z bits 5-9 | y of the block bits 10-17 | face bits 18-20 | masks bits 21-28
 *  1: block bits 0-9 | corner shade, two bits each from bit 10      2: light of corners 0 and 1      3: light of corners 2 and 3
 */
export function readFaces(g: THREE.BufferGeometry): Uint32Array {
  const data = g.getAttribute("position").array as Uint32Array, index = g.getIndex()!.array, out: number[] = [];
  for (let i = 0; i < index.length; i += 6) {
    const w1 = data[index[i] * 4 + 1], block = w1 & 1023, face = (w1 >>> 16) & 7;
    if (!WEAR[block]?.blur || face > 5) continue;
    const at = (index[i] - ((w1 >>> 22) & 3)) * 4, masks = (data[at + 2] >>> 16) & 255, lo = data[at], hi = data[at + 8], n = NORMAL[face];
    let x0 = (lo & 1023) >> 4, z0 = ((lo >>> 10) & 1023) >> 4, y0 = lo >>> 24, x1 = (hi & 1023) >> 4, z1 = ((hi >>> 10) & 1023) >> 4, y1 = hi >>> 24;
    // A face on the far side of its block belongs to the cell before it.
    if (n[0]) { if (face === 0) x0--; x1 = x0 + 1; } else if (n[1]) { if (face === 2) y0--; y1 = y0 + 1; } else { if (face === 4) z0--; z1 = z0 + 1; }
    const word = (c: number, k: number): number => data[at + c * 4 + k], shade = [0, 1, 2, 3].reduce((s, c) => s | (((word(c, 1) >>> 19) & 3) << (c * 2)), 0), a = ((word(0, 2) & 0xffff) | ((word(1, 2) & 0xffff) << 16)) >>> 0, b = ((word(2, 2) & 0xffff) | ((word(3, 2) & 0xffff) << 16)) >>> 0;
    // A merged quad only grows along sides on which its corners are equal, so every cell of it has the corners of the whole.
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) out.push((x | (z << 5) | (y << 10) | (face << 18) | (masks << 21)) >>> 0, block | (shade << 10), a, b);
  }
  return Uint32Array.from(out);
}

/**
 * One entry per open turf cell:
 *  0: x bits 0-4 | z bits 5-9 | y of the surface bits 10-17 | kind bits 18-19 | exposed edges bits 20-23 | other material bits 24-27
 *  1: light of corners 0 and 1      2: light of corners 2 and 3      3: corner shade, two bits each
 */
export function readTurf(g: THREE.BufferGeometry, world: Pick<WorldView, "get"> | null, x0: number, z0: number): Uint32Array {
  const data = g.getAttribute("position").array as Uint32Array, index = g.getIndex()!.array, out: number[] = [];
  for (let i = 0; i < index.length; i += 6) {
    const first = index[i] * 4, w1 = data[first + 1], kind = TURF[w1 & 1023];
    if (!kind || ((w1 >>> 16) & 7) !== 2) continue;
    const at = (index[i] - ((w1 >>> 22) & 3)) * 4, word = (c: number, k: number): number => data[at + c * 4 + k];
    const x = (word(0, 0) & 1023) >> 4, z = ((word(0, 0) >>> 10) & 1023) >> 4, y = word(0, 0) >>> 24, w = ((word(2, 0) & 1023) >> 4) - x, h = (((word(2, 0) >>> 10) & 1023) >> 4) - z;
    const masks = (word(0, 2) >>> 16) & 255, l = [0, 1, 2, 3].map((c) => word(c, 2) & 0xffff), shade = [0, 1, 2, 3].reduce((s, c) => s | (((word(c, 1) >>> 19) & 3) << (c * 2)), 0);
    for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) {
      // Nothing grows under a mat, a basket or water. Plants stand among the blades.
      const above = world ? world.get(x0 + x + k, y, z0 + z + j) & 0x3ff : 0;
      if (above && blockDef(above).shape !== "plant") continue;
      const south = (u: number): number => mix16(l[0], l[1], u), north = (u: number): number => mix16(l[3], l[2], u);
      const corner = (u: number, v: number): number => (w === 1 && h === 1 ? l[v ? (u ? 2 : 3) : u ? 1 : 0] : mix16(south((k + u) / w), north((k + u) / w), (j + v) / h));
      out.push((x + k) | ((z + j) << 5) | (y << 10) | (kind << 18) | (masks << 20), (corner(0, 0) | (corner(1, 0) << 16)) >>> 0, (corner(1, 1) | (corner(0, 1) << 16)) >>> 0, shade);
    }
  }
  return Uint32Array.from(out);
}
