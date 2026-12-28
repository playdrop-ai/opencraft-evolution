/**
 * What the second look at act two added: a guide that waits for a hall it does not know, a story that belongs to the world,
 * old camps beside the trails, wins with hardly a flame lost, a second bundle of Glow Shot, a lesson in gliding, a way out of
 * solid rock, and the small signs for picture and sound.
 */
import { describe, expect, it, vi } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { GOAL_TEXT, NOTICE_TEXT } from "../src/content/story";
import { Sim, isDimmed, landAround, rescue, type SimCue } from "../src/sim";
import { blocked } from "../src/sim/body";
import { countOf } from "../src/sim/inventory";
import { strikeDeep } from "../src/sim/creatures/deepstorm";
import { lidOpen } from "../src/sim/deep";
import { dropAhead } from "../src/sim/lesson";
import { MOST_CUES } from "../src/sim/cues";
import { walledIn } from "../src/sim/rescue";
import { DEEP, deepLamp, proudWins } from "../src/sim/ring";
import { BODY, BOW, DEEP_STORM, LESSON, STORM, seconds } from "../src/sim/tuning";
import { V_DIMMED, setDimmed } from "../src/sim/variants";
import { stormHaste, type WaylampSite } from "../src/sim/waylamps";
import { World } from "../src/world";
import { FLOOR, FakeWorld, aimAt, newSim, press, run } from "./sim-fake-world";

/** The real land around the camp, with some Waylamps burning. */
function camp(seed: number, lit = 4): { w: World; sim: Sim } {
  const w = new World(seed); w.load(0, 0, 3);
  const sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
  run(sim, 6);
  sim.waylamps.slice(0, lit).forEach((l) => { l.state = "lit"; l.raised = true; });
  run(sim, 30);
  return { w, sim };
}
const put = (sim: Sim, x: number, y: number, z: number) => { const p = sim.player; p.x = p.px = x; p.y = p.py = p.peak = y; p.z = p.pz = z; p.vx = p.vy = p.vz = 0; };
const goal = (sim: Sim) => { sim.notice = null; return sim.hud().guide!; };
/** A site that needs no walk and no Wayspark: its storm is awake and all its braziers are dark. */
function site(lit = 0): { sim: Sim; w: FakeWorld; s: WaylampSite } {
  const w = new FakeWorld(21), sim = newSim(w, "journey", [{ x: 0, y: 0, z: -14 }, { x: 900, y: 43, z: 900 }, { x: 950, y: 43, z: 900 }, { x: 1000, y: 43, z: 900 }]);
  run(sim, 10);
  for (let i = 1; i <= lit; i++) { sim.waylamps[i].state = "lit"; sim.waylamps[i].raised = true; }
  sim.drainCues();
  return { sim, w, s: sim.waylamps[0] };
}
const light = (sim: Sim, w: FakeWorld, s: WaylampSite) => { for (const b of s.braziers) if (isDimmed(w.get(...b))) sim.setBlock(b[0], b[1], b[2], setDimmed(w.get(...b), false), 1); };

describe("the guide waits instead of skipping", () => {
  /** The world of a guest whose network layer does not pass the hall, the trails and the landmarks on. */
  function blind(seed = 42): { sim: Sim } {
    const w = new World(seed); w.load(0, 0, 3);
    const world = new Proxy(w, { get: (t, k) => (k === "deep" || k === "roads" || k === "landmarks" ? undefined : typeof Reflect.get(t, k, t) === "function" ? (Reflect.get(t, k, t) as () => unknown).bind(t) : Reflect.get(t, k, t)) });
    const sim = new Sim({ world, spawn: w.spawn, waylamps: w.waylamps }); run(sim, 6);
    for (const l of sim.waylamps) { l.state = "lit"; l.raised = true; }
    return { sim };
  }
  it("holds the first goal of act two while nobody knows the hall", () => {
    const { sim } = blind(); run(sim, 120);
    expect(goal(sim)).toMatchObject({ id: "lights_home", marker: null, done: false });
    // The room tells of the fifth lamp. That alone is enough to go on from here.
    sim.allLamps.push({ index: DEEP, x: 0, y: 14, z: 0, state: "dark", raised: true, sparked: false, braziers: [], away: 0 });
    run(sim, 30); expect(goal(sim).id).toBe("glow_arrows");
  });
  it("shows every goal of act two in turn, with places to go", () => {
    const { w, sim } = camp(321), d = w.deep, seen: string[] = [], now = () => { run(sim, 18); const g = goal(sim); seen.push(g.id); return g; };
    put(sim, 40.5, w.top(40, 0) + 1, 0.5); sim.goal = 0;
    expect(now().id).toBe("lights_home"); expect(goal(sim).marker).not.toBeNull();
    put(sim, w.spawn.x, w.spawn.y, w.spawn.z); now(); sim.stats.made.glow_arrow = 18; now(); sim.stats.made.wayspark = 5; now(); sim.stats.found.umbrite = 3; for (let y = d.lid.low; y <= d.lid.high; y++) sim.setBlock(d.x, y, d.z, 0, 1); now();
    put(sim, d.x + 4.5, d.y + 1, d.z + 0.5); sim.player.home = { x: d.hammock.x + 0.5, y: d.hammock.y + 0.6, z: d.hammock.z + 0.5 }; now();
    expect(seen).toEqual(["lights_home", "glow_arrows", "last_spark", "lid", "descend", "deep_lamp"]);
  });
});

describe("the lid, for whoever has umbrite already", () => {
  it("is still asked for, with the place to dig, until there is a way through it", () => {
    const { w, sim } = camp(5), d = w.deep; sim.goal = 0;
    Object.assign(sim.stats.made, { diamond_pickaxe: 1, bow: 1, glow_arrow: 18, wayspark: 5 }); sim.gained("umbrite", 7); run(sim, 18);
    const g = goal(sim); expect([g.id, g.marker!.y]).toEqual(["lid", d.plate.y]); expect(g.have).toBeLessThan(g.need);
    // A hole that does not lead all the way through changes nothing, and nobody is told more while the camp is out of sight.
    for (let y = d.lid.high; y > d.lid.low; y--) sim.setBlock(d.x, y, d.z, 0, 1); run(sim, 18); expect(goal(sim).id).toBe("lid");
    const loaded = vi.spyOn(w, "isLoaded").mockReturnValue(false), get = vi.spyOn(w, "get").mockReturnValue(0); expect(lidOpen(sim)).toBe(false); loaded.mockRestore(); get.mockRestore();
    sim.setBlock(d.x, d.lid.low, d.z, 0, 1); run(sim, 18); expect(goal(sim).id).toBe("descend");
  });
});

describe("a story that belongs to the world", () => {
  it("asks nobody for wood once all four Waylamps burn", () => {
    const { sim } = camp(322); sim.goal = 0; run(sim, 18);
    expect(["lights_home", "glow_arrows"]).toContain(goal(sim).id);
  });
  it("counts what others did below, and leaves a weapon and the way down to everybody", () => {
    const { sim } = camp(322), w = deepLamp(sim)!; sim.goal = 0; w.met = true; run(sim, 18); expect(goal(sim).id).toBe("glow_arrows");
    sim.stats.made.glow_arrow = 18; run(sim, 18); expect(goal(sim).id).toBe("last_spark");
    w.sparked = true; run(sim, 18); expect(goal(sim).id).toBe("descend");
    w.state = "lit"; run(sim, 18); expect(goal(sim)).toMatchObject({ id: "free", done: true });
  });
  it("never asks for a thing whose card is hidden: whoever joins late sees the cards the goal speaks of", () => {
    const { sim } = camp(322), w = deepLamp(sim)!; sim.goal = 0; sim.cards.clear(); sim.seen.clear(); w.met = true; run(sim, 18);
    expect(goal(sim).id).toBe("glow_arrows"); expect(sim.cards.has("glow_arrow")).toBe(true);
    expect(sim.cards.has("wayspark")).toBe(false); sim.stats.made.glow_arrow = 18; run(sim, 18); expect(goal(sim).id).toBe("last_spark"); expect(sim.cards.has("wayspark")).toBe(true);
  });
  it("asks nobody for a lid that is behind them: whoever comes down through a friend's hole goes on from there", () => {
    const { w, sim } = camp(322), d = w.deep, at = deepLamp(sim)!; sim.goal = 0;
    Object.assign(sim.stats.made, { diamond_pickaxe: 1, bow: 1, glow_arrow: 18, wayspark: 5 }); run(sim, 18); expect(goal(sim).id).toBe("lid");
    put(sim, d.x + 4.5, d.y + 1, d.z + 0.5); run(sim, 18); expect(countOf(sim.player.slots, "umbrite")).toBe(0); expect(at.met).toBe(true);
    expect(goal(sim).id).toBe("descend"); expect(goal(sim).marker!.y).toBeLessThan(d.lid.low);
    // What the lamp takes is not forgotten: it says so itself, and where to find it.
    expect(NOTICE_TEXT.deep_needs.en).toMatch(/umbrite.*lid/i); expect(NOTICE_TEXT.deep_needs.fr).toMatch(/umbrites.*couvercle/i);
  });
  it("still teaches a guest from the start while the first act is open", () => { const { sim } = camp(322, 2); sim.goal = 0; run(sim, 18); expect(goal(sim).id).toBe("wood"); });
});

describe("old camps beside the trails", () => {
  it("stand half way once the first Waylamp burns, answer to a touch, and keep part of a Wayspark", () => {
    const w = new World(323), road = w.roads[1], at = road[road.length >> 1]; w.load(at.x, at.z, 3);
    const sim = new Sim({ world: w, spawn: { x: at.x + 3.5, y: at.y + 2, z: at.z + 0.5 }, waylamps: w.waylamps }), s = sim.waylamps[1];
    sim.player.flying = false; run(sim, 60); expect(s.camp).toBeUndefined();
    sim.waylamps[0].state = "lit"; sim.waylamps[0].raised = true; run(sim, 30);
    const c = s.camp!; expect(c).toBeDefined(); expect(c.found).toBe(false); expect(isDimmed(w.get(c.x, c.y, c.z))).toBe(true); expect(c.box).not.toBeNull(); expect(blockDef(w.get(...c.box!)).key).toBe("chest");
    sim.goal = Object.keys(GOAL_TEXT).indexOf("wayside"); run(sim, 18); expect(goal(sim).id).toBe("wayside"); expect(goal(sim).marker).toMatchObject({ x: c.x + 0.5, z: c.z + 0.5 });
    put(sim, c.x + 1.5, c.y, c.z + 1.5); sim.drainCues(); sim.setBlock(c.x, c.y, c.z, setDimmed(w.get(c.x, c.y, c.z), false), sim.player.id); run(sim, 12);
    expect(c.found).toBe(true); expect(sim.hud().notice?.id).toBe("waycamp_lit"); expect(sim.drainCues().some((k) => k.type === "waycampLit" && k.lamp === 1)).toBe(true);
    const box = sim.containerAt(...c.box!); expect(box.filter(Boolean).length).toBeGreaterThan(3); for (const [item, n] of [["bread", 1], ["torch", 3]] as const) expect(countOf(box, item), item).toBeGreaterThanOrEqual(n);
    run(sim, 18); expect(goal(sim).id).toBe("next_spark"); sim.player.slots[0] = { item: "wayspark", count: 1 }; run(sim, 18); expect(goal(sim).id).toBe("all_lamps");
    // One camp to a trail, also for a room that has forgotten about it.
    const lamps = sim.lamps.size; s.camp = undefined; run(sim, 30); expect(s.camp).toMatchObject({ x: c.x, y: c.y, z: c.z, found: true, box: c.box }); expect(sim.lamps.size).toBe(lamps);
  });
  it("stand on two stones where a trail crosses water", () => {
    const w = new World(403), road = w.roads[2], at = road[road.length >> 1], sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
    w.load(at.x, at.z, 4); const y = at.y, mid = road.length >> 1;
    // Every spot it would try is under water, down to where it no longer looks.
    for (const r of road.slice(mid - 3, mid + 4)) for (let x = r.x - 2; x <= r.x + 2; x++) for (let z = r.z - 2; z <= r.z + 2; z++) for (let h = r.y - 5; h <= r.y + 6; h++) w.setBlock(x, h, z, h <= r.y ? BLOCK.water : 0);
    sim.waylamps[0].state = "lit"; sim.waylamps[0].raised = true;
    put(sim, at.x + 0.5, y + 30, at.z + 0.5); sim.player.shield = 999; run(sim, 24); const c = sim.waylamps[2].camp!; expect(c).toBeDefined();
    for (const [x, h, z] of [[c.x, c.y, c.z], c.box!]) { expect(blockDef(w.get(x, h - 1, z)).solid).toBe(true); expect(blockDef(w.get(x, h - 2, z)).key).toBe("water"); }
  });
  // One world to a test: loading land is slow, and the runner wants to hear from its workers in between.
  for (const seed of [301, 302, 303]) it(`find ground on every trail of world ${seed}`, () => {
    const w = new World(seed), sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }); sim.waylamps[0].state = "lit"; sim.waylamps[0].raised = true;
    for (const i of [1, 2, 3]) {
      const road = w.roads[i], at = road[road.length >> 1]; w.load(at.x, at.z, 2); sim.creatures = []; put(sim, at.x + 0.5, at.y + 30, at.z + 0.5); sim.player.shield = 999;
      run(sim, 24); const c = sim.waylamps[i].camp; expect(c, `trail ${i}`).toBeDefined(); expect(c!.box, `chest on trail ${i}`).not.toBeNull();
    }
  });
});

describe("a proud win", () => {
  it("gives the Wayspark back, is remembered, and hurries later storms", () => {
    const { sim, w, s } = site(); s.state = "awake"; s.sparked = true; const next = sim.waylamps.find((k) => k !== s && k.state === "dark")!, calm = stormHaste(sim, next);
    light(sim, w, s); run(sim, 6); expect(s.state).toBe("lit"); expect(s.proud).toBe(true); expect(proudWins(sim)).toBe(1);
    expect(sim.drops.filter((d) => d.item === "wayspark").reduce((n, d) => n + d.count, 0) + countOf(sim.player.slots, "wayspark")).toBe(1); expect(sim.hud().notice?.id).toBe("proud_win");
    expect(stormHaste(sim, next)).toBeCloseTo((calm + 0.22) * (1 + STORM.proud)); expect(sim.almanac().find((e) => e.id === "proud_ring")).toMatchObject({ have: 1, need: 4 });
  });
  it("allows one lost flame at the first lamp, two at the second, four at the third and six at the last", () => {
    for (const [lit, tired, proud] of [[0, 1, true], [0, 2, false], [1, 2, true], [1, 3, false], [2, 4, true], [2, 5, false], [3, 6, true], [3, 7, false]] as const) {
      const { sim, w, s } = site(lit); s.state = "awake"; s.sparked = true; s.tired = tired; light(sim, w, s); run(sim, 6); expect(s.state).toBe("lit"); expect(!!s.proud, `${tired} lost with ${lit} lit`).toBe(proud);
    }
  });
  it("is not one after more than that: nothing comes back, and nothing gets harder", () => {
    const { sim, w, s } = site(); s.state = "awake"; s.sparked = true; s.tired = 2; const next = sim.waylamps.find((k) => k !== s && k.state === "dark")!, calm = stormHaste(sim, next);
    light(sim, w, s); run(sim, 6); expect(s.state).toBe("lit"); expect(s.proud).toBeUndefined(); expect(sim.drops.some((d) => d.item === "wayspark")).toBe(false); expect(stormHaste(sim, next)).toBeCloseTo(calm + 0.22);
  });
  it("leaves slow hands in peace, also in a world where a friend won the lamps before", () => {
    const { sim } = site(3), last = sim.waylamps.find((k) => k.state !== "lit")!, plain = 0.8 + 3 * 0.22; for (const k of sim.waylamps) if (k !== last) k.proud = true;
    last.tired = 6; expect(stormHaste(sim, last)).toBeCloseTo(plain * (1 + 3 * STORM.proud)); last.tired = 7; expect(stormHaste(sim, last)).toBeCloseTo(plain);
  });
  it("makes the gusts of later storms bite, for quick hands only and only while the win can still be proud", () => {
    /** What one gust in the open costs at the last lamp. */
    const gust = (proud: number, tired: number): number => {
      const { sim } = site(), last = sim.waylamps[0], p = sim.player; for (const k of sim.waylamps) if (k !== last) { k.state = "lit"; k.raised = true; k.proud = k.index <= proud; }
      last.state = "awake"; last.sparked = true; last.tired = tired; const c = sim.addCreature("dimming", last.x + 0.5, last.y + 2, last.z + 0.5); c.herd = 0; c.mood = "gust"; c.clock = 0.1; c.tx = c.x; c.ty = c.y; c.tz = c.z;
      put(sim, last.x + 0.5, last.y, last.z + 4.5); p.health = 20; p.food = 10; p.shield = 0; for (let i = 0; i < 12; i++) sim.step(press({})); return 20 - p.health;
    };
    const plain = gust(0, 0); expect(plain).toBeGreaterThan(1); expect(gust(0, 9)).toBeCloseTo(plain);
    expect(gust(3, 0)).toBeCloseTo(plain * (1 + 3 * STORM.bite)); expect(gust(1, 6)).toBeCloseTo(plain * (1 + STORM.bite)); expect(gust(3, 7)).toBeCloseTo(plain);
    // Four of them in the open are enough to faint, one never is.
    expect(gust(3, 0) * 4).toBeGreaterThan(20); expect(gust(3, 0)).toBeLessThan(8);
  });
  it("says so after the news that the ring is whole, not instead of it", () => {
    const { sim } = camp(324, 3), last = sim.waylamps[3]; last.state = "awake"; last.raised = true; last.braziers = [[2, 70, 2], [3, 70, 2], [2, 70, 3], [3, 70, 3]];
    for (const b of last.braziers) sim.setBlock(b[0], b[1], b[2], BLOCK.lantern, 1);
    run(sim, 6); expect(last.state).toBe("lit"); expect(sim.hud().notice?.id).toBe("ring_whole"); run(sim, seconds(6)); expect(sim.hud().notice?.id).toBe("proud_last");
  });
});

describe("Glow Shot that runs out", () => {
  function hall(): { sim: Sim; w: World; deep: WaylampSite } {
    const { sim, w } = camp(325), deep = deepLamp(sim)!; put(sim, 0.5, deep.y - 1, 4.5); run(sim, 6); sim.creatures = []; deep.state = "awake"; deep.sparked = true;
    sim.player.slots[0] = { item: "bow", count: 1 }; sim.player.slot = 0; return { sim, w, deep };
  }
  /** Draws the bow all the way, straight up, and lets go. */
  const loose = (sim: Sim) => { for (let i = 0; i <= 60 * BOW.full; i++) { sim.player.shield = 99; sim.step(press({ pitch: 1.2, secondary: true, slot: 0 })); } sim.step(press({ pitch: 1.2, slot: 0 })); };
  it("says that gold flames stay and more is needed, at the last shot and at an empty hand", () => {
    const { sim } = hall(), p = sim.player; p.slots[1] = { item: "glow_arrow", count: 1 }; run(sim, 40); sim.notice = null;
    loose(sim); expect(countOf(p.slots, "glow_arrow")).toBe(0); expect(sim.hud().notice?.id).toBe("out_of_glow");
    run(sim, 60); sim.notice = null; loose(sim); expect(sim.hud().notice?.id).toBe("out_of_glow");
  });
  it("is not wasted without a word: three shots through the storm and a line says when they count", () => {
    const { sim, deep } = hall(), c = sim.addCreature("dimming", 0.5, deep.y + 6, 0.5); c.herd = DEEP; c.mood = "circle"; sim.notice = null;
    for (let i = 0; i < 3; i++) { expect(sim.hud().notice).toBeNull(); strikeDeep(sim, c, 3, true); }
    expect(sim.hud().notice?.id).toBe("shot_through"); sim.notice = null; strikeDeep(sim, c, 3, true); expect(sim.hud().notice).toBeNull();
    // A blow that counts wipes the slate.
    const [x, y, z] = deep.braziers[0]; Object.assign(c, { mood: "gather", stuck: 0, x: x + 0.5, y: y + 1, z: z + 0.5 }); strikeDeep(sim, c, 1, true); expect(deep.vain).toBe(0);
  });
  it("comes once more from the storm itself when it splits, beside the old bed", () => {
    const { sim, w, deep } = hall(), h = w.deep.hammock; run(sim, 6);
    for (const i of [0, 1]) sim.setBlock(...deep.braziers[i], BLOCK.waylamp_lit, 1);
    run(sim, 6); const bundle = sim.drops.filter((d) => d.item === "glow_arrow"); expect(bundle.reduce((n, d) => n + d.count, 0)).toBe(DEEP_STORM.bundle); expect(sim.hud().notice?.id).toBe("storm_sheds");
    run(sim, 120); const d = sim.drops.find((k) => k.item === "glow_arrow")!; expect(Math.hypot(d.x - h.x, d.z - h.z)).toBeLessThan(4); expect(Math.abs(d.y - h.y)).toBeLessThan(3);
    // Another try finds the storm split again, but no second bundle.
    sim.drops = []; sim.creatures = []; run(sim, 12); expect(sim.creatures.filter((c) => c.kind === "dimming").length).toBe(2); expect(sim.drops.length).toBe(0);
  });
});

describe("the lesson in gliding", () => {
  function ledge(deep: number): Sim {
    const w = new FakeWorld(9); for (let x = -3; x <= 3; x++) for (let z = -2; z <= 3; z++) for (let y = FLOOR + 1; y <= FLOOR + deep; y++) w.put(x, y, z, "stone");
    const sim = newSim(w); put(sim, 0.5, FLOOR + deep + 1, -0.9); sim.player.ground = true; sim.player.slots[20] = { item: "glider", count: 1 }; sim.creatures = []; return sim;
  }
  it("comes at a clear step that is worth it and safe, and not at others", () => {
    for (const [deep, told] of [[2, false], [LESSON.least + 1, true], [LESSON.most, true], [LESSON.most + 4, false]] as const) {
      const sim = ledge(deep); for (let i = 0; i < 40; i++) { sim.creatures = []; sim.step(press({ yaw: 0 })); }
      expect(sim.stats.sailTold ?? 0, `a step of ${deep}`).toBe(told ? 1 : 0); expect(sim.hud().notice?.id === "sail").toBe(told); expect(dropAhead(sim) > 0).toBe(told);
      sim.player.yaw = Math.PI; expect(dropAhead(sim)).toBe(0);
    }
    const bare = ledge(LESSON.most); bare.player.slots[20] = null; run(bare, 60); expect(bare.stats.sailTold).toBe(0);      // nothing to say to somebody without one
  });
  it("stops once somebody has glided, and never costs a faint", () => {
    const sim = ledge(LESSON.most); run(sim, 30); expect(sim.stats.sailTold).toBe(1);
    // Off the edge without opening it: it hurts, no more.
    run(sim, 120, { moveZ: 1 }); expect(sim.stats.faints).toBe(0); expect(sim.player.health).toBeGreaterThanOrEqual(14);
    const other = ledge(LESSON.most); run(other, 30); for (let i = 0; i < 200; i++) other.step(press({ moveZ: 1, jump: other.player.y < FLOOR + LESSON.most + 0.9 && !other.player.ground })); expect(other.stats.sails).toBe(1); expect(other.player.health).toBe(20);
    put(other, 0.5, FLOOR + LESSON.most + 1, -0.9); run(other, seconds(LESSON.every) + 60); expect(other.stats.sailTold).toBe(1);
  });
});

describe("the first place", () => {
  it("is free for the whole body, also where the old wall of the camp stands", () => {
    for (let seed = 300; seed < 306; seed++) { const { sim, w } = camp(seed, 0), p = sim.player; expect(blocked(w, p.x, p.y, p.z, BODY.half, BODY.height), `world ${seed}`).toBe(false); expect(p.ground).toBe(true); }
  });
});

describe("a maker restored where nobody can stand", () => {
  const again = (sim: Sim, w: World): { s: Sim; w2: World } => { const w2 = new World(w.seed); w2.importEdits(w.exportEditsText()); w2.load(0, 0, 3); const s = new Sim({ world: w2, spawn: w2.spawn, waylamps: w2.waylamps }); s.restore(JSON.parse(JSON.stringify(sim.snapshot()))); return { s, w2 }; };
  const free = (s: Sim) => { const p = s.player; return !blocked(s.world, p.x, p.y, p.z, BODY.half, BODY.height) && !walledIn(s, p.x, p.y, p.z); };
  it("is set down in the nearest free place out of solid rock", () => {
    const { w, sim } = camp(326), top = w.top(20, 20); put(sim, 20.5, top - 2, 20.5); const { s } = again(sim, w); expect(free(s)).toBe(false);
    const from = { ...s.player }; run(s, 3); expect(free(s)).toBe(true); expect(Math.hypot(s.player.x - from.x, s.player.y - from.y, s.player.z - from.z)).toBeLessThan(9); expect(s.stats.faints).toBe(0);
    for (let i = 0; i < 120; i++) s.step(press({ moveZ: 1, jump: true })); expect(Math.hypot(s.player.x - from.x, s.player.z - from.z)).toBeGreaterThan(1);
  });
  it("goes home out of a pocket in rock that no tool opens", () => {
    const { w, sim } = camp(327), x = 30, z = 30, y = 20, home = { ...sim.player.home };
    for (let a = -11; a <= 11; a++) for (let b = -11; b <= 11; b++) for (let c = -11; c <= 11; c++) w.setBlock(x + a, y + b > 0 ? y + b : 1, z + c, Math.max(Math.abs(a), Math.abs(c)) === 0 && (b === 0 || b === 1) ? 0 : BLOCK.bedrock);
    put(sim, x + 0.5, y, z + 0.5); expect(walledIn(sim, x + 0.5, y, z + 0.5)).toBe(true);
    const { s } = again(sim, w); run(s, 3); expect(Math.hypot(s.player.x - home.x, s.player.z - home.z)).toBeLessThan(2); expect(free(s)).toBe(true);
  });
  it("goes home into the room, not onto its roof, when the room is only two blocks high", () => {
    const w = new FakeWorld(), sim = newSim(w), p = sim.player, G = FLOOR + 1;
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y < 3; y++) w.put(x, G + y, z, y === 2 || Math.max(Math.abs(x), Math.abs(z)) === 3 ? "stone_bricks" : "air");
    w.put(1, G, 0, "bed"); p.home = { x: 1.5, y: G + 0.6, z: 0.5 };
    for (let a = -11; a <= 11; a++) for (let b = -11; b <= 11; b++) for (let c = -11; c <= 11; c++) w.put(40 + a, 20 + b, c, a === 0 && c === 0 && (b === 0 || b === 1) ? "air" : "bedrock");
    put(sim, 40.5, 20, 0.5); expect(rescue(sim, p)).toBe("home"); expect(p.y).toBe(G); expect(Math.max(Math.abs(p.x - 0.5), Math.abs(p.z - 0.5))).toBeLessThan(2.5);
  });
  it("never lands in the closed hall: with nothing else near they go home, in either act", () => {
    for (const lit of [2, 4]) {
      const { w, sim } = camp(326, lit), d = w.deep, home = { ...sim.player.home };
      // Deep in rock beside the hall, where the floor of the hall is the nearest place to stand.
      const x = d.x - 20, y = d.y - 1; for (let a = -9; a <= 1; a++) for (let b = -9; b <= 9; b++) for (let c = -9; c <= 9; c++) if (y + b > 1 && Math.hypot(x + a - d.x, c) > 18.5 && w.get(x + a, y + b, d.z + c) !== BLOCK.bedrock) w.setBlock(x + a, y + b, d.z + c, BLOCK.stone);
      put(sim, x + 0.5, y, d.z + 0.5); const { s } = again(sim, w); run(s, 3);
      expect(free(s)).toBe(true); expect(Math.hypot(s.player.x - home.x, s.player.z - home.z), `${lit} lit: at ${s.player.x},${s.player.y},${s.player.z}`).toBeLessThan(2); expect(s.player.y).toBeGreaterThan(d.lid.high);
      expect(deepLamp(s)?.met).toBeFalsy();
      // Once the lid is open, or somebody has been down there, the hall is as good a place as any.
      if (lit < 4) continue;
      for (const how of ["met", "lid"] as const) {
        put(sim, x + 0.5, y, d.z + 0.5); if (how === "met") deepLamp(sim)!.met = true; else { deepLamp(sim)!.met = undefined; for (let k = d.lid.low; k <= d.lid.high; k++) sim.setBlock(d.x, k, d.z, 0, 1); }
        const back = again(sim, w).s; run(back, 3); expect(back.player.y, how).toBeLessThan(d.y + 9);
      }
    }
  }, 300_000);
  it("is left alone anywhere else, down to the hash", () => {
    const { w, sim } = camp(328); run(sim, 60, { moveZ: 1 }); const { s } = again(sim, w); expect(s.hash()).toBe(sim.hash());
    for (let i = 0; i < 300; i++) { sim.step(press({ moveZ: 1, yaw: 1 })); s.step(press({ moveZ: 1, yaw: 1 })); } expect(s.hash()).toBe(sim.hash());
    // In the hall, whose walls are bedrock, the shaft and the bricked doorway count as a way out.
    const d = w.deep; put(sim, d.x + 5.5, d.y + 1, d.z + 0.5); expect(walledIn(sim, sim.player.x, sim.player.y, sim.player.z)).toBe(false); expect(landAround(sim, 0, 0)).toBe(true); expect(rescue(sim, sim.player)).toBe("stays");
  });
});

describe("small signs for picture and sound", () => {
  const kinds = (c: SimCue[]) => new Set(c.map((k) => k.type));
  it("tell of a flame that holds, a storm that draws breath and one that tires", () => {
    const { sim, w, s } = site(); sim.player.slots[0] = { item: "wayspark", count: 1 }; put(sim, s.x + 0.5, s.y - 1, s.z + 3.2);
    sim.step(press({ ...aimAt(sim, s.x + 0.5, s.y + 0.4, s.z + 0.5), secondary: true })); expect(s.state).toBe("awake");
    const first = sim.drainCues(); expect(first.find((c) => c.type === "woken")).toMatchObject({ kind: "dimming" });
    const b = s.braziers[0]; sim.setBlock(...b, setDimmed(w.get(...b), false), 1); const got: SimCue[] = [];
    for (let i = 0; i < 60 * 40 && !(kinds(got).has("stormTires") && kinds(got).has("stormBreath")); i++) { sim.player.shield = 5; sim.player.health = 20; if (isDimmed(w.get(...b))) sim.setBlock(...b, setDimmed(w.get(...b), false), 1); sim.step(); got.push(...sim.drainCues()); }
    const tired = got.find((c) => c.type === "stormTires")!, breath = got.find((c) => c.type === "stormBreath")!; expect(tired).toMatchObject({ lamp: 0, tired: 1 }); expect(breath).toMatchObject({ lamp: 0 }); if (breath.type === "stormBreath") expect(breath.secs).toBeGreaterThan(0.3); if (tired.type === "stormTires") expect(tired.pace).toBeLessThan(1);
  });
  it("name the block under a step and under the pick", () => {
    const sim = newSim(); sim.drain(); sim.drainCues(); run(sim, 60, { moveZ: 1 }); const steps = sim.drainCues().filter((c) => c.type === "footfall"), said = sim.drain().filter((e) => e.type === "step"); expect(steps.length).toBe(said.length); expect(steps[0]).toMatchObject({ block: "grass_block" });
    run(sim, 30, { pitch: -1.5, primary: true }); const strokes = sim.drainCues().filter((c) => c.type === "digStroke"); expect(strokes.length).toBeGreaterThan(0); expect(strokes[0]).toMatchObject({ block: "grass_block" });
  });
  it("keep only the newest when nobody listens, and change nothing in the state", () => {
    const a = newSim(), b = newSim(); for (let i = 0; i < 3000; i++) { const input = press({ moveZ: 1, yaw: i / 200 }); a.step(input); b.step(input); b.drainCues(); } expect(a.hash()).toBe(b.hash()); expect(a.drainCues().length).toBe(MOST_CUES); expect(V_DIMMED).toBeGreaterThan(0);
  });
});
