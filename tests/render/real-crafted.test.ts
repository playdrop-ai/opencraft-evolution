/** Chest, bench, furnace and bookshelf of the Real look, as an eye sees them: drawn ray by ray by the shader of the game (`crafted-rig.ts`). */
import { describe, expect, it } from "vitest";
import { PIECE } from "../../src/render/styles/real/ground/craft";
import { luma, type V3 } from "./fire-rig";
import { THINGS, look, mean, share, unit, type Hit, type Seen, type Thing } from "./crafted-rig";

const EYE: V3 = [2, 1.15, 1.45], SUN: V3 = [0.5, 0.72, 0.48];
/** The same place seen from a block that was put down another way round. */
const turned = (f: number, [x, y, z]: V3): V3 => (f === 1 ? [1 - x, y, 1 - z] : f === 2 ? [1 - z, y, x] : f === 3 ? [z, y, 1 - x] : [x, y, z]), way = (f: number, [x, y, z]: V3): V3 => (f === 1 ? [-x, y, -z] : f === 2 ? [-z, y, x] : f === 3 ? [z, y, -x] : [x, y, z]);
/** Above and below, a bookshelf is a plain box of boards. */
const worked = (key: Thing, q: Hit): boolean => key !== "bookshelf" || q.axis !== 1;

describe.each(THINGS)("the %s", (key) => {
  it("shows something true from every side, also from so flat that one looks along it", () => {
    const eyes: V3[] = [EYE, [-1.1, 0.7, -0.9], [0.5, 2.5, 0.6], [0.45, -1.6, 0.6], [1.5, 0.52, 6], [6, 1.02, 0.4], [0.52, 0.4, 2.2]];
    for (const eye of eyes) {
      const p = look(key, eye, { fov: Math.hypot(...eye) > 4 ? 14 : 44, w: 60, h: 45 }); expect(p.hits.length, `${eye}`).toBeGreaterThan(100);
      for (const a of [p.glow, p.over, p.skin, p.stuff, p.lay]) expect(a.every(Number.isFinite), `${eye}`).toBe(true);
      p.hits.forEach((q, j) => {
        if (!worked(key, q)) return; expect(p.lay[j * 4 + 3]).toBe(1); expect(p.stuff[j * 4]).toBeGreaterThanOrEqual(PIECE.leather); expect(Math.hypot(p.skin[j * 4], p.skin[j * 4 + 1], p.skin[j * 4 + 2])).toBeCloseTo(1, 3);
        for (const k of [0, 1, 2]) expect(p.over[j * 4 + k]).toBeGreaterThanOrEqual(0); expect(p.skin[j * 4 + 3]).toBeGreaterThanOrEqual(0); expect(p.skin[j * 4 + 3]).toBeLessThanOrEqual(1); expect(p.stuff[j * 4 + 2]).toBeLessThanOrEqual(1.001); expect(p.stuff[j * 4 + 3]).toBeLessThanOrEqual(1);
      });
      // What is seen looks toward the eye. Far off and at edges that are thinner than a pixel it may be a little off.
      expect(share(p, (q, j) => { const d = unit([0, 1, 2].map((k) => q.at[k] - eye[k])); return d[0] * p.skin[j * 4] + d[1] * p.skin[j * 4 + 1] + d[2] * p.skin[j * 4 + 2] > 0.3; }), `${eye}`).toBeLessThan(0.05);
    }
  });
  it("is the same thing whichever way it was put down", () => {
    const plain = look(key, EYE, { sun: SUN });
    for (const f of key === "bookshelf" ? [0] : [1, 2, 3]) {
      const p = look(key, turned(f, EYE), { variant: f, at: turned(f, [0.5, 0.45, 0.5]), sun: way(f, SUN) }); expect(p.hits.length).toBeGreaterThan(plain.hits.length * 0.98); let off = 0;
      for (const i of plain.solid) { const a = plain.first[i], b = p.first[i]; if (b < 0 || [0, 1, 2, 3].some((k) => Math.abs(plain.over[a * 4 + k] - p.over[b * 4 + k]) > 0.05) || Math.abs(plain.glow[a * 4] - p.glow[b * 4]) > 0.2 || Math.abs(plain.skin[a * 4 + 3] - p.skin[b * 4 + 3]) > 0.1 || plain.stuff[a * 4] !== p.stuff[b * 4]) off++; }
      expect(off / plain.solid.length, `turned ${f}`).toBeLessThan(0.02);
    }
  });
  it("has depth: its sides are no flat pictures, and corners are darker than what stands out", () => {
    const p = look(key, EYE), flat = share(p, (q, j) => worked(key, q) && Math.abs(p.skin[j * 4 + q.axis]) > 0.995); expect(flat).toBeLessThan(0.85);
    const open = p.hits.map((q, j) => (worked(key, q) ? p.skin[j * 4 + 3] : NaN)).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b), at = (k: number): number => open[Math.floor(k * (open.length - 1))]; expect(at(0.05)).toBeLessThan(0.62); expect(at(0.7)).toBeGreaterThan(0.85);
    // The sun throws shadows within it.
    const sunny = (j: number): boolean => p.skin[j * 4] * SUN[0] + p.skin[j * 4 + 1] * SUN[1] + p.skin[j * 4 + 2] * SUN[2] > 0.2, dark = share(p, (q, j) => worked(key, q) && sunny(j) && p.glow[j * 4 + 3] < 0.3); expect(dark).toBeGreaterThan(0.01); expect(dark).toBeLessThan(0.4);
  });
});

/** Gold and steel by their colour and metal. */
const brass = (p: Seen, j: number): boolean => p.stuff[j * 4 + 3] > 0.8 && p.over[j * 4] > p.over[j * 4 + 2] * 2.2, steel = (p: Seen, j: number): boolean => p.stuff[j * 4 + 3] > 0.9 && p.over[j * 4 + 2] > p.over[j * 4] * 0.85;

describe("the chest", () => {
  it("has its lock on the front, with a keyway in the middle of it, and hinges behind", () => {
    const front = look("chest", [2.2, 0.5, 0.5], { at: [0.9, 0.5, 0.5], fov: 26 }), back = look("chest", [-1.2, 0.5, 0.5], { at: [0.1, 0.5, 0.5], fov: 26 }), side = look("chest", [0.5, 0.5, 2.2], { at: [0.5, 0.5, 0.9], fov: 26 });
    expect(share(front, (_, j) => brass(front, j))).toBeGreaterThan(0.02); expect(share(back, (_, j) => brass(back, j))).toBe(0); expect(share(side, (_, j) => brass(side, j))).toBeLessThan(0.02);
    const lock = (q: Hit): boolean => Math.abs(q.at[2] - 0.5) < 0.9 / 16 && q.at[1] > 7.3 / 16 && q.at[1] < 10.7 / 16, near = look("chest", [1.5, 0.52, 0.5], { at: [1, 0.55, 0.5], fov: 26, w: 90, h: 90 }), key = (q: Hit): boolean => Math.hypot(q.at[2] - 0.5, q.at[1] - 8.85 / 16) < 0.13 / 16;
    expect(mean(near, key, (j) => luma(near.over, j * 4))).toBeLessThan(mean(near, lock, (j) => luma(near.over, j * 4)) * 0.35);
    // Iron over the seam only where the hinges and straps are.
    const seam = (q: Hit): boolean => q.axis === 0 && Math.abs(q.at[1] - 64 / 7 / 16) < 0.2 / 16, on = (q: Hit): boolean => Math.abs(Math.abs(q.at[2] - 0.5) * 16 - 3.35) < 0.4; expect(mean(back, (q) => seam(q) && on(q), (j) => back.stuff[j * 4 + 3])).toBeGreaterThan(0.6); expect(mean(back, (q) => seam(q) && !on(q), (j) => back.stuff[j * 4 + 3])).toBeLessThan(0.1);
  });
  it("has straps that go on over its edges", () => {
    const p = look("chest", [1.7, 1.5, 0.5], { at: [0.9, 0.85, 0.5], fov: 30, w: 90, h: 70 }), iron = (q: Hit): boolean => Math.abs(Math.abs(q.at[2] - 0.5) * 16 - 3.35) < 0.45, edge = (q: Hit): boolean => q.at[1] > 13 / 16 && (q.axis === 0 || q.at[0] > 14 / 16);
    for (const axis of [0, 1]) { expect(mean(p, (q) => iron(q) && edge(q) && q.axis === axis, (j) => p.stuff[j * 4 + 3])).toBeGreaterThan(0.65); expect(mean(p, (q) => Math.abs(q.at[2] - 0.5) < 2 / 16 && edge(q) && q.axis === axis, (j) => p.stuff[j * 4 + 3])).toBeLessThan(0.05); }
  });
});

describe("the bench", () => {
  it("has its saw on two sides, square and hammer on the other two, and a plain top of nine fields", () => {
    const flank = look("crafting_table", [0.5, 0.5, 2.3], { at: [0.5, 0.5, 1], fov: 40 }), end = look("crafting_table", [2.3, 0.5, 0.5], { at: [1, 0.5, 0.5], fov: 40 }), top = look("crafting_table", [0.5, 2.3, 0.52], { at: [0.5, 1, 0.5], fov: 42 });
    expect(share(flank, (_, j) => steel(flank, j))).toBeGreaterThan(0.05); expect(share(end, (_, j) => steel(end, j))).toBeGreaterThan(0.03); expect(share(top, (_, j) => top.stuff[j * 4 + 3] > 0.05)).toBe(0); expect(share(flank, (_, j) => brass(flank, j))).toBeGreaterThan(0.0005);
    // The square is on one half of its side and the head of the hammer on the other. Between them there is none.
    const bright = (from: number, to: number): number => mean(end, (q) => { const x = (q.at[2] - 0.5) * 16, y = q.at[1] * 16 - 8; return q.axis === 0 && x > from && x < to && y > 2.3 && y < 2.7; }, (j) => end.stuff[j * 4 + 3]); expect(bright(-4.5, -0.2)).toBeGreaterThan(0.85); expect(bright(1.2, 4.6)).toBeGreaterThan(0.85); expect(bright(0.35, 0.75)).toBeLessThan(0.1);
    // Grooves between the fields are darker than the fields.
    const line = (q: Hit): boolean => [-13 / 6, 13 / 6].some((c) => Math.abs((q.at[0] - 0.5) * 16 - c) < 0.1 && Math.abs((q.at[2] - 0.5) * 16) < 6), field = (q: Hit): boolean => Math.abs((q.at[0] - 0.5) * 16) < 1.6 && Math.abs((q.at[2] - 0.5) * 16) < 1.6; expect(mean(top, line, (j) => luma(top.color(j)))).toBeLessThan(mean(top, field, (j) => luma(top.color(j))) * 0.7);
  });
});

describe("the bookshelf", () => {
  it("holds books of many colours and sizes, others on each of its sides", () => {
    const sides = ([[2.4, 0.5, 0.5], [-1.4, 0.5, 0.5], [0.5, 0.5, 2.4], [0.5, 0.5, -1.4]] as V3[]).map((eye) => look("bookshelf", eye, { at: [0.5, 0.5, 0.5], w: 90, h: 68, fov: 36 }));
    for (const p of sides) { const dyes = new Set(p.hits.map((_, j) => j).filter((j) => p.stuff[j * 4] === PIECE.leather && p.stuff[j * 4 + 3] < 0.05).map((j) => { const m = Math.max(p.over[j * 4], p.over[j * 4 + 1], p.over[j * 4 + 2]); return [0, 1, 2].map((k) => Math.round((p.over[j * 4 + k] / m) * 3)).join(); })); expect(dyes.size).toBeGreaterThan(3); expect(share(p, (_, j) => p.stuff[j * 4] === PIECE.leather)).toBeGreaterThan(0.4); }
    // Seen from right before it, a pixel has the same place on both. Which book is there is another matter.
    const cover = (p: Seen): string => p.hits.map((_, j) => (p.stuff[j * 4] === PIECE.leather ? Math.round(p.over[j * 4] * 20) : "-")).join(); expect(new Set(sides.map(cover)).size).toBe(4);
  });
});
