/** The first evening of the classic on the real land, played by a bot with a person's inputs: nothing on that way is missing, and it takes about as long as it should. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS } from "../src/contract";
import { Bot, evening, iron, night } from "./evening-bot";

const MINUTE = 3600;
describe("the first evening", () => {
  it.each([1, 9])("gives somebody who knows the way a stone pickaxe, a furnace and torches long before dark (seed %i)", (seed) => {
    const b = new Bot(seed); evening(b);
    const { wood, wood_pickaxe, stone_pickaxe, furnace, torches } = b.marks;
    // Six logs with bare hands take twenty seconds and the way to the trees. Nobody has everything in the first minute either.
    expect(wood).toBeGreaterThan(18 * 60); expect(wood).toBeLessThan(2.5 * MINUTE);
    expect(wood_pickaxe).toBeLessThan(3.5 * MINUTE); expect(stone_pickaxe).toBeGreaterThan(MINUTE / 2); expect(stone_pickaxe).toBeLessThan(5 * MINUTE); expect(furnace).toBeLessThan(6 * MINUTE);
    expect(torches).toBeLessThan(7 * MINUTE); expect(b.sim.dayTick, "still light").toBeLessThan(DAY_TICKS / 2);
    expect(b.has("torch")).toBeGreaterThanOrEqual(4); expect(b.p.health).toBe(20);
    // The guide went along with it, and is at the shelter or further.
    b.wait(120);
    expect(["shelter", "bed", "night", "furnace", "meal"]).toContain(b.sim.hud().guide?.id);
  }, 600_000);
  it("lets them sit out the night in a hole in the rock, and find iron with the stone pickaxe", () => {
    const b = new Bot(1); evening(b); night(b);
    expect(b.sim.days).toBe(1); expect(b.p.health).toBe(20); expect(b.p.food).toBeGreaterThan(12); expect(b.sim.stats.faints).toBe(0);
    iron(b); expect(b.has("raw_iron")).toBeGreaterThanOrEqual(3);
  }, 900_000);
});
