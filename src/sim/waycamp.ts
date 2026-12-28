/**
 * Old camps beside the trails. Once the first Waylamp burns, one stands half way along the trail to every other: a dark lamp
 * and a chest. Nothing new to learn there. A touch wakes the lamp, as at home, and a chest nobody placed is a find. It
 * breaks the longest walk of the first act in two and leaves part of the next Wayspark.
 */
import { makeState, stateId } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import type { Sim } from "./sim";
import type { WaylampSite } from "./waylamps";
import { DEEP, ringLit } from "./ring";
import { AIR, isDimmed, isLamp, isLiquid, setDimmed } from "./variants";

export interface Waycamp {
  /** The cell of its lamp. */
  x: number; y: number; z: number;
  /** The cell of its chest, or null where there was no room for one. */
  box: [number, number, number] | null;
  /** Somebody has woken the lamp, or taken it along. */
  found: boolean;
}

/** Ground cell of a column within three of a height, or -1. Leaves, water and anything built there do not count. */
export function verge(sim: Sim, x: number, y: number, z: number): number {
  for (const dy of [0, 1, -1, 2, -2, 3, -3]) {
    const s = sim.world.get(x, y + dy, z), above = sim.world.get(x, y + dy + 1, z), d = blockDef(s);
    if (["earth", "sand", "rock"].includes(d.family) && d.solid && (above === AIR || blockDef(above).yields && !isLiquid(above))) return y + dy;
  }
  return -1;
}
/** A lamp already standing in a column within four of a height, or -1. */
export function lampIn(sim: Sim, x: number, y: number, z: number): number {
  for (const dy of [1, 2, 0, 3, -1, 4, -2]) if (isLamp(sim.world.get(x, y + dy, z))) return y + dy;
  return -1;
}

const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** The surface of open water in a column, for trails that cross a lake on boards, or -1. */
function lake(sim: Sim, x: number, y: number, z: number): number {
  for (let h = y + 1; h > y - 6; h--) if (isLiquid(sim.world.get(x, h, z)) && sim.world.get(x, h + 1, z) === AIR) return h;
  return -1;
}

function raise(sim: Sim, w: WaylampSite): void {
  const road = sim.world.roads?.[w.index];
  if (!road?.length) return;
  // The middle of the trail first, then the spots around it, until one has firm ground.
  const mid = road.length >> 1;
  for (const i of [mid, mid + 1, mid - 1, mid + 2, mid - 2, mid + 3, mid - 3]) {
    if (!road[i]) continue;
    const { x, y, z } = road[i];
    if (![[-2, -2], [2, -2], [-2, 2], [2, 2]].every(([a, b]) => sim.world.isLoaded(x + a, z + b))) return;    // wait for it
    // A room that was loaded again finds the camp standing.
    const have = lampIn(sim, x, y, z);
    if (have > 0) {
      w.camp = { x, y: have, z, box: null, found: !isDimmed(sim.world.get(x, have, z)) };
      for (const [a, b] of BESIDE) for (let h = have - 1; h <= have + 1; h++) if (stateId(sim.world.get(x + a, h, z + b)) === BLOCK.chest) w.camp.box = [x + a, h, z + b];
      return;
    }
    const g = verge(sim, x, y, z);
    if (g > 0) return settle(sim, w, x, g, z);
  }
  // Nothing but water: two stones in the lake beside the boards carry the lamp and the chest.
  const { x, y, z } = road[mid], h = lake(sim, x, y, z);
  if (h < 0) return;
  // The beams of the boards may stand on one side.
  const side = BESIDE.find(([a, b]) => lake(sim, x + a, h, z + b) === h);
  for (const s of [[0, 0], side]) if (s) sim.setBlock(x + s[0], h, z + s[1], makeState(BLOCK.stone_bricks), 0);
  settle(sim, w, x, h, z);
}
/** Sets the lamp on the ground cell given, and the chest beside it, level with the lamp if it can be. */
function settle(sim: Sim, w: WaylampSite, x: number, g: number, z: number): void {
  sim.setBlock(x, g + 1, z, setDimmed(makeState(BLOCK.lantern), true), 0);
  w.camp = { x, y: g + 1, z, box: null, found: false };
  const floor = (a: number, b: number) => (blockDef(sim.world.get(x + a, g, z + b)).solid && sim.world.get(x + a, g + 1, z + b) === AIR ? g : verge(sim, x + a, g, z + b));
  const best = BESIDE.map(([a, b]) => [x + a, floor(a, b) + 1, z + b] as [number, number, number]).filter((c) => Math.abs(c[1] - g - 1) <= 1).sort((a, b) => Math.abs(a[1] - g - 1) - Math.abs(b[1] - g - 1))[0];
  if (!best) return;
  w.camp.box = best;
  sim.setBlock(...best, makeState(BLOCK.chest), 0);
}

/** One look at the camp on the trail of a Waylamp, a few times a second. */
export function tendWaycamp(sim: Sim, w: WaylampSite): void {
  if (w.index >= DEEP || w.camp?.found || sim.tick % 12 !== 0) return;
  if (!w.camp) { if (w.state !== "lit" && ringLit(sim) > 0) raise(sim, w); return; }
  const { x, y, z } = w.camp;
  if (!sim.world.isLoaded(x, z)) return;
  const s = sim.world.get(x, y, z);
  if (isLamp(s) && isDimmed(s)) return;
  w.camp.found = true;
  if (!isLamp(s)) return;
  sim.say("waycamp_lit");
  sim.cue({ type: "waycampLit", lamp: w.index, x: x + 0.5, y: y + 0.5, z: z + 0.5 });
}
/** Whether the chest in a cell belongs to one of these camps. */
export const isCampBox = (sim: Sim, x: number, y: number, z: number): boolean =>
  sim.allLamps.some((w) => { const b = w.camp?.box; return !!b && b[0] === x && b[1] === y && b[2] === z; });
