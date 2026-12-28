/** Growing vertex and index buffers in the layout described by RegionMesh in src/contract.ts. */
import type { MeshBucket } from "../contract";

/**
 * A MeshBucket whose index lists faces that see any sky light first. Far regions can draw only the first
 * `surfaceIndex` indices and skip every cave wall.
 */
export interface WorldBucket extends MeshBucket { surfaceIndex: number }

/** Contract word 1: state | face << 16 | AO << 19 | sway << 21 | corner << 22 | crown << 24. */
export const word1 = (state: number, face: number, ao: number, sway: number, corner: number, crown = 0): number =>
  (state | (face << 16) | (ao << 19) | (sway << 21) | (corner << 22) | (crown << 24)) >>> 0;

/**
 * How a corner of the grid lies on a crown, from which of the eight cells around it are filled (bit 0 is the one toward -X, -Y
 * and -Z, 1 stands for +X, 2 for +Y and 4 for +Z). Two bits each: which way the crown lies along x, y and z, 0 toward minus, 1
 * neither, 2 toward plus, and how bare the corner is: 1 where the outline of a tier steps in, 2 along an outer edge, 3 at an
 * outer corner. 0 on a side, in a hollow and inside. It asks for the place alone, so all faces that meet there are told the
 * same, and a look that moves such corners (Toon rounds far crowns off) tears nothing open.
 */
export const crownCode = Uint8Array.from({ length: 256 }, (_, cells) => {
  const way = [0, 0, 0]; let n = 0;
  for (let c = 0; c < 8; c++) if ((cells >> c) & 1) { n++; for (let a = 0; a < 3; a++) way[a] += (c >> a) & 1 ? 1 : -1; }
  const bare = n === 1 ? 3 : n === 2 && way.filter(Boolean).length === 2 ? 2 : n === 3 ? 1 : 0;
  return bare ? (Math.sign(way[0]) + 1) | ((Math.sign(way[1]) + 1) << 2) | ((Math.sign(way[2]) + 1) << 4) | (bare << 6) : 0;
});

const NO_CROWN = [0, 0, 0, 0];

/** Faces whose corners run counter-clockwise when listed as they are; the others are listed in reverse. */
const NATURAL = [false, true, false, true, true, false, true];

export class QuadBuilder {
  private data = new Uint32Array(4096 * 16);
  private open = new Uint32Array(4096 * 6);
  private buried = new Uint32Array(1024 * 6);
  private quads = 0;
  private openAt = 0;
  private buriedAt = 0;

  reset(): void { this.quads = this.openAt = this.buriedAt = 0; }
  get count(): number { return this.quads; }

  /**
   * One quad. Corners go (-u,-v), (+u,-v), (+u,+v), (-u,+v). Positions and texture coordinates are sixteenths;
   * `light` holds four contract light words, `ao` four levels, `masks` is exposed | material << 4, `crown` four `crownCode`s.
   */
  add(
    face: number, state: number, masks: number, sway: number,
    x: ArrayLike<number>, y: ArrayLike<number>, z: ArrayLike<number>, u: ArrayLike<number>, v: ArrayLike<number>,
    ao: ArrayLike<number>, light: ArrayLike<number>, crown: ArrayLike<number> = NO_CROWN,
  ): void {
    if ((this.quads + 1) * 16 > this.data.length) this.data = grown(this.data);
    const d = this.data;
    let at = this.quads * 16, sky = 0;
    for (let c = 0; c < 4; c++) {
      d[at++] = (x[c] | (z[c] << 10) | (Math.min(y[c], 2047) << 20)) >>> 0;
      d[at++] = word1(state, face, ao[c], (sway >> c) & 1, c, crown[c]);
      d[at++] = (light[c] | (masks << 16)) >>> 0;
      d[at++] = (u[c] | (v[c] << 16)) >>> 0;
      sky |= light[c] >> 12;
    }
    // Split along the diagonal that keeps the darker corner on its own, so shading stays even.
    const weight = (c: number): number => ao[c] * 16 + (light[c] >> 12);
    const flip = weight(0) + weight(2) < weight(1) + weight(3);
    const b = this.quads * 4, first = flip ? 1 : 0;
    const p = b + first, q = b + first + 1, r = b + ((first + 2) & 3), s = b + ((first + 3) & 3);
    const natural = NATURAL[face];
    let list = sky ? this.open : this.buried, n = sky ? this.openAt : this.buriedAt;
    if (n + 6 > list.length) { list = grown(list); if (sky) this.open = list; else this.buried = list; }
    list[n++] = p; list[n++] = natural ? q : r; list[n++] = natural ? r : q;
    list[n++] = p; list[n++] = natural ? r : s; list[n++] = natural ? s : r;
    if (sky) this.openAt = n; else this.buriedAt = n;
    this.quads++;
  }

  /** Copies out exact-size arrays that can be transferred between threads. */
  finish(): WorldBucket {
    const index = new Uint32Array(this.openAt + this.buriedAt);
    index.set(this.open.subarray(0, this.openAt));
    index.set(this.buried.subarray(0, this.buriedAt), this.openAt);
    return { data: this.data.slice(0, this.quads * 16), index, quads: this.quads, surfaceIndex: this.openAt };
  }
}
function grown(a: Uint32Array): Uint32Array<ArrayBuffer> { const b = new Uint32Array(a.length * 2); b.set(a); return b; }
