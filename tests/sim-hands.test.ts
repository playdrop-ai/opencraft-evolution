/** Digging, tools and their wear, and what falls. */
import { describe, expect, it } from "vitest";
import { DIG_AT, DIG_SWING, SLOT, TICK_HZ, digBlows } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { itemDef } from "../src/content/items";
import { digTime } from "../src/sim/hands";
import { DIG, DROP, REACH } from "../src/sim/tuning";
import { FLOOR, FakeWorld, aimAt, dig, give, have, lying, quietSim, run, seconds, use } from "./sim-fake-world";

/** A wall of one block, two steps ahead at eye height. */
function wall(key: string) { const w = new FakeWorld(), sim = quietSim(w); w.put(0, FLOOR + 2, -2, key); return { w, sim, at: [0.5, FLOOR + 2.5, -1.5] as const }; }
function time(key: string, tool: string | null): { secs: number; falls: number; item: string } {
  const { sim, at } = wall(key);
  if (tool) give(sim, 0, tool);
  const ticks = dig(sim, ...at), item = key === "stone" ? "cobblestone" : key;
  return { secs: ticks / 60, falls: have(sim, item) + lying(sim, item), item };
}

describe("digging", () => {
  it.each([0, 4, 27])("times the chips and sound from the first swing, even after %i idle ticks", (idle) => {
    const { sim, at } = wall("stone");
    run(sim, idle, {});
    const input = { ...aimAt(sim, ...at), primary: true };
    const contact: number[] = [];
    for (let age = 0; age < 90; ++age) {
      run(sim, 1, input);
      const hits = sim.drain().filter((e) => e.type === "digProgress");
      const cues = sim.drainCues().filter((c) => c.type === "digStroke");
      expect(cues.length).toBe(hits.length);
      if (hits.length) contact.push(age);
    }
    expect(contact).toEqual([11, 36, 62, 87]);
    expect(sim.player.dig?.amount).toBeGreaterThan(0);
  });
  it.each([
    ["stone", "iron_pickaxe"], ["stone", "wood_pickaxe"], ["oak_log", "iron_axe"],
    ["dirt", "iron_shovel"], ["grass_block", "iron_shovel"], ["oak_log", null],
  ] as const)("finishes the stroke at the instant %s breaks with %s", (key, tool) => {
    const { sim, w, at } = wall(key);
    if (tool) give(sim, 0, tool);
    const cell = [0, FLOOR + 2, -2] as const, was = w.get(...cell);
    const input = { ...aimAt(sim, ...at), primary: true };
    let last = 0;
    for (let i = 0; i < 500 && w.get(...cell) === was; i++) {
      run(sim, 1, input);
      const a = sim.view(0).actors[0];
      expect(a.action).toBe("dig");
      expect(a.actionTime).toBeGreaterThanOrEqual(last - 1e-8);
      if (sim.drainCues().some(c => c.type === "digStroke")) {
        expect(digBlows(a.actionTime)).toBe(digBlows(last) + 1);
      }
      last = a.actionTime;
    }
    expect(w.get(...cell)).not.toBe(was);
    const strike = last % DIG_SWING;
    expect(strike).toBeGreaterThanOrEqual(DIG_AT - 1e-7);
    expect(strike).toBeLessThanOrEqual(DIG_AT + 0.031);
  });
  it.each([
    ["stone", "iron_pickaxe", 7], ["stone", "iron_pickaxe", 14], ["stone", "iron_pickaxe", 26],
    ["oak_log", "iron_axe", 26], ["grass_block", "iron_shovel", 5], ["oak_log", null, 50],
  ] as const)("keeps the swing continuous while mining %s with %s and jumping after %i ticks", (key, tool, jump) => {
    const { sim, w, at } = wall(key);
    if (tool) give(sim, 0, tool);
    const cell = [0, FLOOR + 2, -2] as const, was = w.get(...cell);
    let next = 0;
    for (let i = 0; i < 500 && w.get(...cell) === was; i++) {
      run(sim, 1, { ...aimAt(sim, ...at), primary: true, jump: i === jump });
      const age = sim.view(0).actors[0].actionTime;
      expect(age).toBeCloseTo(next, 5);
      next = sim.view(1).actors[0].actionTime;
      expect(next - age).toBeGreaterThanOrEqual(-1e-8);
      expect(next - age).toBeLessThanOrEqual(3 / TICK_HZ + 1e-8);
    }
    expect(w.get(...cell)).not.toBe(was);
  });
  it("does not move the previous strikes when fitting a last stroke", () => {
    for (let ticks = 2; ticks <= 360; ticks++) {
      const end = ticks / TICK_HZ;
      for (let i = 0; DIG_AT + i * DIG_SWING < end - 1e-8; i++) {
        const t = DIG_AT + i * DIG_SWING;
        expect(digTime(t, end)).toBeCloseTo(t, 6);
      }
      expect(digTime(end + 0.1, end) - digTime(end, end)).toBeCloseTo(0.1);
    }
  });
  it("keeps the actual first contact on a face while looking around, then forgets it on release", () => {
    const { sim } = wall("stone");
    const point = { x: 0.73, y: FLOOR + 2.35, z: -1 };
    run(sim, 2, { ...aimAt(sim, point.x, point.y, point.z), primary: true });
    const mark = sim.view(1).target?.point;
    expect(mark?.x).toBeCloseTo(point.x);
    expect(mark?.y).toBeCloseTo(point.y);
    expect(mark?.z).toBeCloseTo(point.z);
    const other = aimAt(sim, 0.3, FLOOR + 2.63, -1);
    run(sim, 3, { ...other, primary: true });
    expect(sim.view(1).target?.point).toEqual(mark);
    run(sim, 1, other);
    expect(sim.view(1).target?.point).toBeUndefined();
    run(sim, 2, { ...other, primary: true });
    expect(sim.view(1).target?.point?.x).toBeCloseTo(0.3);
  });
  it("takes as long as the classic does, by tool and tier", () => {
    // Seconds to break stone: hand 7.5, wood 1.15, stone 0.6, iron 0.4, diamond 0.3.
    expect(time("stone", null).secs).toBeCloseTo(7.5, 0);
    expect(time("stone", "wood_pickaxe").secs).toBeCloseTo(1.13, 1);
    expect(time("stone", "stone_pickaxe").secs).toBeCloseTo(0.57, 1);
    expect(time("stone", "iron_pickaxe").secs).toBeCloseTo(0.38, 1);
    expect(time("stone", "diamond_pickaxe").secs).toBeCloseTo(0.28, 1);
    expect(time("oak_log", null).secs).toBeCloseTo(3, 0);
    expect(time("dirt", null).secs).toBeCloseTo(0.75, 1);
  });
  it("gives nothing from stone without a pickaxe, and nothing from ore with one that is too soft", () => {
    expect(time("stone", null).falls).toBe(0);
    expect(time("stone", "wood_pickaxe").falls).toBe(1);
    for (const [ore, tool, item, n] of [["iron_ore", "wood_pickaxe", "raw_iron", 0], ["iron_ore", "stone_pickaxe", "raw_iron", 1], ["diamond_ore", "stone_pickaxe", "diamond", 0], ["diamond_ore", "iron_pickaxe", "diamond", 1]] as const) {
      const { sim, at } = wall(ore);
      give(sim, 0, tool); dig(sim, ...at);
      expect([ore, tool, have(sim, item) + lying(sim, item)]).toEqual([ore, tool, n]);
      if (!n) expect(sim.notice?.id).toBe("too_soft");
    }
  });
  it("wears a tool by one for each block, and the last use breaks it", () => {
    const { w, sim, at } = wall("stone"), most = itemDef("wood_pickaxe")!.tool!.wear;
    give(sim, 0, "wood_pickaxe", 1, most - 2);
    dig(sim, ...at);
    expect(sim.player.slots[0]).toMatchObject({ item: "wood_pickaxe", wear: most - 1 });
    w.put(0, FLOOR + 2, -2, "stone"); sim.drain();
    dig(sim, ...at);
    expect(sim.player.slots[0]?.item).not.toBe("wood_pickaxe");
    expect(sim.drain()).toContainEqual({ type: "toolBroke", item: "wood_pickaxe", slot: 0 });
  });
  it("starts anew when the button is let go or the eye moves on", () => {
    const { sim, w, at } = wall("dirt");
    dig(sim, ...at, 20);
    expect(sim.player.dig?.amount).toBeGreaterThan(0.2);
    run(sim, 1);
    expect(sim.player.dig).toBeNull();
    expect(w.key(0, FLOOR + 2, -2)).toBe("dirt");
  });
  it("breaks at once in Creative, wears nothing and drops nothing, but never breaks bedrock", () => {
    const w = new FakeWorld(), sim = quietSim(w, "workshop");
    w.put(0, FLOOR + 2, -2, "obsidian"); w.put(2, FLOOR + 2, 0, "bedrock");
    give(sim, 0, "wood_pickaxe");
    expect(dig(sim, 0.5, FLOOR + 2.5, -1.5)).toBeLessThan(15);
    expect(dig(sim, 2.5, FLOOR + 2.5, 0.5, 100)).toBe(-1);
    expect(sim.drops).toHaveLength(0);
    expect(sim.player.slots[0]).toEqual({ item: "wood_pickaxe", count: 1 });
  });
  it("rests a quarter of a second between two blocks, and none to speak of where one goes at once", () => {
    const second = (key: string): number => { const { w, sim, at } = wall(key); w.put(0, FLOOR + 2, -3, key); give(sim, 0, key === "dirt" ? "iron_shovel" : "shears"); const one = dig(sim, ...at); return dig(sim, 0.5, FLOOR + 2.5, -2.5) - one; };
    expect(second("dirt") / 60).toBeCloseTo(DIG.pause, 1); expect(second("oak_leaves")).toBeLessThan(6);
  });
  it("goes at a fifth of the pace in the air and with the head under water", () => {
    const ground = wall("dirt"), once = dig(ground.sim, ...ground.at);
    const wet = wall("dirt"); wet.w.fill(-1, FLOOR + 1, -1, 1, FLOOR + 3, 1, "water"); wet.sim.player.under = true;
    expect(dig(wet.sim, ...wet.at) / once).toBeCloseTo(1 / DIG.loose, 0);
  });
  it("reaches four and a half blocks from the eyes in Survival, and seven in Creative", () => {
    for (const [mode, reach] of [["journey", 4.5], ["workshop", 7]] as const) for (const off of [-0.2, 0.2]) {
      const w = new FakeWorld(), sim = quietSim(w, mode), far = reach + off; sim.player.z = -Math.ceil(far) - 1 + 1 + far; w.put(0, FLOOR + 2, -Math.ceil(far) - 1, "dirt");
      expect(sim.player.z + Math.ceil(far)).toBeCloseTo(far, 6); run(sim, 90, { ...aimAt(sim, 0.5, FLOOR + 1 + 1.62, -Math.ceil(far)), primary: true });
      expect(w.key(0, FLOOR + 2, -Math.ceil(far) - 1), `${mode} at ${far}`).toBe(off < 0 ? "air" : "dirt");
    }
    expect([REACH.dig, REACH.workshop]).toEqual([4.5, 7]);
  });
  it("turns ice into the water it was, where something lies under it", () => {
    const { w, sim, at } = wall("ice"); w.put(0, FLOOR + 1, -2, "stone"); dig(sim, ...at); expect(w.key(0, FLOOR + 2, -2)).toBe("water");
    const hangs = wall("ice"); dig(hangs.sim, ...hangs.at); expect(hangs.w.key(0, FLOOR + 2, -2)).toBe("air");
  });
  it("picks up what lies within reach, and draws it near over the last half metre only", () => {
    const after = (away: number): { got: number; moved: number } => { const sim = quietSim(); sim.toss("dirt", 1, sim.player.x + away, FLOOR + 1.1, sim.player.z, false); const d = sim.drops[0], x = d.x; d.vx = d.vz = 0; run(sim, 60); return { got: have(sim, "dirt"), moved: Math.abs(d.x - x) }; };
    expect(after(1).got).toBe(1); expect(after(DROP.reach + DROP.pull - 0.25).got).toBe(1); expect(after(DROP.reach + DROP.pull + 0.2)).toEqual({ got: 0, moved: 0 });
  });
  it("shears take leaves whole, hands only seldom get a sapling out of them", () => {
    const { sim, at } = wall("oak_leaves");
    give(sim, 0, "shears"); dig(sim, ...at);
    expect(have(sim, "oak_leaves") + lying(sim, "oak_leaves")).toBe(1);
  });
});

describe("placing", () => {
  it("sets a block against the face that is aimed at, one from the pack", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "oak_planks", 5);
    use(sim, 0.5, FLOOR + 1, -1.5);
    expect(w.key(0, FLOOR + 1, -2)).toBe("oak_planks");
    expect(have(sim, "oak_planks")).toBe(4);
  });
  it("puts a torch on a wall or on the ground, and it falls when what holds it goes", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    w.put(0, FLOOR + 2, -2, "stone"); give(sim, 0, "torch", 4);
    use(sim, 0.5, FLOOR + 2.5, -1.05);
    expect(w.key(0, FLOOR + 2, -1)).toBe("torch");
    use(sim, 1.5, FLOOR + 1, -0.5);
    expect(w.key(1, FLOOR + 1, -1)).toBe("torch");
    sim.breakBlock(0, FLOOR + 2, -2, 0, null);
    expect(w.key(0, FLOOR + 2, -1)).toBe("air");
    expect(lying(sim, "torch") + have(sim, "torch")).toBe(3);
  });
  it("puts a bed down over two cells, and both go together with one bed to pick up", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "bed");
    use(sim, 0.5, FLOOR + 1, -1.5);
    expect([w.key(0, FLOOR + 1, -2), w.key(0, FLOOR + 1, -3)]).toEqual(["bed", "bed"]);
    sim.breakBlock(0, FLOOR + 1, -3, 1, itemDef("wood_axe")!.tool!);
    expect([w.key(0, FLOOR + 1, -2), w.key(0, FLOOR + 1, -3)]).toEqual(["air", "air"]);
    expect(lying(sim, "bed") + have(sim, "bed")).toBe(1);
  });
  it("makes a whole block of two slabs", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "oak_slab", 2);
    use(sim, 0.5, FLOOR + 1, -1.5);
    expect(w.key(0, FLOOR + 1, -2)).toBe("oak_slab");
    use(sim, 0.5, FLOOR + 1.5, -1.5);
    expect(w.key(0, FLOOR + 1, -2)).toBe("oak_planks");
    expect(have(sim, "oak_slab")).toBe(0);
  });
  it("opens a door with a touch, both halves, and sets it in two cells", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "oak_door");
    use(sim, 0.5, FLOOR + 1, -1.5);
    expect([w.key(0, FLOOR + 1, -2), w.key(0, FLOOR + 2, -2)]).toEqual(["oak_door", "oak_door"]);
    const shut = [w.get(0, FLOOR + 1, -2), w.get(0, FLOOR + 2, -2)];
    use(sim, 0.5, FLOOR + 1.6, -1.2);
    expect(w.get(0, FLOOR + 1, -2)).not.toBe(shut[0]);
    expect(w.get(0, FLOOR + 2, -2)).not.toBe(shut[1]);
  });
  it("lays a torch from the other hand while the pickaxe stays in this one", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "stone_pickaxe"); give(sim, SLOT.offhand, "torch", 3);
    use(sim, 0.5, FLOOR + 1, -1.5);
    expect(w.key(0, FLOOR + 1, -2)).toBe("torch");
    expect(sim.player.slots[SLOT.offhand]).toEqual({ item: "torch", count: 2 });
    expect(sim.player.slots[0]).toEqual({ item: "stone_pickaxe", count: 1 });
  });
  it("never sets a block into its maker, nor plants where nothing grows", () => {
    const w = new FakeWorld(7, BLOCK.sand), sim = quietSim(w);
    give(sim, 0, "stone", 3); use(sim, 0.5, FLOOR + 1, 0.5);
    expect(w.get(0, FLOOR + 1, 0)).toBe(0);
    give(sim, 0, "oak_sapling", 3); use(sim, 0.5, FLOOR + 1, -1.5);
    expect(have(sim, "oak_sapling")).toBe(3);
    give(sim, 0, "cactus", 2); use(sim, 0.5, FLOOR + 1, -1.5);
    expect(w.key(0, FLOOR + 1, -2)).toBe("cactus");
    expect(seconds(1)).toBe(60);
  });
});

describe("buckets, hoe, flint and steel", () => {
  it("scoops up a source and pours it out again", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    w.put(0, FLOOR, -2, "water"); give(sim, 0, "bucket");
    use(sim, 0.5, FLOOR + 0.9, -1.5);
    expect(sim.player.slots[0]?.item).toBe("water_bucket");
    expect(w.get(0, FLOOR, -2)).toBe(0);
    use(sim, 2.5, FLOOR + 1, 0.5);
    expect(sim.player.slots[0]?.item).toBe("bucket");
    expect(w.key(2, FLOOR + 1, 0)).toBe("water");
  });
  it("turns grass into a field and wears the hoe", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    give(sim, 0, "wood_hoe"); use(sim, 0.5, FLOOR + 1, -1.5);
    expect(w.key(0, FLOOR, -2)).toBe("farmland");
    expect(sim.player.slots[0]?.wear).toBe(1);
  });
});
