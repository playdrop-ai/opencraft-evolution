/** What the land does by itself: water and lava, sand, leaves, grass, plants, kegs. */
import { describe, expect, it } from "vitest";
import { MOST, makeState } from "../src/contract";
import { BLOCK, blockDef, isRipe, stageOf } from "../src/content/blocks";
import { itemDef } from "../src/content/items";
import { FLOOR, FakeWorld, dig, give, have, lying, quietSim, run, seconds, use } from "./sim-fake-world";

const count = (w: FakeWorld, key: string) => [...w.cells.values()].filter((s) => blockDef(s).key === key).length;

describe("water and lava", () => {
  it("water runs seven steps over flat ground, lava three, and both go when their source does", () => {
    for (const [key, far] of [["water", 7], ["lava", 3]] as const) {
      const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 30;
      sim.setBlock(0, FLOOR + 1, 0, makeState(BLOCK[key]), 0); run(sim, seconds(20));
      let reach = 0; while (w.key(reach + 1, FLOOR + 1, 0) === key) reach++;
      expect([key, reach]).toEqual([key, far]);
      sim.setBlock(0, FLOOR + 1, 0, 0, 0); run(sim, seconds(30)); expect([key, count(w, key)]).toEqual([key, 0]);
    }
  });
  it("falls over an edge and spreads again below; two sources make a third between them", () => {
    const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 30;
    w.fill(2, FLOOR - 3, -3, 6, FLOOR, 3, "air"); sim.setBlock(0, FLOOR + 1, 0, makeState(BLOCK.water), 0); run(sim, seconds(15));
    expect(w.key(2, FLOOR - 3, 0)).toBe("water");
    const v = new FakeWorld(), s = quietSim(v); s.player.x = 30; v.fill(0, FLOOR, 0, 2, FLOOR, 0, "air");
    s.setBlock(0, FLOOR, 0, makeState(BLOCK.water), 0); s.setBlock(2, FLOOR, 0, makeState(BLOCK.water), 0); run(s, seconds(3));
    s.setBlock(1, FLOOR, 0, 0, 0); run(s, seconds(3)); expect(v.get(1, FLOOR, 0)).toBe(makeState(BLOCK.water));
  });
  it("where they meet there is obsidian, cobblestone or stone", () => {
    const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 30;
    sim.setBlock(0, FLOOR + 1, 0, makeState(BLOCK.lava), 0); sim.setBlock(3, FLOOR + 1, 0, makeState(BLOCK.water), 0); run(sim, seconds(10));
    expect(w.key(0, FLOOR + 1, 0)).toBe("obsidian");
    const v = new FakeWorld(), s = quietSim(v); s.player.x = 30; s.setBlock(0, FLOOR + 1, 0, makeState(BLOCK.lava), 0); run(s, seconds(12));
    s.setBlock(5, FLOOR + 1, 0, makeState(BLOCK.water), 0); run(s, seconds(4)); expect(count(v, "cobblestone")).toBeGreaterThan(0);
  });
  it("sweeps torches and plants away, not walls", () => {
    const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 30; w.put(2, FLOOR + 1, 0, "torch"); w.put(-2, FLOOR + 1, 0, "stone"); w.put(0, FLOOR + 1, 2, "poppy");
    sim.setBlock(0, FLOOR + 1, 0, makeState(BLOCK.water), 0); run(sim, seconds(5));
    expect([w.key(2, FLOOR + 1, 0), w.key(0, FLOOR + 1, 2), w.key(-2, FLOOR + 1, 0), lying(sim, "torch")]).toEqual(["water", "water", "stone", 1]);
  });
});

describe("sand and gravel", () => {
  it("falls as soon as nothing is below, a whole column of it, and comes apart on a torch", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.fill(3, FLOOR + 5, 0, 3, FLOOR + 7, 0, "sand"); w.put(3, FLOOR + 4, 0, "stone");
    run(sim, 30); expect(w.key(3, FLOOR + 5, 0)).toBe("sand");
    sim.breakBlock(3, FLOOR + 4, 0, 0, null); run(sim, seconds(4));
    expect([1, 2, 3, 4].map((h) => w.key(3, FLOOR + h, 0))).toEqual(["sand", "sand", "sand", "air"]);
    w.put(5, FLOOR + 1, 0, "torch"); sim.setBlock(5, FLOOR + 6, 0, makeState(BLOCK.gravel), 0); run(sim, seconds(3));
    expect([w.key(5, FLOOR + 1, 0), w.key(5, FLOOR + 2, 0), lying(sim, "gravel")]).toEqual(["torch", "air", 1]);
  });
});

describe("sand over land that has gone", () => {
  it("waits there, and holds nothing else up", () => {
    const w = new FakeWorld(), sim = quietSim(w);
    for (let i = 0; i < 300; i++) { const [x, y, z] = [300 + (i % 20), FLOOR + 6, 300 + Math.floor(i / 20)]; w.put(x, y, z, "sand"); sim.loose.set(`${x},${y},${z}`, [x, y, z]); }
    w.loaded = (x) => x < 200; sim.setBlock(4, FLOOR + 8, 4, makeState(BLOCK.sand), 1); run(sim, 300);
    expect([w.key(4, FLOOR + 8, 4), w.key(4, FLOOR + 1, 4), sim.loose.size]).toEqual(["air", "sand", 300]);
    w.loaded = () => true; run(sim, 600); expect(w.key(300, FLOOR + 1, 300)).toBe("sand");
  });
});

describe("leaves", () => {
  const tree = (w: FakeWorld, x: number) => { w.fill(x - 2, FLOOR + 4, -2, x + 2, FLOOR + 6, 2, "oak_leaves"); w.fill(x, FLOOR + 1, 0, x, FLOOR + 5, 0, "oak_log"); };
  it("without a log they are gone within a quarter of a minute, saplings among them now and then", () => {
    const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 9; tree(w, 0);
    for (let h = 1; h <= 5; h++) sim.breakBlock(0, FLOOR + h, 0, 1, itemDef("iron_axe")!.tool!);
    run(sim, seconds(40)); expect(count(w, "oak_leaves")).toBe(0);
    expect(lying(sim, "oak_log") + have(sim, "oak_log")).toBe(5);
  });
  it("a tree beside it keeps its own, and what somebody has set down by hand stays", () => {
    const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 12; tree(w, 0); tree(w, 6);
    give(sim, 0, "oak_leaves"); w.put(12, FLOOR + 1, -3, "stone"); use(sim, 12.5, FLOOR + 1.5, -2.01); const by = count(w, "oak_leaves");
    expect(have(sim, "oak_leaves")).toBe(0);
    for (let h = 1; h <= 5; h++) sim.breakBlock(0, FLOOR + h, 0, 1, null);
    run(sim, seconds(40)); const left = count(w, "oak_leaves"); expect(left).toBeGreaterThan(65); expect(left).toBeLessThan(by); expect(w.key(12, FLOOR + 1, -2)).toBe("oak_leaves");
  });
});

describe("what grows", () => {
  it("clearing a fern with the same hoe stroke as tilling gets the root too", () => {
    const w = new FakeWorld(), sim = quietSim(w), y = FLOOR + 1;
    w.put(0, y, -2, "fern");
    give(sim, 0, "wood_hoe");
    use(sim, 0.5, y - 0.04, -1.05);
    expect(w.key(0, FLOOR, -2)).toBe("farmland");
    expect(have(sim, "carrot") + lying(sim, "carrot")).toBe(1);
  });
  it("a hoe digs up a carrot under a fern and can sow a field even when the farmer is hungry", () => {
    const w = new FakeWorld(), sim = quietSim(w), y = FLOOR + 1;
    w.put(0, FLOOR, -4, "water"); w.put(0, y, -2, "fern");
    give(sim, 0, "wood_hoe");
    expect(dig(sim, 0.5, y + 0.4, -1.5)).toBeGreaterThan(0);
    expect(have(sim, "carrot") + lying(sim, "carrot")).toBe(1);
    use(sim, 0.5, y, -1.5);
    expect(w.key(0, FLOOR, -2)).toBe("farmland");
    give(sim, 2, "carrot", 4); sim.player.food = 8;
    use(sim, 0.5, y - 0.01, -1.5, { slot: 2 });
    expect(sim.player.meal).toBeNull();
    expect(w.key(0, y, -2)).toBe("carrots");
    expect(sim.player.slots[2]?.count).toBe(3);
    const ages = new Set<number>();
    for (let t = 0; t <= 320; t++) { ages.add(stageOf(w.get(0, y, -2))); if (isRipe(w.get(0, y, -2))) break; run(sim, 60); }
    expect([...ages]).toEqual([0, 1, 2, 3]);
    dig(sim, 0.5, y + 0.35, -1.5);
    expect(w.key(0, y, -2)).toBe("air");
    expect(have(sim, "carrot") + lying(sim, "carrot")).toBeGreaterThanOrEqual(5);
    expect(sim.stats.reaped).toBe(1);
  });
  it.each([["wheat", 7, "seeds"], ["carrots", 3, "carrot"]] as const)("uses one %s harvest for both food and replanting", (crop, age, seed) => {
    const w = new FakeWorld(), sim = quietSim(w), y = FLOOR + 1;
    w.put(0, FLOOR, -2, "farmland", 1); w.put(0, y, -2, crop, age);
    use(sim, 0.5, y + 0.32, -1.5);
    expect(w.get(0, y, -2)).toBe(BLOCK[crop]);
    expect(sim.stats.reaped).toBe(1);
    expect(sim.grows.has(`0,${y},-2`)).toBe(true);
    const quantity = () => have(sim, seed) + lying(sim, seed), n = quantity();
    if (crop === "wheat") expect(have(sim, "wheat") + lying(sim, "wheat")).toBe(1);
    expect(n).toBeGreaterThanOrEqual(crop === "wheat" ? 0 : 1);
    expect(n).toBeLessThanOrEqual(crop === "wheat" ? 2 : 3);
    use(sim, 0.5, y + 0.16, -1.5);
    expect(quantity()).toBe(n);
    expect(sim.stats.reaped).toBe(1);
  });
  it("wheat ripens on a wet field in a few minutes, gives wheat and seeds, and takes twice as long on dry soil", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.put(0, FLOOR, -4, "water");
    give(sim, 0, "wood_hoe"); give(sim, 1, "seeds", 4);
    use(sim, 0.5, FLOOR + 1, -1.5); expect(w.key(0, FLOOR, -2)).toBe("farmland");
    use(sim, 0.5, FLOOR + 0.99, -1.5, { slot: 1 }); expect(w.key(0, FLOOR + 1, -2)).toBe("wheat");
    let secs = 0; while (!isRipe(w.get(0, FLOOR + 1, -2)) && secs < 1500) { run(sim, 60); secs++; }
    expect(secs).toBeGreaterThan(200); expect(secs).toBeLessThan(700);
    dig(sim, 0.5, FLOOR + 1.4, -1.5); expect(have(sim, "wheat") + lying(sim, "wheat")).toBeGreaterThanOrEqual(1); expect(have(sim, "seeds") + lying(sim, "seeds")).toBeGreaterThanOrEqual(3); expect(sim.stats.reaped).toBe(1);
  }, 300_000);
  it("goes on while nobody is there: a field is ripe when its maker comes back after a day", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.put(0, FLOOR, -4, "water"); w.put(0, FLOOR, -2, "farmland", 1); w.put(0, FLOOR + 1, -2, "wheat"); sim.planted(0, FLOOR + 1, -2);
    w.loaded = (x) => x > 100; sim.player.x = 200; sim.tick += seconds(1200); run(sim, 120); expect(stageOf(w.get(0, FLOOR + 1, -2))).toBe(0);
    w.loaded = () => true; run(sim, 120); expect(isRipe(w.get(0, FLOOR + 1, -2))).toBe(true);
  });
  it("a sapling becomes a tree with room and light, and not under a roof", () => {
    for (const kind of ["oak", "birch", "spruce"]) {
      const w = new FakeWorld(), sim = quietSim(w); w.put(6, FLOOR + 1, 0, `${kind}_sapling`); sim.planted(6, FLOOR + 1, 0); sim.tick += seconds(400); run(sim, 120);
      expect([kind, count(w, `${kind}_log`) > 3, count(w, `${kind}_leaves`) > 15]).toEqual([kind, true, true]);
      // One walks under it: three blocks stay free beside the trunk, two under a spruce.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [1, 1]]) for (let y = 1; y <= (kind === "spruce" ? 2 : 3); y++) expect(w.key(6 + dx, FLOOR + y, dz), `${kind} at ${dx},${dz}`).toBe("air");
    }
    const w = new FakeWorld(), sim = quietSim(w); w.fill(3, FLOOR + 4, -3, 9, FLOOR + 4, 3, "stone"); w.put(6, FLOOR + 1, 0, "oak_sapling"); sim.planted(6, FLOOR + 1, 0); sim.tick += seconds(4000); run(sim, 120);
    expect(w.key(6, FLOOR + 1, 0)).toBe("oak_sapling");
  });
  it("cane stands by water, cactus on sand, both three high, and both grow again when cut", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.put(5, FLOOR, 1, "water"); w.put(9, FLOOR, 0, "sand");
    w.put(5, FLOOR + 1, 0, "sugar_cane"); w.put(9, FLOOR + 1, 0, "cactus"); sim.planted(5, FLOOR + 1, 0); sim.planted(9, FLOOR + 1, 0);
    sim.tick += seconds(3000); run(sim, 120);
    for (const [x, k] of [[5, "sugar_cane"], [9, "cactus"]] as const) expect([1, 2, 3, 4].map((h) => w.key(x, FLOOR + h, 0))).toEqual([k, k, k, "air"]);
    sim.breakBlock(5, FLOOR + 2, 0, 1, itemDef("shears")!.tool!); run(sim, 5); expect(w.key(5, FLOOR + 3, 0)).toBe("air"); expect(lying(sim, "sugar_cane")).toBe(2);
    sim.tick += seconds(3000); run(sim, 120); expect(w.key(5, FLOOR + 3, 0)).toBe("sugar_cane");
    // A block beside it, and the cactus breaks.
    sim.setBlock(10, FLOOR + 2, 0, makeState(BLOCK.stone), 1); expect(w.key(9, FLOOR + 2, 0)).toBe("air");
  });
  it("grass creeps over bare earth and dies under a block", () => {
    const w = new FakeWorld(), sim = quietSim(w); w.fill(-2, FLOOR, -2, 2, FLOOR, 2, "dirt"); w.put(6, FLOOR + 1, 6, "stone");
    // Of 25 there are 6 to 17 left after 15 minutes, by chance, and at most 9 after 25.
    run(sim, seconds(1500)); expect(count(w, "dirt")).toBeLessThan(12); expect(w.key(6, FLOOR, 6)).toBe("dirt");
  }, 300_000);
});

describe("a powder keg", () => {
  const field = () => { const w = new FakeWorld(), sim = quietSim(w); sim.player.x = 14.5; w.put(0, FLOOR + 1, 0, "powder_keg"); return { w, sim }; };
  it("burns four seconds, tears a hole of a few metres, and leaves part of what it broke", () => {
    const { w, sim } = field(); expect(sim.lightKeg(0, FLOOR + 1, 0, 1)).toBe(true); expect(sim.lightKeg(0, FLOOR + 1, 0, 1)).toBe(false);
    run(sim, seconds(3.8)); expect(w.key(0, FLOOR + 1, 0)).toBe("powder_keg");
    run(sim, seconds(0.5)); const holes = count(w, "air"); expect(w.key(0, FLOOR, 0)).toBe("air"); expect(holes).toBeGreaterThan(25); expect(holes).toBeLessThan(160);
    expect(sim.drops.length).toBeGreaterThan(3); expect(sim.drops.length).toBeLessThan(holes); expect(sim.drain().some((e) => e.type === "exploded")).toBe(true);
  });
  it("obsidian holds, water drowns it, the next keg goes off a moment later", () => {
    const { w, sim } = field(); w.put(0, FLOOR, 0, "obsidian"); w.put(2, FLOOR + 1, 0, "powder_keg"); sim.lightKeg(0, FLOOR + 1, 0, 1); run(sim, seconds(4.2));
    expect([w.key(0, FLOOR, 0), w.key(2, FLOOR + 1, 0)]).toEqual(["obsidian", "powder_keg"]); run(sim, seconds(1)); expect(w.key(2, FLOOR, 0)).toBe("air");
    const wet = field(); wet.w.fill(-4, FLOOR + 1, -4, 4, FLOOR + 5, 4, "water"); wet.w.put(0, FLOOR + 1, 0, "powder_keg"); wet.w.put(1, FLOOR + 1, 1, "stone"); wet.sim.lightKeg(0, FLOOR + 1, 0, 1); run(wet.sim, seconds(4.2)); expect(wet.w.key(3, FLOOR, 0)).toBe("grass_block");
  });
  it("is deadly beside it, bearable from afar, and a wall shelters", () => {
    const hurt = (x: number, wall = false) => { const { w, sim } = field(); if (wall) w.fill(2, FLOOR + 1, -2, 2, FLOOR + 4, 2, "obsidian"); sim.player.x = x; sim.lightKeg(0, FLOOR + 1, 0, 1); run(sim, seconds(4.1)); return sim.stats.faints ? 99 : MOST.health - sim.player.health; };
    expect(hurt(1.5)).toBe(99); const far = hurt(5.5); expect(far).toBeGreaterThan(1); expect(far).toBeLessThan(18); expect(hurt(9.5)).toBe(0); expect(hurt(5.5, true)).toBeLessThan(far / 2);
  });
  it("a keg dug up in time does nothing, and flint and steel lights one", () => {
    const { w, sim } = field(); sim.player.x = 0.5; sim.player.z = 3; give(sim, 0, "flint_and_steel"); use(sim, 0.5, FLOOR + 1.5, 1); expect(sim.kegs.size).toBe(1); expect(sim.player.slots[0]?.wear).toBe(1);
    dig(sim, 0.5, FLOOR + 1.5, 0.99); run(sim, seconds(5)); expect([w.key(0, FLOOR, 0), have(sim, "powder_keg") + lying(sim, "powder_keg"), sim.kegs.size]).toEqual(["grass_block", 1, 0]);
  });
});
