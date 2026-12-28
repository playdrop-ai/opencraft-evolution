/** Marks of Voxel that run over many blocks: calm water that mirrors its shore, and clouds of fine steps. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AWAY, CUBE, HEAPS } from "../../src/render/styles/voxel/clouds";

const source = (file: string) => readFileSync(new URL(`../../src/render/styles/voxel/${file}`, import.meta.url), "utf8");

describe("open water in Voxel", () => {
  const water = source("water.ts");
  it("has no slope that changes by chance from tile to tile, and lays short waves down with the distance", () => {
    expect(water).not.toMatch(/jitter/);
    expect(water).toMatch(/high = smoothstep\(long \* \d+, long \* \d+, dist\)/);
  });
  it("mirrors what stands on the shore", () => expect(water).toMatch(/texture\(behind\.color, uvOf\)/));
});

describe("clouds of Voxel", () => {
  it("are built of fine steps, and none fills more than a fifth of what one sees", () => {
    expect(Math.atan(CUBE / AWAY) * 180 / Math.PI).toBeLessThan(1);
    // A view is some 102 by 70 degrees. A heap is an ellipse at most, wide and tall as its cubes say.
    for (const h of HEAPS) {
      const wide = 2 * Math.atan((h.wide * CUBE) / 2 / AWAY) * 180 / Math.PI, tall = Math.atan((h.tall * CUBE) / AWAY) * 180 / Math.PI;
      expect((wide * tall * Math.PI) / 4 / (102 * 70)).toBeLessThan(0.2);
    }
  });
});
