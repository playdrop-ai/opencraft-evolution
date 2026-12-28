/** Where a blow came from: the simulation says the place, and the picture turns it into a side. */
import { describe, expect, it } from "vitest";
import { harm } from "../src/sim/vitals";
import { bearing } from "../src/ui/hud/blows";
import { FLOOR, quietSim } from "./sim-fake-world";

describe("the side of a blow", () => {
  it("is ahead, to the right, behind and to the left, however somebody has turned", () => {
    const at = (yaw: number, x: number, z: number) => bearing({ x: 0, z: 0, yaw }, x, z), quarter = Math.PI / 2;
    expect(at(0, 0, -3)).toBeCloseTo(0); expect(at(0, 3, 0)).toBeCloseTo(quarter); expect(Math.abs(at(0, 0, 3))).toBeCloseTo(Math.PI); expect(at(0, -3, 0)).toBeCloseTo(-quarter);
    // A turn to the left brings what was on the left to the front.
    expect(at(quarter, -3, 0)).toBeCloseTo(0); expect(at(quarter, 0, -3)).toBeCloseTo(quarter); expect(at(quarter * 5, -3, 0)).toBeCloseTo(0);
  });
  it("comes with a blow and an arrow, and not with hunger, a fall or water", () => {
    const sim = quietSim(), p = sim.player, from = (blow: () => void) => { p.shield = 0; p.health = 20; sim.drain(); blow(); const e = sim.drain().find((e) => e.type === "hurt"); return e?.type === "hurt" ? e.from : null; };
    p.y = FLOOR + 1; expect(from(() => sim.hurt(p, 2, "hit", 4.5, -2.5, 0, "zombie"))).toEqual({ x: 4.5, z: -2.5 });
    for (const by of ["fall", "hunger", "drown"] as const) expect(from(() => harm(sim, p, 2, by)), by).toBeUndefined();
  });
});
