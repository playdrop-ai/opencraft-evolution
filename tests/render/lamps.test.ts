import { describe, expect, it } from "vitest";
import { HEIGHT, makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { LAMP_WAITS, Occupancy } from "../../src/render/styles/real/occupancy";
import { V_DIMMED } from "../../src/world/variants";

const LIT = makeState(BLOCK.lantern), OUT = makeState(BLOCK.lantern, V_DIMMED);
/** A floor of stone with whatever is put on it. */
function land(): { put(x: number, y: number, z: number, s: number): void; view: WorldView } {
  const cells = new Map<string, number>(), get = (x: number, y: number, z: number): number => cells.get(`${x},${y},${z}`) ?? (y <= 40 ? makeState(BLOCK.stone) : 0);
  return { put: (x, y, z, s) => void cells.set(`${x},${y},${z}`, s), view: { get, light: () => 0xf000, isLoaded: () => true, top: () => HEIGHT - 1 } as unknown as WorldView };
}
const load = (view: WorldView): Occupancy => { const o = new Occupancy(); for (let i = 0; i < 40; i++) o.follow(view, 0, 0, 8); return o; };
const lamps = (o: Occupancy): string[] => o.nearestLamps(0, 41, 0, 16).map((l) => `${Math.floor(l.x)},${Math.floor(l.y)},${Math.floor(l.z)}`).sort();
const look = (o: Occupancy, view: WorldView): string[] => { const seen: string[] = []; for (let f = 0; f < LAMP_WAITS + 3; f++) o.findEdits(view, 0, 42, 0, f, (x, y, z) => seen.push(`${x},${y},${z}`)); return seen; };

describe("real style: lamps that are out", () => {
  it("counts the lit post lamp and not the dimmed one", () => {
    const w = land(); w.put(2, 41, 2, LIT); w.put(-3, 41, 1, OUT);
    const o = load(w.view);
    expect(lamps(o)).toEqual(["2,41,2"]);
    // Both still stand there.
    expect(o.idAt(2, 41, 2)).toBe(BLOCK.lantern & 255); expect(o.idAt(-3, 41, 1)).toBe(BLOCK.lantern & 255);
  });
  it("notices a lamp that is put out or lit in place, once", () => {
    const w = land(); w.put(2, 41, 2, LIT); w.put(-3, 41, 1, OUT);
    const o = load(w.view), before = o.lampVersion;
    expect(look(o, w.view)).toEqual([]);
    w.put(2, 41, 2, OUT); w.put(-3, 41, 1, LIT);
    expect(look(o, w.view).sort()).toEqual(["-3,41,1", "2,41,2"]);
    expect(lamps(o)).toEqual(["-3,41,1"]); expect(o.lampVersion).toBeGreaterThan(before);
    expect(look(o, w.view)).toEqual([]);
  });
  it("says whether light can tell the difference when one cell is set", () => {
    const w = land(), o = load(w.view);
    expect(o.set(1, 41, 1, OUT)).toBe(false); expect(lamps(o)).toEqual([]);
    expect(o.set(1, 41, 1, LIT)).toBe(true); expect(lamps(o)).toEqual(["1,41,1"]);
    expect(o.set(1, 41, 1, LIT)).toBe(false);
    expect(o.set(1, 41, 1, OUT)).toBe(true); expect(lamps(o)).toEqual([]);
    expect(o.set(1, 41, 1, LIT)).toBe(true); expect(o.set(1, 41, 1, 0)).toBe(true); expect(lamps(o)).toEqual([]);
  });
  it("lights the ground in the frame that shows the lamp, not one before", () => {
    // The middle of the space is looked at in every other frame, so the lamp is found before its mesh comes in one of these and after it in the other.
    for (const first of [0, 1]) {
      const w = land(), o = load(w.view), frame = (f: number) => o.findEdits(w.view, 0, 42, 0, f, () => undefined);
      frame(first); w.put(2, 41, 2, LIT);
      frame(first + 1); expect(lamps(o)).toEqual([]);
      o.rebuilt(0, 0, 32); frame(first + 2);
      expect(lamps(o), `first look in frame ${first}`).toEqual(["2,41,2"]);
    }
    // The mesh of another square says nothing about it.
    const w = land(), o = load(w.view); w.put(2, 41, 2, LIT); o.rebuilt(-32, 0, 32);
    for (let f = 0; f < LAMP_WAITS; f++) o.findEdits(w.view, 0, 42, 0, f, () => undefined);
    expect(lamps(o)).toEqual([]);
  });
  it("forgets them with the ground they stood on", () => {
    const w = land(); w.put(2, 41, 2, LIT); const o = load(w.view);
    for (let i = 0; i < 60; i++) o.follow({ ...w.view, get: () => 0 } as WorldView, 128, 0, 8);
    for (let i = 0; i < 60; i++) o.follow(w.view, 0, 0, 8);
    expect(lamps(o)).toEqual(["2,41,2"]);
  });
});
