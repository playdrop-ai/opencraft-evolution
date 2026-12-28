/** The repository's mock PlayDrop cloud with playable snapshots and real terrain. */
import { it, expect, vi } from "vitest";
import { unpackState } from "../src/platform/cloud/pack";
import { MockCloud } from "../src/platform/testing/mock-playdrop";
import { pass } from "../src/platform/testing/clock";
import { device, fakeTime } from "./platform-kit";
import { Sim } from "../src/sim";
import { MockStorage } from "../src/platform/testing/mock-page";
import { GENERATOR_VERSION, World } from "../src/world";
import { DAY_TICKS, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { growPlants, planted } from "../src/sim/growth";
import { MAKER_ID } from "../src/sim/maker";

fakeTime();

type Device = ReturnType<typeof device>;
function open(d: Device, file: Awaited<ReturnType<Device["saves"]["load"]>>) {
  const w = new World(file.seed);
  w.load(0, 0, 3);
  if (file.edits) w.importEdits(file.edits);
  const sim = new Sim({ world: w, mode: file.mode, spawn: w.spawn, waylamps: w.waylamps });
  if (file.state) sim.restore(file.state);
  d.saves.play(file, () => ({
    edits: w.exportEdits(),
    mode: sim.mode,
    day: sim.days + 1,
    ticks: sim.tick,
    state: sim.snapshot(),
  }));
  return { w, sim };
}

for (const farm of [false, true]) for (const park of ["never", "first", "last"]) {
  it(
    "keeps the active player's mined item when another visible device is idle " +
      (farm ? "with wheat" : "without wheat") + (" and a desktop save " + park),
    async () => {
      const cloud = new MockCloud();
      async function join() {
        const d = device({ cloud, userId: 7 });
        await pass(vi, 0);
        return d;
      }
      const desk = await join();
      const file = desk.saves.create({ name: "Test", seed: 42, gen: GENERATOR_VERSION, mode: "journey" });
      const { sim: idle } = open(desk, file);
      idle.dayTick = Math.floor(DAY_TICKS / 4);
      idle.setBlock(5, 100, 5, BLOCK.dirt, MAKER_ID);
      if (farm) {
        idle.setBlock(1, 99, 1, BLOCK.farmland, MAKER_ID);
        idle.setBlock(1, 100, 1, makeState(BLOCK.wheat, 0), MAKER_ID);
        planted(idle, 1, 100, 1);
      }
      desk.p.watch(idle.drain(), idle, true);
      await pass(vi, 20_000);
      const phone = await join();
      const { sim: active } = open(phone, await phone.saves.load(file.id));
      expect(active.world.get(5, 100, 5)).toBe(BLOCK.dirt);
      const before = cloud.writes.length;
      phone.news.length = 0;
      // Advance only the crop scheduler. The desktop player has given no input since the phone joined.
      idle.tick += 120 * 60;
      growPlants(idle);
      const events = idle.drain();
      expect(events.some((e) => e.type === "blockChanged" && e.by === 0)).toBe(farm);
      desk.p.watch(events, idle, false);
      if (park === "first") desk.saves.park();
      await pass(vi, 20_000);
      if (park !== "first") expect(cloud.writes.length).toBe(before);
      else expect(cloud.writes.length).toBeGreaterThan(before);
      // The phone's newer action removes one block. Model its pickup as one item in the empty slot.
      active.tick += 119 * 60; // Only one second behind the visible idle simulation.
      expect(active.setBlock(5, 100, 5, 0, MAKER_ID)).toBe(true);
      expect(active.player.slots[0]).toBeNull();
      active.player.slots[0] = { item: "dirt", count: 1 };
      phone.p.watch(active.drain(), active, true);
      await pass(vi, 50_000);
      if (park === "last") {
        desk.saves.park();
        await pass(vi, 50_000);
        expect(desk.news.some(n => n.why === "conflict")).toBe(true);
      }
      const reader = await join();
      const restored = open(reader, await reader.saves.load(file.id));
      expect(reader.saves.worlds()[0].swap).toBeUndefined();
      expect(restored.w.get(5, 100, 5)).toBe(0);
      expect(restored.sim.player.slots[0]).toEqual({ item: "dirt", count: 1 });
    },
  );
}

/** Both histories have real material changes, so neither is a safe replacement
 * for the other. Keep the alternate playable, even after saving and reopening. */
for (const tabs of [false, true]) it("recovers both packs across " + (tabs ? "two tabs" : "two devices"), async () => {
  const cloud = new MockCloud(), storage = tabs ? new MockStorage() : undefined;
  const enter = async () => { const d = device({ cloud, userId: 7 }, storage); await pass(vi, 0); return d; };
  const desk = await enter(), file = desk.saves.create({ name: "Branch", seed: 19, gen: GENERATOR_VERSION, mode: "journey" });
  const a = open(desk, file).sim;
  a.setBlock(4, 99, 1, BLOCK.chest, MAKER_ID);
  a.containers.get("4,99,1")![0] = { item: "oak_planks", count: 4 };
  a.player.slots[0] = { item: "iron_pickaxe", count: 1, wear: 3 };
  a.tick = 2; desk.p.watch(a.drain(), a, true); await pass(vi, 20_000);
  const phone = await enter(), b = open(phone, await phone.saves.load(file.id)).sim;
  b.setBlock(7, 99, 1, BLOCK.dirt, MAKER_ID);
  b.player.slots[1] = { item: "diamond", count: 2 };
  b.tick = 300; phone.p.watch(b.drain(), b, true); await pass(vi, 20_000);
  a.containers.get("4,99,1")![0] = null;
  for (let x = 0; x < 4; x++) a.setBlock(x, 99, 1, BLOCK.oak_planks, MAKER_ID);
  if (tabs) a.player.slots[0]!.wear = 4; // or the pack ended up exactly as it was before
  a.tick = 500; desk.p.watch(a.drain(), a, true); await pass(vi, 50_000);
  const fresh = await enter(), id = file.id, first = await fresh.saves.load(id);
  const a1 = first.state as ReturnType<Sim["snapshot"]>;
  expect(first.swap).toBeTruthy();
  expect(a1.player.slots[0]?.wear).toBe(tabs ? 4 : 3);
  expect(a1.player.slots[1]).toBeNull();
  expect(a1.containers[0][1][0]).toBeNull();
  expect(fresh.saves.swap(id, "older")).toBe(false);
  expect(fresh.saves.swap(id, first.swap!)).toBe(true);
  expect(fresh.saves.swap(id, first.swap!)).toBe(false);
  const second = await fresh.saves.load(id), { sim: restored, w } = open(fresh, second);
  expect(restored.player.slots[0]?.wear).toBe(3);
  expect(restored.player.slots[1]).toEqual({ item: "diamond", count: 2 });
  expect(restored.containers.get("4,99,1")![0]?.count).toBe(4);
  expect(w.get(0, 99, 1)).not.toBe(BLOCK.oak_planks);
  expect(w.get(7, 99, 1)).toBe(BLOCK.dirt);
  expect(fresh.saves.swap(id, second.swap!)).toBe(false); // currently playing
  restored.tick++; fresh.saves.touch(); await pass(vi, 35_000);
  const back = await enter();
  expect(back.saves.swap(id, back.saves.worlds()[0].swap!)).toBe(true);
  const third = await back.saves.load(id), built = open(back, third);
  expect(built.sim.containers.get("4,99,1")![0]).toBeNull();
  expect(built.w.get(0, 99, 1)).toBe(BLOCK.oak_planks);
  expect(built.w.get(7, 99, 1)).not.toBe(BLOCK.dirt);
  expect(third.record.alternates).toHaveLength(1);
  expect(third.record.alternates![0]).not.toHaveProperty("alternates");
}, 30000);

it("moving a chest back to natural air cannot make a second copy of its contents", async () => {
  const cloud = new MockCloud();
  const enter = async () => { const d = device({ cloud, userId: 7 }); await pass(vi, 0); return d; };
  const desk = await enter(), file = desk.saves.create({ name: "Move", seed: 19, gen: GENERATOR_VERSION, mode: "journey" });
  const a = open(desk, file).sim;
  a.setBlock(4, 99, 1, BLOCK.chest, MAKER_ID);
  a.containers.get("4,99,1")![0] = { item: "oak_planks", count: 12 };
  a.tick = 2; desk.p.watch(a.drain(), a, true); await pass(vi, 20_000);
  const phone = await enter(), b = open(phone, await phone.saves.load(file.id)).sim;
  b.setBlock(7, 99, 1, BLOCK.dirt, MAKER_ID);
  b.player.slots[1] = { item: "diamond", count: 2 };
  b.tick = 500; phone.p.watch(b.drain(), b, true); await pass(vi, 20_000);
  a.containers.get("4,99,1")![0] = null;
  a.setBlock(4, 99, 1, 0, MAKER_ID);
  a.setBlock(3, 99, 1, BLOCK.chest, MAKER_ID);
  a.containers.get("3,99,1")![0] = { item: "oak_planks", count: 12 };
  a.tick = 300; desk.p.watch(a.drain(), a, true); await pass(vi, 50_000);
  const fresh = await enter(), current = await fresh.saves.load(file.id);
  expect(current.swap).toBeTruthy();
  for (const world of [current.record, ...current.record.alternates!]) {
    const state = unpackState(world.state) as ReturnType<Sim["snapshot"]>;
    const stock = [...state.containers.flatMap(([, items]) => items), ...state.drops];
    expect(stock.reduce((n, s) => n + (s?.item === "oak_planks" ? s.count : 0), 0)).toBe(12);
  }
}, 30000);

it("keeps the long Creative build and maker despite a shorter session picking a block", async () => {
  const cloud = new MockCloud();
  const enter = async () => { const d = device({ cloud, userId: 7 }); await pass(vi, 0); return d; };
  const desk = await enter(), file = desk.saves.create({ name: "Studio", seed: 3, gen: GENERATOR_VERSION, mode: "workshop" });
  const a = open(desk, file).sim;
  a.tick = 1; desk.saves.touch(); await pass(vi, 20_000);
  const phone = await enter(), b = open(phone, await phone.saves.load(file.id)).sim;
  b.player.slots[0] = { item: "stone", count: 64 };
  b.tick = 60; phone.saves.touch(); await pass(vi, 20_000);
  a.player.x = 3; a.tick = 12000; a.setBlock(5, 99, 4, BLOCK.birch_log, MAKER_ID);
  desk.saves.touch(); await pass(vi, 40_000);
  const reader = await enter(), state = await reader.saves.load(file.id), c = open(reader, state);
  expect(state.swap).toBeUndefined();
  expect(c.w.get(5, 99, 4)).toBe(BLOCK.birch_log); expect(c.sim.player.x).toBe(3);
  expect(c.sim.tick).toBe(12000);
}, 30000);
