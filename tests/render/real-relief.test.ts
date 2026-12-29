/** The shapes of chest, bench, furnace and bookshelf themselves: no ray gets lost in them, and nothing of them stands out of its block. */
import { describe, expect, it } from "vitest";
import { benchBox, chestBox, shelfBox } from "../../src/render/styles/real/ground/joinery";
import { ovenBox } from "../../src/render/styles/real/ground/oven";
import { BACK, FLANK, FRONT, TOP, UNDER, type Relief } from "../../src/render/styles/real/ground/relief";
import type { V3 } from "./fire-rig";
import { meet, unit } from "./crafted-rig";

const SHAPES: readonly (readonly [string, Relief, half: number, kinds: readonly number[]])[] = [["chest", chestBox, 7, [FRONT, BACK, FLANK, TOP, UNDER]], ["bench", benchBox, 8, [FRONT, BACK, FLANK, TOP, UNDER]], ["furnace", ovenBox, 8, [FRONT, BACK, FLANK, TOP, UNDER]], ["bookshelf", shelfBox, 8, [FRONT, BACK, FLANK]]];
/** Repeatable numbers from 0 to 1. */
const dice = (seed: number): (() => number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const latch = ([x, y]: V3): boolean => Math.abs(x) < 1.02 && y > -0.02 && y < 4.02;
const straight = (shape: Relief, kind: number, at: readonly (readonly [number, number])[], reach = 0): number[] => meet(shape, at.map(([x, y]) => [x, y, reach] as V3), at.map(() => [0, 0, -1] as V3), [kind, reach, 0.3, 0.02]).map((q) => q.p[2]);

describe.each(SHAPES)("the %s", (name, shape, half, kinds) => {
  it("lies within its block and stops every ray", () => {
    for (const kind of kinds) {
      const r = dice(kind + 11), n = 1500, from: V3[] = [], way: V3[] = [];
      while (from.length < n) { const p: V3 = [(r() * 2 - 1) * half, (r() * 2 - 1) * half, 0]; if (name === "chest" && kind === FRONT && latch(p)) continue; const a = r() * 6.283, z = 0.04 + 0.96 * r() ** 1.5, flat = Math.sqrt(1 - z * z); from.push(p); way.push([Math.cos(a) * flat, Math.sin(a) * flat, -z]); }
      const seen = meet(shape, from, way, [kind, name === "chest" && kind === FRONT ? 1 : 0, 0.3, 0.03]);
      expect(Math.min(...seen.map((q) => q.start)), `${name} ${kind}`).toBeGreaterThan(-0.005); for (const q of seen) { expect(q.p.every(Number.isFinite)).toBe(true); expect(q.p[2]).toBeLessThanOrEqual(1e-5); expect(q.p[2]).toBeGreaterThan(-12); }
      // A ray that runs nearly along the side, less than seven degrees off it, may once in a while stop a little early. All others end on the surface.
      const missed = (low: number, high: number, by: number): number => { const those = seen.filter((_, i) => -way[i][2] >= low && -way[i][2] < high); return those.filter((q) => Math.abs(q.off) > by).length / those.length; };
      expect(missed(0, 0.12, 0.2), `${name} ${kind} flat`).toBeLessThan(0.02); expect(missed(0.12, 0.3, 0.06), `${name} ${kind} slanting`).toBeLessThan(0.02); expect(missed(0.3, 1.01, 0.06), `${name} ${kind} steep`).toBeLessThan(0.005);
    }
  });
  it("lies flush with the side of its block all along the edge, or a hair under it", () => {
    // Under the bench one looks in between its legs. Nowhere else does an edge give way.
    const under = (kind: number, x: number, y: number): boolean => name === "bench" && kind < TOP && y < -6.3 && Math.abs(x) < 5.8;
    for (const kind of kinds) { const e = half - 0.02, at = Array.from({ length: 160 }, (_, i) => { const t = (i % 40) / 39 * 2 * e - e, s = i / 40 | 0; return (s < 2 ? [t, s ? e : -e] : [s === 2 ? -e : e, t]) as [number, number]; }).filter(([x, y]) => !under(kind, x, y)), z = straight(shape, kind, at), deep = z.filter((v) => v < -0.95).length; expect(deep / z.length, `${name} ${kind}`).toBeLessThan(0.06); }
  });
});

describe("the chest", () => {
  it("has a lock that fills its box and never leaves it", () => {
    const r = dice(5), at: V3[] = Array.from({ length: 900 }, (_, i) => { const x = r() * 2 - 1, y = r() * 4, z = r(), s = i % 5; return s === 0 ? [x, y, 1] : s === 1 ? [1, y, z] : s === 2 ? [-1, y, z] : s === 3 ? [x, 0, z] : [x, 4, z]; }), way = at.map((_, i) => (i % 5 === 0 ? [0, 0, -1] : i % 5 === 1 ? unit([-1, 0, -0.3]) : i % 5 === 2 ? unit([1, 0, -0.3]) : i % 5 === 3 ? unit([0, 1, -0.3]) : unit([0, -1, -0.3])) as V3), seen = meet(chestBox, at, way, [FRONT, 1, 0, 0.02]);
    expect(Math.min(...seen.map((q) => q.start))).toBeGreaterThan(-0.01); expect(seen.every((q) => Number.isFinite(q.off) && q.p[2] <= 1.0001)).toBe(true); expect(seen.filter((q) => Math.abs(q.off) > 0.06).length).toBeLessThan(18);
  });
  it("has each part at its own depth", () => {
    // Timber, a board, the gap under the lid, a strap, the plate of the lock, its hasp, its boss, and the bottom of the keyway.
    const [timber, plank, gap] = straight(chestBox, BACK, [[0, 1.4], [0, -1.7], [0, 64 / 7 - 7]]), [strap] = straight(chestBox, TOP, [[3.7, 0.2]]), [plate, hasp, boss, key] = straight(chestBox, FRONT, [[0.85, 1.2], [0, 2.75], [0.45, 1.7], [0, 1.9]], 1);
    expect(timber).toBeCloseTo(-0.2, 1); expect(plank).toBeCloseTo(-0.72, 1); expect(gap).toBeLessThan(-1.1); expect(strap).toBeCloseTo(-0.07, 1); expect(plate).toBeCloseTo(0.36, 1); expect(hasp).toBeCloseTo(0.78, 1); expect(boss).toBeCloseTo(0.98, 1); expect(key).toBeLessThan(0.2);
  });
});
describe("the others", () => {
  it("hang the tools of the bench before its boards, inside of its legs", () => {
    const [leg, saw, boards, below] = straight(benchBox, FLANK, [[6.8, 0], [-2, -0.6], [-1.05, -3.2], [0.95, -7.3]]), [square, head, shaft] = straight(benchBox, FRONT, [[-4.2, 0], [2.9, 2.35], [2.9, -2]]);
    expect(leg).toBeCloseTo(-0.3, 1); expect(saw).toBeCloseTo(-1.84, 1); expect(boards).toBeLessThan(-2.05); expect(boards).toBeGreaterThan(-2.6); expect(below).toBeLessThan(-4.3); expect(square).toBeCloseTo(-1.84, 1); expect(head).toBeCloseTo(-0.7, 1); expect(shaft).toBeGreaterThan(-1.2); expect(shaft).toBeLessThan(-0.9);
  });
  it("have a room behind the front of the furnace and none behind its other sides", () => {
    // Between two bars, at one of them, and the stone in the middle of the arch.
    const [mouth, slot, bar, arch] = straight(ovenBox, FRONT, [[0, -2.6], [0, 3.7], [0.65, 3.7], [0, 0.1]]); expect(mouth).toBeLessThan(-9.5); expect(slot).toBeLessThan(-9.5); expect(bar).toBeCloseTo(-0.54, 1); expect(arch).toBeCloseTo(-0.06, 1);
    for (const kind of [BACK, FLANK]) expect(Math.min(...straight(ovenBox, kind, Array.from({ length: 225 }, (_, i) => [(i % 15) - 7, Math.floor(i / 15) - 7] as const)))).toBeGreaterThan(-0.9);
  });
  it("put every book at a depth of its own, and leave the dark of the shelf over it", () => {
    const row = straight(shelfBox, FRONT, Array.from({ length: 280 }, (_, i) => [-7 + i * 0.05, -4.5] as const)), over = straight(shelfBox, FRONT, Array.from({ length: 58 }, (_, i) => [-6.8 + i * 0.235, -0.85] as const)); expect(new Set(row.filter((z) => z > -2).map((z) => z.toFixed(1))).size).toBeGreaterThan(4); expect(Math.max(...row)).toBeLessThan(-0.65); expect(over.filter((z) => z < -4.5).length / over.length).toBeGreaterThan(0.95);
  });
});
