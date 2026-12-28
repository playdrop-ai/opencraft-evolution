/** Patterns and the matcher that page and room server share, the furnace, and whether everything can be earned from bare hands. */
import { describe, expect, it } from "vitest";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { CREATURES, CREATURE_KINDS } from "../src/content/creatures";
import { ITEM, ITEMS } from "../src/content/items";
import { RECIPE, RECIPES, SMELTS, TAGS, accepts, fuelOf, keysOf, layOut, matchGrid, recipesUsing, smeltOf, timesPossible, turnsUp, waysTo, type Recipe } from "../src/content/recipes";

/** Rows of words, "." for an empty cell. */
const grid = (...rows: string[]) => rows.flatMap((r) => r.trim().split(/\s+/).map((w) => (w === "." ? null : w)));
const makes = (width: number, ...rows: string[]) => matchGrid(grid(...rows), width)?.id ?? null;
const plenty = () => 64;
const first = (r: Recipe) => r.cells.map((c) => (c ? accepts(c)[0] : null));

describe("the crafting grid", () => {
  it("makes the first evening the way everybody lays it out", () => {
    expect(makes(2, "oak_log .", ". .")).toBe("oak_planks"); expect(makes(2, "oak_planks .", "birch_planks .")).toBe("stick"); expect(makes(2, "oak_planks oak_planks", "oak_planks spruce_planks")).toBe("crafting_table");
    expect(makes(2, ". coal", ". stick")).toBe("torch"); expect(makes(2, ". charcoal", ". stick")).toBe("torch"); expect(makes(2, "stick .", "coal .")).toBeNull();
    expect(makes(3, "oak_planks oak_planks oak_planks", ". stick .", ". stick .")).toBe("wood_pickaxe"); expect(makes(3, "cobblestone cobblestone cobblestone", ". stick .", ". stick .")).toBe("stone_pickaxe");
    const ring = (k: string) => makes(3, `${k} ${k} ${k}`, `${k} . ${k}`, `${k} ${k} ${k}`); expect(ring("cobblestone")).toBe("furnace"); expect(ring("oak_planks")).toBe("chest");
    expect(makes(3, "white_wool red_wool white_wool", "oak_planks oak_planks oak_planks", ". . .")).toBe("bed");
  });
  it("finds a pattern anywhere in the grid and mirrored, but never turned or with something beside it", () => {
    for (const rows of [["iron_ingot iron_ingot .", "iron_ingot stick .", ". stick ."], [". iron_ingot iron_ingot", ". stick iron_ingot", ". stick ."], [". iron_ingot iron_ingot", ". iron_ingot stick", ". . stick"]]) expect(makes(3, ...rows)).toBe("iron_axe");
    for (let x = 0; x < 3; x++) expect(matchGrid([0, 1, 2].flatMap((y) => [0, 1, 2].map((c) => (c === x ? (y < 2 ? "diamond" : "stick") : null))), 3)?.id).toBe("diamond_sword");
    expect(makes(3, "stick diamond diamond", ". . .", ". . .")).toBeNull(); expect(makes(3, "diamond . .", "diamond . .", "stick . dirt")).toBeNull();
    expect(makes(2, ". iron_ingot", "iron_ingot .")).toBe("shears"); expect(makes(2, "iron_ingot .", ". iron_ingot")).toBe("shears");
    expect(matchGrid(new Array(9).fill(null), 3)).toBeNull(); expect(makes(2, "dirt dirt", "dirt dirt")).toBeNull();
  });
  it("takes shapeless things in any order and place", () => {
    for (const order of [["red_mushroom", "brown_mushroom", "bowl"], ["bowl", "red_mushroom", "brown_mushroom"], ["brown_mushroom", "bowl", "red_mushroom"]]) { expect(matchGrid([...order, null], 2)?.id).toBe("mushroom_stew"); expect(matchGrid([order[0], null, null, null, order[1], null, null, null, order[2]], 3)?.id).toBe("mushroom_stew"); }
    expect(makes(2, "bowl bowl", "red_mushroom brown_mushroom")).toBeNull();
  });
  it("recognises every recipe laid out from the book, with every member of its tags, and mirrored", () => {
    for (const r of RECIPES) {
      const most = Math.max(...r.needs.map((n) => accepts(n.item).length));
      for (let k = 0; k < most; k++) {
        const cells = r.cells.map((c) => (c ? accepts(c)[k % accepts(c).length] : null)); expect(matchGrid(cells, r.width)?.id, `${r.id} ${k}`).toBe(r.id);
        const turned = cells.map((_, i) => cells[i - (i % r.width) + r.width - 1 - (i % r.width)]); expect(matchGrid(turned, r.width)?.id, `${r.id} mirrored`).toBe(r.id);
      }
      expect(r.station, r.id).toBe(r.width <= 2 && r.height <= 2 ? "hands" : "crafting_table"); expect(r.width * r.height, r.id).toBe(r.cells.length); expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(3);
    }
  });
});

describe("laying out", () => {
  it("fills the grid from a pack so that the grid makes it, wherever it fits", () => {
    for (const r of RECIPES) for (const width of [2, 3]) {
      const cells = layOut(r, width, plenty);
      if (r.station === "crafting_table" && width === 2) expect(cells, r.id).toBeNull(); else { expect(cells, r.id).toHaveLength(width * width); expect(matchGrid(cells!, width)?.id).toBe(r.id); }
    }
  });
  it("uses one kind of wood where that is enough, and mixes where it has to", () => {
    const pack = (have: Record<string, number>) => (k: string) => have[k] ?? 0, kinds = (c: (string | null)[] | null) => [...new Set(c?.filter(Boolean))].sort();
    expect(kinds(layOut(RECIPE.crafting_table, 2, pack({ oak_planks: 3, birch_planks: 4 })))).toEqual(["birch_planks"]); expect(kinds(layOut(RECIPE.crafting_table, 2, pack({ oak_planks: 3, birch_planks: 1 })))).toEqual(["birch_planks", "oak_planks"]);
    expect(layOut(RECIPE.crafting_table, 2, pack({ oak_planks: 3 }))).toBeNull(); expect(layOut(RECIPE.furnace, 2, plenty)).toBeNull();
  });
  it("counts how often it can be made", () => {
    const pack = (have: Record<string, number>) => (k: string) => have[k] ?? 0;
    expect(timesPossible(RECIPE.torch, 2, pack({ coal: 5, stick: 3 }))).toBe(3); expect(timesPossible(RECIPE.crafting_table, 2, pack({ oak_planks: 9 }))).toBe(2); expect(timesPossible(RECIPE.torch, 2, pack({ coal: 5 }))).toBe(0); expect(timesPossible(RECIPE.stick, 2, pack({ oak_planks: 200 }), 8)).toBe(8);
  });
});

describe("the furnace", () => {
  it("smelts ore, sand, clay, logs and meat", () => {
    for (const [a, b] of [["raw_iron", "iron_ingot"], ["iron_ore", "iron_ingot"], ["raw_gold", "gold_ingot"], ["raw_copper", "copper_ingot"], ["sand", "glass"], ["cobblestone", "stone"], ["clay_ball", "brick"], ["birch_log", "charcoal"], ["raw_beef", "cooked_beef"]]) expect(smeltOf(a)?.gives, a).toBe(b);
    expect(smeltOf("dirt")).toBeNull(); expect(new Set(SMELTS.map((s) => s.takes)).size).toBe(SMELTS.length);
  });
  it("burns what burns: eight things on a piece of coal, a hundred on a bucket of lava", () => {
    expect(fuelOf("coal") / smeltOf("raw_iron")!.seconds).toBe(8); expect(fuelOf("lava_bucket") / smeltOf("raw_iron")!.seconds).toBe(100); expect(fuelOf("oak_planks")).toBeGreaterThan(0); expect(fuelOf("stone")).toBe(0); expect(fuelOf("toString")).toBe(0);
    for (const k of TAGS.any_fuel.items) expect(fuelOf(k), k).toBeGreaterThan(0);
  });
});

describe("the recipe book", () => {
  it("names only real items and tags", () => {
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    for (const t of Object.values(TAGS)) for (const i of t.items) expect(ITEM[i], i).toBeDefined();
    for (const r of RECIPES) {
      expect(ITEM[r.gives.item], r.id).toBeDefined(); expect(r.gives.count, r.id).toBeLessThanOrEqual(ITEM[r.gives.item].stack); expect(first(r).filter(Boolean).length).toBe(r.needs.reduce((n, x) => n + x.count, 0));
      for (const n of r.needs) { expect(n.count, r.id).toBeGreaterThan(0); if (n.item.startsWith("any_")) expect(TAGS[n.item], n.item).toBeDefined(); else expect(ITEM[n.item], `${r.id}: ${n.item}`).toBeDefined(); }
    }
  });
  it("opens with the thing that names a recipe, and the big grid after the first table", () => {
    const seen = new Set(["oak_log"]), shown = () => RECIPES.filter((r) => turnsUp(r, seen)).map((r) => r.id); expect(shown()).toEqual(["oak_planks"]);
    seen.add("oak_planks"); expect(shown().sort()).toEqual(["crafting_table", "oak_planks", "stick"]);
    seen.add("crafting_table"); expect(shown()).toContain("wood_pickaxe"); expect(shown()).not.toContain("iron_pickaxe"); expect(keysOf(RECIPE.bed)).toContain("white_wool");
  });
  it("knows two ways to a lantern", () => { expect(waysTo("lantern").map((r) => r.id)).toEqual(["lantern", "lantern_iron"]); expect(recipesUsing("copper_ingot").map((r) => r.id)).toEqual(["copper_block", "lantern"]); });
  it("can be made from bare hands to the last page", () => {
    // What a world holds before anybody has built in it.
    const wild = BLOCKS.filter((b) => ["earth", "sand", "seam", "leaf", "plant"].includes(b.family) || /_log$|^(stone|granite|diorite|andesite|limestone|dark_stone|sandstone|red_sandstone|obsidian|mossy_cobblestone|glow_crystal)$/.test(b.key));
    const have = new Set<string>(), made = new Set<string>();
    for (let grew = true; grew;) {
      const before = have.size + made.size, tier = (kind: string) => Math.max(-1, ...[...have].map((k) => ITEM[k]?.tool).filter((t) => t?.kind === kind).map((t) => t!.tier));
      for (const b of wild) if (b.tier === 0 || tier(b.tool) >= b.tier) for (const l of b.loot ?? (b.drop ? [{ item: b.drop, by: undefined }] : [])) if (!l.by || tier(l.by) >= 0) have.add(l.item);
      if (have.has("fishing_rod")) have.add("raw_trout");
      if (have.has("bucket")) { have.add("water_bucket"); have.add("lava_bucket"); }
      for (const k of CREATURE_KINDS) { const c = CREATURES[k]; if (k === "dimming" ? have.has("wayspark") && have.has("umbrite") : !c.hostile || have.has("wood_sword")) for (const [i] of c.leaves) have.add(i); if (c.lays) have.add(c.lays.item); }
      for (const r of RECIPES) if ((r.station === "hands" || have.has(r.station)) && r.needs.every((n) => accepts(n.item).some((i) => have.has(i)))) { made.add(r.id); have.add(r.gives.item); }
      if (have.has("furnace")) for (const s of SMELTS) if (have.has(s.takes)) have.add(s.gives);
      grew = have.size + made.size > before;
    }
    expect(RECIPES.filter((r) => !made.has(r.id)).map((r) => r.id)).toEqual([]);
    // Creative alone hands out what breaks into something else when it is dug, and the braziers of the towers.
    expect(ITEMS.filter((i) => !have.has(i.key)).map((i) => i.key).sort()).toEqual(["brazier", "coal_ore", "copper_ore", "diamond_ore", "forest_floor", "gold_ore", "grass_block", "ice", "iron_ore", "snowy_grass", "umbrite_ore"].sort());
  });
  it("has a use for every material", () => {
    // Umbrite wakes the deep lamp, and a bone wins a wolf.
    for (const i of ITEMS) if (i.group === "material" && !["umbrite", "bone"].includes(i.key)) expect(recipesUsing(i.key).length + (i.places || i.pours || i.smelts || i.fuel ? 1 : 0) + ITEMS.filter((x) => x.leaves === i.key).length, i.key).toBeGreaterThan(0);
    expect(BLOCK.brazier).toBeGreaterThan(0);
  });
});
