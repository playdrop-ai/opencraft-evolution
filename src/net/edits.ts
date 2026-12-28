/**
 * Block changes on the wire: every cell the room changed in one step, in order. Who changed them follows as runs of
 * neighbours in that order, and is left out when nobody did.
 */
import type { BlockState } from "../contract";
import { ByteReader, ByteWriter } from "./bytes";

export interface CellChange {
  x: number; y: number; z: number; state: BlockState;
  /** The cell is back to how the land was made, so it leaves the list of edits. */
  gone: boolean;
  /** Who did it: a maker by their id in the room, a creature by its own. Missing where the world did it by itself, or where nobody remembers. */
  by?: number;
}
export interface EditBatch { /** Counts the steps that changed something. */ rev: number; cells: CellChange[] }

export function encodeChanges(b: EditBatch): Uint8Array {
  const w = new ByteWriter(16 + b.cells.length * 8);
  w.uint(b.rev).uint(b.cells.length);
  let x = 0, z = 0;
  for (const c of b.cells) { w.int(c.x - x).int(c.z - z).byte(c.y | (c.gone ? 128 : 0)).uint(c.state); x = c.x; z = c.z; }
  if (b.cells.some((c) => c.by)) for (let i = 0; i < b.cells.length;) {
    const by = b.cells[i].by ?? 0, from = i;
    while (i < b.cells.length && (b.cells[i].by ?? 0) === by) i++;
    w.uint(by).uint(i - from);
  }
  return w.done();
}
export function decodeChanges(bytes: Uint8Array): EditBatch {
  const r = new ByteReader(bytes), rev = r.uint(), count = r.uint(), cells: CellChange[] = [];
  let x = 0, z = 0;
  for (let i = 0; i < count; i++) {
    x += r.int(); z += r.int();
    const y = r.byte();
    cells.push({ x, y: y & 127, z, state: r.uint(), gone: y > 127 });
  }
  if (r.left) for (let i = 0; i < count;) {
    const by = r.uint(), end = i + r.uint();
    if (end <= i || end > count) throw new Error("message names makers of cells it does not hold");
    for (; i < end; i++) if (by) cells[i].by = by;
  }
  r.end();
  return { rev, cells };
}
