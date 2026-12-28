/** One chunk being built, addressed in world coordinates. Writes outside the chunk are dropped. */
import { CHUNK, HEIGHT, stateId, type BlockState } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { SHAPE, SWAYS, ShapeCode } from "../blockinfo";

export class Canvas {
  constructor(readonly blocks: Uint16Array, readonly x0: number, readonly z0: number) {}
  inside(x: number, z: number): boolean { return x >= this.x0 && x < this.x0 + CHUNK && z >= this.z0 && z < this.z0 + CHUNK; }
  private index(x: number, y: number, z: number): number { return (y << 8) | ((z - this.z0) << 4) | (x - this.x0); }
  get(x: number, y: number, z: number): BlockState {
    return this.inside(x, z) && y >= 0 && y < HEIGHT ? this.blocks[this.index(x, y, z)] : 0;
  }
  set(x: number, y: number, z: number, state: BlockState): void {
    if (y < 1 || y >= HEIGHT || !this.inside(x, z)) return;
    const i = this.index(x, y, z);
    if (stateId(this.blocks[i]) !== BLOCK.bedrock) this.blocks[i] = state;
  }
  /** Fills only air and plants: leaves grow around what stands there. */
  leaf(x: number, y: number, z: number, state: BlockState): void {
    if (y < 1 || y >= HEIGHT || !this.inside(x, z)) return;
    const i = this.index(x, y, z), s = SHAPE[stateId(this.blocks[i])];
    if (s === ShapeCode.Air || s === ShapeCode.Plant) this.blocks[i] = state;
  }
  /** A trunk or a bough also takes the place of leaves, whichever tree grew them. */
  log(x: number, y: number, z: number, state: BlockState): void {
    if (y < 1 || y >= HEIGHT || !this.inside(x, z)) return;
    const i = this.index(x, y, z), id = stateId(this.blocks[i]);
    if (id === 0 || SWAYS[id]) this.blocks[i] = state;
  }
  /** Calls back for every column of this chunk within `reach` of a point. */
  columns(cx: number, cz: number, reach: number, visit: (x: number, z: number, dx: number, dz: number) => void): void {
    const xa = Math.max(this.x0, Math.floor(cx - reach)), xb = Math.min(this.x0 + CHUNK - 1, Math.ceil(cx + reach));
    const za = Math.max(this.z0, Math.floor(cz - reach)), zb = Math.min(this.z0 + CHUNK - 1, Math.ceil(cz + reach));
    for (let z = za; z <= zb; z++) for (let x = xa; x <= xb; x++) visit(x, z, x - cx, z - cz);
  }
}
