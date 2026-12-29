import { expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { stage, FLOOR } from "../../src/render/styles/real/lab/stage";

it("calibrates Real on actual terrain with a separate torchlit chamber", () => {
  const world = stage(true);
  expect(world.get(0, FLOOR, 0)).toBe(BLOCK.stone);
  expect(world.get(0, FLOOR, 3)).toBe(BLOCK.sand);
  expect(world.get(-3, FLOOR + 1, -2)).toBe(BLOCK.limestone);
  expect(world.get(-17, FLOOR, 6)).toBe(BLOCK.water);
  expect(world.light(0, FLOOR + 1, 0) >> 12).toBe(15);
  expect(world.get(23, FLOOR + 1, -18)).toBe(BLOCK.torch);
  const light = world.light(19, FLOOR + 1, -16);
  expect(light >> 12).toBe(0);
  expect(light & 0xfff).toBeGreaterThan(0);
  // A renamed block must never silently turn the control room into air.
  expect(() => world.set(0, FLOOR, 0, "missing_lab_sample")).toThrow(/missing_lab_sample/);
});
