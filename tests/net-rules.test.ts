/**
 * The rarer rules, played by real clients over a line with 100 ms round trip, checked against the room's own copy. Both ends have to come to the same
 * place tick by tick, and a page that stands still for a moment leaves ticks out. So all of it runs on a clock of its own.
 */
import { FastRooms } from "../server/testing/fast-room";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { bladeTime } from "../src/net/guest-sim";
import { DAY_TICKS, MOST, STRIKE_AT, STRIKE_SECONDS, makeState, type CreatureKind, type SimEvent } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { itemDef } from "../src/content/items";
import { partner } from "../src/sim/laying";
import { LIFE } from "../src/sim/tuning";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import type { Member } from "../server/member";
import type { Bot } from "../server/testing/bots";
import { newCode } from "../src/net";

let rooms: FastRooms;
const until = (...a: Parameters<FastRooms["until"]>) => rooms.until(...a), sleep = (ms: number) => rooms.sleep(ms);
beforeAll(async () => { const store = new MemoryStore(100); rooms = await FastRooms.open(async () => store); }, 300_000);
afterEach(() => rooms.clear());
afterAll(async () => { expect(await rooms.close()).toEqual([]); });

const STILL = { moveX: 0, moveZ: 0, primary: false, secondary: false, jump: false, sprint: false, crouch: false, flyToggle: false };
/** Everybody arrives over a slow line and stands on a flat stone floor high above the land, with no wild creatures. */
async function stage(names: string[], mode: "journey" | "workshop" = "journey") {
  const code = newCode(), list: Bot[] = [];
  for (const [i, name] of names.entries()) list.push(await rooms.join(name, code, 50, i ? {} : { create: { seed: 42, mode, name: "Stage" } }));
  const room = WorldRoom.open.get(code)!, sim = room.sim, floor = 90, members = names.map((n) => [...sim.members].find((m) => m.name === n)!);
  sim.lively = false;                                                         // no surprises while a test watches one creature
  sim.creatures = [];
  sim.dayTick = 3000;
  for (let x = -8; x <= 24; x++) for (let z = -8; z <= 8; z++) sim.land.setBlock(x, floor, z, makeState(BLOCK.stone_bricks));
  members.forEach((m, i) => { Object.assign(m.maker, { x: 0.5 + i * 2, y: floor + 1, z: 0.5, vx: 0, vy: 0, vz: 0, peak: floor + 1, home: { x: 0.5 + i * 2, y: floor + 1, z: 0.5 }, camp: { x: 0.5 + i * 2, y: floor + 1, z: 0.5 } }); m.moved++; });
  await until("everyone on the stage", () => list.every((b, i) => Math.abs(b.sim.player.y - floor - 1) < 0.01 && Math.abs(b.sim.player.x - 0.5 - i * 2) < 0.01 && b.world.edits.size === sim.land.edits.size));
  for (const b of list) { b.sim.corrections.count = 0; b.sim.corrections.largest = 0; }
  return { sim, room, members, bots: list, floor };
}
const give = (m: Member, slot: number, item: string, count = 1) => { m.maker.slots[slot] = { item, count }; };
const near = (b: Bot, m: Member) => Math.hypot(b.sim.player.x - m.maker.x, b.sim.player.y - m.maker.y, b.sim.player.z - m.maker.z);
const level = (b: Bot, m: Member) => until("both ends to agree on the place", () => near(b, m) < 0.01);
const spawn = (sim: Awaited<ReturnType<typeof stage>>["sim"], kind: CreatureKind, x: number, y: number, z: number) => sim.addCreature(kind, x, y, z);
/** Collects what one client is told. */
const listen = (b: Bot) => { const heard: SimEvent[] = []; const plan = () => { heard.push(...b.sim.drain()); }; b.plan = plan; return heard; };

describe("moving", () => {
  it("runs, jumps, glides, climbs down and swims without a visible correction", async () => {
    const { members: [m], bots: [b], sim, floor } = await stage(["Ann"]);
    for (let x = 14; x <= 22; x++) for (let z = -4; z <= 4; z++) for (let y = floor - 3; y < floor + 1; y++) sim.land.setBlock(x, y, z, makeState(y === floor - 3 || x === 14 || x === 22 || Math.abs(z) === 4 ? BLOCK.stone_bricks : BLOCK.water));
    await sleep(600);
    let n = 0;
    b.plan = () => {
      n++;
      // East over the floor and through the pool, back again, then off the edge under the sail.
      const yaw = n < 420 ? -Math.PI / 2 : n < 700 ? Math.PI / 2 : 0.3;
      b.hold({ ...STILL, yaw: yaw + Math.sin(n * 0.05) * 0.2, moveZ: 1, sprint: n % 160 < 90, jump: n % 60 < 9 || (n > 760 && n % 40 > 12) });
    };
    await sleep(15000);
    b.plan = null; b.hold(STILL);
    await sleep(700);
    await level(b, m);
    console.log(`moving: ${b.sim.corrections.count} corrections, largest ${b.sim.corrections.largest.toFixed(4)} blocks`);
    expect(b.sim.corrections.largest).toBeLessThan(0.15);
  }, 300_000);

  it("flies on the grapple", async () => {
    const { members: [m], bots: [b], sim, floor } = await stage(["Ann"]);
    for (let y = floor + 1; y < floor + 9; y++) sim.land.setBlock(12, y, 0, makeState(BLOCK.stone_bricks));
    give(m, 0, "grapple");
    await until("the grapple", () => b.sim.player.slots[0]?.item === "grapple" && b.world.edits.size === sim.land.edits.size);
    b.hold({ ...STILL, yaw: -Math.PI / 2, pitch: 0.4 });
    await sleep(200);
    b.hold({ secondary: true });
    await until("the pull", () => b.sim.player.grapple !== null, 1500);
    b.hold({ secondary: false });
    await until("the arrival", () => b.sim.player.grapple === null && b.sim.player.x > 8, 5000);
    await sleep(900);
    await level(b, m);
    expect(b.sim.corrections.largest).toBeLessThan(0.15);
  }, 300_000);

  it("rides a horse that everyone else sees running", async () => {
    const { members: [m], bots: [b, o], sim, floor } = await stage(["Ann", "Bo"]);
    const horse = spawn(sim, "horse", 0.5, floor + 1, -2);
    horse.friend = true; horse.owner = m.userId;
    await until("the horse to be seen", () => b.sim.creatures.some((c) => c.id === horse.id));
    b.plan = () => {
      const c = b.sim.creatures.find((k) => k.id === horse.id)!, p = b.sim.player, dx = c.x - p.x, dz = c.z - p.z;
      b.hold({ ...STILL, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(c.y + 0.4 - p.y - 1.6, Math.hypot(dx, dz)), secondary: !p.ride && b.sim.tick % 12 < 3 && Math.hypot(dx, dz) < 4, moveZ: Math.hypot(dx, dz) > 3 ? 1 : 0 });
    };
    // Her page sits down at once. If the horse had walked on for the room by then, it sets her down again, and she presses once more.
    await until("Ann to sit on it", () => b.sim.player.ride === horse.id && m.maker.ride === horse.id, 15_000);
    let n = 0;
    b.plan = () => { n++; b.hold({ ...STILL, yaw: n * 0.02, moveZ: 1, jump: n % 90 < 10 }); };
    // Ann saw the horse a moment in the past, so sitting down may move her a little. After that both ends steer alike.
    await sleep(500);
    b.sim.corrections.largest = 0;
    await sleep(3000);
    expect(b.sim.player.ride).toBe(horse.id);
    console.log(`riding: ${b.sim.corrections.count} corrections, largest ${b.sim.corrections.largest.toFixed(4)} blocks`);
    expect(b.sim.corrections.largest).toBeLessThan(0.2);
    const seen = o.sim.creatures.find((c) => c.id === horse.id)!, rider = o.sim.others()[0];
    expect(Math.hypot(seen.x - rider.x, seen.z - rider.z)).toBeLessThan(1.5);
    b.plan = null; b.hold({ ...STILL, crouch: true });
    await until("Ann to climb off", () => b.sim.player.ride === 0 && m.maker.ride === 0);
    b.hold(STILL);
  }, 300_000);
});

describe("living", () => {
  it("eats once, and both ends count the same", async () => {
    const { members: [m], bots: [b] } = await stage(["Ann"]);
    m.maker.food = 4; m.maker.lasting = 0; give(m, 0, "cooked_mutton", 3);
    await until("the food", () => b.sim.player.slots[0]?.count === 3 && b.sim.player.food === 4);
    b.hold({ ...STILL, pitch: 1.2, secondary: true });
    await sleep(300);
    expect([b.sim.player.meal, m.maker.meal].every(Boolean)).toBe(true); expect(m.maker.slots[0]?.count).toBe(3);
    // Let go too early, and nothing is eaten.
    b.hold({ secondary: false }); await sleep(2500);
    expect([m.maker.food, m.maker.slots[0]?.count]).toEqual([4, 3]);
    b.hold({ secondary: true }); await sleep(2300); b.hold({ secondary: false });
    await until("the meal", () => b.sim.player.slots[0]?.count === 2 && m.maker.slots[0]?.count === 2);
    await sleep(500);
    await until("both to count the same", () => b.sim.player.food === m.maker.food && b.sim.player.lasting === m.maker.lasting, 1000);
    expect(b.sim.player.food).toBe(4 + itemDef("cooked_mutton")!.meal!.food);
    expect(b.sim.stats.meals).toBe(1);
  }, 300_000);

  it("passes the night only when everyone rests", async () => {
    const { sim, members: [m, k], bots: [b, o], floor } = await stage(["Ann", "Bo"]);
    for (const x of [0, 4]) { const foot = makeState(BLOCK.bed), head = partner(foot, x, floor + 1, 2)!; sim.land.setBlock(x, floor + 1, 2, foot); sim.land.setBlock(head.x, head.y, head.z, head.state); }
    for (const x of [-1, 1, 3, 5]) sim.land.setBlock(x, floor + 1, 3, makeState(BLOCK.lantern));
    sim.dayTick = Math.floor(DAY_TICKS * 0.6);
    const heard = listen(o);
    await until("night here", () => b.world.edits.size === sim.land.edits.size && b.sim.phase > 0.55);
    await sleep(600);
    b.commands.push({ type: "rest" });
    await until("Ann to lie down", () => m.maker.rest > 0 && b.sim.player.rest > 0);
    await sleep(4000);
    expect(sim.phase).toBeGreaterThan(0.55);
    expect(b.sim.player.rest).toBeGreaterThan(0);
    o.commands.push({ type: "rest" });
    await until("Bo to lie down", () => k.maker.rest > 0);
    await until("dawn", () => sim.phase < 0.1 && b.sim.phase < 0.1 && o.sim.phase < 0.1, 9000);
    await until("both to be up", () => [b, o].every((x) => x.sim.player.rest === 0));
    // The new hour comes with a picture, the event with the client's next turn.
    await until("the dawn to be heard", () => heard.some((e) => e.type === "dawn"));
    await level(b, m); await level(o, k);
  }, 300_000);

  it("faints, wakes at home, and finds the pack where it fell", async () => {
    const { sim, members: [m], bots: [b], floor } = await stage(["Ann"]);
    const heard = listen(b);
    give(m, 0, "umbrite", 5);
    await until("the pack", () => b.sim.player.slots[0]?.count === 5);
    m.maker.x = 8.5; m.moved++;
    await until("the jump", () => b.sim.player.x > 8);
    m.maker.shield = 0; m.maker.health = 1; const at = { x: m.maker.x, z: m.maker.z };
    m.maker.y = floor + 12; m.maker.peak = floor + 12; m.moved++;             // a fall this maker will not survive
    await until("the faint", () => heard.some((e) => e.type === "fainted"));
    await until("home", () => Math.abs(b.sim.player.x - 0.5) < 0.05);
    await level(b, m);
    expect(heard.flatMap((e) => (e.type === "hurt" ? [[e.target, e.by]] : []))).toContainEqual([b.sim.player.id, "fall"]);
    await until("the empty pack", () => b.sim.player.slots.every((s) => !s)); expect(m.maker.slots.every((s) => !s)).toBe(true);
    expect([m.maker.health, m.maker.food]).toEqual([MOST.health, LIFE.start.food]);
    // It lies where she fell, for both ends, and is hers again as soon as she walks there.
    await until("her things on the ground", () => b.sim.drops.length === 1 && sim.drops.length === 1);
    expect(sim.drops[0]).toMatchObject({ item: "umbrite", count: 5 }); expect(Math.hypot(sim.drops[0].x - at.x, sim.drops[0].z - at.z)).toBeLessThan(2); expect(b.sim.player.fallen).toMatchObject({ minutes: 30 }); expect(heard.find((e) => e.type === "fainted")).toMatchObject({ lost: true });
    b.plan = () => { const d = b.sim.drops[0], p = b.sim.player; heard.push(...b.sim.drain()); b.hold(d ? { ...STILL, yaw: Math.atan2(p.x - d.x, p.z - d.z), moveZ: 1 } : STILL); };
    await until("her things to be hers again", () => b.sim.player.slots.some((s) => s?.item === "umbrite" && s.count === 5));
    expect(b.sim.stats.faints).toBe(1);
    // Nothing is left out there, so nothing leads there any more, on the page as in the room.
    await until("the end of the way", () => !m.maker.fallen && !b.sim.player.fallen);
  }, 300_000);

  it("keeps party blade contact on time and finishes the swing even without a reply", () => {
    for (const reply of [0, STRIKE_AT, 0.13, 0.2, 0.8, Infinity]) {
      expect(bladeTime(STRIKE_AT, reply)).toBeCloseTo(STRIKE_AT);
      expect(bladeTime(STRIKE_SECONDS, reply)).toBeCloseTo(STRIKE_SECONDS);
      let previous = 0;
      for (let i = 1; i <= 96; i++) {
        const age = i / 240, phase = bladeTime(age, reply);
        expect(phase).toBeGreaterThan(previous);
        expect(phase - previous).toBeLessThan(2.1 / 240);
        if (age < STRIKE_AT || age > STRIKE_SECONDS || reply <= STRIKE_AT) expect(phase).toBeCloseTo(age);
        if (age > STRIKE_AT && age <= Math.min(reply, STRIKE_AT + 0.15)) expect(phase).toBeLessThan(STRIKE_AT + 0.026);
        previous = phase;
      }
    }
  });

  it("strikes a creature where the client saw it, and only the room keeps score", async () => {
    const { sim, members: [m], bots: [b, o], floor } = await stage(["Ann", "Bo"]);
    const received: number[] = [];
    const own: SimEvent[] = [], heard = listen(o), c = spawn(sim, "sheep", 0.5, floor + 1, -2.2);
    give(m, 0, "stone_sword");
    await until("the creature", () => b.sim.creatures.some((k) => k.id === c.id) && b.sim.player.slots[0]?.item === "stone_sword");
    b.plan = () => {
      const now = b.sim.drain();
      if (now.some(e => e.type === "hit" && e.target === c.id && e.striker === b.sim.player.id)) {
        const me = b.sim.view(0).actors[0];
        if (me.action === "strike") received.push(me.actionTime);
      }
      own.push(...now);
      const k = b.sim.creatures.find((t) => t.id === c.id), p = b.sim.player;
      if (!k) { b.hold(STILL); return; }
      const dx = k.x - p.x, dz = k.z - p.z, d = Math.hypot(dx, dz);
      b.hold({ ...STILL, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(k.y + 0.4 - p.y - 1.6, d), primary: true, moveZ: d > 2 ? 1 : 0, sprint: d > 4 });
    };
    await until("the end of it", () => !sim.creatures.some((k) => k.id === c.id), 12000);
    await until("both to see it gone", () => [b, o].every((x) => !x.sim.creatures.some((k) => k.id === c.id)));
    // Bot plans run just before step. The final hit and defeat can be emitted
    // in the same step that retires the actor, before the next plan can drain it.
    heard.push(...o.sim.drain());
    // At 100 ms round trip, the response used to arrive during the return.
    // The blade should still be crossing the target when the hit is shown.
    expect(received.length).toBeGreaterThan(0);
    for (const t of received) {
      expect(t).toBeGreaterThanOrEqual(STRIKE_AT);
      expect(t).toBeLessThan(0.188);
    }
    expect(own.some(e => e.type === "hit" && e.target === c.id && e.striker === b.sim.player.id)).toBe(true);
    expect(heard.some(e => e.type === "hit" && e.target === c.id && e.striker === 0)).toBe(true);
    expect(heard.some((e) => e.type === "defeated" && e.target === c.id)).toBe(true);
  }, 300_000);

  it("tells everyone when a Waylamp is lit again", async () => {
    const { sim, bots: [b, o] } = await stage(["Ann", "Bo"]);
    expect(b.sim.waylamps.length).toBe(sim.waylamps.length);
    sim.waylamps[1].state = "lit";
    await until("both to know", () => [b, o].every((x) => x.sim.waylamps[1].state === "lit"));
    // With all four alight, the one under the camp is called up. It arrives like any other.
    for (const w of sim.waylamps) w.state = "lit";
    await until("both to know the fifth", () => sim.waylamps.length === 5 && [b, o].every((x) => x.sim.waylamps.length === 5 && x.sim.allLamps[4].index === 4 && x.sim.allLamps[4].state === "dark"));
  }, 300_000);
});
