/** A flat, sparse stand-in for src/world: plain boxes and rays of its own, simple light, everything always loaded. */
import { makeState, packLight, stateId, stateVariant, type BlockState, type Command, type Face, type PlayerInput } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { itemDef } from "../src/content/items";
import { NO_INPUT, Sim, isDimmed, type Box, type Mode, type RayHit, type WorldPort } from "../src/sim";
import { stackOf } from "../src/sim/inventory";
import { FACING_X, FACING_Z, V_HIGH, V_WALL, facingOf, isOpen, isUpper } from "../src/world/variants";

export const FLOOR = 40;                                   // top solid cell of the flat ground
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ x0, y0, z0, x1, y1, z1 });
const FULL = [box(0, 0, 0, 1, 1, 1)];
/** A thin plate against the side of a cell that a facing points to. */
const plate = (f: number, thick: number): Box => (f === 0 ? box(1 - thick, 0, 0, 1, 1, 1) : f === 1 ? box(0, 0, 0, thick, 1, 1) : f === 2 ? box(0, 0, 1 - thick, 1, 1, 1) : box(0, 0, 0, 1, 1, thick));
/** What a body bumps into, or, with `pick`, what the eye can aim at. Rough, but the heights that matter to the rules are right. */
function boxes(s: BlockState, pick: boolean): readonly Box[] {
  const d = blockDef(s), f = facingOf(s);
  if (!s || d.shape === "liquid" || (!pick && !d.solid)) return [];
  switch (d.shape) {
    case "half": return [isUpper(s) ? box(0, 0.5, 0, 1, 1, 1) : box(0, 0, 0, 1, 0.5, 1)];
    case "stair": return [isUpper(s) ? box(0, 0.5, 0, 1, 1, 1) : box(0, 0, 0, 1, 0.5, 1), plate(f, 0.5)];
    case "door": return [plate(isOpen(s) ? [2, 3, 1, 0][f] : f, 3 / 16)];
    case "gate": return isOpen(s) && !pick ? [] : [f < 2 ? box(0.375, 0, 0, 0.625, pick ? 1 : 1.5, 1) : box(0, 0, 0.375, 1, pick ? 1 : 1.5, 0.625)];
    case "hatch": return [isOpen(s) ? plate(f ^ 1, 3 / 16) : stateVariant(s) & V_HIGH ? box(0, 13 / 16, 0, 1, 1, 1) : box(0, 0, 0, 1, 3 / 16, 1)];
    case "rail": case "wall": return [box(0.3, 0, 0.3, 0.7, pick ? 1 : 1.5, 0.7)];
    case "bed": return [box(0, 0, 0, 1, 9 / 16, 1)];
    case "chest": return [box(1 / 16, 0, 1 / 16, 15 / 16, 14 / 16, 15 / 16)];
    case "layer": return [box(0, 0, 0, 1, 2 / 16, 1)];
    case "torch": return [stateVariant(s) & V_WALL ? box(0.3 - FACING_X[f] * 0.3, 0.1, 0.3 - FACING_Z[f] * 0.3, 0.7 - FACING_X[f] * 0.3, 0.9, 0.7 - FACING_Z[f] * 0.3) : box(0.4, 0, 0.4, 0.6, 0.7, 0.6)];
    case "ladder": return [plate(f ^ 1, 2 / 16)];
    case "plant": case "crop": case "flat": return [box(0.1, 0, 0.1, 0.9, 0.8, 0.9)];
    case "lamp": return [box(0.2, 0, 0.2, 0.8, 0.75, 0.8)];
    case "station": return d.key === "cactus" ? [box(1 / 16, 0, 1 / 16, 15 / 16, 1, 15 / 16)] : d.key === "campfire" ? [box(0, 0, 0, 1, 0.5, 1)] : FULL;
    default: return FULL;
  }
}

export class FakeWorld implements WorldPort {
  readonly cells = new Map<string, number>();
  private readonly glowing = new Map<string, [number, number, number, number]>();
  loaded = (_x: number, _z: number) => true;
  constructor(readonly seed = 7, private readonly ground = BLOCK.grass_block) {}
  get = (x: number, y: number, z: number): number => {
    const own = this.cells.get(`${x},${y},${z}`);
    if (own !== undefined) return own;
    return y > FLOOR || y < 0 ? 0 : y === 0 ? BLOCK.bedrock : y === FLOOR ? this.ground : y > FLOOR - 4 ? (blockDef(this.ground).family === "sand" ? this.ground : BLOCK.dirt) : BLOCK.stone;
  };
  setBlock(x: number, y: number, z: number, state: number): boolean {
    const k = `${x},${y},${z}`; this.cells.set(k, state);
    const g = Math.max(...blockDef(state).glow);
    if (g > 0 && !isDimmed(state)) this.glowing.set(k, [x, y, z, g]); else this.glowing.delete(k);
    return true;
  }
  put(x: number, y: number, z: number, key: string, variant = 0): void {
    if (BLOCK[key] === undefined) throw new Error(`no block ${key}`);
    this.setBlock(x, y, z, makeState(BLOCK[key], variant));
  }
  /** Fills a box, both corners included. */
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, key: string): void {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.put(x, y, z, key);
  }
  key(x: number, y: number, z: number): string { return blockDef(this.get(x, y, z)).key; }
  light(x: number, y: number, z: number): number {
    let b = 0;
    for (const [gx, gy, gz, g] of this.glowing.values()) b = Math.max(b, g - Math.abs(gx - x) - Math.abs(gy - y) - Math.abs(gz - z));
    return packLight(this.open(x, y, z) ? 15 : 0, b, b, b);
  }
  private open(x: number, y: number, z: number): boolean {
    for (let h = this.top(x, z); h > y; h--) { const d = blockDef(this.get(x, h, z)); if (d.solid && d.bucket === "opaque" && d.shape === "cube") return false; }
    return true;
  }
  isLoaded(x: number, z: number): boolean { return this.loaded(x, z); }
  top(x: number, z: number): number { for (let y = FLOOR + 40; y > 0; y--) if (this.get(x, y, z)) return y; return 0; }
  boxesAt(x: number, y: number, z: number): readonly Box[] { return boxes(this.get(x, y, z), false); }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit | null {
    const o = [ox, oy, oz], d = [dx, dy, dz], cell = o.map(Math.floor), step = d.map(Math.sign);
    const delta = d.map((v) => (v ? Math.abs(1 / v) : Infinity)), next = o.map((v, i) => (d[i] ? (step[i] > 0 ? cell[i] + 1 - v : v - cell[i]) * delta[i] : Infinity));
    for (let at = 0; at <= max;) {
      let best: RayHit | null = null;
      for (const b of boxes(this.get(cell[0], cell[1], cell[2]), true)) {
        const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
        let t0 = -Infinity, t1 = Infinity, axis = 0;
        for (let i = 0; i < 3; i++) {
          const l = cell[i] + lo[i], h = cell[i] + hi[i];
          if (!d[i]) { if (o[i] < l || o[i] > h) t0 = Infinity; continue; }
          const a = (l - o[i]) / d[i], c = (h - o[i]) / d[i], n = Math.min(a, c);
          if (n > t0) { t0 = n; axis = i; }
          t1 = Math.min(t1, Math.max(a, c));
        }
        if (t0 > t1 || t1 < 0 || t0 > max) continue;
        const distance = Math.max(0, t0);
        if (!best || distance < best.distance) best = { x: cell[0], y: cell[1], z: cell[2], face: (axis * 2 + (d[axis] > 0 ? 1 : 0)) as Face, distance };
      }
      if (best) return best;
      const i = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
      at = next[i]; next[i] += delta[i]; cell[i] += step[i];
    }
    return null;
  }
  /** Order-free digest of all edits. */
  digest(): string { return [...this.cells].map(([k, s]) => `${k}=${stateId(s)}:${s >>> 10}`).sort().join("|"); }
}

/** Far-off Waylamps so ordinary tests never meet one. */
export const FAR = [0, 1, 2, 3].map((i) => ({ x: 900 + i * 50, y: FLOOR + 3, z: 900 }));
export function newSim(world = new FakeWorld(), mode: Mode = "journey", waylamps = FAR): Sim {
  const sim = new Sim({ world, mode, spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 }, waylamps });
  sim.step();
  return sim;
}
/** A world in which nothing settles by itself, for tests that watch one thing. */
export function quietSim(world = new FakeWorld(), mode: Mode = "journey"): Sim {
  const sim = newSim(world, mode);
  Object.assign(sim, { calmDays: () => true });
  sim.creatures = [];
  return sim;
}
export const press = (o: Partial<PlayerInput>): PlayerInput => ({ ...NO_INPUT, ...o });
/** Lets time go by. The view stays where it was unless told otherwise, and so does the slot. */
export function run(sim: Sim, ticks: number, input: Partial<PlayerInput> = {}): void {
  for (let i = 0; i < ticks; i++) sim.step(press({ yaw: sim.player.yaw, pitch: sim.player.pitch, slot: sim.player.slot, ...input }));
}
export const seconds = (s: number): number => Math.round(s * 60);
/** Carries out commands in one tick, the way a page or a room does. */
export function order(sim: Sim, ...commands: Command[]): void { sim.step(press({ yaw: sim.player.yaw, pitch: sim.player.pitch, slot: sim.player.slot }), commands); }
/** Yaw and pitch that aim the eyes at a point. */
export function aimAt(sim: Sim, x: number, y: number, z: number): { yaw: number; pitch: number } {
  const p = sim.player, dx = x - p.x, dy = y - (p.y + (p.crouching ? 1.27 : 1.62)), dz = z - p.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}
/** One press of the button that uses things, at a point. */
export function use(sim: Sim, x: number, y: number, z: number, input: Partial<PlayerInput> = {}): void {
  const at = aimAt(sim, x, y, z);
  run(sim, 1, { ...at, ...input }); run(sim, 1, { ...at, ...input, secondary: true }); run(sim, 25, { ...at, ...input });
}
/** Digs at a point until the block there has changed, or for so many ticks. Returns the ticks it took. */
export function dig(sim: Sim, x: number, y: number, z: number, most = 2000): number {
  const cell = [Math.floor(x), Math.floor(y), Math.floor(z)] as const, was = sim.world.get(...cell);
  for (let i = 1; i <= most; i++) { run(sim, 1, { ...aimAt(sim, x, y, z), primary: true }); if (sim.world.get(...cell) !== was) { run(sim, 1); return i; } }
  return -1;
}
export function give(sim: Sim, slot: number, item: string, count = 1, wear?: number): void {
  if (!itemDef(item)) throw new Error(`no item ${item}`);
  sim.player.slots[slot] = stackOf(item, count, wear);
}
export const have = (sim: Sim, item: string): number => sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
export const lying = (sim: Sim, item: string): number => sim.drops.reduce((n, d) => n + (d.item === item ? d.count : 0), 0);

