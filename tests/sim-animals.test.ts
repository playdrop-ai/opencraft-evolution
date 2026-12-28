/** Animals: what they give, what they follow, horses and wolves, and what lives in the dark. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS, MOST, makeState, type CreatureKind } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { itemDef } from "../src/content/items";
import type { Creature } from "../src/sim/creatures";
import { holds } from "../src/sim/creatures/brain";
import type { Sim } from "../src/sim";
import { FIRST } from "../src/sim/tuning";
import { Rng } from "../src/sim/num";
import { V_OPEN } from "../src/world/variants";
import { FLOOR, FakeWorld, aimAt, give, have, lying, order, quietSim, run, seconds } from "./sim-fake-world";

const NOON = Math.round(0.25 * DAY_TICKS), NIGHT = Math.round(0.72 * DAY_TICKS);
function meet(kind: CreatureKind, x = 0.5, z = -1.8, time = NOON, w = new FakeWorld()) {
  const sim = quietSim(w); sim.dayTick = time;
  const c = sim.addCreature(kind, x, FLOOR + 1, z); c.clock = 60; c.ground = true;
  return { w, sim, c, p: sim.player };
}
/** One press of the button that uses things, at a creature. */
function touch(sim: Sim, c: Creature): void { const at = () => aimAt(sim, c.x, c.y + CREATURES[c.kind].height * 0.6, c.z); run(sim, 1, at()); run(sim, 1, { ...at(), secondary: true }); run(sim, 25, at()); }
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe("gentle animals", () => {
  it("make room for whoever walks into them, and hold nobody up", () => {
    for (const kind of ["cow", "zombie"] as const) {
      const { sim, c, p } = meet(kind, 0.55, 0.5, kind === "zombie" ? NIGHT : NOON); Object.assign(p, { x: 0.5, z: 0.5 }); const at = { x: p.x, z: p.z };
      run(sim, seconds(1.5)); expect(flat(c, p), kind).toBeGreaterThan(0.45); if (kind === "cow") expect(flat(p, at)).toBeLessThan(0.05);
    }
  });
  it("leave what the table says, and done meat when they burned", () => {
    for (const kind of ["cow", "pig", "sheep", "chicken"] as const) {
      const { sim, c } = meet(kind); sim.strike(c, 99, 0, 0, false, 1);
      for (const [item, lo, hi, chance = 1] of CREATURES[kind].leaves) { const n = lying(sim, item); expect([kind, item, n <= hi, n >= (chance < 1 ? 0 : lo)]).toEqual([kind, item, true, true]); }
      expect(sim.stats.beaten[kind]).toBe(1);
      const hot = meet(kind); hot.c.fire = 3; hot.sim.strike(hot.c, 99, 0, 0, false, 1); expect(hot.sim.drops.some((d) => d.item.startsWith("raw_"))).toBe(false);
    }
  });
  it("a cow needs a few blows and runs, together with its herd", () => {
    const { sim, c, p } = meet("cow"), other = sim.addCreature("cow", 4.5, FLOOR + 1, -3); c.herd = other.herd = 77; give(sim, 0, "stone_sword");
    sim.strike(c, itemDef("stone_sword")!.tool!.damage, p.x, p.z, false, 1); expect(c.health).toBeGreaterThan(0); const from = flat(c, p);
    run(sim, seconds(3)); expect(flat(c, p)).toBeGreaterThan(from + 4); expect(flat(other, p)).toBeGreaterThan(5);
  });
  it("follows what it likes when somebody holds it, and not otherwise", () => {
    for (const kind of ["cow", "sheep", "pig", "chicken"] as const) {
      const { sim, c, p } = meet(kind, 0.5, -7), likes = CREATURES[kind].likes!; expect([kind, !!itemDef(likes)]).toEqual([kind, true]);
      give(sim, 0, likes); run(sim, seconds(6)); expect([kind, flat(c, p) < 3.2]).toEqual([kind, true]);
    }
  });
  it("shears take the wool once, and it grows back", () => {
    const { sim, c } = meet("sheep"); give(sim, 0, "shears");
    touch(sim, c); const n = lying(sim, "white_wool") + have(sim, "white_wool"); expect(n).toBeGreaterThanOrEqual(1); expect(sim.view(1).actors[1]).toMatchObject({ shorn: true });
    expect(sim.player.slots[0]?.wear).toBe(1); touch(sim, c); expect(lying(sim, "white_wool") + have(sim, "white_wool")).toBe(n);
    run(sim, seconds(CREATURES.sheep.shear!.regrow + 5)); expect(c.bare).toBe(0);
  }, 300_000);
  it("a chicken lays an egg every few minutes", () => {
    const { sim } = meet("chicken", 8.5, 8.5); const [lo, hi] = CREATURES.chicken.lays!.every; run(sim, seconds(hi + 1)); expect(lying(sim, "egg") + have(sim, "egg")).toBeGreaterThanOrEqual(1); expect(lo).toBeGreaterThan(100);
  }, 300_000);
});

describe("ways through the land", () => {
  const goal = (w: FakeWorld) => { const m = meet("cow", 0.5, -8, NOON, w); give(m.sim, 0, "wheat"); return m; };
  it("goes round a wall and up one block, not two", () => {
    const w = new FakeWorld(); w.fill(-3, FLOOR + 1, -4, 3, FLOOR + 3, -4, "stone"); const a = goal(w); run(a.sim, seconds(14)); expect(flat(a.c, a.p)).toBeLessThan(3.5);
    const v = new FakeWorld(); v.fill(-9, FLOOR + 1, -5, 9, FLOOR + 1, 9, "stone"); const b = goal(v); b.p.y = FLOOR + 2; run(b.sim, seconds(8)); expect(b.c.y).toBeCloseTo(FLOOR + 2, 1);
    const u = new FakeWorld(); u.fill(-30, FLOOR + 1, -5, 30, FLOOR + 2, 30, "stone"); const c = goal(u); c.p.y = FLOOR + 3; run(c.sim, seconds(8)); expect(c.c.y).toBeCloseTo(FLOOR + 1, 1);
  });
  it("never walks over a cliff, not even in fright", () => {
    const w = new FakeWorld(); w.fill(-20, FLOOR - 9, -20, 20, FLOOR, -8, "air"); w.fill(-20, FLOOR - 9, 5, 20, FLOOR, 20, "air");
    const { sim, c } = meet("pig", 0.5, -4, NOON, w); for (let i = 0; i < 8; i++) { sim.strike(c, 0.5, c.x, c.z, false, 1); run(sim, seconds(4)); }
    expect(c.health).toBeGreaterThan(3); expect(c.y).toBeGreaterThan(FLOOR + 0.9);
  });
});

describe("a horse", () => {
  it("is won with its food and ridden, faster than on foot, up a block", () => {
    const w = new FakeWorld(), { sim, c, p } = meet("horse", 0.5, -2, NOON, w); give(sim, 0, CREATURES.horse.likes!, 20);
    let bites = 0; while (!c.friend && bites < 12) { touch(sim, c); bites++; }
    expect(c.friend).toBe(true); expect(sim.stats.horses).toBe(1); expect(sim.drain().some((e) => e.type === "tamed")).toBe(true); expect(sim.notice?.id).toBe("tamed_horse");
    p.slot = 5; run(sim, 5, { slot: 5 }); touch(sim, c); expect(p.ride).toBe(c.id); expect(sim.hud().riding).toBe(true);
    w.fill(-9, FLOOR + 1, -24, 9, FLOOR + 1, -14, "stone"); const z = p.z; run(sim, seconds(2), { yaw: 0, moveZ: 1, sprint: true, slot: 5 }); expect((z - p.z) / 2).toBeGreaterThan(6); expect(c.y).toBeCloseTo(FLOOR + 2, 1); expect(sim.stats.ridden).toBeGreaterThan(10);
    run(sim, 3, { crouch: true, slot: 5 }); expect(p.ride).toBe(0); expect(p.y).toBeLessThan(FLOOR + 3.2);
  });
  it("lets nobody up where there is no room for a head", () => {
    const w = new FakeWorld(), { sim, c, p } = meet("horse", 0.5, -2, NOON, w); c.friend = true; c.owner = "me"; w.fill(-3, FLOOR + 3, -4, 3, FLOOR + 3, -1, "stone"); touch(sim, c); expect(p.ride).toBe(0); expect(sim.notice?.id).toBe("ride_tight");
  });
});

describe("a wolf", () => {
  const tame = (w = new FakeWorld()) => { const m = meet("wolf", 0.5, -2, NOON, w); give(m.sim, 0, "bone", 20); for (let i = 0; i < 12 && !m.c.friend; i++) touch(m.sim, m.c); expect(m.c.friend).toBe(true); return m; };
  it("is won with bones, follows, catches up, and stays where it is told to", () => {
    const { sim, c, p } = tame(); expect(sim.stats.wolves).toBe(1);
    run(sim, seconds(5), { yaw: Math.PI, moveZ: 1, sprint: true }); run(sim, seconds(3)); expect(flat(c, p)).toBeLessThan(4.5);
    p.x += 60; run(sim, seconds(2)); expect(flat(c, p)).toBeLessThan(5);
    p.slots[0] = null; touch(sim, c); expect(c.sit).toBe(true); p.x += 10; run(sim, seconds(4)); expect(flat(c, p)).toBeGreaterThan(6); expect(c.action).toBe("sit");
  });
  it("goes for what its maker strikes, and for what strikes its maker", () => {
    const { sim, c, p } = tame(), z = sim.addCreature("zombie", 6.5, FLOOR + 1, -3); sim.dayTick = NIGHT;
    sim.strike(z, 1, p.x, p.z, false, 1); expect(c.prey).toBe(z.id); run(sim, seconds(12)); expect(sim.creatures.includes(z)).toBe(false);
    const a = tame(); a.sim.dayTick = NIGHT; const y = a.sim.addCreature("zombie", 1.5, FLOOR + 1, 1); y.angry = 9; run(a.sim, seconds(2.5)); expect(a.c.prey === y.id || !a.sim.creatures.includes(y)).toBe(true);
  });
  it("cannot be hurt by its own maker, and a wild one brings its pack", () => {
    const { sim, c, p } = tame(), h = c.health; sim.strike(c, 5, p.x, p.z, false, 1); expect(c.health).toBe(h);
    const m = meet("wolf", 0.5, -3), o = m.sim.addCreature("wolf", 5.5, FLOOR + 1, -5); m.sim.strike(m.c, 1, m.p.x, m.p.z, false, 1); expect(o.angry).toBeGreaterThan(0); run(m.sim, seconds(5)); expect(m.sim.drain().filter((e) => e.type === "hurt" && e.by === "hit").length).toBeGreaterThan(1);
  });
});

describe("the night", () => {
  it("a zombie comes up and strikes, slower than its maker walks fast", () => {
    const { sim, c, p } = meet("zombie", 0.5, -12, NIGHT); run(sim, seconds(9)); expect(p.health).toBeLessThan(MOST.health); expect(CREATURES.zombie.run).toBeLessThan(4.3); expect(c.kind).toBe("zombie");
  });
  it("who strikes stands at arm's length, where it is seen, also when somebody walks into it", () => {
    for (const kind of ["zombie", "spider"] as const) {
      const { sim, c, p } = meet(kind, 0.5, -8, NIGHT); let near = 99; run(sim, seconds(4)); for (let i = 0; i < 60; i++) { run(sim, 6); p.health = MOST.health; near = Math.min(near, flat(c, p)); } expect(near, kind).toBeGreaterThan(holds(kind) - 0.25); expect(near, kind).toBeLessThan(holds(kind) + 0.25);
      c.x = p.x; c.z = p.z - 0.5; run(sim, seconds(0.4)); expect(flat(c, p), kind).toBeGreaterThan(holds(kind) - 0.3);
    }
  });
  it("a closed door keeps blows out, an open one does not", () => {
    for (const [ajar, less] of [[false, false], [true, true]] as const) {
      const { w, sim, c, p } = meet("zombie", 0.5, -1.5, NIGHT), door = makeState(BLOCK.oak_door, 2 | (ajar ? V_OPEN : 0)); // the plate lies across the way, or along it
      for (let x = -3; x <= 3; x++) for (let y = 0; y < 3; y++) w.put(x, FLOOR + 1 + y, -1, "stone");
      w.cells.delete(`0,${FLOOR + 1},-1`); w.cells.delete(`0,${FLOOR + 2},-1`); sim.setBlock(0, FLOOR + 1, -1, door, 0); sim.setBlock(0, FLOOR + 2, -1, door, 0);
      for (let i = 0; i < 80; i++) { p.x = 0.5; p.z = 0.31; c.x = 0.5; c.z = -0.85; c.angry = 5; p.vx = p.vz = 0; sim.step(); } expect(p.health < MOST.health, `ajar ${ajar}`).toBe(less);
    }
  });
  it("a zombie out of sight finds its way to who stays in one place, not to who walks on", () => {
    const left = (speed: number): number => { let sum = 0; for (let k = 0; k < 8; k++) { const { sim, c, p } = meet("zombie", 0.5, -28, NIGHT); sim.rng = new Rng(k + 1); let d = 28; for (let i = 0; i < 60 * 240 && d > 16 && sim.creatures.includes(c); i++) { p.vx = speed; p.x = 0.5; sim.step(); d = flat(c, p); } sum += d; } return sum / 8; };
    const stays = left(0), walks = left(4.3); expect(stays).toBeLessThan(23.5); expect(walks).toBeGreaterThan(stays + 3);
  }, 300_000);
  it("begins with one zombie that walks up from afar, and with no Hushling under the open sky before the third", () => {
    let came = 0; for (let k = 0; k < 6; k++) { const { sim, c, p } = meet("zombie", 0.5, -34, NIGHT); sim.rng = new Rng(k + 1); c.clock = 1; for (let i = 0; i < 60 * 100 && flat(c, p) > 16; i++) sim.step(); if (flat(c, p) <= 16.5) came++; } expect(came).toBeGreaterThanOrEqual(5);
    const veils = (days: number): number => { const w = new FakeWorld(), sim = quietSim(w); let n = 0; Object.assign(sim, { calmDays: () => false, days }); Object.assign(sim.player, { shield: 99999 }); for (let i = 0; i < 60; i++) { sim.dayTick = NIGHT; run(sim, seconds(4)); n += sim.creatures.filter((c) => c.kind === "hushling").length; sim.creatures = []; } return n; };
    expect(veils(0)).toBe(0); expect(veils(1)).toBe(0); expect(veils(3)).toBeGreaterThan(0);
  }, 120_000);
  it("a Hushling wails before each blow, keeps an arm's length and takes no more than a point a second", () => {
    const { sim, c, p } = meet("hushling", 0.5, -6, NIGHT); let wails = 0, blows = 0, near = 99, heard = -9, short = 99;
    sim.cue = ((q: { type: string }) => { if (q.type === "woken") { wails++; heard = sim.tick; } }) as typeof sim.cue; sim.emit = ((e) => { if (e.type === "hurt") { blows++; short = Math.min(short, sim.tick - heard); } }) as typeof sim.emit;
    for (let i = 0; i < seconds(20); i++) { sim.step(); near = Math.min(near, flat(c, p)); }
    expect(blows).toBeGreaterThan(3); expect(wails).toBeGreaterThanOrEqual(blows); expect(short, "time to step away").toBeGreaterThan(seconds(0.7)); expect(near).toBeGreaterThan(1.1); expect(MOST.health - p.health).toBeLessThan(20 * 0.9);
  });
  it("says who it was that killed somebody", () => {
    for (const [kind, z] of [["zombie", -3], ["skeleton", -9], ["hushling", -3]] as const) { const { sim, p } = meet(kind, 0.5, z, NIGHT); p.health = 1; const by: unknown[] = [], emit = sim.emit.bind(sim); sim.emit = ((e) => { if (e.type === "fainted") by.push(e.who); emit(e); }) as typeof sim.emit; for (let i = 0; i < seconds(25) && !by.length; i++) { if (p.health > 1) p.health = 1; sim.step(); } expect(by, kind).toEqual([kind]); }
  });
  it("arrows find who stands still, and mostly miss who runs across", () => {
    const hits = (runs: boolean): number => { let n = 0; for (let k = 0; k < 24; k++) { const { sim, c, p } = meet("skeleton", 0.5, -10, NIGHT); sim.rng = new Rng(k + 1); sim.emit = ((e) => { if (e.type === "hurt" && e.target === p.id) n++; }) as typeof sim.emit; c.cool = 0; for (let i = 0; i < 40 * 6; i++) { p.health = MOST.health; if (runs) { p.x = 0.5 + ((i * 0.09) % 24) - 12; p.vx = 5.4; c.z = p.z - 10; c.x = p.x; } sim.step(); } } return n; };
    const still = hits(false), across = hits(true); expect(still).toBeGreaterThan(8); expect(across).toBeLessThan(still / 2);
  }, 60_000);
  it("a skeleton keeps away and shoots, and a wall stops it", () => {
    const { sim, c, p } = meet("skeleton", 0.5, -11, NIGHT); let near = 99, shots = 0; for (let i = 0; i < 15; i++) { run(sim, seconds(1)); near = Math.min(near, flat(c, p)); shots += sim.drain().filter((e) => e.type === "shot").length; if (sim.stats.faints) break; }
    expect(near).toBeGreaterThan(4); expect(shots).toBeGreaterThan(2);
    const w = new FakeWorld(); w.fill(-1, FLOOR + 1, -1, 1, FLOOR + 3, 1, "stone"); w.fill(0, FLOOR + 1, 0, 0, FLOOR + 2, 0, "air"); const s = meet("skeleton", 0.5, -8, NIGHT, w); run(s.sim, seconds(10)); expect(s.p.health).toBe(MOST.health);
  });
  it("a spider climbs a wall, and minds its own business by day", () => {
    const w = new FakeWorld(); w.fill(-2, FLOOR + 1, -2, 2, FLOOR + 5, 2, "stone"); const { sim, c, p } = meet("spider", 0.5, -8, NIGHT, w); p.y = FLOOR + 6; p.z = -1.4; p.peak = p.y; let top = 0; for (let i = 0; i < 10; i++) { run(sim, seconds(1)); top = Math.max(top, c.y); }
    expect(top).toBeGreaterThan(FLOOR + 5); const day = meet("spider", 0.5, -5); run(day.sim, seconds(8)); expect(day.p.health).toBe(MOST.health); day.sim.strike(day.c, 1, 0, 0, false, 1); run(day.sim, seconds(6)); expect(day.sim.drain().some((e) => e.type === "hurt")).toBe(true);
  });
  it("zombies and skeletons burn in the sun, not under a roof or in water", () => {
    const { sim, c } = meet("zombie", 12.5, 12.5); run(sim, seconds(30)); expect(sim.creatures.includes(c)).toBe(false);
    const w = new FakeWorld(); w.fill(8, FLOOR + 5, 8, 17, FLOOR + 5, 17, "stone"); const s = meet("skeleton", 12.5, 12.5, NOON, w); s.c.clock = 3; run(s.sim, seconds(2)); expect(s.c.fire).toBe(0);
  });
  it("an Emberwisp throws sparks, a Hushling puts a lone lamp out", () => {
    const { sim } = meet("emberwisp", 0.5, -10, NIGHT); sim.creatures[0].clock = 1; let shots = 0; for (let i = 0; i < 10; i++) { run(sim, seconds(1)); shots = Math.max(shots, sim.shots.length); } expect(shots).toBeGreaterThan(0);
    const w = new FakeWorld(), h = meet("hushling", 12.5, 0.5, NIGHT, w); h.p.x = -8; h.sim.setBlock(10, FLOOR + 1, 0, makeState(BLOCK.lantern), 0); run(h.sim, seconds(14)); expect(w.get(10, FLOOR + 1, 0) >>> 15).toBe(1);
  });
  it("only settles in real darkness, never by a torch, never before the first dusk, and up to its cap", () => {
    const night = (torches: boolean) => { const w = new FakeWorld(), sim = quietSim(w); Object.assign(sim, { calmDays: () => false, days: 3 }); if (torches) for (let x = -48; x <= 48; x += 8) for (let z = -48; z <= 48; z += 8) w.put(x, FLOOR + 1, z, "torch"); sim.dayTick = NIGHT; Object.assign(sim.player, { shield: 99999 }); run(sim, seconds(90)); return sim.creatures.filter((c) => CREATURES[c.kind].hostile).length; };
    const dark = night(false); expect(dark).toBeGreaterThan(4); expect(dark).toBeLessThanOrEqual(16); expect(night(true)).toBe(0);
    const day = quietSim(); Object.assign(day, { calmDays: () => false }); day.dayTick = NOON; run(day, seconds(60)); expect(day.creatures.filter((c) => CREATURES[c.kind].hostile)).toHaveLength(0); expect(day.creatures.length).toBeGreaterThan(0);
  }, 300_000);
  it("leaves whoever died in the first night two minutes and twenty-four steps of peace, and only in the first", () => {
    const { sim, p, c } = meet("zombie", 0.5, -3, NIGHT), far = sim.addCreature("zombie", 0.5, FLOOR + 1, -34); far.clock = 60; p.home = { x: 0.5, y: FLOOR + 1, z: 0.5 }; p.shield = 0; sim.hurt(p, 99, "hit", 0, 0, 0, "zombie");
    expect(p.peace).toMatchObject({ x: p.x, z: p.z, left: FIRST.peace }); order(sim); run(sim, seconds(2)); expect(sim.creatures.includes(c)).toBe(false); expect(sim.creatures.includes(far)).toBe(true);
    let near = 99; for (let i = 0; i < 90; i++) { run(sim, seconds(1)); for (const b of sim.creatures) if (CREATURES[b.kind].hostile) near = Math.min(near, Math.hypot(b.x - p.peace!.x, b.z - p.peace!.z)); }
    expect(near, "seen in a minute and a half").toBeGreaterThan(FIRST.room - 3); expect(p.health).toBeGreaterThan(18); run(sim, seconds(35)); expect(p.peace).toBeNull();
    const later = meet("zombie", 0.5, -3, NIGHT); Object.assign(later.sim, { days: 1 }); later.p.shield = 0; later.sim.hurt(later.p, 99, "hit", 0, 0, 0, "zombie"); expect(later.p.peace).toBeNull();
  }, 60_000);
  it("the first day is calm to its end", () => {
    const sim = quietSim(); delete (sim as { calmDays?: unknown }).calmDays; expect(sim.calmDays()).toBe(true); sim.dayTick = Math.round((FIRST.from + 0.01) * DAY_TICKS); run(sim, 1); expect(sim.calmDays()).toBe(false); order(sim); expect(quietSim(new FakeWorld(), "workshop").calmDays()).toBe(true);
  });
});
