/**
 * Finding a way on foot: round obstacles, up one block, down no more than three, never into lava, onto a cactus or over a cliff.
 * The search is small and bounded. Where it finds no way it gives the way to the place nearest to the goal.
 */
import { blockDef } from "../../content/blocks";
import type { WorldPort } from "../world-port";
import { isAjar, isFenced, isLiquid, isOpen, LAVA, WATER } from "../variants";
import { stateId, type BlockState } from "../../contract";

export type Step = [x: number, y: number, z: number];
/** Half the width and height of the box that is searched, and the most places looked at. */
const WIDE = 24, HIGH = 10, SIDE = WIDE * 2 + 1, LAYER = SIDE * SIDE, CELLS = LAYER * (HIGH * 2 + 1), MOST = 420;
/** How deep a step down may be. */
export const DROP_DOWN = 3;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

const HURTS = (s: BlockState) => blockDef(s).hurts !== undefined || stateId(s) === LAVA;
/** Whether a body can be in a cell: nothing solid there but an open door, an open gate or a thin layer. */
export function open(w: WorldPort, x: number, y: number, z: number): boolean {
  const s = w.get(x, y, z);
  if (s === 0) return true;
  const d = blockDef(s);
  return !HURTS(s) && (!d.solid || d.shape === "layer" || ((d.shape === "door" || d.shape === "gate") && isOpen(s)));
}
/** Whether something can stand in a cell: room for so many cells of body, and firm ground or, for waders, water below or around. */
export function stands(w: WorldPort, x: number, y: number, z: number, tall: number, wade: boolean): boolean {
  for (let h = 0; h < tall; h++) if (!open(w, x, y + h, z)) return false;
  if (isLiquid(w.get(x, y, z))) return wade && stateId(w.get(x, y, z)) === WATER;
  const s = w.get(x, y - 1, z), d = blockDef(s);
  if (isLiquid(s)) return wade && stateId(s) === WATER;
  // Fences and walls are taller than their cell, so nobody walks over them.
  if (!d.solid || HURTS(s) || isFenced(s) || isAjar(s)) return false;
  // A cactus stings whoever brushes past it.
  return SIDES.every(([a, b]) => blockDef(w.get(x + a, y, z + b)).hurts === undefined);
}
/** The cell reached by one step to the side, or -1 where there is none. */
function reach(w: WorldPort, x: number, y: number, z: number, nx: number, nz: number, tall: number, wade: boolean): number {
  if (!w.isLoaded(nx, nz)) return -1;
  if (stands(w, nx, y, nz, tall, wade)) return y;
  // Up one: the head needs room above the place it leaves as well.
  if (open(w, x, y + tall, z) && stands(w, nx, y + 1, nz, tall, wade)) return y + 1;
  for (let h = 0; h < tall; h++) if (!open(w, nx, y + h, nz)) return -1;
  for (let d = 1; d <= DROP_DOWN; d++) { if (stands(w, nx, y - d, nz, tall, wade)) return y - d; if (!open(w, nx, y - d, nz)) return -1; }
  return -1;
}

const cost = new Float32Array(CELLS), from = new Int32Array(CELLS), stamp = new Int32Array(CELLS);
let run = 0;
const heap: number[] = [], rank: number[] = [];
function push(cell: number, r: number): void {
  let i = heap.length; heap.push(cell); rank.push(r);
  while (i > 0) { const up = (i - 1) >> 1; if (rank[up] <= r) break; heap[i] = heap[up]; rank[i] = rank[up]; i = up; }
  heap[i] = cell; rank[i] = r;
}
function pop(): number {
  const top = heap[0], cell = heap.pop()!, r = rank.pop()!, n = heap.length;
  if (n) {
    let i = 0;
    for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && rank[k + 1] < rank[k]) k++; if (rank[k] >= r) break; heap[i] = heap[k]; rank[i] = rank[k]; i = k; }
    heap[i] = cell; rank[i] = r;
  }
  return top;
}
/** The cell somebody stands in, also on a slab or half way up a step. */
export const cellOf = (x: number, y: number, z: number): Step => [Math.floor(x), Math.floor(y + 0.5), Math.floor(z)];

/** Steps from one place to another, without the first cell. Empty when there is nowhere to go. */
export function findWay(w: WorldPort, a: Step, b: Step, tall: number, wade: boolean, most = 32): Step[] {
  const [ox, oy, oz] = a, index = (x: number, y: number, z: number) => ((y - oy + HIGH) * SIDE + z - oz + WIDE) * SIDE + x - ox + WIDE;
  const far = (x: number, y: number, z: number) => Math.abs(x - b[0]) + Math.abs(z - b[2]) + Math.abs(y - b[1]) * 0.5;
  run++; heap.length = rank.length = 0;
  const start = index(ox, oy, oz);
  cost[start] = 0; from[start] = -1; stamp[start] = run; push(start, far(ox, oy, oz));
  let best = start, near = far(ox, oy, oz);
  for (let n = 0; n < MOST && heap.length; n++) {
    const at = pop(), x = at % SIDE - WIDE + ox, z = Math.floor(at / SIDE) % SIDE - WIDE + oz, y = Math.floor(at / LAYER) - HIGH + oy, h = far(x, y, z);
    if (h < near) { near = h; best = at; }
    if (h < 1) break;
    for (const [i, k] of SIDES) {
      const nx = x + i, nz = z + k;
      if (Math.abs(nx - ox) > WIDE || Math.abs(nz - oz) > WIDE) continue;
      const ny = reach(w, x, y, z, nx, nz, tall, wade);
      if (ny < 0 || Math.abs(ny - oy) > HIGH) continue;
      const to = index(nx, ny, nz), c = cost[at] + 1 + Math.abs(ny - y) * 0.5 + (isLiquid(w.get(nx, ny, nz)) ? 2 : 0);
      if (stamp[to] === run && cost[to] <= c) continue;
      stamp[to] = run; cost[to] = c; from[to] = at; push(to, c + far(nx, ny, nz));
    }
  }
  const way: Step[] = [];
  for (let at = best; at !== start; at = from[at]) way.push([at % SIDE - WIDE + ox, Math.floor(at / LAYER) - HIGH + oy, Math.floor(at / SIDE) % SIDE - WIDE + oz]);
  return way.reverse().slice(0, most);
}

/** Whether somebody can simply walk from one place to another without looking for a way. */
export function straight(w: WorldPort, x: number, y: number, z: number, tx: number, tz: number, tall: number, wade: boolean): boolean {
  const dx = tx - x, dz = tz - z, d = Math.sqrt(dx * dx + dz * dz), n = Math.ceil(d / 0.4);
  if (d > 20) return false;
  let [cx, cy, cz] = cellOf(x, y, z);
  for (let i = 1; i <= n; i++) {
    const nx = Math.floor(x + dx * i / n), nz = Math.floor(z + dz * i / n);
    if (nx === cx && nz === cz) continue;
    // Across a corner both neighbours have to be free, or the body would catch on it.
    if (nx !== cx && nz !== cz && (reach(w, cx, cy, cz, nx, cz, tall, wade) !== cy || reach(w, cx, cy, cz, cx, nz, tall, wade) !== cy)) return false;
    const ny = reach(w, cx, cy, cz, nx, nz, tall, wade);
    if (ny < 0) return false;
    cx = nx; cy = ny; cz = nz;
  }
  return true;
}
