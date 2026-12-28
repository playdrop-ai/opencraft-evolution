/**
 * Where a friend stands who comes into a world for the first time. Everybody has a place of their own in a square around the
 * spot where a solo maker wakes. The land may fall off in ledges there, so a fixed place can hang over a drop, lie in a notch,
 * or be cut off from the camp. That is why the place is looked for on foot: only ground counts that somebody reaches from the
 * waking spot in a few steps, none higher or lower than one block, and so can also walk back over.
 */
import type { Vec3 } from "../src/contract";
import { blocked, liquidAt } from "../src/sim/body";
import { freeSpot } from "../src/sim/movement";
import { BODY } from "../src/sim/tuning";
import { isSturdy } from "../src/sim/variants";
import type { SharedSim } from "./shared-sim";

/** Most steps from the waking spot, and how far apart two makers stand at least. */
const STEPS = 8, APART = 1.5;
/** How many of its four sides lead on without a jump. A place in the open has three or more. */
const OPEN = 3;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

interface Place { x: number; y: number; z: number; steps: number }

const fits = (sim: SharedSim, x: number, y: number, z: number): boolean => !blocked(sim.world, x, y, z, BODY.half, BODY.height);
/** Height of the ground somebody steps on who comes from height `from`, or null when it is a wall, a drop or water. */
function footing(sim: SharedSim, x: number, z: number, from: number): number | null {
  const w = sim.world, cx = Math.floor(x), cz = Math.floor(z), tops: number[] = [];
  for (let y = Math.floor(from) - 2; y <= Math.floor(from) + 1; y++) for (const b of w.boxesAt(cx, y, cz)) tops.push(y + b.y1);
  for (const top of tops.sort((a, b) => b - a)) {
    // Room for the jump up, or for the way back up from below.
    if (Math.abs(top - from) > 1.001 || !fits(sim, x, Math.max(top, from), z)) continue;
    return fits(sim, x, top, z) && !liquidAt(w, x, top + 0.1, z) ? top : null;
  }
  return null;
}
/** All ground within a few steps of a point, nearest first. The order is fixed, and the point itself comes first. */
function around(sim: SharedSim, from: Vec3): Map<string, Place> {
  const found = new Map<string, Place>(), x = Math.floor(from.x) + 0.5, z = Math.floor(from.z) + 0.5;
  // Somebody may have built on the spot, or dug it away.
  let y: number | null = null;
  for (let at = freeSpot(sim, x, from.y, z), down = 0; y === null && down < 6; down++) y = footing(sim, x, z, at - down);
  if (y === null) return found;
  const queue: Place[] = [{ x, y, z, steps: 0 }];
  found.set(`${x},${z}`, queue[0]);
  for (const p of queue) if (p.steps < STEPS) for (const [a, b] of SIDES) {
    const key = `${p.x + a},${p.z + b}`;
    if (found.has(key)) continue;
    const to = footing(sim, p.x + a, p.z + b, p.y);
    if (to === null || !fits(sim, p.x, Math.max(to, p.y), p.z)) continue;
    const next = { x: p.x + a, y: to, z: p.z + b, steps: p.steps + 1 };
    found.set(key, next); queue.push(next);
  }
  return found;
}

/** The square the seats are spread over, whole blocks apart, so nobody starts on the edge between two of them. */
export const wishOf = (home: Vec3, seat: number): Vec3 => ({ x: home.x + (seat % 3 - 1) * 2, y: home.y, z: home.z + (Math.floor(seat / 3) - 1) * 2 });

/** The good place nearest to the one this seat would have on level ground. Where people have built everything over, that one it is. */
export function arrivalPlace(sim: SharedSim, seat: number): Vec3 {
  const home = sim.land.spawn, wish = wishOf(home, seat);
  sim.land.ground(home.x, home.z);
  const taken = [...sim.members].flatMap(({ maker: m }) => [m, m.home]);
  let best: Place | null = null, least = Infinity;
  const ground = around(sim, home);
  for (const p of ground.values()) {
    // Whole blocks only: a slab, a bed or a chest is no place to be set down on.
    if (!Number.isInteger(p.y) || !isSturdy(sim.world.get(Math.floor(p.x), p.y - 1, Math.floor(p.z)))) continue;
    if (taken.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < APART && Math.abs(t.y - p.y) < 3)) continue;
    const open = SIDES.filter(([a, b]) => { const n = ground.get(`${p.x + a},${p.z + b}`) ?? null; return n && n.y <= p.y + 0.5; }).length;
    if (open < OPEN) continue;
    const far = (p.x - wish.x) ** 2 + (p.z - wish.z) ** 2;
    if (far < least) { best = p; least = far; }
  }
  return best ? { x: best.x, y: best.y, z: best.z } : wish;
}
