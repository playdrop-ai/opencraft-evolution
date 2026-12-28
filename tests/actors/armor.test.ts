/** What somebody wears, packed into one number for the shader, and the drawing of the Pixel look. */
import { describe, expect, it } from "vitest";
import { classicSheet } from "../../src/actors/armor/classic";
import { MADE, madeAt, wornCode } from "../../src/actors/armor/worn";
import { ARMORS, ITEMS, PIECES } from "../../src/content/items";

describe("what is worn", () => {
  it("comes back out of its number, for every piece of every stuff", () => {
    expect([...MADE].sort()).toEqual([...ARMORS].sort());
    for (const made of MADE) for (const [i, piece] of PIECES.entries()) {
      const key = `${made}_${piece}`, worn = [null, null, null, null] as (string | null)[]; worn[i] = key;
      expect(ITEMS.some((d) => d.key === key), key).toBe(true);
      for (const at of [0, 1, 2, 3]) expect(madeAt(wornCode(worn), at), `${key} at ${at}`).toBe(at === i ? MADE.indexOf(made) + 1 : 0);
    }
    expect(wornCode(PIECES.map((p) => `diamond_${p}`))).toBe(4 + 20 + 100 + 500);
  });
  it("knows nothing on somebody bare, and does not put a boot on a head", () => { expect(wornCode(undefined)).toBe(0); expect(wornCode([null, null, null, null])).toBe(0); expect(wornCode(["iron_boots", "bread", "nothing_known", null])).toBe(0); });
});
it("the drawing of the Pixel look has one field for each stuff, each of them different", () => {
  const { data, width, height } = classicSheet(), rows = height / MADE.length, print = MADE.map((_, k) => data.slice(k * rows * width * 4, (k + 1) * rows * width * 4).join());
  expect([width, height]).toEqual([64, 256]); expect(data.length).toBe(width * height * 4); expect(new Set(print).size).toBe(MADE.length);
});
