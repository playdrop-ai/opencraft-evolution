/**
 * What makes a home: a light under a roof, a door close by, a few window panes. The first shelter of the guide and one page of
 * the almanac ask for one. Nothing is remembered about it. The blocks around the light are asked each time and in the same order,
 * so a saved world, a room and a browser agree, and a house may change at any moment.
 */
import { BLOCK, blockDef, type BlockDef } from "../content/blocks";
import type { Sim } from "./sim";
import type { WorldPort } from "./world-port";
import { V_DOOR_TOP, facingOf, facingStep, isDimmed, isLamp, isOpen, opposite, type Facing } from "./variants";
import { stateVariant, type BlockState } from "../contract";
import { SLEEPY } from "./tuning";

export type Cell = readonly [number, number, number];
export interface Home {
  roof: boolean;
  /** Lower cell of the nearest door, or null. */
  door: Cell | null;
  /** The way out through that door. */
  out: Facing;
  /** Window panes around the room, counted up to a few. */
  panes: number;
  /** No way out for the air at all: a hole in a hill that somebody has closed behind them is a shelter too. */
  closed: boolean;
}

/** Cells above a lamp in which a roof still counts as its roof: one that somebody has built, and bare rock or earth, which may be a ledge. */
const HIGH = 12, LEDGE = 7;
/** How far the look around a lamp goes: sideways, down and up. A hall with its lamp under the ceiling and a long house fit in. */
const WIDE = 9, DOWN = 10, UP = 4, SIDE = WIDE * 2 + 1, CELLS = SIDE * SIDE * (DOWN + UP + 1);
const OLD_ROCK = new Set(["stone", "granite", "diorite", "andesite", "limestone", "dark_stone", "sandstone", "red_sandstone", "bedrock"]);
/** Ground as the land made it. Somebody may build with it too, but then it lies thin. */
const natural = (d: BlockDef) => d.family === "earth" || d.family === "sand" || d.key.endsWith("_ore") || OLD_ROCK.has(d.key);
/** Keeps the rain off, and so does glass. Leaves do not: whoever stands under a tree has no roof yet. */
const covers = (s: BlockState): boolean => { const d = blockDef(s); return d.solid && d.family !== "leaf" && (d.family === "glass" || d.shape === "cube" || d.shape === "half" || d.shape === "stair" || (d.shape === "hatch" && !isOpen(s))); };
/** Air can pass: the room goes on here. */
const FURNITURE: ReadonlySet<string> = new Set(["lamp", "torch", "flat", "layer", "station", "rail", "wall", "gate", "bed", "chest", "half", "stair"]);
const airy = (d: BlockDef) => d.shape !== "door" && (!d.solid || FURNITURE.has(d.shape));
const PANES: ReadonlySet<number> = new Set([BLOCK.glass, BLOCK.glass_pane, BLOCK.amber_glass]);

/** A roof over one column, seen from a height. A hill over a cave is not one, but a hut of earth has one. */
function covered(world: WorldPort, x: number, y: number, z: number): boolean {
  for (let h = y + 1; h <= y + HIGH; h++) {
    const s = world.get(x, h, z), d = blockDef(s);
    if (!covers(s)) continue;
    if (!natural(d)) return true;
    if (h > y + LEDGE) return false;
    for (let k = Math.min(world.top(x, z), h + 40); k > h + 1; k--) if (natural(blockDef(world.get(x, k, z)))) return false;
    return true;
  }
  return false;
}
/** Whether a lamp hangs or stands under a roof that is wider than the lamp. Walls beside it neither help nor spoil it. */
export function roofOver(world: WorldPort, x: number, y: number, z: number): boolean {
  if (!covered(world, x, y, z)) return false;
  let open = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if ((dx || dz) && !covers(world.get(x + dx, y, z + dz)) && !covered(world, x + dx, y, z + dz) && ++open > 1) return false;
  }
  return true;
}

const reached = new Uint8Array(CELLS), queue = new Int16Array(CELLS);
const STEPS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]] as const;
const index = (dx: number, dy: number, dz: number) => ((dy + DOWN) * SIDE + dz + WIDE) * SIDE + dx + WIDE;
/** The room around a lamp: air spreads from it until it meets walls, and on the way it meets the door and the panes. */
export function homeAt(world: WorldPort, x: number, y: number, z: number): Home {
  const home: Home = { roof: false, door: null, out: 0, panes: 0, closed: false }, w = WIDE + 1;
  if (!world.isLoaded(x - w, z - w) || !world.isLoaded(x + w, z - w) || !world.isLoaded(x - w, z + w) || !world.isLoaded(x + w, z + w)) return home;
  home.roof = roofOver(world, x, y, z);
  reached.fill(0);
  home.closed = true;
  let end = 1; queue[0] = index(0, 0, 0); reached[queue[0]] = 1;
  for (let at = 0; at < end; at++) {
    const i = queue[at], dx = i % SIDE - WIDE, dz = Math.floor(i / SIDE) % SIDE - WIDE, dy = Math.floor(i / (SIDE * SIDE)) - DOWN;
    for (const [sx, sy, sz] of STEPS) {
      const a = dx + sx, b = dy + sy, c = dz + sz;
      if (a < -WIDE || a > WIDE || c < -WIDE || c > WIDE || b < -DOWN || b > UP) { home.closed = false; continue; }
      const n = index(a, b, c);
      if (reached[n]) continue;
      const s = world.get(x + a, y + b, z + c), d = blockDef(s);
      if (airy(d)) { reached[n] = 1; queue[end++] = n; continue; }
      reached[n] = 2;
      if (PANES.has(d.id)) home.panes++;
      else if (d.shape === "door" && !home.door) {
        home.door = [x + a, y + b - (stateVariant(s) & V_DOOR_TOP ? 1 : 0), z + c];
        home.out = facingOf(s);
      }
    }
  }
  if (home.door) home.out = wayOut(x, y, z, home.door, home.out);
  return home;
}
/** Out is where the air of the room did not get. Where a wall is missing it got everywhere, and out is away from the lamp. */
function wayOut(x: number, y: number, z: number, door: Cell, f: Facing): Facing {
  const [fx, fz] = facingStep(f), dx = door[0] - x, dy = door[1] - y, dz = door[2] - z;
  const inside = (s: number) => { const a = dx + fx * s, c = dz + fz * s; return Math.abs(a) <= WIDE && Math.abs(c) <= WIDE && dy >= -DOWN && reached[index(a, dy, c)] === 1; };
  const front = inside(1), back = inside(-1);
  return front === back ? (dx * fx + dz * fz >= 0 ? f : opposite(f)) : front ? opposite(f) : f;
}

/** Whether a tracked lamp is one that makers have set out: not a brazier, not an old camp, not one of the trail lights. */
export function ownLamp(sim: Sim, l: Cell): boolean {
  const [x, y, z] = l;
  for (const w of sim.allLamps) {
    if (w.camp && w.camp.x === x && w.camp.z === z && w.camp.y === y) return false;
    for (const b of w.braziers) if (b[0] === x && b[1] === y && b[2] === z) return false;
    if (w.road && sim.world.roads?.[w.index]?.some((c) => c.x === x && c.z === z && Math.abs(c.y - y) < 5)) return false;
  }
  return true;
}
/** Shining lamps of makers around a place, the nearest first. */
export function lampsAround(sim: Sim, x: number, y: number, z: number, range: number, most: number): Cell[] {
  const near: { l: Cell; d: number }[] = [];
  for (const l of sim.lamps.values()) {
    const dx = l[0] + 0.5 - x, dy = l[1] + 0.5 - y, dz = l[2] + 0.5 - z, d = dx * dx + dy * dy + dz * dz;
    if (d > range * range || !sim.world.isLoaded(l[0], l[2])) continue;
    const s = sim.world.get(l[0], l[1], l[2]);
    if (isLamp(s) && !isDimmed(s) && ownLamp(sim, l)) near.push({ l, d });
  }
  return near.sort((a, b) => a.d - b.d).slice(0, most).map((n) => n.l);
}

/**
 * One look around a maker, about once a second. It sees what the guide and the almanac ask about a home. Whoever has closed themselves in
 * has a shelter, with a light or without. Once it is dark the game says so, and how long it is until the morning.
 */
export function tendHome(sim: Sim): void {
  const s = sim.stats, p = sim.player, dark = sim.mode === "journey" && sim.duskStep >= SLEEPY;
  if (!s.roofed || dark) {
    const housed = p.health > 0 && p.liquid === 0 && homeAt(sim.world, Math.floor(p.x), Math.floor(p.y + 1.5), Math.floor(p.z)).closed;
    if (housed) s.roofed = 1;
    if (housed && dark && !p.housed) sim.sayNext("sheltered");
    p.housed = housed && dark;
  } else p.housed = false;
  if (!["torch", "lantern", "campfire"].some((k) => s.placedOf[k]) || (s.roofed && s.framed >= 3)) return;
  const l = lampsAround(sim, p.x, p.y + 1, p.z, 10, 1)[0];
  if (!l) return;
  const h = homeAt(sim.world, l[0], l[1], l[2]), have = (h.door ? 1 : 0) + Math.min(2, h.panes);
  if (h.closed || (h.roof && h.door)) s.roofed = 1;
  if (h.roof && have > s.framed) s.framed = have;
}
