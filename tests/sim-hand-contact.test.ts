import { expect, it } from "vitest";
import { STRIKE_TICKS } from "../src/contract";
import { HandMarks } from "../src/net/hand-marks";
import type { Track } from "../src/net/playout";
import { FakeWorld, FLOOR, give, quietSim, run } from "./sim-fake-world";

it("tracks the blade to the actual hit and releases it before the next stroke", () => {
  const sim = quietSim(), p = sim.player;
  give(sim, 0, "iron_sword");
  const c = sim.addCreature("zombie", p.x, p.y, p.z - 1.65);
  c.ground = true;
  run(sim, 1, { primary: true, pitch: -0.18 });
  const before = sim.view(1).actors[0].contact;
  expect(before).toBeDefined();
  c.z += .18;
  run(sim, STRIKE_TICKS);
  const hit = sim.drain().find(e => e.type === "hit" && e.striker === p.id);
  if (!hit || hit.type !== "hit") throw new Error("Expected a hit");
  const after = sim.view(1).actors[0].contact;
  // The zombie only just closed to range. The player's blade lands
  // before its windup finishes. Mid-swing damage has its own maul test.
  expect(p.hurt).toBe(0);
  expect(p.action).toBe("strike");
  expect(after).toEqual({ x: hit.x, y: hit.y, z: hit.z });
  expect(after?.z).toBeGreaterThan(before!.z);
  run(sim, 2);
  expect(sim.view(1).actors[0].contact).toEqual(after);
  run(sim, 38, { yaw: Math.PI });
  run(sim, 1, { primary: true });
  expect(sim.view(1).actors[0].contact).toBeUndefined();
});

it("keeps the pick on the front of a broken block through recoil in both views", () => {
  const terrain = new FakeWorld(), sim = quietSim(terrain), marks = new HandMarks(), track = {} as Track;
  terrain.put(0, FLOOR + 2, -1, "stone");
  give(sim, 0, "diamond_pickaxe");
  run(sim, 1, { primary: true });
  const start = sim.player.actionTick, me = sim.view(1).actors[0];
  expect(me.contact?.z).toBeCloseTo(0);
  const other = marks.at(track, me, start, terrain);
  expect(other).toEqual(me.contact);
  for (let i = 0; i < 120 && terrain.get(0, FLOOR + 2, -1); i++) run(sim, 1, { primary: true });
  expect(terrain.get(0, FLOOR + 2, -1)).toBe(0);
  const held = sim.view(1).actors[0];
  expect(held.contact).toEqual(other);
  expect(marks.at(track, held, start, terrain)).toEqual(other);
  run(sim, 18);
  expect(sim.view(1).actors[0].contact).toBeUndefined();
});

it("matches a delayed hit only to the correct friend's swing", () => {
  const sim = quietSim(), marks = new HandMarks(), track = {} as Track;
  const actor = { ...sim.view(1).actors[0], action: "strike" as const }, point = { x: 2, y: FLOOR + 2, z: -1 };
  marks.hit(track, 100 + STRIKE_TICKS, point);
  expect(marks.at(track, actor, 100, sim.world)).toBe(point);
  expect(marks.at({} as Track, actor, 100, sim.world)).toBeUndefined();
  expect(marks.at(track, actor, 125, sim.world)).toBeUndefined();
});


it.each(["iron_sword", "wood_axe", "stone_pickaxe"])("swings %s through air without hitting a body beyond the working edge", held => {
  const sim = quietSim(), p = sim.player;
  give(sim, 0, held);
  const enemy = sim.addCreature("zombie", p.x, p.y, p.z - 2.56);
  const hp = enemy.health, first = structuredClone(p.slots[0]);
  run(sim, 1, { primary: true });
  expect(sim.meleeAim).toMatchObject({ id: enemy.id, inReach: false });
  run(sim, STRIKE_TICKS);
  const me = sim.view(1).actors[0];
  expect(me.action).toBe("strike");
  expect(me.missed).toBe(true);
  expect(me.contact).toBeUndefined();
  expect(enemy.health).toBe(hp);
  expect(p.slots[0]).toEqual(first);
  expect(sim.drain().some(e => e.type === "hit")).toBe(false);
});

it("locks the intended target on the press and measures reach when the blade lands", () => {
  const sim = quietSim(), p = sim.player;
  give(sim, 0, "iron_sword");
  const c = sim.addCreature("zombie", p.x, p.y, p.z - 1.95);
  c.ground = true;
  run(sim, 1, { primary: true });
  expect(sim.meleeAim?.inReach).toBe(false);
  expect(sim.view(1).actors[0].contact).toBeUndefined();
  c.z += .35;
  run(sim, STRIKE_TICKS);
  expect(sim.drain().some(e => e.type === "hit" && e.target === c.id)).toBe(true);
});

it("keeps the actual wall mineable with an animal beyond pick reach", () => {
  const world = new FakeWorld(), sim = quietSim(world), p = sim.player;
  give(sim, 0, "iron_pickaxe");
  const sheep = sim.addCreature("sheep", p.x, p.y, p.z - 2.58);
  world.put(0, FLOOR + 1, -4, "stone");
  const hp = sheep.health;
  run(sim, 1, { pitch: -.25, primary: true });
  expect(sim.view(1).target).toMatchObject({ x: 0, y: FLOOR + 1, z: -4 });
  expect(p.dig?.z).toBe(-4);
  expect(sheep.health).toBe(hp);
});

it.each(["spider", "wolf", "pig", "chicken"] as const)("can swing down onto a %s from the saddle", kind => {
  const sim = quietSim(), p = sim.player;
  give(sim, 0, "iron_sword");
  const horse = sim.addCreature("horse", p.x, p.y, p.z);
  horse.ground = true;
  sim.befriended(horse); p.ride = horse.id;
  const c = sim.addCreature(kind, p.x, p.y, p.z - (kind === "spider" ? 1.78 : 1.45));
  c.ground = true;
  run(sim, 1);
  const pitch = Math.atan2(c.y + .49 - p.y - 1.62, p.z - c.z);
  run(sim, 1, { primary: true, pitch });
  expect(p.ride).toBe(horse.id);
  expect(sim.meleeAim).toMatchObject({ id: c.id, inReach: true });
  run(sim, STRIKE_TICKS);
  expect(sim.drain().some(e => e.type === "hit" && e.target === c.id)).toBe(true);
});
