/** The line around the block one aims at, and how the looks find the lamps of the land. */
import { describe, expect, it } from "vitest";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK, BLOCKS, blockDef } from "../../src/content/blocks";
import { FLAMES, LampWatch, brightPlaces, lampAt } from "../../src/render/core/camps";
import { boundsAt } from "../../src/render/core/overlay";
import { V_DIMMED, V_WALL } from "../../src/world/variants";

const bounds = (key: string, v = 0) => boundsAt((x, y, z) => (x === 0 && y === 0 && z === 0 ? makeState(BLOCK[key], v) : 0), 0, 0, 0);

describe("the line around the aimed block", () => {
  it("fits what stands there: a whole block, a slab, a torch, a flower", () => {
    expect(bounds("stone")).toEqual([0, 0, 0, 1, 1, 1]);
    const slab = bounds("oak_slab"); expect(slab[4]).toBe(0.5); expect(slab.slice(0, 4)).toEqual([0, 0, 0, 1]);
    for (const key of ["torch", "poppy", "lantern"]) { const [x0, y0, z0, x1, y1, z1] = bounds(key); expect(x1 - x0, key).toBeLessThan(0.95); expect(z1 - z0, key).toBeLessThan(0.95); expect(y0, key).toBe(0); expect(y1, key).toBeGreaterThan(0.2); }
  });
  it("stays inside the cell for every block, and never has no size", () => {
    for (const b of BLOCKS) if (b.id && b.bucket !== "liquid") { const [x0, y0, z0, x1, y1, z1] = bounds(b.key); for (const v of [x0, y0, z0]) expect(v, b.key).toBeGreaterThanOrEqual(0); for (const v of [x1, y1, z1]) expect(v, b.key).toBeLessThanOrEqual(1.5); expect((x1 - x0) * (y1 - y0) * (z1 - z0), b.key).toBeGreaterThan(0); }
  });
});

describe("the lamps of the land", () => {
  const flood = (lamps: readonly (readonly number[])[]) => (x: number, y: number, z: number): number => { const l = Math.max(0, ...lamps.map(([a, b, c, s]) => s - Math.abs(x - a) - Math.abs(y - b) - Math.abs(z - c))); return y < 41 ? 0 : (l << 8) | (Math.max(0, l - 2) << 4) | Math.max(0, l - 6); };
  const land = (lamps: readonly (readonly [number, number, number, string])[]): WorldView => {
    const at = new Map(lamps.map(([x, y, z, key]) => [`${x},${y},${z}`, makeState(BLOCK[key])]));
    return { seed: 1, isLoaded: () => true, top: (x: number, z: number) => Math.max(40, ...lamps.filter(l => l[0] === x && l[2] === z).map(l => l[1])), get: (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 41 ? makeState(BLOCK.stone) : 0), light: flood(lamps.map(([x, y, z, key]) => [x, y, z, blockDef(BLOCK[key]).glow[0]])) } as unknown as WorldView;
  };
  it("are found cell by cell from their light, wherever in a chunk they stand and next to brighter ones", () => {
    for (let k = 0; k < 256; k += 7) { const x = k & 15, z = k >> 4, seen = new Set<string>(); brightPlaces(land([[x, 41 + (k % 3), z, "torch"]]), 0, 0, (a, b, c) => { seen.add(`${a},${b},${c}`); }); expect([...seen], `${x},${z}`).toEqual([`${x},${41 + (k % 3)},${z}`]); }
    const seen = new Set<string>(); brightPlaces(land([[5, 41, 5, "campfire"], [6, 41, 5, "torch"], [9, 42, 12, "lantern"]]), 0, 0, (a, b, c) => { seen.add(`${a},${b},${c}`); }); expect(seen.size).toBe(3);
  });
  it("have their flame where the drawing has it: over the post, beside the wall, and none when they are out", () => {
    for (const id of FLAMES.keys()) { const l = lampAt(3, 50, 4, makeState(id))!; expect(l.id).toBe(id); expect(l.y - 50).toBeGreaterThan(0.1); expect(l.y - 50).toBeLessThan(1); expect(l.r, "warm").toBeGreaterThan(l.b); }
    const post = lampAt(0, 0, 0, makeState(BLOCK.torch))!, wall = lampAt(0, 0, 0, makeState(BLOCK.torch, V_WALL))!; expect([post.x, post.z]).toEqual([0.5, 0.5]); expect(Math.hypot(wall.x - 0.5, wall.z - 0.5)).toBeGreaterThan(0.2); expect(wall.y).toBeGreaterThan(post.y);
    expect(lampAt(0, 0, 0, makeState(BLOCK.campfire, V_DIMMED))).toBeNull(); expect(lampAt(0, 0, 0, makeState(BLOCK.stone))).toBeNull();
  });
  it("keeps a new flame until the worker lights it and drops it as soon as it is removed", () => {
    const watch = new LampWatch(0), torch = BLOCK.torch, dark = { ...land([[5, 41, 4, "torch"]]), light: () => 0 };
    watch.edit(5, 41, 4, 0, torch);
    for (let i = 0; i < 3; i++) {
      watch.step(dark, 5, 4);
      expect(watch.lamps).toHaveLength(1);
    }
    watch.step(land([[5, 41, 4, "torch"]]), 5, 4);
    expect(watch.lamps).toHaveLength(1);
    watch.edit(5, 41, 4, torch, 0);
    expect(watch.lamps).toHaveLength(0);
  });
  it("are watched a chunk at a time, and the list changes only with the land", () => {
    const watch = new LampWatch(24), one = land([[3, 41, 3, "torch"]]); for (let i = 0; i < 60; i++) watch.step(one, 8, 8);
    expect(watch.lamps).toHaveLength(1); const v = watch.version; for (let i = 0; i < 60; i++) watch.step(one, 8, 8); expect(watch.version).toBe(v);
    const two = land([[3, 41, 3, "torch"], [10, 41, 9, "lantern"]]); for (let i = 0; i < 60; i++) watch.step(two, 8, 8); expect(watch.lamps).toHaveLength(2); expect(watch.version).toBeGreaterThan(v);
  });
});
