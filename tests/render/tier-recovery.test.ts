/** How soon quality is back after a slow spell, and that a tier which is too much still does not come and go. */
import { describe, expect, it } from "vitest";
import type { Tier } from "../../src/contract";
import { DynamicResolution, TierKeeper } from "../../src/render/core/quality";

/** Milliseconds a picture costs at full resolution. Half of it goes with the number of pixels. */
type Cost = (second: number, tier: Tier) => number;
/** Second and tier of every change, and the second at which the full resolution was back for good. */
function play(seconds: number, cap: number, top: Tier, cost: Cost): { steps: [number, Tier][]; full: number; tier: Tier } {
  const slot = 1000 / cap, r = new DynamicResolution(0.7, slot), keeper = new TierKeeper(), steps: [number, Tier][] = [];
  let tier = top, full = 0, n = 0;
  for (let t = 0; t < seconds; ) {
    const ms = cost(t, tier) * (0.5 + 0.5 * r.scale ** 2), gap = Math.max(1, Math.ceil(ms / slot - 1e-6)) * slot;
    t += gap / 1000; if (n++ % 10 === 0) r.spent(ms);
    r.sample(gap, slot); if (r.scale < 1) full = t;
    const next = keeper.next(tier, top, r, gap); if (next) steps.push([t, (tier = next)]);
  }
  return { steps, full, tier };
}
const reached = (run: { steps: [number, Tier][] }, tier: Tier): number => run.steps.filter(([, t]) => t === tier).at(-1)![0];

describe("after 45 slow seconds", () => {
  it("a desktop is back at its best within a minute and a half: resolution first, then half a minute for each tier", () => {
    const run = play(400, 60, "high", (s, tier) => (s < 45 ? 60 : tier === "high" ? 8 : 5));
    expect(run.steps.map(([, t]) => t)).toEqual(["medium", "low", "medium", "high"]);
    expect(run.full).toBeLessThan(75);
    expect(reached(run, "medium") - run.full).toBeLessThan(33); expect(reached(run, "high") - reached(run, "medium")).toBeLessThan(33);
    expect(reached(run, "high")).toBeLessThan(140);
  });
  it("a phone, too", () => {
    const run = play(400, 30, "medium", (s) => (s < 45 ? 120 : 12));
    expect(run.steps.map(([, t]) => t)).toEqual(["low", "medium"]); expect(reached(run, "medium")).toBeLessThan(110);
  });
  it("and just as soon after the second spell, half an hour later", () => {
    const run = play(2400, 60, "high", (s, tier) => (s < 45 || (s > 1800 && s < 1845) ? 60 : tier === "high" ? 8 : 5));
    expect(reached(run, "high")).toBeGreaterThan(1845); expect(reached(run, "high")).toBeLessThan(1940);
  });
});

describe("a tier that is too much", () => {
  it("is tried less and less often when it fails at once", () => {
    const tries = play(1800, 60, "high", (_, tier) => (tier === "high" ? 60 : 6)).steps.filter(([, t]) => t === "high").map(([s]) => s);
    expect(tries.length).toBeGreaterThan(1); expect(tries.length).toBeLessThanOrEqual(6);
    for (let i = 2; i < tries.length; i++) expect(tries[i] - tries[i - 1]).toBeGreaterThan((tries[i - 1] - tries[i - 2]) * 1.4);
  });
  it("and also when it takes a while to fail, as on a device that gets warm", () => {
    let since = 0, was: Tier = "high";
    const tries = play(3600, 60, "high", (s, tier) => { if (tier !== was) { was = tier; since = s; } return tier === "high" && s - since > 40 ? 60 : 6; }).steps.filter(([, t]) => t === "high");
    expect(tries.length).toBeGreaterThan(1); expect(tries.length).toBeLessThanOrEqual(8);
  });
});
