/**
 * What somebody has planted, and what they cut from a plant that grows again. Every such cell has a tick at which it takes its next
 * step. A field that nobody is near waits, and catches up on every step it missed as soon as its land is there again.
 */
import { makeState, stateId, stateVariant, type BlockState } from "../contract";
import { BLOCK, WOODS, blockDef, isRipe, stageOf } from "../content/blocks";
import type { Sim } from "./sim";
import { lampLight, skyLight } from "./hush";
import { thrives } from "./laying";
import { growTree } from "./trees";
import { AIR, V_WET, WATER } from "./variants";
import { GROW, seconds } from "./tuning";

type Span = readonly [number, number];
const SPANS = new Map<number, Span>([
  ...WOODS.map((w) => [BLOCK[`${w}_sapling`], GROW.sapling] as [number, Span]),
  [BLOCK.wheat, GROW.wheat], [BLOCK.carrots, GROW.carrots],
  [BLOCK.berry_bush, GROW.berry_bush], [BLOCK.sugar_cane, GROW.sugar_cane], [BLOCK.cactus, GROW.cactus], [BLOCK.farmland, [18, 40]],
]);
/** Whether a block takes steps of its own and still has one to go. */
export const isGrowing = (s: BlockState): boolean => SPANS.has(stateId(s)) && !isRipe(s);
/** How high cane and cactus grow. */
const TALL = 3;

/** Puts a plant in line for its next step, if it is one. */
export function planted(sim: Sim, x: number, y: number, z: number): void {
  const s = sim.world.get(x, y, z), key = `${x},${y},${z}`;
  if (!isGrowing(s) || sim.grows.has(key) || sim.grows.size >= GROW.most) return;
  const [lo, hi] = SPANS.get(stateId(s))!;
  sim.grows.set(key, [x, y, z, sim.tick + seconds(sim.rng.range(lo, hi))]);
}
const lit = (sim: Sim, x: number, y: number, z: number): boolean => Math.max(skyLight(sim, x, y, z), lampLight(sim, x, y, z)) >= GROW.light;
/** Water within four steps, on the level of the field or right above it. */
export function watered(sim: Sim, x: number, y: number, z: number): boolean {
  for (let b = 0; b < 2; b++) for (let c = -GROW.wet; c <= GROW.wet; c++) for (let a = -GROW.wet; a <= GROW.wet; a++) if (stateId(sim.world.get(x + a, y + b, z + c)) === WATER) return true;
  return false;
}

/** One step. Returns how many times its span it takes to the next one, or 0 when there is nothing more to come. */
function grow(sim: Sim, x: number, y: number, z: number): number {
  const w = sim.world, s = w.get(x, y, z), id = stateId(s), { key, shape, stages } = blockDef(s);
  if (id === BLOCK.farmland) {
    const over = blockDef(w.get(x, y + 1, z)), wet = watered(sim, x, y, z), was = (stateVariant(s) & V_WET) !== 0;
    if (over.solid && over.shape === "cube") { sim.setBlock(x, y, z, makeState(BLOCK.dirt), 0); return 0; }
    if (wet !== was) sim.setBlock(x, y, z, makeState(id, wet ? V_WET : 0), 0);
    else if (!wet && over.shape !== "crop") { sim.setBlock(x, y, z, makeState(BLOCK.dirt), 0); return 0; }
    return 1;
  }
  if (stages) {
    if (isRipe(s)) return 0;
    if (!lit(sim, x, y, z)) return 0.5;
    sim.setBlock(x, y, z, makeState(id, stageOf(s) + 1), 0);
    if (stageOf(s) + 1 >= stages - 1) return 0;
    return shape === "crop" && !(stateVariant(w.get(x, y - 1, z)) & V_WET) ? GROW.dry : 1;
  }
  if (key.endsWith("_sapling")) return lit(sim, x, y, z) && growTree(sim, x, y, z, key.slice(0, -8)) ? 0 : 0.3;
  // Cane and cactus grow on top, whichever of their blocks was noted.
  let low = y, high = y;
  while (stateId(w.get(x, low - 1, z)) === id) low--;
  while (stateId(w.get(x, high + 1, z)) === id) high++;
  if (high - low + 1 >= TALL) return 0;
  if (w.get(x, high + 1, z) !== AIR || !thrives(w, makeState(id), x, high + 1, z)) return 0.5;
  sim.setBlock(x, high + 1, z, makeState(id), 0);
  return high - low + 2 >= TALL ? 0 : 1;
}
/** Everything that is due, once a second. */
export function growPlants(sim: Sim, canExpand = true): void {
  for (const [k, cell] of [...sim.grows]) {
    const [x, y, z] = cell;
    if (cell[3] > sim.tick || !sim.world.isLoaded(x, z)) continue;
    // A full shared world can ripen crops already on the plot. Leave trees
    // and new tiers of cane or cactus queued until they have room to grow.
    if (!canExpand) {
      const id = stateId(sim.world.get(x, y, z));
      if (id !== BLOCK.farmland && !blockDef(id).stages && SPANS.has(id)) continue;
    }
    for (let steps = 0; cell[3] <= sim.tick; steps++) {
      const span = SPANS.get(stateId(sim.world.get(x, y, z)));
      const times = span && steps < 40 ? grow(sim, x, y, z) : 0;
      if (!times || !span) { sim.grows.delete(k); break; }
      cell[3] += seconds(sim.rng.range(span[0], span[1]) * times);
    }
  }
}
