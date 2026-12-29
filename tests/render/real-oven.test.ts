/** The fire of the furnace of the Real look: where it shines and where not, burning and gone out, by night and by day. */
import { describe, expect, it } from "vitest";
import type { V3 } from "./fire-rig";
import { look, mean, share, type Hit, type Seen } from "./crafted-rig";

const EYE: V3 = [1.9, 0.75, 0.62], VIEW = { at: [0.9, 0.42, 0.5] as V3, fov: 40 };
/** Place on the front in sixteenths from its middle. */
const spot = (q: Hit): readonly [number, number] => [(q.at[2] - 0.5) * 16, q.at[1] * 16 - 8], mouth = (q: Hit): boolean => { const [x, y] = spot(q); return q.axis === 0 && Math.abs(x) < 3 && y > -5.2 && y < -2.2; }, stone = (q: Hit): boolean => { const [x, y] = spot(q); return q.axis !== 0 || Math.abs(x) > 4.4 || y > 5.4 || y < -6.5 || (y > 0.2 && y < 1.9); };
const red = (p: Seen) => (j: number): number => p.glow[j * 4];

describe("the furnace", () => {
  it("burns behind its grate and nowhere else", () => {
    const p = look("furnace", EYE, VIEW); expect(mean(p, mouth, red(p))).toBeGreaterThan(0.5); expect(share(p, (_, j) => p.glow[j * 4] > 2)).toBeGreaterThan(0.004); expect(Math.max(...p.hits.map((q, j) => (stone(q) ? p.glow[j * 4] : 0)))).toBeLessThan(0.02);
    // Fire is red before it is anything else, and no part of it is one flat colour.
    p.hits.forEach((q, j) => { if (mouth(q)) { expect(p.glow[j * 4]).toBeGreaterThanOrEqual(p.glow[j * 4 + 1]); expect(p.glow[j * 4 + 1]).toBeGreaterThanOrEqual(p.glow[j * 4 + 2]); } }); const all = p.hits.map((q, j) => (mouth(q) ? p.glow[j * 4] : -1)).filter((v) => v >= 0).sort((a, b) => a - b); expect(all[Math.floor(all.length * 0.9)]).toBeGreaterThan(all[Math.floor(all.length * 0.3)] * 4);
    for (const eye of [[-1.2, 0.7, 0.6], [0.6, 0.7, 2.3]] as V3[]) { const q = look("furnace", eye); expect(Math.max(...q.hits.map((_, j) => q.glow[j * 4]))).toBeLessThan(0.02); }
  });
  it("is dark when it has gone out, and still the same furnace", () => {
    const on = look("furnace", EYE, VIEW), out = look("furnace", EYE, { ...VIEW, lit: 0 }), half = look("furnace", EYE, { ...VIEW, lit: 0.5 }); expect(Math.max(...out.hits.map((_, j) => Math.max(out.glow[j * 4], out.glow[j * 4 + 1], out.glow[j * 4 + 2])))).toBe(0);
    expect([...out.over]).toEqual([...on.over]); expect([...out.skin]).toEqual([...on.skin]); expect([...out.stuff]).toEqual([...on.stuff]); on.hits.forEach((_, j) => { expect(half.glow[j * 4]).toBeCloseTo(on.glow[j * 4] / 2, 3); });
  });
  it("moves: flames and coals are never the same for long, and never jump", () => {
    const a = look("furnace", EYE, VIEW), b = look("furnace", EYE, { ...VIEW, time: 2.02 }), c = look("furnace", EYE, { ...VIEW, time: 2.6 }), off = (p: Seen): number => mean(a, mouth, (j) => Math.abs(a.glow[j * 4] - p.glow[j * 4])) / mean(a, mouth, red(a)); expect(off(b)).toBeGreaterThan(0.001); expect(off(b)).toBeLessThan(0.12); expect(off(c)).toBeGreaterThan(off(b)); expect([...c.skin]).toEqual([...a.skin]);
  });
  it("gives the camera more of its fire by day, and less than that of what the fire lights up", () => {
    const night = look("furnace", EYE, VIEW), day = look("furnace", EYE, { ...VIEW, bright: 16 }); let least = 99, most = 0; night.hits.forEach((_, j) => { if (night.glow[j * 4] > 0.01) { const k = day.glow[j * 4] / night.glow[j * 4]; least = Math.min(least, k); most = Math.max(most, k); } }); expect(most).toBeLessThan(16.01); expect(most).toBeGreaterThan(9); expect(least).toBeGreaterThan(3.99);
  });
  it("lets a low sun into the depth of its room, and a high one only onto its front", () => {
    const high = look("furnace", EYE, { ...VIEW, lit: 0, sun: [0.35, 0.9, 0.2] }), low = look("furnace", EYE, { ...VIEW, lit: 0, sun: [0.9, 0.35, 0.1] }), sun = (p: Seen, of: (q: Hit) => boolean): number => mean(p, of, (j) => p.glow[j * 4 + 3]);
    // Through the upper part of the mouth the eye looks over the grate, on which even a high sun lies, to the coals and the bricks behind it.
    const deep = (q: Hit): boolean => mouth(q) && spot(q)[1] > -3.7;
    for (const p of [high, low]) expect(sun(p, (q) => q.axis === 0 && stone(q))).toBeGreaterThan(0.6); expect(sun(high, deep)).toBeLessThan(0.1); expect(sun(low, deep)).toBeGreaterThan(0.4); expect(mean(high, mouth, (j) => high.skin[j * 4 + 3])).toBeLessThan(mean(high, stone, (j) => high.skin[j * 4 + 3]) - 0.1);
  });
});
