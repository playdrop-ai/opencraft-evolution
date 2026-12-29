/** Chest, bench, furnace and bookshelf of the Real look while one walks: nothing on them jumps, near by or far off (`crafted-rig.ts`). */
import { describe, expect, it } from "vitest";
import { luma, type V3 } from "./fire-rig";
import { CELL, THINGS, look, mean, share, type Hit, type Seen, type Thing } from "./crafted-rig";

const EYE: V3 = [2, 1.15, 1.45];
/** Above and below, a bookshelf is a plain box of boards. */
const worked = (key: Thing, q: Hit): boolean => key !== "bookshelf" || q.axis !== 1;
/** Mean difference of two pictures as a share of their light. */
const apart = (a: Seen, b: Seen): number => { let sum = 0; a.hits.forEach((_, j) => { sum += Math.abs(luma(a.color(j)) - luma(b.color(j))); }); return sum / a.hits.length / mean(a, () => true, (j) => luma(a.color(j))); };

describe.each(THINGS)("the %s", (key) => {
  it("comes to rest with distance: relief goes little by little, and nothing jumps", () => {
    const at = (px: number): Seen => look(key, EYE, { px: px / 16, lit: 0 }), widths = [0.24, 0.3, 0.36, 0.42, 0.48, 0.54, 0.6, 0.66, 0.72, 0.78, 0.9], steps = widths.slice(1).map((px, i) => apart(at(widths[i]), at(px))), all = steps.reduce((a, b) => a + b);
    // No step does more than its part, and what is changed by a step becomes less and less with a shorter step. A jump would stay as large as it is.
    for (const step of steps) expect(step / all).toBeLessThan(0.22); expect(steps.at(-1)!).toBeLessThan(0.02); for (const px of [0.42, 0.54]) expect(apart(at(px), at(px + 0.015))).toBeLessThan(apart(at(px), at(px + 0.06)) * 0.5);
  });
  it("looks like a picture when it is far off", () => {
    // Where the eye stands no longer matters then, and all of it looks nearly the way its side does.
    const far = look(key, [2.4, 0.5, 0.5], { px: 1.2 / 16, at: [0.5, 0.5, 0.5], lit: 0 }), beside = look(key, [2.4, 0.5, 0.5], { px: 1.3 / 16, at: [0.5, 0.5, 0.5], lit: 0 }); expect(apart(far, beside)).toBeLessThan(0.03);
    far.hits.forEach((q, j) => { if (worked(key, q)) expect(Math.abs(far.skin[j * 4 + q.axis])).toBeGreaterThan(0.6); });
  });
  it("holds still when the eye moves a hair", () => {
    const move: V3 = [0.0006, -0.0004, 0.0005], a = look(key, EYE, { lit: 0 }), b = look(key, EYE.map((v, k) => v + move[k]) as unknown as V3, { at: [0.5 + move[0], 0.45 + move[1], 0.5 + move[2]], lit: 0 }), same = a.solid.filter((i) => b.first[i] >= 0); let sum = 0; for (const i of same) sum += Math.abs(luma(a.color(a.first[i])) - luma(b.color(b.first[i])));
    expect(sum / same.length / mean(a, () => true, (j) => luma(a.color(j)))).toBeLessThan(0.06);
  });
  it("is built alike in every cell and still never the same twice", () => {
    const a = look(key, EYE, { lit: 0 }), b = look(key, EYE, { cell: [CELL[0] + 1, CELL[1], CELL[2]], lit: 0 }); expect(share(a, (_, j) => a.stuff[j * 4] === b.stuff[j * 4])).toBeGreaterThan(key === "bookshelf" ? 0.8 : 0.97); expect(apart(a, b)).toBeGreaterThan(0.02);
  });
});
