/** A picture taken with a frozen clock shows the hour it asks for, however long the page took to start. */
import { describe, expect, it } from "vitest";
import { frozen, readOpening } from "../../src/app/start";

describe("the hour of a picture", () => {
  it("stands still with the clock, and runs when the clock does", () => {
    expect(frozen(readOpening("?seed=7&time=0.48&clock=12"))).toEqual({ clock: 12, time: 0.48 });
    expect(frozen(readOpening("?seed=7&clock=12"))).toEqual({ clock: 12 });
    expect(frozen(readOpening("?seed=7&time=0.48"))).toBeNull();
  });
});
