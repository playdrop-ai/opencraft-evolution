/**
 * For a maker who comes back to a world that has changed under them: a cave that is solid rock now, or a pocket in walls no
 * pick opens. They are set down in the nearest place where a body fits and from which there is a way on, or at home.
 */
import { blockDef } from "../content/blocks";
import type { Sim } from "./sim";
import type { Maker } from "./maker";
import { blocked, liquidAt } from "./body";
import { BODY } from "./tuning";
import { freeSpot, homeOf, wakeSpot } from "./movement";
import { lidOpen } from "./deep";
import { deepLamp, warmAir } from "./ring";

/** How far a free place may lie, and how far a way out has to lead to count as one. */
const REACH = 8, WAY = 12;
type Cell = readonly [number, number, number];
/** Every step within reach, nearest first. The order is fixed, so every machine finds the same place. */
const STEPS: readonly Cell[] = (() => {
  const out: [number, number, number][] = [];
  for (let y = -REACH; y <= REACH; y++) for (let z = -REACH; z <= REACH; z++) for (let x = -REACH; x <= REACH; x++) if (x * x + y * y + z * z <= REACH * REACH) out.push([x, y, z]);
  const far = (c: Cell) => c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
  return out.sort((a, b) => far(a) - far(b) || b[1] - a[1] || a[0] - b[0] || a[2] - b[2]);
})();
const SIDES: readonly Cell[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

const SIDE = WAY * 2 - 1;
/**
 * Asks of one place after another whether nothing but walls that no tool opens surrounds it. A closed chamber is walked
 * through once: every other place in it is as shut in, unless it lies so far from one of its ends that the way there would count as a way out.
 */
class Walls {
  /** The cells that the last walk has seen, around the place it began at. 1 is room, 2 is a wall. */
  private readonly seen = new Uint8Array(SIDE * SIDE * SIDE);
  private x = 0; private y = 0; private z = 0;
  /** The ends of the chamber the last walk went through, or null when it found a way out. */
  private ends: { lo: number[]; hi: number[] } | null = null;
  constructor(private readonly sim: Sim) {}
  private index(x: number, y: number, z: number): number { return ((y - this.y + WAY - 1) * SIDE + z - this.z + WAY - 1) * SIDE + x - this.x + WAY - 1; }

  around(px: number, py: number, pz: number): boolean {
    const at = [Math.floor(px), Math.floor(py + 0.05), Math.floor(pz)], [x, y, z] = at, e = this.ends;
    const near = Math.max(Math.abs(x - this.x), Math.abs(y - this.y), Math.abs(z - this.z)) < WAY;
    if (e && near && this.seen[this.index(x, y, z)] === 1 && at.every((v, i) => v - e.lo[i] < WAY && e.hi[i] - v < WAY)) return true;
    this.seen.fill(0); this.x = x; this.y = y; this.z = z; this.ends = null;
    const lo = [...at], hi = [...at], edge: Cell[] = [[x, y, z]];
    this.seen[this.index(x, y, z)] = 1;
    for (let c = edge.pop(); c; c = edge.pop()) for (const [a, b, d] of SIDES) {
      const nx = c[0] + a, ny = c[1] + b, nz = c[2] + d, out = Math.max(Math.abs(nx - x), Math.abs(ny - y), Math.abs(nz - z)) >= WAY, k = out ? -1 : this.index(nx, ny, nz);
      if (ny < 1 || (!out && this.seen[k])) continue;
      const def = blockDef(this.sim.world.get(nx, ny, nz));
      if (def.solid && def.toughness === Infinity) { if (!out) this.seen[k] = 2; continue; }
      if (out) return false;
      this.seen[k] = 1; edge.push([nx, ny, nz]);
      lo[0] = Math.min(lo[0], nx); lo[1] = Math.min(lo[1], ny); lo[2] = Math.min(lo[2], nz);
      hi[0] = Math.max(hi[0], nx); hi[1] = Math.max(hi[1], ny); hi[2] = Math.max(hi[2], nz);
    }
    this.ends = { lo, hi };
    return true;
  }
}
/** True when nothing but walls that no tool opens surrounds a place. */
export const walledIn = (sim: Sim, x: number, y: number, z: number): boolean => new Walls(sim).around(x, y, z);
const fits = (sim: Sim, x: number, y: number, z: number, height: number = BODY.height) => !blocked(sim.world, x, y, z, BODY.half, height);
/** A whole block fills this cell, which is quickly asked and rules out most places in rock. */
const filled = (sim: Sim, x: number, y: number, z: number) => { const d = blockDef(sim.world.get(Math.floor(x), y, Math.floor(z))); return d.solid && d.shape === "cube"; };
/** A floor to stand on and air to breathe. */
const standable = (sim: Sim, x: number, y: number, z: number) =>
  y > 1 && y < 126 && !filled(sim, x, y, z) && fits(sim, x, y, z) && !fits(sim, x, y - 0.2, z) && !liquidAt(sim.world, x, y + BODY.eye, z);
/** Whether a maker can stay where the save has them. */
export const isSound = (sim: Sim, p: Maker, walls = new Walls(sim)): boolean => fits(sim, p.x, p.y, p.z, BODY.crouchHeight) && !walls.around(p.x, p.y, p.z);
/** Whether the land around a place is there to look at. */
export const landAround = (sim: Sim, x: number, z: number): boolean => {
  const r = REACH + WAY, w = sim.world;
  return [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => w.isLoaded(Math.floor(x + a), Math.floor(z + b)));
};

function setDown(p: Maker, x: number, y: number, z: number): void {
  p.x = p.px = x; p.y = p.py = p.peak = y; p.z = p.pz = z;
  p.vx = p.vy = p.vz = 0; p.grapple = p.dig = p.kindle = null; p.gliding = p.climbing = false;
}
/** The hall under the camp is no place to be set down in while its lid is whole and nobody has been inside: that way in is earned. */
const shut = (sim: Sim, p: Maker): boolean => {
  const w = deepLamp(sim);
  return !!sim.world.deep && !w?.met && w?.state !== "lit" && !warmAir(sim, p.x, p.y, p.z) && !lidOpen(sim);
};
/**
 * Puts a maker who cannot stay in the nearest sound place. With none close by they go home, and a home that is no better
 * is left upward. Says what was done, or "waits" when the land at home has to load first. Only call it when `landAround` holds.
 */
export function rescue(sim: Sim, p: Maker): "stays" | "moved" | "home" | "waits" {
  const walls = new Walls(sim);
  if (isSound(sim, p, walls)) return "stays";
  const x = Math.floor(p.x), y = Math.floor(p.y + 0.05), z = Math.floor(p.z), closed = shut(sim, p);
  for (const [a, b, c] of STEPS) {
    const nx = x + a + 0.5, ny = y + b, nz = z + c + 0.5;
    if (closed && warmAir(sim, nx, ny, nz)) continue;
    if (standable(sim, nx, ny, nz) && !walls.around(nx, ny, nz)) { setDown(p, nx, ny, nz); return "moved"; }
  }
  const h = homeOf(sim, p), w = sim.world, hx = Math.floor(h.x), hz = Math.floor(h.z);
  // The land at home may still have to stream in. Then the next look, once it has, puts them right.
  if (!w.isLoaded(hx, hz)) { setDown(p, h.x, h.y, h.z); return "waits"; }
  const [bx, by, bz] = wakeSpot(sim, h.x, h.y, h.z);
  if (fits(sim, bx, by, bz) && !walls.around(bx, by, bz)) setDown(p, bx, by, bz);
  else setDown(p, h.x, freeSpot(sim, h.x, w.top(hx, hz) + 1, h.z), h.z);
  return "home";
}
