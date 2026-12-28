/** What the land does by itself: liquids finding their level, sand falling, leaves going without their tree, grass creeping. */
import { makeState, stateId, stateVariant } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { FIST } from "../content/items";
import type { Sim } from "./sim";
import { lampLight, skyLight } from "./hush";
import { isGrowing, planted } from "./growth";
import { AIR, LAVA, V_KEPT, WATER, isFalling, isLeaves, isLiquid, isLog, isLoose, isReplaceable, liquidLevel, liquidState } from "./variants";
import { FLOW, LEAF, seconds } from "./tuning";

const REACH = (id: number) => (id === WATER ? FLOW.water : id === LAVA ? FLOW.lava : FLOW.glowspring);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const AROUND = [[0, 0, 0], [0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const;

// ---- liquids ---------------------------------------------------------------------------------------------------------

/** Puts a cell and its neighbours in line for a liquid check. Cells far from any liquid drop out at once. */
export function wakeLiquid(sim: Sim, x: number, y: number, z: number): void {
  const w = sim.world;
  const touches = isLiquid(w.get(x, y, z)) || isLiquid(w.get(x, y + 1, z)) || isLiquid(w.get(x, y - 1, z)) || SIDES.some(([a, b]) => isLiquid(w.get(x + a, y, z + b)));
  if (!touches) return;
  for (const [a, b, c] of AROUND) sim.wet.set(`${x + a},${y + b},${z + c}`, [x + a, y + b, z + c]);
}
const full = (s: number) => liquidLevel(s) === 0 && !isFalling(s);
/** What stands in a cell and is swept away by a stream: small plants, torches, crops. */
const washes = (s: number): boolean => { const d = blockDef(s); return !d.solid && d.id !== AIR && d.shape !== "liquid" && d.shape !== "ladder" && d.shape !== "lamp"; };
/** What water and lava make of each other here, or 0. Full lava turns to obsidian, a stream of it to cobblestone, and lava falling onto water to stone. */
function meets(sim: Sim, here: number, x: number, y: number, z: number): number {
  const w = sim.world, id = stateId(here);
  if (id === LAVA) {
    const wet = stateId(w.get(x, y + 1, z)) === WATER || SIDES.some(([a, b]) => stateId(w.get(x + a, y, z + b)) === WATER);
    return wet ? (full(here) ? BLOCK.obsidian : BLOCK.cobblestone) : 0;
  }
  return id === WATER && stateId(w.get(x, y + 1, z)) === LAVA ? BLOCK.stone : 0;
}
/** What a cell should hold, given its neighbours. Null leaves it alone. */
function settle(sim: Sim, x: number, y: number, z: number): number | null {
  const w = sim.world, here = w.get(x, y, z), wasFlow = isLiquid(here);
  if (wasFlow) { const stone = meets(sim, here, x, y, z); if (stone) return makeState(stone); }
  if (wasFlow && full(here)) return null;                                                    // a source keeps itself
  if (!wasFlow && here !== AIR && !washes(here)) return null;
  const above = w.get(x, y + 1, z);
  if (isLiquid(above)) return liquidState(stateId(above), 1, true);
  let best = 99, kind = 0, springs = 0;
  for (const [a, b] of SIDES) {
    const s = w.get(x + a, y, z + b);
    if (!isLiquid(s)) continue;
    const under = w.get(x + a, y - 1, z + b), source = full(s);
    if (source && stateId(s) === WATER) springs++;
    // A stream only spreads sideways once it cannot fall any further.
    if (!source && !blockDef(under).solid) continue;
    const lvl = (isFalling(s) ? 0 : liquidLevel(s)) + 1;
    // Water is the quicker of the two, so where both could come it is there first.
    if (lvl <= REACH(stateId(s)) && (stateId(s) === kind ? lvl < best : kind !== WATER)) { best = lvl; kind = stateId(s); }
  }
  // Between two full waters a third one wells up, so a small pond never runs dry.
  if (springs >= 2 && kind === WATER) { const under = w.get(x, y - 1, z); if (blockDef(under).solid || (stateId(under) === WATER && full(under))) return liquidState(WATER, 0); }
  if (best < 99) return liquidState(kind, best);
  return wasFlow ? AIR : null;
}
export function flowLiquids(sim: Sim, pass: number): void {
  if (!sim.wet.size) return;
  const thick = pass % FLOW.slow === 0;
  let n = 0;
  for (const [k, [x, y, z]] of [...sim.wet]) {
    if (n >= FLOW.most) break;
    if (y < 1 || y > 126 || !sim.world.isLoaded(x, z)) { sim.wet.delete(k); continue; }
    const next = settle(sim, x, y, z), here = sim.world.get(x, y, z);
    // Lava takes its time, and what it would do waits in line until then.
    if (!thick && next !== null && (stateId(next) === LAVA || stateId(here) === LAVA) && blockDef(next).shape === "liquid") continue;
    n++; sim.wet.delete(k);
    if (next === null || next === here) continue;
    if (washes(here)) sim.breakBlock(x, y, z, 0, FIST);
    sim.setBlock(x, y, z, next, 0);
    if (blockDef(next).family === "rock") sim.emit({ type: "splash", x: x + 0.5, y: y + 0.5, z: z + 0.5, strength: 0.3 });
  }
}

// ---- sand ------------------------------------------------------------------------------------------------------------

/** Notes what may start to fall now that a cell has changed: what was set there, and what lay on top of it. */
export function wakeLoose(sim: Sim, x: number, y: number, z: number): void {
  for (const h of [y, y + 1]) if (isLoose(sim.world.get(x, h, z))) sim.loose.set(`${x},${h},${z}`, [x, h, z]);
}
/** Sand and gravel fall a block at a time, ten a second. On something thin, such as a torch, they come apart. */
export function fallLoose(sim: Sim): void {
  if (!sim.loose.size) return;
  let n = 0;
  for (const [k, [x, y, z]] of [...sim.loose]) {
    // Grains over land that is not there wait, and hold nobody else up.
    if (!sim.world.isLoaded(x, z)) continue;
    if (n++ >= FLOW.most) break;
    sim.loose.delete(k);
    const s = sim.world.get(x, y, z);
    if (!isLoose(s) || y <= 1) continue;
    const under = sim.world.get(x, y - 1, z), d = blockDef(under);
    if (d.solid && d.shape !== "layer") continue;
    // Below first: a shared world that is full may refuse either cell, and then the sand must neither vanish nor lie there twice.
    if (isReplaceable(under)) { if (sim.setBlock(x, y - 1, z, s, 0) && !sim.setBlock(x, y, z, AIR, 0)) sim.setBlock(x, y - 1, z, under, 0); continue; }
    if (sim.setBlock(x, y, z, AIR, 0)) sim.toss(blockDef(s).key, 1, x + 0.5, y + 0.3, z + 0.5);
  }
}

// ---- leaves ----------------------------------------------------------------------------------------------------------

/** Leaves that somebody set down by hand stay for good. */
const mayWither = (s: number) => isLeaves(s) && !(stateVariant(s) & V_KEPT);
/** A log has gone: all leaves near it are looked at within the next seconds, each at a time of its own. */
export function wakeLeaves(sim: Sim, x: number, y: number, z: number, wide = 5): void {
  const w = sim.world;
  for (let b = -wide; b <= wide + 1; b++) for (let c = -wide; c <= wide; c++) for (let a = -wide; a <= wide; a++) {
    if (!w.isLoaded(x + a, z + c) || !mayWither(w.get(x + a, y + b, z + c))) continue;
    const k = `${x + a},${y + b},${z + c}`;
    if (!sim.dying.has(k)) sim.dying.set(k, [x + a, y + b, z + c, sim.tick + seconds(sim.rng.range(LEAF.least, LEAF.most))]);
  }
}
const SIDE = LEAF.hold * 2 + 1, seen = new Uint8Array(SIDE * SIDE * SIDE);
/** Whether leaves are still joined to a log, through at most so many steps of other leaves. */
function fed(sim: Sim, x: number, y: number, z: number): boolean {
  const w = sim.world, at = (a: number, b: number, c: number) => ((b + LEAF.hold) * SIDE + c + LEAF.hold) * SIDE + a + LEAF.hold;
  seen.fill(0); seen[at(0, 0, 0)] = 1;
  const edge: [number, number, number, number][] = [[0, 0, 0, 0]];
  for (const [a, b, c, n] of edge) for (let i = 1; i < 7; i++) {
    const [i0, i1, i2] = AROUND[i], nx = a + i0, ny = b + i1, nz = c + i2;
    if (n >= LEAF.hold || seen[at(nx, ny, nz)]) continue;
    seen[at(nx, ny, nz)] = 1;
    const s = w.get(x + nx, y + ny, z + nz);
    if (isLog(s)) return true;
    if (isLeaves(s) && n + 1 < LEAF.hold) edge.push([nx, ny, nz, n + 1]);
  }
  return false;
}
export function witherLeaves(sim: Sim): void {
  if (!sim.dying.size) return;
  let n = 0;
  for (const [k, [x, y, z, due]] of [...sim.dying]) {
    if (due > sim.tick || !sim.world.isLoaded(x, z)) continue;
    if (n++ >= LEAF.pass) break;
    sim.dying.delete(k);
    if (!mayWither(sim.world.get(x, y, z)) || fed(sim, x, y, z)) continue;
    sim.breakBlock(x, y, z, 0, FIST);
    // Whatever hung on these leaves alone is next.
    wakeLeaves(sim, x, y, z, 1);
  }
}

// ---- grass -----------------------------------------------------------------------------------------------------------

const GRASS: ReadonlySet<number> = new Set([BLOCK.grass_block, BLOCK.snowy_grass]);
/** A few random columns near the maker each time, so growth costs the same everywhere. */
export function growLand(sim: Sim): void {
  const w = sim.world, r = sim.rng, p = sim.player;
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(p.x) + r.int(-24, 24), z = Math.floor(p.z) + r.int(-24, 24);
    if (!w.isLoaded(x, z)) continue;
    const y = w.top(x, z), s = w.get(x, y, z), id = stateId(s);
    if (isGrowing(s)) { planted(sim, x, y, z); continue; }
    if (id === BLOCK.dirt && Math.max(skyLight(sim, x, y + 1, z), lampLight(sim, x, y + 1, z)) >= 9) {
      const [a, b] = SIDES[r.int(0, 3)], grass = stateId(w.get(x + a, y + r.int(-1, 1), z + b));
      if (GRASS.has(grass)) sim.setBlock(x, y, z, makeState(grass), 0);
    } else if (y > 1 && blockDef(s).solid && blockDef(s).shape === "cube" && blockDef(s).bucket === "opaque" && GRASS.has(stateId(w.get(x, y - 1, z)))) sim.setBlock(x, y - 1, z, makeState(BLOCK.dirt), 0);
  }
}
