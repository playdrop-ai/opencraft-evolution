/** Why a block would not go down, and the marks that show beforehand where it will. */
import { describe, expect, it } from "vitest";
import { makeState, stateId, stateVariant, type CreatureKind, type PlayerInput } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { CREATURES, CREATURE_KINDS } from "../src/content/creatures";
import { ITEMS } from "../src/content/items";
import type { Preview, Sim, SimCue } from "../src/sim";
import { befriendOrFeed, mount, wants } from "../src/sim/creatures";
import { Rng } from "../src/sim/num";
import { V_DIMMED, V_DOOR_TOP, V_UPPER, isDimmed } from "../src/sim/variants";
import { linksAt } from "../src/world/shapes";
import { FAR, FLOOR, FakeWorld, aimAt, newSim, press } from "./sim-fake-world";

const G = FLOOR + 1;
type Refused = Extract<SimCue, { type: "cantPlace" }>;
const refusals = (sim: Sim): Refused[] => sim.drainCues().filter((c): c is Refused => c.type === "cantPlace");
function setup(item: string, mode: "workshop" | "journey" = "workshop", count = 20): { sim: Sim; world: FakeWorld; go: (x: number, y: number, z: number, o?: Partial<PlayerInput>) => void } {
  const world = new FakeWorld(), sim = newSim(world, mode); sim.player.slots[0] = { item, count }; sim.creatures = []; sim.drainCues();
  return { sim, world, go: (x, y, z, o = {}) => { const at = aimAt(sim, x, y, z); sim.step(press(at)); sim.step(press({ ...at, secondary: true, ...o })); } };
}

describe("a refused press says why", () => {
  it("something is in the way", () => {
    const { sim, world } = setup("bricks");
    // The view goes past the torch and meets the wall behind it, so the torch's own cell would have to take the block.
    world.put(0, G + 1, -3, "stone"); world.put(0, G, -2, "stone"); world.put(0, G + 1, -2, "torch");
    const at = aimAt(sim, 0.95, G + 1.5, -2); sim.step(press(at));
    expect(sim.aim).toMatchObject({ y: G + 1, z: -3 }); sim.step(press({ ...at, secondary: true }));
    expect(refusals(sim)).toMatchObject([{ why: "room", block: "bricks", x: 0.5, y: G + 1.5, z: -1.5 }]);
    // A creature stands there. It looks bigger than it is, so the view slips past it.
    const b = setup("bricks"), c = b.sim.addCreature("sheep", 0.5, G, -2.5), half = CREATURES.sheep.half;
    b.sim.step(press(aimAt(b.sim, 0.5, G, -1.5))); [c.x, c.y, c.z] = [0.5, G, -1.9 - half]; b.go(0.5, G, -1.5);
    expect(refusals(b.sim)).toMatchObject([{ why: "room", x: 0.5, z: -1.5 }]);
    // A door needs two cells.
    const d = setup("oak_door"); d.world.put(0, G + 1, -3, "stone"); d.go(0.5, G, -2.2);
    expect(refusals(d.sim)).toMatchObject([{ why: "room", block: "oak_door", x: 0.5, y: G + 0.5, z: -2.5 }]);
    expect(d.sim.stats.placed).toBe(0);
  });
  it("nothing carries it", () => {
    for (const item of ["oak_door", "torch", "dandelion"]) {
      const { sim, world, go } = setup(item);
      // Against the side of a rail that stands alone: no floor below, no ceiling, no wall.
      world.put(0, G + 1, -3, "oak_fence"); go(0.5, G + 1.5, -2.5);
      expect(refusals(sim), item).toMatchObject([{ why: "ground", block: item, x: 0.5, y: G + 1.5, z: -1.5 }]); expect(sim.stats.placed).toBe(0);
    }
    const ladder = setup("ladder"); ladder.go(0.5, G, -1.5); expect(refusals(ladder.sim)).toMatchObject([{ why: "ground", block: "ladder" }]);
  });
  it("you are standing there", () => {
    const { sim, go } = setup("bricks"); go(0.5, G, 0.45);
    expect(refusals(sim)).toMatchObject([{ why: "self", x: 0.5, y: G + 0.5, z: 0.5 }]);
  });
  it("the world ends", () => {
    const { sim, world } = setup("bricks"), p = sim.player;
    world.put(0, 126, -2, "stone"); [p.x, p.y, p.z] = [0.5, 126.2, 0.5]; p.flying = true; p.ground = false;
    const at = aimAt(sim, 0.5, 127, -1.5); sim.step(press(at)); sim.step(press({ ...at, secondary: true }));
    expect(refusals(sim)).toMatchObject([{ why: "height", y: 127.5 }]);
  });
  it("once for each press, however long it is held", () => {
    const { sim, go } = setup("bricks"), at = aimAt(sim, 0.5, G, 0.45);
    go(0.5, G, 0.45); for (let i = 0; i < 120; i++) sim.step(press({ ...at, secondary: true }));
    expect(refusals(sim)).toHaveLength(1);
    go(0.5, G, 0.45); expect(refusals(sim)).toHaveLength(1);
  });
  it("and is silent while a row is drawn, whatever stops the row", () => {
    const { sim, world, go } = setup("bricks"); world.put(1, G, -3, "stone");
    go(-1.5, G, -2.5); const end = aimAt(sim, 3.5, G + 0.5, -2.5);
    for (let i = 0; i < 120; i++) sim.step(press({ ...end, secondary: true }));
    expect(sim.stats.placed).toBeGreaterThan(1); expect(refusals(sim)).toEqual([]);
  });
  it("and says nothing when the press did something else", () => {
    const door = setup("bricks"); door.world.put(0, G, -1, "oak_door", 2); door.world.setBlock(0, G + 1, -1, makeState(BLOCK.oak_door, V_DOOR_TOP | 2));
    door.go(0.5, G + 0.5, -0.9); expect(refusals(door.sim)).toEqual([]); expect(door.sim.stats.placed).toBe(0);
    // Berries do not take on rock, so they are eaten.
    const meal = setup("berries", "journey"); meal.world.put(0, G - 1, -2, "stone"); meal.sim.player.food = 5;
    meal.go(0.5, G, -1.5); expect(refusals(meal.sim)).toEqual([]); expect(meal.sim.player.meal?.item).toBe("berries");
    const empty = setup("bread"); empty.go(0.5, G, -1.5); expect(refusals(empty.sim)).toEqual([]);
  });
});

/** Presses once and compares what happened with what the marks had said. */
function compare(sim: Sim, world: FakeWorld, view: Partial<PlayerInput>, note: string): Preview | null {
  sim.step(press(view)); sim.step(press(view));
  const hash = sim.hash(), said = sim.preview();
  expect(sim.hash(), note).toBe(hash);
  const before = new Map(world.cells), placed = sim.stats.placed; sim.drainCues();
  sim.step(press({ ...view, secondary: true }));
  const why = refusals(sim), did = sim.stats.placed - placed;
  if (!said) { expect(did, `${note}: no marks, but a block`).toBe(0); expect(why, `${note}: no marks, but a refusal`).toEqual([]); return null; }
  if (said.why) {
    expect(did, note).toBe(0);
    expect(sim.player.meal, `${note}: a refusal, but it was eaten`).toBeNull();
    expect(why.map((c) => [c.why, c.x, c.y, c.z, c.block]), note).toEqual([[said.why, said.x + 0.5, said.y + 0.5, said.z + 0.5, blockDef(said.state).key]]);
    return said;
  }
  expect(did, `${note}: marks, but no block`).toBe(1); expect(why, note).toEqual([]);
  expect(world.get(said.x, said.y, said.z), note).toBe(said.state);
  if (said.other) expect(world.get(said.other.x, said.other.y, said.other.z), note).toBe(said.other.state);
  // Half a door that stood alone beside it falls at the first touch, and then nothing joins it.
  const stood = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const k = `${said.x + a},${said.y},${said.z + b}`; return stateId(before.get(k) ?? 0) === stateId(world.cells.get(k) ?? 0); });
  if (stood) expect(linksAt(world.get, said.x, said.y, said.z, said.state), `${note}: joined`).toBe(said.links);
  // The same block nowhere else.
  const own = [`${said.x},${said.y},${said.z}`, ...(said.other ? [`${said.other.x},${said.other.y},${said.other.z}`] : [])];
  expect([...world.cells].filter(([k, s]) => stateId(s) === stateId(said.state) && stateId(before.get(k) ?? 0) !== stateId(s) && !own.includes(k)), note).toEqual([]);
  return said;
}

describe("what a wall carries", () => {
  it("a torch and a ladder need a full side: a fence, a pane or a slab has none", () => {
    for (const [wall, holds] of [["stone", true], ["oak_planks", true], ["oak_fence", false], ["glass_pane", false], ["stone_brick_slab", false]] as const) for (const item of ["torch", "ladder"]) {
      const { sim, world, go } = setup(item); world.put(0, G + 1, -3, wall); go(0.5, G + 1.3, wall === "stone_brick_slab" ? -2 : -2.2);
      expect(sim.stats.placed, `${item} on ${wall}`).toBe(holds ? 1 : 0);
    }
  });
  it("a torch falls when its wall turns into something thinner", () => {
    const { sim, world, go } = setup("torch"); world.put(0, G + 1, -3, "stone"); go(0.5, G + 1.3, -2); expect(world.key(0, G + 1, -2)).toBe("torch");
    sim.setBlock(0, G + 1, -3, BLOCK.oak_fence, 1); expect(world.key(0, G + 1, -2)).toBe("air");
  });
});

describe("the marks", () => {
  it("show a stair as it will stand, for every facing, upright and upside down", () => {
    const seen = new Set<number>();
    for (let turn = 0; turn < 4; turn++) for (const high of [false, true]) {
      const { sim, world } = setup("brick_stairs"), f = [[1, 0], [-1, 0], [0, 1], [0, -1]][turn], x = f[0] * 3, z = f[1] * 3;
      world.put(x, G + 1, z, "stone");
      const said = compare(sim, world, aimAt(sim, x + 0.5 - f[0] * 0.5, G + (high ? 1.8 : 1.2), z + 0.5 - f[1] * 0.5), `${turn} ${high}`)!;
      expect((stateVariant(said.state) & V_UPPER) !== 0).toBe(high); expect(said.why).toBeNull(); seen.add(stateVariant(said.state));
    }
    expect(seen.size).toBe(8);
  });
  it("show which sides a pane, a screen and a rail will join", () => {
    for (const item of ["glass_pane", "iron_bars", "oak_fence"]) {
      const { sim, world } = setup(item); world.put(-1, G, -3, item); world.put(1, G, -3, "stone");
      expect(compare(sim, world, aimAt(sim, 0.5, G, -2.5), item)?.links, item).toBe(0b0011);
    }
  });
  it("show both halves of a door, and nothing where a touch opens one", () => {
    const { sim, world } = setup("oak_door"), view = aimAt(sim, 0.5, G, -1.5), said = compare(sim, world, view, "door")!;
    expect(said.other).toMatchObject({ x: said.x, y: said.y + 1, z: said.z }); expect(stateId(said.other!.state)).toBe(BLOCK.oak_door); expect(stateVariant(said.other!.state) & V_DOOR_TOP).toBeTruthy();
    const at = aimAt(sim, 0.5, G + 0.8, -1.2); sim.step(press(at));
    expect(sim.aim && stateId(world.get(sim.aim.x, sim.aim.y, sim.aim.z))).toBe(BLOCK.oak_door); expect(sim.preview()).toBeNull();
  });
  it("never differ from what a press does", () => {
    const items = ITEMS.filter((i) => i.places && blockDef(BLOCK[i.places]).shape !== "liquid").map((i) => i.key), r = new Rng(41), pick = (list: readonly string[]) => list[r.int(0, list.length - 1)];
    const around = ["stone", "bricks", "brick_slab", "brick_stairs", "glass", "glass_pane", "oak_fence", "sugar_cane", "sand", "dirt", "oak_door", "crafting_table", "torch", "ladder", "water"];
    const tally = { shown: 0, none: 0, room: 0, ground: 0, self: 0, height: 0 }, states = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      const item = pick(items), { sim, world } = setup(item, r.chance(0.5) ? "workshop" : "journey"), p = sim.player;
      for (let n = r.int(0, 14); n > 0; n--) {
        const key = pick(around), x = r.int(-3, 3), y = G + r.int(0, 3), z = r.int(-3, 3), dim = key === "torch" && r.chance(0.5) ? V_DIMMED : 0;
        if (Math.abs(x) + Math.abs(z) > 0) world.put(x, y, z, key, key === "brick_slab" ? r.int(0, 1) * V_UPPER : key === "brick_stairs" ? r.int(0, 7) : key === "oak_door" || key === "ladder" ? r.int(0, 3) : dim);
      }
      p.flying = sim.mode === "workshop" && r.chance(0.4); if (p.flying) { p.y += r.range(0, 1.2); p.ground = false; }
      const said = compare(sim, world, { yaw: r.range(-3.1, 3.1), pitch: r.range(-1.5, 1.2), crouch: r.chance(0.3) && !p.flying }, `case ${i}, ${item}`);
      if (!said) tally.none++; else if (said.why) tally[said.why]++; else { tally.shown++; states.add(said.state); }
    }
    expect(tally.shown).toBeGreaterThan(1200); expect(tally.ground).toBeGreaterThan(50); expect(tally.self).toBeGreaterThan(50); expect(tally.room).toBeGreaterThan(5); expect(states.size).toBeGreaterThan(80);
  }, 300_000);
  it("are what a held button waits for: the first block goes down in the very tick in which they show a fit, and never without them", () => {
    const r = new Rng(97), tally = { waited: 0, laid: 0, never: 0 };
    for (let i = 0; i < 400; i++) {
      const item = ["bricks", "brick_stairs", "oak_door", "torch", "ladder"][i % 5], { sim, world } = setup(item, r.chance(0.5) ? "workshop" : "journey"), p = sim.player;
      // A ledge, a notch or a hole around the maker, as on a hillside.
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (x || z) for (let y = 0, high = r.int(0, 2); y < high; y++) world.put(x, G + y, z, "stone");
      let yaw = r.range(-3, 3), pitch = r.range(-1.3, 0.2); const turn = r.range(-0.12, 0.12), tip = r.range(-0.01, 0.01);
      const look = () => { yaw += turn; pitch = Math.max(-1.5, Math.min(1.5, pitch + tip)); Object.assign(p, { yaw, pitch }); };
      sim.step(press({ yaw, pitch })); sim.step(press({ yaw, pitch }));
      if (sim.preview()?.why === null) continue;
      let t = 0;
      for (; t < 240 && !sim.stats.placed; t++) {
        look(); const said = sim.preview();
        sim.step(press({ yaw, pitch, secondary: true }));
        expect(sim.stats.placed, `case ${i}, ${item}, tick ${t}: ${said ? said.why ?? "fits" : "no marks"}`).toBe(said && !said.why ? 1 : 0);
        if (said && !said.why) expect(world.get(said.x, said.y, said.z), `case ${i}`).toBe(said.state);
      }
      if (!sim.stats.placed) { tally.never++; continue; }
      tally.laid++; if (t > 1) tally.waited++;
    }
    expect(tally.laid).toBeGreaterThan(100); expect(tally.waited).toBeGreaterThan(60);
  });
  it("show the next block of a row while it is drawn", () => {
    const { sim, world, go } = setup("brick_stairs"); go(-2.5, G, -2.5);
    const from = aimAt(sim, -2.5, G, -2.5), to = aimAt(sim, 3.5, G + 0.5, -2); let checked = 0;
    for (let i = 0; i < 240; i++) {
      const t = Math.min(1, i / 60), view = { yaw: from.yaw + (to.yaw - from.yaw) * t, pitch: from.pitch + (to.pitch - from.pitch) * t, secondary: true };
      Object.assign(sim.player, { yaw: view.yaw, pitch: view.pitch }); const said = sim.preview(), n = sim.stats.placed;
      sim.step(press(view));
      if (sim.stats.placed === n) continue;
      expect(said).toMatchObject({ row: true, why: null, other: null }); expect(world.get(said!.x, said!.y, said!.z)).toBe(said!.state); checked++;
    }
    expect(sim.stats.placed).toBe(7); expect(checked).toBe(6);
    // The row is where the view ends, and nothing more would come.
    expect(sim.preview()).toBeNull();
  });
  it("show both cells of a bed", () => {
    const { sim, world } = setup("bed"), said = compare(sim, world, aimAt(sim, 0.5, G, -1.5), "bed")!;
    expect(said.other).toMatchObject({ x: 0, y: G, z: -3 });
  });
  it("give way to a creature that would take what is held", () => {
    const held = [...ITEMS.filter((i) => i.places && blockDef(BLOCK[i.places]).shape === "plant").map((i) => i.key), "wheat", "carrot", "seeds", "bone", "bricks"]; let took = 0;
    for (const kind of CREATURE_KINDS as readonly CreatureKind[]) for (const item of held) for (const friend of [false, true]) for (const cool of [0, 5]) for (const age of [0, 30]) {
      const { sim } = setup(item), p = sim.player, c = sim.addCreature(kind, 0.5, G, -1.5);
      Object.assign(c, { friend, cool, young: age, owner: friend ? sim.whose() : "" });
      const said = wants(sim, c, p, item), did = befriendOrFeed(sim, c, p, item) || mount(sim, c, p);
      expect(said, `${kind} ${item} ${friend} ${cool} ${age}`).toBe(did); if (did) took++;
    }
    expect(took).toBeGreaterThan(10);
  });
  it("leave a dark brazier and a resting maker alone", () => {
    const world = new FakeWorld(), sim = newSim(world, "workshop", [{ x: 0, y: G + 3, z: -6 }, ...FAR.slice(0, 3)]), p = sim.player;
    p.slots[0] = { item: "bricks", count: 5 };
    for (let i = 0; i < 60; i++) sim.step();
    const b = sim.waylamps[0].braziers[0]; [p.x, p.y, p.z] = [b[0] + 0.5, b[1] - 0.5, b[2] + 2.5]; p.flying = true;
    const at = aimAt(sim, b[0] + 0.5, b[1] + 0.3, b[2] + 0.5); sim.step(press(at));
    expect(isDimmed(world.get(...b))).toBe(true); expect(sim.brazierAbove(sim.aim!.x, sim.aim!.y, sim.aim!.z)).toEqual(b); expect(sim.preview()).toBeNull();
    sim.step(press({ ...at, secondary: true })); expect(sim.stats.placed).toBe(0); sim.step(press({ yaw: at.yaw, pitch: -1.5 })); expect(sim.preview()).not.toBeNull();
    p.rest = 50; expect(sim.preview()).toBeNull();
  });
});
