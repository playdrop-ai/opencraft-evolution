/** The simulation on the real generator: proves the port fits and that the first minutes work. */
import { describe, expect, it } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { NO_INPUT, Sim, isDimmed, type WorldPort } from "../src/sim";
import { setDimmed } from "../src/sim/variants";
import { World } from "../src/world";

function start(seed: number): { w: World; sim: Sim } {
  const w = new World(seed), port: WorldPort = w; w.load(0, 0, 3);
  return { w, sim: new Sim({ world: port, spawn: w.spawn, waylamps: w.waylamps }) };
}
function walk(w: World, sim: Sim, ticks: number, from = 0): void {
  for (let i = from; i < from + ticks; i++) {
    if (i % 60 === 0) w.load(sim.player.x, sim.player.z, 3);
    sim.step({ ...NO_INPUT, moveZ: 1, yaw: Math.floor(i / 400) * 1.3, pitch: -0.7, sprint: i % 500 < 200, jump: i % 45 < 3, primary: i % 300 > 180 });
  }
}
describe("on the real world", () => {
  it("spawns on firm ground and gives the same result twice, also across a save", () => {
    const a = start(42), b = start(42); for (let i = 0; i < 30; i++) a.sim.step(), b.sim.step();
    expect(a.sim.player.ground).toBe(true); expect(a.sim.player.health).toBe(20); expect(a.sim.view(1).region).not.toBe("");
    walk(a.w, a.sim, 1500); walk(b.w, b.sim, 1500); expect(a.sim.hash()).toBe(b.sim.hash()); expect(a.w.hash()).toBe(b.w.hash());
    // The copy holds the same land in memory. Creatures at the edge of what is loaded stop there, so with less land around
    // them two games drift apart, and always have (3 of 12 seeds when it was measured).
    const c = start(42); c.w.importEdits(a.w.exportEditsText()); for (const k of a.w.store.map.values()) c.w.loadChunk(k.cx, k.cz); c.sim.restore(JSON.parse(JSON.stringify(a.sim.snapshot())));
    walk(a.w, a.sim, 900, 1500); walk(c.w, c.sim, 900, 1500); expect(c.sim.hash()).toBe(a.sim.hash()); expect(c.w.hash()).toBe(a.w.hash());
  });
  it("goes dark where a lamp is dimmed and lights up again when it is rekindled", () => {
    const { w, sim } = start(42), p = w.spawn, x = Math.floor(p.x) + 2, y = p.y + 1, z = Math.floor(p.z), lit = () => (w.light(x, y + 1, z) >> 8) & 15;
    sim.setBlock(x, y, z, BLOCK.lantern, 1); expect(lit()).toBeGreaterThan(10);
    sim.setBlock(x, y, z, setDimmed(BLOCK.lantern, true), 0); expect(lit()).toBe(0); sim.setBlock(x, y, z, BLOCK.lantern, 1); expect(lit()).toBeGreaterThan(10);
  });
  it("fits braziers on every generated plinth", () => {
    const { w } = start(7);
    for (const l of w.waylamps) {
      const sim = new Sim({ world: w, spawn: l.arrive, waylamps: w.waylamps }); w.load(l.x, l.z, 2); for (let i = 0; i < 6; i++) sim.step();
      const s = sim.waylamps[l.index]; expect(s.raised).toBe(true); expect([s.x, s.y, s.z]).toEqual([l.x, l.y, l.z]);
      for (const [x, y, z] of s.braziers) { expect(isDimmed(w.get(x, y, z))).toBe(true); expect(w.get(x, y, z) & 1023).toBe(BLOCK.brazier); expect(blockDef(w.get(x, y - 1, z)).solid).toBe(true); }
    }
  });
});
