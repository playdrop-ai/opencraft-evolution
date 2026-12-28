import { describe, expect, it } from "vitest";
import { BODY, REACH } from "../src/sim/tuning";
import { firstSteps, firstView, WoodHint } from "../src/app/first-view";
import { World } from "../src/world";
import { BLOCK } from "../src/content/blocks";
import { FakeWorld, FLOOR } from "./sim-fake-world";

const eye = { x: .5, y: FLOOR + 2.55, z: .5 };
const lake = { x: 0, z: -1 };

describe("the first look in Survival", () => {
  it("fits a real, visible trunk into both phone and desktop views without changing the world", () => {
    for (const seed of [1, 7, 12, 14, 22, 36, 48, 64, 66, -38]) {
      const w = new World(seed);
      w.load(0, 0, 1);
      const at = { ...w.spawn, y: w.spawn.y + 1.58 }, before = w.hash();
      const start = firstSteps(w, w.spawn, w.generator.layout.look);
      expect(start, "no reachable tree on seed " + seed).not.toBeNull();
      const { x, y, z, yaw, pitch } = start!;
      expect(Math.hypot(x - w.spawn.x, z - w.spawn.z)).toBeLessThanOrEqual(13);
      const hit = w.raycast(x, y + BODY.eye, z, -Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch), REACH.dig);
      expect(hit?.y).toEqual(y + 1);
      for (let h = 0; h < 3; h++) {
        const dx = hit!.x + .5 - x, dy = h + .5 - BODY.eye, dz = hit!.z + .5 - z, len = Math.hypot(dx, dy, dz);
        expect(w.raycast(x, y + BODY.eye, z, dx / len, dy / len, dz / len, REACH.dig)).toMatchObject({ x: hit!.x, y: y + h, z: hit!.z });
      }
      for (const [aspect, fov] of [[16 / 9, 72], [375 / 812, 86]]) {
        const view = firstView(w, at, w.generator.layout.look, fov, aspect);
        const target = view.wood!;
        expect(target, String(seed)).toBeTruthy();
        const delta = Math.atan2(at.x - target.x, at.z - target.z) - view.yaw;
        expect(Math.cos(delta)).toBeGreaterThan(0);
        expect(Math.abs(Math.tan(delta)) / (aspect * Math.tan(fov * Math.PI / 360))).toBeLessThan(.6);
      }
      expect(w.hash()).toBe(before);
    }
  }, 30000);

  it("ignores a stump and a tree behind a wall, keeping the old heading when the coast is bare", () => {
    const w = new FakeWorld();
    expect(firstSteps(w, { ...eye, y: FLOOR + 1 }, lake)).toBeNull();
    w.put(2, FLOOR + 2, -3, "oak_log");
    w.fill(0, FLOOR + 1, -8, 0, FLOOR + 4, -8, "oak_log");
    w.fill(0, FLOOR + 1, -5, 0, FLOOR + 4, -5, "stone");
    const view = firstView(w, eye, lake, 72, 1.5);
    expect(view.wood).toBeNull(); expect(view.yaw).toBeCloseTo(0);
    w.fill(-9, FLOOR + 1, 0, -9, FLOOR + 4, 0, "birch_log");
    expect(firstView(w, eye, lake, 72, 1.5).wood?.x).toBe(-8.5);
  });

  it("waits to offer help, steps out of the way when close and forgets a tree taken by a friend", () => {
    const w = new FakeWorld(), hint = new WoodHint();
    w.fill(0, FLOOR + 1, -8, 0, FLOOR + 4, -8, "oak_log");
    expect(hint.point(w, eye, 0, 8)).toBeNull();
    expect(hint.point(w, eye, 0, 2)?.z).toBe(-7.5);
    expect(hint.point(w, { ...eye, z: -5 }, 0, .1)).toBeNull();
    w.setBlock(0, FLOOR + 2, -8, BLOCK.air);
    expect(hint.point(w, eye, 0, .1)).toBeNull();
  });
});
