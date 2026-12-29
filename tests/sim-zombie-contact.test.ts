/** A zombie's blow: the arms go up first, and whoever is still before it when they come down is hurt. */
import { describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { MOST, makeState, type PlayerInput, type SimEvent } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { ZOMBIE_WINDUP } from "../src/contract";
import { holds, type Creature } from "../src/sim/creatures/brain";
import type { Sim } from "../src/sim";
import { Land } from "../server/land";
import { loadMember, type Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { Pictures } from "../server/pictures";
import { decodePicture, encodePicture, selfOf } from "../src/net/picture";
import { FLOOR, FakeWorld, give, quietSim, run, seconds } from "./sim-fake-world";

const { harm, pause } = CREATURES.zombie, LANDS = seconds(ZOMBIE_WINDUP);
function meet(z = -1, w = new FakeWorld()) {
  const sim = quietSim(w), p = sim.player; sim.dayTick = 14000; p.shield = 0; sim.drain();
  const c = sim.addCreature("zombie", 0.5, FLOOR + 1, z); Object.assign(c, { ground: true, angry: 5, yaw: Math.PI, pyaw: Math.PI });
  return { w, sim, c, p };
}
const flat = (c: Creature, sim: Sim): number => Math.hypot(c.x - sim.player.x, c.z - sim.player.z);
/** Goes on until its arms go up. */
function winds(sim: Sim, c: Creature, most = 300): void { for (let i = 0; i < most && c.action !== "strike"; i++) run(sim, 1); expect(c.action).toBe("strike"); }
const hurts = (sim: Sim): SimEvent[] => sim.drain().filter((e) => e.type === "hurt");

describe("a zombie's blow", () => {
  it("shows for a moment before it hurts, and hurts from close by with the arms down", () => {
    const { sim, c, p } = meet(-4); winds(sim, c);
    const began = c.actionTick; let last = p.z;
    while (p.health === MOST.health && sim.tick < began + 60) { last = p.z; run(sim, 1); }
    expect(sim.tick - began).toBe(LANDS); expect(c.action).toBe("strike"); expect(c.actionTick).toBe(began);
    expect(p.health).toBe(MOST.health - harm); expect(Math.abs(c.z - last)).toBeLessThan(holds("zombie") - 0.1); expect(Math.abs(c.z - last)).toBeGreaterThan(holds("zombie") - 0.25);
    expect(hurts(sim)).toHaveLength(1);
    // It stays with the blow until that has been seen, and goes after them again.
    run(sim, 9); expect(c.action).toBe("strike"); run(sim, 9); expect(c.action).not.toBe("strike");
  });
  it("comes as often as it ever did", () => {
    const { sim, c, p } = meet(); const at: number[] = [];
    for (let i = 0; i < seconds(8); i++) { p.x = 0.5; p.z = 0.5; p.vx = p.vz = 0; run(sim, 1); if (p.hurt === 1) at.push(sim.tick); p.health = MOST.health; }
    expect(at.length).toBeGreaterThanOrEqual(7); at.slice(1).forEach((t, i) => { expect(t - at[i]).toBeGreaterThanOrEqual(seconds(pause)); expect(t - at[i]).toBeLessThanOrEqual(seconds(pause) + 6); }); expect(c.angry).toBeGreaterThan(0);
  });
  it("comes as often from a corner, where bodies push each other further apart", () => {
    const { sim, c, p } = meet(); c.x = 1.6; c.z = -0.6; let blows = 0;
    for (let i = 0; i < seconds(6); i++) { p.x = 0.5; p.z = 0.5; p.vx = p.vz = 0; run(sim, 1); if (p.hurt === 1) blows++; p.health = MOST.health; } expect(blows).toBeGreaterThanOrEqual(5);
  });
  it.each([["back", { moveZ: -1 }], ["aside", { moveX: 1 }]] as const)("misses whoever steps %s in time", (_way, input) => {
    const { sim, c, p } = meet(-2.5); p.yaw = 0; winds(sim, c); run(sim, LANDS + 6, input);
    expect(p.health).toBe(MOST.health); expect(hurts(sim)).toEqual([]);
  });
  it("does not hurt through a wall that came between, nor begins before one", () => {
    const { w, sim, c, p } = meet(-1.2); winds(sim, c); for (let y = 1; y < 4; y++) w.fill(-2, FLOOR + y, -1, 2, FLOOR + y, -1, "stone");
    c.z = -1.35; p.z = 0.31; run(sim, LANDS + 3); expect(p.health).toBe(MOST.health);
    c.mood = "idle"; c.cool = 0; let tried = false; for (let i = 0; i < 60; i++) { c.x = 0.5; c.z = -1.31; c.angry = 5; p.x = 0.5; p.z = 0.31; sim.step(); tried ||= c.mood === "maul"; }
    expect(tried).toBe(false); expect(p.health).toBe(MOST.health);
  });
  it("is stopped by a shield that goes up while the arms are up, and by a blade that throws it back", () => {
    const block = meet(-2.5); block.p.yaw = 0; give(block.sim, 0, "shield"); winds(block.sim, block.c); run(block.sim, LANDS + 6, { secondary: true });
    expect(block.p.health).toBe(MOST.health); expect(block.p.slots[0]?.wear).toBeGreaterThan(0);
    const cut = meet(-2.5); winds(cut.sim, cut.c); run(cut.sim, 6); cut.sim.strike(cut.c, 4, cut.p.x, cut.p.z, false, cut.p.id, { x: cut.c.x, y: cut.c.y + 1, z: cut.c.z }); run(cut.sim, LANDS);
    expect(cut.p.health).toBe(MOST.health);
  });
  it("lands in the middle of a maker's own stroke without taking that off the screen", () => {
    const { sim, c, p } = meet(-1); p.yaw = 0; give(sim, 0, "iron_sword"); winds(sim, c); run(sim, LANDS - 3); run(sim, 1, { primary: true, pitch: -0.18 }); const health = c.health; run(sim, 2);
    expect(p.health).toBe(MOST.health - harm); expect(p.hurt).toBeGreaterThan(0.9); expect(p.action).toBe("strike"); run(sim, 5); expect(p.action).toBe("strike"); expect(c.health).toBeLessThan(health);
  });
  it("goes on from a save in the middle of it, and an old save in which it had just struck does no harm", () => {
    const { sim, c, p } = meet(); winds(sim, c); run(sim, 6); Object.assign(c, JSON.parse(JSON.stringify(c))); run(sim, LANDS - 7); expect(p.health).toBe(MOST.health); run(sim, 4); expect(p.health).toBe(MOST.health - harm);
    const old = meet(); Object.assign(old.c, { mood: "idle", clock: -3, cool: 0.95, action: "strike" }); run(old.sim, 30); expect(old.p.health).toBe(MOST.health); expect(old.c.action).not.toBe("strike");
  });
  it("is the same blow on every machine that plays the same ticks", () => {
    const play = (): string => { const { sim, c, p } = meet(-6); run(sim, seconds(5)); return JSON.stringify([c, p.x, p.z, p.health]); }; expect(play()).toBe(play());
  });
  it("hurts one maker once in a shared world, at the same moment, and nobody who stepped aside or stands further off", () => {
    const F = 90, still: PlayerInput = { tick: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false };
    for (const dodges of [false, true]) {
      const sim = new SharedSim(new Land(42), "journey"); sim.lively = false; sim.dayTick = 14000;
      const all: Member[] = [100, 103].map((x, i) => {
        const m = loadMember(i, String(i + 1), `M${i}`, { x: x + 0.5, y: F + 1, z: 0.5 }, null); m.present = true; sim.members.add(m); sim.land.ground(x, 0); m.maker.shield = 0;
        for (let a = -12; a <= 12; a++) for (let z = -12; z <= 12; z++) sim.land.setBlock(x + a, F, z, makeState(BLOCK.stone_bricks)); return m;
      });
      const [ann, bo] = all, c = sim.addCreature("zombie", 100.5, F + 1, -2.5); Object.assign(c, { ground: true, angry: 5, yaw: Math.PI, pyaw: Math.PI });
      let began = -1; const at: number[] = [], whom: unknown[] = [];
      for (let n = 0; n < 40 && (began < 0 || sim.tick < began + 40); n++) {
        for (const m of all) for (let i = 0; i < 3; i++) sim.play(m, dodges && m === ann && began >= 0 ? { ...still, moveX: -1 } : still, [], i, 0);
        const told = sim.told.length; sim.advance(); if (began < 0 && c.action === "strike") began = c.actionTick;
        for (const { event } of sim.told.slice(told)) if (event.type === "hurt") { at.push(sim.tick - began); whom.push(event.target); }
      }
      expect(began).toBeGreaterThan(0); expect(whom).toEqual(dodges ? [] : [ann.id]); expect(at).toEqual(dodges ? [] : [LANDS]); expect(bo.maker.health).toBe(MOST.health);
    }
  });
  describe("with two makers about", () => {
    const F = 90, still: PlayerInput = { tick: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false };
    /** Ann stands before the zombie, Bo three steps to the side. `then` runs before every step of the room, with the ticks since the arms went up. */
    function duel(steps: number, then: (since: number, all: { sim: SharedSim; ann: Member; bo: Member; c: Creature }) => void) {
      const sim = new SharedSim(new Land(42), "journey"); sim.lively = false; sim.dayTick = 14000;
      const [ann, bo] = [100, 103].map((x, i) => {
        const m = loadMember(i, String(i + 1), `M${i}`, { x: x + 0.5, y: F + 1, z: 0.5 }, null); m.present = true; sim.members.add(m); sim.land.ground(x, 0); m.maker.shield = 0;
        for (let a = -12; a <= 12; a++) for (let z = -12; z <= 12; z++) sim.land.setBlock(x + a, F, z, makeState(BLOCK.stone_bricks)); return m;
      });
      const c = sim.addCreature("zombie", 100.5, F + 1, -2.5); Object.assign(c, { ground: true, angry: 5, yaw: Math.PI, pyaw: Math.PI });
      const hurt: { at: number; whom: number }[] = [], locked = () => sim.strikeTarget(c); let began = -1;
      for (let n = 0; n < steps; n++) {
        if (began >= 0) then(sim.tick - began, { sim, ann, bo, c });
        for (const m of sim.present()) for (let i = 0; i < 3; i++) sim.play(m, still, [], i, 0);
        const told = sim.told.length; sim.advance(); if (began < 0 && c.action === "strike") { began = c.actionTick; expect(locked()).toBe(ann.id); }
        for (const { event } of sim.told.slice(told)) if (event.type === "hurt") hurt.push({ at: sim.tick - began, whom: event.target });
        if (c.mood !== "maul" && c.mood !== "spent") expect(locked()).toBeUndefined();
      }
      expect(began).toBeGreaterThan(0);
      return { ann, bo, c, hurt };
    }
    const off = (c: Creature, m: Member): number => Math.hypot(m.maker.x - c.x, m.maker.z - c.z);

    it("tells both guests who is being attacked even when the other is nearer", () => {
      let checked = 0;
      duel(30, (since, { sim, ann, bo, c }) => {
        if (since !== 3) return;
        Object.assign(bo.maker, { x: c.x, z: c.z - 0.7 });
        expect(off(c, bo)).toBeLessThan(off(c, ann));
        const pictures = new Pictures();
        pictures.refresh(sim);
        for (const m of [ann, bo]) {
          const news = pictures.news(new Map(), m.id, m.maker);
          const { things } = decodePicture(encodePicture({ ...news, tick: sim.tick, dayTick: sim.dayTick, days: sim.days, self: selfOf(m.maker, 1, 0, null) }));
          expect(things.find(t => t.id === c.id)?.strikeTarget).toBe(ann.id);
          expect(things.find(t => t.kind === "maker")?.strikeTarget).toBeUndefined();
          checked++;
        }
      });
      expect(checked).toBe(2);
    });

    it("lands on whom it began at, though the other steps in behind it at the last moment, and only the next one is for them", () => {
      let nearer = false;
      const { ann, bo, hurt } = duel(70, (since, { ann, bo, c }) => { if (since === LANDS - 3) { Object.assign(bo.maker, { x: c.x, z: c.z - 0.7, vx: 0, vz: 0 }); nearer = off(c, bo) < off(c, ann) - 0.2; } });
      expect(nearer).toBe(true); expect(hurt[0]).toEqual({ at: LANDS, whom: ann.id }); expect(hurt[1]?.whom).toBe(bo.id); expect(hurt[1].at).toBeGreaterThanOrEqual(LANDS + seconds(pause));
    });
    it.each(["leaves", "is away", "faints"] as const)("lets go of somebody who %s in the middle of it, and turns to who is left", (how) => {
      const { ann, bo, hurt } = duel(120, (since, { sim, ann }) => {
        if (since !== 6) return;
        if (how === "leaves") sim.members.delete(ann); else if (how === "is away") { ann.present = false; ann.maker.shield = 60; } else Object.assign(ann.maker, { shield: 600, x: 140.5, z: 0.5 });
      });
      expect(hurt.length).toBeGreaterThan(0); for (const h of hurt) expect(h.whom).toBe(bo.id); expect(ann.maker.health).toBe(MOST.health);
    });
  });
  it("keeps its distance otherwise", () => {
    const { sim, c, p } = meet(-6); let near = 9; for (let i = 0; i < seconds(8); i++) { run(sim, 1); p.health = MOST.health; near = Math.min(near, flat(c, sim)); } expect(near).toBeGreaterThan(holds("zombie") - 0.25);
  });
});
