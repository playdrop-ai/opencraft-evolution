/** Loaded chunks: flat arrays of blocks and light, plus cell lookups in world coordinates. Used on both threads. */
import { CHUNK, HEIGHT, type BlockState } from "../contract";
import { BLOCK } from "../content/blocks";

export const CELLS = CHUNK * CHUNK * HEIGHT;
export const OPEN_SKY = 0xf000;
/** Numeric chunk key, cheaper than text in hot lookups. Valid for chunk coordinates within +-32768. */
export const keyOf = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
export const keyX = (key: number): number => Math.floor(key / 65536) - 32768;
export const keyZ = (key: number): number => (key % 65536) - 32768;

export class Chunk {
  /** Neighbours toward +X, -X, +Z, -Z, or null while not loaded. */
  readonly near: (Chunk | null)[] = [null, null, null, null];
  /** Place in the store's slot table, so a cell anywhere packs into one integer. */
  slot = -1;
  lit = false;
  /** Light changed since last cleared: 1 anywhere, 2 at x 0, 4 at x 15, 8 at z 0, 16 at z 15. */
  touched = 0;
  constructor(
    readonly cx: number, readonly cz: number,
    readonly blocks: Uint16Array, public light: Uint16Array,
    /** Highest non-air cell per column. */
    readonly tops: Uint8Array,
  ) {}
}

export function topsOf(blocks: Uint16Array): Uint8Array {
  const tops = new Uint8Array(256);
  for (let i = 0; i < 256; i++) tops[i] = topOf(blocks, i, HEIGHT - 1);
  return tops;
}
export function topOf(blocks: Uint16Array, column: number, from: number): number {
  let y = from;
  while (y > 0 && blocks[(y << 8) | column] === 0) y--;
  return y;
}

export class ChunkStore {
  readonly map = new Map<number, Chunk>();
  readonly slots: (Chunk | null)[] = [];
  private readonly spare: number[] = [];
  // The last chunk touched answers most lookups in physics and raycasts.
  private last: Chunk | null = null;

  at(cx: number, cz: number): Chunk | null {
    const l = this.last;
    if (l && l.cx === cx && l.cz === cz) return l;
    const c = this.map.get(keyOf(cx, cz)) ?? null;
    if (c) this.last = c;
    return c;
  }
  add(c: Chunk): void {
    this.remove(c.cx, c.cz);
    this.map.set(keyOf(c.cx, c.cz), c);
    c.slot = this.spare.pop() ?? this.slots.length;
    this.slots[c.slot] = c;
    this.link(c, 0, this.at(c.cx + 1, c.cz)); this.link(c, 1, this.at(c.cx - 1, c.cz));
    this.link(c, 2, this.at(c.cx, c.cz + 1)); this.link(c, 3, this.at(c.cx, c.cz - 1));
  }
  private link(c: Chunk, side: number, other: Chunk | null): void {
    c.near[side] = other;
    if (other) other.near[side ^ 1] = c;
  }
  remove(cx: number, cz: number): boolean {
    const key = keyOf(cx, cz), c = this.map.get(key);
    if (!c) return false;
    for (let s = 0; s < 4; s++) { const n = c.near[s]; if (n) n.near[s ^ 1] = null; }
    this.map.delete(key);
    this.slots[c.slot] = null; this.spare.push(c.slot);
    if (this.last === c) this.last = null;
    return true;
  }

  /** Below the world is solid root; above it and in chunks that are not loaded is air. */
  get(x: number, y: number, z: number): BlockState {
    if (y < 0) return BLOCK.bedrock;
    if (y >= HEIGHT) return 0;
    const c = this.at(x >> 4, z >> 4);
    return c ? c.blocks[(y << 8) | ((z & 15) << 4) | (x & 15)] : 0;
  }
  light(x: number, y: number, z: number): number {
    if (y < 0) return 0;
    const c = y < HEIGHT ? this.at(x >> 4, z >> 4) : null;
    return c ? c.light[(y << 8) | ((z & 15) << 4) | (x & 15)] : OPEN_SKY;
  }
  top(x: number, z: number): number {
    const c = this.at(x >> 4, z >> 4);
    return c ? c.tops[((z & 15) << 4) | (x & 15)] : 0;
  }
  has(x: number, z: number): boolean { return this.at(x >> 4, z >> 4) !== null; }

  /** Writes one cell and keeps the column top right. The caller handles light and edits. */
  write(c: Chunk, index: number, state: BlockState): void {
    c.blocks[index] = state;
    const column = index & 255, y = index >> 8;
    if (state !== 0) { if (y > c.tops[column]) c.tops[column] = y; }
    else if (y === c.tops[column]) c.tops[column] = topOf(c.blocks, column, y);
  }
}
