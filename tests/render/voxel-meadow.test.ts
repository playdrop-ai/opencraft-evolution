import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { scatter } from "../../src/render/styles/voxel/meadow";
import type { LandRegion } from "../../src/render/types";

function ground(id: number, n: number, face = 2, open = true, light = 0xf024): LandRegion {
  const empty = new Uint32Array(), data = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const word = a | (b << 5) | (41 << 10) | (face << 18) | (+open << 21);
    data.push(word, id, light | light << 16, light | light << 16, 0, 0, 0, 0, 0, 0, 0, 0);
  }
  return { key: "-32:0", x: -32, z: 0, version: 4, minY: 0, maxY: 50,
    skin: { ground: Uint32Array.from(data), leaves: empty, plants: empty, built: 0, cut: 0, open: n * n } };
}
function sample(tile: LandRegion, cap = 1440) {
  const stems: number[][] = [];
  const bed = { get count() { return stems.length; }, plant(...args: number[]) { stems.push(args); } };
  scatter([tile], -27, 43, 4, 13, cap, bed, { ...bed, count: 0 });
  return stems;
}

describe("voxel pastures", () => {
  it("anchors stems within the surface and keeps sky, red, green and blue separate", () => {
    const grass = ground(BLOCK.grass_block, 6), stems = sample(grass);
    expect(stems).toEqual(sample(grass)); expect(stems.length).toBeGreaterThan(40);
    for (const [x, y, z, height, width, , , light] of stems) {
      expect(Math.abs(x + 29) + width * 0.12).toBeLessThan(3);
      expect(Math.abs(z - 3) + width * 0.12).toBeLessThan(3);
      expect(y).toBeCloseTo(42, 1);
      expect(height).toBeGreaterThan(0);
      expect(light).toBe(0xf024);
    }
  });
  it("ignores walls and bottoms, deep shade, stone, and occupied or harvested cells", () => {
    for (const face of [0, 1, 3, 4, 5]) expect(sample(ground(BLOCK.grass_block, 8, face))).toEqual([]);
    expect(sample(ground(BLOCK.grass_block, 8, 2, false))).toEqual([]);
    expect(sample(ground(BLOCK.grass_block, 8, 2, true, 0x0ffe))).toEqual([]);
    expect(sample(ground(BLOCK.stone, 8))).toEqual([]);
    expect(sample(ground(BLOCK.farmland, 8))).toEqual([]);
  });
  it("keeps nearby plants when it runs out of space", () => {
    const close = sample(ground(BLOCK.grass_block, 30), 24);
    expect(close).toHaveLength(24);
    for (const [x, , z] of close) expect(Math.hypot(x + 27, z - 4)).toBeLessThan(4);
  });
});
