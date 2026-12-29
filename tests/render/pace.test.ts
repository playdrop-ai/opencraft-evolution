/** Which quality a device ends up with, on every kind of screen. Real pacer and real controller, modelled screen and graphics card. */
import { describe, expect, it } from "vitest";
import type { Tier } from "../../src/contract";
import { DynamicResolution, FramePacer, TierKeeper, profileFor } from "../../src/render/core/quality";

interface Run { scale: number; tier: Tier; lowest: number; tiers: Tier[]; fps: number; changes: number; /** Rate over the last five seconds. */ atEnd: number; /** Second of the first lower tier. */ gaveWay: number }
/** What a picture costs at full resolution, by second and tier. Half of it goes with the number of pixels. */
type Cost = (second: number, tier: Tier) => number;

function play(hz: number, seconds: number, cost: Cost, { cap = 60, top = "high" as Tier, clock = true, jitter = 0 } = {}): Run {
  const pacer = new FramePacer(cap), scaler = new DynamicResolution(0.7, 1000 / cap), keeper = new TierKeeper();
  const run: Run = { scale: 1, tier: top, lowest: 1, tiers: [top], fps: 0, changes: 0, atEnd: 0, gaveWay: Infinity };
  let last = 0, pictures = 0, noise = 1;
  let under: number[] = [];                                  // when each picture that is under way will be done
  for (let i = 1; i < hz * seconds; i++) {
    noise = (noise * 48271) % 2147483647;
    const now = (i * 1000) / hz + jitter * (noise / 2147483647 - 0.5);
    under = under.filter((done) => done > now);
    if (under.length > 1) continue;                          // the browser waits with its next call
    if (!pacer.due(now)) continue;
    const ms = cost(now / 1000, run.tier) * (0.5 + 0.5 * scaler.scale ** 2), done = Math.max(now, ...under) + ms;
    under.push(done);
    if (last) {
      if (scaler.sample(now - last, pacer.tick)) run.changes++;
      const tier = keeper.next(run.tier, top, scaler, now - last);
      if (tier) { run.tier = tier; run.tiers.push(tier); run.gaveWay = Math.min(run.gaveWay, now / 1000); }
    }
    if (++pictures % 10 === 0 && clock) scaler.spent(done - now);
    if (now > (seconds - 5) * 1000) run.atEnd += 1 / 5;
    last = now; run.lowest = Math.min(run.lowest, scaler.scale);
  }
  return { ...run, scale: scaler.scale, fps: pictures / seconds };
}

describe("a fast device keeps its quality", () => {
  for (const hz of [60, 72, 75, 85, 90, 100, 120, 144, 165, 240]) {
    it(`on a screen of ${hz} Hz, for the caps of desktop and phone`, () => {
      for (const cap of [60, 30]) for (const clock of [true, false]) {
        const run = play(hz, 120, () => 5, { cap, clock, jitter: 0.6 });
        expect(run, `cap ${cap}, clock ${clock}`).toMatchObject({ lowest: 1, scale: 1, tiers: ["high"] });
        expect(run.fps).toBeGreaterThan(cap * 0.97);
      }
    });
  }
  for (const hz of [24, 30, 48, 50]) {
    it(`in a browser that only draws ${hz} times a second, as some do to save power`, () => {
      expect(play(hz, 120, () => 5, { jitter: 0.6 })).toMatchObject({ lowest: 1, tiers: ["high"] });
      expect(play(hz, 120, () => 9, { cap: 30, jitter: 0.6 })).toMatchObject({ lowest: 1, tiers: ["high"] });
    });
  }
});

describe("a slow device is noticed", () => {
  for (const hz of [60, 75, 90, 120, 144]) {
    it(`on a screen of ${hz} Hz: first fewer pixels, then a lower tier`, () => {
      const pixels = play(hz, 20, () => 21);
      expect(pixels.lowest).toBeLessThan(1);
      expect(pixels.tiers).toEqual(["high"]);
      const heavy = play(hz, 20, (_, tier) => (tier === "high" ? 40 : 12));
      expect(heavy.tiers.slice(0, 2)).toEqual(["high", "medium"]);
      expect(heavy.gaveWay).toBeLessThan(12);
      expect(heavy.atEnd).toBeGreaterThan(58);
    });
  }
  it("recovers a few missed frames under sustained load with a small step", () => {
    const near = play(60, 24, () => 18);
    expect(near.atEnd).toBeGreaterThan(59);
    expect(near.lowest).toBeGreaterThanOrEqual(0.85);
    expect(near.changes).toBeLessThanOrEqual(3);
    expect(near.tiers).toEqual(["high"]);
  });

  it.each([60, 30])("waits for three consecutive busy windows just below %i fps", (cap) => {
    const ms = 1000 / cap, r = new DynamicResolution(0.7, ms);
    const fill = (cost: number, rate: number, count: number) => {
      for (let i = 0; i < count; i++) { r.spent(ms * cost); r.sample(ms * rate); }
    };
    fill(0.84, 1.08, 6 * 45);                       // the browser is slow and the card has room
    fill(1.04, 1.08, 2 * 45);
    fill(1.04, 1, 45);                              // a good window breaks the run
    fill(1.04, 1.08, 2 * 45);
    r.settle();                                     // or a new scene
    fill(1.04, 1.08, 3 * 45 - 1);
    expect(r.scale).toBe(1);
    fill(1.04, 1.08, 1);
    expect(r.scale).toBe(0.95);
    expect(r.starved).toBe(0);
    fill(0.6, 1, 12 * 60);
    expect(r.scale).toBe(1);
  });

  it("does not guess about a small slowdown without a graphics clock", () => {
    const r = new DynamicResolution(0.7, 1000 / 60);
    for (let i = 0; i < 500; i++) r.sample(18);
    expect(r.scale).toBe(1);
  });

  it("on a phone, too", () => {
    expect(play(60, 40, (_, tier) => (tier === "medium" ? 75 : 20), { cap: 30, top: "medium" }).tiers.slice(0, 2)).toEqual(["medium", "low"]);
  });
  it("also when nobody can say how long a picture takes", () => {
    expect(play(60, 20, (_, tier) => (tier === "high" ? 40 : 12), { clock: false }).tiers).toEqual(["high", "medium"]);
  });
});

describe("quality comes back", () => {
  it("after a slow spell: resolution within a minute, the tier within three", () => {
    const spell: Cost = (s, tier) => (s < 15 ? 45 : tier === "high" ? 7 : 5);
    const soon = play(60, 75, spell), later = play(60, 200, spell);
    expect(soon.lowest).toBe(0.7);
    expect(soon.scale).toBe(1);
    expect(later.tier).toBe("high");
    expect(later.scale).toBe(1);
  });
  it("but never above the tier the device started with", () => {
    expect(play(120, 400, () => 2, { top: "medium" }).tiers).toEqual(["medium"]);
  });
  it("and not without proof that there is time to spare", () => {
    const spell: Cost = (s) => (s < 15 ? 45 : 5);
    expect(play(60, 400, spell, { clock: false }).tiers.filter((t) => t === "high")).toHaveLength(1);
    expect(play(60, 400, (s, tier) => (tier === "high" ? 30 : s < 15 ? 45 : 14)).tiers.filter((t) => t === "high")).toHaveLength(1);
  });
  it("and a tier that is too much is tried less and less often", () => {
    // Medium leaves half the time free, high does not fit: the worst case for going back and forth.
    const run = play(60, 1800, (_, tier) => (tier === "high" ? 40 : 8));
    expect(run.tier).toBe("medium");
    expect(run.tiers.filter((t) => t === "high").length).toBeLessThanOrEqual(6);
    expect(run.fps).toBeGreaterThan(58);
  });
});

it("one hitch in a while is not a slow device", () => {
  const r = new DynamicResolution(0.7, 1000 / 60);
  for (let i = 0; i < 6000; i++) { r.spent(6); r.sample(i % 45 === 7 ? 120 : 1000 / 60); }
  expect(r.scale).toBe(1);
});

it("the pacer finds the refresh of the screen, also when pictures are late", () => {
  for (const hz of [48, 60, 90, 144]) {
    const pacer = new FramePacer(60);
    for (let i = 0, t = 0; i < 400; i++) pacer.due((t += (1000 / hz) * (i % 3 ? 1 : 2)));
    expect(pacer.tick).toBeCloseTo(1000 / hz, 1);
  }
});

it("phones draw land and sun map only as far as 350k triangles go", () => {
  // Measured in play with tier, view and radius of the sun map, looking all four ways in the densest woods of seed 7:
  // 96/36 up to 436k, 80/28 up to 385k, 72/24 up to 342k in Pixel, Voxel and Toon.
  for (const tier of ["low", "medium", "high"] as const) {
    const q = profileFor(tier, true);
    expect(q.viewDistance).toBeLessThanOrEqual(72);
    expect(q.shadowDistance).toBeLessThanOrEqual(24);
  }
  expect(profileFor("medium", true).viewDistance).toBeLessThan(profileFor("high", true).viewDistance);
});
