/** Panes and ice of Real, asked of the shaders themselves: how far light goes in them, how much they throw back, and lead that keeps its weight when it is finer than a pixel. */
import { describe, expect, it } from "vitest";
import { ICE, PANE, bothFaces, inside, mirrors, strip } from "../../src/render/styles/real/optics";
import { float, vec4 } from "../../src/render/styles/real/tsl";
import { ask } from "./fire-rig";

const list = (rows: readonly (readonly number[])[]): Float32Array => { const out = new Float32Array(rows.length * 4); rows.forEach((r, i) => out.set(r, i * 4)); return out; };

describe("a slab of ice or glass", () => {
  const cos = [1, 0.7, 0.4, 0.1, 0], got = ask(cos.length, [list(cos.map((c) => [c]))], (p) => vec4(float(1).div(inside(p.x, ICE)), float(1).div(inside(p.x, PANE)), bothFaces(mirrors(p.x, 0.043)), mirrors(p.x, 0.018)));
  it("is as thick as it is to one who looks straight through, and never endless to one who looks along it", () => {
    expect(got[0]).toBeCloseTo(1, 5); expect(got[1]).toBeCloseTo(1, 5);
    for (let i = 1; i < cos.length; i++) { expect(got[i * 4]).toBeGreaterThan(got[i * 4 - 4]); expect(got[i * 4 + 1]).toBeLessThan(got[i * 4]); }
    // The sine inside is at most 1 / 1.31, so the way through a block of ice is at most 1.55 blocks.
    expect(got[(cos.length - 1) * 4]).toBeCloseTo(1 / Math.sqrt(1 - 1 / ICE ** 2), 4); expect(got[(cos.length - 1) * 4]).toBeLessThan(1.55);
  });
  it("throws back eight parts in a hundred from both faces, more the flatter one looks, and never more than all", () => {
    expect(got[2]).toBeCloseTo(0.0825, 3); expect(got[3]).toBeCloseTo(0.018, 4);
    for (let i = 1; i < cos.length; i++) { expect(got[i * 4 + 2]).toBeGreaterThan(got[i * 4 - 2]); expect(got[i * 4 + 2]).toBeLessThanOrEqual(1); }
  });
});

it("lead covers the same share of a window from close by and from far off", () => {
  const HALF = 0.028, COUNT = 4000;
  for (const pixel of [0.0005, 0.01, 0.05, 0.12, 0.3]) {
    const got = ask(COUNT, [list(Array.from({ length: COUNT }, (_, i) => [Math.abs((i + 0.5) / COUNT - 0.5), pixel]))], (p) => vec4(strip(p.x, HALF, p.y))); let mean = 0, most = 0; for (let i = 0; i < COUNT; i++) { mean += got[i * 4] / COUNT; most = Math.max(most, got[i * 4]); }
    expect(mean, `${pixel} m`).toBeGreaterThan(HALF * 2 * 0.93); expect(mean, `${pixel} m`).toBeLessThan(HALF * 2 * 1.07); expect(most).toBeLessThanOrEqual(1);
  }
});
