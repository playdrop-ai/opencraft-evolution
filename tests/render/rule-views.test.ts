/** The view finder of tools/views: what was picked by hand stays, and the lit Waylamp is the one of the picture by day. */
import { describe, expect, it } from "vitest";
import { keepPicked, nearestLamp, type View } from "../../tools/views/scout";

const view = (name: string, x: number, o: Partial<View> = {}): View => ({ name, region: "plains", pos: [x, 50, 0], look: [0, 0], score: 1, ...o });

describe("the list of viewpoints", () => {
  it("keeps a view that was picked by hand, in its place, and takes the rest from the search", () => {
    const list = keepPicked([view("a", 1), view("b", 2, { kept: true }), view("mine", 3, { kept: true })], [view("a", 10), view("b", 20), view("c", 30)]);
    expect(list.map((v) => [v.name, v.pos[0]])).toEqual([["a", 10], ["b", 2], ["c", 30], ["mine", 3]]);
  });
  it("lights the Waylamp nearest to the view of a Waylamp, else the first", () => {
    const lamps = [{ x: 200, z: 0 }, { x: -140, z: -10 }, { x: -20, z: 90 }];
    expect(nearestLamp(lamps, view("waylamp", -142))).toBe(lamps[1]); expect(nearestLamp(lamps, undefined)).toBe(lamps[0]); expect(nearestLamp([], undefined)).toBeUndefined();
  });
});
