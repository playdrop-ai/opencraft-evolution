/**
 * Every block in OpenCraft Evolution 2. Ids are the save format from version 2.0 on: append only, never renumber.
 * This table holds rules only. Looks live in src/art and src/render and never affect play.
 *
 * WHAT THE SIX VARIANT BITS MEAN is written down in src/world/variants.ts, shape by shape. A state with variant 0 is always
 * valid: a log stands upright, a torch stands on the floor, a crop has just been sown. Only a furnace that has just been
 * set down differs, because variant 0 burns; `fresh` holds the variant a new one starts with.
 */
import { stateId, stateVariant, type BlockState } from "../contract";

/**
 * cube     the whole cell                     half     a slab, lower or upper
 * stair    slab and step                      pane     thin upright sheet that joins its neighbours: glass_pane, iron_bars
 * rail     fence: post and two rails          wall     low stone wall: thick post, arms toward its neighbours
 * gate     two leaves in a fence that swing   hatch    trapdoor: a thin leaf that lies flat or stands at its hinge
 * door     two cells high                     plant    two crossed cards; berry_bush has stages
 * crop     four upright cards in a square, with stages: wheat, carrots
 * torch    thin post on the floor or leaning from a wall
 * lamp     lantern (stands or hangs), brazier, signal_flag, both Waylamps: a small model of its own for each
 * ladder   a card flat against a wall: ladder, vines
 * flat     a card or thin sheet on what is below: lily_pad
 * layer    an even sheet two sixteenths high: snow_layer
 * bed      two cells long                     chest    a box with a lid, a sixteenth smaller than the cell
 * station  a solid body written box by box in src/world/shapes.ts: cactus, campfire
 * liquid   water, lava, glowspring
 */
export type Shape = "cube" | "half" | "stair" | "pane" | "rail" | "wall" | "door" | "gate" | "hatch" | "plant" | "crop" | "torch" | "lamp" | "ladder" | "flat" | "layer" | "bed" | "chest" | "station" | "liquid";
/** Kinds of tool that dig. A sword digs nothing faster. */
export type Tool = "none" | "pickaxe" | "axe" | "shovel" | "hoe" | "shears";
/** Drawing bucket: opaque joins greedy meshing, cutout has holes, glass and liquid are translucent. */
export type Bucket = "opaque" | "cutout" | "glass" | "liquid";
/** How variant 0 to 3 turn a cube: `axis` 0 upright, 1 along X, 2 along Z; `front` is a facing, as for stairs. */
export type Turn = "axis" | "front";

/**
 * One line of what a block leaves. The lines are read from the top, each rolls for itself, and a line with `stop` that
 * falls ends the reading. `by` asks for a kind of tool in the hand, `stage` for a plant that has grown at least that far.
 */
export interface Loot { item: string; min: number; max: number; chance: number; by?: Tool; stage?: number; stop?: boolean }

export interface BlockDef {
  id: number;
  key: string;
  name: string;
  shape: Shape;
  bucket: Bucket;
  /** Seconds to dig bare-handed, where a bare hand is enough. See `digSeconds` in items.ts. Infinity cannot be dug. */
  toughness: number;
  tool: Tool;
  /** Lowest tool tier that yields the drop: 1 wood or gold, 2 stone, 3 iron, 4 diamond. 0 is bare hands. */
  tier: number;
  /** Emitted light, 0-15 per channel. */
  glow: [number, number, number];
  solid: boolean;
  /** Item it usually leaves, or null. Defaults to the block itself. What really falls comes from `lootOf`. */
  drop: string | null;
  /** Material family, used for sound, particles and toon seams. Ore is "seam". */
  family: "earth" | "sand" | "rock" | "wood" | "leaf" | "plant" | "seam" | "glass" | "cloth" | "metal" | "liquid";
  /** Only where a block leaves more, less or something else than one `drop`. */
  loot?: readonly Loot[];
  turn?: Turn;
  /** Variant a block starts with when somebody sets it down, before facing is added. 0 when missing. */
  fresh?: number;
  /** Number of growth stages, kept in the lowest variant bits. The last one is ripe. */
  stages?: number;
  /** Seconds it feeds a furnace. */
  fuel?: number;
  /** What a furnace makes of it. */
  smelts?: string;
  /** Points of harm to whoever touches or stands in it, twice a second. */
  hurts?: number;
  /** A body climbs it. */
  climb?: boolean;
  /** Falling onto it does not hurt. */
  soft?: boolean;
  /** Another block may be set right into its cell, as into air. */
  yields?: boolean;
  /** The full block that two of these slabs make in one cell. */
  full?: string;
}

/** Variant bit of a lamp, brazier, campfire or furnace that does not burn. The same bit as V_DIMMED in src/world/variants.ts. */
const OUT = 32;

type Extra = Partial<Omit<BlockDef, "id" | "key" | "name" | "family" | "toughness">>;
const list: BlockDef[] = [];
function add(key: string, name: string, family: BlockDef["family"], toughness: number, extra: Extra = {}): void {
  list.push({
    id: list.length, key, name, family, toughness, shape: "cube", bucket: "opaque", tool: "none", tier: 0,
    glow: [0, 0, 0], solid: true, drop: key, ...extra,
  });
}
const falls = (item: string, chance = 1, min = 1, max = min, more: Partial<Loot> = {}): Loot => ({ item, min, max, chance, ...more });
/** Shears bring the thing itself home, and nothing else falls then. */
const sheared = (key: string): Loot => falls(key, 1, 1, 1, { by: "shears", stop: true });

const shovel: Extra = { tool: "shovel" };
const axe: Extra = { tool: "axe" };
const pick = (tier: number): Extra => ({ tool: "pickaxe", tier });
const plant: Extra = { shape: "plant", bucket: "cutout", solid: false };

add("air", "Air", "liquid", 0, { solid: false, drop: null, bucket: "cutout", yields: true });

// ---- Ground ------------------------------------------------------------------------------------------------------------
add("grass_block", "Grass Block", "earth", 0.9, { ...shovel, drop: "dirt" });
add("dirt", "Dirt", "earth", 0.75, shovel);
add("coarse_dirt", "Coarse Dirt", "earth", 0.75, shovel);
add("forest_floor", "Forest Floor", "earth", 0.75, { ...shovel, drop: "dirt" });
add("snowy_grass", "Snowy Grass", "earth", 0.9, { ...shovel, drop: "dirt" });
add("snow_block", "Snow Block", "earth", 0.3, { ...shovel, tier: 1 });
add("snow_layer", "Snow", "earth", 0.15, { ...shovel, tier: 1, shape: "layer", solid: false, yields: true });
add("ice", "Ice", "glass", 0.75, { tool: "pickaxe", bucket: "glass", drop: null });
add("sand", "Sand", "sand", 0.75, { ...shovel, smelts: "glass" });
add("red_sand", "Red Sand", "sand", 0.75, { ...shovel, smelts: "glass" });
add("gravel", "Gravel", "sand", 0.9, { ...shovel, loot: [falls("flint", 0.1, 1, 1, { stop: true }), falls("gravel")] });
add("clay", "Clay", "earth", 0.9, { ...shovel, drop: "clay_ball", loot: [falls("clay_ball", 1, 4)] });
add("farmland", "Farmland", "earth", 0.9, { ...shovel, drop: "dirt" });
add("mud", "Mud", "earth", 0.75, shovel);

// ---- Rock --------------------------------------------------------------------------------------------------------------
add("stone", "Stone", "rock", 2.25, { ...pick(1), drop: "cobblestone" });
add("cobblestone", "Cobblestone", "rock", 3, { ...pick(1), smelts: "stone" });
add("mossy_cobblestone", "Mossy Cobblestone", "rock", 3, pick(1));
add("granite", "Granite", "rock", 2.25, pick(1));
add("diorite", "Diorite", "rock", 2.25, pick(1));
add("andesite", "Andesite", "rock", 2.25, pick(1));
add("limestone", "Limestone", "rock", 1.8, pick(1));
add("dark_stone", "Dark Stone", "rock", 4.5, pick(1));
add("sandstone", "Sandstone", "rock", 1.2, pick(1));
add("red_sandstone", "Red Sandstone", "rock", 1.2, pick(1));
add("obsidian", "Obsidian", "rock", 75, pick(4));
add("bedrock", "Bedrock", "rock", Infinity, { drop: null });

// ---- Wood: eight blocks of each tree -----------------------------------------------------------------------------------
export const WOODS = ["oak", "birch", "spruce"] as const;
export type Wood = (typeof WOODS)[number];
for (const w of WOODS) {
  const n = w[0].toUpperCase() + w.slice(1);
  add(`${w}_log`, `${n} Log`, "wood", 3, { ...axe, turn: "axis", fuel: 15, smelts: "charcoal" });
  add(`${w}_leaves`, `${n} Leaves`, "leaf", 0.3, {
    tool: "shears", bucket: "cutout", drop: null,
    loot: [sheared(`${w}_leaves`), falls(`${w}_sapling`, 0.06), falls("stick", 0.04, 1, 2), ...(w === "oak" ? [falls("apple", 0.02)] : [])],
  });
  add(`${w}_planks`, `${n} Planks`, "wood", 3, { ...axe, fuel: 15 });
  add(`${w}_slab`, `${n} Slab`, "wood", 3, { ...axe, shape: "half", fuel: 7.5, full: `${w}_planks` });
  add(`${w}_stairs`, `${n} Stairs`, "wood", 3, { ...axe, shape: "stair", fuel: 15 });
  add(`${w}_fence`, `${n} Fence`, "wood", 3, { ...axe, shape: "rail", fuel: 15 });
  add(`${w}_door`, `${n} Door`, "wood", 4.5, { ...axe, shape: "door", bucket: "cutout", fuel: 10 });
  add(`${w}_sapling`, `${n} Sapling`, "plant", 0.05, { ...plant, fuel: 5 });
}

// ---- Ore ---------------------------------------------------------------------------------------------------------------
const ore = (tier: number, drop: string, smelts: string, more: Extra = {}): Extra => ({ ...pick(tier), drop, smelts, ...more });
add("coal_ore", "Coal Ore", "seam", 4.5, ore(1, "coal", "coal"));
add("iron_ore", "Iron Ore", "seam", 4.5, ore(2, "raw_iron", "iron_ingot"));
add("copper_ore", "Copper Ore", "seam", 4.5, ore(2, "raw_copper", "copper_ingot", { loot: [falls("raw_copper", 1, 2, 4)] }));
add("gold_ore", "Gold Ore", "seam", 4.5, ore(3, "raw_gold", "gold_ingot"));
add("diamond_ore", "Diamond Ore", "seam", 4.5, ore(3, "diamond", "diamond"));
add("umbrite_ore", "Umbrite Ore", "seam", 9, ore(4, "umbrite", "umbrite", { glow: [2, 1, 5] }));
add("glow_crystal", "Glow Crystal", "seam", 0.9, { tool: "pickaxe", glow: [14, 10, 4] });

// ---- Plants ------------------------------------------------------------------------------------------------------------
const herb = (key: string, ...buried: Loot[]): Extra => ({ ...plant, tool: "shears", yields: true, drop: null, loot: [sheared(key), ...buried, falls("seeds", 0.125)] });
add("short_grass", "Short Grass", "plant", 0.05, herb("short_grass"));
add("fern", "Fern", "plant", 0.05, herb("fern", falls("carrot", 1, 1, 1, { by: "hoe", stop: true })));
add("dandelion", "Dandelion", "plant", 0.05, plant);
add("poppy", "Poppy", "plant", 0.05, plant);
add("cornflower", "Cornflower", "plant", 0.05, plant);
add("red_mushroom", "Red Mushroom", "plant", 0.05, plant);
add("brown_mushroom", "Brown Mushroom", "plant", 0.05, { ...plant, glow: [1, 1, 0] });
add("sugar_cane", "Sugar Cane", "plant", 0.05, plant);
add("dead_bush", "Dead Bush", "plant", 0.05, { ...plant, tool: "shears", yields: true, drop: "stick", loot: [sheared("dead_bush"), falls("stick", 1, 0, 2)] });
add("cactus", "Cactus", "plant", 0.6, { shape: "station", bucket: "cutout", hurts: 1 });
add("wheat", "Wheat", "plant", 0.05, {
  ...plant, shape: "crop", stages: 8, drop: "seeds",
  loot: [falls("wheat", 1, 1, 1, { stage: 7 }), falls("seeds", 1, 1, 3, { stage: 7, stop: true }), falls("seeds")],
});
add("pumpkin", "Pumpkin", "plant", 1.5, { ...axe, turn: "front" });
add("berry_bush", "Berry Bush", "plant", 0.3, {
  ...plant, stages: 4, hurts: 1, drop: "berries", loot: [falls("berries", 1, 2, 3, { stage: 3, stop: true }), falls("berries", 1, 1, 2, { stage: 2, stop: true }), falls("berries")],
});
add("lily_pad", "Lily Pad", "plant", 0.05, { shape: "flat", bucket: "cutout" });
add("vines", "Vines", "plant", 0.3, { shape: "ladder", bucket: "cutout", solid: false, tool: "shears", climb: true, yields: true, drop: null, loot: [sheared("vines")] });

// ---- Built -------------------------------------------------------------------------------------------------------------
add("stone_bricks", "Stone Bricks", "rock", 2.25, pick(1));
add("mossy_stone_bricks", "Mossy Stone Bricks", "rock", 2.25, pick(1));
add("bricks", "Bricks", "rock", 3, pick(1));
add("glass", "Glass", "glass", 0.45, { bucket: "glass", drop: null });
add("glass_pane", "Glass Pane", "glass", 0.45, { shape: "pane", bucket: "glass", drop: null });
add("amber_glass", "Amber Glass", "glass", 0.45, { bucket: "glass", drop: null });
add("iron_bars", "Iron Bars", "metal", 7.5, { ...pick(1), shape: "pane", bucket: "cutout" });
export const WOOLS = ["white_wool", "red_wool", "yellow_wool", "green_wool", "blue_wool"] as const;
for (const key of WOOLS) add(key, `${key[0].toUpperCase()}${key.slice(1, -5)} Wool`, "cloth", 1.2, { tool: "shears", fuel: 5 });
add("bookshelf", "Bookshelf", "wood", 2.25, { ...axe, fuel: 15, drop: "book", loot: [falls("book", 1, 3)] });
add("hay_bale", "Hay Bale", "cloth", 0.75, { tool: "hoe", turn: "axis", soft: true });
add("thatch", "Thatch", "cloth", 0.75, { tool: "hoe", soft: true });
add("ladder", "Ladder", "wood", 0.6, { ...axe, shape: "ladder", bucket: "cutout", solid: false, climb: true, fuel: 15 });
for (const [key, name, full, toughness] of [["cobblestone", "Cobblestone", "cobblestone", 3], ["stone_brick", "Stone Brick", "stone_bricks", 2.25], ["brick", "Brick", "bricks", 3], ["sandstone", "Sandstone", "sandstone", 1.2]] as const) {
  add(`${key}_slab`, `${name} Slab`, "rock", toughness, { ...pick(1), shape: "half", full });
  add(`${key}_stairs`, `${name} Stairs`, "rock", toughness, { ...pick(1), shape: "stair" });
}
add("cobblestone_wall", "Cobblestone Wall", "rock", 3, { ...pick(1), shape: "wall" });

// ---- Useful ------------------------------------------------------------------------------------------------------------
add("crafting_table", "Crafting Table", "wood", 3.75, { ...axe, fuel: 15 });
add("furnace", "Furnace", "rock", 5.25, { ...pick(1), turn: "front", glow: [13, 8, 3], fresh: OUT });
add("chest", "Chest", "wood", 3.75, { ...axe, shape: "chest", fuel: 15 });
add("bed", "Bed", "cloth", 0.3, { shape: "bed" });
add("torch", "Torch", "wood", 0.05, { shape: "torch", bucket: "cutout", solid: false, glow: [14, 10, 5] });
add("lantern", "Lantern", "metal", 5.25, { tool: "pickaxe", shape: "lamp", bucket: "cutout", glow: [15, 12, 7] });
add("campfire", "Campfire", "wood", 3, { ...axe, shape: "station", bucket: "cutout", glow: [15, 10, 4], hurts: 1 });
add("powder_keg", "Powder Keg", "wood", 0.3, axe);
add("signal_flag", "Signal Flag", "cloth", 0.3, { shape: "lamp", bucket: "cutout", solid: false });

// ---- Ours: the lamp towers and the Well under the camp -----------------------------------------------------------------
add("waylamp_dark", "Waylamp", "metal", Infinity, { shape: "lamp", bucket: "cutout", drop: null });
add("waylamp_lit", "Waylamp", "metal", Infinity, { shape: "lamp", bucket: "cutout", drop: null, glow: [15, 15, 13] });
add("brazier", "Brazier", "metal", 3, { ...pick(1), shape: "lamp", bucket: "cutout", glow: [15, 11, 5] });

// ---- Liquids -----------------------------------------------------------------------------------------------------------
const liquid: Extra = { shape: "liquid", bucket: "liquid", solid: false, drop: null, yields: true };
add("water", "Water", "liquid", Infinity, liquid);
add("lava", "Lava", "liquid", Infinity, { ...liquid, glow: [15, 8, 2], hurts: 4 });
// The warm ring in the Well. It lifts whoever falls into it and is found nowhere else.
add("glowspring", "Glowspring", "liquid", Infinity, { ...liquid, glow: [3, 11, 10] });
// From the first saved world of 2.0 on, whatever is new goes below this line and nowhere else.
for (const w of WOODS) {
  const n = w[0].toUpperCase() + w.slice(1);
  add(`${w}_fence_gate`, `${n} Fence Gate`, "wood", 3, { ...axe, shape: "gate", fuel: 15 });
  add(`${w}_trapdoor`, `${n} Trapdoor`, "wood", 4.5, { ...axe, shape: "hatch", bucket: "cutout", fuel: 15 });
}
add("stone_slab", "Stone Slab", "rock", 2.25, { ...pick(1), shape: "half", full: "stone" });
add("stone_stairs", "Stone Stairs", "rock", 2.25, { ...pick(1), shape: "stair" });
// Nine pieces in one block, and the block gives the nine back.
add("coal_block", "Block of Coal", "rock", 7.5, { ...pick(1), fuel: 800 });
add("copper_block", "Block of Copper", "metal", 7.5, pick(2));
add("iron_block", "Block of Iron", "metal", 7.5, pick(2));
add("gold_block", "Block of Gold", "metal", 7.5, pick(3));
add("diamond_block", "Block of Diamond", "metal", 7.5, pick(3));
add("jack_o_lantern", "Jack-o'-Lantern", "plant", 1.5, { ...axe, turn: "front", glow: [15, 11, 5] });

add("carrots", "Carrots", "plant", 0.05, {
  ...plant, shape: "crop", stages: 4, drop: "carrot",
  loot: [falls("carrot", 1, 2, 4, { stage: 3, stop: true }), falls("carrot")],
});

export const BLOCKS: readonly BlockDef[] = list;
export const BLOCK: Readonly<Record<string, number>> = Object.fromEntries(list.map((b) => [b.key, b.id]));
export const blockDef = (state: number): BlockDef => BLOCKS[state & 0x3ff] ?? BLOCKS[0];

/** Whether a touch opens and shuts it: a door, a gate, a trapdoor. */
export const swings = (def: BlockDef): boolean => def.shape === "door" || def.shape === "gate" || def.shape === "hatch";
/** Whether a block that could burn is out: a cold furnace, a lamp the Hushling drank, a campfire in the rain. */
export const isOut = (state: BlockState): boolean => (stateVariant(state) & OUT) !== 0;
/** How far a plant with stages has grown, 0 up to `stages` - 1. */
export const stageOf = (state: BlockState): number => stateVariant(state) & 7;
export const isRipe = (state: BlockState): boolean => { const s = blockDef(state).stages; return !!s && stageOf(state) >= s - 1; };

/** One rule for touch, the interaction hint and the room. */
export function canPick(state: BlockState): boolean {
  const b = blockDef(state);
  return b.shape === "crop" ? isRipe(state) : b.id === BLOCK.berry_bush && stageOf(state) >= 2;
}

/** What a plant may stand on. Everything of shape plant, crop, flat or cactus is in here; whatever is not, stands anywhere solid. */
const SOIL = ["grass_block", "dirt", "coarse_dirt", "forest_floor", "snowy_grass", "mud"], SANDS = ["sand", "red_sand"];
const STANDS: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries([...WOODS.map((w) => `${w}_sapling`), "short_grass", "fern", "dandelion", "poppy", "cornflower", "berry_bush"].map((k) => [k, SOIL])),
  red_mushroom: [...SOIL, "stone", "dark_stone", "mossy_cobblestone"], brown_mushroom: [...SOIL, "stone", "dark_stone", "mossy_cobblestone"],
  // Cane also wants water beside the block it stands on, which the rules look for.
  sugar_cane: [...SOIL, ...SANDS, "sugar_cane"], cactus: [...SANDS, "cactus"], dead_bush: [...SANDS, "coarse_dirt", "red_sandstone"],
  wheat: ["farmland"], carrots: ["farmland"], lily_pad: ["water"],
};
/** Whether a plant can stand on the block below it. True for every block that is no plant: what it needs is up to the rules. */
export const standsOn = (state: BlockState, below: BlockState): boolean => STANDS[blockDef(state).key]?.includes(blockDef(below).key) ?? true;

/**
 * What falls when a block is taken out. `kind` and `tier` are of the tool in the hand, or "none" and 0. `roll` gives a number
 * from 0 up to 1 and has to come from the simulation, so that page and room agree. Nothing falls where the tool is too weak.
 */
export function lootOf(state: BlockState, kind: string, tier: number, roll: () => number): { item: string; count: number }[] {
  const def = BLOCKS[stateId(state)] ?? BLOCKS[0], stage = def.stages ? stageOf(state) : 0;
  if (def.tier > 0 && (kind !== def.tool || tier < def.tier)) return [];
  if (!def.loot) return def.drop ? [{ item: def.drop, count: 1 }] : [];
  const out: { item: string; count: number }[] = [];
  for (const l of def.loot) {
    if ((l.by && l.by !== kind) || (l.stage !== undefined && stage < l.stage) || (l.chance < 1 && roll() >= l.chance)) continue;
    const count = l.min === l.max ? l.min : l.min + Math.floor(roll() * (l.max - l.min + 1));
    if (count > 0) out.push({ item: l.item, count });
    if (l.stop) break;
  }
  return out;
}
