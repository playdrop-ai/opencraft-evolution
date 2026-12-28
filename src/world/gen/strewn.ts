/**
 * What lies about in the land: big stones, bushes and fallen trunks. Like the trees they come from squares of their own
 * and from nothing else, so every chunk a stone reaches into puts down the same one. They come after the trees and keep
 * off trails, places and the first view.
 */
import { SEA, makeState } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash2, hash3, rand2 } from "../hash";
import { AXIS_X, AXIS_Z } from "../variants";
import type { Canvas } from "./canvas";
import type { Layout } from "./layout";
import { BIRCH, CANYON, DESERT, FOREST, PEAKS, PLAINS, SWAMP, TAIGA } from "./regions";
import { isHot, isSoil, layer, type GroundAt } from "./trees";

const B = BLOCK;
/** Side of the squares that may hold one thing, and how far it can reach from its middle. */
const GRID = 9, REACH = 4;

/** Shares of the squares with a stone and with a fallen trunk, by region. */
function share(region: number): readonly [stone: number, trunk: number] {
  switch (region) {
    case PLAINS: return [0.035, 0]; case FOREST: return [0.05, 0.07]; case BIRCH: return [0.05, 0.05]; case TAIGA: return [0.12, 0.06];
    case PEAKS: return [0.12, 0.01]; case SWAMP: return [0.01, 0.07]; case DESERT: return [0.035, 0]; case CANYON: return [0.03, 0]; default: return [0, 0];
  }
}
/** Bushes stand where a wood begins, a few inside it, and in hot meadows. */
function bushes(region: number, woods: number, hot: boolean): number {
  switch (region) {
    case FOREST: case BIRCH: return woods > 0.05 && woods < 0.36 ? 0.62 : 0.16;
    case PLAINS: return hot ? 0.16 : woods > 0.02 ? 0.4 : 0.045;
    case TAIGA: return woods > 0.08 && woods < 0.3 ? 0.4 : 0.1;
    case SWAMP: return 0.16; default: return 0;
  }
}
const STONES: Readonly<Record<number, readonly (readonly [main: number, patch: number])[]>> = {
  [PLAINS]: [[B.stone, B.andesite], [B.stone, B.mossy_cobblestone]], [FOREST]: [[B.stone, B.mossy_cobblestone], [B.andesite, B.stone]], [BIRCH]: [[B.stone, B.mossy_cobblestone], [B.stone, B.granite]],
  [TAIGA]: [[B.mossy_cobblestone, B.stone], [B.mossy_cobblestone, B.cobblestone]], [PEAKS]: [[B.stone, B.andesite], [B.stone, B.dark_stone]], [SWAMP]: [[B.mossy_cobblestone, B.stone]],
  [DESERT]: [[B.sandstone, B.sandstone]], [CANYON]: [[B.red_sandstone, B.red_sandstone]],
};

export function strew(c: Canvas, layout: Layout, groundAt: GroundAt): void {
  const s = layout.seed;
  for (let j = Math.floor((c.z0 - REACH) / GRID); j * GRID < c.z0 + 16 + REACH; j++) for (let i = Math.floor((c.x0 - REACH) / GRID); i * GRID < c.x0 + 16 + REACH; i++) {
    const h = hash2(s ^ 0x231, i, j), x = i * GRID + (h % GRID), z = j * GRID + ((h >>> 8) % GRID);
    if (x <= c.x0 - REACH || x >= c.x0 + 16 + REACH || z <= c.z0 - REACH || z >= c.z0 + 16 + REACH) continue;
    const dice = rand2(s ^ 0x232, i, j);
    if (dice > 0.75) continue;
    const { top, region, block, woods } = groundAt(x, z), [stone, trunk] = share(region), more = stone + trunk + bushes(region, woods / 255, region === PLAINS && isHot(s, x, z));
    if (top < SEA || dice >= more || !layout.isFree(x, z, REACH) || layout.inView(x, z)) continue;
    if (dice < stone) boulder(c, groundAt, x, top, z, region, h);
    else if (!isSoil(block)) continue;
    else if (dice < stone + trunk) fallen(c, groundAt, x, top, z, region === TAIGA ? B.spruce_log : region === BIRCH ? B.birch_log : B.oak_log, h);
    else bush(c, x, top, z, region === TAIGA, h);
  }
}

/** A lump of rock, as if the ice had left it: flat, a third of it in the ground, all of one stone but for what has gathered at its foot. */
function boulder(c: Canvas, groundAt: GroundAt, x: number, y: number, z: number, region: number, h: number): void {
  const big = ((h >>> 16) & 255) / 255, a = 1.3 + big * big * 1.9, b = a * (0.7 + ((h >>> 24) & 15) / 40), tall = 0.9 + a * 0.75, kinds = STONES[region], [main, patch] = kinds[(h >>> 28) % kinds.length];
  c.columns(x, z, 3.4, (px, pz, dx, dz) => {
    const d = (dx * dx) / (a * a) + (dz * dz) / (b * b);
    if (d >= 1) return;
    const g = groundAt(px, pz).top, to = y + Math.round(tall * Math.sqrt(1 - d) - (hash2(h, px, pz) % 5) * 0.12);
    if (g < y - 3 || g >= to) return;
    if (isSoil(c.get(px, g, pz) & 1023)) c.set(px, g, pz, B.dirt);
    // Around a trunk, not in its place.
    for (let py = g + 1; py <= to; py++) c.leaf(px, py, pz, py > g + 1 || hash2(h, px >> 1, pz >> 1) % 3 ? main : patch);
  });
}
/** Three to six logs in the grass where the ground is level, and the stump they broke from. */
function fallen(c: Canvas, groundAt: GroundAt, x: number, y: number, z: number, log: number, h: number): void {
  const alongX = (h & 0x10000) !== 0, long = 3 + ((h >>> 17) % 4), state = makeState(log, alongX ? AXIS_X : AXIS_Z), from = -(long >> 1);
  const level = (k: number): boolean => groundAt(alongX ? x + k : x, alongX ? z : z + k).top === y;
  for (let k = from; k < from + long; k++) if (!level(k)) return;
  for (let k = from; k < from + long; k++) c.log(alongX ? x + k : x, y + 1, alongX ? z : z + k, state);
  const stump = from + long + 1;
  if (stump < REACH && level(stump)) c.log(alongX ? x + stump : x, y + 1, alongX ? z : z + stump, log);
}
/** Leaves around one piece of wood, up to the chest. */
function bush(c: Canvas, x: number, y: number, z: number, spruce: boolean, h: number): void {
  const wide = (h >>> 16) % 3, leaf = spruce ? B.spruce_leaves : B.oak_leaves, t = { x, z, seed: h | 0 };
  layer(c, t, leaf, y + 1, wide === 2 ? 2.25 : wide ? 1.5 : 1.1, wide === 2 ? 0.4 : 0.3);
  if (wide) layer(c, t, leaf, y + 2, wide === 2 ? 1.1 : 0.5, 0);
  c.set(x, y + 1, z, spruce ? B.spruce_log : B.oak_log);
}
