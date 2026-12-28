import { describe, expect, it } from "vitest";
import { NO_INPUT as idle } from "../src/sim";
import { atan2, cos, sin } from "../src/sim/num";
import { MOVE } from "../src/sim/tuning";
import { FLOOR, FakeWorld, aimAt, give, newSim, quietSim, run } from "./sim-fake-world";

const GROUND = FLOOR + 1;
/** A wall across -Z, `thick` cells deep and `high` cells tall. */
function wall(w: FakeWorld, z: number, high: number, thick = 1, key = "stone"): void { w.fill(-4, GROUND, z - thick + 1, 4, GROUND + high - 1, z, key); }

describe("portable maths", () => {
  it("stays close to the built-in functions", () => {
    for (let a = -20; a < 20; a += 0.037) { expect(Math.abs(sin(a) - Math.sin(a))).toBeLessThan(1e-6); expect(Math.abs(cos(a) - Math.cos(a))).toBeLessThan(1e-6); }
    for (let i = 0; i < 400; i++) { const y = Math.sin(i * 1.7) * 9, x = Math.cos(i * 0.9) * 9; expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-6); }
  });
});

describe("on foot", () => {
  it("jumps a block and a quarter: over one, never over one and a half", () => {
    const sim = quietSim(); let peak = 0;
    for (let i = 0; i < 60; i++) { sim.step({ ...idle, jump: i === 0 }); peak = Math.max(peak, sim.player.y - GROUND); }
    expect(peak).toBeGreaterThan(1.2); expect(peak).toBeLessThan(1.26);
    expect(sim.player.ground).toBe(true); expect(sim.player.y).toBeCloseTo(GROUND, 6);
  });
  it("clears one block but not two", () => {
    for (const [high, passes] of [[1, true], [2, false]] as const) {
      const w = new FakeWorld(); wall(w, -4, high, 30);
      const sim = quietSim(w); run(sim, 240, { moveZ: 1, jump: true });
      expect(sim.player.y > GROUND + 0.9).toBe(passes);
      if (!passes) expect(sim.player.z).toBeGreaterThan(-3 + 0.29);
    }
  });
  it("climbs half steps and stairs without jumping, and walks down them glued to the ground", () => {
    const w = new FakeWorld();
    w.fill(-1, GROUND, -2, 1, GROUND, -2, "oak_slab"); w.fill(-1, GROUND, -8, 1, GROUND, -3, "stone"); w.fill(-1, GROUND + 1, -8, 1, GROUND + 1, -5, "stone");
    for (let x = -1; x <= 1; x++) w.put(x, GROUND + 1, -4, "oak_stairs", 3);
    const sim = quietSim(w);
    run(sim, 90, { moveZ: 1 });
    expect(sim.player.y).toBeCloseTo(GROUND + 2, 5); expect(sim.player.z).toBeLessThan(-5);
    let air = 0;
    for (let i = 0; i < 90; i++) { sim.step({ ...idle, moveZ: -1 }); if (!sim.player.ground) air++; }
    expect(sim.player.y).toBeCloseTo(GROUND, 5); expect(air).toBe(0);
  });
  it("never tunnels, at any speed", () => {
    for (const speed of [8, 40, 200, 900, 6000]) {
      const w = new FakeWorld(); wall(w, -6, 5);
      const sim = quietSim(w);
      for (let i = 0; i < 30; i++) { sim.player.vz = -speed; sim.player.vx = 0; sim.step(idle); }
      expect(sim.player.z, `speed ${speed}`).toBeGreaterThan(-5);
      const down = quietSim(new FakeWorld(), "workshop");
      Object.assign(down.player, { y: GROUND + 30, vy: -speed, ground: false }); run(down, 200);
      expect(down.player.y).toBeCloseTo(GROUND, 5);
    }
  });
  it("walks 4.3 metres a second, runs 5.6 and sneaks 1.3", () => {
    for (const [input, speed] of [[{}, MOVE.walk], [{ sprint: true }, MOVE.sprint], [{ crouch: true }, MOVE.crouch]] as const) {
      const sim = quietSim(); run(sim, 60, { moveZ: 1, ...input }); const from = sim.player.z; run(sim, 120, { moveZ: 1, ...input });
      expect((from - sim.player.z) / 2).toBeCloseTo(speed, 1);
    }
  });
  it("gives a jump out of a run a push: about seven metres a second over a row of them, and none to a walker's", () => {
    const pace = (more: object): number => { const sim = quietSim(); run(sim, 60, { moveZ: 1, jump: true, ...more }); const from = sim.player.z; run(sim, 390, { moveZ: 1, jump: true, ...more }); return (from - sim.player.z) / 6.5; };
    expect(pace({ sprint: true })).toBeGreaterThan(6.7); expect(pace({ sprint: true })).toBeLessThan(7.4); expect(pace({})).toBeCloseTo(MOVE.walk, 1);
    // Back on the ground one runs as fast as ever, and nobody ever goes faster than the push.
    const sim = quietSim(); let most = 0; for (let i = 0; i < 300; i++) { sim.step({ ...idle, moveZ: 1, sprint: true, jump: i < 200 }); most = Math.max(most, Math.hypot(sim.player.vx, sim.player.vz)); }
    expect(most).toBeLessThanOrEqual(MOVE.leap + 1e-6); expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeCloseTo(MOVE.sprint, 3);
  });
  it("jumps a gap of four at a run with room to spare, of two at a walk, and never one of five", () => {
    /** Takes off `early` metres before the edge at z = 0. */
    const over = (gap: number, sprint: boolean, early: number): boolean => {
      const w = new FakeWorld(); w.fill(-3, FLOOR, -gap, 3, FLOOR, -1, "air"); const sim = quietSim(w); sim.player.z = 7;
      for (let i = 0; i < 400 && sim.player.z > -gap - 1 && sim.player.y > GROUND - 0.5; i++) sim.step({ ...idle, moveZ: 1, sprint, jump: sim.player.z < early });
      return sim.player.y > GROUND - 0.5;
    };
    for (const early of [0.3, 0, -0.15]) expect(over(4, true, early), `four, ${early} before the edge`).toBe(true);
    expect(over(5, true, -0.25)).toBe(false); expect(over(2, false, 0)).toBe(true); expect(over(4, false, -0.25)).toBe(false);
  });
  it("keeps a crouching maker on the ledge and lets a walking one fall", () => {
    for (const crouch of [true, false]) {
      const w = new FakeWorld(); w.fill(-1, GROUND + 3, -1, 1, GROUND + 3, 1, "stone");
      const sim = quietSim(w); sim.player.y = GROUND + 4; run(sim, 10, { crouch });
      run(sim, 300, { crouch, moveZ: 1, moveX: 0.4 });
      expect(sim.player.y > GROUND + 3.9).toBe(crouch);
    }
  });
  it("fits under a roof two blocks up, and stands up again only where there is room", () => {
    const w = new FakeWorld(); w.fill(-3, GROUND + 2, -9, 3, GROUND + 2, -2, "stone");
    const sim = quietSim(w); run(sim, 60, { moveZ: 1 }); expect(sim.player.z).toBeLessThan(-2.5); expect(sim.player.crouching).toBe(false);
  });
  it("climbs a ladder, holds on to it while sneaking, and hops off the top", () => {
    const w = new FakeWorld(); wall(w, -2, 5, 30);
    for (let y = 0; y < 5; y++) w.put(0, GROUND + y, -1, "ladder", 2);
    const hang = quietSim(w); run(hang, 60, { moveZ: 1, jump: true }); run(hang, 5, { crouch: true }); const at = hang.player.y; expect(at).toBeGreaterThan(GROUND + 1);
    run(hang, 120, { crouch: true }); expect(hang.player.y).toBeCloseTo(at, 1);
    const sim = quietSim(w); run(sim, 260, { moveZ: 1, jump: true });
    expect(sim.player.y).toBeGreaterThan(GROUND + 4.9);
  });
});

describe("in water, in lava and in the air", () => {
  const pool = (key: string) => { const w = new FakeWorld(); w.fill(-3, GROUND, -3, 3, GROUND + 11, 3, key); return w; };
  it("floats up in glowspring, sinks in water, and swims up with jump", () => {
    const s = quietSim(pool("glowspring")); run(s, 150); expect(s.player.y).toBeGreaterThan(GROUND + 9);
    const a = quietSim(pool("water")); a.player.y = GROUND + 6; run(a, 120); expect(a.player.y).toBeLessThan(GROUND + 4);
    const b = quietSim(pool("water")); run(b, 120, { jump: true }); expect(b.player.y).toBeGreaterThan(GROUND + 4);
  });
  it("swims slower than it walks, and lava is thicker still", () => {
    const way = (key: string) => { const w = new FakeWorld(); w.fill(-3, GROUND, -40, 3, GROUND + 3, 3, key); const s = quietSim(w, "workshop"); run(s, 120, { moveZ: 1 }); return -s.player.z; };
    expect(way("water")).toBeLessThan(MOVE.walk * 2 * 0.7); expect(way("lava")).toBeLessThan(way("water") * 0.6);
  });
  it("glides far with a glider and lands unhurt, half as steeply with a Storm Veil beside it; without one the same fall is a faint", () => {
    const drop = (...things: string[]) => { const s = quietSim(); Object.assign(s.player, { y: GROUND + 30, peak: GROUND + 30, ground: false, coyote: 0 }); things.forEach((t, i) => give(s, 12 + i, t)); run(s, 20); return s; };
    const far = (...things: string[]) => { const s = drop(...things); for (let i = 0; i < 2400 && !s.player.ground; i++) run(s, 1, { jump: true, moveZ: 1 }); expect([s.player.health, s.stats.faints]).toEqual([20, 0]); return -s.player.z; };
    const plain = far("glider"), slow = far("glider", "storm_veil");
    expect(plain).toBeGreaterThan(60); expect(slow).toBeGreaterThan(plain * 1.8);
    const hard = drop("storm_veil"); run(hard, 160, { jump: true, moveZ: 1 }); expect(hard.stats.faints).toBe(1);
  });
  it("reels a line in and pulls its maker along", () => {
    const w = new FakeWorld(); w.fill(0, GROUND, -9, 0, GROUND + 13, -9, "stone"); const sim = quietSim(w); give(sim, 0, "grapple");
    run(sim, 1, { ...aimAt(sim, 0.5, GROUND + 8, -8), secondary: true }); expect(sim.player.grapple).not.toBeNull();
    let top = 0; for (let i = 0; i < 90; i++) { run(sim, 1); top = Math.max(top, sim.player.y); } expect(top).toBeGreaterThan(GROUND + 5);
  });
  it("flies in Creative only, and comes down unhurt when it stops", () => {
    for (const mode of ["workshop", "journey"] as const) {
      const sim = quietSim(new FakeWorld(), mode); sim.step({ ...idle, flyToggle: true }); run(sim, 90, { jump: true });
      expect(sim.player.y > GROUND + 5).toBe(mode === "workshop");
      sim.step({ ...idle, flyToggle: true }); run(sim, 200); expect(sim.player.y).toBeCloseTo(GROUND, 5); expect(sim.player.health).toBe(20);
    }
  });
  it("waits for ground that has not loaded", () => {
    const w = new FakeWorld(); w.loaded = () => false;
    const sim = newSim(w); sim.player.y = 60; run(sim, 60, { moveZ: 1 }); expect(sim.player.y).toBe(60);
    w.loaded = (_x, z) => z > -5; run(sim, 400, { moveZ: 1 });
    expect(sim.player.z).toBeGreaterThan(-4);
  });
});
