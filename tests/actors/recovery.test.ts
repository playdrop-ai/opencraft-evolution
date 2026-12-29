import { expect, it } from "vitest";
import { Mover } from "../../src/actors/people/motion";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves();

it.each([30, 60, 120])("does not turn a second shove into a backward stride or resume in one frame at %i fps", async fps => {
  const dt = 1 / fps;
  for (const kind of ["zombie", "skeleton"] as const) for (const level of [1, 3, 4, 5]) {
    const m = new Mover(kit, await modelFor(kind, level), kind, 3);
    const base = { kind, yaw: 0 };
    m.step(someone("walk", { ...base, vz: -2.7 }), 1);
    for (let f = 0; f < fps / 2; f++) m.step(someone("walk", { ...base, vz: -2.7 }), dt);
    let phase = m.animator.stridePhase, weight = m.animator.strideWeight, back = 0, rise = 0;
    for (const drag of [28, 14]) {
      for (let f = 0; f < fps * .68; f++) {
        const t = f * dt;
        m.step(someone("walk", { ...base, vz: Math.max(-2.7, 4.4 - drag * t), hurt: Math.max(0, 1 - 3 * t) }), dt);
        const p = m.animator.stridePhase, w = m.animator.strideWeight;
        back = Math.min(back, ((p - phase + 1.5) % 1) - .5);
        rise = Math.max(rise, w - weight);
        phase = p; weight = w;
      }
      expect(weight).toBeGreaterThan(.95);
    }
    expect(rise, "stride resumes over several frames at level " + level).toBeLessThan(.35 * 60 / fps);
    expect(back, "feet stay planted during knockback at level " + level).toBeGreaterThan(-1e-6);
  }
});

it.each([30, 60, 120])("settles both legs on releasing a sprint at %i fps", async fps => {
  const dt = 1 / fps;
  for (const level of [3, 4, 5]) {
    const m = new Mover(kit, await modelFor("player", level), null, 1);
    for (const run of [.45, .69, .92]) {
      for (let f = 0; f < fps * run; f++) m.step(someone("run", { vz: 5.6 }), dt);
      let weight = m.animator.strideWeight, drop = 0;
      for (let f = 1; f <= fps * .35; f++) {
        const vz = Math.max(0, 5.6 - 44 * f * dt);
        m.step(someone(vz ? "walk" : "idle", { vz }), dt);
        drop = Math.max(drop, weight - m.animator.strideWeight);
        weight = m.animator.strideWeight;
      }
      expect(drop, "foot plant at level " + level).toBeLessThan(.35 * 60 / fps);
      expect(weight).toBe(0);
    }
  }
});

it("keeps the final step of a backpedal facing backward while starting a strike", async () => {
  const m = new Mover(kit, await modelFor("player", 5), null, 1);
  for (let f = 0; f < 24; f++) m.step(someone("walk", { vz: -2 }), 1 / 60);
  const before = m.animator.stridePhase;
  m.step(someone("strike", { held: "iron_sword", actionTime: 0 }), 1 / 60);
  expect(m.animator.strideWeight).toBeGreaterThan(.6);
  expect(((m.animator.stridePhase - before + 1.5) % 1) - .5).toBeLessThan(0);
});
