/** Trees that come up from a sapling. Trunk and crown have the proportions of those the land makes. */
import { makeState } from "../contract";
import { BLOCK } from "../content/blocks";
import type { Sim } from "./sim";
import { AIR, isLeaves, isReplaceable } from "./variants";

/** Radius of the crown on each level, from the top down, and whether the corners of a level are left out. */
type Crown = readonly (readonly [radius: number, round: boolean])[];
const ROUND: Crown = [[1, true], [1, false], [2, false], [2, false]], SLIM: Crown = [...ROUND, [1, true]];
/** The crown and the height of its lowest leaves over the foot of the trunk. One walks under all of them: three blocks stay free under oak and birch, two under a spruce. */
function crownOf(kind: string, height: number): { crown: Crown; low: number } {
  if (kind === "birch") return { crown: SLIM, low: Math.max(3, height - 3) };
  if (kind !== "spruce") return { crown: ROUND, low: Math.max(3, height - 2) };
  const crown: [number, boolean][] = [[0, true], [1, true]];
  // A spruce steps out and in again on the way down, a little wider each time.
  for (let n = 0; crown.length < height - 1; n++) crown.push([[2, 1, 2, 2, 1, 2, 2][Math.min(6, n)], true]);
  return { crown, low: 2 };
}
/** Grows a tree where a sapling stands. False when there is no room for it, and then nothing has changed. */
export function growTree(sim: Sim, x: number, y: number, z: number, kind: string): boolean {
  const w = sim.world, r = sim.rng, log = BLOCK[`${kind}_log`], leaves = BLOCK[`${kind}_leaves`];
  if (!log || !leaves) return false;
  const height = kind === "spruce" ? r.int(7, 9) : kind === "birch" ? r.int(5, 7) : r.int(4, 6);
  if (y + height + 4 > 126) return false;
  for (let h = 1; h <= height + 1; h++) for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) {
    if (h < 3 && (a || c)) continue;
    const s = w.get(x + a, y + h, z + c);
    if (!w.isLoaded(x + a, z + c) || !(s === AIR || isReplaceable(s) || isLeaves(s))) return false;
  }
  const cells: [x: number, y: number, z: number, state: number][] = [];
  for (let h = 0; h < height; h++) cells.push([x, y + h, z, makeState(log)]);
  const { crown, low } = crownOf(kind, height);
  crown.forEach(([wide, round], i) => {
    const h = y + low + crown.length - 1 - i;
    for (let c = -wide; c <= wide; c++) for (let a = -wide; a <= wide; a++) {
      const corner = wide > 0 && Math.abs(a) === wide && Math.abs(c) === wide;
      if (corner && (round || r.chance(0.75))) continue;
      const s = w.get(x + a, h, z + c);
      if ((a || c || h >= y + height) && w.isLoaded(x + a, z + c) && (s === AIR || isReplaceable(s))) cells.push([x + a, h, z + c, makeState(leaves)]);
    }
  });
  // All of it or nothing: a shared world that is nearly full would take the trunk and leave out the crown.
  if (!sim.hasRoom(cells.length)) return false;
  for (const [a, h, c, state] of cells) sim.setBlock(a, h, c, state, 0);
  return true;
}
