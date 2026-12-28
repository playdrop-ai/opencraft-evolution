import type { Sim } from "./sim";
import { eyeHeight, type Maker } from "./maker";
import { isFalling, isLiquid, liquidLevel } from "./variants";

/** The first full liquid along the view, in front of any block. Rays of the world pass through liquids, so this one walks cell by cell. */
export function liquidAhead(sim: Sim, p: Maker, d: readonly number[], reach: number): { x: number; y: number; z: number } | null {
  const w = sim.world, o = [p.x, p.y + eyeHeight(p), p.z], cell = o.map(Math.floor), step = d.map(Math.sign);
  const delta = d.map((v) => (v ? Math.abs(1 / v) : Infinity)), next = o.map((v, i) => (d[i] ? (step[i] > 0 ? cell[i] + 1 - v : v - cell[i]) * delta[i] : Infinity));
  for (let at = 0; at <= reach;) {
    const s = w.get(cell[0], cell[1], cell[2]);
    if (isLiquid(s) && liquidLevel(s) === 0 && !isFalling(s)) return { x: cell[0], y: cell[1], z: cell[2] };
    const i = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    at = next[i]; next[i] += delta[i]; cell[i] += step[i];
  }
  return null;
}
