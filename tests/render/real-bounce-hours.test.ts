/** Followed light through day and night: it is as strong as the light beyond the grid at every hour, and a leap in time never shows the light of the old hour. */
import { describe, expect, it } from "vitest";
import { openSky } from "../../src/render/styles/real/light";
import { vec4 } from "../../src/render/styles/real/tsl";
import { Boxes, NOON, Rig, luma } from "./light-rig";

const Y = 70, up = [0, 1, 0] as const, plain = (): Boxes => new Boxes(Y - 1).fill([-3, Y, -14], [3, Y + 4, -14], "stone");

describe("light of the sky inside and outside of the grid", () => {
  const r = new Rig(plain(), [0.5, Y + 1.7, 0.5]).run(30), outside = r.ask((_, n) => vec4(openSky(r.sky, n.xyz), 1));
  // Noon, dusk with its last light, and three times by night, the last of them deep in the Hush.
  it.each([[NOON, 0], [0.52, 0], [0.6, 0], [0.75, 0], [0.75, 1]])("is the same on open ground and on a wall in the shade at %f with a Hush of %f", (phase, hush) => {
    r.hour(phase, hush); r.run(14);
    for (const [name, spot] of Object.entries({ ground: [[-4, Y, 4], [4, Y, 10], up], "wall, south": [[-2, Y + 1, -13], [2, Y + 4, -13], [0, 0, 1]], "wall, north": [[-2, Y + 1, -14], [2, Y + 4, -14], [0, 0, -1]] } as const)) {
      const near = r.patch(spot[0], spot[1], spot[2]), far = outside({ p: spot[0], n: spot[2] })[0];
      expect(luma(near) / luma(far), name).toBeGreaterThan(0.75); expect(luma(near) / luma(far), name).toBeLessThan(1.3);
      if (name === "ground") for (const c of [0, 2]) expect((near[c] * luma(far)) / (luma(near) * far[c]), `${name}, colour`).toBeCloseTo(1, 0);
    }
  });
});

it.each([["high", true], ["medium", false]])("after a leap from noon to night no frame shows the light of noon, on %s settings", (_, high) => {
  const r = new Rig(plain(), [0.5, Y + 1.7, 0.5], NOON, high).run(36), at = [[2.5, 2.5], [-6.5, 8.5], [12.5, -9.5], [-3.5, -16.5]].map(([x, z]) => ({ p: [x, Y, z] as const, n: up })), noon = r.light(...at).map(luma), frames: number[][] = [], known: number[] = [];
  r.hour(0.65); for (let i = 0; i < 40; i++) { r.run(1); const l = r.light(...at); frames.push(l.map(luma)); known.push(Math.max(...l.map((v) => v[3]))); }
  const night = frames[frames.length - 1]; expect(noon[0] / night[0]).toBeGreaterThan(50); expect(known[39]).toBe(1);
  frames.forEach((l, i) => { if (known[i] > 0) l.forEach((v, k) => { expect(v / night[k], `frame ${i}, place ${k}`).toBeLessThan(1.5); expect(v / night[k]).toBeGreaterThan(0.6); }); });
  // The hours of a day as they pass are no leap.
  for (let i = 0; i < 8; i++) { r.hour(0.65 + i * 0.0005); r.run(1); expect(r.volume.share.value).toBe(1); }
});
