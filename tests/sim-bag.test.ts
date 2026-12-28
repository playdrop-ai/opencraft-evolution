/** The pack, the grid, the book, chests and furnaces: nothing is ever lost or doubled, whatever is asked for. */
import { describe, expect, it } from "vitest";
import { CHEST, FURNACE, SLOT, type Command } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { ITEMS, itemDef } from "../src/content/items";
import { RECIPES, TAGS, fitsGrid, fuelOf, smeltOf } from "../src/content/recipes";
import { Rng } from "../src/sim/num";
import { bagCommand } from "../src/sim/bag";
import { limitOf } from "../src/sim/inventory";
import { createFurnace, tendFurnace } from "../src/sim/furnace";
import type { Sim } from "../src/sim";
import { FLOOR, FakeWorld, give, have, lying, order, quietSim, run, seconds, use } from "./sim-fake-world";

const move = (from: number, to: number, count = 64): Command => ({ type: "moveStack", from, to, count });
const at = (sim: Sim, slot: number) => (slot >= SLOT.box ? sim.openBox()?.[slot - SLOT.box] : sim.player.slots[slot]) ?? null;
function withBox(key: "chest" | "furnace" | "crafting_table") {
  const w = new FakeWorld(), sim = quietSim(w);
  give(sim, 0, key); use(sim, 0.5, FLOOR + 1, -1.5);
  expect(w.key(0, FLOOR + 1, -2)).toBe(key);
  use(sim, 0.5, FLOOR + 1.4, -1.2);
  expect(sim.open?.station).toBe(key);
  return { w, sim };
}

describe("moving things", () => {
  it("moves, splits, joins and swaps", () => {
    const sim = quietSim(); give(sim, 0, "dirt", 40); give(sim, 9, "stone", 5);
    order(sim, move(0, 10, 15)); expect([at(sim, 0)?.count, at(sim, 10)?.count]).toEqual([25, 15]);
    order(sim, move(10, 0)); expect([at(sim, 0)?.count, at(sim, 10)]).toEqual([40, null]);
    order(sim, move(0, 9)); expect([at(sim, 0)?.item, at(sim, 9)?.item]).toEqual(["stone", "dirt"]);
    give(sim, 1, "dirt", 60); order(sim, move(9, 1)); expect([at(sim, 9)?.count, at(sim, 1)?.count]).toEqual([36, 64]);
  });
  it("sends across: bar to pack and back, armor onto the body, a shield to the other hand", () => {
    const sim = quietSim(); give(sim, 0, "dirt", 40); give(sim, 1, "iron_helmet"); give(sim, 2, "shield");
    order(sim, { type: "sendStack", from: 0 }); expect(at(sim, 9)?.count).toBe(40);
    order(sim, { type: "sendStack", from: 9 }); expect(at(sim, 0)?.count).toBe(40);
    order(sim, { type: "sendStack", from: 1 }); expect(at(sim, SLOT.armor)?.item).toBe("iron_helmet");
    order(sim, { type: "sendStack", from: 2 }); expect(at(sim, SLOT.offhand)?.item).toBe("shield");
    order(sim, { type: "sendStack", from: SLOT.armor }); expect(at(sim, SLOT.armor)).toBeNull(); expect(have(sim, "iron_helmet")).toBe(1);
  });
  it("lets armor lie only where it is worn, and nothing into the slot of the result", () => {
    const sim = quietSim(); give(sim, 0, "iron_boots"); give(sim, 1, "dirt", 3);
    order(sim, move(0, SLOT.armor), move(1, SLOT.armor + 3), move(1, SLOT.result), move(1, 63), move(1, SLOT.box), move(1, -1), move(1, 1.5), move(1, NaN));
    expect([at(sim, 0)?.item, at(sim, 1)?.count]).toEqual(["iron_boots", 3]);
    order(sim, move(0, SLOT.armor + 3)); expect(at(sim, SLOT.armor + 3)?.item).toBe("iron_boots");
    // A swap must be fine for both.
    give(sim, 5, "leather_boots"); order(sim, move(5, SLOT.armor + 3)); expect(at(sim, 5)?.item).toBe("iron_boots");
    give(sim, 6, "dirt"); order(sim, move(SLOT.armor + 3, 6)); expect(at(sim, SLOT.armor + 3)?.item).toBe("leather_boots");
  });
  it("throws things out ahead", () => {
    const sim = quietSim(); give(sim, 0, "dirt", 40);
    order(sim, { type: "dropStack", slot: 0, count: 3 }); expect([at(sim, 0)?.count, lying(sim, "dirt")]).toEqual([37, 3]);
    order(sim, { type: "dropStack", slot: 0, count: 999 }); expect([at(sim, 0), lying(sim, "dirt")]).toEqual([null, 40]);
  });
  it("gives things out of nothing only in Creative", () => {
    const sim = quietSim(), free = quietSim(new FakeWorld(), "workshop");
    order(sim, { type: "take", item: "diamond", count: 64 }); expect(have(sim, "diamond")).toBe(0);
    order(free, { type: "take", item: "diamond", count: 999, to: 3 }, { type: "take", item: "no_such", count: 1 }); expect(at(free, 3)).toEqual({ item: "diamond", count: 64 });
  });
});

describe("the grid", () => {
  it("makes planks, sticks, a crafting table and torches in the pack", () => {
    const sim = quietSim(); give(sim, 0, "oak_log", 2); give(sim, 1, "coal", 1);
    order(sim, move(0, SLOT.grid, 1)); expect(sim.hud().result).toEqual({ item: "oak_planks", count: 4 });
    order(sim, { type: "craft", all: false }); expect([have(sim, "oak_planks"), at(sim, SLOT.grid)]).toEqual([4, null]);
    order(sim, move(0, SLOT.grid + 4, 1), { type: "craft", all: true }); expect(have(sim, "oak_planks")).toBe(8);
    order(sim, { type: "layRecipe", recipe: "crafting_table", all: false }, { type: "craft", all: false }); expect(have(sim, "crafting_table")).toBe(1);
    order(sim, { type: "layRecipe", recipe: "stick", all: false }, { type: "craft", all: false }); expect(have(sim, "stick")).toBe(4);
    order(sim, { type: "layRecipe", recipe: "torch", all: false }, { type: "craft", all: false }); expect(have(sim, "torch")).toBe(4);
    expect(sim.stats.made).toMatchObject({ oak_planks: 8, crafting_table: 1, stick: 4, torch: 4 });
  });
  it("has nine cells at a table and four in the pack, and a page cannot reach the others", () => {
    const sim = quietSim(); give(sim, 0, "cobblestone", 9);
    for (const i of [2, 5, 6, 7, 8]) order(sim, move(0, SLOT.grid + i, 1));
    expect(at(sim, 0)?.count).toBe(9);
    const { sim: s } = withBox("crafting_table"); give(s, 0, "cobblestone", 9);
    for (const i of [0, 1, 2, 3, 5, 6, 7, 8]) order(s, move(0, SLOT.grid + i, 1));
    expect(s.hud().result).toEqual({ item: "furnace", count: 1 });
    order(s, { type: "craft", all: false }); expect([have(s, "furnace"), have(s, "cobblestone")]).toEqual([1, 1]);
  });
  it("the book learns a recipe when its material is first held, once, and shows for how many there is enough", () => {
    const sim = quietSim(), p = sim.player, page = (id: string) => sim.book().find((c) => c.recipe.id === id)!; sim.drain();
    expect(sim.book().every((c) => !c.known && c.times === 0)).toBe(true);
    sim.toss("oak_log", 3, p.x, p.y + 0.5, p.z); run(sim, 60);
    const found = () => sim.drain().filter((e) => e.type === "cardFound").map((e) => e.recipe), first = found();
    expect(first).toContain("oak_planks"); expect(first).not.toContain("furnace"); expect(page("oak_planks")).toMatchObject({ known: true, fits: true, times: 3 });
    sim.toss("oak_log", 1, p.x, p.y + 0.5, p.z); run(sim, 60); expect(found()).toEqual([]); expect(page("oak_planks").times).toBe(4);
  });
  it("every recipe of the book can be laid out and made from exactly what it needs", () => {
    for (const r of RECIPES) {
      const { sim } = withBox("crafting_table");
      sim.player.slots.fill(null);
      let i = 9;
      for (const n of r.needs) for (let k = n.count, item = TAGS[n.item]?.items[0] ?? n.item; k > 0;) { const c = Math.min(k, limitOf(item)); give(sim, i++, item, c); k -= c; }
      order(sim, { type: "layRecipe", recipe: r.id, all: false });
      expect([r.id, sim.hud().result]).toEqual([r.id, r.gives]);
      order(sim, { type: "craft", all: false });
      expect([r.id, have(sim, r.gives.item) >= r.gives.count]).toEqual([r.id, true]);
      expect(fitsGrid(r, 3)).toBe(true);
    }
  });
  it("lays out as many as there is material, once more on a second press, and leaves all as it was when something is missing", () => {
    const sim = quietSim(); give(sim, 0, "oak_planks", 10);
    order(sim, { type: "layRecipe", recipe: "stick", all: true }); expect([at(sim, SLOT.grid)?.count, at(sim, SLOT.grid + 3)?.count]).toEqual([5, 5]);
    order(sim, { type: "clearGrid" }); expect([have(sim, "oak_planks"), at(sim, SLOT.grid)]).toEqual([10, null]);
    order(sim, { type: "layRecipe", recipe: "stick", all: false }, { type: "layRecipe", recipe: "stick", all: false }); expect(at(sim, SLOT.grid)?.count).toBe(2);
    const before = JSON.stringify(sim.player.slots);
    order(sim, { type: "layRecipe", recipe: "furnace", all: false }, { type: "layRecipe", recipe: "__proto__", all: false }, { type: "layRecipe", recipe: "torch", all: true });
    expect(JSON.stringify(sim.player.slots)).toBe(before);
  });
  it("closing puts the grid back into the pack, and at the feet when that is full", () => {
    const { sim } = withBox("crafting_table"); give(sim, SLOT.grid + 2, "diamond", 7);
    for (let i = 0; i < 36; i++) give(sim, i, "dirt", 64);
    order(sim, { type: "closeContainer" }); expect([have(sim, "diamond"), lying(sim, "diamond"), sim.open]).toEqual([0, 7, null]);
  });
  it("a cake leaves its buckets, and nothing is made without room for it", () => {
    const cake = RECIPES.find((r) => r.needs.some((n) => itemDef(n.item)?.leaves === "bucket"));
    if (cake) {
      const { sim } = withBox("crafting_table"); sim.player.slots.fill(null);
      let i = 9; for (const n of cake.needs) for (let k = 0; k < n.count; k++) give(sim, i++, n.item, 1);
      order(sim, { type: "layRecipe", recipe: cake.id, all: false }, { type: "craft", all: false }, { type: "closeContainer" });
      expect(have(sim, "bucket")).toBe(cake.needs.reduce((n, x) => n + (itemDef(x.item)?.leaves === "bucket" ? x.count : 0), 0));
    }
    const sim = quietSim(); for (let i = 0; i < 36; i++) give(sim, i, "dirt", 64); give(sim, SLOT.grid, "oak_log", 2);
    order(sim, { type: "craft", all: true }); expect(at(sim, SLOT.grid)?.count).toBe(2);
  });
});

describe("chests", () => {
  it("holds 27 slots, takes and gives, and drops everything when it is broken", () => {
    const { w, sim } = withBox("chest"); give(sim, 0, "iron_pickaxe", 1, 55); give(sim, 1, "dirt", 40);
    order(sim, { type: "sendStack", from: 0 }, move(1, SLOT.box + CHEST - 1, 10), move(1, SLOT.box + CHEST, 10));
    expect([at(sim, 64), at(sim, 90)?.count, at(sim, 1)?.count]).toEqual([{ item: "iron_pickaxe", count: 1, wear: 55 }, 10, 30]);
    expect(sim.hud().container?.[0]?.item).toBe("iron_pickaxe");
    order(sim, { type: "sendStack", from: 90 }); expect(have(sim, "dirt")).toBe(40);
    sim.breakBlock(0, FLOOR + 1, -2, 1, itemDef("wood_axe")!.tool!);
    expect([sim.open, sim.containers.size, w.key(0, FLOOR + 1, -2)]).toEqual([null, 0, "air"]);
    run(sim, seconds(2), { moveZ: 1 });
    expect(have(sim, "iron_pickaxe") + lying(sim, "iron_pickaxe")).toBe(1);
    expect(sim.player.slots.find((s) => s?.item === "iron_pickaxe")?.wear ?? sim.drops.find((d) => d.item === "iron_pickaxe")?.wear).toBe(55);
  });
  it("closes when its maker walks off, and answers nobody after that", () => {
    const { sim } = withBox("chest"); give(sim, 0, "dirt", 5);
    sim.player.z += 12; run(sim, 6); expect(sim.open).toBeNull();
    order(sim, move(0, 64)); expect(have(sim, "dirt")).toBe(5);
  });
  it("an old chest that nobody placed holds the same find every time", () => {
    const find = () => { const w = new FakeWorld(), sim = quietSim(w); w.put(5, FLOOR + 1, 5, "chest"); return JSON.stringify(sim.containerAt(5, FLOOR + 1, 5)); };
    expect(find()).toBe(find()); expect(find()).toContain("torch");
    const w = new FakeWorld(), sim = quietSim(w); w.put(5, FLOOR + 1, 5, "chest");
    for (const s of sim.containerAt(5, FLOOR + 1, 5)) if (s) expect(itemDef(s.item)).toBeDefined();
    expect(sim.containerAt(9, FLOOR + 1, 9).every((s) => !s)).toBe(true); expect(sim.containers.size).toBe(1);
  });
});

describe("furnaces", () => {
  it("roasts a farm carrot for the journey", () => {
    const { sim } = withBox("furnace"); give(sim, 0, "carrot"); give(sim, 1, "coal");
    order(sim, move(0, FURNACE.input), move(1, FURNACE.fuel));
    run(sim, seconds(11)); expect(at(sim, FURNACE.output)).toEqual({ item: "roast_carrot", count: 1 });
  });
  it("smelts one thing in ten seconds, a piece of coal does eight", () => {
    const { w, sim } = withBox("furnace"); give(sim, 0, "raw_iron", 9); give(sim, 1, "coal", 1);
    order(sim, move(0, FURNACE.input), move(1, FURNACE.fuel));
    run(sim, seconds(9)); expect(at(sim, FURNACE.output)).toBeNull();
    expect(sim.hud().furnace!.cook).toBeGreaterThan(0.8); expect(sim.hud().furnace!.burn).toBeGreaterThan(0.8);
    expect(w.get(0, FLOOR + 1, -2) >>> 15).toBe(0);
    run(sim, seconds(2)); expect(at(sim, FURNACE.output)).toEqual({ item: "iron_ingot", count: 1 });
    run(sim, seconds(80)); expect([at(sim, FURNACE.output)?.count, at(sim, FURNACE.input)?.count]).toEqual([8, 1]);
    expect(w.get(0, FLOOR + 1, -2) >>> 15).toBe(1);
    order(sim, { type: "sendStack", from: FURNACE.output }); expect([have(sim, "iron_ingot"), sim.stats.smelted.iron_ingot]).toEqual([8, 8]);
  });
  it("takes only what it can use, and nothing where the work comes out", () => {
    const { sim } = withBox("furnace"); give(sim, 0, "dirt", 5); give(sim, 1, "iron_ingot", 5);
    order(sim, move(0, FURNACE.input), move(0, FURNACE.fuel), move(1, FURNACE.output), { type: "sendStack", from: 0 }); expect([at(sim, 0)?.count, at(sim, 1)?.count]).toEqual([5, 5]);
  });
  it("comes to the same whether somebody watched it or was away for an hour", () => {
    const fill = () => { const f = createFurnace(0); f.slots[0] = { item: "raw_beef", count: 50 }; f.slots[1] = { item: "coal", count: 4 }; return f; };
    const watched = fill(), left = fill(), T = seconds(3600);
    for (let t = 1; t <= T; t += 7) tendFurnace(watched, t); tendFurnace(watched, T); tendFurnace(left, T);
    expect(left).toEqual(watched); expect(left.slots[2]).toEqual({ item: "cooked_beef", count: 32 });
  });
  it("is no quicker when many hands come to it with ticks that are not in order, as in a shared world", () => {
    const fill = () => { const f = createFurnace(0); f.slots[0] = { item: "raw_iron", count: 8 }; f.slots[1] = { item: "coal", count: 2 }; return f; }, alone = fill(), busy = fill();
    for (let t = 0; t < seconds(12); t += 3) { tendFurnace(alone, t + 3); for (let maker = 0; maker < 8; maker++) for (const offset of [0, 2]) tendFurnace(busy, t + offset); tendFurnace(busy, t + 3); }
    expect(alone.slots[2]?.count).toBe(1); expect(busy).toEqual(alone);
  });
  it("goes on far away, stops when full, and does not light fuel for nothing", () => {
    const { w, sim } = withBox("furnace"); give(sim, 0, "raw_iron", 5); give(sim, 1, "coal", 3);
    order(sim, move(0, FURNACE.input), move(1, FURNACE.fuel), { type: "closeContainer" });
    w.loaded = (x, z) => Math.hypot(x - sim.player.x, z - sim.player.z) < 60; sim.player.x = 300.5; run(sim, seconds(60));
    const f = sim.furnaces.get(`0,${FLOOR + 1},-2`)!; expect(f.slots[2]?.count).toBe(5); expect(f.slots[1]?.count).toBe(2);
    const g = createFurnace(0); g.slots[1] = { item: "coal", count: 1 }; tendFurnace(g, 9999); expect(g.slots[1]?.count).toBe(1);
  });
  it("a bucket of lava burns long and leaves its bucket", () => {
    const f = createFurnace(0); f.slots[0] = { item: "sand", count: 64 }; f.slots[1] = { item: "lava_bucket", count: 1 }; tendFurnace(f, seconds(30));
    expect(f.slots[1]).toEqual({ item: "bucket", count: 1 }); expect(fuelOf("lava_bucket")).toBeGreaterThan(fuelOf("coal")); expect(smeltOf("sand")?.gives).toBe("glass");
  });
});

describe("whatever a page asks for", () => {
  it("thirty thousand wild commands neither lose nor double a thing", () => {
    const { sim } = withBox("chest"), r = new Rng(5), all = ITEMS.filter((i) => !i.meal).map((i) => i.key);
    for (let i = 0; i < 20; i++) { const k = all[r.int(0, all.length - 1)]; give(sim, i, k, r.int(1, limitOf(k)), itemDef(k)!.tool ? 3 : undefined); }
    const count = () => { const n: Record<string, number> = {}; for (const s of [...sim.player.slots, ...sim.containerAt(0, FLOOR + 1, -2)]) if (s) n[s.item] = (n[s.item] ?? 0) + s.count; for (const d of sim.drops) n[d.item] = (n[d.item] ?? 0) + d.count; return JSON.stringify(Object.entries(n).sort()); };
    const before = count(), odd = [NaN, -1, 0.5, 999, Infinity];
    for (let i = 0; i < 30000; i++) {
      const slot = () => (r.chance(0.05) ? odd[r.int(0, 4)] : r.int(0, 95)), n = r.chance(0.1) ? odd[r.int(0, 4)] : r.int(1, 64);
      const c: Command = r.chance(0.7) ? move(slot(), slot(), n) : r.chance(0.6) ? { type: "sendStack", from: slot() === SLOT.result ? 0 : slot() } : { type: "clearGrid" };
      if (c.type === "moveStack" && c.from === SLOT.result) continue;
      bagCommand(sim, sim.player, c);
      for (const s of sim.player.slots) if (s && (s.count < 1 || s.count > limitOf(s.item) || !Number.isInteger(s.count))) throw new Error(JSON.stringify([c, s]));
    }
    expect(count()).toBe(before);
    expect(BLOCK.chest).toBeGreaterThan(0);
  });
});
