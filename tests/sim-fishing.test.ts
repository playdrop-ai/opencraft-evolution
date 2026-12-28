/** Rod, hook, timing, saves and the authoritative catch. */
import { describe, expect, it } from "vitest";
import { SLOT } from "../src/contract";
import { itemDef } from "../src/content/items";
import { BITE, biting } from "../src/sim/tuning";
import { createFurnace, tendFurnace } from "../src/sim/furnace";
import { decodePicture, encodeMaker, encodePicture, selfOf } from "../src/net/picture";
import { FLOOR, FakeWorld, aimAt, give, have, lying, quietSim, run, seconds } from "./sim-fake-world";

function pier(school = false) {
  const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
  w.fill(-2, FLOOR - 1, -9, 2, FLOOR, -2, "water");
  give(sim, 0, "fishing_rod");
  if (school) sim.addCreature("fish", 1.5, FLOOR + 0.3, -4.5);
  const aim = aimAt(sim, 0.5, FLOOR + 1, -4.5);
  const cast = () => run(sim, 1, { ...aim, secondary: true });
  const strike = () => { run(sim, p.fishing!.wait - p.fishing!.age); cast(); };
  return { w, sim, p, cast, strike, aim };
}

describe("fishing", () => {
  it("lets the same float dip again after a miss and a held button never reels it in", () => {
    const { sim, p, aim, cast } = pier();
    cast();
    const line = p.fishing!;
    expect(line).toMatchObject({ x: 0.5, y: FLOOR + 0.9, z: -4.5, age: 0 });
    run(sim, line.wait + BITE + 3, { ...aim, secondary: true });
    expect(biting(line)).toBe(false);
    expect(sim.hud().notice?.id).not.toBe("fish_bite");
    expect(have(sim, "raw_trout")).toBe(0);
    run(sim, line.wait - 3);
    expect(biting(line)).toBe(true);
    run(sim, BITE - 1);
    expect(sim.hud().notice?.id).toBe("fish_bite");
    cast();
    expect(p.fishing).toBeNull(); expect(p.slots[0]?.wear).toBe(1);
    expect(have(sim, "raw_trout")).toBe(1);
    expect(sim.stats.found.raw_trout).toBe(1);
    expect(sim.seen.has("raw_trout")).toBe(true);
    run(sim, 10, { ...aim, secondary: true });
    expect(p.fishing).toBeNull();
    const f = createFurnace(0);
    f.slots[0] = p.slots.find((s) => s?.item === "raw_trout")!; f.slots[1] = { item: "coal", count: 1 };
    tendFurnace(f, seconds(11));
    expect(f.slots[2]).toEqual({ item: "cooked_trout", count: 1 });
    expect(itemDef("cooked_trout")?.meal).toBeTruthy();
  });
  it("makes a school worth seeking out and gives no fish or wear for reeling early", () => {
    const a = pier(), b = pier(true); a.cast(); b.cast();
    expect(b.p.fishing!.wait).toBeLessThan(a.p.fishing!.wait);
    run(a.sim, 12); a.cast();
    expect(a.p.fishing).toBeNull();
    expect(a.p.slots[0]?.wear ?? 0).toBe(0);
    expect(have(a.sim, "raw_trout")).toBe(0);
  });
  it("refuses a hidden surface and lava", () => {
    const a = pier(); a.w.put(0, FLOOR + 2, -1, "stone"); a.cast();
    expect(a.p.fishing).toBeNull();
    const b = pier(); b.w.put(0, FLOOR, -5, "lava"); b.cast();
    expect(b.p.fishing).toBeNull();
  });
  it.each(["cover", "pillar", "walk", "stow"])("releases the line on %s", (cause) => {
    const { sim, p, w, cast } = pier(); cast(); run(sim, 21);
    expect(p.fishing).not.toBeNull();
    if (cause === "cover") w.put(0, FLOOR + 1, -5, "stone");
    if (cause === "pillar") w.put(0, FLOOR + 2, -1, "stone");
    if (cause === "walk") p.x += 17;
    run(sim, 16, cause === "stow" ? { slot: 1 } : {});
    expect(p.fishing).toBeNull(); expect(have(sim, "raw_trout")).toBe(0);
  });
  it("lands a single catch in the world if every slot is full", () => {
    const { sim, cast, strike } = pier();
    for (let i = 1; i < SLOT.armor; i++) give(sim, i, "dirt", 64);
    cast(); strike();
    expect(lying(sim, "raw_trout")).toBe(1); expect(have(sim, "raw_trout")).toBe(0);
  });
  it("shares a cast, clears it on save and leaves catches to the room", () => {
    const { sim, p, cast, strike } = pier();
    sim.rules = "hands"; cast(); run(sim, 15);
    const self = selfOf(p, 11, 0, null);
    const pic = decodePicture(encodePicture({ tick: 17, dayTick: 0, days: 1, self, gone: [], things: [encodeMaker(p, false)] }));
    expect(pic.self.fishing).toEqual(p.fishing); expect(pic.things[0].fishing).toEqual(p.fishing);
    expect(sim.snapshot().player.fishing).toBeNull();
    strike();
    expect(have(sim, "raw_trout") + lying(sim, "raw_trout")).toBe(0);
    expect(p.slots[0]?.wear ?? 0).toBe(0);
  });
});
