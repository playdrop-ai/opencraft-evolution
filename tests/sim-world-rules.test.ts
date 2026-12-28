/** Rules of the whole world: the five warnings of dusk, waking up at home, room for every kind, and storms that somebody can read. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { FIST } from "../src/content/items";
import { DUSK_STEPS, NO_INPUT, isDimmed, type Sim } from "../src/sim";
import { FIRST, SPAWN, STORM } from "../src/sim/tuning";
import { V_DIMMED, V_HEAD } from "../src/sim/variants";
import { harm } from "../src/sim/vitals";
import { stormPace } from "../src/sim/waylamps";
import { rescue } from "../src/sim/rescue";
import { FAR, FLOOR, FakeWorld, aimAt, newSim, press, run } from "./sim-fake-world";

const G = FLOOR + 1, NIGHT = DAY_TICKS * 0.7;
/** A bed whose foot is at a cell and whose head lies toward +X, or toward -Z. */
const bed = (w: FakeWorld, x: number, y: number, z: number, away = false) => { const f = away ? 3 : 0; w.put(x, y, z, "bed", f); w.put(away ? x : x + 1, y, away ? z - 1 : z, "bed", f | V_HEAD); };

describe("day cycle", () => {
  it("rings five dusk steps, evenly spaced, the last at nightfall, then one dawn", () => {
    const sim = newSim(), at: [number, number][] = []; let dawn = -1;
    for (let i = 0; i < DAY_TICKS && dawn < 0; i++) { sim.player.health = 20; sim.step(); for (const e of sim.drain()) { if (e.type === "dusk") at.push([e.step, sim.dayTick]); if (e.type === "dawn") dawn = sim.tick; } }
    expect(at.map((a) => a[0])).toEqual([1, 2, 3, 4, 5]);
    expect(at.map((a) => a[1])).toEqual(DUSK_STEPS.map((p) => Math.round(p * DAY_TICKS)));
    expect(at[4][1]).toBe(DAY_TICKS / 2); expect((at[1][1] - at[0][1]) / 60).toBeCloseTo(24, 0);
    expect(dawn).toBeGreaterThan(0); expect(sim.phase).toBe(0); expect(sim.stats.dawns).toBe(1);
  }, 300_000);
  it("an ordinary night is dark and nothing more; the Hush stands only round an awake storm, thinner in lamplight", () => {
    const w = new FakeWorld(), sim = newSim(w); sim.dayTick = NIGHT; run(sim, 6); expect(sim.hush).toBe(0);
    Object.assign(sim.waylamps[0], { state: "awake", raised: false, x: 10, y: G, z: 0 }); run(sim, 6); const thick = sim.hush; expect(thick).toBeGreaterThan(0.9);
    sim.setBlock(1, G, 0, BLOCK.lantern, 1); run(sim, 6); expect(sim.hush).toBeLessThan(thick * 0.5);
    sim.waylamps[0].x = 80; run(sim, 6); expect(sim.hush).toBe(0);
  });
});

describe("waking at home", () => {
  it("gets up inside the room, however low, thin or deep it is, after a rest and after a faint", () => {
    /** A closed room of five by five with a bed in it, against a wall or in the middle, under so many blocks of roof. */
    for (const high of [2, 3]) for (const roof of [1, 10]) for (const x0 of [1, -1]) for (const how of ["dawn", "early", "faint"]) {
      const w = new FakeWorld(), sim = newSim(w), p = sim.player, at = `${high} high, ${roof} thick, bed ${x0}, ${how}`;
      for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y < high + roof; y++) w.put(x, G + y, z, y >= high || Math.max(Math.abs(x), Math.abs(z)) === 3 ? "stone" : "air");
      bed(w, x0, G, 0); sim.setBlock(x0, G, 1, BLOCK.torch, 1);
      sim.dayTick = DAY_TICKS * 0.6; sim.step(NO_INPUT, [{ type: "rest" }]); expect(p.rest, at).toBeGreaterThan(0);
      if (how === "faint") { p.rest = 0; harm(sim, p, 99); expect(sim.stats.faints, at).toBe(1); }
      run(sim, 100); if (how === "early") run(sim, 1, { jump: true }); run(sim, 100);
      expect(p.rest, at).toBe(0); expect(sim.phase < 0.1, at).toBe(how === "dawn");
      expect(Math.max(Math.abs(p.x - 0.5), Math.abs(p.z - 0.5)), at).toBeLessThan(2.5); expect(p.y, at).toBeLessThan(G + 0.6); expect(p.crouching, at).toBe(false);
    }
  });
  it("climbs out through the roof only when the room is full", () => {
    const w = new FakeWorld(), sim = newSim(w), p = sim.player; for (let x = 5; x <= 15; x++) for (let z = -5; z <= 5; z++) for (let y = 0; y < 3; y++) w.put(x, G + y, z, "stone");
    p.home = { x: 10.5, y: G, z: 0.5 }; p.camp = { ...p.home }; harm(sim, p, 99); run(sim, 30); expect([p.x, p.y, p.z]).toEqual([10.5, G + 3, 0.5]);
  });
  it("lets go of the line and of the meal when somebody faints", () => {
    const sim = newSim(), p = sim.player; p.slots[2] = { item: "bread", count: 2 }; p.x = 20.5; run(sim, 2);
    p.grapple = { x: 23.5, y: G + 1, z: 0.5 }; p.meal = { slot: 2, item: "bread", left: 40 }; p.shield = 0; harm(sim, p, 99);
    expect(sim.stats.faints).toBe(1); expect([p.grapple, p.meal]).toEqual([null, null]); run(sim, 200); expect([p.x, p.z]).toEqual([0.5, 0.5]);
    expect(sim.drops.filter((d) => d.item === "bread").reduce((n, d) => n + d.count, 0)).toBe(2);
  });
  it("walks through a closed chamber once when it looks for a way out, however many places in it there are to stand on", () => {
    const world = new FakeWorld(), sim = newSim(world), p = sim.player, Y = FLOOR + 20;
    for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) for (let y = -4; y <= 7; y++) world.put(x, Y + y, z, Math.max(Math.abs(x), Math.abs(z)) === 6 || y === -4 || y === 7 ? "bedrock" : "air");
    p.x = 1.5; p.y = Y - 3; p.z = 1.5; p.home = { x: 40.5, y: G, z: 0.5 }; p.camp = { ...p.home };
    let asked = 0; const get = world.get; world.get = (x, y, z) => { asked++; return get(x, y, z); };
    expect(rescue(sim, p)).toBe("home"); expect([p.x, p.y, p.z]).toEqual([40.5, G, 0.5]);
    expect(asked).toBeGreaterThan(1000); expect(asked).toBeLessThan(40000);
  });
});

describe("a dark lamp", () => {
  it("is woken with a touch", () => {
    const w = new FakeWorld(), sim = newSim(w); w.put(0, G, -2, "lantern", V_DIMMED); expect(isDimmed(w.get(0, G, -2))).toBe(true);
    run(sim, 2, { ...aimAt(sim, 0.5, G + 0.3, -1.5), secondary: true }); expect(isDimmed(w.get(0, G, -2))).toBe(false); expect(sim.lamps.size).toBe(1); expect(sim.stats.rekindled).toBe(1);
  });
});

describe("room for every kind", () => {
  it("never lets a group carry a kind over its cap, nor all of them over the shared limit", () => {
    for (const seed of [3, 4]) {
      const w = new FakeWorld(seed), s = newSim(w), most: Record<string, number> = {}; let calm = 0, wild = 0;
      for (let i = 0; i < 60 * 60 * 5; i++) {
        if (i === 60 * 150) s.dayTick = NIGHT;
        s.player.health = 20; s.player.shield = 5; s.step(NO_INPUT); if (i % 60) continue;
        const n: Record<string, number> = {}; for (const c of s.creatures) n[c.kind] = (n[c.kind] ?? 0) + 1; for (const k in n) most[k] = Math.max(most[k] ?? 0, n[k]);
        const bad = s.creatures.filter((c) => CREATURES[c.kind].hostile).length; wild = Math.max(wild, bad); calm = Math.max(calm, s.creatures.length - bad);
      }
      for (const [k, n] of Object.entries(most)) expect(n, k).toBeLessThanOrEqual(CREATURES[k as keyof typeof CREATURES].spawn.cap);
      expect(calm).toBeLessThanOrEqual(SPAWN.gentle + CREATURES.fish.spawn.cap); expect(calm).toBeGreaterThan(5); expect(wild).toBeLessThanOrEqual(FIRST.all); expect(wild).toBeGreaterThan(0);
    }
  }, 300_000);
});

describe("a storm somebody can read", () => {
  const near = [{ x: 0, y: 0, z: -14 }, ...FAR.slice(1)];
  const fight = () => { const w = new FakeWorld(21), sim = newSim(w, "journey", near); run(sim, 10); const s = sim.waylamps[0]; s.state = "awake"; s.sparked = true; const c = sim.addCreature("dimming", s.x, s.y + 6, s.z); c.herd = 0; c.mood = "circle"; c.clock = 0; return { w, sim, s, c }; };
  const kindle = (sim: Sim, b: [number, number, number]) => { sim.player.x = b[0] + 2; sim.player.z = b[2] + 0.5; sim.player.y = sim.player.peak = sim.world.top(b[0] + 2, b[2]) + 1; sim.step(press({})); for (let i = 0; i < 120 && isDimmed(sim.world.get(...b)); i++) { sim.player.shield = 5; sim.step(press({ ...aimAt(sim, b[0] + 0.5, b[1] + 0.4, b[2] + 0.5), secondary: true })); } };
  it("cannot take a flame in its first seconds", () => {
    const { w, sim, s, c } = fight(), b = s.braziers[0]; kindle(sim, b); expect(isDimmed(w.get(...b))).toBe(false); expect(s.fresh?.[0]).toBeGreaterThan(STORM.hold - 0.2);
    // The storm sits right on it, ready to strike, and still has to wait.
    let held = 0; for (; held < 600 && !isDimmed(w.get(...b)); held++) { c.x = b[0] + 0.5; c.z = b[2] + 0.5; sim.player.shield = 5; sim.step(); } expect(held).toBeGreaterThan(60 * (STORM.hold - 0.3)); expect(held).toBeLessThan(600);
  });
  it("tires with each flame it puts out, and stays tired while the maker is away", () => {
    const { sim, s } = fight(); const pace = [stormPace(s)];
    for (let k = 0; k < 3; k++) { sim.setBlock(...s.braziers[0], BLOCK.brazier, 1); for (let i = 0; i < 2400 && !isDimmed(sim.world.get(...s.braziers[0])); i++) { sim.player.x = s.x + 0.5; sim.player.z = s.z + 3; sim.player.shield = 5; sim.step(); } pace.push(stormPace(s)); }
    for (let k = 1; k < 4; k++) expect(pace[k]).toBeLessThan(pace[k - 1]); s.tired = 500; expect(stormPace(s)).toBe(STORM.least); s.tired = 3;
    sim.player.x = 80; run(sim, 60 * 10); expect(s.state).toBe("dark"); expect(s.tired).toBe(3);
  });
  it("cannot be made unwinnable by digging under a brazier", () => {
    const { w, sim, s } = fight(), [x, y, z] = s.braziers[1]; sim.breakBlock(x, y - 1, z, 1, FIST); run(sim, 6); expect(w.get(x, y, z)).not.toBe(0);
  });
});
