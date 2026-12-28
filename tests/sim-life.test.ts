/** Hearts, food, breath, fire, armor, shield, a faint, beds and the night. */
import { describe, expect, it } from "vitest";
import { MOST, SLOT } from "../src/contract";
import { armorPoints, itemDef, softened } from "../src/content/items";
import { harm } from "../src/sim/vitals";
import { FLOOR, FakeWorld, aimAt, give, have, lying, order, quietSim, run, seconds, use } from "./sim-fake-world";
import { DAY_TICKS } from "../src/contract";

const drop = (height: number, under = "stone") => {
  const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
  w.put(0, FLOOR, 0, under);
  Object.assign(p, { y: FLOOR + 1 + height, ground: false, peak: FLOOR + 1 + height, vy: 0 });
  run(sim, seconds(3));
  return sim.drain().reduce((n, e) => n + (e.type === "hurt" && e.by === "fall" ? e.amount : 0), 0);
};

describe("a fall", () => {
  it("costs a point for every metre past the third", () => {
    expect([1, 3, 4, 5, 8, 12].map((h) => drop(h))).toEqual([0, 0, 1, 2, 5, 9]);
  });
  it("does nothing on hay or wool, and nothing in water", () => {
    expect(drop(15, "hay_bale")).toBe(0);
    const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
    w.fill(-1, FLOOR - 2, -1, 1, FLOOR, 1, "water");
    Object.assign(p, { y: FLOOR + 20, ground: false, peak: FLOOR + 20 });
    run(sim, seconds(2));
    expect(p.health).toBe(MOST.health);
  });
  it("does nothing in water that is only a block deep, however fast it was, and splashes", () => {
    for (const height of [6, 13.6, 20, 31]) {
      const w = new FakeWorld(), sim = quietSim(w), p = sim.player; w.fill(-1, FLOOR, -1, 1, FLOOR, 1, "water");
      Object.assign(p, { y: FLOOR + height, ground: false, peak: FLOOR + height }); run(sim, seconds(2.5));
      expect(p.health, `${height}`).toBe(MOST.health); expect(sim.drain().filter((e) => e.type === "splash").length, `${height}`).toBe(1);
    }
  });
  it("from 24 metres is a faint, and nothing in Creative", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.put(0, FLOOR, 0, "stone");
    Object.assign(sim.player, { y: FLOOR + 25, ground: false, peak: FLOOR + 25 });
    run(sim, seconds(3));
    expect(sim.stats.faints).toBe(1);
    const free = quietSim(new FakeWorld(), "workshop");
    Object.assign(free.player, { y: FLOOR + 30, ground: false, peak: FLOOR + 30, flying: false });
    run(free, seconds(3));
    expect([free.player.health, free.stats.faints]).toEqual([MOST.health, 0]);
  });
});

describe("food", () => {
  it("running makes hungry, standing about does not, and a hungry maker cannot run", () => {
    const still = quietSim(), runs = quietSim();
    run(still, seconds(120)); expect(still.player.food).toBe(MOST.food);
    run(runs, seconds(120), { moveZ: 1, sprint: true });
    expect(runs.player.food).toBeLessThan(18); expect(runs.player.food).toBeGreaterThan(8);
    runs.player.food = 5; runs.player.lasting = 0;
    const from = runs.player.z; run(runs, 60, { moveZ: 1, sprint: true });
    expect(Math.abs(runs.player.z - from)).toBeLessThan(4.7);
  });
  it("well fed, health comes back, and quicker while something lasting is in the belly", () => {
    const slow = quietSim(), quick = quietSim();
    Object.assign(slow.player, { health: 10, food: 20, lasting: 0 }); Object.assign(quick.player, { health: 10, food: 20, lasting: 10 });
    run(slow, seconds(9)); run(quick, seconds(3.2));
    expect(slow.player.health).toBe(12); expect(quick.player.health).toBe(13);
    const hungry = quietSim(); Object.assign(hungry.player, { health: 10, food: 17 });
    run(hungry, seconds(20)); expect(hungry.player.health).toBe(10);
  });
  it("starving stops at the last heart", () => {
    const sim = quietSim(); Object.assign(sim.player, { food: 0, lasting: 0, health: 5 });
    run(sim, seconds(60));
    expect(sim.player.health).toBe(2); expect(sim.stats.faints).toBe(0);
  });
  it("a meal takes a moment, fills up, and leaves its bowl; nobody eats when full", () => {
    const sim = quietSim(), p = sim.player;
    give(sim, 0, "mushroom_stew"); give(sim, 1, "cooked_beef", 2);
    order(sim, { type: "eat", slot: 1 });
    expect([p.meal, sim.notice?.id]).toEqual([null, "not_hungry"]);
    p.food = 6; p.lasting = 0;
    order(sim, { type: "eat", slot: 1 });
    run(sim, seconds(1)); expect(p.food).toBe(6);
    run(sim, seconds(1)); expect(p.food).toBe(14); expect(p.lasting).toBeGreaterThan(8); expect(have(sim, "cooked_beef")).toBe(1);
    order(sim, { type: "eat", slot: 0 }); run(sim, seconds(2));
    expect(p.slots[0]).toEqual({ item: "bowl", count: 1 });
  });
  it("holding the button with bread in hand eats it, one after the other until full; letting go stops it", () => {
    const sim = quietSim(), eat = { secondary: true, pitch: 1.2 }; sim.player.food = 10; give(sim, 0, "bread", 5);
    run(sim, seconds(1), eat); run(sim, 1, { pitch: 1.2 }); expect(sim.player.meal).toBeNull(); expect(have(sim, "bread")).toBe(5);
    run(sim, seconds(2), eat); expect(have(sim, "bread")).toBe(4);
    run(sim, seconds(12), eat); expect(have(sim, "bread")).toBe(3); expect(sim.player.food).toBe(20);
  });
});

describe("air, fire and tight places", () => {
  it("breath lasts fifteen seconds under water, then it costs a heart a second", () => {
    const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
    w.fill(-2, FLOOR + 1, -2, 2, FLOOR + 6, 2, "water"); w.fill(-1, FLOOR + 4, -1, 1, FLOOR + 4, 1, "stone"); p.lasting = 0;
    run(sim, seconds(14), { crouch: true });
    expect(p.health).toBe(MOST.health); expect(p.air).toBeLessThan(0.1);
    run(sim, seconds(5), { crouch: true });
    expect(p.health).toBeLessThanOrEqual(MOST.health - 6); expect(p.health).toBeGreaterThan(MOST.health - 12);
    expect(sim.drain().some((e) => e.type === "hurt" && e.by === "drown")).toBe(true);
  });
  it("lava bites hard and sets clothes on fire, water puts it out", () => {
    const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
    w.put(0, FLOOR, 0, "lava"); w.put(0, FLOOR - 1, 0, "stone");
    run(sim, seconds(1));
    expect(p.health).toBeLessThanOrEqual(MOST.health - 4); expect(p.fire).toBeGreaterThan(0);
    w.put(0, FLOOR, 0, "stone"); w.put(0, FLOOR + 1, 0, "water"); Object.assign(p, { y: FLOOR + 1, vy: 0 });
    run(sim, 10); expect(p.fire).toBe(0);
  });
  it("a cactus pricks and sand over the head takes the breath away", () => {
    const w = new FakeWorld(7), sim = quietSim(w), p = sim.player;
    w.put(1, FLOOR, 0, "sand"); w.put(1, FLOOR + 1, 0, "cactus");
    run(sim, seconds(2), { moveX: 1 });
    expect(p.health).toBeLessThan(MOST.health);
    const s2 = quietSim(new FakeWorld()); (s2.world as FakeWorld).fill(-1, FLOOR + 1, -1, 1, FLOOR + 3, 1, "sand");
    run(s2, seconds(2)); expect(s2.player.health).toBeLessThan(MOST.health);
  });
});

describe("armor and shield", () => {
  const PIECE = ["helmet", "chestplate", "leggings", "boots"];
  it("a full set of iron stops most of a blow and wears; diamond stops more", () => {
    for (const made of ["leather", "iron", "diamond"]) {
      const sim = quietSim(), p = sim.player;
      PIECE.forEach((k, i) => give(sim, SLOT.armor + i, `${made}_${k}`));
      const points = armorPoints(PIECE.map((k) => `${made}_${k}`));
      expect(sim.hud().armor).toBe(points);
      harm(sim, p, 10, "hit", 3, 0);
      expect(MOST.health - p.health).toBeCloseTo(softened(10, points), 5);
      expect(p.slots.slice(SLOT.armor, SLOT.offhand).every((s) => s!.wear! >= 1)).toBe(true);
    }
  });
  it("half a second passes between two blows", () => {
    const sim = quietSim(), p = sim.player;
    expect(harm(sim, p, 4)).toBe(true); expect(harm(sim, p, 4)).toBe(false);
    run(sim, seconds(0.6)); expect(harm(sim, p, 4)).toBe(true);
  });
  it("a raised shield stops what comes from the front, not from behind", () => {
    const sim = quietSim(), p = sim.player;
    give(sim, SLOT.offhand, "shield");
    run(sim, seconds(0.4), { secondary: true, yaw: 0, pitch: -0.5 });
    expect(harm(sim, p, 6, "hit", p.x, p.z - 3)).toBe(false);
    expect(p.slots[SLOT.offhand]?.wear).toBeGreaterThan(0);
    run(sim, seconds(0.6), { secondary: true, yaw: 0, pitch: -0.5 });
    expect(harm(sim, p, 6, "hit", p.x, p.z + 3)).toBe(true);
  });
});

describe("a faint", () => {
  it("leaves every single thing where it happened, with its wear, and wakes at camp", () => {
    const sim = quietSim(), p = sim.player;
    give(sim, 0, "iron_pickaxe", 1, 77); give(sim, 12, "cobblestone", 40); give(sim, SLOT.armor, "iron_helmet"); give(sim, SLOT.grid, "oak_log", 3);
    p.x = 30.5; p.health = 1;
    harm(sim, p, 5);
    expect(p.slots.every((s) => s === null)).toBe(true);
    expect([lying(sim, "iron_pickaxe"), lying(sim, "cobblestone"), lying(sim, "iron_helmet"), lying(sim, "oak_log")]).toEqual([1, 40, 1, 3]);
    expect([p.health, p.food]).toEqual([MOST.health, MOST.food]);
    expect(Math.abs(p.x)).toBeLessThan(3);
    expect(p.fallen).toMatchObject({ x: 30.5 }); expect(sim.notice?.id).toBe("pack_there");
    // Back where it happened, everything is picked up again.
    p.x = 30.5; p.y = FLOOR + 1; run(sim, seconds(4));
    expect(p.slots.find((s) => s?.item === "iron_pickaxe")).toEqual({ item: "iron_pickaxe", count: 1, wear: 77 });
    expect(have(sim, "cobblestone")).toBe(40);
    expect(p.fallen).toBeNull();
  });
  it("shows the way back for as long as something lies there, and promises nothing to whoever carried nothing", () => {
    const sim = quietSim(), p = sim.player, fall = (x: number) => { sim.notice = null; p.x = x; p.y = p.peak = FLOOR + 1; p.health = 1; p.shield = 0; harm(sim, p, 5); return sim.drain().find((e) => e.type === "fainted"); };
    expect(fall(60.5)).not.toHaveProperty("lost"); expect([p.fallen, sim.notice]).toEqual([null, null]);
    give(sim, 0, "iron_pickaxe"); give(sim, 1, "dirt", 5);
    expect(fall(60.5)).toMatchObject({ lost: true }); expect(p.fallen).toMatchObject({ x: 60.5, minutes: 30 });
    run(sim, seconds(90)); expect(p.fallen).toMatchObject({ x: 60.5, minutes: 29 });
    // Dead again with an empty pack: the way still leads to the first place.
    expect(fall(20.5)).toMatchObject({ lost: true }); expect(p.fallen).toMatchObject({ x: 60.5 });
    // Dead again with something in it: first to the last place, and then to the one before.
    give(sim, 0, "coal", 2);
    fall(30.5); expect(p.fallen).toMatchObject({ x: 30.5, minutes: 30 });
    p.x = 30.5; p.y = FLOOR + 1; run(sim, seconds(3));
    expect(have(sim, "coal")).toBe(2); expect(p.fallen).toMatchObject({ x: expect.closeTo(60.5, 0) });
    // Not a step nearer than half an hour lasts, it is gone with the things.
    for (const d of sim.drops) d.age = 1799; run(sim, seconds(3));
    expect([lying(sim, "iron_pickaxe"), p.fallen]).toEqual([0, null]);
  }, 60_000);
  it("what fell lies there for half an hour, other things five minutes", () => {
    const sim = quietSim(), p = sim.player;
    give(sim, 0, "diamond", 2); p.x = 60.5; p.health = 1; harm(sim, p, 5);
    sim.toss("dirt", 1, 40, FLOOR + 1, 0);
    run(sim, seconds(6 * 60));
    expect([lying(sim, "diamond"), lying(sim, "dirt")]).toEqual([2, 0]);
  }, 300_000);
});

describe("beds and the night", () => {
  const abed = (phase: number) => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "bed"); use(sim, 0.5, FLOOR + 1, -1.5);
    sim.dayTick = Math.round(phase * DAY_TICKS);
    return { w, sim };
  };
  it("without a bed the key for it says what is missing", () => {
    const sim = quietSim(); order(sim, { type: "rest" }); expect([sim.notice?.id, sim.player.rest]).toEqual(["rest_no_bed", 0]);
  });
  it("by day a touch only makes it home", () => {
    const { sim } = abed(0.2);
    use(sim, 0.5, FLOOR + 1.4, -1.5);
    expect([sim.player.rest, sim.notice?.id]).toEqual([0, "rest_day"]);
    expect(Math.abs(sim.player.home.z + 2)).toBeLessThan(2);
  });
  it("at night it takes three seconds to the morning", () => {
    const { sim } = abed(0.6), days = sim.days;
    use(sim, 0.5, FLOOR + 1.4, -1.5);
    expect(sim.player.rest).toBeGreaterThan(0);
    run(sim, seconds(3.2));
    expect([sim.player.rest, sim.days]).toEqual([0, days + 1]);
    expect(sim.phase).toBeLessThan(0.02);
  });
  it("nobody sleeps while something of the night is near", () => {
    const { sim } = abed(0.6);
    sim.addCreature("zombie", 4.5, FLOOR + 1, 3.5);
    sim.beginRest(sim.player, { x: 0, y: FLOOR + 1, z: -2 });
    expect([sim.player.rest, sim.notice?.id]).toEqual([0, "rest_watched"]);
  });
  it("whoever faints wakes at their bed, and at camp once the bed is gone", () => {
    const { w, sim } = abed(0.2), p = sim.player;
    p.x = 0.5; w.fill(38, FLOOR + 1, 0, 38, FLOOR + 1, 0, "air");
    use(sim, 0.5, FLOOR + 1.4, -1.5);
    p.home = { x: 20.5, y: FLOOR + 1, z: 20.5 };
    w.put(20, FLOOR + 1, 20, "bed", 0); w.put(21, FLOOR + 1, 20, "bed", 4);
    p.health = 1; harm(sim, p, 5);
    expect(Math.hypot(p.x - 20.5, p.z - 20.5)).toBeLessThan(3);
    w.put(20, FLOOR + 1, 20, "air"); w.put(21, FLOOR + 1, 20, "air");
    p.shield = 0; p.health = 1; harm(sim, p, 5);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(3);
    expect(aimAt(sim, 0, 0, 0).yaw).toBeTypeOf("number");
    expect(itemDef("bed")).toBeDefined();
  });
  it("a day is twenty minutes, with its night in the second half", () => {
    const sim = quietSim();
    expect(DAY_TICKS).toBe(20 * 60 * 60);
    sim.dayTick = Math.round(0.25 * DAY_TICKS); run(sim, 1); expect(sim.daylight).toBeGreaterThan(0.95);
    sim.dayTick = Math.round(0.75 * DAY_TICKS); run(sim, 1); expect(sim.daylight).toBeLessThan(0.15);
  });
});
