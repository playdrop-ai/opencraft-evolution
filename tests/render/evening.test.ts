/** The shared curve of dusk and dawn: src/render/core/evening.ts. */
import { describe, expect, it } from "vitest";
import { sunAtOf, sunSideAt } from "../../src/render/core/evening";
import { sunDirection, sunIsUp } from "../../src/sim/clock";

const FRAME = 1 / 60 / 960;

describe("the handover from sun to moon", () => {
  it("is dark in the moment in which the light changes sides, and never steps", () => {
    let last = sunSideAt(0), most = 0;
    for (let p = FRAME; p <= 1; p += FRAME) {
      const now = sunSideAt(p); most = Math.max(most, Math.abs(now - last));
      if (sunIsUp(p) !== sunIsUp(p - FRAME)) expect(Math.max(Math.abs(now), Math.abs(last)), `at ${p}`).toBeLessThan(0.001);
      last = now;
    }
    expect(most).toBeLessThan(0.0025);
  });
  it("leaves day and night their full light", () => {
    for (const p of [0.02, 0.25, 0.48]) expect(sunSideAt(p), `${p}`).toBe(1);
    for (const p of [0.53, 0.75, 0.97]) expect(sunSideAt(p), `${p}`).toBe(-1);
  });
  it("follows the sun of the simulation by day and lets it sink", () => {
    for (const p of [0.02, 0.1, 0.25, 0.4, 0.48]) { const a = sunAtOf(p), b = sunDirection(p); expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), `${p}`).toBeLessThan(1e-6); }
    expect(sunAtOf(0.52).y).toBeLessThan(0); expect(sunAtOf(0.75).y).toBeLessThan(-0.9);
  });
});
