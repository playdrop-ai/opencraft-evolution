/**
 * What the land is like at a place before anything is built on it: how high it stands, how wild it is and which region it
 * belongs to. Everything comes from a handful of slow noises (`Raw`), so it is the same from every side of a chunk border,
 * and whoever wants to know one far column asks for that column alone.
 *
 * `wild` says how many blocks the 3D noise of terrain.ts may push the ground up or down there: hardly two on a meadow, sixteen
 * in the mountains, and it is the wild places that have overhangs. `shape` gives the big forms, smooth ones, and `sculpt` puts
 * shelves, short walls, gullies and frayed edges on them.
 */
import { SEA } from "../../contract";
import { clamp, mix, noise2, ramp } from "../hash";
import { BEACH, BIRCH, CANYON, DESERT, FOREST, LAKE, PEAKS, PLAINS, RIVER, SWAMP, TAIGA } from "./regions";

/** The slow noises. They are smooth enough to be worked out every four blocks and drawn out between. */
export const RAW = 14;
export const enum Raw { Inland, Hill, Mountain, Ridge, River, Warm, Wet, Canyon, Fold, Wood, /** Where hills stand in shelves. */ Shelf, /** What breaks up every line. */ Fray, /** Bays, and who has sand. */ Bay, /** Gullies run where it is zero. */ Gully }

export interface Column {
  /** Smooth height: without 3D noise the highest solid cell is the one under it. */
  height: number;
  /** Blocks the 3D noise can move the ground up or down. */
  wild: number;
  region: number;
  /** 0 hot, 1 so cold that snow lies on the grass. */
  cold: number;
  /** Share of the places for a tree that have one. */
  woods: number;
  /** 0 soil, 1 bare rock. */
  bare: number;
  /** Slow noise for patches in the woods, -1 to 1. */
  patch: number;
  /** 1 in the bed of a river, and 0 in a lake up to 1 on dry land. Only `settle` reads them. */
  bed: number; shore: number;
  /** 0 flat land, 1 mountains: how much `sculpt` may do. */
  hilly: number;
  /** Slow noise along the water, -1 to 1: where it is high the shore is of sand, where it is low the grass goes down to the water. */
  bay: number;
}
export const newColumn = (): Column => ({ height: 0, wild: 0, region: 0, cold: 0, woods: 0, bare: 0, patch: 0, bed: 0, shore: 1, hilly: 0, bay: 0 });

/** Height from which on snow lies in mild lands. In cold ones it lies everywhere. */
export const SNOW_LINE = 84;

export function rawAt(seed: number, x: number, z: number, out: Float64Array, at = 0): void {
  // Two octaves each: a big shape and something to keep its edge from being a smooth curve. Warmth and rain, which draw
  // the borders between regions, have a third that frays them by a few steps.
  out[at + Raw.Inland] = noise2(seed ^ 0x11, x / 540, z / 540) * 0.8 + noise2(seed ^ 0x12, x / 170, z / 170) * 0.28;
  out[at + Raw.Hill] = noise2(seed ^ 0x13, x / 300, z / 300) * 0.8 + noise2(seed ^ 0x14, x / 96, z / 96) * 0.3;
  out[at + Raw.Mountain] = noise2(seed ^ 0x15, x / 620, z / 620) * 0.85 + noise2(seed ^ 0x16, x / 190, z / 190) * 0.25;
  out[at + Raw.Ridge] = noise2(seed ^ 0x17, x / 130, z / 130);
  out[at + Raw.River] = noise2(seed ^ 0x18, x / 460, z / 460) + noise2(seed ^ 0x19, x / 110, z / 110) * 0.13;
  out[at + Raw.Warm] = noise2(seed ^ 0x1a, x / 780, z / 780) + noise2(seed ^ 0x1b, x / 120, z / 120) * 0.07 + noise2(seed ^ 0x24, x / 19, z / 19) * 0.016;
  out[at + Raw.Wet] = noise2(seed ^ 0x1c, x / 640, z / 640) + noise2(seed ^ 0x1d, x / 110, z / 110) * 0.08 + noise2(seed ^ 0x25, x / 19, z / 19) * 0.018;
  out[at + Raw.Canyon] = noise2(seed ^ 0x1e, x / 150, z / 150) + noise2(seed ^ 0x1f, x / 44, z / 44) * 0.16;
  out[at + Raw.Fold] = noise2(seed ^ 0x20, x / 70, z / 70) * 0.75 + noise2(seed ^ 0x21, x / 28, z / 28) * 0.25;
  out[at + Raw.Wood] = noise2(seed ^ 0x22, x / 210, z / 210) * 0.8 + noise2(seed ^ 0x23, x / 48, z / 48) * 0.4;
  out[at + Raw.Shelf] = noise2(seed ^ 0x26, x / 116, z / 116) * 0.85 + noise2(seed ^ 0x27, x / 37, z / 37) * 0.35;
  out[at + Raw.Fray] = noise2(seed ^ 0x28, x / 23, z / 23) * 0.8 + noise2(seed ^ 0x29, x / 10.7, z / 10.7) * 0.42;
  out[at + Raw.Bay] = noise2(seed ^ 0x2a, x / 58, z / 58);
  out[at + Raw.Gully] = noise2(seed ^ 0x2b, x / 74, z / 74) + noise2(seed ^ 0x2c, x / 21, z / 21) * 0.14;
}

/** Five terraces between the floor of a canyon and the top of its plateau, each a wall with a path at its foot. */
function terraces(t: number): number {
  const s = t * 5, i = Math.floor(s);
  return Math.min(1, (i + ramp(0.5, 0.86, s - i)) / 5);
}

/** The wild land, from the noises at a place. `settle` has the last word on its region. */
export function shape(raw: Float64Array, at: number, col: Column): void {
  const fray = raw[at + Raw.Fray], fold = raw[at + Raw.Fold], inland = raw[at + Raw.Inland] + raw[at + Raw.Bay] * 0.05 + fray * 0.018, river = Math.abs(raw[at + Raw.River]);
  const warm = raw[at + Raw.Warm], wet = raw[at + Raw.Wet], wood = raw[at + Raw.Wood];
  const hot = ramp(0.2, 0.3, warm), dry = hot * ramp(0.1, -0.02, wet);
  const marsh = ramp(0.26, 0.36, wet) * ramp(-0.24, -0.14, warm) * ramp(0.3, 0.1, raw[at + Raw.Mountain]);
  // A river lies in a valley of its own, also where it cuts through mountains.
  const wide = (0.62 + clamp(raw[at + Raw.Ridge] + 0.35, 0, 1) * 0.75) * (1 + raw[at + Raw.Bay] * 0.8);   // here a brook, there a stream to swim across, with bays and tongues of land
  const valley = ramp(0.24, 0.05, river), bed = ramp(0.07 * wide, 0.026 * wide, Math.abs(raw[at + Raw.River] + fray * 0.024));

  const rise = ramp(0.02, 0.55, raw[at + Raw.Hill]), high = ramp(0.1, 0.5, raw[at + Raw.Mountain]) * (1 - dry * 0.85);
  const hill = rise * (1 - valley * 0.9), mount = high * (1 - valley * 0.75);
  const ridge = 1 - Math.min(1, Math.abs(raw[at + Raw.Ridge]) * 1.9);
  const shore = ramp(-0.52, -0.3, inland);
  let height = mix(SEA - 8 + fold * 2, SEA + 5 + clamp(inland + 0.3, 0, 1) * 7 + fold * 2.2, shore);
  let wild = 1.5 + 11 * hill + 17 * mount;
  height += hill * 13 * shore + mount * (24 + 30 * ridge) * shore;
  col.hilly = Math.min(1, 0.12 + rise * 0.75 + high) * ramp(1, 0.7, valley) * shore; col.bay = raw[at + Raw.Bay];

  // Dry lands: low dunes, and where the ground is folded the red plateaus with canyons between them.
  if (dry > 0) {
    const red = dry * ramp(-0.06, 0.06, raw[at + Raw.Hill]) * shore * (1 - valley);
    const dunes = mix(SEA + 5 + clamp(inland + 0.3, 0, 1) * 6, height, 0.35) + Math.max(0, 1 - Math.abs(fold) * 1.7) * 5.5;
    height = mix(height, dunes, dry * shore); wild = mix(wild, 1.2, dry); col.hilly = mix(col.hilly, 0.32, dry);
    if (red > 0) {
      const t = terraces(ramp(0.05, 0.42, Math.abs(raw[at + Raw.Canyon]) + fray * 0.045));
      height = mix(height, SEA + 5 + 25 * t + fold * 1.2, red); wild = mix(wild, 2.2, red); col.hilly *= 1 - red;
    }
    col.region = red > 0.5 ? CANYON : dry > 0.5 ? DESERT : PLAINS;
  } else col.region = PLAINS;
  if (marsh > 0) { height = mix(height, SEA + 0.15 + fold * 2.4 + clamp(raw[at + Raw.Hill], 0, 0.6) * 3, marsh * shore); wild = mix(wild, 0.8, marsh); col.hilly *= 1 - marsh; }
  height = mix(height, Math.min(height, SEA + 3.4 + fold), valley * 0.8 * (1 - marsh)); wild *= 1 - valley * 0.6;
  height = mix(height, SEA - 4.2 + fold * 0.8, bed); wild *= 1 - bed; col.hilly *= 1 - bed;
  // The sky is only 128 blocks up: the highest peaks are pressed together a little.
  if (height > 96) height = 96 + (height - 96) * 0.45;

  col.height = height; col.wild = wild; col.patch = wood; col.bare = ramp(0.45, 0.8, mount);
  col.cold = ramp(-0.2, -0.5, warm);
  if (col.region === PLAINS) {
    if (marsh > 0.5) col.region = SWAMP;
    else if (mount > 0.42) col.region = PEAKS;
    else if (warm < -0.2) col.region = TAIGA;
    else if (wet > -0.02) col.region = wood > 0.16 ? BIRCH : FOREST;
  }
  col.bed = bed; col.shore = shore;
}

/** Steps of a hill are so many blocks high, and those of a mountain so many more. */
const SHELF = 4.6, ALP = 4.4;
/**
 * What rain and frost have done to the smooth land. A hill whose steps all run along it, one block each, reads as a ploughed
 * field. So here it stands in shelves with a short wall between two of them, there it falls away evenly, gullies cut through
 * both, and no line runs straight for long. `calm` is 0 where nothing of that may happen, around the first camp.
 */
export function sculpt(raw: Float64Array, at: number, col: Column, calm: number): void {
  const fray = raw[at + Raw.Fray], fold = raw[at + Raw.Fold], hilly = col.hilly * calm, dry = ramp(SEA + 0.5, SEA + 4, col.height);
  let h = col.height + fray * calm * (0.9 + dry * 4 * hilly), wild = col.wild, bare = col.bare, edge = 0;
  const stands = mix(0.62, 1, ramp(-0.3, 0.1, raw[at + Raw.Shelf])) * ramp(0.12, 0.34, hilly) * dry;
  if (stands > 0) {
    const tall = SHELF + ALP * ramp(0.45, 1, hilly), off = raw[at + Raw.Bay] * 3.6 + fold * 2.4 + fray * 1.5, t = (h - SEA + off) / tall, i = Math.floor(t), f = t - i - 0.5;
    // Here the step from one shelf to the next is a wall, and thirty blocks on it is a slope with grass on it.
    const soft = ramp(-0.12, 0.34, fold * 0.7 + raw[at + Raw.Bay] * 0.7), steep = mix(0.07, 0.21, soft);
    h = mix(h, (i + ramp(-steep, steep, f)) * tall - off + SEA, stands);
    edge = ramp(steep * 1.7, steep * 0.6, Math.abs(f)) * stands * (1 - soft);
    // On a shelf one walks. Its wall is rock, and leans out here and there.
    wild = mix(wild * (1 - 0.5 * stands), Math.max(wild, 3.6 + 2 * hilly), edge); bare = Math.max(bare * (1 - 0.6 * (stands - edge)), 0.44 + 0.42 * edge - (1 - edge));
  }
  const cut = ramp(0.1, 0.012, Math.abs(raw[at + Raw.Gully])) * ramp(0.3, 0, raw[at + Raw.Shelf]) * ramp(0.1, 0.4, hilly) * ramp(SEA + 2, SEA + 7, h);
  if (cut > 0) { h -= cut * (1.8 + 4 * hilly); wild *= 1 - cut * 0.5; bare = Math.max(bare, cut * 0.5); }
  // Near the water the ground is calm, or every shore would be a maze of pools.
  wild = Math.min(wild, 2 + Math.max(0, h - SEA) * 0.9);
  if (h + wild > 121) wild = Math.max(0, 121 - h);
  col.height = h; col.wild = wild; col.bare = bare;
}

/** Water, shore and trees, once the height is final. */
export function settle(col: Column): void {
  const { region, height, patch, bed, shore, bay } = col;
  // Ground whose top cell is level with the water is shore already.
  if (height <= SEA - 1 && region !== SWAMP) { col.region = bed > 0.4 ? RIVER : LAKE; col.woods = 0; return; }
  if (height < SEA + 0.3 + 2.1 * ramp(-0.45, 0.3, bay) && region !== SWAMP && region !== CANYON && (shore < 0.97 || (bed > 0 && patch > -0.1))) { col.region = BEACH; col.woods = 0; return; }
  switch (region) {
    // Woods have clearings, and a meadow has a lone tree here and there and now and then a grove.
    case FOREST: case BIRCH: col.woods = mix(0.04, 0.46, ramp(-0.62, -0.3, patch) * ramp(-0.4, -0.2, bay)); break;
    case TAIGA: col.woods = mix(0.05, 0.25, ramp(-0.5, 0, patch) * ramp(-0.46, -0.24, bay)); break;
    case SWAMP: col.woods = height > SEA + 0.3 ? 0.2 : 0.05; break;
    case PEAKS: col.woods = height > SNOW_LINE - 4 ? 0 : 0.16 * ramp(-0.4, 0.3, patch); break;
    case PLAINS: col.woods = 0.012 + 0.3 * ramp(0.5, 0.66, patch); break;
    default: col.woods = 0;
  }
}
