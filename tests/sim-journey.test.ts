import { describe, expect, it } from "vitest";
import { DAY_TICKS, type Command, type PlayerInput } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { NO_INPUT, Sim, isDimmed } from "../src/sim";
import { Rng } from "../src/sim/num";
import { FAR, FLOOR, FakeWorld, aimAt, newSim, press, run } from "./sim-fake-world";

const G = FLOOR + 1;
/** A busy script: runs, jumps, digs, builds, crafts, throws and eats, all from one seed. */
function script(seed: number, ticks: number): { input: PlayerInput; commands: Command[] }[] {
  const r = new Rng(seed); let yaw = 0, pitch = -0.5, mx = 0, mz = 1, slot = 0, hold = 0, p = false, s = false;
  return Array.from({ length: ticks }, (_, tick) => {
    if (hold-- <= 0) { hold = r.int(10, 70); mx = r.range(-1, 1); mz = r.range(-0.4, 1); slot = r.int(0, 8); p = r.chance(0.5); s = !p && r.chance(0.4); pitch = r.range(-1.3, 0.3); }
    yaw += r.range(-0.05, 0.05);
    const commands: Command[] = [];
    if (r.chance(0.01)) commands.push({ type: "layRecipe", recipe: r.chance(0.5) ? "oak_planks" : "stick", all: false }, { type: "craft", all: r.chance(0.3) });
    if (r.chance(0.01)) commands.push({ type: "moveStack", from: r.int(0, 35), to: r.int(0, 35), count: r.int(1, 50) });
    if (r.chance(0.004)) commands.push({ type: "dropStack", slot: r.int(0, 35), count: 3 });
    return { input: { ...NO_INPUT, tick, moveX: mx, moveZ: mz, yaw, pitch, jump: r.chance(0.2), sprint: r.chance(0.6), crouch: r.chance(0.05), primary: p, secondary: s, slot }, commands };
  });
}
function stocked(w = new FakeWorld(11)): Sim {
  const sim = newSim(w); const s = sim.player.slots; s[0] = { item: "wood_pickaxe", count: 1 }; s[1] = { item: "dirt", count: 50 }; s[2] = { item: "torch", count: 20 }; s[3] = { item: "bow", count: 1 };
  s[4] = { item: "oak_stairs", count: 30 }; s[5] = { item: "berries", count: 9 }; s[6] = { item: "wood_shovel", count: 1 }; s[9] = { item: "arrow", count: 50 }; s[10] = { item: "sugar_cane", count: 40 };
  sim.dayTick = Math.round(DAY_TICKS * 0.49); return sim;
}

describe("determinism", () => {
  it("gives the same hash for the same inputs, and another for others", () => {
    const play = (seed: number) => { const w = new FakeWorld(11), sim = stocked(w), marks: string[] = []; script(seed, 6000).forEach((f, i) => { sim.step(f.input, f.commands); if (i % 1000 === 999) marks.push(sim.hash()); }); return { marks, world: w.digest(), sim }; };
    const a = play(6), b = play(6), c = play(9);
    expect(a.marks).toEqual(b.marks); expect(a.world).toBe(b.world); expect(a.marks[5]).not.toBe(c.marks[5]);
    expect(a.sim.creatures.length).toBeGreaterThan(0); expect(a.sim.stats.placed + c.sim.stats.placed).toBeGreaterThan(3);   // the scripts really did something, and a night in which one of them only faints does not count against it
  });
  it("does not change when somebody looks", () => {
    const a = stocked(new FakeWorld(11)), b = stocked(new FakeWorld(11));
    script(9, 1500).forEach((f, i) => { a.step(f.input, f.commands); b.step(f.input, f.commands); b.view((i % 7) / 7); b.hud(); b.book(); b.preview(); b.drain(); if (i % 50 === 0) b.snapshot(); });
    expect(a.hash()).toBe(b.hash());
  });
  it("carries on identically after save and load", () => {
    const w = new FakeWorld(11), a = stocked(w), frames = script(5, 5000);
    for (const f of frames.slice(0, 2500)) a.step(f.input, f.commands);
    const text = JSON.stringify(a.snapshot()), w2 = new FakeWorld(11); for (const [k, s] of w.cells) { const [x, y, z] = k.split(",").map(Number); w2.setBlock(x, y, z, s); }
    const b = new Sim({ world: w2, waylamps: FAR }); b.restore(JSON.parse(text)); expect(b.hash()).toBe(a.hash());
    for (const f of frames.slice(2500)) { a.step(f.input, f.commands); b.step(f.input, f.commands); }
    expect(b.hash()).toBe(a.hash()); expect(w2.digest()).toBe(w.digest()); expect(text.length).toBeLessThan(60_000);
  });
  it("refuses broken saves without touching the game", () => {
    const s = newSim(), h = s.hash(), good = s.snapshot();
    for (const bad of [null, {}, { ...good, v: 99 }, { ...good, player: { ...good.player, slots: [] } }, { ...good, seed: 1234 }]) expect(() => s.restore(bad)).toThrow();
    expect(s.hash()).toBe(h);
  });
  it("blends positions smoothly between ticks", () => {
    const s = newSim(); s.addCreature("sheep", 4, G, 4).mood = "scared"; s.creatures[0].clock = 9; let last = s.view(1).actors.map((a) => ({ ...a })), worst = 0;
    for (let i = 0; i < 120; i++) { s.step(press({ moveZ: 1 })); for (const t of [0, 0.5, 1]) { const now = s.view(t).actors.map((a) => ({ ...a })); now.forEach((a, k) => { if (last[k]?.id === a.id) worst = Math.max(worst, Math.hypot(a.x - last[k].x, a.z - last[k].z)); }); last = now; } }
    expect(worst).toBeLessThan(0.08);
  });
  it("shows a jump at once: a spring that grew over its first tick would be no jump for the ear", () => {
    const s = newSim(); run(s, 30); s.step(press({ jump: true })); const up = s.player.vy;
    expect(up).toBeGreaterThan(6); for (const t of [0.01, 0.4, 1]) expect(s.view(t).actors[0].vy).toBe(up);
    // The way up and down is even again.
    s.step(press({})); expect(s.view(0.5).actors[0].vy).toBeCloseTo((up + s.player.vy) / 2, 6);
  });
});

describe("the four Waylamps", () => {
  const near = [{ x: 0, y: 0, z: -14 }, ...FAR.slice(1)];
  function ready(): { sim: Sim; w: FakeWorld } { const w = new FakeWorld(21), sim = newSim(w, "journey", near); run(sim, 10); return { sim, w }; }
  const go = (sim: Sim, x: number, z: number, stop: number) => { for (let i = 0; i < 600 && Math.hypot(sim.player.x - x, sim.player.z - z) > stop; i++) { sim.player.shield = 5; sim.player.food = 20; sim.step(press({ ...aimAt(sim, x, sim.player.y + 1.5, z), moveZ: 1, sprint: true, jump: i % 30 === 0 })); } };
  const touch = (sim: Sim, x: number, y: number, z: number, hold = 1) => { sim.step(press({})); for (let i = 0; i < hold; i++) { sim.player.shield = 5; sim.step(press({ ...aimAt(sim, x, y, z), secondary: true })); } };

  it("raises a site with a dark lamp and four dark braziers", () => {
    const { sim, w } = ready(), s = sim.waylamps[0]; expect(s.raised).toBe(true); expect(w.get(s.x, s.y, s.z)).toBe(BLOCK.waylamp_dark);
    expect(s.braziers.length).toBe(4); for (const [x, y, z] of s.braziers) expect(isDimmed(w.get(x, y, z))).toBe(true);
    run(sim, 200, { ...aimAt(sim, s.braziers[0][0], s.braziers[0][1], s.braziers[0][2]), primary: true }); expect(w.get(...s.braziers[0])).not.toBe(0);
  });
  it("needs a Wayspark, wakes the Dimming, and is won by lighting all four braziers", () => {
    const { sim, w } = ready(), s = sim.waylamps[0]; go(sim, s.x + 0.5, s.z + 0.5, 2.6);
    touch(sim, s.x + 0.5, s.y + 0.4, s.z + 0.5); expect(s.state).toBe("dark");
    sim.player.slots[4] = { item: "wayspark", count: 1 }; touch(sim, s.x + 0.5, s.y + 0.4, s.z + 0.5); expect(s.state).toBe("awake"); expect(sim.player.slots[4]).toBeNull(); expect(sim.creatures.some((c) => c.kind === "dimming")).toBe(true);
    let snuffed = 0, ticks = 0; sim.drain();
    while (s.state === "awake" && ticks < 60 * 240) {
      const dark = s.braziers.filter((b) => isDimmed(w.get(...b))).sort((a, b) => Math.hypot(a[0] - sim.player.x, a[2] - sim.player.z) - Math.hypot(b[0] - sim.player.x, b[2] - sim.player.z)), t0 = sim.tick;
      if (dark.length) { const [x, y, z] = dark[0]; go(sim, x + 0.5, z + 0.5, 2.2); touch(sim, x + 0.5, y + 0.5, z + 0.5, 116); } else run(sim, 1);
      for (const e of sim.drain()) if (e.type === "blockChanged" && e.by > 1 && isDimmed(e.edit.state)) snuffed++;
      ticks += sim.tick - t0;
    }
    expect(s.state).toBe("lit"); expect(w.get(s.x, s.y, s.z)).toBe(BLOCK.waylamp_lit); expect(ticks).toBeGreaterThan(60 * 12); expect(snuffed).toBeGreaterThan(0); expect(ticks).toBeLessThan(60 * 200); expect(sim.creatures.some((c) => c.kind === "dimming")).toBe(false);
    run(sim, 60); expect(sim.hud().waylampsLit).toBe(1); sim.dayTick = DAY_TICKS * 0.75; run(sim, 6); expect(sim.hush).toBeLessThan(0.1);
  });
  it("snuffs a brazier if left alone, cannot be killed, and calms down when the maker leaves", () => {
    const { sim, w } = ready(), s = sim.waylamps[0]; s.state = "awake"; s.sparked = true; const c = sim.addCreature("dimming", s.x, s.y + 6, s.z); c.herd = 0; c.mood = "circle"; c.clock = 1;
    const b = s.braziers[0]; sim.setBlock(b[0], b[1], b[2], BLOCK.brazier, 1); for (let i = 0; i < 1500; i++) { sim.player.shield = 5; sim.step(); } expect(isDimmed(w.get(...b))).toBe(true);
    for (let i = 0; i < 40; i++) sim.strike(c, 20, 0, 0, true); expect(sim.creatures).toContain(c); expect(c.mood).toBe("reel");
    sim.player.x = 60; run(sim, 60 * 9); expect(s.state).toBe("dark"); expect(sim.creatures).not.toContain(c); expect(s.sparked).toBe(true);
  });
});

describe("guide", () => {
  it("leads through the first evening, one goal at a time, and skips what is already done", () => {
    const sim = newSim(), ids: string[] = []; const now = () => { run(sim, 20); const g = sim.hud().guide!; ids.push(g.id); return g; }, { made, placedOf, smelted } = sim.stats;
    expect(now()).toMatchObject({ id: "wood", have: 0, need: 4 }); sim.gained("oak_log", 2); expect(now()).toMatchObject({ id: "wood", have: 2 }); sim.gained("birch_log", 2);
    expect(now().id).toBe("table"); placedOf.crafting_table = 1; expect(now().id).toBe("pickaxe"); made.wood_pickaxe = 1; expect(now().id).toBe("stone"); made.stone_pickaxe = 1;
    expect(now().id).toBe("torches"); made.torch = 4; expect(now().id).toBe("shelter"); sim.stats.roofed = 1; expect(now().id).toBe("bed"); placedOf.bed = 1;
    // The night is only spoken of when it comes.
    expect(now().id).toBe("furnace"); sim.dayTick = DAY_TICKS * 0.49; expect(now().id).toBe("night"); sim.stats.dawns = 1; expect(now().id).toBe("furnace"); placedOf.furnace = 1; expect(now().id).toBe("meal");
    // Whoever has iron before the first cooked meal is not asked to find it again.
    smelted.iron_ingot = 1; made.iron_pickaxe = 1; sim.stats.worn = 1; smelted.cooked_beef = 1; expect(now().id).toBe("bow");
    made.bow = 1; made.arrow = 4; sim.gained("diamond", 3); made.diamond_pickaxe = 1; expect(now().id).toBe("spark"); made.wayspark = 1;
    const g = now(); expect(g.id).toBe("first_lamp"); expect(g.marker).not.toBeNull(); sim.waylamps[0].state = "lit"; expect(now().id).toBe("wayside"); sim.waylamps[1].state = "lit"; expect(now().id).toBe("all_lamps"); for (const w of sim.waylamps) w.state = "lit";
    // This world knows no hall. The second act waits for one instead of running past its own goals.
    for (let i = 0; i < 5; i++) expect(now()).toMatchObject({ id: "lights_home", marker: null, done: false });
    expect(newSim(new FakeWorld(), "workshop").hud().guide).toBeNull();
  });
});
