/** The rules of 2.0 with several makers in one world: chests, furnaces, the grid, kegs, lava, tame animals, and pages that lie. */
import { afterEach, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { FURNACE, GRID, SLOT, makeState, stateId, type Command, type PlayerInput } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { addItem, countOf } from "../src/sim/inventory";
import { BROOD, KEG, biting, seconds } from "../src/sim/tuning";
import { nourish } from "../src/sim/creatures/brood";
import { yawTo } from "../src/sim/num";
import { LAVA } from "../src/sim/variants";
import { restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { loadMember, type Member } from "../server/member";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { SharedSim } from "../server/shared-sim";
import { memberOf, openBox } from "../server/testing/hall";
import { Bot, Line, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";

const F = 90, G = F + 1;
const still = (o: Partial<PlayerInput> = {}): PlayerInput => ({ tick: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false, ...o });
/** A stone floor high above the land, far from the camp, with a maker at each of the places. */
function room(...at: number[]): { sim: SharedSim; all: Member[] } {
  const sim = new SharedSim(new Land(42), "journey");
  sim.lively = false;
  const all = at.map((x, i) => {
    const m = loadMember(i, String(i + 1), `M${i}`, { x: x + 0.5, y: G, z: 0.5 }, null);
    m.present = true; m.maker.home = { x: x + 0.5, y: G, z: 0.5 }; sim.members.add(m); sim.land.ground(x, 0);
    for (let a = -12; a <= 12; a++) for (let z = -12; z <= 12; z++) sim.land.setBlock(x + a, F, z, makeState(BLOCK.stone_bricks));
    return m;
  });
  return { sim, all };
}
const step = (sim: SharedSim, turns: readonly [Member, Command[]][] = [], input = still()) => { for (const [m, orders] of turns) for (let i = 0; i < 3; i++) sim.play(m, input, i ? [] : orders, i, 0); sim.advance(); };
it.each([2, 3])("sends one mining contact even with %i inputs in the step of the blow", (count) => {
  const { sim, all: [ann] } = room(100);
  const input = still({ pitch: -1.55, primary: true });
  for (let i = 0; i < 3; ++i) step(sim, [[ann, []]], input);
  expect(ann.maker.dig).toBeTruthy();
  expect(ann.digging).toBeNull();
  // Ages 9 and 10 arrive. The packet for age 11 may be late, or a catch-up
  // packet can share its server tick. Neither should change the number of hits.
  for (let i = 0; i < 2; ++i) sim.play(ann, input, [], i, 0);
  expect(ann.digging).toBeNull();
  if (count === 2) sim.advance();
  const at = count === 2 ? 0 : 2;
  sim.play(ann, input, [], at, 0);
  expect(ann.digging).toMatchObject({ x: 100, y: F, z: 0, amount: expect.any(Number) });
  ann.digging = null;
  sim.play(ann, input, [], at, 0);
  expect(ann.digging).toBeNull();
});

it("resolves a single tap on the sixth input even across a short and empty room step", () => {
  const { sim, all: [ann] } = room(100);
  const mob = sim.addCreature("zombie", 100.5, G, -1.07);
  ann.maker.slots[0] = { item: "iron_sword", count: 1 };
  step(sim, [[ann, []]], still({ primary: true }));
  for (let i = 0; i < 2; ++i) sim.play(ann, still(), [], i, 0);
  sim.advance();
  sim.advance();
  expect(sim.told.some(t => t.event.type === "hit")).toBe(false);
  step(sim, [[ann, []]]);
  expect(sim.told.map(t => t.event).filter(e => e.type === "hit")).toMatchObject([
    { target: mob.id, striker: ann.id, amount: 6 },
  ]);
});

it("confirms the impact for the player who swung, even if a second player acts before resolution", () => {
  const { sim, all: [ann, bo] } = room(100, 104);
  const mob = sim.addCreature("zombie", 104.5, G, -1.07);
  bo.maker.slots[0] = { item: "iron_sword", count: 1 };
  step(sim, [[bo, []]], still({ primary: true }));
  expect(sim.told.some(t => t.event.type === "hit")).toBe(false);
  step(sim, [[ann, []], [bo, []]]);
  expect(sim.told.map(t => t.event).filter(e => e.type === "hit")).toMatchObject([
    { target: mob.id, striker: bo.id, amount: 6 },
  ]);
});

const look = (m: Member, station: string, x: number, y: number, z: number) => { m.open = { station, x, y, z }; };

describe("one chest and two makers", () => {
  const ready = () => { const r = room(100, 102), at = [101, G, 1] as const; r.sim.land.setBlock(...at, makeState(BLOCK.chest)); const box = r.sim.containerAt(...at); box.fill(null); for (const m of r.all) look(m, "chest", ...at); return { ...r, at, box }; };
  it("the first hand gets a thing, the second finds the place empty, and both are shown what is left", () => {
    const { sim, all: [ann, bo], box } = ready(); addItem(box, "diamond", 5);
    const grab: Command = { type: "moveStack", from: SLOT.box, to: 3, count: 5 };
    step(sim, [[ann, [grab]], [bo, [grab]]]);
    expect([countOf(ann.maker.slots, "diamond"), countOf(bo.maker.slots, "diamond"), countOf(box, "diamond")]).toEqual([5, 0, 0]);
    expect([ann.boxAgain, bo.boxAgain]).toEqual([true, true]);
  });
  it("a tool goes in and comes out as worn as it was", () => {
    const { sim, all: [ann, bo], box } = ready(); addItem(ann.maker.slots, "iron_pickaxe", 1, 77);
    step(sim, [[ann, [{ type: "sendStack", from: 0 }]]]); expect(box.find((s) => s?.item === "iron_pickaxe")).toMatchObject({ wear: 77 });
    const slot = box.findIndex((s) => s?.item === "iron_pickaxe"); step(sim, [[bo, [{ type: "sendStack", from: SLOT.box + slot }]]]);
    expect(bo.maker.slots.find((s) => s?.item === "iron_pickaxe")).toMatchObject({ count: 1, wear: 77 }); expect(countOf(box, "iron_pickaxe")).toBe(0);
  });
  it("broken by one, it closes for the other, and everything lies there once", () => {
    const { sim, all: [ann, bo], at, box } = ready(); addItem(box, "gold_ingot", 9);
    sim.as(ann, 1, () => sim.breakBlock(...at, 1, null)); expect(bo.open).toBeNull();
    step(sim, [[bo, [{ type: "moveStack", from: SLOT.box, to: 0, count: 9 }]]]);
    const n = () => sim.drops.filter((d) => d.item === "gold_ingot").reduce((k, d) => k + d.count, 0) + countOf(ann.maker.slots, "gold_ingot") + countOf(bo.maker.slots, "gold_ingot");
    expect(n()).toBe(9); expect(sim.containers.size).toBe(0);
  });
});

describe("one furnace and two makers", () => {
  it("works on when whoever lit it has gone, and gives everything once", () => {
    const { sim, all: [ann, bo] } = room(100, 102), at = [101, G, 1] as const; sim.land.setBlock(...at, makeState(BLOCK.furnace)); look(ann, "furnace", ...at);
    addItem(ann.maker.slots, "raw_iron", 3); addItem(ann.maker.slots, "coal", 1);
    step(sim, [[ann, [{ type: "moveStack", from: 0, to: FURNACE.input, count: 3 }, { type: "moveStack", from: 1, to: FURNACE.fuel, count: 1 }]]]);
    sim.members.delete(ann);
    for (let i = 0; i < seconds(21) / 3; i++) sim.advance();
    look(bo, "furnace", ...at); step(sim, [[bo, [{ type: "sendStack", from: FURNACE.output }]]]); expect(countOf(bo.maker.slots, "iron_ingot")).toBe(2);
    step(sim, [[bo, [{ type: "sendStack", from: FURNACE.input }, { type: "sendStack", from: FURNACE.output }]]]);
    expect([countOf(bo.maker.slots, "iron_ingot"), countOf(bo.maker.slots, "raw_iron")]).toEqual([2, 1]);
    // A friend can put nothing where the work comes out, and nothing on top that does not melt.
    step(sim, [[bo, [{ type: "moveStack", from: 0, to: FURNACE.output, count: 1 }, { type: "moveStack", from: 0, to: FURNACE.input, count: 1 }]]]);
    expect(sim.furnaceAt(...at).slots.slice(0, 1).concat(sim.furnaceAt(...at).slots[2])).toEqual([null, null]);
  });
});

describe("a powder keg in a shared world", () => {
  it("tears open the land, but nothing anybody has built, and hurts only whoever lit it", () => {
    const { sim, all: [ann, bo] } = room(100, 104); sim.land.ground(140, 0); const y = sim.land.top(140, 0);
    for (const [i, m] of [ann, bo].entries()) { Object.assign(m.maker, { x: 140.5, z: i ? 2.8 : -1.8, y: y + 1, peak: y + 1, shield: 0 }); }
    // A hut wall of Bo's, and the ground it stands on.
    sim.as(bo, 1, () => { for (let k = 1; k < 4; k++) sim.setBlock(142, y + k, 0, makeState(BLOCK.oak_planks), 1); }); const floor = sim.land.get(142, y, 0);
    sim.as(ann, 1, () => { sim.setBlock(140, y + 1, 0, makeState(BLOCK.powder_keg), 1); expect(sim.lightKeg(140, y + 1, 0, 1)).toBe(true); });
    // Grass that lost its light under the keg is still nobody's work.
    sim.setBlock(140, y, 0, makeState(BLOCK.dirt), 0); expect(sim.land.edited(140, y, 0)).toBe(true);
    expect(sim.as(ann, 1, () => [sim.mayBlast(140, y, 0, 1), sim.mayBlast(142, y, 0, 1), sim.mayBlast(142, y + 1, 0, 1)])).toEqual([true, false, false]);
    for (let i = 0; i < seconds(KEG.fuse) / 3 + 5; i++) { for (const m of [ann, bo]) { m.maker.vx = m.maker.vz = 0; m.maker.shield = 0; } sim.advance(); }
    expect(sim.kegs.size).toBe(0); expect(sim.land.get(140, y, 0)).toBe(0);
    for (let k = 1; k < 4; k++) expect(stateId(sim.land.get(142, y + k, 0))).toBe(BLOCK.oak_planks); expect(sim.land.get(142, y, 0)).toBe(floor);
    expect(bo.maker.health).toBe(20); expect(bo.stats.faints).toBe(0); expect(ann.maker.health < 20 || ann.stats.faints > 0).toBe(true);
  });
});

describe("a bucket of lava in a shared world", () => {
  it("is not poured over a friend, a bed, a chest or the camp, and runs anywhere else", () => {
    const { sim, all: [ann, bo] } = room(100, 160), may = (x: number, y: number, z: number, by = ann) => sim.as(by, 1, () => sim.mayPour(x, y, z, LAVA));
    expect(may(108, G, 6)).toBe(true); expect(may(160, G, 3)).toBe(false); expect(may(160, G, 3, bo)).toBe(true);      // one's own feet are one's own business
    sim.land.setBlock(110, G, 6, makeState(BLOCK.chest)); expect(may(108, G, 6)).toBe(false);
    // Their home, also while they are somewhere else or away altogether.
    bo.maker.x = 200.5; bo.present = false; expect(may(160, G, 3)).toBe(false);
    const { spawn } = sim.land; expect(may(Math.floor(spawn.x) + 3, Math.floor(spawn.y), Math.floor(spawn.z))).toBe(false);
  });
});

describe("somebody's animals", () => {
  const fetchGame = () => {
    const { sim, all: [ann, bo] } = room(100, 108);
    const wolf = sim.as(ann, 1, () => { const c = sim.addCreature("wolf", 101.8, G, 0.3); sim.befriended(c); return c; });
    addItem(ann.maker.slots, "iron_pickaxe", 1, 27);
    step(sim, [[ann, [{ type: "dropStack", slot: 0, count: 1 }]]]);
    return { sim, ann, bo, wolf };
  };
  it("lets a friend at the landing spot receive a handoff before the wolf fetches it", () => {
    const { sim, ann, bo } = fetchGame();
    for (let i = 0; i < 20; i++) sim.advance();
    bo.maker.x = sim.drops[0].x; bo.maker.z = sim.drops[0].z;
    for (let i = 0; i < 100; i++) sim.advance();
    expect(sim.drops).toEqual([]);
    expect(countOf(ann.maker.slots, "iron_pickaxe")).toBe(0);
    expect(bo.maker.slots[0]).toMatchObject({ item: "iron_pickaxe", count: 1, wear: 27 });
  });
  it("on a disconnect or a saved room reopening, the carried pick remains one worn item", () => {
    const { sim, ann, bo } = fetchGame();
    for (let i = 0; i < 70 && !sim.drops[0]?.fetch?.carrying; i++) sim.advance();
    expect(sim.drops[0]?.fetch?.carrying).toBe(true);
    const next = room(100).sim;
    restoreWorld(next, { regions: [], state: JSON.parse(JSON.stringify(stateOf(sim))) } as never);
    ann.present = false;
    for (const trial of [next, sim]) {
      for (let i = 0; i < 60; i++) trial.advance();
      expect(trial.drops).toHaveLength(1);
      expect(trial.drops[0]).toMatchObject({ item: "iron_pickaxe", count: 1, wear: 27 });
      expect(trial.drops[0].fetch).toBeUndefined();
    }
    expect(countOf(ann.maker.slots, "iron_pickaxe") + countOf(bo.maker.slots, "iron_pickaxe")).toBe(0);
  });

  it("obey their owner alone, cannot be struck by friends, and wait while the owner is away", () => {
    const { sim, all: [ann, bo] } = room(100, 104), wolf = sim.as(ann, 1, () => { const c = sim.addCreature("wolf", 102.5, G, 1.5); sim.befriended(c); return c; });
    expect([wolf.friend, wolf.owner, sim.ownerOf(wolf)]).toEqual([true, "1", ann.id]);
    const { health } = wolf; sim.as(bo, 1, () => sim.strike(wolf, 9, 104, 0.5, false, 1)); sim.as(ann, 1, () => sim.strike(wolf, 9, 100, 0.5, false, 1)); expect(wolf.health).toBe(health);
    ann.present = false; ann.maker.x = 108.5; for (let i = 0; i < 200; i++) sim.advance(); expect(Math.hypot(wolf.x - 102.5, wolf.z - 1.5)).toBeLessThan(1); expect(wolf.sit).toBe(false);
    ann.present = true; for (let i = 0; i < 300; i++) sim.advance(); expect(Math.abs(wolf.x - 108.5)).toBeLessThan(6);
  });
});

describe("a page that lies", () => {
  it("reaches no chest it has not opened, no grid it does not stand at, and no result by hand", () => {
    const { sim, all: [ann] } = room(100), p = ann.maker, at = [101, G, 1] as const; sim.land.setBlock(...at, makeState(BLOCK.chest)); addItem(sim.containerAt(...at), "diamond", 5); const before = countOf(sim.containerAt(...at), "diamond");
    addItem(p.slots, "oak_planks", 9);
    const lies: Command[] = [{ type: "moveStack", from: SLOT.box, to: 5, count: 5 }, { type: "sendStack", from: SLOT.box }, { type: "take", item: "diamond", count: 64 }, { type: "moveStack", from: SLOT.result, to: 5, count: 1 },
      { type: "moveStack", from: 0, to: SLOT.grid + 8, count: 1 }, { type: "moveStack", from: 0, to: SLOT.armor, count: 1 }, { type: "layRecipe", recipe: "diamond_pickaxe", all: true }, { type: "craft", all: true }];
    for (const c of lies) step(sim, [[ann, [c]]]);
    expect(p.slots.filter(Boolean)).toEqual([{ item: "oak_planks", count: 9 }]); expect(countOf(sim.containerAt(...at), "diamond")).toBe(before);
  });
  it("loses the chest as soon as it is out of reach, whatever it still claims", () => {
    const { sim, all: [ann] } = room(100), at = [101, G, 1] as const; sim.land.setBlock(...at, makeState(BLOCK.chest)); addItem(sim.containerAt(...at), "diamond", 5); look(ann, "chest", ...at);
    step(sim, [[ann, []]]); expect(ann.open).not.toBeNull(); ann.maker.x = 110.5; step(sim, [[ann, []]]); expect(ann.open).toBeNull();
    step(sim, [[ann, [{ type: "sendStack", from: SLOT.box }]]]); expect(countOf(ann.maker.slots, "diamond")).toBe(0);
  });
});

describe("the next room", () => {
  it("knows furnaces at work, a burning keg, what grows and whose dog it is", () => {
    const { sim, all: [ann] } = room(100), next = room(100).sim;
    sim.as(ann, 1, () => {
      const dog = sim.addCreature("wolf", 103.5, G, 3.5); sim.befriended(dog); dog.sit = true;
      sim.setBlock(105, F, 5, makeState(BLOCK.dirt), 1); sim.setBlock(105, G, 5, makeState(BLOCK.oak_sapling), 1); sim.planted(105, G, 5);
      sim.setBlock(95, G, 5, makeState(BLOCK.powder_keg), 1); sim.lightKeg(95, G, 5, 1);
    });
    const kept = JSON.parse(JSON.stringify(stateOf(sim))); expect(kept.grows.length).toBeGreaterThan(0);
    for (const [x, y, z, b] of [[105, F, 5, BLOCK.dirt], [105, G, 5, BLOCK.oak_sapling], [95, G, 5, BLOCK.powder_keg]]) next.land.setBlock(x, y, z, sim.land.get(x, y, z) || makeState(b));
    restoreWorld(next, { regions: [], state: kept } as never);
    expect(next.creatures.map((c) => [c.kind, c.friend, c.owner, c.sit])).toEqual([["wolf", true, "1", true]]);
    expect(next.kegs.size).toBe(1); expect([...next.grows.keys()]).toEqual([...sim.grows.keys()]);
  });
});

describe("animals that are raised", () => {
  it("two are fed by two makers, a small one comes, and the next room knows all three and lets them grow", () => {
    const { sim, all: [ann, bo] } = room(100, 103), a = sim.addCreature("cow", 101.2, G, 2.5), b = sim.addCreature("cow", 102.8, G, 2.5), wild = sim.addCreature("cow", 108.5, G, 8.5);
    sim.as(ann, ann.id, () => nourish(sim, a)); sim.as(bo, bo.id, () => nourish(sim, b)); for (let i = 0; i < 20 * 6; i++) step(sim, [[ann, []], [bo, []]]);
    const calf = sim.creatures.find((c) => c.young > 0)!; expect(calf).toMatchObject({ kind: "cow", kept: true, friend: false }); expect(ann.stats.raised + bo.stats.raised).toBe(1);
    const kept = JSON.parse(JSON.stringify(stateOf(sim))); expect(kept.creatures).toHaveLength(3); const next = room(100).sim; restoreWorld(next, { regions: [], state: kept } as never);
    expect(next.creatures.map((c) => [c.kind, c.kept, c.friend, c.young > 0, c.rest > 0])).toEqual([["cow", true, false, false, true], ["cow", true, false, false, true], ["cow", true, false, true, false]]); void wild;
    // What a store may have been told by a liar comes to nothing.
    const lie = room(100).sim; restoreWorld(lie, { regions: [], state: { ...kept, creatures: [{ kind: "zombie", x: 1, y: 60, z: 1 }, { kind: "cow", x: 1, y: 60, z: 1, friend: true, kept: true, young: 1e99, rest: -4, health: 900 }] } } as never);
    expect(lie.creatures.map((c) => [c.kind, c.friend, c.young <= BROOD.grows, c.rest, c.health <= 10])).toEqual([["cow", false, true, 0, true]]);
  });
  it("a full room still allows feeding a pig, eating and harvesting without new land", () => {
    const { sim, all: [ann] } = room(100), p = ann.maker;
    const pig = sim.addCreature("pig", 102.5, G, 0.5);
    sim.land.setBlock(98, F, 0, makeState(BLOCK.farmland, 1));
    sim.land.setBlock(98, G, 0, makeState(BLOCK.carrots, 3));
    sim.land.limit = sim.land.edits.size;
    sim.dayTick = 3000;
    p.slots[0] = { item: "carrot", count: 4 };
    const take = (dx: number, pitch: number) => step(sim, [[ann, []]], still({ yaw: yawTo(dx, 0), pitch, secondary: true }));
    take(2, -0.48);
    expect(pig.fond).toBeGreaterThan(0);
    expect(countOf(p.slots, "carrot")).toBe(3);
    step(sim, [[ann, []]]);
    take(-2, -0.56);
    expect(sim.land.get(98, G, 0)).toBe(BLOCK.carrots);
    expect(ann.stats.reaped).toBe(1);
    step(sim, [[ann, []]]);
    p.food = 8;
    take(2, 1.3);
    expect(p.meal).not.toBeNull();
    sim.tick += 60 * 400;
    for (let i = 0; i < 20; i++) sim.advance();
    expect(sim.land.get(98, G, 0)).toBe(makeState(BLOCK.carrots, 3));
    expect(sim.land.edits.size).toBe(sim.land.limit);
    expect(sim.refusedFull).toBe(false);
  });
  it("two farmers picking one ripe plot get one harvest and leave one growing plant", () => {
    const { sim, all } = room(100, 104);
    sim.land.setBlock(102, F, 0, makeState(BLOCK.farmland, 1));
    sim.land.setBlock(102, G, 0, makeState(BLOCK.carrots, 3));
    for (const m of all) {
      const dx = 102.5 - m.maker.x;
      sim.play(m, still({ yaw: yawTo(dx, 0), pitch: Math.atan2(0.32 - 1.62, Math.abs(dx)), secondary: true }), [], 0, 0);
    }
    sim.advance();
    expect(sim.land.get(102, G, 0)).toBe(BLOCK.carrots);
    expect(all.map(m => m.stats.reaped)).toEqual([1, 0]);
    expect(sim.grows.has(`102,${G},0`)).toBe(true);
    const roots = sim.drops.filter(d => d.item === "carrot").reduce((n, d) => n + d.count, 0);
    expect(roots).toBeGreaterThanOrEqual(1);
    expect(roots).toBeLessThanOrEqual(3);
  });
  it("a jump ruins a field in a room as it does alone", () => {
    const { sim, all: [ann] } = room(100); sim.land.setBlock(100, F, 0, makeState(BLOCK.farmland)); sim.land.setBlock(100, G, 0, makeState(BLOCK.wheat));
    for (let i = 0; i < 20; i++) step(sim, [[ann, []]]); expect(stateId(sim.land.get(100, F, 0))).toBe(BLOCK.farmland);
    step(sim, [[ann, []]], still({ jump: true })); for (let i = 0; i < 30; i++) step(sim, [[ann, []]]); expect(stateId(sim.land.get(100, F, 0))).toBe(BLOCK.dirt); expect(sim.land.get(100, G, 0)).toBe(0);
  });
});

describe("over the line", () => {
  let host: Host | null = null; const bots: Bot[] = [], lines: Line[] = [];
  afterEach(async () => { for (const b of bots.splice(0)) await b.leave(); for (const l of lines.splice(0)) l.close(); await host?.stop(); host = null; });
  const join = async (url: string, name: string, code: string, make = false) => { const b = await Bot.join(url, name, code, make ? { create: { seed: 42, mode: "journey", name: "Classic" } } : {}); bots.push(b); return b; };
  const give = (code: string, name: string, item: string, n: number) => { const r = WorldRoom.open.get(code)!; addItem(memberOf(r, name).maker.slots, item, n); };
  const all = (slots: readonly ({ item: string; count: number } | null)[], item: string) => slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);

  it("shows the guest’s wolf carrying a pick on both screens before returning the same tool", async () => {
    host = await openHost(0, async () => new MemoryStore());
    const code = Bot.code(), ann = await join(host.url, "Ann", code, true), bo = await join(host.url, "Bo", code);
    const r = WorldRoom.open.get(code)!, m = memberOf(r, "Bo"), p = m.maker;
    r.sim.lively = false; r.sim.creatures = [];
    const x = Math.floor(p.x), y = Math.floor(p.y) - 1, z = Math.floor(p.z);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -6; dz <= 1; dz++) {
      r.sim.setBlock(x + dx, y, z + dz, makeState(BLOCK.stone), 0);
      for (let dy = 1; dy <= 3; dy++) r.sim.setBlock(x + dx, y + dy, z + dz, 0, 0);
    }
    r.sim.as(m, 1, () => r.sim.befriended(r.sim.addCreature("wolf", p.x + 1, y + 1, p.z)));
    const pick = "iron_pickaxe";
    addItem(p.slots, pick, 1, 37);
    await until("the worn pick to arrive", () => all(bo.sim.player.slots, pick) === 1);
    const slot = bo.sim.player.slots.findIndex((s) => s?.item === pick);
    bo.hold({ slot, yaw: 0, pitch: 0.36 });
    await sleep(250);
    bo.commands.push({ type: "dropStack", slot, count: 1 });
    const seen = (b: Bot) => b.sim.view(1).actors.some((a) => a.kind === "wolf" && a.held === pick);
    await until("the fetch on both screens", () => seen(ann) && seen(bo), 9000);
    expect(ann.sim.view(1).drops.filter((d) => d.item === pick)).toEqual([]);
    await until("the worn pick back with Bo", () => all(bo.sim.player.slots, pick) === 1 && !seen(ann));
    expect(bo.sim.player.slots.find((s) => s?.item === pick)?.wear).toBe(37);
    expect([all(p.slots, pick), all(ann.sim.player.slots, pick)]).toEqual([1, 0]);
  }, 90_000);
  it("shows one guest’s float to the host and keeps exactly one catch after a cut", async () => {
    host = await openHost(0, async () => new MemoryStore());
    const code = Bot.code(), ann = await join(host.url, "Ann", code, true);
    const line = await Line.open(host.url); lines.push(line);
    const bo = await join(line.url, "Bo", code), r = WorldRoom.open.get(code)!, p = memberOf(r, "Bo").maker;
    r.sim.lively = false; r.sim.creatures = [];
    const x = Math.floor(p.x), y = Math.floor(p.y) - 1, z = Math.floor(p.z) - 5;
    // A shallow stone-lined pond with an unobstructed view from the bank.
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      r.sim.setBlock(x + i, y - 1, z + j, makeState(BLOCK.stone), 0);
      r.sim.setBlock(x + i, y, z + j, makeState(i || j ? BLOCK.stone : BLOCK.water), 0);
    }
    for (let dz = 0; dz < 5; dz++) for (let dy = 1; dy <= 3; dy++) r.sim.setBlock(x, y + dy, z + dz, 0, 0);
    give(code, "Bo", "fishing_rod", 1);
    await until("a rod and the water", () => all(bo.sim.player.slots, "fishing_rod") === 1 && stateId(bo.world.get(x, y, z)) === BLOCK.water);
    const slot = bo.sim.player.slots.findIndex((s) => s?.item === "fishing_rod");
    const dx = x + 0.5 - p.x, dz = z + 0.5 - p.z;
    bo.hold({ slot, yaw: yawTo(dx, dz), pitch: Math.atan2(y + 1 - p.y - 1.62, Math.hypot(dx, dz)), secondary: true });
    await until("the cast to reach the host", () => ann.sim.view(1).actors.some((a) => a.fishing?.z === z + 0.5));
    bo.hold({ secondary: false });
    expect(p.fishing?.x).toBe(x + 0.5);
    await until("a dip on the guest’s screen", () => !!bo.sim.player.fishing && biting(bo.sim.player.fishing));
    bo.hold({ secondary: true });
    await until("the room to award the trout", () => all(p.slots, "raw_trout") === 1);
    bo.hold({ secondary: false }); line.cut(600); await sleep(1800);
    await until("the maker’s pack to return", () => all(bo.sim.player.slots, "raw_trout") === 1);
    const back = memberOf(r, "Bo").maker;
    expect(bo.sim.stats.found.raw_trout).toBe(1);
    expect(bo.sim.seen.has("raw_trout")).toBe(true);
    expect([all(back.slots, "raw_trout"), back.slots[slot]?.wear, back.fishing, bo.sim.player.fishing]).toEqual([1, 1, null, null]);
    expect(ann.sim.view(1).actors.some((a) => a.fishing)).toBe(false);
  }, 300_000);
  it("what lies in the grid survives a broken line, once", async () => {
    host = await openHost(0, async () => new MemoryStore()); const code = Bot.code(), line = await Line.open(host.url); lines.push(line);
    const ann = await join(line.url, "Ann", code, true); give(code, "Ann", "oak_log", 6);
    await until("the logs to arrive", () => all(ann.sim.player.slots, "oak_log") === 6);
    ann.commands.push({ type: "layRecipe", recipe: "oak_planks", all: true }); await until("the grid to be laid", () => memberOf(WorldRoom.open.get(code)!, "Ann").maker.slots[SLOT.grid] !== null);
    line.cut(600); ann.commands.push({ type: "craft", all: false }); await sleep(2500);
    const room = memberOf(WorldRoom.open.get(code)!, "Ann").maker.slots;
    await until("both ends to agree", () => JSON.stringify(room) === JSON.stringify(ann.sim.player.slots));
    // Made or not made, a log is a log or four planks.
    expect(all(room, "oak_log") * 4 + all(room, "oak_planks")).toBe(24); expect(room.length).toBe(SLOT.grid + GRID);
  }, 300_000);
  it("two pages shove things about in one chest, and in the end all three agree", async () => {
    host = await openHost(0, async () => new MemoryStore()); const code = Bot.code(), ann = await join(host.url, "Ann", code, true), bo = await join(host.url, "Bo", code), r = WorldRoom.open.get(code)!, p = memberOf(r, "Ann").maker;
    const x = Math.floor(p.x) + 1, z = Math.floor(p.z) + 1, y = r.sim.land.top(x, z) + 1; r.sim.setBlock(x, y, z, makeState(BLOCK.chest), 0); const box = r.sim.containerAt(x, y, z); box.fill(null);
    give(code, "Ann", "apple", 30); give(code, "Bo", "apple", 30); await until("the chest and the apples to be seen", () => [ann, bo].every((b) => stateId(b.world.get(x, y, z)) === BLOCK.chest && all(b.sim.player.slots, "apple") === 30));
    await openBox(r, ann, x, y, z); await openBox(r, bo, x, y, z);
    let k = 3; const any = (n: number) => { k = (k * 48271) % 2147483647; return k % n; }, slot = () => (any(2) ? SLOT.box + any(4) : any(6));
    for (let i = 0; i < 60; i++) { for (const b of [ann, bo]) b.commands.push(any(4) ? { type: "moveStack", from: slot(), to: slot(), count: 1 + any(20) } : { type: "sendStack", from: slot() }); await sleep(25); }
    const seen = (b: Bot) => JSON.stringify(b.sim.containerAt(x, y, z));
    await until("all to agree", () => seen(ann) === JSON.stringify(box) && seen(bo) === JSON.stringify(box) && [ann, bo].every((b) => JSON.stringify(b.sim.player.slots) === JSON.stringify(memberOf(r, b.name).maker.slots)));
    expect(all(box, "apple") + all(ann.sim.player.slots, "apple") + all(bo.sim.player.slots, "apple")).toBe(60);
  }, 300_000);
  it("one feeds a sheep, the other the second, and both see the same lamb; a trampled field is the same on every page", async () => {
    host = await openHost(0, async () => new MemoryStore()); const code = Bot.code(), ann = await join(host.url, "Ann", code, true), bo = await join(host.url, "Bo", code), r = WorldRoom.open.get(code)!, p = memberOf(r, "Ann").maker, q = memberOf(r, "Bo").maker;
    r.sim.lively = false; r.sim.creatures = []; const x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y), pair = [r.sim.addCreature("sheep", p.x + 1.4, p.y + 0.1, p.z), r.sim.addCreature("sheep", q.x + 1.4, q.y + 0.1, q.z)];
    for (const [b, m] of [[ann, "Ann"], [bo, "Bo"]] as const) { give(code, m, "wheat", 2); await until("the wheat", () => all(b.sim.player.slots, "wheat") === 2); }
    // Each looks at a sheep beside them on their own page and presses once.
    for (const [b, c] of [[ann, pair[0]], [bo, pair[1]]] as const) {
      await until("the sheep to be seen", () => b.sim.creatures.some((o) => o.id === c.id)); const slot = b.sim.player.slots.findIndex((s) => s?.item === "wheat");
      b.plan = (me) => { const o = me.sim.creatures.find((k) => k.id === c.id), h = me.sim.player; if (o) me.hold({ slot, yaw: yawTo(o.x - h.x, o.z - h.z), pitch: Math.atan2(o.y + 0.8 - h.y - 1.62, Math.hypot(o.x - h.x, o.z - h.z)), secondary: c.fond <= 0 && c.rest <= 0 && me.sim.tick % 40 < 3 }); };
      await until("it to be fed", () => c.fond > 0 || c.rest > 0); await until("the page to see that", () => b.sim.view(1).actors.some((o) => o.id === c.id && o.fond)); b.plan = null; b.hold({ secondary: false });
    }
    Object.assign(pair[1], { x: pair[0].x + 1.5, y: pair[0].y, z: pair[0].z }); await until("a lamb on both pages", () => [ann, bo].every((b) => b.sim.view(1).actors.some((o) => o.kind === "sheep" && o.young)));
    expect(r.sim.creatures.filter((c) => c.young > 0)).toHaveLength(1); for (const b of [ann, bo]) expect(all(b.sim.player.slots, "wheat")).toBe(1);
    r.sim.setBlock(x, y - 1, z, makeState(BLOCK.farmland), 0); Object.assign(p, { x: x + 0.5, z: z + 0.5 }); await until("the field to be seen", () => stateId(bo.world.get(x, y - 1, z)) === BLOCK.farmland); await sleep(600);
    Object.assign(p, { x: x + 0.5, z: z + 0.5 }); await sleep(300); ann.hold({ jump: true }); await sleep(200); ann.hold({ jump: false }); await until("plain earth on every page", () => [ann, bo].every((b) => stateId(b.world.get(x, y - 1, z)) === BLOCK.dirt));
  }, 300_000);
  it("a furnace is lit by the page, watched on both ends and emptied once; health is the room's to say", async () => {
    host = await openHost(0, async () => new MemoryStore()); const code = Bot.code(), ann = await join(host.url, "Ann", code, true), r = WorldRoom.open.get(code)!, p = memberOf(r, "Ann").maker;
    const x = Math.floor(p.x) + 1, z = Math.floor(p.z) + 1, y = r.sim.land.top(x, z) + 1; r.sim.setBlock(x, y, z, makeState(BLOCK.furnace), 0); give(code, "Ann", "raw_iron", 1); give(code, "Ann", "coal", 1);
    await until("the furnace and the iron to be seen", () => stateId(ann.world.get(x, y, z)) === BLOCK.furnace && all(ann.sim.player.slots, "coal") === 1); await openBox(r, ann, x, y, z);
    ann.commands.push({ type: "sendStack", from: ann.sim.player.slots.findIndex((s) => s?.item === "raw_iron") }, { type: "sendStack", from: ann.sim.player.slots.findIndex((s) => s?.item === "coal") });
    await until("it to burn on both ends", () => r.sim.furnaceAt(x, y, z).burn > 0 && (ann.sim.hud().furnace?.burn ?? 0) > 0);
    // Whoever writes a full bar into their own page is told the truth again.
    p.health = 7; await until("the page to know", () => ann.sim.player.health <= 8); ann.sim.player.health = 20; ann.sim.player.food = 20; await until("the page to be put right", () => ann.sim.player.health <= 8); expect(p.health).toBeLessThanOrEqual(8);
    await until("the iron to be done", () => ann.sim.hud().furnace?.output?.item === "iron_ingot", 30_000);
    ann.commands.push({ type: "sendStack", from: FURNACE.output }, { type: "sendStack", from: FURNACE.output });
    await until("the iron to be in the pack", () => all(p.slots, "iron_ingot") === 1 && all(ann.sim.player.slots, "iron_ingot") === 1); await sleep(400); expect([all(p.slots, "iron_ingot"), r.sim.furnaceAt(x, y, z).slots[2]]).toEqual([1, null]);
  }, 300_000);
});
