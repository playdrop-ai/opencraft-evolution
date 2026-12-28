/** How far one sees in water is one rule for all four styles: core/hush.ts holds it, core/water-map.ts tells how deep the bed lies. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { BED_GONE, WATER_CLEAR, WATER_GONE, bedKeepAt, waterKeepAt } from "../../src/render/core/hush";
import { WaterMap } from "../../src/render/core/water-map";

const styles = resolve(__dirname, "../../src/render/styles");
/** All source of a style, comments left out. */
const source = (style: string): string => readdirSync(join(styles, style)).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(styles, style, f), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("sight under water", () => {
  it("lets a diver see 2 m in full, half at 9 m, a tenth at 22 m and nothing from 30 m on", () => {
    for (const m of [0, 1, WATER_CLEAR]) expect(waterKeepAt(m)).toBeCloseTo(1, 10);
    expect(waterKeepAt(9)).toBeCloseTo(0.5, 6); expect(waterKeepAt(22)).toBeCloseTo(0.1, 6);
    expect(waterKeepAt(10)).toBeGreaterThan(0.42); expect(waterKeepAt(20)).toBeGreaterThan(0.1);
    for (const m of [WATER_GONE, 35, 90]) expect(waterKeepAt(m)).toBe(0);
    for (let m = 1; m < 40; m += 0.5) expect(waterKeepAt(m)).toBeLessThanOrEqual(waterKeepAt(m - 0.5));
  });
  it("shows the bed of a ford and hides that of a lake", () => {
    expect(bedKeepAt(0)).toBe(1); expect(bedKeepAt(1)).toBeGreaterThan(0.6); expect(bedKeepAt(1.6)).toBeCloseTo(0.5, 6);
    expect(bedKeepAt(2)).toBeGreaterThan(0.35); expect(bedKeepAt(4)).toBeGreaterThan(0.1); expect(bedKeepAt(4)).toBeLessThan(0.3); expect(bedKeepAt(6)).toBeLessThan(0.1);
    for (const d of [BED_GONE, 12]) expect(bedKeepAt(d)).toBe(0);
    for (let d = 0.25; d < 10; d += 0.25) expect(bedKeepAt(d)).toBeLessThanOrEqual(bedKeepAt(d - 0.25));
  });
  it("counts the way through the water for whoever looks along it, never less than the depth", () => {
    expect(bedKeepAt(1, 1.2)).toBe(bedKeepAt(1)); expect(bedKeepAt(1, 10)).toBeLessThan(0.1); expect(bedKeepAt(1, 40)).toBe(0);
  });
  it("is read by every style, and none keeps a reach of its own", () => {
    for (const style of ["pixel", "voxel", "toon", "real"]) {
      const text = source(style);
      expect(text, `${style} under water`).toMatch(/waterKeep\(/);
      expect(text, `${style} from above`).toMatch(/bedKeep\(/);
    }
    // The styles that draw water in one pass with the land all ask the same map for the depth.
    for (const style of ["pixel", "toon"]) expect(source(style), style).toMatch(/waterBelow\(/);
  });
});

describe("map of water depth", () => {
  /** A pond of three depths in chunk 0,0, with a roof over one column. */
  const depth = (x: number, z: number): number => (x > 2 && x < 13 && z > 2 && z < 13 ? (x < 6 ? 1 : x < 9 ? 4 : 9) : 0), roof = (x: number, z: number): boolean => x === 4 && z === 4;
  const get = (x: number, y: number, z: number): number => {
    if (roof(x, z) && y === 45) return makeState(BLOCK.limestone);
    if (y > 40) return 0;
    return y > 40 - depth(x, z) ? makeState(BLOCK.water) : makeState(BLOCK.limestone);
  };
  const view = { get, isLoaded: (x: number, z: number) => x >= 0 && z >= 0 && x < 16 && z < 16, top: (x: number, z: number) => (roof(x, z) ? 45 : 40) } as unknown as WorldView;
  it("tells the depth of every open column, wherever the player stands", () => {
    const map = new WaterMap(72); map.read(view, 0, 0);
    for (const [x, z, d] of [[3, 7, 1], [7, 7, 4], [11, 7, 9], [1, 1, 0]] as const) expect(map.depthAt(x, z), `${x},${z}`).toBeCloseTo(d ? d - 0.125 : 0, 5);
    expect(map.depthAt(3 + map.size * 3, 7 - map.size), "the map wraps").toBeCloseTo(0.875, 5);
    map.dispose();
  });
  it("knows nothing of water under a roof and leaves unloaded land alone", () => {
    const map = new WaterMap(72); map.read(view, 0, 0); map.read(view, 1, 0);
    expect(map.depthAt(4, 4)).toBe(0); expect(map.depthAt(20, 7)).toBe(0);
    map.dispose();
  });
  it("follows an edit", () => {
    const map = new WaterMap(72); let filled = false;
    const land = { ...view, get: (x: number, y: number, z: number) => (filled && x === 11 && y <= 40 ? makeState(BLOCK.limestone) : get(x, y, z)) } as unknown as WorldView;
    map.read(land, 0, 0); expect(map.depthAt(11, 7)).toBeGreaterThan(8);
    filled = true; map.read(land, 0, 0); expect(map.depthAt(11, 7)).toBe(0);
    map.dispose();
  });
});
