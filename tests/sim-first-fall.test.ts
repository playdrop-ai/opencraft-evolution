/**
 * Whoever does what the goal says digs straight down through the lid and falls. Nobody presses jump here. Six worlds that no
 * other test uses, and none of them may cost a faint.
 */
import { describe, expect, it } from "vitest";
import { GOAL_TEXT } from "../src/content/story";
import { Sim, warmAir, type SimCue } from "../src/sim";
import { DEEP, deepLamp } from "../src/sim/ring";
import { World } from "../src/world";
import { press, run } from "./sim-fake-world";

function camp(seed: number): { w: World; sim: Sim } {
  const w = new World(seed); w.load(0, 0, 3);
  const sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
  run(sim, 6);
  for (const l of sim.waylamps) if (l.index < DEEP) { l.state = "lit"; l.raised = true; }
  run(sim, 6);
  sim.stats.made.diamond_pickaxe = 1; sim.stats.made.bow = 1; sim.stats.made.glow_arrow = 18; sim.stats.made.wayspark = 5;
  return { w, sim };
}

describe("the first way down", () => {
  for (const seed of [231, 233, 236, 317, 318, 319]) it(`straight through the lid of world ${seed}, without a jump, costs no faint`, () => {
    const { w, sim } = camp(seed), d = w.deep, p = sim.player, goals = new Set<string>(), cues: SimCue[] = [];
    p.x = d.x + 0.5; p.z = d.z + 0.5; p.y = p.peak = d.plate.y + 1; p.slots[0] = { item: "diamond_pickaxe", count: 1 }; p.slot = 0;
    // Two of these worlds have an old cave over the lid. That is an ordinary fall and may cost what such a fall costs.
    let fastest = 0, t = 0, over = p.health;
    for (; t < 60 * 90 && !(p.y < d.lid.low - 8 && (p.ground || p.liquid)); t++) {
      sim.creatures = [];
      sim.step(press({ pitch: -1.55, primary: p.y > d.lid.low, slot: 0 }));
      if (p.y < d.lid.low) fastest = Math.max(fastest, -p.vy); else over = p.health;
      goals.add(sim.hud().guide?.id ?? ""); cues.push(...sim.drainCues());
    }
    expect(p.y, "stands in the hall").toBeLessThan(d.y + 6); expect(goals).toContain("lid");
    expect(sim.stats.faints).toBe(0); expect(p.health).toBeGreaterThanOrEqual(over); expect(over).toBeGreaterThan(8); expect(fastest).toBeLessThan(12);
    expect(cues.some((c) => c.type === "warmAir")).toBe(true); expect(cues.filter((c) => c.type === "warmAir").length).toBeLessThan(5);
    // That the fall is no trap is on screen before it, and what to do down there after it.
    expect(GOAL_TEXT.lid.hint.en).toMatch(/warm air catches you/i); expect(GOAL_TEXT.lid.hint.fr).toMatch(/air chaud vous retient/i);
    run(sim, 30); expect(sim.hud().guide?.id).toBe("descend");
    const h = d.hammock, m = sim.hud().guide!.marker!; expect(Math.hypot(m.x - h.x - 0.5, m.z - h.z - 0.5)).toBeLessThan(0.1);
    p.home = { x: h.x + 0.5, y: h.y + 0.6, z: h.z + 0.5 }; run(sim, 30); expect(sim.hud().guide?.id).toBe("deep_lamp");
  }, 300_000);

  it("brakes somebody who drops into the open Well from the camp, and leaves the rest of the land as hard as it was", () => {
    const { w, sim } = camp(320), d = w.deep, p = sim.player;
    for (let y = d.lid.low; y <= d.plate.y; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.setBlock(d.x + x, y, d.z + z, 0, 0);
    p.x = d.x + 0.5; p.z = d.z + 0.5; p.y = p.peak = d.plate.y + 6; p.ground = false;
    let fastest = 0, last = 0; sim.drainCues();
    for (let t = 0; t < 60 * 20 && !(p.y < d.y + 6 && p.ground); t++) { sim.creatures = []; last = -p.vy; fastest = Math.max(fastest, last); sim.step(press({ pitch: -1 })); }
    expect(fastest).toBeGreaterThan(15); expect(last).toBeLessThan(8); expect(sim.stats.faints).toBe(0); expect(p.health).toBeGreaterThan(17);
    expect(sim.drainCues().filter((c) => c.type === "warmAir").length).toBe(1);
    expect(warmAir(sim, d.x + 0.5, d.lid.low, d.z + 0.5)).toBe(true); expect(warmAir(sim, d.x + 0.5, d.plate.y + 2, d.z + 0.5)).toBe(false); expect(warmAir(sim, d.x + 9, d.lid.low, d.z)).toBe(false);
    // Once the lamp burns the air reaches the camp.
    deepLamp(sim)!.state = "lit"; expect(warmAir(sim, d.x + 0.5, d.plate.y + 2, d.z + 0.5)).toBe(true);
    // Outside the Well a deep fall is still a deep fall.
    p.health = 20; p.shield = 0; p.x = 14.5; p.z = 14.5; p.y = p.peak = w.top(14, 14) + 14; p.vy = 0; p.ground = false; run(sim, 180); expect(p.health).toBeLessThan(14);
  }, 300_000);
});
