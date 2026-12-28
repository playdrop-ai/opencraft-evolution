/**
 * Trees. A place for one lies in every square of four blocks, and the land there says how many of them are taken, so a tree
 * is known from its square alone and every chunk it reaches into draws the same one.
 *
 * Proportions: an oak is four to six logs high under a round crown, a birch slimmer and a log higher, a spruce a tall cone
 * of tiers. Whoever walks through a wood walks under its crowns: three blocks stay free below an oak or a birch, two below
 * a spruce. One oak in ten grows big, with boughs. In hot meadows they lean and spread a flat roof. And in old woods, a walk
 * apart from each other, stand a few giants.
 */
import { SEA, makeState } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { Rng, hash2, hash3, noise2, rand2 } from "../hash";
import { AXIS_X, AXIS_Z } from "../variants";
import type { Canvas } from "./canvas";
import type { Layout } from "./layout";
import { BIRCH, FOREST, PEAKS, PLAINS, SWAMP, TAIGA } from "./regions";

const B = BLOCK;
/** Blocks between two places for a tree, and between two for a giant. */
export const TREE_GRID = 4, GIANT_GRID = 44;
/** How far the leaves of a common tree and of a giant can reach from the trunk. */
export const TREE_REACH = 6, GIANT_REACH = 11;
export const enum TreeKind { Oak, BigOak, Birch, Spruce, SwampOak, GiantOak, GiantSpruce, /** Flat and leaning, in hot meadows. */ Umbrella }
export interface Tree { readonly kind: TreeKind; readonly x: number; /** Highest solid cell under the trunk. */ readonly y: number; readonly z: number; readonly seed: number }

/** What a tree has to know about the column it stands on. */
export interface Ground { readonly top: number; readonly block: number; readonly region: number; /** 0-255 */ readonly woods: number; readonly cold: number }
export type GroundAt = (x: number, z: number) => Ground;
const SOIL = new Uint8Array(1024);
for (const key of ["grass_block", "dirt", "coarse_dirt", "forest_floor", "snowy_grass", "mud"]) SOIL[B[key]] = 1;
export const isSoil = (block: number): boolean => SOIL[block] === 1;

/** Where the tree of a square stands, if it has one. */
export const treeSpot = (seed: number, i: number, j: number): [number, number] => { const h = hash2(seed ^ 0x211, i, j); return [i * TREE_GRID + (h % 3), j * TREE_GRID + ((h >>> 8) % 3)]; };
/** No land has trees on a larger share of its squares: what lies above needs no look at the ground. */
const MOST = 0.47;
/** Whether the square has a tree, in land where this share of the squares has one. */
export const hasTree = (seed: number, i: number, j: number, woods: number): boolean => rand2(seed ^ 0x212, i, j) < woods;
/** Meadows on the way to a desert. The same slow noise that says where deserts lie; it is asked for the few trees of a meadow only. */
export const isHot = (seed: number, x: number, z: number): boolean => noise2(seed ^ 0x1a, x / 780, z / 780) > 0.13;
export function kindOf(seed: number, i: number, j: number, region: number, cold: number): TreeKind {
  const h = hash2(seed ^ 0x213, i, j), d = h % 100;
  switch (region) {
    case BIRCH: return d < 82 ? TreeKind.Birch : d < 97 ? TreeKind.Oak : TreeKind.BigOak;
    case TAIGA: return TreeKind.Spruce;
    case PEAKS: return cold > 60 || d < 60 ? TreeKind.Spruce : TreeKind.Oak;
    case SWAMP: return TreeKind.SwampOak;
    case PLAINS: return isHot(seed, i * TREE_GRID, j * TREE_GRID) ? (d < 72 ? TreeKind.Umbrella : TreeKind.Oak) : d < 70 ? TreeKind.Oak : d < 84 ? TreeKind.Birch : TreeKind.BigOak;
    default: return d < 80 ? TreeKind.Oak : d < 90 ? TreeKind.Birch : TreeKind.BigOak;
  }
}

/** All trees that reach into a square of the land, always in the same order. */
export function treesIn(layout: Layout, groundAt: GroundAt, x0: number, z0: number, size: number): Tree[] {
  const s = layout.seed, out: Tree[] = [], giants: Tree[] = [];
  const near = (v: number, reach: number, grid: number): number => Math.floor((v - reach) / grid);
  for (let j = near(z0, GIANT_REACH, GIANT_GRID); j * GIANT_GRID < z0 + size + GIANT_REACH; j++) for (let i = near(x0, GIANT_REACH, GIANT_GRID); i * GIANT_GRID < x0 + size + GIANT_REACH; i++) {
    // Ask about the ground only where it matters: far ground may not be known.
    const [x, z] = giantSpot(s, i, j);
    if (x <= x0 - GIANT_REACH || x >= x0 + size + GIANT_REACH || z <= z0 - GIANT_REACH || z >= z0 + size + GIANT_REACH) continue;
    const t = giantAt(layout, groundAt, i, j);
    if (t) giants.push(t);
  }
  const old = giants.length ? giants : NONE;
  for (let j = near(z0, TREE_REACH, TREE_GRID); j * TREE_GRID < z0 + size + TREE_REACH; j++) for (let i = near(x0, TREE_REACH, TREE_GRID); i * TREE_GRID < x0 + size + TREE_REACH; i++) {
    const dice = rand2(s ^ 0x212, i, j), home = i * i + j * j < 36 ? layout.homeTrees.findIndex((t) => Math.floor(t.x / TREE_GRID) === i && Math.floor(t.z / TREE_GRID) === j) : -1;
    if (dice > MOST && home < 0) continue;
    const [x, z] = home < 0 ? treeSpot(s, i, j) : [layout.homeTrees[home].x, layout.homeTrees[home].z];
    const g = groundAt(x, z);
    if (!isSoil(g.block) || g.top < SEA - 1) continue;
    if (home < 0) { if (dice >= g.woods / 255 || !layout.isFree(x, z, 2) || layout.inView(x, z)) continue; }
    // Nothing else grows right at the foot of a giant.
    if (old.some((o) => (o.x - x) * (o.x - x) + (o.z - z) * (o.z - z) < 20)) continue;
    let kind = home < 0 ? kindOf(s, i, j, g.region, g.cold) : home === 1 ? TreeKind.Birch : TreeKind.Oak;
    // A big one reaches over a tower or a roof that a common one stays clear of.
    if ((kind === TreeKind.BigOak || kind === TreeKind.Umbrella) && !layout.isFree(x, z, 6)) kind = TreeKind.Oak;
    out.push({ kind, x, y: g.top, z, seed: hash2(s ^ 0x214, i, j) | 0 });
  }
  return [...giants, ...out];
}
const NONE: Tree[] = [];

function giantSpot(seed: number, i: number, j: number): [x: number, z: number, h: number] { const h = hash2(seed ^ 0x216, i, j); return [i * GIANT_GRID + 4 + (h % (GIANT_GRID - 8)), j * GIANT_GRID + 4 + ((h >>> 10) % (GIANT_GRID - 8)), h]; }
export function giantAt(layout: Layout, groundAt: GroundAt, i: number, j: number): Tree | null {
  const s = layout.seed;
  if (rand2(s ^ 0x215, i, j) > 0.5) return null;
  const [x, z, h] = giantSpot(s, i, j);
  if (x * x + z * z < 24 * 24 || !layout.isFree(x, z, GIANT_REACH)) return null;
  const g = groundAt(x, z);
  if ((g.region !== FOREST && g.region !== TAIGA) || !isSoil(g.block) || g.top < SEA || g.top > 88 || g.woods < 40) return null;
  // Both sides of so thick a trunk have to touch the ground.
  let low = g.top;
  for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]]) { const n = groundAt(x + dx, z + dz).top; if (Math.abs(n - g.top) > 1) return null; low = Math.min(low, n); }
  return { kind: g.region === TAIGA ? TreeKind.GiantSpruce : TreeKind.GiantOak, x, y: low, z, seed: h | 0 };
}

const OAK = [B.oak_log, B.oak_leaves] as const, BIRCH_WOOD = [B.birch_log, B.birch_leaves] as const, SPRUCE = [B.spruce_log, B.spruce_leaves] as const;
type Wood = readonly [log: number, leaves: number];

/** How many logs stand above each other, from and to, by kind. */
const TALL: readonly (readonly [number, number])[] = [[4, 6], [7, 10], [5, 7], [7, 12], [5, 6], [12, 16], [19, 27], [4, 5]];
/** Height of the trunk: the first dice of a tree, so that somebody who draws it from afar gets it without growing it. */
export const tallOf = (t: Tree, rng = new Rng(t.seed)): number => rng.int(...TALL[t.kind]);
/** The lowest leaves of a common oak or birch, counted like its logs. Three blocks at least stay free under them. */
export const crownFrom = (birch: boolean, tall: number): number => Math.max(4, tall - (birch ? 2 : 1));

export function growTree(c: Canvas, t: Tree): void {
  const rng = new Rng(t.seed), { x, y, z } = t;
  // The turf under a trunk is gone.
  const root = (dx = 0, dz = 0): void => { if (SOIL[c.get(x + dx, y, z + dz) & 1023]) c.set(x + dx, y, z + dz, B.dirt); };
  switch (t.kind) {
    case TreeKind.Oak: { root(); const h = tallOf(t, rng); crown(c, t, OAK, y + crownFrom(false, h), h > 4); trunk(c, x, z, y, h, OAK[0]); return; }
    case TreeKind.Birch: {
      root(); const h = tallOf(t, rng);
      const low = y + crownFrom(true, h); layer(c, t, BIRCH_WOOD[1], low, 1.1, 0); crown(c, t, BIRCH_WOOD, low + 1, h > 5); trunk(c, x, z, y, h, BIRCH_WOOD[0]); return;
    }
    case TreeKind.SwampOak: { root(); const h = tallOf(t, rng); layer(c, t, OAK[1], y + h - 1, 3.2, 0.4); layer(c, t, OAK[1], y + h, 2.4, 0.3); layer(c, t, OAK[1], y + h + 1, 1.1, 0); trunk(c, x, z, y, h, OAK[0]); return; }
    case TreeKind.Spruce: { root(); return spruce(c, t, rng); }
    case TreeKind.BigOak: { root(); return bigOak(c, t, rng); }
    case TreeKind.Umbrella: { root(); return umbrella(c, t, rng); }
    case TreeKind.GiantOak: { for (const [dx, dz] of CROSS) root(dx, dz); return giantOak(c, t, rng); }
    case TreeKind.GiantSpruce: { for (const [dx, dz] of SQUARE) root(dx, dz); return giantSpruce(c, t, rng); }
  }
}
const CROSS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const, SQUARE = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;

function trunk(c: Canvas, x: number, z: number, y: number, h: number, log: number): void { if (c.inside(x, z)) for (let k = 1; k <= h; k++) c.log(x, y + k, z, log); }
/** The cell one step nearer to the middle, along the longer way: a leaf at a torn edge holds on to that one. */
const nearer = (dx: number, dz: number): number => { const ax = Math.abs(dx), az = Math.abs(dz); return ax >= az ? (ax - 1) * (ax - 1) + az * az : ax * ax + (az - 1) * (az - 1); };
/** A flat round of leaves. `gaps` is the share of its outermost cells that are missing. */
export function layer(c: Canvas, t: { readonly x: number; readonly z: number; readonly seed: number }, leaf: number, y: number, r: number, gaps: number, mx = t.x, mz = t.z): void {
  const edge = (r - 0.9) * (r - 0.9);
  c.columns(mx, mz, r, (x, z, dx, dz) => {
    const d = dx * dx + dz * dz;
    if (d <= r * r && (d <= edge || !gaps || (nearer(dx, dz) <= edge && (hash3(t.seed, x, y, z) & 255) >= gaps * 255))) c.leaf(x, y, z, leaf);
  });
}
/** The round crown of a common tree from its lowest leaves up: two broad layers, a small one and, on most, a tip. Three corners of four are cut off. */
function crown(c: Canvas, t: Tree, wood: Wood, low: number, tip: boolean): void {
  c.columns(t.x, t.z, 2, (x, z, dx, dz) => {
    const ax = Math.abs(dx), az = Math.abs(dz), corner = ax === 2 && az === 2;
    for (let y = low; y < low + 2; y++) if (!corner || hash3(t.seed, x, y, z) % 4 === 0) c.leaf(x, y, z, wood[1]);
    if (ax <= 1 && az <= 1) { if (ax + az < 2 || hash3(t.seed, x, low + 2, z) % 3) c.leaf(x, low + 2, z, wood[1]); if (tip && ax + az < 2) c.leaf(x, low + 3, z, wood[1]); }
  });
}
/** A ball of leaves, flatter than round, with a torn edge. */
function ball(c: Canvas, seed: number, bx: number, by: number, bz: number, r: number, leaf: number): void {
  c.columns(bx, bz, r, (x, z, dx, dz) => {
    for (let y = Math.ceil(by - r * 0.72); y <= by + r * 0.72; y++) {
      const dy = (y - by) / 0.72, d = dx * dx + dy * dy + dz * dz;
      if (d < (r - 0.8) * (r - 0.8) || (d <= r * r && nearer(dx, dz) + dy * dy < (r - 0.8) * (r - 0.8) && hash3(seed, x, y, z) % 5 > 1)) c.leaf(x, y, z, leaf);
    }
  });
}
/** A bough from one cell to another. Every log touches the last one with a face, and lies the way the bough runs. */
function bough(c: Canvas, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, log: number): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)))), flat = Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? AXIS_X : AXIS_Z;
  let px = x0, py = y0, pz = z0;
  for (let k = 0; k <= n; k++) {
    const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n), z = Math.round(z0 + ((z1 - z0) * k) / n);
    while (py !== y) { py += Math.sign(y - py); c.log(px, py, pz, log); }
    while (px !== x) { px += Math.sign(x - px); c.log(px, py, pz, makeState(log, flat)); }
    while (pz !== z) { pz += Math.sign(z - pz); c.log(px, py, pz, makeState(log, flat)); }
  }
}

function spruce(c: Canvas, t: Tree, rng: Rng): void {
  const h = tallOf(t, rng), bare = rng.int(2, 3), widest = h > 9 ? 3 : 2, top = t.y + h + 1;
  c.leaf(t.x, top, t.z, SPRUCE[1]);
  // From the tip down every second tier steps back in, a little wider each time.
  for (let k = 1, y = top - 1; y > t.y + bare; k++, y--) {
    const wide = Math.min(widest, 1 + Math.floor(k / 3)), r = k % 2 ? wide : Math.max(1, wide - 1);
    layer(c, t, SPRUCE[1], y, r === 1 ? 1.05 : r === 2 ? 2.25 : 3.2, 0);
  }
  trunk(c, t.x, t.z, t.y, h, SPRUCE[0]);
}
function bigOak(c: Canvas, t: Tree, rng: Rng): void {
  const h = tallOf(t, rng), n = rng.int(3, 5), turn = rng.int(0, 7), ends: number[][] = [];
  for (let k = 0; k < n; k++) {
    const [dx, dz] = AROUND[(turn + Math.floor((k * 8) / n)) & 7], far = rng.range(1.8, 3), from = rng.int(4, h - 2);
    ends.push([t.x + dx * far, t.y + from + rng.int(1, 2), t.z + dz * far, from]);
  }
  ball(c, t.seed, t.x, t.y + h, t.z, 2.9, OAK[1]);
  for (const [x, y, z] of ends) ball(c, t.seed, x, y + 0.6, z, 2.4, OAK[1]);
  trunk(c, t.x, t.z, t.y, h, OAK[0]);
  for (const [x, y, z, from] of ends) bough(c, t.x, t.y + from, t.z, x, y, z, OAK[0]);
}
/** Two boughs that lean away from each other, each under a flat roof. */
function umbrella(c: Canvas, t: Tree, rng: Rng): void {
  const h = tallOf(t, rng), turn = rng.int(0, 7), high = t.y + h + rng.int(2, 3), ends: number[][] = [];
  for (const [side, y, r] of [[0, high, 3.3], [3 + rng.int(0, 2), high - 2, 2.3]]) { const [dx, dz] = AROUND[(turn + side) & 7]; ends.push([Math.round(t.x + dx * 2.2), y, Math.round(t.z + dz * 2.2), r]); }
  for (const [x, y, z, r] of ends) { layer(c, t, OAK[1], y, r, 0.25, x, z); layer(c, t, OAK[1], y + 1, r - 1.6, 0, x, z); }
  trunk(c, t.x, t.z, t.y, h - 1, OAK[0]);
  for (const [x, y, z] of ends) bough(c, t.x, t.y + h - 1, t.z, x, y, z, OAK[0]);
}
const AROUND = [[1, 0], [0.71, 0.71], [0, 1], [-0.71, 0.71], [-1, 0], [-0.71, -0.71], [0, -1], [0.71, -0.71]] as const;
function giantOak(c: Canvas, t: Tree, rng: Rng): void {
  const h = tallOf(t, rng), n = rng.int(5, 7), turn = rng.int(0, 7), ends: number[][] = [];
  for (let k = 0; k < n; k++) {
    const [dx, dz] = AROUND[(turn + k * 3) & 7], far = rng.range(3.6, 6.4), from = rng.int(Math.floor(h * 0.45), h - 3);
    ends.push([t.x + dx * far, t.y + from + rng.int(2, 3), t.z + dz * far, from]);
  }
  ball(c, t.seed, t.x, t.y + h + 0.5, t.z, 4.6, OAK[1]);
  for (const [x, y, z] of ends) ball(c, t.seed, x, y + 0.8, z, 3.5, OAK[1]);
  for (const [dx, dz] of CROSS) { const tall = dx || dz ? Math.floor(h * (0.55 + 0.3 * rng.next())) : h; for (let k = -1; k <= tall; k++) c.log(t.x + dx, t.y + k, t.z + dz, OAK[0]); }
  // Roots run out over the ground.
  for (const [dx, dz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) { const up = rng.int(1, 3); for (let k = -1; k <= up; k++) c.log(t.x + dx, t.y + k, t.z + dz, OAK[0]); }
  for (const [x, y, z, from] of ends) bough(c, t.x, t.y + from, t.z, x, y, z, OAK[0]);
}
function giantSpruce(c: Canvas, t: Tree, rng: Rng): void {
  const h = tallOf(t, rng), bare = Math.floor(h * 0.3), top = t.y + h + 1, mx = t.x + 0.5, mz = t.z + 0.5;
  for (let k = 0, y = top; y > t.y + bare; k++, y--) layer(c, t, SPRUCE[1], y, Math.min(4.9, 0.8 + (k / 3.2) * 0.55 + (k % 3) * 0.75), k > 2 ? 0.25 : 0, mx, mz);
  for (const [dx, dz] of SQUARE) for (let k = -1; k <= h - (dx + dz); k++) c.log(t.x + dx, t.y + k, t.z + dz, SPRUCE[0]);
}
