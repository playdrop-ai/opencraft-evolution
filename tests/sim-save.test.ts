/** The same input gives the same world, a save goes on as if nothing had been, and saves of the old game are told apart. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS, FURNACE, SLOT, makeState, type Command } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { Sim, isOldSave, type SimSnapshot } from "../src/sim";
import { Rng } from "../src/sim/num";
import { FAR, FLOOR, FakeWorld, give, order, press, quietSim, run, seconds, use } from "./sim-fake-world";

/** An hour of clumsy play: walking, digging, placing, crafting, a night with company. */
function play(sim: Sim, from: number, ticks: number): void {
  const r = new Rng(from);
  let hold = press({}), commands: Command[] = [];
  for (let i = 0; i < ticks; i++) {
    if (i % 20 === 0) hold = press({ moveX: r.range(-1, 1), moveZ: r.range(-1, 1), jump: r.chance(0.2), sprint: r.chance(0.4), crouch: r.chance(0.1), primary: r.chance(0.5), secondary: r.chance(0.4), slot: r.int(0, 8), yaw: r.range(-3, 3), pitch: r.range(-1.4, 0.6) });
    if (i % 90 === 0) commands = [{ type: "moveStack", from: r.int(0, 49), to: r.int(0, 60), count: r.int(1, 64) }, { type: "craft", all: r.chance(0.5) }, { type: "layRecipe", recipe: "oak_planks", all: false }];
    sim.step(hold, commands); commands = [];
  }
}
const start = () => {
  const w = new FakeWorld(3), sim = new Sim({ world: w, mode: "journey", spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 }, waylamps: FAR });
  ["stone_pickaxe", "oak_log", "torch", "bow", "bread", "water_bucket", "bone", "dirt", "powder_keg"].forEach((k, i) => give(sim, i, k, [1, 40, 30, 1, 9, 1, 9, 60, 3][i])); give(sim, 10, "arrow", 40); sim.dayTick = Math.round(0.45 * DAY_TICKS);
  return { w, sim };
};

const reopen = (w: FakeWorld, saved: unknown): Sim => { const sim = new Sim({ world: w, mode: "journey", spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 }, waylamps: FAR }); sim.restore(saved); return sim; };

describe("the same every time", () => {
  it("two runs with the same input agree in every number, blocks and creatures", () => {
    const a = start(), b = start(); play(a.sim, 9, 12000); play(b.sim, 9, 12000);
    expect(a.sim.hash()).toBe(b.sim.hash()); expect(a.w.digest()).toBe(b.w.digest()); expect(a.sim.creatures.length + a.sim.stats.placed).toBeGreaterThan(0);
  }, 300_000);
  it("a save in the middle goes on exactly as the game that was never closed", () => {
    const a = start(); play(a.sim, 4, 6000); const saved = JSON.parse(JSON.stringify(a.sim.snapshot())) as SimSnapshot, w = new FakeWorld(3); for (const [k, s] of a.w.cells) { const [x, y, z] = k.split(",").map(Number); w.setBlock(x, y, z, s); }
    const b = reopen(w, saved); expect(b.hash()).toBe(a.sim.hash());
    play(a.sim, 5, 6000); play(b, 5, 6000); expect(b.hash()).toBe(a.sim.hash()); expect(w.digest()).toBe(a.w.digest());
  }, 300_000);
});

describe("what a save holds", () => {
  it("chests, a furnace at work, worn things, plants, kegs, a tame wolf that sits", () => {
    const w = new FakeWorld(), sim = quietSim(w); give(sim, 0, "chest"); use(sim, 0.5, FLOOR + 1, -1.5); give(sim, 0, "furnace"); use(sim, 2.5, FLOOR + 1, -1.5);
    use(sim, 0.5, FLOOR + 1.4, -1.2); give(sim, 0, "iron_axe", 1, 31); order(sim, { type: "sendStack", from: 0 }, { type: "closeContainer" });
    use(sim, 2.5, FLOOR + 1.4, -1.05); give(sim, 0, "raw_iron", 3); give(sim, 1, "coal", 1); order(sim, { type: "moveStack", from: 0, to: FURNACE.input, count: 3 }, { type: "moveStack", from: 1, to: FURNACE.fuel, count: 1 }, { type: "closeContainer" }); run(sim, seconds(15));
    const c = sim.addCreature("wolf", 3.5, FLOOR + 1, 3.5); sim.befriended(c); c.sit = true; w.put(5, FLOOR + 1, 5, "oak_sapling"); sim.planted(5, FLOOR + 1, 5); sim.setBlock(7, FLOOR + 1, 7, makeState(BLOCK.powder_keg), 0); sim.lightKeg(7, FLOOR + 1, 7, 1); give(sim, SLOT.armor + 1, "diamond_chestplate", 1, 12);
    const s = JSON.parse(JSON.stringify(sim.snapshot())) as SimSnapshot, back = reopen(w, s);
    expect(back.containerAt(0, FLOOR + 1, -2)[0]).toEqual({ item: "iron_axe", count: 1, wear: 31 }); const f = back.furnaceAt(2, FLOOR + 1, -2); expect(f.slots[2]).toEqual({ item: "iron_ingot", count: 1 }); expect(f.burn).toBeGreaterThan(0);
    expect(back.creatures.find((o) => o.friend)).toMatchObject({ kind: "wolf", friend: true, sit: true, owner: "me" }); expect([back.grows.size, back.kegs.size]).toEqual([1, 1]); expect(back.player.slots[SLOT.armor + 1]?.wear).toBe(12); expect(JSON.stringify(s).length).toBeLessThan(40000);
  });
  it("a full house with thirty chests stays small", () => {
    const w = new FakeWorld(), sim = quietSim(w); for (let i = 0; i < 30; i++) { sim.setBlock(i, FLOOR + 1, 5, makeState(BLOCK.chest), 1); sim.containerAt(i, FLOOR + 1, 5).fill({ item: "diamond_chestplate", count: 1, wear: 100 }); }
    expect(JSON.stringify(sim.snapshot()).length).toBeLessThan(120000);
  });
  it("a save of the first game is known as one and refused, not mangled; broken ones too", () => {
    const s = quietSim().snapshot(), w = () => new FakeWorld();
    expect(isOldSave({ v: 1 })).toBe(true); expect(isOldSave(s)).toBe(false);
    for (const bad of [{ ...s, v: 1 }, { ...s, v: 99 }, {}, null, "x", { ...s, player: { ...s.player, health: NaN } }, { ...s, creatures: 5 }, { ...s, seed: 8 }]) expect(() => reopen(w(), bad)).toThrow();
    expect(() => reopen(w(), { ...s, v: 1 })).toThrow(/earlier test version/);
  });
  it("things this build does not know are left out instead of breaking the pack", () => {
    const sim = quietSim(), s = sim.snapshot(); s.player.slots[3] = { item: "from_the_future", count: 3 }; s.player.slots[4] = { item: "dirt", count: 3 };
    const b = reopen(new FakeWorld(), s); expect([b.player.slots[3], b.player.slots[4]?.count]).toEqual([null, 3]);
  });
});
