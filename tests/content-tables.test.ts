/** The tables of blocks, items and creatures: whole, in step with each other, and with the order of hardness people expect. */
import { describe, expect, it } from "vitest";
import { ACTIONS, REGIONS, makeState } from "../src/contract";
import { BLOCK, BLOCKS, WOODS, blockDef, isOut, isRipe, lootOf, standsOn } from "../src/content/blocks";
import { CREATURES, CREATURE_KINDS } from "../src/content/creatures";
import { ARMORS, FIST, ITEM, ITEMS, PIECES, TIERS, TOOL_KINDS, armorPoints, digSeconds, itemDef, placedBlock, softened } from "../src/content/items";
import { itemName, itemNote, creatureName, regionName, setLanguage } from "../src/ui/text";
import { en } from "../src/ui/text/en";
import { fr, frCreatures, frItems } from "../src/ui/text/fr";

const tool = (key: string) => ITEM[key].tool!;
const time = (block: string, held?: string) => digSeconds(BLOCK[block], held ? tool(held) : undefined);
const always = () => 0, never = () => 0.9999;
const loot = (key: string, kind = "none", tier = 0, roll = never, variant = 0) => Object.fromEntries(lootOf(makeState(BLOCK[key], variant), kind, tier, roll).map((l) => [l.item, l.count]));

describe("blocks", () => {
  it("count from 0, fit into the ten bits of a state, and have keys of their own", () => {
    BLOCKS.forEach((b, i) => expect(b.id).toBe(i)); expect(BLOCKS[0].key).toBe("air"); expect(BLOCKS.length).toBeLessThan(1024);
    expect(new Set(BLOCKS.map((b) => b.key)).size).toBe(BLOCKS.length);
  });
  it("hold everything the plan of 2.0 asks for", () => {
    const wanted = `grass_block dirt coarse_dirt forest_floor snowy_grass snow_block snow_layer ice sand red_sand gravel clay farmland mud stone cobblestone mossy_cobblestone granite diorite andesite limestone
      dark_stone sandstone red_sandstone obsidian bedrock coal_ore iron_ore copper_ore gold_ore diamond_ore umbrite_ore glow_crystal short_grass fern dandelion poppy cornflower red_mushroom brown_mushroom sugar_cane dead_bush
      cactus wheat pumpkin berry_bush lily_pad vines stone_bricks mossy_stone_bricks bricks glass glass_pane amber_glass iron_bars white_wool red_wool yellow_wool green_wool blue_wool bookshelf hay_bale thatch ladder
      cobblestone_slab cobblestone_stairs stone_brick_slab stone_brick_stairs brick_slab brick_stairs sandstone_slab sandstone_stairs cobblestone_wall crafting_table furnace chest bed torch lantern campfire powder_keg signal_flag
      waylamp_dark waylamp_lit water lava stone_slab stone_stairs coal_block copper_block iron_block gold_block diamond_block jack_o_lantern`.split(/\s+/).concat(WOODS.flatMap((w) => ["log", "leaves", "planks", "slab", "stairs", "fence", "door", "sapling", "fence_gate", "trapdoor"].map((k) => `${w}_${k}`)));
    expect(wanted.filter((k) => !BLOCK[k])).toEqual([]);
  });
  it("name only real items and blocks in what they leave, smelt to and join to", () => {
    for (const b of BLOCKS) {
      for (const i of [b.drop, b.smelts, ...(b.loot ?? []).map((l) => l.item)]) if (i) expect(ITEM[i], `${b.key}: ${i}`).toBeDefined();
      if (b.full) expect(blockDef(BLOCK[b.full]).shape, b.key).toBe("cube");
      expect(b.toughness, b.key).toBeGreaterThanOrEqual(0); for (const g of b.glow) expect(g).toBeLessThanOrEqual(15);
      if (b.tier > 0) expect(b.tool, b.key).not.toBe("none");
      if (b.stages) expect(b.stages).toBeLessThanOrEqual(8);
      if (b.shape === "half") expect(b.full, b.key).toBeDefined();
    }
  });
  it("keep the order of hardness everybody knows", () => {
    // Earth and sand by hand at once, wood by hand slowly.
    expect(time("dirt").time).toBeLessThan(1); expect(time("sand").time).toBeLessThan(1); expect(time("oak_log")).toEqual({ time: 3, yields: true });
    // Stone by hand takes long and leaves nothing.
    expect(time("stone").yields).toBe(false); expect(time("stone").time).toBeGreaterThan(7); expect(time("stone", "wood_pickaxe").yields).toBe(true); expect(time("stone", "wood_axe").yields).toBe(false);
    const needs = (block: string) => TIERS.filter((t) => time(block, `${t}_pickaxe`).yields);
    expect(needs("coal_ore")).toEqual(["wood", "stone", "iron", "gold", "diamond"]); expect(needs("iron_ore")).toEqual(["stone", "iron", "diamond"]);
    for (const b of ["gold_ore", "diamond_ore"]) expect(needs(b), b).toEqual(["iron", "diamond"]);
    for (const b of ["obsidian", "umbrite_ore"]) expect(needs(b), b).toEqual(["diamond"]);
    expect(time("bedrock", "diamond_pickaxe").time).toBe(Infinity); expect(digSeconds(BLOCK.dirt, FIST)).toEqual(time("dirt"));
  });
  it("take as long as a veteran's hands expect", () => {
    for (const [block, tool, seconds] of [["lantern", "stone_pickaxe", 1.3], ["oak_door", undefined, 4.5], ["white_wool", undefined, 1.2], ["white_wool", "shears", 0.24], ["oak_leaves", "iron_sword", 0.2], ["oak_leaves", undefined, 0.3], ["snow_block", undefined, 1], ["snow_block", "wood_shovel", 0.15]] as const)
      expect(time(block, tool).time, `${block} with ${tool ?? "a hand"}`).toBeCloseTo(seconds, 1);
    // A hand is no blade.
    expect(digSeconds(BLOCK.oak_leaves, FIST).time).toBeCloseTo(0.3, 5);
  });
  it("dig faster with every better tool, and gold is the quickest", () => {
    const t = (["wood", "stone", "iron", "diamond", "gold"] as const).map((k) => time("stone", `${k}_pickaxe`).time);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThan(t[i - 1]);
    expect(time("oak_log", "iron_axe").time).toBeLessThan(0.6); expect(time("dirt", "wood_shovel").time).toBeLessThan(0.5); expect(time("oak_leaves", "shears").time).toBeLessThan(0.1);
  });
});

describe("what falls", () => {
  it("follows the tool", () => {
    expect(loot("stone")).toEqual({}); expect(loot("stone", "pickaxe", 1)).toEqual({ cobblestone: 1 }); expect(loot("diamond_ore", "pickaxe", 2)).toEqual({}); expect(loot("diamond_ore", "pickaxe", 3)).toEqual({ diamond: 1 });
    expect(loot("grass_block")).toEqual({ dirt: 1 }); expect(loot("glass")).toEqual({}); expect(loot("oak_planks")).toEqual({ oak_planks: 1 }); expect(loot("clay")).toEqual({ clay_ball: 4 });
  });
  it("rolls for flint, seeds and saplings", () => {
    expect(loot("gravel")).toEqual({ gravel: 1 }); expect(loot("gravel", "none", 0, always)).toEqual({ flint: 1 });
    expect(loot("short_grass")).toEqual({}); expect(loot("short_grass", "none", 0, always)).toEqual({ seeds: 1 }); expect(loot("short_grass", "shears")).toEqual({ short_grass: 1 });
    expect(loot("oak_leaves")).toEqual({}); expect(loot("oak_leaves", "none", 0, always)).toEqual({ oak_sapling: 1, stick: 1, apple: 1 }); expect(loot("oak_leaves", "shears", 0, always)).toEqual({ oak_leaves: 1 });
  });
  it("waits for a crop to be ripe", () => {
    expect(loot("wheat", "none", 0, never, 3)).toEqual({ seeds: 1 }); expect(loot("wheat", "none", 0, never, 7)).toEqual({ wheat: 1, seeds: 3 }); expect(loot("berry_bush", "none", 0, always, 3)).toEqual({ berries: 2 });
    expect(isRipe(makeState(BLOCK.wheat, 6))).toBe(false); expect(isRipe(makeState(BLOCK.wheat, 7))).toBe(true); expect(isRipe(makeState(BLOCK.berry_bush, 3))).toBe(true); expect(isRipe(BLOCK.dirt)).toBe(false);
  });
  it("starts a furnace cold and a torch lit", () => {
    expect(isOut(makeState(BLOCK.furnace, blockDef(BLOCK.furnace).fresh ?? 0))).toBe(true); expect(isOut(makeState(BLOCK.torch, blockDef(BLOCK.torch).fresh ?? 0))).toBe(false);
  });
  it("lets plants stand only where they grow", () => {
    expect(standsOn(BLOCK.poppy, BLOCK.grass_block)).toBe(true); expect(standsOn(BLOCK.poppy, BLOCK.stone)).toBe(false); expect(standsOn(BLOCK.cactus, BLOCK.sand)).toBe(true); expect(standsOn(BLOCK.cactus, BLOCK.cactus)).toBe(true);
    expect(standsOn(BLOCK.wheat, BLOCK.dirt)).toBe(false); expect(standsOn(BLOCK.wheat, BLOCK.farmland)).toBe(true); expect(standsOn(BLOCK.lily_pad, BLOCK.water)).toBe(true); expect(standsOn(BLOCK.chest, BLOCK.water)).toBe(true);
    for (const b of BLOCKS) if (["plant", "crop", "flat"].includes(b.shape)) expect(standsOn(b.id, BLOCK.air), b.key).toBe(false);
  });
});

describe("items", () => {
  it("have keys of their own and set down real blocks", () => {
    expect(new Set(ITEMS.map((i) => i.key)).size).toBe(ITEMS.length); for (const i of ITEMS) if (i.places) expect(BLOCK[i.places], i.key).toBeGreaterThan(0);
    for (const i of ITEMS) for (const k of [i.leaves, i.smelts]) if (k) expect(ITEM[k], `${i.key}: ${k}`).toBeDefined();
    // The sheaf and the crop share a key, so what an item sets down is asked of the item.
    expect(placedBlock("wheat")).toBe(0); expect(placedBlock("seeds")).toBe(BLOCK.wheat); expect(placedBlock("berries")).toBe(BLOCK.berry_bush); expect(itemDef("constructor")).toBeUndefined();
  });
  it("hold everything the plan asks for", () => {
    const wanted = `stick coal charcoal raw_iron iron_ingot raw_copper copper_ingot raw_gold gold_ingot diamond umbrite flint clay_ball brick leather string feather bone gunpowder white_wool paper book wheat seeds sugar egg arrow bucket water_bucket
      lava_bucket bowl apple bread raw_beef cooked_beef raw_pork cooked_pork raw_mutton cooked_mutton raw_chicken cooked_chicken berries mushroom_stew pumpkin_pie golden_apple shears flint_and_steel bow shield grapple glider`.split(/\s+/)
      .concat(TIERS.flatMap((t) => ["pickaxe", "axe", "shovel", "hoe", "sword"].map((k) => `${t}_${k}`)), ARMORS.flatMap((a) => PIECES.map((p) => `${a}_${p}`)));
    expect(wanted.filter((k) => !ITEM[k])).toEqual([]); expect(new Set(ITEMS.flatMap((i) => (i.tool ? [i.tool.kind] : [])))).toEqual(new Set(TOOL_KINDS));
  });
  it("stack to 64, eggs and empty buckets to 16, tools and armor not at all", () => {
    for (const i of ITEMS) if (i.tool || i.armor) expect(i.stack, i.key).toBe(1);
    for (const [k, n] of [["dirt", 64], ["bread", 64], ["egg", 16], ["bucket", 16], ["water_bucket", 1], ["bed", 1]] as const) expect(ITEM[k].stack, k).toBe(n);
  });
  it("wear out later the better they are, but for gold", () => {
    const wear = (k: string) => (["wood", "stone", "iron", "diamond"] as const).map((t) => tool(`${t}_${k}`).wear);
    for (const k of ["pickaxe", "sword"]) expect([...wear(k)].sort((a, b) => a - b)).toEqual(wear(k)); expect(tool("gold_pickaxe").wear).toBeLessThan(tool("wood_pickaxe").wear);
    for (const i of ITEMS) if (i.tool ?? i.armor) expect((i.tool ?? i.armor)!.wear, i.key).toBeGreaterThan(0);
  });
  it("soften blows with armor, never all of one", () => {
    const suit = (a: string) => armorPoints(PIECES.map((p) => `${a}_${p}`));
    expect(ARMORS.map(suit)).toEqual([7, 15, 11, 20]); expect(armorPoints([null, undefined, "dirt", "iron_boots"])).toBe(2);
    expect(softened(10, 0)).toBe(10); expect(softened(10, suit("iron"))).toBeCloseTo(4); expect(softened(10, 99)).toBeCloseTo(2);
  });
  it("feed: cooked is better than raw", () => { for (const m of ["beef", "pork", "mutton", "chicken"]) expect(ITEM[`cooked_${m}`].meal!.food).toBeGreaterThan(ITEM[`raw_${m}`].meal!.food * 2 - 1); });
});

describe("creatures", () => {
  it("name only real items, blocks and regions", () => {
    expect(CREATURE_KINDS).toHaveLength(13);
    for (const k of CREATURE_KINDS) {
      const c = CREATURES[k]; for (const i of [c.likes, c.shear?.item, c.lays?.item, ...c.leaves.map((l) => l[0])]) if (i) expect(ITEM[i], `${k}: ${i}`).toBeDefined();
      for (const g of c.spawn.ground) expect(BLOCK[g], `${k}: ${g}`).toBeDefined(); for (const r of c.spawn.regions ?? []) expect(REGIONS).toContain(r);
      expect(c.health).toBeGreaterThan(0); expect(c.run).toBeGreaterThan(c.walk); if (c.hostile) expect(c.harm, k).toBeGreaterThan(0);
    }
  });
  it("burn at sunrise only where they should", () => { expect(CREATURE_KINDS.filter((k) => CREATURES[k].burns)).toEqual(["zombie", "skeleton"]); expect(CREATURE_KINDS.filter((k) => CREATURES[k].climbs)).toEqual(["spider"]); });
});

describe("names", () => {
  it("are different from each other in both languages, and every item has its own note", () => {
    for (const l of ["en", "fr"] as const) {
      setLanguage(l); const names = ITEMS.map((i) => itemName(i.key)); expect(names.filter((n, i) => names.indexOf(n) !== i), l).toEqual([]);
      for (const i of ITEMS) expect(itemNote(i.key).length, `${l} ${i.key}`).toBeGreaterThan(8);
    }
    setLanguage("en");
  });
  it("exist in French for every block, item, creature and region", () => {
    for (const b of BLOCKS) if (b.id) expect(frItems[b.key], b.key).toBeTruthy();
    for (const i of ITEMS) if (!i.tool?.made && !i.armor) expect(frItems[i.key], i.key).toBeTruthy();
    for (const key of Object.keys(frItems)) expect(ITEM[key] ?? BLOCK[key], key).toBeDefined();
    expect(Object.keys(frCreatures).sort()).toEqual([...CREATURE_KINDS].sort()); expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    setLanguage("fr"); expect(itemName("diamond_pickaxe")).toBe("Pioche en diamant"); expect(itemName("leather_boots")).toBe("Bottes en cuir"); expect(itemNote("iron_helmet")).toContain("8"); expect(creatureName("cow")).toBe("Vache");
    for (const r of REGIONS) expect(regionName(r).toLowerCase()).not.toBe(r.replace(/_/g, " ")); setLanguage("en"); for (const r of REGIONS) expect(regionName(r)).toMatch(/^[A-Z]/);
    expect(new Set(ACTIONS).size).toBe(ACTIONS.length);
  });
});
