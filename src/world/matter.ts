/**
 * What the blocks of the land are made of. One table, by the key of the block.
 *
 * `natural` blocks grow together in the "grown land" of the Real look and get worn edges in its "cut blocks". Everything
 * that is not listed was made by hand and stays as crisp as it was built. Rules never read this table.
 */
import { BLOCKS } from "../content/blocks";

/** Matters of the land. The order is the number that goes to the graphics card: at most 32, 0 is "none". */
export const MATTERS = [
  "none", "grass", "dry_grass", "snowy_grass", "dirt", "coarse_dirt", "forest_floor", "mud", "clay", "sand", "red_sand", "gravel", "snow",
  "stone", "dark_stone", "granite", "diorite", "andesite", "limestone", "sandstone", "red_sandstone", "basalt", "obsidian", "bedrock", "mossy_stone",
  "oak_bark", "birch_bark", "spruce_bark", "ice",
] as const;
export type MatterName = (typeof MATTERS)[number];

/** How an open edge of it gives way: `soft` is how far (0..1 of what the form allows), `split` whether it slumps (0) or breaks in pieces (1). */
export interface Wear { soft: number; split: number }
const EARTH: Wear = { soft: 1, split: 0.2 }, SAND: Wear = { soft: 1, split: 0 }, ROCK: Wear = { soft: 0.9, split: 1 }, HARD: Wear = { soft: 0.72, split: 1 }, WOOD: Wear = { soft: 1, split: 0.08 };
const WEAR: Record<MatterName, Wear> = {
  none: { soft: 0, split: 0 }, grass: EARTH, dry_grass: EARTH, snowy_grass: { soft: 1, split: 0.05 }, dirt: EARTH, coarse_dirt: EARTH, forest_floor: EARTH, mud: { soft: 1, split: 0.05 }, clay: { soft: 1, split: 0.1 },
  sand: SAND, red_sand: SAND, gravel: { soft: 1, split: 0.3 }, snow: { soft: 1, split: 0 }, stone: ROCK, dark_stone: ROCK, granite: ROCK, diorite: ROCK, andesite: ROCK, limestone: ROCK, sandstone: { soft: 0.9, split: 0.8 }, red_sandstone: { soft: 0.9, split: 0.8 },
  basalt: HARD, obsidian: HARD, bedrock: HARD, mossy_stone: ROCK, oak_bark: WOOD, birch_bark: WOOD, spruce_bark: WOOD, ice: { soft: 0.6, split: 0.5 },
};

const MATTER_OF: Record<string, MatterName> = {
  grass_block: "grass", dirt: "dirt", coarse_dirt: "coarse_dirt", forest_floor: "forest_floor", snowy_grass: "snowy_grass", snow_block: "snow", sand: "sand", red_sand: "red_sand", gravel: "gravel", clay: "clay", mud: "mud", ice: "ice",
  stone: "stone", granite: "granite", diorite: "diorite", andesite: "andesite", limestone: "limestone", dark_stone: "dark_stone", sandstone: "sandstone", red_sandstone: "red_sandstone", obsidian: "obsidian", bedrock: "bedrock",
  oak_log: "oak_bark", birch_log: "birch_bark", spruce_log: "spruce_bark",
  coal_ore: "stone", iron_ore: "stone", copper_ore: "stone", gold_ore: "stone", diamond_ore: "dark_stone", umbrite_ore: "dark_stone", glow_crystal: "dark_stone",
};
/** What the walls of a block are made of when something else lies or grows on top of it. */
const WALL_OF: Partial<Record<MatterName, MatterName>> = { grass: "dirt", dry_grass: "dirt", snowy_grass: "dirt", forest_floor: "dirt" };
/** The same by number of the matter. */
export const WALL = Uint8Array.from(MATTERS, (name, i) => { const w = WALL_OF[name]; return w ? MATTERS.indexOf(w) : i; });
/** Which mineral lies in it. The numbers go to the graphics card: 0 none, 1 coal, 2 copper, 3 iron, 4 glowing crystal, 5 umbrite, 6 gold, 7 diamond. */
export const MINERALS = ["none", "coal_ore", "copper_ore", "iron_ore", "glow_crystal", "umbrite_ore", "gold_ore", "diamond_ore"] as const;
const ORE_OF: Record<string, number> = Object.fromEntries(MINERALS.map((key, id) => [key, id]).slice(1));
/** Trees by the shape of their leaves: 1 oak, 2 birch, 3 spruce. */
const LEAF_OF: Record<string, number> = { oak_leaves: 1, birch_leaves: 2, spruce_leaves: 3 };
/** Plants by how they are modelled. */
export const PLANT_KINDS = ["none", "reed", "mushroom", "flower_white", "fern", "berry", "flower_yellow", "dead_bush", "short_grass", "flower_red", "flower_blue", "red_mushroom", "wheat", "sapling", "wheat_short", "wheat_green", "berry_small", "berry_unripe", "sapling_birch", "sapling_spruce", "cactus", "carrot_shoot", "carrot_leaves", "carrot_green", "carrot"] as const;
export type PlantKind = (typeof PLANT_KINDS)[number];
const PLANT_OF: Record<string, PlantKind> = {
  short_grass: "short_grass", fern: "fern", dandelion: "flower_yellow", poppy: "flower_red", cornflower: "flower_blue", red_mushroom: "red_mushroom", brown_mushroom: "mushroom", sugar_cane: "reed", dead_bush: "dead_bush", berry_bush: "berry", wheat: "wheat", carrots: "carrot",
  oak_sapling: "sapling", birch_sapling: "sapling_birch", spruce_sapling: "sapling_spruce", cactus: "cactus",
};
/** Plants that look otherwise while they grow, stage by stage. */
const STAGES: Record<string, readonly PlantKind[]> = {
  carrots: ["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"],
  wheat: ["wheat_short", "wheat_short", "wheat_short", "wheat_green", "wheat_green", "wheat_green", "wheat_green", "wheat"],
  berry_bush: ["berry_small", "berry_small", "berry_unripe", "berry"],
};

const N = 1024;
/** Number of the matter by block id, 0 for what was made by hand. */
export const MATTER = new Uint8Array(N);
export const ORE = new Uint8Array(N);
export const LEAVES = new Uint8Array(N);
export const PLANTS = new Uint8Array(N);
/** Wear by block id, `soft` in 0..15 and `split` in 0..3. */
export const SOFT = new Uint8Array(N), SPLIT = new Uint8Array(N);
export const BARK = new Uint8Array(N);
for (const b of BLOCKS) {
  const name = MATTER_OF[b.key];
  LEAVES[b.id] = LEAF_OF[b.key] ?? 0; PLANTS[b.id] = Math.max(0, PLANT_KINDS.indexOf(PLANT_OF[b.key] ?? "none")); ORE[b.id] = ORE_OF[b.key] ?? 0;
  if (!name || b.shape !== "cube" || b.bucket !== "opaque") continue;
  MATTER[b.id] = MATTERS.indexOf(name); SOFT[b.id] = Math.round(WEAR[name].soft * 15); SPLIT[b.id] = Math.round(WEAR[name].split * 3); BARK[b.id] = name.endsWith("_bark") ? 1 : 0;
}
const GROWS = new Map(BLOCKS.flatMap((b) => (STAGES[b.key] ? [[b.id, STAGES[b.key].map((k) => PLANT_KINDS.indexOf(k))] as const] : [])));
/** How a plant is modelled in this state, 0 when it is none. */
export function plantOf(state: number): number { const id = state & 1023, s = GROWS.get(id); return s ? s[Math.min(s.length - 1, (state >> 10) & 7)] : PLANTS[id]; }
export const matterOf = (key: string): MatterName => MATTER_OF[key] ?? "none";
/** Every key of a block that the tables above name, so that a test finds one that the game does not have. */
export const named = (): string[] => [...Object.keys(MATTER_OF), ...Object.keys(ORE_OF), ...Object.keys(LEAF_OF), ...Object.keys(PLANT_OF), ...Object.keys(STAGES)];
