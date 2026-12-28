/** Raising animals, the young ones, and fields that somebody jumps on. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS, makeState, stateId, type CreatureKind } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { Sim } from "../src/sim";
import { boxOf, mostHealth, type Creature } from "../src/sim/creatures";
import { nourish } from "../src/sim/creatures/brood";
import { BROOD } from "../src/sim/tuning";
import { FAR, FLOOR, FakeWorld, aimAt, give, have, lying, quietSim, run, seconds } from "./sim-fake-world";

const NOON = Math.round(0.25 * DAY_TICKS), G = FLOOR + 1;
function pair(kind: CreatureKind, w = new FakeWorld()) {
  const sim = quietSim(w); sim.dayTick = NOON;
  const a = sim.addCreature(kind, -0.7, G, -1.6), b = sim.addCreature(kind, 1.7, G, -1.6);
  for (const c of [a, b]) { c.clock = 60; c.ground = true; if (CREATURES[kind].trust) { c.friend = true; c.owner = sim.whose(); c.health = mostHealth(c); } }
  return { w, sim, a, b };
}
/** One press at a creature with whatever is in the hand. */
function touch(sim: Sim, c: Creature): void { const at = () => aimAt(sim, c.x, c.y + boxOf(c).height * 0.6, c.z); run(sim, 1, at()); run(sim, 1, { ...at(), secondary: true }); run(sim, 6, at()); }
const FOOD: Partial<Record<CreatureKind, string>> = { cow: "wheat", sheep: "wheat", pig: "apple", chicken: "seeds", horse: "apple", wolf: "raw_beef" };
const young = (sim: Sim) => sim.creatures.filter((c) => c.young > 0);

describe("raising animals", () => {
  it("pigs take carrots too, but leave a roast for the cook", () => {
    const { sim, a, b } = pair("pig");
    give(sim, 0, "roast_carrot", 2); touch(sim, a); expect(a.fond).toBe(0);
    give(sim, 0, "carrot", 2); touch(sim, a); touch(sim, b);
    expect(have(sim, "carrot")).toBe(0);
    run(sim, seconds(6));
    expect(young(sim).map(c => c.kind)).toEqual(["pig"]);
  });
  it("two that were fed find each other, and a small one stands between them, of every kind that comes for food", () => {
    for (const kind of Object.keys(FOOD) as CreatureKind[]) {
      const { sim, a, b } = pair(kind); give(sim, 0, FOOD[kind]!, 5);
      touch(sim, a); expect([kind, sim.view(1).actors.find((o) => o.id === a.id)?.fond]).toEqual([kind, true]); touch(sim, b); expect([kind, have(sim, FOOD[kind]!)]).toEqual([kind, 3]);
      sim.drain(); run(sim, seconds(6)); const [n] = young(sim); expect([kind, young(sim).length]).toEqual([kind, 1]);
      expect(sim.drain().filter((e) => e.type === "born")).toHaveLength(1); expect(sim.stats.raised).toBe(1);
      expect(boxOf(n).height).toBeCloseTo(CREATURES[kind].height * BROOD.size); expect(sim.view(1).actors.find((o) => o.id === n.id)).toMatchObject({ young: true });
      expect([a.fond, b.fond]).toEqual([0, 0]); expect(a.rest).toBeGreaterThan(BROOD.rest - 10); if (CREATURES[kind].trust) expect(n).toMatchObject({ friend: true, owner: sim.whose() });
    }
  });
  it("nor does it matter who stands between them and pushes one a little aside", () => {
    for (const [left, right] of [[0.6, 0.92], [0.7, 0.9], [0.75, 0.75], [0.5, 1.05]]) {
      const { sim, a, b } = pair("sheep"), { x, y, z } = sim.player; Object.assign(a, { x: x - left, y, z }); Object.assign(b, { x: x + right, y, z });
      nourish(sim, a); nourish(sim, b); run(sim, seconds(6)); expect([left, right, young(sim).length]).toEqual([left, right, 1]);
    }
  });
  it("one alone, or one of another kind, brings none, and nobody eats twice for nothing", () => {
    { const { sim, a, b } = pair("cow"); nourish(sim, a); expect(sim.notice?.id).toBe("feed_two"); sim.notice = null; nourish(sim, b); expect(sim.notice).toBeNull(); }
    const { sim, a, b } = pair("cow"); give(sim, 0, "wheat", 5); touch(sim, a); touch(sim, a); expect(have(sim, "wheat")).toBe(4);
    const pig = sim.addCreature("pig", 0.5, G, -2.5); pig.fond = 30; run(sim, seconds(8)); expect(young(sim)).toHaveLength(0);
    run(sim, seconds(BROOD.fond)); expect(a.fond).toBe(0); expect(b.fond).toBe(0);
    // A pair that had one rests before the next.
    a.rest = 0; touch(sim, a); touch(sim, b); run(sim, seconds(6)); expect(young(sim)).toHaveLength(1); const left = have(sim, "wheat"); touch(sim, a); expect(have(sim, "wheat")).toBe(left);
  });
  it("wild horses and wolves have to be won over first", () => {
    const { sim, a } = pair("horse"); a.friend = false; a.owner = ""; give(sim, 0, "apple", 9); touch(sim, a); expect(a.fond).toBe(0); expect(a.trust).toBe(1);
  });
  it("a young one follows, gives nothing, carries nobody, and is grown after a day, sooner when it is fed", () => {
    const { sim, a, b } = pair("sheep"); a.fond = b.fond = 20; run(sim, seconds(6)); const [n] = young(sim);
    expect(n.parent).toBe(Math.min(a.id, b.id)); give(sim, 0, "shears"); touch(sim, n); expect(n.bare).toBe(0);
    const p = sim.creatures.find((c) => c.id === n.parent)!; Object.assign(p, { x: 12.5, z: -9.5, clock: 60, mood: "idle" }); run(sim, seconds(12)); expect(Math.hypot(n.x - p.x, n.z - p.z)).toBeLessThan(6);
    give(sim, 0, "wheat", 3); const was = n.young; sim.player.x = n.x; sim.player.z = n.z + 1.5; touch(sim, n); expect(n.young).toBeLessThan(was * 0.91); expect(have(sim, "wheat")).toBe(2);
    n.young = 0.5; run(sim, seconds(1)); expect(n.young).toBe(0); expect(n.health).toBe(CREATURES.sheep.health); expect(boxOf(n).height).toBe(CREATURES.sheep.height);
    const calf = pair("cow"); calf.a.young = 100; calf.sim.strike(calf.a, 99, 0, 0, false, 1); expect(calf.sim.drops).toHaveLength(0);
  });
  it("does not grow into a wall", () => {
    const { sim, a, w } = pair("cow"); sim.dismiss((c) => c !== a); a.young = 0.2; Object.assign(a, { x: 5.25, z: 5.25, clock: 60 });
    for (const [x, z] of [[4, 5], [5, 4], [4, 4]]) for (const h of [0, 1]) w.setBlock(x, G + h, z, BLOCK.stone);
    run(sim, 20); expect(a.young).toBe(0); expect(a.x - 0.45).toBeGreaterThanOrEqual(5); expect(a.z - 0.45).toBeGreaterThanOrEqual(5);
    // In a hole that is too tight it stays small and tries again.
    const low = pair("cow"), c = low.a; low.sim.dismiss((o) => o !== c); c.young = 0.2; Object.assign(c, { x: 5.5, z: 5.5, clock: 60 }); for (let x = 4; x <= 6; x++) for (let z = 4; z <= 6; z++) low.w.setBlock(x, G + 1, z, BLOCK.stone);
    run(low.sim, seconds(3)); expect(c.young).toBeGreaterThan(0); for (let x = 4; x <= 6; x++) for (let z = 4; z <= 6; z++) low.w.setBlock(x, G + 1, z, 0); run(low.sim, seconds(2)); expect(c.young).toBe(0);
  });
  it("whoever was fed stays when its keeper goes far away, and a pen holds only so many", () => {
    const { sim, a, b } = pair("cow"); give(sim, 0, "wheat", 9); touch(sim, a); sim.player.x = 400; run(sim, seconds(3)); expect(sim.creatures).toContain(a); expect(sim.creatures).not.toContain(b);
    const full = pair("pig"); for (let i = 0; i < BROOD.most; i++) full.sim.addCreature("pig", 5 + (i % 5), G, 5 + Math.floor(i / 5)).kept = true;
    give(full.sim, 0, "apple", 3); touch(full.sim, full.a); expect(full.a.fond).toBe(0); expect(have(full.sim, "apple")).toBe(3); expect(full.sim.hud().notice?.id ?? full.sim.hud().notice).toBeTruthy();
  });
  it("is saved with everything, and saves from before still open", () => {
    const { sim, a, b, w } = pair("cow"); a.fond = b.fond = 20; run(sim, seconds(6)); const text = JSON.stringify(sim.snapshot()), back = new Sim({ world: new FakeWorld(w.seed), waylamps: FAR }); back.restore(JSON.parse(text)); expect(back.hash()).toBe(sim.hash());
    const old = JSON.parse(text); for (const c of old.creatures) for (const k of ["kept", "fond", "rest", "young", "parent"]) delete c[k]; delete old.stats.raised;
    const older = new Sim({ world: new FakeWorld(w.seed), waylamps: FAR }); older.restore(old); run(older, seconds(2)); expect(older.creatures[0]).toMatchObject({ kept: false, fond: 0, young: 0 }); expect(older.stats.raised).toBe(0);
  });
});

describe("a field", () => {
  const sown = () => { const w = new FakeWorld(); w.setBlock(0, FLOOR, -2, BLOCK.farmland); w.setBlock(0, G, -2, makeState(BLOCK.wheat, 0)); const sim = quietSim(w); sim.dayTick = NOON; Object.assign(sim.player, { x: 0.5, z: -1.5, y: G, peak: G }); run(sim, 5); return { w, sim }; };
  const ground = (w: FakeWorld) => stateId(w.get(0, FLOOR, -2));
  it("bears walking and a step down, and not a jump, which also throws the crop out", () => {
    const { w, sim } = sown(); run(sim, 30, { moveZ: 0.2 }); expect(ground(w)).toBe(BLOCK.farmland);
    Object.assign(sim.player, { x: 0.5, z: -1.5, y: G + 1, peak: G + 1, vy: 0, vx: 0, vz: 0, ground: false }); run(sim, 40); expect(ground(w)).toBe(BLOCK.farmland); expect(stateId(w.get(0, G, -2))).toBe(BLOCK.wheat);
    run(sim, 1, { jump: true }); run(sim, 60); expect(ground(w)).toBe(BLOCK.dirt); expect(w.get(0, G, -2)).toBe(0); expect(lying(sim, "seeds") + have(sim, "seeds")).toBeGreaterThanOrEqual(1);
  });
  it("does not mind a jump in Creative, nor a chicken from any height, but a cow that falls on it", () => {
    const { w, sim } = sown(); sim.mode = "workshop"; run(sim, 1, { jump: true }); run(sim, 60); expect(ground(w)).toBe(BLOCK.farmland);
    sim.player.z = 5; for (const [kind, left] of [["chicken", BLOCK.farmland], ["cow", BLOCK.dirt]] as const) { sim.mode = "journey"; const c = sim.addCreature(kind, 0.5, G + 2.2, -1.5); c.clock = 60; run(sim, 90); expect([kind, ground(w)]).toEqual([kind, left]); sim.creatures = []; }
  });
});
