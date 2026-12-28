/** Trees and everything small that grows: where it stands, how big it gets, and how much of it there is. */
import { describe, expect, it } from "vitest";
import { BLOCK, blockDef, stageOf, standsOn } from "../src/content/blocks";
import { CHUNK, HEIGHT, SEA, stateId } from "../src/contract";
import { Generator, World, type RegionKey } from "../src/world";
import { FACING_X, FACING_Z, facingOf } from "../src/world/variants";
import { newColumn } from "../src/world/gen/climate";
import { TreeKind, giantAt, treesIn, type Ground } from "../src/world/gen/trees";

const keyOf = (state: number): string => blockDef(state).key;
/** Ground as the trees see it, for asking about them without building chunks. */
function groundOf(g: Generator): (x: number, z: number) => Ground {
  return (x, z) => { const t = g.terrain(x >> 4, z >> 4), n = ((z & 15) << 4) | (x & 15); return { top: t.tops[n], block: t.blocks[(t.tops[n] << 8) | n], region: t.region[n], woods: t.woods[n], cold: t.cold[n] }; };
}
/** Middles of squares of 48 blocks that lie in one region as a whole, nearest first. */
function spotsIn(g: Generator, region: RegionKey, n: number): [number, number][] {
  const out: [number, number, number][] = [];
  for (let z = -1500; z <= 1500; z += 50) for (let x = -1500; x <= 1500; x += 50) if ([[0, 0], [24, 24], [-24, 24], [24, -24], [-24, -24]].every(([a, b]) => g.regionAt(x + a, 127, z + b) === region)) out.push([x, z, x * x + z * z]);
  return out.sort((a, b) => a[2] - b[2]).slice(0, n).map(([x, z]) => [x, z]);
}
/** How often each block stands in the finished chunks of some squares of a region, for every 256 columns. */
function census(g: Generator, region: RegionKey, n = 8): Record<string, number> {
  const spots = spotsIn(g, region, n), sum: Record<string, number> = {};
  expect(spots.length, region).toBeGreaterThan(1);
  for (const [x, z] of spots) for (const s of g.chunk(x >> 4, z >> 4)) { const k = keyOf(s); sum[k] = (sum[k] ?? 0) + 1 / spots.length; }
  return sum;
}

describe("plants", () => {
  it("stand on what they grow on, in every region", () => {
    const wrong: string[] = [], seen = new Set<string>();
    for (const seed of [7, 42]) {
      const w = new World(seed), g = w.generator;
      const spots = (["plains", "forest", "birch_forest", "taiga", "snowy_peaks", "desert", "red_canyon", "swamp"] as const).flatMap((r) => spotsIn(g, r, 5));
      for (const [px, pz] of [...spots, [0, 0], [60, 60]]) {
        w.load(px, pz, 1);
        for (let z = pz - 16; z < pz + 16; z++) for (let x = px - 16; x < px + 16; x++) for (let y = 1; y < HEIGHT - 1; y++) {
          const s = w.get(x, y, z), d = blockDef(s);
          if (s === 0 || (d.shape !== "plant" && d.shape !== "flat" && d.key !== "cactus" && d.key !== "vines")) continue;
          seen.add(d.key);
          const what = `${d.key} at ${x},${y},${z}, world ${seed}`, sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ side: w.get(x + a, y, z + b), foot: w.get(x + a, y - 1, z + b) }));
          if (d.key === "vines") { const f = facingOf(s); if (!blockDef(w.get(x - FACING_X[f], y, z - FACING_Z[f])).solid && keyOf(w.get(x, y + 1, z)) !== "vines") wrong.push(what); continue; }
          if (!standsOn(s, w.get(x, y - 1, z))) wrong.push(`${what} on ${keyOf(w.get(x, y - 1, z))}`);
          if (d.key === "cactus" && sides.some((n) => blockDef(n.side).solid || keyOf(n.side) === "cactus")) wrong.push(`${what} touches something`);
          if (d.key === "sugar_cane" && keyOf(w.get(x, y - 1, z)) !== "sugar_cane" && !sides.some((n) => keyOf(n.foot) === "water")) wrong.push(`${what} away from water`);
          if (d.key === "berry_bush" && stageOf(s) > 3) wrong.push(`${what} has no such stage`);
        }
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    for (const k of ["short_grass", "fern", "dandelion", "poppy", "cornflower", "red_mushroom", "brown_mushroom", "berry_bush", "sugar_cane", "cactus", "dead_bush", "lily_pad", "vines"]) expect(seen, k).toContain(k);
  }, 300_000);

  it("give each region its own look", () => {
    const g = new Generator(7), of = (r: RegionKey): Record<string, number> => census(g, r);
    const plains = of("plains"), forest = of("forest"), birch = of("birch_forest"), taiga = of("taiga"), desert = of("desert"), canyon = of("red_canyon"), swamp = of("swamp"), peaks = of("snowy_peaks");
    expect(plains.short_grass).toBeGreaterThan(20);
    // About one patch of flowers in sight from anywhere: enough to find, and never a carpet.
    const flowers = (plains.dandelion ?? 0) + (plains.poppy ?? 0) + (plains.cornflower ?? 0); expect(flowers).toBeGreaterThan(0.5); expect(flowers).toBeLessThan(3);
    expect(plains.oak_log ?? 0).toBeLessThan(12);
    expect(forest.oak_log).toBeGreaterThan(20); expect(birch.birch_log).toBeGreaterThan(20); expect(taiga.spruce_log).toBeGreaterThan(20);
    expect(desert.sand).toBeGreaterThan(300); expect(desert.cactus ?? 0).toBeGreaterThan(0.2); expect(desert.oak_log ?? 0).toBe(0);
    expect(canyon.red_sand + canyon.red_sandstone).toBeGreaterThan(800); expect(swamp.lily_pad).toBeGreaterThan(2); expect(swamp.mud).toBeGreaterThan(30);
    expect((peaks.snow_block ?? 0) + (peaks.snow_layer ?? 0)).toBeGreaterThan(20);
  }, 300_000);

  it("keep enough for the first days near the camp: cane at the water, berries, flowers and seeds", () => {
    for (const seed of [1, 2, 3, 7, 42, 1234]) {
      const g = new Generator(seed), sum: Record<string, number> = {};
      for (let z = -10; z < 10; z++) for (let x = -10; x < 10; x++) for (const s of g.chunk(x, z)) { const k = keyOf(s); sum[k] = (sum[k] ?? 0) + 1; }
      const what = `seed ${seed}`;
      expect(sum.sugar_cane ?? 0, what).toBeGreaterThan(20); expect(sum.berry_bush ?? 0, what).toBeGreaterThan(4); expect(sum.short_grass, what).toBeGreaterThan(500);
      expect((sum.dandelion ?? 0) + (sum.poppy ?? 0) + (sum.cornflower ?? 0), what).toBeGreaterThan(100); expect(sum.clay ?? 0, what).toBeGreaterThan(20); expect(sum.gravel, what).toBeGreaterThan(100); expect(sum.sand, what).toBeGreaterThan(100);
    }
  }, 300_000);
});

describe("trees", () => {
  it("have the classic proportions, and here and there an old giant", () => {
    const tall: Partial<Record<TreeKind, number[]>> = {};
    for (const seed of [7, 42]) {
      const g = new Generator(seed), ground = groundOf(g);
      for (const r of ["forest", "birch_forest", "taiga", "swamp"] as const) for (const [px, pz] of spotsIn(g, r, 6)) {
        const cx = px >> 4, cz = pz >> 4;
        for (const t of treesIn(g.layout, ground, cx * CHUNK, cz * CHUNK, CHUNK)) {
          if (t.x >> 4 !== cx || t.z >> 4 !== cz) continue;
          const b = g.chunk(cx, cz); let h = 0;
          while (keyOf(b[((t.y + 1 + h) << 8) | ((t.z & 15) << 4) | (t.x & 15)]).endsWith("_log")) h++;
          (tall[t.kind] ??= []).push(h);
        }
      }
    }
    const range = (k: TreeKind): [number, number] => [Math.min(...tall[k]!), Math.max(...tall[k]!)];
    for (const [k, low, high] of [[TreeKind.Oak, 4, 6], [TreeKind.Birch, 5, 7], [TreeKind.Spruce, 7, 12], [TreeKind.SwampOak, 5, 6]] as const) {
      const [a, b] = range(k);
      // A bough of a neighbour may stand on top of a trunk.
      expect(a, `kind ${k}`).toBeGreaterThanOrEqual(low); expect(b, `kind ${k}`).toBeLessThanOrEqual(high + 3); expect(tall[k]!.length).toBeGreaterThan(10);
    }
    let giants = 0;
    const g = new Generator(7), ground = groundOf(g);
    for (let j = -8; j < 8; j++) for (let i = -8; i < 8; i++) if (giantAt(g.layout, ground, i, j)) giants++;
    expect(giants).toBeGreaterThan(5); expect(giants).toBeLessThan(80);
  }, 300_000);
  it("stand on soil, off the trails and out of the first view", () => {
    for (const seed of [7, 1234]) {
      const g = new Generator(seed), l = g.layout, ground = groundOf(g);
      for (const t of treesIn(l, ground, -160, -160, 320)) {
        const what = `tree at ${t.x},${t.y},${t.z}, seed ${seed}`, at = l.trailAt(t.x, t.z);
        expect(at === null || at.d > 2.5, what).toBe(true); expect(l.inView(t.x, t.z), what).toBe(false); expect(t.y, what).toBeGreaterThanOrEqual(SEA - 1);
      }
    }
  });
  it("wear snow where it is cold, and a frozen lake can be walked on", () => {
    // One slow noise says how cold it is, so the cold chunks are found without making any land.
    const g = new Generator(7), col = newColumn(), cold: [number, number][] = [];
    for (let z = -60; z < 60; z += 3) for (let x = -60; x < 60; x += 3) if ([[0, 0], [15, 15], [0, 15], [15, 0]].every(([a, b]) => g.layout.column(x * CHUNK + a, z * CHUNK + b, col).cold > 0.97)) cold.push([x, z]);
    const lakes = cold.filter(([x, z]) => g.layout.column(x * CHUNK + 8, z * CHUNK + 8, col).height < SEA - 1).slice(0, 6);
    let snowed = 0, ice = 0, wet = 0;
    for (const [x, z] of [...cold.filter((_, k) => k % 12 === 0), ...lakes]) {
      const b = g.chunk(x, z);
      for (let n = 0; n < 256; n++) { const s = stateId(b[((SEA - 1) << 8) | n]); if (s === BLOCK.ice) ice++; else if (s === BLOCK.water && b[(SEA << 8) | n] === 0) wet++; }
      for (const s of b) if (stateId(s) === BLOCK.snow_layer) snowed++;
    }
    expect(snowed).toBeGreaterThan(1000); expect(ice).toBeGreaterThan(200); expect(wet).toBe(0);
  });
});
