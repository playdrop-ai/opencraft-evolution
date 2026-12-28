/** The hall under the camp is sound. */
import { describe, expect, it } from "vitest";
import { stateId, stateVariant } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { V_HEAD, WELL, World } from "../src/world";

const SEEDS = [1, 7, 42, 90210];
const hall = (seed: number) => { const w = new World(seed); w.load(0, 0, 3); return { w, d: w.deep, key: (x: number, y: number, z: number) => blockDef(w.get(x, y, z)).key, solid: (x: number, y: number, z: number) => blockDef(w.get(x, y, z)).solid }; };

describe("the hall under the camp", () => {
  it("stands under the camp in every world, with a lamp, four pillars, an old bed and a chest", () => {
    for (const seed of SEEDS) {
      const { w, d, key, solid } = hall(seed);
      expect(Math.hypot(d.plate.x - w.spawn.x, d.plate.z - w.spawn.z), `seed ${seed}`).toBeLessThan(12); expect(d.plate.y).toBeGreaterThan(d.lid.high);
      expect(key(d.x, d.y, d.z)).toBe("waylamp_dark"); expect(key(d.hammock.x, d.hammock.y, d.hammock.z)).toBe("bed"); expect(key(d.basket.x, d.basket.y, d.basket.z)).toBe("chest");
      // The foot of the bed is the cell the plan names, and its head lies beside it.
      const head = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => { const s = w.get(d.hammock.x + a, d.hammock.y, d.hammock.z + b); return stateId(s) === BLOCK.bed && (stateVariant(s) & V_HEAD) !== 0; });
      expect(head.length).toBe(1); expect(stateVariant(w.get(d.hammock.x, d.hammock.y, d.hammock.z)) & V_HEAD).toBe(0);
      expect(d.braziers.length).toBe(4); for (const b of d.braziers) { expect(solid(b.x, b.y - 1, b.z)).toBe(true); for (let y = b.y; y < b.y + 4; y++) expect(w.get(b.x, y, b.z)).toBe(0); }
    }
  });
  it("is closed by a square lid of umbrite under the turf in the middle of the camp, over an open shaft", () => {
    for (const seed of SEEDS) {
      const { w, d } = hall(seed); let umbrite = 0;
      for (let y = d.lid.low; y <= d.lid.high; y++) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) { const id = stateId(w.get(d.x + x, y, d.z + z)); expect(id, `seed ${seed} at ${x},${y},${z}`).toBe(Math.max(Math.abs(x), Math.abs(z)) <= 1 ? BLOCK.umbrite_ore : BLOCK.bedrock); if (id === BLOCK.umbrite_ore) umbrite++; }
      expect(umbrite).toBe(27);
      // The nine soft cells of the camp floor lie right over it: no corner to dig down to rock that never gives way.
      // Nothing but turf shows where it is, and turf can turn to glow (src/sim/deep.ts asks for a whole block of earth).
      for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) { const top = blockDef(w.get(d.plate.x + x, d.plate.y, d.plate.z + z)); expect(top.key, `seed ${seed}`).toBe("grass_block"); expect([top.family, top.shape]).toEqual(["earth", "cube"]); }
      for (let y = d.y + 1; y < d.lid.low; y++) expect(w.get(d.x, y, d.z), `seed ${seed} at ${y}`).toBe(0);
    }
  });
  it("lets nothing in or out but through the lid and the bricked doorway", () => {
    for (const seed of SEEDS) {
      const { w, d } = hall(seed), start = [d.x + 2, d.y, d.z], seen = new Set([start.join()]), edge = [start]; let out = 0;
      while (edge.length) {
        const [x, y, z] = edge.pop()!;
        if (Math.hypot(x, z) > WELL.radius + 4 || y > d.lid.high) { out++; break; }
        for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const k = [x + a, y + b, z + c], id = k.join(); if (!seen.has(id) && !blockDef(w.get(k[0], k[1], k[2])).solid) { seen.add(id); edge.push(k); } }
      }
      expect(out, `seed ${seed}`).toBe(0); expect(seen.size).toBeGreaterThan(5000);
    }
  });
  it("breaks a fall with a ring of glowspring that is at rest", () => {
    for (const seed of SEEDS) {
      const { w, d } = hall(seed); let wet = 0;
      for (let x = -18; x <= 18; x++) for (let z = -18; z <= 18; z++) for (let y = 4; y < d.y + 4; y++) {
        const b = blockDef(w.get(x, y, z)); if (b.shape !== "liquid" || Math.hypot(x, z) > WELL.moatOut + 1) continue;
        wet++; for (const [a, c, e] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) { const o = blockDef(w.get(x + a, y + c, z + e)); expect(o.solid || o.shape === "liquid", `seed ${seed} at ${x},${y},${z}`).toBe(true); }
      }
      expect(wet).toBeGreaterThan(100);
    }
  });
  it("marks flags along all four trails", () => {
    const { w } = hall(7); expect(w.roads.length).toBe(4); for (const r of w.roads) { expect(r.length).toBeGreaterThan(3); expect(r.length).toBeLessThan(32); }
  });
});
