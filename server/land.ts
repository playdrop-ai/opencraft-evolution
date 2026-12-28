/**
 * The room's copy of the world. It notes every cell that changes, whoever changes it, and keeps only the chunks near
 * somebody in memory.
 */
import { CHUNK, type BlockState } from "../src/contract";
import type { CellChange } from "../src/net/edits";
import { World } from "../src/world";
import { keyOf } from "../src/world/chunks";

/** Chunks kept around each maker, and how much farther one has to be before it is let go. */
const NEAR = 3, KEEP = 5;
/** Calls of follow() between two looks at what can go. */
const TIDY = 20;

export class Land extends World {
  /** Changed cells since the last call to take(), newest state of each. */
  private changed = new Map<string, CellChange>();
  /** Whose work the cells that change right now are: a maker's or a creature's id, or 0 for the world itself. */
  by = 0;
  /** Cells that may differ from the generated land. Beyond it only cells that already differ can change. */
  limit = Infinity;
  /** The store has no room for this world to grow, which counts as having reached the limit. */
  tight = false;
  private followed = 0;

  override setBlock(x: number, y: number, z: number, state: BlockState): boolean {
    const cells = this.edits.size;
    if (this.full && !this.edited(x, y, z)) return false;
    const before = this.get(x, y, z);
    if (!super.setBlock(x, y, z, state)) return false;
    // An entry leaves the list exactly when its cell is back to how the land was made.
    if (before !== state) this.changed.set(`${x},${y},${z}`, { x, y, z, state, gone: this.edits.size < cells, ...(this.by ? { by: this.by } : {}) });
    return true;
  }
  /** Whether a cell differs from the generated land. */
  edited(x: number, y: number, z: number): boolean { return this.change(x, y, z) !== undefined; }
  /** What stands in a cell that differs from the generated land, also where no chunk is loaded. */
  change(x: number, y: number, z: number): BlockState | undefined {
    const entry = this.edits["chunks"].get(keyOf(x >> 4, z >> 4))?.get((y << 8) | ((z & 15) << 4) | (x & 15));
    return entry === undefined ? undefined : entry % 65536;
  }
  /** What the generated land had in a cell that differs from it. Undefined where nothing differs, or while nobody has been near enough to know. */
  origin(x: number, y: number, z: number): BlockState | undefined {
    const entry = this.edits["chunks"].get(keyOf(x >> 4, z >> 4))?.get((y << 8) | ((z & 15) << 4) | (x & 15));
    return entry === undefined || entry < 65536 ? undefined : Math.floor(entry / 65536) - 1;
  }
  get full(): boolean { return this.tight || this.edits.size >= this.limit; }
  /** Lets one piece of work change cells although the land is full. For the few that must stay in step with something else. */
  beyond(work: () => void): void {
    const { tight, limit } = this;
    this.tight = false; this.limit = Infinity;
    try { work(); } finally { this.tight = tight; this.limit = limit; }
  }
  take(): CellChange[] {
    if (!this.changed.size) return [];
    const out = [...this.changed.values()];
    this.changed = new Map();
    return out;
  }

  /** Makes sure somebody has ground under and right around them. */
  ground(x: number, z: number): void { this.load(x, z, 1); }

  /** Brings in chunks around the given points, nearest first, for at most `ms`. Now and then it forgets what nobody is near. */
  follow(points: readonly { x: number; z: number }[], ms: number): void {
    // Before anything comes in: with eight makers flying about the time below is always used up.
    if (points.length && this.followed++ % TIDY === 0) this.forget(points);
    const end = performance.now() + ms;
    for (let ring = 0; ring <= NEAR; ring++) for (const p of points) {
      const cx = Math.floor(p.x / CHUNK), cz = Math.floor(p.z / CHUNK);
      for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring || this.store.at(cx + dx, cz + dz)) continue;
        this.loadChunk(cx + dx, cz + dz);
        if (performance.now() > end) return;
      }
    }
  }
  private forget(points: readonly { x: number; z: number }[]): void {
    for (const c of [...this.store.map.values()]) {
      if (points.every((p) => Math.max(Math.abs(c.cx - Math.floor(p.x / CHUNK)), Math.abs(c.cz - Math.floor(p.z / CHUNK))) > KEEP)) this.unloadChunk(c.cx, c.cz);
    }
  }
}
