import { describe, expect, it } from "vitest";
import { ITEM } from "../src/content/items";
import { nearest } from "../src/ui/focus";
import { aside, edgePlace } from "../src/ui/hud/status";
import { DEFAULT_SETTINGS, projectGoal, readSettings } from "../src/ui/model";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { itemName, pickLanguage, setLanguage, t } from "../src/ui/text";
import { hudFromSim, type HudSource } from "../src/ui/from-sim";
import { Sim } from "../src/sim";
import { FakeWorld, quietSim, FLOOR, aimAt, run, give } from "./sim-fake-world";
import { CARRIED, GRID, MOST, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { isDimmed, setDimmed } from "../src/sim/variants";

const safe = { t: 20, r: 20, b: 20, l: 20 }, cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 72 };

describe("the marker of a goal", () => {
  const box = { left: 0, top: 100, right: 200, bottom: 160 };
  it("steps out from under words, the shorter way, and stays where nothing covers it", () => {
    expect(aside({ x: 300, y: 130 }, [box], 844)).toEqual({ x: 300, y: 130 });
    const up = aside({ x: 100, y: 110 }, [box], 844), down = aside({ x: 100, y: 150 }, [box], 844);
    expect(up.y).toBeLessThan(box.top); expect(down.y).toBeGreaterThan(box.bottom);
    const between = aside({ x: 100, y: 150 }, [box, { left: 0, top: 165, right: 200, bottom: 300 }], 844); expect(between.y > 300 || between.y < 100).toBe(true);
  });
  it("goes beside them where the whole column is taken, and never up when the goal is behind", () => {
    const words = { left: 0, top: 0, right: 200, bottom: 240 }, belt = { left: 0, top: 260, right: 300, bottom: 375 }, tag = { left: 0, top: 160, right: 200, bottom: 256 };
    const beside = aside({ x: 60, y: 300 }, [words, belt], 375, 667); expect(beside.x).toBeGreaterThan(200); expect(beside.y).toBeLessThan(belt.top);
    // There is room above the tag, but only below the middle of the screen does the arrow say "turn round".
    expect(aside({ x: 60, y: 200 }, [tag, belt], 375, 667).y).toBeLessThan(tag.top);
    const low = aside({ x: 60, y: 200 }, [tag, belt], 375, 667, 188); expect(low.y).toBeGreaterThanOrEqual(188); expect(low.x).toBeGreaterThan(200);
    // With no room at all it stays where it is.
    expect(aside({ x: 60, y: 200 }, [{ left: 0, top: 0, right: 667, bottom: 375 }], 375, 667)).toEqual({ x: 60, y: 200 });
  });
});

describe("words", () => {
  it("has the same keys and blanks in both languages", () => {
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    const a = en as Record<string, string>, b = fr as Record<string, string>;
    expect(Object.keys(a).filter((k) => !(k in b))).toEqual([]);
    expect(Object.keys(a).filter((k) => blanks(a[k]) !== blanks(b[k] ?? ""))).toEqual([]);
  });
  it("names every item in French and falls back for odd languages", () => {
    setLanguage("fr");
    const missing = Object.keys(ITEM).filter((k) => !itemName(k) || itemName(k) === k);
    expect(missing).toEqual([]);
    const f = Object.keys(ITEM).filter((k) => itemName(k) !== ITEM[k].name).length;
    expect(f / Object.keys(ITEM).length).toBeGreaterThan(0.9);
    setLanguage("en");
    expect(pickLanguage("fr-CA")).toBe("fr"); expect(pickLanguage("xx")).toBe("en"); expect(t("goal.wood" as never)).toBe("Get some wood");
  });
});

describe("goal arrow", () => {
  it("sits on the goal when it is in view", () => {
    const p = edgePlace(projectGoal({ x: 0, y: 0, z: -50 }, cam, 16 / 9), 1280, 720, safe);
    expect(p).toMatchObject({ edge: false }); expect(p.x).toBeCloseTo(640); expect(p.y).toBeCloseTo(360);
  });
  it("points to the side the goal is on, also behind the camera", () => {
    const right = edgePlace(projectGoal({ x: 50, y: 0, z: -1 }, cam, 16 / 9), 1280, 720, safe); expect(right.edge).toBe(true); expect(right.x).toBeCloseTo(1260);
    const back = edgePlace(projectGoal({ x: 40, y: 0, z: 20 }, cam, 16 / 9), 1280, 720, safe); expect(back.edge).toBe(true); expect(back.x).toBeGreaterThan(640); expect(back.y).toBeGreaterThan(360);
    const turned = edgePlace(projectGoal({ x: -50, y: 0, z: 0 }, { ...cam, yaw: Math.PI / 2 }, 16 / 9), 1280, 720, safe); expect(turned.edge).toBe(false);
  });
  it("never leaves the safe frame", () => {
    for (let a = 0; a < 6.28; a += 0.2) { const p = edgePlace(projectGoal({ x: Math.sin(a) * 60, y: 30, z: Math.cos(a) * 60 }, cam, 0.46), 390, 844, { t: 90, r: 12, b: 200, l: 12 }); expect(p.x).toBeGreaterThanOrEqual(11.9); expect(p.x).toBeLessThanOrEqual(378.1); expect(p.y).toBeGreaterThanOrEqual(89.9); expect(p.y).toBeLessThanOrEqual(644.1); }
  });
});

describe("focus and settings", () => {
  const box = (x: number, y: number) => ({ left: x, top: y, right: x + 40, bottom: y + 40 });
  it("moves to the nearest box in the same row before a closer one off to the side", () => {
    expect(nearest(box(0, 0), [box(50, 60), box(90, 0), box(-90, 0)], "right")).toBe(1);
    expect(nearest(box(0, 0), [box(90, 0)], "left")).toBe(-1);
  });
  it("stays where it is when nothing lies in that direction", () => {
    // The first cloth of the title, a second one beside it, and the looks below, which begin a little further left.
    const cloth = { left: 60, top: 200, right: 380, bottom: 420 }, second = { left: 400, top: 200, right: 720, bottom: 420 }, look = (x: number) => ({ left: x, top: 520, right: x + 120, bottom: 570 });
    const looks = [look(48), look(180), look(312)];
    expect(nearest(cloth, [second, ...looks], "left")).toBe(-1);
    expect(nearest(cloth, [second, ...looks], "right")).toBe(0);
    expect(nearest(cloth, [second, ...looks], "down")).toBe(2);
    expect(nearest(looks[0], [cloth, second, ...looks.slice(1)], "up")).toBe(0);
    // A button that ends a finger's breadth above this row of letters is still the next thing to the left, before a tab further out.
    expect(nearest({ left: 731, top: 277, right: 775, bottom: 318 }, [{ left: 130, top: 275, right: 262, bottom: 327 }, { left: 300, top: 225, right: 685, bottom: 271 }, { left: 731, top: 233, right: 775, bottom: 273 }], "left")).toBe(1);
    // What lies wholly to one side can still be reached, also when it is lower: the page beside a row of tabs.
    // Below a wide row stand a small button at its end and, further down, the next wide row: the small one comes first.
    expect(nearest({ left: 40, top: 414, right: 350, bottom: 460 }, [{ left: 40, top: 575, right: 350, bottom: 621 }, { left: 268, top: 499, right: 350, bottom: 543 }], "down")).toBe(1);
    expect(nearest({ left: 0, top: 500, right: 100, bottom: 540 }, [{ left: 140, top: 80, right: 400, bottom: 120 }], "right")).toBe(0);
  });
  it("repairs damaged settings", () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = readSettings({ mouse: "fast", master: 0.3, junk: 1 });
    expect(s.mouse).toBe(DEFAULT_SETTINGS.mouse); expect(s.master).toBe(0.3); expect("junk" in s).toBe(false);
  });
});

describe("simulation to interface", () => {
  const source = (over: object = {}, hud: object = {}): HudSource => ({
    hud: { mode: "journey", health: 13, food: 7, air: 0.5, armor: 4, resting: false, day: 2, slot: 0, waylampsLit: 1, kindle: 0, slots: [], grid: [], open: null, container: null, furnace: null, boosts: [{ kind: "swift", left: 600 }], guide: { id: "wood", title: "Get some wood", hint: "", have: 2, need: 6, marker: null }, ...hud },
    view: { dayPhase: 0.2, hush: 0, region: "plains", actors: [], target: null }, camera: cam, aspect: 1.6, known: new Set(), world: { get: () => 0 }, brazier: () => null, ...over,
  } as unknown as HudSource);
  it("turns ticks and points into what the HUD shows", () => { expect(hudFromSim(source())).toMatchObject({ health: 13, food: 7, air: 0.5, armor: 4, aim: "none", goal: { done: 2, need: 6 }, boosts: [{ kind: "swift", seconds: 10 }], open: null }); });
  it("shows what stands open: a table with nothing beside its grid, a chest with its slots, a furnace with its three and the fire", () => {
    const coal = { item: "coal", count: 3 }, open = (station: string, more: object = {}) => hudFromSim(source({}, { open: { station, x: 0, y: 0, z: 0 }, ...more })).open;
    expect(open("crafting_table")).toMatchObject({ station: "crafting_table", slots: [] }); expect(open("chest", { container: [coal, null] })).toMatchObject({ station: "chest", slots: [coal, null] });
    expect(open("furnace", { furnace: { input: null, fuel: coal, output: null, burn: 0.5, cook: 0.25 } })).toEqual({ station: "furnace", slots: [null, coal, null], burn: 0.5, cook: 0.25 }); expect(open("bed")).toBeNull();
  });
  it("taps a wild animal with a blade but keeps using food, shears and pets", () => {
    const look = (item: string, pet = false, z = -1.05) => {
      const sim = quietSim(), c = sim.addCreature(pet ? "wolf" : "sheep", .5, FLOOR + 1, z);
      c.friend = pet;
      give(sim, 0, item);
      run(sim, 1, aimAt(sim, c.x, c.y + .45, c.z));
      return hudFromSim(source({ melee: sim.meleeAim, view: sim.view(1) })).aim;
    };
    expect(look("iron_sword")).toBe("creature");
    expect(look("wood_axe")).toBe("creature");
    expect(look("wood_axe", false, -1.6)).not.toBe("creature");
    expect(look("wheat", false, -1.6)).toBe("friend");
    expect(look("iron_sword", true, -1.6)).toBe("friend");
    expect(look("wheat")).toBe("friend");
    expect(look("shears")).toBe("friend");
    expect(look("iron_sword", true)).toBe("friend");
  });
  it("aims at creatures in front and not at those behind a wall or too far", () => {
    const aim = (kind: "spider" | "sheep", z: number, wall = false) => {
      const w = new FakeWorld(), sim = quietSim(w);
      const c = sim.addCreature(kind, .5, FLOOR + 1, z);
      if (wall) { w.put(0, FLOOR + 2, -1, "stone"); w.put(0, FLOOR + 1, -1, "stone"); }
      run(sim, 1, aimAt(sim, c.x, c.y + .4, c.z));
      return source({ melee: sim.meleeAim, view: sim.view(1), world: w });
    };
    expect(hudFromSim(aim("spider", -.98)).aim).toBe("creature");
    // A tap still attacks on approach, but the red crosshair waits for contact range.
    expect(hudFromSim(aim("spider", -2.5))).toMatchObject({ aim: "none", swing: true });
    expect(hudFromSim(aim("sheep", -2.5)).aim).toBe("friend");
    const over = hudFromSim({ ...aim("spider", -.98), camera: { ...cam, x: 0.62, z: 3.9 }, shoulder: { eye: cam } });
    expect(over.aim).toBe("creature");
    expect(over.reticle!.x).toBeLessThan(0);
    expect(hudFromSim(aim("spider", -9)).aim).toBe("none");
    expect(hudFromSim(aim("spider", -2.5, true)).aim).toBe("block");
    const behind = quietSim();
    behind.addCreature("spider", .5, FLOOR + 1, 2.5); run(behind, 1);
    expect(hudFromSim(source({ melee: behind.meleeAim, view: behind.view(1) })).aim).toBe("none");
  });
  it("shows the way back to lost things with the time they have left", () => {
    expect(hudFromSim(source()).lost).toBeNull();
    const lost = hudFromSim(source({}, { fallen: { x: 0, y: -1.2, z: -50, minutes: 29 } })).lost;
    expect(lost).toMatchObject({ minutes: 29, marker: { distance: 50, behind: false } });
  });
  it("offers to use what answers a touch", () => {
    const aim = (key: string) => hudFromSim(source({ view: { dayPhase: 0, hush: 0, region: "", actors: [], target: { x: 0, y: 0, z: -2, face: 4, dig: 0 } }, world: { get: () => makeState(BLOCK[key]) } })).aim;
    expect(["chest", "crafting_table", "furnace", "bed", "oak_door", "stone"].map(aim)).toEqual(["use", "use", "use", "use", "use", "block"]);
    // A light that something has drunk is lit again by a touch, and a bush is picked when it is ripe.
    const as = (state: number) => hudFromSim(source({ view: { dayPhase: 0, hush: 0, region: "", actors: [], target: { x: 0, y: 0, z: -2, face: 4, dig: 0 } }, world: { get: () => state } })).aim;
    expect([as(makeState(BLOCK.torch)), as(setDimmed(makeState(BLOCK.torch), true)), as(makeState(BLOCK.berry_bush, 0)), as(makeState(BLOCK.berry_bush, 3))]).toEqual(["block", "kindle", "block", "use"]);
  });
  it("lights a brazier from its plinth, as the simulation does, so that a held finger does not dig the plinth away", () => {
    const G = 40, world = new FakeWorld(), sim = new Sim({ world, mode: "journey", waylamps: [{ x: 0, y: G + 3, z: -6 }, { x: 90, y: G + 3, z: 0 }, { x: 180, y: G + 3, z: 0 }, { x: 270, y: G + 3, z: 0 }] });
    for (let i = 0; i < 60; i++) sim.step();
    const [x, y, z] = sim.waylamps[0].braziers[0], aim = (cy: number) => hudFromSim(source({
      view: { dayPhase: 0, hush: 0, region: "", actors: [], target: { x, y: cy, z, face: 4, dig: 0 } }, world, brazier: (a: number, b: number, c: number) => sim.brazierAbove(a, b, c),
    })).aim;
    world.setBlock(x, y - 1, z, makeState(BLOCK.stone_bricks)); world.setBlock(x, y - 2, z, makeState(BLOCK.stone_bricks));
    expect(isDimmed(world.get(x, y, z))).toBe(true);
    expect([aim(y), aim(y - 1), aim(y - 2)]).toEqual(["kindle", "kindle", "kindle"]);
    // Once it burns, the plinth is a block like any other, and a finger digs again.
    world.setBlock(x, y, z, setDimmed(world.get(x, y, z), false));
    expect([aim(y), aim(y - 1)]).toEqual(["block", "block"]);
  });
  it("reads the real simulation", () => {
    const sim = new Sim({ world: new FakeWorld(), mode: "journey" }), view = sim.view(1);
    const state = hudFromSim({ hud: sim.hud(), view, camera: { ...view.eye, fov: 72 }, aspect: 1.6, known: sim.cards, world: sim.world, brazier: () => null });
    expect(state).toMatchObject({ mode: "journey", ...MOST, air: 1, armor: 0, day: 1, open: null, goal: { id: "wood", done: 0 } });
    expect(state.slots.length).toBeGreaterThanOrEqual(CARRIED); expect(state.grid).toHaveLength(GRID);
  });
});
