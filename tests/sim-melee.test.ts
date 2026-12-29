import { expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, STRIKE_TICKS } from "../src/contract";
import { itemDef } from "../src/content/items";
import { CREATURES } from "../src/content/creatures";
import { holdsOf } from "../src/actors/people/own";
import { ACTS } from "../src/actors/people/acts";
import { FakeWorld, FLOOR, quietSim, give, run } from "./sim-fake-world";

function scene() {
  const w = new FakeWorld(), sim = quietSim(w), p = sim.player;
  sim.dayTick = 14000;
  give(sim, 0, "iron_sword");
  // Its near surface is 1.48 m from the hand's aiming ray.
  const c = sim.addCreature("zombie", .5, FLOOR + 1, -1.28);
  c.ground = true;
  return { w, sim, p, c };
}

it("starts a swing immediately but delivers one tap at the blade's contact frame", () => {
  const { sim, c, p } = scene(), health = c.health;
  run(sim, 1, { primary: true });
  expect(p.action).toBe("strike");
  expect(sim.meleeAim?.id).toBe(c.id);
  run(sim, STRIKE_TICKS - 1);
  expect(c.health).toBe(health);
  expect(sim.drain().some(e => e.type === "hit")).toBe(false);
  c.vz = 3;
  const front = c.z + CREATURES.zombie.half;
  run(sim, 1);
  expect(c.health).toBe(health - itemDef("iron_sword")!.tool!.damage);
  const hit = sim.drain().filter(e => e.type === "hit");
  expect(hit).toHaveLength(1);
  expect(hit[0]).toMatchObject({ striker: p.id, target: c.id });
  expect(hit[0].x).toBeCloseTo(p.x);
  expect(hit[0].z).toBeCloseTo(front);
  expect(hit[0].y).toBeCloseTo(p.y + 1.62);
  expect(c.vz).toBeLessThan(-2);
  run(sim, 20);
  expect(sim.drain().some(e => e.type === "hit")).toBe(false);
});

it.each(["wall", "turn", "out of reach", "other tool", "different creature", "tamed"] as const)(
  "does not spend durability or confirm a cancelled blow (%s)", why => {
    const { sim, w, p, c } = scene(), health = c.health;
    give(sim, 1, "iron_axe");
    const held = structuredClone(p.slots.slice(0, 2));
    run(sim, 1, { primary: true });
    if (why === "wall") w.put(0, FLOOR + 2, -1, "stone");
    if (why === "out of reach") c.z = -4.5;
    if (why === "tamed") c.friend = true;
    if (why === "different creature") sim.addCreature("skeleton", .5, FLOOR + 1, -.7);
    run(sim, STRIKE_TICKS, { slot: why === "other tool" ? 1 : 0, yaw: why === "turn" ? 1.3 : 0 });
    expect(c.health).toBe(health);
    expect(p.slots.slice(0, 2)).toEqual(held);
    expect(sim.drain().some(e => e.type === "hit")).toBe(false);
  }
);

it("uses the nearest body surface even if a farther creature spawned first", () => {
  const { sim, c } = scene(), close = sim.addCreature("skeleton", .5, FLOOR + 1, -.8);
  run(sim, 1, { primary: true });
  expect(sim.meleeAim?.id).toBe(close.id);
  expect(c.health).toBe(CREATURES.zombie.health);
  run(sim, STRIKE_TICKS);
  expect(sim.drain().find(e => e.type === "hit")?.target).toBe(close.id);
});

it("lets a sword miss the side of a creature without mining the wall behind it", () => {
  const { sim, w, c, p } = scene();
  c.x = p.x + CREATURES.zombie.half + .09;
  w.put(0, FLOOR + 2, -3, "dirt");
  run(sim, 1, { primary: true });
  expect(sim.meleeAim).toBeNull();
  expect(p.action).toBe("strike");
  expect(p.dig).toBeNull();
  run(sim, STRIKE_TICKS);
  expect(sim.drain().some(e => e.type === "hit" || e.type === "digProgress")).toBe(false);
});

it("still cuts through a clump of short grass on a quick sword press", () => {
  const { sim, w, c } = scene();
  c.x = 4;
  w.put(0, FLOOR + 1, -1, "short_grass");
  run(sim, 4, { primary: true, pitch: -.8 });
  expect(w.get(0, FLOOR + 1, -1)).toBe(0);
});

it("times a strike with a carried block to the same contact as a punch", () => {
  const pose = (actionTime: number) => holdsOf({ action: "strike", actionTime }, "dirt", true).R!;
  expect(pose(STRIKE_AT).at[2]).toBeGreaterThan(pose(0).at[2] + .15);
  expect(pose(STRIKE_SECONDS).at[2]).toBeCloseTo(pose(0).at[2]);
});

it("crosses the sight line in first person on the same beat as the full-body cut", () => {
  const pose = (actionTime: number) => holdsOf({ action: "strike", actionTime }, "iron_sword").R!;
  const { at, far } = pose(STRIKE_AT);
  expect(at[0] + far[0] * .4).toBeCloseTo(0, 2);
  expect(at[1] + far[1] * .4).toBeCloseTo(0, 2);
  expect(pose(STRIKE_AT / 3).far[0]).toBeGreaterThan(0);
  expect(pose(STRIKE_AT * 2).far[0]).toBeLessThan(far[0]);
  expect(ACTS.cut.duration).toBe(STRIKE_SECONDS);
  expect(ACTS.cut.keys?.some(k => Math.abs(k.t * ACTS.cut.duration - STRIKE_AT) < 1e-6)).toBe(true);
});
