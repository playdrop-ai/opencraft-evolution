/** What counts as a home, and the first shelter and the quiet goals that ask for one. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { almanacPage, type Sim, type WorldPort } from "../src/sim";
import { homeAt, roofOver } from "../src/sim/home";
import { V_DOOR_TOP, V_OPEN, V_UPPER } from "../src/sim/variants";
import { World } from "../src/world";
import { Land } from "../server/land";
import { Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { FLOOR, FakeWorld, newSim, quietSim, run } from "./sim-fake-world";

const G = FLOOR + 1;
type Put = (x: number, y: number, z: number, key: string, variant?: number) => void;
interface Plan { wall?: string; roof?: string | null; door?: boolean; panes?: number; wide?: number; floor?: number }
/** A room of five by five inside its walls, three high, with the door in the wall toward +X and a lamp under the ceiling. */
function house(put: Put, cx: number, cz: number, { wall = "oak_planks", roof = wall, door = true, panes = 2, floor = G }: Plan = {}): [number, number, number] {
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
    if (roof) put(cx + x, floor + 3, cz + z, roof);
    for (let y = 0; y < 3; y++) put(cx + x, floor + y, cz + z, Math.abs(x) === 3 || Math.abs(z) === 3 ? wall : "air");
  }
  if (door) { put(cx + 3, floor, cz, "oak_door", 0); put(cx + 3, floor + 1, cz, "oak_door", V_DOOR_TOP); }
  for (let i = 0; i < panes; i++) put(cx - 2 + i * 2, floor + 1, cz + 3, "glass");
  put(cx, floor + 2, cz, "lantern", V_UPPER);
  return [cx, floor + 2, cz];
}
const into = (w: FakeWorld): Put => (x, y, z, k, v) => w.put(x, y, z, k, v);
const bySim = (s: Sim, by = 1): Put => (x, y, z, k, v = 0) => { s.setBlock(x, y, z, makeState(BLOCK[k], v), by); };
const look = (w: WorldPort, l: readonly [number, number, number]) => homeAt(w, l[0], l[1], l[2]);

describe("what counts as a home", () => {
  it("knows a house, its door, the way out and its windows, whatever it is built of", () => {
    for (const wall of ["oak_planks", "stone_bricks", "hay_bale", "dirt", "stone", "oak_log"]) {
      const w = new FakeWorld(), h = look(w, house(into(w), 0, 0, { wall }));
      expect(h, wall).toEqual({ roof: true, door: [3, G, 0], out: 0, panes: 2, closed: true });
    }
  });
  it("finds the same door when it stands open, and the way out from the other side of a wall", () => {
    const w = new FakeWorld(), l = house(into(w), 0, 0);
    w.put(3, G, 0, "oak_door", 1 | V_OPEN); w.put(3, G + 1, 0, "oak_door", 1 | V_OPEN | V_DOOR_TOP);
    expect(look(w, l)).toMatchObject({ door: [3, G, 0], out: 0 });
    for (let y = 0; y < 3; y++) w.put(-3, G + y, 0, "air");                                 // a wall is missing: air is everywhere
    expect(look(w, l)).toMatchObject({ roof: true, door: [3, G, 0], out: 0 });
  });
  it("takes steps and stairs for a roof", () => {
    for (const roof of ["oak_slab", "oak_stairs", "stone_brick_slab"]) { const w = new FakeWorld(); expect(look(w, house(into(w), 0, 0, { roof })).roof, roof).toBe(true); }
  });
  it("knows a high hall, a long house and a roof of glass, but takes no ledge high above for a roof", () => {
    /** Walls and a flat roof around a lamp, with the door in the wall toward +X. */
    const hall = (half: number, high: number, lamp: number, roof = "oak_planks") => {
      const w = new FakeWorld();
      for (let x = -half; x <= half; x++) for (let z = -half; z <= half; z++) { w.put(x, G + high, z, roof); if (Math.abs(x) === half || Math.abs(z) === half) for (let y = 0; y < high; y++) w.put(x, G + y, z, "oak_planks"); }
      w.put(half, G, 0, "oak_door", 0); w.put(half, G + 1, 0, "oak_door", V_DOOR_TOP); w.put(0, G + lamp, 0, "lantern", lamp ? V_UPPER : 0);
      return look(w, [0, G + lamp, 0]);
    };
    expect(hall(5, 9, 0)).toMatchObject({ roof: true, door: [5, G, 0], out: 0 });              // the lamp stands on the floor
    expect(hall(5, 9, 8)).toMatchObject({ roof: true, door: [5, G, 0], out: 0 });              // it hangs under the ceiling
    expect(hall(9, 3, 2)).toMatchObject({ roof: true, door: [9, G, 0], out: 0 });
    expect(hall(3, 3, 2, "glass")).toMatchObject({ roof: true, door: [3, G, 0] });
    const ledge = new FakeWorld(); for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) ledge.put(x, G + 9, z, "stone"); ledge.put(0, G, 0, "lantern");
    expect(roofOver(ledge, 0, G, 0)).toBe(false);
  });
  it("is not fooled by a tree, by leaves, by an eave or by the open sky", () => {
    const leafy = new FakeWorld(); expect(look(leafy, house(into(leafy), 0, 0, { roof: "oak_leaves" })).roof).toBe(false);
    const open = new FakeWorld(); expect(look(open, house(into(open), 0, 0, { roof: null })).roof).toBe(false);
    const tree = new FakeWorld(); for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 4; y < 7; y++) tree.put(x, G + y, z, "oak_leaves");
    for (let y = 0; y < 6; y++) tree.put(0, G + y, 0, "oak_log");
    tree.put(1, G, 0, "lantern"); expect(roofOver(tree, 1, G, 0)).toBe(false);
    const eave = new FakeWorld(); house(into(eave), 0, 0); eave.put(-4, G + 3, 0, "oak_planks"); eave.put(-4, G + 2, 0, "lantern", V_UPPER);
    expect(roofOver(eave, -4, G + 2, 0)).toBe(false);
  });
  it("is not fooled by a cave, even with a door in it, but believes a ceiling somebody built there", () => {
    const w = new FakeWorld(), floor = FLOOR - 20, l = house(into(w), 0, 0, { wall: "stone", floor });
    expect(look(w, l)).toMatchObject({ roof: false, door: [3, floor, 0] });
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.put(x, floor + 3, z, "birch_planks");
    expect(look(w, l).roof).toBe(true);
  });
  it("says nothing about land that is not there", () => {
    const w = new FakeWorld(), l = house(into(w), 0, 0); w.loaded = (x) => x < 6;
    expect(look(w, l)).toEqual({ roof: false, door: null, out: 0, panes: 0, closed: false });
  });
  it("gives the same answer in the browser and in a room", () => {
    const seed = 42, browser = new World(seed), room = new Land(seed), { x, z } = browser.spawn;
    browser.load(x, z, 3); room.load(x, z, 3);
    let homes = 0;
    for (const [dx, dz, plan] of [[0, 0, {}], [12, 5, { roof: "oak_leaves" }], [-14, 8, { wall: "dirt", panes: 1 }], [6, -15, { door: false }]] as const) {
      const cx = Math.floor(x) + dx, cz = Math.floor(z) + dz, floor = browser.top(cx, cz) + 1;
      const answers = [browser, room].map((w) => look(w as WorldPort, house((a, b, c, k, v = 0) => { w.setBlock(a, b, c, makeState(BLOCK[k], v)); }, cx, cz, { ...plan, floor })));
      expect(answers[1]).toEqual(answers[0]); if (answers[0].roof && answers[0].door) homes++;
    }
    expect(homes).toBe(2);
  });
  it("asks for few cells, in the open and in a cave", () => {
    const count = (w: FakeWorld, l: readonly [number, number, number]) => { let n = 0; const get = w.get; const spy = Object.create(w) as FakeWorld; Object.defineProperty(spy, "get", { value: (x: number, y: number, z: number) => { n++; return get(x, y, z); } }); look(spy, l); return n; };
    const inside = new FakeWorld(); expect(count(inside, house(into(inside), 0, 0))).toBeLessThan(450);
    const open = new FakeWorld(); open.put(0, G, 0, "lantern"); expect(count(open, [0, G, 0])).toBeLessThan(2600);
    const cave = new FakeWorld(); expect(count(cave, house(into(cave), 0, 0, { wall: "stone", floor: 10 }))).toBeLessThan(700);
  });
});

describe("the quiet goals", () => {
  const goals = (sim: Sim) => Object.fromEntries(almanacPage(sim, "en").lines.map((l) => [l.id, `${l.have}/${l.need}`]));
  it("grow with the house and never shrink", () => {
    const world = new FakeWorld(), sim = newSim(world), put = bySim(sim);
    const see = () => { run(sim, 120); return [sim.stats.roofed ? 1 : 0, goals(sim).door_windows]; };
    house(put, 0, 4, { roof: null, door: false, panes: 0 }); sim.setBlock(0, G + 2, 4, 0, 1); expect(see()).toEqual([0, "0/3"]);
    put(0, G, 4, "lantern"); sim.stats.placedOf.lantern = 1; expect(see()).toEqual([0, "0/3"]);
    put(3, G, 4, "oak_door"); put(3, G + 1, 4, "oak_door", V_DOOR_TOP); put(-2, G + 1, 7, "glass"); expect(see()).toEqual([0, "0/3"]);      // windows without a roof make no house
    for (let x = -3; x <= 3; x++) for (let z = 1; z <= 7; z++) put(x, G + 3, z, "oak_planks"); expect(see()).toEqual([1, "2/3"]);
    put(0, G + 1, 7, "amber_glass"); expect(see()).toEqual([1, "3/3"]);
    for (let x = -3; x <= 3; x++) for (let z = 1; z <= 7; z++) for (let y = 0; y < 4; y++) sim.setBlock(x, G + y, z, 0, 1);
    expect(see()).toEqual([1, "3/3"]);
  });
  it("take a hole in a hill for the first shelter, once it is closed behind its maker", () => {
    const world = new FakeWorld(), sim = newSim(world), p = sim.player, put = bySim(sim);
    for (let x = -4; x <= 4; x++) for (let z = -8; z <= -2; z++) for (let y = 0; y < 6; y++) world.put(x, G + y, z, "stone");
    for (let z = -5; z <= -2; z++) for (let y = 0; y < 2; y++) world.put(0, G + y, z, "air");
    p.x = 0.5; p.z = -4.5; put(0, G, -5, "torch"); sim.stats.placedOf.torch = 1; run(sim, 120); expect(sim.stats.roofed).toBeFalsy();
    for (let y = 0; y < 2; y++) put(0, G + y, -2, "dirt"); run(sim, 120); expect(sim.stats.roofed).toBe(1);
  });
  it("call whoever has closed themselves in sheltered, without a light too, and tell them after dusk, once for every time", () => {
    const world = new FakeWorld(), sim = quietSim(world), p = sim.player, put = bySim(sim), goal = () => sim.hud().guide?.id, shut = (key: string) => { for (let y = 0; y < 2; y++) put(1, G + y, -4, key); };
    for (let x = -1; x <= 1; x++) for (let z = -5; z <= -3; z++) for (let y = -1; y < 3; y++) if (x || z !== -4 || y === -1 || y === 2) world.put(x, G + y, z, "dirt");
    const dusk = Math.round(DAY_TICKS * 0.47); sim.dayTick = dusk; expect(goal()).toBe("shelter");
    shut("air"); p.x = 0.5; p.z = -3.5; run(sim, 70); expect([sim.stats.roofed ?? 0, sim.notice]).toEqual([0, null]);
    shut("dirt"); run(sim, 70); expect([sim.stats.roofed, sim.notice?.id]).toEqual([1, "sheltered"]);
    // The light comes next, and then the morning.
    sim.notice = null; run(sim, 200); expect([sim.notice, goal()]).toEqual([null, "torches"]); sim.stats.made.torch = 4; expect(goal()).toBe("night");
    shut("air"); run(sim, 70); expect(sim.notice).toBeNull(); shut("dirt"); run(sim, 70); expect(sim.notice).toMatchObject({ id: "sheltered" });
  });
  it("count a closed room by day in silence", () => {
    const world = new FakeWorld(), sim = quietSim(world); for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1], [0, 2, 0]]) world.put(x, G + y, z, "dirt");
    run(sim, 70); expect([sim.stats.roofed, sim.notice]).toEqual([1, null]);
  });
  it("wait for a lamp of one's own", () => {
    const world = new FakeWorld(), sim = newSim(world); house(bySim(sim, 0), 0, 4); run(sim, 200);
    expect(sim.stats.roofed).toBeFalsy();
  });
  it("fill a page in both languages, with what is under way first and what is done last", () => {
    const sim = newSim(); sim.stats.dawns = 12; sim.stats.placedOf.torch = 18;
    const en = almanacPage(sim, "en"), fr = almanacPage(sim, "fr");
    expect(en.of).toBe(en.lines.length); expect(en.done).toBe(1); expect(en.lines.length).toBeGreaterThan(15);
    expect(en.lines[0]).toMatchObject({ id: "bright_house", have: 18, need: 30, done: false });
    expect(en.lines[en.lines.length - 1]).toMatchObject({ id: "ten_dawns", done: true });
    expect(fr.lines.map((l) => l.id)).toEqual(en.lines.map((l) => l.id));
    for (const [i, l] of fr.lines.entries()) { expect(l.title.length).toBeGreaterThan(3); expect(l.text).not.toBe(en.lines[i].text); }
  });
});

describe("in a shared world", () => {
  it("a house counts for everybody who has set out a lamp and is near, and for whoever is in it", () => {
    const sim = new SharedSim(new Land(42), "journey"), { x, y, z } = sim.land.spawn, cx = Math.floor(x), cz = Math.floor(z);
    sim.land.load(x, z, 4);
    // Where the maker stands, not the highest cell of the column: grass may grow there.
    const floor = Math.floor(y), makers = [1, 6, 6, 1].map((far, i) => new Member(i, String(i + 1), `M${i}`, sim.newMaker({ x: x + far, y: floor, z })));
    for (const m of makers) { sim.members.add(m); m.present = true; }
    house((a, b, c, k, v = 0) => { sim.setBlock(a, b, c, makeState(BLOCK[k], v), 1); }, cx, cz, { floor });
    makers[0].stats.placedOf.lantern = 1; makers[1].stats.placedOf.torch = 2; sim.lively = true;
    for (let i = 0; i < 60; i++) sim.advance();
    expect(makers.map((m) => m.stats.roofed || 0)).toEqual([1, 1, 0, 1]);
  });
  it("shows a guest the same page from what the room sends anyway: the profile and the lamps", () => {
    const room = new SharedSim(new Land(42), "journey"), m = new Member(0, "1", "M", room.newMaker(room.land.spawn)); room.members.add(m); m.present = true;
    Object.assign(m.stats, { roofed: 1, framed: 2, dawns: 11 }); m.stats.found.umbrite = 5; m.stats.placedOf.lantern = 12; for (const k of ["clay_ball", "stick", "umbrite"]) m.seen.add(k);
    for (let i = 0; i < 12; i++) room.advance();
    for (const w of room.waylamps) if (w.index === 1) { w.state = "lit"; w.proud = true; w.tired = 0; }
    // As it comes over the wire: a room sends every field of a lamp but these two (LampSite in src/net/messages.ts).
    const news = JSON.parse(JSON.stringify({ profile: m.profile(0), lamps: room.waylamps.map(({ away: _a, vain: _v, ...site }) => site) }));
    const guest = newSim(new FakeWorld(4)); guest.stats = news.profile.stats; guest.seen.clear(); for (const k of news.profile.seen) guest.seen.add(k); guest.waylamps = news.lamps;
    const page = almanacPage(guest, "fr"), at = (id: string) => page.lines.find((l) => l.id === id)!;
    expect(at("door_windows")).toMatchObject({ have: 2, need: 3, done: false }); expect(at("bright_house").have).toBe(12); expect(at("proud_ring").have).toBe(1);
    expect(at("naturalist").have).toBe(m.seen.size); expect(at("ten_dawns").done).toBe(true); expect(page.done).toBe(1);
  });
});
