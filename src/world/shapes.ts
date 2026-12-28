/**
 * Geometry of every block shape as small boxes, in one place for drawing, collision and picking.
 * Parts are integers in sixteenths of a block; models are written with their front toward +X and turned by `facing`.
 */
import { stateId, stateVariant, type BlockState } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { BUCKET, BucketCode, OPAQUE, SHAPE, SOLID, ShapeCode } from "./blockinfo";
import { FACING_X, FACING_Z, V_DOOR_FLIP, V_HEAD, V_HIGH, V_WALL, facingOf, isOpen, isUpper } from "./variants";

/** Metres, relative to the cell's low corner. Lists are shared and frozen: never change them. */
export interface Box { readonly x0: number; readonly y0: number; readonly z0: number; readonly x1: number; readonly y1: number; readonly z1: number }
/** x0, y0, z0, x1, y1, z1 in sixteenths. */
export type Part = readonly [number, number, number, number, number, number];
export interface Model {
  readonly parts: readonly Part[];
  /** Index of the first part that moves in the wind. */
  readonly swayFrom: number;
  /** How far the top of every part leans toward the facing, in sixteenths: a torch on a wall. */
  readonly lean: number;
}

const STILL = 99;
const model = (parts: readonly Part[], swayFrom = STILL, lean = 0): Model => ({ parts, swayFrom, lean });
const FULL: Part = [0, 0, 0, 16, 16, 16];
const NOTHING = model([]);

/** Turns a part written with its front toward +X. */
export function turned(p: Part, facing: number): Part {
  const [x0, y0, z0, x1, y1, z1] = p;
  switch (facing) {
    case 1: return [16 - x1, y0, 16 - z1, 16 - x0, y1, 16 - z0];
    case 2: return [16 - z1, y0, x0, 16 - z0, y1, x1];
    case 3: return [z0, y0, 16 - x1, z1, y1, 16 - x0];
    default: return p;
  }
}

/** Height of the top of farmland and of a layer of snow. */
export const LOW_TOP = 15, LAYER_TOP = 2;
/** A cactus is a sixteenth thinner on every side, so a body can stand beside it without a scratch on the next block. */
const CACTUS: Part[] = [[1, 0, 1, 15, 16, 15]];
/** Two logs, two more across them, and the embers between. The flames are drawn by whoever draws fire. */
const CAMPFIRE: Part[] = [[0, 0, 2, 16, 4, 6], [0, 0, 10, 16, 4, 14], [2, 4, 0, 6, 8, 16], [10, 4, 0, 14, 8, 16], [6, 0, 6, 10, 2, 10]];

const LANTERN_STANDING: Part[] = [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10], [7, 9, 7, 9, 11, 9]];
const LANTERN_HANGING: Part[] = [[5, 2, 5, 11, 9, 11], [6, 9, 6, 10, 11, 10], [7, 11, 7, 9, 16, 9]];
/** A fire bowl of iron on a foot, with coals up to a sixteenth under its rim. */
const BRAZIER: Part[] = [
  [5, 0, 5, 11, 7, 11], [2, 7, 2, 14, 9, 14], [3, 9, 3, 13, 11, 13],
  [2, 9, 2, 14, 12, 3], [2, 9, 13, 14, 12, 14], [2, 9, 3, 3, 12, 13], [13, 9, 3, 14, 12, 13],
];
const FLAG: Part[] = [[7, 0, 7, 8, 16, 8], [8, 8, 7, 12, 15, 8], [12, 9, 7, 16, 14, 8]];
const WAYLAMP: Part[] = [
  [2, 0, 2, 14, 3, 14], [5, 3, 5, 11, 8, 11], [3, 8, 3, 13, 10, 13], [5, 10, 5, 11, 15, 11],
  [3, 10, 3, 4, 16, 4], [12, 10, 3, 13, 16, 4], [3, 10, 12, 4, 16, 13], [12, 10, 12, 13, 16, 13],
];

const TORCH: Part[] = [[7, 0, 7, 9, 10, 9]];
/** Its foot touches the wall three sixteenths up; the head leans away from it. */
const TORCH_WALL: Part = [0, 3, 7, 2, 13, 9], TORCH_LEAN = 4;
/** From the place of a wall torch back to that of a floor torch, along its facing and up: both show the same texels. */
export const TORCH_AWAY = 7, TORCH_DOWN = 3;
const CHEST: Part[] = [[1, 0, 1, 15, 14, 15], [15, 7, 7, 16, 11, 9]];
/** The two halves of a bed, foot and head, both looking toward the head. */
const BED_FOOT: Part[] = [[0, 3, 0, 16, 9, 16], [0, 0, 0, 3, 3, 3], [0, 0, 13, 3, 3, 16]];
const BED_HEAD: Part[] = [[0, 3, 0, 16, 9, 16], [13, 0, 0, 16, 3, 3], [13, 0, 13, 16, 3, 16], [8, 9, 1, 15, 10, 15]];
/** Post and arms of a fence and of a wall. A straight run of wall needs no post. */
const RAIL_POST: Part = [6, 0, 6, 10, 16, 10], RAIL_ARMS: Part[] = [[10, 12, 7, 16, 15, 9], [10, 6, 7, 16, 9, 9]];
const WALL_POST: Part = [4, 0, 4, 12, 16, 12], WALL_ARMS: Part[] = [[12, 0, 5, 16, 14, 11]];
const WALL_RUN: Record<number, Part> = { 3: [0, 0, 5, 16, 14, 11], 12: [5, 0, 0, 11, 14, 16] };
/** Nobody jumps over a fence or a wall. */
const FENCED = 24;
/** A gate: two posts at the ends of its span, and between them two leaves of two rails and an upright each, at the height of the rails of a fence. */
const GATE_POSTS: Part[] = [[7, 3, 0, 9, 16, 2], [7, 3, 14, 9, 16, 16]];
const GATE_SHUT: Part[] = [[7, 12, 2, 9, 15, 14], [7, 6, 2, 9, 9, 14], [7, 9, 4, 9, 12, 6], [7, 9, 10, 9, 12, 12], [7, 4, 4, 9, 6, 6], [7, 4, 10, 9, 6, 12]];
/** Swung open, each leaf stands beside the way through. */
const GATE_OPEN: Part[] = [0, 14].flatMap((z): Part[] => [[9, 12, z, 15, 15, z + 2], [9, 6, z, 15, 9, z + 2], [11, 9, z, 13, 12, z + 2], [11, 4, z, 13, 6, z + 2]]);
/** The leaf of a trapdoor: flat at the foot or the head of its cell, or upright at the side of its hinge. */
const hatchPart = (state: BlockState): Part =>
  isOpen(state) ? turned([0, 0, 0, 3, 16, 16], facingOf(state)) : (stateVariant(state) & V_HIGH) !== 0 ? [0, 13, 0, 16, 16, 16] : [0, 0, 0, 16, 3, 16];

/** The leaf of a door, stood on the side of the cell it occupies. */
function doorPart(state: BlockState): Part {
  const v = stateVariant(state);
  // An open leaf stands along the side next to its hinge.
  const side = isOpen(state) ? ([2, 3, 1, 0][v & 3] ^ ((v & V_DOOR_FLIP) !== 0 ? 1 : 0)) : v & 3;
  return turned([13, 0, 0, 16, 16, 16], side);
}
/** The part that lies in both. */
const common = (a: Part, b: Part): Part => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2]), Math.min(a[3], b[3]), Math.min(a[4], b[4]), Math.min(a[5], b[5])];
/** `links` tells the corner, as `stairCorner` gives it. An outer one keeps a quarter of the step, an inner one gains a quarter; it is made of quarters, so that no seam shows. */
const stairParts = (state: BlockState, links: number): Part[] => {
  const up = isUpper(state), f = facingOf(state), y0 = up ? 0 : 8, half = (to: number): Part => turned([8, y0, 0, 16, y0 + 8, 16], to);
  const slab: Part = up ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16];
  if (!links) return [slab, half(f)];
  const g = (f < 2 ? 2 : 0) + ((links - 1) & 1), corner = common(half(f), half(g));
  return links < 3 ? [slab, corner] : [slab, corner, common(half(f), half(g ^ 1)), common(half(f ^ 1), half(g))];
};
/** Post plus an arm per linked side. Links are bits 1 +X, 2 -X, 4 +Z, 8 -Z. */
function armParts(links: number, post: Part | null, arms: readonly Part[]): Part[] {
  const out: Part[] = post ? [post] : [];
  for (let f = 0; f < 4; f++) if (links & (1 << f)) for (const a of arms) out.push(turned(a, f));
  return out;
}
const wallParts = (links: number): Part[] => (WALL_RUN[links] ? [WALL_RUN[links]] : armParts(links, WALL_POST, WALL_ARMS));
const isWallTorch = (state: BlockState): boolean => (stateVariant(state) & V_WALL) !== 0;
/** The body of a small thing that takes the fifth shape group of the table, `station`. */
const stationParts = (id: number): Part[] => (id === BLOCK.cactus ? CACTUS : id === BLOCK.campfire ? CAMPFIRE : [FULL]);

function buildModel(state: BlockState, links: number): Model {
  const id = stateId(state), facing = facingOf(state);
  switch (SHAPE[id]) {
    case ShapeCode.Cube: return model([FULL]);
    case ShapeCode.Low: return model([[0, 0, 0, 16, LOW_TOP, 16]]);
    case ShapeCode.Half: return model([isUpper(state) ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]]);
    case ShapeCode.Stair: return model(stairParts(state, links));
    case ShapeCode.Flat: return model([[0, 0, 0, 16, 1, 16]]);
    case ShapeCode.Layer: return model([[0, 0, 0, 16, LAYER_TOP, 16]]);
    // A lone pane stands as a small cross so it never vanishes.
    case ShapeCode.Pane: return model(armParts(links || 15, [7, 0, 7, 9, 16, 9], [[9, 0, 7, 16, 16, 9]]));
    case ShapeCode.Rail: return model(armParts(links, RAIL_POST, RAIL_ARMS));
    case ShapeCode.Wall: return model(wallParts(links));
    case ShapeCode.Door: return model([doorPart(state)]);
    case ShapeCode.Gate: return model([...GATE_POSTS, ...(isOpen(state) ? GATE_OPEN : GATE_SHUT)].map((p) => turned(p, facing)));
    case ShapeCode.Hatch: return model([hatchPart(state)]);
    case ShapeCode.Chest: return model(CHEST.map((p) => turned(p, facing)));
    case ShapeCode.Bed: return model(((stateVariant(state) & V_HEAD) !== 0 ? BED_HEAD : BED_FOOT).map((p) => turned(p, facing)));
    case ShapeCode.Torch: return isWallTorch(state) ? model([turned(TORCH_WALL, facing)], STILL, TORCH_LEAN) : model(TORCH);
    case ShapeCode.Station: return model(stationParts(id).map((p) => turned(p, id === BLOCK.cactus ? 0 : facing)));
    case ShapeCode.Lamp:
      if (id === BLOCK.lantern) return isUpper(state) ? model(LANTERN_HANGING, 0) : model(LANTERN_STANDING);
      if (id === BLOCK.signal_flag) return model(FLAG.map((p) => turned(p, facing)), 1);
      return model(id === BLOCK.brazier ? BRAZIER : WAYLAMP);
    default: return NOTHING;                 // plants, crops, ladders and liquids are drawn as cards or surfaces
  }
}

function hullParts(state: BlockState, links: number): readonly Part[] {
  const id = stateId(state);
  if (!SOLID[id]) return [];
  switch (SHAPE[id]) {
    case ShapeCode.Chest: return [[1, 0, 1, 15, 14, 15]];
    case ShapeCode.Bed: return [[0, 0, 0, 16, 9, 16]];
    case ShapeCode.Station: return id === BLOCK.campfire ? [[0, 0, 0, 16, 8, 16]] : stationParts(id);
    case ShapeCode.Rail: return armParts(links, [6, 0, 6, 10, FENCED, 10], [[10, 0, 6, 16, FENCED, 10]]);
    case ShapeCode.Gate: return isOpen(state) ? [] : [turned([6, 0, 0, 10, FENCED, 16], facingOf(state))];
    case ShapeCode.Wall: return wallParts(links).map(([x0, y0, z0, x1, , z1]): Part => [x0, y0, z0, x1, FENCED, z1]);
    case ShapeCode.Lamp:
      if (id === BLOCK.lantern) return [isUpper(state) ? [5, 2, 5, 11, 16, 11] : [5, 0, 5, 11, 9, 11]];
      return [id === BLOCK.brazier ? [2, 0, 2, 14, 12, 14] : [2, 0, 2, 14, 16, 14]];
    default: return modelOf(state, links).parts;
  }
}
/** A crop is as high as it has grown. */
const cropTop = (state: BlockState): number => {
  const age = stateVariant(state) & 7;
  if (stateId(state) === BLOCK.carrots) return [3, 5, 7, 10][Math.min(age, 3)];
  return Math.max(3, Math.round(((age + 1) * 16) / (blockDef(state).stages ?? 1)));
};
function pickParts(state: BlockState, links: number): readonly Part[] {
  const id = stateId(state);
  switch (SHAPE[id]) {
    case ShapeCode.Air: case ShapeCode.Liquid: return [];
    case ShapeCode.Plant: return [[3, 0, 3, 13, 13, 13]];
    case ShapeCode.Crop: return [[1, 0, 1, 15, cropTop(state), 15]];
    case ShapeCode.Ladder: return [turned([0, 0, 1, 2, 16, 15], facingOf(state))];
    case ShapeCode.Torch: return [isWallTorch(state) ? turned([0, 2, 5, 6, 14, 11], facingOf(state)) : [6, 0, 6, 10, 11, 10]];
    case ShapeCode.Rail: return armParts(links, RAIL_POST, [[10, 0, 6, 16, 16, 10]]);
    // An open gate is taken hold of in the middle too, or nobody could shut it.
    case ShapeCode.Gate: return [turned([6, 3, 0, 10, 16, 16], facingOf(state))];
    case ShapeCode.Wall: case ShapeCode.Layer: return modelOf(state, links).parts;
    case ShapeCode.Lamp:
      if (id === BLOCK.signal_flag) return [turned([6, 0, 6, 16, 16, 9], facingOf(state))];
      if (id === BLOCK.lantern) return [isUpper(state) ? [4, 2, 4, 12, 16, 12] : [4, 0, 4, 12, 11, 12]];
  }
  return hullParts(state, links);
}

const toBox = ([x0, y0, z0, x1, y1, z1]: Part): Box =>
  Object.freeze({ x0: x0 / 16, y0: y0 / 16, z0: z0 / 16, x1: x1 / 16, y1: y1 / 16, z1: z1 / 16 });

/** Results are cached per state and link pattern, so hot loops allocate nothing. */
function cached<T>(make: (state: BlockState, links: number) => T): (state: BlockState, links?: number) => T {
  const cache = new Map<number, T>();
  return (state, links = 0) => {
    const key = state * 16 + links;
    let hit = cache.get(key);
    if (hit === undefined) cache.set(key, (hit = make(state, links)));
    return hit;
  };
}
export const modelOf = cached(buildModel);
/** What a body bumps into. Empty for plants, ladders, liquids, torches, open gates and snow. Fences, gates and walls reach half a block over their cell. */
export const collisionBoxes = cached<readonly Box[]>((s, l) => Object.freeze(hullParts(s, l).map(toBox)));
/** What the aiming ray touches. Empty for air and liquids. */
export const pickBoxes = cached<readonly Box[]>((s, l) => Object.freeze(pickParts(s, l).map(toBox)));

/** Shapes that reach out to their neighbours. */
export const isLinked = (shape: ShapeCode): boolean => shape === ShapeCode.Pane || shape === ShapeCode.Rail || shape === ShapeCode.Wall;
/**
 * How a stair turns with those beside it, from its neighbours at +X, -X, +Z and -Z: 0 it runs straight, 1 and 2 an outer corner, 3 and 4 an
 * inner one, the lower number toward +X or +Z. It follows a stair of the same half that runs across it, before or behind it, unless one
 * beside it already goes on straight.
 */
export function stairCorner(state: BlockState, px: BlockState, nx: BlockState, pz: BlockState, nz: BlockState): number {
  const f = facingOf(state), at = (side: number): BlockState => (side === 0 ? px : side === 1 ? nx : side === 2 ? pz : nz);
  const stair = (s: BlockState): boolean => SHAPE[stateId(s)] === ShapeCode.Stair && isUpper(s) === isUpper(state), goesOn = (side: number): boolean => stair(at(side)) && facingOf(at(side)) === f;
  const front = at(f), back = at(f ^ 1);
  if (stair(front) && facingOf(front) >> 1 !== f >> 1 && !goesOn(facingOf(front) ^ 1)) return 1 + (facingOf(front) & 1);
  if (stair(back) && facingOf(back) >> 1 !== f >> 1 && !goesOn(facingOf(back))) return 3 + (facingOf(back) & 1);
  return 0;
}
/** Which of the four sides a pane, a fence or a wall reaches toward, or how a stair turns. */
export function linksAt(get: (x: number, y: number, z: number) => BlockState, x: number, y: number, z: number, state: BlockState): number {
  const shape = SHAPE[stateId(state)] as ShapeCode;
  if (shape === ShapeCode.Stair) return stairCorner(state, get(x + 1, y, z), get(x - 1, y, z), get(x, y, z + 1), get(x, y, z - 1));
  if (!isLinked(shape)) return 0;
  let links = 0;
  for (let f = 0; f < 4; f++) if (linksTo(shape, get(x + FACING_X[f], y, z + FACING_Z[f]), f)) links |= 1 << f;
  return links;
}
/** Whether a pane, a fence or a wall reaches a neighbour that stands at `side` of it, a facing. */
export function linksTo(shape: ShapeCode, neighbour: BlockState, side: number): boolean {
  const id = stateId(neighbour);
  if (OPAQUE[id]) return true;
  // A gate is part of the fence it stands in, and only of that one: nothing joins it where its leaves swing.
  if (SHAPE[id] === ShapeCode.Gate) return shape !== ShapeCode.Pane && facingOf(neighbour) >> 1 !== side >> 1;
  return SHAPE[id] === shape || (SHAPE[id] === ShapeCode.Door && BUCKET[id] === BucketCode.Cutout);
}
