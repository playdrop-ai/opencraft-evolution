/**
 * The thirteen creatures as data. Behaviour lives in src/sim/creatures; looks live in src/actors.
 * Health and harm are counted in points, two to a heart, as in items.ts.
 */
import type { CreatureKind } from "../contract";

export interface CreatureDef {
  kind: CreatureKind;
  name: string;
  note: string;
  /** Half of the body width and full height, metres. */
  half: number;
  height: number;
  health: number;
  /** Points of one blow, bite or shot. 0 never hurts anybody. */
  harm: number;
  /** Seconds between two blows or shots. */
  pause: number;
  /** Everyday and hurried speed, m/s. A maker walks 4.3 and runs 5.6. */
  walk: number;
  run: number;
  flies: boolean;
  /** Counts as a danger when resting and when choosing spawn caps. */
  hostile: boolean;
  /** Burns under an open sky once the sun is up. */
  burns: boolean;
  /** Climbs walls. */
  climbs: boolean;
  /** Item it follows whoever holds, and that wins it over, if any. */
  likes: string | null;
  /** Pieces of that item needed, on average, to tame it. 0 means it follows the food but never a maker. */
  trust: number;
  /** Health once it is tame. */
  tameHealth?: number;
  /** A tame one can be ridden. */
  ride?: boolean;
  /** What shears take without harm, and seconds until it has grown again. */
  shear?: { item: string; min: number; max: number; regrow: number };
  /** What it leaves behind by itself, and how many seconds pass between two, at least and at most. */
  lays?: { item: string; every: readonly [number, number] };
  /** Left behind when defeated: item, least, most, and the chance of it if it is not certain. */
  leaves: readonly (readonly [item: string, min: number, max: number, chance?: number])[];
  spawn: {
    /** Surface block keys it settles on. Empty means it is placed by the Waylamp or lives in water. */
    ground: readonly string[];
    when: "day" | "any" | "night";
    group: readonly [number, number];
    /** Most of this kind near one maker. */
    cap: number;
    /** Relative chance each time the spawner looks. */
    weight: number;
    /** Regions it keeps to, by the keys of REGIONS in src/contract.ts. Missing means all of them. */
    regions?: readonly string[];
    /** Lives in water. */
    water?: boolean;
    /** May also settle in dark caves by day. */
    caves?: boolean;
    /** Nights that pass before it comes out under the open sky. Below ground it is there from the first. */
    after?: number;
  };
}

const GRASS = ["grass_block", "snowy_grass", "forest_floor"];
const SOIL = [...GRASS, "dirt", "coarse_dirt", "mud", "clay", "snow_block"];
const SAND = ["sand", "red_sand", "gravel"];
const ROCK = ["stone", "cobblestone", "mossy_cobblestone", "granite", "diorite", "andesite", "limestone", "dark_stone", "sandstone", "red_sandstone"];
const LAND = [...SOIL, ...SAND, ...ROCK];

/** A gentle animal of the meadows. */
const gentle = { harm: 0, pause: 1, flies: false, hostile: false, burns: false, climbs: false, trust: 0 } as const;
/** Something of the night. It settles only in the dark, whatever the hour. */
const danger = { pause: 1, flies: false, hostile: true, burns: false, climbs: false, likes: null, trust: 0 } as const;

const list: CreatureDef[] = [
  {
    ...gentle, kind: "cow", name: "Cow", note: "Grazes in herds and follows wheat. Leaves leather and beef.",
    half: 0.45, height: 1.4, health: 10, walk: 1.2, run: 3.6, likes: "wheat",
    leaves: [["leather", 0, 2], ["raw_beef", 1, 3]],
    spawn: { ground: GRASS, when: "day", group: [2, 3], cap: 4, weight: 5 },
  },
  {
    ...gentle, kind: "pig", name: "Pig", note: "Noses about in the woods and comes for apples and carrots. Leaves pork.",
    half: 0.45, height: 0.9, health: 10, walk: 1.3, run: 3.8, likes: "apple",
    leaves: [["raw_pork", 1, 3]],
    spawn: { ground: [...GRASS, "mud"], when: "day", group: [2, 3], cap: 4, weight: 5 },
  },
  {
    ...gentle, kind: "sheep", name: "Sheep", note: "Shear it for wool. It grows back while the sheep eats grass.",
    half: 0.45, height: 1.3, health: 8, walk: 1.2, run: 3.6, likes: "wheat",
    shear: { item: "white_wool", min: 1, max: 3, regrow: 300 },
    leaves: [["white_wool", 1, 1], ["raw_mutton", 1, 2]],
    spawn: { ground: GRASS, when: "day", group: [2, 4], cap: 5, weight: 6 },
  },
  {
    ...gentle, kind: "chicken", name: "Chicken", note: "Lays an egg now and then and flutters down from any height. Follows seeds.",
    half: 0.2, height: 0.7, health: 4, walk: 1.2, run: 3.4, likes: "seeds",
    lays: { item: "egg", every: [300, 600] },
    leaves: [["feather", 0, 2], ["raw_chicken", 1, 1]],
    spawn: { ground: GRASS, when: "day", group: [2, 3], cap: 4, weight: 4 },
  },
  {
    ...gentle, kind: "horse", name: "Horse", note: "Give it apples until it trusts you, then climb on. Nothing on legs is faster.",
    half: 0.7, height: 1.6, health: 24, walk: 1.6, run: 9.5, likes: "apple", trust: 3, ride: true,
    leaves: [["leather", 0, 2]],
    spawn: { ground: ["grass_block"], when: "day", group: [1, 2], cap: 2, weight: 1, regions: ["plains"] },
  },
  {
    ...gentle, kind: "wolf", name: "Wolf", note: "Leaves you alone if you leave it alone. Give it bones, and it stays at your side and fights for you.",
    half: 0.3, height: 0.85, health: 8, harm: 4, pause: 0.8, walk: 1.6, run: 6.2, likes: "bone", trust: 3, tameHealth: 20,
    leaves: [],
    spawn: { ground: GRASS, when: "any", group: [2, 4], cap: 4, weight: 1, regions: ["forest", "birch_forest", "taiga"] },
  },
  {
    ...gentle, kind: "fish", name: "Fish", note: "Watch for schools in lakes and rivers. Cast nearby for a faster bite.",
    half: 0.15, height: 0.25, health: 3, walk: 0.8, run: 2.6, likes: null,
    leaves: [],
    spawn: { ground: [], when: "any", group: [3, 6], cap: 10, weight: 4, water: true },
  },
  {
    ...danger, kind: "zombie", name: "Zombie", note: "Slow, stubborn and never alone for long. The morning sun sets it on fire.",
    half: 0.3, height: 1.95, health: 20, harm: 3, walk: 1, run: 2.7, burns: true,
    leaves: [["feather", 0, 2], ["iron_ingot", 1, 1, 0.03], ["bread", 1, 1, 0.03]],
    spawn: { ground: LAND, when: "night", group: [1, 3], cap: 5, weight: 6, caves: true },
  },
  {
    ...danger, kind: "skeleton", name: "Skeleton", note: "Keeps its distance and shoots. Get behind something, or raise a shield. Burns in the morning sun.",
    half: 0.3, height: 1.95, health: 20, harm: 3, pause: 2.5, walk: 1.2, run: 3, burns: true,
    leaves: [["bone", 0, 2], ["arrow", 0, 2]],
    spawn: { ground: LAND, when: "night", group: [1, 2], cap: 3, weight: 3, caves: true },
  },
  {
    ...danger, kind: "spider", name: "Spider", note: "Climbs any wall and leaps at you. By day it minds its own business.",
    half: 0.7, height: 0.9, health: 16, harm: 2, walk: 1.6, run: 3.8, climbs: true,
    leaves: [["string", 0, 2]],
    spawn: { ground: LAND, when: "night", group: [1, 2], cap: 3, weight: 3, caves: true },
  },
  {
    ...danger, kind: "emberwisp", name: "Emberwisp", note: "A coal spark in a wire-thin shell, deep in caves. Lobs slow sparks you can sidestep.",
    half: 0.3, height: 0.6, health: 10, harm: 3, pause: 2.4, walk: 2.2, run: 4.4, flies: true,
    leaves: [["gunpowder", 1, 2], ["coal", 0, 1]],
    spawn: { ground: ROCK, when: "night", group: [1, 2], cap: 3, weight: 2, regions: ["caves"], caves: true },
  },
  {
    ...danger, kind: "hushling", name: "Hushling", note: "A trailing veil with one cold light where a face should be. It drinks torch light first, then comes for you, and wails before it strikes. A Glow Arrow tears it open.",
    half: 0.4, height: 1.7, health: 16, harm: 2, walk: 1.5, run: 3.1, flies: true,
    leaves: [["string", 0, 2], ["glow_crystal", 0, 1]],
    spawn: { ground: LAND, when: "night", group: [1, 1], cap: 2, weight: 1, caves: true, after: 2 },
  },
  {
    ...danger, kind: "dimming", name: "The Dimming", note: "A hollow bell of felt that hangs over a dead Waylamp and snuffs every flame. No blade ends it. Keep all four braziers alight at once.",
    half: 1.6, height: 4.2, health: 80, harm: 3, walk: 2.4, run: 5.6, flies: true,
    leaves: [["storm_veil", 1, 1], ["glow_crystal", 3, 5]],
    spawn: { ground: [], when: "night", group: [1, 1], cap: 1, weight: 0 },
  },
];

export const CREATURES: Readonly<Record<CreatureKind, CreatureDef>> =
  Object.fromEntries(list.map((c) => [c.kind, c])) as Record<CreatureKind, CreatureDef>;
export const CREATURE_KINDS: readonly CreatureKind[] = list.map((c) => c.kind);
