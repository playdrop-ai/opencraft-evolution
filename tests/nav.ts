/**
 * Route finding for the bot: walk, hop, drop, swim, dig through and pillar up, all priced in seconds. It reads loaded
 * blocks only, but it reads them through walls, which no player can.
 */
import { stateId, type BlockState } from "../src/contract";
import { BLOCK, BLOCKS, blockDef } from "../src/content/blocks";
import { digSeconds, type ToolDef } from "../src/content/items";
import { isUpper } from "../src/world/variants";
import type { World } from "../src/world";

export const FREE = 0, WATER = 1, CUBE = 2, HALF = 3, ODD = 4, FIXED = 5;
const KIND = new Uint8Array(1024).fill(FIXED);
for (const b of BLOCKS) {
  KIND[b.id] = b.key === "water" ? WATER : b.toughness === Infinity ? FIXED : !b.solid ? FREE
    : b.shape === "cube" ? CUBE : b.shape === "half" ? HALF : b.shape === "flat" ? FREE : ODD;
}
KIND[0] = FREE;

export type Move = "walk" | "hop" | "drop" | "swim" | "dig" | "pillar";
export interface Step { x: number; y: number; z: number; move: Move }
export interface Hint {
  x: number; y: number; z: number; reach: number;
  /** Tolerance in height when it differs from the flat one. */
  reachY?: number;
  /** Above 1 the search hurries toward the goal and may miss the cheapest way. */
  greed?: number;
}
export interface RouteOptions {
  /** Best tool in the pack for each block family, or none. */
  tool(kind: string): ToolDef | undefined;
  pillar?: boolean;
  /** No digging at all: how far a walker gets. */
  noDig?: boolean;
  limit?: number;
}
export const keyAt = (x: number, y: number, z: number) => `${x},${y},${z}`;

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const PACE = 1 / 5.8;

export class Nav {
  /** Cells the bot will not dig: its own camp and the Waylamp sites. */
  readonly keep = new Set<string>();
  /** Nodes opened by the last search. */
  opened = 0;
  constructor(readonly world: World) {}

  kind(x: number, y: number, z: number): number {
    if (y < 1 || y > 126) return y > 126 ? FREE : FIXED;
    if (!this.world.isLoaded(x, z)) return FIXED;
    const s = this.world.get(x, y, z), k = KIND[stateId(s)];
    return k === HALF && isUpper(s) ? ODD : k;
  }
  /** Seconds to empty a cell, 0 when a body passes already. */
  private clear(x: number, y: number, z: number, o: RouteOptions, price: Map<number, number>): number {
    const k = this.kind(x, y, z);
    if (k <= WATER) return 0;
    if (k === FIXED || o.noDig) return Infinity;
    if (this.keep.size && this.keep.has(keyAt(x, y, z))) return Infinity;
    const s: BlockState = this.world.get(x, y, z), id = stateId(s);
    const t = price.get(id) ?? digSeconds(s, o.tool(blockDef(s).tool)).time + 0.3;
    price.set(id, t);
    // Opening a wall beside water lets it in.
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) if (this.kind(x + a, y + b, z + c) === WATER) return t + 12;
    return t;
  }

  /** Cheapest route from a standing cell to the first cell that meets `goal`, or null. */
  route(from: { x: number; y: number; z: number }, goal: (x: number, y: number, z: number) => boolean, hint: Hint, o: RouteOptions): { steps: Step[]; seconds: number } | null {
    const limit = o.limit ?? 90_000, price = new Map<number, number>();
    const ox = from.x - 512, oz = from.z - 512;
    const xs: number[] = [], ys: number[] = [], zs: number[] = [], g: number[] = [], back: number[] = [], move: Move[] = [];
    const seen = new Map<number, number>(), done: boolean[] = [], heap = new Heap();
    const greed = hint.greed ?? 1.15, tall = hint.reachY ?? hint.reach;
    const guess = (x: number, y: number, z: number) => {
      const dx = Math.abs(x - hint.x), dz = Math.abs(z - hint.z), flat = Math.max(0, Math.sqrt(dx * dx + dz * dz) - hint.reach);
      return flat * PACE * greed + Math.max(0, Math.abs(y - hint.y) - tall) * 0.3 * greed;
    };
    const push = (x: number, y: number, z: number, cost: number, parent: number, m: Move) => {
      if (!(cost < Infinity) || Math.abs(x - from.x) > 500 || Math.abs(z - from.z) > 500) return;
      const key = ((x - ox) * 1024 + (z - oz)) * 128 + y, at = seen.get(key);
      if (at !== undefined) {
        if (done[at] || g[at] <= cost) return;
        g[at] = cost; back[at] = parent; move[at] = m; heap.push(cost + guess(x, y, z), at);
        return;
      }
      const n = xs.length;
      seen.set(key, n); xs.push(x); ys.push(y); zs.push(z); g.push(cost); back.push(parent); move.push(m); done.push(false);
      heap.push(cost + guess(x, y, z), n);
    };
    push(from.x, from.y, from.z, 0, -1, "walk");
    this.opened = 0;
    for (let n = heap.pop(); n >= 0; n = heap.pop()) {
      if (done[n]) continue;
      done[n] = true;
      const x = xs[n], y = ys[n], z = zs[n], c = g[n];
      if (goal(x, y, z)) {
        const steps: Step[] = [];
        for (let i = n; back[i] >= 0; i = back[i]) steps.push({ x: xs[i], y: ys[i], z: zs[i], move: move[i] });
        return { steps: steps.reverse(), seconds: c };
      }
      if (++this.opened > limit) return null;
      const clear = (a: number, b: number, d: number) => this.clear(a, b, d, o, price);
      const here = this.kind(x, y, z), wet = here === WATER, raised = here === HALF ? 1 : 0;
      const slow = wet ? (this.kind(x, y + 1, z) === WATER ? 7 : 1.8) : 1;
      for (const [a, b] of SIDES) {
        const tx = x + a, tz = z + b, feet = this.kind(tx, y, tz), under = this.kind(tx, y - 1, tz), head = clear(tx, y + 1, tz);
        if (feet === HALF) push(tx, y, tz, c + PACE * slow + head + clear(tx, y + 2, tz), n, "walk");
        else if (head < Infinity) {
          const open = head + clear(tx, y, tz) + (raised ? clear(tx, y + 2, tz) : 0);
          if (feet === WATER) push(tx, y, tz, c + PACE * 1.8 + open, n, "swim");
          else if (under === CUBE) push(tx, y, tz, c + PACE * slow + open, n, "walk");
          else if (open < Infinity && under !== ODD && under !== FIXED) this.fall(tx, y, tz, raised, (ty, m) => push(tx, ty, tz, c + PACE * slow + open + 0.1 + (y - ty) * 0.07, n, m));
          else if (under === FIXED && this.standsOnFixed(tx, y - 1, tz)) push(tx, y, tz, c + PACE * slow + open, n, "walk");
        }
        if (feet === CUBE || (feet === FIXED && this.standsOnFixed(tx, y, tz))) push(tx, y + 1, tz, c + 0.42 * slow + clear(x, y + 2, z) + head + clear(tx, y + 2, tz), n, "hop");
      }
      for (const [a, b] of CORNERS) {
        const tx = x + a, tz = z + b;
        if (raised || this.kind(tx, y, tz) > WATER || this.kind(tx, y + 1, tz) > WATER) continue;
        if (this.kind(x + a, y, z) > WATER || this.kind(x + a, y + 1, z) > WATER || this.kind(x, y, z + b) > WATER || this.kind(x, y + 1, z + b) > WATER) continue;
        const f = this.kind(tx, y, tz);
        if (f === WATER) push(tx, y, tz, c + PACE * 2.55, n, "swim");
        else if (this.kind(tx, y - 1, tz) === CUBE) push(tx, y, tz, c + PACE * 1.414 * slow, n, "walk");
      }
      if (wet) {
        const up = this.kind(x, y + 1, z), down = this.kind(x, y - 1, z);
        if (up === WATER && this.kind(x, y + 2, z) <= WATER) push(x, y + 1, z, c + 0.3, n, "swim");
        if (down === WATER) push(x, y - 1, z, c + 0.6, n, "swim");
      } else {
        const below = this.kind(x, y - 1, z);
        if (here !== HALF && below !== FREE) { const t = clear(x, y - 1, z); if (t < Infinity) this.fall(x, y, z, 0, (ty) => push(x, ty, z, c + t + 0.15 + (y - ty) * 0.07, n, "dig"), true); }
        if (o.pillar && here === FREE) push(x, y + 1, z, c + 1.1 + clear(x, y + 2, z), n, "pillar");
      }
    }
    return null;
  }
  private standsOnFixed(x: number, y: number, z: number): boolean { return stateId(this.world.get(x, y, z)) === BLOCK.bedrock; }

  /** Where a body lands that leaves its ledge at height y. Dry falls stay under the height that hurts. */
  private fall(x: number, y: number, z: number, raised: number, land: (y: number, m: Move) => void, first = false): void {
    for (let k = 1; k < 30; k++) {
      const at = this.kind(x, y - k, z);
      if (first && k === 1) { if (this.kind(x, y - 2, z) === CUBE || (this.kind(x, y - 2, z) === FIXED && this.standsOnFixed(x, y - 2, z))) { land(y - 1, "drop"); return; } continue; }
      if (at === WATER) { const below = this.kind(x, y - k - 1, z); if (k <= 3 || below === at) land(y - k, "swim"); return; }
      if (at === HALF) { if (k <= 4 - raised) land(y - k, "drop"); return; }
      if (at !== FREE) return;
      if (this.kind(x, y - k - 1, z) === CUBE) { if (k <= 4 - raised) land(y - k, "drop"); return; }
    }
  }
}

/** Smallest number first. */
class Heap {
  private readonly cost: number[] = [];
  private readonly item: number[] = [];
  push(cost: number, item: number): void {
    let i = this.cost.length;
    this.cost.push(cost); this.item.push(item);
    while (i > 0) { const p = (i - 1) >> 1; if (this.cost[p] <= cost) break; this.cost[i] = this.cost[p]; this.item[i] = this.item[p]; i = p; }
    this.cost[i] = cost; this.item[i] = item;
  }
  pop(): number {
    if (!this.cost.length) return -1;
    const out = this.item[0], cost = this.cost.pop()!, item = this.item.pop()!, n = this.cost.length;
    if (n) {
      let i = 0;
      for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && this.cost[k + 1] < this.cost[k]) k++; if (this.cost[k] >= cost) break; this.cost[i] = this.cost[k]; this.item[i] = this.item[k]; i = k; }
      this.cost[i] = cost; this.item[i] = item;
    }
    return out;
  }
}
