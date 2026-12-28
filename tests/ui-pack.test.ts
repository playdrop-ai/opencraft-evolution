/** The hand on the pack page, the recipe book and the Creative list, played through without a browser and against the real rules. */
import { describe, expect, it } from "vitest";
import { BAR, CARRIED, FURNACE, PACK, SLOT, type Command, type Stack } from "../src/contract";
import { ITEMS, itemDef } from "../src/content/items";
import { RECIPE, RECIPES, TAGS, layOut } from "../src/content/recipes";
import type { Sim } from "../src/sim";
import { Rng } from "../src/sim/num";
import { PretendBag } from "../src/ui/dev/rules";
import { entries, filtered, ghost, holdings, keeps, needsOf, plain, smeltEntries, sorted } from "../src/ui/pack/book";
import { GOODS, goodOf, goods } from "../src/ui/pack/goods";
import { Guess } from "../src/ui/pack/guess";
import { Hand } from "../src/ui/pack/hand";
import { LIST, fits, gridCells, landing, shares, type Place } from "../src/ui/pack/slots";
import { itemName, setLanguage } from "../src/ui/text";
import { FLOOR, FakeWorld, give, order, quietSim, use } from "./sim-fake-world";

/** A pack on a table: a hand, the slots as the page foresees them, and the stand-in that carries out what the hand asks for. */
function desk(place: Place = "hands", creative = false) {
  const bag = new PretendBag(creative), sent: Command[] = [], cues: string[] = [], clock = { now: 1000 };
  bag.station = place === "hands" ? null : place;
  const guess = new Guess((n) => { const s = bag.at(n); return s && { ...s }; });
  const hand = new Hand({ at: guess.at, place, now: () => clock.now, cue: (c) => { cues.push(c); }, send: (c) => { sent.push(c); guess.push(c, clock.now, gridCells(place)); answer(c); } });
  const answer = (c: Command) => { bag.run(c); const seen = [...Array(SLOT.box).keys()].filter((n) => n !== SLOT.result).map(guess.at); guess.clear(); expect(seen.map(brief), `what the page foresees of ${JSON.stringify(c)}`).toEqual([...Array(SLOT.box).keys()].filter((n) => n !== SLOT.result).map((n) => brief(bag.at(n)))); };
  const click = (slot: number | null, o: { second?: boolean; shift?: boolean; outside?: boolean } = {}) => { hand.down(slot, !!o.second, !!o.shift); hand.up(slot, !!o.outside); clock.now += 1000; };
  const drag = (slots: number[], second = false) => { hand.down(slots[0], second, false); slots.slice(1).forEach((s) => hand.move(s)); hand.up(slots[slots.length - 1], false); clock.now += 1000; };
  const tap = (slot: number | null, wait = 1000) => { hand.touch(slot); hand.lifted(slot); clock.now += wait; };
  return { bag, hand, sent, cues, clock, click, drag, tap, n: (slot: number) => bag.at(slot)?.count ?? 0, what: (slot: number) => brief(bag.at(slot)) };
}
const brief = (s: Stack | null | undefined): string => (s ? `${s.item}:${s.count}` : "");
const total = (list: readonly (Stack | null | undefined)[]): string => { const sum = new Map<string, number>(); for (const s of list) if (s) sum.set(s.item, (sum.get(s.item) ?? 0) + s.count); return [...sum].sort().join(" "); };

/** The page tools have no world around their pack. Their few parts must do for every order, exactly as a whole simulation does. */
describe("the pack of the page tools", () => {
  const KINDS = ["oak_log", "oak_planks", "stick", "coal", "cobblestone", "iron_ingot", "raw_iron", "iron_helmet", "wood_pickaxe", "shield", "torch"];
  it.each(["hands", "crafting_table", "chest", "furnace"] as const)("answers every order like the game: %s", (place) => {
    for (let seed = 1; seed <= 10; seed++) {
      const rng = new Rng(seed), sim = quietSim(new FakeWorld()), bag = new PretendBag();
      if (place !== "hands") { give(sim, 0, place); use(sim, 0.5, FLOOR + 1, -1.5); use(sim, 0.5, FLOOR + 1.4, -1.2); expect(sim.open?.station).toBe(place); bag.station = place; }
      for (let i = 0; i < PACK; i++) { const item = KINDS[rng.int(0, KINDS.length - 1)], count = 1 + rng.int(0, itemDef(item)!.stack - 1), s = rng.next() < 0.45 ? null : { item, count }; sim.player.slots[i] = s && { ...s }; bag.lay(i, s); }
      const slots = [...Array(CARRIED).keys(), ...gridCells(place), SLOT.result, ...(place === "chest" ? [64, 65, 70, 90] : [])], any = () => slots[rng.int(0, slots.length - 1)];
      for (let n = 0; n < 60; n++) {
        const roll = rng.next(), c: Command = roll < 0.45 ? { type: "moveStack", from: any(), to: any(), count: 1 + rng.int(0, 63) } : roll < 0.6 ? { type: "sendStack", from: any() } : roll < 0.7 ? { type: "dropStack", slot: rng.int(0, PACK - 1), count: 1 + rng.int(0, 5) }
          : roll < 0.85 ? { type: "layRecipe", recipe: RECIPES[rng.int(0, 30)].id, all: rng.next() < 0.3 } : roll < 0.95 ? { type: "craft", all: rng.next() < 0.5 } : { type: "clearGrid" };
        if (place === "furnace" && c.type === "sendStack") continue;   // a real furnace would start to burn
        order(sim, c); bag.run(c);
        expect([...sim.player.slots, ...(place === "chest" ? sim.openBox()! : [])].map(brief), `${place} ${seed}/${n} ${JSON.stringify(c)}`).toEqual(place === "furnace" ? bag.all.slice(0, sim.player.slots.length).map(brief) : bag.all.map(brief));
      }
    }
  });
  it("smelts", () => { const bag = new PretendBag(); bag.station = "furnace"; bag.put(FURNACE.input, "raw_iron", 2).put(FURNACE.fuel, "coal"); for (let i = 0; i < 60 * 21; i++) bag.tick(1 / 60); expect([brief(bag.at(FURNACE.output)), brief(bag.at(FURNACE.input))]).toEqual(["iron_ingot:2", ""]); });
});

describe("the mouse on the pack", () => {
  it("picks up with one press and sets down with the next", () => {
    const d = desk(); d.bag.put(9, "dirt", 40);
    d.click(9); expect(d.hand.held).toEqual({ from: 9, item: "dirt", count: 40 }); expect(d.hand.carried).toBe(true); expect(d.sent).toEqual([]);   // it stays in its slot meanwhile
    d.click(12); expect([d.what(9), d.what(12), d.hand.held]).toEqual(["", "dirt:40", null]);
  });
  it("drags in one go as well", () => { const d = desk(); d.bag.put(9, "dirt", 40); d.drag([9, 10, 11]); expect([d.what(9), d.what(11), d.hand.held]).toEqual(["", "dirt:40", null]); });
  it("takes the larger half and sets down single ones with the second button", () => {
    const d = desk(); d.bag.put(9, "dirt", 7);
    d.click(9, { second: true }); expect(d.hand.held?.count).toBe(4);
    d.click(10, { second: true }); d.click(11, { second: true }); expect([d.n(9), d.n(10), d.n(11), d.hand.held?.count]).toEqual([5, 1, 1, 2]);
    d.click(9); expect([d.n(9), d.hand.held]).toEqual([5, null]);
  });
  it("spreads by dragging: evenly with the first button, one to each with the second", () => {
    const d = desk(); d.bag.put(9, "dirt", 10); d.click(9); d.drag([20, 21, 22]);
    expect([d.n(20), d.n(21), d.n(22), d.n(9), d.hand.held?.count]).toEqual([3, 3, 3, 1, 1]);
    const e = desk(); e.bag.put(9, "dirt", 10); e.click(9); e.drag([20, 21, 22], true); expect([e.n(20), e.n(21), e.n(22), e.hand.held?.count]).toEqual([1, 1, 1, 7]);
  });
  it("sends across with Shift, and everything a drag with Shift goes over", () => {
    const d = desk("chest"); d.bag.put(9, "dirt", 5).put(10, "stone", 6).put(0, "torch", 7);
    d.hand.down(9, false, true); d.hand.move(10); d.hand.move(11); d.hand.move(0); d.hand.up(0, false);
    expect([d.what(64), d.what(65), d.what(66)]).toEqual(["dirt:5", "stone:6", "torch:7"]);
  });
  it("gathers all of a kind with a double press, the small heaps first, and never more than one stack", () => {
    const d = desk(); d.bag.put(9, "dirt", 40).put(12, "dirt", 30).put(13, "dirt", 3).put(14, "stone", 9);
    d.hand.down(9, false, false); d.hand.up(9, false); d.clock.now += 120; d.hand.down(9, false, false); d.hand.up(9, false);
    expect([d.n(9), d.n(12), d.n(13), d.n(14), d.hand.held?.count]).toEqual([64, 9, 0, 9, 64]);
  });
  it("changes places with another thing, which then is in the hand", () => {
    const d = desk(); d.bag.put(9, "dirt", 4).put(10, "stone", 6); d.click(9); d.click(10);
    expect([d.what(10), d.what(9), d.hand.held]).toEqual(["dirt:4", "stone:6", { from: 9, item: "stone", count: 6 }]);
  });
  it("throws outside of the page: all of it, or one with the second button", () => {
    const d = desk(); d.bag.put(9, "dirt", 4); d.click(9); d.click(null, { second: true, outside: true }); expect(d.bag.fell).toEqual([{ item: "dirt", count: 1 }]);
    d.click(null, { outside: true }); expect([d.n(9), d.hand.held]).toEqual([0, null]);
    d.bag.put(9, "stone", 2); d.click(9); d.click(null); expect([d.n(9), d.hand.held?.count]).toEqual([2, 2]);                  // on the page but beside every slot
  });
  it("takes what was made again and again onto one heap, all of it with Shift", () => {
    const d = desk(); d.bag.put(SLOT.grid, "oak_log", 5); d.click(SLOT.result); d.click(SLOT.result);
    expect(d.hand.held).toEqual({ from: 9, item: "oak_planks", count: 8 }); expect([d.n(9), d.n(SLOT.grid)]).toEqual([8, 3]);
    d.click(9); d.click(SLOT.result, { shift: true }); expect([total(d.bag.slots), d.n(SLOT.grid)]).toEqual(["oak_planks,20", 0]);
  });
  it("refuses what does not go: armor on the wrong place, dirt into a furnace, anything onto the result", () => {
    const d = desk("furnace"); d.bag.put(9, "dirt", 4); d.click(9); d.click(FURNACE.input); d.click(FURNACE.fuel); d.click(FURNACE.output);
    expect([d.sent, d.cues.filter((c) => c === "deny").length, d.hand.held?.count]).toEqual([[], 3, 4]);
    expect([fits(SLOT.armor, "iron_boots", "hands"), fits(SLOT.armor + 3, "iron_boots", "hands"), fits(SLOT.result, "dirt", "hands"), fits(FURNACE.input, "raw_iron", "furnace"), fits(FURNACE.fuel, "coal", "furnace")]).toEqual([false, true, false, true, true]);
  });
  it("changes places with the bar on a number key", () => {
    const d = desk(); d.bag.put(9, "dirt", 4).put(2, "stone", 6);
    d.hand.digit(9, 2); expect([d.what(2), d.what(9)]).toEqual(["dirt:4", "stone:6"]);
    d.hand.digit(20, 2); expect([d.what(2), d.what(20)]).toEqual(["", "dirt:4"]);
    d.bag.put(SLOT.grid, "oak_log", 1); d.hand.digit(SLOT.result, 5); expect(d.what(5)).toBe("oak_planks:4");
  });
  it("throws one with Q, and the whole stack with a modifier", () => { const d = desk(); d.bag.put(9, "dirt", 4); d.hand.throwFrom(9, false); expect(d.n(9)).toBe(3); d.hand.throwFrom(9, true); expect(d.n(9)).toBe(0); d.hand.throwFrom(9, true); d.hand.throwFrom(null, true); expect(d.bag.fell).toHaveLength(2); });
  it("lets go of what somebody else took meanwhile", () => { const d = desk("chest"); d.bag.put(64, "dirt", 4); d.click(64); d.bag.lay(64, { item: "dirt", count: 2 }); d.hand.sync(); expect(d.hand.held?.count).toBe(2); d.bag.lay(64, null); d.hand.sync(); expect(d.hand.held).toBeNull(); });
});

describe("a finger on the pack", () => {
  it("taps a thing and then its new place", () => {
    const d = desk(); d.bag.put(9, "dirt", 40); d.tap(9); expect(d.hand.held?.from).toBe(9); expect(d.hand.carried).toBe(false);                  // it stays where it is, with a mark
    d.tap(12); expect([d.what(9), d.what(12), d.hand.held]).toEqual(["", "dirt:40", null]);
    d.tap(12); d.tap(12); expect(d.hand.held).toBeNull(); d.tap(12); d.tap(null); expect(d.hand.held).toBeNull();                                  // the same place, or beside: never mind
  });
  it("sends across with a double tap", () => { const d = desk("chest"); d.bag.put(9, "dirt", 5); d.tap(9, 100); d.tap(9); expect([d.what(9), d.what(64), d.hand.held]).toEqual(["", "dirt:5", null]); });
  it("takes half when it rests, and sets down one after the other when it rests on a free place", () => {
    const d = desk(); d.bag.put(9, "dirt", 9); d.hand.touch(9); expect(d.hand.rest()).toBe(false); expect(d.hand.held?.count).toBe(5); d.hand.lifted(9); expect(d.hand.held?.count).toBe(5);
    d.hand.touch(20); expect([d.hand.rest(), d.hand.rest(), d.hand.rest()]).toEqual([true, true, true]); d.hand.lifted(20); expect([d.n(20), d.n(9), d.hand.held?.count]).toEqual([3, 6, 2]);
  });
  it("drags, spreads what is held, and changes nothing when it slips", () => {
    const d = desk(); d.bag.put(9, "dirt", 9); d.hand.touch(9); d.hand.slide(); expect(d.hand.carried).toBe(true); d.hand.move(20); d.hand.lifted(20); expect([d.n(20), d.hand.held]).toEqual([9, null]);
    d.hand.touch(20); d.hand.slide(); d.hand.lifted(null); expect([d.n(20), d.hand.held]).toEqual([9, null]);
    d.tap(20); d.hand.touch(21); d.hand.slide(); d.hand.move(22); d.hand.move(23); d.hand.lifted(23); expect([d.n(21), d.n(22), d.n(23), d.n(20)]).toEqual([3, 3, 3, 0]);
  });
  it("makes one with a tap on the result, and all of them when it rests there", () => {
    const d = desk(); d.bag.put(SLOT.grid, "oak_log", 5); d.tap(SLOT.result); d.tap(SLOT.result, 50); d.tap(SLOT.result); expect([total(d.bag.slots), d.hand.held]).toEqual(["oak_planks,12", null]);
    d.hand.touch(SLOT.result); d.hand.rest(); d.hand.lifted(SLOT.result); expect(total(d.bag.slots)).toBe("oak_planks,20");
  });
});

describe("keys and a controller on the pack", () => {
  it("do all of it from the slot in focus", () => {
    const d = desk("chest"); d.bag.put(9, "dirt", 9);
    d.hand.accept(9); d.hand.accept(20); expect([d.n(9), d.n(20)]).toEqual([0, 9]);
    d.hand.half(20); expect(d.hand.held?.count).toBe(5); d.hand.half(21); d.hand.half(21); expect([d.n(21), d.hand.held?.count]).toEqual([2, 3]);
    d.hand.throwFrom(21, false); expect(d.bag.fell).toEqual([{ item: "dirt", count: 1 }]); d.hand.free();
    d.hand.across(21); expect(d.what(64)).toBe("dirt:2"); d.hand.across(30); expect(d.cues.at(-1)).toBe("deny");
  });
});

describe("the hand, whatever it does", () => {
  it("never loses or doubles anything", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const place = (["hands", "crafting_table", "chest"] as const)[seed % 3], rng = new Rng(seed), d = desk(place), all = [...Array(CARRIED).keys(), ...gridCells(place), ...(place === "chest" ? [64, 70, 90] : [])], any = () => all[rng.int(0, all.length - 1)];
      for (let i = 0; i < 18; i++) { const s = all.filter((x) => x < PACK)[rng.int(0, PACK - 1)], item = ["dirt", "stone", "bucket", "iron_sword"][rng.int(0, 3)]; d.bag.put(s, item, 1 + rng.int(0, itemDef(item)!.stack - 1)); }
      const had = total(d.bag.all);
      for (let n = 0; n < 80; n++) {
        const roll = rng.next();
        if (roll < 0.35) d.click(any(), { second: rng.next() < 0.4, shift: rng.next() < 0.2 }); else if (roll < 0.55) d.drag([any(), any(), any(), any()], rng.next() < 0.5); else if (roll < 0.75) d.tap(any(), rng.next() < 0.5 ? 100 : 1000);
        else if (roll < 0.85) d.hand.half(any()); else if (roll < 0.95) d.hand.digit(any(), rng.int(0, 8)); else d.hand.free();
        d.hand.sync();
      }
      expect(total([...d.bag.all, ...d.bag.fell]), `${place} ${seed}`).toBe(had);
    }
  });
});

describe("what the page foresees", () => {
  it("holds until the answer comes, and lets go of what did not come true", () => {
    const slots: (Stack | null)[] = [{ item: "dirt", count: 5 }, null], g = new Guess((n) => slots[n] ?? null);
    g.push({ type: "moveStack", from: 0, to: 1, count: 2 }, 0, []); expect([g.at(0)?.count, g.at(1)?.count]).toEqual([3, 2]);
    g.settle(300); expect(g.at(1)?.count).toBe(2); slots[0] = { item: "dirt", count: 3 }; slots[1] = { item: "dirt", count: 2 }; g.settle(320); slots[1] = null; expect(g.at(1)).toBeNull();
    g.push({ type: "moveStack", from: 0, to: 1, count: 3 }, 1000, []); g.settle(1800); expect([g.at(0)?.count, g.at(1)]).toEqual([3, null]);
  });
});

describe("the recipe book", () => {
  const holds = (h: Record<string, number>) => (k: string) => h[k] ?? 0;
  it("shows only what is known, what can be made now first, and marks what waits for a table", () => {
    // While somebody makes one thing after another nothing changes its place, and what is new stands beside what was made, or at the end.
    const before = sorted(entries(new Set(["oak_planks", "stick", "wood_pickaxe"]), "hands", holds({ oak_log: 1 }))), order = new Map(before.map((e, i) => [e.item, i]));
    expect(keeps(entries(new Set(["oak_planks", "stick", "torch", "wood_pickaxe"]), "hands", holds({ oak_planks: 4 })), order).map((e) => e.item)).toEqual([...before.map((e) => e.item), "torch"]);
    expect(keeps(entries(new Set(["oak_planks", "stick", "torch", "wood_pickaxe"]), "hands", holds({ oak_planks: 4 })), order, "oak_planks").map((e) => e.item)).toEqual(before.flatMap((e) => (e.item === "oak_planks" ? ["oak_planks", "torch"] : [e.item])));
    const list = sorted(entries(new Set(["oak_planks", "stick", "torch", "wood_pickaxe"]), "hands", holds({ oak_planks: 4 })));
    expect(list.map((e) => [e.item, e.has, e.here])).toEqual([["stick", true, true], ["oak_planks", false, true], ["torch", false, true], ["wood_pickaxe", false, false]]);
    expect(entries(new Set(["wood_pickaxe"]), "crafting_table", holds({ oak_planks: 3, stick: 2 }))[0]).toMatchObject({ has: true, here: true });
  });
  it("has one line for a thing with several ways, and shows the way there is material for", () => {
    const many = [...new Set(RECIPES.map((r) => r.gives.item))].find((i) => RECIPES.filter((r) => r.gives.item === i).length > 1)!, ways = RECIPES.filter((r) => r.gives.item === many), last = ways.at(-1)!;
    const sum = Object.fromEntries(last.needs.map((n) => [TAGS[n.item]?.items[0] ?? n.item, 64])), e = entries(null, "crafting_table", holds(sum)).find((x) => x.item === many)!;
    expect(e.ways).toHaveLength(ways.length); expect(e.has).toBe(true); expect(layOut(e.way, 3, holds(sum))).not.toBeNull();
  });
  it("filters by chapter, by what can be made now, and by words without their accents", () => {
    const all = entries(null, "crafting_table", holds({ oak_planks: 64, stick: 64 })); setLanguage("fr");
    const find = (s: string, only = false) => filtered(all, "all", only, s, itemName).map((e) => e.item);
    try { expect(find("epee fer")).toEqual(["iron_sword"]); expect(find("ÉPÉE en bois")).toEqual(["wood_sword"]); expect(find("epee", true)).toEqual(["wood_sword"]); expect(find("rien de tel")).toEqual([]); } finally { setLanguage("en"); }
    expect(plain(" Cœur Doré ")).toBe("coeur dore");
    expect(filtered(all, "armor", false, "", itemName).every((e) => RECIPE[e.way.id].chapter === "armor")).toBe(true);
  });
  it("draws a recipe as a ghost in the cells where it will lie, and says what is missing", () => {
    const g = ghost(RECIPE.wood_pickaxe, "crafting_table", holds({ birch_planks: 2, stick: 2 }));
    expect(g.map((c) => c.slot)).toEqual([41, 42, 43, 45, 48]); expect(g.map((c) => c.has)).toEqual([true, true, false, true, true]); expect(g[0].item).toBe("birch_planks");
    expect(ghost(RECIPE.wood_pickaxe, "hands", holds({}))).toEqual([]); expect(ghost(RECIPE.crafting_table, "hands", holds({})).map((c) => c.slot)).toEqual([41, 42, 44, 45]);
    expect(needsOf(RECIPE.wood_pickaxe, holds({ birch_planks: 2, oak_planks: 1, stick: 9 }))).toEqual(expect.arrayContaining([expect.objectContaining({ need: 3, have: 3 }), { item: "stick", need: 2, have: 9 }]));
  });
  it("promises exactly what the rules then do", () => {
    // For every recipe: where the book says "now", one press lays it out and one more makes it.
    for (const r of RECIPES) {
      const bag = new PretendBag(); bag.station = "crafting_table"; let slot = 0;
      for (const n of r.needs) for (let left = n.count; left > 0;) { const item = TAGS[n.item]?.items[0] ?? n.item, k = Math.min(left, itemDef(item)!.stack); bag.put(slot++, item, k); left -= k; }
      const e = entries(new Set([r.id]), "crafting_table", holdings((n) => bag.at(n), "crafting_table"))[0];
      expect([e.has, e.here], r.id).toEqual([true, true]);
      bag.run({ type: "layRecipe", recipe: r.id, all: false }); bag.run({ type: "craft", all: false }); expect(bag.slots.some((s) => s?.item === r.gives.item && s.count >= Math.min(r.gives.count, itemDef(r.gives.item)!.stack)), r.id).toBe(true);
    }
  });
  it("counts bar, pack and grid, but neither armor nor what the other hand holds", () => {
    const bag = new PretendBag(); bag.put(0, "iron_ingot", 2).put(20, "iron_ingot", 3).put(SLOT.grid, "iron_ingot", 4).put(SLOT.armor, "iron_helmet").put(SLOT.offhand, "torch", 9); const h = holdings((n) => bag.at(n), "hands");
    expect([h("iron_ingot"), h("iron_helmet"), h("torch")]).toEqual([9, 0, 0]);
  });
  it("lists at a furnace what melts, first what is there", () => {
    const list = smeltEntries(holds({ sand: 3 }), (i) => i === "raw_iron" || i === "sand"); expect(list.map((x) => [x.smelt.takes, x.have])).toEqual([["sand", 3], ["raw_iron", 0]]);
  });
});

describe("the Creative list", () => {
  it("has every item in exactly one tab, and no tab is empty", () => {
    const all = GOODS.flatMap((g) => goods(g).map((i) => i.key)); expect(all.sort()).toEqual(ITEMS.map((i) => i.key).sort()); for (const g of GOODS) expect(goods(g).length, g).toBeGreaterThan(3);
    expect(["stone_bricks", "dirt", "crafting_table", "iron_pickaxe", "iron_helmet", "bread", "iron_ingot", "arrow"].map((k) => goodOf(itemDef(k)!))).toEqual(["building", "nature", "useful", "tools", "armor", "food", "parts", "tools"]);
  });
  it("searches all tabs at once", () => { expect(goods("food", "pickaxe").every((i) => i.key.endsWith("_pickaxe"))).toBe(true); expect(goods("food", "zzz")).toEqual([]); });
  it("gives a stack to the pointer, sets it down, and takes things back", () => {
    const d = desk("hands", true); d.hand.fetch("stone"); expect(d.hand.held).toEqual({ from: LIST, item: "stone", count: 64 }); d.click(20, { second: true }); expect([d.n(20), d.hand.held?.count]).toEqual([1, 63]);
    d.click(20); expect([d.n(20), d.hand.held]).toEqual([64, null]);
    d.click(20); d.hand.discard(); expect([d.what(20), d.hand.held]).toEqual(["", null]);
    d.hand.fetch("iron_boots"); d.click(SLOT.armor); expect(d.cues.at(-1)).toBe("deny"); d.click(SLOT.armor + 3); expect(d.what(SLOT.armor + 3)).toBe("iron_boots:1");
  });
  it("empties a slot in the simulation too", () => {
    const sim = quietSim(new FakeWorld(), "workshop"); order(sim, { type: "take", item: "stone", count: 64, to: 12 }); expect(sim.player.slots[12]?.count).toBe(64);
    order(sim, { type: "take", item: "stone", count: 0, to: 12 }); expect(sim.player.slots[12]).toBeNull(); order(sim, { type: "take", item: "stone", count: 0 }); expect(sim.player.slots.every((s) => !s)).toBe(true);
  });
});

describe("where new things land", () => {
  it("goes to a heap of its kind, else into the pack, and last into the bar", () => {
    const at = (list: Record<number, Stack>) => (n: number) => list[n] ?? null, stick = { item: "stick", count: 4 };
    expect(landing(stick, at({}))).toBe(BAR); expect(landing(stick, at({ 3: { item: "stick", count: 10 } }))).toBe(3); expect(landing(stick, at({ 3: { item: "stick", count: 62 } }))).toBe(BAR);
    const full = Object.fromEntries(Array.from({ length: PACK }, (_, i) => [i, { item: "dirt", count: 64 }])); expect(landing(stick, at(full))).toBe(-1); delete full[2]; expect(landing(stick, at(full))).toBe(2);
  });
  it("shares out no more than there is", () => { const got = shares({ from: 0, item: "dirt", count: 2 }, [10, 11, 12], false, "hands", () => null); expect([...got]).toEqual([[10, 1], [11, 1]]); });
});
