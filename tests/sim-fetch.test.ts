/** The original drop stays in the world for the whole trip, with its count and wear intact. */
import { describe, expect, it } from "vitest";
import { decodePicture, encodeCreature, encodePicture, encodeThing, selfOf } from "../src/net/picture";
import { PACK } from "../src/contract";
import { countOf } from "../src/sim/inventory";
import { FLOOR, FakeWorld, order, quietSim, run } from "./sim-fake-world";

const pick = { item: "diamond_pickaxe", count: 1, wear: 27 };
function ready() {
  const world = new FakeWorld(), sim = quietSim(world);
  const wolf = sim.addCreature("wolf", 1.6, FLOOR + 1, 0.8);
  sim.befriended(wolf);
  sim.player.slots[0] = { ...pick };
  const cast = (count = 1) => order(sim, { type: "dropStack", slot: 0, count });
  return { sim, wolf, cast, world };
}
function midTrip() {
  const r = ready();
  r.cast();
  for (let i = 0; i < 90 && !r.sim.drops[0]?.fetch?.carrying; i++) run(r.sim, 3);
  expect(r.sim.drops[0]?.fetch?.carrying).toBe(true);
  return r;
}

describe("fetch", () => {
  it("a following wolf runs after a thrown pick, shows it once, then returns it with its wear", () => {
    const { sim, wolf } = midTrip(), frame = sim.view(0);
    expect(wolf.z).toBeLessThan(-1);
    expect(frame.actors.find((a) => a.kind === "wolf")?.held).toBe(pick.item);
    expect(frame.drops).toHaveLength(0);
    expect(countOf(sim.player.slots, pick.item)).toBe(0);
    expect(sim.drops).toHaveLength(1);
    run(sim, 150);
    expect(sim.drops).toEqual([]);
    expect(sim.player.slots[0]).toEqual(pick);
    expect(sim.view(0).actors.find((a) => a.kind === "wolf")?.held).toBeNull();
  });

  it("catches up while the thrower walks away", () => {
    const { sim } = midTrip();
    run(sim, 300, { moveZ: 1, yaw: Math.PI });
    expect(sim.player.z).toBeGreaterThan(19);
    expect(sim.player.slots[0]).toEqual(pick);
    expect(sim.drops).toEqual([]);
  });

  it("wades across a channel on the way back", () => {
    const { sim, world } = midTrip();
    world.fill(-12, FLOOR, 1, 12, FLOOR, 1, "water");
    sim.player.z = 4.5;
    run(sim, 300);
    expect(sim.player.slots[0]).toEqual(pick);
  });

  it("goes around a fence to make the handoff", () => {
    const { sim, world, wolf } = midTrip();
    world.fill(-2, FLOOR + 1, 0, 1, FLOOR + 1, 0, "oak_fence");
    sim.player.z = 1.35;
    run(sim, 300);
    expect(wolf.z).toBeGreaterThan(0.8);
    expect(sim.player.slots[0]).toEqual(pick);
  });

  it("retrieves a floating tool from the pond", () => {
    const { sim, world, cast } = ready();
    world.fill(-8, FLOOR - 2, -10, 8, FLOOR, -2, "water");
    cast(); run(sim, 125);
    expect(sim.drops[0].ground).toBe(false);
    expect(sim.drops[0].z).toBeLessThan(-1);
    run(sim, 200);
    expect(sim.player.slots[0]).toEqual(pick);
  });

  it("returns a pick even if its owner mounts a horse", () => {
    const { sim } = midTrip();
    const horse = sim.addCreature("horse", sim.player.x, FLOOR + 1, sim.player.z);
    sim.befriended(horse); sim.player.ride = horse.id;
    run(sim, 180);
    expect(sim.player.ride).toBe(horse.id);
    expect(sim.player.slots[0]).toEqual(pick);
  });

  it("leaves the single intact drop behind when the thrower teleports away", () => {
    const { sim } = midTrip();
    const { x, z } = sim.drops[0];
    sim.player.z += 50;
    run(sim, 90);
    expect(sim.drops).toHaveLength(1);
    expect(sim.drops[0]).toMatchObject(pick);
    expect(sim.drops[0].fetch).toBeUndefined();
    expect(Math.hypot(sim.drops[0].x - x, sim.drops[0].z - z)).toBeLessThan(1);
  });

  it("restores a trip in a solo save and cannot award a second pick", () => {
    const { sim } = midTrip(), other = quietSim();
    other.restore(JSON.parse(JSON.stringify(sim.snapshot())));
    run(other, 180); run(sim, 180);
    expect(other.drops).toEqual([]);
    expect(other.player.slots.filter((s) => s?.item === pick.item)).toEqual([pick]);
    expect(other.hash()).toBe(sim.hash());
  });

  it("tells guests which wolf is carrying the pick without changing loose items beside it", () => {
    const { sim, wolf } = midTrip(), drop = sim.drops[0];
    const loose = sim.toss("stick", 3, 5.5, FLOOR + 1, 0);
    const bytes = encodePicture({ tick: sim.tick, dayTick: 0, days: 1, self: selfOf(sim.player, 11, 0, null), gone: [],
      things: [encodeThing(drop, 1, 1), encodeCreature(wolf), encodeThing(loose, 3, 2)] });
    const { things } = decodePicture(bytes);
    expect(things[0]).toMatchObject({ kind: "thing", item: pick.item, carrier: wolf.id });
    expect(things[1]).toMatchObject({ kind: "wolf", id: wolf.id, friend: true });
    expect(things[2]).toMatchObject({ kind: "thing", item: "stick", count: 3 });
    expect(things[2].carrier).toBeUndefined();
  });

  it("returns a single stick but leaves a whole stack, ordinary loot and other tools alone", () => {
    const { sim, cast } = ready();
    sim.player.slots[0] = { item: "stick", count: 1 };
    cast(); run(sim, 280); expect(countOf(sim.player.slots, "stick")).toBe(1);
    sim.player.slots[0] = { item: "stick", count: 10 };
    cast(10); run(sim, 220); expect(countOf(sim.player.slots, "stick")).toBe(0);
    sim.toss("diamond_pickaxe", 1, 4, FLOOR + 1.2, 0, false);
    sim.player.slots[0] = { item: "iron_shovel", count: 1 };
    cast(); run(sim, 180); expect(sim.drops.map((d) => d.item)).toEqual(["stick", pick.item, "iron_shovel"]);
  });

  it.each(["wild", "sitting", "pup", "other", "fighting"])("a %s wolf leaves a throw alone", (state) => {
    const { sim, wolf, cast } = ready();
    if (state === "wild") wolf.friend = false;
    if (state === "sitting") wolf.sit = true;
    if (state === "pup") wolf.young = 200;
    if (state === "other") wolf.owner = "elsewhere";
    if (state === "fighting") wolf.prey = 123;
    cast(); run(sim, 240);
    expect(sim.drops[0]).toMatchObject(pick);
    expect(sim.drops[0].fetch).toBeUndefined();
  });

  it.each(["sit", "gone", "hurt", "full"])("an interruption (%s) leaves the tool where the wolf put it down", (why) => {
    const { sim, wolf } = midTrip();
    if (why === "sit") wolf.sit = true;
    if (why === "gone") sim.creatures.length = 0;
    if (why === "hurt") wolf.fire = 3;
    if (why === "full") for (let i = 0; i < PACK; i++) sim.player.slots[i] = { item: "stick", count: 64 };
    run(sim, 120);
    expect(sim.drops).toHaveLength(1);
    expect(sim.drops[0]).toMatchObject(pick);
    expect(sim.drops[0].fetch).toBeUndefined();
    expect(sim.view(0).drops).toHaveLength(1);
  });
});
