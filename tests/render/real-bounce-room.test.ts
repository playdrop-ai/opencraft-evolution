/**
 * Bounced light in the room that was measured in the browser: limestone between a red and a blue wall of wool, white columns, a hole in the roof at noon. The
 * shaders are those of the game, run on the processor. Before this light was followed from face to face, trading the two walls changed next to nothing on the floor
 * between them, and the room was brighter with its roof closed than with the sun in it.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { EYE, ROOM, Rig, luma, opening, room } from "./light-rig";

const { y } = ROOM, up = [0, 1, 0] as const, front = [0, 0, 1] as const;
const LOW = [ROOM.x, ROOM.y, ROOM.z] as const, TOP = [ROOM.x + ROOM.w - 1, ROOM.y + ROOM.h - 1, ROOM.z + ROOM.d - 1] as const;
/** Red over blue against the light itself. */
const warmth = (c: readonly number[]): number => (c[0] - c[2]) / luma(c);
const spots = (r: Rig) => ({ floorL: r.patch([1, y, 14], [4, y, 18], up), floorR: r.patch([13, y, 14], [16, y, 18], up), columnL: r.patch([4, y + 1, 12], [6, y + 4, 12], front), columnR: r.patch([10, y + 1, 9], [12, y + 6, 9], front), sideL: r.patch([4, y + 1, 10], [4, y + 4, 12], [-1, 0, 0]) });
/** The most light that any face of the room keeps. */
const most = (r: Rig): number => { let top = 0; for (const f of r.faces(LOW, TOP)) top = Math.max(top, ...f.soft); return top; };

describe("light in a room under a hole in the roof", () => {
  const red = new Rig(room("red_wool", "blue_wool"), EYE).run(60), blue = new Rig(room("blue_wool", "red_wool"), EYE).run(60), a = spots(red), b = spots(blue);
  it("carries the colour of a wall to the floor and the columns beside it, and trades with the walls", () => {
    expect(warmth(a.floorL) - warmth(b.floorL)).toBeGreaterThan(0.2); expect(warmth(a.columnL) - warmth(b.columnL)).toBeGreaterThan(0.25);
    expect(warmth(b.floorR) - warmth(a.floorR)).toBeGreaterThan(0.05); expect(warmth(b.columnR) - warmth(a.columnR)).toBeGreaterThan(0.1);
    expect(warmth(a.sideL), "the side that looks at the red wall").toBeGreaterThan(1.2); expect(warmth(b.sideL), "and at the blue one").toBeLessThan(0);
  });
  it("gives back what comes in, and no more", () => {
    // What the faces swallow has to be what the hole let in. The sky over the hole is asked as any upward face out there would ask it.
    const hole = 7 * 4, sun = (red.sky.lightColor as unknown as { value: THREE.Vector3 }).value.toArray(), high = (red.sky.lightDir as unknown as { value: THREE.Vector3 }).value.y, sky = red.patch([13, y + ROOM.h + 1, 14], [16, y + ROOM.h + 1, 18], up), swallowed = [0, 0, 0];
    // The hole is a metre deep, and its own sides take a fifth of the sun.
    for (const f of [...red.faces(LOW, TOP), ...red.faces([5, TOP[1] + 1, 4], [11, TOP[1] + 1, 7])]) for (let c = 0; c < 3; c++) swallowed[c] += (1 - f.albedo[c]) * (f.soft[c] + f.sun * f.slant * sun[c]);
    for (let c = 0; c < 3; c++) { const came = hole * (sun[c] * high + sky[c]); expect(swallowed[c] / came, "some goes back out through the hole").toBeGreaterThan(0.85); expect(swallowed[c] / came).toBeLessThan(1.03); }
  });
  it("fits into the memory that Real has for it", () => { expect(red.volume.bytes).toBeGreaterThan(1e7); expect(red.volume.bytes, "see the budget table in docs/ARCHITECTURE.md").toBeLessThan(18.5e6); });
  it("stands perfectly still while nothing changes", () => {
    const at = [...Array(20).keys()].map((i) => ({ p: [1.3 + i * 0.7, y, 13.4] as const, n: up })), before = red.light(...at); red.run(1); expect(red.light(...at)).toEqual(before); red.run(9); expect(red.light(...at)).toEqual(before);
  });
  it("has no blotches: along a wall it goes from block to block in small steps", () => {
    const row = red.light(...Array.from({ length: 13 }, (_, i) => ({ p: [2.5 + i, y + 5.5, 0] as const, n: front }))).map(luma);
    row.slice(1, -1).forEach((v, i) => { expect(Math.abs(v - (row[i] + row[i + 2]) / 2) / v).toBeLessThan(0.12); });
  });
  it("goes when the roof is closed, all of it, and comes back when it is opened", () => {
    const lit = most(red); expect(lit).toBeGreaterThan(5);
    red.edit((w) => opening(w, "limestone")).run(20); expect(luma(spots(red).floorL)).toBeLessThan(luma(a.floorL) * 0.35);
    red.run(50); expect(most(red) / lit, "no light gets through a metre of stone").toBeLessThan(1e-4);
    red.edit((w) => opening(w, 0)).run(80); for (const [k, v] of Object.entries(spots(red))) expect(luma(v) / luma(a[k as keyof typeof a])).toBeCloseTo(1, 1);
  });
});
