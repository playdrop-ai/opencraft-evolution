/** What makes the land worth a walk: hills in shelves, woods one can walk through, shafts, lakes below, and animals that leave room. */
import { describe, expect, it } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { CHUNK, HEIGHT, SEA, stateId } from "../src/contract";
import { Sim } from "../src/sim/sim";
import { World } from "../src/world";
import { shaftOf } from "../src/world/gen/shafts";
import { LAVA_LEVEL, POOL_LEVEL, dryFor, poolAt } from "../src/world/gen/terrain";
import { walk } from "./world-walk";

const keyOf = (state: number): string => blockDef(state).key;
const isLeaf = (state: number): boolean => keyOf(state).endsWith("_leaves");

describe("hills", () => {
  it("stand in shelves with walls between them instead of one step after another", () => {
    // Steps between neighbours on hilly land. Before there were shelves, a third of all of them was one block high and hardly any higher.
    for (const seed of [7, 42, 1234]) {
      const g = new World(seed).generator, steps = [0, 0, 0]; let hills = 0;
      for (let cz = -40; cz < 40; cz += 8) for (let cx = -40; cx < 40; cx += 8) {
        const { tops } = g.terrain(cx, cz), low = Math.min(...tops);
        if (low < SEA || Math.max(...tops) - low < 8) continue;
        hills++;
        for (let c = 0; c < 240; c++) if ((c & 15) < 15) for (const next of [1, CHUNK]) steps[Math.min(2, Math.abs(tops[c] - tops[c + next]))]++;
      }
      const all = steps.reduce((a, b) => a + b, 0), [level, one, wall] = steps.map((n) => n / all), what = `seed ${seed}, ${hills} chunks: ${level.toFixed(3)} ${one.toFixed(3)} ${wall.toFixed(3)}`;
      expect(hills, what).toBeGreaterThan(12); expect(level, what).toBeGreaterThan(0.56); expect(one, what).toBeLessThan(0.31); expect(wall, what).toBeGreaterThan(0.06);
    }
  }, 120_000);
});

describe("woods", () => {
  it("leave room to walk under every crown, and light on the ground", () => {
    for (const seed of [7, 42]) {
      const w = new World(seed), g = w.generator; let open = 0, ground = 0, low = 0, under = 0, seen = 0;
      for (let cz = -40; cz < 40 && seen < 24; cz += 3) for (let cx = -40; cx < 40 && seen < 24; cx += 3) {
        const t = g.terrain(cx, cz);
        if (["forest", "birch_forest"].includes(g.regionAt(cx * CHUNK + 8, 127, cz * CHUNK + 8)) === false || t.woods.reduce((a, b) => a + b, 0) / 256 < 90) continue;
        seen++;
        const b = g.chunk(cx, cz);
        for (let c = 0; c < 256; c++) {
          let y = t.tops[c] + 1, first = 0;
          for (; y < HEIGHT; y++) if (isLeaf(b[(y << 8) | c])) { first = y - t.tops[c] - 1; break; }
          ground++;
          // A bush begins at the ground. It is a bush and no crown.
          if (y === HEIGHT) open++; else if (first > 0) { under++; if (first < 3) low++; }
        }
      }
      const what = `seed ${seed}, ${seen} chunks`;
      expect(seen, what).toBeGreaterThan(8);
      // On a slope the crown of a tree below comes near to the ground above it.
      expect(low / under, what).toBeLessThan(0.16);
      expect(open / ground, what).toBeGreaterThan(0.3); expect(open / ground, what).toBeLessThan(0.75);
    }
  }, 120_000);
});

describe("below", () => {
  it("shafts let the day down to a pool, and whoever has jumped can walk up again", () => {
    for (const seed of [7, 42]) {
      const w = new World(seed), l = w.generator.layout, found = []; let square = 0;
      for (let j = -5; j < 5; j++) for (let i = -5; i < 5; i++) { square++; const s = shaftOf(l, i, j, dryFor(l.seed)); if (s) found.push(s); }
      // One here and there, not a land full of holes.
      expect(found.length, `seed ${seed}`).toBeGreaterThan(4); expect(found.length / square, `seed ${seed}`).toBeLessThan(0.4);
      for (const s of found.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z).slice(0, 3)) {
        w.load(s.x, s.z, 1); let y = HEIGHT - 1; while (w.get(s.x, y, s.z) === 0) y--;
        const what = `shaft at ${s.x},${s.z}, seed ${seed}`;
        expect(y, what).toBe(18); expect(stateId(w.get(s.x, y, s.z)), what).toBe(BLOCK.water); expect(w.light(s.x, y + 1, s.z) >> 12, what).toBe(15);
        const ground = (x: number, z: number): number => { return w.generator.terrain(x >> 4, z >> 4).tops[((z & 15) << 4) | (x & 15)] + 1; };
        const out = [[9, 0], [-9, 0], [0, 9], [0, -9]].map(([a, b], i) => ({ name: `out ${i}`, x: s.x + a, y: ground(s.x + a, s.z + b), z: s.z + b, near: 3 }));
        expect(walk(w, { x: s.x - 3, y: 19, z: s.z - 3 }, out, 40).size, what).toBeGreaterThan(0);
      }
    }
  }, 120_000);
  it("has lakes in some of its caves, over rock and never over lava", () => {
    const w = new World(7), g = w.generator; let wet = 0, chunks = 0;
    for (let cz = -60; cz < 60 && chunks < 30; cz += 4) for (let cx = -60; cx < 60 && chunks < 30; cx += 4) {
      if ([[0, 0], [15, 15], [0, 15], [15, 0]].some(([a, b]) => poolAt(7, cx * CHUNK + a, cz * CHUNK + b) < 0.35)) continue;
      chunks++;
      const b = g.chunk(cx, cz);
      for (let c = 0; c < 256; c++) for (let y = 1; y <= POOL_LEVEL + 1; y++) {
        const id = stateId(b[(y << 8) | c]);
        if (id === BLOCK.lava) throw new Error(`lava under a lake in ${cx},${cz}`);
        if (id === BLOCK.water) { wet++; expect(y).toBeGreaterThan(LAVA_LEVEL + 1); expect(y).toBeLessThanOrEqual(POOL_LEVEL); }
      }
    }
    expect(chunks).toBeGreaterThan(8); expect(wet / chunks).toBeGreaterThan(20);
  }, 120_000);
});

describe("animals", () => {
  it("graze in sight of the camp and leave room there: hardly ever two within eight steps", () => {
    let seconds = 0, crowded = 0, inSight = 0;
    for (const seed of [7, 42, 90210]) {
      const w = new World(seed); w.load(0, 0, 4);
      const sim = new Sim({ world: w, mode: "journey", spawn: w.spawn, waylamps: w.waylamps });
      for (let t = 0; t < 60 * 100; t++) {
        sim.step();
        if (t % 60 || t < 60 * 20) continue;
        const land = sim.creatures.filter((c) => !CREATURES[c.kind].spawn.water).map((c) => Math.hypot(c.x - sim.player.x, c.z - sim.player.z));
        seconds++; if (land.filter((d) => d < 8).length > 1) crowded++; if (land.filter((d) => d < 48).length > 2) inSight++;
      }
    }
    expect(crowded / seconds).toBeLessThan(0.08); expect(inSight / seconds).toBeGreaterThan(0.6);
  }, 120_000);
});
