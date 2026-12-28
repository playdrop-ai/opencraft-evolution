/**
 * Everything that fits in a pack slot. Item keys are part of the save format: add freely, never rename.
 * Rules only. Icons and held models live in src/art and src/actors.
 *
 * All harm, health and food is counted in points. Two points are one heart, or one piece of food, on the screen.
 */
import { BLOCKS, BLOCK, blockDef, type BlockDef, type Tool } from "./blocks";
import type { BlockState } from "../contract";

export type ToolKind = Exclude<Tool, "none"> | "sword" | "flint_and_steel" | "bow" | "shield" | "grapple" | "glider" | "rod";
/** `mend` gives a heart back every two seconds while it lasts. */
export type BoostKind = "mend";
export type Piece = "helmet" | "chestplate" | "leggings" | "boots";

export interface ToolDef {
  kind: ToolKind;
  /** What it can break: 1 wood and gold, 2 stone, 3 iron, 4 diamond, 0 for tools that are not made in tiers. */
  tier: number;
  /** What its head is made of, for looks and names. */
  made: TierKey | null;
  /** How many times faster than a bare hand it digs what it is made for. */
  dig: number;
  /** Points per strike. For a bow: of an arrow drawn all the way. */
  damage: number;
  /** Seconds between two strikes. */
  pause: number;
  /** Reach of a strike, a shot or a hook, metres. */
  range: number;
  /** Uses before it breaks. One for a block dug, a strike, a shot, a blow caught, or a second of gliding. */
  wear: number;
}
export interface MealDef { /** Points of food. */ food: number; /** How long it keeps hunger away on top, in the same points. */ lasting: number; boost: BoostKind | null; seconds: number }
export interface ArmorDef { piece: Piece; made: ArmorKey; points: number; wear: number }

export interface ItemDef {
  key: string;
  name: string;
  group: "block" | "material" | "tool" | "armor" | "food" | "shot" | "keepsake";
  /** Most of this item that one slot holds. */
  stack: number;
  /** One plain sentence for the item card. */
  note: string;
  /** Block key set down when used on a surface. */
  places?: string;
  /** Liquid a full bucket pours. */
  pours?: string;
  tool?: ToolDef;
  armor?: ArmorDef;
  meal?: MealDef;
  /** Points an arrow adds to those of the bow, and whether it bursts into light. */
  shot?: { damage: number; light: boolean };
  /** Seconds it feeds a furnace. */
  fuel?: number;
  /** What a furnace makes of it. */
  smelts?: string;
  /** What stays behind when it is eaten, poured or burned: a bowl, an empty bucket. */
  leaves?: string;
}

/** Materials of tools. Gold breaks no more than wood does, but quicker than anything, and does not last. */
export const TIERS = ["wood", "stone", "iron", "gold", "diamond"] as const;
export type TierKey = (typeof TIERS)[number];
export const TIER_NAMES: Record<TierKey | "leather", string> = { wood: "Wooden", stone: "Stone", iron: "Iron", gold: "Golden", diamond: "Diamond", leather: "Leather" };
/** What the head of each tier is made of: an item or a tag of recipes.ts. */
export const HEADS: Record<TierKey, string> = { wood: "any_planks", stone: "any_rough_stone", iron: "iron_ingot", gold: "gold_ingot", diamond: "diamond" };
const TIER: Record<TierKey, { tier: number; dig: number; wear: number; /** Added to the damage of the wooden one. */ harm: number }> = {
  wood: { tier: 1, dig: 2, wear: 60, harm: 0 },
  stone: { tier: 2, dig: 4, wear: 132, harm: 1 },
  iron: { tier: 3, dig: 6, wear: 250, harm: 2 },
  gold: { tier: 1, dig: 12, wear: 33, harm: 0 },
  diamond: { tier: 4, dig: 8, wear: 1560, harm: 3 },
};
/** The five kinds that come in every tier, with the points a wooden one strikes for. */
const TIERED = { pickaxe: 2, axe: 3, shovel: 1, hoe: 1, sword: 4 } as const;
export type TieredKind = keyof typeof TIERED;
export const TIERED_KINDS = Object.keys(TIERED) as readonly TieredKind[];
export const TOOL_KINDS: readonly ToolKind[] = [...TIERED_KINDS, "shears", "flint_and_steel", "bow", "shield", "grapple", "glider", "rod"];
const TOOL_NAMES: Record<ToolKind, string> = {
  pickaxe: "Pickaxe", axe: "Axe", shovel: "Shovel", hoe: "Hoe", sword: "Sword", shears: "Shears", flint_and_steel: "Flint and Steel",
  bow: "Bow", shield: "Shield", grapple: "Grapple Line", glider: "Glider", rod: "Fishing Rod",
};
const TOOL_NOTES: Record<ToolKind, string> = {
  pickaxe: "Breaks stone and ore.",
  axe: "Fells trees and takes wood apart.",
  shovel: "Digs earth, sand, gravel and snow quickly.",
  hoe: "Till grass or dirt to plant crops. Break a fern with the hoe to dig up a carrot.",
  sword: "The best thing to hold when something growls.",
  shears: "Takes wool from a sheep without harming it, and cuts leaves, grass and vines whole.",
  flint_and_steel: "Lights a campfire, a lamp that has gone out, or a powder keg.",
  bow: "Hold to draw, let go to shoot. Needs arrows in your pack.",
  shield: "Hold it up in either hand and it stops blows and arrows from the front.",
  grapple: "Hooks a block and reels you to it.",
  rod: "Use over water to cast. Use again when the float dips.",
  glider: "Keep it in your pack. Hold jump while you fall, and it opens.",
};

export const ARMORS = ["leather", "iron", "gold", "diamond"] as const;
export type ArmorKey = (typeof ARMORS)[number];
/** In the order of the armor slots, from the head down. */
export const PIECES: readonly Piece[] = ["helmet", "chestplate", "leggings", "boots"];
export const ARMOR_HEADS: Record<ArmorKey, string> = { leather: "leather", iron: "iron_ingot", gold: "gold_ingot", diamond: "diamond" };
const PIECE_NAMES: Record<Piece, string> = { helmet: "Helmet", chestplate: "Chestplate", leggings: "Leggings", boots: "Boots" };
const POINTS: Record<ArmorKey, readonly [number, number, number, number]> = { leather: [1, 3, 2, 1], iron: [2, 6, 5, 2], gold: [2, 5, 3, 1], diamond: [3, 8, 6, 3] };
/** Blows a piece lasts for: a share for each piece, times what it is made of. */
const PIECE_WEAR = [11, 16, 15, 13] as const, ARMOR_WEAR: Record<ArmorKey, number> = { leather: 5, iron: 15, gold: 7, diamond: 33 };

/** What the long goal needs and the land gives only rarely. On the ground it never wears away, and nothing ever sweeps it up. */
const STORY: ReadonlySet<string> = new Set(["wayspark", "storm_veil", "umbrite"]);
export const isStory = (key: string): boolean => STORY.has(key);

/** Common stack size. Tools, armor, stew and full buckets do not stack. */
export const STACK = 64;
const list: ItemDef[] = [];
const put = (d: ItemDef) => { list.push(d); };

// ---- Blocks ------------------------------------------------------------------------------------------------------------
const BLOCK_NOTES: Partial<Record<string, string>> = {
  crafting_table: "Opens a grid of three by three, for tools, armor and much else.",
  furnace: "Smelts ore, cooks food and makes glass. Works on while you are away.",
  chest: "Holds twenty-seven stacks.",
  bed: "Sleep here through the night. You also wake here if you faint.",
  torch: "Light for a wall or the floor. Monsters stay out of bright places.",
  lantern: "Brighter than a torch. Stands on a block or hangs below one.",
  campfire: "A warm light with smoke that is seen from far away. Do not step into it.",
  powder_keg: "Light it with flint and steel, then run.",
  signal_flag: "Marks a place you want to find again.",
  brazier: "A bowl of fire like those around the old lamp towers.",
  ladder: "Hang it on a wall and climb.",
  vines: "They hang on walls, and you can climb them.",
  hay_bale: "Nine bundles of wheat. Soft enough to land on.",
  thatch: "A roof of cane. Soft enough to land on.",
  glow_crystal: "Shines like honey deep in caves. The heart of a Wayspark.",
  gravel: "Sometimes a piece of flint falls out of it.",
  clay: "Breaks into balls that a furnace turns into brick.",
  obsidian: "The hardest stone. Only a diamond pickaxe gets it out.",
  sugar_cane: "Grows beside water. Makes paper and sugar.",
  cactus: "Grows on sand. Touching it hurts.",
  poppy: "Red. It dyes wool.",
  dandelion: "Yellow. It dyes wool and colors glass.",
  cornflower: "Blue. It dyes wool.",
  pumpkin: "Good in a pie. Over a torch it becomes a lantern.",
  jack_o_lantern: "A pumpkin with a torch in it. As bright as a lantern.",
  coal_block: "Nine pieces of coal. In a furnace it lasts as long as ten.",
  copper_block: "Nine ingots. Lay it in a grid and you have them back.",
  iron_block: "Nine ingots. Lay it in a grid and you have them back.",
  gold_block: "Nine ingots. Lay it in a grid and you have them back.",
  diamond_block: "Nine diamonds. Lay it in a grid and you have them back.",
  red_mushroom: "Goes into a stew, with a brown one.",
  brown_mushroom: "Goes into a stew, with a red one.",
  short_grass: "Seeds of wheat fall out of it when you break it.",
};
const PLAIN = (b: BlockDef): string =>
  b.key.endsWith("_sapling") ? "Plant it in earth and give it room: it grows into a tree."
    : b.key.endsWith("_log") ? "Makes four planks. A furnace turns it into charcoal."
    : b.key.endsWith("_fence_gate") ? "The way through a fence. Animals do not open it."
    : b.key.endsWith("_trapdoor") ? "Shuts a hole or a window. Over a ladder you climb through it."
      : `${b.name}, ready to build with.`;
/** Blocks that nobody carries as such: crops go by their seeds, liquids by their buckets, and the lamp towers stay where they are. */
const NOT_ITEMS = new Set(["air", "bedrock", "farmland", "wheat", "carrots", "berry_bush", "waylamp_dark", "waylamp_lit", "water", "lava", "glowspring"]);
for (const b of BLOCKS) if (!NOT_ITEMS.has(b.key)) {
  put({ key: b.key, name: b.name, group: "block", stack: b.key === "bed" ? 1 : STACK, places: b.key, note: BLOCK_NOTES[b.key] ?? PLAIN(b), ...(b.fuel ? { fuel: b.fuel } : {}), ...(b.smelts ? { smelts: b.smelts } : {}) });
}

// ---- Materials ---------------------------------------------------------------------------------------------------------
const material = (key: string, name: string, note: string, more: Partial<ItemDef> = {}) => put({ key, name, group: "material", stack: STACK, note, ...more });
material("stick", "Stick", "The handle of nearly every tool.", { fuel: 5 });
material("coal", "Coal", "Makes torches. One piece smelts eight things.", { fuel: 80 });
material("charcoal", "Charcoal", "Burned from logs. As good as coal.", { fuel: 80 });
material("raw_iron", "Raw Iron", "Smelt it in a furnace.", { smelts: "iron_ingot" });
material("iron_ingot", "Iron Ingot", "For tools, armor and a bucket.");
material("raw_copper", "Raw Copper", "Smelt it in a furnace.", { smelts: "copper_ingot" });
material("copper_ingot", "Copper Ingot", "Bright, soft metal for lanterns.");
material("raw_gold", "Raw Gold", "Smelt it in a furnace.", { smelts: "gold_ingot" });
material("gold_ingot", "Gold Ingot", "Fine but soft. A Wayspark needs one.");
material("diamond", "Diamond", "Hard enough for the best tools and armor there are.");
material("umbrite", "Umbrite", "A violet stone that stays cold in the hand.");
material("flint", "Flint", "Sharp. Falls out of gravel. Makes arrows and fire.");
material("clay_ball", "Clay Ball", "A furnace turns it into brick.", { smelts: "brick" });
material("brick", "Brick", "Four of them make a block.");
material("leather", "Leather", "From cows and horses. Makes a first armor, and books.");
material("string", "String", "From spiders. Makes a bow, and wool.");
material("feather", "Feather", "From chickens. Keeps an arrow straight.");
material("bone", "Bone", "From skeletons. Wolves love it.");
material("gunpowder", "Gunpowder", "From Emberwisps. Goes into a powder keg.");
material("paper", "Paper", "Pressed from sugar cane.");
material("book", "Book", "Three of them fill a bookshelf.");
material("wheat", "Wheat", "Three make a loaf of bread. Cows and sheep follow it: feed two, and a young one comes.");
material("seeds", "Wheat Seeds", "Sow on farmland. Use ripe wheat to harvest and replant. Chickens follow seeds.", { places: "wheat" });
material("sugar", "Sugar", "Boiled from cane. For pies.");
material("egg", "Egg", "A chicken lays one now and then.", { stack: 16 });
material("bowl", "Bowl", "For a stew.", { fuel: 5 });
material("bucket", "Bucket", "Scoops up water or lava.", { stack: 16 });
material("water_bucket", "Water Bucket", "Pours water. Turns lava into stone.", { stack: 1, pours: "water", leaves: "bucket" });
material("lava_bucket", "Lava Bucket", "Pours lava, or feeds a furnace for a very long time.", { stack: 1, pours: "lava", leaves: "bucket", fuel: 1000 });

// ---- Food --------------------------------------------------------------------------------------------------------------
const food = (key: string, name: string, note: string, points: number, lasting: number, more: Partial<ItemDef> = {}, boost: BoostKind | null = null, seconds = 0) =>
  put({ key, name, group: "food", stack: STACK, note, meal: { food: points, lasting, boost, seconds }, ...more });
food("apple", "Apple", "Falls from oak leaves now and then. Pigs and horses love it.", 4, 2);
food("bread", "Bread", "Three wheat in a row.", 5, 6);
for (const [key, name, raw, done, lasting] of [["beef", "Beef", 3, 8, 12], ["pork", "Pork", 3, 8, 12], ["mutton", "Mutton", 2, 6, 9], ["chicken", "Chicken", 2, 6, 7]] as const) {
  food(`raw_${key}`, `Raw ${name}`, "Better after a while in the furnace.", raw, 1, { smelts: `cooked_${key}` });
  food(`cooked_${key}`, `Cooked ${name}`, "Hot, and it keeps you going for long.", done, lasting);
}
food("berries", "Berries", "Eat them, or plant them in earth to grow a bush.", 2, 1, { places: "berry_bush" });
food("mushroom_stew", "Mushroom Stew", "A red mushroom, a brown one and a bowl.", 6, 7, { stack: 1, leaves: "bowl" });
food("pumpkin_pie", "Pumpkin Pie", "Pumpkin, sugar and an egg.", 8, 5);
food("golden_apple", "Golden Apple", "Heals you quickly, even when you are full.", 4, 10, {}, "mend", 10);

// ---- Shot and keepsakes ------------------------------------------------------------------------------------------------
put({ key: "arrow", name: "Arrow", group: "shot", stack: STACK, note: "For a bow. Those that miss can be picked up again.", shot: { damage: 0, light: false } });
put({ key: "glow_arrow", name: "Glow Arrow", group: "shot", stack: STACK, note: "Bursts into light, and lights a brazier from afar. Hushlings cannot stand it.", shot: { damage: 1, light: true } });
put({ key: "wayspark", name: "Wayspark", group: "keepsake", stack: 16, note: "Set it in a dark Waylamp to wake its four braziers." });
put({ key: "storm_veil", name: "Storm Veil", group: "keepsake", stack: 1, note: "Keep it in your pack: your glider sinks half as fast." });

// ---- Tools -------------------------------------------------------------------------------------------------------------
const tool = (key: string, name: string, kind: ToolKind, def: Partial<ToolDef> & { wear: number }, more: Partial<ItemDef> = {}) =>
  put({ key, name, group: "tool", stack: 1, note: TOOL_NOTES[kind], tool: { kind, tier: 0, made: null, dig: 1, damage: 1, pause: 0.4, range: 3.2, ...def }, ...more });
for (const made of TIERS) {
  const { tier, dig, wear, harm } = TIER[made];
  for (const kind of TIERED_KINDS) {
    tool(`${made}_${kind}`, `${TIER_NAMES[made]} ${TOOL_NAMES[kind]}`, kind,
      { tier, made, dig: kind === "sword" ? 1 : dig, damage: TIERED[kind] + (kind === "hoe" ? 0 : harm), pause: kind === "axe" ? 0.6 : 0.4, wear }, made === "wood" ? { fuel: 10 } : {});
  }
}
tool("shears", TOOL_NAMES.shears, "shears", { dig: 12, wear: 238 });
tool("flint_and_steel", TOOL_NAMES.flint_and_steel, "flint_and_steel", { wear: 64 });
tool("bow", TOOL_NAMES.bow, "bow", { damage: 7, pause: 0.3, range: 48, wear: 384 }, { fuel: 15 });
tool("shield", TOOL_NAMES.shield, "shield", { wear: 336 });
tool("grapple", TOOL_NAMES.grapple, "grapple", { range: 24, wear: 250 });
tool("glider", TOOL_NAMES.glider, "glider", { wear: 600 });

// ---- Armor -------------------------------------------------------------------------------------------------------------
for (const made of ARMORS) PIECES.forEach((piece, i) => {
  put({
    key: `${made}_${piece}`, name: `${TIER_NAMES[made]} ${PIECE_NAMES[piece]}`, group: "armor", stack: 1, note: `Softens blows by ${POINTS[made][i] * 4} in a hundred.`,
    armor: { piece, made, points: POINTS[made][i], wear: PIECE_WEAR[i] * ARMOR_WEAR[made] },
  });
});

// Append new keys so older pack and recipe indexes retain their meaning.
tool("fishing_rod", TOOL_NAMES.rod, "rod", { range: 14, wear: 96 });
food("raw_trout", "River Trout", "Caught with a fishing rod. Cook it in a furnace.", 2, 1, { smelts: "cooked_trout" });
food("cooked_trout", "Grilled Trout", "A hot meal from the river.", 6, 7);
food("carrot", "Carrot", "Hoe a fern to find one. Plant, roast or feed a pig. Use ripe carrots to pick and replant.", 3, 2, { places: "carrots", smelts: "roast_carrot" });
food("roast_carrot", "Roast Carrot", "Roasted until sweet in a furnace.", 5, 5);

export const ITEMS: readonly ItemDef[] = list;
export const ITEM: Readonly<Record<string, ItemDef>> = Object.fromEntries(list.map((d) => [d.key, d]));
export const itemDef = (key: string): ItemDef | undefined => (Object.hasOwn(ITEM, key) ? ITEM[key] : undefined);
/** Block id an item sets down, or 0. Ask this and never BLOCK[item]: the item "wheat" is a sheaf, the block "wheat" is the crop. */
export const placedBlock = (key: string): number => BLOCK[ITEM[key]?.places ?? "air"] ?? 0;

/** Strike of a bare hand, or of anything that is no tool. */
export const FIST: ToolDef = { kind: "sword", tier: 0, made: null, dig: 1, damage: 1, pause: 0.4, range: 3.2, wear: Infinity };
/** How much slower a block gives way to a hand or tool that gets nothing out of it. */
const BLUNT = 0.3;
/** Some tools are quick with one thing and only of use for another: shears go through leaves at once and take their time with wool, a blade parts leaves. */
const paceOf = (family: string, held: ToolDef, fits: boolean): number =>
  held.kind === "shears" && family === "cloth" ? Math.min(5, held.dig) : fits ? held.dig : held.kind === "sword" && held.made && family === "leaf" ? 1.5 : 1;
/** Seconds to dig a block, and whether it leaves anything. */
export function digSeconds(state: BlockState, held?: ToolDef): { time: number; yields: boolean } {
  const def = blockDef(state), fits = !!held && held.kind === def.tool, yields = def.tier === 0 || (fits && held.tier >= def.tier);
  return { time: Math.max(0.05, def.toughness / ((held ? paceOf(def.family, held, fits) : 1) * (yields ? 1 : BLUNT))), yields };
}

/** Points of armor somebody wears, from the keys in their four armor slots. */
export const armorPoints = (worn: readonly (string | null | undefined)[]): number => worn.reduce((n, k) => n + (k ? ITEM[k]?.armor?.points ?? 0 : 0), 0);
/** What armor leaves of a blow. Each point takes a twenty-fifth, all of them together four fifths at the most. Falls, hunger, water and fire ask nobody's armor. */
export const softened = (harm: number, points: number): number => harm * (1 - Math.min(20, Math.max(0, points)) / 25);

/** The spark an Emberwisp throws: drawn through the drop list while it flies, never in a pack. */
export const EMBER_SPARK = "ember_spark";
