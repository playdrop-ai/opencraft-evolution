/** Trace the actual Real shader. Two equal lamps sit either side of the reflection ray. */
import { expect, it } from "vitest";
import { dot, float, max, pow, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { Boxes, EYE, MIDNIGHT, Rig } from "./light-rig";

it("adds distinct reflections, leaves the gap dark and hides a lamp behind a wall", () => {
  const blocks = new Boxes(82);
  blocks.put(5, 86, 10, "torch");
  const rig = new Rig(blocks, EYE, MIDNIGHT).run(12);
  const p = [8.5, 83, 14.5] as const, n = [0, 1, 0] as const;
  const probe = rig.ask((at, look) => vec4(rig.volume.glints(at.xyz, vec3(0, 1, 0), at.w,
    (dir) => pow(max(dot(dir, look.xyz), 0), float(40))), 1));
  const broad = rig.ask((at) => vec4(rig.volume.glints(at.xyz, vec3(0, 1, 0), at.w, () => float(1)), 1));
  const samples = Array.from({ length: 128 }, (_, i) => ({ p, n, w: (i + 0.5) / 128 }));
  const single = broad(...samples)[0][0];
  expect(single).toBeGreaterThan(0.1);
  blocks.put(11, 86, 10, "torch"); rig.volume.rebuilt(0, 0, 16); rig.run(5);
  const both = broad(...samples).map((x) => x[0]);
  expect(Math.min(...both)).toBeCloseTo(single * 2, 4);
  expect(Math.max(...both)).toBeCloseTo(single * 2, 4);
  const look = (x: number) => {
    const len = Math.hypot(x, 3.7, -4);
    return probe({ p, n: [x / len, 3.7 / len, -4 / len], w: 0.5 })[0][0];
  };
  expect(look(-3)).toBeGreaterThan(single * 0.9);
  expect(look(3)).toBeCloseTo(look(-3), 4);
  expect(look(0)).toBeLessThan(single * 0.02);
  blocks.fill([6, 83, 11], [7, 88, 13], "stone"); rig.volume.rebuilt(0, 0, 16); rig.run(5);
  const visible = broad(...samples).map((x) => x[0]);
  expect(visible.reduce((a, b) => a + b, 0) / visible.length).toBeCloseTo(single, 1);
  expect(look(-3)).toBeLessThan(0.001);
  expect(look(3)).toBeGreaterThan(single * 0.9);
});
