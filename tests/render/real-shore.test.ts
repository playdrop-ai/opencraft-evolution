/**
 * How wet the blocks at and in a lake are drawn, asked of the shader itself on the processor (`light-rig.ts`): one tone over a whole wall under water with no band where
 * a block ends, the same on the bed, a dark line at the surface, and dry land a stride away.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { vec4 } from "../../src/render/styles/real/tsl";
import { Boxes, Rig } from "./light-rig";

/** The land ends at 63, the lake at 62.875. Its bed is at 55, a pillar stands in it, a cave lies under it, and a shallow pool a long way off. */
const world = (): Boxes => new Boxes(62).fill([-8, 55, -8], [8, 62, 8], "water").fill([2, 55, 2], [3, 64, 3], "stone").fill([-3, 50, -3], [3, 52, 3], 0).fill([42, 60, -2], [60, 62, 2], "water");
const UP = [0, 1, 0] as const, SUNK = 0.5;

describe("what water does to the blocks around it", () => {
  let wet: (at: readonly (readonly [number, number, number])[], uneven?: number) => number[];
  beforeAll(() => {
    const rig = new Rig(world(), [0.5, 64.6, 0.5]).run(24); expect(rig.volume.occupancy.settled).toBe(true); rig.volume.share.value = 1;
    const ask = rig.ask((p) => vec4(rig.volume.shore(p.xyz, p.w), 0, 0, 0)); wet = (at, uneven = 0.5) => ask(...at.map((p) => ({ p, n: UP, w: uneven }))).map((v) => v[0]);
  });
  it("gives a wall one tone from its foot to a hand below the surface, whatever the noise says", () => {
    const heights = Array.from({ length: 147 }, (_, i) => 55.02 + i * 0.05), wall = heights.map((y) => [2, y, 2.5] as const);
    for (const uneven of [0, 0.5, 1]) wet(wall, uneven).forEach((v, i) => expect(v, `${heights[i].toFixed(2)}, noise ${uneven}`).toBeCloseTo(SUNK, 3));
  });
  it("gives the bed the same tone, a little over and under its true height too", () => {
    const bed = [-0.03, 0, 0.03, 0.2].flatMap((off) => [[-4.5, 55 + off, -4.5], [-7.9, 55 + off, 0.1], [0.02, 55 + off, 6.98]] as [number, number, number][]); wet(bed).forEach((v, i) => expect(v, `${bed[i]}`).toBeCloseTo(SUNK, 3));
  });
  it("is darkest at the surface and dry a stride above it, with no jump on the way", () => {
    const wall = Array.from({ length: 100 }, (_, i) => [2, 62.3 + i * 0.01, 2.5] as const), all = wet(wall); expect(all[0]).toBeCloseTo(SUNK, 2); expect(all[56]).toBeGreaterThan(0.95); expect(all[99]).toBeLessThan(0.05);
    for (let i = 1; i < all.length; i++) expect(Math.abs(all[i] - all[i - 1]), `${wall[i][1]}`).toBeLessThan(0.08);
  });
  it("leaves the shore above the water as it was, and land beyond it and the roof of a cave below it dry", () => {
    // By hand: 0.05 m from the water and 0.14 m over it, through the same step from 0.62 to 0.12.
    const t = (0.62 - (0.05 + 0.14 * 1.7)) / 0.5, [bank, land, roof] = wet([[9.05, 63, 0.5], [10.5, 63, 0.5], [0.5, 53, 0.5]]); expect(bank).toBeCloseTo(t * t * (3 - 2 * t), 2); expect([land, roof]).toEqual([0, 0]);
  });
  it("fades from a bed before the blocks around the eye end, so that no line crosses it", () => {
    const [near, middle, far] = wet([[42.5, 60, 0.5], [47.5, 60, 0.5], [57.5, 60, 0.5]]); expect(near).toBeGreaterThan(middle); expect(middle).toBeGreaterThan(0.02); expect(middle).toBeLessThan(SUNK - 0.05); expect(far).toBe(0);
  });
});
