import { describe, expect, it } from "vitest";
import { COVER, banksAt, coverAt, crownAt, insideAt, placeOf, windTo, type Bank } from "../../src/render/core/sky-rule";
import { WorldClient } from "../../src/world";

const turned = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** Share of the sky that banks fill in a picture 100 degrees wide that looks along `az`, from the horizon to `top`. */
function share(banks: readonly Bank[], az: number, top = 0.52): number {
  let under = 0, all = 0;
  for (let x = -0.87; x <= 0.87; x += 0.01) for (let y = 0.02; y < top; y += 0.01) { all++; if (banks.some((b) => insideAt(b, az + x, y) > 0)) under++; }
  return under / all;
}

describe("one sky for all styles", () => {
  it("has a third of cloud at noon, most with a low sun, and room for stars", () => {
    expect(coverAt(0.25, 1)).toBeGreaterThan(0.25); expect(coverAt(0.25, 1)).toBeLessThan(0.35);
    expect(coverAt(0.5, 0.4)).toBeCloseTo(COVER.low, 2);
    expect(coverAt(0.75, 0)).toBeLessThan(0.3);
  });

  it("stands the large bank beside the landmark of the first view and never over it", () => {
    for (const seed of [2, 7, 12, 47, 91, 333, 905, 2026]) {
      const world = new WorldClient(seed, { worker: false }), { look, spawn, peak } = world, ahead = Math.atan2(look.x, look.z);
      const { landmark, bank } = placeOf(world);
      world.dispose?.();
      expect(turned(landmark, Math.atan2(peak.x - spawn.x, peak.z - spawn.z)), `seed ${seed} landmark`).toBeLessThan(0.02);
      // In the picture of the first view, and beside the landmark, which only cuts into the rim.
      expect(turned(bank, ahead), `seed ${seed} bank`).toBeLessThan(0.75);
      for (const time of [0, 100, 350, 525]) {
        const banks = banksAt(bank, seed, time);
        for (let az = -0.06; az <= 0.06; az += 0.02) for (let y = 0.2; y < 1.2; y += 0.05) expect(insideAt(banks[0], landmark + az, y), `seed ${seed} over the landmark`).toBeLessThan(0);
        expect(share(banks, ahead)).toBeGreaterThan(0.1); expect(share(banks, ahead)).toBeLessThan(0.26);
      }
    }
  }, 60000);

  it("shows a bank in every wide picture, whichever way it looks", () => {
    const banks = banksAt(1, 7, 0);
    for (let az = 0; az < 6.28; az += 0.1) expect(banks.some((b) => turned(b.az, az) < 0.87), `at ${az}`).toBe(true);
  });

  it("has a flat floor and a crown of bulges that ends at both sides", () => {
    expect(crownAt(1, 0.3)).toBe(0); expect(crownAt(-1, 0.3)).toBe(0);
    let highest = 0, turns = 0, last = 0, rising = true;
    for (let u = -1; u <= 1; u += 0.01) { const c = crownAt(u, 0.3); highest = Math.max(highest, c); if (c > last !== rising) { turns++; rising = !rising; } last = c; }
    expect(highest).toBeLessThanOrEqual(1); expect(highest).toBeGreaterThan(0.8);
    expect(turns).toBeGreaterThan(4);
  });

  it("blows the way the trees lean", () => {
    for (let seed = 0; seed < 40; seed++) { const w = windTo(seed); expect(Math.hypot(w.x, w.z)).toBeCloseTo(1, 5); }
  });
});
