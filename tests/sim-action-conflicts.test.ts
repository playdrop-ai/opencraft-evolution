/** Regression probes. Reuses the game's own simulation fixtures. */
import { expect, it } from "vitest";
import { DAY_TICKS, SLOT } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { NO_INPUT } from "../src/sim";
import { harm } from "../src/sim/vitals";
import { V_HEAD } from "../src/sim/variants";
import { FLOOR, FakeWorld, aimAt, give, newSim, order, quietSim, run, seconds } from "./sim-fake-world";
import { DynamicResolution, TierKeeper } from "../src/render/core/quality";

for (const holding of ["bow", "shield"] as const)
  for (const torch of [false, true]) {
    it("can keep using a " + holding + (torch ? " with" : " without") + " an offhand torch", () => {
      const sim = quietSim();
      give(sim, 0, holding);
      give(sim, 1, "arrow", 3);
      if (torch) give(sim, SLOT.offhand, "torch", 3);
      const at = aimAt(sim, 0.5, FLOOR + 1, -1.5);
      run(sim, 1, at);
      run(sim, 30, { ...at, secondary: true });
      const p = sim.player;
      expect(holding === "bow" ? p.draw : p.guard).toBeGreaterThan(0);
      if (torch) expect(p.slots[SLOT.offhand]?.count).toBe(3);
    });
  }
for (const close of [false, true]) {
  it("finishes a meal " + (close ? "after closing the pack" : "with no close action"), () => {
    const sim = quietSim(),
      p = sim.player;
    give(sim, 1, "cooked_beef", 2);
    p.food = 6;
    p.lasting = 0;
    order(sim, { type: "eat", slot: 1 });
    run(sim, 30);
    expect(p.meal).toBeTruthy();
    if (close) order(sim, { type: "closeContainer" });
    run(sim, seconds(2));
    expect(p.food).toBe(14);
  });
}
for (const height of [3, 2]) {
  it("wakes safely after injury under a ceiling " + height + " blocks high", () => {
    const w = new FakeWorld(),
      sim = newSim(w),
      p = sim.player,
      y = FLOOR + 1;
    for (let x = -3; x <= 3; x++)
      for (let z = -3; z <= 3; z++)
        for (let j = 0; j < height + 1; j++)
          w.put(x, y + j, z, j >= height || Math.max(Math.abs(x), Math.abs(z)) === 3 ? "stone" : "air");
    w.put(1, y, 0, "bed", 0);
    w.put(2, y, 0, "bed", V_HEAD);
    sim.setBlock(1, y, 1, BLOCK.torch, 1);
    sim.dayTick = DAY_TICKS * 0.6;
    sim.step(NO_INPUT, [{ type: "rest" }]);
    expect(p.rest).toBeGreaterThan(0);
    run(sim, 10);
    p.shield = 0;
    const before = p.health;
    harm(sim, p, 1);
    const after = p.health;
    expect(p.rest).toBe(0);
    run(sim, 120);
    expect(p.health).toBeGreaterThanOrEqual(after);
  });
}

for (const ms of [200, 300]) {
  it("reduces graphics load through sustained " + ms + "ms frames", () => {
    const resolution = new DynamicResolution(0.7, 1000 / 60);
    const keeper = new TierKeeper();
    let first = 0,
      tier: "low" | "medium" | "high" = "high";
    for (let i = 1; i <= 500; i++) {
      resolution.sample(ms);
      const next = keeper.next(tier, "high", resolution, ms);
      if (next) {
        tier = next;
        if (!first) first = i;
      }
    }
    expect(resolution.scale).toBeLessThan(1);
    expect(tier).not.toBe("high");
    expect(first * ms).toBeLessThan(12_000);
  });
}
