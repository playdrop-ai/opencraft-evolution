/** Helper for the tests of the land: which places can a body reach on foot? */
import { blockDef } from "../src/content/blocks";
import type { World } from "../src/world";

/** Height of the floor inside a cell, 0-1, or -1 when nothing there can be stood on. */
const floorOf = (w: World, x: number, y: number, z: number): number => w.boxesAt(x, y, z).reduce((m, b) => Math.max(m, b.y1), -1);
const isClear = (w: World, x: number, y: number, z: number): boolean => w.boxesAt(x, y, z).length === 0;
const isWet = (w: World, x: number, y: number, z: number): boolean => blockDef(w.get(x, y, z)).shape === "liquid";

export interface Goal { name: string; x: number; y: number; z: number; near: number }

/**
 * Which goals can be reached from a standing cell with steps and jumps up one block and drops up to three, without
 * swimming. Each goal is looked for on its own, the cells nearest to it first, so a walk of three hundred blocks makes a
 * corridor of land and not all of it.
 */
export function walk(w: World, from: { x: number; y: number; z: number }, goals: readonly Goal[], limit = 260): Set<string> {
  return new Set(goals.filter((g) => reaches(w, from, g, limit)).map((g) => g.name));
}

function reaches(w: World, from: { x: number; y: number; z: number }, g: Goal, limit: number): boolean {
  const start: Cell = [Math.floor(from.x), Math.floor(from.y), Math.floor(from.z), 0], seen = new Set<string>([start.slice(0, 3).join()]);
  // Cells that wait, by what the way through them would cost. A detour counts half, so the search is quick to go round a pond.
  const waiting: Cell[][] = [], put = (c: Cell): void => { const cost = Math.floor(Math.hypot(c[0] - g.x, (c[1] - g.y) * 2, c[2] - g.z) + c[3] * 0.5); (waiting[cost] ??= []).push(c); };
  put(start);
  for (let cost = 0; cost < waiting.length;) {
    const c = waiting[cost]?.pop();
    if (!c) { cost++; continue; }
    const [x, y, z, steps] = c;
    if (Math.abs(x - g.x) + Math.abs(z - g.z) <= g.near && Math.abs(y - g.y) <= 1) return true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (Math.abs(nx - start[0]) > limit || Math.abs(nz - start[2]) > limit) continue;
      w.loadChunk(nx >> 4, nz >> 4);
      for (let ny = y + 1; ny >= y - 3; ny--) {
        if (ny > y && !isClear(w, x, y + 2, z)) continue;                // no room to jump
        if (!standable(w, nx, ny, nz)) { if (ny <= y && !isClear(w, nx, ny, nz)) break; continue; }
        if (ny < y && !isClear(w, nx, y + 1, nz)) break;
        const key = `${nx},${ny},${nz}`;
        if (!seen.has(key)) { seen.add(key); const n: Cell = [nx, ny, nz, steps + 1]; put(n); cost = Math.min(cost, waiting.findIndex((l) => l?.length)); }
        break;
      }
    }
  }
  return false;
}
type Cell = [x: number, y: number, z: number, steps: number];
/** A half step or a paving slab in the cell of the feet is fine. */
function standable(w: World, x: number, y: number, z: number): boolean {
  const low = floorOf(w, x, y, z);
  return low <= 0.5 && !isWet(w, x, y, z) && isClear(w, x, y + 1, z) && (low > 0 || floorOf(w, x, y - 1, z) === 1) && (low <= 0 || isClear(w, x, y + 2, z));
}
