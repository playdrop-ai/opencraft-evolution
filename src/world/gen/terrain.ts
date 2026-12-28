/**
 * The bare land of one chunk: hills, water, soil, rock and ore, and the caves in it. No plant and nothing built.
 *
 * A cell is solid where `height - y + wild * noise` is above zero. The noise is worked out every four blocks and drawn out
 * between, which makes the round shoulders, the hollows and the overhangs. Every chunk is made from the seed alone.
 */
import { CHUNK, HEIGHT, SEA } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash2, hash3, mix, noise2, noise3, ramp, unit } from "../hash";
import { RAW, SNOW_LINE, newColumn, rawAt } from "./climate";
import type { Layout } from "./layout";
import { fillVeins, stoneKinds } from "./ore";
import { digShafts } from "./shafts";
import { BEACH, CANYON, DESERT, LAKE, PEAKS, PLAINS, RIVER, SWAMP, TAIGA } from "./regions";

const B = BLOCK;
/** Every hollow this deep is a lake of lava, which keeps it at rest everywhere. */
export const LAVA_LEVEL = 10;
/** Below about this height the rock turns dark. */
const DARK = 15;
const STEP = 4, NODES = CHUNK / STEP + 1, SLAB = NODES * NODES;
const LEVELS = HEIGHT / STEP + 1;

/** The land of a chunk before anything grows on it. Shared and kept for the neighbours: never change it. */
export interface Terrain {
  readonly blocks: Uint16Array;
  /** Highest solid cell of every column, water not counted. */
  readonly tops: Uint8Array;
  readonly region: Uint8Array;
  /** Share of the places for a tree that have one, 0-255. */
  readonly woods: Uint8Array;
  /** 0 mild to 255 snowbound. */
  readonly cold: Uint8Array;
  /** Cells of ground with nothing under them. mend.ts asks every one of them what it holds on to. */
  readonly ceilings: Uint16Array;
}

const rawNodes = new Float64Array(SLAB * RAW), rawHere = new Float64Array(RAW);
const height = new Float32Array(256), wild = new Float32Array(256), bare = new Float32Array(256);
const hills = new Float32Array(SLAB * LEVELS), kindA = new Float32Array(SLAB * LEVELS), kindB = new Float32Array(SLAB * LEVELS);
const wayA = new Float32Array(SLAB * LEVELS), wayB = new Float32Array(SLAB * LEVELS), wayC = new Float32Array(SLAB * LEVELS), wayD = new Float32Array(SLAB * LEVELS), room = new Float32Array(SLAB * LEVELS);
/** What can be open at all in a box of 4 x 4 x 4 cells: 1 the wide tunnels, 2 the narrow ones, 4 a room. */
const might = new Uint8Array(16 * LEVELS);
/** Which nodes need the second noise of the wide tunnels (1) and of the narrow ones (2). */
const second = new Uint8Array(SLAB * LEVELS);
const col = newColumn();
/** The slow noises that say what kind of cave lies where: wide halls, clefts and how tall they are, and water. */
const DEEPS = 5, deepNodes = new Float32Array(SLAB * DEEPS);
const enum Deep { Hall, Cleft, Gate, Middle, Pool }

/** Whether a value between eight nodes can come within `near` of zero. */
function crosses(a: Float32Array, i: number, near: number): boolean {
  let low = Infinity, high = -Infinity;
  for (let k = 0; k < 8; k++) { const v = a[i + (k & 1) + (k & 2 ? NODES : 0) + (k & 4 ? SLAB : 0)]; if (v < low) low = v; if (v > high) high = v; }
  return low < near && high > -near;
}
/** Value between eight nodes. `i` is the lowest of them. */
function between(a: Float32Array, i: number, fx: number, fy: number, fz: number): number {
  const p = a[i] + (a[i + 1] - a[i]) * fx, q = a[i + NODES] + (a[i + NODES + 1] - a[i + NODES]) * fx;
  const r = a[i + SLAB] + (a[i + SLAB + 1] - a[i + SLAB]) * fx, s = a[i + SLAB + NODES] + (a[i + SLAB + NODES + 1] - a[i + SLAB + NODES]) * fx;
  const near = p + (q - p) * fz, far = r + (s - r) * fz;
  return near + (far - near) * fy;
}

/** The noise that pushes the ground up and down, -1 to 1. */
export function hillAt(seed: number, x: number, y: number, z: number): number {
  const v = noise3(seed ^ 0x51, x / 46, y / 30, z / 46) * 0.8 + noise3(seed ^ 0x52, x / 19, y / 15, z / 19) * 0.36;
  return v > 1 ? 1 : v < -1 ? -1 : v;
}
/** The noise that frays the edge of snow, rock and scree: tongues of five blocks, so that no border is a scatter of single blocks. */
export const frayAt = (seed: number, x: number, z: number): number => noise2(seed ^ 0x68, x / 5.3, z / 5.3);
/** Above `SNOW_LINE` snow lies on the ground. `cold` is 0-255, `slow` and `fray` are noises and `dice` a throw for the column. */
export const snowiness = (cold: number, y: number, slow: number, fray: number, dice: number): number => cold * 0.13 + y + 1 + slow * 4 + fray * 1.6 + (dice - 0.5) * 0.4;
/** Above 0.62 a slope is bare rock, a little below it scree. */
export const rockiness = (bare: number, slow: number, fray: number, dice: number): number => bare + slow * 0.35 + fray * 0.06 + (dice - 0.5) * 0.02;

export function makeTerrain(layout: Layout, cx: number, cz: number): Terrain {
  const seed = layout.seed, x0 = cx * CHUNK, z0 = cz * CHUNK;
  const land: Terrain = { blocks: new Uint16Array(256 * HEIGHT), tops: new Uint8Array(256), region: new Uint8Array(256), woods: new Uint8Array(256), cold: new Uint8Array(256), ceilings: NONE };
  const { blocks, tops } = land, near = layout.near(cx, cz);

  // 1. What every column is like.
  for (let j = 0, n = 0; j < NODES; j++) for (let i = 0; i < NODES; i++, n++) rawAt(seed, x0 + i * STEP, z0 + j * STEP, rawNodes, n * RAW);
  let low = HEIGHT, high = 0;
  for (let c = 0; c < 256; c++) {
    const x = c & 15, z = c >> 4, n = ((z >> 2) * NODES + (x >> 2)) * RAW, fx = (x & 3) / 4, fz = (z & 3) / 4;
    for (let k = 0; k < RAW; k++) {
      const p = rawNodes[n + k], q = rawNodes[n + RAW + k], r = rawNodes[n + NODES * RAW + k], s = rawNodes[n + NODES * RAW + RAW + k];
      rawHere[k] = mix(p + (q - p) * fx, r + (s - r) * fx, fz);
    }
    layout.finish(x0 + x, z0 + z, rawHere, col, near);
    height[c] = col.height; wild[c] = col.wild; bare[c] = col.bare;
    land.region[c] = col.region; land.woods[c] = Math.round(col.woods * 255); land.cold[c] = Math.round(col.cold * 255);
    low = Math.min(low, Math.floor(col.height - col.wild)); high = Math.max(high, Math.ceil(col.height + col.wild));
  }

  // 2. Hills: solid or not.
  const from = Math.max(0, low >> 2), to = Math.min(LEVELS - 1, (high >> 2) + 1);
  for (let l = from; l <= to; l++) for (let j = 0, n = l * SLAB; j < NODES; j++) for (let i = 0; i < NODES; i++, n++) {
    hills[n] = hillAt(seed, x0 + i * STEP, l * STEP, z0 + j * STEP);
  }
  for (let c = 0; c < 256; c++) {
    const x = c & 15, z = c >> 4, h = height[c], w = wild[c], n = (z >> 2) * NODES + (x >> 2), fx = (x & 3) / 4, fz = (z & 3) / 4;
    const sure = Math.max(1, Math.floor(h - w)), end = Math.min(HEIGHT - 4, Math.ceil(h + w));
    for (let y = 0; y < sure; y++) blocks[(y << 8) | c] = B.stone;
    let top = sure - 1;
    for (let y = sure; y <= end; y++) if (h - y + w * between(hills, (y >> 2) * SLAB + n, fx, (y & 3) / 4, fz) > 0) { blocks[(y << 8) | c] = B.stone; top = y; }
    for (let y = sure; y < SEA; y++) if (blocks[(y << 8) | c] === 0) blocks[(y << 8) | c] = B.water;
    tops[c] = top;
  }

  // 3. What it is made of.
  const peak = Math.max(...tops);
  stoneKinds(seed, x0, z0, blocks, tops, peak, kindA, kindB, between);
  fillVeins(seed, x0, z0, blocks, tops, peak);
  for (let c = 0; c < 256; c++) dress(land, seed, x0 + (c & 15), z0 + (c >> 4), c);
  // Bedrock, torn at its upper edge, and the dark rock over it.
  for (let c = 0; c < 256; c++) {
    const x = x0 + (c & 15), z = z0 + (c >> 4), dark = DARK + Math.floor(noise2(seed ^ 0x53, x / 23, z / 23) * 3);
    for (let y = 0; y <= dark + 1; y++) {
      const i = (y << 8) | c, h = hash3(seed ^ 0x54, x, y, z);
      if (y === 0 || (y < 4 && h % 4 >= y)) blocks[i] = B.bedrock;
      // Between the teeth of the bedrock there is nothing to find: nobody could get at it.
      else if (y < 4 || ((y <= dark || h & 1) && ROCKS[blocks[i]])) blocks[i] = B.dark_stone;
    }
  }

  // 4. Caves.
  carve(layout, land, x0, z0, peak);
  digShafts(layout, land, x0, z0, dryFor(seed));
  return { ...land, ceilings: ceilingsOf(blocks, peak) };
}

const NONE = new Uint16Array(0), found = new Uint16Array(256 * HEIGHT);
/** Whether a cell can carry something, or be carried. */
export const firm = (id: number): boolean => id !== 0 && id !== B.water && id !== B.lava;
function ceilingsOf(blocks: Uint16Array, peak: number): Uint16Array {
  let n = 0;
  for (let i = 512, end = (peak + 1) << 8; i < end; i++) if (firm(blocks[i]) && !firm(blocks[i - 256])) found[n++] = i;
  return found.slice(0, n);
}

/** Rock that turns dark below, and that ore takes the place of. */
export const ROCKS = new Uint8Array(1024);
for (const key of ["stone", "granite", "diorite", "andesite", "limestone", "dirt", "gravel"]) ROCKS[B[key]] = 1;

const ORES = new Uint8Array(1024);
for (const key of ["coal_ore", "iron_ore", "copper_ore", "gold_ore"]) ORES[B[key]] = 1;

// ---- soil ------------------------------------------------------------------------------------------------------------

/** Bands of the red canyon, from the bottom of the sea up, one block each, and the same again after 32. */
const BANDS = [0, 0, 0, 1, 0, 0, 2, 2, 0, 0, 0, 3, 0, 1, 1, 0, 0, 0, 2, 0, 0, 3, 3, 0, 0, 1, 0, 0, 0, 0, 2, 0].map((k) => [B.red_sandstone, B.sandstone, B.granite, B.limestone][k]);

/** Lays soil, sand and snow on every ledge of a column that looks up to the sky or into an overhang. */
function dress(land: Terrain, seed: number, x: number, z: number, c: number): void {
  const { blocks, tops } = land, region = land.region[c], h = hash2(seed ^ 0x61, x, z), dice = unit(h), slow = noise2(seed ^ 0x62, x / 17, z / 17), fray = frayAt(seed, x, z), end = Math.max(1, Math.floor(height[c] - wild[c]) - 8);
  const deep = 3 + ((h >>> 5) & 1);
  let above = 0;                                       // what lies on the cell looked at: 0 air, 1 water, 2 ground
  let depth = 0, cover = 0, under = 0, rest = 0, soil = 0;
  for (let y = tops[c]; y >= end; y--) {
    const i = (y << 8) | c, s = blocks[i];
    if (s === 0) { above = 0; continue; }
    if (s === B.water) { above = 1; continue; }
    if (y === tops[c]) above = y + 1 < SEA ? 1 : 0;
    if (above !== 2) {
      depth = 0; soil = deep; rest = 0;
      if (above === 1) {
        // The bed: sand near the shore, clay and gravel in patches, mud in the swamp.
        const clay = noise2(seed ^ 0x63, x / 9, z / 9);
        cover = region === SWAMP ? (clay > 0.42 ? B.clay : B.mud) : clay > 0.5 ? B.clay : region === RIVER ? (slow > 0.12 ? B.gravel : slow < -0.35 ? B.dirt : B.sand) : y < SEA - 5 ? (slow > 0 ? B.gravel : B.dirt) : slow > 0.4 ? B.gravel : B.sand;
        if (region === DESERT || region === CANYON) cover = region === CANYON && clay <= 0.5 ? B.red_sand : cover === B.dirt ? B.sand : cover;
        under = cover === B.clay ? B.clay : cover === B.gravel ? B.gravel : cover === B.mud ? B.dirt : cover;
      } else if (region === DESERT || region === BEACH || region === LAKE || region === RIVER) {
        const cold = region === BEACH && land.cold[c] > 100;
        cover = under = cold ? B.gravel : B.sand; rest = cold ? 0 : B.sandstone; soil = 4;
        // The walls of a dune are rock.
        if (region === DESERT && rockiness(bare[c], slow, fray, dice) > 0.62) { cover = under = B.sandstone; soil = 5; }
      } else if (region === CANYON) { cover = under = slow > 0.5 ? B.coarse_dirt : B.red_sand; soil = 1 + (h & 1); }
      else if (region === SWAMP) { cover = y < SEA + 1 && slow > -0.2 ? B.mud : B.grass_block; under = y < SEA + 1 ? B.mud : B.dirt; }
      else {
        const white = snowiness(land.cold[c], y, slow, fray, dice) > SNOW_LINE;
        // Steep sides are bare, with scree where a mountain is a little less steep. A small cliff gets none: there it was a few odd blocks.
        const rock = rockiness(bare[c], slow, fray, dice);
        if (rock > (region === PEAKS ? 0.62 : 0.58)) { cover = under = white && rock < 1.05 ? B.snow_block : 0; soil = white ? 1 + (h & 1) : 0; }
        else if (rock > 0.5 && !white && region === PEAKS) { cover = under = B.gravel; soil = 2; }
        else if (white) { cover = under = B.snow_block; soil = 2; rest = B.dirt; }
        else {
          cover = land.cold[c] > 150 ? B.snowy_grass : B.grass_block; under = B.dirt;
          if (region === TAIGA && cover !== B.snowy_grass) cover = rock > 0.3 ? (slow > 0.1 ? B.coarse_dirt : cover) : slow > 0.1 ? B.forest_floor : slow < -0.55 ? B.coarse_dirt : cover; // Needles lie under trees, not on a steep side.
          else if (region !== PLAINS && region !== PEAKS && slow > 0.72) cover = B.coarse_dirt;
        }
      }
    }
    above = 2;
    // Ore shows in the walls of a canyon, and there it is gold where other lands have copper.
    if (region === CANYON && depth >= soil && ORES[s]) { if (s === B.copper_ore) blocks[i] = B.gold_ore; }
    else if (region === CANYON && depth >= soil) blocks[i] = BANDS[(y + Math.round(slow * 1.2) + 32) & 31];
    else if (depth === 0) { if (cover) blocks[i] = cover; }
    else if (depth < soil) { if (under) blocks[i] = under; }
    else if (rest && depth < soil + (rest === B.sandstone ? 4 + (h >>> 9) % 3 : 1)) blocks[i] = rest;
    else if (depth > soil + 8 && region !== CANYON) { while (y > end && blocks[((y - 1) << 8) | c] !== 0 && blocks[((y - 1) << 8) | c] !== B.water) y--; }
    depth++;
  }
}

// ---- caves -----------------------------------------------------------------------------------------------------------

/** Cells of rock that must stay between a cave and the bed of any water. */
const SEAL = 6;
/** Square of how near both noises must be to zero in a wide tunnel, deep down and higher up, and in a narrow one. */
const WIDE_DEEP = 0.0088, WIDE = 0.0062, NARROW = 0.0085;
/** Above this value the noise of rooms is a room. */
const ROOM = 0.42;
/**
 * Where the noise of water is above `POOL`, every hollow up to `POOL_LEVEL` is a lake. A dam of rock runs all around such a
 * place, and rock lies under it: the water touches neither air beside it nor lava below, and so it is at rest.
 */
export const POOL_LEVEL = 15;
const POOL = 0.3, DAM = 0.07;
/** Far enough from the first camp that the first cave and the hall under it know nothing of lakes. */
export const poolAt = (seed: number, x: number, z: number): number => noise2(seed ^ 0x7d, x / 84, z / 84) + noise2(seed ^ 0x7e, x / 27, z / 27) * 0.12 - ramp(190, 130, Math.sqrt(x * x + z * z)) * 2;
/** Above zero where a lake of the caves is, or comes near: nothing else that holds water is dug there. */
export const dryFor = (seed: number) => (x: number, z: number): number => poolAt(seed, x, z) - POOL + DAM * 2;
/**
 * Two families of winding tunnels, each where two noises are near zero at once, and rooms deep down that join them. In some
 * parts of the land the rooms are wide halls; in others the rock is split by tall clefts, three steps across, and where the
 * caves come up to the light such a cleft is a gorge. Under the sea a cave keeps its distance to the ground above, so that
 * no water ever stands beside a hole.
 */
function carve(layout: Layout, land: Terrain, x0: number, z0: number, peak: number): void {
  const { blocks, tops } = land, seed = layout.seed, levels = Math.min(LEVELS - 1, (peak >> 2) + 1);
  for (let j = 0, n = 0; j < NODES; j++) for (let i = 0; i < NODES; i++, n += DEEPS) {
    const x = x0 + i * STEP, z = z0 + j * STEP;
    deepNodes[n + Deep.Hall] = ramp(0.1, 0.5, noise2(seed ^ 0x79, x / 140, z / 140)) * 0.2 - 0.035;
    deepNodes[n + Deep.Cleft] = noise2(seed ^ 0x7a, x / 92, z / 92) + noise2(seed ^ 0x7b, x / 19, z / 19) * 0.07;
    deepNodes[n + Deep.Gate] = ramp(0.02, 0.3, noise2(seed ^ 0x7c, x / 110, z / 110)) * ramp(60, 100, Math.sqrt(x * x + z * z));
    deepNodes[n + Deep.Middle] = 25 + noise2(seed ^ 0x7f, x / 75, z / 75) * 9;
    deepNodes[n + Deep.Pool] = poolAt(seed, x, z);
  }
  for (let l = 0; l <= levels; l++) for (let j = 0, n = l * SLAB; j < NODES; j++) for (let i = 0; i < NODES; i++, n++) {
    const x = x0 + i * STEP, y = l * STEP, z = z0 + j * STEP;
    wayA[n] = noise3(seed ^ 0x71, x / 58, y / 34, z / 58); wayC[n] = noise3(seed ^ 0x73, x / 41, y / 27, z / 41);
    // Rooms fade out toward the surface: up there a hole that big would only be a pit.
    room[n] = y > 44 ? -1 : noise3(seed ^ 0x75, x / 47, y / 21, z / 47) + noise3(seed ^ 0x76, x / 17, y / 13, z / 17) * 0.16 - Math.max(0, y - 26) * 0.03 + deepNodes[(j * NODES + i) * DEEPS + Deep.Hall];
  }
  // The second noise of a tunnel matters only around the boxes where the first one comes near zero.
  second.fill(0, 0, (levels + 1) * SLAB);
  for (let l = 0; l < levels; l++) for (let k = 0; k < 16; k++) {
    const n = l * SLAB + (k >> 2) * NODES + (k & 3), wide = l * STEP < 30 ? WIDE_DEEP : WIDE;
    const bits = (crosses(wayA, n, Math.sqrt(wide)) ? 1 : 0) | (crosses(wayC, n, Math.sqrt(NARROW)) ? 2 : 0);
    might[l * 16 + k] = bits;
    if (bits) for (let c = 0; c < 8; c++) second[n + (c & 1) + (c & 2 ? NODES : 0) + (c & 4 ? SLAB : 0)] |= bits;
  }
  for (let l = 0; l <= levels; l++) for (let j = 0, n = l * SLAB; j < NODES; j++) for (let i = 0; i < NODES; i++, n++) {
    const x = x0 + i * STEP, y = l * STEP, z = z0 + j * STEP;
    if (second[n] & 1) wayB[n] = noise3(seed ^ 0x72, x / 58, y / 34, z / 58);
    if (second[n] & 2) wayD[n] = noise3(seed ^ 0x74, x / 41, y / 27, z / 41);
  }
  for (let l = 0; l < levels; l++) for (let k = 0; k < 16; k++) {
    const n = l * SLAB + (k >> 2) * NODES + (k & 3), wide = l * STEP < 30 ? WIDE_DEEP : WIDE;
    let bits = might[l * 16 + k];
    if (bits & 1 && !crosses(wayB, n, Math.sqrt(wide))) bits &= ~1;
    if (bits & 2 && !crosses(wayD, n, Math.sqrt(NARROW))) bits &= ~2;
    for (let c = 0; c < 8 && !(bits & 4); c++) if (room[n + (c & 1) + (c & 2 ? NODES : 0) + (c & 4 ? SLAB : 0)] > ROOM) bits |= 4;
    might[l * 16 + k] = bits;
  }
  const balls = layout.cave.filter((b) => b.x + b.r > x0 - 1 && b.x - b.r < x0 + 17 && b.z + b.r > z0 - 1 && b.z - b.r < z0 + 17);
  for (let c = 0; c < 256; c++) {
    const x = c & 15, z = c >> 4, n = (z >> 2) * NODES + (x >> 2), box = (z >> 2) * 4 + (x >> 2), fx = (x & 3) / 4, fz = (z & 3) / 4;
    // Under camps, towers, trails and places the ground stays whole.
    const free = layout.isFree(x0 + x, z0 + z, 3), sure = Math.floor(height[c] - wild[c]);
    // Caves come up to the light only here and there. Elsewhere they end under a roof, or the meadows would be full of slits.
    const mouth = noise2(seed ^ 0x78, (x0 + x) / 70, (z0 + z) / 70) > 0.12, roof = !free ? sure - 9 : mouth ? 200 : tops[c] - 6, wet = Math.min(sure, tops[c]) - SEAL;
    const d = ((z >> 2) * NODES + (x >> 2)) * DEEPS, flat = (k: Deep): number => mix(deepNodes[d + k] + (deepNodes[d + DEEPS + k] - deepNodes[d + k]) * fx, deepNodes[d + NODES * DEEPS + k] + (deepNodes[d + NODES * DEEPS + DEEPS + k] - deepNodes[d + NODES * DEEPS + k]) * fx, fz);
    const gate = flat(Deep.Gate), crack = gate > 0.05 ? Math.abs(flat(Deep.Cleft)) / (0.055 * gate) : 1, tall = 7 + 11 * gate, middle = crack < 1 ? flat(Deep.Middle) : 0, pool = flat(Deep.Pool);
    for (let y = 1; y <= tops[c]; y++) {
      const i = (y << 8) | c;
      if (y > roof && !balls.length) break;
      const can = might[(y >> 2) * 16 + box];
      // Most boxes of four blocks have no cave in them at all.
      if (!can && crack >= 1 && !balls.length) { y |= 3; continue; }
      // The first cave opens to the meadow, whatever the others do. The valley keeps water away from it.
      const own = balls.length > 0 && tops[c] > SEA && isIn(balls, x0 + x + 0.5, y + 0.5, z0 + z + 0.5);
      if (!own && (y > roof || (y <= SEA && y > wet) || isFloor(balls, x0 + x + 0.5, y + 0.5, z0 + z + 0.5))) continue;
      const at = (y >> 2) * SLAB + n, fy = (y & 3) / 4;
      let open = own;
      if (!open && can & 1) { const a = between(wayA, at, fx, fy, fz), wide = y < 30 ? WIDE_DEEP : WIDE; if (a * a < wide) { const b = between(wayB, at, fx, fy, fz); open = a * a + b * b < wide; } }
      if (!open && can & 2) { const d = between(wayC, at, fx, fy, fz); if (d * d < NARROW) { const e = between(wayD, at, fx, fy, fz); open = d * d + e * e < NARROW; } }
      if (!open && can & 4) open = between(room, at, fx, fy, fz) > ROOM;
      if (!open && crack < 1 && y > 2) { const t = (y - middle) / tall; open = crack < 1 - t * t; }
      if (!open || blocks[i] === B.bedrock) continue;
      if (y <= POOL_LEVEL + 1 && pool > POOL - DAM) {
        if (pool <= POOL || y <= LAVA_LEVEL + 1) continue;
        blocks[i] = y <= POOL_LEVEL ? B.water : 0;
      } else blocks[i] = y <= LAVA_LEVEL ? B.lava : 0;
    }
    let top = tops[c];
    while (top > 0 && !firm(blocks[(top << 8) | c])) top--;
    tops[c] = top;
  }
  crystals(land, seed, x0, z0);
}

/** Three cells of rock under the way through the first cave, which no other cave may take away: it can be walked down and up again. */
const isFloor = (balls: Layout["cave"], x: number, y: number, z: number): boolean => balls.some((b) => { const dx = x - b.x, dz = z - b.z; return y < b.y && y > b.y - b.r - 3 && dx * dx + dz * dz < b.r * b.r * 0.8; });
const isIn = (balls: Layout["cave"], x: number, y: number, z: number): boolean => balls.some((b) => { const dx = x - b.x, dy = y - b.y, dz = z - b.z; return dx * dx + dy * dy * 1.15 + dz * dz < b.r * b.r; });

/** Glow crystals hang from the ceilings of deep caves, a handful together. */
function crystals(land: Terrain, seed: number, x0: number, z0: number): void {
  const { blocks } = land;
  for (let k = 0; k < 5; k++) {
    const h = hash3(seed ^ 0x77, x0, k, z0), x = 2 + (h % 12), z = 2 + ((h >>> 8) % 12), c = (z << 4) | x;
    for (let y = 34; y > LAVA_LEVEL + 4; y--) {
      if (blocks[(y << 8) | c] !== 0 || blocks[((y + 1) << 8) | c] === 0 || blocks[((y - 3) << 8) | c] !== 0) continue;
      for (let d = 0; d < 9; d++) {
        const p = c + (d % 3) - 1 + (Math.floor(d / 3) - 1) * 16, long = d === 4 ? 2 + (h >>> 20) % 2 : ((h >>> (12 + d)) & 1);
        for (let i = 0; i < long; i++) {
          const at = ((y + 1 - i) << 8) | p;
          if (i === 0 && blocks[at] === 0) break;
          blocks[at] = B.glow_crystal;
        }
      }
      break;
    }
  }
}
