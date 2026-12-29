/**
 * Shared contracts. Every module builds against this file; change it only with a note in docs/ARCHITECTURE.md.
 * Units are metres, +Y is up, one block is 1 m. Nothing here may depend on three.js or the DOM.
 *
 * VERSION 2.0. What is new:
 * - `CreatureKind` is a new list. `ACTIONS` gained climb, sneak, shoot, block, ride, sit and die.
 * - `ActorView` tells what somebody wears (`worn`), holds in the other hand (`offhand`), whose body it is (`avatar`), and
 *   how an animal is doing (`shorn`, `tame`, `burning`, `rider`), how far a bow is drawn (`draw`).
 * - `Vitals`: health, food and air in points. Two points are one heart or one piece of food on the screen, ten of each.
 * - `Stack` lives here and has `wear`. `SLOT` numbers every slot a maker can reach, so one command moves anything anywhere.
 * - `Command`: sendStack, layRecipe, clearGrid, take. `craft` makes what lies in the grid.
 * - `FurnaceView`, `RegionId`. Events hurt, eat, toolBroke, tamed, sheared, fuse, exploded, shot, smelted.
 * - `DAY_TICKS`: a day has 20 minutes instead of 16.
 * What is gone:
 * - Vigor and Wind. Nothing here ever named them, but whoever read them from the simulation reads `Vitals` now.
 * - `craft` with a `recipe` and a `count`, and its "take:<item>": lay the recipe out, then craft; Creative has `take`.
 * - `container` of `moveStack`: the open box is always the one the simulation has open, from `SLOT.box` on.
 * What only changed its meaning:
 * - `hush` of a frame and the event `dusk`: a night of 2.0 is dark, not foggy. The Hush stands where a storm is awake.
 * - `cardFound` is a new entry of the recipe book; its `recipe` is an id of RECIPES.
 * Kept on purpose: the names "maker" for a player and "fainted" for a death, so that no code has to change for a word.
 */
export const CHUNK = 16;          // blocks along x and z
export const HEIGHT = 128;        // blocks along y
export const REGION = 2;          // chunks per draw region along x and z (32 x 32 blocks per draw)
export const SEA = 40;            // water surface level: the top water cell is y = 39
export const TICK_HZ = 60;        // player movement
/** The simulation and both camera rigs share one melee contact frame. */
export const STRIKE_TICKS = 5;
export const STRIKE_AT = STRIKE_TICKS / TICK_HZ;
export const STRIKE_SECONDS = .35;
/** Continuous touch required to rekindle a site brazier, shared by the gesture and simulation. */
export const KINDLE_SECONDS = 1.9;
/** Seconds from the first telegraph to the zombie's hand contact. */
export const ZOMBIE_WINDUP = 0.3;

/** Local and guest miners share this cycle. Seconds since the start of the gesture drive both camera rigs. */
export const DIG_SWING = 0.42, DIG_AT = 0.18;
export function digBlows(seconds: number): number {
  // Some contacts fall exactly on a tick. Round off floating point noise at that boundary.
  return Math.max(0, 1 + Math.floor((seconds - DIG_AT + 1e-8) / DIG_SWING));
}

export const SLOW_TICK = 3;       // creatures, liquids and growth run every third tick (20 Hz)
export const DAY_TICKS = 20 * 60 * TICK_HZ;

/** 16-bit block state: bits 0-9 block id, bits 10-15 variant (facing, open, half, liquid level). */
export type BlockState = number;
export const stateId = (s: BlockState) => s & 0x3ff;
export const stateVariant = (s: BlockState) => s >>> 10;
export const makeState = (id: number, variant = 0): BlockState => (id & 0x3ff) | (variant << 10);
/** Index inside a chunk column. x and z are 0-15, y is 0-127. */
export const cellIndex = (x: number, y: number, z: number) => (y << 8) | (z << 4) | x;
export const chunkKey = (cx: number, cz: number) => `${cx},${cz}`;

/** 16-bit light: sky bits 12-15, red 8-11, green 4-7, blue 0-3. */
export const packLight = (sky: number, r: number, g: number, b: number) => (sky << 12) | (r << 8) | (g << 4) | b;

/** Face direction: 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z, 6 plant cards (use the up normal). */
export type Face = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * One mesh for all four styles. Attribute "data" is a Uint32 vec4 per vertex (16 bytes):
 *  w0: x*16 bits 0-9 | z*16 bits 10-19 | y*16 bits 20-31           (relative to the region origin, y may equal 2048-1 at most)
 *  w1: block state bits 0-15 | face bits 16-18 | corner AO bits 19-20 (0 dark, 3 open) | sway bit 21 | corner index bits 22-23
 *      Leaf blocks only: how a corner lies on its crown, bits 24-31 (`crownCode` in src/world/quads.ts); 0 everywhere else
 *  w2: light bits 0-15 (smoothed per corner) | exposed-edge mask bits 16-19 | material-change mask bits 20-23
 *      Mask bit order in face space: 1 = -u, 2 = +u, 4 = -v, 8 = +v
 *      Material change means: the neighbour in the same plane has another block id. Still liquids use it for the shore.
 *  w3: u*16 bits 0-15 | v*16 bits 16-31 (world-anchored inside the region, so tiles repeat by fract)
 * Greedy quads never merge across a different state, AO, light or mask pattern.
 * Plant cards, ladders and liquid surfaces are emitted once; styles draw them double-sided.
 */
export interface MeshBucket {
  data: Uint32Array; index: Uint32Array; quads: number;
  /** Indices before this one belong to faces that see the sky; the rest is buried and may be skipped far away. */
  surfaceIndex?: number;
}
export interface RegionMesh {
  rx: number; rz: number;          // region coordinates; world origin is (rx*32, 0, rz*32)
  version: number;
  minY: number; maxY: number;
  opaque: MeshBucket; cutout: MeshBucket; glass: MeshBucket; liquid: MeshBucket;
  /** Natural surfaces, leaves and plants one by one, for looks that give them shapes of their own. Records: src/world/skin.ts. */
  skin?: { ground: Uint32Array; open: number; leaves: Uint32Array; plants: Uint32Array; built: number; cut: number; ladders?: number; fixtures?: Uint32Array };
}

export interface WorldView {
  readonly seed: number;
  get(x: number, y: number, z: number): BlockState;
  light(x: number, y: number, z: number): number;
  isLoaded(x: number, z: number): boolean;
  /** Highest non-air cell, for rain, sky tests and far light. */
  top(x: number, z: number): number;
}
export interface BlockEdit { x: number; y: number; z: number; state: BlockState; before: BlockState }

export type StyleId = "pixel" | "voxel" | "toon" | "real";
export const STYLES: readonly StyleId[] = ["pixel", "voxel", "toon", "real"];
export type Tier = "low" | "medium" | "high";

export interface Vec3 { x: number; y: number; z: number }

/** One tick of player intent, produced identically by keyboard and mouse, touch and controller. */
export interface PlayerInput {
  tick: number;
  moveX: number; moveZ: number;    // -1..1, strafe and forward
  yaw: number; pitch: number;      // radians, absolute
  jump: boolean; sprint: boolean; crouch: boolean;
  primary: boolean;                // dig or strike, held
  secondary: boolean;              // place or use, held; the sim handles repeat timing
  slot: number;                    // 0-8, the slot of the bar in hand
  flyToggle: boolean;
}
/** What lies in one slot. `wear` counts the uses a tool or a piece of armor has behind it; missing means none. */
export interface Stack { item: string; count: number; wear?: number }
export const BAR = 9, PACK = 36, GRID = 9, CHEST = 27;
/**
 * One row of numbers for every slot a maker can reach. The first 41 are carried and saved.
 *   0-8 bar | 9-35 pack | 36-39 helmet, chestplate, leggings, boots | 40 off hand
 *   41-49 crafting grid, three to a row. The pack itself offers two by two: 41, 42, 44 and 45
 *   50 what the grid makes. It is only looked at and taken from
 *   64 on: the box that is open. Chest 64-90. Furnace 64 what is smelted, 65 fuel, 66 what is done
 */
export const SLOT = { bar: 0, pack: 9, armor: 36, offhand: 40, grid: 41, result: 50, box: 64 } as const;
/** Slots that are saved with a maker: bar, pack, armor and off hand. */
export const CARRIED = 41;
export const FURNACE = { input: SLOT.box, fuel: SLOT.box + 1, output: SLOT.box + 2 } as const;

/**
 * What somebody does with their things. The simulation refuses what the rules forbid (a loaf in the helmet slot, anything
 * put into a result) and then changes nothing. Closing a box or the pack brings what lies in the grid back into the pack.
 */
export type Command =
  /** Moves `count` from one slot to another. Joins the same thing; swaps two different ones if the whole stack moves. Half a stack is a split. */
  | { type: "moveStack"; from: number; to: number; count: number }
  /** Sends a whole stack across: pack to box and back, bar to pack and back, armor to where it is worn. From `SLOT.result` it crafts all. */
  | { type: "sendStack"; from: number }
  | { type: "dropStack"; slot: number; count: number }
  /** Clears the grid into the pack and lays a recipe out from there, for one craft or for as many as there is material. */
  | { type: "layRecipe"; recipe: string; all: boolean }
  | { type: "clearGrid" }
  /** Makes what lies in the grid, once or until something runs out. It goes to slot `to`, or wherever there is room. */
  | { type: "craft"; all: boolean; to?: number }
  /** Creative only: any item, into slot `to`, the held slot if it is free, or the first free one of the bar. */
  | { type: "take"; item: string; count: number; to?: number }
  | { type: "eat"; slot: number }
  /** Lies down in the nearest bed, or gets up again. */
  | { type: "rest" }
  | { type: "closeContainer" };

/** Points, two to a heart or piece of food. Air runs from 1 to 0 under water. Armor is the sum of what is worn, 0 to 20. */
export interface Vitals { health: number; food: number; air: number; armor: number }
export const MOST = { health: 20, food: 20 } as const;

/** What a furnace looks like from outside. Both numbers run 0..1: fuel that is left of this piece, and how far the thing in it is done. */
export interface FurnaceView { input: Stack | null; fuel: Stack | null; output: Stack | null; burn: number; cook: number }

/** What the land is called at a place. `caves` is everywhere deep below. Names are in the interface texts as "region.<id>". */
export const REGIONS = ["plains", "forest", "birch_forest", "taiga", "snowy_peaks", "desert", "red_canyon", "swamp", "river", "lake", "beach", "caves"] as const;
export type RegionId = (typeof REGIONS)[number];

export type CreatureKind =
  | "cow" | "pig" | "sheep" | "chicken" | "horse" | "wolf" | "fish"
  | "zombie" | "skeleton" | "spider" | "emberwisp" | "hushling" | "dimming";
export const ACTIONS = [
  "idle", "walk", "run", "sneak", "jump", "fall", "swim", "climb", "glide", "ride", "sit",
  "dig", "place", "strike", "shoot", "block", "hurt", "eat", "rest", "die", "special",
] as const;
export type ActionId = (typeof ACTIONS)[number];

/** Item keys on head, chest, legs and feet, in the order of the armor slots. */
export type Worn = readonly [head: string | null, chest: string | null, legs: string | null, feet: string | null];
/**
 * Which body a player has. `body` is one we bring along ("builder") or a skin of the avatar kit, and always there. `playdrop` is
 * the public skin id selected by the host, or Josh or Nat for an unassigned seat. The local body works offline.
 */
export interface Avatar { body: string; playdrop?: string | null }

/** Read-only picture of one actor for drawing. The simulation owns it; visuals never write back. */
export interface FishingLine extends Vec3 {
  /** Ticks since casting and ticks to the first bite. A fish gives another chance after the same interval. */
  age: number;
  wait: number;
}

export interface ActorView {
  /** Other players can see the float. It has no collision and never turns into a placed block. */
  fishing?: FishingLine | null;
  id: number;
  kind: CreatureKind | "maker";
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  vx: number; vy: number; vz: number;
  action: ActionId;
  /** Seconds since the action began, so all four styles show the same pose. */
  actionTime: number;
  /** Metres walked, drives the stride in every style. */
  stride: number;
  /** World-space point on the aimed surface for the visual swing. Never sent by the client. */
  contact?: Vec3;
  /** A resolved miss continues through the swing without a stop on impact. */
  missed?: boolean;
  held: string | null;             // item key
  hurt: number;                    // 0..1 flash
  name?: string;
  tint?: number;                   // seeded variation 0..1
  // Missing means nothing, or no.
  offhand?: string | null;
  worn?: Worn;
  avatar?: Avatar;                 // makers only; missing is the builder
  draw?: number;                   // 0..1, how far a bow is drawn
  shorn?: boolean;                 // a sheep without its wool
  tame?: boolean;
  young?: boolean;                 // half the size of a grown one
  fond?: boolean;                  // fed, and looking for another of its kind
  burning?: boolean;               // a zombie or skeleton in the sun, or anybody in fire
  rider?: number;                  // id of the maker on its back
}
export interface DropView {
  id: number; item: string; x: number; y: number; z: number; age: number; count?: number;
  /** Only for a shot in flight, its velocity in metres per second. */
  flight?: [number, number, number];
}

/** What did it. "hit" is a blow, "shot" an arrow or spark. */
export type HurtBy = "hit" | "shot" | "fall" | "drown" | "fire" | "lava" | "thorns" | "hunger" | "blast";

export type SimEvent =
  | { type: "blockChanged"; edit: BlockEdit; by: number }
  | { type: "digProgress"; x: number; y: number; z: number; amount: number }  // 0..1, amount 0 clears it
  | { type: "step"; family: string; x: number; y: number; z: number }
  /** A melee contact also names the attacker. Only that player's reticle confirms it. */
  | { type: "hit"; target: number; amount: number; x: number; y: number; z: number; striker?: number }
  | { type: "defeated"; target: number; kind: CreatureKind; x: number; y: number; z: number }
  /** A maker was hurt. `amount` is in points and after armor; `target` is their id, and `from` the place the blow came from, where it came from one. */
  | { type: "hurt"; target: number; by: HurtBy; amount: number; x: number; y: number; z: number; from?: { x: number; z: number } }
  | { type: "pickup"; item: string; count: number }
  | { type: "crafted"; recipe: string; item: string; count: number }
  | { type: "smelted"; item: string; count: number }                          // somebody took it out of the furnace
  | { type: "cardFound"; recipe: string }
  | { type: "eat"; item: string }                                             // the last bite
  | { type: "toolBroke"; item: string; slot: number }                         // tools, shields and armor
  | { type: "shot"; item: string; x: number; y: number; z: number }           // a bow let go
  | { type: "tamed"; target: number; kind: CreatureKind; x: number; y: number; z: number }
  | { type: "born"; target: number; kind: CreatureKind; x: number; y: number; z: number }
  | { type: "sheared"; target: number; x: number; y: number; z: number }
  | { type: "fuse"; x: number; y: number; z: number; seconds: number }        // a powder keg was lit
  | { type: "exploded"; x: number; y: number; z: number; radius: number }
  | { type: "openStation"; station: string; x: number; y: number; z: number } // block key: crafting_table, furnace or chest
  | { type: "splash"; x: number; y: number; z: number; strength: number; by?: number }  // by: the friend who fell in, told by a room
  | { type: "dusk"; step: number } | { type: "dawn" }
  | { type: "waylampLit"; index: number; x: number; y: number; z: number }
  /** Health ran out. The pack lies at this place; the maker wakes in bed or at camp. */
  | { type: "fainted"; by: HurtBy; /** The creature that did it. */ who?: CreatureKind; /** Things of theirs lie out there now, from this time or from an earlier one. */ lost?: true; x: number; y: number; z: number };

/** Everything a style may read for one frame. */
export interface FrameView {
  time: number;                    // seconds, drives wind and water
  dt: number;
  dayPhase: number;                // 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight
  sunDir: Vec3;                    // points toward the sun or moon that lights the scene
  daylight: number;                // 0..1
  hush: number;                    // 0..1, how thick the Hush is around the player; 0 on an ordinary night
  underwater: boolean;
  region: string;                  // a RegionId
  camera: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number; /** Radians the view leans to the side, for a moment after a blow. */ roll?: number };
  /** When a player has a target, their maker comes first, also in a guest's view. */
  actors: readonly ActorView[];
  drops: readonly DropView[];
  /** During mining, point is the first contact on this face in world space. */
  target: { x: number; y: number; z: number; face: Face; dig: number; point?: Vec3 } | null;
  held: string | null;
  offhand?: string | null;
  firstPerson: boolean;
  /** Where the local maker's grapple line is hooked, while it pulls. */
  grapple?: Vec3 | null;
}

/** Shared, style-neutral surface description. src/art fills one per block; each style derives its own look from it. */
export interface SurfaceSpec {
  /** sRGB hex, darkest to lightest. */
  tones: [string, string, string, string];
  accent: string;
  pattern: "grain" | "strata" | "fibre" | "cells" | "speckle" | "weave" | "brick" | "tile" | "crystal" | "leaf" | "ripple" | "plain";
  rough: number; metal: number; relief: number;   // 0..1
  /** Different top, side and bottom, for grass and logs. */
  top?: Partial<SurfaceSpec>; bottom?: Partial<SurfaceSpec>;
}
