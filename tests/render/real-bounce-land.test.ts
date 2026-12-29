/** Bounced light in the land of the game and in a tunnel that leads into a hill: walking, travelling, doors, and how far the day reaches in. */
import { describe, expect, it } from "vitest";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { World } from "../../src/world";
import { V_OPEN } from "../../src/world/variants";
import { EFFORT } from "../../src/render/styles/real/bounce";
import { Boxes, Rig, luma } from "./light-rig";

const up = [0, 1, 0] as const;

it("stays where it is while the player walks, costs the same in every frame, and is there soon after a journey", () => {
  const w = new World(20260620), s = w.spawn; w.load(s.x, s.z, 5);
  const r = new Rig({ view: w as unknown as WorldView }, [s.x, s.y + 1.7, s.z]).run(80), o = r.volume.occupancy; expect(r.volume.share.value).toBe(1);
  const spots = Array.from({ length: 24 }, (_, i) => { const x = Math.floor(s.x) - 12 + i, z = Math.floor(s.z) + 6; let y = w.top(x, z); while (y > 0 && o.body(x, y, z) !== 1) y--; return { p: [x + 0.5, y + 1, z + 0.5] as const, n: up }; }), before = r.light(...spots).map(luma);
  expect(Math.min(...before), "open land at noon has the light of the sky").toBeGreaterThan(8);
  for (let i = 0; i < 30; i++) { r.eye.x += 0.15; r.run(1); expect(r.work).toBeLessThanOrEqual(EFFORT.kept[0] + EFFORT.kept[1] + 1024 + 8192 * 3); if (i % 5 === 4) r.light(...spots).forEach((l, k) => { expect(Math.abs(luma(l) / before[k] - 1)).toBeLessThan(0.02); }); }
  // Forty blocks away at once: the light of the old place is not shown there, and that of the new one is found within a second.
  r.eye.x += 40; r.run(1); expect(r.volume.share.value).toBe(0); let n = 0; while (r.volume.share.value < 1 && n < 200) { r.run(1); n++; } expect(n).toBeLessThan(60);
}, 60000);

describe("daylight in a tunnel", () => {
  const Y = 70, at = (r: Rig, z: number): number => luma(r.light({ p: [1.5, Y, z + 0.5], n: up })[0]);
  /** Three wide and three high, straight into a hill from an open field, with a wall and a doorway eight blocks in. */
  const tunnel = (): Boxes => new Boxes(Y - 1).fill([-20, Y, 0], [23, Y + 12, 30], "limestone").fill([0, Y, 0], [2, Y + 2, 26], 0).fill([0, Y, 8], [2, Y + 2, 8], "oak_planks").fill([1, Y, 8], [1, Y + 1, 8], 0);
  // It looks along the tunnel, as one that is set there does: shut its leaf stands across the way, and open at the side.
  const ACROSS = 2, door = (open: boolean) => (w: Boxes): void => { for (const k of [0, 1]) w.put(1, Y + k, 8, "oak_door", open ? ACROSS | V_OPEN : ACROSS); };
  const r = new Rig(tunnel(), [1.5, Y + 1.7, 10]).run(80);
  it("fades with depth and never comes back", () => {
    const deep = [0, 2, 4, 6].map((z) => at(r, z)), inner = [10, 14, 18, 22].map((z) => at(r, z));
    for (const row of [deep, inner]) row.slice(1).forEach((v, i) => { expect(v).toBeLessThan(row[i]); }); expect(inner[0]).toBeLessThan(deep[3]); expect(inner[3]).toBeGreaterThan(0);
  });
  it("stops at a door that is shut, and comes in when it opens", () => {
    const free = at(r, 10); r.edit(door(false)).run(80); expect(at(r, 10) / free).toBeLessThan(1e-3); r.edit(door(true)).run(80); expect(at(r, 10) / free).toBeGreaterThan(0.6);
    expect(r.world.view.get(1, Y, 8)).toBe(makeState(BLOCK.oak_door, ACROSS | V_OPEN));
  });
});
