/**
 * What the old lamplighters left: a sunken ring of stones over the Well, the four lamp towers, and the trails between
 * them with their boards and flags. The towers stand open on all sides, for the storm that comes to a burning lamp needs room.
 */
import { SEA, makeState } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash2, rand2, rand3 } from "../hash";
import { AXIS_X, AXIS_Z, V_UPPER, facingToward, withFacing } from "../variants";
import type { Canvas } from "./canvas";
import { CAMP, PLINTH, TOWER_ROUND, TRAIL_CORE, type Layout, type Trail, type WaylampSite } from "./layout";

const B = BLOCK;
/** Floor, worn floor, wall, worn wall, step and stair of a tower. In dry lands they are of sandstone. */
interface Masonry { floor: number; worn: number; wall: number; old: number; slab: number; stairs: number }
const STONE: Masonry = { floor: B.stone_bricks, worn: B.cobblestone, wall: B.stone_bricks, old: B.mossy_stone_bricks, slab: B.stone_brick_slab, stairs: B.stone_brick_stairs };
const SAND: Masonry = { floor: B.sandstone, worn: B.red_sandstone, wall: B.sandstone, old: B.sandstone, slab: B.sandstone_slab, stairs: B.sandstone_stairs };

/** Height of the deck over the paved floor, and half its width. */
const DECK = 12, HALF = 4;

/**
 * Paved round, two steps up to the dead lamp, four plinths for the fires, and over it all an open tower: four piers that
 * carry a deck with a hole in the middle, so the light of the lamp stands in the sky. One corner of the crown has come down.
 */
export function buildTower(c: Canvas, w: WaylampSite): void {
  const y0 = w.y - 3, m = w.region === "desert" || w.region === "red_canyon" ? SAND : STONE, broken = w.index & 3;
  c.columns(w.x, w.z, TOWER_ROUND + 1, (x, z, dx, dz) => {
    const d = Math.sqrt(dx * dx + dz * dz), worn = rand2(w.index + 77, x, z), ax = Math.abs(dx), az = Math.abs(dz), far = Math.max(ax, az), near = Math.min(ax, az);
    if (d < TOWER_ROUND + 0.4) {
      // The edge has crumbled back into the ground.
      if (d < TOWER_ROUND - 1 || worn > 0.4) c.set(x, y0, z, worn < 0.24 ? m.worn : worn > 0.86 ? m.old : m.floor);
      for (let y = y0 + 1; y < y0 + 6; y++) c.set(x, y, z, 0);
      if (d < 3.3) c.set(x, y0 + 1, z, d >= 2.3 ? m.slab : m.floor);
      if (d < 1.6) c.set(x, y0 + 2, z, m.wall);
    }
    for (const b of w.braziers) if (b.x === x && b.z === z) { c.set(x, b.y - 3, z, m.floor); c.set(x, b.y - 2, z, m.wall); c.set(x, b.y - 1, z, m.wall); }

    if (far > HALF + 1) return;
    const wall = (y: number): number => (rand3(w.index + 78, x, y, z) < 0.3 ? m.old : m.wall), corner = (dx > 0 ? 1 : 0) | (dz > 0 ? 2 : 0), fallen = corner === broken && dx !== 0 && dz !== 0;
    // Piers two by two at the corners.
    if (far <= HALF && near >= HALF - 1) for (let h = 1; h < DECK; h++) c.set(x, y0 + h, z, wall(h));
    // Arches: the wall between two piers steps down toward them.
    if (far === HALF && near < HALF - 1) for (let h = DECK - (near === HALF - 2 ? 3 : near ? 2 : 1); h < DECK; h++) c.set(x, y0 + h, z, wall(h));
    if (far <= HALF + 1 && far >= 2) {
      c.set(x, y0 + DECK, z, far > HALF ? (fallen ? 0 : makeState(m.slab, V_UPPER)) : wall(DECK));
      if (far === HALF && !(fallen && near > 1)) {
        c.set(x, y0 + DECK + 1, z, wall(DECK + 1));
        if ((near === HALF || near === 1) && !fallen) c.set(x, y0 + DECK + 2, z, near === HALF ? wall(DECK + 2) : m.slab);
      }
    }
  });
  // What has fallen from the crown lies at its foot.
  const sx = broken & 1 ? 1 : -1, sz = broken & 2 ? 1 : -1;
  for (const [dx, dz, h] of [[6, 4, 1], [5, 6, 1], [7, 5, 0]] as const) c.set(w.x + sx * dx, y0 + 1, w.z + sz * dz, h ? m.old : m.slab);
  c.set(w.x, w.y, w.z, B.waylamp_dark);
}

/**
 * What is left of the lamplighters' first ring, sunk into the meadow: two stumps of pillars left and right of the view with
 * what broke off them at their feet, and one that has fallen behind it. Everywhere else there is only turf, in the middle
 * right over the lid of the Well: a stone alone in the grass is a loose square and not a ruin.
 */
export function buildCamp(c: Canvas, layout: Layout): void {
  const { look, side, seed } = layout, old = (x: number, z: number): number => { const d = rand2(seed ^ 0x91, x, z); return d < 0.4 ? B.mossy_stone_bricks : d < 0.6 ? B.stone_bricks : d < 0.86 ? B.mossy_cobblestone : B.cobblestone; };
  const free = (x: number, z: number): boolean => (layout.trailAt(x, z)?.d ?? 9) > TRAIL_CORE + 0.6;
  // Two pillars, one taller than the other, each on a foot that has crumbled to one side.
  for (const [ahead, right, tall] of [[2.5, -6, 3], [2, 6, 1]] as const) {
    const x = Math.round(look.x * ahead + side.x * right), z = Math.round(look.z * ahead + side.z * right);
    if (!free(x, z)) continue;
    // The paving it stood on, all of it on the side that looks to the middle of the ring.
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx * side.x * right + dz * side.z * right <= 0.2 * Math.abs(right) && free(x + dx, z + dz) && c.get(x + dx, CAMP, z + dz) !== 0) c.set(x + dx, CAMP, z + dz, rand2(seed ^ 0x92, x + dx, z + dz) < 0.5 ? B.mossy_stone_bricks : B.stone_bricks);
    for (let h = -3; h <= tall; h++) if (h >= 0 || c.get(x, CAMP + h, z) === 0) c.set(x, CAMP + h, z, h > 0 && h === tall ? B.mossy_stone_bricks : old(x, z + h * 7));
    if (tall === 1) c.set(x, CAMP + 2, z, B.stone_brick_slab);
    const fx = x + Math.sign(Math.round(side.x * right)), fz = z + (Math.abs(side.x) > 0.5 ? 0 : Math.sign(Math.round(side.z * right)));
    if ((fx !== x || fz !== z) && free(fx, fz) && c.get(fx, CAMP, fz) !== 0) { c.set(fx, CAMP, fz, B.dirt); c.set(fx, CAMP + 1, fz, tall === 3 ? B.mossy_cobblestone : B.cobblestone_slab); }
  }
  // The third lies in the grass behind whoever wakes up here.
  const alongX = Math.abs(side.x) > 0.5, bx = Math.round(-look.x * 7.4 + side.x * 2), bz = Math.round(-look.z * 7.4 + side.z * 2);
  for (let k = 0; k < 4; k++) {
    const x = alongX ? bx + k : bx, z = alongX ? bz : bz + k;
    if (k !== 2 && free(x, z) && c.get(x, CAMP + 1, z) === 0 && c.get(x, CAMP, z) !== 0) c.set(x, CAMP + 1, z, k === 3 ? B.cobblestone_slab : old(x, z));
  }
}

/** One column of a trail: a strip of trodden earth three wide without a gap, here and there worn a block wider, and boards with a rail where there is water. `ground` is the top cell there. */
export function treadTrail(c: Canvas, x: number, z: number, at: { d: number; y: number; along: number }, ground: number, seed: number): void {
  if (ground < SEA - 1 || (ground < SEA && at.y > SEA + 1 && c.get(x, SEA - 1, z) === B.water)) {
    if (at.d > TRAIL_CORE + 0.5) return;
    const y = Math.ceil(at.y) - 1;
    c.set(x, y, z, B.oak_planks);
    for (let h = 1; h <= 3; h++) c.set(x, y + h, z, 0);
    if (at.d > TRAIL_CORE - 0.4 && hash2(seed ^ 0x93, x >> 1, z >> 1) % 7) c.set(x, y + 1, z, B.oak_fence);
    // A pile every few steps, down to the bed.
    if (at.along % 6 === 0 && at.d > TRAIL_CORE - 0.4) for (let h = y - 1; h > ground; h--) c.set(x, h, z, B.oak_log);
    return;
  }
  const worn = rand2(seed ^ 0x94, x, z);
  if (at.d > TRAIL_CORE + 0.6 || (at.d >= TRAIL_CORE && worn > 0.1)) return;
  const old = c.get(x, ground, z);
  // On sand only flat stones show the way.
  if (old === B.sand || old === B.red_sand) { if (at.d < 1.1 && worn < 0.5) c.set(x, ground, z, old === B.sand ? B.sandstone : B.red_sandstone); return; }
  c.set(x, ground, z, B.coarse_dirt);
}

/** A flag on a fence post every so often beside the trail, its cloth pointing on toward the tower. */
export function flagTrail(c: Canvas, t: Trail, topAt: (x: number, z: number) => number): void {
  for (let i = 18; i < t.count - 14; i += 26) {
    const dx = t.xs[i + 4] - t.xs[i - 4], dz = t.zs[i + 4] - t.zs[i - 4], len = Math.sqrt(dx * dx + dz * dz) || 1, side = (i / 2) % 2 ? 3.4 : -3.4;
    const x = Math.round(t.xs[i] - (dz / len) * side), z = Math.round(t.zs[i] + (dx / len) * side);
    if (!c.inside(x, z)) continue;
    const y = topAt(x, z);
    if (y < SEA - 1 || Math.abs(y + 1 - t.ys[i]) > 3) continue;
    c.set(x, y + 1, z, B.oak_fence); c.set(x, y + 2, z, B.oak_fence);
    c.set(x, y + 3, z, withFacing(B.signal_flag, facingToward(dx, dz)));
  }
}
/** A log that lies along one of the two level directions. */
export const lying = (log: number, alongX: boolean): number => makeState(log, alongX ? AXIS_X : AXIS_Z);
