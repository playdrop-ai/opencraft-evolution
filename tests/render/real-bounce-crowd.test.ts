/** Many lamps at once, on medium settings, where all of their light is in the volume: none goes dark or counts twice while others come and go or the player walks. */
import { describe, expect, it } from "vitest";
import { LAMPS } from "../../src/render/styles/real/relight";
import { Boxes, Rig, luma } from "./light-rig";

const Y = 70, up = [0, 1, 0] as const;
/** A long hall without daylight, five wide, with a torch at every so many blocks. */
const hall = (torches: number, step: number): Boxes => { const w = new Boxes(110).fill([-40, Y, 0], [80, Y + 3, 4], 0); for (let i = 0; i < torches; i++) w.put(i * step, Y, 2, "torch"); return w; };
const floor = (r: Rig, xs: readonly number[]): number[] => r.light(...xs.map((x) => ({ p: [x, Y, 3.5] as const, n: up }))).map(luma);

describe("many lamps", () => {
  it("keep their light, each of them, while another goes out", () => {
    // Ten are asked a quarter at a time. The one that goes leaves a gap, and the last on the list moves into it.
    const w = hall(10, 4), r = new Rig(w, [14, Y + 1.7, 2.5], undefined, false).run(50), xs = [21.5, 25.5, 29.5, 33.5, 37.5], before = floor(r, xs); expect(Math.min(...before)).toBeGreaterThan(0.2);
    r.edit((b) => b.put(4, Y, 2, 0)); for (let i = 0; i < 24; i++) { r.run(1); floor(r, xs).forEach((v, k) => { expect(v / before[k], `at ${xs[k]} in frame ${i}`).toBeGreaterThan(0.93); expect(v / before[k]).toBeLessThan(1.07); }); }
    expect(floor(r, [4.5])[0]).toBeLessThan(before[0]);
    // The ninth and tenth change how many are asked at once.
    r.edit((b) => b.put(8, Y, 2, 0)).run(30); r.edit((b) => { b.put(4, Y, 2, "torch"); b.put(8, Y, 2, "torch"); }); for (let i = 0; i < 24; i++) { r.run(1); floor(r, xs).forEach((v, k) => { expect(Math.abs(v / before[k] - 1), `at ${xs[k]} in frame ${i}, back again`).toBeLessThan(0.07); }); }
  });
  it("fade out one after the other where there are more than can be followed, and leave their part to the flood fill", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = hall(27, 3), r = new Rig(w, [36.5, Y + 1.7, 2.5], undefined, false).run(40), inner = r.volume as any, xs = Array.from({ length: 48 }, (_, i) => i + 12.5); expect(inner.relight.lampCount.value).toBe(LAMPS);
    let before = floor(r, xs), worst = 0; for (let i = 0; i < 50; i++) { r.eye.x += 0.075; r.run(1); const now = floor(r, xs); now.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - before[k])); }); before = now; }
    // Four metres on, at a walk, one lamp has taken the place of another. If it came on at once it would add six here.
    expect(worst).toBeLessThan(0.7); expect(inner.crowd.value).toBeGreaterThan(8); expect(inner.crowd.value).toBeLessThan(60);
  });
});

describe("a lamp far away", () => {
  /** A cave with a torch between four pillars, and another torch shut up in rock. */
  const cave = (far: number): Boxes => { const w = new Boxes(110).fill([-8, Y, -8], [8, Y + 3, 8], 0); for (const x of [-3, 3]) for (const z of [-3, 3]) w.fill([x, Y, z], [x, Y + 3, z], "stone"); w.put(0, Y, 0, "torch"); w.put(far, Y, 10, "torch"); return w; };
  const spots = Array.from({ length: 256 }, (_, i) => ({ p: [-7.5 + (i % 16), Y, -7.5 + (i >> 4)] as const, n: up })), all = (r: Rig): number[] => r.light(...spots).map(luma);
  const steps = (r: Rig, frames: number, each: () => void): number => { let before = all(r), worst = 0; for (let i = 0; i < frames; i++) { each(); r.run(1); const now = all(r); now.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - before[k]) / Math.max(before[k], 0.05)); }); before = now; } return worst; };
  it("comes into reach and leaves it again, and the shadows of the near one do not stir", () => {
    const r = new Rig(cave(57), [0.5, Y + 1.7, 2.5], undefined, false).run(40), first = all(r); expect(r.volume.occupancy.nearestLamps(0.5, Y + 1.7, 2.5, 9)).toHaveLength(1);
    expect(steps(r, 40, () => { r.eye.x += 0.12; })).toBeLessThan(0.01); expect(r.volume.occupancy.nearestLamps(r.eye.x, r.eye.y, r.eye.z, 9)).toHaveLength(2); all(r).forEach((v, k) => { expect(Math.abs(v - first[k])).toBeLessThan(0.01 * Math.max(first[k], 0.05)); });
  });
  it("is put out, and the shadows of the near one stay as they were", () => {
    const r = new Rig(cave(24), [0.5, Y + 1.7, 2.5], undefined, false).run(40), first = all(r); expect(steps(r, 24, () => undefined)).toBe(0);
    r.edit((w) => w.put(24, Y, 10, 0)); expect(steps(r, 24, () => undefined)).toBeLessThan(0.01); all(r).forEach((v, k) => { expect(Math.abs(v - first[k])).toBeLessThan(0.01 * Math.max(first[k], 0.05)); });
  });
  it("lights the ground in the corner of the grid before that can be seen, not all at once", () => {
    // Night, and a walk along the diagonal toward a Waylamp.
    const w = new Boxes(Y - 1).fill([23, Y, 22], [23, Y + 3, 24], "stone"); w.put(31, Y, 31, "waylamp_lit"); const r = new Rig(w, [-4.5, Y + 1.7, -4.5], 0.75, false).run(40), at = [{ p: [24, Y + 1.5, 23.5] as const, n: [1, 0, 0] as const }, { p: [24.5, Y, 24.5] as const, n: up }], shown = (): number[] => r.light(...at).map((l) => luma(l) * l[3]);
    let before = shown(), worst = 0; for (let i = 0; i < 90; i++) { r.eye.x += 0.09; r.eye.z += 0.09; r.run(1); const now = shown(); now.forEach((v, k) => { worst = Math.max(worst, v - before[k]); }); before = now; }
    expect(before[0], "it is lit in the end").toBeGreaterThan(0.1); expect(worst).toBeLessThan(0.03);
  });
});
