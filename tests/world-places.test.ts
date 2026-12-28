/** Towers, trails and the small places: they stand on the ground, can be entered, and hold what they promise. */
import { describe, expect, it } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { stateId } from "../src/contract";
import { World, type Landmark, type LandmarkKind } from "../src/world";
import { smokeOf } from "../src/world/gen/places";
import { walk } from "./world-walk";

const keyOf = (w: World, x: number, y: number, z: number): string => blockDef(w.get(x, y, z)).key;
/** The nearest places of one kind to the camp. */
const nearest = (w: World, kind: LandmarkKind, n: number, far = 1500): Landmark[] => w.generator.layout.landmarksIn(-far, -far, far * 2).filter((l) => l.kind === kind).sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z).slice(0, n);
const KINDS = ["house", "watch", "shrine", "hut", "camp"] as const;

describe("lamp towers", () => {
  it("stand on every side of the camp, two to three minutes away, in more than one region", () => {
    for (const seed of [1, 2, 7, 42, 1234, 90210]) {
      const w = new World(seed), regions = new Set(w.waylamps.map((l) => l.region));
      expect(w.waylamps.length).toBe(4); expect(regions.size, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      for (const l of w.waylamps) { expect(Math.hypot(l.x, l.z)).toBeGreaterThan(150); expect(Math.hypot(l.x, l.z)).toBeLessThan(340); for (const o of w.waylamps) if (o !== l) expect(Math.hypot(o.x - l.x, o.z - l.z), `seed ${seed}`).toBeGreaterThan(120); }
    }
  });
  it("hold a dark lamp under an open sky, and four plinths with room for a fire", () => {
    for (const seed of [7, 42, 1234]) {
      const w = new World(seed);
      for (const l of w.waylamps) {
        w.load(l.x, l.z, 2);
        const what = `seed ${seed} tower ${l.index}`;
        expect(stateId(w.get(l.x, l.y, l.z)), what).toBe(BLOCK.waylamp_dark);
        for (let y = l.y + 1; y < 127; y++) expect(w.get(l.x, y, l.z), what).toBe(0);
        expect(l.braziers.length).toBe(4);
        for (const b of l.braziers) { for (let h = 0; h < 4; h++) expect(w.get(b.x, b.y + h, b.z), what).toBe(0); expect(blockDef(w.get(b.x, b.y - 1, b.z)).solid, what).toBe(true); }
        // Built high enough to be seen over the trees around it.
        let top = 0; for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) top = Math.max(top, w.top(l.x + x, l.z + z));
        expect(top - l.y, what).toBeGreaterThan(9);
      }
    }
  });
  it("have lamps' places along their trails, on firm ground with nothing in the way", () => {
    for (const seed of [7, 42]) {
      const w = new World(seed);
      expect(w.roads.length).toBe(4);
      for (const r of w.roads) {
        expect(r.length).toBeGreaterThan(6); expect(r.length).toBeLessThanOrEqual(30);
        let good = 0;
        for (const c of r) { w.loadChunk(c.x >> 4, c.z >> 4); if (blockDef(w.get(c.x, c.y, c.z)).solid && !blockDef(w.get(c.x, c.y + 1, c.z)).solid && !blockDef(w.get(c.x, c.y + 2, c.z)).solid) good++; }
        // The others lie where a bridge crosses the water.
        expect(good / r.length, `seed ${seed}`).toBeGreaterThan(0.55);
      }
    }
  });
  it("are reached by one strip of trodden earth without a gap, and no loose square of earth or stone lies in the grass round the camp", () => {
    for (const seed of [7, 42, 1234]) {
      const w = new World(seed), { layout } = w.generator, R = 40; w.load(0, 0, 3);
      const top = (x: number, z: number): string => { for (let y = 80; y > 20; y--) { const d = blockDef(w.get(x, y, z)); if (d.solid && !/leaves|log|fence/.test(d.key)) return d.key; } return ""; };
      for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
        const at = layout.trailAt(x, z), key = top(x, z), what = `seed ${seed} at ${x},${z}: ${key}`;
        if (at && at.d < 1.4 && Math.hypot(x, z) > 8) expect(key, what).not.toMatch(/^(grass_block|gravel)$/);
        // Bare earth lies in one piece, on a trail or in a clearing of the wood.
        if (key === "coarse_dirt") expect([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => /coarse_dirt|planks|sand|stone/.test(top(x + a, z + b))).length, what).toBeGreaterThan(0);
        if (/brick/.test(key)) expect(Math.hypot(x, z), what).toBeLessThan(11);
      }
    }
  });
});

describe("small places", () => {
  it("are met at least every few minutes, each kind in the land it belongs to", () => {
    for (const seed of [7, 42, 1234]) {
      const l = new World(seed).generator.layout.landmarksIn(-1000, -1000, 2000), n = Object.fromEntries(KINDS.map((k) => [k, l.filter((p) => p.kind === k).length]));
      expect(l.length, `seed ${seed}`).toBeGreaterThan(45); expect(l.length).toBeLessThan(140);
      for (const k of KINDS) expect(n[k], `${k}, seed ${seed}`).toBeGreaterThan(0);
    }
  });
  it.each(KINDS.map((k) => [k]))("%s: stands on the ground, has a chest one can walk to, and nothing buries it", (kind) => {
    let entered = 0, seen = 0;
    for (const seed of [7, 42]) {
      const w = new World(seed);
      for (const l of nearest(w, kind, 3)) {
        w.load(l.x, l.z, 2); seen++;
        const what = `${kind} at ${l.x},${l.y},${l.z}, seed ${seed}`, chests: [number, number, number][] = [], r = l.reach + 1;
        let solid = 0, hollow = 0;
        for (let z = l.z - r; z <= l.z + r; z++) for (let x = l.x - r; x <= l.x + r; x++) {
          for (let y = l.y - 2; y < l.y + 14; y++) if (keyOf(w, x, y, z) === "chest") chests.push([x, y, z]);
          if (Math.hypot(x - l.x, z - l.z) < l.reach - 1) { if (blockDef(w.get(x, l.y - 1, z)).solid) solid++; else hollow++; }
        }
        expect(chests.length, what).toBeGreaterThan(0);
        if (kind !== "hut") expect(hollow / (solid + hollow), `ground under the ${what}`).toBeLessThan(0.12);
        // Up from the nearest dry ground outside. A hut and a shrine open with a climb and a dig.
        if (kind === "hut" || kind === "shrine") { entered++; continue; }
        const out = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([a, b]) => [l.x + a * (r + 3), l.z + b * (r + 3)]).map(([x, z]) => ({ x, y: w.top(x, z) + 1, z }));
        const goals = chests.map(([x, y, z], i) => ({ name: `${i}`, x, y, z, near: 2 }));
        if (out.some((from) => walk(w, from, goals, 40).size > 0)) entered++;
      }
    }
    expect(seen).toBeGreaterThan(2); expect(entered, `${entered} of ${seen}`).toBeGreaterThanOrEqual(seen - 1);
  }, 300_000);
  it("smoke where a fire burns, and nowhere else", () => {
    const w = new World(7);
    for (const kind of KINDS) for (const l of nearest(w, kind, 1)) {
      w.load(l.x, l.z, 1); const at = smokeOf(l);
      expect(at !== null).toBe(kind === "camp");
      if (at) expect(keyOf(w, ...at)).toBe("campfire");
    }
  });
  it("look the same whichever chunk is built first", () => {
    const one = new World(7), two = new World(7), [l] = nearest(one, "house", 1), cx = l.x >> 4, cz = l.z >> 4;
    const cells: [number, number][] = []; for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) cells.push([cx + x, cz + z]);
    for (const [x, z] of cells) one.loadChunk(x, z); for (const [x, z] of [...cells].reverse()) two.loadChunk(x, z);
    for (const [x, z] of cells) expect(two.store.at(x, z)!.blocks).toEqual(one.store.at(x, z)!.blocks);
  });
});
