import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { GROWTH, nearCrop, wheatScale } from "../../src/render/core/crops";
import { plantLight } from "../../src/render/styles/real/ground/plants";
import { ROWS } from "../../src/render/styles/real/ground/recipes";
import { cropModel } from "../../src/render/styles/toon/crops";
import { SkinBuilder, plantKind, cropAge } from "../../src/world/skin";

describe("beds of carrots", () => {
  it("keeps four crop stages in the shared planting data and the same illumination in each look", () => {
    const size = 4, width = size + 2, blocks = new Uint16Array(3 * width ** 2), light = new Uint16Array(blocks.length);
    for (let age = 0; age < size; age++) {
      const i = width ** 2 + width + 1 + age;
      blocks[i] = BLOCK.carrots | (age << 10); light[i] = 0xa234;
    }
    const blank = () => 0;
    const skin = new SkinBuilder().build({ blocks, light, width, size, maxY: 0 }, { shade: blank, light, masks: blank }, { corner: blank, seen: blank, hollow: blank });
    const { cells } = nearCrop([{ x: 0, z: 0, minY: 0, maxY: 1, key: "0:0", version: 1, skin: { ...skin, built: 0, cut: 0 } }], 0, 1, 1, 12, 20);
    expect(cells.map(c => c.age)).toEqual([0, 1, 2, 3]);
    expect(cells.map(c => GROWTH[c.stage])).toEqual(["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"]);
    for (const cell of cells) {
      const row = plantKind(skin.plants[2 * cell.age]);
      expect(ROWS[row]).toBe(GROWTH[cell.stage]);
      expect(cell.light).toBe(0xa234);
      expect(plantLight(skin.plants[2 * cell.age + 1], row) & 65535).toBe(cell.light);
    }
  });
});

describe("eight ages of wheat", () => {
  it("preserves the exact state and illumination from the mesh worker to every near plant", () => {
    const size = 8, width = size + 2, blocks = new Uint16Array(3 * width ** 2), light = new Uint16Array(blocks.length);
    for (let age = 0; age < size; age++) {
      const offset = width ** 2 + width + 1 + age;
      blocks[offset] = BLOCK.wheat | (age << 10);
      light[offset] = 0xec47;
    }
    const blank = () => 0;
    const skin = new SkinBuilder().build({ blocks, light, width, size, maxY: 0 }, { shade: blank, light, masks: blank }, { corner: blank, seen: blank, hollow: blank });
    const { cells } = nearCrop([{ x: 0, z: 0, minY: 0, maxY: 1, key: "0:0", version: 1, skin: { ...skin, built: 0, cut: 0 } }], 4, 1, 0, 10, 20);
    expect(cells.map(c => c.age)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(cells.map(c => c.stage)).toEqual([0, 0, 0, 1, 1, 1, 1, 2]);
    for (const { age, stage, light } of cells) {
      const data = skin.plants[age * 2 + 1], row = plantKind(skin.plants[age * 2]);
      expect(cropAge(data)).toBe(age);
      expect(ROWS[row]).toBe(GROWTH[stage]);
      expect(light).toBe(0xec47);
      const real = plantLight(data, row);
      expect(real & 65535).toBe(light);
      expect((real >>> 22) & 63).toBe(32);
      expect((real >>> 29) & 3).toBe(0);
      expect(((real >>> 28) & 1) + (real >>> 31) * 2).toBe([0, 1, 2, 0, 1, 2, 3, 0][age]);
    }
    const heights = cells.map(c => [0.31, 0.75, 0.99][c.stage] * wheatScale(c.age));
    expect(heights.every((h, i) => !i || h > heights[i - 1])).toBe(true);
  });

  it.each(GROWTH)("bounds the %s Toon mesh and every instance attribute", (stage) => {
    const geometry = cropModel(stage, 17), p = geometry.getAttribute("position");
    expect(geometry.index!.count / 3).toBeLessThan(90);
    expect(Math.max(...geometry.index!.array)).toBe(p.count - 1);
    expect(geometry.getAttribute("shade").count).toBe(p.count);
    for (const name of ["grainLight", "grainTilt", "grainRoot"]) expect(geometry.getAttribute(name).count).toBe(17);
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeGreaterThanOrEqual(0);
      expect(p.getY(i)).toBeLessThanOrEqual(1.02);
      expect(Math.hypot(p.getX(i), p.getZ(i))).toBeLessThan(0.25);
    }
    geometry.dispose();
  });
});
