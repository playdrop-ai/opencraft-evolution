/** The second act: the lights along the trails, the lid, the hall under the camp, its storm, and what changes for good. */
import { beforeAll, describe, expect, it } from "vitest";
import { DAY_TICKS, stateId } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT, TITLE_TEXT, type Line } from "../src/content/story";
import { NO_INPUT, Sim, isDimmed } from "../src/sim";
import { harm } from "../src/sim/vitals";
import { isLid } from "../src/sim/deep";
import { guideView } from "../src/sim/guide";
import { newStats } from "../src/sim/snapshot";
import { countOf } from "../src/sim/inventory";
import { DEEP, deepLamp, goldFlames, inRing, isGold } from "../src/sim/ring";
import { stormPace, type WaylampSite } from "../src/sim/waylamps";
import { BOW, DEEP_STORM } from "../src/sim/tuning";
import { World } from "../src/world";
import { Land } from "../server/land";
import { Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { aimAt, press, run } from "./sim-fake-world";

interface Hall { w: World; sim: Sim; deep: WaylampSite }
/** A world whose four Waylamps burn, with the maker in the camp. */
function ring(seed = 42, lit = 4): { w: World; sim: Sim } {
  const w = new World(seed); w.load(0, 0, 3);
  const sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
  run(sim, 6);
  sim.waylamps.slice(0, lit).forEach((l) => { l.state = "lit"; l.raised = true; });
  run(sim, 6);
  return { w, sim };
}
/** The same, down in the hall, with what the lamp asks for. The wardens are sent away. */
function below(seed = 42): Hall {
  const { w, sim } = ring(seed), deep = deepLamp(sim)!, p = sim.player;
  put(sim, 0.5, deep.y - 1, 4.5);
  run(sim, 6);
  sim.creatures = [];
  p.slots[0] = { item: "bow", count: 1 }; p.slots[1] = { item: "wayspark", count: 1 }; p.slots[2] = { item: "umbrite", count: 5 }; p.slots[3] = { item: "glow_arrow", count: 40 };
  return { w, sim, deep };
}
function put(sim: Sim, x: number, y: number, z: number): void { const p = sim.player; p.x = x; p.y = p.peak = y; p.z = z; p.vx = p.vy = p.vz = 0; p.ground = true; }
function wake(h: Hall): void { for (let i = 0; i < 4 && h.deep.state === "dark"; i++) { h.sim.step(press({})); h.sim.step(press({ ...aimAt(h.sim, h.deep.x + 0.5, h.deep.y + 0.5, h.deep.z + 0.5), secondary: true })); } }
const storms = (sim: Sim) => sim.creatures.filter((c) => c.kind === "dimming" && c.herd === DEEP);
/** Lets time pass without letting the maker faint. */
function hold(sim: Sim, ticks: number, until: () => boolean = () => false): boolean { for (let i = 0; i < ticks; i++) { if (until()) return true; sim.player.shield = 5; sim.step(press({})); } return until(); }
/** A straight Glow Shot from beside a brazier, or into the storm. */
function shine(sim: Sim, x: number, y: number, z: number): void { sim.addShot({ item: "glow_arrow", x: x - 3, y, z, vx: 26, vy: 0, vz: 0, damage: HIT, light: true, weight: 0, from: sim.player.id }); }
/** What a glow arrow from a bow drawn all the way does, before the storm feels it twice for its light. */
const HIT = 8;
const brazier = (h: Hall, i: number) => h.deep.braziers[i];
const lit = (h: Hall, i: number) => { const s = h.w.get(...brazier(h, i)); return !isDimmed(s); };
/** Lights flames and strikes the storms over them until `n` are gold. */
function gildUntil(h: Hall, n: number, most = 60 * 240): void {
  const { sim, deep } = h;
  for (let t = 0; t < most && goldFlames(sim, deep) < n; t++) {
    if (t % 30 === 0) {
      const dark = deep.braziers.findIndex((b) => isDimmed(h.w.get(...b)));
      if (dark >= 0 && !deep.braziers.some((b, i) => lit(h, i) && !isGold(sim, b))) shine(sim, brazier(h, dark)[0] + 0.5, brazier(h, dark)[1] + 0.4, brazier(h, dark)[2] + 0.5);
      for (const c of storms(sim)) if (c.mood === "gather") sim.strike(c, HIT, sim.player.x, sim.player.z, true);
    }
    hold(sim, 1);
  }
}

describe("the way home", () => {
  it("calls up the deep lamp when all four burn, not before, and shows it in the camp floor", () => {
    const three = ring(42, 3).sim; expect(deepLamp(three)).toBeUndefined(); expect(three.waylamps.length).toBe(4);
    const { w, sim } = ring(), d = w.deep; expect(deepLamp(sim)).toMatchObject({ index: DEEP, x: d.x, y: d.y, z: d.z, state: "dark" });
    expect(stateId(w.get(d.plate.x, d.plate.y, d.plate.z))).toBe(BLOCK.glow_crystal);
    for (const b of deepLamp(sim)!.braziers) { expect(stateId(w.get(...b))).toBe(BLOCK.brazier); expect(isDimmed(w.get(...b))).toBe(true); }
    expect(sim.hud().waylampsLit).toBe(4); expect(sim.hud().deepLit).toBe(false); expect(sim.hud().title?.id).toBe("trailkeeper");
  });
  it("lights lamps along the trail of a burning Waylamp, one after another", () => {
    const { w, sim } = ring(), near = w.roads.flat().filter((f) => Math.hypot(f.x, f.z) < 44); expect(near.length).toBeGreaterThan(0);
    const shining = () => near.filter((f) => [1, 2, 3, 0, -1, 4, -2].some((k) => stateId(w.get(f.x, f.y + k, f.z)) === BLOCK.lantern)).length, before = shining();
    run(sim, 48); const some = shining(); run(sim, 60 * 30); expect(before).toBeLessThan(near.length); expect(shining()).toBeGreaterThan(before); expect(shining()).toBeGreaterThanOrEqual(some);
  });
  it("keeps the lid shut for anything softer than Skysteel, and says so", () => {
    for (const [pick, opens] of [["iron_pickaxe", false], ["diamond_pickaxe", true]] as const) {
      const { w, sim } = ring(), d = w.deep; for (let y = d.lid.high + 1; y <= d.plate.y; y++) sim.setBlock(d.x, y, d.z, 0, 0);
      put(sim, d.x + 0.5, d.lid.high + 1, d.z + 0.5); sim.player.slots[0] = { item: pick, count: 1 };
      run(sim, 240, { pitch: -1.55, primary: true });
      expect(w.get(d.x, d.lid.high, d.z) === 0, pick).toBe(opens); expect(sim.hud().notice?.id === "lid_hard", pick).toBe(!opens);
      if (opens) expect(countOf(sim.player.slots, "umbrite") + sim.drops.filter((k) => k.item === "umbrite").length).toBeGreaterThan(0);
    }
  });
  it("glows over the whole lid and over nothing else, so that digging where it shines always works", () => {
    const { w, sim } = ring(), d = w.deep; let shining = 0;
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
      const glows = stateId(w.get(d.plate.x + x, d.plate.y, d.plate.z + z)) === BLOCK.glow_crystal, opens = isLid(sim, d.x + x, d.lid.high, d.z + z) && isLid(sim, d.x + x, d.lid.low, d.z + z);
      expect(glows, `${x},${z}`).toBe(opens); if (glows) shining++;
    }
    expect(shining).toBeGreaterThanOrEqual(5);
  });
  it("tells whoever digs beside the lid why nothing gives way there, and where it does", () => {
    const { w, sim } = ring(), d = w.deep, x = d.x + 2, z = d.z + 2; for (let y = d.lid.high + 1; y <= d.plate.y; y++) sim.setBlock(x, y, z, 0, 0);
    put(sim, x + 0.5, d.lid.high + 1, z + 0.5); sim.player.slots[0] = { item: "diamond_pickaxe", count: 1 };
    run(sim, 60, { pitch: -1.55, primary: true }); expect(w.get(x, d.lid.high, z)).not.toBe(0); expect(sim.hud().notice?.id).toBe("lid_beside");
    // Anywhere else bedrock is only rock, and inside the hall nobody needs to hear about a lid.
    sim.notice = null; put(sim, d.x + 4.5, d.y, d.z + 0.5); run(sim, 6); const wall = Math.floor(d.y + 1); let hit = false;
    for (let i = 0; i < 400 && !hit; i++) { sim.step(press({ ...aimAt(sim, d.x + 14.5, wall + 0.5, d.z + 14.5), primary: true, moveZ: 1 })); hit = !!sim.aim && stateId(w.get(sim.aim.x, sim.aim.y, sim.aim.z)) === BLOCK.bedrock; }
    run(sim, 30, { primary: true, yaw: sim.player.yaw, pitch: sim.player.pitch }); expect(sim.hud().notice?.id).not.toBe("lid_beside");
  });
  it("never locks anybody in: the hall has a bricked-up doorway", () => {
    const w = new World(42); w.load(0, 0, 3); const d = w.deep; let bricks = 0;
    for (let x = 14; x < 22; x++) for (let y = d.y - 1; y < d.y + 3; y++) for (let z = -2; z <= 2; z++) if (stateId(w.get(x, y, z)) === BLOCK.stone_bricks) bricks++;
    expect(bricks).toBeGreaterThanOrEqual(9);
  });
});

describe("the storm around the deep lamp", () => {
  it("wants a Wayspark and three umbrite, once", () => {
    const h = below(), p = h.sim.player; p.slots[2] = { item: "umbrite", count: 2 };
    wake(h); expect(h.deep.state).toBe("dark"); expect(h.sim.hud().notice?.id).toBe("deep_needs"); expect(countOf(p.slots, "wayspark")).toBe(1);
    p.slots[2] = { item: "umbrite", count: 5 }; wake(h); expect(h.deep.state).toBe("awake"); expect(countOf(p.slots, "wayspark")).toBe(0); expect(countOf(p.slots, "umbrite")).toBe(2);
    run(h.sim, 6); expect(storms(h.sim).length).toBe(1);
  });
  it("lets Glow Shot light a brazier it hits squarely, and Shale Shot not", () => {
    for (const light of [false, true]) {
      const h = below(), [x, y, z] = brazier(h, 0); wake(h);
      h.sim.addShot({ item: light ? "glow_arrow" : "arrow", x: x - 3, y: y + 0.4, z: z + 0.5, vx: 26, vy: 0, vz: 0, damage: 2, light, weight: 0, from: h.sim.player.id });
      hold(h.sim, 30); expect(lit(h, 0)).toBe(light);
    }
  });
  it("takes a flame that nobody defends, tires, and leaves Glow Shot behind", () => {
    const h = below(), [x, y, z] = brazier(h, 0); wake(h); shine(h.sim, x + 0.5, y + 0.4, z + 0.5); hold(h.sim, 30); expect(lit(h, 0)).toBe(true);
    const pace = stormPace(h.deep); expect(hold(h.sim, 60 * 20, () => !lit(h, 0))).toBe(true);
    expect(h.deep.tired).toBe(1); expect(stormPace(h.deep)).toBeLessThan(pace); expect(h.sim.drops.find((d) => d.item === "glow_arrow")?.count).toBe(DEEP_STORM.spits);
  });
  it("only feels a blow while it bends over a flame, and that flame stays gold", () => {
    const h = below(), [x, y, z] = brazier(h, 0); wake(h); hold(h.sim, 12); const c = storms(h.sim)[0];
    for (let i = 0; i < 20; i++) h.sim.strike(c, 18, 0, 0, true); expect(goldFlames(h.sim, h.deep)).toBe(0); expect(h.sim.creatures).toContain(c);
    shine(h.sim, x + 0.5, y + 0.4, z + 0.5); expect(hold(h.sim, 60 * 20, () => c.mood === "gather" && Math.hypot(c.x - x - 0.5, c.z - z - 0.5) < 1)).toBe(true);
    h.sim.strike(c, HIT, 0, 0, true); expect(isGold(h.sim, brazier(h, 0))).toBe(true); expect(c.mood).toBe("reel"); expect(h.sim.hud().notice?.id).toBe("flame_gold");
    // Walking away calls the storm off. The gold flame is still there, and the next try costs nothing.
    put(h.sim, 60, 60, 60); h.sim.player.flying = true; hold(h.sim, 60 * 10); expect(h.deep.state).toBe("dark"); expect(goldFlames(h.sim, h.deep)).toBe(1); expect(h.deep.sparked).toBe(true);
  });
  it("wears thin after more flames than practised hands lose: it bends longer, sheds more and gives way sooner", () => {
    /** One undefended flame against a storm that has put out `tired` already: seconds it bends, and Glow Shot that falls. */
    const watch = (tired: number) => {
      const h = below(), [x, y, z] = brazier(h, 0); wake(h); h.deep.tired = tired; shine(h.sim, x + 0.5, y + 0.4, z + 0.5);
      const c = () => storms(h.sim)[0], over = () => !!c() && c().mood === "gather" && Math.hypot(c().x - x - 0.5, c().z - z - 0.5) < 1.2;
      expect(hold(h.sim, 60 * 40, over)).toBe(true); const from = h.sim.tick; expect(hold(h.sim, 60 * 40, () => !lit(h, 0))).toBe(true);
      return { bends: (h.sim.tick - from) / 60, falls: h.sim.drops.filter((d) => d.item === "glow_arrow").reduce((n, d) => n + d.count, 0), said: h.sim.hud().notice?.id };
    };
    const worn = DEEP_STORM.worn, fresh = watch(0), used = watch(worn - 1), old = watch(worn + DEEP_STORM.wear);
    // The best and the casual bot lose four flames at most. For them nothing changes.
    expect(worn).toBeGreaterThan(4); expect(fresh.falls).toBe(DEEP_STORM.spits); expect(used.falls).toBe(DEEP_STORM.spits);
    expect(old.falls).toBeGreaterThanOrEqual(DEEP_STORM.spits + 3); expect(old.bends).toBeGreaterThan(used.bends * 1.6); expect(old.bends).toBeLessThan(14);
    // It says so once, on the flame that wears it thin.
    expect(watch(worn).said).toBe("storm_worn"); expect(used.said).not.toBe("storm_worn"); expect(old.said).not.toBe("storm_worn");
    /** Glow Shot of a Shale Slingbow that the last flame takes. */
    const last = (tired: number) => {
      const h = below(); wake(h); gildUntil(h, 3); h.deep.tired = tired; let hits = 0;
      for (let t = 0; t < 60 * 120 && goldFlames(h.sim, h.deep) < 4; t++) {
        const dark = h.deep.braziers.findIndex((b) => isDimmed(h.w.get(...b)));
        if (t % 30 === 0 && dark >= 0) shine(h.sim, brazier(h, dark)[0] + 0.5, brazier(h, dark)[1] + 0.4, brazier(h, dark)[2] + 0.5);
        const c = storms(h.sim).find((o) => o.mood === "gather"); if (t % 40 === 0 && c && c.carried !== undefined) { const from = c.carried; h.sim.strike(c, HIT, 0, 0, true); if (c.carried !== from || goldFlames(h.sim, h.deep) === 4) hits++; }
        hold(h.sim, 1);
      }
      expect(goldFlames(h.sim, h.deep)).toBe(4); return hits;
    };
    expect(last(4)).toBeGreaterThanOrEqual(4); expect(last(worn + DEEP_STORM.wear)).toBeLessThanOrEqual(3);
  }, 300_000);
  describe("after a visit that was lost", () => {
    /** Leaves the hall until the storm settles, and comes back. */
    const leave = (h: Hall) => { put(h.sim, 60, 60, 60); h.sim.player.flying = true; hold(h.sim, 60 * 10); expect(h.deep.state).toBe("dark"); h.sim.player.flying = false; put(h.sim, 0.5, h.deep.y - 1, 4.5); hold(h.sim, 6); };
    /** One blow that lands while the storm circles, with a flame burning or none. Says how much of it was felt. */
    const stray = (lost: number | undefined, tired: number, flame = true) => {
      const h = below(), [x, y, z] = brazier(h, 0); wake(h); h.deep.lost = lost; h.deep.tired = tired; hold(h.sim, 12);
      if (flame) { shine(h.sim, x + 0.5, y + 0.4, z + 0.5); expect(hold(h.sim, 60, () => lit(h, 0))).toBe(true); }
      const c = storms(h.sim)[0]; c.mood = "circle"; c.clock = 9; const from = c.carried; h.sim.strike(c, 1, 0, 0, true); return c.carried - from;
    };
    it("counts a little of every hit, then much, then all of it, but only while a flame burns", () => {
      const felt = [1, 2, 3, 4].map((n) => stray(n, 3)); expect(felt[0]).toBeGreaterThan(0); expect(felt[1]).toBeGreaterThan(felt[0] * 1.5); expect(felt[2]).toBe(2); expect(felt[3]).toBe(2);
      expect(stray(3, 3, false)).toBe(0);
    });
    it("changes nothing on a first visit, nor while a proud win is still open", () => {
      expect(stray(undefined, 9)).toBe(0); expect(stray(0, 9)).toBe(0);
      for (const tired of [0, DEEP_STORM.proud]) expect(stray(3, tired)).toBe(0);
    });
    it("remembers only visits on which a flame caught, and says kindly that the storm is tired", () => {
      const h = below(); wake(h); expect(h.sim.hud().notice?.id).toBe("deep_wakes"); leave(h); expect(h.deep.lost).toBeUndefined();      // a look around is no defeat
      for (const n of [1, 2]) {
        wake(h); const [x, y, z] = brazier(h, 0); shine(h.sim, x + 0.5, y + 0.4, z + 0.5); expect(hold(h.sim, 60 * 40, () => (h.deep.tired ?? 0) >= n * 2 || (isDimmed(h.w.get(x, y, z)) && h.sim.tick % 60 === 0 && (shine(h.sim, x + 0.5, y + 0.4, z + 0.5), false)))).toBe(true);
        leave(h); expect(h.deep.lost).toBe(n);
      }
      wake(h); expect(h.sim.hud().notice?.id).toBe("deep_again");
      const snap = JSON.parse(JSON.stringify(h.sim.snapshot())); expect(snap.waylamps[DEEP]).toMatchObject({ lost: 2 });
      expect(NOTICE_TEXT.deep_again.en + NOTICE_TEXT.deep_again.fr).not.toMatch(/lost|fail|easier|perdu|échec|facile/i);
    }, 300_000);
    it("turns the flame to gold for whoever hits at the wrong time only, on the fourth visit", () => {
      const golden = (lost: number) => {
        const h = below(), [x, y, z] = brazier(h, 0); wake(h); h.deep.lost = lost; h.deep.tired = 3; hold(h.sim, 12);
        for (let t = 0; t < 60 * 30 && !goldFlames(h.sim, h.deep); t++) {
          if (t % 60 === 0 && isDimmed(h.w.get(x, y, z))) shine(h.sim, x + 0.5, y + 0.4, z + 0.5);
          const c = storms(h.sim)[0]; if (t % 40 === 0 && c.mood === "circle") h.sim.strike(c, 2, 0, 0, true);
          hold(h.sim, 1);
        }
        return goldFlames(h.sim, h.deep);
      };
      expect(golden(0)).toBe(0); expect(golden(3)).toBe(1);
    }, 300_000);
  });
  describe("when nobody shoots any more", () => {
    /** Into the hall with the last flame gone out, and so many seconds of standing beside the bed. */
    const spent = (flame = true) => {
      const h = below(), [x, y, z] = brazier(h, 0), bed = h.w.deep.hammock; wake(h);
      if (flame) { shine(h.sim, x + 0.5, y + 0.4, z + 0.5); expect(hold(h.sim, 60 * 40, () => (h.deep.tired ?? 0) > 0)).toBe(true); }
      put(h.sim, bed.x + 1.5, bed.y, bed.z + 0.5); return { h, bed };
    };
    const secs = (h: Hall, n: number) => hold(h.sim, 60 * n, () => h.deep.state === "dark");
    it("lies down after a while with the maker still in the hall, says so, and the visit counts", () => {
      const { h, bed } = spent(), p = h.sim.player; expect(h.deep.lost).toBeUndefined();
      const from = h.sim.tick; expect(secs(h, DEEP_STORM.patience + 5)).toBe(true); expect((h.sim.tick - from) / 60).toBeGreaterThan(DEEP_STORM.patience - 5);
      expect(h.deep).toMatchObject({ lost: 1, state: "dark" }); expect(storms(h.sim)).toEqual([]); expect(h.sim.hud().notice?.id).toBe("deep_rests");
      h.sim.beginRest(p, bed); expect(p.home.y).toBeLessThan(h.deep.y + 2);
      // Awake again it costs nothing, and it is kinder.
      p.rest = 0; put(h.sim, 0.5, h.deep.y - 1, 4.5); h.deep.tired = 3; wake(h); expect(h.deep.state).toBe("awake"); expect(h.sim.hud().notice?.id).toBe("deep_again");
    });
    it("stays up for as long as Glow Shot flies or a flame burns", () => {
      const { h } = spent(), p = h.sim.player; p.slot = 0;
      for (let i = 0; i < 6; i++) { for (let k = 0; k <= 60 * BOW.full; k++) { p.shield = 5; h.sim.step(press({ pitch: 1.3, slot: 0, secondary: true })); } h.sim.step(press({ pitch: 1.3, slot: 0 })); expect(secs(h, DEEP_STORM.patience - 5), `shot ${i}`).toBe(false); }
      expect(countOf(p.slots, "glow_arrow")).toBe(34);
      const [x, y, z] = brazier(h, 0); shine(h.sim, x + 0.5, y + 0.4, z + 0.5);
      expect(hold(h.sim, 60, () => lit(h, 0))).toBe(true); expect(secs(h, DEEP_STORM.patience - 5)).toBe(false); expect(secs(h, 60)).toBe(true);
    }, 300_000);
    it("lies down as well for somebody who only wanted to look, and counts nothing", () => {
      const { h } = spent(false); expect(secs(h, DEEP_STORM.patience + 5)).toBe(true); expect(h.deep.lost).toBeUndefined();
    });
    it("and a faint counts at once, also for somebody who gets up in the bed below", () => {
      const { h, bed } = spent(), p = h.sim.player; p.home = { x: bed.x + 0.5, y: bed.y + 0.6, z: bed.z + 0.5 }; p.shield = 0;
      harm(h.sim, p, 99); hold(h.sim, 3); expect(h.sim.stats.faints).toBe(1); expect(p.y).toBeLessThan(h.deep.y + 3); expect(h.deep).toMatchObject({ state: "dark", lost: 1 });
    });
    it("lies down in a shared world as well, whoever stands up in the camp, and any friend's shot below keeps it up", () => {
      const sim = new SharedSim(new Land(42), "journey"), { spawn, deep: d } = sim.land; sim.land.load(0, 0, 3);
      const [ann, bob, cleo] = [0, 1, 2].map((i) => new Member(i, String(i + 1), `M${i}`, sim.newMaker(spawn))); for (const m of [ann, bob, cleo]) { sim.members.add(m); m.present = true; }
      const pass = (secs: number, until = () => false) => { const from = sim.tick; while (sim.tick - from < secs * 60 && !until()) { for (const m of [ann, bob, cleo]) { m.maker.health = 20; m.maker.shield = 5; } sim.advance(); } return (sim.tick - from) / 60; };
      pass(0.2); sim.waylamps.slice(0, 4).forEach((l) => { l.state = "lit"; l.raised = true; }); pass(0.2);
      const deep = deepLamp(sim)!, p = bob.maker; Object.assign(ann.maker, { x: 0.5, y: d.y - 1, z: 4.5, peak: d.y, ground: true }); Object.assign(p, { x: 3.5, y: d.y - 1, z: 4.5, peak: d.y, ground: true });
      Object.assign(deep, { state: "awake", sparked: true, tried: true }); p.slots[0] = { item: "bow", count: 1 }; p.slots[1] = { item: "glow_arrow", count: 2 };
      pass(DEEP_STORM.patience - 10); expect(deep.state).toBe("awake"); for (let k = 0; k <= 60 * BOW.full; k++) sim.play(bob, press({ pitch: 1.3, secondary: k < 60 * BOW.full }), [], 0, sim.tick); expect(countOf(bob.maker.slots, "glow_arrow")).toBe(1);
      const more = pass(90, () => deep.state === "dark"); expect(more).toBeGreaterThan(DEEP_STORM.patience - 2); expect(more).toBeLessThan(DEEP_STORM.patience + 5); expect(deep.lost).toBe(1);
    });
    it("is the same after a save, and a storm from an older save has its full patience", () => {
      const { h } = spent(); hold(h.sim, 600);
      const again = (old: boolean): Sim => { const w = new World(42); w.importEdits(h.w.exportEditsText()); w.load(0, 0, 3); const s = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }), snap = JSON.parse(JSON.stringify(h.sim.snapshot())); if (old) for (const c of snap.creatures) c.cool = 0; s.restore(snap); return s; };
      const b = again(false), old = again(true), until = (s: Sim) => { const from = s.tick; hold(s, 60 * 60, () => deepLamp(s)!.state === "dark"); return (s.tick - from) / 60; };
      const left = until(b); expect(left).toBeLessThan(DEEP_STORM.patience - 5); expect(until(h.sim)).toBe(left); expect(b.hash()).toBe(h.sim.hash()); expect(until(old)).toBeCloseTo(DEEP_STORM.patience, 0);
    });
  });
  it("never hangs under the ledge of a pillar: from anywhere around, a storm that dives gets to its flame", () => {
    for (const i of [0, 3]) for (const [out, up] of [[1.8, -3], [1.8, -4.5], [3.5, -4], [0, -5]] as const) {
      const h = below(), [x, y, z] = brazier(h, i); wake(h); hold(h.sim, 6);
      const c = storms(h.sim)[0], sx = Math.sign(x - h.deep.x), sz = Math.sign(z - h.deep.z);
      shine(h.sim, x + 0.5, y + 0.4, z + 0.5); hold(h.sim, 30); expect(lit(h, i)).toBe(true);
      // Beside the shaft of the pillar, on the side of the lamp, below its wide head. A tired storm circles that low.
      c.x = x + 0.5 - sx * (out || 0.2); c.z = z + 0.5 - sz * (out || 2); c.y = y + up; c.vx = c.vy = c.vz = 0; c.mood = "gather"; c.stuck = i; c.clock = 1;
      expect(hold(h.sim, 60 * 12, () => !lit(h, i)), `pillar ${i}, ${out} out, ${up} up: ended at ${[c.x - x, c.y - y, c.z - z].map((v) => v.toFixed(1))}`).toBe(true);
    }
  }, 300_000);
  it("remembers blows from one flame to the next", () => {
    const h = below(); wake(h); gildUntil(h, 1); const c = storms(h.sim)[0]; expect(goldFlames(h.sim, h.deep)).toBe(1);
    const [x, y, z] = brazier(h, h.deep.braziers.findIndex((_, i) => !lit(h, i))); shine(h.sim, x + 0.5, y + 0.4, z + 0.5);
    const over = () => c.mood === "gather" && Math.hypot(c.x - x - 0.5, c.z - z - 0.5) < 1; expect(hold(h.sim, 60 * 40, over)).toBe(true);
    h.sim.strike(c, HIT, 0, 0, true); expect(c.carried).toBeCloseTo(HIT * 2); expect(hold(h.sim, 60 * 20, () => isDimmed(h.w.get(x, y, z)))).toBe(true); expect(c.carried).toBeCloseTo(HIT * 2);
  });
  it("sends gusts that a few steps or a fire will spare you", () => {
    const blow = (away: number) => {
      const h = below(), p = h.sim.player; wake(h); hold(h.sim, 6); const c = storms(h.sim)[0]; c.mood = "gust"; c.clock = 0.1; c.x = c.tx = 0.5; c.y = c.ty = h.deep.y + 2; c.z = c.tz = 4.5 - away; p.health = 20; p.shield = 0; p.food = 10; const from = p.health;
      for (let i = 0; i < 12; i++) h.sim.step(press({})); return from - p.health;
    };
    expect(blow(3)).toBeCloseTo(DEEP_STORM.gust, 1); expect(blow(DEEP_STORM.reach + 1.5)).toBe(0);
  });
  it("tears in two at two gold flames, and four gold flames change the world for good", () => {
    const h = below(), { sim, w, deep } = h; wake(h); gildUntil(h, 2); hold(sim, 12); expect(storms(sim).length).toBe(2);
    gildUntil(h, 4); hold(sim, 12); expect(deep.state).toBe("lit"); expect(storms(sim).length).toBe(0); expect(stateId(w.get(deep.x, deep.y, deep.z))).toBe(BLOCK.waylamp_lit);
    const d = w.deep; for (let y = d.lid.low; y <= d.lid.high; y++) expect(w.get(d.x, y, d.z)).toBe(0);
    expect(sim.hud()).toMatchObject({ deepLit: true, waylampsLit: 4 }); expect(sim.hud().title?.id).toBe("ringkeeper");
    // Midnight, on open ground half way to a Waylamp: no Hush, and nothing of it settles.
    const l = sim.waylamps[0]; expect(inRing(sim, l.x / 2, l.z / 2)).toBe(true); expect(inRing(sim, 900, 900)).toBe(false);
    sim.dayTick = DAY_TICKS * 0.7; put(sim, w.spawn.x, w.spawn.y, w.spawn.z); sim.creatures = []; run(sim, 60 * 60); expect(sim.hush).toBeLessThan(0.1); expect(sim.creatures.some((c) => ["hushling", "spider", "emberwisp"].includes(c.kind))).toBe(false);
    // However the goals between were met, the story is told.
    sim.notice = null; sim.goal = Object.keys(GOAL_TEXT).indexOf("glow_arrows"); run(sim, 30); const g = sim.hud().guide!; expect(g).toMatchObject({ id: "free", done: true });
    // The warm air of the open Well carries a sail from the island up the shaft that was dug on the way down, to the camp.
    for (let y = d.lid.high + 1; y <= d.plate.y; y++) sim.setBlock(d.x, y, d.z, 0, 0);
    const faints = sim.stats.faints; put(sim, 0.5, deep.y + 1.2, 2); for (let i = 0; i < 60 * 40 && sim.player.y < d.plate.y; i++) { const p = sim.player, far = Math.hypot(p.x - 0.5, p.z - 0.5); sim.step(press({ ...aimAt(sim, 0.5, p.y + 3, 0.5), moveZ: Math.min(1, far), jump: p.ground ? i % 20 < 10 : p.gliding || i % 6 < 3 })); }
    expect(sim.player.y).toBeGreaterThanOrEqual(d.plate.y); expect(sim.stats.faints).toBe(faints);
  }, 300_000);
  it("lets the whole lid fall when the lamp burns, but showers nobody with a square of umbrite", () => {
    const h = below(), { sim, w } = h, d = w.deep; for (let y = d.lid.low; y <= d.lid.high; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.setBlock(d.x + x, y, d.z + z, BLOCK.umbrite_ore, 0);
    wake(h); const had = sim.drops.filter((o) => o.item === "umbrite").reduce((n, o) => n + o.count, 0); gildUntil(h, 4); run(sim, 6); expect(h.deep.state).toBe("lit");
    for (let y = d.lid.low; y <= d.lid.high; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) expect(w.get(d.x + x, y, d.z + z)).toBe(0);
    // Sixteen umbrite is a goal of the almanac. The lid alone must not be enough for it. (Three more are the ones a proud win gives back.)
    const now = sim.drops.filter((o) => o.item === "umbrite").reduce((n, o) => n + o.count, 0) - (h.deep.proud ? 3 : 0); expect(now - had).toBeLessThanOrEqual(15); expect(now - had).toBeGreaterThan(3);
  }, 300_000);
  it("carries whoever holds jump beside the burning lamp up to the camp, and says so", () => {
    const h = below(), { sim, w, deep } = h, d = w.deep, p = sim.player; wake(h); gildUntil(h, 4); hold(sim, 12); expect(deep.state).toBe("lit");
    // The hole somebody dug on the way down, one cell wide.
    for (let y = d.lid.high + 1; y <= d.plate.y; y++) sim.setBlock(d.x, y, d.z, 0, 0);
    put(sim, d.x + 0.5, deep.y, d.z + 2.6); run(sim, 30); expect(p.ground).toBe(true);
    // Jump goes down once and stays down. The rest is walking toward the middle.
    let t = 0; for (; t < 60 * 60 && p.y < d.plate.y + 0.5; t++) { const far = Math.hypot(p.x - d.x - 0.5, p.z - d.z - 0.5); sim.step(press({ yaw: Math.atan2(p.x - d.x - 0.5, p.z - d.z - 0.5), moveZ: Math.min(1, far * 1.5), jump: true })); }
    expect(p.y, `after ${(t / 60).toFixed(0)} s`).toBeGreaterThanOrEqual(d.plate.y + 0.5); expect(t).toBeLessThan(60 * 30);
    expect(GOAL_TEXT.free.hint.en).toMatch(/hold jump/i); expect(GOAL_TEXT.free.hint.fr).toMatch(/maintenez saut/i);
    // Down here the coat does not open by itself anywhere else: holding jump still hops.
    const o = below(); put(o.sim, 0.5, o.deep.y - 1, 4.5); run(o.sim, 30); for (let i = 0; i < 90; i++) { o.sim.step(press({ jump: true })); expect(o.sim.player.gliding).toBe(false); }
  }, 300_000);
  it("carries on after a save in the middle of the fight, and finds a lit lamp again", () => {
    const h = below(); wake(h); gildUntil(h, 1); hold(h.sim, 90);
    const again = (from: Hall): Sim => { const w = new World(42); w.importEdits(from.w.exportEditsText()); w.load(0, 0, 3); const s = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }); s.restore(JSON.parse(JSON.stringify(from.sim.snapshot()))); return s; };
    const b = again(h); expect(b.hash()).toBe(h.sim.hash()); for (let i = 0; i < 600; i++) { h.sim.step(press({ moveZ: 0.2 })); b.step(press({ moveZ: 0.2 })); } expect(b.hash()).toBe(h.sim.hash());
    gildUntil(h, 4); hold(h.sim, 12); const snap = h.sim.snapshot(); snap.waylamps = snap.waylamps.slice(0, 4);
    // A store that knows only four lamps, such as an old one: the burning block in the world is enough.
    const w = new World(42); w.importEdits(h.w.exportEditsText()); w.load(0, 0, 3); const s = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps }); s.restore(JSON.parse(JSON.stringify(snap))); run(s, 12); expect(deepLamp(s)?.state).toBe("lit");
  }, 300_000);
});

describe("texts and lists", () => {
  const all: [string, Line][] = [];
  beforeAll(() => {
    for (const [k, t] of [...Object.entries(GOAL_TEXT), ...Object.entries(ALMANAC_TEXT)]) all.push([`${k} title`, t.title], [`${k} hint`, t.hint]);
    for (const [k, t] of [...Object.entries(NOTICE_TEXT), ...Object.entries(TITLE_TEXT)]) all.push([k, t]);
  });
  it("say everything in English and in French", () => {
    for (const [k, t] of all) { expect(t.en.length, k).toBeGreaterThan(3); expect(t.fr.length, k).toBeGreaterThan(3); expect(t.fr, k).not.toBe(t.en); expect(t.en + t.fr, k).not.toMatch(/ -- |—|\s{2}/); }
  });
  it("cover every goal, in the order in which they come", () => {
    const { sim } = ring(), told: string[] = [];
    Object.assign(sim.stats, newStats()); sim.waylamps.forEach((w) => { w.state = "dark"; }); sim.dayTick = DAY_TICKS / 4;
    for (sim.goal = 0; sim.goal < 60; sim.goal++) { const g = guideView(sim)!; if (g.done) break; if (!told.includes(g.id)) told.push(g.id); expect(g.title.length).toBeGreaterThan(3); expect(g.need).toBeGreaterThan(0); }
    // The night is asked for when it comes, not when its turn in the list has come.
    sim.goal = told.indexOf("bed") + 1; sim.stats.roofed = 1; sim.stats.made.torch = 4; sim.dayTick = DAY_TICKS * 0.49; told.push(guideView(sim)!.id);
    expect([...told, "free"].sort()).toEqual(Object.keys(GOAL_TEXT).sort());
  });
  it("offer goals after the end that count from the start", () => {
    const { sim } = ring(), list = sim.almanac(); expect(list.length).toBe(Object.keys(ALMANAC_TEXT).length); expect(list.every((e) => !e.done && e.have >= 0 && e.need > 0)).toBe(true);
    sim.stats.dawns = 12; sim.stats.placedOf.lantern = 31; const now = sim.almanac(); for (const id of ["ten_dawns", "bright_house"]) expect(now.find((e) => e.id === id)).toMatchObject({ done: true });
    expect(new Sim({ world: new World(5), spawn: { x: 0, y: 60, z: 0 } }).hud().title).toBeNull(); expect(NO_INPUT.moveX).toBe(0);
  });
});
