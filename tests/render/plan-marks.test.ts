import { describe, expect, it } from "vitest";
import { makeState } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { PlanMarks, SHAKE, edgesOf, lineAt, roomOf, shakeAt } from "../../src/render/core/plan-marks";

const at = (key: string, variant = 0, links = 0, top: number | null = null) => roomOf({ x: 0, y: 0, z: 0, state: makeState(BLOCK[key], variant), other: top === null ? null : { x: 0, y: 1, z: 0, state: top }, links });
const stone = { x: 1, y: 2, z: 3, state: makeState(BLOCK.stone), other: null, links: 0, why: null, row: false } as const;

describe("the place of the next block", () => {
  it("is one thin line around the thing, with nothing thick at its corners", () => {
    const edges = edgesOf(at("stone"));
    expect(edges).toHaveLength(12);
    for (const e of edges) { expect(e.long.filter((l) => l > 0)).toEqual([1]); expect(e.at.filter((v) => v === 0.5)).toHaveLength(1); }
  });

  it("has the size of what is about to stand there", () => {
    const half = at("oak_slab"); expect(half[4] - half[1]).toBeCloseTo(0.5, 5);
    // A door is one thing, two blocks tall, without a line at its middle.
    const door = at("oak_door", 0, 0, makeState(BLOCK.oak_door, 0)); expect([door[1], door[4]]).toEqual([0, 2]);
    expect(at("snow_layer")[4]).toBeLessThan(0.2);
    for (const b of BLOCKS) if (b.key !== "air") for (let v = 0; v < 8; v++) { const r = at(b.key, v); expect(r.every(Number.isFinite), b.key).toBe(true); for (const a of [0, 1, 2]) expect(r[a + 3], `${b.key} ${v}`).toBeGreaterThan(r[a]); }
  });

  it("shows on glass alone and stays faint there; a refused press shows it to everybody for a moment", () => {
    expect(lineAt(false, Infinity)).toBe(0); expect(lineAt(true, Infinity)).toBeGreaterThan(0.2); expect(lineAt(true, Infinity)).toBeLessThan(0.45);
    for (const glass of [true, false]) { expect(lineAt(glass, 0)).toBeGreaterThan(0.8); expect(lineAt(glass, SHAKE)).toBe(lineAt(glass, Infinity)); }
    const marks = new PlanMarks();
    marks.plan(stone, false); expect(marks.showing, "a mouse").toBe(false);
    marks.shake(); expect(marks.showing, "refused").toBe(true); marks.dispose();
  });

  it("shakes once when a press is refused, and comes to rest", () => {
    let turns = 0, most = 0, last = 0;
    for (let t = 0; t < SHAKE; t += 0.002) { const s = shakeAt(t); most = Math.max(most, Math.abs(s)); if (Math.sign(s) && Math.sign(s) !== last) { turns++; last = Math.sign(s); } }
    expect(turns).toBe(4); expect(most).toBeGreaterThan(0.03); expect(most).toBeLessThan(0.07);
    expect(shakeAt(SHAKE)).toBe(0); expect(shakeAt(Infinity)).toBe(0); expect(shakeAt(-1)).toBe(0);
  });

  it("goes away with the preview", () => {
    const marks = new PlanMarks();
    expect(marks.showing).toBe(false);
    marks.plan(stone, true); expect(marks.showing).toBe(true);
    marks.plan(null, true); expect(marks.showing).toBe(false);
    marks.dispose();
  });
});
